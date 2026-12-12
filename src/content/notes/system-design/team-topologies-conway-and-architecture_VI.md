---
title: "Đội ngũ, quyền sở hữu và kiến trúc"
category: "System Design"
tags: ["system-design", "conways-law", "team-ownership", "microservices"]
description: "Theo dõi cách đường giao tiếp, quyền sở hữu và năng lực vận hành của các team định hình ranh giới hệ thống; áp dụng Conway có điều kiện thay vì chia service theo sơ đồ tổ chức."
updated: 2026-11-02
translationKey: "system-design/team-topologies-conway-and-architecture"
draft: false
---

Ba team cùng có thể sửa một Catalog service và cùng nằm trong lịch on-call. Team Web cần hiển thị thể loại bài hát; team Mobile muốn bán nhạc chuông; team Platform quản lý schema và pipeline. Một thay đổi chạm vào code, dữ liệu và cảnh báo của cả ba. Mỗi nhóm hiểu phần mình, nhưng không ai có quyền quyết định trọn vẹn contract, thứ tự release và cách xử lý sự cố. Dù service chỉ là một deployable, công việc đã phải đi qua nhiều đường giao tiếp và chờ nhiều người.

Trong bài này, governance nghĩa là ai có quyền quyết định thay đổi nào, phải hỏi ai và chịu trách nhiệm đến đâu; nó không chỉ là đặt một team vào sơ đồ tổ chức.

Đây là kiểu tình huống mà Conway’s law giúp ta đặt câu hỏi đúng: thiết kế hiện tại đang phản chiếu cách mọi người phối hợp ra sao? Luật này không nói “ba team thì cần ba service”. Nó nhắc rằng đường trao đổi thông tin trong tổ chức thường in dấu lên đường phụ thuộc trong phần mềm. Nếu muốn thay đổi kiến trúc, ta cần xem cả ai sở hữu hệ thống, ai được quyền đổi contract, và ai chịu trách nhiệm khi thay đổi đi vào production.

Bạn nên đọc [bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/), [service boundary và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/), cùng [kiến trúc modular monolith và ranh giới nghiệp vụ](/vi/notes/system-design/modular-monolith-and-business-boundaries/). Bài này tập trung vào mối nối giữa tổ chức, quyền sở hữu và thiết kế; nó không thay thế việc phân tích nghiệp vụ để tìm boundary.

## Conway’s law mô tả ảnh hưởng, không đưa ra công thức chia service

Conway’s law nói rằng cấu trúc của hệ thống thường phản chiếu cấu trúc giao tiếp của tổ chức tạo ra nó. Nếu một nhóm phải truyền quyết định qua nhiều tầng quản lý hoặc nhiều team, phần mềm thường mang theo những điểm phối hợp ấy: API giữa các nhóm, vùng code cần nhiều người duyệt, hoặc những thành phần đổi cùng một đợt. Ngược lại, một nhóm nhỏ có thể trao đổi thường xuyên và sửa các chi tiết liên quan trong cùng một phần code mà ít phải thương lượng hơn.

Đây là một ảnh hưởng có thể quan sát, không phải quan hệ nhân quả đơn giản hay thuật toán phân vùng. Một sơ đồ tổ chức không dự đoán chính xác sơ đồ module; lịch sử hệ thống, yêu cầu sản phẩm, kỹ năng và các phụ thuộc kỹ thuật cũng tham gia. Conway’s law hữu ích như một giả thuyết để kiểm tra: nếu hai phần luôn phải thay đổi cùng nhau, liệu team ownership hoặc đường giao tiếp có đang buộc chúng phối hợp? Và nếu hai team hiếm khi cần trao đổi, liệu chúng có thể sở hữu phần việc của mình qua contract rõ hơn?

Newman mở chương bằng ví dụ Conway: nếu bốn nhóm được giao xây một compiler, cách các nhóm phối hợp có thể in dấu thành compiler gồm bốn pass. Ví dụ này giúp ta hình dung đường giao tiếp ảnh hưởng đến kiến trúc; nó không phải công thức nói rằng bốn nhóm lúc nào cũng cần đúng bốn module hay service.

Một bằng chứng cụ thể hơn là nghiên cứu năm 2012 của Alan MacCormack, Carliss Baldwin và John Rusnak. Họ so sánh các cặp sản phẩm phần mềm cùng chức năng do những tổ chức có cách phối hợp khác nhau phát triển: công ty thương mại có tổ chức gắn kết chặt và cộng đồng mã nguồn mở có tổ chức lỏng hơn. Trong mọi cặp được nghiên cứu, sản phẩm từ tổ chức lỏng hơn có thiết kế module hóa hơn. Nghiên cứu đo mức module hóa qua coupling giữa các thành phần; ở một số so sánh, khả năng một thay đổi lan sang thành phần khác chênh nhau tới hệ số sáu. Đây là kết quả trong một mẫu matched-pair cụ thể, không phải dự báo cho mọi công ty.

Newman cũng kể nghiên cứu nội bộ của Microsoft về Windows Vista, trong đó metric cấu trúc tổ chức có sức liên hệ thống kê với lỗi của component cao hơn các metric code phổ biến được xem xét.

Amazon muốn team sở hữu và vận hành dịch vụ suốt vòng đời, nhưng đồng thời tin rằng nhóm nhỏ làm việc nhanh hơn; ý tưởng “two-pizza team” diễn đạt giới hạn về quy mô đó. Để team tự chủ, Amazon phải tạo tooling cho họ, một trong các động lực dẫn tới AWS. Lời tựa cũng dẫn lại thông tin Amazon được cho là triển khai thay đổi lên production mỗi 11,6 giây. Đây là con số được Richardson thuật lại trong bối cảnh của cuốn sách, không phải benchmark hiện tại hay kết quả được bảo đảm chỉ nhờ chia team. Netflix học từ cách tiếp cận này và tổ chức các team nhỏ, độc lập để hệ thống thuận lợi cho việc thay đổi nhanh. Đây là những quyết định tổ chức của các ví dụ được sách kể, không phải bộ kích thước team dùng được cho mọi nơi.

Các kết quả đó làm cho giả thuyết đáng để điều tra, nhưng không chứng minh rằng cấu trúc team một mình gây ra mọi khác biệt. Nghiên cứu có phạm vi riêng; ví dụ công ty cho thấy lựa chọn của những tổ chức cụ thể. Đừng biến chúng thành lời hứa rằng chia team sẽ tự làm phần mềm modular hơn. Footnote của tác giả về Vista cũng chỉ là lời đùa bên lề; không phải kết quả của nghiên cứu.

## Đường giao tiếp thường trở thành ranh giới thay đổi

Hãy tưởng tượng một team ở cùng địa điểm sở hữu Catalog service. Thành viên có thể trao đổi thường xuyên, sửa function và refactor cùng một mô hình mà không phải tổ chức một cuộc họp chính thức cho từng thay đổi. Những lời gọi nhỏ bên trong service phù hợp với kiểu phối hợp đó.

Giờ đặt hai nhóm ở Anh và Ấn Độ cùng sở hữu service. Chênh lệch múi giờ và khoảng cách làm việc khiến trao đổi chi tiết khó hơn; thay đổi đơn giản có thể phải đợi email, cuộc gọi hoặc lượt review tiếp theo. Theo thời gian, nhóm có thể chuyên môn hóa từng phần rồi phối hợp qua API thô hơn. Một ranh giới kỹ thuật có ý nghĩa ở đây vì nó giảm số thay đổi phải thương lượng trực tiếp.

Nhưng địa lý không tự quyết định kiến trúc. Hai team ở hai thành phố có thể phối hợp tốt nếu contract, ownership và công cụ phù hợp; một team ở cùng văn phòng vẫn có thể làm việc qua nhiều silo. Câu hỏi thực tế là chi phí phối hợp thay đổi đang tăng hay giảm. Khi sửa một tính năng cần nhiều team cùng chạm vào nội bộ, có hai kết quả phổ biến: tổ chức tìm cách giảm chi phí giao tiếp, hoặc mọi người dần tránh thay đổi. Trường hợp thứ hai để lại codebase lớn, khó bảo trì dù nó có nhiều service trên sơ đồ.

Vì thế, hãy dùng communication path như một tín hiệu khi tiến hóa boundary: thay đổi nào thường đi cùng nhau, những ai phải thống nhất trước khi release, và thông tin nào mỗi bên thật sự cần? Đặt boundary quá nhỏ sẽ biến những cuộc trao đổi trong process thành network calls và quy trình liên-team. Đặt boundary quá lớn khiến nhiều nhóm tiếp tục đụng vào cùng một phần code. Cần đặt cạnh các tín hiệu nghiệp vụ và runtime trong bài [bounded context](/vi/notes/system-design/bounded-contexts-and-domain-ownership/).

## Ownership bao gồm quyền thay đổi và trách nhiệm với cả vòng đời

Sở hữu một service trước hết nghĩa là team chịu trách nhiệm cho thay đổi của service đó. Team có thể tổ chức lại code bên trong miễn là không phá contract mà consumer đang dùng. Ở mô hình đầy đủ hơn, cùng team tham gia từ yêu cầu, xây dựng, kiểm thử và triển khai tới vận hành, bảo trì và ngừng dịch vụ. Khi nhóm tạo ra service cũng nhìn thấy hậu quả lúc nó lỗi, động lực làm cho service dễ triển khai và hỗ trợ trở nên rõ hơn.

### Tốc độ giao hàng cần cả kiến trúc, cách làm việc và năng lực phát hành

Đừng quy việc giao phần mềm nhanh và tin cậy cho kiến trúc một mình. Hình tổng kết của Richardson đặt kiến trúc microservice, DevOps (bao gồm continuous delivery/deployment) và các team nhỏ, tự chủ, liên chức năng vào một vòng hỗ trợ lẫn nhau. Trong ví dụ FTGO, team theo business capability có repository và deployment pipeline tự động cho service của mình; team có thể build, test rồi triển khai service độc lập. Hình này diễn tả cách tổ chức mà tác giả đề xuất, không bảo đảm mọi tổ chức chỉ cần sao chép ba ô là giao hàng nhanh hơn. Nếu quyền sở hữu còn chung, pipeline chưa đáng tin hoặc team chưa có kỹ năng vận hành, ranh giới service mới có thể chỉ chuyển hàng chờ sang chỗ khác.

| Quyền/trách nhiệm | Câu hỏi cần có câu trả lời |
| --- | --- |
| Thay đổi | Ai có thể sửa implementation và ai giữ contract với consumer? |
| Phát hành | Ai quyết định migration, thứ tự rollout, rollback và cách giữ phiên bản cũ hoạt động? |
| Vận hành | Ai nhận cảnh báo, điều tra lỗi và khôi phục service? |
| Dữ liệu | Ai quyết định ý nghĩa và invariant của dữ liệu; service khác yêu cầu thay đổi qua đâu? |
| Đóng góp | Team khác có thể gửi thay đổi bằng cơ chế nào, ai review và tiêu chuẩn nào được áp dụng? |

Một service có thể nhận code từ nhiều người mà vẫn có owner rõ. Điều cần tránh là quyền sửa nằm rải rác nhưng trách nhiệm về contract, release và sự cố thì không ai nhận. Tự chủ không phải đặc quyền không cần giải trình: team có quyền chọn cách làm đồng thời chịu trách nhiệm cho quyết định đó.

## Shared service thường xuất hiện vì một áp lực có thật

Nhiều nhóm cùng sửa một service không nhất thiết do họ muốn làm kiến trúc rối. Có thể service khó tách, tổ chức đang phân nhóm theo tầng kỹ thuật, hoặc backlog khiến một team sở hữu service trở thành nút thắt. Hiểu nguyên nhân sẽ giúp chọn phản ứng phù hợp thay vì chỉ áp một lệnh “mỗi service một team”.

### Khó tách hoặc feature đi qua nhiều lớp

Trong một monolith lớn, service và team có thể chưa có boundary đủ rõ để giao cho một owner. Nếu phần khó nhất là phối hợp giữa nhiều nhóm kỹ thuật, có thể cần làm rõ module trước hoặc gộp nhóm để ownership khớp với phần code. Thay đổi cơ cấu tổ chức mà không hiểu coupling hiện tại cũng có thể chỉ chuyển hàng chờ từ nơi này sang nơi khác.

Feature team có lý do chính đáng: một nhóm nhỏ có thể giao trọn tính năng đi qua UI, logic và dữ liệu, thay vì chờ ba nhóm chuyên môn khác nhau. Nhưng nếu mọi tính năng đều được giải bằng cách cho bất kỳ team nào sửa bất kỳ service nào, service sẽ thành shared property. Custodian có thể không còn quyền rõ ràng và thay đổi nhỏ phải tìm người hiểu toàn hệ thống. Team định hướng theo business domain thường nắm được nhiều lớp cần để giao một feature mà vẫn giữ được owner ổn định.

### Xử lý bottleneck mà không tách service quá sớm

Chương sách minh họa Catalog service với hai yêu cầu: website muốn hiển thị thể loại bài hát; ứng dụng mobile muốn thêm loại hàng mới là nhạc chuông. Cả hai cần sửa Catalog, nhưng nửa team nghỉ bệnh và nửa còn lại đang xử lý sự cố production. Chia ownership thành shared service có thể giảm lượt chờ trước mắt, nhưng cũng đưa nhiều thay đổi vào cùng một vùng.

| Phản ứng | Hợp khi nào? | Điều phải cân nhắc |
| --- | --- | --- |
| Chờ owner hiện tại | Tính năng có thể chậm và hàng đợi ngắn | Tránh thêm boundary lâu dài để xử lý một đợt bận tạm thời |
| Tăng người hỗ trợ tạm thời | Có người phù hợp, stack và idiom đủ quen thuộc, owner có thể hướng dẫn | Người mới không tự tăng tốc nếu onboarding, múi giờ hoặc sự cố đang chiếm thời gian |
| Tách một capability | Thay đổi lặp lại, backlog đáng kể, vùng nghiệp vụ tương đối riêng và có team nhận ownership | Một yêu cầu nhỏ hoặc cơ hội phát triển chưa chắc biện minh cho service mới |
| Cho đóng góp có kiểm soát | Service phải được nhiều team mở rộng nhưng cần một nhóm giữ tính nhất quán | Review, build, release và quyền quyết định của custodian trở thành công việc thật |

Nếu nhạc chuông chỉ là một thay đổi nhỏ và có thể sẽ ít phát triển, tách service có thể là premature decomposition. Nếu có khoảng mười tuần tính năng nhạc chuông đang chờ và Mobile có thể sở hữu capability ấy trọn vòng đời, việc tách riêng Catalog chung và Catalog nhạc chuông có thể giảm phối hợp lặp lại. Thay đổi boundary dựa trên mẫu thay đổi và owner có thật, không chỉ trên tên team đang cần giao tính năng.

## Internal open source giúp nhiều team đóng góp mà không xóa ownership

Đôi khi một service vẫn nên được dùng chung, nhưng core team không đủ sức triển khai mọi thay đổi. Mô hình internal open source cho phép nhóm ngoài gửi patch hoặc đề nghị review, trong khi một nhóm core committers vẫn giữ trách nhiệm với code. Đây không phải bỏ mọi rào cản: người gửi có thể cần ghép cặp với owner hoặc mở pull request để core team đánh giá.

Custodian kiểm tra thay đổi có phù hợp cách tổ chức code, tiêu chuẩn và hướng phát triển của service không. Họ cần trao đổi rõ và giúp người gửi hiểu cách làm. Việc duyệt này tốn thời gian; nếu dùng quyền review để áp đặt tranh luận kỹ thuật tùy tiện, custodian trở thành gatekeeper gây nghẽn. Trước khi chọn mô hình, hãy hỏi liệu thời gian kiểm duyệt có đáng với lợi ích mà các đóng góp đem lại.

Độ trưởng thành của service cũng quan trọng. Khi “xương sống” của phiên bản đầu còn đổi liên tục và nhóm chưa biết chuẩn tốt trông như thế nào, khó yêu cầu contributor bên ngoài tuân theo chuẩn ổn định. Một service ổn định, ít đổi như Cart trong ví dụ của sách có thể phù hợp hơn để nhận đóng góp rộng. Dù ở giai đoạn nào, contributor vẫn cần tooling: version control phân tán, pull request có thể thảo luận inline, quy trình build/deploy dễ chạy và kho artifact dùng chung.

## Team theo bounded context giúp giữ ngôn ngữ và trách nhiệm gần nhau

Nếu service boundary được đặt quanh bounded context, team cũng nên hiểu và chịu trách nhiệm trong vùng nghiệp vụ tương ứng. Các khái niệm liên quan nằm gần nhau, service trong context thường cần trao đổi với nhau, và team có thể xây quan hệ ổn định với một số stakeholder am hiểu domain. Đây là xu hướng hữu ích chứ không phải quy tắc “một bounded context đúng bằng một service hoặc một team”.

Cách tổ chức này còn giúp xử lý service ít thay đổi. Cart có thể không cần sửa trong vài tháng, nhưng nếu vẫn thuộc context bán hàng trên web thì team sở hữu context ấy là owner mặc định để thêm tính năng hoặc xử lý lỗi. Nếu đã chọn nhiều stack khác nhau và team không còn người biết công nghệ cũ, service mồ côi về ownership có thể trở thành service mồ côi về kỹ năng nữa. Danh sách service và người trực phải chỉ ra owner ngay cả khi số lần release thấp.

## REA cho thấy governance có thể đặt ở ranh giới giữa các business line

Realestate.com.au (REA) chia hoạt động theo các line of business, như nhà ở tại Australia, bất động sản thương mại và thị trường quốc tế. Một line có thể chỉ có một squad; line lớn nhất trong ví dụ có bốn. Thành viên có thể luân chuyển nhưng thường ở cùng line đủ lâu để hiểu domain và stakeholder. Mỗi squad chịu trách nhiệm cho vòng đời dịch vụ mình tạo ra: build, test, release, hỗ trợ và cuối cùng decommission. Một nhóm Delivery Services cung cấp tooling và tư vấn để các squad tự làm được công việc đó.

Trong một line of business, các squad quyết định cách service giao tiếp với nhau. Giữa các line, nhóm kiến trúc nhỏ áp dụng một quy tắc khác: tích hợp bằng batch bất đồng bộ. Ranh giới giao tiếp thô này phù hợp với cách các phần của doanh nghiệp phối hợp, đồng thời giúp mỗi line có thể vận hành tự chủ hơn; theo ví dụ trong sách, một line có thể đưa service của mình xuống miễn là vẫn hoàn thành batch contract và nghĩa vụ với stakeholder.

```mermaid
flowchart LR
  subgraph L1[Line of business A]
    A1[Squad A] --> A1S[Service A1]
    A2[Squad B] --> A2S[Service A2]
    A1S <-->|Cách giao tiếp do owner chọn| A2S
  end
  subgraph L2[Line of business B]
    B1[Squad C] --> B1S[Service B1]
    B2[Squad D] --> B2S[Service B2]
    B1S <-->|Cách giao tiếp do owner chọn| B2S
  end
  A2S -.->|Batch bất đồng bộ theo quy tắc chung| B1S
  D[Delivery Services: tooling và tư vấn] -. hỗ trợ .-> A1
  D -. hỗ trợ .-> B2
```

Hình 10-1 trong sách mô tả các line of business, squad, service và tầng Delivery Services cùng cách chúng nối với nhau. REA là một ví dụ cụ thể, không phải mô hình phải sao chép. Khi có hàng trăm service và service nhiều hơn số người, khả năng thích nghi liên tục của cấu trúc team và kiến trúc quan trọng hơn việc coi bản vẽ hiện tại là đích cuối.

## Kiến trúc cũng có thể ảnh hưởng ngược lại cách tổ chức

Chiều thường được nói đến là tổ chức định hình kiến trúc. Chương sách cũng kể chiều ngược: một công ty in ấn chuyển trọng tâm sang hoạt động online, nhưng hệ thống cũ đã chia thành ba phần input, core và output. Theo thời gian, các kênh IT và team trong tổ chức cũng dần xoay quanh ba phần ấy. Kiến trúc ban đầu không chỉ phản ánh tổ chức; nó góp phần định hình cấu trúc tổ chức sau đó.

Tác giả nói bằng chứng cho Conway’s law theo chiều ngược yếu hơn, chủ yếu là quan sát và giai thoại. Vì thế, khi team boundaries có vẻ “tự nhiên” theo sơ đồ kỹ thuật cũ, hãy hỏi liệu hệ thống hiện tại còn phục vụ hướng đi của doanh nghiệp không. Nếu muốn đổi cách kinh doanh, có thể cần đổi cả hệ thống lẫn quyền sở hữu; thay một bên trong khi bên kia giữ nguyên có thể kéo dài trạng thái chuyển tiếp.

## Governance phải tính đến năng lực và sự sẵn sàng của con người

Trong microservices, lập trình viên không thể chỉ nhìn vào function mình viết. Một lời gọi qua network có timeout, lỗi một phần và vấn đề vận hành khác lời gọi trong process. Team từng chỉ bàn giao code cho QA, deployment hoặc support có thể chưa quen việc tự nhận cảnh báo và chịu trách nhiệm sau release. Có khi hợp đồng lao động hoặc quy trình hiện có còn giới hạn trực on-call.

Nếu trước đây mọi người chỉ cần dùng một ngôn ngữ và ít khi nghĩ về vận hành, chuyển sang nhiều stack cùng network boundary cũng cần thời gian học và hỗ trợ; không phải cứ đổi team chart là kỹ năng xuất hiện.

Autonomy vì vậy cần đi kèm năng lực, quyền quyết định và sự chuẩn bị. Trước khi giao toàn bộ vòng đời cho team, hãy xác định kỹ năng còn thiếu, trách nhiệm nào đổi, lý do của thay đổi và loại hỗ trợ cần có. Một nhóm deployment hoặc support riêng có thể tiếp tục giúp trong giai đoạn chuyển tiếp; điều đó chỉ có ích khi trách nhiệm cuối cùng và lộ trình chuyển giao được nói rõ, không trở thành một bức tường bàn giao mới.

Không có cơ cấu tổ chức nào hợp với mọi công ty. Hãy lắng nghe mức sẵn sàng thay đổi của nhân viên và tiến từng bước đủ để họ học cách chịu trách nhiệm mới. Nếu không có người đồng hành và hiểu lý do, một sơ đồ team “đúng” trên giấy vẫn có thể thất bại khi đưa vào làm việc.

Khi hệ thống và tổ chức không còn khớp, đừng chỉ đổi sơ đồ service hoặc sơ đồ team một lần rồi coi như xong. Theo dõi nơi thay đổi thường xuyên bị chờ, nơi quyền quyết định không rõ và nơi trách nhiệm vận hành bị đẩy qua lại. Điều chỉnh ownership, đường giao tiếp và boundary cùng nhau; sau đó quan sát chi phí phối hợp có thật sự giảm không. Kiến trúc và tổ chức sẽ tiếp tục thay đổi khi domain, sản phẩm và năng lực team đổi.

## Tự kiểm tra: tách service nhưng giữ nguyên ownership

Ba team Web, Mobile và Platform cùng sửa Catalog service và cùng nằm trong lịch on-call. Nhóm quyết định tách phần nhạc chuông thành một process mới, nhưng giữ nguyên quyền review, schema chung, release train và lịch trực hiện tại. Nút thắt nào đã biến mất, và nút thắt nào còn nguyên?

**Lời giải:** Nếu process mới thật sự có thể build và deploy riêng, một phần runtime hoặc pipeline có thể được cô lập. Nhưng ownership chưa đổi: ba team vẫn phải thỏa thuận về schema, review, rollout và sự cố; lịch release chung vẫn giữ chúng trong một đơn vị phối hợp. Việc tách có thể còn thêm network và observability cost mà không giảm thời gian chờ. Cần quyết định team nào sở hữu capability nhạc chuông và dữ liệu của nó, contract nào nối nó với Catalog, ai duyệt đóng góp bên ngoài, ai phát hành và trực vận hành. Nếu workload không đủ ổn định để biện minh cho owner và process riêng, giữ module trong một deployable rồi làm rõ quyền thay đổi có thể hợp lý hơn.

**Câu hỏi chuyển giao:** Nếu backlog nhạc chuông chỉ có một feature nhỏ thay vì mười tuần thay đổi dự kiến, điều gì nên đổi trong quyết định tách?

**Lời giải:** Thay đổi boundary nên chậm lại. Một feature nhỏ chưa chứng minh có business capability đủ riêng để có API, dữ liệu, pipeline, on-call và owner mới. Có thể để team Catalog triển khai thay đổi, cho Mobile đóng góp qua quy trình có owner review, hoặc chờ thêm bằng chứng về nhịp thay đổi. Nếu yêu cầu lặp lại thành một backlog dài và Mobile có thể chịu trách nhiệm trọn vòng đời, tách ra có cơ sở mạnh hơn. Conway’s law giúp kiểm tra đường phối hợp; nó không tự chọn boundary thay cho dữ liệu về nghiệp vụ và công việc.

## Đọc tiếp

- [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) — xác định ngôn ngữ, invariant và quan hệ giữa các context.
- [Service boundary và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) — kiểm tra service có thực sự được release và sở hữu dữ liệu độc lập.
- [Kiến trúc modular monolith và ranh giới nghiệp vụ](/vi/notes/system-design/modular-monolith-and-business-boundaries/) — cân nhắc chi phí của việc tạo thêm process/network boundary.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, Chương 10, physical PDF pp.211–224: Conway’s law và bằng chứng được tác giả dẫn; tổ chức gắn kết/lỏng; Windows Vista, Amazon và Netflix; communication pathways; service ownership; shared-service pressures, feature teams, bottlenecks và internal open source; custodian, maturity, tooling; bounded-context teams và orphaned service; REA, Conway’s law theo chiều ngược, con người và phần tổng kết. Footnote về Vista trên p.212 và Figure 10-1 trên p.220 đã được xem trực tiếp; physical p.224 trống.
- Alan MacCormack, Carliss Baldwin và John Rusnak, “Exploring the Duality Between Product and Organizational Architectures: A Test of the ‘Mirroring’ Hypothesis” (2012), [bản ghi và abstract tại Harvard DASH](https://dash.harvard.edu/entities/publication/73120379-3450-6bd4-e053-0100007fdf3b). Dùng để ghi đúng mẫu matched-pair và giới hạn của kết quả, không suy rộng thành quy luật tất định.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, lời tựa, physical PDF tr.20: cách Richardson kể về nhóm nhỏ và quyền sở hữu dịch vụ ở Amazon. Two-pizza là ví dụ do tác giả thuật lại trong bối cảnh thời điểm đó, không phải chuẩn quy mô team hay benchmark tần suất triển khai hiện nay.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, hình tổng kết cuối sách, physical PDF p.521: kiến trúc microservice, DevOps/continuous delivery và team nhỏ tự chủ được trình bày là các yếu tố hỗ trợ lẫn nhau; hình minh họa team theo business capability với repository và deployment pipeline riêng. Đây là mô hình minh họa của tác giả, không phải cam kết kết quả cho mọi tổ chức.

Các tình huống ba team và Catalog là ví dụ giảng dạy dựa trên brief và các case trong chương; chúng không phải case study thực của REA hay Amazon. Các lựa chọn team/API/release trong ví dụ là quyết định thiết kế cần điều chỉnh theo workload, domain, kỹ năng và chi phí coordination của tổ chức cụ thể.
