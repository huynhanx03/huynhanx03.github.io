---
title: "SQL biến các bảng thành kết quả như thế nào?"
category: "Database"
tags: ["database", "sql", "query-semantics", "relational-algebra"]
description: "Theo dõi từng dòng qua WHERE, SELECT, DISTINCT và ORDER BY để hiểu SQL giữ dòng trùng, xử lý NULL và không tự hứa thứ tự kết quả."
updated: 2026-10-27
translationKey: "database/sql-query-semantics-and-relational-operations"
---

Một bảng có thể chứa hàng triệu đơn, nhưng mỗi lần đọc ta thường chỉ cần một phần: đơn đã thanh toán, của một khách cụ thể, hoặc có tổng tiền trong một khoảng. SQL cho phép mô tả kết quả cần nhận mà không phải viết vòng lặp đi qua từng dòng. Để đọc một query chính xác, ta cần hiểu dữ liệu thay đổi qua từng phép lọc, chọn cột, loại dòng trùng và sắp xếp.

## SQL mô tả kết quả cần lấy

Hãy dùng một cửa hàng có bảng `orders`. Mỗi dòng là một đơn hàng và `order_id` phân biệt các đơn:

| order_id | customer_id | status | total_amount |
| ---: | --- | --- | ---: |
| 101 | C17 | paid | 50.00 |
| 102 | C17 | paid | 50.00 |
| 103 | C31 | pending | 20.00 |
| 104 | C17 | paid | 80.00 |
| 105 | C42 | paid | `NULL` |
| 106 | C42 | paid | 80.00 |
| 107 | C42 | `NULL` | 80.00 |

Trong ví dụ này, `total_amount` là kiểu số thập phân chính xác; `NULL` có nghĩa là chưa có giá trị tổng tiền hoặc trạng thái để biết. Nó không có nghĩa là 0, chuỗi rỗng hay “không có đơn”. Những khác biệt này sẽ quyết định query giữ lại dòng nào. Các bảng output trong bài là kết quả dự kiến tính theo quy tắc SQL, chưa phải kết quả từ lệnh đã chạy. Nếu query thiếu `ORDER BY`, thứ tự hiển thị trong bảng chỉ giúp theo dõi dữ liệu, không phải thứ tự DBMS hứa trả về.

Nếu muốn xem mã khách và trạng thái của mọi đơn đã thanh toán, ta viết:

```sql
SELECT customer_id, status
FROM orders
WHERE status = 'paid';
```

Câu lệnh nói **cần những gì**: lấy dòng từ `orders`, chỉ giữ dòng thỏa điều kiện, rồi trả hai cột được nêu. Nó không mô tả vòng lặp, cách đọc file hay index nào phải dùng. Đây là tính **khai báo** (*declarative*) của SQL: người viết nêu kết quả mong muốn; DBMS quyết định cách thực hiện.

DDIA bàn về ý này trong phần query language của chương xử lý batch: các query cấp cao có thể được engine chuyển thành cây cú pháp và các phép toán vật lý, rồi tối ưu trước khi thực thi. Ví dụ trong sách nằm trong bối cảnh batch phân tán; ở đây ta chỉ dùng nguyên lý chung về ngôn ngữ truy vấn và optimizer, không học framework batch. Khi query có JOIN, optimizer còn có thể đổi thứ tự nối nếu cách đó giữ nguyên kết quả và giảm lượng dữ liệu trung gian; cách JOIN và thuật toán thực thi sẽ được học ở bài sau.

## `WHERE` chọn dòng, `SELECT` chọn cột

Ta trước hết lọc các đơn đã thanh toán có tổng ít nhất 50:

```sql
SELECT order_id, customer_id, status, total_amount
FROM orders
WHERE status = 'paid'
  AND total_amount >= 50.00;
```

`WHERE` kiểm tra điều kiện trên từng dòng. Có thể gọi phép này là **selection**: giữ một số dòng từ đầu vào. Điều kiện `AND` yêu cầu cả hai vế đúng.

| order_id | `status = 'paid'` | `total_amount >= 50.00` | Kết quả `AND` | Giữ bởi `WHERE`? |
| ---: | --- | --- | --- | --- |
| 101 | TRUE | TRUE | TRUE | Có |
| 102 | TRUE | TRUE | TRUE | Có |
| 103 | FALSE | FALSE | FALSE | Không |
| 104 | TRUE | TRUE | TRUE | Có |
| 105 | TRUE | UNKNOWN | UNKNOWN | Không |
| 106 | TRUE | TRUE | TRUE | Có |
| 107 | UNKNOWN | TRUE | UNKNOWN | Không |

Hai dòng 105 và 107 cho thấy `NULL` làm phép so sánh có kết quả **UNKNOWN**. `NULL` không thể so sánh như một giá trị thông thường: `total_amount >= 50.00` không thể kết luận đúng hay sai nếu `total_amount` chưa biết. Trong `WHERE`, chỉ điều kiện cho kết quả TRUE mới được giữ; FALSE và UNKNOWN đều bị loại. Nếu muốn tìm tổng tiền chưa có, dùng `total_amount IS NULL`, không dùng `total_amount = NULL`.

Sau bước lọc, các mã đơn còn lại là 101, 102, 104 và 106. Bây giờ đổi danh sách cột:

```sql
SELECT customer_id, status
FROM orders
WHERE status = 'paid'
  AND total_amount >= 50.00;
```

`SELECT customer_id, status` lấy hai cột từ từng dòng đã qua lọc. Phép chọn cột này thường gọi là **projection**. Nó không gộp những đơn trông giống nhau:

| customer_id | status |
| --- | --- |
| C17 | paid |
| C17 | paid |
| C17 | paid |
| C42 | paid |

Bốn dòng đầu vào sau lọc vẫn tạo bốn dòng kết quả. Thông tin `order_id` đã bị bỏ khỏi kết quả, nên ba đơn khác nhau của C17 giờ nhìn giống hệt nhau. Mất một cột có thể làm mất khả năng phân biệt các dòng, nhưng bản thân thao tác chọn cột không có nghĩa là yêu cầu xóa dòng trùng.

## SQL giữ dòng trùng cho đến khi yêu cầu `DISTINCT`

Mô hình quan hệ trong toán học thường diễn đạt quan hệ như một tập: cùng một bộ giá trị chỉ xuất hiện một lần. Bảng SQL trong thực tế thường cho phép hai dòng có cùng giá trị ở các cột đang nhìn. Vì vậy, kết quả `SELECT` mặc định giữ số lần xuất hiện của dòng — có thể hình dung như một **bag** hay *multiset*, tức một tập hợp có số lần lặp.

Nếu ta chỉ cần từng cặp khách–trạng thái một lần, hãy viết rõ:

```sql
SELECT DISTINCT customer_id, status
FROM orders
WHERE status = 'paid';
```

Với bộ dữ liệu trên, `WHERE` giữ các đơn 101, 102, 104, 105 và 106. Sau khi lấy hai cột, ba dòng `(C17, paid)` và hai dòng `(C42, paid)` mới được `DISTINCT` gộp thành:

| customer_id | status |
| --- | --- |
| C17 | paid |
| C42 | paid |

`DISTINCT` xét **toàn bộ tổ hợp cột được chọn**. Hai dòng chỉ được coi là trùng khi cả `customer_id` lẫn `status` đều trùng theo quy tắc so sánh của kiểu dữ liệu và collation tương ứng. Nếu giữ thêm `order_id` trong danh sách `SELECT`, các đơn khác mã vẫn là các dòng khác nhau.

Đừng thêm `DISTINCT` như một cách chữa mọi kết quả lặp. Nó có thể che việc JOIN làm nhân dòng, làm mất những lần xuất hiện có ý nghĩa, và khiến DBMS phải thực hiện thêm công việc loại trùng. Trước hết hãy xác định liệu ứng dụng cần mỗi sự kiện/dòng hay chỉ cần mỗi giá trị khác nhau.

## Thứ tự viết không phải thứ tự chạy

Ta viết `SELECT` trước, `FROM` sau, rồi `WHERE`. Cách viết này giúp query dễ đọc, nhưng không phải lịch thực thi bắt buộc của DBMS. Với query một bảng, không nhóm và không JOIN, có thể **suy luận ngữ nghĩa** theo mô hình đơn giản:

1. Lấy đầu vào từ `FROM`.
2. Giữ các dòng thỏa `WHERE`.
3. Tính các cột/biểu thức ở danh sách `SELECT`.
4. Nếu có, loại dòng trùng bằng `DISTINCT`.
5. Nếu có, áp dụng thứ tự bằng `ORDER BY`.

Đây là thứ tự khái niệm để ta tự tính kết quả, không khẳng định engine phải đọc và xử lý dữ liệu đúng từng bước như vậy. Optimizer có thể dùng index, đẩy một phép lọc xuống gần nơi đọc dữ liệu, hoặc đổi thứ tự các phép toán khi vẫn giữ được ngữ nghĩa. DDIA mô tả chuyển đổi query thành cây cú pháp và phép toán vật lý; tài liệu PostgreSQL cũng tách thứ tự xử lý khái niệm khỏi việc query không có `ORDER BY`.

Vì thế, đổi chỗ hai điều kiện thuần trong `AND` thường không đổi tập kết quả:

```sql
WHERE status = 'paid'
  AND total_amount >= 50.00
```

và

```sql
WHERE total_amount >= 50.00
  AND status = 'paid'
```

Cả hai đều chọn các mã 101, 102, 104, 106. Nhưng thứ tự chữ không buộc DBMS đánh giá vế trái trước vế phải. Với PostgreSQL, tài liệu nêu rõ biểu thức trong `WHERE` có thể được sắp xếp lại khi lập kế hoạch; đừng dùng một điều kiện đứng trước để “bảo vệ” phép chia có thể chia cho 0 hoặc hàm có tác dụng phụ. Query cần thể hiện điều kiện đúng một cách an toàn, thay vì dựa vào short-circuit như trong một số ngôn ngữ lập trình.

## `ORDER BY` mới tạo cam kết về thứ tự

Một bảng có thể được lưu theo thứ tự khác với `order_id`; index, cách quét và kế hoạch thực thi cũng có thể thay đổi. Do đó, nếu query không yêu cầu sắp xếp, thứ tự dòng trả về là **không được đảm bảo**. Việc hôm nay thấy 101 trước 102 không hứa lần sau vẫn như vậy.

```sql
SELECT order_id, customer_id, status
FROM orders
WHERE status = 'paid'
ORDER BY customer_id, order_id;
```

Kết quả theo thứ tự tăng dần của `customer_id`, rồi tăng dần của `order_id` là:

| order_id | customer_id | status |
| ---: | --- | --- |
| 101 | C17 | paid |
| 102 | C17 | paid |
| 104 | C17 | paid |
| 105 | C42 | paid |
| 106 | C42 | paid |

`ORDER BY customer_id` một mình chỉ quy định các nhóm C17 đứng trước C42; nó không quy định thứ tự của các đơn cùng khách. Thêm một khóa phân biệt như `order_id` để xác định thứ tự trong từng nhóm. `ASC` là tăng dần và là mặc định; `DESC` là giảm dần.

Thứ tự cũng phụ thuộc kiểu dữ liệu và quy tắc so sánh. Chuỗi có thể được sắp theo collation/ngôn ngữ thay vì mã byte đơn giản. Vị trí mặc định của `NULL` còn khác giữa hệ: PostgreSQL mặc định đặt NULL cuối trong `ASC`, còn MySQL đặt NULL trước trong `ASC`. Nếu query có NULL ở cột sắp xếp, hãy chọn vị trí một cách tường minh theo cú pháp engine hỗ trợ thay vì dựa vào mặc định.

## Biểu thức và kiểu dữ liệu đi cùng kết quả

Danh sách `SELECT` có thể lấy cột hoặc tính biểu thức từ các cột của mỗi dòng:

```sql
SELECT order_id,
       total_amount * 1.08 AS amount_with_tax
FROM orders
WHERE total_amount IS NOT NULL;
```

`AS amount_with_tax` đặt tên dễ đọc cho cột kết quả. `*` ở đây là phép nhân số, không phải ký hiệu lấy mọi cột. Kiểu của kết quả phụ thuộc vào kiểu của toán hạng và quy tắc của DBMS; chuyển kiểu ngầm có thể khác giữa hệ quản trị. Chẳng hạn MySQL có thể tự đổi một chuỗi thành số trong phép so sánh, nên dùng sai kiểu literal có thể cho kết quả khó đoán và làm index trên cột chuỗi không được dùng như mong muốn. Với dữ liệu tiền, chọn kiểu số chính xác và scale phù hợp trong schema; khi cần ép kiểu, dùng `CAST` tường minh và kiểm tra quy tắc của engine. Collation lại quyết định cách so sánh/sắp xếp chuỗi, còn kiểu ngày giờ có các quy tắc riêng. Query không xóa đi những quyết định thiết kế kiểu đó.

Ví dụ trên chỉ minh họa phép tính, chưa áp dụng quy tắc làm tròn thuế của một quốc gia hay một cửa hàng. Nếu làm tròn ở từng dòng hay sau khi cộng có thể cho tổng khác nhau; quy tắc nghiệp vụ phải được nêu riêng trước khi triển khai.

## Tự kiểm tra: đổi điều kiện, kết quả thay đổi thế nào?

1. **Đảo thứ tự hai điều kiện `AND` ở query đầu. Mã đơn nào được chọn?** 101, 102, 104 và 106. Hai điều kiện vẫn phải cùng đúng; việc đổi vị trí trong văn bản không yêu cầu DBMS chạy chúng theo thứ tự đó.
2. **Bỏ điều kiện `total_amount >= 50.00` rồi chỉ chọn `customer_id, status`. Điều gì thay đổi?** `WHERE status = 'paid'` còn giữ các đơn 101, 102, 104, 105 và 106. Đơn 105 được giữ dù `total_amount` là NULL, vì cột đó không còn được kiểm tra. Bảng kết quả có năm dòng, trong đó các cặp C17 lặp ba lần và C42 lặp hai lần.
3. **Chỉ dùng `ORDER BY customer_id`. Kết quả đã xác định hoàn toàn chưa?** Chưa. Ta biết C17 đứng trước C42 theo dữ liệu minh họa, nhưng thứ tự giữa các dòng C17 (hoặc giữa các dòng C42) chưa được yêu cầu. Thêm `order_id` làm khóa sắp xếp tiếp theo.
4. **Muốn tìm đơn chưa có trạng thái, có thể viết `status = NULL` không?** Không. Biểu thức đó không trả TRUE; dùng `status IS NULL`.

Điểm cốt lõi là mỗi mệnh đề trả lời một câu hỏi khác nhau: `WHERE` chọn dòng nào, danh sách `SELECT` trả cột/biểu thức nào, `DISTINCT` có gộp giá trị lặp không, và `ORDER BY` hứa thứ tự nào. Khi tính tay theo đúng bốn câu hỏi ấy, ta không nhầm thứ tự hiển thị với dữ liệu, hoặc số dòng nhìn thấy với số sự kiện ban đầu.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 11, “Query Languages”, PDF trang 497–498. Phần sách này nói trong bối cảnh batch xử lý phân tán; bài chỉ giữ nguyên lý ngôn ngữ truy vấn cấp cao và chuyển đổi query thành phép toán để tối ưu.
- [PostgreSQL 18: `SELECT`](https://www.postgresql.org/docs/18/sql-select.html), [sắp xếp dòng](https://www.postgresql.org/docs/18/queries-order.html), [biểu thức và quy tắc đánh giá](https://www.postgresql.org/docs/18/sql-expressions.html#SYNTAX-EXPRESS-EVAL-RULES), [so sánh và `NULL`](https://www.postgresql.org/docs/18/functions-comparison.html), [chuyển kiểu](https://www.postgresql.org/docs/18/typeconv.html).
- [MySQL 8.4: câu lệnh `SELECT`](https://dev.mysql.com/doc/refman/8.4/en/select.html), [làm việc với `NULL`](https://dev.mysql.com/doc/refman/8.4/en/working-with-null.html), [chuyển kiểu trong biểu thức](https://dev.mysql.com/doc/refman/8.4/en/type-conversion.html).
