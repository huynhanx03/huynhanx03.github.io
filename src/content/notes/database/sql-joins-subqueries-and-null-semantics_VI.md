---
title: "JOIN, subquery và những dòng dữ liệu bị nhân lên"
category: "Database"
tags: ["database", "sql", "joins", "subqueries", "null-semantics"]
description: "Theo dấu các cặp dòng khi JOIN, phân biệt ON với WHERE trong LEFT JOIN và tránh bẫy NOT IN khi dữ liệu có NULL."
updated: 2026-10-27
translationKey: "database/sql-joins-subqueries-and-null-semantics"
---

Ở bài trước, ta lọc và chọn cột từ một bảng. Nhưng thông tin của một ứng dụng thường nằm ở nhiều bảng: khách hàng ở `customers`, đơn ở `orders`, còn từng sản phẩm trong đơn ở `order_items`. Muốn đọc đầy đủ một giao dịch, ta phải nối các dòng liên quan. Điều quan trọng là JOIN không chỉ “thêm cột”: mỗi cặp dòng khớp có thể tạo ra một dòng kết quả mới, nên số dòng có thể tăng lên.

## JOIN ghép từng cặp dòng thỏa điều kiện

Ta tiếp tục dùng cửa hàng. Khóa chính của khách là `customer_id`; `orders.customer_id` tham chiếu tới khách. Một khách có thể chưa có đơn hoặc có nhiều đơn.

| customer_id | name |
| --- | --- |
| C1 | An |
| C2 | Bình |
| C3 | Chi |
| C4 | Dũng |

| order_id | customer_id | status | total |
| --- | --- | --- | ---: |
| O10 | C1 | paid | 120 |
| O11 | C1 | canceled | 40 |
| O12 | C2 | paid | 75 |
| O13 | C4 | pending | 30 |

Muốn xem mỗi khách cùng các đơn của họ, ta có thể viết:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
INNER JOIN orders AS o
  ON o.customer_id = c.customer_id;
```

Với `INNER JOIN`, DBMS xét các cặp dòng trái–phải. Cặp `(c, o)` được đưa vào kết quả nếu biểu thức trong `ON` là TRUE. Hai bảng mẫu cho kết quả:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C1 | An | O11 | canceled |
| C2 | Bình | O12 | paid |
| C4 | Dũng | O13 | pending |

C3 không xuất hiện vì không có dòng đơn nào khớp. C1 xuất hiện hai lần vì có hai đơn. Đây không phải lỗi trùng: mỗi kết quả đang đại diện cho một cặp khách–đơn khác nhau. JOIN giữ số lần xuất hiện của các cặp, giống cách một `SELECT` thông thường giữ dòng trùng.

Có thể dự đoán số dòng từ số kết quả khớp. Nếu một khách khớp `m` đơn, `INNER JOIN` tạo `m` dòng cho khách ấy. Nếu `m = 0`, khách không tạo dòng nào. Nếu một đơn lại khớp nhiều dòng chi tiết, phép nối tiếp theo tạo một dòng cho mỗi cặp đơn–chi tiết.

## `LEFT JOIN` giữ lại mọi dòng ở phía trái

Giờ ta muốn xem cả khách chưa từng đặt đơn. Đổi sang `LEFT JOIN`:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id;
```

Với mỗi khách có đơn, kết quả vẫn có một dòng cho từng đơn. Với khách không khớp dòng nào ở `orders`, DBMS tạo một dòng kết quả và điền `NULL` vào các cột phía phải:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C1 | An | O11 | canceled |
| C2 | Bình | O12 | paid |
| C3 | Chi | `NULL` | `NULL` |
| C4 | Dũng | O13 | pending |

Vì vậy, nếu một dòng trái khớp `m` dòng phải, `LEFT JOIN` tạo `m` dòng; nếu không khớp, nó vẫn tạo một dòng với phía phải là `NULL`. Tổng số dòng là tổng `max(m, 1)` trên từng dòng trái. Bảo đảm này chỉ nói về phía trái: `LEFT JOIN` không hứa mỗi khách chỉ xuất hiện một lần.

Tiếp theo, bảng `order_items` lưu từng sản phẩm trong mỗi đơn:

| order_id | line_no | product | quantity |
| --- | ---: | --- | ---: |
| O10 | 1 | Notebook | 1 |
| O10 | 2 | Pen | 2 |
| O11 | 1 | Pen | 1 |
| O12 | 1 | Notebook | 1 |
| O12 | 2 | Mug | 1 |

```sql
SELECT o.order_id, o.status, i.line_no, i.product, i.quantity
FROM orders AS o
LEFT JOIN order_items AS i
  ON i.order_id = o.order_id;
```

O10 có hai dòng chi tiết nên xuất hiện hai lần; O11 và O12 lần lượt xuất hiện một và hai lần. O13 không có sản phẩm chi tiết nên vẫn xuất hiện một lần với các cột `i.*` là `NULL`. Kết quả có **6 dòng**. Nếu dùng `INNER JOIN`, O13 sẽ bị loại và còn **5 dòng**.

Đây là lý do một JOIN có thể làm tổng hợp ở bước sau bị nhân lên. Nếu cộng `orders.total` sau khi nối tới nhiều dòng chi tiết, tổng của O10 sẽ được lặp hai lần. Bài kế tiếp sẽ theo dõi chính bẫy này khi dùng `SUM` và `COUNT`.

## `ON` và `WHERE` trả lời hai câu hỏi khác nhau

`ON` xác định dòng nào được coi là cặp khớp. `WHERE` lọc bảng trung gian sau khi phép JOIN đã tạo xong, gồm cả dòng `NULL` bổ sung của outer join. Với `INNER JOIN`, điều kiện kết hợp thường có thể viết trong `ON` hoặc `WHERE` mà không đổi tập cặp khớp. Với `LEFT JOIN`, chuyển điều kiện giữa hai nơi có thể làm mất dòng trái.

Ta muốn giữ mọi khách, nhưng chỉ gắn đơn đã thanh toán nếu có:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
 AND o.status = 'paid';
```

Ở đây, “trạng thái là paid” là một phần của định nghĩa **đơn khớp**. Kết quả có bốn dòng:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C2 | Bình | O12 | paid |
| C3 | Chi | `NULL` | `NULL` |
| C4 | Dũng | `NULL` | `NULL` |

C4 có đơn O13, nhưng đơn đó không thỏa điều kiện match `status = 'paid'`. Vì vậy, với query này C4 được xem như không có **đơn đã thanh toán** và được giữ bằng một dòng bổ sung có phía phải là `NULL`.

Nếu viết điều kiện ở `WHERE`:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.status = 'paid';
```

kết quả chỉ còn C1/O10 và C2/O12. Trên dòng bổ sung của C3, điều kiện `o.status = 'paid'` so sánh một giá trị NULL với chuỗi `paid`, nên cho UNKNOWN và bị `WHERE` loại. C4 cũng bị loại vì đơn O13 là `pending`. Bề ngoài câu query vẫn có `LEFT JOIN`, nhưng điều kiện `WHERE` đã bỏ các dòng không có đơn paid, khiến kết quả giống một inner join đối với điều kiện này.

Nếu mục tiêu là “chỉ lấy khách không có đơn”, có thể kiểm tra một cột khóa ở phía phải vốn không thể NULL khi có dòng thật:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
```

Cột `o.order_id` là khóa của một đơn; `NULL` ở đây đánh dấu dòng bổ sung do không có đơn khớp. Không nên kiểm tra một cột nghiệp vụ nullable như `o.status IS NULL`: một đơn thật có trạng thái chưa biết cũng làm điều kiện đó đúng, dù đơn vẫn tồn tại.

## `EXISTS` hỏi có dòng khớp hay không

JOIN tạo kết quả cho từng cặp. Đôi khi ta không cần thông tin từ đơn; chỉ muốn mỗi khách xuất hiện một lần nếu họ từng có đơn đã thanh toán. Khi đó, `EXISTS` diễn đạt đúng câu hỏi:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE EXISTS (
  SELECT 1
  FROM orders AS o
  WHERE o.customer_id = c.customer_id
    AND o.status = 'paid'
);
```

Query con bên trong ngoặc tham chiếu `c.customer_id` từ query bên ngoài. Đây là **correlated subquery**: điều kiện của query con phụ thuộc vào dòng khách đang xét. Mô hình suy luận dễ theo là hỏi lần lượt “có đơn paid nào của khách này không?”. `EXISTS` không nhân một dòng khách lên theo số đơn khớp; vì `customer_id` là khóa chính, mỗi khách trong bảng này chỉ có một dòng đầu vào. Đây là ngữ nghĩa kết quả, không phải lời khẳng định DBMS phải chạy lại toàn bộ query con cho từng khách; optimizer có thể chuyển nó thành một kế hoạch khác.

`EXISTS` chỉ quan tâm query con trả về ít nhất một dòng hay không; giá trị trong danh sách `SELECT` con không quan trọng trong ví dụ này, nên `SELECT 1` là quy ước dễ đọc. Ngược lại, thay bằng `INNER JOIN` rồi chọn tên khách sẽ có thể tạo nhiều dòng tên An nếu An có nhiều đơn paid. Có thể dùng `DISTINCT` để gộp lại, nhưng nếu chỉ cần kiểm tra tồn tại thì `EXISTS` nói đúng ý định hơn.

Để tìm khách chưa có đơn nào, đổi câu hỏi thành phủ định:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE NOT EXISTS (
  SELECT 1
  FROM orders AS o
  WHERE o.customer_id = c.customer_id
);
```

Với dữ liệu hiện tại, chỉ C3 được trả về. `NOT EXISTS` đúng khi query con không tìm thấy dòng nào thỏa điều kiện.

## `NULL` là chưa biết, không phải một giá trị để so sánh

Trong SQL, `NULL` thường biểu thị dữ liệu chưa biết hoặc không có. Nó không bằng 0, chuỗi rỗng hay một giá trị `NULL` khác. Với phép so sánh thông thường, nếu một vế là `NULL`, kết quả là UNKNOWN: ta không đủ thông tin để kết luận đúng hay sai. Vì thế `NULL = NULL` cũng không phải TRUE.

| Biểu thức | Kết quả |
| --- | --- |
| `5 = NULL` | UNKNOWN |
| `NULL = NULL` | UNKNOWN |
| `NULL IS NULL` | TRUE |
| `NULL IS NOT NULL` | FALSE |

Muốn hỏi một cột có đang NULL hay không, dùng `IS NULL` hoặc `IS NOT NULL`; đừng viết `column = NULL`. Hai predicate này trả TRUE hoặc FALSE. Trong khi đó, `WHERE` chỉ giữ dòng có điều kiện là TRUE: cả FALSE và UNKNOWN đều bị loại. Tương tự, một cặp dòng chỉ khớp JOIN khi biểu thức `ON` là TRUE; điều kiện bằng trên hai khóa đều NULL không ghép chúng với nhau.

NULL được thêm bởi `LEFT JOIN` để đánh dấu “không có dòng phải khớp” có cùng giá trị quan sát được như NULL được lưu thật trong cột. SQL không gắn cho nó nhãn riêng. Vì vậy, khi tìm dòng không khớp, hãy kiểm tra một cột phía phải vốn `NOT NULL` nếu dòng thật tồn tại, thường là khóa chính; đừng dựa vào một cột nullable như `status`.

## `IN`, `NOT IN` và giá trị `NULL`

`IN` kiểm tra một giá trị có bằng một giá trị trong danh sách/query con hay không. `NOT IN` phủ định kết quả đó, nhưng `NULL` khiến phép so sánh có thể thành UNKNOWN chứ không phải FALSE.

Giả sử danh sách khách bị chặn được tạo từ một bảng có các giá trị:

| blocked_customer_id |
| --- |
| C2 |
| `NULL` |

Ta muốn chọn các khách không bị chặn:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE c.customer_id NOT IN (
  SELECT b.blocked_customer_id
  FROM blocked_customers AS b
);
```

C2 có giá trị khớp nên `NOT IN` là FALSE. Với C1, C3 và C4, không có giá trị khớp C2; nhưng phép so sánh với dòng `NULL` là UNKNOWN. Theo logic ba giá trị, “không bằng C2” AND “không biết có bằng NULL không” cho UNKNOWN. `WHERE` chỉ giữ TRUE, nên query trả về **không dòng nào** — thường không phải kết quả ta mong muốn.

| Khách đang xét | Có khớp C2? | So sánh với NULL | `NOT IN` cuối cùng | Giữ bởi `WHERE`? |
| --- | --- | --- | --- | --- |
| C2 | Có | — | FALSE | Không |
| C1 | Không | UNKNOWN | UNKNOWN | Không |
| C3 | Không | UNKNOWN | UNKNOWN | Không |
| C4 | Không | UNKNOWN | UNKNOWN | Không |

Đây cũng là lý do không thể coi UNKNOWN như FALSE trong mọi phép toán. Ví dụ `NOT UNKNOWN` vẫn là UNKNOWN; `TRUE AND UNKNOWN` là UNKNOWN, còn `FALSE AND UNKNOWN` là FALSE. Trong `WHERE`, cả FALSE lẫn UNKNOWN đều không qua được điều kiện, nhưng chúng vẫn khác nhau khi kết hợp hoặc phủ định.

Nếu ý định là loại các khách có bản ghi trùng khóa trong danh sách chặn, dùng `NOT EXISTS` để hỏi từng giá trị cụ thể:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE NOT EXISTS (
  SELECT 1
  FROM blocked_customers AS b
  WHERE b.blocked_customer_id = c.customer_id
);
```

Câu này trả C1, C3 và C4. Với C1, so sánh với dòng NULL không TRUE nên query con không tìm thấy hàng khớp; do đó `NOT EXISTS` là TRUE. C2 có một hàng khớp nên bị loại. Ví dụ giả định `customers.customer_id` là khóa không NULL. Nếu khóa phía ngoài cũng có thể NULL, hãy quyết định rõ quy tắc nghiệp vụ cho giá trị đó thay vì dựa vào tình cờ của `IN`.

## Tự kiểm tra: theo dấu số dòng

1. **`customers INNER JOIN orders` tạo bao nhiêu dòng?** Bốn: O10, O11, O12 và O13. C1 có hai đơn nên xuất hiện hai lần; C3 không có đơn nên biến mất.
2. **`orders LEFT JOIN order_items` tạo bao nhiêu dòng?** Sáu. O10 có hai item, O11 có một, O12 có hai; O13 không có item nhưng vẫn tạo một dòng phía phải là NULL. Nếu đổi sang `INNER JOIN`, còn năm.
3. **Muốn giữ mọi khách và gắn đơn paid nếu có, đặt `o.status = 'paid'` ở đâu?** Trong `ON`. Đặt ở `WHERE` sẽ loại C3 vì dòng phải được bổ sung có status NULL, và loại C4 vì đơn của họ không phải paid.
4. **Vì sao `NOT IN` với danh sách `{C2, NULL}` không trả C1/C3/C4?** Không có giá trị nào khớp, nhưng mỗi giá trị có thể bằng NULL vẫn UNKNOWN; `NOT IN` vì thế UNKNOWN và `WHERE` loại. Dùng `NOT EXISTS` cho kiểm tra loại trừ này, với chính sách NULL ở khóa ngoài được nêu rõ.

Khi đọc query có nhiều bảng, hãy đếm cặp trước khi nhìn vào tên cột: mỗi dòng trái có bao nhiêu dòng phải thỏa `ON`? Join là inner hay outer? `WHERE` lọc trước hay sau khi bổ sung dòng NULL? Query cần các cặp hay chỉ cần biết một cặp có tồn tại? Trả lời lần lượt sẽ giúp ta dự đoán cardinality, giữ đúng những dòng không có quan hệ và tránh bẫy NULL trong phép loại trừ.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 3, “Normalization, Denormalization, and Joins”, PDF trang 96–98: lý do dùng ID trong dữ liệu chuẩn hóa, cách JOIN nối lại dữ liệu có quan hệ, chi phí đọc/ghi và ví dụ query.
- [PostgreSQL 18: table expressions và JOIN](https://www.postgresql.org/docs/18/queries-table-expressions.html), [subquery expressions (`EXISTS`, `IN`, `NOT IN`)](https://www.postgresql.org/docs/18/functions-subquery.html), [comparison predicates và `NULL`](https://www.postgresql.org/docs/18/functions-comparison.html).
- [MySQL 8.4: JOIN clause](https://dev.mysql.com/doc/refman/8.4/en/join.html), [subqueries](https://dev.mysql.com/doc/refman/8.4/en/subqueries.html), [working with `NULL`](https://dev.mysql.com/doc/refman/8.4/en/working-with-null.html).
