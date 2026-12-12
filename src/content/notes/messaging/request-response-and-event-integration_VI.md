---
title: "Nối API đồng bộ với hệ sự kiện"
category: "Messaging"
tags: ["messaging", "event-driven", "request-response", "microservices", "read-model"]
description: "Theo một yêu cầu từ API đến event, trạng thái xử lý và màn hình người dùng để phân biệt chấp nhận với hoàn tất, chọn cách đọc tiến độ và xử lý dữ liệu có thể còn cũ."
updated: 2026-11-07
translationKey: "messaging/request-response-and-event-integration"
draft: false
---

Một khách hàng bấm “Tạo báo cáo”. API có thể kiểm tra quyền, xác nhận yêu cầu và trả lời ngay. Nhưng để gom dữ liệu, dựng tệp rồi lưu lại, hệ thống có thể cần vài phút. Nếu API chờ đến lúc xong, kết nối dễ hết thời gian chờ; nếu trả “thành công” ngay khi mới nhận yêu cầu, người dùng có thể hiểu nhầm rằng báo cáo đã sẵn sàng.

Ta cần nối hai cách giao tiếp có nhịp khác nhau. **Request-response** trả lời trực tiếp cho một lời gọi. **Event-driven** ghi nhận sự kiện để một hay nhiều bộ phận xử lý sau đó. Chọn một trong hai cho toàn bộ hệ thống thường bỏ lỡ lợi ích của cách còn lại. Bài này theo một yêu cầu qua API, luồng sự kiện, read model và giao diện; đồng thời chỉ rõ lúc nào nên giữ xử lý đồng bộ.

Bài [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) giúp phân biệt ý định với sự kiện đã xảy ra. Bài [projection và tính nhất quán của truy vấn](/vi/notes/system-design/cqrs-projections-and-query-consistency/) giải thích sâu hơn cách một read model được cập nhật.

## 1. API đồng bộ và luồng sự kiện giải quyết hai nhu cầu khác nhau

Một API đồng bộ hữu ích khi bên gọi cần câu trả lời ngay: dữ liệu vừa được lưu chưa, mã định danh là gì, hoặc thao tác bị từ chối vì sao? Lời gọi và phản hồi tạo thành một cuộc trao đổi trực tiếp. Nếu bên nhận chưa trả lời, bên gọi phải chờ hoặc xử lý timeout.

Một luồng sự kiện hữu ích khi công việc cần được xử lý độc lập với kết nối ban đầu, có thể có nhiều consumer, hoặc cần lưu lại diễn biến để tạo các mô hình dữ liệu khác nhau. Producer công bố fact; consumer đọc và quyết định cách dùng fact đó.

Hai cách có thể nằm cạnh nhau trong cùng một bounded context: API tiếp nhận yêu cầu, còn sự kiện báo cho các bước xử lý biết công việc đã được yêu cầu hoặc đã hoàn thành. Event không biến mọi truy vấn thành bất đồng bộ; API vẫn là cách phù hợp cho nhiều thao tác đọc ngắn và rõ kết quả.

Khác biệt còn nằm ở cách thành phần giao tiếp. REST/RPC thường là lời gọi hai chiều: caller gửi request và chờ response. Dataflow dựa trên stream thường truyền thay đổi một chiều, bất đồng bộ; một processor đọc input, biến đổi rồi phát output để bước khác tiếp tục. Cách thứ hai giúp nhiều bước phối hợp mà không gọi tuần tự từng service, nhưng kết quả không nhất thiết có ngay trong lần request đầu và thứ tự/độ mới phải trở thành một phần của hợp đồng.

## 2. Sự kiện từ bên ngoài có thể tự phát hoặc là phản hồi

Có hai luồng thường đi vào hệ thống qua một API.

Mở broker và stream trực tiếp cho mọi thiết bị bên ngoài thường kéo theo bài toán truy cập và bảo mật khó kiểm soát. API receiver tạo một điểm tiếp nhận rõ ràng: nó xác thực request, kiểm tra schema rồi chuyển event vào stream thích hợp. Phần lớn hệ thống giữ broker bên trong và dùng request-response ở ranh giới bên ngoài.

**Sự kiện tự phát** do sản phẩm bên ngoài gửi theo hoạt động của chính nó, chẳng hạn ứng dụng điện thoại ghi nhận người dùng bắt đầu xem video hoặc cảm biến gửi nhiệt độ. Nhiều thiết bị có thể gửi theo lô hoặc gửi ngay khi dữ liệu phát sinh.

**Sự kiện phản hồi** xuất hiện vì một service đã gửi yêu cầu tới một hệ thống khác. Service tạo request, gọi endpoint và chờ kết quả. Kết quả ấy có thể chỉ xác nhận đã nhận lời gọi, hoặc có thể chứa fact nghiệp vụ mà bước sau phải biết.

Không phải request nào cũng đáng lưu thành event. Một lời gọi để lấy 60 giây video tiếp theo có thể chỉ là thao tác phục vụ giao diện. Câu hỏi cần trả lời là: hệ thống có cần giữ fact này để xử lý nghiệp vụ, chia sẻ cho consumer khác hoặc phân tích về sau không?

## 3. Thiết bị gửi dữ liệu phân tích cần schema trước khi gửi

Một receiver có thể nhận event phân tích rồi phân luồng theo loại dữ liệu. Ví dụ, event xem video và event nhấn nút có thể đi vào hai stream riêng vì consumer và mục đích sử dụng khác nhau.

Nếu thiết bị gửi một chuỗi tự do, backend phải đoán ý nghĩa và cách tách trường. Thay vào đó, producer nên tạo event theo schema đã biết. Việc kiểm tra ngay ở nơi phát giúp lỗi dữ liệu bị phát hiện gần producer hơn, còn consumer biết trường nào có thể dùng và dữ liệu có nghĩa gì.

Điện thoại của người dùng không được nâng cấp đồng thời. Trong một khoảng thời gian, ứng dụng phiên bản cũ và mới có thể gửi hai schema khác nhau. Backend cần chủ động hỗ trợ các phiên bản ấy, quy định cách phân luồng và tiến hóa schema; khóa người dùng cũ khỏi dịch vụ cho mọi thay đổi nhỏ thường không thực tế. Schema bảo đảm cấu trúc theo hợp đồng đã chọn, chứ tự nó không chứng minh rằng producer ghi đúng fact nghiệp vụ.

Hình 13-2 cho thấy cả ứng dụng V1 lẫn V2 gửi click event qua receiver rồi vào click stream. Đó là lựa chọn có chủ đích ở ranh giới tiếp nhận: hệ thống phải biết mỗi payload tuân theo phiên bản nào và consumer nào có thể đọc nó; không nên âm thầm diễn giải payload cũ như thể nó đã có cấu trúc mới.

## 4. Có nên biến phản hồi bên thứ ba thành event hay không?

Hãy xét hai lời gọi. Dịch vụ email trả lời rằng yêu cầu gửi thư đã được nhận; nếu nghiệp vụ chỉ cần biết yêu cầu đã được gửi, lưu toàn bộ phản hồi có thể không thêm giá trị. Ngược lại, dịch vụ thanh toán trả về thành công hay thất bại, thông báo lỗi và một mã tham chiếu có thể truy vết. Kế toán hoặc đơn hàng cần những fact đó để quyết định bước tiếp theo và đối soát, nên phản hồi cần được diễn đạt thành event có hợp đồng rõ. Mã tham chiếu của nhà cung cấp không mặc nhiên là khóa chống lặp cho request: hai mã có thể phục vụ mục đích và phạm vi khác nhau.

Khác biệt nằm ở ý nghĩa của phản hồi, không phải ở việc endpoint có dùng HTTP. Ta giữ một kết quả khi nó thay đổi quyết định nghiệp vụ, cần đối soát hoặc phải được consumer khác quan sát. Nếu chỉ là thông tin chẩn đoán, log có thể phù hợp hơn một event nghiệp vụ.

## 5. Đặt lời gọi request-response vào giữa xử lý event

Một consumer có thể đọc event đầu vào, áp dụng logic để tạo request, gọi API bên ngoài, kiểm tra phản hồi, áp dụng tiếp logic rồi phát event đầu ra. Nói cách khác, kết quả từ API được đưa trở lại mạch xử lý như một input mới.

~~~text
Đọc OrderSubmitted
        ↓
Tạo yêu cầu tính phí giao hàng
        ↓
Gọi API hãng vận chuyển và chờ kết quả
        ↓
Kiểm tra hợp đồng, mã kết quả và nội dung phản hồi
        ↓
Tạo DeliveryQuoteReceived hoặc DeliveryQuoteRejected
        ↓
Phát event đầu ra, rồi xác nhận tiến độ đọc phù hợp
~~~

Ví dụ trong sách minh họa blocking call và chỉ commit offset khi đã hài lòng với kết quả xử lý. Đây là một luồng logic để giải thích thứ tự, không phải bảo đảm nguyên tử giữa broker, API bên ngoài và database. Nếu request đã tạo hiệu ứng ở hệ thống ngoài nhưng consumer lỗi trước khi ghi nhận kết quả, event có thể được xử lý lại và lời gọi có thể bị lặp. Hãy đọc bài [idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) để thiết kế danh tính thao tác và cách chịu được giao lại.

Mã giả trong sách dùng HTTP 200 làm nhánh thành công cho ví dụ. Ứng dụng thật phải diễn giải status theo hợp đồng của API đó; không nên biến 200 thành tiêu chí thành công duy nhất cho mọi endpoint.

## 6. Gọi song song làm mất thứ tự nếu stream cần giữ thứ tự

Consumer có thể gửi nhiều request không chặn, đợi các kết quả rồi mới tiếp tục. Cách này dùng thời gian chờ hiệu quả hơn nếu endpoint ngoài chậm. Nhưng nhiều lời gọi hoàn thành theo thứ tự khác với thứ tự event ban đầu.

Tác giả giới hạn kiểu xử lý song song đó cho stream dạng queue, nơi thứ tự không được giữ. Nếu thứ tự theo partition hoặc theo thực thể có ý nghĩa, ta phải bảo toàn thứ tự cần thiết bằng cách xử lý tuần tự theo khóa, giới hạn số tác vụ đồng thời hoặc dùng cơ chế sắp xếp kết quả trước khi áp dụng. Không thể suy ra thứ tự hoàn thành chỉ từ thứ tự gửi request.

## 7. Gọi lại API trong replay có thể tạo kết quả khác

Một event được xử lý hôm nay có thể gọi API với giá, thời tiết hoặc trạng thái bên ngoài đang có hôm nay. Nếu replay cùng event vào tuần sau, cùng API có thể trả lời khác. Một lần retry còn có thể tạo lại hiệu ứng, như gửi thêm thư hoặc tạo thêm giao dịch.

Do đó, replay không tự làm phần tích hợp trở nên xác định. Nếu kết quả bên ngoài cần trở thành một fact lịch sử, hãy lưu phản hồi đã được chấp nhận thành event và cho consumer phía sau xử lý fact đó. Nếu vẫn phải gọi lại, dùng operation identity ổn định và chính sách idempotency của phía ngoài khi họ hỗ trợ; đừng coi timeout là bằng chứng rằng request chưa được thực hiện.

API của bên thứ ba cũng có thể đổi schema hoặc cách diễn giải phản hồi. Consumer cần kiểm tra hợp đồng, giới hạn phạm vi lỗi và quyết định rõ trường hợp retry, tạm dừng, đưa vào nơi cách ly hay kết thúc bằng một kết quả nghiệp vụ.

## 8. Replay cần throttling và quota

Event-driven consumer thường chạy nhanh nhất có thể. Khi cần tua lại một đoạn stream sau sự cố, tốc độ xử lý có thể tạo một đợt request lớn tới API ngoài. Bên ngoài có thể từ chối, chặn địa chỉ gọi hoặc tính phí cao khi vượt mức cơ bản.

Consumer cần giới hạn tốc độ, tránh retry vòng lặp sít nhau và tôn trọng quota của nhà cung cấp. Có thể giảm tốc độ đọc trong thời gian replay, đặt giới hạn đồng thời, dừng có kiểm soát khi gặp tín hiệu quá tải và tiếp tục sau khoảng chờ phù hợp. Quota giới hạn lưu lượng; nó không tự giải quyết tính lặp hay sự khác nhau giữa kết quả ban đầu và kết quả khi gọi lại.

## 9. Service event-driven có thể phục vụ API đọc

Một service có thể vừa consume event để cập nhật state, vừa mở API để trả lời truy vấn. State được dựng từ các stream đầu vào; API cho client đọc phần state mà bounded context sở hữu.

Hình 13-4 cụ thể hóa đường đi đó: một instance consume hai stream A và B, topology cập nhật bảng materialized P0, còn REST API đọc bảng này. State cục bộ có changelog được ghi lên event broker để hỗ trợ phục hồi. Vì vậy API trả lời từ state mà processor đã materialize, không đợi một truy vấn đồng bộ chạy ngược qua stream; cách framework khôi phục state từ changelog được giải thích thêm trong bài [framework xử lý event](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/).

DDIA gọi phần biến đổi và cập nhật dữ liệu là **write path**; phần đọc dữ liệu đã dựng để tạo phản hồi là **read path**. Một read model hoặc materialized view đặt ranh giới giữa hai đường này. Ta làm thêm việc khi dữ liệu đến để truy vấn sau đó nhanh và có hình dạng phù hợp với màn hình.

API đọc không đồng nghĩa với việc expose broker cho mọi client. Service vẫn có thể chịu trách nhiệm xác thực, kiểm tra quyền, chọn dữ liệu cần trả và định nghĩa freshness của phản hồi.

## 10. State nội bộ bị chia theo partition cần được định tuyến

Nếu chỉ có một instance, nó có thể dựng toàn bộ state cần phục vụ. Khi state lớn hoặc tải cao, nhiều instance thường chia state theo key. Một key được ánh xạ vào một partition; mỗi partition đang được một consumer instance trong group xử lý, nên yêu cầu đọc phải đến đúng instance đang sở hữu khóa cần tìm.

Instance có thể áp dụng partitioner lên khóa trong request, tìm partition tương ứng rồi đối chiếu với assignment hiện tại. Nếu load balancer gửi request tới instance khác, instance đó có thể chuyển tiếp hoặc redirect. Các hình 13-4 đến 13-6 trong sách mô tả chính đường đi này.

Nếu state store có hot replica, instance phụ có thể phục vụ đọc để giảm tải. Đổi lại, replica có thể chậm hơn primary theo replication lag. API phải cho biết khi nào mức stale ấy chấp nhận được; không phải mọi màn hình đều có cùng yêu cầu freshness.

## 11. Smart load balancer giảm lượt chuyển tiếp nhưng không xóa race condition

Nếu load balancer phân request ngẫu nhiên giữa nhiều instance, request có thể đến nơi không có key. Với phân phối đều và n instance, xác suất trúng ngay là khoảng 1/n; mô hình thực tế phụ thuộc phân bố key và thuật toán định tuyến. Khi số instance tăng, việc miss rồi chuyển tiếp có thể tăng độ trễ và tải.

Load balancer thông minh có thể biết partitioner và bảng assignment để gửi request ngay tới instance phù hợp. Nó có thể suy ra assignment từ metadata của stream repartition hoặc changelog của state store. Nhưng assignment đổi khi consumer group rebalance, và một request có thể chạy đúng lúc bảng định tuyến đang cũ. Service vẫn cần xử lý request gửi nhầm, chẳng hạn redirect hoặc báo client thử lại an toàn.

Định tuyến này cũng gắn load balancer với topology và tên state store. Nếu đổi topology mà logic định tuyến không được cập nhật, request có thể đi sai. Vì thế sách khuyến nghị giữ thành phần định tuyến trong cùng phạm vi triển khai và kiểm thử với service; smart routing là tối ưu độ trễ, không phải nguồn bảo đảm correctness.

## 12. External state store giúp mọi instance phục vụ cùng miền dữ liệu

Khi state nằm trong external store, mỗi instance có thể đọc mọi key mà không cần chuyển request tới instance giữ partition. Việc thêm hoặc bớt consumer cũng không buộc instance mới phải dựng lại toàn bộ state nội bộ trước khi nhận request. Service có thể tách năng lực xử lý stream khỏi năng lực phục vụ API. Số instance phục vụ request thậm chí có thể lớn hơn số partition: instance chưa được giao partition vẫn có thể đọc store hoặc chờ làm standby, tùy cách triển khai. Sách xem đây là cách mở ra lựa chọn scale liền mạch và triển khai ít gián đoạn hơn so với state nội bộ; đó là khả năng của kiến trúc, không phải bảo đảm rằng mọi lần rollout đều không có downtime.

Dù vậy, client vẫn nên truy cập dữ liệu qua API của service, không truy vấn thẳng external store của service khác. Nếu hai bounded context cùng phụ thuộc một schema database, store chung trở thành hợp đồng ngầm: đổi bảng hoặc quyền ghi có thể làm consumer khác hỏng mà không đi qua API sở hữu dữ liệu.

## 13. Một bounded context có thể có một hoặc hai executable

Cách đơn giản hơn là một executable vừa consume event vừa phục vụ request từ external store. Đội triển khai ít thành phần hơn, và tăng số instance có thể tăng cả năng lực xử lý lẫn phục vụ đọc. Instance dư số partition vẫn có thể nhận request, dù không được giao partition xử lý.

Cách khác là tách event processor và API server thành hai executable. Chúng có thể dùng ngôn ngữ, thư viện và quy mô riêng; sự cố trong code xử lý event cũng ít có khả năng làm API dừng, dù dữ liệu API trả về có thể cũ hơn. Sách xem chúng vẫn là một composite service trong cùng bounded context, cùng repository, được kiểm thử, build và triển khai phối hợp.

Đổi lại, thay đổi topology hoặc cấu trúc state có thể cần sửa cả hai thành phần. Tách executable không tự tạo quyền sở hữu độc lập; cần integration test và kế hoạch deploy rõ. Nếu một bên thay schema mà bên kia chưa tương thích, hệ thống vẫn lỗi dù process còn sống.

Một ranh giới khác là code ứng dụng và state bền vững. Web service có thể chạy ở nhiều instance, nhận request rồi bỏ state tạm của request sau khi trả lời; database giữ state cần chia sẻ, đồng thời lo durability và kiểm soát truy cập đồng thời. Cách tách này giúp nâng cấp hoặc thêm/bớt server mà không phải di chuyển state đang nằm trong process. Nó không có nghĩa mọi state đều phải đưa vào database: state cục bộ có thể phù hợp nếu mất nó khi restart là chấp nhận được.

Ứng dụng hiện đại còn cần quản lý dependency/package, version, rolling upgrade, metrics và lời gọi tới dịch vụ ngoài. Database được thiết kế trước hết để lưu và truy vấn dữ liệu; dùng nó làm môi trường chung cho mọi loại application code có thể làm các nhu cầu triển khai này khó hơn. Nền tảng deployment và cluster management chuyên chạy ứng dụng. Đây là lý do để tách code khỏi state khi hợp lý, không phải cấm trigger hay stored procedure cho mọi trường hợp.

Database thường giống một biến dùng chung có thể đọc/ghi, nhưng khá thụ động: ứng dụng hỏi lại định kỳ để biết giá trị có đổi không. Cơ chế subscribe/change stream biến polling thành phản ứng theo thay đổi, gần với observer pattern. Khi thay đổi ở một nơi kích hoạt code ở nơi khác để cập nhật index, cache hoặc mô hình đọc, ứng dụng được nhìn như một dataflow chứ không chỉ là code thao tác lên biến database.

Cụm “separation of Church and state” trong sách là một câu đùa về Alonzo Church và lambda calculus: phép tính hàm thuần không cần mutable state. Ý kỹ thuật là có thể tách logic xử lý khỏi state bền vững, nhưng ranh giới đó cần được thiết kế để cập nhật và quan sát thay đổi an toàn.

## 14. Request có thể được xử lý ngay, chuyển thành event hoặc kết hợp

Cách trực tiếp là thực hiện thao tác rồi trả kết quả. Cách event-first là chuyển request thành event, ghi nó vào stream rồi để consumer cập nhật dữ liệu. Cách kết hợp giữ request nhỏ và đồng bộ, còn những fact cần chia sẻ hoặc xử lý dài hạn mới trở thành event.

Event-first tạo bản ghi bền vững về request và cho phép nhiều consumer dựng state. Đổi lại, read model có thể chưa kịp cập nhật khi client đọc ngay sau lệnh. Đây là **eventual consistency** trên đường đọc sau ghi: lệnh đã được ghi nhận ở nguồn, nhưng projection cần thời gian nhận và áp dụng event.

Sách gợi ý giữ giá trị vừa ghi trong bộ nhớ để dùng trong thao tác phía ứng dụng khi phù hợp. Cách đó không thay việc materialize vào database nếu thao tác tiếp theo cần join hoặc truy vấn state bền vững.

## 15. Giao diện phải nói rõ thao tác còn đang chạy

Trong hệ đồng bộ, người dùng thường mong phản hồi gần như tức thì. Event processing có thể mất lâu hơn vì còn hàng đợi, xử lý và phụ thuộc bên ngoài. Nếu API trả “đã nhận” nhưng giao diện hiển thị “hoàn tất”, giao diện đã biến hai trạng thái khác nhau thành một.

Giao diện có thể hiển thị “đã nhận”, “đang xử lý”, “đã xong” hoặc “không thể hoàn tất”. Có thể khóa thao tác tiếp theo khi người dùng chưa thể tiếp tục an toàn, nhưng nếu họ vẫn có thể làm việc khác thì đừng vô hiệu hóa cả trang chỉ vì một job đang chạy. Với projection khởi tạo từ lịch sử trong lúc event mới vẫn tiếp tục đến, service còn phải quyết định khi nào đã bắt kịp đủ để giao diện dùng state đó. Quyết định thời điểm cập nhật dựa trên hai điều: người dùng sẽ bị ảnh hưởng ra sao nếu hành động dựa trên state cũ, và việc cập nhật thường xuyên có lợi hay gây nhiễu.

Khi kết nối bị lỗi, client có thể gửi request lại. Nếu request đã được ghi nhận trước khi phản hồi bị mất, server có thể nhận bản lặp. Cần operation identity hoặc idempotency để request lặp không tạo thêm job hay side effect không mong muốn. Đừng gộp việc client gửi lại request với broker giao lại event: nếu consumer xử lý cùng event nhiều lần, side effect ở consumer cần có cơ chế riêng; xem bài [idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

## 16. Polling đơn giản; push giảm độ trễ nhưng vẫn cần đồng bộ lại

Với **polling**, client gọi API theo chu kỳ để hỏi job đã đổi trạng thái chưa. Cách này dễ triển khai và tự phục hồi khi client quay lại, nhưng khoảng polling dài làm trạng thái trễ; khoảng polling ngắn tăng số request ngay cả khi không có thay đổi.

Với server push, server gửi cập nhật qua Server-Sent Events (SSE) hoặc WebSocket khi state đổi. Có thể hình dung model trong ứng dụng như một bản sao cục bộ của state trên server, còn màn hình là materialized view được dựng từ model đó. Luồng thay đổi đẩy write path từ nơi phát sinh thay đổi, qua các log và processor, tới tận thiết bị. Ứng dụng có state bền vững trên thiết bị có thể tiếp tục cho người dùng xem hoặc sửa một phần dữ liệu khi mất mạng, rồi đồng bộ khi kết nối trở lại. Client lần đầu vẫn cần đọc trạng thái ban đầu; khi offline, nó bỏ lỡ notification nên lúc online phải dùng cursor/lịch sử còn giữ hoặc đọc lại state để bắt kịp.

SSE hỗ trợ reconnect và trường Last-Event-ID để báo event cuối client đã nhận ([WHATWG HTML Living Standard, §9.2.4](https://html.spec.whatwg.org/multipage/server-sent-events.html#last-event-id)). Nhưng protocol không tự lưu event cho ứng dụng hay đảm bảo server có thể phát lại vô hạn; server cần chính sách lưu giữ, cursor và cách khôi phục. Một write path nối từ thao tác trên thiết bị qua event log, processor và trở lại giao diện có thể cho độ trễ thấp; “gần thời gian thực” ở đây nói về độ trễ mong muốn, không phải cam kết thời gian phản hồi. Push là tín hiệu thay đổi tới client, còn API đọc vẫn có thể là nơi lấy representation đầy đủ và kiểm tra trạng thái hiện tại. WebSocket cũng không tự cung cấp replay hay durable delivery.

## 17. Hãy biểu diễn công việc dài bằng một status resource

Khi API không thể hoàn thành công việc trong thời gian request, nó có thể chấp nhận một job và trả cho client định danh của resource theo dõi. HTTP **202 Accepted** nghĩa là request được nhận để xử lý nhưng chưa hoàn tất. Theo [RFC 9110 §15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3), việc xử lý có thể còn bị từ chối về sau; status này không hứa rằng công việc chắc chắn sẽ hoàn thành. Response nên mô tả tình trạng hiện tại và chỉ tới status monitor nếu có.

Một hợp đồng minh họa:

~~~http
POST /exports
Content-Type: application/json

{
  "clientActionId": "client-action-73",
  "range": "2026-10"
}
~~~

API phản hồi:

~~~http
HTTP/1.1 202 Accepted
Location: /exports/EX-73
Content-Type: application/json

{
  "exportId": "EX-73",
  "correlationId": "REQ-919",
  "status": "accepted",
  "acceptedAt": "2026-11-02T10:15:00Z"
}
~~~

Giả định job và ý định phát event được commit cùng nhau, worker dùng job ID ổn định để chịu được xử lý lại, version tăng theo từng job, còn event thông báo và projection được cập nhật riêng. Theo dõi state minh họa của EX-73. Các version và ID dưới đây là dữ liệu giả để lần theo cơ chế; không có hệ thống nào được chạy:

| Bước | Nguồn job và event | Projection dùng cho GET | Điều client biết |
| --- | --- | --- | --- |
| 1. Chấp nhận | API ghi job EX-73 ở trạng thái accepted, version 1, cùng ý định phát ExportRequested trong một transaction cục bộ | Chưa có EX-73 | Client nhận 202 và URL /exports/EX-73; báo đã nhận, chưa báo hoàn tất |
| 2. Bắt đầu xử lý | Worker đọc ExportRequested, đổi trạng thái nguồn sang running, version 2 | Có thể vẫn ở version 1 | Polling có thể trả accepted dù worker đã bắt đầu |
| 3. Hoàn tất | Worker lưu artifact, đổi nguồn sang completed, version 3 và phát ExportCompleted | Event hoàn tất chưa được projection áp dụng | SSE có thể báo completed ở version 3 trước khi GET view bắt kịp |
| 4. Đọc lại | Nguồn vẫn completed ở version 3 | GET hiện trả running ở version 2 | 200 xác nhận GET thành công; nó không chứng minh view đã bắt kịp version 3 |

Ở bước 1, việc ghi job và ý định phát event cần một ranh giới đáng tin cậy; outbox là một lựa chọn đã giải thích ở bài liên quan bên dưới. Sau đó worker và projector cập nhật hai state theo các bước riêng. Vì vậy, thông báo hoàn tất và read model có thể đến lệch nhau trong thời gian ngắn.

Ở đây, clientActionId là trường trong hợp đồng ứng dụng để server nhận ra việc gửi lại cùng ý định; nó không phải trường chuẩn do RFC 9110 định nghĩa. Nếu cùng clientActionId được gửi lại với cùng nội dung, server có thể trả lại EX-73 thay vì tạo job thứ hai; nếu nội dung khác, hợp đồng cần quy định cách từ chối hoặc xử lý xung đột. Location là lựa chọn thiết kế cho API để client biết nơi đọc tiến độ; nó không phải bằng chứng rằng report đã được tạo. GET status resource sau đó có thể trả accepted, running, completed hoặc failed theo hợp đồng nghiệp vụ.

## 18. Correlation, danh tính job và idempotency trả lời các câu hỏi khác nhau

Trong ví dụ, exportId nhận diện job mà client có thể truy vấn. correlationId nối các log, event và bước xử lý thuộc cùng một request đầu vào. eventId nhận diện một event cụ thể. Idempotency key giúp server nhận biết client đang gửi lại cùng một ý định tạo job.

Các giá trị có thể được liên kết nhưng không thay thế nhau. Một correlationId tiện cho quan sát không tự chống side effect lặp. Một eventId chỉ nói hai bản giao là cùng event; nó chưa chắc định danh cùng thao tác nghiệp vụ. Giữ các danh tính liên quan qua event đầu vào, worker và completion event giúp lần theo đường đi, nhưng quy tắc khử trùng phải gắn với hành động có thể lặp.

## 19. Read model cần công bố freshness của chính nó

Giả sử POST đã được chấp nhận ở version 1 của job, nhưng projection chưa thấy event. GET status có thể tìm được job nhưng vẫn hiển thị version 0 hoặc state cũ. HTTP 200 báo GET thành công; [RFC 9110 §6.4.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-6.4.1) mô tả content của GET 200 là representation của resource được hỏi tại thời điểm phản hồi. HTTP không tự định nghĩa projection này chậm bao lâu so với một nguồn dữ liệu khác.

API nên nói rõ view được cập nhật tới đâu, chẳng hạn version, sequence hoặc thời điểm as-of, và việc đọc này có thể eventual consistent hay không. Nếu client cần thấy ít nhất version 1, API có thể chờ có giới hạn, trả trạng thái chưa bắt kịp theo hợp đồng riêng, hoặc cho client đọc trạng thái từ owner của job. Đừng để client suy freshness từ việc status code là 200.

Materialized view tạo một đánh đổi: cập nhật thêm việc ở write path để làm truy vấn ở read path nhẹ hơn. Cache, index hay projection đều dịch chuyển ranh giới giữa hai phía; chúng không xóa chi phí mà chuyển chi phí sang thời điểm khác.

## 20. Có thể xem truy vấn đọc như một event, nhưng không phải lúc nào cũng đáng

DDIA mô tả một cách nhìn sâu hơn: đưa cả read request và write event qua cùng stream processor. Processor xử lý request như một lần join với bảng/state, rồi phát kết quả ra stream. Một truy vấn một lần đi qua join rồi biến mất; subscription là join tồn tại lâu dài với các thay đổi tương lai.

Một phép join còn có thể phụ thuộc thời gian. Nếu sự kiện mua hàng được ghép với tỷ giá hiện tại, replay phép tính sau này có thể dùng tỷ giá khác và tạo kết quả khác. Muốn tái tạo kết quả lúc mua hàng, hệ thống cần dữ liệu tham chiếu tại đúng thời điểm ấy. Tương tự, cache cục bộ chỉ thay lời gọi đồng bộ khi nó được cập nhật đủ mới; polling hoặc subscribe vào stream thay đổi tỷ giá đều là cách giữ cache đồng bộ.

Ghi lại read event có thể giúp biết người dùng đã nhìn thấy dữ liệu nào trước khi quyết định. Trong cửa hàng, giá giao dự kiến và lượng hàng hiển thị có thể ảnh hưởng quyết định mua; log truy vấn giúp tái dựng thông tin đã được trình bày và lần theo quan hệ nhân quả giữa dữ liệu với quyết định. Đổi lại, lưu từng lần đọc tăng I/O, lưu trữ và chi phí xử lý. Nếu ứng dụng vốn đã ghi log truy vấn vì mục đích vận hành, dùng log đó làm nguồn xử lý có thể thêm ít thay đổi hơn; nếu chưa có, đây là một chi phí mới.

Với truy vấn trên một shard, gửi request qua stream rồi thu một response thường là việc thừa. Nhưng cùng mô hình có thể kết hợp state từ nhiều shard: ví dụ hệ thống chống gian lận cần ghép điểm uy tín của IP, email, địa chỉ thanh toán và địa chỉ giao hàng, trong khi từng tập dữ liệu được phân vùng khác nhau. Một database có query engine hỗ trợ join phân tán có thể là cách đơn giản hơn; stream processor là một lựa chọn khi ứng dụng cần mức mở rộng mà giải pháp database sẵn có không đáp ứng. Processor có state cho aggregate/join; một số framework còn cho client đọc state đó, khiến processor đóng vai trò như một database nhỏ. Mỗi lựa chọn cần cân nhắc routing, chi phí lưu read event và độ phức tạp so với một truy vấn database thông thường.

## 21. Ví dụ: tờ báo đi qua các bước thiết kế và phê duyệt

Một nhóm thiết kế sắp xếp bài viết và quảng cáo trong mẫu báo. Khi layout sẵn sàng, họ xuất PDF ra kho file và phát event PopulatedNewspaper chứa mã báo, version, URI của PDF và metadata từng trang. Mỗi phần tử metadata có số trang, loại nội dung (quảng cáo hoặc bài viết) và ID nội dung. Event giữ phần mô tả cần cho consumer; file lớn nằm ngoài stream để không làm event phình to.

Giao diện designer không cần biến mọi thao tác kéo thả thành event. Bounded context của nhóm thiết kế chỉ cần công bố fact nghiệp vụ khi một bản báo đã sẵn sàng gửi duyệt. Bên trong, họ có thể dùng giao diện và quy trình đồng bộ quen thuộc. Tuy nhiên, nếu database báo đã lưu trạng thái mà event không được phát, stream và dữ liệu trong service sẽ lệch; bài [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) phân tích lỗi dual-write này.

## 22. Các event phê duyệt tạo lịch sử và giữ quyền quyết định ở đúng context

Editor phát event cho biết bản báo đang chờ duyệt, đã duyệt hay bị từ chối, kèm version, người duyệt và nhận xét. Nếu bị từ chối, event có thể chỉ rõ những quảng cáo cần sửa. Khi editor duyệt, service mới phát bản báo sang stream dành cho advertiser. Payload có thể giữ cấu trúc của event PopulatedNewspaper, nhưng ý nghĩa đã đổi: đây là phiên bản vượt qua cổng biên tập và được phép gửi duyệt quảng cáo. Vì vậy, event “đã dàn trang” và event “đã được editor duyệt” không thể thay thế nhau.

Advertiser service quyết định advertiser nào cần phản hồi, tạo phần PDF chỉ chứa nội dung họ được xem và ghi kết quả riêng cho từng quảng cáo. Event kết quả có thể mang mã báo và version, URI của phần PDF, số trang, ID quảng cáo, ID advertiser, quyết định duyệt và nhận xét. Gửi URI của phần đã tách thay vì toàn bộ PDF giúp tránh để một advertiser xem quảng cáo hoặc nội dung không liên quan. Giao diện này còn có thể phục vụ công khai trên Internet, nên branding và bảo mật là trách nhiệm của context advertiser.

Nhiều advertiser có thể phát nhiều event mang cùng mã báo. Chúng là những quyết định riêng, không phải nhiều bản sao của một entity. Service có thể chỉ hỏi những advertiser có hợp đồng hoặc doanh thu đủ quan trọng để cần duyệt. Nó ghép kết quả theo từng quảng cáo; quy trình chỉ tiến tiếp khi mọi advertiser được hỏi đã phản hồi hoặc đã hết thời hạn. Summary gửi lại editor có thể giữ lịch sử và trạng thái hiện tại như waiting, approved, rejected hoặc timed out, cùng trang, quảng cáo, advertiser và nhận xét liên quan. Trong ví dụ này, các stream cung cấp đủ dữ kiện để dựng lại trạng thái duyệt nên không cần một external state store riêng; nếu chọn lưu thêm projection, team phải coi nó là dữ liệu suy ra từ lịch sử event.

Editor vẫn sở hữu bố cục, luồng bài và quyết định biên tập cuối cùng. Editor có thể từ chối bản báo trước, trong hoặc sau lượt advertiser review. Tách hai service giúp editor nhận kết quả tổng hợp thay vì tự quản danh sách advertiser và từng phản hồi; đồng thời advertiser không có quyền thay editor quyết định toàn bộ số báo.

Chuỗi event cho ta dấu vết để trả lời: version nào đã gửi, ai từ chối, quảng cáo nào cần sửa, nhận xét nào được ghi và bản nào vượt qua từng cổng. Mã báo cùng version nối các event thuộc một bản phát hành; mỗi event vẫn cần danh tính riêng. Đừng gộp “đã tạo bản candidate”, “editor đã duyệt” và “mọi phản hồi quảng cáo đã hoàn tất” thành một status, vì chúng biểu thị các quyết định và chủ sở hữu khác nhau.

## 23. Microfrontend thay đổi cách ghép đội và sản phẩm ở frontend

Có ba cách tổ chức thường gặp:

| Cách tổ chức | Frontend và backend được ghép ra sao? | Hệ quả |
| --- | --- | --- |
| Backend đơn khối | Một nhóm backend lớn và nhóm frontend riêng nói chuyện qua API | Dễ quen thuộc, nhưng một tính năng có thể cần phối hợp qua nhiều nhóm |
| Backend microservice với tầng aggregation | Nhiều service độc lập cung cấp API/event lên một frontend chung | Backend tách hơn, nhưng tầng ghép dễ thành nơi mọi nhóm đẩy business logic vào |
| Microfrontend | Giao diện được chia theo chức năng kinh doanh, mỗi phần có backend hỗ trợ | Nhóm có thể sở hữu một phần từ giao diện tới xử lý, nhưng phải ghép trải nghiệm tổng thể |

Microfrontend căn chỉnh ownership frontend với bounded context và nhu cầu sản phẩm. Nó không yêu cầu mọi thành phần phải dùng cùng framework hay cùng nhịp phát hành; nhóm có thể chọn codebase, ngôn ngữ và cách triển khai phù hợp với phần việc của mình. Tầng ghép có nhiệm vụ kết hợp phần giao diện; logic nghiệp vụ tìm kiếm vẫn thuộc Search, đánh giá vẫn thuộc Reviews.

## 24. Ghép theo business context giúp thêm hoặc bỏ sản phẩm riêng

Một microfrontend có thể được thêm vào trải nghiệm hiện có mà không làm ứng dụng monolith phình ra. Backend của nó tiêu thụ đúng stream cần thiết, dựng state phù hợp và áp dụng logic của sản phẩm đó. Vì phạm vi gắn với business requirement, nhóm có thể thử một tính năng mới, quan sát kết quả rồi dừng mà không phải nhồi logic của nó vào mọi service khác.

Đây là lợi ích khi ranh giới thực sự theo trách nhiệm. Nếu tầng aggregation bắt đầu chứa quy tắc của Search, Reviews và Profile, nó trở lại thành một monolith logic dù code đã chia thành nhiều service. Khi mọi nhóm cùng dùng nhưng không nhóm nào chịu trách nhiệm cho tầng này, những thay đổi nhỏ dễ tích tụ thành một điểm nghẽn chung. Việc đặt tên microfrontend không tự tạo quyền sở hữu; hợp đồng và team chịu trách nhiệm mới làm điều đó.

## 25. Microfrontend có chi phí về tính nhất quán và vận hành

Nhiều nhóm tự làm giao diện có thể tạo màu sắc hoặc thao tác không nhất quán. Style guide và thư viện component chung giúp giữ trải nghiệm đồng nhất, nhưng cần có người quản lý, quy trình đóng góp và phối hợp khi sửa. Component dùng chung nên tránh nhúng business logic của một bounded context, nếu không nhóm khác phải phụ thuộc vào quy tắc không thuộc trách nhiệm của họ.

Một thay đổi lớn trong UI library có thể buộc nhiều frontend build, kiểm thử và deploy lại. Các microfrontend cũng có thể lặp một phần code và thừa hưởng chi phí vận hành, quan sát và triển khai của microservice. Chúng có thể tải với tốc độ khác nhau hoặc không tải được. Giao diện tổng hợp cần chỉ ra phần nào đang chờ, phần nào lỗi và phần nào vẫn dùng được; không nên để một widget chậm khiến toàn trang có vẻ mất phản hồi. Sự độc lập của nhóm đổi lại làm tăng số điểm cần quan sát và vận hành.

## 26. Ví dụ: tách tìm kiếm trải nghiệm khỏi phần đánh giá

Phiên bản đầu phục vụ trải nghiệm và review bằng một service cùng một giao diện. Kho key/value đáp ứng các lượt đọc cơ bản nhưng chưa tìm được địa điểm gần người dùng. Khi sản phẩm cần tìm kiếm theo vị trí, Search cần cách lưu và truy vấn phù hợp hơn. Reviews có trách nhiệm riêng nên cũng có thể được tách thành context của nó.

Figure 13-16 cho thấy giao diện sau khi tách. Product shell bao quanh Search và Reviews, đồng thời giữ logic cần thiết để ghép hai service thành một trang; nó không chứa luật nghiệp vụ riêng của chúng. Người dùng nhập địa chỉ, Search đổi địa chỉ thành tọa độ vĩ độ/kinh độ rồi tính khoảng cách tới các trải nghiệm lân cận. Reviews vẫn phụ trách nội dung đánh giá như trước, nhưng không còn phụ thuộc vào Search.

Figure 13-17 cho thấy thay đổi ở backend. Phiên bản đầu có một service tìm kiếm trải nghiệm và review cùng một kho key/value. Phiên bản sau tách Search và Reviews thành hai service với kho riêng; Search dùng kho geo-document hỗ trợ cả tìm kiếm toàn văn lẫn truy vấn theo vị trí. Cả hai phiên bản vẫn tiêu thụ cùng các stream trải nghiệm, hồ sơ người dùng và review. Review được phát thành event trước, rồi service đọc event đó để cập nhật kho của mình. Vì vậy, nhóm có thể tách Reviews thành microservice mà không phải đồng bộ dữ liệu review từ kho nội bộ cũ sang kho mới. Nếu dữ liệu review chỉ tồn tại bên trong kho của phiên bản đầu, việc tách service sẽ cần thêm một kế hoạch trích xuất và chuyển dữ liệu sang stream để lưu trữ lâu dài.

Các event stream giữ dữ liệu nghiệp vụ cốt lõi bên ngoài cách triển khai của từng service. Chừng nào stream vẫn cung cấp đủ dữ liệu, nhóm có thể dựng lại state vào một kho phù hợp hơn mà không phải chuyển state giữa các implementation. Search cũng có thể tiêu thụ stream hồ sơ để cá nhân hóa kết quả; nhìn vào input stream sẽ thấy bounded context nào đang dùng loại dữ liệu nào. Đây là điều khó làm rõ trong monolith nếu database đồng thời trở thành kênh giao tiếp giữa các phần. Tuy vậy, stream chỉ hỗ trợ được những cách dùng mà schema và mức chi tiết của event cho phép. Ví dụ này phân biệt rõ ba trách nhiệm: Search sở hữu truy vấn theo vị trí, Reviews sở hữu đánh giá, còn product shell kết hợp chúng thành trải nghiệm cho người dùng.

## 27. Tự kiểm tra: API trả 200 nhưng projection còn cũ

Một client vừa gửi yêu cầu tạo job. GET status trả 200 nhưng version của read model chưa đạt version mà lệnh vừa được chấp nhận. Ta nên kết luận gì?

Không nên kết luận job đã thất bại hoặc đã hoàn tất chỉ từ 200. Trước hết, hợp đồng phải chỉ rõ status resource phản ánh owner hay projection, version/as-of hiện tại, và ngưỡng nào client cần thấy. Nếu client chỉ cần biết job đã được nhận, trạng thái accepted là đủ. Nếu màn hình cần read-your-writes tới version mới, API có thể chờ trong giới hạn rồi trả representation đạt ngưỡng, báo projection chưa bắt kịp theo hợp đồng, hoặc chuyển truy vấn sang owner. Chọn cách nào cũng phải đặt timeout và không hứa snapshot toàn hệ thống nếu hệ thống không cung cấp nó.

## Tóm lại: lời gọi đồng bộ ở biên, event kết nối các bước phía sau

Các hệ thống bên ngoài thường bắt đầu bằng request-response, dù người hay máy gửi yêu cầu. Khi cấu trúc dữ liệu máy gửi đã biết trước, service có thể tiếp nhận qua API rồi phát dữ liệu thành event để các bước sau xử lý. Với API của bên thứ ba, service phải phân tích response và chuyển nó sang schema nội bộ; thay đổi từ đối tác vì thế có thể làm luồng tích hợp dễ vỡ. Event tiếp tục kết nối các bước xử lý phía sau. Nếu thao tác do người dùng khởi tạo chạy bất đồng bộ, giao diện cần cho họ biết việc đã được nhận, đang xử lý hay đã xong.

Microfrontend mở rộng cách chia capability tới giao diện: backend dựng state từ event và entity cần cho nghiệp vụ, còn frontend ghép các phần giao diện theo nhu cầu sản phẩm. Khi dữ liệu nghiệp vụ được giữ trong stream đủ chi tiết, service có thể đổi kho hoặc tách riêng mà không phải ghép chúng trở lại qua một database nội bộ chung. Đổi lại, đội ngũ phải quản lý hợp đồng event, quyền sở hữu component, độ nhất quán giao diện, hiệu năng và lỗi của từng phần.

Không phải request nào cũng cần thành event, không phải stream nào cũng nên được biến thành API, và không phải microfrontend nào cũng làm hệ thống đơn giản hơn. Hãy chọn ranh giới theo loại phản hồi người gọi cần, fact nào cần chia sẻ, ai sở hữu quyết định, stream có đủ dữ liệu để dựng state hay không, và chi phí vận hành nào đội ngũ có thể chịu.

## Nguồn đọc và phạm vi

- *Building Event-Driven Microservices*, chương 13, PDF pp.229–256: external events, tích hợp API bên thứ ba, phục vụ state, request trong workflow, giao diện bất đồng bộ, quy trình duyệt và microfrontend.
- *Designing Data-Intensive Applications*, 2nd edition, chương 13, PDF pp.576–584 và phần tổng kết p.603: dịch vụ stream so với request-response, read/write path, state ở client, push thay đổi, read request dạng event và truy vấn nhiều shard. Các phần về replay và correctness được dẫn sang W186/W198.
- [RFC 9110 §6.4.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-6.4.1) và [§15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3): representation của GET và ý nghĩa 202 Accepted. Đọc các mục liên quan, không tuyên bố đã audit toàn bộ HTTP.
- [WHATWG HTML Living Standard, §9.2 và §9.2.4](https://html.spec.whatwg.org/multipage/server-sent-events.html#last-event-id): SSE và Last-Event-ID khi reconnect; server vẫn phải định nghĩa cách lưu và phát lại event.

