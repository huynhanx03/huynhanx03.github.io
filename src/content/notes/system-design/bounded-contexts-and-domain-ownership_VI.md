---
title: "Bounded context và quyền sở hữu dữ liệu"
category: "System Design"
tags: ["system-design", "domain-driven-design", "bounded-context", "data-ownership"]
description: "Tìm ranh giới nghiệp vụ từ ngôn ngữ và quy tắc, lập hợp đồng giữa các mô hình riêng, rồi xác định ai được quyền thay đổi dữ liệu."
updated: 2026-11-18
translationKey: "system-design/bounded-contexts-and-domain-ownership"
draft: false
---

Một người có thể vừa là khách hàng lập hóa đơn, vừa là người gửi yêu cầu hỗ trợ. Nếu ta tạo một kiểu Customer duy nhất rồi dùng nó ở mọi nơi, hai nhóm sẽ phải thống nhất một bộ trường và một ý nghĩa chung. Nhưng Billing cần biết ai chịu trách nhiệm pháp lý cho hóa đơn; Support cần biết nên liên hệ với ai và người đó đang có những yêu cầu nào. Một người có thể là cá nhân trong Support nhưng là nhân viên mua hàng của một công ty trong Billing.

Ranh giới miền giúp ta giữ những cách hiểu có lý do tồn tại riêng, đồng thời quy định cách chúng trao đổi. Bài này đi từ ví dụ Customer để xác định một bounded context, quyền sở hữu dữ liệu, hợp đồng giữa các context và nơi thực thi quy tắc. Ta cũng sẽ phân biệt ranh giới nghiệp vụ với ranh giới triển khai: một context có thể là module trong cùng ứng dụng; nó không tự động phải thành một microservice.

Newman mở chương bằng MusicCorp, một nhà bán lẻ nhạc giả tưởng đang chuyển trọng tâm từ cửa hàng vật lý sang kinh doanh online. Công ty là bối cảnh lặp lại để thử các cách chia miền; nó giúp ta theo cùng một bài toán qua nhiều chương, chứ không phải ví dụ về công nghệ âm nhạc hiện nay.

## Một từ có thể chỉ hai khái niệm khác nhau

Trong Support, Customer có thể là người đang trò chuyện với nhân viên. Những thông tin hữu ích là tên hiển thị, kênh liên lạc, ngôn ngữ và lịch sử yêu cầu. Trong Billing, Customer có thể là cá nhân hoặc tổ chức chịu trách nhiệm thanh toán. Những thông tin cần thiết lại là tên pháp lý, mã số thuế, địa chỉ xuất hóa đơn và trạng thái tài khoản.

Hai nhóm dùng cùng một từ nhưng đang giải quyết hai việc khác nhau. Nếu Support đổi tên hiển thị, Billing không nhất thiết phải thay đổi. Nếu Billing bổ sung quy tắc về quốc gia tính thuế, Support không nên phải hiểu hay lưu toàn bộ chính sách đó. Ngược lại, hai nhóm cũng có thể dùng hai từ khác nhau cho cùng một thứ. Tên gọi chỉ là đầu mối để hỏi; nó chưa đủ để chứng minh hai nơi đang nói cùng một khái niệm.

Ta cần hỏi thêm: ai dùng dữ liệu này, để thực hiện thao tác nào, theo quy tắc nào, và ai chịu trách nhiệm khi dữ liệu sai? Câu trả lời xác định nghĩa của từ trong từng ngữ cảnh nghiệp vụ.

## Mô hình miền cho nhóm một ngôn ngữ có phạm vi

Một **mô hình miền** mô tả những khái niệm và quy tắc cần thiết để giải quyết một phần bài toán. Nhóm làm việc dùng **ngôn ngữ chung** (ubiquitous language), hay từ vựng nghiệp vụ thống nhất, để gọi tên các khái niệm đó. Ngôn ngữ chung chỉ hữu ích khi mọi người biết phạm vi của nó: từ “Customer” trong Billing có thể khác từ “Customer” trong Support.

Phạm vi nơi một mô hình có ý nghĩa nhất quán được gọi là **bounded context**. Trong phạm vi ấy, tên gọi, dữ liệu và quy tắc cùng hướng tới một trách nhiệm nghiệp vụ. Ranh giới làm rõ chỗ nào mô hình còn đáng tin; vượt qua ranh giới, bên kia không nên mặc định rằng cùng một tên nghĩa là cùng một cấu trúc hoặc cùng một quy tắc.

Trong ví dụ của Newman về Music Corp, bounded context cũng là một ranh giới tổ chức có trách nhiệm rõ: Warehouse lo việc đóng gói và gửi hàng, còn Finance có thể phụ trách lương hoặc thanh toán chi phí vận chuyển. Chi tiết như warehouse dùng loại xe nâng nào chỉ thuộc về người vận hành kho; Finance không cần phụ thuộc vào nó. Context có thể chứa nhiều aggregate và chỉ công bố một số aggregate qua contract, còn các phần khác vẫn nội bộ. Khi các context được triển khai thành service, quan hệ giữa chúng mới trở thành phụ thuộc liên service.

Hãy hình dung domain như một tập hợp các vùng có mô hình riêng. Mỗi bounded context là một vùng mà quy tắc và từ vựng bên trong cùng thuộc về một cách hiểu; thông tin chỉ đi qua biên bằng giao diện được xác định. Sách ví biên này với màng tế bào: nó không ngăn mọi trao đổi, mà làm rõ thứ gì được phép đi vào, đi ra và theo cách nào.

Bounded context là khái niệm mô hình hóa, không phải cách nói khác của một tiến trình hay một database. Nó có thể được bảo vệ bằng package/module trong một ứng dụng. Nếu tổ chức cần triển khai độc lập, một context có thể thành một service hoặc được chia thành một nhóm service có liên quan. Quyết định triển khai đến sau việc hiểu ranh giới.

## Tìm ranh giới từ công việc, không bắt đầu từ bảng

Hãy bắt đầu bằng những việc tổ chức phải làm: lập hóa đơn, thu tiền, trả lời yêu cầu, điều phối giao hàng. Đây là các **business capability**—năng lực mà tổ chức cung cấp để tạo ra giá trị. Cách thực hiện một capability có thể thay đổi theo thời gian; trách nhiệm cốt lõi của nó thường ổn định hơn một quy trình hay một bảng dữ liệu cụ thể.

Sau đó tìm các phần chuyên môn trong miền vấn đề, gọi là **subdomain**. Chẳng hạn một hệ thống bán hàng có thể có phần tiếp nhận đơn, quản lý bếp, giao hàng và tài chính. Capability và subdomain có thể gần nhau nhưng chúng nhìn bài toán từ hai góc độ: capability mô tả tổ chức làm việc gì; subdomain phân chia phần kiến thức của vấn đề mà phần mềm cần mô hình hóa.

Ở đầu chương về chiến lược phân rã, Richardson nhấn mạnh nên tổ chức service quanh **mối quan tâm nghiệp vụ**, không chỉ quanh các phần kỹ thuật như giao diện hay database. Mary nhận ra rằng “chuyển sang microservices” chưa trả lời được phải chia chức năng nghiệp vụ thế nào. Một dấu hiệu của mô hình chưa có ranh giới tốt là **god class**: lớp gom nhiều trách nhiệm và phụ thuộc chéo, khiến các phần khó tách. Không phải cứ lớp được nhiều nơi gọi là god class; vấn đề là trách nhiệm cùng dependency bị cuộn vào một chỗ.

Không có một mức capability cố định phải trở thành service. Trong ví dụ FTGO, nhóm gom các phần kế toán vào một service, nhưng tách việc nhận đơn, quản lý bếp và giao hàng thành các service khác nhau; quản lý khả năng nhận chuyến và giao chuyến được để chung vì chúng gắn chặt với nhau. Đây là một cách phân chia ban đầu để thử, không phải phép biến đổi tự động từ sơ đồ tổ chức sang topology service.

Cuối cùng, quan sát các thao tác và lý do khiến chúng thay đổi. Những trạng thái nào luôn phải đúng cùng nhau? Nhóm nào thay quy tắc này? Ai cần dùng dữ liệu để hoàn thành một bước? Ở mức module, SRP khuyến khích gom một trách nhiệm rõ; Common Closure Principle khuyến khích để các phần thường đổi vì cùng một lý do ở cùng nơi. Khi áp dụng ý này ở mức service, mục tiêu là giảm số service phải thay đổi và phát hành cho một yêu cầu. Đây là lăng kính để thử boundary, không phải luật chia hệ thống theo kích thước.

Cách tìm này giúp tránh chia theo bảng CRUD: một bảng Customer không tự chứng minh mọi nhóm dùng nó phải thuộc cùng một miền. Nếu một thao tác phải kiểm tra thông tin ở nhiều context hoặc cần quá nhiều lượt gọi qua lại, hãy xem lại boundary và việc capability nào thực sự phải phối hợp.

Hai câu hỏi theo đúng thứ tự là: **context này làm công việc gì cho domain?** Sau đó mới hỏi **nó cần dữ liệu nào để làm việc ấy?** Bắt đầu từ danh sách dữ liệu thường dẫn tới service CRUD, nơi mỗi bảng có endpoint nhưng không có ai chịu trách nhiệm cho một khả năng nghiệp vụ hoàn chỉnh. Các context vẫn có thể trao đổi dữ liệu; điều quan trọng là trao đổi phục vụ capability và hợp đồng nêu rõ ý nghĩa.

### Từ cây business capability đến service candidate

Capability mô tả **tổ chức cần làm công việc gì**, thường ổn định hơn cách thực hiện công việc ấy. Sách minh họa điều này bằng năng lực nhận tiền gửi: việc từng cần nhân viên tại quầy có thể chuyển sang ATM hoặc điện thoại mà trách nhiệm kinh doanh vẫn là nhận tiền gửi. Công ty bảo hiểm có thể có underwriting, claims management, billing và compliance; cửa hàng trực tuyến có thể có order management, inventory management và shipping. Có thể tìm capability bằng cách phân tích mục đích, cấu trúc, quy trình, input, output và service-level agreement. Mỗi capability lại có thể chia thành sub-capability, như claims management gồm quản lý thông tin claim, review và payment.

Cây FTGO đặt Supplier Management, Consumer Management, Order Taking and Fulfillment và Accounting ở cấp cao. Một số nhánh trong cây được Figure 2.8 thử ánh xạ như sau:

| Capability hoặc sub-capability | Service candidate | Lý do trong ví dụ |
| --- | --- | --- |
| Courier Management | Courier | Courier và restaurant là hai loại supplier rất khác nhau |
| Restaurant Information Management | Restaurant | Quản lý menu, vị trí và giờ mở cửa của restaurant |
| Consumer Management | Consumer | Giữ thông tin consumer cho quy trình đặt món |
| Order Management | Order | Nhận và quản lý order |
| Restaurant Order Ticket Management | Kitchen | Quản lý bước chuẩn bị order tại nhà hàng |
| Courier Availability + Delivery Management | Delivery | Hai trách nhiệm gắn chặt trong logistics |
| Consumer, Restaurant và Courier Accounting | Accounting | Gom các loại accounting có cách xử lý tương tự |

Bản đồ còn cho thấy Order Taking and Fulfillment tách thành ba service cho ba giai đoạn. Payments cho restaurant/courier và billing cho consumer được để chung ở lần phân rã đầu; chúng có thể tách về sau nếu khác biệt nghiệp vụ đủ rõ.

Đừng đọc hình này như sơ đồ chuẩn phải sao chép. Nó là giả thuyết ban đầu. Theo dõi cộng tác sau khi gán operation: nếu các service gọi qua lại quá nhiều, cân nhắc gộp; nếu một service tích tụ trách nhiệm và thay đổi phức tạp, cân nhắc tách. Cây capability giúp nhóm nhìn cấu trúc công việc tương đối ổn định; subdomain giúp nhận diện model/vocabulary khác nhau; cả hai cần được đối chiếu với luồng thay đổi và chi phí giao tiếp.

## Đi từ yêu cầu đến thao tác, ranh giới và API

Trong *Microservices Patterns*, một cách bắt đầu là chuyển yêu cầu thành **system operation**—thao tác mà hệ thống cần hỗ trợ—trước khi chọn REST, RPC hay messaging. Từ user story và tình huống cụ thể, nhóm phác một domain model cấp cao làm từ vựng chung: danh từ gợi ý các khái niệm; động từ gợi ý thao tác. Đây chỉ là bước khám phá ban đầu. Model này chưa phải schema, cũng chưa phải model nội bộ cuối cùng của từng service.

| Bước | Câu hỏi | Ví dụ đặt đơn |
| --- | --- | --- |
| 1. Xác định thao tác | Người dùng hoặc hệ thống muốn làm gì? | `createOrder` tạo dữ liệu; `findAvailableRestaurants` đọc dữ liệu |
| 2. Mô tả hành vi | Thao tác cần đầu vào nào, điều kiện nào phải đúng trước, và kết quả nào phải đúng sau? | Trước khi tạo đơn, nhà hàng phải phục vụ được địa chỉ; sau thao tác, đơn có mã và trạng thái xác định |
| 3. Thử ranh giới | Capability hay subdomain nào sở hữu các quy tắc và trạng thái liên quan? | Order chịu trách nhiệm nhận đơn; Restaurant xác nhận menu và khu vực giao |
| 4. Giao thao tác và hợp tác | Service nào nhận thao tác? Nó cần contract nào từ service khác? | Order gọi các khả năng cần thiết từ Restaurant, Kitchen hoặc Accounting |

Command thay đổi dữ liệu; query đọc dữ liệu. Khi mô hình hóa command, ghi rõ precondition, postcondition và ai chịu trách nhiệm bảo vệ chúng. Table 2.1 minh họa cách làm này bằng `createOrder` và `acceptOrder` ngay bên dưới. Các điều kiện giúp xác định owner của invariant và phạm vi transaction cục bộ; chúng không bảo đảm một service khác sẽ phản hồi hoặc dữ liệu bên ngoài còn hợp lệ lúc command chạy.

### Đặc tả operation: điều kiện trước và kết quả sau

Bảng đặc tả của sách làm rõ hai lệnh thay đổi dữ liệu. `createOrder` nhận consumer, phương thức thanh toán, địa chỉ và thời điểm giao, restaurant cùng các line item. Các precondition là consumer có thể đặt hàng, từng line item thuộc menu của restaurant, và địa chỉ/thời điểm nằm trong vùng phục vụ. Khi thành công, thao tác trả `orderId`, thẻ được ủy quyền theo tổng đơn và một order mới được tạo ở trạng thái `PENDING_ACCEPTANCE`. `acceptOrder(restaurantId, orderId, readyByTime)` chỉ hợp lệ khi order đang chờ nhà hàng chấp nhận và có courier sẵn sàng; operation này không trả giá trị; postcondition là trạng thái chuyển thành `ACCEPTED`, thời gian sẵn sàng được ghi lại và courier được gán.

Đặc tả này nối kịch bản với nơi phải bảo vệ invariant. Nó không hàm ý mọi precondition phải được kiểm tra trong cùng một database transaction: thông tin restaurant, thanh toán và courier có thể thuộc các owner khác nhau. Ranh giới service quyết định ai điều phối, dữ liệu nào đi qua contract và cách xử lý khi một điều kiện không còn đúng lúc lệnh được thực hiện.

Query cũng được rút ra từ bước người dùng cần làm: người dùng nhập địa chỉ và thời điểm giao, hệ thống tìm restaurant phù hợp, người dùng chọn một nơi, xem menu rồi chọn món. `findAvailableRestaurants(deliveryAddress, deliveryTime)` phải tìm restaurant ở gần vị trí đó và loại nơi không thể nhận đơn đúng lúc cần chuẩn bị, đóng gói và giao; `findRestaurantMenu(restaurantId)` trả thông tin restaurant cùng các món trong menu. Query tìm nơi giao được vừa cần geospatial search vừa cần lọc thời gian, nên có thể trở thành phần quan trọng về hiệu năng nếu người dùng chạy nó mỗi lần đặt đơn. Nếu flow buộc client gọi rất nhiều API nối tiếp, hãy thử batch API hoặc xem lại ranh giới; không nên thêm round trip mạng chỉ để giữ từng capability thành service.

Ba bước “xác định system operation → chọn service boundary → định nghĩa API và cách cộng tác” là một vòng lặp, không phải công thức máy móc. Khi gán operation cho service, hãy lần theo dữ liệu và điều kiện nghiệp vụ cần để xử lý nó; nếu cần service khác, bổ sung contract cộng tác rồi xem lại chi phí. Quá nhiều round trip làm tăng latency; gọi đồng bộ khiến khả năng hoàn thành phụ thuộc vào service khác; cập nhật nhiều nơi làm consistency khó hơn; một god class dùng khắp nơi có thể kéo các phần đáng ra tách biệt vào cùng boundary. Nếu những chi phí đó không chấp nhận được, thử đổi cách chia, dữ liệu cần trao đổi hoặc hình thức cộng tác trước khi chọn giao thức cụ thể.


Một **bounded context** xác định phạm vi mà vocabulary và domain model có nghĩa nhất quán, cùng code artifact hiện thực model đó. Context có thể được triển khai bằng một service hoặc một nhóm service. Vì vậy ánh xạ trong Figure 2.9 là một lựa chọn: mỗi subdomain có service/model riêng có thể giúp team tự chủ và hạn chế god class, nhưng không phải quy tắc một subdomain bằng đúng một process. Nếu nhiều subdomain do cùng nhóm sở hữu và không cần trao đổi qua mạng, chúng có thể ở cùng module/context; hãy tách khi khác biệt về model, ownership, nhịp thay đổi hoặc cách phối hợp đủ lớn.

## Subdomain, bounded context và service trả lời những câu khác nhau

Subdomain thuộc về cách ta phân tích miền vấn đề. Bounded context là phạm vi nơi một mô hình và ngôn ngữ có nghĩa nhất quán. Service là thành phần triển khai có giao diện và cách vận hành cụ thể. Chúng có thể tương ứng, nhưng không bắt buộc phải một-một.

Trong DDD, **domain** là toàn bộ miền vấn đề của ứng dụng; **subdomain** là một phần tri thức nghiệp vụ trong miền đó. Domain model ghi lại kiến thức dùng để giải quyết vấn đề, còn **ubiquitous language** là vocabulary chung mà nhóm dùng trong thiết kế và code. Không cần ép toàn doanh nghiệp dùng chung một model `Order` hay `Customer`: mô hình bao quát thường khó để các nhóm thống nhất và lại không đủ phù hợp với công việc riêng của từng nhóm. FTGO có các subdomain như order taking, order management, kitchen management, delivery và financials. Chúng gần với business capability nhưng khác trọng tâm: capability mô tả tổ chức làm gì; subdomain khoanh vùng phần bài toán cần kiến thức và model nghiệp vụ riêng.

Một ứng dụng có thể giữ Billing và Support thành hai module riêng trong một modular monolith. Ranh giới code, API nội bộ và quyền ghi dữ liệu vẫn có thể rõ dù cả hai module chạy trong cùng một tiến trình. Ngược lại, việc tách một service thành nhiều service nhỏ không tự tạo ra các ranh giới nghiệp vụ tốt nếu chúng vẫn sửa chung một mô hình và phụ thuộc lẫn nhau.

Với một domain mới, một điểm khởi đầu thận trọng là mô hình hóa các context thành module trong cùng codebase, giữ public interface nhỏ và phần còn lại ẩn bên trong. Khi hiểu rõ hơn về công việc, module đó có thể trở thành ứng viên cho một service độc lập. Một nhóm đã hiểu domain và có nhu cầu vận hành thật có thể chọn service sớm hơn; ý chính không phải “luôn dùng monolith”, mà là đừng trả chi phí mạng và phối hợp trước khi boundary đủ vững để tạo giá trị.

Đừng biến mỗi danh từ trong sơ đồ thành một service. Hãy chọn phạm vi đủ rộng để giữ những quy tắc và thay đổi thường đi cùng nhau, nhưng đủ rõ để mô hình không phải phục vụ các nhóm có nhu cầu mâu thuẫn.

Chương 5 của *Microservices Patterns* nối ý tưởng model theo phạm vi với cách tổ chức code: mỗi service giữ domain model của nó, còn entity, value object, factory, repository và service là những vai trò bên trong model ấy. Đây là một lớp quyết định khác với việc tìm bounded context: nó không buộc một context phải tương ứng đúng một service, và cũng không biến domain model thành schema dùng chung cho toàn ứng dụng.

## Một context lớn có thể chứa các ranh giới nhỏ hơn

Hãy tưởng tượng một context Kho hàng gồm ba phần: hoàn tất đơn, nhận hàng mới và kiểm kê. Chúng có thể dùng ngôn ngữ, quy tắc và mô hình riêng bên trong. Nhưng nếu chỉ một nhóm quản lý cả ba, chúng hiếm khi cần trao đổi qua API mạng, và mọi consumer bên ngoài chỉ cần giao tiếp với năng lực “Kho hàng”, có thể giữ chúng dưới một ranh giới lớn hơn.

Nếu một phần bắt đầu có consumer, nhịp thay đổi hoặc đội sở hữu khác hẳn, ta có thể đưa nó lên thành ranh giới cấp cao hơn. Ranh giới lồng nhau giúp nói về cấu trúc nội bộ mà không buộc mỗi phần nhỏ phải thành một service. Ranh giới của team có thể là một dữ kiện để xét, nhưng không nên là lý do duy nhất: hãy kiểm tra mức phối hợp, tính cô lập khi kiểm thử và những hợp đồng mà các nhóm thật sự cần.

Không có một sơ đồ duy nhất luôn đúng. Figures 3-2 và 3-3 đặt cạnh nhau hai khả năng: order fulfillment, inventory và goods receiving có thể còn nằm dưới Warehouse, hoặc được đưa lên thành context cấp cao riêng. Nếu các nhóm khác nhau sở hữu chúng, cách thứ hai có thể phản ánh trách nhiệm thật; nếu một nhóm quản lý cả kho, cấu trúc lồng nhau có thể đơn giản hơn. Nó còn giúp consumer khác kiểm thử qua một API Warehouse có phạm vi rộng thay vì stub từng service nội bộ; khi cần end-to-end test, có thể chạy các phần bên trong cùng nhau và cô lập collaborator bên ngoài.

## Mỗi context giữ mô hình phù hợp với công việc của nó

Ta có thể đặt tên tường minh cho hai cách hiểu về Customer:

| Context | Mô hình nội bộ | Câu hỏi nó cần trả lời | Ai là nguồn có thẩm quyền? |
| --- | --- | --- | --- |
| Billing | BillingCustomer, Invoice, BillingAccount | Có thể phát hành hóa đơn nào cho khách hàng pháp lý này? | Billing |
| Support | SupportProfile, SupportCase | Nên liên hệ người nào và họ đang cần hỗ trợ gì? | Support |

Billing không cần lịch sử trò chuyện để kiểm tra một hóa đơn. Support không cần mã số thuế hay thông tin thanh toán thô để ghi nhận một cuộc gọi. Mỗi context có thể dùng cấu trúc lưu trữ khác nhau nếu điều đó phù hợp với việc đọc và cập nhật dữ liệu. Mô hình nghiệp vụ, mô hình database và mô hình gửi qua API cũng có thể khác nhau; xem thêm [các mô hình dữ liệu cho API](../../go/api-data-models-json-and-schemas/) và [các mô hình dữ liệu database](../../database/data-models-relational-document-key-value-and-graph/).

Có thể lần theo các lớp biểu diễn từ nghiệp vụ sang ứng dụng, từ ứng dụng sang contract API, rồi đến mô hình database và bytes trên thiết bị lưu trữ. Mỗi lớp trả lời một câu hỏi khác nhau. Khi database đổi cách tổ chức hàng để đọc nhanh hơn, điều đó không tự làm thay đổi ý nghĩa của Customer trong Billing hay Support. Chương 3 của DDIA giải thích rộng các mô hình quan hệ, document, graph và truy vấn; những lựa chọn đó được học trong bài database riêng.

Điều này không có nghĩa phải sao chép mọi trường hoặc cấm mọi thư viện dùng chung. Vấn đề xuất hiện khi một schema hoặc kiểu dữ liệu trở thành hợp đồng ngầm bắt mọi nhóm phải thay đổi cùng nhau, dù họ không cùng sở hữu quy tắc hay nghiệp vụ đó.

Ví dụ trong *Building Microservices* làm rõ ranh giới giữa phần chia sẻ và phần ẩn. Figure 3-1 cho thấy Finance cần lượng hàng để tạo stock report và định giá công ty, nhưng không cần hiểu toàn bộ cách kho vận hành. Một mô hình `StockItem` tối thiểu có thể được chia sẻ; picker, trolley, vị trí shelf và sổ cái vẫn thuộc các context của chúng. Chỉ phần mô hình cần cho việc cộng tác mới đi qua biên.

Tên gọi giống nhau cũng không bảo đảm cùng ý nghĩa. “Return” ở phía khách hàng có thể là yêu cầu gửi nhãn trả hàng, gửi kiện hàng và chờ hoàn tiền; trong kho, return có thể là kiện hàng quay về cùng yêu cầu đưa món hàng vào tồn kho. Hai context có thể dùng cùng từ nhưng cần trạng thái, dữ liệu và quy trình nội bộ khác nhau.

## Context map ghi lại hai bên trao đổi điều gì

Một **context map** là bản đồ cho biết các context liên hệ ra sao: bên nào sở hữu dữ liệu, bên kia cần biết gì, thuật ngữ được chuyển nghĩa thế nào, và hợp đồng nào cho phép trao đổi. Nó không chỉ là sơ đồ service. Nếu chỉ vẽ hai ô rồi nối mũi tên mà không ghi ý nghĩa và chủ sở hữu, người đọc vẫn chưa biết bên nào có quyền sửa sự thật.

Ví dụ, Support cần trả lời câu hỏi về trạng thái hóa đơn nhưng không được phép tự sửa hóa đơn. Billing công bố một hợp đồng đọc tối thiểu; Support chuyển kết quả đó thành cách hiển thị phù hợp với SupportCase.

| Phần của hợp đồng | Quyết định trong ví dụ |
| --- | --- |
| Chủ sở hữu sự thật | Billing sở hữu hóa đơn và trạng thái phát hành |
| Consumer | Support cần một phần thông tin để xử lý yêu cầu |
| Nội dung được trao đổi | Mã hóa đơn, trạng thái, số tiền, đơn vị tiền và thời điểm ghi nhận trạng thái |
| Cách hiểu phía Support | Trạng thái dùng để giải thích yêu cầu; không trao quyền cập nhật hóa đơn |
| Độ mới | Nếu là bản chiếu cục bộ, phải ghi nhận thời điểm cập nhật; nếu cần câu trả lời hiện tại, hỏi Billing |

```mermaid
flowchart LR
  subgraph B[Billing context]
    BC[BillingCustomer]
    I[Invoice]
    BC --> I
  end
  subgraph C[Support context]
    SP[SupportProfile]
    SC[SupportCase]
    SP --> SC
  end
  I -->|InvoiceSummary contract| SC
```

Hợp đồng có thể là API đồng bộ, một message/event, hoặc một adapter nội bộ trong ứng dụng cùng tiến trình. Chọn cách nào phụ thuộc độ mới dữ liệu, yêu cầu sẵn sàng, độ trễ và chi phí phối hợp. Dù dùng cách nào, contract phải giữ rõ ý nghĩa và quyền sở hữu. Cách truyền tải chỉ là một phần của [giao tiếp giữa các thành phần](../../network/api-communication/).

Giao tiếp nên dùng các khái niệm nghiệp vụ mà hai bên thực sự cần, rồi phản ánh chúng trong interface. Finance không cần gọi thao tác như `read_warehouse_table`; nó cần kết quả có nghĩa như “mức tồn kho của mặt hàng” để làm báo cáo. Interface quanh nghiệp vụ giúp bên cung cấp đổi cách lưu trữ mà không bắt consumer hiểu cấu trúc nội bộ, đồng thời cho ta thấy capability nào đang cộng tác.

## Dịch mô hình ở biên thay vì ép hai bên dùng một schema

Khi Support nhận BillingInvoiceStatus, nó có thể chuyển trạng thái đó thành nội dung phù hợp cho nhân viên hỗ trợ. Support không cần mang toàn bộ đối tượng Invoice của Billing vào mô hình riêng. Phần chuyển đổi ở biên giúp một context dùng hợp đồng của bên kia mà không để mọi chi tiết bên ngoài tràn vào mô hình nội bộ.

Trước khi công bố một trường, hãy hỏi consumer sẽ làm gì với nó. Nếu Support chỉ cần biết hóa đơn đang mở hay đã thanh toán, trả thêm mã số thuế, thông tin thanh toán hoặc toàn bộ lịch sử kế toán sẽ tạo ra dữ liệu thừa và thêm trách nhiệm bảo vệ dữ liệu. Một contract nhỏ không chỉ giảm coupling; nó giới hạn điều bên nhận được phép hiểu và phụ thuộc.

Bản đồ cũng cần ghi rõ điều gì xảy ra khi contract đổi: ai thông báo, consumer nào bị ảnh hưởng, có giai đoạn tương thích hay không, và khi nào có thể bỏ trường cũ. Điều này quan trọng ngay cả khi hai module chưa gọi nhau qua mạng; một interface dùng chung vẫn có thể là nơi thay đổi lan rộng.

## Quy tắc nghiệp vụ phải có một nơi chịu trách nhiệm

Giả sử Billing chỉ được phát hành hóa đơn khi tài khoản có đủ thông tin pháp lý và đang được phép giao dịch. Đây là quy tắc quyết định Billing có tạo hóa đơn hay không. Support có thể hiển thị trạng thái, nhưng không nên tự đặt một bản sao của quy tắc rồi ghi đè kết quả của Billing.

Mỗi thao tác quan trọng nên có đầu vào, điều kiện trước và kết quả sau. Với thao tác IssueInvoice, đầu vào có thể gồm mã khách hàng Billing, dòng hàng, số lượng và đơn vị tiền. Điều kiện trước gồm tài khoản hợp lệ, mặt hàng có thể tính hóa đơn và số tiền thỏa chính sách. Kết quả sau là hóa đơn được tạo ở trạng thái đã xác định, hoặc không có hóa đơn nếu điều kiện không đạt.

Mô tả trước/sau giúp xác định owner và phạm vi giao dịch. Nếu trạng thái tài khoản và việc tạo hóa đơn phải được kiểm tra, cập nhật nguyên tử, Billing phải là nơi kiểm soát thao tác đó bằng transaction và cơ chế concurrency phù hợp. Bounded context tự nó không tạo ra transaction hay bảo đảm tính đúng; nó cho ta biết ai chịu trách nhiệm xây và giữ bảo đảm ấy. Xem thêm [transaction và ACID](../../database/acid/).

## Một model Customer toàn cục biến thành god object ra sao

Figure 2.10 trong *Microservices Patterns* cho thấy vấn đề rõ hơn: class `Order` vừa giữ tổng tiền, thời gian giao, trạng thái, thời gian lấy món và mã giao dịch; vừa có nhóm thao tác nhận đơn, restaurant chấp nhận/từ chối đơn, delivery gán courier và ghi nhận lấy/giao món. Nó còn nối tới Address, Courier, Consumer, Restaurant, PaymentInfo và OrderLineItem. Các phần ấy cùng liên quan tới một đơn hàng nhưng phục vụ những công việc và quy tắc thay đổi khác nhau. Dồn chúng vào một class khiến mỗi nhóm phải hiểu và phối hợp với trạng thái của nhóm khác.

Chia theo context làm lộ ra rằng các nhóm cần những góc nhìn khác nhau. Trong ví dụ giao đồ ăn của *Microservices Patterns*, Delivery chỉ cần thời gian và địa điểm lấy/giao cùng tài xế; Kitchen dùng Ticket với thời gian chuẩn bị và món cần làm; Order giữ trạng thái tiếp nhận, số tiền và các phần liên quan tới đặt hàng. Chúng cùng nói về một đơn hàng trong đời thực nhưng không cần cùng một lớp nội bộ.

| Context trong FTGO | Mô hình riêng và dữ liệu cần | Trách nhiệm nổi bật |
| --- | --- | --- |
| Delivery Service | `Delivery`: trạng thái, giờ lấy/giao dự kiến, địa chỉ lấy/giao và courier | Lập lịch, theo dõi và xác nhận giao hàng; không cần toàn bộ thông tin thanh toán hay nhà hàng |
| Kitchen Service | `Ticket`: trạng thái, giờ khách muốn nhận, giờ cần chuẩn bị xong và các `TicketLineItem` gồm số lượng/món | Cho nhà hàng biết cần chuẩn bị gì; không quản lý consumer, payment hay delivery |
| Order Service | `Order`: trạng thái nhận đơn, tổng tiền, thời gian giao và các liên hệ cần thiết tới address, payment, consumer, restaurant, line item | Bảo vệ quy tắc nhận và xử lý order |

Các Figure 2.11–2.13 nhấn mạnh rằng ba đối tượng này là các mô hình nghiệp vụ riêng của Delivery, Kitchen và Order, không phải ba bảng phải đồng bộ từng trường. Ta vẫn cần contract để chuyển thông tin có ý nghĩa giữa chúng và một quy trình giữ trạng thái liên quan nhất quán.

Hai lối tắt đều có giá. Một database Order dùng chung giúp mọi service đọc cùng schema nhưng buộc các nhóm phối hợp khi schema đổi. Một Order Service chỉ cung cấp CRUD cho dữ liệu của người khác có thể trở thành **data service** với domain model nghèo nàn, không thực sự sở hữu business rule. Mô hình riêng theo context giữ trách nhiệm rõ hơn, nhưng yêu cầu contract và cơ chế đồng bộ có chủ đích.

Ngay trong một service, ta còn cần xác định dữ liệu nào phải nhất quán cùng nhau. Aggregate cung cấp một ranh giới hẹp hơn service: thay đổi đi qua root, còn invariant cần được giữ trong cùng transaction nên nằm trong phạm vi aggregate đó. Các aggregate khác liên kết bằng identity thay vì kéo cả object graph sang nhau. Đây không phải lý do gom mọi thứ của service vào một aggregate; aggregate quá lớn làm nhiều thao tác không liên quan tranh chấp cùng root. Bài [mô hình dữ liệu thuần và quy tắc nghiệp vụ trong service](/vi/notes/go/plain-models-and-service-rules/) đi qua quy tắc root, transaction và ví dụ đơn hàng chi tiết hơn.

*Monolith to Microservices* đưa một ví dụ ngắn cho cùng nguyên tắc: Payment gửi yêu cầu để Invoice chuyển sang `Paid`, hoặc phát event để aggregate Invoice tự thực hiện chuyển trạng thái. Aggregate là nơi giữ lifecycle; lời gọi từ bên ngoài không thể ép nó chấp nhận trạng thái sai. Một Customer có thể liên hệ với nhiều Order nhưng vẫn là các aggregate riêng. Ta giữ riêng khi mỗi khái niệm có vòng đời và quy tắc sở hữu riêng, thay vì gom chúng chỉ vì có quan hệ.

## Tách mô hình không làm trạng thái tự đồng bộ

Trong FTGO, sau khi Order Service ủy quyền thanh toán thành công, quy trình cần làm Ticket xuất hiện ở Kitchen Service. Nếu nhà hàng từ chối qua Kitchen Service, Order phải bị hủy và Billing phải hoàn/ghi có cho khách. Trạng thái được giữ ở nhiều owner nên chúng không thể được cập nhật bằng một transaction database cục bộ. Sách để phần Saga giải quyết cách điều phối những transaction cục bộ này ở chương sau. Khi hiển thị trạng thái đơn cho khách, ứng dụng còn phải chuyển mô hình nội bộ của Order thành cách diễn đạt phù hợp với client; sách nêu API Gateway là nơi thường thực hiện phần dịch ấy.

Nếu Support lưu một bản chiếu trạng thái hóa đơn, nó có thể cũ hơn Billing. Đó là đánh đổi có thật, không phải chi tiết triển khai vô hình. Khi nhân viên chỉ cần biết trạng thái gần nhất, bản chiếu có thể giảm phụ thuộc trực tiếp. Khi phải trả lời chính xác “hóa đơn đã thanh toán ngay lúc này chưa?”, Support cần hỏi nơi sở hữu sự thật hoặc báo rằng chưa thể xác nhận.

Một luồng đồng bộ cần xử lý phụ thuộc thời gian và lỗi: request timeout không chứng minh hóa đơn không tồn tại; một event đến trễ không thể ghi đè trạng thái mới hơn; một consumer phải phân biệt dữ liệu chưa cập nhật với trạng thái “không có hóa đơn”. Những cơ chế như retry, idempotency, event ordering và saga có bài riêng. Ở đây chỉ cần giữ nguyên tắc: quyền sở hữu dữ liệu không xóa nhu cầu đồng bộ; nó làm rõ ai phát ra sự thật, ai nhận bản sao và giới hạn của bản sao đó.

Một giải pháp truyền thống là transaction phân tán hai giai đoạn (2PC), nhưng sách lưu ý đây không phải lựa chọn tốt cho nhiều ứng dụng hiện đại. Saga thay bằng chuỗi transaction cục bộ được điều phối qua messaging; đổi lại, trạng thái có thể nhất quán sau cùng và quy trình phức tạp hơn transaction ACID đơn. Nếu nghiệp vụ không chấp nhận khoảng thời gian trạng thái chưa khớp, hãy xem lại boundary và giữ dữ liệu cùng invariant trong một service/consistency boundary thay vì giả định Saga tạo ra atomicity toàn cục.

## Event storming có thể giúp phát hiện ngôn ngữ và ranh giới

Event storming là buổi làm việc để người hiểu nghiệp vụ và người xây hệ thống cùng lần theo những sự kiện đã xảy ra: một hóa đơn được phát hành, một yêu cầu hỗ trợ được mở, một đơn hàng được nhà hàng chấp nhận. Từ chuỗi sự kiện, nhóm hỏi ai có thể kích hoạt chúng, dữ liệu nào cần có trước, và quy tắc nào quyết định trạng thái kế tiếp.

*Microservices Patterns* mô tả buổi event storming qua ba lượt. Đầu tiên, người hiểu nghiệp vụ cùng nêu các sự kiện miền đã xảy ra và xếp chúng thành một timeline. Tiếp theo, nhóm tìm trigger của từng event: hành động của người dùng, hệ thống bên ngoài, một event khác hoặc thời gian trôi qua. Cuối cùng, nhóm hỏi aggregate nào nhận command và phát event tương ứng. Câu hỏi chuyển dần từ “đã xảy ra chuyện gì?” sang “điều gì làm nó xảy ra?” rồi “phần nào chịu trách nhiệm giữ quy tắc?”.

Figure 5.10 minh họa cách dùng sticky note: hình dùng cam cho event, xanh dương cho command, vàng cho aggregate và hồng cho policy. Đây là quy ước trực quan của ví dụ trong sách, không phải chuẩn bắt buộc. Điều quan trọng là nhìn ra quan hệ giữa sự kiện, trigger và aggregate; sách ghi nhận một workshop vài giờ có thể làm lộ nhiều khái niệm và là bước đầu để xây domain model. Sau buổi đó, nhóm vẫn phải kiểm tra lại ranh giới và quyền sở hữu trong các quy trình thật.

Newman cũng nhấn mạnh có thể mời đồng nghiệp không lập trình tham gia quá trình khám phá domain. Event storming không chỉ để kỹ sư phác event hay service; người làm nghiệp vụ giúp kiểm tra xem từ ngữ, chuỗi sự kiện và trách nhiệm có phản ánh công việc thật không.

Cuộc trao đổi còn có thể làm lộ một từ đang được dùng theo nhiều nghĩa, một quy trình cần nhiều nhóm phối hợp, hoặc một bước mà không ai nhận quyền quyết định. Sau đó nhóm có thể gom trách nhiệm, xác định model owner và vẽ context map. Event storming hỗ trợ khám phá ranh giới; nó không tự chứng minh rằng mỗi cụm sự kiện cần một service riêng.

## Ranh giới quá nhỏ cũng tạo ra coupling

Nếu hai service phải gọi nhau nhiều lần cho mỗi thao tác, một ranh giới tưởng như độc lập có thể làm tăng độ trễ và giảm khả năng hoàn thành khi bên kia lỗi. Nếu một thao tác nghiệp vụ phải ghi nhiều database cùng lúc, transaction cục bộ không thể giữ tất cả thay đổi nguyên tử. Còn nếu một truy vấn cần bức tranh nhất quán ngay lập tức từ nhiều context, một mô hình phân tán có thể không đáp ứng giả định đó.

Đây là các lý do để xem lại ranh giới hoặc chấp nhận một kiểu phối hợp cụ thể; không phải lý do tự động quay về một model toàn cục. Hãy đo thay đổi thực tế, các lần gọi, quy tắc phải cùng đúng và nhóm nào phải phát hành cùng nhau. Có thể giữ hai context trong cùng một ứng dụng để tránh chi phí network mà vẫn tách code, giao diện và quyền ghi.

## Ranh giới kỹ thuật có thể cắt ngang công việc nghiệp vụ

Một đường cắt theo tầng kỹ thuật có thể tách phần trình bày khỏi phần truy cập dữ liệu mà không tách một capability trọn vẹn. Figure 3-4 của *Building Microservices* kể trường hợp một ứng dụng web hướng người dùng được chia thành frontend stateless và một service truy cập dữ liệu đặt trước database. Sau khi đội phát triển được mở rộng sang Brazil, cách chia theo địa lý/tổ chức có vẻ thuận tiện; nhưng hai phần vẫn phải đổi cùng nhau mỗi khi chức năng thay đổi. RPC giữa chúng quá “chatty”, gây vấn đề hiệu năng và buộc đội thêm batching. Tác giả gọi nhiều lớp như vậy là kiểu “onion architecture”.

Chia theo một technical seam có thể hợp lý khi mục tiêu là hiệu năng, cách chia đội hoặc ranh giới địa lý; nhưng nên là lý do thứ cấp sau việc xác định capability và các thay đổi nghiệp vụ cần giữ cùng nhau. Hãy hỏi một thay đổi sản phẩm sẽ đi qua bao nhiêu boundary, interface có diễn đạt nghiệp vụ hay chỉ phơi repository/database, và số lượt gọi có biến một thao tác thành chuỗi phụ thuộc không. Nếu đường cắt khiến hai service liên tục sửa và triển khai cùng nhau, ta đã tạo thêm process nhưng chưa tạo được boundary hữu ích. Xem thêm [ranh giới module và service](/vi/notes/system-design/modular-monolith-and-business-boundaries/).

## Business rule nằm ở service/usecase; struct giữ dữ liệu

Trong DDD, mô hình miền có thể chứa cả dữ liệu và hành vi nghiệp vụ. Khi áp dụng vào code Go của hệ thống này, cần giữ quy ước đã thống nhất: model/entity/DTO là dữ liệu thuần; validation, invariant, chuyển trạng thái và tính toán thuộc service/usecase; handler tiếp nhận request và chuyển nó vào usecase, còn lời gọi sang service khác cũng do lớp điều phối phù hợp đảm nhiệm.

Ví dụ, BillingCustomer có thể giữ ID, tên pháp lý, quốc gia thuế và trạng thái tài khoản. BillingService.IssueInvoice chịu trách nhiệm đọc customer, kiểm tra điều kiện, tạo bản ghi invoice và gọi repository trong transaction. SupportProfile giữ tên hiển thị, kênh liên hệ và tùy chọn hỗ trợ; SupportService.OpenCase áp dụng chính sách mở case. Tên struct không quyết định owner; module/service và contract mới làm rõ ai được thay đổi dữ liệu.

Đây là cách chuyển ý tưởng ranh giới của các sách sang quy ước Go của repository, không phải khẳng định rằng mọi dự án DDD đều phải dùng cùng cách cài đặt. Bài [modular monolith và ranh giới nghiệp vụ](../modular-monolith-and-business-boundaries/) giải thích thêm cách bảo vệ module khi chúng cùng nằm trong một tiến trình.

## Đi hết một thay đổi: thêm quy tắc hóa đơn theo quốc gia

Giả sử Billing phải lưu quốc gia tính thuế và chỉ phát hành hóa đơn khi quốc gia đó hợp lệ. Support cần hiển thị trạng thái hóa đơn cho nhân viên nhưng không cần tự tính thuế.

1. Billing sửa BillingCustomer hoặc dữ liệu cấu hình do Billing sở hữu, cập nhật quy tắc IssueInvoice và transaction bảo vệ việc kiểm tra cùng việc tạo hóa đơn.
2. Billing cập nhật hợp đồng nếu consumer cần biết một kết quả mới. Hợp đồng nên trả trạng thái có nghĩa như “không đủ dữ liệu thuế”, thay vì để Support đoán từ một trường nội bộ.
3. Support chỉ đổi phần chuyển đổi hoặc lời giải thích cho nhân viên nếu contract mới ảnh hưởng giao diện hỗ trợ. Support không cần sửa schema lưu thuế của riêng Billing.
4. Nhóm kiểm tra các consumer của contract trước khi bỏ hoặc đổi trường. Nếu Support không cần dữ liệu mới, nó không phải thay đổi.

Ranh giới tốt không đảm bảo một yêu cầu chỉ chạm một nhóm. Nó giúp ta phân biệt thay đổi bắt buộc do nghiệp vụ với thay đổi lan sang nơi khác chỉ vì các nhóm đang dùng chung một mô hình quá rộng.

## Từ yêu cầu đến API service theo ba lượt

Richardson mô tả một quy trình ba bước để xác định kiến trúc microservice. Ta dùng nó như một vòng suy nghĩ có thể lặp lại, không phải checklist máy móc:

| Lượt | Bắt đầu từ | Quyết định cần đưa ra |
| --- | --- | --- |
| 1. Xác định system operation | Requirement, user story và kịch bản người dùng | Ghi yêu cầu thành operation nghiệp vụ như `createOrder` hoặc `findOrderById`; chưa vội chọn URL REST hay message. Command làm thay đổi dữ liệu; query đọc dữ liệu. |
| 2. Tìm service candidate | Các operation và phần việc nghiệp vụ | Gom trách nhiệm theo business capability hoặc subdomain, thay vì chia theo tầng kỹ thuật như controller, service và database. |
| 3. Gán operation và định nghĩa API | Operation cùng các service candidate | Chọn service thực hiện mỗi operation. Nếu cần service khác, định nghĩa operation cộng tác và API tương ứng; sau đó mới chọn cách giao tiếp như REST, RPC hay messaging. |

Ở bước đầu, *system operation* là cách gọi một yêu cầu mà ứng dụng cần xử lý, không phải endpoint hay method của một framework cụ thể. Giữ nó ở mức nghiệp vụ giúp ta hỏi “ai chịu trách nhiệm tạo đơn?” trước khi tranh luận “dùng POST hay message?”. Sang bước ba, API mới diễn tả contract giữa service và client. Bài [service boundary](/vi/notes/system-design/service-boundaries-and-independent-deployment/) giải thích command, query và event trong API.

### Lấy danh từ từ kịch bản, rồi hỏi động từ đang làm gì

Một user story cho biết người dùng muốn đạt điều gì; kịch bản cụ thể cho biết điều kiện và kết quả quan sát được. Từ danh từ trong câu chuyện, ta phác thảo vocabulary của miền nghiệp vụ. Từ động từ, ta tìm các operation có thể cần. Những danh từ ấy gợi ý khái niệm để mô hình hóa, chứ chưa bắt buộc mỗi từ phải thành một bảng database hay class dùng chung cho mọi service.

| Kịch bản | Danh từ gợi ý vocabulary | Động từ thành operation | Thay đổi nghiệp vụ cần diễn tả |
| --- | --- | --- | --- |
| Người tiêu dùng đặt món từ nhà hàng có thể giao tới địa chỉ và thời điểm đã chọn; tổng đơn đạt mức tối thiểu | Consumer, Restaurant, Order, CreditCard, Address | `createOrder` | Ủy quyền thẻ; tạo đơn ở trạng thái `PENDING_ACCEPTANCE`; gắn đơn với consumer và restaurant |
| Nhà hàng nhận một đơn đang chờ, và có courier sẵn sàng giao | Order, Restaurant, Courier, DeliveryInfo | `acceptOrder` | Chuyển đơn sang `ACCEPTED`; ghi thời điểm sẵn sàng; gán courier cho đơn |

Figure 2.7 mở rộng vocabulary ban đầu thành các khái niệm có trách nhiệm khác nhau:

| Khái niệm | Điều nó biểu diễn trong FTGO |
| --- | --- |
| `Consumer` | Người đặt đơn |
| `Order` | Đơn được đặt và trạng thái xử lý của nó |
| `OrderLineItem` | Một dòng món trong đơn |
| `PaymentInfo` | Thông tin dùng để thanh toán |
| `DeliveryInfo` | Thời gian và nơi cần giao |
| `Restaurant` | Nhà hàng chuẩn bị đơn và có thực đơn |
| `MenuItem` | Món trong thực đơn, gồm tên và giá |
| `Courier` | Người giao hàng cùng trạng thái sẵn sàng |
| `Address` | Địa chỉ của consumer hoặc restaurant |
| `Location` | Vị trí hiện tại của courier, biểu diễn bằng kinh độ và vĩ độ |

Mô hình ban đầu chỉ cần đủ từ vựng để mô tả kết quả của operation. Khi đọc một story khác, ta có thể phát hiện cần thêm MenuItem hoặc quan hệ giao hàng; đó là lý do mô hình này được tinh chỉnh theo yêu cầu, không phải schema hoàn chỉnh ngay lần đầu. Bảng lớp mô tả vocabulary và quan hệ cần nói tới; nó chưa phải sơ đồ service, database hay đặc tả đầy đủ input, điều kiện trước/sau và cách gọi qua mạng. Phần định dạng đặc tả operation được nối tiếp ở block nguồn sau.

Figure 2.5 cho thấy có thể quay lại bước chọn service khi việc gán operation làm lộ ra cộng tác không hợp lý. Hãy thử boundary với bốn trở ngại mà sách nêu: quá nhiều round trip khiến độ trễ cao; chuỗi gọi đồng bộ làm giảm khả năng hoàn tất khi một service vắng mặt; consistency xuyên service có thể cần Saga; và god class/tangled dependency có thể cho thấy các responsibility chưa được tách đúng. Đây là các điều kiện để rà lại thiết kế, không phải lời cấm dùng lời gọi đồng bộ hay yêu cầu mọi hệ thống phải tách thành service.

## Gán operation cho service rồi mới xác định API cộng tác

Bảng 2.2 trước tiên gán mỗi thao tác nghiệp vụ cho nơi có thông tin và trách nhiệm để xử lý. Khi làm rõ contract, Bảng 2.3 tách operation mà client khởi tạo khỏi các operation nội bộ để service cộng tác:

| Service | Operation chính trong FTGO | Cộng tác hoặc ý nghĩa |
| --- | --- | --- |
| Consumer | `createConsumer`, `verifyConsumerDetails` | `verifyConsumerDetails` cho phép Order kiểm tra thông tin consumer cần để đặt đơn |
| Order | `createOrder` | Điều phối kiểm tra consumer, xác nhận line item/địa chỉ/thời gian từ Restaurant, tạo Ticket ở Kitchen và ủy quyền thẻ ở Accounting |
| Restaurant | `findAvailableRestaurants`, `verifyOrderDetails` | Tìm nơi phục vụ được; kiểm tra món, địa chỉ, thời điểm và giá cho lệnh đặt hàng |
| Kitchen | `createTicket`, `acceptOrder`, `noteOrderReadyForPickup` | Khi nhận order, gọi `Delivery.scheduleDelivery` để sắp xếp courier |
| Delivery | `scheduleDelivery`, `noteUpdatedLocation`, `noteDeliveryPickedUp`, `noteDeliveryDelivered` | Sở hữu các thao tác theo dõi và hoàn tất việc giao |
| Accounting | `authorizeCard` | Sở hữu việc ủy quyền thanh toán |

Đây là ánh xạ trách nhiệm trong ví dụ, không phải danh sách endpoint bắt buộc. `createOrder` là system operation người dùng muốn hoàn thành; `verifyConsumerDetails`, `createTicket` hay `authorizeCard` là operation cộng tác được gọi qua API của owner. Thao tác cộng tác cần được định nghĩa đủ rõ để kiểm tra precondition, tạo postcondition và chỉ truyền dữ liệu cần thiết. Gán thao tác cho service vốn giữ dữ liệu liên quan thường tốt hơn gán theo tên khái niệm: trong sách, cập nhật vị trí courier đi vào Delivery vì Delivery cần thông tin đó để giao đơn.

Service có thể công bố event để phối hợp. Sách nêu messaging cho Saga và cập nhật CQRS view; event cũng có thể báo cho client ngoài hệ thống, chẳng hạn gửi cập nhật qua WebSocket. Đọc/query ghép dữ liệu theo request có thể được đặt ở API Gateway qua API Composition, thay vì giả vờ rằng một service sở hữu toàn bộ dữ liệu. Cách truyền tải đồng bộ hay bất đồng bộ, khả năng chịu trễ và lỗi, cùng ngữ nghĩa event cần được thiết kế trong các bài giao tiếp, Saga và CQRS riêng.

## Vẽ context map trong một buổi thiết kế

1. Chọn một quy trình người dùng quan sát được, chẳng hạn phát hành hóa đơn và tiếp nhận yêu cầu hỗ trợ.
2. Liệt kê các thao tác, người tham gia và điều kiện để thao tác thành công. Viết rõ input, kết quả trước/sau và các trạng thái phải cùng đúng.
3. Hỏi mỗi từ quan trọng có nghĩa gì trong từng phần việc; ghi lại trường hợp cùng tên nhưng khác ý, hoặc khác tên nhưng cùng ý.
4. Gom những quy tắc và trạng thái thường thay đổi cùng nhau vào một candidate context. Đánh dấu nơi sở hữu sự thật và nơi chỉ dùng một bản dịch hoặc bản chiếu.
5. Vẽ contract giữa các context: ai gọi ai, dữ liệu nào đi qua, ai chịu trách nhiệm cập nhật, độ mới ra sao, lỗi nào consumer phải nhận biết.
6. Thử một thay đổi mới và một lỗi: thêm trường pháp lý cho Billing; Billing không phản hồi khi Support đang cần tra hóa đơn. Nếu cả hai buộc nhóm khác phải đọc bảng nội bộ hoặc tự đoán kết quả, map chưa đủ rõ.
7. Chọn module hay service sau khi hiểu chi phí giao tiếp, deploy và transaction. Có thể bắt đầu bằng module riêng và đổi cách triển khai sau.

## Tự kiểm tra: model Customer chung làm thay đổi dây chuyền thế nào?

Giả sử mọi module nhập cùng package Customer và dùng chung một bảng. Billing thêm trường TaxCountry bắt buộc. Nếu Support phải cập nhật DTO, validator, test fixture và migration dù không xử lý hóa đơn, thay đổi đã lan qua contract chung. Nếu Support tự bỏ trường hoặc điền giá trị giả để vượt validation, hai nơi bắt đầu diễn giải cùng model theo cách khác nhau.

Hãy chỉ ra Billing sở hữu quy tắc thuế và trường TaxCountry; Support chỉ cần một định danh và dữ liệu liên hệ. Thay contract cho Support thành một bản thông tin tối thiểu, có trạng thái và thời điểm cập nhật nếu đó là bản chiếu. Billing vẫn chịu trách nhiệm xác nhận đủ điều kiện phát hành; Support không suy ra tư cách pháp lý từ display name.

Nếu Support cần dữ liệu chính xác tại thời điểm trả lời, nó phải hỏi Billing và xử lý tình trạng không nhận được câu trả lời. Nếu chấp nhận trạng thái đã cập nhật gần đây, nó có thể dùng bản chiếu và nói rõ giới hạn độ mới. Quyết định này làm lộ coupling và consistency yêu cầu thật sự, thay vì che chúng trong một class dùng chung.

## Ghi chú liên quan

- [Modular monolith và ranh giới nghiệp vụ](../modular-monolith-and-business-boundaries/): bảo vệ ranh giới module trước khi quyết định tách tiến trình.
- [Mô hình dữ liệu cho API](../../go/api-data-models-json-and-schemas/): giữ mô hình trao đổi tách khỏi cấu trúc lưu trữ và nội bộ.
- [Transaction và ACID](../../database/acid/): các bảo đảm khi một quy tắc cần đọc và cập nhật dữ liệu trong cùng transaction.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, Chapter 3, PDF pp.49–58: loose coupling và high cohesion; bounded context; shared/hidden models; module và service; tránh tách quá sớm; business capability; context lồng nhau; giao tiếp bằng khái niệm nghiệp vụ; giới hạn của ranh giới kỹ thuật.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 1, PDF pp.42–49: payload `Pick Instruction`, API và event cho Order–Warehouse; aggregate như ranh giới vòng đời/invariant; bounded context và cách tăng dần từ service bao trọn context tới chia nhỏ theo aggregate. Sách giới hạn phần DDD ở mức nhập môn; note dùng nó như phần nối với các phân tích sâu hơn ở trên, không xem đây là toàn bộ DDD.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.63–94: quy trình lặp từ system operation đến service boundary và API; operation cùng pre/post-condition; business capability và subdomain; SRP/CCP khi chọn phạm vi thay đổi; trở ngại do độ trễ, gọi đồng bộ, consistency và god class; nhiều mô hình cho cùng một order; phân công API và cộng tác giữa service.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, PDF pp.176–212: aggregate và invariant, cách tổ chức business logic, cùng event storming dùng để nhận diện event, trigger và aggregate. R0192 đối chiếu ba lượt của phương pháp và Figure 5.10; phần transaction, ngữ nghĩa sự kiện và publication vẫn nằm ở các bài chuyên biệt.
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd edition, Chapter 3, PDF pp.89–138: các lớp mô hình hóa và mối quan hệ giữa domain, mô hình ứng dụng, database và lưu trữ. Các mô hình quan hệ/document/graph, query language, analytical schema và CQRS được định tuyến tới notes Database, API và event sourcing tương ứng.

Ví dụ Billing–Support được tạo để minh họa việc cùng một người có thể được mô hình hóa khác nhau theo công việc. Ví dụ Order–Delivery–Kitchen lấy cảm hứng từ FTGO trong *Microservices Patterns*. Các thuật ngữ DDD được giải thích trong phạm vi nguồn được đọc; bài không xem bounded context là service bắt buộc, không yêu cầu mỗi context có database vật lý riêng, và không tuyên bố context map tự cung cấp transaction, bảo mật hay cơ chế đồng bộ.
