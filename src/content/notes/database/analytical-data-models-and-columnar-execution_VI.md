---
title: "Lưu trữ theo cột và thực thi truy vấn phân tích"
category: "Database"
tags: ["database", "analytics", "columnar-storage", "query-execution"]
description: "Theo một truy vấn SUM qua bảng fact rộng để hiểu database đọc, nén, sắp xếp và xử lý dữ liệu theo cột ra sao; vì sao cách này hợp phân tích nhưng không miễn phí cho cập nhật từng dòng."
updated: 2026-11-05
translationKey: "database/analytical-data-models-and-columnar-execution"
---

Một truy vấn báo cáo có thể đọc hàng trăm triệu giao dịch nhưng chỉ cần ngày bán và số tiền. Nếu database phải kéo cả tên khách, email, địa chỉ, ghi chú và hàng chục thuộc tính khác vào bộ nhớ để tính một tổng, phần lớn dữ liệu vừa đọc sẽ bị bỏ đi. Lưu trữ theo cột bắt đầu từ câu hỏi đơn giản: làm sao chỉ lấy những giá trị mà truy vấn cần?

Bài trước chọn grain và mô hình fact/dimension. Bài này đi tiếp từ bảng fact rộng đến các block trên đĩa, cách lọc dữ liệu theo lô, chi phí ghi và dữ liệu tổng hợp được lưu sẵn. Ta sẽ dùng một truy vấn doanh thu theo năm để lần theo từng bước.

## Cùng một bảng, hai cách xếp dữ liệu

Giả sử bảng fact_sales có 100 cột: ngày, sản phẩm, cửa hàng, số lượng, doanh thu, khách hàng và nhiều thuộc tính khác. Truy vấn sau chỉ cần ngày và tiền bán:

~~~sql
SELECT SUM(net_amount_cents)
FROM fact_sales
WHERE sale_date >= DATE '2024-01-01'
  AND sale_date <  DATE '2025-01-01';
~~~

Nếu bảng có 10 triệu dòng, điều kiện ngày vẫn phải kiểm tra một lượng lớn bản ghi. Điều quan trọng là mỗi bản ghi rộng bao nhiêu và database cần đọc những phần nào.

| Bố trí | Dữ liệu gần nhau trên đĩa | Điều truy vấn rộng phải làm |
| --- | --- | --- |
| Theo dòng | Các cột của một giao dịch nằm cạnh nhau | Đọc các trang chứa nhiều dòng, thường kéo theo nhiều cột không dùng |
| Theo cột | Các giá trị của cùng một cột nằm cạnh nhau | Đọc các cột được chọn cho nhiều dòng |

Trong bố trí theo dòng, một phần dữ liệu có thể trông như sau:

~~~text
[dòng 1: ngày, sản phẩm, tiền, khách, email, địa chỉ, ...]
[dòng 2: ngày, sản phẩm, tiền, khách, email, địa chỉ, ...]
~~~

Bố trí theo cột gom giá trị lại theo thuộc tính:

~~~text
sale_date:         [01-03, 01-17, 12-31, 01-01, ...]
net_amount_cents:  [1000, 1500,  800,  2000, ...]
customer_email:    [a@..., b@...,  c@..., d@..., ...]
~~~

Các vị trí trong những cột khác nhau vẫn đại diện cho cùng một dòng: giá trị thứ 23 của sale_date thuộc cùng giao dịch với giá trị thứ 23 của net_amount_cents. Vì vậy, khi cần đọc toàn bộ bản ghi, database phải ghép các giá trị ở cùng vị trí lại.

Một phép tính sơ bộ cho thấy vì sao truy vấn quét rộng có thể hưởng lợi. Giả sử query phải quét cả 10 triệu dòng, không có block nào được bỏ qua, một dòng đủ 100 thuộc tính chiếm khoảng 900 byte, còn hai cột cần đọc chiếm tổng cộng khoảng 16 byte mỗi dòng (mỗi cột 8 byte trước nén):

~~~text
đọc toàn bộ dòng:   10.000.000 × 900 byte ≈ 9 GB
đọc hai cột:        10.000.000 × 16 byte  ≈ 160 MB
~~~

Đây là phép so sánh kích thước logic trước nén, không phải kết quả benchmark hay lượng I/O chính xác của một engine. Header, page, index, compression, cache, điều kiện lọc và cách engine lưu block đều ảnh hưởng. Nếu cần tìm đúng một đơn hàng theo khóa, index trên bố trí theo dòng có thể đến thẳng một vài trang; quét cột hàng trăm triệu giá trị cho việc đó sẽ lãng phí. Kiểu truy vấn mới là yếu tố quyết định.

## Cột được chia thành block nhưng vẫn giữ cùng thứ tự dòng

Database không nhất thiết ghi một cột dài hàng tỷ giá trị thành một đoạn không giới hạn. Nó thường chia dữ liệu thành các block gồm hàng nghìn hoặc hàng triệu dòng. Trong mỗi block, giá trị từng cột được lưu riêng, còn vị trí giữa các cột vẫn thẳng hàng.

~~~text
Bảng fact_sales
  row group 1: dòng 1–1.000.000
    sale_date:        1 triệu giá trị theo thứ tự dòng
    net_amount_cents: 1 triệu giá trị theo thứ tự dòng
    product_key:      1 triệu giá trị theo thứ tự dòng
  row group 2: dòng 1.000.001–2.000.000
    ...
~~~

Khi query chỉ yêu cầu ngày và tiền, engine có thể bỏ qua customer_email và các cột không liên quan. Bước này thường được gọi là **column pruning**: loại cột không cần khỏi đường đọc. Chỉ liệt kê hai cột trong SELECT chưa đủ để kết luận database chắc chắn chỉ đọc hai cột; phải xem query plan và cách định dạng lưu trữ thực thi phép chiếu.

Chia block còn mở ra cơ hội bỏ qua cả nhóm dòng. Nếu dữ liệu được sắp theo ngày, một nhóm chỉ chứa năm 2022 không thể trả lời điều kiện ngày thuộc năm 2024. Engine có thể bỏ nhóm đó mà không đọc mọi giá trị. Một số định dạng hoặc engine ghi metadata như min/max của cột trong mỗi nhóm; DuckDB gọi kiểu metadata này là zonemap. Nếu giá trị trong block lộn xộn, min/max có thể trải qua gần toàn bộ miền dữ liệu và không giúp bỏ block nào. Vì thế, pruning phụ thuộc vào cách dữ liệu được phân bố, không chỉ vào việc bảng được lưu theo cột.

Đừng nhầm **column-oriented storage** với mô hình **wide-column/column-family**. Column store phân nhóm giá trị của cùng một thuộc tính từ nhiều dòng để quét phân tích. Wide-column database lại có thể cho mỗi dòng một tập cột khác nhau và đặt các giá trị của một dòng gần nhau; dù tên có chữ column, đó không phải cách sắp cột của kho phân tích. Bigtable, Accumulo và HBase là các ví dụ DDIA nêu cho mô hình wide-column.

Columnar cũng là cách tổ chức vật lý, không bắt buộc dữ liệu logic phải là bảng phẳng quan hệ. Một định dạng như Parquet có thể lưu dữ liệu tài liệu lồng nhau bằng cách tách các trường thành những đường cột và giữ thông tin về trường tùy chọn/lặp lại. Vì vậy, câu hỏi là engine biểu diễn và ghép lại các giá trị thế nào, không chỉ là dữ liệu ban đầu có phải SQL table hay không.

## Nén những mẫu lặp lại trong từng cột

Một cột thường chứa cùng kiểu giá trị và có quy luật lặp riêng. Cột category có thể lặp “fruit” hàng triệu lần; cột ngày đã sắp xếp có thể giữ cùng một ngày trong một đoạn dài. Mã hóa dữ liệu trước khi nén tổng quát có thể tận dụng những mẫu đó.

**Dictionary encoding** lập một từ điển cho các giá trị phân biệt rồi lưu mã nhỏ thay cho chuỗi đầy đủ. Ví dụ:

| Giá trị gốc | Mã |
| --- | ---: |
| fruit | 0 |
| candy | 1 |
| drink | 2 |

Dãy fruit, fruit, candy, drink, fruit thành các mã 0, 0, 1, 2, 0. Ba giá trị khác nhau chỉ cần mã rộng 2 bit thay vì lặp lại chuỗi. Nhưng từ điển cũng chiếm chỗ. Nếu mỗi giá trị gần như khác nhau, mã không tiết kiệm; định dạng có thể chuyển sang cách lưu khác. Đặc tả Parquet mô tả dictionary theo từng column chunk và cho phép fallback sang plain encoding khi từ điển quá lớn.

**Run-length encoding (RLE)** lưu một giá trị cùng số lần lặp liên tiếp:

~~~text
fruit, fruit, fruit, fruit, candy, candy
→ (fruit, 4), (candy, 2)
~~~

Dữ liệu càng có đoạn lặp dài thì cách này càng hiệu quả. Cột ngày được sắp theo ngày thường tạo đoạn lặp dài; cột mã ngẫu nhiên có thể không tạo ra đoạn nào đáng kể.

**Bitmap** biểu diễn một giá trị bằng các bit cho biết dòng nào có giá trị đó. Với category:

~~~text
row:       1 2 3 4 5
fruit:     1 1 0 0 1
candy:     0 0 1 1 0
~~~

Điều kiện category = fruit OR category = candy có thể kết hợp hai bitmap bằng phép OR. Điều kiện năm = 2024 AND category = fruit có thể kết hợp bitmap điều kiện năm với bitmap category bằng phép AND. Việc này đúng vì bit thứ k ở các cột vẫn chỉ cùng dòng thứ k. Bitmap thường cần thêm nén vì có thể chứa nhiều số 0; RLE hoặc mã hóa theo cụm giúp biểu diễn các đoạn thưa/lặp gọn hơn.

Nếu một cột có `n` giá trị phân biệt, ta có thể lập một bitmap cho mỗi giá trị: bit thứ `k` là 1 khi dòng thứ `k` mang giá trị ấy. Một bảng giao dịch bán lẻ có thể có hàng tỷ dòng nhưng chỉ khoảng 100.000 mã sản phẩm phân biệt; mỗi bitmap mô tả vị trí của một mã trên cùng thứ tự dòng. Chẳng hạn, điều kiện `product_sk IN (31, 68, 69)` lấy ba bitmap tương ứng rồi OR chúng. Điều kiện `product_sk = 30 AND store_sk = 3` lấy bitmap sản phẩm và bitmap cửa hàng rồi AND chúng để tìm những dòng thỏa cả hai.

Khi bitmap có nhiều bit 0 liên tiếp, nó là dữ liệu thưa và có thể nén bằng cách lưu số lượng bit 0/1 liên tiếp. Roaring bitmap là một ví dụ về cách biểu diễn có thể đổi giữa các dạng bitmap, chọn dạng gọn hơn cho dữ liệu đang có. Cùng phép kết hợp bitmap còn có thể trả lời câu hỏi dạng giao tập hợp, chẳng hạn tìm người dùng được cả X lẫn Y theo dõi. Các ví dụ này dựa vào một điều kiện quan trọng: cùng một vị trí bit phải tiếp tục đại diện cho cùng một dòng trong mọi bitmap được kết hợp.

Các cách trên là **encoding** các giá trị; sau đó một định dạng còn có thể dùng codec nén byte. Chúng không bảo đảm một tỷ lệ nén cố định. Cardinality cao, dữ liệu ngẫu nhiên, kiểu dữ liệu, sort order và kích thước block đều ảnh hưởng. Đọc ít byte hơn cũng có thể đòi hỏi giải mã nhiều hơn, nên database phải cân bằng I/O, CPU và bộ nhớ.

## Sắp xếp nguyên dòng để hỗ trợ lọc và nén

Nếu sắp riêng từng cột, ngày ở vị trí 1 có thể thuộc giao dịch A trong khi tiền ở vị trí 1 lại thuộc giao dịch B. Quan hệ giữa các thuộc tính bị mất. Bởi vậy, column store sắp **toàn bộ các dòng** theo một hoặc vài khóa, nhưng ghi giá trị của từng cột theo thứ tự dòng đã sắp đó.

Ví dụ, nếu báo cáo thường lọc theo ngày rồi nhóm theo sản phẩm, hệ thống có thể sắp theo sale_date trước và product_key sau. Khi đó:

1. Các dòng năm 2024 có thể nằm trong một vùng nhỏ hơn.
2. Nhóm dòng không giao với khoảng ngày yêu cầu có thể được bỏ qua.
3. Các giá trị ngày lặp lại liền nhau, nên dễ nén bằng RLE.
4. Các sản phẩm cùng ngày nằm gần nhau, có thể giúp một số phép gom nhóm.

Thứ tự này tối ưu cho một số truy vấn, không phải tất cả. Nếu người dùng thường truy vấn theo customer_id mà dữ liệu được xếp theo ngày, các nhóm dòng vẫn có thể chứa nhiều customer khác nhau. Không có một sort key phục vụ hoàn hảo mọi cách lọc. Hãy chọn theo workload phổ biến và đo trên dữ liệu thật.

Khóa sắp xếp đầu tiên thường có cơ hội tạo các đoạn lặp dài nhất, nên cũng có thể nén tốt nhất bằng RLE. Khóa thứ hai chỉ sắp xếp các dòng đang bằng nhau ở khóa đầu; khóa càng về sau thường có ít đoạn lặp dài hơn. Vì thế, thứ tự cột không chỉ ảnh hưởng pruning mà còn ảnh hưởng khả năng nén. Chọn khóa theo các truy vấn hay gặp, nhưng đừng giả định các cột sau khóa đầu sẽ nén tốt như khóa đầu.

### Chia partition lớn và sắp xếp bên trong

Kho dữ liệu cũng chia dữ liệu thành các vùng để tránh quét những phần không cần thiết, nhưng mỗi sản phẩm gọi và điều khiển các vùng đó khác nhau. Một **partition key** thường quyết định bản ghi thuộc vùng lớn nào; **clustering columns** quyết định dữ liệu được sắp ra sao bên trong một vùng. Không nên hiểu những tên này là cùng một cơ chế shard logic và gán shard cho node: đây là cách bố trí dữ liệu phân tích và bỏ qua vùng đọc, còn vị trí vật lý cụ thể tùy engine.

| Ví dụ trong DDIA | Cách chia vùng lớn | Sắp xếp hoặc điều chỉnh bên trong |
| --- | --- | --- |
| BigQuery | Partition key quyết định partition chứa record | Cluster columns quyết định cách record được sắp trong partition |
| Snowflake | Hệ thống tự tạo micro-partition | Người dùng có thể chọn clustering key |
| Delta Lake | Có thể gán partition thủ công hoặc tự động | Hỗ trợ cluster key để tổ chức dữ liệu |

Phân vùng giúp engine loại những vùng không khớp điều kiện; clustering có thể làm range scan, lọc và nén hiệu quả hơn bằng cách đặt các giá trị liên quan gần nhau. Hiệu quả phụ thuộc workload và cách dữ liệu được tổ chức; từ “cluster” không bảo đảm mọi truy vấn đều đọc ít hơn. Tên gọi và chi tiết thay đổi theo sản phẩm, phiên bản, nên hãy xem đây là các ví dụ trong ấn bản DDIA được dẫn, không phải mô tả đầy đủ hành vi hiện tại của từng warehouse.

## Theo một batch từ điều kiện lọc đến SUM

Giả sử một batch có bốn giao dịch:

| Vị trí | Năm | Nhóm hàng | Tiền, cent |
| ---: | ---: | --- | ---: |
| 1 | 2024 | fruit | 2000 |
| 2 | 2024 | candy | 3000 |
| 3 | 2025 | fruit | 4000 |
| 4 | 2024 | fruit | 1500 |

Query cần fruit trong năm 2024. Engine có thể tạo mặt nạ điều kiện theo từng cột:

~~~text
năm = 2024:          [1, 1, 0, 1]
nhóm hàng = fruit:   [1, 0, 1, 1]
AND:                 [1, 0, 0, 1]
tiền được chọn:      [2000, 1500]
SUM:                 3500 cent
~~~

~~~mermaid
flowchart LR
  D["Khối sale_date"] --> F["Lọc năm: 1 1 0 1"]
  C["Khối category"] --> G["Lọc fruit: 1 0 1 1"]
  F --> X["AND: 1 0 0 1"]
  G --> X
  X --> S["Chọn net_amount_cents rồi SUM"]
  A["Khối amount"] --> S
~~~

Đây là hình dung đơn giản của một operator xử lý theo vector/batch: thay vì gọi một interpreter cho từng dòng, engine đưa nhiều giá trị cùng kiểu qua toán tử lọc hoặc tính tổng. Query plan thường gồm chuỗi operator như scan, filter, join và aggregate. Sắp xếp operator và nơi chạy chúng vẫn ảnh hưởng kết quả về chi phí.

Trong kho dữ liệu phân shard, một truy vấn phân tích thường cần đọc nhiều shard song song rồi tổng hợp hoặc join các phần kết quả. Cách này khai thác được sức xử lý của nhiều máy, nhưng không làm biến mất chi phí gửi query, chờ shard chậm và ghép kết quả. Nó khác với truy vấn OLTP có partition key rõ ràng, vốn có thể định tuyến thẳng tới một shard.

Một implementation khác có thể **compile query**. Engine sinh code chuyên biệt cho query, biên dịch thành machine code rồi chạy trên dữ liệu đã nạp. Just-in-time compilation (JIT) có thể loại một phần công việc diễn giải lặp đi lặp lại, nhưng biên dịch cũng tốn thời gian. Nếu query chạy rất ít dòng, phần khởi động có thể không đáng; nếu scan lớn và lặp nhiều phép tính, chi phí đó có thể được bù lại.

Vectorized execution và compilation là hai hướng triển khai khác nhau trong sách, không phải lời hứa rằng mọi database chọn đúng một cách. Dù đi theo hướng nào, engine vẫn hưởng lợi từ truy cập bộ nhớ tuần tự, vòng lặp gọn, ít nhánh khó đoán, chạy song song và xử lý trực tiếp trên dữ liệu nén khi có thể.

**SIMD** là viết tắt của *single instruction, multiple data*: một lệnh CPU áp dụng cùng phép toán lên nhiều giá trị số trong các lane phần cứng. Từ “vector” ở đây nói tới một lô giá trị có thể xử lý cùng lúc; nó không phải vector embedding dùng để biểu diễn ý nghĩa văn bản hay hình ảnh. Engine chỉ tận dụng SIMD khi kiểu dữ liệu, biểu diễn và phần cứng cho phép; không phải mọi toán tử đều biến thành một lệnh SIMD.

## Tốc độ đọc được đổi bằng chi phí cập nhật

Column store rất hợp khi ghi cả một lô lớn. Nhưng chèn một dòng vào giữa file đã sắp xếp và nén có thể buộc hệ thống phải viết lại nhiều dữ liệu ở phía sau. Update một ô cũng có thể liên quan đến nhiều column chunk, metadata và chỉ mục phụ trợ.

Một cách phổ biến là giữ các thay đổi mới trong vùng ghi hướng dòng, thường là một store trong bộ nhớ được sắp xếp, rồi gộp chúng theo lô vào các file theo cột đã nén. Cơ chế durability của phần ghi mới tùy thiết kế hệ thống:

~~~text
INSERT / UPDATE / DELETE
          ↓
vùng delta nhỏ, ghi nhanh theo dòng
          ↓ khi đủ dữ liệu
merge + sắp xếp + mã hóa/nén
          ↓
các column file hoặc row group mới
~~~

Query phải nhìn thấy cả dữ liệu cũ trong file và thay đổi mới trong vùng delta; engine kết hợp chúng để người dùng không cần biết có hai nơi lưu. Khi merge, hệ thống tạo segment mới rồi công bố metadata tương ứng. Nếu các file cột được ghi bất biến theo lô, object storage có thể phù hợp để giữ các file ấy; query engine vẫn phải biết snapshot nào đang được công bố và kết hợp segment đã lưu với delta mới. Batching làm giảm chi phí ghi lặp, nhưng có thể làm phức tạp độ mới dữ liệu, xóa/tombstone, dùng dung lượng tạm và đọc khi phải hợp nhất nhiều segment. DDIA nêu Snowflake, Vertica, Apache Pinot và Apache Druid làm ví dụ về các hệ thống dùng cách tổ chức này; đây là ví dụ trong sách, không phải mô tả cấu hình hiện tại của từng sản phẩm.

Vì vậy, không nên kết luận column store “chỉ đọc” hoặc không thể cập nhật. Câu hỏi là workload có nhiều scan và bulk load hay nhiều request cập nhật từng dòng; mức trễ cập nhật được chấp nhận là bao lâu; và chi phí merge có được tính vào tổng tải không.

## Giữ sẵn kết quả bằng materialized view và data cube

Một **view ảo** là tên gọi tắt cho query: khi đọc, engine mở rộng view thành query gốc và tính kết quả. Một **materialized view** lưu kết quả query thành dữ liệu thật để đọc lại nhanh hơn. Đổi tốc độ đọc lấy dung lượng lưu và công việc duy trì kết quả.

Bài này tập trung vào lý do lưu kết quả và câu hỏi nào hợp với pre-aggregation. Nếu muốn theo từng insert, update, delete và cách một join làm đổi kết quả đã lưu, xem tiếp [bài duy trì materialized view bằng delta](/vi/notes/database/materialized-views-and-incremental-maintenance/). Bài sau cũng phân biệt refresh toàn bộ với incremental maintenance; đây là hai cách cập nhật khác nhau.

Trong phần analytics của DDIA, hai kiểu truy vấn được đặt cạnh nhau. **Pre-aggregation** chuẩn bị trước mart/cube cho các câu hỏi lặp lại; đổi lại, kết quả cần được làm mới theo lịch hoặc theo cơ chế cập nhật. **Ad-hoc query** được analyst chạy để tìm câu trả lời mới, xem kết quả rồi đặt câu tiếp theo; ở đây thời gian phản hồi trong lúc khám phá vẫn quan trọng. Một kho dữ liệu thường phải cân bằng cả hai kiểu sử dụng.

Giả sử nhiều dashboard liên tục cần doanh thu theo ngày và sản phẩm. Thay vì quét toàn bộ fact mỗi lần, ta có thể lưu kết quả đã gom nhóm theo hai chiều đó. Một **data cube** tổng quát hóa ý tưởng này: mỗi ô giữ aggregate của một tổ hợp dimension, như ngày × sản phẩm. Có thể tiếp tục cộng theo hàng để bỏ chiều ngày hoặc theo cột để bỏ chiều sản phẩm.

~~~text
fact chi tiết: ngày, sản phẩm, cửa hàng, khách, số tiền...
                         ↓ aggregate
cube: ngày × sản phẩm → tổng tiền
                         ↓ roll up theo sản phẩm
tổng tiền theo sản phẩm, bỏ chiều ngày
~~~

Khi dữ liệu nguồn thay đổi, kết quả đã lưu cũng phải được cập nhật, đánh dấu cũ hoặc tính lại. Cách refresh cụ thể phụ thuộc database và mô hình cập nhật; phần incremental maintenance sẽ được học riêng. Cube có thể tăng nhanh về số tổ hợp khi thêm dimension, nên không cần tính trước mọi cách cắt dữ liệu. Một cube chỉ nhóm theo ngày và sản phẩm chẳng hạn không thể trả lời chính xác câu hỏi doanh thu từ những mặt hàng có giá trên $100 nếu giá không được giữ làm chiều hay measure phù hợp. Vì vậy, kho dữ liệu thường giữ lại dữ liệu sự kiện gốc; cube là phần tổng hợp để tăng tốc một số query, không thay thế được độ linh hoạt của dữ liệu chi tiết.

Cũng như bài grain và measure, phải giữ đúng ý nghĩa của số liệu khi gom. Tổng tiền có thể gộp theo dimension phù hợp; distinct customer hoặc average không thể cộng một cách tùy tiện nếu không giữ thông tin để tính lại chính xác.

## Cloud warehouse tách phần nào khỏi phần nào?

SQL interface không cho biết các lớp bên dưới được gộp hay tách. Trong một kiến trúc kho dữ liệu trên cloud, cần phân biệt ít nhất bốn thành phần:

| Thành phần | Câu hỏi nó trả lời |
| --- | --- |
| Query engine | Đọc SQL, lập plan và chạy scan/filter/join/aggregate ở đâu? |
| Storage format | Các dòng và cột được mã hóa thành file, page hoặc block như thế nào? |
| Table format | Những file nào tạo thành bảng, schema/snapshot nào đang được nhìn thấy? |
| Catalog | Database có những bảng nào, tên và metadata của chúng ra sao? |

Một file Parquet là ví dụ về định dạng lưu trữ theo cột; các file kiểu này thường bất biến sau khi ghi. Để biểu diễn insert hoặc delete như thay đổi của một bảng, table format xác định file nào thuộc bảng, cùng schema và snapshot đang được công bố. Catalog quản lý thông tin để query engine tìm bảng và schema. Một số table format còn quy định time travel, garbage collection hoặc giao dịch; các khả năng này phụ thuộc định dạng và engine, không tự có chỉ vì file là Parquet. Chúng là những lớp liên quan nhưng không đồng nghĩa. Không phải mọi database buộc phải dùng đúng bốn thành phần tách rời này.

Một sản phẩm SQL phục vụ cả giao dịch và phân tích (HTAP) cũng không nhất thiết dùng chung một đường lưu trữ và thực thi. DDIA lưu ý rằng một giao diện SQL có thể đi tới hai storage/query engine khác nhau bên trong. Giao diện giống nhau không chứng minh hai workload có cùng đặc tính vật lý.

Khi file nằm trên object storage còn query engine chạy ở lớp tính toán riêng, dung lượng lưu và tài nguyên chạy query có thể được điều chỉnh độc lập hơn. Đổi lại, query phải đọc dữ liệu qua lớp lưu trữ chung, metadata cần xác định chính xác snapshot, và bytes tải về vẫn có chi phí. Kiến trúc này thường được gọi là lakehouse khi kết hợp dữ liệu trên object storage, metadata của bảng và khả năng truy vấn phân tích như database. Phần tổ chức ETL, batch framework và data pipeline nằm ngoài phạm vi note Database này.

## Chọn đường lưu trữ bằng workload

| Workload chủ yếu | Row-oriented thường thuận lợi khi | Column-oriented thường thuận lợi khi |
| --- | --- | --- |
| Ghi | Thêm/sửa một bản ghi nhỏ và cần phản hồi nhanh | Nạp lô lớn, có thể nén/sắp xếp sau |
| Đọc | Lấy một hoặc vài bản ghi đầy đủ theo khóa | Quét nhiều dòng nhưng chỉ đọc vài thuộc tính |
| Dữ liệu | Bản ghi giao dịch có nhiều cột cần đọc cùng nhau | Fact rộng, báo cáo lọc và aggregate trên vài cột |
| Điểm cần trả giá | Quét rộng phải bỏ qua nhiều dữ liệu không cần | Cập nhật lẻ, ghép lại cả dòng và duy trì file/segment |

Đây là xu hướng, không phải luật bất biến. Một hệ thống có thể phối hợp row store cho thay đổi mới với column store cho dữ liệu đã gộp; một số sản phẩm cũng có nhiều engine dưới cùng một giao diện SQL. Hãy kiểm tra query plan, bytes đọc, CPU, memory, thời gian refresh, tốc độ cập nhật và độ trễ mà người dùng nhìn thấy. “Columnar nhanh hơn” chỉ có ý nghĩa khi nói rõ truy vấn nào, so với bố trí nào và đo phần công việc gì.

## Tự kiểm tra một truy vấn phân tích

Với bảng có 100 cột và hàng trăm triệu dòng, báo cáo chỉ tính tổng tiền năm 2024:

1. Truy vấn cần tối thiểu sale_date để lọc khoảng năm và net_amount_cents để cộng.
2. Lưu theo cột giúp không phải đọc các cột khách hàng hay ghi chú nếu plan/format hỗ trợ column pruning.
3. Nếu dữ liệu chia thành row group theo thời gian, nhóm ngoài năm 2024 có thể bị bỏ qua. Dữ liệu sắp tốt thì min/max hữu ích hơn; ngày bị xáo trộn có thể làm pruning yếu.
4. Dictionary/RLE/bitmap có ích khi cột lặp hoặc cardinality phù hợp; dữ liệu gần như ngẫu nhiên có thể không nén tốt.
5. Batch operator hoặc code đã compile giảm overhead CPU, nhưng vẫn phải đọc và giải mã những giá trị cần dùng.
6. Thêm một dòng sửa giữa file nén không có cùng chi phí với một giao dịch nhỏ trong row store; hệ thống có thể ghi vào delta và merge sau.

Hãy tự giải thích: lợi ích của columnar ở bước nào là giảm bytes đọc, bước nào giảm CPU, và khi nào dữ liệu được sort nhưng query vẫn phải đọc nhiều block? Nếu câu trả lời chỉ là “vì database lưu theo cột”, ta vẫn chưa giải thích được cơ chế.

---

## Nguồn đọc

- *Designing Data-Intensive Applications*, ấn bản 2, Chương 4, PDF pp.159–169: cloud data warehouse components; column-oriented storage, bitmap/RLE compression, sorting, batch writes, compilation/vectorization, materialized views và giới hạn của data cubes; Chương 7, PDF pp.286, 292: warehouse partition/clustering và query phân tích qua nhiều shard.
- *Designing Data-Intensive Applications*, ấn bản 2, Chương 11, PDF pp.501–502: lakehouse metadata, pre-aggregation và ad-hoc analytical queries; bài chỉ giữ phần thuộc database.
- [Đặc tả Apache Parquet: Encodings](https://parquet.apache.org/docs/file-format/data-pages/encodings/): dictionary, RLE/bit-packing và điều kiện fallback ở Parquet.
- [DuckDB 2.0: Indexing and Zonemaps](https://duckdb.org/docs/2.0/guides/performance/indexing): ví dụ implementation về min/max pruning theo row group và tác động của thứ tự dữ liệu.

