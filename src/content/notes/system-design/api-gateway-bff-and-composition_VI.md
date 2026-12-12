---
title: "API gateway, BFF và API composition"
category: "System Design"
tags: ["system-design", "microservices", "api-gateway", "bff", "api-composition", "graphql"]
description: "Theo dõi một trang chi tiết đơn hàng để hiểu API gateway che giấu cấu trúc service, BFF đáp ứng từng loại client và API composition ghép dữ liệu có giới hạn ra sao."
updated: 2026-11-28
translationKey: "system-design/api-gateway-bff-and-composition"
draft: false
---

Một trang chi tiết đơn hàng có thể cần trạng thái đơn, tiến độ nhà hàng, vị trí giao hàng và tình trạng thanh toán. Trong một ứng dụng nguyên khối, một endpoint thường trả cả trang dữ liệu đó. Khi các phần dữ liệu nằm trong những service khác nhau, ứng dụng điện thoại có thể phải gọi nhiều API qua mạng di động trước khi dựng được một màn hình.

Ta sẽ dùng trang đơn hàng này để lần lượt trả lời ba câu hỏi: client nên gọi service nào, ai nên ghép dữ liệu, và điều gì xảy ra khi một service chậm hoặc không trả lời? Câu trả lời dẫn tới API gateway, BFF (*Backend for Frontend*) và API composition. Chúng cùng xử lý ranh giới giữa client và nhiều service, nhưng mỗi pattern giải quyết một vấn đề khác nhau.

Bạn nên biết [service giao tiếp qua API như thế nào](/vi/notes/network/api-communication/), [ranh giới service và quyền sở hữu dữ liệu](/vi/notes/system-design/service-boundaries-and-independent-deployment/) và [hợp đồng giao tiếp giữa các service](/vi/notes/system-design/service-communication-and-contract-boundaries/). Bài này tập trung vào cách tổ chức API bên ngoài và cách ghép dữ liệu khi đọc. Các quy tắc nghiệp vụ và quyết định transaction vẫn thuộc service sở hữu chúng; xem thêm [ACID và transaction](/vi/notes/database/acid/).

## Khi mỗi client tự gọi mọi service, cấu trúc bên trong bị lộ ra ngoài

Giả sử màn hình đơn hàng cần bốn phần dữ liệu:

| Phần dữ liệu | Service sở hữu |
| --- | --- |
| Mã đơn, món đã đặt, trạng thái đơn | Order Service |
| Nhà hàng đã nhận hay đang chuẩn bị | Kitchen Service |
| Tài xế, vị trí và giờ giao dự kiến | Delivery Service |
| Trạng thái thanh toán | Accounting Service |

Nếu ứng dụng điện thoại gọi thẳng cả bốn service, nó phải biết địa chỉ và hợp đồng của từng service. Một thay đổi nội bộ như tách service, đổi giao thức hoặc sửa API có thể buộc ứng dụng bên ngoài cập nhật theo. Việc phát hành ứng dụng điện thoại còn chậm hơn deploy server: người dùng có thể trì hoãn cập nhật hoặc tiếp tục dùng phiên bản cũ.

Bốn lời gọi cũng có nghĩa là bốn lượt qua mạng ngoài. Mạng di động thường có độ trễ cao hơn mạng LAN; mỗi lượt đi-về đều góp phần vào thời gian chờ và tiêu thụ pin. Nếu bốn service độc lập, client có thể gọi song song để thời gian đợi gần với lời gọi chậm nhất; nếu một request phải chờ kết quả của request trước, độ trễ sẽ cộng dồn. Dù gọi song song hay tuần tự, ứng dụng vẫn phải viết logic ghép dữ liệu, xử lý lỗi và tiêu thụ tài nguyên cho từng request.

Không phải mọi client đều gặp cùng tình huống. Một web server chạy trong cùng mạng và do cùng tổ chức vận hành có thể gọi API nội bộ trực tiếp nếu việc đó đơn giản. Browser, điện thoại và ứng dụng đối tác thường cần ít lượt gọi hơn, giao thức thân thiện với internet hơn và hợp đồng ổn định hơn. API dành cho đối tác có thể phải giữ tương thích trong thời gian dài vì tổ chức không thể yêu cầu mọi đối tác cập nhật cùng lúc.

| Loại client | Điều kiện thường gặp | Hệ quả với API |
| --- | --- | --- |
| Web server dựng HTML | Chạy trong mạng nội bộ, độ trễ thấp, nhóm có thể phối hợp với backend | Có thể gọi trực tiếp service nếu việc ghép đơn giản |
| JavaScript trong browser | Chạy qua internet và thường dựng giao diện nhiều dữ liệu | Cần giảm round trip; đôi khi cần response giàu hơn một màn hình mobile |
| Ứng dụng điện thoại | Mạng biến động, pin hữu hạn, người dùng có thể chậm cài bản mới | API nên tránh nhiều lời gọi nhỏ và không đòi mọi client cập nhật đồng thời |
| Ứng dụng đối tác | Do nhóm khác phát triển và phát hành | Cần hợp đồng public ổn định; backend không nên gánh toàn bộ lịch sử phiên bản của đối tác |

Khác biệt này giải thích vì sao không cần buộc mọi client đi qua cùng một kiểu gọi. Web server dựng HTML thường chạy trong mạng nội bộ, trao đổi với backend qua LAN và do cùng tổ chức phát triển; nếu thao tác ghép đơn giản, nó có thể gọi service trực tiếp. JavaScript trong browser dễ cập nhật hơn ứng dụng điện thoại, nhưng vẫn chịu độ trễ internet; giao diện desktop giàu dữ liệu còn có thể cần ghép nhiều service hơn. Ứng dụng đối tác lại cần hợp đồng ổn định trong thời gian dài. Vì vậy, API public thường có owner và nhịp thay đổi riêng; một nhóm riêng có thể duy trì contract đó thay vì bắt từng nhóm service giữ mọi phiên bản cũ. Gateway là một cách giữ API public tách khỏi sơ đồ service nội bộ.

Service nội bộ có thể dùng gRPC hoặc AMQP khi phù hợp, còn browser hay điện thoại bên ngoài firewall có thể không gọi được những giao thức ấy một cách thuận tiện. Vấn đề không chỉ là client có thư viện để gửi request hay không: giao thức nội bộ, địa chỉ service và cách ghép response đều có thể rò rỉ cấu trúc triển khai ra hợp đồng bên ngoài.

Một số nhu cầu có thể được giải quyết bằng một operation chuyên biệt trên API dùng chung thay vì tạo hẳn BFF. *Designing Web APIs* mô tả Slack bổ sung `rtm.connect` để client chỉ lấy URL WebSocket, trong khi `rtm.start` trả cả trạng thái workspace lớn. Câu chuyện ấy là ví dụ lịch sử về việc giảm payload cho một nhu cầu phổ biến; nó không biến operation đó thành BFF. BFF phù hợp khi các loại client cần contract, nhịp phát hành hoặc cách ghép dữ liệu khác nhau và có nhóm chịu trách nhiệm rõ. Mỗi BFF lại thêm code, deploy, policy và bề mặt vận hành, nên hãy dùng nó khi khác biệt của từng client đủ lớn để bù phần chi phí đó.

Chương 13 của *The Design of Web APIs* thêm một nguyên tắc hữu ích: hãy tối ưu model, field trả về, luồng operation, cache và request có điều kiện trước khi tạo API riêng cho mobile. Chỉ khi những thay đổi đó vẫn không đáp ứng flow hoặc contract khác biệt của client mới nên đặt một lớp API được tối ưu riêng ở phía trước API dùng chung. Lớp riêng có thể gọi lại operation tổng quát bên dưới, nhưng cần owner, ngân sách fan-out, giới hạn dữ liệu và lịch phát hành rõ; nếu nó chỉ che nhiều lời gọi tuần tự, client vẫn phải trả độ trễ và hệ thống vẫn xử lý đủ số công việc đó.

## API gateway tạo một ranh giới bên ngoài cho ứng dụng

API gateway là điểm vào của các API client bên ngoài. Client gửi yêu cầu đến gateway; gateway chuyển yêu cầu đến service thích hợp hoặc tự gọi một số service rồi ghép kết quả.

```mermaid
flowchart LR
  C["Điện thoại / browser / ứng dụng đối tác"] --> G["API gateway hoặc BFF"]
  G --> O["Order Service"]
  G --> K["Kitchen Service"]
  G --> D["Delivery Service"]
  G --> A["Accounting Service"]
```

Gateway thường đảm nhận một số việc sau:

| Việc | Cách thực hiện | Câu hỏi cần giữ rõ |
| --- | --- | --- |
| Định tuyến | Ánh xạ method, path, header hoặc thuộc tính request tới service đích | API nào thuộc service nào? Nếu command và query tách riêng, route có phân biệt method không? |
| Ghép API | Gọi nhiều service và tạo một response cho client | Trường nào bắt buộc? Trường nào có thể thiếu khi một provider lỗi? |
| Chuyển giao thức | Nhận giao thức phù hợp với client rồi gọi giao thức nội bộ | Chuyển đổi có giữ đúng ngữ nghĩa, lỗi và danh tính người dùng không? |
| Xử lý ở edge | Có thể xác thực, phân quyền, cache, giới hạn lưu lượng, ghi log hoặc thu thập metric | Nên đặt chính sách chung ở gateway, edge service hay service sở hữu dữ liệu? |

Với endpoint chỉ thuộc một service, gateway có thể hoạt động như **reverse proxy**: nhận request, chọn backend rồi chuyển tiếp request và response. Chẳng hạn, route map có thể đưa `GET /orders/O-42` đến URL của Order Service. Đó là định tuyến, chưa phải ghép dữ liệu hay thực thi quy tắc đặt hàng. Với endpoint cần dữ liệu từ nhiều nơi, gateway có thể chạy API composition: gọi các service trên mạng nội bộ rồi hợp nhất response thành một operation bên ngoài. Một gateway cũng có thể dịch HTTP bên ngoài sang gRPC nội bộ nếu hai phía dùng giao thức khác nhau. Figure 8.4 minh họa mobile gửi một request vào API gateway, trong khi gateway vẫn gọi các provider phía sau. Cách này giảm số round-trip mà client phải tự quản lý; nó không xóa fan-out giữa các service.

Gateway giúp client không phải biết toàn bộ sơ đồ service. Nó cũng tạo thêm một thành phần phải vận hành ổn định, quan sát được và có đủ năng lực xử lý mọi request bên ngoài. Nếu một nhóm trung tâm phải duyệt và deploy mọi thay đổi API, gateway có thể trở thành hàng đợi cho các nhóm sản phẩm.

Gateway có thể thực hiện xác thực danh tính và một số kiểm tra quyền ở ranh giới. Service vẫn cần kiểm tra những quyền phụ thuộc vào dữ liệu và quy tắc mà chỉ service đó biết. Chẳng hạn, gateway có thể xác nhận client đã đăng nhập, còn Order Service xác nhận người dùng đó được xem đơn O-42. Gom mọi quyết định nghiệp vụ vào gateway làm mờ nơi sở hữu quy tắc.

Các edge function có thể nằm trong backend service, một edge service riêng hoặc gateway. Cache và metric đôi khi hợp với backend; xác thực tập trung trước khi request chạm service thường an toàn hơn. Một edge service tách policy chung khỏi logic ghép dữ liệu, nhưng thêm một network hop. Đặt xử lý chung ngay gateway giảm hop và số thành phần phải vận hành; đổi lại, gateway phải tránh biến thành nơi mọi nhóm đẩy thêm logic.

## API composition ghép response qua API của từng service

API composition (*ghép API*) là cách thực hiện một query bằng cách gọi API của các service sở hữu dữ liệu rồi tổng hợp kết quả. Có hai vai trò:

- **Provider** trả dữ liệu do service của nó sở hữu.
- **API composer** quyết định gọi provider nào và ghép các response thành kết quả client cần.

Trước khi chọn chỗ ghép, hãy nhìn vào điều kiện của giao diện. Một website desktop có thể hiển thị nhiều chi tiết trên màn hình rộng; điện thoại thường thao tác bằng chạm, có ít không gian hơn và có thể dùng mạng di động chậm hoặc đắt. Mỗi request và response còn tiêu thụ pin. Một giao diện trong bối cảnh băng thông hạn chế—sách lấy SMS ở một số khu vực làm ví dụ—có thể cần cách tương tác ít dữ liệu hơn hẳn. Năng lực nghiệp vụ cốt lõi có thể giống nhau, nhưng số field, cách điều hướng và số lần đi-về phải phù hợp với thiết bị cùng môi trường kết nối. Ví dụ về SMS là bối cảnh của sách, không phải yêu cầu mọi sản phẩm phải hỗ trợ.

Nếu các service đã cung cấp XML hoặc JSON qua HTTP, JavaScript trong browser có thể gửi request để lấy dữ liệu hoặc cập nhật nó. Client khi ấy phải dựng các thành phần giao diện, đồng bộ trạng thái và quản lý các lời gọi. Gọi trực tiếp một giao thức RPC nhị phân từ browser có thể khó hơn; ứng dụng mobile native có thể dùng giao thức ấy thuận tiện hơn. Dù client gọi được hay không, mở nhiều lời gọi nhỏ vẫn tạo nhiều lượt mạng; gateway hoặc BFF có thể gom lời gọi nhưng không xóa công việc và dependency phía sau.

Ví dụ trong sách là `findOrder(orderId)`: một query lấy `OrderDetails` cho đúng một đơn hàng. Composer gọi Order Service để lấy thông tin cơ bản, Kitchen Service để lấy tiến độ chuẩn bị, Delivery Service để lấy trạng thái/vị trí/ETA giao hàng và Accounting Service để lấy tình trạng thanh toán.

| Provider | Khóa tra cứu trong ví dụ | Dữ liệu trả về cho `OrderDetails` |
| --- | --- | --- |
| Order Service | `orderId` là primary key của Order | Thông tin và trạng thái cơ bản của đơn |
| Kitchen Service | `orderId` tham chiếu tới Ticket | Trạng thái chuẩn bị từ góc nhìn nhà hàng và thời điểm dự kiến sẵn sàng |
| Delivery Service | `orderId` tham chiếu tới Delivery | Trạng thái, vị trí hiện tại và thời gian giao dự kiến |
| Accounting Service | `orderId` tham chiếu tới Charge/Bill | Trạng thái thanh toán |

Mỗi provider truy vấn dữ liệu của chính mình rồi trả qua API; composer ghép các kết quả nhỏ theo cùng `orderId`. Đây là truy vấn theo khóa của một đơn, gần với equi-join đơn giản. Nó không phải câu SQL join xuyên các database service. Nếu query cần quét nhiều đơn rồi lọc hoặc sắp xếp theo thuộc tính thuộc nhiều owner, composer có thể phải kéo quá nhiều record vào bộ nhớ; đó là dấu hiệu nên cân nhắc một read view được tạo cho query.

Composer có thể nằm ở ba nơi:

| Vị trí | Phù hợp khi | Chi phí cần cân nhắc |
| --- | --- | --- |
| Client | Client ở cùng mạng tin cậy, dễ cập nhật và cần ghép ít API | Client biết topology nội bộ, tự xử lý nhiều lỗi và có thể trở nên chatty |
| API gateway hoặc BFF | Client bên ngoài cần một response gọn và một lượt gọi | Gateway có thêm logic ghép, fan-out và phụ thuộc vào các provider |
| Service composer riêng | Query phức tạp được nhiều client dùng hoặc logic ghép cần triển khai độc lập | Có thêm service, API và chi phí vận hành |

Chọn vị trí dựa trên ai dùng query, client có thể gọi những giao thức nào, số lượt gọi chấp nhận được và ai có thể phát hành thay đổi. Không có yêu cầu phải đưa mọi query vào gateway. Nếu query chỉ nối hai kết quả đơn giản, gateway có thể là đủ; nếu composer trở thành nơi chứa cả quy tắc nghiệp vụ, hãy xem lại ranh giới.

## Fan-out song song giảm thời gian đợi, nhưng vẫn dùng tài nguyên của mọi provider

Nếu một lời gọi cần kết quả của lời gọi trước, composer phải chạy tuần tự. Nếu bốn service độc lập, composer có thể gửi bốn request cùng lúc. Với các lời gọi tuần tự, thời gian chờ gần bằng tổng thời gian của từng service. Với lời gọi song song, thời gian chờ gần với lời gọi chậm nhất cộng thời gian ghép response và chi phí mạng.

Ví dụ, bốn provider phản hồi lần lượt sau 100 ms, 140 ms, 220 ms và 300 ms. Chạy tuần tự cần khoảng 760 ms trước khi tính thời gian xử lý ở gateway. Chạy song song có thể chờ khoảng 300 ms rồi ghép kết quả. Đây là so sánh cho các lời gọi độc lập; nếu Kitchen chỉ có thể được gọi sau khi Order trả trạng thái, phần phụ thuộc đó vẫn chạy sau.

Fan-out là lúc một request tạo ra nhiều lời gọi phía sau. Chạy song song không giảm số request: mỗi request ngoài vẫn có thể tạo bốn lời gọi nội bộ, nên gateway và các service vẫn phải xử lý lượng công việc đó. Nếu mỗi endpoint tiếp tục fan-out sâu, một request có thể nhân lên thành nhiều request phía sau. Vì vậy cần giới hạn thời gian tổng, ngân sách thời gian cho từng provider, số lời gọi đồng thời và kích thước response. Phần xử lý timeout, retry và giới hạn lưu lượng được đi sâu ở các bài chuyên biệt.

Code bất đồng bộ có thể biểu diễn rõ những việc độc lập và những bước cần chờ nhau. Các ví dụ trong sách dùng CompletableFuture, Reactor Mono, RxJava, Scala Futures và JavaScript Promise. Chúng giúp tránh lồng nhiều callback thủ công, nhưng vẫn cần xác định rõ lỗi nào được giữ lại, lỗi nào biến thành phần dữ liệu không khả dụng và khi nào response được hoàn tất.

NIO là cách xử lý I/O không chờ một thread riêng cho mỗi kết nối; event loop phân phối các thao tác I/O tới handler. Cách này có thể giúp workload thiên về I/O và giảm số thread gắn với từng kết nối. Nó không tự làm nhanh phần tính toán CPU nặng, còn callback/event loop khiến luồng code khó theo dõi hơn nếu handler chặn luồng. Sách ghi lại một kết quả workload-specific của Zuul: cluster chạy logic I/O-intensive tăng throughput 25% và giảm CPU utilization 25%; cluster chạy logic CPU-intensive không thấy cải thiện. Không nên áp các con số đó sang một workload khác mà chưa đo.

## Partial response chỉ đúng khi hợp đồng phân biệt thiếu dữ liệu với lỗi lấy dữ liệu

Khi một provider lỗi, composer cần biết phần đó có bắt buộc để trả lời câu hỏi hay không. “Không có nhà hàng nhận đơn” và “không liên lạc được Kitchen Service” là hai sự kiện khác nhau. Nếu cả hai đều biến thành `null`, client không thể biết nên hiển thị trạng thái nào.

Trước khi triển khai endpoint, hãy phân loại các phần dữ liệu:

| Loại phụ thuộc | Khi lỗi | Response nên nói gì? |
| --- | --- | --- |
| Bắt buộc để xác định tài nguyên, như dữ liệu gốc của đơn | Không thể trả lời đúng câu hỏi | Trả lỗi phù hợp; đừng dựng một đơn hàng không xác định |
| Có ích nhưng không quyết định ý nghĩa của kết quả, như vị trí tài xế | Có thể trả phần còn lại nếu UI chấp nhận | Ghi rõ phần đó không tải được, thay vì nói “chưa có tài xế” |
| Chưa phát sinh theo quy trình, như thông tin giao hàng trước khi có tài xế | Đây là trạng thái nghiệp vụ bình thường | Trả trạng thái “chưa bắt đầu” hoặc giá trị nghiệp vụ tương đương |

Listing 8.4 trong sách biến Order thành dữ liệu bắt buộc, còn Ticket, Delivery và Bill là các phần có thể thiếu; lỗi gọi ba provider tùy chọn được đổi thành `Optional.empty()` để vẫn dựng phần response còn lại. Cách làm này ưu tiên availability, nhưng `Optional.empty()` không tự cho biết “chưa có dữ liệu” hay “không lấy được dữ liệu”. Nếu client cần phân biệt hai trạng thái, response phải giữ trạng thái lỗi riêng thay vì chỉ bỏ giá trị. Provider bắt buộc như Order vẫn có thể làm cả operation thất bại.

Một API có thể trả partial response nếu client biết mỗi phần đang ở trạng thái nào. Ví dụ, `delivery.state = "unavailable"` có nghĩa gateway chưa lấy được câu trả lời; `delivery.state = "not_started"` có nghĩa service sở hữu dữ liệu xác nhận chưa có tiến độ giao hàng. Hãy tránh đưa chi tiết nội bộ như stack trace hoặc thông tin nhạy cảm của service vào lý do lỗi mà client thấy.

Fan-out cũng làm giảm xác suất toàn bộ response sẵn sàng khi mọi provider đều bắt buộc. Availability ở đây là xác suất thành phần có thể phục vụ request trong cửa sổ đo đang xét. Nếu gateway và bốn provider độc lập, mỗi thành phần có availability 99,5%, ước lượng cho một endpoint yêu cầu tất cả thành phần cùng hoạt động là `0,995⁵ ≈ 97,5%`. Đây chỉ là mô hình đơn giản: sự cố có thể tương quan, availability có thể được đo theo cửa sổ khác nhau, và provider tùy chọn không nhất thiết phải làm endpoint thất bại.

Gateway cũng phải bảo vệ chính nó khỏi lỗi ở tầng instance và lỗi ở dependency. Nhiều instance đặt sau load balancer giúp request đi tiếp khi một instance gateway hỏng. Với service chậm hoặc không sẵn sàng, circuit breaker có thể ngừng gửi thêm request trong lúc dependency đang lỗi, tránh giữ tài nguyên của gateway quá lâu. Breaker chỉ bảo vệ đường gọi; nó không quyết định có thể bỏ qua dữ liệu nào. Hợp đồng vẫn phải phân biệt dữ liệu tùy chọn bị thiếu với kết quả nghiệp vụ rỗng. Xem thêm [circuit breaker, bulkhead và fallback](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/).

Gateway có thể dùng cache để trả dữ liệu trước đó khi provider tạm ngừng, nhưng response đó là dữ liệu cũ. Hãy đưa thời điểm quan sát hoặc tuổi dữ liệu vào contract nếu client cần biết độ mới. Không dùng cache cũ để quyết định thanh toán, phân quyền hoặc thao tác cần trạng thái hiện tại. Với cache qua nhiều request, key và chính sách phải giữ đúng tenant, user và quyền truy cập; cache theo từng lần thực thi GraphQL có phạm vi khác với cache HTTP dùng chung. Xem thêm [cache trong API](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

Ví dụ Slack Flannel trong *Designing Web APIs* cho thấy một cách khác để giảm chi phí của client: thay vì gửi toàn bộ workspace lúc mở ứng dụng, edge cache cung cấp query API để client lấy dữ liệu theo nhu cầu và cập nhật local state bằng các request sau. Cách tổ chức này giảm payload khởi động, nhưng không biến nhiều lần đọc thành một snapshot chung. Nếu composer ghép dữ liệu từ nhiều provider, vẫn phải định nghĩa provider nào bắt buộc, phần nào được trả khi thiếu và độ mới của dữ liệu cache.

Ngay cả khi tất cả provider trả lời thành công, composer không tạo ra một snapshot transaction chung. Order có thể đã chuyển sang `CANCELLED` trong lúc Kitchen vẫn trả tiến độ `PREPARING`, vì hai lần đọc xảy ra ở thời điểm khác nhau. Nếu client cần một quyết định nghiệp vụ nhất quán, hãy để service sở hữu quy tắc đó đưa ra quyết định; đừng coi việc ghép response là một transaction xuyên service.

## Dùng API composition khi query còn ghép được hiệu quả

API composition phù hợp với query đơn giản: composer lấy một record hoặc vài phần dữ liệu từ các API provider rồi ghép thành response. Nó trở nên đắt khi query cần lọc, sắp xếp hoặc nối nhiều tập dữ liệu lớn theo trường nằm ở nhiều service. Khi đó composer có thể phải tải quá nhiều record vào bộ nhớ mới lọc được kết quả.

Ví dụ, “đơn hàng của khách A trong ba tháng gần nhất, có món thuộc nhà hàng B, sắp theo thời gian giao” có thể cần dữ liệu và index do nhiều service quản lý. Gọi từng API rồi lọc ở gateway vừa tốn network, vừa buộc gateway hiểu quá nhiều cấu trúc nội bộ. Nếu kiểu query này quan trọng và lặp lại thường xuyên, có thể xây một read view được thiết kế riêng cho query.

CQRS (*Command Query Responsibility Segregation*, tách trách nhiệm giữa command và query) là một lựa chọn cho read view như vậy: service query giữ dữ liệu đã tổ chức theo mẫu đọc, thường được cập nhật từ thay đổi do các service sở hữu dữ liệu phát ra. Query có thể hiệu quả hơn, nhưng hệ thống phải chấp nhận và quản lý độ trễ giữa lần ghi và lần view cập nhật. Read view cần schema, event handler, cơ chế cập nhật an toàn và cách dựng lại khi thay đổi. Bài này chỉ dùng CQRS làm ranh giới quyết định; phần thiết kế projection, xử lý event, idempotency, read-your-writes (đọc lại được thay đổi mình vừa ghi) và rebuild sẽ được giải thích trong bài riêng về CQRS.

Đừng tạo CQRS chỉ vì dữ liệu nằm ở nhiều service. Trước hết hãy đo xem API composition có thật sự quá chậm, tải quá nhiều dữ liệu hoặc không thể biểu diễn query hay không. Đây cũng là kết luận ở cuối Chương 7: ưu tiên composition khi nó vẫn trả lời tốt câu hỏi; chuyển sang CQRS khi query cần một view chuyên biệt và lợi ích đó bù được chi phí store, đồng bộ, xử lý event trùng/cạnh tranh và eventual consistency ở phía client. Phần [CQRS](/vi/notes/system-design/cqrs-projections-and-query-consistency/) đi sâu vào các cơ chế ấy.

## Ghép giao diện theo mảnh: service có thể sở hữu một phần UI

API composition và UI fragment composition giải quyết hai tầng khác nhau. Với API composition, composer lấy dữ liệu qua API của các service rồi ghép thành một response; client vẫn dựng giao diện. Với UI fragment composition, từng service hoặc nhóm sở hữu capability cung cấp một mảnh giao diện đã được render, còn một lớp lắp ráp ghép các mảnh thành trang hay màn hình. Chẳng hạn, trang thương mại có thể lắp phần thông tin sản phẩm, tồn kho và đề xuất từ những nhóm khác nhau.

Mảnh giao diện nên đủ lớn để đi cùng một capability và owner rõ—chẳng hạn một trang quản lý đơn—thay vì tách từng widget nhỏ đến mức nhóm khác phải phối hợp cho mỗi thay đổi. Mô hình này chỉ giảm chờ đợi nếu nhóm sở hữu capability cũng có thể thay đổi phần giao diện tương ứng. Nếu một nhóm trung tâm làm UI còn các nhóm khác sở hữu service, một thay đổi nhỏ vẫn phải đi qua nhiều nhóm và có thể tái tạo kiến trúc phân tầng: service cung cấp chức năng, còn một tầng UI trung tâm quyết định cách mọi capability được trình bày.

Trên web, một cách triển khai là server-side template gọi service để lấy fragment, hoặc định tuyến URI tới component phù hợp rồi ghép chúng ở lớp trình bày. Đổi lại, các mảnh độc lập dễ tạo ra trải nghiệm và ngôn ngữ thiết kế không nhất quán; một thao tác xuyên nhiều mảnh cũng khó phối hợp. Ứng dụng native không thể đơn giản nhúng component server-rendered như một trang web, nên thường phải gọi API và tự dựng giao diện.

Hai cách ghép không loại trừ nhau. Một trang web có thể ghép vài fragment ở lớp trình bày, trong khi mỗi fragment dùng API composition để lấy dữ liệu của nó. Nếu các mảnh cần chia sẻ nhiều trạng thái hoặc tương tác với nhau thường xuyên, hãy xem lại ranh giới: giao diện có thể đang bị chia nhỏ hơn capability mà người dùng thực sự thao tác.

*Building Microservices* mô tả UI fragment composition ở Chương 4, physical PDF pp.87–93. Hãy xem đây là một lựa chọn tổ chức quyền sở hữu và lắp ráp giao diện, không phải lý do tự động biến mỗi widget thành service.

## Client-specific API và BFF: mỗi giao diện có thể cần một hợp đồng riêng

API một-kích-thước-cho-mọi-client (*one-size-fits-all*) thường gửi cùng một lượng dữ liệu cho điện thoại, browser và đối tác. Điện thoại có thể cần trạng thái đơn và ETA; trang quản trị có thể cần thêm lịch sử và thông tin vận hành; đối tác cần một hợp đồng ổn định. Một client-specific API thiết kế operation và response theo nhu cầu của từng loại client.

Có thể dùng một gateway gồm nhiều module API cho mobile, browser và public API. Một lớp chung cung cấp các khả năng dùng lại như xác thực và cấu hình. Với operation chỉ chuyển tiếp tới một service, module có thể dùng rule cấu hình; operation cần ghép nhiều service thường cần handler có logic riêng. Việc tách module chỉ giúp nhóm làm việc độc lập khi quyền sở hữu cũng được tách: nhóm client chịu trách nhiệm module của mình, còn gateway team giữ lớp dùng chung và vận hành nền tảng. Pipeline tự động giúp nhóm phát hành thay đổi mà không phải chờ một đội trung tâm. Nếu mọi module vẫn phải xếp hàng để được duyệt và deploy, cách chia code chưa giải quyết được nút thắt ownership. Figure 8.5 minh họa cấu trúc gateway thành lớp API theo client và lớp chức năng dùng chung.

BFF (*Backend for Frontend*) tách API cho mỗi loại client thành gateway riêng do nhóm client đó phát triển và vận hành. Cách này giúp nhóm thay đổi API cùng với giao diện, tách biệt lỗi và tải giữa các loại client, đồng thời scale từng gateway riêng. Pipeline deploy tự động giúp nhóm phát hành BFF của mình mà không phải xếp hàng chờ gateway team. Đổi lại, mỗi BFF cần được deploy, quan sát, bảo mật và vận hành; code edge dùng chung có thể bị lặp lại hoặc chuyển thành thư viện mà nhiều nhóm phải nâng cấp đồng thời. Figures 8.6–8.7 đối chiếu hai cách tổ chức: nhóm client sở hữu module riêng trong gateway chung, hoặc mỗi nhóm sở hữu một gateway/BFF riêng; lớp common vẫn có thể được chia sẻ.

Hình 4-10 của *Building Microservices* đặt một backend riêng sau mobile app, website khách hàng và website hỗ trợ. Điểm khác biệt không chỉ là số gateway: mỗi backend được nhóm của giao diện đó sở hữu và chứa phần tổng hợp cần cho trải nghiệm của họ. Nếu gom tất cả vào một lớp khổng lồ, lớp trung gian có thể trở nên dày và việc sửa một giao diện lại chờ nhóm khác. Dù có tách BFF, quy tắc như tính giá, quyền của khách hàng hay trạng thái đơn vẫn thuộc service sở hữu capability; BFF chỉ nên chứa hành vi đặc thù của giao diện.

Các kiểu ghép cũng có thể phối hợp. Website có thể lắp các UI fragment từ service, còn ứng dụng mobile dùng BFF để gọi các API cần thiết qua một backend riêng. Chọn mô hình theo từng kênh và giữ ranh giới capability nhất quán: nếu hành vi đơn hàng bị sao chép vào fragment, BFF và service, thay đổi sau này sẽ phải sửa nhiều nơi. Một lớp xác thực/ủy quyền chung có thể nằm phía trước BFF, nhưng vị trí đó cần khớp với danh tính và chính sách của hệ thống.

§13.8 (PDF p.363) mô tả ba góc nhìn API có thể gặp trong một tổ chức: **System API** tích hợp với một hệ thống nguồn cụ thể; **Business API** diễn đạt khái niệm hoặc quy trình nghiệp vụ mà không buộc consumer biết hệ thống nguồn nào giữ dữ liệu; **Experience API** sắp operation và response theo một nhóm client hoặc trải nghiệm. Chúng là ranh giới trách nhiệm có thể xếp lớp, không phải ba hop bắt buộc cho mọi request. Một lớp mới thêm nơi điều phối, hợp đồng, telemetry, triển khai và failure boundary; chỉ tách khi có owner và lý do cụ thể, chẳng hạn che giấu schema hệ thống cũ hoặc cho mobile một luồng khác. BFF thường đảm nhiệm phần Experience API cho một loại client.

Phần tổng kết Chương 13 (PDF p.365) nêu thêm một lý do để đặt tối ưu hóa theo trải nghiệm ở đúng lớp: khi cần tối ưu mạnh cho một nhóm consumer, Experience API có thể đứng trên Business API để giữ hợp đồng nghiệp vụ dùng lại được. Đây là một lựa chọn có điều kiện, không phải quy tắc phải tạo thêm layer. Chỉ thêm nó khi consumer thật sự cần một luồng hoặc representation khác; nếu không, lớp điều phối mới chỉ làm tăng số hợp đồng, hop và điểm lỗi.

Hình 13.5 trong *The Design of Web APIs* minh họa một operation đọc dashboard theo use case: nó trả khoảng 20 KB trong 100 ms và dùng 1% tải hạ tầng của trace, so với flow ban đầu có thể mất 400–11.400 ms, chuyển khoảng 630 KB và dùng 99% tải. Điểm thiết kế là gom phần dữ liệu sẵn dùng mà dashboard thật sự cần, thay vì bắt consumer tải từng giao dịch rồi tự dựng business logic. Nếu operation riêng chỉ có thể phục vụ một màn hình hoặc implementation vẫn đọc từng transaction, nó có thể đổi tính linh hoạt lấy một lời hứa hiệu năng không đạt được. Hãy xác định rõ owner, dữ liệu, flow và budget; BFF là một ranh giới có thể chọn, không phải điều kiện để tối ưu.

| Chọn | Hợp khi | Cần trả giá bằng |
| --- | --- | --- |
| Một gateway chung, có module theo client | Hạ tầng chung quan trọng và nhóm có thể phát hành module độc lập | Cần ranh giới ownership rõ, pipeline tự động và kiểm soát bottleneck trung tâm |
| Một BFF cho mỗi nhóm client | Client có nhu cầu, nhịp phát hành hoặc tải khác nhau đáng kể | Nhiều process và deployment; cần chia sẻ chức năng chung có kiểm soát |

Sách dùng Netflix làm ví dụ lịch sử: các nhóm thiết bị từng viết hàng nghìn script Groovy để route và compose API. Theo mô tả trong sách, gateway lúc đó xử lý hàng tỷ request mỗi ngày, trung bình mỗi API call fan-out tới sáu hoặc bảy service. Cách làm hoạt động nhưng trở nên cồng kềnh, nên Netflix chuyển dần sang module NodeJS chạy trong container và một lớp API dùng Falcor. Bài học hữu ích nằm ở quyền sở hữu, fan-out và mức cô lập. Công nghệ, quy mô và con số trong case study phản ánh thời điểm cuốn sách được viết, không phải benchmark để đem so với hệ thống hiện tại.

## GraphQL cho client chọn trường dữ liệu; resolver vẫn phải gọi service

Khi nhiều client cần những tổ hợp trường khác nhau, REST endpoint cố định có thể buộc server tạo nhiều endpoint hoặc thêm tham số chọn trường. GraphQL cho client viết một query nêu rõ object và field cần lấy. Server công bố schema gồm các kiểu dữ liệu, field và quan hệ; client chỉ được hỏi những gì schema cho phép.

Schema có thể khai báo `Query` với các field như `order(id)` hoặc `consumer(id)`. Một `Order` có field scalar như `status`, enum cho một tập giá trị hữu hạn, list các object hoặc field tham chiếu như `restaurant` và `deliveryInfo`. Field có thể nhận argument và trả về kiểu khác. Query của client chọn các field cần dùng:

```graphql
query {
  order(orderId: "O-42") {
    status
    restaurant {
      name
    }
    deliveryInfo {
      estimatedDeliveryTime
    }
  }
}
```

Client có thể chỉ lấy `status` trên điện thoại hoặc thêm thông tin nhà hàng và giao hàng ở browser. Alias giúp lấy nhiều kết quả cùng kiểu trong một query mà phân biệt chúng trong response. Query có thể gồm nhiều field gốc; biến giúp truyền ID hoặc filter riêng với hình dạng query. GraphQL cũng có mutation để biểu diễn thao tác tạo hoặc cập nhật dữ liệu. Ở query, executor thường được phép chạy các field độc lập song song; ở mutation, các field gốc chạy tuần tự theo thứ tự khai báo. Tuần tự không tạo transaction database: một mutation trước có thể ghi thành công dù field sau lỗi. Mọi mutation vẫn cần tuân theo invariant và quyền sở hữu của service nghiệp vụ.

Figure 8.9 cho thấy schema GraphQL có thể nối object graph với nhiều service: client vẫn gửi một query tới gateway, còn gateway gọi các nguồn dữ liệu tương ứng. Một round-trip bên ngoài không có nghĩa là chỉ có một lời gọi nội bộ hoặc GraphQL tự tạo ra phép join xuyên các service.

Mỗi field trong schema có thể được nối với một resolver. Listing 8.8 cho thấy resolver nhận ba đầu vào: object cha, các argument của field trong query và `context` dùng chung trong lần thực thi. Ở field gốc như `Query.orders`, object đầu tiên thường chỉ là placeholder; resolver lấy `consumerId` từ argument rồi gọi `OrderHistoryService` thông qua proxy có trong context. Với field lồng nhau như `Order.restaurant`, object cha chính là Order do resolver trước trả về; resolver đọc `restaurantId` của Order và gọi `RestaurantService`. Resolver có thể trả về Promise; GraphQL chờ giá trị đó rồi dùng nó làm object đầu vào cho các field tiếp theo. (Microservices Patterns, printed pp.286–287; physical PDF pp.316–317.)

| Đầu vào | Resolver ở field gốc | Resolver ở field lồng nhau |
| --- | --- | --- |
| Object cha | Giá trị gốc của lần thực thi; thường không cần dùng | Object được resolver phía trên trả về, chẳng hạn một Order |
| Argument | Dữ liệu client truyền cho field, như `consumerId` | Argument của field lồng nhau nếu schema định nghĩa |
| `context` | Dependency và trạng thái chung của query, như service proxy | Cùng context của lần thực thi để gọi đúng service |

Figure 8.11 mô tả cách engine đi qua query lồng nhau: trước tiên `Query.consumer` lấy Consumer; kế đó `Consumer.orders` lấy danh sách đơn từ Order History Service; rồi engine duyệt từng Order và gọi resolver cho các field `restaurant` và `deliveryInfo` mà client đã chọn. Kết quả cuối là một cây Consumer–Orders được ghép từ các service sở hữu từng phần dữ liệu. Đây là API composition ở phía resolver, không phải phép join xuyên service do schema tự thực hiện.

Nếu có N đơn, resolver `Order.restaurant` có thể tạo N lượt gọi tới Restaurant Service. GraphQL cho phép executor chạy các field độc lập ở chế độ thông thường—thường là song song—nhưng cách lập lịch cụ thể tùy implementation. Điều đó có thể giảm thời gian chờ; số round-trip và công việc backend vẫn còn. Vì vậy, song song hóa không tự loại bỏ N+1: nó đổi cách chờ, chứ không gộp các yêu cầu.





Batching và caching xử lý hai loại round-trip khác nhau. Sách tách chúng thành hai tối ưu hóa phía server:

| Cách làm | Điều nó giảm | Ví dụ với nhà hàng |
| --- | --- | --- |
| Batching | N yêu cầu lấy nhiều object được gom thành một lần gọi batch | `DataLoader` thu các `restaurantId` rồi gọi `batchFindRestaurants(ids)` |
| Caching trong request | Lượt đọc lặp lại cho cùng một object được dùng lại kết quả đã tải | Nếu nhiều Order cùng tham chiếu một nhà hàng, không tải lại nhà hàng đó trong cùng query |

Listing 8.9 dùng `DataLoader` để kết hợp cả hai: `findRestaurant(id)` gọi `load(id)`; loader thu các key được yêu cầu trong cùng lượt xử lý rồi gọi hàm batch do ứng dụng cung cấp. Loader và `RestaurantServiceProxy` được tạo cho từng request, nên cache của query này không trộn dữ liệu với request của user khác. Batching hữu ích khi service có API nhận nhiều ID; cache giúp khi cùng key được hỏi lặp lại. Nếu N key đều khác nhau thì cache không xóa N lượt đọc; nếu không có API batch, batching cũng không thể biến chúng thành một request.

Hai kỹ thuật làm giảm lượt gọi trùng hoặc có thể gom, nhưng không làm query trả ít field hơn, không bỏ qua kiểm tra quyền và không tự đặt giới hạn độ sâu hay chi phí query. Phần này của sách phân tích round-trip do resolver tạo ra; nó không trình bày một cơ chế định lượng query depth/complexity.

Vì client quyết định field và quan hệ cần truy vấn, server cần giới hạn những query quá sâu hoặc tốn kém và kiểm tra quyền truy cập trên dữ liệu được resolver trả về. Schema định nghĩa hình dạng dữ liệu được phép hỏi; schema không tự chứng minh client có quyền xem mọi record. Chi tiết bảo vệ tài nguyên và xác thực nằm ở các bài bảo mật/API chuyên biệt.

GraphQL và BFF có thể kết hợp: BFF công bố GraphQL cho một client, hoặc một GraphQL gateway phục vụ nhiều client. GraphQL cho khả năng chọn trường linh hoạt; BFF xác định ranh giới API và quyền sở hữu theo client. Chọn dựa trên nhu cầu thật: nếu mỗi client chỉ cần vài operation ổn định, REST BFF có thể dễ quản lý hơn.

GraphQL server cần được gắn với web framework để nhận request. Trong Listing 8.10, ví dụ Apollo–Express ghép schema và resolver thành executable schema; Express tạo handler để chạy query trên schema đó rồi định tuyến cả GET lẫn POST `/graphql` tới handler. Hàm tạo context nhận request, khởi tạo các service proxy/repository và đưa chúng vào context để resolver dùng. Đây là cách tích hợp của thư viện ở thời điểm cuốn sách được viết, không phải yêu cầu bắt buộc của GraphQL.

Ví dụ trên chưa triển khai bảo mật. Sách gợi ý xác thực ở gateway, chẳng hạn bằng Passport, rồi đưa thông tin user vào context và truyền tiếp qua repository tới service. Việc có user trong context chỉ cung cấp dữ liệu cho resolver; hệ thống vẫn phải kiểm tra quyền ở đúng nơi sở hữu thao tác hoặc dữ liệu.

Client có thể gọi API HTTP trực tiếp và tự định dạng query, nhưng sách khuyến nghị thư viện GraphQL phía client để định dạng request và cung cấp tiện ích như cache phía client. Listing 8.11 minh họa một method client gửi query cùng biến `consumerId`; method này yêu cầu đúng những field cần dùng. Cache phía client là một lớp riêng, không thay cho batching/cache ở server và không thay đổi quyền sở hữu dữ liệu.

Figure 8.10 tóm tắt đường đi qua gateway: Express nhận request, GraphQL engine đọc schema, resolver chọn service proxy, rồi proxy gọi service sở hữu dữ liệu. Listing 8.4 của sách có một lỗi cần nhận diện khi viết code: nó ghi `Mono<Tuple4<...>> combined = Mono.when(...)`. Tài liệu Reactor 3.1 của đúng thời kỳ ví dụ cho biết `Mono.when` chỉ trả `Mono<Void>` để chờ các publisher hoàn tất; `Mono.zip` mới gom giá trị và có overload trả `Tuple4`. Vì vậy, khi triển khai ý tưởng này phải dùng `Mono.zip` (hoặc combiner tương ứng), không chép nguyên lời gọi `when`. [Tài liệu Mono của Reactor 3.1](https://projectreactor.io/docs/core/3.1.0.RELEASE/api/reactor/core/publisher/Mono.html) mô tả cả hai operator. Các bước nối schema với resolver và batch được mở rộng ở trên theo R0315.

GraphQL là đặc tả schema và query có thể được triển khai bằng nhiều ngôn ngữ. Sách cũng giới thiệu Netflix Falcor như một công nghệ riêng mô hình hóa dữ liệu thành virtual JSON object graph. Client có thể đọc hoặc cập nhật thuộc tính của graph; server ánh xạ những thuộc tính đó tới nguồn dữ liệu như service REST. Apollo được mô tả như một nền tảng GraphQL phổ biến ở thời điểm sách viết. Những sản phẩm và extension thay đổi theo thời gian; phần cần giữ là ý tưởng schema/resolver và chi phí của việc ghép dữ liệu động, không phải giả định về một thư viện cụ thể. Sách nhắc tới Apollo subscriptions để đẩy thay đổi tới client; luồng cập nhật dài hạn vẫn cần xác định quyền truy cập, trạng thái kết nối và cách client bắt kịp dữ liệu.

## Chọn sản phẩm gateway theo việc nó thực sự làm được

Có ba hướng triển khai phổ biến:

| Hướng | Khi nào phù hợp | Điều cần xác minh |
| --- | --- | --- |
| Dịch vụ gateway managed hoặc proxy có sẵn | Cần routing và các chức năng edge được vận hành sẵn | Có hỗ trợ composition, protocol cần dùng, xác thực, discovery và cách mở rộng phù hợp không? |
| Framework gateway | Cần routing có cấu hình cùng handler riêng cho composition hoặc dịch giao thức | Framework xử lý proxy, header, method, body, timeout và streaming ra sao? |
| Tự viết dựa trên web framework | Cần mức tự do cao và nhóm sẵn sàng sở hữu hành vi proxy | Nhóm có kiểm thử được HTTP proxy semantics và vận hành mọi phần đã tự xây không? |

Tên gọi “API gateway” không đảm bảo sản phẩm hỗ trợ API composition. Một số proxy chỉ chuyển tiếp request theo rule. Nếu endpoint cần gọi nhiều backend, cần handler riêng hoặc một API query framework. Khi tự xây routing, rule nên được khai báo rõ và destination nên cấu hình bên ngoài code để môi trường phát triển, kiểm thử và chạy thật có thể dùng địa chỉ khác nhau.

Sách minh họa bằng các sản phẩm AWS, Kong, Traefik, Netflix Zuul và Spring Cloud Gateway; capability và trạng thái sản phẩm thay đổi theo phiên bản. Trong phiên bản sách phân tích, AWS API Gateway hỗ trợ routing, request/response transform và authentication nhưng không làm API composition; AWS Application Load Balancer cung cấp routing cơ bản, còn các giới hạn được sách ghi nhận gồm method-based routing, composition và authentication. Kong và Traefik hỗ trợ rule theo method/header/path, nhưng cần đội ngũ tự vận hành; Kong có plugin cho edge function, còn Traefik có thể tích hợp với một số service registry. Zuul dùng filter chain cho routing và edge function nhưng routing khi đó chủ yếu dựa vào path; Spring Cloud Gateway cho phép route theo method/header/path và chuyển request tới proxy hoặc custom handler chạy reactive.

Hãy dùng các mô tả đó như ví dụ về câu hỏi cần đánh giá; đừng xem feature matrix trong sách như thông tin hiện thời. Một rule routing nên xem xét method cùng path khi hai operation có cùng URL; reverse proxy phải giữ hành vi HTTP và header đúng; handler ghép API cần deadline, kiểm soát lỗi và context danh tính. Khi code gateway, tách phần khai báo route khỏi handler ghép dữ liệu, cấu hình địa chỉ service bên ngoài code, và dùng framework nếu tự viết proxy sẽ bắt nhóm phải tự xử lý nhiều chi tiết HTTP.

### Ví dụ: tách route chuyển tiếp khỏi handler ghép dữ liệu

Spring Cloud Gateway trong sách minh họa cách giữ hai loại endpoint trong cùng một ứng dụng mà không trộn phần định tuyến với logic điều phối dữ liệu. Figure 8.8 chia ứng dụng thành chương trình khởi động, package API theo capability, lớp cấu hình route, handler cho operation tùy chỉnh và các proxy gọi service. Framework cung cấp nền WebFlux/Reactor để handler có thể ghép các kết quả bất đồng bộ.

```mermaid
flowchart LR
  C["GET /orders/O-42"] --> R{"Chọn route theo method và path"}
  R -->|"Route chuyển tiếp /orders/**"| P["Proxy tới Order Service"]
  R -->|"Route cụ thể GET /orders/{id}"| H["OrderHandlers.getOrderDetails()"]
  H --> X["Các proxy service"]
  X --> S["Order · Kitchen · Delivery · Accounting"]
```

| Phần | Trách nhiệm trong ví dụ |
| --- | --- |
| `OrderConfiguration` | Khai báo rule chuyển tiếp thông thường và route tới handler tùy chỉnh |
| `orderProxyRouting` | Chuyển request thuộc `/orders/**` tới URL của Order Service |
| `orderHandlerRouting` | Bắt operation cụ thể `GET /orders/{orderId}` và gọi `OrderHandlers.getOrderDetails()` |
| `OrderHandlers` | Điều phối lời gọi tới các service rồi tạo response bên ngoài |
| Remote proxies | Gói lời gọi mạng tới service sở hữu dữ liệu |
| `OrderDestinations` | Đọc URL backend từ cấu hình bên ngoài, chẳng hạn properties hoặc biến môi trường |

Route cụ thể cho `GET /orders/{orderId}` được ưu tiên trên route tổng quát `/orders/**`; nếu không, request cần composition có thể chỉ bị chuyển thẳng tới Order Service. Hãy kiểm tra method lẫn path vì cùng một path có thể đại diện cho operation khác nhau. Cấu hình URL ở ngoài code giúp thay destination theo môi trường mà không sửa handler. Handler chỉ ghép dữ liệu phục vụ response; quy tắc trạng thái đơn, quyền truy cập theo record và invariant vẫn thuộc service sở hữu chúng.

Listing 8.4 bắt đầu ở cuối p306 nhưng phần xử lý tiếp theo nằm ở p307, boundary của R0299; vì vậy ví dụ này chưa suy diễn chi tiết cách mã hóa từng provider lỗi trong listing đó.

Gateway cũng phải tham gia kiến trúc vận hành chung: tìm địa chỉ service, phát metric/log/trace hữu ích và bảo vệ tài nguyên khi service chậm. Đây là các trách nhiệm được chia sẻ với nền tảng và service owner; gateway không thể tự đảm bảo một chuỗi downstream an toàn chỉ bằng cách nhận request ở edge.

## Theo dấu một request và thay đổi một điều kiện

Giả sử ứng dụng cần `GET /orders/O-42` để hiển thị trang đơn hàng. Contract quy định Order là dữ liệu bắt buộc; tiến độ nhà hàng, giao hàng và thanh toán có thể hiện trạng thái riêng. Request có deadline 800 ms. Gateway cấp tối đa 250 ms cho mỗi provider tùy chọn để còn thời gian hoàn thành response. Lịch gọi song song dưới đây giả định người gọi đã được phép xem O-42. Nếu Order Service phải xác nhận đơn tồn tại hoặc kiểm tra quyền theo record trước khi đọc các phần khác, hãy chờ bước đó rồi mới fan-out; đổi lại sẽ có thêm một lượt chờ nhưng tránh gọi thừa cho ID không hợp lệ hoặc không được phép. Các service vẫn phải kiểm tra quyền trên dữ liệu do mình sở hữu.

| Thời điểm kể từ lúc nhận request | Provider | Kết quả | Gateway làm gì? |
| --- | --- | --- | --- |
| 0 ms | Order Service | Bắt đầu đọc dữ liệu gốc | Giữ đây là phụ thuộc bắt buộc |
| 0 ms | Kitchen Service | Bắt đầu đọc tiến độ | Chạy song song vì không phụ thuộc response Order |
| 0 ms | Delivery Service | Bắt đầu đọc giao hàng | Chạy song song |
| 0 ms | Accounting Service | Bắt đầu đọc trạng thái thanh toán | Chạy song song |
| 90 ms | Accounting Service | Trả lỗi tạm thời | Đánh dấu payment `unavailable`; không đổi thành `unpaid` |
| 120 ms | Order Service | Trả `CONFIRMED` | Đã có phần cốt lõi để định danh đơn |
| 180 ms | Delivery Service | Trả vị trí và ETA | Ghi dữ liệu cùng thời điểm quan sát |
| 250 ms | Kitchen Service | Chưa trả lời trong ngân sách của provider | Đánh dấu tiến độ nhà hàng `unavailable`, dừng chờ phần này |

Gateway có thể trả order và delivery cùng trạng thái không khả dụng của Kitchen và Accounting, miễn là UI hiểu đúng trạng thái partial. Response không có nghĩa bốn service vừa đọc cùng một snapshot. Nếu hợp đồng buộc payment status phải có mặt để người dùng thực hiện thao tác tài chính, provider đó trở thành phụ thuộc bắt buộc; lỗi ở Accounting khiến endpoint không đủ dữ kiện và phải trả lỗi phù hợp. Nếu người dùng chỉ xem trang thông tin, UI có thể hiển thị các phần tải được và nói rõ phần nào chưa lấy được.

**Câu hỏi vận dụng:** Nếu Delivery Service không trả lời, ứng dụng có nên hiển thị “chưa có tài xế” không?

**Giải thích:** Không, hai tình trạng có ý nghĩa khác nhau. “Chưa có tài xế” là dữ liệu do service sở hữu xác nhận; timeout chỉ cho biết gateway chưa biết trạng thái. Response nên đánh dấu phần giao hàng `unavailable` hoặc báo lỗi toàn request nếu dữ liệu đó là bắt buộc. Khi điều kiện đổi từ trang xem sang thao tác cần vị trí giao hàng hiện tại, Delivery trở thành phụ thuộc bắt buộc và lựa chọn response cũng đổi theo.

## Tự kiểm tra trước khi chọn pattern

1. Một endpoint chỉ chuyển `GET /orders/O-42` tới Order Service. Nó cần API composition không? Vì sao?
2. Bốn provider độc lập có thể được gọi song song. Chi phí nào vẫn tăng theo số provider?
3. Query cần lọc và sắp xếp hàng triệu record theo field do ba service sở hữu. Vì sao gọi từng API rồi join trong gateway có thể không còn phù hợp?
4. Hai client cần response khác nhau nhưng có chung chính sách xác thực. Bạn chọn một gateway module hay nhiều BFF? Điều kiện nào làm quyết định đổi?

**Gợi ý trả lời:**

1. Không. Gateway chỉ cần định tuyến tới service sở hữu operation. Composition chỉ xuất hiện khi một response cần dữ liệu từ nhiều provider.
2. Số request nội bộ, tổng công việc downstream và nguy cơ lỗi vẫn phụ thuộc vào số provider. Parallelism có thể giảm phần thời gian chờ tuần tự, không làm giảm khối lượng gọi.
3. Gateway có thể phải tải nhiều dữ liệu để lọc/sắp xếp và hiểu cấu trúc của các service. Nếu query lặp lại và quan trọng, một read view chuyên biệt có thể tổ chức dữ liệu hiệu quả hơn; đổi lại phải vận hành độ trễ cập nhật và rebuild.
4. Một module chung phù hợp khi có thể phát hành độc lập và quy tắc chung đáng dùng lại. BFF riêng phù hợp khi client team cần nhịp thay đổi, scale hoặc cách ly lỗi riêng; đổi lại cần quản lý nhiều process và tránh lặp chức năng chung.

## Đọc tiếp

- [Giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/) để làm rõ semantics, timeout và trách nhiệm giữa các service.
- [API pagination, filtering và sorting](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để thiết kế truy vấn danh sách ở bề mặt API.
- [API caching và conditional requests](/vi/notes/go/api-caching-conditional-requests-and-negotiation/) để phân biệt dữ liệu cache với trạng thái hiện tại.
- [Bulk endpoint và công việc bất đồng bộ](/vi/notes/go/api-bulk-operations-and-async-jobs/) khi thao tác dài không phù hợp với một request chờ đồng bộ.
- Bài riêng về CQRS sẽ đi sâu vào read projection, event handler, độ trễ và cách dựng lại view.

## Nguồn và phạm vi

- *Microservices Patterns: With Examples in Java*, Chương 7, physical PDF pp.250–282. R0250 đối chiếu phần mở đầu và §§7.1–7.1.5, Figures 7.1–7.6: query `findOrder(orderId)`, vai trò composer/provider, vị trí triển khai, fan-out, overhead và availability. Trang 257 mở đầu cách dùng cache để giữ availability khi provider lỗi; phần giải thích tiếp theo, lựa chọn partial response và phân tích transactional consistency bắt đầu ở p258 và thuộc R0258. Sách nêu CQRS như hướng cho query khó ghép hiệu quả; phần triển khai read view được dành cho bài CQRS riêng. R0266 đối chiếu thêm drawbacks và replication lag để làm rõ chi phí của lựa chọn này. R0282 (p282) chốt tiêu chí: API composition là lựa chọn đơn giản nhất khi vẫn đáp ứng truy vấn; CQRS có thể xử lý query phức tạp hơn nhưng thêm công việc vận hành view và buộc client hiểu eventual consistency. Nội dung triển khai projection thuộc bài CQRS.
- *Microservices Patterns: With Examples in Java*, Chương 8, physical PDF pp.283–321: vấn đề API theo loại client, API gateway, BFF, quyền sở hữu, lựa chọn triển khai, I/O bất đồng bộ, partial failure và GraphQL. R0283 đối chiếu phần mở đầu và §§8.1–8.2.1, gồm Figure 8.2 về một request của monolith so với nhiều request của mobile client, khác biệt giữa web server/browser/đối tác, và Figure 8.3 về gateway làm điểm vào bên ngoài, định tuyến qua firewall và chuyển request tới service.
- *Microservices Patterns: With Examples in Java*, Chương 8, R0291, physical PDF pp.291–298: Figure 8.4, protocol translation, edge-function placement and the modular gateway in Figure 8.5; API-module routing/composition and ownership, the BFF alternatives in Figures 8.6–8.7, §8.2.2 gateway trade-offs, the Netflix case study and the opening of §8.2.4 on gateway design/performance. R0291 treats p299 only as the next-block boundary; the I/O-performance continuation and later partial-failure material remain with R0299 and following blocks.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0299, physical PDF pp.299–306: Listing 8.1 and sequential/concurrent composition; callback/Future limitations and reactive abstractions; gateway instance availability and circuit-breaker protection for slow/failing services; service discovery and observability as architecture-wide obligations; §8.3 implementation choices, the edition-era AWS/Kong/Traefik/Zuul comparison, Figure 8.8, Listings 8.2–8.4’s route/handler/proxy/config separation, method/path matching and externalized backend URLs. P307 is boundary-only and continues Listing 8.4’s partial-provider handling; it receives no credit in R0299.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0307, physical PDF pp.307–314: Listing 8.4’s required Order/optional provider strategy and reactive parallel composition; Listings 8.5–8.6’s service proxy and gateway startup; §8.3.3’s REST-client customization trade-offs, Figures 8.9–8.10, GraphQL/Falcor distinction, schema-driven API structure, Listing 8.7’s Query/object/field/enum types and client selection/aliases. P315 was the next-block boundary for R0307; R0315 below audits the resolver implementation. The source Listing 8.4 binds `Mono.when` to `Mono<Tuple4>`; the note flags this as inconsistent with the official Reactor 3.1 API (`when` yields `Mono<Void>`, `zip` combines values).
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, mục 3.2.3, PDF pp.109–110: ví dụ API Composition gọi Order, Kitchen và Delivery; caller phải quyết định dữ liệu nào là thiết yếu, dữ liệu nào có thể cache hoặc bỏ khỏi response khi một service lỗi.
- Sam Newman, *Building Microservices*, ấn bản thứ nhất, Chương 4 “Integration”, physical PDF pp.87–93: API composition, UI fragment composition, BFF và cách tiếp cận lai. Bài phân biệt ghép dữ liệu qua API với lắp ráp các mảnh giao diện đã render; chi tiết này không thay thế phần BFF ở trên.
- *Designing Web APIs*, Chương 6, physical PDF pp.95–109: nguồn bối cảnh về scaling và data-access pattern, gồm Slack Flannel lazy-loading và operation `rtm.connect` hẹp hơn `rtm.start`; pp.95–130 cũng được chia cho các bài chuyên biệt về bottleneck, index, cache, bulk/async, evolution, filter, pagination, rate limit, SDK, gzip và retry. Bài này chỉ dùng phần phù hợp với API client-specific, fan-out, partial response và giới hạn của nhiều lần đọc.
- *The Design of Web APIs, Second Edition*, Chương 13 §§13.1.3 và 13.3, PDF pp.343–347, Figures 13.3–13.4: trace màn hình banking minh họa luồng gọi nối tiếp và trade-off giữa giảm round trip với lượng payload; đây là ví dụ tối ưu use case, không phải định nghĩa hay yêu cầu phải dùng BFF.
- *The Design of Web APIs, Second Edition*, Chương 13 §13.3.4, PDF p.348, Figure 13.5: dashboard-specific operation giảm phần việc client phải phối hợp và tính toán; các số latency, byte và hạ tầng là số liệu của trace sách, không phải benchmark hiện hành.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: when substantial client-specific optimization is needed, an Experience API may sit above a reusable Business API; the additional layer remains conditional.

Tên sản phẩm và tính năng trong ví dụ sách phản ánh phiên bản tại thời điểm xuất bản. Bài giữ lại cơ chế và tiêu chí lựa chọn, không xem mô tả sản phẩm đó là bảng tính năng hiện thời.
- *Microservices Patterns: With Examples in Java*, Chapter 8, R0315, physical PDF pp.315–321 (printed pp.285–291): Listing 8.8’s resolver parent/argument/context inputs and Promise result; Figure 8.11’s recursive field execution; N+1 service fan-out; the separate roles of batching and request-scoped caching in Listing 8.9; Apollo–Express integration, request context, the security boundary, client variables/cache in Listings 8.10–8.11; and the chapter summary. P322 begins Chapter 9 and belongs to R0322. The source discusses round-trip reduction, not formal query-depth/complexity budgeting.
- Official reference: GraphQL Specification, September 2026, §§6.2.1–6.2.2 and §6.3.4. Query field execution normally permits parallelism; top-level mutation fields execute serially, which does not provide database transaction semantics. This is a targeted check of those rules, not a full specification audit: [GraphQL execution rules](https://spec.graphql.org/September2026/#sec-Normal-and-Serial-Execution).
