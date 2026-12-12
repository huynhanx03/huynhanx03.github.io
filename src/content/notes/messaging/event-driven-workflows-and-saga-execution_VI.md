---
title: "Workflow event-driven và Saga: choreography, orchestration, bù trừ"
category: "Messaging"
tags: ["messaging", "event-driven", "workflow", "saga", "orchestration", "choreography"]
description: "Theo dõi cách nhiều service phối hợp thành một workflow: ai quyết định bước tiếp theo, cách nhìn thấy trạng thái đang dở, và cách xử lý khi một bước hoặc hành động bù trừ thất bại."
updated: 2026-11-03
translationKey: "messaging/event-driven-workflows-and-saga-execution"
draft: false
---

Một đơn hàng có thể đi qua nhiều service: giữ hàng, xác nhận thanh toán, tạo lệnh giao và gửi thông báo. Mỗi service chỉ sở hữu một phần công việc. Nhưng người mua lại nhìn thấy một quy trình duy nhất: đơn đã xong, đang chờ hay cần xử lý?

Nếu một bước thất bại sau khi những bước trước đã ghi dữ liệu, hệ thống cần biết ai chọn việc tiếp theo, trạng thái nào đã được xác nhận, và có thể làm gì để đưa quy trình về trạng thái nghiệp vụ chấp nhận được. Ta sẽ lần lượt xem hai cách điều phối workflow — **choreography** và **orchestration** — rồi dùng một Saga đặt hàng để thấy bù trừ, giám sát và phục hồi gắn với nhau thế nào.

## 1. Workflow là một quy trình nghiệp vụ qua nhiều service

Một **workflow** là tập hợp hành động tạo nên một quy trình, có thể có nhánh rẽ và hành động bù trừ. Mỗi microservice chỉ xử lý một phần trong bounded context của nó; các service phối hợp để hoàn thành mục tiêu rộng hơn.

Khi thiết kế workflow, ba câu hỏi xuất hiện cùng lúc:

1. Service liên quan với nhau ra sao, và ta đổi thứ tự hoặc thêm bước thế nào?
2. Làm sao biết một yêu cầu đã hoàn tất, đang mắc kẹt hay thất bại ở đâu?
3. Nếu nhiều service đã commit phần việc riêng rồi một bước cuối thất bại, ta xử lý các phần đã làm thế nào?

Đây không chỉ là sơ đồ message. Một workflow cần hợp đồng về bước kế tiếp, trạng thái tiến trình, kết quả cuối và cách xử lý việc đã commit.

## 2. Choreography để mỗi service phản ứng với event

Trong **choreography**, service nhận event, làm phần việc của mình rồi phát event tiếp theo. Không có một coordinator trung tâm ra lệnh cho từng bước. Producer phát thông tin nghiệp vụ mà nó sở hữu; nó không cần biết service nào sẽ tiêu thụ event hay consumer sẽ dùng nó ra sao.

Điều đó giảm phụ thuộc trực tiếp giữa các team: consumer mới có thể tham gia mà producer không cần gọi API của consumer. Nhưng workflow được tạo nên từ mối quan hệ giữa các producer và consumer. Vì thế, hiểu toàn bộ luồng có thể khó hơn khi số service và nhánh tăng lên.

## 3. Một workflow đơn giản có thể tự hình thành từ event

Giả sử service A phát `OrderAccepted`; service B nhận event rồi phát `PaymentAuthorized`; service C nhận event đó rồi tạo kết quả giao hàng. Ở ví dụ đơn giản, output của C có thể biểu thị workflow đã hoàn thành.

```mermaid
flowchart LR
  A["Service A"] -->|event stream 1| B["Service B"] -->|event stream 2| C["Service C"] --> Done["Output"]
```

Không có service nào ở giữa bảo B phải chạy rồi mới gọi C. B và C tiến triển bằng cách tiêu thụ dữ liệu đã công bố. Cách này hợp với các bước độc lập, ít nhánh và những workflow mà team muốn các event được dùng lại cho mục đích khác.

## 4. Đổi thứ tự bước có thể làm nhiều consumer bị ảnh hưởng

Nếu nghiệp vụ đổi thứ tự thành A → C → B, ta không chỉ di chuyển một mũi tên. C và B phải đổi event stream mà chúng tiêu thụ; schema trên stream có thể không còn phù hợp. Consumer khác đang đọc stream đó cũng có thể bị ảnh hưởng dù chúng không tham gia thay đổi nghiệp vụ.

Trước khi đổi topology, cần xử lý các event đã được phát theo luồng cũ. Nếu một số event đã chạy qua A và B nhưng chưa qua C, một phần workflow có thể bị xử lý hai lần, bỏ sót hoặc để lại trạng thái không nhất quán. Khi thay schema, phải quyết định dữ liệu cũ sẽ được chuyển đổi, giữ nguyên hay thay bằng stream mới.

Choreography thường dễ thêm bước ở cuối hơn chèn bước vào giữa. Khi thay đổi thường xuyên hoặc logic nằm rải qua nhiều service, việc sửa thứ tự có thể đòi hỏi sửa nhiều consumer cùng lúc.

## 5. Muốn quan sát choreography phải chọn phần cần nhìn

Không có một nơi tự động biết trạng thái của cả workflow. Để theo dõi đơn hàng, một view có thể tiêu thụ vài event công khai như thanh toán, fulfillment và thông báo giao hàng rồi dựng trạng thái hiện tại. Để theo dõi mọi xử lý nội bộ, có thể cần ghép hàng chục stream — tốn công hơn và dễ bị ảnh hưởng khi workflow thay đổi.

Trước tiên hãy hỏi ai cần quan sát và họ cần trả lời câu gì. Khách có thể chỉ cần biết “đã thanh toán”, “đang giao” hay “đã giao”; đội vận hành có thể cần biết event nào bị kẹt và consumer nào đang chậm. Không phải mọi bước nội bộ đều cần đưa vào một màn hình trạng thái dùng chung.

Một trạng thái workflow được dựng từ nhiều stream là một projection. Nó phải được cập nhật, kiểm tra độ trễ và sửa khi bỏ lỡ event. Bài [replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) giải thích cách khôi phục projection từ lịch sử.

## 6. Orchestration đặt quyết định luồng vào một orchestrator

Trong **orchestration**, một service gọi là **orchestrator** giữ logic workflow. Nó theo dõi bước nào đã xong, đang chạy hay chưa bắt đầu; gửi command cho worker; nhận kết quả rồi quyết định bước tiếp theo.

```mermaid
flowchart LR
  Input["Input event"] --> O["Orchestrator"]
  O -->|command| A["Worker A"]
  A -->|result| O
  O -->|command| B["Worker B"]
  B -->|result| O
  O --> Output["Workflow result"]
```

Worker vẫn sở hữu quy tắc nghiệp vụ của mình. Orchestrator có thể biết thanh toán đã thành công hay thất bại, nhưng không nên quyết định từng bước nội bộ của Payment Service. Nếu Payment cần thử lại kết nối ba lần, chính Payment Service quản lý những lần thử đó rồi trả về một kết quả nghiệp vụ rõ ràng.

## 7. Trạng thái orchestrator cho biết mỗi yêu cầu đang ở bước nào

Một orchestrator có thể lưu kết quả của từng worker theo **ID yêu cầu đầu vào**. Bảng dưới mô phỏng ví dụ trong sách; `Dispatched` nghĩa là lệnh đã được gửi nhưng chưa có kết quả cuối.

| Input event ID | Service A | Service B | Service C | Trạng thái workflow |
| ---: | --- | --- | --- | --- |
| 100 | Có kết quả | Có kết quả | Có kết quả | Done |
| 101 | Có kết quả | Có kết quả | Đã gửi lệnh | Processing |
| 102 | Đã gửi lệnh | Chưa chạy | Chưa chạy | Processing |

Từ state này, orchestrator biết yêu cầu 100 hoàn tất, 101 đang chờ C và 102 mới bắt đầu ở A. Nó có thể chọn bước kế tiếp hoặc tạo output cuối khi đủ kết quả.

Trạng thái cần gắn với identity bền vững của workflow và các bước. Chỉ giữ một biến trong bộ nhớ của process không đủ để khôi phục sau khi process dừng; chi tiết lưu state, resume và cạnh tranh được nối với bài [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/).

## 8. Chọn event-driven hay direct call theo failure mode

Orchestration có thể điều khiển worker qua command/reply trên event stream, hoặc gọi API trực tiếp theo request/response.

| Cách gọi worker | Điểm mạnh | Chi phí và điều phải xử lý |
| --- | --- | --- |
| Event-driven | Broker có thể giữ event cho consumer đọc lại trong thời hạn retention/durability đã cấu hình; hai phía ít phụ thuộc vào việc service kia đang chạy đúng lúc; event có thể được consumer khác dùng | Thêm bước ghi/đọc nên thường tăng latency và chi phí vận hành; cần theo dõi lag, identity, timeout và retry |
| Direct call | Đường đi ngắn, thường trả lời nhanh hơn khi các dependency đáp ứng SLA | Orchestrator chờ response; phải xử lý timeout, lỗi kết nối và trạng thái chưa rõ nếu response mất |

Hai cách có thể cùng xuất hiện trong một workflow. Chẳng hạn các bước nội bộ đi qua broker, còn một API cũ được gọi trực tiếp. Mỗi ranh giới cần có quy tắc lỗi riêng; đừng giả định một retry event và một retry HTTP có cùng hành vi.

Cuốn sách cũng nêu direct-call orchestration như một lựa chọn có thể hợp với Function-as-a-Service. Đây là một cân nhắc triển khai của cùng workflow, không làm thay đổi trade-off giữa đường gọi đồng bộ và event stream.

## 9. Orchestrator giúp thay đổi luồng tập trung nhưng tạo phụ thuộc rõ hơn

Khi logic workflow nằm trong orchestrator, ta có một nơi để thay thứ tự bước và xử lý kết quả. Nếu state của mỗi yêu cầu được lưu, nhiều thay đổi có thể triển khai mà không phải dừng mọi workflow đang chạy.

Đổi lại, orchestrator phải biết các worker và hợp đồng command/reply của chúng. Đây là coupling có chủ đích để điều phối; nó không giống việc để mọi worker gọi lẫn nhau theo chuỗi không nhìn thấy. Cần thiết kế thay đổi sao cho state cũ còn được hiểu: workflow đã bắt đầu bằng phiên bản logic trước đó không nhất thiết có thể nhảy sang bước mới một cách an toàn.

## 10. Đừng biến orchestrator thành service làm thay nghiệp vụ

Orchestrator nên quyết định **bước nào chạy tiếp**, không nên tự thực hiện công việc của participant. Một anti-pattern là một “God service” gửi các lệnh quá nhỏ cho nhiều worker rất yếu, khiến logic nghiệp vụ bị chia giữa orchestrator và worker.

Ví dụ, orchestrator có thể chọn “yêu cầu Payment xác nhận khoản thanh toán”, nhưng Payment phải giữ quy tắc chấp nhận, giới hạn thử lại và trạng thái giao dịch của nó. Inventory phải tự bảo vệ số lượng hàng. Ranh giới này giúp mỗi service tiếp tục sở hữu dữ liệu và bất biến của mình.

## 11. Quan sát orchestration từ state và kết quả của workflow

Vì orchestrator vật chất hóa state của các bước, người vận hành có thể tra cứu một `orderId` để biết service nào đã trả kết quả, lệnh nào đang chờ và lỗi xuất hiện ở đâu. Bài toán “quy trình đang mắc ở đâu?” trở thành truy vấn state thay vì phải đoán từ nhiều stream.

Trong thực tế, state phải đi cùng thời điểm bắt đầu, bước hiện tại, lần thử gần nhất và kết quả cuối. Có thể đo số workflow đang chờ theo bước, thời gian ở mỗi trạng thái, số lần timeout và số compensation chưa hoàn tất. Đây là cách bổ sung vận hành; cuốn sách tập trung vào khả năng materialize và quan sát tiến trình, không quy định một bộ metric duy nhất.

## 12. Saga là phối hợp các giao dịch cục bộ và hành động bù trừ

Một giao dịch phân tán trải qua nhiều service. Mỗi participant xử lý phần việc thuộc dữ liệu của nó; nếu quy trình phải hủy, cùng service đó cần sở hữu cả logic thực hiện lẫn logic đảo ngược hoặc bù lại phần đã làm. Trong hệ event-driven, kiểu phối hợp này thường được gọi là **Saga**.

Các bước và hành động bù trừ cần chịu được việc chạy lại khi có lỗi tạm thời. Khi một quy trình đơn giản hơn đáp ứng yêu cầu, tránh thêm distributed transaction vì coordination, rollback và lỗi mạng làm tăng rủi ro lẫn độ phức tạp. Nhưng một Saga không tự biến nhiều database thành một transaction ACID chung: từng giao dịch cục bộ có thể đã commit và trạng thái trung gian có thể được nhìn thấy. Bài [Saga: bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) đi sâu hơn vào compensation, bất biến và ranh giới đó.

## 13. Choreographed Saga phát event để đi tiếp hoặc quay lại

Trong choreography, các service nối tiếp nhau bằng event. Nếu A, B và C lần lượt hoàn tất, C có thể phát output thành công. Nếu C trả về một thất bại nghiệp vụ đã biết và chính sách yêu cầu kết thúc workflow, Saga chạy hành động bù trừ cho các bước đã commit; với chuỗi đơn giản này là B rồi A. Lỗi kỹ thuật tạm thời có thể cần retry hoặc phục hồi tiến về phía trước; nếu kết quả chưa rõ, hãy xác định trạng thái bước đó trước khi quyết định bù trừ.

Điều này giữ flow phân tán nhưng làm việc rollback phức tạp hơn. Mỗi service phải biết cách bù phần mình; khi sửa thứ tự workflow, cả đường tiến và đường bù trừ đều cần được xem lại. Cách này phù hợp hơn với transaction ngắn, ít participant, thứ tự ổn định và ít khả năng phải đổi.

## 14. Kết quả cuối của choreography có thể nằm ở nhiều stream

Trong ví dụ của sách, trạng thái thành công được phát bởi C, còn trạng thái thất bại sau rollback lại được phát bởi A. Người tiêu thụ muốn biết kết quả cuối phải đọc cả hai stream. Nhưng nếu chỉ đọc kết quả cuối, họ vẫn chưa biết workflow đang chạy hay đã kẹt.

Muốn thấy tiến trình cần dựng state từ các stream liên quan hoặc để participant cung cấp trạng thái qua API. Cũng cần tôn trọng **single-writer principle**: không cho nhiều service cùng ghi một output stream để tiện gộp kết quả. Choreography có thể độc lập ở đường xử lý, nhưng quan sát end-to-end vẫn cần một thiết kế riêng.

## 15. Orchestrated Saga tập trung state và lệnh bù trừ

Với orchestrated Saga, orchestrator lưu bước đã hoàn tất và lệnh bù trừ tương ứng. Khi worker trả lỗi, timeout hoặc có yêu cầu hủy từ người vận hành, orchestrator chọn những bước nào phải bù và theo thứ tự nào.

Worker vẫn chịu trách nhiệm retry nội bộ, xử lý lỗi riêng và giữ state cục bộ nhất quán sau compensation. Orchestrator ra lệnh bù trừ và chờ xác nhận; nó không thể khẳng định rollback thành công chỉ vì đã gửi command. Nếu bước bù trừ thất bại, workflow còn mở cho tới khi retry hoặc đối soát hoàn tất.

Orchestration thường giúp thấy dependency và trạng thái rõ hơn, đổi flow tại một nơi dễ hơn, nhưng thêm chi phí vận hành cho state và service điều phối. Cần triển khai state có thể phục hồi; một process điều phối duy nhất nhưng không lưu tiến trình bền vững vẫn có thể làm workflow mắc kẹt khi process dừng.

## 16. Timeout, retry và compensation là các quyết định khác nhau

Nếu Payment trả `DECLINED`, đó là kết quả nghiệp vụ đã biết. Nếu lời gọi Payment timeout, ta chỉ biết chưa nhận được response: Payment có thể chưa xử lý, đã từ chối hoặc đã chấp nhận rồi nhưng response bị mất.

Không nên coi hai trường hợp này như nhau. Worker xử lý retry request theo chính sách của nó; orchestrator quyết định tiếp tục workflow hay bù các bước trước sau khi có kết quả đủ rõ. Với response chưa rõ, có thể cần tra cứu trạng thái hoặc gửi lại cùng một operation identity theo hợp đồng idempotency. Bài Saga chuyên sâu giải thích cách phân biệt `PaymentUnknown`, lỗi đã biết và compensation đang chờ.

## 17. Compensation có thể là cách sửa nghiệp vụ sau sự cố

Không phải workflow nào cũng cần hủy sạch mọi việc như thể chưa từng xảy ra. Hãy xét cửa hàng đã xác nhận thanh toán nhưng phát hiện số lượng hàng không đủ vì nhiều giao dịch đồng thời.

Một lựa chọn là hoàn tiền và báo đơn bị hủy. Lựa chọn khác có thể hợp lý hơn cho khách: đặt thêm hàng, báo thời gian chờ, tặng mã giảm giá hoặc cho khách tự chọn hủy hay chờ. Đây là hành động **compensation** theo chính sách nghiệp vụ, không phải lúc nào cũng là thao tác kỹ thuật đảo ngược dữ liệu. Một số tình huống không có cách bù phù hợp; trước khi thiết kế Saga, cần hỏi nghiệp vụ kết quả nào được chấp nhận.

## 18. Chọn pattern theo độ phức tạp và khả năng thay đổi

| Tình huống | Choreography | Orchestration |
| --- | --- | --- |
| Ít bước, ít nhánh, service tương đối độc lập | Thường dễ giữ các team tách rời | Có thể thêm coordinator không cần thiết |
| Workflow dài, nhiều nhánh hoặc hay đổi thứ tự | Quan hệ và monitoring khó theo dõi; nhiều service có thể phải sửa | Một nơi điều khiển giúp thể hiện state và nhánh rõ hơn |
| Cần biết một đơn đang ở bước nào | Phải ghép event vào projection theo nhu cầu | Có thể đọc state đã materialize từ orchestrator |
| Participant cần tự retry theo chuyên môn của nó | Service tự xử lý như trước | Worker vẫn tự retry; orchestrator chỉ chờ kết quả nghiệp vụ |

Không có lựa chọn đúng cho mọi quy trình. Choreography giảm điều phối trực tiếp nhưng làm quan hệ workflow khó nhìn khi phình lớn; orchestration tăng khả năng quan sát và đổi flow nhưng tạo dependency vào coordinator và state của nó. Chọn theo số participant, độ ổn định của thứ tự, mức cần quan sát và ai sở hữu quy tắc nghiệp vụ.

## 19. Ví dụ: bù trừ một đơn hàng sau khi giao hàng thất bại

Giả sử đơn `O-701` có Saga ID `S-701`. Orchestrator yêu cầu giữ hàng, rồi xác nhận thanh toán. Sau đó Shipping Service báo không thể tạo lệnh giao vì địa chỉ không phục vụ được.

| Bước | Message/owner | Kết quả được ghi nhận |
| --- | --- | --- |
| 1 | `OrderSubmitted`, `sagaId=S-701` | Orchestrator tạo state `RUNNING` |
| 2 | Inventory xử lý `ReserveInventory`, operation `S-701:reserve` | `InventoryReserved`, reservation `R-701` |
| 3 | Payment xử lý `AuthorizePayment`, operation `S-701:authorize` | `PaymentAuthorized` |
| 4 | Shipping xử lý `CreateShipment`, operation `S-701:ship` | `ShippingRejected` — kết quả nghiệp vụ đã biết |
| 5 | Orchestrator gửi `VoidPayment`, rồi `ReleaseReservation` | Chỉ đóng Saga khi participant xác nhận bù trừ |

Đổi một điều kiện: Shipping timeout sau khi có thể đã tạo lệnh giao. Không gửi lệnh hủy thanh toán ngay như thể chắc chắn shipment chưa tồn tại. Tra cứu hoặc retry cùng operation identity; nếu shipment đã tạo, tiếp tục luồng giao; nếu xác nhận chưa tạo, mới bù trừ thanh toán và reservation. Khi chưa biết kết quả, giữ state `SHIPPING_UNKNOWN` thay vì đóng Saga.

Nếu `VoidPayment` timeout, state phải là `COMPENSATION_PENDING`, không phải `CANCELLED`. Orchestrator tra cứu hoặc retry **cùng operation identity** theo hợp đồng của Payment. Nếu compensation tiếp tục thất bại, cần cảnh báo và đối soát thay vì giả định đã hoàn tiền. Đây là ví dụ minh họa; tên event và state cần khớp hợp đồng thật của từng service.

## 20. Tự kiểm tra: consumer chạy lại một bước cần giữ ID nào?

Một worker đã giữ hàng nhưng response bị mất. Orchestrator khởi động lại và cần phát lại command. Identity nào giúp worker nhận ra đây là lần giao lại cùng bước, không phải một yêu cầu giữ thêm lần nữa?

**Lời giải:** Dùng cùng `sagaId` để nhận ra tiến trình, cùng `orderId` để biết thực thể nghiệp vụ, và một `operationId`/`commandId` ổn định cho chính bước giữ hàng; retry không được tạo identity mới. Worker lưu kết quả theo identity đó để trả lại kết quả đã có hoặc tiếp tục an toàn. `eventId` nhận diện một message cụ thể, còn operation identity nhận diện hiệu ứng nghiệp vụ cần khử trùng lặp — chúng có thể liên quan nhưng không nên mặc định là cùng một giá trị. Xem thêm [inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) và [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/).

## Tóm lại: state làm workflow có thể được hiểu và phục hồi

Choreography để service phản ứng với event; orchestration giữ quyết định luồng và trạng thái tại một coordinator. Saga bổ sung bước bù trừ khi các giao dịch cục bộ đã commit nhưng toàn workflow không thể hoàn tất. Chọn cách phối hợp theo độ phức tạp, nhu cầu quan sát và khả năng thay đổi; giữ nghiệp vụ trong participant, lưu identity/state đủ để retry, và không coi command đã gửi là bằng chứng compensation đã xong.

## Nguồn đọc và phạm vi

- *Building Event-Driven Microservices*, chương 8, “Building Workflows with Microservices”, PDF tr. 153–168. W187 tập trung vào choreography, orchestration, quan sát và thay đổi workflow, Saga và compensation; đã đối chiếu Hình 8-1–8-9 và Bảng 8-1.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, mục 5.2.5 và 5.5, PDF pp.189–190, 203, 212: phối hợp Saga qua các giao dịch cục bộ, trạng thái workflow và phục hồi.
- [AWS Prescriptive Guidance: Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html): hai cách điều phối và vai trò của continuation/compensation.
- [Saga: bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/): ranh giới giao dịch cục bộ, compensation và business invariant.
- [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/): trạng thái bền vững, retry identity, timeout và phục hồi.
- [Inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/): identity và xử lý message lặp.
- [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/): dựng view quan sát từ lịch sử event.
