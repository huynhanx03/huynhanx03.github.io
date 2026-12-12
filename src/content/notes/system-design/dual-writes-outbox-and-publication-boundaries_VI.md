---
title: "Dual write và ranh giới phát message"
category: "System Design"
tags: ["system-design", "dual-write", "outbox", "messaging", "idempotency", "cdc"]
description: "Theo dõi một đơn hàng từ lúc database commit đến khi event tới consumer để hiểu outbox, relay, duplicate delivery và giới hạn của từng transaction."
updated: 2026-11-28
translationKey: "system-design/dual-writes-outbox-and-publication-boundaries"
draft: false
---

Đơn hàng **O-42** vừa được lưu thành công. Nhưng ngay sau khi database commit, process của **Order Service** dừng trước khi gửi **OrderCreated**. Với **Inventory Service**, sự kiện tạo đơn chưa từng xảy ra; service này không biết phải giữ hàng.

Đổi thứ tự không giải quyết được vấn đề. Nếu service gửi message trước khi lưu đơn, consumer có thể nhận **OrderCreated** trong khi transaction tạo đơn bị rollback. Hai thao tác ghi vào hai hệ thống riêng không tự trở thành một transaction chỉ vì chúng nằm trong cùng một hàm.

Bài này lần theo ranh giới đó từ database đến broker và consumer. Ta sẽ thấy transactional outbox giúp bảo toàn ý định phát event cùng dữ liệu nghiệp vụ, rồi xem vì sao relay và consumer vẫn phải chịu được message lặp.

## Một thay đổi nghiệp vụ, hai nơi ghi

Giả sử Order Service tạo đơn và thông báo cho các service quan tâm. Hai thao tác cần khớp nhau:

1. Ghi đơn vào database của Order Service.
2. Gửi OrderCreated đến broker để những service khác xử lý.

Nếu service ghi database trước rồi mới publish, process có thể chết giữa hai bước. Đơn đã tồn tại nhưng event bị mất. Nếu publish trước rồi mới ghi database, transaction database có thể thất bại sau khi message đã tới consumer. Khi đó hệ thống phát thông báo về một đơn chưa được tạo.

| Thứ tự | Sự cố ở giữa | Trạng thái còn lại |
| --- | --- | --- |
| Commit database rồi publish | Process dừng sau commit | Đơn tồn tại, event chưa tới broker |
| Publish rồi commit database | Database rollback sau khi broker nhận event | Consumer thấy event của thay đổi không tồn tại |
| Ghi database và outbox trong cùng transaction cục bộ | Process dừng sau commit | Đơn và ý định phát event cùng còn trong database |

Điểm khó không phải là chọn lệnh nào chạy trước. Hai hệ thống có hai trạng thái commit độc lập. Nếu không có một giao thức phối hợp giao dịch giữa database và broker, không có câu lệnh đơn lẻ nào biến cả hai lần ghi thành một commit nguyên tử.

Sách cũng xét giải pháp transaction phân tán bao trùm cả database và broker, rồi không chọn nó làm cách mặc định cho hệ thống hiện đại. Tác giả lưu ý một số broker ở bối cảnh xuất bản của sách không hỗ trợ cách phối hợp này. Đây là nhận định gắn với thời điểm và công nghệ của ấn bản; điểm bền vững trong lập luận là muốn có bảo đảm thì phải kiểm tra đúng giao thức và phạm vi transaction mà hai hệ thống cùng hỗ trợ.

## Outbox lưu ý định phát cùng dữ liệu nghiệp vụ

**Transactional outbox** thêm một hàng vào bảng outbox trong chính transaction lưu thay đổi nghiệp vụ. Service chưa cần gửi message trong lúc transaction ấy chạy. Nó ghi lại một lời hứa bền vững: “nếu đơn này được commit, event này cũng đã sẵn sàng để phát”.

Ví dụ dưới đây là SQL minh họa; tên bảng và cú pháp cụ thể phụ thuộc database:

~~~sql
BEGIN;

INSERT INTO orders (id, status)
VALUES ('O-42', 'PENDING');

INSERT INTO outbox_events (
  event_id,
  aggregate_id,
  aggregate_version,
  event_type,
  schema_version,
  payload
)
VALUES (
  'evt-42-v1',
  'O-42',
  1,
  'OrderCreated',
  1,
  '{"orderId":"O-42","status":"PENDING"}'
);

COMMIT;
~~~

Hai hàng được commit hoặc rollback cùng nhau. Nếu transaction rollback, đơn và event đều không xuất hiện. Nếu transaction commit, relay có thể tìm thấy hàng outbox ngay cả khi process ứng dụng dừng trước khi gọi broker.

Outbox cũng có thể giữ **command**, không chỉ event đã xảy ra. Trong ví dụ `CreateOrder` của sách, Order Service lưu đơn ở trạng thái `PENDING` cùng các command yêu cầu Consumer và Restaurant kiểm tra thông tin; chỉ sau khi transaction cục bộ commit, API mới trả order ID. Việc kiểm tra diễn ra sau response và có thể hoàn tất về sau. Outbox bảo vệ ý định tiếp tục quy trình, nhưng không biến response đầu thành xác nhận đơn đã được kiểm tra. [Bài giao tiếp service](/vi/notes/system-design/service-communication-and-contract-boundaries/) lần theo các trạng thái và contract mà client nhìn thấy.

Outbox vì thế không phải một broker thu nhỏ và cũng chưa chứng minh consumer đã nhận message. Nó là hàng đợi tạm trong database của producer. Một worker, thường gọi là **relay**, chịu trách nhiệm chuyển các hàng đã commit sang broker.

| Dữ liệu thường có | Tác dụng |
| --- | --- |
| **event_id** | Giữ identity ổn định khi cùng một event được gửi lại |
| **aggregate_id** | Cho biết event thuộc đơn hoặc aggregate nào |
| **aggregate_version** hoặc sequence | Giúp phát hiện thứ tự trong một aggregate khi hệ thống cần nó |
| **event_type**, **schema_version** | Cho biết consumer đang đọc hợp đồng và dạng payload nào |
| **payload**, **created_at** | Lưu nội dung cần phát và thời điểm tạo để truy vết |

Đây là một thiết kế minh họa, không phải schema bắt buộc. Chỉ lưu những trường có mục đích rõ; payload có thể chứa dữ liệu nhạy cảm nên cần chính sách truy cập và thời gian lưu phù hợp. Khi thay đổi cấu trúc event, schema version và quy tắc tương thích giúp producer, relay và consumer không phải triển khai đồng loạt.

## Theo dấu một event qua relay

Relay thường đọc những hàng outbox còn chờ, gửi chúng tới broker, rồi ghi nhận hàng đã được xử lý theo cách mà triển khai lựa chọn. Có hệ thống đặt thời điểm published_at; hệ thống khác xóa hàng sau khi broker xác nhận. Cơ chế cụ thể khác nhau, nhưng thứ tự giữa xác nhận và ghi nhận tạo ra một khoảng lỗi quan trọng.

~~~mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant O as Order Service
    participant D as Order database
    participant R as Outbox relay
    participant B as Message broker
    participant I as Inventory consumer
    participant ID as Inventory database

    C->>O: Create O-42
    O->>D: BEGIN; insert order + outbox event
    D-->>O: COMMIT
    O-->>C: Order is PENDING
    R->>D: Read evt-42-v1
    D-->>R: Committed outbox row
    R->>B: Publish evt-42-v1
    B-->>R: Broker acknowledgement
    R->>D: Mark row published
    B->>I: Deliver evt-42-v1
    I->>ID: BEGIN; record inbox ID + apply local effect
    ID-->>I: COMMIT
    I-->>B: Consumer acknowledgement
~~~

Phản hồi cho client có thể nói đơn đã được tiếp nhận hoặc đang ở trạng thái PENDING. Nó không nên ngụ ý mọi consumer đã xử lý xong. Outbox bảo đảm service có thể tiếp tục thử phát event sau commit; độ trễ xử lý phía sau vẫn là một phần của hợp đồng nghiệp vụ.

## Crash giữa publish và xác nhận tạo khả năng gửi trùng

Giả sử broker đã nhận event, nhưng relay chết trước khi ghi nhận hàng outbox là đã gửi. Sau khi khởi động lại, relay nhìn thấy hàng vẫn còn chờ và gửi lại cùng event. Nếu relay đánh dấu hàng hoàn tất trước khi broker xác nhận message đã được chấp nhận bền vững, một crash ở khoảng ngược lại có thể làm mất event.

Vì relay không thể luôn biết liệu broker đã nhận message hay chưa khi kết nối đứt, thiết kế thường ưu tiên giữ lại hàng và thử gửi lại. Cách này tránh bỏ quên một event đã commit, nhưng có thể phát event nhiều lần. “Gửi một lần” và “có thể phục hồi sau mọi kết quả không rõ” là hai mục tiêu khác nhau.

| Điểm dừng | Bằng chứng còn bền | Việc phục hồi |
| --- | --- | --- |
| Trước commit transaction của đơn | Chưa có đơn hoặc outbox đã commit | Client có thể gửi lại; API tạo đơn cần identity riêng nếu retry không được tạo đơn thứ hai |
| Sau commit, trước lần đọc của relay | Đơn và hàng outbox còn trong database | Relay đọc và phát hàng đó khi hoạt động lại |
| Broker nhận event, relay chưa lưu xác nhận | Hàng outbox vẫn có thể trông như chưa gửi | Relay có thể phát lại cùng event_id |
| Relay ghi hoàn tất trước khi broker xác nhận bền vững | Outbox không còn được xem là chờ | Broker có thể không có event; thứ tự này có nguy cơ mất thông báo |
| Consumer commit hiệu ứng, dừng trước khi ack | Hiệu ứng cục bộ đã commit nhưng broker chưa thấy ack | Broker có thể giao lại; consumer phải nhận ra event đã xử lý |

Mức độ bền của “broker acknowledgement” còn phụ thuộc cấu hình và hợp đồng của broker: một acknowledgement có thể chỉ nói broker đã nhận request, hoặc xác nhận theo chính sách lưu trữ cụ thể. Relay cần dựa vào đúng cam kết mà broker cung cấp, không suy đoán rằng mọi ack đều có cùng ý nghĩa.

## Inbox làm cho hiệu ứng cục bộ chịu được lần giao lặp

Consumer có thể lưu event ID đã xử lý trong một **inbox** hoặc bảng processed_messages. Bản ghi inbox và cập nhật nghiệp vụ của consumer cần nằm trong cùng transaction database cục bộ:

~~~text
BEGIN consumer-local transaction
  INSERT inbox(consumer_name, event_id)
  nếu event_id mới:
    áp dụng thay đổi nghiệp vụ cục bộ
COMMIT
ACK message
~~~

Nếu message đã được xử lý, ràng buộc duy nhất trên cặp `(consumer_name, event_id)` báo cho handler biết consumer này không được lặp hiệu ứng. Cặp khóa cho phép một consumer khác xử lý cùng event độc lập. Nếu consumer chết trước commit, cả inbox lẫn cập nhật nghiệp vụ rollback và message có thể được thử lại. Nếu nó chết sau commit nhưng trước ack, lần giao tiếp theo gặp ID đã có và bỏ qua phần cập nhật lần hai.

Cách này làm cho **một hiệu ứng trong database cục bộ** có thể chịu được retry, với điều kiện ID ổn định và inbox được giữ đủ lâu cho thời gian replay. Nó không làm một lần gọi cổng thanh toán, gửi email hay ghi vào database khác trở thành một phần của transaction inbox. Những tác động bên ngoài đó cần hợp đồng idempotency riêng, hoặc một outbox mới tại service sở hữu chúng.

## Lần theo đơn O-42 khi process dừng

Ta bắt đầu với database chưa có đơn O-42. Client gửi yêu cầu tạo đơn:

1. Order Service mở transaction, ghi đơn ở trạng thái PENDING và ghi evt-42-v1 / OrderCreated vào outbox.
2. Database commit cả hai hàng. Order Service trả kết quả tiếp nhận đơn.
3. Process dừng trước khi relay đọc outbox. Không có event nào mất: hàng outbox vẫn là việc cần làm.
4. Relay hoạt động lại, gửi evt-42-v1 cho broker. Broker nhận message, nhưng relay dừng trước khi cập nhật published_at.
5. Sau khi relay chạy lại, nó gửi lại evt-42-v1. Broker hoặc consumer có thể thấy hai lần giao.
6. Inventory Service nhận lần đầu, ghi ID đó vào inbox và áp dụng thay đổi kho trong cùng transaction. Nó commit rồi ack.
7. Khi lần giao lặp tới, inbox đã có ID; consumer không giữ hàng lần nữa và vẫn ack message.

Kết quả là đơn đã commit không bị tách khỏi ý định phát event. Đổi điều kiện ở bước 4—broker chưa nhận được event—thì relay vẫn giữ hàng chờ và thử lại. Nếu không thể phân biệt chắc chắn giữa “broker chưa nhận” và “broker đã nhận nhưng ack bị mất”, gửi lại có thể tạo duplicate. Consumer cần làm cho lần lặp vô hại.

## Polling và đọc transaction log là hai cách chạy relay

Sách mô tả hai cách phổ biến để chuyển dữ liệu outbox sang broker:

| Cách | Relay làm gì | Chi phí và điều kiện |
| --- | --- | --- |
| Polling publisher | Định kỳ truy vấn các hàng outbox chưa phát, gửi theo lô rồi cập nhật trạng thái | Đơn giản và thường đủ ở quy mô nhỏ; polling dày tăng tải truy vấn, còn nhiều worker cần cách nhận lô không tranh cùng một hàng |
| Transaction-log tailing / CDC | Đọc những thay đổi đã commit từ transaction log, lọc các thay đổi outbox rồi phát chúng | Có thể giảm truy vấn polling và độ trễ; phải vận hành connector, theo dõi offset, quyền đọc log, retention và khôi phục sau khi connector tụt lại |

Một số database NoSQL có thể ghi event cùng lần cập nhật một record, chẳng hạn append event vào một thuộc tính của aggregate. Điều này giữ được ranh giới ghi nếu database cung cấp thao tác nguyên tử phù hợp, nhưng việc tìm và phát các event chờ phụ thuộc khả năng truy vấn hoặc change stream của database.

CDC không tự biến mọi thay đổi bảng thành hợp đồng nghiệp vụ tốt. Nếu consumer nhận trực tiếp tên cột nội bộ, schema của database vô tình trở thành API. Outbox cho phép service ghi một event có chủ đích; CDC chỉ là một lựa chọn để đọc những hàng đó. Tài liệu [Debezium Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html) minh họa cách dùng event ID và aggregate ID khi chuyển hàng outbox thành message. Với Kafka, dùng aggregate ID làm key có thể giúp các event của cùng aggregate đi vào cùng partition; chi tiết ordering và xử lý song song thuộc bài [giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/).

### Các ví dụ CDC trong sách thuộc bối cảnh của ấn bản

Để so sánh các cách đọc thay đổi đã commit, Richardson nêu Debezium, LinkedIn Databus, DynamoDB Streams và Eventuate Tram. Theo mô tả trong sách, Debezium chuyển thay đổi database sang Kafka; Databus đọc Oracle transaction log để đồng bộ các kho dữ liệu dẫn xuất; DynamoDB Streams giữ chuỗi thay đổi item có thứ tự thời gian trong 24 giờ; còn Eventuate Tram có thể đọc MySQL binlog, PostgreSQL WAL hoặc dùng polling để chuyển hàng outbox sang Kafka. Thời hạn 24 giờ và các ánh xạ sản phẩm ở đây là mô tả của ấn bản, không phải bảng cam kết tính năng hiện hành.

Sách gọi transaction-log tailing là cách mạnh hơn nhưng khó tự triển khai hơn polling: có thể phải gọi API riêng của từng database hoặc dùng connector. Tác giả nêu Debezium đọc thay đổi từ MySQL, PostgreSQL hoặc MongoDB nhưng không đảm nhận API gửi/nhận message cấp ứng dụng. Eventuate Tram được ông giới thiệu như một framework gộp messaging API với việc đọc transaction log hoặc polling. Dù chọn công cụ nào, vẫn phải kiểm tra cơ chế lưu offset, thời gian giữ log, xử lý sự kiện lặp và cách khôi phục khi connector dừng lâu.

## Identity và thứ tự cần có quy tắc riêng

Các ID giải quyết những câu hỏi khác nhau. Dùng một ID cho tất cả khiến retry, tracing và dedup khó phân biệt:

| Identity | Trả lời câu hỏi |
| --- | --- |
| orderId / aggregateId | Event nói về đơn nào? |
| eventId | Đây có phải cùng một event logic đang được giao lại? |
| correlationId | Những request và message này thuộc cùng một luồng nghiệp vụ nào? |
| attempt | Relay hoặc consumer đang thử lần thứ mấy? |

Retry cùng một event giữ nguyên eventId; số lần thử tăng độc lập. Thay đổi eventId ở mỗi lần gửi lại sẽ khiến inbox coi mỗi bản gửi là một event mới và thực hiện lại hiệu ứng.

Nếu một aggregate phát OrderCreated rồi OrderCancelled, consumer có thể cần giữ thứ tự ấy. Chỉ sắp xếp hàng outbox theo timestamp chưa chắc bảo đảm thứ tự xử lý khi nhiều relay cùng chạy hoặc khi broker chia message qua nhiều partition. Thiết kế phải chọn phạm vi cần giữ thứ tự—thường là theo aggregate—ghi sequence/version có ý nghĩa, dùng routing key tương ứng và để consumer phát hiện event đến sai thứ tự. Không mặc định rằng toàn hệ thống có một thứ tự toàn cục. Xem thêm [giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/).

## Outbox giải quyết một ranh giới, không phải toàn bộ quy trình

Outbox ghép **thay đổi trong một database** với **ý định phát event** trong cùng transaction cục bộ. Nó không:

- commit database producer và broker như một transaction phân tán;
- xác nhận consumer đã hoàn thành công việc;
- ngăn relay giao message lặp;
- làm side effect bên ngoài database consumer trở nên idempotent;
- giữ đúng thứ tự nếu publisher và broker không được thiết kế để làm vậy;
- bảo đảm relay sẽ hoạt động nếu hàng chờ bị bỏ mặc hoặc transaction log hết retention.

Nếu một nghiệp vụ đi qua nhiều service, mỗi service vẫn cần bảo vệ transaction cục bộ và trạng thái nghiệp vụ của mình. Quy trình phối hợp, retry, bù trừ và phục hồi thuộc [Saga và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) và [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/).

## Framework có thể gom boilerplate; nó không thay đổi ranh giới bảo đảm

Trong ví dụ Java của Chris Richardson, Eventuate Tram đặt API cấp cao hơn lên trên thao tác gửi và nhận message cơ bản:

| Lớp API trong ví dụ | Trách nhiệm được minh họa |
| --- | --- |
| `MessageProducer` và `MessageConsumer` | Gửi message tới channel và đăng ký nhận message từ channel |
| `DomainEventPublisher` và `DomainEventDispatcher` | Phát event do aggregate tạo ra khi được tạo, cập nhật hoặc xóa; định tuyến event tới handler theo loại aggregate và loại event |
| `CommandProducer` và `CommandDispatcher` | Gửi command tới service, chỉ định reply channel và nhận command ID; dispatcher định tuyến command theo kiểu message tới handler phù hợp |

Các API này giúp ví dụ gọi một khái niệm nghiệp vụ thay vì lặp code transport cấp thấp. Hộp giải thích trong sách cũng nói rõ tác giả dùng chính framework do mình phát triển: theo đánh giá của ông tại thời điểm xuất bản, nhiều năng lực cần cho microservice chưa có framework được dùng rộng rãi; nếu không, code mẫu phải phơi bày nhiều boilerplate hoặc dựa vào một framework khác ít phổ biến. Ông đưa ra hai lựa chọn cho người đọc: dùng framework ấy hoặc đọc để tự triển khai lại ý tưởng. Đây là lời giải thích của tác giả cho lựa chọn của cuốn sách, không phải đánh giá hiện trạng hệ sinh thái.

Sách mô tả Eventuate Tram hỗ trợ transactional messaging và phát hiện message trùng. Đó là năng lực của implementation được nêu, không tự suy ra cho mọi broker hay client library. Duplicate detection chỉ bảo vệ phần hiệu ứng nằm trong transaction mà framework phối hợp được; nó không làm một lời gọi tới payment gateway hoặc một ghi ở database khác trở thành nguyên tử. Hãy giữ cơ chế tách khỏi thư viện: ghi event cùng dữ liệu trong transaction cục bộ, relay giao event và consumer bảo vệ hiệu ứng của chính nó.

## Tự kiểm tra

**1. Vì sao UPDATE orders rồi gọi broker không an toàn dù cả hai dòng đều ở trong cùng một hàm?**

Vì database và broker commit riêng. Process có thể dừng sau commit database nhưng trước publish, hoặc message có thể được broker nhận trước khi transaction database rollback.

**2. Outbox giải quyết điều gì trong lần tạo O-42?**

Nếu transaction cục bộ commit, cả đơn và hàng outbox cùng tồn tại; nếu rollback, cả hai cùng không tồn tại. Relay có thể tiếp tục tìm event sau khi process ứng dụng dừng.

**3. Broker đã nhận event nhưng relay chết trước published_at. Điều gì có thể xảy ra?**

Relay có thể gửi lại cùng event sau khi khởi động. Đây là lý do giữ eventId ổn định và thiết kế consumer chịu được duplicate.

**4. Vì sao consumer ghi inbox và cập nhật đơn vị chiếu trong cùng transaction?**

Để trạng thái “đã xử lý ID này” không commit tách khỏi hiệu ứng cục bộ. Nếu tách hai lần ghi, consumer có thể lưu inbox rồi chết trước khi cập nhật nghiệp vụ, hoặc cập nhật nghiệp vụ rồi chết trước khi lưu inbox.

**5. Outbox có bảo đảm thanh toán chỉ được thu một lần không?**

Không. Nếu consumer gọi một cổng thanh toán bên ngoài rồi mới ghi inbox, process có thể chết sau khi cổng đã thu tiền nhưng trước khi inbox commit. Cổng thanh toán cần idempotency key hoặc một cơ chế phối hợp riêng.

**6. Nếu process dừng trước khi transaction tạo đơn commit thì outbox xử lý thế nào?**

Cả đơn và outbox đều rollback nên relay không phát OrderCreated. Khi client thử lại, API tạo đơn vẫn cần nhận diện cùng yêu cầu logic nếu không muốn tạo hai đơn. Outbox bảo vệ một lần ghi cục bộ, không thay thế idempotency của request đầu vào.

## Tài liệu tham khảo

- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, phần 3.3.6–3.3.8, hình 3.12–3.14 và ví dụ Eventuate Tram (physical PDF pp.126–133); phần 3.4.2 và hình 3.18 về việc ghi order `PENDING` cùng command validation vào outbox trước khi trả response (pp.136–138). Phần replica, kết quả validation và contract response được giải thích trong note giao tiếp service.
- [AWS Prescriptive Guidance: Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), đối chiếu dual write, duplicate delivery và consumer idempotency; truy cập ngày 02/11/2026.
- [Debezium Documentation: Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), đối chiếu event ID, aggregate key, routing và payload; truy cập ngày 02/11/2026.

