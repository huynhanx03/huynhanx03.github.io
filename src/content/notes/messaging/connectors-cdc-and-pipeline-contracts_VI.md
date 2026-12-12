---
title: "Connector, CDC và hợp đồng pipeline"
category: "Messaging"
tags: ["messaging", "kafka-connect", "cdc", "data-pipelines", "connectors"]
description: "Theo dữ liệu đi từ database qua Kafka đến một hệ thống đích; hiểu connector, task, schema, source offset, sink offset, replay và giới hạn exactly-once."
updated: 2026-11-14
translationKey: "messaging/connectors-cdc-and-pipeline-contracts"
draft: false
---

Một bảng `orders` trong MySQL cần được đưa vào Kafka để nhiều nhóm dùng lại, rồi một bản chiếu khác phải cập nhật vào kho tìm kiếm. Nếu ta viết riêng một chương trình cho từng cặp hệ thống, mỗi chương trình lại phải tự xử lý kết nối, schema, retry, offset, giám sát và sự cố. Vài đường nối đầu tiên có vẻ đơn giản; đến khi nguồn và đích tăng lên, ta có một mạng lưới khó đổi và khó biết dữ liệu đã đi đến đâu.

Kafka Connect giải quyết phần lặp lại của việc di chuyển dữ liệu bằng runtime chung và các connector chuyên nối từng hệ thống. Nhưng chữ “đã xử lý” có nhiều ranh giới: database đã commit, source connector đã đọc log, Kafka đã nhận record, sink đã ghi dữ liệu, hay sink offset đã được commit? Muốn pipeline đáng tin, ta phải gọi đúng từng trạng thái và biết điều gì xảy ra nếu tiến trình dừng giữa hai bước.

Nếu cần ôn các kiểu nạp dữ liệu và readiness trước khi đi sâu vào connector, xem [Đưa dữ liệu vào hệ thống: full load, incremental load và readiness](/vi/notes/messaging/data-ingestion-full-incremental-and-readiness/). Bài [Correctness của pipeline và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) giải thích vì sao cam kết của một engine không tự bao phủ mọi side effect bên ngoài.

## 1. Tích hợp dữ liệu là nối nhiều hệ thống có chủ sở hữu riêng

Một pipeline thường đi qua ít nhất ba vai trò: hệ thống nguồn giữ dữ liệu gốc, Kafka giữ luồng dữ liệu ở giữa, và một hay nhiều hệ thống đích tạo bản chiếu phục vụ mục đích khác. Nguồn có thể là database, file hoặc API; đích có thể là warehouse, search index, object storage hay dịch vụ khác.

Nếu chỉ nhìn một cặp nguồn–đích, ta dễ viết các đường nối riêng: MySQL sang search, ứng dụng sang object storage, một broker sang warehouse. Khi thêm hệ thống mới, số tích hợp riêng tăng theo số cặp. Đưa Kafka vào giữa có thể biến nhiều đường riêng thành các producer/source và consumer/sink dùng lại cùng luồng. Mỗi nhóm đích có thể xử lý theo nhịp và lịch bảo trì của mình.

Một pipeline có thể kết thúc ở Kafka, hoặc dùng Kafka làm điểm trung chuyển để nhiều đích cùng đọc. Hai hình dạng này khác nhau ở nơi dữ liệu được tiêu thụ và đội nào chịu trách nhiệm cho bước cuối. Khi vẽ pipeline, hãy vẽ cả nguồn, các topic, từng đích và chủ sở hữu của mỗi bước; sơ đồ một mũi tên “database → Kafka” chưa cho biết ai biến dữ liệu thành thứ ứng dụng thực sự dùng.

Nếu mỗi cặp ứng dụng có một pipeline tự viết, nhóm phải duy trì riêng kết nối, chuyển đổi định dạng, retry, giám sát và cách xử lý schema cho từng đường. Thêm một hệ thống mới lại thêm một nhánh cần triển khai, theo dõi và hỗ trợ. Sự phụ thuộc không chỉ nằm trong code: đội đích có thể phải chờ đội nguồn đổi schema, còn việc thử công nghệ mới trở nên đắt hơn vì phải dựng thêm một đường tích hợp. Chương này minh họa bằng Logstash→Elasticsearch, Flume→HDFS, Oracle GoldenGate (Oracle→HDFS) và Informatica (MySQL/XML→Oracle); đó là ví dụ trong sách về tích hợp theo từng cặp, không phải danh sách connector khuyên dùng hiện nay.

Đó không phải lý do để đưa mọi dữ liệu qua Kafka. Nếu chỉ cần một lần chuyển file nhỏ, một job đơn giản có thể phù hợp hơn. Hãy bắt đầu từ yêu cầu về độ trễ, khả năng replay, số consumer, phạm vi dữ liệu và quyền sở hữu, rồi mới chọn kiến trúc. Một hub dùng chung giảm số kết nối riêng nhưng cũng tạo thêm trách nhiệm về schema, quyền truy cập, dung lượng lưu và vận hành consumer.

## 2. Kafka tạo bộ đệm, không sửa được hợp đồng sai

Kafka lưu các record đủ lâu để producer và consumer không phải chạy cùng tốc độ. Producer có thể gửi thay đổi gần thời gian thực; consumer có thể xử lý ngay hoặc gom thành batch theo giờ hay theo ngày. Vì vậy, yêu cầu “dữ liệu mới” cần được đổi thành một giới hạn đo được: từ lúc nguồn ghi thay đổi đến khi đích có thể dùng nó là bao lâu? Nếu vài giờ vẫn chấp nhận được, một lịch batch có thể đơn giản hơn một pipeline luôn chạy. Nếu cần vài giây, ta phải tính cả thời gian đọc nguồn, chờ gom batch, truyền qua Kafka và xử lý ở đích.

Khi đích chậm, record tích lại trong Kafka thay vì buộc nguồn phải chờ cùng nhịp—miễn là dung lượng lưu, retention và tốc độ bắt kịp đáp ứng tải thực tế. Bộ đệm hấp thụ một đợt tăng tải tạm thời; nó không chữa được tình trạng consumer mãi xử lý chậm hơn producer. Nếu backlog tiếp tục tăng, topic có thể hết dung lượng hữu dụng hoặc retention xóa mất phần cần replay.

Bộ đệm này làm giảm phụ thuộc thời gian giữa các bên, nhưng không tự đảm bảo dữ liệu đến đúng, đủ hoặc theo thứ tự mà nghiệp vụ cần. Kafka chỉ giữ thứ tự trong phạm vi partition; nhiều partition không tạo ra một thứ tự toàn cục. Nếu consumer xử lý lặp, topic có thể replay; nếu retention xóa mất phần chưa đọc, replay không còn đủ dữ liệu. Hãy xem reliability ở toàn đường đi: nguồn có thể đọc lại từ đâu, Kafka giữ record bao lâu, và đích có thể nhận lặp mà vẫn cho ra cùng kết quả hay không. Kafka Connect cung cấp cơ chế quản lý offset và có hỗ trợ exactly-once cho một số đường đi, nhưng khả năng ấy phụ thuộc connector, mode và đích; ghi một lần vào Kafka không làm cho tác dụng phụ ở database hay dịch vụ ngoài trở thành nguyên tử.

Bởi vậy, thiết kế phải nêu rõ key, partitioning, retention, số consumer, giới hạn lag và cách xử lý khi consumer không thể bắt kịp. [Queues, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) giải thích thêm vai trò của log bền vững.

## 3. Chọn Kafka Connect, producer/consumer hay stream processor

Dùng Kafka client trong ứng dụng khi ta sở hữu code của ứng dụng và cần chủ động phát hoặc đọc sự kiện gắn với logic nghiệp vụ. Chẳng hạn, dịch vụ đơn hàng có thể ghi `OrderPlaced` trong quy trình nghiệp vụ của nó; đó là hành vi của ứng dụng, không chỉ là sao chép một bảng.

Kafka Connect phù hợp khi cần nối Kafka với một hệ thống bên ngoài mà ta không muốn sửa code của hệ thống đó, và đã có connector phù hợp. Runtime chung cung cấp cấu hình chuẩn, lưu offset, triển khai task, endpoint quản lý và xử lý lỗi. Nếu connector chưa có, có thể viết connector cho Connect hoặc viết một ứng dụng Kafka client riêng; lựa chọn phụ thuộc yêu cầu, khả năng vận hành và giao thức nguồn/đích.

Sách còn nêu hai runtime Debezium khác. **Debezium Engine** là thư viện chạy bên trong ứng dụng JVM; ứng dụng nhận change event qua handler và tự quyết định nơi lưu offset, cách acknowledge/bàn giao event, xử lý lỗi, retry và khôi phục khi process dừng. Nếu offset và tác dụng phụ của handler không được phối hợp đúng, crash có thể khiến event được giao lại; handler nên có cách xử lý lặp an toàn. Engine giúp bỏ một cụm Kafka Connect khi ứng dụng cần tích hợp CDC ngay trong process, nhưng cũng chuyển trách nhiệm vận hành và độ sẵn sàng sang chính ứng dụng.

**Debezium Server** là một ứng dụng độc lập đã đóng gói source connector cùng sink có cấu hình; nó có thể chuyển change event sang nhiều hệ thống mà không bắt buộc phải có Kafka. Vẫn phải chọn nơi lưu offset bền vững để restart tiếp tục đúng chỗ. Một process là đơn vị chạy và lỗi cơ bản, nên scale/failover phải được thiết kế riêng hoặc giao cho operator. Nếu đích là Kafka và cần runtime Connect cùng khả năng phân task/rebalance của nó, Kafka Connect thường là lựa chọn phù hợp hơn. Các bảo đảm delivery và xử lý lỗi phụ thuộc runtime, connector, sink và cấu hình; đừng giả định ba cách chạy có cùng semantics chỉ vì chúng dùng chung connector Debezium.

Nếu cần join, aggregate hoặc giữ state theo nhiều record, connector không phải bộ máy xử lý phù hợp. Dùng Kafka Streams hoặc một stream processor có state cho phép mô tả phép biến đổi đó rõ ràng. Một luồng có thể kết hợp nhiều công cụ: Connect đưa dữ liệu vào, stream processor tính toán, Connect đưa kết quả ra.

Connect cũng không phải lựa chọn mặc định cho mọi kiến trúc. Sách khuyến nghị Connect khi Kafka là phần trung tâm và cần nối nhiều nguồn với nhiều đích. Nếu hệ thống chủ yếu xoay quanh Hadoop hoặc Elasticsearch còn Kafka chỉ là một đầu vào trong nhiều loại dữ liệu, các công cụ nạp dữ liệu của hệ đó—chẳng hạn Flume, Logstash hoặc Fluentd—có thể phù hợp hơn. Sách cũng nhắc các nền tảng ETL dạng giao diện như Informatica, Talend, Pentaho, NiFi và StreamSets có thể đọc/ghi Kafka; phần đánh đổi của nhóm công cụ này được nối tiếp ở phần sau.

Đến phần tổng kết, sách nêu rõ đánh đổi của ETL giao diện: nếu tổ chức đã dùng một nền tảng như Pentaho hoặc cần dựng pipeline ETL bằng giao diện, tái sử dụng nó có thể hợp lý; nếu mục tiêu chỉ là đưa dữ liệu vào/ra Kafka, thêm một nền tảng workflow nặng có thể tạo thêm cấu hình và vận hành. Đây là nhận xét của sách về nhóm công cụ, không phải kết luận rằng mọi ETL platform đều không phù hợp.

Một stream-processing framework cũng có thể làm đầu nối nếu hệ thống đích được hỗ trợ và ta vốn đã dùng framework đó để xử lý event. Cách này có thể bỏ một bước ghi kết quả trung gian vào Kafka, nhưng đổi lại việc điều tra message thất lạc hoặc bị hỏng khó hơn. Hãy chọn theo yêu cầu về buffer bền vững, replay, nơi xử lý state và khả năng vận hành của đội; đừng chọn chỉ vì một framework có thể đọc rồi ghi.

Cuối cùng, độ tin cậy không tự đến từ tên công cụ hay guarantee của Kafka. Cần thử chính pipeline dưới các điều kiện phù hợp: process bị dừng, máy bị crash, mạng chậm hoặc gián đoạn, tải cao; sau đó xác nhận không bỏ sót, hiểu rõ record nào được phát lại và điểm nào cần đối soát. At-least-once ở một đoạn không tự bảo đảm toàn bộ đường dữ liệu đúng nếu connector, sink hoặc logic đích xử lý duplicate sai.

## 4. Bên trong Kafka Connect có worker, connector, task và converter

**Worker** là tiến trình chạy runtime Kafka Connect. Worker nhận yêu cầu qua REST, lưu và nạp cấu hình connector, khởi chạy connector/task, gửi record giữa plugin và Kafka, lưu offset, xử lý retry và báo trạng thái. Trong distributed mode, worker trao đổi trạng thái/heartbeat, phát hiện worker rời hoặc mới tham gia rồi tổ chức rebalance và phân lại task; task có thể chạy trên node khác với node nhận REST request. Vì vậy, REST nhận lệnh thành công chưa chứng minh task đang chạy tốt.

**Connector** mô tả cách tích hợp với một hệ thống và quyết định cách chia việc. Nó chọn số task, chia nguồn/đích thành các phần không chồng lấn và tạo cấu hình riêng cho từng task; connector không tự copy từng record. Trong ví dụ JDBC của sách, connector đọc các bảng rồi chọn số task thấp hơn giữa `tasks.max` và số bảng, sau đó gán danh sách bảng cho từng task. Đây là cách triển khai của ví dụ, không phải quy luật cho mọi plugin.

**Task** làm phần copy thật. Source task poll hệ thống ngoài rồi trả record cho worker để gửi tới broker; sink task nhận record từ worker rồi ghi hệ thống đích. Worker cung cấp context cho task: source có thể lưu vị trí nguồn, còn sink có thể điều tiết việc nhận record, retry hoặc dùng cơ chế offset ngoài nếu connector hỗ trợ. Connector chọn số task khả thi và tạo cấu hình riêng cho từng task; `tasks.max` chỉ là giới hạn trên. Ví dụ JDBC trong sách giới hạn số task theo số bảng rồi giao bảng cho task, nhưng connector khác có thể chia theo partition, shard hoặc không chia được. Task di chuyển dữ liệu còn worker quản lý runtime chung.

**Converter** chuyển biểu diễn dữ liệu nội bộ của Connect thành byte được lưu trong Kafka, hoặc giải mã byte Kafka về Connect record. Key và value có thể dùng converter riêng. Source tạo Connect record rồi converter serialize key/value; sink giải mã chúng trước khi gọi hệ thống đích. Record có thể mang schema hoặc không, tùy converter và cấu hình. Sự tách lớp này cho phép một connector làm việc với nhiều định dạng, miễn là môi trường có converter tương thích; converter không tự giải quyết schema hay mapping nghiệp vụ.

Nếu không có connector phù hợp, đội có thể tự xây bằng Connector API: connector mô tả và chia công việc thành task; task đọc hoặc ghi record theo hợp đồng schema và offset của Connect. Khi đó đội phải tự chịu trách nhiệm về cấu hình, cách chia việc, vị trí nguồn, restart và vận hành. Kafka Connect 4.4 có hướng dẫn phát triển connector; scaffold và cách phân phối plugin được nhắc trong sách có thể thay đổi theo thời gian.

## 5. Standalone và distributed giải quyết mục đích khác nhau

Standalone chạy mọi connector và task trong một worker. Ta có thể truyền file cấu hình khi khởi động thay vì tạo connector qua REST API. Cách này phù hợp để thử nghiệm hoặc khi connector phải chạy trên một máy xác định; chẳng hạn, connector nghe một cổng mạng tại máy đó hoặc cần đọc tài nguyên cục bộ. Đổi lại, worker là một điểm lỗi đơn: nếu nó dừng, các task cũng dừng. Muốn chuyển sang máy khác phải tính cả cổng đang nghe, file cục bộ, quyền truy cập và trạng thái của connector.

Distributed chạy nhiều worker trong cùng Connect cluster. Worker chia sẻ cấu hình, trạng thái và offset qua các topic nội bộ của Kafka; khi worker dừng hoặc cluster thay đổi, task có thể được phân lại cho worker còn lại. Cấu hình connector thường được gửi qua REST API. Cách này hỗ trợ scale và khả năng phục hồi tốt hơn, nhưng cần cấu hình topic nội bộ, quyền truy cập, mạng giữa worker, plugin và REST API an toàn. Việc đưa task sang worker khác chỉ hữu ích nếu worker mới có plugin, driver, quyền mạng và tài nguyên mà connector cần.

Các worker trong cùng cluster phải dùng chung `group.id`; đó là tên của Connect cluster, không phải tên consumer group mà ta đặt cho từng sink. Các thiết lập như `bootstrap.servers`, `plugin.path`, converter mặc định và listener của REST API thuộc worker. Cài cùng phiên bản plugin trên mọi worker để task được phân đi đâu cũng có thể khởi chạy. Khi chạy nhiều connector hoặc tải lớn, sách khuyên tách worker Connect khỏi broker để tránh tranh chấp tài nguyên; đó là lựa chọn triển khai, không phải yêu cầu kỹ thuật cho mọi môi trường. Sách dùng `rest.host.name`/`rest.port`; Kafka 4.4 cấu hình listener bằng `listeners` và mặc định HTTP trên cổng 8083. `GET /` trả thông tin worker, version và cluster ID để xác nhận REST endpoint phản hồi; dùng `/connectors/{name}/status` để xem trạng thái connector và task.

Topic cấu hình, offset và trạng thái là dữ liệu vận hành quan trọng. Chúng cần replication factor, số partition và cleanup policy phù hợp với vai trò. Mất topic offset có thể làm connector khởi động lại ở một vị trí không mong muốn; mất topic schema history của một CDC connector có thể cản trở việc diễn giải log. Không xóa hay reset chúng như thể đó chỉ là cache.

## 6. Connector chia công việc, task mới là đơn vị chạy

Một connector có thể tạo một hay nhiều task. Với source database, connector có thể chia theo bảng hoặc vùng dữ liệu; với sink, mức song song thường bị giới hạn bởi partition Kafka, shard hoặc giới hạn của hệ thống đích. `tasks.max` là mức trần yêu cầu, không phải lời hứa rằng đúng số task đó sẽ chạy.

Khi worker mới tham gia hoặc worker hiện tại rời cluster, Connect có thể phân task lại. Việc chuyển quyền chạy giúp cluster phục hồi, nhưng task mới vẫn cần đọc offset đúng, kết nối lại nguồn và khôi phục schema/state cần thiết. Nếu task cũ còn sống trong khi quyền sở hữu thay đổi, cơ chế fencing hoặc transaction của runtime/connector phải ngăn thế hệ cũ ghi tiếp nơi không còn sở hữu.

Tăng số task chỉ giúp khi nguồn có thể chia, Kafka partition cho phép song song và đích chịu được tải. Tăng quá mức có thể làm database chịu nhiều query hơn, gây tranh chấp lock hoặc tạo quá nhiều connection. Hãy đo lag, throughput và tải hệ thống hai đầu trước khi tăng parallelism.

## 7. Key, value và schema cùng tạo nên ý nghĩa của record

Một pipeline thường phải nối những hệ thống vốn dùng định dạng khác nhau: database quan hệ, XML hoặc JSON ở hệ nguồn; Avro trong Kafka; rồi CSV, JSON hay Parquet ở nơi lưu trữ hoặc phân tích. **Connector** đọc hoặc ghi theo giao thức của hệ thống ngoài; **converter** chuyển giữa biểu diễn dữ liệu của Kafka Connect và dạng byte được lưu trong Kafka. Vì vậy, converter không tự biến một schema nguồn thành schema đích phù hợp, và đổi converter không thay thế việc quyết định cách ánh xạ cột.

Một record Kafka không chỉ có value. **Key** thường xác định thực thể cần cập nhật và ảnh hưởng đến partition; **value** mang dữ liệu; header có thể mang metadata; topic, partition và offset xác định vị trí record trong log. Sink chỉ chép value có thể làm mất danh tính record hoặc thông tin cần để cập nhật đúng bản ghi.

Kafka Connect biểu diễn dữ liệu bằng schema và value. Converter quyết định cách biểu diễn đó được serialize vào Kafka, chẳng hạn JSON có schema, JSON không schema, Avro hoặc Protobuf nếu môi trường đã cài converter phù hợp. Key converter và value converter có thể cấu hình riêng bằng `key.converter` và `value.converter`. Cấu hình JSON converter có tiền tố tương ứng, chẳng hạn `key.converter.schemas.enable` hoặc `value.converter.schemas.enable`, để chọn JSON có schema hay schemaless. Ví dụ của sách dùng JSON converter đi kèm Kafka; Avro, Protobuf và JSON Schema cần converter/registry phù hợp. Registry có thể lưu schema và kiểm tra tương thích, nhưng sự hiện diện của schema registry không tự làm một thay đổi tương thích.

Ví dụ, nguồn thêm một cột vào bảng rồi sink ghi sang warehouse: pipeline phải biết cột mới có được phát không, schema của record thay đổi ra sao và đích sẽ tạo hay cập nhật cột tương ứng thế nào. Nếu topic chứa record có schema, hãy nói rõ quy tắc thêm, đổi kiểu hoặc bỏ field. Nếu key thay đổi, record có thể đi vào partition khác và sink có thể tạo bản ghi mới thay vì sửa bản cũ. Hợp đồng schema và quy tắc compatibility cần đi cùng topic, không chỉ nằm trong file cấu hình connector.

Một pipeline làm rơi schema hoặc metadata nguồn sẽ để mỗi consumer tự đoán field và kiểu dữ liệu. Khi nguồn thêm một field, consumer cũ có thể không biết cách đọc; nếu mọi đội phải phát hành cùng lúc thì pipeline đã tạo coupling dù dữ liệu vẫn chạy qua Kafka. Giữ schema và quy tắc evolution cùng record cho phép từng consumer nâng cấp theo nhịp của mình, miễn là thay đổi đáp ứng chính sách tương thích đã chọn.

Trong Data API của Connect, source connector biến dữ liệu ngoài thành cặp schema/value. Ví dụ JDBC đọc các cột và kiểu SQL, dựng `Schema` rồi đặt từng hàng vào `Struct`; worker gọi converter để serialize record đó thành JSON, Avro, Protobuf hoặc dạng byte khác. Sink đi chiều ngược lại: converter giải mã Kafka record về Connect schema/value rồi sink dùng chúng để ghi đích. JSON converter có thể phát schema cùng payload hoặc chỉ dữ liệu schemaless. Connector độc lập với định dạng Kafka khi có converter phù hợp, nhưng schema nguồn và yêu cầu của đích vẫn phải được ánh xạ đúng.

## 8. Source connector và sink connector có hai hướng trách nhiệm

Source connector kéo dữ liệu từ hệ thống ngoài hoặc nhận dữ liệu do hệ thống đó phát, chuyển thành record của Connect rồi gửi vào Kafka. Nó chịu trách nhiệm xác định vị trí nguồn, đọc tiếp sau restart, và biểu diễn key/value/schema đủ để consumer hiểu.

Sink connector đọc record từ topic, giải mã bằng converter, có thể áp dụng transformation, rồi ghi vào hệ thống đích. Nó chịu trách nhiệm ánh xạ record sang schema đích, xử lý cập nhật/xóa, báo thành công hoặc lỗi, và không xác nhận đã xử lý trước khi đích đạt điều kiện mà connector xem là thành công.

Một connector không thể đảm bảo dữ liệu nghiệp vụ đúng nếu không biết semantics của nguồn/đích. Ví dụ, sink có thể ghi mỗi record thành một dòng mới, trong khi mục tiêu thực tế là upsert theo `order_id`. Trước khi chạy, xác định bảng/topic nào là nguồn sự thật, key nào định danh bản ghi, delete được biểu diễn ra sao và ai xử lý schema change.

## 9. Source offset không phải Kafka offset

Source task báo cho Connect một **logical partition** và một **source offset**. Đây là vị trí của hệ thống nguồn, không nhất thiết là partition/offset trong Kafka. Với file, logical partition có thể là tên file và offset là số byte hoặc dòng. Với database polling, offset có thể là timestamp hoặc ID. Với CDC, offset thường bao gồm vị trí transaction log cùng thông tin cần để đọc tiếp.

Khi source task gửi batch vào Kafka, worker phải biết record đã được broker xác nhận ở mức nào rồi mới ghi nhận source offset. Khi task khởi động lại, nó dùng offset bền vững gần nhất để hỏi nguồn đọc tiếp ở đâu. Nếu nguồn không còn giữ vị trí đó, chỉ biết con số offset là chưa đủ để khôi phục.

Kafka offset lại là vị trí record trong một partition của topic. Ví dụ `binlog position 810` và `orders partition 2, offset 450` thuộc hai không gian khác nhau. Không so sánh trực tiếp hai con số; liên hệ chúng qua metadata của record hoặc tiến độ mà connector ghi nhận.

Worker chỉ ghi source offset sau khi broker đã xác nhận record tương ứng theo hợp đồng xử lý của Connect; nếu restart trước khi offset bền vững, record có thể được đọc và gửi lại. Ở distributed mode, các topic Kafka thường lưu offset (`offset.storage.topic`), cấu hình connector/task (`config.storage.topic`) và trạng thái (`status.storage.topic`). Đây là ba kho trạng thái điều khiển khác nhau, không phải cache tùy tiện: retention, phân vùng và replication phải phù hợp; không nên xóa topic để “reset” connector nếu chưa có kế hoạch phục hồi. Standalone thường lưu offset trong file cục bộ thay cho topic nội bộ của cluster.

## 10. Source crash giữa publish và lưu offset có thể tạo lại record

Giả sử source task đọc thay đổi `orders/o-42` tại vị trí nguồn p810. Worker gửi record lên Kafka; broker xác nhận. Nếu tiến trình dừng trước khi source offset p810 được lưu, khi khởi động lại connector có thể đọc lại p810 và gửi record lần nữa. Phía Kafka có thể thấy hai record cùng nguồn nếu lần gửi đầu đã thành công nhưng offset chưa được ghi.

Đây là hệ quả của hai bước bền vững riêng: ghi record vào Kafka và lưu tiến độ của nguồn. Kafka Connect có thể cung cấp transaction cho source connector hỗ trợ exactly-once; khi được cấu hình và triển khai đúng, record cùng source offset có thể được ghi trong cùng transaction Kafka. Nhưng connector phải cung cấp offset có ý nghĩa và có khả năng resume chính xác từ vị trí tương ứng; không phải plugin nào cũng làm được.

Nếu connector chỉ hỗ trợ at-least-once, thiết kế topic và consumer để chịu được replay: dùng key ổn định, upsert, deduplicate theo event ID hoặc áp dụng logic idempotent. Tên guarantee phải nêu phạm vi và connector cụ thể.

## 11. Sink offset cũng có cửa sổ crash riêng

Sink task đọc record từ topic partition p450, gọi hệ thống đích và sau đó báo Connect có thể commit offset. Nếu đích đã ghi xong nhưng worker dừng trước khi commit offset, lần chạy lại có thể đọc p450 và ghi lần nữa. Vì vậy “sink đã gọi API thành công” và “offset đã commit” là hai mốc khác nhau.

Nếu sink ghi bằng insert append-only, replay có thể tạo duplicate. Nếu sink upsert theo một khóa ổn định, lần ghi thứ hai có thể để lại cùng trạng thái cuối—nhưng chỉ khi khóa và quy tắc cập nhật phản ánh đúng nghiệp vụ. Nếu tác vụ gọi API gây side effect như gửi email hoặc trừ tiền, upsert trong database không đủ ngăn side effect đó lặp.

Một số sink connector có thể phối hợp transaction hoặc cơ chế idempotency với hệ thống đích; điều này tùy connector và destination. Khi không có giao dịch chung, phải nói rõ guarantee dừng ở đâu, cách phát hiện bản ghi lặp và cách đối soát.

Trong Connect, sink task báo thành công sau khi xử lý record qua `put`; worker mới commit Kafka topic/partition/offset đã giao cho task. Sink context cũng có thể hỗ trợ backpressure hoặc retry để điều tiết việc nhận record. Connector có cơ chế ghi offset ngoài hoặc transaction riêng có thể mở rộng guarantee, nhưng việc đó phải được kiểm tra ở đúng plugin; framework không tự ghép mọi lần ghi ngoài với Kafka offset thành một giao dịch.

## 12. Exactly-once là thuộc tính của đường đi cụ thể

Kafka Connect hiện hỗ trợ exactly-once cho một số source và sink connector, nhưng framework setting chưa đủ. Source connector cần source offset có nghĩa và khả năng khôi phục đúng vị trí; source exactly-once của Kafka Connect chỉ có ở distributed mode, không có trong standalone. Sink connector cần cơ chế đảm bảo đích không áp dụng cùng thay đổi hai lần hoặc giao dịch bao phủ phần ghi và offset. Phiên bản, cluster, chế độ và plugin phải cùng hỗ trợ.

Với Kafka sink hỗ trợ exactly-once, consumer của worker phải dùng isolation level `read_committed` để bỏ qua record thuộc Kafka transaction bị abort. Nó không làm database ngoài Kafka transactional. Với external sink, việc ghi dữ liệu rồi commit Kafka offset vẫn có cửa sổ crash nếu cả hai không cùng tham gia một transaction. Upsert/idempotency, transaction đích, inbox/deduplication hoặc đối soát có thể giải quyết phần đó theo hợp đồng riêng.

Vì thế, đừng ghi “pipeline exactly-once” nếu chỉ một connector có cờ tương ứng. Hãy chỉ ra boundary: source log → Kafka, Kafka → sink, hay cả business effect; nêu cách xử lý crash; kiểm tra connector thực tế. [Stream delivery correctness và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) đào sâu cách phân ranh guarantee này.

## 13. Polling bảng và CDC đọc hai nguồn sự thật khác nhau

Ở ví dụ polling trong sách, JDBC source query database theo timestamp hoặc ID tăng dần. Cách này có thể đáp ứng nếu độ trễ theo lịch chấp nhận được và cursor không bỏ sót thay đổi, nhưng nó lặp query, không tự nhìn thấy hard delete và có thể sai khi timestamp trùng hoặc đến lệch thứ tự commit. Ví dụ cũng giới hạn query vào khoảng dữ liệu của lần chạy; chạy lại cùng khoảng giúp đọc lại đúng phạm vi nguồn, nhưng không làm cho lần ghi ở đích tự idempotent.

Tình huống mở đầu pattern CDC đặt mục tiêu đưa thay đổi vào broker trong 30 giây. Đây là yêu cầu của ví dụ, không phải SLA mà mọi CDC tự bảo đảm. Polling phụ thuộc chu kỳ chạy và query; CDC đọc liên tục commit log rồi chuyển các thay đổi đã commit sang broker. Thời gian đầu-cuối còn phụ thuộc connector, database, mạng, broker, tải và cấu hình.

CDC đọc transaction log của database—chẳng hạn MySQL binlog hoặc PostgreSQL WAL/logical decoding—để quan sát các thay đổi đã commit. CDC có thể nhận biết insert, update, hard delete và thứ tự nguồn theo cơ chế của connector, nhưng cần cấu hình database, quyền replication, slot/binlog retention, schema history và connector vận hành đúng. Payload có thể mang loại thao tác, thời điểm thay đổi hoặc metadata kiểu cột; consumer phải dựa trên đúng trường mà connector thực sự phát.

CDC không phải bản sao tự động của mọi thứ trong database: phạm vi bảng, cột, transaction, DDL và loại thay đổi tùy connector. Nếu cần sự kiện nghiệp vụ như `OrderShipped`, row-level update từ CDC chưa chắc đủ để suy ra ý nghĩa ấy. [Outbox, CDC và công bố sự kiện](/vi/notes/messaging/outbox-cdc-and-event-publication/) phân biệt thay đổi row với business event.

Figure 2-3 trong sách minh họa đường đi của ví dụ PostgreSQL: Debezium chạy trong Kafka Connect, đọc commit log và phát thay đổi vào topic tương ứng với từng bảng. Cấu hình mẫu lọc schema `dedp_schema` và đặt `topic.prefix` là `dedp`, nên bảng `dedp_schema.events` đi vào topic `dedp.dedp_schema.events`. Prefix giúp nhận diện nguồn trong tên topic; đổi nó có thể đổi namespace mà consumer đang đọc, vì vậy cần xem đây là thay đổi hợp đồng khi triển khai.

Đường đọc này phải được chuẩn bị ở PostgreSQL: bật logical replication, dùng `pgoutput` hoặc plugin logical decoding phù hợp, cấp quyền replication cần thiết và cho connector kết nối tới database. `pgoutput` được PostgreSQL hỗ trợ sẵn từ phiên bản 10. Với Debezium hiện hành, cấu hình còn liên quan `wal_level`, số WAL sender, số replication slot và quyền tạo publication/slot; slot giữ lại WAL khi connector chậm nhưng có thể làm WAL chiếm nhiều đĩa nếu không được theo dõi. Hãy kiểm tra đúng hướng dẫn của phiên bản PostgreSQL, Debezium và dịch vụ managed đang dùng; ví dụ trong sách không phải cấu hình production dùng chung.

Sách cũng giới thiệu Delta Lake CDF. Đây là change feed theo version của một bảng Delta, khác với connector đọc WAL của PostgreSQL. W199 giải thích cách bật CDF, đọc version và xử lý metadata; không nên gộp hai cơ chế thành một cách CDC duy nhất.

JDBC Source của Confluent là một ví dụ cụ thể về polling, không phải một tính năng chung đồng nghĩa với CDC. Connector hỏi database theo lịch và lưu cursor để lần sau tiếp tục. Ở chế độ `timestamp`, cột phải được cập nhật mỗi khi row đổi; timestamp cần tăng theo thời gian nhưng có thể trùng. Nếu nhiều row cùng timestamp, batch bị ngắt hoặc transaction commit lệch thứ tự, một số bản cập nhật có thể bị bỏ qua. `timestamp+incrementing` kết hợp timestamp với một cột ID tăng dần để phân biệt các row cùng thời điểm, nhưng vẫn không tự phát hiện hard delete. Các cột dùng làm cursor cần index phù hợp; thêm `timestamp.delay.interval.ms` có thể chờ transaction ghi trễ, nhưng không biến polling thành log-based CDC.

Tài liệu Confluent hiện hành nêu JDBC Source giao record theo ít nhất một lần, nên restart có thể phát lại record; connector cũng chỉ hỗ trợ một task. Vì vậy `tasks.max` không làm một query JDBC tự chạy song song. Đây là đặc tính của JDBC Source cụ thể, không phải giới hạn chung của mọi Kafka Connect connector. Nếu nguồn cần bắt mọi cập nhật/xóa với thứ tự commit rõ ràng, hãy đối chiếu yêu cầu đó với CDC đọc transaction log thay vì suy ra từ tên “source connector”.

Sách khuyến nghị dùng Debezium khi database có connector phù hợp: JDBC polling chạy SQL định kỳ, còn Debezium đọc thay đổi từ transaction log nên thường hiệu quả và bám sát thứ tự commit hơn. Đây là nhận xét của tác giả về nhóm connector được so sánh, không phải lời hứa rằng mọi CDC đều chính xác hoặc rẻ hơn trong mọi tải. Với MySQL, Debezium cần binlog được bật và bắt đầu bằng snapshot nhất quán trước khi tiếp tục đọc log; retention phải đủ để connector theo kịp và khởi động lại. Hãy kiểm tra riêng database, phiên bản và topology đang triển khai.

## 14. Snapshot dựng baseline; log giữ cho baseline bắt kịp

Khi CDC bắt đầu lần đầu, chỉ đọc log mới từ vị trí hiện tại sẽ không tạo trạng thái của các row cũ. Connector thường cần snapshot để phát baseline, sau đó chuyển sang đọc log từ một vị trí có quan hệ chính xác với snapshot.

Protocol phải đóng được khoảng trống giữa hai nguồn: snapshot biểu diễn dữ liệu tại thời điểm ranh giới p0; log continuation bao gồm thay đổi sau p0. Nếu connector quét xong bảng rồi mới bật CDC mà không giữ/đọc phần log trong thời gian quét, thay đổi giữa chừng có thể không xuất hiện ở đâu cả. Nếu snapshot và log overlap, một thay đổi có thể được gửi lặp và sink phải biết xử lý.

Ở cuối đoạn này, sách bắt đầu ví dụ Debezium cho PostgreSQL. Tài liệu Debezium hiện hành mô tả snapshot nhất quán rồi tiếp tục đọc các thay đổi từ vị trí WAL tương ứng; PostgreSQL logical decoding và output plugin là một phần của đường đọc, không phải query polling. Chi tiết snapshot, locking, resume và mode tùy connector/database/version. PostgreSQL replication slot giữ WAL cần thiết khi connector chậm, nhưng slot không được theo dõi có thể làm WAL chiếm nhiều đĩa. Mỗi connector cần slot riêng. Đây là lý do phải quản lý cả correctness lẫn retention.

## 15. Schema history và schema của record làm hai việc khác nhau

Schema trong record nói cho consumer biết cấu trúc của giá trị được phát. Riêng CDC, connector còn cần biết schema database tại đúng vị trí log của event để giải mã byte trong log thành field đúng. Một thay đổi DDL có thể làm cách đọc các thay đổi kế tiếp khác đi.

Một số connector ghi lịch sử DDL/schema vào topic nội bộ. Khi restart ở một vị trí cũ, connector dựng lại cách hiểu schema đến vị trí ấy rồi tiếp tục decode. Nếu schema history bị xóa hoặc log không còn, việc chỉ khởi động lại task không đảm bảo giải mã đúng. Đừng reset offset hoặc xóa topic nội bộ theo mẹo ngắn trên mạng nếu chưa biết ảnh hưởng.

Sau khi event được giải mã, converter/registry và consumer vẫn cần xử lý schema evolution: thêm field tùy chọn thường dễ tương thích hơn đổi kiểu hoặc xóa field, nhưng kết quả phụ thuộc chính sách compatibility và cách consumer đọc. Schema của database, schema history của connector, schema của record Kafka và schema của warehouse là các lớp khác nhau.

## 16. ETL và ELT quyết định biến đổi ở đâu

**ETL** biến đổi dữ liệu trước hoặc trong lúc nạp vào đích. Cách này tiết kiệm lưu trữ hoặc che dữ liệu nhạy cảm sớm, nhưng pipeline quyết định field nào được giữ và format nào còn lại. Nếu sau này một consumer cần field đã loại, phải đổi pipeline và có thể chạy lại lịch sử.

**ELT** nạp dữ liệu gần với dạng nguồn vào vùng raw rồi biến đổi trong hệ thống đích. Cách này giữ linh hoạt cho nhiều consumer và dễ truy nguồn hơn, nhưng làm tăng lưu trữ, compute và trách nhiệm quản trị ở đích.

Không có lựa chọn đúng cho mọi trường hợp. Có thể chuẩn hóa timestamp, kiểu dữ liệu và lineage một lần nếu điều đó có ích cho mọi consumer, đồng thời giữ dữ liệu gốc ở vùng được bảo vệ. Khi lọc field sớm, hãy hỏi liệu một consumer mới sau này có thể cần dữ liệu đã bỏ hay không: nếu có, việc thay đổi pipeline thường kéo theo một lần nạp lại từ nguồn hoặc replay từ nơi còn giữ bản đầy đủ. Ngược lại, giữ dữ liệu thô giúp nhiều nhóm tự tạo cách nhìn riêng nhưng họ phải chia sẻ chi phí lưu trữ, compute và quản trị.

Một ít chuyển đổi thường cần thiết để nối hai định dạng. Nhưng nếu pipeline làm luôn phép tổng hợp hoặc lọc theo nhu cầu của một đích, mọi consumer khác sẽ bị buộc theo cùng quyết định. Khi các cách dùng khác nhau, giữ bản ghi đủ đầy đủ rồi để ứng dụng downstream hoặc Kafka Streams tạo cách nhìn riêng sẽ linh hoạt hơn, đổi lại các nhóm có thể phải tốn thêm compute và quản lý logic của mình.

PII, bí mật hoặc dữ liệu không được phép chia sẻ có thể phải được loại/che trước khi vào topic dùng chung. Giữ raw không có nghĩa là phát mọi field cho mọi người; có thể tách vùng lưu được bảo vệ khỏi các topic phục vụ nhiều consumer.

## 17. SMT phù hợp với chỉnh sửa từng record, không phải phép tính có state

Single Message Transformation (SMT) áp dụng một bước nhẹ lên từng record trong Connect: đổi tên hoặc bỏ field, ép kiểu, thêm header, đổi topic, lọc theo điều kiện hoặc mask trường. Chuỗi SMT có thứ tự rõ ràng; đổi thứ tự có thể đổi dữ liệu đầu ra.

SMT không giữ state giữa nhiều record. Join hai stream, aggregate theo thời gian, deduplicate bằng cửa sổ hay dựng session cần trạng thái và quy tắc thời gian; dùng Kafka Streams hoặc engine phù hợp thay vì ép SMT thành hệ thống xử lý nghiệp vụ. Mọi bước lọc đều có thể loại dữ liệu mà downstream không nhận lại được.

Có thể chọn SMT theo việc muốn thay đổi phần nào của record:

| Nhu cầu | SMT trong ví dụ của sách | Tác động lên record |
| --- | --- | --- |
| Đổi kiểu hoặc hình dạng dữ liệu | `Cast`, `Flatten`, `ReplaceField`, `TimestampConverter` | Ép kiểu, làm phẳng cấu trúc lồng nhau, đổi tên/bỏ field hoặc đổi cách biểu diễn timestamp. |
| Gắn metadata | `HeaderFrom`, `InsertHeader`, `InsertField` | `HeaderFrom` sao chép hoặc chuyển field từ key/value sang header; `InsertHeader` thêm một giá trị cố định vào header; `InsertField` thêm field từ metadata của record hoặc từ giá trị cấu hình. |
| Lọc hoặc định tuyến | `Filter`, `RegexRouter`, `TimestampRouter` | Predicate có thể loại record; hai router đổi topic theo tên hoặc timestamp. |
| Che field | `MaskField` | Thay giá trị field bằng dạng rỗng phù hợp với kiểu hoặc bằng giá trị thay thế được hỗ trợ. |

Đây là các SMT sách nêu cho phiên bản lúc viết. Sách mô tả `MaskField` như việc thay nội dung bằng null; Kafka 4.4 diễn đạt chi tiết theo kiểu dữ liệu: giá trị thay có thể là `0`, `false`, chuỗi rỗng hoặc một giá trị số/chuỗi được cấu hình. Kafka 4.4 còn có `DropHeaders`, `ExtractField`, `HoistField`, `SetSchemaMetadata` và `ValueToKey`. Danh sách cũng như cách một SMT diễn giải schema, null và kiểu dữ liệu phụ thuộc phiên bản; hãy kiểm tra tài liệu của worker đang chạy.

Kafka còn có SMT do cộng đồng hoặc nhà cung cấp phát triển. Sách dẫn các ví dụ và bộ mở rộng như Lenses.io, Aiven, Jeremy Custenborder và Confluent Hub; chúng không đồng nghĩa với SMT tích hợp sẵn. Trước khi dùng, kiểm tra phiên bản, dependency và độ tin cậy của plugin trên mọi worker. Sách cũng khuyên đọc ví dụ rồi mới tự viết SMT nếu thao tác cần thiết chưa có sẵn.

Khi mask hoặc bỏ PII, kiểm tra cả key, value, header, log lỗi và DLQ. Connector có thể ghi record lỗi vào log hoặc topic lỗi; bật log payload mà không đánh giá độ nhạy có thể làm lộ chính dữ liệu cần bảo vệ. Mục §23 theo tiếp ví dụ header của sách và cho thấy các record đã nằm trong topic trước lúc đổi cấu hình sẽ ra sao.

## 18. Lỗi của connector cần chính sách rõ ràng

Theo mặc định, nhiều lỗi conversion, transformation hoặc ghi sink làm task fail. Đây là lựa chọn an toàn khi bỏ record sẽ vi phạm dữ liệu. Có thể cấu hình retry cho lỗi tạm thời, ghi ngữ cảnh vào log, hoặc chuyển record không xử lý được sang dead-letter queue (DLQ) để phân tích.

Callout của sách nêu cấu hình `error.tolerance` (số ít) để bỏ qua hoặc gửi record hỏng vào DLQ; tên hiện hành của Kafka Connect là `errors.tolerance` (số nhiều). Kafka 4.4 mặc định fail-fast với `errors.tolerance=none`; các lựa chọn liên quan gồm retry, `errors.log.enable` và `errors.deadletterqueue.topic.name`. DLQ/logging áp dụng cho các lỗi mà framework/plugin báo được; nó không tự sửa record và không bao phủ mọi lỗi truy cập database ở source.

DLQ không tự sửa record, không đảm bảo mọi lỗi của source đều được đưa vào đó và không đồng nghĩa dữ liệu đã được xử lý thành công. Nếu connector bỏ qua lỗi để tiếp tục, topic chính sẽ tiến lên trong khi record lỗi bị tách ra; cần người chịu trách nhiệm phân loại, sửa và nạp lại. DLQ cần retention, quyền truy cập, cảnh báo dung lượng, quy tắc replay và bảo vệ dữ liệu nhạy cảm.

Đừng đặt `tolerate all` chỉ để dashboard xanh. Trước khi chạy, hãy quyết định cách phát hiện record lỗi, record nào phải dừng pipeline, record nào được cách ly và ai có quyền sửa. Có lỗi chỉ lộ ra vài ngày sau khi downstream phát hiện kết quả sai; quy trình cần cho phép tìm lại record nguồn, sửa dữ liệu hoặc cách đọc, rồi chạy lại mà không âm thầm bỏ qua lỗi cũ.

Ghi rõ lỗi nào được retry, lỗi nào dừng task, lỗi nào được cách ly, ai quyết định replay, và làm sao xác nhận record đã trở lại luồng đúng. Nếu dùng DLQ, đó là hàng đợi xử lý bổ sung: phải có người theo dõi, giới hạn lưu, kiểm soát quyền truy cập, quy trình sửa và cách đưa record đã sửa trở về đúng luồng.

## 19. Replay hữu ích khi retention và offset còn đủ

Kafka Connect giữ offset để biết task tiếp tục từ đâu; Kafka giữ record theo retention của topic. Hai thứ này không thay thế nhau. Reset source offset về trước có thể phát lại thay đổi cũ; reset sink offset có thể gửi record cũ vào đích lần nữa. Nếu topic retention đã xóa phần đó, sink không thể đọc lại chỉ bằng cách lùi offset.

Lưu record trong Kafka đủ lâu có thể cứu một đích bị mất dữ liệu: sau khi khắc phục sink, ta phát lại khoảng record còn giữ để dựng lại bản chiếu. Nhưng replay không tự sửa nguyên nhân, không thể khôi phục record đã hết retention và có thể lặp tác dụng phụ nếu đích không idempotent. Nếu lỗi chỉ được nhận ra sau nhiều ngày, thời gian lưu phải dài hơn cả thời gian phát hiện, điều tra và sửa lỗi dự kiến.

Với CDC, nguồn cũng phải còn log từ vị trí cần tiếp tục. MySQL có thể purge binlog; PostgreSQL replication slot giữ WAL nhưng có thể làm disk phình nếu consumer không theo kịp. Nếu vị trí cần đọc đã biến mất, connector có thể dừng hoặc cần snapshot/reconciliation mới. Không nhảy offset về vị trí mới hơn để “cho chạy tiếp” nếu chưa lượng hóa khoảng dữ liệu bị bỏ.

Kế hoạch replay cần nêu range, key ổn định, tính idempotent của đích, retention nguồn/topic và cách so sánh kết quả sau chạy lại. Với cách làm tổng quát, xem [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 20. Cấu hình connector cũng là bề mặt bảo mật

Connect có ít nhất hai vùng cần bảo vệ: kết nối worker đến Kafka, các kết nối connector đến source/sink và mặt phẳng quản trị REST. Mã hóa đường truyền, xác thực và phân quyền phải được kiểm tra cho từng chặng. Trong Kafka Connect hiện hành, REST API mặc định không có xác thực; người gọi được phép truy cập có thể quản lý mọi connector và task của cluster. Hãy giới hạn mạng truy cập, cấu hình HTTPS và cơ chế xác thực, rồi chỉ cấp quyền cho người vận hành đáng tin cậy. Với PII, xác định rõ dữ liệu nào được lưu, ai được đọc và mục đích nào được phép dùng theo chính sách áp dụng.

Trong distributed mode, worker thường xác thực với Kafka bằng cùng một principal cho các connector; Connect không tự tạo danh tính Kafka riêng cho từng connector. Phân quyền cho principal đó theo topic và thao tác tối thiểu, còn quyền database/object store và PII phải được quản lý ở chính hệ thống ngoài. Nếu các nhóm cần ranh giới tin cậy độc lập, một REST API chung không tạo ra cách ly theo connector.

Plugin, converter, SMT, predicate và config provider đều là code chạy trong tiến trình worker với quyền của worker. Chỉ cài plugin tin cậy; đặt mỗi plugin cùng toàn bộ dependency trong thư mục riêng được `plugin.path` quét. Dependency để trực tiếp ở thư mục gốc có thể không được phát hiện, còn đưa chúng vào classpath chung của Kafka dễ gây xung đột phiên bản. Cài đồng nhất trên các worker, vì task có thể chạy trên worker khác sau khi rebalance.

Cấu hình connector có thể chứa credential của hệ ngoài. Ở distributed mode, cấu hình được lưu trong `config.storage.topic`; nếu ghi secret trực tiếp vào cấu hình, nó được lưu như record Kafka bình thường. Dùng `ConfigProvider`/secret manager để đưa giá trị bí mật ra ngoài topic. Sách nêu Vault, AWS và Azure làm ví dụ về provider; Kafka cung cấp framework để cắm provider, còn provider cụ thể cần được cài và kiểm tra theo môi trường. Tuy nhiên, đây không phải cách phân quyền theo người dùng: người có thể gọi REST API và biết template có thể lấy giá trị đã phân giải, nên REST vẫn phải được bảo vệ. Đừng commit mật khẩu rõ vào file. Cũng kiểm tra log, audit, debug và DLQ vì chúng có thể để lộ payload hoặc thông tin nhạy cảm.

Sách cũng nhắc đến audit log để theo dõi lượt truy cập được chấp nhận hoặc bị từ chối; hãy xác nhận broker/authorizer của môi trường ghi lại những sự kiện nào thay vì mặc định mọi bản cài có cùng cấu hình audit. Mã hóa và ACL không tự tạo lineage cho từng record. Nếu cần biết record đến từ hệ thống nào, ai sửa nó và biến đổi nào đã áp dụng, hãy giữ provenance trong metadata hoặc ghi audit theo thiết kế của mình. Phần tiếp theo của chương còn mở rộng các yêu cầu security sau điểm bắt đầu ở p334.

## 21. Chọn parallelism theo cả nguồn, Kafka và đích

Tải pipeline thường thay đổi theo giờ, theo đợt hoặc theo số hệ thống đang gửi. Kafka giúp bên nhanh và bên chậm không phải dừng chờ nhau, còn Kafka Connect có thể chia công việc qua task trên một worker hoặc nhiều worker. Tuy nhiên, số task thực tế do connector và khả năng chia nguồn quyết định; `tasks.max` chỉ đặt mức tối đa chứ không tạo thêm phần việc song song nếu connector chỉ có một luồng đọc.

Throughput cuối cùng vẫn bị giới hạn bởi thành phần chậm nhất. Database có thể giới hạn query và connection; Kafka bị giới hạn bởi partition, broker và network; sink có thể giới hạn write rate hoặc shard. Nén có thể giảm byte truyền qua mạng và byte phải lưu, đổi lại producer/broker/consumer phải dùng CPU để nén và giải nén. Đo trên dữ liệu thật vì lợi ích còn phụ thuộc mức lặp lại trong record và batch có đủ lớn để nén hiệu quả hay không. [Producer batching, partitioning và compression](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/) giải thích đường đi và chi phí nén ở phía producer.

Nếu producer tăng nhanh hơn consumer, Kafka tích backlog. Lag là lượng công việc chưa đến đích; cần biết tốc độ tăng và tốc độ bắt kịp, không chỉ nhìn một con số tức thời. Nếu mỗi task xử lý một vùng dữ liệu riêng, phải kiểm tra các vùng có chồng lấn hoặc bỏ trống không. Scale worker không làm source connector đơn-task thành song song nếu connector chỉ cung cấp một task.

Thử nghiệm với tải đại diện, bao gồm restart, rebalance, độ trễ mạng và lỗi sink. Đo throughput, lag, thời gian snapshot, lỗi/retry, dung lượng topic nội bộ, binlog/WAL retention và tài nguyên nguồn/đích. Trong ví dụ JDBC ở chương này, số task tối đa còn bị giới hạn bởi số bảng được phân công; tăng `tasks.max` không tạo thêm song song nếu connector hoặc nguồn không thể chia nhỏ công việc.

## 22. Connector cần hợp đồng source–topic–sink

Trước khi đưa pipeline vào dùng, viết ra các điều sau:

- Nguồn nào sở hữu sự thật, bảng/collection/topic nào nằm trong phạm vi và cách phát hiện insert, update, delete, DDL.
- Key nào định danh một entity; partitioning và thứ tự nào consumer có thể dựa vào.
- Source offset biểu diễn điều gì, lưu ở đâu, log phải được giữ bao lâu và hành vi khi offset mất là gì.
- Schema/version nào được phát, thay đổi nào tương thích, ai quản lý schema history và ai cập nhật sink.
- Độ mới/độ trễ cần đạt, throughput bình thường và lúc tải tăng đột biến, cùng mức backlog/lag có thể chấp nhận trước khi cần khôi phục hoặc snapshot lại.
- Nguồn và đích mong đợi định dạng ngoài, ánh xạ field nào; pipeline biến đổi trước khi nạp hay đích biến đổi dữ liệu thô được giữ lại.
- Sink ghi append, upsert hay delete; khi replay có thể lặp side effect nào; cách deduplicate/reconcile ra sao.
- Lỗi nào retry, stop hay đi DLQ; ai sửa và xác nhận replay đã hoàn tất.
- Ai sở hữu credential, PII policy, dashboard, cảnh báo, rollback và quyết định khi dữ liệu trễ.

Đây là hợp đồng giữa các đội, không chỉ là một JSON config. Nếu không trả lời được ai sở hữu một bước, pipeline sẽ có một khoảng mù khi sự cố xảy ra.

## 23. Hai ví dụ: file qua Connect và MySQL đến search index

### Đường file: nhìn từng bước source–topic–sink

Ví dụ file trong sách dùng `FileStreamSource` để đọc file từng dòng và gửi mỗi dòng vào một topic. Cấu hình source nhận một `topic`; sink dùng thuộc tính `topics` và có thể đọc một hay nhiều topic để ghi ra file. Với JSON converter trong ví dụ, mỗi dòng như `broker.id=0` được biểu diễn thành một record có schema kiểu chuỗi và `payload` chứa dòng đó. Khi sink đọc lại topic, converter đổi record về dòng văn bản. So sánh file đầu vào và file đầu ra giúp ta nhìn thấy đường đi: file → Connect record → byte trong Kafka → Connect record → file.

Đây là bài thử để hiểu source, converter, topic và sink. Sách cảnh báo các FileStream connector đơn giản này không có bảo đảm độ tin cậy cần cho pipeline production. Cũng cần kiểm tra plugin trước khi làm theo: trong Kafka 4.4, các connector mẫu nằm trong `connect-file-4.4.0.jar` và không tự có sẵn trong classpath hoặc `plugin.path` của worker.

### Đường CDC: MySQL binlog đến search index

Giả sử bảng `orders` có khóa `order_id`. Debezium đọc MySQL binlog; một Kafka Connect source task biến thay đổi đã commit thành record trong topic `mysql.orders`; sink connector đọc topic và ghi một document vào search index. Converter mang schema/kiểu dữ liệu, còn key `order_id` giúp sink cập nhật cùng entity thay vì thêm một bản mới.

| Bước | Vị trí và hành động | Điều đã bền vững |
| --- | --- | --- |
| 1 | MySQL commit đổi `o-42` tại binlog p810 | Nguồn giữ thay đổi trong binlog |
| 2 | Source task đọc từ p810, tạo record có key `o-42` | Chưa thể kết luận Kafka đã nhận |
| 3 | Worker publish record vào `mysql.orders`, partition 2, offset 450 | Kafka đã nhận record; Connect cần lưu source offset tương ứng |
| 4 | Sink đọc partition 2, offset 450, giải mã schema và upsert document `o-42` | Search index phản ánh thay đổi nếu thao tác đã commit ở đích |
| 5 | Sink báo thành công; Connect commit Kafka offset sau record | Lần restart tiếp tục từ vị trí đã commit |

Các vị trí p810 và offset 450 là ví dụ, không cùng một hệ đếm. Nếu source connector hỗ trợ exactly-once, Kafka transaction có thể phối hợp record và source offset theo điều kiện của Connect. Sink vẫn cần bảo vệ riêng đối với crash sau khi search index ghi nhưng trước khi Kafka offset được commit.

### Đường JDBC: polling bảng MySQL rồi nạp vào Elasticsearch

Ví dụ thứ hai trong sách tạo bảng `login` với `username` và `login_time`, chèn hai dòng rồi dùng JDBC Source Connector để đọc bảng MySQL, phát record vào topic có tiền tố `mysql.`, sau đó dùng Elasticsearch sink để lập chỉ mục. Đường này khác ví dụ Debezium ở trên: JDBC Source truy vấn bảng theo cursor; Debezium đọc binlog. Một bảng poll được không tự mang theo toàn bộ lịch sử thay đổi của database.

Callout của sách giải thích vì sao hai cách đọc khác nhau: quét bảng bằng SQL để tìm row mới có thể tốn kém và đôi khi không chính xác khi dữ liệu đang đổi; transaction log được database ghi ra cho phép connector theo dõi thay đổi hiệu quả và sát nguồn hơn. Vì vậy, sách khuyến nghị Debezium nếu đã có connector phù hợp với database. Đây là khuyến nghị cho capture thay đổi; ta vẫn phải cấu hình quyền đọc log, snapshot và retention theo database/connector cụ thể.

Phần cấu hình cốt lõi trong ví dụ đặt connector ở chế độ đọc theo timestamp, giới hạn vào bảng `login`, và dùng `login_time` làm cursor:

```json
{
  "connector.class": "JdbcSourceConnector",
  "connection.url": "jdbc:mysql://127.0.0.1:3306/test?user=root",
  "mode": "timestamp",
  "table.whitelist": "login",
  "validate.non.null": "false",
  "timestamp.column.name": "login_time",
  "topic.prefix": "mysql."
}
```

Đây là trích đoạn theo phiên bản JDBC Connector trong sách, không phải cấu hình production hiện hành. `topic.prefix` ghép với tên bảng để tạo topic `mysql.login`; các record mới được phát hiện ở lần poll tiếp theo. Vì thế, `login_time` phải được cập nhật đúng mỗi khi dữ liệu thay đổi; nếu không, cursor có thể bỏ lỡ thay đổi.

Trước khi tạo connector, ta có thể gọi `GET /connector-plugins` để xem worker nhận được những plugin nào. Trong Connect 4.4, endpoint này chỉ kiểm tra worker xử lý request; trong lúc rolling upgrade, các worker có thể trả danh sách khác nhau. Hãy cài connector và các dependency vào `plugin.path` của mọi worker. Mỗi plugin cùng dependency của nó nên nằm trong thư mục con riêng để Connect cách ly class loader; JDBC driver cũng phải được đặt đúng nơi class loader của connector nhìn thấy. Sau khi thay plugin, khởi động lại worker theo quy trình triển khai đã chọn rồi kiểm tra lại danh sách.

REST API còn có endpoint `PUT /connector-plugins/{connector-type}/config/validate`. Gửi cấu hình tối thiểu có tên lớp connector để xem các thuộc tính, kiểu dữ liệu, trường bắt buộc, giá trị gợi ý và lỗi cấu hình. Đây là kiểm tra cấu hình theo định nghĩa plugin; nó không chứng minh worker đã kết nối được MySQL, có quyền đọc bảng, nạp được JDBC driver hay ghi được vào Kafka. Sau khi đăng ký connector, hãy kiểm tra trạng thái task và log của worker. Sách cũng nhắc driver không có sẵn có thể khiến connector không khởi chạy và quyền đọc bảng có thể bị từ chối.

Ví dụ dùng `login_time` để phát hiện row mới hoặc được sửa, nhưng timestamp chỉ hữu ích nếu ứng dụng cập nhật cột ấy mỗi khi dữ liệu đổi. Nếu bảng chỉ ghi sự kiện đăng nhập bất biến, polling có thể đáp ứng mục tiêu đó; nếu row còn được sửa hoặc xóa, hãy thiết kế cursor và cách phát hiện thay đổi phù hợp. JDBC Source của Confluent hiện không tạo Kafka key mặc định. Trong ví dụ của sách, topic `mysql.login` được ghi vào index cùng tên. Vì record JDBC không có key, cấu hình Elasticsearch đặt `key.ignore=true`; sink tạo document ID từ `topic+partition+offset`, nên hai record đầu trong ví dụ có ID `mysql.login+0+0` và `mysql.login+0+1`. Mỗi Kafka event có document riêng, còn giao lại cùng event có thể ghi vào cùng ID. Cách đó giữ từng sự kiện để phân tích, nhưng không gom các lần cập nhật cùng một row thành document trạng thái mới. Nếu muốn index phản ánh trạng thái mới nhất của row, cần phát key ổn định từ khóa chính và cấu hình sink dùng key ấy. Đây là semantics riêng của Elasticsearch sink Confluent; tài liệu hiện hành vẫn mô tả delivery at-least-once, với ID xác định để lần giao lại không tạo document trùng. Dùng secrets provider cho thông tin đăng nhập thay vì đưa mật khẩu vào JSON connector.

Để kiểm tra luồng hoạt động, sách đọc `mysql.login` từ đầu rồi truy vấn index và thấy hai document mẫu. Nếu topic hoặc index không xuất hiện, worker log giúp phân biệt xác thực database bị từ chối, thiếu JDBC driver, thiếu quyền đọc bảng, thiếu cấu hình hoặc thư viện của Elasticsearch sink. Đây là kiểm tra runtime; endpoint validate cấu hình không thay thế được bước chạy thử này.

### Gắn header để truy vết nguồn của record

Sau ví dụ JDBC, sách thêm một header cố định để người kiểm tra nhận ra record do connector nào tạo. Đây là trích đoạn `InsertHeader` trong request tạo connector; tên bước trong sách là `InsertHeader`:

```json
{
  "name": "mysql-login-connector",
  "config": {
    "transforms": "InsertHeader",
    "transforms.InsertHeader.type": "org.apache.kafka.connect.transforms.InsertHeader",
    "transforms.InsertHeader.header": "MessageSource",
    "transforms.InsertHeader.value.literal": "mysql-login-connector"
  }
}
```

Kết quả là record mới có header `MessageSource=mysql-login-connector`; `username` và `login_time` trong value không bị đổi. Khi đọc topic, sách dùng `kafka-console-consumer.sh --from-beginning --property print.headers=true` để nhìn thấy header; ví dụ yêu cầu Kafka 2.7 trở lên để console consumer in được headers. Record cũ trong topic hiện `NO_HEADERS`, record mới hiện `MessageSource:mysql-login-connector`: SMT chạy khi record đi qua connector, nên không sửa ngược lịch sử. Vì vậy, consumer phải chấp nhận header có thể vắng mặt. Header giúp truy dấu đường đi, nhưng không thay cho key định danh nghiệp vụ hay một cơ chế xác thực nguồn.

Các lệnh và phiên bản trong sách phản ánh ví dụ thời điểm xuất bản: Kafka Connect 3.0 snapshot, JDBC Connector 10.3.x snapshot, Elasticsearch 7.5.2 và Elasticsearch connector 11.1.0 snapshot. Hãy dùng tài liệu đúng phiên bản cho tên lớp, thuộc tính, khóa document và cách đóng gói plugin hiện tại.

### Khi không có connector phù hợp

Cuối ví dụ, sách nhắc Connect API là công khai và ta có thể viết connector cho datastore chưa được hỗ trợ; tác giả khuyến khích chia sẻ connector qua Confluent Hub hoặc cộng đồng Kafka để người khác tìm và dùng. Phần triển khai vượt quá phạm vi chương; mô hình `Connector`/`Task` và trách nhiệm khi tự xây đã nêu ở §4.

## 24. Đổi điều kiện: đích append và worker dừng trước khi commit offset

Giữ nguyên ví dụ, nhưng sink không upsert theo `order_id`; nó append document mới cho mỗi record. Search index đã nhận document đầu tiên ở offset 450. Worker dừng trước khi commit offset. Sau restart, sink đọc lại offset 450 và tạo document thứ hai.

Kafka không thể xóa side effect đã xảy ra ở search index chỉ vì offset chưa commit. Nếu đích hỗ trợ idempotent upsert, dùng ID document ổn định từ `order_id`. Nếu mỗi event phải tạo một side effect riêng, dùng event ID bền vững và cơ chế deduplication/idempotency ở đích. Nếu không có cơ chế đó, chấp nhận duplicate hoặc thiết kế quy trình đối soát; không gọi đường đi này exactly-once.

## 25. Tự kiểm tra: connector khởi động lại từ offset nào?

Câu hỏi “offset nào?” phải chỉ rõ đang hỏi source hay sink. Source connector khởi động từ source offset gần nhất đã lưu trong Kafka Connect; nó chỉ có thể tiếp tục chính xác nếu nguồn còn log tương ứng và connector hiểu được offset đó. Sink connector tiếp tục từ Kafka topic partition offset đã commit; record có thể được giao lại nếu đích ghi xong nhưng offset chưa commit.

Nếu source log đã bị purge hoặc replication slot mất, khởi động lại không thể tái tạo lịch sử bằng con số offset. Có thể cần snapshot và đối soát mới. Nếu sink ghi side effect không idempotent, cần chuẩn bị cho replay trùng. Lời giải nằm trong retention, transaction và hợp đồng của từng connector, không có một offset chung cho cả pipeline.

## 26. Tóm lại: theo dõi từng ranh giới bền vững

Kafka Connect gom cấu hình, task, REST management, offset và chuyển đổi dữ liệu vào một runtime dùng chung. Connector kết nối loại hệ thống cụ thể; source task đọc từ nguồn, sink task ghi ra đích; worker phân phối và lưu trạng thái. Converter quyết định cách record có schema đi qua Kafka, còn SMT dành cho chỉnh sửa stateless từng record.

Source offset không phải Kafka offset. Snapshot phải nối chính xác với CDC log; log retention quyết định có thể tiếp tục hay cần dựng baseline lại. Sink write và offset commit là hai bước có thể bị crash ở giữa. Exactly-once chỉ đúng khi connector, runtime, broker, transaction và hệ thống đích cùng đáp ứng điều kiện đã nêu.

Trước khi vận hành, hãy trả lời: nguồn giữ thay đổi bao lâu; offset nào được commit ở mỗi phía; schema/key nào định danh record; đích xử lý replay thế nào; và ai xử lý DLQ, lag, credential, snapshot lại hoặc đối soát?

Chương 4 đặt data liberation trên một phổ. Ở phía tích hợp chặt với nguồn, ứng dụng phát event có contract khi ghi state; một số hệ còn có thể đọc lại stream ấy để duy trì state của chính mình. Đội sở hữu nguồn hiểu dữ liệu, phối hợp schema với consumer và bảo vệ compatibility. Ở phía phản ứng, framework tự query bảng hoặc parse CDC log trong khi đội nguồn ít biết event nào được tạo; schema không tương thích và việc lộ mô hình nội bộ dễ xảy ra. Connector giúp mở luồng từ hệ khó sửa hoặc chỉ còn được bảo trì, nhưng không nên trở thành đích mặc định cho mọi sản phẩm đang phát triển.

Broker chỉ có giá trị làm lớp giao tiếp chung khi dữ liệu trên stream đủ đúng và đáng tin. Chuyển row change vào Kafka mà không có hợp đồng ổn định chưa tạo ra một giao diện event nghiệp vụ đáng tin. Các lựa chọn query, log CDC, trigger, outbox và ranh giới trách nhiệm của chúng được phân tích ở [bài outbox, CDC và công bố sự kiện](/vi/notes/messaging/outbox-cdc-and-event-publication/).

## Nguồn và đối chiếu

- *Building Event-Driven Microservices*, Chương 4, PDF pp.71–96: data liberation, query capture, CDC, eventification, schema/DDL, trigger, sink và trách nhiệm nguồn; các phần khái niệm được nối với W183.
- *Data Engineering Design Patterns*, Chương 2, PDF pp.36–54: full/incremental load và polling; pp.55–60: mục tiêu độ trễ trong ví dụ CDC, đọc commit log, delete/metadata, cùng hình Debezium/Kafka Connect và topic PostgreSQL; pp.61–63: PostgreSQL `pgoutput` và Delta Lake CDF; pp.64–67: phân biệt loading/replication và các hệ quả của passthrough; p.101 footnote phân biệt Debezium Engine và Server, được giải thích thêm bằng tài liệu chính thức bên dưới. R0052 và R0060 đã đọc các đoạn CDC; replication đầy đủ vẫn là trọng tâm của W199.
- *Kafka: The Definitive Guide*, 2nd ed., Chương 9, PDF pp.327–368: yêu cầu tích hợp, Connect worker/connector/task/converter, ví dụ file và MySQL source/sink, cài plugin, xác thực cấu hình, SMT, offset, lỗi và lựa chọn thay thế. Các ví dụ cấu hình thuộc phiên bản cũ; không sao chép thành cấu hình production hiện hành.
- [Apache Kafka 4.4 — Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/): worker mode, giới hạn task, converter, thứ tự và danh mục SMT, cấu hình header, error reporting, plugin discovery, file connector packaging, REST config validation và phạm vi exactly-once theo connector; kiểm tra ngày 26/11/2026.
- [Apache Kafka 4.4 — Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/): `plugin.path`, cách worker tìm plugin và class-loader isolation cho plugin cùng dependency.
- [Confluent JDBC Source Connector](https://docs.confluent.io/kafka-connectors/jdbc/current/source-connector/index.html) và [configuration reference](https://docs.confluent.io/kafka-connectors/jdbc/current/source-connector/source_config_options.html): polling mode, giới hạn timestamp, delivery at-least-once, giới hạn task, timestamp delay và yêu cầu với cursor column. Đây là semantics của plugin Confluent cụ thể, không phải bảo đảm chung của mọi source connector. Đối chiếu ngày 26/11/2026.
- [Confluent Elasticsearch Service Sink](https://docs.confluent.io/kafka-connectors/elasticsearch/current/overview.html) và [configuration reference](https://docs.confluent.io/kafka-connectors/elasticsearch/current/configuration_options.html): document ID khi dùng key hoặc `topic+partition+offset`, delivery at-least-once và hành vi idempotent khi redelivery; đây là semantics của connector Confluent hiện hành, không phải mọi Elasticsearch sink. Đối chiếu ngày 26/11/2026.
- [Apache Kafka 4.4 — Connector Development Guide](https://kafka.apache.org/44/kafka-connect/connector-development-guide/): connector tạo task để chia công việc; source exactly-once cần offset có nghĩa và khả năng resume đúng vị trí; kiểm tra ngày 14/11/2026.
- [Apache Kafka 4.4 — Kafka Streams Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): state store, join, aggregation và windowing cần xử lý trạng thái qua nhiều record.
- [Apache Kafka 4.4 — Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/): đối chiếu ranh giới quyền của worker, plugin, REST API và credential; phạm vi đọc tập trung vào mô hình bảo mật Connect.
- [Apache Kafka 4.4 — Kafka Connect Administration](https://kafka.apache.org/44/kafka-connect/administration/): trạng thái connector/task, phân task lại, endpoint quản trị và hành vi pause/stop/restart.
- [Apache Kafka 4.4 — Configuration Providers](https://kafka.apache.org/44/configuration/configuration-providers/): tham chiếu credential từ provider ngoài; file provider cần giới hạn đường dẫn được phép đọc.
- Tài liệu [Debezium PostgreSQL connector 3.7](https://debezium.io/documentation/reference/3.7/connectors/postgresql.html): logical decoding, snapshot, streaming WAL và resume; đây là nhánh stable được kiểm tra ngày 14/11/2026 và chỉ áp dụng cho PostgreSQL.
- Tài liệu [Delta Lake Change Data Feed](https://docs.delta.io/delta-change-data-feed/): bật CDF, đọc theo version, metadata của insert/update/delete và giới hạn retention; đây là change feed của Delta table, không phải PostgreSQL WAL CDC.
- Tài liệu [Debezium MySQL connector 3.7](https://debezium.io/documentation/reference/3.7/connectors/mysql.html): đối chiếu binlog, snapshot nhất quán và resume; nhánh stable được kiểm tra ngày 26/11/2026.
- Tài liệu [Debezium 3.7 Engine](https://debezium.io/documentation/reference/3.7/development/engine.html) và [Debezium 3.7 Server](https://debezium.io/documentation/reference/3.7/operations/debezium-server.html): đối chiếu runtime thư viện trong process JVM với ứng dụng source/sink độc lập, nơi lưu offset, trách nhiệm khi lỗi và giới hạn delivery theo sink; kiểm tra ngày 04/11/2026.

Các vị trí MySQL p810, Kafka partition 2/offset 450 và tên `o-42` là dữ liệu minh họa, không phải kết quả chạy. Guarantee chính xác phụ thuộc phiên bản Kafka, chế độ Connect, plugin, cấu hình, retention và transaction capability của hệ thống đích.
