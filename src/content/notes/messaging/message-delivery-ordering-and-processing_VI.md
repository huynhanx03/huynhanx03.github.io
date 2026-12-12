---
title: "Giao nhận, thứ tự và hoàn tất xử lý message"
category: "Messaging"
tags: ["messaging", "delivery-semantics", "ordering", "consumer", "reliability"]
description: "Theo dõi một message từ lúc được ghi vào log đến side effect và checkpoint để hiểu at-most-once, at-least-once, thứ tự theo key, lỗi crash và cách phục hồi."
updated: 2026-11-18
translationKey: "messaging/message-delivery-ordering-and-processing"
draft: false
---

Một consumer nhận sự kiện **OrderPaid** và ghi khoản thanh toán vào hệ thống kế toán. Database đã lưu khoản ghi, nhưng process dừng trước khi consumer ghi vị trí đã xử lý vào broker. Khi chạy lại, consumer đọc lại sự kiện. Nếu ghi thêm một khoản nữa, khách bị tính hai lần; nếu consumer ghi checkpoint quá sớm, một lần dừng khác có thể khiến khoản ghi chưa từng được tạo nhưng sự kiện lại bị bỏ qua.

Để phân tích tình huống này, phải tách ba việc thường bị gộp thành “xử lý message”: broker giao record, ứng dụng tạo tác dụng nghiệp vụ, và ứng dụng ghi nhận tiến độ để biết lần sau nên đọc từ đâu. Thứ tự giữa ba việc ấy quyết định ta có thể mất việc hay làm lặp việc. Các bài [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) giải thích cách broker lưu và phân phối record; bài này theo tiếp ranh giới xử lý, thứ tự, retry và phục hồi.

## 1. Một message đi qua nhiều ranh giới

Ta dùng một record giả lập: **PaymentCaptured**, **eventId = E-901**, **orderId = O-81**, số tiền **42.00**. Billing nhận record và cần lưu một dòng giao dịch; sau đó consumer ghi checkpoint để broker biết vị trí nào đã được xử lý.

Hai thao tác ở hai hệ thống khác nhau: dòng giao dịch nằm trong database của Billing, còn checkpoint nằm trong broker. Nếu không có một transaction chung bao trùm cả hai, không thể mặc định chúng cùng thành công hoặc cùng thất bại. Mỗi lần consumer chuyển từ một ranh giới sang ranh giới kế tiếp đều mở ra một khe crash.

## 2. Được giao không đồng nghĩa đã xử lý xong

**Delivery** mô tả việc một record được đưa tới consumer. **Processing** mô tả những gì ứng dụng làm sau khi nhận record: kiểm tra dữ liệu, tính toán, ghi database, gọi dịch vụ khác hoặc phát record mới. **Checkpoint** lưu vị trí tiến độ để lần chạy sau tiếp tục.

Consumer có thể nhận được record nhưng chưa làm gì; đã tính toán nhưng chưa ghi kết quả; đã ghi kết quả nhưng chưa checkpoint; hoặc đã checkpoint trước khi kết quả bền vững. Vì vậy, câu “broker giao thành công” chỉ nói về một đoạn của luồng, không tự chứng minh tác dụng nghiệp vụ đã hoàn tất.

## 3. Đặt tên các trạng thái trước khi phân tích crash

Trong ví dụ, ta theo dõi bốn dấu mốc:

| Ký hiệu | Trạng thái |
|---|---|
| `R` | Consumer đã đọc record **E-901** |
| `E` | Tác dụng nghiệp vụ đã bền trong database |
| `C` | Checkpoint đã ghi qua record này |
| `A` | Ứng dụng đã nhận được xác nhận cho checkpoint |

`E` và `C` thuộc hai hệ thống lưu trữ riêng. Kết quả ghi checkpoint có thể chưa rõ với consumer khi kết nối đứt: broker có thể đã ghi nhưng response bị mất, hoặc chưa ghi. Khi kết quả chưa biết, consumer cần đọc trạng thái tiến độ hoặc chạy theo cơ chế retry an toàn; không nên giả định timeout có nghĩa thao tác chắc chắn thất bại.

## 4. Cùng một crash tạo ra mất việc hoặc làm lặp việc

Xét hai thứ tự:

| Thứ tự thao tác | Nếu process dừng giữa hai bước | Kết quả khi chạy lại |
|---|---|---|
| Ghi `C` rồi mới tạo `E` | Checkpoint đã đi qua record nhưng tác dụng chưa xảy ra | Record bị bỏ qua; có thể mất khoản ghi |
| Tạo `E` rồi mới ghi `C` | Tác dụng đã xảy ra nhưng checkpoint còn cũ | Record được đọc lại; có thể tạo khoản ghi lần nữa |

Không có vị trí đặt hai thao tác tuần tự nào xóa được cả hai khe crash. Thứ tự đầu nghiêng về không lặp nhưng có thể mất việc; thứ tự sau nghiêng về không bỏ sót nhưng chấp nhận xử lý lại. Muốn xử lý lặp mà không lặp tác dụng, cần thêm ranh giới transaction chung hoặc thiết kế side effect có thể nhận ra lần lặp.

## 5. At-most-once chọn tránh xử lý lặp

Với cách làm **at-most-once**, consumer ghi checkpoint trước khi thực hiện tác dụng. Nếu ghi checkpoint thành công rồi process dừng trước lúc lưu giao dịch, lần chạy sau bỏ qua record đó. Một sự kiện có thể không tạo ra kết quả nghiệp vụ nào.

Cách này chỉ phù hợp khi mất một số lần xử lý được chấp nhận, ví dụ một metric có thể dựng lại từ mẫu mới hơn. Nó không phù hợp với khoản thanh toán chỉ vì “không muốn bị trùng”: không trùng nhưng cũng không ghi nhận giao dịch là sai theo yêu cầu ban đầu.

## 6. At-least-once chọn tránh bỏ sót, chấp nhận giao lại

Với **at-least-once**, consumer chỉ tiến checkpoint sau khi tác dụng được xác nhận. Nếu process dừng sau khi database đã ghi nhưng trước checkpoint, broker giao lại record. Consumer có một cơ hội khác để hoàn tất, nhưng phải xử lý khả năng tác dụng trước đã thành công.

Đây là lựa chọn phổ biến khi record không được bỏ qua âm thầm và consumer có cách chịu được lần giao lại. “At least once” nói rằng một record có thể được xử lý một hoặc nhiều lần theo luồng retry; nó không có nghĩa mỗi lần chắc chắn hoàn thành, cũng không bảo vệ một API thanh toán bên ngoài khỏi việc bị gọi lặp.

## 7. Exactly-once phải nói rõ ranh giới nào được tính

Tên **exactly-once** thường khiến người đọc hình dung toàn hệ thống tạo đúng một tác dụng. Nhưng một broker chỉ có thể phối hợp nguyên tử những trạng thái nằm trong ranh giới nó quản lý hoặc một transaction được hỗ trợ cụ thể. Kafka có cơ chế transaction để phối hợp việc đọc offset và ghi record đầu ra trong Kafka; điều đó không tự bao trùm một database kế toán hay cổng thanh toán bên ngoài.

Vì vậy phải hỏi: đúng một lần đối với record đầu ra nào, offset nào, trong transaction nào, và đối với side effect ở hệ thống nào? Bài [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích vì sao lưu trạng thái và ý định phát event cần một ranh giới bền; bài về inbox và idempotency sẽ đi sâu cách bảo vệ tác dụng cục bộ khi consumer nhận lặp.

## 8. Side effect làm ranh giới trở nên quan trọng

Một phép biến đổi thuần túy như đổi chữ hoa có thể chạy lại mà không làm hệ thống bên ngoài nhận thêm một khoản tiền. Gửi email, trừ tồn kho, tạo hóa đơn hoặc gọi API thanh toán là **side effect**: mỗi lần chạy có thể để lại một dấu vết mới bên ngoài.

Để chịu được giao lại, hệ thống thường dùng một định danh nghiệp vụ ổn định, chẳng hạn **eventId**, và lưu nó cùng tác dụng trong cùng transaction database. Khi record đến lại, consumer tra cứu định danh đã xử lý và không tạo tác dụng lần nữa. Nếu side effect nằm ở API bên ngoài, cần xem API có hỗ trợ idempotency key hay không; chỉ ghi **eventId** trong database riêng không thể hoàn tác một lời gọi đã thành công ở nơi khác.

## 9. Độ tin cậy là thuộc tính của cả đường đi

Một record có thể mất trước khi broker xác nhận nó, bị loại khỏi bản sao còn sống, bị consumer checkpoint quá sớm, hoặc được giao lại sau khi tác dụng đã xảy ra. Vì thế độ tin cậy phụ thuộc ít nhất vào producer, broker, bản sao, cấu hình, consumer, checkpoint và nơi lưu side effect.

Một cấu hình broker tốt không cứu được producer đã bỏ response lỗi; retry của producer không cứu được consumer đã commit trước khi ghi kết quả; checkpoint đúng cũng không giúp nếu retention đã xóa record cần đọc lại. Ta phải chọn mỗi ranh giới theo yêu cầu về mất dữ liệu, trùng tác dụng, độ trễ và khả năng sẵn sàng.

## 10. Replication giúp broker chịu lỗi bản sao

Kafka lưu partition trên một leader và có thể có nhiều replica. Replica đang theo kịp tập replica đồng bộ được gọi là **ISR** trong mô hình của sách. Replication giúp một broker khác có thể tiếp tục khi máy đang giữ leader hỏng, nhưng số replica tự nó không cho biết producer đã chờ bao nhiêu bản sao trước khi nhận thành công.

Replication factor lớn hơn thường tăng khả năng còn bản sao dùng được, đồng thời tiêu thụ thêm đĩa và băng thông mạng. Vị trí đặt replica cũng quan trọng: nhiều bản sao cùng một miền lỗi không bảo vệ tốt trước sự cố làm hỏng cả miền đó. Chi tiết phân vùng, election và ISR sẽ được phân tích riêng trong bài về replication và acknowledgements của Kafka.

## 11. Bầu leader sạch và không sạch đổi hai loại rủi ro

Nếu leader hỏng, một replica đang theo kịp thường là ứng viên phù hợp hơn để tiếp quản. **Unclean leader election** cho phép một replica không còn nằm trong ISR được bầu trong một số tình huống. Replica đó có thể thiếu phần đuôi mà leader cũ đã ghi, nên record mà consumer từng thấy có thể không còn trong lịch sử mới.

Cho phép bầu replica lệch nhịp có thể giúp partition hoạt động trở lại sớm hơn; giữ yêu cầu bầu sạch ưu tiên tính nhất quán dữ liệu nhưng có thể khiến partition tạm thời không phục vụ. Nếu leader cũ đã nhận record mà replica được bầu không có, các consumer có thể từng thấy hai lịch sử khác nhau; khi replica cũ nhập lại, phần log lệch có thể bị cắt bỏ. Đây là lựa chọn giữa tính sẵn sàng và nguy cơ mất phần dữ liệu đã lệch, không phải nút bật “an toàn” miễn phí. Ý nghĩa chính xác phụ thuộc phiên bản và cấu hình Kafka; bài [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) có trace offset cụ thể.

## 12. Minimum ISR đặt điều kiện cho ghi mới

**min.insync.replicas** đặt số replica đồng bộ tối thiểu cần có để một lần ghi được chấp nhận trong một số cấu hình producer/broker. Nếu ISR tụt thấp hơn ngưỡng, producer có thể nhận lỗi thay vì được xác nhận một lần ghi mà hiện chỉ còn quá ít bản sao.

Ngưỡng cao hơn có thể giảm số bản sao còn sống mà hệ thống vẫn chấp nhận ghi, đổi lại sự cố nhiều broker dễ làm producer ngừng ghi. Ví dụ RF=3 và min ISR=2: producer dùng `acks=all` vẫn ghi được khi còn ít nhất hai ISR; nếu chỉ còn một, Kafka từ chối ghi mới nhưng consumer vẫn có thể đọc dữ liệu sẵn có. Kafka 4.4 mặc định `min.insync.replicas=1`, nên RF=3 không tự buộc hệ thống phải có hai ISR để nhận ghi. Giá trị này chỉ có tác dụng cùng với yêu cầu xác nhận phù hợp; cấu hình riêng lẻ không bảo đảm write durability. Hãy xem nó như điều kiện trong một thiết kế fault tolerance, không phải bằng chứng rằng mọi record có thể sống qua mọi sự cố. Bài [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) giải thích ảnh hưởng của ELR và cấu hình hiệu lực.

## 13. Ghi tới replica và flush xuống đĩa là hai ranh giới

Producer chờ một hoặc nhiều replica xác nhận là một điều kiện; dữ liệu đã được flush từ page cache xuống thiết bị lưu trữ hay chưa là điều kiện khác. Sách Kafka mô tả log được ghi qua cơ chế hệ điều hành và có thể flush theo chính sách cấu hình. Không nên diễn giải “đã được replica xác nhận” thành “đã được ghi vật lý bền vững xuống mọi đĩa”.

Ngược lại, bắt mọi thao tác chờ flush vật lý có thể làm tăng độ trễ và giảm thông lượng. Mô hình độ bền thực tế cần tính đến broker, page cache, thiết bị, nguồn điện, replication và chính sách phục hồi. Chi tiết Kafka-specific nên được đọc cùng phiên bản tài liệu chính thức tương ứng với cluster đang vận hành.

## 14. Producer acknowledgement chỉ nói đến điều producer đã chờ

Producer gửi record và chờ một mức xác nhận. Với `acks=0`, producer chỉ biết đã đưa request vào mạng; nó không biết broker có nhận record hay không. Với `acks=1`, leader có thể xác nhận sau khi append cục bộ, trước khi follower sao chép; leader hỏng đúng lúc đó có thể khiến record đã được xác nhận biến mất khỏi lịch sử còn sống. Với `acks=all`, producer chờ mọi replica trong ISR hiện tại, nhưng vẫn cần xem min ISR và chính sách leader election. Ngay cả producer thành công cũng chưa chứng minh consumer đã thấy record: khả năng đọc còn phụ thuộc replication/high watermark. Bài [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) đi sâu vào các ranh giới này.

Sách Kafka ấn bản thứ hai giải thích các mức acks theo phiên bản của sách. Cấu hình và mặc định thay đổi theo thời gian; không nên lấy ví dụ lịch sử trong sách làm khuyến nghị hiện tại nếu chưa kiểm tra tài liệu của phiên bản cluster đang dùng. Thông điệp quan trọng là phải xác định producer thực sự chờ ai, không suy từ chữ “send thành công”.

## 15. Retry của producer cần đúng loại lỗi và có đường xử lý cuối

Nếu broker đã lưu record nhưng acknowledgement bị mất, producer chỉ thấy timeout và không biết lần ghi đầu đã thành công chưa. Retry có thể cứu một lần gửi gặp lỗi tạm thời, nhưng cũng có thể tạo bản ghi trùng nếu broker đã ghi mà producer chưa nhận được xác nhận. Vì vậy phải phân loại lỗi trước khi quyết định gửi lại: `LEADER_NOT_AVAILABLE` trong ví dụ của sách có thể hết sau khi leader mới được bầu; `INVALID_CONFIG` cần sửa cấu hình, không phải thêm lần retry.

Producer có thể tự retry lỗi được xem là tạm thời. Các lỗi không thể sửa bằng cách gửi lại — chẳng hạn serialization, quyền truy cập hoặc record vượt giới hạn — cùng với deadline giao hết hạn cần được báo cho ứng dụng. Ứng dụng chọn dừng, sửa rồi gửi lại, lưu để xử lý sau hay áp dụng backpressure tùy yêu cầu nghiệp vụ; lặp nguyên thao tác không làm dữ liệu sai thành đúng. Retry chi tiết, deadline và idempotence nằm ở bài [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/); timeout xảy ra trước khi producer nhận record vào buffer có ranh giới riêng ở bài [producer batching và callback](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 16. Record đã commit và offset đã commit là hai việc khác nhau

Kafka dùng từ “commit” cho hai ranh giới. **Record được commit trong partition** nghĩa là record đã qua ranh giới replication để consumer thông thường có thể đọc. **Committed offset của consumer group** là checkpoint cho biết group muốn khôi phục từ vị trí nào. Việc commit offset không xác nhận database đã lưu kết quả nghiệp vụ; xem thêm [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) để phân biệt ranh giới replication và khả năng đọc.

Vị trí đọc trong consumer là tiến độ của phiên đang chạy; committed offset là tiến độ đã lưu trên broker. Mỗi group có checkpoint riêng cho từng partition: các member cùng `group.id` chia partition, còn group khác có thể đọc lại cùng topic bằng tiến độ riêng. Nếu chưa có offset hoặc offset không còn trong log, `auto.offset.reset` chọn điểm bắt đầu như `earliest` hay `latest`; đó là quy tắc khởi đầu, không phải bằng chứng record đã được xử lý. API `position`, `seek` và cách commit chính xác được trình bày ở [polling, position và offset commit](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/).

## 17. Chỉ commit đến vị trí sau phần xử lý liên tục đã xong

Consumer thường nhận record theo batch. Giả sử batch có offset 20, 21 và 22; xử lý 20 xong, 21 còn retry, còn 22 đã hoàn tất. Dù 22 xong trước, checkpoint không được nhảy qua 21. Với ví dụ offset liên tiếp này, giá trị an toàn kế tiếp vẫn là 21; sau khi 21 cũng xong thì mới có thể commit 23.

Checkpoint biểu diễn **vị trí kế tiếp cần đọc**, không phải offset cuối cùng ta vừa nhận. Khi xử lý song song, cần theo dõi trạng thái riêng từng partition và chỉ tiến checkpoint qua tiền tố liên tục đã hoàn tất. Offset trong Kafka không phải lúc nào cũng liền nhau, nên code thực tế phải dùng vị trí kế tiếp do consumer/API cung cấp thay vì luôn tự cộng 1; bài [polling, position và offset commit](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) đi sâu các API và trường hợp này.

## 18. Auto-commit và manual commit đặt trách nhiệm ở hai nơi khác nhau

`enable.auto.commit` yêu cầu client định kỳ lưu tiến độ; trong cấu hình consumer Java của Kafka 4.4, mặc định là bật và `auto.commit.interval.ms` mặc định là 5 giây. Nhịp này không cho Kafka biết database hay API bên ngoài đã hoàn tất chưa. Auto-commit phù hợp khi ứng dụng xử lý hết batch theo vòng poll mà không giữ lại công việc bất đồng bộ chưa xong; nếu tiếp tục poll trong khi worker cũ còn chạy, checkpoint có thể vượt qua side effect đang dang dở.

Manual commit cho ứng dụng chọn checkpoint sau khi xử lý thành công. Commit từng record thu hẹp phần có thể phải đọc lại nhưng tăng request và độ trễ; commit theo batch giảm overhead nhưng crash có thể khiến cả phần đã xử lý sau checkpoint bị chạy lại. Dù chọn cách nào, chỉ commit qua tiền tố an toàn của từng partition.

Nếu chưa có checkpoint hợp lệ, `auto.offset.reset=earliest` thường đọc lại nhiều dữ liệu hơn và có thể tạo tác dụng lặp; `latest` giảm lượng replay nhưng có thể bỏ qua record cũ đang chờ. Hai lựa chọn chỉ áp dụng khi offset thiếu hoặc ngoài phạm vi log. Với xử lý bất đồng bộ, side effect quan trọng hoặc trạng thái giữ qua nhiều lần poll, hãy quản lý commit thủ công và phối hợp checkpoint với cách lưu trạng thái. Kafka transaction có thể ghép output Kafka với input offset trong phạm vi Kafka; nó không tự enlist database hay HTTP. Cách gọi `commitSync`, `commitAsync` và commit từng partition thuộc bài [polling, position và offset commit](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/).

## 19. Rebalance chuyển quyền xử lý, nhưng không hoàn tác việc đang chạy

Khi group thêm hoặc mất member, một partition có thể được thu hồi rồi giao cho consumer khác. Consumer sắp mất partition nên dừng nhận việc mới, commit phần liên tục đã hoàn tất nếu còn kịp, rồi xóa hoặc lưu trạng thái gắn với partition đó. Record còn đang xử lý không được xem là hoàn tất chỉ vì callback revoke đã chạy.

Một worker cũ có thể hoàn tất side effect sau khi partition được giao cho worker mới. Rebalance không rollback database, vì vậy lần xử lý lại cần idempotency hoặc điều kiện chống ghi đè; ứng dụng cũng cần hủy/chờ công việc cũ theo giới hạn đã định. Chi tiết assignment và vòng đời callback nằm ở [consumer group và rebalance](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

Nếu một record cần retry, có thể tạm `pause()` partition và giữ nó lại để thử lại mà không đưa các record sau vượt qua nó; hoặc chuyển nó sang retry topic rồi tiếp tục luồng chính. Retry topic thay đổi thứ tự quan sát và cần quy tắc replay, version hoặc idempotency riêng, nên chính sách này được bàn sâu trong [retry, poison message và dead-letter flow](/vi/notes/messaging/retries-poison-messages-and-dead-letter-flows/). Nếu xử lý stateful qua nhiều poll, chỉ commit khi state cần khôi phục cũng đã được lưu theo một giao thức nhất quán.

## 20. Log giữ thứ tự trong một partition

Trong một partition, record có vị trí tuần tự và consumer đọc theo thứ tự log. Nếu topic có nhiều partition, mỗi partition có chuỗi thứ tự riêng. Một record ở partition A không có quan hệ trước/sau tự nhiên với record ở partition B.

Do đó, một topic nhiều partition không tự tạo ra thứ tự toàn cục. Nếu yêu cầu nghiệp vụ chỉ nói “mọi update của cùng một đơn phải theo thứ tự”, ta có thể nhóm các update đó cùng key và cùng partition, thay vì buộc mọi đơn trên toàn hệ thống dùng một partition duy nhất. Bảo đảm thứ tự của log áp dụng trong một partition; nếu nhiều batch đang bay và producer retry với idempotence bị tắt, một lần retry có thể làm đổi thứ tự. Kafka producer hiện hành bật idempotence mặc định khi cấu hình không xung đột; xem thêm [retry và thứ tự trong producer](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/).

## 21. Key giúp giữ các cập nhật của cùng entity gần nhau

Producer thường chọn key từ entity cần giữ thứ tự, chẳng hạn **orderId**. Với một partitioner ổn định và cùng cấu hình, các record cùng key được gửi vào cùng partition; một consumer trong group xử lý partition đó theo thứ tự log.

Key không tự tuần tự hóa side effect nếu ứng dụng chuyển record sang nhiều worker chạy song song rồi hoàn tất sai thứ tự. Nó cũng không đảm bảo cùng entity được xử lý tuần tự giữa nhiều hệ thống độc lập. Mỗi tầng sau broker cần giữ thứ tự nếu nghiệp vụ đòi hỏi điều đó.

## 22. Thứ tự toàn cục có chi phí scale

Muốn toàn bộ record có một thứ tự duy nhất, chúng cần đi qua một luồng tuần tự hóa chung, thường là một partition hoặc một bộ điều phối. Khi đó consumer song song ít hơn và một partition có thể trở thành giới hạn thông lượng.

Trước khi yêu cầu global order, hãy hỏi hai event nào thực sự xung đột nếu đảo thứ tự. Nếu chỉ các thao tác trên cùng tài khoản cần tuần tự, key theo account thường giữ được tính song song giữa tài khoản khác nhau. Nhưng nếu giao dịch phụ thuộc thứ tự giữa nhiều key, phải xác định thêm cơ chế phối hợp; chọn một key không thể biểu diễn mọi quan hệ nghiệp vụ cùng lúc.

## 23. Đổi key hoặc số partition có thể đổi đường đi của entity

Nếu producer đổi cách tạo key hoặc partitioner, một entity có thể được định tuyến khác đi. Tăng số partition cũng có thể khiến cùng key ánh xạ tới partition mới với hash-based partitioner. Record cũ nằm ở partition trước, record mới ở partition sau; consumer nhìn từng partition đúng thứ tự nhưng không có một chuỗi chung cho entity đó.

Khi thứ tự qua lần đổi partition quan trọng, cần kế hoạch chuyển tiếp: dừng hoặc cô lập ghi, drain dữ liệu cũ, dùng epoch/sequence để phát hiện thứ tự, hoặc thiết kế trạng thái nhận biết version. Không nên giả định một thay đổi capacity trong broker chỉ ảnh hưởng hiệu năng.

## 24. Một topology xử lý stream là chuỗi thao tác có ranh giới

Một processor có thể đọc stream, lọc, đổi key/value, chia nhánh, gộp hoặc phát kết quả. Mỗi bước làm thay đổi số record, schema, key hay thứ tự quan sát được. Vẽ topology giúp hỏi output nào đã được ghi bền trước checkpoint nào, và crash sẽ làm bước nào chạy lại.

Trong chương 5 của *Building Event-Driven Microservices*, topology bắt đầu từ `processEvent`: điểm vào nơi ứng dụng áp dụng business logic và quyết định có phát output hay không. Từ đó, processor có thể nối filter, router, transform, materialization, aggregation và các bước khác thành một luồng xử lý cho bounded context. Đây là mô hình **đọc event từ stream**; sách để đầu vào request–response cho chương sau.

Ví dụ của sách tạo consumer và producer, poll từng event, gọi `processEvent`, ghi output cần thiết rồi commit offset. Ví dụ đó là **at-least-once**: nếu output đã được ghi mà offset chưa commit trước khi process dừng, lần chạy sau có thể xử lý lại input. Việc đặt lệnh ghi output trước commit chưa tự tạo transaction bao trùm side effect ở hệ thống ngoài broker; phải xác định riêng ranh giới transaction và idempotency như các mục trước đã phân tích.

Phần này không phải hướng dẫn API của một thư viện cụ thể. Ta dùng các khái niệm trong chương 5 để hiểu vì sao thay key, gộp luồng và gán partition ảnh hưởng đến đúng đắn cũng như độ song song.

## 25. Transform có thể không phát hoặc phát nhiều record

Một transform xử lý một event và có thể phát không event nào, một event hoặc nhiều event. **Filter** chỉ giữ hoặc loại input nên phát tối đa một output. **Map** đổi key, value hoặc cả hai và phát đúng một output; nếu đổi key, thường cần repartition khi bước sau cần các event cùng key ở cùng partition. **MapValue** chỉ đổi value, giữ nguyên key và phát đúng một output, nên riêng thao tác này không đòi repartition. Transform tùy chỉnh có thể áp dụng logic riêng, tra state hoặc gọi đồng bộ sang hệ thống khác.

Nếu một input bị filter, không có record đầu ra để so sánh. Nếu transform phát nhiều output rồi dừng trước khi checkpoint, lần chạy sau có thể phát lại một phần hoặc toàn bộ các output, tùy ranh giới lưu trạng thái. Với side effect ngoài Kafka, cần đối chiếu transaction và idempotency thay vì chỉ nhìn số record.

Hình 5-1 minh họa hai transform liên tiếp bằng ba record: A có giá trị `11.1`, B có `9.9`, C có `13.5`. Filter giữ giá trị từ `10.0` trở lên nên B dừng ở stage đầu; stage sau bỏ phần thập phân, tạo A=`11` và C=`13`. Nhìn từng bước giúp thấy vì sao một topology có thể làm giảm số event mà vẫn chỉ đổi giá trị của những event còn lại.

## 26. Branching phân luồng, merging đòi hỏi một hợp đồng chung

**Branching** áp dụng điều kiện lên event rồi định tuyến output theo thuộc tính như quốc gia, múi giờ, nguồn hoặc sản phẩm. Một event có thể đi đến nhánh phù hợp; với một số topology, các kết quả cũng có thể được phát sang nhiều stream. Ví dụ trong sách đưa record lỗi xử lý sang dead-letter stream thay vì âm thầm loại bỏ. Đó là cơ chế định tuyến; chính sách retry, người nhận DLQ và quy trình sửa/replay cần được thiết kế riêng trong [bài về retry và dead-letter flow](/vi/notes/messaging/retries-poison-messages-and-dead-letter-flows/).

**Merging** đưa event từ nhiều stream vào một stream đầu ra. Thường không cần gộp chỉ để một microservice đọc nhiều nguồn: nó có thể tiêu thụ từng stream cần cho business logic. Nếu thật sự gộp, hãy xác định một schema thống nhất có ý nghĩa cho domain hợp nhất. Nếu các event không thuộc cùng một mô hình, giữ stream riêng và thiết kế lại topology sẽ rõ hơn việc che khác biệt bằng một đường nối.

## 27. Repartitioning thay đổi cách record được nhóm

Repartitioning tạo stream mới với một hay nhiều thay đổi: **số partition** khác để tăng parallelism hoặc khớp với stream cần copartition; **key** khác để các event cùng entity được đặt cùng nơi; hoặc **partitioner** khác để đổi quy tắc chọn partition. Partitioner thường ánh xạ key một cách xác định (deterministic), thường bằng hash, nên cùng key đi tới cùng partition theo cùng cấu hình.

Ví dụ sách lấy `userId` đang nằm trong value của event hành vi người dùng, trích nó thành key rồi produce sang stream mới. Khi đó consumer có thể đọc một partition để dựng trạng thái của một user, thay vì gom dữ liệu từ nhiều nơi. Locality này giúp scale các processor stateful theo user. Repartitioning cần truyền và ghi stream mới, nên có chi phí mạng, I/O và một ranh giới xử lý bổ sung.

Thay partition key có thể đổi thứ tự quan sát của một entity như phần 23 mô tả. Vì vậy, trước khi thêm repartition, hãy ghi rõ invariant nào cần giữ: thứ tự theo entity, đồng vị trí cho phép join, hay throughput; một thiết kế có thể phải đánh đổi giữa chúng.

## 28. Copartitioning đưa cùng key tới cùng nơi

**Copartitioning** là đưa một stream về cùng số partition và cùng logic gán partition như stream khác. Ví dụ sách nối user-event stream với user-entity stream theo cùng `userId`: khi key và phân bố partition tương ứng khớp, mỗi instance có thể join partition của hai stream ngay tại chỗ. Đây là điều kiện locality cho keyed join/stateful operation, không phải lời hứa hai event sẽ đến đồng thời.

Nếu hai stream có số partition hoặc logic gán không tương thích, cần repartition một hay cả hai stream, hoặc dùng cách join khác với chi phí mạng/state rõ ràng. Assignor cũng phải gán các partition copartitioned tương ứng cho cùng một instance. Sách khuyến nghị kiểm tra số partition bằng nhau và báo lỗi sớm nếu điều kiện không thỏa; nếu chỉ kiểm tra khi xử lý record, sai lệch topology có thể biến thành lỗi runtime khó hiểu.

## 29. Consumer group gán partition cho các instance

Mỗi microservice thường có consumer group riêng để theo dõi tiến độ của các input stream. Khi instance đăng ký group, broker hoặc client-side coordinator phân các partition cho thành viên; trong cùng group, một partition chỉ được một consumer sở hữu tại một thời điểm, còn group khác vẫn đọc độc lập. Cách chọn người điều phối phụ thuộc broker: sách đối chiếu Kafka, nơi client được chọn có thể đảm nhận vai trò group leader/assignor, với Pulsar, nơi broker giữ quyền điều phối assignment. Đây là ví dụ kiến trúc trong ấn bản của sách, không phải khẳng định rằng mọi phiên bản hay client hiện nay đều dùng đúng một giao thức.

Khi membership thay đổi, các partition có thể bị thu hồi và gán lại. Việc xử lý thường tạm dừng trong lúc chuyển quyền để consumer cũ ngừng xử lý trước khi consumer mới bắt đầu; điều đó tránh hai instance cùng tiếp tục tạo output cho một partition. Cơ chế cụ thể tùy broker/client, nên ứng dụng cần xử lý đúng callback thu hồi/gán mới thay vì giả định rebalance không tạo khoảng dừng.

## 30. Partition đặt giới hạn cho parallelism trong một group

Partition assignor phân phối partition cho các instance, thường hướng tới cân bằng tải khi giả định các instance có năng lực tương đương. Nó cũng phải giữ các nhóm partition copartitioned cùng một consumer để join cục bộ hoạt động. Với stream copartitioned, số partition không khớp nên được phát hiện và báo lỗi trước khi processor chạy.

Nếu một topic có 6 partition và group có 10 consumer, tối đa 6 consumer có partition được xử lý tại thời điểm đó; các instance thừa không tạo thêm công việc song song cho topic này. Hình 5-5 minh họa thêm một giới hạn: khi một stream có bốn partition còn hai stream copartitioned có ba partition, instance thứ tư chỉ nhận phần còn lại của stream đầu; thêm instance nữa không tạo thêm parallelism cho tập partition đó. Tăng partition có thể tăng parallelism, nhưng cũng thay metadata, lưu trữ và cách key được phân vùng.

Một partition xử lý chậm cũng có thể làm nhóm lag dù các partition khác rảnh. Vì thế cần đo lag theo partition, phân bố key và độ nặng của từng record; tổng lag của group có thể che một partition nóng.

## 31. Assignment strategy đổi cách nhóm cân bằng và phục hồi

Mục tiêu chính là phân phối partition đều nếu các instance xử lý tương đương; mục tiêu phụ có thể là giảm số partition bị di chuyển khi group thay đổi. Điều này quan trọng với state đã chia shard theo instance: di chuyển partition có thể làm state local cần khôi phục và nếu ownership chưa đồng bộ thì update có nguy cơ đi nhầm shard.

Các chiến lược thường gặp có đánh đổi khác nhau:

- **Round-robin** lần lượt phân partition cho các consumer; assignor duy trì nhóm riêng cho các stream copartitioned để chúng được gán đúng cặp. Thêm/bớt instance có thể dẫn đến rebalance.
- Hình 5-4 cho thấy ràng buộc copartitioning có thể làm số nhóm partition mỗi consumer nhận được không đều: C0 có hai nhóm, C1 có một vì vòng phân phối bắt đầu và kết thúc ở C0. Khi tăng lên bốn instance trong Hình 5-5, C2 nhận các partition P2 cần đi cùng nhau và partition P2 của stream A; C3 chỉ còn partition P3 của A. Khi đã hết partition có thể gán, thêm instance nữa không tăng parallelism.
- **Static assignment** gắn partition với consumer cụ thể. Cách này hữu ích khi instance đã materialize lượng state lớn tại chỗ, thường trong internal state store, vì giữ đúng owner có thể tránh chuyển hoặc dựng lại state. Khi consumer rời group, hệ thống có thể chờ đúng instance quay lại; tùy triển khai, partition vẫn có thể được gán lại sau một thời hạn. Đổi lại, chờ owner có thể làm phục hồi chậm.
- **Custom assignment** dùng tín hiệu hoặc công cụ bên ngoài—chẳng hạn lag hiện tại—để chia tải theo nhu cầu. Đổi lại, logic assignment trở thành một phần phải duy trì và vận hành.

Trong Hình 5-4, stream A có bốn partition còn hai stream copartitioned có ba partition. Với hai consumer, các cặp partition tương ứng của hai stream sau phải đi cùng nhau; C0 nhận hai nhóm copartitioned vì vòng phân phối bắt đầu và kết thúc ở C0. Hình 5-5 thêm hai consumer: C2 nhận nhóm partition thứ ba, còn C3 chỉ còn partition cuối của stream A. Không còn partition tương ứng để giao cho C3 trong hai stream copartitioned, và thêm consumer nữa cũng không tăng parallelism.

Không có chiến lược nào đảm bảo mọi mục tiêu cùng lúc: cân bằng tải, ít di chuyển, phục hồi nhanh, locality và coassignment có thể mâu thuẫn.

## 32. Processor stateless và stateful phục hồi khác nhau

Phục hồi processor stateless về cơ bản giống như thêm một instance vào consumer group. Processor không có state tích lũy cần khôi phục; khi được gán partition, nó có thể bắt đầu đọc từ offset đã lưu và thiết lập stream time mà không phải chờ khôi phục state cục bộ. Điều này không làm side effect bên ngoài miễn nhiễm với lần chạy lặp: nếu effect đã xảy ra nhưng checkpoint chưa lưu, input vẫn có thể được giao lại.

Processor stateful giữ dữ liệu tích lũy như số dư, cửa sổ hoặc kết quả join. Khởi động instance mới còn cần khôi phục state từ log/checkpoint hoặc chạy lại đủ input. Sách dành phần stateful processing cho Chương 7; Chương 5 chỉ nêu ranh giới để không nhầm “đã gán lại partition” với “state đã sẵn sàng”.

## 33. Theo một khoản thanh toán qua lần crash

Giả sử group **billing-v1** đọc partition 2 ở offset 57. Database Billing dùng **eventId** làm khóa duy nhất để bảo vệ dòng giao dịch. Ban đầu chưa có **E-901**; consumer đọc **PaymentCaptured** cho đơn **O-81**, ghi khoản **42.00**, rồi commit offset kế tiếp là 58.

Các giả định: database transaction đã commit trước khi consumer gửi offset; consumer không gửi charge mới tới một cổng thanh toán khác; record còn trong retention; và checkpoint của group là nguồn tiếp tục khi restart. Đây là dữ liệu dạy học giả lập, không phải benchmark.

## 34. Crash sau effect nhưng trước checkpoint tạo lần giao lại

Timeline:

| Bước | Consumer | Database | Checkpoint |
|---|---|---|---|
| 1 | Đọc offset 57 | Chưa có **E-901** | 57 |
| 2 | Ghi giao dịch **E-901**, commit transaction | Đã có một dòng **42.00** | 57 |
| 3 | Process crash trước commit offset | Vẫn có dòng giao dịch | 57 |
| 4 | Instance mới đọc lại offset 57 | Vẫn có dòng cũ | 57 |

Nếu insert dùng **eventId** duy nhất và transaction xử lý duplicate như “đã hoàn tất”, bước 4 không tạo dòng thứ hai; consumer có thể tiến offset lên 58. Nếu mỗi lần đọc đều insert một dòng mới, database có hai khoản. Broker đã làm đúng điều at-least-once cho phép: giao lại record khi tiến độ chưa được commit. Inbox/idempotency xử lý sự lặp ở ranh giới side effect.

## 35. Đổi thứ tự: commit trước khi ghi database

Giữ nguyên record nhưng đổi thứ tự: consumer commit offset 58, rồi process dừng trước transaction database. Khi restart, group bắt đầu sau offset 57. **E-901** không được giao lại và database không có khoản ghi.

Đây là một mất mát nghiệp vụ dù consumer không thấy duplicate. Nếu record phải được xử lý, commit trước effect là sai lựa chọn. Bài học không phải “luôn commit sau” nếu side effect không thể chịu lần lặp; khi đó cần idempotency hoặc transaction chung trong phạm vi hỗ trợ.

## 36. Retry bước không rõ kết quả cần biết tác dụng đã xảy ra ở đâu

Timeout từ producer có thể xảy ra sau khi broker đã append record nhưng trước khi acknowledgement về tới ứng dụng. Retry mù có thể tạo bản ghi trùng nếu producer không có idempotence; không retry cũng có thể bỏ một lần gửi chưa từng được ghi. Hãy phân biệt lỗi tạm thời phía broker với lỗi serialization, quyền truy cập hoặc kích thước record; những lỗi cuối không được giải quyết bằng cách gửi lại nguyên payload.

Sau khi record vào Kafka, consumer có một failure window khác: side effect bên ngoài có thể thành công rồi process dừng trước khi commit offset. Tìm theo idempotency key, đối soát trạng thái, retry thao tác an toàn hoặc lưu lỗi để xử lý sau là những cách giải quyết khác nhau tùy nơi giữ tác dụng. Bài [retry và dead-letter flow](/vi/notes/messaging/retries-poison-messages-and-dead-letter-flows/) nói về quarantine và replay; producer idempotence chỉ bảo vệ retry của producer, không bao phủ side effect consumer.

## 37. Kiểm tra reliability từ cấu hình đến production

Không thể biết hệ thống chịu lỗi ra sao chỉ bằng cách đọc cấu hình. Hãy kiểm tra theo ba lớp: cấu hình Kafka/client, ứng dụng thật và dữ liệu đang chạy trong production. Mỗi lớp trả lời một câu hỏi khác nhau.

**1. Kiểm tra cấu hình riêng.** Dùng producer và consumer kiểm chứng để gửi chuỗi số tăng dần, xem số nào được broker xác nhận, consumer đọc được thứ tự nào, offset được commit ra sao và rebalance diễn ra thế nào. Thử cấu hình `acks`, retry, `delivery.timeout.ms` và tốc độ gửi mà ứng dụng dự định dùng. Tách bước này khỏi business logic để biết lỗi nằm ở broker/client config hay ở code ứng dụng.

**2. Kiểm tra ứng dụng dưới lỗi.** Chạy integration test với đúng error handler, commit logic và rebalance listener của ứng dụng; lần lượt tạo mất kết nối broker, độ trễ mạng cao, disk đầy hoặc chậm bất thường, leader election và rolling restart của broker, consumer, producer. Kafka dùng Trogdor để chạy workload và tiêm lỗi trong môi trường kiểm thử; không chạy công cụ tiêm lỗi này trên cluster production. Trước mỗi lần thử, ghi rõ hành vi mong đợi rồi so với kết quả: thời gian dừng, bản ghi thiếu, bản ghi lặp, thứ tự và checkpoint. Ví dụ trong sách chấp nhận một khoảng dừng ngắn và tối đa 1.000 giá trị trùng khi rolling restart consumer; đó là ngưỡng ứng dụng minh họa, không phải bảo đảm chung của Kafka.

**3. Theo dõi production.** Bài test chỉ bao phủ các tình huống đã chọn; nó không thay thế quan sát retry, lỗi producer, lag consumer, tốc độ xử lý và tuổi dữ liệu. Các metric và cách diễn giải chi tiết nằm ở [bài replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/).

## 38. Tự kiểm tra: consumer đã gọi dịch vụ thanh toán

Consumer đọc **ChargeRequested**, gọi payment API và nhận response thành công. Process dừng trước khi commit offset. Khi khởi động lại, record được giao lần nữa. Có thể điều gì xảy ra và điều kiện nào làm retry an toàn?

**Lời giải:** Nếu lần gọi đầu đã thu tiền nhưng consumer chưa ghi checkpoint, lần giao lại có thể gọi API lần thứ hai. Key duy nhất trong database nội bộ không tự ngăn cổng thanh toán trừ tiền lần nữa. Retry an toàn khi payment API nhận cùng idempotency key ổn định cho cùng nghiệp vụ và bảo đảm trả lại cùng kết quả, hoặc khi consumer truy vấn trạng thái và xử lý theo một giao thức khác đã định nghĩa. Sau khi xác nhận tác dụng đã tồn tại, consumer mới tiến checkpoint.

## 39. Tóm tắt và phạm vi nguồn

Reliability không đến từ một setting riêng lẻ. Nó là kết quả của kiến trúc ứng dụng, cách producer/consumer dùng API, cấu hình client, topic và broker, cùng cách hệ thống xác nhận side effect và phục hồi checkpoint. Cấu hình mạnh hơn có thể giảm một kiểu mất dữ liệu nhưng làm ghi kém sẵn sàng; retry có thể cứu lỗi tạm thời nhưng tăng khả năng đọc lại; replication và lưu trữ bền hơn thường tốn thêm tài nguyên. Hãy bắt đầu từ failure model và hậu quả nghiệp vụ mà hệ thống cần chịu, rồi xác minh điều đó bằng bài test và tín hiệu production.

Một lần kiểm thử đáng tin phải có kỳ vọng cụ thể: bao lâu có thể tạm ngừng, record nào được phép giao lại, record nào không được mất và consumer cần bắt kịp trong bao lâu. Dùng số thứ tự hoặc event ID để so số đã gửi, số đã xác nhận, số đã đọc và số kết quả nghiệp vụ; kiểm tra thêm timestamp nếu cần đo thời gian từ phát sinh tới xử lý. Consumer lag chỉ cho biết khoảng cách theo record, không tự nói dữ liệu đã chờ bao lâu hay tác dụng nghiệp vụ đã hoàn tất chưa.

Tóm tắt Chương 5 xem processor stateless là một luồng consume–process–produce, trong đó mỗi event được xử lý độc lập. Transform đổi event sang định dạng cần cho consumer; repartition đặt event theo key và số partition mới. Các stream có cùng key, cùng thuật toán partitioner và cùng số partition là copartitioned; assignor phân phối chúng và coassign các partition tương ứng để một consumer instance có thể xử lý dữ liệu liên quan tại cùng nơi. Chương 6 mở rộng sang cách chọn thứ tự giữa nhiều partition, event đến muộn hoặc out-of-order, và cách giữ kết quả nhất quán giữa xử lý gần thời gian thực với replay từ đầu stream. Đọc tiếp [bài về thứ tự event và concurrency](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/), [bài về event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) và [bài về tính xác định khi xử lý và chạy lại](/vi/notes/messaging/deterministic-processing-ordering-and-reprocessing/). Chương 7 đi sâu vào stateful processing.

Phần reliability và delivery trong Kafka ở đây tổng hợp theo nội dung ấn bản thứ hai của *Kafka: The Definitive Guide*, Chapter 7, PDF tr.263–294; các khái niệm transform, repartition, copartition, assignment, stateless recovery và phần tóm tắt chương theo *Building Event-Driven Microservices*, Chapter 5, PDF tr.97–106. Các thiết lập cụ thể, metric và mặc định có thể đổi theo phiên bản; những con số trong bài test của sách là tiêu chí ví dụ theo ứng dụng, không phải cam kết của Kafka.
Chris Richardson, *Microservices Patterns*, Ch.3 §3.3.6, PDF p.125, dùng lỗi consumer dừng sau business commit nhưng trước acknowledgement để giải thích redelivery với at-least-once. Các quy tắc Kafka offset trong bài vẫn dựa trên tài liệu Kafka chuyên biệt.
