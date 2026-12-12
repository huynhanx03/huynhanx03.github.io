---
title: "Case study: thiết kế backend đặt hàng qua ba mức tải"
category: "System Design"
tags: ["system-design", "backend", "microservices", "architecture", "case-study"]
description: "Thiết kế cùng một luồng đặt hàng ở ba mức tải; nối yêu cầu, ranh giới nghiệp vụ, transaction, consistency, failure, triển khai và bằng chứng vận hành thành một quyết định có thể giải thích."
updated: 2026-11-28
translationKey: "system-design/backend-design-case-study"
draft: false
---

Thiết kế backend không bắt đầu bằng câu hỏi “dùng bao nhiêu service?”. Ta bắt đầu từ việc người dùng cần làm gì, trạng thái nào phải đúng, tải đến theo cách nào và đội có thể vận hành hệ thống ra sao. Cùng một sản phẩm có thể cần kiến trúc khác khi quy mô, tổ chức hoặc mức nhất quán thay đổi.

Bài này dùng một hệ thống đặt hàng giả định để nối các kiến thức đã học. Ta sẽ giữ nghiệp vụ giống nhau, thay đổi ba bộ ràng buộc rồi quan sát phần nào của thiết kế thật sự cần đổi. Các con số là dữ liệu minh họa, không phải benchmark hay ngưỡng mà một sản phẩm thực phải đạt.

Nếu cần nền, đọc [yêu cầu backend và thuộc tính chất lượng](/vi/notes/system-design/backend-requirements-and-quality-attributes/), [capacity, latency và queueing](/vi/notes/system-design/capacity-latency-and-queueing/), [bounded context và ownership](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) cùng [ranh giới service và khả năng phát hành độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/). Các bài [transaction và ACID](/vi/notes/database/acid/), [saga và compensation](/vi/notes/system-design/sagas-compensation-and-business-invariants/), [tách database và migration](/vi/notes/system-design/database-decomposition-and-data-migration/), [kiểm thử phân tán](/vi/notes/system-design/distributed-testing-and-contract-confidence/) và [observability](/vi/notes/system-design/observability-slos-and-incident-reasoning/) giải thích sâu các cơ chế được dùng ở đây.

## 1. Thiết kế là lựa chọn có căn cứ, không phải vẽ sơ đồ trước

Một sơ đồ có nhiều box không chứng minh hệ thống giải quyết được bài toán. Với mỗi thành phần, ta cần nêu yêu cầu nào buộc nó tồn tại, state nào nó sở hữu, điều gì xảy ra khi nó chậm hoặc hỏng, và bằng chứng nào cho thấy cách làm đang đáp ứng nhu cầu.

Kiến trúc microservice có thể mở rộng lựa chọn và quyền tự chủ, nhưng đồng thời tăng số quyết định và chi phí phối hợp. Nếu domain còn chưa hiểu, ranh giới service rất dễ phải đổi nhiều lần. Một modular monolith có thể là nơi an toàn hơn để học domain trước khi tách process.

Burns minh họa sự đổi ranh giới này bằng hai hình: monolith đặt các chức năng trong một ứng dụng được phối hợp chặt; microservice tách chúng thành các process giao tiếp qua API. Service tập trung vào một chức năng và đội nhỏ có thể phát triển, phát hành độc lập; contract API ổn định giảm việc hai đội phải đồng bộ lịch thay đổi. Tách service cũng cho phép chọn cách scale theo tải của từng phần: replica stateless thường dễ nhân ngang hơn, còn stateful cần thêm cách chia sẻ state hoặc sharding. Đổi lại, lỗi đi qua mạng, nhiều kiểu giao tiếp và quan hệ điều phối khiến việc tái hiện sự cố, debug và thiết kế toàn hệ khó hơn. Những lợi ích này phụ thuộc vào contract, owner và năng lực vận hành; chỉ tách process không tự tạo ra chúng.

Các nguyên tắc microservice nên được nhìn như một hệ thống hỗ trợ lẫn nhau, không phải checklist áp dụng riêng lẻ. Boundary theo nghiệp vụ chỉ có ích khi service giữ dữ liệu và quyết định của mình, đội có quyền vận hành nó, contract cho phép triển khai độc lập, còn automation và observability giúp phát hiện vấn đề. Tổ chức có thể điều chỉnh cách thực hiện theo bối cảnh; nếu bỏ một nguyên tắc, cần hiểu phần lợi ích nào mất đi và cách nào bù lại.

Figure 12-1 đặt bảy nguyên tắc quanh mục tiêu **small autonomous services**: model theo business concept, tự động hóa, ẩn implementation detail, decentralize quyết định, deploy độc lập, cô lập failure và tăng khả năng quan sát. Hình là bản đồ các ý bổ trợ cho nhau, không phải sơ đồ yêu cầu phải tách thành bảy thành phần riêng.

## 2. Ba bộ dữ liệu tải để so sánh cùng một bài toán

Giả sử hệ thống bán hàng có ba tình huống. Các con số dưới đây chỉ giúp ta suy luận theo cùng một bộ input:

| Tình huống | Tải và tổ chức giả định | Điều cần giữ đúng |
|---|---|---|
| Khởi đầu | Tối đa 5 lần đặt hàng mỗi giây, một đội nhỏ, một region | Không tạo hai đơn cho một request; không bán vượt tồn kho |
| Tăng trưởng | 200 request/giây bình thường, burst 2.000/giây; năm đội cần phát hành độc lập | Giữ giới hạn tồn kho, chịu được backlog hữu hạn và theo dõi trạng thái đơn |
| Flash sale | 20.000 lần thử/giây cho một SKU chỉ có 500 món | Chỉ tối đa 500 reservation thành công; request còn lại bị từ chối hoặc xếp chờ có giới hạn |

Tải trung bình không kể hết câu chuyện. Một SKU rất nóng có thể quá tải một phần nhỏ của hệ thống trong khi phần còn lại nhàn rỗi. Tương tự, yêu cầu năm đội phát hành độc lập là áp lực tổ chức, không phải bằng chứng rằng database cần năm engine khác nhau.

## 3. Viết invariant trước khi chọn service boundary

Khách gửi `CreateOrder` gồm customer, SKU, quantity và một idempotency key. Hệ thống phải đảm bảo cùng key không tạo hai đơn; một SKU không thể bị reserve nhiều hơn số lượng cho phép; thanh toán không được capture cho đơn đã bị từ chối; người dùng có thể biết đơn đang ở trạng thái nào.

Đây là invariant cần giữ trong mọi kiến trúc. Tải thay đổi có thể làm latency hoặc mức độ sẵn sàng khác đi, nhưng nếu nghiệp vụ không cho phép oversell thì không thể bỏ điều kiện đó chỉ để mọi region tự ghi độc lập.

## 4. Model theo business concept, không theo loại bảng

Các khái niệm chính có thể là Order, Inventory Reservation, Payment và Fulfillment. Chúng có lifecycle khác nhau: đơn được tạo, reservation được chấp nhận hoặc từ chối, payment được authorize/capture/refund, còn fulfillment được đóng gói và giao.

Một boundary tốt giữ dữ liệu cùng các quyết định làm state đó hợp lệ. Không chia service thành “controller service”, “database service” và “business logic service” nếu đó chỉ là các lớp kỹ thuật của cùng một capability. Ranh giới phải phản ánh nghiệp vụ có thể giải thích và có team chịu trách nhiệm.

Domain-Driven Design gọi một vùng có chung model và ngôn ngữ nghiệp vụ là **bounded context**. Ta có thể dùng context để tìm các boundary tiềm năng, rồi kiểm tra xem dữ liệu, invariant và quyết định nghiệp vụ nào nên được giữ cùng nhau. Một bounded context không tự động phải trở thành một process hay microservice: nếu domain còn chưa rõ hoặc chưa cần phát hành độc lập, nó vẫn có thể là module bên trong monolith.

## 5. Ẩn dữ liệu nội bộ sau hợp đồng có ý nghĩa

Consumer cần yêu cầu reserve stock, không cần biết Inventory lưu bảng nào, dùng cache gì hay phân vùng vật lý ra sao. Contract nên nói rõ input, kết quả, lỗi, timeout, idempotency và nghĩa của một reservation đã hết hạn.

Nếu caller truy vấn trực tiếp bảng của Inventory, service không thể đổi schema độc lập. API hay event không tự tạo boundary tốt; contract vẫn phải giữ business behavior ổn định và không biến mọi chi tiết nội bộ thành public interface. Hợp đồng REST hoặc RPC đều có thể ẩn implementation nếu giữ ranh giới rõ; tránh phụ thuộc chặt vào client stub được sinh theo cách khiến consumer và provider luôn phải đổi cùng lúc. Reporting lấy dữ liệu qua projection hoặc data pump/event pump, không qua quyền đọc thẳng database nghiệp vụ. Khi phù hợp, API ít phụ thuộc công nghệ cụ thể cũng giúp service tự do đổi stack; ranh giới rõ quan trọng hơn việc ép mọi service dùng cùng một kiểu giao tiếp.

## 6. Autonomy cần đi cùng ownership và cách phối hợp

Đội Order chịu trách nhiệm lifecycle đơn; đội Inventory giữ invariant tồn kho; đội Payments xử lý trạng thái của payment provider. Đội có quyền tự chọn cách triển khai bên trong phạm vi đó, nhưng phải thống nhất contract và cách xử lý lỗi ở ranh giới.

Khi một lựa chọn ảnh hưởng cả tổ chức — ví dụ API công khai, tiêu chuẩn bảo mật hay nền tảng dùng chung — cần cơ chế governance liên đội. Với quyết định dễ đảo ngược trong một service, trao quyền cho owner giúp tránh chờ phê duyệt tập trung. Self-service deploy, test và development giảm phụ thuộc vào đội trung gian. Internal open source có thể cho người ngoài owner sửa service, nhưng cần công cụ và trách nhiệm review. Tổ chức đội theo domain để Conway’s law phản ánh ranh giới nghiệp vụ; technical group có thể giữ hướng chung mà không tập trung mọi quyết định vào một kiến trúc sư.

Cũng cần nhìn xem quyết định có đang bị kéo ngược về một trung tâm hay không. Một ESB hoặc workflow orchestrator có thể gom business logic vào middleware rồi để service thành nơi thực thi thụ động. Giữ quyết định nghiệp vụ cùng dữ liệu ở service owner; choreography có thể hỗ trợ quyền tự chủ đó, nhưng phải tính đến việc luồng phân tán khó theo dõi hơn. Nếu dùng orchestration để làm rõ một quy trình, đừng để coordinator chiếm quyền sở hữu state và quy tắc của các domain khác.

## 7. Khởi đầu: modular monolith với transaction ngắn

Ở bộ tải nhỏ, một ứng dụng modular có thể chứa module Order, Inventory, Payments và Fulfillment, cùng một relational database. Ta giữ module boundary trong code và quyền truy cập; cùng deploy không có nghĩa mọi module được gọi trực tiếp vào bảng của nhau.

Trong một transaction local, ứng dụng có thể tạo order pending và reserve stock bằng điều kiện nguyên tử như `available >= quantity`, rồi ghi reservation. Nếu điều kiện không thỏa, transaction không tạo đơn được xác nhận. Không cần thêm network call hay queue cho mỗi bước nếu một transaction ngắn đã giữ invariant và hệ thống còn trong năng lực hiện tại.

## 8. Không giữ transaction database mở khi gọi payment provider

Payment provider ở ngoài database và có thể timeout sau khi đã xử lý request. Gọi mạng khi đang giữ lock inventory sẽ kéo dài transaction, giữ tài nguyên và tạo kết quả chưa biết nếu response thất lạc.

Thay vào đó, ghi trạng thái `PENDING_PAYMENT` và một command bền trong database transaction, rồi worker gọi provider với idempotency key. Khi có kết quả, chuyển state trong transaction mới. Nếu payment thất bại, release reservation hoặc đưa đơn vào quy trình cần xử lý; không giả định rollback local đã đảo được thao tác ở provider.

## 9. Tách transaction theo state machine nhìn thấy được

Một luồng có thể là `PENDING_STOCK → PENDING_PAYMENT → CONFIRMED`, hoặc sang `REJECTED` hay `CANCELLED`. Mỗi bước có owner, điều kiện chuyển và hành động khi timeout. Người dùng có thể nhận response “đã tiếp nhận, còn xử lý” thay vì server giữ kết nối trong khi chờ mọi dependency.

Nếu quyết định nghiệp vụ đòi kết quả đồng bộ ngay, vẫn phải đặt timeout và mô tả kết quả chưa biết. Timeout không chứng minh provider chưa charge; client cần truy vấn trạng thái theo order hoặc idempotency key trước khi gửi yêu cầu mới.

## 10. Khi nào tách process đem lại lợi ích thật?

Tách module thành service có ích khi có lý do cụ thể: đội khác cần chịu trách nhiệm và phát hành độc lập; một workload cần scale riêng; hoặc boundary hiện tại gây phối hợp và lỗi đo được. Nếu chỉ đổi tên module thành service nhưng nhiều consumer vẫn đọc chung bảng, coupling chưa biến mất.

Tách từng capability nhỏ giúp giới hạn phạm vi học hỏi. Bắt đầu từ phần có contract, owner và cách migration rõ; đừng chia toàn bộ hệ thống cùng lúc vì một sơ đồ trông đối xứng.

Khả năng scale riêng cũng khác nhau theo loại workload. Service stateless thường có thể thêm replica ngang; service giữ state cần cơ chế chia sẻ state hoặc sharding trước khi mở rộng. Tách process tạo quyền lựa chọn cách scale, chứ không làm mọi service tự nhiên dễ scale.

## 11. Mức tăng trưởng: Order, Inventory và Payment có owner riêng

Giả sử số đội tăng và Inventory có workload khác hẳn luồng đọc Order. Ta có thể đưa Inventory ra service riêng, còn Fulfillment và Notifications vẫn ở trong module hoặc service hiện có. Không cần tách mọi capability chỉ vì đã tách một capability.

Order sở hữu đơn và trạng thái quy trình. Inventory sở hữu số lượng khả dụng và reservation. Payment giữ trạng thái giao tiếp với provider. Reporting đọc projection, không ghi vào database giao dịch của các service này. Mỗi service có quyền với state của mình; dữ liệu consumer cần đọc được cung cấp qua contract hoặc projection.

## 12. Luồng bất đồng bộ có thể hấp thụ burst nhưng đổi trải nghiệm

`POST /orders` có thể ghi request cùng message vào outbox trong một transaction ngắn, rồi trả `202 Accepted` kèm `order_id`. Worker gửi lệnh reserve tới Inventory. Inventory kiểm tra tồn và ghi reservation một lần; kết quả được gửi lại. Orchestrator hoặc state machine của Order cập nhật trạng thái rồi mới yêu cầu Payment.

Queue làm phẳng burst trong giới hạn capacity, nhưng không tạo năng lực xử lý vô hạn. Nếu tốc độ đến luôn cao hơn tốc độ xử lý, backlog và tuổi message vẫn tăng. Hệ thống cần giới hạn admission, theo dõi queue age, retry có giới hạn và dead-letter/recovery rõ ràng. User cần endpoint hoặc notification để xem đơn đang chờ hay đã bị từ chối.

## 13. Idempotency và outbox bảo vệ ranh giới khỏi retry

Client có thể retry vì mất response; broker cũng có thể giao message lại. Order Service nên lưu idempotency key cùng kết quả đã tạo. Consumer cần lưu event ID hoặc version đã xử lý để không áp dụng cùng một reservation hai lần.

Outbox giúp ghi state và ý định phát message trong cùng database transaction; publisher gửi message sau đó và có thể retry. Outbox không biến toàn quy trình thành một transaction phân tán: consumer vẫn phải idempotent, queue có thể chậm, và state trung gian cần được theo dõi.

## 14. Mức flash sale: tải tập trung vào một SKU

Giả sử có 20.000 request/giây cùng muốn mua một SKU còn 500 món. Thêm instance cho Order không làm inventory tăng lên. Nút thắt nằm ở việc quyết định thứ tự reservation cho cùng một key.

Inventory vẫn là authority cho SKU. Có thể định tuyến các reservation của SKU về một owner/partition ghi được, dùng thao tác cập nhật có điều kiện hoặc phân bổ trước một số lượng hữu hạn cho các vùng/worker. Mỗi hướng giữ invariant bằng cách khác và có giới hạn; queue giúp điều tiết request nhưng không biến 20.000 lần thử thành 20.000 thành công.

## 15. Phân biệt đường đọc nhanh với quyết định ghi đúng

Trang sản phẩm có thể hiển thị projection tồn kho trễ vài giây nếu người dùng chấp nhận nhìn thấy con số cũ. Khi checkout, Inventory vẫn phải kiểm tra lại nguồn có thẩm quyền và xác nhận reservation mới.

Tách projection đọc khỏi write authority giúp scale query mà không buộc mọi lượt xem đi qua service inventory chính. Nhưng nếu UI hứa “còn đúng 1 món” trong khi projection trễ, cách diễn đạt cũng phải phản ánh khả năng thay đổi trước khi checkout hoàn tất.

## 16. Consistency và availability có thể tạo lựa chọn khác nhau

Nếu một SKU được ghi độc lập ở nhiều region nhưng hệ thống phải đảm bảo toàn cục không bao giờ bán vượt tồn, các region cần phối hợp hoặc được cấp quota riêng. Phối hợp đồng bộ có thể thêm latency và làm write không khả dụng khi mất kết nối giữa vùng; quota cục bộ có thể để hàng còn ở vùng khác nhưng vùng này báo hết.

Không có thiết kế nào vừa bỏ mọi coordination, vừa có mọi region ghi tự do, vừa đảm bảo một tổng tồn kho tức thời duy nhất khi partition mạng. Chọn yêu cầu nghiệp vụ trước: có thể chấp nhận báo “hết hàng” sớm hơn, đợi region khác trả lời, hay chỉ cho một owner nhận write?

## 17. Phân lập lỗi ở dependency

Với mỗi call Order → Inventory, Inventory → Payment, và service → broker, ghi rõ timeout, kết quả nếu request đã tới nhưng response mất, hành động retry và trạng thái trả cho customer. Remote call không giống function call local: network có thể đứt sau khi downstream đã ghi state. Client library nên giúp dùng contract dễ hơn nhưng không được che giấu lỗi mạng như thể đây là lời gọi local. Khi một dependency hỏng, xác định customer thấy gì và có nên tiếp tục giảm functionality hay từ chối nhanh.

Timeout budget, retry có backoff, circuit breaker, bulkhead hoặc xử lý bất đồng bộ giúp giới hạn ảnh hưởng, nhưng mỗi cơ chế có thể đổi thành lỗi nhanh hơn, tồn backlog hoặc trạng thái pending lâu hơn. Cần có đường khôi phục để biết bước nào đã thành công.

## 18. Độc lập triển khai cần contract tương thích

Order Service phải có thể deploy mà không buộc Inventory hay Payment deploy cùng lúc. Thêm field hoặc event mới trước khi yêu cầu consumer dùng nó; chỉ xóa format cũ sau khi có bằng chứng không còn consumer. Consumer-driven contract, migration hai bước và canary giúp tìm lỗi trước khi mở rộng ảnh hưởng.

Một process/container cô lập cho mỗi service có thể giảm side effect của deploy này lên process khác, nhưng tăng số process cần quản lý. Blue/green hoặc canary tách deploy khỏi việc bật release cho người dùng. Consumer tự chọn lúc chuyển sang phiên bản mới; consumer-driven contract giúp phát hiện breaking change trước đó. Khi thay đổi không tương thích, có thể duy trì hai phiên bản contract trong thời gian chuyển đổi, theo dõi consumer còn dùng phiên bản cũ rồi mới gỡ nó. Độc lập triển khai là năng lực của tổ chức và contract, không chỉ là việc gắn một container cho mỗi module.

Newman còn nêu mô hình **mỗi service trên một host** như một cách giảm ảnh hưởng khi deploy một service; cái giá là phải quản lý thêm máy và đơn vị vận hành. Đây là một lựa chọn isolation trong bối cảnh sách, không phải yêu cầu mọi service hiện nay phải có một host riêng. Sách cũng cảnh báo các tích hợp sinh stub gắn chặt client với server, như cách dùng Java RMI: nếu đổi API buộc provider và mọi consumer cùng sinh lại code rồi phát hành đồng thời, contract vẫn chưa cho phép triển khai độc lập.

## 19. Automation làm giảm chi phí của nhiều moving parts

Khi số service và môi trường tăng, build, test, cấu hình, deploy và rollback cần lặp lại theo cách chuẩn. Một lệnh deploy nhất quán, environment definitions rõ và image bất biến giúp so sánh được môi trường, lặp lại thao tác và giảm lỗi do bước tay.

Environment definition giúp chỉ rõ khác biệt giữa dev, test và production mà vẫn giữ cùng cách deploy. Custom image có thể làm deploy lặp lại nhanh hơn; immutable server giảm thay đổi không ghi lại trên máy đang chạy. Automation cần phản hồi nhanh: test nào thất bại, phiên bản nào đang chạy, database migration nào đã áp dụng, và rollback có giữ được state không? Tự động hóa một quy trình không an toàn chỉ làm lỗi xảy ra nhanh hơn.

## 20. Observability cần theo được một đơn hàng xuyên hệ thống

Dùng order ID làm business identifier và correlation/trace ID để nối request, event, log và spans. Theo dõi tỷ lệ đặt thành công, reservation bị từ chối, payment chưa rõ kết quả, queue age, retry, độ trễ từng dependency và thời gian đơn nằm ở mỗi state.

Health check “process sống” không chứng minh người dùng mua được hàng. Synthetic transaction có thể chạy flow thử với account và payment sandbox được kiểm soát; dữ liệu thử không được kích hoạt giao hàng thật. Gom log và metric từ nhiều service để lần từ triệu chứng phía khách hàng tới dependency gây ra nó; theo dõi semantic transaction thay vì suy ra sức khỏe toàn hệ thống từ một máy. Chọn SLO theo trải nghiệm cần có rồi đặt alert dựa trên ảnh hưởng, không chỉ CPU từng máy.

## 21. Bằng chứng để quyết định mở rộng

Trước khi tăng độ phức tạp, đo bottleneck: request volume, hot key, p95/p99 latency, database lock/wait, consumer lag, error rate, deploy failure và thời gian đội xử lý incident. Nếu một endpoint đọc nóng nhưng write còn nhẹ, có thể scale cache/projection trước khi tách thêm service. Nếu nhiều đội bị khóa vào release cùng nhau, contract và ownership có thể là vấn đề chính.

Mỗi lần thay đổi cần có giả thuyết, metric dự kiến, giới hạn blast radius, điều kiện dừng và cách quay lại. Sơ đồ cần gắn với quyết định và evidence; đừng thêm broker, shard hay service nếu chưa xác định vấn đề nào nó xử lý.

## 22. Pattern dùng chung giúp đội không tự xây lại mọi thứ

Distributed Systems nhấn mạnh rằng sidecar, ambassador, sharded service, FaaS và work queue có thể trở thành pattern reusable thay vì mỗi developer tự xây lại từ đầu. Khi dùng middleware, giữ business logic và data gần service owner; enterprise service bus hoặc một orchestrator trung tâm có thể hút logic về một nơi và biến service thành endpoint thụ động. Choreography với middleware đơn giản và endpoint có logic riêng là một lựa chọn, không phải luật cho mọi workflow. Pattern và abstraction có thể mở rộng nhóm người làm được hệ phân tán, nhưng một abstraction cũng có thể che giấu failure mode.
Chương kết luận đặt các pattern đó vào bối cảnh chuyển đổi số: API và service ngày càng phục vụ ứng dụng di động, IoT và những hệ thống quan trọng hơn. Tầm quan trọng tăng lên đòi hỏi redundancy, fault tolerance và high availability; business đồng thời cần phát hành nhanh, lặp lại và thử giao diện mới. Nhưng xây, cập nhật và vận hành hệ phân tán vẫn tốn kém, trong khi người có đủ kinh nghiệm còn ít. Trong bối cảnh ấn bản, Burns xem container và container orchestration như một lớp abstraction mới — giống vai trò của compiler/ngôn ngữ lập trình, rồi OOP và managed code — có thể đóng gói thực hành của chuyên gia để nhiều developer hơn tạo được hệ thống.

Vì vậy, lời kết khuyến khích cộng tác trên các implementation chuẩn, dùng lại được, thay vì mỗi người tự xây lại canonical pattern. Đây là hướng đi mà tác giả kỳ vọng, không phải cam kết rằng công cụ tự làm hệ thống an toàn. Abstraction giảm việc phải tự ghép từng mảnh, nhưng đội vẫn phải hiểu owner, state, contract, giới hạn và cách pattern hỏng.

Ở cuối phần Adapter, Burns bổ sung một giá trị ít thấy trên sơ đồ: pattern tạo ngôn ngữ chung để developer học từ kinh nghiệm của nhau, cùng chia sẻ lời giải và hình thành cộng đồng thực hành. Vì vậy, một pattern tốt thường gói cả cách suy nghĩ và các giới hạn đã biết; copy code mà không hiểu điều kiện áp dụng thì chưa phải là reuse an toàn.

Chọn pattern theo yêu cầu: sidecar/ambassador có thể tách trách nhiệm hỗ trợ network; queue điều tiết workload; sharding chia dữ liệu nhưng thêm routing và rebalancing; FaaS giảm phần vận hành nhưng có giới hạn nền tảng. Reuse implementation không thay thế việc hiểu contract, state và recovery.

## 23. Khi nào chưa nên dùng microservice?

Nếu domain mới, team chưa hiểu boundary hoặc hệ thống còn nhỏ và deploy chung không cản trở công việc, modular monolith giúp học với ít moving parts hơn. Với greenfield, ta chưa có cấu trúc sẵn để tách và domain thường còn mới; bắt đầu monolithic rồi tách khi boundary ổn định có thể an toàn hơn. Thực hành thủ công có thể đủ cho một hoặc hai service nhưng không nhất thiết đủ cho năm hay mười service. Khi số lời gọi tăng, CPU/RAM metric đơn lẻ cũng không cho ta biết toàn hệ thống hoạt động ra sao.

Đừng chờ tới khi mọi vấn đề xuất hiện mới chuẩn bị logging, test và deploy. Nhưng cũng đừng xây platform lớn chỉ vì có thể một ngày sẽ cần. Tiến từng bước để biết tổ chức có khả năng học và vận hành thay đổi đó hay không.

Để minh họa, Newman nhắc REA và Gilt đã mất thời gian xây công cụ cùng thực hành vận hành trước khi có thể quản lý nhiều service tốt. Đây là trải nghiệm của các tổ chức trong bối cảnh xuất bản, không phải chuẩn đo số service mà mọi đội phải đạt. Bài học là xem cả mức sẵn sàng và khả năng thay đổi của tổ chức, rồi mở rộng cách làm theo từng bước.

## 24. Ba kiến trúc cho cùng hệ thống

| Lựa chọn | Boundary và dữ liệu | Điều phù hợp | Chi phí cần chấp nhận |
|---|---|---|---|
| Modular monolith | Module nghiệp vụ rõ, một deployable, transaction local khi cần | Đội nhỏ, domain đang học, tải chưa cần scale riêng | Deploy chung; cần enforce module boundary và test |
| Một số service tách chọn lọc | Owner/database riêng cho capability có lý do; contract và async workflow | Team/release/workload có nhu cầu khác nhau | Network failure, saga state, observability và automation |
| Service estate lớn, hot inventory | Owner theo SKU/partition, queue admission, projection đọc, quota hoặc coordination | Flash workload và tổ chức có platform/operational capacity | Routing, backlog, capacity, cross-region trade-off và trực vận hành |

Không có lựa chọn nào là đích trưởng thành bắt buộc. Chọn cấu hình nhỏ nhất đáp ứng yêu cầu đã xác nhận và cho phép đổi khi evidence cho thấy giả định cũ không còn đúng.

## 25. Worked example: theo một request từ checkout đến kết quả

**Dữ liệu giả định xuyên trace:** `request_id=R-81`, `customer_id=C-9`, `sku=SKU-RED`, `quantity=1`, `idempotency_key=K-81`; Order Service tạo `order_id=O-42`. Kho ban đầu có 500 món, còn payment provider có thể trả lời chậm. Đây là dữ liệu tổng hợp để minh họa.

Các ID không thay thế nhau. `R-81` nối log và message của một lần xử lý; `K-81` giúp API nhận ra client đang gửi lại cùng yêu cầu; `O-42` định danh đơn; `cmd-42-v1` định danh command `ReserveInventory`; `evt-42-v1` định danh event `OrderConfirmed`. Cả command ID lẫn event ID đều giữ nguyên khi cùng message được giao lại. Hậu tố `v1` ở đây là một phần của nhãn ID, không thay cho version của O-42, vốn chỉ thứ tự cập nhật riêng của aggregate. Payment dùng một idempotency key riêng, ổn định cho thao tác của đơn này, chẳng hạn `pay:O-42`.

1. **API nhận yêu cầu.** API xác thực caller, kiểm tra dữ liệu và tìm kết quả theo `K-81`. Nếu client gửi lại cùng key, API trả lại O-42 đang có thay vì tạo đơn khác. `request_id` có thể khác giữa hai lần HTTP; idempotency key vẫn chỉ cùng một yêu cầu nghiệp vụ.
2. **Order ghi trạng thái và yêu cầu giữ hàng.** Trong ví dụ này, Order điều phối Saga: nó lưu trạng thái hiện tại rồi quyết định command tiếp theo dựa trên kết quả nhận được. Trong một transaction database, Order ghi O-42 ở trạng thái `PENDING_STOCK` và thêm command `ReserveInventory` vào outbox với `message_id=cmd-42-v1`, `aggregate_id=O-42` và `correlation_id=R-81`. Command là yêu cầu Inventory quyết định có thể giữ hàng hay không; nó chưa phải bằng chứng rằng hàng đã được giữ. Hai hàng cùng commit hoặc cùng rollback.
3. **API nói đúng điều nó biết.** Sau commit, API có thể trả `202 Accepted`, `order_id=O-42`, trạng thái `PENDING_STOCK` và URL tra cứu. Response xác nhận Order đã tiếp nhận yêu cầu; nó chưa xác nhận Inventory giữ được hàng hay Payment đã xử lý. Nếu database chưa commit, API không được báo đã tiếp nhận bền vững.
4. **Relay chuyển command sang Kafka.** Relay đọc outbox đã commit, publish `ReserveInventory` với key `O-42`, nhận broker acknowledgement theo cấu hình rồi mới đánh dấu hàng đã gửi. Nếu relay dừng sau khi broker nhận command nhưng trước khi lưu dấu, lần chạy sau có thể gửi lại cùng `message_id`; Inventory phải chịu được duplicate. Key có thể đưa các message của O-42 vào cùng partition, nhưng worker xử lý song song vẫn có thể làm hiệu ứng hoàn tất sai thứ tự. Broker acknowledgement cũng chưa chứng minh Inventory đã xử lý command.
5. **Inventory giữ hàng trong transaction của chính nó.** Consumer mở transaction tại database Inventory, ghi `cmd-42-v1` vào inbox với ràng buộc duy nhất, rồi dùng điều kiện nguyên tử để reserve một món. Inbox, reservation và hàng outbox cho kết quả `InventoryReserved` hoặc `InventoryRejected` cùng commit. Sau đó consumer mới commit offset đã xử lý liên tục tới đó. Nếu command được giao lại, inbox ngăn reserve lần hai. Inventory phát kết quả qua outbox của chính nó, không bằng cách Order ghi thẳng vào database của Inventory.
6. **Order điều phối bước Payment, còn Payment sở hữu kết quả provider.** Order xử lý kết quả Inventory, ghi message ID vào inbox và cập nhật state trong cùng transaction. Nếu hết hàng, đơn chuyển sang `REJECTED`; nếu giữ hàng thành công, Order chuyển sang `PENDING_PAYMENT` và ghi command `AuthorizePayment` vào outbox. Payment Service gọi provider ngoài transaction database với key `pay:O-42` nếu provider hỗ trợ idempotency; nếu không, adapter phải đối soát trước khi thử lại. Timeout để lại kết quả chưa biết, không phải từ chối. Khi Payment biết kết quả, nó commit trạng thái payment và event `PaymentAuthorized` hoặc `PaymentDeclined` vào outbox cục bộ.
7. **Order xác nhận kết quả hoặc bắt đầu bù trừ.** Order xử lý event Payment trong inbox và transaction riêng. Khi Payment xác nhận, Order ghi `CONFIRMED` cùng event `OrderConfirmed` có `event_id=evt-42-v1` vào outbox. Nếu Payment từ chối dứt khoát, Order ghi trạng thái `COMPENSATION_PENDING` cùng command `ReleaseInventory`; đơn chỉ chuyển sang trạng thái hủy cuối sau khi nhận kết quả giải phóng phù hợp. Nếu việc bù trừ liên tục thất bại, Saga vẫn ở trạng thái chưa hoàn tất; hệ thống cần giữ lỗi và lịch sử thử lại để retry, đối soát hoặc nhờ người vận hành xử lý, không được tự đánh dấu đã hủy. Timeout chưa biết kết quả không được coi như từ chối. Đây là Saga với các transaction cục bộ và compensation, không phải một transaction phân tán.
8. **Projection cập nhật lịch sử theo version.** Query projector nhận `OrderConfirmed`, ghi event ID vào inbox và cập nhật read view trong cùng transaction của database projection. Nó giữ version theo O-42: event trùng không áp dụng lại; snapshot cũ có thể bị bỏ qua theo contract; event dạng delta phải phát hiện gap thay vì bỏ mất bước. Chỉ sau khi hiệu ứng database commit, consumer mới commit offset đã xử lý liên tục tới đó. Nếu process dừng ở giữa hai thao tác, Kafka có thể giao lại và inbox bảo vệ hiệu ứng cục bộ. Commit offset và transaction ở database khác nhau không tự nguyên tử.
9. **Đường đọc có thể đi sau đường ghi.** `GET` lịch sử có thể chưa thấy O-42 hoặc còn hiển thị version cũ sau khi Order đã commit. Response nên nói rõ trạng thái đồng bộ hoặc `asOfVersion`; “chưa có trong projection” không có nghĩa lệnh tạo đơn thất bại. Nếu màn hình cần trạng thái mới nhất của riêng đơn, nó có thể đọc owner Order, còn danh sách tổng hợp tiếp tục dùng projection bất đồng bộ.

| Thành phần | Bằng chứng nó có thể xác nhận | Điều nó chưa thể kết luận |
| --- | --- | --- |
| API trả `202` | Order và ý định phát message đã commit cục bộ | Inventory đã giữ hàng hoặc Payment đã charge |
| Outbox relay nhận broker acknowledgement | Broker đã xác nhận theo cấu hình được chọn | Consumer đã hoàn tất tác dụng nghiệp vụ |
| Inventory consumer commit | Reservation của Inventory đã bền và command ID đã được ghi nhận | Order đã cập nhật state hoặc người mua đã được charge |
| Payment Service commit | Trạng thái payment và message kết quả đã bền tại Payment | Order đã áp dụng kết quả thanh toán |
| Order Service commit state | Trạng thái mới và message tiếp theo đã bền tại Order | Projection hoặc notification đã bắt kịp |
| Query projector commit version | Read view đã áp dụng đến version được ghi cho O-42 | Mọi service hay mọi aggregate trong hệ thống đang ở cùng một snapshot |

Kết quả đúng không chỉ là HTTP 200 hay một event có trong Kafka. Ta cần biết mỗi ranh giới đã commit điều gì, ID nào ổn định qua retry, version nào được áp dụng và caller nào có thể quan sát trạng thái đó. Đọc tiếp về [outbox và publication](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [contract và giao tiếp service](/vi/notes/system-design/service-communication-and-contract-boundaries/), [Saga và compensation](/vi/notes/system-design/sagas-compensation-and-business-invariants/), [giao nhận message và offset](/vi/notes/messaging/message-delivery-ordering-and-processing/), [key và ordering](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/), [inbox và idempotency](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) cùng [projection và read-your-writes](/vi/notes/system-design/cqrs-projections-and-query-consistency/).

## 26. Đổi điều kiện: tồn kho hiển thị được phép trễ nhưng checkout không được oversell

Giả sử ban đầu đội yêu cầu mọi trang đều hiển thị tồn kho chính xác tức thời. Sau thử nghiệm, business chấp nhận trang sản phẩm trễ tối đa vài giây, nhưng vẫn không cho phép hai checkout reserve cùng món cuối.

Ta có thể cập nhật projection bất đồng bộ và cache đường đọc; transaction hoặc atomic reservation vẫn nằm ở Inventory authority. Điều này giảm tải đọc nhưng không nới invariant ghi. Câu trả lời cho câu hỏi consistency là: chỉ yêu cầu freshness ở chỗ nghiệp vụ cần nó; không dùng một consistency mức cao cho mọi query, cũng không cho phép stale projection quyết định reservation.

## 27. Quyết định kiến trúc phải nhỏ và có thể sửa

Newman khép sách bằng hai lời nhắc. Thứ nhất, hãy dành thời gian và thu thập đủ thông tin để quyết định có căn cứ: đừng sao chép lựa chọn của người khác, hãy xem bài toán và bối cảnh của mình, cân nhắc phương án rồi sẵn sàng đổi khi có lý do mới. Thứ hai, hãy tiếp cận microservice cùng công nghệ và quy trình liên quan từng bước. Mỗi kiến trúc khác nhau; ta có thể học kinh nghiệm của người khác nhưng vẫn phải tìm cách phù hợp với bối cảnh của mình. Chia hành trình thành bước nhỏ giúp đội quan sát kết quả và điều chỉnh. Microservice không dành cho mọi hệ thống; phần kết sách mong người đọc vừa tự đánh giá được độ phù hợp, vừa biết cách bắt đầu nếu chọn đi tiếp.

Điều này bổ sung cho các pattern trong bài: mỗi quyết định có thể sai, nên giữ phạm vi thay đổi nhỏ để lỗi chỉ ảnh hưởng một phần giới hạn. Đây là **evolutionary architecture**: để thiết kế đổi cùng điều ta học được, thay vì chờ một bản vẽ hoàn hảo rồi big-bang rewrite. Bắt đầu monolithic khi domain chưa rõ, đo pain point, rồi tách capability khi contract và owner đã rõ. Khi evidence mới xuất hiện, cập nhật decision record: giả định nào sai, metric nào cho thấy điều đó, lựa chọn cũ gây chi phí gì và kế hoạch chuyển đổi ra sao. Kiến trúc không phải sơ đồ đứng yên; đó là chuỗi thay đổi mà đội hiểu lý do và kiểm soát được tác động.

## 28. Đọc thêm và phạm vi nguồn

- Sam Newman, *Building Microservices*, ấn bản 1, Chương 12, PDF tr. 265–270: nguyên tắc microservice, automation, business concepts, implementation hiding, decentralization, independent deployment, failure isolation, observability, khi không nên dùng và thay đổi tiến hóa.
- Brendan Burns, *Designing Distributed Systems*, Phần II và “Introduction to Microservices,” physical PDF pp.56–58: đối chiếu monolith với các process giao tiếp qua API; lợi ích về phạm vi chức năng, đội nhỏ, phát hành và scale độc lập; cùng chi phí debug, tái hiện lỗi và phối hợp phân tán. Đây là phần giới thiệu để đặt trade-off vào bối cảnh, không phải khuyến nghị rằng mọi hệ thống nên tách thành microservice. P.59 để trống; p.60 bắt đầu Chương 5.
- Brendan Burns, *Designing Distributed Systems*, Chương 13, PDF tr. 158–159: abstraction, pattern tái sử dụng, sidecar, ambassador, sharded services, FaaS và work queues.
- Sam Newman, *Monolith to Microservices*, Chương 6, PDF tr. 254–255: quyết định theo context, adoption từng bước và giữ kiến trúc có thể đổi.

Tải ở ba tình huống và order trace trong bài là giả định giảng dạy; chúng không phải benchmark. Khi thiết kế thật, thay chúng bằng workload, invariant, SLO, lỗi quan sát được và năng lực đội của hệ thống đó.
