---
title: "Queue, pub/sub và durable log: ai nhận message, đọc tới đâu?"
category: "Messaging"
tags: ["messaging", "queue", "pub-sub", "event-log", "kafka", "distributed-systems"]
description: "Theo một record qua queue, pub/sub và log; hiểu cách phân phối, ack, offset, retention, replay, backlog và trạng thái của subscriber khác nhau ra sao."
updated: 2026-11-26
translationKey: "messaging/queues-pubsub-and-durable-logs"
draft: false
---

Một dịch vụ phát `PaymentCaptured`. Billing cần lưu kết quả, Analytics cần tính doanh thu, còn Notification cần gửi biên nhận. Nếu chỉ nối producer trực tiếp tới một consumer, thêm người nhận mới sẽ buộc producer biết thêm một địa chỉ và một cách xử lý lỗi. Hệ thống messaging tách người gửi khỏi người nhận, nhưng chữ “broker” không nói hết message sẽ được chia, lưu, giao lại hay xóa như thế nào.

Bài này theo cùng một record qua ba cách dùng: queue chia việc cho worker, pub/sub phát độc lập tới từng subscription, và durable log giữ record để consumer tự quản lý vị trí đọc. Ta sẽ phân biệt acknowledgement với offset, retention với replay, và fan-out với load balancing. Các bài tiếp theo sẽ đi sâu Kafka, CDC, event-time, stream joins và fault tolerance; ở đây ta dựng nền tảng để hiểu mỗi cơ chế trước.

Nếu cần phân biệt command và event trước khi chọn cách truyền, đọc [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/). Phần ghi database cùng ý định phát event nằm trong [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/); case study [thiết kế backend đặt hàng](/vi/notes/system-design/backend-design-case-study/) cho thấy broker là một lựa chọn kiến trúc có chi phí chứ không phải mặc định.

## 1. Stream là dữ liệu xuất hiện dần theo thời gian

Batch job thường nhận một tập input có điểm kết thúc: đọc hết file, tính toán rồi ghi output. Stream processor nhận dữ liệu từng phần trong khi dữ liệu mới vẫn tiếp tục xuất hiện. Một luồng hoạt động người dùng, thay đổi database hay số đo cảm biến có thể không có “record cuối cùng” để kết luận tập dữ liệu đã hoàn tất.

Trong ngữ cảnh này, một **event** là một dữ kiện nhỏ, độc lập và bất biến về việc đã xảy ra, thường kèm timestamp cho biết thời điểm theo đồng hồ. Ví dụ có thể là người dùng mở một trang, một giao dịch mua hàng, số đo cảm biến hoặc một dòng trong web-server log. Producer tạo event; một hoặc nhiều consumer có thể đọc nó để cập nhật hệ thống của mình.

Event có thể được mã hóa thành chuỗi text, JSON hoặc dạng nhị phân. Ta có thể nối nó vào file, ghi vào bảng quan hệ hoặc document database, hay gửi qua network. Định dạng chỉ cho biết cách biểu diễn byte; contract vẫn cần nói event có nghĩa gì, field nào bắt buộc và consumer xử lý ra sao.

Nếu producer ghi event vào file hoặc database, consumer có thể định kỳ poll để tìm phần mới. Cách này đủ cho một batch chạy mỗi ngày; khi cần độ trễ thấp, poll thường xuyên nhưng không có dữ liệu mới sẽ tạo nhiều request tốn kém. Notification hoặc messaging system chủ động báo khi có event mới giúp tránh vòng poll rỗng. Database trigger có thể phản ứng với thay đổi, nhưng trong nhiều hệ thống chúng bị giới hạn; vì vậy notification thường do một hệ messaging chuyên dụng đảm nhận.

Vì dữ liệu đến liên tục, người nhận cần một cách biết khi nào có dữ liệu mới, theo dõi phần đã xử lý và xử lý lúc mình chậm hoặc tạm ngừng. Queue, pub/sub và log là những cách khác nhau để cung cấp các cơ chế ấy. Chúng không tự quyết định business meaning; contract của message vẫn phải rõ.

## 2. Point-to-point khiến mỗi consumer thành một kết nối riêng

Giả sử Order Service gửi event bằng HTTP trực tiếp cho Billing. Khi thêm Analytics và Notification, producer phải biết thêm endpoint, timeout, retry, credential và điều gì xảy ra nếu từng bên offline. Nếu gửi lần lượt, một consumer chậm có thể kéo chậm luồng chính; nếu gửi song song, producer phải xử lý nhiều kết quả khác nhau.

Pub/sub đặt một ranh giới trung gian: producer công bố message theo một loại dữ liệu; consumer đăng ký nhận loại dữ liệu mình cần. Producer không cần biết có bao nhiêu consumer. Đổi lại, broker trở thành một thành phần phải lưu, phân phối, giới hạn tải và quan sát.

## 3. Queue chia công việc giữa các worker

Trong work queue, nhiều worker cùng phục vụ một hàng đợi. Mỗi message được giao cho một worker tại một thời điểm xử lý; các worker cùng chia workload thay vì mỗi worker nhận một bản sao.

```text
producer → queue → worker A hoặc worker B
```

Kiểu này phù hợp khi mỗi công việc chỉ cần được một worker thực hiện, chẳng hạn gửi một email hoặc tạo một thumbnail. Nếu worker xử lý xong rồi xác nhận message, broker có thể bỏ nó khỏi queue. Consumer khác cùng queue không cần nhận lại công việc đã hoàn thành.

## 4. Pub/sub phát message tới các subscriber độc lập

Trong fan-out, mỗi subscription có luồng tiêu thụ riêng. Nếu một event có ba subscription — Billing, Analytics và Notification — cả ba đều có thể nhận cùng một fact. Một subscription chậm không nên làm consumer ở subscription khác mất vị trí đọc.

```text
producer → topic/event stream
                  ├─ subscription Billing
                  ├─ subscription Analytics
                  └─ subscription Notification
```

Mỗi subscription có thể có nhiều process worker ở bên trong để chia việc. Vì vậy “một event tới mọi subscription” và “một message được chia cho một worker trong subscription” có thể cùng tồn tại: fan-out diễn ra giữa các subscription, load balancing diễn ra bên trong mỗi nhóm.

## 5. Fan-out không giống load balancing

Hai mô hình giải quyết hai bài toán khác nhau:

| Câu hỏi | Load balancing trong một nhóm | Fan-out giữa các nhóm |
|---|---|---|
| Ai nhận một message? | Một worker trong nhóm | Mỗi subscription độc lập nhận bản đọc của message |
| Mục đích | Chia tải xử lý một loại công việc | Cho nhiều ứng dụng dùng cùng nguồn dữ liệu |
| Consumer state | Nhóm chia tiến độ theo cơ chế broker | Mỗi subscription giữ tiến độ riêng |
| Ví dụ | 4 worker gửi email cùng đọc queue `email-jobs` | Billing và Analytics đều đọc `PaymentCaptured` |

Nếu vô tình đặt Billing và Analytics vào cùng một consumer group/queue, chúng có thể chia nhau record: một record được Billing nhận thì Analytics không thấy nó. Muốn cả hai hệ thống xử lý cùng fact, chúng cần các subscription độc lập.

## 6. Acknowledgement là xác nhận xử lý một message của queue

Queue broker thường cần biết worker đã xử lý message hay chưa. Consumer nhận message, chạy công việc rồi gửi acknowledgement (ack). Broker chỉ xóa hoặc đánh dấu hoàn tất sau khi nhận ack theo semantics của hệ thống.

Ack quá sớm có thể làm mất công việc: consumer xác nhận rồi crash trước khi ghi kết quả. Ack sau khi ghi kết quả an toàn hơn trước crash, nhưng nếu kết quả đã được ghi mà ack thất lạc, broker có thể gửi message lại. Khi đó thao tác có nguy cơ chạy hai lần.

Vì thế ack không chứng minh business effect xảy ra đúng một lần. Nó là một phần của giao thức giao nhận; ranh giới ack, ghi database và retry cần được thiết kế cùng nhau. Xem bài chuyên sâu về delivery semantics và idempotency ở các phần sau của topic.

## 7. Redelivery có thể tạo duplicate và đảo thứ tự

Giả sử consumer A nhận `m3` nhưng dừng giữa lúc xử lý. Consumer B đã nhận `m4` và làm xong. Broker gửi lại `m3` cho B; lúc này kết quả quan sát có thể là `m4`, rồi `m3`, rồi `m5`, dù producer đã gửi `m3` trước `m4`.

Đây không phải lỗi riêng của một broker. Khi nhiều worker chạy song song và một message phải giao lại, thứ tự hoàn tất có thể khác thứ tự nhận. Nếu các message độc lập, điều đó có thể chấp nhận được. Nếu chúng thay đổi cùng một tài khoản hoặc đơn hàng theo trình tự, cần partition/key hoặc cơ chế xử lý thứ tự phù hợp.

## 8. Poison message có thể chặn cả hàng đợi

Một message sai format có thể khiến consumer crash mỗi lần nhận. Nếu broker cứ giao lại cùng message và giữ thứ tự nghiêm ngặt, các message sau có thể không bao giờ được xử lý. Nếu cho phép bỏ qua, hệ thống vẫn tốn tài nguyên retry vô ích và có thể tạo backlog.

Dead-letter queue (DLQ) đưa message lỗi dai dẳng sang một nơi riêng để queue chính tiếp tục tiến. DLQ không tự sửa dữ liệu: cần alert, owner, quyết định sửa consumer rồi phát lại, sửa message theo quy tắc có kiểm soát, hoặc loại bỏ nó. Việc âm thầm bỏ message mà không metric khiến dữ liệu sai khó phát hiện.

## 9. Khi consumer chậm, hệ thống phải chọn cách phản ứng

Nếu producer tạo message nhanh hơn consumer xử lý, hệ thống có thể:

- **Drop:** bỏ một số message; có thể hợp với một số phép đo thay thế được, nhưng làm sai phép đếm nếu từng event quan trọng.
- **Buffer:** giữ message trong RAM hoặc disk để consumer xử lý sau; backlog tăng và storage có giới hạn.
- **Backpressure:** làm chậm hoặc chặn producer khi buffer đầy; giảm tốc độ gửi nhưng có thể đẩy latency ngược về request đầu nguồn.

Không có lựa chọn nào miễn phí. Một queue tưởng như “unbounded” vẫn bị giới hạn bởi bộ nhớ, disk, quota, TTL hoặc policy của dịch vụ. Cần theo dõi tốc độ đến, tốc độ xử lý, tuổi message và dung lượng còn lại thay vì chỉ nhìn số message hiện có.

Mức mất message có thể chấp nhận được tùy ứng dụng. Thiếu một lần đo cảm biến định kỳ đôi khi ít ảnh hưởng vì lát nữa sẽ có số mới; mất nhiều bản ghi mà không ai phát hiện lại có thể làm metric sai. Với giao dịch tài chính hoặc bộ đếm cần chính xác, từng event bị mất đều quan trọng. Ghi bền xuống disk hoặc replicate có thể giảm nguy cơ mất nhưng tốn tài nguyên; nếu ứng dụng chấp nhận mất một phần dữ liệu, nó có thể đổi durability lấy throughput cao hơn và latency thấp hơn trên cùng phần cứng.

## 10. Gửi trực tiếp có thể nhanh nhưng buộc ứng dụng gánh nhiều failure mode

Một số hệ thống gửi thẳng giữa producer và consumer mà không qua broker. UDP multicast có thể phát dữ liệu thị trường tới nhiều máy với latency thấp; ZeroMQ và nanomsg cung cấp thư viện messaging brokerless qua TCP hoặc IP multicast. Agent thu metric như StatsD cũng có thể gửi UDP để tránh làm chậm đường chạy chính, nhưng khi đó số đo thường chỉ gần đúng. Một service có thể đẩy HTTP/RPC hoặc gọi webhook khi event xảy ra.

Cách trực tiếp có ít thành phần hơn, nhưng ứng dụng phải tự chịu trách nhiệm về delivery. UDP không tự bảo đảm datagram đến nơi; giao thức ứng dụng có thể thêm sequence number và yêu cầu gửi lại. Các kết nối trực tiếp thường giả định producer và consumer đang online cùng lúc. Nếu consumer tạm ngừng, message có thể mất; nếu producer tự buffer để retry rồi crash, phần buffer cũng có thể mất. HTTP timeout còn để lại trạng thái chưa rõ: consumer có thể đã xử lý request nhưng phản hồi bị mất. Cách này phù hợp khi workload chấp nhận các giới hạn đó hoặc cần phản hồi đồng bộ; nếu cần receiver offline vẫn nhận dữ liệu sau, phải thêm cơ chế lưu bền và giao lại.

## 11. Broker và database đều lưu dữ liệu, nhưng phục vụ cách truy cập khác nhau

Broker và database có vài điểm giống nhau, nhưng cơ chế lưu và cách consumer tìm dữ liệu khác nhau:

| Câu hỏi | Database | Message broker kiểu queue |
|---|---|---|
| Dữ liệu thường được giữ thế nào? | Giữ cho tới khi ứng dụng xóa hoặc thay thế | Thường xóa message sau khi đã giao và ack thành công |
| Nếu consumer chậm? | Dữ liệu vẫn nằm trong bảng theo chính sách lưu | Queue phải buffer; nếu backlog lớn, nó có thể tràn RAM, ghi xuống disk và xử lý chậm hơn |
| Tìm dữ liệu ra sao? | Có thể query theo key, điều kiện và secondary index | Thường đăng ký topic hoặc mẫu subscription; khả năng tìm/query hẹp hơn |
| Consumer biết có thay đổi mới bằng cách nào? | Query cho snapshot tại thời điểm chạy; thay đổi sau đó không tự báo cho client cũ | Broker có thể báo khi message mới xuất hiện, nhưng không hỗ trợ truy vấn tùy ý hay sửa message đã gửi |

Vì queue thường xóa message sau khi giao, nó không phù hợp làm kho lưu dài hạn. Nếu cần giữ dữ liệu để truy vấn lại, hãy chọn database hoặc một broker có retention phù hợp với yêu cầu đó; chữ “broker” một mình không cho biết bảo đảm nào được cung cấp. Ngược lại, một bảng database không tự tạo giao thức giao nhận: ứng dụng vẫn phải theo dõi consumer nào đã xử lý record nào và xử lý retry ra sao.

Một số sản phẩm kết hợp hai vai trò, nhưng chính sách retention, tìm kiếm và thông báo vẫn cần được kiểm tra riêng. Database query thường trả kết quả theo snapshot; broker chủ động báo record mới nhưng thường không cho client đặt các truy vấn tùy ý lên toàn bộ message. Đừng suy ra semantics chỉ từ tên sản phẩm.

## 12. Queue broker và log broker nhấn mạnh hai kiểu công việc

Queue broker kiểu truyền thống thường phân message cho worker và xóa sau khi ack. Điều này hữu ích khi muốn chia một việc cho một worker, không cần đọc lại dữ liệu cũ và không cần mọi ứng dụng giữ toàn bộ lịch sử.

Log-based broker ghi record vào cuối log và để consumer đọc tuần tự. Nhiều consumer có thể đọc cùng record độc lập vì đọc không xóa record. Cách này hữu ích khi dữ liệu cần fan-out, giữ lại để replay, hoặc làm input cho các pipeline tạo derived data.

Trong phép so sánh của sách, event broker giữ một ledger chung và cho mỗi consumer truy cập phần lịch sử cần đọc qua vị trí riêng. Nếu nhiều ứng dụng dùng chung một queue, message thường được chia giữa chúng; từng ứng dụng chỉ thấy phần việc được giao, không phải bản đầy đủ của mọi event. Muốn mỗi hệ thống nhận toàn bộ record, cần subscription hoặc consumer group độc lập theo semantics của broker.

Ranh giới này không phải phân loại tuyệt đối cho mọi sản phẩm. Một broker có thể hỗ trợ queue, log, subscription hoặc retention theo nhiều cách. Thiết kế phải hỏi: ai giữ tiến độ? record bị xóa khi nào? có thể đọc lại từ đâu? một consumer có làm consumer khác mất dữ liệu không?

Khác biệt nằm ở cách lưu tiến độ. Trong queue kiểu AMQP/JMS thường gặp, giao message và ack là thao tác làm message rời khỏi tập việc đang chờ. Trong log, consumer đọc là thao tác không phá hủy: record vẫn nằm ở đó, còn offset của từng consumer tiến lên. Database hoặc file cũng có thể giữ lịch sử để người đọc mới xem lại; một queue chỉ giao message mới cho subscriber mới thì không có khả năng đó. Đây là các mô hình thường gặp trong sách, không phải bảo đảm chung cho mọi sản phẩm.

Hình 2-6 trong sách đặt cạnh nhau hai consumer group, mỗi group giữ offset riêng cho từng partition. Cả hai group có thể đọc cùng lịch sử nhưng đang ở những vị trí khác nhau. Hình 2-7 mô phỏng queue bằng các offset và dấu ack: một message được giao cho một instance; sau khi xác nhận, nó rời khỏi phần việc chờ. Nếu worker lỗi, message có thể được đưa lại trong khi worker khác tiếp tục, nên thứ tự hoàn tất không nhất thiết giống thứ tự trong log. Queue vẫn hữu ích trong kiến trúc event-driven, nhưng cách giao việc này không thay thế khả năng giữ lịch sử và cho nhiều subscriber đọc độc lập của event log. Sách cũng phân biệt rằng queue không cần partition để hoạt động, dù có thể dùng partition vì hiệu năng; chi tiết phụ thuộc broker.

## 13. Durable log là dãy record append-only có thứ tự

Producer thêm record vào cuối log; consumer đọc dần theo vị trí. Khi đến cuối log, consumer chờ broker báo có dữ liệu mới. Log có thể chia thành shard/partition để nhiều máy cùng xử lý các dãy độc lập.

Trong một partition, broker gán offset tăng dần để định vị record. Append-only giúp có thứ tự cục bộ rõ và đọc tuần tự hiệu quả. Nhưng nhiều partition không tự tạo một thứ tự tổng thể duy nhất: một record ở partition 0 không có thứ tự quan hệ mặc định với record ở partition 1.

Có thể hình dung mỗi partition là một cuốn sổ chỉ ghi thêm ở cuối. Producer nối record mới vào; consumer giữ dấu trang riêng và đọc tiếp từ đó. Khi đã tới cuối, consumer đợi lần append kế tiếp. Topic là tên logic gom các partition lại, còn partition là dãy thứ tự được lưu và phục vụ riêng. Figure 12-3 trong sách vẽ đúng ranh giới này: một topic có nhiều partition và một consumer group đọc chúng theo vị trí.

Khi mô tả yêu cầu lưu trữ, *Building Event-Driven Microservices* nêu thứ tự nghiêm ngặt trong từng partition, tính bất biến sau khi công bố, chỉ mục để consumer chọn vị trí đọc, khả năng replay và retention rất dài, thậm chí vô hạn. Nếu cần sửa một fact đã phát, cách làm phù hợp với log bất biến là công bố fact mới có liên hệ rõ với fact cũ, không âm thầm ghi đè record. “Vô hạn” là mục tiêu lưu trữ trong lập luận của sách, không tự thành bảo đảm của một broker: hệ thống thực tế phải chọn retention, archival và ngân sách lưu trữ; giới hạn đó quyết định consumer có thể replay xa đến đâu.

## 14. Topic là tên luồng; partition là thứ tự và đơn vị scale

Một topic thường gom record cùng loại về mặt logic; partition là một log riêng bên trong topic. Broker có thể đặt các partition trên các node khác nhau và nhân bản chúng để tăng khả năng phục vụ.

Trong Kafka, producer có thể dùng key để định tuyến các record liên quan tới cùng partition. Ví dụ `orderId` làm key có thể giữ event của một đơn hàng trong cùng thứ tự partition. Nếu đổi số partition, phép băm có thể ánh xạ key sang partition khác; không nên xem key là lời hứa về thứ tự xuyên mọi lần thay đổi cấu hình.

Nhiều partition tăng khả năng song song, nhưng order chỉ có trong từng partition. Chọn key vì semantics và workload, không chỉ để chia đều bytes. Một key quá nóng có thể làm một partition quá tải trong khi những partition khác rảnh.

Thứ tự cục bộ cũng tạo ra lựa chọn khi xử lý chậm: nếu record đầu partition chưa thể hoàn tất, consumer thường phải giữ các record sau cùng partition ở phía sau nó để không đảo thứ tự. Một partition vì thế là đơn vị song song nhỏ nhất trong mô hình group thông thường. Nếu cần tăng số việc xử lý đồng thời, cần đủ partition và chia key hợp lý; chỉ thêm worker không tạo thêm thứ tự hay dung lượng song song.

## 15. Offset là vị trí consumer đã đọc tới

Trong log, consumer giữ offset cho từng partition. Có thể hình dung offset như con trỏ: record trước vị trí đã commit được xem là đã hoàn tất theo tiến độ consumer đã lưu; phần sau vẫn còn chờ.

Broker queue thường theo dõi message nào đang chờ ack. Consumer group của log thường lưu vị trí đọc thay vì ack/xóa từng record. Vì vậy subscriber state khác nhau: một queue có trạng thái giao nhận của công việc; một log subscriber có checkpoint theo partition.

Consumer có thể dừng rồi tiếp tục từ offset đã lưu. Nếu nó xử lý record nhưng crash trước khi commit offset, record có thể được đọc lại. Nếu commit offset trước khi side effect bền vững, consumer có thể bỏ qua công việc sau crash. Chi tiết này là chủ đề riêng của delivery/offset commits; ở đây điều cần nhớ là offset là tiến độ, không tự chứng minh business transaction hoàn tất.

Offset cũng là nút điều khiển cho replay. Consumer có thể lùi về vị trí cũ để chạy lại lịch sử bằng code mới, hoặc khởi tạo consumer khác từ offset của hôm qua và ghi kết quả sang kho đích riêng. Mỗi consumer tự quyết định tiến độ của mình; lùi một offset không xóa record và không tua consumer khác về sau. Khả năng này chỉ còn nếu record chưa bị retention xóa.

Broker có thể gán chỉ mục khi ghi record. Chênh lệch giữa vị trí consumer đã đọc và vị trí cuối log là consumer lag; đây là tín hiệu hữu ích để theo dõi mức bắt kịp và cân nhắc năng lực xử lý. Lag cao không tự chỉ ra nguyên nhân hay cách scale: hãy xem thêm số partition, phân bố key, tốc độ xử lý và điểm nghẽn phía sau.

Sách còn nêu khả năng dùng lag để tăng/giảm số consumer hoặc đánh thức một hàm serverless khi có việc. Đây là lựa chọn điều phối theo từng nền tảng, không phải broker tự động biết cách scale an toàn; số partition, thời gian khởi động, state cần phục hồi và giới hạn downstream vẫn quyết định hiệu quả.

Bài [Kafka consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) đi sâu vào điểm khác nhau giữa vị trí đang đọc, committed offset và tác dụng đã lưu bền.

## 16. Consumer group chia partition; subscription riêng tạo fan-out

Một consumer group cho phép nhiều consumer chia các partition để tăng throughput. Trong mô hình group cổ điển, một partition được giao cho một consumer active trong nhóm tại một thời điểm. Thêm consumer hơn số partition không làm tăng parallelism của nhóm; một consumer có thể sở hữu nhiều partition.

Kafka 4.4 còn tài liệu hóa Share Consumer API, một mô hình riêng: nhiều thành viên có thể nhận các record khác nhau từ cùng partition bằng khóa nhận record có thời hạn rồi acknowledge, release hoặc reject từng record. Cách chia việc này không giữ thứ tự xử lý theo partition của consumer group cổ điển; khả năng dùng phụ thuộc phiên bản broker/client. Xem [Kafka 4.4 Share Consumer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html).

Nếu hai group độc lập đọc cùng topic, mỗi group có offset riêng và có thể đọc cùng các record. Đó là fan-out. Thêm consumer vào cùng group là load balancing; tạo group mới là thêm một subscriber độc lập. Phân biệt hai thao tác này tránh cấu hình khiến Billing và Analytics vô tình chia record cho nhau.

Khi một consumer rời group hoặc consumer mới tham gia, broker phải phân công lại partition cho các thành viên. Trong lúc bàn giao, xử lý có thể tạm dừng; ứng dụng cần khôi phục vị trí từ checkpoint và chấp nhận khả năng đọc lặp ở ranh giới chưa commit. Chi tiết giao thức và API khác nhau theo broker, còn nguyên tắc không đổi là chỉ có thể xử lý song song tới mức số partition được giao. Consumer chậm ở một partition không bắt buộc group khác đứng lại, nhưng các group vẫn dùng chung tài nguyên máy và cùng chịu giới hạn retention.

Trong Figure 2-6 của sách, mỗi group có một con trỏ riêng trên từng partition; vì thế hai hệ thống đọc cùng topic có thể tiến với tốc độ khác nhau. Ngược lại, khi dùng queue để chia việc, một message được một instance trong nhóm xử lý và dấu xác nhận làm nó rời khỏi hàng đợi. Mô hình queue không bị giới hạn số instance bởi số partition như consumer group của log, nhưng không giữ cùng semantics về lịch sử và thứ tự xử lý.

Bài [consumer group, assignment và rebalance trong Kafka](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/) giải thích quá trình bàn giao partition cụ thể hơn.

## 17. Retention là chính sách lưu, không phải promise lưu mãi

Queue thường giữ message đến khi ack, hoặc đến khi TTL/retention policy xóa nó. Log thường giữ record theo thời gian hoặc tổng dung lượng; khi chạm giới hạn, broker xóa segment cũ theo policy dù một consumer còn lag.

Vì vậy log bền không có nghĩa “lưu vĩnh viễn”. Broker có thể ghi disk và replicate, nhưng storage hữu hạn. Trước khi dựa vào replay, xác định retention window, tốc độ ghi, kích thước record, tốc độ consumer và thời gian khôi phục tối đa.

Sách xem retention vô hạn là một yêu cầu tối thiểu khi log phải tiếp tục làm nguồn dựng state và phục vụ replay. Trong triển khai, nhu cầu đó phải được chuyển thành chính sách cụ thể: lưu trực tuyến bao lâu, có archive hay không, ai trả chi phí, và từ archive mất bao lâu để đọc lại. Nếu chọn retention hữu hạn, hãy thiết kế snapshot hoặc một nguồn phục hồi khác cho phần lịch sử đã rời broker.

Một consumer chỉ an toàn với backlog nếu vị trí nó cần đọc còn nằm trong retention. Nếu retention xóa record trước khi consumer bắt kịp, consumer cần snapshot/backfill hoặc nguồn khôi phục khác; tăng thêm worker có thể không sửa được nếu bottleneck ở key, database hoặc processing.

Log thường được chia thành các segment trên disk. Segment đang nhận ghi được nối thêm; segment cũ có thể bị xóa theo tuổi hoặc dung lượng, hay chuyển sang tầng lưu trữ rẻ hơn. Sách nêu phép tính minh họa: đọc 20 TB từ disk có thông lượng tuần tự 250 MB/s mất khoảng 22 giờ, chưa tính khởi động, xử lý và ghi output. Đây là ví dụ phụ thuộc phần cứng, không phải benchmark hiện hành. Nó cho thấy khả năng replay cần được so với tốc độ đọc, tốc độ xử lý và deadline phục hồi. Tiered/object storage giảm áp lực lên disk cục bộ nhưng không xóa giới hạn về thời gian đọc, availability hay chính sách lưu.

Bài [broker, log segment và lưu trữ Kafka](/vi/notes/messaging/kafka-brokers-logs-and-storage/) mở rộng về segment, page cache và vòng đời dữ liệu trong một sản phẩm cụ thể.

## 18. Replay giúp tạo lại derived state, nhưng không làm side effect an toàn tự động

Log cho phép consumer mới bắt đầu từ một offset cũ để dựng search index, cache hoặc projection khác. Consumer cũ cũng có thể tua về trước để sửa projection sau lỗi code, miễn record cần thiết còn được giữ. Có thể chạy lại cùng lịch sử nhiều lần, đổi logic xử lý và ghi sang kho đích khác để so sánh kết quả mà không yêu cầu producer phát lại từng event.

Nếu consumer gửi email hoặc trừ tiền khi replay, cùng event có thể tạo side effect lần nữa. Nếu event log không đủ lịch sử vì retention hoặc compaction, rebuild có thể tạo state khác. Replay an toàn cần hiểu output nào có thể tái tạo, output nào là hành động bên ngoài, schema nào dùng và cách tránh áp dụng trùng.

Replay có nét giống batch: input đã được ghi lại và phép biến đổi có thể chạy lại. Khác biệt là log vẫn có thể tăng trong lúc consumer xử lý; consumer cần biết vị trí bắt đầu, điểm kết thúc phạm vi replay và cách chuyển sang dữ liệu mới mà không bỏ sót hay áp dụng hai lần.

Bài [replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) hướng dẫn các bước dựng baseline, bắt kịp thay đổi mới và công bố projection an toàn.

## 19. Lag và tuổi message cho biết subscriber còn bắt kịp không

Consumer lag là khoảng cách giữa đầu log và vị trí consumer đã commit. Nó cho biết số record đang tụt lại, nhưng không nói hết thời gian cần để bắt kịp nếu message rate tiếp tục tăng. Queue age/oldest message age thường trả lời câu hỏi vận hành gần với “công việc cũ nhất đã chờ bao lâu?”.

Theo dõi lag, tuổi, processing rate, lỗi, retry, DLQ và retention còn lại. Một consumer có thể đang xử lý nhanh nhưng vẫn tụt lại nếu producer tăng nhanh hơn. Một consumer có lag nhỏ nhưng mỗi record quan trọng cho trải nghiệm real-time vẫn có thể đang vi phạm mục tiêu latency.

## 20. Replication tăng khả năng sống sót, nhưng semantics còn phụ thuộc cấu hình

Cluster có thể lưu replica của partition trên nhiều broker. Nếu broker chứa leader gặp sự cố, replica có thể được dùng để tiếp tục phục vụ theo policy của cluster. Điều này hỗ trợ durability và availability, nhưng không đồng nghĩa mọi record đã được mọi replica xác nhận trước khi producer nhận success.

Số replica, ack policy, leader election và tình huống mất nhiều node quyết định record nào có thể bị mất hoặc lúc nào partition tạm thời không nhận ghi. Chi tiết replication/ISR/acknowledgement thuộc bài chuyên sâu Kafka; với lựa chọn broker, phải hỏi rõ fault model thay vì chỉ thấy chữ “replicated”.

## 21. Key có thể biểu thị entity, grouping hoặc routing

Key của một record là metadata dùng để nhận diện, gom nhóm hoặc định tuyến. Nó không nhất thiết là primary key của entity và không tự làm record thành snapshot đầy đủ của entity.

Trong ví dụ của Chapter 2, cùng một cuốn sách giúp phân biệt ba loại:

| Loại | Key | Value diễn tả | Dùng khi |
|---|---|---|---|
| Unkeyed event | Không có | Một fact đơn lẻ: người dùng mở sách; value có ISBN `372719` và timestamp `1538913600` | Không cần gom lần xảy ra theo một entity |
| Entity event | ID entity, như ISBN `372719` | State của entity tại một thời điểm; ví dụ value ghi `Author: Adam Bellemare` | Materialize trạng thái hiện tại của entity |
| Keyed event | Khóa phục vụ grouping/routing, ở đây là ISBN | Một hành động liên quan: người dùng `A537FE` hoặc `BB0012` mở sách | Gom các fact cùng key hoặc giữ chúng gần nhau khi xử lý |

Các giá trị trên là ví dụ trong sách. Đừng nhầm `eventId` với key: event ID nhận diện một lần xảy ra, còn key có thể chỉ entity, nhóm các fact hoặc định tuyến record. Trong một số broker, key được dùng để chọn partition; khi đó nó có thể giúp giữ locality và thứ tự cho cùng key trong phạm vi partition, nhưng không tự tạo thứ tự toàn cục. Bài về record, topic, partition và offset khai triển chi tiết Kafka.

## 22. Table-stream duality nối log với state hiện tại

Một keyed log có thể dùng làm đầu vào để xây một key/value table. Consumer đọc các thay đổi theo thứ tự rồi upsert từng giá trị vào key tương ứng. Figure 2-3 minh họa record `CC=22`, `AA=103`, `CC=300`, `AA=100`: sau khi đọc đủ bốn record, bảng giữ `CC=300` và `AA=100` — giá trị mới nhất cho từng key.

Chiều ngược lại cũng hữu ích. Một bảng relational được tạo và cập nhật qua lệnh insert, update và delete; các thao tác đó có thể trở thành event trong log append-only cục bộ hoặc stream bên ngoài. Nếu mỗi lần bảng thay đổi đều được ghi vào changelog, các lệnh `Upsert(BB, 1)`, `Upsert(DD, 2)`, `Upsert(BB, 5)` tạo ra một log ghi lại cả ba lần ghi, trong khi bảng hiện tại chỉ cần giữ `BB=5` và `DD=2` (Figure 2-4). Một consumer khác có thể đọc các thay đổi để xây bản sao state riêng. Replay tái dựng đúng bảng khi log còn đủ mọi thay đổi cần thiết, thứ tự áp dụng có ý nghĩa, và baseline của dữ liệu đã được xác định.

Hai cách nhìn trả lời hai câu hỏi khác nhau. Table trả lời “giá trị hiện tại là gì?”; stream trả lời “những thay đổi nào đã dẫn tới giá trị đó?”. Một search index có thể khởi tạo từ log rồi tiếp tục cập nhật khi có record mới. Nhưng log chỉ dựng được state đúng nếu record còn lại mô tả đủ thông tin cần áp dụng; compaction, retention và kiểu event quyết định lịch sử nào còn sẵn.

## 23. Tombstone và compaction đổi lịch sử lấy state gọn hơn

Với keyed log, tombstone là record có key nhưng value null, dùng để báo entity đã bị xóa. Consumer áp dụng tombstone thì xóa dòng tương ứng khỏi state cục bộ. Khi compaction xử lý log, nó giữ bản ghi mới nhất còn hiệu lực cho mỗi key và có thể bỏ các bản cũ; tombstone cũng có thể bị loại sau khi chính sách dọn dữ liệu cho phép.

Figure 2-5 cho thấy log trước khi compact có `A=100` ở offset 0, `C=-1` ở 1, `B=33` ở 2, `B=77` ở 3, tombstone của `C` ở 4 và `A=900` ở 5. Sau compaction, ví dụ chỉ còn `B=77` tại offset 3 và `A=900` tại offset 5; tombstone của C cùng các record C cũ đã bị dọn. Các vị trí còn lại không được đánh lại thành một dãy mới: offset vẫn là tọa độ đọc trong log, nên có thể có khoảng trống. Cách này giảm dung lượng và số record phải áp dụng để tới state hiện tại, đổi lại consumer không còn đủ lịch sử để biết các giá trị trước đó.

Compaction chỉ thay được lịch sử nếu mỗi record mới nhất tự chứa đủ state cần khôi phục. Ví dụ CDC phát toàn bộ hàng mới sau mỗi lần update thì bản cuối có thể dựng lại hàng hiện tại. Nếu record chỉ là lệnh tăng số dư thêm 5, cần những lệnh trước đó hoặc một snapshot nền để biết kết quả; giữ riêng lệnh cuối sẽ không đủ. Event nghiệp vụ như “đã thêm sản phẩm vào giỏ” cũng không thể bị xem như bản thay thế cho toàn bộ hành trình chỉ bằng cách giữ event mới nhất.

Vì vậy compacted log và event history có mục đích khác nhau. Compaction phù hợp để dựng state gần nhất theo key; kiểm toán, phân tích hành vi và tái dựng những bước đã xảy ra cần một lịch sử có retention phù hợp. Bài [record, topic, partition và offset của Kafka](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/) giải thích cơ chế compaction theo sản phẩm.

## 24. Immutable log và mutable table trả lời hai câu hỏi

Table giữ state hiện tại để truy vấn nhanh; append-only log giữ những thay đổi theo thứ tự để fan-out, replay hoặc dựng lại view. Hai cấu trúc bổ sung cho nhau: log có thể là input bền vững, còn table, cache và index là các hình chiếu được tối ưu cho cách đọc cụ thể. Nếu ứng dụng lưu mỗi sự kiện nghiệp vụ bất biến rồi tạo state bằng cách áp lần lượt các event, event log có thể trở thành system of record; các bảng và view đọc được là kết quả dẫn xuất.

Có thể hình dung state hiện tại là phần tích lũy của các thay đổi trước đó: áp stream vào state để có giá trị bây giờ; lấy chênh lệch giữa các state liên tiếp để mô tả stream. Đây là phép so sánh giúp định hướng, không phải đồng nhất toán học hoàn toàn với dữ liệu rời rạc. Hệ quả thực tế là khi log còn đủ, ta có thể dựng lại bảng từ đầu; bảng thường giữ kết quả để truy vấn nhanh, còn log giữ con đường tạo ra kết quả. Log compaction là một cách làm cho hai dạng này gần nhau hơn khi chỉ cần state hiện tại.

Đừng đánh đồng replication log nội bộ của database với event contract dành cho ứng dụng. Replica có thể đi tới cùng state nếu áp cùng một dãy thao tác xác định theo cùng thứ tự; đây là ý tưởng state-machine replication. Nhưng log nội bộ có thể chứa chi tiết triển khai, đổi theo phiên bản và không thể hiện ý nghĩa nghiệp vụ. CDC xuất thay đổi database qua một ranh giới có kiểm soát; event sourcing thiết kế các fact nghiệp vụ làm nguồn sự thật ngay từ đầu.

Event bất biến còn giữ được những gì state cuối đã quên. Nếu giỏ hàng kết thúc ở trạng thái trống, state đó không cho biết khách chưa từng thêm gì hay đã thêm rồi xóa sản phẩm. Một sổ tài chính cũng sửa sai bằng bút toán bù trừ thay vì xóa dấu vết cũ. Lịch sử hữu ích cho kiểm toán, điều tra và dựng projection khác, nhưng tốn dung lượng và làm yêu cầu xóa dữ liệu phức tạp. Retention, compaction, backup, dữ liệu cá nhân và chính sách xóa phải được thiết kế cùng nhau; “giữ mọi event mãi mãi” không phải mặc định an toàn.

Event log cũng có thể làm phần ghi đơn giản hơn khi một hành động nghiệp vụ được gói thành một event tự chứa. Thay vì cập nhật vài object liên quan ở nhiều nơi, ứng dụng append một event vào một log và dùng lần ghi đó làm điểm commit. Nếu event và state cần cập nhật cùng nằm trong cùng một shard, một consumer ghi tuần tự có thể áp dụng từng event theo thứ tự mà không cần tranh chấp giữa các writer. Hành động chạm nhiều shard vẫn cần phối hợp; append-only không tự tạo transaction xuyên shard.

Giữ lịch sử bất biến mãi mãi còn có chi phí. Workload thường chỉ thêm dữ liệu sẽ ít phải xóa; workload liên tục cập nhật hoặc xóa trên một tập nhỏ có thể tạo lịch sử lớn, phân mảnh và làm compaction/garbage collection thành phần vận hành quan trọng. Có lúc luật hoặc quyền riêng tư yêu cầu xóa thật thông tin cá nhân; thêm một event “đã xóa” không khiến bản cũ biến mất khỏi log, replica, backup hay thiết bị lưu trữ.

Crypto-shredding có thể làm dữ liệu đã mã hóa không còn đọc được bằng cách hủy khóa giải mã. Cách này chỉ đạt độ hạt mong muốn nếu khóa được tách theo đúng đơn vị dữ liệu cần xóa; một khóa dùng chung cho quá nhiều bản ghi sẽ không cho phép xóa riêng một bản ghi. Nó cũng làm mất khả năng khôi phục dữ liệu bằng khóa đó, nhưng không đồng nghĩa mọi bản sao ciphertext đã bị ghi đè vật lý. Vì vậy phải thiết kế retention, mã hóa, backup và quy trình xóa trước khi log bất biến trở thành nơi lưu dữ liệu nhạy cảm.

Tách một khóa cho mỗi bản ghi cho phép xóa chi tiết nhưng làm kho khóa phình lớn, có thể gần bằng quy mô dữ liệu chính. Sách nêu *excision* trong Datomic và *shunning* trong Fossil như các ví dụ lịch sử về việc loại bỏ dấu vết; đồng thời nhắc đến puncturable encryption như một hướng cho phép thu hồi quyền giải mã chọn lọc, nhưng ghi nhận kỹ thuật đó chưa phổ biến ở thời điểm sách xuất bản. Đây là các ví dụ giúp thấy giới hạn thiết kế, không phải khuyến nghị chọn sản phẩm hiện hành. Tính bất biến cũng không chỉ thuộc event sourcing: database có thể giữ phiên bản cũ để snapshot/MVCC, còn version control dùng object bất biến để giữ lịch sử.

## 25. CDC có thể đưa database changes vào log cho nhiều derived systems

Change Data Capture (CDC) đọc những thay đổi đã commit của database và đưa chúng ra dưới dạng stream. Một luồng có thứ tự từ database nguồn qua broker cho phép search index, warehouse và các consumer khác quan sát cùng chuỗi thay đổi, thay vì để ứng dụng tự ghi độc lập vào nhiều nơi. Database vẫn là nguồn state có thẩm quyền; broker vận chuyển và đệm thay đổi để consumer chậm có thể bắt kịp trong thời gian lưu giữ.

Consumer mới thường cần một baseline vì log database có thể đã bị cắt bớt trước thời điểm bắt đầu đọc. Snapshot phải khớp với một vị trí cụ thể trong change log: snapshot biểu diễn state tại ranh giới đó, sau đó consumer áp các thay đổi mới hơn. Nếu chụp xong rồi mới bắt đầu CDC mà không phối hợp offset, ghi xảy ra ở khoảng giữa có thể bị bỏ sót; nếu đọc lặp không kiểm soát, thay đổi có thể bị áp hai lần. Snapshot và log cũng cần phối hợp với retention để các record cần thiết không biến mất trước khi consumer bắt kịp. Một compacted topic có đủ giá trị đầy đủ mới nhất theo key có thể giúp consumer mới dựng state hiện tại mà không cần quét lại database, nhưng nó không khôi phục lịch sử đã bị compact.

CDC khác event sourcing. CDC thường xuất row-level change từ một database lưu state mutable; event sourcing thiết kế fact nghiệp vụ ở tầng ứng dụng làm nguồn sự thật ngay từ đầu. Nếu phát thẳng schema bảng, database vô tình trở thành API: xóa hoặc đổi tên một cột có thể làm consumer gãy dù ứng dụng nguồn vẫn chạy đúng. Outbox có thể ghi payload theo contract riêng cùng transaction nghiệp vụ, nhưng vẫn cần ánh xạ schema và thêm công việc/dung lượng cho đường ghi.

CDC cũng không mặc định tạo được một thứ tự toàn cục. Với một nguồn có leader, log thay đổi đã commit có thể cung cấp thứ tự để nhiều view áp dụng nhất quán; nếu nguồn có nhiều node cùng nhận ghi, consumer cần quy tắc hợp nhất và xử lý xung đột phù hợp. Tài liệu sách nêu Debezium, Kafka Connect, Maxwell, Oracle GoldenGate và pgcapture như các ví dụ triển khai ở thời điểm xuất bản; lựa chọn hiện hành phải dựa trên tài liệu và khả năng của đúng phiên bản.

Bài [outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/) đi sâu snapshot, ranh giới schema và lựa chọn row change hay event nghiệp vụ. Bài [connector CDC và contract pipeline](/vi/notes/messaging/connectors-cdc-and-pipeline-contracts/) giải thích offset, schema evolution và giới hạn theo connector. Khi cần dựng lại một view, xem [replay, backfill và dựng projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 26. Một durable log có thể nuôi nhiều derived view

Từ cùng một change log, Billing có thể cập nhật trạng thái đối soát, Analytics tính tổng doanh thu và Search làm mới dữ liệu tra cứu. Mỗi consumer giữ tiến độ và representation riêng; một view mới có thể đọc lại log mà producer không cần thêm một đường gọi trực tiếp. Khi database là nguồn duy nhất ghi nhận thay đổi, thứ tự commit của nó giúp các consumer xây kết quả nhất quán hơn so với hai lần ghi độc lập có thể hoàn tất ngược thứ tự.

Các view vẫn cập nhật bất đồng bộ. Commit trong database không đồng nghĩa search index hay dashboard đã đổi cùng lúc; consumer có thể đang lag hoặc cần retry. Vì vậy đây không phải transaction nguyên tử xuyên qua database, broker và mọi sink. Đặt hợp đồng freshness, theo dõi lag và có đường replay/rebuild để phân biệt “chưa thấy vì chưa bắt kịp” với “thay đổi đã mất”.

Khi thay đổi data model, có thể dựng view mới bên cạnh view cũ từ cùng nguồn, so sánh kết quả rồi chuyển dần reader sang view mới. Cách này cho phép migration có bước kiểm chứng và rollback; nó cần thêm tài nguyên trong thời gian hai view cùng tồn tại, cùng quy trình cutover rõ ràng. Bài [batch, stream và tích hợp dữ liệu](/vi/notes/messaging/batch-stream-models-and-data-integration/) nối cách tổ chức này với quyền sở hữu và freshness của từng derived view.

## 27. Stream processing là cách tính liên tục trên luồng không có điểm kết thúc

Stream processor có ba kiểu đầu ra thường gặp: ghi event vào database, cache hoặc search index để client truy vấn; gửi thông báo cho người dùng; hoặc biến đổi một hay nhiều input stream thành stream mới. Một bước xử lý như vậy thường được gọi là operator hoặc job. Operator đọc input theo kiểu chỉ đọc rồi ghi output append-only ở nơi khác; pipeline có thể nối nhiều operator trước khi kết quả được lưu hoặc gửi đi.

Điều này không làm stream trở thành một batch job chạy mãi. Batch có tập input hữu hạn nên có thể sắp xếp toàn bộ dữ liệu hoặc khởi động lại từ đầu sau một lỗi ngắn. Stream dài hạn không có điểm cuối để sort-merge, và job đã chạy nhiều năm không thể thực tế replay lại toàn bộ sau mỗi crash. Engine cần quản lý tiến độ, state và khôi phục từ checkpoint/log; chi tiết thuộc các bài về framework, checkpoint và replay.

Các ví dụ gồm đếm request, phát hiện gian lận, giữ search index đồng bộ và tạo dashboard gần thời gian thực. Đây là lớp xử lý ở trên durable log, không phải semantics giao nhận mới. Event time, sự kiện đến sai thứ tự hoặc muộn, window, join, checkpoint và đảm bảo side effect cần quy tắc riêng; broker chỉ cung cấp một phần nền tảng đó.

## 28. Chọn queue hay log theo câu hỏi cần trả lời

| Ràng buộc | Queue thường phù hợp khi | Log thường phù hợp khi |
|---|---|---|
| Một công việc có cần một worker làm? | Có; chia message và ack công việc | Có thể mô phỏng bằng consumer group, tùy semantics broker |
| Nhiều hệ thống cần cùng một record? | Cần subscription/fan-out rõ ràng | Mỗi consumer group có vị trí đọc độc lập |
| Có cần replay hoặc dựng consumer mới từ lịch sử? | Chỉ khi queue giữ lại đủ dữ liệu | Có, trong giới hạn retention hoặc compacted state |
| Thứ tự cần đảm bảo ở đâu? | Theo semantics queue; redelivery có thể làm đảo thứ tự hoàn tất | Trong partition; các partition không có một thứ tự chung |
| Consumer chậm thì sao? | Backlog, TTL, reject hoặc DLQ tùy broker | Lag tăng; record cũ có thể hết retention |

Đừng chọn theo nhãn “queue nhanh” hoặc “Kafka mở rộng”. Viết rõ semantics cần thiết, tốc độ, size, retention, fan-out, key locality, latency, failure handling và năng lực vận hành trước khi so sánh sản phẩm.

## 29. Broker cũng có một khoản chi phí vận hành

Event broker là phần runtime nhận event, lưu chúng trong queue hoặc partitioned stream, rồi phục vụ consumer. Ở quy mô lớn, broker thường chạy thành một cluster phân tán: thêm node có thể tăng năng lực ghi, đọc và lưu trữ; replica giúp dữ liệu còn phục vụ được khi node lỗi; client có thể kết nối node khác; các node chia nhau tải. Đây là mục tiêu thiết kế, không phải cam kết uptime hay throughput áp dụng cho mọi cấu hình. Kết quả phụ thuộc replication, acknowledgement, failover, client và điểm nghẽn của workload. Con số hàng trăm nghìn thao tác đọc/ghi mỗi giây trong sách là mô tả khả năng cần hướng tới, không phải SLA chung.

Cluster và các client cần provisioning, quota, access control, schema/message browser, monitoring throughput và lag, cảnh báo dung lượng, disaster recovery và hỗ trợ thư viện. Khi chọn broker, đội còn phải cân nhắc công cụ duyệt event/schema, mức trưởng thành của sản phẩm, cộng đồng, mức độ được dùng trong môi trường production và khả năng tuyển người đã biết hệ thống. Dịch vụ hosted có thể giảm việc quản lý máy chủ nhưng tạo phụ thuộc vào nhà cung cấp, giới hạn mạng hoặc chi phí theo dung lượng; cần xem nhà cung cấp có đảm nhiệm giám sát, scale, phục hồi thảm họa, replication và triển khai đa vùng hay không.

Tiered storage có thể đẩy segment cũ từ disk cục bộ hoặc node phục vụ nhanh sang các tầng rẻ hơn như Amazon S3, Google Cloud Storage hoặc Azure Storage, với latency truy xuất khác. Đây là các ví dụ trong sách, không phải yêu cầu chọn nhà cung cấp cụ thể. Hãy kiểm tra broker có hỗ trợ chuyển tầng tự động không, có thể chuyển dữ liệu theo mức sử dụng không, và consumer có đọc liền mạch từ mọi tầng không. Client/framework cũng phải phù hợp ngôn ngữ và cách xử lý của đội, hoặc đội cần tính cả chi phí tự xây và duy trì client. Nếu mỗi team tự dựng cluster và cách triển khai riêng, công cụ bị phân mảnh; nếu gom hết về platform chung, platform team có thể thành nút cổ chai.

Microservice tax là tổng chi phí tài chính, nhân lực và cơ hội để quản lý, triển khai, giám sát và vận hành broker, hệ thống quản lý container, pipeline phát hành và logging. Tổ chức có thể trả chi phí tập trung để xây một nền tảng chung có quy trình thống nhất và dễ mở rộng, hoặc để từng team tự làm rồi chịu giải pháp trùng lặp, tooling rời rạc và khó duy trì. Với workload nhỏ hoặc domain chưa rõ, modular monolith có thể hợp lý hơn cả nền tảng event-driven lớn; tổ chức lớn nên tính tổng chi phí xây lẫn bảo trì nền tảng vào lộ trình dài hạn. Ở phần đầu p.55, sách nhận xét dịch vụ open-source/hosted và tích hợp giữa CMS, broker cùng công cụ phổ biến đang giúp giảm khoản thuế này, nhưng tổ chức vẫn phải dành nguồn lực ban đầu. Đây là nhận định theo thời điểm xuất bản, không phải dự báo hiện hành. Container, VM và orchestration không thay cho retention, ack hay replay; xem thêm [cấp phát compute và điều phối container](/vi/notes/messaging/event-platform-tooling-and-deployment/).

## 30. Theo một `PaymentCaptured` tới ba hệ thống

**Input:** producer phát event `PaymentCaptured` với `eventId=E-901`, `orderId=O-81`, số tiền và thời điểm. Ba ứng dụng Billing, Analytics, Notification cần nó. Các ID và dữ liệu này chỉ để minh họa.

| Bước | Queue chia việc | Pub/sub fan-out | Durable log |
|---|---|---|---|
| Phát | Ghi một công việc vào queue | Phát cho từng subscription | Append record vào topic/partition |
| Người nhận | Một worker trong nhóm queue | Mỗi subscription đọc một bản | Mỗi consumer group giữ offset riêng |
| Sau xử lý | Worker ack; queue có thể xóa message | Mỗi subscription tiến độc lập | Group commit vị trí; log giữ theo retention |
| Billing offline | Queue buffer nếu policy cho phép | Billing subscription backlog riêng | Billing offset đứng yên trong giới hạn retention |
| Analytics thêm sau | Chỉ thấy nếu queue còn message hoặc có bản sao khác | Đăng ký subscription mới theo khả năng lưu | Có thể đọc lại từ offset còn được giữ |

Trong cả ba cách, event vẫn là một fact. Broker không làm Billing và Analytics cùng đọc nếu chúng đang dùng chung một queue để load-balance. Consumer cũng cần xử lý duplicate nếu ack/offset và side effect không cùng một atomic boundary.

## 31. Đổi điều kiện: Analytics ngừng đọc trong sáu giờ

Giả sử hệ thống lưu log 48 giờ theo kích thước và thời gian; Analytics bị dừng sáu giờ nhưng Billing vẫn chạy. Với fan-out, Billing tiếp tục tiến theo subscription của nó. Với log, Analytics giữ offset cũ trong khi các record mới tiếp tục được append.

Khi Analytics khởi động lại, nó đọc tiếp nếu offset cũ vẫn nằm trong retention. Nếu backlog vượt chính sách lưu hoặc broker đã xóa segment cần thiết, nó phải khôi phục từ snapshot/warehouse hoặc nguồn khác. Queue cũng chỉ an toàn nếu backlog còn trong giới hạn dung lượng/TTL. Vì thế “một consumer đọc xong có làm consumer khác mất dữ liệu không?” — **không**, khi chúng có subscription/offset độc lập; nhưng record vẫn có thể hết hạn theo retention chung.

## 32. Phạm vi những bài stream processing tiếp theo


Stream processing có vài nhóm việc khác nhau. **Complex event processing (CEP)** giữ các truy vấn mẫu ở trạng thái lâu dài, kiểm tra từng event mới để tìm một chuỗi hoặc tổ hợp sự kiện rồi phát ra một complex event; nó gần với việc giữ một biểu thức tìm kiếm chạy liên tục hơn là gửi query ngắn vào một bảng. **Stream analytics** thường gom số lượng lớn event thành rate, rolling average hoặc so sánh giữa các khoảng thời gian. Thuật toán xác suất như Bloom filter, HyperLogLog hay ước lượng percentile có thể đổi một phần độ chính xác lấy ít RAM hơn, nhưng stream processing không mặc định xấp xỉ hay mất dữ liệu.

**Materialized view maintenance** lấy change stream để cập nhật cache, search index, warehouse hoặc bảng tổng hợp. Một view dựa trên event sourcing có thể cần toàn bộ lịch sử cần thiết; chỉ giữ một cửa sổ ngắn thường không đủ, trừ các event cũ đã được thay bằng state mới qua compaction. Cách `REFRESH MATERIALIZED VIEW` kiểu tính lại toàn bộ có thể tốn nhiều việc và chỉ mới đến lần refresh; với phép tính phù hợp, incremental view maintenance chỉ tính phần kết quả bị ảnh hưởng. Bài [materialized view và incremental maintenance](/vi/notes/database/materialized-views-and-incremental-maintenance/) đi sâu vào insert, update, delete, join và giới hạn phép tính.

**Search trên stream** đảo hướng so với search index quen thuộc: thay vì index document trước rồi chạy query, hệ thống giữ các query dài hạn và thử từng document mới với chúng. So khớp từng document với mọi query có thể chậm, nên có thể index cả query lẫn document để thu hẹp candidate. Đây là dạng xử lý riêng với việc cập nhật một search index bằng CDC.

Actor framework và RPC cũng chuyển message, nhưng không đồng nghĩa với stream processor. Actor chủ yếu tổ chức concurrency và thực thi các module giao tiếp; stream processing chủ yếu quản lý luồng dữ liệu. Actor thường gửi thông điệp tạm thời từng cặp và có thể tạo lời gọi vòng; event log lưu bền cho nhiều subscriber, còn stream pipeline thường là đồ thị phép biến đổi có input/output rõ. Một framework actor vẫn có thể xử lý stream, nhưng phải tự bổ sung retry/delivery nếu framework không bảo đảm giao message sau crash.

Các bài kế tiếp giữ các ranh giới riêng: [batch và stream](/vi/notes/messaging/batch-stream-models-and-data-integration/), [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/), [framework và checkpoint](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/), cùng [replay và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/). Queue, fan-out, event log, CDC, schema contract và processing guarantee không đồng nghĩa; khi đọc sơ đồ, hãy nhìn tác vụ, state và fault boundary của từng mũi tên.

Phần này còn mở sang [window và aggregate](/vi/notes/messaging/windows-aggregation-and-late-results/), [stream join, enrichment và state](/vi/notes/messaging/stream-joins-enrichment-and-state/), cùng [state store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/). Chúng lần lượt trả lời cách gom event theo thời gian, ghép nhiều luồng hoặc dữ liệu tham chiếu, và khôi phục state khi job dài hạn gặp lỗi.

## 33. Từ điểm nối rời rạc đến một data pipeline chung

Kafka Guide mô tả một bối cảnh lịch sử: metrics, log, activity tracking và analytics từng có các hệ thống cùng kết nối riêng, format khác nhau và khoảng trễ batch. Một broker chung hứa hẹn tách producer khỏi consumer, lưu message bền, cho nhiều consumer cùng đọc và scale theo partition.

Foreword ấn bản đầu tiên kể nguồn gốc Kafka tại LinkedIn: database đã giải quyết việc lưu và tra cứu dữ liệu, nhưng hạ tầng còn thiếu cách xử lý dòng dữ liệu liên tục. Foreword ấn bản thứ hai mở rộng bối cảnh sang một công ty có nhiều ứng dụng, microservice, database, dịch vụ SaaS và nền tảng analytics cần phối hợp theo thời gian thực. Cả hai lời dẫn đều đặt stream làm trục để nối các hệ thống thay vì bắt từng producer phải biết từng consumer.

Tác giả gọi Kafka là một **streaming platform** vì nó kết hợp ba việc trên stream: publish/subscribe để kết nối producer với consumer, lưu record để consumer có thể đọc theo tiến độ riêng, và xử lý stream để tạo stream hoặc dataset dẫn xuất. Lời tựa mô tả dữ liệu Kafka là replicated và persistent; trong hệ thống thật, độ bền phụ thuộc replication, acknowledgement, failure domain và cấu hình retention. Vì vậy gửi thành công không có nghĩa record được giữ vô thời hạn, còn lưu record không tự bảo đảm phép tính hay side effect chạy đúng một lần. Bài [replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) cùng bài [broker, log và storage](/vi/notes/messaging/kafka-brokers-logs-and-storage/) đi sâu vào các điều kiện đó.

Ba phép so sánh ấy làm nổi bật các khía cạnh khác nhau. Hệ messaging cũng publish/subscribe, còn lời tựa nhấn mạnh Kafka kết hợp phân phối với lưu trữ log bền và khả năng xử lý stream; đây là khác biệt về mô hình, không phải cam kết giữ mọi record mãi mãi hay xử lý mọi side effect đúng một lần. Hadoop cũng phân tán và xử lý dữ liệu lớn; tác giả xem Kafka như một lăng kính “Hadoop thời gian thực”, nhưng Hadoop thường chạy batch trên file đã gom còn Kafka hướng tới stream liên tục và độ trễ thấp. Hai cách xử lý có thể cùng tồn tại vì chúng phục vụ nhịp và loại workload khác nhau. ETL truyền thống trích dữ liệu từ hệ thống nguồn rồi nạp sang hệ thống đích; cách nhìn trong sách đặt event stream làm trung tâm để connector và ứng dụng tự viết cùng đọc một dòng sự kiện, chuyển dữ liệu hoặc tạo hành vi mới. Đây là các lăng kính để hiểu vai trò, không phải ranh giới tuyệt đối hay bằng chứng rằng công nghệ khác không thể hỗ trợ real-time.

Đặt stream ở trung tâm đòi hỏi đổi cách nghĩ nếu ta quen với ứng dụng request/response và database quan hệ, nơi ta thường nhìn trạng thái hiện tại trong bảng. Thay vì chỉ hỏi “bản ghi hiện tại là gì?”, ứng dụng có thể theo dõi “điều gì vừa xảy ra?” và phản ứng khi sự kiện đến. Khi business event luôn phát sinh, phản ứng gần lúc chúng xảy ra có thể giúp ứng dụng phục vụ quy trình cốt lõi và cập nhật trải nghiệm khách hàng, thay vì chỉ đợi dữ liệu được gom cho báo cáo. Tác giả xem các luồng dữ liệu này quan trọng với công ty hiện đại như dòng tiền trong báo cáo tài chính. Khả năng phối hợp publish/subscribe, lưu stream và xử lý liên tục mới tạo nên ý tưởng streaming platform; chỉ có một broker để chuyển message thì chưa có đủ ba vai trò này.

Figure 1-9 vẽ Kafka như đường lưu thông chung giữa nhiều loại nguồn và nơi sử dụng dữ liệu. Metrics, log, giao dịch và dữ liệu IoT có thể đi vào; ứng dụng online, stream processor và công việc phân tích batch có thể đọc ra hoặc đưa kết quả trở lại. Producer vì thế không cần biết chính xác ứng dụng nào đang dùng dữ liệu hay có bao nhiêu consumer. Thêm một consumer mới thường không buộc mọi producer đổi theo. Sơ đồ mô tả một data pipeline, không nói rằng mọi luồng phải có cùng schema, retention, độ trễ hay yêu cầu mất dữ liệu.

Các API và thư viện Kafka Connect, Kafka Streams được giới thiệu như công cụ giúp xây ứng dụng tích hợp và xử lý stream. Chúng không phải một runtime đầy đủ như YARN. Connect tập trung đưa dữ liệu giữa Kafka với hệ thống nguồn hoặc đích; Streams cung cấp thư viện để viết phép biến đổi liên tục. Chi tiết connector, triển khai và state của stream processor thuộc các bài chuyên sâu, còn hình 1-9 chỉ đặt chúng vào đúng vai trò trong data ecosystem.

Các ví dụ trong Chương 1 cho thấy cùng một broker có thể phục vụ những mục đích khác nhau. Activity tracking đưa thao tác người dùng tới báo cáo, hệ thống tìm kiếm hoặc mô hình phân tích. Một ứng dụng messaging tập trung có thể chuẩn hóa định dạng thông báo, gom nhiều message thành một lần gửi và áp dụng lựa chọn nhận tin của người dùng. Metrics và log có thể được đọc gần thời gian thực để cảnh báo, đồng thời được giữ cho phân tích dài hạn. Với commit log, database change có thể được công bố thành luồng để hệ thống khác cập nhật bản sao hoặc hợp nhất thay đổi. Những ví dụ này không xóa sự khác biệt giữa command, fact, metric và changelog; mỗi loại vẫn cần contract, key, retention và cách phục hồi phù hợp.

Sách dùng “stream processing” theo hai nghĩa cần tách bạch. Theo nghĩa rộng, bất cứ ứng dụng nào xử lý message trong Kafka đều có thể được xem là xử lý stream. Trong phần Use Cases, tác giả thường dùng nghĩa hẹp hơn: một ứng dụng chạy liên tục để tính toán, phân vùng lại hoặc kết hợp dữ liệu, tương tự phép xử lý map/reduce nhưng phản hồi khi dữ liệu đến thay vì đợi batch lớn. Hadoop thường được nêu làm đối chiếu cho xử lý offline. Các bài về [batch và stream](/vi/notes/messaging/batch-stream-models-and-data-integration/), [window và aggregate](/vi/notes/messaging/windows-aggregation-and-late-results/), [stream join](/vi/notes/messaging/stream-joins-enrichment-and-state/) và [checkpoint](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) đi sâu vào ranh giới thời gian, state và recovery.

Foreword ấn bản thứ hai liệt kê những hướng mở rộng từ thời điểm xuất bản: connectors và stream processing, Admin API, MirrorMaker 2, kiến trúc điều khiển dựa trên Raft, tiered storage và các lựa chọn authentication, authorization, encryption. Đây là bối cảnh sản phẩm của cuốn sách, không phải bảo đảm cho mọi phiên bản hoặc mọi cấu hình hiện tại; từng note Kafka chuyên sâu giải thích cơ chế và đánh đổi tương ứng.

Lời tựa cũng so sánh cách Kafka được triển khai và sử dụng giữa hai lần xuất bản. Theo mô tả của tác giả, thời kỳ ấn bản đầu phần lớn cụm Kafka chạy tại data center với script triển khai truyền thống; ETL và messaging là use case phổ biến, còn stream processing mới bắt đầu. Đến ấn bản thứ hai, tác giả mô tả phần lớn triển khai Kafka đã chạy trên cloud, nhiều nơi dùng Kubernetes. ETL và messaging vẫn còn, bên cạnh event-driven microservice, xử lý stream thời gian thực, IoT và pipeline machine learning. Sách minh họa các ngành cụ thể bằng xử lý bồi thường bảo hiểm, hệ thống giao dịch ở ngân hàng, gameplay thời gian thực và cá nhân hóa trong trò chơi điện tử cùng dịch vụ video streaming. Đây là bức tranh và ví dụ ở thời điểm xuất bản, không phải số liệu hiện trạng hay khuyến nghị rằng mọi workload nên chạy trên Kafka hoặc Kubernetes.

Hai lời tựa còn nêu các ước lượng phổ biến khác nhau theo thời điểm viết: lời tựa đầu tiên nói Kafka được dùng ở hàng chục nghìn tổ chức và hơn một phần ba công ty Fortune 500; lời tựa thứ hai nhớ lại ước lượng khoảng 30% ở ấn bản đầu và tuyên bố hơn 70% vào thời điểm ấn bản thứ hai. Đây là các con số tác giả dẫn theo từng lời tựa, không phải chuỗi thống kê nhất quán đã kiểm chứng hay số liệu hiện tại.

Phần nguồn gốc tại LinkedIn kể vì sao những luồng này được gom lại. Monitoring khi đó dựa nhiều vào polling, khoảng đo dài và metric không nhất quán tên gọi; activity tracking lại dùng request định kỳ và batch XML theo giờ. Việc đổi schema đòi phối hợp nhiều hệ thống, parse tốn công và dữ liệu tới quá trễ cho cảnh báo. Hai dịch vụ có nhu cầu liên quan nhưng nhịp xử lý và định dạng khác nhau, nên một backend riêng không giải quyết tốt cả hai. Các thử nghiệm với message broker sẵn có bị giới hạn về scale và độ ổn định theo cách triển khai của họ. Đây là lịch sử được sách kể, không phải đánh giá hiện trạng của những sản phẩm ấy.

Lời tựa đầu tiên kể thêm rằng Kafka đã đi từ hạ tầng nội bộ cho mạng xã hội sang các ví dụ ở quy mô ngành: nhà bán lẻ tổ chức lại quy trình quanh stream liên tục, hãng xe thu thập dữ liệu thời gian thực từ xe kết nối Internet, còn ngân hàng xem xét lại quy trình và hệ thống quanh Kafka. Đây là ví dụ tác giả nêu để cho thấy luồng dữ liệu có thể đi vào ứng dụng cốt lõi; chúng không chứng minh Kafka luôn là lựa chọn phù hợp cho mọi doanh nghiệp.

Nhóm Kafka đặt ra các mục tiêu kiến trúc có thể dùng để đọc những phần sau của sách: tách producer và consumer qua mô hình push/pull; lưu bền message để nhiều consumer có thể đọc; đạt thông lượng cao; và tăng quy mô theo lượng dữ liệu. Kafka kết hợp giao diện publish/subscribe quen thuộc với một lớp lưu trữ append-only kiểu log. Các mục tiêu đó giải thích lựa chọn thiết kế; chúng không tự bảo đảm throughput hay latency cụ thể khi thiếu cấu hình, phần cứng và workload thực tế.

Chương còn nhắc tới các mốc open source, tên người sáng lập, doanh nghiệp thương mại và số liệu quy mô theo thời điểm xuất bản. Chúng giúp hiểu lịch sử phát triển nhưng không phải kiến thức cần dùng để chọn hay vận hành Kafka hôm nay. Bài [record, topic, partition và offset trong Kafka](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/) giữ riêng phần lịch sử sản phẩm và phân biệt replication trong cluster với sao chép giữa cluster.

## 34. Tóm tắt: subscriber state quyết định ý nghĩa giao nhận


- Queue thường theo dõi message chưa ack và chia công việc giữa worker; redelivery có thể tạo duplicate.
- Pub/sub cho subscriber độc lập cùng đọc một loại dữ liệu; nhiều worker trong một subscription vẫn có thể chia tải.
- Durable log append record theo thứ tự trong partition; consumer giữ offset riêng và có thể replay trong retention.
- Partition/key xác định nơi phân phối và phạm vi ordering; topic nhiều partition không có thứ tự toàn cục.
- Retention, compaction, ack và offset là các cơ chế khác nhau; log durable không mặc định là lịch sử vĩnh viễn.
- Backlog, lag, DLQ, buffer capacity, replica, tooling và ownership đều thuộc quyết định vận hành.

Chương cũng nối durable log với xử lý phía trên nó: stream–stream join tìm event liên quan trong một khoảng thời gian; stream–table join làm giàu event bằng state hiện tại được cập nhật từ changelog; table–table join duy trì một materialized view khi một trong hai bảng đổi. Khi pipeline có state, replay và phục hồi phải giữ đúng quan hệ giữa input, state và output. Các bài [window](/vi/notes/messaging/windows-aggregation-and-late-results/), [stream join](/vi/notes/messaging/stream-joins-enrichment-and-state/), [checkpoint](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) và [correctness/exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) mở rộng từng ranh giới.

## 35. Đọc thêm và phạm vi nguồn

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chương 2, PDF tr. 39–56: topology, event types, key, table-stream duality, broker, queue/log consumer modes, retention, replay và vận hành.
- Martin Kleppmann, *Designing Data-Intensive Applications*, ấn bản 2, Chương 12, PDF tr. 511–562: event streams, messaging, log-based broker, CDC, immutability, stream processing, time, joins và fault tolerance. Bài này dùng pp.511–526 cho nền queue/log, replay và mối liên hệ log–database; CDC từ p.527 trở đi cùng processing chi tiết được nối sang các bài chuyên sâu.
- Gwen Shapira và cộng sự, *Kafka: The Definitive Guide*, ấn bản 2, Foreword ấn bản thứ hai và Foreword ấn bản đầu tiên, PDF tr. 7–13, cùng Chương 1, PDF tr. 22–47: data in motion, streaming platform, pub/sub, topic, partition, producer/consumer, retention, use case và nguồn gốc Kafka.
- [Message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) giải thích ý nghĩa và hợp đồng của payload.
- [Outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích cách ghi state cùng ý định phát event trong một transaction.

Các con số về tải, thời gian dừng Analytics và retention trong ví dụ là giả định dạy học. Với hệ thống thật, hãy thay chúng bằng throughput, dung lượng, replay window, latency mục tiêu và fault model đã đo.
