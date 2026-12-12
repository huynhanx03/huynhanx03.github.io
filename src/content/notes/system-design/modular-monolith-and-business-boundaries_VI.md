---
title: "Modular monolith và ranh giới nghiệp vụ"
category: "System Design"
tags: ["system-design", "modular-monolith", "business-capabilities", "coupling", "ownership"]
description: "Tổ chức một ứng dụng thành module theo năng lực nghiệp vụ, giữ dữ liệu và thay đổi trong ranh giới rõ ràng, rồi cân nhắc khi nào tách thành service."
updated: 2026-11-23
translationKey: "system-design/modular-monolith-and-business-boundaries"
draft: false
---

Một nhóm đang làm tính năng đặt hàng. Màn hình cần thêm lựa chọn giao nhanh; bước tính phí phải đổi; tồn kho cần được giữ chỗ; thanh toán phải biết số tiền mới. Nếu giao diện, quy tắc đơn hàng, dữ liệu kho và thanh toán bị trộn vào một lớp dùng chung, một thay đổi nhỏ có thể buộc nhiều nhóm sửa cùng lúc. Nhưng nếu tách mỗi phần thành một service ngay, nhóm phải vận hành thêm network call, retry, deploy và failure mode trước khi biết những ranh giới ấy có thật sự cần không.

Ta có một lựa chọn nằm giữa hai cực đó: **modular monolith**. Ứng dụng vẫn được build và triển khai như một đơn vị, nhưng code được chia thành các module có trách nhiệm nghiệp vụ riêng, giao diện rõ và dữ liệu có chủ sở hữu. Cách tổ chức này không tự động biến ứng dụng thành microservices; nó giúp ta hiểu và bảo vệ ranh giới trước khi phải trả chi phí của một hệ phân tán.

## Monolith nói về cách triển khai, không phải chất lượng code

Trong bài này, **monolith** chủ yếu có nghĩa là một đơn vị triển khai: các chức năng của ứng dụng phải được đưa lên production cùng nhau. Có thể chạy nhiều bản sao của đơn vị đó sau load balancer; miễn chúng vẫn được phát hành như một ứng dụng, đó vẫn là một monolith.

Monolith không đồng nghĩa với một file code khổng lồ hay thiếu module. Một monolith có thể chia module rất rõ. Ngược lại, một hệ gồm nhiều tiến trình vẫn có thể là một **distributed monolith** nếu các tiến trình phải đổi và triển khai cùng nhau vì phụ thuộc chặt. Kiến trúc mô tả cách các phần được nhóm và thay đổi; tuổi đời của code không quyết định nó thuộc loại nào.

Một process duy nhất cũng không có nghĩa toàn hệ thống không phân tán. Ứng dụng có thể gọi database, payment gateway hoặc web browser trên máy khác. Khác biệt là các module nghiệp vụ của nó vẫn ở trong cùng một process và thường được triển khai cùng nhau; những dịch vụ bên ngoài vẫn có thể lỗi độc lập.

## Có nhiều dạng monolith, và mỗi dạng có hệ quả riêng

| Dạng | Cách nhận biết | Điều cần nhớ |
| --- | --- | --- |
| Monolith một process | Phần lớn code chạy trong một process và được triển khai cùng nhau | Đơn giản khi chạy; lỗi process có thể ảnh hưởng toàn ứng dụng |
| Modular monolith | Một process/deployable có các module với interface và ownership rõ | Giữ được cách deploy đơn giản trong khi tổ chức code theo business capability |
| Distributed monolith | Nhiều service hoặc process nhưng thay đổi, test hay deploy của một phần thường buộc phần khác phải đi theo | Ràng buộc chặt giữa các phần khiến thay đổi lan rộng; hệ thống chịu lỗi và độ trễ mạng nhưng vẫn phải phối hợp như một khối |
| Hệ thống bên thứ ba dạng black box | Phần mềm đóng gói hoặc SaaS mà đội không sửa được bên trong | Có thể cần bọc bằng adapter hoặc boundary; một số kỹ thuật migration vẫn giúp kiểm soát cách hệ thống của ta tích hợp với nó |

Khi đọc tài liệu, hãy hỏi tác giả đang nói về đơn vị code, process, database hay đơn vị triển khai. Cùng gọi là “monolith” nhưng hai nhóm có thể đang mô tả hai vấn đề khác nhau.

Newman liên hệ distributed monolith với việc thiếu information hiding và cohesion: phần phụ thuộc vào implementation bên trong vẫn lọt qua service boundary, nên thay đổi tưởng như cục bộ lại lan sang service khác. Kết quả là hệ thống vừa chịu độ trễ và lỗi mạng, vừa phải phối hợp phát hành như monolith.

## Monolith giúp đội bắt đầu nhanh; tăng trưởng có thể làm chi phí thay đổi tăng

Ứng dụng nhỏ thường có một deployable dễ phát triển, test và đưa lên máy. Một nhóm có thể đổi nhiều phần trong một lần, dùng method call thay cho network call, và tận dụng transaction cục bộ nếu data model phù hợp. Nhiều công cụ phát triển cũng được xây quanh việc mở, build và chạy một ứng dụng. Ít tiến trình hơn cũng thường làm topology triển khai, monitoring, điều tra lỗi và kiểm thử end-to-end đơn giản hơn so với hệ phải vận hành nhiều service. Lợi thế đó đến từ việc có ít moving parts; nó không chứng minh một codebase lớn sẽ dễ hiểu hay dễ sửa.

FTGO giúp ta nhìn rõ cấu trúc bên trong một monolith. Trong Hình 1.1, khách hàng và người giao hàng gửi yêu cầu qua REST API; nhà hàng thao tác qua Web UI. Hai adapter này nhận yêu cầu từ bên ngoài rồi gọi vào business logic. Bên trong có các module quản lý nhà hàng, đơn hàng, giao hàng, hóa đơn, thanh toán và thông báo. Khi cần lưu dữ liệu hoặc gọi dịch vụ ngoài, ứng dụng đi qua adapter tới MySQL, Twilio, AWS SES hoặc Stripe.

Cách bố trí đó gần với **hexagonal architecture**: business logic nằm ở lõi, adapter nối lõi với giao diện và hệ thống bên ngoài. Nhưng các module trong hình vẫn được đóng gói và triển khai cùng nhau như một Java WAR. Ta có thể có ranh giới logic bên trong mà chưa có ranh giới deploy độc lập; “có module” không đồng nghĩa với “đã là microservice”.

Khi ứng dụng còn nhỏ, cách làm một khối có lợi thật. Nhóm có thể đổi code và schema database trong cùng một dự án, chạy test đầu-cuối từ REST API tới giao diện, build ứng dụng thành WAR rồi chép lên Tomcat. Nếu cần thêm capacity, có thể chạy nhiều instance giống nhau sau load balancer. Các thao tác vẫn thuộc cùng một lần phát hành, nên thay đổi giữa các module chưa phải phối hợp qua mạng.

Vấn đề xuất hiện khi code, nhóm và lượng thay đổi lớn dần nhưng cấu trúc bên trong không giữ được ranh giới. Trong FTGO, mỗi sprint thêm tính năng làm codebase lớn hơn; các nhóm cùng sửa một repository và phải phối hợp khi thay đổi chạm qua module. Ứng dụng trở nên khó hiểu, build và khởi động chậm, còn vòng lặp sửa–build–chạy làm công việc hằng ngày trì trệ. CI phải kiểm tra cả ứng dụng; khi test hỏng, nhóm có thể mất nhiều thời gian tìm nguyên nhân trong một codebase mà ít người hiểu hết.

Đường từ commit tới production cũng dài ra: thay đổi chờ trong pipeline, qua kiểm tra và manual testing trước khi được đưa lên cùng một ứng dụng; sách mô tả nhóm FTGO thường chỉ phát hành khoảng mỗi tháng một lần. Một lần release vì vậy gom nhiều thay đổi và tăng phạm vi có thể bị ảnh hưởng. Đây là trải nghiệm của FTGO trong ví dụ của sách, không phải kết quả tất yếu của mọi monolith.

Để đối chiếu, sách nêu ví dụ Amazon đưa một thay đổi production lên khoảng mỗi 11,6 giây. Phần đầu sách gắn ví dụ với năm 2011, còn trang 61 ghi năm 2014; văn bản không giải thích sự khác nhau này. Dù lấy mốc nào, đây vẫn là số liệu lịch sử do sách thuật lại, không phải benchmark hiện nay. Điểm so sánh là năng lực delivery và kiểm thử khác nhau; tách thành microservices tự nó không tạo ra nhịp phát hành nhanh như vậy.

Các module còn phải chia sẻ một process và cấu hình máy dù workload khác nhau. Ví dụ, dữ liệu nhà hàng được giữ trong một database trong bộ nhớ cần nhiều RAM, còn xử lý hình ảnh cần CPU; đặt chúng chung một ứng dụng buộc đội phải thỏa hiệp về tài nguyên. Ranh giới module cũng không phải ranh giới lỗi: bug hoặc memory leak trong một module có thể làm hỏng process của cả ứng dụng. Cuối cùng, việc buộc mọi phần cùng dùng một stack khiến đội khó nâng framework, thử ngôn ngữ khác như Go/Node.js, hoặc thay công nghệ từng capability mà không sửa và phát hành cả ứng dụng.

Đó là những triệu chứng FTGO gặp phải khi ứng dụng và tổ chức tăng trưởng; chúng không chứng minh mọi monolith đều thất bại.

Richardson bổ sung trong Preface một trải nghiệm của chính ông: Cloud Foundry đời đầu gộp provisioning, configuration, monitoring và management trong một Java WAR. Đổi UI vẫn đòi hỏi test và redeploy toàn ứng dụng; một thành phần monitoring/management dựa vào CEP giữ state trong bộ nhớ cũng khiến ông không thể chạy nhiều instance. Đây là một trường hợp cụ thể về cách coupling và stateful component có thể giới hạn thay đổi hoặc nhân bản, không phải quy luật rằng mọi dữ liệu trong bộ nhớ đều ngăn scale-out.

| Khi ứng dụng còn nhỏ | Khi cấu trúc và tổ chức đã phình ra |
| --- | --- |
| Một deployable giảm số bước đóng gói và triển khai | Một release gom quá nhiều thay đổi, làm tăng phạm vi rủi ro |
| Method call và transaction cục bộ dễ lần theo | Module gọi lẫn nhau và sửa dữ liệu chung; ảnh hưởng của thay đổi khó đoán |
| Một nhóm có thể trao đổi trực tiếp | Nhiều nhóm tranh cùng file, dữ liệu hoặc thời điểm release |
| Mọi module dùng chung máy/process | Thành phần CPU-bound và memory-bound phải thỏa hiệp tài nguyên |

Mục tiêu không phải xóa monolith bằng mọi giá. Mục tiêu là biết cấu trúc nào giúp nhóm thay đổi chức năng với chi phí hợp lý, rồi chọn đơn vị deploy tương ứng.

Monolith cũng làm việc dùng lại code bên trong ứng dụng đơn giản hơn: module có thể gọi trực tiếp phần dùng chung. Khi các phần đã thành service riêng, đội phải cân nhắc chép logic, tách thư viện dùng chung hay tạo service chung; mỗi lựa chọn có một kiểu phụ thuộc và chi phí phiên bản khác nhau. Sự đơn giản đó là một ưu điểm kiến trúc có thật, không phải dấu hiệu rằng hệ thống đã lỗi thời.

## Chia theo năng lực nghiệp vụ thay vì xếp code thành các tầng dùng chung

Một **business capability** là việc tổ chức cần làm để tạo giá trị: nhận và quản lý đơn hàng, giữ hàng, thu tiền, giao món. Nó mô tả hoạt động nghiệp vụ, không phải tên một team kỹ thuật, framework hay bảng database.

Kiến trúc ba tầng có thể nhóm toàn bộ code theo loại công nghệ: một tầng giao diện, một tầng logic nghiệp vụ, một tầng truy cập dữ liệu. Cách đó có thể hữu ích, nhưng một thay đổi nghiệp vụ thường phải đi qua cả ba tầng và nhiều team sở hữu khác nhau. Nếu ta gom theo capability, mỗi module có thể chứa phần giao diện/backend, use case và persistence cần cho trách nhiệm của chính nó. Một module vẫn có thể dùng các tầng nội bộ; chỉ có điều các tầng ấy không còn là ranh giới nghiệp vụ toàn hệ thống.

Newman minh họa bằng yêu cầu để khách hàng Music Corp chọn thể loại nhạc yêu thích. Nếu code được chia theo tầng kỹ thuật và team, thay đổi có thể phải đi qua giao diện, backend, database và nhiều nhóm. Nếu Customer là module theo capability, phần lớn thay đổi có thể nằm trong boundary đó; Customer vẫn gọi Catalog hoặc Recommendation khi cần. Ví dụ này giúp ta hỏi một thay đổi được gom ở đâu, chứ không chứng minh rằng mỗi capability bắt buộc thành một service.

Hình 1-1 và 1-2 làm rõ đường đi của thay đổi này: giao diện cần hiện lựa chọn thể loại, backend cần đọc và đổi thể loại hiện tại, còn database cần lưu sở thích. Nếu UI vẫn là một khối monolithic dùng chung, việc chỉ tách backend có thể chưa giúp nhóm phát hành feature nhanh hơn. Vì vậy, hãy xem giao diện như một phần của capability và kiểm tra xem nó có đang là điểm phải phối hợp hay không. Phần này chỉ nêu vấn đề; các cách tách presentation và UI được phân tích trong [ghi chú về strangler migration và tách presentation](/vi/notes/system-design/strangler-facades-and-anti-corruption-layers/).

```mermaid
flowchart LR
    subgraph Layered[Nhóm theo tầng kỹ thuật]
        UI[UI dùng chung]
        BL[Business logic dùng chung]
        DB[Data access dùng chung]
        UI --> BL --> DB
    end
    subgraph Capabilities[Nhóm theo năng lực trong một deployable]
        O[Order module<br/>API · use case · data access]
        I[Inventory module<br/>API · use case · data access]
        P[Payment module<br/>API · use case · data access]
        O -->|contract nội bộ| I
        O -->|contract nội bộ| P
    end
```

Hình bên phải vẫn có thể là một ứng dụng, một process và một lần deploy. Sơ đồ chỉ cho biết code được chia theo trách nhiệm nào; nó chưa hứa mỗi module có database server riêng hay có thể phát hành độc lập.

## Module phải bảo vệ một trách nhiệm, không chỉ có tên folder

Một module là một phần code có mục đích nghiệp vụ, interface được phép dùng và implementation riêng. Module `inventory` có thể công khai các thao tác như `ReserveStock` hoặc `ReleaseReservation`; cách tính tồn khả dụng, schema nội bộ và repository của nó vẫn thuộc bên trong.

Nếu `orders` gọi thẳng hàm nội bộ hoặc cập nhật bảng của `inventory`, interface công khai không còn là boundary thực tế. Đổi schema kho sẽ làm hỏng nơi khác; nhóm phải biết các consumer không được ghi trong hợp đồng. Boundary có ý nghĩa khi nó giới hạn được điều mà phần khác có thể phụ thuộc.

Ta có thể bảo vệ ranh giới bằng package/module visibility của ngôn ngữ, dependency rule ở build hoặc CI, schema/tables riêng theo ownership, và review những truy cập xuyên module. Tách ba folder nhưng để mọi package import lẫn nhau và cùng sửa mọi bảng chỉ tạo ra một bố cục mới cho coupling cũ. Nếu giới hạn chưa enforce tự động được, hãy ít nhất ghi rõ rule và thiết kế cảnh báo khi ai đó vượt qua.

Trong monolith, interface nội bộ thường là lời gọi trong process; nó không phải API network. Giữ contract rõ không có nghĩa phải giả lập mọi service như HTTP. Hãy dùng boundary nhỏ nhất có thể bảo vệ được, rồi thêm protocol mạng khi có lý do triển khai hoặc vận hành độc lập.

## Thư viện, module và service tạo ra những ranh giới khác nhau

Chia code thành nhiều phần chưa nói được ta đã tách điều gì. Một thư viện có thể giúp nhiều nơi dùng lại code; module có thể có interface và vòng đời riêng trong cùng process; service có process và lần triển khai riêng. Hãy chọn theo loại độc lập ta thật sự cần:

| Cách chia | Điều nó có thể làm | Điều nó chưa tự giải quyết |
| --- | --- | --- |
| Thư viện dùng chung | Chia sẻ một tiện ích hoặc implementation để nhiều ứng dụng dùng lại | Consumer phụ thuộc vào API, version và toolchain của thư viện. Nếu thư viện được đóng vào ứng dụng, cập nhật thường cần build và phát hành lại process dùng nó; dynamic linking có thể làm bước cập nhật nhẹ hơn nhưng không xóa coupling phiên bản |
| Module trong cùng process | Tổ chức implementation sau interface và, tùy ngôn ngữ/runtime, quản lý vòng đời module khi ứng dụng vẫn chạy | Module vẫn chia sẻ process, tài nguyên và failure domain; nó không tự có capacity hay tiến trình triển khai riêng |
| Service/process riêng | Tạo một ranh giới triển khai rõ hơn để có thể đổi, scale hoặc giới hạn lỗi theo từng capability | Giao tiếp chuyển sang network; timeout, lỗi một phần, contract tương thích, observability, test và vận hành đều trở thành việc phải thiết kế |

Newman dùng OSGi làm ví dụ về cách bổ sung module lifecycle cho Java qua framework, và Erlang làm ví dụ về runtime có hỗ trợ module sâu hơn: có thể dừng, khởi động lại, nâng cấp module, thậm chí chạy đồng thời nhiều version. Đây là ví dụ theo bối cảnh ấn bản đầu năm 2015; khi đó Java 9 còn được nói đến như một khả năng sắp tới, nên đoạn này không phải danh sách hiện trạng của Java ngày nay. Điểm bền vững hơn là năng lực của module phụ thuộc vào cách ngôn ngữ/runtime hỗ trợ ranh giới và vòng đời.

Ngay cả khi runtime hỗ trợ module tốt, module trong cùng process vẫn không tương đương với service độc lập. Chúng có thể chia sẻ bộ nhớ và tài nguyên, không scale process riêng, và dần gọi xuyên qua interface nội bộ nếu không có quy tắc ngăn lại. Tác giả nhận xét rằng sự tách biệt module trong một monolithic process thường khó giữ lâu trong thực tế; process boundary có thể buộc các nhóm chú ý hơn tới hygiene, nhưng đó không nên là lý do duy nhất để tách process. Nếu nhu cầu chỉ là giữ code và ownership rõ, interface module cùng luật dependency ở build/CI có thể đủ.

Thư viện vẫn có chỗ dùng: code tiện ích chung, không mang quy tắc hay trạng thái thuộc quyền sở hữu của một capability, thường là ứng viên tốt. Nhưng dùng một library chung như contract giao tiếp giữa hai service có thể khiến cả hai phải theo cùng kiểu dữ liệu và lịch phát hành. Lúc đó code reuse đã tạo coupling vào implementation; API hoặc event do owner công bố thường diễn đạt ranh giới nghiệp vụ rõ hơn.

## Quyền sở hữu dữ liệu vẫn cần rõ dù chỉ có một database server

`Order`, `Inventory` và `Payment` có thể cùng lưu trong một database cluster mà vẫn thuộc các module khác nhau. **Ownership** trả lời ai định nghĩa sự thật, ai được thay đổi nó, và bên khác phải yêu cầu thay đổi qua cách nào. Nó không nhất thiết có nghĩa mỗi module mua một database server.

| Module | Sự thật do module sở hữu | Consumer khác nên yêu cầu gì? |
| --- | --- | --- |
| Order | Trạng thái đơn, các item đã chốt, quy tắc chuyển trạng thái đơn | Tạo đơn, hỏi trạng thái, yêu cầu hủy nếu còn được phép |
| Inventory | Số lượng sẵn có và reservation | Giữ chỗ hoặc giải phóng hàng theo một yêu cầu có định danh |
| Payment | Trạng thái authorization, capture, refund và tham chiếu tới cổng thanh toán | Yêu cầu authorize/capture/refund và nhận kết quả có ngữ nghĩa rõ |

Database-per-service ở microservices là cách tách mạnh hơn để enforce ownership và triển khai độc lập; nó không phải điều kiện bắt buộc để một monolith có module. Trong một database chung, module vẫn nên là bên duy nhất ghi dữ liệu của mình. Consumer khác có thể đọc qua API nội bộ hoặc một projection được công bố có chủ đích, nhưng cần biết bản đọc đó cập nhật khi nào và ai sửa schema.

Hình 1-7 và 1-8 minh họa hai mức tổ chức khác nhau: các module vẫn nằm trong cùng một process và cần được deploy cùng nhau, nhưng ở hình thứ hai dữ liệu được chia theo module thay vì để database tiếp tục là một khối chung. Khi module có ranh giới tốt, các nhóm có thể làm việc song song mà vẫn giữ cách triển khai đơn giản. Newman lưu ý đây là một thách thức phổ biến: code có thể đã chia module trong khi database vẫn giữ các bảng và phụ thuộc đan xen, khiến việc tách service về sau khó hơn. Chia dữ liệu theo owner giúp làm rõ ai được ghi và giảm một kiểu coupling, nhưng không tự biến module thành service hay bảo đảm migration sẽ nhẹ. Sách nêu Shopify như một ví dụ về modular monolith tại thời điểm xuất bản; đó là một trường hợp minh họa, không phải bằng chứng rằng mọi tổ chức nên chọn cùng một kiến trúc.

Trong ví dụ của Richardson, Order Service sở hữu bảng `ORDERS`, còn Customer Service sở hữu `CUSTOMERS`. Nhờ vậy, đội Order có thể đổi schema nội bộ mà không phải kéo đội Customer vào mọi lần sửa; khi chạy, Customer cũng không phụ thuộc vào việc Order đang giữ một database lock. “Mỗi service có datastore riêng” nói về quyền sở hữu và đường truy cập dữ liệu, không bắt buộc phải mua một database server vật lý cho từng service. Nhiều datastore có thể dùng chung server; khi đó CPU, bộ nhớ, I/O và giới hạn của cụm vẫn là tài nguyên chung cần theo dõi. Ranh giới dữ liệu làm rõ ai được đọc/ghi và phối hợp theo contract nào, chứ không xóa mọi dạng tranh chấp tài nguyên.

Một transaction chung đôi khi là lựa chọn hợp lệ trong một process; điều cần tránh là vô tình dựa vào một transaction xuyên mọi bảng để che đi việc không rõ ai sở hữu invariant. Nếu một hành động phải đổi nhiều module, hãy chỉ ra module nào điều phối, điều kiện nào phải giữ, và lỗi giữa chừng được xử lý thế nào. “Cùng một database” không tự trả lời các câu hỏi ấy.

## Cohesion: code đổi cùng lý do nên ở gần nhau

**Cohesion** nói về mức độ các phần trong một module cùng phục vụ một mục đích. Newman tóm tắt trực giác bằng câu “code thay đổi cùng nhau thì nên ở cùng nhau”. Khi hành vi liên quan bị rải qua nhiều module, cohesion giảm; khi một thay đổi ở module này buộc module khác đổi theo, coupling tăng. Cấu trúc vừa cohesion thấp vừa coupling cao sẽ khó ổn định và tốn kém mỗi khi sửa. Nếu thêm quy tắc giao hàng nhanh luôn làm đổi cách tính phí đơn hàng và trạng thái đơn, chúng có thể thuộc cùng capability hoặc cần một interface rõ giữa hai capability. Nếu đổi cách gửi email không nên làm đổi trạng thái payment, đặt cả hai dưới một module “miscellaneous” sẽ làm ranh giới khó hiểu.

Về lịch sử, Larry Constantine phác thảo hai khái niệm này tại National Symposium on Modular Programming năm 1968, cùng hội nghị nơi Conway’s law có tên. Hai hội nghị do NATO bảo trợ trong năm đó cũng góp phần đưa software engineering thành một lĩnh vực nổi bật; cuốn *Structured Design* của Constantine và Edward Yourdon về sau ảnh hưởng đến nhiều thế hệ lập trình viên. Đây là bối cảnh của khái niệm; khi thiết kế, câu hỏi thực tế vẫn là thay đổi có gom vào một nơi hay bị rải qua nhiều nơi.

“Code thay đổi cùng nhau” không có nghĩa là gom mọi thứ vào một module lớn. Câu hỏi là những phần nào thường đổi vì cùng một yêu cầu nghiệp vụ và có cùng một lý do thay đổi. Nếu sửa quy trình duyệt hóa đơn buộc phải tìm và triển khai lại nhiều service, hãy xem logic đó có bị chia qua những ranh giới không phản ánh cách nghiệp vụ thay đổi hay không. Mục tiêu là giảm số nơi cần sửa và số lần phải phối hợp, đồng thời vẫn giữ các trách nhiệm khác nhau dễ nhận ra.

Một thay đổi cụ thể giúp kiểm tra cohesion: thêm tùy chọn quà tặng vào đơn hàng. Ta cần đổi những hành vi nào? Nếu phải sửa model dùng chung ở nhiều tầng, mapping ở một service trung tâm, schema toàn cục và các consumer không liên quan, capability đang bị rải. Nếu phần lớn thay đổi nằm trong `orders`, còn `inventory` chỉ nhận một yêu cầu rõ ràng và `payments` không đổi, boundary có vẻ phù hợp hơn. Đây là bằng chứng từ luồng thay đổi, không phải quy tắc rằng một feature tuyệt đối chỉ được chạm một module.

Khi áp dụng vào service, sách chuyển hai nguyên tắc quen thuộc ở mức class/package thành cách rà chi phí thay đổi. **Single Responsibility Principle (SRP)** hỏi một phần có đang gánh một trách nhiệm tập trung hay nhiều lý do thay đổi độc lập. **Common Closure Principle (CCP)** gợi ý gom những phần thường đổi vì cùng một loại thay đổi. Ở mức service, ý thực tế là một yêu cầu nghiệp vụ nên buộc ít service và ít team phải phối hợp hoặc phát hành lại.

Trang 87 cụ thể hóa mục tiêu của CCP: lý tưởng là một thay đổi chỉ ảnh hưởng một team và một service; sách gọi CCP là cách chống lại distributed monolith. SRP và CCP là hai trong 11 nguyên tắc của Robert C. Martin, được sách xem là đặc biệt hữu ích khi phân rã service; các nguyên tắc còn lại chủ yếu nhắm tới class/package. Đây không phải giấy phép biến mỗi class thành service: capability/subdomain cùng SRP/CCP chỉ giúp tìm ứng viên, còn transaction management và giao tiếp liên tiến trình vẫn phải được giải quyết.

Đây là heuristic, không phải “mỗi class một service” hay cam kết một feature chỉ chạm đúng một service. Capability vẫn có thể cộng tác; tách boundary còn thêm latency, lỗi một phần và vận hành. Nếu Order, Kitchen, Delivery và Accounting luôn cùng release chỉ vì một quy tắc đặt hàng, hãy xem trách nhiệm nào thật sự liên quan và dependency nào đang làm change lan rộng. Nếu một service gọi nhiều service khác cho từng bước nhỏ, hãy cân nhắc batch hoặc boundary gọn hơn. Tách khi có lý do vận hành/ownership riêng; gộp khi giao tiếp qua mạng tốn hơn giá trị của tính độc lập.

## Coupling: bốn dạng phụ thuộc có chi phí khác nhau

**Coupling** xuất hiện khi thay đổi ở một phần buộc phần khác phải đổi, chạy cùng thời điểm hoặc biết chi tiết nội bộ. Không phải mọi phụ thuộc đều sai: các capability nghiệp vụ phải phối hợp. Câu hỏi là phụ thuộc nào cần thiết, phụ thuộc nào vô tình, và nó buộc ta làm gì.

Newman lưu ý đây là cách phân loại ông thấy hữu ích khi bàn về coupling trong hệ phân tán, chứ không phải danh mục đầy đủ hay lời phủ nhận các phân loại trước của Meyer, Yourdon và Constantine.

| Dạng coupling | Dấu hiệu | Cách giảm mà không phủ nhận nhu cầu nghiệp vụ |
| --- | --- | --- |
| Implementation | `orders` đọc trực tiếp schema/tables nội bộ của `inventory` | Che implementation sau interface hoặc read model có chủ sở hữu |
| Temporal/runtime | Một lời gọi đồng bộ chỉ thành công nếu mọi downstream đang sẵn sàng đúng lúc | Cache khi dữ liệu cho phép, giảm call chain, hoặc dùng giao tiếp bất đồng bộ nếu nghiệp vụ chấp nhận; mỗi cách có trade-off |
| Deployment | Một thay đổi nhỏ vẫn phải build và triển khai toàn bộ ứng dụng; hoặc release train bắt nhiều service đi cùng nhau | Giảm phạm vi release khi điều đó có giá trị; modular monolith vẫn chấp nhận deploy chung một cách có chủ ý |
| Domain | `orders` cần biết đơn hàng nào được giữ hàng hoặc thanh toán | Chia sẻ đúng khái niệm và dữ liệu tối thiểu qua contract ổn định; không thể xóa nhu cầu nghiệp vụ bằng cách đặt thêm layer |

Trong hệ phân tán, một network call chậm hoặc thất bại khác một lời gọi hàm trong cùng process. Một thay đổi có thể gây timeout, partial failure hoặc kết quả chưa rõ. Vì vậy việc tách service có thể giảm deployment coupling nhưng đồng thời thêm temporal coupling và chi phí giao tiếp. Hãy nêu dạng coupling đang giải quyết trước khi chọn công nghệ.

## Information hiding: giữ implementation đổi được mà không làm consumer đổi theo

**Information hiding** là giấu các quyết định có thể đổi bên trong module và giữ interface bên ngoài ổn định. Parnas trình bày ý tưởng này từ bài toán xác định ranh giới module; chú thích của sách ghi ông đã chia sẻ nó từ năm 1971, trước bài báo nổi tiếng năm 1972 thường được trích dẫn là nguồn gốc. Trong service, cùng nguyên tắc giúp consumer không phụ thuộc vào cấu trúc lưu trữ nội bộ.

Ý tưởng cốt lõi là tách những chi tiết có khả năng thay đổi thường xuyên khỏi phần ổn định hơn, rồi đặt ranh giới để che các chi tiết ấy. Khi implementation bên trong đổi mà contract vẫn tương thích, module có thể được sửa mà không buộc consumer đổi theo. Vì vậy nên công khai ít nhất có thể: một khi consumer đã dựa vào field, bảng hay endpoint, thu hồi nó thường cần phối hợp. Information hiding có liên quan đến encapsulation trong lập trình hướng đối tượng nhưng không đồng nghĩa hoàn toàn; đóng gói dữ liệu và hành vi trong class là một cách, còn information hiding còn là quyết định xem thay đổi nào cần được che sau ranh giới nào.

Nếu `recommendations` cần thông tin order, cách ngắn nhất có thể là query bảng `orders`. Nhưng khi Order đổi tên cột, tách bảng hoặc thay database, consumer bị hỏng dù khái niệm “đơn hàng đã mua” không đổi. Một interface do Order sở hữu có thể trả dữ liệu đã chọn cho nhu cầu consumer. Nếu consumer cần đọc khối lượng lớn, chủ sở hữu có thể công bố dataset hoặc projection theo hợp đồng riêng thay vì cho phép đọc tùy ý database gốc.

Hình 1-9 cho thấy vấn đề cụ thể: Recommendation đọc trực tiếp database do Order sở hữu. Consumer khi đó phụ thuộc không chỉ vào dữ liệu nghiệp vụ mà còn vào schema, cách tổ chức bảng, dialect SQL và những giả định về bản ghi. Hình 1-10 thay đường đọc trực tiếp bằng lời gọi Order API; Hình 1-11 dùng một database được Order công bố riêng cho truy vấn khối lượng lớn, với cấu trúc phù hợp hơn nhu cầu consumer. Cả API lẫn dataset đều giữ quyền thay đổi database nội bộ ở phía owner, miễn là contract đã công bố vẫn được đáp ứng.

Hãy thiết kế interface từ phía người dùng của nó: hỏi consumer họ cần quyết định hoặc hành động gì, rồi định nghĩa contract đáp ứng điều đó. Đừng lộ nguyên schema nội bộ chỉ vì nó đang tiện. Một khi consumer dựa vào field, endpoint hay bảng, bỏ nó đi sẽ cần phối hợp. Hiding một chi tiết hôm nay vẫn cho phép công bố nó sau; đã công bố rộng thì khó thu lại.

Đó là cách nghĩ **outside-in**: bắt đầu bằng nhu cầu của những người hoặc service thực sự sẽ gọi interface, rồi mới quyết định contract và implementation. Tác giả ví contract như giao diện người dùng: ta hỏi người dùng, thử và điều chỉnh để họ làm được việc; không lấy nguyên data model nội bộ rồi mặc định đó là API phù hợp cho mọi consumer.

## Khi lời gọi đồng bộ buộc các service phải cùng lúc sẵn sàng

**Temporal coupling** xuất hiện khi việc gửi yêu cầu và xử lý yêu cầu phải xảy ra trong cùng một khoảng thời gian. Hình 1-12 minh họa Warehouse gọi Order qua HTTP đồng bộ để lấy đơn; Order lại gọi Customer để lấy thông tin khách. Để thao tác hoàn tất, cả ba service phải đang chạy và có thể liên lạc được. Nếu một mắt xích không trả lời, lời gọi phía trên có thể chờ hoặc thất bại dù chính nó vẫn hoạt động.

Sách nêu cache như một cách tránh gọi Customer trong một số trường hợp, nếu Order đã giữ thông tin cần thiết. Cách này giảm phụ thuộc tức thời nhưng cần cân nhắc dữ liệu có được phép cũ đến mức nào. Giao tiếp bất đồng bộ qua broker cho phép gửi yêu cầu để xử lý khi service nhận đã sẵn sàng, thay vì giữ lời gọi đồng bộ chờ nó. Đổi lại, bên gửi không tự nhận được kết quả ngay trong cùng lời gọi. Vì vậy, hãy xác định nghiệp vụ có cần câu trả lời tức thì không trước khi chọn cache hay message; bất đồng bộ đổi thời điểm và cách phối hợp, không làm nhu cầu nghiệp vụ biến mất.

## Domain coupling cần thiết; dữ liệu thừa thì không

Trong một hệ gồm nhiều service, chúng vẫn phải tương tác vì các bước trong nghiệp vụ liên quan nhau. Đó là **domain coupling**: quan hệ giữa các service phản ánh quan hệ trong domain. Muốn đặt hàng cần biết khách đã chọn mặt hàng nào; muốn giao sản phẩm cần biết nơi nhận. Những thông tin ấy có thể do các service khác nhau sở hữu, nên contract cần mang đúng phần cần thiết để công việc tiếp diễn.

Một warehouse phải biết sản phẩm nào cần đóng gói và địa chỉ nào cần giao; thông tin về giá mua nội bộ, thẻ thanh toán hay toàn bộ lịch sử khách hàng có thể không cần cho công việc đó. Nghiệp vụ tạo ra một mức domain coupling không thể biến mất. Nhưng ta có thể giới hạn phần được chia sẻ theo consumer và mục đích sử dụng.

Ví dụ `PickInstruction` có thể chứa SKU, số lượng, địa chỉ giao hàng và mã đơn để tra cứu; nó không cần copy toàn bộ object `Order` cùng mọi field nhạy cảm. Nếu người gửi phát event thay vì gọi API, dependency runtime đổi chiều: Order không cần chờ Warehouse hoàn tất ngay, nhưng giờ phải xác định event semantics, retry, thứ tự và consumer xử lý lại thế nào. Chọn lời gọi hay event dựa trên quan hệ nghiệp vụ và nhu cầu thời gian, không phải chỉ để “giảm coupling”.

Với một monolith, interface nội bộ có thể được gọi đồng bộ mà không dùng network. Với microservices, hai capability sẽ phải qua một protocol và xử lý lỗi giao tiếp. Cùng khái niệm nghiệp vụ có thể giữ nguyên, nhưng chi phí thực hiện thay đổi.

## Phạm vi release tạo ra deployment coupling

**Deployment coupling** là việc các phần phải được phát hành cùng nhau. Trong ví dụ một process gồm các module liên kết tĩnh, chỉ cần sửa một dòng code cũng phải build và deploy cả monolith. Điều này có thể bị quy định bởi cách đóng gói kỹ thuật, nhưng cũng có thể do quy trình nhóm chọn.

Một **release train** gom các thay đổi kể từ lần phát hành trước và đưa chúng lên theo lịch định trước. Đây có thể là bước hữu ích khi chưa thể phát hành theo yêu cầu, nhưng nếu tất cả service đều bị deploy ở mỗi chuyến tàu dù không đổi, lịch phát hành đang tạo thêm coupling. Thay đổi nhỏ hơn thường có phạm vi rủi ro hẹp hơn; khi có lỗi, đội phải lần theo ít thay đổi hơn và phản hồi sớm hơn. Đây là một trong các lý do continuous delivery hướng đến tích hợp thường xuyên, release nhỏ và khả năng triển khai khi cần.

Không nhất thiết phải tách microservice mới giảm được deployment coupling. Một số runtime, như Erlang mà tác giả nêu, cho phép đưa phiên bản module mới vào process đang chạy. Khả năng đó tùy runtime và kiến trúc ứng dụng; nguyên tắc rộng hơn là phát hành ít phần không liên quan hơn, bằng cơ chế phù hợp với hệ thống đang có.

## Module và nhóm cần có chủ sở hữu phù hợp

Conway’s law nhắc rằng thiết kế hệ thống thường phản ánh cách các nhóm giao tiếp. Nếu tổ chức chia nhóm theo frontend, database và Java nhưng muốn thay đổi customer checkout nhanh, một feature vẫn phải đi qua ba hàng đợi và ba lịch deploy. Chia code theo capability có thể tạo ranh giới kỹ thuật dễ dùng hơn, nhưng khi ownership của nhóm vẫn cắt ngang ranh giới đó, coordination cost chưa biến mất.

Hình 1-4 và 1-5 cho thấy khoảng cách ấy trong cách tổ chức. Ở mô hình IT truyền thống, lãnh đạo kỹ thuật, quản lý và các nhóm delivery nằm trong các silo; product owner ở phía business, còn đường giao tiếp phải băng qua ranh giới giữa hai bên. Newman mô tả kết quả là quyền sở hữu sản phẩm dễ rơi vào vùng mơ hồ. Ở mô hình công ty công nghệ trong Hình 1-5, product owner làm việc cùng delivery team quanh từng dòng sản phẩm hướng tới khách hàng, còn technical leadership hỗ trợ các nhóm. Cách sắp xếp này giúp gắn ownership với capability và giảm tranh chấp delivery; nó là một hướng tổ chức có thể áp dụng, không phải khuôn bắt buộc hay hiệu quả tự có chỉ nhờ đổi tên hệ thống thành microservices.

Nhóm cross-functional có thể chịu trách nhiệm phát triển, test, deploy và vận hành một hoặc nhiều capability liên quan. Khi một nhóm lớn lên, số quan hệ giao tiếp cần phối hợp có thể tăng gần bậc hai theo số người; chia nhóm nhỏ giúp giảm handoff và làm rõ nơi quyết định thuộc về ai. Cỡ tối đa 8–12 người hoặc “two-pizza team” là hướng dẫn của các tác giả trong bối cảnh được mô tả, không phải giới hạn khoa học áp dụng cho mọi nơi.

Hình 1.16 đặt **architecture**, **organization** và **process** thành ba cạnh cùng hỗ trợ việc phát hành nhanh, thường xuyên và đáng tin cậy. Chỉ tách kiến trúc mà vẫn giữ hàng đợi bàn giao dài hoặc quy trình release thủ công thì chưa tạo được nhịp delivery ấy. “Reverse Conway maneuver” là chủ động sắp xếp cách các nhóm giao tiếp quanh ranh giới kiến trúc mong muốn. Nhóm nên tập trung vào một sứ mệnh hoặc capability nghiệp vụ, có thể tự xây, test, deploy và vận hành phần mình sở hữu; cần chỉ rõ nhóm nào chịu trách nhiệm về service cùng mục tiêu dịch vụ của nó. Khi cần mở rộng tổ chức, thêm nhóm quanh capability và kết nối họ thành một “team of teams” khi công việc đòi hỏi phối hợp, thay vì lập một nhóm chức năng dùng chung cho mọi thay đổi. Đây là hướng thiết kế tổ chức của tác giả, không phải khuôn bắt buộc.

Đừng tạo một service/module mà không biết ai giữ nó hoạt động, ai đổi contract và ai trả lời khi dữ liệu sai. Ngược lại, việc trao ownership cũng không có nghĩa mỗi nhóm tự chế mọi chuẩn; một số quy ước vận hành và interface chung giúp toàn hệ phối hợp.

Độc lập deploy cũng cần một quy trình phát hành đáng tin cậy. Waterfall với đợt release lớn, thưa và nhiều bàn giao làm yếu đi lợi ích của service nhỏ; hướng sách đề xuất là kết hợp cách làm linh hoạt với tự động hóa cao. **Continuous delivery** kiểm thử và tích hợp thay đổi đủ thường xuyên để phiên bản luôn có thể được đưa an toàn tới production hoặc người dùng; deployment vẫn là quyết định riêng. **Continuous deployment** đi thêm một bước: tự động đưa mọi thay đổi đã đạt điều kiện lên production. Hai khái niệm liên quan nhưng không đồng nghĩa. Đổi mô hình tổ chức còn có tác động con người: nhóm có thể phải rời cách làm cũ, trải qua một giai đoạn chưa ổn định rồi mới hình thành cách làm mới. Richardson gọi các chặng này là Ending/Loss/Letting Go, Neutral Zone và New Beginning; đó là mô hình để hiểu quá trình thay đổi, không phải lịch trình chắc chắn cho mọi tổ chức. Bài [mô tả kiến trúc và ghi quyết định](/vi/notes/system-design/architecture-views-and-decisions/) giải thích cách làm rõ ownership và những ranh giới giao tiếp trong các góc nhìn hệ thống.

Sách nối continuous delivery với bốn phép đo để xem luồng thay đổi có tốt lên hay không. Chúng đo cả tốc độ lẫn độ ổn định, nên không nên tối ưu một con số riêng lẻ:

| Phép đo | Câu hỏi nó trả lời |
| --- | --- |
| Tần suất triển khai | Một nhóm hoặc service đưa thay đổi lên production thường xuyên đến đâu? |
| Lead time for changes | Từ lúc thay đổi được commit đến khi chạy production mất bao lâu? |
| Mean time to recover | Khi một thay đổi gây sự cố, mất bao lâu để khôi phục dịch vụ? |
| Change failure rate | Bao nhiêu phần trăm lần triển khai cần rollback, hotfix hoặc biện pháp khắc phục khác? |

Ở trang 61, sách còn nêu Amazon với nhịp khoảng 11,6 giây giữa các lần deploy và Netflix với lead time khoảng 16 phút. Đây là các ví dụ thuộc thời điểm sách viết, không phải mục tiêu mặc định hay số liệu hiện tại. Cần nhìn các phép đo theo service hoặc nhóm và theo xu hướng; nếu chỉ ép tăng số lần deploy, đội có thể làm tăng lỗi thay vì rút ngắn phản hồi.

Các giai đoạn thay đổi cũng có ví dụ cụ thể trong FTGO. Nhóm từng sở hữu mô hình dữ liệu dùng chung có thể cảm thấy vai trò bị đe dọa khi mỗi service tự sở hữu mô hình dữ liệu của mình. Ending/Loss/Letting Go là lúc phải buông cách làm cũ và có thể xuất hiện phản kháng; Neutral Zone là khoảng chuyển tiếp dễ bối rối, thử sai và giảm nhịp; New Beginning là khi nhóm hiểu và bắt đầu đón nhận cách làm mới. Các tên gọi này giúp người dẫn dắt nhận ra nhu cầu hỗ trợ ở từng giai đoạn; chúng không dự đoán chính xác cảm xúc hay thời lượng của từng người.

## Microservices đem lại thêm lựa chọn, không tự sinh ra tự chủ

Newman định nghĩa microservice là một service có thể triển khai độc lập, được mô hình hóa quanh domain nghiệp vụ, giao tiếp qua network và sở hữu dữ liệu sau một interface rõ. Đây là các đặc tính để suy nghĩ về boundary, không phải checklist cho phép ta kết luận service độc lập chỉ vì có endpoint riêng. Kích thước dòng code không định nghĩa service.

Đổi kiến trúc không tự đổi các việc người dùng cần làm: FTGO vẫn phải nhận đơn, thu tiền và giao món. Điều thay đổi là cách tổ chức phần mềm để đáp ứng các **quality attributes** như maintainability, extensibility và testability. Trong câu chuyện này, các thuộc tính ấy suy giảm khi ứng dụng lớn lên. Tách service chỉ đáng cân nhắc nếu một ranh giới cụ thể giúp cải thiện vấn đề đó; bản thân số lượng service không bảo đảm chất lượng tốt hơn.

Trong phần mở đầu, Newman xâu chuỗi microservices từ những thực hành đã có: Domain-Driven Design giúp mô hình hóa nghiệp vụ; continuous delivery làm thay đổi được đưa ra thường xuyên; cách web và hexagonal architecture tổ chức giao tiếp, logic; virtualization cùng infrastructure automation làm môi trường linh hoạt; còn các đội nhỏ sở hữu vòng đời service đem lại kinh nghiệm thực tế. Microservices vì vậy hình thành từ nhiều ý tưởng và cách làm tích lũy, không phải một phát minh tách rời lịch sử. Đây là tiến trình tác giả mô tả, không phải lộ trình bắt buộc cho mọi tổ chức.

Richardson mô tả microservices như một **architectural style** ở góc nhìn implementation: ứng dụng gồm nhiều component có thể triển khai; mỗi component là một service, còn các connector là giao thức để chúng phối hợp. Một monolith, theo cùng góc nhìn, là một component có thể triển khai. Cách gọi này không quyết định cấu trúc bên trong: một monolith vẫn có thể chia module rõ và dùng kiến trúc hexagonal; mỗi service cũng thường có logical view riêng với business logic ở trong và adapter ở ngoài. Vì vậy, hãy tách hai câu hỏi: ta tổ chức code nội bộ thế nào, và ta phát hành/vận hành các phần thành bao nhiêu component?

Các tác giả xem interface và ownership là cách module hóa mạnh hơn: consumer khó vượt qua API để truy cập implementation, và một service có thể được phát triển, test, deploy hoặc scale riêng nếu contract cùng tổ chức thật sự cho phép. “Không phụ thuộc công nghệ” có nghĩa contract không bắt consumer biết implementation; nó không yêu cầu mỗi service dùng một ngôn ngữ khác. Một đội có thể chọn cùng stack cho tất cả service nếu điều đó đơn giản hơn để xây dựng và vận hành.

Điều đó cũng không đòi hỏi đội phải đổi cả ngôn ngữ, nền tảng cloud và công cụ triển khai cùng lúc. Newman khuyên bắt đầu bằng công nghệ đội đã biết, xử lý các khó khăn của hệ phân tán khi chúng xuất hiện, rồi chỉ thêm công nghệ mới khi nó giải quyết được một vấn đề cụ thể. Kubernetes, Docker, public cloud hay một ngôn ngữ riêng cho từng service đều là lựa chọn, không phải điều kiện để kiến trúc được gọi là microservices. Đổi nhiều lớp cùng lúc còn khiến ta khó biết yếu tố nào tạo ra lợi ích hoặc gây ra sự cố.

| Có thể đạt được | Điều kiện để lợi ích xuất hiện |
| --- | --- |
| Triển khai độc lập | Một service đổi và release mà không bắt buộc deploy consumer hoặc provider khác |
| Scale theo tải riêng | Workload của capability khác nhau đủ để quản lý instance và tài nguyên riêng có ích |
| Nhóm tự chủ | Team sở hữu contract, dữ liệu và pipeline, và không phải liên tục thương lượng thay đổi liên-service |
| Thử công nghệ khác | Có năng lực vận hành stack khác, thư viện và quy trình an toàn để giữ nó |
| Fault isolation tốt hơn | Process và tài nguyên được tách thật; dependency failure không làm mọi service ngừng hoạt động cùng lúc |

Hình 1.7 áp dụng ý tưởng đó cho FTGO. Ứng dụng di động của khách và người giao hàng đi qua **API Gateway**; nhà hàng dùng **Restaurant Web UI**. Gateway đưa ra REST API rồi định tuyến tới các service nghiệp vụ. Mỗi service có REST API và datastore riêng: Order quản lý đơn, Delivery quản lý giao hàng, Restaurant lưu thông tin nhà hàng, Kitchen xử lý chuẩn bị món, Accounting phụ trách hóa đơn/thanh toán, còn Notification gửi thông báo. Accounting gọi Stripe; Notification dùng Twilio hoặc Amazon SES. Người gọi đi qua API thay vì đọc bảng nội bộ của service.

Đây vẫn là một ví dụ kiến trúc, không phải danh sách service chuẩn cho mọi cửa hàng. So với Hình 1.1, nhiều capability trước đây là module trong một Java WAR nay có API, datastore và đơn vị triển khai riêng. Nhóm có thể phát triển, test, deploy và scale chúng riêng nếu contract cùng quy trình cho phép. Bài [service boundary và rollout độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) đi sâu vào các điều kiện để sự độc lập đó tồn tại cả khi schema và phiên bản cũ/mới cùng chạy.

Hình 1.8 làm rõ điều kiện delivery: nhóm Order, Restaurant và Delivery có repository cùng pipeline CI riêng để đưa service của mình lên production. Sách nối tốc độ phát hành với ba khả năng: service đủ nhỏ để viết và chạy test tự động; thay đổi cục bộ có thể deploy mà không phải chờ service khác; và team sở hữu việc phát triển, test, deploy cũng như vận hành. Khi có đủ các điều kiện ấy, đường từ thay đổi tới phản hồi người dùng ngắn hơn. Nếu các service vẫn dùng chung schema, thay đổi contract liên tục hoặc cần release train chung, số process tăng nhưng tốc độ và quyền tự chủ chưa chắc tăng.

“Key Benefits” cũng nhắc rằng nhiều lợi ích vốn thuộc về distributed systems nói chung. Độ hạt nhỏ của microservices có thể giúp áp dụng chúng có chọn lọc hơn, nhưng số service và kết nối tăng cũng làm tăng phần phải triển khai, quan sát và xử lý lỗi. Service boundary chỉ đóng vai trò như một **bulkhead** khi lỗi một nơi không lan qua dependency hay tài nguyên dùng chung; lúc đó phần còn lại có thể tiếp tục hoặc giảm chức năng có chủ đích. Đây là khả năng cần thiết kế, không phải hệ quả tự động của việc tách process.

Hình 1-1 dùng mạng xã hội làm ví dụ: Friends chạy Go với graph database, Posts chạy Ruby với document store, còn Pictures chạy Java với blob store. Mỗi capability có thể chọn công nghệ hợp với kiểu dữ liệu và thao tác của nó. Hình này minh họa một lựa chọn, không khuyên tạo nhiều stack cho mọi service; chi phí kỹ năng, thư viện, bảo mật, quan sát và hỗ trợ phải đáng với lợi ích workload. Một stack thống nhất thường hợp lý nếu nhu cầu không khác nhau đủ nhiều.

Bảng 1.1 của sách đối chiếu một số kiểu SOA với microservices: SOA thường dùng “smart pipes” như ESB và giao thức/schema nặng; logic điều phối có thể nằm trong ESB và dữ liệu tập trung trong global model/shared database. Microservices nhấn mạnh “dumb pipes” như REST, gRPC hoặc message broker, cùng data model/datastore do từng service sở hữu. Sách cũng mô tả service SOA thường lớn hơn, còn service microservices thường nhỏ hơn nhưng không bắt buộc phải cực nhỏ. Đây là so sánh ở mức mô hình tác giả dùng để giải thích modularity, không phải định nghĩa áp dụng cho mọi hệ SOA; cần nhìn cách hệ thống cụ thể trao đổi, chia sẻ dữ liệu và triển khai.

Đây là các lựa chọn mà kiến trúc có thể mở ra, không phải bảo đảm. Một hệ microservices với database dùng chung, release train chung và interface hay đổi vẫn có coupling. Một modular monolith với ownership rõ có thể cho đội phát triển song song dù cùng release.

## Chi phí phân tán phải được trả mỗi ngày

Microservice là distributed system. Gọi qua mạng chậm và biến động hơn method call; packet mất hoặc service vắng mặt; lời gọi có thể timeout sau khi phía kia đã thực hiện thao tác; từng dependency cần quan sát, deploy, bảo mật và khôi phục. Một use case chạm nhiều service có thể cần saga thay cho transaction database đơn, query qua API composition hoặc CQRS view thay cho join trực tiếp, và kiểm thử contract để thay cho một test end-to-end khổng lồ.

Chương 2 của *Microservices Patterns* biến các chi phí ấy thành năm phép thử cho ranh giới. **Latency:** đếm số round trip mà một thao tác cần; batch API có thể gom nhiều lần gọi, nhưng nếu giao tiếp vẫn quá đắt thì nên gộp service hoặc giữ lời gọi nội bộ trong cùng process. **Availability:** nếu Order gọi đồng bộ Consumer, Restaurant, Kitchen và Accounting để tạo đơn, một service không sẵn sàng có thể chặn cả thao tác; messaging có thể bỏ việc chờ tức thời, nhưng đổi sang xử lý nhiều bước và trạng thái tạm thời. **Consistency:** cập nhật nhiều database không còn nằm trong một transaction cục bộ; sách giới thiệu Saga như chuỗi transaction cục bộ và chấp nhận tính nhất quán sau cùng trong các tình huống phù hợp. **Consistent view:** mỗi database có thể nhất quán riêng nhưng không tạo ra một snapshot ACID toàn cục; nếu nghiệp vụ thật sự cần điều đó, dữ liệu liên quan có thể phải ở cùng service. Cuối cùng, một **god class** thường báo hiệu nhiều trách nhiệm và model đã bị buộc vào nhau; model riêng theo context giúp tách chúng, nhưng đòi hỏi contract và cách đồng bộ rõ ràng. Chi tiết ví dụ Order và API cộng tác nằm trong bài [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/).

Thêm service cũng thêm moving parts: discovery, deployment automation, health, log/trace/metrics, config, security và người trực. Feature đi qua nhiều service cần rollout theo dependency và contract tương thích. Nếu một service được tách nhưng đội không có automation hoặc kỹ năng delivery tương ứng, việc “độc lập” tồn tại trên sơ đồ chứ không ở trong quy trình làm việc.

Đây là ý của mục “No Silver Bullet”: microservices không miễn phí, không phù hợp như một chiếc búa dùng cho mọi vấn đề, và vẫn giữ độ khó của hệ phân tán. Trước khi mong đợi lợi ích, đội cần làm tốt deployment, testing, monitoring, cách scale và khả năng phục hồi. Những câu hỏi như transaction xuyên nhiều service hay CAP cũng có thể xuất hiện; chúng cần thiết kế rõ, chứ không tự biến mất nhờ tạo thêm process. Bối cảnh của từng tổ chức và từng hệ thống quyết định nên tách đến đâu.

Đây là lý do modular monolith thường là lựa chọn hữu ích: nó cho phép rèn boundary và ownership trong một deployable, trong khi chưa bắt đội giải quyết mọi failure mode mạng. Nó không loại bỏ lỗi database hay external dependency; nó chỉ tránh biến mọi lời gọi nội bộ thành network call.

Richardson gọi kết quả của việc chia sai boundary là **distributed monolith**: các service vẫn phụ thuộc chặt và phải được phát hành cùng nhau, nhưng đội còn phải trả thêm độ trễ, lỗi một phần và chi phí vận hành qua mạng. Khi đó hệ thống gánh cả nhược điểm của monolith lẫn distributed system mà chưa có được quyền tự chủ. Không có thuật toán chung để chọn đúng service ngay từ đầu; việc phân rã là một quyết định thiết kế cần kiểm tra bằng domain, cách thay đổi thực tế và khả năng vận hành.

Điều này ảnh hưởng tới thời điểm áp dụng. Khi sản phẩm còn phải thử và đổi nhanh mô hình kinh doanh, chia thành nhiều service có thể làm mỗi lần sửa chậm hơn vì phải phối hợp, kiểm thử và triển khai nhiều phần. Bắt đầu bằng monolith có thể hợp lý; khi độ phức tạp của một ứng dụng đã thành vấn đề thật, đội có thể refactor rồi tách capability có boundary rõ. Đây là lập luận của tác giả trong ấn bản năm 2015, không phải quy tắc rằng mọi startup phải dùng monolith hay mọi hệ thống lớn phải dùng microservices.

Các trở ngại cũng nằm trong công cụ và quy trình. IDE, test và môi trường phát triển truyền thống thường giả định một ứng dụng; kiểm thử nhiều service cùng lúc khó hơn, nên cần automation và năng lực delivery phù hợp. Sách nêu Spinnaker, PaaS như Cloud Foundry/OpenShift, và Docker Swarm/Kubernetes làm ví dụ của thời điểm xuất bản; hãy xem chúng là minh họa cho nhu cầu tự động hóa, không phải khuyến nghị công nghệ hiện tại. Khi một feature đổi nhiều service, kế hoạch rollout cần tuân theo phụ thuộc giữa chúng; monolith thường có thể phát hành toàn bộ thay đổi trong một đơn vị.

Mỗi service sở hữu database riêng cũng khiến transaction và query xuyên service khó hơn. Phần này mới giới thiệu hướng giải: Saga để giữ tính nhất quán cho quy trình nghiệp vụ nhiều service; API composition hoặc CQRS view để truy vấn dữ liệu do nhiều service sở hữu. Xem [Saga, bù trừ và invariant nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/), [CQRS, projection và độ mới của dữ liệu truy vấn](/vi/notes/system-design/cqrs-projections-and-query-consistency/) và [API Gateway, BFF và ghép API](/vi/notes/system-design/api-gateway-bff-and-composition/) để học cơ chế cùng giới hạn.

## Scale cube giúp phân biệt nhân bản với chia theo trách nhiệm

*Microservices Patterns* dùng scale cube để tách ba cách tăng khả năng xử lý:

| Trục | Thay đổi gì? | Hữu ích cho câu hỏi nào? |
| --- | --- | --- |
| X — nhân bản ngang | Chạy N instance giống nhau sau load balancer | Cần thêm capacity/availability cho cùng một ứng dụng? |
| Z — phân vùng dữ liệu | Router gửi request tới instance phụ trách một phần dữ liệu, như customer ID | Dữ liệu hay traffic có thể chia thành partition? |
| Y — phân rã chức năng | Chia ứng dụng thành các service theo nhóm trách nhiệm | Độ phức tạp hoặc tốc độ delivery đòi hỏi module độc lập hơn? |

Các Hình 1.4–1.6 cho thấy ba trục khác nhau bằng cùng một kiểu request. Với X, load balancer gửi request tới bất kỳ bản sao nào vì các instance làm cùng một chức năng và có cùng dữ liệu logic. Với Z, router đọc `userId` trong request rồi gửi tới instance phụ trách partition của user đó; các bản sao giống nhau về code nhưng mỗi bản chỉ giữ một tập con dữ liệu. Với Y, ứng dụng được chia theo chức năng thành Order, Customer và Review service. Một service sau khi tách vẫn có thể nhân bản theo X và, nếu dữ liệu phù hợp, phân vùng theo Z. Vì vậy, Y thay cấu trúc chức năng; X và Z thay cách nhân bản hoặc chia dữ liệu.

Ví dụ trong sách giúp thấy chi phí của X-axis: ứng dụng cần 16 GB bộ nhớ; chạy hai bản sao giống nhau cần phân bổ 32 GB. Nếu module Customer cần khoảng 2 GB để chạy hiệu quả, hai bản sao riêng của module đó cần khoảng 4 GB trước overhead, thay vì nhân đôi cả ứng dụng. Y-axis có thể cho phép mở rộng riêng năng lực Customer, nhưng đây chỉ là phép tính minh họa; service mới vẫn có overhead, dependency và nhu cầu tài nguyên cần đo trong môi trường thật.

Hình 1-2 làm rõ việc nhắm capacity theo service: ví dụ trong hình có ba instance Posts, hai Friends và sáu Pictures. Nếu Pictures chịu tải cao hơn, ta có thể tăng riêng số instance của nó thay vì nhân bản cả ứng dụng; các con số trong hình minh họa, không phải tỷ lệ tối ưu. Newman cũng kể Gilt chuyển từ ứng dụng Rails nguyên khối khi tải tăng, rồi dùng provisioning theo nhu cầu để phân bổ tài nguyên sát hơn. Số lượng service mà tác giả nêu là ảnh chụp ở thời điểm xuất bản, không phải mục tiêu thiết kế hôm nay. Muốn tiết kiệm được chi phí, hệ thống vẫn cần ranh giới triển khai phù hợp, định tuyến, khả năng cấp tài nguyên và số liệu tải đáng tin cậy.

Z-axis cũng chạy nhiều bản sao, nhưng mỗi bản chịu trách nhiệm cho một phần dữ liệu. Nếu mỗi bản chỉ cần truy cập phần dữ liệu mình sở hữu, cách này có thể giảm tài nguyên so với việc mọi bản phải tải toàn bộ dữ liệu; khi một partition gặp sự cố, chỉ một phần dữ liệu có thể tạm thời không truy cập được. Đổi lại, ứng dụng phải định tuyến theo partition và có kế hoạch phân vùng lại, khôi phục dữ liệu. Việc chia partition tự nó không bảo đảm dữ liệu luôn sẵn sàng; kết quả còn phụ thuộc vào replication, backup và quy trình phục hồi. X và Z chủ yếu thay đổi cách tăng capacity; Y nhắm tới functional decomposition và modularity. Y không có nghĩa phải tạo một service cho mỗi entity hoặc mỗi bảng. Các module của modular monolith cũng có thể được tổ chức theo Y-axis trong cùng deployable.

## Kích thước service là kết quả của bối cảnh, không phải số dòng code

“Micro” dễ khiến ta đi tìm một con số LOC hay giới hạn thời gian cố định. Newman xem kích thước là chuyện theo bối cảnh: người đã làm một hệ thống 15 năm có thể thấy codebase 100.000 dòng vẫn dễ hiểu, trong khi người mới vào dự án thấy nó quá lớn. Một công ty vừa bắt đầu chuyển đổi, có thể chỉ vận hành mười service hoặc ít hơn, sẽ trả lời khác một công ty đã làm microservices nhiều năm và đang có hàng trăm service. Vì vậy, số dòng code hay số service riêng lẻ không nói được boundary có nhỏ và dễ hiểu với chính đội đang làm hay không.

Lịch sử tên gọi cũng nhắc ta đừng hiểu chữ “micro” như một đơn vị kích thước. Newman kể rằng năm 2011 James Lewis dùng tên “micro-apps” cho các thành phần nhỏ, dễ thay thế để triển khai chức năng nhanh và có thể viết lại bằng stack khác khi cần mở rộng. Khi thảo luận tiếp vào năm 2012, họ nhận ra đây không phải những ứng dụng tự chứa, nên “microservices” mô tả đúng hơn. Điểm cốt lõi là phạm vi dễ hiểu và dễ đổi, không phải một giới hạn số dòng.

Newman gợi ý đặt hai câu hỏi thực tế: đội có thể vận hành bao nhiêu service, và làm sao chọn ranh giới mà không tạo ra một hệ thống coupling chặt? Richardson mô tả service là mini-application có chức năng tập trung, chứ không bắt buộc cực nhỏ. Một interface nhỏ, ổn định và dễ thay đổi có ý nghĩa hơn một giới hạn code tùy tiện. Bắt đầu với ít module/service có ranh giới tốt, xem thay đổi thật, rồi chia nhỏ nếu có bằng chứng rằng nhóm cần tách.

Câu hỏi hữu ích là “đủ nhỏ, nhưng không nhỏ hơn mức cần thiết”: service càng nhỏ thì ta càng tận dụng được một số lợi ích của microservices, nhưng số mối phụ thuộc và phần phải phối hợp cũng tăng. Quá nhiều mảnh làm hệ thống khó hiểu theo một cách mới. Hãy chọn kích thước mà team hiểu được trách nhiệm và contract, rồi chỉ tách tiếp khi khả năng đổi, tải hoặc ownership riêng bù được chi phí kết nối mới. Khả năng vận hành của team và độ phức tạp thật của domain quan trọng hơn một mốc hai tuần hay số dòng code.

*Building Microservices* kể rằng ThoughtWorks từng tách SnapCI và Go-CD khá sớm; các use case khác nhau tinh tế hơn nhóm dự đoán nên thay đổi bắt đầu lan qua nhiều service. Họ ghép hệ thống lại để học domain, rồi khoảng một năm sau tách theo boundary ổn định hơn. Đây là kinh nghiệm của một nhóm, không phải quy tắc mọi hệ thống phải bắt đầu bằng monolith. Bài [mục tiêu và mức sẵn sàng khi migration](../migration-goals-and-readiness/) phân tích đầy đủ hơn vì sao chia sớm làm chậm việc học và khi nào nên xem lại quyết định.

## Dùng domain để chọn ranh giới; đừng bắt đầu bằng tổ chức database

Một luồng thay đổi business capability giúp ta nhìn nơi code nên ở cùng nhau. Để xác định từ vựng, quy tắc và ranh giới sâu hơn, Domain-Driven Design cung cấp một số khái niệm hữu ích:

- **Aggregate** là một đơn vị domain có vòng đời và các chuyển trạng thái; phần xử lý trạng thái cùng dữ liệu nên được giữ với nhau. Bên ngoài có thể yêu cầu đổi trạng thái, nhưng aggregate có thể từ chối nếu invariant không được giữ.
- **Bounded context** là phạm vi trách nhiệm trong đó mô hình và ngôn ngữ có nghĩa nhất quán. Nó có thể chứa một hay nhiều aggregate; một phần được công khai qua contract, phần khác vẫn nội bộ.
- Một context thường là điểm bắt đầu tốt để gom các aggregate vào module hoặc service. Khi có nhu cầu tách thực tế, có thể xem xét ranh giới giữa aggregate. Việc đổi cấu trúc trong boundary có thể được giấu sau contract hiện hữu.

Hình 1-17 minh họa một aggregate hóa đơn bằng hai cách phối hợp. Payment có thể gửi yêu cầu để Invoice chuyển sang `Paid`, hoặc phát sự kiện `Payment Received` để Invoice tự phản ứng. Dù dùng cách nào, aggregate Invoice vẫn là nơi bảo vệ vòng đời của hóa đơn và có thể từ chối một chuyển trạng thái không hợp lệ. Hình 1-18 đặt Customer và Order thành hai aggregate có liên hệ: một Customer có thể gắn với nhiều Order. Quan hệ ngoài đời không có nghĩa mọi đối tượng phải bị gom vào cùng một aggregate hay service.

Trước đó, các Hình 1-13–1-16 dùng đơn hàng để cho thấy domain coupling ở mức dữ liệu và giao tiếp. Payload ban đầu gửi sang Warehouse có cả customer ID, giá trị thanh toán, số thẻ và danh sách hàng; kho không cần biết dữ liệu thanh toán để đóng gói. `Pick Instruction` thu hẹp payload, trước hết còn customer ID và các mặt hàng cần lấy. Warehouse vẫn cần hỏi Customer để biết nơi giao, nên Hình 1-15 đưa địa chỉ và email vào instruction để tránh lời gọi đó. Mỗi field được chia sẻ nên phục vụ một việc cụ thể của consumer, thay vì sao chép cả object `Order`.

Instruction có thể đi qua API, khi đó Order Processing gọi Warehouse và phụ thuộc vào khả năng nhận lời gọi ấy. Hoặc Order Processing có thể phát event `Order Placed` để Warehouse tự nhận; khi đó Warehouse chủ động phản ứng với sự kiện thay vì được gọi trực tiếp. Event làm đổi chiều phụ thuộc giữa hai capability, nhưng không xóa việc chúng cần chia sẻ thông tin để hoàn tất nghiệp vụ. Cả hai cách đều có thể hợp lý; lựa chọn cần dựa vào quan hệ và thứ tự công việc giữa hai bên.

Newman giới thiệu **Event Storming** như một buổi khám phá domain mà người hiểu nghiệp vụ, kể cả đồng nghiệp không lập trình, có thể cùng xây mô hình. Cách làm này giúp đội làm rõ từ vựng và trách nhiệm trước khi biến một cụm thành ranh giới kỹ thuật. Nó là công cụ để đặt câu hỏi, không tự quyết định mỗi event hoặc aggregate phải thành một service.

Bounded context ở đây còn được mô tả như một ranh giới tổ chức có trách nhiệm cụ thể. Chẳng hạn Warehouse xử lý đóng gói và giao hàng, còn Finance quản lý lương hoặc chi phí vận chuyển; loại xe nâng trong kho là chi tiết nội bộ mà Finance không cần biết. Một context có thể chứa nhiều aggregate; một số aggregate được công khai, số khác vẫn nằm bên trong. Chỉ khi map các context thành service thì quan hệ giữa chúng mới trở thành phụ thuộc liên service.

Aggregate và bounded context đều có thể tạo thành đơn vị cohesion với interface rõ ra bên ngoài. Aggregate tập trung vào một khái niệm và vòng đời; bounded context gom nhiều aggregate cùng một mô hình. Vì vậy, sách gợi ý bắt đầu bằng ít service hơn, mỗi service bao phủ một bounded context, rồi tách theo aggregate khi đã hiểu domain và có lý do. Nếu tách phần bên trong sau này, contract rộng hơn ở bên ngoài vẫn có thể che thay đổi đó.

Đây là phần nhập môn để chọn boundary, không thay cho phân tích sâu về context, context map, invariant và model. Newman nói rõ DDD vượt ngoài phạm vi khảo sát đầy đủ của chương và gợi ý đọc *Domain-Driven Design: Tackling Complexity in the Heart of Software* của Eric Evans hoặc *Domain-Driven Design Distilled* của Vaughn Vernon nếu muốn học sâu hơn. Các khái niệm ấy cần được dùng theo ngôn ngữ của domain chứ không phải áp một mẫu có sẵn lên mọi ứng dụng.

## Patterns là cách so sánh lời giải kèm giới hạn

Một pattern hữu ích mô tả problem trong context cụ thể, các **forces** đang xung đột, kết quả gồm lợi ích, nhược điểm và vấn đề mới, cùng các pattern liên quan. Quan hệ predecessor/successor giúp hiểu vấn đề nào dẫn tới vấn đề nào; alternatives chỉ ra các cách giải cùng một vấn đề; generalization/specialization thể hiện quan hệ tổng quát và trường hợp cụ thể. Pattern là từ vựng và blueprint để trao đổi, không phải công thức đảm bảo thành công.

Ví dụ Strategy của sách bắt đầu từ bài toán cho phép tài khoản có nhiều chính sách thấu chi. Một interface `Overdraft` bao lấy thuật toán; các strategy cụ thể hiện thực từng chính sách; `Account` dùng strategy đã chọn. Pattern giúp thay thuật toán mà không nhét mọi biến thể vào cùng một nhánh điều kiện. Đây là ví dụ để thấy cách một pattern mô tả cấu trúc giải pháp; chỉ nên dùng khi các cách tính thật sự cần thay thế được.

Hình 1.9 nhấn mạnh thêm hai phần của một pattern. **Forces** liệt kê các yêu cầu có thể xung đột để người thiết kế biết phải ưu tiên gì trong context đang xét. **Resulting context** ghi rõ lợi ích đã đạt, nhược điểm còn lại và vấn đề mới do lựa chọn tạo ra. Quan hệ giữa patterns còn có thể được nhóm theo cùng problem area. Cách ghi cả mặt được và mất giúp ta tránh chỉ kể lý do ủng hộ một công nghệ.

Pattern language của *Microservices Patterns* trước tiên giúp cân nhắc monolith hay microservices. Nếu chọn microservices, Hình 1.10 sắp xếp các quyết định theo ba lớp: **application patterns** như decomposition, database architecture, querying, data consistency và testing; **application-infrastructure patterns** như cross-cutting concerns, security, messaging, communication, reliability và observability; cùng **infrastructure patterns** như deployment, discovery và external API. Hình 1.11 nêu hai cách phân rã thay thế: theo business capability hoặc theo subdomain trong domain-driven design. Chúng là cách nhìn để đặt câu hỏi về boundary, không phải hai bước phải áp dụng cùng lúc.

Trang 54 còn phân loại communication patterns thành năm nhóm: communication style, discovery, reliability, transactional messaging và external API. Đây là bản đồ để lần lượt xem hệ cần kiểu giao tiếp nào, tìm service ra sao, chịu lỗi thế nào, nối publication với transaction dữ liệu ra sao và phục vụ client bên ngoài thế nào. Các ví dụ như RPC/message, service registry, circuit breaker, transactional outbox hay API gateway được giải thích ở các bài riêng: [giao tiếp service và contract](/vi/notes/system-design/service-communication-and-contract-boundaries/), [service discovery và proxy](/vi/notes/system-design/service-discovery-proxies-and-sidecars/), [circuit breaker và bulkhead](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/), [outbox và ranh giới publication](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [triển khai và rollback](/vi/notes/system-design/deployment-rollouts-and-rollback-boundaries/), [test phân tán và contract](/vi/notes/system-design/distributed-testing-and-contract-confidence/). Ta không cần thiết kế hết những nhóm này khi đang có modular monolith; nhưng nếu tách service, đó là câu hỏi hệ thống phải trả lời, không phải chi tiết tự được giải quyết nhờ thêm process.

Hình 1.12 đi từ tên nhóm tới các ví dụ cụ thể. Bảng dưới là bản đồ đọc: nó giúp ta biết bài toán nào đang được giải quyết, còn cơ chế, bảo đảm và trade-off được phân tích sâu hơn trong các note chuyên đề.

| Bài toán | Các lựa chọn trong bản đồ của sách | Câu hỏi cần làm rõ |
| --- | --- | --- |
| Gọi service | Messaging, remote procedure invocation (RPC), hoặc giao thức chuyên biệt cho domain | Bên gọi có cần kết quả ngay không? Nếu gọi đồng bộ bị timeout, trạng thái nghiệp vụ được hiểu ra sao? |
| Tìm service | Client-side hoặc server-side discovery; service registry; service tự đăng ký hoặc bên thứ ba đăng ký | Ai cập nhật địa chỉ instance, và điều gì xảy ra khi registry hoặc instance lỗi thời? |
| Chịu lỗi | Circuit breaker | Có giới hạn thời gian chờ và xử lý trạng thái mở/đóng hay chỉ retry vô hạn? |
| Gắn ghi dữ liệu với gửi thông điệp | Transactional outbox, polling publisher, hoặc transaction-log tailing | Làm sao tránh ghi database thành công nhưng event bị mất, hoặc event bị phát trùng? |
| Phục vụ client bên ngoài | API Gateway hoặc Backend for Frontend (BFF) | Có thể gom giao diện client mà không biến gateway thành nơi chứa mọi business logic không? |

Các nhóm data consistency và query nằm cạnh bản đồ giao tiếp vì chúng giải quyết hệ quả của database riêng cho từng service. Sách lập luận rằng 2PC truyền thống không phải nền tảng phù hợp cho kiến trúc microservices mà chương đang xét; vì thế, một giao dịch nghiệp vụ xuyên service thường được chia thành các transaction cục bộ trong **Saga**, mỗi bước có thể có hành động bù khi bước sau thất bại. Hình 1.13 đặt Saga cạnh aggregate, domain event và event sourcing để chỉ ra các mối liên hệ. Đây không có nghĩa mọi Saga đều bắt buộc phải dùng event sourcing. Chi tiết về invariant và bù trừ nằm trong bài [Saga và các bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/).

Đọc dữ liệu kết hợp từ nhiều service có hai hướng tiêu biểu trong Hình 1.14. **API Composition** gọi các API cần thiết rồi ghép kết quả ở một nơi; cách này dễ hiểu nhưng có thể tăng số lời gọi, độ trễ và điểm lỗi. **CQRS** giữ một mô hình đọc được cập nhật từ các service sở hữu dữ liệu; truy vấn có thể gọn hơn nhưng bản sao có thể trễ và cần xử lý tính nhất quán. Đây là các lựa chọn có trade-off, không phải hai bước phải dùng cùng lúc. Xem [API composition và BFF](/vi/notes/system-design/api-gateway-bff-and-composition/) và [CQRS, projection và độ trễ nhất quán](/vi/notes/system-design/cqrs-projections-and-query-consistency/).

Hình 1.15 đối chiếu cách cũ là gói nhiều service theo định dạng gắn với ngôn ngữ như WAR với các cách cô lập stack của từng service: service trên máy ảo riêng, service trong container, nền tảng tự phục vụ để deploy/quản lý, hoặc serverless nơi nền tảng chạy code đã tải lên. Hình còn đặt “nhiều service trên một host” cạnh “một service mỗi host”. Đưa mỗi service thành một đơn vị có stack riêng giúp tránh buộc cả hệ phải dùng cùng runtime, nhưng lựa chọn VM, container hay nền tảng quản lý có mức cô lập và phần việc vận hành khác nhau. Sách cho rằng microservices cần hạ tầng deploy được tự động hóa cao; một định dạng package đơn thuần không đáp ứng tốt nhu cầu đó. Xem bài [triển khai, rollout và rollback](/vi/notes/system-design/deployment-rollouts-and-rollback-boundaries/).

Phần observability liệt kê các góc nhìn bổ sung cho nhau: health-check API báo service có đáp ứng được yêu cầu vận hành hay không; log aggregation gom bản ghi; distributed tracing nối các span của cùng request bằng trace ID; exception tracking nhóm lỗi để điều tra; metrics dùng counter và gauge theo dõi xu hướng; audit log ghi lại hành động cần truy nguyên. Không một tín hiệu nào tự giải thích toàn bộ sự cố. Bài [observability, SLO và điều tra sự cố](/vi/notes/system-design/observability-slos-and-incident-reasoning/) đi sâu vào cách phối hợp chúng.

Kiểm thử service có thể nhanh và cô lập hơn kiểm thử cả hệ thống, nhưng vẫn cần xác nhận những service thật sự phải phối hợp. Sách nêu consumer-driven contract test, consumer-side contract test và service component test; đồng thời cảnh báo bộ end-to-end lớn, chậm và dễ gãy làm vòng phản hồi kém tin cậy. Mục tiêu không phải bỏ hết kiểm thử đầu-cuối, mà đặt kiểm thử ở đúng ranh giới và giữ số kịch bản xuyên toàn hệ thống ở mức có chủ đích. Cấu hình ngoài ứng dụng giúp thay endpoint hoặc credential theo môi trường; microservice chassis gom một số hạ tầng dùng chung mà các service cần. Về bảo mật, ví dụ của sách xác thực ở API Gateway rồi chuyển access token như JWT để service xác minh và lấy thông tin quyền. Đó là một mẫu cần đánh giá theo threat model, không phải thiết kế bảo mật đầy đủ cho mọi hệ thống. Xem [test phân tán và contract](/vi/notes/system-design/distributed-testing-and-contract-confidence/) cùng [identity, quyền và secrets của service](/vi/notes/system-design/service-security-identity-and-secrets/).

## Chọn kiến trúc theo vấn đề cần giải và năng lực của đội

| Tình huống hiện tại | Lựa chọn đáng xem xét | Điều kiện cần xác nhận |
| --- | --- | --- |
| Sản phẩm còn đang tìm product-market fit; một nhóm có thể làm việc trên một deployable | Monolith có module theo capability | Có giữ được ownership và tránh data/code access tùy tiện khi lớn lên? |
| Nhiều nhóm sửa cùng vùng, feature thường chờ phối hợp, nhưng chưa cần release riêng | Modular monolith | Có thể enforce module API và quyền ghi dữ liệu trước khi thay đổi team structure? |
| Capability có tải, compliance, release cadence hoặc ownership riêng đủ khác biệt | Có thể tách một service | Team có automation, observability, failure handling và capacity để vận hành thêm distributed component không? |

Ba đường này không phải các bậc bắt buộc phải đi hết. Một modular monolith có thể tồn tại lâu dài; một service có thể vẫn không đáng tách thêm; đội có thể giữ một phần monolith trong khi chỉ tách capability đã có nhu cầu cụ thể. Đừng chọn microservices chỉ vì mong “scale” mà không nói rõ đang scale workload, tổ chức, hay tốc độ đổi phần nào.

## Ví dụ hoàn chỉnh: order, inventory và payment trong một process

Giả sử khách đặt hai sản phẩm SKU-7 với tổng tiền 500.000 đồng. Order là đầu mối của use case; Inventory sở hữu số lượng và reservation; Payments sở hữu authorization/capture. Cả ba module chạy trong một ứng dụng và database server có thể dùng chung, nhưng mỗi module chỉ sửa trạng thái của mình.

```mermaid
sequenceDiagram
    actor C as Customer
    participant O as Order module
    participant I as Inventory module
    participant P as Payment module
    C->>O: Create order (SKU-7 × 2)
    O->>O: Validate order rules
    O->>I: Reserve(order-42, SKU-7, 2)
    I-->>O: Reservation res-9 accepted
    O->>P: Authorize(order-42, 500000)
    P-->>O: Authorized payment-31
    O->>O: Mark order accepted
    O-->>C: order-42 accepted
```

**Trạng thái trước:** SKU-7 có 12 đơn vị sẵn có; chưa có order-42; chưa có payment authorization. **Input:** order-42 yêu cầu 2 đơn vị với tổng tiền 500.000 đồng. **Thứ tự:** Order kiểm tra rule, yêu cầu Inventory reserve, rồi yêu cầu Payments authorize. **Kết quả:** Inventory giữ 2 đơn vị, Payments lưu authorization, Order đổi sang accepted và trả mã đơn. Đây là luồng ví dụ của một process; chưa nói rằng mọi bước cùng một transaction database hay xác định đầy đủ quy tắc bù trừ khi payment bị từ chối.

Nếu điều kiện thay đổi và Payment từ chối, order không được đánh dấu accepted; Order yêu cầu Inventory giải phóng reservation. Nếu module đang thiết kế qua API mạng, timeout không tự chứng minh payment đã thất bại—kết quả có thể chưa rõ, nên cần request idempotent hoặc truy vấn trạng thái. Trong modular monolith, gọi hàm cục bộ tránh network timeout giữa hai module, nhưng rule sở hữu trạng thái và cách xử lý lỗi nghiệp vụ vẫn phải được định nghĩa.

Nếu mỗi module giữ repository và state riêng, một thay đổi như cách tính tồn kho có thể nằm trong Inventory. Nếu Order tự đọc bảng `inventory_stock` để tối ưu một query, module boundary đã bị phá; sự tiện lợi hôm nay biến thành dependency ngầm cho lần migration sau.

## Tự kiểm tra: ba folder có đủ tạo thành ba module không?

Chưa đủ. Giả sử code được chuyển vào `orders/`, `inventory/`, `payments/`, nhưng cả ba package đều sửa chung `models.Order`, import repository nội bộ của nhau và ghi trực tiếp cùng các bảng. Tên folder không ngăn thay đổi lan truyền; module vẫn phụ thuộc implementation, data owner không rõ và mỗi feature có thể chạm cả ba phần.

Để boundary có thật, hãy ghi rõ mỗi module công khai thao tác nào; ai sở hữu entity và invariant nào; consumer nào được đọc hoặc yêu cầu đổi dữ liệu; dependency nào bị cấm; build hoặc CI kiểm tra rule ra sao; và team nào nhận thay đổi cùng sự cố. Sau đó thử một feature cụ thể như thêm gift wrap: state và rule nào đổi, những module nào thực sự cần phối hợp, và lý do đó có đến từ nghiệp vụ hay từ cách code đang bị chia sai?

Nếu feature cần cả ba capability, sự phối hợp có thể là đúng với domain. Mục tiêu không phải ép mọi thay đổi chỉ đi qua một folder; mục tiêu là để dependency được nhìn thấy, giới hạn và giải thích được.

## Nguồn sách và phạm vi

Bài diễn giải các phần đã đọc trực tiếp:

- Chris Richardson, *Microservices Patterns: With Examples in Java*, lời tựa, PDF tr.19–21 và tr.24; Chương 1, tr.31–62: trải nghiệm monolith Cloud Foundry do tác giả kể, scale cube, pattern language, lợi ích/nhược điểm của microservices và khi nào monolith có thể phù hợp.
- Sam Newman, *Building Microservices*, Chapter 1, physical PDF pp.21–31: the approach’s historical roots; service size and autonomy; technology heterogeneity (Figure 1-1); resilience and failure boundaries; targeted scaling (Figure 1-2); deployment and team alignment; composability, replaceability, the source’s SOA comparison, shared libraries and in-process modules, and the “No Silver Bullet” limit. Gilt, OSGi, Erlang, and the named technology examples are retained as publication-era illustrations, not current recommendations.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 1, PDF pp.18–49: định nghĩa microservice và independent deployability, capability, ownership dữ liệu, monolith/modular monolith/distributed monolith, cohesion/coupling, information hiding và phần nhập môn DDD.
- Sam Newman, *Building Microservices*, Chapter 3, PDF pp.49–58: tiêu chí service tốt, cohesion/coupling, chi phí khi thay đổi phải đi qua boundary kỹ thuật, ví dụ SnapCI/Go-CD tách sớm rồi nhập lại, và phần tổng kết về chọn ranh giới. Bài này giữ hệ quả đối với modularity và chi phí thay đổi; bounded context và mô hình nghiệp vụ được giải thích sâu hơn ở bài [bounded context và quyền sở hữu domain](../bounded-contexts-and-domain-ownership/). Trải nghiệm SnapCI/Go-CD là một trường hợp trong sách, không phải lộ trình bắt buộc cho mọi hệ thống.
- Huseyin Babal, *gRPC Microservices in Go*, Chương 2, PDF pp.31–35: lợi ích và chi phí của monolith/microservices, các giới hạn về phát triển, triển khai, mở rộng và ba trục scale cube. Ví dụ chương minh họa trade-off, không chứng minh rằng sản phẩm nên tách service theo quy tắc cố định.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.64–74: kiến trúc phần mềm, microservice như một architectural style ở implementation view, khác biệt giữa một monolithic component và nhiều deployable service, cùng connector giữa chúng. Bài chỉ dùng đoạn định nghĩa để phân biệt cấu trúc nội bộ với đơn vị triển khai; API và distributed-system costs được giải thích ở các phần riêng.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, physical PDF pp.79–87: service operations and their pre/postconditions; the FTGO query and business-capability examples; the mapping from capabilities and subdomains to service candidates; and SRP/CCP as decomposition heuristics. The book’s proposed mapping is an initial design to test against collaboration and change costs, not a fixed service topology.

Ví dụ Order–Inventory–Payment là tình huống giảng dạy tổng hợp. Bài không tuyên bố modular monolith luôn là bước chuyển tiếp sang microservices, mỗi module bắt buộc có database vật lý riêng, hoặc ranh giới DDD tự động đồng nhất với deployable.
