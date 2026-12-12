---
title: "Saga khi có concurrency và crash"
category: "System Design"
tags: ["system-design", "saga", "concurrency", "recovery", "idempotency", "reservation"]
description: "Theo dõi hai Saga tranh món hàng cuối, rồi lần theo từng điểm crash để thiết kế reservation, retry identity, outbox và trạng thái phục hồi không làm hỏng invariant."
updated: 2026-11-28
translationKey: "system-design/saga-concurrency-and-recovery"
draft: false
---

Kho hàng chỉ còn một chiếc máy ảnh. Gần như cùng lúc, hai khách tạo đơn. Cả hai yêu cầu giữ chiếc máy đó; một lát sau, service giữ hàng đã commit nhưng orchestrator chưa nhận được phản hồi thì process bị dừng. Khi hệ thống chạy lại, nó phải biết đơn nào giữ hàng, lệnh nào đã chạy và liệu có thể gửi lại hay không.

Đây là hai vấn đề khác nhau nhưng thường xuất hiện cùng nhau: **concurrency** quyết định ai được phép thay đổi dữ liệu đang tranh chấp; **recovery** quyết định làm sao tiếp tục khi một thành phần dừng giữa các bước. Bài này đi sâu vào hai vấn đề ấy qua một reservation cụ thể. Bài [Saga: bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) giải thích mô hình Saga, compensation, orchestration và choreography.

## Hai Saga cùng nhìn thấy món hàng cuối

Giả sử SKU `CAM-1` còn một chiếc, tức `available = 1`. Saga của đơn `O-41` và `O-42` cùng đọc giá trị đó trước khi ghi. Cách làm “đọc còn hàng rồi trừ một” không an toàn nếu mỗi request tách phần đọc và phần ghi thành các thao tác không được database phối hợp nguyên tử:

| Thời điểm | Saga O-41 | Saga O-42 | Số lượng nhìn thấy |
| --- | --- | --- | ---: |
| 1 | Đọc số lượng |  | 1 |
| 2 |  | Đọc số lượng | 1 |
| 3 | Ghi reservation cho O-41 |  | 1 chiếc đã được hứa |
| 4 |  | Ghi reservation cho O-42 | 2 lời hứa cho 1 chiếc |

Lỗi ở đây không nằm ở Saga đã đi qua nhiều service. Nó nằm ngay trong thao tác cục bộ của Inventory: điều kiện “còn đủ hàng” và thay đổi số lượng chưa được bảo vệ như một quyết định nguyên tử. Trước khi nói về timeout hay compensation, service sở hữu kho phải bảo vệ invariant cục bộ: **số hàng đã giữ và đã bán không được vượt quá số hàng có thể phân bổ**.

## Đặt điều kiện và thay đổi tồn kho trong cùng thao tác cục bộ

Với một SKU trong PostgreSQL, có thể biểu diễn phần quyết định bằng một cập nhật có điều kiện:

~~~sql
UPDATE inventory
SET available = available - :quantity
WHERE sku = :sku
  AND available >= :quantity;
~~~

Service kiểm tra số dòng được cập nhật. Một dòng có nghĩa là thao tác giữ số lượng này đã thắng; không có dòng nghĩa là kho không thể đáp ứng yêu cầu. Sau đó, trong **cùng transaction cục bộ**, service tạo reservation có ID riêng, gắn reservation với order và ghi nhận kết quả của operation key. Nếu một bước sau đó lỗi, toàn bộ các ghi cục bộ này commit hoặc rollback cùng nhau.

Không nên thực hiện `SELECT available`, chờ network hoặc gọi Payment, rồi mới ghi một giá trị đã tính từ lần đọc cũ. Thao tác có điều kiện đưa điều kiện và phép trừ đến cùng database owner. Với PostgreSQL ở mức Read Committed, một updater có thể phải chờ một updater đồng thời; sau đó database đánh giá lại điều kiện WHERE trên phiên bản hàng mới. Vì thế request thứ hai chỉ trừ tiếp nếu điều kiện vẫn đúng. Đây là hành vi cụ thể của PostgreSQL, không phải lời hứa giống hệt cho mọi database; xem [tài liệu PostgreSQL 18 về transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html).

Nếu service cần tạo cả reservation và sửa số lượng, hai việc đó phải thuộc cùng transaction Inventory. Nếu điều kiện cập nhật không khớp, service trả kết quả nghiệp vụ như `OUT_OF_STOCK`; nó không tạo reservation giả để Saga phía trên tự đoán.

## Reservation là tài nguyên có chủ sở hữu và vòng đời

Thay vì chỉ lưu một bộ đếm, Inventory có thể ghi một reservation như một tài nguyên có thể truy vết:

| Trường | Câu hỏi nó trả lời |
| --- | --- |
| `reservationId` | Chính xác reservation nào đang được giữ, xác nhận hoặc giải phóng? |
| `orderId` và `sagaId` | Reservation thuộc đơn và luồng nghiệp vụ nào? |
| `sku`, `quantity` | Mặt hàng và số lượng nào đang bị giữ? |
| `status` | Reservation đang `HELD`, `CONFIRMED`, `RELEASED` hay `EXPIRED`? |
| `expiresAt` | Nếu luồng bị bỏ dở, từ khi nào được phép xem xét hết hạn? |
| `version` | Lệnh có đang dựa trên đúng phiên bản trạng thái hiện tại không? |

Các trạng thái này biểu diễn quyết định nghiệp vụ, không phải những nhãn trang trí. Một đường đi có thể là `HELD → CONFIRMED`; đường khác là `HELD → RELEASED`; reservation chưa được xác nhận có thể đi đến `EXPIRED` theo chính sách đã định nghĩa. Mỗi lần chuyển phải kiểm tra reservation vẫn thuộc đúng owner và còn ở trạng thái cho phép chuyển.

Nếu `ReleaseReservation(RSV-41)` bị giao hai lần, lần đầu chuyển `HELD` sang `RELEASED` và trả số lượng về kho. Lần thứ hai phải trả lại kết quả đã ghi nhận hoặc báo reservation đã được giải phóng; nó không được cộng thêm một chiếc nữa. Nếu một lệnh cũ đến sau khi đơn khác giữ mặt hàng, lệnh đó vẫn chỉ được tác động lên `RSV-41`, không được giải phóng reservation mới của `O-42`.

`expiresAt` là một giới hạn để khôi phục reservation bị bỏ quên, không phải bằng chứng rằng thanh toán chắc chắn thất bại. Nếu Payment đang có kết quả chưa rõ, tự động hết hạn reservation có thể khiến hệ thống đã thu tiền nhưng lại bán chiếc máy cho đơn khác. Khi đủ điều kiện hết hạn, worker phải chuyển `HELD → EXPIRED` và cộng số lượng trở lại kho trong cùng transaction Inventory, với điều kiện trạng thái, owner và version vẫn khớp. Nếu hai worker cùng xử lý, chỉ một lần chuyển trạng thái được commit và chỉ lần đó được cộng hàng. Không xóa hàng bằng TTL rồi giả định mọi hệ quả đã được dọn.

## Semantic lock nói cho request khác biết bản ghi đang dở

Sách dùng trạng thái `*_PENDING` như một **semantic lock**: một dấu hiệu cấp nghiệp vụ cho biết record đang được một Saga thay đổi. Đây không phải một row lock mà database giữ xuyên qua nhiều request và service. Ứng dụng có thể dùng dấu hiệu này để chặn truy cập cho tới khi Saga kết thúc, hoặc chỉ cảnh báo request khác rằng dữ liệu đang ở trạng thái chưa ổn định; chọn cách nào phải nhất quán với invariant nghiệp vụ.

Khi một Saga đặt đơn đánh dấu `APPROVAL_PENDING`, lệnh hủy cùng lúc phải có hành vi rõ ràng. Nó có thể:

- trả `IN_PROGRESS` và yêu cầu client tra cứu hoặc thử lại sau;
- xếp lệnh hủy vào hàng chờ để chạy sau chuyển tiếp hiện tại — đây là một lựa chọn thiết kế bổ sung;
- chờ trong một giới hạn thời gian rồi trả kết quả chưa hoàn tất.

Trong phần này, sách đặt trọng tâm vào hai cách: từ chối lệnh cạnh tranh và yêu cầu client thử lại sau, hoặc chặn lệnh đó cho tới khi semantic lock được giải phóng. Cách thứ nhất đơn giản ở phía service nhưng đẩy việc retry sang client. Cách thứ hai tuần tự hóa các Saga đang sửa cùng record, giúp giảm retry và đơn giản hóa một số lập luận, đổi lại ứng dụng phải quản lý các request đang chờ và phát hiện Saga deadlock để rollback rồi thực thi lại một Saga. Có thể đặt giới hạn thời gian chờ để không giữ request vô hạn; đây là quy tắc triển khai bổ sung. Không có một cách trả lời đúng cho mọi nghiệp vụ.

Nếu cho lệnh hủy chạy song song mà không kiểm tra trạng thái, Saga tạo đơn có thể duyệt đơn sau khi Saga hủy đã chạy compensation. Nếu chờ mãi, client và tài nguyên bị giữ lâu; hai luồng có thể tạo vòng chờ. Vì vậy semantic lock cần có owner, trạng thái, thời hạn, quy tắc xung đột và đường phục hồi khi owner không còn hoạt động. Khi một Saga bị hủy, retry xong hoặc cần đối soát, state phải được chuyển đi bằng một thao tác có điều kiện; không để `PENDING` nằm vô hạn mà không ai chịu trách nhiệm.

## Đừng dùng một ID cho mọi ý nghĩa

Retry an toàn cần nhận ra “đây là lần gửi lại cùng một yêu cầu nghiệp vụ” thay vì suy đoán từ nội dung request. Mỗi định danh nên trả lời một câu hỏi riêng:

| Định danh | Phạm vi | Có đổi khi retry cùng thao tác không? |
| --- | --- | --- |
| `sagaId` | Một lần chạy quy trình nhiều bước | Không; dùng để truy vết từ lúc bắt đầu đến trạng thái cuối |
| `operationKey` / idempotency key | Một tác động nghiệp vụ cụ thể, ví dụ giữ SKU cho `O-41` | Không; giữ nguyên cho mọi lần thử lại cùng tác động |
| `messageId` | Một command hoặc event logic được phát | Giữ nguyên khi relay phát lại cùng bản ghi outbox |
| `reservationId` | Tài nguyên do Inventory tạo | Không đổi khi đọc lại hoặc lặp lại kết quả của cùng reservation |
| `attempt` | Lần truyền hoặc thực thi, phục vụ retry và quan sát | Có thể tăng; không dùng nó để biến thao tác cũ thành thao tác mới |

Một key cho một lần thử khác key cho một ý định nghiệp vụ khác. Hai khách thật sự muốn mua hai chiếc giống hệt nhau cần hai `operationKey` khác nhau; cùng một khách gửi lại request vì response bị mất cần gửi lại key cũ. AWS mô tả cách dùng client request ID để biểu đạt ý định này và lưu key cùng thay đổi tạo tài nguyên trong một giao dịch nguyên tử; xem [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

Participant cần lưu kết quả của key cùng với thay đổi mà key bảo vệ. Nếu ghi key xong rồi crash trước khi giữ hàng, lần gửi lại có thể bị trả nhầm kết quả “đã xử lý”. Nếu giữ hàng xong nhưng không lưu key, lần gửi lại có thể giữ thêm lần nữa. Việc ghi trạng thái thao tác và cập nhật nghiệp vụ phải có ranh giới nguyên tử cục bộ.

## Crash tạo ra các khoảng trống khác nhau

Một message timeout không nói cho ta process dừng ở bước nào. Hãy xác định phần dữ liệu nào đã commit trước khi quyết định retry:

| Điểm crash | Điều có thể đã commit | Phục hồi có kiểm soát |
| --- | --- | --- |
| Trước khi transaction Inventory commit | Chưa có reservation hoặc kết quả bền vững | Gửi lại cùng operation key; Inventory có thể thử quyết định từ đầu |
| Sau khi Inventory commit nhưng trước khi gửi reply | Reservation có thể đã được giữ | Đọc kết quả theo operation key/reservation ID hoặc xử lý lại như duplicate và trả cùng kết quả |
| Relay publish event rồi dừng trước khi ghi nhận đã gửi | Broker có thể đã nhận event | Relay có thể phát lại; consumer khử trùng và giữ nguyên kết quả nghiệp vụ |
| Orchestrator nhận reply nhưng chưa commit bước tiếp theo | Saga có thể vẫn ở bước trước | Message reply được giao lại hoặc tra cứu; xử lý tiếp bằng state version và reply identity |
| State Saga và command tiếp theo đã commit vào outbox | Command chưa chắc đã tới participant | Khi relay hoạt động lại, nó gửi command đang chờ |
| Compensation commit nhưng acknowledgement bị mất | Hành động bù có thể đã xảy ra | Retry cùng key; participant trả trạng thái đã ghi nhận, không bù trừ lần hai |

Điểm phân biệt quan trọng là **đã gửi** không đồng nghĩa **đã xử lý**, còn **không nhận reply** không đồng nghĩa **chưa xử lý**. Lưu lại nơi mỗi thay đổi commit, định danh thao tác và reply giúp hệ thống phân biệt các trường hợp ấy.

## Outbox giúp participant phát lại, inbox giúp participant nhận ra lặp

Trong một service, database và broker thường không cùng tham gia một local transaction. Nếu service cập nhật kho rồi publish message bằng hai lần ghi riêng, process có thể dừng giữa hai việc. **Transactional outbox** lưu thay đổi dữ liệu và message cần phát trong cùng transaction cục bộ. Một relay phát các hàng outbox đã commit.

Relay có thể dừng sau khi broker nhận message nhưng trước khi đánh dấu hàng đã gửi; vì vậy message có thể xuất hiện nhiều lần. Ở phía nhận, một **inbox** hoặc bảng processed-message có thể lưu identity đã xử lý cùng với reservation/update và reply outbox trong transaction của participant. Lần giao trùng tiếp theo trả kết quả đã lưu thay vì lặp side effect.

~~~mermaid
sequenceDiagram
  participant S as Saga orchestrator
  participant O as Orchestrator DB + outbox
  participant R as Relay
  participant I as Inventory participant
  participant D as Inventory DB + inbox
  S->>O: ghi bước chờ ReserveInventory
  O->>O: commit Saga state và command outbox
  R->>I: phát ReserveInventory
  I->>D: kiểm tra operationKey
  D->>D: trừ tồn kho, tạo reservation và ghi reply outbox
  R->>S: phát ReservationCreated
  Note over R,S: Nếu relay crash sau publish, message có thể lặp
  I->>D: cùng operationKey đến lần nữa
  D-->>I: trả kết quả đã ghi, không tạo reservation mới
~~~

Outbox và inbox không tạo transaction ACID xuyên service, không ngăn mất kết nối và không bảo đảm “message chỉ được chuyển đúng một lần”. Chúng đưa dữ liệu bền vững và ý định gửi/đã xử lý về đúng transaction cục bộ; participant vẫn cần idempotent. AWS mô tả rõ dual write, duplicate message và trách nhiệm khử trùng ở consumer trong [transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

Nếu state machine cập nhật trạng thái Saga và tạo command tiếp theo, hai việc đó cũng cần một ranh giới bền vững. Có thể ghi Saga state và command vào outbox trong cùng transaction của orchestrator; hoặc dùng một thư viện điều phối có contract tương đương. Nếu hệ thống ghi state và gửi message riêng rẽ, phải thiết kế cách phát lại và đối soát khoảng trống ấy. Không nên suy ra “đã lưu saga row” là command chắc chắn đã gửi.

## Resume là tiếp tục từ state đã commit, không chạy lại từ đầu

Một Saga instance cần lưu đủ dữ liệu để biết bước nào đã hoàn tất và điều kiện nào phải đúng trước bước kế tiếp:

- `sagaId`, aggregate như `orderId`, trạng thái và phiên bản hiện tại;
- kết quả participant đã commit, chẳng hạn `reservationId`;
- operation key, command/reply identity và command còn nằm trong outbox;
- bước tiếp theo, đường compensation, số lần thử và lần lỗi gần nhất;
- deadline, thời điểm bắt đầu và thông tin cần để tra cứu kết quả chưa rõ.

Trong ví dụ Create Order ở *Microservices Patterns*, `OrderService.createOrder()` tạo và lưu Order, phát domain event, rồi tạo state chứa `orderId` và `OrderDetails` trước khi gọi `SagaManager.create()`. Manager khởi chạy bước đầu, phát command qua Eventuate Tram và lưu Saga instance; các sequence diagram tiếp theo cho thấy manager nạp state khi reply đến để tiếp tục bước sau. Đây là bằng chứng rằng state của quy trình được lưu trong database, không chỉ trong bộ nhớ của process. Nhưng pp.164–171 không mô tả cách quét workflow đang chờ sau restart, phát lại command bị mất hay khử trùng reply trùng; đó là các bảo đảm cần kiểm tra riêng ở framework/triển khai.

Khi process khởi động lại, manager tải Saga instance đã lưu và tiếp tục từ state đó. Nó không tạo Saga mới cho cùng đơn, không gửi một lệnh mới với key mới để “thử lại cho chắc”, và không tự chuyển state chỉ vì timeout đã qua. Reply đến muộn phải khớp với `sagaId`, bước đang chờ, operation hoặc message identity và phiên bản state hợp lệ. Reply cũ có thể được ghi nhận để đối soát, nhưng không được phép ghi đè state mới một cách mù quáng.

*Microservices Patterns* minh họa điều này bằng `SagaManager`: framework lưu Saga instance, chạy định nghĩa các bước, gửi command và xử lý reply. Figures 4.13–4.15 cho thấy request/reply đi qua manager và command handler. Đó là cách một framework cụ thể chia trách nhiệm; thứ tự atomic giữa state và message còn phụ thuộc transactional messaging adapter của triển khai. Ta cần kiểm tra contract của công cụ đang dùng thay vì mặc định nó giống ví dụ trong sách.

## Order Service vừa tham gia vừa điều phối Saga

Figures 4.9 và 4.10 tách phần nghiệp vụ của `Order Service` khỏi các adapter điều phối message. Đây là kiến trúc minh họa trong Eventuate Tram; tên framework không phải yêu cầu để hiểu ranh giới trách nhiệm:

| Thành phần trong sách | Trách nhiệm thể hiện trong sơ đồ |
| --- | --- |
| `OrderService` | Thực hiện quy tắc tạo và cập nhật Order; gọi repository để lưu Order và `SagaManager` để tạo Saga. |
| `OrderRepository` | Lưu và đọc entity Order thuộc database của Order Service. |
| `CreateOrderSaga` | Điều phối các bước của quy trình tạo đơn và gửi command qua participant proxy. |
| `SagaManager` | Tạo và quản lý Saga instance, chạy bước, gửi command, nhận reply và lưu state; đây là thành phần của framework trong sách. |
| `KitchenServiceProxy` / `OrderServiceProxy` | Định nghĩa API gửi message tới các participant tương ứng. |
| `OrderCommandHandlers` | Nhận command gửi tới Order Service và chuyển chúng thành lời gọi `OrderService`; vì vậy Order Service vừa điều phối Saga vừa tham gia Saga của chính nó. |

Listing 4.1 làm rõ điểm bắt đầu: transaction của `OrderService.createOrder()` tạo Order, lưu entity, phát domain event, tạo saga state rồi gọi manager. Figure 4.13 cho thấy manager lấy Saga definition, chạy bước đầu, nhờ state tạo command, gửi command qua Eventuate Tram rồi lưu instance. Khi reply quay về, Figure 4.14 cho thấy manager nạp Saga instance, chạy bước kế tiếp, phát command tiếp theo và lưu state cập nhật. Đây là thứ tự lời gọi trong ví dụ Eventuate Tram; framework dựa trên transactional messaging, nhưng các hình này không tự chứng minh chi tiết commit/atomicity cho framework khác. P172 nằm ngoài R0164; phần handler tiếp theo được đối chiếu riêng trong R0172.

Trong định nghĩa Saga, `CreateOrderSaga` giữ state machine, còn `CreateOrderSagaState` chứa dữ liệu của từng instance (`orderId`, `orderDetails`, rồi `ticketId`). State tạo command và ghi nhận reply; proxy như `KitchenServiceProxy` khai báo command class, destination channel và kiểu reply. Nhờ đó định nghĩa workflow không phải tự ghép message không kiểu, và có thể kiểm tra ranh giới gửi lệnh của Order Service riêng.

### Command đi vào participant rồi mới tới business logic

Listing 4.6 cho thấy `OrderCommandHandlers` đăng ký mỗi kiểu command với handler tương ứng trên channel `orderService`. Ví dụ, handler của `ApproveOrderCommand` lấy `orderId`, gọi `OrderService.approveOrder(orderId)` rồi trả một reply thành công; handler `RejectOrderCommand` làm tương tự với `rejectOrder`. `SagaCommandDispatcher` chuyển command tới handler đúng và gửi reply trở lại. Handler là adapter của giao thức message; thay đổi Order vẫn do `OrderService` và quy tắc nghiệp vụ của nó thực hiện.

Listing 4.7 cho thấy cấu hình Spring wire các bean `OrderService`, Saga manager, `CreateOrderSaga`, command handler, dispatcher và participant proxy. Cấu hình này lắp ráp các thành phần đã có; nó không thay đổi luồng Saga hay biến các lần gọi giữa service thành transaction chung. Khi đọc code thực tế, giữ riêng ba câu hỏi: ai quyết định bước tiếp theo, ai sở hữu thay đổi dữ liệu, và lớp nào chỉ chuyển command/reply.

Phần tổng kết Chương 4 nhắc rằng `CreateOrderSaga` chỉ là một trong nhiều Saga của Order Service; `cancelOrder()` và `reviseOrder()` có thể có workflow riêng. Vì vậy, một API bên ngoài dùng REST hoặc gRPC đồng bộ không có nghĩa mọi lời gọi nội bộ giữa service cũng phải đồng bộ. Trong mô hình sách, nhiều trao đổi liên service diễn ra bất đồng bộ qua command, event và reply; mỗi luồng vẫn cần state, correlation và quy tắc xử lý kết quả đến muộn.

## Theo dấu đơn O-41 qua cạnh tranh và crash

Giờ kho còn một chiếc, và hai Saga cùng yêu cầu một chiếc. Ta thêm một crash vào giữa luồng của đơn thắng:

| Bước | Sự kiện | State bền vững và kết quả |
| --- | --- | --- |
| 1 | O-41 và O-42 gửi `ReserveInventory`, mỗi request có operation key riêng | Hai ý định khác nhau; chúng không dùng chung idempotency key |
| 2 | Inventory thực hiện cập nhật có điều kiện cho SKU `CAM-1` | Một transaction giảm `available` từ 1 xuống 0 và tạo `RSV-41`; request còn lại cập nhật 0 dòng |
| 3 | Inventory commit rồi process dừng trước reply | `RSV-41` và kết quả của key O-41 đã bền vững; orchestrator chưa biết điều đó |
| 4 | Relay/participant giao lại cùng command hoặc Saga tra cứu theo key | Inventory trả cùng `RSV-41`; nó không trừ kho lần hai |
| 5 | O-41 chuyển sang `PAYMENT_PENDING` và gửi authorization bằng key ổn định | Timeout giữ state ở `PAYMENT_UNKNOWN`; không suy ra payment bị từ chối |
| 6 | Sau restart, orchestrator nạp state đã lưu và tra cứu đúng operation payment | Nếu đã authorize, đi tiếp; nếu decline, chỉ bù trừ `RSV-41`; nếu còn chưa rõ, tiếp tục pending hoặc đối soát |
| 7 | Nếu release timeout, Saga giữ `COMPENSATION_PENDING` và retry cùng reservation ID | Chỉ kết thúc nhánh từ chối sau khi Inventory xác nhận trạng thái cuối |

O-42 không thể nhận chiếc máy đã bị O-41 giữ. Nếu O-41 bị từ chối thanh toán và reservation được giải phóng, O-42 chỉ được tạo một reservation mới qua một operation mới theo trạng thái kho hiện tại. Không tái sử dụng identity của O-41 để làm cho một ý định mua mới trông như duplicate.

## State machine tách rõ giữ hàng, kết quả chưa biết và phục hồi

~~~mermaid
stateDiagram-v2
  [*] --> Reserving
  Reserving --> Held: atomic reservation succeeds
  Reserving --> Rejected: no quantity available
  Held --> PaymentPending: persist command and outbox
  PaymentPending --> Approved: authorization known and final checks pass
  PaymentPending --> PaymentUnknown: timeout or lost reply
  PaymentUnknown --> Approved: lookup confirms authorization
  PaymentUnknown --> Declined: lookup confirms decline
  PaymentUnknown --> PaymentPending: retry same operation key
  PaymentPending --> Declined: explicit decline
  Declined --> CompensationPending: release this reservation ID
  CompensationPending --> Rejected: release confirmed
  CompensationPending --> NeedsReconciliation: retry policy exhausted
  NeedsReconciliation --> Rejected: repair confirms cleanup
  Held --> ExpiryReview: hold deadline reached
  ExpiryReview --> Expired: guarded expiry transition is safe
  ExpiryReview --> NeedsReconciliation: payment or owner state is unknown
~~~

`PaymentUnknown` không phải `Declined`; `CompensationPending` không phải `Rejected`; `ExpiryReview` không phải `Expired`. Tên state buộc API, dashboard và nhân viên vận hành nói đúng điều hệ thống đã xác nhận.

## Phân loại lỗi trước khi chọn retry

| Kết quả nhận được | Ý nghĩa | Hành động |
| --- | --- | --- |
| `OUT_OF_STOCK` | Kết quả nghiệp vụ đã biết; chưa tạo reservation | Từ chối hoặc đề xuất thử lại như một ý định mới nếu khách vẫn muốn |
| Lỗi mạng tạm thời trước khi biết participant xử lý chưa | Kết quả chưa rõ | Query hoặc retry cùng operation key; không tạo ID mới |
| Payment trả `DECLINED` | Từ chối nghiệp vụ đã biết | Chạy compensation của reservation đã tạo |
| Inventory đã commit nhưng reply bị mất | Side effect có thể đã xảy ra | Tra cứu hoặc retry cùng key để nhận lại cùng reservation |
| Compensation lỗi tạm thời | Workflow chưa cleanup xong | Giữ `COMPENSATION_PENDING`, retry theo ngân sách và backoff đã định |
| Retry hết ngân sách hoặc trạng thái mâu thuẫn | Không đủ thông tin để tự kết thúc | Đưa vào `NEEDS_RECONCILIATION`, cảnh báo và giao quyền sửa rõ ràng |

Retry không nên là vòng lặp vô hạn, dồn dập. Chọn loại lỗi có thể thử lại, đặt timeout và tổng thời gian, giới hạn số lần, dùng backoff có jitter nếu hệ thống phù hợp, rồi chuyển sang trạng thái chờ người xử lý khi không thể tiến triển. AWS cũng nhấn mạnh participant phải idempotent khi có thể bị chạy lại sau crash hoặc lỗi orchestrator trong [saga orchestration guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-orchestration.html).

## Vận hành cần nhìn được Saga mắc ở đâu

Gắn `sagaId`, `orderId`, operation key và message ID vào log hoặc trace theo chính sách bảo vệ dữ liệu của hệ thống. Theo dõi ít nhất:

- số Saga đang ở từng state và thời gian ở state lâu nhất;
- số reservation sắp hết hạn, đã hết hạn nhưng chưa đối soát, hoặc có owner không còn hoạt động;
- tuổi hàng outbox, số lần giao lại và độ trễ từ commit đến reply;
- số command trùng được khử, lỗi participant và compensation đang chờ;
- số Saga vượt retry budget và số thao tác sửa thủ công.

Alert không chỉ dựa vào số lần lỗi. Một Saga `PAYMENT_PENDING` tồn tại lâu, một `COMPENSATION_PENDING` không có lần thử mới, hay outbox tăng tuổi liên tục đều có thể báo một quy trình đang mất khả năng tiến triển. Thao tác sửa bằng tay phải có actor, lý do, state trước/sau và audit trail; việc “sửa cho xong” không được xóa bằng chứng của các giao dịch đã commit.

## Điều Saga không tự bảo đảm

- Saga không làm cho một đơn nhiều service có một snapshot nguyên tử.
- Durable state không tự làm message được giao hoặc xử lý đúng một lần.
- Retry không an toàn nếu participant không nhận ra cùng một operation.
- Semantic lock không tự hết hạn hay tự giải quyết deadlock.
- Reservation expiry không chứng minh payment thất bại và không thay thế đối soát.
- Compensation không xóa lịch sử hoặc đảo ngược mọi side effect.

Mỗi lời hứa cần thuộc về một transaction cục bộ, một contract message hoặc một quy tắc nghiệp vụ được thiết kế và quan sát được.

## Tự kiểm tra

1. Hai Saga cùng đọc thấy còn một món rồi cùng tạo reservation. Lỗi invariant nằm ở đâu và thao tác nào phải được làm nguyên tử?
2. Inventory commit reservation nhưng reply bị mất. Vì sao không thể xem timeout là “chắc chưa giữ hàng”?
3. Cùng `operationKey` được gửi lại ba lần. Participant nên làm gì để không trừ kho ba lần?
4. Có thể xóa reservation đã quá `expiresAt` bằng TTL mà không kiểm tra trạng thái payment không? Vì sao?
5. Outbox relay publish message rồi crash trước khi đánh dấu đã gửi. Consumer nên dựa vào bảo đảm nào?
6. Orchestrator restart. Nó nên bắt đầu lại từ bước đầu hay tải trạng thái đã lưu?

**Gợi ý trả lời:**

1. Lỗi nằm ở bước kiểm tra số lượng và giữ hàng không nguyên tử trong Inventory. Dùng một cập nhật có điều kiện trong transaction local; nếu không còn đủ số lượng, trả kết quả từ chối.
2. Timeout chỉ cho biết caller không nhận được reply. Reservation có thể đã commit; tra cứu hoặc retry đúng operation key để nhận kết quả đã lưu.
3. Ghi operation key và thay đổi tồn kho/reservation trong cùng transaction local. Khi thấy key đã xử lý, trả kết quả cũ thay vì áp dụng side effect lần nữa.
4. Không. Payment có thể đã authorize nhưng reply bị mất. Phải phân biệt kết quả đã biết với kết quả chưa rõ, rồi kiểm tra điều kiện hết hạn và owner trước khi nhả kho.
5. Relay có thể phát message trùng. Consumer cần idempotency hoặc inbox/dedup bền vững gắn với transaction xử lý; không dựa vào “giao đúng một lần”.
6. Tải Saga instance đã commit, kiểm tra bước đang chờ, identity của command/reply và outbox; tiếp tục hoặc đối soát từ state đó, không tạo Saga mới cho cùng order.

## Đọc tiếp

- [Saga: bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) để nắm khung Saga, compensation và sáu countermeasure.
- [Giao dịch và outbox cục bộ](/vi/notes/database/acid/) để phân biệt bảo đảm của một database với ranh giới message.
- [Mức isolation và anomaly concurrency](/vi/notes/database/isolation-levels-and-concurrency-anomalies/) để học sâu các bảo đảm của transaction trong database.
- [Giao thức giao dịch phân tán](/vi/notes/database/distributed-transaction-protocols/) để xem 2PC và tình trạng in-doubt.
- [API idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/) để thiết kế key, replay và thay đổi có điều kiện.

## Nguồn và phạm vi

- *Microservices Patterns*, Chương 4, physical PDF pp.140–175; pp.148–155 giới thiệu choreography, orchestration, state machine và việc lưu Order cùng Saga trước command đầu tiên. Trọng tâm W138 là pp.156–175: anomaly và countermeasure cho Saga, semantic lock, lưu/resume Saga instance, luồng command/reply qua SagaManager và participant handler. Figures 4.13–4.15 được dùng để giải thích thứ tự xử lý trong ví dụ Eventuate Tram; đây là ví dụ Java/framework, không phải bảo đảm giống nhau cho mọi implementation.
- [AWS Prescriptive Guidance: Saga orchestration](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-orchestration.html), [Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), và [Amazon Builders’ Library: Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/), consulted on 2026-11-02 for recovery, duplicate delivery, idempotency and observability.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), consulted on 2026-11-28 for the specific Read Committed behavior of concurrent row updates and predicate re-evaluation.

Ví dụ SKU và reservation là một thiết kế giảng giải, không phải schema bắt buộc hay code đã chạy. Các cặp state, transaction và message cần được điều chỉnh theo contract thật của hệ thống.
