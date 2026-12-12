---
title: "Admin API và vòng đời topic"
category: "Messaging"
tags: ["kafka", "admin-api", "topic", "partition", "acl", "operations"]
description: "Tạo, quan sát và thay đổi topic bằng Admin API; theo dõi phạm vi hoàn tất bất đồng bộ, cấu hình, quyền truy cập và rủi ro khi mở rộng partition."
updated: 2026-11-26
translationKey: "messaging/kafka-admin-apis-and-topic-lifecycle"
draft: false
---

Một topic mới không chỉ là một cái tên trong cấu hình. Kafka phải ghi nhận topic trong metadata, tạo partition và replica, phân phối thông tin đó tới broker, rồi để producer và consumer dùng cùng một cấu trúc. Vì vậy, một lệnh quản trị có thể đã được chấp nhận nhưng chưa được mọi broker quan sát; một thao tác tăng partition có thể làm thay đổi cách key đi tới partition; và một ACL được tạo chưa chắc đã xuất hiện ngay trong mọi lần đọc metadata.

Bài này theo dõi ba câu hỏi qua từng thao tác: **đã yêu cầu thay đổi gì, API xác nhận điều gì, và thành phần nào đã quan sát được thay đổi ấy?** Ta sẽ dùng Java Admin API và công cụ dòng lệnh để quản lý topic, nhưng giữ rõ ranh giới giữa lời xác nhận của một request và trạng thái đã hội tụ trên toàn cluster.

## 1. Admin API gửi ý định quản trị tới Kafka

Ứng dụng không nên tự sửa file dữ liệu hay metadata của broker để tạo topic. Nó gửi một yêu cầu mô tả trạng thái mong muốn: tạo topic với số partition và replication factor nào, thay cấu hình nào, hoặc cấp quyền nào. Kafka kiểm tra yêu cầu, cập nhật metadata qua thành phần điều phối của cluster, rồi trả kết quả cho client.

Hãy tưởng tượng ứng dụng IoT nhận dữ liệu từ một mẫu thiết bị mới. Nếu topic được chọn theo loại thiết bị, đội vận hành có thể tạo topic trước, hoặc ứng dụng có thể hỏi Kafka và tạo topic khi gặp loại mới. Cách thứ hai bỏ được một bước thủ công, nhưng cũng có thể biến dữ liệu sai hoặc tên thiết bị bất thường thành hàng loạt topic ngoài dự kiến. Nếu cần tạo động, hãy xác thực tên và loại thiết bị, giới hạn quyền tạo topic, rồi dùng Admin API để quản lý cấu hình có chủ đích. Đừng dựa vào việc producer gửi thử rồi bắt lỗi topic chưa tồn tại, bật tự tạo topic để che thiếu cấu hình, hay gọi API nội bộ không có cam kết tương thích.

Trong Java, giao diện dùng chung hiện nay là `Admin`. Sách có thể gọi client là `AdminClient`; khi đọc ví dụ cũ, hãy phân biệt tên lớp với mô hình API đang dùng. Đoạn mã ở đây minh họa API Kafka 4.4, không khẳng định các mặc định giống nhau ở mọi ngôn ngữ hoặc phiên bản.

Admin API thích hợp cho công cụ triển khai, màn hình quản trị và job tự động hóa. Nó không thay thế quyết định thiết kế topic: ứng dụng vẫn phải chọn key, số partition, replication factor, retention và quyền truy cập theo nhu cầu dữ liệu.

Java Admin API gom các thao tác quản trị công khai vào một giao diện lớn: liệt kê, mô tả, tạo và xóa topic; xem cluster và consumer group; thay cấu hình; quản lý ACL. Sách viết trong thời kỳ Kafka còn hỗ trợ ZooKeeper và khuyên không sửa metadata trực tiếp ở đó. Cảnh báo về API nội bộ vẫn đúng, còn bối cảnh đã đổi: Kafka 4.0 trở lên chỉ hỗ trợ KRaft. Hãy dùng Admin API công khai để thay đổi trạng thái; bài [Metadata KRaft và controller](/vi/notes/messaging/kafka-kraft-metadata-and-controller/) giải thích nơi cluster ghi nhận metadata hiện nay.

Replication factor còn liên quan đến vị trí đặt bản sao. Khi broker được gắn rack và bộ gán replica dùng thông tin đó, Kafka có thể đặt các bản sao của một partition ở những rack khác nhau để giảm rủi ro một sự cố rack làm mất mọi replica. RF=3 mà cả ba broker cùng một miền lỗi vẫn không tạo ra ba miền chịu lỗi. Sách có nêu cờ tắt rack-aware assignment; chỉ dùng khi hiểu rõ rằng nó đổi trade-off về fault domain.

Sách khuyên dùng `--if-not-exists` để lệnh tạo topic có thể chạy lại khi topic đã có. Ngược lại, không nên dùng `--if-exists` cho lệnh alter một cách máy móc: nếu topic mục tiêu bị thiếu, cờ này có thể biến lỗi đáng lẽ phải phát hiện thành im lặng. Dù dùng cờ nào, hãy kiểm tra trạng thái cuối cùng.

## 2. Lời gọi trả về trước; kết quả thật nằm trong Future

Nhiều phương thức Admin trả về ngay một đối tượng kết quả như `CreateTopicsResult` hoặc `AlterConfigsResult`. Đối tượng đó chứa các `KafkaFuture` cho thao tác được gửi đi. Việc phương thức Java trả về không có nghĩa broker đã hoàn tất thay đổi.

Một lớp kết quả thường có `values()` để lấy Future của từng topic hoặc tài nguyên, và `all()` để chờ kết quả tổng hợp. Ví dụ, `createTopics(...)` có thể trả về `CreateTopicsResult` ngay; chỉ khi chờ Future tương ứng thì thread gọi mới biết topic đó được tạo hay bị từ chối. Future thành công xác nhận phần thao tác mà API hứa, không có nghĩa mọi broker đã cập nhật bản metadata cục bộ của mình.

Nếu gọi `get()`, thread hiện tại chờ Future hoàn thành. Điều này có thể hợp lý trong một lệnh quản trị chạy tuần tự, nhưng nếu gọi trong HTTP handler, thread xử lý request có thể bị giữ lại. Ứng dụng bất đồng bộ có thể nối callback hoặc Future vào luồng xử lý riêng, đồng thời đặt giới hạn thời gian chờ.

Hãy hình dung một API HTTP nhận `GET /topics/invoices`, gọi `describeTopics()` rồi trả mô tả khi Kafka phản hồi. Nếu handler gọi `get()`, request HTTP đầu tiên có thể giữ event loop trong lúc chờ; các request khác cùng loop cũng phải đợi dù chúng có thể cần xử lý rất nhanh. Nối phản hồi vào Future giúp handler nhường luồng xử lý trong thời gian chờ. Callback của `KafkaFuture` vẫn chạy trên luồng callback riêng của client, vì vậy callback nên làm ngắn gọn; nếu framework yêu cầu ghi response trên event loop hoặc context của request, hãy chuyển kết quả về đúng context trước khi gửi.

`Admin` tạo từ API hiện hành là thread-safe. Tuy vậy, Kafka chạy các callback `KafkaFuture` qua một thread đơn của client; callback dài hoặc chờ I/O khác có thể làm chậm việc hoàn tất callback khác. Nếu callback phải làm việc nặng, hãy chuyển phần đó sang executor của ứng dụng.

Một Future hết thời gian chờ cũng không tự chứng minh Kafka chưa làm gì. Request có thể đã tới controller, thay đổi đã được áp dụng nhưng phản hồi bị trễ hoặc mất. Khi không biết request đã thành công hay chưa, hãy đọc lại trạng thái hiện tại trước khi gửi lệnh tiếp theo.

Có thể theo dõi ba mốc: phương thức Java trả đối tượng kết quả; Future cho thao tác hoàn tất ở phía controller; rồi metadata được các broker khác nhìn thấy. Ví dụ, sau khi tạo topic thành công, `listTopics()` hoặc `describeTopics()` gửi tới broker chưa nhận metadata mới vẫn có thể chưa thấy topic trong vài giây. Nếu quy trình kế tiếp cần xác nhận trạng thái, đọc lại có giới hạn và backoff; đừng gửi lại lệnh tạo chỉ để ép metadata cập nhật.

## 3. Một batch có thể thành công một phần

Các API nhận nhiều topic hoặc nhiều tài nguyên thường trả kết quả theo từng mục. Tạo năm topic trong một request không biến cả năm thành một giao dịch. Một topic có thể được tạo, topic khác có thể đã tồn tại, còn một topic nữa thất bại vì thiếu quyền.

Đọc đúng Future của từng topic để xác định kết quả. Nếu chỉ chờ một Future tổng hợp, lỗi của một mục có thể làm ta bỏ qua những mục đã hoàn tất. Quy tắc tương tự áp dụng cho thay đổi cấu hình, ACL và một số thao tác trên replica: xem kết quả theo tài nguyên, rồi đối chiếu lại trạng thái.

Hầu hết thao tác nhận một collection tài nguyên để gửi theo lô; gom nhiều mục vào một request thường giảm số lượt gọi. Mỗi thao tác có lớp `Options` riêng để chọn cách xử lý của lời gọi, thường gồm `timeoutMs`; API cũng có overload dùng mặc định khi ta không truyền options. Gửi theo lô tiết kiệm round-trip nhưng không biến nhiều topic hay nhiều resource thành một transaction chung: phải kiểm tra kết quả từng mục.

Khi thiết kế job tự động hóa, hãy làm rõ thao tác có thể chạy lại an toàn hay cần bước kiểm tra trước. Tạo topic lại sau timeout chẳng hạn có thể trả `TopicExistsException`; khi đó cần mô tả topic và xác nhận cấu hình thực tế thay vì mặc định rằng lần trước đã tạo đúng ý muốn.

Giao diện Admin phẳng: các thao tác topic, broker, ACL và config được tìm trong cùng một bề mặt API thay vì chia thành nhiều namespace. Cách này tạo một giao diện lớn, nhưng IDE và Javadoc vẫn cho biết thao tác công khai nào tồn tại. Nếu một lệnh chưa có trong API công khai, đừng thay bằng endpoint nội bộ; hãy dùng công cụ được hỗ trợ hoặc chờ API phù hợp.

## 4. Tạo và đóng Admin đúng vòng đời

Tạo một Admin client từ cấu hình bootstrap servers và cấu hình bảo mật cần thiết. Dùng lại client trong phạm vi một dịch vụ hoặc một job thay vì tạo client mới cho từng thao tác; khi kết thúc, đóng nó để giải phóng thread và kết nối.

`bootstrap.servers` là danh sách seed để Admin tìm metadata và khám phá các broker; nó không cần liệt kê mọi broker trong cluster. Đặt nhiều địa chỉ khác nhau để client còn điểm bắt đầu nếu một broker đang tắt. Tài liệu Kafka 4.4 khuyến nghị có hơn một địa chỉ và cho biết thường chỉ cần hai hoặc ba seed. Các thao tác sau đó tự gửi tới node cần thiết: tạo topic đi tới controller; đọc mô tả có thể đi tới broker; lỗi tạm thời có thể khiến client làm mới metadata rồi thử node phù hợp.

`close(Duration)` cho phép client chờ các thao tác đang chạy trong một khoảng ân hạn. Trong thời gian đóng, client không nhận thao tác mới; khi hết ân hạn, thao tác chưa hoàn tất bị hủy ở phía client và Future có thể kết thúc bằng `TimeoutException`. Vì vậy, trình tự thường là gửi các yêu cầu, chờ hoặc thu thập kết quả theo chính sách của ứng dụng, rồi mới đóng client.

Thời gian chờ trong API cũng không phải một lời hứa rằng mọi thành phần trong cluster đã đọc metadata mới. Nó giới hạn thời gian client chờ kết quả. Ta vẫn cần bước đọc lại trạng thái khi phần sau của quy trình phụ thuộc vào việc broker khác đã nhìn thấy thay đổi.

DNS và timeout có thể làm một lời gọi Admin thất bại trước cả khi ta biết request đã tới controller hay chưa. Hai tình huống DNS trong sách giải quyết hai việc khác nhau:

| Tình huống | Cách phân giải | Điều cần nhớ |
|---|---|---|
| Một tên bootstrap là alias trỏ tới nhiều broker có hostname riêng | `resolve_canonical_bootstrap_servers_only` phân giải bootstrap thành các tên canonical | Có thể giúp tên máy client dùng khớp với principal broker trong một số cấu hình SASL; vẫn phải kiểm tra principal và tên trong chứng thư TLS của môi trường thật. Tùy chọn này chỉ xử lý bước bootstrap; sau đó hành vi giống `use_all_dns_ips`. |
| Một hostname trả về nhiều địa chỉ IP, chẳng hạn địa chỉ dự phòng của một lớp cân bằng tải | `use_all_dns_ips` thử từng IP cho tới khi kết nối được; sau khi đã thử hết, client phân giải hostname lại | Trong Kafka 4.4 đây là mặc định. Nó giúp không mắc ở IP đầu tiên nếu IP đó không kết nối được, nhưng không thay thế health check hay bảo đảm cân bằng tải. |

Các giới hạn thời gian cũng thuộc ba tầng khác nhau:

| Giới hạn | Phạm vi | Kafka 4.4 Java Admin client |
|---|---|---|
| `request.timeout.ms` | Chờ phản hồi cho một request; nếu hết hạn, client có thể retry khi phù hợp hoặc báo lỗi | Mặc định 30 giây |
| `default.api.timeout.ms` | Thời gian mặc định cho toàn bộ một API operation nếu lời gọi không truyền timeout riêng | Mặc định 60 giây |
| `timeoutMs` trong `Options` | Giới hạn riêng cho thao tác được gọi; có thể thay mặc định API | Giá trị phụ thuộc thao tác và ứng dụng |
| `KafkaFuture.get(timeout)` | Thời gian thread ứng dụng chịu chờ kết quả | Hết hạn ở đây không tự hủy request hay chứng minh cluster chưa đổi trạng thái |

Sách ghi `request.timeout.ms` mặc định 120 giây cho phiên bản lúc xuất bản; Kafka 4.4 ghi mặc định 30 giây. Không bê con số cũ sang client hiện hành. Tăng bất kỳ timeout nào cũng không làm metadata hội tụ nhanh hơn; hãy chọn giới hạn cho đường request và đọc lại trạng thái khi kết quả còn chưa biết.

## 5. Tạo topic phải xác nhận cả cấu hình lẫn mục đích

Một topic có ba quyết định ban đầu dễ bị xem nhẹ: tên, số partition và replication factor. Số partition quyết định mức song song có thể đạt trong một group; replication factor quyết định số bản sao được duy trì. Cả hai phải phù hợp với kích thước cluster và mục tiêu chịu lỗi.

Ví dụ tạo topic `invoice-events` với 6 partition và replication factor 3 chỉ hợp lý nếu cluster có đủ broker và ứng dụng cần mức song song đó. Nếu broker cho phép tự tạo topic khi producer gửi nhầm tên, một lỗi đánh máy có thể sinh topic với cấu hình mặc định ngoài dự kiến; lifecycle được quản lý nên có quy tắc rõ cho auto-creation và bước xác nhận.

Sách đưa ra một trường hợp cấu hình topic có mục đích cụ thể: Kafka Connect và Schema Registry dùng topic để lưu cấu hình. Một partition giữ các thay đổi cấu hình theo một thứ tự duy nhất; replication factor 3 tạo thêm bản sao để chịu lỗi broker; `cleanup.policy=compact` giữ lại giá trị mới nhất của từng key sau khi compaction chạy. Ba lựa chọn giải quyết ba vấn đề khác nhau. Replication factor 3 chỉ phù hợp nếu cluster có đủ broker, và bản thân nó không thay thế chính sách `acks`/ISR hay bảo đảm rằng một lỗi bất kỳ cũng không mất dữ liệu.

Tên topic hiện bị giới hạn tối đa 249 ký tự theo tài liệu Kafka 4.4. Sách cũng lưu ý dấu chấm và gạch dưới có thể làm tên metric khó phân biệt; tránh để hai topic chỉ khác nhau ở `.` và `_`, đồng thời đừng đặt tên ứng dụng theo tiền tố nội bộ `__`.

Khi cluster đã khai báo rack cho broker, công cụ tạo topic có thể phân bố replica của một partition sang các rack khác nhau để một lỗi rack không lấy đi mọi bản sao. `--disable-rack-aware` tắt cách phân bố đó; chỉ dùng khi muốn bỏ chủ ý này, không phải để sửa một replica assignment chưa hiểu rõ.

Trước khi chạy tự động, hãy xác nhận tên theo quy ước, partitions, replication factor, cleanup policy, retention và quyền của principal tạo topic. Nếu topic đã tồn tại, hãy mô tả cấu hình hiện tại và so với cấu hình mong đợi. “Đã tồn tại” chỉ nói rằng có một topic cùng tên, không nói nó có đúng số replica hay quy tắc lưu giữ.

Sách minh họa việc tạo topic bằng công cụ dòng lệnh với đủ ba quyết định đó: `--topic`, `--partitions` và `--replication-factor`. Ví dụ theo cú pháp Kafka 4.4:

~~~bash
bin/kafka-topics.sh --bootstrap-server broker-a:9092 \
  --create --topic invoice-events --partitions 6 --replication-factor 3
~~~

Truyền rõ số partition và replica giúp tránh vô tình dùng mặc định của cluster. Trong ví dụ sách, `my-topic` được tạo với 8 partition và replication factor 2. Khi rack-aware assignment được cấu hình, Kafka phân bố replica của từng partition qua các rack; `--disable-rack-aware` chủ động bỏ qua lựa chọn đó. Có thể thêm cấu hình topic lúc tạo, nhưng sách lưu ý một số tùy chọn `kafka-topics.sh` đã deprecated; dùng `kafka-configs.sh` cho các thay đổi cấu hình sau đó. Đừng coi lệnh thành công là bằng chứng topic có đủ bản sao đang đồng bộ; hãy mô tả và đối soát trạng thái sau đó.

Automation có thể dùng `--if-not-exists` để lệnh tạo chạy lại mà không báo lỗi khi topic đã có; bước kiểm tra cấu hình mong muốn vẫn cần thiết. Tùy chọn `--if-exists` đi cùng `--alter` có thể che lỗi topic chưa tồn tại, kể cả topic lẽ ra phải được tạo ở bước trước. Chỉ dùng nó khi bỏ qua topic vắng mặt đúng là hành vi mong muốn.

## 6. List cho biết tên; describe giúp xác minh trạng thái

`listTopics()` hữu ích khi cần khám phá cluster, nhưng phải lấy toàn bộ danh sách chỉ để tìm một tên đã biết thường là việc thừa. Khi đã biết topic cần kiểm tra, có thể gọi `describeTopics()` trực tiếp với tên đó. Danh sách tên cũng chưa đủ để xác nhận partition có leader, replica nào đang giữ bản sao, hay cấu hình nào đang có hiệu lực.

`describeTopics()` trả metadata cấu trúc như số partition, leader, replica và ISR; nó không trả cấu hình topic. Muốn kiểm tra retention hay `cleanup.policy`, hãy gọi `describeConfigs()` cho `ConfigResource` kiểu Topic. Tách hai lần đọc này giúp ta không nhầm “đủ partition và replica” với “có đúng chính sách lưu dữ liệu”. Với tên không tồn tại, Future của thao tác mô tả thất bại; chỉ xem lỗi topic-không-tồn-tại là trạng thái vắng mặt. Timeout hoặc lỗi quyền không chứng minh topic chưa có.

Khi triển khai, dùng metadata topic như một bước kiểm tra sau thay đổi: tên có đúng không, partition count đã tới mức yêu cầu chưa, replication factor có khớp không, và các partition có leader hoạt động không. Đọc cấu hình riêng để so sánh các giá trị cần thiết.

Đôi khi request tạo hoặc tăng partition đã thành công nhưng một broker được hỏi vẫn chưa thấy metadata mới. Tài liệu Java API cảnh báo có thể cần thêm thời gian trước khi mọi broker nhận ra topic hoặc partition mới. Vì vậy, nếu một lần describe ngay sau thao tác chưa thấy kết quả, hãy retry có giới hạn và khoảng nghỉ; đừng gửi lặp một thay đổi nguy hiểm chỉ để “ép” metadata cập nhật.

Sách còn phân biệt một số góc nhìn của `kafka-topics.sh`: `--list` cho tên topic, thường không theo thứ tự; `--exclude-internal` bỏ topic nội bộ khỏi danh sách. `--describe` cho số partition, replication factor, các cấu hình override và từng partition cùng leader, replicas, ISR. Java `describeTopics()` không trả topic config, vì vậy trong Admin API phải đọc thêm `describeConfigs()` như phần trên.

Các bộ lọc CLI trong sách gồm topic có override, topic nội bộ, partition under-replicated, ở đúng ngưỡng min-ISR, dưới min-ISR và không có leader. Đây là các góc nhìn để khoanh vùng, không phải một phán quyết duy nhất: under-replicated có thể là quá trình bảo trì đang diễn ra; ở đúng ngưỡng min-ISR nghĩa là không còn replica đồng bộ dư ra; dưới ngưỡng thì producer dùng `acks=all` có thể bị từ chối ghi; partition không có leader mới là trạng thái không thể phục vụ đọc/ghi bình thường. Với Kafka 4.4, đối chiếu các điều kiện này với metric `UnderReplicatedPartitions`, `AtMinIsrPartitionCount`, `UnderMinIsrPartitionCount` và `OfflineReplicaCount`, rồi xem lag và thời gian kéo dài trước khi xử lý.

## 7. Topic config có giá trị mặc định và override riêng

Kafka lấy mặc định ở broker làm cấu hình nền. Một topic có thể đặt override riêng khi tạo hoặc cập nhật về sau. Nếu không có override, giá trị hiệu lực đến từ cấu hình server; mô tả các override của topic không nhất thiết liệt kê toàn bộ cấu hình nền.

Ví dụ, `retention.ms` quyết định tuổi tối đa trước khi Kafka có thể bỏ các segment cũ với cleanup policy `delete`. `retention.bytes` giới hạn kích thước log theo từng partition, nên giới hạn tổng gần đúng của topic phụ thuộc cả số partition. `cleanup.policy=compact` giữ các bản ghi mới nhất theo key qua quá trình compaction; nó không làm mỗi key chỉ có đúng một record ngay lập tức.

Muốn đặt override cho riêng một topic, sách dùng `kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type topics --entity-name my-topic --add-config retention.ms=3600000`. Giá trị này đặt thời gian giữ dữ liệu của `my-topic` thành một giờ; nó không thay mặc định cho topic khác. Đó là giá trị được đặt riêng, nên khi xem lại bằng CLI cần nhớ `--describe` chỉ cho thấy override, như mục tiếp theo giải thích.

Chọn cấu hình dựa trên cách dữ liệu được đọc lại. Nếu consumer cần thời gian để phục hồi sau nhiều giờ gián đoạn, retention phải đủ dài cho thời gian gián đoạn đó và phần backlog. Cấu hình retention quá ngắn có thể khiến consumer quay lại sau một sự cố nhưng dữ liệu cần đọc đã hết hạn.

Bảng 12-2 trong sách gom nhiều cấu hình topic. Ta không cần chỉnh tất cả, nhưng cần biết chúng đang điều khiển phần nào của log:

| Nhóm | Cấu hình tiêu biểu | Điều cần suy luận trước khi đổi |
|---|---|---|
| Giữ hoặc dọn dữ liệu | `cleanup.policy`, `retention.ms`, `retention.bytes`, `file.delete.delay.ms` | Retention theo thời gian/kích thước chỉ bỏ segment theo ranh giới segment; `retention.bytes` áp dụng theo partition. Độ trễ xóa file là khoảng chờ dọn file, không phải thời gian giữ dữ liệu nghiệp vụ. |
| Log compaction | `min.cleanable.dirty.ratio`, `min.compaction.lag.ms`, `max.compaction.lag.ms`, `delete.retention.ms` | Ratio quyết định khi log đủ bẩn để compact; lag đặt thời gian tối thiểu/tối đa trước khi record đủ điều kiện; tombstone phải còn đủ lâu để consumer quét snapshot. Compaction không chạy ngay tại thời điểm ghi. |
| Đoạn log và index | `segment.bytes`, `segment.ms`, `segment.jitter.ms`, `segment.index.bytes`, `index.interval.bytes`, `preallocate` | Segment lớn giảm số file nhưng làm ranh giới retention thô hơn; index dày giúp seek gần offset hơn nhưng tốn dung lượng; jitter giảm nhiều segment roll cùng thời điểm. |
| Nén và kích thước record batch | `compression.type`, `max.message.bytes` | Broker có thể giữ codec producer gửi hoặc chọn codec theo topic; giới hạn batch cần tương thích với producer, broker và consumer fetch. |
| Timestamp | `message.timestamp.type`, `message.timestamp.difference.max.ms` (tên trong sách) | `CreateTime` dùng timestamp từ client; `LogAppendTime` dùng thời điểm broker ghi. Ở phiên bản sách mô tả, `message.timestamp.difference.max.ms` giới hạn độ lệch giữa timestamp của record và giờ broker lúc nhận, chỉ áp dụng với `CreateTime`. Kafka 4.4 thay giới hạn chung đó bằng `message.timestamp.before.max.ms` và `message.timestamp.after.max.ms`, cũng chỉ áp dụng cho `CreateTime`. |
| Độ bền và bầu leader | `min.insync.replicas`, `unclean.leader.election.enable` | `min.insync.replicas` cùng producer `acks=all` có thể từ chối ghi khi ISR quá nhỏ; unclean election có thể khôi phục khả dụng bằng cách chấp nhận mất record chưa được sao chép. Xem thêm bài [Replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/). |
| Ghi xuống đĩa | `flush.messages`, `flush.ms` | Ép fsync thường xuyên không thay thế replication. Tài liệu Kafka 4.4 nhìn chung khuyên dựa vào replication và flush nền của hệ điều hành, trừ khi có yêu cầu đã đo và kiểm chứng. |
| Throttle khi di chuyển replica | `leader.replication.throttled.replicas`, `follower.replication.throttled.replicas` | Giới hạn replica nào được tăng/giảm tốc trong reassignment; phải phối hợp với kế hoạch di chuyển, nếu không có thể làm cân bằng kéo dài hoặc ảnh hưởng workload. |
| Thông số từ bảng của sách | `message.format.version`, `message.downconversion.enable` | Đây là ví dụ phụ thuộc thời điểm xuất bản. Trong Kafka 4.4, `message.downconversion.enable` không còn tác dụng; hãy đối chiếu cấu hình hiện hành thay vì sao chép bảng cũ nguyên xi. |

Cấu hình chỉ trở nên có nghĩa khi nối với câu hỏi cụ thể: dữ liệu được giữ bao lâu, consumer cần replay đến đâu, record lớn tối đa bao nhiêu, và mức mất dữ liệu nào được chấp nhận. Không đổi nhiều giới hạn cùng lúc nếu chưa biết thay đổi nào tạo ra kết quả mới.

## 8. Thay cấu hình theo ý nghĩa của phép cập nhật

Có hai cách đọc cấu hình trong chương này và không nên xem chúng là một. Với Java Admin API, `describeConfigs()` đọc cấu hình theo tài nguyên như topic, broker hoặc broker logger. Kafka 4.4 trả cả giá trị mặc định; `isDefault()`, `ConfigEntry.source()` và các synonym giúp phân biệt giá trị hiệu lực với nơi nó được đặt. Giá trị nhạy cảm được trả về là `null`, nên kết quả không thể khôi phục bí mật đã che.

`kafka-configs.sh --describe` tập trung vào các override được đặt riêng. Ví dụ của sách cho topic `my-topic` chỉ in `retention.ms=3600000`; lệnh không ghép override đó với mọi mặc định của broker để tạo thành một bản cấu hình hiệu lực hoàn chỉnh. Nếu một key không xuất hiện, đừng suy ra Kafka không có giá trị cho nó. Automation cần đọc override và có nguồn riêng đáng tin cậy cho cấu hình nền của cluster; cấu hình tĩnh trên broker cũng phải được quản lý ở nơi khác.

`incrementalAlterConfigs` mô tả từng thay đổi bằng resource, key cấu hình và phép toán. Bốn phép toán có ý nghĩa khác nhau:

| Phép toán | Ý nghĩa | Ví dụ phù hợp |
|---|---|---|
| `SET` | Đặt giá trị mới | Đặt `retention.ms` thành thời gian lưu cụ thể. |
| `DELETE` | Bỏ giá trị đặt riêng để quay về giá trị kế thừa/mặc định | Gỡ override `retention.ms` của topic; thao tác này không xóa topic. |
| `APPEND` | Thêm giá trị vào cấu hình dạng danh sách | Thêm một policy nếu key hỗ trợ phép toán list. |
| `SUBTRACT` | Bỏ một phần tử khỏi danh sách | Gỡ một phần tử mà không gửi lại toàn bộ list. |

`APPEND` và `SUBTRACT` chỉ có nghĩa với cấu hình kiểu list; chúng không phải cách thay `SET` nói chung. Thay đổi trên cùng một resource được xử lý nguyên tử theo API, nhưng một request có nhiều resource không phải giao dịch chung: resource này có thể thành công trong khi resource khác thất bại. Hãy đọc kết quả riêng cho từng resource.

Sách minh họa gỡ override bằng `kafka-configs.sh --alter --entity-type topics --entity-name my-topic --delete-config retention.ms`. Sau lệnh này, topic nhận giá trị từ lớp cấu hình kế tiếp; key vẫn có ý nghĩa và topic vẫn tồn tại. Trước khi chạy, hãy xác định giá trị nào sẽ thay thế override, rồi đọc lại cấu hình sau thay đổi.

Chương 12 giới thiệu `kafka-configs.sh` để đổi cấu hình động trên topic, broker, user và client; đây là giao diện dòng lệnh bên cạnh Java Admin API. Tùy chọn và định dạng file cấu hình phụ thuộc phiên bản, nên đọc help của đúng binary trước khi tự động hóa. Đọc được cấu hình đang chạy cũng không thay thế bản lưu có thể tái tạo: nếu broker dừng và file cấu hình duy nhất bị mất, API không thể khôi phục nội dung file ấy. Hãy lưu cấu hình trong hệ thống quản lý phiên bản hoặc một kho cấu hình có kiểm soát.

## 9. Số partition là tổng mới, không phải số cộng thêm

Khi tăng partition qua `createPartitions`, giá trị yêu cầu là tổng số partition mới. Nếu topic hiện có 6 partition và muốn có 12, hãy yêu cầu tăng tới 12; không truyền 6 với ý nghĩa “cộng thêm sáu”.

Kafka không hỗ trợ giảm số partition của một topic. Nếu đã chọn quá nhiều, cách điều chỉnh thường là tạo topic mới với cấu trúc mong muốn rồi chuyển dữ liệu và consumer theo kế hoạch. Xóa partition đang chứa một phần log sẽ làm thay đổi ánh xạ dữ liệu và checkpoint; đây không phải thao tác thu nhỏ đơn giản.

Nhiều partition hơn có thể tăng khả năng song song, nhưng cũng làm tăng metadata, số log, chi phí file và công việc điều phối. Tăng count chỉ vì một consumer đang chậm có thể không giải quyết partition nóng, xử lý chậm hoặc downstream bị nghẽn.

Sách nêu hai lý do cụ thể để tăng: chia topic qua nhiều broker nhằm tăng throughput tổng thể, và cho consumer group chạy thêm member. Trong một group, mỗi partition chỉ được giao cho một member tại một thời điểm; số partition vì thế giới hạn mức song song hữu ích của group.

Một lần gọi `createPartitions()` cho nhiều topic không phải một giao dịch chung. Topic này có thể tăng thành công trong khi topic khác thất bại; hãy đọc Future theo từng topic và đối soát số partition thực tế trước khi coi cả đợt thay đổi là hoàn tất. Ngay cả khi Future của một topic đã thành công, broker khác có thể cần thêm thời gian để thấy partition mới.

Một giới hạn quan trọng khác: không tự tăng partition của topic nội bộ Kafka như `__consumer_offsets`, `__transaction_state`, `__share_group_state` hay `__cluster_metadata`. Kafka quản lý chúng theo các quy tắc phân vùng nội bộ; thay số partition bằng tay có thể làm sai ánh xạ coordinator, lệch trạng thái hoặc gây lỗi cluster. Chỉ thay cấu hình topic ứng dụng sau khi xác nhận đúng loại tài nguyên.

## 10. Partition key gắn thứ tự với nơi lưu record

Với partitioner mặc định, record có key được định tuyến dựa trên key và số partition. Kafka bảo đảm thứ tự trong một partition; nó không đặt ra một thứ tự toàn cục giữa nhiều partition.

Giả sử với sáu partition, key `customer-42` đang đi vào partition 2. Khi số partition đổi thành mười hai, phép ánh xạ mặc định có thể đưa cùng key sang partition 8. Record cũ vẫn nằm trong partition 2; Kafka không tự chuyển lịch sử sang partition 8.

Sau thay đổi, consumer có thể đang xử lý record cũ ở partition 2 trong khi một worker khác đọc record mới ở partition 8. Nếu hai record tạo tác dụng nghiệp vụ phụ thuộc thứ tự, việc chỉ dùng cùng key không còn đủ để giữ chuỗi đó qua lần mở rộng. Với custom partitioner, kết quả còn tùy logic riêng của producer; phải kiểm tra chính logic ấy thay vì giả định công thức mặc định.

## 11. Ví dụ: tăng partition và lần theo thay đổi

Giả sử topic `orders` có 6 partition, RF=3. Một yêu cầu tăng tải muốn có 12 partition. Producer dùng key khách hàng và partitioner mặc định. Ta giả định để minh họa rằng trước đó hàm định tuyến đưa `customer-42` tới partition 2; sau khi tăng, nó đưa key tới partition 8.

Lệnh tương ứng trong Java có dạng:

~~~java
Map<String, NewPartitions> change = Map.of(
    "orders", NewPartitions.increaseTo(12)
);
CreatePartitionsResult result = admin.createPartitions(change);
result.values().get("orders").get(10, TimeUnit.SECONDS);
~~~

Ví dụ CLI trong sách đổi `my-topic` lên tổng cộng 16 partition rồi mô tả lại để kiểm tra:

~~~bash
bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --alter --topic my-topic --partitions 16
bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --describe --topic my-topic
~~~

`--partitions 16` là tổng mục tiêu, không phải số partition cộng thêm. Output `--describe` có partition count, replication factor, các cấu hình override và leader, replica, ISR của từng partition; hãy so kết quả thực tế với trạng thái dự kiến.

Future hoàn tất cho biết yêu cầu tăng partition của topic đã thành công theo phạm vi API. Nó không di chuyển record cũ từ partition 2, không chờ consumer xử lý backlog, và không chứng minh mọi broker/client đã thấy metadata mới ngay lập tức.

Khoảng chờ metadata còn có thể ảnh hưởng điểm bắt đầu của consumer. Nếu producer ghi vào partition mới trước khi group phát hiện partition đó, consumer chưa có committed offset cho partition mới. Với `auto.offset.reset=latest`, consumer có thể bắt đầu ở cuối log và bỏ qua record đã được ghi trong khoảng chờ. Tài liệu vận hành Kafka 4.4 khuyến nghị cân nhắc `by_duration` cho tình huống này: nó lùi tới một mốc thời gian để đọc bù phần mới, đổi lại có thể phát lại một đoạn dữ liệu và cần đồng hồ client/broker được đồng bộ. Cách chọn reset policy và checkpoint được giải thích trong bài Consumer, poll và commit offset.

Nếu ứng dụng tiếp tục ghi `customer-42`, record mới có thể tới partition 8 trong khi record cũ vẫn đang được xử lý ở partition 2. Hệ thống giữ thứ tự riêng trong từng partition; nó không sắp hai partition thành một chuỗi chung. Vì vậy, trước khi chạy lệnh thật, đội sở hữu dữ liệu cần quyết định có chấp nhận ranh giới thứ tự này hay cần kế hoạch chuyển topic.

## 12. Chọn giữa mở rộng tại chỗ và chuyển sang topic mới

Tăng partition tại chỗ phù hợp khi cần thêm năng lực song song và thay đổi định tuyến theo key không phá yêu cầu nghiệp vụ. Hãy kiểm tra producer partitioner, consumer group, stateful processor, số partition tối đa mà downstream hỗ trợ và thời điểm rollout.

Kafka không hỗ trợ giảm số partition của topic. Xóa một partition có thể xóa một phần dữ liệu; chuyển record sang các partition còn lại lại khó giữ thứ tự. Nếu cần ít partition hơn, sách khuyên xóa rồi tạo lại topic hoặc tạo topic phiên bản mới, chẳng hạn `orders-v2`, rồi chuyển traffic sang đó. Topic mới đòi hỏi kế hoạch cho sao chép/phát lại dữ liệu, producer, consumer, offset, thời điểm chuyển và thời gian giữ topic cũ; đừng xem việc đổi tên như một thao tác thu nhỏ tại chỗ.

Nếu thứ tự theo key phải liên tục qua lịch sử cũ và dữ liệu mới, tạo topic mới có thể dễ kiểm soát hơn. Quy trình có thể phát lại lịch sử hoặc chuyển tiếp một khoảng thời gian, rồi đổi producer/consumer theo mốc đã xác nhận. Cách này tốn thêm lưu trữ, thời gian và công sức phối hợp, nhưng cho phép định nghĩa rõ record cũ được xử lý đến đâu và record mới bắt đầu ở đâu.

Cả hai hướng đều cần kế hoạch cho offset và consumer. Đừng chỉ đổi producer mà quên group đang đọc topic, hoặc bắt consumer mới từ đầu mà không xác định tác động của việc phát lại. Chi tiết partition key và ordering được nối với bài về [record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/) và [ordering, partition key và concurrency](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/).

## 13. Xóa record đến offset không đồng nghĩa xóa vật lý an toàn

Admin API có thể xóa các record có offset nhỏ hơn một mốc trong từng partition. Đây là thao tác cắt bỏ phần đầu log để record ở những offset đó không còn được đọc qua giao diện thông thường; kết quả trả low watermark để kiểm tra ranh giới đã xóa. Các segment và file liên quan vẫn được Kafka dọn theo cơ chế lưu trữ, không nhất thiết biến mất ngay sau phản hồi.

Retention của topic cũng không phải bộ hẹn giờ xóa chính xác cho từng record. Kafka xóa theo segment; nếu một segment còn chứa record mới cần giữ, record cũ nằm cùng segment có thể còn tồn tại sau mốc retention. Vì vậy, “không còn đọc được bằng consumer” khác với “đã xóa vật lý khỏi mọi bản sao hoặc bản backup”. Nếu yêu cầu liên quan tới lưu giữ pháp lý, dữ liệu nhạy cảm hoặc xác nhận xóa tuyệt đối, phải xây quy trình theo khả năng của cluster và tầng lưu trữ, không xem retention hay `deleteRecords()` là bằng chứng secure erase.

Trước khi thực hiện, hãy xác định offset theo từng partition, lưu lại quyết định và kiểm tra consumer nào còn cần đọc vùng dữ liệu đó. Xóa sai mốc có thể làm các ứng dụng cần replay mất dữ liệu.

## 14. Xóa topic là thay đổi phá hủy và có thể chưa biến mất ngay

Xóa topic xóa cả cấu trúc lẫn toàn bộ message của nó. Đây không phải thao tác có thể hoàn tác; nếu dữ liệu còn cần, phải có kế hoạch sao lưu, phát lại hoặc chuyển sang topic khác trước khi xóa. Kiểm tra đúng cluster, đúng tên topic, chủ sở hữu, consumer đang chạy và dependency của job. Một biến môi trường rỗng hoặc tên topic sai không được phép biến thành lệnh xóa.

Sách mô tả xóa topic như một quy trình bất đồng bộ: yêu cầu đánh dấu topic để xóa, controller phát thông tin tới broker, rồi broker xóa metadata và file log. Thời gian dọn phụ thuộc khối lượng dữ liệu và công việc controller đang xử lý; cluster lớn có thể chậm hơn ví dụ nhỏ trong sách. Vì vậy, sách khuyên chỉ xóa một hoặc hai topic mỗi lần và chờ từng đợt hoàn tất thay vì gửi hàng loạt yêu cầu cùng lúc.

Một lệnh được gửi đi chưa chứng minh topic đã biến mất. Sách cảnh báo CLI có thể không đưa ra tín hiệu rõ rằng thao tác đã hoàn tất; hãy kiểm tra lại bằng `--list` hoặc `--describe` và chờ trạng thái hội tụ. Với Kafka 4.4, `delete.topic.enable` mặc định là `true`; nếu đặt thành `false`, broker từ chối yêu cầu xóa. Đây là cấu hình chỉ thay đổi sau khi broker khởi động lại. Future của Admin API và metadata quan sát được trên từng broker cũng có thể đạt trạng thái cuối ở những thời điểm khác nhau, nên đọc lại có giới hạn thay vì phát lặp lệnh xóa theo phản xạ.

Hai trường hợp dễ bị gọi chung là “xóa bị kẹt” cần được phân biệt. Nếu `delete.topic.enable` đang tắt, Kafka 4.4 từ chối yêu cầu; hãy đọc lỗi API và cấu hình broker thay vì chờ topic biến mất. Nếu yêu cầu đã được chấp nhận nhưng một replica ngoại tuyến, controller có thể chưa nhận đủ xác nhận để hoàn tất. Khi đó, kiểm tra sức khỏe broker/controller, assignment, ISR và log; khôi phục cluster theo runbook rồi đọc lại trạng thái bằng API hoặc CLI. Không sửa metadata hay xóa file để ép tiến trình đi tiếp.

Nếu xóa nhiều topic theo batch qua Admin API, kiểm tra kết quả riêng từng topic. Một topic thiếu quyền hoặc bị từ chối không làm các topic khác tự quay lại; lỗi tổng hợp không phải rollback.

Ngay cả topic chưa có message vẫn chiếm dung lượng và thư mục log, file handle, bộ nhớ cùng phần metadata controller phải theo dõi. Xóa topic rỗng vẫn có thể giải phóng tài nguyên, nhưng chỉ sau khi xác nhận không còn ai phụ thuộc vào tên topic hay cấu hình của nó.

## 15. ACL nói rõ ai được làm gì trên tài nguyên nào

Một ACL có thể được hiểu qua năm phần: principal, host, operation, resource và kiểu khớp tên tài nguyên. Ví dụ, cho `User:billing-api` quyền ghi topic `invoice-events` từ các host được phép là một chính sách cụ thể hơn nhiều so với “cấp quyền Kafka cho service”.

Tài nguyên có thể là topic, consumer group, cluster hoặc transactional ID. Resource pattern có thể khớp chính xác một tên hoặc tiền tố. Prefix tiện khi một service sở hữu một họ topic, nhưng tiền tố quá rộng có thể cấp quyền cho tài nguyên không liên quan.

Authentication trả lời “kết nối này là principal nào?”. Authorization trả lời principal đó được phép làm gì. Bật SASL/TLS mà không cấu hình authorizer không tự tạo ra chính sách giới hạn quyền. Chi tiết mô hình bảo mật, TLS và SASL được dành cho bài [Bảo mật Kafka] khi bài đó hoàn tất.

## 16. Khi bật authorizer, hãy hiểu mặc định trước khi cấp quyền

Trong Kafka 4.4, KRaft cluster có thể dùng `StandardAuthorizer`. Khi authorizer được bật, một tài nguyên không có ACL khớp thường bị từ chối với mọi principal trừ super user. `super.users` vì vậy cần được quản lý như quyền quản trị cao nhất.

Cấu hình `allow.everyone.if.no.acl.found=true` đổi hành vi cho tài nguyên chưa có ACL thành cho phép mọi người. Tài liệu Kafka khuyên giữ mặc định từ chối trong môi trường production, trừ khi quy trình bảo đảm mọi tài nguyên nhạy cảm đều có ACL rõ ràng. Dùng cấu hình này như một cách tắt kiểm soát có thể khiến topic mới tự mở rộng quyền truy cập ngoài dự kiến.

ACL chỉ có ý nghĩa nếu cluster đã bật authorizer và xác định principal nhất quán. Nếu không, lệnh tạo ACL có thể thành công về metadata mà không tạo lớp giới hạn mà đội vận hành tưởng rằng mình đã bật.

## 17. Cấp quyền nhỏ nhất cần thiết

Kafka CLI có các tùy chọn tiện ích như `--producer` và `--consumer`, tạo nhóm ACL thường cần cho vai trò đó. Producer thường cần quyền ghi và mô tả topic; consumer cần quyền đọc topic cùng quyền đọc group. Hãy kiểm tra tài liệu của phiên bản và đối chiếu quyền sinh ra trước khi áp dụng, nhất là khi client cần thao tác bổ sung.

Ví dụ minh họa cú pháp cấp quyền producer cho đúng topic:

    bin/kafka-acls.sh --bootstrap-server broker:9092 --add --allow-principal User:billing-api --producer --topic invoice-events

Consumer cần tên group cụ thể để không mở quyền đọc cho mọi nhóm:

    bin/kafka-acls.sh --bootstrap-server broker:9092 --add --allow-principal User:billing-worker --consumer --topic invoice-events --group billing-v1

Admin API cũng có `createAcls`, `describeAcls` và `deleteAcls`. Thêm một ACL trùng hệt ACL đang có không báo lỗi nhưng cũng không đổi gì; một batch nhiều ACL vẫn có thể thành công một phần. Việc đọc lại ACL ngay sau thay đổi có thể chưa thấy toàn bộ cập nhật. Hãy cấp quyền cho principal dịch vụ theo trách nhiệm của nó, không dùng một credential quản trị chung cho producer, consumer và job provisioning.

## 18. Thao tác consumer group cần tôn trọng tiến độ đã commit

Consumer group là nhóm consumer phối hợp việc đọc các partition. `kafka-consumer-groups.sh` giúp liệt kê group, xem trạng thái và offset, xóa group hoặc điều chỉnh checkpoint. Trong Kafka hiện đại, consumer group được quản lý qua cluster; khung trong sách về group lưu bằng ZooKeeper mô tả một cách triển khai của phiên bản cũ, không phải quy trình cho Kafka 4.4. Ad hoc consumer chạy bằng console thường hiện như `console-consumer-<id>`, khác với group ID do ứng dụng đặt.

Committed offset cũng không nằm trong bộ nhớ riêng của tiến trình consumer. Group coordinator ghi lần commit vào topic nội bộ `__consumer_offsets`. Kafka compact topic này để dần giữ bản cập nhật mới nhất theo group, topic và partition; log cleaner làm việc bất đồng bộ nên bản cũ không biến mất ngay khi commit. Coordinator cũng cache offset để trả lời lần đọc sau nhanh hơn. Theo mô tả của Kafka 4.4, coordinator chỉ xác nhận commit sau khi các replica của offsets topic nhận được bản ghi. Checkpoint này giúp group tiếp tục đọc sau khi khởi động lại; nó không commit cùng lúc state store hay side effect trong database. Hãy đọc hoặc đổi checkpoint qua consumer-group CLI/Admin API, không sửa trực tiếp topic nội bộ. Cơ chế poll và commit được giải thích kỹ hơn trong [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/). [Kafka 4.4: Consumer Offset Tracking](https://kafka.apache.org/44/implementation/distribution/)

Sách dùng `listConsumerGroups()`, nhưng từ Kafka 4.1 API này đã deprecated; với Kafka 4.4, dùng `listGroups()`. Kết quả `.valid()` chỉ trả những group đọc được và bỏ qua lỗi, nên hãy kiểm tra cả `.errors()`; danh sách rỗng không chứng minh cluster không có group nếu coordinator không phản hồi hoặc principal thiếu quyền.

`describeConsumerGroups()` cho biết member, host, partition assignment, assignor, trạng thái và coordinator. Nó không trả committed offset; hãy lấy checkpoint riêng bằng `listConsumerGroupOffsets()`, rồi dùng `listOffsets()` để lấy ranh giới earliest/latest hoặc offset tại một timestamp. Bảng `--describe` trong sách ghép tiến độ của từng partition với danh tính consumer:

| Cột | Cách đọc |
|---|---|
| `GROUP`, `TOPIC`, `PARTITION` | Group, topic và partition mà dòng này mô tả. |
| `CURRENT-OFFSET` | Vị trí tiếp theo mà group sẽ đọc trong partition; đây là checkpoint đã commit, không phải offset của record cuối cùng vừa xử lý. |
| `LOG-END-OFFSET` | Vị trí kế tiếp ở cuối log mà broker sẽ cấp cho record mới. |
| `LAG` | Khoảng cách offset giữa log end và current offset. Nó là khoảng cách vị trí, không phải lúc nào cũng bằng số record còn đọc được. |
| `CONSUMER-ID` | ID member do Kafka sinh; nó thường chứa client ID cùng phần nhận diện instance. |
| `HOST`, `CLIENT-ID` | Địa chỉ máy kết nối và tên client do ứng dụng cung cấp. Client ID dùng để nhận diện/quan sát client, không phải group ID. |

Nếu log liên tục, `LOG-END-OFFSET - CURRENT-OFFSET` cho biết số vị trí offset còn ở phía trước. Compaction hoặc xóa record có thể để lại khoảng trống, nên lag vẫn dương dù số record có thể đọc được nhỏ hơn. Snapshot này không tự chỉ ra vì sao consumer chậm; hãy xem state/member/assignment và xu hướng lag cùng thời gian.

Xóa toàn bộ group sẽ xóa checkpoint của nó. Kafka chỉ cho xóa thủ công khi group không còn member hoạt động; group cũng có thể biến mất tự động sau khi offset cuối hết hạn. Nếu chỉ muốn bỏ checkpoint của một topic, có thể xóa offset cho các partition của topic đó mà không xóa cả group, nhưng thao tác này cũng cần group ngừng đăng ký topic liên quan. Đây là ba kết quả khác nhau: xóa member làm thay đổi assignment, xóa offset khiến lần đọc sau phụ thuộc `auto.offset.reset`, còn xóa group bỏ metadata và checkpoint của group.

Offset là checkpoint của group cho partition; reset có thể khiến record được phát lại hoặc bỏ qua một vùng dữ liệu. Việc đổi committed offset chỉ sửa checkpoint đã lưu, không xóa trạng thái mà ứng dụng đã tích lũy và cũng không đổi vị trí đang giữ trong một consumer còn chạy. Kafka 4.4 chỉ chấp nhận `alterConsumerGroupOffsets()` khi group rỗng; dừng ứng dụng consumer trực tiếp rồi xác minh group không còn member. Khi ứng dụng chạy lại hoặc được gán partition, nó mới dùng checkpoint mới. “Earliest” nghĩa là offset sớm nhất còn đọc được, không nhất thiết là offset 0.

Để lưu trạng thái trước khi reset, sách dùng `--reset-offsets` ở chế độ dry-run rồi xuất CSV. Với Kafka 4.4, cú pháp tài liệu chính thức tách rõ `--dry-run`, `--execute` và `--export`; có thể xuất offset hiện tại như sau:

~~~bash
bin/kafka-consumer-groups.sh --bootstrap-server broker:9092 \
  --reset-offsets --group orders-v1 --all-topics \
  --to-current --dry-run --export > offsets.csv
~~~

Giữ nguyên file xuất, tạo bản sao để sửa, rồi chạy dry-run với `--from-file` để xem các offset dự kiến trước khi thực thi. Dừng mọi consumer thuộc group trước lúc nhập; nếu consumer còn chạy, nó có thể commit checkpoint cũ đè lên offset vừa nhập. Chỉ dùng `--execute` sau khi kiểm tra đúng cluster, group, topic, partition và giá trị offset. Sau đó describe group để xác nhận. CSV chỉ lưu checkpoint Kafka; nó không sao lưu trạng thái ngoài như database, state store hay side effect ứng dụng.

Ví dụ, một ứng dụng đang giữ tổng số giày đã bán tới 8 giờ sáng. Nếu đưa input offset về 3 giờ nhưng giữ nguyên tổng cũ, ứng dụng đọc lại dữ liệu từ 3–8 giờ và cộng giao dịch lần thứ hai. Muốn tính lại khoảng đó, phải khôi phục state tương ứng với mốc 3 giờ hoặc tạo lại state store rồi replay từ đầu vào phù hợp. Chỉ đổi offset không đủ để tạo một lần tính lại nhất quán.

Trước khi reset hoặc xóa group, lưu trạng thái hiện tại và xác định rõ kết quả mong muốn: đọc lại dữ liệu, bỏ qua dữ liệu hay chỉ bỏ checkpoint cũ. Đừng reset group chỉ để “xóa lag” trước khi biết consumer đang chậm vì đâu.

Bài này chỉ chỉ ra nơi Admin API tham gia vòng đời group. Cơ chế đọc, commit và rebalance được giải thích riêng trong [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) và [Consumer group, phân công partition và rebalance](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

## 19. Cluster metadata giúp biết mình đang quản trị cluster nào

Admin API có thể đọc cluster ID, broker nodes và thông tin controller. Cluster ID là mã định danh máy đọc được, không phải tên môi trường dễ nhận ra; so nó với ID dự kiến đã lưu cho staging hoặc production cùng bootstrap address. Tên topic giống nhau ở hai cluster không chứng minh đó là cùng một hệ thống. Trước thao tác phá hủy hoặc thay đổi lớn, xác minh cả hai dấu hiệu.

Metadata là ảnh chụp trạng thái quan sát được tại thời điểm đọc. Nó có thể thay đổi sau failover hoặc khi broker tham gia/rời cluster. Nếu một bước triển khai cần controller hoặc leader cụ thể, hãy đọc trạng thái gần thời điểm thao tác và xử lý lỗi nếu trạng thái thay đổi giữa hai bước.

Không viết trực tiếp vào vùng metadata nội bộ để “sửa nhanh” cluster. Dùng API quản trị được hỗ trợ giúp Kafka áp dụng kiểm tra, phối hợp và cập nhật trạng thái theo cơ chế của phiên bản đang chạy.

## 20. Leader election và reassignment giải quyết hai việc khác nhau

Leader election chọn replica nào làm leader cho partition. Reassignment thay đổi danh sách broker giữ replica. Chọn leader có thể đổi nơi nhận read/write trong khi không thay số replica; reassignment có thể phải sao chép dữ liệu và làm tăng tải disk/network.

Preferred leader election cố đưa leadership về replica đứng đầu replica list nếu replica đó còn sống và thuộc ISR. Trong Kafka 4.4, broker bật tự cân bằng leader theo mặc định qua `auto.leader.rebalance.enable`; chu kỳ kiểm tra mặc định là 300 giây và có thể cấu hình bằng `leader.imbalance.check.interval.seconds`. Đây là lần kiểm tra nền định kỳ, không phải cam kết leader sẽ đổi đúng sau năm phút.

Unclean election là lựa chọn khác: Kafka có thể chọn replica ngoài ISR khi không còn replica đồng bộ làm leader. Điều này có thể khôi phục khả năng phục vụ, nhưng record chưa được replica đó nhận có thể mất. Không bật hay chạy unclean election chỉ để partition hết unavailable trước khi xác định dữ liệu nào có nguy cơ bị bỏ.

Lệnh `Admin.electLeaders` chạy bất đồng bộ. Một request cho nhiều partition không phải giao dịch: vài partition có thể đổi leader trong khi vài partition khác thất bại. Ngay cả khi future báo thành công, metadata ở các broker có thể cần thêm vài giây để hội tụ; `describeTopics` tạm thời vẫn có thể trả leader cũ. Hãy đọc kết quả theo từng partition rồi truy vấn lại trạng thái, thay vì gửi lại cả request theo phản xạ. Quy trình vận hành election, reassignment, throttle và phục hồi được trình bày trong [bài vận hành Kafka](/vi/notes/messaging/kafka-operations-upgrades-and-recovery/).

Đây là các thao tác hiếm gặp và có thể gây rủi ro, nhưng thường cần trong sự cố. Hãy hiểu trước điều kiện, luyện quy trình trên môi trường an toàn và biết cách kiểm chứng kết quả; đừng đợi production gặp sự cố mới tìm hiểu lệnh.

## 21. Reassignment là chuyển dữ liệu, không chỉ đổi metadata

Di chuyển replica có thể đọc và truyền lượng dữ liệu lớn giữa broker. Việc đó cạnh tranh băng thông replication, I/O đĩa, page cache và tài nguyên mạng với lưu lượng ứng dụng. Vì vậy, kế hoạch thường gồm xem assignment hiện tại, tạo kế hoạch đích, thực thi, theo dõi tiến độ, xác minh và gỡ throttle khi hoàn tất.

Với `alterPartitionReassignments`, chương trình gửi danh sách replica đích cho từng partition. Thứ tự trong danh sách cũng có ý nghĩa: replica đầu tiên là replica ưu tiên cho leadership. Ví dụ, đổi `[1, 2, 3]` thành `[1, 3, 4]` yêu cầu Kafka đưa replica 4 vào placement; broker này phải sao chép log và theo kịp ghi mới trước khi việc di chuyển hoàn tất. Đây không phải một lần sửa metadata tức thời.

Kết quả được theo dõi theo từng partition. Future thành công cho biết controller đã nhận yêu cầu khởi tạo reassignment; nó không chứng minh việc sao chép đã xong. Dùng `listPartitionReassignments` để xem các lần di chuyển đang chạy, sau đó mô tả lại topic/replica placement để xác nhận đích cuối. Nếu một lệnh áp dụng cho nhiều partition, một số partition có thể được chấp nhận trong khi số khác trả lỗi.

Kafka 4.4 cho phép gửi `Optional.empty()` để hủy reassignment đang chạy của partition đó. Đây là hủy yêu cầu đang diễn ra, không phải một lệnh hoàn tác tổng quát về bất kỳ assignment nào ta muốn. Nếu không có reassignment để hủy, kết quả partition đó có thể báo `NoReassignmentInProgressException`. Lưu lại assignment ban đầu, xác định trạng thái mong muốn và kiểm chứng sau thao tác. Throttle làm quá trình chậm hơn nhưng giúp giới hạn ảnh hưởng lên workload hiện tại; bỏ throttle mà không quan sát có thể kéo dài thời gian phản hồi của producer/consumer. Các bước vận hành chi tiết nằm trong [bài vận hành Kafka](/vi/notes/messaging/kafka-operations-upgrades-and-recovery/).

Các thao tác dump log và replica verification cũng đọc nhiều dữ liệu, nên có thể tạo tải đáng kể. Chạy chúng như công cụ chẩn đoán có phạm vi, không biến thành health check định kỳ cho mọi partition.

Việc thực hành trước giúp đội trực biết trạng thái ban đầu, dấu hiệu thành công và điểm dừng an toàn. Trong lúc incident, một lệnh không quen thuộc có thể khuếch đại tải hoặc làm việc khôi phục khó hơn.

## 22. Cấu hình quota và cấu hình broker có phạm vi khác topic

Kafka có thể đặt quota cho user, client ID hoặc cặp user-client. Client ID là danh tính của ứng dụng/kết nối để áp dụng quota và đọc log; consumer group ID theo dõi tiến độ đọc chung. Hai giá trị có thể tình cờ giống nhau nhưng không thay thế nhau.

| Quota | Nó giới hạn điều gì? |
|---|---|
| `producer_byte_rate` | Số byte mỗi giây mà một client ID được phép gửi tới một broker. |
| `consumer_byte_rate` | Số byte mỗi giây mà một client ID được phép đọc từ một broker. |
| `controller_mutations_rate` | Tốc độ request tạo topic, tạo partition và xóa topic; mức tính tăng theo số partition được tạo hoặc xóa. |
| `request_percentage` | Tỷ lệ thời gian request của user/client được dùng trong quota window, so với tổng năng lực luồng I/O và mạng: `(num.io.threads + num.network.threads) × 100%`. |

Byte quota được tính riêng trên từng broker, không phải một chiếc “xô” chung cho cả cluster. Ví dụ trong sách: với 5 broker và quota producer 10 MB/s, một client có thể đạt tổng gần 50 MB/s nếu leader partition phân bố đều. Nếu leader của toàn bộ partition dồn vào một broker, client chỉ có khoảng 10 MB/s ở đó trước khi bị throttle. Vì vậy, hãy xem quota cùng vị trí leader và client ID; tăng quota mà không xử lý phân bố lệch có thể không cải thiện throughput. Các cấu hình user và client tương thích cũng có thể được đặt cùng một bước thay đổi.

## 23. Công cụ dòng lệnh hữu ích để kiểm tra có kiểm soát

`kafka-topics.sh` tạo, liệt kê, mô tả và xóa topic. `kafka-configs.sh` đọc hoặc đổi cấu hình động. `kafka-acls.sh` quản lý ACL. `kafka-consumer-groups.sh` giúp xem group và checkpoint. Console producer/consumer hữu ích khi cần gửi hoặc nhìn một lượng nhỏ record trong môi trường thử nghiệm; chúng không tái hiện đầy đủ cách ứng dụng production serialize, phân quyền, retry và xử lý dữ liệu.

### Gửi vài record bằng console producer

Console producer đọc từng dòng từ standard input, tạo một record từ mỗi dòng rồi gửi đến topic. Trong ví dụ của sách, tab tách key khỏi value; dòng không có tab có key null. Công cụ mặc định gửi byte theo cách riêng của console, không gọi serializer của ứng dụng. Khi nhập xong, gửi EOF để đóng input; trong terminal phổ biến, tổ hợp phím là Ctrl-D.

Một reader có thể tách key bằng dấu `:` thay vì tab. Ví dụ dưới đây dùng tên option của Kafka 4.4; đây là cách gọi minh họa, không phải lệnh đã chạy:

~~~bash
bin/kafka-console-producer.sh \
  --bootstrap-server broker:9092 \
  --topic orders \
  --command-config client.properties \
  --reader-property parse.key=true \
  --reader-property key.separator=:
~~~

Nhập `order-17:paid` sẽ tạo key `order-17`, value `paid`. Nhập `order-18:` tạo key `order-18` với value rỗng. Với line reader được sách mô tả, reader tách ở dấu phân cách đầu tiên; nếu không có dấu phân cách thì key là null và cả dòng trở thành value. Nếu tắt `parse.key`, mọi dòng chỉ là value. Trong line reader của sách, `ignore.error` mặc định là true: nếu `parse.key` bật nhưng thiếu dấu phân cách, reader không dừng bằng exception và record có key null, value là cả dòng. Đặt `ignore.error=false` thì trường hợp thiếu separator mới ném lỗi. `parse.key` và dấu tab cũng là mặc định trong line reader của sách, nhưng ví dụ nêu rõ cả hai để người đọc thấy cách tách.

Các tùy chọn batching trong ví dụ của sách có phạm vi khác nhau:

| Tùy chọn của console producer trong sách | Tác dụng cần nhớ |
|---|---|
| `--batch-size` | Số record tối đa được gom trong một batch khi gửi bất đồng bộ; đây là số record, không phải dung lượng byte của cấu hình producer `batch.size`. |
| `--timeout` | Thời gian tối đa chờ batch được lấp trước khi gửi, để topic ít dữ liệu không phải chờ quá lâu. |
| `--compression-codec` | Chọn codec nén record. Sách liệt kê `none`, `gzip`, `snappy`, `zstd` và `lz4`, đồng thời ghi mặc định `gzip` cho phiên bản đó; hãy kiểm tra codec và mặc định của tool đang cài. |
| `--sync` | Chờ xác nhận cho từng record rồi mới gửi record kế tiếp; dễ quan sát lỗi nhưng bỏ mất phần lớn lợi ích của gửi bất đồng bộ. |

Cấu hình producer thông thường như `linger.ms` và `batch.size` vẫn là cấu hình của client: `linger.ms` giới hạn thời gian chờ để gom batch, còn `batch.size` đo sức chứa theo byte. Đừng suy ra hai cấu hình này có cùng đơn vị hoặc hành vi với `--batch-size` của một phiên bản console tool.

### Chọn record và cách hiển thị bằng console consumer

Console consumer đọc từ một topic rồi ghi ra standard output. Trong mặc định mà sách mô tả, nó in value của record, không hiện key hay metadata; vì vậy, một dòng nhìn thấy được chưa cho biết record đến từ partition nào hoặc key là gì. Ví dụ dưới đây yêu cầu hiển thị thêm key, partition và offset:

~~~bash
bin/kafka-console-consumer.sh \
  --bootstrap-server broker:9092 \
  --topic orders \
  --from-beginning \
  --max-messages 10 \
  --command-config client.properties \
  --formatter-property print.key=true \
  --formatter-property print.partition=true \
  --formatter-property print.offset=true
~~~

Chọn đúng một cách lọc: `--topic` cho một topic, hoặc `--include 'orders-.*'` cho tập topic khớp biểu thức chính quy trên Kafka 4.4. Sách dùng `--whitelist`; Kafka 4.4 đã bỏ option đó và thay bằng `--include`. `--from-beginning` yêu cầu bắt đầu từ vị trí sớm nhất còn đọc được khi partition chưa có checkpoint đã commit. Nếu group đã có checkpoint, consumer tiếp tục từ checkpoint đó; retention và compaction cũng có thể khiến lịch sử trước đó không còn đầy đủ. `--partition` và `--offset` thu hẹp việc đọc vào một partition/vị trí; trong sách, offset có thể là số nguyên, `earliest` hoặc `latest`. `--max-messages` làm công cụ dừng sau số record đặt trước. `--skip-message-on-error` bỏ qua lỗi để tiếp tục, hữu ích khi debug nhưng có thể làm output thiếu record nên không nên dùng để che lỗi dữ liệu. Consumer không có giới hạn record tiếp tục chạy cho đến khi bạn dừng nó.

Các thuộc tính formatter trong Table 12-4 tách phần nhìn thấy khỏi dữ liệu Kafka:

| Thuộc tính | Kết quả |
|---|---|
| `print.timestamp`, `print.key`, `print.offset`, `print.partition` | Bổ sung timestamp nếu có, key, offset và partition vào dòng hiển thị. |
| `key.separator`, `line.separator` | Đổi dấu phân cách giữa key/value hoặc giữa hai record trong output. |
| `key.deserializer`, `value.deserializer` | Chọn lớp giải mã key/value trước khi formatter in chúng. |

Deserializer biến byte thành giá trị có ý nghĩa theo một định dạng. Trong cách sách mô tả, lớp deserializer triển khai `org.apache.kafka.common.serialization.Deserializer`, nằm trên classpath của tool; formatter gọi `toString()` trên giá trị đã giải mã. Việc in được một chuỗi không kiểm tra schema hay chứng minh ứng dụng sẽ xử lý payload như thế nào. Các formatter khác phục vụ việc quan sát khác nhau: formatter logging ghi timestamp/key/value qua logger, formatter checksum chỉ in checksum, còn NoOp vẫn đọc record nhưng không in nội dung. Dùng đúng deserializer của payload; nếu không, output có thể khó đọc hoặc gây hiểu nhầm.

### Không xem topic nội bộ như topic ứng dụng

Cuối trang 513, sách bắt đầu chỉ cách quan sát committed offset trong `__consumer_offsets`. Topic này lưu checkpoint của group và được Kafka compact; nó không phải nơi để ứng dụng tự đọc/ghi như một event topic. Khi cần biết group đang ở đâu, ưu tiên `kafka-consumer-groups.sh` hoặc Admin API. Việc đọc record thô trong internal topic đòi hỏi formatter khớp đúng phiên bản; tên formatter trong sách đã đổi trong Kafka 4.4. Nếu cần chẩn đoán mức đó, dùng class của bản đang chạy và chỉ đọc: Kafka 4.4 cung cấp `org.apache.kafka.tools.consumer.OffsetsMessageFormatter`. Không dùng formatter để biến cấu trúc nội bộ thành hợp đồng dữ liệu ổn định, và tuyệt đối không tự ghi hoặc sửa record trong topic này.

Một nhầm lẫn khác nằm ở tên option. `--property` của các console tool truyền thuộc tính cho reader hoặc formatter, không phải cho Kafka client. Với Kafka 4.4, dùng `--reader-property` cho producer reader, `--formatter-property` cho consumer formatter, `--command-property` cho cấu hình client trực tiếp, và `--command-config` cho file client config. Các tên `--producer-property`, `--consumer-property`, `--producer.config`, `--consumer.config` trong ví dụ cũ đã được thay hoặc deprecated. Custom reader cũng đổi API: `kafka.common.MessageReader` bị loại bỏ; interface hiện hành là `org.apache.kafka.tools.api.RecordReader`. Luôn kiểm tra help của binary đang cài và khớp phiên bản công cụ với cluster. [Kafka 4.4 Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/)

Console tools phù hợp cho phép thử nhỏ có người quan sát, không phải nền tảng cho một pipeline ứng dụng. Pipe hoặc script quanh CLI có thể mất record, lỗi encoding, hoặc không tái hiện serializer, retry, timeout và bảo mật của client thật. Dùng Kafka client library hoặc protocol client được duy trì khi viết ứng dụng; kiểm chứng ACL, metadata và replication trong cluster phù hợp thay vì suy ra chúng từ một lần CLI trả kết quả. CLI vẫn dùng identity và quyền của kết nối đã cấu hình, nên hãy giới hạn quyền chạy lệnh và bảo vệ file cấu hình xác thực.

## 24. Một số lệnh sách mô tả là thao tác nội bộ, không phải quy trình sửa chữa

Chương vận hành của sách có các ví dụ thao tác thủ công lên metadata ZooKeeper để xử lý controller hoặc topic deletion bị mắc. Những bước đó phụ thuộc mô hình và thời điểm của Kafka được sách mô tả; áp dụng lên cluster KRaft hiện nay có thể làm metadata mất nhất quán hoặc gây hỏng dữ liệu.

Trong Kafka hiện hành, dùng Admin API, CLI và tài liệu vận hành đúng phiên bản. Nếu topic deletion bị kẹt, controller có vấn đề hoặc cần thay đổi metadata, thu thập log và trạng thái cluster rồi theo runbook được hỗ trợ; không tự xóa file hay sửa metadata nội bộ theo ví dụ lịch sử.

Điều cần học từ mục này là phân biệt “có thể thao tác bằng quyền hệ điều hành” với “được Kafka hỗ trợ như một thao tác quản trị an toàn”. Quyền truy cập disk không thay thế hiểu biết về invariant của cluster.

## 25. Một quy trình Admin có thể kiểm tra và chạy lại

Giả sử một service provisioning cần tạo topic `invoice-events` nếu chưa có, đặt retention bảy ngày và xác nhận 6 partition. Quy trình có thể chia thành ba lệnh:

1. Đọc cluster ID và xác nhận endpoint thuộc môi trường dự kiến.
2. Mô tả topic theo tên. Nếu topic chưa tồn tại, tạo nó với partition count, replication factor và cấu hình cần thiết đã chọn; đừng để broker tự điền giá trị mặc định nếu mục tiêu yêu cầu một giá trị cụ thể.
3. Chờ Future theo timeout và kiểm tra lỗi của đúng topic. Sau đó mô tả lại metadata và đọc cấu hình riêng trước khi báo thành công.

Đoạn “kiểm tra rồi tạo” có một khoảng đua: hai service có thể cùng thấy topic chưa tồn tại rồi cùng gọi `createTopics()`. Một lệnh tạo thành công, lệnh còn lại có thể nhận `TopicExistsException`. Đây không nhất thiết là lỗi provisioning; đọc lại trạng thái và so với cấu hình mong muốn. Chỉ coi bước tạo đạt mục tiêu sau khi đã xác minh partition, replica và các config cần thiết. Nếu Future timeout, outcome còn chưa rõ; đừng tự suy ra topic chưa được tạo.

Đổi retention có thể dùng `incrementalAlterConfigs` với resource kiểu Topic và phép SET. Đây là code fragment Java minh họa, không phải chương trình đã chạy:

~~~java
ConfigResource resource = new ConfigResource(
    ConfigResource.Type.TOPIC, "invoice-events");
ConfigEntry retention = new ConfigEntry("retention.ms", "604800000");
AlterConfigOp op = new AlterConfigOp(retention, AlterConfigOp.OpType.SET);
AlterConfigsResult changed = admin.incrementalAlterConfigs(
    Map.of(resource, List.of(op)));
changed.values().get(resource).get(10, TimeUnit.SECONDS);
~~~

Future ở đây xác nhận việc đổi cấu hình của resource đó theo phạm vi API. Tạo topic và đổi config là hai thay đổi tách biệt; nếu bước tạo thành công nhưng bước config thất bại, provisioning phải báo trạng thái từng phần và có thể chạy lại bước config một cách có kiểm tra.

Nếu thao tác bị timeout, đừng kết luận “Kafka chưa tạo topic”. Hãy describe trước; nếu topic tồn tại và đúng cấu hình, tiếp tục. Nếu tồn tại nhưng sai partition count hoặc retention, dừng để áp dụng quy trình thay đổi có chủ đích thay vì âm thầm chấp nhận. Khi xử lý exception do `Future.get()` ném ra, xem nguyên nhân bên trong: chỉ lỗi topic không tồn tại mới mở đường cho nhánh tạo; timeout, mất kết nối hay thiếu quyền cần cách xử lý khác.

## 26. Thay điều kiện để kiểm tra quy trình

Giả sử cùng job chạy lần thứ hai sau khi lần trước bị timeout. Topic đã tồn tại với sáu partition, đúng RF và retention nhưng Future cũ không trả về cho ứng dụng. Job nên xác minh trạng thái rồi coi bước tạo đã đạt mục tiêu; không tạo topic mới cùng tên hay xóa topic để chạy lại từ đầu.

Nếu topic tồn tại nhưng có hai partition thay vì sáu, không thể giảm hoặc tăng tùy ý mà bỏ qua tác động định tuyến. Job phải báo sai lệch cấu hình và yêu cầu quyết định: tăng partition có chấp nhận đổi routing theo key không, hay chuyển sang topic mới? Đây là khác biệt giữa automation “gửi lại lệnh” và automation “đối soát trạng thái mong muốn”.

## 27. Tự kiểm tra: tăng partition có giữ thứ tự cho một key không?

Topic `payments` có bốn partition. Hai record liên tiếp của cùng key đang đi vào partition 1. Ta tăng topic lên tám partition, và partitioner mặc định đưa record mới của key đó vào partition 5. Record cũ vẫn chưa được consumer xử lý xong ở partition 1. Điều gì có thể xảy ra?

**Lời giải:** Kafka giữ thứ tự trong partition 1 và riêng trong partition 5, nhưng không đặt thứ tự chung giữa hai partition. Consumer có thể xử lý record mới ở partition 5 trước khi record cũ ở partition 1 hoàn tất. Cùng key chỉ giữ cùng tuyến khi phép ánh xạ tiếp tục chọn cùng partition; thay đổi số partition có thể phá điều kiện đó. Nếu nghiệp vụ cần thứ tự liên tục theo key qua thời điểm mở rộng, phải có chiến lược chuyển đổi hoặc đồng bộ bổ sung.

## 28. Tóm tắt: xác minh trạng thái, không chỉ phản hồi

Admin API giúp chương trình hóa thao tác quản trị, nhưng một phương thức trả về Future không phải một giao dịch bao trùm mọi tài nguyên và broker. Đọc kết quả theo từng topic/resource; khi timeout hoặc metadata chưa hội tụ, đọc lại trạng thái trước khi thử lại. Với election và reassignment, kết quả nhận yêu cầu cũng chưa đồng nghĩa metadata đã đồng bộ hoặc replica đã sao chép xong.

Topic config có thể là override trên mặc định broker. Tăng partition là tăng tổng count, không thể giảm count và có thể đổi routing của key; record cũ không tự chuyển sang partition mới. ACL cần authorizer và quyền cấp đúng principal/resource/operation. Xóa topic, xóa record và reassignment đều cần kế hoạch vì chúng ảnh hưởng dữ liệu hoặc tải cluster.

W176 tập trung Admin API và vòng đời topic. Chi tiết consumer group nằm ở hai bài consumer; trình tự vận hành, capacity, throttle và phục hồi của reassignment/election thuộc [bài vận hành Kafka](/vi/notes/messaging/kafka-operations-upgrades-and-recovery/); ranh giới giữa mock và kiểm thử cluster thật nằm trong [bài kiểm thử hệ thống hướng sự kiện](/vi/notes/messaging/event-testing-failure-injection-and-contracts/).

Nguồn sách đã đọc trong phần đang kiểm toán: *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 5, PDF pp.189–220; p221 chỉ được xem để xác định ranh giới sang chương tiếp theo. Chương 12, PDF pp.482–532. Các bảng cấu hình ở PDF pp.494, 499–501, 502 và 513 đã được kiểm tra trực quan. API và hành vi hiện hành được đối chiếu riêng với tài liệu Kafka 4.4: [Admin Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html), [ConfigEntry Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ConfigEntry.html), [ListGroupsResult](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ListGroupsResult.html), [ConsumerGroupDescription](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ConsumerGroupDescription.html), [OffsetSpec](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/OffsetSpec.html), [DeletedRecords](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/DeletedRecords.html), [Basic Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/), [TopicConfig Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/config/TopicConfig.html), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [Security Model](https://kafka.apache.org/44/security/security-model/), [Admin Configs](https://kafka.apache.org/44/configuration/admin-configs/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/) và [hướng dẫn nâng cấp Kafka 4.4](https://kafka.apache.org/44/getting-started/upgrade/) để kiểm tra thời điểm ZooKeeper mode bị loại bỏ. Ví dụ là tình huống suy luận; không có cluster hay lệnh quản trị nào được chạy.

Với lệnh CLI, xem output như một lát cắt chẩn đoán: xác nhận tên, partition count, replica assignment, ISR và cấu hình override; sau đó đối chiếu metric cùng sự kiện bảo trì. Không bỏ qua topic nội bộ khi rà sức khỏe toàn cluster, và không sửa partition nội bộ bằng công cụ topic thông thường.

