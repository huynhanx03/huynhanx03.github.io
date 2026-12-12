---
title: "Session, token, OAuth và identity của caller"
category: "Go"
tags: ["golang", "api", "oauth", "oidc", "session", "security"]
description: "Theo một lần đăng nhập từ trình duyệt qua OAuth/OIDC đến request API; phân biệt session, access token, ID token, claims, refresh và quyền thực tế."
updated: 2026-11-06
translationKey: "go/api-sessions-tokens-and-oauth-boundaries"
---

Một nhân viên mở trang quản lý đơn hàng, đăng nhập bằng tài khoản công ty rồi bấm xem `ord-482`. Trang web gọi API và nhận được dữ liệu. Vài phút sau, nhân viên đổi sang tenant khác, một access token hết hạn, và một refresh token cũ xuất hiện lại sau khi đã được dùng. Mỗi request vẫn cần trả lời cùng một câu hỏi: **server dựa vào bằng chứng nào để biết request đang đại diện cho ai, credential còn được chấp nhận không, và hành động này có được phép không?**

Câu trả lời không nằm trong một chữ “token”. Browser cookie, session của ứng dụng, access token OAuth, ID token OIDC và refresh token có mục đích khác nhau. Ta sẽ lần theo một lần đăng nhập, request đọc đơn và vòng đời token, rồi đổi một điều kiện để thấy vì sao các lớp này phải được giữ riêng.

Bài [xác thực, phân quyền và cách ly tenant](/vi/notes/go/api-authentication-authorization-and-tenants/) tập trung vào quyết định trên operation và object sau khi API đã có principal. Bài này tập trung vào cách một ứng dụng tạo, mang, kiểm tra, làm mới và thu hồi bằng chứng identity. Hai việc nối với nhau, nhưng không thay nhau.

## 1. Bắt đầu từ một request cụ thể

Giả sử nhân viên Linh đăng nhập vào `store.example`, chọn tenant `north`, rồi mở đơn `ord-482`. Ứng dụng dùng một identity provider công ty để đăng nhập. API `orders.internal` cần biết Linh là ai, ứng dụng nào đang gọi, token có được cấp cho API này không, và Linh có thể đọc đúng đơn hàng đó không.

Ta dùng các giá trị cố định để theo dõi:

| Dữ liệu | Giá trị minh họa | Ý nghĩa dự kiến |
| --- | --- | --- |
| Người dùng | `user-17` | Subject do identity provider xác định |
| Ứng dụng web | `store-console` | OAuth client đăng nhập thay mặt người dùng |
| API nhận request | `orders.internal` | Resource server cần bảo vệ |
| Tenant được chọn | `north` | Ngữ cảnh ứng dụng, phải được kiểm tra membership |
| Quyền được cấp | `orders:read` | Scope cho phép gọi nhóm operation đọc đơn |
| Đơn cần đọc | `ord-482` | Object do request chỉ định; chưa chứng minh quyền sở hữu |

Luồng chỉ an toàn nếu từng giá trị có nguồn đáng tin và được dùng đúng mục đích. Chẳng hạn, `tenant=north` do browser gửi lên là yêu cầu chọn tenant, không phải bằng chứng user thuộc tenant đó. Điều này vẫn đúng dù cookie, JWT hay OAuth đều hợp lệ.

## 2. Session giữ trạng thái đăng nhập; token mang một credential

**Session** là quan hệ đăng nhập còn hiệu lực mà ứng dụng có thể dùng qua nhiều request. Cách phổ biến là server tạo một session ID ngẫu nhiên, lưu session state phía server, rồi gửi ID đó cho browser trong cookie. Request tiếp theo mang cookie để server tìm lại session.

**Token** là một credential hoặc một vật mang các claim được issuer phát hành. Có token opaque chỉ có ý nghĩa khi hỏi issuer hoặc tra store; có token tự chứa như JWT. OAuth định nghĩa vai trò và giao thức cấp quyền truy cập, không yêu cầu mọi access token phải là JWT.

Hai từ này mô tả các mặt khác nhau. Session nói về trạng thái đăng nhập của ứng dụng; token nói về credential/representation. Một session cookie cũng là một bearer credential: ai lấy được giá trị cookie có thể thử dùng nó. Ngược lại, một token có thể được lưu phía server làm session handle. Vì vậy, đừng chọn kiến trúc chỉ bằng câu “session hay token”; hãy hỏi state nằm ở đâu, ai gửi credential, API nào chấp nhận nó, và thu hồi bằng cách nào.

## 3. Cookie session và bearer token đi qua request khác nhau

Browser tự đính kèm cookie phù hợp với domain, path, thuộc tính SameSite và chính sách của nó. Điều này tiện cho trang web: JavaScript không phải tự thêm session ID vào từng request. Nhưng vì browser tự gửi cookie, một trang khác có thể dụ browser phát sinh request tới ứng dụng; đó là một phần của bài toán CSRF.

Bearer access token thường được gửi tường minh trong header `Authorization: Bearer ...`. Từ “bearer” có nghĩa là server chấp nhận credential dựa trên việc request trình ra token hợp lệ; người cầm được token có thể dùng nó trong phạm vi token cho phép. Browser không tự gắn Authorization token vào mọi site request như cookie, nhưng ứng dụng vẫn phải bảo vệ nơi lưu token và chống XSS hoặc đánh cắp token.

| Câu hỏi | Session cookie thường dùng cho browser | Bearer access token thường dùng cho API |
| --- | --- | --- |
| Ai gắn credential vào request? | Browser tự gửi cookie theo quy tắc cookie | Client thường thêm Authorization header |
| State ở đâu? | Hay có session record ở server; cũng có biến thể cookie-signed | Có thể tra introspection/store hoặc xác minh token tự chứa |
| Thu hồi một phiên | Có thể xóa/revoke session server-side | Phụ thuộc issuer, resource server và loại token; JWT offline có thể còn được chấp nhận tới `exp` |
| Rủi ro đặc trưng | Cookie tự gửi tạo CSRF surface; cần bảo vệ session fixation | Ai lấy được bearer token có thể dùng; tránh rò rỉ storage/log/URL |

Đây là các cách triển khai thường gặp, không phải định nghĩa bắt buộc của mọi hệ thống. Một browser frontend có thể gọi backend-for-frontend (BFF): browser giữ cookie session, còn BFF giữ access/refresh token phía server. Cách đó giảm việc để OAuth credential trong JavaScript, nhưng thêm một thành phần phải vận hành và kiểm tra.

## 4. Session có vòng đời và cần đổi ID ở ranh giới nhạy cảm

Khi user đăng nhập, server không nên giữ nguyên một session ID do user có thể đã biết từ trước rồi chỉ gắn identity mới vào đó. Nếu kẻ tấn công khiến nạn nhân dùng một ID đã biết, việc nạn nhân đăng nhập có thể biến ID ấy thành phiên đã xác thực. Đây là **session fixation**. Cách phòng vệ là tạo ID mới sau login và sau các bước nâng quyền quan trọng.

Session record có thể chứa subject, thời điểm tạo, lần hoạt động gần nhất, expiry, thiết bị hoặc mức xác thực. Chỉ các field mà ứng dụng thật sự cần mới nên được lưu. Thời gian idle hết hạn và thời hạn tuyệt đối giải quyết hai câu hỏi khác nhau: “phiên bỏ không bao lâu thì hết?” và “dù hoạt động đều, phiên tối đa sống bao lâu?”. Một thao tác nhạy cảm có thể yêu cầu đăng nhập lại hoặc xác thực mạnh hơn.

Cookie có thể đặt `Secure`, `HttpOnly` và `SameSite`; tên tiền tố `__Host-` còn ràng buộc cookie với Secure, `Path=/` và không có `Domain`. Các thuộc tính này giảm một số đường đánh cắp hoặc giả mạo, nhưng không thay kiểm soát XSS, CSRF, expiry, session rotation hay authorization. `HttpOnly` ngăn JavaScript đọc cookie qua DOM; mã XSS vẫn có thể gửi request trong browser đang đăng nhập. `SameSite` là lớp phòng vệ CSRF, không tự chứng minh mọi request thay đổi trạng thái là do user chủ ý.

Cấu hình phù hợp phụ thuộc luồng redirect, domain và thao tác cần cross-site. Chẳng hạn, `SameSite=Lax` và `Strict` không có cùng behavior; `SameSite=None` cần `Secure` ở browser hiện đại. Nếu luồng cần cookie cross-site, phải thiết kế CSRF token hoặc cơ chế ràng buộc request tương ứng, không chỉ mở cookie rộng hơn. [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) trình bày cụ thể các thuộc tính và giới hạn này.

## 5. OAuth trả lời câu hỏi cấp quyền; OIDC bổ sung đăng nhập

**OAuth 2.0** là framework ủy quyền: một client xin quyền truy cập tài nguyên từ resource owner, thường là user, thông qua authorization server. Sau khi cấp quyền, client dùng access token gọi resource server. OAuth tự nó không phải giao thức xác thực user cho ứng dụng.

Điểm khác biệt trở nên rõ khi một ứng dụng bên thứ ba muốn thay người dùng gọi API. Nếu ứng dụng nhận mật khẩu tài khoản chính, nó có thể phải giữ lại credential dùng được để gọi dịch vụ; quyền của nó khi đó gần với quyền toàn tài khoản, và thu hồi riêng ứng dụng trở nên khó. Nếu cần gọi lại về sau, ứng dụng phải giữ hoặc tiếp tục hỏi mật khẩu dùng được; một hash một chiều không thể thay credential cần gửi cho provider. HTTP Basic ghép user ID với mật khẩu rồi mã hóa bằng Base64. Base64 chỉ đổi cách biểu diễn, không mã hóa bí mật; RFC 7617 yêu cầu một kênh bảo mật như TLS để tránh gửi credential dạng rõ trên mạng. TLS bảo vệ đường truyền, nhưng không biến mật khẩu chính thành một quyền có thể giới hạn theo từng ứng dụng.

OAuth đổi credential mà ứng dụng nhận: người dùng xác thực trực tiếp với authorization server, xem các quyền được yêu cầu, rồi cấp một grant cho client. Access token biểu diễn quyền được cấp và có thể giới hạn theo scope; authorization server hoặc provider cũng có thể cho người dùng thu hồi grant riêng mà không phải đổi mật khẩu tài khoản. Sách minh họa bằng kết nối TripAdvisor với Facebook: người dùng đồng ý trên trang của Facebook, TripAdvisor nhận token thay vì mật khẩu, và quyền đã cấp có thể được gỡ trong cài đặt của nhà cung cấp. Đây là ví dụ theo sách năm 2018, không phải mô tả giao diện provider hiện nay. Token vẫn là credential cần giữ bí mật; phạm vi hẹp hơn không tự kiểm tra quyền trên từng object.

**OpenID Connect (OIDC)** thêm một lớp identity trên OAuth. Client yêu cầu scope `openid`; OpenID Provider phát hành ID token chứa các claim phục vụ việc client xác nhận kết quả xác thực. Vì vậy, OIDC phù hợp khi ứng dụng cần đăng nhập bằng một identity provider.

Hai token dễ bị dùng lẫn:

| Credential | Người phát hành / người nhận dự kiến | Dùng để làm gì? |
| --- | --- | --- |
| ID token | OpenID Provider → OIDC client | Cho client biết kết quả authentication và identity claims đã được xác minh theo OIDC |
| Access token | Authorization server → client, trình tới resource server | Xin quyền truy cập API/resource trong phạm vi được cấp |
| Refresh token | Authorization server → client | Xin access token mới; thường chỉ gửi tới token endpoint của authorization server |
| Session cookie của ứng dụng | Ứng dụng → browser → chính ứng dụng | Duy trì session đăng nhập cục bộ của ứng dụng |

Một ứng dụng không nên lấy ID token rồi gửi nó như access token tới API chỉ vì cả hai đều có thể là JWT. Chúng có audience và mục đích khác nhau. Tương tự, ID token từ identity provider không tự chứng minh ứng dụng đã cấp quyền cho `orders.internal`.

## 6. Các actor trong OAuth/OIDC có trách nhiệm riêng

Hãy gắn mỗi tên vào một hành động cụ thể:

- **Resource owner:** người hoặc hệ thống có quyền cấp quyền truy cập tài nguyên.
- **Client:** ứng dụng thay mặt resource owner hoặc dùng quyền riêng của nó. `store-console` là client trong ví dụ.
- **Authorization server:** xác thực user, lấy quyết định đồng ý/chính sách và cấp token theo grant.
- **OpenID Provider:** authorization server cung cấp chức năng identity theo OIDC.
- **Resource server:** API nhận access token và phục vụ resource; `orders.internal` là ví dụ.
- **Redirect URI:** điểm callback đã đăng ký nơi authorization server gửi kết quả về client.

Một client **confidential** có thể giữ secret trong môi trường server được bảo vệ; một client **public** như SPA hoặc ứng dụng mobile không thể giữ secret cố định an toàn trong binary hay browser. Client ID nhận diện ứng dụng nhưng không phải secret. Nếu client public bị ép nhúng client secret, người dùng có thể trích nó ra.

Với quyền service-to-service không có user đăng nhập, OAuth client credentials có thể phù hợp. Nhưng đó là identity của workload/client; không nên giả vờ có một end user. [Bài authn/authz và tenant](/vi/notes/go/api-authentication-authorization-and-tenants/) giải thích cách phân biệt client, end user và principal trong request.

## 7. Authorization Code và PKCE: theo dấu redirect an toàn hơn

Một web app cần đăng nhập user qua provider. Luồng hiện đại thường dùng Authorization Code, kèm PKCE. Mỗi bước trả lời một rủi ro cụ thể:

1. Ứng dụng tạo `state` ngẫu nhiên, gắn với browser session đang chờ; tạo PKCE `code_verifier` ngẫu nhiên và gửi `code_challenge` dẫn xuất từ verifier.
2. Browser được chuyển tới authorization endpoint trên HTTPS với `client_id`, redirect URI đã đăng ký, `response_type=code`, scope gồm `openid` nếu cần OIDC, `state`, `code_challenge` và method. PKCE là bắt buộc với public client theo RFC 9700; với confidential client, RFC này khuyến nghị dùng PKCE.
3. Provider xác thực user, hiện consent nếu cần, rồi redirect về đúng callback đã đăng ký kèm authorization code và `state`.
4. Client kiểm tra state khớp với giao dịch đang chờ, rồi gửi code cùng `code_verifier` tới token endpoint qua back-channel HTTPS.
5. Authorization server kiểm tra code còn hạn/chưa dùng, client/redirect tương ứng và verifier khớp challenge; sau đó mới phát access token, có thể cả refresh token và ID token.
6. Client xác minh ID token nếu đang dùng OIDC, tạo session cục bộ phù hợp, rồi gọi API bằng access token đúng resource.

`state` phải ngẫu nhiên, dùng một lần, có hạn ngắn và được ràng buộc an toàn với browser transaction; nó giúp client phát hiện callback không bắt nguồn từ luồng vừa khởi tạo. PKCE ràng buộc việc đổi code với client đã khởi tạo giao dịch, nhờ vậy kẻ chặn được authorization code không đổi nó nếu thiếu verifier. Với OIDC, `nonce` là một giá trị khác dùng để ràng buộc ID token với yêu cầu đăng nhập, khi được dùng theo OIDC. Không gộp ba giá trị này thành một “mã bảo mật” duy nhất.

Authorization code ngắn hạn và chỉ dùng một lần. Redirect URI cần khớp đăng ký chính xác theo quy tắc provider; wildcard rộng làm attacker có thể chuyển code tới điểm đến khác. Giữ code ở front channel càng ít càng tốt, tránh ghi URL callback vào log/analytics, và không chuyển code/access token qua redirect không được kiểm soát.

## 8. OAuth không biến consent thành quyền vô hạn

User có thể đồng ý cho `store-console` quyền đọc thông tin cơ bản và đơn hàng, nhưng không đồng ý quyền hoàn tiền. Authorization server cấp token theo tập quyền được chấp thuận; application và API phải giới hạn thao tác theo grant đó.

Scope là chuỗi tên quyền có nghĩa do hệ thống định nghĩa. Ví dụ `orders:read` có thể mở operation đọc; `orders:cancel` mở operation hủy. Scope giúp thu hẹp quyền client được cấp, nhưng không thay việc kiểm tra record cụ thể, tenant, quan hệ và trạng thái nghiệp vụ. Một user có scope `orders:read` vẫn chưa chứng minh được họ là thành viên tenant `north` hay có quyền xem `ord-482`.

Cấp scope quá rộng làm thiệt hại khi token bị lộ lớn hơn. Chia quá chi tiết lại khiến consent, cấu hình và vận hành khó hiểu. Hãy thiết kế quyền theo hành vi/data thật sự nhạy cảm và kiểm tra implementation có áp dụng chúng không. Bài W077 phân tích cách scope nối với authorization ở operation và object.

Trang consent là một phần của ranh giới bảo mật: người dùng cần nhận ra ứng dụng nào đang xin quyền, dữ liệu hoặc hành động nào được cấp, và có cách thu hồi sau đó. Tên và danh tính ứng dụng không nên khiến người dùng tưởng client bên thứ ba là sản phẩm chính thức của provider; sách nhắc sự cố một ứng dụng giả tên “Google Docs” trong năm 2017 để minh họa rủi ro này. Thông báo cho người dùng khi một grant mới được cấp giúp họ phát hiện kết nối ngoài ý muốn. Nút “Cho phép” không chứng minh ứng dụng bên thứ ba đáng tin. Phần Facebook trong sách kể các tranh cãi giai đoạn 2016–2018: dù người dùng đã cấp quyền, nền tảng vẫn phải giám sát ứng dụng và có thể tắt hoặc giới hạn ứng dụng vi phạm chính sách. Ví dụ và giao diện trong sách phản ánh bối cảnh năm 2018.

Authorization endpoint cũng cần chống clickjacking. Sách đề xuất `X-Frame-Options` để ngăn trang cấp quyền bị nhúng vào iframe lạ; [RFC 9700 §4.16](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.16) hiện yêu cầu dùng Content Security Policy trên authorization endpoint và các trang đăng nhập/liên quan để chặn origin không được phép. Directive `frame-ancestors` của CSP kiểm soát trang nào được phép nhúng tài nguyên. Đây là cấu hình phía provider, không phải thứ client sửa bằng cách thêm header vào request.

## 9. Claim chỉ đáng tin trong issuer và ngữ cảnh đã kiểm tra

**Claim** là một phát biểu về subject hoặc token, chẳng hạn ai phát hành (`iss`), subject nào (`sub`), token dành cho ai (`aud`), scope nào, thời điểm phát hành (`iat`) và lúc hết hạn (`exp`). Claim không tự nói ai đã xác minh nó hay nó được cấp cho API hiện tại chưa; điều đó đến từ việc server xác minh credential theo issuer và loại token.

Trong OIDC, cặp issuer và subject là cơ sở nhận diện ổn định hơn email hiển thị. Email có thể đổi, chưa xác minh, hoặc được cấp lại cho người khác tùy provider. `sub` thường chỉ có nghĩa bên trong namespace issuer; không nên ghép hai user từ hai issuer chỉ vì email giống nhau.

Một claim `tenant=north` chỉ có thể được dùng nếu issuer có quyền xác nhận membership ấy, claim được phát hành cho đúng audience và policy của ứng dụng coi nó là nguồn chuẩn. Nếu tenant là lựa chọn của user trong chính ứng dụng, server cần xác minh quyền chọn rồi mới dựng principal với tenant đó.

## 10. Giải mã JWT không phải xác minh JWT

Với JWT có chữ ký theo dạng JWS thường gặp, header và payload được biểu diễn bằng Base64URL, nên đọc được không đồng nghĩa nội dung đã được xác minh. Kẻ tấn công có thể tự tạo một JWT với `sub=user-17`, `scope=admin` và `exp` ở tương lai. Chỉ sau khi server xác minh chữ ký bằng key tin cậy và kiểm tra điều kiện dành cho API này, các claim được phép mới trở thành đầu vào đáng tin.

Với JWT access token, validator cần dùng cấu hình issuer/key tin cậy, giới hạn thuật toán được chấp nhận, kiểm tra chữ ký, issuer, audience, thời hạn và các claim bắt buộc theo profile token đã chọn. Theo profile RFC 9068, token phải được ký, `typ` khai báo `at+jwt`, và profile quy định các claim như `iss`, `exp`, `aud`, `sub`, `client_id`, `iat` và `jti`. Cần phân biệt loại token; ID token có audience client, còn access token phải hướng tới resource server. Không lấy thuật toán từ header tùy ý rồi tin mọi cấu hình do token đề xuất.

Không phải access token nào cũng là JWT. Token opaque có thể được kiểm tra qua **introspection** tại authorization server, nơi trả về trạng thái active và metadata được phép chia sẻ. Cách này hỗ trợ trạng thái trung tâm nhưng tạo thêm phụ thuộc mạng và latency; cache kết quả làm giảm tải nhưng cũng làm chậm hiệu lực thu hồi. JWT cho phép resource server xác minh cục bộ nhưng thường khó thu hồi tức thời nếu API không hỏi trạng thái trung tâm hoặc dùng denylist.

Dù dạng nào, token phải được xác minh ở resource server trước khi tạo principal. Các bước và lỗi ở ranh giới API đã có trong [bài authn/authz](/vi/notes/go/api-authentication-authorization-and-tenants/); bài này tập trung vào issuer lifecycle và sự khác biệt giữa các token.

## 11. Access token, ID token và refresh token có audience khác nhau

Giả sử provider ký một JWT. Ba token có thể cùng format nhưng không vì thế mà cùng loại credential:

| Token | Ví dụ audience | Nơi dùng | Khi nhận được, bước quan trọng |
| --- | --- | --- | --- |
| ID token | `store-console` | Client OIDC hoàn tất login | Xác minh issuer, chữ ký, audience là client, thời hạn, nonce khi có |
| Access token | `orders.internal` | API resource server | Xác minh token dành cho API này, scope/claim và thời hạn theo issuer |
| Refresh token | Authorization server/token endpoint | Client đổi lấy access token mới | Bảo vệ và gửi đúng token endpoint; không đưa cho resource server |

Nếu API chấp nhận ID token chỉ vì chữ ký provider hợp lệ, API có thể nhận credential được cấp cho client khác hoặc có mục đích khác. Nếu client dùng access token làm bằng chứng login mà không kiểm tra semantics OIDC, ứng dụng có thể nhầm quyền gọi API với identity của user. Mỗi nơi nhận token phải biết loại token nào nó đang chấp nhận.

## 12. Hết hạn giới hạn thời gian chấp nhận; nó không xóa mọi state

Access token thường có `exp`. Sau thời điểm ấy, resource server từ chối token theo policy. `exp` là giới hạn chấp nhận của token; nó không tự xóa session browser, thu hồi authorization grant, kết thúc session của identity provider hay thu hồi refresh token.

Cần phân biệt ít nhất bốn đồng hồ:

1. Thời hạn access token ở resource server.
2. Thời hạn refresh token hoặc authorization grant ở authorization server.
3. Session cục bộ của application/browser.
4. Session login của identity provider.

User bấm logout ở một ứng dụng có thể chỉ kết thúc session cục bộ. Nếu product muốn đăng xuất khỏi provider hoặc revoke grant, cần gọi đúng cơ chế và xử lý kết quả; không suy ra mọi nơi đã logout từ một cookie bị xóa.

Với JWT, validator phải so thời gian theo clock policy thích hợp; clock lệch có thể làm token có vẻ chưa có hiệu lực hoặc đã hết hạn. Chỉ cho phép clock skew nhỏ, có lý do và thống nhất. Không kéo dài thời hạn vô hạn để che lỗi refresh.

## 13. Refresh token là credential mạnh hơn một lần gọi API

Khi access token hết hạn, client không nên hỏi user nhập lại mật khẩu mỗi vài phút. Refresh token cho phép client xin access token mới trong giới hạn grant. Vì có thể tạo credential dùng tiếp, refresh token thường có giá trị dài hạn và cần bảo vệ chặt hơn access token ngắn hạn.

Refresh token chỉ gửi tới authorization server, qua TLS, trong giao thức token endpoint. API resource server không cần refresh token để đọc đơn. Nếu access token bị lộ, kẻ cầm thường bị giới hạn bởi audience, scope và expiry; nếu refresh token bị lộ, attacker có thể xin token mới nhiều lần tới khi phát hiện hoặc thu hồi.

Client phải quản lý refresh đồng bộ. Nếu hai request cùng thấy access token hết hạn rồi đồng thời dùng một refresh token one-time, lần đầu có thể xoay sang token mới; lần hai dùng token cũ bị coi là replay. Một mutex/singleflight theo phiên hoặc một hàng đợi refresh có thể khiến các request cùng chờ một kết quả thay vì tranh nhau dùng credential.

## 14. Rotation giúp phát hiện refresh token bị dùng lại

Với refresh-token rotation, client đổi `R1` lấy access token mới và `R2`; authorization server đánh dấu `R1` đã dùng. Lần sau, client phải dùng `R2`. Nếu attacker lấy bản sao `R1` rồi dùng sau khi đã xoay, server thấy một refresh token cũ xuất hiện lại. Vì server không thể biết chắc ai là chủ thể hợp lệ, provider có thể vô hiệu hóa token đang hoạt động trong cùng grant hoặc yêu cầu đăng nhập lại.

Rotation giúp phát hiện một số tình huống replay; nó không làm credential không thể bị đánh cắp và không bảo đảm kẻ tấn công luôn bị chặn trước khi dùng. Một số nhà cung cấp hỗ trợ ràng buộc token vào client/key (*sender-constrained token*) thay vì chỉ dựa rotation. RFC 9700 yêu cầu public client có cơ chế phát hiện replay cho refresh token, như sender-constraining hoặc rotation; cách triển khai cụ thể còn phụ thuộc provider.

| Sự kiện | Trạng thái trước | Thay đổi | Kết quả cần xử lý |
| --- | --- | --- | --- |
| Đổi lần đầu | `R1` còn active | Provider cấp access token mới và `R2`, đánh dấu `R1` đã dùng | Client thay thế bền vững `R1` bằng `R2` |
| Dùng lại `R1` | `R1` đã dùng; `R2` active | Provider phát hiện replay theo family/grant policy | Có thể thu hồi family, ghi nhận sự cố và yêu cầu login lại |
| Response đổi token bị mất | Client chưa biết provider đã xoay hay chưa | Lần retry có thể gửi lại `R1` đã bị tiêu thụ | Không retry mù; áp dụng grace/recovery đúng contract provider hoặc re-authenticate |

Cập nhật token ở client phải được lưu an toàn và theo thứ tự hợp lý. Nếu xoay token thành công nhưng client crash trước khi lưu `R2`, session có thể phải đăng nhập lại. Nếu lưu `R2` trước khi xác nhận response thành công, client có thể giữ credential chưa hợp lệ. Đây là một trạng thái phân tán giữa client và authorization server, không chỉ là phép gán biến.

## 15. Thu hồi token, grant và session là các thao tác khác nhau

**Revocation** gửi một yêu cầu tới authorization server để vô hiệu credential/token theo cơ chế của provider. RFC 7009 định nghĩa endpoint revocation cho OAuth token. Server thường trả phản hồi thành công ngay cả khi token gửi lên không tồn tại hoặc đã bị revoke, tránh tiết lộ trạng thái token.

Nhưng resource server đang xác minh JWT offline có thể tiếp tục chấp nhận token cũ tới khi hết hạn nếu nó chưa nhận được trạng thái revoke. Một API dùng introspection hoặc denylist có thể thấy thay đổi sớm hơn nhưng phải quản lý tính nhất quán/cache. Việc revoke refresh token không nhất thiết xóa session cookie ở ứng dụng; việc xóa cookie cục bộ cũng không đảm bảo authorization server đã revoke grant.

Logout nên xác định rõ lớp nào kết thúc:

- Xóa/revoke session cục bộ ứng dụng và xóa cookie browser.
- Thu hồi refresh token hoặc authorization grant ở provider khi cần.
- Xử lý access token còn hạn theo mức rủi ro, thời lượng và khả năng resource server kiểm tra trạng thái.
- Nếu cần đăng xuất khỏi identity provider, dùng luồng logout phù hợp; đây là hành vi riêng và có thể ảnh hưởng những ứng dụng dùng chung provider.

Một giao diện quản lý kết nối có thể liệt kê từng ứng dụng, thông tin nhận diện, các quyền đã cấp và thời điểm cấp, rồi cho người dùng thu hồi riêng từng grant. Đây là ý trong hình minh họa Twitter của sách; tên ứng dụng, quyền và giao diện cụ thể đã thay đổi theo provider. API cũng có thể cung cấp thao tác revoke để client thực hiện khi người dùng ngắt kết nối. [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009.html) định nghĩa yêu cầu revoke và trả `200` cả khi token không hợp lệ; trạng thái revoke có thể truyền tới các máy chủ với độ trễ. Vì vậy, giao diện không nên hứa rằng mọi access token đã phát hành lập tức bị từ chối ở mọi resource server.

Một giao diện “đăng xuất khỏi mọi thiết bị” thường cần danh sách session/authorization và hành động revoke theo từng mục. Việc kết thúc session cục bộ, gỡ grant OAuth và chấm dứt phiên ở identity provider vẫn là các thao tác khác nhau.

## 16. Cất credential ở đâu phụ thuộc client, không theo tên token

Token xuất hiện trong URL dễ lộ qua browser history, referrer, access log, proxy log và analytics. Không đưa bearer token vào query string. Không ghi access/refresh token, cookie session hoặc authorization code vào log; nếu cần correlation, log ID không bí mật và đã được thiết kế riêng.

Trong browser, `localStorage` và `sessionStorage` truy cập được từ JavaScript cùng origin; một lỗi XSS có thể đọc token ở đó. `HttpOnly` cookie giảm việc script trích cookie, nhưng không ngăn XSS phát request bằng session đang có. BFF giữ OAuth token ở server, đưa browser một session cookie; điều này đổi rủi ro và thêm service, không xóa nhu cầu CSRF/XSS defense.

Ở mobile app hoặc CLI public client, dùng authorization code + PKCE, secure OS storage nếu lưu refresh token, và không nhúng client secret có thể trích ra. Service confidential lưu credential trong secret manager hoặc hệ thống tương đương, giới hạn người đọc và có quy trình rotate. HTTPS bảo vệ khi truyền; nó không sửa storage yếu hay log rò rỉ.

## 17. Không tự thiết kế protocol hoặc “JWT đơn giản”

Một endpoint tự viết kiểu `/login` trả JWT rồi tự đặt quy tắc refresh có thể trông gọn trong demo. Nhưng nó phải giải quyết mật mã, key rotation, replay, audience, client types, redirect, consent, revocation, password reset, recovery, session federation, clock, abuse, monitoring và interoperability. Một lỗi ở semantics token có thể rất khó thay sau khi nhiều client đã phụ thuộc.

Dùng thư viện và provider được duy trì, đã triển khai chuẩn phù hợp; không tự phát minh thuật toán, format claim hay flow redirect. Hãy xác minh thư viện hiện hỗ trợ PKCE/OIDC, kiểm tra issuer/audience/nonce theo đúng profile, cách nó cache key và xử lý key rotation, và cách cập nhật bảo mật. Dùng managed identity provider cũng không tự làm integration an toàn: redirect URI, scope, token recipient, storage và authorization vẫn là trách nhiệm của ứng dụng.

Implicit grant và Resource Owner Password Credentials (ROPC) là các flow lịch sử không nên được chọn cho ứng dụng mới. RFC 9700 yêu cầu không dùng ROPC và cập nhật hướng dẫn bảo mật OAuth. Chọn Authorization Code + PKCE cho client interactive theo hỗ trợ của provider; chọn client credentials cho workload phù hợp; không dùng tên flow cũ vì ví dụ trong sách từng trình bày như lựa chọn thông thường.

## 18. Ranh giới xử lý trong backend Go

Một backend Go có thể tách protocol adapter khỏi nghiệp vụ:

1. Middleware/session adapter đọc cookie hoặc bearer credential theo endpoint.
2. Adapter xác minh session/token bằng cơ chế đã cấu hình cho issuer và audience.
3. Từ claim đã tin cậy, adapter tạo principal plain data cho request.
4. Handler truyền principal và tham số request vào use case.
5. Use case kiểm tra quyền operation, tenant, object, dữ liệu và trạng thái trước side effect.
6. HTTP adapter chuyển kết quả thành status/body; log không chứa bí mật.

```go
type Principal struct {
    SubjectID string
    ClientID  string
    TenantID  string
    Scopes    []string
}
```

`Principal` chỉ giữ dữ liệu đã được xác minh, không có method gọi issuer hay tự cấp quyền. Token validator/session store thuộc adapter/service tương ứng; chính sách quyền thuộc use case. Middleware không nên chỉ decode JWT rồi tạo principal, và entity/DTO không nên tự gọi authorization service. Khi use case cần gọi database hoặc service khác, truyền `context.Context` tường minh ở tham số đầu; đừng giữ context trong service struct hay dùng nó để giấu tham số tùy chọn. Cách tổ chức quyền trên object nằm ở [bài xác thực, phân quyền và tenant](/vi/notes/go/api-authentication-authorization-and-tenants/); lỗi và response HTTP nằm ở [bài error contract cho API](/vi/notes/go/api-errors-and-problem-details/).

HTTP boundary cũng cần phân biệt credential không hợp lệ với principal đã được xác thực nhưng thiếu quyền. RFC 9110 yêu cầu response `401 Unauthorized` có challenge `WWW-Authenticate`; RFC 6750 định nghĩa các lỗi bearer như `invalid_token` và `insufficient_scope`. Chi tiết mapping, bao gồm khi nào dùng `403` hoặc che giấu object bằng `404`, thuộc hai bài vừa dẫn chứ không nằm trong OAuth token lifecycle.

Phải phân loại credential theo endpoint. Browser route có thể nhận session cookie; API dành cho service có thể nhận access token audience `orders.internal`. Nếu một endpoint chấp nhận cả hai, phải nói rõ cách xác định principal, CSRF protection của cookie path, audience và client policy. “Token hợp lệ” là quá mơ hồ để làm hợp đồng middleware.

## 19. Theo dấu một request qua login đến API

Giả sử Linh mở trang vào lúc 10:00 UTC. Ứng dụng dùng OIDC authorization code + PKCE. Bảng này là một trace giả định để thấy mỗi actor giữ state nào:

| Thời điểm | Actor | Trạng thái/hành động | Kết quả |
| --- | --- | --- | --- |
| 10:00:00 | `store-console` | Tạo `state=S9`, `nonce=N4`, verifier `V7`, challenge từ `V7`; lưu giao dịch vào session login tạm | Browser được redirect sang provider |
| 10:00:03 | Identity provider | Xác thực Linh và trả code `C2`, `state=S9` về redirect URI đã đăng ký | Browser quay về callback |
| 10:00:04 | `store-console` | So `S9` với giao dịch đang chờ; đổi `C2` + `V7` ở token endpoint | Provider kiểm code, challenge và client, rồi phát token |
| 10:00:05 | OIDC client | Xác minh ID token: issuer, chữ ký, `aud=store-console`, `exp`, `nonce=N4` | Client biết identity subject `user-17` theo OIDC |
| 10:00:06 | Ứng dụng | Tạo session ID mới, gắn với Linh và thời hạn; đặt cookie bảo vệ | Browser nhận session cookie mới |
| 10:02:10 | Browser → API/BFF | Request mở `ord-482`, kèm session cookie hoặc access token đúng API | API xác minh credential, tạo principal |
| 10:02:11 | Use case | Kiểm `orders:read`, tenant membership và quyền đọc `ord-482` | Chỉ trả đơn nếu mọi policy liên quan đều cho phép |

**Giả định:** provider là issuer tin cậy, TLS và callback được cấu hình đúng, scope yêu cầu được đồng ý, đồng hồ có sai lệch nhỏ, và application kiểm membership tenant từ nguồn có thẩm quyền. Token minh họa không phải dữ liệu được phát hành thật; trace được suy luận theo giao thức, không chạy với provider.

Nếu API nhận trực tiếp access token, token phải dành cho audience `orders.internal`; ID token có audience `store-console` không thay thế nó. Nếu BFF nhận session cookie, BFF tra session rồi mới dùng access token phía server. Hai đường này cho cùng mục tiêu sản phẩm nhưng khác credential trên mỗi hop.

## 20. Đổi điều kiện: refresh token bị dùng lại

Lúc 10:30 access token hết hạn. Client gửi refresh token `R1`, provider trả access token mới và `R2`; `R1` bị đánh dấu đã tiêu thụ. Lúc 10:31, một attacker dùng bản sao `R1` đã lấy từ thiết bị. Provider phát hiện replay theo token family.

Kết quả an toàn không phải là client cứ thử `R1` lần nữa cho đến khi thành công. Provider có thể thu hồi các refresh token đang hoạt động trong grant đó. Ứng dụng nhận lỗi refresh, xóa session/token local theo policy, yêu cầu xác thực lại và ghi security event không chứa token. Nếu client có nhiều request refresh đồng thời, nó cần gộp chúng để không tự tạo false replay. Nếu response của lần refresh hợp lệ đã bị mất trên mạng, client không thể tự biết provider đã xoay thành công hay chưa; phải theo recovery contract của provider, không giả định retry là an toàn.

**Output của ví dụ:** một access token cũ vẫn có thể được API chấp nhận tới `exp` nếu API chỉ kiểm JWT offline và không có denylist/introspection. Vì vậy, phát hiện refresh replay và chặn mọi access token đã phát hành là hai bảo đảm khác nhau. Giảm lifetime access token, dùng introspection/cache ngắn hoặc cơ chế revoke phù hợp với độ nhạy dữ liệu; mỗi phương án có chi phí latency, phụ thuộc và khả năng thu hồi riêng.

## 21. Câu hỏi tự kiểm tra: JWT giải mã được đã chứng minh điều gì?

Một request gửi JWT có payload đọc được:

```json
{
  "iss": "https://id.example",
  "sub": "user-17",
  "aud": "store-console",
  "scope": "orders:read",
  "exp": 1793527500
}
```

API `orders.internal` có nên trả `ord-482` ngay không?

**Chưa.** Giải mã chỉ cho thấy các byte biểu diễn những claim ấy; chưa chứng minh chữ ký hợp lệ, issuer đáng tin, token còn hạn theo clock policy, hay token dành cho API này. `aud` ở đây là `store-console`, nên token có vẻ là credential phía client chứ không phải access token dành cho `orders.internal`. `scope` cũng chỉ giới hạn operation; nó không chứng minh Linh thuộc tenant của đơn hay được quyền đọc object.

API cần nhận đúng loại access token, xác minh chữ ký/issuer/audience/thời hạn theo cấu hình, rồi mới xây principal. Sau đó use case kiểm scope, tenant, quan hệ với object và trạng thái. Nếu request dùng cookie session, server tra session đã xác thực và vẫn làm authorization tương tự. Mỗi lớp thêm một bằng chứng; không lớp nào tự thay lớp sau.

## 22. Tóm tắt mô hình để dùng khi thiết kế

Khi có một request cần đăng nhập, hãy trả lời tuần tự:

1. Client nào gửi request, và credential đi qua cookie, bearer header hay giao thức khác?
2. Credential là session handle, access token, ID token hay refresh token? Nó được cấp bởi ai và gửi tới ai?
3. Server xác minh nó theo state/issuer/key/audience/thời hạn và profile nào?
4. Claim nào có nghĩa trong ngữ cảnh này; claim nào chỉ là dữ liệu hiển thị hoặc do client tự gửi?
5. Session, access token, refresh token, grant và identity-provider session hết hạn hoặc bị thu hồi riêng ra sao?
6. Sau khi tạo principal, use case kiểm permission, tenant, object và business state như thế nào?
7. Nếu token bị lộ, refresh response mất hoặc logout một phần, hệ thống biết gì và request nào vẫn có thể được chấp nhận?

OAuth/OIDC giúp chuẩn hóa trao đổi giữa client, provider và API; chúng không thay quyết định thiết kế của ứng dụng. Session cookie giúp browser duy trì đăng nhập; nó không chứng minh quyền với mọi object. JWT giúp mang claim có thể xác minh; nó không tự nói claim đáng tin trong audience nào. Khi giữ đúng những ranh giới đó, backend có thể giải thích vì sao một request được chấp nhận và cách thu hồi quyền khi điều kiện đổi.

## Nguồn và phạm vi đọc

Nội dung OAuth lifecycle tổng hợp từ *Designing Web APIs* (ấn bản đầu, 2018), Chương 3, PDF trang 42–55 về quyền ủy quyền, scope, hết hạn, refresh, danh sách grant, thu hồi và thực hành bảo mật; cùng *The Design of Web APIs, Second Edition*, Chương 3, PDF trang 42–55 về OAuth, tạo token, scope, validation, expiry, refresh, revoke và thực hành bảo mật. Phần session/cookie được bổ sung bằng các hướng dẫn session OWASP; các flow và validation đã được đối chiếu với RFC 6749, RFC 6750, RFC 7009, RFC 7636, RFC 7662, RFC 9068, RFC 9700 và OpenID Connect Core. Khuyến nghị chống nhúng trang authorization được đối chiếu thêm với [CSP Level 3](https://www.w3.org/TR/CSP/#frame-ancestors). Đây là đối chiếu theo đúng chủ đề nêu trong bài, không phải kiểm toán toàn bộ các chuẩn hoặc thư viện.

- [RFC 6749 — OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749.html)
- [RFC 7617 — The “Basic” HTTP Authentication Scheme](https://www.rfc-editor.org/rfc/rfc7617.html)
- [RFC 6750 — OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 7009 — OAuth 2.0 Token Revocation](https://www.rfc-editor.org/rfc/rfc7009.html)
- [RFC 7636 — Proof Key for Code Exchange (PKCE)](https://www.rfc-editor.org/rfc/rfc7636.html)
- [RFC 7662 — OAuth 2.0 Token Introspection](https://www.rfc-editor.org/rfc/rfc7662.html)
- [RFC 9068 — JWT Profile for OAuth 2.0 Access Tokens](https://www.rfc-editor.org/rfc/rfc9068.html)
- [RFC 9700 — Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700.html)
- [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP API2:2023 — Broken Authentication](https://owasp.org/API-Security/editions/2023/en/0xa2-broken-authentication/)
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts)
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html)
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)

Token issuance and browser session mechanics are separated here from per-object authorization in W077. Webhook signature/replay verification remains W089. Do not infer that reading this article alone configures a secure provider or validates a particular Go library.
