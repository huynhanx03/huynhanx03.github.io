---
title: "Record, topic, partition và offset trong Kafka"
category: "Messaging"
tags: ["kafka", "messaging", "partition", "offset", "event-streaming"]
description: "Lần theo một record từ producer tới partition, broker và consumer để hiểu key định tuyến ra sao, offset có phạm vi nào và log lưu dữ liệu đến khi nào."
updated: 2026-11-26
translationKey: "messaging/kafka-records-topics-partitions-and-offsets"
draft: false
---

Kafka thường được vẽ như một đường ống: producer phát event, topic nhận event, consumer đọc event. Hình đó hữu ích để bắt đầu, nhưng dễ giấu ba câu hỏi quan trọng: **record nằm ở đâu**, **thứ tự nào được bảo đảm**, và **consumer đang ở vị trí nào trong log**.

Ta sẽ theo bốn lệnh giao hàng đơn vào topic có hai partition. Mỗi record có key, được producer định tuyến tới một partition, nhận một offset cục bộ, rồi được hai consumer group đọc với tiến độ riêng. Ví dụ dùng số giả định để học cách đọc địa chỉ dữ liệu; nó không phải output của một Kafka cluster.

Bài [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) đã so sánh các mô hình phân phối message. Bài này đi sâu vào cấu trúc record/topic/partition/offset của Kafka; phần retry và checkpoint ở [giao nhận, thứ tự và hoàn tất xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/), còn schema thuộc [mã hóa event và tiến hóa schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/).

## 1. Kafka nằm giữa nơi tạo dữ liệu và nơi cần dữ liệu

Một web service có thể phát `OrderPaid`; Billing đối soát tiền, Search cập nhật trạng thái, Analytics tổng hợp báo cáo. Nếu producer gọi trực tiếp từng consumer, nó phải biết địa chỉ, thời gian hoạt động và giao thức của từng bên. Khi một bên ngừng chạy, producer có thể phải tự giữ hàng đợi và retry.

Với pub/sub, producer công bố dữ liệu vào một ranh giới chung; consumer đăng ký đọc loại dữ liệu mình cần. Kafka bổ sung log có partition và retention, để producer không cần kết nối trực tiếp với mọi bên đọc. Nó không xóa trách nhiệm xử lý lỗi, contract hoặc độ trễ; nó thay đổi nơi các thành phần gặp nhau.

## 2. Vì sao các kết nối trực tiếp nhanh chóng thành một mạng rối

Một kết nối từ ứng dụng tới dashboard là đủ khi chỉ có một nguồn và một nơi nhận. Thêm báo cáo dài hạn, cảnh báo, lưu trữ và nhiều ứng dụng phát metric sẽ tạo ra nhiều đường nối. Mỗi ứng dụng phải biết cách gửi tới nhiều đích; thay một đích có thể buộc cập nhật các nguồn dữ liệu.

Broker giúp gom luồng và tách bên gửi khỏi số lượng subscriber. Điểm này là lý do kiến trúc, không phải bằng chứng mọi ứng dụng nên dùng Kafka. Với một tác vụ đơn giản, gọi trực tiếp hoặc queue nhỏ có thể ít vận hành hơn. So sánh loại hệ thống trong [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/).

## 3. Một topic có nhiều nhóm đọc độc lập

Kafka topic không giống queue mà mỗi message được xóa ngay khi một worker nhận. Nhiều consumer group có thể đọc cùng topic, mỗi group giữ tiến độ riêng. Billing có thể xử lý thanh toán; Analytics đọc lại cùng record để tính báo cáo; một consumer mới có thể bắt đầu từ đầu nếu dữ liệu còn trong retention.

Trong cùng một consumer group, các member chia partition để chia việc. Tạo group mới tạo một subscriber độc lập. Phân biệt “thêm worker” với “thêm nhóm đọc” rất quan trọng: thao tác đầu chia tải, thao tác sau tạo một lượt xử lý riêng. Bài [durable log và subscriber state](/vi/notes/messaging/queues-pubsub-and-durable-logs/) phân tích thêm khác biệt này.

## 4. Kafka lưu record, không hiểu ý nghĩa bên trong value

Ở tầng broker, Kafka chủ yếu giữ byte sequence. Một record có thể chứa JSON, Avro, Protobuf, văn bản hoặc một định dạng riêng; broker không tự hiểu rằng bytes đó là đơn hàng, trạng thái thanh toán hay ngày tháng.

Tính opaque này giúp producer và consumer không phải cùng ngôn ngữ lập trình. Đổi lại, các bên phải thống nhất encoding và data contract. Đừng suy ra broker đã kiểm tra nghiệp vụ chỉ vì nó chấp nhận record. Bài [mã hóa event và tiến hóa schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/) giải thích cách bytes và schema cùng tồn tại qua nhiều phiên bản.

## 5. Nhìn một record qua các trường và metadata

Ở client API, record thường được quan sát qua các phần sau:

| Phần | Vai trò |
|---|---|
| Topic | Tên luồng dữ liệu mà producer gửi tới |
| Key | Byte sequence tùy chọn; thường dùng để nhóm hoặc chọn partition |
| Value | Payload của record; nội dung do ứng dụng định nghĩa |
| Headers | Metadata tùy chọn dạng key/value |
| Timestamp | Thời gian gắn với record theo timestamp type đang dùng |
| Partition | Partition nhận record; producer có thể chỉ định hoặc partitioner chọn |
| Offset | Vị trí record trong partition sau khi được ghi vào log |

Producer đầu vào thường cung cấp topic/key/value, có thể timestamp/header hoặc partition. Partition và offset được xác nhận trong metadata trả về sau khi ghi. Java API hiện hành thể hiện các trường client thấy trong [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) và [ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html); API ngôn ngữ khác có thể đặt kiểu tên khác.

## 6. Key không phải là value và không tự mang nghĩa nghiệp vụ

Key là phần tùy chọn để định danh hoặc định tuyến; value chứa nội dung mà consumer xử lý. Cả hai đều được serialize thành bytes. Với đơn hàng, key có thể là `orderId=O-81`, còn value là `OrderPaid` gồm số tiền và thời điểm. Kafka không biết `O-81` là ID đơn hàng nếu ứng dụng không định nghĩa như vậy.

Key cũng không nhất thiết bằng `eventId`. `eventId` phân biệt một lần fact xảy ra; partition key chọn nơi record đi tới. Dùng cùng entity ID làm key có thể gom các thay đổi của entity vào cùng partition, trong khi event ID riêng giúp nhận diện occurrence. Chọn key theo invariant về thứ tự và locality mà consumer cần.

## 7. Header và timestamp không thay thế payload contract

Header phù hợp với một số metadata đi kèm như trace context, content type hoặc phiên bản xử lý. Đừng đưa quy tắc nghiệp vụ quan trọng vào header nếu consumer cần nó để hiểu fact mà không được contract hóa. Header cũng có thể bị middleware làm rơi nếu relay chỉ copy một số trường.

Timestamp có thể đến từ producer hoặc do broker gán theo cấu hình topic. Trong Java producer API, `CreateTime` dùng timestamp từ record; `LogAppendTime` thay nó bằng thời điểm broker append. Do đó một timestamp không mặc định là “business event đã xảy ra lúc nào”. Nó cũng không tạo thứ tự toàn cục giữa partition. Xem các trường và quy tắc hiện hành trong [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html).

## 8. Batch gom record để giảm chi phí truyền từng message

Producer thường gom nhiều record cùng topic-partition vào batch rồi gửi qua một request. Một round trip cho từng record tạo overhead lớn; batch cho phép amortize chi phí mạng và hệ thống. Batch cũng có thể nén cùng nhau để giảm bytes truyền và lưu.

Batch lớn có thể tăng thông lượng nhưng phải chờ gom thêm dữ liệu, làm tăng latency cho record đầu tiên trong batch. Batch nhỏ giảm thời gian chờ nhưng tăng số request và overhead. Nén giảm bytes truyền và lưu, nhưng tốn CPU để nén/giải nén; lợi ích thực tế phụ thuộc loại nén và nút thắt của workload. Vì vậy batch là trade-off giữa thời gian chờ, lưu lượng, CPU và hiệu quả nén; chi tiết cấu hình producer thuộc bài Kafka producer chuyên sâu.

## 9. Topic là tên của một luồng, không phải một file đơn

Topic như `orders` đặt tên cho một loại record hoặc feed. So sánh nó với bảng database hay folder chỉ giúp hình dung cách phân loại. Topic không nhất thiết chứa một entity row duy nhất và cũng không tự có một thứ tự chung; nó gồm một hay nhiều partition.

Producer gửi record tới topic; consumer subscribe topic rồi đọc một hoặc nhiều partition của nó. Một topic có thể mang lịch sử đủ dài để nhiều ứng dụng dựng view riêng, tùy retention. Tách topic theo ý nghĩa và owner giúp người đọc biết luồng nói gì; tạo hàng trăm topic theo mỗi truy vấn có thể làm tăng vận hành mà không cải thiện contract.

## 10. Partition là log append-only và là đơn vị thứ tự cục bộ

Mỗi partition là một log có thứ tự: record được append vào cuối và consumer đọc theo vị trí. Topic có nhiều partition để log được phân phối qua nhiều broker và cho phép nhiều consumer trong group xử lý song song.

Partition đồng thời là ranh giới của bảo đảm thứ tự và một phần của mô hình capacity. Nếu topic có P partition, một consumer group thường có tối đa P assignment song song hữu ích cho topic đó; thêm worker vượt quá P không tạo thêm partition để xử lý. Chi tiết group/rebalance nằm ở các bài consumer Kafka chuyên sâu.

## 11. Thứ tự trong một partition không tạo thứ tự cho cả topic

Nếu hai record cùng được append vào partition 0, offset của chúng cho biết thứ tự trong log đó. Nhưng partition 0 và partition 1 là hai log riêng. Một consumer có thể đọc offset 50 ở partition 1 trước offset 80 ở partition 0 mà không vi phạm thứ tự của Kafka.

Nếu nghiệp vụ cần thứ tự, hãy nói rõ phạm vi: toàn topic, theo đơn hàng, theo tài khoản, hay theo aggregate nào. Kafka bảo đảm thứ tự đọc của một topic-partition; producer partitioner và việc ứng dụng xử lý đồng thời phía sau còn ảnh hưởng thứ tự tác dụng cuối. Tạo một global order qua một partition có thể giảm khả năng song song đáng kể.

## 12. Producer chọn partition trước khi broker gán offset

Producer có thể chỉ định partition cụ thể hoặc giao việc chọn cho partitioner. Một cách hình dung đơn giản là tính `hash(key) % số_partition`; khi số partition đổi, kết quả ánh xạ cũng có thể đổi. Với key, producer mặc định có thể băm key để những record cùng key đi tới cùng partition, giúp giữ locality và thứ tự theo key khi partition mapping không đổi. Thuật toán cụ thể phụ thuộc client, phiên bản và partitioner. Một custom partitioner có thể định tuyến theo business rule hoặc bỏ qua key.

Kafka client cho phép partitioner nhận topic, key/value và metadata cluster để chọn partition; đây là hợp đồng của [Partitioner API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/Partitioner.html). Nếu producer chỉ định partition bằng tay, lựa chọn đó có thể ghi đè cách routing dựa trên key. Cần ghi rõ ai chịu trách nhiệm chọn partition và khi nào quy tắc thay đổi.

## 13. Chọn key là chọn nhóm record cần cùng locality

Giả sử mọi thay đổi của cùng đơn cần đúng thứ tự, key phù hợp có thể là `orderId`. Nếu hệ thống cần cùng tài khoản được cập nhật tuần tự, key có thể là `accountId`. Hai lựa chọn trả lời hai invariant khác nhau. Key theo customer có thể gom đơn của một khách hàng nhưng cũng tạo partition nóng nếu một customer phát nhiều event hơn phần còn lại.

Không có key “đúng” nếu chưa biết consumer nào cần nhóm dữ liệu theo gì. Key không đảm bảo transaction xuyên nhiều entity; một record có thể chỉ có một key nên không tự đảm bảo đồng vị trí cho hai aggregate khác nhau. Bài [delivery và ordering](/vi/notes/messaging/message-delivery-ordering-and-processing/) giải thích chi phí của thứ tự và cách ứng dụng có thể phá thứ tự sau khi nhận record.

## 14. Record không có key vẫn cần một quy tắc phân phối

Nếu producer không cung cấp key và không chỉ định partition, partitioner vẫn phải chọn partition. Chiến lược có thể phụ thuộc client, phiên bản, cấu hình và batching; một số chiến lược ưu tiên phân phối, một số giữ các record liên tiếp cùng partition để tạo batch hiệu quả.

Vì vậy đừng suy luận “không key nghĩa là round-robin” cho mọi Kafka client. Kiểm tra partitioner đang chạy, đặc biệt khi đổi thư viện hoặc phiên bản. Record không key có thể dùng được nếu không cần thứ tự theo entity; nhưng khi cần gom và tuần tự hóa một nhóm fact, thiếu key có thể làm invariant không thể giữ ở tầng partition.

## 15. Tăng partition có thể đổi nơi key được ghi

Với partitioner dựa trên hash/modulo, key được map theo tập partition hiện có. Khi số partition thay đổi, một key có thể được map tới partition khác. Dữ liệu cũ vẫn nằm ở partition trước; dữ liệu mới của cùng key có thể nằm ở partition mới. Mỗi partition vẫn có thứ tự cục bộ, nhưng không tồn tại một chuỗi chung nối hai partition đó.

Thay đổi này cũng ảnh hưởng consumer group, phân bố dung lượng, số file/segment và khả năng xử lý song song. Trước khi tăng partition, xác định thứ tự/key-history có ý nghĩa không, cách consumer dựng state từ hai vị trí, và liệu key nóng có thực sự được giải quyết hay chỉ chuyển bottleneck. Chỉ tăng số partition không tự chia nhỏ một key nóng.

## 16. Broker nhận record và phục vụ một phần log

Một Kafka broker là một server trong cluster. Producer dùng metadata cluster để tìm broker sở hữu partition, gửi record tới đúng leader; broker append record và phản hồi metadata ghi. Consumer fetch record từ các partition nó được phép đọc theo cơ chế cluster/client.

Một topic-partition được một broker làm leader tại một thời điểm và có thể có replica trên broker khác. Nhiều partition của một topic có thể phân bố trên nhiều broker. Điều này giúp hệ thống scale và phục hồi nhưng không biến topic thành một log trên một máy duy nhất. Chi tiết lưu trữ trên đĩa thuộc bài Kafka brokers/logs; replication, ISR và acknowledgement thuộc bài chuyên sâu riêng.

## 17. Replica trong cluster khác với nhiều partition

Partition tạo các log độc lập cho scale và thứ tự cục bộ. Replica là các bản sao của cùng một partition để bảo vệ khi broker lỗi. Thêm partition không tương đương thêm replica; tăng replica không tạo thêm thứ tự độc lập cho consumer.

Producer gửi tới leader của partition; follower cập nhật theo replication protocol. Lúc nào một record được xem là an toàn phụ thuộc `acks`, ISR, leader election và trạng thái cluster. Chỉ nhìn thấy “partition có ba replicas” chưa nói được lần ghi cụ thể đã được bao nhiêu bản xác nhận. Chương Kafka hiện tại về replication sẽ đào sâu ranh giới đó.

## 18. Offset là vị trí record trong đúng một partition

Sau khi record được ghi vào log, Kafka gắn offset để xác định vị trí của nó trong partition. Offset không phải `eventId`, số thứ tự do business tạo, thời gian, hay field trong payload. Client dùng offset để đọc lại hoặc theo dõi vị trí; record API hiện hành định nghĩa nó là vị trí của record trong partition ([ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html)).

Địa chỉ để chỉ một record thường là `(topic, partition, offset)`. Chỉ nói “offset 100” là thiếu thông tin: có thể là một record khác ở topic/partition khác. Nếu topic bị xóa rồi tạo lại cùng tên, tên topic một mình cũng không đại diện cho một ID vĩnh viễn trong mọi hệ thống tích hợp.

## 19. Offset tăng trong log nhưng không phải bộ đếm số record nhìn thấy

Offset giúp xác định vị trí theo log, nhưng không nên mặc định rằng hai record ứng dụng liên tiếp luôn có offset sát nhau, hoặc offset hiện tại cho biết có đúng bao nhiêu event đã được consumer trả về. Transaction markers có offset nhưng không được trả như record ứng dụng; consumer `read_committed` cũng bỏ qua record của transaction bị abort, nên có thể thấy khoảng trống.

Offset vẫn có ích để định vị và tiếp tục đọc; khoảng trống không có nghĩa dữ liệu ứng dụng chắc chắn bị mất. Khi tính lag hoặc kiểm tra record, phải biết đang so position với log end/high watermark/LSO nào và consumer có isolation level gì. Chi tiết transactional isolation nằm trong bài reliability, không nên suy ra từ phép trừ hai số offset đơn giản.

## 20. Tiến độ consumer được lưu riêng cho từng partition

Một consumer group theo dõi vị trí cho từng partition mà group đọc. Billing có thể đã tới offset 81 ở partition 0 nhưng mới tới offset 40 ở partition 1; không có một số duy nhất mô tả đầy đủ tiến độ group. Một group khác đọc cùng topic giữ vị trí riêng nên có thể đang ở đầu hoặc đã đọc xa hơn.

Cần phân biệt offset của record đã trả về với **next offset** mà consumer sẽ bắt đầu đọc tiếp. Khi commit offset kế tiếp, consumer đánh dấu vị trí tiếp tục, không phải xác nhận một transaction nghiệp vụ trên database đã thành công. Cách phối hợp checkpoint với side effect nằm trong [xử lý và checkpoint message](/vi/notes/messaging/message-delivery-ordering-and-processing/).

## 21. Offset của một group không khóa hay xóa record khỏi log

Consumer group commit vị trí của mình để restart có điểm tiếp tục. Việc commit không làm record biến mất và không ngăn một group khác đọc lại. Kafka vẫn giữ log theo retention hoặc compaction policy của topic; subscriber state và log lifecycle là hai cơ chế khác nhau.

Điều này giúp consumer mới tự bắt đầu một lượt đọc, nhưng chỉ khi record cần thiết còn tồn tại. Nếu consumer dừng lâu hơn thời gian lưu, committed offset có thể nằm trước phần log còn sẵn. Consumer phải chọn cách xử lý tình huống đó; tự động nhảy sang vị trí mới có thể làm mất phần dữ liệu đã hết retention.

## 22. Retention quyết định dữ liệu còn sẵn cho replay đến khi nào

Topic có thể giữ record theo tuổi tối đa, dung lượng tối đa trên từng partition, hoặc policy khác. Khi delete retention chạm giới hạn, segment cũ được loại khỏi log; consumer đã đọc hay chưa không quyết định record có được giữ lại mãi. Tài liệu Kafka hiện hành mô tả `retention.ms` và `retention.bytes` ở [topic configs](https://kafka.apache.org/44/configuration/topic-configs/); ví dụ số ngày trong sách là minh họa của ấn bản, không phải default bất biến.

Retention tạo một giới hạn thực tế cho consumer offline, replay, backfill và điều tra. Chọn thời hạn dựa trên thời gian outage cần chịu, tốc độ ghi, dung lượng, tốc độ phục hồi và nguồn khôi phục. Retention dài cũng tăng storage và phạm vi dữ liệu phải kiểm soát.

## 23. Compaction giữ state mới nhất, không giữ mọi event như lịch sử đầy đủ

Topic compacted thường giữ giá trị gần nhất cho mỗi key để consumer dựng state hiện tại mà không cần mọi bản cập nhật cũ. Tombstone có thể biểu thị key bị xóa; sau khi quá trình compact và retention liên quan xử lý, bản ghi cũ cho key đó có thể không còn.

Đây là cách lưu changelog/state gọn hơn, không phải bằng chứng mọi lần event còn nguyên. Nếu cần audit, phân tích chuỗi hành động hay replay từng lần thay đổi, compacted topic có thể không đủ. Bài durable log đã so sánh immutable history với table và compaction; phần storage/cleaner chuyên sâu sẽ nằm ở bài Kafka log storage.

## 24. Timestamp cho biết thời gian được ghi nhận, không sắp xếp partition

Hai record có thể mang timestamp do producer đặt nhưng tới broker khác lúc khác. Đồng hồ máy có thể lệch; event có thể đến trễ; topic có thể dùng thời gian broker append. Trong một partition, Kafka đọc theo vị trí append/offset, không tự sắp xếp lại record theo timestamp.

Nếu Analytics cần event-time window, lateness policy và watermark, đó là semantics của stream processing chứ không phải chức năng mặc định của offset. Đọc timestamp như global sequence sẽ làm sai kết quả khi producer song song hoặc record đi vào partition khác nhau.

## 25. Cluster replication và sao chép giữa nhiều cluster là hai phạm vi

Replica giữ bản sao partition bên trong một cluster. Khi cần tách vùng dữ liệu, cô lập bảo mật hoặc disaster recovery giữa datacenter, tổ chức có thể sao chép record sang cluster khác bằng cơ chế/tool tương ứng. Mỗi cluster có topic-partition và offset của riêng mình; offset bên nguồn không nhất thiết là offset bên đích.

Chapter 1 của sách mô tả MirrorMaker như consumer nối với producer để chuyển record. Đây là giải thích lịch sử/khái niệm của ấn bản, không phải chọn lựa công cụ hiện hành cho mọi deployment. Hãy xác định mục tiêu là phục hồi, active-active, migration hay analytics trước khi quyết định cách replicate; các cơ chế cross-cluster có thể đổi theo phiên bản.

## 26. Một log chung có thể phục vụ nhiều dạng công việc

Activity tracking, log/metric, notification, database change và stream processing đều có thể đi qua topic, nhưng chúng khác nhau về retention, key, schema, consumer lag và hậu quả khi mất dữ liệu. Kafka cung cấp một đường dữ liệu chung; nó không làm mọi loại event có cùng contract hoặc cùng deadline.

Một nhóm có thể đọc gần thời gian thực; nhóm khác lưu lâu hơn để phân tích theo lô. Một consumer mới có thể dựng search index từ log nếu lịch sử còn đủ. Bài [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) giải thích nền tảng của log; các bài stream processing, CDC, cross-cluster và Kafka internals sẽ đào sâu các cơ chế riêng.

## 27. Bài toán LinkedIn trong sách giải thích nguồn gốc của thiết kế

Chương 1 kể rằng LinkedIn khi đó phải duy trì monitoring và activity tracking bằng những hệ thống riêng. Polling, batch hàng giờ, format không nhất quán và các đường kết nối riêng khiến việc tương quan dữ liệu và đưa kết quả ra gần thời gian thực trở nên khó. Kafka được phát triển để gom các luồng dữ liệu vào một hạ tầng publish/subscribe có lưu bền, nhiều producer/consumer và khả năng mở rộng.

Chương còn ghi Kafka được phát hành mã nguồn mở năm 2010, sau đó trở thành dự án Apache và các nhà sáng lập lập Confluent. Đây là mốc lịch sử của thời kỳ sách viết; không nên suy từ ví dụ thương mại khi đó ra tình trạng sản phẩm hiện nay. Những chi tiết tên gọi và doanh nghiệp không làm thay đổi cơ chế record, log hay partition.

Đây là bối cảnh lịch sử mà sách dùng để giải thích động cơ thiết kế, không phải số liệu hiện tại về LinkedIn hay một danh sách yêu cầu bắt buộc cho mọi hệ thống. Bài học kỹ thuật là quan sát nhu cầu về decoupling, replay, nhiều subscriber và throughput, rồi chọn mức hạ tầng tương xứng.

## 28. Tách khái niệm bền vững khỏi cách cài đặt theo thời kỳ của sách

Các khái niệm record, key, topic, partition và offset vẫn hữu ích; câu lệnh setup, mặc định, API và metadata architecture có thể đổi. Chương trong *Kafka: The Definitive Guide*, ấn bản hai, mô tả lịch sử và cách vận hành của thời kỳ xuất bản. Không sao chép nguyên xi hướng dẫn ZooKeeper-era cho Kafka hiện hành.

Sách ghi rằng vào mùa thu 2014, Jay Kreps, Neha Narkhede và Jun Rao rời LinkedIn để lập Confluent, tập trung phát triển Kafka, hỗ trợ doanh nghiệp và đào tạo. Phần này còn điểm qua các dịch vụ Kafka trên cloud và Kafka Summit từ năm 2016. Đây là bức tranh thương mại/cộng đồng tại thời điểm xuất bản, không mô tả dịch vụ hiện nay.

Ở p46, Jay Kreps kể Kafka được đặt theo Franz Kafka vì hệ thống tối ưu cho việc ghi dữ liệu và ông thích tên nhà văn; chính ông nói mối liên hệ không sâu hơn. Đây là giai thoại đặt tên của ấn bản, không phải luận điểm kiến trúc.

Apache Kafka 4.0 trở đi chỉ hỗ trợ KRaft; ZooKeeper mode đã bị loại bỏ theo [tài liệu nâng cấp chính thức](https://kafka.apache.org/40/getting-started/upgrade/). Topic này giữ phần cài đặt và controller/KRaft trong các bài chuyên biệt; tại đây chỉ cần biết metadata cluster không làm thay đổi ý nghĩa cục bộ của offset.

## 29. Worked example: bốn event vào hai partition

Giả sử topic `orders` có partition 0 và 1. Với partitioner và cấu hình giả định, key `O-81` đi tới partition 0, còn key `O-82` tới partition 1. Có record cũ trước đó nên offsets không bắt đầu từ 0:

| Record | Key | Partition | Offset | Value |
|---|---|---:|---:|---|
| 1 | `O-81` | 0 | 80 | `OrderCreated` |
| 2 | `O-82` | 1 | 130 | `OrderCreated` |
| 3 | `O-81` | 0 | 81 | `OrderAddressChanged` |
| 4 | `O-82` | 1 | 131 | `OrderPaid` |

Cùng `O-81` nằm trong partition 0 nên các event của đơn đó có thứ tự tại các offset 80 rồi 81. Tương tự, `O-82` có hai record ở partition 1. Bảng cố ý không nói record nào giữa hai partition xảy ra trước; cùng một topic không tạo một thứ tự xuyên partition.

## 30. Hai group có thể ở hai vị trí khác nhau trên cùng log

Giả sử **next offset** đã commit cho mỗi partition như sau:

| Consumer group | Partition 0: next offset | Partition 1: next offset | Đọc tới |
|---|---:|---:|---|
| `billing` | 82 | 131 | P0 đã đọc 80–81; P1 đã đọc 130 |
| `analytics` | 81 | 132 | P0 đã đọc 80; P1 đã đọc 130–131 |

Đây là bốn tiến độ độc lập. `billing` xử lý hết hai thay đổi của O-81 nhưng chưa tới `OrderPaid` của O-82; `analytics` đang ở trạng thái ngược lại. Consumer group mới không xóa vị trí group khác và một group không thể được mô tả bằng một offset scalar duy nhất.

## 31. Tự kiểm tra: offset 100 ở hai partition có thứ tự toàn cục không?

Không. `(orders, partition 0, offset 100)` và `(orders, partition 1, offset 100)` là hai địa chỉ thuộc hai log độc lập. Con số bằng nhau không nói record nào xuất hiện trước, được producer gửi trước hay có quan hệ nhân quả với record kia.

Nếu nghiệp vụ cần biết thứ tự giữa hai partition, phải thêm một cơ chế khác như sequence theo domain, correlation/causation, hoặc điều phối qua một ranh giới tuần tự hóa. Đưa mọi dữ liệu vào một partition có thể tạo một chuỗi append duy nhất nhưng đánh đổi throughput và khả năng scale.

## 32. Đổi điều kiện: tăng topic từ hai partition lên ba

Trong giả định partitioner dựa trên hash key modulo số partition, tăng từ hai lên ba có thể làm `O-81` được map sang partition khác. Các event cũ vẫn ở partition 0; event mới có thể đi sang partition 2. Consumer nhìn từng partition đúng thứ tự nhưng không có quy tắc mặc định nối event cũ và mới thành thứ tự theo đơn hàng.

Trước thay đổi cần xác định cách partitioner thật chọn key, cách giữ thứ tự cần thiết qua ranh giới, có thể dừng/drain hay dùng sequence/epoch để kiểm tra không. Key nóng cũng không tự được chia nhỏ an toàn: tách một key làm nhiều partition thường đánh đổi thứ tự của key đó.

## 33. Checklist khi thiết kế topic và partition

- Topic đại diện cho feed/fact nào, owner là ai và consumer nào cần đọc?
- Key biểu diễn entity hay grouping nào; thứ tự nào cần giữ trong cùng key?
- Producer dùng partitioner gì, có custom/direct assignment không, và null key được xử lý thế nào?
- Số partition đủ cho throughput và consumer parallelism chưa; key nóng hoặc skew có làm một partition quá tải không?
- Consumer group lưu next position riêng cho từng partition chưa; retry và side effect được xử lý ở đâu?
- Retention đủ cho outage/replay/backfill nhưng không giữ data lâu hơn nhu cầu không?
- Compaction có phù hợp nếu cần state mới nhất, hay consumer cần toàn bộ event history?
- Tăng partition, đổi key hoặc đổi partitioner có làm ranh giới thứ tự thay đổi không?
- Các claim về replication, timestamp, default và setup đã được kiểm tra theo phiên bản Kafka thực tế chưa?

## 34. Ghi nhớ và đọc tiếp

Topic là tên luồng; partition là một log có thứ tự cục bộ; key giúp producer chọn cách nhóm/định tuyến; offset xác định vị trí bên trong đúng partition; retention quyết định dữ liệu cũ còn đọc lại được đến khi nào. Nhiều consumer group có tiến độ riêng, còn offset giữa hai partition không tạo thứ tự toàn cục.

Phần nền về queue, pub/sub và log nằm ở [bài durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/). Tiếp theo có thể đọc các bài chuyên Kafka về broker/log storage, producer, consumer offsets/groups, replication và KRaft khi chúng được hoàn thiện. Các record, key, offset và số liệu trong ví dụ là giả định dạy học; chi tiết default và cấu hình cần đối chiếu với đúng client/broker version.

Nguồn chính là *Kafka: The Definitive Guide*, ấn bản hai, Chương 1, PDF tr.22–47. Phần Kafka hiện hành được kiểm tra với [Introduction](https://kafka.apache.org/intro/), [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html), [topic configs](https://kafka.apache.org/44/configuration/topic-configs/) và [Kafka 4.0 upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/). Ví dụ lịch sử trong sách không được xem là default hoặc hướng dẫn hiện hành.
