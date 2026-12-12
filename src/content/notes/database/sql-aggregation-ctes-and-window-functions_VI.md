---
title: "Gom nhóm và tính toán trên tập kết quả"
category: "Database"
tags: ["database", "sql", "aggregation", "cte", "window-functions"]
description: "Theo dấu từng dòng qua `GROUP BY`, aggregate, `CTE` và window frame để tránh sai tổng khi `JOIN`."
updated: 2026-10-27
translationKey: "database/sql-aggregation-ctes-and-window-functions"
---

Ở bài `JOIN`, ta thấy một dòng đơn hàng có thể xuất hiện nhiều lần khi nối với từng sản phẩm trong đơn. Đây là manh mối quan trọng trước khi tính tổng: muốn kết quả đúng, ta phải biết mỗi dòng đang đại diện cho điều gì. Bài này đi từ câu hỏi “mỗi khách mua bao nhiêu?” đến `GROUP BY`, `COUNT`, `SUM`, `CTE` và window function; mỗi lần đều theo dấu dữ liệu để biết phép tính đang đếm hoặc cộng ở cấp nào.

Ta tiếp tục với cửa hàng và mở rộng bộ đơn hàng. `order_id` nhận diện một đơn; một đơn có thể có nhiều dòng sản phẩm trong `order_items`.

| `order_id` | `customer_id` | `ordered_on` | `status` | total |
| --- | --- | --- | --- | ---: |
| O10 | C1 | 2026-10-01 | paid | 120 |
| O11 | C1 | 2026-10-02 | canceled | 40 |
| O12 | C2 | 2026-10-02 | paid | 75 |
| O13 | C4 | 2026-10-03 | pending | 30 |
| O14 | C1 | 2026-10-03 | paid | 60 |
| O15 | C1 | 2026-10-03 | paid | 30 |

| `order_id` | `line_no` | product | quantity |
| --- | ---: | --- | ---: |
| O10 | 1 | Notebook | 1 |
| O10 | 2 | Pen | 2 |
| O11 | 1 | Pen | 1 |
| O12 | 1 | Notebook | 1 |
| O12 | 2 | Mug | 1 |
| O14 | 1 | Mug | 1 |
| O15 | 1 | Pen | 3 |

Các bảng output dưới đây là kết quả dự kiến, tính từ chính dữ liệu mẫu và ngữ nghĩa SQL; chúng tôi không tuyên bố đã chạy query trên một database engine. Khi làm theo trên dữ liệu khác, hãy kiểm tra schema, khóa và trạng thái thật của ứng dụng.

## `GROUP BY` quyết định một dòng kết quả đại diện cho điều gì

Giả sử ta cần doanh thu từ các đơn đã thanh toán theo khách. Trước hết, `WHERE` bỏ những đơn không thuộc phạm vi; `GROUP BY` sau đó gom các đơn còn lại theo khách:

~~~sql
SELECT customer_id,
       COUNT(*) AS paid_order_count,
       SUM(total) AS paid_revenue
FROM orders
WHERE status = 'paid'
GROUP BY customer_id
ORDER BY customer_id;
~~~

`WHERE` giữ O10, O12, O14 và O15. `GROUP BY customer_id` tạo một nhóm cho C1 gồm O10/O14/O15, một nhóm cho C2 gồm O12. Các aggregate tính riêng trên từng nhóm:

| `customer_id` | paid_order_count | paid_revenue |
| --- | ---: | ---: |
| C1 | 3 | 210 |
| C2 | 1 | 75 |

`GROUP BY` làm thay đổi cấp độ của kết quả. Trước khi gom, mỗi dòng là một đơn; sau khi gom theo `customer_id`, mỗi dòng là một khách có ít nhất một đơn đã thanh toán. Khách C3 và C4 không có đơn paid trong đầu vào đã lọc nên không sinh nhóm. Nếu ta thêm `status` vào danh sách nhóm, kết quả sẽ có một nhóm riêng cho mỗi cặp khách–trạng thái. Vì vậy, hãy đọc các cột trong `GROUP BY` như câu trả lời cho câu hỏi: “Một dòng output đại diện cho một cái gì?”

Gom nhóm không tự sắp xếp kết quả. Nếu ứng dụng cần thứ tự xác định, hãy viết `ORDER BY` ngoài cùng như query trên. Thứ tự nội bộ mà engine dùng để tính toán không phải cam kết thứ tự hiển thị.

## Aggregate tính trên dòng nào?

`COUNT(*)` đếm các dòng đầu vào của aggregate. `COUNT(expression)` chỉ đếm dòng mà expression không phải `NULL`. `SUM(expression)` cộng các giá trị không `NULL`. Những khác biệt này đặc biệt dễ thấy sau `LEFT JOIN`.

Ta muốn liệt kê mọi khách, kể cả khách không có đơn đã thanh toán. Điều kiện trạng thái nằm trong `ON` để khách vẫn được giữ; sau đó ta so sánh ba cách đếm:

~~~sql
SELECT c.customer_id,
       COUNT(*) AS joined_rows,
       COUNT(o.order_id) AS paid_orders,
       SUM(o.total) AS paid_revenue,
       COALESCE(SUM(o.total), 0) AS revenue_or_zero
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
 AND o.status = 'paid'
GROUP BY c.customer_id
ORDER BY c.customer_id;
~~~

| `customer_id` | joined_rows | paid_orders | paid_revenue | revenue_or_zero |
| --- | ---: | ---: | ---: | ---: |
| C1 | 3 | 3 | 210 | 210 |
| C2 | 1 | 1 | 75 | 75 |
| C3 | 1 | 0 | `NULL` | 0 |
| C4 | 1 | 0 | `NULL` | 0 |

Với C3, phép nối không tìm thấy đơn paid nên `LEFT JOIN` tạo một dòng bổ sung có các cột o.* là `NULL`. Dòng đó vẫn là một dòng, vì vậy `COUNT(*)` bằng 1. Nhưng `o.order_id` là `NULL`, nên `COUNT(o.order_id)` bằng 0. `SUM(o.total)` không có giá trị số nào để cộng nên trả về `NULL`; `COALESCE` chỉ thay kết quả cuối cùng đó bằng số 0 theo ý nghĩa báo cáo.

Điều này cho thấy “không có giao dịch” và “doanh thu bằng 0” không tự động là cùng một khái niệm. Trong bảng dữ liệu, `NULL` có thể biểu thị chưa có giá trị hoặc không có dòng match; trong báo cáo, ta có thể muốn trình bày số 0. Hãy chỉ dùng `COALESCE` khi nghiệp vụ thật sự muốn quy đổi như vậy.

Nếu một query không có `GROUP BY` nhưng có aggregate, toàn bộ các dòng đủ điều kiện được coi là một nhóm. Chẳng hạn `COUNT(*)` trên đầu vào rỗng trả 0, còn `SUM(total)` không có giá trị nào để cộng nên trả `NULL`. Khi có `GROUP BY customer_id`, nhóm của khách không xuất hiện nếu không có dòng đầu vào cho nhóm đó. Đừng nhầm hai tình huống “một aggregate trên tập rỗng” và “không có nhóm cho một khóa”.

## `WHERE` lọc dòng, `HAVING` lọc nhóm

Hai điều kiện có thể trông giống nhau, nhưng chúng trả lời ở hai thời điểm khác nhau:

~~~sql
SELECT customer_id, SUM(total) AS paid_revenue
FROM orders
WHERE status = 'paid'
GROUP BY customer_id
HAVING SUM(total) >= 100
ORDER BY customer_id;
~~~

Đọc query theo thứ tự ý nghĩa:

1. `WHERE status = 'paid'` bỏ O11 và O13 trước khi gom.
2. `GROUP BY customer_id` gom các đơn còn lại theo khách.
3. `SUM(total)` tính doanh thu trong từng nhóm.
4. `HAVING SUM(total) >= 100` bỏ các nhóm có tổng thấp hơn 100.
5. `ORDER BY` sắp xếp các dòng kết quả nếu cần.

Kết quả chỉ còn C1 với 210; nhóm C2 có 75 nên bị `HAVING` loại. Nếu ta đặt `total >= 100` vào `WHERE`, O12 có giá trị 75 sẽ bị loại trước khi cộng. Điều đó thay câu hỏi từ “khách có tổng doanh thu ít nhất 100 không?” thành “khách có đơn riêng lẻ nào từ 100 trở lên không?”. Khi chuyển điều kiện giữa `WHERE` và `HAVING`, hãy kiểm tra xem nó đang nói về một dòng hay cả nhóm.

`HAVING` thường chứa điều kiện aggregate như `SUM(total)` hoặc `COUNT(*)`; `WHERE` xét từng dòng nguồn trước aggregate. Cách phân biệt này cũng giúp xử lý lỗi query chọn cột không thuộc nhóm: một giá trị phải xác định ở cấp nhóm, hoặc phải được gom bằng aggregate, thì mới có thể đại diện cho một dòng output.

## `JOIN` có thể làm aggregate sai dù phép cộng đúng

Giờ ta nối đơn với từng sản phẩm rồi cộng lại `orders.total`:

~~~sql
SELECT o.customer_id, SUM(o.total) AS supposed_revenue
FROM orders AS o
JOIN order_items AS i
  ON i.order_id = o.order_id
WHERE o.status = 'paid'
GROUP BY o.customer_id;
~~~

Query này có cú pháp hợp lệ nhưng sai cấp độ dữ liệu cho mục tiêu “doanh thu theo đơn”. O10 có hai dòng sản phẩm nên tổng đơn 120 bị lặp hai lần; O12 cũng có hai dòng. Các phép cộng thực tế là:

| `customer_id` | Tổng đơn paid đúng từ `orders` | Tổng sai sau `JOIN` `order_items` |
| --- | ---: | ---: |
| C1 | 120 + 60 + 30 = 210 | 120 + 120 + 60 + 30 = 330 |
| C2 | 75 | 75 + 75 = 150 |

`SUM` không biết rằng hai dòng O10 là hai sản phẩm thuộc cùng một đơn. Nó chỉ cộng các giá trị nhìn thấy trong tập đầu vào. Lỗi nằm ở `grain` — cấp độ mà một dòng đại diện — chứ không nằm ở phép cộng.

Trước khi thêm aggregate sau nhiều `JOIN`, hãy viết ra `grain` của từng bảng: `orders` có một dòng mỗi đơn; `order_items` có một dòng mỗi sản phẩm trong đơn. Sau `JOIN`, một dòng là một dòng sản phẩm kèm thông tin đơn. Muốn doanh thu theo đơn, hãy tính ở cấp đơn trước hoặc chỉ dùng bảng `orders`. `COUNT(DISTINCT o.order_id)` có thể đếm số đơn duy nhất, nhưng nó không sửa một `SUM(o.total)` đã bị nhân lên. Đừng dùng `DISTINCT` như miếng vá cho một phép tổng hợp sai `grain`.

## `CTE` đặt tên cho các bước truy vấn

Khi query có nhiều bước, một common table expression (`CTE`) cho phép đặt tên cho kết quả của một query con trong phạm vi một statement. Nó giúp người đọc thấy các bước theo tên nghiệp vụ:

~~~sql
WITH paid_orders AS (
  SELECT order_id, customer_id, total
  FROM orders
  WHERE status = 'paid'
),
revenue_by_customer AS (
  SELECT customer_id,
         COUNT(*) AS paid_order_count,
         SUM(total) AS paid_revenue
  FROM paid_orders
  GROUP BY customer_id
)
SELECT c.customer_id,
       COALESCE(r.paid_order_count, 0) AS paid_order_count,
       COALESCE(r.paid_revenue, 0) AS paid_revenue
FROM customers AS c
LEFT JOIN revenue_by_customer AS r
  ON r.customer_id = c.customer_id
ORDER BY c.customer_id;
~~~

paid_orders biểu diễn tập đơn thỏa điều kiện; revenue_by_customer biểu diễn phép gom theo khách; câu ngoài cùng bổ sung cả những khách chưa có nhóm doanh thu. Cách chia này tương đương việc lồng các subquery phù hợp, nhưng tên bước giúp ta kiểm tra dữ liệu ở từng `grain` dễ hơn.

`CTE` không phải bảng bền được tạo trong database và tên của nó chỉ sống trong statement đó. Cũng đừng suy ra rằng `CTE` luôn được ghi ra bảng tạm, luôn chỉ chạy một lần, hay luôn nhanh hơn subquery. PostgreSQL và MySQL có thể tối ưu, gộp hoặc vật chất hóa query con/`CTE` theo quy tắc của engine và cấu trúc query. Trước tiên hãy dùng `CTE` để diễn đạt ý định rõ; nếu hiệu năng là vấn đề, xem execution plan và tài liệu của đúng engine/version thay vì đoán từ cú pháp.

Bài này dùng `CTE` thường, không đệ quy. `WITH RECURSIVE` là một công cụ khác để lặp qua quan hệ như cây hoặc đồ thị; cần có trường hợp sử dụng riêng và quy tắc dừng, nên không nên thêm RECURSIVE chỉ vì query có nhiều bước.

## Window function giữ từng dòng nhưng nhìn được các dòng liên quan

`GROUP BY customer_id` tạo một dòng cho mỗi khách. Nhưng đôi khi ta muốn giữ từng đơn và đồng thời hiển thị tổng doanh thu lũy kế của khách tới đơn đó. Window function làm được điều này:

~~~sql
SELECT customer_id,
       order_id,
       ordered_on,
       total,
       SUM(total) OVER (
         PARTITION BY customer_id
         ORDER BY ordered_on, order_id
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS paid_total_so_far,
       COUNT(*) OVER (
         PARTITION BY customer_id
       ) AS paid_order_count
FROM orders
WHERE status = 'paid'
ORDER BY customer_id, ordered_on, order_id;
~~~

Trong phần `OVER`:

- `PARTITION BY customer_id` chia các đơn thành từng cửa sổ theo khách; nó không gộp các dòng thành một.
- `ORDER BY ordered_on, order_id` xác định thứ tự dùng bên trong mỗi cửa sổ.
- `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` chọn khung từ dòng đầu của cửa sổ tới dòng hiện tại.
- `COUNT(*) OVER (PARTITION BY customer_id)` tính số đơn paid trong cả cửa sổ của khách, rồi lặp con số đó trên từng dòng đơn.

Kết quả dự kiến:

| `customer_id` | `order_id` | `ordered_on` | total | paid_total_so_far | paid_order_count |
| --- | --- | --- | ---: | ---: | ---: |
| C1 | O10 | 2026-10-01 | 120 | 120 | 3 |
| C1 | O14 | 2026-10-03 | 60 | 180 | 3 |
| C1 | O15 | 2026-10-03 | 30 | 210 | 3 |
| C2 | O12 | 2026-10-02 | 75 | 75 | 1 |

So với aggregate thông thường, window function vẫn trả bốn dòng đơn; `GROUP BY` chỉ trả hai dòng khách. Cả hai đều có thể dùng `SUM`, nhưng `OVER` (...) nói rằng hãy tính tổng trên một vùng dòng liên quan và gắn kết quả vào từng dòng, còn `GROUP BY` nói hãy gộp các dòng thành một kết quả mỗi nhóm.

`ORDER BY` trong `OVER` không đảm bảo thứ tự cuối của output; thứ tự hiển thị vẫn cần `ORDER BY` ngoài cùng. Ngoài ra, O14 và O15 cùng ngày. Nếu chỉ sắp theo ngày, hai dòng là peers: chúng bằng nhau theo key sắp xếp. Với khung mặc định theo `RANGE`, các peer cùng ngày có thể cùng nhìn thấy tổng tới hết ngày đó, nên cả hai có thể nhận 210. Ở đây ta thêm `order_id` làm khóa phân xử và chỉ rõ `ROWS`, vì mục tiêu là tổng tăng từng dòng: O14 nhận 180 rồi O15 nhận 210. Khi cần kết quả từng dòng có thứ tự ổn định, hãy chọn tie-breaker duy nhất và frame phù hợp với câu hỏi.

Một hàm cửa sổ như `ROW_NUMBER()` đánh số từng dòng trong partition. Nếu các dòng hòa ở mọi khóa `ORDER BY`, thứ tự riêng của chúng không xác định; thêm khóa phụ khi mỗi dòng cần một số thứ tự ổn định. Nếu muốn xếp hạng theo giá trị và giữ đồng hạng, `RANK()` cho cùng thứ hạng nhưng để lại khoảng trống sau nhóm hòa; `DENSE_RANK()` cũng cho cùng thứ hạng nhưng không để khoảng trống. Với các giá trị 120, 60, 60, 30, `RANK()` cho 1, 2, 2, 4 còn `DENSE_RANK()` cho 1, 2, 2, 3. Đây là các ý định khác nhau: đánh số từng dòng, xếp hạng có khoảng trống hay xếp hạng liên tiếp.

Window function được tính trên tập dòng sau FROM, `WHERE`, `GROUP BY` và `HAVING`. Vì vậy, các đơn canceled đã bị loại trước khi cửa sổ tính tổng. Muốn lọc theo kết quả window, chẳng hạn lấy đơn đứng đầu mỗi khách theo ROW_NUMBER, hãy bọc query trong `CTE` hoặc subquery rồi lọc ở lớp ngoài; không đặt trực tiếp window function vào `WHERE` cùng cấp.

## Tự kiểm tra: theo dấu cấp độ kết quả

1. Query `GROUP BY customer_id` trên các đơn paid trả bao nhiêu dòng? Hai dòng: C1 và C2. C3/C4 không có đơn paid trong đầu vào sau `WHERE`, nên không hình thành nhóm.
2. Sau `LEFT JOIN` chỉ với đơn paid của C3, vì sao `COUNT(*)` = 1 nhưng `COUNT(o.order_id)` = 0? Dòng bổ sung của outer join vẫn là một dòng; khóa đơn ở phía phải là `NULL` nên expression đó không được `COUNT` tính.
3. Vì sao query `JOIN` `order_items` rồi `SUM(o.total)` cho C1 là 330 thay vì 210? O10 có hai item nên tổng 120 bị lặp; tổng sai là 120 + 120 + 60 + 30. Aggregate chỉ thấy dòng đầu vào, không tự biết `grain` nghiệp vụ.
4. Khác nhau giữa `HAVING SUM(total) >= 100` và `WHERE total >= 100` là gì? `HAVING` xét tổng sau khi gom nhóm; `WHERE` loại từng đơn trước khi tính tổng. Với C2, `HAVING` loại nhóm có 75, còn `WHERE total >= 100` loại đơn O12 trước khi cộng.
5. Vì sao window query khai báo cả `order_id` trong thứ tự và `ROWS` trong frame? O14/O15 cùng ngày. Khóa đơn làm thứ tự từng dòng xác định; `ROWS` cho tổng lũy kế đi theo từng dòng. Không có tie-breaker hoặc dùng frame peer-based, hai đơn cùng ngày có thể nhận chung tổng cuối ngày.

Khi đọc một con số, hãy nói thành câu mỗi dòng đang đại diện cho đơn, dòng sản phẩm, khách hay nhóm thời gian. Sau đó mới chọn nơi lọc (`WHERE` hay `HAVING`), aggregate cần dùng và `grain` cần giữ. Với window function, thêm partition, thứ tự và frame như một phần của định nghĩa kết quả. Tối ưu chỉ nên bắt đầu sau khi phép tính đã đúng về mặt ý nghĩa.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, Designing Data-Intensive Applications, ấn bản 2: chương 3, “Normalization, Denormalization, and Joins”, PDF trang 96–98 (ID, `JOIN`, chi phí đọc/ghi); chương 11, “Joins and Grouping”, PDF trang 495–497 (`JOIN` và aggregate minh họa trong bối cảnh xử lý batch phân tán). Bài giữ ý nghĩa database của `JOIN`/aggregation, không dạy MapReduce, reducer hay vận hành batch framework.
- [PostgreSQL 18: SELECT, `GROUP BY` và `HAVING`](https://www.postgresql.org/docs/18/sql-select.html), [aggregate functions](https://www.postgresql.org/docs/18/functions-aggregate.html), [window functions](https://www.postgresql.org/docs/18/tutorial-window.html), [`CTE` và quy tắc materialization](https://www.postgresql.org/docs/18/queries-with.html).
- [MySQL 8.4: aggregate functions](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html), [window functions](https://dev.mysql.com/doc/refman/8.4/en/window-functions.html), [window frame specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html), [`CTE`](https://dev.mysql.com/doc/refman/8.4/en/with.html), [merge/materialization của `CTE` và derived table](https://dev.mysql.com/doc/refman/8.4/en/derived-table-optimization.html).
