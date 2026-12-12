---
title: "Case study: API, database và Kafka cùng chịu lỗi"
category: "Messaging"
tags: ["event-driven", "outbox", "kafka", "recovery", "projections"]
description: "Theo một đơn hàng qua API, transaction, outbox, Kafka và ba consumer; lần từng cửa sổ crash để biết điều gì đã bền, điều gì có thể lặp và caller thực sự biết gì."
updated: 2026-11-07
translationKey: "messaging/messaging-backend-case-study"
draft: false
---

Một khách hàng bấm “Đặt hàng” đúng lúc kết nối giữa trình duyệt và server chập chờn. Server có thể đã ghi đơn nhưng response chưa về. Sau đó connector có thể gửi event lên Kafka rồi dừng trước khi lưu checkpoint. Một consumer có thể cập nhật projection xong nhưng chưa commit offset. Nhìn từ giao diện, cả ba tình huống đều có thể hiện thành “đang tải” hoặc “thử lại”; bên trong, trạng thái đã bền rất khác nhau.

Bài này lần một đơn hàng qua API, database, outbox, Kafka và ba consumer. Mục tiêu không phải gắn nhãn toàn hệ thống là “exactly once”, mà xác định mỗi ranh giới giữ invariant nào, crash có thể để lại trạng thái nào, và caller biết được gì.

Nếu cần ôn từng cơ chế, xem [giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/), [ACID và ranh giới transaction](/vi/notes/database/acid/), [outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/), [consumer idempotency và inbox](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [transaction Kafka](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) và [phát lại, backfill, dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/). Ở đây ta nối chúng thành một luồng để nhìn ra phần mà từng cơ chế riêng lẻ không thể bảo vệ.

## 1. Đơn hàng cần giữ những điều gì?

Giả sử khách hàng gửi đơn `O-784` gồm hai sản phẩm `P-12` và một sản phẩm `P-37`, tổng tiền 850.000 đồng. API nhận khóa yêu cầu `checkout-9f2`. Hệ thống có ba consumer độc lập:

1. **Inventory** giữ projection số lượng và tạo yêu cầu giữ hàng.
2. **Notifications** gửi email xác nhận đã nhận đơn; email này chưa khẳng định kho đã giữ hàng.
3. **Order view** cập nhật trang lịch sử đơn hàng mà khách hàng tra cứu.

Ta cần tách ba trạng thái thường bị gọi chung là “đơn đã xong”:

- **Đơn được chấp nhận:** order service đã commit đơn và event cần phát.
- **Event đã được phân phối:** Kafka đã lưu event và consumer có thể đọc.
- **Tác dụng downstream đã hoàn tất:** từng consumer đã cập nhật trạng thái riêng hoặc thực hiện side effect được giao.

API có thể trả `202 Accepted` khi đơn được ghi nhận nhưng các consumer chưa xử lý xong. Response đó chỉ hứa rằng yêu cầu đã được chấp nhận để xử lý; nó không chứng minh kho đã giữ hàng hay công việc đóng gói đã được tạo. Nếu sản phẩm cần trạng thái hoàn tất, API phải cung cấp một cách tra cứu trạng thái sau đó.

## 2. Chọn ranh giới sở hữu dữ liệu

Order service là nơi sở hữu vòng đời đơn: tạo đơn, kiểm tra điều kiện đặt hàng và quyết định khi nào đơn chuyển trạng thái. Nó lưu trạng thái trong database của mình. Inventory, notification và order view giữ dữ liệu riêng phục vụ từng nhu cầu đọc; các bản sao đó là projection, không phải ba bản ghi chủ sở hữu ngang nhau của cùng một đơn.

Bài học cuối của *Building Event-Driven Microservices* đặt event broker vào vai trò lớp phân phối dữ liệu giữa các bounded context: domain công bố dữ liệu qua hợp đồng sự kiện, còn consumer xây phần đọc phù hợp với domain của họ. Đây là cách tách giao tiếp khỏi logic nghiệp vụ và kết hợp các service mới từ stream. Trong ví dụ này, database của Order vẫn là nơi quyết định trạng thái chính thức của đơn; Kafka là log phân phối bền cho downstream. Một kiến trúc khác có thể chọn broker làm nguồn sự thật cho một luồng cụ thể, nhưng phải định nghĩa retention, thứ tự, sửa sai và quyền sở hữu rõ ràng trước khi dùng cụm từ đó.

Dùng chung Kafka, schema registry và công cụ khám phá dữ liệu giúp các đội tìm hiểu hợp đồng; nền tảng điều phối container, CI/CD, monitoring và logging hỗ trợ vận hành. Dùng chung một database nội bộ để các service đọc bảng của nhau lại làm mờ quyền sở hữu: đổi một cột có thể khiến domain khác phụ thuộc vào schema mà họ không kiểm soát. Hạ tầng chia sẻ nên làm cho hợp đồng rõ và việc vận hành lặp lại được; nó không thay đội sở hữu dữ liệu.

## 3. Ghi đơn và ý định phát event trong cùng transaction

Nếu order service ghi đơn vào database rồi gọi Kafka ngay sau đó, hai ghi không thuộc một transaction chung. Có hai cửa sổ lỗi:

- Database commit nhưng gửi Kafka thất bại: đơn tồn tại mà event không tới.
- Kafka nhận event nhưng database rollback hoặc chưa commit: consumer nghe được điều mà domain chưa ghi nhận.

Outbox thu hẹp đúng khoảng trống này. Trong **một transaction của database**, order service ghi hàng `orders` và một hàng `outbox_events` mô tả event `OrderPlaced`. Nếu transaction commit, cả hai cùng tồn tại; nếu rollback, cả hai cùng biến mất. PostgreSQL mô tả transaction là nhóm thao tác all-or-nothing, nhưng transaction đó chỉ bao phủ các thao tác trong database, không tự kéo Kafka vào cùng ranh giới.

Hàng outbox và relay còn tạo thêm ghi, lưu trữ, dọn hàng và vận hành; atomicity cục bộ không làm pattern này miễn phí. [Bài outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/) so sánh chi phí, thứ tự hàng đợi và lựa chọn serialize trước hoặc sau khi ghi.

~~~sql
BEGIN;

INSERT INTO orders (order_id, customer_id, status, total_vnd)
VALUES ('O-784', 'C-17', 'ACCEPTED', 850000);

INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
VALUES (
  'evt-O-784-1',
  'O-784',
  'OrderPlaced',
  '{"orderId":"O-784","customerId":"C-17","items":[{"sku":"P-12","quantity":2},{"sku":"P-37","quantity":1}],"totalVnd":850000,"schemaVersion":1}'
);

COMMIT;
~~~

Đây là SQL giả định để minh họa ranh giới, không phải schema hoàn chỉnh hay lệnh đã chạy. Tiền dùng `total_vnd` để tránh nhập nhằng số thập phân; mã thật còn cần constraint, khóa idempotency, kiểm tra tồn kho, quyền truy cập và chính sách lưu outbox. Order service nên phát event mang ý nghĩa domain mà consumer cần, không tự động biến mọi row change trong bảng thành event công khai.

## 4. Khóa yêu cầu giúp caller thử lại cùng một ý định

Outbox bảo vệ quan hệ giữa thay đổi database và ý định phát event. Nó không tự giải quyết việc client gửi lại HTTP request khi response bị mất.

Order service có thể nhận một khóa idempotency như `checkout-9f2`, gắn với danh tính caller và loại thao tác. Trong transaction, service lưu khóa, dấu vân tay payload, `order_id` và kết quả sẽ trả; khóa có ràng buộc duy nhất. Khi request đến lại:

- Cùng khóa, cùng payload: trả lại kết quả đã lưu, không tạo đơn hay event thứ hai.
- Cùng khóa, payload khác: từ chối là xung đột, vì một khóa không được đổi nghĩa giữa các lần thử.
- Khóa mới: bắt đầu một yêu cầu nghiệp vụ mới.

Đây là hợp đồng ứng dụng cần thiết kế, không phải hành vi tự có của HTTP hay Kafka. Thời gian lưu khóa phải dài hơn cửa sổ retry thực tế. Nếu xóa khóa quá sớm, request cũ có thể được hiểu thành một đơn mới.

## 5. Response bị mất không cho biết transaction đã rollback

Giả sử database commit `O-784` và outbox `evt-O-784-1` thành công, nhưng process chết trước khi response `202` tới trình duyệt. Database có dữ liệu bền; trình duyệt chỉ thấy timeout. Timeout nói rằng caller không nhận được response trước deadline, chứ không xác nhận server chưa commit.

Khi trình duyệt gửi lại `checkout-9f2`, service tra khóa đã lưu và trả cùng `O-784`. Nếu lần đầu chưa commit, transaction không để lại đơn/outbox và lần thử lại có thể tạo kết quả. Nếu kết quả commit chưa biết ở phía server do mất kết nối đúng lúc gửi `COMMIT`, ứng dụng cũng phải tra bằng khóa ổn định thay vì tự suy đoán rằng commit thất bại.

Vì vậy “dữ liệu đã commit” và “caller biết đã commit” là hai sự thật khác nhau. Idempotency key nối hai lần quan sát thành cùng một thao tác nghiệp vụ.

## 6. Relay chuyển outbox sang Kafka, nhưng là một ranh giới khác

Một relay có thể polling bảng outbox hoặc dùng CDC đọc transaction log. Nó lấy event đã commit rồi publish lên topic `orders.events`, dùng `O-784` làm message key; với partitioner hash mặc định và số partition không đổi, các event cùng key thường vào cùng partition. Nếu cấu hình partitioner tùy chỉnh hoặc đổi số partition, phải xác minh lại thứ tự thực tế. Relay giữ `evt-O-784-1` làm event identity.

Nếu relay dừng trước khi publish, hàng outbox vẫn là dữ liệu cần phát; connector có thể tiếp tục theo checkpoint sau khi hồi phục. Nếu broker đã xác nhận publish nhưng relay dừng trước khi tiến checkpoint nguồn, cùng event có thể được gửi lại khi relay chạy tiếp. Cơ chế cụ thể phụ thuộc loại connector, checkpoint và cách lưu offset; thiết kế consumer vẫn nên nhận diện event lặp bằng ID ổn định.

Debezium Outbox Event Router hiện hành có quy ước mặc định cho event ID, aggregate ID/key, loại aggregate và payload; event ID có thể được dùng để phát hiện duplicate, còn key giúp gắn event với partition. Đây là hành vi của Debezium với cấu hình tương ứng, không phải guarantee chung của mọi relay. Cần monitor độ trễ connector, tuổi hàng outbox chưa phát, WAL/retention nếu dùng log CDC, và quy trình dọn dữ liệu.

## 7. Ba consumer giữ ba kết quả riêng

Kafka topic cho phép từng consumer group đọc cùng event độc lập. Một event của `O-784` có thể tạo ra ba đường xử lý:

| Consumer | Trạng thái hoặc tác dụng riêng | Có thể retry an toàn khi |
| --- | --- | --- |
| Inventory | Tạo reservation theo `order_id` và cập nhật projection tồn kho | Cùng event ID/đơn không tạo reservation thứ hai |
| Notifications | Gửi email “đã nhận yêu cầu” qua provider | Provider hỗ trợ idempotency key hoặc workflow có thể đối soát lần gửi |
| Order view | Cập nhật projection để trang lịch sử đọc nhanh | Upsert theo `order_id` và phiên bản event không lùi trạng thái |

Một consumer chậm không nhất thiết chặn hai consumer group còn lại. Ngược lại, API trả `202` không có nghĩa cả ba đã xong. Nếu trang khách hàng cần biết tình trạng, order service có thể lưu trạng thái downstream được báo về bằng event hoặc một workflow; việc tổng hợp trạng thái cũng có ranh giới lỗi riêng.

Mỗi consumer cần quyết định projection là **trạng thái hiện tại** hay **lịch sử các chuyển đổi**. Upsert cùng một trạng thái hiện tại có thể idempotent; cộng thêm một lần vào bộ đếm hoặc gửi email không tự idempotent chỉ vì message có cùng nội dung.

## 8. Cập nhật projection và ghi inbox cùng transaction

Giả sử consumer `order-view` xử lý event. Nó có thể mở transaction cục bộ, chèn `evt-O-784-1` vào bảng inbox có unique key, cập nhật projection cho `O-784`, rồi commit transaction. Consumer chỉ commit Kafka offset sau khi transaction cục bộ thành công.

Nếu event bị giao lại, unique constraint trên event ID cho biết consumer đã áp dụng nó. Nếu inbox và projection nằm trong cùng database transaction, hoặc cả hai được commit hoặc không cái nào commit. Cơ chế này thường được gọi là inbox/deduplication tại consumer. Chi tiết schema và thứ tự offset thuộc bài [consumer idempotency và inbox](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

Thứ tự offset quan trọng:

- **Ghi projection rồi mới commit offset:** crash ở giữa có thể phát lại; inbox/idempotent update hấp thụ lần lặp.
- **Commit offset rồi mới ghi projection:** crash ở giữa có thể khiến Kafka bỏ qua event dù projection chưa được cập nhật.

Vì vậy, “commit sau side effect” thiên về replay và cần idempotency; “commit trước side effect” có thể mất tác dụng. Nếu state đích là database ngoài Kafka, Kafka transaction không tự gộp commit offset với transaction của database đó.

## 9. Ma trận crash: dữ liệu bền và caller biết gì?

Bảng giả định database bền đúng với cấu hình, Kafka giữ record đã được xác nhận theo cấu hình replication, và các thao tác được sắp như mô tả. “Caller” ở đây là ứng dụng đã gọi API; nó không thể suy ra trạng thái của các consumer chỉ từ một response `202`.

| Điểm dừng | Trạng thái bền có thể còn | Điều caller biết | Cách tiếp tục |
| --- | --- | --- | --- |
| Trước DB commit, transaction rollback | Không có order hay outbox đã commit | Có thể chỉ thấy lỗi/timeout; response không tự nói rõ tiến trình nào đã đến đâu | Thử lại cùng khóa request |
| DB commit xong, HTTP response bị mất | Order, idempotency record và outbox cùng bền | Không biết lần đầu đã commit; chưa biết consumer hoàn tất | Thử lại cùng khóa, nhận lại cùng `order_id`; tra trạng thái |
| Relay đọc outbox nhưng chưa publish | Order và outbox còn trong DB; event chưa có ở Kafka | API caller chỉ biết yêu cầu được nhận nếu đã nhận response | Relay tiếp tục từ nguồn; theo dõi outbox age/connector lag |
| Kafka đã nhận event, checkpoint relay chưa bền | Có thể có event ở Kafka và bản ghi nguồn chưa được đánh dấu đã đọc | Không biết event đã đến Kafka nếu relay nội bộ không báo qua API | Phát lại có thể tạo duplicate; consumer dedupe event ID |
| Consumer dừng trước DB commit | Không có inbox/projection commit của event đó | Caller API không biết consumer đã thử | Offset chưa tiến theo thứ tự đã chọn; đọc lại |
| Consumer DB commit xong, offset chưa commit | Inbox/projection đã bền; Kafka có thể giao lại | Caller vẫn chỉ biết trạng thái đã được công bố bởi API/status API | Replay; inbox/unique event ID bỏ qua tác dụng lặp |
| Offset commit trước khi projection ghi | Offset có thể đã tiến, projection còn thiếu | Caller không thấy sự thiếu đó nếu không có status/monitoring | Đây là thứ tự nguy hiểm; cần khôi phục/replay từ checkpoint hoặc rebuild |
| Email/provider nhận yêu cầu, consumer dừng trước khi ghi nhận | Email có thể đã gửi; inbox/offset có thể chưa bền | API caller không biết email đã gửi | Có thể gửi lại; dùng idempotency key của provider nếu hỗ trợ hoặc đối soát |

Mỗi dòng trả lời hai câu hỏi khác nhau: hệ thống đã lưu gì, và người gọi có bằng chứng gì về kết quả. Cùng một timeout có thể ứng với chưa commit, đã commit nhưng mất response, hoặc consumer đang chậm. Cần status resource, idempotency và quan sát nội bộ để thu hẹp điều chưa biết.

## 10. “Exactly once” của Kafka dừng ở ranh giới Kafka

Kafka hỗ trợ transaction để gom output topic và offset consumer group vào cùng một quyết định Kafka. Consumer `read_committed` không trả các record thuộc transaction đã abort; các record không thuộc transaction vẫn có thể được đọc. Điều này hữu ích khi một pipeline đọc Kafka rồi ghi kết quả trở lại Kafka.

Trong case study này, các tài nguyên gồm HTTP caller, database của order, CDC connector, Kafka, database projection và dịch vụ email. Một Kafka transaction không thể rollback PostgreSQL commit, thu hồi response HTTP hay undo email đã được provider gửi. Muốn một đích ngoài Kafka tham gia guarantee, đích đó phải hợp tác bằng transaction chung phù hợp, idempotency, inbox/outbox hoặc một workflow có trạng thái và bù trừ.

Gọi guarantee đúng phạm vi: “consumer ghi output topic X và offset Y trong cùng Kafka transaction” có nghĩa rõ hơn “hệ thống xử lý đơn đúng một lần”. Không có một cờ cấu hình nào tự mở rộng transaction qua mọi dịch vụ.

## 11. Retry là quyết định theo loại lỗi và trạng thái

Lỗi tạm thời như timeout kết nối hoặc broker chưa sẵn sàng có thể được retry với backoff và giới hạn phù hợp. Một event không hợp schema hoặc vi phạm invariant có thể không tự hết khi thử lại; lặp nóng chỉ làm tăng tải và che mất vấn đề.

Consumer thường phân biệt lỗi có thể thử lại, lỗi cần dừng partition hoặc chuyển vào luồng xử lý lỗi, và lỗi nghiệp vụ cần người xử lý. Dead-letter flow phải giữ event ID, nguồn, lỗi, số lần thử và khả năng redrive; đưa message ra DLQ không chứng minh nghiệp vụ đã xử lý thành công. Khi sửa lỗi rồi replay, phải biết projection có thể nhận lại event cũ hay cần rebuild.

API retry và message retry cũng khác nhau. API dùng request idempotency key để không tạo đơn mới. Consumer dùng event ID hoặc khóa nghiệp vụ để không áp dụng side effect trùng. Một khóa không thể thay thế cho khóa của ranh giới khác.

## 12. Schema tiến hóa mà không làm ba consumer vỡ cùng lúc

Giả sử `OrderPlaced` v1 có `orderId`, `customerId`, `items` và `totalVnd`. Order service muốn thêm `deliveryWindow`. Nếu field mới optional và consumer cũ bỏ qua field lạ, rollout có thể theo kiểu mở rộng: triển khai consumer đọc được bản mới trước, sau đó producer mới bắt đầu ghi field.

Đổi tên hoặc đổi nghĩa `totalVnd` thành đơn vị khác không phải thay đổi tương thích chỉ vì JSON còn hợp lệ. Cần định nghĩa schema/version, kiểm tra compatibility theo serializer/registry đã chọn, nâng consumer trước khi producer cần chúng, và giữ cách đọc record cũ khi replay. Nếu một consumer không thể hiểu v1 và v2 cùng lúc, version hóa event hoặc tách topic có thể rõ hơn.

Schema registry giúp áp chính sách schema đã cấu hình; công cụ sinh model từ schema và dịch vụ khám phá schema giúp producer/consumer dùng cùng contract. Chúng không tự bảo đảm logic business tương thích, thứ tự triển khai đúng hay consumer đã được nâng cấp. Kiểm tra hợp đồng ở producer và consumer, bao gồm payload cũ thực sự còn trong retention.

## 13. Replay và dựng lại projection cần một điểm cắt rõ

Consumer group mới có thể đọc lịch sử để dựng projection từ đầu, nếu topic còn đủ dữ liệu và event đủ thông tin. Với projection cũ đang phục vụ request, cách an toàn hơn thường là dựng thế hệ mới bên cạnh nó:

1. Tạo projection `order-view-v2` và consumer group riêng.
2. Đọc từ mốc lịch sử đã chọn, đồng thời ghi lại offset đã xử lý cho từng partition.
3. Theo dõi lag và kiểm tra invariant: tổng bản ghi, trạng thái cuối, đơn thiếu hoặc trùng.
4. Bắt kịp luồng mới tới điểm cắt đã xác định; tránh so sánh hai projection ở các watermark khác nhau.
5. Chuyển alias/đường đọc sang v2 theo cách nguyên tử phù hợp với kho đích, rồi giữ v1 đủ lâu để rollback.

Nếu stream đã hết retention hoặc chỉ chứa event không đủ dựng state, cần snapshot/baseline khác. Nếu đổi semantics projection, replay cùng event nhưng bằng code mới có thể cho kết quả khác; hãy ghi version pipeline và cách tái lập. Rebuild còn làm tăng tải broker, database và service downstream. Book Ch.17 nhấn mạnh rằng deployment phải tính tới việc đọc lại state, SLA, tải hạ nguồn và cả chi phí khi blue/green làm hai consumer group cùng chạy.

## 14. Domain event không phải bản sao tên bảng

`OrderPlaced` nói một điều có ý nghĩa với domain: order đã được chấp nhận theo hợp đồng xác định. Một row change `orders.status = 'ACCEPTED'` chỉ cho biết dữ liệu đổi; consumer còn phải đoán event có nghĩa gì, trường nào công khai và trạng thái nào có thể tin.

Order service nên công bố payload đủ cho consumer được hỗ trợ nhưng không vô tình làm lộ toàn bộ mô hình database. Thiết kế event cần chọn singular purpose, tên và kiểu trường rõ, event ID ổn định, aggregate key, thời gian nghiệp vụ và versioning phù hợp. Mỗi consumer chịu trách nhiệm biến contract thành mô hình đọc của mình; họ không nên truy vấn trực tiếp bảng nội bộ của producer.

Điều này không buộc mỗi service phải rất nhỏ. Sách bàn về việc xác định service quanh business domain/bounded context thay vì tách theo công nghệ. Kích thước service là quyết định phụ thuộc quyền sở hữu, khả năng triển khai, đội ngũ và vận hành; event broker không tự biến một ranh giới kỹ thuật tùy ý thành domain đúng.

## 15. Kiểm thử luồng phải đưa broker và contract vào bức tranh

Unit test có thể kiểm tra quy tắc chuyển trạng thái hoặc mapping event, nhưng không kiểm tra được việc connector thật đọc outbox, schema registry từ chối schema mới, hay offset được commit sai thứ tự. Sách Ch.17 nhấn mạnh test tích hợp event-driven cùng broker/schema registry và các tương tác quan trọng. Test local có thể khởi chạy broker, registry và dependency trong cùng tiến trình hoặc sidecar container, rồi mô phỏng tải, timing, gián đoạn và lỗi để xem luồng phản ứng ra sao.

Với kiểm thử gần production, có thể tạo cluster tạm, chạy smoke/performance test, thử một instance rồi thử mở rộng ngang, sau đó hủy môi trường. Dữ liệu production dùng lại để tạo luồng thực tế phải có kiểm soát quyền riêng tư và truy cập; môi trường tạm không làm dữ liệu nhạy cảm tự an toàn.

Một test luồng có ích nên xác nhận ít nhất:

- request mới commit order và đúng một ý định outbox trong cùng transaction;
- retry cùng khóa trả cùng order; payload khác với khóa cũ bị xử lý theo hợp đồng;
- relay phát event có key, ID và schema như dự kiến;
- consumer áp dụng event, phát lại event và xử lý duplicate mà projection không bị nhân đôi;
- schema producer mới tương thích với consumer cũ trong rollout đã chọn;
- rebuild tạo projection mới rồi chuyển đường đọc đúng điểm cắt.

Test tích hợp không thay thế fault injection rộng hơn, đo lag hay thử tải ở quy mô production. Nếu sao chép dữ liệu production để tạo luồng thử, kiểm soát quyền riêng tư và bảo mật; broker tạm không làm dữ liệu nhạy cảm trở thành dữ liệu an toàn.

## 16. Deploy và recovery cũng là hành vi của hệ thống

Triển khai producer và consumer độc lập giúp đội tự chịu trách nhiệm, nhưng vẫn phải phối hợp hợp đồng và SLA. Trước khi tăng consumer instance, kiểm tra số partition và chính sách assignment. Trước khi chạy blue/green, tính đến SLA, việc đọc lại state, tải downstream, quota và cách monitor; quyết định hai group có cùng side effect hay mỗi group có state/identity riêng. Nếu cả hai cùng gửi email, việc “chạy song song để an toàn” có thể tạo hai email.

Blue-green còn có nghĩa là theo dõi hai consumer group trong thời gian chuyển đổi; nếu autoscaling dựa trên lag, phải tính cả tín hiệu của hai group. Cách này tiêu thụ thêm tài nguyên và làm vận hành phức tạp hơn. Chương 16 nêu một lựa chọn khác: giữ lớp serving đồng bộ, mỏng và luôn sẵn sàng, rồi thay backend xử lý event và cho nó đọc lại dữ liệu theo nhịp riêng. Projection đang phục vụ có thể cũ trong lúc rebuild; nếu SLA cho phép độ stale đó thì cách này tránh endpoint ngừng hẳn và giảm nhu cầu cho công cụ swap phức tạp. Đội phải nêu rõ mức stale chấp nhận được và đường rollback, rồi chọn theo tải và cách chuyển đổi.

Quan sát tối thiểu các mốc: API commit/response uncertainty, số và tuổi outbox chưa phát, connector lag, Kafka consumer lag, tỷ lệ duplicate/dedup, lỗi schema, DLQ, thời gian rebuild, watermark projection và chênh lệch giữa trạng thái chính với projection. Metric cho biết triệu chứng; event ID, correlation ID và log có kiểm soát giúp nối một request với event và consumer mà không ghi tràn dữ liệu nhạy cảm.

Một service có thể chạy bằng một worker dài hạn, một nền tảng managed hoặc hàm FaaS gọi theo sự kiện. Worker dài hạn thường cho quyền kiểm soát rõ hơn với consumer group, batching, state và vòng đời; FaaS giảm việc quản lý process nhưng có giới hạn về thời gian chạy, concurrency, cold start và kết nối broker. Broker/schema registry đầy đủ có thêm governance và khả năng vận hành nhưng tăng chi phí nền tảng. Chọn theo tải, SLA, kỹ năng đội, khả năng quan sát và cách xử lý state; đừng thêm toàn bộ nền tảng chỉ vì hệ thống có một topic.

Một luồng có vẻ deterministic khi event, thứ tự và state ban đầu đã cố định. Khi consumer gọi hệ thống ngoài hoặc phụ thuộc vào thời điểm event tới, replay có thể khác lần đầu: giá, quyền hạn, API ngoài hay dữ liệu hiện tại đã đổi. Nếu cần tái lập kết quả, ghi đủ input/version và kiểm soát side effect; không giả định replay tự cho cùng đáp án.

## 17. Một đơn hàng đi hết luồng

Với `O-784`, trình tự bình thường là:

1. Client gửi request với `checkout-9f2`.
2. Order service tạo order, idempotency record và `OrderPlaced` trong outbox bằng một DB transaction.
3. Sau commit, API trả `202` cùng `order_id`/đường tra cứu.
4. CDC relay đọc outbox và publish event có ID `evt-O-784-1` cùng key `O-784`.
5. Inventory, notifications và order-view đọc độc lập theo consumer group của mình.
6. Mỗi consumer ghi inbox/dedup cùng state cục bộ, rồi tiến offset theo thứ tự đã định.
7. Status API tổng hợp kết quả downstream nếu sản phẩm cần công bố tiến độ; đây là một projection/workflow khác, không nằm trong lời hứa ban đầu của `202`.

Nếu response mất ở bước 3, client retry cùng khóa. Nếu relay phát lặp ở bước 4, mỗi consumer hấp thụ duplicate theo event ID. Nếu order-view commit xong rồi crash ở bước 6, replay không nhân đôi projection. Nếu provider email đã nhận nhưng chưa ghi inbox, tác dụng bên ngoài vẫn có thể lặp trừ khi provider hoặc workflow có idempotency thích hợp.

Đây là một thiết kế có thể phục hồi qua nhiều cửa sổ lỗi vì mỗi ranh giới có định danh và quy tắc tiếp tục riêng. Nó không làm cho toàn bộ luồng thành một transaction duy nhất.

## 18. Kết luận: lớp giao tiếp dữ liệu là năng lực chung

Chương cuối nối các quyết định trong bài thành một bức tranh tổ chức. Khi dữ liệu của mỗi miền tăng lên, để từng service tự kéo dữ liệu từ service khác sẽ lặp lại công việc truy vấn, sao chép và phân phối. Một lớp giao tiếp dựa trên event có thể giữ và phân phối các sự kiện đã công bố để nhiều đội xây consumer riêng; nền tảng phù hợp có thể hỗ trợ thứ tự trong phạm vi đã xác định, truy cập gần thời gian thực và stream dữ liệu lớn. Các thuộc tính đó phụ thuộc vào nền tảng và cấu hình, không phải lời hứa rằng mọi event trên toàn hệ thống luôn có một thứ tự tổng thể. Nhờ tách phân phối khỏi xử lý nghiệp vụ, service có thể tập trung vào bounded context của mình, giảm phụ thuộc gọi đồng bộ và cho phép ghép projection hoặc service mới từ stream đang có.

Muốn làm được vậy, ranh giới dữ liệu phải có chủ sở hữu và contract rõ. Producer công bố những sự kiện có schema và ý nghĩa ổn định; consumer tạo mô hình đọc theo nhu cầu riêng, thay vì đọc trực tiếp bảng nội bộ của producer. Không có cách trích xuất miễn phí: gọi API trực tiếp có thể ghép chặt availability; bản sao hay dữ liệu trích xuất có thể cũ, lộ schema nội bộ hoặc mang theo rủi ro riêng tư. Hãy ưu tiên dữ liệu thật sự quan trọng và chọn contract có quản lý. “Giải phóng dữ liệu” không phải mở quyền đọc mọi dữ liệu. Tùy thiết kế, broker có thể là log phân phối bền vững hoặc nguồn chung cho một số luồng; điều đó không tự biến mọi topic thành nơi có thẩm quyền cuối cùng. Trong ví dụ O-784 của bài này, order database vẫn là nơi sở hữu trạng thái đơn, còn event và projection có vai trò riêng.

Lớp chung cũng phải được đầu tư và vận hành. Broker, schema registry hay dịch vụ khám phá schema, quản lý container, CI/CD, monitoring và logging giúp các đội không phải tự dựng lại cùng bộ công cụ; đổi lại, chúng tạo chi phí nền tảng và cần đội chịu trách nhiệm. Có thể chuẩn hóa từng phần, dùng dịch vụ cloud hoặc tự vận hành, tùy quy mô và năng lực. Framework nhẹ có thể cung cấp nhiều chức năng với ít hạ tầng hơn; nền tảng nặng có thể tách cluster/resource pool nhưng cần vận hành tương xứng. Runtime dài hạn, nền tảng managed và FaaS cũng khác nhau về điều khiển state, thời gian chạy, concurrency và khả năng replay có thể tái lập. Cách producer/consumer cơ bản hoặc FaaS linh hoạt giữa ngôn ngữ và môi trường, nhưng thường chỉ cung cấp pattern căn bản; thiếu scheduler event chuyên dụng khiến xử lý deterministic khó hơn, nên cần thư viện riêng hoặc giới hạn phạm vi dùng.

Vì vậy, event-driven microservices không phải “thêm broker là xong”. Contract phải được kiểm thử cùng broker và schema; dữ liệu thử cần được quản lý an toàn; deploy/replay phải tính tới retention, state cần dựng lại, SLA và tải hạ nguồn. Blue-green có thể giảm thời gian chuyển đổi nhưng chạy hai group và có nguy cơ lặp side effect; lớp serving luôn sẵn sàng có thể đơn giản hơn nếu chấp nhận dữ liệu cũ tạm thời. Chương kết luận không hứa một transaction xuyên toàn hệ thống: nó đề xuất một cách chia sẻ dữ liệu để các miền phối hợp, trong khi mỗi miền vẫn sở hữu state, contract và cách phục hồi của mình.

Luồng `O-784` ở trên là ví dụ áp dụng các nguyên tắc này, không phải ví dụ nguyên văn của sách. Nó cho thấy một lựa chọn cụ thể: transaction cục bộ bảo vệ đơn và ý định phát event; broker phân phối; từng consumer giữ projection riêng; quy tắc retry, replay và chuyển đổi được xác định ở từng ranh giới.

## 19. Tự kiểm tra

### 1. API đã commit order và outbox, nhưng caller nhận timeout. Caller nên tạo request mới với khóa mới hay thử lại khóa cũ?

**Lời giải:** Thử lại cùng khóa và cùng payload. Nếu transaction đầu đã commit, service tìm được kết quả cũ và trả cùng order. Khóa mới sẽ diễn tả một ý định mới và có thể tạo đơn thứ hai.

### 2. Consumer cập nhật projection trong DB thành công rồi process chết trước khi commit offset. Replay có làm projection sai không?

**Lời giải:** Kafka có thể giao lại event vì offset còn ở vị trí cũ. Nếu inbox event ID và projection được commit cùng transaction, consumer thấy event đã áp dụng và không cập nhật lần nữa. Nếu chỉ dùng phép cộng không idempotent và không có dedupe, projection có thể bị tính hai lần.

### 3. Consumer gửi email thành công rồi chết trước khi commit offset. Kafka transaction có thể thu hồi email không?

**Lời giải:** Không. Email provider là side effect ngoài transaction Kafka. Retry có thể gửi lại. Cần idempotency key do provider hỗ trợ, một dịch vụ gửi có trạng thái riêng, hoặc quy trình đối soát/bù trừ; guarantee phải nêu đúng phạm vi.

### 4. Thêm field optional `deliveryWindow` có bảo đảm mọi consumer đọc được event mới không?

**Lời giải:** Không tự động. Cần biết serializer/registry và compatibility mode, consumer xử lý field lạ ra sao, và thứ tự rollout. Optional chỉ giảm một kiểu xung đột; nó không chứng minh toàn bộ contract tương thích.

### 5. **Đổi điều kiện:** projection v2 được rebuild nhưng topic đã hết retention của một số event cũ. Có thể khôi phục chỉ bằng cách khởi động consumer từ đầu topic không?

**Lời giải:** Không, vì bản ghi đã hết retention không còn trong log để replay. Cần snapshot/baseline hoặc bản lưu lịch sử khác có thể tái lập trạng thái, rồi xác định chính xác offset để nối với stream còn lại. Nếu không có dữ liệu gốc, không thể khẳng định projection v2 đầy đủ chỉ bằng cách chạy consumer.

## Tài liệu tham khảo

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chương 17 “Conclusion”, PDF pp.303–309 (trang in 285–291). PDF p.310 trống. Chương tổng hợp communication layers, bounded contexts, shared infrastructure, schematized events, data liberation, microservices, testing và deployment. Luồng đơn hàng/API/outbox ba consumer ở bài này là case study tổng hợp, không phải ví dụ nguyên văn của sách.
- Adam Bellemare, *Building Event-Driven Microservices*, Chương 4, “Liberating Data Using Outbox Tables,” PDF pp.82–86: cùng transaction cho business row/outbox, relay at-least-once, chi phí, thứ tự, tách mô hình nội bộ và serialize trước/sau khi ghi outbox. Cơ chế capture được giải thích chi tiết trong [bài outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/).
- [PostgreSQL 18: Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html), phần transaction block và all-or-nothing; truy cập 03/11/2026.
- [RFC 9110, §15.3.3, 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3), ý nghĩa response khi xử lý chưa hoàn tất; truy cập 03/11/2026.
- [Apache Kafka 4.4: Design](https://kafka.apache.org/44/design/design/), phần Message Delivery Semantics và Using Transactions; [Kafka Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), `isolation.level`; đối chiếu semantics trong phạm vi Kafka; tài liệu 4.4 được kiểm tra 02/11/2026.
- [Debezium 3.7: Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), event ID/key, topic routing và cách áp dụng SMT; hành vi connector cụ thể phụ thuộc cấu hình, truy cập 03/11/2026.
- Đọc tiếp: [Outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/), [consumer idempotency và inbox](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [transaction Kafka và giới hạn exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/), [phát lại và dựng projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/).

Các giá trị, tên bảng, crash trace và tình huống trong bài là giả định minh họa; không có API, database, Kafka broker hay email provider nào được chạy.
