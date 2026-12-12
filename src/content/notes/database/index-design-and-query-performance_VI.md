---
title: "Thiết kế index bắt đầu từ câu truy vấn"
category: "Database"
description: "Theo dõi một truy vấn qua thứ tự khóa, page và lần tra dòng; chọn index để lọc, sắp xếp, join rồi đo cả chi phí đọc lẫn ghi."
updated: 2026-11-06
translationKey: "database/index-design-and-query-performance"
---

Hãy hình dung một cửa hàng có hàng trăm nghìn đơn hàng. Mỗi lần nhân viên mở trang quản trị, họ cần 30 đơn đã thanh toán gần nhất của một khách hàng. Nếu database phải đọc mọi đơn, kiểm tra từng dòng rồi sắp xếp các dòng khớp, trang có thể chậm dù cuối cùng chỉ hiện 30 dòng. Index có thể giúp database nhảy tới một vùng nhỏ hơn và đọc vùng đó theo đúng thứ tự truy vấn cần.

Index là một cấu trúc dữ liệu bổ sung, không phải công tắc “bật lên là nhanh”. Nó chiếm chỗ, phải được cập nhật khi dữ liệu đổi và chỉ giúp khi thứ tự khóa phù hợp với cách truy vấn tìm và trả dữ liệu. Vì vậy, hãy bắt đầu từ một truy vấn thật, hình dung các page nó phải chạm tới, rồi kiểm tra thiết kế trên toàn workload.

## Bắt đầu từ truy vấn thực sự được chạy

Trước khi tạo index, hãy ghi lại truy vấn, tần suất chạy, số dòng dự kiến trả về, thứ tự kết quả và các cột cần đọc:

~~~sql
SELECT order_id, created_at, total
FROM orders
WHERE customer_id = 12
  AND status = 'paid'
ORDER BY created_at DESC
LIMIT 30;
~~~

Database cần làm bốn việc: tìm đơn của khách hàng 12, giữ các đơn đã thanh toán, xếp đơn mới nhất lên trước và dừng sau 30 kết quả. Nếu chỉ nhìn vào các cột trong WHERE, ta có thể tạo index tìm được dòng nhưng vẫn phải sắp xếp hàng nghìn dòng. Nếu chỉ nhìn ORDER BY, database có thể đọc đúng thứ tự nhưng phải bỏ qua đơn của khách khác hoặc đơn có trạng thái khác.

Cũng cần nhìn cả workload: truy vấn này chạy thường xuyên đến đâu, truy vấn nào khác dùng chung tiền tố index, dữ liệu lớn cỡ nào, có giá trị nào xuất hiện bất thường nhiều không và hệ thống ghi bao nhiêu đơn mỗi giây. Một index giúp một truy vấn hiếm có thể làm chậm đường ghi quan trọng hơn. Optimizer cũng có thể chọn quét cả bảng nếu ước tính cách đó rẻ hơn; CREATE INDEX chỉ thêm một lựa chọn, không bắt mọi truy vấn phải dùng nó.

## Từ số dòng đến các page phải đọc

Gọi N là tổng số dòng và M là số dòng khớp một điều kiện. Trong bài này, **tỷ lệ dòng khớp** là M/N: tỷ lệ càng nhỏ thì điều kiện càng thu hẹp tập dòng. **Số giá trị phân biệt** (*number of distinct values*, NDV; đôi khi cũng được gọi là cardinality) là một thống kê khác. Cột có nhiều giá trị phân biệt thường có thể lọc tốt, nhưng phân bố thực tế vẫn quan trọng. Nếu hầu hết đơn đều có status = 'paid', điều kiện ấy không thu hẹp nhiều dù status có vài giá trị khác nhau. Tài liệu và hệ thống đôi khi dùng từ selectivity theo quy ước khác; khi thiết kế, hãy kiểm tra họ đang nói tỷ lệ khớp hay độ chọn lọc nghịch đảo.

Index một cột boolean thường không giúp nhiều nếu hai giá trị xuất hiện gần ngang nhau. Nó vẫn có thể hữu ích nếu workload chủ yếu tìm một giá trị hiếm. PostgreSQL còn hỗ trợ **partial index**, chỉ chứa những dòng thỏa một điều kiện, chẳng hạn các đơn chưa xử lý. Index nhỏ hơn và không cần lưu entry cho dòng nằm ngoài predicate; đổi lại, query phải thể hiện điều kiện mà planner nhận ra là phù hợp với predicate của index. Phân bố thay đổi thì lợi ích cũng có thể đổi, và loại index này không có cùng cách dùng ở mọi engine.

Biết có bao nhiêu dòng khớp vẫn chưa cho biết database sẽ phải đọc bao nhiêu page. Một nghìn dòng nằm gần nhau có thể chỉ chiếm vài page; một nghìn dòng rải rác có thể buộc database chạm hàng trăm page. Nếu index chỉ lưu khóa và cách tìm dòng, engine còn phải lấy các cột thiếu từ cấu trúc lưu dữ liệu chính. Hãy phân biệt ba việc này:

- **Index scan**: đi trong index tới một khóa hoặc một khoảng khóa.
- **Row lookup**: dùng thông tin trong index để lấy các cột chưa có trong index.
- **Index-only access**: trả lời từ index mà không đọc đầy đủ dòng, khi engine và trạng thái dữ liệu cho phép.

Điều kiện truy vấn cũng cần phù hợp với cách khóa được lưu. So sánh trực tiếp với một cột có thể tạo thành khoảng tìm kiếm B-tree; bọc cột bằng hàm hoặc đổi kiểu dữ liệu có thể làm index hiện có không còn phù hợp. Tìm chuỗi với wildcard ở đầu, như LIKE '%phone', cũng không cho B-tree biết tiền tố cố định để bắt đầu tìm. Tùy engine và ý nghĩa truy vấn, expression index, trigram hoặc full-text index có thể phù hợp hơn. Đừng đổi query chỉ để trông có vẻ “thân thiện với index”; hãy giữ nguyên ý nghĩa và kiểm tra execution plan.

## Composite index là một danh sách được sắp theo thứ tự

B-tree nhiều cột sắp mỗi khóa như một tuple. Với index **(customer_id, status, created_at DESC)**, phép so sánh dùng customer trước, rồi status trong nhóm customer đó, rồi đến timestamp giảm dần trong cùng cặp customer/status:

| customer_id | status | created_at |
| ---: | --- | --- |
| 12 | cancelled | 2026-10-20 |
| 12 | paid | 2026-10-18 |
| 12 | paid | 2026-10-17 |
| 12 | pending | 2026-10-21 |
| 13 | paid | 2026-10-22 |

Các khóa có cùng customer và status đứng liền nhau. Vì thế hai điều kiện bằng nhau tạo thành một vùng liên tục: database có thể tìm tới vùng đó rồi đọc timestamp theo thứ tự. Một composite index nhờ vậy có thể vừa lọc vừa hỗ trợ sắp xếp; ba index riêng trên customer_id, status và created_at không tự động tạo ra cùng thứ tự ấy.

Một secondary index cũng có thể có nhiều dòng chung một khóa, chẳng hạn hàng nghìn đơn cùng status = paid. Tùy cấu trúc lưu trữ, engine có thể giữ nhiều row ID dưới một giá trị khóa, hoặc làm mỗi entry thành duy nhất bằng cách ghép thêm định danh dòng. Chi tiết tùy engine; điều cần nhớ là tìm thấy một khóa có thể dẫn tới nhiều dòng cần xét, không nhất thiết chỉ một dòng.

Một số engine còn kết hợp kết quả của nhiều index một cột, chẳng hạn bitmap scan của PostgreSQL hoặc Index Merge của MySQL. Cách này hữu ích khi workload lúc lọc riêng từng cột, lúc lọc nhiều cột cùng lúc. Nhưng engine phải quét rồi kết hợp các tập kết quả; thứ tự từ index có thể mất và truy vấn có thể phải sort thêm. Composite index có thể bỏ bước ghép này cho truy vấn kết hợp chạy thường xuyên, nhưng không thay thế mọi index theo các tiền tố khác. Hãy so sánh plan của cả nhóm truy vấn trước khi chọn.

Với thứ tự khóa **(a, b, c)**, các tiền tố trái là **(a)**, **(a, b)** và **(a, b, c)**. Truy vấn chỉ lọc theo b thường không thể nhảy thẳng tới đúng vùng B-tree theo quy tắc tiền tố thông thường, vì giá trị b bị chia thành nhiều nhóm a. Một số engine có skip scan và có thể tận dụng cột phía sau trong một số trường hợp; việc này phụ thuộc phiên bản, thống kê và ước tính chi phí, nên không được mặc định rằng nó luôn xảy ra. PostgreSQL 18 mô tả điều kiện dùng B-tree nhiều cột và skip scan; MySQL 8.4 mô tả cách dùng leftmost prefix.

Điều kiện bằng nhau trên các cột đầu thường thu hẹp vùng khóa. Điều kiện khoảng trên cột kế tiếp, chẳng hạn created_at >= ..., xác định một đoạn liên tục trong vùng đó. Cột nằm sau nữa vẫn có thể giúp lọc entry ngay trong index hoặc giảm số lần lấy dòng, nhưng không phải lúc nào cũng thu hẹp được điểm bắt đầu và kết thúc của đoạn cần quét. Chi tiết tùy engine và access method.

Không có quy tắc chung rằng “cột có nhiều giá trị phân biệt nhất phải đứng đầu”. Nếu truy vấn kiểm tra customer và status bằng phép bằng, cả hai thứ tự có thể cùng tìm được vùng thích hợp. Thứ tự tốt hơn còn phụ thuộc các tiền tố truy vấn khác cần, độ lệch của phân bố dữ liệu và thứ tự kết quả. Hãy chọn cho nhóm truy vấn quan trọng, đừng lấy một con số cardinality đứng riêng làm kết luận.

Một khái niệm khác là **string prefix index**: chỉ index vài ký tự đầu của chuỗi dài, ví dụ MySQL cho phép khai báo khóa trên email(12). Index nhỏ hơn nhưng nhiều chuỗi có thể trùng tiền tố. MySQL có thể dùng tiền tố để bỏ bớt ứng viên, sau đó cần đọc các dòng còn lại để so sánh giá trị đầy đủ. Tiền tố ngắn thì index nhỏ nhưng lọc kém; tiền tố dài gần với độ phân biệt của cả chuỗi hơn nhưng tiết kiệm ít dung lượng. Hãy so số chuỗi đầy đủ phân biệt với các độ dài tiền tố thử nghiệm, đồng thời xem những tiền tố phổ biến nhất: số trung bình có thể che mất nhóm lệch như “San” hay “New”. Prefix index không chứa toàn bộ chuỗi nên có thể phải đọc dòng để so sánh giá trị đầy đủ; nó cũng không thể cung cấp thứ tự chính xác theo cả chuỗi. Đừng nhầm kỹ thuật này với tiền tố trái của composite index.

## Để index hỗ trợ lọc, thứ tự và LIMIT

Với truy vấn mở đầu, một ứng viên hợp lý là:

~~~sql
CREATE INDEX orders_customer_status_created
ON orders (customer_id, status, created_at DESC);
~~~

Database tìm tới tiền tố **(12, 'paid')**, rồi đọc timestamp mới nhất trước. Vì truy vấn chỉ cần 30 dòng đầu, engine có thể dừng khi tìm đủ thay vì đọc và sắp xếp cả nghìn đơn đã thanh toán. Đây là lợi ích đáng kể của **ORDER BY ... LIMIT**. Nếu index giúp lọc nhưng không theo đúng thứ tự yêu cầu, database có thể vẫn phải xét hết các dòng khớp rồi chọn 30 dòng đầu; thuật toán top-N có thể chỉ giữ một tập ứng viên nhỏ thay vì sắp xếp toàn bộ kết quả cùng lúc.

Đổi thứ tự cột sẽ đổi lượng việc. Index **(customer_id, created_at, status)** vào được các đơn của khách này, nhưng khi created_at tạo thành khoảng/thứ tự, các giá trị status xen kẽ theo thời gian; status không còn tạo một vùng riêng nằm trước ngày. Index **(created_at DESC, customer_id, status)** có thể bắt đầu từ ngày mới nhất trên toàn hệ thống, nhưng phải bỏ qua đơn của khách khác và trạng thái khác. Nếu dòng khớp hiếm, database có thể phải đọc nhiều entry mới tìm được 30 dòng.

B-tree có thể được đọc xuôi hoặc ngược để tạo một số thứ tự tương thích. Nếu truy vấn cần chiều hỗn hợp, ví dụ **priority DESC, created_at ASC**, index phải có mẫu chiều tương ứng mới tránh được bước sort hoàn toàn. Biểu thức trong ORDER BY, collation, NULLS FIRST/LAST, cột bị bỏ qua và thứ tự join cũng có thể khiến index không cung cấp được thứ tự cuối. Quy tắc chính xác khác nhau theo engine; hãy xem execution plan.

Nếu nhiều đơn có cùng timestamp, thứ tự giữa chúng chưa được xác định. Truy vấn có thể trả các đơn đó theo thứ tự khác nhau khi plan hoặc dữ liệu thay đổi. Nếu phân trang cần ổn định, hãy thêm khóa phân biệt, chẳng hạn **order_id**, vào ORDER BY sau created_at và kiểm tra index có hỗ trợ thứ tự đầy đủ ấy không.

Index cũng tương tác với join. Khi plan chọn một bảng làm phía ngoài của nested-loop join, index trên khóa nối ở bảng phía trong có thể tìm từng dòng khớp nhanh hơn. Nếu phải nối một phần lớn của cả hai bảng, hash join hoặc merge join có thể rẻ hơn nhiều lần tra index. Optimizer chọn cả thứ tự join lẫn access path; có index trên khóa join không đảm bảo plan sẽ dùng nó hoặc giữ nguyên thứ tự đầu ra của index.

Index có thể giúp phân trang sâu, nhưng offset 100.000 vẫn phải đi qua khoảng 100.000 entry trước khi trả 10 dòng. Cú pháp **LIMIT 100000, 10** trong ví dụ dưới đây là của MySQL; PostgreSQL viết tương đương là **LIMIT 10 OFFSET 100000**. Nếu các dòng rộng, *deferred join* có thể đọc primary key và giá trị sắp xếp qua covering index trước, rồi chỉ lấy đầy đủ 10 dòng cuối:

~~~sql
SELECT o.order_id, o.created_at, o.total
FROM orders AS o
JOIN (
  SELECT order_id, created_at
  FROM orders
  WHERE customer_id = 12 AND status = 'paid'
  ORDER BY created_at DESC
  LIMIT 100000, 10
) AS page USING (order_id)
ORDER BY page.created_at DESC;
~~~

Cách này có thể tránh lấy mọi cột cho 100.000 dòng sắp bị bỏ qua, nhưng không bỏ được chi phí đi qua offset. Lợi ích còn phụ thuộc index, engine và execution plan.

## Đếm page để so sánh hai cách truy cập

Mô hình sau giúp nhìn ra khác biệt; đây không phải số đo của một engine cụ thể. Giả sử bảng có **100.000 đơn**, trung bình **100 dòng mỗi page**, tức khoảng **1.000 data page**. B-tree có ba tầng (root, internal, leaf), mỗi leaf chứa khoảng 200 entry. Giả sử khách 12 có 10% đơn và 10% số đó đã thanh toán. Truy vấn cần 30 đơn mới nhất. Tỷ lệ khớp 1% ở đây chỉ là giả định minh họa, không phải cam kết về dữ liệu thật.

| Cách truy cập | Công việc chính | Số page ước tính trong mô hình |
| --- | --- | ---: |
| **(customer_id, status, created_at DESC)** | Tìm vùng customer/status, đọc 30 entry liền nhau rồi lấy các cột còn thiếu | 3 page trên đường đi của B-tree + tối đa khoảng 30 heap/data leaf page rải rác: xấp xỉ 33 page phân biệt theo mô hình tra heap kiểu PostgreSQL |
| **(created_at DESC, customer_id, status)** | Quét từ ngày mới nhất trên toàn hệ thống, bỏ qua dòng không khớp cho đến khi đủ 30 | Với tỷ lệ khớp 1%, xét khoảng 3.000 entry; 200 entry/page tương đương 15 index leaf page, 2 page tầng trên và tối đa 30 heap/data page: xấp xỉ 47 page phân biệt theo mô hình tra heap kiểu PostgreSQL |
| **Quét bảng rồi lọc/sort** | Đọc dòng để kiểm tra customer/status, giữ khoảng 1.000 dòng khớp rồi chọn 30 dòng đầu | Khoảng 1.000 table page, cộng công việc xử lý/sắp xếp; top-N sort có thể chỉ giữ một tập nhỏ hơn toàn bộ kết quả trong bộ nhớ |

Hai con số 33 và 47 đếm page phân biệt, không phải số lần đọc đĩa. Chúng mô tả đường tra từ secondary index tới heap kiểu PostgreSQL và mỗi page tầng trên trên đường B-tree chỉ tính một lần. Trong mô hình ba tầng này, InnoDB còn đi qua clustered-index tree khi tra dòng; hai page tầng trên được tái sử dụng sẽ cộng thêm khoảng hai page phân biệt trước khi tính các data leaf. Cache có thể khiến nhiều lần chạm page không phát sinh I/O vật lý. Nếu index chứa đủ cột được yêu cầu, cách đầu có thể bỏ hầu hết lần tra dòng. Nếu truy vấn trả nhiều dòng, quét tuần tự bảng có thể rẻ hơn nhiều lần nhảy ngẫu nhiên. Mục tiêu là so hình dạng công việc; plan và số đo thật mới quyết định.

## Dòng dữ liệu nằm ở đâu: clustered, secondary và covering

Index khác nhau không chỉ ở các khóa mà còn ở nơi lưu dòng và cách engine tìm những cột khác.

- **InnoDB** lưu dữ liệu dòng trong các leaf của clustered index, thường được sắp theo primary key. Secondary index lưu khóa đã index cùng primary key để tìm dòng. Vì vậy primary key dài làm mọi secondary index rộng hơn; đổi primary key cũng có thể làm vị trí dòng thay đổi. Nếu bảng không khai báo primary key, InnoDB dùng unique index phù hợp đầu tiên có tất cả cột NOT NULL; nếu không có index như vậy, engine tạo clustered index ẩn.
- **PostgreSQL** để heap riêng với B-tree index. Entry B-tree trỏ tới một heap tuple; B-tree không tự sắp xếp lại heap theo thứ tự index. Vì thế một index scan có thể đọc index tuần tự nhưng chạm các heap page rải rác.

Trong mô hình heap tổng quát, nếu cách biểu diễn mới vẫn vừa chỗ cũ và quy tắc phiên bản của engine cho phép tái sử dụng, row có thể ở lại vị trí hiện tại. Nếu row lớn lên vượt phần chỗ có thể dùng, engine có thể chuyển nó sang vị trí khác; index trỏ trực tiếp tới vị trí vật lý khi đó phải được cập nhật, hoặc vị trí cũ giữ forwarding pointer. Với MVCC, một lệnh `UPDATE` còn có thể tạo tuple version mới thay vì ghi đè tuple cũ, nên chỉ biết kích thước trước và sau chưa đủ để đoán đường cập nhật. Điều này cho thấy storage và index phải phối hợp khi row di chuyển; chi tiết phụ thuộc engine. PostgreSQL còn có tối ưu HOT update trong một số trường hợp, vì vậy cần đọc quy tắc của đúng engine thay vì áp mô hình heap tổng quát cho mọi lần cập nhật.

**Covering index** lưu thêm cột mà một truy vấn thường xuyên cần trả về. PostgreSQL hỗ trợ **INCLUDE** cho các cột payload, không biến chúng thành phần của khóa tìm kiếm. Secondary index InnoDB mang theo primary key ngầm định; các cột khác phải có trong index thì truy vấn mới có thể trả lời từ đó.

Index-only scan chỉ giúp khi index chứa mọi giá trị cần thiết và engine có thể xác nhận dòng nhìn thấy được trong snapshot hiện tại. PostgreSQL dùng visibility map để xác định heap page nào có thể bỏ qua kiểm tra visibility từng dòng; page vừa bị sửa có thể vẫn cần đọc heap. Vì vậy plan ghi **Index Only Scan** không bảo đảm không có heap fetch. Với MySQL/InnoDB, hãy xem access type và các cột thật sự cần thay vì đoán từ tên index.

Thêm cột vào index là chủ động lưu lặp dữ liệu. Index rộng chứa được ít entry hơn mỗi page, chiếm nhiều cache hơn và làm insert, update, delete tốn thêm việc. Payload lớn còn có thể vượt giới hạn kích thước tuple index của PostgreSQL. Chỉ thêm cột covering cho truy vấn thường xuyên và đo xem số lần tra dòng giảm có đáng với dung lượng và chi phí ghi tăng hay không.

## Mỗi index giúp một số lần đọc và tính phí mọi lần ghi

*Designing Web APIs* dùng truy vấn người dùng theo email làm ví dụ: nếu đây là cách tìm kiếm thường xuyên, index trên email giúp database định vị các dòng phù hợp thay vì dò mọi dòng của bảng. Sách gợi ý bắt đầu từ những cột thường xuất hiện trong `WHERE`, `ORDER BY` và `GROUP BY`. Đây chỉ là cách tìm ứng viên để kiểm tra; index hiệu quả phải khớp cả hình dạng truy vấn, thứ tự cột, dữ liệu thật và plan của engine.

Insert thêm entry vào các index liên quan; delete đánh dấu hoặc gỡ entry; update có thể phải đổi những index chứa giá trị bị sửa. Index bổ sung cũng chiếm dung lượng và có thể đẩy page nóng khác khỏi cache. Trong InnoDB, primary key còn xác định vị trí dòng: khóa tăng tuần tự thường đưa insert về cuối B-tree, nhưng High Performance MySQL lưu ý vùng cuối có thể thành hot spot khi nhiều giao dịch ghi đồng thời. Khóa ngẫu nhiên phân tán vị trí insert và có thể làm tăng page split. Đây là các đánh đổi cần đo trên workload, không phải lý do để lúc nào cũng chọn một kiểu khóa.

Nếu hàng nghìn giao dịch ghi liên tục, index tiết kiệm vài mili giây cho một truy vấn có thể làm throughput toàn hệ thống giảm.

Index còn ảnh hưởng tới lock. Với locking read, UPDATE hoặc DELETE trong InnoDB, khoảng index engine quét quyết định các record và gap nào có thể bị khóa; một số trường hợp dòng bị lọc bỏ sau lần quét vẫn đã bị khóa. Index phù hợp có thể thu hẹp vùng quét, nhưng không bảo đảm chỉ các dòng xuất hiện trong kết quả cuối cùng bị khóa. Lock cụ thể còn phụ thuộc truy vấn, index, isolation level và phiên bản; hãy kiểm tra khi truy vấn giữ lock lâu.

Hai index cùng cột, thứ tự và loại là bản trùng. Index **(a, b)** có thể phục vụ truy vấn theo tiền tố **(a)**, nhưng index riêng **(a)** đôi khi vẫn nhỏ và nhanh hơn trên bảng lớn hoặc khi truy vấn a chạy thường xuyên. Index **(b, a)** không phải cùng cấu trúc với **(a, b)**. Trước khi bỏ index, hãy kiểm tra constraint, foreign key, truy vấn theo mùa và thống kê sử dụng trong một khoảng đủ dài; index ít được SELECT dùng vẫn có thể đang thực thi tính duy nhất.

Optimizer dùng thống kê để ước tính số dòng và chọn plan. Giá trị bị lệch, tương quan giữa các cột hoặc thống kê cũ có thể khiến ước tính sai. Khi cần, hãy cập nhật thống kê theo cách của engine rồi so số dòng ước tính với số thực tế. PostgreSQL khuyến nghị ANALYZE và dữ liệu đại diện cho workload; MySQL có ANALYZE TABLE và thống kê InnoDB dựa trên lấy mẫu. Đừng thiết kế index production từ tập dữ liệu thử nhỏ và phân bố đồng đều.

Cập nhật thống kê và xây lại cấu trúc vật lý là hai việc khác nhau. ANALYZE giúp optimizer ước lượng tốt hơn; nó không tự dựng lại B-tree hay thu hồi chỗ trống. Cũng không nên coi “rebuild định kỳ” là cách chữa chung cho mọi index. MySQL 8.4 mô tả OPTIMIZE TABLE cho một số tình huống sau nhiều thay đổi dữ liệu; với InnoDB, thao tác này rebuild bảng và index, có thể tốn I/O, dung lượng tạm và thời gian. PostgreSQL 18 nêu REINDEX cho các trường hợp cụ thể như index hỏng hoặc phình với nhiều page trống; REINDEX thường có thể chặn ghi, còn CONCURRENTLY giảm chặn nhưng làm thêm công việc và vẫn tiêu thụ tài nguyên. Hãy đo vấn đề, xem hướng dẫn theo engine và tính chi phí vận hành trước khi chọn bảo trì.

Có thể kiểm chứng theo các bước sau:

1. Ghi nhận truy vấn, tần suất, p95/p99 latency, số dòng trả về và tốc độ ghi hiện tại.
2. Đề xuất index nhỏ nhất có tiền tố, khoảng và thứ tự giải thích được nó giúp ra sao.
3. Xem plan và số dòng thực tế trên dữ liệu có quy mô, độ lệch và trạng thái cache gần thực tế; kiểm tra còn sort, spill ra đĩa hay nhiều lần tra dòng không.
4. So sánh cả query mix: latency/throughput đọc, throughput ghi, CPU, page/buffer reads, kích thước index và thời gian chờ lock.
5. Chỉ giữ index khi lợi ích với workload đáng kể; theo dõi sau triển khai và xem lại khi truy vấn hoặc phân bố dữ liệu đổi.

PostgreSQL có **EXPLAIN** và **EXPLAIN (ANALYZE, BUFFERS)** để xem plan cùng số đo khi chạy; **EXPLAIN ANALYZE thực thi câu lệnh**. MySQL 8.4 cũng có **EXPLAIN ANALYZE**, vừa chạy câu lệnh vừa báo thông tin runtime. Plan là bằng chứng về lựa chọn của engine trong điều kiện hiện tại, không chứng minh index tốt nhất cho mọi giá trị tham số hoặc mọi phiên bản.

## Đo workload trước khi kết luận

Benchmark chỉ có ích khi nó trả lời một câu hỏi cụ thể. Chẳng hạn: “Index mới giảm p95 của truy vấn lịch sử mà không làm throughput ghi giảm quá 5% dưới 400 kết nối đang chạy query.” Câu hỏi nêu cả điều muốn cải thiện lẫn tác động có thể chấp nhận; một con số QPS đơn lẻ không trả lời được cả hai vế.

Hiệu năng của một yêu cầu thường được nhìn qua **response time**: thời gian từ lúc công việc bắt đầu đến khi hoàn thành. Throughput là lượng công việc hoàn thành trong một khoảng thời gian; CPU, I/O, RAM và lock wait là dấu hiệu giúp giải thích vì sao công việc mất thời gian. CPU cao chưa tự chứng minh hệ thống chậm: phiên bản mới có thể dùng CPU nhiều hơn nhưng hoàn thành query nhanh hơn. Ngược lại, QPS trung bình tăng không bảo đảm những request chậm nhất vẫn nằm trong giới hạn cần thiết.

Hãy theo dõi phân bố độ trễ. Nếu p95 là 300 ms, khoảng 95 trong 100 request hoàn thành trong 300 ms hoặc nhanh hơn; phần còn lại lâu hơn. p99 cho biết vùng đuôi hẹp hơn nhưng thường gồm những request rất chậm. Giá trị trung bình có thể che các lần chờ lock, queue hoặc I/O hiếm nhưng ảnh hưởng lớn. So p50/p95/p99 cùng throughput, lỗi, CPU, đọc/ghi, lock wait, RAM, temporary spill và dung lượng index.

Một phép so sánh công bằng cần giữ tương đương dữ liệu, độ lệch phân bố, độ tuổi dữ liệu, concurrency, phần cứng, phiên bản và cấu hình. Ghi rõ đang đo **warm cache** hay **cold cache**. Chạy đủ lâu để hệ thống qua giai đoạn làm nóng và lặp lại phép đo; biểu đồ metric theo thời gian có thể cho thấy một đợt tụt hiệu năng mà số trung bình làm biến mất. Tải ngoài, như batch chạy định kỳ, cũng có thể làm sai kết quả.

Workload nên giống việc hệ thống thật sự làm: phối hợp query đọc và ghi, giá trị tham số khác nhau, và cả tác vụ hiếm theo ngày hoặc tuần nếu chúng quan trọng. Một vòng lặp chạy đi chạy lại đúng một query với đúng một giá trị có thể làm nóng cache và bỏ qua phần lớn tương tác trong production. Có thể ghi lại hoặc mô phỏng một khoảng thời gian đại diện, nhưng tập dữ liệu giả đồng đều và query mix quá đơn giản không tái tạo được mọi quan hệ thật.

Microbenchmark cô lập một thao tác nên hữu ích để so hai cách làm ở một lớp; nó không dự đoán đầy đủ ứng dụng. Benchmark end-to-end bao gồm client, connection pool, mạng, database và storage; nó gần trải nghiệm request hơn nhưng khó chỉ ra nguyên nhân nếu thiếu profiling. Chọn phép đo theo câu hỏi, giữ một thay đổi chính mỗi lần và lưu plan, dữ liệu, cấu hình, phiên bản cùng kết quả để có thể lặp lại.

## Profile để tìm phần tốn thời gian

Sau khi biết điều gì chậm, hãy tìm xem thời gian trôi qua ở đâu. Profile nhóm các công việc tương tự rồi xếp theo tổng thời gian có thể chỉ ra query nào đáng điều tra trước. Nhưng profile chỉ là bản tóm tắt: một query chạy rất nhiều lần có thể đứng đầu dù từng lần đều nhanh; query hiếm nhưng cực chậm có thể không chiếm nhiều tổng thời gian mà vẫn làm hỏng trải nghiệm. Tổng và trung bình không thay được histogram hoặc percentiles.

Có hai câu hỏi riêng: query đang **làm việc** tốn CPU/I/O, hay đang **chờ** lock, disk, connection hoặc tài nguyên dùng chung? Thống kê gộp theo query giúp tìm loại câu lệnh tiêu tốn nhiều thời gian; plan của một lần chạy giúp lần theo scan, join, sort, số dòng ước tính và số dòng thực tế. Nếu CPU thấp mà response vẫn dài, chỉ nhìn CPU profile có thể bỏ lỡ nguyên nhân chờ.

PostgreSQL có thể gom thống kê các câu lệnh tương tự bằng **pg_stat_statements** nếu module đã được bật. MySQL 8.4 có digest summary của Performance Schema và slow query log để tìm nhóm query hoặc lần chạy đáng chú ý. Dữ liệu ở database không mặc nhiên bằng toàn bộ thời gian người dùng chờ. Ví dụ, slow log tách Query_time và Lock_time, nhưng tài liệu MySQL nói thời gian lấy lock ban đầu không được tính vào thời gian thực thi ghi trong log. Hãy ghép số đo phía database với thời gian request ở ứng dụng.

Một query riêng lẻ chậm khác với sự cố toàn server. Nếu query luôn chậm trong khi hệ thống bình thường, tập trung vào query, tham số, plan và actual rows. Nếu nhiều query cùng chậm theo từng đợt, xem thêm connection saturation, lock wait, buffer miss, checkpoint/flush, redo/WAL pressure, disk latency và CPU. Counter tích lũy từ lúc server khởi động không cho biết điều gì xảy ra trong phút vừa rồi; lấy chênh lệch theo khoảng thời gian và so với baseline.

Khi sự cố xảy ra bất chợt, hãy chụp các dữ kiện gần cùng thời điểm: query và tham số, plan, số dòng thực tế, trạng thái transaction, lock/wait events và tài nguyên máy. Nếu có chỉ dấu đáng tin báo sự cố bắt đầu, có thể dùng nó để kích hoạt thu thập chi tiết hơn, thay vì liên tục ghi mọi thứ ở mức nặng. Công cụ đo cũng có overhead; sampling giảm chi phí nhưng có thể bỏ lỡ sự kiện ngắn. HPM dùng strace làm ví dụ để xem system call và I/O trên Linux; đây là công cụ chuyên sâu có thể làm process chậm đáng kể khi attach, nên chỉ dùng khi có giả thuyết cụ thể và kiểm soát được tác động.

Database không phải lúc nào cũng là nút thắt. Nhiều round trip, ứng dụng tải quá nhiều cột hoặc dòng, connection pool phải xếp hàng, hay chuyển JSON tốn CPU đều có thể kéo dài request dù query time thấp. Đo từng lớp để biết thời gian nằm ở client, ứng dụng, mạng hay database trước khi thêm index.

## Giữ nguyên kết quả và transaction semantics

Truy vấn mới nhanh hơn chưa chắc thay thế được truy vấn cũ. Tách một JOIN thành nhiều query có thể giúp tái dùng object đã cache hoặc giảm số dòng trung gian, nhưng cũng thêm round trip và logic ghép dữ liệu ở ứng dụng. Nếu các query chạy ở transaction hoặc snapshot khác nhau, chúng có thể nhìn thấy phiên bản dữ liệu khác nhau; hành vi cụ thể phụ thuộc isolation level và ranh giới transaction.

Cache giảm việc đọc lặp nhưng đặt ra câu hỏi khi nào invalidation xảy ra và người đọc chấp nhận dữ liệu cũ đến đâu. Summary table đổi chi phí tính toán mỗi lần đọc thành chi phí cập nhật khi ghi. Materialized view có thể tăng tốc query phân tích nhưng kết quả chỉ mới theo lịch refresh của nó. Mỗi cách đổi một chi phí lấy một chi phí khác; lựa chọn cần khớp yêu cầu freshness và cách khôi phục nếu cập nhật bị trễ.

Trước khi phát hành tối ưu, hãy so cả kết quả và transaction semantics chứ không chỉ latency. Theo dõi index mới sau triển khai, đo ảnh hưởng lên ghi và chuẩn bị cách quay lại nếu workload xấu đi. Hint hoặc đổi biến cấu hình toàn server có thể ảnh hưởng query khác; thay đổi hẹp và đo được thường dễ giải thích hơn.

## Tự kiểm tra

**Vì sao (customer_id, status, created_at) phù hợp với truy vấn mẫu?** Hai cột đầu có điều kiện bằng nhau nên tạo thành vùng khóa liên tục; created_at xếp đơn trong vùng đó để database đọc 30 đơn mới nhất rồi dừng.

**Nếu status có độ chọn lọc cao nhất, nó có luôn phải đứng đầu không?** Không. Hãy xem các tiền tố mà truy vấn khác cần, điều kiện là bằng hay khoảng, thứ tự đầu ra và phân bố dữ liệu thật. Index giúp một truy vấn có thể làm truy vấn khác không dùng được tiền tố cần thiết.

**Nếu index chứa đủ cột, chắc chắn không cần đọc bảng chứ?** Không. PostgreSQL còn cần thông tin visibility cho snapshot; page chưa all-visible có thể vẫn phải đọc heap. Optimizer cũng có thể thấy đường truy cập khác rẻ hơn.

**Vì sao tiền tố trái tìm được customer nhưng không tìm được riêng status?** Các dòng được nhóm theo customer trước nên status của customer 12 không liền với cùng status dưới mọi customer khác. Skip scan có thể xử lý một số trường hợp, nhưng phiên bản và plan phải xác nhận.

**Khi nào quét cả bảng nhanh hơn dùng index?** Khi truy vấn cần nhiều dòng hoặc các lần tra index rải qua phần lớn page, quét tuần tự có thể rẻ hơn nhiều bước nhảy ngẫu nhiên rồi sort.

**Vì sao benchmark nhanh hơn từ lần chạy thứ hai?** Cache, page đã được làm nóng, plan cache hoặc dữ liệu đã được tải có thể thay đổi. Ghi rõ đang đo warm hay cold behavior.

**Vì sao cần p95/p99 khi trung bình đã tốt?** Trung bình có thể che một nhóm request chậm do lock, I/O, queue hoặc spill; tail latency ảnh hưởng thời hạn xử lý và trải nghiệm người dùng.

Nguồn: Arnaud Lauret, *Designing Web APIs*, chương 6 “Database Indexes”, PDF vật lý pp.100–101 (trang in 86–87): index giúp tìm các dòng khớp mà không so mọi dòng; ví dụ lookup người dùng bằng email; chi phí storage và ghi khi thêm nhiều index; các cột thường dùng trong `WHERE`, `ORDER BY`, `GROUP BY`. Đây là phần giới thiệu; quy tắc composite index và hành vi optimizer được giải thích từ các nguồn Database chuyên sâu bên dưới. *Designing Data-Intensive Applications*, ấn bản 2, Chương 4, “Multicolumn and Secondary Indexes” và “Storing Values Within the Index”; *High Performance MySQL*, ấn bản 3, Chương 2 “Benchmarking MySQL”, Chương 3 “Profiling Server Performance”, Chương 5 “Indexing for High Performance” và “Index and Table Maintenance”, Chương 6 “Query Performance Optimization”. Để xem hành vi engine hiện hành, đọc [PostgreSQL 18: Multicolumn Indexes](https://www.postgresql.org/docs/18/indexes-multicolumn.html), [Indexes and ORDER BY](https://www.postgresql.org/docs/18/indexes-ordering.html), [Combining Multiple Indexes](https://www.postgresql.org/docs/18/indexes-bitmap-scans.html), [Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html), [Index-Only Scans and Covering Indexes](https://www.postgresql.org/docs/18/indexes-index-only-scans.html), [Examining Index Usage](https://www.postgresql.org/docs/18/indexes-examine.html), [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html), [pg_stat_statements](https://www.postgresql.org/docs/18/pgstatstatements.html), [REINDEX](https://www.postgresql.org/docs/18/sql-reindex.html), cùng [MySQL 8.4: Multiple-Column Indexes](https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html), [ORDER BY Optimization](https://dev.mysql.com/doc/refman/8.4/en/order-by-optimization.html), [Clustered and Secondary Indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html), [Column Indexes](https://dev.mysql.com/doc/refman/8.4/en/column-indexes.html), [Performance Schema Statement Digests](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-statement-digests.html), [Slow Query Log](https://dev.mysql.com/doc/refman/8.4/en/slow-query-log.html), [EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [OPTIMIZE TABLE](https://dev.mysql.com/doc/refman/8.4/en/optimize-table.html), [Locks Set by Different SQL Statements in InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html) và [Verifying Index Usage](https://dev.mysql.com/doc/refman/8.4/en/verifying-index-usage.html).
