---
title: "Đưa dữ liệu vào hệ thống: full load, incremental load và readiness"
category: "Messaging"
tags: ["messaging", "data-ingestion", "cdc", "data-pipelines", "readiness"]
description: "Theo một bảng dữ liệu lớn từ lần nạp ban đầu đến khi bắt kịp thay đổi mới; phân biệt full load, incremental load, CDC, replication, compaction và tín hiệu cho downstream."
updated: 2026-11-24
translationKey: "messaging/data-ingestion-full-incremental-and-readiness"
draft: false
---

Một bảng đơn hàng có hàng chục triệu dòng. Nhóm phân tích cần bản sao trong lakehouse; các dịch vụ khác muốn nhận cập nhật gần như ngay khi đơn thay đổi. Nếu chép toàn bộ bảng mỗi phút, chi phí tăng theo kích thước bảng. Nếu chỉ lấy row có thời gian cập nhật mới hơn lần trước, ta có thể bỏ sót một lần xóa hoặc một giao dịch đã commit trễ. Dù lấy đúng dữ liệu, downstream vẫn có thể đọc phải một lô mới ghi được một nửa.

Bài này theo cùng một nguồn qua lần nạp ban đầu, các lần cập nhật, bản sao giữa môi trường và thời điểm công bố dữ liệu. Mục tiêu là chọn cách di chuyển phù hợp, hiểu mốc tiến độ đang nói về điều gì, và chỉ cho consumer bắt đầu khi dữ liệu đạt điều kiện đã thỏa thuận.

Nếu cần ôn batch và stream, xem [Batch, stream và tích hợp dữ liệu](/vi/notes/messaging/batch-stream-models-and-data-integration/). Bài [Event time, processing time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) giải thích watermark trong xử lý stream.

## 1. Đưa dữ liệu vào là một phần của thiết kế

Hệ thống phân tích thường không tự sinh ra dữ liệu nghiệp vụ. Dữ liệu đến từ ứng dụng, database, file do đối tác gửi, broker hoặc pipeline khác. Mỗi nguồn có cách phát hành, nhịp cập nhật, mức độ tin cậy và giới hạn riêng.

Nếu consumer nhận dữ liệu trước khi nguồn ghi xong, nó có thể công bố báo cáo thiếu row. Nếu pipeline đọc lại phần đã xử lý mà không nhận biết, nó có thể ghi trùng. Nếu nguồn xóa row nhưng luồng incremental không nhìn thấy lần xóa, bản sao sẽ giữ row đã hết tồn tại.

Vì vậy, câu hỏi không chỉ là dùng lệnh nào để copy. Nguồn có thể là pipeline trong cùng nhóm, nhóm khác hoặc một tổ chức bên ngoài; mỗi nơi có ràng buộc kỹ thuật và nghiệp vụ riêng. Nếu không thích ứng, ta có thể không lấy được dữ liệu, hoặc nhận rồi công bố một dataset thiếu, tổ chức kém hay hỏng đến mức phải khôi phục và backfill. Ta cần biết nguồn sở hữu sự thật nào, cách phát hiện thay đổi, ranh giới của một lần chạy, điều kiện để công bố và cách phục hồi khi job dừng giữa chừng.

## 2. Design pattern là công thức có điều kiện

Một design pattern dữ liệu là cách giải đã được đặt tên cho vấn đề thường gặp. Tác giả ví nó với công thức nấu ăn: nguyên liệu và các bước tạo thành mẫu có sẵn nhưng vẫn điều chỉnh được; hoàn cảnh sử dụng cho biết công thức đang giải vấn đề nào; và khi vấn đề tương tự quay lại, ta có thể dùng lại thay vì nghĩ lại từ đầu. Pattern cũng kéo theo hệ quả cần chấp nhận. Theo phép ví von của tác giả, công thức đã được nhiều người thử có thể tiết kiệm thời gian và tạo một từ vựng chung để trao đổi. Điều đó không làm pattern thành công thức áp dụng cho mọi hệ thống.

Tác giả đi đến cách nhìn này từ trải nghiệm làm phần mềm rồi chuyển sang kỹ nghệ dữ liệu. Adapter giúp ông tạo backend có lớp I/O có thể thay thế; Template Method giúp viết logic nghiệp vụ dễ thích ứng; Builder giúp dựng lớp unit test dễ bảo trì. Qua nhiều dự án thuộc các miền nghiệp vụ và dùng công nghệ khác nhau, ông tiếp tục gặp những lời giải tương tự. Từ các điểm lặp đó, ông xây dựng rồi bổ sung dần danh sách pattern dữ liệu. Đây là động cơ hình thành cuốn sách theo lời tác giả, không phải bằng chứng rằng mọi pattern đều là chuẩn chung cho ngành.

Pattern không phải đoạn code có thể dán vào mọi nơi. Các mẫu phần mềm như Singleton hay Factory giúp tổ chức code; nhóm Gang of Four mà tác giả nhắc đến là 23 mẫu trong cuốn *Design Patterns: Elements of Reusable Object-Oriented Software* của Erich Gamma và ba đồng tác giả, do Addison-Wesley xuất bản năm 1994. Nhưng code dễ bảo trì chưa đủ cho kỹ nghệ dữ liệu: ta còn phải nghĩ về lỗi, backfill, idempotency, độ đúng, chất lượng và luồng giữa các kho. Pattern có thể tiết kiệm công, nhưng vẫn có chi phí phải chấp nhận. Full Loader phù hợp khi cần lấy toàn bộ dataset; nó trở nên đắt khi bảng tăng liên tục. Readiness Marker báo tập dữ liệu đạt mốc công bố; nhưng file đánh dấu tạo quá sớm không thể biến dữ liệu dở dang thành dữ liệu hoàn chỉnh.

Chương mở đầu minh họa bằng một record sai định dạng trong job chạy liên tục. Một phép biến đổi có thể ném exception và làm dừng cả job dù chỉ một record bị lỗi. Có thể bọc phép biến đổi bằng `try-catch` rồi ghi record lỗi sang nơi khác để phân tích; nếu chỉ cần theo dõi tần suất, ví dụ của tác giả còn cho phép đếm số lần xuất hiện. Đưa record sang luồng riêng được gọi là **Dead-Letter pattern**; cùng cách nghĩ có thể dùng trong ELT dù bối cảnh xử lý khác. Nhánh xử lý lỗi làm code phức tạp thêm, và đếm record không đồng nghĩa với giữ lại record. Bài [Record lỗi, duplicate, dữ liệu muộn và filtering](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) trình bày cơ chế, thông tin lỗi và đường phục hồi sâu hơn.

Tác giả trình bày từng pattern theo một nhịp cố định: **Problem** giúp nhận ra tình huống, **Solution** giải thích pattern và mô hình triển khai, **Consequences** nói rõ trade-off, điểm dễ mắc và cách giảm rủi ro, còn **Examples** minh họa cách áp dụng bằng công cụ cụ thể. Vì vậy, hãy dùng ví dụ để hiểu quyết định thiết kế, không xem mã mẫu hay sản phẩm được chọn là công thức áp dụng nguyên xi. Repository đi kèm sắp theo từng chương; mỗi thư mục chương có README hướng dẫn demo. Muốn chạy ví dụ cần IDE và Docker Compose. Sách minh họa bằng Spark, Flink, Airflow, PostgreSQL, Delta Lake, Python và SQL, đôi lúc dùng Scala hoặc Java khi phù hợp.

Tác giả cũng gợi ý chọn cách đọc theo kinh nghiệm. Người mới, chưa gặp nhiều bài toán trong sách, có thể đọc tuần tự từ đầu đến cuối. Người đã có kinh nghiệm có thể bắt đầu với những pattern còn lạ, rồi quay lại pattern quen thuộc để so sánh với cách mình đã triển khai. Sau khi đọc và thử các ví dụ, có thể dùng sách như tài liệu tra cứu khi gặp bài toán mới. Đây là cách tác giả đề xuất để học và tra cứu; lựa chọn pattern trong hệ thống thật vẫn phải dựa vào bối cảnh cụ thể.

Cuốn sách giả định người đọc đã quen ETL/ELT, data warehouse, data ingestion và orchestration; hiểu cơ bản managed cloud services; đồng thời từng viết hoặc đưa xử lý dữ liệu vào production bằng Java, Scala, Python hoặc SQL. Tác giả cho rằng khoảng sáu tháng kinh nghiệm thương mại giúp theo sách dễ hơn. Đây là gợi ý về đối tượng độc giả, không phải điều kiện kỹ thuật để một pattern có hiệu lực. Người cần bù nền được giới thiệu đến *Fundamentals of Data Engineering* của Joe Reis và Matt Housley.

Figure 1-1 gom case study thành ba phần. Đọc sơ đồ từ trái sang phải: sự kiện người dùng trên blog đi qua API gateway vào raw topic; các provider đưa dataset tĩnh bên trong hoặc bên ngoài vào bằng những job ít đều đặn hơn, chẳng hạn mỗi giờ. Job thời gian thực đọc event từ broker. Một job hướng người dùng nghiệp vụ có thể tổng hợp session; job kỹ thuật có thể đồng bộ dữ liệu về lakehouse để truy vấn ad hoc. Reference dataset cũng có thể làm đầu vào cho job làm giàu event rồi phát enriched topic.

| Lớp | Dữ liệu hoặc công việc | Ý nghĩa trong case study |
| --- | --- | --- |
| Tiếp nhận online và offline | Event từ người dùng; dataset tĩnh từ provider. | Hai nguồn có nhịp đến khác nhau: event thường xuyên, dữ liệu tham chiếu thưa hơn. |
| Xử lý thời gian thực | Job đọc broker, tạo dữ liệu nghiệp vụ hoặc đồng bộ về kho lưu trữ. | Ví dụ gồm session aggregation và đồng bộ để truy vấn ad hoc. |
| Tổ chức dữ liệu | Bronze giữ dữ liệu thô, có thể còn lỗi chất lượng; Silver chứa dữ liệu đã làm sạch và làm giàu; Gold phục vụ người dùng cuối, chẳng hạn data mart hoặc reference dataset. | Mỗi lớp biểu thị mức trưởng thành khác nhau. Pattern tạo giá trị nghiệp vụ thường công bố ở Gold; pattern khác có thể làm việc phía sau ở Bronze hoặc Silver. |

Orchestration và observability nằm phía trên các job. Sơ đồ cố ý không đóng đinh công nghệ triển khai; mỗi pattern sẽ có phần Examples riêng để minh họa cách hiện thực. Tác giả gọi cách tổ chức Bronze/Silver/Gold là Medallion architecture và dẫn Chương 4 của *Delta Lake: The Definitive Guide* (Denny Lee và cộng sự, O’Reilly, 2024) để đọc thêm. Đây là mô hình minh họa để hiểu pattern, không phải kiến trúc bắt buộc cho mọi tổ chức.

Cuốn sách sắp xếp pattern theo một luồng dữ liệu tổng quát, từ ingestion đến công bố dữ liệu và giám sát. Đây là bản đồ đọc theo mô tả của tác giả; trong hệ thống thật, các công đoạn có thể lặp lại hoặc chạy song song.

| Chương | Bài toán được giới thiệu | Note liên quan |
| --- | --- | --- |
| 2. Data Ingestion | Đưa dữ liệu vào hệ thống để có đầu vào cho xử lý. | Bài này |
| 3. Error Management | Xử lý lỗi do code hoặc do provider không giao dữ liệu đúng cam kết. | [Record lỗi, duplicate, dữ liệu muộn và filtering](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) |
| 4. Idempotency | Giúp retry và chạy lại dữ liệu quá khứ không tạo kết quả ngoài ý muốn. | [Idempotency trong ghi và cập nhật dữ liệu](/vi/notes/messaging/pipeline-idempotency-updates-and-immutable-data/), [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) |
| 5. Data Value | Tóm tắt hoặc kết hợp dữ liệu để tạo dataset hữu ích cho người dùng nghiệp vụ. | [Làm giàu, trang trí và gom sự kiện thành phiên](/vi/notes/messaging/data-enrichment-decoration-and-sessionization/) |
| 6. Data Flow | Xác định pipeline tạo giá trị tương tác thế nào với các thành phần dữ liệu khác. | [Tổ chức luồng dữ liệu và orchestration](/vi/notes/messaging/data-flow-sequence-fan-in-fan-out-and-orchestration/) |
| 7. Data Security | Bảo vệ nơi lưu và đáp ứng yêu cầu quyền riêng tư dữ liệu. | [Bảo vệ dữ liệu từ quyền truy cập đến xóa bỏ](/vi/notes/messaging/data-security-access-deletion-and-connectivity/) |
| 8. Data Storage | Dùng cách lưu trữ phù hợp để giảm độ trễ và cải thiện trải nghiệm đọc. | [Chọn layout và cách biểu diễn dữ liệu theo truy vấn](/vi/notes/messaging/data-partitioning-layout-and-representation/) |
| 9. Data Quality | Phát hiện và xử lý vấn đề khiến dataset không còn phù hợp với người dùng. | [Chất lượng dữ liệu, tiến hóa schema và quan sát](/vi/notes/messaging/data-quality-enforcement-and-schema-consistency/) |
| 10. Data Observability | Theo dõi metric và cảnh báo khi sự cố đang xảy ra hoặc sắp xảy ra. | [Data observability: độ mới, phát hiện bất thường và lineage](/vi/notes/messaging/data-observability-freshness-and-lineage/) |

Mỗi chương nhóm các vấn đề trước khi đặt tên những pattern có thể giải quyết chúng. Một bài toán có thể có nhiều lời giải; nhóm giúp ta xác định ngữ cảnh áp dụng. Cuối sách có bảng tổng hợp pattern, còn repository có glossary các từ viết tắt thường dùng.

## 3. Chọn pattern theo điều cần bảo vệ

| Nhu cầu | Cách thường dùng | Điều phải kiểm tra |
| --- | --- | --- |
| Lấy baseline đầy đủ hoặc làm mới bảng nhỏ | Full load | Snapshot có nhất quán không; consumer có thấy bảng đang ghi dở không? |
| Lấy phần mới trong dataset tăng dần | Incremental loader | Cursor có phản ánh tiến độ nguồn đáng tin không; có delete hoặc dữ liệu trễ không? |
| Bắt thay đổi row với độ trễ thấp, gồm delete | CDC từ commit log | Log có được bật và giữ đủ lâu không; snapshot ban đầu khớp vị trí log nào? |
| Chuyển dataset sang nơi khác, giữ nguyên ý nghĩa | Passthrough replication | Metadata, thứ tự, khóa và dữ liệu nhạy cảm có được bảo toàn không? |
| Gỡ hoặc che trường trước khi sao chép | Transformation replication | Schema có đổi không; có trường nhạy cảm mới chưa được nhận diện không? |
| Giảm chi phí đọc do nhiều file nhỏ | Compaction | Reader có thấy trạng thái nhất quán trong lúc viết lại; khi nào xóa file cũ? |
| Báo consumer biết có thể bắt đầu | Readiness marker | Marker đại diện cho phiên bản, partition hay cả dataset nào? |
| Chạy khi nguồn phát sinh không theo lịch | External trigger | Sự kiện có đủ ngữ cảnh và có đường xử lý lỗi không? |

Các lựa chọn không thay thế lẫn nhau. Một pipeline có thể dùng full load để dựng baseline, CDC để theo kịp thay đổi, readiness để công bố phiên bản, rồi compaction để cải thiện việc đọc. Chương này cũng nhắc rằng mọi pattern ingestion đều tác động trực tiếp đến workload analytics và data science: dữ liệu đi vào hệ thống là đầu vào của các workload ấy.

## 4. Full load lấy toàn bộ dataset

Full load đọc toàn bộ dữ liệu nguồn trong mỗi lần chạy. Cách này hữu ích khi dựng bản sao đầu tiên, khi dataset tham chiếu nhỏ, khi nguồn không có cột hoặc vị trí đáng tin để tìm thay đổi, hoặc khi lấy lại toàn bộ đơn giản hơn giải quyết mọi trường hợp cập nhật.

Ví dụ, provider có bảng thiết bị dưới một triệu row, chỉ đổi vài lần mỗi tuần nhưng không cung cấp cột lần cập nhật cuối. Job có thể xuất toàn bộ bảng rồi nạp sang Silver. Với hai kho cùng loại và tương thích, native commands có thể thực hiện Extract–Load (EL) mà không đổi dữ liệu. Sách gọi những job EL này là **passthrough jobs** vì dữ liệu đi qua pipeline nguyên trạng. Khi định dạng hoặc loại kho khác nhau, cần một lớp chuyển đổi mỏng giữa extract và load, biến pipeline thành Extract–Transform–Load (ETL). Cách gọi “passthrough job” ở đây mô tả EL không biến đổi; khi gặp pattern Passthrough Replicator ở phần sau, hãy đọc theo ngữ cảnh replication cụ thể của pattern đó.

Lượng việc phụ thuộc tổng kích thước dataset chứ không phải số row mới. Nếu bảng tăng gấp đôi, thời gian, băng thông và tài nguyên cũng có thể tăng mạnh. Tự co giãn compute giúp hấp thụ biến động nhưng không xóa chi phí đọc toàn bộ. Ví dụ S3 của sách nói việc xóa object chỉ có ở đích có thể được bật bằng `--delete`; đoạn lệnh in trong sách lại không hiển thị flag này. Theo tài liệu AWS CLI hiện hành, `aws s3 sync` không xóa object thừa nếu thiếu `--delete`. Khi bật flag, hãy kiểm tra kỹ chiều nguồn–đích, bucket và prefix; AWS cũng có `--dryrun` để xem trước thao tác. Trong ví dụ sách, Spark phân tán có thể xử lý lượng dữ liệu biến động nếu hạ tầng compute được tăng tương ứng; Delta Lake bổ sung transaction và versioning cho lần công bố. Cả hai khả năng vẫn cần ranh giới dữ liệu đúng, và việc tăng compute không tự xảy ra nếu hạ tầng không được cấp thêm.

## 5. Ghi xong chưa đủ; cần công bố một phiên bản nhất quán

Giả sử consumer đọc bảng đúng lúc full load đang xóa bảng cũ rồi chèn dữ liệu mới. Consumer có thể nhìn thấy bảng rỗng, một phần dữ liệu mới hoặc trạng thái không khớp giữa các câu truy vấn. “Job đang chạy” không phải tín hiệu an toàn cho consumer.

Nếu kho hỗ trợ transaction phù hợp, có thể ghi toàn bộ lần thay thế trong một transaction để consumer chỉ thấy phiên bản trước hoặc sau khi commit. Nếu không, ghi vào bảng kỹ thuật mới, kiểm tra xong rồi đổi view công khai từ bảng cũ sang bảng mới. Bản cũ tiếp tục phục vụ đọc khi bản mới đang được xây dựng.

Ví dụ PostgreSQL/Airflow trong sách tách việc này thành hai task: task ingestion dùng `COPY` ghi vào bảng có version như `devices_${version}`; task exposition đổi view công khai bằng `CREATE OR REPLACE VIEW`. Nhờ vậy, người đọc truy vấn cùng một tên ổn định trong lúc các bảng vật lý đổi version. Ví dụ rút gọn; sách nói phần lấy input và tạo bảng version được lược khỏi đoạn mã, còn bản đầy đủ nằm trong repository.

Giữ phiên bản cũ còn giúp rollback khi input sai. Table format có time travel hoặc versioning có thể lưu lịch sử; sách nêu Delta Lake, Apache Iceberg và GCP BigQuery làm ví dụ. Ví dụ Spark của chương đọc JSON bằng schema rồi ghi thành bảng Delta Lake; transaction và versioning là phần hỗ trợ công bố nhất quán trong ví dụ đó, không phải thuộc tính tự có của mọi lần ghi Spark. Nếu kho không có cơ chế ấy, có thể tự quản lý các bảng phiên bản sau một điểm công bố duy nhất như Figure 2-1. Khả năng và thời hạn giữ phiên bản phụ thuộc sản phẩm cùng cấu hình thực tế. Ghi đè tại chỗ mà không có transaction, version hay lớp công bố khiến việc đọc nhất quán và khôi phục khó hơn.

## 6. Incremental loader chỉ lấy một phần dataset

Trong case study của sách, phần lớn visit event đến từ broker nhưng một số producer cũ vẫn ghi vào database giao dịch. Các visit này bất biến; do dữ liệu tăng liên tục, job riêng chỉ cần đưa phần mới vào Bronze.

Với dataset lớn đang tăng, incremental loader lấy phần mới hoặc thay đổi kể từ một mốc thay vì đọc toàn bộ. Một cách dùng **delta column** như thời điểm ingestion hoặc updated_at để lọc row mới. Cách khác chia dataset thành partition theo ngày hoặc giờ, rồi chỉ nạp partition vừa hoàn tất.

Giả sử job chạy theo giờ và lần trước đã xử lý xong đến 10:00. Ta có thể đặt cửa sổ tiếp theo là [10:00, 11:00), rồi chỉ lưu mốc 11:00 sau khi đọc, ghi và xác minh xong. Dùng đầu mút nửa mở giúp các cửa sổ liền nhau không cùng nhận một timestamp ở ranh giới.

Mốc này là **high-water mark** của nguồn: điểm tiến độ mà pipeline tuyên bố đã xử lý xong. Không nên cập nhật nó ngay khi bắt đầu đọc. Nếu job ghi dữ liệu chưa xong nhưng đã chuyển mốc, lần chạy lại có thể bỏ qua phần chưa ghi.

## 7. Cursor nguồn khác watermark của event time

Từ watermark thường được dùng cho hai thứ khác nhau:

- **High-water mark hoặc cursor ingestion** ghi lại tiến độ đã nạp từ nguồn, như vị trí commit log, sequence number hoặc mốc cập nhật.
- **Event-time watermark** trong stream processor ước lượng rằng hệ thống có thể tiến qua một mốc thời gian sự kiện, dựa trên giả định về độ trễ.

Trong một số pipeline, cursor ấy cũng được gọi là **business watermark** hoặc ingestion watermark. Cursor nguồn trả lời: “Pipeline đã nạp dữ liệu đến vị trí nào?”. Event-time watermark trả lời: “Operator có thể phát kết quả cho phần thời gian sự kiện nào theo chính sách hiện tại?”. Cả hai không chứng minh mọi sự kiện nghiệp vụ trước mốc đã tồn tại hoặc chắc chắn đã tới.

Timestamp đơn giản có thể không đủ làm cursor. Nếu nhiều row cùng thời điểm và truy vấn chỉ chọn thời gian lớn hơn mốc, row nằm đúng biên có thể bị bỏ. Có thể dùng cặp (updated_at, primary_key), sequence đáng tin, hoặc đọc lặp một khoảng chồng lấn rồi upsert idempotently. Cách nào đúng phụ thuộc thứ tự commit và cam kết của nguồn; timestamp do ứng dụng ghi không tự tạo ra thứ tự commit. Sách còn cảnh báo không nên lấy **event time** làm delta column một cách máy móc: event đến muộn có thể mang event time nằm trước mốc đã xử lý nên bị bỏ qua. Event-time watermark trong stream processing cũng không phải cursor ingestion của nguồn.

## 8. Partition hóa giúp giới hạn công việc

Nếu nguồn chia dữ liệu thành partition theo ngày, job có thể xử lý mỗi ngày một lần. Khác với delta-column loader phải nhớ thời điểm ingestion cuối, partition-based loader có thể suy ra partition cần chạy từ lịch thực thi: job 11:00 nhắm partition của giờ trước, 10:00–11:00. Mỗi lần xử lý một partition giúp giới hạn dữ liệu phải đọc; vẫn cần biết partition đã hoàn tất hay chưa trước khi nạp.

Cách này đơn giản nhất khi partition đại diện cho vùng dữ liệu hoàn tất và không đổi. Sách gợi ý dùng Readiness Marker để quyết định partition mới đã sẵn sàng cho ingestion; điều kiện của marker vẫn phải khớp hợp đồng ghi dữ liệu của producer. Nếu partition theo event time, event đến muộn vẫn có thể thuộc partition hôm qua. Nếu consumer đã coi partition đó là đóng, việc âm thầm thêm row sẽ đổi kết quả sau khi consumer đã xử lý xong.

Phải ghi rõ partition nào được xem là hoàn tất, liệu partition đã công bố còn được sửa không, và nếu sửa thì consumer được báo hay phải chạy lại. Partition là cách tổ chức dữ liệu; nó chưa tự tạo ra cam kết readiness. Ví dụ S3 trong sách đồng bộ prefix `date=2024-01-01` sang đúng prefix đó ở đích. Nếu bỏ prefix partition ở phía đích, các file bị dồn về thư mục gốc và layout partition bị flatten. Ví dụ Airflow/Spark ở các trang kế tiếp hoàn tất luồng chờ này: `FileSensor` đợi partition, rồi DAG kích hoạt job Spark và chờ job hoàn tất. Sensor chỉ xác nhận điều kiện mà nó được cấu hình để kiểm tra; nếu producer tạo file trực tiếp khi còn đang ghi, sự tồn tại của file chưa chắc có nghĩa partition đã hoàn chỉnh. Sách đặt sensor ở `mode="reschedule"`. Theo tài liệu Airflow hiện hành, `poke` giữ worker slot trong lúc chờ, còn `reschedule` nhả slot giữa các lần kiểm tra; lựa chọn này đổi mức dùng worker và độ trễ, không thay thế hợp đồng readiness của producer. Sách còn nêu các sensor cho AWS Glue Data Catalog, BigQuery và Databricks; chúng được cung cấp qua các Airflow provider, nên tên class và khả năng cụ thể phụ thuộc provider version.

## 9. Incremental query khó phát hiện dữ liệu bị xóa

Nếu row thay đổi, delta column có thể giúp lấy phiên bản mới nhất. Nhưng hard delete làm row biến mất khỏi kết quả query. Vì row không còn để mang timestamp mới, job incremental không biết cần xóa bản sao tương ứng.

Có ba cách phổ biến:

1. Nguồn dùng **soft delete**: thay vì xóa row, nó ghi cờ hoặc trạng thái đã xóa. Consumer nhìn thấy thay đổi và áp dụng chính sách xóa.
2. Nguồn giữ **append-only hoặc insert-only log**: mỗi lần sửa/xóa được biểu diễn thành row mới; consumer dựng trạng thái hiện hành từ lịch sử.
3. Dùng **CDC** hoặc đối soát đầy đủ để phát hiện thay đổi và delete.

Không nên gọi bảng append-only nếu hệ thống có thể âm thầm sửa row cũ. Hợp đồng dữ liệu phải nói record có bất biến không và ai chịu trách nhiệm tái tạo trạng thái mới nhất.

## 10. Backfill cần một cửa sổ hữu hạn

Backfill là nạp dữ liệu thuộc một vùng lịch sử, chẳng hạn chạy lại một ngày sau khi sửa logic. Trong *Data Engineering Design Patterns*, tác giả dùng từ này theo nghĩa rộng cho mọi tác vụ xử lý dữ liệu quá khứ, dù dữ liệu đã được xử lý hay chưa; ông cũng lưu ý kỹ thuật có một khác biệt nhỏ với reprocessing. Khi cần phân biệt rõ replay, backfill và rebuild, xem [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/). Nếu incremental loader chỉ đọc “mọi thứ mới hơn mốc cũ”, backfill hai tháng có thể bất ngờ thành full load và tạo khối lượng vượt dự kiến.

Một cửa sổ hữu hạn như [10:00, 11:00) giới hạn dữ liệu mỗi lần chạy. Sách minh họa bằng điều kiện SQL `BETWEEN start AND start + INTERVAL '1 HOUR'`; trong note này, cửa sổ được viết nửa mở để hai lượt liền nhau không cùng bao gồm điểm cuối. Cần chuyển quy ước thành điều kiện của database đang dùng, không chép nguyên xi mà bỏ qua cách tính biên. Mỗi partition hoặc khung giờ có thể được nạp, kiểm tra và chạy song song nếu nguồn cùng đích hỗ trợ. Cố định thời điểm chạy làm tham số để retry cùng partition vẫn đọc cùng vùng.

Ví dụ Airflow trong sách dùng `{{ ds }}` để dựng đường dẫn partition đầu vào và đầu ra. Với DAG chạy theo thời gian, `ds` biểu diễn logical date của DAG run ở định dạng ngày; nó giúp gắn job với một ngày lịch sử xác định, nhưng không phải mã run duy nhất. Nếu truy vấn cần khoảng thời gian có ý nghĩa dữ liệu, nên truyền rõ đầu và cuối của data interval; khi cần định danh lần chạy, dùng run ID. Cố định khoảng đầu vào làm cho retry/backfill đọc đúng cùng phạm vi.

Ở nhánh dùng delta column, sách bỏ bước chờ partition và để job đọc các row trong cửa sổ thời gian được truyền vào. Cửa sổ cố định giúp tái lập đầu vào, nhưng tự nó không chống ghi lặp: nếu row có thể được trả lại hoặc các cửa sổ chồng nhau, vẫn cần khóa ổn định cùng quy tắc upsert/deduplicate. Chi tiết nằm trong [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 11. CDC đọc nhật ký thay đổi của database

Trong tình huống mở đầu pattern CDC, sách đặt yêu cầu đưa thay đổi từ database vào broker trung tâm trong vòng 30 giây. Đây là mục tiêu của tình huống ấy, không phải bảo đảm độ trễ chung của mọi CDC. Polling phải đợi chu kỳ chạy và lặp truy vấn; CDC đọc liên tục các thay đổi đã commit từ commit log của database rồi phát chúng sang broker. Độ trễ thực tế còn phụ thuộc nguồn, connector, mạng, broker, tải và cấu hình.

Luồng CDC có thể mang insert, update và hard delete, cùng metadata như loại thao tác, thời điểm thay đổi hoặc kiểu cột. Nhờ vậy downstream có thể phân biệt một row bị xóa thay vì chỉ thấy row biến mất khỏi một truy vấn incremental. Tuy nhiên, ý nghĩa và trường metadata cụ thể phụ thuộc connector/database; consumer phải áp dụng delete theo hợp đồng của mình. Consumer có thể lưu từng thay đổi như lịch sử append-only, hoặc dùng khóa để cập nhật một bản trạng thái mới nhất. Cách thứ hai thuận tiện cho tra cứu hiện tại nhưng không giữ toàn bộ lịch sử nếu các phiên bản cũ bị ghi đè.

CDC không phải chạy câu SELECT thường xuyên. Nó dùng cơ chế của database nên cần chuẩn bị quyền, cấu hình log, dung lượng lưu log và cách phục hồi khi consumer chậm. Connector dừng lâu có thể khiến database giữ log lâu hơn; nếu log cần thiết bị xóa trước khi connector tiếp tục, có thể phải tạo baseline mới hoặc dùng quy trình khôi phục khác.

CDC cũng có phạm vi. Nếu connector bắt đầu từ lúc được thiết lập, nó không tự biết trạng thái cũ của cả bảng. Cần ghép snapshot với luồng thay đổi hoặc dùng nguồn lịch sử khác. Phần chuyên sâu về connector, PostgreSQL logical decoding, Debezium, schema và hợp đồng event nằm trong [outbox, CDC và công bố sự kiện](/vi/notes/messaging/outbox-cdc-and-event-publication/).

Delta Lake có một cơ chế riêng là **Change Data Feed (CDF)**: bảng Delta ghi nhận thay đổi theo từng phiên bản để pipeline đọc được insert, update và delete. Ta bật `delta.enableChangeDataFeed = true` cho bảng; cấu hình mặc định của session có thể áp dụng cho những bảng mới. Khi đọc, stream dùng `readChangeFeed = true` và có thể bắt đầu từ một `startingVersion` cụ thể. CDF chỉ ghi nhận những thay đổi xảy ra sau khi được bật, nên consumer cần baseline thì phải lấy snapshot hiện có rồi nối tiếp từ một version còn được giữ.

Ví dụ trong sách giới hạn lượng đọc mỗi trigger bằng `maxFilesPerTrigger` hoặc `maxBytesPerTrigger`. Đây là cách điều tiết tốc độ nạp vào một stream query, không phải cam kết độ trễ hay giới hạn tải cho toàn bộ hệ thống. Kết quả CDF có thêm `_change_type`, `_commit_version` và `_commit_timestamp`; update có thể xuất hiện thành cặp `update_preimage` và `update_postimage`. Consumer cần áp dụng cả hai theo version và khóa phù hợp. CDF là change feed của Delta table, không phải PostgreSQL WAL hay một cơ chế dùng chung cho mọi database. Change files còn tuân theo retention của bảng và có thể bị xóa bởi `VACUUM`, vì vậy một version quá cũ có thể không còn đọc lại được.

## 12. Snapshot và CDC phải có một ranh giới chung

Hãy tưởng tượng bảng orders có 10 triệu row. Ta cần tạo bản sao ban đầu nhưng không bỏ sót giao dịch diễn ra trong lúc quét bảng. Nếu chụp snapshot lúc 10:00 rồi chỉ bật CDC lúc 10:30, thay đổi lúc 10:12 có thể không nằm trong snapshot cũ và cũng không có trong phần CDC mới.

Một thiết lập có thể gắn snapshot nhất quán với vị trí p0 trong commit log. Snapshot biểu diễn trạng thái tại ranh giới ấy; CDC tiếp tục từ sau p0. Cách sản phẩm thiết lập ranh giới này khác nhau, nên phải đọc hợp đồng của connector và database cụ thể. Không được mặc định mọi quy trình “chụp xong rồi bật CDC” là liền mạch.

| Giai đoạn | Trạng thái cần giữ |
| --- | --- |
| Bắt đầu snapshot nhất quán | Ghi nhận ranh giới nguồn p0 |
| Nạp row snapshot vào generation mới | Consumer vẫn đọc generation cũ |
| Áp dụng thay đổi CDC sau p0 | Upsert/delete theo khóa và vị trí nguồn |
| Xác minh snapshot và bắt kịp đến p37 | Không còn khoảng trống trong phạm vi cần công bố |
| Công bố generation mới cùng mốc p37 | Consumer đọc phiên bản hoàn tất |
| Tiếp tục CDC từ p38 | Bản sao tiếp tục tiến lên |

Bảng này là mô hình suy luận. Nó giả định connector và nguồn có cách tạo snapshot nhất quán cùng vị trí tiếp tục; nếu không, cần một protocol bootstrap khác đã được xác minh. Mục tiêu là tránh khe hở giữa baseline và thay đổi mới, đồng thời tránh áp dụng hai lần các thay đổi nằm trong vùng giao nhau.

## 13. CDC biến dữ liệu lưu trữ thành luồng thay đổi

Một row trong database là **data at rest**; khi CDC phát thay đổi của nó, thay đổi ấy trở thành **data in motion**. Khác biệt này làm đổi cách consumer suy luận.

Với hai bảng tĩnh, join không có kết quả thường có nghĩa hiện chưa có row khớp. Với hai luồng động, một phía có thể đến sau; lần thử join đầu có thể chưa thấy cặp phù hợp, nhưng bản ghi đến muộn từ luồng kia có thể khiến cặp ấy xuất hiện sau. Kết quả chưa có lúc này không chứng minh rằng hai bản ghi sẽ không bao giờ khớp. Consumer cần hiểu khóa join, thời hạn chờ, thứ tự, late data và quy tắc sửa kết quả. Phần về buffer, watermark và state của stream–stream join được giải thích trong [Join dữ liệu streaming và làm giàu state](/vi/notes/messaging/stream-joins-enrichment-and-state/).

CDC thường phát row-level changes, không nhất thiết phát một sự kiện nghiệp vụ đã được đặt tên theo ý nghĩa domain. Consumer không nên suy ra “đơn đã giao” chỉ từ việc một cột trạng thái đổi nếu hợp đồng nguồn không định nghĩa điều đó. Các ranh giới event, outbox và publish được giải thích kỹ hơn trong bài connector và [outbox, CDC và công bố sự kiện](/vi/notes/messaging/outbox-cdc-and-event-publication/).

## 14. Replication phải giữ đúng thứ mà consumer cần

**Loading** đưa dữ liệu từ nguồn tới đích; hai bên có thể dùng cách lưu trữ khác nhau nên việc đổi biểu diễn thường là một phần của công việc. **Replication** cố giữ dữ liệu và những metadata có ý nghĩa khi sao chép giữa các hệ tương thích. Vì vậy, trước khi chọn công cụ, hãy viết rõ hợp đồng: cần giữ row nào, khóa nào, thứ tự nào, schema nào, thời điểm snapshot nào và metadata nào?

Chép được file chưa chắc đã chép được bảng. Với Delta Lake, các file Parquet là dữ liệu vật lý, còn transaction log xác định file nào thuộc phiên bản bảng và trạng thái nào đã được commit. Chỉ chép các file Parquet mà thiếu metadata/log phù hợp thì nơi nhận chưa chắc nhìn thấy cùng một table snapshot. Tương tự, record Kafka có thể phụ thuộc vào key, value, headers, partition và thứ tự trong partition; chỉ giữ value có thể làm thay đổi cách consumer phân vùng hoặc tái dựng trạng thái.

Replication qua hạ tầng cũng có thể có độ trễ. Hãy đo hoặc đọc cam kết dịch vụ của đúng nhà cung cấp, đúng loại replication và đúng cấu hình; đừng suy ra rằng “managed” nghĩa là tức thời. S3 Replication Time Control là một ví dụ có ngưỡng thời gian và điều kiện riêng của AWS, không phải cam kết chung cho mọi object store. Pipeline cần biết độ trễ này ảnh hưởng đến thời điểm staging có thể đọc dữ liệu hay đến quy trình khôi phục ra sao.

Một bản sao chỉ “giống” theo tiêu chí ta đã chọn. Hai bucket có cùng object bytes nhưng khác versioning, delete marker hoặc thời điểm đồng bộ có thể cho ứng dụng kết quả khác nhau. Hai bảng có cùng row hiện tại nhưng khác lịch sử/version cũng không nhất thiết tương đương. Hãy kiểm tra đúng điều consumer dựa vào, thay vì chỉ nhìn số file hoặc tổng số dòng.

## 15. Passthrough replicator chép dữ liệu mà không diễn giải

Một **Passthrough Replicator** đọc rồi ghi dữ liệu mà không chủ ý thay đổi nội dung. Ví dụ trong sách: staging cần cùng bộ dữ liệu tham chiếu đã dùng ở production vì API bên ngoài không idempotent; gọi lại API có thể cho kết quả khác. Chép đầu ra production giúp hai môi trường thử trên cùng một đầu vào.

Có hai cách triển khai phổ biến trong ví dụ: job ở tầng compute tự đọc rồi ghi; hoặc chính sách replication ở tầng hạ tầng để storage provider chuyển object. Job tự viết dễ thêm kiểm tra hoặc đổi định dạng, nhưng mỗi bước parse/serialize tạo thêm nơi có thể làm sai dữ liệu. Chính sách hạ tầng giảm code phải vận hành, đổi lại ta phải xác minh metadata nào được giữ, phạm vi object nào được sao chép và độ trễ thực tế. Nếu database có native copy phù hợp, nó thường tránh được một tầng diễn giải không cần thiết.

Với JSON Lines, nếu mục tiêu chỉ là chuyển nguyên văn, đọc từng dòng như text rồi ghi lại có thể tránh đổi cách biểu diễn ngày, số thực hoặc escape sequence. Đổi lại, framework phân tán có thể tạo số lượng hoặc tên file khác. Row-level equality không đồng nghĩa file layout giống hệt.

Ví dụ Kafka trong sách phải giữ các trường như `key`, `value`, `partition`, `headers` và `offset`, rồi sắp xếp record theo offset trước khi ghi. Phần xử lý cốt lõi có dạng:

```python
records.select("key", "value", "partition", "headers", "offset") \
       .sortWithinPartitions("offset", ascending=True)
```

`offset` có thứ tự bên trong từng partition nguồn; nó không tạo ra một thứ tự toàn cục giữa các partition. `sortWithinPartitions` cũng chỉ sắp trong partition của Spark. Nếu đích Kafka cần giữ thứ tự cho mỗi partition nguồn, pipeline phải bảo đảm các record liên quan đi cùng nhau và được ghi vào partition đích tương ứng. Không được xem đoạn sort đơn lẻ là bằng chứng rằng toàn bộ đường đi đã giữ thứ tự.

Khi sao chép topic giữa hai cluster Kafka, MirrorMaker 2 là một lựa chọn thuộc Kafka Connect; khi sao chép object giữa bucket, có thể dùng replication của cloud provider. Cả hai là cơ chế riêng có cấu hình, metadata và trạng thái vận hành riêng. Chọn công cụ xong vẫn cần xác minh rằng nó giữ đúng phần hợp đồng mà consumer cần.

## 16. Sao chép production chạm tới quyền sở hữu, độ trễ và tài nguyên

Nếu production là bên sở hữu dataset, hướng **push** cho phép bên đó quyết định lúc nào và với tốc độ nào gửi bản sao sang staging. Hướng **pull** để staging tự lấy dữ liệu có thể làm production chịu tải từ lịch chạy hoặc vòng lặp lỗi của môi trường khác. Push giảm bớt quyền truy cập và áp lực truy vấn tùy ý lên nguồn, nhưng vẫn cần giới hạn tốc độ và theo dõi job.

Replication không miễn phí chỉ vì nó chạy tự động ở tầng hạ tầng. Nó tiêu thụ băng thông, request, compute hoặc tài nguyên mạng dùng chung. Ví dụ trong sách, một job có thể lấy địa chỉ IP cuối cùng trong subnet dành cho xử lý dữ liệu; các job khác không khởi chạy được cho tới khi tài nguyên được giải phóng. Theo dõi lượng dữ liệu đang chờ, tốc độ sao chép, độ trễ, lỗi và mức dùng tài nguyên để phân biệt “đang chậm” với “đã kẹt”.

Sao chép vào môi trường khác cũng mở rộng phạm vi truy cập dữ liệu. Nếu staging có quyền kiểm soát yếu hơn production, đưa nguyên bản PII sang đó có thể vi phạm chính sách dù replication kỹ thuật chạy đúng. Đây là điểm chuyển từ passthrough sang **Transformation Replicator**: trước khi ghi đích, chỉ chia sẻ các trường và giá trị được phép.

## 17. Transformation replicator biến đổi dữ liệu theo chính sách

**Transformation Replicator** đọc, biến đổi rồi ghi dữ liệu. Sách dùng tình huống staging cần dữ liệu gần production để tái hiện lỗi, nhưng người phát triển không được xem thông tin cá nhân. Pipeline có thể bỏ trường không cần, che hoặc thay giá trị nhạy cảm bằng dữ liệu giả có cùng cấu trúc, hay chỉ đưa qua những trường đã được phê duyệt. Biến đổi có thể là hàm mapping trong Spark/Flink hoặc phép chiếu cột bằng SQL.

Ví dụ sách dùng SQL loại `ip`, `latitude`, `longitude`:

```sql
SELECT * EXCEPT (ip, latitude, longitude)
FROM source_events;
```

Cú pháp `SELECT * EXCEPT` có trong một số dialect như BigQuery và Databricks SQL, nhưng không phải SQL portable ở mọi database. Với PySpark có thể bỏ các cột đã nêu:

```python
safe = events.drop("ip", "latitude", "longitude")
```

Đây là denylist: ta phải biết trước mọi trường cần loại bỏ. Khi schema thêm `precise_location` hoặc đổi tên một cột nhạy cảm, danh sách cũ có thể để lộ dữ liệu mới. Nếu yêu cầu bảo mật nghiêm túc, một allowlist các cột được phép đi qua thường dễ kiểm tra hơn; vẫn cần rà schema và phân loại dữ liệu mỗi khi upstream thay đổi.

Biến đổi cũng có thể làm hỏng hợp đồng dữ liệu. Trong ví dụ sách, timestamp ở nguồn có định dạng không khớp với schema/định dạng ở đích; trường có thể bị bỏ khỏi kết quả hoặc khiến bước ghi không tương thích. Giữ timestamp dưới dạng chuỗi thô có thể bảo toàn giá trị khi chưa có quy tắc chuyển đổi đã xác minh, nhưng khi đó consumer phải biết nó chưa phải timestamp chuẩn hóa. Đừng ép kiểu chỉ để schema “trông đúng”: kiểm tra định dạng, múi giờ, giá trị lỗi và cách đích xử lý trước khi công bố dữ liệu.

Quy tắc riêng tư phải theo kịp thay đổi schema. Có thể gắn nhãn phân loại vào data catalog hoặc data contract rồi dùng chúng để sinh/kiểm tra projection; nếu chính sách vẫn là danh sách cột viết tay, hãy đặt kiểm tra khiến thay đổi chưa được phân loại bị từ chối thay vì tự động truyền qua. Bản sao an toàn không chỉ là pipeline đã bỏ ba cột hôm qua; nó là hợp đồng được duy trì khi dữ liệu và quyền truy cập thay đổi.

Không phải lúc nào cũng có thể bỏ hàng khỏi bản sao: job staging có thể cần chính hàng đó để tái hiện một lỗi, nhưng không cần mọi trường của nó. Khi ấy, một lựa chọn khác là giữ nguyên dữ liệu ở nguồn và chỉ cấp quyền đọc các cột cần thiết. Ví dụ trên Amazon Redshift trong sách cấp cho `user_a` quyền đọc `visit_id`, `event_time` và `user_id` trên bảng `visits`. Cách này giới hạn những gì danh tính đó có thể truy vấn; nó không tạo một bản sao đã được làm sạch. Nếu phải đưa dữ liệu sang một môi trường có quyền truy cập rộng hơn, vẫn cần biến đổi hoặc chiếu dữ liệu trước khi ghi. Xem thêm [giới hạn quyền ở cột, hàng và resource](/vi/notes/messaging/data-security-access-deletion-and-connectivity/).

## 18. Compaction giải quyết chi phí của quá nhiều file nhỏ

Một luồng streaming có thể ghi nhiều file nhỏ vào object storage. Trong ví dụ của sách, sau ba tháng, một batch job dành khoảng 70% thời gian thực thi để liệt kê file và 30% để xử lý chúng. Đây là số đo của tình huống minh họa, không phải tỷ lệ chung cho mọi hệ thống. Khi số file tăng, việc liệt kê metadata, mở/đóng file và khởi tạo lần đọc có thể lấn át công việc trên record. **Compactor** gộp nhiều file nhỏ thành số file lớn hơn để giảm overhead đó.

Compaction là một job xử lý dữ liệu thực sự; nó dùng compute, I/O và có thể tranh tài nguyên với pipeline ingestion. Chạy càng thường xuyên, consumer càng sớm được hưởng lợi từ layout mới nhưng ingestion và chi phí compute có thể chịu thêm tải. Chạy quá thưa thì các file nhỏ tiếp tục làm chậm query. Sách gợi ý rằng workload chịu được độ trễ có thể compact theo lịch thưa, chẳng hạn ngoài giờ; nếu file nhỏ đang làm chậm consumer, compaction có thể gắn với pipeline ingestion. Đây là hai điểm trong không gian đánh đổi, không phải lịch mặc định. Hãy đo thời gian lập danh sách file, độ trễ consumer, chi phí compute và mức tranh chấp tài nguyên trước khi chọn chu kỳ.

## 19. Compaction table và Kafka log compaction không cùng phép toán

Với file/table, compaction thường viết lại nhiều file thành layout mới mà vẫn biểu diễn cùng dataset logic. Tên thao tác và cách công bố kết quả tùy format: Apache Iceberg có thao tác `rewrite_data_files`; Delta Lake dùng `OPTIMIZE`; với Hudi Merge-on-Read, bản ghi cập nhật nằm trong log file và compaction gộp log với base file dạng cột để giảm công việc khi đọc. Đây đều là thay đổi layout của một bảng có metadata/commit riêng; không có nghĩa chúng dùng chung giao thức hay điều kiện an toàn. Raw JSON/CSV không tự cung cấp cùng ranh giới commit, nên consumer có thể cần manifest hoặc quy trình publish riêng.

Với Kafka topic có key, log compaction là chính sách dọn log theo key: broker giữ giá trị mới nhất mà nó thấy cho mỗi key trong từng partition để consumer có thể dựng trạng thái hiện hành. Nó không phải cách gộp file Parquet, cũng không bảo đảm “mỗi key chỉ còn đúng một record ngay lúc này”. Cleaner chạy nền; các bản cũ có thể còn tồn tại trong lúc chưa được dọn. Bản ghi tombstone biểu diễn xóa và được giữ theo chính sách riêng; nếu một consumer quét log quá chậm, tombstone có thể hết thời gian lưu trước khi consumer đọc tới nó. Vì vậy compacted topic phù hợp hơn với changelog/trạng thái theo khóa, không thay thế một log sự kiện đầy đủ khi consumer cần toàn bộ lịch sử.

Kafka cho phép cấu hình chính sách cleanup và độ trễ compaction. `cleanup.policy=compact` bật chính sách này; `min.compaction.lag.ms` giữ record ở trạng thái chưa compact ít nhất một khoảng thời gian; `max.compaction.lag.ms` giới hạn thời gian record còn chưa đủ điều kiện compact. Broker có cấu hình mặc định tương ứng như `log.cleaner.min.compaction.lag.ms` và `log.cleaner.max.compaction.lag.ms`. Cleaner còn xét tỷ lệ dữ liệu đã thay đổi (`min.cleanable.dirty.ratio`); segment đang ghi chưa thể được compact, nên ngưỡng max lag có thể khiến segment được roll sớm hơn. Các cấu hình quyết định điều kiện đủ để cleanup, không phải lịch chạy chính xác: cleaner vẫn hoạt động nền và record cũ có thể tồn tại sau khi đủ điều kiện. Đừng dựa vào một khoảng thời gian cố định để kết luận mọi key đã được gom về một bản ghi.

Tên gọi “log compaction” cũng không có nghĩa là mọi hệ thống thực hiện cùng một phép toán. Hudi có cả major compaction, vốn gộp log file với base file cho bảng Merge-on-Read, và log compaction để nối các block log nhỏ lại; cả hai đều khác Kafka compact theo key. Thời điểm Kafka cleaner chạy không phải tín hiệu batch đã hoàn tất hay bảo đảm rằng mọi bản cũ đã biến mất.

## 20. Dọn file cũ là công việc riêng

Sau khi table compaction tạo file mới, file cũ có thể vẫn còn để hỗ trợ time travel hoặc do retention. Compaction làm layout mới; cleanup quyết định khi nào những file không còn được tham chiếu có thể bị xóa. Hai bước có thể được quản lý cùng một table service, nhưng chúng giải quyết hai việc khác nhau. Xóa quá sớm làm mất khả năng đọc phiên bản trước và có thể xung đột với reader/stream đang dùng snapshot cũ.

Chọn thao tác dọn theo storage engine, không theo tên lệnh. Trong Delta Lake, `OPTIMIZE` viết lại layout; `VACUUM` xóa file dữ liệu không còn được tham chiếu sau ngưỡng retention. Tài liệu Delta hiện đặt mặc định ngưỡng này là bảy ngày; xóa file sớm hơn có thể làm mất time travel và gây lỗi cho reader hoặc stream còn cần file đó. Iceberg compact file bằng rewrite, còn expire snapshots loại các snapshot hết hạn và chỉ khiến file không còn được snapshot cần giữ tham chiếu trở thành ứng viên xóa; dọn orphan file là thao tác riêng và cần chừa đủ thời gian cho write đang chạy. Hudi cleaner xóa các file slice cũ theo chính sách retention của bảng. Các chi tiết này là hợp đồng riêng của từng format.

`VACUUM` trong PostgreSQL lại thu gom dead tuple để không gian được dùng lại bên trong bảng; thường nó không thu nhỏ file về hệ điều hành. `VACUUM FULL` viết lại bảng và cần khóa mạnh. Amazon Redshift cũng có lệnh `VACUUM`, nhưng lệnh này có thể sắp xếp lại row và thu hồi không gian xóa theo semantics riêng, khác PostgreSQL. Sách còn cảnh báo riêng với Delta Lake: retention quá ngắn có thể khiến VACUUM xóa file của một lần ghi đang chạy hoặc chưa commit xong, làm hỏng kết quả bảng. Vì vậy, thời hạn dọn cần tính đến thời gian chạy dài nhất, commit và nhu cầu của reader/stream; không chỉ chọn một con số nhỏ để tiết kiệm dung lượng. Với raw files, không có transaction log để chỉ ra file nào còn thuộc phiên bản cần giữ: phải tự quản lý manifest, thời hạn reader và quy trình publish trước khi xóa. Tên lệnh giống nhau không phải bằng chứng cho cùng một bảo đảm.

## 21. Readiness là điều kiện công bố, không phải tên một file

**Readiness Marker** giúp consumer biết khi nào dataset hoặc partition đạt điều kiện bắt đầu xử lý. Marker có thể là file flag được tạo sau job thành công, một commit/version trong table format, hoặc metadata tương đương do orchestration phát ra.

Marker phải có nghĩa cụ thể: nó nói dataset nào, partition nào, phiên bản nào và kiểm tra gì đã hoàn tất. Nếu dataset gồm nhiều file, marker chỉ nên xuất hiện sau khi mọi file và metadata cần thiết đã được ghi và xác minh. Consumer cũng phải kiểm tra marker thuộc đúng input, thay vì thấy file flag cũ từ lần chạy trước rồi tưởng batch mới đã xong. Marker dạng file hay quy ước “partition kế tiếp” không thể ép consumer tuân thủ; producer và consumer phải thống nhất cách đọc tín hiệu cùng hậu quả nếu bỏ qua nó.

Một số framework tự tạo file `_SUCCESS` sau khi job ghi file hoàn tất. Trong ví dụ của sách, downstream dùng marker này để biết output đã được tạo xong. Nhưng marker chỉ đáng tin nếu đúng job và đúng generation tạo nó sau tất cả file cần thiết; bản thân sự tồn tại của `_SUCCESS` không chứng minh các quy tắc nghiệp vụ hay kiểm tra chất lượng đã đạt. Với bảng có transaction log, commit của phiên bản bảng thường cho biết ranh giới công bố rõ hơn việc dò file vật lý.

Sách minh họa một đường triển khai bằng Spark và Airflow: Spark ghi các file rồi tạo `_SUCCESS`; một `FileSensor` chờ đúng marker trước khi chạy task đọc. Nếu chờ lâu, đặt sensor ở `mode="reschedule"` để worker slot được trả lại giữa các lần kiểm tra; sensor vẫn polling theo khoảng chờ, nên lựa chọn này đổi tần suất kiểm tra lấy tài nguyên worker. Nó chỉ báo file đã xuất hiện, không thay thế việc kiểm tra marker thuộc đúng partition/version.

Khi storage hoặc framework không tạo marker phù hợp, orchestration có thể tạo nó ở task cuối của DAG. Ví dụ cuối chương lần lượt xóa dataset đích cũ, tạo lại dataset, rồi mới viết marker hoàn tất. Thứ tự này quan trọng: task marker phải phụ thuộc vào mọi bước ghi và validation cần thiết, chỉ chạy sau khi chúng thành công. Nếu một task trước đó thất bại, marker không được phát hành.

Nhìn vào thứ tự trong ví dụ, còn một hệ quả nữa: `delete_dataset()` xóa bản cũ trước khi `generate_dataset()` tạo bản mới. Nếu bước tạo thất bại giữa chừng, marker không xuất hiện nhưng bản hợp lệ trước đó cũng đã mất. Readiness Marker không cung cấp rollback hay thay thế nguyên tử. Nếu consumer cần tiếp tục đọc dữ liệu hợp lệ trong lúc rebuild, hãy tạo output theo version hoặc path riêng; chỉ chuyển điểm đọc sang bản mới sau khi nó hoàn tất.

Marker vẫn là hợp đồng giữa producer và consumer; nó không tự khóa dữ liệu, ngăn lần ghi muộn hay buộc consumer phải tuân thủ.

## 22. Đánh dấu partition bằng partition kế tiếp chỉ là quy ước

Nếu job ghi partition theo giờ, consumer đôi khi coi partition 10 đã sẵn sàng khi producer bắt đầu ghi partition 11. Ý tưởng là producer đã rời khoảng trước để chuyển sang khoảng kế tiếp. Đây là quy ước ngầm: không có marker tường minh nào xác nhận partition 10 đã đóng, nên hai bên phải thống nhất cách hiểu và rủi ro trước khi dùng.

Quy ước này chỉ hợp lệ nếu producer không quay lại sửa partition cũ, hoặc nếu mọi lần sửa đều được công bố lại và downstream có thể chạy lại. Nếu partition theo event time, event đến trễ lúc 12:00 vẫn có thể thuộc partition 09:00. Consumer đã xử lý partition 09:00 sẽ không tự biết nó phải cập nhật.

Cần chọn một trong hai hợp đồng: partition đã đóng thì bất biến; hoặc partition có thể sửa và producer phát phiên bản/readiness signal mới. Nếu không, “đã có partition kế tiếp” chỉ là phỏng đoán về tính đầy đủ.

## 23. External trigger đánh thức pipeline khi dữ liệu đến bất quy tắc

Một dataset feature có thể chỉ được cập nhật khi quy trình upstream hoàn tất, trong khi bộ lập lịch lại chạy job mỗi ngày. Những lần chạy không có dữ liệu mới vẫn tốn tài nguyên. Đây là ví dụ trong sách để đặt câu hỏi: khi đầu vào đến không theo lịch, có nên chờ producer báo thay vì liên tục đi hỏi?

**External Trigger** khởi chạy workflow hoặc job khi một sự kiện bên ngoài cho biết có việc cần làm. Mẫu này thường có ba bước:

1. **Đăng ký nhận sự kiện** từ nguồn hoặc notification channel.
2. **Kiểm tra và diễn giải notification.** Nếu event bus lọc được loại sự kiện cần thiết, có thể đặt điều kiện tại đó; nếu không, handler phải tự loại event không liên quan và kiểm tra dữ liệu đầu vào.
3. **Chuyển sang nơi xử lý.** Handler có thể gọi orchestration để chạy một chuỗi task, hoặc chạy trực tiếp một job nhỏ. Một notification có thể đánh thức một pipeline; nếu nhiều pipeline phụ thuộc cùng dữ liệu, nó cũng có thể được chuyển cho nhiều consumer.

| Cách đánh thức | Cơ chế | Điểm cần cân nhắc |
| --- | --- | --- |
| **Pull** | Bộ lập lịch định kỳ hỏi xem điều kiện đã thỏa chưa. | Các lần hỏi khi chưa có dữ liệu tạo chi phí và độ trễ phụ thuộc chu kỳ. Cách này hữu ích khi nguồn không thể gửi sự kiện hoặc consumer cần tự giới hạn nhịp truy vấn. |
| **Push** | Producer hoặc dịch vụ trung gian gửi notification khi có thay đổi. | Tránh polling rỗng, nhưng handler phải chịu được event trùng, đến sai thứ tự, đến muộn hoặc không được xử lý thành công. |

Ở đây, pull là polling để quyết định lúc bắt đầu workflow; nó không phải truy vấn incremental bằng delta column để so sánh với CDC đọc log nguồn. Hai câu hỏi đó thường xuất hiện gần nhau trong thiết kế ingestion, nhưng chúng không cùng một cơ chế.

Một notification chỉ là tín hiệu, không tự chứng minh toàn bộ dataset đã sẵn sàng. Nếu một bảng gồm nhiều file hoặc partition, sự kiện “file vừa tạo” có thể đến trước các file còn lại. Handler cần kiểm tra hợp đồng đầu vào—chẳng hạn manifest, phiên bản công bố hoặc readiness marker—rồi mới cho downstream đọc. Điều này nối External Trigger với Readiness Marker ở mục trước: marker trả lời “đã đủ dữ liệu chưa?”, còn trigger trả lời “khi nào nên bắt đầu kiểm tra hoặc xử lý?”.

### Gửi đủ ngữ cảnh để lần chạy có thể giải thích và lặp lại

Sách nhấn mạnh rằng một lời gọi kiểu “ping, hãy chạy” không giúp người vận hành biết lần chạy bắt đầu vì sao và cần xử lý đầu vào nào. Hãy giữ lại event hoặc notification envelope cùng các thông tin như nguồn, dataset/partition, object hay phiên bản, phiên bản handler, event time, processing time và mã lần chạy. Có thể nghĩ về envelope ở mức khái niệm như sau; cấu trúc thực tế phụ thuộc dịch vụ phát sự kiện:

```json
{
  "event_id": "evt-2026-11-04-001",
  "source": "feature-publisher",
  "dataset": "daily_features",
  "object": "features/2026-11-04/part-000.parquet",
  "event_time": "2026-11-04T01:00:00Z",
  "received_at": "2026-11-04T01:00:03Z",
  "handler_version": 2
}
```

`event_time` nói sự kiện thuộc thời điểm nghiệp vụ nào; `received_at` cho biết hệ thống nhận nó lúc nào. Chênh lệch giữa hai mốc giúp nhận ra dữ liệu đến trễ. Mã sự kiện hoặc khóa idempotency ổn định giúp handler nhận diện lần giao lại, ghi dấu xử lý và tránh tạo tác dụng phụ lần nữa. Nếu cần thử lại sau lỗi, giữ được notification gốc và ngữ cảnh của nó quan trọng hơn việc chỉ ghi lại một dòng “job failed”.

Ví dụ trong sách dùng S3 gọi Lambda, rồi Lambda gọi Airflow. Hàm Lambda giải mã object key bằng `unquote_plus` vì key trong S3 notification được URL/form-encode: `red flower.jpg` có thể xuất hiện thành `red+flower.jpg`. Đây là chi tiết dễ làm handler đọc sai đường dẫn nếu coi chuỗi trong event là tên file đã giải mã. Với event S3 `PUT`/`DELETE`, trường `sequencer` có thể so thứ tự các sự kiện trên **cùng một object key**; nó không tạo ra thứ tự chung giữa các key khác nhau. Notification S3 được giao theo cơ chế ít nhất một lần và không bảo đảm đến đúng thứ tự phát sinh, nên consumer vẫn phải xử lý trùng và chọn quy tắc cho event cũ đến muộn.

### Trigger Airflow là bắt đầu lần chạy, không phải xác nhận pipeline đã xong

Trong ví dụ sách, DAG không được lập lịch định kỳ (`schedule_interval=None`); Lambda gọi API Airflow để tạo DAG run và truyền thông tin event. API trả lời rằng yêu cầu tạo run đã được nhận không có nghĩa các task trong DAG đã thành công. Nếu caller cần biết kết quả cuối, nó phải theo dõi trạng thái run hoặc nhận tín hiệu hoàn tất riêng.

Tên cấu hình và API thay đổi theo phiên bản. Ví dụ trong sách dùng `schedule_interval=None`, endpoint `/api/v1` và Basic authentication. Với tài liệu Airflow 3.3 hiện hành, DAG không chạy theo lịch dùng `schedule=None`; public REST API tạo run ở `/api/v2/dags/{dag_id}/dagRuns` và có thể truyền `conf`. Authentication phải theo cấu hình của deployment, không nên sao chép một thông tin đăng nhập cố định vào mã nguồn. Khi thử lại một request bị timeout, hãy dùng một `dag_run_id` ổn định cho cùng event và kiểm tra run đã tồn tại chưa; API có thể trả conflict nếu request đó đụng một run đã có. Nếu mỗi lần retry sinh ID mới, một event có thể khởi chạy nhiều DAG run.

Ví dụ DAG còn đặt `max_active_runs=5` và `depends_on_past=False`. Cấu hình đầu giới hạn số DAG run đang hoạt động của DAG ở mức năm; khi chạm giới hạn, scheduler chưa tạo thêm run đang hoạt động. Cấu hình sau không buộc task của run hiện tại phải chờ task cùng loại ở run trước thành công. Đây là giới hạn đồng thời và quan hệ phụ thuộc giữa các run, không phải cơ chế chống xử lý trùng event: vẫn cần định danh run ổn định và kiểm tra event đã được xử lý hay chưa. Nếu mỗi lần giao lại tạo một `dag_run_id` mới, event trùng vẫn có thể thành run riêng khi còn chỗ dưới giới hạn.

Mẫu code của sách tạo ID từ `ctx.aws_request_id`, tức request ID gắn với lần gọi Lambda. ID này hữu ích để nối log và lần chạy với request đã kích hoạt hàm. Nhưng S3 gửi notification theo cơ chế ít nhất một lần, nên không thể mặc định request ID là khóa nghiệp vụ ổn định giữa các lần giao lại. Đây là hệ quả thiết kế suy ra từ hai cơ chế: khóa chống trùng nên bắt nguồn từ định danh event hoặc phiên bản object mà producer gửi, còn request ID của Lambda dùng để truy vết lần thực thi.

Callout ở trang 100 nhắc rằng các đoạn code trong sách ưu tiên dễ đọc; ví dụ có thể viết credential cố định để minh họa, nhưng tác giả nói rõ hardcode credential trong code là thực hành không an toàn vì bí mật có thể bị lộ. Hãy lấy cấu hình xác thực từ secret store hoặc cơ chế cấu hình an toàn phù hợp với deployment. Đây là cảnh báo bảo mật của chính tác giả và là điểm nối sang các pattern bảo mật ở Chương 7, không phải lý do để sao chép credential trong ví dụ.

Các lớp giao nhận có thể retry khác nhau. S3 notification được giao ít nhất một lần; với lời gọi Lambda bất đồng bộ, Lambda mặc định thử lại lỗi hàm thêm hai lần, và một event vẫn có thể bị gọi lặp dù lần xử lý trước không báo lỗi. Event có thể bị loại khi quá tuổi hoặc hết lượt retry. Tùy dịch vụ, cần cấu hình hàng đợi lỗi hoặc on-failure destination, giám sát, và quy trình replay. Phân biệt nơi lưu event lỗi với logic retry của broker, Lambda, handler và Airflow; “có dead-letter queue” không tự làm cả pipeline có thể phục hồi.

Cuối cùng, tránh để handler tự kích hoạt vô hạn: nếu Lambda được đánh thức khi có object mới trong một prefix S3, việc ghi output vào chính prefix đó có thể gọi lại hàm. Tách bucket hoặc giới hạn trigger ở prefix đầu vào. Các chi tiết này thuộc S3/Lambda cụ thể; pattern tổng quát vẫn là: nhận sự kiện, xác định input và hợp đồng sẵn sàng, khởi chạy công việc có định danh ổn định, rồi giữ đủ dấu vết để quan sát và xử lý lại.

## 24. Ghép pattern thành một đường nạp có thể công bố

Một pipeline thực tế có thể gồm các lớp sau:

1. **Bootstrap**: chụp snapshot đầy đủ của bảng nguồn vào một generation ẩn.
2. **Catch-up**: áp dụng CDC sau ranh giới snapshot, giữ delete và thứ tự nguồn cần thiết.
3. **Validate**: kiểm tra phạm vi partition, số dòng hoặc invariant đã thỏa thuận.
4. **Publish**: đổi con trỏ/view/manifest sang generation đã xác minh và ghi readiness cho đúng phiên bản.
5. **Continue**: tiếp tục nhận thay đổi mới theo checkpoint.
6. **Optimize**: compaction và cleanup theo chính sách riêng, không nhầm với bước công bố.
7. **Trigger**: phát sự kiện cho downstream hoặc để consumer dò readiness theo quy ước.

Không phải hệ nào cũng cần tất cả các bước. Điều quan trọng là tách ba mốc: dữ liệu đã được đọc từ nguồn; dữ liệu đã được ghi và kiểm tra ở đích; dữ liệu đã được công bố cho consumer. Checkpoint nguồn không tự nói output đã được công bố.

## 25. Ví dụ chính: nạp bảng orders lớn rồi bắt kịp thay đổi

Giả định database nguồn có hàng chục triệu orders. Ta cần baseline đầy đủ ở Bronze và muốn downstream bắt đầu khi bản sao không còn thiếu phần thay đổi đã cam kết. Connector/database cung cấp snapshot nhất quán cùng vị trí log p0. Các thay đổi có khóa order ổn định; update được áp dụng lên row cùng khóa và delete được biểu diễn đúng ở đích.

| Thời điểm | Nguồn / pipeline | Đích và điều consumer được phép thấy |
| --- | --- | --- |
| T0 | Mở snapshot tại ranh giới p0 | Consumer tiếp tục đọc generation cũ |
| T1 | Quét orders trong snapshot | Ghi vào generation mới, chưa công bố |
| T2 | Nguồn commit order o-42, đổi trạng thái thành shipped ở p1 | CDC xếp thay đổi sau p0 vào luồng |
| T3 | Nguồn xóa order o-17 ở p2 | CDC phát delete; bản sao phải xóa hoặc ghi tombstone |
| T4 | Snapshot kết thúc; áp dụng p1, p2 và bắt kịp đến p37 | Kiểm tra baseline, thay đổi và mốc tiến độ |
| T5 | Công bố generation mới cùng version/checkpoint p37 | Consumer bắt đầu từ phiên bản hoàn tất |
| T6 | Nhận p38 trở đi | Tiếp tục duy trì bản sao |

p0 và p37 là vị trí log minh họa, không phải loại số mà mọi database dùng. Ta giả định connector có protocol nối snapshot và log, output có khóa để upsert/delete, và việc công bố phiên bản là nguyên tử hoặc được che bởi manifest/view. Nếu connector chỉ bắt đầu CDC sau khi quét snapshot mà không có ranh giới chung, p1 có thể bị mất.

Mốc p37 cũng không có nghĩa mọi event có event time trước một giờ nào đó đã xuất hiện. Nó chỉ mô tả tiến độ capture/apply theo nguồn. Watermark event-time thuộc câu hỏi khác.

## 26. Đổi một điều kiện: marker xuất hiện trước file cuối

Giả sử downstream thấy READY lúc 10:00:00, còn file cuối được ghi xong lúc 10:00:04. Consumer mở dataset ngay khi thấy marker và tính tổng trên các file hiện có. Nó sẽ công bố kết quả thiếu một phần. Marker báo sai điều kiện vì producer tạo nó trước bước cuối.

Cách sửa là tạo readiness sau khi mọi file và metadata cần thiết đã ghi thành công, xác minh generation/partition đúng, rồi mới publish marker hoặc commit. Nếu lần ghi thất bại, marker không xuất hiện; consumer tiếp tục chờ hoặc nhận tín hiệu lỗi. Nếu cùng thư mục có marker cũ, mỗi lần chạy nên có version hoặc path riêng để không tái sử dụng tín hiệu cũ.

## 27. Tự kiểm tra: dữ liệu hôm qua đến muộn

Consumer đã xử lý partition theo event time cho ngày thứ Hai. Vào thứ Tư, một thiết bị gửi thêm row có event time thứ Hai. Theo hợp đồng partition bất biến, consumer sẽ không thấy row mới. Theo hợp đồng partition có thể thay đổi, producer phải công bố phiên bản mới hoặc gửi tín hiệu để consumer chạy lại phần bị ảnh hưởng.

Không nên dùng event-time watermark hoặc việc đã có partition thứ Ba làm bằng chứng rằng row thứ Hai không thể đến nữa, trừ khi hợp đồng nguồn bảo đảm điều đó. Nếu nghiệp vụ cần chốt tuyệt đối, cần quy trình đóng dữ liệu/đối soát riêng ngoài mốc xử lý stream.

## 28. Tóm lại: giữ riêng tiến độ, tính đầy đủ và công bố

Phần tổng kết Chương 2 nhắc lại rằng ingestion không chỉ là một cổng nhận dữ liệu chạy một lần. Full load, incremental load, CDC, replication, compaction, readiness và trigger giải quyết các vấn đề khác nhau; ta có thể dùng chúng ở bước extract của ETL/ELT hoặc bên trong một job nghiệp vụ. Pattern chỉ hữu ích khi điều kiện của nó khớp với nguồn, đích và cách người dùng tiêu thụ dữ liệu.

Hai cảnh báo trong phần tổng kết nối các pattern với rủi ro thực tế. Không có readiness marker, consumer có thể đọc một dataset còn thiếu file hoặc partition. Không có compaction phù hợp, lakehouse có thể tốn nhiều lần gọi API để liệt kê và mở quá nhiều file nhỏ; compaction giảm loại chi phí đó nhưng vẫn cần compute, I/O và quy tắc công bố/cleanup an toàn. Đây là hệ quả mà tác giả nêu, không phải con số bảo đảm cho mọi lakehouse.

Replication ưu tiên giữ nguyên dữ liệu cùng metadata; transformation replication đổi dữ liệu trước khi chia sẻ. Readiness marker và external trigger giúp điều phối consumer, nhưng chúng trả lời hai câu hỏi khác nhau: dữ liệu đã đủ chưa, và lúc nào nên bắt đầu kiểm tra hoặc xử lý? Trước khi cho downstream đọc, hãy trả lời ba câu: nguồn đã được đọc đến đâu, đích đã ghi và xác minh phần nào, và phiên bản nào đã được công bố? Ba câu trả lời này mới cho biết pipeline đang tiến độ, đang đầy đủ hay đã sẵn sàng.

Bốn chú thích cuối chương là đường đọc tiếp, không phải phần giải thích đầy đủ trong Chương 2: Proxy Pattern được trình bày ở Chương 4; Debezium còn có Embedded Engine và Server bên cạnh Kafka Connect; phần chuyên sâu về MirrorMaker 2 được dẫn sang tài liệu Apache; còn vấn đề small-file được dẫn tới Rukmani Gopalan, *The Cloud Data Lake* (O’Reilly, 2023), Chương 4–5. Để xem cơ chế chi tiết, tiếp tục ở [Proxy Pattern](/vi/notes/messaging/pipeline-idempotency-updates-and-immutable-data/) và [Kafka Connect cùng hợp đồng CDC](/vi/notes/messaging/connectors-cdc-and-pipeline-contracts/); phần MirrorMaker 2 có trong tài liệu [Kafka Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/). Các chú thích chỉ chỉ đường tới nguồn sâu hơn, không tự bổ sung cơ chế mà Chương 2 chưa giải thích.

Ingestion cũng mới là một chặng của xử lý dữ liệu. Tác giả kết thúc chương bằng lời nhắc rằng các bước processing có những kiểu lỗi riêng; Chương 3 chuyển sang chúng. Để đi tiếp từ đây, xem [Record lỗi, duplicate, dữ liệu muộn và filtering](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/).

## Nguồn đọc và đối chiếu

- *Data Engineering Design Patterns*, Preface and “How to Use This Book”, PDF pp. 10–17 (p. 17 only resolves the repository sentence continuing from p. 16): pattern origin, anatomy, trade-offs, reader background, and companion-code setup.
- *Data Engineering Design Patterns*, Chapter 1, “Introducing Data Engineering Design Patterns”, PDF tr. 24–35: phép ví pattern như công thức, ngữ cảnh/tái sử dụng/hệ quả, ví dụ Dead-Letter tr. 26–27, lộ trình Chương 2–10 tr. 29–31 và case study blog analytics. Figure 1-1 tr. 32 cùng footnotes về Gang of Four, backfill và Medallion tr. 35 đã được đối chiếu.
- *Data Engineering Design Patterns*, Chapter 2, “Data Ingestion Design Patterns”: Full Loader và các ví dụ công bố phiên bản, PDF tr. 36–45; Incremental Loader, delta column, partition, delete, backfill và ví dụ Airflow/Spark, PDF tr. 46–54; CDC qua Debezium/PostgreSQL, Change Data Feed của Delta Lake, Replication và Passthrough Replicator, PDF tr. 55–67; độ trễ replication, Kafka/object replication, Transformation Replicator, PII, schema drift và projection SQL/Spark, PDF tr. 68–77; Compactor, chi phí small-file, table/Kafka compaction và ranh giới cleanup, PDF tr. 78–84; Data Readiness, Readiness Marker, partition marker, `_SUCCESS`, Airflow FileSensor và task công bố cuối DAG, PDF tr. 85–91; Event Driven và External Trigger, push so với pull, truyền ngữ cảnh, cùng ví dụ S3/Lambda/Airflow, PDF tr. 92–99; phần tổng kết Chapter 2, cảnh báo về credential trong ví dụ, và các chú thích dẫn sang Proxy, Debezium Embedded Engine/Server, MirrorMaker 2 cùng tài liệu small-file, PDF tr. 100–101.
- Đối chiếu sản phẩm: [Amazon Redshift column-level GRANT](https://docs.aws.amazon.com/redshift/latest/dg/r_GRANT.html); [Delta Lake table utilities](https://docs.delta.io/delta-utility/); [Apache Iceberg 1.9.2 maintenance](https://iceberg.apache.org/docs/1.9.2/maintenance/); [Apache Iceberg Spark procedures](https://iceberg.apache.org/docs/1.9.2/spark-procedures/); [Apache Hudi 1.2.0 compaction](https://hudi.apache.org/docs/1.2.0/compaction/) và [cleaning](https://hudi.apache.org/docs/1.2.0/cleaning/); [Apache Kafka 4.4 topic configurations](https://kafka.apache.org/44/configuration/topic-configs/) và [Kafka 4.1 log compaction design](https://kafka.apache.org/41/design/design/#log_compaction); [Apache Airflow 3.3 Sensors](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html); [Hadoop 3.4.3 Manifest Committer Protocol](https://hadoop.apache.org/docs/r3.4.3/hadoop-mapreduce-client/hadoop-mapreduce-client-core/manifest_committer_protocol.html); [PostgreSQL 18 VACUUM](https://www.postgresql.org/docs/18/sql-vacuum.html); [Amazon Redshift VACUUM](https://docs.aws.amazon.com/redshift/latest/dg/r_VACUUM_command.html). Đã đối chiếu các thao tác được nêu, không xem chúng là một chuẩn compaction/cleanup thống nhất.
- *Data Engineering Design Patterns*, Appendix, “Summary of Patterns”, PDF tr. 702–730: đối chiếu use case và gotcha của các pattern ingestion.
- Tài liệu [Debezium PostgreSQL connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html): đối chiếu snapshot, luồng thay đổi và vị trí WAL hiện hành; cấu hình phụ thuộc phiên bản database/connector.
- Tài liệu [Apache Kafka 4.1, Log Compaction](https://kafka.apache.org/41/design/design/#log_compaction) và [Kafka 4.2 topic configs](https://kafka.apache.org/42/configuration/topic-configs/): giới hạn log compaction theo key, tombstone và cleanup nền.
- Tài liệu [Delta Lake Change Data Feed](https://docs.delta.io/delta-change-data-feed/): ví dụ row-level changes, mốc version và retention.
- Tài liệu [Kafka 4.4 Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/): đối chiếu vai trò MirrorMaker 2 trong sao chép topic giữa các Kafka cluster; đây là replication liên cluster, khác replication trong cùng cluster.
- Tài liệu [Amazon S3 Replication](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication.html) và [S3 Replication Time Control](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-time-control.html): đối chiếu cấu hình, độ trễ, chỉ số và điều kiện của một sản phẩm cụ thể; các mốc SLA có phạm vi và điều kiện riêng.
- Tài liệu [BigQuery `SELECT * EXCEPT`](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/query-syntax.md) và [Databricks `*` clause](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-star): đối chiếu cú pháp bỏ cột và giới hạn dialect.
- Tài liệu [PySpark DataFrame API](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/dataframe.html) và [`DataFrame.drop`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.drop.html): đối chiếu thao tác bỏ cột và `sortWithinPartitions`; API này chỉ sắp trong từng Spark partition.
- Tài liệu [AWS CLI `s3 sync`](https://docs.aws.amazon.com/cli/latest/reference/s3/sync.html): `--delete` xóa object chỉ có ở đích; nếu dự định bật xóa, có thể dùng `--dryrun` để xem trước.
- Tài liệu [Apache Airflow Sensors](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html): sensor chờ một điều kiện; `poke` giữ worker slot, `reschedule` nhả slot giữa các lần kiểm tra.
- Tài liệu [Apache Airflow template reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html): `ds` là logical date ở DAG run có logical date; data interval dành cho phạm vi thời gian dữ liệu, còn `run_id` định danh lần chạy.
- Tài liệu [Airflow Amazon Glue Catalog partition sensor](https://airflow.apache.org/docs/apache-airflow-providers-amazon/stable/_modules/airflow/providers/amazon/aws/sensors/glue_catalog_partition.html), [Google Cloud BigQuery sensors](https://airflow.apache.org/docs/apache-airflow-providers-google/stable/_api/airflow/providers/google/cloud/sensors/bigquery/index.html) và [Databricks operators/sensors](https://airflow.apache.org/docs/apache-airflow-providers-databricks/stable/operators/index.html): đối chiếu các integration hiện hành; tên operator và khả năng cụ thể tùy provider version.
- Tài liệu [Apache Airflow event-driven scheduling](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/event-scheduling.html): ví dụ hiện hành về kích hoạt DAG từ sự kiện bên ngoài.
- Tài liệu [Airflow 3.3 Dag Runs](https://airflow.apache.org/docs/apache-airflow/stable/dag-run.html), [FAQ](https://airflow.apache.org/docs/apache-airflow/3.3.1/faq.html), [cấu hình Airflow 3.3.1](https://airflow.apache.org/docs/apache-airflow/3.3.1/configurations-ref.html) và [public REST API](https://airflow.apache.org/docs/apache-airflow/stable/stable-rest-api-ref.html): `schedule=None`, tạo run từ bên ngoài, truyền `conf`, endpoint DAG Run API v2 và phản hồi conflict; `max_active_runs` giới hạn số run hoạt động còn `depends_on_past` kiểm soát phụ thuộc giữa task của các run. Đây là đối chiếu phiên bản mới với ví dụ API cũ trong sách; không phải cam kết chạy đúng một lần.
- Tài liệu [Amazon S3 Event Notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html), [cấu trúc event](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-content-structure.html) và [Lambda context](https://docs.aws.amazon.com/lambda/latest/dg/python-context.html): S3 giao ít nhất một lần và có thể không đúng thứ tự; object key được URL/form-encode; `sequencer` chỉ so thứ tự trên cùng key; Lambda context cung cấp request ID của invocation. Việc cần khóa nghiệp vụ ổn định riêng là kết luận thiết kế từ các semantics này, không phải bảo đảm exactly-once. [Hướng dẫn tránh vòng lặp S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html) giải thích vì sao hàm ghi vào bucket đang kích hoạt nó có thể tự gọi lại.
- Tài liệu [AWS Lambda xử lý lỗi bất đồng bộ](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html), [cấu hình invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-configuring.html) và [lưu invocation record](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-retain-records.html): số lần retry mặc định với lỗi hàm, giới hạn tuổi event, giao trùng và dead-letter/on-failure destination. Đây là hành vi riêng của Lambda, không phải bảo đảm chung cho mọi trigger system.

Các số p0, p37, tên bảng, row và thời điểm trong ví dụ là minh họa; chúng không mô tả benchmark hay connector đã chạy. Cách gắn snapshot với log, publish version và dọn storage phải được xác nhận theo đúng sản phẩm đang dùng.
