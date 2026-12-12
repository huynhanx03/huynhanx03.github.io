---
title: "Bảo mật service: danh tính, quyền và cấu hình"
category: "System Design"
tags: ["system-design", "security", "identity", "authorization", "secrets", "configuration"]
description: "Theo một request đi qua gateway và nhiều service để hiểu authentication, authorization, delegation, secret và cấu hình an toàn; phân biệt danh tính workload với quyền của người dùng."
updated: 2026-11-28
translationKey: "system-design/service-security-identity-and-secrets"
draft: false
---

Một khách hàng đăng nhập vào cửa hàng MusicCorp rồi mở đơn hàng của mình. Giao diện gửi yêu cầu tới Shop, Shop gọi Order Service và Shipping Service để ghép thông tin. Các service đều nhận đúng một request từ hệ thống, TLS vẫn hoạt động, nhưng Order Service trả về đơn của người khác. Lỗi nằm ở đâu? Danh tính của Shop có thể đã được xác minh chính xác; điều còn thiếu là quyền của khách hàng đang thực hiện thao tác.

Bảo mật service không phải một cổng đăng nhập đặt trước toàn bộ hệ thống. Ta phải xác định ai hoặc thành phần nào đang gọi, dữ liệu và hành động nào cần bảo vệ, request đi qua ranh giới tin cậy nào, và từng service có đủ thông tin để từ chối một hành động không được phép hay không. Sau đó ta mới chọn cách truyền identity, lưu secret, cấp cấu hình và bảo vệ dữ liệu phù hợp với rủi ro.

Bạn nên biết [cách client giao tiếp với API](/vi/notes/network/api-communication/) và [giao dịch cơ sở dữ liệu](/vi/notes/database/acid/). Nếu cần xem cơ chế timeout, retry và circuit breaker khi một lớp bảo vệ từ chối request, xem các bài [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) và [circuit breaker, bulkhead và fallback](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/).

## 1. Một request hợp lệ ở một tầng vẫn có thể vượt quyền ở tầng khác

Ở ví dụ mở đầu, Shop là một service hợp lệ và đã xác thực với Order Service. Điều đó chỉ trả lời câu hỏi “caller là ai?”. Nó chưa trả lời “caller có thể đọc đơn hàng nào, thay mặt cho user nào?”. Nếu Order Service tin mọi request có identity của Shop đều được đọc mọi đơn, một lỗi kiểm tra trong Shop có thể biến thành lỗ hổng đọc dữ liệu của cả hệ thống.

Chương 11 của *Microservices Patterns* đặt ba yêu cầu cạnh nhau: bảo mật, khả năng cấu hình và khả năng quan sát. Một service chạy đúng chức năng vẫn chưa sẵn sàng production nếu cấu hình môi trường bị đóng cứng hoặc ta không lần được một request qua nhiều service. Chương sách lần lượt đi qua xác thực, cấu hình bên ngoài, health check, log tập trung, distributed tracing, exception tracking, metric, audit log và microservice chassis. Bài này giải thích phần bảo mật và ranh giới identity; cấu hình được trình bày ở các mục 20–25, còn telemetry và xử lý sự cố nằm trong bài [Observability, SLO và suy luận sự cố](/vi/notes/system-design/observability-slos-and-incident-reasoning/).

## 2. Bắt đầu bằng dữ liệu cần bảo vệ và mối đe dọa

Trước khi chọn giao thức, hãy liệt kê dữ liệu, hành động và tác động nếu chúng bị đọc, sửa, xóa hoặc làm gián đoạn. Danh mục sản phẩm công khai có rủi ro khác với địa chỉ, thông tin thanh toán hoặc lịch sử nghe nhạc của khách hàng. Một endpoint đọc có thể ít nguy hiểm hơn quyền hoàn tiền hoặc tải hàng loạt dữ liệu.

Sau đó vẽ trust boundary: trình duyệt sang gateway, gateway sang ứng dụng, service sang database, workload sang kho secret, hay doanh nghiệp sang đối tác. Ranh giới là nơi dữ liệu hoặc quyền đi từ một bên sang một bên khác có mức tin cậy khác. “Nằm trong mạng nội bộ” mô tả vị trí mạng; nó không chứng minh process chưa bị chiếm quyền, request chưa bị sửa, hay principal có quyền trên đối tượng đang yêu cầu.

Threat model không phải danh sách mọi cuộc tấn công có thể tưởng tượng. Với từng đường đi quan trọng, hãy hỏi tài sản nào đang được truy cập, ai có thể gửi request, họ có thể làm gì nếu một credential bị lộ, và bằng chứng nào khiến service chấp nhận request. Mức kiểm soát nên tỷ lệ với dữ liệu, khả năng gây thiệt hại và cách hệ thống được vận hành.

## 3. Authentication nhận diện principal; authorization quyết định hành động

Authentication (xác thực) kiểm tra một bên có chứng minh được danh tính mà bên đó đưa ra hay không. Bên được xác thực gọi là principal. Principal có thể là một người, một service, một job hoặc một workload đang chạy. Mật khẩu, một phiên đăng nhập, chứng thư client hay credential của workload là các cách khác nhau để chứng minh một identity.

Authorization (phân quyền) dùng identity và ngữ cảnh để quyết định có cho phép hành động cụ thể hay không. “Alice đã đăng nhập” chưa trả lời Alice có thể hoàn tiền cho đơn này không; “Shop có chứng thư hợp lệ” chưa trả lời Shop có được đọc hồ sơ khách hàng nào. Quyết định quyền thường cần principal, hành động, đối tượng, quan hệ sở hữu, trạng thái nghiệp vụ và đôi khi cả thời điểm hoặc mục đích.

Hai bước liên quan nhưng không thay thế nhau. Nếu bỏ authentication, hệ thống không biết request đến từ ai. Nếu bỏ authorization, hệ thống có thể biết rất rõ ai đang gọi nhưng vẫn phục vụ mọi hành động. Token hợp lệ cũng không phải một quyết định quyền hoàn chỉnh: service còn phải kiểm tra token dành cho mình và quyền có áp dụng cho đúng tài nguyên hay không.

Chương sách gom trách nhiệm bảo mật ở cấp ứng dụng thành bốn việc. Authentication xác minh người hoặc ứng dụng đang gọi; authorization kiểm tra principal ấy được phép làm thao tác nào trên dữ liệu nào. Chính sách có thể gán quyền theo role, hoặc dùng ACL để quyết định quyền trên một đối tượng hay aggregate cụ thể. Auditing ghi lại thao tác để phát hiện sự cố, hỗ trợ khách hàng và đáp ứng yêu cầu tuân thủ. Secure interprocess communication bảo vệ các kết nối giữa service bằng TLS; một số luồng còn phải xác thực peer. Bốn việc bổ sung cho nhau: biết ai gọi chưa cho biết họ có quyền gì, và kết nối được mã hóa chưa chứng minh thao tác nghiệp vụ là hợp lệ.

## 4. Phân biệt danh tính con người với danh tính workload

Người dùng đăng nhập bằng một hệ thống identity, có thể nhận thông tin về tài khoản hoặc nhóm. Service gọi database hay service khác bằng một danh tính workload, chẳng hạn credential riêng, chứng thư ngắn hạn, managed identity hoặc token dành cho đúng audience. Hai loại principal có vòng đời và mục đích khác nhau.

Một token của Shop có thể chứng minh “request này được gửi bởi workload Shop”. Nó không chứng minh người đang dùng Shop là Alice, cũng không cho biết Alice có quyền xem đơn 123 hay không. Ngược lại, token của Alice không nhất thiết chứng minh service nào đang trình token hoặc xác định service được phép gọi API backend. Hệ thống cần biết đúng identity ở từng ranh giới.

Dùng tài khoản riêng cho từng service giúp thu hồi đúng credential khi một workload bị lộ và giảm thiệt hại nếu quyền bị cấp quá rộng. Chia sẻ một tài khoản “backend” giữa nhiều service làm mờ nguồn request, khiến rotation phải phối hợp nhiều nơi và biến một lần lộ credential thành sự cố diện rộng.

## 5. SSO, SAML, OAuth và OpenID Connect giải quyết các phần khác nhau

Single sign-on (SSO) cho phép người dùng xác thực qua một Identity Provider rồi truy cập nhiều ứng dụng theo các quan hệ tin cậy đã cấu hình. Ứng dụng vẫn phải kiểm tra phản hồi, phiên và quyền của chính nó. SAML và OpenID Connect là các cách federation thường gặp; chúng dùng thông điệp và quy trình khác nhau để đưa kết quả xác thực tới ứng dụng.

OAuth 2.0 là khung ủy quyền cho client xin quyền truy cập tài nguyên; bản thân OAuth không định nghĩa một kết quả đăng nhập người dùng theo cách mà ứng dụng có thể tùy ý suy ra. OpenID Connect thêm lớp xác thực danh tính lên OAuth và dùng ID Token để truyền thông tin về phiên xác thực. Vì vậy, ứng dụng không nên gọi một access token là “token đăng nhập” rồi bỏ qua issuer, audience, hạn dùng, client và ý nghĩa của các claim.

Trong luồng đăng nhập web hoặc ứng dụng hiện đại, dùng thư viện và cấu hình theo hướng dẫn bảo mật hiện hành thay vì tự viết giao thức. RFC 9700 cập nhật các yêu cầu bảo vệ OAuth, bao gồm PKCE cho client công khai, kiểm tra redirect chính xác và giới hạn audience/quyền của access token. Các quyết định còn phụ thuộc loại client và luồng; đừng sao chép một ví dụ cũ mà không kiểm tra phiên bản chuẩn và thư viện đang dùng. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) mô tả rõ lớp identity nằm trên OAuth; [OAuth 2.0 Security BCP](https://www.rfc-editor.org/rfc/rfc9700.html) là điểm bắt đầu hiện hành cho threat model của OAuth.

## 6. Gateway có thể gom phần bắt tay, nhưng service vẫn phải hiểu request

Nếu mỗi service tự chuyển trình duyệt tới Identity Provider, kiểm tra callback và tạo phiên, ta dễ lặp lại nhiều phần xử lý. Gateway hoặc một lớp đăng nhập dùng chung có thể nhận request bên ngoài, thực hiện phần federation một lần và chuyển request đã xác thực tới service phía sau. Trong mô hình ở *Microservices Patterns*, gateway nhận nhiều kiểu credential khác nhau, xác minh request qua Identity Provider hoặc Authorization Server, rồi chuyển identity/token phù hợp tới service. Cách này hữu ích khi nhiều ứng dụng cần cùng một luồng đăng nhập.

Figure 9-2 trong *Building Microservices* bổ sung một directory dùng chung làm nguồn chính cho principal và role giữa SSO gateway với API gateway. Hai cổng có thể xác thực các nhóm caller bằng cơ chế khác nhau nhưng vẫn tra cùng danh tính và quyền tổ chức. Việc đồng bộ nguồn identity giúp tránh mỗi cổng tự giữ một phiên bản user/role lệch nhau; service vẫn phải kiểm tra quyền trên tài nguyên mà nó sở hữu.

Tuy nhiên, gateway không tự biến service phía sau thành đúng. Khi gateway chuyển tên user hoặc nhóm qua header, nó phải xóa các giá trị tương tự do client gửi vào, chỉ service tin đúng gateway mới được nhận các header ấy, và đường truyền giữa hai bên phải bảo vệ được nguồn gốc của chúng. Nếu Order Service có thể được gọi trực tiếp, nó cần kiểm tra identity trên đường gọi đó nữa. Gateway cũng có thể trở thành điểm lỗi tập trung và một lớp chứa quá nhiều logic, nên cần vận hành, giới hạn bề mặt và cho developer chạy service trong môi trường gần với production.

Hãy theo một lần đăng nhập trong monolith để thấy session đang làm gì. Client gửi `POST /login` cùng user ID và mật khẩu. Login handler kiểm tra credential, tạo session phía server và lưu principal cùng role; response đặt một session ID ngẫu nhiên, thường là opaque, vào cookie. Các request sau gửi lại cookie đó. Interceptor tìm session, dựng security context cho request hiện tại, rồi request handler đọc principal và role để xét quyền. Cookie chỉ giúp tìm session; nó không tự chứng minh người dùng được phép đọc mọi tài nguyên.

Framework có thể đặt security context trong biến gắn với thread hiện tại, như cách Spring Security mô tả trong ví dụ của sách, hoặc gắn identity vào request như Passport. Đây là nơi lưu context trong một process, không phải cơ chế chuyển identity qua mạng. Khi request đi sang service khác, process đích không thể đọc thread-local hay bộ nhớ của process nguồn; identity phải được chuyển qua một contract mà bên nhận kiểm tra được.

Session trong RAM cũng có chi phí vận hành. Load balancer có thể phải giữ một người dùng ở cùng instance; lúc triển khai hoặc tắt instance, nhóm vận hành phải chờ session hết hạn hoặc drain chúng. Chuyển session vào database có thể giảm yêu cầu sticky routing, nhưng nếu nhiều service cùng dựa vào store đó thì chúng bị ghép với một hạ tầng session chung. Vì vậy cách mang identity qua ranh giới service là quyết định kiến trúc, không chỉ là đổi chỗ lưu một object.

Figure 11.3 trong sách cho thấy hai kiểu client đi qua gateway. API client gửi credential trong từng request; gateway xác minh rồi chuyển request cùng security token tới service. Login-based client gửi credential một lần, nhận token từ gateway, rồi gắn token vào các request sau; gateway kiểm tra token trước khi forward. Service dùng token để nhận diện principal và xét quyền. Gateway cũng có thể dùng token ấy như session token cho client đăng nhập. Luồng này cho một điểm xử lý nhất quán khi client dùng nhiều cách đăng nhập, nhưng service vẫn phải kiểm tra contract identity mà nó tin cậy; một endpoint gọi thẳng vào service không được mặc nhiên thừa hưởng xác thực đã diễn ra ở gateway.

Gateway thường phù hợp với quyết định coarse-grained như “người chưa đăng nhập không được vào ứng dụng”. Nó không biết chắc mọi quy tắc nghiệp vụ của từng service, chẳng hạn nhân viên tổng đài được hoàn tối đa bao nhiêu tiền hoặc chủ tài khoản nào được đọc một đơn. Đặt quyết định đó tại nơi hiểu tài nguyên và nghiệp vụ. Gateway có thể kiểm soát role trên route, nhưng ACL của từng object cần dữ liệu domain; ép gateway làm việc này có thể làm gateway phụ thuộc nội bộ service và phải triển khai cùng nhịp.

Với ứng dụng OAuth chạy trong browser, RFC 10017 (2026) phân biệt ba kiến trúc. BFF là backend thuộc một frontend cụ thể: nó hoạt động như confidential client, giữ access token và refresh token gắn với phiên ở phía server, rồi chuyển tiếp request đến resource server; browser giữ session cookie thay vì token. Token-mediating backend cũng xử lý OAuth và giữ refresh token, nhưng trả access token cho browser để browser gọi thẳng resource server. Với browser-based OAuth client, browser tự thực hiện OAuth và giữ token. RFC trình bày các mẫu theo thứ tự mức bảo vệ giảm dần; lựa chọn vẫn phụ thuộc threat model và mức phức tạp hệ thống có thể vận hành.

BFF giảm nguy cơ JavaScript độc hại lấy token trực tiếp, nhưng không ngăn được script cùng origin gửi request thay người đang đăng nhập. Vì browser tự gửi cookie theo request, BFF phải có biện pháp CSRF phù hợp. RFC yêu cầu cookie `Secure` và `HttpOnly`, khuyến nghị `SameSite=Strict`; riêng `SameSite` không đủ nếu ứng dụng khác cùng site có thể gửi request tới BFF. BFF còn nhìn thấy mọi request/response đi qua nó và phải giới hạn chặt host, method, endpoint được phép proxy. Vì vậy BFF là backend gắn với một frontend, không mặc nhiên là API gateway dùng chung; service sở hữu dữ liệu vẫn phải kiểm tra quyền trên resource của mình.

## 7. Service sở hữu tài nguyên phải kiểm tra quyền trên từng hành động

Order Service biết một đơn thuộc về user nào và trạng thái của nó. Vì vậy, khi nhận yêu cầu đọc, đổi địa chỉ hoặc hoàn tiền, service cần kiểm tra quyền với chính user, hành động và order đang được yêu cầu. Không đủ nếu gateway đã xác nhận user đăng nhập, hoặc nếu request mang một role chung như STAFF.

Role toàn tổ chức nên mô tả nhóm trách nhiệm tương đối ổn định, như CALL_CENTER hoặc TEAM_LEAD. Một luật kiểu CALL_CENTER_50_DOLLAR_REFUND buộc directory bên ngoài biết chi tiết logic refund của một service; khi nghiệp vụ thay đổi, quyền bị rải ở nhiều hệ thống và khó triển khai độc lập. Service nên giữ các luật thuộc domain của nó, dùng role tổng quát làm một thuộc tính đầu vào.

Một mẫu quyết định có thể là: từ chối mặc định; kiểm tra quyền mỗi request; sau đó xác nhận user có quan hệ phù hợp với resource và hành động được phép trong trạng thái hiện tại. Ví dụ, Alice có thể đọc order của mình, nhưng chỉ manager mới có thể phê duyệt refund trên mức 500. Kiểm tra object-level phải diễn ra ở server ngay cả khi ID khó đoán hoặc giao diện không hiển thị nút đó. [OWASP khuyến nghị deny-by-default, least privilege và kiểm tra quyền mỗi request](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

§11.1.2 của *Microservices Patterns* làm rõ ranh giới này bằng `getOrderDetails()`: người dùng chỉ được đọc order nếu chính họ đặt nó, hoặc là nhân viên chăm sóc khách hàng đang hỗ trợ. API Gateway có thể nhìn `GET /orders/{orderId}` và role rồi từ chối sớm một số request; cách đó giảm request không cần thiết đi sâu vào hệ thống. Nhưng nếu gateway phải biết route, method và quyền của từng nghiệp vụ, nó sẽ bị ghép chặt với service. Đặc biệt, gateway không thể tự biết một order cụ thể thuộc về ai hay đang ở trạng thái nào nếu không nắm dữ liệu domain. Service sở hữu order phải đưa ra quyết định cuối cùng: có thể dùng RBAC cho quyền gọi một loại thao tác, rồi ACL hoặc luật domain để kiểm tra quan hệ giữa principal, order và hành động. Gateway là lớp chặn sớm; nó không thay thế kiểm tra quyền trên resource tại service.

## 8. Token mang thông tin quyền; bản thân token không phải quyền

Trong một luồng phổ biến, client hoặc API gateway là OAuth client; Authorization Server xác minh/ủy quyền và cấp access token; service nhận lời gọi là resource server. Gateway có thể chuyển token tới service, nhưng resource server phải kiểm tra nó theo contract đã chọn, không chỉ tin rằng gateway từng nhìn thấy token. Một token thường cần đúng issuer, audience, thời hạn và scope; service vẫn kiểm tra quyền đối với object nghiệp vụ.

Opaque token chỉ là mã tham chiếu. Resource server hỏi Authorization Server hoặc dịch vụ kiểm tra để lấy claims và trạng thái hiện tại. Cách này giúp revoke hoặc thay đổi policy tập trung, nhưng mỗi lần xác minh có thể thêm một network call, latency và dependency ảnh hưởng availability. Cache kết quả giảm call nhưng có thể kéo dài thời gian một quyền đã thu hồi vẫn được chấp nhận.

JWT là một dạng token tự chứa claims. Với JWT dạng JWS thường dùng làm access token, service có thể kiểm tra chữ ký và thời hạn tại chỗ mà không gọi introspection cho mọi request. Chữ ký JWS giúp phát hiện nội dung bị sửa; nó không che giấu claims, và chỉ gắn được danh tính người phát token khi khóa xác minh được tin cậy và liên kết đúng với issuer. JWT cũng có thể dùng JWE để mã hóa payload, hoặc lồng chữ ký với mã hóa. Vì vậy, đừng nhầm Base64url với mã hóa hay cho rằng mọi JWT đều có cùng cách bảo vệ. RFC 7519 định nghĩa format; RFC 8725 đưa ra thực hành an toàn hơn: chỉ chấp nhận thuật toán đã cho phép theo contract, kiểm tra mọi phép toán mật mã, liên kết khóa với issuer tin cậy, xác nhận audience đúng service, thời hạn `exp` (và `nbf` nếu contract dùng), cùng loại token và scope phù hợp. Nếu resource server chỉ xác minh JWS, token đã phát thường không thể thu hồi riêng ngay lập tức; thời gian sống ngắn giới hạn cửa sổ rủi ro nhưng vẫn cần quy trình cấp lại. Nếu nhiều service dùng chung secret đối xứng, mỗi service có thể ký token giả; chọn cách quản lý khóa theo blast radius và khả năng thu hồi. Dùng thư viện chuẩn, cố định allowlist thuật toán theo policy và không để header đầu vào tự quyết định thuật toán.

Access token dành cho resource server; refresh token dành cho client/gateway để xin access token mới từ Authorization Server. Không chuyển refresh token tới Order Service chỉ để tiện gọi API. RFC 9700 yêu cầu refresh token của public client được ràng buộc với sender hoặc được xoay (rotation) để phát hiện replay. Thư viện client và Authorization Server phải cùng hỗ trợ chính sách đã chọn.

Các hình trong sách giúp phân biệt vai trò qua luồng dữ liệu. Ở Figure 11.4, API client gửi HTTP Basic tới gateway; ví dụ trong sách để gateway đổi thông tin đăng nhập lấy JWT từ Authorization Server rồi gọi Order Service. Ở Figure 11.5, ứng dụng đăng nhập gửi thông tin một lần tới gateway, nhận access token và refresh token dưới dạng cookie, rồi gửi chúng trong những request tiếp theo; khi access token hết hạn, gateway dùng refresh token để xin token mới. Đây là minh họa cách các thành phần phối hợp, không có nghĩa mọi client nên tự giữ credential hoặc token trong cookie theo cùng một cách. Cách lưu, gửi và bảo vệ token còn phụ thuộc loại client, trình duyệt, nguy cơ CSRF/XSS và giao thức đăng nhập được chọn.

Tóm lại, mô hình trong sách tách ba việc: gateway xác thực client; gateway và services chuyển JWT minh bạch; service đọc principal và role từ token để quyết định quyền. Hai bước đầu chuẩn hóa luồng nhận diện, còn quyền trên order cụ thể vẫn thuộc service sở hữu order.

Có một điểm lịch sử cần phân biệt khi đọc sách: Figures 11.4–11.5 trong *Microservices Patterns* minh họa Password Grant, nơi gateway nhận username/password của user rồi gửi chúng tới OAuth server. RFC 9700 hiện hành cấm Resource Owner Password Credentials Grant vì client phải xử lý mật khẩu của user và làm tăng nơi mật khẩu có thể bị lộ. Hãy giữ lại vai trò của gateway, Authorization Server, access token và resource server; đừng sao chép grant cũ. Chọn flow hiện hành theo loại client; đăng nhập user thường dựa trên Authorization Code với PKCE khi phù hợp.

## 9. Service-to-service cũng cần identity và quyền riêng

Khi Billing gọi Order, Order nên xác minh request đến từ workload nào và thao tác nào workload ấy được phép thực hiện. Dùng credential riêng, phạm vi hẹp, thời hạn phù hợp và audience dành cho resource service. Nếu Billing chỉ cần đọc các trường phục vụ đối soát, đừng cấp quyền sửa địa chỉ hay đọc toàn bộ tài khoản khách hàng.

Xác thực service không tự tạo ra quyền user. Nếu một request bắt nguồn từ Alice nhưng đi qua Shop rồi Order, downstream có thể cần cả hai ý: “Shop đang gọi” và “Shop đang làm việc này theo quyền Alice”. Ghi rõ hai identity thay vì nhồi cả hai vào một trường user hoặc service name.

Có thể dùng danh tính workload do nền tảng cấp, token ngắn hạn hoặc chứng thư client. Dù chọn cách nào, cần xác định ai phát credential, ai xác minh issuer, service nào là audience, cách thu hồi, thời gian sống và log nào ghi nhận việc cấp/đổi quyền. Một credential dài hạn trong file cấu hình tiện lúc đầu nhưng khó thu hồi và thường tồn tại lâu hơn nhu cầu thật.

Nếu tổ chức đã có SAML hoặc OpenID Connect cho người dùng, có thể tận dụng hạ tầng identity hiện có để quản lý cả danh tính ứng dụng. Mỗi workload cần một service account và credential phù hợp; tránh dùng chung một tài khoản cho mọi service. Tách tài khoản giúp giới hạn quyền và thu hồi đúng workload khi có sự cố, đổi lại directory và quy trình cấp credential phải quản lý nhiều danh tính hơn. Việc tái dùng một IdP không có nghĩa giao thức đăng nhập cho người dùng tự động phù hợp cho mọi lời gọi máy-với-máy: phải xác định client nào chứng minh identity, service nào xác minh, credential được lưu ở đâu và quyền nào được cấp. Nhận xét trong sách về mức độ phổ biến của OpenID Connect phản ánh thời điểm xuất bản, không phải đánh giá hiện trạng.

## 10. Vị trí mạng là một lớp kiểm soát, không phải bằng chứng duy nhất

Nếu mọi request từ bên trong perimeter được tin mặc định, một process bị chiếm quyền có thể gọi các service khác mà không gặp thêm rào cản. Kẻ tấn công có thể đọc traffic, sửa request hoặc giả làm một endpoint nếu luồng không xác thực phù hợp. Ranh giới mạng vẫn hữu ích để giảm các đường đi có thể xảy ra, nhưng nó không nhận diện principal và không thay quyền ở service.

Hãy chọn trust model có chủ đích theo độ nhạy của dữ liệu. Một dịch vụ đọc catalog công khai có thể dùng cơ chế đơn giản hơn một API trả thông tin khách hàng hoặc cho phép chuyển tiền. Ngay cả khi chọn một vùng mạng được bảo vệ, các thao tác nhạy cảm vẫn có thể cần identity, authorization cục bộ và audit. Việc giảm số vòng kiểm tra chỉ hợp lý nếu đã hiểu rõ nguy cơ và chấp nhận hệ quả của nó.

## 11. Chọn credential theo điều nó chứng minh và chi phí vận hành

| Cách dùng | Điều nó có thể chứng minh | Giới hạn cần nhớ |
| --- | --- | --- |
| HTTP Basic | Caller biết username/password | Chỉ dùng qua TLS; credential được gửi lại trong mỗi request và cần được bảo vệ như secret |
| API key | Caller có một key được cấp | Thường nhận diện ứng dụng hoặc client; tự nó không chứng minh user cuối có quyền trên object |
| HMAC chữ ký request | Request khớp với key dùng để ký, theo đúng canonicalization | Không mã hóa body; cần quản lý key và chống replay bằng timestamp/nonce theo giao thức |
| Client certificate/mTLS | Peer chứng minh sở hữu private key của certificate trong kết nối | Cần cấp, gia hạn, thu hồi; không tự quyết định quyền nghiệp vụ |
| OAuth access token | Token được phát cho client/resource theo claim và scope đã thỏa thuận | Resource service phải kiểm tra issuer, audience, hạn, scope và quyền trên resource |

Basic đặt username và password trong header theo dạng Base64; đây chỉ là mã hóa biểu diễn, không che giấu credential. Vì vậy, nếu dùng thì phải truyền qua TLS và không ghi header vào log. RFC 7617 cảnh báo không nên dùng Basic nếu không có TLS; proxy kết thúc TLS cũng trở thành một ranh giới có thể nhìn thấy credential. Nền tảng quản lý API có thể cấp key riêng cho client, áp quota/rate limit, thu hồi key và liên kết key với directory để dùng chung nguồn quản lý principal. Cách triển khai khác nhau theo sản phẩm; key có thể xác nhận client gọi API nhưng không tự chứng minh người dùng cuối được đọc resource nào. API key cấp cho consumer gọi catalog khác với thông tin đăng nhập của người dùng; giới hạn tốc độ không phải phân quyền trên dữ liệu riêng.

*Building Microservices* dành riêng một mục cho API key. Key giúp API nhận diện ứng dụng hoặc caller và giới hạn cách họ dùng dịch vụ; một số hệ thống dùng chung một key, số khác cấp cặp public/private theo hợp đồng của sản phẩm. Có nền tảng chỉ trao đổi và quản lý key, có nền tảng còn quản quota, rate limit, monetization, API catalog và discovery. Key dễ dùng hơn một luồng SAML nhiều bước, nhưng phải quản tập trung, thu hồi được và gắn với một principal có nghĩa. Nếu ánh xạ key vào directory, principal đó có thể là người dùng hoặc workload; tổ chức có thể dùng SAML cho người đăng nhập và API key cho lời gọi service, trong khi cùng quản lý danh tính và vòng đời key. Dù key đại diện cho client nào, quyền trên từng order hay hồ sơ vẫn cần được kiểm tra ở service sở hữu dữ liệu.

Sách cũng nhắc đến chi phí certificate phía server, việc cấu hình nhiều máy và khó khăn khi thu hồi certificate tự ký. Với Basic qua HTTPS, client gửi lại credential trên mỗi request; mọi điểm kết thúc TLS vì vậy đều phải được bảo vệ như một nơi có thể đọc secret. Mô tả trong sách về reverse proxy và cache phản ánh cách triển khai ở thời điểm đó: hãy xác định TLS dừng ở đâu, proxy nào nhìn thấy request và quy tắc cache có thể làm lộ response riêng tư hay không. Những chi phí này cần được cân nhắc khi thiết kế đường truyền, chứ không biến Basic thành lựa chọn an toàn nếu bỏ TLS.

HMAC (Hash-based Message Authentication Code) dùng một secret chung để tạo mã xác thực thông điệp. Nếu request thay đổi mà hai phía chuẩn hóa và kiểm tra đúng cùng một thông điệp, server phát hiện mã không khớp; secret không được gửi trong request. HMAC xác nhận tính toàn vẹn và việc một bên giữ secret đã tạo mã, nhưng nếu nhiều bên cùng giữ secret thì không thể quy chữ ký cho riêng một bên. HMAC không mã hóa nội dung và tự nó không chặn phát lại một request hợp lệ. Giao thức phải quy định chính xác phần nào được ký, cách chuẩn hóa, thời hạn hoặc nonce; hai phía còn phải chia sẻ, xoay và thu hồi khóa an toàn. Tránh tự nghĩ ra format chữ ký; dùng giao thức và thư viện đã được xem xét. [RFC 2104](https://www.rfc-editor.org/rfc/rfc2104.html) định nghĩa HMAC như một cơ chế xác thực thông điệp dựa trên khóa chung.

Trong ví dụ của chương, client băm nội dung request cùng khóa bí mật rồi gửi mã kết quả; server tự tính lại để phát hiện nội dung bị sửa. Sách nhắc Amazon S3 và một số luồng OAuth như các ví dụ sử dụng chữ ký kiểu này. Điểm mạnh được nêu là khóa bí mật không đi cùng request, còn chữ ký có thể rẻ hơn việc mã hóa TLS trong một số hệ thống ở thời điểm cuốn sách viết. Đó không phải lý do để bỏ TLS: HMAC chỉ bảo vệ phần được ký khỏi sửa đổi và không che nội dung khỏi người nghe lén. Cách chuẩn hóa request sai, không kiểm tra kết quả so sánh, hoặc không chống phát lại đều có thể làm hỏng toàn bộ bảo vệ; ví dụ triển khai tự viết trong sách từng bỏ qua một kiểm tra Boolean và khiến mọi request đều được chấp nhận. Hãy xem chữ ký là một protocol có quy tắc chính xác, không phải vài dòng hash tự ghép.

## 12. TLS bảo vệ kênh; mTLS thêm xác thực client

TLS bảo vệ traffic trên một kết nối tới server đã xác minh, giúp chống nghe lén và sửa payload trong khi truyền. Trong cấu hình thông thường, client xác minh server; server không nhất thiết biết danh tính client chỉ từ TLS. Mutual TLS (mTLS) yêu cầu client trình chứng thư để server xác minh peer ở cấp kết nối.

mTLS hữu ích để xác thực workload hoặc đối tác khi quản lý certificate tốt. Nhưng chứng thư hợp lệ không có nghĩa client được phép đọc mọi resource. Sau khi xác định peer, resource service vẫn cần quyền cho operation, object, audience và user context khi phù hợp. Certificate-bound token có thể ràng access token với private key của client để giảm khả năng token bị đánh cắp rồi dùng từ client khác; cơ chế này khác nhưng có thể kết hợp với OAuth client authentication. [RFC 8705](https://www.rfc-editor.org/rfc/rfc8705.html) phân biệt hai cơ chế.

Đổi lại, certificate có vòng đời: phát hành, phân phối, gia hạn, thu hồi, kiểm tra thời hạn và xử lý khi rollover. Một certificate hết hạn có thể làm service không gọi được dependency; wildcard hoặc chứng thư dùng chung làm khó xác định nguồn request và thu hồi đúng một workload. Chi phí vận hành này cần được tính cùng lợi ích bảo vệ.

Client certificate cho server bằng chứng rằng peer nắm private key tương ứng với certificate được tin cậy; đây là xác thực mạnh ở tầng kết nối, không phải quyết định quyền trên dữ liệu. So với chỉ quản lý certificate phía server, mô hình client certificate thường phải cấp, cài đặt và xử lý lỗi cho nhiều client hơn. Wildcard certificate có thể giảm thao tác cấp phát nhưng mở rộng phạm vi ảnh hưởng khi key bị lộ và không thay thế việc xác định từng workload. Vì vậy, sách xem đây là lựa chọn đáng cân nhắc cho luồng chứa dữ liệu đặc biệt nhạy cảm, đồng thời nhấn mạnh chi phí vận hành; đừng bật mTLS mà chưa có quy trình cấp, xoay và thu hồi certificate.

## 13. Confused deputy: service có quyền của chính nó nhưng đang hành động cho user

Giả sử Shop có credential đọc mọi order để dựng trang chi tiết. Alice gửi request `/orderStatus/12345`, trong đó order 12345 thuộc Bob. Shop gọi Order Service bằng service token hợp lệ. Order Service xác minh đúng Shop rồi trả dữ liệu. Không có credential nào bị giả; lỗi là Shop đã dùng quyền của mình như thể đó là quyền của Alice.

Đây là confused deputy: một thành phần có quyền rộng bị thuyết phục sử dụng quyền ấy thay người gọi cho một mục đích mà người đó không được phép. Bề ngoài, call từ Shop có vẻ hợp lệ; downstream thiếu thông tin để phân biệt “Shop lấy dữ liệu để phục vụ Alice” với “Shop lấy dữ liệu Bob mà Alice đoán được ID”.

Figure 9-3 mở rộng tình huống: giao diện browser gọi Shop, rồi Shop gọi cả Order Service lẫn Shipping Service để dựng một trang trạng thái đơn. Cả downstream đều có thể xác thực Shop bằng certificate hoặc API key, nhưng điều đó chỉ chứng minh caller là Shop; nó không chứng minh user đã đăng nhập được phép xem order được yêu cầu. Một lựa chọn là để Shop kiểm tra quyền trước khi gửi request; lựa chọn khác là chuyển tiếp thông tin xác thực/ngữ cảnh của principal gốc để từng service kiểm tra. Sách lưu ý rằng các assertion SAML lồng nhau có thể làm được nhưng phức tạp, và không có đáp án chung cho mọi hệ thống. Hãy chọn theo độ nhạy của thao tác, số hop, khả năng kiểm toán và nơi có dữ liệu để đưa ra quyết định; tránh mặc định tin mọi delegate chỉ vì nó nằm trong perimeter.

Một cách kiểm tra là đặt từng câu hỏi tại Order Service: ai là workload caller, user nào khởi tạo hành động, quyền nào được ủy quyền, request nhắm tới order nào, và order có quan hệ gì với user đó? Nếu một câu trả lời chỉ được tin vì đến trong header từ client, ranh giới tin cậy đang sai. Nếu nhiều BFF cùng gọi service đó, kiểm tra tại resource service giúp tránh lặp luật sở hữu ở mọi giao diện.

## 14. Delegation giữ lại cả caller và user context

Nếu downstream cần kiểm tra quyền của user, Shop phải chuyển ngữ cảnh đó theo cách được xác thực và giới hạn, không chỉ thêm `X-User: alice` do client tự đặt. Có thể dùng token dành cho audience Order Service, với scope chỉ đọc order và delegation rõ ràng từ Shop cho Alice. Order Service kiểm tra token rồi vẫn xác nhận Alice có quyền trên order cụ thể.

Delegation không đồng nghĩa impersonation. Trong delegation, Order Service biết Shop đang gọi thay mặt Alice; trong impersonation, service downstream có thể xử lý như thể caller trực tiếp là Alice và mất dấu service trung gian. Cần quyết định ngữ nghĩa nào đúng cho kiểm toán, authorization và incident response. Token Exchange của OAuth định nghĩa cơ chế cấp token có semantics delegation hoặc impersonation, nhưng hệ thống phải thiết kế subject, actor, audience, scope, lifetime và policy phù hợp; chỉ dùng chuẩn không tự làm các token an toàn. [RFC 8693](https://www.rfc-editor.org/rfc/rfc8693.html) mô tả hai semantics.

Qua nhiều hop, chuỗi delegating service có thể dài. Giữ thông tin vừa đủ để kiểm tra quyền và truy vết, giới hạn token theo resource, thời gian và scope, rồi quy định service nào được phép phát hoặc đổi token. Nếu kiến trúc chưa có cơ chế delegation đáng tin, có thể để service sở hữu resource kiểm tra một quyết định quyền đã được chuyển bằng kênh xác thực; không thay thế nó bằng một claim header tùy ý.

## 15. Least privilege giới hạn thiệt hại khi một credential bị lộ

Least privilege nghĩa là chỉ cấp quyền cần cho công việc, đúng resource, đúng thời hạn và đúng environment. Shop đọc đơn không cần quyền sửa thông tin ngân hàng; một job xuất báo cáo không cần xóa tài khoản; một token dành cho Order không nên được Billing dùng với Inventory. Cấp quyền rộng “cho tiện” làm tăng blast radius khi credential hoặc service bị chiếm quyền.

Có thể áp dụng theo nhiều trục cùng lúc: tách identity cho từng workload; chia scope theo thao tác; đặt audience đúng resource; giới hạn network path; cấp credential ngắn hạn; kiểm tra object ownership; đặt hạn mức cho bulk export. Không có một lớp nào thay thế các lớp còn lại. Chẳng hạn, hạn mức API không cứu được rò rỉ từng record qua request lặp nếu authorization sai.

Khi thiết kế quyền, hãy thử cả tình huống thay điều kiện: token đúng nhưng audience sai; service đúng nhưng order thuộc người khác; user hợp lệ nhưng order đã hoàn tất; quyền rộng bị lộ. Kết quả mong muốn phải được nói rõ là accept hay deny và vì sao. Một policy không có trạng thái mặc định khi thiếu claim hoặc khi kiểm tra quyền lỗi thường vô tình cấp quyền.

## 16. Chọn bảo vệ dữ liệu trên đường truyền theo luồng thực tế

Hãy vẽ nơi request đi: browser tới CDN/gateway, gateway tới ứng dụng, service tới service, ứng dụng tới database, và doanh nghiệp tới đối tác. Mỗi kết nối có caller, server, dữ liệu và trust boundary riêng. Nếu TLS dừng tại load balancer, đoạn từ load balancer tới service vẫn có đặc tính bảo vệ khác; đừng suy từ biểu tượng khóa ở browser rằng mọi hop đều được mã hóa.

Đối tác tải bản ghi royalty cần cả kênh được bảo vệ lẫn kiểm soát ai được gọi và trường nào được trả. mTLS có thể xác nhận đối tác ở tầng kết nối; authorization vẫn giới hạn đúng endpoint, khoảng thời gian và dữ liệu họ được lấy. Với catalog công khai, API key và rate limit có thể quản lý mức dùng, nhưng catalog có thể vẫn được phân phối công khai. Chọn theo tài sản và tác động; không áp một credential vào mọi luồng chỉ vì nó đã tồn tại.

Hình 5-8 trong *Designing Distributed Systems* cho một ví dụ cụ thể: HTTPS kết thúc ở Nginx, sau đó request đi qua Varnish tới app. TLS ngoài chỉ bảo vệ client→Nginx; nó không tự mã hóa chặng Nginx→Varnish hay Varnish→app. Sơ đồ còn vẽ một đường HTTP riêng từ client tới Varnish, không qua Nginx. Nếu đây không phải đường public có chủ ý, cần giới hạn hoặc tắt nó; việc đặt một TLS terminator ở edge không bảo vệ một lối vào song song. Sơ đồ dùng HTTP trong các hop còn lại, nên kiến trúc thực tế phải quyết định rõ các hop đó nằm trong ranh giới mạng nào và dữ liệu nào đi qua. Nếu mạng trung gian không được tin cậy hoặc dữ liệu cần bảo vệ trên mọi hop, cấu hình TLS lại ở từng chặng; mTLS có thể xác thực workload khi contract yêu cầu. Sách gợi ý certificate riêng cho mỗi service để roll out độc lập; lợi ích đó đi kèm cấp phát, gia hạn, thu hồi và giám sát hết hạn cho từng danh tính. Cấu hình Nginx trong ví dụ là lịch sử, không phải manifest production hiện hành.

## 17. Mã hóa dữ liệu lưu trữ bắt đầu từ threat model

Data at rest là dữ liệu nằm trong database, file, snapshot hoặc backup. Mã hóa giúp giảm khả năng kẻ lấy được bản lưu có thể đọc trực tiếp nội dung. Nó không tự ngăn một API bị lạm dụng: nếu service có quyền giải mã và trả mọi hồ sơ, attacker gọi service vẫn có thể lấy dữ liệu. Vì vậy, ghép mã hóa với authorization, giới hạn bulk access, kiểm soát key và giám sát.

Mã hóa cả kho có thể đơn giản hóa phạm vi dữ liệu cần chọn; mã hóa một số trường hoặc bảng có thể giảm chi phí xử lý và hỗ trợ hệ thống cũ, nhưng làm tăng độ phức tạp của schema, migration, tìm kiếm và backup. Khi đổi định dạng, có thể cần giải mã, chuyển đổi, rồi mã hóa lại; phải lên kế hoạch cho dữ liệu đang đọc/ghi trong giai đoạn đó.

Chọn thư viện và primitive đã được kiểm tra, theo cấu hình hiện hành của nền tảng; không tự viết thuật toán hoặc protocol. Sách gợi ý AES-128/AES-256 cho encryption at rest và có footnote nêu lo ngại AES-256 với một số kiểu khóa theo nguồn tại thời điểm xuất bản. Đây là tư liệu lịch sử, không phải hướng dẫn hiện hành; hãy kiểm tra tư vấn bảo mật và cấu hình nền tảng đang dùng. Tên AES vẫn chưa đủ để quyết định mode, nonce/IV, authentication hay cách quản lý key cho use case cụ thể.

Mật khẩu cần cách lưu khác dữ liệu cần khôi phục: không mã hóa thuận nghịch để rồi giải mã lúc đăng nhập. Hãy lưu password hash bằng thuật toán chuyên dụng có salt riêng cho từng mật khẩu và chi phí tính toán được điều chỉnh, chẳng hạn Argon2id theo hướng dẫn hiện hành của OWASP. Hash nhanh dùng chung như SHA-256 không phù hợp để lưu password vì attacker có thể thử rất nhiều giá trị nhanh chóng. Dùng thư viện/framework được duy trì và chọn tham số theo khả năng hệ thống; đừng tự dựng quy trình hash.

## 18. Tách khóa khỏi dữ liệu và lập kế hoạch cho backup

Nếu attacker lấy được database lẫn key giải mã nằm trong cùng backup hoặc cùng quyền truy cập, mã hóa có thể không giảm được thiệt hại đáng kể. Key cần được quản lý ngoài dữ liệu mà nó bảo vệ, với quyền truy cập riêng, audit và quy trình khôi phục. Một số database có cơ chế transparent encryption; đừng suy từ tên tính năng rằng key được tách khỏi data hoặc nó bảo vệ được trước một ứng dụng hay tài khoản database đã bị chiếm quyền. Hãy truy vết key custody và threat mà tính năng thực sự giải quyết. KMS, key vault hoặc thiết bị bảo mật có thể hỗ trợ lifecycle, nhưng vẫn cần xác định application/service nào được gọi, lúc nào và với key version nào. NIST SP 800-57 đưa ra khung về bảo vệ và vòng đời vật liệu khóa; việc dùng dịch vụ quản lý key không thay việc thiết kế quyền.

Giải mã khi cần giúp plaintext không nằm lâu trong nhiều bản sao hoặc log. Nhưng service phải tránh ghi plaintext vào cache, exception, trace hay file tạm mà không có kiểm soát tương ứng. Key rotation cũng ảnh hưởng dữ liệu cũ: cần biết ciphertext thuộc version nào và quy trình nào có thể đọc hoặc chuyển nó.

Backup chứa cùng dữ liệu nhạy cảm nên cũng cần được bảo vệ. Nếu key đổi, vẫn phải biết cách khôi phục backup cũ theo chính sách retention. Chỉ giữ backup đã mã hóa nhưng xóa key vĩnh viễn có thể khiến dữ liệu không thể phục hồi; giữ key lâu dài không kiểm soát lại làm tăng rủi ro. Hãy thử restore trong quy trình khôi phục, không chỉ kiểm tra rằng file backup tồn tại. [NIST SP 800-57 Part 1 Rev. 5](https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final) nói về quản lý key nói chung.

## 19. Giảm dữ liệu nhạy cảm trước khi nghĩ cách bảo vệ nó

Nếu nghiệp vụ không cần địa chỉ IP đầy đủ trong log dài hạn, tên thật trong sự kiện phân tích, hay ngày sinh chính xác để đưa ưu đãi, đừng giữ chúng chỉ vì lưu được. Giảm dữ liệu cá nhân ngay khi không còn mục đích sử dụng giúp thu nhỏ tập dữ liệu có thể bị lộ, phải kiểm soát hoặc phải xử lý khi có yêu cầu pháp lý.

Cuốn sách nhấn mạnh lý do rất thực tế: dữ liệu chưa từng được thu thập thì không thể bị đánh cắp từ hệ thống của ta hoặc bị yêu cầu cung cấp từ một bản sao đang lưu. Khi cần log địa chỉ IP, có thể cân nhắc bỏ bớt độ chính xác; khi ưu đãi chỉ cần nhóm tuổi, không nhất thiết giữ ngày sinh; khi báo cáo chỉ cần vùng, không nhất thiết giữ địa chỉ nhà. Đây không phải quy tắc xóa mọi dữ liệu: giữ lại thông tin thật sự cần cho dịch vụ hoặc nghĩa vụ pháp lý, rồi xác định thời hạn và các bản sao cần xử lý.

Ví dụ, hệ thống có thể chỉ cần nhóm tuổi thay cho ngày sinh; báo cáo có thể cần vùng thay cho địa chỉ chi tiết; log chẩn đoán có thể dùng ID đã giả danh thay cho email. Cần kiểm tra xem tổ hợp thuộc tính có còn nhận diện được một người hay không, và có lưu bản sao ở event, index, export hoặc backup khác hay không. Sách gọi nguyên tắc chỉ giữ lượng dữ liệu thật sự cần cho nghiệp vụ hoặc luật địa phương là *Datensparsamkeit*; cách áp dụng phải theo mục đích và nghĩa vụ hiện hành. Mã hóa không làm dữ liệu đã thu thập quá mức trở nên cần thiết.

## 20. Cấu hình không nhạy cảm và secret cần vòng đời khác nhau

Cấu hình cho biết service nên hoạt động ra sao trong một môi trường: URL dependency, timeout, giới hạn batch, feature flag hoặc mức log. Secret cho phép một bên lấy quyền truy cập: password, private key, signing key hay access token dài hạn. Cả hai cần thay đổi mà không phải sửa source code, nhưng secret cần thêm bảo vệ về ai được đọc, thời hạn, audit và thu hồi.

Giữ cấu hình theo environment bên ngoài artifact để cùng một bản build có thể được triển khai vào nhiều môi trường với giá trị khác nhau. Xác thực schema, kiểu dữ liệu, range và quan hệ giữa các giá trị lúc khởi động hoặc cập nhật. Ví dụ timeout của HTTP phải nằm trong deadline của request; giá trị thiếu hoặc mâu thuẫn nên làm service không sẵn sàng thay vì âm thầm chọn một giá trị dễ gây lỗi.

Ví dụ trong §11.2 là Order History Service đọc sự kiện từ Kafka và lưu dữ liệu trong DynamoDB. Cùng một artifact có thể chạy ở nhiều environment nếu địa chỉ broker, endpoint/database và credential được đưa vào lúc triển khai hoặc lấy từ nguồn cấu hình runtime. Nếu nhúng các giá trị này vào source code, image hay build profile, mỗi environment dễ cần một artifact riêng và việc đổi endpoint kéo theo build lại. Đường dẫn tới config server cùng credential dùng để bootstrap vẫn cần được cấp an toàn; cấu hình bên ngoài không biến secret thành dữ liệu công khai.

Không commit secret vào Git, container image hoặc tài liệu deploy có quyền đọc rộng. Secret manager hoặc nền tảng có thể cấp credential cho đúng workload theo quyền nhỏ nhất. Kubernetes Secret là một API object để phân phối giá trị nhạy cảm, nhưng tên loại resource không có nghĩa nó tự được mã hóa an toàn ở mọi lớp lưu trữ; cần đọc cấu hình cluster. Base64 chỉ biểu diễn dữ liệu, không mã hóa nó. [Kubernetes hướng dẫn giới hạn quyền truy cập Secret và mã hóa at rest khi cần](https://kubernetes.io/docs/concepts/security/secrets-good-practices/).

## 21. Push-based configuration: deployment đưa giá trị vào service

Với push model, hệ thống triển khai chọn cấu hình cho environment rồi đưa vào process dưới dạng biến môi trường hoặc file. Khi process khởi động, nó đọc một snapshot cấu hình và khởi tạo client, pool hoặc feature theo các giá trị đó. Mô hình này khá thẳng: biết deployment revision nào mang cấu hình nào, dễ kiểm tra và không cần service truy vấn config server cho mỗi giá trị.

Đổi lại, giá trị chỉ được đọc khi startup có thể cần rollout hoặc restart. Nếu nhiều replica được cập nhật lần lượt, trong một khoảng thời gian có thể tồn tại hai revision cấu hình; cần đảm bảo chúng tương thích khi cùng phục vụ traffic. Chỉ tạo một config mới mà quên rollout có nghĩa một số process vẫn dùng giá trị cũ.

Biến môi trường tiện nhưng thường khó reload trong process đang chạy; file mount có thể được nền tảng cập nhật theo quy tắc riêng, còn ứng dụng phải phát hiện và nạp lại đúng cách. Trên Kubernetes, ConfigMap dùng làm environment variable không tự cập nhật trong Pod hiện tại và cần restart Pod. Hãy kiểm tra semantics của nền tảng thay vì suy ra từ tên push.

Sách dùng Spring Boot để minh họa cách đọc cấu hình lúc khởi động: giá trị có thể được lấy qua `@Value` hoặc `ApplicationContext`. Danh sách theo phiên bản sách nêu command-line arguments, `SPRING_APPLICATION_JSON`, JVM system properties, OS environment variables rồi tới file cấu hình; nguồn có ưu tiên cao hơn ghi đè nguồn phía sau. Đây là thứ tự của ví dụ framework trong sách, không phải hợp đồng bất biến cho mọi phiên bản Spring Boot. Tài liệu Spring Boot hiện hành có thứ tự `PropertySource` riêng và đã thay đổi theo phiên bản; khi cấu hình ứng dụng thật, hãy kiểm tra [Externalized Configuration của Spring Boot](https://docs.spring.io/spring-boot/reference/features/external-config.html) đúng phiên bản đang chạy.

## 22. Pull-based configuration: service lấy giá trị từ một nguồn trung tâm

Với pull model, service hoặc agent kết nối một configuration server để lấy cấu hình sau khi deploy. Một nơi tập trung có thể chứa default dùng chung và override theo environment/service; một thay đổi có thể được service lấy lại mà không build lại artifact. Chương 11 của *Microservices Patterns* mô tả ví dụ cấu hình như một dependency runtime của service.

Vì service cần cấu hình trước khi kết nối được tới configuration server, deployment vẫn phải push một nhóm bootstrap tối thiểu như địa chỉ server và thông tin xác thực. Sau đó client có thể lấy cấu hình dành cho service/environment từ nguồn trung tâm. Sách kể các backend có thể là hệ thống quản lý phiên bản, cơ sở dữ liệu SQL/NoSQL, config server chuyên dụng, Vault hoặc AWS Parameter Store.

Figure 11.8 ở p394 làm rõ luồng khởi động: deployment cung cấp URL và credential để service gọi configuration server; server trả cấu hình phù hợp với service. P394 nêu ba lợi ích: gom default/override ở một nơi; có thể giải mã dữ liệu nhạy cảm ở server trước khi trả về; và cập nhật cấu hình động, chẳng hạn bằng polling. Đổi lại, team phải cài đặt/vận hành thêm một server, giữ quyền và key giải mã phù hợp, và quyết định service có tiếp tục chạy bằng cấu hình cache hay không nếu server mất kết nối. Centralization làm thay đổi nơi ta quản lý cấu hình; nó không xóa dependency vận hành hoặc trách nhiệm bảo vệ secret.

Đây là thêm một dependency vận hành: service cần biết địa chỉ, danh tính và credential để bootstrapping tới config server. Nếu config server hoặc network không sẵn sàng, service mới có khởi động được không? Replica đang chạy dùng cache nào? Dữ liệu cache cũ tối đa bao lâu? Nếu không trả lời các câu này, pull model có thể biến một sự cố cấu hình thành outage diện rộng.

Dynamic refresh có thể giảm thời gian áp dụng thay đổi nhưng không an toàn nếu từng field được đổi giữa lúc service đang xử lý request. Cần parse, kiểm tra toàn bộ snapshot, rồi áp dụng nguyên tử hoặc giữ snapshot cũ nếu bản mới không hợp lệ. Việc có thể cập nhật giữa runtime không đồng nghĩa service phải làm vậy; thay đổi cần restart đôi khi dễ dự đoán và khôi phục hơn.

## 23. So sánh push và pull bằng khả năng vận hành

| Câu hỏi | Push: environment/file khi deploy | Pull: config server/runtime fetch |
| --- | --- | --- |
| Khi nào service nhận giá trị? | Thường lúc startup hoặc rollout | Khi fetch và theo lịch refresh đã chọn |
| Nguồn thay đổi ở đâu? | Pipeline/deployment manifest | Config service và policy phân phối |
| Dependency lúc boot? | Nền tảng triển khai và nguồn secret | Thêm config endpoint, identity và bootstrap config |
| Dấu vết version? | Deployment revision thường là điểm quan sát | Cần revision/cache age trên từng service |
| Cách áp dụng thay đổi? | Thường rollout/restart | Có thể reload nếu ứng dụng hỗ trợ an toàn |
| Failure cần xử lý | Replica cũ/mới chạy cùng lúc | Config server down, response stale, refresh lỗi |

Không có model nào mặc nhiên an toàn hơn. Push hợp với hệ muốn cấu hình bất biến theo deployment và dùng rollout làm ranh giới thay đổi. Pull hợp khi cần quản lý tập trung hoặc cập nhật thường xuyên và tổ chức đủ khả năng vận hành cache, revision, freshness, bootstrap và rollback. Có thể kết hợp: inject địa chỉ/credential tối thiểu cho config service khi deploy, rồi pull phần cấu hình còn lại. Không để bootstrap secret phụ thuộc chính config server mà nó phải mở khóa.

## 24. Làm mới cấu hình mà không tạo một trạng thái nửa cũ nửa mới

Một bản config nên có version hoặc revision để service và người trực biết replica nào đang dùng giá trị nào. Trước khi áp dụng, parse toàn bộ, kiểm tra schema và quan hệ giữa các trường. Sau đó thay snapshot cùng lúc, hoặc từ chối snapshot mới và tiếp tục bản cuối cùng nếu chính sách cho phép. Log revision và kết quả refresh, không log secret trong snapshot.

Cần định nghĩa cách xử lý stale config. Một cờ giao diện có thể chấp nhận cache vài phút; endpoint truy cập dữ liệu nhạy cảm có thể phải dừng nếu policy quá cũ. Hành vi này phụ thuộc từng loại config, không nên đặt một timeout chung cho mọi field. Theo dõi tuổi cache, lần refresh cuối, lỗi xác thực và số replica chưa hội tụ.

Rollback cần có version trước đó và hiểu compatibility với code đang chạy. Nếu code mới chỉ hiểu config schema mới, không thể chỉ đổi config quay về cũ. Với secret rotation, phiên bản config trỏ tới credential mới phải được phân phối sao cho client và server cùng chấp nhận trong khoảng chuyển tiếp. Kubernetes ConfigMap qua environment variable cần rollout; file mount có quy tắc cập nhật khác, và ứng dụng vẫn phải reload an toàn.

## 25. Quản lý secret như một vòng đời, không phải một file an toàn

Secret lifecycle bắt đầu từ tạo credential, gắn nó với workload, cấp đúng phạm vi, phân phối, sử dụng, quan sát việc truy cập, thay thế hoặc thu hồi rồi xử lý bản sao cũ. Người trực cần biết secret nào thuộc service nào, ai có quyền đọc, downstream nào sẽ bị ảnh hưởng khi đổi và cách ứng phó nếu nó bị lộ.

Rotation nên có các bước tương thích. Ví dụ, database cho phép đồng thời credential A và B trong một khoảng ngắn; secret manager tạo B; một nhóm replica cập nhật và xác nhận kết nối bằng B; các replica còn lại rollout; hệ thống quan sát không còn request với A; sau đó thu hồi A. Nếu server chỉ chấp nhận một password tại một thời điểm, thứ tự rollout phải được thiết kế để không làm toàn bộ client mất kết nối.

Tạo credential ngắn hạn khi hệ thống hỗ trợ và giới hạn mỗi credential cho đúng workload. Audit việc đọc và thay đổi secret; cảnh báo truy cập bất thường; không ghi giá trị secret vào log, exception, tracing attribute hoặc shell history. [OWASP Secrets Management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) nhấn mạnh lifecycle, quyền truy cập, rotation và theo dõi. Với password người dùng, dùng thư viện hashing mật khẩu thích hợp với salt và thuật toán chậm thích ứng; password cần xác minh chứ không cần giải mã lại. [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) đưa ra hướng dẫn hiện hành, bao gồm Argon2id như một lựa chọn.

## 26. Audit log và log chẩn đoán ghi hai loại sự thật

Log chẩn đoán giúp điều tra lỗi request: service nào gọi, response nào nhận, dependency nào timeout. Audit log phải ghi được hành động có ý nghĩa về bảo mật hoặc nghiệp vụ: principal, actor/delegator, resource, operation, quyết định, thời điểm và request/reference ID. Một log text bình thường có thể bị sampling, xóa sớm hoặc thiếu trường bắt buộc nên không tự thay audit record.

§11.3.6 của *Microservices Patterns* mở đầu bằng việc ghi mỗi hành động người dùng để hỗ trợ khách hàng, chứng minh tuân thủ và phát hiện hoạt động đáng ngờ; ví dụ của sách lưu record trong database table. P408 lần lượt so sánh audit code đặt trong business logic, AOP tự chặn lời gọi method, và event sourcing. Chọn theo loại hành động phải chứng minh: code nghiệp vụ biết object/decision nhưng có nguy cơ bỏ sót nhánh và trộn concern; AOP bắt method đều hơn nhưng có thể thiếu business object/ý nghĩa; event sourcing ghi các thay đổi có event nhưng không tự ghi truy vấn chỉ đọc.



Đồng thời, log không được biến thành bản sao của toàn bộ dữ liệu nhạy cảm. Không ghi password, token, private key hay payload PII không cần thiết. Hạn chế ai có thể đọc và thay đổi audit record; chọn retention theo mục đích; tránh để người bị điều tra có thể sửa log mà không để lại dấu vết. Truyền trace ID hoặc business operation ID giúp đối chiếu nhưng những ID này không phải bằng chứng một mình rằng hành động đã được cho phép.

## 27. Defense in depth kết hợp mạng, host và ứng dụng

Firewall lọc các đường ingress/egress; rule host có thể giới hạn cổng mà process được tiếp cận; network segmentation giới hạn service nào có thể nói chuyện với vùng nào. Mỗi lớp giảm một phần attack surface. Một rule perimeter đúng không sửa được service authorization sai, nhưng segmentation có thể làm khó việc attacker từ một workload đi ngang sang database khác.

Ví dụ trong chương trải từ firewall tại host để giới hạn port, firewall ở perimeter cho truy cập tổng quát, tới application firewall như ModSecurity để nhận diện một số request đáng ngờ. Mạng service có thể được chia theo team sở hữu hoặc độ nhạy dữ liệu; VPC/subnet, peering rule và gateway tạo các ranh giới mà ta có thể kiểm tra và giới hạn. Đây là những cách xếp nhiều lớp kiểm soát, không phải bằng chứng mỗi request đã được xác thực hay phân quyền đúng.

IDS quan sát tín hiệu đáng ngờ và báo động; IPS có thể chặn tự động. Rule heuristic có thể báo nhầm hoặc bỏ sót, nên bắt đầu bằng cách quan sát, kiểm tra false positive/negative rồi mới quyết định mức tự động chặn phù hợp. Central logging giúp phát hiện và phục hồi sau khi sự kiện xảy ra; nó là lớp detect/recover, không thay firewall hay kiểm soát quyền.

Microservice chassis gom framework cho các việc gần với code ứng dụng, như externalized configuration và health check; những chức năng khác có thể được chuẩn hóa trong chassis nhưng phải cân nhắc chi phí framework theo từng ngôn ngữ/platform. §11.4.2 chuyển sang service mesh: thay vì để từng service tự xử lý toàn bộ concern về giao tiếp, một tầng networking nằm ngoài application nhận traffic đi vào và đi ra.

Figure 11.17 ở p411 cho thấy mesh có thể thực hiện circuit breaking, distributed tracing, service discovery, load balancing, rule-based routing và secure communication. Sách mô tả TLS-based IPC giữa service như một cách bảo vệ traffic liên service. Chuyển các việc này xuống infrastructure giúp chassis gọn hơn; application vẫn giữ những việc gắn chặt với business code như cấu hình và health check, đồng thời cần truyền trace context khi tạo span. Mesh cũng thêm proxy hoặc thành phần data plane, cấu hình và một dependency vận hành mới.

TLS bảo vệ một kết nối giữa các peer, nhưng không tự quyết định user có quyền đọc order nào. Nếu triển khai mTLS, certificate có thể xác thực workload ở đầu kia; service vẫn phải kiểm tra user context, delegation và quyền trên resource. Phạm vi bảo vệ cũng tùy implementation: [Linkerd mô tả automatic mTLS cho TCP giữa các workload đã được đưa vào mesh](https://linkerd.io/docs/features/automatic-mtls/), đồng thời lưu ý nguồn không nằm trong mesh có thể vẫn gửi plaintext nếu policy không chặn. [Istio ambient mode](https://istio.io/latest/docs/ambient/overview/) cũng tách rõ chức năng L4 của ztunnel khỏi các policy L7 cần waypoint. Vì vậy, cần xác định traffic nào đi qua data plane và policy nào được áp dụng; chỉ bật mesh chưa chứng minh mọi đường gọi đều đã được bảo vệ.

Ở p411, sách liệt kê Istio, Linkerd và Conduit, rồi nhận xét Linkerd trưởng thành hơn tại thời điểm viết còn Istio và Conduit vẫn đang phát triển. Đây là ảnh chụp lịch sử, không phải xếp hạng hiện tại. Khi chọn một mesh hôm nay, hãy kiểm tra tài liệu và trạng thái dự án đúng phiên bản sẽ dùng.

Ở host, chạy process bằng OS user ít quyền, chỉ bật dịch vụ cần thiết, vá hệ điều hành và dependency thường xuyên, và duy trì cách biết máy nào đang lệch phiên bản. Tự động hóa cập nhật giúp giảm thời gian một máy chưa vá nằm ngoài tầm kiểm soát, nhưng vẫn phải theo dõi kết quả và xử lý máy cập nhật thất bại. Security module như AppArmor hoặc SELinux có thể giới hạn hành vi process theo policy; sách cũng nêu GrSecurity như một lựa chọn đòi hỏi kernel tùy chỉnh. Tên sản phẩm, công cụ quản trị và mức hỗ trợ theo distro có thể thay đổi, nên kiểm tra theo hệ điều hành thực tế. Nếu workload chạy root trên host chưa vá, kiểm tra ở gateway sẽ không sửa được rủi ro đó.

## 28. Con người, quy trình và kiểm chứng thuộc kiến trúc bảo mật

Khi nhân viên rời nhóm hoặc tổ chức, cần thu hồi phiên, account, API key, certificate, quyền kho secret và quyền deploy. Credential của một người không nên bị biến thành credential dùng chung của service. Hãy tính cả social engineering và thử đặt mình vào vị trí một nhân viên bất mãn vừa nghỉ: tài khoản, máy cá nhân còn quyền gì, dữ liệu nào có thể tải hàng loạt, và audit nào giúp biết đã xảy ra gì?

Bảo mật còn nằm trong cách tổ chức công việc. Khi team, quyền sở hữu service hoặc quy trình release đổi mà quyền truy cập và trách nhiệm vận hành không đổi theo, một đường gọi hợp lệ có thể nằm ngoài tầm nhìn của người đang chịu trách nhiệm. Hãy xem sơ đồ tổ chức, người sở hữu dữ liệu, người cấp quyền và kiến trúc service cùng nhau; bỏ qua con người và quan hệ giữa các nhóm có thể làm hỏng cả thiết kế kỹ thuật.

Đừng tự thiết kế thuật toán mã hóa, format token hay giao thức bảo mật. Chọn chuẩn và implementation được duy trì, theo dõi advisory, nâng cấp thư viện và sửa lỗi cấu hình. Công cụ tự động có thể phát hiện một số mẫu lỗi; review bởi người hiểu luồng quyền vẫn cần thiết vì scanner không biết chính sách “Alice chỉ được xem order của Alice” nếu không có yêu cầu đó.

Đưa threat modeling, review quyền, kiểm tra secret và dependency vào quá trình phát triển thay vì đợi cuối release; tích hợp các kiểm tra tự động phù hợp vào CI và xem security finding như việc cần phân loại, không phải kết luận tự động. Sách gợi ý OWASP Top Ten như điểm bắt đầu để developer nhận diện rủi ro web phổ biến; phiên bản hiện hành vẫn là tài liệu nâng cao nhận thức, không thay cho threat model riêng của hệ thống. Công cụ có thể dò một số lỗi phổ biến, nhưng kết quả cần người hiểu ứng dụng diễn giải; các ví dụ scanner trong sách phản ánh thời điểm xuất bản. Kiểm thử xâm nhập độc lập giúp tìm lỗi mà nhóm gần với hệ thống có thể bỏ qua, nhất là thay đổi lớn hoặc ranh giới mới. Phạm vi và thời điểm cần theo rủi ro; không phải mọi release đều cần cùng một cuộc pentest, nhưng một chức năng xuất dữ liệu mới đáng được xem xét kỹ hơn.

“Đưa bảo mật vào quy trình” còn có nghĩa là giúp developer nhận ra rủi ro trước khi viết endpoint mới, không chỉ gửi finding cho họ sau khi release. Chương sách nhắc OWASP Top Ten và OWASP Security Testing Framework để bắt đầu học, kiểm tra web app động bằng công cụ như ZAP, phân tích mã bằng ví dụ Brakeman cho Ruby, và dùng công cụ như Nessus để rà soát lỗ hổng rộng hơn. Đây là ví dụ theo thời điểm xuất bản; chọn công cụ được duy trì cho stack của mình và hiểu phạm vi của nó. DAST, SAST và vulnerability scanning tìm những lớp lỗi khác nhau; chúng không quyết định thay con người nếu một luồng nghiệp vụ cho phép đúng user làm đúng hành động. Pentest của bên ngoài mô phỏng attacker độc lập và hữu ích nhất khi phạm vi mới hoặc tác động lớn; tần suất nên theo risk profile thay vì chạy một bài kiểm thử xâm nhập đầy đủ cho mọi thay đổi nhỏ.

## 29. Ghép các lựa chọn vào MusicCorp

MusicCorp có cửa hàng web, Order Service, Customer Service, catalog công khai và đối tác royalty. Figure 9-4 là trạng thái xuất phát cố ý thiếu bảo vệ: trình duyệt và các client bên ngoài đi vào Website, các service Catalog/Customer/Recommendation/Streaming nằm phía sau perimeter, nhưng traffic đều là HTTP. Hình này cho thấy perimeter một mình không mã hóa dữ liệu, xác minh từng caller hay bảo vệ các hop giữa service. Đây là sơ đồ để nhận diện rủi ro trước khi chọn lớp kiểm soát, không phải thiết kế nên giữ nguyên.

Figure 9-5 trong sách chia HTTP cho phần công khai dễ cache và HTTPS cho trang đăng nhập; dùng client certificate cho đối tác royalty; API key cho feed catalog; còn các service nội bộ ban đầu dùng HTTP, dựa nhiều hơn vào firewall và thiết bị phát hiện/chặn traffic xấu ở perimeter vì vận hành HTTPS nội bộ bị xem là tốn công. Đây là lựa chọn theo threat model và chi phí của ví dụ tại thời điểm xuất bản, không phải mặc định an toàn hiện nay. Với hệ thống mới, nên dùng HTTPS cho toàn website để tránh rủi ro nội dung pha trộn và TLS trên các hop nội bộ; nếu chủ động trì hoãn một lớp, phải ghi rõ rủi ro còn lại và lớp bù đắp. Đối tác cần identity riêng, nhưng mTLS không quyết định cách họ bảo vệ dữ liệu sau khi nhận.

Catalog API có thể cấp API key riêng cho từng consumer để nhận diện client, đặt quota và thu hồi key. Key đó không nên được hiểu là quyền truy cập thông tin thanh toán. Customer Service mã hóa dữ liệu nhạy cảm và chỉ giải mã khi đọc; key nằm ngoài database, còn API từ chối truy xuất hàng loạt để một lần chiếm quyền không dễ lấy toàn bộ khách hàng. Nếu nhu cầu nghiệp vụ cho phép tải hàng loạt, cần bổ sung quyền hoặc xác thực mạnh hơn theo threat model. Đường gọi service vẫn cần identity, TLS và network rules phù hợp với rủi ro.

Tại Shop, mỗi request truyền user context đã xác thực; khi gọi Order, Shop nhận token hẹp dành cho Order, thể hiện delegation cho user nếu kiến trúc dùng token exchange. Order kiểm tra token, object owner, trạng thái và operation. Cấu hình endpoint, timeout và revision được đưa từ pipeline hoặc config server; database credential lấy từ secret manager với scope chỉ cho Customer Service. Khi credential đổi, rollout theo version và thu hồi key cũ sau khi xác nhận.

Không có một công nghệ đơn lẻ nào làm cả hệ thống an toàn. HTTPS không ngăn user lấy order của người khác; mTLS không xác định order thuộc về ai; mã hóa disk không ngăn API trả dữ liệu; gateway không biết mọi luật nghiệp vụ. Mỗi lựa chọn xử lý một phần của đường đi và cần lớp kế tiếp kiểm tra điều mà lớp trước không thể chứng minh.

## 30. Tự kiểm tra: mTLS có cho service quyền thay user không?

Shop gọi Order Service bằng mTLS hợp lệ. Request có order ID của Bob nhưng được Alice khởi tạo. Order Service nên trả dữ liệu chỉ vì chứng thư của Shop hợp lệ không?

**Lời giải:** Không. mTLS chứng minh peer sở hữu private key phù hợp với certificate trong kết nối; nó không chứng minh Alice có quyền xem order của Bob. Order cần xác minh service caller, user context/delegation được truyền đáng tin cậy, audience và scope, rồi kiểm tra order thuộc user nào và hành động có được phép không. Nếu không có thông tin user hoặc delegation đủ để kiểm tra, quyết định an toàn là từ chối hoặc yêu cầu một flow quyền rõ ràng. Nếu đổi order thành đơn của Alice và trạng thái đơn cho phép đọc, cùng danh tính workload có thể được chấp nhận vì điều kiện resource-level đã đổi; mTLS một mình không làm thay đổi kết quả đó.

## 31. Đọc tiếp

- [Giao tiếp service và ranh giới contract](/vi/notes/system-design/service-communication-and-contract-boundaries/) — cách các service truyền request, event và context.
- [API communication](/vi/notes/network/api-communication/) — HTTP và các ranh giới client/server.
- [Ranh giới service và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) — vì sao cấu hình và credential cần thuộc đúng ranh giới sở hữu.
- [Observability, SLO và suy luận sự cố](/vi/notes/system-design/observability-slos-and-incident-reasoning/) — log, trace, metric và audit có mục đích khác nhau.

## 32. Nguồn và phạm vi

- Sam Newman, *Building Microservices*, chương 9 “Security”, physical PDF pp.189–209; p.210 là trang trắng. Đã đối chiếu các mục authentication/authorization, SSO gateway, fine-grained authorization, các cách xác thực service, confused deputy, bảo vệ dữ liệu lưu trữ, key, backup, minimization, phòng thủ nhiều lớp, ví dụ MusicCorp, con người, quy tắc không tự viết crypto, secure development và external verification. Figures 9-1–9-5 được kiểm tra trực quan. Phần đọc thêm của chương gợi ý OWASP Top Ten và *Cryptography Engineering* của Niels Ferguson, Bruce Schneier và Tadayoshi Kohno. Ví dụ sản phẩm và nhận định công cụ trong sách phản ánh thời điểm xuất bản, không phải danh sách khuyến nghị hiện hành.
- Chris Richardson, *Microservices Patterns*, chương 11 “Developing production-ready services”, physical PDF pp.378–412. R0378 đọc pp.378–385 về production attributes, authentication/authorization/auditing và gateway; R0386 đọc pp.386–393 về resource authorization, token flows và externalized config. R0394 đọc p394 Figure 11.8 về pull-based configuration cho W154; observability pp.395–401 thuộc W153. R0402 đọc pp.402–409 về audit log, chassis opening và Figure 11.16; telemetry chi tiết thuộc W153. R0410 đọc pp.410–412: Figure 11.17 mô tả service mesh, TLS-based IPC và ranh giới chassis/mesh; routing theo version ở p412 thuộc W156. P413 mở Chương 12. Password Grant trong Figures 11.4–11.5 được giữ làm ví dụ lịch sử và đối chiếu RFC 9700. Các tên mesh và framework trong sách phản ánh thời điểm xuất bản.
- Brendan Burns, *Designing Distributed Systems*, Chương 5 “Replicated Load-Balanced Services”, PDF vật lý pp.69–72: TLS termination đặt ở Nginx phía edge, request tiếp tục qua HTTP tới Varnish/app trong Hình 5-8 và cấu hình hands-on; sách khuyên certificate cho từng service để triển khai chúng độc lập. W154 dùng ví dụ để giải thích ranh giới của từng TLS hop và vòng đời certificate, không sao chép manifest thời kỳ xuất bản thành hướng dẫn hiện hành.
- [RFC 7617: The 'Basic' HTTP Authentication Scheme](https://www.rfc-editor.org/rfc/rfc7617.html), [RFC 2104: HMAC](https://www.rfc-editor.org/rfc/rfc2104.html), [RFC 9700: OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html), [RFC 10017: OAuth 2.0 for Browser-Based Applications](https://www.rfc-editor.org/rfc/rfc10017.html), [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html), [RFC 8693: OAuth Token Exchange](https://www.rfc-editor.org/rfc/rfc8693.html), [RFC 8705: OAuth mTLS](https://www.rfc-editor.org/rfc/rfc8705.html), [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519.html) và [RFC 8725: JSON Web Token Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725.html) — cách truyền Basic, cơ chế HMAC, phân biệt OAuth/OIDC, hướng dẫn an toàn OAuth, kiến trúc OAuth cho ứng dụng browser cùng ranh giới CSRF/token, delegation/impersonation và certificate-bound token; đã đọc các phần liên quan, không tuyên bố audit toàn bộ chuẩn.
- [OWASP Top 10:2025](https://top10.owasp.org/2025/), [Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html), [Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) và [Key Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html) — Top 10 là tài liệu nâng cao nhận thức về rủi ro web, còn các cheat sheet được dùng để đối chiếu quyền trên resource, quản lý credential, password hashing, lưu trữ mật mã và key lifecycle.
- [Spring Boot Externalized Configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html) — đối chiếu thứ tự property sources hiện hành với danh sách lịch sử trong *Microservices Patterns*; chỉ áp dụng theo phiên bản Spring Boot đang dùng, không suy rộng thành thứ tự cố định.
- [Istio Ambient Mesh Overview](https://istio.io/latest/docs/ambient/overview/) và [Linkerd Automatic mTLS](https://linkerd.io/docs/features/automatic-mtls/) — ví dụ triển khai hiện hành về mTLS và identity workload giữa các pod trong mesh; traffic từ workload ngoài mesh vẫn có thể là plaintext theo mặc định. Đối chiếu tài liệu Linkerd ngày 28/11/2026. Không suy rộng hành vi một implementation thành bảo đảm của mọi mesh.
