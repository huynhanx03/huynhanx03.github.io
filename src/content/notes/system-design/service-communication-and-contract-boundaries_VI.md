---
title: "Giao tiếp service và hợp đồng"
category: "System Design"
tags: ["system-design", "microservices", "service-communication", "api-contracts", "sync-async"]
description: "Theo dõi cùng một luồng Checkout qua lời gọi đồng bộ và message bất đồng bộ để hiểu contract, coupling, failure propagation và trách nhiệm khi đổi cách giao tiếp."
updated: 2026-11-28
translationKey: "system-design/service-communication-and-contract-boundaries"
draft: false
---

Checkout nhận đơn có một sản phẩm, cần hỏi Inventory xem còn hàng và Payment có thể giữ khoản tiền hay không. Nếu cả hai trả lời ngay, việc gọi service khác trông gần giống gọi một hàm. Nhưng một service có thể chậm, ngừng hoạt động hoặc đã xử lý yêu cầu mà response bị mất. Lúc đó, lựa chọn giao tiếp quyết định ai phải chờ, ai biết kết quả và ai chịu trách nhiệm đưa đơn tới trạng thái cuối.

Ta sẽ theo đúng luồng Checkout này qua request/response đồng bộ và message bất đồng bộ. Trước khi chọn giao thức, cần phân biệt ba điều: contract nói hai bên hiểu gì với nhau; interaction style nói bên gọi có chờ kết quả hay không; transport là cách byte đi qua mạng. Dùng broker không tự biến một thao tác đang chờ response thành bất đồng bộ. Dùng gRPC cũng không tự loại bỏ partial failure.

Bạn nên biết [cách client giao tiếp với API](/vi/notes/network/api-communication/), [ACID và transaction](/vi/notes/database/acid/), cùng [ranh giới service và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/). Bài này tập trung vào lựa chọn contract giữa các service. Chi tiết HTTP, gRPC, saga và độ tin cậy của message có thể đọc sâu hơn ở các bài chuyên biệt.

## Contract là phần hai bên cùng dựa vào

Một service boundary cần nhiều hơn URL và kiểu JSON. Contract phải cho consumer biết:

- Thao tác nào được gọi, hoặc sự kiện nào có thể được phát.
- Mỗi trường có nghĩa gì, đơn vị nào, có thể vắng mặt không, và thay đổi của nó ảnh hưởng thế nào.
- Kết quả nào có thể trả về; lỗi nào là từ chối nghiệp vụ, lỗi tạm thời hay kết quả chưa xác định.
- Consumer có thể gửi lại yêu cầu không; yêu cầu lặp lại có tạo thêm tác dụng không.
- Dữ liệu biểu diễn trạng thái tại thời điểm nào, hoặc consumer phải tra trạng thái hiện tại ở đâu.
- Phiên bản cũ và mới được phép cùng tồn tại trong khoảng nào.

Ví dụ, trường <code>available: true</code> có thể chỉ có nghĩa “lần đọc gần nhất thấy còn hàng”. Nó không nhất thiết có nghĩa Inventory đã dành riêng sản phẩm cho đơn này. Nếu Checkout hiểu trường đó như một lời hứa giữ hàng, còn Inventory hiểu đó chỉ là ảnh chụp tồn kho, hai bên đã cùng đọc một JSON nhưng không cùng hiểu contract.

Đó là coupling về ngữ nghĩa (*semantic coupling*). Hai service không cần import chung code hay dùng chung database vẫn có thể phụ thuộc chặt nếu một bên dựa vào một ý nghĩa ngầm mà bên kia chưa cam kết. API của service có thể gồm operation được client hoặc service khác gọi và event mà service công bố. API-first design giúp phát hiện bất đồng trước khi viết hai phía: phác thảo interface/IDL, cùng review với nhóm consumer, rồi thống nhất operation, event, payload, state transition và lỗi trước khi triển khai. OpenAPI có thể mô tả bề mặt HTTP; Protobuf IDL có thể mô tả service và message gRPC. Vì hai service không biên dịch cùng một chương trình, thay đổi không tương thích có thể chỉ lộ ra khi chạy hoặc tích hợp chứ không được compiler phát hiện trước. Tài liệu máy đọc được giúp tạo client, server hoặc kiểm tra cấu trúc, nhưng schema không tự giải thích hết ý nghĩa nghiệp vụ.

Định dạng payload cũng là một phần của contract. JSON và XML là văn bản nên dễ đọc khi debug và có thể biểu diễn field tùy chọn; JSON Schema có thể mô tả và kiểm tra cấu trúc. Đổi lại, JSON/XML thường dài hơn dạng nhị phân và producer với consumer vẫn cần thống nhất kiểu dữ liệu, field vắng mặt, giá trị null và quy tắc validation. Protocol Buffers và Avro đều dùng schema/IDL để mô tả message và có thể sinh codec; binary thường giảm kích thước và chi phí parse nhưng khó đọc trực tiếp trong log. Trong phép so sánh của sách, Protobuf gắn tag với field để reader nhận diện chúng trên wire, trong khi Avro cần schema phù hợp để diễn giải dữ liệu; tác giả mô tả việc tiến hóa schema của Protobuf dễ hơn Avro. Đây là nhận xét trong bối cảnh cuốn sách, không có nghĩa mọi thay đổi Protobuf đều tương thích hoặc mọi hệ Avro đều khó tiến hóa. Với cả hai, cần theo dõi quy tắc tương thích, schema đang dùng và cách producer/consumer nhận schema. Binary không tự làm API nhanh hơn: encoding chỉ là một phần nhỏ so với round trip, xử lý server và lượng dữ liệu thực tế.

## Hai trục giúp chọn cách tương tác

Hãy mô tả interaction trước khi chọn REST, gRPC hay broker. Có hai câu hỏi riêng:

1. Một yêu cầu có một bên xử lý hay có thể tới nhiều bên?
2. Bên gọi có cần kết quả trong chính lượt tương tác này không?

| Cách tương tác | Một hay nhiều bên nhận? | Đồng bộ hay bất đồng bộ? | Điều gì xảy ra với response? |
| --- | --- | --- | --- |
| Request/response | Một bên xử lý | Đồng bộ | Bên gọi chờ một response đủ nhanh để hoàn tất lượt gọi |
| Async request/response | Một bên xử lý | Bất đồng bộ | Bên gọi gửi yêu cầu rồi làm việc khác; response tới sau và phải ghép lại với yêu cầu |
| One-way notification | Một bên nhận | Bất đồng bộ | Bên gửi không chờ response; notification chỉ báo một điều đã xảy ra, không tự xác nhận consumer đã hoàn tất |
| Publish/subscribe | Không hoặc nhiều consumer | Bất đồng bộ | Bản tin được phân phối tới những consumer đã đăng ký; publisher không đợi một consumer cụ thể |
| Publish/async responses | Nhiều bên có thể phản hồi | Bất đồng bộ | Publisher phát yêu cầu cho nhiều bên rồi thu các response đến trong một khoảng thời gian |
| Đồng bộ một-nhiều | Nhiều bên cùng phải trả lời trong một lượt | Không có kiểu tương tác tương ứng trong ma trận của sách | Fan-out đồng bộ có thể tự ghép nhiều lời gọi, nhưng làm lượt gọi phụ thuộc vào các bên được chờ |

Interaction style không bị quyết định bởi transport. Request/response có thể chạy qua REST/HTTP hoặc message broker; nếu caller vẫn chặn để chờ reply, business flow vẫn đồng bộ. Ngược lại, chỉ dùng HTTP không có nghĩa mọi tương tác đều đồng bộ. Richardson đề xuất messaging bất đồng bộ cho giao tiếp service-to-service và REST đồng bộ chủ yếu cho ứng dụng bên ngoài như mobile/web; đó là lựa chọn kiến trúc của tác giả, không phải luật áp dụng cho mọi hệ thống. Khi Checkout gửi command qua broker nhưng vẫn giữ request HTTP mở đến khi Payment trả lời, user vẫn đang chờ Payment. Broker có thể đệm message và che vị trí service, nhưng chưa cắt dependency đồng bộ khỏi luồng xử lý.

Một event nói về điều đã xảy ra, chẳng hạn <code>InventoryReserved</code>. Command nói bên nhận được yêu cầu làm điều gì, chẳng hạn <code>ReserveInventory</code>. Đặt tên command như một event dễ làm consumer tưởng quyết định đã thành công. Đặt tên event như mệnh lệnh lại khiến publisher gắn mình vào việc consumer phải làm gì.

Với message, contract còn cần một envelope đủ để vận hành luồng: channel/topic nhận message, loại message và phiên bản schema, <code>message_id</code> ổn định để nhận diện bản tin logic qua các lần gửi lại, <code>correlation_id</code> để nối cả workflow, và khi cần thì <code>causation_id</code> để chỉ message đã gây ra message này. Broker có thể có delivery tag riêng cho từng lần giao; đừng nhầm nó với message ID. Payload là dữ liệu nghiệp vụ; metadata giúp định tuyến, truy vết và xử lý lặp. Các trường này không thay cho quy tắc nghiệp vụ hoặc cơ chế chống xử lý trùng.

## Lời gọi đồng bộ làm kết quả dễ thấy, nhưng lỗi lan theo đường gọi

Trong mẫu *remote procedure invocation* (RPI), client gửi request tới service, service xử lý operation rồi trả response. Client có thể chặn thread hoặc dùng API non-blocking/reactive, nhưng về mặt tương tác nó vẫn trông đợi kết quả trong một khoảng thời gian hữu hạn. Cách viết client không xóa sự phụ thuộc vào service ở đầu kia: network có độ trễ, response có thể mất, và bên gọi có thể không biết operation đã chạy hay chưa.

Từ góc nhìn caller, các lỗi này không giống nhau. Lỗi kết nối hoặc response bị mất có thể để lại kết quả chưa xác định; request không hợp lệ cần sửa đầu vào; từ chối nghiệp vụ phản ánh trạng thái domain; lỗi server có thể tạm thời hoặc kéo dài. Response chậm phải được đánh giá theo deadline, nhưng timeout tự nó không chứng minh operation chưa chạy. Contract cần giúp caller phân biệt những kết quả này, vì retry cùng một cách có thể lặp side effect. Bài [Timeout, retry và backpressure](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) đi sâu vào chính sách chờ và gửi lại.

Ở phiên bản đầu, Checkout giữ request của khách mở cho đến khi biết kết quả từ Inventory và Payment:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant CO as Checkout
    participant I as Inventory
    participant P as Payment
    C->>CO: POST checkout
    CO->>I: Reserve SKU-7, quantity 1
    I-->>CO: Reservation R-42
    CO->>P: Authorize 80 USD
    P-->>CO: Authorization A-91
    CO->>CO: Lưu đơn CONFIRMED
    CO-->>C: Đơn đã xác nhận
    CO-)C: Phát CheckoutConfirmed
~~~

Giả sử client gửi Checkout request cho đơn <code>O-42</code>, gồm SKU-7, số lượng 1 và tổng 80 USD. Checkout dành hàng trước, rồi yêu cầu Payment authorize khoản tiền. Nếu hai dependency trả lời trong deadline, Checkout có thể xác nhận đơn và phát event <code>CheckoutConfirmed</code>. Event cho consumer khác biết một sự thật đã xảy ra; email hay analytics có thể phản ứng mà không cần Checkout biết trước tên các subscriber.

Nếu Payment chậm, Checkout phải giữ request và reservation cho tới khi có kết quả hoặc deadline hết. Nếu response timeout, Checkout không thể tự suy ra Payment chưa nhận tiền: Payment có thể đã authorize nhưng response bị trễ hoặc thất lạc. Gửi lại lệnh tạo giao dịch với identity mới có thể giữ tiền hai lần. Vì vậy, timeout là “chưa biết kết quả” chứ không đồng nghĩa “đã thất bại”. Contract cần cách nhận diện lần thử, hỏi trạng thái hoặc đối soát; chi tiết retry và idempotency được bàn ở bài riêng.

Mỗi lời gọi còn giữ tài nguyên ở caller. Nếu Checkout phục vụ các request đang chờ Payment, số request đồng thời có thể tăng và cạn connection hoặc worker. Deadline giới hạn thời gian chờ; giới hạn số request đang bay bảo vệ caller; circuit breaker có thể từ chối nhanh khi dependency liên tục lỗi. Tuy vậy, các cơ chế này không quyết định thay nghiệp vụ rằng order nên thất bại, được giữ ở trạng thái chờ hay dùng dữ liệu cũ.

Nếu thao tác thành công chỉ khi cả Checkout, Inventory và Payment đều hoạt động, và giả sử độ sẵn sàng của chúng độc lập, đều 99,5%, độ sẵn sàng của đường xử lý xấp xỉ 0,995³ = 98,5%. Đây là phép tính minh họa cho chuỗi bắt buộc, không phải dự đoán của một production system: lỗi có thể tương quan, có fallback hoặc không phải dependency nào cũng quan trọng như nhau. Ý chính là càng nhiều service phải trả lời ngay trong cùng request, càng nhiều nơi có thể làm request không hoàn tất.

## Async không xóa công việc; nó đổi nơi giữ trạng thái và chờ kết quả

Giờ đổi contract của cùng luồng. Checkout xác thực phần dữ liệu cục bộ, lưu đơn ở trạng thái <code>PENDING</code>, ghi nhận command cần gửi và trả về mã đơn cùng trạng thái đang xử lý. Sau đó, workflow gửi yêu cầu giữ hàng và chỉ yêu cầu authorize payment khi đã nhận kết quả phù hợp.

~~~mermaid
sequenceDiagram
    participant C as Client
    participant CO as Checkout
    participant I as Inventory
    participant P as Payment
    C->>CO: Tạo checkout O-42
    CO->>CO: Lưu O-42 = PENDING
    CO-->>C: Đã nhận yêu cầu, xem trạng thái O-42
    CO-)I: ReserveInventory(O-42, SKU-7, 1)
    I-)CO: InventoryReserved(O-42, R-42)
    CO-)P: AuthorizePayment(O-42, 80 USD)
    P-)CO: PaymentAuthorized(O-42, A-91)
    CO->>CO: Chuyển O-42 = CONFIRMED
    CO-)C: CheckoutConfirmed(O-42)
~~~

Client không còn nhận lời hứa “đơn đã hoàn tất” ngay trong lần POST. Nó nhận lời hứa hẹp hơn: “Checkout đã nhận yêu cầu và cho bạn một ID để tra cứu kết quả”. Client có thể mở trang trạng thái, poll một API, hoặc nhận callback/event nếu contract hỗ trợ. Backend phải lưu trạng thái đủ bền để tiếp tục sau khi process khởi động lại; không thể chỉ giữ ID trong RAM rồi hy vọng worker không dừng.

Ai chịu trách nhiệm cũng đổi. Trước kia, caller chờ response và quyết định nó có dùng được không. Bây giờ Checkout sở hữu vòng đời <code>PENDING</code> đến kết quả cuối; các consumer phải xử lý message có thể tới trễ hoặc lặp; hệ thống vận hành cần nhìn thấy queue backlog, message lỗi và thời gian xử lý. Nếu hàng đã được giữ mà Payment từ chối, một hành động khác phải giải phóng reservation hoặc hết hạn nó. Đó là một bước nghiệp vụ bù trừ, không tự xảy ra chỉ vì ta dùng message. Bài về saga sẽ phân tích state machine và compensation kỹ hơn.

Broker có thể giữ message khi consumer tạm vắng nếu được cấu hình độ bền phù hợp, nhưng không tự đảm bảo mọi message cuối cùng thành công. Worker có thể crash sau khi xử lý nhưng trước khi ack, khiến message được gửi lại. Handler cần idempotent hoặc theo dõi ID đã xử lý; retry cần có giới hạn; message độc làm worker crash liên tục phải được cách ly để người vận hành điều tra. Correlation ID nối request Checkout với các command và kết quả qua nhiều process. Transactional outbox xử lý ranh giới ghi database và phát message; bài chuyên biệt sẽ đi sâu vào cơ chế đó.

Một queue còn cần đường xử lý khi message cứ làm worker crash. Trong ví dụ hệ thống định giá của sách, request lỗi được đưa lại queue sau khi lock hết hạn, khiến worker khác lấy đúng request ấy rồi cũng chết. Nếu không giới hạn retry, hàng đợi biến thành vòng lặp làm sập worker thay vì tiến lên. Có thể đặt số lần thử tối đa, chuyển message lỗi sang dead-letter queue hoặc “message hospital”, cho operator xem nguyên nhân rồi chỉ replay sau khi đã sửa lỗi. Replay có chủ đích vẫn cần handler idempotent. Giữ <code>correlation_id</code> để lần theo cả workflow, không chỉ một lần giao message.

Broker không phải lựa chọn duy nhất để báo cho consumer biết dữ liệu đã đổi. Một service có thể công bố feed theo ATOM/HTTP; consumer poll feed và tự theo dõi lần đọc gần nhất. Cách này tái sử dụng HTTP và feed tooling, nhưng độ trễ phụ thuộc lịch poll, còn consumer phải quản lý vị trí đọc, lần gửi lặp và tiến độ của chính nó. Broker thường quản lý subscription và trạng thái giao nhận tốt hơn, nhưng thêm thành phần cần chạy, kiểm thử và vận hành. Nếu dùng broker, hãy giữ middleware chủ yếu ở vai trò vận chuyển; khi business rule chuyển vào một integration bus quá thông minh, luồng nghiệp vụ và trách nhiệm thay đổi lại trở nên khó thấy.

Ví dụ MusicCorp trong sách giúp thấy rõ hai cách này. Khi một khách hàng mới đăng ký, hệ thống cần tạo hồ sơ loyalty, gửi một gói chào mừng qua bưu điện và gửi email. Với orchestration, một service điều phối gửi từng yêu cầu, nhận kết quả rồi quyết định bước tiếp theo. Trạng thái quy trình nhìn thấy được ở một nơi, nhưng nếu service điều phối bắt đầu ôm quá nhiều quy tắc, nó có thể thành “god service”, còn các service phía sau chỉ còn là CRUD mỏng.

Với choreography, service đăng ký công bố <code>CustomerCreated</code>; Loyalty, Postal và Email tự đăng ký nhận sự kiện rồi làm phần việc của mình. Người phát không cần biết có bao nhiêu consumer, nên có thể thêm một consumer mới mà ít sửa luồng đăng ký hơn. Đổi lại, quy trình không còn nằm gọn trong một state machine: trạng thái “đã tạo loyalty nhưng chưa gửi email” được suy ra từ nhiều handler và event. Vì vậy, cần theo dõi luồng end-to-end theo các bước nghiệp vụ dự kiến, đồng thời phát hiện bước nào bị thiếu hoặc lỗi. Sách nghiêng về choreography vì khả năng mở rộng khi thay đổi, nhưng đó là đánh giá của tác giả; nếu cần điều phối nhánh và bù trừ rõ ràng, coordinator có thể dễ kiểm soát hơn. Checkout ở ví dụ phía trên vẫn cho thấy cùng trade-off; chi tiết state machine và compensation thuộc bài saga.

### Dùng bản sao cục bộ để bớt đọc đồng bộ

Đôi khi API bên ngoài vẫn cần trả lời ngay, nhưng service không muốn gọi đồng bộ nhiều service khác trong mỗi request. Một lựa chọn là giữ bản sao cục bộ của dữ liệu mà nó cần: service sở hữu dữ liệu phát event khi dữ liệu đổi, còn service đọc đăng ký nhận event và cập nhật projection của mình. Ví dụ, Order Service có thể giữ bản sao thông tin từ Consumer và Restaurant để kiểm tra đơn mà không cần gọi hai service đó ngay trong request.

Cách này chuyển một phần phụ thuộc khỏi request path, chứ không xóa phụ thuộc dữ liệu. Service đọc cần biết bản sao cập nhật đến đâu, chấp nhận độ trễ bao lâu và xử lý sự kiện đến lặp hoặc sai thứ tự thế nào. Nó cũng có thể phải sao chép nhiều dữ liệu hơn mức hợp lý; bản sao Customer của một số lượng consumer lớn có thể tốn kém. Replica cũng không giải quyết việc cập nhật dữ liệu do service khác sở hữu: nó giúp đọc dữ liệu tại chỗ, không trao quyền ghi vào nguồn dữ liệu kia. Hãy dùng cách này khi dữ liệu cần thiết có thể được sao chép có chọn lọc và độ mới phù hợp với quyết định nghiệp vụ; nếu cần giá trị mới nhất tuyệt đối, một bản sao trễ có thể cho câu trả lời sai.

### Trả response trước rồi hoàn tất xử lý

Nếu API bên ngoài vẫn phải trả lời trong request hiện tại, service có thể làm phần việc cục bộ trước, ghi ý định gửi message trong cùng transaction, rồi trả response mà chưa đợi các service khác. Sách minh họa bằng `CreateOrder`: Order Service kiểm tra những gì có thể từ dữ liệu tại chỗ, tạo đơn ở trạng thái `PENDING`, ghi các command validation vào outbox và trả lại order ID. Relay phát command sau đó; phần ghi database và ý định phát message được [outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) bảo vệ trong một transaction cục bộ.

Consumer và Restaurant nhận hai yêu cầu riêng: `ValidateConsumerInfo` và `ValidateOrderDetails`. Consumer kiểm tra khách có thể đặt đơn; Restaurant kiểm tra món và địa chỉ giao hàng. Hai kết quả có thể tới Order Service theo bất kỳ thứ tự nào. Service phải ghi nhận kết quả đầu tiên vào trạng thái của đơn, rồi chỉ chuyển sang `VALIDATED` khi đã nhận cả `ConsumerValidated` lẫn `OrderDetailsValidated`:

| Kết quả tới trước | Trạng thái trung gian | Khi kết quả còn lại tới |
| --- | --- | --- |
| `ConsumerValidated` | `CONSUMER_VALIDATED` | Chuyển đơn sang `VALIDATED` |
| `OrderDetailsValidated` | `ORDER_DETAILS_VALIDATED` | Chuyển đơn sang `VALIDATED` |

Vì Order Service đã commit đơn trước khi gửi command, nó vẫn có thể nhận đơn và phản hồi trong lúc Consumer Service tạm ngừng. Khi broker/relay và service phục hồi, các message còn chờ có thể được xử lý tiếp. Nhưng response ban đầu chỉ xác nhận đơn đã được tạo ở trạng thái `PENDING`; nó chưa xác nhận khách đã được chấp thuận, món hợp lệ hay thẻ đã được authorize. Client phải tra cứu trạng thái hoặc nhận notification/callback, còn service phải giữ tiến độ bền vững để tiếp tục sau restart.

Đổi lại, client và hệ thống phải hiểu một kết quả chưa cuối cùng. Luồng sau response còn cần theo dõi tiến độ, xử lý message đến trễ/lặp và xác định trạng thái khi validation thất bại. Sách liên hệ cách làm này với Saga; quy tắc bù trừ và điều phối thuộc [bài Saga](/vi/notes/system-design/sagas-compensation-and-business-invariants/), còn đoạn này chỉ theo dõi hai phản hồi validation và trạng thái `PENDING`.

## Message có envelope, còn channel quyết định cách phân phối

Một message có **header** và **body**. Header chứa metadata dạng cặp tên–giá trị; thường có ID để nhận diện message, và có thể có địa chỉ trả lời nếu bên gửi chờ một kết quả sau đó. Body mang dữ liệu, có thể ở dạng text hoặc binary. Hai phần này trả lời câu hỏi khác nhau: body nói dữ liệu hay ý định gì đang được gửi, còn header giúp định tuyến, ghép kết quả và mô tả cách xử lý.

Ba kiểu message thường gặp là **document**, **command** và **event**:

| Kiểu | Message biểu đạt gì? | Ví dụ |
| --- | --- | --- |
| Document | Dữ liệu để bên nhận tự diễn giải | Kết quả trả lời một command |
| Command | Yêu cầu thực hiện một operation cùng tham số | `ReserveInventory(orderID, items)` |
| Event | Sự kiện đáng chú ý đã xảy ra, thường là thay đổi của domain | `OrderPlaced` |

Command hướng về một service có trách nhiệm xử lý; event thông báo một sự thật để các consumer quan tâm tự đăng ký nhận. Đừng chọn channel chỉ theo tên message: cần biết một bản tin phải đến một consumer hay mọi subscriber, và ai sở hữu contract của nó.

Trong mô hình message, **channel** là đường trừu tượng để sender gửi và receiver nhận; nó không đồng nghĩa với một sản phẩm broker cụ thể. Luồng qua biên giới ứng dụng có thể là: business logic → sending port → message-sender adapter → channel → message-handler adapter → receiving port → business logic. Port giữ interface ở phía ứng dụng, adapter nối interface đó với transport. Nhờ vậy, quy tắc nghiệp vụ không cần gọi trực tiếp thư viện broker.

Hai loại channel có semantics khác nhau. **Point-to-point** chuyển mỗi message cho đúng một consumer trong nhóm đang đọc channel; nhiều consumer có thể cùng cạnh tranh để xử lý các message khác nhau. **Publish/subscribe** gửi mỗi message tới tất cả subscriber đã đăng ký. Vì vậy, queue của các worker cùng xử lý một command thường hợp với point-to-point, còn event cần đến nhiều service độc lập thường hợp với publish/subscribe. Nhiều subscriber nhận cùng một event không có nghĩa mỗi subscriber chỉ nhận đúng một lần; delivery và xử lý trùng vẫn cần contract riêng.

Khi client cần kết quả nhưng không muốn buộc workflow chờ ngay, asynchronous request/response dùng hai message. Request có message ID và địa chỉ channel trả lời; service gửi reply tới channel ấy và đặt correlation ID bằng message ID của request. Client dùng correlation ID để ghép reply với việc đang chờ. Messaging cho phép code cố tình block đến khi reply đến, nhưng khi đó thời gian chờ vẫn là một phần của flow đồng bộ; khả năng hàng đợi nhận message không tự đổi kỳ vọng của caller.

## API bất đồng bộ cần đặc tả channel và từng kiểu message

API bất đồng bộ cũng là contract mà service khác phải hiểu trước khi gửi message. Hãy ghi tên channel, kiểu message đi qua channel, format của từng kiểu, và service nào nhận hoặc phát chúng. Payload có thể dùng JSON, XML hay Protobuf; chọn format không thay cho việc định nghĩa ý nghĩa của command, event và reply.

Một service có thể công bố operation theo hai cách. **Request/async response** cần command channel, các command mà service chấp nhận và những reply có thể được phát ra. **One-way notification** thường dùng point-to-point command channel và cần mô tả command nhưng không hứa reply. Event được mô tả riêng bằng event channel cùng các loại và format event mà service phát. Cùng một channel có thể nhận command cần reply lẫn notification một chiều, miễn là contract cho biết bên gửi nhận ra loại nào cần chờ kết quả.

Khi viết spec, tách ít nhất ba phần: command service nhận, reply service có thể gửi, và event service công bố. Với request/async response, ghi rõ reply channel và correlation ID để consumer ghép kết quả với request; với one-way notification, đừng để client tưởng rằng im lặng có nghĩa là nghiệp vụ đã hoàn tất. Các field chi tiết như schema version, lỗi có thể retry, quyền truy cập và thời hạn giữ kết quả là quyết định của contract cần được bổ sung theo use case.

Richardson lưu ý rằng ở thời điểm viết sách chưa có một chuẩn được chấp nhận rộng rãi để mô tả channel và message type như OpenAPI mô tả REST, nên ông đề xuất tài liệu hóa bằng một bản mô tả riêng. Đây là nhận xét theo bối cảnh xuất bản của cuốn sách, không phải kết luận rằng ngày nay thiếu công cụ cho event API. Nguyên tắc còn giá trị là: consumer phải tìm được contract có version, message type và semantics rõ ràng trước khi tích hợp.

## Broker tạo điểm trung gian và khoảng đệm

Channel là mô hình giao tiếp; broker là một cách triển khai channel. Trong kiến trúc có broker, sender ghi message vào hạ tầng trung gian và broker chuyển tiếp cho receiver. Sender chỉ cần biết channel, không cần biết địa chỉ của từng instance. Broker có thể giữ message khi consumer tạm thời chưa xử lý được, nhờ đó hai phía không phải cùng online trong toàn bộ thời gian trao đổi.

Không có broker thì sender gửi trực tiếp đến receiver. Cách này giảm một chặng mạng, có thể giảm độ trễ và tránh phải cài đặt một broker; đổi lại các service phải tìm được địa chỉ của nhau, sender và receiver phải sẵn sàng cùng lúc, còn lưu bền và giao lại an toàn trở thành việc khó hơn. Đây là trade-off về failure mode và vận hành, không chỉ là so tốc độ.

| Kiến trúc | Khi có lợi | Chi phí phải giữ trong thiết kế |
| --- | --- | --- |
| Brokerless | Luồng trực tiếp cần ít thành phần, độ trễ thấp và có thể chấp nhận hai đầu phải online | Service discovery, không có broker giữ message hộ, và khó tự xây guaranteed delivery |
| Broker-based | Muốn tách vị trí sender/receiver, đệm tải hoặc để consumer xử lý sau | Broker cần scale và HA; nó có thể thành nút nghẽn, điểm lỗi và một hệ thống mới cần vận hành |

Các sản phẩm hiện thực hóa hai semantics channel theo những primitive khác nhau. Bảng trong ấn bản sách đối chiếu như sau:

| Broker trong bảng của sách | Point-to-point | Publish/subscribe |
| --- | --- | --- |
| JMS | Queue | Topic |
| Apache Kafka | Topic | Topic |
| AMQP, ví dụ RabbitMQ | Exchange + queue | Fanout exchange + một queue cho mỗi consumer |
| AWS Kinesis | Stream | Stream |
| AWS SQS | Queue | Không có trong bảng của ấn bản này |

Đây là ví dụ về cách ánh xạ khái niệm ở thời điểm cuốn sách xuất bản; đừng dùng nó như bảng so sánh tính năng hiện hành của các sản phẩm. Broker-based messaging còn hỗ trợ nhiều kiểu tương tác qua cùng mô hình channel, giảm phụ thuộc vào địa chỉ instance và làm ranh giới process rõ hơn so với RPC cố làm lời gọi mạng trông như lời gọi local.

Chọn broker theo yêu cầu cụ thể: ngôn ngữ client và chuẩn giao tiếp; thứ tự cần giữ; delivery guarantee; message có phải sống sót qua broker restart không; consumer offline có nhận được message cũ không; khả năng scale, latency và competing consumers. Các yêu cầu này có thể khác nhau giữa các luồng trong cùng hệ thống. Broker tối ưu độ trễ có thể chỉ giữ dữ liệu trong RAM, không giữ thứ tự hoặc không hứa giao lại; ghi bền và chịu lỗi thường đổi lấy thêm latency và chi phí vận hành. Vì thế, không có một lựa chọn tốt nhất tách khỏi workload.

Broker hay channel cũng không làm nghiệp vụ thành công đúng một lần. Cần nói rõ thứ tự theo partition/key ở [bài về ordering và partition key](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/), checkpoint và delivery ở [bài về xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/), xử lý redelivery ở [bài về inbox và idempotency](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/), và ranh giới database–publish ở [bài về transactional outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/).

## Chọn kiểu contract theo người cần dùng và điều phải biết

REST, RPC và GraphQL là lựa chọn để mô tả bề mặt request/response; chúng không thay thế câu hỏi “có chờ kết quả không?”.

| Kiểu interface | Dữ liệu/ý định mà client nêu | Hợp khi | Chi phí hoặc ranh giới |
| --- | --- | --- | --- |
| REST qua HTTP | Resource cùng semantics của method và status | Tài nguyên có thao tác quen thuộc, cần tận dụng hạ tầng HTTP | Một màn hình có thể cần nhiều round trip; hành động nghiệp vụ không phải CRUD phải được diễn tả rõ |
| RPC, gồm gRPC | Operation cùng request/response có kiểu rõ | API là tập hành động nghiệp vụ hoặc cần code generation và streaming | Unary RPC vẫn là lời gọi qua network; deadline, transport failure và tương thích message vẫn cần xử lý |
| GraphQL | Client chọn hình dạng dữ liệu muốn nhận | Consumer cần truy vấn linh hoạt nhiều resource | Server phải giới hạn và tối ưu query; nhỏ payload không đồng nghĩa nhỏ công việc phía server |

Richardson dùng **maturity model** để nhìn xem một API HTTP tận dụng giao thức đến đâu: mức 0 gửi lời gọi qua một URI; mức 1 tách các resource thành URI riêng; mức 2 dùng method và status HTTP theo ý nghĩa của chúng; mức 3 đưa link hoặc control vào representation để client khám phá thao tác tiếp theo. Đây là thang mô tả cách API được thiết kế, không phải điểm chất lượng tự động hay yêu cầu mọi hệ thống phải nâng cấp tuần tự. Ở mức 2, `GET /orders/42` và `POST /orders` đã dùng HTTP có ý nghĩa hơn một endpoint chỉ nhận các lệnh. Mức 3 còn để server công bố bước tiếp theo, nhưng chỉ hữu ích khi client thật sự theo các quan hệ đó.

Resource API cũng có chi phí khi một màn hình cần ghép nhiều dữ liệu: client có thể phải gọi Order rồi gọi tiếp Consumer, hoặc yêu cầu mở rộng representation. Thêm tùy chọn `expand` làm giảm round trip trong một trường hợp nhưng có thể tạo response lớn và khó giữ ổn định; GraphQL hay Falcor là những cách tiếp cận khác cho nhu cầu truy vấn nhiều resource. Cập nhật cũng không phải lúc nào ánh xạ gọn vào CRUD: hành động như hủy hoặc sửa đơn có thể được mô tả bằng subresource hay operation riêng, nhưng khi đó API cần giải thích rõ semantics thay vì giả vờ mọi hành động là `PUT` thông thường. Sách còn dùng Swagger để mô tả interface REST và sinh mã khung; code được sinh giúp khởi đầu nhanh, nhưng không ngăn hai service triển khai contract không tương thích.

gRPC kết hợp interface RPC có kiểu với HTTP/2 và Protocol Buffers: IDL khai báo service, method, request và response, rồi compiler sinh client stub cùng server skeleton cho nhiều ngôn ngữ. Message Protobuf được mã hóa nhị phân bằng tag có số field và kiểu dữ liệu; reader có thể bỏ qua field mà nó chưa biết, nhờ vậy một số thay đổi tương thích có thể được triển khai lệch nhịp nếu tuân thủ quy tắc schema. Đây không phải bảo đảm mọi thay đổi đều an toàn. gRPC có thể giảm kích thước payload lớn, hỗ trợ unary và streaming hai chiều, nhưng client chạy trong browser thường cần thêm lớp tương thích, còn một số proxy hoặc firewall cũ có thể không xử lý HTTP/2 như mong muốn. Quan trọng hơn, unary gRPC vẫn là request/response đồng bộ: caller và service vẫn có thể không sẵn sàng cùng lúc, và lỗi mạng vẫn có thể làm kết quả trở nên không chắc chắn.

HTTP cung cấp semantics đã thống nhất, nhưng không phải cứ dùng HTTP là API đã là REST. Trong REST đầy đủ, representation có thể cung cấp link hoặc affordance (liên kết hay thao tác mà client có thể theo) để client biết bước tiếp theo; một tập endpoint JSON không tự có đặc tính đó. Với API nội bộ, nhóm có thể chọn mức độ REST thực dụng, nhưng nên nói rõ client dựa vào URL, schema hay link nào thay vì dùng nhãn REST thay cho contract. Theo HTTP, GET là safe và idempotent; PUT là idempotent nhưng không safe; POST không được mặc định là idempotent. “Idempotent” nói về tác dụng dự kiến khi gửi lại cùng thao tác, không có nghĩa mọi response phải giống hệt nhau. Nếu POST tạo giao dịch cần retry an toàn, contract thường cần idempotency key hoặc cơ chế tra cứu kết quả. RPC diễn đạt operation trực tiếp, nhưng không nên che remote call thành lời gọi local không có timeout. GraphQL cho client chọn fields, nhưng không làm chi phí resolver hay authorization biến mất. gRPC hỗ trợ unary và streaming RPC; streaming hai chiều là luồng giao tiếp lâu dài, không tự cung cấp hàng đợi bền hoặc một business workflow cuối cùng. Reactive Extensions là cách biểu diễn và ghép các kết quả bất đồng bộ thành sequence ở phía bên gọi; nó không đổi semantics của lời gọi mạng: timeout, partial failure và hủy vẫn cần được thiết kế.

Reactive Extensions (Rx) hữu ích khi caller muốn ghép kết quả của nhiều lời gọi thành một luồng có thể quan sát, rồi áp dụng các phép biến đổi khi kết quả tới. Một thư viện Rx có thể trình bày cả lời gọi blocking lẫn non-blocking theo cách thống nhất hơn, giúp viết composition hoặc gọi nhiều downstream service đồng thời. Nó thay đổi cách chương trình phối hợp kết quả; nó không biến network call thành local call và không tự giải quyết timeout, lỗi một phần hay hủy công việc.

RPC có thể sinh client stub từ interface để lời gọi có kiểu dữ liệu rõ và dễ dùng. Đổi lại, stub ấy trở thành một phần của contract triển khai. Ví dụ Java RMI trong sách: thêm method có thể buộc sinh lại stub; consumer cần method mới phải nâng cấp, còn consumer cũ đôi khi cũng phải nâng cấp dù không dùng method đó. Khi object nhị phân bị truyền qua wire, một field tưởng như chỉ là chi tiết nội bộ có thể đã thành thứ client phụ thuộc. Xóa field hoặc đổi cấu trúc có thể làm deserializer cũ hỏng, khiến các bên phải phát hành sát nhau. Một số protocol mới hỗ trợ tiến hóa schema an toàn hơn nếu tuân theo quy tắc tương thích, nhưng không làm mọi thay đổi trở nên an toàn. Đừng coi interface local hay domain object là wire contract ổn định.

Hypermedia cho client khám phá thao tác tiếp theo qua link trong representation. Ví dụ album *Give Blood* của MusicCorp có link quan hệ <code>artist</code> để mở thông tin ban nhạc và control <code>instantPurchase</code> để mua. Client theo quan hệ đó thay vì tự ghép URI mua hàng. Server có thể đổi đường dẫn hoặc chuyển thao tác sang service khác mà client không cần cập nhật, miễn là ý nghĩa của quan hệ còn nguyên và client thật sự đọc các link. Cách này giảm phụ thuộc vào vị trí endpoint nhưng có thể thêm bước điều hướng và round trip; hãy bắt đầu từ contract link rồi đo xem tối ưu nào thực sự cần.

Định dạng ảnh hưởng cách client hiểu các control. XML có quy ước và công cụ lâu đời để biểu diễn liên kết và chọn phần dữ liệu; JSON thường dễ đọc, gọn và dễ dùng, nhưng bản thân JSON không định nghĩa một chuẩn link chung. API JSON có thể dùng quy ước như HAL hoặc contract riêng để mô tả quan hệ. Vì vậy, JSON không tự biến API thành REST và XML cũng không tự bảo đảm thiết kế tốt. Cuốn sách phản ánh bối cảnh công nghệ lúc xuất bản khi so sánh độ phổ biến của JSON với hệ công cụ XML; hãy chọn theo khả năng client, tooling và nhu cầu tương thích hiện tại.

Với cập nhật liên tục, WebHook gửi callback tới endpoint mà consumer đăng ký; WebSocket giữ kết nối hai chiều; HTTP streaming hoặc Server-Sent Events đẩy dữ liệu một chiều qua kết nối dài. Chúng khác nhau ở chiều truyền, connection lifetime, retry, firewall và khả năng khôi phục sau mất kết nối. Một callback HTTP không tự thành durable message broker; một WebSocket bị ngắt cũng cần cách nối lại và biết event nào đã bỏ lỡ.

Để API không làm lộ implementation, đừng serialize thẳng database row hoặc nội bộ domain rồi coi chúng là public schema. Một framework có thể giúp dựng API rất nhanh bằng cách đưa persistence entity ra ngoài, nhưng khi đó cấu trúc lưu trữ trở thành contract ngầm: đổi bảng hoặc cách biểu diễn có thể buộc consumer đổi theo. Dùng representation dành cho consumer để giữ ý nghĩa ổn định dù storage đổi. Trong lúc tìm hiểu domain, có thể thử một persistence tạm thời để tránh quyết định schema quá sớm; cách lưu tạm chỉ phù hợp cho giai đoạn ngắn, không thay thế yêu cầu bền vững của production. Tương tự, shared client library có thể giúp gọi API dễ hơn, nhưng nếu nó buộc client dùng chung model, release hoặc ngôn ngữ thì coupling chỉ chuyển sang package.

REST qua HTTP thường hưởng lợi từ client library, proxy, cache, load balancer và công cụ quan sát sẵn có. Tuy nhiên, nó không tự sinh client stub như nhiều RPC toolchain, và framework có thể hỗ trợ các HTTP method không đồng đều. Nếu đội tự dựng một shared library để che hết khác biệt, hãy kiểm tra xem mình có đang tái tạo một RPC contract cùng lịch phát hành ràng buộc hay không. Hãy chọn theo consumer, hệ sinh thái vận hành và contract cần giữ; sự tiện lợi lúc bắt đầu không chứng minh giao thức ấy hợp với mọi API.

REST qua HTTP có thể chở JSON gọn hoặc payload nhị phân, nhưng encode/decode và overhead của giao thức vẫn góp vào latency. Với giao tiếp service-to-service có mục tiêu độ trễ rất thấp hoặc message nhỏ, transport khác có thể phù hợp hơn; một số framework RPC hỗ trợ giao thức như UDP. Đây là trade-off chứ không phải luật rằng REST luôn chậm hay RPC luôn nhanh: hãy đo end-to-end, đồng thời vẫn thiết kế contract và xử lý lỗi mạng.

## Chia sẻ code và client library qua ranh giới service

DRY hữu ích khi nhắc ta không nên lặp lại cùng một business rule ở nhiều đường xử lý trong một service. Nhưng hai service có model gần giống nhau không có nghĩa chúng phải dùng chung một domain library: hai context có thể đặt nghĩa khác nhau lên cùng tên field. Nếu library chứa model hoặc hành vi mà mọi consumer phải nâng cùng lúc, một thay đổi nhỏ buộc nhiều service phát hành lại. Sách kể trường hợp các service cùng dùng common-domain library; đổi một entity đòi cập nhật mọi service, và queue còn phải được xả để tránh message cũ làm hỏng consumer mới. Đây là deployment coupling được đóng gói thành dependency.

Tách việc khởi tạo service khỏi code runtime dùng chung. Một đội có thể sao chép template hoặc quy trình tạo service mới để chuẩn hóa logging và cấu hình; mỗi service sau đó sở hữu mã của mình. Ngược lại, một shared library có thể có ích nếu nó chỉ gom transport concern và không ép consumer dùng chung business model hay nhịp phát hành.

Client library cũng có hai mặt. SDK kiểu AWS có thể gọi API qua lớp client riêng, nhưng để consumer chọn lúc nâng cấp giúp server tiếp tục phát hành độc lập. Thư viện phía client kiểu Netflix có thể gom discovery, xử lý failure và logging để các lời gọi hoạt động ở quy mô lớn; đó là năng lực vận hành thật, không chỉ là tránh lặp code. Nhưng nếu library chứa cả giả định nghiệp vụ, buộc một ngôn ngữ hoặc phải được mọi client cập nhật cùng lúc, ranh giới service bị yếu đi. Hãy quyết định rõ ai sở hữu library, consumer có bắt buộc dùng không, phần nào là transport plumbing, và consumer có quyền chọn thời điểm nâng cấp hay không.

## Event snapshot và reference trả lời hai câu hỏi khác nhau

Một message có thể mang snapshot — dữ liệu như tên và email tại thời điểm phát — hoặc chỉ một reference như <code>customer_id</code> để consumer tra trạng thái mới nhất. Snapshot giúp consumer biết điều gì đúng lúc event xảy ra; reference tránh gửi cả object và phù hợp khi cần trạng thái hiện thời. Nhưng reference khiến consumer phụ thuộc vào service đang giữ dữ liệu và có thể thất bại nếu service đó không sẵn sàng.

Snapshot cũng có tuổi. Một email được xếp hàng một giờ trước có thể gửi tên hoặc địa chỉ cũ nếu customer vừa đổi thông tin. Ngược lại, nếu event cần ghi nhận “ai được tính là chủ đơn lúc xác nhận”, tra dữ liệu hiện tại sau đó có thể làm sai lịch sử. Contract nên nói dữ liệu là ảnh chụp tại thời điểm nào, có thể cũ bao lâu và consumer nên dùng reference trong trường hợp nào. HTTP cache hoặc projection có thể giảm tải, nhưng thêm quy tắc freshness.

Hãy xét email gửi sau khi đơn được chuyển đi. Event có thể mang snapshot gồm email và tên tại lúc gửi hàng; khi đó worker không cần gọi service Customer, nhưng thông tin có thể cũ nếu người nhận vừa đổi địa chỉ. Hoặc event chỉ mang URI/ID của Customer và Order để email service tra dữ liệu lúc thực sự gửi; dữ liệu mới hơn nhưng thêm network call, tải và dependency lên service nguồn. Có thể gửi cả sự kiện đã xảy ra cùng reference tới resource hiện tại nếu consumer cần cả hai loại sự thật. Chọn theo yêu cầu freshness và ý nghĩa lịch sử; không bắt consumer luôn lấy cả object nếu nó chỉ cần vài field.

## Versioning là kế hoạch cho thời gian hai bên chưa nâng cấp cùng lúc

Hai service thường không phát hành cùng nhịp. Một consumer được viết để bỏ qua field chưa biết thường được gọi là *tolerant reader*; cách này chỉ an toàn khi field mới không làm thay đổi quyết định nghiệp vụ mà consumer phải đưa ra. Server chỉ nên xử lý trường request vắng mặt theo default nếu default có nghĩa nghiệp vụ an toàn. “Optional” về schema không tự có nghĩa an toàn về business. Thêm một giá trị enum cũng có thể làm client cũ lỗi nếu nó giả định chỉ có một tập giá trị cố định.

Newman nối cách tiếp cận này với **Robustness Principle**, còn thường được gọi là **Postel’s Law**: thận trọng với thứ mình gửi, nhưng rộng lượng khi nhận. Trong ví dụ XML, consumer có thể bị hỏng nếu code giả định <code>firstname</code> luôn nằm ngay dưới <code>customer</code>. Producer vẫn giữ nguyên tên nhưng chuyển nó vào <code>naming</code>. Thay vì đọc đúng một đường dẫn cố định, consumer có thể dùng XPath tìm các trường cần thiết ở vị trí mới; cách đọc đó chịu được thay đổi cấu trúc miễn là tên và ý nghĩa dữ liệu còn giữ nguyên. Đây không phải giấy phép đoán ý nghĩa của dữ liệu thiếu hoặc chấp nhận mọi giá trị: contract test vẫn cần báo khi thay đổi làm sai một quyết định mà consumer phải đưa ra.

Khi thay đổi phá vỡ cách hiểu, đừng buộc mọi consumer upgrade trong một lần. Có thể mở rộng bằng cách hỗ trợ contract cũ và mới cùng lúc, chuyển consumer, rồi bỏ contract cũ sau khi đo được không còn ai dùng. Consumer-driven contract hoặc kiểm tra contract trong pipeline giúp phát hiện ai đang dựa vào field/behavior nào; version number tự nó không chứng minh tương thích.

Semantic versioning có thể giúp nhóm truyền đạt loại thay đổi dự kiến, nhưng chỉ hữu ích khi producer và consumer thống nhất cách hiểu và tuân thủ nó. Tạo endpoint phiên bản mới hoặc chạy nhiều service version song song là cách hỗ trợ migration khi cần; đổi lại, nhóm phải duy trì nhiều contract, route traffic đúng phiên bản và biết khi nào có thể ngừng bản cũ. Vì vậy, hãy trì hoãn việc nhân bản phiên bản nếu thay đổi tương thích có thể giải quyết nhu cầu, nhưng đừng giữ một contract cũ mãi chỉ vì chưa đo mức sử dụng.

Trong cách đánh số semantic versioning, ba phần có ý nghĩa khác nhau:

| Phần version | Thông điệp producer muốn gửi | Điều consumer vẫn phải kiểm tra |
| --- | --- | --- |
| `MAJOR` | Có thay đổi không tương thích với contract cũ | Consumer nào cần nâng cấp và thời điểm ngừng contract cũ |
| `MINOR` | Có thêm khả năng mà client cũ vẫn có thể bỏ qua | Tính năng mới có thật sự tùy chọn với client cũ không |
| `PATCH` | Có sửa lỗi mà không đổi contract đã công bố | Việc sửa có làm thay đổi hành vi mà consumer đang dựa vào không |

Ví dụ, ứng dụng được xây với contract `1.2.0` có thể tiếp tục gọi service `1.3.0` nếu bản mới chỉ thêm một khả năng và không đổi ý nghĩa các trường cũ. Nhưng ứng dụng cần khả năng chỉ xuất hiện từ `1.3.0` không thể giả định service `1.2.0` đã có nó. Nếu producer đổi hoặc xóa hành vi mà client cũ dựa vào, cần một thay đổi major hoặc một kế hoạch tương thích khác. Đây là lời hứa về loại thay đổi trong hợp đồng; số version không tự kiểm tra được implementation hay mọi giả định của consumer.

Với một breaking change thật sự, provider có thể tạm phục vụ endpoint cũ và mới cùng lúc. Chẳng hạn, mobile app cũ tiếp tục gọi `/v1/orders`, trong khi app mới chuyển sang `/v2/orders`; nhóm quan sát mức dùng bản cũ rồi chỉ bỏ `/v1` khi không còn consumer cần nó. Version nằm trong URI dễ thấy khi đọc log. Một cách khác là content negotiation qua media type, chẳng hạn `Accept: application/vnd.example.order+json; version=1`; path gọn hơn nhưng người vận hành và công cụ phải đọc header để biết contract nào đang được gọi. Adapter ở service hoặc API gateway có thể tiếp nhận nhiều dạng contract rồi chuyển chúng về model nội bộ; lớp chuyển đổi phải được kiểm tra cho từng phiên bản và vẫn cần kế hoạch bỏ phiên bản cũ. Chọn một cách nhất quán, ghi rõ cách route và đưa cả hai contract vào kiểm tra.

Sách minh họa migration theo từng nấc bằng một kinh nghiệm thực tế: có lúc nhóm phải giữ ba endpoint version cùng chạy và Newman không khuyến nghị duy trì nhiều bản như vậy vì code cùng kiểm thử đều tăng. Họ chuyển request v1 sang dạng v2, rồi v2 sang endpoint v3 để biết rõ phần chuyển đổi cũ nào có thể xóa khi consumer đã nâng cấp. Đây là cách áp dụng *expand and contract*: mở rộng để cả cách cũ và mới cùng dùng được, chuyển consumer, rồi thu hẹp contract bằng cách bỏ phần cũ. Với RPC, có thể tách operation theo namespace như <code>v1.createCustomer</code> và <code>v2.createCustomer</code>; nhưng khi cả message type lẫn lời gọi đều có nhiều phiên bản, số dạng dữ liệu phải duy trì qua mạng tăng nhanh. Newman không kết luận URI hay header luôn tốt hơn: URI dễ nhìn thấy, nhưng client tự ghép URL có thể bị gắn cứng vào đường dẫn.

Endpoint v1 và v2 có thể được một service deployment phục vụ, có lớp chuyển đổi sang model nội bộ chung. Chạy hai bản executable/service độc lập song song là lựa chọn khác: nó có thể cần thiết nếu thiết bị cũ không nâng cấp được, nhưng kéo theo việc định tuyến, kiểm tra và sửa lỗi trên nhiều bản. Vì vậy, đừng xem version endpoint và version service là cùng một thứ; bài [service boundary và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) đi sâu vào chi phí vận hành nhiều service version.

Versioning đúng nghĩa phải giữ cả cú pháp lẫn semantics. Đổi tên field nhưng giữ nguyên JSON structure không giúp client hiểu một đơn vị tiền mới. Ngược lại, thêm field mới nhưng đổi ý nghĩa field cũ cũng là breaking change. Với Protobuf, số field là một phần của binary contract; khi xóa field, hãy reserve cả số cũ và tên cũ để schema sau không tái sử dụng chúng. Tên được reserve cũng bảo vệ khả năng parse các biểu diễn JSON và TextFormat. Chi tiết tương thích của gRPC/Protobuf nằm ở bài gRPC.

## Cùng một luồng, trách nhiệm khác nhau

| Khi nào? | Request/response đồng bộ | Message bất đồng bộ |
| --- | --- | --- |
| Dependency chậm | Request giữ tài nguyên đến deadline; caller cần phản hồi lỗi hoặc trạng thái chưa rõ | Queue có thể đệm nếu broker/retention đáp ứng; trạng thái business chờ consumer xử lý |
| Dependency ngừng | Yêu cầu có thể thất bại ngay; fallback chỉ dùng khi không làm sai nghiệp vụ | Message có thể chờ, nhưng backlog tăng và kết quả đến trễ; consumer vẫn cần retry, idempotency và xử lý lỗi |
| Client cần kết quả cuối ngay | Phù hợp nếu toàn bộ dependency bắt buộc phản hồi trong ngân sách thời gian | Không phù hợp nếu contract chỉ trả “đã nhận”; cần đổi trải nghiệm hoặc giữ đoạn xác nhận đồng bộ |
| Trách nhiệm nổi bật | Caller quản lý deadline, retry-safety và cách trình bày lỗi | Service/workflow quản lý state, consumer quản lý xử lý lặp, client theo dõi trạng thái, operator theo dõi queue |

Không có lựa chọn nào luôn tốt hơn. Đồng bộ dễ theo dõi kết quả tức thời và hợp với thao tác cần quyết định ngay, nhưng coupling theo availability/latency tăng theo call graph. Bất đồng bộ hữu ích khi có thể chấp nhận kết quả trễ hoặc muốn hấp thụ tải, nhưng cần contract trạng thái, quan sát, retry, idempotency và cách báo kết quả tới người dùng.

**Câu hỏi:** Nếu Payment chậm và ta đổi Checkout từ gọi đồng bộ sang phát command, trách nhiệm nào chuyển khỏi client và trách nhiệm nào mới xuất hiện?

**Lời giải:** Client không còn giữ request mở để chờ Payment và cũng không thể coi response đầu là xác nhận thanh toán; nó cần chấp nhận <code>PENDING</code> rồi poll hoặc nhận thông báo kết quả. Checkout phải sở hữu trạng thái và chuyển nó tới <code>CONFIRMED</code> hoặc <code>FAILED</code>, còn Payment consumer phải xử lý command an toàn khi message được gửi lại. Operator phải theo dõi backlog và message lỗi. Nếu nghiệp vụ không chấp nhận đơn pending hoặc kết quả trả sau, chỉ đổi sang async sẽ vi phạm contract sản phẩm; cần giữ phần xác nhận bắt buộc đồng bộ hoặc thiết kế lại trải nghiệm.

## Tự kiểm tra

Giả sử Inventory phản hồi giữ hàng thành công nhưng response bị mất. Checkout hết deadline trước khi biết kết quả. Có thể kết luận reservation chưa tồn tại không?

**Lời giải:** Không. Timeout chỉ cho biết Checkout không nhận được response đúng hạn; Inventory có thể đã ghi reservation. Gửi lại command với identity mới có thể giữ hàng lần thứ hai. Contract cần idempotency key ổn định cho cùng thao tác, cách tra reservation theo request ID hoặc một quy trình đối soát. Nếu dùng async, kết quả có thể tới qua message thay cho response; vẫn cần correlation và cách xử lý message trùng.

## Đọc tiếp

- [Giao tiếp qua API](/vi/notes/network/api-communication/) — semantics HTTP và cách thiết kế interface phía client.
- [Ranh giới service và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) — quyền sở hữu và compatibility khi thay đổi schema.
- [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) — xác định ai sở hữu invariant và trạng thái nghiệp vụ.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, Ch.4, PDF pp.59–98: tiêu chí chọn integration, shared database, sync/async, request/response và event-based collaboration, orchestration/choreography, RPC/REST, message broker, async failure, state machine, client library, snapshot/reference, tolerant reader, versioning, UI composition, COTS và strangler. UI aggregation thuộc phạm vi bài API gateway/BFF; shared database được mở rộng ở bài data ownership; transactional messaging và retry mechanics được xử lý sâu ở các bài riêng.
- Arnaud Lauret, *Designing Web APIs*, Ch.2, PDF pp.23–40: REST, RPC, GraphQL, WebHooks, WebSockets và HTTP Streaming cùng trade-off về client, connection, retries, firewall, noise và độ phức tạp phía server.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Ch.3, PDF pp.95–139: interaction styles, API-first, format/version evolution, REST/gRPC, partial failure, discovery, message/channel model, broker, ordering/duplicate, transactional messaging và giảm synchronous dependency. Phần 3.4.2 (pp.135–138) bổ sung giới hạn của replica dữ liệu và luồng `CreateOrder` trả order ID khi đơn còn `PENDING`, rồi nhận hai kết quả validation theo thứ tự bất kỳ. Circuit breaker, service discovery, transactional outbox, deduplication và saga có bài riêng.
- Tiêu chuẩn/tài liệu đối chiếu: [RFC 9110, HTTP Semantics](https://datatracker.ietf.org/doc/html/rfc9110), [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [gRPC core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/), [Protocol Buffers: deleting fields safely](https://protobuf.dev/programming-guides/proto3/#deleting). Các tài liệu này được dùng để giới hạn claim về HTTP method, API description, deadline/streaming và tiến hóa message schema; phần triển khai gRPC/Go nằm ở các note chuyên biệt.

Ví dụ Checkout là một mô hình giảng dạy, chưa chạy trên broker, payment gateway hay database thật. Event publication trong ví dụ cần được nối với thay đổi database bằng cơ chế đáng tin cậy; bài này không tuyên bố chỉ gọi <code>publish</code> sau commit là an toàn.
- R0119, PDF pp.119–126, làm rõ đặc tả async API, đánh đổi broker/brokerless và các chiều chọn broker. Thứ tự và xử lý trùng được chuyển sang các bài chuyên biệt đã liên kết ở trên; PDF p127 chỉ mở đầu transactional messaging nên phần outbox được dành cho work order kế tiếp.
