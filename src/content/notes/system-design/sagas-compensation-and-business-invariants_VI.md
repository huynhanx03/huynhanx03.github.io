---
title: "Saga: bù trừ và bất biến nghiệp vụ"
category: "System Design"
tags: ["system-design", "saga", "compensation", "transactions", "business-invariants", "microservices"]
description: "Theo dõi một đơn hàng từ lúc giữ tồn kho đến khi thanh toán thành công, bị từ chối hoặc cần bù trừ để hiểu local transaction, Saga, orchestration và giới hạn của nhất quán giữa service."
updated: 2026-11-28
translationKey: "system-design/sagas-compensation-and-business-invariants"
draft: false
---

Một cửa hàng nhận đơn hàng gồm hai sản phẩm. `Inventory Service` đã giữ hàng, nhưng `Payment Service` từ chối thanh toán. Hai thay đổi này nằm trong hai database khác nhau; không có một câu `ROLLBACK` nào có thể tự quay ngược cả hai service. Nếu chỉ đánh dấu đơn thất bại, hai sản phẩm vẫn có thể bị giữ mãi.

Đây là lúc ta cần một **Saga**: một quy trình gồm nhiều giao dịch cục bộ, có đường đi tiếp khi thành công và có hành động bù trừ khi một bước nghiệp vụ thất bại. Để thiết kế nó an toàn, ta phải biết mỗi service cam kết điều gì, trạng thái nào còn đang xử lý, và làm gì khi chính hành động bù trừ cũng không chạy được.

Bài này giả định bạn đã biết [giao dịch ACID](/vi/notes/database/acid/) và [service sở hữu dữ liệu cùng hợp đồng riêng](/vi/notes/system-design/service-communication-and-contract-boundaries/). Phần 2PC/XA chỉ dùng để so sánh ranh giới; chi tiết giao thức nằm trong [giao dịch phân tán và partitioning](/vi/notes/database/distributed-transactions-and-partitioning/).

## Một yêu cầu nghiệp vụ có thể chạm nhiều database

Trong một ứng dụng chỉ ghi vào một database, ta có thể gom nhiều lần ghi vào một giao dịch cục bộ. Nếu một bước lỗi trước khi commit, database hủy toàn bộ phần ghi chưa commit. Giao dịch đó thường bảo vệ một nhóm dữ liệu do cùng database quản lý.

Một quy trình đặt hàng trong kiến trúc nhiều service có thể cần `Order Service`, `Inventory Service` và `Payment Service`. Mỗi service sở hữu database và quy tắc riêng. `Order Service` không thể mở một giao dịch SQL rồi dùng `ROLLBACK` để thu hồi một reservation mà `Inventory Service` đã commit, hay xóa một khoản thanh toán mà `Payment Service` đã ghi nhận.

Trước khi chọn cách phối hợp, hãy viết rõ các **bất biến nghiệp vụ**: những điều kiện phải đúng với dữ liệu mà người dùng và nghiệp vụ dựa vào. Ví dụ:

- Tồn kho khả dụng không được âm.
- Đơn chỉ chuyển sang `APPROVED` khi có reservation còn hiệu lực và payment đã được xác nhận.
- Một payment chỉ được tính là đã thu một lần, kể cả khi request được gửi lại.
- Nếu đơn bị từ chối sau khi giữ hàng, reservation phải được giải phóng hoặc còn hiển thị rõ là đang chờ xử lý.

Một số điều kiện do database của từng service kiểm tra trong giao dịch cục bộ. Điều kiện nối dữ liệu giữa nhiều service cần một quy trình phối hợp; tên pattern không tự làm cho bất biến đúng.

## Saga là chuỗi giao dịch cục bộ có phối hợp

Một **Saga** là chuỗi giao dịch cục bộ, mỗi giao dịch cập nhật dữ liệu trong một service. Kết quả của một bước sẽ kích hoạt bước tiếp theo bằng message. Nếu nghiệp vụ không thể tiếp tục, quy trình có thể chạy một hoặc nhiều giao dịch bù trừ để đưa hệ thống tới trạng thái nghiệp vụ được chấp nhận.

Figure 5.7 trong *Microservices Patterns* làm quy tắc này cụ thể hơn: mỗi bước Saga tạo hoặc cập nhật đúng một aggregate. Chẳng hạn, một local transaction của Order Service thay đổi `Order`; một bước ở Kitchen Service sau đó thay đổi `Ticket`. Hai bước có thể cùng thuộc một nghiệp vụ nhưng không nằm trong một transaction ACID xuyên qua hai database. Nếu một bước trong cùng service cần sửa nhiều aggregate, ta phải chọn ranh giới và cơ chế nhất quán có chủ đích; sách xem transaction RDBMS giàu tính năng là một ngoại lệ có thể dùng nhưng đi kèm tranh chấp và phụ thuộc lớn hơn. Xem phần [ranh giới aggregate](/vi/notes/go/plain-models-and-service-rules/) để cân nhắc độ hạt trước khi phối hợp các bước.

| Thành phần | Ý nghĩa | Trong ví dụ đặt hàng |
| --- | --- | --- |
| Giao dịch cục bộ | Một lần ghi được database của một service commit | Inventory ghi reservation; Payment ghi kết quả authorization |
| Participant | Service thực hiện một bước của Saga | Inventory, Payment hoặc Order |
| Saga instance | Trạng thái của một lần chạy cụ thể | Saga của đơn `O-42`, không phải định nghĩa dùng chung cho mọi đơn |
| Message | Kết quả hoặc lệnh nối các bước | `InventoryReserved`, `AuthorizePayment` hoặc `PaymentDeclined` |
| Compensation | Giao dịch mới để xử lý hiệu ứng đã commit trước đó | Giải phóng reservation khi payment bị từ chối |

Saga giúp một quy trình tiếp tục dù một participant tạm thời không nhận được message, nếu message được lưu bền vững và có thể giao lại. Nhưng người đọc có thể nhìn thấy trạng thái trung gian, và một bước compensation cũng có thể thất bại. Vì vậy Saga **không phải** một giao dịch ACID toàn cục với một thời điểm commit duy nhất.

Sách gọi mô hình này là **ACD**: Atomicity, Consistency, Durability. Mỗi database cục bộ giữ durability và consistency trong phạm vi dữ liệu nó sở hữu; các service phải cùng giữ những invariant đi qua nhiều database. Workflow hướng tới chạy hết các bước hoặc thực hiện compensation cho những thay đổi đã commit. Nhưng “atomicity” ở đây không có nghĩa toàn Saga được commit hoặc rollback nguyên tử như một transaction ACID: trạng thái giữa chừng có thể bị quan sát, compensation có thể thất bại và một side effect có thể không đảo ngược được. Saga thiếu **Isolation**, nên cần countermeasure cho các thao tác cạnh tranh.

Sam Newman lần theo Saga về bài toán **long-lived transaction (LLT)**: thay vì giữ một database transaction suốt nhiều phút, giờ hoặc ngày và khóa dữ liệu trong thời gian đó, hãy chia quy trình thành các transaction ngắn để giảm phạm vi lock và contention. Hình 4-50 trong *Monolith to Microservices* cho một flow khác FTGO: Warehouse giữ hàng, Payment Gateway thu tiền, Loyalty cộng điểm, rồi Warehouse đóng gói và gửi. Mỗi service chỉ commit bước của mình. Hình 4-51 cố ý cho thấy đóng gói có thể thất bại sau khi các bước trước thành công; quy trình lúc đó cần một quyết định phục hồi có ý nghĩa nghiệp vụ. [Bài phân rã database](/vi/notes/system-design/database-decomposition-and-data-migration/) đi lần lượt qua ví dụ và ranh giới transaction.

## Saga và 2PC/XA đưa ra lời hứa khác nhau

**Two-phase commit (2PC)** phối hợp các participant theo hai pha. Coordinator hỏi từng bên liệu họ đã chuẩn bị commit chưa; chỉ khi tất cả đồng ý, coordinator mới quyết định commit. Cách này cố giữ atomic commit trên nhiều participant. **XA** là một giao diện để phối hợp giao dịch giữa những công nghệ có hỗ trợ giao thức tương ứng.

Trong phần mở đầu về Saga, Richardson mô tả X/Open DTP là chuẩn de facto cho giao dịch phân tán. Một stack XA cần database và broker có hỗ trợ XA, driver cùng messaging API tương ứng, và một cách truyền global transaction ID giữa các process; ứng dụng Java EE có thể gọi qua JTA. Đó là nhiều ranh giới tương thích phải khớp nhau. Cuốn sách dùng MongoDB, Cassandra, RabbitMQ và Kafka làm ví dụ cho các công nghệ hiện đại không hỗ trợ giao dịch phân tán trong bối cảnh ấn bản; hãy xem đây là nhận định của nguồn tại thời điểm viết, không phải bảng tính năng hiện hành.

| Cách phối hợp | Điều được bảo vệ | Khi có lỗi và giới hạn |
| --- | --- | --- |
| 2PC/XA | Các participant tham gia commit hoặc hủy theo một quyết định chung | Participant đã vote `prepare` có thể phải chờ coordinator khôi phục; transaction và lock có thể bị giữ khi kết quả chưa rõ |
| Saga | Mỗi service commit giao dịch cục bộ; quy trình đi tiếp hoặc dùng hành động bù trừ | Không có isolation toàn cục; compensation có thể lỗi, không xóa lịch sử và không đảo ngược hoàn hảo mọi side effect |

Hai cách này không thể thay thế nhau trong mọi tình huống. DDIA phân biệt giao dịch phân tán bên trong cùng một database với giao dịch dị thể đi qua nhiều công nghệ. Một database phân tán có thể tối ưu giao thức cho chính các node của nó; XA đi qua nhiều công nghệ phải chịu thêm ràng buộc tương thích. 2PC cũng có chi phí round trip và có thể bị kẹt khi coordinator hỏng ở thời điểm participant đang chờ quyết định.

2PC còn tạo phụ thuộc đồng bộ: mọi participant phải sẵn sàng để transaction tiến tới commit. Richardson minh họa rằng hai service cùng đạt 99,5% availability chỉ cho khoảng 99% khi cả hai đều bắt buộc thành công; thêm participant tiếp tục nhân các xác suất availability nếu giả định lỗi độc lập. Đây là mô hình tính minh họa, không phải dự báo availability cho mọi hệ thống. Sách cũng viện dẫn CAP để giải thích đánh đổi khi có network partition; câu “kiến trúc sư ngày nay thích availability hơn consistency” là cách tác giả đóng khung lựa chọn, không phải kết luận mà CAP áp dụng giống nhau cho mọi nghiệp vụ.

Nếu mọi participant hỗ trợ cùng một giao thức commit và quy trình cần quyết định nguyên tử thật sự, 2PC có thể là lựa chọn phù hợp. Nếu nghiệp vụ kéo dài, đi qua các service độc lập và chấp nhận trạng thái trung gian có kiểm soát, Saga thường hợp hơn. Đừng chọn chỉ theo câu “microservice thì không dùng transaction”; hãy bắt đầu từ bất biến cần bảo vệ, khả năng của các participant và cách phục hồi khi có lỗi. Xem thêm [phân biệt giao dịch phân tán trong database](/vi/notes/database/distributed-transaction-protocols/).

Trong chương phân rã database, Sam Newman đưa ra khuyến nghị mạnh hơn cho migration sang microservice: tránh dùng 2PC để phối hợp các service; nếu invariant cần atomicity thật sự, hãy giữ state và logic liên quan trong một owner/database hoặc tách phần khác trước. Đây là quyết định trong bối cảnh decomposition của chương. Nó bổ sung cho phần so sánh ở đây: 2PC vẫn là giao thức có thể cân nhắc khi participant cùng hỗ trợ và yêu cầu hệ thống phù hợp, nhưng không phải cách mặc định để nối các API độc lập. Xem [mục 2PC trong bài phân rã database](/vi/notes/system-design/database-decomposition-and-data-migration/).

Newman dẫn Pat Helland để nêu thêm một rủi ro vận hành: trong kiểu distributed transaction mà một node hỏng có thể làm quyết định commit bị treo, ứng dụng sẽ phải chờ và có thể mắc kẹt. Khi một quy trình phụ thuộc vào nhiều participant cùng sẵn sàng, hệ thống lớn hơn có thêm cơ hội gặp lỗi ở một mắt xích. Helland ví hệ thống như máy bay cần mọi động cơ hoạt động; thêm một động cơ trong điều kiện đó có thể làm giảm availability. Đây là cảnh báo cho kiểu phối hợp có phụ thuộc như vậy, không phải kết luận rằng mọi distributed protocol đều giảm availability khi thêm node.

Từ kinh nghiệm của mình, Newman cho rằng mô hình hóa quy trình nghiệp vụ cốt lõi thành Saga giúp tránh nhiều thách thức đó và làm lộ những flow vốn bị giấu trong cách các service phối hợp. “Làm lộ quy trình” không biến Saga thành atomic commit: các transaction vẫn commit cục bộ và trạng thái giữa chừng vẫn cần được xử lý.

## Compensation là giao dịch nghiệp vụ mới, không phải ROLLBACK

Trong giao dịch database, `ROLLBACK` loại bỏ các thay đổi chưa commit của chính giao dịch đó. Với Saga, mỗi bước trước đó có thể đã commit và đã được service khác quan sát. Ta không thể giả vờ nó chưa từng xảy ra; ta gửi một giao dịch mới để **bù trừ** tác động theo đúng ý nghĩa nghiệp vụ.

Nếu các bước đã commit là `T1 … Tn` và bước tiếp theo thất bại, quy trình thường chạy compensation tương ứng theo thứ tự ngược: `Cn … C1`. Chạy ngược giúp xử lý các phụ thuộc theo cách chúng được tạo ra. Tuy vậy, compensation không phải phép nghịch đảo toán học của hành động gốc:

Ví dụ Order–Payment–Shipping trong *gRPC Microservices in Go*: nếu bước giao hàng thất bại sau khi đơn và thanh toán đã được ghi nhận, orchestrator chạy các hành động bù theo chiều ngược: hủy bước Shipping nếu cần, hoàn tiền Payment, rồi hủy Order. Mỗi hành động vẫn là giao dịch cục bộ mới của service sở hữu dữ liệu; hình trong sách minh họa thứ tự bù, không biến chúng thành một transaction chung.

- Tạo reservation có thể được bù bằng giải phóng reservation.
- Thu tiền có thể được bù bằng hoàn tiền; lịch sử giao dịch vẫn còn.
- Gửi email hoặc giao kiện hàng có thể không thể thu hồi; nghiệp vụ có thể cần thông báo, yêu cầu trả hàng hoặc xử lý thủ công.
- Bước chỉ đọc không tạo thay đổi nên thường không cần compensation.

Compensation cũng phải có ID ổn định và xử lý lặp an toàn. Nếu message `ReleaseReservation` được giao hai lần, lần thứ hai không được làm tăng tồn kho thêm lần nữa.

## Mỗi bước có vai trò khác nhau

Microservices Patterns phân biệt ba loại bước để ta quyết định trước phần nào có thể bù và phần nào phải tiến tới hoàn tất:

| Vai trò | Nghĩa | Câu hỏi thiết kế |
| --- | --- | --- |
| Compensatable | Có thể có một giao dịch bù trừ cho thay đổi đã commit | Nếu bước sau thất bại, cách nào đưa trạng thái về một kết quả nghiệp vụ chấp nhận được? |
| Pivot | Điểm quyết định tiếp tục hay dừng theo nghiệp vụ | Điều kiện nào phải đúng trước khi vượt qua điểm này? |
| Retriable | Bước sau pivot được thiết kế để thử lại an toàn tới khi hoàn tất | Participant có thể xử lý cùng command nhiều lần mà không nhân đôi tác động không? |

Trong ví dụ nguồn, tạo đơn và tạo ticket có thể cần bù; bước chỉ xác minh khách hàng thì không; xác thực thẻ là pivot; các bước phê duyệt cuối được thiết kế để retry. “Retriable” không có nghĩa mạng sẽ đảm bảo thành công. Nó là yêu cầu thiết kế: handler phải chịu được retry, và hệ thống phải có cách theo dõi hoặc can thiệp nếu bước không thể tiến triển.

Figure 4.8 của sách gắn ba vai trò này vào đúng sáu bước của FTGO. Sách xếp `createOrder()`, `verifyConsumerDetails()` và `createTicket()` vào nhóm compensatable; trong đó bước xác minh khách chỉ đọc nên không cần hành động bù, còn hai bước tạo dữ liệu có compensation riêng. `authorizeCreditCard()` là pivot; `approveRestaurantOrder()` và `approveOrder()` là các bước retriable sau pivot. Nhãn “compensatable” mô tả loại giao dịch trong chuỗi, không có nghĩa mọi bước đều phải ghi dữ liệu hoặc có một lệnh bù riêng.

## Theo dấu Create Order Saga trong sách

Ví dụ FTGO cho thấy một thao tác `createOrder()` đi qua bốn service, nhưng mỗi bước vẫn chỉ commit trong database của service đó. Thông tin khách hàng được đọc từ `Consumer Service`; Order, Ticket và authorization được xử lý tại các participant sở hữu dữ liệu tương ứng.

| Bước | Participant | Giao dịch cục bộ | Trạng thái hoặc ý nghĩa sau bước |
| --- | --- | --- | --- |
| 1 | `Order Service` | `createOrder()` | Tạo Order ở trạng thái `APPROVAL_PENDING` |
| 2 | `Consumer Service` | `verifyConsumerDetails()` | Xác minh khách có thể đặt đơn; đây là bước chỉ đọc |
| 3 | `Kitchen Service` | `createTicket()` | Kiểm tra chi tiết đơn và tạo Ticket ở trạng thái `CREATE_PENDING` |
| 4 | `Accounting Service` | `authorizeCreditCard()` | Ủy quyền thanh toán; đây là pivot của ví dụ |
| 5 | `Kitchen Service` | `approveTicket()` | Đổi Ticket sang `AWAITING_ACCEPTANCE` |
| 6 | `Order Service` | `approveOrder()` | Đổi Order sang `APPROVED` |

Participant phát message sau khi giao dịch cục bộ hoàn tất; message đó kích hoạt bước kế tiếp. Broker có thể giữ message khi participant tạm thời không sẵn sàng. Điều này giúp quy trình tiếp tục khi dịch vụ hồi phục và message còn được lưu/giao lại, nhưng không bảo đảm nghiệp vụ sẽ hoàn tất nếu lỗi kéo dài, message hết hạn hoặc bước không thể chạy.

Nếu bước 4 bị từ chối, Saga không chạy `ROLLBACK` xuyên cả bốn service. Nó cần đưa những thay đổi đã commit về kết quả nghiệp vụ được chấp nhận:

| Thay đổi đã commit | Cần compensation? | Hành động trong ví dụ | Kết quả |
| --- | --- | --- | --- |
| Tạo Order ở bước 1 | Có | `rejectOrder()` | Order chuyển sang `REJECTED` |
| Xác minh Consumer ở bước 2 | Không | Không có | Đây là bước chỉ đọc |
| Tạo Ticket ở bước 3 | Có | `rejectTicket()` | Ticket chuyển sang `CREATE_REJECTED` |
| Authorization ở bước 4 | Không có compensation trong bảng của sách | Không có | Bước này là pivot; nếu bị từ chối thì không có authorization thành công để hoàn tác, còn khi thành công các bước sau được thiết kế để retry |
| Approve Ticket/Order ở bước 5–6 | Không | Thử lại theo thiết kế | Đây là các bước sau pivot, được thiết kế để luôn tiến tới hoàn tất |

Bảng làm rõ rằng mỗi bước tiến đều không cần một hành động bù đối xứng. Read-only step không để lại thay đổi; sau pivot, các bước hoàn tất phải được thiết kế để retry. Saga coordinator phải biết đã commit tới đâu để chỉ bù những hiệu ứng thực sự tồn tại.

## Ví dụ: đã giữ hàng nhưng thanh toán bị từ chối

Giả sử khách tạo đơn `O-42` gồm hai sản phẩm. Mỗi lần chạy Saga có `sagaId` riêng; thao tác giữ hàng và authorization thanh toán cũng có khóa idempotency riêng. `Inventory Service` giữ tồn kho bằng một reservation có ID `RSV-42`, thay vì chỉ trừ một con số không truy vết được.

| Bước | Giao dịch cục bộ | Trạng thái sau khi commit |
| --- | --- | --- |
| 1 | Order tạo `O-42`, lưu Saga instance và đánh dấu đơn `PAYMENT_PENDING` | Có thể truy vết quy trình; đơn chưa được coi là đã duyệt |
| 2 | Inventory tạo reservation `RSV-42` | Hàng được giữ, nhưng chưa bán xong |
| 3 | Payment authorize bằng cùng một idempotency key nếu cần retry | Có thể nhận `AUTHORIZED`, `DECLINED` hoặc kết quả chưa rõ do timeout |
| 4a | Nếu `AUTHORIZED`, chạy các bước sau pivot để xác nhận hàng và duyệt đơn | Chỉ chuyển sang `APPROVED` khi điều kiện terminal đều đúng |
| 4b | Nếu `DECLINED`, Saga gửi `ReleaseReservation(RSV-42)` | Đơn và reservation đang trong nhánh bù trừ |

Đường thất bại cho thấy vì sao trạng thái trung gian phải rõ. Payment từ chối là một kết quả nghiệp vụ đã biết; Saga có thể giải phóng reservation. Nếu lời gọi giải phóng timeout, ta chưa biết Inventory đã xử lý hay chưa. Order không nên báo “đã hủy hoàn toàn” trong khi reservation có thể vẫn đang giữ hai sản phẩm.

```mermaid
stateDiagram-v2
  [*] --> OrderPending
  OrderPending --> InventoryReserved: giữ hàng thành công
  OrderPending --> Rejected: hết hàng
  InventoryReserved --> PaymentPending: gửi yêu cầu authorization
  PaymentPending --> Approved: thanh toán xác nhận và bước cuối hoàn tất
  PaymentPending --> Rejected: bị từ chối, giải phóng hàng thành công
  PaymentPending --> CompensationPending: bị từ chối, giải phóng hàng lỗi
  PaymentPending --> PaymentUnknown: request timeout, chưa biết kết quả
  PaymentUnknown --> Approved: tra cứu xác nhận đã authorize
  PaymentUnknown --> CompensationPending: tra cứu xác nhận bị từ chối
  PaymentUnknown --> PaymentPending: retry cùng idempotency key
  CompensationPending --> Rejected: retry xác nhận hàng đã nhả
  CompensationPending --> NeedsReconciliation: lỗi kéo dài, cần đối soát
  NeedsReconciliation --> Rejected: đã sửa và xác nhận trạng thái tồn kho
```

`PaymentUnknown` khác `PaymentDeclined`. Nếu payment service đã authorize nhưng response bị mất, gửi một yêu cầu mới với khóa khác có thể tạo authorization thứ hai. Hãy tra cứu kết quả hoặc retry cùng idempotency key theo hợp đồng của payment provider; chỉ bù trừ sau khi biết kết quả nghiệp vụ.

## Choreography phân tán luồng qua event

Trong **choreography**, participant phản ứng với event mà service khác phát ra. Ví dụ `OrderCreated` kích hoạt Inventory; `InventoryReserved` kích hoạt Payment; `PaymentAuthorized` cho phép các service hoàn tất đơn. Không có một coordinator ở giữa ra lệnh cho từng bước. Newman gọi cách này là “trust but verify”: mỗi service tự làm phần việc của mình, nhưng cả hệ thống vẫn cần biết Saga đã đi tới đâu.

Figure 4-55 minh họa flow fulfillment bằng event: `Order Placed` bắt đầu quy trình; Warehouse giữ hàng, Payment Gateway thu tiền, Loyalty cộng điểm, rồi Warehouse đóng gói và gửi hàng. Mỗi bước phát event để phần việc tiếp theo được kích hoạt; nếu không đủ hàng, Warehouse có thể phát event báo lỗi để đưa đơn sang nhánh hủy. Event được broadcast, không gửi riêng tới một service đã biết. Một topic có thể có nhiều subscriber, chẳng hạn Recommendation cũng đọc `Order Placed` để xây dựng gợi ý sản phẩm mà không tạo dependency ngược vào fulfillment.

| Điểm mạnh | Chi phí cần tính |
| --- | --- |
| Mỗi service phát event sau khi tạo, cập nhật hoặc xóa dữ liệu; participant không cần gọi trực tiếp nhau | Luồng Saga nằm rải trong subscription và handler, nên khó hiểu toàn bộ khi có nhiều bước |
| Event có thể phục vụ nhiều consumer và giảm hiểu biết trực tiếp giữa các service | Participant subscribe event của nhau có thể tạo dependency vòng; thay đổi vòng đời đơn hàng cũng có thể buộc service khác cập nhật cùng lúc |
| Cách làm này thường vừa với Saga ngắn, ít nhánh | Nhánh lỗi và bù trừ khó nhìn nếu luồng dài; cần nối correlation ID, trạng thái và lỗi từ nhiều service để truy vết |

### Theo dấu Create Order Saga qua các event

Figure 4.4 dùng cùng nghiệp vụ đặt hàng để cho thấy choreography vận hành ra sao. `Order Service` mở Saga bằng cách tạo đơn ở trạng thái `APPROVAL_PENDING` rồi phát `OrderCreated`. Consumer, Kitchen và Accounting đều theo dõi event đó, nhưng mỗi service thực hiện phần việc do mình sở hữu.

| Bước | Participant và thao tác cục bộ | Event hoặc trạng thái tiếp theo |
| --- | --- | --- |
| 1 | `Order Service` chạy `createOrder()` | Tạo Order `APPROVAL_PENDING`, phát `OrderCreated` |
| 2 | `Consumer Service` nhận `OrderCreated`, kiểm tra khách được phép đặt hàng | Phát `ConsumerVerified` |
| 3 | `Kitchen Service` cũng nhận `OrderCreated`, kiểm tra đơn và tạo Ticket | Ticket ở `CREATE_PENDING`, phát `TicketCreated` |
| 4 | `Accounting Service` nhận `OrderCreated` | Tạo `CreditCardAuthorization` ở trạng thái `PENDING` |
| 5 | Accounting nhận cả `ConsumerVerified` và `TicketCreated`, rồi thử authorization | Phát `CreditCardAuthorized` hoặc `CreditCardAuthorizationFailed` |
| 6 | Kitchen nhận kết quả authorization | Thành công: chuyển Ticket sang `AWAITING_ACCEPTANCE`; thất bại: chuyển sang `REJECTED` |
| 7 | Order nhận cùng kết quả authorization | Thành công: chuyển Order sang `APPROVED` và phát `OrderApproved`; thất bại: chuyển sang `REJECTED` |

Bước 2 và 3 có thể tiến hành độc lập sau `OrderCreated`; Accounting chỉ có đủ dữ liệu để authorize khi nhận được cả hai kết quả cần thiết. Broker nối các phần việc bằng event, nhưng không biến chúng thành một transaction chung. Nếu thẻ bị từ chối, event thất bại khiến Kitchen và Order tự chạy phần từ chối của mình; không có coordinator ở giữa phát một lệnh rollback toàn cục.

Sách nêu hai điều kiện để event-based choreography hoạt động đáng tin cậy. Thứ nhất, service phải commit thay đổi database và việc phát event như một thao tác nguyên tử ở ranh giới local; nếu không, nó có thể lưu Ticket nhưng không phát `TicketCreated`, hoặc phát event cho Ticket chưa commit. Dùng transactional messaging để bảo vệ ranh giới này; [bài về outbox và publication boundary](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) đi sâu vào cách làm. Thứ hai, event cần có **correlation ID** để service nhận biết nó thuộc về dữ liệu nào. Trong ví dụ, `orderId` đi từ `TicketCreated` sang `CreditCardAuthorized`; Order dùng nó tìm Order, còn Kitchen dùng cùng ID tìm Ticket. Correlation ID nối các message với nghiệp vụ, nhưng tự nó không chống xử lý trùng.

Broker dùng chung có thể trở thành điểm lỗi duy nhất nếu được triển khai như một node hoặc failure domain không dự phòng. Đây là rủi ro của topology và vận hành, không phải thuộc tính bắt buộc của pub/sub: broker có replication và failover có thể giảm rủi ro đó. Consumer vẫn phải chịu được message giao lặp và xử lý lại.

Client có thể nhận kết quả theo ba cách: chờ tới khi Saga kết thúc rồi nhận trạng thái cuối; nhận một `sagaId`/operation ID ngay và truy vấn tài nguyên trạng thái; hoặc giữ kết nối WebSocket để nhận cập nhật được đẩy tới. Đây là các hợp đồng thông báo tiến độ, không thay đổi tính nhất quán hay compensation của Saga. Với quy trình chạy lâu, tài nguyên trạng thái giúp client tiếp tục theo dõi sau khi mất kết nối; API cần phân biệt rõ `PENDING`, trạng thái terminal và kết quả chưa xác định do timeout. Một đơn ở `PENDING` nhiều giờ không tự chứng minh pattern giao tiếp sai: cần so với SLA và thời hạn nghiệp vụ. Nó trở thành vấn đề nếu workflow không có giới hạn, trạng thái không quan sát được hoặc không có retry, timeout hay đối soát để kết thúc.

Newman chỉ ra một thiếu hụt khác của choreography: không có orchestrator để hỏi trạng thái tổng thể hoặc xác định lúc nào cần compensation. Có thể gắn cùng một **correlation ID** duy nhất vào mọi event trong Saga, rồi cho một service đọc event history và dựng projection cho biết từng order đang ở bước nào. Projection này giúp người vận hành hoặc một quy trình tự động tìm những Saga cần xử lý. Broker có thể lưu và phân phối event bền vững, nhưng không tự suy ra trạng thái nghiệp vụ của cả luồng.

Participant cần ghi thay đổi local và phát event một cách đáng tin cậy. Nếu chúng là hai lần ghi tách biệt, service có thể commit database rồi chết trước khi publish; hoặc publish event dù database rollback. Phần sau sẽ giải thích cách xử lý dual write này.

## Orchestration làm rõ trình tự bằng state machine

Trong **orchestration**, một orchestrator lưu trạng thái tiến trình, gửi command cho participant và quyết định bước tiếp theo khi nhận reply. Với ví dụ đặt hàng, nó gửi `ReserveInventory`, chờ kết quả, gửi `AuthorizePayment`, rồi chọn nhánh duyệt hay bù trừ.

State machine biến một luồng nghiệp vụ thành tập trạng thái và chuyển tiếp có điều kiện. Nó giúp nhìn thấy cả đường thành công, lỗi nghiệp vụ, timeout chưa rõ kết quả, retry và compensation. Orchestrator nên điều khiển **thứ tự và nhánh**; `Inventory Service` vẫn tự bảo vệ tồn kho, còn `Payment Service` vẫn tự bảo vệ quy tắc thanh toán. Nếu mọi quyết định nghiệp vụ bị dồn vào orchestrator, participant biến thành lớp thực thi mỏng và ranh giới sở hữu dữ liệu yếu đi.

Choreography và orchestration là hai cách phối hợp, không phải lựa chọn đúng/sai tuyệt đối. Choreography thường ít coupling trực tiếp hơn nhưng làm process khó nhìn thành một bức tranh; orchestration làm rõ nhánh ở một chỗ nhưng khiến orchestrator biết về các service tham gia. Trong Figure 4-54, `Order Processor` gọi Warehouse, Payment Gateway và Loyalty theo request/response. Process tường minh giúp đội ngũ xem và giải thích flow dễ hơn, nhưng nếu business rule bị dồn vào orchestrator thì các service owner có thể thành nơi thực thi thụ động. Mỗi service vẫn cần giữ local state machine và hành vi của mình. Những orchestrator riêng cho đặt hàng, trả hàng hoặc nhập kho có thể dùng lại năng lực của Warehouse mà không gom mọi quy trình vào một bộ não trung tâm.

Sách cũng đánh giá BPM tools một cách dè dặt. Theo kinh nghiệm Newman, giả định rằng người không viết code sẽ tự định nghĩa flow thường không thành hiện thực; developer vẫn sửa quy trình, trong khi một số công cụ buộc dùng GUI, khó version control hoặc khó kiểm thử. Nếu developer triển khai flow, ông đề xuất quản lý nó bằng code và dựng hình từ code khi cần onboarding hay quan sát. Camunda và Zeebe là ví dụ framework hướng developer được sách nêu tại thời điểm xuất bản, không phải lựa chọn mặc định.

### Theo dấu Create Order Saga qua command và reply

Figure 4.6 chuyển đúng nghiệp vụ trên sang orchestration. `CreateOrderSaga` gửi command bất đồng bộ tới participant, chờ reply trên reply channel rồi chọn bước tiếp. Đường thành công trong sách có tám lần điều phối:

| Bước | Command từ orchestrator | Reply hoặc kết quả |
| --- | --- | --- |
| 1–2 | Gửi `Verify Consumer` cho Consumer | Nhận `Consumer Verified` |
| 3–4 | Gửi `Create Ticket` cho Kitchen | Nhận `Ticket Created` |
| 5–6 | Gửi `Authorize Card` cho Accounting | Nhận `Card Authorized` |
| 7 | Gửi `Approve Ticket` cho Kitchen | Participant xác nhận bước đã hoàn thành |
| 8 | Gửi `Approve Order` cho Order Service | Saga đi tới trạng thái thành công |

Ở bước cuối, orchestrator nằm trong `Order Service` nhưng vẫn gửi command qua giao diện participant của chính service đó. Sách chọn cách này để Order được xử lý nhất quán như một participant, thay vì orchestrator tự sửa dữ liệu nghiệp vụ bằng một đường tắt riêng.

Sơ đồ Figure 4.6 mô tả đường thành công; Figure 4.7 bổ sung các nhánh từ chối. Bảng dưới đọc state machine theo “đang chờ điều gì” và “reply đó cho phép làm gì tiếp theo”:

| State đang chờ | Reply hoặc event | Action và state kế tiếp |
| --- | --- | --- |
| `Verifying consumer` | `ConsumerVerified` | Gửi `Create Ticket`, sang `Creating ticket` |
| `Verifying consumer` | `ConsumerVerificationFailed` | Gửi `RejectOrder`, sang `Rejecting order` rồi `Order rejected` |
| `Creating ticket` | `TicketCreated` | Gửi `AuthorizeCard`, sang `Authorizing card` |
| `Creating ticket` | Ticket creation failed | Gửi `RejectOrder`, sang `Order rejected` |
| `Authorizing card` | `CardAuthorized` | Gửi `ApproveTicket`, sang `Approving ticket` |
| `Authorizing card` | Card authorization failed | Gửi `RejectTicket`; sau đó Order đi tới `Order rejected` |
| `Approving ticket` | `TicketApproved` | Gửi `ApproveOrder`, sang `Approving order` |
| `Approving order` | `Order approved` | Đi tới trạng thái cuối thành công |

State machine làm rõ state hiện tại, reply nào hợp lệ và action kế tiếp; nhờ đó có thể thiết kế và kiểm thử từng chuyển tiếp. Hình trong sách minh họa đường thành công cùng ba nhánh từ chối: xác minh khách, tạo Ticket và authorization. Nó không mô tả chính sách timeout, retry, hay failure sau `ApproveTicket`/`ApproveOrder`; những hành vi này cần được bổ sung theo contract thật của hệ thống, không nên đọc ngược chúng từ sơ đồ.

Một chi tiết tên gọi trong nguồn cần được giữ rõ: Figure 4.7 ghi action thành công sau `ConsumerVerified` là `send CreateRestaurantOrder`, trong khi prose ở tr.123 và Figure 4.6 gọi bước đó là `Create Ticket`. Bảng trên theo tên trong prose/Figure 4.6; đây là sai khác nhãn trong hình, không phải một bước Saga thứ hai.

Hai kiểu điều phối có thể kết hợp trong cùng một Saga. Chẳng hạn, flow lớn có thể choreography giữa các service, trong khi riêng bước đóng gói và giao hàng bên trong Warehouse được orchestrate. Khi trộn hai kiểu, phải giữ một cách rõ ràng để hiểu điều gì đã xảy ra và phục hồi khi lỗi. Newman nghiêng về choreography vì theo kinh nghiệm của ông, lợi ích giảm coupling thường đáng với độ phức tạp tăng thêm khi theo dõi tiến trình; đây là quan điểm của tác giả, không phải luật cho mọi hệ thống.

Newman còn gắn lựa chọn với ranh giới đội ngũ. Nếu một team sở hữu toàn bộ Saga, ông khá thoải mái với orchestration vì coupling nằm trong phạm vi mà team đó quản lý được. Nếu nhiều team cùng triển khai, ông ưu tiên choreography được phân rã rõ hơn để chia trách nhiệm và giúp các team làm việc độc lập. Đây là kinh nghiệm và khuyến nghị của tác giả; mức phù hợp vẫn phụ thuộc ownership và cách các team phối hợp.

Trong phần so sánh, sách nêu choreography dễ bắt đầu vì service phát event sau khi đổi dữ liệu và participant ít phụ thuộc trực tiếp nhau. Đổi lại, luồng nằm rải trong nhiều service, có thể sinh dependency vòng hoặc buộc Accounting theo sát vòng đời Order. Orchestration làm dependency một chiều hơn: orchestrator gọi participant, còn participant không phải subscribe event của nhau. Nó cũng gom logic điều phối vào một nơi và để Order đơn giản hơn, nhưng chỉ khi orchestrator chủ yếu quyết định thứ tự; nếu nó ôm luôn mọi quy tắc nghiệp vụ, ta có một orchestrator “thông minh” cùng các service participant “thụ động”.

## Một Saga bền vững cần lưu trạng thái và hợp đồng message

Cuốn sách minh họa orchestration bằng Eventuate Tram Saga và các lớp Java. Ta không cần sao chép framework đó để hiểu trách nhiệm của từng phần:

| Phần | Trách nhiệm |
| --- | --- |
| Business service | Thực hiện quy tắc và giao dịch cục bộ của service sở hữu dữ liệu |
| Saga definition | Khai báo bước, command, reply, nhánh lỗi và compensation |
| Saga state | Lưu `sagaId`, `orderId`, dữ liệu cần cho bước kế tiếp và trạng thái hiện tại |
| Manager/runner | Nạp state, chạy bước tiếp theo, lưu state mới và kết nối với message transport |
| Participant endpoint và handler | Định nghĩa loại command/reply; chuyển command tới business service và trả kết quả |
| `reply_to` | Chỉ nơi participant gửi reply cho command; đây là địa chỉ định tuyến, không chứng minh business operation đã hoàn tất |
| Correlation ID | Nối reply/event với đúng Saga instance để theo dõi; không thay thế message ID hay idempotency key |

Trong ví dụ sách, `Order Service` vừa tạo saga vừa tham gia một số saga khác; saga state được lưu trong database. Các proxy khai báo message endpoint và participant handler gọi business service. Đây là một ví dụ về ranh giới trách nhiệm, không phải hướng dẫn cài đặt một thư viện cụ thể.

Một command hoặc event nên có `sagaId`/`orderId`, `messageId`, loại sự kiện, thời điểm và version phù hợp. Trong command channel, `reply_to` cho biết kênh trả lời; `correlation_id` nối request và reply trong cùng luồng. Participant cần kiểm tra trạng thái hiện tại trước khi áp dụng thay đổi. Khi message trùng hoặc đến muộn, hệ thống phải trả lại kết quả đã ghi nhận hoặc từ chối chuyển trạng thái không hợp lệ, thay vì thực hiện side effect lần nữa.

Thông tin đã lưu cũng phải đủ để khởi động lại workflow sau khi process dừng. Nếu chọn forward recovery, hệ thống cần biết bước nào chưa hoàn tất, dữ liệu nào bước đó cần và kết quả đã ghi nhận từ các bước trước; chỉ retry cùng một lệnh mà không lưu được tiến trình thì không thể bảo đảm tiếp tục đúng chỗ.

### Từ yêu cầu tạo đơn đến command đầu tiên

Listing 4.1 cho thấy `OrderService.createOrder()` chạy trong transaction của `Order Service`. Phương thức tạo Order, lưu nó qua `OrderRepository`, phát các domain event của Order, rồi tạo `CreateOrderSagaState` từ `orderId` và `OrderDetails`. Sau đó nó gọi `SagaManager.create(...)` và trả Order cho caller. Vì Saga còn phải chờ các service khác, việc API đã trả Order chỉ có nghĩa Order đã được tạo; nó không có nghĩa toàn quy trình đã duyệt xong.

`CreateOrderSaga` là một định nghĩa state machine dùng chung, còn mỗi yêu cầu có một `CreateOrderSagaState` riêng được lưu bền vững. Định nghĩa Saga khai báo thứ tự và vai trò của từng bước: bước đầu có compensation để từ chối Order; Consumer xác minh thông tin; Kitchen tạo Ticket; Accounting authorization thẻ; Kitchen xác nhận Ticket; cuối cùng Order Service duyệt Order. Bước tạo Ticket minh họa rõ ba phần của một bước: tạo command, xử lý reply thành công, và định nghĩa command bù trừ. Reply `CreateTicketReply` cung cấp `ticketId`; state lưu ID này để bước sau hoặc compensation có thể chỉ đúng Ticket.

State không chỉ là nhãn như `RUNNING`. Trong listing của sách, nó giữ `orderId`, `orderDetails` và `ticketId`, đồng thời có các hàm tạo command như `CreateTicket`/`CancelCreateTicket` và hàm nhận reply để lưu ID Ticket. Tách định nghĩa bước khỏi dữ liệu từng instance giúp một Saga definition dùng lại được mà không trộn dữ liệu của hai đơn.

Các lớp proxy như `KitchenServiceProxy` định nghĩa một endpoint có kiểu rõ ràng: loại command, channel đích và loại reply mong đợi. Proxy không bắt buộc về mặt khái niệm, nhưng làm API gọi participant dễ đọc hơn và giúp phát hiện sớm command/reply không khớp. Chúng cũng tạo ranh giới hẹp để kiểm tra Order Service gửi đúng loại command tới đúng participant.

Trong Listing 4.3 có một điểm không nhất quán của chính sách: đoạn code đặt compensation qua `kitchenService.cancel`, và proxy trên trang kế tiếp cũng định nghĩa endpoint `cancel`; nhưng câu diễn giải ngay dưới listing lại nói compensation gửi tới channel `kitchenService.create`. Đọc cùng listing và proxy, endpoint `cancel` là đường bù trừ có chủ đích; không nên sao chép câu diễn giải sai thành thiết kế gửi lệnh hủy qua channel tạo Ticket.

Figure 4.12 chia Eventuate Tram Saga thành phần orchestration và participant. `SagaManager` tạo/quản lý instance, chạy definition, gửi command, nhận reply và lưu state; `SimpleSaga` là giao diện nền cho orchestrator; `SagaDefinition` mô tả các bước; `CommandEndpoint` mô tả message endpoint; phía participant có dispatcher và builder để định tuyến command đến handler. Framework này dựa trên khả năng transactional messaging của Eventuate Tram, nên sequence diagram là luồng gọi trong một framework cụ thể, không phải bằng chứng rằng mọi hệ thống tự có cùng bảo đảm.

Figures 4.13–4.14 lần lượt theo dõi lúc bắt đầu Saga và lúc một participant trả lời. Khi nhận reply, manager nạp Saga instance, lấy definition, chạy bước tiếp theo, nhờ state tạo command mới, gửi command qua Eventuate Tram và lưu state đã cập nhật. Trong sơ đồ khởi tạo, command đầu tiên được tạo/gửi trong quá trình `SagaManager.create(...)`, rồi Saga instance được lưu; vì vậy không nên diễn giải sơ đồ thành “lưu xong state rồi mới chắc chắn phát lệnh”. Framework nói nó dùng transactional messaging; triển khai thực tế vẫn cần xác minh transaction boundary và cách adapter bảo vệ state/message trước crash.

## Outbox giúp local write và message không lệch nhau

Một service thường phải ghi dữ liệu của mình và phát message về cùng thay đổi. Hai thao tác đó tạo **dual write**: nếu database commit nhưng publish thất bại, service khác không biết thay đổi; nếu event đi trước rồi database rollback, consumer lại xử lý một sự kiện không có thật.

**Transactional outbox** ghi cả thay đổi business và event cần phát vào cùng giao dịch cục bộ. Một relay sau đó gửi event từ outbox tới broker. Relay có thể gửi lại nếu không biết broker đã nhận message trước khi relay dừng, nên consumer vẫn phải idempotent và chống trùng. Outbox không tạo commit ACID giữa các database; nó làm đáng tin cậy ranh giới giữa một database và message của chính service đó. Xem [AWS Prescriptive Guidance về transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

AWS cũng mô tả Saga như chuỗi local transaction có nhánh tiếp tục hoặc bù trừ, đồng thời lưu ý độ khó debug và chi phí tăng khi số participant tăng. Đây là hướng dẫn của AWS; lựa chọn cụ thể còn phụ thuộc công nghệ và hợp đồng của hệ thống đang xây dựng. Xem [AWS Prescriptive Guidance về Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html).

## Saga không có isolation toàn cục

Trong ACID transaction, isolation giới hạn những trạng thái transaction khác có thể nhìn thấy khi chúng chạy đồng thời. Trong Saga, mỗi local transaction đã commit sẽ hiện ra trong database của service đó, dù toàn workflow chưa kết thúc. Hai Saga có thể đọc và thay đổi cùng dữ liệu ở giữa quy trình.

| Anomaly | Cách nó xảy ra trong nghiệp vụ | Hậu quả có thể thấy |
| --- | --- | --- |
| Lost update | Saga tạo đơn đọc `PENDING`; một Saga khác hủy đơn; bước cuối của Saga đầu ghi `APPROVED` dựa trên dữ liệu cũ | Đơn đã hủy lại được giao |
| Dirty read | Saga hủy đơn tăng credit khả dụng trước khi xác nhận giao hàng đã hủy; Saga tạo đơn khác dùng số credit tạm thời đó | Khách vượt hạn mức khi Saga hủy sau đó phải bù trừ |
| Fuzzy/nonrepeatable read | Hai bước của cùng Saga đọc cùng dữ liệu nhưng một Saga khác thay đổi dữ liệu ở giữa | Một quyết định dựa trên giá trị cũ, bước sau thấy giá trị mới |

Hai tình huống đầu cho thấy vì sao “mỗi bước đều có transaction cục bộ” chưa đủ. Bước cuối có thể ghi đè một quyết định mới hơn, còn một bước khác có thể dùng tạm thời một giá trị mà Saga trước đó sẽ phải thu hồi. Sách xem lost update và dirty read là hai anomaly phổ biến, khó xử lý nhất trong số này. Ở đây, “dirty read” chỉ một Saga đọc trạng thái trung gian mà Saga khác có thể bù trừ; dữ liệu đó đã được local transaction commit, nên không nhất thiết là database đọc một hàng chưa commit như định nghĩa isolation thông thường. Fuzzy read cũng làm các bước trong cùng một quy trình không còn dựa trên cùng một quan sát.

Tên anomaly ở đây mô tả rủi ro giữa nhiều Saga; nó không biến các database riêng thành một snapshot chung. Các chi tiết về mức isolation của database, MVCC và serializability thuộc [bài anomaly concurrency trong database](/vi/notes/database/isolation-levels-and-concurrency-anomalies/).

## Chọn countermeasure theo invariant cần giữ

Microservices Patterns tập hợp sáu cách xử lý tình trạng thiếu isolation và dẫn công trình của Frank và Zahle (1998) cho nhóm kỹ thuật này. Mỗi cách bảo vệ một kiểu rủi ro và có chi phí riêng:

| Cách làm | Cơ chế và ví dụ trong sách | Điều phải cân nhắc |
| --- | --- | --- |
| Semantic lock | Giao dịch tạo hoặc sửa record đánh dấu trạng thái như `APPROVAL_PENDING`. Lệnh cạnh tranh nhìn thấy record chưa hoàn tất; sau bước retriable thành công hoặc compensation, Saga chuyển trạng thái tiếp. | Đây là dấu hiệu ở tầng nghiệp vụ, không phải row lock được giữ qua nhiều service. Phải chọn cách trả lời lệnh cạnh tranh và có đường giải phóng trạng thái. |
| Commutative updates | Thiết kế phép cập nhật sao cho đổi thứ tự vẫn cho cùng kết quả. Sách dùng `debit()` và `credit()` của tài khoản: chúng giao hoán nếu bỏ qua kiểm tra overdraft; compensation có thể ghi một khoản đối ứng thay vì ghi đè số dư cũ. | Kiểm tra overdraft hoặc giới hạn nghiệp vụ có thể làm thứ tự trở nên quan trọng. Dùng phép cộng/trừ riêng chỉ an toàn nếu invariant vẫn được kiểm tra đúng. |
| Pessimistic view | Sắp lại Saga hủy đơn: hủy Order, hủy Delivery, rồi mới tăng credit khả dụng. Như vậy Saga tạo đơn khác không thể tiêu số credit được tạm hoàn trước khi giao hàng thật sự bị hủy. | Chuyển bước rủi ro về sau có thể làm nhánh hủy kéo dài; cần kiểm tra cách sắp lại có giữ được ý nghĩa nghiệp vụ và thời hạn phục vụ không. |
| Reread value | Ngay trước khi ghi, đọc lại giá trị và xác minh nó chưa đổi. Trong ví dụ, bước duyệt Order kiểm tra Order vẫn như lúc được tạo; nếu Saga khác đã hủy nó, Saga tạo đơn dừng và chạy compensation. | Đây là kiểu khóa lạc quan. Phải định nghĩa cách xử lý xung đột và việc có khởi động lại Saga hay không. |
| Version file | Lưu các operation đã đến cho một record để có thể phân xử thứ tự. Nếu `Cancel Authorization` đến trước `Authorize Card`, Accounting ghi nhận lệnh hủy; khi lệnh authorize đến sau, nó thấy lệnh đã bị hủy và bỏ qua. | Tên này trong sách chỉ sổ ghi operation cần để sắp thứ tự, không phải một file phiên bản phần mềm. Lịch sử cần được giữ và dọn theo quy tắc rõ ràng. |
| By value | Chọn cơ chế concurrency theo rủi ro của request: Saga có countermeasure cho yêu cầu rủi ro thấp; giao dịch phân tán cho yêu cầu rủi ro cao như khoản tiền lớn. Cách này cho phép cân bằng rủi ro nghiệp vụ, availability và scalability theo từng request. | Cần vận hành nhiều đường xử lý. Giao dịch phân tán chỉ là lựa chọn nếu các participant hỗ trợ cùng protocol và chấp nhận đặc tính blocking/failure của nó. |

Các ví dụ trong bảng cho thấy mỗi countermeasure xử lý một loại xung đột khác nhau. Chúng không tự tạo isolation toàn cục: Inventory vẫn phải bảo vệ số lượng thuộc về nó, Accounting phải phân xử các thao tác credit hoặc authorization, còn Order Service phải ngăn một lệnh duyệt ghi đè một lần hủy mới hơn. W138 nối semantic lock với cách hai request cạnh tranh được trả lời và cách các thành phần của Order Service phối hợp.

## Chọn phục hồi lùi hay phục hồi tiến

Khi một bước lỗi, **phục hồi lùi** (backward recovery) dùng các giao dịch bù để xử lý những thay đổi đã commit trước đó. **Phục hồi tiến** (forward recovery) tiếp tục từ bước lỗi bằng cách retry; điều đó đòi hỏi Saga lưu đủ thông tin để có thể chạy lại bước cần thiết. Quy trình có thể chọn một hướng hoặc kết hợp cả hai tùy nghiệp vụ. Với flow fulfillment của Newman, lỗi đóng gói xảy ra sau khi giữ hàng, thu tiền và cộng điểm; đội ngũ phải quyết định hủy quy trình hay cho đơn tiếp tục theo một nhánh như back order. Saga không tự chọn chính sách thay cho nghiệp vụ.

Figure 4-52 cho thấy một cách đi lùi: nhả reservation ở Warehouse, hoàn tiền qua Payment Gateway và thu hồi điểm ở Loyalty. Đây là những transaction bù mới; chúng tạo thêm lịch sử, không xóa được các commit đã xảy ra. Figure 4-53 sắp lại flow để chỉ cộng điểm sau khi hàng được gửi. Nếu đóng gói hoặc gửi thất bại, bước thưởng điểm chưa chạy nên không cần bù. Khi điều kiện nghiệp vụ cho phép, đưa bước dễ thất bại lên trước có thể giảm số compensation cần thực hiện.

Newman cũng nêu trường hợp nên đi tiếp thay vì hủy. Nếu hàng đã đóng gói nhưng hãng vận chuyển chưa có chỗ trên xe hôm nay, có thể retry việc dispatch; nếu tiếp tục thất bại thì cần người xử lý. Một Saga có thể dùng compensation cho một lỗi và retry cho lỗi khác.

## Nếu compensation thất bại thì Saga chưa hoàn tất

Hãy phân biệt **lỗi nghiệp vụ đã biết** với **lỗi hạ tầng có kết quả chưa rõ**. Payment trả `DECLINED` là kết quả nghiệp vụ. Timeout khi gọi Payment chỉ nói rằng caller chưa nhận được câu trả lời; giao dịch có thể chưa chạy, đã bị từ chối hoặc đã authorization rồi nhưng response bị mất.

| Tình huống | Điều ta biết | Bước an toàn tiếp theo |
| --- | --- | --- |
| Inventory xác nhận không đủ hàng | Reservation chưa được tạo | Từ chối đơn; không gửi lệnh giải phóng một reservation không tồn tại |
| Payment trả về `DECLINED` | Thanh toán bị từ chối | Chạy compensation để nhả reservation đã tạo |
| Payment request timeout | Chưa biết đã authorize hay chưa | Tra cứu cùng payment key hoặc retry idempotent theo hợp đồng; chưa bù trừ mù quáng |
| Release reservation timeout/lỗi tạm thời | Chưa biết hàng đã được nhả chưa | Giữ Saga ở `COMPENSATION_PENDING`, retry cùng reservation ID hoặc đọc trạng thái reservation |
| Release lỗi kéo dài hoặc trạng thái không thể tự xác định | Quy trình không thể tự kết thúc an toàn | Báo động và đối soát; ghi nhận thao tác sửa thay vì giả vờ rollback đã xong |

Một compensation thất bại không nhất thiết làm hỏng đơn vĩnh viễn, nhưng nó làm quy trình còn mở. Ghi lại trạng thái, số lần thử, lỗi gần nhất và thời gian bắt đầu; đặt giới hạn retry, chính sách backoff, cảnh báo và đường sửa thủ công. Nếu hệ thống dùng thời hạn reservation, đó có thể là lớp bảo vệ bổ sung, nhưng vẫn cần xác nhận đã giải phóng trước khi tuyên bố nghiệp vụ hoàn tất.

Cuối cùng, thiết kế terminal state theo invariant. `APPROVED` chỉ khi payment đã xác nhận và reservation còn hiệu lực. `REJECTED` chỉ sau khi điều kiện từ chối và cleanup đã đạt trạng thái được nghiệp vụ chấp nhận. Nếu business cho phép trả lời khách trước khi cleanup xong, hãy thể hiện riêng `REJECTED_CLEANUP_PENDING`; đừng dùng một nhãn khiến người đọc tưởng hàng đã được trả lại kho.

## Nhìn lại một Saga từ đầu đến cuối

Chương 4 đưa ta qua bốn quyết định nối tiếp nhau. Trước hết, mỗi service chỉ commit dữ liệu mình sở hữu; message phối hợp các lần commit đó. Kế đến, ta chọn ai giữ luồng: choreography để event kích hoạt participant, hoặc orchestration để state machine gửi command và chờ reply. Sau đó ta định nghĩa compensation cho những thay đổi đã commit nhưng cần đưa nghiệp vụ về một kết quả chấp nhận được. Cuối cùng, ta xử lý isolation vì nhiều Saga vẫn có thể cùng nhìn và sửa dữ liệu giữa chừng.

Các quyết định này thuộc những lớp khác nhau. `CreateOrderSaga` chọn bước kế tiếp; participant handler chỉ định tuyến command tới service; `OrderService` hay `KitchenService` thực thi quy tắc và thay đổi dữ liệu của mình. Một framework có thể wire các lớp và lưu state giúp ta giảm code điều phối, nhưng nó không chọn hộ invariant, cách giải quyết xung đột, hay ý nghĩa của compensation.

Đây cũng là cái giá cần nhìn thẳng: transaction management trong kiến trúc microservice phức tạp hơn khi nhiều service cùng tham gia một nghiệp vụ. Saga đổi một transaction phân tán lấy nhiều local transaction, message bất đồng bộ, trạng thái trung gian có thể nhìn thấy và các đường compensation cần vận hành. Vì vậy, trước khi triển khai, hãy viết được luồng thành câu: **service nào commit gì, message nào mở bước kế tiếp, lỗi nào có kết quả đã biết, compensation nào chạy, và invariant nào vẫn được bảo vệ trong lúc chờ**.

## Tự kiểm tra

1. Một reservation đã commit, payment bị từ chối. Vì sao không thể chỉ gọi `ROLLBACK` từ Order Service?
2. Payment request timeout. Có thể kết luận payment bị từ chối và nhả hàng ngay không?
3. Service đã bắn event sau khi ghi database. Process chết giữa hai thao tác thì vấn đề gì xuất hiện, và outbox xử lý phần nào?
4. Trong FTGO, Accounting đã nhận `TicketCreated` nhưng chưa nhận `ConsumerVerified`. Nó có nên authorize thẻ chưa? Event nào giúp nối phản hồi với đơn và Ticket?
5. Vì sao orchestrator trong `Order Service` vẫn gửi `Approve Order` tới participant của chính service đó thay vì tự sửa Order?
6. Khi nào choreography hợp hơn, khi nào orchestration làm luồng rõ hơn?
7. Order đã ở `COMPENSATION_PENDING`. Có thể báo người dùng rằng tồn kho đã hoàn toàn khả dụng không?
8. Compensation có xóa lịch sử của giao dịch đã commit hoặc bảo đảm mọi side effect quay lại như cũ không?

**Gợi ý trả lời:**

1. Không. Reservation là một giao dịch riêng đã commit trong database của Inventory; Order không có transaction chung để thu hồi nó. Cần một command bù trừ để Inventory giải phóng reservation.
2. Không. Timeout là kết quả chưa biết; Payment có thể đã authorization. Tra cứu hoặc retry cùng idempotency key trước khi quyết định compensation để tránh vừa thu tiền vừa giải phóng hàng.
3. Consumer có thể không nhận event dù thay đổi business đã commit. Outbox lưu event trong cùng transaction với dữ liệu local, rồi relay phát lại; consumer vẫn cần idempotency vì message có thể lặp.
4. Chưa. Ví dụ yêu cầu Accounting nhận cả `TicketCreated` và `ConsumerVerified` trước khi authorize; thứ tự hai event này không phải điều kiện để đổi ý nghĩa nghiệp vụ. `orderId` là correlation ID để Order tìm Order và Kitchen tìm Ticket, chứ không phải bằng chứng chống message trùng.
5. Để Order được xử lý qua cùng participant boundary và quy tắc của `Order Service`; orchestrator chịu trách nhiệm chọn bước, không đi vòng qua service để tự sửa dữ liệu thuộc service đó.
6. Choreography hợp với ít participant và luồng sự kiện phẳng; orchestration có lợi khi nhiều nhánh và trình tự cần được nhìn trong một state machine. Hãy cân cả khả năng truy vết, dependency và trách nhiệm sở hữu flow.
7. Chưa thể kết luận. State đó nói Saga chưa xác nhận cleanup; chỉ sau khi Inventory xác nhận reservation đã nhả hoặc có trạng thái nghiệp vụ rõ ràng khác mới được thông báo theo hợp đồng.
8. Không. Giao dịch gốc đã commit và có thể đã được service khác hoặc người dùng quan sát. Compensation là giao dịch mới nhằm đưa trạng thái nghiệp vụ tới kết quả được chấp nhận; nó không xóa audit log, thông báo đã gửi hay phí đã phát sinh. Side effect không thể thu hồi có thể cần hành động mới, yêu cầu trả hàng hoặc xử lý thủ công.

## Đọc tiếp

- [ACID và giao dịch cục bộ](/vi/notes/database/acid/) để phân biệt atomicity/isolation trong một database với mục tiêu của Saga.
- [Giao thức giao dịch phân tán](/vi/notes/database/distributed-transaction-protocols/) để hiểu prepare, coordinator và tình trạng in-doubt của 2PC.
- [Isolation levels và concurrency anomalies](/vi/notes/database/isolation-levels-and-concurrency-anomalies/) để học sâu về dirty read, lost update và serializability ở database.
- [Service discovery, proxy và sidecar](/vi/notes/system-design/service-discovery-proxies-and-sidecars/) để nối giao tiếp service, endpoint và lỗi mạng với Saga.
- [Idempotency và cập nhật đồng thời trong API](/vi/notes/go/api-idempotency-and-concurrent-updates/) để thiết kế request có thể gửi lại an toàn.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, Chương 4 “Integration”, PDF vật lý tr.59–66 và 75–82: lựa chọn contract/tích hợp, đối chiếu orchestration với choreography, và mô hình service như state machine. Đây là bối cảnh phối hợp ở mức tổng quan; state machine bền vững, compensation và cơ chế phục hồi Saga vẫn dựa chủ yếu trên *Microservices Patterns*, Chương 4, tr.140–175.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chương 4, PDF vật lý tr.206–223: hình 4-46/4-47 về transaction boundary; cơ chế, failure mode và chi phí 2PC; khuyến nghị giữ invariant trong một boundary khi decomposition; nguồn gốc LLT của Saga, flow fulfillment ở hình 4-50/4-51, semantic rollback và sắp lại bước ở hình 4-52/4-53, orchestration, choreography, BPM tools, correlation ID, theo dõi trạng thái và lựa chọn điều phối theo ranh giới team ở hình 4-54/4-55 và tr.222. Tr.222–223 kết lại chương bằng lập luận về Saga so với distributed transaction và cách decomposition tăng dần theo các seam. Footnote 12 giới thiệu nested Saga ngoài phạm vi; footnote 13 dẫn Pat Helland; footnote 14 làm rõ Building Microservices và Enterprise Integration Patterns được gợi ý để đọc sâu orchestration/choreography, không phải tài liệu mô tả Saga cụ thể.
- Pat Helland, “Life Beyond Distributed Transactions,” *ACM Queue* 14, no. 5, được Newman dẫn ở footnote 13 để minh họa nguy cơ commit bị đình trệ và availability giảm khi hệ thống phải chờ mọi mắt xích.
- *Microservices Patterns*, Chương 4, physical PDF pp.140–175: pp.140–147 giới thiệu ranh giới transaction xuyên service, X/Open DTP/XA và yêu cầu tương thích, đánh đổi availability của 2PC, Saga ACD, sáu local transaction trong FTGO Create Order Saga, Table 4.1 về compensation và phần mở đầu choreography/orchestration. Pp.148–155 theo cùng ví dụ qua event choreography và command/reply orchestration, correlation ID, state machine, yêu cầu transactional messaging và trade-off của hai cách điều phối. Các trang sau triển khai compensation, thiếu isolation, countermeasure, recovery và framework; nội dung được đối chiếu theo từng work order.
- *Microservices Patterns*, Chương 5, physical PDF pp.184–189: aggregate là ranh giới invariant; quy tắc mỗi transaction cập nhật một aggregate, Figure 5.7 áp dụng quy tắc đó cho từng bước Saga, cùng đánh đổi khi aggregate lớn hoặc một transaction RDBMS cập nhật nhiều aggregate. Chi tiết root, tham chiếu ID và granularity được giải thích ở bài Go về aggregate; block này chỉ dùng phần cần thiết để làm rõ phạm vi của local transaction trong Saga.
- Huseyin Babal, *gRPC Microservices in Go*, Chương 2, PDF pp.35–39: ranh giới transaction giữa monolith và các service; 2PC; choreography/orchestration; ba cách client nhận kết quả Saga; `reply_to` và correlation ID; compensation qua ví dụ Order–Payment–Shipping. Bài dùng đây làm ví dụ giải thích, không coi đó là bảo đảm atomicity xuyên service.
- *Designing Data-Intensive Applications*, 2nd Edition, Chương 8, physical PDF pp.301–368: bài dùng phần ACID/local transaction, ranh giới 2PC/XA, coordinator failure và xử lý message idempotent để đặt Saga vào đúng phạm vi. Các chi tiết transaction protocol và isolation của database được dẫn sang notes Database chuyên biệt.
- [AWS Prescriptive Guidance: Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html) và [Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), đối chiếu ngày 02/11/2026 cho compensation/forward recovery, choreography/orchestration, dual write và message trùng.

Ví dụ Order–Inventory–Payment trong bài là tình huống giảng giải, không phải một giao thức cụ thể. Code Java/Eventuate Tram trong sách được tóm tắt theo trách nhiệm thành phần; bài không đưa listing cũ thành cấu hình production hay chỉ định framework cho mọi hệ thống.
