---
title: "LSM tree và lưu trữ tối ưu cho ghi"
category: "Database"
description: "Theo một lần ghi từ WAL và memtable tới SSTable, rồi xem compaction đổi chi phí đọc, ghi và dung lượng ra sao."
updated: 2026-11-05
translationKey: "database/lsm-and-write-optimized-storage"
---

## Vì sao tổ chức dữ liệu theo LSM?

Hãy bắt đầu từ một database chỉ có hai thao tác. `db_set(42, "London")` ghi một cặp key–value vào cuối file; gọi `db_set(42, "San Francisco")` lần nữa thì file có thêm một dòng, chứ dòng cũ không bị sửa tại chỗ. `db_get(42)` đọc file và lấy lần xuất hiện mới nhất. Cách ghi này đơn giản, nhưng mỗi lần đọc có thể phải quét toàn bộ file: nếu có `n` bản ghi thì chi phí tăng theo `O(n)`.

Ở đây, **log** có nghĩa là một dãy record được ghi nối tiếp vào file; nó không nhất thiết là application log dễ đọc cho con người, và có thể chỉ dùng nội bộ hoặc ở dạng nhị phân. Database thật còn phải xử lý ghi đồng thời, thu hồi chỗ của record cũ, và nhận ra record chưa ghi trọn nếu máy dừng giữa chừng. Ý tưởng append vẫn hữu ích, nhưng các phần đó cần thêm cơ chế.

Ta có thể tránh quét file bằng cách giữ trong RAM một hash map `key → byte offset` trỏ tới giá trị mới nhất. Đây là **index**: cấu trúc dẫn xuất giúp tìm dữ liệu nhanh hơn, nhưng mỗi lần ghi cũng phải cập nhật nó và nó dùng thêm bộ nhớ. Hash map phải chứa mọi key, cần dựng lại sau khi khởi động nếu chưa được lưu bền, không giúp truy vấn một dải key theo thứ tự, còn các phiên bản cũ vẫn chiếm chỗ trong file. Lưu hash map trên đĩa cũng khó mở rộng vì việc tra cứu rải rác tạo nhiều I/O ngẫu nhiên.

Một B-tree có thể tìm đúng page và sửa dữ liệu tại chỗ; với workload ghi lớn, các cập nhật ngẫu nhiên đó có thể đắt. LSM tree đổi đường ghi: giữ thay đổi mới trong một cấu trúc có thứ tự ở bộ nhớ, rồi ghi các file đã sắp xếp thành từng đợt lớn. Nhờ vậy LSM giữ được lợi ích của ghi tuần tự mà vẫn hỗ trợ tìm theo thứ tự key; đổi lại, nó phải hợp nhất các file ở nền.

Ba mốc cần phân biệt là thao tác được ghi vào **WAL**, thay đổi xuất hiện trong **memtable**, và dữ liệu được lưu trong **SSTable**. Memtable giúp lượt đọc thấy thay đổi mới; WAL giúp phục hồi nếu máy dừng trước khi dữ liệu được flush; SSTable giữ dữ liệu đã sắp theo key. Thời điểm một lần ghi được xác nhận cho client còn phụ thuộc chính sách durability: engine có thể chờ WAL bền trên storage, hoặc gom nhiều lần ghi rồi đồng bộ cùng lúc.

```mermaid
flowchart LR
    W["Ghi hoặc xóa key"] --> L["WAL<br/>log phục hồi"]
    L --> M["Memtable đang nhận ghi"]
    M -->|"đạt ngưỡng"| S["Chuyển sang memtable mới"]
    S --> N["Memtable mới<br/>nhận ghi tiếp"]
    S --> O["Memtable cũ<br/>vẫn phục vụ đọc"]
    O --> T["Ghi SSTable đã sắp xếp"]
    T --> P["Công bố table view mới"]
    P --> R["Đọc từ memtable và SSTable"]
    P -->|"đến ngưỡng compaction"| C["Compaction nền"]
    C --> P
    T -. "crash trước khi công bố: bỏ file dở, phục hồi từ WAL còn giữ" .-> X["Recovery"]
    P -->|"sau khi flush được xác nhận an toàn"| D["Bỏ đoạn WAL đã được flush"]
```

Sơ đồ cho thấy dữ liệu không được đọc từ file SSTable đang ghi dở. Engine chỉ đổi sang table view mới khi file đã hoàn chỉnh; thứ tự này bảo vệ lượt đọc lẫn quá trình khôi phục.

## Đường đi của một lần ghi

Một triển khai LSM thường có write-ahead log (WAL) để phục hồi, một hoặc nhiều cấu trúc trong RAM gọi là memtable, và các file bất biến đã sắp xếp trên storage, thường gọi là SSTable.

Khi nhận `put(k, v)`, engine thường ghi record vào WAL trước theo quy tắc durability đang cấu hình, sau đó cập nhật memtable. Khi memtable đầy, nó được đóng băng và flush thành SSTable mới. File được ghi tuần tự, đã sắp theo key, nên nhiều workload tránh được sửa page ngẫu nhiên tại chỗ.

Memtable cần giữ thứ tự để hỗ trợ point lookup và range iteration trước khi flush. Có thể dùng cây đỏ–đen, skip list hoặc trie; yêu cầu chung là chèn key theo thứ tự và duyệt chúng theo thứ tự. Một cấu trúc phổ biến là **skip list**: node có nhiều forward pointer ở các level; node cao giúp nhảy qua đoạn lớn, node thấp nối từng phần tử. Chiều cao chọn ngẫu nhiên nên kỳ vọng search/insert gần `O(log n)` mà không cần rotation. Đổi lại, node nhỏ phân bổ rải rác có thể kém cache-friendly so với B-tree node đóng gói liền nhau.

Có thể tổ chức LSM thành hai thành phần lớn—memtable cộng một disk tree/file—và merge phần tương ứng mỗi lần flush, hoặc nhiều immutable SSTable rồi compaction định kỳ. Hai thành phần giảm số nơi cần đọc nhưng flush phải merge nhiều hơn; nhiều thành phần ghi flush gọn hơn nhưng read/compaction có nhiều run hơn. Mỗi flush phải chuyển writer sang memtable mới, giữ memtable cũ đọc được và chỉ công bố SSTable sau khi hoàn tất.

Trong biến thể hai thành phần kiểu LSM ban đầu, disk component có thể là B-tree bất biến với page được lấp đầy dày. Khi flush một vùng/subtree từ memtable, engine tìm vùng tương ứng trong disk tree, merge hai luồng đã sort và ghi một subtree mới; subtree cũ chỉ được thay sau khi output hoàn tất. Đây giống copy-on-write ở chỗ không sửa page cũ tại chỗ, nhưng buffer memtable giúp gộp nhiều write trước khi trả chi phí merge. Thiết kế nhiều thành phần giữ disk tables thành các run riêng: flush rẻ hơn, còn compaction gom nhiều run sau đó. Hai cách khác nhau ở thời điểm trả merge cost và số nguồn read cần xét.

Thiết kế hai thành phần là một mô hình hữu ích để thấy việc merge diễn ra thế nào. Nó có thể phải merge lại vùng trên đĩa sau mỗi lần flush, nên write amplification tăng nếu flush thường xuyên. Đừng mặc định mọi LSM triển khai một cây duy nhất trên đĩa; cấu trúc nhiều SSTable rồi compact là một cách tổ chức khác.

### Đổi memtable và công bố SSTable an toàn

Khi memtable đạt ngưỡng, engine chuyển writer sang một memtable mới. Memtable cũ được giữ ở trạng thái chỉ đọc để query vẫn thấy các record chưa có trong SSTable. File đích đang ghi chưa tham gia vào tập file đọc. Sau khi SSTable hoàn chỉnh, engine công bố table view mới: view này có SSTable vừa tạo và không còn cần memtable cũ cho các record đã flush.

Một segment bất biến không nhất thiết phải nằm trên đĩa cục bộ. DDIA nêu object storage như một đích lưu phù hợp cho các file segment, với SlateDB và Delta Lake làm ví dụ. Điều này không biến object storage thành ổ đĩa cho phép sửa tùy ý từng byte: engine vẫn cần protocol riêng để ghi object, công bố metadata và phục hồi sau lỗi. Xem thêm [lưu trữ database trên cloud](/vi/notes/database/database-deployment-and-cloud-storage/) để hiểu các giới hạn của object storage.

WAL chỉ được bỏ phần log cần cho các record đó sau khi engine xác nhận flush đã hoàn tất an toàn. Nếu bỏ log trước rồi máy gặp sự cố, record chưa có trong file SSTable hoàn chỉnh cũng không còn để replay. Nếu crash giữa lúc ghi file, engine có thể bỏ output dở và dựng lại từ WAL còn được giữ; checksum trong log có thể giúp nhận ra record chưa ghi xong hoặc đã hỏng. Cách ghi manifest, công bố view và thu hồi file cũ phụ thuộc implementation, nhưng file mới phải sẵn sàng trước khi thay file cũ trong đường đọc.

Xóa thường được biểu diễn bằng tombstone thay vì xóa ngay mọi bản sao cũ. Một key có thể xuất hiện trong memtable và nhiều file vì các phiên bản mới hơn che các phiên bản cũ. Engine phải biết thứ tự phiên bản để trả về giá trị mới nhất hoặc kết luận key đã bị xóa.

Secondary index cũng phải theo lifecycle của data: có thể có index trong memory cho memtable và index riêng cho mỗi SSTable; flush/compaction phải tạo hoặc hợp nhất phần index tương ứng. Việc index đi cùng immutable table giúp publication/version đồng bộ hơn, nhưng query phụ có thể phải tìm/merge nhiều index view rồi quay về primary key để lấy row. “Thêm index” trong LSM vì thế có thể tăng memory, flush work và compaction work.

### Lần theo một thao tác trong skip list

Tìm key bắt đầu ở level cao nhất: đi sang phải khi key kế tiếp còn nhỏ hơn key cần tìm; khi gặp key lớn hơn, hạ xuống level thấp hơn từ node hiện tại. Lặp lại tới level 0 để tìm key hoặc vị trí chèn. Các level thưa giúp bỏ qua nhiều node; level 0 vẫn giữ toàn bộ key theo thứ tự. Số level tối đa được chọn theo quy mô dự kiến của cấu trúc, còn chiều cao từng node được chọn ngẫu nhiên lúc insert.

Khi chèn, thuật toán lưu predecessor ở mỗi level liên quan, tạo node có chiều cao đã chọn, rồi nối các forward pointer tương ứng. Delete đảo các pointer của predecessor qua node kế tiếp ở từng level; nó không cần cân bằng bằng rotation như tree. Ví dụ level thấp nhất chứa `1→3→5→7→10`, còn level trên có `1→5→10`: tìm `7` đi `1→5`, thấy `10` vượt quá thì hạ level tại `5`, rồi bước tới `7`. Đây là lý do skip list có search kỳ vọng logarithmic dù cấu trúc là linked list nhiều tầng.

Concurrency vẫn cần protocol: nếu writer cập nhật nhiều level, reader không được coi node là hoàn tất trước khi các liên kết cần thiết đã được publish. Một thiết kế có thể dùng cờ `fully_linked` đặt sau khi CAS cài xong mọi pointer; node bị xóa cũng cần reclamation an toàn như reference counting/hazard pointers để reader đang giữ pointer không truy cập vùng đã giải phóng. Những chi tiết này phụ thuộc implementation; skip list không tự động trở thành concurrent-safe chỉ nhờ có nhiều level.

### Secondary index gắn với vòng đời SSTable

Mô hình **SSTable-Attached Secondary Index (SASI)** được sách dùng làm ví dụ: mỗi SSTable có index thứ cấp riêng, được tạo cùng lúc memtable flush thành table; memtable đang hoạt động cũng có index trong memory. Khi query theo field không phải primary key, engine tìm key trong các index view của memtable và các SSTable, hợp nhất candidate giống lookup LSM, rồi dùng primary key lấy record. Compaction tạo SSTable mới thì tạo index tương ứng; index cũ được thay cùng table cũ khi view mới publish.

Ưu điểm là index đi theo đúng lifecycle của immutable table, không phải cập nhật một cấu trúc global tại chỗ cho mỗi record. Đổi lại, query/index build/flush phải tính trên nhiều component; secondary index tăng RAM, thời gian flush và bytes compaction, và candidate vẫn cần reconcile theo version. SASI ở đây là ví dụ triển khai trong sách, không phải khẳng định mọi bản Cassandra hiện nay dùng cùng implementation hay semantics.

## Theo một key qua memtable và hai SSTable

Giả sử ta chỉ xét lượt đọc mới nhất; `v1 < v2 < v3` là thứ tự logic của ba thao tác trên cùng key. Để dễ theo dõi, dùng một key `member:42`: ghi `basic`, sửa thành `pro`, rồi xóa. Mỗi lần ghi có record trong WAL; sau khi được flush an toàn, record tương ứng nằm trong SSTable.

| Trạng thái | Memtable hiện tại | SSTable mới B | SSTable cũ A | Giá trị logic mới nhất |
| --- | --- | --- | --- | --- |
| Sau lần ghi đầu và flush | — | — | `member:42 = basic (v1)` | `basic` |
| Sau lần sửa và flush | — | `member:42 = pro (v2)` | `member:42 = basic (v1)` | `pro` |
| Sau lần xóa, trước flush | `member:42 = TOMBSTONE (v3)` | `member:42 = pro (v2)` | `member:42 = basic (v1)` | Không có key `member:42` |

Lượt đọc nhìn thấy tombstone mới hơn nên không trả về `pro` hay `basic`. Nếu chỉ xóa `member:42` khỏi memtable mà không ghi tombstone, lần đọc sau có thể trả lại `pro` từ SSTable B. Bản ghi xóa vì thế phải tồn tại đủ lâu để che những bản cũ.

Giờ giả sử A còn `member:43 = active`, B còn `member:44 = trial`, và truy vấn quét khoảng `[member:42, member:45)`. Các iterator hợp nhất theo thứ tự key; nhóm các phiên bản của `member:42` rồi loại nhóm này vì phiên bản mới nhất là tombstone. Kết quả là `member:43 = active`, `member:44 = trial`. Ví dụ dùng thứ tự phiên bản đơn giản; transaction snapshot có thể chỉ nhìn thấy các phiên bản cũ hơn, còn database phân tán có thể dùng timestamp và quy tắc giải quyết xung đột riêng.

```mermaid
flowchart LR
    M["Memtable<br/>42 = TOMBSTONE v3"] --> H["Merge theo key<br/>chọn version nhìn thấy"]
    B["SSTable B<br/>42 = pro v2<br/>44 = trial"] --> H
    A["SSTable A<br/>42 = basic v1<br/>43 = active"] --> H
    H --> O["42 bị ẩn<br/>43 = active<br/>44 = trial"]
```

## Đọc phải hợp nhất nhiều nguồn

Một lookup có thể kiểm tra memtable, immutable memtable đang chờ flush, rồi các SSTable từ mới tới cũ. Engine dùng metadata như min/max key, sparse index, cache và Bloom filter để bỏ qua file không thể chứa key. Bloom filter có thể báo “chắc chắn không có” hoặc “có thể có”; nó không gây false negative nhưng có thể có false positive.

SSTable thường giữ record đã sắp trong các block, cùng index trỏ tới block hoặc offset của record. Sparse index lưu một số key mốc thay vì giữ mọi key trong RAM; từ key mốc, engine đọc block phù hợp để xác nhận kết quả. Block có thể được nén để giảm dung lượng và băng thông đọc, đổi lại engine phải tốn CPU giải nén. Bloom filter chỉ giúp với câu hỏi point lookup: key có thể nằm trong file này không? Nó không loại được file cho một range query, vì range có thể chứa rất nhiều key.

Với range scan, mỗi nguồn đã sort mở một iterator. Engine giữ key tiếp theo của mỗi iterator trong một min-heap, lấy key nhỏ nhất, tiến iterator tương ứng rồi đưa key kế vào heap. Nếu cùng key xuất hiện ở vài nguồn, engine gom các phiên bản đó và áp dụng thứ tự version/tombstone trước khi trả row. Như ví dụ trên, `member:42` bị loại nhưng các key khác trong khoảng vẫn đi ra theo thứ tự. Việc merge theo iterator giữ bộ nhớ gần với số nguồn đang đọc thay vì nạp toàn bộ SSTable vào RAM, nhưng càng nhiều nguồn thì càng có nhiều lần dò và đối chiếu.

## Compaction thu gọn lịch sử

**Compaction** hợp nhất các SSTable, chọn phiên bản còn hiệu lực, loại bỏ tombstone khi an toàn và tạo file mới. Công việc nền này giúp hạn chế số file phải đọc nhưng tiêu thụ CPU, I/O và dung lượng tạm thời. Trong lúc compaction chạy, hệ thống có thể cạnh tranh tài nguyên với truy vấn và ghi của ứng dụng.

Các file đầu vào vẫn phải phục vụ read cho tới khi output hoàn chỉnh và table view mới được công bố. Vì thế, compaction cần chỗ trống để giữ input lẫn output tạm thời; xóa input quá sớm sẽ làm mất dữ liệu hoặc khiến reader đang chạy không còn file để đọc. Tombstone chỉ có thể bị bỏ khi engine biết chắc không còn bản cũ nằm ngoài tập file được hợp nhất, không có snapshot cần phiên bản đó, và các điều kiện giữ dữ liệu của engine đã thỏa. Với hệ thống phân tán, thời gian chờ replica nhận delete cũng có thể ảnh hưởng thời điểm thu tombstone.

Một lệnh delete làm key biến mất khỏi kết quả logic ngay khi transaction nhìn thấy tombstone, nhưng không đồng nghĩa byte cũ bị xóa vật lý ngay. Chúng có thể còn trong SSTable cũ tới khi compaction được phép bỏ phiên bản. Ngược lại, vì SSTable bất biến, một snapshot có thể chỉ cần lưu danh sách file thuộc table view sau khi trạng thái trong memtable đã được flush; file đó phải được giữ lại tới khi snapshot không còn cần nó.

Hai chiến lược phổ biến tạo ra những đánh đổi khác nhau:

- **Size-tiered compaction** giữ các file/run có kích thước gần nhau rồi hợp nhất chúng thành run lớn hơn. Nó thường ghi lại ít dữ liệu hơn mỗi đợt, nhưng có thể giữ nhiều phiên bản và dùng thêm dung lượng.
- **Leveled compaction** thường để các file ở L0 chồng lấp key range; ở các level sau, range của file thường không chồng lấp. Khi một level vượt ngưỡng, engine hợp nhất file được chọn cùng những file ở level kế có range giao nhau, rồi chia output thành các file mới. Cách này thường giới hạn số file cần đọc, nhưng một key có thể bị ghi lại qua nhiều level.

Tên và chi tiết của chiến lược khác nhau giữa engine. Một số hệ thống dùng hybrid, hoặc chọn file theo cửa sổ thời gian cho dữ liệu có thời hạn. Size-tiered có thể bị table starvation nếu các lần merge tạo output nhỏ, khiến các file già hơn ít được compact cùng nhau và tombstone phải nằm lại lâu hơn; leveled thường giảm read work nhưng trả thêm write work. Không có một chính sách thắng cho mọi dữ liệu.

Nếu tốc độ ghi lâu dài cao hơn khả năng flush và compaction, số file chờ xử lý và lượng compaction debt sẽ tăng. Memtable mới cuối cùng cũng có thể hết chỗ chờ flush; một số engine áp dụng backpressure hoặc write stall để tránh dùng hết dung lượng. Vì vậy benchmark trên database mới tạo thường đánh giá thiếu chi phí steady state: compaction chưa kịp tích lũy nên chưa tranh cùng băng thông đĩa với write.

## Đọc, ghi và dung lượng được đánh đổi

LSM thường giảm ghi ngẫu nhiên tại đường đi foreground, nhưng WAL, flush và compaction vẫn ghi byte xuống storage. Theo định nghĩa trong DDIA, **write amplification** là tổng byte ghi xuống storage chia cho số byte cần ghi nếu cùng workload chỉ append vào một log không có index. Một số metric vận hành dùng byte logical ứng dụng làm mẫu số hoặc đếm số thao tác I/O, nên phải nêu rõ mẫu số. **Read amplification** có thể đo bằng số file/block được chạm hoặc byte đọc cho lượng dữ liệu trả về. **Space amplification** so dung lượng vật lý với dữ liệu live hiện tại. Khi so sánh, phải dùng cùng định nghĩa và cùng workload.

Gộp nhiều record thành lượt ghi tuần tự thường dùng băng thông storage tốt hơn việc cập nhật các page rải rác, đặc biệt trên HDD. SSD không có seek cơ học nên khoảng cách thường nhỏ hơn, nhưng NAND vẫn phải xóa theo block và FTL có thể phải di chuyển page còn sống để gom chỗ trống. Vì vậy pattern ghi và garbage collection của thiết bị vẫn ảnh hưởng chi phí thực tế.

Đây là ba chiều có liên hệ. Tăng compaction có thể giảm số file cần xét khi đọc nhưng tăng ghi nền. Trì hoãn compaction có thể giảm áp lực ghi ngay lúc này nhưng làm tăng file, tombstone, đọc và dung lượng. Định lý RUM nhắc rằng read, update/write và memory có những đánh đổi; nó là khung suy nghĩ, không phải công thức cấu hình.

Một Bloom filter lớn có thể giảm lần đọc file không liên quan, nhưng tốn RAM. Cache block giúp tăng hit rate, nhưng cache quá nhỏ hoặc workload đổi liên tục sẽ làm lợi ích thấp. Chọn cấu hình cần workload thực: tỷ lệ get/put/delete, kích thước value, phân bố key, read-after-write, độ trễ yêu cầu và tốc độ storage.

## Các họ lưu trữ liên quan

Bitcask không có memtable riêng: record được append thẳng vào logfile, còn keydir trong RAM trỏ tới vị trí mới nhất của mỗi key. Vì keydir cần chứa mọi key nên nó phải được dựng lại từ log khi khởi động; cách này hợp point lookup hơn range scan và không cần một WAL thứ hai tách khỏi data log. Compaction log vẫn cần loại bản cũ và cập nhật lại các vị trí trong keydir.

WiscKey giữ key đã sắp trong LSM nhưng đưa value lớn vào value log. Vì key thường nhỏ hơn value, compaction có thể di chuyển ít byte hơn. Khi range scan, các key đi theo thứ tự còn việc đọc value có thể trở thành random I/O; thu hồi value cũ cần xác định key nào còn sống và cập nhật các con trỏ sau khi chuyển value.

Các tầng bên dưới cũng có log và gom dữ liệu: database, filesystem và SSD flash translation layer (FTL) có thể lần lượt buffer, ghi lại hoặc di chuyển block. Trên NAND SSD, erase thường áp dụng cho block gồm nhiều page; trước khi xóa block còn page đang dùng, FTL phải chuyển các page sống sang chỗ khác. Các luồng ghi lệch ranh giới hoặc nhiều tầng không biết lịch thu hồi của nhau có thể tạo thêm fragmentation, garbage collection và write amplification. Vì vậy “append-only” ở tầng database không có nghĩa toàn bộ storage stack không ghi lại dữ liệu; mức lợi ích còn phụ thuộc filesystem, FTL, alignment và thiết bị.

## Khi nào LSM đáng cân nhắc?

LSM phù hợp với một số workload có nhiều ghi, ghi theo key và chấp nhận compaction nền. B-tree có thể phù hợp hơn khi cần lookup/range ổn định trên dữ liệu đã tổ chức, hoặc khi độ trễ read cần ít tầng hợp nhất. Kết luận phải phụ thuộc implementation, thiết bị và workload đo được.

Khi theo dõi một LSM, quan sát write stall, số file mỗi level, pending compaction bytes, độ trễ p95/p99, cache hit, Bloom filter usefulness, dung lượng tombstone và tốc độ ghi storage. Một hệ thống báo ghi nhanh nhưng compaction tụt xa có thể chỉ đang trì hoãn chi phí.

## Tự kiểm tra

**Vì sao LSM vẫn ghi nhiều byte xuống đĩa dù foreground chủ yếu append?** Vì compaction hợp nhất và ghi lại các key/value còn sống qua nhiều file.

**Bloom filter trả lời “có thể có” thì có nghĩa key chắc chắn tồn tại không?** Không. Cần đọc file để xác nhận; chỉ câu trả lời “chắc chắn không” mới bỏ qua file an toàn.

**Tombstone có thể xóa ngay không?** Không phải lúc nào cũng được. Một bản sao cũ ở file khác có thể làm key sống lại nếu tombstone bị bỏ trước khi compaction hợp nhất phạm vi liên quan an toàn.

**Nếu compaction liên tục chậm hơn tốc độ ghi thì điều gì thay đổi trước?** File và dữ liệu chờ compaction tích lại; read phải dò nhiều nguồn, dung lượng tạm giảm, rồi engine có thể stall hoặc throttle write. Tăng số worker chỉ giúp nếu CPU hoặc compaction concurrency là nút thắt; nó không tự tạo thêm băng thông storage.

Đọc tiếp: [SSTable lookup và hợp nhất phiên bản](/vi/notes/database/lsm-lookup-and-reconciliation/) đi sâu vào block, filter và multiway merge; [compaction và write amplification](/vi/notes/database/lsm-compaction-and-amplification/) theo dõi các level và ngân sách I/O.

Nguồn đọc: *Designing Data-Intensive Applications*, bản 2, chương 4, PDF trang 140–148 và 153–156; *Database Internals*, chương 7, PDF trang 220–270, gồm log append-only, index, LSM, SSTable, Bloom filter, skip list, compaction, Bitcask, WiscKey và tương tác giữa các tầng log.
