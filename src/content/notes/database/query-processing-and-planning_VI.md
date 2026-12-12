---
title: "Từ câu SQL đến kế hoạch thực thi"
category: "Database"
description: "Theo một truy vấn từ SQL qua các toán tử logic đến plan vật lý; hiểu cardinality, thống kê và cách đọc estimated so với actual để biết vì sao engine chọn một đường chạy."
updated: 2026-10-27
translationKey: "database/query-processing-and-planning"
---

Ta viết một câu SQL để mô tả kết quả cần nhận. Database phải biến yêu cầu đó thành các bước cụ thể: đọc bảng nào, dùng index hay quét tuần tự, nối hai tập dòng ra sao, có cần sắp xếp, rồi trả dữ liệu cho client. Cùng một câu SQL có thể có nhiều cách thực hiện hợp lệ. Optimizer chọn một cách dựa trên thống kê và mô hình chi phí của engine; plan là dự đoán có căn cứ, không phải lời bảo đảm rằng truy vấn sẽ chạy nhanh.

## SQL nói kết quả; execution plan nói cách lấy nó

SQL là ngôn ngữ khai báo: ta nêu điều kiện và kết quả cần có, còn engine quyết định cách thực hiện. Với một truy vấn lấy đơn hàng của khách thuộc miền Bắc, cách đọc logic có thể là:

1. Lấy các khách hàng có `region = 'North'`.
2. Ghép các khách đó với đơn hàng theo `customer_id`.
3. Giữ đơn hàng từ ngày được yêu cầu.
4. Trả về các cột đã chọn.

Đây là **logical plan**: mô tả quan hệ giữa các phép toán như scan, filter, project, join và aggregate. Logical plan chưa nói dữ liệu sẽ được đọc từ đâu. **Physical plan** chọn cách thực hiện từng phép toán, chẳng hạn quét tuần tự hay index scan, nested-loop hay hash join, sort trong bộ nhớ hay sort qua tệp tạm.

Optimizer có thể đẩy bộ lọc gần nơi đọc dữ liệu hơn hoặc đổi thứ tự join nếu phép biến đổi vẫn giữ nguyên kết quả SQL. Nó không được tự ý đổi ngữ nghĩa: ví dụ, điều kiện của `LEFT JOIN` và `WHERE` có thể làm thay đổi dòng nào phải được giữ lại, nên không phải mọi thứ tự join đều tương đương.

```mermaid
flowchart TB
    SQL["Câu SQL: kết quả cần lấy"] --> Parse["Parse và phân giải tên"]
    Parse --> Rewrite["Rewrite và các phép biến đổi tương đương"]
    Rewrite --> Logical["Logical plan: scan · filter · join · aggregate"]
    Logical --> Optimize["Optimizer: ước lượng dòng và chi phí"]
    Optimize --> Physical["Physical plan: index scan · hash join · sort · ..."]
    Physical --> Execute["Executor đọc, kết hợp và trả dòng"]
```

Sơ đồ cho thấy một mạch khái niệm, không phải hợp đồng rằng mọi database đều có đúng từng pha hoặc đúng tên gọi đó. Một số hệ kết hợp parse, bind, rewrite và optimize; prepared statement cũng có thể phân tích hay lập plan vào những thời điểm khác nhau. Khi chẩn đoán, hãy xem plan thật của engine và phiên bản đang dùng.

## Từ parse đến executor: một mô hình khái niệm

**Parse** kiểm tra cấu trúc câu lệnh và tạo biểu diễn bên trong. **Bind** phân giải tên bảng, cột, hàm, kiểu và quyền truy cập. Sau đó engine có thể **rewrite** view hoặc truy vấn theo các quy tắc tương đương. Các bước này giúp phát hiện những lỗi như sai cú pháp, cột không tồn tại hoặc tham chiếu mơ hồ; chúng chưa phải là lúc đọc toàn bộ bảng để trả kết quả.

Optimizer xem các phép toán logic và tạo một số phương án vật lý khả thi. Nó ước lượng mỗi phương án sẽ đọc bao nhiêu trang, tạo bao nhiêu dòng trung gian, cần bao nhiêu CPU, bộ nhớ hoặc I/O theo mô hình của engine. Không gian phương án có thể tăng rất nhanh theo số bảng, nên engine thường dùng quy tắc và giới hạn tìm kiếm để giữ thời gian lập plan hợp lý. Vì thế “plan có cost thấp nhất” nghĩa là phương án được chọn theo mô hình và phạm vi tìm kiếm đó, không đồng nghĩa với tối ưu tuyệt đối ngoài thực tế.

Executor chạy các operator của plan. Một operator có thể nhận dòng từ operator con, xử lý rồi chuyển tiếp dòng tiếp theo; một số operator phải giữ lại nhiều dữ liệu trước khi trả kết quả. Đọc một phần kết quả không có nghĩa mọi công việc đã hoàn tất: `ORDER BY`, một số dạng aggregate hoặc việc gửi nhiều dòng qua mạng có thể còn tốn thời gian sau khi dòng đầu tiên xuất hiện.

## Ước lượng cardinality là điểm optimizer dễ sai nhất

**Cardinality** là số dòng một operator dự kiến nhận hoặc phát ra. **Selectivity** của điều kiện là tỷ lệ dòng dự kiến thỏa điều kiện. Nếu bảng có một triệu dòng và bộ lọc được ước lượng chọn 1%, cardinality sau filter là khoảng 10.000 dòng. Đây là số ước lượng; nó có thể khác dữ liệu thật.

Để ước lượng, engine có thể dùng số dòng và số trang của bảng/index, số giá trị phân biệt, các giá trị xuất hiện thường xuyên, histogram, tỷ lệ `NULL` và thông tin thứ tự dữ liệu. Các thống kê thường được lấy mẫu hoặc cập nhật định kỳ nên có thể cũ, xấp xỉ hoặc không nắm được tương quan giữa nhiều cột. PostgreSQL 18 mô tả rõ một giả định thường gây lệch: khi không có extended statistics phù hợp, planner thường xem nhiều điều kiện trên các cột là độc lập. MySQL 8.4 có histogram cho một số loại predicate và dữ liệu cột. Chi tiết và cách cập nhật khác nhau theo engine.

Ví dụ, `status = 'pending'` có thể chỉ chiếm 2% toàn bảng, nhưng phần lớn đơn hàng gần đây lại đang pending. Nếu optimizer nhân hai tỷ lệ như thể `status` và `created_at` độc lập, nó có thể dự đoán quá ít dòng cho hai điều kiện cùng lúc. Sai lệch ở một filter truyền lên join, sort và aggregate phía trên. Một nested loop được dự tính chỉ cần vài trăm lần tra cứu có thể thực tế phải lặp hàng triệu lần.

Giá trị parameter cũng có thể làm selectivity thay đổi. Kế hoạch phù hợp với `region = 'North'` chưa chắc phù hợp với một miền chỉ có vài khách. Đừng kết luận plan luôn giống nhau chỉ vì câu SQL không đổi; hãy đo với giá trị đầu vào và dữ liệu đại diện.

## Chọn cách đọc: scan hay index?

**Sequential scan** đọc các page của bảng theo thứ tự lưu trữ rồi kiểm tra điều kiện. Nếu cần phần lớn bảng, một lượt đọc tuần tự thường rẻ hơn đi qua index rồi nhảy tới nhiều page rời rạc. **Index scan** tìm các key khớp qua index rồi đọc dòng tương ứng; nó thường hấp dẫn khi điều kiện chọn ít dòng và chi phí lấy dòng từ heap/table còn hợp lý. Một index có thể giúp tránh sort nếu thứ tự key khớp với yêu cầu, nhưng chỉ có index không đồng nghĩa optimizer buộc phải dùng nó.

PostgreSQL có **bitmap scan**: engine có thể gom vị trí dòng từ một hay nhiều index rồi đọc các heap page theo nhóm. Cách này đổi thêm bước dựng bitmap lấy việc giảm các lần đọc rời rạc. Đây là ví dụ theo PostgreSQL; các engine khác có operator và điều kiện lựa chọn riêng.

Một **index-only scan** có thể trả các cột cần thiết trực tiếp từ index nếu index chứa đủ dữ liệu. Với PostgreSQL, “đủ cột” chưa phải lúc nào cũng đủ: engine còn phải xác nhận phiên bản dòng có hiển thị trong snapshot. Nếu visibility map chưa đánh dấu page là all-visible, plan vẫn có thể đọc heap. Vì vậy hãy kiểm tra `Heap Fetches` trong plan thay vì suy ra chỉ từ tên operator.

Full scan không tự động là plan xấu. Nếu bộ lọc trả về phần lớn dòng, bảng nhỏ, dữ liệu đang trong cache hoặc index dẫn tới quá nhiều page riêng lẻ, scan tuần tự có thể ít tốn kém hơn. Ngược lại, index scan hữu ích khi nó loại được nhiều dữ liệu sớm. Hãy nhìn số page và dòng mà plan thực sự xử lý, không chỉ nhìn tên operator.

## Ba thuật toán JOIN

Với **nested-loop join**, executor duyệt từng dòng ở phía ngoài rồi tìm các dòng khớp ở phía trong. Khi phía ngoài nhỏ và phía trong có index phù hợp, mỗi vòng lặp có thể là một lần tra cứu ngắn. Khi phía ngoài bị ước lượng thấp hoặc mỗi lần tra cứu đọc nhiều dòng, tổng số vòng lặp khiến công việc phình lên. Một số engine còn cache kết quả tra cứu lặp lại; đây là tối ưu riêng của engine, không phải thuộc tính bắt buộc của nested loop.

Với **hash join**, engine xây một hash table từ một input rồi dò các dòng của input còn lại bằng key nối. Nó thường hữu ích khi phải đọc nhiều dòng mà index lookup lặp lại quá tốn kém. Nếu phần hash vượt ngân sách bộ nhớ, engine có thể chia công việc thành batch hoặc spill ra bộ nhớ tạm; dấu hiệu và giới hạn phụ thuộc sản phẩm. MySQL 8.4 có hash join và tài liệu của nó mô tả việc dùng tệp khi phần hash cần vượt `join_buffer_size`. Điều này khác với mô tả trong *High Performance MySQL* xuất bản năm 2012, vốn phản ánh MySQL 5.5 và nói về giai đoạn MySQL chưa có hash join.

Với **merge join**, hai input được đưa theo cùng thứ tự của key nối rồi duyệt đồng thời. Index có thể cung cấp sẵn thứ tự; nếu không, plan cần sort trước. Sau khi hai luồng đã có thứ tự, việc ghép các nhóm key bằng nhau có thể xử lý lượng dữ liệu lớn tuần tự. Sort ban đầu có thể là chi phí đáng kể, và các nhóm có nhiều dòng trùng key cần được xử lý đúng để không làm mất hoặc nhân sai kết quả.

### Theo một sort-merge join phân tán

Giả sử có bảng `users(user_id, birth_year)` và bảng `events(user_id, page, event_time)`. Ta muốn gắn năm sinh vào từng lượt xem trang. Nếu hai tập dữ liệu quá lớn cho một worker, engine có thể phân phối cả hai theo `user_id`, để mọi dòng có cùng khóa về cùng worker, rồi sắp từng phần theo khóa:

| `users` đã sắp theo `user_id` | `events` đã sắp theo `user_id` |
| --- | --- |
| `(u1, 1998)` | `(u1, /home, 10)` |
| `(u2, 1980)` | `(u1, /cart, 11)` |
|  | `(u2, /home, 12)` |

Worker duyệt hai luồng theo thứ tự. Với `u1`, nó gặp một dòng user và hai event, nên phát ra hai cặp kết quả; với `u2`, nó phát ra một. Nếu một khóa xuất hiện nhiều lần ở cả hai phía, phép nối phải tạo đủ mọi cặp tương ứng, giống bag semantics của SQL. Có thể sort phụ theo loại record để dòng user đến trước các event cùng khóa, rồi sort event theo thời gian; khi đó worker chỉ cần giữ một dòng user trong trạng thái hiện tại và lần lượt xử lý các event. Đây là một cách tổ chức vật lý, không phải thứ tự hay thao tác mà câu SQL bắt buộc người viết phải khai báo.

Nếu bước kế tiếp cần `GROUP BY page`, các dòng kết quả phải được gom theo một khóa khác là `page`. Engine có thể cần thêm exchange để các dòng cùng trang tới cùng worker. Việc chia dữ liệu theo đúng khóa giúp phép tính ở mỗi worker cục bộ, nhưng chuyển dữ liệu, sắp xếp và xử lý khóa quá nóng vẫn tốn tài nguyên.

Không có thuật toán nào luôn nhanh nhất. Kết quả phụ thuộc cardinality thật, số dòng trùng mỗi key, index, thứ tự input, dữ liệu có nằm trong cache không, giới hạn bộ nhớ, spill và mức đồng thời. Optimizer chọn thuật toán dựa trên những điều nó biết và mô hình chi phí của nó.

## Sort, aggregate và parallel exchange

`ORDER BY` có thể dùng thứ tự sẵn có từ index hoặc cần một operator sort. Khi có `LIMIT`, một số plan chỉ giữ các ứng viên top-N thay vì sắp toàn bộ input. PostgreSQL cũng có `Incremental Sort` khi input đã được sắp theo một tiền tố của key; nó có thể bắt đầu trả kết quả sớm hơn nhưng phải trả overhead cho từng nhóm. Những lựa chọn này phụ thuộc engine và plan cụ thể.

Nếu input lớn hơn phần bộ nhớ dành cho sort, một số engine chia dữ liệu thành các run, ghi ra tệp tạm rồi merge lại. `GROUP BY` có thể dùng hash aggregate hoặc sort rồi gom các key liền nhau. Hash aggregate cần giữ trạng thái theo từng nhóm phân biệt, nên bộ nhớ phụ thuộc nhiều vào số nhóm chứ không chỉ số dòng đầu vào. Ví dụ một triệu lượt xem nhưng chỉ có một URL cần một nhóm đếm; một triệu URL khác nhau cần gần một triệu trạng thái nhóm. Khi hash table không vừa bộ nhớ, engine có thể chia batch hoặc spill; external sort thì ghi các run đã sắp xếp rồi merge chúng theo kiểu truy cập tuần tự. Cả hai lựa chọn đều có thể phát sinh I/O tạm; thuật toán và cách spill tùy engine. Chẳng hạn, PostgreSQL `EXPLAIN ANALYZE` có thể hiện phương pháp sort, bộ nhớ hoặc đĩa, số batch của hash và buffer counters.

Executor có thể **pipeline** dòng qua các operator mà không ghi toàn bộ kết quả trung gian ra đĩa. Sort, hash build hoặc materialization thường cần giữ lại một phần hay toàn bộ input trước khi tiếp tục. Optimizer có thể tránh sort không cần thiết, đẩy filter xuống sớm hoặc ghép các bước liên tiếp để giảm dữ liệu trung gian; khả năng cụ thể tùy engine.

Một query plan cũng không cần ghi mọi output trung gian xuống distributed filesystem. Engine có thể giữ chúng trong RAM hoặc đĩa cục bộ, pipeline operator kế tiếp khi dữ liệu sẵn sàng, và chỉ repartition/exchange khi join hoặc aggregate cần cùng khóa ở một nơi. Nếu một operator hỏng, engine phải có cách khôi phục phù hợp với dữ liệu tạm chưa bền; query execution này không tự tạo durability cho kết quả cuối. Chọn nơi lưu trung gian là trade-off giữa network/disk I/O, bộ nhớ, locality và công việc phải làm lại khi lỗi.

Trong plan song song, các worker xử lý những phần dữ liệu khác nhau rồi cần một operator trao đổi kết quả. Để không trả lặp cùng một dòng nhiều lần, PostgreSQL 18 xây phần song song thành partial plan: mỗi process tạo một phần của output rồi `Gather` hoặc `Gather Merge` gom các phần đó; với aggregate, leader còn có thể hợp nhất kết quả partial. Một database phân tán có thể dùng exchange để gửi cùng key nối về cùng worker trước khi join hoặc aggregate. Exchange có ích khi chia việc, nhưng phải trả chi phí phối hợp, di chuyển dữ liệu và xử lý phân bố lệch. Không phải mọi query hay mọi engine đều có plan song song.

## Cùng query, hai phân bố, hai plan

Xét cùng một câu truy vấn và cùng hai index: `customers(region, id)` và `orders(customer_id, created_at)`. Số liệu dưới đây là ví dụ để giải thích lựa chọn, không phải output benchmark hay cam kết của một engine cụ thể.

```sql
SELECT o.id, c.name
FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
WHERE c.region = 'North'
  AND o.created_at >= DATE '2026-01-01';
```

Ở **phân bố A**, bảng có 100.000 khách hàng nhưng chỉ 1.000 thuộc North. Trong khoảng ngày đã chọn, mỗi khách trong nhóm đó có trung bình một đơn phù hợp. Plan có thể lọc khách trước, rồi dùng index `(customer_id, created_at)` tra đơn cho từng khách. Khoảng 1.000 dòng ngoài tạo khoảng 1.000 lượt tra cứu; dự kiến trả khoảng 1.000 đơn.

```mermaid
flowchart TB
    CA["Index scan customers: North\n~1.000 dòng"] --> NLA["Nested Loop\n~1.000 dòng kết quả"]
    OA["Index range scan orders\n~1 dòng mỗi lượt\n~1.000 loops"] --> NLA
    NLA --> RA["Trả các đơn khớp\n~1.000 dòng"]
```

Ở **phân bố B**, 70.000 khách thuộc North; 8 triệu đơn nằm trong khoảng ngày và 70% trong số đó thuộc nhóm khách này, tức khoảng 5,6 triệu kết quả. Hàng chục nghìn lượt tra index có thể đắt hơn quét đơn trong khoảng ngày, dựng hash từ nhóm khách North rồi dò các đơn qua hash đó.

```mermaid
flowchart TB
    CB["Đọc customers region=North\n~70.000 dòng"] --> HB["Dựng hash theo customer_id"]
    HB --> HJB["Hash Join\n~5.600.000 dòng kết quả"]
    OB["Scan orders và lọc theo ngày\n~8.000.000 dòng"] --> HJB
    HJB --> RB["Trả các đơn khớp\n~5.600.000 dòng"]
```

Hai plan khác nhau không có nghĩa câu SQL đã đổi. Cách đọc hợp lý là hỏi: bao nhiêu dòng đi vào từng operator, mỗi dòng phía ngoài khiến bao nhiêu lần tra cứu, có index cho đúng thứ tự key không, hash/sort có vừa bộ nhớ không, và kết quả phải trả lớn đến đâu? Quyết định cuối còn phụ thuộc engine, phiên bản, thống kê, cache và tài nguyên đang có.

## Đọc plan bằng estimated và actual

`EXPLAIN` thông thường cho biết plan và estimates; nó không nhất thiết chạy query để đo kết quả thật. Với PostgreSQL 18, `EXPLAIN` hiển thị startup cost, total cost, estimated rows và width. Cost dùng đơn vị do planner quy định; đó không phải số mili giây. Cost ở node cha đã tính cả chi phí các node con. PostgreSQL 18 `EXPLAIN ANALYZE` thực thi câu lệnh rồi thêm thời gian, actual rows và số vòng lặp. Giá trị `actual rows` của node được trình bày trung bình theo vòng lặp; để hình dung tổng dòng mà node phát ra, nhân gần đúng với `loops`.

MySQL 8.4 `EXPLAIN ANALYZE` cũng thực thi các statement được hỗ trợ và hiển thị iterator tree theo định dạng `TREE`, gồm estimates, actual time, rows và loops. Quy ước trường output không hoàn toàn giống nhau giữa PostgreSQL và MySQL; đọc theo tài liệu của đúng phiên bản. `EXPLAIN ANALYZE` có thể làm thay đổi dữ liệu khi chạy câu lệnh ghi. Chỉ chạy trên dữ liệu và transaction context phù hợp; rollback không đảo ngược được mọi tác động ngoài database. Đo đạc cũng có thể thêm overhead.

Khi đọc plan, đi từ các scan ở dưới lên operator ở trên:

1. So `estimated rows` với `actual rows` và xác định node đầu tiên lệch lớn. Lệch sớm thường giải thích vì sao join hoặc sort phía trên nhận nhiều dữ liệu hơn dự kiến.
2. Xem `loops`: 10 dòng mỗi lượt với 20.000 lượt không phải chỉ làm 10 dòng công việc. Đọc số dòng mỗi lần cùng tổng số lần chạy.
3. Tìm dòng bị loại bởi filter, số buffer, batch/hash, sort method, tệp tạm và dữ liệu đọc. Tên chỉ số và cách báo cáo khác nhau theo engine. PostgreSQL có thể báo `BUFFERS`; đây là hoạt động trên các buffer của PostgreSQL, không tự nó chứng minh có bao nhiêu lần thiết bị lưu trữ phải truy cập vật lý.
4. Ghi lại parameter, trạng thái thống kê, cache và workload lúc đo. Kế hoạch có thể hợp lý cho một giá trị nhưng kém cho giá trị khác.

## Quy trình điều tra một truy vấn chậm

1. Lưu câu SQL, parameter, phiên bản database, transaction context và cách đo. Kiểm tra người dùng cần thật sự bao nhiêu dòng và cột.
2. Xem plan dự kiến bằng `EXPLAIN`. Nếu cần actuals, cân nhắc tác động của `EXPLAIN ANALYZE` trước khi chạy, nhất là với DML hoặc function có side effect.
3. Tìm sai lệch cardinality đầu tiên, rồi kiểm tra thống kê có đủ mới và có mô tả được skew/tương quan hay không. `ANALYZE` và cơ chế histogram/statistics phụ thuộc sản phẩm.
4. Từ node lệch đó, lần theo số lần lặp, page/buffer, sort, hash batch, spill, khóa và thời gian chờ. Đừng chỉ nhìn một dòng “cost” hoặc tổng thời gian.
5. Đặt một giả thuyết, thay một yếu tố rồi đo trên dữ liệu và mức đồng thời đại diện. So cả latency, tài nguyên, kết quả và tác động của index lên write workload.

Optimizer có thể chọn plan rẻ nhất theo số liệu mà nó có nhưng truy vấn vẫn chậm vì kết quả quá lớn, client đọc chậm, request gửi nhiều round trip, lock chặn, cache khác lúc benchmark hoặc hệ thống đang tranh CPU/I/O. Query plan là một phần của chẩn đoán, không phải toàn bộ thời gian người dùng chờ.

## Tự kiểm tra

**Một query đọc 80% số dòng; thấy full scan có đủ lý do để thêm index không?** Chưa. Tính số page phải đọc theo từng phương án; đọc tuần tự cả vùng lớn có thể rẻ hơn tra index rồi đọc nhiều page rời rạc. Còn cần xét cột được trả, thứ tự cần có và chi phí duy trì index khi ghi.

**Plan dự tính nested loop tra 500 khách, mỗi khách một đơn, nhưng thực tế mỗi khách có 200 đơn. Vấn đề có thể nằm ở đâu?** Ước lượng join cardinality hoặc phân bố key đã sai. 500 × 200 tạo khoảng 100.000 cặp phù hợp; hãy tìm node đầu tiên mà actual lệch khỏi estimate và kiểm tra skew, thống kê cùng parameter.

**Vì sao PostgreSQL `cost=800` không có nghĩa query chạy 800 ms?** Cost là đơn vị tương đối trong cost model của planner; thời gian thực phụ thuộc cache, I/O, CPU, concurrency, output transfer và nhiều yếu tố khác. Dùng actual timing và counters của đúng workload để đo.

## Tài liệu đối chiếu

- *Designing Data-Intensive Applications*, ấn bản 2, chương 11, PDF pp.480–481, 492–498: working set khi gom nhóm, external sorting/spill, dataflow operators, shuffle/join/grouping và việc dịch SQL thành cây cú pháp cùng physical operators. Bài này chỉ giữ phần liên quan tới query engine/database; không dạy framework batch.
- *High Performance MySQL*, 3rd edition, chương 6, PDF pp.240–259, 264–268: vòng đời query, parse/preprocess, statistics, join order, plan, sort và các giới hạn optimizer được mô tả cho phiên bản cũ.
- [PostgreSQL 18: Using EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html), [statistics used by the planner](https://www.postgresql.org/docs/18/planner-stats.html), [parallel plans](https://www.postgresql.org/docs/18/parallel-plans.html), [index-only scans](https://www.postgresql.org/docs/18/indexes-index-only-scans.html).
- [MySQL 8.4: EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [optimizer statistics](https://dev.mysql.com/doc/refman/8.4/en/optimizer-statistics.html), [hash join](https://dev.mysql.com/doc/refman/8.4/en/hash-joins.html).
