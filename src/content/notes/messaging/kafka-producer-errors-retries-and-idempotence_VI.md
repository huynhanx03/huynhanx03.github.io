---
title: "Producer retry và idempotence"
category: "Messaging"
tags: ["kafka", "producer", "retries", "idempotence", "delivery-semantics"]
description: "Hiểu vì sao timeout không chứng minh record chưa được ghi, producer retry khác ứng dụng gửi lại ra sao, và idempotence giữ đúng phạm vi nào."
updated: "2026-11-11"
translationKey: "messaging/kafka-producer-errors-retries-and-idempotence"
draft: false
---

Khi producer báo lỗi, phản xạ thường là gửi lại. Nhưng một kết nối bị ngắt có thể xảy ra trước khi broker nhận record, cũng có thể xảy ra sau khi broker đã ghi record nhưng trước khi producer nhận acknowledgement. Hai tình huống cho cùng một biểu hiện ở ứng dụng, nhưng gửi lại có thể tạo ra hai kết quả khác nhau.

Bài này lần theo khoảng mờ đó. Ta phân biệt retry tự động của Kafka client với lần gửi mới do ứng dụng tạo, xem producer ID và sequence number giúp broker nhận diện lần retry thế nào, rồi xác định idempotence bảo vệ phần nào của nghiệp vụ.

## 1. Lỗi gửi không luôn có nghĩa broker chưa ghi

Một record có thể lỗi trước khi đi ra mạng, bị từ chối rõ ràng tại broker, hoặc đã được append nhưng response không quay về. Serialization lỗi là ví dụ của trường hợp đầu; kích thước vượt giới hạn có thể là trường hợp thứ hai; mất acknowledgement sau khi broker ghi là trường hợp thứ ba.

Chỉ nhìn thấy `TimeoutException` hay callback lỗi thì chưa đủ để biết record đang ở nhánh nào. Muốn chọn cách phục hồi, trước hết phải hỏi: producer có gửi request chưa, broker đã append chưa, và lỗi cho biết chắc điều gì?

## 2. Timeout nói producer hết thời gian chờ

Producer và broker trao đổi qua mạng, nên client chỉ quan sát được request và response. Nếu request rời producer rồi kết nối đứt, producer không thể tự suy ra rằng broker chưa nhận nó. Như bài [ranh giới API và remote call](/vi/notes/network/api-communication/) giải thích, timeout là kết quả quan sát ở phía gọi; nó không phải biên giới giao dịch ở phía nhận.

Có một khác biệt quan trọng: nếu serializer thất bại trước khi gửi thì broker không thể đã append record đó; nếu response bị mất sau khi request tới broker thì kết quả có thể chưa rõ. Cùng là “send thất bại”, nhưng một trường hợp có thể gửi lại an toàn còn trường hợp kia cần cơ chế nhận diện bản ghi trùng.

## 3. Một acknowledgement bị mất tạo ra kết quả chưa rõ

Giả sử producer gửi `PaymentCaptured` cho `order-42`. Leader nhận record, append vào log và replica cần thiết đã bắt kịp. Trước khi acknowledgement tới ứng dụng, kết nối rớt. Ứng dụng chỉ biết đã hết thời gian chờ; nó không biết lần ghi đã hoàn tất hay chưa.

Nếu producer không có idempotence, retry có thể append thêm một record cùng nội dung. Nếu idempotence được bật, client có thể gửi lại cùng batch với cùng danh tính producer và sequence, để broker nhận ra đó là lần retry chứ không phải một record mới.

## 4. Một số lỗi được phát hiện sau khi append

Kafka có `NotEnoughReplicasAfterAppendException` cho tình huống số replica trong ISR xuống dưới `min.insync.replicas` sau khi message đã được append. Tên lỗi cho biết điều kiện replication không đạt; nó không có nghĩa broker chắc chắn chưa ghi record.

Đây là ví dụ cụ thể cho ranh giới giữa “nhận lỗi” và “chưa có tác dụng”. Với retry nội bộ, idempotence giúp broker nhận diện bản gửi lại. Nếu ứng dụng tự tạo một lần gửi nghiệp vụ mới, Kafka không biết hai record đó đáng lẽ là cùng một hoạt động. Bài [Replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) đi sâu vào điều kiện replica; ở đây ta tập trung vào hậu quả đối với retry.

## 5. Retry tự động xử lý lỗi có thể hết sau một thời gian
Mất kết nối thoáng qua hoặc partition đang bầu leader mới thường có thể hồi phục nếu producer gửi lại sau khi kết nối và metadata được cập nhật. Kafka client đã biết cách xử lý nhiều tình huống như vậy; ứng dụng không cần tạo thêm một record chỉ vì request đầu tiên chưa có kết quả.

Trong phần gửi đồng bộ, sách lấy ví dụ lỗi kết nối có thể hết khi kết nối được dựng lại; lỗi “not leader for partition” có thể hết sau khi Kafka bầu leader mới và producer làm mới metadata. Producer có thể tự retry các lỗi đó. Với hành vi được sách mô tả, nếu các lần thử không giải quyết được lỗi, ứng dụng sẽ thấy exception cuối cùng thay vì một xác nhận thành công. Chi tiết số lần thử và thời hạn hiện hành phụ thuộc cấu hình client.

Retry làm tăng cơ hội ghi thành công khi nguyên nhân có tính tạm thời. Nó không sửa được schema sai, record quá lớn, thiếu quyền, topic không hợp lệ hay lỗi serializer. Lặp lại một lỗi cố định chỉ tiêu tốn thời gian, làm log khó đọc và có thể làm hệ thống phụ thuộc phải xử lý thêm tải.

## 6. Lỗi tạm thời và lỗi không thể sửa bằng gửi lại cần cách xử lý khác
Lỗi tạm thời thường liên quan tới leader, kết nối, thời gian chờ hoặc tài nguyên đang bận. Producer có thể thử lại sau một khoảng nghỉ. Lỗi cấu hình, xác thực, phân quyền, serialization hay giới hạn kích thước thường không biến mất chỉ vì ta gửi đúng record đó thêm lần nữa.

Ví dụ đối chiếu rất rõ: kết nối đứt hoặc leader đổi có thể hồi phục nên retry có ích; “Message size too large” trong sách là lỗi không thể sửa bằng cách gửi lại cùng record. Ở Kafka Java 4.4, lỗi kích thước tương ứng có thể được báo dưới dạng `RecordTooLargeException`; dùng phân loại của đúng client/version, vì tên exception không giống nhau ở mọi thư viện.

Đừng chỉ gom mọi exception vào một nhánh “retry”. Hãy đọc loại lỗi, xem nó phát sinh trước hay sau request, và dùng phân loại retriable/fatal của client cụ thể. Kafka 4.4 có `RetriableException`, `OutOfOrderSequenceException`, `ProducerFencedException` và nhiều loại lỗi chuyên biệt; cách phục hồi phụ thuộc loại client và trạng thái producer.

## 7. `request.timeout.ms` và `delivery.timeout.ms` đo hai khoảng khác nhau
`request.timeout.ms` giới hạn thời gian producer chờ response cho một request. Nếu hết hạn, client có thể retry khi lỗi thuộc nhóm có thể thử lại. Giá trị này không phải tổng ngân sách cho mọi lần gửi.

`delivery.timeout.ms` giới hạn khoảng thời gian tính từ lúc `send()` trả về thành công đến khi producer báo thành công hoặc thất bại. Khoảng đó gồm thời gian record chờ trong batch, chờ response và các lần retry. Trong Kafka Java 4.4, giá trị mặc định là 120 giây; không nên cộng các timeout như thể mỗi cái mở ra một ngân sách retry hoàn toàn mới. `delivery.timeout.ms` phải lớn hơn hoặc bằng tổng `request.timeout.ms` và `linger.ms`; producer vẫn có thể báo lỗi sớm hơn nếu gặp lỗi không thể phục hồi, hết retry hoặc batch đã chạm deadline sớm hơn. `retry.backoff.ms` đặt khoảng nghỉ ban đầu giữa các lần thử; thời gian nghỉ tăng dần đến mức trần `retry.backoff.max.ms`, tránh gửi dồn dập khi partition chưa hồi phục.

Hình 3-2 trong sách đặt thêm `max.block.ms` ở đoạn trước khi `send()` trả về: lời gọi có thể phải chờ metadata hoặc buffer trước khi record vào hàng đợi. Sau đó delivery timeout bao quát thời gian gom batch, đợi broker và retry. Công thức minh họa trong hình cộng `linger.ms`, `retry.backoff.ms` và `request.timeout.ms`; tài liệu Kafka Java 4.4 quy định cận dưới cấu hình là `request.timeout.ms + linger.ms`. Hai cách diễn đạt thuộc hai phiên bản/tài liệu khác nhau, nên khi cấu hình hãy theo đúng tài liệu của client đang chạy.

Ví dụ quota ở cuối chương làm rõ hai timeout này. Khi producer tiếp tục tạo record nhanh hơn broker có thể nhận, buffer client cuối cùng đầy. Một lần `send()` mới có thể chờ chỗ trong buffer đến `max.block.ms` rồi thất bại ngay tại lời gọi; record đó chưa được nhận vào batch để giao. Record đã được xếp hàng thì đi theo đồng hồ `delivery.timeout.ms`; nếu broker vẫn không theo kịp, producer hoàn tất Future/callback bằng lỗi timeout. Đừng coi hai lỗi này là cùng một lần gửi ở cùng một trạng thái. Nếu request đã tới broker nhưng acknowledgement bị mất, timeout sau khi xếp hàng vẫn có thể để lại kết quả chưa rõ như phần 2–3 đã giải thích.

Sách còn phân biệt lỗi callback lúc delivery timeout: nếu producer đã retry và broker vừa trả một lỗi, callback có thể nhận chính lỗi broker gần nhất; nếu deadline hết khi batch vẫn còn chờ gửi, callback nhận timeout exception. Vì vậy đừng suy ra loại exception chỉ từ việc record đã hết delivery timeout; hãy đọc cả exception cuối cùng và trạng thái luồng gửi.

## 8. Chọn thời gian retry theo khả năng phục hồi của cluster

Nếu một leader election thường cần vài chục giây, giới hạn gửi nhỏ hơn thời gian phục hồi đó có thể khiến producer bỏ cuộc ngay trước lúc partition hoạt động lại. Ngược lại, giữ record quá lâu có thể làm lời gọi nghiệp vụ vượt deadline và giữ buffer bận. Sách minh họa bằng tình huống broker cần khoảng 30 giây để bầu leader rồi đề xuất delivery timeout 120 giây để có dư địa; đây là ví dụ chọn chính sách, không phải giá trị tối ưu cho mọi cluster.

Hãy đo thời gian phục hồi thật, xác định latency mà caller chấp nhận, rồi đặt delivery timeout có dư địa vừa đủ. Timeout phía ứng dụng nên được nối với timeout Kafka có chủ đích; nếu caller ngừng chờ quá sớm nhưng producer vẫn tiếp tục gửi ở nền, retry của caller có thể chạy song song với lần gửi cũ.

## 9. Producer thường nên retry; ứng dụng nên xử lý kết quả cuối

Kafka client có metadata, connection state và thông tin sequence cần để gửi lại request đúng cách. Nếu callback báo một lỗi có thể retry và producer vẫn còn thời gian theo delivery timeout, hãy để client hoàn thành cơ chế của nó thay vì lập tức tạo thêm ProducerRecord.

Ứng dụng vẫn phải xử lý lỗi cuối cùng, ghi lại mã nghiệp vụ để tra cứu, cảnh báo lỗi vĩnh viễn và quyết định liệu có thể thử một thao tác mới hay cần đối soát. “Để client retry” không có nghĩa là bỏ qua callback; nó có nghĩa là không xây thêm một vòng retry mù quanh một vòng retry đã tồn tại.

## 10. At-most-once và at-least-once mô tả cái giá ta chọn

Nếu không thử lại một lần gửi có thể thất bại, record có thể bị mất nhưng producer ít có cơ hội tạo bản lặp từ retry. Đây gần với lựa chọn at-most-once ở ranh giới producer.

Nếu retry để tăng cơ hội record được ghi, một lần gửi có thể được xử lý lại khi acknowledgement không rõ. Đó là rủi ro at-least-once. Idempotence bổ sung một cách ngăn retry nội bộ tạo hai bản ghi trong log, nhưng nó không làm cho mọi tác dụng nghiệp vụ bên ngoài trở thành exactly-once.

## 11. Lần retry của client và lần gửi mới của ứng dụng không giống nhau

Kafka client retry cùng record trong cùng producer session có thể giữ producer ID và sequence number của lần gửi đó. Broker có đủ thông tin để nhận ra request lặp.

Nếu callback lỗi rồi ứng dụng dựng một `ProducerRecord` mới và gọi `send()` lần nữa, producer cấp sequence tiếp theo. Về giao thức, đây là một record mới. Cùng key, cùng value, cùng timestamp hay cùng `eventId` trong payload cũng không tự khiến broker xem nó là bản sao.

## 12. Nhiều request đang bay có thể làm đổi thứ tự khi retry

Giả sử producer đã gửi batch A rồi batch B tới cùng partition. A bị lỗi tạm thời nhưng B đã thành công. Nếu producer retry A sau đó, broker có thể ghi B trước A. Thứ tự gửi ban đầu của ứng dụng khi ấy không còn là thứ tự trong log.

Đặt `max.in.flight.requests.per.connection=1` tránh cho batch sau vượt qua batch trước trong trường hợp này, nhưng làm giảm mức chồng lấp khi chờ mạng. Kafka Java hiện hành có cơ chế idempotence giữ thứ tự với nhiều request đang bay; giới hạn và điều kiện của nó cần được hiểu cùng phiên bản client.

## 13. Idempotent producer gắn danh tính và sequence với lần gửi

Producer idempotent dùng một producer ID (PID) để xác định phiên gửi và sequence number để đánh số record theo partition. Khi gửi một batch, protocol mang các giá trị này để broker kiểm tra vị trí của batch trong chuỗi record từ producer đó.

Đây là dữ liệu giao thức, không phải idempotency key do ứng dụng truyền vào. Producer tự quản lý PID và sequence; ứng dụng vẫn có thể dùng thêm `eventId` để bảo vệ các thao tác nghiệp vụ ở database hay service khác.

## 14. Sequence được xét riêng theo producer và partition

Một producer có thể gửi tới nhiều partition. Thứ tự sequence vì vậy phải được hiểu cùng PID và partition đích, chứ không tạo ra một thứ tự toàn cục cho mọi record của producer.

Trong mỗi luồng producer-partition, sequence tăng theo lần gửi. Nếu một request được thử lại sau khi broker đã append bản đầu, broker có thể so sequence của request với tiến độ đã ghi cho PID-partition đó để nhận ra lần gửi trùng.

## 15. Broker không append lại batch có sequence đã thấy

Khi broker nhận sequence trùng với dữ liệu đã xử lý của producer trên partition đó, nó có thể nhận diện đó là retry và không append thêm một bản ghi thứ hai. Phần quan trọng là producer gửi lại cùng định danh và sequence; broker không so sánh nội dung JSON để đoán hai record có giống nhau hay không.

Kafka 4.4 mô tả idempotence là bảo đảm record gửi lại trong cơ chế này không tạo bản sao trong log. KIP-98 mô tả nền tảng PID, epoch, sequence và cách broker kiểm tra chuỗi. KIP là tài liệu thiết kế được chấp nhận; defaults hiện hành được đối chiếu riêng với docs 4.4.

## 16. Sequence bất thường báo một vấn đề về tiến độ gửi

Nếu broker nhận sequence không như mong đợi, `OutOfOrderSequenceException` cho biết producer và broker không cùng thống nhất record nào đã được ghi; tài liệu API cảnh báo dữ liệu có thể đã mất. Đừng coi lỗi này như một timeout bình thường rồi mở vòng lặp gửi vô hạn.

Hãy dừng nhánh xử lý theo hướng dẫn của client, giữ log và metadata cần đối soát, rồi xác định producer session còn dùng được hay phải tạo lại. Với transactional producer, lỗi fencing và sequence còn liên quan tới tính hợp lệ của cả transaction; phần transaction được phân tích riêng trong bài chuyên biệt.

## 17. Idempotence giúp giữ thứ tự mà không buộc chỉ gửi một request

Trong Kafka Java 4.4, `max.in.flight.requests.per.connection` mặc định là 5. Khi idempotence hoạt động, client giữ thứ tự partition với giá trị không vượt quá 5; nếu tắt idempotence, retries cùng nhiều request đang bay có thể đảo thứ tự khi batch trước thất bại.

Đặt số request đang bay về một vẫn có thể là lựa chọn khi ứng dụng muốn một luồng rất dễ lý giải, nhưng đừng dùng nó như cách sửa mặc định cho mọi bài toán. Khi cần throughput, hãy giữ idempotence và cấu hình tương thích, rồi đo latency, số request, batch và tỷ lệ retry.

## 18. Điều kiện của Kafka Java 4.4 có liên quan với nhau

| Cấu hình | Kafka Java 4.4 | Ý nghĩa |
| --- | --- | --- |
| `enable.idempotence` | `true` nếu không có cấu hình xung đột | Bật nhận diện lần retry trong producer session |
| `acks` | `all` | Đợi điều kiện acknowledgement của ISR |
| `retries` | `2147483647` | Thử lại lỗi có thể phục hồi; `delivery.timeout.ms` vẫn giới hạn thời gian |
| `max.in.flight.requests.per.connection` | `5` | Idempotence yêu cầu không vượt quá 5 |
| `delivery.timeout.ms` | `120000` ms | Giới hạn tổng thời gian gửi sau khi `send()` trả về |

Đây là defaults của Java client Kafka 4.4, không phải default chung cho mọi Kafka client. Nếu bật idempotence rõ ràng nhưng đặt cấu hình xung đột, producer không âm thầm bỏ qua yêu cầu: nó báo `ConfigException`. Nếu không đặt idempotence rõ ràng mà cấu hình mâu thuẫn, client có thể tắt nó.

## 19. Không cần đặt `retries` thật lớn bằng tay

Kafka 4.4 Java mặc định `retries` ở một giá trị rất lớn khi cấu hình idempotence tương thích. Đặt `retries=0` sẽ tắt retry tự động; đặt một con số nhỏ tùy ý có thể khiến producer bỏ cuộc trước khi cluster kịp phục hồi. Sách cũng khuyên không chỉnh `retries` và `retry.backoff.ms` theo cảm tính: hãy đo thời gian phục hồi rồi chọn delivery timeout theo thời gian dịch vụ cần và deadline của caller. Giá trị 100 ms cho backoff trong sách là của phiên bản sách; Kafka 4.4 hiện hành có backoff tăng dần cùng `retry.backoff.max.ms`.

Số retry thực tế vẫn phụ thuộc tốc độ phát sinh lỗi, backoff, request timeout, thời gian chờ batch và loại lỗi. Một giá trị retries cao không buộc producer giữ record vô hạn; delivery timeout hoặc lỗi không thể phục hồi vẫn có thể kết thúc lần gửi sớm hơn.

## 20. Lỗi cuối cùng có thể cần đối soát thay vì gửi lại mù

Khi producer kết thúc delivery timeout, callback báo lần gửi không hoàn thành theo deadline. Nếu request đã đi tới broker trước khi response mất, ứng dụng vẫn cần xét khả năng record đã được append. Nếu lỗi chắc chắn phát sinh trước khi request được gửi, record chưa thể được broker ghi.

Vì thế, khâu xử lý lỗi nên lưu correlation ID hoặc `eventId`, phân loại lỗi, rồi quyết định dựa trên dữ kiện. Có thể tra cứu trạng thái nghiệp vụ, đợi consumer phản chiếu kết quả, hoặc phát lại một thao tác mới bằng cùng idempotency key nghiệp vụ. Thử lại mà không biết liệu tác dụng đầu tiên đã xảy ra là cách dễ biến một sự cố mạng thành lỗi tính tiền hai lần.

## 21. Gửi bất đồng bộ vẫn phải đọc kết quả hoàn tất

`send()` có thể trả về Future trước khi broker phản hồi. Nếu dùng callback, callback nhận kết quả cuối của lần gửi sau khi producer xử lý request và các lần retry. Nếu bỏ qua cả callback lẫn Future, ứng dụng có thể không biết một record đã thất bại.

Callback không nên tự làm việc nặng hoặc gọi ngược producer theo cách gây chặn. Ghi đủ thông tin cần điều tra, đếm kết quả thành công/lỗi và đẩy quyết định nghiệp vụ sang một đường xử lý có kiểm soát. Cách chia đường đi giữa send, batch và callback đã được mô tả trong bài [Producer, partitioning, batching và compression](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 22. Acknowledgement vẫn phụ thuộc cấu hình replication

Idempotence xử lý bản gửi lại có cùng producer identity và sequence; nó không tự tăng replication factor, giữ ISR đủ lớn hay thay đổi điều kiện `acks`. `acks=all` chỉ có ý nghĩa cùng trạng thái replica và `min.insync.replicas` của topic.

Nói cách khác, broker có thể không append hai lần cùng một retry mà vẫn còn câu hỏi record có được replication đủ an toàn không. Bài [Replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) tách riêng các điều kiện đó.

## 23. Producer idempotence không điều khiển consumer

Producer có thể ghi một record duy nhất trong log cho một lần gửi được retry. Sau đó consumer vẫn có thể đọc và xử lý record nhiều lần nếu nó dừng trước khi ghi checkpoint, như bài [delivery, ordering và processing](/vi/notes/messaging/message-delivery-ordering-and-processing/) đã theo dõi.

Hai câu hỏi cần câu trả lời riêng: record bị nhân đôi trong Kafka bởi producer retry hay không; và tác dụng nghiệp vụ của consumer có lặp khi record được giao lại hay không. Idempotence ở producer chỉ trả lời câu hỏi đầu trong phạm vi đã nêu.

## 24. `transactional.id` mở ra một cơ chế rộng hơn

`transactional.id` cho phép các phiên producer nhận diện một producer logic ổn định, fencing phiên cũ và khôi phục transaction qua lần khởi động mới. Cấu hình này bật idempotence, nhưng phần transaction thêm coordinator, ranh giới commit/abort và điều kiện đọc dữ liệu ở consumer.

Transaction Kafka hữu ích cho ghi nguyên tử trong Kafka và mô hình consume-transform-produce được thiết kế phù hợp. Nó không tự gộp một lần ghi vào PostgreSQL, một lần gọi payment API và một Kafka record thành cùng một transaction. Bài về transaction Kafka sẽ đi sâu vào các điều kiện ấy.

## 25. “Exactly-once” phải nói rõ tác dụng nằm ở đâu

“Không tạo bản ghi Kafka trùng do client retry” là một phát biểu có phạm vi. “Một đơn hàng chỉ bị tính tiền đúng một lần dù process crash” là phát biểu về toàn bộ nghiệp vụ, thường đi qua Kafka, database, API ngoài và các lần phục hồi.

Nếu bỏ ranh giới lưu trữ khỏi câu nói, nhóm dễ tưởng producer idempotence đã giải quyết side effect của consumer. Hãy luôn ghi cụ thể: một lần trên log nào, trong producer session nào, qua transaction nào, và ở service nào.

## 26. Database và Kafka không dùng chung transaction chỉ vì cùng request

Giả sử service lưu thanh toán vào database rồi gửi event. Nếu database commit xong nhưng Kafka send chưa rõ kết quả, hai hệ thống có thể bất đồng về việc event đã được phát chưa. Nếu đảo thứ tự, event có thể tới trước khi database lưu thanh toán.

Transaction ACID chỉ bảo vệ phạm vi transaction của database. Nó không tự tạo một transaction nguyên tử với Kafka; bài [ACID và ranh giới transaction](/vi/notes/database/acid/) phân tích cách một transaction bảo vệ dữ liệu trong cơ sở dữ liệu.

## 27. Idempotency key nghiệp vụ cần ổn định qua mọi lần thử

Một khóa như `paymentRequestId` phải được tạo từ nghiệp vụ trước khi bắt đầu các lần gửi. Nếu retry callback tạo một UUID mới, hệ thống nhận phía sau sẽ thấy hai hoạt động khác nhau và không thể gộp chúng.

Nơi xử lý tác dụng phải lưu khóa và kết quả theo quy tắc nguyên tử: hoặc cả tác dụng lẫn dấu đã xử lý cùng được commit, hoặc lần sau có thể tạo lại tác dụng. Nếu service ngoài hỗ trợ idempotency key, dùng cùng khóa cho mọi lần gọi của cùng nghiệp vụ và tuân thủ thời gian lưu khóa của service đó.

## 28. Theo dõi khoản thanh toán qua hai kiểu retry

`paymentRequestId=pay-781` yêu cầu ghi `PaymentCaptured` một lần. Leader append record sequence 42 vào partition 3, nhưng response rớt trước khi producer nhận được. So sánh hai cách tiếp tục:

| Thời điểm | Retry nội bộ của producer | Ứng dụng gọi `send()` lại như yêu cầu mới |
| --- | --- | --- |
| Request đầu | PID 900, partition 3, sequence 42 được append | PID 900, partition 3, sequence 42 được append |
| Sau khi mất response | Client gửi lại batch mang sequence 42 | Ứng dụng dựng record mới; producer cấp sequence 43 |
| Broker nhận | Sequence đã thấy; nhận diện retry, không append thêm bản copy | Sequence mới; broker xem đây là record tiếp theo |
| Kết quả cần hiểu | Một record log cho lần gửi được retry | Có thể có hai record dù key và value giống nhau |

Sequence ở đây là ví dụ để lần theo cơ chế, không phải số do ứng dụng tự đặt. `paymentRequestId` vẫn cần nằm trong contract nghiệp vụ nếu consumer hoặc API thanh toán phải gộp các lần thực hiện cùng yêu cầu.

## 29. Đổi một điều kiện: producer khởi động lại trước khi ứng dụng gửi lại

Nếu process dừng sau timeout rồi tạo producer mới không có `transactional.id`, phiên mới được cấp PID khác. Khi ứng dụng gửi lại cùng payload, sequence mới được xét trong phiên mới; broker không thể đối chiếu nó với PID cũ để kết luận hai lần gọi là cùng một nghiệp vụ.

Lúc này cần đối soát bằng định danh nghiệp vụ hoặc một transaction/coordination mechanism có phạm vi phù hợp. Producer idempotence vẫn giúp các retry bên trong phiên mới, nhưng không tự nối lịch sử nghiệp vụ giữa hai phiên.

## 30. Chọn hành động theo mức chắc chắn của kết quả

| Ta biết gì? | Ví dụ | Cách xử lý |
| --- | --- | --- |
| Request chưa thể được gửi | Serialization thất bại trước khi tạo request | Sửa dữ liệu/cấu hình; gửi lại sau khi nguyên nhân được sửa |
| Broker từ chối rõ ràng và lỗi không retriable | Record vượt giới hạn hoặc thiếu quyền | Không lặp nguyên trạng; sửa điều kiện rồi mới quyết định gửi |
| Lỗi tạm thời, client vẫn còn thời gian | Leader đang đổi hoặc kết nối ngắt | Để Kafka client retry và đọc kết quả cuối |
| Response mất sau khi request có thể đã tới broker | Timeout sau khi broker xử lý | Giữ `eventId`; không tạo nghiệp vụ mới mù; đối soát hoặc dùng cùng idempotency key |

Bảng này là cách đặt câu hỏi, không thay cho phân loại chính thức của client. Với một exception cụ thể, hãy kiểm tra tài liệu phiên bản đang chạy và xem broker có thể đã append trước khi trả lỗi hay không.

## 31. Tự kiểm tra: gửi cùng payload hai lần có bị gộp không?

Ứng dụng gọi `send()` hai lần với cùng key, cùng JSON và cùng `paymentRequestId`. Kafka Java 4.4 bật idempotence. Broker có chắc chỉ ghi một record không?

**Trả lời:** Không. Đây là hai lần gửi do ứng dụng tạo, nên producer cấp sequence khác nhau. Idempotence nhận diện request bị lặp trong quá trình retry của cùng phiên, chứ không so nội dung để suy ra hai lần gọi là một nghiệp vụ. Consumer hoặc service lưu tác dụng phải dùng khóa nghiệp vụ ổn định nếu cần gộp chúng.

## 32. Tóm tắt và phạm vi nguồn

Retry giúp producer vượt qua lỗi tạm thời; timeout không chứng minh record chưa được ghi. Idempotence cho broker producer ID và sequence number để nhận diện lần gửi lại trong producer session. Một lần gửi mới của ứng dụng, một phiên producer mới không có `transactional.id`, consumer replay hay side effect ở database/API ngoài đều nằm ngoài cơ chế dedup này.

Phần retry, thứ tự, `delivery.timeout.ms` và idempotent producer được tổng hợp từ Chương 3, PDF pp.99–113, cùng cảnh báo buffer/quota ở p133 của *Kafka: The Definitive Guide*, ấn bản thứ hai; R0107 đọc pp.107–113 để khép hướng dẫn deadline, backoff và các điều kiện idempotence, còn R0131 đối chiếu cảnh báo p133 với hai mốc timeout. Cấu hình và API hiện hành được đối chiếu riêng với tài liệu Kafka 4.4. KIP-98 là nguồn thiết kế được chấp nhận về PID, sequence và transactions; nội dung transaction chỉ được giới thiệu để phân định phạm vi, không thay phần chuyên sâu.

Tài liệu chính thức đã kiểm tra: [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [KafkaProducer Java API 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html), [Kafka 4.4 error catalog](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/errors/package-summary.html), và [KIP-98: Exactly Once Delivery and Transactional Messaging](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/66854913/KIP-98%2B-%2BExactly%2BOnce%2BDelivery%2Band%2BTransactional%2BMessaging). Defaults là ảnh chụp tài liệu ngày 11/11/2026. Các lần mất response và trace thanh toán là ví dụ suy luận; không có cluster hay benchmark nào được chạy.
