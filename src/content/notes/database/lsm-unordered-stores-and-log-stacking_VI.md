---
title: "Đọc sâu: Bitcask, WiscKey và nhiều tầng log"
category: "Database"
description: "So sánh nơi lưu key và value trong Bitcask, WiscKey, rồi lần dấu một lần ghi qua LSM, filesystem và SSD."
updated: 2026-10-27
translationKey: "database/lsm-unordered-stores-and-log-stacking"
---

LSM đổi một phần công việc ghi ngẫu nhiên thành ghi tuần tự, nhưng không có một cấu trúc nào tối ưu mọi kiểu đọc và mọi kích thước value. Bitcask giữ bản ghi trong append log và dùng một keydir trong RAM. WiscKey giữ key có thứ tự trong LSM nhưng tách value ra value log. Cả hai đều cố giảm công việc ghi lại dữ liệu, nhưng chuyển thêm chi phí sang bộ nhớ, lookup, range scan hoặc garbage collection.

Sau đó còn một câu hỏi rộng hơn: khi database đã ghi tuần tự, filesystem và SSD có thật sự ghi tuần tự theo cùng cách không? Mỗi lớp có thể có log, buffer và garbage collection riêng. Bài này theo dõi key, value và các lần copy ở từng lớp, tiếp nối [bài nền về LSM](/vi/notes/database/lsm-and-write-optimized-storage/) và [bài đọc sâu về SSTable lookup](/vi/notes/database/lsm-lookup-and-reconciliation/).

## Bitcask: keydir chỉ trỏ tới bản ghi mới nhất

Trong Bitcask, một lần ghi nối record chứa key và value vào cuối một logfile. Không có memtable sắp xếp key như trong LSM. Keydir là hash map trong RAM, giữ con trỏ tới record mới nhất của từng key:

1. Append record mới vào logfile.
2. Cập nhật keydir để key trỏ tới offset mới.
3. Khi đọc point key, tra keydir rồi đọc record ở offset đó.

Ví dụ, ghi **profile:42 → v1** rồi **profile:42 → v2** tạo hai record trong log. Keydir chỉ trỏ tới **v2**; **v1** vẫn chiếm chỗ nhưng không còn là giá trị hiện hành. Khi xóa key, engine cũng cần ghi nhận deletion để lần khởi động hoặc compaction không làm giá trị cũ sống lại.

```mermaid
flowchart LR
  W["put profile:42 = v2"] --> L["Append logfile: profile:42, v2"]
  L --> K["Update in-memory keydir"]
  K --> P["profile:42 → offset of v2"]
  R["get profile:42"] --> K
  K --> O["Read v2 at pointed offset"]
```

Điểm mạnh là đường ghi và point lookup đơn giản: value mới được append, còn lookup tìm trực tiếp bản mới nhất qua hash map thay vì hợp nhất cùng key từ nhiều SSTable. Đổi lại, keydir phải giữ được toàn bộ key đang sống trong RAM và cần dựng lại từ logfile khi khởi động. Vì keydir và logfile không được sắp theo key, range scan hiệu quả không phải thế mạnh của thiết kế này.

Compaction đọc các logfile theo thứ tự tuần tự, chỉ giữ record còn sống, rồi ghi segment mới. Khi record sống được chuyển sang offset mới, keydir phải trỏ sang vị trí mới. Việc thay segment cũ bằng segment mới cần một recovery protocol có quy tắc rõ để crash không khiến database mất cả bản cũ lẫn bản đã chuyển. Cách thực hiện cụ thể tùy engine; không nên mặc định mọi Bitcask-style store dùng cùng một manifest format.

Trong mô hình Bitcask mô tả ở *Database Internals*, logfile chính giữ record nên không cần thêm một WAL riêng cho cùng mục đích; điều này giảm một lớp ghi và phần overhead của log. Đây không phải cam kết rằng mọi sản phẩm dùng tên Bitcask đều có cùng durability setting hay recovery implementation.

## WiscKey: giữ key có thứ tự, tách value ra vLog

WiscKey giải quyết điểm yếu về thứ tự của Bitcask bằng cách tách key khỏi value. Key và pointer tới value nằm trong LSM tree; value được nối vào value log, hay **vLog**. Vì key thường nhỏ hơn value, compaction có thể di chuyển nhiều key và pointer hơn là chép lại payload lớn.

Giả sử key dài 24 byte trỏ tới value 64 KiB. Trong LSM lưu cả value, compaction có thể phải đọc và ghi lại payload lớn mỗi khi record đi qua tầng merge. Với key/value separation, LSM compaction chủ yếu xử lý key cùng offset; value được ghi vào vLog. Đây là ví dụ minh họa kích thước, không phải benchmark. Phần payload giảm bớt trong compaction của LSM, nhưng không biến mất khỏi chi phí tổng thể.

```mermaid
flowchart LR
  W["Write key, value"] --> T["LSM tree: sorted key → vLog pointer"]
  W --> V["Append value to vLog"]
  R["Point lookup"] --> T
  T -->|offset| V
  S["Range scan"] -->|ordered keys| T
  T -->|scattered pointers| V
```

Point lookup có hai bước: tìm key trong LSM rồi theo pointer tới vLog để lấy value. Nếu value chưa cache, bước thứ hai có thể là một lần đọc rời rạc. Range scan vẫn đi qua key theo thứ tự, nhưng value có thể nằm rải rác trong vLog; vì vậy key order không đồng nghĩa value order.

Sách mô tả WiscKey dùng song song bên trong SSD để prefetch các block khi range scan, giảm thời gian chờ các lần đọc ngẫu nhiên. Tuy nhiên, lượng block phải truyền vẫn có thể cao: muốn lấy một record, thiết bị thường phải đọc cả page chứa record đó. Prefetch giúp che latency bằng việc làm nhiều lần đọc đồng thời; nó không làm value log trở thành file tuần tự theo thứ tự key.

## Garbage collection phải hỏi key tree value nào còn sống

Mỗi lần cập nhật key, value mới được append vào vLog. Pointer trong LSM chuyển sang vị trí mới, còn value cũ vẫn nằm trong log. Delete cũng để lại dữ liệu vật lý cho tới khi garbage collection (GC) thu hồi được. Nếu chỉ append mà không GC, vLog tăng dần dù database logic không giữ hết các phiên bản ấy.

GC phải nối thông tin từ hai cấu trúc:

1. Chọn vùng/segment vLog cần thu hồi.
2. Xác định record nào trong đó còn được key tree tham chiếu.
3. Đọc tuần tự vùng nguồn và copy value còn sống sang vùng mới.
4. Cập nhật pointer trong key tree sang vị trí mới.
5. Chỉ thu hồi vùng cũ khi các pointer và trạng thái phục hồi đã an toàn.

Vì vLog không có thứ tự key và tự nó không cho biết bản nào còn được tham chiếu, liveness check có thể cần quét key tree. WiscKey dùng head/tail pointer để theo dõi các segment vLog có key còn sống, nhưng điều đó không xóa bỏ nhu cầu phối hợp giữa GC và key tree. Đây là một khác biệt lớn so với LSM thông thường: compaction có thể đọc những SSTable đầu vào đã chọn để reconcile, còn GC của vLog phải đối chiếu pointer với index key riêng.

Thiết kế này hợp lý hơn khi value lớn so với key, và workload không tạo quá nhiều value chết cần dọn liên tục. Nếu update/delete thường xuyên, hoặc workload đọc point đã phải trả thêm seek tới value, phần tiết kiệm từ việc compaction chỉ xử lý key nhỏ có thể bị GC, pointer update và value reads lấn át. Câu hỏi đúng không phải “WiscKey có ít write amplification hơn không?” mà là “nó giảm rewrite ở lớp nào, và workload có chịu được các lần đọc/GC mới không?”.

## So sánh đường đi của key và value

| Tác vụ | Bitcask | WiscKey | LSM lưu cả key/value |
| --- | --- | --- | --- |
| Ghi value mới | Append key và value vào logfile; thay pointer trong keydir | Append value vào vLog; ghi key và pointer vào LSM | Ghi record vào memtable/WAL, rồi flush thành SSTable |
| Point lookup | Keydir trong RAM → offset → logfile | LSM lookup → pointer → vLog | Tìm các nguồn/SSTable và đọc block chứa key/value |
| Range scan | Không có thứ tự key tự nhiên | Key có thứ tự; value fetch có thể rời rạc | Key/value theo thứ tự của SSTable, cần merge các nguồn |
| Thu hồi giá trị cũ | Compaction logfile và sửa keydir | GC vLog, kiểm tra key tree và sửa pointer | Compaction SSTable và giữ tombstone tới khi an toàn |
| Chi phí nổi bật | RAM cho mọi key, rebuild keydir | Extra value read, key-tree liveness check, GC | Rewrite payload trong flush/compaction |

Bảng này so các thiết kế ở mức storage. Định dạng record, caching, durability, số lần flush và chính sách compaction có thể thay đổi tùy implementation. Kích thước value, tỉ lệ point/range read, update/delete rate và bộ nhớ dành cho index đều phải xuất hiện trong benchmark đại diện.

## Log stacking: ghi tuần tự ở một tầng có thể thành nhiều lần copy

Một lần ghi có thể đi qua database log/memtable/SSTable, filesystem, block layer và SSD flash translation layer (FTL). “Append” mô tả thao tác của một tầng; nó không nói toàn bộ đường đi chỉ append đúng một lần.

| Tầng | Đơn vị/lịch sử được quản lý | Việc có thể làm lại |
| --- | --- | --- |
| Database | WAL, memtable, SSTable/value log | Flush, compaction, GC, rewrite phiên bản |
| Filesystem | File segment, metadata, journal hoặc writeback tùy filesystem | Ghi metadata/data, gom hoặc journal các thay đổi |
| SSD FTL | Logical page ánh xạ tới physical page | Chuyển page còn sống, erase block và wear-leveling |

NAND cho phép program page đã được xóa; không thể tùy ý ghi đè một page đang có dữ liệu. Xóa diễn ra ở block gồm nhiều page, nên khi một block còn page sống, FTL phải chuyển các page ấy sang nơi khác trước rồi mới erase block. FTL quản lý địa chỉ logical→physical, trạng thái page và việc phân bổ các chu kỳ program/erase để tránh một vùng bị mòn sớm. Đây là một lớp garbage collection khác với compaction của database.

```mermaid
flowchart LR
  A["Database append/flush"] --> F["Filesystem buffering, metadata, journal/writeback"]
  F --> B["Block requests"]
  B --> T["FTL logical-to-physical mapping"]
  T --> P["Program free NAND page"]
  T --> G["GC: copy live pages, erase a block, reclaim pages"]
  G --> P
```

Nếu nhiều tầng cùng ghi lại hoặc relocate dữ liệu, tổng bytes được ghi ở thiết bị có thể lớn hơn logical bytes của ứng dụng. Một con số đo ở database layer vì vậy không tự đại diện cho write amplification ở filesystem hay NAND. Cần ghi rõ đang đo bytes ứng dụng gửi, bytes database ghi, host writes hay physical NAND programming; telemetry và cách gọi metric phụ thuộc thiết bị, nên không được coi một SMART counter bất kỳ là số NAND bytes thật.

## Misalignment và nhiều luồng ghi phá locality

Các lớp log không nhất thiết chia dữ liệu thành segment cùng kích thước hoặc công bố lịch thu hồi cho nhau. Nếu segment tầng trên không khớp ranh giới segment/page tầng dưới, bỏ một đoạn ở tầng trên có thể để lại mảnh sống ở nhiều đoạn tầng dưới. Lớp dưới có thể vẫn phải giữ hoặc relocate các phần đó.

Database cũng có thể có nhiều stream ghi cùng lúc, chẳng hạn WAL song song với flush dữ liệu. Hai stream đều append theo thứ tự nội bộ nhưng có thể xen kẽ ở tầng filesystem hoặc thiết bị; block vật lý không đảm bảo được đặt theo đúng thứ tự ghi của mỗi stream. Kích thước không căn hàng với page và các lần ghi xen kẽ có thể làm tăng fragmentation hoặc read-modify-write.

Đặt WAL trên một device riêng đôi khi giúp cô lập workload và đo từng stream dễ hơn. Nhưng đây không phải cách sửa phổ quát cho write amplification: sách nhấn mạnh việc căn chỉnh partition và write theo đơn vị phần cứng cũng quan trọng, thậm chí quan trọng hơn. Hãy đo latency, backlog, bytes ở từng tầng và kiểm tra alignment trước khi thay sơ đồ thiết bị.

## LLAMA: để tầng storage hiểu cấu trúc mà nó đang thu gom

Ở một storage layer không biết ngữ nghĩa, GC chỉ có thể di chuyển bytes. Nó có thể gom các delta vào gần nhau nhưng không biết có thể áp dụng chúng và bỏ bớt lịch sử hay không. Khi đó reader vẫn phải tải base node và replay delta, còn một tầng khác có thể phải GC lần nữa sau khi đã hợp nhất chúng.

LLAMA là storage subsystem log-structured, latch-free và **access-method-aware** được sách mô tả bên dưới Bw-tree. Một logical Bw-tree node gồm chain các delta node bất biến, từ cập nhật mới nhất về base node; mapping table trong RAM trỏ tới delta mới nhất. LLAMA buffer các delta, flush tuần tự và garbage-collect page cũ. Vì storage layer hiểu cấu trúc Bw-tree, khi GC đọc các delta của một node, nó có thể hợp nhất chúng thành base node mới, rồi ghi node kết quả ở vị trí mới. Nếu hai thao tác triệt tiêu nhau, chẳng hạn insert rồi delete, bản gộp có thể chỉ cần giữ trạng thái delete.

Nhờ vậy một lượt GC vừa thu hồi page, vừa giảm fragmentation, giảm số delta mà reader cần replay và có thể giảm tổng space của logical node. Đây là ví dụ cho thấy log stacking không bắt buộc phải là những tầng mù nhau: API tốt và thông tin phù hợp giữa các lớp có thể loại bỏ công việc trùng lặp.

Cái giá là coupling. Nếu access method và storage layer phối hợp, giao diện phải xác định ai sở hữu version, publication nguyên tử, recovery và reclaim. Lớp dưới hiểu semantics thì tối ưu tốt hơn, nhưng thay đổi semantics ở lớp trên cũng có thể buộc phải đổi giao thức giữa hai bên.

## Open-Channel SSD: đổi abstraction lấy quyền kiểm soát

Open-Channel SSD là hướng nghiên cứu được *Database Internals* dùng làm ví dụ cho việc bỏ bớt indirection: phần mềm có thể đi vòng qua filesystem và FTL để trực tiếp quản lý placement, GC, wear-leveling và scheduling. Sách nêu LOCS, LightNVM và Software Defined Flash (SDF) như các công trình/thiết kế liên quan.

Khi một phần mapping và garbage collection được chuyển lên phần mềm, hệ thống có thể phối hợp một tầng log thay vì chồng nhiều tầng. Nhưng phần mềm phải tự hiểu hình dạng thiết bị, page/erase units, kênh song song, lỗi và recovery; abstraction đơn giản bị bỏ đi đồng nghĩa nhiều trách nhiệm vận hành quay lại ứng dụng. Đây là kiến trúc nghiên cứu được bàn trong sách, không phải mặc định của ổ SSD thông thường.

## Tự kiểm tra

**Bitcask cập nhật profile:42 ba lần thì value cũ biến mất khỏi file ngay không?** Không. Keydir chỉ trỏ tới bản mới nhất; record cũ vẫn chiếm chỗ cho tới khi compaction thu hồi.

**WiscKey giảm công việc nào, và thêm việc nào?** Nó giảm payload lớn phải được xử lý khi compaction của LSM, nhưng thêm lượt đọc value theo pointer, liveness check giữa vLog và key tree, GC vLog và cập nhật pointer.

**Database báo chỉ ghi tuần tự có đủ để kết luận SSD cũng chỉ ghi tuần tự không?** Không. Filesystem và FTL có buffer, segment, mapping và garbage collection riêng; alignment, nhiều stream và page relocation có thể đổi đường ghi vật lý.

**Đọc tiếp:** [LSM nền tảng](/vi/notes/database/lsm-and-write-optimized-storage/), [SSTable lookup và hợp nhất phiên bản](/vi/notes/database/lsm-lookup-and-reconciliation/) và tiếp theo là [định dạng file database, checksum và page integrity](/vi/notes/database/database-file-formats-and-page-integrity/).
