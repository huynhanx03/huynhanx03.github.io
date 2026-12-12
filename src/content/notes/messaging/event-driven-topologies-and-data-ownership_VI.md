---
title: "Topology event-driven và quyền sở hữu dữ liệu"
category: "Messaging"
tags: ["messaging", "event-driven", "microservices", "data-ownership", "domain-driven-design"]
description: "Theo dấu một yêu cầu kinh doanh qua domain, team, service và event stream để hiểu ai sở hữu dữ liệu, ai được dùng dữ liệu, và kiến trúc bất đồng bộ thay đổi mối phụ thuộc ra sao."
updated: 2026-11-07
translationKey: "messaging/event-driven-topologies-and-data-ownership"
draft: false
---

Một cửa hàng đang dùng một ứng dụng để quản lý đơn hàng. Đơn hàng, thanh toán và báo cáo ban đầu nằm chung trong một hệ thống nên nhóm có thể lấy dữ liệu khá dễ. Khi đội Analytics muốn xây dashboard riêng và công ty chia nhóm thành Billing, Orders và Analytics, câu hỏi lập tức xuất hiện: ai được sửa dữ liệu nào, nhóm mới lấy dữ liệu ở đâu, và một thay đổi có buộc nhiều nhóm phải phát hành cùng lúc không?

Đây là bài toán về **ranh giới và luồng giao tiếp**, không chỉ là chọn Kafka hay tạo thêm service. Ta sẽ đi từ domain đến bounded context, từ cách tổ chức team đến topology của ứng dụng, rồi theo một event qua các producer và consumer. Event-driven có thể giảm kết nối trực tiếp và giúp nhóm dùng dữ liệu của nhau, nhưng nó không xóa phụ thuộc về ý nghĩa, schema, quyền sở hữu hay độ trễ. Lời tựa của Bellemare cũng nhắc không thu gọn kiến trúc này thành message bất đồng bộ thay cho request/response: công nghệ hỗ trợ và cách tổ chức giao tiếp dữ liệu cùng ảnh hưởng đến topology. Ông đặt sự thay đổi này trong bối cảnh broker phân tán, chịu lỗi và xử lý được lượng lớn sự kiện với tốc độ cao, kết hợp với nhu cầu phân tích dữ liệu quy mô lớn gần thời gian thực. Container hóa và khả năng cấp phát tài nguyên tính toán theo nhu cầu giúp triển khai, mở rộng, quản lý nhiều microservice thuận tiện hơn. Đây là bối cảnh công nghệ mà lời tựa nêu lên, không phải lời bảo đảm rằng event-driven tự làm hệ thống chịu lỗi, tự mở rộng hay dễ vận hành.

Bài [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) giúp phân biệt ý định với sự kiện đã xảy ra; bài [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) giải thích cách broker giao và lưu record. Ở đây ta tập trung vào lý do có các ranh giới đó và cách chúng bám vào domain, team và dữ liệu.

## 1. Kiến trúc là một đồ thị giao tiếp

Một hệ thống có các thành phần và các đường nối giữa chúng. Thành phần có thể là module, service, database, team hoặc bộ phận kinh doanh; đường nối có thể là lời gọi hàm, HTTP, truy vấn database, event hay quy trình bàn giao dữ liệu.

Nếu chỉ nhìn số service, ta chưa biết kiến trúc có dễ thay đổi hay không. Một ứng dụng lớn có thể có ranh giới module rõ; nhiều service nhỏ lại có thể tạo thành một ứng dụng phân tán nếu phải gọi chéo nhau cho mọi thao tác. Vì thế cần nhìn cả **nút** lẫn **kết nối**, rồi hỏi chúng đang phản ánh trách nhiệm nào.

## 2. Domain và subdomain bắt đầu từ vấn đề kinh doanh

**Domain** là không gian vấn đề mà doanh nghiệp phải xử lý: khách hàng, quy tắc, quy trình, thuật ngữ và cả những điều kiện bên ngoài mà doanh nghiệp phải tính đến. Nó có thể rộng hơn những gì công ty đang chủ động quan tâm. **Subdomain** là một phần trách nhiệm hẹp hơn trong domain, chẳng hạn bán hàng, kho hoặc hỗ trợ khách hàng; một subdomain cũng có thể được xem như một domain nhỏ khi ta cần phân tích sâu hơn.

Subdomain không nhất thiết phải là một service hay một team. Nó giúp ta nhận ra những nhóm quy tắc khác nhau trong bài toán. Ta có thể tiếp tục chia một subdomain cho đến khi trách nhiệm đủ cụ thể để một nhóm xử lý và triển khai độc lập; đây là cách tìm ranh giới hữu ích, không phải quy tắc phải tạo một service cho mỗi nhánh. Khi hiểu sai ranh giới, ta dễ gom hai trách nhiệm chỉ vì chúng đang dùng chung một database, hoặc tách một trách nhiệm thành nhiều service chỉ vì có nhiều bảng.

## 3. Domain model là cách biểu diễn hữu ích, không phải bản sao thế giới

Một domain model chọn những khái niệm và quy tắc cần thiết để giải quyết một mục tiêu kinh doanh. Cửa hàng có thể mô hình hóa “đơn hàng” trong hệ thống Fulfillment theo trạng thái đóng gói, nhưng hệ thống Finance lại nhìn đơn hàng qua khoản phải thu và đối soát.

Mô hình là một sự trừu tượng hóa domain: nó giữ lại những khái niệm và thuộc tính hữu ích cho mục tiêu kinh doanh, nên là một phần của không gian giải pháp chứ không phải bản sao đầy đủ của thế giới. Khi domain hoặc ưu tiên thay đổi, ta cần tinh chỉnh mô hình. Vì vậy, không nên giả định một biểu diễn dữ liệu duy nhất phù hợp cho mọi nhóm. Hai hệ thống có thể nói về cùng một khách hàng nhưng cần các thuộc tính, quy tắc và vòng đời khác nhau.

## 4. Bounded context đặt ranh giới cho ý nghĩa

**Bounded context** là ranh giới logic cho một mô hình nhất quán: nó xác định đầu vào, đầu ra, event, yêu cầu, quy trình và mô hình dữ liệu nào thuộc về một subdomain. Ranh giới ấy ảnh hưởng trực tiếp đến cách các microservice trao đổi với nhau. Context thường được thiết kế để phục vụ một phần domain; vì hệ thống cũ, nợ kỹ thuật hoặc tích hợp bên thứ ba, nó không phải lúc nào cũng trùng khít với ranh giới subdomain.

Một context không tự động đồng nghĩa với một service, database hay team. Chúng thường được căn chỉnh để quyền sở hữu rõ hơn, nhưng quy mô phù hợp phụ thuộc vào khả năng triển khai, tổ chức và nhu cầu kinh doanh. Bounded context là ranh giới của mô hình; service và team là cách tổ chức để thực thi ranh giới đó.

## 5. Giữ công việc liên quan ở cùng context, giảm kết nối xuyên ranh giới

Context có **cohesion cao** khi những quy tắc bên trong cùng phục vụ một trách nhiệm gần nhau. Khi phần lớn quyết định phải hỏi nhiều context khác nhau, mỗi thay đổi cần phối hợp nhiều nơi và khó xác định ai chịu trách nhiệm cho kết quả.

Kết nối giữa context nên ít và có hợp đồng rõ. “Ít kết nối” không có nghĩa là không trao đổi dữ liệu; nghĩa là thay đổi nội bộ ở Orders không buộc Billing phải hiểu cấu trúc bảng riêng của Orders. Hai bên vẫn có thể phụ thuộc vào sự kiện `OrderPlaced` nếu cùng hiểu rõ nó có nghĩa gì và khi nào được phát ra.

## 6. Ranh giới nên đi theo thay đổi của nghiệp vụ

Yêu cầu kinh doanh thường đổi: cách tính phí, cách xử lý hoàn tiền hay cách phân loại khách hàng. Một chi tiết triển khai như tầng API hoặc tầng database có thể đổi mà nghiệp vụ không thay đổi. Vì vậy, chia team theo tầng kỹ thuật dễ khiến một chức năng kinh doanh bị cắt qua nhiều nhóm.

Ví dụ, nếu team API sở hữu mọi endpoint còn team Database sở hữu mọi schema, thay đổi một luồng thanh toán cần hai team phối hợp và cùng lên lịch. Nếu team Billing sở hữu chức năng thanh toán từ giao diện đến lưu trữ, nhóm có thể quyết định và phát hành trong phạm vi của mình. Mô hình thứ hai cần nhiều kỹ năng hơn trong mỗi nhóm; đổi lại, trách nhiệm và đường thay đổi rõ hơn.

Hình dung hai yêu cầu kinh doanh độc lập. Khi mỗi team sở hữu cả logic ứng dụng lẫn dữ liệu của yêu cầu mình, họ kiểm soát trọn đường thay đổi. Nếu tổ chức chia team theo tầng ứng dụng và tầng dữ liệu, một yêu cầu tạo phụ thuộc rõ giữa hai team kỹ thuật và phụ thuộc ngầm giữa các yêu cầu kinh doanh mà họ cùng phục vụ. Cách chia theo nghiệp vụ có thể lặp một phần logic hoặc dữ liệu; chia sẻ chúng để tránh lặp lại lại tạo kết nối xuyên ranh giới, đôi khi tốn kém hơn về lâu dài. Team đa kỹ năng cũng cần đủ chuyên môn và quyền truy cập; tổ chức có thể chuẩn hóa việc phổ biến để các team tự phục vụ, còn chuyên môn đặc thù được hỗ trợ liên team khi cần.

## 7. Conway’s Law mô tả mối liên hệ giữa cách tổ chức và thiết kế

Conway’s Law thường được diễn đạt rằng tổ chức tạo ra những hệ thống có cấu trúc phản chiếu cách các nhóm giao tiếp. Cách tổ chức business tạo ra team và ranh giới trách nhiệm; các implementation thường bám theo những ranh giới ấy. Vì mỗi implementation phục vụ tốt dữ liệu của sản phẩm mình nhưng giao tiếp dữ liệu giữa sản phẩm còn yếu, cấu trúc đó có thể hạn chế sản phẩm khác dùng chung domain data. Nếu một team phải chờ team khác cho mọi thay đổi, kiến trúc thường để lại một đường nối tương tự trong code hoặc API.

Đây là một xu hướng cần quan sát, không phải định luật dự đoán chính xác mọi sơ đồ. Nhóm có thể chủ động thay cách phối hợp, hợp đồng và quyền sở hữu để hỗ trợ thiết kế mong muốn. Nhưng nếu sơ đồ service yêu cầu tự chủ mà tổ chức vẫn bắt nhiều nhóm duyệt từng thay đổi nhỏ, cấu trúc kỹ thuật sẽ khó tự chủ như mong đợi. Thiếu đường lấy dữ liệu có thể làm team ngại tạo sản phẩm tách biệt; ngược lại, nếu dữ liệu của monolith cũ quá dễ dùng, team có thể liên tục nhét yêu cầu mới vào đó. Các chi phí của hai hướng này được thấy rõ trong phần so sánh service mới với service cũ.

## 8. Có ba cấu trúc giao tiếp cần nhìn riêng

| Cấu trúc | Nó mô tả điều gì? | Ví dụ |
|---|---|---|
| Giao tiếp kinh doanh | Nhóm và bộ phận phối hợp để đáp ứng yêu cầu nào | Sales nhận yêu cầu khách hàng, Engineering sửa sản phẩm, Support xử lý sự cố |
| Giao tiếp triển khai | Code, logic và dữ liệu hiện được nối với nhau thế nào | Một ứng dụng đơn khối cùng đọc và ghi database |
| Giao tiếp dữ liệu | Dữ liệu cần chia sẻ đi từ nơi sở hữu tới nơi sử dụng ra sao | Billing phát thay đổi thanh toán để Analytics dựng báo cáo |

Ba cấu trúc có liên hệ nhưng không phải một. Sơ đồ tổ chức không tự cho biết dữ liệu đi qua API hay event; sơ đồ code cũng không cho biết nhóm nào có quyền định nghĩa ý nghĩa của `PaymentCaptured`.

## 9. Cấu trúc kinh doanh thay đổi theo người và mục tiêu

Team được giao mục tiêu, trách nhiệm và quyền quyết định. Những điều đó có thể đổi khi bộ phận tái tổ chức, sản phẩm mới xuất hiện hoặc công ty bước vào thị trường khác.

Nếu kiến trúc gắn dữ liệu quan trọng vào một ứng dụng mà chỉ team cũ hiểu và vận hành được, việc chuyển trách nhiệm trở nên khó. Dữ liệu của domain nên có cách tiếp cận ổn định hơn vòng đời của một dự án cụ thể, nhưng cách tiếp cận đó vẫn cần giữ rõ ai là chủ sở hữu và ai chịu trách nhiệm khi dữ liệu sai.

## 10. Cấu trúc triển khai có thể giúp một sản phẩm và cản sản phẩm khác

**Cấu trúc giao tiếp triển khai** là cách logic và dữ liệu hiện thực hóa các trách nhiệm của một subdomain. Nó tổ chức quy trình, cấu trúc dữ liệu và thiết kế hệ thống để công việc kinh doanh hiện tại chạy hiệu quả; khi yêu cầu kinh doanh đổi, phần hiện thực hóa có thể cần được sửa qua nhiều vòng. Trong ứng dụng đơn khối, logic có thể gọi trực tiếp nhau hoặc dùng chung trạng thái và database. Với một nhóm nhỏ, cách này thường rút ngắn đường đi: dữ liệu đã ở đó, môi trường đã có, và nhóm có thể thêm chức năng mà không dựng thêm hạ tầng.

Khó khăn tăng lên khi một phần dữ liệu cần phục vụ nhóm khác. Database ban đầu được thiết kế cho một ứng dụng; nếu consumer bên ngoài truy vấn trực tiếp, schema nội bộ trở thành giao diện công khai mà chủ sở hữu phải giữ tương thích.

## 11. Cấu trúc dữ liệu ad hoc tạo nhiều đường nối khó nhìn

**Cấu trúc giao tiếp dữ liệu** mô tả dữ liệu đi giữa các nhóm và các phần triển khai như thế nào. Tổ chức thường có email, tin nhắn và cuộc họp để thông báo thay đổi nghiệp vụ, nhưng cách dữ liệu đi giữa các phần mềm lại hay được nối thêm theo từng nhu cầu. Khi đó, cấu trúc triển khai vừa phục vụ logic bên trong vừa phải làm đường chia sẻ dữ liệu; cách làm ad hoc này khó theo dõi hơn khi tổ chức và sản phẩm lớn lên.

Nhóm có thể dùng database chung, replica chỉ đọc, export file theo lịch hoặc một API riêng. Mỗi cách có thể giải quyết một nhu cầu cụ thể, nhưng nhiều đường nối trực tiếp làm tăng số nơi phải phối hợp.

Hình 1-5 cho thấy các đường nối có thể chồng lên nhau: API của Sales cấp dữ liệu cho phép tính hóa đơn, phép tính này đọc database của Engineering rồi gọi API thanh toán bên ngoài; ở phía Support, dữ liệu được chép và nạp qua một dịch vụ file bên cạnh database monolith riêng. Hình không khuyên chọn một thành phần cụ thể; nó cho thấy mỗi đường chia sẻ lại tạo thêm một mối quan hệ mà các team phải hiểu và giữ cho chạy đúng. Database dùng chung cũng có thể khuyến khích cách làm khó bảo trì và không đáp ứng tải hay yêu cầu hiệu năng. Replica chỉ đọc thường tránh được một phần tải đọc lên database gốc, nhưng không làm schema nội bộ tự nhiên thành hợp đồng ổn định.

Một replica có thể giảm tải đọc lên database gốc nhưng vẫn để lộ mô hình nội bộ và độ trễ sao chép. File batch đơn giản để triển khai nhưng consumer phải biết file mới nhất ở đâu, xử lý bản thiếu hoặc lặp, và hiểu lúc nào dữ liệu đã đồng bộ. Các cách này không sai mặc định; rủi ro xuất hiện khi chúng trở thành giao thức chia sẻ không có owner, freshness target hay quy tắc thay đổi.

Nếu sản phẩm cứ phải mở rộng phạm vi chỉ vì dữ liệu cần thiết đang bị khóa trong một implementation, đó là dấu hiệu đường giao tiếp dữ liệu yếu. Càng có nhiều team, sản phẩm và consumer cần chung dữ liệu, các kết nối điểm-điểm càng khó nhìn và khó vận hành.

## 12. Khi tách service, dữ liệu không tự đi theo

Giả sử team muốn tách chức năng báo cáo khỏi ứng dụng đơn khối. Báo cáo cần dữ liệu khách hàng và đơn hàng, nhưng dữ liệu đang nằm trong database của ứng dụng cũ. Team mới phải lấy một bản sao, xác định trường nào cần, và theo dõi thay đổi nguồn.

Trong ví dụ của sách, team chỉ có thể query dữ liệu sản xuất mỗi 30 phút để tránh làm quá tải database. Khi đó bản sao có thể chậm gần một chu kỳ đồng bộ, và consumer phải biết nó không phải trạng thái mới nhất. Cách copy còn đòi hỏi kiểm tra job, xử lý lần chạy thất bại, đồng bộ schema và xác định ai sửa khi bản sao lệch.

Độ trễ không chỉ là con số của lịch chạy: nó còn gồm thời gian truy vấn và truyền dữ liệu. Tập dữ liệu càng lớn hoặc việc lấy dữ liệu càng phức tạp, bản sao càng dễ chậm hơn nguồn. Nếu job lỗi mà không có giám sát phù hợp, độ lệch có thể kéo dài mà consumer không biết; team khác thậm chí có thể sao chép từ một bản sao rồi tưởng nó là nguồn gốc. Khi các service cho rằng dữ liệu của nhau luôn mới như nhau, chênh lệch có thể làm sai báo cáo, phân tích, hỗ trợ khách hàng hoặc quyết định tiền bạc.

## 13. Thêm chức năng vào service cũ thường rẻ lúc đầu

Nếu team giữ tính năng mới trong service hiện tại, dữ liệu và quy trình vận hành đã sẵn có. Họ có thể phát hành nhanh hơn và tránh tạo thêm database, pipeline triển khai, alert, kiểm thử tích hợp và quy trình rollback.

Đổi lại, module mới có thể truy cập trực tiếp dữ liệu hoặc logic của module cũ. Một “tiện thể thêm điều kiện” dần trở thành phụ thuộc hai chiều; boundary trên sơ đồ không còn phản ánh ownership thật. Muốn giữ ranh giới cần lên kế hoạch và tuân thủ kỷ luật, nhưng lịch gấp, thiếu kinh nghiệm hoặc đổi ownership có thể khiến các quy tắc đó bị bỏ qua. Monolith có thể là lựa chọn tốt, miễn là team giữ module và quyền sửa có chủ đích thay vì coi việc dùng chung mọi thứ là miễn phí.

## 14. Không có lựa chọn nào miễn phí

| Lựa chọn | Được lợi trước mắt | Chi phí có thể xuất hiện |
|---|---|---|
| Tách service | Ranh giới riêng, có thể giao cho team riêng | Copy hoặc phát dữ liệu, thêm deploy, database, monitoring và quy trình vận hành |
| Mở rộng service cũ | Dùng lại dữ liệu, code và vận hành sẵn có | Ranh giới module mờ dần, cohesion giảm, thay đổi cần phối hợp rộng hơn |
| Chia sẻ database | Dễ query dữ liệu ngay | Schema thành hợp đồng ngầm, quyền ghi mơ hồ, tải và thay đổi gắn chặt |
| Gửi bản sao theo lịch | Consumer có nơi lưu và đọc riêng | Dữ liệu stale, đồng bộ lỗi, nhiều “bản gốc” và chi phí vận hành |

Nhiều team sẽ chọn mở rộng service cũ vì đó là đường nhanh nhất; bản thân quyết định đó không sai. Vấn đề là việc lấy dữ liệu của hệ thống khác có thể khó, nhất là khi phải đi qua nhiều ranh giới business và triển khai hoặc cần đáp ứng hiệu năng ở quy mô lớn. Tách service cũng mang overhead đáng kể nếu tổ chức chưa có cách làm lặp lại được.

Trùng một phần logic hoặc lưu một projection riêng đôi khi rẻ hơn duy trì phối hợp liên team cho mọi truy vấn. Nhưng bản sao cũng có chi phí; chỉ nên tạo nó khi consumer cần một mô hình đọc riêng và biết cách cập nhật, kiểm tra độ trễ, phát hiện lỗi đồng bộ và dựng lại.

## 15. Tăng trưởng làm lộ câu hỏi ownership

Trong ví dụ của sách, team ban đầu chọn thêm chức năng vào service hiện có vì cách đó nhanh và dễ. Sau một năm, họ đã bổ sung nhiều chức năng; công ty lớn lên và team cần chia thành hai nhóm nhỏ theo những phần nghiệp vụ cần tập trung hơn. Cả hai nhóm vẫn cần nhiều dữ liệu giống nhau, nên các câu hỏi xuất hiện: dữ liệu nào thuộc team nào, nên nằm ở đâu, và xử lý thế nào khi cả hai cần sửa cùng một giá trị?

Team leads chọn tiếp tục dùng chung service để hai nhóm làm các phần khác nhau. Cách này giữ được phần thuận tiện ban đầu, nhưng buộc hai nhóm trao đổi và đồng bộ công việc thường xuyên hơn, làm giảm năng suất. Nếu công ty tiếp tục tăng gấp đôi hoặc ranh giới nghiệp vụ lại đổi, cấu trúc service và dữ liệu hiện tại có còn hỗ trợ được cách chia mới không? Đây không phải bằng chứng rằng lựa chọn monolith ban đầu luôn sai; nó cho thấy cấu trúc triển khai được tối ưu cho team cũ có thể khó theo kịp việc phân công lại trách nhiệm.

Ownership không chỉ là quyền truy cập database. Đó là quyền định nghĩa ý nghĩa, quy tắc ghi và cách công bố thay đổi của một fact. Nếu không xác định rõ, hai nhóm có thể sửa cùng dữ liệu theo hai quy tắc khác nhau hoặc phải gọi nhau để thống nhất từng lần cập nhật.

## 16. Event-driven tạo một cấu trúc giao tiếp dữ liệu có chủ đích

Thay vì để mỗi consumer kết nối riêng vào database của producer, producer công bố dữ liệu được chia sẻ thành event stream. Consumer đăng ký đọc dữ liệu đó rồi tự dựng mô hình phục vụ công việc của mình.

Không phải mọi dữ liệu đều cần chia sẻ. Nhưng nếu một fact có ích cho team hoặc service khác, stream chung tạo một đường công bố chính thức để consumer lấy dữ liệu mà không phải tự mở một kết nối điểm-điểm hay gọi API riêng sang từng service. Consumer có thể dựng state của mình và kết hợp dữ liệu từ nhiều stream khi nghiệp vụ cần.

Luồng này tách hai câu hỏi: producer sở hữu và công bố fact nào; consumer cần đọc, lưu và truy vấn chúng theo cách nào. Nó không làm hai phía độc lập hoàn toàn: consumer vẫn phụ thuộc vào ý nghĩa và hợp đồng event, nhưng không nhất thiết phụ thuộc vào cấu trúc bảng, endpoint nội bộ hoặc lịch phát hành của producer. Việc tách chỉ có tác dụng khi stream thực sự chứa dữ liệu mà consumer cần và tổ chức duy trì được đường truy cập đó.

Figure 5.9 của *Microservices Patterns* cho thấy cách consumer xử lý fact trong service của mình: `DomainEventDispatcher` nhận event và gọi handler phù hợp. Ví dụ, `KitchenServiceEventConsumer` đăng ký nhận `RestaurantMenuRevised`; handler gọi `RestaurantService.reviseMenu()` để cập nhật bản sao menu mà Kitchen sở hữu. Consumer cập nhật projection của mình qua logic của service, không ghi trực tiếp vào database của producer. Dispatcher là một cách tổ chức code; nó không tự bảo đảm thứ tự, giao đúng một lần hay idempotency — các bảo đảm đó phụ thuộc broker, consumer và cách lưu tiến độ.

## 17. Event là thông tin về điều đã xảy ra, không chỉ là lời nhắc đi lấy dữ liệu

Một event ghi lại điều đã xảy ra trong phạm vi nghiệp vụ: khách nhận hóa đơn, đặt phòng, mở một cuốn sách hoặc nhân viên mới được tuyển. Nó giống log ở chỗ ghi lại sự việc, nhưng không chỉ là log chẩn đoán cho kỹ sư. Producer công bố event như một bản ghi dữ liệu có ý nghĩa nghiệp vụ; consumer cần hiểu được fact đó mà không phải hỏi producer xem chuyện gì vừa xảy ra.

Nếu producer chỉ phát `OrderChanged`, consumer vẫn phải gọi ngược về service để hỏi “đổi thành gì?”. Khi API đó chậm, không sẵn sàng hoặc đã thay đổi, consumer không thể xử lý event một mình. Một event hữu ích cần ghi đủ thông tin để mô tả chính xác fact mà nó công bố, nhưng điều đó không có nghĩa là sao chép toàn bộ database vào payload.

Hãy chọn payload theo câu hỏi của consumer, quyền riêng tư và khả năng thay đổi. Gửi đủ dữ liệu giảm lời gọi ngược, nhưng làm hợp đồng rộng hơn, có thể lộ dữ liệu không cần thiết và cần quy trình tiến hóa schema. Vì event có thể được giữ lâu và cần đọc độc lập với cách producer cài đặt, producer và consumer phải dùng chung một cách hiểu về dữ liệu — giống như hai phía cần thống nhất định nghĩa API. Avro và Protocol Buffers có thể hỗ trợ tiến hóa cấu trúc và tạo kiểu đối tượng trong ngôn ngữ được chọn, để code nghiệp vụ làm việc với dữ liệu có kiểu thay vì tự đọc bytes. Chúng không tự quyết định thay đổi nào tương thích hoặc event có còn giữ nguyên ý nghĩa nghiệp vụ hay không. Xem [bài mã hóa và tiến hóa schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/) để theo dõi các giới hạn đó.

## 18. Event stream là câu chuyện dữ liệu được công bố

Trong mô hình event-driven, các event ghi lại những fact mà producer đã công bố. Stream vừa giữ các fact theo chính sách retention, vừa là đường giao tiếp bất đồng bộ tới consumer. Khi consumer áp dụng event theo đúng phạm vi thứ tự mà contract và broker cung cấp, nó có thể tái dựng projection, theo dõi thay đổi hoặc cung cấp dữ liệu cho chức năng mới. Với Kafka, thứ tự được bảo đảm trong một topic-partition; offset từ các partition khác nhau không tạo thành thứ tự toàn cục. Xem bài [thứ tự theo thực thể và partition key](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/). Đọc event nhiều lần không nhất thiết xóa nó khỏi stream; khả năng đọc lại phụ thuộc retention và broker.

Sách mô tả stream như narrative chung để tổ chức chia sẻ dữ liệu cốt lõi. Điều đó chỉ đáng tin khi producer phát đúng fact, chịu trách nhiệm về contract, và việc ghi trạng thái với ý định xuất bản không bị tách thành hai thao tác mất đồng bộ. Event stream không tự sửa dual-write; xem [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) cho phần đó. Cũng không nên hiểu “single source of truth” là mọi service đều có cùng một database hoặc cùng trạng thái tức thời.

Theo lập luận của chương này, khi broker là nơi duy nhất các service dùng để trao đổi và lưu dữ liệu, consumer lấy event từ stream thay vì truy vấn database của monolith. Khi ấy team sản xuất phải bảo đảm dữ liệu phát ra phản ánh đúng dữ liệu nghiệp vụ; nếu stream và database bất đồng, đó là lỗi cần producer chịu trách nhiệm xử lý. Consumer vẫn có thể giữ bản sao cục bộ để phục vụ nghiệp vụ của mình, nhưng bản sao là projection riêng và có thể trễ hoặc cần dựng lại. “Nguồn sự thật” ở đây nói về fact đã công bố và trách nhiệm với nó, không bảo đảm rằng mọi bản đọc giống hệt nhau tại cùng một thời điểm.

## 19. Consumer tự dựng mô hình cho câu hỏi của mình

Producer không thể biết mọi cách mà các consumer sẽ truy vấn dữ liệu. Billing có thể cần trạng thái hóa đơn; Analytics cần tổng hợp theo ngày; Notification chỉ cần địa chỉ và ngôn ngữ nhận thư. Mỗi consumer lưu phần cần thiết và tổ chức dữ liệu theo workload của mình.

Đổi lại, consumer tự chịu trách nhiệm cập nhật projection, xử lý event lặp, theo dõi độ trễ, phối hợp các stream nếu cần, và khôi phục state khi mất dữ liệu cục bộ. Broker truyền và giữ record; nó không thay consumer viết logic nghiệp vụ hay cung cấp một API truy vấn chung.

## 20. Chỉ công bố dữ liệu có người dùng, và giữ một chủ sở hữu cho fact

Không phải mọi trường trong database đều cần gửi ra ngoài context. Chỉ công bố fact có consumer thực sự cần; giữ dữ liệu riêng tư hoặc chi tiết nội bộ ở nơi sở hữu nếu không có lý do chia sẻ.

Mỗi event stream cần một microservice sản xuất và chịu trách nhiệm về các event được ghi vào đó. Quy tắc này giúp ta biết service nào là nguồn có thẩm quyền và lần theo lineage của dữ liệu. Quyền ghi và ranh giới ownership nên được cưỡng chế bằng access control; nếu mọi service đều có thể ghi vào stream của nhau, “ai chịu trách nhiệm về fact này?” lại trở thành câu hỏi khó trả lời.

Consumer có thể tạo fact dẫn xuất của riêng mình, chẳng hạn tổng doanh thu theo ngày, rồi công bố qua stream do nó sở hữu. Nó không nên âm thầm sửa event hoặc ghi thay producer vào stream nguồn. Single-writer principle nói về chủ sở hữu của từng luồng/fact, không phải một writer duy nhất cho mọi dữ liệu trong doanh nghiệp.

## 21. Hình dạng event quyết định consumer dựng state thế nào

Chapter 2 phân biệt ba hình dạng thường gặp. **Unkeyed event** không có key và ghi một fact đơn lẻ; ví dụ trong sách là một người dùng mở sách, với ISBN và thời điểm nằm trong value. **Entity event** dùng ID duy nhất của entity làm key, còn value mô tả state của entity tại một thời điểm; ví dụ sách có key là ISBN `372719` và value ghi tác giả. **Keyed event** cũng có key nhưng value mô tả một hành động liên quan tới key, không phải toàn bộ entity; ví dụ các sự kiện người dùng tương tác với cuốn sách dùng ISBN để gom nhóm.

Trong ví dụ tiếp theo, hai sự kiện người dùng `A537FE` và `BB0012` cùng tương tác với sách có ISBN `372719`. Consumer có thể gom các sự kiện đó theo ISBN, tạo danh sách người dùng cho mỗi sách rồi phát một entity event chứa kết quả. Cùng một key ở đây giúp nhóm hành động để tính toán; nó không làm từng hành động riêng lẻ trở thành snapshot của cuốn sách.

Vì vậy, một key không tự nói rằng payload là snapshot đầy đủ. `eventId` nhận diện lần xuất hiện của event; `orderId` hoặc ISBN có thể dùng để gom các event liên quan; còn cách broker dùng key để định tuyến phụ thuộc broker. Xem [bài queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) để phân biệt entity key, grouping key và partition key.

Consumer có thể **materialize state** bằng cách áp dụng entity event theo thứ tự vào một bảng riêng: mỗi event được upsert vào dòng có cùng key, nên dòng đó giữ phiên bản mới nhất. Nếu mỗi entity event mô tả đầy đủ state tại thời điểm ấy, event mới nhất đủ để trả lời “entity hiện đang ở trạng thái nào?”. Nếu event chỉ là patch hoặc lệnh tăng/giảm, phải giữ các thay đổi trước đó hoặc có snapshot nền.

State như vậy xuất hiện trong nhiều quyết định thường ngày: cửa hàng kiểm tra tồn kho để biết khi nào cần đặt thêm và tránh bán món đã hết; bộ phận kế toán theo dõi khoản phải trả và phải thu; nhóm marketing lập danh sách khách hàng đã cung cấp email để gửi chương trình hàng tuần. Những nghiệp vụ này cần biết trạng thái được hình thành từ các sự kiện trước đó, nên không thể giả định mọi xử lý đều stateless.

Materialization cho phép consumer sở hữu mô hình đọc mà không sở hữu dữ liệu nguồn. Producer vẫn chịu trách nhiệm ghi và định nghĩa fact; consumer chịu trách nhiệm giữ projection của mình nhất quán với event đã nhận. Compaction hoặc retention ngắn có thể làm mất các bước lịch sử cũ, nên chỉ hứa dựng lại state khi dạng record và lượng dữ liệu còn giữ thực sự cho phép.

## 22. Business topology và microservice topology không phải cùng một sơ đồ

**Business topology** là tập hợp các microservice, event stream và API cùng thực hiện một chức năng kinh doanh phức tạp. Đây là một cách nhóm tùy theo nhu cầu: có thể là các service thuộc một team, một phòng ban hoặc một chức năng lớn hơn. Nó cho thấy quan hệ giữa service và stream, không cho thấy các bước xử lý bên trong từng service.

Các cấu trúc giao tiếp kinh doanh ở Chương 1 tạo nên business topology này: microservice triển khai bounded context, còn event stream là đường chuyển dữ liệu domain giữa các context.

Trong Figure 2-2, Service 1 đọc Stream A, biến đổi dữ liệu rồi phát Stream B. Service 2 và Service 3 cùng tiêu thụ B độc lập; Service 2 còn mở REST API để trả lời truy vấn đồng bộ, còn Service 3 áp dụng quy tắc bounded context của mình rồi phát Stream C. Ta có thể thêm service và stream khi business cần, nối chúng bất đồng bộ qua event stream. Một ô trên sơ đồ business không bắt buộc tương ứng đúng một team, một bounded context hay một tiến trình.

Hai topology cần liên hệ đủ tốt để mỗi service có owner và phục vụ một business capability. Nhưng đừng lấy org chart rồi biến từng ô thành service khi chưa xem quy tắc và dữ liệu bên trong. Một bounded context có thể cần nhiều service; hai capability nhỏ có thể ở chung ứng dụng nếu ranh giới của chúng vẫn rõ.

## 23. Service event-driven có thể nhận, biến đổi và phát tiếp dữ liệu

**Microservice topology** mô tả luồng xử lý bên trong một microservice: các event đầu vào đi qua phép biến đổi, lưu trữ và phát event đầu ra nào. Figure 2-1 cho thấy service đọc Stream A rồi materialize dữ liệu vào state store. Service đọc Stream B, lọc event cần bỏ, biến đổi phần còn lại, join với state đã lưu rồi ghi kết quả vào output stream.

```text
Stream A ──► Materialize ──► State store
                                  ▲
Stream B ──► Filter ──► Transform ──► Join ──► Output stream
```

Một microservice thường vừa tiêu thụ một số stream đầu vào, vừa sản xuất stream khác; nó có thể giữ state hoặc không. Nó cũng có thể cung cấp API request-response cho câu hỏi cần trả lời ngay. Hai kiểu giao tiếp có thể cùng tồn tại trong một service, nhưng giao tiếp event giữa các event-driven microservice vẫn bất đồng bộ. Hình trên chỉ mô tả thứ tự xử lý trong topology; nó không tự bảo đảm join đúng nếu thiếu key, state hoặc quy tắc thời gian phù hợp. Xem các bài về [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) và [xử lý stream có state](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) để đi sâu cơ chế.

## 24. Ranh giới service giúp thay đổi tập trung hơn, nếu overhead đủ thấp

Khi một service bám vào bounded context và trách nhiệm rõ, team có thể sửa nó khi yêu cầu nghiệp vụ đổi mà không phải kéo theo mọi phần khác. Mỗi service cũng có thể scale CPU, memory, disk và số instance theo tải riêng. Hai ý này tương ứng với độ hạt phù hợp và khả năng mở rộng từng phần. Nhiều nhóm cũng có thể chọn công nghệ phù hợp, miễn là giao tiếp qua hợp đồng đã thống nhất.

Ngoài hai ý đó, sách nêu thêm năm lợi ích. **Linh hoạt công nghệ:** chọn ngôn ngữ phù hợp và thử nghiệm công nghệ mới. **Linh hoạt nghiệp vụ:** dễ giao lại ownership và phản ứng nhanh hơn khi yêu cầu đổi, vì có ít phụ thuộc liên team và ít rào cản truy cập dữ liệu hơn. **Liên kết lỏng:** các service phụ thuộc vào domain data đã công bố thay vì API nội bộ của một implementation cụ thể. **Phát hành liên tục:** service nhỏ, có module rõ, có thể phát hành và rollback riêng. **Dễ kiểm thử hơn:** ít dependency hơn có thể giúp mock endpoint, kiểm tra hành vi và mở rộng code coverage thuận tiện hơn.

Sách đưa ra vài heuristic cho chữ “nhỏ”, như có thể viết trong khoảng hai tuần hoặc đủ gọn để một người hiểu được. Đó là cách gợi suy nghĩ về phạm vi, không phải thước đo phổ quát. Service có thể stateful hoặc stateless, chạy liên tục hoặc dưới dạng function; hình thức chạy không tự quyết định boundary domain.

Đây là những lợi ích có điều kiện, không tự xuất hiện chỉ vì chia ứng dụng thành nhiều service. Hệ phân tán vẫn cần kiểm tra contract, tích hợp và failure giữa các service. Nếu tạo service mới đòi hỏi nhiều tuần xin cluster, secrets, monitoring, deploy và quyền đọc event, nhóm sẽ nhồi thêm chức năng vào service cũ. Nền tảng phải giúp việc tạo, quan sát và quản lý service đủ dễ; nếu không, kiến trúc khuyến khích quay lại coupling ban đầu.

Chương kế tiếp gọi tổng chi phí tài chính, nhân lực và cơ hội đó là *microservice tax*: phải xây, triển khai, giám sát và vận hành broker, hệ thống quản lý container, pipeline phát hành, logging cùng các công cụ hỗ trợ. Tổ chức lớn có thể trả chi phí tập trung để có một nền tảng chung, hoặc để từng team tự làm rồi chịu giải pháp trùng lặp và khó duy trì. Với đội nhỏ hoặc domain chưa ổn định, modular monolith có thể là lựa chọn hợp lý hơn; quyết định tách service cần tính cả lộ trình và chi phí bảo trì về sau. Bài [broker cũng có một khoản chi phí vận hành](/vi/notes/messaging/queues-pubsub-and-durable-logs/#29-broker-cung-co-mot-khoan-chi-phi-van-hanh) đi sâu vào phần chi phí của event platform.

## 25. Bất đồng bộ giảm chờ nhau, không xóa phụ thuộc về ý nghĩa

Trong request-response, caller thường phải chờ callee trả kết quả mới đi tiếp. Khi dùng event, producer có thể công bố fact rồi tiếp tục; consumer xử lý theo nhịp của nó. Nhờ buffer và trạng thái đọc riêng, một consumer chậm không nhất thiết chặn các consumer khác.

Nhưng producer và consumer vẫn phải đồng ý event nói gì, schema thay đổi ra sao, dữ liệu cũ giữ bao lâu, và kết quả xử lý có thể trễ đến mức nào. Phụ thuộc thời gian giảm đi; phụ thuộc dữ liệu và semantics còn lại. Nếu consumer cần câu trả lời ngay để hoàn tất thao tác của người dùng, event không tự thay thế được lời gọi đồng bộ.

## 26. Synchronous vẫn hợp với những câu hỏi cần trả lời ngay

HTTP hoặc gRPC request-response phù hợp khi caller cần kết quả để tiếp tục: xác thực người dùng, báo cáo trong một thử nghiệm A/B, kiểm tra hạn mức hiện tại, trả giao diện web/mobile, hoặc hỏi một dịch vụ bên ngoài. Caller và callee trao đổi trực tiếp nên caller dùng được kết quả ngay trong cùng luồng. Tích hợp với hệ thống bên thứ ba thường cũng đi theo kiểu này; HTTP được dùng rộng vì linh hoạt và không buộc hai phía viết cùng ngôn ngữ. Web và mobile thường cần request-response để trả lời người dùng kịp lúc.

Trace request và log chi tiết đôi khi cũng giúp lần theo service nào đã được gọi, hàm nào chạy, và luồng nghiệp vụ đi qua đâu. Đổi lại, caller cần biết timeout, retry, version và cách xử lý khi dependency không sẵn sàng. Request-response quen thuộc với nhiều nhóm, nên kinh nghiệm sẵn có ảnh hưởng đến khả năng tuyển người và tốc độ triển khai; đó là yếu tố tổ chức, không phải bằng chứng rằng một kiểu giao tiếp luôn tốt hơn. Bài [giao tiếp API](/vi/notes/network/api-communication/) và [vòng đời một gRPC call](/vi/notes/network/grpc-call-lifecycle-metadata-and-status/) đi sâu vào transport; câu hỏi ở đây là liệu người gọi có thực sự cần câu trả lời ngay hay có thể nhận kết quả qua event sau.

## 27. Chuỗi gọi đồng bộ kéo theo fan-out và failure liên đới

Nếu Checkout gọi Inventory, rồi Inventory gọi Pricing và Fraud, một thao tác có thể phụ thuộc vào nhiều service cùng sẵn sàng. Số lời gọi tăng làm tracing trách nhiệm khó hơn; độ trễ cộng dồn, và lúc tải tăng từng dependency phải tăng công suất theo chuỗi. Công nghệ của một service có thể thành nút thắt, còn tải biến động hoặc tăng đột biến phải được xử lý đồng bộ trên cả chuỗi.

Khi một dependency ngừng hoạt động, caller phải quyết định lúc nào retry, lúc nào dừng, và khôi phục ra sao để dữ liệu không lệch. API và cấu trúc dữ liệu bên dưới cũng thay đổi theo thời gian: nhiều version có thể phải chạy song song vì không phải client nào cũng nâng cấp ngay, khiến điều phối thay đổi xuyên nhiều service phức tạp hơn. Dữ liệu dùng chung giữa các context vẫn khó lấy; các team lại phải gánh phần truy cập dữ liệu trong chính cấu trúc triển khai.

Nếu team tách monolith nhưng giữ các lời gọi điểm-điểm đan chéo theo ranh giới cũ, hàm ở service xa có thể thay chỗ hàm trong code mà không đổi cách nghĩ về hệ thống. Context dần mờ và kiến trúc thành **distributed monolith** — nhiều tiến trình nhưng vẫn phối hợp, scale và thay đổi như một khối. Kiểm thử tích hợp cũng khó vì mỗi service cần dependency đang chạy; stub hữu ích cho unit test nhưng hiếm khi đủ cho các tình huống tích hợp và failure giữa service.

## 28. Synchronous và asynchronous đều có vùng phù hợp

| Cần giải quyết | Request-response thường phù hợp hơn | Event-driven thường phù hợp hơn |
|---|---|---|
| Người gọi cần kết quả để hoàn thành request | Có | Không nhất thiết; có thể trả trạng thái đang xử lý |
| Nhiều ứng dụng cần cùng một fact | Có thể tạo nhiều lời gọi, nhưng producer biết thêm recipient | Mỗi consumer đọc độc lập từ stream |
| Consumer có thể tạm offline | Caller phải đợi hoặc tự xếp hàng | Broker có thể giữ dữ liệu trong giới hạn chính sách |
| Cần tra cứu một trạng thái hiện tại | API/query có thể trả lời trực tiếp | Consumer thường cần projection riêng hoặc API đọc |
| Cần phản ứng với một thay đổi đã xảy ra | Có thể polling hoặc gọi callback | Event biểu diễn fact và kích hoạt xử lý bất đồng bộ |

Đây là hướng chọn ban đầu chứ không phải luật cứng. Một quy trình có thể dùng HTTP để nhận yêu cầu, trả `202 Accepted`, rồi phát event để xử lý lâu; cuối cùng client truy vấn trạng thái qua API. Hybrid là bình thường vì các bước giải quyết những câu hỏi khác nhau.

Bellemare dẫn các công ty như Netflix, Lyft, Uber và Facebook để nhắc rằng sản phẩm vẫn có thể thành công với request-response đồng bộ. Nhưng thành công kinh doanh tự nó không chứng minh kiến trúc bên dưới có chất lượng tốt; có công ty phát triển mạnh dù hệ thống vẫn rối và khó thay đổi. Hai kiểu giao tiếp đều có chỗ dùng, nên hãy đánh giá chúng theo nhiệm vụ và ràng buộc thực tế.

## 29. Ví dụ: OrderPlaced phục vụ Billing, Analytics và Notification

**Giả định minh họa:** Orders sở hữu vòng đời đơn hàng. Khi đơn được chấp nhận và giữ hàng thành công, nó phát `OrderPlaced` với `eventId=E-901`, `orderId=O-81`, các dòng hàng cần thiết, tiền tệ và thời điểm. Payment vẫn có thể chưa được thu; vì vậy tên event không được hiểu thành “đã thanh toán”.

1. Orders kiểm tra quy tắc, lưu đơn và công bố fact `OrderPlaced` theo contract của nó.
2. Billing đọc event và tạo trạng thái cần cho đối soát. Nó lưu projection riêng thay vì query database nội bộ của Orders.
3. Analytics đọc cùng fact nhưng giữ offset/progress riêng, rồi cập nhật tổng theo ngày.
4. Notifications đọc bản của mình, chọn mẫu và ngôn ngữ phù hợp rồi gửi xác nhận đơn hàng.
5. Nếu Analytics ngừng đọc, Billing vẫn có thể tiếp tục. Analytics khôi phục từ vị trí của mình nếu record còn được giữ; consumer phải kiểm tra duplicate trước side effect.

Các ID và dữ liệu là giả định dạy học. Cách queue, fan-out và log giữ progress được giải thích trong W163; ở đây điểm chính là ownership: Orders định nghĩa fact về đơn, còn mỗi consumer sở hữu mô hình phục vụ nhiệm vụ riêng.

**Ví dụ đội ngũ trong sách:** một yêu cầu mới có liên quan đến sản phẩm hiện tại, nhưng đủ khác để có thể trở thành service riêng. Với event stream, nhóm mới không cần tự mò xem database nào là nguồn, dựng job batch để chép dữ liệu, hoặc gọi đồng bộ sang các API cũ. Nhóm có thể lấy event cần thiết từ stream — kể cả lịch sử từ đầu nếu dữ liệu còn được lưu — rồi tự quyết định trường nào cần giữ và cách tổ chức state cho bounded context mới. Nhóm cũng có thể kết hợp dữ liệu dùng chung từ sản phẩm khác, miễn là chỉ dùng để đáp ứng nhu cầu của context mình.

Cách làm này giúp đổi service hoặc giao lại ownership mà không phải chuyển cả quyền truy cập vào database của team khác. Điều kiện là dữ liệu cần thiết phải thực sự có trong đường giao tiếp chung, và tổ chức phải có cách đủ gọn để tạo, vận hành, quan sát và quản lý các service mới. Ownership của dữ liệu event vẫn đi cùng service tạo ra fact; việc tách nhỏ trách nhiệm chỉ giúp giảm phối hợp khi các team cùng chia sẻ được dữ liệu cần thiết.

## 30. Đổi một điều kiện: cùng schema, khác nghĩa event

Giả sử Orders đổi logic để phát `OrderPlaced` ngay khi nhận request, trước khi giữ hàng thành công. Tên field và schema vẫn y nguyên, nên Billing vẫn parse được event. Nhưng Billing có thể tạo khoản phải thu cho một đơn chưa được chấp nhận; Notifications có thể gửi xác nhận đơn hàng quá sớm.

Vấn đề không nằm ở bytes mà ở **điều kiện phát event**. “Yêu cầu đã đến” và “đơn được chấp nhận, hàng đã giữ” là hai fact khác nhau. Giữ contract cũ và chỉ phát khi điều kiện cũ đúng, hoặc công bố fact mới như `OrderSubmitted`/`OrderAccepted` với ý nghĩa tách bạch rồi cho consumer chuyển đổi. Schema tương thích cú pháp không chứng minh nghĩa tương thích.

## 31. Chọn ranh giới trước khi chọn công nghệ

Trước khi tách hoặc kết nối service, hãy trả lời các câu hỏi sau:

- Nghiệp vụ nào thay đổi cùng nhau, và ai chịu trách nhiệm đến khi kết quả đúng?
- Context nào là chủ sở hữu ghi fact; context nào chỉ dựng bản đọc hoặc giá trị dẫn xuất?
- Consumer cần fact đầy đủ, một notification, hay kết quả query ngay?
- Consumer được phép trễ bao lâu? Có cần đọc lại dữ liệu sau khi dừng không?
- Nếu producer đổi schema hoặc đổi điều kiện phát event, ai phối hợp migration?
- Nếu consumer ghi kết quả rồi crash trước khi xác nhận progress, duplicate được xử lý ra sao?
- Nền tảng có giúp tạo service, lấy quyền, theo dõi lag, cảnh báo và khôi phục mà không cần xin phép nhiều tầng không?

Nếu chưa trả lời được, thêm broker hoặc service có thể chỉ làm các đường nối khó quan sát hơn. Bắt đầu với ranh giới module rõ bên trong monolith cũng là bước hợp lý; tách khi quyền sở hữu, tốc độ thay đổi hoặc yêu cầu độc lập đã tạo lợi ích cụ thể.

## 32. Event-driven không phải mục tiêu để đạt cho đủ

Sách nhấn mạnh tính linh hoạt của event-driven microservices, nhưng chính sách này vẫn cần cân với chi phí: vận hành broker, xây projection, xử lý eventual consistency, điều tra luồng bất đồng bộ và phối hợp contract. Synchronous service có nhiều ví dụ thành công; monolith cũng có thể đem lại giá trị lớn khi tổ chức và domain phù hợp.

Câu hỏi tốt hơn “có nên chuyển hết sang event-driven?” là “đường giao tiếp nào cho phép nhóm sở hữu trách nhiệm, dữ liệu và lỗi một cách rõ ràng nhất?”. Giữ luồng đồng bộ nơi caller thật sự cần câu trả lời; dùng stream nơi nhiều consumer cần dữ liệu hoặc cần tiến độ độc lập. Đừng biến queue/log thành đường vòng cho truy vấn trạng thái hiện tại.

## 33. Tóm tắt: luồng dữ liệu nên đi cùng quyền sở hữu

- Domain và subdomain giúp đặt tên cho vấn đề kinh doanh; bounded context giữ mô hình và quy tắc nhất quán.
- Team, business, implementation và data communication là các topology khác nhau; chúng ảnh hưởng qua lại nhưng không đồng nhất.
- Chia service theo tầng kỹ thuật hoặc chia sẻ schema trực tiếp có thể tạo nhiều phụ thuộc chéo; monolith vẫn là lựa chọn hợp lệ nếu giữ module boundaries.
- Event stream tạo một đường dữ liệu chia sẻ; producer sở hữu fact, còn consumer tự dựng projection và chịu trách nhiệm về query của mình.
- Ở tầng chạy, broker cung cấp các luồng event thời gian thực để service khác tiêu thụ; container và hệ thống quản lý container giúp vận hành service ở quy mô lớn, nhưng không thay cho kế hoạch quản lý state. Xem thêm [cấp phát compute và điều phối container](/vi/notes/messaging/event-platform-tooling-and-deployment/).
- Event-driven giảm việc producer phải biết từng consumer và cho phép xử lý lệch nhịp, nhưng schema, ý nghĩa, freshness và ownership vẫn là phụ thuộc.
- Synchronous phù hợp khi caller cần kết quả ngay; kiến trúc thực tế thường kết hợp synchronous và asynchronous theo từng bước.

## 34. Nguồn đọc và phạm vi

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Preface, PDF p.16: event-driven architecture is broader than asynchronous messaging as a replacement for request/response; the preface connects the supporting technologies with changes to business and organizational communication. Conventions begin on p.17.
- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chương 1, PDF tr. 19–38: domain, subdomain, bounded context, ba cấu trúc giao tiếp, Conway’s Law, lựa chọn service mới hay mở rộng monolith, event-driven communication và đánh đổi synchronous/asynchronous.
- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chương 2, PDF tr. 39–56: business topology và microservice topology, ba dạng event, key/value, materialize entity state, single-writer, event schema và broker. Cách dựng bảng từ stream, tạo stream từ thay đổi bảng, tombstone và compaction được giải thích ở [bài queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/); tiến hóa schema có thêm trong [bài mã hóa và tiến hóa schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/).
- Chú thích cuối trang trên physical p.35 gợi ý đọc thêm *Building Microservices* của Sam Newman và *Microservices for the Enterprise* của Kasun Indrasiri và Prabath Siriwardena. Đây là tài liệu tham khảo được ghi nhận, không phải nguồn đã được đọc trong phần này.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, mục 5.3.6, PDF pp.197–198; R0192: `DomainEventDispatcher` định tuyến event đến handler, còn ví dụ `RestaurantMenuRevised` cập nhật replica của Kitchen qua `RestaurantService`.
- [Apache Kafka: Introduction](https://kafka.apache.org/intro/): cùng event key được ghi vào cùng partition và thứ tự được giữ trong một topic-partition.
- [Message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) giải thích fact, ý định, envelope và contract.
- [Outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích vì sao ghi state và ý định phát event cần cùng một ranh giới tin cậy.

Sách trình bày event stream như xương sống dữ liệu dùng chung. Bài này giữ nguyên ý tưởng kiến trúc đó nhưng phân biệt producer-owned facts với các projection bất đồng bộ của consumer; mức độ nhất quán thực tế phụ thuộc vào ranh giới ghi, contract, broker và quy trình khôi phục.
