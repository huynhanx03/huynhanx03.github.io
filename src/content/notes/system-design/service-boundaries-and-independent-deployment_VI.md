---
title: "Service boundary và triển khai độc lập"
category: "System Design"
tags: ["system-design", "microservices", "service-boundaries", "independent-deployment"]
description: "Theo dõi vì sao hai service tách process vẫn phải release cùng nhau khi cùng sửa schema; thiết kế lại contract, quyền sở hữu dữ liệu và rollout để thay đổi có thể đi độc lập."
updated: 2026-11-28
translationKey: "system-design/service-boundaries-and-independent-deployment"
draft: false
---

Order và Billing đang chạy thành hai process riêng. Nhóm tưởng rằng họ có thể release từng service độc lập, cho tới khi thêm `currency_code` vào bảng `orders`. Order phải ghi tiền tệ; Billing lại đọc và cập nhật cùng bảng. Nếu migration và hai phiên bản ứng dụng không được triển khai theo một thứ tự tương thích, thay đổi nhỏ này làm một bên từ chối ghi hoặc đọc sai dữ liệu. Hai process đã tách, nhưng boundary dữ liệu và release vẫn buộc chúng đi cùng nhau.

Bài này phân tích “độc lập” thành những khả năng cụ thể: build và deploy riêng, đổi contract mà consumer vẫn chạy, sở hữu trạng thái mình ghi, và vận hành thành phần khi dependency có lỗi. Ta sẽ theo một thay đổi schema từ lần release cùng nhau tới phương án có thể rollout từng bước. Ví dụ dùng hai service Go và một cụm PostgreSQL; mỗi service không cần một máy chủ vật lý riêng. Tên Order và Billing biểu thị trách nhiệm trong ví dụ, không khẳng định mọi công ty nên chia đúng như vậy. Lời tựa của Sam Newman mô tả microservices là những service tương đối nhỏ, cộng tác với nhau nhưng có vòng đời riêng, thường được mô hình hóa quanh miền nghiệp vụ. Vòng đời riêng có thể giúp nhóm tự chủ hơn, nhưng mỗi service mới cũng thêm việc phải phối hợp và vận hành. Vì vậy, số service không tự đo mức tự chủ: boundary chỉ có ích khi thay đổi được giữ đủ độc lập để xứng với chi phí phân tán phát sinh. Cuốn sách cũng chủ ý tập trung vào nguyên lý kiến trúc hơn là tên công nghệ cụ thể, vì chi tiết triển khai thay đổi nhanh hơn những ý tưởng nền tảng. Hãy đọc ví dụ công cụ theo bối cảnh xuất bản của sách và kiểm tra tài liệu hiện hành trước khi áp dụng.

Bạn nên biết [ranh giới nghiệp vụ và modular monolith](/vi/notes/system-design/modular-monolith-and-business-boundaries/), [bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/), cùng [ranh giới kiến trúc và hướng phụ thuộc](/vi/notes/system-design/architecture-boundaries-and-dependency-direction/). Bài [giao tiếp qua API](/vi/notes/network/api-communication/) giúp xem sâu hơn các cách truyền dữ liệu.

## Service là một ranh giới vận hành, không phải tên thư mục

Một service có thể được build, chạy, thay đổi và phát hành như một thành phần riêng. Nhưng khả năng đó chỉ hữu ích nếu phần còn lại giao tiếp với nó qua contract ổn định, không đọc trực tiếp implementation hoặc dữ liệu nội bộ của nó. Nếu Billing là process riêng nhưng import package nội bộ của Order, dùng chung schema và cùng release pipeline, ta đã tạo thêm process mà chưa tạo được quyền thay đổi độc lập.

Một module trong modular monolith có thể có trách nhiệm và API nội bộ rõ, nhưng vẫn dùng chung binary và release. Một service thường có process/deployable riêng và trao đổi qua network. Bản thân network call không làm boundary đúng: nếu hai nhóm phải đổi cùng một schema, phát hành cùng lúc và khôi phục cùng nhau, mức tự chủ vẫn thấp. Bài [modular monolith](/vi/notes/system-design/modular-monolith-and-business-boundaries/) bàn cách giữ ownership trong một deployable; ở đây ta xét phần việc mới xuất hiện khi boundary vượt qua process.

## API là ranh giới mà client phải đi qua

Một service là một thành phần phần mềm độc lập, triển khai được riêng và cung cấp một chức năng có ích. Client dùng API để yêu cầu chức năng đó; API che phần implementation bên trong. Trong cách trình bày của Richardson, API của service có các command, query và event:

| Thành phần | Vai trò | Ví dụ |
| --- | --- | --- |
| Command | Yêu cầu service thực hiện hành động làm thay đổi dữ liệu nghiệp vụ | `createOrder(consumerId, items)` |
| Query | Yêu cầu đọc dữ liệu mà không yêu cầu thay đổi trạng thái nghiệp vụ | `findOrderById(orderId)` |
| Event | Thông tin service công bố sau khi một sự kiện dữ liệu đã xảy ra; client quan tâm có thể đăng ký nhận | `OrderCreated` |

Command và query là hai loại operation mà client gọi. Event đi theo chiều ngược lại: service phát thông tin về điều đã xảy ra, thay vì chờ client hỏi. Ví dụ, client gọi `createOrder`; khi Order hoàn tất thao tác và đơn được tạo, service công bố `OrderCreated` cho các consumer quan tâm. Tên operation mô tả ý nghĩa nghiệp vụ, chưa quyết định nó sẽ được truyền bằng REST, RPC hay message; phần lựa chọn giao thức thuộc bài [giao tiếp qua API](/vi/notes/network/api-communication/).

Muốn boundary có tác dụng, client phải đi qua API thay vì gọi thẳng hàm nội bộ hoặc truy cập bảng dữ liệu của service. Khi contract và hành vi đã công bố được giữ ổn định, service có thể đổi cách lưu trữ hay tổ chức code mà client không cần biết. Đó là một điều kiện giúp thay đổi nội bộ ít lan ra ngoài, chứ không phải lời hứa rằng client không còn phụ thuộc vào contract.

API không buộc service phải được đóng gói theo một dạng runtime duy nhất. Sách nêu ví dụ process độc lập, web application, OSGi bundle chạy trong container, hoặc serverless function. Dạng đóng gói có thể khác nhau; hai yêu cầu cốt lõi vẫn là service có API và có thể triển khai độc lập. Điều này cũng không có nghĩa mọi dependency đều biến mất: một API đồng bộ vẫn có thể làm client phụ thuộc vào độ trễ và khả năng sẵn sàng của provider.

## API bên ngoài và operation cộng tác có vai trò khác nhau

Một user story trước tiên cho ta **system operation**—việc người dùng cần hoàn thành—chứ chưa phải URL hay giao thức. Trong FTGO, `createOrder` là operation của Order mà client yêu cầu. Để hoàn tất, Order gọi các operation của owner khác như `verifyConsumerDetails`, `verifyOrderDetails`, `createTicket` và `authorizeCard`. Cùng một service API vì vậy có thể có operation cho client bên ngoài và operation chỉ dành cho các service cộng tác; đừng công bố mọi helper nội bộ như một API công khai.

Service còn có thể phát **event** để các collaborator tiếp tục quy trình. Sách nêu Saga cho phối hợp nhiều bước và event-fed CQRS view cho query; client ngoài hệ thống cũng có thể nhận cập nhật qua WebSocket. Với query cần ghép dữ liệu từ nhiều service, API Gateway có thể thực hiện API Composition rồi trả một kết quả cho client. Cách chọn giao tiếp phải khớp với yêu cầu latency, availability, consistency và độ mới dữ liệu; các lựa chọn cụ thể được phân tích trong [giao tiếp qua API](/vi/notes/network/api-communication/), [Saga](/vi/notes/system-design/sagas-compensation-and-business-invariants/) và [CQRS](/vi/notes/system-design/cqrs-projections-and-query-consistency/).

## “Triển khai độc lập” gồm nhiều hợp đồng phải cùng giữ

Trước khi nói một service độc lập, hãy hỏi độc lập ở khía cạnh nào:

| Khả năng | Cần có gì? | Điều chưa tự suy ra |
| --- | --- | --- |
| Build riêng | Source, dependencies và pipeline tạo được artifact của service | Chưa chứng minh service có thể chạy hoặc deploy riêng |
| Deploy riêng | Có cấu hình, migration, rollout và rollback phù hợp với phiên bản đang chạy | Chưa chứng minh consumer hiểu contract mới |
| Thay đổi contract riêng | Provider và consumer tương thích trong giai đoạn rollout có phiên bản cũ lẫn mới | Không có nghĩa mọi thay đổi API đều tương thích ngược |
| Sở hữu dữ liệu | Một service có quyền ghi và chịu trách nhiệm với invariant của dữ liệu đó | Không bắt buộc mỗi service có một máy database riêng |
| Vận hành riêng | Có health, metrics, logs/traces, cảnh báo, quyền truy cập và quy trình phục hồi | Không loại bỏ lỗi ở dependency dùng chung |

Newman nhấn mạnh đây phải là thói quen phát hành có thật: đội nên đưa một service vào production mà không phải triển khai bất kỳ service nào khác. Việc “có thể deploy riêng” trên sơ đồ chưa đủ nếu mỗi thay đổi vẫn bị giữ lại để chờ một release chung. Khi điều đó xảy ra, hãy tìm contract, schema hoặc quy trình đang buộc hai phần phải đổi cùng nhau.

Hai service không nhất thiết phải đổi công nghệ khác nhau. Chúng có thể dùng cùng ngôn ngữ, cùng cụm PostgreSQL và cùng nền tảng triển khai. Điều quan trọng là thay đổi được giới hạn qua hợp đồng; còn việc có nên dùng stack khác là quyết định riêng, kèm chi phí tuyển người, thư viện, quan sát và vận hành.

Độc lập cũng không có nghĩa luôn release vào thời điểm khác nhau. Hai service có thể được release cùng đợt vì tiện. Câu hỏi là liệu một bên có buộc phải release cùng bên kia để giữ hành vi đúng hay không. Nếu có, ta cần tìm contract, schema hoặc quy trình nào đang khóa họ lại với nhau.

## Cùng schema khiến thay đổi phải đi theo một nhịp

Ban đầu Order tạo hàng trong bảng `orders`. Billing đọc thông tin đơn và cập nhật trạng thái hóa đơn ngay trong bảng ấy. Cả hai process đều biết tên cột, kiểu dữ liệu và quy tắc của schema:

```mermaid
flowchart LR
  O[Order service] -->|INSERT / UPDATE orders| DB[(Bảng orders)]
  B[Billing service] -->|SELECT / UPDATE orders| DB
```

Hãy thêm yêu cầu hỗ trợ nhiều tiền tệ. Order cần ghi `currency_code`; Billing cần đọc đúng tiền tệ trước khi lập hóa đơn. Nếu migration thêm cột bắt buộc `NOT NULL` mà không có giá trị mặc định, Order phiên bản cũ vẫn gửi lệnh insert không có cột này và database sẽ từ chối.

```text
Trước migration: Order v1 INSERT (order_id, total_cents) → thành công
Sau migration:   Order v1 INSERT (order_id, total_cents) → thiếu currency_code → lỗi
                Billing v1 vẫn đọc schema cũ và không biết cách diễn giải tiền tệ mới
```

Đây là một trace có điều kiện cụ thể: lỗi insert xảy ra nếu migration buộc cột phải có giá trị mà code cũ không gửi và database không tự cung cấp. Thêm `DEFAULT 'USD'` có thể cho insert tiếp tục, nhưng chỉ đúng nếu mọi đơn cũ và mới thật sự được tính bằng USD. Giá trị mặc định tiện tay có thể biến lỗi triển khai thành dữ liệu sai âm thầm.

Nếu một team sở hữu schema còn team kia trực tiếp đọc hoặc ghi nó, thay đổi schema không còn là thay đổi nội bộ. Team sở hữu bảng phải biết mọi consumer, giữ các phiên bản tương thích và thường điều phối release. Việc process tách biệt không cô lập được thay đổi đã đi qua shared schema.

## Rollout tương thích cho phép các phiên bản cùng tồn tại tạm thời

Một migration có thể được triển khai theo nhiều bước tương thích. Ví dụ sau chỉ an toàn nếu hệ thống biết nguồn tiền tệ đúng cho dữ liệu cũ; nếu không biết, phải dừng và tìm nguồn sự thật thay vì tự gán giá trị.

| Bước | Thay đổi | Điều kiện giữ phiên bản cũ hoạt động |
| --- | --- | --- |
| 1. Expand | Thêm `currency_code` ở trạng thái nullable; chưa bỏ cột cũ hay cấm giá trị thiếu | Order v1 vẫn insert được; Billing v1 chưa bị ép đọc trường mới |
| 2. Populate | Backfill đơn cũ từ nguồn dữ liệu đáng tin; Order v2 ghi tiền tệ cho đơn mới | Backfill kiểm tra được; theo dõi hàng Order v1 còn ghi thiếu; chỉ tạo đơn bằng tiền tệ mà mọi Billing version đang nhận traffic đều hiểu. Nếu Billing v1 chưa hiểu tiền tệ mới, giữ feature gate; không contract khi writer cũ còn hoạt động |
| 3. Consume | Billing v2 đọc tiền tệ từ contract mới và xử lý rõ record chưa hoàn tất | Billing v1 và v2 xử lý đúng dữ liệu cũ; chỉ mở tiền tệ mới cho tới khi mọi consumer đang nhận traffic hiểu nó |
| 4. Contract | Sau khi không còn writer cũ và dữ liệu thiếu đã được xử lý, mới đặt `NOT NULL` hoặc bỏ cách biểu diễn cũ | Có bằng chứng phiên bản cũ đã ngừng và không còn consumer phụ thuộc cột cũ |

Điểm chính không phải tên gọi “expand/contract”, mà là kiểm tra mỗi bước với cả code cũ lẫn mới. Có thể cần phát hành nhiều lần; điều đó vẫn khác với việc phải phát hành Order và Billing cùng một thời điểm. Nếu không thể thiết kế giai đoạn tương thích vì ràng buộc dữ liệu hoặc contract, việc phát hành theo cặp có thể là lựa chọn đúng—nhưng khi ấy ta chưa đạt independent deployment cho thay đổi này.

Backfill không tự làm cho dữ liệu sạch vĩnh viễn. Trong lúc Order v1 còn ghi, nó vẫn có thể tạo đơn thiếu `currency_code` sau khi một lượt backfill đã chạy. Vì thế, trước bước contract, cần dừng hoặc drain toàn bộ writer cũ, chạy lại/đối soát dữ liệu sau thời điểm đó, rồi xác nhận không còn hàng thiếu. Nếu không thể ngừng writer cũ ngay, hệ thống phải có cách theo dõi và sửa các hàng phát sinh cho tới khi phiên bản cũ biến mất.

## Chạy nhiều service version cùng lúc là một lựa chọn có thời hạn hoặc có lý do rõ

Version endpoint và version service giải quyết hai việc khác nhau. Một service có thể nhận cả `/v1` lẫn `/v2` trong cùng deployment; khi chạy nhiều service version, ta có hai implementation cùng sống và cần một rule chọn request đi tới bản nào. Điều này hữu ích khi một nhóm client chưa thể nâng cấp, chẳng hạn thiết bị cũ còn dùng bản ứng dụng không thể thay đổi. Sách lấy cách Netflix giữ nhiều service version để phục vụ thiết bị như vậy làm ví dụ lịch sử.

Giả sử Catalog v1 và Catalog v2 cùng chạy. Router có thể đưa client cũ tới v1, client mới tới v2, hoặc chia một phần traffic sang v2 để rollout. Nhưng một lỗi trong quy tắc giá sẽ phải được sửa và phát hành cho cả hai bản nếu cả hai vẫn nhận traffic. Ta phải giữ hai đường kiểm thử, cấu hình route và khả năng theo dõi riêng; lớp routing cũng có thể ngày càng phức tạp. Nếu hai version cùng đọc/ghi trạng thái, nhóm phải xác định dữ liệu nào là chuẩn và đảm bảo mỗi bản hiểu đúng định dạng cùng invariant mà bản kia tạo ra.

Chạy song song trong một khoảng ngắn để blue-green hoặc canary có thể giúp chuyển traffic và quay lui có kiểm soát. Rủi ro tăng lên khi khoảng chồng lấn kéo dài mà không có ngày kết thúc, owner hay điều kiện ngừng bản cũ. Trước khi giữ nhiều service version, hãy hỏi: client nào chưa nâng được, route chọn phiên bản bằng gì, lỗi sẽ được sửa ở những bản nào, trạng thái chung có tương thích không, và bằng chứng nào cho phép xóa bản cũ? Nếu chỉ cần giữ contract v1 trong khi chuyển consumer, một deployment hỗ trợ endpoint cũ và mới có thể ít tốn hơn hai service độc lập.

Thử thay một điều kiện: telemetry cho thấy không consumer nào còn gọi Catalog v1, nhưng nhóm vẫn giữ bản này chạy “phòng khi cần”. Khi không còn client hay yêu cầu vận hành nào phụ thuộc vào nó, lý do giữ v1 đã mất; hãy xác nhận số liệu trên mọi route rồi retire bản cũ để không phải tiếp tục vá và kiểm tra hai implementation.

Migration cần owner rõ. Nếu hai service đều chạy lệnh DDL cho một bảng, việc đặt tên `orders` hay `billing` cho thư mục migration không quyết định ai có quyền thay schema. Service sở hữu dữ liệu nên sở hữu migration và bảo đảm thay đổi không phá vỡ contract đã công bố.

## Quyền sở hữu dữ liệu là quyền ghi và trách nhiệm với invariant

Order nên là bên duy nhất quyết định trạng thái đơn, còn Billing quyết định trạng thái hóa đơn. Nếu Billing cần tạo hoặc đổi hóa đơn, nó ghi dữ liệu hóa đơn do mình sở hữu rồi dùng `order_id` và contract của Order để tham chiếu đơn. Nó không cập nhật cột `billing_status` trong bảng Order chỉ vì câu SQL đó thuận tiện.

“Database riêng cho mỗi service” trước hết là ranh giới quyền sở hữu logic. Hai database/schema có thể nằm trên cùng một PostgreSQL cluster, nhưng service khác không được tùy tiện đọc/ghi bảng nội bộ. Nếu giữ chung một server để tiết kiệm vận hành, ta vẫn cần phân quyền và contract để bảo vệ boundary. Ngược lại, tạo một server vật lý riêng không tự tạo ownership nếu cả hai service vẫn phụ thuộc vào cùng bảng hoặc cùng quy trình release.

```mermaid
flowchart LR
  O[Order service] --> ODB[(Order data)]
  B[Billing service] --> BDB[(Billing data)]
  B -->|GET billable order| O
  O -. OrderBecameBillable event .-> B
```

Billing có thể hỏi Order qua API khi cần trạng thái hiện tại ngay lúc lập hóa đơn. Khi Order không sẵn sàng, lời gọi có thể chậm hoặc thất bại; Billing cần timeout và hành vi phù hợp với nghiệp vụ. Hoặc Order có thể gửi event, để Billing duy trì projection cục bộ. Projection giảm nhu cầu gọi đồng bộ mỗi lần, nhưng có thể cũ, event có thể đến lặp lại hoặc trễ, và Billing phải giữ cách xử lý các trường hợp đó. Không có lựa chọn nào tự động “độc lập hơn” cho mọi workflow.

Contract cũng không biến dữ liệu có chủ thành dữ liệu chung. API/event phải nêu ý nghĩa và phiên bản; consumer không nên phụ thuộc vào bảng hay kiểu nội bộ của provider. Nếu Billing yêu cầu một trạng thái transactionally current nhưng chỉ nhận event bất đồng bộ, yêu cầu sản phẩm và cơ chế đọc đang không khớp; phải chọn lại contract hoặc nói rõ độ trễ chấp nhận được.

Contract còn giúp ghép các capability thành workflow mới hoặc thay một implementation mà consumer không phải biết nội bộ của provider. Nhưng đó không phải plug-and-play: consumer vẫn phụ thuộc vào ý nghĩa và hành vi đã công bố, còn API đồng bộ vẫn thêm dependency về latency và availability. Thay implementation cũng cần giữ đúng behavior và có kế hoạch chuyển dữ liệu; một endpoint có tên giống nhau chưa đủ để thay thế an toàn.

## Shared code và module trong process có ưu điểm khác service

Một thư viện dùng chung giúp tái sử dụng function hoặc kiểu dữ liệu. Đổi lại, các consumer cùng bị ràng buộc vào ngôn ngữ/platform, version và cách phát hành thư viện. Nếu dùng shared library để đóng gói toàn bộ model database, thay đổi nhỏ trong model có thể khiến nhiều service phải nâng dependency cùng nhau. Thư viện phù hợp với code dùng chung thật sự; nó không thay thế contract giữa hai chủ sở hữu nghiệp vụ.

Sách đưa ra một tiêu chí hữu ích: shared library hợp với chức năng ít có khả năng đổi; một kiểu `Money` dùng chung có thể phù hợp hơn workflow `Order` thường thay đổi theo quy tắc của một capability. Nếu nhiều service cùng nhúng một business object hay logic hay đổi, một lần chỉnh sửa có thể buộc tất cả build và phát hành lại. Khi đó, API giữa các owner thường giữ ranh giới thay đổi rõ hơn.

Một module trong cùng process có thể có lifecycle hoặc ranh giới API rõ, nhất là khi runtime hỗ trợ reload module. Nhưng module vẫn chia sẻ process, tài nguyên và phần lớn failure domain; trong một số nền tảng, code có thể dần gọi xuyên qua API nội bộ. Module giúp tổ chức và thay implementation, nhưng không tự cho khả năng scale riêng qua network.

Service/process riêng tạo một seam rõ hơn: một bên không thể gọi trực tiếp function hay cập nhật biến trong process kia. Mặt khác, mọi giao tiếp phải qua network, nên hệ thống nhận thêm timeout, retry, authentication, discovery, schema evolution và dữ liệu chưa đồng bộ. Ranh giới process có ích khi cần giới hạn deploy/scale/failure/ownership; đừng chọn nó chỉ để ép code sạch hơn nếu module boundary đủ đáp ứng nhu cầu.

## Kích thước service nên được đo bằng khả năng thay đổi độc lập

Từ *microservice* dễ khiến ta nghĩ service phải thật nhỏ. Nhưng số dòng code không cho biết boundary có tốt hay không. Câu hỏi thực tế hơn là một team nhỏ có thể hiểu, kiểm thử và triển khai service với lead time ngắn, ít phải điều phối với team khác hay không. Một service có nhiều code vẫn có thể có ranh giới rõ; một service ít code vẫn có thể bị phụ thuộc chặt nếu mỗi thay đổi đều kéo theo nhiều service.

Hãy xem lại ranh giới khi một service cần nhiều nhóm mới hoàn thành một thay đổi, mất quá lâu để kiểm thử, hoặc thường xuyên phải sửa chỉ vì service kế bên đổi. Đó là tín hiệu responsibility có thể đang gom nhiều năng lực khác nhau, hoặc các service chưa thật sự loosely coupled. Việc chia tiếp chỉ có ích nếu nó giảm những lần phối hợp ấy mà không làm một thao tác nghiệp vụ thành chuỗi gọi network dài hơn. Đây là tiêu chí để điều tra, không phải quy tắc tự động chia service theo headcount hay số dòng.

## Distributed monolith trả chi phí phân tán nhưng vẫn release cùng nhau

Hãy xem hai process Order và Billing có pipeline riêng trên giấy, nhưng cùng ghi một schema, chia sẻ kiểu database qua thư viện nội bộ và mỗi release đều phải chờ nhau. Mỗi thao tác vẫn cần network, timeout và quan sát như một distributed system; còn mỗi thay đổi vẫn phải điều phối cả hai như một monolith. Đây là distributed monolith: nhiều process nhưng quyền thay đổi bị khóa lẫn nhau.

Một shared database không phải nguyên nhân duy nhất. Contract thay liên tục, synchronous call chains buộc nhiều service sẵn sàng cùng lúc, shared library phát hành theo một version, hoặc một tổ chức buộc dùng chung release train cũng có thể làm mất autonomy. Hãy lần theo một feature cụ thể: ai sửa code, migration nào chạy trước, service nào cần phiên bản mới, test nào phải pass, và ai chờ ai? Đồ thị triển khai thực tế sẽ lộ nơi hai process vẫn tạo thành một đơn vị phối hợp.

Lúc tách, các service chưa nhất thiết phải độc lập ngay. Có thể tạo process boundary để cô lập runtime trước, rồi lần lượt tách quyền ghi, thiết kế contract tương thích và tự động hóa rollout. Nhưng phải gọi đúng trạng thái trung gian: đã tách process, chưa tách release/data ownership.

## Lợi ích chỉ xuất hiện khi điều kiện vận hành tương ứng tồn tại

| Lợi ích có thể có | Điều kiện cần | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Release thay đổi nhỏ nhanh hơn | Pipeline tự động, contract tương thích và rollout/rollback được | Cần versioning, migration và kiểm tra consumer |
| Scale một capability riêng | Tải của capability khác đủ khác và có tài nguyên điều khiển riêng | Thêm instance, connection pool, capacity planning và chi phí hạ tầng |
| Cô lập lỗi | Dependency và tài nguyên không tạo một failure domain chung; có degradation hợp lý | Network vẫn lỗi; phải thiết kế timeout, retry và load shedding |
| Chọn công nghệ theo workload | Đội có thể phát triển và vận hành nhiều stack | Thêm kỹ năng, toolchain, thư viện, bảo mật và tuyển dụng |
| Team tự chủ | Team có quyền với contract, dữ liệu, deploy và trực vận hành | Cần phối hợp qua API và ownership thật; ranh giới sai làm trao đổi tăng |
| Thay hoặc bỏ implementation dễ hơn | Contract giữ được behavior cần thiết, dữ liệu có thể chuyển đổi | Migration vẫn có rủi ro; compatibility và rollback cần kế hoạch |

Ví dụ trong *Building Microservices*: Accounts vừa ghi hồ sơ tài chính vừa chạy truy vấn báo cáo nặng. Nếu truy vấn đó tranh CPU, connection hoặc I/O với thao tác ghi cốt lõi, có thể tách năng lực báo cáo ra để đặt workload và mức chịu lỗi riêng. Nhưng cần giữ một contract dữ liệu và chấp nhận freshness, vận hành cùng chi phí triển khai mới; tách service không tự làm báo cáo đúng hay dữ liệu nhất quán. Cách xây reporting store được trình bày ở [bài về vận hành microservice và reporting store](/vi/notes/system-design/microservice-growing-pains-and-governance/).

Microservices không phải thuốc giải cho codebase lớn. Chúng mang theo công việc phân tán: deployment automation, cấu hình/bí mật, quan sát, phân quyền, khôi phục, hỗ trợ phiên bản cũ, test contract và xử lý dữ liệu xuyên service. Nếu team không có năng lực cho các việc ấy, một modular monolith có thể cho boundary tốt với ít failure mode hơn. Bài [chọn giữa monolith, modular monolith và microservices](/vi/notes/system-design/modular-monolith-and-business-boundaries/) đi sâu vào quyết định đó.

## Tự kiểm tra: hai process đã tự chủ chưa?

Order và Billing chạy ở hai process, nhưng cùng đọc/ghi bảng `orders`; một thay đổi từ `total_cents` sang `amount` buộc migration và code của cả hai release cùng đợt. Process boundary đã tạo ra khả năng độc lập nào? Điều gì còn thiếu?

**Lời giải:** Ta đã có thể build hoặc khởi động hai process riêng, và có thể giới hạn một số lỗi runtime nếu tài nguyên thật sự tách biệt. Chưa có khả năng deploy thay đổi dữ liệu độc lập: Billing phụ thuộc schema nội bộ của Order, còn hai team cùng viết một bảng. Ta cần chỉ định Order làm owner, dừng quyền ghi trực tiếp của Billing, công bố API hoặc event có ý nghĩa nghiệp vụ, thiết kế schema/contract có thể giữ tương thích giữa phiên bản cũ và mới, rồi triển khai theo bước. Nếu không thể làm contract tương thích, hai service vẫn cần release phối hợp cho thay đổi ấy; phải ghi nhận coupling đó thay vì gọi chúng autonomous.

**Câu hỏi chuyển giao:** Một nhóm thay shared database bằng một API đồng bộ của service sở hữu dữ liệu. Tự chủ đã tăng ở điểm nào và coupling mới nào được thêm?

**Lời giải:** Consumer không còn phụ thuộc trực tiếp vào bảng và có thể theo một API contract, nên owner có thể thay schema nội bộ nếu vẫn giữ contract. Nhưng mỗi lần gọi giờ phụ thuộc vào network, deadline và khả năng phục vụ của provider; caller cần định nghĩa timeout, retry/idempotency và hành vi khi provider vắng mặt. Nếu dữ liệu cục bộ đủ mới, event/projection có thể giảm call dependency nhưng thêm độ trễ, đồng bộ và xử lý duplicate. Phải chọn theo yêu cầu freshness và lỗi mà người dùng có thể chấp nhận.

## Đọc tiếp

- [Modular monolith và ranh giới nghiệp vụ](/vi/notes/system-design/modular-monolith-and-business-boundaries/) — chọn mức phân rã và cân nhắc chi phí distributed system.
- [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) — xác định mô hình, invariant và owner nghiệp vụ.
- [Ranh giới kiến trúc và hướng phụ thuộc](/vi/notes/system-design/architecture-boundaries-and-dependency-direction/) — phân biệt import, runtime call và deployment graph trong Go.
- [Giao tiếp qua API](/vi/notes/network/api-communication/) — xem sâu hơn semantics của API synchronous/asynchronous.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, Preface, PDF pp.15–18: microservices as fine-grained collaborating services with their own lifecycles, often modeled around business domains; autonomy’s operational burden; and the book’s emphasis on durable ideas while technologies change. This frames W132; the preface chapter roadmap is navigation, not a substitute for the body chapters.
- Sam Newman, *Building Microservices*, Ch.1, PDF pp.21–32: service nhỏ/focused và autonomous; network/API; các lợi ích về công nghệ, resilience, scaling, deployment, tổ chức, composability và replaceability; SOA; shared libraries/modules/processes; và giới hạn “no silver bullet”. Figure 1-1 và 1-2 ở pp.24, 26 đã được xem trực tiếp.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Ch.1, PDF pp.31–62 và Ch.2, pp.63–94: monolith, microservices và chi phí phân tán; quyền sở hữu dữ liệu; cách phân rã theo thao tác/command/query/capability; ranh giới transaction và coupling khi tách service. Phần tổng quan monolith và lựa chọn kiến trúc đã được giải thích chính ở bài modular monolith.
- Sam Newman, *Monolith to Microservices*, Ch.1, PDF pp.18–49: independent deployability, domain capability, data ownership, modular monolith/distributed monolith và chi phí chuyển boundary. Bài này tập trung vào hợp đồng triển khai và rollout; cách khám phá business boundary được trình bày ở các note System Design liên quan.

Các service, schema và rollout trong ví dụ là tình huống giảng dạy, chưa được chạy trên database. Ví dụ không yêu cầu database vật lý riêng cho mỗi service và không tuyên bố API hay event làm mất mọi coupling.
- Sam Newman, *Building Microservices*, ấn bản thứ nhất, Chương 4 “Integration”, PDF vật lý tr.86: chi phí của việc giữ nhiều phiên bản service sống lâu cùng lúc (sửa lỗi và phát hành lặp, định tuyến, trạng thái dùng chung), cùng trường hợp khác biệt của overlap ngắn hạn khi blue/green hoặc canary. Nguồn này bổ sung cho phần tự chủ triển khai; nó không nói về migration schema database.
- Sam Newman, *Building Microservices*, chương 11, PDF p.237: tách một capability báo cáo nặng khỏi năng lực quản lý financial records cốt lõi để workload và mức quan trọng được vận hành riêng. Ví dụ không hàm ý mọi báo cáo đều nên thành service.
