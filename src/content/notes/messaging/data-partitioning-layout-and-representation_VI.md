---
title: "Chọn layout và cách biểu diễn dữ liệu theo truy vấn"
category: "Messaging"
tags: ["messaging", "data-pipelines", "partitioning", "data-layout", "analytics"]
description: "Theo một truy vấn theo ngày và khách hàng để hiểu partition, bucket, sort, metadata, materialization, manifest và chuẩn hóa giải quyết những chi phí khác nhau ra sao."
updated: 2026-11-25
translationKey: "messaging/data-partitioning-layout-and-representation"
draft: false
---

Một cửa hàng có thể ghi hàng tỷ đơn hàng trong vài năm, nhưng báo cáo vận hành mỗi sáng chỉ cần tổng tiền của một ngày và một khách hàng. Nếu mỗi lần chạy đều liệt kê mọi file, đọc mọi dòng rồi mới lọc, phần lớn công việc không tạo ra kết quả. Ta có thể sắp xếp dữ liệu để bỏ qua phần không liên quan, nhưng mỗi cách sắp xếp lại có giá của nó khi ghi, cập nhật, lưu trữ và phục vụ truy vấn khác.

Khi job chậm, tăng CPU hoặc bộ nhớ thường là cách phản ứng nhanh, nhưng chi phí tăng theo tài nguyên ta cấp thêm. Thiết kế layout làm việc từ trước: đặt dữ liệu theo cách truy vấn thường dùng để mỗi lần đọc phải xử lý ít hơn. Đây là đổi một phần công sức lúc ghi và quản lý dữ liệu lấy thời gian đọc ngắn hơn.

Bài này đi từ truy vấn thực tế đến cách đặt dữ liệu: chia dataset thành các partition, gom khóa nhiều giá trị vào bucket, sắp các dòng, dùng metadata để bỏ qua file hoặc block, lưu trước kết quả tính đắt, và chọn biểu diễn chuẩn hóa hay phi chuẩn hóa. Ý chính là **layout phải theo access pattern**: truy vấn nào thường chạy, nó lọc theo cột nào, quét bao nhiêu dòng, và dữ liệu thay đổi với nhịp nào.

Đây là bài về cách tổ chức dataset phân tích và luồng dữ liệu. B-tree, LSM-tree, index thứ cấp, chi tiết lưu trữ theo cột và execution vectorized được giải thích sâu hơn trong các bài Database liên quan ở cuối bài.

## 1. Một truy vấn cho ta biết dữ liệu nào cần nằm gần nhau

Giả sử ứng dụng cần trả lời câu hỏi: “Trong ngày 2 tháng 7, khách hàng 104 đã đặt những đơn nào và tổng tiền là bao nhiêu?” Ta có thể viết điều kiện logic như sau:

~~~sql
SELECT order_id, amount_cents
FROM orders
WHERE order_date = DATE '2026-07-02'
  AND customer_id = 104;
~~~

Điều kiện có hai phần: ngày giới hạn khoảng dữ liệu lớn; mã khách hàng chọn một phần nhỏ bên trong khoảng đó. Nếu ngày là cột thường, database có thể vẫn phải đọc metadata hoặc nhiều block để biết những dòng nào khớp. Nếu dữ liệu đã chia theo ngày, engine có thể loại toàn bộ ngày khác trước. Nếu dữ liệu trong ngày còn được gom theo khách hàng hoặc sắp theo khóa khách, engine có thêm cơ hội bỏ block.

Trước khi chọn kỹ thuật, hãy ghi lại access pattern:

- Người dùng lọc theo ngày đơn hàng hay ngày dữ liệu được nạp?
- Họ thường đọc cả ngày hay chỉ một số khách hàng?
- Họ lấy một đơn đầy đủ hay quét nhiều đơn để tính tổng?
- Dữ liệu lịch sử có bị sửa lại không, hay chủ yếu được thêm mới?
- Độ trễ đọc, chi phí scan, dung lượng và thời gian refresh quan trọng đến đâu?

Một layout chỉ tốt trong những điều kiện này. Khi câu hỏi truy vấn thay đổi, lợi thế của nó cũng có thể đổi theo.

## 2. Partition chia dữ liệu theo giá trị của một thuộc tính

**Horizontal partitioning** giữ nguyên các cột của một dòng rồi đặt cả dòng vào một vị trí dựa trên khóa phân vùng. Ví dụ, `order_date` có thể đưa mọi đơn ngày 2 tháng 7 vào một partition; các đơn ngày 3 tháng 7 vào partition kế tiếp.

Trong sách, **sharding** là trường hợp phân vùng gắn với việc đặt dữ liệu trên nhiều máy; horizontal partitioning chỉ nói các dòng được chia theo khóa và không nhất thiết phải chuyển chúng qua máy khác. Ranh giới thuật ngữ có thể khác giữa các sản phẩm, nên khi đọc tài liệu hãy xem “partition” đang chỉ vùng logic, phần dữ liệu vật lý hay đơn vị phân phối qua máy.

Hãy hình dung một job tính tổng trượt trên bốn ngày gần nhất. Khi kho dữ liệu lớn dần, job phải lọc bỏ ngày càng nhiều dòng cũ trước khi tìm được bốn ngày cần dùng. Tăng tài nguyên có thể giúp job chạy nhanh hơn trong ngắn hạn nhưng làm hóa đơn cao hơn. Nếu dữ liệu được chia theo ngày, engine có thể chọn bốn partition cần đọc thay vì quét toàn bộ lịch sử — miễn là predicate và cách truy vấn cho phép engine nhận ra các partition đó.

```text
orders/
  order_date=2026-07-01/  [các dòng của ngày 1]
  order_date=2026-07-02/  [các dòng của ngày 2]
  order_date=2026-07-03/  [các dòng của ngày 3]
```

Khi query có điều kiện phù hợp trên `order_date`, engine có thể **prune** các partition không thể chứa kết quả. Với query mẫu, partition của ngày 1 và ngày 3 bị bỏ qua trước khi đọc các file dữ liệu bên trong. Nếu query quét cả tháng, chia theo ngày có thể không giúp bỏ nhiều dữ liệu hơn chia theo tháng; ngược lại, query chỉ lấy một ngày có thể phải đọc nhiều file hơn nếu chỉ chia theo tháng.

Partition pruning không đồng nghĩa với dùng index. Partitioning chia dataset thành các vùng vật lý hoặc đơn vị quản lý lớn. Index là cấu trúc phụ giúp tìm vị trí bản ghi theo khóa. Một bảng có partition theo ngày vẫn có thể cần index để tìm nhanh một đơn trong partition lớn; một query không thỏa điều kiện partition vẫn có thể phải quét nhiều partition dù bảng có index trên cột khác. Hai kỹ thuật có thể phối hợp, nhưng giải quyết hai tầng chọn lọc khác nhau.

Để pruning xảy ra, engine phải suy ra được vùng partition nào cần đọc từ predicate. Cách viết predicate và khả năng của hệ cụ thể đều quan trọng. Chẳng hạn, tài liệu BigQuery hiện hành yêu cầu điều kiện có thể xác định partition cần đọc; hàm hoặc biểu thức không được hỗ trợ có thể khiến query quét rộng hơn. Đây là hành vi cần kiểm tra theo engine, không phải quy tắc SQL chung. Xem [quy tắc pruning của BigQuery](https://docs.cloud.google.com/bigquery/docs/querying-partitioned-tables).

## 3. Chọn khóa partition theo cardinality và ý nghĩa thời gian

Một khóa partition phù hợp thường có số giá trị vừa phải so với lượng dữ liệu trong từng giá trị. Ngày hoặc tháng thường có cardinality thấp hơn nhiều so với `customer_id`. Nếu mỗi ngày có hàng trăm triệu đơn, partition theo ngày có thể tạo các vùng đủ lớn để xử lý hiệu quả. Nếu một ngày chỉ có vài dòng, chia tiếp đến giờ hoặc phút có thể tạo rất nhiều vùng nhỏ.

Khóa partition theo thời gian có ít nhất hai ý nghĩa cần phân biệt:

- **Thời gian nghiệp vụ của record**, chẳng hạn lúc đơn hàng phát sinh (`order_time`). Dữ liệu đến trễ có thể phải được ghi vào partition cũ.
- **Thời gian xử lý hoặc ingest**, tức lúc pipeline nhận hay xử lý dữ liệu. Cách này phản ánh lúc hệ thống thấy record, nhưng không nhất thiết cho biết lúc sự kiện xảy ra.

Hai mốc này trả lời hai câu hỏi khác nhau. Báo cáo doanh thu theo ngày phát sinh thường cần event/business time. Theo dõi lượng dữ liệu mới đến có thể cần ingest time. Nếu dùng giờ chạy job làm partition cho mọi record, một batch xử lý hôm nay có thể đưa giao dịch tháng trước vào partition hôm nay; query theo ngày nghiệp vụ khi ấy không prune đúng như mong đợi.

Một dataset lượt truy cập chia partition theo ngày event-time có thể làm đầu vào cho cube theo ngày lẫn theo tuần. Kết quả ngày gom trong từng ngày; kết quả tuần phải kết hợp các ngày thuộc tuần đó. Đây là layout phục vụ truy vấn, không tự tạo sẵn cube và cũng không giải quyết việc event đến trễ: pipeline vẫn cần ghi hoặc backfill đúng partition cũ.

Có thể lồng nhiều thuộc tính, ví dụ năm/tháng/ngày rồi đến khu vực. Ví dụ trong sách là `visits/2024/05/05/{france, india, poland, usa}/`: chọn ngày sự kiện trước, rồi chọn quốc gia trong ngày ấy. Mỗi tầng làm số vị trí tiềm năng tăng lên; nếu thêm giờ, quốc gia và loại sự kiện, hãy tính số tổ hợp thực sự có dữ liệu cùng số file trong từng tổ hợp. Cây thư mục trông cân đối không chứng minh layout phù hợp.

Cách tạo partition tùy hệ thống. Với kiểu khai báo, chẳng hạn `CREATE TABLE ... PARTITIONED BY` ở BigQuery hoặc Databricks, bảng quy định cột phân vùng rồi hệ thống đưa dòng vào vùng tương ứng; producer không cần tự dựng đường dẫn. Với Spark, `DataFrameWriter.partitionBy(...)` tạo layout thư mục từ các cột đầu ra. Kafka cũng cho phép tùy biến `Partitioner`, nhưng nó quyết định record đi vào partition của topic nào — một dạng phân phối trong log để điều khiển song song và xử lý theo khóa, không phải cây thư mục của bảng hay file trong data lake. Cú pháp và khả năng cụ thể phụ thuộc engine, định dạng bảng và phiên bản. Databricks hiện khuyến nghị liquid clustering cho nhiều bảng quản lý mới, nên ví dụ `PARTITIONED BY` trong sách không tự động là lựa chọn nên dùng ngày nay. Xem [BigQuery partitioned tables](https://docs.cloud.google.com/bigquery/docs/creating-partitioned-tables), [Databricks partitioning](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-partition), [Spark `partitionBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.partitionBy.html) và [Kafka producer partitioner](https://kafka.apache.org/44/configuration/producer-configs/).

Ba ví dụ trong sách cho thấy cách chọn partition gắn với sản phẩm. Spark lấy các thành phần năm/tháng/ngày/giờ từ `change_date` rồi ghi theo những cột đó; mỗi tầng giúp lọc theo thời gian nhưng cũng làm tăng số thư mục và file có thể được tạo. Ví dụ Kafka dùng một `Partitioner` tùy chỉnh để đưa record vào partition của topic theo khóa; nếu không có lý do cụ thể để thay đổi cách phân phối, sách khuyên giữ partitioner mặc định. PostgreSQL minh họa range partitioning: bảng cha khai báo phân vùng theo `event_time`, còn các bảng con lưu những khoảng ngày. Khoảng `[2026-07-01, 2026-07-02)` gồm ngày 1 nhưng không gồm đúng nửa đêm ngày 2. PostgreSQL route thao tác qua bảng cha đến partition phù hợp; vì vậy một partitioned table có bảng cha để truy vấn nhưng dữ liệu nằm ở các bảng con. Khóa `PRIMARY KEY` hoặc `UNIQUE` trên bảng partitioned phải bao gồm cột partition key để mỗi partition có thể kiểm tra tính duy nhất của phần dữ liệu mình lưu; trong ví dụ, khóa ghép `(visit_id, event_time)` đáp ứng điều kiện này. Xem [tài liệu PostgreSQL về partitioning](https://www.postgresql.org/docs/18/ddl-partitioning.html).

Một số engine còn cho phép xem partition metadata thay vì tự liệt kê mọi file. BigQuery có `INFORMATION_SCHEMA.PARTITIONS`; Databricks có `DESCRIBE TABLE EXTENDED` và cú pháp xem metadata của một partition cụ thể; Apache Iceberg có metadata table `catalog.namespace.table.partitions`. Các view này có thể cho biết partition nào tồn tại, thời điểm cập nhật, số dòng hoặc số file, tùy hệ thống. Tên trường và ý nghĩa không giống nhau hoàn toàn, nên metadata giúp kiểm tra layout chứ không thay thế việc đọc tài liệu engine.

Partition còn có thể là ranh giới để chạy lại một phần pipeline: nếu job chỉ tính ngày 5 tháng 5, ta có thể làm lại partition của ngày đó thay vì dọn toàn bộ bảng. Nhưng partitioning tự nó không làm retry an toàn. Cần xác định chính xác đầu vào và vùng output, rồi bảo đảm thao tác thay thế/publication xử lý được ghi đồng thời và lần chạy lỗi; xem [idempotency trong ghi và cập nhật dữ liệu](/vi/notes/messaging/pipeline-idempotency-updates-and-immutable-data/).

## 4. Quá nhiều partition nhỏ làm tăng chi phí điều phối

Giả sử website có một triệu khách hàng hoạt động mỗi ngày. Partition theo `customer_id` có thể tạo đến một triệu vùng mỗi ngày, nhiều vùng chỉ chứa vài dòng. Vấn đề không chỉ là số byte lưu trữ:

- Catalog và metadata phải quản lý nhiều đối tượng hơn.
- Engine hoặc object store phải liệt kê, mở và lên kế hoạch cho nhiều file/vị trí hơn.
- Mỗi file nhỏ làm tăng số request và task mà job phải điều phối.
- Dữ liệu quá nhỏ có thể không tận dụng tốt kích thước block, nén và I/O tuần tự.
- Dọn dẹp, backfill, kiểm tra quyền và theo dõi trạng thái cũng trở nên vụn hơn.

Đó là lý do câu hỏi “lọc theo mã khách” không tự động dẫn đến “partition theo mã khách”. Ta cần giảm vùng đọc mà không tạo quá nhiều vùng. Bucket và sort thường là các lựa chọn tiếp theo.

Trang thiết bị IoT với hàng nghìn mã thiết bị khác nhau có cùng vấn đề như username: mỗi ID riêng có thể tạo một partition nhỏ. Nếu truy vấn vẫn cần lọc theo ID, bucket thường gom nhiều ID vào một số vùng cố định; phần sau sẽ giải thích cách chọn bucket mà không tạo một thư mục cho từng giá trị.

Partition cũng không đảm bảo dữ liệu được chia đều. Nếu một partition có giá trị phổ biến hơn hẳn, nó có thể thành nút chậm. Trong hình 8-1, các nhánh xử lý một micro-batch phải hoàn tất trước khi batch được xem là xong; partition nóng có nhiều record hơn nên giữ các nhánh khác lại. Bộ đệm backpressure giữ phần record vượt nhịp xử lý của nhánh nóng để chuyển sang micro-batch kế tiếp. Nhờ đó, các nhánh còn lại có thể tiếp tục gần thời gian thực, nhưng record ở nhánh nóng bị trễ. Buffer chuyển vị trí chờ chứ không làm skew biến mất; hệ thống vẫn cần giới hạn dung lượng và hiểu rõ mức trễ có thể chấp nhận.

Đổi khóa partition sau khi dữ liệu đã ghi thường cần tái tổ chức hoặc backfill. Apache Iceberg cho phép cập nhật partition spec bằng metadata: file cũ vẫn mang layout cũ, còn file được ghi theo spec mới dùng layout mới. Thay đổi metadata không tự ghi lại các file cũ; muốn dữ liệu cũ cũng theo layout mới, cần một thao tác rewrite riêng. [Tài liệu partitioning của Iceberg](https://iceberg.apache.org/docs/latest/partitioning/) mô tả partition evolution; hành vi vận hành vẫn cần được kiểm tra theo engine, catalog và phiên bản.

## 5. Vertical partitioning tách các thuộc tính của một dòng

**Vertical partitioning** chia một record theo nhóm cột, không chia các dòng theo một giá trị. Ví dụ trong sách tách dữ liệu của một lượt truy cập thành phần thay đổi theo từng sự kiện, như thời điểm và trang được xem, với thông tin IP ổn định trong suốt lượt truy cập đó. Ta lưu các nhóm riêng nhưng giữ `visit_id` ở cả hai để ghép chúng lại khi cần.

| Phần | Ví dụ thuộc tính | Lý do có thể tách |
| --- | --- | --- |
| Sự kiện truy cập | `visit_id`, `visit_time`, `page_id` | Có thể thay đổi khi người dùng chuyển trang |
| Ngữ cảnh của lượt truy cập | `visit_id`, `ip_address` | Không đổi trong một lượt; có thể có cách lưu trữ hoặc quyền truy cập khác |

Cách chia này có thể giúp luồng đọc thường xuyên chỉ lấy các cột cần thiết, đồng thời cho phép nhóm dữ liệu có retention hoặc quyền truy cập khác nhau. Đổi lại, quan hệ bị tách khỏi một dòng; query muốn khôi phục đủ record phải join qua `visit_id`. Producer cũng phải tách dữ liệu và ghi nhiều nơi. Khóa nối phải ổn định, và ta cần quy tắc rõ nếu một lần ghi chỉ thành công ở một bảng.

Hình 8-2 đối chiếu hai cách đặt cùng một lượt truy cập. Horizontal partitioning giữ mọi cột của một dòng cạnh nhau rồi chuyển cả dòng sang vùng được chọn. Vertical partitioning giữ các sự kiện truy cập ở một nơi, chuyển các cột ngữ cảnh sang nơi khác và lặp `visit_id` ở cả hai nơi. Những ô ID được tô trong hình nhắc ta rằng khóa này là phần nối lại các mảnh.

```text
Một lượt truy cập ban đầu: [visit_id | visit_time | page_id | ip_address]

Horizontal:               [toàn bộ dòng]                   → một partition
Vertical:                 [visit_id | visit_time | page_id] → bảng sự kiện
                           [visit_id | ip_address]           → bảng ngữ cảnh
```

Việc tách cột có ba hệ quả cần tính trước:

- **Domain và khả năng tìm hiểu:** thuộc tính cùng nói về một lượt có thể nằm ở nhiều bảng hoặc thư mục. Hãy tài liệu hóa nơi lưu từng nhóm và khóa dùng để nối; nếu không, người dùng khó tìm đủ dữ liệu.
- **Truy vấn:** consumer muốn xem toàn bộ lượt truy cập phải ghép các phần. Có thể cung cấp một view hợp nhất để họ không phải tự nhớ quy tắc nối. Nếu view đó tính lại quá nặng, Dataset Materializer có thể lưu trước kết quả; khi ấy phải định nghĩa thời gian refresh và độ trễ chấp nhận được.
- **Producer:** mỗi dòng đầu vào cần được phân loại rồi ghi tới nhiều đích, làm tăng công xử lý và lưu lượng mạng. Các lần ghi riêng có thể thành công một phần; quy trình cần xác định cách retry, đối soát và công bố để không để hai bảng lệch nhau.

Ví dụ Spark trong sách đọc dataset lượt truy cập, gọi `persist()` rồi tạo các output bằng `drop()` và `select()`: một phần giữ lại dữ liệu lượt xem, phần khác giữ thông tin user và technical context. Job ghi các bảng rồi gọi `unpersist()` để giải phóng cache. Lý do là cùng input được dùng cho nhiều hành động ghi; nếu không giữ dữ liệu trung gian, Spark có thể đọc và tính lại nguồn cho từng output. `persist()` được tính lười: dữ liệu được lưu khi action đầu tiên chạy, rồi các action sau có thể dùng lại những partition còn trong cache. Đây là tái sử dụng trong lúc chạy, không phải bản sao bền của nguồn; chọn storage level theo dung lượng, và bỏ persist khi đã ghi xong. Xem tài liệu [Spark `DataFrame.persist`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html).

Với PostgreSQL, **`INSERT INTO ... SELECT`** lấy các dòng từ query rồi thêm vào bảng đích đã tồn tại. Sách dùng `SELECT DISTINCT` để loại các dòng context trùng khi tách từ bảng lớn. **`CREATE TABLE AS SELECT` (CTAS)** tạo bảng mới từ kết quả query, phù hợp khi đích chưa có. CTAS chỉ chạy query để điền bảng tại thời điểm tạo; bảng mới không tự cập nhật khi nguồn đổi, khác với view chạy lại query khi được đọc. Cú pháp đầy đủ của ví dụ trong sách bị cắt, nên đây là khung minh họa chứ không phải bản chép nguyên văn:

```sql
INSERT INTO visit_technical (visit_id, browser, browser_version)
SELECT DISTINCT visit_id,
       context->'technical'->>'browser',
       context->'technical'->>'browser_version'
FROM visits_all;
```

`DISTINCT` chỉ gộp các dòng có cùng toàn bộ giá trị được chọn; nó không bảo đảm mỗi `visit_id` chỉ còn một dòng nếu context thật sự thay đổi trong một lượt. Hãy xác nhận quy tắc nghiệp vụ và ràng buộc khóa trước khi dùng bảng tách làm nguồn dữ liệu đáng tin cậy. Xem tài liệu PostgreSQL về [`INSERT`](https://www.postgresql.org/docs/18/sql-insert.html) và [`CREATE TABLE AS`](https://www.postgresql.org/docs/18/sql-createtableas.html).

Đừng nhầm vertical partitioning của Chương 8 với mẫu **Vertical Partitioner** trong phần bảo mật ở Chương 7. Chương 8 nói về layout lưu trữ và cách tách nhóm thuộc tính; mẫu ở Chương 7 tách dữ liệu để thực hiện mục tiêu bảo mật. Cả hai có thể tạo các phần dữ liệu riêng, nhưng mục đích và bảo đảm khác nhau: đặt cột ở file hoặc bảng khác nhau tự nó không thay thế xác thực, phân quyền hay mã hóa. Cũng đừng nhầm vertical partitioning với **sharding**: vertical partitioning chia cột, còn sharding phân phối phần dữ liệu qua shard hoặc máy.
## 6. Bucket gom nhiều giá trị khóa vào một số nhóm hữu hạn

Trong tình huống của sách, một thuộc tính ID có cardinality cao xuất hiện trong phần lớn truy vấn — kịch bản nêu 80% thao tác — nhưng tạo partition riêng cho từng ID có thể làm số partition phình đến giới hạn metadata của kho. Bucket giải bài toán bằng cách **đưa nhiều giá trị khóa vào một số nhóm dữ liệu cố định**. Nếu dataset đã có partition theo ngày, bucket key có thể là một lớp gom nhóm thứ hai bên trong mỗi partition; trước hết phải xác định khóa nào thật sự xuất hiện trong predicate thường dùng.

Ta có thể tính bucket bằng hàm băm:

~~~text
bucket(customer_id) = hash(customer_id) mod N
~~~

Khi đó nhiều khách hàng dùng chung một nhóm trong số `N` bucket. Trong ví dụ phần sau, `N = 4` chỉ là con số minh họa. Không giống partition theo khách hàng, mỗi giá trị không tạo một thư mục riêng. Nếu query biết `customer_id`, engine có thể áp dụng cùng quy tắc băm để xác định bucket cần đọc rồi loại các bucket khác trong vùng partition đã chọn. Vì hai khóa khác nhau có thể băm vào cùng bucket, engine vẫn cần kiểm tra record bên trong.

Bucket hữu ích nhất khi writer và reader thống nhất cách tính, cùng số bucket và cùng khóa. Hai bảng được bucket tương thích có thể đặt các khóa tương ứng gần nhau, giúp một số engine thực hiện join với ít trao đổi mạng hơn. Điều này thường đòi hỏi layout tương thích ở cả hai phía và join đúng các khóa đã bucket; query planner vẫn phải nhận ra và chọn tối ưu đó. Đây là cơ hội của engine, không phải bảo đảm mọi join sẽ bỏ shuffle. Spark `bucketBy` áp dụng cho file-based data source khi ghi bảng bằng `saveAsTable`, và hàm băm của Spark không tương thích với bucketing của Hive; đừng chỉ nhìn thấy cùng tên bucket rồi giả định layout giống nhau. Xem [Spark `DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html) và [Spark SQL storage partition join](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html#storage-partition-join).

Trong một phép tổng hợp phân tán như `GROUP BY customer_id`, các dòng của cùng khách có thể đang nằm ở nhiều worker. Hệ thống thường gửi chúng tới worker được chọn từ khóa để các dòng cùng khách gặp nhau; lần gửi đó là một **shuffle** và có thể tốn mạng. Nếu mỗi worker gộp trước các dòng nó đang giữ, rồi chỉ gửi subtotal, lượng dữ liệu truyền đi có thể giảm. Layout bucket tương thích đôi khi giúp phép join hoặc tổng hợp cần ít trao đổi hơn, nhưng điều đó phụ thuộc cách engine phân phối dữ liệu và không loại được chi phí do khóa lệch.

Một kho MPP như Amazon Redshift cũng phân phối dòng theo khóa để dữ liệu cần join có thể nằm cùng node, nhưng đó là distribution của các node trong cluster, không phải thư mục bucket trong object storage. `DISTKEY` đặt các giá trị bằng nhau lên cùng slice; `DISTSTYLE ALL` sao chép cả bảng sang mọi node, thường chỉ hợp lý với bảng tham chiếu ít thay đổi vì tăng dung lượng và công ghi. Redshift còn có `AUTO`, có thể đổi layout khi kích thước bảng thay đổi. Đừng coi `DISTKEY`, bucket file và partition thư mục là cùng một cơ chế; hãy kiểm tra query plan và workload thực tế.

Khi phép gộp xử lý key theo nhóm, nếu đầu vào đã được chia nhất quán để mọi record cùng key ở cùng partition thì task có thể aggregate tại chỗ thay vì shuffle lần nữa. Điều kiện đó thuộc hợp đồng phân phối giữa producer và consumer, không tự xuất hiện chỉ vì bảng có bucket; bài [Windows và kết quả đến muộn](/vi/notes/messaging/windows-aggregation-and-late-results/) giải thích Local Aggregator và giới hạn của cách này.

Kafka: The Definitive Guide minh họa phép tính nhiều pha cho top 10 cổ phiếu: mỗi partition rút gọn trade thành tổng lời/lỗ theo mã, rồi chỉ gửi các tổng nhỏ qua repartition tới pha toàn cục. Điều này giảm lượng dữ liệu qua network nhưng không làm shuffle miễn phí; pha cuối với một partition có thể thành nút cổ chai. Đây là cùng nguyên tắc với local aggregate ở đây: gom sớm chỉ khi partial result còn kết hợp chính xác được, rồi chọn số partition theo volume và mức song song cần thiết.

Số bucket là một quyết định cần dựa vào lượng dữ liệu, độ phân biệt của khóa, cỡ file và cách engine lập kế hoạch. Quá ít bucket tạo nhóm lớn, khó loại bỏ nhiều. Quá nhiều bucket lại tái tạo vấn đề file nhỏ và metadata lớn. Đổi khóa hoặc số bucket sau này có thể cần ghi lại dữ liệu.

Bucket và partition cũng khác nhau ở mức độ tách dữ liệu. Partition thường chia theo từng giá trị của khóa có cardinality phù hợp. Bucket ánh xạ nhiều giá trị khóa vào số nhóm cố định; vì có thể xảy ra va chạm, bucket giúp giảm vùng tìm kiếm chứ không chứng minh record duy nhất nằm trong một bucket riêng.

### Đổi cách chia bucket có thể cần ghi lại dữ liệu

Bucket cần một cấu hình mà bên ghi và bên đọc cùng hiểu: cột khóa, số bucket và thuật toán băm. Trong mô hình file của sách, đổi khóa hoặc số bucket khiến file cũ vẫn được xếp theo quy tắc cũ; muốn toàn bộ dữ liệu theo layout mới thường phải tái ghi hoặc backfill. Chọn số bucket cũng là dự đoán: nếu chỉ nhìn dung lượng hôm nay, nhóm có thể quá lớn khi dữ liệu tăng; nếu dành quá nhiều chỗ cho tăng trưởng giả định, writer có thể tạo nhiều bucket hoặc file nhỏ hơn mức cần thiết. Hãy chọn theo quy mô, độ lệch khóa, cỡ file và predicate thực tế, rồi kiểm tra số file, lượng dữ liệu mỗi bucket và số bucket query thật sự bỏ được.

### Athena đọc layout bucket có sẵn; Spark có thể ghi layout đó

Ví dụ sách khai báo trong Athena một bảng đã được lưu theo bucket, dùng `CLUSTERED BY (user_id) INTO 50 BUCKETS` và đặt `bucketing_format` là `spark`. Khai báo này giúp Athena diễn giải và chọn các file phù hợp; Athena không tự biến các file chưa được bucket thành dữ liệu bucketed. Tài liệu Athena hiện hành cũng ghi rõ `INSERT INTO` không hỗ trợ bảng bucketed. Ở phía ghi, sách minh họa Spark `bucketBy(50, 'user_id')`; phần gọi lưu bảng trong hình bị cắt, nên không chép lại thành một lệnh hoàn chỉnh. Cú pháp Spark và cách Athena đọc file phải dùng cùng định dạng bucket. Xem tài liệu [Athena về bucketing](https://docs.aws.amazon.com/athena/latest/ug/ctas-partitioning-and-bucketing-what-is-bucketing.html), giới hạn [Athena `INSERT INTO`](https://docs.aws.amazon.com/athena/latest/ug/insert-into.html) và [Spark `DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html).

## 7. Sort sắp dữ liệu để bỏ qua block không liên quan

Bucket gom các giá trị khóa vào nhóm; **Sorter** dùng một ý khác: sắp các dòng để những giá trị gần nhau có thể nằm trong cùng file hoặc block. Bài toán trong sách bắt đầu từ các bảng theo tuần: chúng giúp công việc bảo trì hằng ngày nhẹ hơn nhờ Fast Metadata Cleaner, nhưng chưa làm query đọc ít dữ liệu hơn. Nếu người dùng thường lọc hoặc sắp theo `event_time`, đặt dữ liệu theo cột ấy có thể giảm lượng cần đọc. Engine chỉ tận dụng được lợi ích khi metadata hoặc layout vật lý cho phép loại vùng không phù hợp.

Khóa sort tổng hợp có thứ tự. Với `(customer_id, order_time)`, dữ liệu được xếp theo khách hàng trước, rồi theo thời gian bên trong từng khách. Query lọc khách hàng và khoảng thời gian có thể đi theo thứ tự đó. Query chỉ lọc `order_time` có thể vẫn phải xét nhiều block vì nó bỏ qua cột dẫn đầu. BigQuery mô tả điều này với clustered columns: thứ tự cột khai báo ảnh hưởng khả năng block pruning trong [tài liệu của họ](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables).

Hình 8-6 cho thấy khóa `(visit_time, page)` bằng một bảng nhỏ:

| Predicate | Dữ liệu phải xem xét |
| --- | --- |
| `visit_time = '2024-05-01' AND page = 'home.html'` | Có thể thu hẹp theo cột dẫn đầu `visit_time`, rồi kiểm tra `page` trong vùng đó. |
| `page = 'home.html'` | Không có giá trị của `visit_time`, nên `page` nằm sau không tạo một đoạn liền để nhảy thẳng tới; engine có thể phải xét phần lớn dữ liệu. |

Điểm mấu chốt không phải “query có nhắc tới một sort column”, mà là query có thể đi theo tiền tố của thứ tự đã chọn hay không. Hình minh họa cho thấy lọc cả thời gian và trang đọc ít hơn lọc riêng `page`.

Ví dụ BigQuery trong sách kết hợp partition theo ngày với clustered columns:

```sql
CREATE TABLE `dedp.visits.raw_visits`
PARTITION BY DATE(event_time)
CLUSTER BY visit_id, page
```

Layout này phù hợp hơn với query lọc theo `visit_id` rồi `page`; chỉ lọc `page` bỏ qua khóa dẫn đầu và có thể không prune được nhiều block. Bảng clustered của BigQuery tự duy trì cách sắp trong storage blocks theo cách riêng của dịch vụ; đừng suy ra mọi engine có cùng cú pháp hay cách viết dữ liệu.

Hình 8-4 cho thấy metadata min/max giúp quyết định ở cấp file. File A chứa `visit_time` từ `2022-05-01T04:00` đến `2024-05-01T00:03`; File B từ `2023-05-01T10:40` đến `2024-05-01T11:00`. Predicate nằm ngoài khoảng File B thì engine biết file đó không thể chứa kết quả và có thể bỏ qua trước khi đọc nội dung. Hai khoảng đang hiển thị có phần giao nhau; timestamp trong vùng giao không đủ để loại một file nào. Khoảng min/max là bằng chứng để bỏ vùng chắc chắn không khớp, không phải index chỉ đúng từng dòng.

Sắp trước giúp đường đọc nhưng khiến đường ghi tốn công. Việc sort có thể không hoàn tất ngay khi dữ liệu mới được ghi, tạo các segment chưa sắp mà chưa hưởng đầy đủ lợi ích. Có thể sort trong job ghi, nhưng thời gian chạy của job sẽ tăng; nếu chạy riêng sau đó, query có thể gặp cả file đã sắp lẫn file mới chưa sắp cho tới khi tác vụ hoàn tất. Đổi sort key sau khi tạo bảng cũng có thể yêu cầu sắp lại toàn bộ bảng; với bảng lớn, I/O, compute và thời gian tổ chức lại có thể đáng kể.

Với nhiều khóa lọc, thứ tự từ điển không phải lúc nào cũng đặt các điểm gần nhau ở mọi chiều cạnh nhau. Hình 8-5 dùng `X = 0 OR Y = 0`: thứ tự từ điển đọc 9 block, còn bố trí Z-order trong hình đọc 7. Z-order dùng đường cong để đặt các điểm gần nhau trong không gian nhiều chiều ở gần nhau hơn trên đĩa. Predicate có thể loại một số block nằm ngoài vùng cần tìm. Đây là số đếm trong hình, không phải cam kết Z-order luôn đọc ít block hơn cho mọi dữ liệu và workload; sách cũng không đi sâu thuật toán của đường cong.

Sách phân loại Z-order vào Sorter dù nhiều nơi gọi nó là clustering: ở đây clustering nói về việc đặt record liên quan gần nhau, còn cơ chế được mô tả là sắp xếp lại dữ liệu trên đĩa. Sách cũng nêu Redshift interleaved sort keys và clustered tables của BigQuery, Snowflake. Các sản phẩm khác nhau về API, thứ tự cột và cách duy trì layout. Ví dụ Delta Lake minh họa compaction để ghi lại file theo Z-order, nhưng mã trong sách bị cắt ở cuối dòng nên không dựng lại cả lệnh. Trong tích hợp Spark, tài liệu Apache Iceberg hiện cũng mô tả `rewrite_data_files` với `sort_order => zorder(...)`; đây là khả năng của procedure cụ thể, không phải cú pháp chung cho mọi engine hoặc catalog. Tài liệu Databricks hiện khuyên dùng liquid clustering cho bảng mới và không kết hợp nó với Z-order. Hãy kiểm tra tài liệu đúng engine và phiên bản: [Iceberg Spark `rewrite_data_files`](https://iceberg.apache.org/docs/latest/spark-procedures/#rewrite_data_files), [Iceberg sort orders](https://iceberg.apache.org/spec/), [Delta Lake Z-order](https://docs.delta.io/optimizations-oss/), [Databricks data skipping/Z-order](https://docs.databricks.com/aws/en/tables/data-skipping), [Databricks liquid clustering](https://docs.databricks.com/aws/en/tables/clustering), [Redshift interleaved sort keys](https://docs.aws.amazon.com/redshift/latest/dg/t_Sorting_data-interleaved.html), [BigQuery clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables) và [Snowflake clustering keys](https://docs.snowflake.com/en/user-guide/tables-clustering-keys).

## 8. Metadata giúp loại file trước khi đọc nội dung

Mẫu **Metadata Enhancer** giải quyết tình huống partition đã giúp batch chạy nhanh hơn nhưng một nhóm analyst chỉ cần ít dòng trong một partition lớn. Nếu query tải cả partition rồi mới lọc, ta trả chi phí đọc và xử lý dữ liệu không cần. Metadata cho phép đổi thứ tự: xem tóm tắt trước, loại file không thể khớp, rồi mới đọc các file còn lại.

```text
predicate của query
        ↓
đọc metadata của file/row group
        ↓
bỏ vùng chắc chắn không thể khớp
        ↓
đọc column chunk cần thiết và kiểm tra các dòng
```

Với Parquet, mỗi file columnar có footer chứa metadata để reader tìm schema, row group và column chunk; file cũng có thể lưu statistics theo file hoặc column chunk. Hình 8-7 minh họa cột `age` với các giá trị `19, 24, 50, 33, 38, 39, 40` và footer có `min=19`, `max=50`, `nulls=0`. Query `age > 50` có thể bỏ file vì không tồn tại giá trị lớn hơn 50 trong khoảng được ghi nhận. Nhưng predicate `age = 25` nằm trong khoảng min/max nên metadata không chứng minh file có giá trị ấy hay không; reader vẫn phải xem dữ liệu. Footer nhỏ hơn các data block, nhưng engine vẫn phải đọc footer của các file để biết file nào đáng giữ lại. Parquet còn định nghĩa page index tùy chọn để bỏ qua page bên trong column chunk khi reader và writer hỗ trợ.

Quá trình này gọi là **data skipping** hoặc pruning theo metadata. Nó khác với lọc từng dòng sau khi đã đọc: metadata chỉ giúp loại vùng chắc chắn không thể tạo kết quả. Nếu các giá trị trong block bị xáo trộn và min/max bao phủ gần hết miền, engine vẫn phải đọc nhiều. Statistics cũng không thay thế các cột mà query cần trả về.

Metadata không miễn phí. Với file columnar, writer phải tính và lưu các thống kê đã cấu hình; ở phía đọc, engine vẫn phải mở footer để biết vùng nào đáng giữ. Với database quan hệ và data warehouse, planner dùng thống kê riêng để ước lượng số dòng và chọn kế hoạch. Một số hệ tự cập nhật theo ngưỡng số dòng đã thay đổi, vì vậy nhiều thay đổi nhỏ có thể tích lại mà chưa kích hoạt refresh. Khi thống kê không còn sát dữ liệu, người vận hành có thể chạy lệnh cập nhật như `ANALYZE`; PostgreSQL dùng lệnh [ANALYZE](https://www.postgresql.org/docs/18/sql-analyze.html). Việc tạo lại thống kê phải đọc dữ liệu và có thể tạo thêm tải tạm thời. Cú pháp và chính sách tự cập nhật phụ thuộc database.


Ví dụ Parquet trong sách cho thấy cả lúc ghi lẫn lúc kiểm tra thống kê. Spark ghi file Parquet và tạo statistics bên dưới; công cụ `parquet-tools meta` được dùng để xem footer. Ở phần output nhìn thấy của Example 8-15 có một row group, 5.000 giá trị, `NullCount = 0`, min/max cho cột định danh và codec `SNAPPY`. Caption gọi cột là `login`, còn `PathInSchema` trong đoạn output nhìn thấy là `Id`; vì vậy không nên gán nhầm dữ liệu ví dụ thành một lược đồ nhất quán hơn phần nguồn thực sự thể hiện. Hai dòng lệnh và JSON trong hình bị cắt, nên bài chỉ giải thích tác dụng, không dựng lại phần còn thiếu.

Example 8-16 cho thấy Delta Lake thêm statistics vào commit log: metadata commit báo 1 file, 6.100 dòng và 50.437 byte; action `add` có `numRecords`, `minValues`, `maxValues` và `nullCount` theo cột. Đây là một lớp thống kê trên metadata Parquet, không phải nội dung hàng được lưu lặp lại trong log. JSON bị cắt theo chiều ngang và chiều dọc; các trường hiển thị đủ để hiểu cấu trúc, nhưng không khôi phục phần bị khuất.

Các table format có thể đặt thêm lớp metadata lên trên footer của file. Sách nêu Delta Lake, Iceberg và Hudi, nhưng cách thu thập không giống nhau: tài liệu Delta Lake mô tả việc tự thu thập min/max khi ghi; Iceberg cho phép chọn mức metrics lưu như `counts`, bounds rút gọn, đầy đủ hoặc không lưu; Hudi dùng metadata table và column-stats index cho pruning, nên cần bật/chọn index theo cấu hình. Vì vậy, đừng giả định chỉ cần chọn Parquet hay một table format là mọi thống kê luôn có sẵn cho mọi cột. Kiểm tra file stats, metadata commit và thiết lập của engine đang dùng: [Parquet page index](https://parquet.apache.org/docs/file-format/pageindex/), [Delta Lake data skipping](https://docs.delta.io/optimizations-oss/), [Iceberg metrics configuration](https://iceberg.apache.org/docs/latest/configuration/) và [Hudi metadata table](https://hudi.apache.org/docs/metadata/) và [metadata indexing](https://hudi.apache.org/docs/metadata_indexing/).

Định dạng file và table format có vai trò khác nhau. Parquet mô tả cách file chứa row group, column chunk và metadata; table format như Iceberg theo dõi file nào tạo nên một snapshot/bảng. Catalog giúp tìm bảng và metadata của bảng. Query engine đọc catalog, chọn snapshot/file rồi thực thi scan. Đặc tả [Parquet file format](https://parquet.apache.org/docs/file-format/) mô tả metadata trỏ đến các column chunk; đặc tả [Iceberg](https://iceberg.apache.org/spec/) mô tả snapshot và manifest. Đừng kết luận rằng chỉ vì một file là Parquet thì nó đã là một bảng có giao dịch hay snapshot.


Có hai nhóm metadata cần tách bạch. **Min/max theo file hoặc block** có thể giúp bỏ vùng dữ liệu không thể chứa kết quả. **Thống kê ở mức bảng/cột** như số dòng hay số giá trị phân biệt giúp query planner ước lượng cardinality và chọn thứ tự join hoặc access path; nó không nhất thiết loại file ngay từ đầu. Khi thống kê lệch so với thực tế, một engine quan hệ có thể cần làm mới thống kê bằng thao tác tương tự `ANALYZE` để planner ước lượng tốt hơn. Thao tác tạo lại thống kê cũng phải đọc dữ liệu và có chi phí.

Columnar format còn có thể lưu từ điển và mã giá trị để giảm số byte lặp lại. Ví dụ, thay vì ghi chuỗi `paid` ở hàng triệu dòng, file có thể gán `paid → 0` trong một từ điển cục bộ rồi ghi mã nhỏ ở data page. Nếu số giá trị phân biệt tăng cao, từ điển có thể lớn đến mức không còn lợi; định dạng có thể dùng cách mã hóa khác. **Encoding** biến các giá trị thành biểu diễn gọn hoặc dễ xử lý; **compression** tiếp tục rút gọn byte theo mẫu của dữ liệu. Chúng tác động đến dung lượng và I/O, nhưng có thể cần CPU để mã hóa/giải mã. Xem bài [lưu trữ phân tích theo cột](/vi/notes/database/analytical-data-models-and-columnar-execution/) để theo dõi sâu hơn cách row group, column chunk và query execution dùng các biểu diễn này.
## 9. Manifest tránh phải liệt kê lại hàng nghìn file

Trên object storage, “đọc mọi file dưới đường dẫn này” thường có nghĩa là gọi API liệt kê nhiều lần theo từng trang kết quả. Với hàng nghìn hoặc hàng triệu file, reader phải chờ những request ấy trước khi lên kế hoạch đọc dữ liệu. Việc song song hóa listing có thể rút ngắn thời gian, nhưng vẫn để mỗi reader tự khám phá lại cùng một tập file.

**Manifest** là metadata cho biết một dataset hoặc một lần nạp gồm những file nào. Nó không chứa bản sao nội dung của các file. Với một table format có transaction, luồng đọc khái quát là:

```text
writer ghi file dữ liệu
        ↓
commit công bố snapshot và metadata chỉ ra các file đang thuộc snapshot đó
        ↓
reader đọc metadata của snapshot, lọc file bằng partition/statistics
        ↓
reader mở những file còn phù hợp
```

Điểm mấu chốt là reader bắt đầu từ một phiên bản đã được commit, thay vì đoán file nào trong thư mục là dữ liệu hợp lệ. Manifest giúp bỏ bước liệt kê thư mục; nó không bỏ bước đọc metadata, lập kế hoạch hay mở các file thực sự cần dùng.

Các table format cùng giải quyết bài toán này nhưng không dùng một cấu trúc giống hệt nhau. Delta Lake dùng transaction log để xác định trạng thái bảng; khi engine khác không đọc transaction log, ta có thể tạo symlink manifest để trỏ tới các file của snapshot. Manifest ngoài này phải được cập nhật sau khi bảng đổi. Delta Lake cảnh báo các lần ghi đồng thời có thể làm manifest tự cập nhật không trỏ tới snapshot mới nhất, nên hãy chọn cách cập nhật theo mức nhất quán cần có ([tài liệu Delta Lake](https://docs.delta.io/presto-integration/)). Iceberg đi qua snapshot rồi tới manifest list hoặc root manifest và các manifest liệt kê file dữ liệu/xóa cùng partition và metrics ([đặc tả Iceberg](https://iceberg.apache.org/spec/)). Hudi 1.2.1 có thể duy trì file index trong metadata table để reader lấy danh sách mà không phải gọi filesystem listing đệ quy ([Hudi metadata table](https://hudi.apache.org/docs/metadata/)). Đây là những cách triển khai liên quan, không phải một giao thức có thể thay thế lẫn nhau.

Manifest cũng có thể là một tệp đầu vào do pipeline tạo riêng cho một batch. Khi nhiều consumer cùng đọc một dataset, một manifest được công bố sẵn có thể giúp mỗi reader tránh tự list lại object store; đổi lại, producer phải giữ tập file khớp với phiên bản dữ liệu mà consumer cần. Amazon Redshift `COPY` nhận manifest để nạp đúng các object được liệt kê; Google Storage Transfer Service nhận danh sách file/object. BigQuery có thể diễn giải URI là newline-delimited manifest thay vì tự mở rộng bằng cách list object. Với external table, mỗi dòng manifest trỏ tới một file; wildcard không được hỗ trợ và các file dữ liệu được tham chiếu phải cùng bucket với manifest ([Redshift](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html), [Storage Transfer Service](https://docs.cloud.google.com/storage-transfer/docs/manifest), [quy tắc manifest external table của BigQuery](https://docs.cloud.google.com/bigquery/docs/tables)). Mỗi sản phẩm có định dạng và hợp đồng riêng, vì vậy không thể dùng tùy ý một manifest của hệ thống này ở hệ thống khác.

Ví dụ Redshift ở cuối trang 557 tiếp tục sang trang 558: mỗi phần tử trong `entries` nêu URL đầy đủ của object và `mandatory: true`. Với `COPY`, cờ này yêu cầu báo lỗi nếu một file được liệt kê không tồn tại; mặc định `mandatory` là `false`, nhưng `COPY` vẫn dừng nếu không tìm thấy file nào. Cờ này giúp batch không âm thầm thiếu một file bắt buộc, còn việc retry có ghi trùng vào bảng đích hay không là một hợp đồng riêng ([Redshift manifest](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html)).
Một manifest cố định tập file đầu vào của batch. Nếu lần chạy lỗi rồi retry cùng manifest, retry sẽ không vô tình hút thêm file mới xuất hiện sau lần đầu. Nhưng tập đầu vào ổn định chưa đủ để bảo đảm ghi đích chỉ xảy ra một lần: nếu retry append lại cùng file, bản ghi vẫn có thể bị nhân đôi. Muốn xử lý lặp an toàn, cần thêm khóa batch, deduplication, transaction hoặc cách thay thế partition phù hợp với sink.

Bản kê cũng có chi phí vòng đời. Nhiều file nhỏ và job streaming liên tục có thể làm manifest/log tăng lên đến hàng gigabyte; reader khi ấy lại phải đọc và xử lý quá nhiều metadata. Cần theo dõi số file, kích thước manifest, thời gian lập kế hoạch và thời hạn giữ snapshot. Có thể cần compaction, gộp metadata hoặc retention, nhưng chỉ xóa mục cũ khi chắc rằng reader không còn cần snapshot hay file đó. Sách nhắc sự cố metadata log của Spark Structured Streaming; SPARK-27188 bổ sung tùy chọn retention cho file sink và được đánh dấu fixed từ Spark 3.1.0, chứ không biến mọi loại manifest thành vô hạn miễn phí ([SPARK-27188](https://issues.apache.org/jira/browse/SPARK-27188)).

Vì vậy, manifest đổi chi phí “mỗi reader tự tìm file” thành chi phí “writer duy trì danh sách có tính nhất quán”. Khi đánh giá, hãy đo cả request listing đã giảm lẫn độ trễ lập kế hoạch, kích thước metadata và công việc dọn dẹp.
## 10. Materialize kết quả khi tính lại luôn quá đắt

Một view thông thường lưu định nghĩa query; mỗi lần consumer đọc, engine có thể phải chạy lại phần query bên dưới. Nếu cần ghép nhiều bảng đã partition, lọc ba tuần dữ liệu, thực hiện shuffle và CPU-intensive transformations, rồi lặp lại cùng phép tính cho nhiều người dùng, chi phí lặp lại có thể lớn. Dataset Materializer lưu trước kết quả đó để nhiều lần đọc không phải dựng lại từ đầu.

Quy trình bắt đầu bằng việc tìm đúng tập dữ liệu và phép tính thường được dùng lại. Sau đó viết query tạo kết quả — có thể là `SELECT`, hoặc ghép nhiều nguồn bằng `UNION` hay `JOIN` — rồi lưu nó thành **materialized view** do database quản lý hoặc thành **table** do pipeline của ta quản lý.

| Cách đọc | Điều được lưu | Ai chịu trách nhiệm cập nhật |
| --- | --- | --- |
| View thông thường | Định nghĩa query | Database chạy query khi view được đọc |
| Materialized view | Kết quả đã tính | Database có thể hỗ trợ refresh thủ công hoặc tự động, theo khả năng của sản phẩm |
| Table dẫn xuất | Kết quả đã ghi thành bảng | Pipeline hoặc người vận hành thiết kế lịch, phạm vi refresh và xử lý lỗi |

Khác biệt thực tế nằm ở refresh và quyền kiểm soát. Một table do ta quản lý có thể tiếp tục dùng partition, bucket hoặc sort theo workload, nhưng ta cũng phải lo cập nhật và công bố dữ liệu đúng. Materialized view có thể tiện hơn vì database quản lý một phần vòng đời, song thời điểm chạy, kiểu refresh và các query được hỗ trợ không đồng nhất. Đừng hiểu “automatic” là “chạy ngay khi bảng nguồn đổi”.

Refresh toàn bộ thường phải chạy lại query tạo kết quả. Nếu query nặng, lần refresh có thể chiếm CPU, I/O và dung lượng xử lý mà những query thông thường cũng cần. Vì vậy, cần chọn tần suất dựa trên độ mới consumer chấp nhận, thời gian refresh và tải của database, rồi đo cả chi phí đọc lẫn chi phí duy trì kết quả.

Materialize còn đổi compute lấy storage. Nếu không đủ dung lượng hoặc không đáng lưu mọi kết quả, có thể chỉ lưu phần được đọc lặp lại nhiều và tốn kém; phần còn lại vẫn là view hoặc kết quả có thể tính lại. Mixed implementation giảm lượng dữ liệu phải lưu, nhưng khiến query cuối có thể phải ghép phần đã lưu với phần tính trực tiếp. Hãy đo cả dung lượng tăng thêm, chi phí refresh và độ trễ query trước khi quyết định materialize toàn bộ.

Refresh tăng dần chỉ đúng khi database có thể nhận ra phần thay đổi và cập nhật kết quả tương ứng. Nó phù hợp tự nhiên với nguồn append-only mà lịch sử không bị sửa; nếu có update/delete, join thay đổi hoặc phép toán ngoài tập hỗ trợ, một sản phẩm có thể phải chạy lại toàn bộ, tạm không dùng kết quả cache, hoặc từ chối incremental refresh. BigQuery phân biệt incremental materialized view với các định nghĩa không incremental; thay đổi một số bảng nền khiến query quay về đọc nguồn. Databricks mô tả incremental refresh là best-effort và có thể full refresh nếu phép tính hay compute không đủ điều kiện. Kiểm tra khả năng cụ thể của query và phiên bản, đừng suy ra chỉ từ việc sản phẩm “có incremental refresh”.

Lịch tự động cũng là một chính sách độ mới, không phải cam kết thời gian thực. Ví dụ sách nêu Redshift `AUTO REFRESH YES`; tài liệu Redshift nói thời điểm refresh phụ thuộc tài nguyên và workload. Bắt đầu từ patch P206, ta có thể đặt tần suất theo từng view bằng `AUTO REFRESH YES INTERVAL seconds`: tài liệu hiện tại nêu khoảng 60 giây đến 24 giờ, mặc định 300 giây; hệ thống chỉ chạy refresh khi view đã stale. Khoảng này quyết định thời điểm hệ thống thử khởi chạy, không hứa refresh sẽ hoàn tất trong khoảng đó. Trên Redshift provisioned ở CURRENT track từ patch P198 trở lên, tài liệu ghi rằng từ 27/02/2026 auto-refresh query chạy như user query thay vì background autonomic process; thay đổi này hiện chưa áp dụng cho Serverless. Vì vậy, hãy kiểm tra patch, track và loại deployment cụ thể. Với BigQuery, refresh chạy theo best-effort: tài liệu hiện tại đặt frequency cap mặc định không thường xuyên hơn 30 phút và nói hệ thống cố bắt đầu trong vòng 5 phút nếu lần refresh trước đã cách hơn 30 phút, nhưng đây vẫn là best-effort và không bảo đảm thời điểm bắt đầu hay hoàn tất. Dòng “every 15 minutes” trong Example 8-17 là cấu hình ví dụ; phần SQL trong sách bị cắt ngang, nên không khôi phục nguyên câu lệnh. Cú pháp hiện hành có thể đặt `refresh_interval_minutes = 15`, nhưng đây là giới hạn tần suất, không phải lịch chạy chính xác ([BigQuery refresh management](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage)).

Cách refresh cũng khác theo sản phẩm. PostgreSQL 18 `REFRESH MATERIALIZED VIEW` chạy lại query định nghĩa và thay toàn bộ nội dung đã lưu; lệnh này không tự tính phần delta. `CONCURRENTLY` có thể giữ cho reader tiếp tục đọc trong lúc refresh, nhưng yêu cầu view đã có dữ liệu và có unique index phù hợp; mỗi view chỉ có một refresh tại một thời điểm. Dùng khả năng đó đúng theo nhu cầu đọc/ghi thay vì coi mọi “manual refresh” là cùng một cơ chế ([PostgreSQL 18](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html)).

Sách minh họa incremental materialization bằng `insertion_time`: mỗi lần chỉ lấy dòng mới kể từ watermark lần chạy trước, nhóm theo `user_id` rồi đếm visit. `MERGE` cộng số đếm mới vào user đã có và tạo dòng cho user mới. Đây là kết hợp Incremental Loader với Merger. Ví dụ SQL trong sách bị cắt ở mép trang; luồng trên diễn tả ý tưởng chứ không chép lại câu lệnh thiếu. Để kết quả đúng khi retry, cập nhật bảng đích và tiến watermark phải được phối hợp như một batch có thể khôi phục. Nếu đã cộng count nhưng watermark chưa được ghi, retry có thể cộng lần hai; nếu watermark tiến trước khi kết quả bền vững, có thể bỏ sót dữ liệu. Hãy dùng transaction hoặc batch ID/idempotency key và giữ ranh giới xử lý ổn định. Cách cộng dồn chỉ đúng với dữ liệu append-only; nếu sửa/xóa lịch sử, phải tính phần điều chỉnh hoặc dựng lại kết quả. Với timestamp có thể trùng hoặc sự kiện đến muộn, cần khóa thứ tự/tie-breaker hoặc ingestion offset để ranh giới `>` không làm rơi hàng.

Kết quả đã materialize cũng là dữ liệu riêng cần quản lý. Nếu nhiều bảng nguồn có retention hoặc quyền khác nhau, quyền đọc bảng kết quả không nên vô tình mở rộng quyền tới cột hay nguồn mà người dùng không được phép xem. Hãy quyết định quyền, retention, độ mới tối đa và cách xử lý khi refresh thất bại; khi cần, dùng ranh giới truy cập như [Fine-Grained Accessor for Tables và quyền dữ liệu](/vi/notes/messaging/data-security-access-deletion-and-connectivity/).
## 11. Normalizer lưu mỗi sự thật ở nơi phù hợp

Hãy nhìn vào một lượt truy cập website. `visit_time` và `visited_page` thuộc về sự kiện truy cập, còn tên thiết bị, hệ điều hành và phiên bản thường mô tả cấu hình dùng chung cho nhiều lượt. Nếu chép các thông tin cấu hình vào mọi dòng visit, cùng một sự thật xuất hiện nhiều lần. Khi tên hệ điều hành đổi, ta phải tìm và sửa mọi dòng liên quan; bỏ sót một dòng sẽ khiến dữ liệu mâu thuẫn. **Normalizer** tách phần dữ liệu thuộc về từng thực thể để mỗi sự thật có một nơi sở hữu rõ ràng, rồi nối các phần bằng khóa khi cần đọc.

Ta có thể thiết kế theo ba bước. Trước hết, liệt kê các thực thể trong nghiệp vụ: chẳng hạn `visits`, `devices`, `browsers` và `link_referrals`. Kế đến, ghi thuộc tính mô tả mỗi thực thể; một browser có thể có tên và phiên bản. Cuối cùng, xác định quan hệ và phụ thuộc: mỗi visit dùng browser nào, browser đó chạy trên hệ điều hành nào. Quan hệ một-nhiều thường được biểu diễn bằng khóa ngoại ở phía nhiều; quan hệ nhiều-nhiều thường cần một bảng nối. Đây là mô hình của miền dữ liệu, nên phải kiểm tra cardinality với nghiệp vụ thật thay vì mặc định mọi browser chỉ chạy trên một hệ điều hành.

Trước khi tách bảng, cần biết một thuộc tính được xác định bởi thuộc tính nào. **Phụ thuộc hàm** `X → Y` có nghĩa là nếu hai dòng có cùng giá trị `X`, chúng phải có cùng giá trị `Y` theo quy tắc của miền dữ liệu. Khóa chính nhận diện một dòng; khóa ứng viên là bất kỳ tập thuộc tính tối thiểu nào cũng nhận diện được dòng; khóa ngoại nối dòng này với dòng khác. Các khóa và phụ thuộc đó giúp ta phát hiện dữ liệu nào đang được lưu nhầm chỗ.

Ba dạng chuẩn đầu tiên đặt ra các điều kiện khác nhau về cấu trúc bảng và phụ thuộc hàm. Chúng thường hữu ích cho bảng giao dịch ghi nhanh, nơi giảm dữ liệu lặp cũng giảm số chỗ cần cập nhật. Sách chọn ba dạng này làm phạm vi thực hành của mẫu Normalizer; các dạng chuẩn cao hơn cũng tồn tại.

**Dạng chuẩn thứ nhất (1NF).** Mỗi dòng cần được nhận diện duy nhất, và mỗi ô nên chứa một giá trị ở đúng mức ta muốn lọc, nối hoặc cập nhật. “Nguyên tử” phụ thuộc vào miền giá trị: một chuỗi địa chỉ có thể được xem là một thuộc tính nếu ta luôn xử lý cả chuỗi; danh sách bình luận thì không còn là một giá trị đơn nếu ta cần tìm, sửa hoặc xóa từng bình luận. Lưu chúng trong một cột `comments` dưới dạng danh sách khiến mỗi phần tử không có khóa và vòng đời riêng.

| Thiết kế chưa phù hợp | Vì sao vướng | Cách tách |
| --- | --- | --- |
| `games(name, comments[])` | Một dòng chứa nhiều bình luận; thêm hoặc tìm một bình luận phải thao tác bên trong danh sách. | `games(name, …)` và `game_comments(game_name, comment_no, comment)`; mỗi bình luận là một dòng và tham chiếu game bằng khóa ngoại. |

**Dạng chuẩn thứ hai (2NF).** Bảng đã ở 1NF, và mọi thuộc tính không khóa phải phụ thuộc vào toàn bộ mỗi khóa ứng viên ghép, không chỉ một phần của khóa. Nếu tất cả khóa ứng viên chỉ có một cột thì không có “một phần khóa” để gây phụ thuộc bộ phận, nên 2NF được thỏa sau 1NF.

Trong ví dụ của sách, khóa của lần phát hành game là `(name, platform)`, còn `release_year` phụ thuộc vào cả game lẫn platform. Nhưng `platform_language` chỉ phụ thuộc vào `platform`. Nếu để thuộc tính này cạnh mỗi lần phát hành, nó bị lặp trên nhiều game cùng nền tảng.

| Bảng đã tách | Khóa và dữ liệu |
| --- | --- |
| `platforms(platform, platform_language)` | `platform` là khóa chính; mỗi nền tảng có một ngôn ngữ trong ví dụ rút gọn của sách. |
| `game_releases(game_name, platform, release_year)` | Khóa chính `(game_name, platform)`; `platform` là khóa ngoại tới `platforms`. |

Giả định “mỗi platform có đúng một ngôn ngữ” chỉ phục vụ ví dụ này. Nếu một nền tảng hỗ trợ nhiều ngôn ngữ, ta cần quan hệ nhiều-nhiều như `platform_languages(platform, language)`, thay vì ghi đè một giá trị hoặc lặp danh sách trong ô.

**Dạng chuẩn thứ ba (3NF).** Một thuộc tính không khóa không nên phụ thuộc vào khóa thông qua một thuộc tính không khóa khác. Trong bảng `games(name, studio, studio_country)`, tên game xác định studio, còn studio xác định quốc gia; vì vậy `studio_country` phụ thuộc bắc cầu vào `name`. Ta tách `studios(studio_id, country)` và để `games(name, studio_id)` tham chiếu studio. Đổi quốc gia khi đó sửa một dòng ở nơi lưu thông tin studio. Nếu một game có nhiều studio, cần bảng nối `game_studios` thay vì đặt một `studio_id` duy nhất.

Mnemonic “khóa, toàn bộ khóa, và không gì ngoài khóa” giúp nhớ hướng đi, nhưng định nghĩa chính xác xét mọi khóa ứng viên và mọi phụ thuộc hàm. Một quan hệ ở 3NF khi với mỗi phụ thuộc hàm không tầm thường `X → A`, hoặc `X` là siêu khóa, hoặc `A` là thuộc tính khóa (nằm trong ít nhất một khóa ứng viên). Trong các ví dụ nhập môn ở đây, điều đó tương ứng với việc không lưu `studio_country` cạnh game nếu nó thực ra được xác định bởi studio.

Tách đúng bảng ngăn một số **bất thường dữ liệu**. Bất thường cập nhật xảy ra khi sửa studio ở một dòng nhưng quên các dòng khác. Bất thường chèn xảy ra nếu không thể lưu studio trước khi có game. Bất thường xóa xảy ra nếu xóa game cuối cùng vô tình làm mất luôn thông tin studio. Khóa chính, `UNIQUE`, `NOT NULL`, `CHECK` và khóa ngoại giúp cơ sở dữ liệu kiểm tra các quy tắc có thể diễn đạt được; [tài liệu PostgreSQL 18 về constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) mô tả cách các ràng buộc này bảo vệ dữ liệu. Chúng không tự quyết định nghiệp vụ nào là đúng: ta vẫn phải chọn đúng khóa, đúng quan hệ và đúng quy tắc lịch sử.

Chuẩn hóa cũng không có nghĩa là xóa mọi dữ liệu lặp bằng mọi giá. Nếu quốc gia studio thay đổi nhưng báo cáo cũ phải giữ quốc gia tại thời điểm phát hành, cập nhật một dòng `studios` sẽ làm mất lịch sử. Khi đó, cần xác định rõ thuộc tính là trạng thái hiện tại hay sự thật có hiệu lực theo thời gian, rồi lưu phiên bản hoặc khoảng hiệu lực thích hợp. Hãy đặt câu hỏi này trước khi quyết định cập nhật hay tạo bản ghi mới.

**Từ bảng giao dịch sang mô hình phân tích.** Kho phân tích thường tổ chức dữ liệu thành một **fact table** và nhiều **dimension table**. Fact là một quan sát hoặc sự kiện có thể phân tích, như một lượt truy cập hay một dòng đơn hàng; dimension bổ sung ngữ cảnh để lọc và nhóm, như ngày, browser, sản phẩm hoặc cửa hàng. Trước khi chọn cột, hãy viết grain: “mỗi dòng đại diện cho điều gì?” Ví dụ, fact có thể là một dòng cho mỗi visit hoặc một dòng cho mỗi sản phẩm trong đơn; hai lựa chọn tạo ra số đo và cách cộng gộp khác nhau. [Hướng dẫn star schema của Microsoft](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema) cũng nhấn mạnh grain của fact và vai trò dimension trong lọc/nhóm, còn fact dùng để tổng hợp.

Trong **star schema**, fact nối trực tiếp tới các dimension chứa các thuộc tính cần phân tích. Trong **snowflake schema** của Hình 8-8, một dimension lại nối tới các bảng mô tả nhỏ hơn: dimension ngày có thể tham chiếu tháng, rồi tháng tham chiếu quý. Cách tách này giảm việc lặp các mô tả của tháng hoặc quý, nhưng thêm bảng, khóa ngoại và tầng join. Star thường dễ truy vấn vì đường đi ngắn hơn; snowflake có thể hợp lý nếu các mô tả phân cấp được dùng chung hoặc cần quản lý nhất quán. Chọn theo grain, cách dữ liệu thay đổi, câu hỏi phân tích và chi phí join, không theo tên schema.

**Khi tính nhất quán làm truy vấn đắt hơn.** Mẫu Normalizer ưu tiên đặt mỗi sự thật ở một nơi nhất quán. Đổi lại, query cần ghép các bảng liên quan bằng `JOIN`; trong cụm phân tán, các worker có thể phải trao đổi dữ liệu để đưa những dòng cùng khóa về đúng chỗ. Hình 8-9 cho thấy một mô hình visit chuẩn hóa với tám bảng:

| Bảng | Thuộc tính / vai trò trong Figure 8-9 |
| --- | --- |
| `visits` | Sự kiện visit; khóa chính ghép gồm `(visit_id, pages_id, user_id, event_time)`. |
| `visits_contexts` | Ngữ cảnh như quảng cáo, browser, device, referral, IP và thời điểm kết nối; nối với visit bằng `visit_id`. |
| `browsers`, `devices` | Tên/phiên bản browser và loại/phiên bản thiết bị; lưu riêng vì nhiều visit có thể dùng chung các thực thể này. |
| `pages`, `page_categories` | Trang và nhóm trang; trang tham chiếu nhóm của nó. |
| `users`, `ads` | Thông tin người dùng và quảng cáo được tham chiếu từ visit/ngữ cảnh. |

`visits_contexts` không bị nhét vào `visits`, vì các trường ngữ cảnh có thể tạo nhóm lặp; browser và device cũng không bị chép vào mỗi visit vì chúng là thực thể dùng chung. Đây là cách sơ đồ áp dụng các phụ thuộc đã học vào một dataset cụ thể, không phải yêu cầu mọi hệ thống phải tạo đúng tám bảng này.

Example 8-23 dùng Spark và Delta Lake để dựng lại một visit đầy đủ: ghép ngữ cảnh với `ads`, `browsers`, `devices`; ghép sự kiện với ngữ cảnh, `users` và `pages`; rồi nối page với `page_categories`. Example 8-24 làm điều tương tự cho snowflake: ghép `dim_page` với nhóm trang, `dim_date` với tháng/quý, rồi nối các dimension đó vào `fact_visit`. Mã trong sách bị cắt ngang ở mép trang nên ta chỉ giữ đường đi của dữ liệu, không dựng lại các câu lệnh bị thiếu. Nhiều join làm mô hình khó truy vấn hơn và có thể tăng shuffle, nhưng chi phí thật phụ thuộc kích thước, phân phối dữ liệu, kế hoạch của engine và việc các khóa có được đặt cùng nhau hay không.

Có hai cách giảm trao đổi giữa worker. Nếu engine hỗ trợ, đặt các bảng nhỏ cùng node hoặc cùng distribution key với bảng lớn để join có thể chạy cục bộ. Hoặc **broadcast** dimension nhỏ: gửi bản sao đến các worker để mỗi worker ghép tại chỗ, tránh phân phối lại bảng lớn. Nếu dimension lớn, hãy lọc sớm để thu nhỏ; sau đó mới cân nhắc tăng ngưỡng broadcast. Trong Spark, `spark.sql.autoBroadcastJoinThreshold` ảnh hưởng kích thước tự động broadcast; hint `BROADCAST` có thể được ưu tiên hơn ngưỡng nhưng không bảo đảm dùng được cho mọi loại join. Bản sao cũng tiêu thụ mạng và bộ nhớ ở các worker, nên phải kiểm tra kích thước thật và physical plan thay vì ép broadcast theo cảm tính ([Spark SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html)).

Một entity còn có thể thay đổi theo thời gian. Giá hiện tại của sản phẩm không trả lời được giá tại ngày của một đơn hàng cũ. Ta phải giữ các phiên bản cùng thời điểm hiệu lực rồi tra theo thời gian của sự kiện; đây là bài toán **slowly changing dimension (SCD)** mà mẫu Static Joiner đã giới thiệu. Bài [ghép stream và làm giàu dữ liệu theo lịch sử dimension](/vi/notes/messaging/stream-joins-enrichment-and-state/) giải thích thêm các kiểu SCD, khoảng hiệu lực và truy vấn theo thời điểm.

**Tự kiểm tra.** Bảng `game_releases` có khóa `(game_name, platform)` và lưu `platform_language`. Nếu cùng một platform xuất hiện trong mười dòng game, điều gì sẽ xảy ra khi ngôn ngữ của nó đổi?

`platform_language` phụ thuộc vào `platform`, không phụ thuộc vào toàn bộ cặp khóa. Ta phải sửa cả mười dòng và một lần bỏ sót có thể tạo hai giá trị khác nhau cho cùng platform. Chuyển thuộc tính sang `platforms` để mỗi platform chỉ được cập nhật tại một nơi; nếu thật sự có nhiều ngôn ngữ, mô hình chúng thành các dòng quan hệ riêng.


## 12. Denormalizer tạo read model cho câu hỏi lặp lại

Mô hình chuẩn hóa giúp mỗi sự thật có một nơi sở hữu rõ ràng, nhưng người đọc phải ghép các bảng để dựng lại câu trả lời. Điều đó ổn khi dữ liệu còn ít hoặc câu hỏi ít lặp lại. Trong ví dụ của sách, kho visit đã có tám bảng liên quan; khi dữ liệu tăng, 80% truy vấn phân tích cùng phải nối cả tám bảng. Đây là một workload cụ thể để cân nhắc **Denormalizer**, không phải ngưỡng phổ quát: hãy đo truy vấn và trao đổi mạng thực tế trước khi đổi mô hình.

Denormalizer giảm một số join bằng cách đặt các thuộc tính liên quan gần nhau trong cấu trúc được tối ưu cho việc đọc. Có hai cách chính:

| Cách biểu diễn | Truy vấn đọc thế nào? | Điều phải cân nhắc |
| --- | --- | --- |
| Cột phẳng | Chép thuộc tính cần dùng thành cột cấp cao nhất, chẳng hạn `user_name` hoặc `device_type`. | Dễ `SELECT`, nhưng cùng một tên có thể được lặp trên nhiều visit; cập nhật sẽ phải sửa nhiều dòng. |
| Cấu trúc lồng | Nhóm các trường liên quan vào một cột phức hợp như `STRUCT`. | Giữ nhóm dữ liệu cạnh nhau, nhưng reader phải truy cập trường con; cú pháp và hỗ trợ phụ thuộc engine. |

Table 8-4 minh họa One Big Table bằng cách đặt dữ liệu visit cùng các thuộc tính tham chiếu như user và device. Phần còn đọc được trong PDF gồm `visit_id`, `user_id`, `user_name`, `device_id` và phần đầu của một cột device tiếp theo; bảng bị cắt ngang nên không thể suy ra các trường hay giá trị bị khuất. Ví dụ này cho thấy tên tham chiếu có thể được đọc ngay từ dòng visit, nhưng vẫn phải giữ grain “một dòng cho một visit”.

Trong mô hình chiều, **star schema** nối fact trực tiếp tới các dimension. So với snowflake, các thuộc tính mô tả dimension con được đưa lên dimension cấp cao nhất, nên người đọc không phải nối thêm tầng bảng cho ngày–tháng–quý hoặc trang–danh mục. Hình 8-10 cho thấy một fact nối trực tiếp đến các dimension ở cùng một tầng. Việc giảm đường join có thể giảm dữ liệu phải trao đổi giữa worker; đây là lý do star thường tiện cho truy vấn, còn cách đặt dimension nào vẫn phải khớp với grain, câu hỏi và vòng đời dữ liệu.

**Chuẩn hóa và phi chuẩn hóa có thể cùng tồn tại.** Hình 8-11 của sách mô tả một luồng: dữ liệu visits, devices và users đi vào Snowflake schema builder; mô hình snowflake trở thành nguồn đầu vào cho One Big Table builder; analyst có thể đọc kết quả đã làm giàu ngữ cảnh. Cả mô hình chuẩn hóa lẫn bảng đọc đều có thể được công bố. Nếu người dùng chỉ cần kết quả cuối, có thể giữ snowflake làm mô hình tham chiếu nội bộ và chỉ mở read model. Như vậy, ta giữ nơi cập nhật có cấu trúc rõ ràng rồi tạo projection phục vụ truy vấn, thay vì buộc một bảng gánh cả ghi lẫn mọi kiểu đọc.

Tạo hai mô hình đồng nghĩa phải định nghĩa cách chúng được cập nhật. Sách gợi ý dùng các sequence design pattern ở Chương 6 để giữ chúng đồng bộ; bài [tổ chức thứ tự và điểm hội tụ của pipeline](/vi/notes/messaging/data-flow-sequence-fan-in-fan-out-and-orchestration/) giải thích cách đặt phụ thuộc, retry và điều kiện công bố output. Một workflow thành công không tự chứng minh read model đã cùng phiên bản với nguồn: cần nêu rõ nguồn nào đã được xử lý, phạm vi dữ liệu nào hoàn tất và reader được phép xem phiên bản nào.

Phi chuẩn hóa đổi tính nhất quán để lấy tốc độ đọc. Khi một tên user, tên thiết bị hoặc giá xuất hiện trong nhiều dòng, đổi một giá trị có thể đòi hỏi cập nhật nhiều bản sao thay vì một dòng trong mô hình chuẩn hóa. Nếu bảng là **snapshot** của dữ liệu tại một thời điểm xác định, không cần sửa snapshot cũ; tạo snapshot mới khi cần là một lựa chọn. Nếu bảng phải luôn phản ánh trạng thái hiện tại, hãy chấp nhận và đo chi phí cập nhật fan-out. Với dữ liệu lịch sử, phải xác định báo cáo dùng phiên bản hiện tại hay phiên bản đúng tại thời điểm visit; ghi đè hàng loạt có thể làm sai lịch sử.

Các bản sao cũng tốn dung lượng. Sách nêu **dictionary encoding** như một cách lưu giá trị lặp gọn hơn: thay vì chép một chuỗi dài ở mọi vị trí, ánh xạ từng giá trị sang mã ngắn, chẳng hạn `{1: "tên dài...", 2: "tên khác..."}`. Engine có thể tận dụng dictionary khi kiểm tra giá trị mà không đọc toàn bộ phần dữ liệu, nhưng đó là cơ hội tối ưu của định dạng và engine, không phải bảo đảm mọi query sẽ nhanh hơn. Trong Parquet, dictionary thuộc phạm vi một column chunk; khi dictionary quá lớn, writer có thể chuyển sang plain encoding. Vì vậy, dictionary giảm chi phí vật lý trong trường hợp phù hợp, nhưng không xóa các bản sao về mặt logic và không tự giải quyết việc đồng bộ hay lịch sử. Xem [định nghĩa dictionary encoding trong Parquet](https://parquet.apache.org/docs/file-format/data-pages/encodings/).

One Big Table chỉ hữu ích khi các trường trong đó cùng mô tả một grain nghiệp vụ. Nếu một dòng đại diện cho một visit, tên user, device và danh mục trang có thể là ngữ cảnh của visit. Nhưng ghép thêm danh sách đơn hàng cũ và màu yêu thích của user chỉ vì chúng cũng thuộc về user sẽ biến bảng thành một “túi dữ liệu” khó hiểu. Sách gợi ý thử đặt tên cho bảng: nếu phải nối nhiều ý bằng “và” hoặc “cùng với”, có thể ta đang trộn các miền không liên quan. Đây là tín hiệu để xem lại ranh giới, không phải phép thử thay thế cho nghiệp vụ và grain.

**Hai ví dụ trong sách cho thấy chi phí chuyển từ lúc đọc sang lúc tạo bảng.** Example 8-25 tạo `page_w_category` và `date_w_month_quarter`, ghép chúng vào `fact_visit`, rồi ghi ra One Big Table. Người đọc sau đó chỉ mở bảng đã tạo; chi phí join trả lúc xây bảng để nhiều reader dùng lại. Example 8-26 giữ các dimension page/date thành những bảng riêng và tạo fact chứa khóa của chúng; khi đọc, query lại nối fact với dimension. Cách star lưu nhiều bảng hơn và vẫn cần join lúc đọc, đổi lại cấu trúc dimension còn tách biệt. Listing Spark/Delta trong PDF bị cắt ngang; ở đây ta chỉ giữ luồng đọc–ghi và vị trí join nhìn thấy, không dựng lại code thiếu.

| Mô hình đọc | Chi phí chủ yếu | Khi cần xem xét |
| --- | --- | --- |
| One Big Table | Join và ghi trước; đọc sau đơn giản hơn. | Nhiều truy vấn lặp lại cùng đường đọc, grain của bảng rộng rõ ràng, và có quy trình tái tạo/cập nhật. |
| Star schema | Ghi/cập nhật các dimension riêng; query vẫn nối fact với dimension. | Muốn giữ mô hình chiều rõ ràng nhưng không muốn snowflake nhiều tầng. |
| Snowflake | Dữ liệu mô tả được tách sâu hơn; query thường có thêm tầng join. | Cần dùng chung phân cấp dimension hoặc quản lý các thực thể phân cấp ở nơi riêng. |

Bảng rộng không mặc nhiên tốt hơn. Trước khi tạo nó, hãy xác định một dòng đại diện cho điều gì, query nào sẽ đọc, bản sao được làm mới ra sao, reader nhìn thấy thời điểm dữ liệu nào và lịch sử nào phải giữ. Nếu một lần refresh chậm hoặc lỗi, cần công bố độ mới và cách chạy lại/backfill. Bài [materialized view và cập nhật tăng dần](/vi/notes/database/materialized-views-and-incremental-maintenance/) đi sâu vào chi phí refresh; bài [mô hình dữ liệu phân tích và lưu trữ theo cột](/vi/notes/database/analytical-data-models-and-columnar-execution/) giải thích grain fact/dimension và chi phí scan.

**Tự kiểm tra.** Nếu phần lớn query ghép cùng các bảng visit, bảng read có thể giảm join. Nhưng nếu `device_name` đổi và báo cáo cũ phải giữ đúng tên tại ngày visit, nên dùng một bảng chỉ lưu tên hiện tại không?

Không. Tên hiện tại không đủ để trả lời câu hỏi lịch sử. Trước tiên phải giữ các phiên bản theo thời gian hiệu lực hoặc snapshot cần thiết; sau đó mới tạo read model theo đúng grain và cập nhật nó bằng một luồng có thể kiểm tra. Tốc độ đọc chỉ có ý nghĩa khi output vẫn trả lời đúng câu hỏi.

## 13. File nhỏ gây tốn kém ở nhiều lớp

Quay lại tập đơn hàng. Nếu mỗi partition ngày tạo hàng chục nghìn file chỉ vài kilobyte, engine phải tìm và mở nhiều file để xử lý một query. Ta có thể tốn thời gian lấy metadata, gọi object store, khởi tạo task, đọc header/footer và lập kế hoạch trước khi đọc được lượng dữ liệu hữu ích. File nhỏ cũng thường không nén hiệu quả bằng một file đủ lớn và có thể làm manifest/catalog phức tạp hơn.

Gom file (compaction) có thể giảm số file, nhưng nó đọc và ghi lại dữ liệu, dùng CPU/I/O và có thể cạnh tranh với query. Chỉ gom file không tự sửa được layout nếu khóa partition vẫn tạo quá nhiều vùng rỗng. Cần xem cả phân phối kích thước file, số file mỗi partition, thời gian lập kế hoạch, bytes scan và hiệu năng đọc/ghi sau compact.

## 14. Ví dụ: truy vấn theo ngày và khách hàng

Ta có sáu đơn. Để theo dõi bucket bằng tay, ví dụ dùng quy tắc minh họa `bucket = customer_id mod 4`; engine thật có thể dùng hash và quy tắc riêng.

| Đơn | Ngày | Khách hàng | Tiền (cent) | Bucket minh họa |
| --- | --- | ---: | ---: | ---: |
| O1 | 2026-07-01 | 104 | 500 | 0 |
| O2 | 2026-07-01 | 205 | 300 | 1 |
| O3 | 2026-07-02 | 104 | 900 | 0 |
| O4 | 2026-07-02 | 307 | 100 | 3 |
| O5 | 2026-07-03 | 205 | 700 | 1 |
| O6 | 2026-07-03 | 104 | 1200 | 0 |

Giả sử dữ liệu đủ lớn để partition theo ngày không tạo file vụn, và query thường hỏi theo ngày cùng khách hàng. Ta chọn layout sau:

1. **Partition theo `order_date`** để query ngày 2 tháng 7 bỏ ngày 1 và ngày 3.
2. **Bucket theo `customer_id` thành bốn nhóm** bên trong mỗi partition để chỉ định nhóm có thể chứa khách 104.
3. **Sort trong bucket theo `customer_id`, rồi `order_time`** để metadata của block có cơ hội bỏ các vùng không liên quan.
4. **Lưu thống kê file/block** để engine quyết định vùng nào không thể chứa kết quả.

Với query `2026-07-02 AND customer_id = 104`, engine trước hết chọn partition ngày 2. Từ quy tắc minh họa, `104 mod 4 = 0`, nên chỉ bucket 0 có thể chứa kết quả. Trong bucket này, đơn O3 khớp và trả về 900 cent. Các layout này tạo cơ hội đọc ít hơn; query plan và metadata thực tế mới cho biết engine đã bỏ được bao nhiêu file hoặc block.

### Nếu đổi một điều kiện

Đổi khách hàng từ 104 sang 205, vẫn giữ ngày 2. Query chọn cùng partition ngày 2 nhưng bucket đổi thành 1. Trong dữ liệu mẫu không có đơn khách 205 ở ngày đó, nên kết quả rỗng. Đơn O2 thuộc ngày 1; nó không được trả về chỉ vì khách hàng khớp. Điều kiện partition và điều kiện bucket cùng phải được giữ đúng.

Nếu query đổi thành “khách 104 trong cả tháng”, layout ngày không thể loại phần lớn ngày theo thời gian vì truy vấn cần tất cả các ngày. Bucket có thể giúp thu hẹp bên trong từng partition, nhưng engine vẫn cần xét các partition còn hiệu lực. Nếu truy vấn này phổ biến ngang với báo cáo theo ngày, ta nên so sánh layout khác, thêm một projection phục vụ riêng, hoặc dùng index phù hợp thay vì giả định một layout đáp ứng tốt mọi câu hỏi.

## 15. Tự chọn layout cho một workload mới

Trước khi tạo partition hay sort key, hãy viết một bảng nhỏ:

| Câu hỏi | Điều cần xác định |
| --- | --- |
| Ai đọc dữ liệu và vì sao? | Báo cáo, tra cứu record, hay dựng lại projection |
| Predicate thường gặp là gì? | Ngày, tenant, khách hàng, trạng thái, khoảng số |
| Mỗi truy vấn đọc bao nhiêu? | Một record, một partition, hay hàng triệu dòng |
| Dữ liệu thay đổi ra sao? | Append, update tại chỗ, late arrival, backfill |
| Phần nào đo được? | Bytes scan, số file, planning time, refresh lag, write amplification |

Sau đó so sánh partition, bucket, sort, index, materialization và normalization theo cùng workload. Đừng chọn chỉ từ một cột thường được nhắc đến. Chọn theo tỷ lệ query, độ phân bố dữ liệu, dung lượng thực, tần suất cập nhật và ngân sách độ mới.

## Tự kiểm tra

**Một bảng có quá nhiều partition nhỏ. Ngoài dung lượng, ta nên kiểm tra chi phí nào?**

Hãy xét số file và metadata mà planner phải khám phá, số request đến object store, số task được tạo, thời gian lập kế hoạch, hiệu quả nén/I/O, độ trễ compaction và độ phức tạp khi backfill hoặc dọn dữ liệu. Sau đó xác định nguyên nhân: partition key có cardinality quá cao, mỗi partition nhận quá ít record, hoặc writer tạo quá nhiều file trong cùng partition. Gộp file giúp một phần nhưng không sửa việc tạo quá nhiều partition rỗng; đổi khóa có thể cần ghi lại dữ liệu và phải cân bằng với query cũ.

## Đọc tiếp trong hệ thống

- [Mô hình dữ liệu phân tích và lưu trữ theo cột](/vi/notes/database/analytical-data-models-and-columnar-execution/) — fact/dimension, scan cột, nén và query execution.
- [Định dạng dữ liệu và schema evolution](/vi/notes/database/data-encoding-and-binary-formats/) — encoding, schema và tương thích dữ liệu.
- [Materialized view và cập nhật tăng dần](/vi/notes/database/materialized-views-and-incremental-maintenance/) — refresh, kết quả dẫn xuất và độ mới.
- [Mô hình lưu trữ và page](/vi/notes/database/storage-models-and-pages/) — lớp lưu trữ nền tảng.
- [Thiết kế index và hiệu năng truy vấn](/vi/notes/database/index-design-and-query-performance/) — index thứ cấp, access path và chi phí đọc/ghi.
- [LSM-tree và lưu trữ tối ưu ghi](/vi/notes/database/lsm-and-write-optimized-storage/) — memtable, SSTable và compaction.
- [Tìm kiếm toàn văn và inverted index](/vi/notes/database/full-text-search-and-inverted-indexes/) và [vector index, tìm kiếm gần đúng](/vi/notes/database/vector-indexes-and-approximate-search/) — các cơ chế tìm kiếm chuyên biệt trong DDIA.

## 16. Chốt lại: mỗi pattern đặt chi phí ở một chỗ

Chương này gom các cách tổ chức dữ liệu quanh một câu hỏi: query thường đọc gì, và ta muốn trả chi phí ở bước nào? Không có một layout thắng cho mọi workload. Bảng dưới đây nhắc lại điều mỗi pattern tối ưu và phần phải trả:

| Pattern | Cách giúp query | Chi phí hoặc điều kiện chính |
| --- | --- | --- |
| Horizontal partitioning | Chia dữ liệu theo hàng để query loại nhanh vùng không liên quan, thường theo thuộc tính ít giá trị như thời gian sự kiện. | Khóa có quá nhiều giá trị khác nhau như họ hoặc thành phố có thể tạo quá nhiều partition nhỏ. |
| Vertical partitioning | Tách các nhóm cột để reader chỉ mở phần thuộc tính cần dùng. | Muốn dựng lại record cần ghép các phần bằng ID ổn định. |
| Bucket và Sorter | Bucket gom giá trị cardinality cao vào nhóm; Sorter sắp xếp dữ liệu để xử lý các vùng liên quan hiệu quả hơn. | Hiệu quả phụ thuộc cách ghi/đọc, khóa, số nhóm và thứ tự truy vấn; không phải mọi engine đều bỏ được shuffle. |
| Metadata Enhancer | Dùng thống kê/metadata để bỏ qua file hoặc vùng dữ liệu không thể chứa kết quả. | Metadata phải đúng, đủ mới và được engine dùng; nó không thay thế việc xử lý các vùng còn phù hợp. |
| Dataset Materializer | Tính trước một query phức tạp để các lần đọc sau ít tính toán hơn. | Đổi lại bằng storage, refresh, độ trễ và công giữ kết quả nhất quán với nguồn. |
| Manifest | Liệt kê rõ các file đầu vào để tránh những lần listing tốn kém. | Danh sách cần phản ánh đúng tập file của lần chạy và có quy tắc cập nhật/vòng đời. |
| Normalizer | Lưu mỗi sự thật ở nơi có thể cập nhật nhất quán. | Query phải nối các bảng; join phân tán có thể cần trao đổi mạng. |
| Denormalizer | Đặt dữ liệu đọc cùng nhau để giảm hoặc bỏ join lặp lại. | Bản sao có thể lệch nhau, tốn storage và làm update đắt hơn; bảng rộng cần grain và ranh giới domain rõ ràng. |

Trong trường hợp One Big Table, reader có thể đọc dữ liệu đã ghép mà không join các dataset nguồn ở mỗi query. Nhưng star schema vẫn giữ fact và dimension riêng, nên query tiếp tục join fact với các dimension cấp trực tiếp. Vì vậy, câu tóm tắt “Denormalizer bỏ join” chỉ đúng với dạng đã làm phẳng tương ứng; cần nhìn vào read model cụ thể.

Tối ưu storage cũng chưa đủ để người khác tin và dùng dữ liệu. Chương 8 kết thúc bằng nhắc nhở rằng chất lượng thấp — chẳng hạn dữ liệu thiếu, sai hoặc không nhất quán — vẫn làm mất niềm tin dù query chạy nhanh. Chương tiếp theo của sách chuyển sang data quality; bài [chất lượng dữ liệu, tiến hóa schema và quan sát](/vi/notes/messaging/data-quality-enforcement-and-schema-consistency/) đi vào cách kiểm tra và công bố hợp đồng chất lượng.

## Nguồn và phạm vi

- *Data Engineering Design Patterns*, Chương 8, “Data Storage Design Patterns”, PDF pp.502–583: horizontal/vertical partitioner, bucket, sorter, metadata enhancer, dataset materializer, manifest, normalizer và denormalizer. Ví dụ trong sách minh họa nhiều sản phẩm; cú pháp và hành vi cụ thể cần kiểm tra theo engine hiện dùng.
- Footnote 1 on *Data Engineering Design Patterns* PDF p.583 recommends Denny Lee et al., *Delta Lake: The Definitive Guide* (2024), and Tomer Shiran et al., *Apache Iceberg: The Definitive Guide* (2024); footnote 2 recommends Ralph Kimball and Margy Ross, *The Data Warehouse Toolkit*, 3rd ed. (2013). These are further-reading references only; their contents are not summarized here.
- *Designing Data-Intensive Applications*, ấn bản 2, Chương 4, “Storage and Retrieval”, PDF pp.139–184: vai trò tổng quan của storage engine, phân biệt OLTP/analytics, file format/table format/catalog, layout cột và liên hệ metadata/materialization. Các cơ chế LSM/B-tree, index, in-memory database, query execution, full-text và vector được định tuyến sang các bài Database chuyên trách ở trên, thay vì tóm tắt thiếu chiều sâu tại đây.
- Amazon Redshift, [Distribution styles](https://docs.aws.amazon.com/redshift/latest/dg/c_choosing_dist_sort.html): KEY/ALL/AUTO placement, join co-location, and storage/write trade-offs.
- [Apache Parquet file format](https://parquet.apache.org/docs/file-format/) — cấu trúc file và metadata.
- [Apache Parquet dictionary encoding](https://parquet.apache.org/docs/file-format/data-pages/encodings/) — per-column-chunk dictionaries, dictionary indices, and plain-encoding fallback when dictionaries grow too large.
- [Apache Iceberg specification](https://iceberg.apache.org/spec/) — metadata, snapshot, manifest và partition evolution.
- [BigQuery: query partitioned tables](https://docs.cloud.google.com/bigquery/docs/querying-partitioned-tables) và [query clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables) — ví dụ có điều kiện về pruning theo partition và block.
- [BigQuery partition metadata](https://docs.cloud.google.com/bigquery/docs/information-schema-partitions), [Databricks `DESCRIBE TABLE`](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-table) và [Iceberg metadata tables](https://iceberg.apache.org/docs/latest/spark-queries/) — cách xem partition metadata; các hệ thống không cung cấp cùng trường dữ liệu.
- [Spark `DataFrameWriter.partitionBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.partitionBy.html), [Databricks partitioning](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-partition) và [Kafka producer partitioner](https://kafka.apache.org/44/configuration/producer-configs/) — ví dụ theo sản phẩm về khai báo hoặc tính vị trí partition.
- [PostgreSQL 18 table partitioning](https://www.postgresql.org/docs/18/ddl-partitioning.html) và [Apache Iceberg partitioning](https://iceberg.apache.org/docs/latest/partitioning/) — range partition, giới hạn khóa duy nhất và partition evolution.
- [Spark `DataFrame.persist`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html), [`DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html) và [SQL storage partition join](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html#storage-partition-join) — tái sử dụng input, lưu bảng theo bucket và điều kiện giảm shuffle.
- PostgreSQL 18 [`INSERT`](https://www.postgresql.org/docs/18/sql-insert.html) và [`CREATE TABLE AS`](https://www.postgresql.org/docs/18/sql-createtableas.html) — đưa kết quả query vào bảng có sẵn hoặc tạo bảng mới từ kết quả.
- [Amazon Athena về bucketing](https://docs.aws.amazon.com/athena/latest/ug/ctas-partitioning-and-bucketing-what-is-bucketing.html) và [`INSERT INTO`](https://docs.aws.amazon.com/athena/latest/ug/insert-into.html) — đọc bucket theo metadata, định dạng Hive/Spark và giới hạn ghi vào bảng bucketed.
- [Apache Iceberg specification](https://iceberg.apache.org/spec/) về sort order, [Databricks data skipping/Z-order](https://docs.databricks.com/aws/en/tables/data-skipping) và [liquid clustering](https://docs.databricks.com/aws/en/tables/clustering) — hành vi đa chiều và khuyến nghị phụ thuộc engine/phiên bản.
- [Amazon Redshift interleaved sort key](https://docs.aws.amazon.com/redshift/latest/dg/t_Sorting_data-interleaved.html), [BigQuery clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables) và [Snowflake clustering keys](https://docs.snowflake.com/en/user-guide/tables-clustering-keys) — đối chiếu các cách tổ chức và duy trì dữ liệu theo sản phẩm.
- [Parquet file format](https://parquet.apache.org/docs/file-format/) và [page index](https://parquet.apache.org/docs/file-format/pageindex/) — footer, statistics và metadata tùy chọn để loại row group/page.
- [PostgreSQL 18 `ANALYZE`](https://www.postgresql.org/docs/18/sql-analyze.html) — thống kê planner và cách refresh thủ công.
- [Amazon Redshift materialized views](https://docs.aws.amazon.com/redshift/latest/dg/materialized-view-overview.html), [refresh and interval behavior](https://docs.aws.amazon.com/redshift/latest/dg/materialized-view-refresh.html), and [the 2026 AUTO REFRESH behavior change](https://docs.aws.amazon.com/redshift/latest/mgmt/behavior-changes.html) — thời điểm refresh, tần suất theo từng view từ P206 và phạm vi phiên bản.
- [BigQuery materialized views](https://docs.cloud.google.com/bigquery/docs/materialized-views-intro), [incremental updates](https://docs.cloud.google.com/bigquery/docs/materialized-views-use) và [quản lý refresh](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage) — tập phép toán, fallback, tần suất và best-effort.
- [Databricks materialized views](https://docs.databricks.com/aws/en/ldp/materialized-views) và [incremental refresh](https://docs.databricks.com/aws/en/ldp/incremental-refresh) — refresh tăng dần best-effort, điều kiện compute và khả năng full refresh.
- [Delta Lake data skipping](https://docs.delta.io/optimizations-oss/), [Iceberg configuration](https://iceberg.apache.org/docs/latest/configuration/) và [Hudi metadata table](https://hudi.apache.org/docs/metadata/) and [metadata indexing](https://hudi.apache.org/docs/metadata_indexing/) — phạm vi thống kê, cách lưu và điều kiện bật file pruning.
- [PostgreSQL 18 `CREATE MATERIALIZED VIEW`](https://www.postgresql.org/docs/18/sql-creatematerializedview.html) và [`REFRESH MATERIALIZED VIEW`](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html) — lưu định nghĩa, thay mới kết quả và điều kiện refresh concurrently.
- [BigQuery materialized-view refresh management](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage) — frequency cap, refresh best-effort và độ trễ do thiếu capacity.
- [Delta Lake manifest integration](https://docs.delta.io/presto-integration/) và [Delta utility commands](https://docs.delta.io/delta-utility/) — symlink manifest cho reader ngoài Delta-aware engine, cách sinh và đồng bộ manifest.
- [Apache Iceberg specification](https://iceberg.apache.org/spec/) — snapshot, manifest list/root, manifest entries, partition và metrics.
- [Apache Hudi metadata table](https://hudi.apache.org/docs/metadata/) — file index và giảm filesystem listing.
- [Amazon Redshift manifest loading](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html), [Google Storage Transfer Service manifests](https://docs.cloud.google.com/storage-transfer/docs/manifest), và [BigQuery file-set specification](https://docs.cloud.google.com/bigquery/docs/tables) — các định dạng manifest riêng cho COPY, chuyển object và external table.
- [Apache Spark SPARK-27188](https://issues.apache.org/jira/browse/SPARK-27188) — file-sink retention được thêm cho metadata log của Structured Streaming; issue được fix trong Spark 3.1.0.
- [IBM: Database normalization](https://www.ibm.com/think/topics/database-normalization) — phụ thuộc hàm, dạng chuẩn và các bất thường cập nhật/chèn/xóa.
- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) — khóa chính, khóa ngoại, `UNIQUE`, `NOT NULL` và `CHECK`.
- Microsoft, [Star schema guidance](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema) — grain của fact, vai trò lọc/nhóm của dimension và đánh đổi của snowflake dimension trong ngữ cảnh Power BI.
- Ralph Kimball và Margy Ross, *The Data Warehouse Toolkit: The Definitive Guide to Dimensional Modeling*, ấn bản 3 (Wiley, 2013) — sách được tác giả DEDP giới thiệu để đọc sâu thêm trong footnote 2, PDF p.583; không dùng làm nguồn biên soạn mục này.
- [Apache Spark 4.3.0 Performance Tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html) — automatic broadcast threshold, join hints, and distributed join strategies.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.618–619 (R0612), Figure 14-5: local partial aggregation, shuffle volume, intermediate topic và giới hạn song song của pha toàn cục.
