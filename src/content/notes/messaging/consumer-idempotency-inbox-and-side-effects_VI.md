---
title: "Idempotency ở consumer: inbox, transaction và side effect bên ngoài"
category: "Messaging"
tags: ["messaging", "idempotency", "consumer", "inbox", "transactions"]
description: "Theo dấu một OrderPlaced qua redelivery, transaction inbox và lần gọi API thanh toán để biết mỗi cơ chế bảo vệ đúng ranh giới nào."
updated: 2026-11-18
translationKey: "messaging/consumer-idempotency-inbox-and-side-effects"
draft: false
---

Một consumer nhận được OrderPlaced, giảm tồn kho từ 8 xuống 6, ghi dữ liệu vào database rồi gửi xác nhận cho broker. Process dừng ngay sau khi database commit nhưng trước khi broker nhận được xác nhận. Broker không thể biết phần giảm tồn kho đã xảy ra, nên giao lại message.

Nếu consumer giảm tiếp hai đơn vị, tồn kho thành 4 dù chỉ có một đơn hàng. Nếu nó xác nhận message trước khi lưu thay đổi, một sự cố ở giữa có thể làm broker bỏ qua đơn hàng mà database chưa ghi nhận. Ta cần đặt ranh giới ghi dữ liệu và xác nhận ở đúng thứ tự, rồi làm cho lần giao lại có thể được nhận diện.

Bài này phân biệt ba cơ chế thường bị gọi chung là “exactly once”: xử lý nghiệp vụ vốn idempotent, inbox khử trùng lặp trong transaction cục bộ, và khóa idempotency cho một dịch vụ bên ngoài. Mỗi cơ chế có một phạm vi bảo vệ khác nhau.

## 1. Redelivery là một cách phục hồi, không phải bằng chứng consumer chạy lỗi

Với giao hàng ít nhất một lần, broker giữ message chưa xác nhận và có thể giao lại khi consumer mất kết nối, process khởi động lại hoặc xác nhận bị thất lạc. Có thể message đã được xử lý thành công; broker chỉ không biết điều đó.

Lấy trình tự sau:

1. Consumer nhận event có ID evt-order-42-v1.
2. Database commit hiệu ứng nghiệp vụ.
3. Consumer gửi acknowledgement.
4. Kết nối đứt trước khi acknowledgement tới broker.
5. Broker giao lại cùng event.

Consumer nhìn thấy lần giao thứ hai nhưng không thể suy ra từ việc “nhận lại” rằng lần trước đã rollback. Hai sự kiện khác nhau cần được phân biệt: database đã commit hay chưa, và broker đã biết acknowledgement hay chưa. Chúng thuộc hai hệ thống và hai ranh giới xác nhận riêng.

Với Kafka, việc đánh dấu vị trí consumer đã đọc cũng là một checkpoint riêng với transaction database. Bài [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) giải thích offset nào có thể bị đọc lại hoặc bị bỏ qua. Ở đây ta giữ câu hỏi hẹp hơn: làm sao cho hiệu ứng database cục bộ không bị áp dụng lần hai khi cùng một event quay lại?

## 2. Idempotent handler và deduplication không phải cùng một cách làm

Một thao tác là idempotent nếu áp dụng lại cùng một đầu vào không làm trạng thái đích đổi thêm sau lần đầu. Nếu hàm biến trạng thái x thành f(x), tính chất này có thể viết là f(f(x)) = f(x). Ví dụ đặt trạng thái giao hàng thành SHIPPED hai lần có thể cho cùng kết quả như một lần, nếu thao tác không tạo thêm side effect khác.

Ngược lại, trừ tồn kho hai đơn vị là không idempotent: chạy một lần biến 8 thành 6, chạy hai lần biến 6 thành 4. Gửi email, tạo charge hoặc cộng điểm thưởng cũng thường tạo thêm hiệu ứng mỗi lần gọi.

Ta có thể làm cho handler chịu được redelivery theo hai hướng:

| Cách | Cơ chế | Câu hỏi cần trả lời |
| --- | --- | --- |
| Thiết kế thao tác idempotent | Lặp cùng lệnh vẫn đưa trạng thái về cùng kết quả | Lệnh có thật sự chỉ đặt lại cùng trạng thái, hay còn gửi email, cộng tiền và ghi audit mỗi lần? |
| Theo dõi ID đã xử lý | Lưu identity ổn định rồi bỏ qua lần giao trùng | ID nào xác định cùng một event, và dấu vết dedup còn được giữ bao lâu? |

Hai hướng có thể phối hợp. Handler idempotent làm giảm hậu quả khi lỗi hoặc replay vượt quá thời hạn lưu inbox. Inbox vẫn hữu ích với thao tác không thể biến thành phép đặt trạng thái đơn giản. Nhưng inbox không biến một API thanh toán bên ngoài thành một phần của transaction database.

## 3. Chọn identity cho đúng một lần xử lý logic

Producer tạo event ID khi tạo event logic. Nếu gửi lại cùng event vì retry, relay hoặc consumer restart, ID này phải giữ nguyên. Delivery attempt là một lần thử vận chuyển; nó không phải event mới.

| Giá trị | Nghĩa | Có nên dùng làm khóa dedup? |
| --- | --- | --- |
| eventId | Identity của một event logic | Có, nếu nó ổn định qua mọi lần gửi lại |
| attemptId | Identity của một lần thử giao hoặc gọi | Không; retry tạo attemptId mới nên duplicate lọt qua |
| orderId | Đơn hàng được nhắc tới | Thường không; một đơn có thể phát OrderPlaced, OrderPaid và OrderCancelled |
| Kafka offset | Vị trí trong một partition của một log | Chỉ phù hợp với một kiểu đọc cụ thể; có thể đổi khi sao chép, republish hoặc chuyển luồng |
| consumerName | Phạm vi hiệu ứng mà consumer chịu trách nhiệm | Dùng cùng eventId nếu nhiều handler cần xử lý cùng event độc lập |

Một khóa inbox thường là cặp (consumerName, eventId). ConsumerName nên biểu thị một hiệu ứng bền vững, chẳng hạn inventory-reservation-v1, chứ không phải ID của process vừa khởi động. Nếu hai consumer nghiệp vụ khác nhau cùng nhận event, mỗi consumer có inbox riêng; việc consumer A đã xử lý không có nghĩa consumer B được bỏ qua. Đổi tên consumerName hoặc thêm version mới cũng đổi namespace của khóa: inbox cũ không chặn handler mới. Chỉ làm vậy khi thật sự muốn tạo hiệu ứng hoặc projection mới và đã có kế hoạch replay; đừng đổi tên theo mỗi lần deploy.

Identity cũng cần có contract. Nếu producer gửi cùng eventId nhưng thay payload thành một ý nghĩa khác, inbox sẽ xem đó là duplicate và có thể che mất lỗi dữ liệu. Hệ thống có thể lưu event type, aggregate version hoặc payload hash để phát hiện “cùng ID nhưng nội dung khác”; hành vi này là kiểm tra tính nhất quán, không thay cho định nghĩa eventId.

## 4. Inbox phải commit cùng hiệu ứng nghiệp vụ cục bộ

Giả sử consumer cần giữ hàng cho đơn O-42. Ta lưu dấu vết event và thay đổi tồn kho trong cùng transaction database. Bảng inbox cần khóa duy nhất cho đúng phạm vi consumer và event:

Figure 3.12 của *Microservices Patterns* minh họa đúng ranh giới cục bộ này bằng cách insert message ID vào bảng `PROCESSED_MESSAGES` và cập nhật bảng nghiệp vụ trong cùng transaction. ID đã có làm insert bị từ chối, nên lần giao trùng không lặp lại cập nhật đã commit. Bài này mở rộng ví dụ đó bằng identity theo consumer, cạnh tranh đồng thời và giới hạn khi hiệu ứng nằm ngoài database.

~~~sql
CREATE TABLE processed_messages (
    consumer_name text NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    processed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (consumer_name, event_id)
);
~~~

Mỗi cột có một mục đích cụ thể. consumer_name tách các hiệu ứng của những handler độc lập; event_id giữ identity qua redelivery; event_type giúp truy vết và phát hiện nhầm lẫn. Khóa chính vừa cấm giá trị trùng vừa không cho ID bị NULL. Đây là schema minh họa; loại ID, thời gian lưu, partitioning và các cột phục vụ vận hành phụ thuộc hệ thống.

Trình tự xử lý bằng PostgreSQL có thể viết như sau. Phần kiểm tra số hàng RETURNING là pseudocode của ứng dụng, không phải một câu SQL độc lập:

~~~sql
BEGIN;

INSERT INTO processed_messages (consumer_name, event_id, event_type)
VALUES ('inventory-reservation-v1', 'evt-order-42-v1', 'OrderPlaced')
ON CONFLICT (consumer_name, event_id) DO NOTHING
RETURNING event_id;

-- Nếu INSERT trả về event_id:
--   áp dụng thay đổi nghiệp vụ cục bộ, ví dụ giảm tồn kho một lần.
-- Nếu không trả hàng nào:
--   event đã được consumer này ghi nhận; không lặp lại hiệu ứng.

COMMIT;
-- Chỉ sau commit cục bộ mới xác nhận message với broker.
~~~

Khi INSERT trả về ID, handler mới trong transaction này giành quyền áp dụng hiệu ứng. Cập nhật tồn kho phải chạy trước COMMIT, trong cùng transaction. Khi INSERT không trả hàng, event đã có trong inbox của consumer này; transaction hiện tại không chạy lại thay đổi tồn kho, sau đó consumer có thể xác nhận redelivery.

Không được commit riêng hàng inbox rồi mới chạy nghiệp vụ. Nếu process dừng sau khi lưu inbox nhưng trước khi cập nhật tồn kho, lần giao lại bị coi là đã xử lý và hàng không bao giờ được giữ. Cũng không được commit nghiệp vụ trước rồi mới ghi inbox: crash giữa hai transaction khiến lần giao lại giảm tồn kho lần nữa.

Nếu cập nhật nghiệp vụ thất bại, rollback cả transaction để hàng inbox vừa chèn biến mất cùng hiệu ứng chưa hoàn tất. Broker chưa được xác nhận. Retry sau đó có thể thử lại từ đầu. Lỗi vĩnh viễn cần một chính sách khác như dead-letter hoặc ghi nhận từ chối; không nên đánh dấu xử lý thành công chỉ để tránh retry.

## 5. Unique constraint là người phân xử khi hai lần giao chạy đồng thời

Cách “SELECT xem eventId đã có chưa, nếu chưa thì xử lý” có một khoảng đua. Hai worker có thể cùng đọc thấy chưa có hàng, rồi cùng giảm tồn kho. Một mutex trong một process cũng không đủ nếu có nhiều replica hoặc worker chạy trên máy khác.

Khóa duy nhất ở database là điểm phân xử chung. Nếu hai transaction cùng insert một cặp consumerName/eventId, database không cho cả hai cùng commit hàng ấy. Transaction thứ hai có thể phải chờ transaction thứ nhất kết thúc: nếu transaction đầu commit, thao tác thứ hai đi theo nhánh conflict; nếu transaction đầu rollback, thao tác thứ hai còn cơ hội insert và trở thành worker xử lý.

Trong PostgreSQL 18, UNIQUE/PRIMARY KEY xác định tính duy nhất trên một hay nhiều cột; INSERT ... ON CONFLICT DO NOTHING cho phép bỏ qua xung đột với index/constraint phù hợp. Cơ chế này loại bỏ khoảng đua ở bước nhận quyền xử lý, nhưng nó không tự giữ thứ tự của các event khác nhau, không gọi API ngoài và không thay thế transaction bao quanh cập nhật nghiệp vụ. Chi tiết câu lệnh là đặc thù PostgreSQL, không phải cú pháp SQL portable.

## 6. Đặt commit và acknowledgement theo thứ tự có thể phục hồi

Sau khi database commit thành công, consumer mới gửi acknowledgement hoặc lưu offset tương ứng. Thứ tự này cho phép redelivery sau một crash trở thành thao tác vô hại:

~~~mermaid
sequenceDiagram
    participant B as Broker
    participant C as Consumer
    participant D as Consumer database
    B->>C: Deliver evt-order-42-v1
    C->>D: BEGIN; claim inbox identity
    C->>D: Apply local inventory update
    D-->>C: COMMIT succeeds
    C->>B: Acknowledge or commit checkpoint
    B-->>C: Record is no longer pending for this consumer
~~~

Nếu database đã commit nhưng acknowledgement bị mất, broker có thể gửi lại. Inbox nhận ra cùng eventId và ngăn lần hai của hiệu ứng cục bộ. Nếu consumer xác nhận trước database commit, rồi transaction rollback, broker có thể tiến checkpoint mà không có hiệu ứng nghiệp vụ. Khi consumer còn nhận được message theo thứ tự, commit-before-ack vì thế ưu tiên duplicate có thể khử trùng lặp thay vì mất việc chưa commit.

Kafka và nhiều broker không có một transaction nguyên tử chung với database tùy ý của ứng dụng. Kafka transaction có thể phối hợp việc đọc và ghi trong Kafka theo những điều kiện của Kafka, nhưng tự nó không gộp một commit PostgreSQL hay một HTTP request thành cùng transaction. Bài [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) và [Kafka transactions và delivery boundary](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) mô tả các ranh giới này.

## 7. Ma trận crash cho thấy vì sao inbox và hiệu ứng cần một commit

Giả sử event làm giảm tồn kho từ 8 xuống 6. Inbox dùng khóa (inventory-reservation-v1, evt-order-42-v1):

| Process dừng ở đâu? | Trạng thái database sau phục hồi | Điều xảy ra khi giao lại |
| --- | --- | --- |
| Trước khi bắt đầu transaction | Chưa có inbox, tồn kho vẫn 8 | Lần sau insert ID được và xử lý bình thường |
| Sau insert inbox nhưng trước update | Chưa commit; transaction rollback | ID không còn; lần sau được phép xử lý |
| Sau update tồn kho nhưng trước commit | Cả insert và update rollback; tồn kho vẫn 8 | Lần sau chạy lại và có thể commit từ đầu |
| Sau commit nhưng trước acknowledgement | Inbox có ID, tồn kho bằng 6 | Duplicate bị nhận diện, không giảm xuống 4 |
| Sau acknowledgement nhưng trước database commit | Chỉ xảy ra nếu thứ tự xử lý sai | Broker có thể bỏ qua event dù tồn kho vẫn 8 |
| Client mất kết nối khi đang chờ kết quả COMMIT | Client chưa biết transaction đã commit hay rollback | Không suy ra kết quả từ timeout; retry cùng eventId để inbox phân xử |

Transaction database gom hai thay đổi cục bộ thành all-or-nothing. Nếu client mất response đúng lúc COMMIT, trạng thái quan sát của client khác với trạng thái database: commit có thể đã bền dù response chưa tới. Giữ nguyên eventId qua retry giúp unique key phân biệt được hai khả năng. Tạo eventId mới sau timeout sẽ phá cơ chế này.

## 8. Theo trace OrderPlaced thay vì chỉ tin vào nhãn “exactly once”

Ban đầu tồn kho SKU-7 là 8. Event evt-order-42-v1 nói đơn O-42 cần hai món. Consumer inventory-reservation-v1 thực hiện các bước:

1. Mở transaction và chèn khóa inbox gồm consumerName inventory-reservation-v1 cùng eventId evt-order-42-v1.
2. Cập nhật tồn kho bằng phép trừ 2: 8 thành 6.
3. Commit cả hàng inbox lẫn tồn kho.
4. Process dừng trước acknowledgement. Broker giao lại cùng eventId.
5. Lần xử lý sau gặp conflict ở khóa inbox; ứng dụng không thực hiện phép trừ nữa, commit phần không đổi và xác nhận message.

Tồn kho còn 6, không phải 4. Đổi điều kiện ở bước 3: nếu transaction rollback vì hết hàng hoặc lỗi ghi, hàng inbox và phép trừ cùng biến mất. Message chưa được xác nhận nên retry có thể xử lý khi điều kiện đã đổi, hoặc chuyển tới luồng xử lý lỗi theo chính sách.

Cơ chế này bảo vệ hiệu ứng giữ hàng trong database đó. Nó không chứng minh rằng email đã được gửi, thanh toán đã thành công hay một dịch vụ khác đã nhận cập nhật.

## 9. API bên ngoài tạo một ranh giới không thể gộp vào inbox cục bộ

Giả sử handler vừa ghi Inbox vào PostgreSQL vừa gọi cổng thanh toán. Không có thứ tự nào biến hai hệ thống này thành một transaction tự động:

| Thứ tự | Sự cố | Hậu quả có thể có |
| --- | --- | --- |
| Gọi cổng thanh toán, rồi commit inbox | Cổng đã thu tiền; process chết trước commit | Redelivery gọi thu tiền lần nữa |
| Commit inbox, rồi gọi cổng thanh toán | Process chết giữa hai bước | Inbox nói đã xử lý nhưng thanh toán chưa được yêu cầu |
| Gọi thanh toán và nhận timeout | Response mất sau khi provider có thể đã xử lý | Consumer không biết charge có tồn tại hay không |

Timeout là thiếu thông tin, không phải bằng chứng thao tác thất bại. Nếu retry một lời gọi có thể tạo charge mới, kết quả thành công nhưng response thất lạc là trường hợp nguy hiểm nhất.

Một thiết kế thường dùng là trong transaction consumer-local, ghi inbox, chuyển trạng thái nghiệp vụ cục bộ thành PAYMENT_PENDING và tạo một hàng payment command/outbox có ID ổn định, chẳng hạn pay-42. Sau commit, consumer xác nhận message. Worker riêng gọi provider bằng idempotency key pay-42 rồi lưu provider reference và kết quả. Nếu provider nhận request nhưng response bị mất trước khi worker ghi kết quả, lần thử lại vẫn gửi pay-42; khi provider còn giữ kết quả của key đó, nó có thể trả kết quả cũ thay vì tạo charge mới. Đây là phần nối giữa inbox và transactional outbox; bài [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích sâu hơn outbox và relay.

Outbox không làm provider trở thành transaction participant. Nó bảo toàn ý định gọi ở database cục bộ, còn khóa phía provider giúp lần gọi lặp của cùng một command có thể trả cùng kết quả. Nếu provider không có idempotency key, có thể cần truy vấn trạng thái bằng reference riêng, đối soát với provider, hoặc quy trình bù. Không nên tuyên bố “exactly once” cho side effect bên ngoài nếu không có hợp đồng hỗ trợ nó.

## 10. Idempotency key của API có phạm vi và thời hạn do provider quy định

Khóa gửi tới API ngoài phải đại diện cho một command logic ổn định, chẳng hạn payment-command-42, không phải UUID mới mỗi lần worker retry. Nếu request đầu đã được xử lý nhưng response bị mất, lần gửi lại cùng key có thể giúp provider nhận ra đó là cùng thao tác.

Stripe là một ví dụ cụ thể, không phải quy tắc chung cho mọi API. Tài liệu Stripe API v1 hiện nói rằng hệ thống lưu status code và body của request đầu tiên sau khi quá trình endpoint bắt đầu; retry cùng key nhận lại kết quả đã lưu, kể cả response 500. Request lỗi validation trước khi execution bắt đầu, hoặc va chạm với request cùng key đang chạy, không lưu kết quả idempotency. Tham số lần gọi lại phải khớp request ban đầu. Các key có thể được dọn sau khi đã ít nhất 24 giờ; dùng lại key sau khi nó bị xóa được xem như request mới. API v2 có hành vi retry khác, nên phải kiểm tra đúng phiên bản API và provider đang dùng.

Điều này tạo ra một giới hạn vận hành: nếu hàng outbox có thể được thử lại sau khi provider đã quên key, gửi lại cùng chuỗi key không nhất thiết còn khử trùng lặp. Trước retry muộn, hệ thống phải tra cứu giao dịch đã tạo, đối soát hoặc yêu cầu người vận hành quyết định. Không được biến “cùng idempotency key” thành lời hứa vĩnh viễn nếu provider chỉ giữ kết quả trong một khoảng thời gian.

## 11. Thời hạn giữ inbox phải khớp với thời hạn replay

Inbox chỉ chặn duplicate khi hàng inbox vẫn còn. Nếu xóa hàng sau bảy ngày nhưng event có thể được replay từ archive sau ba tháng, lần replay đó sẽ trông như event mới đối với handler. Tồn kho hoặc khoản thanh toán có thể bị áp dụng lại.

Chọn retention bằng cách liệt kê các cách message có thể quay lại: retry thông thường, thời gian nằm trong retry queue, dead-letter rồi redrive, retention của log, backfill, replay sau sự cố và phục hồi backup. Hàng inbox phải sống đủ lâu cho phạm vi duplicate mà nghiệp vụ cần ngăn. Không có một TTL đúng cho mọi hệ thống.

Cũng cần khớp vòng đời backup. Nếu database được khôi phục về snapshot cũ chứa hiệu ứng nghiệp vụ nhưng chưa có inbox tương ứng, lần replay sau restore có thể lặp hiệu ứng. Nếu cả inbox và business state được restore cùng một transactionally consistent snapshot thì mối quan hệ của chúng được giữ tốt hơn; vẫn phải kiểm tra các nguồn replay nằm ngoài snapshot.

Retention quá dài làm bảng và index lớn hơn, khiến insert/lookup, vacuum, partitioning, backup và quản trị dữ liệu tốn thêm chi phí. Retention quá ngắn làm replay nguy hiểm. Nếu muốn dọn dữ liệu, nên quyết định theo horizon nghiệp vụ và có quy trình replay/reconciliation rõ ràng.

## 12. Khử trùng lặp không tự giải quyết thứ tự event

Inbox ngăn áp dụng lại evt-order-42-v1. Nó không nói gì về event mới evt-order-42-v2. Nếu v2 hủy đơn đến trước v1 tạo đơn, cả hai đều có ID riêng nên đều được coi là mới; xử lý theo thứ tự nhận có thể tạo trạng thái sai.

Nếu nghiệp vụ phụ thuộc thứ tự, mỗi aggregate có thể mang version tăng dần. Handler kiểm tra expectedVersion trước khi cập nhật: v2 chỉ áp dụng khi trạng thái đang ở v1; nếu thiếu v1, giữ hoặc retry event theo policy. Điều kiện version phải được kiểm tra và ghi nguyên tử với business update để hai worker không cùng vượt qua. Bài [Delivery, ordering và xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/) giới thiệu ranh giới thứ tự; ở đây, điều cần nhớ là inbox chỉ nhận diện lần lặp của cùng event, không tự khôi phục thứ tự của các event khác nhau.

Duplicate và out-of-order là hai chiều khác nhau:

| Tình huống | Identity | Cơ chế chính |
| --- | --- | --- |
| Cùng event giao hai lần | Cùng eventId | Inbox hoặc handler idempotent |
| Hai event khác nhau đến đảo thứ tự | Khác eventId, version khác | Ordering, version check, state transition hoặc buffering |
| Cùng eventId nhưng payload khác | Cùng identity, nội dung mâu thuẫn | Phát hiện vi phạm contract, cảnh báo hoặc cách ly |

## 13. Quan sát cả duplicate và hiệu ứng, không chỉ số lỗi handler

Một hệ thống có thể xử lý đúng nhưng nhận nhiều duplicate do rebalance, timeout hoặc retry. Hãy theo dõi số lần conflict inbox và tỷ lệ duplicate theo consumer; đột biến có thể chỉ ra ACK chậm, timeout, rebalance lặp hoặc provider lỗi. Đừng coi duplicate luôn là bug: với at-least-once, một lượng redelivery là bình thường.

Các chỉ số hữu ích gồm tuổi của message chưa xong, thời gian xử lý đến commit, số lỗi commit, số hàng inbox theo consumer, tốc độ dọn inbox, số lần gọi provider lại theo idempotency key và số kết quả provider còn “không rõ”. Log nên ghi eventId, consumerName, aggregateId và attemptId riêng biệt, đồng thời tránh đưa thông tin nhạy cảm vào khóa hoặc log.

Khi điều tra một charge hay cập nhật bị lặp, tìm identity xuyên suốt event, inbox, outbox command và provider reference. Nếu mỗi tầng dùng ID khác nhau mà không lưu mapping, khó biết hai lần gọi là retry của một command hay hai command nghiệp vụ thật.

## 14. Tự kiểm tra: nếu ID được lưu ở transaction riêng thì còn hở gì?

Consumer nhận PaymentRequested với ID pay-42. Nó ghi pay-42 vào bảng processed trong transaction A, commit, rồi mới giảm khoản phải thu trong transaction B. Process chết giữa A và B. Broker giao lại pay-42, consumer thấy ID và bỏ qua; khoản phải thu chưa giảm nhưng message bị xác nhận. Nếu đảo thứ tự, cập nhật khoản phải thu commit trước, rồi process chết trước khi ID được lưu, lần giao lại có thể giảm lần nữa.

**Đáp án:** phải ghi dấu dedup và hiệu ứng database cần bảo vệ trong cùng transaction cục bộ. Broker acknowledgement chỉ gửi sau commit ấy. Nếu “hiệu ứng” nằm ở API ngoài, transaction cục bộ không bao trùm được nó; cần command/outbox bền, idempotency key theo contract của provider, hoặc đối soát khi kết quả không rõ.

## 15. Những câu hỏi cần chốt trước khi triển khai

| Quyết định | Câu hỏi cụ thể |
| --- | --- |
| Identity | Producer tạo eventId khi nào, và có giữ nguyên qua retry, mirror, redrive hay không? |
| Phạm vi dedup | Cặp consumerName/eventId đại diện cho một hiệu ứng nào? Có nhiều handler cần xử lý độc lập không? |
| Atomicity | Inbox, state transition và dữ liệu phát sinh nào phải commit cùng nhau? |
| ACK/checkpoint | Broker được xác nhận sau ranh giới bền vững nào? Kết quả commit không rõ được xử lý ra sao? |
| Concurrency | Unique key nào là trọng tài khi hai worker nhận cùng ID đồng thời? |
| External API | Provider bảo đảm điều gì với cùng key, cùng parameters, request đang chạy và response bị mất? |
| Retention | Retry, DLQ, archive replay và restore có thể đưa event cũ trở lại sau bao lâu? |
| Ordering | Hai event khác ID nhưng cùng aggregate cần version hoặc thứ tự nào? |
| Reconciliation | Khi provider không còn nhớ key hoặc không hỗ trợ key, làm sao xác minh side effect? |

## 16. “Exactly once” luôn cần nói rõ hiệu ứng và ranh giới

Inbox không khiến broker giao message đúng một lần. Broker vẫn có thể gọi handler nhiều lần. Điều có thể bảo vệ là một hiệu ứng cụ thể trong một database cụ thể: với eventId ổn định, khóa duy nhất đúng phạm vi, transaction bao trọn inbox và business update, các redelivery trong thời gian hàng inbox còn tồn tại không tạo commit hiệu ứng thứ hai.

Phạm vi này không bao gồm lần gọi API thanh toán, gửi email, database khác, hay replay sau khi inbox bị xóa. Nó cũng không tự bảo đảm hai event khác nhau được xử lý đúng thứ tự. Vì vậy, khi nói “exactly once”, hãy hoàn thành câu: “một hiệu ứng nào, dưới một identity nào, trong transaction nào, được bảo vệ tới khi nào?” Nếu không trả lời được, nhãn đó đang che mất ranh giới thật.

Tính đúng đắn đến từ việc chọn identity ổn định, dùng ràng buộc duy nhất để phân xử cạnh tranh, commit inbox cùng business update, rồi xác nhận broker. Mọi side effect bên ngoài cần một ranh giới idempotency hoặc đối soát riêng.

## Nguồn và bài đọc tiếp

- Chris Richardson, *Microservices Patterns*, mục 3.3.6, “Handling duplicate messages”, PDF trang 125–126. Sách phân tích at-least-once redelivery, handler idempotent và bảng theo dõi message ID.
- Narkhede, Shapira và Palino, *Kafka: The Definitive Guide*, ấn bản 2, chương 4, “Commits and Offsets” và “Commit Current Offset”, PDF trang 163–168. Dùng để đối chiếu checkpoint Kafka với xử lý nghiệp vụ.
- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [INSERT và ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html), [Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html). Cú pháp minh họa ở bài này là PostgreSQL 18.
- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests). Ví dụ provider cụ thể; thời hạn và hành vi phụ thuộc API version.
- Bài liên quan: [Consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/), [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [Delivery, ordering và xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/), [Kafka transactions và delivery boundary](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).
