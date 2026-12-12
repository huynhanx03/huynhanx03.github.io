---
title: "Hypermedia, vocabulary và các thao tác được công bố"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "rest"]
description: "Hiểu cách một biểu diễn HTTP có thể công bố liên kết, hành động và ý nghĩa để client khám phá bước tiếp theo trong lúc chạy."
updated: 2026-11-21
translationKey: "go/api-hypermedia-vocabularies-and-affordances"
---

Một ứng dụng đặt hàng thường bắt đầu bằng vài đường dẫn cố định: lấy đơn tại <code>/v1/orders/ord_4821</code>, rồi gọi <code>/v1/orders/ord_4821/cancel</code> để hủy. Cách đó có thể phù hợp với một nhóm client nhỏ được triển khai cùng nhau. Nhưng khi một bước tiếp theo phụ thuộc vào trạng thái đơn, quyền của người gọi hoặc cách API tổ chức tài nguyên, client phải tự biết trước đường dẫn và luật chuyển trạng thái. Khi cấu trúc ấy đổi, cả client lẫn server có thể phải phát hành lại cùng lúc.

Hypermedia đưa một phần thông tin “bước nào đang có ý nghĩa ở đây?” vào chính biểu diễn mà server gửi. Client vẫn phải hiểu ngôn ngữ của domain và tuân thủ HTTP; nó chỉ khám phá địa chỉ và thao tác khả dụng từ phản hồi hiện tại, thay vì tự dựng mọi URL từ một mẫu cố định. Bài này đi từ liên kết và media type đến vocabulary, profile và action runtime, rồi theo một đơn hàng qua cả trường hợp thành công lẫn lúc trạng thái vừa thay đổi.

## 1. Vấn đề không nằm ở việc URL có đẹp hay không

Giả sử ứng dụng Go biết rằng hủy đơn luôn có nghĩa là gửi <code>POST</code> đến <code>/v1/orders/{id}/cancel</code>. Điều đó gắn client với ba giả định: mẫu URL ấy không đổi, method ấy luôn là cách hủy và mọi đơn đều có thể hủy tại mọi thời điểm. Mẫu URL dễ đọc vẫn có thể là một hợp đồng cứng.

Nếu đơn đã giao thì nút hủy không nên xuất hiện. Nếu API chuyển thao tác sang một URL riêng, client cũ vẫn gọi đường dẫn cũ. Nếu khách hàng doanh nghiệp cần một bước phê duyệt trước khi hủy, client không có cách khám phá bước đó trừ khi được cập nhật.

Hypermedia giải quyết một phần phụ thuộc này: phản hồi hiện tại có thể đưa ra đường dẫn và các thao tác có ý nghĩa trong ngữ cảnh hiện tại. Nó không làm cho client tự hiểu mọi quy tắc nghiệp vụ; client và server vẫn cần thống nhất vocabulary, cấu trúc biểu diễn và cách gửi request.

### “RESTful web API” ghép ba góc nhìn

Trong cách cuốn sách dùng cụm từ **RESTful web API**, REST không đồng nghĩa với URL dễ đọc, JSON qua HTTP hay một bộ thao tác CRUD. Tác giả ghép ba góc nhìn để giải thích kiểu hệ thống mình muốn xây:

- **REST của Roy Fielding** là một phong cách kiến trúc mạng. Các ràng buộc được áp dụng cùng nhau để hướng hệ thống tới những phẩm chất như mở rộng tương tác, giao diện tổng quát và triển khai các thành phần độc lập.
- **World Wide Web của Tim Berners-Lee** là một hệ thống thông tin được nối bằng liên kết. Tính tổng quát và khả năng mang nội dung qua nhiều môi trường giúp nhiều bên kết nối mà không cần thỏa thuận riêng cho từng cặp. Trên Web, người viết có thể nối tài liệu của mình tới tài liệu khác và tự tạo lối đi riêng; điều đó hạ rào cản kết nối, nhưng không có nghĩa API bỏ qua xác thực hay phân quyền.
- **Extreme late binding của Alan Kay** là ý tưởng trì hoãn một số quyết định cho tới lúc hệ thống đang chạy. Khi target hoặc bước kế tiếp được lấy từ biểu diễn hiện tại, nhà cung cấp có thể đổi đường đi mà không bắt mọi client phải đoán trước cùng một URL.

Kay mô tả cách hiểu OOP của mình qua ba phần: messaging; giữ, bảo vệ và che giấu trạng thái cùng quá trình xử lý cục bộ; và extreme late binding. Chương này mượn phần cuối làm nguyên tắc thiết kế cho service vẫn phải hoạt động khi được thay đổi. Điều đó không có nghĩa REST và OOP là cùng một phong cách.

Cuốn sách còn nhắc **Rule of Least Power**: chọn công nghệ đơn giản nhất vẫn làm được việc. Đây là nguyên tắc giúp hạ rào cản kết nối, không phải yêu cầu mọi API phải dùng cùng một media type. Late binding cũng không xóa contract: client vẫn phải hiểu media type, vocabulary và quy tắc tương tác.

Chương bắt đầu phần lịch sử hypermedia bằng ý tưởng Paul Otlet nêu từ thập niên 1930: một hệ thống ở xa có thể giúp người dùng chọn nội dung pha trộn âm thanh, hình ảnh và văn bản. Hình 1-3 trên p35 cho thấy phiên bản ông hình dung vào năm 1940. Đây là bối cảnh về khát vọng nối thông tin, không phải một thiết kế mạng để triển khai nguyên xi.

### Các phẩm chất kiến trúc là mục tiêu, không phải bảo đảm

Fielding tách những **ràng buộc kiến trúc** khỏi những **phẩm chất hệ thống** mà cách thiết kế ấy hướng tới. Chương này nêu client–server, statelessness và khả năng cache làm ví dụ về ràng buộc; nó không biến từng phẩm chất dưới đây thành tính năng tự động có sẵn trong HTTP:

| Phẩm chất | Ý nghĩa trong chương | Câu hỏi khi thiết kế |
| --- | --- | --- |
| **Hiệu năng** | Bị giới hạn bởi throughput, bandwidth và overhead của mạng; người dùng còn cảm nhận latency và thời gian hoàn tất công việc. | Có thể giảm số vòng trao đổi hoặc thực hiện request song song mà không tạo tải quá mức không? |
| **Khả năng mở rộng** | Kiến trúc tiếp tục hỗ trợ số lượng lớn thành phần hoặc tương tác trong cấu hình đang hoạt động. | Thành phần mới có thể tham gia mà không buộc mọi bên phải phối hợp phát hành cùng lúc không? |
| **Đơn giản** | Phân chia đúng trách nhiệm và dùng giao diện tổng quát thay vì nhồi nhiều phụ thuộc riêng vào từng client. | Ranh giới giữa các thành phần có rõ và dễ hiểu không? |
| **Khả năng thay đổi** | Mức dễ dàng để tiến hóa, mở rộng, tùy biến, cấu hình lại và tái sử dụng kiến trúc. | Có thể thay vị trí hay cách triển khai bên trong mà vẫn giữ nghĩa contract bên ngoài không? |
| **Khả năng quan sát hoặc trung gian hóa** | Cache, proxy và intermediary có thể quan sát hoặc điều tiết tương tác; tùy thiết kế, chúng có thể giảm độ trễ, thực thi bảo mật hoặc bao bọc hệ thống cũ. | Trung gian giúp cache, bảo mật hay tích hợp hệ cũ ở đâu, và thêm độ trễ hoặc điểm lỗi nào? |
| **Tính di động** | Cùng phần mềm có thể chạy trong môi trường khác nhau; code hoặc data có thể được chuyển giữa runtime. | Client có phụ thuộc vào chi tiết của một môi trường hay vendor cụ thể không? |
| **Độ tin cậy** | Mức hệ thống bị ảnh hưởng khi một máy hoặc service riêng lẻ gặp lỗi. | Một thành phần hỏng có làm toàn bộ tương tác dừng lại không? |

REST không tự đảm bảo các kết quả này chỉ vì API dùng HTTP hay có link. Ràng buộc, intermediary và cách client sử dụng chúng mới tạo ra tác động; mỗi lựa chọn còn phụ thuộc workload và giới hạn vận hành. Hypermedia đóng góp một giao diện tổng quát và một mức late binding, chứ không thay thế việc thiết kế, đo lường hay kiểm soát lỗi.

Đó cũng là lý do tác giả xem hypermedia như một cách có thể làm service dễ sử dụng hơn, giảm chi phí tạo và truy cập API, đồng thời giúp các dịch vụ phối hợp dù một phần dependency không ổn định. Đây là lợi ích cần được kiểm chứng trong thiết kế và vận hành thực tế, không phải hiệu ứng chắc chắn của việc thêm link. Các câu hỏi trong cột cuối là gợi ý để áp dụng phần định nghĩa, không phải checklist được REST bảo đảm.

### Từ lịch sử liên kết đến affordance

Cuốn sách lần theo nhiều cách con người đã tìm cách nối thông tin: Vannevar Bush hình dung một trạm làm việc tra cứu tài liệu; Douglas Engelbart trình diễn việc chọn văn bản, bấm theo liên kết và cộng tác trên máy tính; Ted Nelson phát triển các ý tưởng hypertext, hyperdata và hypermedia. Đây là lịch sử hình thành tư duy, không phải danh sách công nghệ API nên dùng ngày nay.

Nhà tâm lý học James J. Gibson dùng từ **affordance** cho điều một môi trường cho phép một sinh vật làm. Donald Norman đưa ý tưởng này vào thiết kế tương tác với con người. Trong một phản hồi Web, link và form có thể làm lộ ra những bước như tìm tài liệu, gửi dữ liệu hoặc chuyển trạng thái. Nhưng một control được nhìn thấy không đồng nghĩa người dùng hiểu đúng, được cấp quyền hay thao tác chắc chắn thành công. Media type mô tả cách đọc control; vocabulary mô tả ý nghĩa domain; server vẫn kiểm tra request khi nhận được.

### Thông điệp tổng quát tách giao tiếp mạng khỏi code cục bộ

Một lời gọi hàm trong cùng process có thể chuyển trực tiếp object hoặc gọi method nội bộ. Hai máy qua mạng không nên dựa vào cùng bộ nhớ, ngôn ngữ hay chi tiết triển khai; chúng trao đổi **message** theo một giao thức và định dạng đã thống nhất. Theo lập luận của sách, message tổng quát dễ giữ ranh giới, sửa đổi và mở rộng bằng định dạng mới hơn một contract gắn với object hoặc function cục bộ.

Sách dùng Java Applets, Flash và XHTML như ví dụ về các định dạng không còn phổ biến trong khi HTTP vẫn tiếp tục được dùng. Bài học là vòng đời của định dạng nội dung có thể khác vòng đời giao thức mang nó. Điều đó không tự bảo đảm tương thích: client vẫn cần hỗ trợ media type, hoặc server và client cần một cách thương lượng/di chuyển phù hợp.

### Mạng cần một ngôn ngữ chung, không cần một codebase chung

Donella Meadows nhắc rằng ranh giới của một hệ thống phụ thuộc vào câu hỏi ta đang muốn giải quyết. Với một lời gọi hàm trong cùng process, hai phần code thường dùng chung ngôn ngữ, kiểu dữ liệu, bộ nhớ và cách gọi hàm. Qua mạng, mỗi service có process và vòng đời triển khai riêng; một bên không thể đọc trực tiếp stack hay object của bên kia. Vì vậy, giao tiếp cần một protocol và quy tắc message mà hai phía cùng hiểu, thay vì buộc chúng dùng cùng ngôn ngữ lập trình hoặc cấu trúc bên trong.

Lịch sử Licklider trong chương 2 minh họa lựa chọn này. Ông đặt ra một bài toán giả tưởng: làm sao bắt đầu giao tiếp giữa những sinh thể không chia sẻ bối cảnh. Một hướng là mọi máy phải dùng cùng ngôn ngữ và công cụ; hướng kia là giữ công cụ cục bộ, rồi thống nhất một ngôn ngữ điều khiển và các message chung ở ranh giới mạng. Hướng thứ hai cho phép mỗi máy chuyên môn hóa, nhưng hai bên phải thỏa thuận cách khởi đầu và diễn giải message. Sách liên hệ ý tưởng ấy với giao thức mạng đời sau; nên hiểu đây là sự tương đồng về cách nghĩ, không phải bằng chứng TCP/IP được thiết kế trực tiếp từ bản ghi nhớ của Licklider. Một callout còn nhắc Licklider Transmission Protocol (LTP), giao thức liên hành tinh được mô tả trong RFC 5325–5327. Đây là bối cảnh lịch sử, không phải dependency mà một Web API cần dùng.

Ở API, TCP/IP cung cấp nền tảng kết nối giữa các máy, còn HTTP quy định cách trao đổi message ở tầng ứng dụng. Media type cho client biết cách phân tích message, vocabulary cho biết các tên trong đó mang nghĩa gì, còn link và form có thể mô tả bước tiếp theo. Có đủ các lớp này thì hai service mới phối hợp được mà không cần dùng chung code. Một lớp không thay thế lớp khác: biết HTTP chưa có nghĩa hiểu domain; parse được JSON chưa có nghĩa biết action nào phù hợp.

### Các mục tiêu phải được cân bằng cùng lúc

Hình 2-1 đặt generality, late binding, scalability, independent deployment và resilience quanh ý tưởng hypermedia. Đây là các mục tiêu hỗ trợ lẫn nhau, không phải năm bước thực hiện hay năm bảo đảm có sẵn:

| Mục tiêu | Nó giúp điều gì? | Câu hỏi cần kiểm tra |
| --- | --- | --- |
| **Giao diện tổng quát** | Nhiều client có thể dùng cùng một kiểu ranh giới thay vì mỗi client cần một giao diện riêng. | Client đang phụ thuộc vào protocol và vocabulary nào? |
| **Late binding** | Client chọn link hoặc action cụ thể khi đã thấy biểu diễn hiện tại. | Bước tiếp theo được khám phá từ response hay được đoán từ URL cố định? |
| **Khả năng mở rộng** | Có thể thêm service và tương tác mà không biến mọi kết nối thành tích hợp riêng từng cặp. | Thành phần mới có thể tham gia qua contract đã biết không? |
| **Triển khai độc lập** | Một service có thể thay đổi phía trong mà không đòi mọi client phát hành cùng lúc, miễn contract vẫn tương thích. | Thay đổi này có giữ nguyên nghĩa mà consumer đang dựa vào không? |
| **Độ bền của client** | Client có thể tiếp tục công việc khi một số chi tiết service thay đổi theo contract. | Client có xử lý được response, control lạ, thiếu control và lỗi thật không? |

Hyperlink nối các resource; các mục tiêu trong hình giải thích vì sao kiểu kết nối đó có thể hữu ích. Một link không tự làm hệ thống mở rộng, an toàn hay chịu lỗi. Kết quả phụ thuộc vào protocol, quy tắc tương thích, cách triển khai và tình huống vận hành.

### Thiết kế trước những điểm chung, để còn thay đổi phần riêng

Tác giả gọi việc thống nhất một số yếu tố nền trước khi viết các recipe là **a priori design**: một thiết kế hình thành trước, tạo điểm tựa chung để nhiều giải pháp khác nhau có thể dựa vào. Một hệ thống quản lý nội dung và một hệ thống CRM khác domain nhưng vẫn có thể dùng chung cách mô tả resource, link và action ở ranh giới.

Điều đó không có nghĩa phải định trước mọi URL, mọi workflow hay mọi tính năng tương lai. Ta giữ ổn định protocol, cách đọc media type và ý nghĩa vocabulary; còn client khám phá các link/form phù hợp theo response hiện tại. Cách làm này kết hợp một phần hợp đồng đủ bền để hai bên gặp nhau với khả năng đổi vị trí và trình tự tương tác khi nhu cầu đổi.

Phần mở đầu chương cũng báo trước hai chủ đề riêng: dữ liệu là dấu vết của hành động cùng những hệ quả còn lại, còn query để tìm thông tin trên mạng không nhất thiết giống query trong một database. Chương sau sẽ giải thích vì sao tác giả muốn dùng information retrieval query language (IRQL) nhiều hơn database query language (DQL) ở ranh giới mạng. Tương tự, orchestration và choreography là hai cách phối hợp workflow nhiều service; state, phạm vi một workflow, khả năng quan sát và lỗi runtime cần được xử lý riêng. Ở đây sách mới giới thiệu lộ trình, nên chưa thể xem link/form là giải pháp hoàn chỉnh cho truy vấn hay độ tin cậy của workflow.

## 2. Thông điệp, hành động và vocabulary phải phối hợp

Chương mở đầu đặt hypermedia quanh ba ý đi cùng nhau: **messages**, **actions** và **vocabularies**. Message mang biểu diễn của tài nguyên—chẳng hạn mã đơn, trạng thái và những đường dẫn liên quan. Action là điều client có thể làm từ ngữ cảnh ấy: theo một link để đi tới tài nguyên khác hoặc gửi dữ liệu qua form/action. Vocabulary đặt tên và ý nghĩa cho những phần client cần nhận ra, như class <code>order</code>, relation <code>payment</code> hay action <code>cancel-order</code>.

Media type cung cấp cú pháp và quy tắc xử lý để client tìm được links, forms hay actions trong message. Vocabulary giải thích các định danh ấy thuộc khái niệm nào trong domain. Thiếu một trong hai, client có thể đọc được JSON nhưng vẫn không biết nó chứa thao tác gì hoặc phải dùng từ nào để tìm hành động mình cần.

Hình 3-1 trong sách nối profile, hypermedia, data và media type quanh một tương tác. Bảng sau tách thêm vocabulary để thấy rõ mỗi khái niệm trả lời một câu hỏi khác nhau:

| Phần | Câu hỏi | Ví dụ với một người |
| --- | --- | --- |
| **Data** | Ta đang trao đổi các sự thật nào? | Tên Martti Contardi, email `mcontardi@example.org`. |
| **Media type** | Message được tổ chức và xử lý theo grammar nào? | HTML, CSV hoặc plain text có thể mang cùng các sự thật đó theo cách khác nhau. |
| **Vocabulary** | Property, relation và action có nghĩa domain gì? | `givenName` có nghĩa là tên gọi; `emailAddress` là địa chỉ email. |
| **Hypermedia control** | Client có thể theo link hay gửi action nào từ response hiện tại? | Link tới hồ sơ hoặc form cập nhật email. |
| **Profile** | Các bên thống nhất thêm quy ước domain nào? | Profile chỉ rõ term nào được dùng và ánh xạ vào từng media type ra sao. |

Vì vậy, dữ liệu không bị khóa vào một cách mã hóa. Ví dụ trong sách về FHIR minh họa các bên giữ vocabulary chăm sóc sức khỏe chung nhưng có thể trao đổi thông tin qua XML, JSON hoặc RDF; đó là ví dụ về tách ngữ nghĩa domain khỏi cách dữ liệu được biểu diễn trên message, không phải khẳng định rằng mọi cặp hệ thống FHIR tự động tương thích. Tương tự, JSON-LD là một cách biểu diễn; Hydra là vocabulary có thể mô tả các điều khiển hypermedia bên trong cách biểu diễn ấy. Muốn dùng được chúng, cả client lẫn server vẫn phải hỗ trợ các quy ước tương ứng.

Các lớp này cũng không phải một giao thức mạng duy nhất. IP chuyển datagram giữa các mạng; TCP cung cấp luồng byte có thứ tự cho một kết nối; UDP gửi datagram mà không cung cấp cùng bảo đảm luồng đó. HTTP quy định semantics request/response ở tầng ứng dụng, còn các lớp bên dưới không diễn giải <code>order.status</code> hay <code>cancel-order</code>. Đoạn hội thoại FHIR trên trang 59 là ví dụ minh họa các lựa chọn có thể tách rời, không phải yêu cầu rằng mọi API FHIR phải dùng HTTP.

Ở mức nền tảng, hypermedia nối các **node**—hay resource—bằng link. Node có thể là tài liệu, hình ảnh, service hoặc một đoạn thông tin; URI định danh target, nhưng không tự bảo đảm tài nguyên có thể truy cập hay người gọi có quyền. Link biểu đạt quan hệ để đi tiếp, còn form hay action có thể mang dữ liệu đầu vào. Khi response trả cả dữ liệu lẫn control, client có thể chọn control phù hợp và tiến qua nhiều resource để hoàn thành một công việc. Nó vẫn cần biết vocabulary và luật của media type để hiểu control ấy.

Một tài liệu JSON có trường <code>nextUrl</code> chưa tự động trở thành hypermedia. Nếu mọi client phải biết trước rằng trường ấy tồn tại, biết cách hiểu giá trị và tự đoán request tiếp theo, API vẫn đang dựa vào một hợp đồng riêng do hai phía tự ngầm hiểu.

## 3. Liên kết và action trả lời hai câu hỏi khác nhau

Liên kết trả lời: “Từ tài nguyên này, có quan hệ nào dẫn đến tài nguyên kia?” Ví dụ, relation <code>self</code> dẫn tới đơn hiện tại; <code>payment</code> có thể dẫn tới thông tin thanh toán. Trong header HTTP, chuẩn [Web Linking (RFC 8288)](https://www.rfc-editor.org/rfc/rfc8288.html) biểu diễn link bằng một target và relation.

Action trả lời một câu hỏi phong phú hơn: “Từ trạng thái này, client có thể gửi thao tác nào, đến đâu, bằng cách nào và với dữ liệu nào?” Một định dạng như SIREN có thể đưa method, target, media type của request và các field vào action.

Đừng nhầm các tên với nhau. Trong RFC 8288, <code>rel</code> nói về quan hệ giữa hai tài nguyên. Trong SIREN, <code>action.name</code> đặt tên cho thao tác của ứng dụng. Tên <code>cancel-order</code> trong action không tự nhiên trở thành một link relation đã đăng ký. Hãy chọn relation chuẩn trong [IANA Link Relations Registry](https://www.iana.org/assignments/link-relations) khi nghĩa trùng khớp; nếu cần một quan hệ riêng, dùng URI mở rộng và công bố nghĩa của nó.

## 4. Media type cho client biết cách đọc điều khiển

Header request <code>Accept</code> cho server biết client muốn nhận loại biểu diễn nào. Header response <code>Content-Type</code> xác định loại dữ liệu thực sự được trả về; client phải dựa vào nó để chọn parser và luật xử lý phù hợp. HTTP <code>Link</code> có thuộc tính <code>type</code> để gợi ý loại media type của target, nhưng đó chỉ là gợi ý, không thay thế <code>Content-Type</code> của response thực tế.

Trong SIREN, trường <code>type</code> của action lại mô tả kiểu mã hóa request body mà action yêu cầu. Ba vị trí có cùng tên nhưng chức năng khác nhau:

| Vị trí | Nó mô tả điều gì? |
| --- | --- |
| Request <code>Accept</code> | Client muốn nhận biểu diễn nào |
| HTTP response <code>Content-Type</code> | Biểu diễn server thực sự đã trả |
| SIREN action <code>type</code> | Cách mã hóa body khi gửi action |
| HTTP Link <code>type</code> | Gợi ý media type của tài nguyên ở đích |

<code>application/json</code> chỉ cho biết dữ liệu có cú pháp JSON. Nó không định nghĩa vị trí của link, quy tắc của form hay ý nghĩa của action. Để máy khác khám phá điều khiển, hai bên phải hỗ trợ một media type có grammar cho những điều khiển ấy hoặc một định dạng khác mà họ cùng hiểu.

Mỗi client đều dựa vào một điểm neo chung, hay **binding agent**: phần mà service và client phải hiểu giống nhau. Nếu điểm neo là URL cụ thể cùng schema của object lưu trữ, công cụ sinh client có thể giúp dựng ứng dụng nhanh; nhưng đổi URL hoặc cấu trúc object có thể buộc client sửa theo, và cùng một giao diện ở host khác chưa chắc dùng lại được. Gắn vào protocol và media type tạo một lớp dùng chung ổn định hơn: trình duyệt làm việc với nhiều website vì hiểu HTTP và HTML, chứ không cần biết schema lưu trữ riêng của từng site. Cách này đổi điểm phụ thuộc, chứ không xóa contract: client vẫn phải hỗ trợ format, vocabulary, control và quy tắc request mà API công bố.

Bài này tập trung vào điều khiển và ý nghĩa trong biểu diễn. Phần về [operation và biểu diễn HTTP](/vi/notes/go/api-http-operations-and-representations/) giải thích kỹ hơn request, method và response; bài về [mô hình dữ liệu API và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/) giữ phần cấu trúc cùng ràng buộc của payload.

Phần mở đầu chương cũng báo trước việc trao đổi máy–máy qua đường truyền không ổn định: hai phía cần thống nhất metadata của message và cách phản ứng với lỗi mạng. Hypermedia không bảo đảm request đã tới server hay cho client biết một side effect có hoàn tất không nếu connection rớt giữa chừng. Deadline, retry an toàn, idempotency và reconciliation cần contract riêng; xem [HTTP clients, deadlines, and retry safety](/vi/notes/go/http-clients-deadlines-and-retry-safety/) cùng [idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/).

## 5. HTML form là ví dụ quen thuộc, không phải ngữ pháp chung cho API JSON

Trình duyệt hiểu form HTML: form nêu đích gửi, method, cách mã hóa và các trường. Người dùng thấy các trường và chọn submit; trình duyệt xây request theo quy tắc của HTML. Đây là một ví dụ rất trực quan về điều khiển được công bố trong phản hồi.

Nhưng các thuộc tính của HTML form không tự tạo ra một giao thức “form JSON” dùng được cho mọi API. Client JSON phải hiểu media type của API và cấu trúc action của media type ấy. Định dạng có thể hỗ trợ một tập method hoặc loại field nhất định; không nên giả định nó hỗ trợ mọi đặc tính của trình duyệt.

Tài liệu API thường ghi sẵn từng chi tiết của một thao tác: dùng <code>POST</code> với URL nào, gửi field nào và mã hóa ra sao, thành công thì chờ status nào và header nào. Nếu client chép những chi tiết ấy vào code, chúng trở thành một binding tĩnh khác. Một form HTML có thể công bố tại runtime target, method, kiểu mã hóa và các input, gồm cả field bắt buộc. Client chỉ cần viết parser cho format một lần rồi đọc metadata hiện tại. Những format JSON như Collection+JSON, SIREN và UBER cũng có thể mang metadata điều khiển, nhưng form không tự diễn tả mọi quy tắc response hay ý nghĩa nghiệp vụ của từng field.

Kiểm tra form ở client giúp người dùng nhập thuận tiện, nhưng không thay thế kiểm tra nghiệp vụ trên server. Server vẫn phải xác minh quyền, kiểu dữ liệu, giới hạn và trạng thái hiện tại trước khi thay đổi dữ liệu.

### Một response có thể đổi theo người dùng và trạng thái hiện tại

Ví dụ tạo Person trong Cookbook cho thấy cùng một form có thể công bố địa chỉ đích, method, cách mã hóa, các input, field bắt buộc và một mẫu kiểm tra cho số điện thoại. Collection+JSON biểu diễn ý tưởng tương tự bằng các link như `self`, `reset`, `cancel` và một `template` chứa tên field cùng ràng buộc. Trình duyệt hoặc client có parser cho media type có thể dựng request từ metadata mới nhận được mà không cần viết riêng một nhánh code cho từng form.

Client không nhất thiết phải hiểu ý nghĩa domain của mọi giá trị chỉ để kiểm tra một quy tắc hiển thị như “field này bắt buộc” hay “giá trị phải khớp pattern”. Nhưng ứng dụng vẫn cần vocabulary để biết giá trị nào phục vụ mục tiêu nghiệp vụ của nó. Hai việc khác nhau: parser áp dụng grammar và metadata của format; logic ứng dụng quyết định dữ liệu nào cần có; server quyết định request có hợp lệ hay không.

Các control có thể phụ thuộc vào context. Response cho người dùng chưa đăng nhập có thể chỉ yêu cầu ba field, còn người quản trị đã xác thực thấy thêm field; server cũng có thể thay input hoặc bước tiếp theo theo state của tài nguyên. Vì thế, một form đã lưu từ lần đọc trước là snapshot, không phải lời hứa rằng mọi điều kiện vẫn còn đúng. Client nên đọc response hiện tại khi cần, còn server phải kiểm tra lại dữ liệu, quyền và state lúc nhận request.

### Đổi endpoint và số bước mà không bắt client chép lại workflow

Cookbook nêu hai thay đổi runtime cụ thể. Server có thể chuyển target của action từ endpoint nội bộ sang endpoint ngoài mà client vẫn theo metadata mới. Một workflow ban đầu có ba bước cũng có thể được gộp thành hai bước; client đi theo các control mà service công bố thay vì giữ nguyên danh sách bước trong code. Điều này giúp service đổi đường đi trong khi vẫn giữ giao thức và vocabulary client hiểu.

Khả năng đó có chi phí thiết kế. Hai phía phải chọn media type có cấu trúc, hỗ trợ parser tương thích và chuyển state domain thành form/link hợp lệ. Việc phát và đọc control ở runtime cũng cần code cùng kỹ năng. Cuốn sách gọi đây là “giá vào cửa” của kiến trúc hypermedia; đó là đánh giá thiết kế của tác giả, không phải tuyên bố rằng hypermedia luôn rẻ hơn hoặc tự tương thích.

## 6. Có thể bắt đầu từ một URL ổn định rồi khám phá tiếp

Một API có thể công bố một URL bắt đầu ổn định, chẳng hạn <code>https://api.example.test/</code>. Client gọi URL đó với <code>Accept</code> mà nó hỗ trợ, đọc response theo <code>Content-Type</code>, rồi theo các link có relation đã hiểu để tìm tài nguyên kế tiếp.

URL ban đầu là một điểm vào hữu ích, không có nghĩa mọi client đều phải chỉ biết đúng một URL hoặc toàn bộ URL khác đều phải thay đổi cùng lúc. Một client có thể đã nhận một URL tài nguyên từ cấu hình hoặc từ một workflow khác. Điều quan trọng là mỗi link có một ý nghĩa đủ rõ và server không buộc client tự ghép các đoạn URL riêng tư.

“Late binding” nghĩa là client quyết định target tiếp theo từ biểu diễn nhận được ở runtime. Nó giảm phụ thuộc vào vị trí đã đoán trước; nó không xóa bỏ contract. Relation, media type, vocabulary, quy tắc xác thực và cách dùng từng action vẫn phải ổn định hoặc được quản lý khi thay đổi.

Cookbook xem một URL ổn định là lời hứa dài hạn: service phải giữ ít nhất một địa chỉ mà consumer có thể ghi nhớ để tìm và bắt đầu dùng API. Địa chỉ đó có thể trả thông tin về API, danh sách mặc định, trạng thái service, màn hình đăng nhập hoặc một phản hồi phù hợp khác; URL cụ thể không quan trọng bằng việc consumer có một điểm vào đáng tin cậy. Hãy công bố nó trong tài liệu API dễ đọc. Nếu biểu diễn hỗ trợ link, service cũng có thể đưa link vào HTTP <code>Link</code> header hoặc body; ví dụ trong sách dùng relation <code>home</code>.

Nếu service chuyển chỗ, URL cũ có thể trả <code>301 Moved Permanently</code> để đưa client đến địa chỉ mới. Hứa nhiều URL ổn định cũng được, nhưng mỗi địa chỉ là thêm một lời hứa cần được giữ lâu dài. Ngược lại, client không bắt buộc phải bắt đầu từ URL gốc: nó có thể ghi nhớ hoặc nhận một URL khác trong workflow. Relation link có thể chọn tên khác, miễn là hai phía tài liệu hóa và dùng tên đó nhất quán. Khi body là định dạng nhị phân như PNG hay MP3, ta không thể nhúng link theo cách của một representation có cấu trúc; HTTP <code>Link</code> header khi đó là một lựa chọn.

Tiền tố <code>/.well-known/</code> dành cho những tài nguyên metadata có ý nghĩa ở phạm vi origin. RFC 8615 định nghĩa không gian URL này và cách đăng ký tên mới; RFC 7595 mô tả quy trình đăng ký scheme liên quan. Cookbook nhắc rằng đăng ký một well-known URI không phải bước đơn giản. Vì vậy, chỉ chọn nó khi service thật sự cần một quy ước discovery ở phạm vi rộng; với nhiều API, một URL ổn định được công bố rõ trong tài liệu đã đủ.

### Catalog tĩnh và link runtime giải quyết hai bước khác nhau

Một catalog như APIs.json hoặc catalog tại <code>/.well-known/api-catalog</code> giúp tìm API và tài liệu mô tả nó. Sau khi client đã gọi service, các link và affordance trong representation giúp client tìm tài nguyên hoặc hành động tiếp theo theo trạng thái hiện tại. Catalog thường trả lời “API nào tồn tại và đọc tài liệu ở đâu?”; response hypermedia trả lời “ở trạng thái này, tôi có thể đi tiếp bằng link hay action nào?”. Hai cơ chế có thể nối với nhau nhưng không thay thế nhau. Catalog không nói rằng action đang được phép cho người dùng hiện tại; một response runtime cũng không nhất thiết liệt kê tất cả API và chính sách. Phần metadata/catalog và cách công bố chúng được giải thích thêm trong [thiết kế OpenAPI và schema tái sử dụng](/vi/notes/go/api-openapi-design-and-reusable-schemas/).

### Tìm dịch vụ rồi mới bind vào nó

Cookbook gọi mục tiêu tự phục vụ này là **find and bind**. Thay vì để một người tìm tài liệu, chọn API, chép endpoint vào cấu hình rồi sửa client mỗi khi dependency thay đổi, hệ thống có thể chuẩn hóa tên dịch vụ và metadata để client tìm dịch vụ phù hợp (*find*), rồi kết nối với giao diện mà nó hỗ trợ (*bind*) ngay lúc chạy. Một client thực tế vẫn cần biết nó đang tìm loại dịch vụ nào, metadata nào đáng tin và media type/vocabulary nào nó có thể hiểu.

Tác giả liên hệ khả năng đó với nền tảng DNS dùng tên để kết nối máy trên Internet. Đây là phép so sánh về discovery và name resolution, không có nghĩa DNS tự mô tả operation nghiệp vụ, ý nghĩa JSON, quyền truy cập hay cách ghép API. DNS có thể giúp phân giải tên mạng; API vẫn cần contract và metadata ở tầng ứng dụng. Vì vậy, “find and bind” chỉ tự động hóa được khi các bên có quy ước tên, mô tả đủ rõ và client biết cách xử lý chúng.

## 7. Vocabulary thu hẹp khoảng cách giữa hai chương trình

Con người có thể đọc một trang hướng dẫn rồi suy ra rằng “đơn đang chờ thanh toán có thể hủy”. Một client máy–máy không nên đoán chỉ từ tên URL hoặc nội dung tiếng Anh. Hai bên cần các định danh có nghĩa chung như <code>order</code>, <code>awaiting_payment</code> và <code>cancel-order</code>, cùng quy tắc cho biết chúng xuất hiện ở đâu.

Vocabulary hoàn chỉnh có thể đặt tên cho class hoặc property, relation, action, field và các định danh khác mà client cần nhận biết. Nó cũng cần giải thích nghĩa của mỗi tên và vị trí tên ấy xuất hiện. Cùng một khái niệm có thể được mã hóa trong nhiều media type; khi đó tài liệu cần chỉ ra phần tử nào trong từng định dạng tương ứng với vocabulary đó.

### Ba góc nhìn giúp mô tả ý nghĩa

Để giải thích vocabulary, chương mượn mô hình của Dan Klyn gồm **ontology**, **taxonomy** và **choreography**. Đây là khung giải thích của tác giả, không phải một chuẩn dữ liệu mà mọi API phải tuân theo:

| Góc nhìn | Câu hỏi cần trả lời | Ví dụ trong API |
| --- | --- | --- |
| **Ontology — ý nghĩa** | Property hoặc resource nói về sự thật nào trong domain? | <code>order.status = awaiting_payment</code> nghĩa là gì? |
| **Taxonomy — cách sắp xếp và liên hệ** | Các khái niệm được phân loại hoặc nối với nhau ra sao? | Order thuộc về customer nào; payment liên quan tới order nào? |
| **Choreography — quy tắc tương tác** | Client có thể đi qua những bước nào và gửi dữ liệu ra sao? | Theo link tới payment, rồi submit form theo media type đã công bố. |

Trong cách ánh xạ của chương, hypermedia link/form góp phần mô tả choreography; dữ liệu truyền giữa các máy mang ý nghĩa domain; các kết nối giữa service tạo nên cách chúng được sắp xếp thành ứng dụng phân tán. Các góc nhìn này liên quan nhau nhưng không thể thay thế nhau: link không tự định nghĩa ý nghĩa của property, còn schema dữ liệu không tự nói client nên thực hiện bước nào tiếp theo.

Đó là một phần của **information architecture**: tổ chức các mẫu trong dữ liệu thành cấu trúc giúp người dùng biết mình đang ở đâu, vừa tìm thấy gì, xung quanh còn gì và có thể mong đợi điều gì tiếp theo. API cũng cần cấu trúc định hướng như vậy. Entry point, relation, vocabulary và affordance giúp client đặt response hiện tại vào một đường đi có nghĩa; danh sách endpoint riêng lẻ không giải thích được cách các resource liên hệ hay hành động nào phù hợp với trạng thái hiện tại. Với client máy, những quy tắc này phải được biểu diễn rõ trong protocol, media type và vocabulary thay vì trông chờ người dùng tự suy ra.

Một tên như <code>givenName</code>, <code>firstName</code> hay <code>cancel-order</code> là một **magic string** nếu chương trình chỉ nhìn thấy ký tự mà không có ngữ nghĩa chung để diễn giải. Khoảng cách giữa điều service muốn nói và điều client hiểu là **semantic gap**. Vì con người vẫn thiết kế, debug và vận hành client, tên gọi cần có nghĩa dễ tìm và nhất quán; máy parse được chuỗi không có nghĩa hai phía đã hiểu cùng một điều.

### Dùng lại vocabulary đã công bố, hoặc công bố vocabulary của mình

Khi nhiều tổ chức trao đổi cùng một khái niệm, dùng lại vocabulary đã được công bố và quản trị tốt có thể giảm việc mỗi bên tự đặt một tên khác nhau. Schema.org cung cấp nhiều thuật ngữ dùng chung trên Web; Microformats và Dublin Core là những nguồn vocabulary khác. Domain hẹp có thể cần một vocabulary chuyên ngành—cuốn sách nêu PSD2 trong thanh toán, FHIR trong y tế và ACORD trong bảo hiểm làm ví dụ. Đây là các ví dụ của ấn bản sách; trước khi dùng, hãy kiểm tra phiên bản, phạm vi, giấy phép và cách quản trị hiện tại.

Không chọn một vocabulary chỉ vì tên của nó có vẻ quen. Hãy kiểm tra các định nghĩa có khớp domain của mình không, mọi bên có thể truy cập và dùng chúng theo cùng điều kiện không, và cách biểu diễn những term ấy trong từng media type đã được mô tả chưa. Một tài liệu hay URI công khai không tự chứng minh vocabulary mở hoặc có quản trị độc lập; một sáng kiến cũng có thể gắn vocabulary với kiến trúc, nền tảng hay SDK cụ thể. Nếu không có bộ term phù hợp, công bố vocabulary của mình cùng định nghĩa, ví dụ, vị trí mỗi term xuất hiện và quy tắc thay đổi. Giữ các định nghĩa đó độc lập với một SDK hay nền tảng riêng giúp bên khác có thể dùng cùng ngữ nghĩa bằng công cụ của họ.

Ví dụ ở trang 65 cho thấy việc đổi vocabulary không buộc ta đổi dữ liệu lưu bên trong. Một collection ban đầu dùng các tên cục bộ như <code>fn</code>, <code>lname</code> và <code>ph</code>; biểu diễn công khai có thể dùng <code>givenName</code>, <code>familyName</code> và <code>telephone</code> theo Schema.org, rồi gắn profile để giải thích cách ánh xạ. Adapter ở biên dịch các tên ngoài vào mô hình nội bộ. Nhờ vậy, contract dùng được giữa nhiều tổ chức mà không buộc mọi service phải có cùng tên cột hay cùng schema lưu trữ.

**Ubiquitous language** trong một bounded context giúp cả nhóm dùng thuật ngữ nhất quán trong một phạm vi domain. Nhưng không nên ép mọi service hoặc bảng nội bộ dùng cùng tên: bounded context có thể có mô hình khác nhau. Hãy xác định vocabulary ở ranh giới tích hợp, ghi rõ nghĩa và chuyển đổi có chủ ý giữa contract công khai với mô hình nội bộ. Khi hai phía thật sự cần cùng một nghĩa, hãy chia sẻ định nghĩa đó; khi nghĩa khác nhau, đừng che giấu khác biệt dưới một tên giống nhau.

Tài liệu quản trị cũng nên nói rõ cách chọn term: ưu tiên nguồn nào, tìm ở đâu nếu nguồn ấy không có khái niệm phù hợp, và khi nào tổ chức tự tạo term mới. Các vocabulary có thể được kết hợp trong cùng một tập dữ liệu, như ví dụ ở trang 67 kết hợp Schema.org với Microformats; nhưng nhiều tên đồng nghĩa cho cùng một khái niệm làm client khó biết tên nào là chuẩn. Chọn một term ưu tiên cho giao tiếp bên ngoài, ghi lại alias nếu buộc phải hỗ trợ chúng, và giữ một nơi công khai có định nghĩa, ví dụ, nguồn tham chiếu cùng lịch sử thay đổi.

Hãy thiết kế vocabulary công khai theo domain, không sao chép tên method, bảng cơ sở dữ liệu hay tên package nội bộ. Một adapter tại ranh giới API có thể đổi <code>cancel-order</code> thành lệnh use case nội bộ, đồng thời giữ contract ngoài ổn định.

## 8. Profile bổ sung nghĩa, nhưng không biến thành một schema khác

Profile mô tả vocabulary và quy ước bổ sung cho một biểu diễn: tên nào được dùng, ý nghĩa domain của chúng ra sao và chúng ánh xạ vào cấu trúc media type ở đâu. Quan hệ <code>profile</code> của [RFC 6906](https://www.rfc-editor.org/rfc/rfc6906.html) có thể gắn một URI nhận diện profile với tài nguyên hoặc media type.

Một profile không nên làm thay đổi ý nghĩa nền tảng của media type. Client chưa biết profile vẫn phải có thể xử lý phần biểu diễn theo media type gốc; nó chỉ không thể dựa vào nghĩa riêng mà profile bổ sung. URI profile có thể là định danh, không nhất thiết là tài liệu mà mọi client đều tải về lúc chạy.

### Semantic profile mô tả miền vấn đề, không mô tả toàn bộ API

Cuốn sách gọi tài liệu này là **Semantic Profile Document (SPD)**: bản mô tả có thể đọc bằng máy về những property, object tổng hợp và action có mặt trong một problem space. Mục tiêu là giúp người thiết kế và client hiểu các bên trao đổi dữ liệu gì, chúng liên hệ thế nào và những chuyển trạng thái nào có thể xuất hiện. Trong ví dụ ALPS, các descriptor được gắn tag <code>ontology</code>, <code>taxonomy</code> hoặc <code>choreography</code> để phân biệt ý nghĩa của dữ liệu, cách khái niệm được nối với nhau và đường đi của tương tác.

Ví dụ Person trong Hình 3-2 mô tả các node Home, List và Item cùng những chuyển tiếp như <code>goHome</code>, <code>goList</code>, <code>doCreate</code>, <code>doUpdate</code> và <code>doRemove</code>. ALPS biểu diễn descriptor dữ liệu và chuyển tiếp; ví dụ gắn nhãn một số chuyển tiếp là safe, unsafe hoặc idempotent. Đây là mô tả ngữ nghĩa của transition, không phải bằng chứng rằng server đã triển khai đúng hay rằng request hiện tại được phép. Server vẫn công bố affordance thực sự trong response và kiểm tra trạng thái cùng quyền khi nhận request.

SPD không phải bản mô tả triển khai chi tiết. Nó không phải nơi ghi endpoint cụ thể, HTTP method, resource HTTP, MQTT topic hay mã trạng thái trả về. Profile mô tả phần nghĩa có thể dùng chung giữa nhiều media type; API definition như OpenAPI mô tả giao diện cụ thể mà một service triển khai. Đừng cố biến profile thành một bản sao thứ hai của OpenAPI.

Khi viết sách, tác giả nhận xét semantic profile còn mới và chưa được dùng rộng; dù ALPS và DCAP đã tồn tại nhiều năm, tài liệu hướng dẫn vẫn còn ít. Đó là nhận xét tại thời điểm xuất bản, không phải số đo adoption hiện nay. Khi cân nhắc dùng profile, hãy kiểm tra hệ sinh thái, thư viện và năng lực của các bên tham gia ở thời điểm triển khai.

Profile cũng không thay thế JSON Schema hay OpenAPI. Schema giúp diễn tả cấu trúc và ràng buộc dữ liệu; OpenAPI mô tả cụ thể các operation, parameter, request, response và security của API; profile tập trung vào ngữ nghĩa vocabulary dùng trong biểu diễn. Các artifact này có thể bổ trợ nhau. Bài [hợp đồng OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/) đi sâu vào cách đặc tả operation và tái sử dụng schema.

### Profile máy cần liệt kê thuật ngữ và chỉ ra chúng xuất hiện ở đâu

Recipe 5.7 áp dụng semantic profile cho client máy–máy. Hai phía cần hiểu cùng các từ như <code>person</code>, <code>givenName</code>, <code>home</code> hay <code>filter</code>; nếu không, client có thể parse được JSON nhưng vẫn không biết dữ liệu hoặc action có nghĩa gì. Tối thiểu, profile nên liệt kê từng identifier và giải thích ý nghĩa domain của nó. Ví dụ Person API có thể mô tả <code>id</code> là mã bản ghi, <code>givenName</code> là tên, <code>familyName</code> là họ, <code>person</code> là một bản ghi Person, và <code>home</code>, <code>list</code>, <code>read</code>, <code>filter</code> là các hypermedia control.

Profile ghi identifier và ý nghĩa, không phải giá trị của một message cụ thể. Trong ví dụ HTML, <code>familyName</code> là tên field có nghĩa với domain; giá trị như <code>Mock</code>, cũng như id thật của một người, không thuộc danh sách vocabulary. Tên cấu trúc riêng của format như <code>name</code>, <code>action</code>, <code>method</code> hay <code>enctype</code> cũng không phải domain term. Với field có khái niệm dùng chung, tài liệu có thể trỏ tới nguồn đã thống nhất như Schema.org để các nhóm không tự định nghĩa lại cùng một từ.

Khi API hỗ trợ nhiều media type, biết tên semantic term thôi chưa đủ: nó có thể nằm ở vị trí cấu trúc khác nhau trong từng format. Trong ví dụ sách, Collection+JSON đặt tên field như <code>givenName</code> trong thuộc tính <code>name</code>, còn <code>person</code> và <code>collection</code> xuất hiện như relation; một representation <code>application/forms+json</code> ánh xạ một số term vào phần tử <code>KEY</code>. Profile có thể ghi thêm bảng ánh xạ này để client biết tìm cùng một ý nghĩa ở đâu:

| Identifier domain | Ý nghĩa | Collection+JSON | <code>application/forms+json</code> | XML |
| --- | --- | --- | --- | --- |
| <code>id</code> | Mã bản ghi Person | <code>name</code> | <code>KEY</code> | <code>ATTRIBUTE</code> trên <code>person</code> |
| <code>givenName</code>, <code>familyName</code> | Tên và họ | <code>name</code> | <code>KEY</code> | Phần tử cùng tên |
| <code>person</code> | Cho biết đây là một bản ghi Person | <code>rel</code> | <code>KEY</code> | Phần tử <code>&lt;person&gt;</code> |
| <code>collection</code>, <code>item</code> | Quan hệ tới bộ sưu tập hoặc một bản ghi | <code>rel</code> | <code>rel</code> | Giá trị trong <code>rel</code> |
| <code>home</code>, <code>list</code> | Điều khiển tới màn hình Home hoặc List | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | Phần tử cùng tên |
| <code>read</code> | Điều khiển mở một Person | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | Giá trị trong <code>rel</code> |
| <code>filter</code> | Điều khiển lọc danh sách | <code>rel</code>, <code>name</code> | <code>rel</code>, <code>name</code>, <code>id</code> | Phần tử <code>&lt;filter&gt;</code> |

Đây là mapping minh họa trong Table 5-5, không phải quy tắc áp dụng cho mọi API. Cùng một thuật ngữ có thể được mã hóa thành tên thuộc tính, relation, khóa hay XML element; client cần biết cả nghĩa lẫn vị trí mà media type dùng. Với XML trong ví dụ, <code>id</code> là attribute, còn <code>givenName</code> và <code>familyName</code> là element. Nếu đổi cấu trúc nội bộ rồi để nó quyết định trực tiếp tên element hay attribute công khai, một thay đổi domain có thể làm vỡ message bên ngoài. Hãy đặt lớp chuyển đổi giữa model nội bộ và representation để giữ hai hợp đồng độc lập.

Tách ba câu hỏi sẽ giúp debug dễ hơn: media type cho biết cách parse message; profile cho biết term nào mang nghĩa gì và nó được đặt ở đâu; schema hoặc API contract quy định cấu trúc nào được phép cùng validation nào phải chạy.
### Profile cần URI ổn định và quy trình quản trị

Hãy coi URI profile như tên ổn định của một hợp đồng ngữ nghĩa. RFC 6906 định nghĩa quan hệ <code>profile</code> để một biểu diễn công bố nó tuân theo profile nào; profile bổ sung quy ước nhưng không được thay đổi nghĩa nền của media type. RFC 6906 cho phép một biểu diễn liên kết tới nhiều profile. URI có thể chỉ làm định danh; nếu client có thể gặp profile lạ, người quản trị nên cân nhắc cho URI đó mở được một tài liệu giải thích hữu ích. Một registry như [IANA Profile URIs](https://www.iana.org/assignments/profile-uris/) có thể giúp các bên tìm profile, nhưng không phải mọi profile đều bắt buộc phải đăng ký.

Cuốn sách khuyên trả URI profile kèm response và đặt tài liệu ở một vị trí trung tâm để cả người lẫn máy dễ tìm. Sau khi client đã phụ thuộc vào một profile được công bố, tránh âm thầm đổi nghĩa làm hỏng client cũ. Nếu cần thay đổi không tương thích, tạo URI profile mới và tiếp tục giữ tài liệu cũ trong thời gian bên dùng còn cần nó. Profile càng tổng quát, nhiều service càng có thể dùng chung; profile càng đặc thù thì nhóm có thể hưởng lợi càng nhỏ. Đây là quyết định về độ rộng của contract và chi phí quản trị, không phải quy tắc rằng mọi API phải dùng một profile chung.

Với client máy–máy, profile còn đặt ranh giới cho vocabulary mà client cần hiểu: các tên property và action có thể xuất hiện cùng ý nghĩa của chúng. Media type cho biết cách đọc form; profile giúp giải thích field nào tương ứng với dữ liệu domain mà client đang có. Người có thể đọc nhãn mới rồi tự tìm giá trị phù hợp, nhưng chương trình thường không có sẵn phép suy luận đó. Vì thế, thêm một field bắt buộc có thể làm client cũ không còn gửi được yêu cầu hợp lệ. Sách cũng lưu ý rằng đọc dữ liệu thường dễ tự động hóa hơn ghi dữ liệu: khi ghi, client phải biết nguồn của từng giá trị, còn thao tác phải có semantics an toàn và rõ ràng khi gửi lặp. Profile thu hẹp bất đồng về tên và nghĩa, nhưng không tạo ra dữ liệu còn thiếu hay làm một action tự nhiên an toàn.

Một **semantic proxy** giúp đưa service cũ hoặc của bên thứ ba vào một hệ API có contract khác. Client gọi giao diện do proxy công bố; proxy chuyển request sang thao tác mà service gốc hiểu, rồi biến response về media type, vocabulary và affordance mà client dùng được. Chẳng hạn, proxy có thể đổi `firstName` thành `givenName` theo profile đã thống nhất, hoặc chuyển CSV/XML thành representation có cấu trúc. Proxy chỉ nên công bố link và action mà service gốc thật sự hỗ trợ; nó không làm thao tác phía sau tự nhiên an toàn để retry hay giàu nghĩa nghiệp vụ hơn.

| Phạm vi proxy | Khi nào hợp lý | Chi phí cần nhìn thấy |
| --- | --- | --- |
| **Custom one-off proxy**: bọc một service hoặc vài thao tác hẹp | Cần đưa một chức năng cụ thể như upload FTP ra một API có contract ổn định | Mỗi thao tác vẫn cần mapping và xử lý lỗi; giữ scope nhỏ để có thể thay proxy khi hệ gốc được thay thế |
| **Enterprise-level proxy**: dịch một nền tảng hoặc nhóm service liên quan | Tổ chức đã đầu tư vào hệ thống cũ lớn và chưa thể sửa nó | Mất nhiều thời gian xây dựng, tích hợp và bảo trì; đừng tạo lớp dịch lớn nếu chưa có nguồn lực và kế hoạch thay thế |
| **Semantic profile proxy**: chuẩn hóa media type hoặc vocabulary | Service trao đổi được dữ liệu nhưng gọi cùng khái niệm bằng tên hoặc format khác | Mapping ngữ nghĩa khó hơn đổi cú pháp; vocabulary mơ hồ và kiến thức chỉ có trong code cũ khiến proxy khó giữ đúng |

Đây là **proxy chuyển nghĩa**, khác với [service discovery và proxy định tuyến](/vi/notes/system-design/service-discovery-proxies-and-sidecars/): proxy định tuyến chọn nơi gửi request, còn semantic proxy đổi contract/representation ở ranh giới. API definition và profile của proxy mô tả giao diện gateway; chúng không tự chứng minh dữ liệu phía sau mang đúng mọi ý nghĩa domain. Các lớp dịch cũng thêm một hop và chi phí xử lý; sách cảnh báo chúng thường không phù hợp với đường đi cần throughput rất cao hoặc latency thấp, nên hãy xem đây là cầu nối có chủ sở hữu và điều kiện kết thúc.

## RDF mô tả quan hệ dữ liệu; ALPS mô tả thuật ngữ và chuyển tiếp

Recipe 5.8 đưa ra các định dạng tiêu chuẩn để chia sẻ vocabulary. Ví dụ FOAF của sách dùng RDF để nói về các thực thể và quan hệ giữa chúng: một nút là người, các cạnh biểu diễn thuộc tính như tên hoặc quan hệ `knows`. RDF là mô hình đồ thị gồm các bộ ba subject–predicate–object; Turtle, RDF/XML và JSON-LD là những cách mã hóa đồ thị đó. Vì vậy, đừng nhầm RDF với một cú pháp JSON cụ thể, hay nghĩ rằng chỉ dùng JSON-LD là API đã có hợp đồng hypermedia.

ALPS giải quyết một câu hỏi khác: profile có thể đặt tên descriptor cho dữ liệu và action, rồi mô tả các transition như `home`, `list`, `read` hoặc `filter`. Các thuộc tính `safe`, `unsafe` và `idempotent` mô tả kỳ vọng về hành vi của action để client hiểu cách tương tác; chúng không tự thi hành quyền truy cập, validation hay tính idempotent ở server. Cũng không nên đọc một action relation trong ALPS như một quan hệ dữ liệu RDF: một bên nói client có thể chuyển sang thao tác nào, bên kia nói các thực thể liên hệ ra sao.

Hydra có thể nối hai phía bằng một vocabulary RDF dành cho API hypermedia: dữ liệu vẫn biểu diễn được bằng đồ thị, đồng thời mô tả collection, operation và các affordance để client khám phá. Cầu nối này không xóa ranh giới giữa schema, profile và runtime contract; client vẫn cần media type phù hợp và server vẫn phải kiểm tra request thực tế.

ALPS vẫn hữu ích để hiểu ý tưởng profile trong ví dụ sách, nhưng tình trạng tiêu chuẩn cần nói chính xác: phiên bản mới nhất trong hồ sơ IETF là draft-07, đã hết hạn năm 2021; nó không trở thành tiêu chuẩn IETF. Hãy kiểm tra mức hỗ trợ hiện tại trước khi chọn nó cho một API mới.

## 9. Có nhiều định dạng hypermedia; không có một lựa chọn phù hợp mọi nơi

Các media type cấu trúc khác nhau về phần tử mà chúng mô tả. HTML có link và form cho trình duyệt. HAL chuẩn hóa link và embedded resource, nhưng phần HAL cơ bản không định nghĩa một bộ form/action dùng chung. SIREN có property, entity, link và action. Collection+JSON tổ chức collection, item, link, query và template. HAL-FORMS bổ sung điều khiển form cho HAL.

Tên định dạng trong sách phản ánh ví dụ và tình hình tại thời điểm xuất bản. Hãy kiểm tra [IANA Media Types Registry](https://www.iana.org/assignments/media-types), đặc tả đang dùng và khả năng thư viện client/server hiện tại. Một định dạng được đăng ký không có nghĩa mọi client đã hỗ trợ nó; một JSON API có đường dẫn trong body cũng không vì thế mà có một ngữ pháp hypermedia chung.

[SIREN](https://github.com/kevinswiber/siren) là đặc tả dự án cho một kiểu biểu diễn JSON có link và action; không gọi nó là tiêu chuẩn IETF. [ALPS](https://alps.io/spec/) là một bộ quy tắc semantic profile còn ở dạng IETF Internet-Draft; hồ sơ IETF hiện ghi draft-07 đã hết hạn năm 2021, còn Hydra đề xuất vocabulary cho API hypermedia. RDF và JSON-LD phù hợp khi cần liên kết dữ liệu theo đồ thị. Hãy chọn theo nhu cầu và toolchain thực tế, không chọn tên format chỉ vì nó có nhiều tính năng hơn.

Cuốn sách khuyến nghị công bố rõ service hỗ trợ những registered media type nào, cho consumer khám phá lựa chọn và nêu preference khi trao đổi. Tác giả thường chọn HTML làm một trong các định dạng được hỗ trợ vì trình duyệt hữu ích cho việc thử API và có nhiều parser/tooling; đây là kinh nghiệm của tác giả, không phải quy tắc rằng mọi API phải trả HTML. Khi chọn format, sách còn khuyên xem nó có grammar cho hypermedia control và có cách mở rộng an toàn hay không. Một format có thể được đăng ký mà vẫn ít thư viện hỗ trợ; mức phổ biến, cách xử lý extension, đặc tả và công cụ của client/server đều là phần của quyết định.

Recipe 5.3 còn nêu một kinh nghiệm chọn format của tác giả: thường hỗ trợ ít nhất hai định dạng, thử ba trở lên khi hợp lý, ghép một format giàu hypermedia như Collection+JSON hoặc SIREN với các lựa chọn phổ thông như JSON, XML hay CSV; HTML có thể tiện cho người phát triển thử API. Đây là gợi ý của tác giả, không phải số lượng tối thiểu hay cấu hình bắt buộc. Mỗi định dạng vẫn cần mapping, parser, kiểm tra tương thích, tài liệu và consumer thật sự có thể dùng nó.

Recipe này cũng so sánh khả năng thích ứng với model thay đổi: Collection+JSON đặt các cặp <code>name</code>/<code>value</code> trong collection <code>data</code>, còn HAL/SIREN trong cách so sánh của tác giả gắn trực tiếp hơn với các property của object. Sự khác nhau có thể ảnh hưởng việc thêm hoặc thay đổi field, nhưng không có format nào tự bảo đảm tương thích. Hãy xét grammar, quy tắc extension, schema, client đang triển khai và dữ liệu consumer cần; nhận xét so sánh của sách là đánh giá thiết kế theo các format nó bàn, không phải quy luật phổ quát cho mọi phiên bản.

### Phụ lục C là danh sách theo thời điểm xuất bản

Danh sách media type ở phụ lục phản ánh thời điểm cuốn sách được xuất bản. Nó là bản đồ để đọc ví dụ, không phải sổ đăng ký hiện tại hay khuyến nghị rằng service phải hỗ trợ mọi định dạng. Tác giả nhóm các ví dụ như sau:

| Nhóm trong phụ lục | Các định dạng được liệt kê |
| --- | --- |
| **Structured media types** | HTML, Collection+JSON, UBER, HAL, SIREN, HAL-FORMS, Atom |
| **Unstructured media types** | XML, JSON, CSV, JSON-LD |
| **Chưa đăng ký tại thời điểm viết sách** | YAML, “JSON API” |

“Structured” và “unstructured” là nhãn của danh sách trong sách; đừng hiểu “unstructured” thành JSON hay XML không có cú pháp hoặc cấu trúc. Khi chọn định dạng hôm nay, hãy kiểm tra trạng thái trong [IANA Media Types Registry](https://www.iana.org/assignments/media-types), đặc tả đang dùng và thư viện mà producer lẫn consumer thực sự hỗ trợ.

Phụ lục còn so sánh ba phần của một message: link, form/action và data body. Trong cách phân loại của tác giả, HTML, Collection+JSON và UBER chuẩn hóa cả ba; HAL tập trung vào link; SIREN mô tả link và form/action nhưng không quy định một cấu trúc data body dùng chung theo cùng ma trận. Nhận xét cuối là cách sách so sánh khả năng chuẩn hóa, không phủ nhận việc một SIREN representation có thể mang properties/entities. HAL-FORMS bổ sung form cho HAL; Profile Object Description được nêu như một phần bổ sung cho SIREN. Các phần mở rộng này lấp khoảng trống nhưng có thể làm client và server phức tạp hơn. Hãy đối chiếu phiên bản đặc tả trước khi dựa vào ma trận của một cuốn sách.

**API definition format là artifact khác với media type.** Nó mô tả contract của một service—chẳng hạn URI, method, status, body và metadata—trong khi media type quy định cách đọc một representation cụ thể. Một số format tập trung vào trao đổi HTTP request/response; một số khác mô tả message bất đồng bộ. Không nên nhầm tệp đặc tả API với định dạng body mà client nhận được. Xem thêm [thiết kế OpenAPI và schema tái sử dụng](/vi/notes/go/api-openapi-design-and-reusable-schemas/).

| Nhóm artifact trong sách | Ví dụ được liệt kê | Vai trò |
| --- | --- | --- |
| **API definition** | AsyncAPI, OpenAPI, Protocol Buffers, RAML, Schema Definition Language (tutorial), WSDL, WADL | Mô tả contract của interface cụ thể: URI, method, status, body, metadata và các chi tiết triển khai mà format hỗ trợ. Một số nhắm HTTP request/response, một số mô tả message bất đồng bộ. |
| **Semantic Profile Document** | Dublin Core Application Profiles (DCAP), Application-Level Profile Semantics (ALPS), XHTML Meta Data Profiles (XMDP) | Công bố vocabulary/ngữ nghĩa dùng trong một problem space; không thay thế đặc tả endpoint hoặc schema triển khai. |
| **Hypermedia supporting types** | Profiles for Object Description (POD), HAL-FORMS, Web Service Transition Language (WESTL) | Bổ sung các khả năng mà một số media type chưa biểu diễn thuận tiện, hoặc diễn tả metadata ở thời điểm thiết kế/xây dựng. |

Đây là danh sách trong ấn bản của sách, không phải bảng xếp hạng độ phổ biến hay khẳng định mọi format vẫn đang được duy trì. Hãy kiểm tra phiên bản, đặc tả và hỗ trợ thư viện hiện tại. Ví dụ, API REST và description format có thể phối hợp với nhau; nếu một contract dùng Protobuf qua gRPC, xem thêm [schema Protobuf và tiến hóa contract gRPC](/vi/notes/network/grpc-protobuf-schema-and-evolution/).

### Media type đã đăng ký vẫn cần contract tương thích

Media type là tên cho một kiểu biểu diễn cùng quy tắc xử lý mà người nhận cần dùng. Đăng ký media type giúp các bên tham chiếu tới một định danh và định nghĩa dùng chung; registry không chứng nhận mọi client đều hỗ trợ định dạng ấy, không bảo đảm các service hiểu cùng vocabulary, và cũng không tự làm các phiên bản tương thích ngược. HTTP cho client gửi <code>Accept</code> để nêu những biểu diễn nó muốn nhận; server chọn một biểu diễn phù hợp với request và contract; <code>Content-Type</code> trong response cho biết dạng thực tế đã gửi. Nếu service hỗ trợ nhiều định dạng, nó cần giữ parser, kiểm tra tương thích, tài liệu và ánh xạ nội dung cho từng định dạng. Tham khảo [RFC 9110 §§8.3 và 12.5.1](https://www.rfc-editor.org/rfc/rfc9110.html) và [RFC 6838](https://www.rfc-editor.org/rfc/rfc6838.html); danh sách hiện tại nằm trong [IANA Media Types Registry](https://www.iana.org/assignments/media-types).

Cuốn sách gọi HTML, Collection+JSON và UBER là ví dụ về **structured media types**: format có thể cung cấp grammar ổn định để client nhận ra các phần tử, trong khi giá trị hay nội dung cụ thể thay đổi. Ví dụ của sách biểu diễn một người bằng một <code>&lt;ul name="Person"&gt;</code> chứa các <code>&lt;li name="..."&gt;</code>. Thêm phần tử <code>emailAddress</code> có thể giữ nguyên quy tắc ngoài “một hay nhiều <code>li</code> nằm trong <code>ul</code>”; parser vẫn nhận ra hình dạng chung của message.

Đừng hiểu từ “structured” ở đây thành “HTML có cấu trúc còn JSON/XML không có”. JSON có object, array, string, number và quy tắc cú pháp; XML cũng có cấu trúc phần tử. Điều sách đang phân biệt là grammar và convention mà media type công bố cho consumer, chứ không phủ nhận cú pháp của JSON/XML. Trong ví dụ của sách, nếu consumer mô tả message là JSON object chỉ có <code>givenName</code> và <code>familyName</code>, thêm <code>emailAddress</code> làm thay đổi tập property mà validator mong đợi. JSON parser vẫn parse được object; một schema nghiêm ngặt có thể từ chối property mới, còn một consumer cho phép mở rộng có thể bỏ qua property chưa biết. Hai lựa chọn đều cần được quy định rõ.

Vì vậy hãy phân biệt **well-formed** với **valid**. Message well-formed tuân theo cú pháp và grammar của media type; message valid còn thỏa những ràng buộc schema, profile hoặc nghiệp vụ được áp dụng trong tình huống đó. Thêm nội dung có thể không đổi grammar nhưng vẫn làm một validator cũ từ chối message, hoặc ngược lại làm consumer không hiểu được nếu thay đổi grammar. Grammar ổn định giúp parser sống lâu hơn; tương thích thực tế còn đòi hỏi quy tắc cho property/element chưa biết, field bắt buộc, ý nghĩa, producer và consumer cũ. Cuốn sách đề nghị thiết kế các trao đổi thương lượng sao cho vẫn well-formed khi quy tắc về nội dung valid tiến hóa; đó là mục tiêu thiết kế, không phải bảo đảm tự có của HTML hay một media type đã đăng ký.

### Tạo media type riêng là cam kết bảo trì

Media type riêng có thể hợp lý khi tập consumer nhỏ và được kiểm soát, khi tổ chức đủ lớn để duy trì hệ sinh thái công cụ của mình, hoặc khi tổ chức dẫn dắt một domain có nhu cầu chuyên biệt. Nếu không thuộc các trường hợp đó, một format đã được dùng rộng rãi thường giảm số parser và contract riêng phải duy trì. Nếu công bố format mới, hãy mô tả grammar, semantics và cách mở rộng; đăng ký theo thủ tục phù hợp; cung cấp ví dụ, parser/tooling và hỗ trợ người dùng theo thời gian. Người khác có thể xây service dựa trên format của ta, vì vậy chi phí không dừng ở việc viết encoder ban đầu.

**Tự kiểm tra.** Client cũ chấp nhận object Person đúng hai property rồi server thêm <code>emailAddress</code>. JSON có parse được không? Consumer có chấp nhận không? JSON parser vẫn đọc được object; kết quả bước kiểm tra tiếp theo phụ thuộc schema hoặc chính sách unknown-field. Tương tự, grammar HTML có thể còn nguyên trong ví dụ trên nhưng ứng dụng cũ vẫn có thể từ chối hoặc bỏ qua element mới. Muốn thay đổi an toàn, contract phải nói rõ cách consumer xử lý phần mở rộng và khi nào một field trở thành bắt buộc; xem thêm bài [mô hình dữ liệu API và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/).


Figure 11.5 trong *The Design of Web APIs, Second Edition* đặt cùng một lệnh chuyển tiền cạnh nhau ở dạng JSON thuần, HAL và Siren. JSON thuần có thể chứa mã lệnh, tài khoản nguồn, người nhận và số tiền nhưng không nói theo một grammar chung rằng các giá trị đó liên kết đến đâu hay có thể thực hiện hành động gì. HAL giữ nguyên phần dữ liệu, rồi thêm <code>_links</code>: relation <code>self</code> trỏ về lệnh hiện tại, còn <code>source</code> và <code>destination</code> trỏ đến tài khoản và beneficiary liên quan. Cách này bổ sung đường điều hướng mà không phải đổi nội dung nghiệp vụ thành cấu trúc link mới.

Siren dùng một cấu trúc khác: <code>properties</code> chứa dữ liệu, <code>links</code> là danh sách quan hệ, còn <code>actions</code> có thể mô tả thao tác như <code>cancel</code>, method <code>DELETE</code> và target. Siren cũng có thể dùng cùng ý tưởng để biểu diễn link phân trang. Hai định dạng không tương thích chỉ nhờ cùng dùng JSON; consumer cần parser và semantics đúng media type mà server công bố. Chọn HAL khi link/embedded resource là đủ; chọn Siren khi client thật sự cần action và cách gửi của action. Nếu ứng dụng không cần navigation động, JSON thuần cùng tài liệu tốt vẫn có thể phù hợp hơn.

## 10. Theo một đơn hàng qua phản hồi thật

Giả sử client lấy biểu diễn SIREN của đơn <code>ord_4821</code>. Ví dụ dưới đây minh họa cấu trúc cần đọc; tên host và action là hợp đồng giả định của ứng dụng:

~~~json
{
  "class": ["order"],
  "properties": {
    "orderNumber": "ord_4821",
    "status": "awaiting_payment"
  },
  "links": [
    {
      "rel": ["self"],
      "href": "https://api.example.test/orders/ord_4821"
    }
  ],
  "actions": [
    {
      "name": "cancel-order",
      "method": "POST",
      "href": "https://api.example.test/operations/cancel/ord_4821",
      "type": "application/x-www-form-urlencoded",
      "fields": [
        { "name": "reason", "type": "text" }
      ]
    }
  ]
}
~~~

Client gửi <code>GET</code> tới tài nguyên đơn với <code>Accept: application/vnd.siren+json</code>. Sau khi kiểm tra response thực sự có <code>Content-Type: application/vnd.siren+json</code>, parser đọc property, link và action theo SIREN. Nếu nghiệp vụ client cần hủy đơn, nó tìm action có vocabulary name <code>cancel-order</code>, lấy method và target đã công bố, rồi mã hóa <code>reason=duplicate</code> theo action <code>type</code>.

Giá trị <code>name</code> giúp ứng dụng nhận ra hành động domain mà nó hiểu. Client không nên đoán URL từ mã đơn; URL action nằm trong phản hồi hiện tại. Định dạng chỉ mô tả cách gửi request. Nó không tự giải thích chính sách hủy hoặc tự cấp quyền cho người gọi.

## 11. Server chỉ nên công bố hành động có ý nghĩa ở trạng thái hiện tại

Nếu đơn đang <code>awaiting_payment</code>, service có thể đưa action hủy vào biểu diễn. Sau khi đơn được giao, response tiếp theo có thể không còn action đó. Nhờ vậy, client có thể dựng giao diện theo những khả năng server đang công bố thay vì tự suy ra từ một danh sách nút tĩnh.

Đây là affordance: tín hiệu trong ngữ cảnh hiện tại cho biết có thể thực hiện tương tác nào. Nó không phải lời hứa rằng thao tác chắc chắn sẽ thành công đến thời điểm client gửi request. Một nhân viên khác có thể giao đơn trong khoảng giữa GET và POST; quyền có thể bị thu hồi; dữ liệu có thể đã đổi.

Server phải kiểm tra lại quyền trên đối tượng và điều kiện nghiệp vụ tại lúc nhận request; chỉ ẩn link không đủ để bảo vệ tài nguyên. Nếu đơn vừa chuyển sang trạng thái không thể hủy, server trả kết quả theo contract—chẳng hạn lỗi nghiệp vụ hoặc <code>409 Conflict</code> nếu API chọn quy ước đó. Không có chuẩn hypermedia nào bắt buộc mọi ứng dụng dùng cùng status cho tình huống này. [OWASP API1:2023](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) nhấn mạnh rằng API phải kiểm tra quyền trên từng đối tượng được truy cập.

## 12. Action bên ngoài không cần trùng với hàm bên trong

Đơn giản hóa contract bằng cách xuất nguyên tên hàm nội bộ thường tạo ra một API khó thay đổi. Bên trong hệ thống, hủy một đơn có thể kiểm tra trạng thái thanh toán, nhả giữ hàng, ghi audit và phát sự kiện. Client chỉ cần một khái niệm nhất quán: <code>cancel-order</code>.

Handler có thể parse action request, xác thực, rồi gọi use case hủy đơn. Use case phối hợp các quy tắc nghiệp vụ; repository và adapter làm việc với hệ thống ngoài. Nếu quy trình nội bộ đổi, adapter vẫn có thể giữ cùng vocabulary và biểu diễn bên ngoài. Ngược lại, nếu client cần thêm bước phê duyệt, API có thể công bố affordance mới mà không đưa tên queue hay method nội bộ ra ngoài.

Với Go, giữ model/entity/DTO là dữ liệu thuần; đặt validation và chuyển trạng thái ở handler/use case/service theo ranh giới mà ứng dụng đã chọn. Cấu trúc wire format chỉ là cách chuyển dữ liệu qua mạng, không phải nơi giấu logic nghiệp vụ.

Recipe 5.4 cho thấy API không cần xuất nguyên tên hàm hay tham số nội bộ. Một hàm có thể nhận <code>fname</code>/<code>lname</code>, trong khi action công khai dùng <code>givenName</code>/<code>familyName</code> theo vocabulary đã chọn; adapter dịch giữa hai bên. Form <code>approveUser</code> minh họa một operation có thể tương ứng gần với một hàm, nhưng điều đó không bắt buộc. Khi một use case cần nhiều bước nội bộ, API có thể thiết kế một action có ý nghĩa với consumer rồi để service điều phối phần cài đặt bên trong. Bài [workflow qua resource và action](/vi/notes/go/api-hypermedia-workflows-and-progress/) giải thích cách mô hình hóa toàn flow và những ranh giới trạng thái của nó.

Ví dụ <code>declineContract</code> làm rõ ranh giới ấy. Consumer gửi một ý định có nghĩa với nghiệp vụ cùng <code>reviewerName</code>, <code>reasonCode</code> và <code>comments</code>. Phía sau action này, hệ thống ghi log từ chối, cập nhật customer, contract, sales representative và reviewer, rồi gọi cơ quan <code>nationalCredit</code> bên ngoài. Một số thay đổi ở service nội bộ, một số qua mạng; client không cần biết tên hàm hay thứ tự triển khai của từng service.

Đây là cách gom giao diện, không phải lời hứa rằng sáu hiệu ứng cùng commit hoặc cùng rollback. Ví dụ trong sách nói rõ nó chưa xử lý lỗi và cập nhật thất bại; đội triển khai vẫn phải thiết kế partial failure, retry, đối soát và compensation theo nghiệp vụ. Nếu client phải điền dữ liệu qua nhiều chặng dài, có thể biểu diễn phần nhập liệu như một WIP rồi mới submit; Recipe 7.10 và bài workflow mô tả vòng đời đó.

Cùng trang này, sách dùng form HAL-FORMS để tránh đưa tham số boolean nội bộ ra contract. <code>approveUser(bool)</code> có thể nhận lựa chọn công khai <code>No</code>/<code>Yes</code>; adapter ánh xạ lựa chọn đó về bool. Nếu sau này cần trạng thái <code>Pending</code>, API có thể thêm lựa chọn có nghĩa mà không biến cờ true/false thành một quy ước khó mở rộng. Đặt phép ánh xạ tên và giá trị ở một chỗ có chủ đích giúp tránh để từng handler tự diễn giải contract khác nhau.

## 13. Chuyển trạng thái bằng giá trị khác với gửi tham chiếu

Khi một service gọi cần đưa state cho service khác, có ba cách chính trong ví dụ của Cookbook:

| Cách chuyển | Hợp với trường hợp nào | Điều cần tính đến |
| --- | --- | --- |
| **Gửi giá trị qua form hiện có** | Tập dữ liệu nhỏ, chẳng hạn địa chỉ gửi vào service kiểm tra mã bưu chính | Ít bước và ít phụ thuộc ngoài, nhưng request lớn dần theo payload. |
| **Thêm thao tác import/export** | Cần chuyển tập dữ liệu lớn hoặc muốn nêu rõ lúc nhập/xuất | Hai phía cần thống nhất cách gọi, dữ liệu được nhập/xuất và kết quả của thao tác. |
| **Gửi tham chiếu** | Dữ liệu đã nằm ở một resource mà service nhận có thể truy cập | Chia sẻ URI và thống nhất trước về format, quyền truy cập, phiên bản và thời gian tồn tại. |

FORM hypermedia có thể mang các giá trị thẳng trong request; đây thường là cách trực tiếp nhất cho tập nhỏ và không cần một session stateful đã có từ trước. Import/export có thể là operation tường minh, hoặc được thêm vào một action hiện có nếu nghĩa của action đó cho phép. Đừng buộc client tạo cơ chế upload/import chung khi một form nhỏ đã đủ.

Với tập lớn, API có thể trả link đến resource đã chuẩn bị rồi để bên nhận lấy dữ liệu. Khi đó hai service phải hiểu cùng một địa chỉ và cách lưu/đọc dữ liệu; URI không tự cấp credential, giữ resource tồn tại hay chỉ ra version nào cần đọc. Chuyển theo giá trị dễ quan sát nhưng tăng kích thước request; chuyển theo tham chiếu giảm sao chép payload nhưng thêm phối hợp về quyền, vòng đời và format. Chọn theo kích thước cùng năng lực kết nối của service nhận.

Để API có thể được dùng như một phần của giải pháp lớn hơn, operation cũng nên độc lập và stateless khi domain cho phép: nhận dữ liệu cần thiết, thực hiện công việc, trả kết quả mà không giả định chỉ một ứng dụng “sở hữu” service. Ví dụ kiểm tra mã bưu chính có thể nhận địa chỉ trong request và trả mã tương ứng. Nếu công việc thực sự cần giữ state giữa nhiều lần gọi, hãy mô tả state đó thành resource và nêu rõ vòng đời thay vì dựa vào session ẩn.

Tham chiếu chỉ hoạt động khi hai service có thể truy cập URI, hiểu media type/vocabulary liên quan và có credential phù hợp. Người gửi cần biết bên nhận sẽ đọc phiên bản nào của dữ liệu; bên nhận cũng cần biết tài nguyên có tồn tại đủ lâu và có thể truy cập từ môi trường của nó hay không. Một URI không tự chia sẻ quyền, tính bền vững hay một bản snapshot bất biến.

Chuyển theo giá trị dễ nhìn thấy và ít phụ thuộc vào việc giữ tài nguyên trung gian, nhưng request có thể lớn. Chuyển theo tham chiếu giảm lượng dữ liệu sao chép nhưng tạo thêm phụ thuộc về quyền truy cập, thời gian tồn tại, định dạng và trạng thái. Hãy chọn theo kích thước, vòng đời và khả năng kết nối của dữ liệu.

Ví dụ giỏ hàng trong Recipe 3.7 làm rõ ba lựa chọn. Một form có thể gửi thẳng `cartId` và `cartName` nếu tập dữ liệu nhỏ. Với collection lớn hơn, service có thể công bố `doCartImport` và `doCartExport`; hai phía phải thống nhất tên field, nội dung và hình dạng collection trước khi tích hợp. Cách gửi tham chiếu dùng một URL trỏ tới state đã lưu, kèm media type và vocabulary mà bên nhận có thể đọc. Nó tránh chép cả collection vào request nhưng chỉ chạy khi bên nhận thực sự truy cập được resource ấy.

Ví dụ upload trong sách còn cho thấy service đích có thể yêu cầu xác thực trước khi nhận dữ liệu: response `401 Unauthorized` kèm `WWW-Authenticate` khiến client gửi lại request với credential. Khi thành công, response công bố media type của biểu diễn và link tới profile ALPS. Profile giúp client nhận ra vocabulary dự kiến; nó không thay thế kiểm tra permission hoặc validation ở service nhận.

Luồng gửi file từ trình duyệt còn chịu quy tắc cross-origin của browser. CORS quyết định JavaScript ở một origin có được đọc response cross-origin hay không; một số request còn cần preflight để browser hỏi server trước khi gửi request thật. CORS không phải authorization nghiệp vụ và không áp dụng cho lời gọi service-to-service. Nếu cần xác thực hay phản hồi một danh tính ở service đích, sách gợi ý để bước chuyển trả về redirect đến đích đó thay vì bắt service trung gian điều phối nhiều bước.

Khi có thể, hãy để affordance chứa thao tác chuyển state thành một lần tương tác trực tiếp. Một chuỗi gọi API trung gian làm tăng số nơi phải phối hợp và tạo thêm điểm có thể lỗi; thêm bước chỉ khi domain thật sự cần nó.

## 14. Hypermedia giúp đổi đường đi; vocabulary vẫn phải được quản trị

Server có thể đổi URL action và client vẫn chạy nếu client nhận action từ biểu diễn mới. Nhưng nếu server đổi tên <code>cancel-order</code> thành một từ mà client không biết, client vẫn không hiểu đó là thao tác nào. Hypermedia giảm một loại phụ thuộc—địa chỉ được hard-code—chứ không loại bỏ mọi phụ thuộc ngữ nghĩa.

Để evolve an toàn, đừng lấy đi control đang được client dùng mà chưa có lộ trình chuyển đổi; đừng đổi nghĩa của một định danh đã công bố; và đừng bắt client xử lý trường bắt buộc mới nếu những client cũ không thể hiểu nó. Thêm control tùy chọn thường dễ tương thích hơn, nhưng chỉ khi client được phép bỏ qua control chưa biết và server vẫn duy trì hành vi cũ trong giai đoạn chuyển tiếp.

Một vocabulary có phiên bản hoặc URI profile giúp mô tả phạm vi nghĩa, nhưng URI đẹp không thay cho quy trình review, thời gian hỗ trợ client cũ, changelog và kiểm thử tương thích. Phần chi tiết về chiến lược versioning và deprecation nằm trong [bài evolution API](/vi/notes/go/api-evolution-versioning-and-deprecation/).

## 15. Link được gửi về không đồng nghĩa với quyền được gọi

Client không nên hiểu việc nhìn thấy một URL là giấy phép truy cập. Server phải xác thực principal, scope, quyền trên tài nguyên và trạng thái nghiệp vụ ở mỗi request. Response có thể lọc affordance theo người gọi, nhưng kết quả đó vẫn có thể cũ hoặc bị thay đổi trước khi action chạy.

Link cũng là dữ liệu đến từ mạng. Client dùng credential cần kiểm soát origin của target trước khi gửi token hoặc header nhạy cảm, và cần đặt chính sách cho redirect. Nếu client chấp nhận mọi URL bất kỳ từ response rồi tự đính kèm bearer token, kẻ tấn công có thể tìm cách khiến token rời khỏi API tin cậy.

Ở phía server, validate giá trị form như mọi input không tin cậy khác. Kiểm tra ở giao diện chỉ làm trải nghiệm dễ hơn; nó không đảm bảo request hợp lệ, được phép hoặc còn áp dụng được.

## 16. Khi nào cách này đáng dùng?

Hypermedia có ích khi client cần đi qua các tài nguyên có trạng thái thay đổi, khi server muốn đổi vị trí hoặc đưa ra bước tiếp theo theo ngữ cảnh, và khi client có thư viện biết parse media type cùng vocabulary của domain. Nó đặc biệt hữu ích cho client tổng quát hoặc các nhóm phát hành độc lập.

Nếu chỉ có một vài client nội bộ, cùng team và cùng lịch phát hành, OpenAPI với client sinh mã có thể dễ xây dựng, kiểm thử và vận hành hơn. Hypermedia đòi hỏi một format client hiểu, định danh ổn định, cách quản trị vocabulary và quy tắc bảo mật target. Đừng thêm affordance động chỉ để tránh viết tài liệu hoặc vì muốn URL trông “RESTful”.

### Ổn định ở service, linh hoạt ở client

Một API ổn định giữ những lời hứa mà consumer đang dựa vào; **evolvability** là khả năng bổ sung năng lực phía sau giao diện mà vẫn giữ được các lời hứa ấy. Client lại có mục tiêu khác: hoàn thành một công việc cụ thể nhưng chịu được một số thay đổi tương thích của service. Điều này không có nghĩa service phải bất biến hay client phải xử lý mọi thay đổi.

| Thực hành | Phần client dựa vào | Nó giúp gì? | Giới hạn |
| --- | --- | --- | --- |
| **Protocol và media type** | Quy tắc trao đổi và phân tích message | Tách client khỏi một URL hoặc schema lưu trữ cụ thể. | Client vẫn phải hỗ trợ protocol và format; abstraction thiếu tooling có thể khó dùng. |
| **Link và form ở runtime** | Target, method, encoding và input được response công bố | Service có thể đổi đường đi hoặc đưa ra bước khác theo trạng thái. | Client phải biết cách xử lý control; response có thể cũ, thiếu hoặc không hợp lệ khi submit. |
| **Vocabulary có nghĩa chung** | Relation, class và action mà client cần nhận ra | Hai implementation khác nhau vẫn có thể thống nhất ý nghĩa ở ranh giới. | Đổi tên hoặc đổi nghĩa không tương thích vẫn làm client cũ không hiểu. |
| **Thiết kế cho máy giao tiếp với máy** | Message tường minh, định danh và quy tắc có thể kiểm tra | Tương tác không cần con người giải thích từng bước bằng giao diện trực quan. | Máy có thể parse đúng cấu trúc nhưng vẫn hiểu sai domain nếu vocabulary mơ hồ. |

Ví dụ, client lấy response của đơn hàng rồi nhận action <code>cancel-order</code>. Nếu service chuyển target sang URL khác nhưng vẫn giữ media type, vocabulary và quy tắc submit mà client hiểu, client có thể theo target mới. Nếu service đổi nghĩa <code>cancel-order</code>, bỏ format cũ mà không có chuyển đổi, hoặc thay field bắt buộc theo cách không tương thích, link động không cứu được client. Độ bền ở đây có điều kiện: contract chung phải còn được hiểu.

Độ trừu tượng cao thường giúp dùng lại cùng client ở nhiều service, nhưng cũng làm client khó hiểu nếu thiếu chuẩn, thư viện và công cụ hỗ trợ. Ngược lại, một client sinh mã từ schema hoặc URL cụ thể có thể rất tiện khi API ổn định và nhóm phát hành phối hợp; nó chỉ kém linh hoạt khi những chi tiết mà code sinh ra phụ thuộc thay đổi. Hãy chọn mức abstraction theo số consumer, nhịp phát hành và loại thay đổi cần chịu được, thay vì mặc định cách nào cũng tốt hơn.

### Client theo workflow do service mô tả hoặc tự điều phối

Một client viết cứng chuỗi <code>customer → contact → agreement → review</code> sẽ phải cập nhật khi service chèn thêm bước như kiểm tra tín dụng. Sách phân biệt hai cách để client thích nghi với luồng nhiều bước:

| Cách tổ chức | Ai quyết định bước tiếp theo? | Client làm gì? | Điểm cần giữ rõ |
| --- | --- | --- | --- |
| **Service mô tả workflow** | Service đang xử lý công việc | Đọc resource đang làm dở, lấy các action hiện có rồi gửi request theo metadata của từng action cho tới khi không còn bước. | Service giữ quyền chọn thứ tự và số bước; client vẫn phải hiểu action, vocabulary và dữ liệu cần điền. |
| **Client sở hữu choreography** | Client hoặc cấu hình workflow của nó | Ghép các service độc lập bằng các URL bắt đầu và tham số; với từng service, đọc action runtime rồi thực hiện. Client quyết định khi nào công việc của mình hoàn tất. | Các service không biết nhau; client chịu trách nhiệm giữ trình tự và mục tiêu chung. |

Hai cách này không giống nhau: ở cách đầu, service công bố công việc cần làm lúc này; ở cách sau, client kết hợp các service để đạt mục tiêu của riêng nó. Metadata giúp tránh hard-code từng URL hay method, nhưng không tự tạo giao dịch nguyên tử giữa nhiều service. Để đọc sâu hơn về resource tiến độ, công việc dài hạn và lỗi giữa chừng, xem [workflow qua resource và action](/vi/notes/go/api-hypermedia-workflows-and-progress/).

### Hypermedia tạo khoảng an toàn cho thay đổi, nhưng không xóa thay đổi dây chuyền

Một service sống lâu sẽ thay đổi. Nếu client đã biết cách đọc một media type và profile, control có thể cho service đổi URL, method, format hoặc parameter mà client hỗ trợ, trong khi giữ các quy tắc chung đủ ổn định. Đó là một vùng an toàn có điều kiện; đổi nghĩa vocabulary, bỏ field bắt buộc theo cách không tương thích hoặc đưa control client không hiểu vẫn có thể làm hỏng luồng.

Phụ thuộc giữa các service còn tạo một đường lan truyền riêng: một thay đổi ở service được gọi có thể buộc service gọi nó phải đổi giao diện của chính mình. Sách nhắc đến registry và tự động tích hợp trong môi trường khép kín như Kubernetes như một cách để service được cấp quyền tìm metadata của nhau và phối hợp thay đổi. Đó là cơ chế discovery và tự động hóa quanh service, không phải bảo đảm do hypermedia link tự tạo; xem thêm [service discovery, proxy và sidecar](/vi/notes/system-design/service-discovery-proxies-and-sidecars/).

Giữ phiên bản cũ đủ lâu có thể cho consumer tự nâng cấp theo lịch của mình; loại bỏ nó quá sớm lại ép nhiều client cập nhật cùng lúc. Khi một ứng dụng gọi nhiều API có lịch thay đổi khác nhau, việc chạy theo các lần nâng phiên bản có thể trở thành công việc liên tục. Phần kế tiếp của sách bắt đầu từ trang 59 và sẽ bàn các nguyên tắc ổn định cụ thể; ở đây chỉ chốt vấn đề mà trang 58 đặt ra: cần thiết kế khả năng thay đổi ngay từ hợp đồng công khai.

Các mục tiêu mà sách nhấn mạnh—khám phá, mở rộng, composition, evolution và longevity—là hướng thiết kế để tăng khả năng tương tác giữa những bên ít phối hợp. Chúng không phải cam kết rằng mọi API dùng link động sẽ tự động đạt được tính mở rộng hay tương thích.

Chương mở đầu cô đọng mục tiêu thành việc dùng tầm với của Web để đáp ứng nhu cầu mà nhà thiết kế chưa biết trước, cho những người hoặc hệ thống chưa từng gặp. Đây là một phương hướng thiết kế; kết nối toàn cầu không tự giải quyết quyền truy cập, vocabulary, tương thích hay độ tin cậy.

### Ba quy tắc để giữ lời hứa của API

Ở đầu phần này, Cookbook tóm tắt cách bảo vệ client đang dùng API bằng ba quy tắc: **không lấy đi điều đã công bố**, **không đổi nghĩa của điều cũ**, và **chỉ thêm khả năng mới theo cách client cũ có thể bỏ qua**. Đây là cách diễn đạt một mục tiêu tương thích; một field mới vẫn có thể làm hỏng client dùng parser quá nghiêm, nên contract cần nói rõ cách xử lý property chưa biết.

“Đừng sửa action cũ; hãy thêm action mới” là một ứng dụng cụ thể. Một action lọc danh sách đã có thể dùng từ nhiều năm; khi muốn cho client chọn `page-size`, service có thể công bố một action mới và giữ action cũ nguyên nghĩa. Đừng chỉ thêm `page-size=100` vào form cũ rồi cho rằng mặc định đó tương đương hành vi trước đây: consumer có thể dựa vào cách kết quả cũ được trả về. Ví dụ in trong sách mô tả giới hạn cũ là tối đa 100 bản ghi nhưng ngay sau đó nói client có thể phụ thuộc vào hơn 100; hai chi tiết này không khớp. Vì vậy, bài học đáng tin cậy là giữ nguyên hành vi quan sát được của action cũ, không lấy con số 100 trong ví dụ làm quy tắc chung.

Sách khuyên xem API như một lời hứa dài hạn, gần như không nên phá vỡ. Điều đó không buộc một service phải tồn tại mãi: khi cần ngừng contract, provider phải có đường thông báo, chuyển đổi và thời gian nâng cấp phù hợp với consumer, thay vì âm thầm đổi hành vi.

Recipe 3.11 áp dụng nguyên tắc này cho interface hypermedia: URL, method và input của action cũng là phần client quan sát được. Form động giúp client khám phá khả năng mới theo trạng thái hiện tại và giảm việc đóng cứng danh sách tham số trong code; tuy nhiên, nó không làm một input bắt buộc mới trở thành tương thích với client đã dùng action cũ. Hãy giữ action cũ nguyên nghĩa, thêm action mới khi cần input bắt buộc, hoặc thêm input tùy chọn có mặc định bảo toàn hành vi cũ. Runtime discovery hỗ trợ tiến hóa, còn chính sách tương thích vẫn phải bảo vệ contract đã phát hành.

Ví dụ `processOrder` và `ProcessSalesRepOrder` cho thấy ích lợi cụ thể của cách này: server giữ form cũ và công bố thêm form mới có field bắt buộc `salesRep`; client cũ có thể bỏ qua affordance mới, còn client đã nâng cấp chọn action phù hợp. Với field tùy chọn như `regions=all`, server vẫn phải áp dụng mặc định khi field bị lược khỏi request. Vì một client có thể phụ thuộc vào bất kỳ hành vi nào nó quan sát được, đừng kỳ vọng tài liệu sẽ tự cập nhật các ứng dụng đã triển khai; kiểm tra consumer cũ với interface mới là một tín hiệu, không phải cam kết bao phủ hết mọi consumer.

### Năm nguyên tắc trong phụ lục và điều chúng không hứa hẹn

Phụ lục A cô đọng hướng thiết kế của sách thành việc dùng tầm với của Web để giải quyết nhu cầu chưa biết trước, cho những người hoặc hệ thống ta chưa từng gặp. Tác giả tách hướng đi ấy thành năm nguyên tắc. Hãy xem chúng như câu hỏi để soi hợp đồng và ranh giới service, không phải bảo đảm tự có khi thêm link.

| Nguyên tắc | Hệ quả khi thiết kế | Giới hạn cần nhớ |
| --- | --- | --- |
| **Khám phá và tầm với (Discovery)** | Dùng message, giao thức và vocabulary đủ quen thuộc để bên khác có thể tìm, hiểu rồi dùng hoặc kết nối giải pháp. | Web có thể truy cập không có nghĩa service được công khai, tự được tìm thấy, an toàn hay hữu ích với mọi client. |
| **Mở rộng (Extension)** | Công bố resource và affordance có ý nghĩa để người khác có thể giải quyết cách dùng mà người thiết kế chưa dự đoán. | Không cần xây một “generic service” cho mọi tình huống hoặc phơi bày mọi thao tác nội bộ. |
| **Ghép nối (Composition)** | Giúp các service và con người chưa quen nhau phối hợp an toàn để giải quyết một vấn đề chung. | Cần contract, vocabulary, quyền truy cập và quy tắc lỗi đủ rõ; statelessness hay hyperlink không tự tạo ra các điều đó. |
| **Tiến hóa (Evolution)** | Tạo ranh giới để thành phần có thể được triển khai và thay đổi độc lập trong thời gian dài. | Shared state, phụ thuộc ngầm và contract không tương thích vẫn có thể buộc nhiều bên đổi cùng nhau. |
| **Tuổi thọ (Longevity)** | Chấp nhận rằng dữ liệu, tính năng và contract sẽ đổi; chuẩn bị cách duy trì, chuyển đổi và kết thúc hỗ trợ. | Không phải hệ thống nào cũng cần tồn tại hàng chục năm, và không thiết kế nào hứa tương thích mãi mãi. |

Sách nhắc rằng thành phần cũ có thể tiếp tục được dùng dù đã bị xem là lỗi thời, còn thành phần mới có thể được dùng theo cách người tạo ra nó không nghĩ tới. Thiết kế cho sự tiến hóa giúp giảm bất ngờ và chi phí thay đổi; nó không làm thay đổi biến mất.

## 17. Client nên làm gì khi gặp control lạ hoặc không có control?

Client cần biết những action nào có ý nghĩa với công việc của nó. Với một response mới:

1. Chọn parser theo <code>Content-Type</code>, không đoán chỉ từ URL.
2. Đọc relation, class và action name theo vocabulary đã biết.
3. Nếu có action phù hợp, dùng method, target, encoding và field metadata mà media type công bố.
4. Nếu không có action cần thiết, giữ nguyên trạng thái client và trình bày lựa chọn khác phù hợp; đừng tự ghép một URL “có vẻ đúng”.
5. Xử lý status, lỗi và response body theo contract HTTP/API.

Một client tổng quát có thể hiện mọi action cho người dùng, nhưng client nghiệp vụ thường chỉ thực hiện các vocabulary mà nó hiểu. Không hiểu action mới không có nghĩa action ấy nên được thực thi một cách mù quáng.

## 18. HyperCLI trong sách làm ví dụ cho client hiểu media type

HyperCLI là một HTTP client dạng shell/REPL có thêm ngôn ngữ lệnh để đi theo API hypermedia. Nó hiểu một số representation như Collection+JSON, SIREN và HAL; lệnh có thể cấu hình request, đọc response, trích link/action và nối nhiều bước thành script. Vì thế, ví dụ không chỉ là “gửi GET”: client parse đúng media type rồi mới biết link, form và dữ liệu nằm ở đâu.

| Nhóm việc | Ví dụ trong phụ lục | Vai trò của client |
| --- | --- | --- |
| **Bắt đầu tương tác** | `GOTO` và các lựa chọn URL, relation, ID, name hoặc JSONPath | Đi từ một entry point hoặc control đã nhận; client không cần tự đoán mọi đường dẫn. |
| **Tạo request** | Cấu hình method, query, body, `Accept`, profile, form, encoding và header | Tạo request theo metadata của action và media type; server vẫn kiểm tra quyền và trạng thái khi nhận request. |
| **Xác thực** | Cấu hình OAuth hoặc Basic rồi chọn credential cho request | Cho thấy authentication là một phần của HTTP client; file config và script không nên bị xem là nơi an toàn để chia sẻ secret. |
| **Quan sát kết quả** | Xem request/response, status, URL, content type, metadata và headers | Tách lỗi tạo request, negotiation và response parsing khi gỡ lỗi. |
| **Đọc representation có kiểu** | Nhóm lệnh cho Collection+JSON, HAL, SIREN và các format khác | Trích link, item, query, template, action, entity hoặc property bằng parser phù hợp với media type đã nhận. |
| **Tổ chức phiên làm việc** | Stack LIFO, biến local, file lệnh và plug-in | Giữ dữ liệu giữa các bước, tự động hóa một chuỗi tương tác và thêm parser/command; đây là tiện ích của HyperCLI, không phải hành vi HTTP chuẩn. |

Trong ví dụ “Hello, Hyper!”, người dùng bắt đầu từ một URL, nhận response có status và <code>Content-Type</code>, rồi có thể xem lại request, response hoặc metadata. Script HyperLANG đặt các lệnh trong file để chạy lại một chuỗi thao tác. Bảng command của sách còn cho thấy lệnh có thể chọn relation hoặc form, điền dữ liệu, gửi request, đẩy response lên stack, rồi truy vấn cấu trúc bằng JSONPath/XPath. Giá trị của ví dụ nằm ở kiến trúc client: giao thức HTTP, parser theo media type, bộ điều khiển action, trạng thái cục bộ và lớp lệnh tiện dụng được tách thành các vai trò.

Trong phần cuối bảng, các lệnh cho PRAG còn trích xuất danh sách item, lọc node theo ID/tag/relation/name và truy vấn bằng path. Đây là adapter của HyperCLI cho representation PRAG trong phiên bản sách, không phải một vocabulary mà client có thể dùng với mọi JSON; parser vẫn phụ thuộc đúng media type và cấu trúc response.

Các URL mẫu, tên package, câu lệnh cài đặt và bảng lệnh phản ánh phiên bản HyperCLI tại thời điểm viết sách. Đừng dùng chúng như hướng dẫn cài đặt hiện tại. HyperCLI và một số media type có thể đã thay đổi hoặc không còn được toolchain hỗ trợ; hãy kiểm tra repository, phiên bản, đặc tả và khả năng của thư viện nếu muốn dùng một công cụ tương tự.

## 19. Tự kiểm tra bằng một thay đổi trạng thái

Client tải response của đơn và thấy action <code>cancel-order</code>. Trước khi nó gửi request, nhân viên hỗ trợ đã giao đơn. Client nên làm gì?

Đừng chỉ ẩn nút rồi kết luận request an toàn. Client có thể giữ màn hình cũ trong chốc lát, nhưng server phải kiểm tra lại trạng thái khi nhận action và từ chối theo contract nếu đơn không thể hủy. Sau response mới, client tải hoặc dùng biểu diễn mới để đồng bộ giao diện. Action được công bố là căn cứ cho lựa chọn tại thời điểm đọc response, không phải khóa giữ trạng thái.

## 20. Tự kiểm tra: URL action khác gì đường dẫn được hard-code?

Một URL action đến từ biểu diễn hiện tại, kèm ngữ cảnh và metadata mà media type quy định. Client có thể tiếp tục làm việc khi server đổi target URL nhưng giữ nguyên vocabulary và cách mô tả action. Đường dẫn hard-code được lắp từ một mẫu trong code nên server thường phải giữ cấu trúc ấy hoặc phối hợp phát hành client mới.

Điều đó không làm URL trong response thành bí mật hay xóa contract. Client vẫn cần hiểu vocabulary, media type, request semantics và chính sách bảo mật; server vẫn phải authorize và validate mỗi request.

## 21. Mô hình cần nhớ

- **Media type** cho biết cấu trúc và cách đọc biểu diễn.
- **Vocabulary** cho biết tên property, relation và action có nghĩa gì với domain.
- **Profile** công bố thêm quy ước ngữ nghĩa mà không thay nghĩa nền của media type.
- **Affordance** cho client biết bước nào có thể thử từ ngữ cảnh hiện tại.
- **Server** vẫn là nơi quyết định quyền và trạng thái có cho phép thao tác tại thời điểm request hay không.

### Nguồn đọc thêm

- *The Design of Web APIs, Second Edition*, §11.4.3–11.4.6, physical PDF pp.299–301 (printed pp.261–263): Figure 11.5’s plain JSON/HAL/Siren comparison, media-type negotiation, preservation of subject data, browsing trade-offs, and client/server library compatibility.


- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, chương 1–2, physical PDF pp.27–64: mô hình hypermedia, vocabulary và affordance; information architecture; binding giữa URL/object với protocol/media type; metadata runtime, semantic profile, workflow lấy hướng từ service hoặc client; find-and-bind; và nguyên tắc ổn định khi API thay đổi theo thời gian.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chương 3, Recipes 3.1–3.4, physical PDF pp.81–96: registered/structured media type, tương thích lâu dài, vocabulary đã công bố, semantic profile, ALPS, cùng các quy tắc thiết kế và quản trị profile. Recipes 3.5 và 3.7, physical PDF pp.97–107, bổ sung form/action runtime, thay đổi context, cách chuyển state giữa service, ví dụ import/export, pass-by-reference và giới hạn CORS của trình duyệt. Recipe 3.11, physical PDF pp.119–122, áp dụng nguyên tắc tương thích cho URL, method, input, action mới và client cũ trong thời gian chuyển đổi. Appendix D là hướng dẫn HyperCLI theo ấn bản sách, không phải chuẩn hiện hành; các phần liên quan khác gồm Chương 1–2 và Recipes 5.1, 5.4, 5.7–5.8.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5 opening and Recipe 5.1, physical PDF pp.187–191: the stability/evolvability frame, publishing at least one stable URL, human-readable documentation, <code>Link</code> headers and body links, the <code>home</code> relation example, redirecting a moved service, and the maintenance cost of promising multiple stable URLs.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipes 5.3–5.4, physical PDF pp.195–204: structured response formats and content selection; mapping external action names and enumerated form values to internal functions; and designing one public action for a use case that may have several local and remote effects. The `declineContract` example explicitly leaves error and failed-update handling out of scope; it does not establish atomicity.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipes 5.7–5.8, physical PDF pp.214–224: publishing a machine-readable vocabulary with semantic identifiers and descriptions, then mapping those identifiers to message elements for Collection+JSON and `application/forms+json`.
- [RFC 8615: Well-Known URIs](https://www.rfc-editor.org/rfc/rfc8615.html) and [RFC 7595: Guidelines and Registration Procedures for URI Schemes](https://www.rfc-editor.org/rfc/rfc7595.html): standards referenced by the Cookbook’s note that registering a well-known URI is not trivial.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook: Connecting and Orchestrating the Web*, Chapter 5, Recipe 5.17, physical PDF pp.262–268: enterprise-level, custom one-off, and semantic profile proxies for noncompliant services.
- [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html) và [IANA Link Relations Registry](https://www.iana.org/assignments/link-relations).
- [RFC 6906: The 'profile' Link Relation Type](https://www.rfc-editor.org/rfc/rfc6906.html).
- [RFC 7284: The Profile URI Registry](https://www.rfc-editor.org/rfc/rfc7284.html) và [IANA Profile URIs Registry](https://www.iana.org/assignments/profile-uris/).
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), đặc biệt content negotiation và request/response semantics.
- [RFC 6838: Media Type Specifications and Registration Procedures](https://www.rfc-editor.org/rfc/rfc6838.html), quy định thủ tục đăng ký media type.
- [IANA Media Types Registry](https://www.iana.org/assignments/media-types); [SIREN specification](https://github.com/kevinswiber/siren); [ALPS draft-07 history](https://datatracker.ietf.org/doc/draft-amundsen-richardson-foster-alps/history/), expired 2021; [RDF 1.2 Concepts](https://www.w3.org/TR/rdf12-concepts/) and [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/).
- [WHATWG HTML Living Standard: Forms](https://html.spec.whatwg.org/multipage/forms.html); [OpenAPI Specification 3.2.1](https://spec.openapis.org/oas/v3.2.1.html); [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core.html).
- [WHATWG Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#cors-protocol): browser cross-origin request and response rules. CORS does not replace API authentication or authorization.
- Khi triển khai client Go, xem thêm [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) như hướng dẫn cho code Go, không phải quy tắc của REST hay HTTP.

RFC 8288 đã thay thế RFC 5988 mà sách đời trước có thể dẫn. RFC 6906 và RFC 7284 là các RFC mang tính thông tin. Hồ sơ IETF ghi bản ALPS mới nhất là draft-07, đã hết hạn năm 2021; đây không phải tiêu chuẩn IETF. Ví dụ trong sách phản ánh thời điểm xuất bản. Hãy kiểm tra phiên bản, tình trạng hỗ trợ và mức độ chấp nhận thực tế trước khi chọn profile cho một API.
