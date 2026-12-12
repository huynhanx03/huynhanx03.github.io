---
title: "Đọc sâu: SSTable lookup và hợp nhất phiên bản"
category: "Database"
description: "Theo một lần đọc qua memtable, Bloom filter, index và SSTable; sau đó hợp nhất các phiên bản theo snapshot và tombstone."
updated: 2026-10-27
translationKey: "database/lsm-lookup-and-reconciliation"
---

Một khóa không nhất thiết chỉ có một bản ghi trong LSM. Chẳng hạn, **cart:42** có thể còn bản cũ trong SSTable, bản mới trong SSTable khác và một tombstone trong memtable. Câu hỏi của một lần đọc vì thế không chỉ là “bản ghi này nằm ở file nào?” mà còn là “read view này được phép nhìn thấy phiên bản nào?”.

Bài này lần theo hai việc thường bị gộp làm một: **merge-iteration** sắp các bản ghi từ nhiều nguồn theo thứ tự; **reconciliation** quyết định phiên bản nào có ý nghĩa với lần đọc. Tên gọi và chi tiết nội bộ thay đổi giữa các engine, nhưng vấn đề về phiên bản cũ, bản xóa và trạng thái phục hồi vẫn phải được giải quyết. Bài nền [LSM và lưu trữ tối ưu cho ghi](/vi/notes/database/lsm-and-write-optimized-storage/) đã giới thiệu đường ghi; bài này đi sâu vào đường đọc.

## Một lần đọc phải tìm đúng phiên bản trong đúng read view

Hãy theo dõi một giỏ hàng qua ba lần ghi:

| Nguồn | Khóa | Phiên bản |
| --- | --- | --- |
| SSTable cũ | **cart:42** | **basic**, sequence 4 |
| SSTable mới | **cart:42** | **pro**, sequence 9 |
| Memtable hiện tại | **cart:42** | tombstone, sequence 12 |

Nếu ứng dụng đọc theo snapshot có sequence 6, nó chưa được thấy hai thay đổi ở sequence 9 và 12; giá trị nhìn thấy là **basic**. Snapshot 10 thấy **pro**, vì tombstone sequence 12 còn ở tương lai của snapshot ấy. Read view mới nhất, ở sequence 12 trở đi, thấy tombstone và trả về “không tồn tại”.

Đây là mô hình dễ học cho một engine có sequence tăng dần. Nó không phải hợp đồng chung của mọi database: một engine có thể dùng timestamp, transaction state hoặc quy tắc hiển thị phức tạp hơn. Chẳng hạn, tài liệu RocksDB mô tả snapshot theo sequence number, đồng thời lưu ý một số chế độ transaction cần kiểm tra visibility bổ sung. Điều quan trọng là không được dùng bản ghi mới nhất tuyệt đối nếu read view đang yêu cầu trạng thái cũ hơn.

## Tìm point key từ những kiểm tra rẻ tới lần đọc block

Một lần tìm point key có thể tránh đọc nhiều file bằng cách lần lượt loại bỏ những nơi chắc chắn không chứa khóa:

1. **Chọn read view.** Xác định các memtable và SSTable mà lần đọc được phép quan sát, dựa trên snapshot hoặc transaction context.
2. **Kiểm tra memtable.** Tìm trong memtable hiện tại và các memtable đang flush. Nguồn mới hơn có thể chứa giá trị thay đổi hoặc tombstone.
3. **Loại SSTable ngoài phạm vi.** Metadata về khoảng khóa có thể loại file nếu khóa nằm ngoài phạm vi file. Metadata này chỉ là một phép sàng; khoảng chồng lấn không chứng minh khóa có mặt.
4. **Hỏi filter nếu loại filter phù hợp đã được tạo.** Bloom filter có thể trả lời chắc chắn “không có trong tập khóa đã lọc” hoặc “có thể có”.
5. **Dùng index tìm block ứng viên.** Fence key hoặc index block thu hẹp vị trí cần đọc.
6. **Đọc và tìm trong data block.** Block có thể đã ở cache; nếu chưa, engine cần đọc, kiểm tra integrity theo cơ chế của nó, giải nén nếu cần, rồi tìm khóa theo comparator.
7. **So phiên bản đủ để trả lời.** Kết hợp ứng viên với các nguồn mới hơn hoặc cũ hơn khi snapshot yêu cầu; chỉ trả giá trị sau khi xử lý version và tombstone đúng cách.

```mermaid
flowchart LR
  R["Read view / snapshot"] --> M["Memtables"]
  R --> T["SSTable candidates"]
  T --> G["Key-range metadata"]
  G --> F["Bloom filter: definitely absent / maybe"]
  F --> I["Index block"]
  I --> D["Data block"]
  M --> V["Reconcile visible versions"]
  D --> V
  V --> O["Value or not found"]
```

Thứ tự thực tế còn tùy layout level và cache. Ví dụ, engine có thể kiểm tra các file L0 chồng lấn trước rồi áp dụng quy tắc level cho các file còn lại. Filter âm chỉ bỏ qua được đúng tập khóa mà filter đại diện; nó không giải quyết phiên bản nào thắng, không thay index, và cũng không phải cách quét một dải khóa. Range scan cần iterator có thứ tự.

## Bloom filter: nhanh nhờ chấp nhận false positive

Bloom filter là mảng bit gắn với một tập khóa. Khi thêm khóa, nhiều hàm băm xác định các vị trí bit cần bật. Khi hỏi khóa:

- Nếu **ít nhất một bit đang tắt**, khóa chắc chắn không nằm trong tập đã đưa vào filter.
- Nếu **mọi bit đều bật**, khóa chỉ *có thể* nằm trong tập. Nhiều khóa khác nhau có thể đã bật trùng các vị trí đó.

Ví dụ với mảng 16 bit và ba vị trí băm mỗi khóa: **key1** bật {3, 5, 10}, **key2** bật {5, 8, 14}. Khóa chưa từng thêm **key3** lại băm ra {3, 10, 14}; filter trả “có thể có”. Đây là **false positive**: engine đọc thừa một block hoặc file rồi phát hiện khóa không có. Nếu **key4** băm ra {5, 9, 15}, trong đó bit 9 và 15 vẫn bằng 0, engine có thể bỏ qua nguồn ấy.

Với một Bloom filter được tạo đúng từ cùng tập khóa và được hỏi theo cùng chính sách khóa, false positive được chấp nhận còn false negative thì không: kết quả âm phải cho phép bỏ qua nguồn mà không làm mất kết quả. Filter không bảo vệ khỏi file hỏng, format mismatch hay lỗi implementation; các vấn đề đó cần integrity check và recovery riêng.

### Tỷ lệ false positive đổi lấy bộ nhớ

Tăng số bit trên mỗi khóa thường làm giảm false positive nhưng tiêu tốn thêm bộ nhớ. Quy tắc gần đúng trong *Designing Data-Intensive Applications* (DDIA) là khoảng 10 bit mỗi khóa cho tỷ lệ false positive khoảng 1%; thêm 5 bit mỗi khóa có thể giảm tỷ lệ này khoảng mười lần. Đây là điểm bắt đầu để hiểu đánh đổi, không phải cấu hình tối ưu cho mọi engine hay workload.

Thử tính quy mô: 10 triệu khóa nhân 10 bit là 100 triệu bit, tức khoảng **12,5 MB** cho riêng mảng bit thô, chưa tính làm tròn theo block, metadata và cấu trúc quản lý. Chi phí thường được tính theo dữ liệu mà các SSTable giữ, không chỉ theo số khóa đang còn sống ở tầng logic: phiên bản cũ và tombstone có thể còn nằm trong file chờ compaction. Nhiều filter có thể cộng lại thành một phần đáng kể của cache.

Chi phí ấy đáng trả đến đâu phụ thuộc tần suất đọc khóa không tồn tại, số SSTable ứng viên và giá của lần đọc bị tránh. Bloom filter giúp nhiều nhất với point lookup; query đọc nhiều khóa đã biết trước hoặc range scan có thể hưởng lợi ít hơn. Cũng cần phân biệt filter được ghim trong RAM với filter được cache theo block. RocksDB hỗ trợ các lựa chọn filter toàn file, filter chia partition và cách cache index/filter; layout cụ thể ảnh hưởng lượng RAM tối đa phải nạp cho một lần đọc.

## Bên trong một SSTable: index đưa ta tới block

SSTable là file bất biến được ghi theo thứ tự comparator. Ở mức học khái niệm, nó có **data blocks**, **index**, và có thể có **filter hoặc metadata**. Một index thưa không cần giữ con trỏ cho mọi record: nó có thể giữ fence key để xác định block có khoảng khóa bao phủ key cần tìm. Sau đó engine chỉ cần quét bên trong block ấy. Một số format chọn index khác hoặc chia index/filter thành nhiều partition.

```mermaid
flowchart TB
  Q["Tìm key k"] --> X["Index: block nào bao phủ k?"]
  Q --> Y["Filter: file/partition có thể chứa k?"]
  Y -->|maybe| X
  X --> B1["Data block 1"]
  X --> B2["Data block 2"]
  B1 --> C["Đọc từ block cache hoặc storage"]
  B2 --> C
```

Sơ đồ diễn tả quan hệ tham chiếu, không khẳng định mọi định dạng có cùng thứ tự byte. Một định dạng RocksDB BlockBasedTable cụ thể đặt các block dữ liệu cùng các meta block, và footer chứa handle để tìm index/metaindex; metaindex trỏ tới filter/properties khi có. Tài liệu của RocksDB cũng phân biệt filter toàn file, filter chia partition và một dạng filter theo block cũ. Vì vậy không nên dạy “mọi SSTable có đúng một Bloom filter ở vị trí X” như một quy tắc phổ quát.

Kích thước block là một đánh đổi. Block nhỏ giảm lượng dữ liệu phải đọc thừa cho point lookup, nhưng tăng số block, metadata và thao tác I/O. Block lớn hợp với đọc tuần tự hơn, nhưng một point lookup có thể kéo thêm nhiều byte vào cache. Compression giảm byte lưu trữ và byte đọc, đổi lại cần CPU để giải nén. Prefix compression hoặc encoding của format có thể giảm kích thước thêm nữa; cách tìm và giải mã phụ thuộc layout cụ thể.

## Multiway merge sắp thứ tự; reconciliation chọn giá trị

Mỗi memtable hoặc SSTable có iterator riêng. Để tạo một luồng có thứ tự từ **k** iterator, merge-iteration giữ phần tử đầu của mỗi nguồn trong min-heap:

1. Đưa đầu iterator còn dữ liệu vào heap.
2. Lấy phần tử nhỏ nhất theo comparator.
3. Tiến iterator đã cung cấp phần tử ấy, rồi đưa phần tử kế tiếp vào heap.
4. Khi xuất hiện nhiều phiên bản của cùng user key, gom chúng lại để reconciliation quyết định bản nào thuộc read view.

Nếu tiêu thụ **n** record từ **k** nguồn, heap cần khoảng **O(k)** bộ nhớ và thao tác chọn phần tử thường tốn **O(log k)**; toàn bộ phép merge có chi phí khoảng **O(n log k)**. Đây là cách tránh nạp toàn bộ file vào RAM rồi sort lại.

Merge-iteration tự nó chỉ tạo thứ tự. Nó không thể tự kết luận bản ghi đầu tiên theo thứ tự byte là kết quả cuối. Reconciliation cần metadata của record—chẳng hạn timestamp hay sequence number—để quyết định phiên bản nào mới hơn và có thể nhìn thấy. Bản cũ bị phiên bản mới hơn che thì không được trả cho client; tombstone che giá trị cũ dù tombstone không phải giá trị để trả về.

Quay lại **cart:42**:

| Read view | Bỏ qua | Phiên bản nhìn thấy mới nhất | Kết quả |
| --- | --- | --- | --- |
| Snapshot 6 | **pro@9**, tombstone **@12** vì nằm sau snapshot | **basic@4** | **basic** |
| Snapshot 10 | tombstone **@12** vì nằm sau snapshot | **pro@9** | **pro** |
| Snapshot 12 | Không có | tombstone **@12** | Không tồn tại |

Ký hiệu **@** trong bảng là sequence trong ví dụ. Trong RocksDB, các update được gắn sequence number và snapshot thông thường cho phép đọc các update tới sequence snapshot; tài liệu chính thức nêu ngoại lệ rằng một số chế độ transaction có quy tắc visibility phức tạp hơn. Hãy dùng bảng như mô hình tư duy, không sao chép nó thành quy tắc nội bộ của một engine khác.

Range scan cũng phải áp dụng cùng logic cho từng user key trong luồng merge: gom các phiên bản của key, chọn kết quả mà snapshot thấy, bỏ key nếu kết quả là tombstone, rồi mới chuyển sang key tiếp theo. **Range tombstone** còn che một khoảng key; ranh giới bao gồm hay loại trừ và tương tác với file boundaries phải được xử lý đúng. Nếu loại tombstone trước khi mọi bản cũ bên dưới không còn có thể xuất hiện, dữ liệu đã xóa có thể sống lại.

## Flush và compaction phải đổi read view an toàn

Khi memtable cần flush, writer chuyển sang memtable mới; memtable cũ vẫn phải tham gia đọc trong khi SSTable đang được ghi. File đích chưa hoàn tất không được xem như bảng đọc hợp lệ. Khi nội dung đã sẵn sàng, engine công bố một read view mới, trong đó SSTable thay cho memtable đã flush. WAL chỉ được thu hồi theo thứ tự bảo đảm rằng sau crash, recovery vẫn có đủ dữ liệu—từ SSTable đã công bố hoặc từ WAL còn giữ. Mốc sync và format manifest chính xác phụ thuộc engine.

```mermaid
flowchart LR
  W["Write"] --> L["WAL"]
  W --> M["Active memtable"]
  M -->|switch| I["Immutable memtable: still readable"]
  M --> N["New active memtable"]
  I --> S["Write complete SSTable"]
  S --> P["Publish new table/read view"]
  P --> R["Retire flushed memtable"]
  P --> C["Reclaim WAL only when recovery state is safe"]
```

Một flush an toàn duy trì ba sự thật: ghi mới vào đúng memtable; reader không mất dữ liệu trong lúc chuyển; và WAL không bị bỏ trước khi dữ liệu tương ứng có thể khôi phục. Database Internals mô tả việc chuyển memtable, giữ cả hai phía cho đọc, thay chúng trong table view và trim WAL sau flush. DDIA giải thích rằng file SSTable dở có thể được bỏ sau crash trong khi WAL vẫn là nguồn khôi phục. RocksDB dùng MANIFEST/Version Edit để ghi trạng thái file và phục hồi một phiên bản nhất quán; đây là ví dụ implementation, không phải yêu cầu mọi engine phải dùng file mang đúng tên ấy.

Compaction cũng tạo file output mới rồi đổi table view. Reader đang dùng view cũ cần tiếp tục đọc được các file đầu vào của view ấy; reader mới chuyển sang output sau khi view mới được công bố. Chỉ thu hồi file cũ khi không còn reader nào cần nó. Các compaction chạy đồng thời cũng không được cùng thay thế một input theo cách làm mất hoặc nhân đôi trạng thái.

Tombstone chỉ được loại khỏi lịch sử khi engine biết không còn bản cũ nào có thể bị nó che và không còn snapshot cần phiên bản trước đó. Với database phân tán, thời gian giữ dữ liệu xóa có thể còn phụ thuộc vào replica chưa bắt kịp và quy trình repair. Các điều kiện cụ thể thuộc chính sách compaction/replication của engine; bài [compaction và write amplification](/vi/notes/database/lsm-compaction-and-amplification/) sẽ đi sâu vào việc thu gọn lịch sử và ngân sách I/O.

## Tự kiểm tra

**Bloom filter trả “có thể có” thì đã đủ để trả record chưa?** Chưa. Nó chỉ cho biết có thể bỏ qua file hay cần kiểm tra sâu hơn bằng index và data block.

**Vì sao snapshot 6 vẫn thấy basic@4 dù một SSTable mới có pro@9?** Vì pro@9 nằm sau mốc snapshot. Read phải tìm phiên bản mới nhất mà snapshot được phép thấy, không phải phiên bản mới nhất tuyệt đối.

**Có thể bỏ WAL khi memtable vừa bắt đầu flush không?** Không. Flush mới bắt đầu chưa tạo ra dữ liệu SSTable hoàn chỉnh và trạng thái recovery an toàn. Chỉ thu hồi WAL khi engine bảo đảm một trong các trạng thái đã được lưu đủ để phục hồi dữ liệu.

**Đọc tiếp:** [Bài nền về LSM](/vi/notes/database/lsm-and-write-optimized-storage/), rồi đến [compaction và write amplification](/vi/notes/database/lsm-compaction-and-amplification/). Để xem một triển khai cụ thể, đọc tài liệu chính thức của [RocksDB Bloom filter](https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter), [BlockBasedTable format](https://github.com/facebook/rocksdb/wiki/Rocksdb-BlockBasedTable-Format), [snapshot](https://github.com/facebook/rocksdb/wiki/Snapshot) và [MANIFEST](https://github.com/facebook/rocksdb/wiki/MANIFEST).
