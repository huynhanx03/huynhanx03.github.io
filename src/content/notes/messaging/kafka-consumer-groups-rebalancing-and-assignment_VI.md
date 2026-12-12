---
title: "Consumer group, phân công partition và rebalance"
category: "Messaging"
tags: ["kafka", "consumer-group", "rebalance", "partition-assignment", "scaling"]
description: "Theo dõi quyền sở hữu partition qua lúc consumer tham gia, chậm, rời nhóm hoặc khởi động lại; từ đó hiểu rebalance bảo vệ việc phân công ra sao và ứng dụng cần tự bảo vệ tác dụng đang chạy thế nào."
updated: 2026-11-26
translationKey: "messaging/kafka-consumer-groups-rebalancing-and-assignment"
draft: false
---

Một consumer xử lý được dữ liệu của một partition. Khi cần tăng năng lực, ta thường chạy thêm consumer. Nhưng nếu hai instance cùng xử lý một partition trong cùng một group, thứ tự và quyền sở hữu sẽ trở nên mơ hồ. Kafka giải quyết bài toán đó bằng consumer group: mỗi partition được giao cho một thành viên tại một thời điểm, còn group coordinator tổ chức việc bàn giao khi thành viên hoặc đăng ký thay đổi.

Điểm khó nằm ở chỗ một consumer có thể chậm hoặc mất kết nối trong khi công việc cũ vẫn còn chạy. Kafka có thể chuyển partition sang instance khác, nhưng không thể tự dừng một lệnh ghi database mà instance cũ đã gửi đi. Muốn hiểu rebalance an toàn, ta cần phân biệt quyền sở hữu do Kafka quản lý với tác dụng nghiệp vụ do ứng dụng quản lý.

## 1. Consumer group chia việc; group khác vẫn đọc độc lập

Một consumer group là một tập consumer cùng phối hợp đọc topic. Với một partition, Kafka giao quyền đọc cho tối đa một consumer trong group tại một thời điểm. Nhờ vậy các thành viên chia tải mà không cố ý xử lý trùng cùng một partition.

Đây là mô hình **consumer group cổ điển**. Tài liệu Kafka 4.4 còn có Share Consumer API: nhiều thành viên trong share group có thể nhận các record khác nhau từ cùng partition bằng khóa nhận tạm thời, rồi acknowledge, release hoặc reject record. Đổi lại, cách này không giữ thứ tự xử lý theo partition như mô hình cổ điển. Share group cần broker/client có hỗ trợ; hãy xác minh phiên bản trước khi áp dụng. Xem [Kafka 4.4 Share Consumer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html).

Group khác là một lượt tiêu thụ độc lập. Ví dụ group `billing` có thể đọc một sự kiện để cập nhật hóa đơn, còn group `analytics` đọc chính sự kiện đó để tính báo cáo. Kafka giữ log để các group theo dõi checkpoint riêng; một group đọc record không làm record biến mất khỏi các group còn lại.

Có thể hình dung mỗi group như một người đăng ký logic. Các consumer cùng group chia partition với nhau; mỗi group khác lại tự nhận đủ luồng record theo tiến độ riêng. Vì thế, thêm consumer vào `billing` là chia việc trong bộ phận billing, còn tạo group `analytics` là cho một ứng dụng khác đọc toàn bộ luồng.

## 2. `group.id` đặt tên cho nhóm phối hợp

Các consumer dùng cùng `group.id` xin chia partition và dùng offset đã commit của group. Consumer có `group.id` khác được Kafka xem là một nhóm khác, nên có thể đọc cùng topic từ checkpoint riêng.

`group.id` không phải tên topic, cũng không phải mã của một consumer process. Nếu mỗi lần triển khai ta vô tình đổi `group.id`, ứng dụng có thể tạo ra một nhóm mới không có checkpoint cũ và bắt đầu theo chính sách `auto.offset.reset`. Nếu hai môi trường cần tiến độ riêng, dùng group ID riêng là chủ ý; nếu muốn tiếp tục đúng tiến độ, giữ group ID ổn định.

## 3. Partition là đơn vị sở hữu và đơn vị song song

Trong cùng một group, một partition chỉ có một owner tại một thời điểm. Các record trong partition có thứ tự, vì vậy một consumer có thể xử lý tuần tự từng partition rồi tận dụng song song giữa nhiều partition.

Quy tắc này đặt giới hạn tự nhiên cho năng lực: số consumer đang có partition không thể vượt số partition mà group cần đọc. Hình 4-1 đến 4-4 dùng một topic có bốn partition để minh họa:

| Consumer trong group | Cách chia minh họa | Điều cần hiểu |
| --- | --- | --- |
| 1 | Một consumer đọc cả bốn partition | Một tiến trình có thể sở hữu nhiều partition. |
| 2 | Mỗi consumer đọc hai partition | Group chia việc giữa các member. |
| 4 | Mỗi consumer đọc một partition | Bốn partition cho phép tối đa bốn consumer cùng có việc. |
| 5 | Bốn consumer nhận partition; một consumer rảnh | Consumer dư không tạo thêm năng lực đọc. |

Đây là sơ đồ minh họa cho một topic; khi có nhiều topic hoặc assignment strategy khác, Kafka quyết định cách phân cụ thể. Cốt lõi vẫn vậy: một partition có tối đa một owner trong group tại một thời điểm, nên không thể tăng song song bên trong partition đó bằng cách thêm consumer.

## 4. `subscribe()` yêu cầu Kafka quản lý assignment

Với `subscribe()`, ứng dụng khai báo topic hoặc mẫu tên topic mình muốn đọc. Consumer tham gia group, gửi subscription và để cơ chế group quản lý việc phân công partition. Khi topic hoặc thành viên thay đổi, assignment có thể được tính lại.

`assign()` là lựa chọn khác: ứng dụng tự chỉ định các `TopicPartition` cụ thể. Nó hữu ích khi công cụ vận hành hoặc một coordinator khác kiểm soát phạm vi đọc. Đổi lại, Kafka không tự chia partition giữa các instance theo group protocol. `subscribe()` và `assign()` vì thế khác nhau ở nơi quyết định quyền sở hữu, không chỉ khác cách viết API.

Trong `classic` protocol mà sách mô tả, một consumer gửi yêu cầu tham gia tới group coordinator. Một member được chọn làm group leader; client-side assignor của member này tính assignment từ subscription của cả nhóm, rồi kết quả được coordinator gửi lại cho từng consumer. Group leader ở đây là một consumer làm phép tính phân công, còn coordinator là broker quản lý membership. Kafka 4.4 có thêm `consumer` protocol, nơi assignment chuyển sang server-side assignor; xem mục 18 để không nhầm hai mô hình.

## 5. Membership thay đổi thì assignment cần được xem lại

Một group phải tính lại assignment khi có điều gì làm tập thành viên hoặc tập partition cần đọc thay đổi. Ví dụ: consumer mới tham gia, consumer rời đi, subscription đổi, hoặc topic được thêm partition. Kafka gọi quá trình phân công lại này là rebalance.

Rebalance không phải lỗi tự thân. Nó là thời điểm group đồng bộ lại câu trả lời cho câu hỏi “consumer nào sở hữu partition nào?”. Tuy nhiên, trong lúc bàn giao, consumer có thể tạm dừng công việc liên quan; rebalance thường xuyên làm giảm thời gian xử lý hữu ích và khiến cache cục bộ phải nạp lại.

## 6. Eager rebalance dừng rộng để phân công lại

Trong eager protocol, các consumer đang tham gia thu hồi toàn bộ partition assignment trước khi nhận assignment mới. Cách làm này dễ lý giải: mọi owner cũ nhường quyền, rồi group phát kết quả mới. Đổi lại, những partition thực ra không cần di chuyển cũng có thể bị dừng rồi giao lại.

Hãy hình dung bốn partition đang chia đều cho hai consumer. Khi thêm consumer thứ ba, chỉ cần chuyển một phần công việc. Eager rebalance vẫn có thể thu hồi cả bốn partition trước. Trong khoảng đó, group chịu một lần dừng rộng hơn mức thay đổi thực tế.

## 7. Cooperative rebalance chỉ bàn giao phần cần di chuyển

Cooperative rebalance cho phép giữ nguyên những partition vẫn thuộc đúng owner, chỉ thu hồi các partition thật sự cần chuyển. Figure 4-7 minh họa một partition được bàn giao trong khi các partition còn lại tiếp tục được xử lý. Consumer cũ ngừng sở hữu partition trước khi consumer mới bắt đầu dùng nó; nếu cần, group hoàn tất việc chuyển trong nhiều vòng thay vì thu hồi cả assignment cùng lúc.

Đây là cách giảm vùng gián đoạn, không phải cách bỏ qua việc bàn giao. Ứng dụng vẫn cần dừng công việc cũ trên partition sắp rời, lưu tiến độ an toàn và chuẩn bị trạng thái cho partition mới. Khi dùng `CooperativeStickyAssignor`, mọi consumer trong group phải hỗ trợ cùng cooperative protocol; không nên đổi assignor tùy tiện giữa các phiên bản đang chạy.

## 8. Static membership giữ danh tính qua lần khởi động lại

Mặc định, consumer tham gia như dynamic member: nếu process biến mất, coordinator phải phát hiện thành viên đã rời nhóm rồi tính lại assignment. Với một dịch vụ khởi động lại thường xuyên, việc thay một process trong thời gian ngắn cũng có thể gây một vòng rebalance không cần thiết.

Kafka Java có thể dùng `group.instance.id` để khai báo danh tính ổn định của một thành viên. Khi process khởi động lại với cùng group và cùng instance ID, Kafka có thể nhận ra đó là thành viên quen thuộc thay vì một thành viên hoàn toàn mới. Mỗi ID phải đại diện cho tối đa một instance đang hoạt động trong group; nếu hai process cùng nhận một ID, danh tính không còn phân biệt được.

## 9. Static membership giảm rebalance nhưng làm chậm phát hiện mất hẳn

Static membership hữu ích khi một instance chỉ tạm dừng để restart hoặc deploy. Khi consumer đóng, coordinator không nhất thiết chuyển partition ngay: nó có thể giữ chỗ cho static member đến khi session timeout hết, để instance quay lại với cùng `group.instance.id`. Nhờ vậy group tránh một số lần rebalance do gián đoạn ngắn.

Cùng cơ chế đó tạo ra một đánh đổi: nếu process đã chết hẳn, các thành viên còn lại có thể phải chờ timeout trước khi nhận partition. Tăng thời gian chờ làm restart ngắn ít gây xáo trộn hơn, nhưng cũng kéo dài thời gian phát hiện lỗi thật. Chọn `group.instance.id` và timeout theo mục tiêu khôi phục của dịch vụ, không bật static membership chỉ vì tên cấu hình nghe có vẻ ổn định.

## 10. Heartbeat và session timeout đo membership

Với `group.protocol=classic`, consumer gửi heartbeat để coordinator biết thành viên còn tham gia group. `session.timeout.ms` là khoảng thời gian coordinator chờ heartbeat trước khi coi thành viên đã mất. `heartbeat.interval.ms` đặt nhịp gửi heartbeat; nó thường nhỏ hơn session timeout để có cơ hội thử lại khi một heartbeat bị trễ.

Trong Kafka Java 4.4, mặc định `group.protocol` vẫn là `classic`; `heartbeat.interval.ms` mặc định 3 giây và `session.timeout.ms` mặc định 45 giây. Đây là giá trị của Java client/broker ở phiên bản được nêu, không phải hằng số của mọi ngôn ngữ hay mọi cấu hình Kafka. Với protocol `consumer`, các timer tương ứng do broker kiểm soát; xem mục 18.

## 11. `max.poll.interval.ms` theo dõi việc ứng dụng tiếp tục gọi `poll()`

Heartbeat cho biết consumer còn trao đổi với coordinator; nó không chứng minh ứng dụng đã xử lý xong record. `max.poll.interval.ms` đặt giới hạn cho khoảng cách giữa các lần `poll()` khi consumer dùng group management. Nếu ứng dụng nhận batch rồi xử lý quá lâu mà không poll lại, Kafka có thể xem thành viên không còn tiến triển và bắt đầu chuyển partition.

Ví dụ, consumer vẫn gửi heartbeat nhưng một handler bị kẹt khi gọi dịch vụ bên ngoài. Từ góc nhìn kết nối, process còn sống; từ góc nhìn xử lý, nó không quay lại poll. Vì vậy hãy giới hạn lượng công việc mỗi poll, đặt timeout cho I/O, hoặc tổ chức worker sao cho vòng poll tiếp tục đúng nhịp mà vẫn không commit vượt phần xử lý đã hoàn tất. Chi tiết về batch và offset nằm trong [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/).

Với static member có `group.instance.id`, vượt `max.poll.interval.ms` cũng không nhất thiết làm partition được giao lại ngay. Client ngừng heartbeat; việc reassignment chờ session timeout — `session.timeout.ms` với `classic`, hoặc `group.consumer.session.timeout.ms` do broker quản lý với `consumer`. Cách này giống khi static member tắt: giảm rebalance vì gián đoạn ngắn, nhưng có thể kéo dài thời gian khôi phục nếu member đã mất thật.

## 12. `ConsumerRebalanceListener` báo ranh giới bàn giao

Khi dùng group-managed subscription, ứng dụng có thể đăng ký `ConsumerRebalanceListener`. Callback cho ứng dụng biết partition nào sắp rời, partition nào vừa được giao hoặc partition nào đã mất. Đây là nơi thu dọn trạng thái cục bộ và chuẩn bị owner mới, chứ không phải nơi yêu cầu Kafka chờ vô hạn cho một tác vụ nghiệp vụ.

Các callback chạy bên trong `poll()` trên thread sở hữu consumer; lời gọi lồng tới consumer thường được thực hiện trên chính thread đó. `onPartitionsAssigned` chạy sau khi rebalance hoàn tất và trước lần fetch tiếp theo, để ứng dụng nạp state hoặc chuẩn bị position. Callback báo phần partition mới được giao; với cooperative protocol, đó thường chỉ là phần thay đổi chứ không phải toàn bộ assignment. Kafka Java gọi `onPartitionsAssigned` sau mỗi rebalance, kể cả khi tập partition mới rỗng, nên callback này cũng có thể báo rằng rebalance vừa xong.

Giữ công việc callback ngắn và có giới hạn thời gian để ứng dụng quay lại `poll()` đúng nhịp. Nếu callback ném exception, exception được truyền ra từ `poll()`; việc đó không hủy hay từ chối assignment vừa được Kafka tính.

## 13. `revoked` khác `lost`

`onPartitionsRevoked` là bàn giao có trật tự: consumer biết mình sắp nhường một số partition và có cơ hội commit tiến độ an toàn, flush state hoặc đóng tài nguyên. Trong eager protocol, callback bắt đầu rebalance và có thể nhận toàn bộ assignment; với cooperative protocol, nó chỉ nhận các partition thực sự bị thu hồi, nên có thể không chạy nếu consumer không mất partition nào. Khi việc bàn giao diễn ra bình thường, owner cũ chạy callback trước khi owner mới được báo assignment.

`onPartitionsLost` báo tình huống muộn hơn: consumer nhận ra partition đã có thể thuộc owner khác, chẳng hạn session hết hạn hoặc group mất membership đột ngột. Lúc này không nên giả định mình còn quyền commit offset cho partition đó. Hãy dừng hoặc fencing công việc cục bộ cũ thay vì ghi đè tiến độ của owner hiện tại. Mặc định API có thể chuyển xử lý `lost` sang callback `revoked`; override riêng nếu ứng dụng cần phân biệt hai trường hợp và không muốn cố commit khi quyền đã mất.

Đây là chỗ cần để ý khác biệt phiên bản: sách giới thiệu `onPartitionsLost` trong ngữ cảnh cooperative rebalance, còn tài liệu Kafka Java 4.4 mô tả nó như đường xử lý bất thường khi consumer phát hiện đã mất ownership, chẳng hạn session hết hạn hoặc lỗi membership nghiêm trọng. Hãy kiểm tra API client và protocol đang chạy trước khi dựa vào callback này.

## 14. Chỉ chốt tiến độ đã bền vững trước khi nhường partition

Trong callback thu hồi partition, ứng dụng có thể commit offset nếu biết chính xác phần nào đã hoàn tất. “Consumer đã nhận record” không đồng nghĩa “database đã lưu tác dụng”. Nếu worker xử lý song song, chỉ commit phần liên tục đã hoàn thành trong partition; không nhảy qua một record còn đang retry. Callback phải giới hạn thời gian cho việc chờ worker hoặc flush state, vì nó nằm trong luồng rebalance và không phải cơ chế khóa group vô thời hạn.

Nếu commit thất bại vì group đã đổi owner, đừng coi lỗi đó như một chi tiết có thể bỏ qua rồi tiếp tục ghi nhận thành công. Cần để checkpoint cũ còn hiệu lực để record có thể được đọc lại, sau đó bảo vệ tác dụng nghiệp vụ bằng idempotency hoặc inbox. Phân tích đầy đủ thứ tự commit và side effect nằm trong note về [poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/).

## 15. Rebalance không tự dừng worker cũ

Giả sử consumer A bắt đầu xử lý record của partition 2 rồi bị treo. Coordinator chuyển partition 2 cho consumer B; B tiếp tục đọc từ checkpoint đã commit. Nếu A tỉnh lại sau đó, lệnh database mà A gửi trước khi bị chuyển quyền vẫn có thể hoàn tất. Kafka quản lý assignment, nhưng không tự hủy request đang chạy ở database hay dịch vụ khác.

Ứng dụng cần xử lý ranh giới này ở nơi tạo tác dụng: truyền cancellation khi có thể, kiểm tra quyền sở hữu trước khi ghi, dùng token/epoch để từ chối owner cũ nếu hệ thống hỗ trợ, và làm side effect lặp an toàn. Những biện pháp đó bổ sung cho rebalance; chỉ dựa vào callback không bảo đảm worker cũ đã dừng.

## 16. Assignment strategy chọn cách phân phối và giữ chỗ

Các strategy khác nhau tối ưu điều khác nhau. Giả sử hai consumer C1, C2 cùng subscribe hai topic T1, T2; mỗi topic có partition 0, 1, 2:

| Strategy | Cách phân công | Hệ quả cần hiểu |
| --- | --- | --- |
| `RangeAssignor` | Chia từng topic thành các dải partition liên tiếp. C1 nhận T1-0, T1-1, T2-0, T2-1; C2 nhận T1-2, T2-2. | Mỗi topic được xét riêng, nên dù có sáu partition và hai consumer, tải theo số partition có thể lệch 4–2. |
| `RoundRobinAssignor` | Xếp partition của các topic thành một danh sách rồi giao luân phiên từng partition. | Với ví dụ và subscription giống nhau, mỗi consumer nhận ba partition; subscription khác nhau có thể làm kết quả kém đều hơn. |
| `StickyAssignor` | Tìm assignment cân bằng nhưng giữ lại tối đa các partition đang có owner khi group thay đổi. | Ít di chuyển partition giúp giảm việc dừng consumer và nạp lại cache; số partition cân bằng không đảm bảo workload bằng nhau. |
| `CooperativeStickyAssignor` | Giữ mục tiêu cân bằng và ít di chuyển của Sticky, đồng thời bàn giao theo cooperative rebalance. | Partition không cần đổi owner có thể tiếp tục được xử lý; các partition phải chuyển vẫn cần hoàn tất bàn giao. |

Strategy tốt phụ thuộc cấu trúc topic, số partition, subscription, tải của từng partition, chi phí chuyển cache và protocol mọi member hỗ trợ. Đừng chỉ nhìn tổng số partition mỗi consumer; hãy xem lag và thời gian xử lý theo partition.

## 17. Nhiều consumer hơn partition không làm tăng thông lượng

Một consumer group không thể xử lý song song một partition bằng cách gán nó cho nhiều thành viên. Khi số consumer lớn hơn số partition đang được subscribe, một số consumer sẽ không có partition; Figure 4-4 minh họa năm consumer cùng đọc một topic chỉ có bốn partition. Tăng số member chỉ giúp đến khi các partition có owner phù hợp.

Nếu một ứng dụng cần xử lý luồng nhanh hơn, thêm consumer vào cùng group chỉ có ích khi còn partition để giao. Nếu một ứng dụng khác cũng cần đọc mọi sự kiện, hãy tạo group riêng: group mới nhận toàn bộ luồng theo checkpoint riêng, thay vì lấy mất partition của group hiện có. Hai cách mở rộng này giải quyết hai nhu cầu khác nhau.

Nếu một partition nóng hơn phần còn lại, assignment cân bằng theo số partition vẫn có thể tạo ra tải lệch. Một consumer nhận hai partition nặng có thể chậm hơn consumer nhận nhiều partition nhẹ. Hãy đo lag theo partition, thời gian xử lý, phân bố key và thời gian rebalance trước khi kết luận cần tăng số instance.

## 18. Kafka 4.4 có hai group protocol cần phân biệt

`classic` là protocol truyền thống. Client dùng `partition.assignment.strategy`; heartbeat và session timeout được cấu hình qua `heartbeat.interval.ms` và `session.timeout.ms`. `consumer` là protocol mới theo KIP-848: Kafka 4.0 đưa nó lên GA, thiết kế phân công theo từng phần và không cần một rào đồng bộ toàn group như protocol cũ.

Trong Kafka 4.4, Java consumer vẫn mặc định `group.protocol=classic`; muốn dùng protocol mới phải đặt `group.protocol=consumer`, và broker phải hỗ trợ. Với `classic`, `partition.assignment.strategy` mặc định liệt kê `RangeAssignor` trước `CooperativeStickyAssignor`, nên Range được ưu tiên; cấu hình cũng cho phép chuyển dần sang cooperative assignor theo hướng dẫn nâng cấp.

Khi dùng `consumer`, heartbeat/session và assignor được điều khiển phía broker; cấu hình `heartbeat.interval.ms`, `session.timeout.ms` và `partition.assignment.strategy` của client không còn áp dụng. Server-side assignor có `uniform` và `range`; Kafka 4.4 ánh xạ `RangeAssignor` sang `range`, còn `RoundRobinAssignor`, `StickyAssignor` và `CooperativeStickyAssignor` sang `uniform`. Vì thế, tên class của classic client không phải danh sách assignor để cấu hình cho protocol mới. Hai protocol cùng giải quyết membership và assignment nhưng có cấu hình, callback và khả năng tương thích khác nhau.

## 19. Nâng cấp protocol là thay đổi hành vi của cả group

Trước khi đổi `group.protocol`, kiểm tra phiên bản broker và client, assignor hiện tại, metadata tùy chỉnh, callback, cách deploy và khả năng quay lui. Kafka 4.4 hỗ trợ đưa group từ `classic` sang `consumer`; có thể chuyển offline khi group rỗng, hoặc nâng cấp online trong điều kiện tương thích mà tài liệu nêu. Không trộn giả định về `partition.assignment.strategy` của classic với cấu hình server-side của consumer protocol.

Sau rollout, quan sát số lần rebalance, thời gian group ổn định, lag theo partition, consumer bị loại vì quá thời gian poll và lỗi commit khi mất assignment. Nếu hệ thống phụ thuộc state cục bộ lớn, thử một thay đổi nhỏ và kiểm tra quy trình phục hồi trước khi áp dụng cho mọi group. Tài liệu [Consumer Rebalance Protocol của Kafka 4.4](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/) mô tả giới hạn và đường chuyển protocol; [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/) cùng [Group Configs](https://kafka.apache.org/44/configuration/group-configs/) ghi cấu hình client và broker.

## 20. Tóm tắt: Kafka chuyển quyền; ứng dụng bảo vệ công việc

Consumer group là một lượt đọc logic được chia giữa các member; group ID khác tạo một lượt đọc độc lập cho ứng dụng khác. Số partition giới hạn số member cùng có việc, còn nhóm member, topic hoặc subscription thay đổi sẽ kích hoạt rebalance. Eager protocol có thể thu hồi toàn bộ assignment; cooperative protocol chỉ chuyển phần cần thiết. Static membership giảm xáo trộn khi restart ngắn nhưng có thể làm chậm phát hiện process chết. Heartbeat theo dõi membership, còn `max.poll.interval.ms` theo dõi nhịp ứng dụng gọi `poll()`.

Trước khi partition rời consumer, hãy chốt phần xử lý đã bền vững và dừng công việc cục bộ có thể gây tác dụng sau khi mất quyền. Khi partition đã lost, đừng giả định callback cũ vẫn được phép commit. Kafka không thể tự bảo vệ database trước một worker cũ còn chạy; idempotency, fencing và kiểm tra quyền ghi thuộc về thiết kế ứng dụng.

Tài liệu nền là Chapter 4, PDF pp.135–188, của *Kafka: The Definitive Guide*, 2nd edition; các trang và Figures 4-1 đến 4-9 đã được đọc, kiểm tra. Những đoạn về static membership, rebalance và protocol được đặt ở đây; W174 tập trung vào poll, offset và commit. Các mặc định và hành vi Java hiện hành được đối chiếu riêng với tài liệu Kafka 4.4, không áp dụng đại trà cho mọi client.

Tài liệu hiện hành: [KafkaConsumer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html), [Consumer Rebalance Protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Group Configs](https://kafka.apache.org/44/configuration/group-configs/), [ConsumerRebalanceListener Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRebalanceListener.html), [CooperativeStickyAssignor Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/CooperativeStickyAssignor.html), và [StickyAssignor Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/StickyAssignor.html). Bài tập tình huống trong note là ví dụ suy luận; không có cluster hay chương trình consumer nào được chạy.
