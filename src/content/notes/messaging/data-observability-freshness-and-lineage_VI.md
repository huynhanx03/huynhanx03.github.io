---
title: "Data observability: độ mới, phát hiện bất thường và lineage"
category: "Messaging"
tags: ["data-engineering", "observability", "freshness", "lineage"]
description: "Theo dõi dữ liệu có còn được tạo đúng nhịp, pipeline có xử lý kịp thời và có thể lần ngược dataset đến job, cột và dòng nguồn hay không."
updated: 2026-11-05
translationKey: "messaging/data-observability-freshness-and-lineage"
---

Một pipeline có thể kết thúc với trạng thái thành công nhưng bảng mà nó tạo ra vẫn cũ. Ví dụ, job đồng bộ chạy mỗi 15 phút. Lần cuối dữ liệu nguồn được cập nhật là 08:10. Đến 09:00, job vẫn khởi chạy và kết thúc sau hai phút vì không có bản ghi mới để đọc. Schema đúng, không có hàng nào vi phạm constraint, và scheduler báo xanh. Tuy vậy, dashboard phía sau đang dùng dữ liệu cũ gần một giờ.

Các kiểm tra chất lượng trả lời câu hỏi “những dữ liệu đã quan sát có hợp lệ không?”. Chúng không tự trả lời được “dữ liệu đáng ra phải đến chưa?” hay “ai đã tạo ra bảng này?”. Chương 10 của *Data Engineering Design Patterns* bổ sung hai việc còn thiếu: **detection** để phát hiện vấn đề về dữ liệu và thời gian; **tracking** để lần theo quan hệ giữa dataset, cột và các bước xử lý.

Các lớp audit, constraint và schema compatibility của chương trước được giải thích riêng trong [bài về chất lượng dữ liệu và tiến hóa schema](/vi/notes/messaging/data-quality-enforcement-and-schema-consistency/).

AWAP có thể kiểm tra dữ liệu rất tốt nhưng vẫn không phát hiện được sự cố upstream khiến job không chạy hoặc không tạo ra output. Vì vậy, observability còn phải theo dõi chính luồng dữ liệu và quá trình xử lý.

## Job xanh và dữ liệu mới là hai tín hiệu khác nhau

Trạng thái của job mô tả việc thực thi: task có chạy, có lỗi và có trả mã thành công hay không. Độ mới mô tả thời điểm dữ liệu thật sự được tạo hoặc cập nhật. Hai trạng thái có thể lệch nhau: job có thể chạy thành công với đầu vào rỗng, hoặc ghi lại metadata mà không đưa thêm bản ghi nào vào dataset.

Một bộ quan sát dữ liệu vì thế cần kiểm tra nhiều câu hỏi riêng:

| Câu hỏi | Dấu hiệu cần theo dõi | Cơ chế phù hợp |
| --- | --- | --- |
| Dòng dữ liệu có ngừng đến không? | Thời điểm ghi nhận dữ liệu gần nhất so với nhịp dự kiến | Flow interruption detector |
| Lượng dữ liệu có bất thường không? | Số dòng, kích thước hoặc phân bố giữa các partition | Skew detector |
| Consumer đang chậm bao xa? | Đơn vị mới nhất đã tạo so với đơn vị đã xử lý | Lag detector |
| Một lần chạy có vượt thời hạn không? | Thời gian chạy hoặc độ trễ của mỗi bản ghi | SLA misses detector |
| Dữ liệu đến từ đâu và ảnh hưởng ai? | Quan hệ input, job, output và nhóm sở hữu | Dataset tracker |
| Một cột hoặc dòng được tạo từ đâu? | Phụ thuộc ở mức cột hoặc dấu vết trên bản ghi | Fine-grained tracker |

Kiểm tra schema xác nhận dữ liệu quan sát được có trường và kiểu mong đợi; kiểm tra volume xác nhận có đủ dữ liệu theo hợp đồng hay không. Nếu batch rỗng, một validator dựa vào schema vẫn có thể trả thành công, trong khi không có gì để kiểm tra về dữ liệu mới. Ngưỡng volume tối thiểu chỉ có ý nghĩa khi lịch nguồn cam kết có dữ liệu trong cửa sổ đó; ngày nghỉ hoặc một nguồn vốn phát không đều cần ngoại lệ đã định rõ.

OpenTelemetry cung cấp các tín hiệu telemetry như metrics, traces và logs để quan sát hành vi lúc chạy. Chúng có thể cho biết job phát sinh độ trễ, số bản ghi giảm hay một lời gọi qua nhiều dịch vụ bị lỗi. Chúng không tự suy ra rằng bảng A được tạo từ topic B bằng phép biến đổi C. Quan hệ dữ liệu đó cần được khai báo hoặc trích xuất bằng cơ chế lineage. Đây là hai góc nhìn bổ sung nhau, không phải hai tên cho cùng một hệ thống.

## Flow Interruption Detector: dữ liệu có đến đúng nhịp không?

Flow interruption detector phát hiện luồng dữ liệu bị gián đoạn. Ví dụ mở đầu của sách là một job streaming đồng bộ dữ liệu lên object storage để nhiều batch job của các nhóm khác dùng. Sau bảy tháng chạy ổn, job vẫn đọc input nhưng âm thầm không ghi output; hệ thống không báo lỗi, và nhóm chỉ biết khi consumer phàn nàn vì không có dữ liệu mới. Detector giúp phát hiện tình trạng thiếu output trước khi phải chờ phản hồi từ consumer.

Trước khi đặt ngưỡng, ta phải biết nhịp đến bình thường. Nếu nguồn được kỳ vọng gửi ít nhất một bản ghi mỗi phút, có thể cảnh báo khi một phút không có bản ghi. Đây chỉ là ngưỡng minh họa: nếu nguồn bình thường phát hàng trăm sự kiện mỗi phút, kiểm tra xem có ít nhất một bản ghi là quá lỏng. Nếu nguồn chỉ phát dữ liệu theo từng đợt và thường yên lặng năm phút, kiểm tra từng phút sẽ tạo cảnh báo giả. Khi đó, ta theo dõi một cửa sổ và chỉ báo khi khoảng không có dữ liệu dài hơn thời gian chờ đã chấp nhận.

Hình 10-1 đặt hai cách cạnh nhau. Khác biệt nằm ở khoảng thời gian được đánh giá: luồng liên tục được kiểm tra theo từng đơn vị thời gian, còn luồng không đều được nhìn qua nhiều mốc liên tiếp để chấp nhận khoảng lặng bình thường.

Cách kiểm tra phụ thuộc nơi lưu dữ liệu. Với bảng hoặc batch pipeline, có thể kiểm tra metadata như thời điểm sửa cuối. Cách này thường rẻ vì không cần đọc toàn bộ bảng, nhưng metadata có thể thiếu hoặc không chính xác cho mục đích này. Thay đổi schema có thể cập nhật metadata mà không thêm bản ghi mới. Nếu metadata không đủ, ta có thể lưu thời điểm cập nhật ở cấp dữ liệu, đếm số dòng theo từng cửa sổ rồi so sánh, hoặc theo dõi thời điểm file cuối cùng được ghi vào storage. Việc lưu lịch sử số đếm giúp so sánh nhưng tốn thêm chỗ và cần giữ ranh giới cửa sổ nhất quán.

Giả sử bảng được kỳ vọng nhận batch mỗi giờ. Nếu thời điểm có dữ liệu mới nhất vẫn là 08:10 sau 08:40, hệ thống có thể báo luồng quá hạn theo ngưỡng 30 phút. Nhưng tín hiệu phải phản ánh dữ liệu thật: thao tác compaction có thể ghi file mới dù không tạo dataset mới; thay đổi metadata có thể làm bảng trông như vừa cập nhật. Một ngưỡng dựa trên lưu lượng quá khứ cũng có thể báo sai khi có mùa cao điểm hoặc chiến dịch marketing. Vì vậy, cần xác định lịch nguồn, khoảng yên lặng hợp lệ và ý nghĩa của timestamp trước khi phát cảnh báo.

Chương minh họa detector ở nhiều lớp để cho thấy nguồn của tín hiệu có thể khác nhau. Với Kafka, counter số message đi vào topic được chuyển thành tốc độ ghi mỗi phút; nếu năm giá trị gần nhất đều bằng 0, Grafana gửi cảnh báo. Với PostgreSQL, ví dụ bật track_commit_timestamp rồi đọc commit timestamp của các bản ghi để tìm lần ghi gần nhất. Cách này chỉ có dữ liệu cho transaction sau khi tùy chọn được bật và thông tin commit có thể bị vacuum dọn; không nên xem đây như một dấu thời gian bền vững vô hạn. Với Delta Lake, producer phát metric thời điểm cập nhật sau khi ghi bảng. Metric producer giúp quan sát ý định ghi, nên nếu muốn chứng minh output đã publish, cần đo sau điểm commit phù hợp.

Với dữ liệu liên tục, kiểm tra “có bản ghi trong từng phút” hợp lý khi nguồn thật sự cam kết nhịp đó. Với dữ liệu không đều, kiểm tra cửa sổ tốt hơn. Không có một ngưỡng chung đúng cho mọi topic hoặc bảng; đặt ngưỡng quá ngắn tạo cảnh báo giả, gây alarm fatigue, tiêu hao nguồn lực và khiến đội ngũ kém nhạy với sự cố thật. Đặt ngưỡng quá dài lại khiến consumer chỉ biết dữ liệu đã cũ sau khi tác động xảy ra.

## Skew Detector: lượng dữ liệu có lệch khỏi mức hợp lý không?

Flow interruption hỏi có dữ liệu mới hay không. Skew detector hỏi lượng dữ liệu có khác thường hay bị phân bố mất cân đối không. Một batch vẫn có thể đến đúng giờ, nhưng chỉ chứa một nửa số bản ghi thường lệ vì producer gặp lỗi. Pipeline downstream chạy bình thường trên phần dữ liệu thiếu đó; nếu không kiểm tra volume, nó có thể xuất bản kết quả không đầy đủ.

Với batch hằng ngày, ta có thể so sánh lượng hôm nay với ngày trước đó. Chẳng hạn, nếu mức chấp nhận là ±50%, tỉ lệ giữa volume hiện tại và baseline phải nằm trong khoảng 0,5 đến 1,5. Batch có 480.000 dòng so với baseline 1.000.000 dòng cho tỉ lệ 0,48 nên bị giữ lại để xem xét. Mức so sánh có thể dựa trên số dòng, kích thước file hoặc metric phù hợp với pipeline. Ở hệ thống phân vùng, một cách khác là đo độ phân tán giữa các partition; tỉ lệ độ lệch chuẩn trên giá trị trung bình càng lớn thì phân bố càng mất cân đối. Các ví dụ trong sách lấy số dòng ước lượng từ pg_stat_user_tables của PostgreSQL hoặc kích thước log của từng partition Kafka, rồi so độ lệch chuẩn với trung bình. Một DAG Airflow khác chờ file partition kế tiếp xuất hiện, so kích thước file hiện tại với partition trước đó, và chỉ cho phép bước transform/load chạy khi tỉ lệ nằm trong khoảng 0,5–1,5. Với PostgreSQL, n_live_tup là số dòng ước lượng từ thống kê tích lũy chứ không phải phép đếm chính xác tức thời; dùng nó để báo xu hướng hoặc skew, không xem một chênh lệch nhỏ là sự thật tuyệt đối.

Baseline quan trọng không kém ngưỡng. Nếu doanh nghiệp có mùa vụ, ngày lễ hoặc chiến dịch marketing, so sánh với ngày liền trước có thể đánh dấu một biến động hợp lệ. Quy tắc nên xét cùng loại ngày, cùng cửa sổ hoặc lịch nghiệp vụ; đôi khi cần thống nhất với nhóm tạo dữ liệu về mức tăng giảm dự kiến.

Sách gọi một bẫy baseline là **fatality loop**: nếu dữ liệu hôm qua hỏng và chỉ bằng một phần ba bình thường, detector có thể giữ lần chạy đó làm baseline rồi báo nhầm dữ liệu đầy đủ hôm nay là lớn bất thường. Khi đó, lỗi ban đầu làm baseline sai, baseline sai lại khiến các lần chạy sau tiếp tục bị đánh dấu. Cách tốt nhất là yêu cầu producer sửa dữ liệu nguồn. Nếu chưa thể sửa trước lần chạy kế tiếp, hãy so với dataset của lần pipeline thành công gần nhất — chẳng hạn dữ liệu của hai ngày trước — thay vì lấy dataset hỏng hôm qua làm chuẩn.

Volume detector cũng không nên biến mọi chênh lệch thành lỗi chắc chắn. Nó phát hiện một thay đổi cần được giải thích; hành động tiếp theo có thể là dừng publish, cảnh báo, hoặc chấp nhận biến động theo chính sách đã thống nhất. Nếu đây là bước Audit trong AWAP, đặt nó trước khi dữ liệu được công bố để consumer không nhầm một tập dữ liệu thiếu thành kết quả hoàn chỉnh.

## Lag Detector: consumer đang chậm bao xa?

Sách mở đầu bằng sự cố được phát hiện sau một tuần: một streaming job đã xử lý nhiều hơn 30% dữ liệu so với lần chạy trước, nhưng nhóm bỏ lỡ email báo thay đổi; đến khi consumer downstream phàn nàn vì dữ liệu giao chậm, nhóm mới thấy tác động. Trước khi chọn cách tăng tài nguyên, họ cần đo consumer xử lý input nhanh đến đâu. Lag đo khoảng cách giữa đơn vị mới nhất producer đã tạo và đơn vị consumer đã xử lý. Trước tiên cần chọn đơn vị đúng với nguồn: offset hoặc thời điểm append cho Kafka, version commit cho Delta Lake, hay timestamp của partition cho bảng chia theo thời gian. Sau đó lấy đơn vị mới nhất có sẵn trừ đơn vị mới nhất consumer đã hoàn tất.

Ở nguồn phân vùng, phải tính lag riêng từng partition. Ví dụ, bảy partition có độ trễ lần lượt là 10, 5, 30, 2, 3, 5 và 3 giây. Tổng là 58 giây, nên trung bình chính xác khoảng 8,3 giây; sách làm tròn thành 8 giây. Con số trung bình nghe có vẻ ổn, nhưng partition chậm nhất đã trễ 30 giây. Sắp xếp các giá trị thành 2, 3, 3, 5, 5, 10, 30. Theo cách nội suy phân vị tuyến tính, P90 nằm ở hạng 6,4: nội suy giữa 10 và 30 cho ra 18 giây. Nếu P90 là x giây, điều đó có nghĩa khoảng 90% partition có lag không vượt x; không có nghĩa mọi partition đều trễ đúng x giây. P90/P95 cho thấy phần lớn partition đang ở đâu, còn MAX cho thấy trường hợp tệ nhất. Có thể theo dõi phân vị và MAX cùng lúc để vừa nhìn xu hướng chung vừa phát hiện một partition tụt lại.

Trung bình có thể che mất đuôi chậm. Ngược lại, MAX cao không tự chứng minh consumer bị lỗi: partition đó có thể nhận tải nhiều hơn các partition khác. Khi thấy lag tăng, hãy xem từng partition, tốc độ ingest và tốc độ xử lý trước khi tăng tài nguyên. Nếu dữ liệu bị dồn vào một partition, phân phối lại khóa hoặc tải có thể hữu ích hơn việc chỉ thêm worker.

Trong Example 10-8 và 10-9, listener của Spark Structured Streaming chạy sau mỗi microbatch, đọc offset Kafka mới nhất theo partition rồi so với offset đã xử lý trong `QueryProgress`. Nó gửi metric lag theo từng partition tới Prometheus Pushgateway. Nhãn partition giữ lại nơi đang tụt; gộp tất cả thành một số quá sớm có thể che mất partition chậm nhất.

Với Delta Lake, sách chuyển sang job Spark chạy theo lịch bằng trigger `availableNow`: job đọc toàn bộ dữ liệu đang có rồi dừng, còn checkpoint của Spark giữ tiến độ để không phải tự quản lý trạng thái. Consumer lấy version đã đọc từ `query.lastProgress`; sau khi producer commit dữ liệu, producer đọc version mới nhất bằng `DESCRIBE HISTORY`. Hiệu giữa version đã ghi và version đã đọc là số thay đổi consumer còn chưa theo kịp. Nếu hiệu vượt ngưỡng đã chấp nhận và tiếp tục tăng, lag có thể đang lớn dần. Hai phía phải đo cùng một đơn vị, và metric của producer phải được phát sau commit.

## SLA Misses Detector: một lần chạy có vượt thời hạn không?

SLA misses detector so thời gian xử lý với giới hạn đã đặt. Một batch bắt đầu lúc 06:00, cần xong trong 40 phút để downstream kịp tạo thống kê trước 08:00. Nếu job kết thúc lúc 06:42, nó đã trễ SLA dù cuối cùng vẫn thành công; hệ thống nên báo cho người vận hành và những consumer phụ thuộc. Trạng thái thành công nói công việc đã kết thúc; nó không nói công việc kết thúc đúng hạn.

Với batch, phép đo thường là thời điểm kết thúc trừ thời điểm bắt đầu. Với streaming xử lý theo microbatch hoặc cửa sổ, có thể đo từng lần xử lý. Nếu framework không có ranh giới cửa sổ phù hợp, có thể gắn thời điểm lúc đọc và lúc ghi cho mỗi bản ghi, rồi tổng hợp bằng MAX hoặc percentile để xem chậm nhất hay phần lớn bản ghi mất bao lâu.

Ví dụ Airflow trong sách gắn SLA 10 giây cho một task bằng tham số của phiên bản 2.10.2. Mốc đếm là lúc DagRun bắt đầu, không phải lúc task bắt đầu: nếu DagRun được lên lịch lúc 08:00 nhưng task chỉ chạy sau 08:00:10, task đã bị xem là trễ ngay khi vừa bắt đầu. Đây là khác biệt quan trọng giữa deadline của cả lần chạy và thời gian thực thi riêng của task. Chú thích 3 của sách còn gọi việc viết lại SLA là kế hoạch cho Airflow 3.1; tài liệu Airflow hiện nay cho thấy Deadline Alerts đã xuất hiện từ 3.1 và vẫn được đánh dấu experimental. Cơ chế mới đặt mốc tham chiếu, khoảng thời gian và callback tường minh. Bài học không đổi: nói rõ ta đo từ lúc nào và deadline áp dụng cho task, lần chạy hay dữ liệu nào.

Ví dụ streaming của chương dùng hai job Flink. Job đầu gắn `start_processing_time_unix_ms` vào bản ghi rồi ghi sang Kafka; job thứ hai đọc thời điểm đó cùng append time của record để tính thời gian pipeline xử lý. Các kết quả được gom theo cửa sổ event-time một phút và phát percentile tới hệ thống monitoring. Chú thích 2 của sách nhắc rằng processing-time window bám theo đồng hồ thực nên bản thân cửa sổ không bị trễ theo thời gian của nó; với event-time, bản ghi có thể đến sau thời điểm sự kiện được tạo. Nếu thay timestamp bắt đầu xử lý bằng event time do producer tạo, phép đo sẽ bao gồm cả độ trễ trước khi pipeline nhận record. Hai phép đo nhìn cùng một output nhưng trả lời hai câu hỏi khác nhau.

Cần phân biệt thời gian xử lý với thời gian đầu-cuối theo event time. Thời gian xử lý tính từ lúc consumer nhận hoặc đọc dữ liệu đến lúc ghi output; nó tập trung vào tốc độ xử lý của pipeline. SLA theo event time tính từ lúc sự kiện được tạo đến lúc output xuất hiện; nó phản ánh cả thời gian producer giữ dữ liệu, truyền tải và xử lý. Figure 10-2 minh họa bằng ba mốc: producer tạo sự kiện lúc 10:00, pipeline bắt đầu xử lý lúc 10:05 và ghi output lúc 10:06. Processing-time SLA là 1 phút, còn event-time SLA là 6 phút; 5 phút chênh lệch đã trôi qua trước khi consumer bắt đầu. Nếu producer mất kết nối rồi gửi dữ liệu đã buffer muộn, SLA event-time có thể bị trễ dù pipeline xử lý nhanh sau khi nhận dữ liệu. Vì vậy, một con số duy nhất có thể gộp nhầm lỗi upstream với độ trễ do chính consumer.

Lag và SLA liên quan nhưng không thay thế nhau. Một consumer bị giới hạn throughput có thể hoàn tất mỗi batch trong 40 phút như cam kết, nhưng nếu partition nóng tiếp tục nhận dữ liệu nhanh hơn tốc độ xử lý thì backlog và lag vẫn tăng. Ngược lại, batch hằng ngày có thể bắt đầu khi chưa có dữ liệu mới cần xử lý nên lag bằng không, rồi vẫn miss SLA vì chạy quá 40 phút. Hãy theo dõi cả tiến độ so với producer lẫn thời gian chạy của pipeline.

## Dataset Tracker: lần theo bảng, topic, job và nhóm sở hữu

Dataset tracker tạo đồ thị phụ thuộc giữa các container dữ liệu như bảng, thư mục, topic hoặc queue. Một output có thể được sinh từ nhiều input; mỗi dataset lại có nhóm chịu trách nhiệm. Figure 10-3 minh họa ba domain: Orders team biến Passed orders thành bảng Orders; Users team biến Registered users thành bảng Users; Enriched orders team kết hợp hai bảng thành Orders with users. Nếu schema của bảng cuối đổi kiểu, đồ thị cho biết phải lần theo hai nhánh nguồn và nhóm sở hữu thay vì dừng ở người tiêu thụ trực tiếp. Chú thích của hình liên hệ ownership theo domain với cách tổ chức data mesh; ở đây điều quan trọng là mỗi cạnh dữ liệu có thể chỉ ra nhóm cần phối hợp.

Có hai hướng thu thập. Dịch vụ quản lý có thể tự phân tích job, bảng và dashboard để tạo lineage. Sách nêu Databricks Unity Catalog và GCP Dataplex làm ví dụ: chúng thu thập quan hệ từ các workload và đối tượng mà nền tảng quản lý. Hướng này giảm công sức nhưng phụ thuộc vào loại nguồn và job được tích hợp; sách chỉ ra các lần nạp định kỳ qua BigQuery Data Transfer Service không tự tạo lineage. Tài liệu Google Cloud hiện tại cũng giữ rõ giới hạn đó, nên không được mặc định rằng một graph tự động bao phủ mọi đường dữ liệu.

Đây cũng là một ranh giới phụ thuộc nhà cung cấp. Trước khi chọn managed tracker, hãy kiểm tra dữ liệu lineage nào được thu thập, dịch vụ nào nằm ngoài phạm vi hỗ trợ và có thể xuất lịch sử sang định dạng dùng được ở hệ thống khác hay không. Nếu graph, metadata và lịch sử chỉ đọc được trong một nền tảng, việc đổi nhà cung cấp có thể làm mất một phần giá trị đã tích lũy. Đây là rủi ro vendor lock-in cần đánh giá cùng với công sức vận hành mà managed service tiết kiệm.

Với cách tự quản lý, có thể khai báo input/output ở orchestration layer để mỗi pipeline gửi quan hệ đến dịch vụ lineage; Airflow có thể tự tìm dependency ở các operator được hỗ trợ. Hoặc làm ở database layer: phân tích câu query đã chạy, chẳng hạn `SELECT ... FROM orders JOIN users ...`, rồi chuyển những bảng được tham chiếu thành cây phụ thuộc. Figure 10-4 cho thấy cả luồng: lớp xử lý trích xuất lineage, gửi qua Lineage API, lưu vào lineage database và cấp dữ liệu cho UI để người dùng lần theo. Cách này linh hoạt hơn, nhưng đội ngũ phải duy trì phần trích xuất khi thêm service, job type hoặc tương tác mới.

Cả hai hướng đều có giới hạn. Một dịch vụ trong cloud có thể chỉ nhìn được dịch vụ cùng nền tảng. Framework có thể tự trích metadata từ operator chuẩn nhưng không hiểu custom task. Một hàm Python tùy biến có thể đọc nhiều bảng theo logic runtime mà bộ trích xuất không thấy. Vì thế, một đồ thị trông liền mạch vẫn có thể thiếu cạnh; cần biết hệ thống hỗ trợ loại job nào và đánh dấu phần chưa quan sát được.

Chương minh họa cách nối Airflow và Spark với OpenLineage rồi xem DAG trong Marquez. Ví dụ Airflow đặt `OPENLINEAGE_URL`, cài provider và dựa vào extractor cho operator như `PostgresOperator`; Figure 10-5 cho thấy DAG cùng các quan hệ dữ liệu trong giao diện Marquez. Ví dụ Spark bật listener OpenLineage khi tạo `SparkSession` để gửi metadata của job và dataset. OpenLineage chuẩn hóa event quanh job, run, input, output và các facet bổ sung. Tài liệu provider Airflow hiện hành làm rõ hai mức thông tin: operator thường vẫn phát metadata cơ bản của task/DAG run, còn extractor được hỗ trợ mới bổ sung dataset input/output, SQL và chi tiết riêng của operator; `PythonOperator` chạy mã tùy ý thường không cho biết đầy đủ dữ liệu nào đã được đọc hoặc ghi. Vì phiên bản provider và Airflow phải tương thích, cấu hình trong sách là ví dụ của thời điểm xuất bản chứ không phải lệnh cài đặt bất biến. Chuẩn event giúp các hệ thống trao đổi lineage, nhưng không tự khám phá mọi dataset hay biến logic tùy chỉnh thành metadata.

## Fine-Grained Tracker: biết cột hoặc dòng đến từ đâu

Dataset lineage trả lời “bảng này phụ thuộc vào bảng hoặc topic nào?”. Fine-grained lineage đi sâu hơn: ở mức cột, nó xác định cột output được tính từ những cột input nào và qua phép biến đổi nào. Ví dụ sách tạo `user_with_address` bằng `CONCAT(u.first_name, d.delivery_address)` sau khi nối `users` với `addresses` theo `d.user_id = u.id`. Figure 10-6 lần từ cột output qua các nút `AS` và `CONCAT` đến đúng hai cột nguồn; khóa nối giúp truy vấn ghép hàng nhưng không phải một phần của biểu thức tạo giá trị này.

Sách nêu `system.access.column_lineage` của Databricks Unity Catalog và Microsoft Purview như những lựa chọn có sẵn. Đây là khả năng phụ thuộc nền tảng và phạm vi tích hợp, không phải lời hứa rằng mọi query đều có lineage. Tài liệu Unity Catalog hiện hành yêu cầu dữ liệu được quản lý/đăng ký theo phạm vi hỗ trợ; một số đường đọc theo path không hiện column lineage trong giao diện, và UDF có thể chỉ cho lineage ở mức bảng chứ không cho biết ánh xạ cột. Bảng lineage hệ thống giữ dữ liệu trong cửa sổ cuốn chiếu một năm. Tài liệu Microsoft Purview hiện hành cũng giới hạn column lineage cho một số luồng Power BI dùng Azure SQL Database làm nguồn; các nguồn khác không được hỗ trợ ở mức đó. Khi chọn công cụ, cần kiểm tra loại nguồn, phép biến đổi và nơi hiển thị mà công cụ thực sự hiểu.

Một hệ thống có thể phân tích SQL hoặc execution plan để dựng cây phụ thuộc. Cách này hiệu quả với các thao tác mà công cụ hiểu được, nhưng một UDF hay hàm tự viết có thể là hộp đen: bộ phân tích nhìn thấy đầu vào và đầu ra mà không biết chính xác cách tính. Muốn lineage chính xác, nhóm có thể phải cung cấp metadata cho logic tùy chỉnh hoặc chấp nhận rằng mức chi tiết chỉ đầy đủ với các phép biến đổi được hỗ trợ.

Ở mức dòng, ta muốn biết job nào đã tạo ra một record cụ thể. Ví dụ sách dùng `visits_decorator_job` ghi vào topic `visits-decorated`, rồi `visits_reducer_job` đọc và ghi sang `visits-reduced`. Cả hai job gắn `job_name`, `job_version` và `batch_version` vào header; job thứ hai thêm `parent_lineage` để trỏ về lineage của dữ liệu đầu vào. Khi một dòng sai, nhóm có thể lần lại job và batch đã tạo nó, rồi đưa bằng chứng cụ thể cho nhóm nguồn. Cách này đòi hỏi metadata được truyền qua từng bước. Row-level lineage hữu ích cho điều tra nhưng thường cần một query riêng và không nằm gọn trong đồ thị trực quan cấp dataset/cột.

Lineage cũng phải theo kịp sự thay đổi. Nếu biểu thức tạo cột hoặc cấu trúc upstream đổi sau một đợt triển khai nhưng đồ thị vẫn lưu quan hệ cũ, người dùng sẽ lần theo sai nguồn. Hệ thống cần giữ lịch sử theo phiên bản của transformation hoặc lần chạy để câu trả lời về dữ liệu cũ vẫn đúng với thời điểm dữ liệu được tạo.

## Ghép detector và lineage để tìm nguyên nhân

Trở lại pipeline visits chạy lúc 09:00. Nguồn được kỳ vọng có dữ liệu mỗi 15 phút; batch cuối cùng có event time 08:10. Downstream chạy đến 09:02, không đọc được dòng mới và vẫn kết thúc thành công. Kiểm tra schema không thấy cột sai; kiểm tra row-level không thấy dòng sai vì batch mới rỗng. Scheduler chỉ chứng minh task đã chạy xong.

Nếu ta chỉ tính lag so với dữ liệu đang nhìn thấy, producer chưa tiến thêm nên consumer cũng chưa tiến thêm; hai mốc có thể bằng nhau và lag báo 0. Flow detector dựa trên nhịp kỳ vọng mới phát hiện rằng dữ liệu đã im lặng 50 phút, vượt ngưỡng 30 phút. Volume detector cũng có thể cảnh báo rằng cửa sổ 08:30–09:00 có 0 dòng thay vì mức thường gặp. Khi đã biết nguồn nào ngừng tạo dữ liệu, dataset lineage nối visits_curated về job nguồn và nhóm sở hữu để chuyển điều tra đúng nơi.

Ba kết quả này trả lời ba câu hỏi khác nhau: flow detector báo nguồn không cập nhật; lag báo consumer tụt lại so với dữ liệu có sẵn; lineage chỉ ra các quan hệ phụ thuộc và nơi bắt đầu tìm. Một detector tốt không chỉ có metric, mà còn có đơn vị, cửa sổ, baseline, ngưỡng và hành động khi vượt ngưỡng. Một lineage hữu ích không chỉ có hình đẹp, mà phải cho biết cạnh nào được quan sát, cạnh nào được suy ra và cạnh nào đang thiếu.

Tổng kết chương gom sáu pattern vào hai nhóm. Flow Interruption và Skew Detector giúp phát hiện dữ liệu không đến hoặc không đầy đủ/cân bằng như kỳ vọng; Lag và SLA Misses Detector theo dõi consumer đang tụt so với nguồn và công việc có hoàn tất đúng hạn không. Dataset Tracker vẽ bức tranh phụ thuộc giữa dataset và nhóm sở hữu; Fine-Grained Tracker đi sâu vào cột nào tạo nên output hoặc job nào sinh ra từng dòng. Chọn pattern theo câu hỏi cần trả lời, rồi ghép các tín hiệu khi sự cố đi qua nhiều lớp.

## Tự kiểm tra

Upstream không chạy trong một giờ. Downstream vẫn chạy thành công; schema và constraint đều đạt vì không có bản ghi mới. Ta sẽ phân biệt tình huống này với một giờ yên lặng bình thường như thế nào, và lần theo trách nhiệm ra sao?

Trước hết, xác định lịch hoặc hợp đồng đầu vào: nếu nguồn cam kết có batch mỗi 15 phút và chỉ chấp nhận 30 phút yên lặng, thì thời điểm dữ liệu cuối cùng đã cũ hơn ngưỡng là một tín hiệu flow interruption. Theo dõi timestamp gắn với dữ liệu thật hoặc marker hoàn tất của batch, không chỉ thời điểm bảng/file bị sửa. Volume bằng 0 là tín hiệu thứ hai nếu mỗi cửa sổ phải có dữ liệu. Trạng thái job downstream không thay thế hai phép đo đó, và lag đơn độc có thể vẫn bằng 0 nếu producer cũng đứng yên. Cuối cùng, dataset lineage lần từ bảng đầu ra qua job và input tới pipeline upstream cùng nhóm chịu trách nhiệm. Nếu lịch nguồn cho phép một giờ không có dữ liệu, detector phải theo lịch đó thay vì báo lỗi.

## Nguồn đọc thêm

- *Data Engineering Design Patterns*, Chương 10, “Data Observability Design Patterns”, PDF trang 649–699.
- [Mã ví dụ Chương 10 của tác giả](https://github.com/bartosz25/data-engineering-design-patterns-book/tree/master/chapter-10) — repository có README cho từng pattern và ảnh chụp cấu hình Grafana được nhắc tới trong ví dụ.
- [OpenTelemetry: Observability primer](https://opentelemetry.io/docs/concepts/observability-primer/), [Signals](https://opentelemetry.io/docs/concepts/signals/) và [Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) — các tín hiệu telemetry và cách liên kết trace/log qua ranh giới dịch vụ.
- [OpenTelemetry Metrics Data Model](https://opentelemetry.io/docs/specs/otel/metrics/data-model/) — cách mô hình hóa và tổng hợp metric; metric vẫn cần được thiết kế với đúng đơn vị và ý nghĩa.
- [OpenLineage: About](https://openlineage.io/docs/next/) và [Apache Airflow OpenLineage integration](https://airflow.apache.org/docs/apache-airflow-providers-openlineage/stable/guides/structure.html) — mô hình job/run/dataset, cách integration phát metadata và ranh giới hỗ trợ operator.
- [Airflow OpenLineage supported classes](https://airflow.apache.org/docs/apache-airflow-providers-openlineage/stable/supported_classes.html) — phân biệt metadata cơ bản của task với input/output mà extractor của operator được hỗ trợ có thể cung cấp.
- [OpenLineage Spark integration](https://openlineage.io/docs/1.54.0/integrations/spark/configuration/usage/) và [Marquez](https://github.com/MarquezProject/marquez) — listener Spark, cấu hình transport và backend/UI minh họa; kiểm tra yêu cầu phiên bản trước khi áp dụng.
- [Databricks Unity Catalog lineage](https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage) và [Microsoft Purview lineage for Power BI](https://learn.microsoft.com/en-us/purview/how-to-lineagepowerbi) — column lineage theo phạm vi nguồn, kiểu query và giới hạn của từng nền tảng.
- [Apache Airflow: Deadline Alerts](https://airflow.apache.org/docs/apache-airflow/stable/howto/deadline-alerts.html), [SLA-to-deadline migration](https://airflow.apache.org/docs/apache-airflow/stable/howto/sla-to-deadlines.html) và [Airflow 3 upgrade guide](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html) — phân biệt SLA cũ với deadline theo mốc tham chiếu hiện hành.
- [Apache Spark Structured Streaming](https://spark.apache.org/docs/latest/streaming/apis-on-dataframes-and-datasets.html) — cách trigger `availableNow` xử lý dữ liệu đang có rồi dừng, checkpoint lưu tiến độ, và `lastProgress` cung cấp thông tin lần xử lý gần nhất.
- [Databricks Unity Catalog lineage](https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage) và [Google Cloud data lineage](https://docs.cloud.google.com/knowledge-catalog/docs/about-data-lineage) — ví dụ thu thập tự động, phạm vi tích hợp và giới hạn với BigQuery Data Transfer Service.
- [PostgreSQL 18: committed transaction information](https://www.postgresql.org/docs/18/functions-info.html) và [cumulative statistics](https://www.postgresql.org/docs/18/monitoring-stats.html) — điều kiện lưu commit timestamp, thời gian lưu giữ và phạm vi ước lượng/cập nhật của số dòng thống kê.
