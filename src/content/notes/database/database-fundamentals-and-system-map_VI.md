---
title: "Database làm gì trong một ứng dụng?"
category: "Database"
tags: ["database", "dbms", "architecture", "fundamentals"]
description: "Theo một lần đọc và ghi đơn hàng để phân biệt dữ liệu, DBMS, storage engine, client/server và dữ liệu gốc với dữ liệu dẫn xuất."
updated: 2026-11-05
translationKey: "database/database-fundamentals-and-system-map"
---

Một cửa hàng cần lưu đơn hàng. Ban đầu, ứng dụng có thể ghi từng đơn vào một file. Khi chỉ có một tiến trình và ít dữ liệu, cách đó trông có vẻ đủ. Nhưng rồi hai request cùng sửa tồn kho, một tiến trình dừng giữa lúc ghi, hoặc ứng dụng cần tìm tất cả đơn của một khách hàng. Lúc này vấn đề không còn là “ghi vài byte vào đĩa”: ta phải biết dữ liệu nào hợp lệ, các thao tác đồng thời tương tác ra sao, và sau sự cố có thể tin vào trạng thái nào.

Database xuất hiện để cung cấp một giao diện có ý nghĩa hơn file thô. Ứng dụng mô tả điều mình muốn đọc hoặc thay đổi; hệ quản trị cơ sở dữ liệu (database management system, **DBMS**) chịu trách nhiệm tổ chức dữ liệu, thực hiện yêu cầu và áp dụng những quy tắc mà hệ thống đã cấu hình. Để hiểu database, ta sẽ lần theo một yêu cầu đặt hàng từ ứng dụng đến nơi dữ liệu được lưu.

## Dữ liệu logic và dữ liệu vật lý là hai cách nhìn

Trong ứng dụng, ta nói về một đơn có mã `8042`, thuộc khách `17`, tổng tiền `680000`. Đó là cách nhìn **logic**: dữ liệu có tên, kiểu và ý nghĩa nghiệp vụ. Ổ lưu trữ thì chỉ nhận các byte được đọc hoặc ghi theo những vùng nhất định. Cách DBMS mã hóa dòng, đặt nó vào page, tổ chức index và chọn file là cách nhìn **vật lý**.

Ứng dụng thường làm việc với tên bảng, cột, khóa hoặc một API truy vấn; nó không cần tự tính byte nào trong file đang chứa đơn `8042`. DBMS giữ mối liên hệ giữa biểu diễn logic mà ứng dụng yêu cầu và cấu trúc vật lý dùng để tìm, cập nhật, bảo vệ rồi khôi phục dữ liệu. Vì vậy đổi cách bố trí page hay index không nhất thiết buộc ứng dụng thay đổi cách nó yêu cầu một đơn hàng.

Một số tên gọi dễ bị dùng lẫn:

| Từ | Ta đang nói đến điều gì? |
| --- | --- |
| **Database** | Tập dữ liệu được tổ chức để lưu và truy cập; trong hội thoại, từ này đôi khi cũng chỉ cả hệ thống database. |
| **DBMS** | Phần mềm nhận yêu cầu, quản lý dữ liệu và thực thi các quy tắc như schema, quyền, giao dịch và phục hồi. |
| **Database engine / storage engine** | Bộ phận tổ chức việc đọc, ghi và quản lý dữ liệu trong bộ nhớ hoặc trên lưu trữ. Ranh giới của nó với các bộ phận khác tùy thiết kế DBMS. |
| **Client** | Chương trình gửi yêu cầu tới DBMS, thường là ứng dụng cùng thư viện hoặc driver kết nối. |
| **Server / node** | Tiến trình hoặc nút đang cung cấp dịch vụ database. Một node không nhất thiết đồng nghĩa với một máy vật lý. |

Khi ai đó nói “database chậm”, câu đó chưa chỉ ra nơi cần sửa. Ứng dụng có thể đang chờ kết nối, server có thể đang xử lý quá nhiều request, query planner có thể chọn cách tìm không phù hợp, hoặc storage phải đọc dữ liệu từ đĩa. Ta cần lần theo đường đi của yêu cầu trước khi kết luận.

## Một câu query đi qua những việc nào?

Giả sử bảng `orders` có dữ liệu sau. Ta biết `order_id` là khóa chính, và trong ví dụ này database có một index phù hợp trên khóa ấy.

| order_id | customer_id | total |
| ---: | ---: | ---: |
| 8042 | 17 | 680000 |
| 8043 | 17 | 240000 |

Ứng dụng muốn lấy đơn `8042`:

```sql
SELECT order_id, customer_id, total
FROM orders
WHERE order_id = 8042;
```

Với dữ liệu và giả định trên, kết quả dự kiến là một dòng: `(8042, 17, 680000)`. Đây là kết quả suy ra từ bảng minh họa, chưa phải kết quả của một lệnh đã chạy trên DBMS cụ thể.

Trong một DBMS kiểu client/server, yêu cầu thường đi qua các bước khái niệm sau:

```mermaid
sequenceDiagram
    participant App as Ứng dụng client
    participant Net as Giao tiếp với server
    participant Query as Xử lý và lập kế hoạch query
    participant Exec as Execution engine
    participant Store as Storage engine
    App->>Net: Gửi query và tham số
    Net->>Query: Chuyển request đã nhận
    Query->>Query: Phân tích, kiểm tra và chọn execution plan
    Query->>Exec: Chuyển kế hoạch
    Exec->>Store: Tìm dữ liệu theo access method
    Store-->>Exec: Trả các dòng hoặc page cần thiết
    Exec-->>Net: Tạo kết quả
    Net-->>App: Trả kết quả cho ứng dụng
```

**Giao tiếp** nhận request từ client. **Query processor** phân tích cú pháp và ý nghĩa của câu lệnh, kiểm tra các đối tượng được nhắc tới; lớp kiểm soát quyền cũng cần biết request đang truy cập gì. Sau đó **query optimizer** có thể dùng schema, thống kê và vị trí dữ liệu để chọn một **execution plan**. Cùng một câu SQL có thể được thực hiện theo nhiều cách; plan mô tả các bước DBMS sẽ dùng để tính kết quả.

**Execution engine** thực hiện các bước đó. Khi cần dữ liệu, nó gọi **access method** trong storage engine — chẳng hạn tra index rồi đọc page tương ứng. Storage engine chịu trách nhiệm biến yêu cầu đọc hoặc ghi thành thao tác trên cấu trúc dữ liệu mà DBMS quản lý. Nếu plan cần dữ liệu từ nhiều nơi trong một cluster, engine còn có thể phối hợp thao tác ở các node khác; bài này chỉ cần giữ ý rằng một query có thể đi qua nhiều lớp trước khi kết quả quay lại ứng dụng.

Đây là bản đồ để định vị trách nhiệm, không phải sơ đồ module bắt buộc của mọi sản phẩm. Có DBMS tách các bộ phận thành module khá rõ; có hệ thống ghép chúng chặt với nhau. Tên “storage manager” thường chỉ nhóm trách nhiệm quanh lưu trữ, page/buffer, access method, transaction và recovery; không phải sản phẩm nào cũng có một module mang chính xác tên đó.

## Đường ghi còn phải quan tâm đến giao dịch

Đọc một dòng cho ta thấy đường query. Ghi một đơn lại phải xử lý thêm quy tắc nghiệp vụ và các thao tác đồng thời. Một yêu cầu đơn giản có thể được viết như sau:

```sql
BEGIN;

INSERT INTO orders (order_id, customer_id, total)
VALUES (8044, 17, 125000);

COMMIT;
```

DBMS phải kiểm tra câu lệnh và các ràng buộc đang áp dụng, xác định transaction nào sở hữu thao tác, phối hợp với các transaction khác theo cơ chế concurrency control, rồi cập nhật trạng thái lưu trữ. Nhiều engine dùng log hoặc journal để phục hồi sau crash. Khi nào một `COMMIT` được xác nhận là bền phụ thuộc vào engine và cấu hình durability; không nên suy ra rằng mọi page dữ liệu đã được ghi thẳng xuống đĩa ngay trước khi client nhận phản hồi. Các bài về transaction và recovery sẽ đi sâu vào thứ tự này.

Ta có thể thấy vì sao cần phối hợp nếu hai khách hàng cùng mua món cuối cùng. Ban đầu tồn kho bằng 1. Nếu hai request cùng đọc số 1, mỗi request tự tính “còn một món” rồi ghi lại số 0, hệ thống có thể tạo hai đơn dù chỉ có một món. Đây là một lịch thao tác nguy hiểm nếu ứng dụng chỉ làm một chuỗi đọc rồi ghi mà không bảo vệ bất biến. DBMS cung cấp transaction, cơ chế kiểm soát đồng thời và ràng buộc để ứng dụng diễn đạt quy tắc an toàn hơn; bản thân việc “dùng database” không tự định nghĩa rằng chỉ được bán một món. Ta vẫn phải chọn đúng thao tác và bảo đảm cho quy tắc nghiệp vụ.

Tương tự, nếu tiến trình dừng sau khi ghi một phần đơn nhưng trước khi hoàn tất phần còn lại, ứng dụng cần biết transaction đã commit, bị hủy hay kết quả chưa xác định. Log/journal và recovery manager giúp DBMS khôi phục theo giao thức của engine. Không phải mọi cấu hình có cùng cam kết durability, và nếu phản hồi commit bị mất thì client có thể chưa biết server đã hoàn tất hay chưa. Ta sẽ phân tích các ranh giới đó trong bài transaction và phục hồi.

Điểm quan trọng là **query execution** và **transaction management** có liên quan nhưng không phải cùng một việc. Query plan giải thích cách tính kết quả; transaction manager và cơ chế concurrency/recovery quyết định cách các thay đổi tương tác, được xác nhận và có thể được phục hồi trong phạm vi bảo đảm của DBMS.

## Client/server và embedded mô tả ranh giới chạy

Trong mô hình **client/server**, ứng dụng là client, DBMS chạy như một tiến trình server riêng. Hai tiến trình trao đổi request và kết quả qua giao thức cục bộ hoặc mạng. Chúng có thể ở cùng một máy; chữ “server” không có nghĩa là ứng dụng luôn phải gọi qua Internet.

Một **embedded database** đưa engine vào cùng tiến trình với ứng dụng. SQLite là ví dụ: ứng dụng gọi thư viện SQLite, còn thư viện đọc và ghi file database trực tiếp. Không có tiến trình server SQLite đứng giữa hai bên. Điều đó không có nghĩa SQLite chỉ giữ dữ liệu trong RAM, cũng không có nghĩa mọi embedded database đều giống nhau.

Từ “serverless” còn được dùng cho dịch vụ cloud do nhà cung cấp vận hành. Cách dùng ấy nói về việc đội ứng dụng không phải tự quản lý server; phía dưới dịch vụ vẫn có các tiến trình và máy chủ. Vì thế cần phân biệt **engine chạy cùng tiến trình ứng dụng** với **server được nhà cung cấp ẩn đi**. “Managed hay tự vận hành” là một trục quyết định khác với “embedded hay client/server”.

## Database nào là nguồn sự thật?

Một hệ thống có thể chứa nhiều bản biểu diễn của cùng một thông tin. Hãy xem bảng `orders` là nơi hệ thống bắt đầu ghi đơn và nơi mọi tranh chấp về tổng tiền của đơn được giải quyết. Trong ứng dụng này, nó là **system of record**, hay nguồn sự thật có thẩm quyền.

Từ các dòng đơn đó, DBMS hoặc ứng dụng có thể duy trì index, view, cache hay bản sao phục vụ báo cáo. Đây là **derived data** khi giá trị của nó được tạo ra từ dữ liệu ở một nguồn khác. Index giúp tìm nhanh; cache có thể tránh tính lại; bản tổng hợp có thể trả lời báo cáo. Chúng hữu ích vì nhiều cách nhìn dữ liệu giúp phục vụ query nhanh hơn.

Nhưng “derived” không tự có nghĩa là “cứ mất thì xây lại được”. Muốn tạo lại, nguồn gốc và đủ thông tin cần thiết phải còn tồn tại. Khi nguồn thay đổi, hệ thống cũng cần cách cập nhật hoặc xây lại bản dẫn xuất; trong lúc chưa cập nhật xong, một cache hay bản tổng hợp có thể phản ánh dữ liệu cũ. Một database có thể đồng thời giữ bảng nguồn sự thật và các cấu trúc dẫn xuất. Vai trò phụ thuộc cách ứng dụng dùng dữ liệu, không phụ thuộc tên sản phẩm database.

| Câu hỏi | Ví dụ trong cửa hàng |
| --- | --- |
| Bản nào quyết định đơn hàng thật sự có giá trị nào? | Bảng nguồn được quy trình ghi đơn xác định là authoritative. |
| Bản nào có thể được tính từ dữ liệu khác? | Index hoặc bảng tổng hợp doanh thu, nếu còn nguồn để xây lại. |
| Nếu hai bản không khớp thì làm sao? | Theo quy ước, kiểm tra nguồn có thẩm quyền rồi sửa hoặc dựng lại bản dẫn xuất. |

Phân biệt hai vai trò này giúp kiến trúc dễ hiểu hơn. Nếu một bản copy chỉ để tăng tốc mà không ai biết dữ liệu nào đứng sau nó, khi lệch ta sẽ không biết phải tin vào đâu.

## Index và view cũng là dữ liệu dẫn xuất

Một index chứa cách tìm tới dữ liệu, chứ không phải một sự thật độc lập với bảng nguồn. Khi thêm index vào bảng đang có ghi, DBMS phải tạo nó từ một trạng thái nhất quán, đưa các thay đổi phát sinh trong lúc quét vào index, rồi tiếp tục cập nhật index cùng các lần ghi về sau. Nếu chỉ quét bảng một lần rồi công bố index, một dòng được chèn hoặc sửa giữa hai bước có thể bị bỏ sót.

Điều này giải thích vì sao index thường nằm bên trong ranh giới transaction và storage của DBMS: khi transaction sửa hàng, engine phải giữ các cấu trúc phụ liên quan nhất quán theo bảo đảm của sản phẩm. Materialized view cũng lưu một kết quả dẫn xuất, nhưng cách refresh hay cập nhật theo delta tùy database. Một search index bên ngoài có thể chuyên biệt hơn, song phải nhận thay đổi riêng và có thể bị trễ so với bảng nguồn. Xem [bài về B-tree](/vi/notes/database/btree-indexes-and-maintenance/) để hiểu cấu trúc index và [bài về dữ liệu dẫn xuất](/vi/notes/database/materialized-views-and-incremental-maintenance/) để theo dõi snapshot, catch-up và công bố an toàn.

## Đọc các kiểu lưu trữ như những lựa chọn cho câu hỏi khác nhau

Chương 4 nối các cơ chế lưu trữ với hình dạng công việc thay vì chọn một engine tốt nhất cho mọi thứ. OLTP thường cần tra một bản ghi hoặc một khoảng khóa và xử lý nhiều giao dịch nhỏ. B-tree cập nhật page tại chỗ; LSM gom thay đổi theo log rồi hợp nhất các file bất biến. Cách bố trí dữ liệu quyết định kiểu thao tác nào rẻ hơn và phần việc nào bị đẩy sang lúc đọc, lúc ghi hoặc lúc bảo trì.

Kho phân tích thường quét nhiều dòng nhưng chỉ đọc một số cột, nên lưu theo cột, nén mẫu lặp và xử lý theo batch có thể giảm dữ liệu phải đọc. Còn truy vấn tìm vùng tọa độ nhiều chiều, từ khóa trong văn bản hay nội dung gần nghĩa có hình dạng khác nhau: lần lượt có thể dùng spatial index, inverted index hoặc vector index. Những index này tạo ra các đường tìm ứng viên khác nhau; chúng không biến kết quả gần đúng thành chắc chắn chính xác.

Đây là các cách tổ chức và truy cập dữ liệu có thể cùng xuất hiện trong một sản phẩm. Khi chọn thiết kế, hãy bắt đầu từ truy vấn và yêu cầu cập nhật thực tế; sau đó cân nhắc chi phí đọc, ghi, bộ nhớ, độ chính xác và bảo trì. Tốc độ tìm kiếm cũng không thay thế yêu cầu về tính đúng đắn, transaction hay durability.

## Thử tự lần theo hệ thống

Giả sử ứng dụng tìm đơn `8042` và nhận về `680000`.

1. Phần nào hiểu cú pháp `SELECT` và tên bảng? **Query processor** phân tích và kiểm tra câu lệnh; quyền truy cập được kiểm tra theo đối tượng liên quan.
2. Phần nào chọn tra index hay quét dữ liệu? **Query optimizer** chọn execution plan dựa trên thông tin DBMS có; execution engine thực hiện plan.
3. Nếu storage engine trả dữ liệu, điều đó có nói `orders` luôn là nguồn sự thật không? **Không.** Cần biết quy trình ứng dụng ghi và chọn bản có thẩm quyền nào.
4. Nếu database nói là “serverless”, có thể kết luận không có server process không? **Chưa thể.** Nếu là SQLite classic serverless thì engine chạy trong tiến trình ứng dụng; dịch vụ managed có thể vẫn dùng server riêng do nhà cung cấp vận hành.

Khi đọc sơ đồ hoặc log của một DBMS, hãy tách ba câu hỏi: dữ liệu logic có ý nghĩa gì, bộ phận nào xử lý request, và trạng thái cuối cùng nằm ở nguồn lưu trữ nào. Cách phân biệt ấy là nền để học workload, query, index, transaction và phục hồi mà không gộp mọi trách nhiệm thành một chiếc hộp mang tên “database”.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 1: ứng dụng data-intensive; systems of record và derived data.
- Cùng sách, chương 4, phần Summary, PDF pp.174–175: workload OLTP và phân tích, họ storage LSM/B-tree, cùng các kiểu tìm kiếm đa chiều, toàn văn và vector.
- Cùng sách, chương 13, “Unbundling Databases” và “Creating an Index,” PDF pp.570–572: ranh giới abstraction của DBMS và cách dựng/cập nhật index trên bảng đang có ghi.
- Alex Petrov, *Database Internals*, chương 1, mục “DBMS Architecture”: các trách nhiệm phổ biến của transport, query processor, optimizer, execution engine và storage engine; tác giả lưu ý không có một blueprint chung cho mọi DBMS.
- [SQLite: SQLite Is Serverless](https://www.sqlite.org/serverless.html) — phân biệt engine trong cùng tiến trình với dịch vụ serverless do nhà cung cấp quản lý.
- [SQLite: Architecture of SQLite](https://sqlite.org/arch.html) — ví dụ cụ thể về các thành phần trong một engine; không dùng sơ đồ SQLite làm kiến trúc chung cho mọi sản phẩm.
