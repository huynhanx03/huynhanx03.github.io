---
title: "Tách monolith từng bước: strangler, facade và anti-corruption layer"
category: "System Design"
tags: ["system-design", "microservices", "migration", "strangler", "anti-corruption-layer", "existing-system"]
description: "Tìm seam có thể tách, chuyển dần traffic, giữ hợp đồng cũ, xử lý dữ liệu và giao dịch, rồi kiểm chứng đường mới trước khi gỡ đường cũ."
updated: 2026-11-23
translationKey: "system-design/strangler-facades-and-anti-corruption-layers"
draft: false
---

Nhóm giao hàng của một hệ thống đặt món muốn thay thuật toán lập lịch giao hàng. Hiện thuật toán nằm lẫn trong monolith: nó đọc đơn hàng, trạng thái nhà hàng và kế hoạch của shipper; nhiều chức năng khác cũng cập nhật cùng các đối tượng đó. Viết một service mới nghe có vẻ gọn, nhưng nếu chuyển một lần rồi xóa code cũ, nhóm sẽ phải đổi nhiều thứ cùng lúc và khó biết lỗi đến từ đâu.

Bài này đi theo một lần tách có thể đảo từng bước. Ta tìm nơi có thể chặn lời gọi, giữ hợp đồng mà người dùng hiện tại đang phụ thuộc, dựng đường mới, chuyển một phần công việc, quan sát kết quả rồi mới bỏ đường cũ. Trong lúc đó, dữ liệu, giao dịch, quyền sở hữu và ngôn ngữ nghiệp vụ cũng phải được tách có chủ đích. Một proxy chỉ đổi URL không giải quyết được những phần ấy.

Nếu cần xem nền về giao tiếp giữa service và ranh giới dữ liệu, có thể đọc [giao tiếp và hợp đồng service](/vi/notes/system-design/service-communication-and-contract-boundaries/), [sở hữu dữ liệu giữa các service](/vi/notes/system-design/service-data-ownership-and-shared-databases/) và [ranh giới service, triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/). Bài [rollout và giới hạn rollback](/vi/notes/system-design/deployment-rollouts-and-rollback-boundaries/) đào sâu hơn vào cách kiểm soát phát hành.

## 1. Tách hệ thống để đổi một kết quả cụ thể

Số lượng service không phải lợi ích tự thân. Một nhóm thường cân nhắc tách khi monolith khiến một phần công việc giao quá chậm, phát hành dễ gây lỗi, khó mở rộng một tải riêng biệt, khó khoanh vùng sự cố hoặc buộc nhiều đội phối hợp cho những thay đổi vốn không cần đi cùng nhau.

Trong ví dụ MusicCorp, sách đưa ra bốn lý do cụ thể để tìm một lát cắt. **Nhịp thay đổi:** cách quản lý tồn kho sắp thay đổi nhiều, nên tách Warehouse có thể giúp phần đó đổi nhanh hơn. **Cấu trúc nhóm:** nhóm giao hàng làm việc ở London và Hawaii; đưa phần code mà nhóm Hawaii phụ trách nhiều nhất vào phạm vi họ sở hữu có thể giảm bàn giao. **Bảo mật:** sau một đợt audit, MusicCorp muốn dữ liệu nhạy cảm được giám sát riêng và bảo vệ khi truyền lẫn khi lưu; cô lập phần liên quan đến Finance có thể giúp áp dụng các kiểm soát đó. **Công nghệ:** nhóm Recommendation đang thử thư viện lập trình logic bằng Clojure; tách nó ra cho phép so sánh một implementation khác. Đây là những lợi ích cần xác nhận trong bối cảnh thật, không phải lý do tự động biến mỗi nhóm code thành một service.

Nhưng các triệu chứng đó cũng có thể đến từ quy trình kiểm thử thủ công, quyền triển khai bị tập trung, thiếu người trực vận hành hoặc ranh giới code chưa rõ. Tự động hóa kiểm thử hay chia monolith thành module có thể giải quyết phần lớn vấn đề mà chưa cần tạo process và database mới. Hãy coi “tách service” là giả thuyết về cách đạt mục tiêu, rồi so với giải pháp ít tốn kém hơn.

## 2. Quyết định có thể sửa monolith và nên mang code nào sang

Câu hỏi đầu tiên là đội có thể và có nên sửa monolith hiện tại không. Có thể không có mã nguồn, sản phẩm thuộc nhà cung cấp, hoặc không còn ai biết công nghệ cũ. Đây là ràng buộc cứng. Cũng có lý do mềm: codebase khó sửa đến mức chi phí không đáng, nhiều đội cùng thay đổi khiến mỗi lần can thiệp dễ cản trở công việc của họ, hoặc nhóm lo ngại phạm vi ảnh hưởng. Cần phân biệt điều đã kiểm chứng với nỗi sợ chưa được thử; các seam như Branch by Abstraction đôi khi giúp giảm va chạm.

Sách kể về một hệ thống tính toán nặng dùng thư viện C mà đội không sở hữu. Thư viện rò bộ nhớ và có API kém hiệu quả; nhóm nhiều lần xin source để sửa nhưng bị từ chối. Nhiều năm sau, sponsor mới thừa nhận source đã bị thất lạc và họ ngại nói ra. Bài học thực tế là xác minh quyền truy cập mã nguồn, người sở hữu và khả năng thay đổi trước khi đặt kế hoạch migration phụ thuộc vào chúng.

Nếu có thể sửa, hãy chọn cách mang hành vi sang service theo tình trạng code và quy mô bước. Chuyển code đã được tổ chức tốt có thể tiết kiệm thời gian. Copy code giúp hai implementation cùng tồn tại để so sánh hoặc rollback, nhưng nếu chỉ một bản nhận bug fix thì chúng sẽ lệch nhau. Nếu phải viết lại, hãy chia thành những lát nhỏ có thể đưa ra cho khách hàng thường xuyên. Một lát mất vài ngày hoặc vài tuần có thể hợp lý; nếu dự tính kéo dài nhiều tháng, hãy xem lại phạm vi hoặc cách làm trước khi migration biến thành một lần viết lại lớn. Giữ chức năng cũ cho đến khi chức năng mới được kiểm chứng; chỉ gỡ nó khi đã an tâm.

Không nhất thiết phải đích đến là microservices. Tách code theo business domain thành modular monolith có thể giúp đội sở hữu và phát triển module riêng mà vẫn giữ một đơn vị deploy. Với một số tổ chức, cách này giải quyết phần lớn vấn đề với chi phí vận hành thấp hơn một hệ thống phân tán.

## 3. Seam là chỗ có thể đổi hành vi mà không viết lại toàn hệ thống

Seam là ranh giới nơi ta có thể thay một phần hành vi mà không phải sửa tất cả phần gọi nó. Seam có thể là một endpoint HTTP, một interface trong code, một consumer của queue hoặc một API giữa hai module. Bounded context giúp nhận diện nơi một thuật ngữ và quy tắc nghiệp vụ có ý nghĩa thống nhất; seam kỹ thuật giúp ta thực sự thay thế hành vi. Hai khái niệm hỗ trợ nhau nhưng không đồng nghĩa.

Khái niệm này theo cách Michael Feathers mô tả seam: một điểm trong chương trình nơi ta có thể đổi hành vi mà không phải chỉnh sửa ngay tại điểm đó. Trong bài toán tách hệ thống, ta tận dụng điểm thay thế ấy để đưa implementation mới vào, rồi chuyển caller từng bước. Vì thế, một seam tốt vừa cho phép đổi code vừa giúp quan sát và kiểm soát đường chuyển; chỉ đặt tên package theo nghiệp vụ chưa tạo ra khả năng thay thế đó.

Trong ví dụ MusicCorp, gom code và repository theo Catalog, Finance, Warehouse và Recommendation làm lộ ra phần nào đang phụ thuộc lẫn nhau. Đồ thị package, mapping ORM, ràng buộc trong database và các luồng gọi đều là bằng chứng để tìm seam. Hãy mô hình hóa dependency thành đồ thị có hướng không chu trình để thấy vùng nào đang bị nhiều vùng khác dựa vào; một seam ít dependency thường là điểm khởi đầu an toàn hơn vì ít caller bị ảnh hưởng. Chỉ nhìn tên package chưa đủ: một khóa ngoại hoặc stored procedure vẫn có thể nối hai vùng tưởng như đã tách.

Hãy bắt đầu bằng package theo bounded context rồi chuyển code từng phần bằng refactoring của IDE, có kiểm thử để phát hiện hành vi bị đổi. Cách này đặc biệt hữu ích với ngôn ngữ động, nơi IDE có thể khó bảo đảm một lần rename hay move an toàn. Việc sắp xếp package có thể mất từ một buổi chiều đến vài tháng; không cần hoàn tất toàn bộ trước khi tách service đầu tiên. Phần code còn sót lại sau khi gom nhóm cũng là manh mối: có thể ta chưa nhận ra một context hoặc đang phân loại sai. Đồ thị phụ thuộc giúp nhìn ra một package dựa vào vùng khác không giống cách các nhóm ngoài đời phối hợp; hãy điều tra chỗ lệch đó thay vì ép kiến trúc theo sơ đồ code hiện tại.

## 4. Chọn lát cắt đủ giá trị mà vẫn làm được từng bước

Một lát cắt dọc đi xuyên qua request, logic nghiệp vụ, adapter dữ liệu và phần state cần thiết của một capability. Nếu Inventory Management tự chứa được như Figure 3-2, có thể chuyển cả luồng ra ngoài tương đối gọn; đổi lại, nhóm phải chuyển nhiều code và đụng tới dữ liệu. Lát cắt càng lớn có thể giảm số bước tích hợp, nhưng tăng khối lượng và rủi ro của mỗi bước.

Lát cắt nông như Payroll trong Figure 3-3 nhỏ hơn, nhưng vẫn cần User Notifications đang ở monolith. Khi đó phải để monolith công bố một API hoặc seam cho service mới. Figure 3-4 cho thấy giới hạn: nếu lời gọi cần chặn nằm sâu bên trong monolith—Inventory, Invoicing và Payroll đều gọi User Notifications—chỉ chuyển inbound traffic ở cổng ngoài không thể đổi các lời gọi nội bộ. Cần đặt seam trong code, chẳng hạn Branch by Abstraction, rồi chuyển từng consumer.

Chọn kích thước slice theo giá trị, dependency, ownership của dữ liệu và khả năng kiểm soát bước rollout. Một lát cắt “đẹp” trên sơ đồ vẫn có thể khó nếu dữ liệu hoặc lời gọi nội bộ đi qua nhiều vùng.

## 5. Strangler: hệ thống mới lớn dần quanh hệ thống cũ

Strangler application mượn hình ảnh dây leo mọc quanh cây: hệ thống mới dần bao lấy từng chức năng, còn monolith tiếp tục phục vụ phần chưa chuyển. Cây cũ tạm thời nâng đỡ hệ thống mới; cuối cùng phần cũ có thể nhỏ lại, nhưng không có nghĩa phải xóa sạch nếu phần còn lại không còn cản trở.

Figure 3-1 tóm tắt ba bước: (1) chọn capability cần chuyển, (2) đưa code hoặc implementation mới vào service, (3) redirect lời gọi để traffic đi tới nơi mới. Trước bước redirect, service mới có thể đã được deploy nhưng chưa được release cho người dùng. Khoảng thời gian này cho đội kiểm tra deploy và vận hành, rồi có thể chạy song song/so sánh khi phù hợp. Khi chức năng mới tương đương và đủ tin cậy, mới chuyển traffic; nếu có vấn đề, đường cũ là điểm rollback. Gỡ implementation trong monolith sau khi migration thành công là việc riêng, không cần làm cùng lúc. Vì mỗi lát được chuyển riêng, đội cũng có thể tạm dừng hoặc đổi hướng sau một bước mà vẫn giữ lại giá trị từ những phần đã chuyển thành công.

*Microservices Patterns* còn mô tả ba hướng thu nhỏ monolith: đưa tính năng mới vào service, tách tầng trình bày khỏi backend, hoặc trích dần business capability. Với hướng thứ hai, trình duyệt tiếp tục gọi ứng dụng trình bày; ứng dụng đó gọi API tương đối lớn do backend cung cấp. Hai phần có thể được phát triển và triển khai riêng, nên nhóm giao diện có thể thử nghiệm hoặc làm A/B test mà không phải phát hành lại backend. API này cũng có thể trở thành seam cho service được tách sau đó. Nhưng nếu backend vẫn chứa business logic và data access của monolith, ta mới có hai ứng dụng có thể deploy độc lập chứ chưa tách được các capability bên trong; đây là bước chuyển tiếp, không phải điểm kết thúc.

Một cuộc migration có thể kéo dài nhiều tháng hoặc nhiều năm. Hãy chọn capability đủ giá trị để tạo lợi ích sớm, cải thiện nhịp giao hàng và giữ đội business đồng hành. Nếu phần monolith còn lại không còn cản trở công việc quan trọng, có thể dừng ở đó; mục tiêu là bỏ trở ngại đã xác định, không phải làm monolith biến mất bằng mọi giá.

Giữ hạ tầng ban đầu vừa sức. Sách xem pipeline tự động kiểm thử là nền tảng cần có; khi mới có vài service, cấu hình service discovery tĩnh có thể đủ dùng. Đợi có kinh nghiệm triển khai và trực vận hành rồi hãy đầu tư vào nền tảng phức tạp hơn. Đây là điểm xuất phát, không phải giới hạn nếu yêu cầu về định tuyến, khả năng sẵn sàng hoặc quy mô đã đòi hỏi nhiều hơn.

Tính năng mới cũng không mặc định phải thành service. Nếu nó nhỏ hoặc gắn chặt với code hiện tại, tách ra có thể tạo nhiều lời gọi liên process, tăng độ trễ và làm consistency khó hơn. Có thể triển khai nó trong monolith trước, giữ ranh giới code rõ rồi tách cùng capability liên quan khi lợi ích đã rõ. Cách này ngăn monolith phình thêm nhưng không tự tách các tính năng cũ. Khi đã có service mới, API Gateway định tuyến request mới sang đó và giữ đường cũ ở monolith; integration glue là các adapter trong cả hai ứng dụng để service dùng dữ liệu hoặc hành vi monolith vẫn sở hữu. Ví dụ trong sách dùng REST để lấy dữ liệu hợp đồng khách hàng và Order domain event để nhận thay đổi bất đồng bộ. Gateway chọn đích của request; glue giúp hai bên cộng tác — hai vai trò liên quan nhưng không thay thế nhau.

Cách này hợp khi có thể chặn và chuyển inbound calls, khi nhiều đội vẫn đang sửa monolith, hoặc khi monolith là sản phẩm vendor/COTS/SaaS không thể chỉnh sâu. Protocol quan trọng: HTTP thường dễ được reverse proxy hiểu và redirect; một số RPC khó hơn vì proxy phải phân tích hoặc biến đổi lời gọi. Proxy càng phải hiểu sâu protocol thì lựa chọn càng kém hấp dẫn.

Không phải capability nào cũng có inbound seam rõ. Nếu chức năng được gọi từ bên trong monolith, hãy sửa lời gọi nội bộ hoặc dùng Branch by Abstraction. Nếu capability phụ thuộc state, phải lên kế hoạch chuyển dữ liệu và đường rollback riêng. Strangler là cách thường hữu ích vì ít chạm hệ thống cũ và hỗ trợ tiến từng bước, nhưng vẫn cần cân nhắc data ownership, call graph và chi phí tích hợp.


Sách cũng lưu ý strangler không chỉ phục vụ việc chuyển sang microservices. Có thể dùng nó để tái cấu trúc hoặc thay nền tảng của một hệ thống hiện có theo từng lát. Các ví dụ được tác giả kể lại gồm blotter giao dịch, đặt vé máy bay, bán vé tàu và cổng rao vặt; đó là những trường hợp sử dụng, không phải bằng chứng rằng pattern phù hợp với mọi hệ thống.

## 6. Tách triển khai khỏi việc người dùng bắt đầu sử dụng

Deploy nghĩa là phần mềm đã được đưa đến môi trường. Release nghĩa là traffic hoặc người dùng đã được đưa vào dùng chức năng đó. Hai thời điểm không bắt buộc trùng nhau. Ta có thể đưa service mới lên production, kiểm tra cấu hình, logging, quyền truy cập và khả năng vận hành, nhưng vẫn để mọi lời gọi chạy vào monolith.

Khoảng thời gian này giảm rủi ro vì nhóm được kiểm tra service trong môi trường thật trước khi giao trách nhiệm cho nó. Nó cũng tạo cơ hội thử cấu hình route và rollback trước khi cần dùng. Một service trả 501 Not Implemented chỉ phù hợp khi không có đường production nào gửi chức năng thật đến nó; đây không phải cách xử lý yêu cầu thật cho người dùng.

## 7. Chuyển một endpoint HTTP qua reverse proxy theo ba bước

Giả sử monolith đang nhận các yêu cầu Payroll qua HTTP. Trước tiên, đặt proxy trước monolith nhưng cho mọi request đi xuyên qua không đổi. Proxy thêm một network hop và một process vào đường xử lý của mọi lời gọi, nên hãy để nó chạy pass-through một thời gian, thiết lập monitoring, đo latency nền và xác nhận công cụ có thể cấu hình route như dự kiến. Tác giả ước lượng một proxy và network tốt có thể chỉ làm tăng độ trễ vài mili giây; đó là kỳ vọng để kiểm chứng, không phải cam kết. Nếu số đo cao hơn, hãy dừng lại tìm nguyên nhân trước khi chuyển tiếp. Nếu đã có proxy, hãy thử rule chuyển hướng từ sớm thay vì phát hiện giới hạn ngay trước lúc cutover.

Tiếp theo, dựng Payroll service và triển khai nó trong trạng thái chưa nhận traffic. Hoàn thiện hành vi, kiểm tra dữ liệu và vận hành. Khi nhóm có đủ bằng chứng, đổi proxy để route lời gọi Payroll sang service; những endpoint khác vẫn ở monolith. Nếu lỗi, rule proxy hoặc feature flag có thể đưa lời gọi về implementation cũ. Sau khi ổn định và xử lý dữ liệu liên quan, gỡ code đã thay khỏi monolith.


Figures 3-5–3-8 làm rõ thứ tự này. Ban đầu upstream gọi thẳng Payroll trong monolith (Figure 3-5); sau đó proxy được chèn vào nhưng chỉ chuyển tiếp request, chưa đổi hành vi (Figure 3-6). Bước kiểm tra này giúp đo network hop mới, dựng monitoring và thử cấu hình redirect trước khi migration trở nên gấp.

Figure 3-7 cho thấy service có thể được deploy lên production khi phần chức năng chưa sẵn sàng và trả `501 Not Implemented` cho request tương ứng. Đây là deploy chứ chưa phải release: proxy chưa gửi traffic thật sang service. Chuyển chức năng qua nhiều release; chỉ đổi route sau khi phần cần chuyển đã hoạt động và được kiểm chứng. Figure 3-8 giữ implementation Payroll cũ trong monolith làm đường quay lại. Proxy còn có thể điều khiển canary hoặc hỗ trợ parallel run, nhưng hai cách này không tự giải quyết data ownership hay side effect.

## 8. Route theo hợp đồng request và đừng biến proxy thành ứng dụng thứ ba

Route theo path như /invoices thường dễ xác định hơn route theo một tham số ẩn trong body POST. Nếu phải đọc và diễn giải payload phức tạp, proxy có thể trở nên khó hiểu, khó kiểm thử và ảnh hưởng đến độ trễ. Tác giả nghiêng về proxy chuyên dụng như NGINX, vốn đã có các cơ chế chuyển hướng được dùng rộng rãi. Ông kể rằng hai proxy tự viết trước đây bằng Java và Python hoạt động kém hiệu quả, gây độ trễ đáng kể; đây là kinh nghiệm cảnh báo về chi phí triển khai và vận hành, không phải kết luận rằng mọi proxy tự viết đều chậm. Nếu cần hành vi tùy biến, có thể thêm nó vào proxy chuyên dụng, chẳng hạn dùng Lua với NGINX, thay vì xây cả một proxy riêng.

Nếu chuyển SOAP sang gRPC, proxy có thể dịch protocol, nhưng một proxy dùng chung sẽ tích tụ logic riêng cho nhiều service và trở thành điểm phối hợp giữa các đội. Một lựa chọn khác là service mới tạm thời cung cấp cả endpoint cũ và mới, rồi dịch request vào bên trong. Service mesh đặt proxy cục bộ cạnh từng service và có control plane quản lý cấu hình, nhưng vẫn là hạ tầng cần vận hành; không nên thêm chỉ vì đang tách một service.


Figure 3-9 minh họa cách route theo resource: `/invoice/` tiếp tục đến monolith còn `/payroll/` được chuyển sang service. Cách đó thường dễ hơn việc phải đọc một tham số trong POST body mới biết chức năng đích; proxy càng phải hiểu payload thì rule càng khó kiểm tra.

Figures 3-10–3-11 nhấn mạnh rằng có thể chia migration thành những lát nhỏ hơn nếu chuyển cả Payroll vẫn quá lớn, rồi route từng phần tới đúng implementation. Các lát kiến trúc có thể đi cùng công việc tính năng bình thường; không cần dừng phát triển để làm một đợt re-platforming lớn. Hãy gộp thay đổi kiến trúc và tính năng vào cùng backlog để chúng được giao đều đặn. Đổi lại, nếu implementation mới và cũ vẫn cần cùng dữ liệu Payroll, cả hai có thể phải dùng chung database, giữ lại coupling và làm bài toán quyền sở hữu dữ liệu khó hơn. HTTP proxy đổi đường đi của request chứ không tự tách dữ liệu.

Figure 3-12 cho thấy proxy có thể đổi SOAP thành gRPC cho service mới trong khi giữ SOAP tới monolith; đây là lựa chọn có thật nhưng làm proxy nhận thêm trách nhiệm dịch protocol.

## 9. Strangler không chỉ dành cho HTTP

Với FTP, ví dụ Homegate phát hiện file mới từ log của FTP server rồi chuyển nội dung qua adapter gọi REST API mới. Khách hàng vẫn upload theo cách cũ trong giai đoạn chuyển đổi. Với queue, có thể đặt content-based router để phân loại message, nhưng thêm thành phần trên đường đi và thêm “độ thông minh” vào mạng.

Một cách khác là cho monolith và service cùng đọc queue nhưng chỉ xử lý loại message mình được chọn. Cách này đòi quy tắc lọc đơn giản và hai phía phải chuyển đổi đồng bộ; nếu selector chồng lấn, message có thể bị xử lý hai lần hoặc không ai nhận. Với request-response bất đồng bộ, phản hồi cũng phải quay về đúng client. Có thể dùng strangler cho batch file hay protocol khác, nhưng phải thiết kế cách bắt và phân luồng tương ứng thay vì giả định proxy HTTP luôn áp dụng được.


HTTP thường thuận lợi vì request có thể được chặn và redirect trong suốt ở proxy. Một số RPC khó hơn: nếu proxy không nhận diện được operation, nó phải hiểu hoặc biến đổi protocol trước khi định tuyến. Không nên xem các protocol có mức độ redirectability như nhau.


Service mesh đưa proxy đến cạnh service thay vì gom mọi route qua một proxy thông minh dùng chung. Mỗi service instance giao tiếp qua local proxy riêng; control plane cấu hình và quan sát các proxy đó. Square dùng mesh khi chuyển từ RPC tự xây sang gRPC để giảm thay đổi ở từng service. Vì kiến trúc riêng, họ phải tạo mesh phù hợp với mình và dùng Envoy làm proxy, thay vì chỉ lấy nguyên một giải pháp có sẵn. Cách này tránh một điểm proxy chung nhưng thêm hạ tầng phải triển khai và vận hành. Tại thời điểm viết sách, tác giả cho rằng công cụ mesh còn đang ổn định và khuyên nên chờ nếu có thể; đó là nhận định theo thời điểm xuất bản, không phải đánh giá hiện trạng sản phẩm ngày nay.

Ở ví dụ Homegate, khách hàng vẫn tải listing lên qua FTP trong khi monolith nhập file theo lô. Nhóm theo dõi log của FTP server để phát hiện file mới, chuyển file qua adapter thành request cho REST API của Listings service, rồi để đường FTP cũ tiếp tục phục vụ trong giai đoạn chuyển. Khách hàng không phải đổi thao tác upload; service mới có thể công bố dữ liệu nhanh hơn. Hai cơ chế upload cùng tồn tại một thời gian để nhóm xác nhận chúng hoạt động đúng, gần với cách dùng parallel run.

Với queue, **content-based router** có thể nhận tất cả message, phân loại rồi chuyển loại cần tách sang service. Cách này giúp ít sửa monolith, nhưng có thể thêm queue, độ trễ và thành phần phải vận hành; đồng thời đẩy hiểu biết nghiệp vụ vào “smart pipe”. Khi số loại consumer tăng, router có thể dễ quản lý hơn nhiều bộ selector riêng, nhưng vẫn phải cân bằng với độ phức tạp mới.

Một cách khác là để monolith và service cùng đọc queue, rồi dùng selector để mỗi bên xử lý đúng loại message. Cách này tránh router riêng nhưng cần broker hỗ trợ shared subscription. Cutover phải phối hợp hai thay đổi: dừng monolith đọc nhóm message cần chuyển, rồi để service mới nhận chúng; rollback cũng cần một cặp thay đổi tương ứng. Nếu selector chồng lấn, hai bên có thể xử lý trùng; nếu selector để hở, message có thể không ai nhận. Càng nhiều consumer và luật càng phức tạp thì càng khó phối hợp, nên sách nghiêng về cách này khi số consumer ít và điều kiện lọc đơn giản.

Nếu message tạo asynchronous request-response, việc lọc request chưa đủ: reply phải quay lại đúng client ban đầu. Với batch file, có thể chặn file, lấy các record cần tách ra, xóa chúng khỏi file rồi mới chuyển phần còn lại cho hệ thống cũ; cách này làm được nhưng phức tạp hơn redirect HTTP. Mỗi protocol cần cách interception, định tuyến và trả lời riêng.

## 10. Có thể ghép giao diện cũ và mới theo trang hoặc theo widget

UI composition dùng giao diện làm ranh giới rollout. **Page composition** chuyển cả trang hoặc kênh sang hệ thống mới; **widget composition** chỉ ghép một phần giao diện mới vào trang cũ. Cả hai cho phép chuyển dần trải nghiệm thay vì phải thay toàn bộ website cùng lúc, nhưng cần một cách ghép nội dung và một nhóm chịu trách nhiệm cho phần giao diện đó.

Trong ví dụ *The Guardian*, nhóm chuyển khỏi CMS cũ sang nền tảng Java tự xây và đồng thời phát hành giao diện mới. Họ rollout theo vertical: Travel được chuyển trước, rồi các phần khác; bên trong mỗi vertical tiếp tục chia migration thành các phần nhỏ. Người đọc có thể gặp giao diện cũ hoặc mới tùy trang họ mở, nên nhóm cũng chuyển hướng các link cũ khi URL thay đổi. Khi Guardian đổi công nghệ lần nữa, Fastly CDN được cấu hình để định tuyến, gần như một reverse proxy ở edge. Footnote 3 kể rằng nền tảng Java ban đầu tồn tại gần mười năm trước khi được thay hoàn toàn; một độc giả thường xuyên thậm chí không nhận ra các lần chuyển đổi. Đây là ví dụ về migration có thể ít gây xáo trộn từ góc nhìn người dùng, không phải lời hứa rằng mọi lần chuyển nền tảng đều vô hình hoặc kéo dài như vậy.

Page composition hợp với REA Group khi các đội Commercial và Residential sở hữu toàn bộ kênh listing tương ứng. Mỗi nhóm kiểm soát trải nghiệm đầu-cuối và có thể dùng branding khác nhau. Trong trường hợp đó, chuyển từng page/channel cũng trùng với ranh giới tổ chức thay vì cắt giao diện theo widget một cách tùy tiện.

Widget composition giảm kích thước bước hơn nữa. Guardian bắt đầu với một widget Travel có độ rủi ro thấp, hiển thị top 10 điểm đến từ hệ thống mới rồi chèn nó vào trang Travel cũ. Figure 3-19 dùng Edge-Side Includes (ESI): CMS cũ trả template có chỉ thị include, Apache lấy widget từ CMS mới rồi ghép thành trang hoàn chỉnh. Cách này giúp nhóm đưa một phần mới ra thật sớm mà lỗi không nhất thiết làm hỏng toàn bộ website.

ESI là cách ghép ở server; ngày nay trình duyệt có thể tải các widget độc lập bằng nhiều kỹ thuật khác nhau. Nếu một widget hoặc service phía sau lỗi, các phần còn lại vẫn có thể hiển thị, tạo partial degradation thay vì toàn trang cùng thất bại. Đổi lại, client phải xử lý nhiều request, trạng thái tải và cách các phần chia sẻ dữ liệu.

Orbiz cho thấy vì sao ownership quan trọng. Ban đầu, Search, Editorial, Booking và các UI module khác đều do một Content Orchestration service lớn phục vụ; các đội phải phối hợp sửa cùng hệ thống nên release bị chậm. Họ chuyển từng module sang service phía sau. Vì UI đã chia thành các module trực quan và mỗi phần có ranh giới sở hữu rõ, orchestrator có thể tiếp tục phục vụ phần chưa chuyển rồi ủy quyền phần đã chuyển sang service mới (Figures 3-20 và 3-21). Không phải giao diện nào cũng có ranh giới rõ như vậy.

Mobile có thêm ràng buộc phát hành. Android và iOS cho phép chia UI thành component, nhưng thay đổi native thường phải build, gửi qua app store và chờ người dùng cập nhật ứng dụng. Thay đổi được cấu hình hoặc dựng phía server—chẳng hạn dùng embedded web view hay mô hình UI khai báo—có thể đến thiết bị nhanh hơn. Sách mô tả Spotify như một ví dụ về UI component hóa và layout được cấu hình từ server; đây là ví dụ kiến trúc của sách, không phải khẳng định rằng mọi app có thể bỏ qua quy trình phát hành native.

Micro frontend là một hướng chia UI web thành phần có thể làm việc độc lập, nhưng ghép một SPA gồm nhiều framework như Vue và React vẫn phải giải quyết dependency, hợp đồng và chia sẻ dữ liệu. Web Components từng hướng tới một chuẩn component chung; tại thời điểm sách viết, mức độ hỗ trợ trình duyệt còn là trở ngại. UI composition hữu ích khi tái platform theo vertical và có thể chèn phần mới an toàn; website truyền thống thường dễ hơn SPA, nơi mô hình composition làm tăng độ phức tạp.

## 11. Hợp đồng cũ bao gồm cả hành vi và dữ liệu mà client đang dựa vào

Hợp đồng không chỉ là đường dẫn. Client có thể phụ thuộc vào status code, schema response, thứ tự xử lý, quy tắc tiền tệ, thời điểm phát sự kiện, quyền truy cập hay side effect như gửi email. Khi route sang bản mới, các thuộc tính quan sát được cần giữ tương đương nếu mục tiêu là thay implementation mà không đổi trải nghiệm.

Nếu vừa migration vừa sửa hành vi, rollback có thể đưa bug cũ trở lại hoặc khiến tính năng mới biến mất. Có thể trì hoãn thay đổi chức năng đến khi migration kết thúc, hoặc chuẩn bị thay đổi tương ứng ở cả hai đường và chấp nhận rollback phức tạp hơn. Kích thước bước càng nhỏ, nhóm càng ít bị cám dỗ nhét thêm feature trước khi chuyển đổi xong.


Rollback chỉ đơn giản nếu implementation cũ và mới còn tương đương về hành vi. Nếu service mới đã nhận bug fix mà monolith chưa có, chuyển route về có thể làm bug cũ xuất hiện lại; nếu service mới có feature chưa tồn tại ở monolith, rollback có thể làm feature biến mất. Vì vậy, đổi hành vi trong lúc chuyển capability làm điểm quay lui khó hơn.

Có thể trì hoãn feature mới và bug fix đến khi migration xong, hoặc cập nhật cả hai implementation rồi chấp nhận thêm việc kiểm thử và giữ chúng đồng bộ. Nhưng một đợt migration dài khiến “đóng băng feature” khó duy trì vì nhu cầu thay đổi không dừng lại. Chia migration thành các bước nhỏ giúp rút ngắn khoảng thời gian chịu rủi ro và giảm áp lực nhét thay đổi mới vào một bước chưa hoàn tất.

## 12. Branch by Abstraction khi không thể chặn lời gọi ở rìa hệ thống

Nếu Notifications được gọi từ nhiều module bên trong monolith, proxy ngoài không nhìn thấy từng lời gọi. Branch by Abstraction đặt một interface hoặc facade quanh hành vi cần thay. Các caller lần lượt chuyển sang abstraction nhưng ban đầu vẫn dùng implementation cũ, nên bước đầu không đổi hành vi.

Cách này giúp nhóm tích hợp trên mainline thay vì giữ một nhánh mã nguồn sống lâu rồi nhập một khối thay đổi lớn. Tác giả viện dẫn báo cáo State of DevOps 2017, trong đó trunk-based development và nhánh ngắn hạn được gắn với hiệu năng nhóm IT cao hơn; đây là luận cứ cho việc tích hợp thường xuyên, không phải bảo đảm rằng một kiểu nhánh tự nó tạo ra hiệu năng cao. Ba bước đầu là: (1) tạo abstraction—có thể dùng Extract Interface nếu cấu trúc code phù hợp, nếu không phải lần theo các call site; (2) chuyển caller từng bước sang abstraction mà chưa đổi behavior; (3) thêm implementation mới gọi service nhưng để inactive. Figure 3-22 minh họa abstraction; Figures 3-23–3-24 cho thấy caller chuyển sang abstraction và implementation gọi service được thêm vào nhưng chưa active. Vì implementation mới chưa được chọn, nhóm vẫn có thể deploy service còn dang dở lên production, kiểm tra tại chỗ mà chưa đưa traffic chức năng của người dùng qua nó. Đưa công việc lên mainline sớm cũng giúp nhóm phát hiện vấn đề khi phần thay đổi còn nhỏ. Sách nêu ví dụ GoCD chuyển lớp lưu trữ từ iBatis sang Hibernate trong nhiều tháng mà ứng dụng vẫn được phát hành hai lần mỗi tuần: migration kéo dài không buộc nhóm phải ngừng tích hợp và phát hành.

Khi implementation mới đã hoạt động đúng, chuyển abstraction sang dùng nó. Một công tắc cấu hình hoặc feature flag giúp bật lại implementation cũ nhanh nếu có vấn đề; Figures 3-25–3-26 minh họa việc đổi implementation mà không sửa code. Trong giai đoạn clean-up, bỏ implementation cũ khi không còn caller nào cần nó và xóa các feature flag đã hết tác dụng. Figure 3-28 cho thấy có thể bỏ luôn abstraction, nhưng đó là lựa chọn: nếu interface làm code dễ hiểu hơn và chi phí giữ lại thấp, ta có thể giữ nó. Phần này được trình bày trong bước clean-up và các hình đánh số bước 6–7 (Figures 3-27–3-28).

Branch by Abstraction phù hợp khi thay đổi code hiện tại cần thời gian và ta muốn tích hợp liên tục, ít làm gián đoạn đồng đội hơn một nhánh dài ngày. Tác giả xem đây là lựa chọn tốt hơn long-lived branches trong phần lớn tình huống. Khi chuyển sang microservices, ông thường ưu tiên strangler fig vì đơn giản hơn; nhưng nếu lời gọi cần đổi nằm sâu bên trong monolith—như Notifications—thì chặn ở rìa hệ thống không đủ. Pattern này đòi hỏi ta sửa được code cũ; nếu không, cần chọn cách khác.

## 13. Fallback tự động có thể che lỗi và làm dữ liệu lệch

Một biến thể gọi implementation mới trước rồi rơi về implementation cũ khi thất bại có vẻ tự phục hồi nhanh. Nhưng khi hai implementation có state, cả hai có thể đang hoạt động; request này có thể sang service mới, request sau quay về monolith sau một lỗi. Nếu một đường đã ghi dữ liệu, đường còn lại phải đọc được trạng thái tương ứng. Do đó cần giữ dữ liệu nhất quán giữa hai implementation và tính đến side effect có thể lặp. Figure 3-29 minh họa implementation mới là primary, còn implementation cũ chỉ được gọi khi bản chính thất bại.

Vì vậy fallback tự động không thay thế thiết kế ownership, idempotency và reconciliation. Một cờ route rõ ràng thường dễ suy luận hơn trong giai đoạn migration. Nếu bật fallback theo từng request, cần biết chính xác request nào đã commit, request nào chỉ timeout mà kết quả chưa rõ, và liệu thực hiện lại ở implementation kia có gây tác dụng phụ thứ hai không.

## 14. Parallel run gọi cả hai bản nhưng chỉ một bản được quyền quyết định

Parallel run gửi cùng input đến implementation cũ và mới để so sánh. Trong giai đoạn đầu, thường chỉ bản cũ là system of record; kết quả của bản mới được ghi nhận để kiểm tra chứ không tự cập nhật trạng thái nghiệp vụ. Vì hai bản cùng chạy, ngoài việc cùng cho kết quả đúng, ta cần kiểm tra latency, timeout và tỷ lệ lỗi. Ranh giới network còn có thể làm request chậm hoặc thất lạc khi timeout hay partition, nên phải xác nhận service mới hoàn tất trong thời gian chấp nhận được với tỷ lệ lỗi phù hợp. Về vận hành, cách này an toàn nhất với phép tính hoặc luồng có thể kiểm soát side effect; nếu cả hai implementation cùng gửi email, tạo đơn hay trừ tiền, phải ngăn hành động đó bị thực hiện hai lần.

Ví dụ định giá credit derivative cho thấy cách làm khi sai số có thể gây thiệt hại lớn. Ngân hàng gửi mỗi yêu cầu định giá tới cả hai hệ thống; hệ thống cũ vẫn giữ quyền quyết định, còn batch hằng ngày đối chiếu hai bộ kết quả ngoài đường xử lý request (Figure 3-30). Kết quả được trình bày trong bảng tính để chuyên gia xem từng sai khác. Một số sai khác đến từ bug của hệ thống cũ, nên nhóm phải chứng minh phép tính đúng từ các nguyên lý cơ bản thay vì mặc định bản cũ luôn chuẩn. Sau một tháng, nhóm chuyển system of record sang hệ thống mới; họ giữ hệ thống cũ thêm vài tháng để phục vụ việc kiểm toán các phép tính trước đó.

Homegate dùng cách này để chuyển dịch vụ nhập tin đăng. Một lần khách hàng tải tệp FTP sẽ kích hoạt cả importer mới lẫn monolith; nhóm so sánh danh sách mới nhập với kết quả cũ. Khi xác nhận hai bên hoạt động tương đương, họ tắt importer trong monolith. Đây là ví dụ hữu ích về việc giữ một bên làm chuẩn trong lúc so sánh, rồi gỡ đường cũ sau khi có bằng chứng.

## 15. Spy bảo vệ side effect; N-version programming giải quyết mục tiêu khác

Kiểm tra hai kết quả không có nghĩa là ta muốn thực hiện side effect hai lần. Nếu cả hai implementation đều gửi email, khách hàng có thể nhận hai thư. Trong ví dụ Notifications, đặt một Spy ở lớp thấp nhất thực sự gửi email: service mới vẫn được gọi qua network, nhưng Spy chỉ ghi lại rằng email nào đáng lẽ được gửi thay vì gửi thật (Figure 3-31). Nhóm có thể so sánh hành vi mà không lặp side effect.

Không nên thay bằng một Spy giả toàn bộ lời gọi tới service mới. Khi đó ta không còn kiểm tra latency, timeout hay lỗi của kết nối thật. Nếu Spy chạy ở process khác, việc xác minh ngay trong request có thể đòi thêm API và công sức; thường có thể ghi lại các tương tác rồi đối chiếu ngoài luồng, chẳng hạn bằng một batch hằng ngày. Càng thay nhiều functionality bằng Spy, phần thực tế được kiểm tra càng ít.

Sách giới thiệu Scientist như thư viện Ruby giúp chạy hai nhánh code và thu thập thông tin về implementation mới; tác giả nói ông chưa dùng thư viện này. Lúc sách được viết, ông cũng nhắc đến các bản chuyển cho Java, .NET, Python và Node.js. Đây là mô tả theo thời điểm xuất bản của sách, không phải khẳng định về trạng thái hiện tại của thư viện.

N-version programming dùng nhiều implementation cùng tồn tại để tăng khả năng chịu lỗi: cùng tín hiệu được gửi tới nhiều bản, rồi một quorum chọn kết quả. Các bản khác nhau tiếp tục tồn tại song song; mục tiêu là giảm ảnh hưởng từ lỗi của một implementation, không phải chuyển dần sang microservice rồi xóa monolith. Footnote 7 dẫn bài “N-Version Programming: A Fault-Tolerance Approach to Reliability of Software Operation” của Limin Chen và Algirdas Avizienis, trình bày tại hội nghị Fault-Tolerant Computing năm 1995.

## 16. Phân biệt parallel run, dark launch và canary

Ba kỹ thuật này đều giúp kiểm chứng thay đổi có kiểm soát, nhưng cách chúng đưa request tới hệ thống mới khác nhau. Parallel run gọi cả bản cũ và mới với cùng input rồi so kết quả. Canary chỉ chuyển một nhóm request hoặc người dùng thật sang bản mới; nếu có vấn đề thì phạm vi bị ảnh hưởng nhỏ hơn. Dark launch triển khai chức năng mới nhưng giữ nó vô hình với người dùng; parallel run có thể là một cách làm dark launch vì output mới chỉ để quan sát.

Chúng thuộc nhóm progressive delivery: điều chỉnh cách đưa thay đổi tới người dùng để vừa học từ môi trường thật vừa giới hạn ảnh hưởng khi có lỗi. Parallel run thường không đơn giản và tốn chi phí chạy/đối chiếu, nên nên dành cho thay đổi có rủi ro cao. Tác giả nói ông dùng cách này rất ít, nhưng trong những trường hợp đó nó hữu ích; đây là kinh nghiệm cá nhân, không phải yêu cầu áp dụng cho mọi migration.

## 17. Decorating collaborator thêm phản ứng sau lời gọi mà không sửa monolith

Nếu không thể sửa monolith nhưng muốn kích hoạt hành vi dựa trên kết quả của nó, proxy có thể để lời gọi cũ chạy như thường rồi gọi thêm service. MusicCorp dùng ví dụ này để cộng loyalty points sau khi đặt hàng thành công: proxy thấy response xác nhận order đã tạo, gọi Loyalty rồi chuyển tiếp phản hồi cho caller (Figure 3-32). Proxy lúc này biết một phần nghiệp vụ và trở nên “thông minh” hơn; nếu tiếp tục nhét logic vào đó, nó có thể thành một monolith kỹ thuật mới.

Cách này chỉ thuận tiện khi request/response đã mang đủ dữ liệu. Nếu điểm thưởng phụ thuộc tổng giá trị order nhưng hai message không có con số đó, Loyalty phải gọi ngược monolith để tra cứu (Figure 3-33). Lời gọi thêm tạo tải và dependency vòng. Nếu có thể, hãy sửa monolith để trả dữ liệu cần thiết khi order hoàn tất; nếu không, cân nhắc một kỹ thuật khác thay vì khiến proxy ngày càng phức tạp.

Khi giữ cách triển khai đơn giản, Decorating Collaborator có thể ít coupling hơn CDC vì nó dựa trên request/response vốn đã đi qua proxy. Càng phải suy luận thêm dữ liệu hoặc gọi thêm hệ thống, phần triển khai càng rối. Nếu request và response không chứa đủ thông tin, tác giả khuyên nên cân nhắc kỹ trước khi chọn pattern này.

## 18. CDC bắt thay đổi ở database khi không bắt được lời gọi nghiệp vụ

Change Data Capture phản ứng với thay đổi đã ghi vào datastore thay vì cố chặn lời gọi đi vào ứng dụng. Vì vậy cơ chế capture phải gắn với datastore của monolith—đây là coupling khó tránh của pattern. Nó có thể hữu ích khi ta không sửa được code hoặc cần phát hiện một thay đổi đã commit.

Ví dụ MusicCorp muốn in loyalty card sau khi khách đăng ký. Response của monolith chỉ xác nhận khách đã được đăng ký, chưa cung cấp đủ dữ liệu để in thẻ. CDC có thể nhận biết bản ghi LoyaltyAccount mới và yêu cầu service in thẻ; vì in thẻ phù hợp xử lý theo lô, các yêu cầu có thể được gom vào message broker (Figures 3-34–3-35).

Database trigger là một cách triển khai: trigger chạy khi có INSERT vào bảng LoyaltyAccount rồi gọi service in thẻ (Figure 3-36). Trigger nằm ngay trong database như stored procedure; một số hệ còn cho phép gọi web service hoặc Java. Đổi lại, logic bị giấu trong database và phải được cài đặt, quản lý thay đổi cùng database. Một hoặc hai trigger có thể chấp nhận được, nhưng cả hệ thống dựa vào nhiều trigger sẽ khó lần theo hành vi và dễ thành cấu trúc rối. Nếu dùng trigger, hãy dùng thật tiết chế.

Một lựa chọn khác là transaction-log poller. Database ghi các thay đổi vào transaction log; một tiến trình riêng đọc log thay vì truy vấn database chính. Chỉ transaction đã commit mới xuất hiện ở đây, nên poller không phát ra thay đổi từ transaction bị rollback. Công cụ cần hiểu định dạng log riêng của database, vì vậy khả năng sử dụng phụ thuộc loại database và tooling sẵn có. Một số công cụ hỗ trợ replication; công cụ khác chuyển thay đổi thành message trên broker, thuận tiện khi service mới xử lý bất đồng bộ. Chạy poller từ replica của transaction log có thể giảm contention và coupling với database chính (Figure 3-37).

Batch delta copier là cách đơn giản hơn: theo lịch, chẳng hạn bằng cron, quét database để tìm dữ liệu đổi rồi chép sang đích. Khó nhất là biết chính xác row nào đã đổi kể từ lần chạy trước. Metadata của database có thể chỉ cho biết một bảng thay đổi chứ không chỉ ra row nào; tự thêm timestamp ở mọi row cũng tốn công. CDC dựa trên transaction log thường xử lý việc nhận diện thay đổi gọn hơn, nhưng đòi hỏi tooling và hiểu biết database sâu hơn.

CDC là pattern tổng quát hữu ích khi cần replicate data. Trong migration, nó phù hợp khi ta phải phản ứng với thay đổi nhưng không thể chặn lời gọi ở perimeter bằng strangler/decorator và cũng không thể sửa code monolith. Dù vậy, tác giả khuyên hạn chế dùng: trigger dễ tăng thành mạng logic khó quản lý, còn bộ công cụ đọc transaction log có thể thêm đáng kể độ phức tạp. Chọn cách đơn giản nhất đáp ứng độ trễ, độ tin cậy và khả năng vận hành cần thiết.

## 19. Vẽ cả ràng buộc database, không chỉ package code

Hình 5-1 bắt đầu bằng cách đặt repository của Catalog, Warehouse, Finance và Recommendation vào package riêng, dù chúng vẫn cùng truy cập một database. Để mapping ORM nằm gần code của context giúp ta lần từ một hành vi đến những bảng mà nó dùng. Tuy nhiên, sơ đồ package không cho thấy mọi quan hệ trong database: khóa ngoại có thể nối các bảng thuộc hai package khác nhau. Hãy xem mapping ORM và sơ đồ schema; công cụ như SchemaSpy có thể giúp tìm các ràng buộc đó. Mục đích không phải chia mọi bảng ngay, mà biết điều gì sẽ đổi khi các vùng thành service riêng. Cùng kiểu coupling còn có thể tồn tại ở NoSQL: không có khóa ngoại không có nghĩa là hai vùng dữ liệu đã độc lập nếu code vẫn dựa vào cấu trúc, vòng đời hoặc cách cập nhật chung.

Một service mới có thể truy cập API của service sở hữu dữ liệu, giữ một bản sao phục vụ truy vấn, hoặc tạm chia sẻ database. Mỗi cách đổi độ trễ, khả năng hoạt động khi dependency lỗi, tính nhất quán và mức coupling. Chọn ranh giới dựa trên những trao đổi thật ấy, không dựa riêng vào hình vẽ deployment.

## 20. Bỏ khóa ngoại nghĩa là chuyển invariant sang nơi khác

Trong MusicCorp, Catalog giữ line item còn Finance giữ ledger. Ví dụ ở Hình 5-2, báo cáo Finance cần ghép dữ liệu ledger với tên và giá của mặt hàng, nhưng database còn có khóa ngoại nối hai bảng. Nếu Finance đọc bảng line item trực tiếp, hai context phụ thuộc vào schema của nhau. Bước đầu, package Catalog có thể cung cấp một API nội bộ để Finance gọi; khi chúng thành hai service, cùng ranh giới đó trở thành lời gọi qua mạng. Report lúc này có thể cần đọc ledger và gọi Catalog riêng, thay vì một join trong database như Hình 5-3.

Sau khi bỏ foreign key, database không còn tự ngăn một bản ghi tham chiếu SKU không tồn tại. Invariant ấy phải được chuyển sang quy tắc nghiệp vụ hoặc API của owner. Nhưng cần hỏi thêm một câu sản phẩm: nếu một mặt hàng bị xóa trong Catalog trong khi đơn cũ vẫn tham chiếu ID đó, hệ thống phải hiển thị gì và báo cáo lịch sử ra sao? Có thể giữ snapshot tên/giá lúc bán, cấm xóa vật lý, đánh dấu ngừng bán hoặc áp dụng chính sách khác; kỹ thuật không thể tự quyết định thay nghiệp vụ. Việc chuyển report từ join sang hai lần đọc cũng có thể tăng độ trễ, nên hãy đo tải và chốt yêu cầu trước khi chọn cách làm.

## 21. Dữ liệu tĩnh dùng chung không phải lúc nào cũng cần service

Country code thường ít thay đổi và nhiều context cần đọc. Ta có thể sao chép bảng nhỏ cho từng package; đổi lại, phải có cách cập nhật các bản sao cùng lúc. Nếu một bản được thêm quốc gia tưởng tượng Newmantopia nhưng bản khác chưa được cập nhật, hệ thống có thể cho ra các kết quả khác nhau. Một lựa chọn khác là đặt danh sách vào file cấu hình, property hoặc enum để thay đổi được phát hành cùng ứng dụng thay vì cần một database dùng chung; cách này vẫn cần quy trình cập nhật rõ ràng.

Một service riêng chỉ đáng cân nhắc trong trường hợp hiếm: dữ liệu có quy mô, độ phức tạp, quy tắc hoặc nhu cầu sở hữu đủ lớn để biện minh cho API và vận hành riêng. Với danh sách country code tĩnh nhỏ, cấu hình hoặc code thường đơn giản hơn. Không có một lựa chọn mặc định đúng cho mọi loại dữ liệu dùng chung; hãy chọn nơi lưu theo nhịp thay đổi và trách nhiệm thực tế.

## 22. Bảng Customer chung có thể đang che giấu một bounded context

Trong ví dụ của sách, Finance ghi nhận khoản thanh toán và hoàn tiền; Warehouse ghi nhận đơn đã được gửi hay đã được nhận; website lại muốn hiển thị tất cả trong trang tài khoản khách hàng. Để gom các thông tin đó, MusicCorp dùng một bảng Customer tổng quát. Việc cùng ghi vào một bảng chưa chứng minh Finance và Warehouse thật sự chia sẻ một khái niệm Customer duy nhất: bảng có thể đang gom các thuộc tính khác nhau chỉ vì code ban đầu ở cùng một chỗ. Hãy tách ý nghĩa và field mà mỗi context dùng, rồi xác định ai thực sự sở hữu khái niệm Customer.

Hình 5-5 vẽ Finance và Warehouse cùng đọc, ghi vào bảng Customer; Hình 5-6 đưa khái niệm bị ẩn này thành package Customer mà hai package khác gọi qua API. Đây có thể là bước trung gian trước khi Customer trở thành service riêng. Điều cần xác minh trước là Customer thật sự có quy tắc và owner riêng hay chỉ là nơi gom dữ liệu tiện cho trang web.

Một bảng Item có thể trộn tên và giá do Catalog sở hữu với mức tồn kho do Warehouse sở hữu. Hình 5-7 cho thấy hai context cùng truy cập bảng; Hình 5-8 tách nó thành CatalogEntry và StockList để mỗi phần dữ liệu có owner rõ hơn.

## 23. Có thể tách schema trước khi tách process

Hình 5-9 gợi ý ba bước: một schema chung; schema được tách nhưng code vẫn chạy trong monolith; rồi mới tách code thành service riêng. Làm bước giữa trước cho phép đội kiểm tra data access và điều chỉnh schema trong khi vẫn có thể đổi hoặc quay lại mà chưa làm các consumer của service khác bị ảnh hưởng.

Đưa bảng vào schema riêng làm lộ những query vượt ranh giới. Một thao tác từng là một SELECT hoặc transaction cục bộ có thể cần nhiều lần đọc rồi join trong bộ nhớ. Độ trễ có thể tăng và ranh giới transaction cũng đã thay đổi; đây là hai tác động cần đo và xử lý trước khi tách process.

Khi các phần code đã dùng schema riêng qua interface rõ, việc tách process ít bất ngờ hơn. Thứ tự thường hữu ích là tìm vùng code, nhìn cả schema, chia quyền truy cập dữ liệu, rồi mới chuyển process. Có trường hợp cần đổi thứ tự, nhưng nên biết đang chuyển rủi ro sang đâu.


Figure 3-11 là ví dụ chuyển tiếp: Payroll service và phần Payroll còn lại trong monolith đều cần cùng tập dữ liệu. Chia process trước có thể đòi hai bên tiếp tục nhìn thấy shared data, qua đó giữ coupling vào schema và cách ghi. Vì vậy cần tách rõ việc chuyển endpoint, chuyển quyền sở hữu dữ liệu và thay đổi transaction; hoàn tất một việc không có nghĩa hai việc còn lại đã xong.

## 24. Ranh giới service cũng là ranh giới transaction

Transaction gom các thay đổi thành một đơn vị: hoặc mọi thay đổi commit, hoặc không thay đổi nào được giữ lại. Trong ví dụ MusicCorp, tạo order và ghi lệnh picking cho Warehouse ban đầu nằm trong một transaction ở cùng database (Hình 5-10). Khi order và picking chuyển sang hai schema riêng, thao tác ấy đi qua hai local transaction (Hình 5-11); nếu insert order thành công mà insert picking thất bại, ta có order chưa được chuẩn bị để giao.

Transaction thường được nói đến cùng database, nhưng một số message broker cũng cho phép gửi và nhận message trong transaction. Dù vậy, khi thao tác cần thay đổi nhiều datastore, ranh giới cũ không tự mở rộng sang chúng. Tách service buộc ta mô tả invariant nghiệp vụ và chọn cơ chế giữ nó thay vì ngầm dựa vào một transaction chung.

## 25. Chấp nhận thử lại chỉ khi biết thao tác có thể lặp an toàn

Một lựa chọn là commit order, xếp thao tác ghi picking vào queue hoặc log, rồi thử lại sau. Khi hệ thống cuối cùng hội tụ, đó là eventual consistency: một khoảng thời gian dữ liệu chưa đồng nhất được chấp nhận để đổi lấy việc không giữ một transaction xuyên service. Cách này chỉ hợp nếu retry có thể làm thao tác hoàn tất và trạng thái đang chờ được theo dõi.

Thử lại không tự an toàn. Cần biết duplicate request có tạo hai picking record hay hai khoản trừ tiền không; idempotency và trạng thái tiến trình phải có ý nghĩa cụ thể. Nếu người dùng phải thấy operation là thành công hoàn toàn hoặc thất bại hoàn toàn, cần một chính sách khác.

## 26. Hủy toàn bộ nghiệp vụ bằng compensation khi một phần đã commit

Nếu order đã commit nhưng thao tác ghi picking không thể hoàn thành, hệ thống có thể từ chối toàn bộ yêu cầu bằng một compensation, chẳng hạn xóa hoặc hủy order, rồi báo thất bại cho giao diện. Hình thức cụ thể phụ thuộc vào nghiệp vụ. Compensation là transaction mới với logic riêng; nó không phải rollback vật lý transaction đã commit.

Compensation cũng có thể lỗi. Khi đó cần retry hoặc để một tác vụ tự động hay nhân viên vận hành tìm và sửa order không có picking record. Phải xác định service nào sở hữu trạng thái operation, người dùng nhìn thấy trạng thái nào và ai chịu trách nhiệm sửa dữ liệu dở dang. Khi một operation gồm nhiều bước, số tình huống compensation tăng nhanh; phải tính cả chúng vào thiết kế và quy trình vận hành.

## 27. Distributed transaction giữ atomicity bằng giao thức phối hợp, nhưng có giá

Two-phase commit (2PC) dùng coordinator để phối hợp nhiều participant. Ở pha prepare/voting, mỗi participant cho biết có thể commit local transaction hay không. Nếu tất cả trả lời yes, coordinator phát quyết định commit; chỉ một phiếu no cũng đủ để yêu cầu abort. Participant đã trả lời yes phải giữ trạng thái và tài nguyên cho đến khi nhận quyết định tiếp theo. Nếu coordinator lỗi hoặc một participant mất kết nối ở thời điểm không thuận lợi, giao dịch có thể bị block; các lock bị giữ và thời gian chờ làm giảm throughput. Protocol còn dựa trên giả định rằng participant đã bỏ phiếu yes cuối cùng sẽ commit được, nên nó không loại bỏ mọi failure.

2PC có thể phù hợp khi atomicity liên database là yêu cầu thật và nền tảng cung cấp implementation được hỗ trợ. Ví dụ sách nêu Java Transaction API để database và message queue cùng tham gia một transaction ở stack phù hợp; đó không phải bảo đảm tự động có ở mọi công nghệ. Nhưng 2PC không làm transaction phân tán rẻ, luôn sẵn sàng hay dễ scale; khi participant phải chờ, tài nguyên và lock cũng bị giữ. Tránh tự viết protocol này vì rất khó xử lý mọi thứ tự crash và phục hồi; nếu muốn dùng, hãy nghiên cứu kỹ và ưu tiên implementation đã có. Trước tiên hãy hỏi nghiệp vụ có thật sự cần một transaction xuyên ranh giới hay không. Nếu cần consistency mạnh, cố giữ dữ liệu liên quan trong cùng boundary. Nếu workflow vẫn phải đi qua nhiều boundary, hãy biến transaction nghiệp vụ thành một khái niệm rõ ràng—chẳng hạn InProcessOrder—để có chỗ theo dõi, xử lý ngoại lệ và chạy compensation, thay vì rải quyết định ở các caller. Các lựa chọn đều tăng độ phức tạp: eventual consistency có thể khó suy luận và cần quy trình sửa lỗi; hãy cân nhắc điều đó cùng khả năng xây dựng và mở rộng dễ hơn.

## 28. Reporting có thể dùng bản sao, API hoặc pipeline dữ liệu

Người dùng báo cáo cũng là người dùng của hệ thống. Khi kiến trúc đổi, đừng mặc định họ phải bỏ quy trình đang chạy; trước hết hãy tìm cách đáp ứng nhu cầu hiện tại rồi mới thay đổi theo từng bước. Chẳng hạn, Finance có thể cần ghép ledger với mô tả mặt hàng từ Catalog; nhóm phân tích có thể cần nối lịch sử mua hàng với hồ sơ khách hàng giá trị cao.

Khi dữ liệu vẫn nằm trong một relational database, SQL join giúp ghép các vùng dễ dàng. Hình 5-12 cho thấy ứng dụng đọc/ghi vào primary còn reporting system đọc từ read replica để giảm tải query lên database chính; hình ghi rõ dữ liệu được đồng bộ định kỳ, nên cần xác định độ trễ đó có phù hợp với báo cáo hay không. Đổi lại, replica vẫn có cùng schema: schema trở thành API chung giữa ứng dụng và báo cáo, nên thay đổi cần được phối hợp. Cấu trúc phù hợp cho transaction thường ngày có thể không hợp với query tổng hợp lớn. Một số database cho phép tối ưu riêng read replica—sách lấy MySQL engine không cần quản lý transaction làm ví dụ—nhưng ta vẫn khó đổi hẳn cấu trúc dữ liệu chỉ cho reporting nếu cách đổi đó ảnh hưởng hệ thống đang chạy. Kết quả có thể là schema tốt cho một bên, tệ cho bên kia, hoặc thỏa hiệp khiến cả hai cùng khó dùng.

Việc phải dùng một database cũng giới hạn lựa chọn công nghệ. Các ví dụ sách nêu gồm Neo4j cho dữ liệu graph, MongoDB cho document và Cassandra column-oriented cho reporting khối lượng lớn. Đây là các dạng workload để cân nhắc, không phải lệnh phải đổi database. Nếu nguồn dữ liệu đã ở nhiều nơi, không nhất thiết phải ép tất cả vào một schema quan hệ dùng chung. Hãy chọn theo cách báo cáo truy vấn, quy mô dữ liệu, độ mới cần thiết và công cụ người dùng báo cáo đang vận hành; phần service-call và pipeline có giải thích riêng ở các mục sau.

## 29. Data pump phải được version và vận hành cùng dữ liệu nó đọc

Một data pump đọc database của service rồi đẩy phần dữ liệu cần thiết sang reporting database theo lịch hoặc batch. Việc một chương trình khác đọc database thường tạo coupling, nên đây chỉ là ngoại lệ có kiểm soát cho nhu cầu báo cáo; không có nghĩa mọi consumer được truy cập schema nội bộ. Đội sở hữu service phải build và vận hành pump vì họ hiểu schema nguồn, đồng thời chịu trách nhiệm mapping sang schema báo cáo. Sách đề xuất version-control pump cùng service, tạo pump thành artifact trong lần build của service và deploy cả hai cùng nhau. Nhờ vậy, thay đổi source schema và chương trình đọc nó có thể được phối hợp, còn quyền truy cập schema vẫn nằm trong đội sở hữu service.

Trong ví dụ của sách, reporting database có schema riêng cho từng service rồi dùng materialized view để tạo một hình dạng tổng hợp cho công cụ báo cáo. Cách này có thể hiệu quả, nhưng chuyển thêm logic tích hợp vào database và phụ thuộc năng lực của engine; schema báo cáo vẫn phải được quản lý như hợp đồng. Một dự án khác đẩy JSON lên S3 rồi dự tính chuyển sang cube để dùng công cụ như Excel hoặc Tableau. Đích nên theo nhu cầu truy vấn, độ mới và công cụ tiêu thụ, không mặc định một relational reporting schema dùng chung luôn phù hợp.

## 30. Event pump đổi độ mới lấy yêu cầu về event và mapping

Nếu service đã phát state-change event phù hợp, subscriber có thể cập nhật reporting store theo delta. Nó tránh phụ thuộc trực tiếp vào bảng nội bộ và dữ liệu có thể đến sớm hơn batch. Subscriber còn có thể do một nhóm khác quản lý miễn là hợp đồng event không buộc service nguồn đổi mỗi khi schema báo cáo thay đổi.

Event pump chỉ dùng được nếu event mang đủ thông tin và volume phù hợp. Khi lưu checkpoint các event đã xử lý, consumer có thể nhận delta mới thay vì tải lại toàn bộ dữ liệu; đổi lại, phải phối hợp snapshot ban đầu với vị trí bắt đầu đọc event để không bỏ sót hoặc áp dụng trùng. Hướng này giảm coupling với schema nội bộ và có thể cập nhật nhanh hơn batch, nhưng thường kém phù hợp hơn data pump khi phải chuyển một lượng dữ liệu lớn. Dữ liệu lịch sử rất lớn có thể hợp với snapshot hoặc backup dump hơn là phát hàng tỷ event như thể mọi thay đổi vừa xảy ra.

## 31. Chọn thứ tự tách theo lợi ích, dependency và điểm đổi ý

Có thể dành vài tuần để phác một kiến trúc đích và danh sách service, nhưng coi đó là hướng đi có thể sửa sau khi nhóm học thêm từ các lần tách thật. Một cách khác là đóng băng phát triển monolith và chỉ trích service khi nhu cầu phát sinh; cách này ép việc migration tiến lên, nhưng ưu tiên ngắn hạn có thể khiến nhóm tốn công tách một vùng ổn định mà lợi ích lâu dài thấp.

Với cách có kế hoạch, xếp module theo lợi ích dự kiến. Một service đáng ưu tiên nếu nó tăng tốc phần roadmap sắp thay đổi nhiều, xử lý vấn đề hiệu năng/khả năng mở rộng/độ tin cậy có bằng chứng, hoặc mở đường để tách service khác. Đưa các việc refactor vào backlog theo thứ tự lợi ích, rồi trong mỗi sprint cân nhắc lại giữa giao tính năng và trích service. Cách này giúp quyết định theo nhu cầu kinh doanh và thông tin mới, thay vì coi sơ đồ kiến trúc ban đầu là bất biến.

Tách service cũng chia một ACID transaction thành nhiều local transaction. Sagas dùng chuỗi local transaction, compensation và countermeasure; monolith có thể cần trạng thái như APPROVAL_PENDING hoặc logic rollback. Nếu phải sửa hàng chục nhánh code hiện có để hỗ trợ saga, thứ tự tách có thể đổi: giữ transaction monolith làm pivot, chuyển phần có thể retry/compensate sang service mới, hoặc dời ranh giới.

## 32. API facade giữ caller khỏi biết service dùng IPC nào

Integration glue gồm code ở cả monolith và service: adapter inbound/outbound, REST client, controller, publisher hoặc subscriber. Domain logic nên gọi một API theo ngôn ngữ nghiệp vụ, chẳng hạn `CustomerContactInfoRepository` để đọc dữ liệu hoặc `DeliveryService.schedule` để yêu cầu hành động. Adapter mới quyết định lời gọi đi qua REST, gRPC hay message.

Ví dụ trong FTGO, `Delayed Delivery Service` chỉ cần biết cách lấy thông tin liên hệ của khách; repository của nó gọi REST API do monolith cung cấp. Với thao tác lên lịch, đổi lịch hoặc hủy giao hàng, một interface kiểu `DeliveryService` diễn đạt đúng hành động hơn một repository: đây là lệnh nghiệp vụ, không phải truy vấn dữ liệu. Nhờ vậy, domain logic không phải biết request được gửi đồng bộ bằng REST/gRPC hay được chuyển thành message.

Facade là giao diện đơn giản hóa giữa caller và nhóm hành vi; API gateway định tuyến request đến hệ thống phù hợp; proxy chuyển tiếp hoặc biến đổi traffic; ACL dịch semantics giữa hai domain. Chúng có thể cùng xuất hiện nhưng không thay thế nhau. Một endpoint đẹp vẫn chưa giải quyết ownership hoặc transaction nếu hai bên còn ghi cùng state.

Khi tách capability, một transaction ACID của monolith có thể thành nhiều local transaction. Service và monolith vẫn phải giữ consistency cho quy trình nghiệp vụ; đôi khi cần saga, và độ khó này có thể làm thay đổi thứ tự tách. Hai bên có thể phối hợp bằng REST, messaging hoặc nhiều IPC phù hợp từng luồng. Integration glue che giấu cách truyền tin khỏi domain logic, nhưng không tự bảo đảm consistency hay quyền sở hữu dữ liệu.

## 33. Chọn cách đọc và ghi theo khối lượng cùng nhu cầu consistency

Một query API đơn giản nhưng đồng bộ: caller phải chờ provider, số request tăng theo số record và availability phụ thuộc đường mạng. Với lượng nhỏ, ít truy vấn như contact info, gọi API thường hợp lý. Với toàn bộ Orders hoặc trạng thái shipper, lấy dữ liệu lặp đi lặp lại có thể quá tốn; replica riêng được cập nhật bằng event giúp query cục bộ nhưng thêm chi phí đồng bộ.

Hình 13.10 trong *Microservices Patterns* cho thấy một lựa chọn thứ hai: service giữ projection cục bộ và cập nhật nó khi nhận domain event từ monolith. `CustomerContactInfoRepository` đọc từ bản sao đó thay vì gọi API cho mỗi lần truy vấn. Cách này tránh nhiều lời gọi đồng bộ và cho phép thiết kế dữ liệu phục vụ query, nhưng team phải duy trì subscriber, mapping và replica; monolith cũng phải có cách công bố thay đổi. Replica là mô hình đọc, không chuyển quyền quyết định dữ liệu sang service mới.

Hãy phân biệt dashboard nhỏ với báo cáo lịch sử lớn. Một dashboard chỉ đếm đơn hàng trong 15 phút gần nhất có thể gọi API trực tiếp. Nhưng báo cáo hành vi khách hàng trong 24 tháng có thể phải lấy hàng loạt dữ liệu từ Customer và Finance; dữ liệu cũ vẫn có thể được sửa, nên giữ một bản sao không được đồng bộ sẽ làm báo cáo sai. Nếu service chỉ cho tra từng customer ID, vòng lặp một request cho mỗi người vừa chậm vừa tăng tải lên service. Cache cũng có thể ít giúp ích: báo cáo thường đụng tới “đuôi dài” dữ liệu ít ai truy cập, nên nhiều request trở thành cache miss. Công cụ báo cáo còn có thể cần giao diện SQL để tích hợp thuận tiện.

Có thể giảm số lần gọi bằng API nhận danh sách ID hoặc cho phân trang qua toàn bộ tập dữ liệu. Sách còn mô tả một cách xuất theo lô bất đồng bộ: caller gửi POST để tạo tài nguyên BatchCustomerExport; service trả 202 Accepted khi đã nhận yêu cầu, caller poll tài nguyên cho tới khi thấy 201 Created rồi lấy CSV từ vị trí dùng chung. Đây là ví dụ thiết kế trong sách, không phải hợp đồng HTTP bắt buộc. Tác giả cũng lưu ý rằng cách này có thể kém hấp dẫn cho reporting nếu một pipeline đơn giản và dễ scale hơn đáp ứng được nhu cầu.

Với update, transactional messaging giúp phối hợp việc commit dữ liệu của requestor và message phát ra trong các tình huống sách mô tả; workflow phức tạp có thể cần saga. Chọn cơ chế theo mức nhất quán cần giữ và lỗi có thể xuất hiện. Đừng nhân bản dữ liệu chỉ để né một API nhỏ, cũng đừng gọi API liên tục để giả như dữ liệu bản sao không có chi phí.

## 34. ACL dịch mô hình ở mọi hướng, kể cả message đi vào

Hệ thống hiện tại có thể gọi một khái niệm là Order trong khi service mới chỉ cần Delivery. ACL (anti-corruption layer) biến đổi tên field, enum, trạng thái, đơn vị và cách diễn giải giữa hai ubiquitous language. Nó ngăn service mới phải mang theo cách mô hình hóa cũ chỉ vì tích hợp.

ACL không nhất thiết là một framework lớn. Có thể là adapter và mapper ở ranh giới REST hoặc message, miễn logic dịch được nhìn thấy, kiểm tra được và nằm gần phía cần bảo vệ. Cả monolith gọi service lẫn event handler của service đều có thể cần ACL. Trong ví dụ FTGO, adapter ở `Delayed Delivery Service` biến response thông tin khách và event `Order` của monolith thành mô hình service hiểu được; ở chiều ngược lại, adapter trong monolith chuyển tham số của thao tác giao hàng thành lời gọi hoặc message mà service nhận. Việc dịch có thể bao gồm giá trị trạng thái, không chỉ tên lớp hay field. Chỉ đổi tên JSON field mà không xem các trạng thái có cùng ý nghĩa hay không mới là dịch cú pháp, chưa phải dịch domain.

## 35. Muốn monolith phát business event cần chọn nơi có đủ ngữ nghĩa

Chèn lời gọi publish tại mọi nơi cập nhật entity có thể phát event giàu ngữ nghĩa, nhưng khó tìm đủ code path; stored procedure có thể nằm ngoài luồng đó. Tailing transaction log hoặc polling database giảm thay đổi trong code, nhưng kết quả thường phản ánh row/table đã đổi chứ không nói rõ business event nào xảy ra. Ví dụ, một thay đổi ở bảng `Order` chưa chắc cho biết đơn đã được chấp nhận, bị hủy hay chỉ đổi một field phụ; consumer cần ngữ nghĩa nghiệp vụ để cập nhật đúng state của mình.

Nếu monolith không có client broker phù hợp, một helper process có thể đọc event rồi cập nhật database qua adapter; monolith cũng có thể đăng ký handler để nhận event từ service. Dù dùng cách nào, phải phối hợp event với commit của thay đổi nguồn, đồng thời xử lý duplicate, ordering/version và khởi tạo bản sao. Một consumer không nên giả định event được gửi đúng một lần hoặc mọi event đều đến theo thứ tự chỉ vì chúng xuất hiện trong ví dụ.

## 36. Cầu nối dữ liệu và saga có thể làm đổi thứ tự migration

Trong một Create Order saga của FTGO, trước khi tách Kitchen Service, monolith thực hiện việc tạo đơn trong một transaction ACID: kiểm tra thông tin, xác nhận consumer được đặt hàng, authorize thẻ rồi tạo Order. Sau khi quy trình đi qua nhiều owner, các bước thành những local transaction nối tiếp nhau:

1. Monolith tạo Order ở trạng thái `APPROVAL_PENDING` và xác nhận consumer được đặt hàng.
2. Kitchen Service xác thực thông tin, tạo Ticket ở trạng thái `CREATE_PENDING`.
3. Monolith authorize thẻ và chuyển Order sang `APPROVED`.
4. Kitchen Service chuyển Ticket sang `AWAITING_ACCEPTANCE`.

Nếu bước tạo Ticket lỗi sau khi Order đã được commit, bước đầu tiên cần một compensation để đưa Order về trạng thái nghiệp vụ chấp nhận được. `APPROVAL_PENDING` là semantic lock: nó cho biết quy trình vẫn đang xử lý để những đoạn code khác không coi Order như một đơn đã được duyệt. Thêm trạng thái này có thể buộc monolith sửa nhiều command và nhánh code đang đọc hoặc cập nhật Order, làm tăng chi phí và rủi ro kiểm thử.

Thứ tự tách có thể thay đổi saga. Nếu một transaction của monolith được đặt làm pivot — điểm quyết định sau đó quy trình phải đi tới hoàn tất — các bước sau có thể được thiết kế để retry đến khi xong; khi đó phần compensation phức tạp có thể nằm ở service mới thay vì buộc monolith hỗ trợ rollback cho mọi bước. Khi Consumer Service và Kitchen Service lần lượt được tách, chuỗi transaction lại đổi. Đây là quyết định phụ thuộc workflow: cần xác định bước nào có thể thất bại, bước nào có thể bù, và phần nào đủ tin cậy để làm pivot; không có một thứ tự extraction đúng cho mọi nghiệp vụ.

Trang 482–483 làm rõ điều đó bằng cách lần lượt tách Order Service, Consumer Service rồi Kitchen Service. Khi Order Service tạo Order ở trạng thái `APPROVAL_PENDING`, monolith có thể giữ việc kiểm tra consumer, validate order, tạo Ticket và authorize thẻ trong transaction làm pivot; Order Service sau đó đổi Order sang `APPROVED`. Tách Consumer Service chuyển bước kiểm tra quyền đặt hàng sang service này. Khi tách Kitchen Service, service này validate order và tạo Ticket ở trạng thái `PENDING`; monolith vẫn authorize thẻ làm pivot, còn Order Service và Kitchen Service đảm nhận các transaction có thể compensation. Thứ tự này tránh buộc monolith hỗ trợ compensation rộng, nhưng saga vẫn tồn tại: workflow vẫn đi qua nhiều local transaction và nhiều owner. Sách còn tiếp tục tách Accounting Service để authorize thẻ; lúc đó createOrder lần lượt tạo Order pending, kiểm tra consumer, tạo Ticket pending, authorize thẻ ở Accounting, duyệt Ticket ở Kitchen rồi duyệt Order. Mỗi lần tách lại chuyển trách nhiệm và transaction có thể compensation. Bài học là xếp seam theo workflow để giữ các thay đổi cần thiết trong monolith ở mức nhỏ, chứ không có một thứ tự tách cố định cho mọi hệ thống.

## 37. Identity cũ và token mới có thể cùng tồn tại trong giai đoạn chuyển

Monolith truyền identity bằng session trong process; service mới thường cần JWT trong header `Authorization`. Nếu đổi cả login và mọi consumer cùng lúc, thay đổi quá rộng. Trong Figure 13.13, FTGO giữ session cũ nhưng mở thêm một đường chuyển tiếp:

1. Trình duyệt gửi thông tin đăng nhập qua API Gateway tới monolith.
2. Login handler xác thực người dùng, giữ session cũ và trả hai cookie: `JSESSIONID` cho monolith và `USERINFO` chứa JWT với user ID cùng role.
3. Trình duyệt gửi lại hai cookie ở các request tiếp theo. Gateway vẫn route request cũ tới monolith; khi gọi service, gateway kiểm tra `USERINFO`, chuyển identity sang header `Authorization`, rồi gửi request.
4. Service kiểm tra token và đọc user ID/role cần cho thao tác.

Như vậy, thay đổi nhỏ ở login handler giúp service nhận identity mà chưa phải tách toàn bộ login/user management. Cookie `USERINFO` là cơ chế trong ví dụ chuyển tiếp, không phải thiết kế bảo mật hoàn chỉnh.

Đây là mẫu chuyển tiếp trong một kiến trúc cụ thể, không phải khuyến nghị bảo mật chung. Thực tế cần kiểm tra chữ ký, issuer, audience, expiry, quyền và cách bảo vệ cookie; không được tin dữ liệu client tự gửi. Đọc thêm [identity và bảo mật service](/vi/notes/system-design/service-security-identity-and-secrets/) để thiết kế policy đầy đủ.

## 38. Ví dụ: dựng Delayed Delivery Service cho chức năng mới

FTGO cần xử lý các đơn giao muộn hoặc không giao được. Lịch giao hiện tại dựa vào một thuật toán còn thô; thuật toán tốt hơn chưa sẵn sàng trong vài tháng. Trong lúc chờ, hệ thống có thể chủ động xin lỗi và đôi khi bồi thường trước khi khách phải phàn nàn. Chức năng mới cần làm bốn việc:

1. Báo khách khi đơn có nguy cơ không tới đúng giờ.
2. Báo khách khi nhà hàng sắp đóng cửa trước lúc courier có thể lấy đơn.
3. Báo customer support để họ chủ động xử lý, chẳng hạn bồi thường.
4. Ghi nhận thống kê về tình trạng giao hàng.

Nếu nhét code mới vào monolith, đội phải phát triển và kiểm thử trong cùng codebase đang chậm, đồng thời monolith tiếp tục lớn lên. Sách triển khai chức năng mới trong Delayed Order Service, tách khỏi codebase monolith để tăng tốc phát triển, kiểm thử và triển khai, đồng thời có thể chọn stack phù hợp. Cách này chặn monolith phình thêm, nhưng không tự làm các chức năng delivery cũ bên trong monolith dễ sửa hơn.

Gateway và integration glue làm hai việc khác nhau. Gateway định tuyến yêu cầu mới đến service và yêu cầu cũ về monolith. Integration glue giúp hai bên gọi hành vi hoặc đọc dữ liệu vẫn do bên kia quản lý; nó không nhất thiết là một service đứng giữa. Trong Figure 13.14, API Gateway route query `GetDelayedOrders()` đến Delayed Order Service; query trả các order đang giao trễ hoặc có nguy cơ không giao được. Integration glue nối service với dữ liệu vẫn do monolith sở hữu qua adapter ở hai phía, chứ không nhất thiết là một service trung gian. Giao tiếp có thể đồng bộ qua REST hoặc bất đồng bộ qua domain event; chọn theo việc caller cần câu trả lời ngay hay chỉ cần phản ứng với thay đổi sau đó.

Figure 13.15 cho thấy hai cách đọc khác nhau. Thông tin liên hệ khách hiếm khi cần, nên `CustomerContactInfoRepository` qua `CustomerContactInfoProxy` gọi REST endpoint `getCustomerContactInfo()` của monolith khi cần; lượng dữ liệu nhỏ và tần suất thấp khiến lời gọi này phù hợp. Ngược lại, service cần thường xuyên lọc mọi Order đang mở và giờ hoạt động của Restaurant, nên monolith phát Order/Restaurant events để subscriber cập nhật projection cục bộ. Projection chỉ giữ tập con field cần cho truy vấn; service không trở thành owner ghi của Order hay Restaurant.

Trong Figure 13.14, model của Delayed Order Service có `DelayedOrderNotification`, `Order`, `Restaurant` và `OpeningHours`. Timer gọi core `DelayedDeliveryService` để tìm order có thể giao trễ; service sở hữu bản ghi notification do chính nó gửi, còn Order và Restaurant là dữ liệu đọc được sao chép từ monolith. Khi phát hiện trễ, nó nhờ Notification Service gửi lời xin lỗi và tạo case trong CRM để nhân viên theo dõi.

Monolith có thể thêm lời gọi phát domain event ở các đường code cập nhật Order/Restaurant, hoặc dùng transaction-log tailing để đưa thay đổi sang database của service. Sách lưu ý cả hai cách đều phù hợp với ví dụ này vì mục tiêu là đồng bộ hai database; event mức domain hữu ích hơn khi consumer cần biết quyết định nghiệp vụ, còn log có thể chỉ thể hiện thay đổi ở hàng hoặc bảng. Event handler dịch dữ liệu sang bounded context của service rồi cập nhật replica. Bản sao giúp query cục bộ hiệu quả hơn và tránh truyền đi truyền lại nhiều dữ liệu, đổi lại cần sửa hoặc bổ sung đường phát thay đổi, nạp dữ liệu ban đầu, vận hành subscriber và theo dõi độ trễ.

Một chức năng quá nhỏ hoặc phụ thuộc chặt vào code cũ có thể gọi qua process boundary quá nhiều lần, làm giảm hiệu năng và khiến consistency khó giữ. Trong trường hợp đó, sách gợi ý triển khai chức năng trong monolith trước; khi có đủ capability liên quan để tạo một ranh giới có ý nghĩa, hãy trích chúng ra cùng nhau. Dùng service cho chức năng mới giúp monolith ngừng phình thêm, nhưng không thay thế việc tách các phần cũ nếu mục tiêu là giảm phụ thuộc vào monolith.

## 39. Ví dụ: xác định phần nào của Delivery management thực sự được chuyển

Trong FTGO, delivery management nằm bên trong `OrderService` và entity `Order`. Nó lập plan pickup/dropoff cho Courier khi nhà hàng nhận order, khách hủy order, hoặc courier đổi vị trí hay trạng thái sẵn sàng. Các query cũng đọc phần dữ liệu này: ứng dụng của courier lấy kế hoạch của họ, còn màn hình trạng thái và lịch sử order cần biết courier được gán và thời gian giao dự kiến. Không có class `Delivery` rõ ràng, nên nhóm phải lần theo command, query, field và caller thay vì chọn class theo tên.

Các đường gọi cho thấy phạm vi thật của capability. `acceptOrder()` lên lịch giao khi nhà hàng chấp nhận order; `cancelOrder()` hủy lịch nếu cần; `noteCourierLocationUpdated()` và `noteCourierAvailabilityChanged()` kích hoạt tính lại lịch. `getCourierPlan()` trả kế hoạch cho ứng dụng courier; `getOrderStatus()` và `getOrderHistory()` trả thông tin giao hàng cho người theo dõi order. Vì những lệnh và truy vấn này còn nằm trong API monolith, chuyển thuật toán chưa đồng nghĩa đã chuyển mọi caller hay hợp đồng bên ngoài.

Một lát cắt dọc mang theo đủ phần để capability hoạt động: inbound adapter công bố endpoint, domain logic xử lý luật nghiệp vụ, outbound adapter gọi database hoặc hệ thống khác, cùng schema dữ liệu tương ứng. Khi chuyển nó, API gateway route đúng request sang service; adapter ở hai phía giữ cho service và monolith còn cộng tác được. Đây là lý do extraction không chỉ là chuyển một class sang repository khác.

Lát đầu tiên có thể chỉ chuyển lõi thuật toán và plan; các command Courier và API công khai vẫn ở monolith để giảm lượng việc. Delivery Service có domain model và database riêng, nhưng chưa nhất thiết public API. Ba quyết định liên quan nhau: hành vi và dữ liệu nào đi theo service, API nào service đưa cho monolith, và API nào monolith vẫn phải đưa cho service. Mục tiêu là tạo boundary đủ dùng và có thể tiếp tục mở rộng, không phải chuyển mọi thứ cùng lúc.

Phần khó là tách domain model thật sự. `Order` ban đầu tham chiếu tới `Restaurant`, nhưng object reference không thể đi xuyên qua process boundary; service có thể giữ `restaurantId` thay cho object. Nếu một entity kiêm nhiều trách nhiệm, việc chuyển nguyên class không tạo được model riêng. Các reference, caller và bảng database liên quan đều có thể cần đổi, nên chọn capability có giá trị rõ ràng và chia thay đổi thành bước nhỏ.

Cuối §13.4, sách nối ví dụ chức năng mới với bài toán tách phần delivery đã tồn tại: service mới giúp dừng tăng trưởng monolith, nhưng nếu Order Service vẫn chứa thuật toán và luồng delivery cũ thì nhóm chưa giải quyết được điểm nghẽn đang làm chậm các thay đổi đó. Khi cần tăng tốc chính capability hiện hữu, phải tiếp tục tìm seam và chuyển dần delivery management sang service riêng; đó là bước tiếp theo, không phải hệ quả tự động của việc tạo Delayed Delivery Service.

## 40. Tách entity và chọn owner cho từng field

Service mới không thể giữ object reference đến entity sống trong process khác. `Order` tham chiếu `Restaurant` có thể đổi thành `restaurantId`. Nhưng class `Order` thường có nhiều trách nhiệm; nếu field giao hàng nằm xen kẽ với order lifecycle, cần bóc riêng `Delivery` thay vì chuyển cả entity nguyên khối.

Hãy liệt kê field nào thuật toán đọc/ghi và ai khác còn cần nó. Trong Figure 13.18, phần delivery đọc `Order.state`, `deliveryAddress`, `promisedDeliveryTime` và `preparedByTime`; nó cũng đọc vị trí, availability và plan hiện tại của Courier. `scheduledPickupTime` và `scheduledDeliveryTime` được service ghi, còn monolith vẫn đọc chúng. Vì vậy, sách đề xuất Delivery Service quản lý plan của courier và hai thời gian đã lên lịch, trong khi dữ liệu `Courier.location` và `Courier.availability` lúc đầu vẫn do monolith ghi và sở hữu.

Figure 13.19 biến ranh giới đó thành model riêng: service có entity `Delivery`, entity `Courier` và value object `Plan`. Nhóm có thể sao chép phần code cần thiết từ monolith rồi bỏ các field không phục vụ delivery; `Order` được tách thành phần giao hàng thay vì mang nguyên entity nhiều trách nhiệm sang. Trong Java, kiểu tĩnh giúp công cụ tìm dependency, nhưng không loại bỏ công việc lần theo caller, reference và bảng liên quan. Giữ lát cắt hẹp giảm số thay đổi ban đầu; đổi lại, service vẫn phải nhận các field Courier cần đọc qua một cơ chế tích hợp rõ ràng.

## 41. Chọn notification API để giữ service tập trung vào capability

Delivery Service cần lên lịch, sửa lịch và hủy lịch giao. Có hai cách tổ chức hợp đồng. Service có thể nghe các event của Order rồi tự quyết định thay đổi nào tạo, sửa hoặc hủy `Delivery`; cách này giúp monolith không phải gọi service trực tiếp, nhưng buộc Delivery Service biết event nào trong lifecycle của Order có ý nghĩa với nó. Hoặc monolith có thể gửi các notification `ScheduleDelivery`, `ReviseDelivery` và `CancelDelivery` qua một kênh message, kèm thời gian và địa điểm pickup/dropoff cần thiết. Cách notification làm rõ yêu cầu mà monolith muốn thực hiện và để service tập trung vào giao hàng, không phải toàn bộ lifecycle của Order.

Figure 13.20 đặt các API và event vào integration glue ở hai phía. Delivery Service còn công bố event về Delivery và Courier; monolith công bố Courier event. Vì thế, notification API và event subscription không loại trừ việc đồng bộ dữ liệu: API biểu đạt yêu cầu thực hiện hành động, còn event cho bên kia biết state đã đổi. Chọn cách nào dựa trên nơi có hiểu biết nghiệp vụ: nếu monolith biết lúc nào phải lên lịch giao, nó có thể gửi notification; nếu service cần phản ứng với một thay đổi domain mà nó phải theo dõi, event có thể phù hợp hơn. Tên message, payload và cách diễn giải là hợp đồng giữa hai bên triển khai độc lập.

## 42. Đồng bộ hai chiều để tương thích, rồi thu hẹp dần bản sao

Ranh giới field ở trên tạo ra hai hướng đồng bộ với mục đích khác nhau. Monolith vẫn là nơi ghi vị trí và availability của Courier, nên nó phát `CourierLocationUpdated` và `CourierAvailabilityUpdated`; Delivery Service nhận các event này để cập nhật bản đọc Courier cục bộ và có thể tính lại lịch. Ở chiều ngược lại, Delivery Service quản lý plan và lịch giao, nhưng các caller cũ của monolith vẫn đọc schema cũ. Service phát `CourierPlanUpdated` và `DeliveryScheduleUpdate` để monolith cập nhật bản sao phục vụ tương thích.

Đây là compatibility bridge, không phải hai bên cùng ghi một nguồn sự thật. Courier location/availability vẫn do monolith quyết định; plan và lịch giao do Delivery Service quyết định, còn các bản đọc ngược chỉ giữ caller cũ hoạt động. Theo dõi consumer nào còn dùng từng field; gỡ bản sao khi caller đã chuyển, không chỉ vì service mới đã được deploy.

Để bắt đầu đổi monolith, sách đề xuất gom các thao tác giao hàng sau một interface coarse-grained `DeliveryService` gồm schedule, reschedule và cancel. Sau đó nhóm tìm tất cả nơi đang gọi logic cũ và chuyển chúng sang interface đó. Đây là phần khó vì caller có thể nằm rải rác; kiểu tĩnh như Java giúp công cụ tìm dependency, còn automated tests có coverage phù hợp giúp bảo vệ những đường code sắp sửa. Interface tạo điểm nối để bước tích hợp kế tiếp có thể đổi cách thực thi mà không phải tìm lại từng caller.

Ở bước cuối, `DeliveryServiceImpl` cũ được thay bằng một proxy gửi notification message tới Delivery Service độc lập. Sách không xóa implementation cũ ngay: một wrapper như `FeatureToggleBasedDeliveryServiceImpl` giữ cả đường gọi local lẫn proxy, rồi chọn đường nào bằng feature flag. Nhóm có thể deploy service và code mới, kiểm tra service trước, sau đó bật cờ để chuyển lời gọi sang service. Nếu service chưa hoạt động như mong đợi, tắt cờ để trở lại implementation cũ. Feature toggle cho phép triển khai code mà chưa bật hành vi mới cho người dùng và đổi cách xử lý động.

Khi Delivery Service hoạt động đúng, nhóm có thể gỡ logic quản lý giao hàng cũ khỏi monolith. Đây là mốc dọn code, không tự động là mốc xóa các field đọc tương thích: nếu caller cũ còn đọc schema cũ, bản sao dữ liệu vẫn có thể cần tồn tại. Hai vòng đời này khác nhau; phần data migration giải thích ở W159 §§12–13.

## 43. Worked example: chuyển một đơn giao hàng và thử rollback

Giả định Order O-42 được nhà hàng chấp nhận, pickup dự kiến 17:50, giao trước 18:30. Monolith hiện gọi hàm lập lịch nội bộ và lưu thời gian trong Order. Nhóm tạo DeliveryService facade với schedule, revise, cancel; trước tiên facade vẫn gọi implementation cũ. Sau khi các caller dùng facade, nhóm thêm proxy gửi notification sang Delivery Service và một wrapper dùng feature flag để chọn giữa hai implementation.

Service mới giữ Delivery và Courier plan. Monolith tiếp tục sở hữu Order và Courier location/availability; event Courier cập nhật bản sao trong service. Khi service đổi giờ giao, nó phát DeliveryScheduleUpdate để monolith cập nhật các cột cũ mà màn hình đang đọc. Nhóm deploy và kiểm tra service trong khi flag vẫn chọn implementation cũ, rồi mới bật flag để chuyển traffic; nếu service chưa đúng, họ có thể chuyển route về đường cũ. Nhưng đổi route chỉ đổi nơi xử lý lời gọi, không đưa các lần ghi đã nhận ở service mới trở về trạng thái trước đó. Trước khi implementation cũ nhận lại lệnh ghi, cần xử lý trạng thái mới đã phát sinh; bản sao đọc tương thích cũng chỉ được gỡ sau khi caller cũ ngừng dùng nó. Các cohort, chỉ số theo dõi và giờ trong ví dụ là giả định giảng dạy, không phải cấu hình sách khuyến nghị.

## 44. Đổi điều kiện: event cập nhật chậm thì bật lại cờ chưa chắc rollback an toàn

Giả sử Delivery Service đã lưu plan mới nhưng event cập nhật ngược về monolith còn nằm trong queue. Người dùng đọc Order từ database cũ và thấy giờ giao trước đó. Nếu nhóm chỉ bật flag về implementation cũ, monolith lập một plan dựa trên Courier availability hoặc lịch Order đã stale; hai đường có thể ghi đè hoặc tạo lịch giao không nhất quán.

Khi đó, trước khi route lại cần biết event nào đã commit, consumer còn thiếu gì, request nào đang chạy và dữ liệu nào đang là nguồn chuẩn. Nhóm có thể dừng lệnh mới, chờ/đối soát sự kiện, xác nhận owner/version rồi mới bật đường cũ. Nếu không thể đưa state về một trạng thái mà implementation cũ hiểu đúng, hãy giữ service làm đường xử lý, sửa lỗi bằng forward fix và chưa xóa code cũ. Cờ đổi route nhanh; nó không đảo database hay tác dụng phụ đã xảy ra.

## 45. Câu hỏi vận dụng: hai đường cũ và mới phải giống nhau ở đâu?

Nếu endpoint cũ và mới cùng nhận CancelDelivery, hãy liệt kê điều client quan sát: status trả về, thời điểm lịch bị hủy, message phát ra, quyền truy cập, lỗi khi Courier đã bắt đầu giao và dữ liệu query sau đó. Sau đó hỏi phần nào là invariant nghiệp vụ, phần nào chỉ là chi tiết implementation.

Lời giải không phải “so sánh JSON là xong”. Cần cùng input, cùng điều kiện ban đầu và cùng quyết định nghiệp vụ; đồng thời kiểm tra lỗi/latency và side effect. Nếu một khác biệt là chủ ý, cập nhật hợp đồng và đánh giá rollback thay vì gọi nó là tương đương. Khi state có thể đã commit, xác định source of truth và quy trình reconciliation trước khi tự động chuyển sang implementation kia.

## 46. Ước lượng chi phí đổi ý trước khi chạm vào phần khó quay lại

Di chuyển code trong cùng codebase thường dễ sửa hơn chia database, đổi API có nhiều consumer hoặc gỡ một tích hợp giữa hai service. Một schema đã chuyển và dữ liệu đã ghi theo owner mới có thể khó đưa ngược hơn một route proxy. Sai sót vẫn có thể xảy ra; mục tiêu là thử ở nơi tác động thấp để phát hiện sớm và giảm chi phí sửa, chứ không đòi thiết kế hoàn hảo trước khi bắt đầu. Hãy vẽ các use case trên bảng, lần theo lời gọi và dữ liệu đọc/ghi, rồi xem hai boundary có gọi vòng hoặc chatty đến mức nên ở chung không.

CRC cards (class-responsibility-collaborator) có thể được dùng như một công cụ suy nghĩ cho service: ghi capability nó cung cấp và các collaborator cần để hoàn thành từng use case. Với MusicCorp, hãy lần riêng luồng tìm một album, đăng ký tài khoản và mua album; ghi service nào được gọi, dữ liệu nào phải đi qua boundary và collaborator nào cần tham gia. Nếu một luồng tạo tham chiếu vòng hoặc hai service nói chuyện quá nhiều, đó là tín hiệu cần xem lại boundary hoặc gộp chúng. Sơ đồ không chứng minh thiết kế đúng, nhưng làm lộ dependency và câu hỏi cần kiểm tra trước khi migration tốn kém.

## 47. Backup pump và reporting gần thời gian thực phục vụ nhu cầu khác nhau

Netflix tận dụng hệ thống backup Cassandra có sẵn để lưu SSTables lên S3 rồi dùng Hadoop jobs xử lý các bản sao; Aegisthus là dự án mở hóa một phần pipeline này. Backup pump hữu ích khi cần lịch sử hoặc khối lượng lớn mà event-by-event sẽ không phù hợp. Đổi lại, mapping vẫn phải chuyển dữ liệu sang reporting schema và thường phụ thuộc định dạng backup của nguồn.

Dashboard, cảnh báo, báo cáo tài chính và analytics người dùng không có cùng yêu cầu về freshness và accuracy. Một luồng event có thể cập nhật delta nhanh; batch pump phù hợp với snapshot lớn; một số workload cần kho hoặc hình dạng dữ liệu khác. Đừng ép mọi nhu cầu vào một reporting database chỉ vì muốn có một nơi duy nhất.

## 48. Giảm chi phí tạo service, nhưng không phủ nhận chi phí vận hành nó

Service lớn lên là điều có thể chấp nhận; kiến trúc nên đổi dần khi có nhu cầu. Vấn đề xảy ra khi nhóm biết cần tách nhưng việc tạo stack, cấp máy và dựng cấu hình quá đắt nên cứ trì hoãn đến khi ranh giới trở nên khó gỡ. Thư viện dùng chung có chọn lọc, lightweight service framework, self-service VM hoặc PaaS có thể hạ chi phí khởi đầu và giúp nhóm thử boundary sớm.

Những công cụ ấy không xóa network call, on-call, schema migration hay trách nhiệm dữ liệu mới. Chúng chỉ làm bước tạo service bớt khó. Mục tiêu là giảm ma sát vừa đủ để tiếp tục học bằng các bước nhỏ, không biến nền tảng dùng chung thành một monolith kỹ thuật mới.

## Tích hợp COTS/SaaS mà vẫn giữ quyền chủ động

Không phải phần mềm nào tổ chức dùng cũng nên tự viết. COTS là phần mềm thương mại đóng gói sẵn; SaaS là phần mềm được nhà cung cấp vận hành như một dịch vụ. Ngay cả công ty viết nhiều phần mềm vẫn dùng sản phẩm bên ngoài, cả thương mại lẫn mã nguồn mở, như hệ điều hành, công cụ văn phòng, email và các sản phẩm chuyên dụng. Nhu cầu thường lớn hơn năng lực tự xây, còn một hệ thống phổ thông có thể không tạo lợi thế đủ để biện minh cho chi phí tự làm.

Một nguyên tắc khởi đầu là **tự xây năng lực khác biệt và có tính chiến lược; mua công cụ mà cách tổ chức dùng nó không đặc biệt**. Bảng lương thường là năng lực phổ thông nên khó trở thành lợi thế cạnh tranh. CMS cũng thường được mua, nhưng điều đó không phải luật: với Guardian, quản lý nội dung và xuất bản trực tuyến nằm ngay trong hoạt động cốt lõi của một tờ báo, nên CMS riêng có thể là tài sản chiến lược. Hãy xét giá trị khác biệt, tổng chi phí sở hữu, nhân lực vận hành và mức độ cần kiểm soát; đừng chỉ so giá mua với giá viết phiên bản đầu tiên.

### Mua sản phẩm cũng là giao một phần quyền quyết định

Khi dùng sản phẩm của nhà cung cấp, họ thường quyết định ta tích hợp qua giao thức nào, được mở rộng bằng ngôn ngữ gì, cấu hình có lưu được trong version control không, và có thể dựng lại môi trường từ đầu để chạy CI hay không. Ta vẫn có thể chọn sản phẩm dựa trên những yếu tố phát triển và vận hành này, nhưng một phần quyền kiểm soát đã nằm ngoài tổ chức. Mục tiêu là đưa phần tích hợp và tùy biến cần thiết về stack mà đội mình kiểm soát.

Đừng xem khả năng “customize rất nhiều” là lợi ích miễn phí. Toolchain bị giới hạn có thể khiến việc tùy chỉnh tốn hơn xây một phần mềm riêng. Nếu tính năng của sản phẩm là phổ thông, đổi quy trình nội bộ đôi khi rẻ và an toàn hơn việc bẻ sản phẩm theo mọi ngoại lệ của tổ chức. Sách nêu các CMS có API yếu, khó đưa tùy chỉnh vào CI và có thể bị hỏng sau một bản nâng cấp nhỏ; đây là lý do phải kiểm tra cách phát triển trước khi mua, không phải khẳng định mọi CMS hiện nay đều như vậy. Sách cũng dùng Force.com và Apex làm ví dụ về rủi ro khi phần mở rộng bị gắn với hệ sinh thái của một nhà cung cấp.

Tích hợp riêng lẻ còn có thể thành “integration spaghetti”: một sản phẩm dùng giao thức nhị phân riêng, sản phẩm khác dùng một biến thể SOAP, sản phẩm khác dùng XML-RPC; có nơi còn cho ứng dụng đọc thẳng kho dữ liệu bên dưới. Cách cuối khiến consumer phụ thuộc schema và cách lưu nội bộ, nên nhà cung cấp khó thay đổi và tổ chức khó thay sản phẩm. Hãy hạn chế số consumer biết API của vendor, chuẩn hóa chúng qua một adapter hoặc facade do mình sở hữu, và tránh coi quyền đọc database là một hợp đồng ổn định.

### Để CMS làm CMS; giữ website và phần tích hợp trên stack của mình

CMS phù hợp nhất với việc biên tập, quản lý và cung cấp nội dung. Một website doanh nghiệp thường còn cần dữ liệu động từ các service khác, cách render riêng, khả năng scale riêng và tích hợp riêng. Công cụ kéo-thả dựng trang của CMS có thể không đủ linh hoạt; để chỉnh template, đội vẫn có thể cần người hiểu HTML/CSS. Nếu nhét code tùy chỉnh vào CMS, đội phải phát triển trong môi trường mà mình không kiểm soát hoàn toàn, có thể bị giới hạn bởi template, API, extension language hoặc cơ chế triển khai của sản phẩm.

Một cách tách trách nhiệm là để website của mình gọi CMS như một service: website giữ giao diện, template, logic trình bày và kết nối đến các service nội bộ; CMS giữ trách nhiệm tạo, quản lý và trả nội dung. Nếu API của vendor không hợp với mô hình nội bộ, facade của mình có thể đưa ra một hợp đồng ổn định hơn. Figure 4-11 minh họa website riêng đứng trước CMS.

Ví dụ trong sách cho thấy lợi ích ngay cả trước khi chọn được vendor. Đội muốn ra mắt website nhưng quyết định mua CMS còn đang chờ. Họ dựng website trước, dùng một web service trả nội dung tĩnh như một nguồn giả trong production, rồi phát hành site. Khi CMS được chọn, đội thay adapter phía sau facade; ứng dụng website không phải đổi. “Nội dung giả” ở đây là bước chuyển tiếp có chủ đích, không phải gợi ý phục vụ dữ liệu giả lâu dài. Hãy xác định ai được phép biên tập nội dung thật, cách đồng bộ và hành vi khi CMS không sẵn sàng.

### Dùng facade theo khái niệm nghiệp vụ để tháo dần CRM

CRM có thể bắt đầu như công cụ quản lý quan hệ khách hàng nhưng dần bị dùng cho nhiều quy trình. Khi nhiều hệ thống phụ thuộc vào API khó dùng của CRM, nó vừa có thể thành điểm lỗi tập trung vừa thành một dịch vụ “dính” quá nhiều trách nhiệm. Nếu chi phí nền tảng tăng mà tổ chức không nhận được giá trị tương xứng, việc mọi consumer gọi trực tiếp vendor càng khiến thay đổi sản phẩm, API hoặc nhà cung cấp trở thành thay đổi toàn tổ chức.

Trong ví dụ ở sách, đội tìm các khái niệm nghiệp vụ mà CRM đang giữ. `Project` là một khái niệm cần thiết cho nhiều hệ thống; thay vì để từng consumer gọi CRM, họ tạo Project service, công bố dự án dưới dạng REST resources và để service này facade API của CRM. Figure 4-12 minh họa cả Project và Employee facades: các hệ thống nội bộ dùng cách tích hợp chuẩn như HTTP/REST, còn facade che các giao thức vendor-specific như SOAP, binary riêng hay XML-RPC. Phần tường thuật mô tả Project service là bước đầu; các khái niệm khác có thể được đưa ra sau. Rồi đội đánh giá từng facade: giữ CRM làm nơi triển khai, thay bằng phần mềm nội bộ hay chọn một sản phẩm khác.

Facade không tự động biến vendor API thành API tốt. Service của mình phải thể hiện đúng khái niệm và quy tắc mà consumer cần, còn việc dịch schema, xác thực, lỗi và quyền sở hữu phải rõ. Khi nhiều khái niệm được bao quanh, tránh biến facade thành một CRM thứ hai khổng lồ; mục tiêu là tạo seams có thể thay thế độc lập. Đây là suy luận thiết kế từ ví dụ, không phải một cấu hình duy nhất mà sách yêu cầu.

Khi muốn bỏ sản phẩm cũ, có thể kết hợp với strangler ở mục 5: chặn lời gọi rồi định tuyến phần chưa thay sang CRM và phần đã thay sang implementation mới. Chuyển từng khái niệm giúp tránh big-bang rewrite. Nếu nhiều service cùng tham gia interception, đường route và proxy có thể phức tạp hơn; phải theo dõi consumer nào đã chuyển và giữ khả năng xử lý các lời gọi còn lại.

### Tự kiểm tra: API CRM khó dùng có đồng nghĩa phải viết lại CRM?

Không nhất thiết. Trước hết hỏi chức năng nào là năng lực khác biệt của tổ chức và chức năng nào là công cụ phổ thông. Với khái niệm có nhiều consumer hoặc cần kiểm soát API, tạo facade nghiệp vụ do mình sở hữu, chuyển từng consumer và đo chi phí vận hành. Chỉ thay hẳn một phần CRM khi đã hiểu dữ liệu, quy trình, tích hợp, lỗi và chi phí migration của phần đó. Giữ nguyên vendor ở những capability vẫn phù hợp cũng là một kết quả hợp lệ.

## 49. Đọc thêm và phạm vi nguồn

### R0091 — COTS/SaaS, facade CMS/CRM và strangler, PDF pp.91–98

Đối chiếu Chương 4: p91 tiếp tục giới hạn của UI fragments và mở đầu BFF; phần BFF cùng Figure 4-10 và cách tiếp cận lai thuộc W135. W158 nhận phần tích hợp với phần mềm ngoài quyền kiểm soát từ pp.93–98: lý do build/buy, mức kiểm soát vendor, chi phí customization và integration spaghetti, cách đặt website trước CMS (Figure 4-11, p96), Project và Employee facades trước CRM (Figure 4-12, p97), cùng thay thế dần bằng strangler. Locator 0239 ở p98 là tổng kết chương, được đối chiếu với W134. P99 mở Chương 5 và chỉ được xem để xác nhận ranh giới; nội dung của nó thuộc R0099.

### R0099 — seams, database dependencies và bước đầu tách MusicCorp, PDF pp.99–106

Đối chiếu Chương 5: p99 mở phần tìm seam để tách monolith; pp.100–102 dùng các bounded context Catalog, Finance, Warehouse và Recommendation để lần package, động cơ tách, đồ thị phụ thuộc và repository vẫn cùng dùng database (W158 §§1–3,19). Figure 5-1 ở p103 cho thấy cách nhóm repository theo context nhưng vẫn dùng chung database. Figures 5-2–5-3 ở pp.104–105 mô tả khóa ngoại giữa Ledger và Line Item, chuyển việc đọc dữ liệu qua API Catalog, chi phí hai lần đọc cho report và invariant phải chuyển sang quy tắc nghiệp vụ (W158 §20). Figure 5-4 ở p106 so sánh sao chép dữ liệu country code, cấu hình/code và service riêng (W158 §21). P106 bắt đầu ví dụ Customer dùng chung; phần tiếp theo và Figures 5-5–5-6 nằm ở p107, chỉ được xem làm ranh giới cho R0107, không tính vào phạm vi R0099. Không phát hiện locator body-only trong pp.99–106.

### R0107 — bảng dùng chung, tách schema theo giai đoạn, transaction và reporting, PDF pp.107–114

Tiếp Chương 5: Figures 5-5–5-6 ở p107 làm khái niệm Customer bị ẩn trở nên rõ ràng qua package/API, trước khả năng tách thành service; Figures 5-7–5-8 ở p108 tách dữ liệu mặt hàng của Catalog khỏi tồn kho của Warehouse. Phần Refactoring Databases gợi ý sách *Refactoring Databases* của Scott J. Ambler và Pramod J. Sadalage để đọc sâu hơn về chủ đề. Figure 5-9 ở p109 chia migration thành schema chung, schema riêng nhưng code còn trong monolith, rồi mới tách service. Figures 5-10–5-11 ở pp.110–111 lần theo transaction tạo order/lệnh picking và lỗi xảy ra sau khi một local transaction đã commit; pp.111–113 so sánh retry/eventual consistency, compensation và sửa lỗi, 2PC cùng chi phí block/lock, và ví dụ Java Transaction API (W158 §§22–27). Figure 5-12 ở p114 minh họa báo cáo đọc từ read replica được đồng bộ định kỳ; văn bản giải thích nhu cầu của người dùng report, schema chung như API cần phối hợp, giới hạn tối ưu workload và ví dụ database graph/document/column-oriented (W158 §28). Phần đầu p115 tiếp tục §28 với ví dụ các dạng database này; locator 0262 vẫn thuộc R0107, còn phần nối trang được ghi nhận trong lần đọc block R0115. Sau đó p115 mới mở Data Retrieval via Service Calls. Vì vậy p115 thuộc block trang của R0115 nhưng không phải toàn trang chỉ là ranh giới. Không phát hiện locator body-only trong pp.107–114.

### R0115 — service calls và các pipeline reporting, PDF pp.115–122

Đối chiếu phần còn lại của Chương 5: phần đầu p115 khép §28 bằng ví dụ các database graph/document/column-oriented; locator 0262 vẫn thuộc R0107, còn phần nối vật lý được ghi nhận trong block R0115. Sau đó p115–116 giải thích vì sao gọi API phù hợp với dashboard nhỏ nhưng kém hiệu quả khi ghép dữ liệu lịch sử lớn; các API tra cứu từng ID tạo nhiều request, cache dễ miss ở “đuôi dài”, còn batch, pagination hoặc tài nguyên `BatchCustomerExport` có thể gom việc xuất dữ liệu (W158 §33). Figures 5-13–5-14 (pp.117–118) lần lượt mô tả data pump theo lịch và các schema riêng kết hợp materialized view. Cần giữ ngoại lệ đọc database ở phạm vi pump do chính đội service sở hữu, build và deploy cùng service; schema báo cáo vẫn là hợp đồng khó đổi (W158 §29). Figure 5-15 (p119) mô tả event pump: dùng event state-change để giảm phụ thuộc bảng nội bộ và đưa delta đến sớm hơn, với điều kiện event đủ dữ liệu; khối lượng lịch sử lớn có thể hợp hơn với pump hoặc backup (W158 §30). P118 cũng nêu JSON trên S3 và hướng chuyển sang cube; pp.119–120 kể cách Netflix chạy Hadoop jobs trên bản backup Cassandra SSTables trong S3 qua Aegisthus (W158 §§29,47). Các mục Toward Real Time, Cost of Change và Understanding Root Causes lần lượt nhắc rằng dashboard, alert, báo cáo tài chính và analytics có ngưỡng freshness/accuracy khác nhau; chia database, API hoặc tích hợp thường khó đảo hơn đổi code; CRC cards có thể giúp kiểm tra trách nhiệm và collaborator qua các use case (W158 §§46–48). Trang 122 tóm tắt cách tìm seam và tách incremental. P123 mở Chương 6 về Deployment, chỉ được xem để xác nhận ranh giới; không thuộc R0115. Không phát hiện locator body-only trong pp.115–122.

### R0092 — đối chiếu Chương 3, PDF pp.92–99

Phần mở đầu của Chương 3 nhắc rằng mục tiêu không phải big-bang rewrite: cần tiếp tục phát triển, vận hành và phục vụ khách hàng trong khi thay đổi. Các trang 93–95 bổ sung điều kiện có/không thể sửa monolith, ví dụ thư viện C bị mất source, các lựa chọn cut/copy/reimplement, refactor quanh domain, seams, modular monolith và ranh giới thời gian cho rewrite nhỏ. Figures 3-1–3-4 lần lượt giải thích ba bước strangler, lát cắt Inventory đầu-cuối, Payroll nông vẫn gọi User Notifications và giới hạn khi lời gọi cần đổi nằm sâu trong monolith. P100 bắt đầu ví dụ HTTP reverse proxy thuộc R0100; trang đó chỉ được xem làm boundary.

### R0100 — đối chiếu reverse proxy, PDF pp.100–107

Figures 3-5–3-12 minh họa từ monolith HTTP ban đầu, proxy pass-through, chuyển từng phần Payroll, đổi route, route theo resource, đến shared payroll data và proxy đổi SOAP sang gRPC. Bổ sung điều kiện đo latency/monitoring, deploy service trước khi release, giữ code cũ làm đường lui, phân biệt route theo URI với đọc POST body, và chi phí khi proxy chung tích tụ logic. Figure 3-11 cho thấy tách process không tự giải quyết quyền sở hữu dữ liệu. P108 chỉ được xem Figure 3-13 vì p107 dẫn tới hình này; không đọc hay tính phần văn xuôi p108.

### R0108 — đối chiếu queue, rollback và UI composition, PDF pp.108–115

Figures 3-13–3-18 bổ sung service mesh với local proxy/control plane, chuyển upload FTP của Homegate qua adapter REST, content-based routing và selective consumption trên queue. Các trang 114–115 mở rộng strangler sang batch file và hệ thống ngoài microservices, rồi giải thích vì sao thay đổi behavior trong lúc migration làm rollback khó hơn. Phần UI composition bắt đầu bằng ví dụ Guardian chuyển nền tảng và giao diện theo vertical, chia nhỏ từng bước. P116 bắt đầu phần ví dụ cụ thể tiếp theo và chỉ được xem làm boundary.

### R0116 — đối chiếu page/widget composition và Branch by Abstraction, PDF pp.116–123

Figures 3-19–3-21 đối chiếu page-based rollout của Guardian, widget ESI và quá trình Orbiz tách module khỏi Content Orchestration service. Bổ sung trade-off ownership, URL routing, partial degradation, native mobile release, server-defined UI và giới hạn khi ghép nhiều SPA framework. Figure 3-22 mở đầu Branch by Abstraction: tránh long-lived branch bằng cách tạo abstraction, rồi chuyển caller từng bước và bắt đầu implementation service ở trạng thái inactive. Footnote Guardian, Orbiz và Spotify đã được rà. Figures 3-23–3-24 cùng phần triển khai service tại chỗ nằm ở p124, thuộc R0124; trang này chỉ được xem làm boundary.

### R0124 — đối chiếu Branch by Abstraction và parallel run, PDF pp.124–131

Figures 3-23–3-24 hoàn tất việc chuyển caller sang abstraction và thêm implementation service còn inactive. Figures 3-25–3-28 trình bày switch có thể đảo lại, dọn implementation cũ và feature flag, rồi tùy chọn giữ hoặc bỏ abstraction. Phần fallback mô tả gọi service mới trước rồi dùng implementation cũ khi lời gọi thất bại; cách này tăng độ phức tạp và đòi hỏi dữ liệu giữa hai đường nhất quán. Parallel run khác ở chỗ gọi cả hai implementation để so kết quả, thường vẫn giữ hệ thống cũ làm source of truth trong giai đoạn đầu. Figure 3-30 dùng định giá credit derivative làm ví dụ rủi ro cao: cả hai hệ thống nhận cùng yêu cầu và được so sánh ngoại tuyến. Footnote về bối cảnh tài chính cũng đã được kiểm tra. P132 chỉ được xem để xác định phần tiếp diễn; không lấy văn xuôi trang đó làm nội dung hay page credit của R0124.

### R0132 — đối chiếu parallel run, verification và hai pattern tiếp theo, PDF pp.132–139

Phần pricing khép lại bằng đối chiếu sai khác trong Excel, phát hiện cả bug cũ, chuyển system of record sau một tháng và giữ hệ thống cũ thêm vài tháng để audit. Ví dụ Homegate xác nhận hai importer FTP tương đương rồi tắt đường cũ. Figures 3-31–3-33 bổ sung Spy ở lớp gửi email, giới hạn verification ngoài process và proxy cộng loyalty point sau order; Figures 3-34–3-36 đi từ CDC đến trigger in thẻ, với cảnh báo dùng trigger tiết chế. Phần này cũng phân biệt N-version programming với migration, dark launch với canary, và giới hạn parallel run ở workload rủi ro cao. Footnote N-version đã được rà. P140 bắt đầu Transaction log pollers và chỉ được xem làm boundary.

### R0140 — đối chiếu các cách triển khai CDC và kết Chương 3, PDF pp.140–141

Figure 3-37 mô tả transaction-log poller chạy ngoài database, chỉ thấy transaction đã commit; định dạng log và tooling khác nhau theo database. Log có thể được đọc từ replica để giảm contention, hoặc ánh xạ thành message cho service bất đồng bộ. Batch delta copier dễ bắt đầu hơn nhưng khó xác định row nào đổi từ lần chạy trước; timestamp tự thêm cũng có chi phí. CDC phù hợp khi cần phản ứng với thay đổi nhưng không chặn được perimeter và không sửa được code; tác giả vẫn khuyên dùng tiết chế vì trigger và log-based tooling có chi phí quản lý. Tổng kết chương nhấn mạnh không pattern nào giải quyết mọi tình huống; dữ liệu là thách thức lớn tiếp theo và được đưa sang Chương 4. P142 mở chương mới và chỉ được xem làm boundary.
