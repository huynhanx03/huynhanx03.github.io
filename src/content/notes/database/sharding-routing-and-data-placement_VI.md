---
title: "Chia dữ liệu giữa nhiều shard theo cách nào?"
category: "Database"
description: "Chọn partition key, đặt dữ liệu theo range hoặc hash, định tuyến request và hiểu cái giá của truy vấn qua nhiều shard."
updated: 2026-11-05
translationKey: "database/sharding-routing-and-data-placement"
---

Một cửa hàng có thể bắt đầu với một database duy nhất: bảng `orders` nằm trên một máy, mọi request đều tới đó. Khi dữ liệu quá lớn hoặc tốc độ ghi vượt khả năng của máy này, ta có thể chia dữ liệu thành nhiều phần và đặt chúng trên nhiều máy. Cách chia đó gọi là **sharding**. Mỗi shard giữ một tập bản ghi riêng; nếu biết bản ghi thuộc shard nào, database chỉ cần xử lý ở nơi đó.

Sharding giúp tăng dung lượng và năng lực ghi bằng cách chia việc ra nhiều máy. Nhưng nó cũng đổi một thao tác “tìm hàng này trong database” thành câu hỏi mới: **hàng này thuộc shard nào, shard đó hiện ở node nào, và query có cần hỏi thêm các shard khác không?** Chọn sai từ đầu có thể biến một lần đọc nhỏ thành nhiều request mạng và khiến một node quá tải. Vì vậy, trước khi chọn thuật toán, ta cần hiểu ba khái niệm thường bị dùng lẫn.

## Partition, shard và node là ba lớp khác nhau

Các hệ thống không phải lúc nào cũng dùng thuật ngữ giống nhau, nhưng có thể hình dung theo ba lớp:

- **Partition key** là giá trị database dùng để quyết định một bản ghi thuộc phần nào. Trong bảng quan hệ, đó có thể là một cột và không nhất thiết là primary key. Trong key-value store, nó thường là toàn bộ key hoặc phần đầu của key.
- **Partition/shard** là phần dữ liệu logic được tạo ra khi chia dataset. Trong bài này ta dùng “shard” cho phần dữ liệu được phân phối tới các máy khác nhau.
- **Node** là máy hoặc tiến trình vật lý đang lưu và xử lý shard. Một node có thể giữ nhiều shard; một shard cũng có thể có bản sao trên nhiều node.

Tên gọi tùy sản phẩm. Chẳng hạn, PostgreSQL có thể partition một bảng thành các phần nhỏ hơn nhưng vẫn giữ chúng trên cùng một máy; sharding thường có nghĩa là đặt các phần trên nhiều máy. Partitioning trong database cũng không phải **network partition**: từ “partition” thứ hai nói về sự cố khiến các node không liên lạc được.

Có thể lần theo một request qua hai ánh xạ:

`partition key → shard → node đang sở hữu shard`

Ví dụ, database tính hash của `customer_id=42`, thấy hash nằm trong vùng của shard `S1`, rồi tra bảng sở hữu shard và biết node `B` đang là leader của `S1`. Partition key giúp chọn shard; bảng ownership giúp tìm máy. Hai việc này liên quan nhưng không giống nhau.

Giả sử hệ thống chia một không gian hash 16-bit thành ba shard logic:

| Vùng hash của `customer_id` | Shard logic | Node đang nhận request |
| --- | --- | --- |
| `0x0000–0x5555` | `S0` | `A` |
| `0x5556–0xAAAA` | `S1` | `B` |
| `0xAAAB–0xFFFF` | `S2` | `C` |

Nếu `hash(42) = 0x5A10`, request cho `customer_id=42` đi theo đường `0x5A10 → S1 → node B`. Đây là bản đồ khái niệm: hệ thống thực có thể có nhiều shard trên mỗi node, nhiều node giữ bản sao của cùng shard, và một node có thể phục vụ các shard khác nhau với vai trò khác nhau.

## Khi nào nên chia shard?

Lý do chính là **một node không còn đáp ứng được dung lượng dữ liệu hoặc write throughput**. Nếu vấn đề chỉ là nhiều client đọc cùng dữ liệu, read replica hoặc một cách tăng năng lực đọc có thể phù hợp hơn. Thêm shard không tự động giải quyết mọi nút thắt.

Trong trường hợp lý tưởng, nếu mỗi shard nhận một phần tương đối đều của dữ liệu và request, nhiều node có thể xử lý tổng workload song song — 10 node có thể tiến gần gấp 10 lần năng lực của một node đơn lẻ. Đây không phải mức tăng được đảm bảo: hot key, query phải scatter, transaction qua nhiều shard hoặc node có phần việc lệch nhau đều làm giảm lợi ích.

Sharding cũng không phải bước mặc định cho một database lớn. Một máy hiện đại có thể làm được nhiều việc, còn sharding buộc đội ngũ phải chọn partition key, định tuyến request, xử lý query nhiều shard và phối hợp transaction. Khi một shard hỏng, khôi phục hoặc chuyển quyền sở hữu cũng có nhiều phần cần điều phối. Nên chia khi có yêu cầu đo được mà một máy không đáp ứng, đồng thời kiểm tra rằng workload thực sự có thể chia thành các phần tương đối độc lập.

Với dữ liệu quan hệ, một query có thể tìm theo secondary index hoặc join những dòng nằm ở các shard khác nhau. Lúc đó database phải hỏi nhiều nơi thay vì đọc một node tại chỗ. Nếu một transaction cần cập nhật record ở nhiều shard và vẫn phải bảo đảm tất cả cùng commit hoặc cùng hủy, nó cần cơ chế distributed transaction; cơ chế này thường chậm và tốn phối hợp hơn transaction trên một node, nên có thể trở thành nút thắt.

Sharding không chỉ có nghĩa là nhiều máy. Một số hệ thống chia workload thành nhiều shard hoặc process trên cùng máy để tận dụng CPU đa lõi hoặc đặt dữ liệu gần phần CPU/NUMA thường truy cập nó. Sách nêu Redis, VoltDB và FoundationDB làm ví dụ cho cách chia tải theo core; chi tiết thực tế còn tùy cách từng engine tổ chức process và phiên bản. Cách sharding này tăng song song trong một máy, nhưng tự nó không tạo thêm failure domain hay bản sao dự phòng.

Một bản ghi thường được gán cho đúng một shard logic. **Replication** là chuyện khác: database có thể giữ nhiều bản sao của cùng shard để tăng khả năng chịu lỗi. Vì vậy một node có thể làm leader của shard này và follower của shard khác. Sharding chia tập bản ghi; replication sao chép một phần dữ liệu đã chia. Replication đơn leader không tự chia đều write load, còn sharding không tự tạo bản sao dự phòng.

## Partition key quyết định dữ liệu nào ở gần nhau

Partition key nên khớp với các truy vấn và thao tác thường gặp. Khi nhiều bản ghi cần được đọc hoặc cập nhật cùng nhau nằm trong một shard, database có thể xử lý chúng tại chỗ. Khi truy vấn không có partition key, hệ thống có thể phải hỏi nhiều shard rồi ghép kết quả.

Xét hai cách đặt bảng đơn hàng:

| Partition key | Điều gì nằm gần nhau? | Truy vấn thuận tiện | Chi phí hoặc rủi ro |
| --- | --- | --- | --- |
| `customer_id` qua hash | Đơn của cùng một khách hàng | Xem lịch sử hoặc cập nhật đơn của một khách hàng | Báo cáo mọi đơn theo ngày có thể phải hỏi tất cả shard; khách hàng quá lớn có thể thành điểm nóng |
| `created_at` theo khoảng thời gian | Đơn được tạo trong cùng một khoảng | Quét đơn của một ngày hoặc tháng | Đơn mới liên tục dồn vào khoảng hiện tại; lịch sử một khách hàng có thể trải qua nhiều shard |

Không có partition key tốt cho mọi câu hỏi. Nếu sản phẩm chủ yếu mở trang “đơn hàng của khách này”, `customer_id` là ứng viên tự nhiên. Nếu workload thường quét các khoảng thời gian, range theo thời gian có thể giúp truy vấn đó chạy gọn hơn. Nhưng ngày hiện tại sẽ nhận phần lớn write mới; nếu dùng key-range sharding, shard đang chứa khoảng hiện tại có thể nóng trong khi các shard cũ gần như nhàn rỗi.

Một **composite key** giúp giữ các bản ghi liên quan cùng shard mà vẫn sắp xếp được bên trong shard. Chẳng hạn, ta có thể dùng `customer_id` làm partition key, còn `(created_at, order_id)` làm phần sắp xếp trong partition. Khi query có `customer_id=42` và một khoảng thời gian, database tìm đúng shard của khách hàng rồi quét đúng đoạn thời gian trong shard đó. Nếu query chỉ có `created_at` mà không biết khách hàng, những đơn phù hợp có thể nằm trên nhiều shard.

Hãy coi ví dụ composite key là cách nghĩ về cấu trúc khóa, không phải cú pháp DDL dùng nguyên xi cho mọi engine. Database khác nhau đặt tên partition key, clustering key, sort key và primary key khác nhau; điều quan trọng là xác định cột nào chọn shard và cột nào chỉ sắp thứ tự dữ liệu bên trong shard.

## Chọn range hay hash?

### Chia theo khoảng của key

**Range sharding** gán một dải key liên tiếp cho mỗi shard. Nếu key là thời gian, shard có thể giữ một tháng dữ liệu; nếu key là tên, shard giữ một khoảng tên. Vì các key trong một shard có thứ tự gần nhau, database có thể quét một khoảng mà không phải hỏi mọi nơi.

Ranh giới không nhất thiết chia đều theo số ký tự hay một quy tắc cố định. Nếu phần lớn tên bắt đầu bằng một vài chữ cái, chia mỗi shard hai chữ cái sẽ tạo ra shard rất lớn và shard rất nhỏ. Ranh giới cần phản ánh phân bố dữ liệu và truy vấn. Những hệ thống quản trị shard tự động có thể chọn hoặc điều chỉnh ranh giới; những hệ thống khác yêu cầu người vận hành cấu hình.

Khi database còn rỗng, chưa có các dải dữ liệu để tự chia. Một số hệ thống cho phép **pre-splitting**: khai báo các range ban đầu trước khi nạp dữ liệu. Cách này hữu ích nếu ta đã biết gần đúng key sẽ phân bố ra sao, nhưng một ước lượng sai có thể tạo shard lệch tải ngay từ đầu. Pre-splitting là quyết định ranh giới ban đầu; nó không thay thế việc quan sát và rebalance khi dữ liệu, tốc độ ghi hoặc workload thực tế thay đổi.

Điểm yếu là dữ liệu ghi theo thứ tự tăng dần dễ dồn vào một dải. Ví dụ, sensor liên tục ghi timestamp hiện tại; nếu shard được chia theo tháng, toàn bộ write của tháng này đi vào một shard. Đổi thứ tự key thành `(sensor_id, timestamp)` có thể phân tán write khi có nhiều sensor hoạt động, nhưng một truy vấn khoảng thời gian cho tất cả sensor lúc này cần một khoảng scan cho từng sensor hoặc nhiều shard.

### Chia theo hash

**Hash sharding** tính một hash ổn định từ partition key rồi dùng kết quả để chọn shard. Các key gần nhau như `customer-41` và `customer-42` thường được trải tới các vùng khác nhau, nhờ vậy những chuỗi key tăng đều không nhất thiết tạo một vùng ghi nóng. Kết quả hash phải nhất quán giữa các client và node; một hàm hash built-in có thể thay đổi theo tiến trình hoặc phiên bản runtime nên không phải lúc nào cũng thích hợp làm quy tắc định tuyến lâu dài. Hash dùng để phân bố key thường không cần tính chất mật mã.

Đổi lại, hash làm mất thứ tự tự nhiên của key. Nếu muốn lấy tất cả đơn từ ngày 1 đến ngày 7 nhưng shard được chọn bằng `hash(customer_id)`, các đơn có thể rải khắp cụm. Database phải gửi query tới nhiều shard rồi lọc hoặc ghép dữ liệu. Hash sharding vì vậy phù hợp khi lookup theo partition key quan trọng hơn range scan toàn cục.

Một cách rất đơn giản là lấy `hash(key) mod số_node`. Cách tính dễ hiểu, nhưng số node tham gia vào công thức. Hình 7-3 cho thấy điều gì xảy ra khi cụm tăng từ ba lên bốn node: một key có hash `h` đi tới node `h mod 3`, rồi sau khi thêm node lại đi tới `h mod 4`. Chẳng hạn, hash `3` đổi từ node 0 sang node 3; hash `4` từ node 1 sang node 0; hash `6` từ node 0 sang node 2.

| Giá trị hash `h` | Owner khi có 3 node (`h mod 3`) | Owner khi có 4 node (`h mod 4`) |
| ---: | ---: | ---: |
| 0 | node 0 | node 0 |
| 3 | node 0 | node 3 |
| 4 | node 1 | node 0 |
| 6 | node 0 | node 2 |

Đây là phép tính trên mã hash, không phải trên tên key. Nó cho thấy việc tính owner rất rẻ nhưng có thể buộc database chuyển nhiều record khi membership đổi. Hệ thống còn phải phục vụ read/write đúng trong lúc dữ liệu đang di chuyển, nên “đổi công thức” không đồng nghĩa với “rebalance rẻ”.

Một thiết kế phổ biến tách **shard logic** khỏi **node vật lý**: key chọn shard, còn một bản đồ ownership gán shard đó cho node. Khi thêm node, hệ thống có thể chuyển một số shard nguyên vẹn thay vì đổi công thức cho mọi key. Consistent hashing hướng tới hai việc: phân phối số key tương đối đều và giảm số key phải chuyển khi số shard thay đổi. “Consistent” ở đây mô tả độ ổn định của mapping, không phải consistency giữa các replica. Các biến thể gồm rendezvous hashing (còn gọi là highest-random-weight hashing) và jump consistent hashing. Một số cách đặt shard chia các range cũ thành range con; cách khác chọn những key vốn đang rải trên các node cũ rồi gán một phần cho node mới. Cách chọn phụ thuộc ứng dụng và cấu trúc dữ liệu. Dù dùng thuật toán nào, thay đổi assignment vẫn cần một quy trình di chuyển dữ liệu an toàn, sẽ được học ở bài sau.

### Kết hợp hash với range

Một thiết kế có thể hash partition key rồi chia **không gian giá trị hash** thành các khoảng. Chẳng hạn, hàm hash 16 bit tạo miền từ 0 đến 65.535; hệ thống có thể gán các đoạn giá trị hash cho nhiều shard rồi tách một đoạn khi lượng dữ liệu ở đó tăng. Vì key tương tự thường có hash khác nhau, cách này phân tán các key gần nhau tốt hơn chia theo range của key gốc và cho phép số shard thích ứng với dữ liệu. Đổi lại, truy vấn tìm một khoảng trên partition key gốc thường không thể đi tới một khoảng hash liên tục; các key cần tìm có thể nằm rải trên nhiều shard.

Điều này không có nghĩa mọi range query đều mất locality. Nếu hash chọn shard từ partition key đứng đầu, còn các cột sau dùng để sắp xếp bên trong partition, truy vấn có cùng partition key vẫn có thể quét một đoạn liên tiếp trên cột tiếp theo. Ví dụ, với `(customer_id, created_at)`, database có thể chọn shard theo hash của khách hàng rồi quét các ngày liên tiếp của riêng khách hàng đó. Truy vấn theo `created_at` trên mọi khách hàng vẫn cần phối hợp nhiều shard.

DDIA mô tả một biến thể dùng trong Cassandra và ScyllaDB: miền hash được chia thành nhiều đoạn với ranh giới chọn ngẫu nhiên, rồi mỗi node sở hữu nhiều đoạn. Hình 7-6 chỉ vẽ ba đoạn mỗi node cho dễ nhìn; sách nêu số mặc định theo phiên bản được mô tả là 16 đoạn mỗi node ở Cassandra và 256 ở ScyllaDB. Khi thêm node, một số đoạn hiện có được tách và chỉ phần cần thiết chuyển sang node mới. Vì mỗi node giữ nhiều đoạn, các đoạn riêng lẻ có kích thước khác nhau nhưng độ lệch có xu hướng bù trừ ở cấp node. Đây là ví dụ theo ấn bản của sách, không phải cấu hình nên sao chép nguyên xi cho mọi phiên bản hiện tại.

Trong kho dữ liệu, ý tưởng chia vùng và sắp thứ tự có cách gọi riêng theo sản phẩm; bài lưu trữ phân tích giải thích riêng sự khác nhau giữa partition lớn và clustering bên trong partition.

## Đặt dữ liệu theo tenant

Một SaaS thường lưu dữ liệu của nhiều khách hàng tổ chức, gọi là **tenant**. Có hai cách bố trí phổ biến: dành shard riêng cho tenant lớn hoặc quan trọng; hoặc gom nhiều tenant nhỏ vào một shard rồi chia theo tenant ID. Một bảng có thể có hàng triệu tenant, nên tạo một shard vật lý cho từng tenant nhỏ có thể tốn quản lý và tài nguyên.

Shard riêng có thể giúp cách ly tài nguyên, giới hạn ảnh hưởng khi một tenant tạo workload nặng, giảm phạm vi một lỗi phân quyền có thể làm lộ dữ liệu giữa tenant, sao lưu/khôi phục một tenant riêng, rollout schema theo nhóm nhỏ, hoặc đặt dữ liệu tenant ở một vùng địa lý phù hợp. Nhưng shard riêng không thay thế kiểm soát quyền ở tầng ứng dụng/database. Nếu một tenant lớn hơn khả năng của một node, ta có thể cần chia tiếp dữ liệu bên trong tenant đó. Khi gom tenant nhỏ vào shard chung rồi một tenant phát triển lớn, cần có kế hoạch chuyển nó sang shard riêng. Nếu sản phẩm cần query qua nhiều tenant, các dữ liệu được đặt ở shard khác nhau và thao tác tổng hợp sẽ tốn công hơn.

Do đó, partition key cho multitenancy thường gồm `tenant_id`, nhưng cần dự tính phân bố kích thước và tải giữa các tenant. Một tenant bình thường có thể nhẹ, trong khi một tenant rất lớn hoặc có nhiều truy cập cùng lúc chiếm gần hết khả năng của shard. Đưa tất cả tenant vào cùng một cách chia hash không thể tự giải quyết mọi dạng skew; cách xử lý hotspot và di chuyển tenant là chủ đề riêng.

Sách còn nêu một lợi ích vận hành của việc đặt dữ liệu theo từng người: khi cần truy xuất hoặc xóa dữ liệu của một người, ta có thể tìm đúng shard chứa dữ liệu đó. Nếu một shard chứa nhiều người, nó chỉ giúp thu hẹp phạm vi; database vẫn phải xác định đúng record và tính đến các index, replica, bản sao lưu hoặc bản xuất khác. Vị trí dữ liệu có thể hỗ trợ xử lý yêu cầu, nhưng tự nó không chứng minh rằng mọi nghĩa vụ tuân thủ đã được đáp ứng.

Triển khai schema theo từng tenant cũng làm giảm phạm vi ảnh hưởng nếu phát hiện lỗi sớm, nhưng trong thời gian rollout các shard có thể chưa cùng phiên bản schema. Code và migration phải chịu được giai đoạn chuyển tiếp đó; biến cả cụm thành một thay đổi nguyên tử thường khó hơn cập nhật một database đơn lẻ.

## Mỗi shard vẫn cần replication riêng

Sharding và replication thường đi cùng nhau nhưng trả lời hai câu hỏi khác nhau:

| Cơ chế | Câu hỏi | Kết quả |
| --- | --- | --- |
| Sharding | Record thuộc phần dữ liệu nào? | Các record khác nhau được chia ra nhiều shard để tăng dung lượng/write capacity |
| Replication | Nếu node giữ shard gặp sự cố thì sao? | Cùng một shard có các bản sao trên node khác để tăng khả năng sống sót hoặc phục vụ đọc |

Trong một cụm ba node, shard `S0` có thể có leader ở node A và follower ở B, C; shard `S1` có thể có leader ở B và follower ở A, C. Mỗi node giữ nhiều shard và đảm nhiệm vai trò khác nhau tùy shard. Khi nói “một hàng thuộc một shard”, ta đang nói về nơi nó thuộc về trong phân hoạch logic — không phủ nhận rằng bản sao của shard đó còn nằm trên node khác.

Replication factor, cách xác nhận write và nơi phục vụ read ảnh hưởng tới latency, availability và consistency của từng shard. Phân vùng dữ liệu không quyết định những bảo đảm đó; cần đọc cùng protocol replication. Bởi thế không thể suy ra “có nhiều node” thì một write đã được nhân bản bền vững hoặc mọi replica đều đọc thấy giá trị mới nhất.

## Request đi tới đúng shard bằng cách nào?

Khi client gửi query biết rõ partition key, router thực hiện hai bước: tính shard từ key rồi tìm node đang sở hữu shard đó. Có ba nơi thường đảm nhiệm việc định tuyến:

1. Client có thể gửi tới node bất kỳ. Nếu node ấy không sở hữu shard, nó forward request tới node đúng rồi trả kết quả lại client.
2. Client có thể gửi mọi request qua một routing tier hiểu shard map. Tầng này chỉ chọn node và chuyển tiếp.
3. Client có thể tự biết shard map và kết nối thẳng tới node đích.

Cách thứ nhất dễ dùng với client nhưng tạo thêm một chặng khi request vào nhầm node. Cách thứ hai tách routing ra riêng nhưng tầng router phải phục vụ và theo kịp cấu hình mới. Cách thứ ba tránh tầng trung gian nhưng client phải biết cách cập nhật mapping. Trong cả ba cách, hệ thống cần một nguồn đủ tin cậy về quan hệ `shard → node`. Nếu một coordinator duy nhất giữ bản đồ, ta phải nghĩ xem nó được khôi phục và chọn người thay thế thế nào; hai coordinator cùng hoạt động có thể tạo hai bản đồ ownership mâu thuẫn. Router và client cũng cần biết khi assignment thay đổi, nếu không chúng có thể tiếp tục gửi request theo map cũ. Trong lúc chuyển shard, request đã gửi tới owner cũ còn đang bay cần được hoàn tất, chuyển tiếp hoặc từ chối an toàn; quy trình cutover được phân tích ở bài rebalance.

Một số hệ thống dùng dịch vụ điều phối riêng như ZooKeeper hoặc etcd để giữ assignment có thẩm quyền. Node đăng ký các shard/range mình sở hữu; dịch vụ lưu quan hệ `shard → node`, rồi router theo dõi thông báo khi owner thay đổi. Sách nêu HBase và SolrCloud dùng ZooKeeper, MongoDB dùng config server cùng `mongos`, còn YugabyteDB, TiDB và ScyllaDB có cách điều phối dựa trên Raft bên trong hệ thống. Đây là các ví dụ theo ấn bản DDIA, không phải xác nhận cấu hình hiện tại của từng sản phẩm.

Riak chọn gossip để phát tán thay đổi. Các node có thể tạm thời giữ hai cluster view khác nhau và gán cùng shard cho hai owner; hệ thống có thể chấp nhận góc nhìn yếu hơn để hỗ trợ hoạt động leaderless, nhưng không được suy ra rằng map đã hội tụ ngay hoặc không thể split-brain. Đồng thuận và gossip tạo các kiểu rủi ro khác nhau; router vẫn cần biết map nào hiện hành, owner cũ phải ngừng nhận write sau cutover, và request đang bay phải có kết quả an toàn. Cách giữ metadata nhất quán sẽ được đào sâu ở bài về consensus.

DNS giải quyết một lớp khác: phân giải địa chỉ của node hoặc routing tier, đôi khi phân phối request qua nhiều địa chỉ. DNS không tính `key → shard → node`; routing layer vẫn cần shard map. Địa chỉ dịch vụ thường ít đổi hơn assignment của shard, nên biết IP của router không thay thế việc đồng bộ ownership.

Sách cũng phân biệt routing một key trong hệ OLTP với query phân tích: query warehouse thường cần tổng hợp hoặc join dữ liệu từ nhiều shard song song thay vì chạy trọn vẹn ở một shard. Phần lưu trữ phân tích đi sâu vào cách tổ chức và thực thi workload đó.

Một query theo `customer_id=42` có thể định tuyến tới một shard. Nhưng `SELECT ... WHERE created_at >= ...` không có partition key trong một bảng shard theo hash(customer_id) có thể phải **scatter** tới tất cả shard. Mỗi shard lọc phần dữ liệu của mình, rồi một thành phần ghép kết quả (**gather**) và có thể sắp xếp hoặc cộng gộp lại. Dù các request chạy song song, tổng thời gian vẫn chịu ảnh hưởng của shard phản hồi chậm nhất; số shard càng nhiều thì càng có cơ hội một shard trở thành phần đuôi chậm.

Nếu query cập nhật các bản ghi trong nhiều shard và cần all-or-nothing, database phải dùng distributed transaction hoặc một cơ chế phối hợp tương đương. Việc đó thường phức tạp và chậm hơn transaction chỉ chạm một shard. Thiết kế partition key để các record thường được đọc/ghi cùng nhau nằm cùng shard có thể giảm những lần phối hợp này, nhưng không nên ép mọi truy vấn vào một key nếu điều đó tạo hotspot hoặc làm các truy vấn quan trọng khác thành full scatter.

## Cách chọn key bằng một câu hỏi cụ thể

Trước khi chốt partition key, lấy vài thao tác thật từ ứng dụng và lần theo đường dữ liệu:

- Request thường tìm record bằng key nào? Key đó có mặt trong request trước khi truy vấn chạy không?
- Những record nào thường được đọc, cập nhật hoặc commit trong cùng một transaction? Chúng có thể ở cùng shard không?
- Query nào cần range scan, sort, aggregate hoặc join qua toàn bộ dataset?
- Số record mỗi tenant/customer có đều không? Tần suất truy cập có đều không, hay một key có thể nóng hơn hẳn?
- Nếu một query phải hỏi mọi shard, kết quả đó có đủ hiếm và đủ rẻ để chấp nhận không?
- Có thể thay partition key trong tương lai không, và việc chuyển dữ liệu sẽ tốn gì?

Một cách thực hành là viết 5–10 truy vấn chính, đánh dấu truy vấn nào có partition key, truy vấn nào scatter, và thao tác nào đi qua nhiều shard. Nếu truy vấn quan trọng nhất luôn scatter hoặc một key lớn chiếm một shard, hãy xem lại lựa chọn trước khi triển khai. Một shard map đẹp trên sơ đồ chưa đủ; nó phải phù hợp với cách dữ liệu được đọc và ghi.

## Tự kiểm tra

**Một đội cần thêm năng lực đọc cho bảng sản phẩm; có nhất thiết phải shard không?** Không. Nếu một node vẫn chứa dữ liệu và xử lý write, còn bottleneck chủ yếu là read throughput, có thể dùng read scaling trước; sharding giải quyết bài toán chia dữ liệu và workload, kèm thêm chi phí phối hợp.

**Bảng đơn hàng shard theo hash(`customer_id`); query tìm mọi đơn tạo hôm qua sẽ làm gì?** Nếu không có partition key bổ sung, database có thể phải hỏi tất cả shard rồi ghép kết quả. Shard theo range của `created_at` giúp query ngày gần nhau, nhưng write hiện tại có thể dồn vào shard đang hoạt động.

**Ba shard trên ba node có nghĩa là mỗi record có ba bản sao?** Không. Ba shard thường chứa ba tập record khác nhau. Muốn mỗi tập chịu được hỏng node, cần replication riêng cho từng shard.

**Vì sao thêm node vào `hash(key) mod N` có thể khiến database phải chuyển nhiều dữ liệu?** Vì đổi `N` làm kết quả modulo đổi với nhiều hash value. Có thể tạo trước nhiều shard logic rồi đổi một phần bản đồ `shard → node`, nhưng shard vẫn phải được chuyển an toàn và router phải biết assignment mới.

*Designing Data-Intensive Applications*, ấn bản 2, chương 7, PDF vật lý pp.275–293. Bài này tập trung vào partition key, range/hash placement, shard logic, tenant locality, replication theo shard và request routing; rebalance/hotspot cùng secondary-index chi tiết sẽ được học tiếp ở bài sau.

Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.243–244: hash key để định tuyến write, query qua nhiều shard, rebalancing khi thêm node và giới hạn của sharding đối với resilience. Đây là phần nhìn từ kiến trúc service; chi tiết protocol chuyển dữ liệu được phân tích riêng trong note rebalance.
