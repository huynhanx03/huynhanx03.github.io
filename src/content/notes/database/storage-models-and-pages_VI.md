---
title: "Database lưu dữ liệu như thế nào: row, column và page"
category: "Database"
description: "Theo dữ liệu từ bản ghi logic xuống các khối lưu trữ để hiểu row store, column store, page, buffer và vì sao bố cục vật lý ảnh hưởng hiệu năng."
updated: 2026-11-05
translationKey: "database/storage-models-and-pages"
---

Ứng dụng yêu cầu “đơn hàng số 42”, nhưng ổ đĩa không biết đơn hàng là gì. Nó chỉ đọc và ghi các vùng byte. Database phải biến ý nghĩa logic của một dòng thành định dạng vật lý, tìm đúng vùng chứa dòng đó, đưa vùng ấy vào bộ nhớ và giữ cho các cập nhật có thể phục hồi sau lỗi.

## Một request đi qua DBMS ra sao?

Trong mô hình client/server, ứng dụng gửi query qua transport tới database node. Query processor parse và validate cú pháp/đối tượng; access control kiểm tra quyền; optimizer dùng schema, statistics và data placement để chọn execution plan. Execution engine chạy các operator trong plan, có thể gọi storage engine cục bộ hoặc gửi công việc tới node khác trong cluster.

Storage engine thường phối hợp nhiều bộ phận: transaction manager theo dõi begin/commit/abort; bộ phận concurrency control giải quyết xung đột bằng lock, MVCC hoặc cơ chế khác; access method như heap, hash hay B-tree tìm dữ liệu; buffer manager giữ page đang dùng trong RAM; recovery manager dùng log để khôi phục sau crash. Tên module và ranh giới thay đổi theo sản phẩm, và tối ưu hiệu năng có thể ghép chúng chặt hơn sơ đồ khái niệm.

Điều này giúp đặt câu hỏi đúng khi chậm: client chờ network hay server queue? Optimizer chọn sai plan? Lock manager đang đợi? Buffer manager miss liên tục? Storage device chậm? Nếu chỉ nhìn thời gian tổng, các nguyên nhân khác nhau dễ bị nhầm thành “database chậm”.

Ví dụ `SELECT total FROM orders WHERE id=42`: transport nhận request; parser kiểm tra SQL; quyền được xác thực; optimizer so sánh table scan với primary-key lookup; execution engine gọi access method; B-tree tìm page chứa key; buffer manager trả page từ cache hoặc yêu cầu đọc; concurrency control áp dụng quy tắc để xác định dòng mà transaction được phép thấy (MVCC là một cách triển khai); kết quả quay về client. Mỗi bước có thể trở thành bottleneck khác nhau và có metric riêng.

## Workload là một trục phân loại khác

**OLTP** thường xử lý nhiều request ngắn, giao dịch nhỏ và point/range lookup; **OLAP** thường quét dữ liệu lớn để aggregate; **HTAP** kết hợp cả hai nhưng phải xử lý cạnh tranh tài nguyên giữa scan/ingest và giao dịch tương tác. Một database cũng có thể tách hot data thường truy cập, cold history lưu lâu và blob lớn sang cách lưu khác. Đây là các mô hình workload chứ không phải loại file format bắt buộc: row/column layout, RAM/disk và SQL/NoSQL là những trục phân loại khác nhau.

## Từ bảng đến file và page

Một DBMS thường phân biệt ít nhất ba lớp: cấu trúc logic mà ứng dụng truy vấn, cấu trúc lưu trữ của storage engine, và thiết bị hoặc filesystem cuối cùng giữ byte. Cùng một `SELECT` có thể đi qua parser, optimizer, access method, buffer manager rồi mới yêu cầu đọc page từ hệ điều hành.

Đĩa và SSD đều truyền dữ liệu theo đơn vị lớn hơn một giá trị SQL đơn lẻ. Database gom nhiều bản ghi hoặc mục index vào **page** (còn gọi là block trong một số ngữ cảnh). Page là đơn vị phổ biến để cache, đọc, ghi và quản lý không gian. Kích thước và định dạng page phụ thuộc engine: PostgreSQL 14 thường dùng page 8 KiB; InnoDB mặc định dùng page index 16 KiB, trừ khi cấu hình lúc khởi tạo instance khác đi. Đó là ví dụ theo sản phẩm, không phải quy tắc chung.

Một bảng lớn có thể trải trên nhiều page. Engine cần cách tìm page, tìm dòng bên trong page, và xử lý khi dòng lớn hơn phần trống còn lại. Nó cũng cần phân biệt page dữ liệu với page index và metadata. Ở PostgreSQL 14, tài liệu [page layout](https://www.postgresql.org/docs/14/storage-page-layout.html) mô tả header, item identifier và vùng dữ liệu; InnoDB có định dạng record và page riêng được ghi trong [tài liệu InnoDB 8.4](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html).

Database dùng file format riêng để tối ưu đồng thời ba mục tiêu: giảm metadata/space trên mỗi record, tìm record với ít bước/page transfer, và cập nhật ít byte/page nhất có thể. Index là cấu trúc phụ trợ map search key tới row hoặc primary key; nó tốn chỗ và phải được cập nhật cùng dữ liệu, nhưng tránh scan toàn table. Data file thường giữ record, index file giữ đường tra; index-organized engine có thể gộp hai vai trò này trong cùng cây.

Có thể nhìn đường đi từ cấu trúc logic xuống vật lý như sau. Đây là hai cách tổ chức thay thế nhau, không phải mọi database đều tạo đúng một file cho mỗi bảng:

```mermaid
flowchart LR
    T["Bảng logic: orders"] --> S["Storage layout"]
    S --> RF["Row-oriented files"]
    RF --> RP["Data pages"]
    RP --> RR["Record: id, year, amount, customer_id"]
    S --> CF["Column-oriented files"]
    CF --> CP["Pages theo từng cột"]
    CP --> CR["year: 2025, 2025…  |  amount: 18.50, 6.00…"]
```

Trong row store, một page thường chứa nhiều record hoàn chỉnh hoặc gần hoàn chỉnh. Trong column store, các page của `year` và `amount` chứa dãy giá trị cùng cột; khi cần ghép chúng lại theo từng đơn hàng, định dạng phải giữ cách căn hàng hoặc định danh dòng tương ứng. Cách lưu định danh đó thay đổi theo engine và file format.

## Vì sao thiết kế disk-resident khác cấu trúc trong RAM?

HDD phải di chuyển đầu đọc và chờ platter quay để tới vị trí khác; random seek có thể đắt hơn nhiều so với đọc một dải block liền nhau. Vì vậy cấu trúc trên HDD cố giảm số lần nhảy và tận dụng sequential I/O. SSD không có đầu đọc cơ học nên random read thường bớt bất lợi, nhưng page/block transfer, queue depth, controller parallelism và write amplification vẫn quan trọng.

NAND flash thường đọc/ghi theo page nhưng erase theo block lớn hơn. Controller dùng Flash Translation Layer (FTL) ánh xạ logical block tới physical page, gom garbage và dời page còn sống trước khi erase block; do đó write nhỏ/ngẫu nhiên có thể thành nhiều công việc nội bộ. Filesystem và database còn tạo lớp buffering/logging bên trên. Hệ quả: “SSD nhanh” không có nghĩa mọi random write miễn phí, và benchmark nên dùng thiết bị, filesystem, queue và block size giống production.

## Database chạy chủ yếu trong RAM hay trên disk?

“Dữ liệu đang ở RAM” chưa cho biết RAM đang giữ bản chính hay chỉ giữ bản sao để đọc nhanh. Hãy bắt đầu bằng câu hỏi: nếu process hoặc cả máy dừng, hệ thống có chấp nhận mất phần dữ liệu đó không?

| Kiểu hệ thống | RAM đang giữ gì? | Sau khi process/máy dừng |
| --- | --- | --- |
| Cache chỉ giữ bản sao | Kết quả có thể dựng lại từ một nguồn khác | Cache có thể mất; ứng dụng nạp lại từ nguồn chính. Memcached là ví dụ cache-only trong DDIA. |
| Main-memory database | Dữ liệu hoạt động chính, được truy cập trực tiếp trong RAM | Muốn phục hồi phải dựa vào log, snapshot, bản sao ở node khác hoặc kết hợp các cách này; mức dữ liệu đã xác nhận còn lại phụ thuộc chính sách cụ thể. |
| Database lưu dữ liệu trên disk, có buffer cache | Các page đang nóng hoặc vừa được dùng | Bản bền nằm trên storage; cache mất thì lần đọc sau phải nạp page lại. |

Ba hàng này mô tả vai trò của dữ liệu, không phải nhãn đảm bảo cho một sản phẩm. Một main-memory database vẫn có thể ghi dữ liệu bền; một database trên disk vẫn có thể phục vụ phần lớn lần đọc từ RAM nếu working set nằm vừa trong buffer cache. Bộ nhớ RAM rẻ hơn theo mỗi GB so với trước đây và một tập dữ liệu có thể được chia trên RAM của nhiều máy, nhưng dung lượng, chi phí bản sao và khả năng phục hồi vẫn cần được tính.

### Làm sao giữ dữ liệu của main-memory database sau sự cố?

Không có một cách duy nhất. Sách nêu các hướng như RAM có pin dự phòng (hiếm), ghi thay đổi ra log bền, chụp snapshot định kỳ, hoặc giữ bản sao trên máy khác. Khi khởi động lại, hệ thống có thể nạp snapshot rồi phát lại log, hoặc khôi phục từ một bản sao. Các cách này có thể kết hợp, nhưng tạo ra những bảo đảm khác nhau: cần hỏi một lần ghi được xác nhận sẽ sống sót qua loại sự cố nào, và bản sao có thể chậm đến đâu.

Một số hệ thống chỉ ghi log theo luồng nối tiếp và snapshot theo đợt; disk không nhất thiết nằm trên đường đọc thông thường. Vì vậy “in-memory” thường mô tả nơi cấu trúc chính phục vụ truy vấn, chứ không có nghĩa “không dùng disk”. Ngược lại, asynchronous persistence có thể để lại một khoảng dữ liệu gần nhất chưa được ghi bền. DDIA nêu Redis và Couchbase làm ví dụ cho cấu hình ghi disk bất đồng bộ; không nên suy ra mức durability hiện tại của một sản phẩm chỉ từ tên hoặc một chế độ cấu hình trong sách.

### Vì sao main-memory database có thể nhanh hơn?

Chỉ nói “RAM nhanh hơn disk” chưa đủ để giải thích. Database disk-resident cũng thường phục vụ page nóng từ buffer cache; nếu working set vừa RAM, nhiều lần đọc không cần chạm thiết bị. Một engine thiết kế quanh RAM có thể nhanh hơn vì dùng cấu trúc dữ liệu và con trỏ phù hợp cho truy cập bộ nhớ, tránh một phần công việc mã hóa/giải mã bố cục lưu trên disk. Những cấu trúc như set hoặc priority queue cũng dễ dùng trực tiếp trong RAM hơn khi phải duy trì dạng bền trên disk.

DDIA dùng VoltDB, SingleStore, Oracle TimesTen và RAMCloud làm ví dụ về hệ thống hướng tới dữ liệu trong bộ nhớ; sách cũng nhắc Redis và Couchbase trong bối cảnh cấu hình persistence bất đồng bộ. Đây là ví dụ để phân biệt cách tổ chức, không phải cam kết về phiên bản, cấu hình mặc định hay bảo đảm hiện tại. Khi so hiệu năng, phải giữ cùng workload, working set, chính sách durability và replication; so một lần đọc từ RAM với một lần đọc disk lạnh sẽ không công bằng nếu database còn lại đang có buffer cache ấm.

## Row store và column store

### Row layout: lấy nhiều field từ một số ít record

Với **row-oriented storage**, các cột của cùng một dòng nằm gần nhau. Khi ứng dụng lấy toàn bộ một đơn hàng theo khóa, engine có thể đọc một số page chứa đủ các cột của dòng. Bố cục này phù hợp với nhiều workload giao dịch: đọc hoặc sửa một số dòng, thường xuyên thao tác trên nhiều thuộc tính của mỗi dòng.

### Column layout: quét ít field trên nhiều record

Với **column-oriented storage**, các giá trị của cùng một cột được lưu gần nhau. Truy vấn phân tích tính tổng một cột trên hàng triệu dòng có thể đọc chủ yếu cột đó thay vì kéo mọi cột vào bộ nhớ. Giá trị gần nhau cũng thường nén tốt. Đổi lại, dựng lại một dòng đầy đủ có thể cần đọc nhiều vùng cột, và cập nhật từng ô có thể đòi hỏi xử lý khác.

### Vectorization, layout lai và giới hạn theo workload

Không nên biến khác biệt này thành luật “OLTP luôn row, analytics luôn column”. Engine có thể dùng layout lai, lưu cột riêng cho một số trường, hoặc tối ưu nhiều dạng truy vấn. Câu hỏi đúng là workload chủ yếu đọc/ghi đơn vị nào, quét bao nhiêu dữ liệu, và engine thực sự tổ chức page ra sao.

Columnar scan còn có thể xử lý nhiều giá trị cùng type bằng vectorized operation, nén tốt hơn nhờ các giá trị tương tự nằm cạnh nhau, và chỉ đọc cột cần dùng. Row layout thường lợi khi lấy nhiều field của ít record; column layout lợi khi quét nhiều record nhưng chỉ cần vài field. Khi query phải reconstruct row hoặc cập nhật một ô liên tục, chi phí có thể đổi chiều.

## Ước lượng page trước khi benchmark

Giả sử có 1 triệu đơn hàng, mỗi record chiếm trung bình 256 byte; hai cột `year` và `amount` mỗi cột chiếm 8 byte cho mỗi đơn; page là 8 KiB. Ta bỏ qua header, slot, row-identity metadata, index, padding, nén và fragmentation để phép tính chỉ cho thấy ảnh hưởng của layout. Đây là mô hình giấy bút, không phải số đo của PostgreSQL, MySQL hay một thiết bị cụ thể.

Một truy vấn tính tổng `amount` của năm 2025 trong row store chưa có index hay partition phù hợp phải đọc các record để kiểm tra `year`. Nếu cần duyệt cả bảng, lượng dữ liệu gần đúng là `1,000,000 × 256 = 256,000,000` byte, tương đương `256,000,000 ÷ 8,192 ≈ 31,250` page. Column store có thể quét hai cột cần thiết: `year` để lọc và `amount` để cộng. Lượng dữ liệu thô gần `1,000,000 × (8 + 8) = 16,000,000` byte, tương đương khoảng `1,954` page. Trong giả định này, quét cột chạm ít page hơn khoảng 16 lần. Nén, metadata giúp bỏ page, cách nhóm dữ liệu và index có thể làm con số thật khác đi.

Ngược lại, để lấy một đơn hàng bằng `order_id`, B-tree không phải so sánh khóa của cả triệu dòng. Nếu cây có ba page từ root tới leaf và leaf trỏ sang heap riêng, một lần đọc lạnh có thể cần khoảng ba page index cộng một page dữ liệu. Root và page trên thường được cache, còn bảng clustered có thể chứa record ngay ở leaf nên bỏ bước heap. Cây thật có thể sâu hoặc nông hơn tùy page size, kích thước khóa, số entry mỗi page và cách tổ chức.

Trong một page đã nằm trong RAM, việc so sánh thêm một số khóa thường rẻ hơn phải chờ thêm một lần đọc page từ thiết bị. Vì vậy access method cố giảm page miss, chứ không nhất thiết giảm tổng số phép so sánh xuống mức thấp nhất. Điều cần ước lượng là page nào được truy cập, page đó có thể đã ở cache không, và các page được đọc ngẫu nhiên hay tuần tự.

### Wide-column store không đồng nghĩa với columnar analytics

**Wide-column store không phải columnar analytics store.** Bigtable/HBase-style model tra theo row key rồi tổ chức column family, qualifier và version timestamp. Một row có thể có những qualifier thưa khác nhau; column family thường là đơn vị bố trí/lưu riêng. Thiết kế row key quyết định locality và range scan, nên prefix key có thể tạo hot region nếu write tập trung một đầu. Mô hình này hợp truy cập theo key hoặc dãy key có chủ đích; nó không tự thay thế relational join hay columnar aggregate.

## Bên trong một page

Page cần metadata để database biết định dạng, số mục, vị trí vùng trống và những thông tin bảo vệ tính toàn vẹn. Một thiết kế phổ biến cho page chứa bản ghi có độ dài thay đổi là **slotted page**:

1. Header nằm ở đầu page.
2. Mảng slot ghi vị trí và độ dài của từng cell.
3. Các cell thường được đặt từ phía cuối page, còn slot mở rộng từ phía đầu.
4. Khoảng trống ở giữa được dùng cho insert hoặc update.

Slot gián tiếp tới cell thay vì buộc vị trí cell cố định. Khi bản ghi còn sống di chuyển trong cùng page để dọn chỗ, engine có thể cập nhật offset trong slot mà không phải dời các cell khác theo thứ tự khóa. Một locator kiểu page-plus-slot vẫn là vị trí vật lý của tuple, không phải ID nghiệp vụ bền vững: nếu tuple được chuyển sang page khác hoặc bị thu hồi, locator có thể đổi hoặc hết hiệu lực. Bố cục cụ thể khác nhau giữa các engine.

Xóa một cell cũng không đồng nghĩa toàn bộ dung lượng của nó lập tức dùng được cho cell khác. Page có thể đánh dấu slot là trống và ghi lại các đoạn free space; sau nhiều lần insert, update, delete, phần trống có thể bị chia thành nhiều mảnh. Tổng byte trống khi đó đủ lớn nhưng không có một đoạn liền đủ dài cho record mới. Engine có thể dồn lại các cell còn sống để defragment page; nếu vẫn không đủ chỗ, record lớn có thể cần page overflow hoặc một vùng lưu riêng. Đây là lý do “còn bao nhiêu byte trống” và “có thể đặt record này ngay không” là hai câu hỏi khác nhau.

Một cell chứa các trường đã mã hóa. Giá trị số có thể dùng biểu diễn nhị phân; chuỗi có thể cần độ dài và encoding; giá trị nullable cần cách đánh dấu null; cờ có thể được đóng gói để tiết kiệm chỗ. Định dạng phải hỗ trợ đọc đúng qua thay đổi phiên bản và phát hiện lỗi như page bị hỏng. Vì vậy file format, checksum, alignment và quy tắc nâng cấp là một phần của thiết kế storage, không phải chi tiết trang trí.

Tuple PostgreSQL không trải qua nhiều page. Với một số kiểu variable-length lớn, PostgreSQL có thể nén giá trị và/hoặc chia nó thành các chunk trong TOAST table liên kết, còn tuple chính giữ một giá trị đại diện nhỏ. Vì vậy truy vấn không dùng cột lớn có thể tránh đọc phần ngoài dòng; truy vấn cần lấy giá trị ấy có thể phải đọc thêm page. Chi tiết và ngưỡng phụ thuộc kiểu dữ liệu, cấu hình và phiên bản; xem [TOAST trong PostgreSQL 14](https://www.postgresql.org/docs/14/storage-toast.html). Các database khác có cơ chế riêng.

## Index là một cấu trúc lưu trữ khác

Index không phải danh sách miễn phí gắn bên ngoài bảng. Nó là cấu trúc dữ liệu có page riêng, khóa sắp xếp hoặc bucket, con trỏ tới dòng, metadata và chi phí bảo trì. Tùy engine, bảng có thể là heap riêng với secondary index trỏ tới tuple, hoặc dữ liệu của bảng được tổ chức theo primary index. Secondary index khi đó có thể trỏ tới khóa chính thay vì vị trí dòng trực tiếp.

Điều này giải thích vì sao primary key rộng có thể làm nhiều secondary index lớn hơn trong một số engine, và vì sao thay đổi index cần ghi thêm dữ liệu. Chi tiết phụ thuộc sản phẩm: ví dụ InnoDB tổ chức dữ liệu bảng theo clustered index, còn PostgreSQL heap và index có vòng đời riêng. Phần [B-tree và index](../btree-indexes-and-maintenance/) đi tiếp vào cách cấu trúc index tìm khóa.

### Heap, hash, sorted file và dữ liệu tổ chức theo cây

Không có một cách bố trí phù hợp cho mọi access pattern. Bốn dạng dưới đây cho thấy thứ tự của record quyết định cách tìm ra sao:

| Dạng | Record được đặt thế nào? | Truy cập thường thuận lợi |
| --- | --- | --- |
| Heap file | Không giữ thứ tự theo search key; nhiều hệ có thể thêm record vào chỗ còn trống hoặc gần cuối file. | Ghi nối tiếp và scan toàn bộ; tìm một key thường cần index hoặc scan. |
| Hash-organized | Hash của key chọn bucket chứa record. | Equality lookup; hash không giữ thứ tự khóa để tìm một khoảng liên tiếp. |
| Sorted file/run | Record được sắp theo key trong một file bất biến. | Đọc tuần tự và range scan; thêm/sửa thường tạo run mới rồi merge/compact thay vì chèn tùy ý vào giữa file. |
| Index-organized tree | Cây như B-tree chia key thành các page theo thứ tự. | Point lookup và range scan; cập nhật phải sửa page và có thể gây split/merge. |

Sorted run và B-tree đều có thứ tự khóa nhưng khác cách thay đổi: run thường bất biến sau khi ghi, còn B-tree cập nhật các page tại chỗ theo cơ chế recovery của engine. LSM kết hợp bộ đệm trong RAM với sorted runs và compaction; bài [LSM](../lsm-and-write-optimized-storage/) giải thích write/read path chi tiết hơn.

### Index file và record locator

Secondary index có thể trỏ trực tiếp tới offset/row locator, hoặc lưu primary key rồi đi qua primary index. Con trỏ trực tiếp giảm một bước read nhưng phải cập nhật khi record di chuyển; indirection tốn thêm lookup nhưng cho phép tầng storage di chuyển record mà ít sửa mọi secondary index. Đây là trade-off giữa read path và write/maintenance cost. InnoDB dùng clustered primary index làm cấu trúc row chính; PostgreSQL heap và index là các relation riêng. Dù locator vật lý giúp engine tới tuple, ứng dụng không nên coi nó thay thế primary key ổn định.


### Primary index có thể tạo thêm một bước indirection

Tên gọi **primary key** và **primary index** mô tả hai việc khác nhau. Primary key là quy tắc ở mức dữ liệu: giá trị phải định danh duy nhất một dòng. Primary index là cấu trúc vật lý giúp tìm dòng theo khóa đó hoặc theo khóa được engine chọn làm đường truy cập chính. Nhiều hệ thống dùng primary key để dựng primary index, nhưng ràng buộc SQL và cách lưu page không phải một.

### Clustered order và vị trí vật lý của row

**Clustered** mô tả quan hệ giữa thứ tự của index và vị trí các dòng. Khi các dòng được đặt theo thứ tự của một search key, index đó clustered theo key ấy; index không quyết định thứ tự vật lý của dòng được gọi là nonclustered hoặc unclustered trong ngữ cảnh tương ứng. Index-organized table đặt dòng ngay trong cấu trúc index nên clustered theo khóa tổ chức. Một engine khác có thể giữ heap riêng nhưng vẫn cố duy trì locality theo một index. Thuật ngữ có khác biệt giữa sản phẩm, vì vậy khi đọc tài liệu cần xem nó nói về thứ tự dòng, leaf chứa payload hay cách secondary index trỏ tới dòng.

Nếu index được tổ chức theo key nhưng dữ liệu nằm ở file riêng, index entry cần đủ thông tin để định vị record: có thể là offset, row locator hoặc bucket ID. Khi record được dời, offset cũ có thể mất hiệu lực. Một tầng indirection qua primary key giảm số nơi phải sửa lúc di chuyển dữ liệu, đổi lại truy vấn secondary index có thể cần thêm một lần tra. Một số thiết kế lai lưu cả offset và key: thử offset trước, rồi fallback qua key nếu vị trí đã thay đổi. Đây là quyết định về chi phí đọc so với chi phí cập nhật index, không có lựa chọn tối ưu cho mọi workload.

### Update và delete có thể để lại phiên bản cũ

Không phải storage engine nào cũng sửa hoặc xóa ngay byte cũ trong page. Với một số cấu trúc log-structured, lần cập nhật tạo entry mới cho cùng key; lần xóa tạo **tombstone** chứa key cùng thông tin phiên bản hoặc thời điểm. Khi đọc, engine phải chọn giá trị mới nhất còn hợp lệ và không để bản cũ hiện lại chỉ vì nó nằm ở file khác.

Phần dữ liệu bị bản mới che khuất vẫn chiếm chỗ cho tới khi quá trình dọn dẹp đọc các vùng liên quan, giữ lại phiên bản còn sống, rồi ghi chúng sang vùng mới. LSM gọi phần việc này là compaction; cấu trúc khác có cơ chế thu hồi riêng. Vì thế một phép `DELETE` có thể hoàn tất với marker nhỏ, trong khi thu hồi dung lượng diễn ra sau đó. Nếu dọn tombstone quá sớm khi replica hoặc run cũ vẫn còn bản ghi trước đó, dữ liệu đã xóa có thể xuất hiện lại.

Đừng gộp “phiên bản” với “page bẩn”. Chúng mô tả ba trạng thái khác nhau:

| Khái niệm | Nó trả lời câu hỏi nào? | Ví dụ |
| --- | --- | --- |
| Phiên bản record | Có các giá trị cũ/mới nào, và transaction nào được thấy chúng? | MVCC có thể giữ tuple version theo transaction; LSM có thể giữ nhiều bản ghi cho cùng key trước compaction. |
| Page bẩn (*dirty page*) | Bản page trong RAM có khác bản đã ghi trên storage không? | Một transaction sửa tuple làm page cache dirty; page cần được flush trước khi có thể bị loại khỏi cache. |
| Phiên bản file/page format | Reader phải diễn giải dãy byte theo bố cục nào? | Header/version của page hoặc file cho biết cách giải mã cell; nó không phải version của một row. |

Một row có thể có nhiều version dù page chứa nó đang clean; một page có thể dirty vì thay đổi index hoặc metadata mà không phải vì một row có nhiều version. Còn đổi file format là bài toán tương thích khi đọc byte, không phải quy tắc transaction nhìn thấy dữ liệu nào.
## Ba trục để so sánh storage engine

Thay vì chỉ học tên cấu trúc, hãy hỏi ba câu:

| Trục | Câu hỏi | Đánh đổi thường gặp |
| --- | --- | --- |
| Buffering | Có gom write trong memory trước khi flush block không? | Batch amortize I/O nhưng phần chưa flush cần log/recovery và dùng memory. |
| Mutability | Page/file được sửa tại chỗ hay tạo immutable run/page mới? | In-place giảm copy nhưng cần concurrency/recovery; immutable hỗ trợ snapshot nhưng cần merge/GC. |
| Ordering | Record được lưu theo key hay insertion/append order? | Theo key hỗ trợ range scan; append order thuận cho ghi tuần tự nhưng query cần index/merge khác. |

Ba trục tương đối độc lập: B-tree có thể dùng buffering; Bw-tree lấy cảm hứng B-tree nhưng dùng immutable delta; LSM kết hợp memtable, immutable sorted files và compaction. Chúng giúp giải thích vì sao hai engine cùng gọi index là B-tree vẫn có write path và maintenance rất khác nhau.

Ở mức định hướng, B-tree thường cho đường point lookup ngắn và dễ dự đoán: đi qua một số ít page từ root tới leaf. LSM thường gom ghi vào RAM rồi ghi thành các run lớn, nên phù hợp với ghi nặng; đổi lại, lookup có thể phải kiểm tra nhiều run và compaction phải theo kịp lượng ghi. Range scan trong B-tree đi theo thứ tự cây; LSM phải hợp nhất các đoạn có thứ tự từ nhiều run. Cả hai đều có write amplification và chi phí không gian, nhưng nguyên nhân khác nhau. Đây chỉ là xu hướng để đặt câu hỏi; DDIA nhấn mạnh kết quả phụ thuộc workload và cách engine được triển khai. Bài [B-tree](../btree-indexes-and-maintenance/) và [LSM](../lsm-and-write-optimized-storage/) đi sâu từng write/read path.

## Bộ nhớ đệm thay đổi số lần chạm storage

Database thường giữ page trong buffer cache để tránh đọc lại từ thiết bị. Nếu truy vấn cần page đang có trong cache, đó là cache hit. Nếu chưa có, engine phải đọc page; khi cache đầy, nó cần chọn page không còn được dùng và có thể loại bỏ. RAM nhanh hơn cả SSD lẫn HDD; SSD giảm một số chi phí so với HDD nhưng vẫn có độ trễ và băng thông hữu hạn, nên tránh page miss vẫn có ích.

Một truy vấn đọc 100 dòng không nhất thiết tạo 100 lần đọc storage. Nhiều dòng có thể nằm chung page, page có thể đã ở cache, và access pattern có thể đọc tuần tự. Ngược lại, index lookup rời rạc trên nhiều page có thể gây nhiều cache miss dù tổng số dòng trả về nhỏ. Để hiểu hiệu năng, cần phân biệt số dòng logic với số page thực sự được chạm.

**Working set** là các page mà workload đang cần lặp lại trong một khoảng hoạt động. Nếu phần nóng này vừa với buffer cache, nhiều lần đọc sau trở thành cache hit dù toàn bộ database lớn hơn RAM. Nếu workload luân phiên chạm quá nhiều page so với cache, các page có thể bị đẩy ra rồi đọc lại; số lần truy cập storage tăng. Vì thế kích thước toàn dataset một mình chưa cho biết cache có đủ hay không: cần xem mẫu truy cập và working set thực tế.

Với page được sửa, luồng cơ bản là: page được nạp vào cache; lần cập nhật làm bản trong RAM khác bản trên disk và đánh dấu page **dirty**; trước khi loại page dirty khỏi cache, engine phải flush nó, hoặc một background writer có thể flush sớm để giảm chờ lúc cần chỗ. Trong hệ dùng WAL, log mô tả thay đổi phải bền vững trước khi data page tương ứng được ghi xuống; checkpoint phối hợp log với các page đã flush để recovery biết phần log nào còn cần. Nếu máy dừng, bản cache mất, nhưng log bền có thể giúp dựng lại thay đổi đã commit.

Điều đó không có nghĩa mỗi `COMMIT` phải đợi toàn bộ data page được ghi xuống vị trí cuối cùng của nó. Trong một thiết kế WAL với commit đồng bộ, database có thể xác nhận sau khi phần log cần thiết đã bền; data page được ghi sau đó. Chính sách `COMMIT`, flush và durability cụ thể phụ thuộc cấu hình và engine. Khái niệm cần giữ là WAL bảo vệ khả năng phục hồi, còn dirty page cho biết bản dữ liệu chính trên page chưa được đồng bộ.

## Dữ liệu logic không tiết lộ hết bố cục vật lý

Hai bảng có cùng schema SQL vẫn có thể dùng layout, page size, nén và cách định vị khác nhau. Bố cục vật lý ảnh hưởng tới write amplification, locality, cache hit, khả năng nén, kích thước index và công việc vacuum/compaction.

Khi chẩn đoán, bắt đầu từ workload: truy vấn cần những cột nào, lọc theo khóa nào, đọc tuần tự hay nhảy giữa page, ghi theo thứ tự hay ngẫu nhiên, và cập nhật có làm dòng lớn lên không? Sau đó mới xem thống kê cache, I/O, kích thước index và trạng thái storage của đúng engine. Đừng suy ra một cấu hình tối ưu chỉ từ sơ đồ bảng.

## Thử suy luận với một query khác

Giả sử truy vấn không lấy một đơn hàng mà lấy `amount` của tất cả đơn trong năm 2025. Trong ví dụ ước lượng ở trên, tại sao row store phải đọc nhiều byte hơn column store? Nếu đã có một index sắp theo `(year, amount)` thì estimate quét toàn bảng còn đúng không?

**Giải thích:** Row store cần đọc record để kiểm tra năm và lấy số tiền, còn column store có thể chỉ quét hai cột đó. Index covering theo `(year, amount)` có thể cho phép đọc một dải entry trong index mà không mở record ở heap, nên estimate full table scan của row store không còn áp dụng nguyên trạng. Nhưng index vẫn chiếm page, phải được cập nhật khi ghi, và cần đọc các leaf page chứa những entry phù hợp. Page count thực tế phụ thuộc dữ liệu, index, cache, nén và layout; cần xem plan và phép đo của engine đang dùng.

Nguồn đã đối chiếu: *Designing Data-Intensive Applications*, ấn bản 2, chương 4 (PDF pp.139–158, 174–175); *Database Internals*, chương 1, 3 và 5, đặc biệt page layout, slotted page, free-space management, buffer management và checkpoint/WAL; [PostgreSQL 14 page layout](https://www.postgresql.org/docs/14/storage-page-layout.html), [PostgreSQL 14 TOAST](https://www.postgresql.org/docs/14/storage-toast.html), và [MySQL 8.4 InnoDB page structure](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html).
