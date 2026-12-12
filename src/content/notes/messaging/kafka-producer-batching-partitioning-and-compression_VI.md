---
title: "Producer, partitioning, batching và compression"
category: "Messaging"
tags: ["kafka", "producer", "partitioning", "batching", "compression", "schema"]
description: "Theo một record từ lúc ứng dụng tạo dữ liệu đến khi broker phản hồi; hiểu key, partition, batch, compression, retry và cách producer fit vào microservice hướng sự kiện."
updated: "2026-11-11"
translationKey: "messaging/kafka-producer-batching-partitioning-and-compression"
draft: false
---

Producer là nơi dữ liệu của ứng dụng được biến thành record Kafka. Một lời gọi gửi tưởng như đơn giản, nhưng phía sau có serialization, chọn partition, gom batch, truyền qua mạng, retry và phản hồi bất đồng bộ. Nếu chỉ nhìn vào hàm send, ta dễ bỏ qua các giới hạn quan trọng như thứ tự theo key, bộ đệm đầy hoặc lỗi chỉ xuất hiện sau khi hàm đã trả về.

Bài này lần theo đường đi đó từ đầu đến cuối. Ta cũng xem producer phù hợp với loại microservice nào, khi nào cần một framework xử lý stream đầy đủ hơn, và vì sao cấu hình mặc định của từng client có thể làm cùng một ứng dụng có latency, batching hay phân phối partition khác nhau.

## 1. Producer bắt đầu từ yêu cầu của ứng dụng

Một producer có thể ghi giao dịch thanh toán, hành vi người dùng, log, metric hoặc dữ liệu thiết bị. Những loại dữ liệu ấy không có cùng yêu cầu. Giao dịch có thể cần tránh mất và trùng record; sự kiện click đôi khi chấp nhận đến chậm vài giây; metric có thể ưu tiên thông lượng và chi phí hơn từng record riêng lẻ.

Ví dụ mở đầu Chương 3 làm rõ sự khác nhau đó. Hệ thống xử lý giao dịch thẻ tín dụng trong sách xem việc mất hoặc ghi trùng giao dịch là không chấp nhận được; ví dụ cho phép độ trễ tới khoảng 500 ms và đặt yêu cầu thông lượng rất cao, tới một triệu message mỗi giây. Trái lại, dữ liệu click có thể chấp nhận một ít mất hoặc trùng, miễn trang kế tiếp vẫn tải ngay; độ trễ vài giây có thể không ảnh hưởng trải nghiệm, còn thông lượng phụ thuộc lượng truy cập thật. Đây là các mức để đặt câu hỏi về workload, không phải SLA hay benchmark được bảo đảm bởi Kafka.

Trước khi chọn API hay chỉnh cấu hình, hãy trả lời bốn câu hỏi: record nào không được mất; trùng record có gây hại không; thứ tự nào cần giữ; và ứng dụng chấp nhận producer latency bao lâu? Những câu trả lời này quyết định cách xử lý kết quả gửi, partition key, acknowledgement và deadline. Không có một bộ producer settings phù hợp với mọi workload.

## 2. Một record đi qua những bước nào?

Ta tạo một ProducerRecord với topic và value, có thể thêm key, partition, timestamp hoặc headers. Khi gọi send, producer chuyển key và value qua serializer để tạo byte; nếu ứng dụng chưa chỉ rõ partition, partitioner chọn nơi ghi; record được thêm vào batch của topic-partition đó. Sender thread gom các batch cần gửi vào request tới broker. Broker phản hồi thành công hoặc lỗi; producer có thể retry lỗi tạm thời, rồi hoàn tất Future hoặc callback. Hình 3-1 mô tả luồng này từ record qua serializer và partitioner tới batch, broker và đường trả kết quả. Khi thành công, kết quả gửi có thể cung cấp RecordMetadata, gồm topic, partition và offset mà record được ghi vào.

Send là một lần gọi qua mạng, không phải lời gọi hàm cục bộ như phần [ranh giới API và remote call](/vi/notes/network/api-communication/) giải thích. Có hai đường thời gian cần phân biệt. Lời gọi send có thể phải chờ metadata hoặc chỗ trong buffer trước khi trả về. Sau khi nó trả về bình thường, record vẫn có thể đang chờ gửi, đang retry hoặc chưa nhận acknowledgement. Vì vậy “send trả về Future” chưa có nghĩa broker đã lưu record; phải quan sát kết quả hoàn tất.

## 3. ProducerRecord là hợp đồng của một lần gửi

Record xác định topic và value. Key có thể vắng mặt; nếu có, thường vừa là dữ liệu nghiệp vụ vừa là đầu vào chọn partition. Ứng dụng có thể chỉ rõ partition, nhưng khi làm vậy ứng dụng tự chịu trách nhiệm chọn đúng nơi và hiểu ảnh hưởng của partition count. Timestamp và headers thêm metadata cho record.

Các trường này có ý nghĩa khác nhau. Key thường ảnh hưởng tới partition và thứ tự theo thực thể; value mang nội dung sự kiện; header dành cho metadata nhỏ cần đi cùng record. Đừng đưa dữ liệu nghiệp vụ quan trọng vào header chỉ vì nó tiện hơn value: consumer, retention, schema và khả năng kiểm tra dữ liệu sẽ phụ thuộc vào cách hợp đồng được thiết kế.

## 4. Producer là tài nguyên dùng lâu dài

Trong Java client, KafkaProducer thread-safe; nhiều thread có thể dùng chung một instance. Một producer giữ buffer và sender thread nền để gom, truyền record. Tạo một producer mới cho từng record làm mất lợi ích gom batch và tốn tài nguyên. Hãy tạo producer theo vòng đời ứng dụng, đưa nó tới các nơi cần gửi, rồi đóng có chủ đích khi ứng dụng dừng.

bootstrap.servers chỉ là danh sách điểm đầu để tìm cluster, không cần chứa mọi broker. Sách khuyên khai báo ít nhất hai địa chỉ để một broker bootstrap hỏng không chặn toàn bộ kết nối ban đầu. Producer cũng cần key.serializer và value.serializer để chuyển kiểu ứng dụng thành byte; hai cấu hình này vẫn bắt buộc khi record không có key. Chọn kiểu generic trong Java phải khớp với serializer tương ứng.

## 5. Serializer biến kiểu chương trình thành định dạng dữ liệu

Broker không hiểu đối tượng Customer hay struct Order của ứng dụng; nó lưu byte. Serializer xác định byte nào đại diện cho key và value. Consumer phải giải mã cùng định dạng. Vì vậy serializer là một phần của hợp đồng dữ liệu giữa các hệ thống, chứ không chỉ là tiện ích để hàm send chấp nhận object.

Với kiểu phổ biến, Kafka Java có serializer dựng sẵn như ByteArraySerializer, StringSerializer và IntegerSerializer. Nếu chỉ gửi value, vẫn phải khai báo serializer cho key; có thể dùng VoidSerializer cho key không tồn tại.

Ví dụ trong sách tự mã hóa `Customer` thành chuỗi byte: 4 byte cho `customerID`, 4 byte cho độ dài tên tính theo byte UTF-8, rồi đến N byte của tên. Một đối tượng `Customer` null được mã hóa thành null; nếu chỉ `customerName` null, độ dài tên là 0. Cách biểu diễn sau làm tên null và chuỗi rỗng cùng thành độ dài 0, nên consumer không thể phân biệt hai trạng thái nếu format không bổ sung quy ước khác.

Định dạng này chỉ hoạt động khi mọi consumer hiểu cùng thứ tự trường, độ rộng, byte order, cách biểu diễn null và quy tắc nâng phiên bản. Đổi ID từ `int` sang `long` hoặc thêm `startDate` có thể khiến reader cũ diễn giải sai byte; tìm lỗi cũng khó vì phải so các mảng byte thô. Nhiều nhóm còn phải triển khai thay đổi đồng bộ. Vì vậy sách khuyên dùng thư viện serialization có sẵn như JSON, Avro, Thrift hoặc Protobuf thay vì duy trì một wire format tự chế. Dù dùng format nào, schema và quy tắc tương thích vẫn là hợp đồng dữ liệu cần quản lý.

## 6. Ba cách gửi khác nhau ở cách nhận lỗi
Fire-and-forget gọi `send()` rồi bỏ qua Future và callback. Cách này đơn giản nhưng lỗi gửi bất đồng bộ có thể không tới được logic ứng dụng; chỉ dùng khi hậu quả mất record được chấp nhận và có cách quan sát phù hợp.

Gửi đồng bộ gọi `send(record).get()` để chờ kết quả trước record tiếp theo. Khi thành công, ứng dụng nhận `RecordMetadata` để biết record vào partition và offset nào; nếu gửi thất bại, lời gọi chờ ném exception. Thread bị giữ trong thời gian round-trip, thường không làm việc khác trong lúc đó. Sách minh họa chi phí bằng round-trip khoảng 10 ms: gửi tuần tự 100 record đã có thể tốn gần một giây chỉ để chờ phản hồi, chưa tính công việc khác. Đây là phép tính minh họa, không phải benchmark. Gửi đồng bộ hữu ích khi bước kế tiếp thật sự cần kết quả ngay, nhưng vòng lặp gửi từng record sẽ giữ thread rảnh tay chờ broker và thường làm giảm cơ hội gom batch.

Gửi bất đồng bộ gọi `send()` kèm callback hoặc giữ Future để nhận kết quả sau. Ví dụ trong sách dùng callback để tiếp tục gửi trong lúc các lần trước đang chờ broker. Với cùng giả định round-trip 10 ms, cách này tránh bắt ứng dụng chờ xong từng record rồi mới gửi record tiếp theo. Producer vẫn cần một kết quả cuối cho mỗi record; asynchronous cho phép công việc chồng lấp, chứ không biến lỗi thành thành công hay bảo đảm mọi record được ghi. Ứng dụng cần thiết kế rõ nơi ghi nhận thành công, xử lý lỗi và bảo đảm shutdown không bỏ kết quả đang chờ.

## 7. Kết quả bất đồng bộ cần được xử lý thật
Khi broker xác nhận record, callback nhận `RecordMetadata`; khi lần gửi kết thúc bằng lỗi, callback nhận exception thay cho metadata hợp lệ. Ví dụ Java trong sách cài đặt `onCompletion(metadata, exception)` rồi kiểm tra exception trước khi ghi nhận kết quả. Hãy giữ cả hai nhánh: callback thành công cho biết topic, partition và offset; callback lỗi cho biết producer không nhận được thành công cuối cùng theo cấu hình và deadline hiện tại. Điều đó chưa tự chứng minh record chắc chắn không tồn tại nếu response bị mất.

Sách ấn bản thứ hai mô tả callback chạy trên luồng chính của producer và theo thứ tự gửi cho các record cùng partition; từ đó sách cảnh báo callback chậm có thể chặn việc gửi record khác. Đây là mô tả theo phiên bản của sách. Kafka Java 4.4 ghi rằng callback thường chạy trên luồng I/O nền; vì vậy không nên dựa vào giả định thread hay thứ tự của sách khi chuyển sang client hiện hành. Lời khuyên giữ callback ngắn vẫn đúng: thao tác blocking có thể cản trở việc xử lý các phản hồi khác. Nếu cần ghi database, gọi API hay làm retry nghiệp vụ, hãy chuyển việc đó sang một đường xử lý riêng có kiểm soát.

## 8. Lỗi có thể xảy ra trước khi record được xếp hàng

Một lỗi serialization, cấu hình sai, metadata chưa có hoặc producer hết buffer có thể xuất hiện ngay trong quá trình gọi send. Ví dụ trong sách nêu SerializationException, BufferExhaustedException hoặc TimeoutException khi buffer cạn, và InterruptedException nếu thread gửi bị ngắt. Lỗi khác chỉ biết được khi broker phản hồi hoặc hết thời gian chờ. Vì vậy chỉ bọc lệnh send bằng try/catch chưa đủ để phát hiện mọi thất bại: phải kiểm tra Future, callback hoặc cơ chế delivery report của client.

Phân biệt lỗi dữ liệu với lỗi tạm thời. Payload quá lớn, key sai định dạng hoặc quyền bị từ chối thường không tự hết khi gửi lại. Broker mất leader hoặc mạng chập chờn có thể phục hồi. Nếu ứng dụng retry mọi exception vô hạn, một lỗi cố định có thể biến thành hàng đợi không giới hạn và lặp lại mãi.

## 9. Đóng producer để giải phóng và hoàn tất công việc

Producer quản lý thread, buffer, kết nối và request đang bay. Java client nên được đóng khi ứng dụng dừng để flush các record đang chờ và giải phóng tài nguyên. Nếu đóng đột ngột hoặc kết thúc process trước khi buffer được gửi, ứng dụng có thể mất những record chưa có kết quả cuối cùng.

Shutdown cũng cần deadline. Nếu chờ vô hạn, tiến trình có thể không dừng; nếu chờ quá ngắn, record đang gửi có thể chưa xong. Hãy nối thời gian chờ đóng producer với shutdown budget của ứng dụng và chính sách xử lý record chưa xác nhận.

## 10. Buffer tạo backpressure khi producer nhanh hơn broker
Producer giữ record trong bộ nhớ trước khi gửi. Nếu ứng dụng tạo dữ liệu nhanh hơn broker tiếp nhận trong thời gian ngắn, buffer hấp thụ phần chênh lệch. Nếu tốc độ đầu vào tiếp tục cao hơn tốc độ đầu ra, buffer cuối cùng đầy; các lần gửi tiếp theo phải đợi buffer trống hoặc hết `max.block.ms` rồi thất bại.

Tăng buffer chỉ giúp chịu một đợt burst dài hơn, không sửa được tình trạng mất cân bằng kéo dài. Khi producer gửi vượt khả năng broker, backlog tăng đồng thời tăng memory pressure và latency. Nếu buffer đầy, lần gọi `send()` mới có thể phải đợi chỗ trống đến hết `max.block.ms` rồi ném `TimeoutException`; những record đã được xếp vào batch có thể vượt quá `delivery.timeout.ms` và nhận `TimeoutException` qua callback. Đây là hai thời điểm khác nhau: một lỗi xảy ra trước khi lần gọi `send()` nhận được chỗ trong buffer, lỗi kia xảy ra sau khi record đã được nhận vào producer nhưng chưa hoàn tất delivery. Cần đo input rate, broker throughput, queueing time và lỗi buffer, rồi điều chỉnh tải, số partition, broker capacity hoặc quota.

Quota giải quyết một vấn đề khác với buffer: broker dùng quota để ngăn một nhóm client chiếm quá nhiều mạng hoặc thời gian xử lý, còn buffer chỉ hấp thụ chênh lệch tạm thời giữa tốc độ ứng dụng và tốc độ gửi. Sách chia quota thành ba loại, thuộc hai nhóm cơ chế: giới hạn tốc độ byte khi produce hoặc consume, và giới hạn thời gian broker dành cho request.

| Quota | Đo gì? | Tác dụng |
| --- | --- | --- |
| `producer_byte_rate` | Byte ghi mỗi giây | Hạn chế một nhóm producer chiếm băng thông ghi |
| `consumer_byte_rate` | Byte đọc mỗi giây | Hạn chế một nhóm consumer chiếm băng thông đọc |
| `request_percentage` | Phần trăm thời gian dùng các network và I/O thread của broker | Hạn chế nhóm gửi quá nhiều request hoặc làm broker tốn nhiều thời gian xử lý |

Quota được gắn theo `client.id`, user principal hoặc cặp user-client. Các instance cùng nhóm chia sẻ cùng quota; giới hạn byte được tính trên từng broker, nên không phải một hạn mức tổng duy nhất cho toàn cluster. Trong cluster bảo mật, user principal thường đại diện cho user đã xác thực; với client chưa xác thực, broker có thể gom nhóm qua `PrincipalBuilder` đã cấu hình. `client.id` vẫn chỉ là tên logic do ứng dụng khai báo, không phải thông tin đăng nhập.

Khi vượt ngưỡng, broker tính thời gian cần trì hoãn rồi trả response có thời gian throttle; broker tạm ngừng xử lý thêm request trên connection trong khoảng đó, còn client Kafka cũng chờ trước khi gửi tiếp. Throttle làm chậm client thay vì biến mọi request vượt mức thành lỗi ngay. Nhưng nếu ứng dụng phía trên vẫn tạo record liên tục, producer buffer vẫn đầy dần; quota không tự tạo backpressure xuyên suốt toàn bộ ứng dụng.

Ví dụ dưới đây đặt quota produce 2 MiB/s cho nhóm `client.id` tên `checkout-api` bằng công cụ Kafka 4.4:

```sh
bin/kafka-configs.sh --bootstrap-server broker:9092 --alter \\
  --add-config 'producer_byte_rate=2097152' \\
  --entity-type clients --entity-name checkout-api
```

Giá trị `2097152` là byte mỗi giây. Mọi producer cùng `client.id` này chia sẻ quota tương ứng trên từng broker. Kafka 4.4 mặc định cho client quota không giới hạn; operator có thể đặt quota theo user, `client.id`, cặp user-client hoặc nhóm mặc định. Cấu hình khớp cụ thể hơn sẽ được ưu tiên. Sách minh họa cách đặt quota mặc định trong file broker bằng `quota.producer.default=2M`, rồi ghi đè cho từng client bằng `quota.producer.override="clientA:4M,clientB:10M"`; cách cấu hình trong file là tĩnh và cần restart broker. Với Kafka 4.4, ví dụ `producer_byte_rate` phía trên dùng cấu hình quota động qua `kafka-configs.sh` hoặc Admin API, không cần restart toàn bộ broker.

Để tìm nguyên nhân bị chậm, đối chiếu throughput với metric broker `throttle-time` và metric producer `produce-throttle-time-avg`/`produce-throttle-time-max`; phía consumer có `fetch-throttle-time-avg`/`fetch-throttle-time-max`. Nếu throttle tăng cùng `record-queue-time-avg`, producer đang bị giới hạn phía broker và hàng đợi cục bộ cũng đang tích tụ.

`client.id` là tên logic producer gửi kèm request để broker phân biệt ứng dụng trong log và theo dõi hoạt động; nên đặt tên dễ nhận ra như tên service hoặc workload. Nó giúp ta tìm request ngoài địa chỉ IP/port, nhưng không phải thông tin xác thực. Giá trị nên nhất quán với cách đội vận hành đặt quota và đọc metric.

## 11. Batch được gom riêng theo topic-partition

Producer không gom mọi record vào một túi chung. Mỗi topic-partition có batch riêng vì broker lưu và sắp thứ tự từng partition. Record cùng partition có thể chia sẻ chi phí request; record sang partition khác cần nằm trong batch khác. Một request gửi tới broker có thể chứa nhiều batch, mỗi batch tương ứng một partition mà broker đó đang dẫn đầu.

Điều này nối partitioning với batching. Một key nóng dồn nhiều record vào một partition có thể tạo batch lớn và broker partition đó quá tải, trong khi partition khác còn rảnh. Ngược lại, quá nhiều partition với lưu lượng thưa làm mỗi batch khó đầy và producer phải giữ nhiều bộ đệm riêng.

## 12. batch.size là giới hạn byte cho một batch, không phải số record

Trong Kafka Java, batch.size đặt kích thước mặc định theo byte cho batch của mỗi partition. Batch gửi đi có thể chưa đầy; producer không phải đợi tới khi đủ byte mới được gửi. Nếu batch đầy, nó có thể gửi sớm. Một batch quá nhỏ làm request xuất hiện thường xuyên hơn; batch quá lớn tăng lượng memory dự trù cho các partition đang hoạt động.

Kafka 4.4 tài liệu hóa batch.size mặc định 16 KiB. Đây là default của Java client ở phiên bản đó, không phải bảo đảm rằng mỗi batch sẽ có đúng 16 KiB dữ liệu. Kích thước thực tế còn phụ thuộc lưu lượng, key-to-partition mapping, linger, kích thước record và phản hồi của broker.

## 13. linger.ms cho producer cơ hội gom thêm record

Khi batch chưa đầy, linger.ms cho producer đợi tối đa một khoảng ngắn để record tiếp theo có thể vào cùng batch. Nếu đủ batch trước thời điểm đó, producer gửi sớm. Nếu lưu lượng thấp, record mới nhất có thể chờ gần hết khoảng linger rồi mới được gửi.

Kafka 4.4 đặt linger.ms mặc định 5 ms; giá trị mặc định đổi từ 0 lên 5 ở Kafka 4.0. Thêm thời gian chờ có thể giảm số request và overhead, nhưng khi không có tải tới thêm, nó thêm độ trễ cho record. Ở tải cao, batch vẫn có thể đầy trước khi hết linger, nên tác động khác với một record lẻ gửi giữa lúc rảnh.

## 14. Batching giảm overhead nhưng không tạo throughput vô hạn

Mỗi request có chi phí protocol, xử lý network và xử lý broker. Gom nhiều record vào batch làm chi phí đó được chia sẻ, thường cải thiện thông lượng và giảm số request trên cùng lưu lượng. Nhưng batching không làm CPU, disk hay network nhanh hơn giới hạn phần cứng; nếu điểm nghẽn nằm ở serialization hoặc một partition nóng, batch lớn có thể không giải quyết đúng nút thắt.

Đo latency theo percentile, request rate, batch size thực tế, CPU, network và broker load. Nếu chỉ nhìn throughput tổng thể, ta có thể bỏ qua một key bị dồn vào một partition hoặc record cuối batch phải chờ linger. Một cấu hình tốt phải phù hợp với mục tiêu latency và phân bố thực tế của sự kiện.

## 15. Compression áp dụng lên batch

Kafka producer nén record batch bằng none, gzip, snappy, lz4 hoặc zstd trong Kafka 4.4. Nén theo batch thường hiệu quả hơn nén từng record riêng vì nhiều record có thể lặp lại trường và chuỗi giống nhau. Batch lớn hơn có thể cải thiện compression ratio, do đó giảm byte gửi qua mạng và byte lưu ở broker.

Đổi lại, nén dùng CPU và có thể tăng thời gian trước khi gửi. Sách gợi ý Snappy khi muốn giảm chi phí CPU mà vẫn có hiệu năng tốt, còn gzip khi cần tỷ lệ nén cao hơn và chấp nhận tốn thêm CPU/thời gian. Đây là gợi ý theo bối cảnh xuất bản của sách, không phải lựa chọn thắng trên mọi workload. Hãy benchmark codec trên dữ liệu thật: log văn bản, JSON lặp trường và payload đã nén trước đó cho kết quả khác nhau. Nếu payload gần như không nén được, CPU bỏ ra có thể không đáng. Ghi rõ codec, mức nén nếu có, dữ liệu thử, batch size và vị trí đo byte.

## 16. Request và batch là hai lớp khác nhau

batch.size giới hạn mục tiêu gom record cho một partition. max.request.size giới hạn kích thước request producer gửi và cũng giới hạn hiệu quả kích thước batch chưa nén tối đa. Broker có giới hạn riêng cho record batch nhận được; topic cũng có thể override giới hạn. Consumer lại có giới hạn fetch riêng để đọc batch lớn. send.buffer.bytes và receive.buffer.bytes đặt TCP socket buffer; để giá trị -1 thì hệ điều hành dùng mặc định. Tăng socket buffer chỉ đáng cân nhắc khi link có bandwidth-delay product lớn, chẳng hạn kết nối liên vùng có latency cao; đo mạng trước khi chỉnh.

Ví dụ trong sách dùng `max.request.size` 1 MiB: producer có thể gửi một message tối đa khoảng 1 MiB, hoặc gom khoảng 1.024 message cỡ 1 KiB vào một request. Đây là minh họa theo giới hạn của phiên bản sách; Kafka Java 4.4 cũng tài liệu hóa mặc định 1 MiB, nhưng broker vẫn có giới hạn riêng cho batch lớn nhất. Một request chứa nhiều batch, còn `max.request.size` cũng giới hạn hiệu quả kích thước batch chưa nén lớn nhất, nên không thể chỉ tăng `batch.size` để bỏ qua các giới hạn còn lại.

Vì thế một record gửi thành công qua producer không chỉ phụ thuộc một config. Kiểm tra producer, topic, broker và consumer cùng lúc, gồm cả overhead serialization, header và compression. Kafka có cơ chế cho phép consumer tiến triển với batch đầu tiên vượt fetch limit trong một số điều kiện; đừng hiểu fetch limit như một phép cắt payload đơn giản.

## 17. Các timeout quản lý những đoạn thời gian khác nhau
`max.block.ms` giới hạn thời gian lời gọi `send()` có thể chờ metadata hoặc buffer; thời gian chạy serializer hay partitioner do ứng dụng cung cấp không được tính vào giới hạn chờ metadata/buffer này. `request.timeout.ms` giới hạn thời gian đợi phản hồi cho một request. `delivery.timeout.ms` giới hạn tổng thời gian record chờ batch, gửi, retry và được broker phản hồi sau khi `send()` đã trả về thành công.

Hình 3-2 chia timeline thành hai khoảng: từ lúc gọi `send()` tới lúc lời gọi trả về, rồi từ lúc `send()` trả về thành công tới callback báo kết quả. Ở khoảng đầu, `max.block.ms` giới hạn việc chờ metadata hoặc chỗ trong buffer; sau khi record vào đường gửi, `linger.ms` có thể giữ record để gom batch, `request.timeout.ms` giới hạn một lần đợi response, còn `retry.backoff.ms` tạo khoảng nghỉ giữa các lần thử. Hình của sách trình bày quan hệ minh họa `delivery.timeout.ms ≥ linger.ms + retry.backoff.ms + request.timeout.ms`. Tài liệu cấu hình Kafka 4.4 quy định cận dưới chính thức là `request.timeout.ms + linger.ms`; không nên áp công thức trong hình như một quy tắc chung cho mọi phiên bản.

Không cộng các timeout như thể chúng là ba lần retry độc lập. Chúng bao quanh các phần khác nhau của cùng một đường đi. Trong Kafka 4.4, `delivery.timeout.ms` mặc định 120 giây và `max.block.ms` 60 giây. Hãy đặt deadline dựa trên mục tiêu của request và thời gian cluster phục hồi, rồi bảo đảm timeout của ứng dụng bên ngoài không ngắn hơn một cách bất ngờ.

## 18. Retry xử lý lỗi tạm thời; idempotence xử lý trùng do retry

Khi broker chuyển leader hoặc mạng tạm đứt, producer có thể tự gửi lại record. Retry tăng khả năng hoàn tất, nhưng nếu broker đã ghi record mà response bị mất, lần retry có thể tạo bản ghi trùng nếu producer không có cơ chế idempotence. Retry cũng có thể làm đảo thứ tự giữa các batch đang bay nếu batch trước thất bại, batch sau thành công rồi batch trước mới được ghi lại.

Kafka Java 4.4 bật idempotence mặc định khi không có cấu hình xung đột. Cơ chế này dùng sequence number để broker nhận ra lần gửi lặp trong một producer session. Nó không tự khử các lần ứng dụng tạo một ProducerRecord mới rồi gửi lại như một nghiệp vụ mới. Exactly-once xuyên suốt ứng dụng còn cần thiết kế consumer, transaction hoặc idempotency nghiệp vụ phù hợp.

## 19. Acknowledgement nối producer với độ bền của topic
Producer chỉ biết thành công theo điều kiện `acks`. `acks=0` không đợi response; `acks=1` đợi leader; `acks=all` đợi các replica đang ISR theo quy tắc Kafka. Kafka 4.4 Java client mặc định `acks=all` và `idempotence=true`, nhưng mức bảo vệ thực tế còn phụ thuộc replication factor, `min.insync.replicas`, ISR và khả năng còn lại của cluster.

Sách phân biệt độ trễ producer với độ trễ đầu-cuối: trong mô hình replication mà sách mô tả, consumer chưa đọc được record cho tới khi record đã được replication tới các replica đồng bộ, nên `acks` yếu hơn có thể giúp producer nhận phản hồi sớm mà không làm record đến consumer sớm hơn. Hãy xem đây là lập luận theo mô hình và phiên bản của sách, không phải bảo đảm rằng đổi `acks` chẳng bao giờ ảnh hưởng latency người dùng. Consumer visibility còn phụ thuộc trạng thái replication và cấu hình đọc; khi cần biết tác động thật, hãy đo cả thời điểm producer nhận kết quả lẫn thời điểm consumer nhìn thấy record.

Các default cũng đổi theo phiên bản: sách ghi nhận mốc Kafka 3.0 khi Java producer chuyển sang mặc định idempotence và `acks=all` nếu cấu hình tương thích. Tài liệu Java 4.4 vẫn xác nhận các default đó; hãy kiểm tra version client và các cấu hình xung đột thay vì lấy giá trị từ một bản sách làm mặc định hiện hành.

Bài [Replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) phân tích những điều kiện đó. Ở đây chỉ cần nhớ callback thành công là phản hồi theo cấu hình đã chọn; nó không phải cam kết độc lập với topology, trạng thái replica hay consumer processing.

## 20. Số request đang bay ảnh hưởng thứ tự và thông lượng

max.in.flight.requests.per.connection giới hạn số request chưa nhận phản hồi trên một connection. Nhiều request đang bay giúp che latency mạng và tăng throughput. Nhưng nếu tắt idempotence, cho phép retry và gửi nhiều request, batch sau có thể được ghi trước batch trước bị retry.

Với Kafka Java 4.4, idempotence giữ thứ tự với tối đa năm request đang bay và yêu cầu acks=all cùng retry hợp lệ. Đừng hạ số request đang bay về một theo thói quen nếu mục tiêu cần thông lượng; cũng đừng tăng lên mà không hiểu tác động thứ tự. Phải xem yêu cầu thứ tự ở cấp partition và client version.

## 21. Key thường là quyết định về thứ tự và nơi xử lý

Nếu key được đặt và ứng dụng không chỉ rõ partition, partitioner mặc định băm byte của key rồi ánh xạ kết quả vào một partition trong topic. Có thể hình dung bước này là `partition = positiveHash(keyBytes) % partitionCount`; đây là mô hình để hiểu ánh xạ, không phải lời hứa rằng mọi Kafka client dùng cùng thuật toán hash. Các producer cần cùng định tuyến một key nên thống nhất cách serialize key, partitioner và số partition. Với cùng byte key và cùng cấu hình Java mặc định, cùng một key ánh xạ ổn định khi partition count không đổi.

Ví dụ dùng `order-42` làm key giúp các cập nhật của đơn hàng đó vào cùng partition; consumer xử lý partition ấy có thể đọc chúng theo thứ tự trong log. Dùng `customer-17` thay cho order ID gom mọi đơn của khách vào cùng partition, nhưng nếu khách này phát sinh nhiều dữ liệu thì partition đó có thể nóng hơn các partition khác. Chọn key đồng thời quyết định phạm vi thứ tự và cách tải được chia.

Key vì thế là lựa chọn nghiệp vụ, không phải trường trang trí. Nó có thể gom các cập nhật của cùng một thực thể vào một partition để giữ thứ tự trong log; với compacted topic, key còn giúp Kafka nhận ra record nào cùng đại diện cho một thực thể để dọn bản cũ theo chính sách compaction. Trong consumer group, các record của key đó nằm cùng partition nên cùng được giao cho một consumer tại một thời điểm.

Key hash được ánh xạ theo toàn bộ số partition của topic, không chỉ những partition hiện có thể nhận ghi. Nếu partition được chọn đang không khả dụng, producer có thể phải chờ metadata/retry hoặc nhận lỗi; tự chuyển sang partition khác có thể phá tính ổn định của key. Chi tiết thời gian chờ và kết quả lỗi phụ thuộc client, nên đọc nó cùng cơ chế retry ở [bài producer retry và idempotence](/vi/notes/messaging/kafka-producer-errors-retries-and-idempotence/).

Chọn key làm phân phối mất cân bằng có thể tạo hot partition; chọn key khác có thể làm những cập nhật cần tuần tự bị tách ra. Record không có key vẫn có thể được gửi, nhưng không có grouping theo key cho thứ tự hay compaction. Trước khi chốt, xác định đơn vị cần giữ thứ tự, có cần compaction theo thực thể không, và kiểm tra phân bố tần suất key.

## 22. Record không key dùng sticky partition trong Java hiện hành

Khi không chỉ rõ partition và key là null, Kafka Java 4.4 mặc định chọn một partition rồi giữ lựa chọn đó trong lúc batch được gom. Khi batch đạt ngưỡng, producer chuyển sang partition khác. Sticky partition vẫn phân tán record theo thời gian nhưng tránh đổi partition sau từng record, nhờ vậy batch thường có nhiều dữ liệu hơn và producer cần gửi ít request hơn.

Sách mô tả `RoundRobinPartitioner` và `UniformStickyPartitioner` như hai lựa chọn khi muốn phân phối cả record có key. Round-robin chuyển partition sau mỗi record; sticky giữ partition cho tới khi batch đầy. Điểm đánh đổi là các partitioner này không giữ các record cùng key ở chung partition, nên không còn thứ tự theo key hoặc affinity cho compaction. Trong Kafka Java 4.4, mặc định đã sticky cho record không key; `RoundRobinPartitioner` vẫn là lựa chọn tường minh. `UniformStickyPartitioner` bị deprecated từ Kafka 3.3; cấu hình hiện hành để bỏ qua key là dùng partitioner mặc định với `partitioner.ignore.keys=true`. Không nên lấy mô tả partitioner của sách làm default cho phiên bản mới.

## 23. Tăng partition có thể đổi nơi key đi tới

Hash key thường được quy đổi dựa trên số partition hiện tại. Khi số partition đổi, một key có thể ánh xạ sang partition khác; record cũ vẫn ở partition cũ còn record mới đi nơi mới. Dù từng partition giữ thứ tự, toàn bộ lịch sử của một key lúc này nằm ở nhiều partition và consumer không có thứ tự toàn cục tự nhiên giữa chúng.

Sách khuyến nghị tạo topic với đủ partition ngay từ đầu rồi không tăng số lượng; đây là cách đơn giản để giữ ánh xạ mặc định ổn định. Nếu phải mở rộng, nhớ rằng Kafka không chuyển record cũ sang partition mới. Thay đổi này là migration của routing contract, không chỉ là tăng số worker. Đánh giá thứ tự theo key, consumer, state store, replay và batch trước khi thực hiện.

## 24. Partitioner riêng có thể xử lý lệch tải, nhưng thêm trách nhiệm

Một khách hàng lớn có thể tạo hơn 10% lưu lượng. Hash đơn giản có thể dồn toàn bộ sự kiện của khách đó vào một partition, khiến partition này nóng hơn phần còn lại. Partitioner riêng có thể tách nhóm đặc biệt sang partition được dành riêng, đồng thời hash các key khác lên các partition còn lại.

Ví dụ trong sách gọi khách hàng lớn là `Banana`. Với topic có năm partition, ta có thể dành partition 4 cho `Banana`, rồi băm các key khác vào partition 0–3. Khi đó các record của `Banana` vẫn có thứ tự riêng nhưng một partition phải gánh toàn bộ lưu lượng của họ. Cách này chỉ cô lập được hot key; nó không làm một key đơn lẻ chạy song song hơn. Muốn chia chính key đó qua nhiều partition thì phải chấp nhận mất thứ tự tổng thể hoặc tự sắp xếp lại ở tầng ứng dụng.

Mã minh họa có thể tách hai nhánh như sau; đây là thuật toán rút gọn, chưa phải triển khai hoàn chỉnh:

```text
partition(topic, key, keyBytes, cluster):
    partitions = cluster.partitionsFor(topic)
    require partitions.count >= 2
    bananaPartition = partitions.count - 1

    if key is not a String:
        reject the record
    if key == configuredBananaCustomer:
        return bananaPartition
    return positiveHash(keyBytes) % bananaPartition
```

Sách dùng điều kiện `String` và một key được viết cứng trong ví dụ, đồng thời ghi chú rằng có thể truyền tên khách hàng qua `configure()` thay vì hard-code. Một partitioner thật phải đọc cấu hình ở `configure`, dùng `Cluster` để kiểm tra partition của topic, xử lý null key/metadata chưa đủ và luôn trả về index hợp lệ. Trường hợp chỉ có một partition cần quyết định riêng vì không còn partition thường để băm các key khác. Cũng cần kiểm tra thuật toán hash cẩn thận: `Math.abs(Integer.MIN_VALUE)` vẫn âm, nên mã production nên chuyển hash sang miền số không âm một cách an toàn thay vì dùng `abs` trực tiếp.

Mỗi client có thể tải custom partitioner bằng cấu hình `partitioner.class`. Nếu số partition tăng, cách “dành partition cuối” cũng đổi partition dành cho `Banana`; cần cố định ID partition, dùng cấu hình ổn định hoặc thực hiện migration có kiểm soát. Custom partitioner vì vậy trở thành một phần của hợp đồng dữ liệu, cần cùng phiên bản và cấu hình nhất quán ở mọi producer.

## 25. Cùng giao thức Kafka nhưng client khác có default khác

Kafka protocol không buộc mọi client phải dùng cùng cách batching hay phân partition. Kafka Java 4.4 đặt batch.size mặc định 16 KiB và linger.ms 5 ms; key được hash và record không key dùng sticky partition. Tài liệu Go client segmentio/kafka-go mô tả Writer mặc định hướng tới batch 100 message, giới hạn request 1 MiB, flush batch chưa đầy ít nhất mỗi giây và dùng round-robin balancer.

Sách giải thích rằng Kafka có binary wire protocol nên ứng dụng ở C++, Python, Go và ngôn ngữ khác cũng có thể trao đổi record với broker. Các client bên thứ ba không thuộc dự án Apache Kafka và nằm ngoài phần hướng dẫn Java của chương. Dùng cùng giao thức giúp các ngôn ngữ kết nối được với cluster, nhưng không bảo đảm chúng có cùng API, default, cách gom batch hay cách báo kết quả; hãy kiểm tra thư viện và phiên bản cụ thể.

| Điều cần so | Kafka Java 4.4 | segmentio/kafka-go Writer |
| --- | --- | --- |
| Batch size mặc định | 16 KiB cho mỗi partition | mục tiêu 100 message; request tối đa 1 MiB |
| Chờ batch | linger 5 ms | BatchTimeout mặc định 1 giây |
| Chọn partition | key hash; null key sticky | round-robin nếu không đặt balancer |
| Acknowledgement mặc định | all | RequireNone trong Writer |
| Nhận kết quả | Future hoặc callback | WriteMessages đồng bộ mặc định; có Async và Completion |

Đây là đối chiếu hai client cụ thể tại tài liệu đã kiểm tra, không phải quy tắc rằng mọi client Go đều như vậy. Đặc biệt, 100 message không tương đương 16 KiB: nếu record lớn, số byte mỗi batch khác hẳn. Kafka-go Writer mặc định round-robin kể cả khi record có key; nếu cần hành vi hash key tương thích với Java, thư viện cung cấp Murmur2Balancer để cấu hình riêng. Default RequireNone cũng có nghĩa Writer không đợi acknowledgement từ replica; cần đổi nó nếu yêu cầu độ bền của ứng dụng cần mức xác nhận khác. Khi WriteMessages chạy đồng bộ và batch size lớn hơn một, lời gọi có thể đợi đến khi batch đủ hoặc BatchTimeout hết; số record cần gom được tính riêng theo partition, nên balancer cũng ảnh hưởng thời điểm flush.

Khi đổi ngôn ngữ hoặc thư viện, hãy ghi rõ tên client, version, defaults và cách đo lại throughput/latency thay vì sao chép số cấu hình Java.

## 26. Avro giải quyết một phần bài toán đổi schema

Avro là định dạng serialization không phụ thuộc ngôn ngữ: schema thường được viết bằng JSON, còn record thường được mã hóa thành byte nhị phân. Một schema mô tả cách writer mã hóa record; reader có thể mong một schema khác. Avro cần writer schema để biết dữ liệu byte ban đầu có những field nào, rồi dùng reader schema để tạo object mà ứng dụng hiện tại cần. Khi hai schema khác nhau, Avro so field theo tên và áp dụng quy tắc resolution thay vì đoán cấu trúc từ byte.

Xét Customer phiên bản cũ có `id`, `name` và `faxNumber`; `faxNumber` là union `null|string` với default `null`. Phiên bản mới bỏ `faxNumber` và thêm `email`, cũng cho phép null với default null. Nếu reader cũ gặp record mới, nó không thấy `faxNumber` nên dùng default null; field `email` dư với schema cũ thì bị bỏ qua. Nếu reader mới đọc record cũ, writer không ghi `email`, nên reader dùng default null. Hai chiều này có thể đọc được trong ví dụ vì field được thêm/bỏ có quy tắc default phù hợp.

Default thuộc reader schema: nó lấp field mà writer không ghi; nó không sửa record đã lưu. Vì vậy ứng dụng mới vẫn phải chấp nhận `email == null` khi đọc dữ liệu cũ, và ứng dụng cũ có thể thấy `faxNumber == null` trên record mới. Tương thích schema tránh lỗi giải mã trong trường hợp này, nhưng không tự bảo toàn ý nghĩa nghiệp vụ hay làm cho giá trị mới xuất hiện trong dữ liệu lịch sử.

## 27. Schema Registry lưu schema và giúp client tìm writer schema

Nhúng toàn bộ schema vào mỗi record có thể làm kích thước record tăng hơn gấp đôi. Sách dùng Schema Registry để lưu schema riêng và đặt schema ID cùng record: producer serializer đăng ký hoặc tra schema, còn consumer lấy writer schema tương ứng với ID rồi giải mã theo reader schema của ứng dụng. Cách lưu ID cụ thể phụ thuộc serializer và wire format.

Trong wire format mặc định của Confluent hiện hành, payload bắt đầu bằng một byte phiên bản, tiếp theo là schema ID 4 byte, rồi đến dữ liệu Avro nhị phân. Đây là quy ước Confluent, không phải định dạng record do Kafka core bắt buộc. Từ Confluent Platform 8.1.1, có thể cấu hình schema GUID 16 byte trong header thay cho ID trong payload; thay đổi này cần rollout client theo đúng thứ tự và không nên giả định mọi client đều dùng chung format.

Schema Registry là dịch vụ riêng, không nằm trong Apache Kafka core. Broker vẫn lưu key/value dưới dạng byte; serializer và deserializer phối hợp với Registry để đăng ký, tra schema và giải mã. Vì thế Registry thêm dependency về khả dụng, quyền truy cập, cache, subject và chính sách phiên bản. Nếu dùng Java, ví dụ trong sách tạo lớp Avro từ schema bằng `avro-tools` hoặc Maven plugin; `KafkaAvroSerializer` nhận object Avro được sinh ra, không tự biến một POJO bất kỳ thành Avro. Khi muốn tạo record linh hoạt theo map, có thể dùng `GenericRecord` và truyền schema tường minh. Serializer này cũng hỗ trợ primitive như `String`.

## 28. Compatibility phải gắn với thứ tự rollout

Backward compatibility hỏi reader dùng schema mới có đọc được dữ liệu viết theo schema cũ không. Forward compatibility hỏi reader cũ có đọc được dữ liệu viết theo schema mới không. Full yêu cầu cả hai hướng. Transitive yêu cầu kiểm tra với mọi phiên bản trước đó, thay vì chỉ phiên bản gần nhất. Với Avro, tên field, union, kiểu dữ liệu và default đều ảnh hưởng kết quả; tên chế độ giống nhau giữa các registry không có nghĩa quy tắc hoàn toàn giống nhau.

Ví dụ fax sang email có thể tương thích cả hai chiều ở mức giải mã khi field được thêm/bỏ đều có default null. Nhưng dữ liệu cũ vẫn không có email, và consumer cũ không biết ý nghĩa của email. Nếu dùng Schema Registry của Confluent, mặc định hiện hành là `BACKWARD` không transitive: schema mới được kiểm tra với phiên bản gần nhất. Các chế độ `*_TRANSITIVE` kiểm tra cả những phiên bản cũ hơn; đây là chính sách riêng của Confluent, không phải default chung của Kafka hay mọi registry.

Compatibility còn quyết định thứ tự triển khai. Với backward compatibility, hãy nâng consumer lên schema mới trước khi producer bắt đầu ghi schema mới; consumer cũ không được bảo đảm đọc record mới. Với forward compatibility, producer mới cần chạy trước, rồi chỉ nâng consumer sau khi dữ liệu cũ không còn phải đọc. Full compatibility cho phép nâng hai bên độc lập giữa các phiên bản liền kề, nhưng chỉ khi chính sách thật sự áp dụng cho dữ liệu và client đang chạy.

Registry chấp nhận schema không chứng minh logic ứng dụng đúng. Kiểm tra compatibility không thể biết `email` có thay thế đúng ý nghĩa của `faxNumber` hay không, liệu code có xử lý null, hay toàn bộ dữ liệu lưu lâu trong topic có còn đọc được. Hãy kiểm tra schema theo đúng chiều rollout, chạy consumer với dữ liệu lịch sử, và lên kế hoạch migration/topic mới nếu thay đổi phá tương thích.

## 29. Headers thêm metadata mà không đổi value

Header là danh sách có thứ tự gồm cặp key dạng chuỗi và value dạng byte. Chẳng hạn record `customer-17 → France` vẫn giữ key và value đó, nhưng ta có thể thêm `trace-id` để một công cụ trung gian tìm luồng request mà không cần giải mã payload:

```java
ProducerRecord<String, String> record =
    new ProducerRecord<>("customer-country", "customer-17", "France");
record.headers().add("trace-id", "trace-84".getBytes(StandardCharsets.UTF_8));
```

Đoạn code lược import `StandardCharsets` để tập trung vào cấu trúc record. Header không làm thay đổi key/value hay schema của chúng; nó thêm metadata bên cạnh record. Vì giá trị là byte, producer và consumer phải thống nhất encoding như UTF-8. Kafka giữ thứ tự header và cho phép nhiều header cùng tên; consumer cần chọn rõ đọc tất cả hay chỉ lấy giá trị cuối. Các hệ thống tracing, lineage, routing, envelope version hoặc phân loại dữ liệu thường dùng kiểu metadata này.

Nếu router quyết định hành động dựa trên header, producer và consumer phải thống nhất tên, encoding và ý nghĩa. Pipeline trung gian hoặc công cụ export có thể bỏ qua header; dữ liệu cần thiết để hiểu nghiệp vụ vẫn nên nằm trong hợp đồng chính. Header cũng được gửi và lưu cùng record, vì vậy không nên đặt token hay bí mật vào đó: consumer có quyền đọc record có thể đọc cả metadata này.

## 30. Interceptor là điểm mở rộng trên đường gửi

Một `ProducerInterceptor` là plugin được cấu hình bằng `interceptor.classes`. Vòng đời gửi của nó có hai điểm chính: `onSend(record)` chạy trước serialization và trước khi producer chọn partition nếu record chưa chỉ rõ partition; sau đó producer serialize và gửi record. Khi lần gửi hoàn tất hoặc thất bại trước khi tới broker, `onAcknowledgement(metadata, exception)` nhận kết quả. `configure()` nhận cấu hình lúc khởi tạo, còn `close()` dùng để dọn tài nguyên.

`onSend` có thể trả lại một `ProducerRecord` khác. Nếu nó sửa key, partitioner sẽ dùng key đã sửa; nếu sửa value, dữ liệu được serialize cũng là value mới. Nhiều interceptor chạy theo thứ tự cấu hình và interceptor sau nhận record mà interceptor trước trả về. Vì vậy chuỗi biến đổi có thể làm thay đổi routing và hợp đồng dữ liệu, nhất là khi compaction phụ thuộc key.

Sách minh họa interceptor đếm số record gửi và số acknowledgement trong từng cửa sổ thời gian: giữ bộ đếm nguyên tử, đặt lịch chạy định kỳ bằng `ScheduledExecutorService`, in rồi đặt lại bộ đếm bằng thao tác lấy-và-reset, và tắt scheduler trong `close()`. Cấu hình có thể truyền khoảng cửa sổ riêng qua `configure()`; `kafka-console-producer` cũng có thể nạp interceptor từ JAR trên classpath và file producer config. Đây là ví dụ quan sát hoạt động, không phải metric chuẩn thay thế hệ thống monitoring.

Có một điểm cần sửa khi diễn giải ví dụ: callback acknowledgement được gọi cả khi gửi thành công lẫn khi gửi thất bại. Nếu tăng `numAcked` vô điều kiện như đoạn minh họa trong sách, biến đó thực chất đếm số lần hoàn tất callback, không chỉ số record được broker xác nhận thành công. Muốn đếm thành công, tăng bộ đếm thành công khi `exception == null`, và tăng bộ đếm lỗi ở nhánh ngược lại.

Trong Kafka Java hiện hành, callback interceptor có thể chạy từ nhiều thread; `onAcknowledgement` thường chạy trên background I/O thread và nên kết thúc nhanh. Các phương thức của interceptor nếu ném exception thì Kafka bắt và ghi log thay vì truyền lỗi đó về ứng dụng. Vì thế interceptor không phải nơi để từ chối record hoặc áp quy tắc nghiệp vụ bắt buộc. Nếu interceptor che dữ liệu nhạy cảm mà lỗi bị bỏ qua, record gốc vẫn có thể tiếp tục; không dùng nó làm lớp bảo vệ duy nhất. Hãy giữ plugin ngắn, thread-safe, xác định và dọn scheduler/connection/file trong `close()`.

## 31. Ví dụ: hai key tạo hai batch riêng, đổi batch size theo từng lượt

Giả sử topic có partition 2 và 5. Bốn record 4 KiB mang key order-42 được hash vào partition 2; bốn record 4 KiB mang key user-9 vào partition 5. Producer giữ batch riêng cho hai partition, nên chúng không gộp thành một batch 32 KiB chỉ vì cùng được gửi từ một ứng dụng.

Ở lượt A, đặt batch.size=16 KiB và giữ linger ngắn: mỗi partition có thể gom bốn record 4 KiB trước khi đạt ngưỡng, nếu record overhead không làm thay đổi phép tính gần đúng. Ở lượt B, đổi batch.size=64 KiB rồi phát cùng record với cùng tốc độ: mỗi partition có thể chứa nhiều record hơn trước khi đầy, nhưng nếu tải thấp, linger vẫn có thể gửi batch chưa đầy. batch.size là một cấu hình chung áp dụng cho các partition, không phải một kích thước tùy chọn riêng theo từng key.

Nếu hai partition có leader ở hai broker khác nhau, producer gửi request theo broker đích; nếu chúng cùng một broker, một produce request có thể mang batch của cả hai partition. Đừng kết luận số request chỉ từ số batch. Đo batch size, request count, CPU và latency trong cả hai lượt, giữ nguyên payload, partition count và tốc độ gửi để biết thay đổi đến từ batch size.

## 32. Basic Producer/Consumer microservice gom workflow trong một service

Trong mô hình basic producer-consumer (BPC), service đọc một hay nhiều event stream, áp dụng biến đổi hoặc business logic vừa đủ, rồi phát event đầu ra. Toàn bộ workflow của bounded context nằm trong một ứng dụng nên dễ bắt đầu, đóng gói và triển khai. Các client Kafka có sẵn ở nhiều ngôn ngữ cũng giảm lượng hạ tầng cần dựng ban đầu.

BPC không tự cung cấp mọi năng lực của một stream-processing framework. Thường thiếu event-time scheduling, watermark, materialization tích hợp, changelog cho local state và khả năng scale stateful processing có quản lý. Nếu nghiệp vụ cần những guarantee đó, phải tự xây và vận hành chúng hoặc chọn một framework chuyên dụng.

## 33. Sidecar nối hệ thống cũ với event stream

Một hệ thống cũ có thể khó sửa để phát hoặc nhận event. Sidecar chạy cạnh ứng dụng, đọc các stream sản phẩm hoặc tồn kho rồi upsert vào read model mà frontend đang dùng. Cách này có thể thay một đợt đồng bộ batch theo lịch bằng dữ liệu cập nhật gần thời gian thực mà không phải thay đổi sâu mã nguồn monolith.

Sidecar vẫn cần được kiểm thử cùng service mà nó hỗ trợ và thường thuộc cùng đơn vị triển khai. Nếu sidecar chết hoặc deploy khác nhịp, read model có thể bị cũ; nếu replay stream, upsert phải chịu được record lặp. “Không sửa code hệ cũ” không có nghĩa tích hợp không cần ownership và vận hành.

## 34. Gating phù hợp khi đủ sự kiện quan trọng hơn thứ tự đến

Một nhà xuất bản chỉ in sách khi đã có nội dung, bìa và giá. Những sự kiện đó có thể tới theo thứ tự bất kỳ; điều quan trọng là mỗi thành phần đều đã có. Microservice lưu từng sự kiện vào bảng theo ISBN, rồi sau mỗi lần nhận event kiểm tra xem các thành phần còn lại đã có chưa. Khi đủ, nó phát sự kiện sẵn sàng xuất bản. Một quy trình còn có thể phải chờ điều kiện ngoài các stream, chẳng hạn biên tập viên duyệt bản thảo.

Đây là gating pattern. Dữ liệu trạng thái thường nằm trong kho ngoài để nhiều instance có thể đọc chung và phục hồi sau lỗi. Cần định nghĩa event trùng, cập nhật đến muộn, thay đổi giá sau khi đã phát và thao tác phát output có thể lặp hay không. Không cần event order không đồng nghĩa không cần state consistency; nếu state nằm trong database, hãy xác định guarantee theo giao dịch và failure boundary như bài [ACID](/vi/notes/database/acid/) phân tích.

## 35. BPC phù hợp khi data layer làm phần nặng

Nếu business logic chủ yếu được thực thi trong geospatial database, công cụ tìm kiếm, hệ thống phân loại hoặc model ML, service Kafka có thể chỉ làm lớp nối dữ liệu: nhận event, gọi data layer, rồi phát kết quả. Chẳng hạn, event sản phẩm mới có thể gọi model phân loại sẵn có; event mở ứng dụng có thể kết hợp vị trí người dùng với geospatial database để chọn cửa hàng gần nhất và quảng cáo phù hợp. Khi đó BPC tích hợp các hệ thống mà không cần tự triển khai một framework stream đầy đủ.

Cách này hữu ích khi backend dữ liệu đã sở hữu logic và năng lực cần thiết. Nhưng dependency vẫn ảnh hưởng latency, retry, kết quả trùng và availability của workflow. Đặt timeout, retry và idempotency đúng ranh giới; nếu không, một query chậm có thể giữ consumer bận và tạo backlog.

## 36. Có thể scale xử lý mà không scale state cùng tỷ lệ

Ví dụ trong sách gom event hành vi người dùng thành các phiên 24 giờ để tìm sản phẩm đang được quan tâm, rồi phát kết quả ra output stream. Kho ngoài giữ state tổng hợp theo `userId` và `timestamp`; khi phiên hoàn tất, kết quả được phát và dữ liệu của phiên đó được xóa khỏi kho. Ví dụ này tách rõ lượng event đang cần xử lý với state còn cần truy cập.

Tải event thường cao ban ngày và thấp ban đêm. Lúc ít việc, một processor có thể nhận mọi partition; ban ngày có thể thêm instance để chia tải. Số processor giảm không làm tập user hoặc state tổng hợp cần truy cập co lại.

Kho dữ liệu cũng chịu tải đọc/ghi khi processor tăng lên; với dịch vụ tính phí theo từng thao tác, chi phí có thể tăng theo lượng truy vấn. Cache, partitioning và batch query có thể giảm số lần gọi hoặc phân phối áp lực, nhưng cần đo theo workload. Nếu state đặt cục bộ trong từng instance mà không có cơ chế đồng bộ/phục hồi, việc scale và thay instance có thể làm mất hoặc phân mảnh trạng thái.

## 37. Hybrid BPC giao phần xử lý stream nặng cho framework

Một BPC có thể khởi động job trên stream processor bên ngoài để join các event stream lớn theo key. Framework materialize stream thành bảng, thực hiện join rồi ghi kết quả ra stream trung gian; BPC đọc kết quả đó, cập nhật data store, phục vụ truy vấn request/response hoặc phát event theo workflow của service. Cách này cũng hữu ích khi muốn dùng phép xử lý stream bằng SQL mà client BPC không hỗ trợ trực tiếp.

Mô hình hybrid thêm một ranh giới triển khai và kiểm thử. Client phải tương thích với framework; ngôn ngữ hoặc API có thể không hỗ trợ hết tính năng. Khi service dừng, job bên ngoài cũng cần được dừng đúng cách để tránh tiến trình mồ côi. Debug, rollback và kiểm tra tích hợp phức tạp hơn vì có nhiều thành phần tham gia một workflow.

## 38. Tự kiểm tra: batch lớn hơn giúp latency thế nào?

Ta tăng batch.size từ 16 KiB lên 64 KiB. Throughput sẽ tăng và latency sẽ giảm đúng không?

**Lời giải:** không thể kết luận chỉ từ giá trị cấu hình. Batch lớn có thể giảm request và overhead khi có đủ record cùng partition. Nhưng ở tải thấp, record có thể chờ linger rồi vẫn được gửi trong batch chưa đầy; tăng batch.size không buộc producer chờ đầy batch. CPU nén, memory theo số partition, hot key, broker capacity và latency đuôi cũng ảnh hưởng. Hãy giữ workload cố định, chạy benchmark ở nhiều mức tải và so sánh batch size thực tế, request rate, p95/p99 latency, throughput, CPU và buffer pressure.

## 39. Tự kiểm tra: hai lần gửi có cùng key nhưng tới hai partition

Một service tăng partition count từ 8 lên 12. Một key trước đó được ghi vào partition 3, nhưng sau thay đổi có record mới vào partition khác. Có thể dựa vào Kafka để giữ thứ tự của toàn bộ lịch sử key đó không?

**Lời giải:** Kafka giữ thứ tự trong từng partition, không tạo thứ tự tổng quát giữa partition 3 và partition mới. Sau khi số partition đổi, hash-to-partition mapping có thể đổi; record cũ và mới của cùng key có thể nằm ở hai log khác nhau. Nếu nghiệp vụ cần thứ tự xuyên suốt, cần chiến lược partition cố định, migration hoặc cơ chế sắp thứ tự ở tầng ứng dụng.

## Nguồn và phạm vi

Phần producer từ cơ chế gửi đến batch, compression, giới hạn request, retry, serializer, Avro, Schema Registry, partitioning, headers, interceptors và quotas được đối chiếu trực tiếp với Chương 3, PDF pp.91–134, của *Kafka: The Definitive Guide*, ấn bản thứ hai. R0107 nhận page credit cho pp.107–114; R0115 cho pp.115–122; R0123 cho pp.123–130; R0131 cho pp.131–134. P131–132 được xem trước trong R0123 để khép phần quota, nhưng chỉ được tính một lần trong R0131. Hành vi callback, default, quota, partitioner và header hiện hành được đối chiếu riêng với tài liệu Apache Kafka 4.4; schema evolution và wire format được đối chiếu riêng với tài liệu Apache Avro và Confluent Schema Registry.

Tài liệu đã đối chiếu: [Kafka 4.4 producer configuration](https://kafka.apache.org/44/configuration/producer-configs/), [Kafka 4.4 Partitioner API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/Partitioner.html), [Kafka 4.4 ProducerRecord API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [Kafka 4.4 ProducerInterceptor API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerInterceptor.html), [Kafka 4.4 Headers API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/header/Headers.html), [Kafka 4.4 record format](https://kafka.apache.org/44/implementation/message-format/), [Kafka 4.4 quota design](https://kafka.apache.org/44/design/design/#quotas), [Kafka 4.4 basic operations and quotas](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Kafka 4.4 monitoring](https://kafka.apache.org/44/operations/monitoring/), [Kafka Java 3.7 `UniformStickyPartitioner` deprecation](https://kafka.apache.org/37/javadoc/org/apache/kafka/clients/producer/UniformStickyPartitioner.html), [segmentio/kafka-go Writer](https://pkg.go.dev/github.com/segmentio/kafka-go#Writer), [kafka-go Java compatibility](https://github.com/segmentio/kafka-go#java), [Apache Avro specification](https://avro.apache.org/docs/current/specification/), [Schema Registry schema evolution](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html), [Schema Registry serializers and wire format](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html).

Các con số mặc định là ảnh chụp tài liệu tại ngày 11/11/2026 và gắn với đúng client/version được nêu. Các trace, workload và kết quả trong bài là ví dụ suy luận để học, chưa chạy Kafka cluster hay benchmark.
