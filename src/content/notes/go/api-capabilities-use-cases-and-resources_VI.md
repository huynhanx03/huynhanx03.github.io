---
title: "Từ nhu cầu người dùng tới khả năng API"
category: "Go"
tags: ["golang", "api-design", "use-cases", "resources", "backend"]
description: "Đi từ vấn đề của người dùng qua use case, đầu vào, kết quả và nhánh lỗi để thiết kế capability, operation và resource có ranh giới ổn định."
updated: 2026-11-27
translationKey: "go/api-capabilities-use-cases-and-resources"
---

Một cửa hàng muốn khách có thể đặt hàng và theo dõi đơn. Nếu bắt đầu bằng câu hỏi “ta cần endpoint nào?”, nhóm phát triển dễ lấy tên bảng trong database, màn hình trên ứng dụng hoặc cách chia service làm API. Nhưng khách hàng không quan tâm cửa hàng lưu dữ liệu thành mấy bảng. Họ muốn đặt được món còn bán, biết đơn đã được nhận chưa và hủy đơn khi còn có thể.

Thiết kế API bắt đầu từ khoảng cách giữa điều người dùng cần làm và điều hệ thống hiện cho phép họ làm. Ta xác định ai sẽ dùng API, lần theo use case từ đầu đến cuối, tìm dữ liệu đầu vào và kết quả, rồi mới gom các bước thành những thao tác có ý nghĩa. Từ đó mới chọn các khái niệm nghiệp vụ làm resource và quyết định API nên có phạm vi ra sao.

Trong bài này, API là giao diện mà một chương trình khác gọi qua mạng. Ứng dụng di động, website, đối tác và một service nội bộ đều có thể là consumer; người đặt hàng mới là người dùng cuối. Hai vai trò ấy có liên quan nhưng không giống nhau.

Một **capability** là điều API cho consumer có thể làm để đạt mục tiêu. **Use case** kể mục tiêu đó trong một tình huống; **operation** là thao tác cụ thể consumer gọi; **resource** là khái niệm nghiệp vụ mà các thao tác làm việc cùng. Một capability có thể cần nhiều operation, còn một operation có thể hỗ trợ nhiều use case gần nhau.

Một API cũng có thể trở thành khối ghép cho sản phẩm khác: consumer kết hợp capability do nhiều provider cung cấp mà không cần sao chép code hay biết từng hệ thống cài đặt bên trong ra sao. Vì vậy, contract phải diễn tả capability bằng ngôn ngữ mà người tích hợp hiểu và kết hợp được. Đây là thêm một lý do để bắt đầu từ công việc của consumer thay vì biến cấu trúc nội bộ thành API.

### Web API nối những chương trình nào?

Provider dùng API để mở một số thao tác cho chương trình khác gọi từ xa qua mạng. Consumer gửi request mô tả việc cần làm cùng dữ liệu cần thiết; provider xử lý rồi trả response cho biết kết quả. Cùng một API có thể phục vụ nhiều ứng dụng, và một ứng dụng vừa có thể cung cấp API vừa gọi API của hệ thống khác. Consumer cũng không nhất thiết có người dùng cuối: một dịch vụ giám sát có thể tự gọi API định kỳ để kiểm tra hệ thống.

API là ranh giới nhìn thấy được; bên trong provider có thể dùng service, database và cách tổ chức hoàn toàn khác. Người tích hợp cần hiểu hợp đồng, không cần biết bếp phía sau vận hành thế nào. REST, SOAP, GraphQL và gRPC đều có thể dùng HTTP nhưng dùng nó theo những cách khác nhau. Sách chọn REST để giải thích sâu; các nguyên tắc thiết kế về nhu cầu, tính dễ dùng, bảo mật và khả năng thay đổi có thể chuyển sang kiểu API khác, còn cách biểu diễn phải theo đúng ngữ nghĩa của kiểu đó.

### Từ thư viện dùng chung đến web API

Lời nói đầu phác họa một lịch sử rút gọn để giải thích vì sao khả năng liên thông trở thành mục tiêu của API:

- **Thư viện trong một chương trình:** chương trình gọi lại hàm chuẩn mà không cần biết phần cài đặt bên trong. API đã giúp tái sử dụng chức năng trước khi giao diện ấy đi qua mạng.
- **Gọi thủ tục qua mạng:** khi máy tính kết nối với nhau, remote procedure call (RPC) cho phép một chương trình gọi chức năng ở máy khác. Phần mềm trung gian đăng ký và điều phối dịch vụ từ xa. Cách gọi có thể trông như lời gọi hàm cục bộ, nhưng mạng vẫn thêm độ trễ và lỗi; giao diện giống nhau không làm chi phí hay hành vi giống nhau.
- **Nỗ lực chuẩn hóa:** CORBA và DCOM tìm cách giúp hệ thống khác nhau gọi dịch vụ qua mạng. Sách mô tả các tích hợp thời đó thường khó quản lý vì khác biệt ngôn ngữ, stub phía client và cấu hình triển khai; tiêu chuẩn không tự làm cho hai hệ thống tương thích.
- **Web API mở hơn:** SOAP cùng XML, rồi REST thường được dùng với JSON, giúp client truy cập dịch vụ qua web theo quy ước phổ biến hơn và ít phụ thuộc vào một ngôn ngữ client cụ thể. Sách nêu Amazon Affiliate API (2002), Flickr (2004), Google Maps API (2005) và Yahoo! Pipes (2007) như các ví dụ lịch sử về dịch vụ được ghép vào sản phẩm khác.

Đây là lược sử của lời nói đầu trong ấn bản năm 2018, không phải lịch sử đầy đủ hay khuyến nghị chọn protocol hiện nay. Một lời gọi từ xa vẫn đi qua mạng, còn khả năng liên thông vẫn phụ thuộc vào hợp đồng và ngữ nghĩa mà hai phía cùng hiểu.

### Ai có thể gọi API và API được mở ở đâu?

“Private”, “partner” và “public” mô tả API được mở cho ai: một API private thường dành cho tổ chức cung cấp; API partner dành cho một số đối tác đã chọn; API public dành cho mọi bên đáp ứng điều kiện sử dụng. Public không có nghĩa là bỏ xác thực hay cho phép mọi thao tác. Ngay cả API do một nhóm tạo ra cho chính mình cũng có consumer khác: đồng đội mới, người không tham gia thiết kế, hoặc chính nhóm đó vài tháng sau.

“Internal” và “external” đôi khi được dùng để nói về nhóm người gọi, đôi khi lại nói API nằm trên mạng nội bộ hay Internet. Đừng suy ra một điều từ điều còn lại. Khi thống nhất thiết kế, hãy ghi riêng ai được gọi, họ được làm gì và API được phơi bày ở đâu. Phân biệt này giúp nhóm xác định đúng quyền truy cập và ranh giới bảo mật thay vì cho rằng API “nội bộ” thì không cần xem xét kỹ.

### Thiết kế kém lan ra cả hai đầu hợp đồng

Hãy tưởng tượng một lò vi sóng chỉ có nút “MAG.”; muốn hâm thức ăn, người dùng phải biết magnetron là gì và tự canh thời gian nhấn–nhả nút. Giao diện ấy phản chiếu cơ chế bên trong thay vì việc người dùng muốn hoàn thành. API cũng gặp lỗi tương tự khi tên field khó đoán, dữ liệu không nhất quán hoặc operation bắt consumer gọi nhiều bước nội bộ chỉ để làm một việc quen thuộc.

Hệ quả không dừng ở việc code client khó đọc. Thiếu operation hoặc lỗi mơ hồ làm developer mất thời gian và phải tự ghép thêm logic; mỗi client có thể xử lý khác nhau, khiến kiến trúc mong manh và việc đổi hợp đồng trở nên rủi ro. Ranh giới quyền không rõ có thể để lộ dữ liệu nhạy cảm. Chẳng hạn, nếu B đọc được tin nhắn riêng của A chỉ vì đã đăng nhập, hệ thống chưa xác định hoặc kiểm tra đúng ai được xem bản ghi nào; cách tách quyền operation khỏi quyền trên object được giải thích trong [bài về xác thực, phân quyền và tenant](/vi/notes/go/api-authentication-authorization-and-tenants/). Một operation trả cả tập dữ liệu lớn thay vì chia trang có thể chậm, làm cạn bộ nhớ, tăng chi phí truyền dữ liệu và ảnh hưởng người dùng cuối. Về lâu dài, lỗi, feature bị chậm, nợ kỹ thuật và đối tác rời đi cũng tác động tới tổ chức. Vì thế, thiết kế API là một phần của trải nghiệm, an toàn và chi phí vận hành, không chỉ là cách đặt tên endpoint.

Người dùng cuối thường cảm nhận API qua ứng dụng. Một timeline tải quá nhiều dữ liệu có thể làm ứng dụng hết bộ nhớ; “Invalid request” không chỉ ra cách khắc phục; luồng gửi tin nhắn với nhiều lần gọi làm giao diện dài dòng. Đổi tên `sts` thành `status` có thể khiến client cũ lỗi. Đổi ý nghĩa hoặc đơn vị trong khi response vẫn hợp lệ còn nguy hiểm hơn: khoản $10 có thể bị hiểu thành $1,000. Partner cũng có thể dừng tích hợp khi API chậm, khó đoán hoặc không ổn định. Chất lượng hợp đồng vì vậy đi tới người dùng qua những ứng dụng và tích hợp dựa vào nó.

### Thiết kế API cần nhiều góc nhìn và bắt đầu trước khi code

Hãy thiết kế mọi API mới — dù private, partner hay public — và xem xét có chủ đích từng thay đổi trên API hiện có. Thực hiện sau khi đã quyết định API cần giải quyết vấn đề gì, nhưng trước khi đóng hợp đồng trong code. API private thường là nền móng cho API partner và public; nếu hợp đồng bên trong lộn xộn, một lớp API bên ngoài chỉ che vấn đề chứ không làm nó biến mất. Có thể xây bề mặt cho đối tác trên các capability nội bộ vững chắc. Sách kể chiến lược Amazon yêu cầu các nhóm thiết kế service interface để có thể dùng từ bên ngoài ngay từ đầu, đồng thời xem đây là lựa chọn rất tham vọng với hệ quả kiến trúc và tổ chức, không phải công thức chung.

Với API hiện có, hãy đánh giá phạm vi sửa trước khi bắt tay. Không cần làm lại tất cả trong một đợt; nếu chi phí vượt giá trị, hãy xử lý điểm yếu khi có thay đổi hữu ích và tránh để nợ thiết kế tăng thêm. Một đổi tên nhỏ có thể làm client cũ lỗi; đổi ý nghĩa mà response vẫn có vẻ hợp lệ có thể tạo lỗi khó phát hiện. Hãy kiểm tra consumer, tương thích và lộ trình chuyển đổi trước khi phát hành.

Ba vai trò cần có quanh bàn là người thiết kế API, chuyên gia nghiệp vụ (SME) và chuyên gia hệ thống CNTT. Đây là ba góc nhìn, không nhất thiết là ba người. Người thiết kế chuyển nhu cầu còn mơ hồ thành hợp đồng HTTP có thể dùng được; SME làm rõ thuật ngữ và quy trình nghiệp vụ; chuyên gia hệ thống cho biết giới hạn thật của hệ thống sẽ cung cấp API. Người thiết kế không cần biết mọi miền từ trước — họ có thể phỏng vấn SME và người hiểu hệ thống. Chẳng hạn, nhận diện video dài mười giây có thể mất hơn một phút trong khi consumer cần kết quả trong khoảng 100 ms. Một request đồng bộ không thể hứa cả hai; hợp đồng có thể khởi chạy một job, cho client đọc trạng thái, rồi cung cấp kết quả. Cách thiết kế job và theo dõi tiến độ được trình bày trong [bài về bulk operation và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/) và [bài về workflow cùng tiến độ](/vi/notes/go/api-hypermedia-workflows-and-progress/).

Những người định nghĩa nhu cầu, consumer, chuyên gia bảo mật và đồng nghiệp cũng ảnh hưởng tới thiết kế. Hãy dùng phản hồi để kiểm tra xem hợp đồng có đáp ứng kỳ vọng và bảo vệ đúng dữ liệu không; cân nhắc yêu cầu thay vì tự động chấp nhận tất cả. Làm rõ cả ngôn ngữ nghiệp vụ: nếu stakeholder dùng lẫn “chia sẻ trạng thái” và “gửi tin nhắn”, hãy hỏi status đó là gì, có phải tin nhắn riêng không và ai được xem. Quy trình vì vậy có tính lặp: thông tin mới có thể đưa nhóm quay lại làm rõ nhu cầu, điều chỉnh thiết kế rồi mới tiếp tục xây dựng và kiểm thử.

### Toàn cảnh: vòng đời và các lớp của thiết kế

Cuốn sách mô tả vòng đời theo thứ tự **Define → Design → Develop → Test → Deploy → Provide/Consume**. Design bắt đầu sau khi nhu cầu đã được xác định và trước khi API được triển khai. Đây là sơ đồ định hướng, không phải dây chuyền một chiều: phát triển, kiểm thử và sử dụng sớm có thể làm lộ câu hỏi mới để nhóm quay lại thiết kế hoặc làm rõ nhu cầu. Phạm vi cuốn sách tập trung vào Design; chiến lược kinh doanh/công nghệ, mã nguồn, kiến trúc, kiểm thử, triển khai và tài nguyên cổng developer thuộc các giai đoạn khác. Các giai đoạn ấy dùng lại artefact được tạo khi thiết kế.

Trong Design, nhóm đi từ xác định **capability** mà consumer cần, sang thiết kế programming interface, mô tả interface bằng một định dạng chuẩn, rồi bổ sung các artefact vào bộ tài liệu thiết kế. Danh sách capability và bản blueprint của API tạo thành một bộ tham chiếu để các bên cùng kiểm tra mối nối từ nhu cầu tới operation và dữ liệu. Nhóm có thể bổ sung mock hoặc chi tiết khi hiểu bài toán rõ hơn; blueprint cũng có thể hỗ trợ sinh mã ở giai đoạn Develop. Có thể hiểu sơ đồ thành bốn lớp câu hỏi bổ sung cho nhau:

1. API có làm đúng việc consumer cần không?
2. Consumer có thể hiểu, dùng và kết hợp API với hệ thống khác không?
3. Thiết kế có tính đến bối cảnh, bảo mật, hiệu quả, tương thích ngược và khả năng mở rộng không?
4. Nhóm có xem xét lựa chọn bằng lý do rõ ràng, nhận phản hồi và cải thiện thiết kế không?

Đây là các góc nhìn để cùng xem xét một thiết kế, không phải bốn giai đoạn độc lập hay một thang điểm. Bài này bắt đầu từ câu hỏi thứ nhất; các bài về HTTP, mô hình dữ liệu, bảo mật, hiệu quả, tương thích và artefact thiết kế sẽ đi sâu vào những lớp còn lại.

Tính dễ dùng và interoperability còn thể hiện ở việc các operation có nói cùng một ngôn ngữ hay không. Nếu operation “List friends” trả username nhưng “Send message” lại yêu cầu ID số nội bộ, developer phải gọi thêm API để tra cứu và chuyển đổi; hai capability khó ghép với nhau dù từng cái chạy riêng. Tên, định danh, kiểu dữ liệu và lỗi nhất quán giúp consumer hiểu hợp đồng và kết hợp các operation an toàn hơn.

Lời nói đầu cũng làm rõ phạm vi của ví dụ: sách tập trung vào REST để có thể giải thích thiết kế đủ sâu, chứ không khẳng định mọi API đều phải là REST. Những câu hỏi về nhu cầu, tính dễ dùng, bảo mật, hiệu quả và khả năng thay đổi vẫn hữu ích với API kiểu khác; còn cách biểu diễn phải tuân theo ngữ nghĩa của giao thức đó. Vì vậy, ta có thể chuyển tư duy thiết kế sang gRPC hoặc GraphQL, nhưng không bê nguyên quy tắc HTTP và resource của REST sang đó.

Phiên bản thứ hai nối các chương bằng một quy trình thiết kế, nhấn mạnh việc trao đổi với stakeholder và đặt interoperability trong trải nghiệm sử dụng. Phần tạo guideline và tự động hóa review được giải thích kỹ hơn ở bài riêng; các chủ đề này giúp thiết kế nhất quán khi nhiều người cùng làm nhiều API.

### Hộp công cụ thiết kế và trợ lý AI

Những quyết định như cách đặt tên, kiểu dữ liệu và tham số phân trang lặp lại giữa các API. Một quy trình ra quyết định rõ ràng, guideline, component có thể tái sử dụng và rule tự động tạo thành hộp công cụ thiết kế; nhóm có thể bổ sung chúng vào reference kit thay vì phải nhớ lại hoặc tự phát minh mọi quy ước. Cách làm này giúp tìm căn cứ, thống nhất lựa chọn và áp dụng guideline đều hơn.

AI có thể hỗ trợ công việc đó, nhưng sách lưu ý mô hình có thể đưa ra nội dung sai, thiếu chính xác hoặc chưa đầy đủ. Hãy hiểu nguyên tắc thiết kế trước, cung cấp bối cảnh miền nghiệp vụ và yêu cầu cần giải quyết, rồi kiểm tra đề xuất theo capability, usability, interoperability, bảo mật, hiệu quả, tương thích và khả năng thay đổi. Đầu ra AI là vật liệu để nhóm đánh giá; quyết định về hợp đồng và trách nhiệm với consumer vẫn thuộc về nhóm thiết kế. Bài về [guideline và review API](/vi/notes/go/api-guidelines-linting-and-design-reviews/) đi sâu vào cách biến quyết định lặp lại thành quy tắc có thể áp dụng.

### Chọn chiến lược API theo người dùng và mục tiêu kinh doanh

API chỉ tạo giá trị khi nó giúp một nhóm người hoàn thành việc họ cần và phù hợp với mục tiêu của tổ chức. Có công ty thu phí theo mức sử dụng hoặc thuê bao; có công ty dùng API để đối tác tích hợp dịch vụ, mở rộng nền tảng, đưa sản phẩm tới thêm khách hàng hoặc khuyến khích bên khác xây tính năng bổ sung. Một API công khai cũng kéo theo chi phí duy trì hợp đồng, tài liệu, hỗ trợ và khả năng tương thích. Vì vậy, “mở API” tự nó chưa phải lý do kinh doanh: nếu API không giúp sản phẩm hay khách hàng mục tiêu, đội ngũ có thể phải chăm sóc một nền tảng mà không ai cần.

Một quyết định liên quan là **ai sẽ dùng API trước**. Chương này mô tả ba cách sắp thứ tự; mỗi cách giúp kiểm chứng một nhóm nhu cầu trước và tạo ra một kiểu đánh đổi khác.

| Cách tiếp cận | Ví dụ trong sách | Điều có thể học được | Đánh đổi cần xem xét |
| --- | --- | --- | --- |
| Phục vụ developer nội bộ trước, rồi mở cho bên ngoài | Slack đã dùng web API nội bộ trước khi ra mắt Developer Platform. | Nhóm có thể kiểm chứng API trên một client mình hiểu rõ; API cũng giúp ứng dụng bên thứ ba kết nối với Slack. | Nhu cầu nội bộ và bên ngoài có thể tách xa nhau. Client nội bộ cần thay đổi nhanh, còn đối tác cần hợp đồng ổn định và tương thích ngược; đáp ứng cả hai trên cùng một nhịp có thể làm chậm phát triển sản phẩm. |
| Phục vụ developer bên ngoài trước, rồi dùng nội bộ | GitHub khởi đầu với API cho developer bên ngoài; về sau các client của GitHub cũng dùng API. | Thiết kế phải giải thích dữ liệu và khả năng cho người không biết cấu trúc nội bộ. API của GitHub còn giúp một số doanh nghiệp nhỏ xây công cụ developer cho khách hàng của họ. | Bên ngoài và nội bộ vẫn có thể có luồng dùng khác nhau. Với GraphQL, client chọn dữ liệu cần lấy rất linh hoạt, nhưng hiệu năng và việc tìm nguyên nhân truy vấn chậm khó đánh giá hơn khi nhiều dạng truy vấn cùng tồn tại. |
| Xem API chính là sản phẩm | Sách nêu Stripe với xử lý thanh toán và Twilio với liên lạc qua SMS, thoại, tin nhắn. | Trải nghiệm developer, contract và hoạt động kinh doanh cùng phục vụ một nhóm khách hàng; giá trị sản phẩm được cung cấp trực tiếp qua API. | Khi API là sản phẩm, contract, tài liệu, độ tin cậy và hỗ trợ trở thành một phần của sản phẩm khách hàng mua, không phải phần phụ có thể làm sau. |

Đây là ba chiến lược được dùng để suy nghĩ, không phải các nhãn loại trừ nhau. Một tổ chức có thể có API nội bộ lẫn sản phẩm API, hoặc mở dần cho đối tác. Trước khi chọn, hãy ghi rõ nhóm nào cần được phục vụ trước, công việc của họ khác nhau ở đâu, mức ổn định họ cần, ai chịu chi phí duy trì tương thích và API đóng góp gì cho sản phẩm. Khi hai nhóm có nhịp thay đổi khác nhau, đừng mặc định rằng cùng một contract và lịch phát hành sẽ vừa vặn cho cả hai.

### Một API tốt giải quyết đúng việc và dùng được trong thực tế

Một API “tốt” không được xác định chỉ bằng việc endpoint trả đúng dữ liệu. Điểm đầu tiên là nó có giải quyết một vấn đề đáng để người dùng bỏ công tích hợp hay không. Nếu dữ liệu hoặc chức năng chỉ có ở API này, developer đôi khi vẫn chấp nhận một giao diện khó; nhưng điều đó không biến sự khó dùng thành ưu điểm. Khi có lựa chọn khác, họ thường cần hiểu API làm gì, đoán được cách dùng, lấy đủ khả năng cho use case và thử nhanh trước khi đầu tư vào tích hợp.

Các chuyên gia mà sách phỏng vấn gom những phẩm chất này thành vài góc nhìn:

- **Rõ ràng:** mục đích, cách thiết kế và ngữ cảnh được thể hiện đủ để consumer dự đoán cách dùng.
- **Linh hoạt:** cùng một contract thích nghi được với các use case có thật mà không buộc người dùng đi theo một màn hình duy nhất.
- **Đủ khả năng:** API cung cấp các thao tác và kết quả cần để hoàn thành việc đã hứa; thiếu một bước thiết yếu có thể khiến client phải tự ghép thêm logic.
- **Dễ thử:** developer có thể bắt đầu, thử nghiệm và tìm hiểu API nhanh trước khi xây tích hợp hoàn chỉnh.
- **Có tài liệu và hỗ trợ phù hợp:** người dùng có đường để hiểu contract, xử lý vướng mắc và tiếp tục khi API phát triển.

Tính dễ dùng, khả năng phục vụ tải tăng và hiệu năng cũng góp phần quyết định API có dùng được hay không. Nhưng không thể tối ưu mọi khía cạnh cho mọi consumer cùng lúc. Chẳng hạn, cho phép nhiều kiểu truy vấn có thể giúp một client lấy đúng dữ liệu nó cần, đồng thời làm việc dự đoán tải khó hơn. Đội thiết kế phải biết use case nào quan trọng nhất và nói rõ những đánh đổi liên quan; các bài về HTTP, hiệu năng và hệ sinh thái developer sẽ đi sâu từng phần.

API cũng cần tồn tại qua thay đổi. Một startup chưa tìm được product–market fit có thể đổi nhanh; một doanh nghiệp lớn thường có nhịp thay đổi chậm hơn, nhưng có thể phụ thuộc vào dịch vụ của startup ấy. Khi đã có consumer xây sản phẩm dựa trên contract, thay đổi có thể làm họ phải sửa và triển khai lại client. Chương này giới thiệu vấn đề đó; bài về vòng đời và tương thích sẽ giải thích cách quản lý thay đổi cụ thể. Không có một lịch phát hành chung phù hợp cho mọi API.

Phản hồi tích cực trong sách cho thấy các lợi ích có thể nối tiếp nhau: consumer tìm được đúng operation và dữ liệu; developer đoán được cách dùng, tái sử dụng code giữa các API và ghép tích hợp nhanh hơn; nhóm sản phẩm có thể cải thiện giao diện hoặc thay một dịch vụ phía sau mà không buộc mọi client đổi hợp đồng. Hệ thống dễ kết hợp thành các phần ít phụ thuộc hơn, thời gian đưa giá trị tới consumer ngắn lại, trải nghiệm người dùng tốt hơn và tổ chức có cơ hội thu hút, giữ chân khách hàng cùng developer. Đây là kết quả của API giải quyết đúng nhu cầu và có hợp đồng dùng được; chỉ mở một endpoint không tự tạo ra chúng.

### Tự kiểm tra: hai nhóm có cần cùng một nhịp thay đổi không?

Giả sử nhóm nội bộ cần đổi API mỗi tuần để thử tính năng mới, còn một đối tác dùng contract đó trong sản phẩm trả phí và chỉ triển khai lại mỗi tháng. Ta có nên để cả hai nhóm phụ thuộc cùng một contract thay đổi theo lịch nội bộ không?

**Không nên mặc định như vậy.** Trước hết, so sánh use case và capability của hai nhóm: phần nào thật sự trùng nhau, phần nào chỉ phục vụ một bên? Sau đó làm rõ bên ngoài cần mức ổn định và thời gian chuyển đổi nào. Nếu hai nhóm dùng chung capability, đội vẫn có thể giữ ranh giới contract và quy tắc tương thích cho đối tác trong khi thử nghiệm nội bộ nhanh hơn. Nếu mục tiêu hoặc nhịp thay đổi khác hẳn, hãy cân nhắc bề mặt API hay lịch phát hành riêng. Đây là lựa chọn cần kiểm chứng với consumer và chi phí vận hành; ví dụ Slack trong sách cho thấy sự căng thẳng có thể xuất hiện, chứ không bắt buộc mọi công ty phải tách API.

## 1. Bắt đầu bằng vấn đề cần giải quyết

Trước khi đặt tên operation hay resource, hãy nói rõ API tồn tại để làm gì. Một mô tả đủ dùng thường trả lời ba câu hỏi:

1. Ai đang gặp vấn đề?
2. Họ cần đạt kết quả nào?
3. Điều gì sẽ tốt hơn nếu API hỗ trợ họ?

Ví dụ: “Khách mua hàng qua ứng dụng điện thoại thường không biết đơn đã được nhận hay chưa. Ứng dụng cần tạo đơn và đọc trạng thái mới nhất để khách chủ động theo dõi.” Mô tả này nói về một nhu cầu và kết quả. Nó chưa giả định API phải có đường dẫn, framework hay bảng dữ liệu cụ thể.

Có thể viết nhu cầu thành câu chuyện người dùng:

> Với vai trò khách hàng, tôi muốn đặt các sản phẩm đang bán để cửa hàng xử lý đơn của tôi.

> Với vai trò khách hàng, tôi muốn xem trạng thái đơn để biết việc giao hàng đang ở bước nào.

Câu chuyện này là điểm bắt đầu để thảo luận, không phải đặc tả hoàn chỉnh. Cần thống nhất “đặt hàng” nghĩa là gì, lúc nào đơn được xem là đã tạo, và consumer cần biết điều gì để tiếp tục. Nếu hai bên hiểu khác nhau, endpoint được đặt tên rất đẹp vẫn có thể thực hiện sai việc.

Đầu vào từ giai đoạn Define có thể còn rất sơ lược — chẳng hạn “mạng xã hội” — hoặc đã cụ thể hơn như “theo dõi trạng thái đơn trên ứng dụng khách hàng”. Bản mô tả dành cho partner hay API public đôi khi còn có nghiên cứu người dùng, persona hoặc use case. Hãy xem đó là bằng chứng để tiếp tục tìm hiểu, không mặc định đã đầy đủ: hỏi ai dùng, họ muốn đạt gì và còn thiếu capability nào trước khi chọn operation.

Chương 5 của *Designing Web APIs* dùng một startup lưu trữ tệp tên MyFiles để minh họa bước này. Nhóm không mở đầu bằng câu hỏi “REST hay GraphQL?” mà xác định vấn đề kinh doanh và tác động mong muốn trước. Cách đặt câu hỏi đó kéo cuộc thảo luận về cùng một điểm: khách hàng cần làm được gì với tệp đã lưu, và API thành công sẽ giúp họ hoặc doanh nghiệp ra sao? Khi chưa thống nhất câu trả lời, tranh luận về công nghệ thường chỉ phản ánh sở thích của từng người.

Sau khi API REST của MyFiles ra mắt, một nhu cầu khác xuất hiện: developer đối tác phải hỏi API liên tục để biết tệp có thay đổi không. Câu chuyện này bắt đầu từ một kết quả quan sát được — polling gây thêm request và trải nghiệm tích hợp kém — rồi mới thành mục tiêu mới: báo cho developer khi tệp được thêm, sửa hoặc xóa. Hãy ghi nhận nhu cầu mới như một use case riêng; đừng kết luận ngay rằng webhook là đúng chỉ vì nó loại bỏ polling. Bài [chọn REST, RPC, GraphQL, webhook và WebSocket](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) so sánh các cách đáp ứng luồng này.

> Với vai trò developer, tôi muốn nhận thông báo khi một tệp được thêm, thay đổi hoặc xóa để không phải liên tục polling API REST.

## 2. Xác định consumer và mục tiêu của họ

Một API thường phục vụ nhiều loại consumer. Với cửa hàng, có thể có ứng dụng khách hàng, hệ thống đối tác giao hàng và công cụ của nhân viên hỗ trợ. Họ không nhất thiết có cùng quyền, cùng dữ liệu hoặc cùng use case.

Hãy liệt kê consumer theo mục tiêu, không theo tên team hay màn hình:

| Consumer | Mục tiêu | Điều họ cần biết |
| --- | --- | --- |
| Ứng dụng của khách | Đặt hàng, xem đơn, yêu cầu hủy | Mã đơn, trạng thái, các sản phẩm đã đặt và kết quả thao tác |
| Hệ thống giao hàng | Nhận đơn đủ điều kiện giao và gửi cập nhật giao hàng | Thông tin giao cần thiết và mã đơn để liên hệ sự kiện với đơn |
| Nhân viên hỗ trợ | Tra cứu đơn và hỗ trợ khách | Thông tin cần cho việc xử lý, trong phạm vi quyền được cấp |

Hãy phân biệt người quyết định đầu tư API với người trực tiếp gọi nó. Trong ví dụ MyFiles, doanh nghiệp, khách hàng và developer hoặc đối tác tích hợp có góc nhìn khác nhau; chỉ hỏi người đặt hàng API có thể bỏ sót trải nghiệm của consumer. Trước khi thiết kế thêm, kiểm kê API và quy ước đã có, tìm khả năng nào đang được dùng nhiều, hỏi nhóm liên quan và xin phản hồi sớm từ đối tác. Mục đích không phải giữ mọi thứ cũ bằng mọi giá, mà là biết mình sắp thay đổi điều gì và ai sẽ chịu ảnh hưởng.

Đừng vội thiết kế cho mọi khả năng tưởng tượng được. Hãy ưu tiên nhu cầu gắn với mục tiêu đã thống nhất, nhưng cũng đừng bỏ qua một consumer ít dùng nếu use case của họ quan trọng, chẳng hạn nhân viên cần giải quyết đơn bị mắc kẹt. Tỷ lệ 80/20 chỉ giúp đặt ưu tiên; nó không phải lý do để bỏ những luồng quan trọng.

Trong ví dụ mua sắm online của sách, người dùng chính là khách mua hàng trên web hoặc ứng dụng; quản trị viên catalog và người dùng doanh nghiệp có thể được xem ở lượt sau. End user không trực tiếp gọi API nhưng nhu cầu của họ vẫn định hình capability mà ứng dụng cần. Hãy dùng 80/20 để chọn nhóm use case có giá trị trước, không coi con số đó là quota chính xác; SME có thể giúp chọn ví dụ quen thuộc để cả nhóm bắt đầu.

API không chỉ phục vụ thao tác nghiệp vụ. Một hệ thống có thể cần API kỹ thuật để health check hoặc kiểm tra trạng thái dịch vụ; monitoring system khi đó là consumer có mục tiêu riêng. Dù endpoint gọi là “technical”, nhóm vẫn cần làm rõ ai gọi, họ cần biết điều gì và dữ liệu nào được phép lộ ra. Nguyên tắc thiết kế capability áp dụng cho API kiểu này như với API phục vụ khách hàng.

Một yêu cầu như “tạo API cho mạng xã hội” vẫn chưa cho biết có kiểm duyệt nội dung hay không. Yêu cầu “trả toàn bộ dữ liệu người dùng, bài đăng và tin nhắn riêng” lại gom nhiều loại dữ liệu không liên quan; response lớn còn có thể gây vấn đề hiệu năng. Hãy hỏi thêm về mục tiêu, loại dữ liệu và các giới hạn trước khi coi đó là đầu vào đủ rõ.

## 3. Lần theo một use case từ đầu đến cuối

Use case mô tả mục tiêu của một consumer trong một tình huống. Operation là hành động cụ thể mà API sẽ cho consumer gọi; resource là khái niệm nghiệp vụ mà API biểu diễn. Chúng liên quan với nhau, nhưng không phải ba tên gọi cho cùng một thứ.

Hãy phân rã use case “khách đặt đơn” thành các bước trước khi quyết định API:

| Bước trong câu chuyện | Ai cần làm? | Dữ liệu hoặc kết quả có ý nghĩa |
| --- | --- | --- |
| Chọn sản phẩm và số lượng | Khách qua ứng dụng | Mã sản phẩm, số lượng; ứng dụng cần biết sản phẩm có thể đặt hay không |
| Gửi yêu cầu đặt đơn | Ứng dụng khách hàng | Danh sách sản phẩm, số lượng và thông tin cần thiết để xử lý đơn |
| Cửa hàng kiểm tra và ghi nhận đơn | Hệ thống cửa hàng | Kết quả nghiệp vụ; nếu thành công, đơn có một mã và trạng thái ban đầu |
| Hiển thị xác nhận | Ứng dụng khách hàng | Mã đơn và trạng thái đủ để khách biết yêu cầu đã được nhận |

Bảng này chưa nói bước kiểm tra được triển khai ở service nào, truy vấn mấy bảng hay chạy trên bao nhiêu máy. Nó làm rõ công việc và kết quả mà consumer cần. Sau đó, nhóm nghiệp vụ có thể bổ sung điều kiện cụ thể: giá được chốt lúc nào, sản phẩm hết hàng thì sao, và đơn được xem là đã tạo ở thời điểm nào.

Một use case có thể cần nhiều bước nội bộ nhưng chỉ cần một thao tác từ phía consumer. Ứng dụng không nên phải tự gọi từng phần để đọc tồn kho, tính lại giá, tạo bản ghi đơn rồi nối kết quả, nếu những bước đó là một quy tắc nghiệp vụ cần được cửa hàng giữ nhất quán. API nên cho consumer khả năng hoàn thành mục tiêu; hệ thống bên trong chịu trách nhiệm phối hợp việc của mình.

Canvas mua sắm trong sách bắt đầu với use case **Buy products**: khách thêm sản phẩm vào giỏ rồi checkout. Một use case khác như **Manage delivery preferences** được ghi riêng. Ở lượt đầu, hãy giữ mô tả bước theo cách người tham gia nghiệp vụ kể lại; chưa đổi mỗi bước thành tên operation chung trước khi hiểu đủ luồng.

Ở bước này hãy mô tả capability bằng ngôn ngữ mà SME và consumer cùng hiểu, rồi mới bàn xem nó sẽ thành `POST /orders` hay một hình dạng interface khác. Một lò vi sóng có thể dùng núm xoay hoặc màn hình cảm ứng nhưng vẫn hỗ trợ cùng việc hâm thức ăn; tương tự, một capability không nên bị nhầm với cách biểu diễn nó trong một API cụ thể.

### Ghi use case vào API Capabilities Canvas

API Capabilities Canvas giúp nhóm nhìn cùng một luồng trước khi chọn cách biểu diễn bằng HTTP. Hãy ghi từ nhu cầu đã xác định ở bước Define, rồi điền bảy cột theo câu hỏi sau:

| Cột | Câu hỏi cần trả lời |
| --- | --- |
| **USER** | Ai dùng API trong luồng này: người cuối, ứng dụng, developer hay hệ thống khác? |
| **USE CASE** | Người đó muốn hoàn thành việc gì? |
| **STEP** | Để đạt mục tiêu, luồng đi qua những bước nào? |
| **INPUT** | Mỗi bước cần dữ liệu gì, dữ liệu đến từ đâu? |
| **SUCCESS** | Khi bước hoặc use case thành công, consumer cần nhận kết quả nào? |
| **FAILURE** | Điều gì có thể khiến bước không hoàn tất, và luồng sẽ tiếp tục ra sao? |
| **OPERATION** | Consumer cần gọi capability nào? Điền sau khi hiểu các bước, không chép nguyên từng bước thành operation. |

Đi theo **hai lượt**. Lượt đầu chỉ vẽ đường thông thường: liệt kê user và use case, chia use case thành bước, ghi input cùng kết quả thành công. Truy ngược nguồn của input và nơi sử dụng kết quả để phát hiện bước còn thiếu. Chỉ sau khi đường này rõ, lượt hai mới thêm nhánh thay thế, nguyên nhân thất bại, cách xử lý và user hoặc use case phụ. Thứ tự này giúp nhóm không để các tình huống ngoại lệ che khuất mục tiêu chính, nhưng vẫn kiểm tra chúng trước khi chốt phạm vi.

Brainstorm “nếu như” giúp mở rộng góc nhìn, nhưng cố giải quyết mọi giả định trước khi thử một luồng cụ thể dễ làm thiết kế đi chệch mục tiêu. Hãy chọn một workflow quan trọng, kiểm tra developer có thể hoàn tất nó qua API không, rồi mở rộng theo phản hồi và những nhánh đã xác nhận. Mục tiêu là giúp API làm tốt một việc có giá trị và nói rõ phạm vi của nó.

Có thể dùng bảng trắng vật lý hoặc online để cùng sửa Canvas. Bảng tính giúp lọc theo user/use case; pivot table có thể gom operation và cho thấy ai đang dùng chúng, còn sơ đồ luồng làm rõ nhánh, vòng lặp và chỗ nhiều bước hội tụ. Với quy trình phức tạp, công cụ diagram-as-code như PlantUML hoặc Mermaid giúp sửa sơ đồ luồng dễ hơn. Công cụ chỉ hỗ trợ suy luận: chúng không quyết định thay nhóm bước nào là operation. Khi so sánh hai bước, hãy đối chiếu mô tả, input và kết quả thành công; nếu chúng diễn tả cùng một ý định với dữ liệu khác nhau thì có thể là một operation linh hoạt, còn quy tắc nghiệp vụ khác nhau cần giữ tách biệt. Canvas cũng dùng được khi tạo API mới lẫn khi sửa API đã có; thay đổi API cũ cần thận trọng vì consumer có thể bị ảnh hưởng.

## 4. Lần theo nguồn của đầu vào và nơi dùng kết quả

Với mỗi bước, hỏi dữ liệu đến từ đâu và kết quả sẽ được ai dùng. Câu hỏi này giúp tìm ra phần còn thiếu trong use case.

Giả sử bước “gửi yêu cầu đặt đơn” cần mã sản phẩm. Mã ấy đến từ danh sách sản phẩm mà ứng dụng đọc trước đó hay do khách nhập? Sau khi hệ thống trả mã đơn, ứng dụng lưu nó để theo dõi, hay một dịch vụ khác cần nó để tiếp tục xử lý? Nếu chưa biết nguồn dữ liệu hoặc nơi dùng kết quả, có thể ta đang thiếu một use case như “xem sản phẩm” hoặc “tra cứu đơn”.

Đây là cách rà soát phạm vi, không phải lời mời thêm operation cho mọi dữ liệu tìm được. Nếu kết quả không có consumer nào dùng, hãy hỏi vì sao API cần trả nó. Nếu một bước cần dữ liệu mà chưa có luồng nào cung cấp, hãy hỏi liệu có cần thêm capability hay giả định ban đầu đang sai. Xác nhận phát hiện mới với người hiểu quy trình trước khi mở rộng phạm vi.

Ví dụ của sách cho thấy vì sao phải lần theo cả nguồn input lẫn nơi dùng success outcome. Bước “thêm sản phẩm vào giỏ” cần sản phẩm và giỏ; sản phẩm đến từ catalog do API quản lý, còn kết quả “sản phẩm đã thêm vào giỏ” được bước checkout dùng tiếp. Khi truy nguồn, nhóm nhận ra use case **Buy products** thiếu bước tìm sản phẩm; khi xem kết quả của checkout, nhóm thấy thêm nhu cầu **Manage orders**. Lần theo bước tìm kiếm còn làm lộ consumer mới: quản trị viên cần **Fill the catalog** để khách có thể tìm thấy sản phẩm.

## 5. Xem cả đường thành công và các nhánh khác

Trước tiên hãy đi hết đường thông thường: consumer có dữ liệu hợp lệ, hệ thống xử lý được yêu cầu và trả kết quả mong đợi. Rồi quay lại từng bước và hỏi điều gì có thể khiến nó không hoàn tất.

Trong use case đặt đơn, các nhánh có thể gồm sản phẩm không còn bán, số lượng không hợp lệ, khách không được phép đặt thay người khác, hoặc hệ thống chưa thể xác nhận đơn ngay. Một số nhánh cần consumer sửa đầu vào; một số cần thông báo rằng điều kiện nghiệp vụ không đạt; một số có thể yêu cầu nhân viên hoặc hệ thống khác tiếp tục xử lý. Bài này xác định nhánh cần được thiết kế, còn biểu diễn lỗi, retry, công việc bất đồng bộ và quyền truy cập sẽ được trình bày ở các bài API chuyên biệt.

Đừng chỉ ghi “lỗi” chung chung. Với từng bước, hãy ghi nguyên nhân, ai có thể khắc phục và sau đó luồng tiếp diễn thế nào. Ví dụ, nếu sản phẩm hết hàng thì khách có thể chọn sản phẩm khác; nếu đơn đã chuyển sang giao hàng thì yêu cầu hủy có thể cần kết quả khác. Những khác biệt này ảnh hưởng đến năng lực mà API cần cung cấp.

Với luồng mua hàng, tìm không ra sản phẩm có thể do bộ lọc không khớp hoặc catalog đang trống: khách thử bộ lọc khác, hoặc quản trị viên bổ sung catalog. Chi tiết sản phẩm không tồn tại thì quay lại tìm kiếm; checkout với giỏ trống thì thêm sản phẩm; sản phẩm không còn bán thì bỏ nó khỏi giỏ. Ngược lại, yêu cầu xóa sản phẩm vốn không có trong giỏ có thể không có cách sửa tự động. Ghi cả nguyên nhân và cách khôi phục giúp phân biệt một lỗi có thể retry với tình huống cần bước nghiệp vụ mới.

Cũng hãy kiểm tra consumer phụ và use case ít gặp nhưng quan trọng: nhân viên hỗ trợ tra cứu đơn bị lỗi, hệ thống giao hàng báo giao thất bại, hay khách yêu cầu hủy. Nếu chỉ đọc câu chuyện của ứng dụng chính, thiết kế dễ quên các actor giúp quy trình hoạt động ngoài màn hình khách hàng.

“What if?” giúp tìm nhánh thay thế, chẳng hạn khách đổi ý ở checkout và muốn bỏ sản phẩm khỏi giỏ; thao tác này cần biết nội dung giỏ trước. Các câu hỏi như chưa có địa chỉ giao hàng hay giá thay đổi cũng cần được xác nhận với stakeholder. Ở lượt sau, xem lại quản trị viên catalog và người dùng doanh nghiệp, cùng các use case như cập nhật tùy chọn giao hàng hoặc nhận thông báo khi đơn gặp vấn đề. Lượt đầu chỉ tập trung vào luồng phổ biến để dễ kiểm tra, không có nghĩa các nhóm ít gặp được phép bị bỏ quên.

## 6. Một bước nghiệp vụ chưa chắc là một operation

“Tìm sản phẩm”, “đọc giá”, “kiểm tra số lượng”, “ghi đơn” có thể là các bước trong quy trình của cửa hàng. Không nên biến từng bước thành một operation chỉ vì chúng xuất hiện trong sơ đồ.

Một operation nên diễn đạt một khả năng mà consumer cần, bằng ngôn ngữ của miền nghiệp vụ. Hãy nhóm các bước khi chúng thuộc cùng mục tiêu và consumer không cần điều khiển từng bước. Tách chúng khi consumer thực sự có thể thực hiện độc lập, kết quả có ích riêng hoặc có quyền hạn khác nhau.

Với use case đặt hàng, “tạo đơn” là một khả năng mà ứng dụng cần. Kiểm tra tồn kho và tính tổng tiền có thể vẫn là các bước nội bộ của cửa hàng. Ngược lại, “xem trạng thái đơn” có mục tiêu riêng và có thể cần như một khả năng độc lập sau khi đơn được tạo.

Điều này không có nghĩa operation phải thật lớn hoặc gộp mọi thứ thành một lệnh tổng quát. Hãy thử diễn đạt từng operation bằng một động từ và đối tượng rõ ràng, rồi kiểm tra: consumer nào cần nó, use case nào cần nó, đầu vào nào hợp lý và kết quả được dùng ra sao? Nếu câu trả lời chỉ nhắc đến một truy vấn, một bảng hay một lời gọi service bên trong, có thể ta đang thiết kế theo provider thay vì theo consumer.

Ví dụ trong Canvas của sách, khách mua hàng có bước “tìm sản phẩm để mua”, còn quản trị catalog có bước “tìm sản phẩm tương tự”. Hai bước khác nhau nhưng có thể dùng chung operation tổng quát **Search for products**. Ngược lại, operation quá cụ thể như “gửi tin cho bạn bè tại Paris Olympics Games” chỉ phục vụ một tình huống; **Send a message** kết hợp với lựa chọn người nhận phù hợp linh hoạt hơn. Mục tiêu là tìm capability dùng được ở nhiều use case thật, không biến operation thành một bước nội bộ hay một kịch bản duy nhất.

Ở lượt tinh chỉnh, hãy so sánh mô tả, input và kết quả của các bước tương tự. “Xóa sản phẩm người dùng không muốn” và “bỏ sản phẩm không còn bán” có thể cùng là operation **Remove product from cart**; “tìm sản phẩm để mua” nên thành **Search for products**, không gắn chặt với một use case cụ thể. Một bước khác biệt thật sự như checkout vẫn cần operation riêng. Chỉ sau khi phân biệt rõ step với operation, hãy kiểm tra một operation có thể phục vụ nhiều use case mà vẫn giữ đúng ý nghĩa hay không.

Figures 2.14–2.15 trong sách gợi ý một cách rà có thể lặp lại: so sánh các step bằng mô tả, input và success outcome; tìm ý định thật; sau đó điền operation độc lập với step. Chẳng hạn, **Search for products** phục vụ cả khách mua hàng lẫn quản trị viên tìm sản phẩm tương tự; **Get product details** dùng ở cả bước kiểm tra sản phẩm và xác minh thông tin khi nhập catalog. Step “xem nội dung giỏ” không có step tương tự nhưng success outcome cho thấy operation **List products in cart** là cần thiết. Checkout và thêm sản phẩm vào giỏ vẫn là operation riêng. Một operation có thể xuất hiện ở nhiều step và nhiều user/use case.

## 7. Chọn phạm vi vừa đủ, không đóng khung theo một ứng dụng

API cần đủ khả năng cho các use case đã xác nhận, nhưng không nên sao chép chính xác một màn hình hoặc luồng của một client. Màn hình có thể thay đổi theo thiết kế giao diện; capability thường tồn tại lâu hơn vì gắn với một nhu cầu nghiệp vụ.

Ví dụ, thay vì tạo thao tác “gửi đơn từ màn hình checkout phiên bản 3”, hãy xác định khả năng nghiệp vụ “tạo đơn”. Ứng dụng hiện tại có thể gọi capability này sau vài màn hình; một client khác có thể gọi nó từ quy trình khác. API không cần phản chiếu cách một giao diện sắp xếp nút bấm.

Tuy nhiên, “không bám vào một UI” không có nghĩa bỏ qua cách client hoạt động. Nếu ứng dụng di động cần một luồng gọn vì giới hạn mạng, hoặc một đối tác cần dữ liệu theo chuẩn riêng, đó là constraint cần xem xét. Ta kiểm tra constraint ấy ở phạm vi API và cách tích hợp; không âm thầm đưa toàn bộ logic của riêng client vào hợp đồng chung.

Một API tốt cũng cần chọn đúng độ lớn của capability. Nếu chỉ cung cấp những thao tác quá thấp như đọc từng mẩu dữ liệu nội bộ, mỗi client phải tự ghép bước và tự giữ các quy tắc nghiệp vụ. Nếu chỉ cung cấp đúng workflow của ứng dụng hiện tại, consumer khác khó kết hợp capability đó thành cách làm mới. Hãy tạo những thao tác nền tảng có ý nghĩa trong miền nghiệp vụ để consumer ghép thành nhiều workflow, rồi kiểm tra độ trừu tượng ấy với một luồng thật hoặc phản hồi sớm từ đối tác. Đây là cách mở đường cho nhu cầu mới mà không phải thiết kế trước mọi giả định.

Hãy hỏi “vì sao?” khi ai đó yêu cầu thêm dữ liệu hoặc thao tác. Kết quả phục vụ mục tiêu nào? Ai dùng? Cần thiết ngay hay chỉ tiện cho một cách triển khai? Câu hỏi này giúp giữ API tập trung mà không bỏ sót nhu cầu thật.

Giữ phạm vi theo nhu cầu đã thống nhất ở Define. Nếu phân tích làm lộ một chủ đề mới — chẳng hạn quản trị catalog — hãy đưa lại stakeholder để xác nhận thay vì tự động thêm mọi thứ. Tương tự, nếu một bước tạo output mà không ai dùng và output ấy không phải input của bước khác, hãy xem có thể bỏ bước đó không. Cách làm lặp từng vòng giúp xác nhận phần thông thường trước rồi mới mở rộng.

“Đúng góc nhìn” cũng có nghĩa cân bằng nhu cầu của nhiều consumer. Chuyên môn về một client, business logic hoặc kiến trúc hiện có có thể khiến nhóm vô tình đưa chi tiết riêng của client vào API chung. Nếu use case có các bước li ti như những màn hình “lưu email”, “lưu tên”, “lưu địa chỉ”, hãy thử tìm capability nghiệp vụ tổng quát hơn, chẳng hạn **Create new user**. Một API bám theo đúng flow của UI sẽ khó dùng lại khi UI thay đổi hoặc có ứng dụng khác. Tương tự, client muốn API trả luôn dự báo thời tiết dựa trên địa chỉ người dùng có thể đang yêu cầu API gánh business logic riêng của họ; hãy xác định phần dữ liệu hoặc capability chung, rồi để consumer xử lý điều đặc thù nếu các consumer khác không cần nó.

## 8. Tìm resource từ khái niệm nghiệp vụ bền vững

Resource là một khái niệm mà consumer có thể nhận diện và nói đến trong miền nghiệp vụ, thường có một định danh và trạng thái hoặc vòng đời có ý nghĩa. “Đơn hàng” là ứng viên hợp lý vì nó được tạo ra, có mã, có trạng thái và có thể được theo dõi hoặc yêu cầu hủy. “Dòng trong bảng orders_v2” là chi tiết lưu trữ, không phải khái niệm người mua cần hiểu.

Một cách kiểm tra ranh giới resource là hỏi:

- Người dùng hoặc consumer có nói về khái niệm này như một vật thể riêng không?
- Nó có định danh cần được dùng lại qua nhiều thao tác không?
- Những trạng thái hoặc quan hệ của nó có ý nghĩa với use case không?
- Nó có tồn tại ổn định trong ngôn ngữ nghiệp vụ dù cách lưu trữ đổi đi không?

Với ví dụ cửa hàng, “đơn hàng” thường có định danh ổn định; “danh sách sản phẩm trong đơn” có ý nghĩa gắn với đơn; còn một bản ghi join table thường không phải resource độc lập chỉ vì database có bảng đó. “Hủy đơn” là một capability ảnh hưởng vòng đời của đơn; cách biểu diễn thành HTTP method, đường dẫn hay trạng thái cụ thể thuộc bước thiết kế giao diện mạng tiếp theo.

Resource không phải ảnh chụp của một object trong code hay một hàng trong database. Nó là cách hợp đồng giúp consumer hiểu đối tượng nghiệp vụ và các khả năng liên quan. Một resource có thể được ghép từ nhiều nguồn nội bộ; một bảng cũng có thể chứa dữ liệu của nhiều khái niệm mà consumer cần nhìn riêng.

## 9. Giữ chi tiết provider ở phía trong ranh giới

API phản ánh cách provider tổ chức dữ liệu sẽ khiến consumer phụ thuộc vào cấu trúc nội bộ. Nếu đổi tên bảng, tách service hoặc thêm cache mà phải sửa mọi client, hợp đồng có thể đã để lộ quá nhiều.

| Chi tiết bên trong | Câu hỏi thiết kế tốt hơn |
| --- | --- |
| Bảng hoặc cột database | Consumer cần khái niệm và dữ liệu nghiệp vụ nào? |
| Tên microservice hoặc module | Consumer muốn hoàn thành use case nào? |
| Các bước phối hợp nội bộ | Consumer có thật sự cần tự điều khiển từng bước không? |
| Cấu trúc một màn hình | Những capability nào có ích cho nhiều luồng sử dụng? |

Tránh để consumer phải gọi một operation cho mỗi sản phẩm chỉ vì provider chia dữ liệu theo cách đó; cách này có thể biến một use case thành nhiều lần gọi không cần thiết. Tránh yêu cầu client tự cập nhật nhiều trạng thái nội bộ nếu provider cần bảo vệ một quy tắc nghiệp vụ xuyên suốt. Các quy tắc này cần được xử lý ở phía chịu trách nhiệm về dữ liệu và nghiệp vụ.

Ví dụ, hai operation **Read CUSD** và **Read CUSA** làm lộ cách database tách customer data với customer address; ngay cả khi đổi tên thành “Read customer data” và “Read customer address”, consumer vẫn phải tự ghép thông tin. Capability **Read customer information** có thể trả khái niệm khách hàng hoàn chỉnh trong khi implementation tự aggregate dữ liệu. Tương tự, đừng buộc client lần lượt liệt kê địa chỉ, đổi địa chỉ cũ sang inactive rồi thêm địa chỉ mới; lỗi giữa các bước có thể để trạng thái dở dang hoặc làm sai tính toàn vẹn dữ liệu. Operation **Update customer's address** giữ quy tắc nghiệp vụ ở phía provider.

Ranh giới này cũng áp dụng cho kiến trúc. Nếu provider dùng một microservice tìm sản phẩm và một service khác trả giá, đừng bắt consumer tìm sản phẩm rồi gọi lấy giá cho từng món. API có thể phối hợp service bên trong và trả **Search for products with prices** trong một capability phù hợp với nhu cầu. Cách tổ chức các nhóm và cách họ trao đổi cũng có thể in dấu lên cấu trúc hệ thống và API — ý chính của Conway’s law trong sách. Vì vậy, đừng để ranh giới team hoặc microservice tự động trở thành ranh giới contract; hãy bắt đầu từ khái niệm nghiệp vụ và công việc của consumer.

Khi API lớn lên, đừng chia thành nhiều API chỉ vì tổ chức có nhiều service. Hãy xem các nhóm operation có phục vụ những mục tiêu và luồng độc lập không, consumer nào cần chúng, và các API con có cần dùng chung định danh hoặc khái niệm không. Có thể tạo các API có mục đích riêng nhưng liên kết với nhau; cũng có thể một API phục vụ nhiều use case gần nhau. Tên API nên nói rõ miền hoặc mục đích để consumer biết mình đang dùng gì, không chỉ nhắc tên project hay team nội bộ.

## 10. Đưa constraint vào thiết kế sau khi hiểu nhu cầu

Thiết kế ban đầu cần làm đúng công việc cần thiết. Sau đó mới xem các điều kiện của consumer, provider, tiêu chuẩn miền, dữ liệu, hạ tầng và tổ chức. Một constraint có thể thay đổi cách trình bày hoặc luồng API, nhưng trước tiên hãy xác nhận nó có thật và hiểu rõ tác động.

Ví dụ, một client cũ có thể không gọi được một số HTTP method; một API cung cấp file lớn phải tính đến tải và tải xuống một phần; một thao tác có thể chạy lâu hơn thời gian kết nối thông thường. Những điều này có giải pháp chuyên biệt và được bàn sâu ở các bài về HTTP, file, async job và API style. Ở giai đoạn năng lực, ta chỉ cần ghi lại constraint, người bị ảnh hưởng, lựa chọn khả thi và đánh đổi.

Đừng mặc định constraint là lệnh phải tuân theo ngay, cũng đừng bỏ qua nó vì “API nên sạch”. Hãy truy nguồn: đến từ thiết bị, hệ thống cũ, quy định, giới hạn tải hay một giả định chưa được thử? Nếu có nhiều phương án, so sánh hệ quả với nhu cầu ban đầu rồi ghi lại lý do chọn. Thiết kế API là quá trình trao đổi và chỉnh sửa; một bản phác thảo sớm giúp developer, người hiểu nghiệp vụ và các stakeholder tìm ra chỗ bất đồng trước khi hợp đồng đã nằm trong code.

MyFiles cho thấy một quyết định tốt phụ thuộc vào use case hiện tại. Tệp lưu trữ là resource có các thao tác tạo, đọc và sửa, nên nhóm chọn REST cho phiên bản đầu. RPC có thể diễn đạt những hành động chuyên biệt ngoài CRUD, nhưng bài toán lúc đó chưa cần chúng; GraphQL linh hoạt khi mỗi client cần tự chọn dữ liệu, song độ linh hoạt ấy chưa bù được độ phức tạp khi chưa có nhu cầu tương ứng. Đây là lý do của một ví dụ cụ thể, không phải bảng xếp hạng giao thức: khi mục tiêu hoặc consumer thay đổi, nhóm phải đánh giá lại.

Quyết định quyền truy cập cũng bắt đầu từ rủi ro của dữ liệu. Vì tệp có thể nhạy cảm, ví dụ chọn OAuth với access token ngắn hạn và refresh token. Nhóm cân nhắc quyền tổng quát, quyền đọc/ghi và quyền riêng cho từng thao tác; họ chọn đọc/ghi để cân bằng tính dễ hiểu với giới hạn quyền, đồng thời chưa cung cấp DELETE vì ít use case cần nhưng hậu quả xóa nhầm lớn. Có thể mở rộng hợp đồng sau khi có nhu cầu và quy trình khôi phục phù hợp. Đây là minh họa cho cách đánh đổi phạm vi và rủi ro, không phải cấu hình OAuth áp dụng cho mọi API; phần vòng đời token được giải thích ở [bài về session, token và ranh giới OAuth](/vi/notes/go/api-sessions-tokens-and-oauth-boundaries/).

Khi capability đã rõ, hãy ghi vào đặc tả ai dùng, mục tiêu, thao tác dự kiến, dữ liệu vào, kết quả, nhánh lỗi, bảo mật và constraint. OpenAPI là một cách mô tả hợp đồng HTTP để con người và công cụ có thể tìm hiểu khả năng của API mà không phải đọc mã nguồn; cách mô hình operation và schema thuộc các bài tiếp theo.

Trong bản đặc tả MyFiles, nhóm ghi cả lý do chọn REST và OAuth, đồng thời nêu rõ webhook được để sang giai đoạn sau và thao tác xóa bị loại khỏi phiên bản đầu. Việc ghi những điều chưa làm cùng lý do giúp người review kiểm tra xem giới hạn có xuất phát từ nhu cầu thật hay chỉ là giả định. Dùng tài liệu cộng tác có lịch sử phiên bản và bình luận để doanh nghiệp, consumer và developer góp ý trước khi chốt; khi đã thống nhất, bản đặc tả trở thành hợp đồng để các nhóm triển khai song song. Bài [OpenAPI và hợp đồng có thể kiểm tra](/vi/notes/go/api-openapi-design-and-reusable-schemas/) đi sâu vào cách mô tả và đối chiếu hợp đồng đó bằng OpenAPI.

Đừng đợi đến khi bản đặc tả hoàn hảo mới xin góp ý. Mỗi bản nháp là cơ hội để hỏi người hiểu nghiệp vụ và developer có thể phải xây tích hợp: use case có đúng không, phần nào còn khó hiểu, họ dự đoán điều gì sẽ xảy ra? Câu hỏi cụ thể như “Khi triển khai webhook này, bạn vướng chỗ nào?” thường giúp hơn câu “Bạn thấy API ổn không?”. Mục tiêu không phải xin ký duyệt hay buộc nhóm nhận mọi đề xuất; hãy hiểu mối lo đằng sau góp ý, mời cả phản biện mang tính xây dựng, rồi tìm phương án phù hợp với vấn đề. Vòng phản hồi ngắn trước khi viết code có thể làm lộ lỗi usability sớm và tránh sửa lại hợp đồng đã thành implementation. Giữ quy trình đủ gọn để lặp nhanh, dành thời gian cho điều người dùng cần, và điều chỉnh template cho tổ chức của mình thay vì làm theo nghi thức.

### Rà đủ bối cảnh thay vì chỉ hỏi “client có dùng được không?”

Hình 14.1 đặt **context** cùng tầng ràng buộc với security và efficiency trong vòng đời thiết kế: từ nhu cầu, qua capability và interface, tới artifact, implementation, test, deploy rồi mới cung cấp API. Nghĩa là constraint có thể xuất hiện muộn; ta cần hỏi lại khi hiểu thêm use case và khi thiết kế chuyển dần thành hợp đồng cụ thể.

| Nhóm yếu tố | Câu hỏi giúp tìm constraint thật |
| --- | --- |
| Giới hạn consumer | Client nào không hỗ trợ method, định dạng, dung lượng hoặc kiểu kết nối nào? Đây là một client hay nhiều nhóm? |
| Miền nghiệp vụ và tiêu chuẩn | Ngành, quy định, quy trình hay message standard nào bắt buộc hoặc đang được dùng? Nó giới hạn data, operation hay cả flow? |
| Cách giao tiếp | Request/response đồng bộ có đáp ứng nhu cầu không, hay cần báo sự kiện, polling hoặc một kiểu API khác? |
| Bản chất dữ liệu | Có file không? Identifier có ký tự đặc biệt hoặc chứa dữ liệu nhạy cảm không? Danh sách/query có thể làm URL quá dài không? |
| Bản chất operation | Công việc mất bao lâu? Có bước do con người xử lý, lịch bảo trì hay thời điểm nghiệp vụ ngừng hoạt động không? |
| Giới hạn implementation | Điều bị gọi là “không thể làm” đến từ ngôn ngữ, thư viện, nền tảng, kỹ năng hay chỉ là cách triển khai hiện tại? |
| Hạ tầng, tổ chức và kinh doanh | Capability phụ thuộc hệ thống, miền nghiệp vụ hoặc team nào? Hệ thống có chạy liên tục không, và ai chịu trách nhiệm khi một phần ngừng? |

Hãy giữ một câu hỏi mở suốt quá trình thiết kế: *ai bị ảnh hưởng, giới hạn được quan sát ở đâu, điều gì sẽ hỏng nếu ta bỏ qua, và bằng chứng nào xác nhận đây là constraint?* Ví dụ về ngân hàng trong sách gom nhiều nhóm lại với nhau: client cũ chỉ gửi POST/XML; tiêu chuẩn ISO 20022 định hình thông điệp; tài liệu định danh phải được tải lên; kiểm tra tự động có thể lâu hoặc cần nhân viên; hệ thống chuyển tiền có cửa sổ batch và ngày mạng liên ngân hàng nghỉ. Đây là tình huống để luyện cách rà, không phải khẳng định mọi ngân hàng đều có các giới hạn ấy.

### Xác minh nguyên nhân rồi mới đổi thiết kế

Một constraint được báo lại chưa chắc là giới hạn không thể thay đổi. Hỏi xem nó đến từ hợp đồng kỹ thuật, quy định, hạ tầng, chính sách vận hành hay một giả định cũ. Nếu một client nói không thể gửi PATCH, kiểm tra thư viện, proxy và phiên bản thật; nếu developer cho rằng Java không phân biệt được field vắng với `null`, thử xác minh bằng runtime hoặc thư viện JSON đang dùng. Sách lưu ý những hệ thống ngân hàng cũ cũng có thể tiến hóa; “client chỉ dùng POST/XML” không nên được đóng thành điều bất biến nếu chưa kiểm tra.

Điều đó không có nghĩa phải xóa mọi khác biệt. Quy trình thủ công có thể là một constraint nghiệp vụ thực: nếu một nhân viên phải duyệt hồ sơ, API không thể hứa kết quả tức thì chỉ bằng cách đổi endpoint. Hãy tìm nút thắt có thể giải quyết, nhưng giữ lại những điều kiện thật và mô tả tác động của chúng trong contract.

### Chỉ đánh đổi sau khi đã xác nhận constraint

Giả sử một capability trải qua nhiều team. Một API dùng chung có thể nhìn gọn trên sơ đồ nhưng tạo quyền sở hữu mờ và phụ thuộc phối hợp thường xuyên. Nếu các nhóm cần release và vận hành độc lập, tách API có thể là lựa chọn tốt hơn dù tổng thể kém “đẹp” hơn. Conway’s law nhắc ta rằng cấu trúc giao tiếp của tổ chức có thể in dấu lên cấu trúc hệ thống; vì vậy, hãy đánh giá cả consumer, luồng nghiệp vụ và người chịu trách nhiệm vận hành.

Khi cùng constraint lặp lại, nhóm có thể chuẩn hóa cách xử lý để mọi API nhất quán. Ví dụ `POST /search` có thể dùng cho bộ lọc nhạy cảm không nên nằm trên URL, nhưng pattern này cần có phạm vi và cách áp dụng chung trong guideline. Một ngoại lệ riêng lẻ không tự trở thành convention.

### Một số constraint thường làm thay đổi hợp đồng

- **Client không gửi được một HTTP method:** nếu chỉ một hệ thống bị hạn chế, adapter ở phía client hoặc BFF có thể giữ API chung gọn. Nếu nhiều consumer thật sự bị giới hạn, nhóm có thể cân nhắc `X-HTTP-Method-Override`, ví dụ gửi `POST` kèm header yêu cầu server áp dụng `PATCH` hoặc `DELETE`. Sách mô tả đây là một convention de facto, không phải method HTTP mới; phải xác minh gateway, proxy và server đều giữ header, ghi rõ hành vi, và không để cách này biến `PUT` thành patch hoặc làm sai semantics của operation. Chi tiết chọn method và ý nghĩa update nằm ở [bài về operation HTTP](/vi/notes/go/api-http-operations-and-representations/).
- **Consumer dùng format khác nhau:** Hình 14.2 đặt custom JSON cạnh thông điệp tài chính ISO 20022 XML. Nếu hai representation diễn đạt cùng operation và cùng nghĩa dữ liệu, contract có thể hỗ trợ cả hai: `Content-Type` cho biết format của request body, còn `Accept` cho biết format response consumer muốn nhận. Nếu chuẩn miền thực sự giới hạn capability hoặc chỉ hợp với một thị trường, cân nhắc API riêng hoặc format được chọn theo market, rồi quay lại xác nhận mục tiêu với stakeholder. Đừng chỉ đổi media type nếu hai phía không còn cùng semantics.
- **Provider có thời gian ngừng dự kiến:** nếu request chuyển tiền không thể được thực hiện trong cửa sổ batch/ngày nghỉ, trả `503 Service Unavailable` cùng `Retry-After` để mô tả thời điểm thử lại. Nếu provider có thể xác thực và nhận yêu cầu để xử lý sau, có thể trả `202 Accepted` cùng trạng thái như `DELAYED` và ngày xử lý dự kiến. `202` có nghĩa request đã được nhận chứ chưa hoàn tất; trước khi chấp nhận, xác định những kiểm tra nào đã chạy, cách tra trạng thái, và rủi ro nghiệp vụ còn lại — ví dụ số dư có thể đổi trước lúc thực thi. Xem thêm [status và outcome HTTP](/vi/notes/go/api-http-operations-and-representations/) và [lỗi, Retry-After, retry an toàn](/vi/notes/go/api-errors-and-problem-details/).
- **Identifier và query đi qua URL:** `/` có thể bị hiểu thành ranh giới path, còn `?` bắt đầu query. Ưu tiên ID công khai ổn định, dễ mang trong URI thay vì phơi ID nội bộ khó dùng; nếu cần encoding, quy định một cách encode/decode nhất quán để consumer và proxy không xử lý khác nhau. HTTP không đặt một trần URL duy nhất, nhưng browser, server và proxy có giới hạn riêng; sách cảnh báo URL dài hơn khoảng 2.000 ký tự có thể gặp vấn đề trong một số triển khai. Một danh sách dài hoặc bộ lọc nhạy cảm có thể chuyển sang `POST /search`, chia thành nhiều request, hoặc dùng một flow khác; đây là lựa chọn theo giới hạn triển khai và bảo mật, không phải mức trần chung của HTTP. [Bài về pagination và giới hạn request](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) bàn chi tiết hơn về ngân sách query.
- **Partial update bị cho là không thể triển khai:** đừng vội đổi từ `PATCH` sang `PUT` chỉ vì code hiện tại chưa phân biệt field vắng và `null`. Sách phản biện rằng ngôn ngữ hoặc thư viện JSON đều có cách giữ lại khác biệt này. Với JSON Merge Patch, field bị lược bỏ giữ nguyên, còn `null` có semantics xóa; JSON Patch biểu diễn danh sách thao tác khác; `PUT` thường thay representation theo contract. Hãy chọn format theo dữ liệu và khả năng consumer, rồi giải thích semantics cho từng field. [Bài về model JSON và patch](/vi/notes/go/api-data-models-json-and-schemas/) phân tích các trường hợp này.
- **Flow có file:** có thể upload file trực tiếp vào một resource nghiệp vụ, chẳng hạn `PUT /account-applications/{id}/documents/{type}`, rồi dùng `GET` để kiểm tra hoặc `DELETE` để gỡ tài liệu. Nếu nhiều use case cần file chung, có thể tạo file resource riêng qua `POST /files`, nhận ID, sau đó gắn ID ấy vào hồ sơ; thay file bằng upload file mới rồi cập nhật liên kết. Cả hai cách đều cần xác định ownership, replace/delete, orphan cleanup, kích thước và kiểu dữ liệu. Chúng cũng giả định hồ sơ có thể được bổ sung từng phần; nếu consumer chỉ gửi một request hoặc hệ thống không giữ được trạng thái trung gian, cần thiết kế một flow upload một lần — phần kế tiếp của sách mới phân tích các lựa chọn đó. File upload phải được quét virus/malware theo quy trình chuẩn của tổ chức; nếu chưa có, cần làm việc với nhóm security trước khi mở luồng tải lên. Xem [OpenAPI và schema](/vi/notes/go/api-openapi-design-and-reusable-schemas/) cùng [giới hạn input và tài nguyên](/vi/notes/go/api-validation-security-and-resource-budgets/) khi mô tả contract và rào tài nguyên.

### Hiệu năng bắt đầu từ use case, không chỉ từ cấu hình máy

Hình 13.2 của *The Design of Web APIs* đặt hiệu năng trong toàn bộ vòng thiết kế: tìm capability theo nhu cầu, thiết kế interface REST/OpenAPI, hoàn thiện artifact, rồi mới phát triển, kiểm thử và triển khai. Nếu một màn hình tìm sản phẩm cần gọi nhiều operation tuần tự chỉ vì list thiếu summary cần thiết, hãy xem lại data model, mục đích operation và flow trước khi chỉ tăng CPU hoặc thêm index. Bản thiết kế tốt cố gắng đạt use case với ít lượt gọi tuần tự và lượng dữ liệu vừa đủ; xem [trace phân trang và chi phí request](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để thấy ví dụ ngân hàng có số liệu.

## 11. Rà lại thiết kế trước khi chuyển sang HTTP

Trước khi chọn method hay đường dẫn, đi qua danh sách này:

- Vấn đề, consumer và kết quả mong muốn đã được nói rõ chưa?
- Use case có đường thành công, nhánh thay thế và lỗi quan trọng chưa?
- Với từng đầu vào, ta biết nguồn; với từng kết quả, ta biết ai sẽ dùng chưa?
- Ta đã phân biệt bước nội bộ với operation mà consumer thực sự cần chưa?
- Tên operation và resource có dùng ngôn ngữ nghiệp vụ thay vì tên bảng, service hoặc màn hình không?
- API có bắt client tự phối hợp việc mà provider cần giữ nhất quán không?
- Scope có bỏ sót consumer quan trọng hoặc ôm thêm việc chưa được giải thích không?
- Các constraint đã được kiểm chứng và đánh đổi đã được ghi lại chưa?

### Rà lại operation từ góc nhìn consumer

Khi capability và operation đã thành hình, hãy làm thêm một lượt rà soát trước khi chốt giao diện. Lượt đầu giúp xác định người dùng cần làm gì; lượt này kiểm tra xem họ có hiểu operation, cung cấp được input và dùng được kết quả hay không. Đánh giá tên operation, input, kết quả và thông báo lỗi cùng nhau để consumer hiểu được cả luồng sử dụng lẫn cách tìm operation.

- **Tên capability nói đúng việc người dùng muốn làm.** “Thuê một chiếc xe” gần với mục tiêu của consumer hơn “triển khai một giao dịch mới”, vốn mô tả cách hệ thống có thể vận hành bên trong.
- **Phạm vi operation khớp use case.** Nếu consumer tìm xe ở mọi cửa hàng, một operation tìm kiếm toàn cục có thể phù hợp. Nếu họ đang thao tác trong một cửa hàng đã chọn, phạm vi đó nên hiện rõ, chẳng hạn `/shops/{shopId}/cars`.
- **Input và kết quả giúp đi tiếp.** Operation tìm xe cần nhận khoảng ngày thuê mà consumer biết; kết quả nên trả đủ thông tin để so sánh. Nếu thiếu `startDate` hoặc `endDate`, lỗi nên chỉ ra field nào còn thiếu thay vì chỉ trả một thông báo chung “400”.
- **Các operation tuân theo quy ước dễ học.** Tên resource, dạng dữ liệu, hành vi HTTP và lỗi tương tự nên nhất quán với phần còn lại của API và các chuẩn mà consumer đã quen.

Thực hiện lượt này sau khi luồng chính đã rõ để hoàn thiện operation theo nhu cầu của consumer. So lại nó với mục tiêu, input và outcome ban đầu; ghi rõ constraint thật như bảo mật hay giới hạn hiệu năng nếu chúng buộc contract phải khác. Sau đó mới chốt cách biểu diễn bằng HTTP ở bài tiếp theo.

### Luyện cách áp dụng qua tình huống

Năm bài tập trong chương kiểm tra xem ta có thật sự theo người dùng, input và kết quả đến tận ranh giới API hay chỉ đổi tên các bước thành endpoint. Các hướng giải dưới đây bám theo lời giải của sách; ở bài thiết kế thực tế, vẫn cần xác nhận giả định với stakeholder.

1. **Xin nghỉ phép:** người dùng tiềm năng gồm nhân viên gửi yêu cầu; quản lý chấp thuận hoặc từ chối; HR quản lý chính sách và theo dõi ngày nghỉ; ứng dụng nghỉ phép cùng developer của nó; nhân viên tính lương cùng hệ thống payroll cần dữ liệu nghỉ để tính lương chính xác. Nên bắt đầu phân tích từ use case nhân viên xin nghỉ vì đây là chức năng cốt lõi và được dùng nhiều nhất. Nhưng luồng đó chưa thể xem là hợp lệ nếu chưa đáp ứng use case phê duyệt của quản lý; chính sách HR và dữ liệu payroll cũng không được quên.
2. **Đồng bộ CRM:** “xác minh quy trình đồng bộ dữ liệu” thường không phải việc nhân viên bán hàng cần làm. Quản trị viên hệ thống CRM có thể cần khả năng này để kiểm tra tích hợp. Hãy hỏi stakeholder xem đó có phải nhu cầu thật và API đang thiết kế có nên bao quát nó; đừng đưa một use case vào chỉ vì hệ thống phía sau có bước đồng bộ.
3. **Đặt món giao tận nơi:** lần theo từng input sẽ phát hiện bước bị thiếu: **Tìm nhà hàng** nhận bộ lọc do người dùng chọn và trả về danh sách nhà hàng; **Đọc menu** nhận nhà hàng người dùng đã chọn và trả về menu; **Thêm món vào đơn** nhận món được chọn từ menu và trả về món đã nằm trong đơn; **Thanh toán đơn** nhận đơn và trả về đơn đã được xác nhận hợp lệ. Nếu bỏ bước đọc menu thì món được chọn từ đâu? Tương tự, hãy hỏi địa chỉ giao hàng đã có sẵn chưa; nếu chưa, luồng có thể cần thêm bước chọn địa chỉ.
4. **Quản lý sự kiện:** so sánh mô tả, input và kết quả để rút ra bốn operation dùng lại được: **Tìm sự kiện** vừa kiểm tra sự kiện đã tồn tại hay chưa, vừa tìm các sự kiện phù hợp; **Tạo sự kiện** tạo sự kiện; **Thêm vé vào đơn** thêm vé và đưa vé vào đơn; **Thanh toán đơn** thu tiền và xác nhận quà tặng hợp lệ. Việc mua vé và mời/tặng vé có các bước gần nhau, nhưng kết quả khác nhau: organizer có thể áp dụng coupon khi tặng vé. Trao đổi với SME để xác nhận ý định thật, rồi hỏi tiếp ai quản lý coupon code; không tự biến giả định đó thành một API capability.
5. **Trả sách thư viện:** với use case “trả sách đã mượn”, sách đề xuất tìm khoản mượn theo mã sách, rồi cập nhật khoản mượn thành đã trả. Bản ghi khoản mượn và tài khoản người đọc đều cần được cập nhật, nhưng hệ thống thư viện làm việc thứ hai bên trong. Nếu client phải gọi riêng “cập nhật khoản mượn” rồi “xóa tham chiếu khỏi tài khoản”, hợp đồng sẽ phơi bày dữ liệu và logic provider, đồng thời có thể để hai nơi không khớp nếu chỉ một bước thành công. Consumer chỉ cần một operation cập nhật khoản mượn; provider chịu trách nhiệm cập nhật cả hai phần dữ liệu liên quan.

### Thiết kế cả bước bắt đầu và cách developer học API

Use case đúng vẫn chưa đủ nếu developer mất nhiều ngày mới gọi được request đầu tiên. Hãy giúp họ hiểu API giải quyết việc gì, tạo ứng dụng hoặc credential trong quy trình ngắn, rồi thử luồng phổ biến bằng một quick start. Tài liệu đặc tả cho biết hợp đồng; tutorial hướng dẫn một công việc cụ thể; guide giúp chuyển sang version hoặc capability mới. Sandbox hay tài liệu tương tác có thể cho phép thử request và xem response trước khi tích hợp. Figure 4-1 minh họa tài liệu tương tác Stripe thời điểm sách xuất bản, nơi developer có thể chạy ví dụ mà chưa cần đăng ký; đó là ví dụ lịch sử về giảm ma sát lúc bắt đầu, không phải cam kết rằng giao diện hiện tại vẫn như vậy. Nếu API cần OAuth hoặc đăng ký, hãy làm rõ bước cần làm và cung cấp cách thử an toàn trong môi trường phù hợp; đừng bỏ qua xác thực chỉ để demo thuận tiện.

SDK có thể giảm việc lặp lại quanh cấu hình và giao dịch mạng, nhưng không nên là nơi duy nhất người dùng hiểu được contract. Tên resource, tham số, kiểu dữ liệu, response và lỗi cần nhất quán để người dùng đoán được cách dùng mà không phải học lại từng endpoint. Sách nêu hai dạng lệch cụ thể: cùng một đối tượng lúc được gọi là `users`, lúc là `members`; cùng field `user` khi là ID, khi lại là cả object. Client khi đó phải viết nhánh riêng và SDK phải che những khác biệt do API tạo ra. Khi đổi thuật ngữ hay hình dạng đã được dùng rộng rãi, hãy cân nhắc mức độ tương thích và kế hoạch chuyển đổi thay vì chỉ chọn cái tên mới có vẻ đúng hơn.

Hãy bắt đầu từ một workflow thực tế, để developer hoặc đối tác thử nó, rồi dùng feedback để tìm phần khó hiểu trước khi nhân rộng thiết kế. Không cần giải quyết mọi tình huống giả định ngay từ đầu; nhưng phải nói rõ API hỗ trợ use case nào và phần nào nằm ngoài phạm vi. Tính nhất quán, tài liệu, cách thử, SDK và quy trình onboarding cùng quyết định developer có thể dùng capability đã thiết kế hay không.

Nếu câu trả lời còn mơ hồ, hãy quay lại use case thay vì chữa bằng cách thêm endpoint. Khi phạm vi và khái niệm đã vững, bài tiếp theo về biểu diễn operation bằng HTTP sẽ đi từ capability sang operation, resource và ngữ nghĩa HTTP.

## 12. Tự kiểm tra: đổi schema database có buộc đổi resource API không?

Không tự động. Nếu chỉ đổi cách lưu—chẳng hạn tách một bảng, đổi tên cột hoặc chuyển dữ liệu sang một storage khác—nhưng consumer vẫn cần cùng khái niệm đơn hàng và cùng ý nghĩa nghiệp vụ, API có thể giữ nguyên. Provider điều chỉnh phần ánh xạ bên trong.

API cần được xem xét khi thay đổi làm đổi ý nghĩa mà consumer dựa vào: đơn không còn có trạng thái như trước, dữ liệu trả về mất một thông tin đã cam kết, hay một thao tác không còn tạo ra kết quả như hợp đồng mô tả. Khi đó câu hỏi không chỉ là schema mới trông thế nào; ta cần xác định use case nào bị ảnh hưởng, consumer nào phụ thuộc và cách tiến hóa hợp đồng an toàn.

Đổi điều kiện: giả sử hệ thống tách thông tin giao hàng khỏi đơn hàng thành một service riêng. Điều đó tự nó không buộc consumer phải biết có service mới. Nếu mục tiêu “xem tình trạng giao đơn” vẫn giữ nguyên, API có thể tiếp tục trình bày một khái niệm nhất quán và tự ghép dữ liệu phía provider. Nếu quy trình giao hàng có vòng đời độc lập mà đối tác cần điều khiển, ta có thể cần thêm một resource hoặc capability. Quyết định đến từ use case và ý nghĩa miền nghiệp vụ, không phải sơ đồ service.

## 13. Mỗi operation cần một phạm vi dữ liệu và mục đích rõ

Hãy chọn response theo dữ liệu consumer cần cho công việc mà operation hứa sẽ làm; độ dài nên theo phạm vi đó. Nếu consumer đọc tài khoản để xem số dư, `GET /accounts/{accountId}` không tự nhiên phải trả toàn bộ giao dịch, địa chỉ của chủ tài khoản và thông tin mọi khách hàng liên quan. Những dữ liệu ấy có quan hệ với tài khoản nhưng có thể có mục đích và vòng đời riêng.

Khi consumer cần tìm, lọc hoặc phân trang lịch sử, hãy để lịch sử giao dịch là một collection có thể gọi riêng, chẳng hạn `GET /accounts/{accountId}/transactions`. Ngược lại, một màn hình tổng quan thật sự cần số dư cùng vài giao dịch mới nhất có thể xứng đáng với một operation tổng hợp như `GET /account-overviews/{accountId}`. Hợp đồng cần nói rõ đây là bản tổng quan có giới hạn, không khiến consumer tưởng rằng nó là toàn bộ lịch sử giao dịch. Ranh giới dữ liệu bắt nguồn từ công việc của consumer và cách họ dùng kết quả; số bảng database chỉ là chi tiết provider.

Mục đích cũng giúp phân biệt cập nhật dữ liệu với một hành động có vòng đời. Đổi tên hiển thị có thể là sửa một thuộc tính của khách hàng; đóng tài khoản có thể cần kiểm tra số dư, ngăn giao dịch mới và lưu lại sự kiện. Nếu chỉ cho phép gửi `status: "closed"` qua một operation cập nhật tổng quát, API có thể che mất những quy tắc và kết quả mà consumer cần hiểu. Có thể biểu diễn việc đóng bằng một operation hành động hoặc một resource yêu cầu đóng; `DELETE` cũng có thể phù hợp nếu ý nghĩa thật sự là xóa. Path phù hợp phụ thuộc vòng đời và kết quả trong miền nghiệp vụ; hãy chọn cách mô tả đúng hai điều đó.

Tính nhất quán giúp consumer học một lần rồi áp dụng ở các operation cùng loại. Dùng cùng định danh cho cùng một khái niệm khách hàng; dùng cùng tên và kiểu query cho collection tương tự; trả cùng loại metadata phân trang và cùng cấu trúc lỗi khi ngữ nghĩa giống nhau. Summary, chi tiết và lịch sử phục vụ những nhu cầu khác nhau nên có thể có các field khác nhau; hãy giữ cùng quy tắc ở những nơi semantics giống nhau. Hãy gắn mỗi khác biệt với use case hoặc ranh giới nghiệp vụ cụ thể, rồi xác nhận các operation được chuẩn hóa thật sự cùng mục đích.

## 14. Chọn ranh giới API sau khi hiểu operation

Đừng quyết định số lượng API chỉ từ sơ đồ service, sơ đồ phòng ban hoặc tên ứng dụng. Trước tiên hãy làm rõ resource, operation và luồng người dùng cần đi qua; sau đó mới hỏi operation nào tạo thành một nhóm có mục đích riêng. Khi các luồng còn chưa rõ, quyết định chia nhỏ quá sớm dễ gom nhầm những operation cần phối hợp hoặc tách rời những thứ người dùng xem là một công việc.

Một cách làm hữu ích là cùng chuyên gia nghiệp vụ lập bản đồ các operation flow rồi tìm những tập có thể được dùng độc lập. Trong ví dụ ngân hàng, **Account Information** có thể đọc hoặc tìm tài khoản, chủ tài khoản và giao dịch; **Money Transfer** có thể quản lý người nhận, tài khoản nguồn và đích hợp lệ, rồi tạo, sửa hoặc hủy lệnh chuyển; **Account Application** có thể khởi tạo, cập nhật và xác nhận hồ sơ mở tài khoản. Đây là các nhóm được nhận ra từ mục tiêu và luồng thao tác, không phải vì chúng nằm ở ba service hoặc ba team khác nhau.

“Độc lập” không có nghĩa các API không được liên hệ. Luồng chuyển tiền vẫn có thể nhận IBAN hoặc định danh tài khoản do API tài khoản cấp. Consumer giữ định danh đó rồi dùng nó ở API khác; bên chuyển tiền không cần biết tài khoản được tìm thấy ở màn hình, API hay hệ thống nào. Định danh chung tạo điểm nối ổn định giữa các hợp đồng mà không bắt chúng dùng chung một endpoint, một schema nội bộ hay một nhịp phát hành. Khi các khái niệm gần giống nhau xuất hiện ở nhiều miền, cần thống nhất ý nghĩa và quy tắc của định danh; không nên mặc định mọi field phải có cùng cấu trúc chỉ vì tên giống nhau.

Đây cũng là lý do một miền có thể có các bounded context với mô hình nhỏ, phù hợp từng mục đích. Hai context có thể cùng nói về “tài khoản” nhưng dùng nó cho những công việc khác nhau; hợp đồng nên cho thấy phần ý nghĩa consumer cần và cách nối hai luồng, thay vì phơi toàn bộ mô hình tổ chức bên trong. Mô hình ngành như ACORD trong bảo hiểm, BIAN trong ngân hàng hoặc ARTS trong bán lẻ có thể giúp nhóm tìm ngôn ngữ và khái niệm đã được chuẩn hóa. Tuy vậy, mô hình đúng với một tổ chức lớn chưa chắc là cách dễ hiểu nhất cho API công khai hoặc cho một consumer cụ thể. Hãy dùng nó làm điểm tham khảo rồi kiểm chứng với use case, người dùng và chuyên gia miền.

Nếu chưa biết nên chia ở đâu, bắt đầu với một API có tên và mục đích đủ rộng là lựa chọn hợp lý; sau khi operation flow và nhu cầu người dùng rõ hơn, có thể tách ra. Cái giá thường thấy là consumer cần đổi cấu hình, base path hoặc một phần mã gọi API, nên hãy xem đây là trade-off cần dự liệu chứ không phải thay đổi miễn phí. Ngược lại, một implementation duy nhất có thể phục vụ nhiều API với ranh giới, tên và quyền truy cập khác nhau. Số API công khai không bắt buộc phải bằng số chương trình chạy bên trong.

Trước khi chốt, hãy viết một câu mô tả việc mỗi API giúp consumer hoàn thành, liệt kê các luồng chính và đánh dấu định danh hoặc khái niệm phải nối sang API khác. Nếu hai nhóm có mục đích khác nhau nhưng một use case thường xuyên đi qua cả hai, hãy giải thích điểm nối và xem consumer cần điều phối đến mức nào. Nếu tên một API hứa phạm vi rộng hơn operation thực tế — chẳng hạn “Banking API” nhưng chỉ đọc được thông tin tài khoản — hãy thu hẹp tên hoặc xem lại phạm vi. Phần tiếp theo về tên, base path và khám phá API lúc chạy nằm trong [bài về tài liệu và trải nghiệm developer](/vi/notes/go/api-documentation-sdk-and-developer-experience/).

### Luyện tập: tìm ranh giới trong hệ thống đại học

Bài 11.1 liệt kê operation cho khóa học, ghi danh, sinh viên, kỳ thi, điểm và ngày nghỉ nhân viên. Đừng gom cả danh sách thành một API chỉ vì các operation thuộc cùng một trường đại học. Một cách phân nhóm để bắt đầu trao đổi với chuyên gia miền là:

- **Course management:** tìm, tạo, đọc, cập nhật và hủy khóa học.
- **Enrollment:** ghi danh hoặc rút một sinh viên khỏi khóa học, rồi tra tình trạng ghi danh. Nhóm này dùng định danh sinh viên và khóa học do các API khác công bố.
- **Student records:** thêm, tìm, sửa và xóa hồ sơ sinh viên.
- **Exams and grades:** đặt ngày thi, liệt kê kỳ thi, ghi hoặc sửa điểm của một sinh viên trong một kỳ thi.
- **Employee and leave management:** đọc nhân viên, tạo hoặc cập nhật yêu cầu nghỉ, và liệt kê các ngày nghỉ.

Đây không phải bộ endpoint bắt buộc hay câu trả lời duy nhất. Nhóm trường có thể giữ một implementation nhưng phơi ra các API có tên và quyền truy cập riêng. Một câu hỏi quan trọng là ai cần ghi danh, ai quản lý dữ liệu sinh viên, và liệu điểm thi có vòng đời đủ độc lập để cần một API riêng không. Định danh dùng chung nối các luồng; nó không tự quyết định rằng chúng phải nằm trong cùng boundary.

Lời giải ở Appendix 18 chọn một cách chia thô hơn để bắt đầu: quản lý nhân viên, quản lý khóa học và sinh viên, rồi ghi danh và hồ sơ học vụ. Quản lý ngày nghỉ có thể được tách khỏi API nhân viên nếu nó lớn lên thành capability riêng. Đây là boundary gợi ý để thảo luận với chuyên gia miền, không phải topology service bắt buộc; cách chia 5 nhóm ở trên là một phương án phân tích khác.

### Luyện tập: đặt tên và scope cho PAX

Bài 11.2 mô tả PAX, công ty in ấn đang tách các ứng dụng nội bộ, với bốn capability: tính phí giao hàng, tạo nhãn, gửi một đơn hàng và theo dõi kiện hàng. Trước khi chọn tên, hãy hỏi bốn operation có cùng phục vụ một luồng giao hàng không và API có bao gồm phần logistics rộng hơn như kho hay điều phối không.

<code>Zeus API</code> chỉ là tên mã; người dùng mới không thể suy ra API làm gì. <code>Logistics API</code> nói đến một miền có thể rộng hơn shipping. <code>ReGenesis Shipment API</code> có từ <code>Shipment</code> hữu ích nhưng vẫn gắn contract với tên một sáng kiến. Lời giải Appendix 18 chọn <code>Shipment API</code> vì tên này mô tả đúng các operation giao hàng mà không giữ lại tên dự án. Nếu operation còn bao gồm kho, định tuyến hoặc các năng lực logistics khác, một tên rộng hơn có thể phù hợp sau khi ranh giới được xác nhận. Tên là bản tóm tắt để consumer định hướng; kiểm tra nó với operation và luồng thực tế trước khi chốt.

## 15. Chọn luồng upload theo khả năng của client và vòng đời file

Giả sử một hồ sơ mở tài khoản cần tên, địa chỉ, giấy tờ tùy thân và giấy xác nhận nơi ở. Câu hỏi thiết kế đầu tiên không phải là “dùng Base64 hay multipart?”, mà là client có thể gửi theo nhiều bước không, file có cần tồn tại độc lập không, và khi một phần dữ liệu sai thì có muốn gửi lại toàn bộ byte không.

| Cách tổ chức | Cách client làm | Khi nào phù hợp | Chi phí cần tính |
| --- | --- | --- | --- |
| Gắn trực tiếp file vào resource nghiệp vụ | Gửi `PUT /account-applications/12345/documents/residence` với body là byte của file; `GET` để đọc, `DELETE` để gỡ | File chỉ có ý nghĩa trong hồ sơ này và cần thay thế theo một định danh ổn định như `residence` | File gắn chặt vào vòng đời hồ sơ; gửi lại `PUT` thay file cũ nên phải công bố rõ semantics thay thế |
| Tạo file resource riêng rồi gắn ID | `POST /files` trả `fileId`; client cập nhật hồ sơ để trỏ tới ID đó | File được tái sử dụng, có quy trình kiểm duyệt riêng hoặc được quản lý bởi dịch vụ file | Có trạng thái file chưa gắn; phải quyết định quyền truy cập, xóa và dọn file mồ côi |
| Gửi dữ liệu và file trong một request | Một `POST` mang cả metadata và nội dung file | Client chỉ gọi được một lần hoặc hệ thống không cho lưu hồ sơ ở trạng thái dở dang | Metadata sai có thể khiến client phải gửi lại file; tổng body chạm giới hạn gateway/server nhanh hơn |

Hai cách đầu giả định client có thể lưu một trạng thái trung gian. Trong luồng file riêng, upload thành công chưa có nghĩa hồ sơ đã dùng file đó. Nếu client thoát giữa `POST /files` và thao tác gắn `fileId`, hệ thống cần biết ai sở hữu file tạm, file sống bao lâu, thao tác gắn có được phép lặp lại không và khi nào dọn file không còn được tham chiếu. Ngược lại, file resource dùng chung có ích nếu cùng một bản ghi âm cần được xử lý bởi nhiều use case; không phải upload lại chỉ vì mục tiêu xử lý đổi.

Nếu chỉ có một request, JSON chứa Base64 và `multipart/form-data` giải quyết cùng nhu cầu bằng hợp đồng khác nhau. Base64 biến byte thành chuỗi để đặt trong JSON; riêng bước mã hóa làm dữ liệu lớn hơn xấp xỉ một phần ba trước khi tính phần JSON. `multipart/form-data` gửi phần metadata và các phần byte riêng, phân cách bằng boundary trong `Content-Type`. Một part có thể là JSON; các part cùng tên, chẳng hạn nhiều `documents`, biểu diễn một nhóm file. Để client dễ dùng, hãy chọn tên part và cách nối phần tử metadata với file một cách ổn định, thay vì phụ thuộc thứ tự tình cờ của các part.

Multipart thường hợp lý hơn khi một request nhỏ cần metadata có cấu trúc cùng vài file. Nhưng “chuẩn hơn” không có nghĩa mọi gateway, client cũ hay SDK đều hỗ trợ tốt. Trước khi chọn, thử hợp đồng với client thật, giới hạn request của từng chặng và cách trả lỗi. Nếu server phát hiện metadata thiếu sau khi đã đọc file, API không thể giả định client còn giữ file để tự gửi lại; response cần chỉ rõ lỗi và client cần có chiến lược retry.

Chiều đọc cũng cần cùng một quyết định. Khi `GET /accounts/123` trả cả dữ liệu tài khoản lẫn ảnh đại diện nhúng bằng Base64, mọi lần lấy hồ sơ đều tải byte ảnh. Nếu nhiều giao dịch dùng chung một ảnh danh mục, mỗi response còn lặp lại cùng nội dung. Thường dễ quản lý hơn khi trả metadata và một URI file riêng: client chỉ tải khi cần, có thể nhận kích thước/định dạng phù hợp và tận dụng cache. Nếu API chọn trả JSON hay byte file tùy theo `Accept`, phải công bố các representation và hành vi mặc định; việc thiếu `Accept` chỉ nói client không nêu preference, tự nó không buộc server trả byte thô.

Cuối cùng, có thể ủy quyền phần truyền file cho kho file để API gateway không phải đọc và chuyển tiếp cả file lớn. API nghiệp vụ vẫn xác định file nào thuộc hồ sơ; tầng lưu trữ chỉ nhận một yêu cầu tải hoặc URL có giới hạn. URL ký là thông tin mang quyền truy cập, vì vậy cần scope hẹp, thời hạn ngắn và không ghi vào log hoặc hiển thị như URL công khai lâu dài. Mục 16 lần theo cách API cấp một upload request cho hệ thống lưu trữ ngoài; phần này chỉ xét ví dụ redirect khi tải xuống.

### Tự kiểm tra: client không thể lưu trạng thái trung gian

Client phải gửi metadata hồ sơ cùng hai file trong đúng một request; client đã có thư viện hỗ trợ `multipart/form-data`, còn JSON endpoint giới hạn body ở mức thấp. Hãy chọn representation và dự đoán điều gì xảy ra nếu một file hợp lệ nhưng metadata thiếu trường bắt buộc.

**Lời giải.** Dùng multipart với một part JSON cho metadata và hai file part có tên hoặc mã loại ổn định. API kiểm tra cả metadata lẫn file, nhưng nếu phát hiện thiếu trường sau khi đã nhận body thì hai file có thể đã được truyền mà không được chấp nhận. Response cần chỉ lỗi field cụ thể; client sẽ phải gửi lại request hoàn chỉnh nếu không có giao thức upload theo bước. Nếu việc gửi lại tốn kém hoặc file lớn, đó là bằng chứng để thương lượng lại constraint “một lần gọi” hoặc thiết kế upload resource riêng, chứ không phải lý do tự động nhúng Base64.

## 16. Cấp upload request để client gửi byte thẳng tới storage

Một số gateway không cho nhận body lớn, hoặc API không nên chuyển tiếp toàn bộ byte file qua máy chủ nghiệp vụ. Thay vì biến storage thành một API công khai cho client tự gọi tùy ý, client trước hết hỏi API nghiệp vụ xin chỉ dẫn cho đúng file và đúng hồ sơ. API trả về method, URL đích và các header bắt buộc; client dùng chính các chỉ dẫn đó để tải byte trực tiếp lên storage.

```http
POST /account-applications/12345/documents/residence/upload-requests
Content-Type: application/json

{"mediaType":"application/pdf","size":482731}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "method": "PUT",
  "url": "https://storage.example/upload?signature=...",
  "headers": {"Content-Type": "application/pdf"},
  "expiresAt": "2026-11-16T15:30:00Z"
}
```

Client gửi `PUT` tới URL được cấp, giữ nguyên các header đã ký. URL không nhất thiết đủ để tạo request: chữ ký có thể ràng buộc method và header. Ví dụ hướng dẫn upload của S3 yêu cầu `Content-Type` lúc tải lên phải trùng với giá trị đã dùng khi tạo URL ký; sai method, sửa URL, sai header hoặc hết hạn có thể khiến storage từ chối request. Vì thế API trả hướng dẫn đầy đủ thay vì bắt client đoán `PUT`, media type hay header.

API nghiệp vụ vẫn quyết định ai được tải file nào lên, gắn file với hồ sơ nào và nơi lưu đối tượng. URL ký là một credential dạng bearer: ai có URL đều có thể dùng quyền được cấp trong phạm vi và thời hạn của nó, trừ khi quyền bị thu hồi hoặc chính sách của provider từ chối request. Với S3, presigned URL có thể được dùng nhiều lần trước khi hết hạn; nếu tải lại cùng object key, nội dung cũ có thể bị thay thế. Nếu nghiệp vụ cần “chỉ được tải một lần”, API phải thực thi trạng thái đó ở lớp ứng dụng, chẳng hạn theo dõi phiên upload và bước xác nhận; không được xem URL ký là token single-use mặc định. Hãy giới hạn object key, method và thời hạn, bảo vệ URL như credential, đồng thời quyết định cách xử lý upload request đã cấp nhưng không được dùng.

Mẫu này tách đường đi của byte khỏi đường quyết định nghiệp vụ. Nó giảm việc gateway phải giữ hoặc chuyển tiếp file, nhưng thêm một lần gọi để xin chỉ dẫn, phụ thuộc vào khả năng gửi request trực tiếp của client và tạo thêm trạng thái cần dọn nếu upload dở dang. Nếu client không thể thực hiện bước thứ hai hoặc storage không thể được gọi từ mạng của client, luồng upload một request ở mục 15 vẫn có thể phù hợp hơn.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §14.5.2, physical PDF p.384, Figure 14.6: tạo upload request ở API thường rồi chuyển byte tới hệ thống khác; phản hồi mô tả method, URL và header cần gửi. Đối chiếu chi tiết provider với [AWS S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) và [hướng dẫn upload bằng presigned URL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html). Hành vi sử dụng lại URL và thay thế object key là đặc tính của S3 được nêu rõ ở đây, không phải quy tắc của mọi storage.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.3.1–14.5.1, physical PDF pp.376–383; Figures 14.3–14.5. Đối chiếu multipart theo [RFC 7578](https://www.rfc-editor.org/rfc/rfc7578.html), redirect và request semantics theo [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html). Mệnh đề “single-use” trong ví dụ URL ký ở phần tải xuống không phải thuộc tính mặc định của AWS S3 presigned URL; xem [AWS S3 presigned URL documentation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). Cách khởi tạo upload qua hệ thống ngoài ở physical PDF p.384 được mở rộng tại mục 16.

**Nguồn:** *Designing Web APIs* (Brenda Jin, Saurabh Sahni và Amir Shevat, ấn bản đầu, 2018), Preface PDF pp.9–11; chương 1, 4 và 5, pp.15–22, 47–51 và 75–94, đặc biệt ví dụ MyFiles và các bảng 5-1–5-3 ở pp.76–82, vấn đề polling/user story ở pp.86–87, và góp ý đặc tả ở pp.91–93; Appendix A, pp.215–219. *The Design of Web APIs, Second Edition*, sơ đồ vòng đời và các lớp thiết kế ở trang PDF 2; lời nói đầu về phạm vi và các thay đổi ở phiên bản hai, trang PDF 29–30; chương 1–2, 9, 11 và 14 ở trang PDF 39–86, 265–269, 291–306 và 368–398; lời giải bài tập chương 2, trang PDF 523–525. Phần chương 14 về file, webhook, công việc dài và loại API khác được ghi nhận để chuyển sang các bài chuyên biệt, không triển khai hết trong bài này. Định nghĩa mô tả hợp đồng HTTP được đối chiếu với [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), truy cập ngày 27/11/2026.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 13 §§13.1–13.1.3 và §13.3.4, PDF pp.340–343, 348, Figures 13.1–13.2 và 13.5: đánh giá hiệu quả qua tác động lên consumer và đặt việc tối ưu trong toàn bộ vòng đời thiết kế API; operation theo use case là một lựa chọn thiết kế, không mặc định đòi hỏi BFF.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Chương 14 §§14.1–14.3.1, physical PDF pp.368–375 (printed pp.330–337), Figure 14.1 ở PDF p.369 và Figure 14.2 ở PDF p.373: phân loại consumer/domain/communication/data/operation/implementation/infrastructure constraints; xác minh và thách thức giả định; cân bằng trade-off theo ownership; tương thích method/format, maintenance, URL, partial update và hai flow gắn file. Các luồng file trên pp.376–384 hiện được mở rộng ở §§15–16. Webhook ở pp.385–390 và phần mở đầu công việc kéo dài ở p.391 được định tuyến tới bài giao thức, bài OpenAPI và bài job/workflow; phần tiếp theo của công việc kéo dài thuộc task kế tiếp.

**Nguồn chuẩn tắc bổ sung:** [RFC 9110 §§8.3, 12.5.1, 10.2.3, 15.3.3 và 15.6.4](https://www.rfc-editor.org/rfc/rfc9110.html): `Content-Type` mô tả media type của representation trong message, `Accept` thể hiện media type response consumer chấp nhận; `202` là đã nhận để xử lý nhưng chưa xong; `503` có thể chỉ trạng thái tạm thời/bảo trì và dùng `Retry-After` để gợi ý thời gian chờ. Ví dụ sách được giữ riêng với semantics của chuẩn.

**Chuẩn cho hai định dạng patch:** [RFC 7396](https://www.rfc-editor.org/rfc/rfc7396.html) định nghĩa JSON Merge Patch, trong đó `null` có nghĩa xóa thành viên object; [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html) định nghĩa JSON Patch như một chuỗi thao tác trên tài liệu JSON. Đây là hai contract khác nhau; API phải công bố media type và semantics mà nó hỗ trợ.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.542–543 (printed pp.504–505), lời giải Exercises 11.1–11.2: nhóm các operation theo capability/domain liên quan và chọn tên “Shipment API” vì nó nói rõ phạm vi nghiệp vụ.
