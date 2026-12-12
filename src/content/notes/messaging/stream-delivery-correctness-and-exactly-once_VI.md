---
title: "Correctness của pipeline và exactly-once"
category: "Messaging"
tags: ["stream-processing", "exactly-once", "idempotency", "database", "integrity", "transactions"]
description: "Theo dấu một event từ Kafka qua phép biến đổi, database và notification để xác định ranh giới exactly-once, xử lý retry và kiểm chứng tính toàn vẹn end-to-end."
updated: 2026-11-15
translationKey: "messaging/stream-delivery-correctness-and-exactly-once"
draft: false
---

Một pipeline nhận event từ Kafka, cập nhật database rồi gửi thông báo. Nhìn trên sơ đồ, nó chỉ có ba bước. Nhưng nếu worker chết ngay sau khi database commit, Kafka chưa biết việc đó đã xong. Nếu nhà cung cấp email đã gửi thư nhưng phản hồi bị mất, worker cũng không biết nên thử lại hay dừng. Mỗi lần thử lại có thể cứu một tác vụ bị bỏ dở, hoặc tạo thêm một hiệu ứng trùng.

Vì vậy, câu hỏi hữu ích không phải là “engine có exactly-once không?” mà là: **nghiệp vụ nào phải đúng, dữ liệu nào cùng thay đổi, và mỗi lần crash để lại trạng thái nào?** Khi ta đặt ranh giới cụ thể như vậy, “exactly-once” trở thành một hợp đồng có thể kiểm tra thay vì một nhãn quảng cáo.

## 1. Đo tính đúng đắn bằng điều người dùng cần giữ đúng

Một message có thể được giao hai lần mà nghiệp vụ vẫn chỉ có một kết quả. Ngược lại, message có thể xuất hiện đúng một lần trong topic nhưng ứng dụng ghi nhầm số tiền. Số lần gọi hàm hay số lần delivery tự nó không nói cho ta biết dữ liệu có đúng hay không.

Hãy bắt đầu bằng invariant của nghiệp vụ. Ví dụ: mỗi payment ID chỉ tạo tối đa một bút toán; tổng debit và credit phải cân bằng; notification chỉ được gửi cho payment đã được ghi nhận; một retry phải trả lại cùng kết quả của yêu cầu ban đầu. Invariant nói điều gì phải luôn đúng dù worker restart, request timeout hoặc event được giao lại.

Từ invariant, ta lần ngược để hỏi mỗi bước sở hữu state nào, có thể commit riêng ở đâu, và có cách nào phát hiện dữ liệu lệch hay không. Cách bắt đầu này giúp tránh việc bật một chế độ “exactly-once” rồi giả định mọi điều khác đã được xử lý.

Lỗi trong một dịch vụ stateless thường biến mất sau khi sửa code và khởi động lại; lỗi đã ghi vào database hoặc log có thể tồn tại lâu sau khi tiến trình lỗi được thay thế. Vì thế hệ thống có state cần được thiết kế cẩn thận hơn: ta phải có cách nhận diện, kiểm tra và sửa những thay đổi sai đã trở nên bền vững. Transaction là một công cụ quan trọng để kiểm soát thay đổi, nhưng mức bảo vệ phụ thuộc isolation và cấu hình thật. Từ “consistency” nếu không gắn với invariant cụ thể thì không cho biết ứng dụng nào an toàn.

Serializable transaction và atomic commit có thể cho ngữ nghĩa mạnh, nhưng thường cần phối hợp các bên tham gia và chịu giới hạn về quy mô, khả năng chịu lỗi hoặc triển khai qua nhiều datacenter. DDIA cũng nhắc các thí nghiệm Jepsen từng cho thấy bảo đảm an toàn được quảng bá có thể khác hành vi thực tế khi có lỗi mạng hoặc crash. Khi quyết định dựa vào một guarantee, cần kiểm tra cấu hình, failure model và bằng chứng phù hợp với cách ứng dụng dùng hệ thống đó; tên tính năng không thay việc này.

## 2. Một pipeline có nguồn, phép biến đổi và sink

Một luồng xử lý có thể được nhìn qua ba phần:

- **Nguồn (source):** nơi event được tạo hoặc đọc, chẳng hạn một topic Kafka.
- **Phép biến đổi (transform):** code kiểm tra, làm giàu, lọc, tổng hợp hoặc quyết định kết quả.
- **Đích (sink):** nơi kết quả có tác dụng, chẳng hạn topic khác, state store, database, API, email hay file.

Các phần có thể nằm trong cùng một framework, nhưng quyền sở hữu dữ liệu của chúng có thể thuộc những dịch vụ khác nhau. Một processor cũng có thể gọi hệ thống từ xa trong lúc xử lý rồi ghi output về Kafka hoặc database. Gọi chung chúng là “một job” không biến các nơi lưu đó thành một transaction chung.

Ta cần phân biệt **đường dữ liệu** với **ranh giới commit**. Một event đi qua `Kafka → transform → PostgreSQL → notification provider`, nhưng Kafka, PostgreSQL và nhà cung cấp notification thường có coordinator, trạng thái bền vững và thời điểm commit riêng.

## 3. At-most-once, at-least-once và exactly-once nói về kết quả khác nhau

Các thuật ngữ delivery mô tả chuyện gì có thể xảy ra khi lỗi chen vào:

| Cách xử lý | Điều hệ thống ưu tiên | Kết quả có thể gặp |
| --- | --- | --- |
| At-most-once | Không xử lý lại sau khi đã tiến checkpoint | Có thể mất hiệu ứng nếu checkpoint tiến nhưng sink chưa ghi xong |
| At-least-once | Chỉ tiến checkpoint sau khi hiệu ứng đã được chấp nhận | Có thể xử lý lại và tạo bản ghi/hiệu ứng trùng |
| Exactly-once trong một boundary | Kết quả đã commit tương đương với một lần áp dụng trong boundary được nêu | Code có thể chạy lại; kết quả bền vững không bị nhân đôi trong phạm vi được bảo vệ |

“Exactly-once” không có nghĩa processor chỉ được CPU thực thi đúng một lần. Một hệ thống có thể chạy lại code nhiều lần sau crash, nhưng transaction, checkpoint và deduplication khiến kết quả đã commit chỉ có tác dụng tương đương một lần.

Sách dùng cụm **effectively once** cho mục tiêu áp dụng cập nhật vào một nguồn sự thật nhất quán dù producer, consumer hoặc broker gặp lỗi. Trong các ví dụ, cụm này đôi lúc được dùng gần như đồng nghĩa với exactly-once; khi thiết kế, vẫn cần gọi tên boundary và hiệu ứng cụ thể thay vì xem hai nhãn là guarantee phổ quát. Processor có thể thực thi lại vì offset hoặc thời gian stream chưa commit. Nếu mỗi lần chạy gọi HTTP, gửi email hay ghi vào sink không tham gia transaction, side effect đó vẫn có thể lặp.

Figure 7-8 minh họa điều này bằng bảng tồn kho. Event `order` cộng 100 sản phẩm `1`, `return` cộng 1 sản phẩm `2`, rồi `sale` trừ 2 sản phẩm `1`; sau khi áp dụng mỗi event đúng một lần, bảng giữ `product 1 = 98` và `product 2 = 1`. Nếu consumer áp dụng `sale` hai lần sau retry, tổng thành 96 dù cả ba event vẫn có mặt trong log. Một nhánh lọc có thể phát notification khi stock thấp; khi đó state tồn kho và output cần được bảo vệ trong cùng boundary, hoặc output phải có identity/idempotency riêng. Transaction Kafka không tự bao trùm email provider bên ngoài.

Cũng đừng gộp delivery, execution và business effect thành một lời hứa. Hãy nêu rõ event nào, consumer nào, state nào, sink nào, khoảng retry nào và lỗi nào thuộc phạm vi guarantee.

## 4. Retry tạo ra một kết quả chưa biết, không chỉ là lỗi

Giả sử client gửi một lệnh ghi database. Database commit thành công, nhưng gói phản hồi bị mất. Client nhận timeout. Từ phía client, hai thế giới có cùng biểu hiện:

1. Database chưa commit, nên thử lại là cần thiết.
2. Database đã commit, nên thử lại có thể ghi thêm lần nữa.

Timeout không cho biết trường hợp nào đã xảy ra. Đóng kết nối, TCP retransmission hay mở một kết nối mới cũng không thể trả lời thay cho ứng dụng rằng transaction trước đã commit chưa. TCP chỉ xử lý duplicate trong phạm vi kết nối của nó; request được gửi lại sau reconnect là một request mới ở tầng ứng dụng.

Đây là lý do hệ thống cần có cách nhận diện một yêu cầu nghiệp vụ qua nhiều lần gửi. Nếu retry tạo identity mới, sink không có căn cứ để biết lần thứ hai là bản lặp của lần thứ nhất.

## 5. Giữ một identity ổn định từ đầu đến cuối


Khi người dùng hoặc dịch vụ tạo thao tác, hãy gắn một ID ổn định như `paymentId`, `requestId` hay `operationId`. Truyền cùng ID qua producer, topic, processor, database và API downstream. Mỗi service có thể bổ sung ID riêng cho lần thử, nhưng không được thay ID nghiệp vụ cần deduplicate.

ID chỉ hữu ích nếu nó được lưu cùng kết quả và được kiểm tra trong cùng transaction với hiệu ứng. Mẫu “SELECT xem ID đã có chưa, nếu chưa thì INSERT rồi cập nhật số dư” dễ bị race: hai worker cùng đọc thấy chưa có rồi cùng ghi. Một unique constraint trong database có thể làm điểm phân xử nguyên tử cho cùng một key; check-then-act thuần trong application code thường không đủ.

Cùng ID với cùng payload thường có nghĩa là retry. Cùng ID nhưng payload khác là xung đột hoặc lỗi producer, không phải retry hợp lệ. Hãy giữ payload hash hoặc thông tin nghiệp vụ đủ để phát hiện việc một identity bị tái sử dụng sai.

TCP chỉ loại gói tin trùng trong phạm vi một kết nối. Nó không biết hai HTTP request ở hai kết nối khác nhau có phải cùng một thao tác của người dùng hay không. Giả sử tài khoản có $22 và trình duyệt yêu cầu chuyển $11. Database commit xong nhưng phản hồi bị mất; người dùng thấy timeout và gửi lại POST trên kết nối mới. Từ góc nhìn database, lần gửi lại là transaction khác. Nếu ứng dụng không truyền request ID ổn định, cả hai transaction có thể trừ tiền và số dư còn $0 thay vì $11.

Hãy cấp request ID trước lần thử đầu tiên, gửi lại đúng ID qua các lần retry và lưu ID bằng unique constraint trong cùng transaction với thay đổi số dư. Lần đầu ghi ID và hiệu ứng nghiệp vụ cùng commit; lần gửi lại gặp ID đã có nên không áp dụng hiệu ứng lần nữa. Ứng dụng có thể đọc kết quả đã lưu để trả lời retry. Cách này bảo vệ hiệu ứng trong database đó; email, message hay dịch vụ khác vẫn cần ranh giới riêng. Bảng request cũng có thể đóng vai trò lịch sử event cho consumer phía sau dựng dữ liệu suy ra, miễn là consumer khử lặp theo cùng identity.

Tính **idempotent** là thuộc tính của hiệu ứng: gọi lặp lại cho cùng kết quả như gọi một lần. Xóa một key hai lần thường idempotent; tăng counter hai lần thì không. Nếu sink ngoài nhận các cập nhật từ Kafka, có thể lưu cùng giá trị bộ ba `(topic, partition, offset)` của record cuối đã áp dụng rồi bỏ qua lần replay có vị trí không mới hơn. Chỉ offset thôi chưa đủ nếu nhiều partition cùng ghi một key. Cách này dựa trên việc replay cùng thứ tự, phép tính deterministic và không có writer khác cập nhật cùng giá trị ngoài giao thức; khi failover có thể cần fencing để worker cũ không tiếp tục ghi.

Duplicate từ producer cũng cần phân biệt. Broker có thể đã lưu event nhưng acknowledgment bị mất nên producer gửi lại; hai record có thể mang cùng payload nhưng offset khác. Producer cũng có thể chết sau khi publish nhưng trước khi lưu offset input, rồi tạo lại event khi chạy lại. Hãy gán business `eventId` trước lần publish đầu tiên và giữ nó qua retry. Idempotent producer có thể loại duplicate do protocol retry, nhưng không sửa được business logic tự tạo cùng event hai lần. Kafka 4.4 còn giới hạn guarantee của producer idempotent theo session; ứng dụng gửi lại cùng thao tác bằng một lời gọi mới vẫn cần identity và consumer-side guard.

## 6. Inbox trong database khử lặp một hiệu ứng cục bộ

Với at-least-once delivery, consumer có thể nhận cùng `eventId` lần nữa. Một inbox hoặc bảng processed-event ghi nhận identity đó cùng transaction với cập nhật nghiệp vụ:

~~~text
BEGIN;

Ghi (consumer_name, event_id, payload_hash) vào inbox
Nếu identity mới được chấp nhận:
    ghi ledger_entries
    ghi notification_outbox
Nếu identity đã có:
    xác minh payload_hash và đọc lại kết quả đã lưu

COMMIT;
~~~

Đây là giả mã giao dịch, không phải SQL dùng được nguyên xi ở mọi hệ. Trong ứng dụng thật, thao tác ghi inbox cần dùng unique constraint và xử lý conflict theo hợp đồng của database. Nếu marker, ledger và outbox cùng transaction, hệ thống không thể commit marker mà bỏ mất bút toán, hoặc commit bút toán mà chưa ghi dấu event đã áp dụng.

Khi event được giao lại, consumer thấy identity đã có và không áp dụng ledger lần nữa. Nó vẫn có thể xác nhận input offset sau khi đã xác minh giao dịch database trước đó tồn tại. Inbox không làm message hết duplicate; nó giới hạn một hiệu ứng tại database cụ thể, với identity, transaction và thời hạn lưu marker cụ thể.

Xem thêm [Inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) để đi sâu vào schema deduplication, retention và những giới hạn khi hiệu ứng nằm ngoài database.

Khi không có inbox database, processor có thể giữ một deduplication store theo `eventId` và kiểm tra nó trước business logic. Ưu tiên ID có sẵn như `orderId` hoặc ID do producer tạo; tự băm key/value/time chỉ hữu ích nếu các bản sao logic thật sự tạo ra cùng dữ liệu. Nếu ID mới, ghi ID và cập nhật state trong cùng transaction; nếu đã có, bỏ qua hiệu ứng lần nữa. Dedup nên nằm trong một partition stream: event có key thường về cùng partition, còn unkeyed event không bảo đảm locality. Tra chéo partition vừa tốn kém vừa khó mở rộng.

Không thể lưu mọi dedupe ID vô thời hạn với chi phí cố định. Thực tế thường dùng TTL, giới hạn kích thước hoặc cửa sổ theo thời gian/offset; cửa sổ càng ngắn thì duplicate cũ càng có thể lọt qua. Thời hạn phải dựa trên khoảng retry, replay và hậu quả nghiệp vụ. Figure 7-12 dùng 8.000 giây như con số minh họa, không phải cấu hình mặc định. Dedupe store là state bền vững: backup hoặc rebuild nó trước khi processor tiếp tục, nếu không một event đã áp dụng có thể bị xử lý lại.

## 7. Atomicity trong database chỉ bảo vệ những gì database cùng commit

Một transaction cục bộ có thể đảm bảo các thay đổi bên trong database cùng thành công hoặc cùng thất bại. Trong ví dụ trên, inbox, bút toán và notification intent có thể cùng nằm trong một transaction PostgreSQL. Nếu transaction rollback, lần giao lại có thể thử lại từ đầu; nếu commit, unique key giúp nhận ra lần giao lại.

Nhưng offset Kafka không tự nằm trong transaction PostgreSQL đó. Nếu ứng dụng commit database trước rồi mới commit Kafka offset, crash ở giữa làm event được giao lại. Đây là hướng at-least-once: có thể retry, và inbox làm lần retry không nhân đôi hiệu ứng DB.

Nếu ứng dụng commit offset trước khi database transaction thành công, crash ở giữa có thể khiến Kafka bỏ qua event chưa ghi vào database. Khi đó, dữ liệu bị mất khỏi kết quả. Vì vậy với sink DB riêng, thường cần ưu tiên ghi bền vững và idempotent trước khi tiến offset, rồi chấp nhận redelivery và xử lý nó an toàn.

[Transaction và ACID](/vi/notes/database/acid/) giải thích phạm vi atomicity bên trong một cơ sở dữ liệu. Để nối Kafka và database, ta vẫn cần một giao thức giữa hai boundary hoặc chấp nhận retry kèm deduplication.

Khi không dùng transaction client-broker, service có thể chuyển offset có thẩm quyền từ broker vào database. Mỗi lần xử lý cập nhật business state và offset trong cùng transaction database; khi commit lỗi, rollback về state tốt gần nhất, dừng consume khi kho dữ liệu không sẵn sàng rồi đọc lại từ offset đã commit ở đó. Cách này tạo effectively-once **processing trong service**, nhưng producer thường vẫn publish output ở chế độ at-least-once. Outbox hoặc CDC có thể chuyển phần thay đổi đã commit ra stream, nhưng downstream vẫn cần hiểu hợp đồng duplicate của output. [State store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) trình bày kỹ hơn cách đồng bộ state với input position.

Figures 7-13 và 7-14 lần theo cách lưu input offset cùng state trong database và cách transaction rollback khi lỗi xảy ra trước commit. Figure 7-15 cho thấy processor khởi động lại từ offset đã lưu cùng state tương ứng. Phục hồi cặp này giữ đúng tiến độ xử lý trong database; nó chưa đưa output ở broker vào cùng transaction, nên output vẫn có thể được phát lại nếu không có outbox/CDC và xử lý duplicate ở downstream.

## 8. Outbox đưa ý định gửi notification vào transaction

Không nên gửi email ngay trong transaction xử lý event rồi mới commit database. Nếu gửi thành công nhưng DB rollback, người nhận nhận tin về một việc mà dữ liệu chính thức chưa ghi. Nếu DB commit rồi worker chết trước khi gửi email, email có thể không được gửi.

Transactional outbox đổi thứ tự: trong cùng transaction database, lưu thay đổi nghiệp vụ và một hàng mô tả notification cần gửi. Một dispatcher riêng đọc outbox, gửi notification rồi ghi nhận kết quả. Khi transaction DB commit, cả nghiệp vụ lẫn **ý định gửi** đều có mặt; nếu transaction rollback thì không có ý định mồ côi.

Outbox không khiến email provider trở thành một phần của transaction DB. Nó cung cấp một hàng đợi bền vững để thử gửi lại. Nếu provider hỗ trợ idempotency key, gửi `notificationId` làm key để retry cùng một yêu cầu. Nếu provider không hỗ trợ, hệ thống phải chọn giữa chấp nhận khả năng gửi trùng, dùng một cơ chế đối soát khác, hoặc không hứa exactly-once cho notification.

Xem [Outbox, CDC và công bố event](/vi/notes/messaging/outbox-cdc-and-event-publication/) để hiểu sâu cách phát tán một thay đổi database mà không làm mất event giữa hai lần ghi.

## 9. Exactly-once của Kafka Streams có một ranh giới cụ thể


Kafka Streams tích hợp nguồn, state store nội bộ và output Kafka với giao thức transaction của Kafka. Khi cấu hình `processing.guarantee=exactly_once_v2` và thỏa điều kiện broker/configuration, framework có thể commit input offsets, cập nhật state store và ghi output topics như một kết quả nguyên tử. Consumer đọc với `read_committed` chỉ coi output transaction đã commit là kết quả hoàn tất.

Phần Processing Guarantees ở *Kafka: The Definitive Guide* dùng tên cấu hình của thời điểm xuất bản: `exactly_once` và `exactly_once_beta`. Sách nói EOS v2 cần Kafka Streams 2.6 trở lên và broker 2.5 trở lên. Trong Kafka 4.4, giá trị hiện hành là `exactly_once_v2`; `exactly_once_beta` là tên cũ cho EOS v2, còn `exactly_once` chỉ EOS v1. `at_least_once` vẫn là mặc định. Không chép nguyên cấu hình từ sách vào ứng dụng hiện tại; kiểm tra version broker và cấu hình transaction của cluster.

Figure 7-9 cho thấy ranh giới transaction client-broker: transaction cùng ghi offset input, cập nhật changelog giữ state và event output. Ba phần chỉ có thể commit như một đơn vị khi chúng cùng tham gia kho transaction của broker. Khi producer gặp lỗi vĩnh viễn, transaction không commit phần nào; consumer dùng chế độ transaction-aware không coi record chưa commit là output hoàn tất và phải giữ thứ tự offset. Trong Kafka, `read_committed` dừng ở last stable offset nếu phía trước còn transaction mở, nên một transaction lâu có thể làm chậm record phía sau trên partition đó.

Figures 7-10 và 7-11 lần theo lỗi producer: kết quả dở dang bị abort; instance thay thế khôi phục state từ changelog và reset input offsets theo vị trí tốt cuối cùng đã lưu, rồi mới mở transaction mới. Broker dọn transaction chưa hoàn tất. Có thể retry commit khi lỗi tạm thời, nhưng protocol dọn dẹp và khôi phục khác nhau theo broker; cần kiểm tra semantics của hệ đang chạy thay vì giả định mọi broker xử lý giống nhau.

Ở thời điểm sách xuất bản, tác giả mô tả Kafka là nền tảng có hỗ trợ transaction đầy đủ trong khi Pulsar còn đang phát triển tính năng này. Đó là ảnh chụp lịch sử, không phải trạng thái hiện hành: tài liệu Kafka 4.4 mô tả transaction giữa output topic và input offset cho xử lý Kafka-to-Kafka; Pulsar 5.0 hiện có transaction API để produce và acknowledge message, đồng thời có producer deduplication riêng. Pulsar transactions cần bật và cấu hình coordinator; Kafka idempotent producer và transaction cũng có điều kiện, ranh giới khác nhau. Không suy ra hai hệ có guarantee giống nhau cho mọi sink. Luôn xác định dữ liệu nào tham gia transaction và kiểm tra version đang triển khai.

Phạm vi này có giá trị: nếu task lỗi giữa processing, framework có thể phục hồi và xử lý lại mà không để lộ một tổ hợp output/offset/state dở dang trong boundary của nó. Nhưng một lệnh SQL gửi trực tiếp sang PostgreSQL, một HTTP call, một email, hoặc một producer viết thủ công ngoài topology không tự tham gia transaction đó. Tài liệu Kafka 4.4 cũng cảnh báo manual writes tạo side effect mà runtime Kafka Streams không quản lý trong guarantee của Streams API.

Một cấu hình exactly-once không thay thế việc đọc guarantee của source, processor, connector và sink. Đừng suy ra rằng “job dùng Kafka Streams” đồng nghĩa “mọi side effect của job đều exactly-once”.

Trong mô hình **atomic commit** của sách, mọi output và tác dụng của lần xử lý — message gửi sang operator kế tiếp, state operator, database write và acknowledgment/offset đầu vào — chỉ được công bố cùng nhau khi xử lý thành công; nếu không thì không phần nào của giao dịch được xem là đã commit. Framework có thể gom nhiều input message vào một transaction để chia đều chi phí protocol. Đây là transaction trong phạm vi các thành phần cùng tham gia giao thức của framework, không phải XA tự động bao trùm database tùy ý hoặc email provider. Khi một tác dụng đã rời boundary, cần idempotency, transaction tích hợp với sink, hoặc đối soát/bù trừ.

## 10. Vẽ từng commit boundary trước khi gọi hệ thống exactly-once

Hãy vẽ các nơi lưu state và đánh dấu ai quyết định commit:

~~~text
Kafka input offset ──┐
Kafka output topic ───┼── Kafka transaction (nếu cùng tham gia)
Kafka Streams state ─┘

PostgreSQL ledger + inbox + outbox ── PostgreSQL transaction
Notification provider ────────────── provider API / idempotency contract
~~~

Các mũi tên nối giữa boundary có thể mất phản hồi hoặc tiến trình có thể chết. Một transaction chỉ gộp những thay đổi thật sự thuộc giao thức của nó. Nếu PostgreSQL không tham gia transaction Kafka, Kafka không thể rollback một commit PostgreSQL; nếu email đã gửi, transaction database không thể thu hồi thư.

Bài [Transaction Kafka và phạm vi exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) phân tích sâu transaction Kafka, producer ID, offset và consumer isolation. Ở đây ta dùng nó để giữ ranh giới: Kafka guarantee có thể mạnh bên trong Kafka mà không biến thành transaction toàn doanh nghiệp.

## 11. Checkpoint phải khớp state với vị trí input

Một processor có state thường cần khôi phục đồng thời hai thứ: vị trí nào trong input đã được tính và state ứng với vị trí đó. Ví dụ, nếu checkpoint nói đã qua offset 105 nhưng counter mới chỉ tính đến 104, event ở 104 có thể bị bỏ. Nếu counter đã tính event 105 nhưng offset vẫn trỏ về 105, lần restore có thể cộng event ấy lần nữa.

Sách *Building Event-Driven Microservices* mô tả operator state như cặp partition/offset và keyed state như cặp key/state; hai phần cần được ghi đồng bộ để khớp nhau. Tuy vậy, checkpoint nhất quán của framework chỉ giải quyết state/input trong phạm vi framework. Sink bên ngoài vẫn cần transaction tương thích, idempotency hoặc khả năng sửa khi output được gửi lại.

Checkpoint có tác dụng gì, checkpoint hoàn tất được phục hồi ra sao và vì sao sink có thể nhận lại output được trình bày ở [State store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/). Bài này tập trung vào điều mà checkpoint **không** tự mở rộng: mọi hiệu ứng bên ngoài checkpoint boundary.

## 12. Bảng crash trace giúp tìm lỗi trước khi deploy

Với consumer ghi database và sau đó commit Kafka offset, hãy lần theo các điểm lỗi:

| Điểm lỗi | Điều đã chắc chắn | Khi chạy lại | Cơ chế cần có |
| --- | --- | --- | --- |
| Trước khi transaction DB bắt đầu | Chưa có hiệu ứng DB | Event được xử lý lại | Không cần khử lặp nếu chưa có side effect |
| Trong transaction DB, trước commit | DB rollback hoặc kết quả commit chưa biết | Event có thể quay lại | Retry cùng event ID; xác minh kết quả nếu commit mơ hồ |
| DB đã commit, offset chưa commit | Bút toán/inbox/outbox đã tồn tại | Event được giao lại | Inbox unique key ngăn áp dụng DB lần nữa |
| Offset đã commit trước DB | Kafka có thể bỏ qua event sau crash | Không có lần retry bảo đảm | Không commit offset trước khi sink đạt trạng thái bền vững |
| Provider gửi xong, response mất | Email có thể đã tới người nhận | Dispatcher có thể gửi lại | Provider idempotency key hoặc chấp nhận/đối soát duplicate |
| Outbox đã đánh dấu sent nhưng request chưa tới provider | DB nghĩ đã gửi, provider chưa nhận | Không có retry | Chỉ đánh dấu hoàn tất theo phản hồi/hợp đồng có thể tin cậy |

“Không biết request đã thành công chưa” là một trạng thái riêng cần được xử lý, không phải bằng chứng cho thành công hay thất bại. Thiết kế retry phải giữ identity cũ và biết cách tra cứu hoặc deduplicate kết quả.

## 13. Đừng để hai thao tác ghi riêng giả làm một transaction

Một lối tắt phổ biến là cập nhật database rồi commit offset. Nó tạo khả năng xử lý lặp, nhưng có thể an toàn nếu database thao tác idempotent. Lối tắt ngược lại—commit offset rồi mới ghi database—có thể bỏ mất event.

Tương tự, “ghi event rồi cập nhật read model” có hai thao tác. Nếu một thao tác thành công còn thao tác kia chưa xong, hệ thống cần có replay, outbox/CDC hoặc cơ chế phát hiện và sửa phần thiếu. Không có thứ tự gọi hàm nào khiến hai hệ thống độc lập trở thành nguyên tử.

Nếu thật sự cần atomic commit qua nhiều resource manager, distributed transaction/2PC có thể là một lựa chọn, nhưng nó mang chi phí phối hợp, trạng thái in-doubt và phụ thuộc hỗ trợ của từng participant. Ở nhiều pipeline, local transaction cộng event log, identity ổn định, retry và đối soát là thiết kế phù hợp hơn. Lựa chọn phụ thuộc invariant và mức độ chấp nhận trạng thái trung gian.

Serializable transaction và atomic commit cũng có giới hạn vận hành. Chúng thường phối hợp hiệu quả nhất trong một datacenter; triển khai qua nhiều datacenter có thể loại bỏ kiến trúc địa lý phân tán hoặc giới hạn quy mô và khả năng chịu lỗi. Giao dịch xuyên các loại storage khác nhau thường tốn kém. Bỏ transaction không làm bài toán đúng sai biến mất: khi đó application phải tự thực hiện nhiều phần chịu lỗi, một nơi dễ phát sinh lỗi tinh vi. Hãy chọn theo invariant và phạm vi failure cần chịu, không theo tên tính năng.

## 14. Ràng buộc trên dữ liệu bất đồng bộ cần được phân loại

Không phải ràng buộc nào cũng xử lý như nhau. Unique username hoặc “một payment ID chỉ áp dụng một lần” cần chọn một yêu cầu thắng khi có hai thao tác xung đột đồng thời. “Không bán vượt số hàng tồn” có thể là ràng buộc cứng, hoặc là chính sách mềm nếu doanh nghiệp chấp nhận đặt thêm hàng và xin lỗi khách.

Một database có unique constraint có thể phân xử các yêu cầu cùng phạm vi dữ liệu. Trong hệ phân tán, nếu hai node độc lập cùng nhận một username rồi replication bất đồng bộ, mỗi node có thể chấp nhận một người khác nhau trước khi biết xung đột. Muốn từ chối xung đột ngay, cần phối hợp đồng bộ hoặc định tuyến mọi thao tác có thể xung đột đến cùng một nơi có thứ tự quyết định.

Đây là một quyết định cần consensus: với hai yêu cầu đồng thời cùng muốn giữ username, hệ thống phải thống nhất yêu cầu nào được nhận. Cách phổ biến là một leader quyết định tuần tự; giao thức consensus như Raft giúp chọn leader mới sau lỗi và ngăn hai leader cùng quyết định trong split brain. Có thể chia theo giá trị phải duy nhất, chẳng hạn hash(username), để mỗi shard quyết định độc lập cho một nhóm username. Replication nhiều leader bất đồng bộ không thể từ chối ngay mọi xung đột. Nếu người gửi phải biết constraint được giữ trước khi nhận phản hồi thành công, cần phối hợp đồng bộ.

Hãy ghi rõ constraint là cứng hay mềm, ai sở hữu quyết định, thời điểm nào phải biết kết quả, và lỗi có thể bù trừ được không. Nếu requirement chỉ đòi phát hiện oversell rồi giải quyết, áp đặt một phép khóa toàn cục có thể tốn hơn giá trị nó mang lại.

## 15. Dùng khóa xung đột để tuần tự hóa đúng phần cần tuần tự

Một shared log cho phép các consumer nhìn thấy message theo thứ tự của log. Nếu mọi thao tác cần cạnh tranh cho cùng một tài nguyên được định tuyến cùng shard, một processor có thể đọc tuần tự và ra quyết định dựa trên state đã cập nhật.

Ví dụ, mọi yêu cầu lấy username `linh` được gửi theo shard của `hash("linh")`. Một processor đọc các yêu cầu theo thứ tự, ghi username đã giữ và phát kết quả accepted/rejected. Các username khác có thể ở shard khác và xử lý song song. Ta chỉ phối hợp phần có thể xung đột, thay vì đặt cả hệ thống dưới một lock toàn cục.

Phân vùng theo conflict key chỉ có tác dụng khi mọi writer tuân theo cùng định tuyến và state của shard phục hồi chính xác. Nếu một đường ghi khác cập nhật cùng username trực tiếp, thứ tự của log không còn bao phủ mọi thay đổi. Thứ tự cục bộ cũng không đồng nghĩa một global order giữa tất cả shard.

Một luồng xử lý cụ thể có ba bước: client ghi request mang username và request ID vào shard đã chọn; processor đọc tuần tự, kiểm tra state cục bộ rồi ghi kết quả accepted/rejected vào output stream; client theo dõi kết quả mang đúng request ID của mình. Mỗi shard giữ state và xử lý riêng nên throughput có thể tăng bằng cách thêm shard. Cùng nguyên tắc này có thể thực thi constraint phức tạp hơn uniqueness, miễn là mọi thao tác xung đột đều vào cùng shard và phép kiểm tra chạy theo thứ tự đó.

## 16. Multi-shard payment có thể tiến triển bằng event và deduplication

Giả sử lệnh chuyển tiền ảnh hưởng tài khoản nguồn, tài khoản đích và tài khoản thu phí. Ba tài khoản có thể nằm ở ba shard khác nhau. Transaction truyền thống cần atomic commit giữa cả ba shard, buộc chúng phối hợp và làm giảm khả năng xử lý độc lập. Một phương án khác là chia giao dịch thành các event theo từng tài khoản, giữ request ID xuyên suốt và để mỗi shard cập nhật state của mình.

Figure 13-2 trong DDIA minh họa cách làm đó. Client tạo request ID rồi ghi yêu cầu chuyển tiền vào log được partition theo tài khoản nguồn. Processor đọc log tuần tự và giữ local state suy ra từ log: số dư tài khoản cùng các request ID đã xử lý. Nếu ID đã thấy, đây là redelivery và không được giữ tiền lần nữa. Nếu ID mới, processor kiểm tra số dư; khi không đủ tiền, nó phát declined event để client biết kết quả. Khi đủ, processor reserve số tiền trong state cục bộ rồi phát các event có cùng request ID:

| Event | Shard đích | Thay đổi khi consumer áp dụng |
| --- | --- | --- |
| Outgoing payment | Tài khoản nguồn | Xác nhận khoản tiền đã được giữ và ghi nhận lệnh chuyển |
| Incoming payment | Tài khoản nhận | Cộng tiền vào số dư tài khoản nhận |
| Fee | Tài khoản thu phí | Ghi khoản phí vào state riêng |

Mỗi processor account đọc log của tài khoản mình theo thứ tự và cập nhật state riêng. Nó lưu request ID đã áp dụng để event giao lại không cộng tiền hoặc ghi phí lần thứ hai. Người gửi có thể theo dõi log tài khoản nguồn để nhận outgoing-payment hoặc declined event; client không cần giả định rằng toàn bộ tài khoản đổi trạng thái cùng một thời điểm.

Nếu source processor crash sau khi phát một vài output, request có thể được phát lại vì input được xử lý at-least-once. Khi khôi phục state và vị trí input nhất quán, processor deterministic đưa ra cùng quyết định và phát lại cùng loại event với cùng request ID. Consumer ở mỗi tài khoản loại duplicate bằng ID. Exactly-once của processor có thể giữ local state khớp với tập message đã xử lý; nó không biến ba log tài khoản thành một transaction toàn cục.

Tính nguyên tử bắt đầu từ việc append request vào một shard; các hiệu ứng còn lại lan tới shard khác theo thời gian và có thể tạm thời chưa đồng đều. Cách này giữ được invariant khi routing theo account ID, request ID ổn định, processor deterministic, log bền vững và deduplication tồn tại ở từng consumer. Đổi lại, người đọc có thể thấy trạng thái trung gian. Nếu nghiệp vụ đòi mọi shard đổi cùng lúc hoặc cần từ chối ngay một constraint xuyên nhiều shard, distributed transaction hoặc phối hợp đồng bộ có thể vẫn cần thiết.

## 17. Timeliness và integrity là hai câu hỏi riêng

**Timeliness** hỏi người dùng có đang nhìn thấy trạng thái đủ mới hay không. **Integrity** hỏi dữ liệu có bị mất, áp dụng sai, trùng hoặc tự mâu thuẫn hay không. Hai câu hỏi này thường bị gộp vào từ “consistency”. Trong ACID, consistency thường nói đến invariant nghiệp vụ mà transaction phải giữ; trong CAP, consistency thường chỉ tính tuyến tính (*linearizability*): người đọc có thể xem các thao tác như thể chúng xảy ra theo một thứ tự toàn cục. Vì thế hãy nói rõ mình đang đòi trạng thái mới đến đâu hay đang giữ sự thật nghiệp vụ nào.

Một read model có thể chậm vài giây nhưng vẫn đúng với log mà nó đã xử lý và hội tụ sau khi consumer bắt kịp. Đây là vấn đề freshness/timeliness. Một bút toán bị áp dụng hai lần, một event bị mất, hoặc tổng số dư sai tại cùng một vị trí log là vấn đề integrity; chờ lâu không tự sửa được. Trên sao kê thẻ, giao dịch mới có thể chưa xuất hiện ngay trong ngày, nhưng số dư vẫn phải bằng số dư trước đó cộng các giao dịch thực sự đã ghi nhận. Một lần charge bị lặp hoặc bị mất là lỗi toàn vẹn, không phải độ trễ bình thường.

Transaction truyền thống thường có thể giữ cả tính nguyên vẹn của một nhóm thay đổi và quy tắc hiển thị trong phạm vi isolation/commit mà database thật sự cung cấp. Dataflow bất đồng bộ tách hai điều đó ra: producer có thể hoàn tất trước khi consumer tạo xong output. Nếu người dùng phải biết kết quả trước khi request trả về, ứng dụng cần chờ output tương ứng; chờ chỉ truyền đạt kết quả, không tự làm cho phép tính hay dữ liệu trở nên đúng.

Một pipeline vẫn có thể giữ integrity mà không chờ từng consumer. Ta biểu diễn một thao tác ghi bằng một message có thể append nguyên tử, dẫn xuất các view bằng phép biến đổi deterministic, mang request ID ổn định qua các bước và giữ message bất biến để phát lại. Cùng các cơ chế đó đã xuất hiện trong phần transaction, inbox và replay ở trên; chúng bảo vệ khỏi mất hoặc áp dụng lặp hiệu ứng trong phạm vi đã nêu, chứ không hứa mọi view luôn mới nhất.

## 18. Ràng buộc mềm có thể dùng bù trừ, nhưng invariant vẫn phải rõ

Một số ràng buộc có thể được xử lý sau khi ghi nhận nếu doanh nghiệp chấp nhận hậu quả và có cách bù trừ. Điều đó không có nghĩa dữ liệu có thể sai vô thời hạn. Hệ thống vẫn phải biết invariant nào đang tạm thời bị nới, ai chịu trách nhiệm xử lý và dấu hiệu nào cho biết việc khắc phục đã xong.

| Tình huống | Vi phạm có thể chấp nhận | Cách xử lý sau đó |
| --- | --- | --- |
| Kho nhận đơn nhiều hơn lượng đang có | Đơn có thể giao trễ | Đặt thêm hàng, xin lỗi và giảm giá nếu cần |
| Hãng bay bán nhiều vé hơn số ghế | Có thể có khách không được lên chuyến bay | Hoàn tiền, nâng hạng hoặc bố trí khách sạn |
| Tài khoản cho phép âm trong hạn mức | Một số lượt rút vượt số dư hiện tại | Giới hạn tổng rút theo ngày và thu phí thấu chi |
| Hai tổ chức đối soát thanh toán bất đồng bộ | Bản ghi tạm thời chưa khớp giữa hai bên | Đối soát và xử lý khoản lệch theo quy trình |

Một transaction bù trừ không xóa điều đã xảy ra. Nếu thẻ bị trừ hai lần, refund là một hiệu ứng mới; nó không biến lần charge thứ hai thành chưa từng tồn tại. Hãy giữ identity giao dịch gốc, lịch sử thay đổi, người hoặc hệ thống sở hữu việc xử lý và trạng thái bù trừ. Chi phí có thể là tiền, thời gian hỗ trợ, uy tín hoặc nghĩa vụ pháp lý.

Nếu việc khôi phục sau đó rất tốn kém hoặc không thể đảo ngược, vẫn cần kiểm tra trước hành động nguy hiểm đó. Với constraint mềm, có thể ghi nhận theo hướng lạc quan rồi kiểm tra và xử lý chênh lệch; không nhất thiết mọi write đều phải chờ cùng một quyết định toàn cục. Với constraint cứng như không ghi nhận một payment hai lần, “sửa về sau” có thể không đủ.

Đây là cơ sở của hệ thống tránh coordination ở những chỗ không cần nó. Các vùng có thể nhận write và nhân bản bất đồng bộ giữa nhiều data center vẫn có thể giữ integrity nếu mỗi thao tác có một chủ sở hữu rõ ràng, dữ liệu dẫn xuất được cập nhật đúng và constraint xuyên vùng không bị giả định là tức thời. Đổi lại, tính tuyến tính toàn cục bị yếu đi và người dùng có thể thấy trạng thái cũ trong lúc cập nhật lan truyền. Transaction serializable vẫn hữu ích ở phạm vi nhỏ nơi nó giải quyết invariant thật sự; không cần buộc mọi thao tác phải trả chi phí coordination xuyên vùng. Lựa chọn là cân bằng giữa số lần phải bù trừ với hiệu năng và khả năng tiếp tục phục vụ khi một vùng không liên lạc được.

## 19. Kiểm tra độc lập để không chỉ tin vào một lời hứa

Transaction, replication và bảo vệ ở tầng mạng đều dựa trên một mô hình lỗi. Ta có thể giả định process sẽ crash, mạng có thể trễ hoặc mất message, dữ liệu đã fsync sẽ không biến mất, memory không tự đổi bit và phép nhân của CPU trả kết quả đúng. Những giả định này giúp thiết kế có thể thực hiện được, nhưng mô tả điều thường xảy ra chứ không phải lời hứa tuyệt đối. Ở quy mô lớn, một lỗi rất hiếm trên từng thiết bị vẫn có thể xuất hiện đủ thường xuyên để người vận hành gặp nó.

Bug phần mềm tạo thêm một đường lỗi khác. Database có thể có bug trong enforcement constraint; application cũng có thể dùng sai foreign key, transaction hoặc isolation level. ACID không chứng minh transaction của ứng dụng diễn tả đúng nghiệp vụ. Một database transaction có thể commit nguyên tử một giá trị sai mà code đã tính nhầm.

Vì vậy hệ thống trưởng thành không chỉ dựa vào lời hứa “ổ đĩa luôn tốt” hay “backup đã chạy”. Chúng đọc lại và so sánh bản sao dữ liệu để tìm corruption im lặng; người vận hành cũng cần thử restore backup định kỳ, trước khi incident buộc họ phát hiện bản sao không dùng được. Thời điểm phát hiện quan trọng: dữ liệu sai càng đi xa qua nhiều consumer thì càng khó khoanh vùng và càng tốn kém để sửa.

Đối với dữ liệu dẫn xuất, hãy kiểm tra từ nguồn đến nơi sử dụng: so số event với số effect trong một khoảng và cùng watermark; so tổng tiền theo currency/account; lấy mẫu record rồi lần về event nguồn; hoặc tính lại projection trong generation riêng. Checksum và hash giúp tìm byte hoặc vùng dữ liệu khác nhau, nhưng hash đúng không chứng minh một giá trị nghiệp vụ đúng. Khi có thể, hãy so với invariant hoặc phép tính độc lập thay vì chạy lại cùng logic có thể đang sai.

Auditability còn phụ thuộc ta đã lưu được lý do của thay đổi hay chưa. Transaction log thường cho biết row nào đã insert/update/delete, nhưng không nhất thiết giữ được ý định người dùng và nhánh logic đã tạo thay đổi. Một event bất biến có thể biểu diễn thao tác nghiệp vụ ban đầu; các trạng thái sau đó được dựng lại bằng phép biến đổi deterministic. Lặp lại log bằng cùng phiên bản code phải tạo cùng kết quả, giúp truy lại nguồn gốc, so hai lần tính toán hoặc tái hiện một bug. Điều đó chứng minh tính lặp lại, không chứng minh phép biến đổi đúng: một bug deterministic vẫn có thể tái tạo sai lệch.

Kiểm tra toàn tuyến cũng áp dụng cho bảo mật. Ethernet và TCP có checksum hoặc kiểm tra lỗi trong phạm vi từng tầng truyền tải; TLS cung cấp bảo vệ tính toàn vẹn và xác thực cho kết nối đã thiết lập. Chúng không phát hiện application gửi sai giá trị hay disk sửa dữ liệu sau khi nhận. TLS cũng không che dữ liệu khỏi một server bị xâm nhập. Nếu cần chỉ bên gửi và người nhận dự định đọc được nội dung, mã hóa và xác thực phải chạy từ đầu gửi đến ứng dụng nhận. Lớp bảo vệ thấp hơn vẫn hữu ích, nhưng phạm vi của nó không thay thế kiểm tra đầu-cuối.

Một số hệ thống dùng log ký số, blockchain hoặc cấu trúc Merkle để tăng khả năng phát hiện sửa đổi và chứng minh một record có nằm trong tập dữ liệu hay không. Chúng không chứng minh record lúc đầu là sự thật, cũng không chứng minh rằng mọi giao dịch đáng lẽ phải ghi đều đã vào log: nếu application ghi sai hoặc bỏ sót một thao tác rồi log ký dữ liệu hiện có, chữ ký vẫn hợp lệ. Một số blockchain dùng consensus chịu lỗi Byzantine để các node đồng ý về cùng thứ tự event dù có node hỏng, nhưng chi phí đồng thuận và vận hành lớn nên không phù hợp với đa số ứng dụng. Certificate Transparency là ví dụ hẹp hơn: log append-only cùng Merkle tree giúp kiểm tra certificate TLS đã được ghi nhận; mỗi log có leader riêng nên không cần tạo một consensus toàn cầu cho việc thêm record. Các công cụ này bổ sung bằng chứng kiểm toán, không thay invariant nghiệp vụ và quy trình đối soát.

Kiểm tra end-to-end định kỳ làm ngắn thời gian dữ liệu sai không bị phát hiện và giúp nhóm thay đổi code hoặc storage với cơ sở tin cậy hơn. Hãy ghi rõ invariant, phạm vi, watermark, tần suất kiểm tra, owner và cách sửa. Append-only history hỗ trợ điều tra hoặc phục hồi, nhưng code sai vẫn có thể thêm một fact sai; không một kiểu log nào loại bỏ nhu cầu xác minh.

## 20. Lag là tín hiệu về độ mới, không phải bằng chứng toàn vẹn

Consumer lag cho biết consumer còn cách đầu log bao xa theo metric đã chọn. Lag tăng có thể khiến read model cũ và báo hiệu SLO timeliness bị vi phạm. Lag bằng 0 cũng không chứng minh mọi event được chuyển đúng, mọi phép tính đúng, hoặc không có duplicate.

Theo dõi nhiều lớp: offset lag và tuổi event; tỷ lệ retry, duplicate và conflict; số inbox/outbox đang pending; số lần provider trả kết quả chưa rõ; số liệu reconciliation; thời gian từ phát hiện drift đến khi sửa xong. Mỗi metric trả lời một câu khác nhau.

Nếu chỉ alert theo lag, hệ thống có thể báo xanh trong khi một sai sót logic đang tạo dữ liệu sai rất nhanh. Nếu chỉ chạy audit định kỳ, người dùng có thể thấy dữ liệu cũ quá lâu. Kết hợp freshness monitoring với integrity checks và repair ownership.

## 21. Repair cần generation, provenance và một lần chuyển đổi có kiểm soát

Khi phép đối soát phát hiện projection lệch, trước hết xác định nguồn nào là source of record, khoảng event bị ảnh hưởng, code/config version đã tạo projection và những sink nào đã nhận side effect. Đừng xóa state mù quáng nếu chưa biết event nào cần phát lại hoặc email/payment nào không thể rút lại.

Một cách ít rủi ro là rebuild projection vào generation mới: cố định input range và phiên bản transform, chạy lại event, so invariant và kết quả, rồi mới chuyển reader sang generation đó. Giữ generation cũ đủ lâu để điều tra hoặc rollback. Đây là repair cho dữ liệu dẫn xuất; side effect bên ngoài cần quy trình riêng, có thể là refund, thông báo đính chính hay đối soát thủ công.

[Nội dung về replay và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) giải thích cách cô lập backfill. [Determinism và tái xử lý](/vi/notes/messaging/deterministic-processing-ordering-and-reprocessing/) giải thích vì sao phải cố định cả code, reference data, thời gian và thứ tự chứ không chỉ giữ lại event log.

## 22. Lần theo ví dụ: một payment event qua Kafka, DB và email

Giả sử input là `evt-91`: payment `pay-91` của đơn `order-17`, số tiền `1.200 VND`. Mục tiêu là tạo tối đa một bút toán cho payment này, giữ lịch sử có thể audit, và thông báo cho khách rằng payment đã được ghi nhận. Consumer đọc event, kiểm tra currency/amount, ghi inbox + ledger + outbox trong cùng transaction DB, sau đó commit Kafka offset. Dispatcher gửi notification từ outbox.

| Bước | Trạng thái sau bước | Nếu tiến trình chết |
| --- | --- | --- |
| Đọc `evt-91` ở Kafka | Chưa có thay đổi bền vững | Kafka có thể giao lại; an toàn để bắt đầu lại |
| Bắt đầu transaction DB, ghi inbox và ledger | Chưa commit | DB rollback; retry cùng ID |
| Commit inbox + ledger + outbox | Bút toán và ý định gửi cùng tồn tại | Nếu offset chưa commit, Kafka giao lại; inbox nhận ra retry |
| Commit offset Kafka | Consumer tiến tới event tiếp theo | Chỉ an toàn sau khi DB đã commit |
| Dispatcher gửi `notify-pay-91` | Provider có thể đã gửi | Nếu response mất, retry cùng provider key nếu có |
| Ghi trạng thái notification đã gửi | Outbox được đóng | Cần dựa vào phản hồi/provider contract, không đoán từ timeout |

Khi xử lý lại `evt-91` sau bước DB commit, unique event/payment ID ngăn ghi thêm một ledger. Khi gửi notification lại, `notify-pay-91` chỉ ngăn duplicate nếu provider hỗ trợ và còn giữ idempotency key trong thời gian cần thiết. Kafka exactly-once có thể bảo vệ output Kafka/state nội bộ của Streams; nó không tự bảo vệ hai hiệu ứng DB/API vừa nêu.

Ví dụ này là trace suy luận, không phải benchmark hay chương trình đã chạy. Database, schema và provider cụ thể cần được kiểm tra theo API/version của chúng trước khi triển khai.

## 23. Đổi một điều kiện: provider không nhận idempotency key

Giả sử nhà cung cấp email không hỗ trợ key chống trùng. Dispatcher gửi thư thành công nhưng mất response; lần retry có thể tạo thư thứ hai. Outbox giúp không quên gửi, nhưng không thể biết chắc lần gửi đầu đã tới người nhận hay chưa.

Ta có thể thiết kế nội dung thông báo chịu được duplicate, gửi link tới một trạng thái payment duy nhất thay vì tạo hai yêu cầu nghiệp vụ, ghi nhận trạng thái `delivery_unknown` để đối soát, hoặc chọn không retry tự động sau một ngưỡng và chuyển sang xử lý vận hành. Không có lựa chọn nào cho phép tuyên bố “email chắc chắn được gửi đúng một lần” nếu provider không cung cấp hợp đồng hỗ trợ và ta không có cơ chế xác minh tương đương.

Điều kiện thay đổi làm lộ ranh giới guarantee: DB ledger vẫn có thể đúng một lần trong transaction local; notification thì chỉ có guarantee mà provider và dispatcher cùng thực hiện được.

## 24. Trả lời câu hỏi vận dụng: engine exactly-once chưa bao phủ điều gì?

Cần liệt kê mọi effect không tham gia transaction/checkpoint của engine: ghi PostgreSQL/MySQL bên ngoài; gọi HTTP hoặc payment API; gửi email/SMS; ghi file hoặc object storage; thao tác với một broker khác; tương tác với người dùng gửi lại request; và bất kỳ state nào do code tự ghi ngoài state store được quản lý.

Với mỗi effect, hãy hỏi: identity nào theo nó qua retry; hiệu ứng và marker có commit cùng nhau không; timeout tạo kết quả mơ hồ nào; retry có idempotent không; key được giữ bao lâu; nếu không thể khử duplicate thì có thể phát hiện và bù trừ không? Nếu chưa trả lời được, guarantee dừng ở trước effect đó.

Một cách nói chính xác là: “Kafka Streams bảo vệ input offsets, managed state và Kafka outputs trong transaction boundary của nó; PostgreSQL được bảo vệ bằng inbox/unique constraint trong transaction DB; email được gửi at-least-once bằng outbox và provider idempotency key nếu provider hỗ trợ.” Câu này dài hơn “hệ thống exactly-once”, nhưng nói đúng ai bảo vệ điều gì.

## 25. Checklist thiết kế trước khi đưa pipeline vào vận hành

- Viết invariant của nghiệp vụ bằng điều kiện có thể kiểm tra.
- Vẽ source, transform, state store, từng sink và ai sở hữu chúng.
- Đánh dấu mọi transaction/checkpoint boundary và chỗ có kết quả commit mơ hồ.
- Tạo business/request/event identity ổn định; phát hiện ID trùng nhưng payload khác.
- Đặt unique constraint hoặc dedupe marker ở cùng transaction với hiệu ứng DB.
- Dùng outbox cho intent phát event/notification; xác minh hợp đồng idempotency của receiver.
- Chọn thứ tự side effect/offset để ưu tiên không mất dữ liệu, rồi xử lý duplicate an toàn.
- Trace crash trước/sau từng commit, timeout, retry, rebalance và restore.
- Phân loại constraint cứng/mềm; quyết định chỗ cần coordination và chỗ chấp nhận compensation.
- Đo riêng timeliness và integrity; có đối soát, audit và người sở hữu repair.
- Nêu rõ retention của input, dedupe marker, idempotency key, state và generation.

## 26. Task failover giữ dịch vụ chạy không tự tạo exactly-once

Kafka Streams có thể giao lại task sau lỗi, nạp state từ changelog và tiếp tục từ input progress đã commit. Cơ chế này nói về khả năng tiếp tục xử lý và độ mới của kết quả; nó không tự nói event có thể được áp dụng lặp hay không. Nếu recovery phát lại input theo at-least-once, handler hoặc sink vẫn có thể nhìn thấy cùng một event lần nữa.

Exactly-once của Kafka Streams cần cấu hình processing guarantee tương ứng và một ranh giới commit bao trùm offset đầu vào, cập nhật state và output Kafka. Cấu hình hiện hành của Kafka 4.4 dùng `exactly_once_v2`; đây là lựa chọn khác với ví dụ và tên API lịch sử trong sách. Transaction của Kafka không tự mở rộng sang database bên ngoài, email hay HTTP provider. Với side effect ngoài Kafka, vẫn cần idempotency, inbox/outbox hoặc giao thức phối hợp phù hợp.

Sách nhắc static group membership, cooperative rebalancing và cải tiến exactly-once như các cơ chế giúp xử lý lỗi tốt hơn. Chúng giải quyết các phần khác nhau: rebalancing thay đổi tốc độ và phạm vi chuyển task; exactly-once xác định tính nguyên tử của tiến độ, state và output trong ranh giới hỗ trợ. Không suy ra guarantee nghiệp vụ chỉ từ việc consumer group tự phục hồi.

## Tóm lại: guarantee chỉ có nghĩa khi hiệu ứng và ranh giới được gọi tên

Một pipeline có thể chạy code nhiều lần nhưng chỉ commit một lần ở một sink nếu boundary có transaction hoặc deduplication phù hợp. Khi đi qua database, provider hay dịch vụ khác, mỗi ranh giới cần cách xử lý retry và kết quả mơ hồ riêng. Event ID, unique constraint, inbox/outbox, xử lý deterministic, đối soát và repair ghép lại thành một hợp đồng end-to-end có thể kiểm tra.

Đừng hỏi hệ thống “có exactly-once không?” một cách chung chung. Hãy hỏi **effect nào**, **được bảo vệ ở đâu**, **identity nào dùng để nhận diện retry**, **lỗi nào vẫn nằm ngoài boundary**, và **làm sao biết dữ liệu còn nguyên vẹn**.

## Nguồn đọc và phạm vi

- *Designing Data-Intensive Applications*, 2nd edition, chương 13, “A Philosophy of Streaming Systems”, PDF pp.579–602. Đã đối chiếu Figure 13-1 (p.580) và Figure 13-2 (p.593); phần được dùng gồm correctness, end-to-end argument, idempotency, constraint enforcement, multi-shard event processing, timeliness/integrity và audit. PDF pp.603 trở đi không thuộc block bài này.
- *Building Event-Driven Microservices: Leveraging Organizational Data*, chương 11, “Heavyweight Framework Microservices”, PDF pp.195–216. Bài dùng sơ đồ topology/worker, quan hệ partition với task và phần checkpoint ghép operator offset với keyed state (pp.198–205); các chi tiết chọn framework, deployment và session-window được giải thích ở [Framework stream processing và lựa chọn triển khai](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/). PDF p.216 trống.
- *Building Event-Driven Microservices*, chương 7, “Stream Processing,” PDF pp.143–151, phần effectively-once, client-broker transactions, producer duplicates, consumer deduplication và transaction của state store; đã đối chiếu Figures 7-8–7-15. *Kafka: The Definitive Guide*, 2nd edition, chương 14, “Processing Guarantees,” PDF pp.613–614 và “Surviving Failures,” p.649. Các phần này phân biệt guarantee trong framework với effect ở sink riêng; chi tiết transaction Kafka tiếp tục ở bài chuyên biệt.
- [Apache Kafka 4.4: Core Concepts — Processing Guarantees](https://kafka.apache.org/44/streams/core-concepts/): phạm vi atomic giữa input offsets, state stores và Kafka output topics của Kafka Streams.
- [Apache Kafka 4.4: Configuring a Streams Application](https://kafka.apache.org/44/streams/developer-guide/config-streams/): `processing.guarantee`, yêu cầu và cấu hình liên quan; phần manual writes nêu giới hạn side effect ngoài runtime.
- [Apache Kafka 4.4: Design — Message Delivery Semantics and Transactions](https://kafka.apache.org/44/design/design/): atomic commit giữa Kafka output records với consumer offsets, isolation level và yêu cầu phối hợp của external sink; checked 2026-11-07.
- [Apache Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/): idempotent writes, retry/configuration conditions, and `transactional.id`; checked 2026-11-07.
- [Apache Kafka 4.4 KafkaProducer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html): producer-idempotency limits, application-level resends, and transactional producer setup; checked 2026-11-07.
- [Apache Pulsar 5.0 Transactions API](https://pulsar.apache.org/docs/5.0.x/transactions-api/): transactional produce/ack behavior and coordinator configuration; checked 2026-11-07.
- [Apache Pulsar 5.0 Messaging Concepts](https://pulsar.apache.org/docs/5.0.x/concepts-messaging/): broker-side producer deduplication and its relationship to effectively-once processing; checked 2026-11-07.
- [Transaction Kafka và phạm vi exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/), [Inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [Outbox, CDC và công bố event](/vi/notes/messaging/outbox-cdc-and-event-publication/), [State store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) và [Determinism và tái xử lý](/vi/notes/messaging/deterministic-processing-ordering-and-reprocessing/) đi sâu vào từng cơ chế được nối ở đây.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.613–614 (R0612): processing guarantee, tên exactly_once/exactly_once_beta và giới hạn version trong sách. Kafka Streams 4.4 configuration được kiểm tra cho exactly_once_v2 hiện hành và điều kiện broker.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF p.649: consumer group/task failure recovery and the separate improvements to exactly-once semantics; failover alone does not define an application’s external side-effect guarantee.
- [Kafka Streams 4.4 Core Concepts](https://kafka.apache.org/44/streams/core-concepts/) và [configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): exactly-once v2 atomic boundary and current processing.guarantee configuration; checked 2026-11-15.
