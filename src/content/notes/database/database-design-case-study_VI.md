---
title: "Thiết kế một database và giải thích từng quyết định"
category: "Database"
tags: ["database", "system-design", "transactions", "case-study"]
description: "Theo một cửa hàng từ yêu cầu và mô hình dữ liệu đến transaction, index, khôi phục và quyết định khi nào cần mở rộng."
updated: 2026-10-27
translationKey: "database/database-design-case-study"
---

Một cửa hàng cần nhận đơn, giữ số lượng tồn kho, lưu đúng mức giá khách đã chấp nhận và lập báo cáo bán hàng. Câu hỏi thiết kế không phải là “database nào mạnh nhất?”, mà là: hệ thống phải giữ đúng điều gì, những thao tác nào thường xảy ra, và lúc nào một lựa chọn bắt đầu không còn đáp ứng được yêu cầu?

Bài này dựng một phương án từ những điều cửa hàng cần làm. Ta bắt đầu bằng một database quan hệ trên một primary, rồi lần lượt xem schema, query, transaction, retry, backup và báo cáo. Replica hay shard chỉ xuất hiện khi có yêu cầu đo được khiến lựa chọn hiện tại không còn đủ.

Để tập trung vào phần database, ví dụ giả định mỗi đơn chỉ dùng một loại tiền tệ, chưa tính thuế/giảm giá, không dùng dirty read, và coi đơn được chấp nhận khi transaction commit. Tích hợp thanh toán hay vận chuyển nằm ngoài ví dụ. Khi thêm tiền tệ, khuyến mãi hoặc trạng thái hủy/hoàn, các quy tắc đó phải được thêm vào snapshot và invariant thay vì suy ra từ giá catalog hiện tại.

## Bắt đầu bằng những điều không được sai

Trước khi chọn bảng hay index, viết các quy tắc nghiệp vụ sao cho có thể kiểm tra:

| Yêu cầu | Quy tắc có thể kiểm tra |
| --- | --- |
| Không bán vượt tồn kho | Số lượng có thể bán không bao giờ nhỏ hơn 0. |
| Đơn hàng nhất quán | Đơn được chấp nhận cùng toàn bộ dòng hàng và phần giảm tồn; nếu một dòng không đủ hàng thì không phần nào được ghi nhận. |
| Giá lịch sử ổn định | Mỗi dòng đơn giữ mức giá đã chấp nhận lúc đặt, dù giá sản phẩm đổi về sau. |
| Retry không tạo đơn thứ hai | Trong thời gian còn giữ request key, cùng khách và request ID chỉ tạo tối đa một đơn đã commit; dùng lại ID với nội dung khác phải bị từ chối. |
| Báo cáo có nghĩa rõ | “Tổng giá trị đơn được chấp nhận” được tính từ giá snapshot, không bị đổi theo giá hiện tại của catalog. |

Đây là invariant của thiết kế. “Báo cáo nhanh” hay “luôn sẵn sàng” lại cần mục tiêu có con số: bao nhiêu truy vấn, độ trễ tối đa, thời gian ngừng cho phép, RPO (mức dữ liệu tối đa có thể mất) và RTO (thời gian tối đa để phục hồi). Nếu chưa biết những con số đó, ta có thể đo và đặt mục tiêu sau; không nên giả vờ rằng một thiết kế cụ thể đã đáp ứng SLA chưa từng được nêu.

## Chọn mô hình dữ liệu theo quan hệ cần giữ

Đơn hàng chứa nhiều sản phẩm; cùng một sản phẩm có thể xuất hiện trong nhiều đơn. Tồn kho thay đổi theo từng sản phẩm, còn đơn hàng phải giữ lịch sử riêng. Các quan hệ, khóa ngoại và transaction nhiều bảng khiến mô hình quan hệ là điểm bắt đầu phù hợp cho trường hợp này.

~~~mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER ||--o{ REQUEST_DEDUP : submits
    REQUEST_DEDUP o|--|| ORDER : identifies
    ORDER ||--|{ ORDER_ITEM : contains
    PRODUCT ||--o{ ORDER_ITEM : referenced_by
    PRODUCT ||--|| INVENTORY : has

    CUSTOMER {
        bigint customer_id PK
    }
    PRODUCT {
        bigint product_id PK
        string sku UK
        decimal current_price
        string currency
        boolean active
    }
    INVENTORY {
        bigint product_id PK, FK
        int available_qty
    }
    ORDER {
        bigint order_id PK
        bigint customer_id FK
        timestamp accepted_at
        string status
        decimal total_amount
        string currency
    }
    ORDER_ITEM {
        bigint order_id PK, FK
        int line_no PK
        bigint product_id FK
        string sku_snapshot
        string title_snapshot
        int quantity
        decimal unit_price_snapshot
    }
    REQUEST_DEDUP {
        bigint customer_id PK, FK
        string request_id PK
        string payload_hash
        bigint order_id FK, UK
    }
~~~

Tên trong sơ đồ là các quan hệ logic; kiểu dữ liệu, cú pháp khóa và cách tạo index cần được điều chỉnh theo DBMS đã chọn. **available_qty** là số lượng còn có thể bán trong ví dụ này. Nó không phải tổng lịch sử nhập/xuất; nếu cần truy vết từng lần thay đổi tồn kho, có thể thêm sổ biến động, nhưng khi đó phép ghi sổ và cập nhật số dư phải nằm trong cùng transaction và được kiểm tra như một invariant khác.

**products.current_price** phục vụ catalog hiện tại. Khi tạo đơn, ta chép giá, SKU và tên cần hiển thị vào **order_items**. Nhờ vậy, nếu catalog đổi tên hoặc giá vào ngày mai, đơn cũ vẫn mô tả điều khách đã chấp nhận. **orders.total_amount** cũng là snapshot để đọc nhanh; vì nó lặp lại thông tin từ các dòng hàng, transaction phải bảo đảm nó bằng tổng số lượng nhân giá snapshot, theo quy tắc làm tròn và tiền tệ đã chọn. Nếu không cần đọc tổng thường xuyên, có thể bỏ cột này và tính từ **order_items**; đổi lại, việc đọc từng đơn cần phép tổng hợp.

Khóa ngoại tới **products** giúp liên kết dòng đơn với catalog, còn các trường snapshot giữ lịch sử nếu sản phẩm bị ngừng bán. Chính sách xóa product cần được chọn rõ: thường ta ngừng kích hoạt thay vì xóa vật lý một product còn được đơn cũ tham chiếu. Không nên để một thao tác dọn catalog vô tình xóa lịch sử bán hàng.

Hàng trong **request_dedup** chỉ được thấy khi transaction commit. Trong transaction đang tạo đơn, **order_id** có thể tạm rỗng; trước commit, ta phải nối nó tới đúng order. Ràng buộc unique trên order_id ngăn hai request key cùng trỏ vào một order nếu mô hình này yêu cầu quan hệ một-một.

## Chỉ mục query phục vụ thật

Từ yêu cầu, ta liệt kê đường truy cập trước khi thêm index:

| Thao tác | Điều kiện và thứ tự | Index khởi đầu để cân nhắc |
| --- | --- | --- |
| Tìm product theo SKU | sku = ? | Unique index trên products(sku). |
| Tìm tồn kho của product | product_id = ? | Khóa chính inventory(product_id). |
| Đọc các dòng của một đơn | order_id = ?, theo line_no | order_items(order_id, line_no). |
| Xem đơn gần đây của một khách | customer_id = ?, mới nhất trước | orders(customer_id, accepted_at, order_id) với hướng phù hợp dialect. |
| Chống request lặp | customer_id = ? AND request_id = ? | Unique key trên cặp này. |

Ví dụ query lịch sử đơn:

~~~sql
SELECT order_id, accepted_at, status, total_amount, currency
FROM orders
WHERE customer_id = :customer_id
ORDER BY accepted_at DESC, order_id DESC
LIMIT 20;
~~~

Điều kiện lọc bắt đầu từ customer_id, còn hai cột sắp xếp tạo thứ tự ổn định khi nhiều đơn có cùng timestamp. Tổ hợp cột là giả thuyết dựa trên access pattern, không phải lời hứa rằng mọi optimizer sẽ dùng index đó. Sau khi có dữ liệu đại diện, xem execution plan, số dòng ước lượng/thực tế và chi phí ghi thêm index. Index làm query nhất định rẻ hơn, nhưng mỗi lần đổi dòng cũng phải duy trì thêm cấu trúc.

Query báo cáo cần quy định rõ đang đếm gì. Nếu muốn tổng giá trị các đơn được chấp nhận theo ngày:

~~~sql
-- Pseudocode: calendar_day converts an instant to the report's timezone.
SELECT calendar_day(accepted_at, :report_timezone) AS accepted_day,
       currency,
       SUM(total_amount) AS accepted_order_value
FROM orders
GROUP BY calendar_day(accepted_at, :report_timezone), currency;
~~~

calendar_day là tên giả định cho phép chuyển timestamp sang ngày theo timezone của báo cáo; hàm và cách lưu thời điểm phụ thuộc dialect. accepted_at cần theo một quy tắc nhất quán, chẳng hạn thời điểm ứng dụng ghi nhận đơn trong transaction; timestamp đó không tự chứng minh thứ tự commit chính xác. Ta gọi đây là **giá trị đơn được chấp nhận**, không tự gọi là doanh thu kế toán: cách tính thuế, hủy đơn, hoàn tiền và thời điểm ghi nhận doanh thu chưa được quy định trong ví dụ.

## Đặt đơn như một transaction có ranh giới rõ

Giả sử catalog và tồn kho ban đầu như sau:

| Product | Giá hiện tại | Có thể bán |
| --- | ---: | ---: |
| 101 — Coffee | USD 12.50 | 3 |
| 202 — Filter | USD 4.00 | 1 |

Khách 42 gửi request R-884 mua hai Coffee và một Filter. Tổng snapshot là 2 × 12.50 + 1 × 4.00 = USD 29.00; sau khi đơn commit, tồn còn một Coffee và không còn Filter. Cùng lúc, khách B cũng muốn hai Coffee. Nếu hai request cùng đọc “còn 3” rồi mỗi bên tự ghi “còn 1”, số tồn có thể sai. Việc đọc rồi ghi ở hai bước rời nhau không tạo thành một phép giữ chỗ nguyên tử.

Ta định nghĩa một đơn chỉ được chấp nhận nếu tất cả dòng hàng đều đủ tồn. Trước transaction, kiểm tra customer hợp lệ, số lượng dương, loại tiền thống nhất và chuẩn hóa thứ tự các dòng; nếu request lặp cùng một product thì gộp số lượng hoặc từ chối theo contract API. Trong một transaction, luồng khái niệm là:

1. Bắt đầu transaction và đăng ký (customer_id, request_id) dưới unique key. Lưu fingerprint của payload đã chuẩn hóa để phát hiện trường hợp một ID bị dùng lại với nội dung khác.
2. Đọc và khóa các product cần thiết theo thứ tự ID thống nhất. Xác nhận product còn bán, rồi lấy giá snapshot. Sắp thứ tự khóa giúp giảm một số deadlock; nó không loại trừ mọi deadlock.
3. Với từng product, giảm tồn có điều kiện: chỉ cập nhật khi available_qty >= quantity. Kiểm tra mỗi cập nhật có tác động lên đúng một hàng.
4. Nếu thiếu một sản phẩm, hủy toàn transaction. Các lần giảm tồn trước đó, request record chưa hoàn tất và dữ liệu đơn đều quay lui cùng nhau.
5. Nếu mọi dòng đều thành công, ghi order, các order item với giá snapshot và tổng tiền đã tính; nối request record tới order.
6. Commit. Chỉ sau khi commit thành công mới trả về order ID.

Pseudocode SQL dưới đây diễn tả điều kiện quan trọng, không phải câu lệnh copy nguyên trạng cho mọi engine:

~~~sql
BEGIN;

-- Claim a stable request key; reject the same key with a different payload.
INSERT INTO request_dedup (customer_id, request_id, payload_hash)
VALUES (:customer_id, :request_id, :payload_hash);

-- For each item, in a consistent product_id order:
UPDATE inventory
SET available_qty = available_qty - :quantity
WHERE product_id = :product_id
  AND available_qty >= :quantity;
-- If affected_rows != 1, ROLLBACK the entire order.

-- Insert the order and price/name/SKU snapshots, then link request_dedup.
COMMIT;
~~~

Nếu request key đã tồn tại, không chạy tiếp các bước giảm tồn: đọc kết quả đã lưu, so sánh fingerprint và trả lại cùng order khi nội dung trùng; từ chối nếu nội dung khác. Một số dialect biến lỗi unique-key thành lỗi transaction, nên nhánh đọc lại có thể cần transaction mới hoặc cú pháp conflict-handling riêng. Pseudocode bỏ chi tiết cú pháp đó.

Phép cập nhật có điều kiện gộp việc kiểm tra và trừ số lượng vào một write được database tuần tự hóa trên hàng tồn kho. Giả sử transaction A mua hai món khi còn ba và commit trước khi transaction B được xét lại: B có thể trừ tiếp chỉ khi sau đó vẫn còn ít nhất hai món. Nếu A rollback thay vì commit, B có thể thành công khi thấy lại số tồn cũ. Cách lock, chờ và đánh giá điều kiện cụ thể cần được xác minh trên engine/isolation đã chọn. Nếu mọi đường ghi tồn đều dùng quy tắc này, một cặp lần đọc đồng thời không thể tự làm available_qty âm.

~~~mermaid
sequenceDiagram
    participant A as Khách A
    participant B as Khách B
    participant DB as Database
    A->>DB: Trừ 2 khi available_qty = 3
    DB-->>A: Thành công; còn 1
    A->>DB: Commit đơn A
    B->>DB: Trừ 2 khi available_qty hiện hành = 1
    DB-->>B: Cập nhật 0 hàng
    B->>DB: Rollback toàn đơn
~~~

Request R-884 còn giảm một Filter trong cùng transaction. Nếu đơn của khách B cũng đã giảm một loại hàng khác trước khi phát hiện Coffee không đủ, rollback phải hoàn tác cả lần giảm đó. Đây là kết quả logic cần giữ; database có thể biểu hiện nó bằng chờ khóa, xung đột hoặc lỗi theo isolation và dialect.

Khi một đơn có nhiều product, transaction giữ nhiều khóa tới commit. Hai request khóa các product theo thứ tự khác nhau có thể tạo chu trình chờ; thứ tự khóa nhất quán giảm khả năng đó, nhưng ứng dụng vẫn phải xử lý deadlock/serialization failure bằng cách retry **toàn transaction** với cùng request ID. Không được retry riêng bước giảm tồn rồi tiếp tục ghi phần còn lại.

Số lượng phải dương; available_qty cần NOT NULL và bị chặn không nhỏ hơn 0; giá dùng kiểu số chính xác phù hợp và có quy tắc làm tròn. Dùng CHECK, kiểu phù hợp hoặc validation ở nhiều lớp theo khả năng của engine. Một ràng buộc phía ứng dụng không thay được kiểm tra database nếu còn job hay đường ghi khác có thể tạo dữ liệu không hợp lệ. Database thường không cho CHECK đơn giản tổng hợp các dòng từ bảng khác; order total vì vậy cần được tính và ghi cùng transaction hoặc được kiểm tra bằng một cơ chế khác.

### Cùng một request được gửi lại

Giả sử transaction đã commit nhưng response bị mất trên mạng. Client không biết đơn có tồn tại hay không. Nếu gửi request ID mới, hệ thống có thể tạo hiệu ứng lần hai. Nếu gửi lại (customer 42, request R-884) với cùng payload, unique key tìm thấy kết quả đã ghi và server trả về order cũ mà không trừ tồn thêm lần nữa. Nếu fingerprint không khớp, server từ chối dùng lại ID đó.

~~~mermaid
sequenceDiagram
    participant C as Client
    participant DB as Primary
    C->>DB: Gửi request R-884
    DB->>DB: Ghi order, trừ tồn, lưu request key
    DB-->>C: Commit xong; response bị mất
    C->>DB: Retry cùng R-884 và cùng payload
    DB-->>C: Trả lại order đã ghi, không trừ tồn lần nữa
~~~

Ranh giới bảo đảm phải được nói rõ: ví dụ này khử trùng lặp **đơn đã commit** theo khóa (customer_id, request_id). Nếu transaction thất bại vì thiếu hàng và rollback, request key cũng rollback; lần thử sau có thể thành công khi hàng được bổ sung. Nếu sản phẩm cần lặp lại chính xác cả kết quả thất bại, thiết kế phải lưu kết quả từ chối bền vững và quản lý trạng thái request riêng. Thời hạn giữ idempotency record cũng giới hạn thời gian khử duplicate; xóa record quá sớm có thể cho phép một retry muộn tạo đơn mới.

Sau timeout không nên suy ra “chưa commit”. Hãy hỏi primary bằng request ID; nếu kết quả vẫn chưa thể biết, retry cùng ID. Đọc từ replica bị trễ có thể trả lời “chưa thấy” dù primary đã commit, nên không dùng một replica stale để quyết định tạo hiệu ứng mới.

## Mở rộng khi workload chứng minh cần thiết

Ban đầu, một primary giữ catalog, tồn kho, order và request record trong cùng transaction. Một backup có kiểm chứng bảo vệ khả năng phục hồi; backup không phục vụ query và không tự cập nhật liên tục như replica.

~~~mermaid
flowchart LR
    A[Ứng dụng] -->|đặt hàng và quyết định tồn| P[(Primary database)]
    P -->|WAL / binlog / backup stream| B[(Backup và log lưu trữ)]
    P -.->|chỉ khi cần tải đọc| R[(Read replica)]
    Q[Báo cáo chấp nhận độ trễ] --> R
    A -->|đọc xác nhận vừa ghi| P
~~~

Nếu đọc lịch sử hoặc báo cáo làm cạnh tranh tài nguyên với đặt đơn, ta đo query latency, lock wait, CPU, I/O và replica lag. Read replica có thể nhận query chấp nhận độ trễ; kiểm tra tồn và xác nhận vừa đặt hàng vẫn cần đường đọc có guarantee đủ mạnh. Một người vừa đặt đơn có thể đọc primary hoặc chờ replica vượt qua log position của lần ghi. Phân phối read không tự làm replica mới nhất.

Sharding chỉ có lý do khi dung lượng, write throughput, locality hoặc mức cô lập đã chạm giới hạn single-primary sau khi query/index/workload được chẩn đoán. Nếu shard theo customer, truy vấn lịch sử của khách dễ định tuyến, nhưng hai đơn vẫn có thể tranh cùng tồn kho toàn cục. Nếu shard theo product, tồn kho co-locate hơn nhưng một đơn có thể chứa product ở nhiều shard. Khi một invariant vượt qua shard boundary, cần một protocol phối hợp hoặc đổi mô hình; không thể coi BEGIN/COMMIT cục bộ là transaction toàn cụm.

Vì vậy quyết định scale phải trả lời hai câu: bottleneck đo được là gì, và dữ liệu nào cần thay đổi cùng nguyên tử? Shard key không chỉ là phép chia đều byte; nó quyết định request phải định tuyến ra sao, query nào fan-out và invariant nào trở nên phân tán.

## Migration, vận hành và khôi phục

Giả sử ta cần thêm discount_amount vào từng dòng đơn. Có thể thêm cột nullable hoặc giá trị mặc định tương thích, triển khai code mới có thể đọc cả dòng cũ lẫn mới, rồi cho writer bắt đầu ghi giá trị mới. Backfill theo lô nhỏ có checkpoint; so sánh tổng tiền và kiểm tra dòng còn thiếu; chuyển reader sau khi dữ liệu đã đạt invariant; chỉ siết NOT NULL ở bước sau nếu có căn cứ. Nếu code cũ còn ghi mà không biết cột mới, phải giữ tương thích hoặc dừng nó trước khi contract schema. Nếu dữ liệu nguồn cũ không lưu discount, không thể backfill một lịch sử chính xác bằng suy đoán.

Theo dõi các tín hiệu gắn với câu hỏi vận hành:

- Đặt hàng chậm: phân biệt query plan xấu, lock wait, disk I/O và connection pool cạn.
- Lỗi cập nhật tồn: đếm conflict do hết hàng riêng với deadlock hoặc lỗi serialization; chúng cần cách báo lỗi/retry khác nhau.
- Replica đọc cũ: theo dõi lag theo vị trí log và đặt fallback cho đường read-after-write.
- Phục hồi: ghi nhận lần backup thành công, tuổi bản backup/log, kết quả restore rehearsal và thời gian đạt RTO đã đặt.
- Bảo mật: tách quyền ứng dụng, migration và vận hành; kiểm soát ai có thể đọc backup/log và không ghi raw thông tin khách vào mọi query log.

Commit chỉ bền theo cấu hình durability thực tế của DBMS, filesystem và chính sách xác nhận replica nếu có. Thiết kế phải thử restore từ backup và log tới một điểm đã biết, rồi kiểm tra invariant: tổng dòng hàng khớp order total, tồn kho không âm, request key trỏ tới đúng order, và báo cáo dùng đúng snapshot. Một lệnh backup thành công chưa chứng minh hệ thống khôi phục được trong RTO.

## Vì sao chưa chọn các phương án khác?

| Phương án | Khi nào có lý do chọn? | Vì sao chưa cần ở đây? |
| --- | --- | --- |
| Nhúng toàn bộ dòng hàng vào một document | Khi đơn chủ yếu được đọc/ghi như một aggregate, cập nhật product độc lập và giới hạn transaction document đáp ứng invariant. | Tồn kho dùng chung giữa nhiều đơn; cần phối hợp atomic với order và request dedup. |
| Thêm read replica | Khi read workload gây bottleneck đo được và một số query chấp nhận freshness trễ. | Chưa có số đo; replication tạo thêm failure/freshness states và không thay backup. |
| Shard | Khi một nút không đáp ứng được giới hạn về storage, write/load hoặc locality đã xác định. | Làm invariant đơn hàng–tồn kho phức tạp hơn và cần protocol khi dữ liệu nằm khác shard. |
| Lưu mọi sự kiện thay cho bảng trạng thái | Khi cần lịch sử sự kiện đầy đủ và chấp nhận xây lại trạng thái từ log. | Tồn hiện tại, đơn và log cùng lúc làm tăng số biểu diễn phải giữ đồng bộ; chưa có yêu cầu đó. |

Không có lựa chọn nào luôn sai. Mỗi lựa chọn đổi một chi phí này lấy một bảo đảm hoặc khả năng khác; requirements và access patterns quyết định có đáng đổi hay chưa.

## Tự kiểm tra

Ngày mai cửa hàng yêu cầu khách phải thấy đơn ngay sau khi bấm “Đặt”, còn báo cáo có thể trễ tối đa 15 phút. Đồng thời, lưu lượng đọc tăng gấp năm nhưng số đơn ghi mỗi giây không đổi. Điều gì nên thay đổi trước, và điều gì không nên đưa sang replica?

**Lời giải:** trước hết đo lại nguồn tốn thời gian để xác nhận bottleneck thật sự là đọc, rồi thử một replica cho báo cáo nếu độ trễ 15 phút phù hợp và được giám sát. Đường xác nhận đơn mới vẫn đọc primary, hoặc dùng session/position guarantee để chờ replica bắt kịp; không trả lời “chưa có đơn” chỉ vì replica trễ. Tồn kho và dedup vẫn được thay đổi trên primary trong transaction hiện có. Nếu primary còn đủ write capacity, shard không giải quyết bottleneck đọc đã nêu mà chỉ thêm routing và consistency phức tạp. Nếu đo cho thấy primary là bottleneck khác, thiết kế cần quay lại yêu cầu tương ứng thay vì đoán.

## Đọc tiếp

- [Đọc yêu cầu và workload trước khi chọn database](/vi/notes/database/database-workloads-requirements-and-capacity/) — biến mục tiêu thành load và access patterns.
- [Mô hình quan hệ và thiết kế dữ liệu](/vi/notes/database/relational-model-and-data-design/) — khóa, quan hệ và chuẩn hóa.
- [Thiết kế index và hiệu năng query](/vi/notes/database/index-design-and-query-performance/) — kiểm chứng index bằng workload và plan.
- [Isolation level và các anomaly đồng thời](/vi/notes/database/isolation-levels-and-concurrency-anomalies/) — phân tích lịch transaction và invariant.
- [Retry transaction và idempotency](/vi/notes/database/transaction-retries-and-idempotency/) — phục hồi khi ACK bị mất hoặc transaction bị hủy.
- [Backup và mục tiêu khôi phục database](/vi/notes/database/database-backups-and-recovery-objectives/) — đặt RPO/RTO có thể kiểm tra.
- [Replication lag, session guarantees và failover](/vi/notes/database/replication-lag-session-guarantees-and-failover/) — phân biệt đọc mới với replica trễ.
- [Materialized view và cách cập nhật tăng dần](/vi/notes/database/materialized-views-and-incremental-maintenance/) — quyết định khi nào nên tính sẵn kết quả báo cáo.
- [Database security, privacy và vòng đời dữ liệu](/vi/notes/database/database-security-privacy-and-data-lifecycle/) — quyền, log và retention.

**Nguồn tổng hợp:** bài này nối các nguyên lý đã học trong *Designing Data-Intensive Applications*, *Database Internals* và các note về schema, index, transaction, retry, WAL/recovery, backup, replication, sharding, migration, materialized view, observability, correctness và security. Ví dụ và pseudo-SQL là mô hình thiết kế; cú pháp, isolation, durability, online DDL và RLS phải được xác minh trên engine/version triển khai.
