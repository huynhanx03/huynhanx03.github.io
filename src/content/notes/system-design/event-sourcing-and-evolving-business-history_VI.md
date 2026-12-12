---
title: "Event sourcing và lịch sử nghiệp vụ có thể tiến hóa"
category: "System Design"
tags: ["system-design", "event-sourcing", "event-store", "domain-events", "schema-evolution", "cqrs"]
description: "Theo dấu đơn O-42 từ command đến event store để hiểu cách dựng lại aggregate, giữ quyết định giá cũ, nâng cấp event, dùng snapshot và xử lý dữ liệu nhạy cảm."
updated: 2026-11-28
translationKey: "system-design/event-sourcing-and-evolving-business-history"
draft: false
---

Đơn O-42 được tạo khi giá một món là 120.000 đồng. Sáu tháng sau, giá hiện tại là 150.000 đồng và đội phát triển cần chạy lại lịch sử để dựng lại trạng thái đơn. Đơn cũ phải có tổng tiền nào? Nếu hệ thống tính lại bằng bảng giá hôm nay, nó có thể tạo ra một lịch sử chưa từng xảy ra.

Đây là câu hỏi trung tâm của **event sourcing**: thay vì chỉ ghi trạng thái mới nhất, hệ thống lưu các sự kiện nghiệp vụ đã được chấp nhận. Trạng thái hiện tại được dựng lại bằng cách áp dụng các sự kiện theo đúng thứ tự. Bài này theo O-42 qua quá trình đó, rồi xem điều gì xảy ra khi hệ thống cần replay, đổi cấu trúc event, tối ưu bằng snapshot, xóa dữ liệu nhạy cảm hoặc phối hợp với saga.

## 1. Lưu kết quả cuối cùng hay lưu những gì đã xảy ra?

Với cách lưu thông thường, một dòng của đơn hàng có thể chuyển từ `PENDING` sang `APPROVED`, rồi sang `SHIPPED`. Sau mỗi lần cập nhật, database giữ trạng thái mới nhất; trạng thái trước đó thường không còn trong bảng chính. Nếu muốn xem lịch sử, đội phát triển phải bổ sung bảng audit hoặc tự ghi sự kiện ở một nhánh logic khác.

Cách lưu truyền thống vẫn phù hợp với nhiều ứng dụng. Nhưng nó thường tách một aggregate có cấu trúc object khỏi các bảng quan hệ, chỉ giữ state hiện tại, và để audit hay publish event thành logic bổ sung. Nếu nhánh audit hoặc publish không được cập nhật đồng bộ với business logic, chúng có thể ghi thiếu hoặc ghi sai. Event sourcing đặt các thay đổi được chấp nhận thành dữ liệu chính của aggregate; nó giảm nguy cơ quên ghi domain event, nhưng vẫn cần thiết kế cách serialize event và query phù hợp.

Chương 6 gom bốn khó khăn của cách lưu truyền thống vào cùng một bức tranh:

| Khó khăn | Vì sao nó xuất hiện? | Event sourcing thay đổi điều gì? |
| --- | --- | --- |
| Object–relational impedance mismatch | Aggregate có thể là một object graph, còn database quan hệ biểu diễn dữ liệu bằng bảng, cột và khóa. ORM giúp ánh xạ nhưng không xóa khác biệt về mô hình. | Lịch sử được lưu thành các event có cấu trúc riêng; vẫn cần chọn cách serialize và truy vấn phù hợp. |
| Không có lịch sử aggregate | Một lần cập nhật thường thay state cũ bằng state mới. | Các state change được giữ lại theo thứ tự thay vì chỉ giữ kết quả cuối. |
| Audit khó đồng bộ | Logic ghi ai đã làm gì thường được thêm ở một đường riêng và có thể lệch khỏi logic nghiệp vụ. | Các event tạo nên lịch sử thay đổi; yêu cầu audit về người thao tác vẫn cần đủ actor, thời điểm và dữ liệu cần thiết. |
| Publish event là nhánh bổ sung | Business logic có thể cập nhật database nhưng quên tạo hoặc gửi event tương ứng. | Event trở thành phần bắt buộc của state history. Điều này bảo vệ việc ghi fact cùng thay đổi aggregate khi event store được thiết kế đúng; nó không tự bảo đảm broker đã giao message đúng một lần. |

Các điểm này giải thích lý do người ta cân nhắc event sourcing, chứ không chứng minh nó tốt hơn cho mọi ứng dụng. Nếu chỉ cần state mới nhất và không cần lịch sử nghiệp vụ, các bảng thông thường thường đơn giản hơn.

Event sourcing lưu mỗi aggregate như một chuỗi event. Mỗi event diễn tả một thay đổi đã xảy ra, chẳng hạn `OrderCreated`, `OrderApproved` hay `OrderShipped`. Khi tạo hoặc cập nhật aggregate, hệ thống thêm event mới vào cuối chuỗi. Khi cần dùng aggregate, nó lấy các event của aggregate đó theo thứ tự rồi áp dụng lần lượt để dựng state.

Figure 6.2 minh họa một cách lưu bằng bảng quan hệ `EVENTS`: mỗi dòng có event ID, loại event, loại aggregate, ID aggregate và dữ liệu event đã serialize, chẳng hạn JSON. Đây là một lược đồ minh họa, không phải schema bắt buộc. Điều quan trọng là có thể tìm đúng stream của một aggregate và khôi phục thứ tự các event trong stream đó.

| Dữ liệu | Nó trả lời câu hỏi nào? | Ví dụ của O-42 |
| --- | --- | --- |
| State hiện tại | Đơn đang ở trạng thái nào? | `status = SHIPPED`, `total = 120000` |
| Event nghiệp vụ | Những thay đổi nào đã được chấp nhận? | `OrderCreated`, `OrderApproved`, `OrderShipped` |
| Audit record | Ai đã thao tác gì, theo yêu cầu kiểm toán nào? | Người dùng A bấm “duyệt” lúc 10:15 |
| Broker message | Message nào được gửi cho subscriber và được giữ trong bao lâu? | `OrderShipped` trên một topic |

Các loại dữ liệu này có thể chứa thông tin giống nhau, nhưng không có cùng hợp đồng. Một event nghiệp vụ là một fact trong lịch sử của aggregate; audit record có thể nhắm đến hành động của người dùng; broker message phục vụ việc giao dữ liệu. Chúng chỉ thay thế được cho nhau khi hệ thống được thiết kế để đáp ứng cùng yêu cầu về danh tính, thứ tự, thời gian lưu và khả năng đọc lại.

Event thường được đặt tên ở thì quá khứ vì nó ghi một việc đã xảy ra: đơn **đã được tạo**, **đã được duyệt**, hoặc **đã bị hủy**. Nếu đơn bị hủy, event cũ không biến mất; `OrderCancelled` được thêm sau đó. Hệ thống giữ cả hai fact và xác định state hiện tại bằng cách áp dụng chúng theo thứ tự.

Event log giống bảng fact ở chỗ cả hai đều lưu những việc đã xảy ra, nhưng chúng không có cùng cấu trúc. Dòng trong fact table thường có một bộ cột chung và bảng không hứa thứ tự đọc nếu query không yêu cầu `ORDER BY`. Event log có thể chứa nhiều loại event với các thuộc tính khác nhau; thứ tự trong stream là một phần của lịch sử. Nếu đơn được tạo rồi mới hủy, xử lý `OrderCancelled` trước `OrderCreated` sẽ làm sai diễn biến.

Khi kết quả của projection phụ thuộc vào thứ tự trong stream, consumer phải áp dụng event theo thứ tự đó hoặc phát hiện và phục hồi khoảng trống. Một phép cập nhật giao hoán hoặc thay toàn bộ state có kèm kiểm tra version đôi khi chịu được event đến lệch thứ tự, nhưng phải có quy tắc bảo đảm điều đó. Nếu áp dụng `OrderCancelled` trước `OrderCreated`, chẳng hạn, view có thể dựng ra trạng thái chưa từng xảy ra. Trong hệ phân tán, bảo đảm mọi view diễn giải cùng lịch sử nhất quán không tự có chỉ vì event đã được giao. Một view có thể giữ đúng thứ tự nhưng vẫn chậm hơn view khác: đó là khác biệt về độ mới, không phải khác biệt về thứ tự.

## 2. Command quyết định; event ghi lại quyết định đã được chấp nhận

Một command là yêu cầu thử làm thay đổi nghiệp vụ. Ví dụ `PlaceOrder` yêu cầu hệ thống tạo đơn. Command có thể bị từ chối nếu giỏ hàng rỗng, mặt hàng đã ngừng bán hoặc tổng tiền thấp hơn mức tối thiểu. Event khác với command: nó chỉ được tạo khi quyết định đã hợp lệ và thay đổi cần ghi đã được xác định.

Trong mô hình event sourcing, business logic của aggregate thường được tách thành hai việc:

1. `process(command)` kiểm tra state hiện tại và quy tắc nghiệp vụ, rồi trả về một hoặc nhiều event. Nó chưa tự sửa state trong bộ nhớ.
2. `apply(event)` áp dụng một event đã được chấp nhận để chuyển aggregate sang state tiếp theo.

Ví dụ: O-42 đang `PENDING`. Lệnh `ApproveOrder` hợp lệ nên `process` phát `OrderApproved`. Khi event được áp dụng, state chuyển thành `APPROVED`. Nếu đơn đã hủy, command có thể bị từ chối và không có `OrderApproved` nào được ghi.

Listing 6.1–6.2 trong sách làm rõ cách tách này bằng aggregate `Order`. Aggregate giữ trạng thái, consumer ID, restaurant ID, các line item, thông tin giao hàng và thanh toán, cùng mức tối thiểu của đơn (`orderMinimum`). ID của đơn được dùng làm khóa của stream ở event store; nó không nhất thiết là một field nằm bên trong aggregate.

| Command | Điều kiện và event được tạo | `apply(event)` thay đổi aggregate |
| --- | --- | --- |
| `CreateOrderCommand` | Tạo đơn và trả về `OrderCreatedEvent` mang dữ kiện cần để dựng đơn | Khởi tạo thông tin đơn và đặt state thành `APPROVAL_PENDING` |
| `ReviseOrder` | Chỉ nhận khi đơn đang `APPROVED`; tính tổng mới và từ chối nếu thấp hơn `orderMinimum`; nếu hợp lệ thì tạo `OrderRevisionProposed` với tổng hiện tại và tổng đề xuất | Chuyển state thành `REVISION_PENDING`, chờ quy trình phối hợp hoàn tất |
| `ConfirmReviseOrder` | Chỉ nhận khi đơn đang `REVISION_PENDING`; tạo `OrderRevised` | Cập nhật số lượng line item đã đổi và đưa đơn về `APPROVED` |

Event proposal không có nghĩa thay đổi đã hoàn tất: nó ghi nhận đề nghị đang chờ. Chỉ `OrderRevised` mới mang kết quả hoàn tất để `apply` cập nhật các line item. Nhờ vậy, replay phân biệt được một thay đổi đã chấp nhận với một đề nghị còn phụ thuộc vào quy trình bên ngoài.

Sách mô tả hai đường đi cho aggregate. Khi tạo mới, hệ thống khởi tạo aggregate, gọi `process` để sinh event, áp dụng các event đó vào bản aggregate trong bộ nhớ rồi lưu chúng vào stream. Khi cập nhật, hệ thống tải event của stream, tạo aggregate ban đầu, replay lần lượt các event cũ, xử lý command mới, áp dụng event mới vào bản trong bộ nhớ rồi append chúng. Framework có thể áp dụng trước lúc append; nếu kiểm tra version hoặc transaction thất bại, phải bỏ bản tạm đó. Chỉ xem thay đổi là đã commit khi event store xác nhận append thành công.

~~~mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Order aggregate
    participant S as Event store

    C->>A: ApproveOrder
    A->>A: Kiểm tra state và quy tắc
    A-->>S: OrderApproved
    S-->>A: Append thành công ở version N
    A->>A: apply(OrderApproved)
    A-->>C: Đơn đã được duyệt
~~~

Sơ đồ cho thấy trình tự logic, không quy định framework nào cũng phải gọi `apply` đúng sau khi database commit. Một framework có thể áp dụng event vào aggregate tạm trước khi lưu; nếu append bị từ chối do version thay đổi hoặc transaction thất bại, state tạm đó không được trả về như state đã commit. Điều quan trọng là event được ghi thành công theo version hợp lệ trước khi hệ thống xem thay đổi là bền vững.

Event phải có đủ dữ liệu để diễn tả state transition. `OrderShipped` có thể chỉ cần thông tin về việc đổi trạng thái nếu aggregate không cần dữ liệu nào khác. Nhưng event tạo đơn có thể phải giữ những dữ kiện cần để khôi phục các line item, giá đã áp dụng và thông tin giao hàng được chốt tại thời điểm đó.

Một event đã ghi là fact, nên thao tác `apply` khi replay cần có hành vi ổn định: nếu event hợp lệ được đọc lại, việc áp dụng nó không nên bất ngờ thất bại vì một quy tắc mới vừa được triển khai. Quy tắc để chấp nhận command nằm ở bước xử lý command; event lưu kết quả đã được chấp nhận. Nếu event cũ không đủ dữ liệu để áp dụng an toàn, đó là vấn đề của thiết kế hoặc nâng cấp schema cần giải quyết có chủ đích.

Chương 6 làm rõ vì sao `process` và `apply` không nên bị nhập làm một. `process(command)` kiểm tra yêu cầu rồi trả về danh sách event mà không sửa state; nếu command không hợp lệ, nó có thể báo lỗi ở đây. `apply(event)` nhận một event cụ thể và cập nhật state theo fact đã được chấp nhận. Vì thế, `apply` không chạy lại quyết định nghiệp vụ để có thể từ chối một fact hợp lệ trong lịch sử. Khi một lần append thất bại vì xung đột version hoặc transaction, state tạm vừa dựng phải bị bỏ; không được trả nó cho caller như kết quả đã lưu.

Trong mô hình này, event không chỉ là thông báo gửi cho subscriber. Trước đây aggregate có thể chỉ phát những event mà consumer quan tâm; event sourcing cần một event cho mọi state change, kể cả lúc tạo aggregate. Aggregate quyết định event nào mô tả thay đổi của chính nó và event phải mang đủ dữ kiện để `apply` dựng state tiếp theo. Consumer có thể quan tâm một tập con hoặc cần một biểu diễn khác; phần giao tiếp với subscriber vẫn phải được thiết kế như một hợp đồng riêng.

Hai request có thể cùng đọc O-42 ở version 8 rồi cùng thử append. Event store phải phát hiện cạnh tranh thay vì để một request ghi đè lịch sử của request kia. Cách phổ biến là append với expected version: chỉ chấp nhận event nếu version hiện tại vẫn là 8; request thua phải tải state mới và xử lý lại command theo quy tắc nghiệp vụ. Version có thể được suy ra từ số event trong stream hoặc lưu bằng một bộ đếm riêng. Dù biểu diễn theo cách nào, số thứ tự này thuộc stream của O-42, không phải đồng hồ chung cho mọi aggregate.

## 3. Replay dựng state; replay không có nghĩa là làm lại mọi tác dụng phụ

Giả sử event stream của O-42 là:

| Thứ tự | Event đã lưu | Ảnh hưởng khi áp dụng |
| --- | --- | --- |
| 1 | `OrderCreated` | Tạo đơn với các line item và giá được chốt |
| 2 | `PaymentAuthorized` | Ghi nhận thanh toán được phép |
| 3 | `OrderShipped` | Chuyển đơn sang `SHIPPED` |

Khi tải aggregate, hệ thống bắt đầu từ state khởi tạo rồi lần lượt áp dụng 1, 2 và 3. Đó là một phép fold: mỗi bước lấy state vừa có cùng event tiếp theo để tạo state mới. Thứ tự quan trọng; áp dụng `OrderShipped` trước `OrderCreated` có thể không có ý nghĩa.

Replay có ít nhất hai mục đích thường gặp. Một là dựng lại aggregate để xử lý command kế tiếp. Hai là xây lại projection hoặc read model khi view bị lỗi, schema đổi hoặc có một kiểu truy vấn mới. Chúng dùng chung lịch sử event nhưng là hai luồng xử lý khác nhau; cách cập nhật view được trình bày ở bài [CQRS, projection và độ mới của query](/vi/notes/system-design/cqrs-projections-and-query-consistency/).

Replay một projection không nên gửi lại email xác nhận, thu tiền, gọi hãng vận chuyển hoặc tạo một side effect bên ngoài như thể nghiệp vụ vừa xảy ra lần nữa. Các tác dụng phụ đó phải được tách khỏi phép dựng lại view, hoặc được bảo vệ bằng identity/idempotency phù hợp. Nếu không, một lệnh rebuild có thể làm khách nhận lại email hay bị tính tiền lần hai.

Replay chỉ cho cùng kết quả khi những đầu vào quyết định kết quả còn ổn định. Nếu phép xử lý dùng tỷ giá, bảng giá, cấu hình thuế hoặc dữ liệu bên ngoài mà giá trị đó thay đổi theo thời gian, không thể chỉ gọi lại nguồn hiện tại rồi hy vọng có cùng state. Event cần lưu dữ kiện đã dùng, hoặc lưu một tham chiếu/version có thể truy xuất lại đúng phiên bản lịch sử. Đây là lý do một event `OrderPriced` có thể cần ghi giá tiền, tiền tệ, chiết khấu và version của chính sách giá đã được áp dụng.

## 4. Dùng rule giá hôm nay để dựng lại đơn cũ?

Trở lại O-42. Command tạo đơn đã được xác nhận khi rule giá phiên bản 3 cho tổng tiền 120.000 đồng. Sau đó rule phiên bản 4 thay đổi giá lên 150.000 đồng. Khi dựng lại O-42, hệ thống cần khôi phục quyết định của phiên bản 3, không âm thầm chạy lại `PlaceOrder` bằng rule phiên bản 4.

| Việc đang làm | Rule nên dùng | Lý do |
| --- | --- | --- |
| Dựng lại state đã lưu của O-42 | Dữ kiện giá đã chốt trong event; chỉ dùng phiên bản rule cũ nếu thật sự cần và còn khả năng tái tạo | Đây là phục dựng fact đã xảy ra |
| Tạo một đơn mới hôm nay | Rule giá hiện hành | Đây là một quyết định mới |
| Chủ động đổi giá của O-42 theo chính sách mới | Một command nghiệp vụ rõ ràng, sau đó ghi event mới như `OrderRepriced` | Đây là thay đổi mới, không phải replay |
| Tính lại một báo cáo thử nghiệm | Có thể chạy rule mới trên bản sao, nhưng phải đánh dấu đây là kết quả mô phỏng | Kết quả này không phải state đã được chấp nhận |

Event không nhất thiết phải sao chép cả catalog vào từng đơn. Nó cần giữ đủ dữ kiện và identity/version để dựng lại điều aggregate xem là fact: ví dụ unit price, currency, discount đã chấp nhận, hoặc một pricing decision có thể tra cứu bất biến. Chọn ranh giới nhỏ nhất vẫn giúp tái dựng kết quả. Nếu chính sách nghiệp vụ chủ động cho phép định giá lại sau khi tạo đơn, thay đổi đó phải là một command và một event mới.

Vì vậy, câu hỏi chuyển giao của bài có câu trả lời cụ thể: replay để dựng lại O-42 dùng quyết định giá được lưu hoặc các đầu vào lịch sử đã định danh; nó không tự dùng rule hiện tại. Chỉ dùng rule mới khi đang xử lý một quyết định mới, hoặc khi ta cố ý chạy phép tính mô phỏng và ghi rõ kết quả ấy không thay thế state nghiệp vụ cũ.

## 5. Event store lưu lịch sử; broker giao event đến subscriber

**Event store** cần ghi nối tiếp và đọc lại event stream có thứ tự của một aggregate. Việc đưa event tới subscriber là một năng lực tích hợp riêng: sản phẩm có thể tích hợp subscription, hoặc hệ thống ghép event store với relay và broker. Sách mô tả Eventuate Local như một cách ghép database, broker và relay.

Khi hệ thống ghép hai vai trò này, kiến trúc có thể trông như một **database đi cùng message broker**: database lưu stream gốc còn broker phân phối event cho service đăng ký. Có thể tự xây bằng cách lưu event trong relational database rồi để subscriber polling, nhưng cách đơn giản này có thể chậm và phải giải quyết thứ tự giao event. Sách cũng nêu các event store/framework chuyên dụng như EventStore, Lagom, Axon và Eventuate; đây là ví dụ trong bối cảnh xuất bản của sách, không phải danh sách khuyến nghị sản phẩm hiện tại.

Phần “lưu lịch sử” và phần “giao message” là hai vai trò khác nhau dù một sản phẩm có thể đảm nhiệm cả hai. Một broker topic chỉ là kho lịch sử nghiệp vụ nếu retention, ordering, danh tính, replay và cách truy xuất của nó được thiết kế đáp ứng các yêu cầu ấy. Việc broker giữ message trong một khoảng thời gian không tự biến nó thành event store cho vòng đời aggregate.

Khi event store dùng relational database, một relay có thể đọc event mới rồi publish ra broker. Cách dò event mới cần tránh một bẫy: ID tăng dần không nhất thiết đồng nghĩa với thứ tự commit. Nếu transaction A tạo event ID 1010 nhưng commit sau transaction B có ID 1020, một publisher chỉ nhớ “đã đến 1020” có thể bỏ sót event 1010. Cách triển khai phải giữ tiến độ theo cách an toàn, chẳng hạn đọc các event chưa published có trạng thái được quản lý, hoặc tail transaction log/CDC với checkpoint phù hợp.

Một cách polling trong sách thêm cột `PUBLISHED`: relay truy vấn các event chưa đánh dấu, sắp theo `event_id`, publish rồi đánh dấu từng event đã gửi. Trình tự này tránh bỏ sót event chỉ vì ID thấp hơn đã commit muộn. Tuy nhiên, nếu relay publish thành công rồi dừng trước khi ghi `PUBLISHED = 1`, lần chạy sau có thể gửi event đó lần nữa. Vì vậy cách này vẫn cần consumer idempotent; cột đánh dấu không biến việc giao message thành exactly-once. Phương án khác là đọc transaction log, như relay Eventuate Local tail MySQL binlog và lưu checkpoint để tiếp tục sau khi khởi động lại.

Nếu cần hiểu kỹ hơn về hai lần ghi ở database và broker, xem bài [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Event store có thể là nơi giữ event gốc, còn outbox là một cách bền vững để phát thông báo trong hệ thống lưu state theo cách thông thường; không nên gộp hai mô hình vì chúng cùng có chữ “event”.

Consumer vẫn có thể nhận lại cùng message. Với store quan hệ, một cách là ghi message ID đã xử lý trong cùng transaction cập nhật aggregate. Với store có transaction hạn chế, ID có thể được gắn vào event được sinh ra. Nhưng command đôi khi không làm đổi state nên không có event thông thường nào để lưu receipt. Sách nêu cách tạo một pseudo-event chỉ nhằm ghi nhận message ID; khi relay phát event này, consumer nghiệp vụ bỏ qua nó vì nó không biểu thị thay đổi domain. “Có event store” không tự bảo đảm subscriber xử lý đúng một lần.

Sách còn mô tả cách deduplicate khác trong framework: mỗi event được gán ID tăng đơn điệu; handler lưu ID cao nhất đã xử lý và bỏ qua event có ID đã gặp. Cách này chỉ an toàn khi thứ tự giao và phạm vi checkpoint khớp với hợp đồng về ID. Nếu consumer xử lý song song hoặc nhận event ngoài thứ tự, một mốc cao nhất toàn cục có thể khiến event đến muộn bị bỏ qua; khi đó cần receipt theo từng message/event hoặc một cơ chế checkpoint phù hợp với từng partition.

### Eventuate Local minh họa cách ghép các thành phần

Chương sách dùng Eventuate Local làm ví dụ, không phải khuôn bắt buộc. Figure 6.9 ghép ba phần: database giữ event và snapshot, broker giao event đến subscriber, relay chuyển event đã lưu sang broker. Database minh họa có ba bảng:

| Bảng | Dữ liệu và vai trò |
| --- | --- |
| `events` | `event_id`, `event_type`, `event_data`, `entity_type`, `entity_id`, `triggering_event`; cột cuối lưu ID message/event đã kích hoạt việc tạo event hiện tại để hỗ trợ chống xử lý lặp |
| `entities` | Khóa ghép `entity_type` + `entity_id`, cùng `entity_version` hiện tại để kiểm tra optimistic locking |
| `snapshots` | Loại và ID entity, `entity_version`, `snapshot_type`, JSON đã serialize, cùng danh sách event kích hoạt snapshot |

Khi đọc aggregate, `find()` lấy snapshot mới nhất nếu có rồi đọc những event có version lớn hơn snapshot; nếu không có snapshot, nó lấy toàn bộ stream. Nó cũng đọc version hiện tại trong `entities`. Khi tạo, `create()` thêm entity cùng các event ban đầu. Khi cập nhật, `update()` append các event mới và dùng compare-and-swap để đổi `entity_version` chỉ khi version hiện tại vẫn bằng version đã đọc; các thao tác nằm trong cùng transaction để state version và event không lệch nhau.

Một event relay chuyển event đã lưu từ database sang broker. Trong ví dụ MySQL, relay kết nối theo replication protocol như một replica, đọc binlog và chỉ publish các thay đổi thêm dòng vào `events`; những loại thay đổi database khác bị bỏ qua. Event được gửi đến topic theo loại aggregate, với aggregate ID làm partition key để giữ thứ tự bên trong một aggregate và cho phép consumer mở rộng theo partition. Relay lưu tên file binlog cùng offset vào topic checkpoint riêng; sau khi khởi động lại, nó đọc checkpoint gần nhất rồi tiếp tục từ vị trí đó. Những chi tiết này thuộc cách Eventuate Local được triển khai, không phải yêu cầu của mọi event store.

Phần client Java của Eventuate cung cấp `AggregateRepository` với `save`, `find`, `update`. Hai thao tác ghi đóng gói vòng đời command và event theo trình tự sau:

| Thao tác | Các bước framework thực hiện |
| --- | --- |
| `save(command)` cho aggregate mới | Tạo aggregate rỗng bằng constructor mặc định → gọi `process(command)` → áp dụng event vừa sinh vào aggregate trong bộ nhớ → append event vào event store; kết quả có ID và version |
| `update(id, command)` cho aggregate đã có | Tải aggregate theo ID → gọi `process(command)` → áp dụng event mới vào aggregate → append chúng vào stream |

Figure 6.10 còn cho thấy aggregate kế thừa `ReflectiveMutableCommandProcessingAggregate`, command implement interface `Command`, event implement `Event`, còn `EventSubscriber` đánh dấu handler đăng ký nhận event. Lớp cơ sở dùng reflection để chuyển command đến `process()` và event đến `apply()`. Listing 6.3 minh họa `Order.process(CreateOrderCommand)` tạo `OrderCreated` và `Order.apply(OrderCreatedEvent)` cập nhật aggregate. Reflection và các lớp generic là chi tiết của client Java; chúng giúp giảm boilerplate nhưng không phải kiến trúc bắt buộc.

Event handler có thể đăng ký subscription bền vững với một ID ổn định. Nếu service đang dừng, broker giữ event theo cơ chế subscription của framework và giao lại khi handler khởi động. Đây là hành vi của Eventuate client, không phải bảo đảm tự động của mọi broker.

## 6. Snapshot rút ngắn đường dựng state

Một aggregate ngắn hạn có vài chục event có thể dựng lại bằng cách đọc cả stream. Một account tồn tại nhiều năm có thể có hàng triệu lần thay đổi; mỗi lần tải nó mà fold từ event đầu tiên sẽ ngày càng tốn thời gian.

Snapshot ghi lại state đã được dựng đến một version cụ thể. Nếu snapshot của O-42 tương ứng version 800, hệ thống tải snapshot đó rồi áp dụng các event từ version 801 trở đi:

~~~text
Snapshot(O-42, version=800)
       + event 801
       + event 802
       + event 803
       = current state
~~~

Snapshot là dữ liệu dẫn xuất để khởi động nhanh hơn, không thay thế chuỗi event gốc. Nó cần ghi đúng aggregate identity, version/checkpoint và dạng schema; nếu snapshot lỗi thời hoặc không đọc được, hệ thống cần có đường phục hồi từ nguồn event. Snapshot cũ phải được nâng cấp hoặc bỏ đi khi cấu trúc state đổi. Nếu một snapshot không thể tái tạo hay kiểm tra, nó đã trở thành một nguồn dữ liệu thứ hai khó kiểm soát.

Aggregate có cấu trúc đơn giản có thể được serialize trực tiếp, chẳng hạn thành JSON. Với object graph phức tạp, sách gợi ý biểu diễn snapshot riêng theo dạng **Memento**: chỉ lưu dữ liệu cần để khôi phục aggregate, thay vì buộc snapshot trùng với từng field nội bộ của code. Dù dùng cách nào, snapshot vẫn phải gắn với đúng version của stream để không bỏ qua hoặc áp dụng lặp event.

Chọn chu kỳ snapshot là một đánh đổi giữa thời gian dựng state, chi phí lưu snapshot và chi phí tạo chúng. Đặt snapshot mỗi một event có thể tốn lưu trữ; chỉ tạo một snapshot sau hàng triệu event có thể không giảm thời gian tải đủ nhiều. Cần đo độ dài stream và mục tiêu latency của aggregate thay vì chọn một con số chung cho mọi loại.

## 7. Schema event sẽ đổi khi hiểu biết về nghiệp vụ thay đổi

Event được lưu lâu khiến schema của chúng cũng tồn tại lâu. Có thể thay đổi ở ba tầng: thêm hoặc bỏ loại aggregate; thêm, bỏ hoặc đổi tên event của aggregate; rồi thêm, xóa, đổi tên hoặc đổi kiểu field trong một event.

Một số thay đổi dễ tương thích hơn, ví dụ thêm một field tùy chọn mà reader cũ có thể bỏ qua. Đổi tên event hay field, bỏ field mà reader còn cần, hoặc đổi kiểu dữ liệu thường đòi hỏi migration của consumer. Mức tương thích thực tế phụ thuộc serializer, default value và cách từng consumer xử lý field lạ/thiếu; không có quy tắc “thêm field là an toàn” cho mọi codec.

| Tầng schema | Thay đổi thường dễ tương thích | Thay đổi thường phá tương thích |
| --- | --- | --- |
| Aggregate type | Thêm một loại aggregate mới | Xóa hoặc đổi tên loại đang được lưu |
| Event type | Thêm một loại event mới | Xóa hoặc đổi tên loại event cũ |
| Field của event | Thêm field mới nếu consumer cũ bỏ qua field chưa biết | Xóa, đổi tên hoặc đổi kiểu field mà consumer cần |

Đây là hướng dẫn để bắt đầu review, không phải kết luận độc lập với serializer. Trước khi phát hành, kiểm tra event thật và từng consumer đang đọc nó.

Một cách quản lý là **upcasting**: khi event phiên bản cũ được tải, một bước chuyển đổi nó sang cấu trúc hiện tại trước khi gọi logic aggregate. Ví dụ, event cũ chỉ lưu `unitPrice`; event mới cần `currency` và `pricingPolicyVersion`. Upcaster có thể cung cấp giá trị mặc định chỉ khi giá trị đó có căn cứ rõ, hoặc truy xuất metadata bất biến tương ứng. Nếu không thể suy ra currency một cách đúng đắn, upcaster không nên tự đoán.

Upcasting giữ event gốc nguyên vẹn và tách việc nâng cấp dữ liệu lịch sử khỏi logic áp dụng event hiện tại. Nhưng nó cũng thêm code vào đường đọc và cần được kiểm tra với event cũ thật. Snapshot có schema riêng nên cũng cần chiến lược tương thích: nâng cấp, tạo lại hoặc bỏ snapshot rồi dựng từ event. Thay đổi diễn giải nghiệp vụ không nên bị giấu dưới một upcaster chỉ nhằm làm JSON hợp lệ.

## 8. Lịch sử bất biến làm dữ liệu cá nhân khó xóa

Giữ lịch sử là một lợi ích của event sourcing, nhưng nó xung đột với yêu cầu xóa hoặc hạn chế lưu thông tin nhạy cảm. Một cờ `deleted=true` che aggregate khỏi màn hình; nó không xóa email đã xuất hiện trong `CustomerRegistered`, cũng không xóa giá trị ấy khỏi projection, backup, broker hoặc log vận hành.

Có vài chiến lược thường được xem xét:

| Cách thiết kế | Cơ chế | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Không đưa PII vào event | Event giữ identity nội bộ và dữ kiện nghiệp vụ tối thiểu; thông tin liên hệ nằm trong kho riêng | Replay có thể cần đọc thêm dữ liệu; kho riêng cũng phải có quy trình xóa |
| Mã hóa dữ liệu nhạy cảm bằng key riêng theo chủ thể | Mã hóa các field PII trước khi ghi event bằng key riêng cho người đó; khi cần xóa, xóa bản ghi key để ciphertext không còn giải mã được (crypto-shredding) | Key store phải thật sự tách biệt; key, ciphertext, backup, cache và bản sao đều cần quản lý; sau khi xóa key, một phần replay có thể không còn khả thi |
| Pseudonymize identity | Dùng UUID/token làm aggregate ID trong event và giữ ánh xạ token–người dùng ở kho riêng; khi xóa, xóa ánh xạ | Token vẫn có thể liên kết ngược nếu bảng ánh xạ còn tồn tại; khóa aggregate dựa trên email có thể lộ PII ở nơi khác |
| Ghi event bù trừ | Ghi fact mới để sửa hoặc vô hiệu hóa ảnh hưởng trong state hiện tại | Event cũ vẫn tồn tại; đây không đồng nghĩa dữ liệu cá nhân đã bị xóa khỏi mọi bản sao |

Không có kỹ thuật nào tự động giải quyết toàn bộ vòng đời dữ liệu. Khi thiết kế, cần lập bản đồ nơi PII có thể xuất hiện: payload, event ID, aggregate key, snapshot, read model, broker retention, backup, tracing và analytics. Cần cân bằng khả năng audit, khả năng replay và yêu cầu lưu/xóa của sản phẩm. Nếu replay cần dữ liệu đã xóa, đó là đánh đổi cần được xác định trước, không phải điều bất ngờ sau này.

## 9. Query khó là lý do read model thường đi cùng event sourcing

Event store thường được tổ chức tốt cho câu hỏi “lấy stream của aggregate O-42”. Nó không nhất thiết trả lời hiệu quả câu hỏi “tìm mọi khách hàng đã dùng hết hạn mức tín dụng” hoặc “hiển thị 20 đơn mới nhất của khách”. Chẳng hạn, hạn mức hiện tại có thể phải được tính bằng cách bắt đầu từ hạn mức ban đầu rồi fold các event điều chỉnh; câu SQL trực tiếp trên một cột `credit_limit` không dùng được nếu cột state hiện tại ấy không tồn tại. Một event store NoSQL có thể chỉ hỗ trợ truy vấn theo primary key, khiến việc lọc trên mọi stream còn khó hơn. Để trả lời, hệ thống có thể phải fold nhiều stream hoặc dựng một bảng/query model riêng.

CQRS giữ một mô hình ghi có thể xử lý quy tắc và một hay nhiều mô hình đọc được dẫn xuất từ event. Những view này có thể được tạo lại từ log nếu sự kiện còn được lưu và phép xử lý đủ tái lập. CQRS là cách tách trách nhiệm đọc và ghi; nó không bắt buộc event sourcing. Một hệ thống có thể giữ state hiện tại trong database và dùng outbox để cập nhật view, trong khi một hệ thống event-sourced có thể bắt đầu với một vài truy vấn trên stream trước khi cần thêm projection.

Validation thuộc phía command trước khi ghi event. Khi một command hợp lệ đã tạo event, projection là consumer của fact đó chứ không phải nơi quyết định chấp nhận hay từ chối nghiệp vụ lần nữa. Nếu projection không hiểu event, nó cần báo lỗi để được sửa hoặc chạy lại; lặng lẽ bỏ event sẽ làm view lệch khỏi lịch sử nguồn.

Mỗi read model có thể dùng dạng dữ liệu phù hợp với truy vấn của nó: bảng quan hệ, document, search index hoặc cấu trúc trong bộ nhớ. Các view có thể ở cùng database với event hoặc ở store khác; view chỉ ở bộ nhớ cũng có thể phù hợp nếu có thể dựng lại sau khi process khởi động lại. Tách store hay giữ nhiều projection làm tăng thêm bước cập nhật, lưu trữ và giám sát, nên bắt đầu từ những câu query thật sự cần trả lời.

Khi rebuild projection, chỉ chạy lại phép biến đổi dữ liệu. Nếu handler có tác dụng phụ bên ngoài, hãy tách tác dụng đó hoặc kiểm soát idempotency để mỗi lần dựng lại không phát sinh hành động thật ngoài ý muốn. Xem [bài về CQRS và projection](/vi/notes/system-design/cqrs-projections-and-query-consistency/) để theo dõi lag, duplicate, ordering và read-your-writes.

## 10. Event sourcing thay đổi cách xử lý đồng thời và tích hợp saga

Hai request cùng cập nhật một aggregate phải append theo version để tránh ghi đè. Mặt khác, subscriber nhận message ít nhất một lần trong nhiều hệ thống; handler cần identity ổn định, dedupe và transaction phù hợp. Nếu event được publish từ event store sang broker, consumer có thể bị gọi lại sau khi hoàn tất xử lý nhưng trước khi xác nhận message. Bảo đảm cần được nói đúng phạm vi: append của một stream, transaction cục bộ hoặc một consumer, chứ không phải “exactly once” cho toàn hệ thống.

Event sourcing cũng có thể phối hợp với saga. Choreography khá tự nhiên: một aggregate phát event, handler ở service khác nhận event và cập nhật aggregate của nó. Nhưng event sourcing dùng event để ghi state transition; choreography đôi khi cũng muốn phát thông báo về một lỗi dù aggregate không đổi state. Hai mục đích này không luôn trùng nhau. Với saga phức tạp, orchestration có thể làm luồng command/reply rõ hơn.

Orchestration tạo thêm một bài toán transaction. Khi saga bắt đầu, service thường phải vừa tạo hoặc cập nhật aggregate nghiệp vụ, vừa tạo saga orchestrator. Sau đó orchestrator phải nhận reply, cập nhật state của saga và phát command tiếp theo; participant phải nhận command, cập nhật aggregate đúng một lần về mặt hiệu ứng và gửi reply bền vững. Event store có transaction chỉ quanh một aggregate không tự làm ba phần này thành một giao dịch ACID chung.

Có một trường hợp khó hơn: participant có thể không tạo được aggregate nào, nên cũng không có aggregate để phát event báo lỗi. Vì vậy cần mô hình hóa chủ đích hai vai trò của event: ghi state transition và truyền kết quả của workflow.

Ranh giới transaction trở thành vấn đề. Với event store quan hệ có thể cùng tham gia một transaction, service có thể lưu event và tạo saga state trong một lần commit. Với store không có transaction chung, một event handler có thể tạo saga sau khi nhận event, nhưng phải chống trùng để không tạo hai saga cho một sự kiện. Tương tự, saga participant cần xử lý duplicate command và gửi reply bền vững. Chương sách minh họa các pseudo-event như `SagaReplyRequested` và `SagaCommandEvent` để ghi lại ý định reply/command trước khi handler gửi message; tên và framework là cách triển khai cụ thể, còn nguyên tắc là không để state đã ghi và message cần phát rơi vào hai nhánh không thể phục hồi.

Sự khác nhau giữa relational và NoSQL event store nằm ở ranh giới transaction. Với relational store có thể dùng chung ACID transaction, `OrderService` lưu event tạo Order và tạo `CreateOrderSaga` trong cùng commit. Với NoSQL store chỉ cập nhật được một aggregate mỗi lần, service có thể lưu Order trước; event `OrderCreated` sau đó kích hoạt handler tạo saga. Vì event có thể được giao lại, handler phải bảo đảm chỉ tạo một saga. Có thể dùng Order ID nếu mỗi đơn chỉ có một saga loại đó, hoặc event ID nếu mỗi event tạo một saga riêng.

Saga orchestrator cũng có thể là một aggregate event-sourced: việc tạo và cập nhật state của saga được ghi thành event như `SagaOrchestratorCreated` và `SagaOrchestratorUpdated`. Khi cần gửi command, orchestrator ghi một `SagaCommandEvent` chứa cả command lẫn channel đích vào event store cùng với thay đổi state của saga. Handler đọc event này rồi gửi message. Nếu handler bị gọi lại, command có thể được gửi nhiều lần; trong ví dụ sách, ID duy nhất của `SagaCommandEvent` cũng được dùng làm message ID, nên mọi lần gửi lại giữ cùng một identity và participant có thể loại bản trùng. Cách này bảo đảm ý định gửi đã được lưu và message sẽ được thử gửi ít nhất một lần, chứ không biến việc giao nhận thành exactly-once. Orchestrator cũng phải khử trùng reply: lưu message ID của reply vào event được tạo khi xử lý reply, rồi dùng lịch sử đó nhận diện lần giao lại.

Ở phía participant event-sourced, command lặp được nhận diện bằng message ID đã lưu cùng các event trước đó, trước khi aggregate chạy command lần nữa. Listing 6.6 chuyển message ID vào thao tác `AggregateRepository.update`; nhờ vậy, ID vẫn được lưu cùng những event do command tạo ra và lần giao lại có thể bị bỏ qua. Ví dụ cũng ánh xạ `AccountDisabledException` thành `AccountDisabledReply` thay vì để lỗi nghiệp vụ biến mất khỏi giao thức reply. Reply cần được ghi bền vững như command. Nếu command không đổi state, aggregate có thể không tạo event domain nào; khi đó handler vẫn lưu `SagaReplyRequested` pseudo-event để một event handler khác dựng reply và gửi nó lên reply channel của orchestrator. Ví dụ trong sách, `AccountingService` xử lý `AuthorizeAccount`, lưu `AccountAuthorized` cùng ý định reply, rồi handler gửi phản hồi cho `CreateOrderSaga`. Pseudo-event ghi lại ý định giao tiếp, không phải thay đổi nghiệp vụ. Cách này hỗ trợ phục hồi và xử lý lặp trong từng ranh giới; nó không bảo đảm exactly-once cho toàn saga.

Để học sâu hơn phần hoàn tác, idempotency, cạnh tranh và khôi phục saga, xem [Saga: bù trừ và invariant nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) và [Saga: cạnh tranh và phục hồi](/vi/notes/system-design/saga-concurrency-and-recovery/).

## 11. Khi nào lịch sử event xứng đáng với chi phí?

Event sourcing hữu ích khi lịch sử nghiệp vụ là dữ liệu có giá trị: cần biết vì sao state hiện tại hình thành, truy vấn state quá khứ, audit thay đổi, hoặc tạo projection mới từ lịch sử. Nó cũng gắn việc tạo domain event với mỗi thay đổi aggregate thay vì để event publication thành một nhánh riêng dễ bị quên. Sách nhóm các lợi ích và chi phí chính như sau:

| Lợi ích | Vì sao có ích | Chi phí tương ứng |
| --- | --- | --- |
| Gắn event domain với thay đổi aggregate | Event store có thể relay event bền vững sau mỗi state change; có nền tảng tích hợp service và ghi người thực hiện để audit | Hệ thống trở thành message-based; delivery vẫn có thể lặp nên handler cần idempotency |
| Giữ lịch sử aggregate | Có thể dựng state tại một thời điểm trong quá khứ bằng cách fold event đến mốc đó | Event và snapshot phải tiến hóa theo thời gian; code phải đọc được lịch sử cũ |
| Event thường dễ serialize hơn object graph | Có thể giảm một phần ma sát object-relational | Event store vẫn cần snapshot và các representation phù hợp cho query |
| Có “cỗ máy thời gian” cho dữ liệu đã ghi | Có thể trả lời câu hỏi mới về hành vi trước đây, như ai đã thêm rồi bỏ sản phẩm khỏi giỏ, nếu các thao tác đó được lưu | Không thể suy ra hành vi chưa từng được ghi; lịch sử chi tiết làm tăng yêu cầu privacy và retention |

Sách nêu năm chi phí cần cân nhắc: mô hình lập trình mới có đường cong học tập; ứng dụng message-based phức tạp hơn; schema event tiến hóa khó; xóa dữ liệu cá nhân khó; và query trực tiếp trên event store thường kém thuận tiện. Đây không phải danh sách để tránh event sourcing bằng mọi giá; nó giúp so yêu cầu về lịch sử với độ phức tạp đội ngũ phải vận hành.

Temporal query dựng lại state bằng cách bắt đầu từ trạng thái ban đầu rồi fold các event đến mốc thời gian cần xem. Nếu hành động chưa từng được ghi, hệ thống không thể suy ra nó. Event dễ serialize hơn một object graph không có nghĩa là query view hay snapshot tự xuất hiện; chúng vẫn cần representation riêng.

Nếu sản phẩm chỉ cần state mới nhất và không có yêu cầu thật về lịch sử, một bảng state hiện tại kèm audit/outbox có thể đơn giản và rẻ hơn event sourcing. Chọn event sourcing khi lịch sử giải quyết một nhu cầu cụ thể đủ giá trị để bù chi phí vận hành store, projection, schema và replay.

Event log nối tiếp có thể nhận các đợt ghi dồn nhanh rồi để projection xử lý theo nhịp riêng; cách đọc tuần tự thường có lợi cho thông lượng ghi. Đây là đặc tính của cách lưu và tải thực tế, không phải cam kết rằng mọi event store sẽ nhanh hơn mọi database. Consumer vẫn phải bắt kịp, còn lag kéo dài có thể làm read model cũ.

| Câu hỏi thiết kế | Nếu câu trả lời là “có” |
| --- | --- |
| Có cần tái dựng vì sao aggregate tới state hiện tại không? | Event history có thể giải quyết một nhu cầu thực |
| Có cần xem state tại một thời điểm trong quá khứ? | Giữ event có thể hỗ trợ temporal query |
| Có nhiều query cần các hình dạng dữ liệu khác nhau? | Có thể dựng read models, nhưng cần tính chi phí CQRS |
| Có thể xác định và lưu đủ dữ kiện cho replay không? | Tính tái lập khả thi hơn |
| Có phương án schema evolution, PII và retention không? | Rủi ro vận hành giảm |
| Có đội ngũ sẵn sàng vận hành store, projection và replay? | Mô hình phù hợp với năng lực hiện có hơn |

Event sourcing không phải là “ghi mọi log thành event” và cũng không phải lựa chọn mặc định cho mọi service. Hãy bắt đầu từ yêu cầu về lịch sử, định nghĩa aggregate cùng thứ tự event, rồi thiết kế rõ khả năng query, nâng cấp, xóa và khôi phục trước khi chọn sản phẩm lưu trữ.

## 12. Tự kiểm tra

**1. Vì sao `PlaceOrder` là command còn `OrderCreated` là event?**  
Command yêu cầu thử một thao tác và có thể bị từ chối. Event ghi lại thay đổi đã được xác nhận, nên chỉ xuất hiện sau khi quy tắc nghiệp vụ chấp nhận command.

**2. O-42 được tạo với giá 120.000 đồng; hôm nay giá là 150.000 đồng. Replay aggregate có nên tự tính lại đơn cũ không?**  
Không. Replay dựng state đã ghi. Event cần giữ quyết định giá hoặc các đầu vào lịch sử đủ để tái lập nó. Nếu muốn thay giá, hãy xử lý một command mới và ghi event mới.

**3. Snapshot version 800 bị hỏng. Có thể dùng nó làm nguồn duy nhất để phục hồi không?**  
Không. Snapshot là dữ liệu dẫn xuất. Nếu event history còn khả dụng, có thể bỏ snapshot lỗi và dựng lại, hoặc dùng snapshot trước đó rồi replay phần còn lại.

**4. Event cũ thiếu field currency. Upcaster có luôn điền USD được không?**  
Không. Chỉ điền giá trị khi có căn cứ chứng minh các event đó dùng USD. Nếu không, upcaster phải dùng metadata lịch sử đáng tin cậy hoặc đánh dấu không thể nâng cấp tự động.

**5. Consumer chạy lại log để rebuild view. Vì sao không được gửi email xác nhận trong cùng handler?**  
Vì rebuild có thể chạy lặp, còn mỗi email là side effect bên ngoài. Tách phép dựng view khỏi side effect hoặc dùng một cơ chế identity/idempotency riêng cho hành động gửi.

**6. `deleted=true` có đảm bảo email của khách đã bị xóa khỏi event history không?**  
Không. Cờ đó chỉ đổi state. Email có thể còn trong payload, snapshot, projection, backup, broker hoặc log. Thiết kế xóa phải bao quát từng bản sao và định danh.

**7. Tại sao không dùng ID tăng dần rồi chỉ đọc event có ID lớn hơn ID cuối đã publish?**  
Vì transaction tạo ID nhỏ có thể commit sau transaction tạo ID lớn. Nếu publisher đã tiến cursor qua ID lớn, event commit muộn có thể bị bỏ qua. Cần một cơ chế theo dõi publication an toàn với commit order.

**8. Mọi event-sourced service có bắt buộc dùng CQRS không?**  
Không. Event sourcing nói về cách ghi lịch sử và khôi phục state; CQRS nói về việc tách mô hình/luồng query và command. Chúng thường kết hợp, nhưng là hai lựa chọn thiết kế riêng.

**9. Một saga được tạo từ `OrderCreated` nhưng event được giao lại hai lần. Cần ngăn điều gì?**  
Không để hai lần xử lý tạo hai saga. Có thể dùng ID saga ổn định từ aggregate hoặc event và lưu trạng thái tạo một cách idempotent.

**10. Cần trả lời transfer question của bài thế nào?**  
Replay O-42 dùng giá và rule version đã được quyết định khi đơn được chấp nhận, không tự dùng rule hiện tại. Nếu nghiệp vụ cần định giá lại, tạo command và event thể hiện quyết định mới; nếu chỉ muốn phân tích tác động của rule mới, chạy mô phỏng ngoài state đã chấp nhận.

## Đọc tiếp

- [CQRS, projection và độ mới của query](/vi/notes/system-design/cqrs-projections-and-query-consistency/) để thiết kế các view dẫn xuất từ event.
- [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) để so sánh event store với outbox.
- [Saga: bù trừ và invariant nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) để theo dõi saga nhiều service.
- [Saga: cạnh tranh và phục hồi](/vi/notes/system-design/saga-concurrency-and-recovery/) để xử lý retry, message trùng và recovery.

## Tài liệu tham khảo

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 3 “Data Models and Query Languages”, mục “Event Sourcing and CQRS” và phần Summary, PDF vật lý tr.125–132. Bài dùng phần event sourcing, event log, thứ tự projection, tính tái lập, dữ liệu bên ngoài, side effect và quyền riêng tư; phần data model khác đã được route sang Database/Go.
- [Microsoft Learn: Event Sourcing pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/event-sourcing), đối chiếu ranh giới giữa event store và broker, thứ tự stream theo entity, projection, snapshot và optimistic concurrency; truy cập ngày 28/11/2026.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, chương 6 “Developing business logic with event sourcing”, PDF vật lý tr.213–249 (sách tr.183–219). R0213 đối chiếu Figures 6.1–6.5: giới hạn của persistence truyền thống, event stream theo aggregate, quy tắc mỗi state change phải có event, và cách tách xử lý command khỏi áp dụng event. R0221 đối chiếu Listings 6.1–6.2, Figures 6.6–6.8 và Table 6.1: vòng đời aggregate Order, optimistic locking, polling/transaction-log tailing, snapshot và mức tương thích schema. R0229 đối chiếu Figures 6.9–6.10 và Listing 6.3: lựa chọn event store, xóa dữ liệu, truy vấn, schema Eventuate Local, relay/checkpoint và client Java. R0237 đối chiếu Listings 6.4–6.5, phần mở đầu Listing 6.6 và Figures 6.11–6.12: thao tác repository, subscription bền vững, tạo saga và participant reply. R0245 đối chiếu phần còn lại của Listing 6.6, Figure 6.13 và Summary: command/reply idempotency, state của orchestrator, phát command ít nhất một lần, khử trùng message và tổng kết chương. Trang 250 mở chương truy vấn và thuộc work order kế tiếp. Các chi tiết Eventuate/Java là ví dụ, không phải khuôn bắt buộc.
