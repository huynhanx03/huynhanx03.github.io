---
title: "Chất lượng dữ liệu, tiến hóa schema và quan sát"
category: "Messaging"
tags: ["data-engineering", "data-quality", "schema-evolution", "observability"]
description: "Theo dõi cách audit, constraints, schema compatibility và observer phối hợp để dữ liệu sai không âm thầm trở thành hợp đồng với consumer."
updated: 2026-11-05
translationKey: "messaging/data-quality-enforcement-and-schema-consistency"
---

Một pipeline bán hàng đọc được file, parse được từng dòng và ghi được bảng. Nhưng sau vài tuần, dashboard báo doanh thu âm. Job vẫn màu xanh; cột tiền vẫn là số nguyên; dữ liệu vẫn có đủ các cột mà consumer mong đợi. Sai ở đây không phải cú pháp. Một dịch vụ nguồn đã gửi giá trị sai với ý nghĩa của nó, còn pipeline chưa có quy tắc nào phát hiện ra.

Để xử lý kiểu lỗi này, ta cần nhìn dữ liệu qua ba câu hỏi: bản ghi có hợp lệ theo quy tắc nghiệp vụ không, schema có thể thay đổi mà không làm hỏng consumer không, và các quy tắc đang dùng có còn phản ánh dữ liệu thực tế không. Chương 9 của *Data Engineering Design Patterns* xây dựng ba nhóm cơ chế tương ứng: **enforcement**, **schema consistency** và **observation**.

## Đúng kiểu dữ liệu chưa chắc đúng ý nghĩa

Giả sử một batch chứa giao dịch bán hàng sau:

| event_id | event_type | amount_cents |
| --- | --- | ---: |
| S-104 | SALE | 12.000 |
| S-105 | SALE | -20.000 |

Hai giá trị tiền đều là số nguyên. Nếu schema chỉ yêu cầu event_id là chuỗi, event_type là chuỗi và amount_cents là số nguyên, cả hai dòng đều qua được kiểm tra kiểu. Phép cộng cho ra 12.000 + (-20.000) = -8.000 cent.

Trong ví dụ này, hợp đồng nghiệp vụ nói rằng sự kiện SALE phải có số tiền dương. Vì vậy, dòng S-105 sai dù nó hoàn toàn hợp lệ về mặt cấu trúc. Nếu amount_cents là số tiền có dấu dùng chung cho cả SALE và REFUND, số âm có thể lại đúng. Quy tắc cần nói rõ nó áp dụng cho loại sự kiện nào; bản thân con số không cho ta biết ý nghĩa ấy.

Chất lượng dữ liệu thường hỏng theo ba cách:

- **Thiếu dữ liệu:** file, cột, bản ghi hoặc khoảng thời gian mong đợi không xuất hiện.
- **Sai dữ liệu:** giá trị không phản ánh sự kiện thật hoặc vi phạm quy tắc nghiệp vụ.
- **Không nhất quán:** các phần dữ liệu không khớp nhau, chẳng hạn một giao dịch tham chiếu đến khách hàng không tồn tại.

Kiểm tra kiểu chỉ là một phần của hợp đồng. Một pipeline đáng tin cần kiểm tra đúng những điều consumer dựa vào, đồng thời biết giới hạn của từng lớp bảo vệ.

## AWAP kiểm tra dữ liệu vào và đầu ra trước khi công bố

**Audit-Write-Audit-Publish (AWAP)** đặt hai điểm kiểm tra quanh bước biến đổi. Nó mở rộng WAP bằng một lượt xác minh đầu vào nhẹ bên cạnh việc kiểm tra kết quả trước khi publish. Ta kiểm tra dữ liệu vào, biến đổi và ghi kết quả vào vùng chờ; sau đó kiểm tra kết quả rồi mới cho phép công bố.

Tình huống mở đầu trong sách là thống kê lượt truy cập website. Số khách truy cập duy nhất giảm 50% trong một tuần; nhóm sản phẩm tưởng hệ thống gặp sự cố nên bắt đầu chiến dịch marketing. Khi kỹ sư điều tra, họ phát hiện phép tổng hợp unique visitor vốn sai, nên chiến dịch bị dừng. Câu chuyện cho thấy một pipeline có thể chạy thành công nhưng vẫn làm cả nhóm đưa ra quyết định dựa trên số liệu sai. AWAP đặt điểm kiểm tra trước khi kết quả được tin dùng để sai lệch quan trọng không âm thầm đi tiếp.

Hình 9-1 tóm tắt luồng đó: audit đầu vào → extract/transform → ghi kết quả trung gian → audit đầu ra → load vào vùng cuối. Hình không yêu cầu mọi kiểm tra phải lặp hai lần; mỗi audit quan sát một ranh giới khác nhau.

Với batch bán hàng trên, luồng có thể là:

1. **Audit đầu vào:** kiểm tra file có đến không, định dạng có đọc được không, đủ trường bắt buộc không, schema có thay đổi không và kích thước có nằm trong phạm vi hợp lý không.
2. **Transform:** đọc các sự kiện và tính tổng theo ngày.
3. **Write:** ghi kết quả vào staging, chưa ghi đè partition mà consumer đang đọc.
4. **Audit đầu ra:** kiểm tra các điều kiện trên kết quả, ví dụ tổng doanh thu của batch chỉ gồm SALE phải không âm, không thiếu ngày hoặc không có khóa trùng.
5. **Publish:** chỉ đưa staging ra vị trí consumer đọc sau khi các kiểm tra bắt buộc đã qua.

Audit đầu vào và đầu ra có thể kiểm tra những điều trông giống nhau nhưng bảo vệ hai ranh giới khác nhau. Kiểm tra cột đầu vào cho biết producer gửi đúng cấu trúc chưa. Kiểm tra cột đầu ra cho biết phép transform có tạo ra giá trị NULL ngoài dự kiến hay không. Nếu chỉ kiểm tra một lần ở đầu vào, lỗi trong phép biến đổi vẫn có thể lọt qua.

Một ví dụ cụ thể trong sách là file CSV dự kiến có ba trường `a`, `b`, `c`. Có thể đọc dòng đầu để xác nhận các trường cần có thay vì quét toàn bộ file chỉ để kiểm tra header. Nếu audit đầu vào đọc hết dữ liệu rồi transform đọc lại, chi phí I/O tăng mà phép kiểm tra cấu trúc không cần đến các dòng còn lại.

Không cần quét toàn bộ dữ liệu hai lần cho mọi quy tắc. Hãy đặt mỗi kiểm tra ở nơi có đủ thông tin để phát hiện lỗi với chi phí hợp lý. Kiểm tra định dạng, header hoặc kích thước file thường rẻ và phù hợp ở đầu vào. Kiểm tra kết quả transform phải chạy sau transform. Nếu một phép kiểm tra NULL trên toàn bộ dòng có thể bắt cả NULL từ nguồn lẫn NULL do transform tạo ra, chạy nó ở điểm đầu ra có thể tránh đọc dữ liệu lặp lại. Nếu cần tách trách nhiệm producer và pipeline, hãy giữ thêm kiểm tra đầu vào phù hợp.

Ví dụ Airflow và PostgreSQL trong sách tách thành các task: kiểm tra file JSON Lines có đủ dung lượng, đủ số dòng và không có dòng JSON lỗi; flatten dữ liệu; kiểm tra các cột bắt buộc sau xử lý không bị NULL; rồi mới load vào bảng cuối. Kiểm tra đầu vào tập trung vào file mà producer giao, còn kiểm tra sau transform xác nhận kết quả mà pipeline sắp ghi.

Unit test vẫn là hàng rào đầu tiên cho logic. Nó kiểm tra những trường hợp ta chủ động viết ra; audit trong AWAP kiểm tra dữ liệu thật, vốn có thể đổi sau khi test được viết. Hai việc bổ sung cho nhau: audit không thay test, còn test không thể đảm bảo dữ liệu ngoài đời luôn nằm trong những mẫu đã biết.

Một audit có thể kiểm tra từng dòng hoặc cả dataset. Kiểm tra từng dòng hỏi giá trị có hợp lệ không; kiểm tra cấp dataset hỏi số dòng có giảm bất thường không, khóa có còn duy nhất không, tỷ lệ NULL có tăng không hoặc tổng có khớp với kỳ vọng không. Quy tắc ở cấp dataset thường cần cửa sổ thời gian, dữ liệu tham chiếu hoặc ngưỡng so sánh; cần ghi rõ những giả định đó để một đợt tăng trưởng thật không bị nhầm thành lỗi.

## Audit có thể chặn, tách lỗi hoặc cho qua có cảnh báo

Khi audit phát hiện vấn đề, pipeline không bắt buộc chỉ có một phản ứng. Chọn phản ứng theo mức độ tin cậy mà consumer cần:

| Kết quả audit | Hành động | Điều consumer phải biết |
| --- | --- | --- |
| Lỗi làm kết quả không đáng tin | Dừng publish; giữ dữ liệu ở staging để điều tra hoặc chạy lại | Batch chưa được công bố; đừng coi trạng thái job xử lý xong là dữ liệu đã sẵn sàng |
| Chỉ một số dòng không hợp lệ và phần còn lại có thể dùng độc lập | Tách dòng lỗi sang khu vực cách ly; đưa phần hợp lệ qua bước kiểm tra tiếp theo | Dataset có thể thiếu dòng; chỉ publish nếu hợp đồng cho phép dữ liệu một phần |
| Sai lệch nhỏ, consumer khác nhau có ngưỡng chấp nhận khác nhau | Publish kèm báo cáo hoặc metadata chất lượng | Consumer đọc được các vấn đề và tự quyết định có dùng dữ liệu hay không |

Tách bản ghi lỗi ở đây là quyết định nghiệp vụ có chủ đích, không phải dead-letter do một exception bất ngờ. Nếu bỏ dòng lỗi làm thay đổi ý nghĩa của tổng, dashboard hoặc trạng thái đơn hàng, phần còn lại không tự nhiên trở thành một dataset đầy đủ. Khi đó phải chặn publish hoặc ghi rõ rằng kết quả là partial.

Không phải mọi cảnh báo audit đều chứng minh producer bị hỏng. Một lần tăng lượng truy cập có thể làm số dòng tăng mạnh vì chiến dịch marketing thành công. Ngược lại, một lần giảm lượng dữ liệu có thể do ngày nghỉ hoặc upstream chưa phát xong. Ngưỡng bất thường nên khởi động điều tra hoặc một chính sách đã định trước; không nên biến mọi khác biệt thống kê thành lỗi nghiêm trọng mà không xét ngữ cảnh.

## Với stream, ta chọn cửa sổ hoặc vùng staging

AWAP vẫn áp dụng cho dữ liệu streaming, nhưng ranh giới xử lý khác batch:

- **Theo cửa sổ thời gian xử lý:** job gom record vào một cửa sổ; khi cửa sổ đóng, nó chạy audit rồi chọn chặn, tách record lỗi hoặc ghi nhận vấn đề. Cách này cần giữ state của cửa sổ và kết quả không xuất hiện cho đến khi cửa sổ đủ điều kiện đóng, nên có thêm độ trễ.
- **Theo staging:** job stream giữ logic xử lý chính và ghi output vào một staging table. Một job audit riêng đọc staging, tách hoặc chặn dữ liệu rồi mới chuyển dữ liệu đạt yêu cầu sang vùng cuối. Cách này tách rõ bước xử lý và bước kiểm tra, nhưng thêm một lớp lưu trữ và một job.

Hình 9-2 đặt hai cách triển khai cạnh nhau. **Window-based** gom record vào cửa sổ thời gian rồi audit phần đã đệm khi cửa sổ đóng; lúc đó có thể fail, dispatch hoặc ignore theo chính sách. **Staging-based** giữ nguyên logic xử lý chính, chỉ đổi nơi ghi kết quả thành vùng staging; một job audit riêng quyết định có promote dữ liệu sang output cuối hay không. Cách đầu gắn audit vào job stream và giữ dữ liệu trong state của cửa sổ. Cách sau tách transform khỏi audit nhưng thêm vùng lưu, lần đọc và job vận hành.

Trong luồng liên tục, sơ đồ AWAP của sách bỏ lượt audit đầu vào nên gần với WAP: không có một file hoàn chỉnh để kiểm tra trước khi xử lý. Nhiều rule chỉ có thể đánh giá sau transform, khi các field đã được tạo hoặc biến đổi. Đây là ví dụ cho nguyên tắc đặt validation ở ranh giới bao quát đủ kết quả: kiểm tra sau transform có thể bắt lỗi do cả input lẫn phép biến đổi tạo ra. Điều đó không cấm kiểm tra schema hoặc định dạng khi record đến; chỉ nói rằng chúng không thay được audit trên output đã biến đổi.

Ví dụ Spark Structured Streaming đọc visit event từ Kafka, parse JSON rồi flatten thành các cột trước khi ghi từng microbatch vào Delta staging bằng `foreachBatch`. Mẫu đặt processing-time trigger 15 giây cho job ghi staging. Job audit thứ hai đọc staging, đặt trigger 30 giây, kiểm tra từng dòng rồi ghi dữ liệu hợp lệ vào vùng cuối và dữ liệu lỗi vào vùng lỗi; code còn truyền `maxBytesPerTrigger = 20,000,000` khi đọc. Đây là cấu hình minh họa trong sách, không phải ngưỡng chung cho mọi workload. Các đoạn code bị cắt hoặc lược bỏ hàm xử lý nên ta chỉ giữ luồng và ý nghĩa, không dựng lại phần code còn thiếu.

Checkpoint giữ tiến độ của từng query, gồm phạm vi offset đã xử lý theo trigger và state cần khôi phục; nó không phải nơi staging data. `foreachBatch` chạy logic ghi trên từng microbatch, không phải callback cho từng record. Tài liệu Spark 4.3.0 ghi rõ callback này mặc định chỉ cho bảo đảm ghi at-least-once; nếu batch có thể chạy lại, thao tác ghi vào staging, output hoặc errors cần idempotent, hoặc dùng batch ID theo thiết kế phù hợp với sink. Trigger 15/30 giây cũng là nhịp lập lịch, không phải SLA giao dữ liệu: batch chạy quá nhịp sẽ nối tiếp ngay khi batch trước xong, còn khi không có dữ liệu mới thì không có microbatch mới.

Hai kiểu này có các loại chi phí khác nhau. Kiểm tra metadata như định dạng file thường rẻ; quét từng dòng để chạy business rule tốn compute hơn. Kiểm tra theo cửa sổ làm tăng latency: nếu cần biết phân bố NULL trong cả cửa sổ, dữ liệu phải đợi đến khi cửa sổ đủ điều kiện đóng. Staging thêm I/O, dung lượng và một job. Ngoài ra, dataset đổi theo thời gian nên rule hôm nay có thể không bao phủ dữ liệu ngày mai; enforcement vì thế không thể được xem là bảo đảm 100%. Đó là lý do cần đi cùng observation.

Audit theo volume cũng cần phân biệt thay đổi thật với lỗi producer. Sách nêu trường hợp nền tảng blog bất ngờ được trích dẫn trên mạng xã hội khiến lượt truy cập tăng mạnh. Lượng dữ liệu tăng là thật, không có nghĩa dữ liệu nguồn sai. Một audit fail có thể chỉ cần phát cảnh báo và điều tra, thay vì lập tức coi là sự cố nghiêm trọng.

## Constraints Enforcer đưa quy tắc gần nơi ghi dữ liệu

Thay vì tự viết toàn bộ logic kiểm tra trong pipeline, ta có thể khai báo một số quy tắc tại schema, database hoặc định dạng lưu trữ. **Constraints Enforcer** giúp producer biết điều kiện của dataset và khiến hệ thống từ chối bản ghi không tuân theo điều kiện được khai báo. Tình huống trong sách là một batch xử lý lượt truy cập đã chạy ổn nhiều tháng nhưng bắt đầu xuất hiện NULL ngẫu nhiên ở các trường bắt buộc. Job không dễ bổ sung thêm các bước kiểm tra thủ công; thay vào đó, ta có thể giao một phần rule cho database hoặc storage format để nơi nhận ghi dữ liệu tự từ chối dòng sai.

Trước khi khai báo constraint, phải xác định thuộc tính nào thật sự bắt buộc và vì sao. Quy tắc có thể đến từ yêu cầu sản phẩm hoặc pháp luật. Sách lấy ví dụ một bộ orders cần order amount và billing address, nhưng nhấn mạnh đây là quyết định riêng của từng nghiệp vụ chứ không có danh sách đúng cho mọi dataset.

Các constraint thường thuộc những nhóm sau:

| Nhóm | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Kiểu | Giá trị có thuộc loại consumer hiểu được không? | amount_cents là số nguyên, event_time là timestamp |
| Khả năng NULL | Trường có thể vắng mặt không? | order_id phải có giá trị; comment có thể NULL |
| Giá trị | Giá trị có nằm trong miền được phép không? | quantity lớn hơn 0; event_time không ở tương lai |
| Toàn vẹn | Khóa có tham chiếu đến thực thể tồn tại không? | customer_id của đơn hàng phải có trong bảng khách hàng |

Loại và nullability thường có thể nằm trong schema; sách xem type constraint là phần nền của Schema Consistency. Khai báo một cột nullable cũng thông báo cho consumer rằng họ có thể cần lọc hoặc xử lý NULL. Điều kiện trên giá trị có thể là CHECK trong cơ sở dữ liệu hoặc biểu thức kiểm tra ở pipeline. Ràng buộc toàn vẹn cần nơi có thể tra cứu quan hệ giữa các thực thể; ví dụ, visit chỉ được tham chiếu page tồn tại trong bảng pages. Một file format đơn giản có thể mô tả kiểu nhưng không tự xác nhận được quan hệ này.

Ví dụ trong sách dùng Delta Lake để yêu cầu `visit_id` và `event_time` không NULL, rồi thêm CHECK rằng `event_time` không ở tương lai. Khi có dòng vi phạm, sách ghi nhận các lỗi `DELTA_VIOLATE_CONSTRAINT_WITH_VALUES` hoặc `DELTA_NOT_NULL_CONSTRAINT_VIOLATED`; không dòng nào trong transaction đó được ghi vào bảng. Đây là hành vi của ví dụ và phiên bản sách mô tả, không phải tên lỗi nên mặc định cho mọi storage format. Tài liệu Databricks hiện tại cũng phân biệt constraint được thực thi gồm NOT NULL và CHECK với primary key, foreign key và unique constraint chỉ mang tính thông tin. Phạm vi và ngữ nghĩa transaction phụ thuộc sản phẩm; không nên suy ra mọi database đều thực thi các loại constraint giống nhau.

Sách còn minh họa Protobuf kết hợp Protovalidate. Protobuf tự mô tả kiểu của field; validation bổ sung yêu cầu `visit_id` có độ dài tối thiểu, `event_time` nhỏ hơn thời điểm hiện tại và `page` không kết thúc bằng `html`. Rule có thể là rule dựng sẵn hoặc CEL tùy chỉnh. Khi producer gọi `validate(...)` trên một Visit vi phạm, validator ném `ValidationError` kèm các vi phạm. Việc gắn rule vào schema chỉ có tác dụng khi producer hoặc ranh giới dịch vụ thật sự chạy validator đó.

Constraint giúp producer nhận phản hồi gần thời điểm ghi, nhưng có ba giới hạn quan trọng:

1. **Có thể thất bại theo kiểu tất cả hoặc không có gì.** Trong transaction, một dòng vi phạm có thể khiến cả lô bị từ chối. Điều này bảo vệ bảng khỏi một lần ghi không hợp lệ, nhưng không tự cho ta danh sách đầy đủ mọi lỗi. Sách lưu ý database thường dừng tại lỗi đầu tiên, nên producer có thể phải sửa rồi thử lại nhiều lần. Có thể chạy validation ở phía producer để gom toàn bộ lỗi trước khi gửi, nhưng khi đó ta tự gánh logic và mất lợi thế phản hồi ngay tại nơi lưu trữ.
2. **Không phải quy tắc nào cũng biểu diễn được tại storage.** Ràng buộc khóa ngoại, quy tắc liên bảng hoặc điều kiện phụ thuộc lịch sử có thể không được format hỗ trợ. Pipeline vẫn cần kiểm tra bổ sung.
3. **Hợp đồng chung chưa chắc đủ cho mọi consumer.** Constraint chủ yếu được khai báo từ phía producer và áp dụng cho dataset chung. Một cột nullable có thể hợp lệ với hợp đồng này nhưng bắt buộc với báo cáo riêng. Consumer đó vẫn cần validation hoặc filtering theo yêu cầu của mình.

Điều cần nhớ là constraint bảo vệ chính xác những điều đã khai báo, không bảo đảm dữ liệu nói đúng toàn bộ sự thật nghiệp vụ. CHECK amount_cents là số dương vẫn không phát hiện amount bị nhân sai 100 lần nếu giá trị mới vẫn qua ngưỡng.

## Schema cũng thay đổi và cần một hợp đồng tương thích

Constraint thường mô tả điều kiện của một schema hiện tại. **Schema Compatibility Enforcer** trả lời câu hỏi khác: schema mới có thể cùng tồn tại với dữ liệu và consumer đang dùng phiên bản cũ không?

Ba cách triển khai tổng quát trong sách là:

- **Registry hoặc thư viện bên ngoài:** producer đăng ký schema với registry; registry lưu phiên bản và so schema mới theo chính sách đã cấu hình trước khi chấp nhận. Sách đối chiếu cách đó với thư viện `SchemaValidator` của Avro. Có một sắc thái theo API hiện hành: Avro Java cho phép chọn hướng đọc bằng `canBeReadStrategy`, `canReadStrategy` hoặc `mutualReadStrategy`, rồi kiểm tra phiên bản mới nhất hoặc toàn bộ các schema đã cho. Thư viện này giúp kiểm tra compatibility trong ứng dụng, nhưng không tự đóng vai trò một registry dùng chung để lưu phiên bản và áp chính sách tập trung.
- **Kiểm tra ngầm khi ghi:** table format hoặc cơ sở dữ liệu quan hệ từ chối insert có schema không khớp với những điều kiện đã khai báo. Đây là bảo vệ tại ranh giới ghi; nó không nhất thiết cung cấp chính sách rõ ràng để so sánh nhiều phiên bản schema.
- **Chặn thay đổi DDL:** trigger sự kiện DDL có thể kiểm tra một số thao tác như `DROP COLUMN` hoặc `RENAME COLUMN`. Cách thực hiện tùy hệ quản trị: PostgreSQL có thể chạy `ddl_command_start` trước DDL và hủy lệnh nếu trigger báo lỗi; SQL Server DDL trigger chạy sau sự kiện DDL, nhưng có thể `ROLLBACK` để hoàn tác thay đổi trong transaction. Nếu không cần rule chi tiết, giới hạn quyền `ALTER TABLE` cũng là một hàng rào đơn giản hơn.

Hình 9-3 đặt ba luồng cạnh nhau: producer gửi schema qua registry rồi chỉ ghi khi tương thích; đường insert ngầm kiểm tra schema tại nơi ghi; đường DDL chạy truy vấn tiến hóa schema trước khi đổi output. Mỗi cách đặt hàng rào ở một ranh giới khác nhau.

Các thuật ngữ backward và forward dễ nhầm vì chúng mô tả hướng đọc, không phải hướng triển khai:

| Chế độ | Consumer đang dùng schema nào? | Có thể đọc dữ liệu do phiên bản nào ghi? |
| --- | --- | --- |
| Backward | Schema mới | Dữ liệu được ghi bởi schema cũ |
| Forward | Schema cũ | Dữ liệu được ghi bởi schema mới |
| Full | Cả consumer schema mới và schema cũ | Cả dữ liệu phiên bản cũ lẫn mới, theo hai điều kiện trên |

Bảng 9-1 trong sách tóm tắt các thay đổi thường gắn với từng chế độ:

| Chế độ | Thao tác được liệt kê trong sách | Hướng đọc được bảo vệ |
| --- | --- | --- |
| Backward | Xóa trường; thêm trường optional | Consumer schema mới đọc dữ liệu cũ |
| Forward | Thêm trường; xóa trường optional | Consumer schema cũ đọc dữ liệu mới |
| Full | Thêm hoặc xóa trường optional | Bảo vệ cả hai hướng |

Sách ghi rằng bản transitive và nontransitive cho phép cùng nhóm thao tác; khác biệt nằm ở số phiên bản đem so. Đây là bảng tóm tắt để hiểu hướng tương thích, không phải quy tắc áp dụng nguyên xi cho mọi format. Ví dụ, khả năng xóa field còn phụ thuộc field cũ có optional hoặc có default hay không; Confluent cũng công bố bảng riêng cho Avro, Protobuf và JSON Schema.

**Transitive** thêm một chiều so sánh. Quy tắc không transitive chỉ so schema mới với phiên bản mới nhất; quy tắc transitive phải giữ tương thích với toàn bộ lịch sử liên quan. Hai cách có thể chấp nhận cùng một bước nhỏ nhưng cho kết quả khác sau vài lần thay đổi.

Xét ví dụ trong sách:

| Phiên bản | Schema |
| --- | --- |
| v0 | order_id bắt buộc |
| v1 | thêm amount dạng optional, có default 0.0 |
| v2 | amount chuyển thành bắt buộc, không còn default |

Theo mô hình của ví dụ, consumer dùng v2 có thể đọc dữ liệu v1 vì v1 có default cho amount. So với v1 gần nhất, thay đổi v2 có vẻ backward-compatible. Nhưng dữ liệu v0 chưa từng có amount, nên consumer v2 không thể đọc mọi dữ liệu cũ. Chính sách backward không transitive có thể chấp nhận v2; chính sách backward transitive phải xét cả v0 và từ chối. Cách xử lý default cụ thể phụ thuộc schema format và serializer, nên phải kiểm tra quy tắc của công cụ đang dùng.

Trong Confluent Schema Registry, tài liệu hiện hành mô tả BACKWARD là chế độ mặc định và là nontransitive; có các biến thể BACKWARD_TRANSITIVE, FORWARD_TRANSITIVE và FULL_TRANSITIVE để so với những phiên bản cũ hơn. Quy tắc tương thích cũng phụ thuộc Avro, Protobuf hay JSON Schema. Chương sách cố ý bỏ chế độ NONE khỏi nhóm bảo vệ vì nó tắt kiểm tra compatibility. Do đó, đừng gọi một thay đổi là “compatible” chỉ vì nó hợp lệ theo quy tắc tự nghĩ ra; hãy kiểm tra schema thật bằng cùng format, subject và policy mà producer sử dụng.

Hai ví dụ tiếp theo cho thấy enforcement hoạt động ở đâu. Trong ví dụ Kafka Schema Registry, schema của visit được đặt ở chế độ forward-compatible và có `visit_id`, `event_time`. Producer thử gửi record không có `visit_id`; registry trả lỗi 409 vì schema cũ vẫn cần trường này mà không có default. Producer không thể chỉ tự bỏ field khỏi record rồi mong mọi consumer cũ hiểu được.

Ví dụ Delta Lake dùng bảng có `visit_id`, `page`, `event_time`; dữ liệu mới thêm `ad_id`. Lần ghi bị từ chối vì schema đích chưa có cột đó. Ví dụ trong sách không bật schema evolution. Delta Lake hiện cho phép tự thêm cột khi bật evolution rõ ràng cho thao tác ghi; cú pháp và phạm vi còn tùy phiên bản. Vì vậy, bài học không phải Delta luôn từ chối cột mới, mà là schema đích chỉ thay đổi theo chính sách được cấu hình.

Schema compatibility bảo vệ khả năng trao đổi khi schema đổi. Nó không kiểm tra rằng amount của một order có đúng với giao dịch thật hay không. Data quality và schema evolution liên quan nhau nhưng không thay thế nhau.

## Schema Migrator đổi hợp đồng theo từng bước

Compatibility policy không cho phép mọi thay đổi ta cần. Đôi khi phải đổi tên trường, đổi kiểu hoặc xóa trường. **Schema Migrator** cho phép thực hiện các thay đổi có thể phá tương thích theo từng bước, để producer đổi cấu trúc mà consumer vẫn có thời gian chuyển sang hợp đồng mới.

Sách minh họa lý do bằng một message visit đã phình lên tới khoảng 60 thuộc tính. Những trường cùng mô tả người dùng — như login, email và tuổi — nằm rải rác; nhóm consumer muốn gom chúng thành một thực thể `user`. Đổi cả schema ngay lập tức sẽ làm hỏng consumer đang đọc cấu trúc cũ. Compatibility Enforcer chỉ quyết định loại thay đổi nào được chấp nhận; nó không tự tổ chức quá trình chuyển đổi. Trong workflow của chương, migration dựa vào compatibility không transitive: nếu mỗi phiên bản mới bắt buộc phải tương thích với toàn bộ lịch sử, việc rename hoặc xóa field có thể bị chặn. Đây là điều kiện của pattern và policy được chọn, không phải quy tắc chung cho mọi format.

Khi dùng registry, quản lý schema cũng có chi phí tương tác: producer cần kiểm tra record theo phiên bản mới nhất. Đó là phần overhead phải cân đối với lợi ích phát hiện thay đổi sớm.

Ba kiểu migration chính là:

| Thay đổi | Cách chuyển đổi | Khi nào được bỏ field cũ? |
| --- | --- | --- |
| Rename | Thêm field mới, giữ field cũ cùng lúc, chuyển consumer theo từng đợt | Sau hạn chuyển đổi, khi không còn consumer dùng tên cũ |
| Đổi kiểu | Tạo field mới với kiểu đích và logic chuyển đổi; chạy song song với field cũ | Khi consumer đã đọc được kiểu mới và dữ liệu cũ được xử lý |
| Xóa | Tìm field thay thế nếu consumer còn cần; nếu không có, hoãn hoặc hủy việc xóa | Chỉ khi có đủ bằng chứng không còn consumer phụ thuộc |

Một lần rename từ `from_page` thành `referral` có thể triển khai như sau:

1. Kiểm kê consumer đang đọc from_page và thống nhất ngày chuyển đổi.
2. Thêm referral; trong giai đoạn chuyển tiếp vẫn phát cả trường cũ và mới với cùng ý nghĩa. Trong grace period đã thống nhất, schema cũ vẫn hợp lệ để consumer chưa chuyển đổi tiếp tục xử lý.
3. Cập nhật consumer theo từng lượt để dùng referral. Theo dõi consumer còn dùng trường cũ nếu có lineage hoặc telemetry đủ tin cậy; [Fine-Grained Tracker trong bài về data lineage](/vi/notes/messaging/data-observability-freshness-and-lineage/) đi sâu vào cách lần theo cột hoặc bản ghi.
4. Chỉ sau khi hết thời gian chuyển tiếp và có bằng chứng consumer đã chuyển, phát schema bỏ from_page.

Ví dụ SQL trong sách cho thấy vì sao không thể rename tại chỗ khi consumer còn chạy: `ALTER TABLE ... RENAME COLUMN from_page TO referral` khiến câu truy vấn cũ lỗi `column "from_page" does not exist`. Cách chuyển an toàn là thêm cột referral trước, cho consumer đổi dần, rồi mới bỏ from_page. Nếu một consumer vẫn cần giá trị đó mà không có trường thay thế, việc xóa chưa thể thực hiện an toàn.

Đổi kiểu dữ liệu thường cần field mới và logic chuyển đổi rõ ràng. Sách lấy ví dụ chuyển một thuộc tính ngày giờ dạng text không đồng nhất sang epoch timestamp để xử lý dễ hơn. Nếu có chuỗi cũ không parse được, phải quyết định cách xử lý trước khi ngừng phát field cũ. Xóa field cần bằng chứng rằng không còn consumer sử dụng; nếu consumer còn phụ thuộc mà không có trường thay thế, nên hoãn hoặc hủy việc xóa.

Giai đoạn có cả trường cũ lẫn mới tăng dung lượng, network transfer, I/O và metadata. Đây là chi phí mua thời gian để producer và nhiều consumer chuyển đổi độc lập. Không có một thời hạn cố định đúng cho mọi hệ: nó phụ thuộc tốc độ rollout, khả năng rollback và lịch lưu trữ dữ liệu cũ.

Trang 625 nêu thêm hai ví dụ về chi phí schema lớn. Sách ghi khuyến nghị Protobuf cảnh báo hàng trăm field, mỗi field kể cả khi chưa được đặt chiếm ít nhất **65 bytes**; tài liệu Proto Best Practices hiện hành lại ghi xấp xỉ **65 bits cho mỗi field trong đối tượng C++** (8 bytes cho pointer và thêm bit presence nếu field là optional). Đây là khác biệt đơn vị và phạm vi triển khai; không nên xem hai con số là cùng một phép đo. Cảnh báo định tính vẫn đúng: message có quá nhiều field có thể làm mã sinh ra rất lớn, đến mức Java chạm giới hạn kích thước method khi biên dịch.

Sách cũng ghi Delta Lake lúc xuất bản thu thập statistics mặc định cho 32 cột đầu và tăng giới hạn có thể ảnh hưởng thời gian ghi. Tài liệu Delta hiện hành vẫn đặt `delta.dataSkippingNumIndexedCols` mặc định là 32; đổi cấu hình không tự thu thập lại statistics cho dữ liệu cũ mà thay đổi phạm vi thu thập trong tương lai và cách data skipping dùng statistics. Vì vậy, chi phí không chỉ là có thêm cột trong schema: còn phải tính metadata, thời gian ghi và độ hữu ích của statistics theo cách sắp xếp cột.

Với Protobuf, cần phân biệt wire format với API schema. Binary wire nhận diện field bằng tag number, nên chỉ đổi tên field không làm thay đổi bytes của field đó. Nhưng code đã sinh, JSON hoặc TextFormat có thể phụ thuộc tên. Khi xóa field, tài liệu Protobuf khuyến nghị reserve cả số tag và tên để người khác không dùng lại; đổi type thường rất khó triển khai an toàn dù một số kiểu có thể parse được qua wire. Vì vậy, phải kiểm tra mọi cách serialize/consumer đang dùng, không chỉ trường hợp binary.

## Observation tìm những lỗi mà enforcement chưa biết

Audit và observer làm hai việc khác nhau:

- **Audit** áp một tập quy tắc đã định lên dữ liệu và có thể chặn đường publish.
- **Observer** ghi nhận trạng thái thực tế như phân bố giá trị, tỷ lệ NULL, trường mới chưa được xử lý hoặc lag, để ta nhìn thấy thay đổi và cập nhật quy tắc.

Trong phép đối chiếu ở trang 629, sách dùng audit theo nghĩa bước kiểm tra chặn pipeline khi phát hiện lỗi. Ở các thiết kế khác, audit cũng có thể chỉ ghi nhận, gắn nhãn hoặc quyết định theo ngưỡng; điều quan trọng là xác định rõ kết quả audit có chặn publish hay không.

Enforcement chỉ bảo vệ điều đã được đưa vào rule. Nếu hôm nay ta chưa biết một giá trị mới là hợp lệ hay không, một CHECK cũ có thể không cảnh báo. Observer không tự quyết định dữ liệu có được publish hay không; nó giúp con người hoặc một chính sách khác nhận ra rằng hợp đồng cần được xem lại.

Một điểm quan trọng là chất lượng khác với tình trạng chạy của pipeline. Pipeline có thể chạy thành công nhưng phát dữ liệu sai. Ngược lại, quality audit có thể pass với tập dữ liệu rỗng nếu không kiểm tra xem lẽ ra phải có batch mới. Muốn biết pipeline có ngừng chạy, đến trễ hay bỏ mất partition không, cần theo dõi freshness, số lượng dự kiến hoặc tiến độ offset bên cạnh các chỉ số chất lượng nội dung.

## Offline Observer ít ảnh hưởng pipeline nhưng có thể báo muộn

**Offline Observer** là job tách khỏi luồng tạo dữ liệu. Nó có thể chạy ban đêm, đọc các partition mới, tính số dòng, tỷ lệ NULL, phân bố giá trị hoặc profile rồi lưu kết quả vào bảng monitoring. Vì không nằm trên đường ghi chính, lỗi quan sát thường không chặn dữ liệu được tạo.

Sự độc lập này đổi lấy độ trễ. Nếu pipeline chạy mỗi giờ mà observer chỉ chạy mỗi ngày, dữ liệu xấu có thể đã được consumer dùng trước khi ta thấy báo cáo. Gom nhiều giờ vào một lần quét còn tốn compute hơn; lấy mẫu giảm chi phí nhưng có thể bỏ qua lỗi hiếm.

Khi observer chạy lại sau lỗi, nó cần phân tích đúng cùng một phạm vi dữ liệu. Ví dụ Airflow trong sách có ba bước: `wait_for_new_data` dùng `SqlSensor`, `record_new_observation_state` dùng `PostgresOperator`, rồi `insert_new_observations` cũng dùng `PostgresOperator`. Bước ghi state lưu ID dòng đầu và cuối cho mỗi lần chạy; tác vụ tổng hợp dùng đúng khoảng đó để ghi observation. Ví dụ 9-21 giới hạn truy vấn vào khoảng ID này bằng `BETWEEN` và ghi các metric như tổng số dòng, số dòng sai theo một số trường; phần SQL bị cắt nên không thể suy ra các điều kiện validation đã lược bỏ. Việc đóng băng phạm vi giúp retry xử lý cùng một lô thay vì vô tình đọc lô khác. Với stream, offset theo từng partition có thể xác định phần đã xử lý. Cách này giả định ID/offset mô tả một vùng append-only ổn định. Nếu dữ liệu trong vùng có thể bị sửa, min/max ID không đóng băng nội dung; cần dùng snapshot hoặc version boundary phù hợp.

Ví dụ Spark giữ Offline Observer thành một job Structured Streaming riêng và dùng `foreachBatch` để chạy logic quan sát trên từng microbatch; job còn tạo báo cáo HTML bằng ydata-profiling. Figure 9-4 cho thấy báo cáo có phần tóm tắt dataset và phân tích theo từng biến, gồm kiểu dữ liệu, giá trị thiếu và phân bố. Mã trong sách bị cắt ngang trang nên chỉ ghi nhận cấu trúc nhìn thấy, không tự dựng trigger, sink hay phần xử lý bị khuất. Tài liệu Spark hiện hành nói `foreachBatch` nhận output của mỗi microbatch cùng batch ID; ghi mặc định chỉ at-least-once, vì vậy cần dùng batch ID để chống trùng hoặc thiết kế sink idempotent nếu retry có thể ghi lại observation.

Trong ví dụ lag offline, observer riêng so sánh offset cuối cùng đã được job tạo dữ liệu commit trong checkpoint với offset mới nhất đang có trên topic. Hàm trả về độ trễ cho từng partition: `offset_lag = last_available_offset - last_processed_offset`. Giữ kết quả theo partition giúp phát hiện một partition bị tụt lại dù tổng thể topic có vẻ vẫn tiến triển. Đây là phép đo từ job quan sát riêng; cách thu metrics ngay trong Online Observer được phân biệt ở phần sau.

## Online Observer báo nhanh hơn nhưng chia sẻ rủi ro với pipeline

**Online Observer** chạy như một phần của luồng tạo dữ liệu để metrics có ngay sau batch hoặc microbatch. Sách minh họa động cơ bằng một lỗi format ở trường zip code: Offline Observer chỉ chạy mỗi tuần đã phát hiện regression, nhưng người dùng thấy dữ liệu lỗi trước. Online Observer rút ngắn khoảng chờ đó; bản thân nó chỉ tạo tín hiệu quan sát, nên chỉ ngăn publish khi pipeline có chính sách nối kết quả observation với một gate rõ ràng. Với batch, có hai cách đặt nó:

- **Parallel Split:** sau transform, nhánh load và nhánh observe chạy song song. Kết quả nhanh hơn, nhưng observer có thể nhìn thấy dữ liệu trước khi bước load hoàn tất hoặc trước khi storage áp dụng conversion. Khi đó, nó không phản ánh chính xác thứ consumer nhìn thấy.
- **Local Sequencer:** load xong rồi mới chạy observer. Báo cáo gần với trạng thái consumer nhận được hơn, nhưng pipeline hoàn thành muộn hơn. Nếu mục tiêu là đo transform trước khi load, ta có thể cố ý quan sát staging; khi ấy phải gọi đúng đó là chất lượng sau transform, không phải chất lượng dữ liệu đã publish. Ví dụ Airflow trong sách có thể đánh dấu workflow chính hoàn tất dù task observation lỗi bằng một task cuối chạy theo quy tắc all_done. Khi dùng cách này, cần ghi và cảnh báo lỗi observation riêng; trạng thái job thành công không đồng nghĩa đã có metrics mới.

Ví dụ Airflow 9-25 đặt các bước đồng bộ, dọn bản ghi cũ, copy dữ liệu, ghi observation state và chèn metrics vào cùng DAG với luồng tạo dữ liệu. Sách dùng một task cuối không làm gì với `all_done` để DAG có thể báo thành công dù task quan sát lỗi. Tài liệu Airflow xác nhận `all_done` chỉ yêu cầu các task trước đó đã kết thúc; nếu task cuối thành công, cả DAG có thể được đánh dấu thành công dù một task ở giữa thất bại. Vì vậy, nếu cố ý tách trạng thái pipeline khỏi trạng thái observer, phải có cảnh báo và metric riêng cho lỗi quan sát.

Trong streaming, observer thường được tích hợp vào job thay vì chạy thành pipeline riêng. Reader mang thêm partition và offset của từng record; một accumulator giữ offset lớn nhất theo partition, còn các accumulator khác đếm tổng số event và record thiếu `event_time`, `user_id` hoặc `page`. Sách dùng `foreachPartition` để tính các giá trị này ngay trong lúc xử lý, tránh đọc input lần thứ hai cho cả lag lẫn quality metrics. Một `PartitionWithOffset` giữ cặp partition/offset; khi driver đọc accumulator, Spark gộp các kết quả từ executors.

Accumulator là cơ chế cộng dồn của Spark, không phải nơi lưu trạng thái bền vững. Tài liệu Spark hiện hành cảnh báo merge lỗi có thể bị bỏ qua dù task vẫn thành công; update trong action có bảo đảm khác update trong transformation, nơi chạy lại có thể cộng lặp. Vì thế, metrics từ accumulator hữu ích để quan sát nhưng không nên là bằng chứng duy nhất cho tính đúng đắn nghiệp vụ hoặc điều kiện duy nhất để publish. Cách thu này khác ví dụ Offline Observer phía trên: observer offline đọc checkpoint và topic sau đó, còn observer online thu metrics cùng lúc job xử lý dữ liệu. Cả hai nên giữ lag theo từng partition để một partition chậm không bị che bởi tiến độ chung.

Figure 9-6 đặt bước ghi dữ liệu và bước ghi observation bên trong cùng job streaming, cho thấy vì sao lỗi hoặc memory pressure của observer có thể ảnh hưởng đường xử lý. Lấy mẫu giảm lượng công việc nhưng đổi lại có thể bỏ sót tín hiệu; không có một tỷ lệ mẫu đúng cho mọi dữ liệu.

Data observability rộng hơn chất lượng bản ghi: CPU, memory và disk của công cụ xử lý cũng là tín hiệu vận hành, thường có thể quan sát gần thời gian thực trong Online Observer. Dù vậy, một biểu đồ CPU tốt không chứng minh dữ liệu đúng; một tỷ lệ NULL ổn định cũng không chứng minh pipeline còn đang nhận dữ liệu mới. Mỗi tín hiệu trả lời một câu hỏi riêng.

Cuối chương, sách gom ba lớp bảo vệ với hai kiểu observation. AWAP, Constraints Enforcer và Schema Compatibility Enforcer ngăn các vấn đề đã có rule hoặc đã được mô tả trong schema; chúng không thể phát hiện điều ta chưa nghĩ tới. Offline Observer đổi độ mới lấy sự độc lập và ít ảnh hưởng pipeline. Online Observer rút ngắn thời gian có metrics nhưng thêm độ trễ hoặc rủi ro vào luồng tạo dữ liệu. Chọn giữa chúng theo hậu quả của việc phát hiện muộn, chi phí xử lý và việc observation có cần quyết định publish hay chỉ giúp đội ngũ cập nhật rule. Chương 10 tiếp tục chủ đề với [data observability và lineage](/vi/notes/messaging/data-observability-freshness-and-lineage/).

## Theo dõi cùng một lô qua các lớp bảo vệ

Quay lại hai dòng bán hàng ban đầu. Audit đầu vào xác nhận file đọc được, schema đúng và batch có hai dòng như nguồn báo. Vì chưa có quy tắc amount dương cho SALE, cả hai dòng đi tiếp. Transform cộng chúng thành -8.000 cent và ghi staging. Audit đầu ra phát hiện tổng bán hàng âm nên chặn publish; consumer tiếp tục thấy partition gần nhất đã được xác nhận, không phải dữ liệu mới chưa qua kiểm tra.

Sau điều tra, ta thêm quy tắc theo loại sự kiện: SALE phải có amount dương; REFUND có thể âm nhưng phải tham chiếu một giao dịch bán hợp lệ. Observer theo dõi giá trị bất thường và tỷ lệ refund theo thời gian để phát hiện drift. Nếu business đổi cách ghi nhận và cho phép giao dịch SALE điều chỉnh âm, ta sửa hợp đồng và kiểm tra theo event_type thay vì giữ một quy tắc amount > 0 áp cho mọi loại.

Trường hợp đó cho thấy các lớp bảo vệ có vai trò khác nhau: AWAP quyết định lô nào được publish, constraints chặn các giá trị đã có quy tắc rõ ràng, schema compatibility quản lý thay đổi cấu trúc, còn observer giúp tìm quy tắc đã thiếu hoặc không còn đúng. Không lớp nào thay toàn bộ ba lớp còn lại.

## Tự kiểm tra

Một bảng orders có order_id là chuỗi, quantity là số nguyên và amount_cents là số nguyên khác NULL. Chỉ kiểm tra kiểu và NULL thì còn có thể bỏ sót những điều kiện nào?

Ta cần suy ra từ ý nghĩa bảng, không thể đoán một bộ rule chung cho mọi sản phẩm. Ví dụ: quantity phải lớn hơn 0; order_id không trùng; currency thuộc tập được hỗ trợ; amount_cents không âm đối với order mới nhưng refund được biểu diễn riêng; amount bằng tổng quantity nhân đơn giá sau quy tắc làm tròn; customer_id tham chiếu khách hàng tồn tại; event_time không nằm ngoài phạm vi hợp lý; trạng thái đơn hàng chuyển theo các bước được phép; và batch có đủ dữ liệu mà nguồn cam kết đã gửi. Mỗi rule cần đúng phạm vi: refund hợp lệ không nên bị loại bởi một điều kiện chỉ đúng cho đơn bán.

## Nguồn đọc thêm

- *Data Engineering Design Patterns*, Chương 9, “Data Quality Design Patterns”, PDF trang 584–648. Phần AWAP ghi nhận mẫu WAP từ bài nói của Michelle Ufford tại DataWorks Summit 2017, “Whoops, the Numbers Are Wrong! Scaling Data Quality @ Netflix”.
- [Confluent Schema Registry: Schema Evolution and Compatibility](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html) — các hướng tương thích, tính transitive và quy tắc phụ thuộc format.
- [Apache Avro 1.12: SchemaValidatorBuilder](https://avro.apache.org/docs/1.12.0/api/java/org/apache/avro/SchemaValidatorBuilder.html) — các hướng reader/writer và kiểm tra schema mới nhất hoặc toàn bộ lịch sử được cung cấp.
- [Delta Lake: Table batch reads and writes](https://docs.delta.io/delta-batch/) — schema enforcement mặc định và cách bật schema evolution tường minh theo phiên bản/thao tác.
- [PostgreSQL 17: Event Trigger Behavior](https://www.postgresql.org/docs/17/event-trigger-definition.html) và [SQL Server: DDL Triggers](https://learn.microsoft.com/en-us/sql/relational-databases/triggers/ddl-triggers?view=sql-server-ver17) — thời điểm trigger chạy và cách chặn hoặc rollback DDL khác nhau theo hệ quản trị.
- [Protocol Buffers: Proto3 Language Guide](https://protobuf.dev/programming-guides/proto3/) và [Best Practices](https://protobuf.dev/best-practices/dos-donts/) — field number, xóa trường và các rủi ro khi đổi schema.
- [Delta Lake: Table Properties](https://docs.delta.io/table-properties/) — mặc định hiện hành, phạm vi thu thập statistics và ảnh hưởng khi đổi `delta.dataSkippingNumIndexedCols`.
- [Mã ví dụ của tác giả cho Chương 9](https://github.com/bartosz25/data-engineering-design-patterns-book/tree/master/chapter-09) — ví dụ bổ sung cho Schema Migrator; cần đối chiếu phiên bản và môi trường trước khi áp dụng.
- [Buf: Protovalidate](https://buf.build/docs/protovalidate/overview/), [mã nguồn chính thức](https://github.com/bufbuild/protovalidate) và [Custom CEL rules](https://buf.build/docs/protovalidate/schemas/custom-rules/) — thư viện kiểm tra rule trên message và field, cùng cách định nghĩa rule riêng bằng CEL.
- [Databricks: Constraints](https://docs.databricks.com/aws/en/tables/constraints) — phạm vi NOT NULL, CHECK và các constraint chỉ mang tính thông tin trong sản phẩm này.
- [Apache Spark 4.3.0: Structured Streaming Programming Guide](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html) — trigger, checkpoint recovery và semantics của `foreachBatch` trong microbatch.
- [Apache Spark 4.3.0: RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html) — accumulator: driver/executor access, action/transformation semantics và giới hạn khi merge cập nhật.
- [Apache Airflow: DAGs and trigger rules](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) và [DAG run status](https://airflow.apache.org/docs/apache-airflow/stable/dag-run.html) — `all_done` có thể làm DAG được đánh dấu thành công dù một task trước đó thất bại.
- [YData Profiling](https://docs.profiling.ydata.ai/latest/) — báo cáo HTML, profile theo biến, dữ liệu thiếu và outlier.
