---
title: "802.1X, EAP-TLS và MACsec: xác thực và bảo vệ link"
category: "Network"
tags: ["network", "802.1x", "eap", "authentication"]
description: "Theo luồng 802.1X/EAP-TLS 1.3 và hiểu khi nào MACsec bảo vệ frame trên link."
sources:
  - title: "Extensible Authentication Protocol (RFC 3748)"
    url: "https://www.rfc-editor.org/rfc/rfc3748.html"
  - title: "RADIUS Support for EAP (RFC 3579)"
    url: "https://www.rfc-editor.org/rfc/rfc3579.html"
  - title: "EAP-TLS 1.3 (RFC 9190)"
    url: "https://www.rfc-editor.org/rfc/rfc9190.html"
  - title: "TLS-Based EAP Types for Use with TLS 1.3 (RFC 9427)"
    url: "https://www.rfc-editor.org/rfc/rfc9427.html"
  - title: "EAP Key Management Framework (RFC 5247)"
    url: "https://www.rfc-editor.org/rfc/rfc5247.html"
  - title: "Port-Based Network Access Control (IEEE 802.1X)"
    url: "https://1.ieee802.org/security/802-1x/"
  - title: "MAC Security (IEEE 802.1AE)"
    url: "https://1.ieee802.org/security/802-1ae/"
updated: 2026-10-29
translationKey: "network/eap-8021x-access-control"
---

802.1X kiểm soát quyền truy cập port Ethernet hoặc Wi-Fi trước khi thiết bị được vào mạng bình thường. Hãy phân biệt ba vai trò: **supplicant** chạy trên thiết bị xin vào mạng; **authenticator** là switch/AP giữ quyền mở hoặc khóa port; **authentication server** kiểm tra phương thức xác thực và trả kết quả cho authenticator. Authentication server thường nằm ở máy RADIUS riêng, nhưng một số authenticator có thể tự xử lý phương thức xác thực cục bộ.

## EAP framework

EAP là framework để hai đầu trao đổi một phương thức xác thực; bản thân EAP không phải cipher và không quyết định quyền truy cập cuối cùng. Trong EAP-TLS 1.3, TLS handshake chạy bên trong các gói EAP: server xác thực bằng certificate và nên yêu cầu certificate của client. Client phải xác minh chain tin cậy lẫn tên server trong SAN. Nếu chỉ thấy một certificate hợp lệ nhưng không kiểm tra nó có đúng server của mạng này không, client vẫn có thể kết nối nhầm server.

Authenticator có thể chạy EAP method ngay trên switch/AP, hoặc làm **pass-through**: nó chuyển EAP qua EAPOL ở link truy cập và bọc các gói đó trong RADIUS để gửi tới server phía sau. Nhờ vậy switch không cần tự cài từng phương thức EAP. Hình dung trong sách có ba đường riêng: peer ↔ authenticator cho EAPOL, authenticator ↔ RADIUS server cho trao đổi backend, và traffic người dùng chỉ được mở sau khi policy cho phép.

### Theo một lần xác thực

| Bước | Thông điệp hoặc quyết định | Việc thực sự xảy ra |
|---|---|---|
| 1. Bắt đầu | Authenticator gửi `EAP-Request/Identity` hoặc bắt đầu thẳng bằng một method | Thiết bị có thể trả identity dùng để định tuyến tới policy hoặc server phù hợp. Identity này chưa được EAP-TLS xác thực; không dùng riêng nó để cấp quyền hay ghi nhận danh tính đã xác minh. |
| 2. Chọn method | Các gói `Request` và `Response` trao đổi loại EAP cùng dữ liệu của method | `Request` có Code 1 và `Response` có Code 2. Identifier ghép một phản hồi với request đang chờ. Nếu request bị gửi lại do timeout, cùng Identifier được dùng; peer gửi lại response cũ thay vì xử lý request hai lần. |
| 3. Chuyển tới server | Authenticator xử lý method cục bộ hoặc chuyển gói tới backend RADIUS | Ở chế độ pass-through, EAP-Message trong Access-Request/Access-Challenge mang EAP qua mạng giữa authenticator và RADIUS. Backend xác thực; authenticator vẫn giữ quyền kiểm soát port. |
| 4. Xác thực và tạo khóa | EAP-TLS hoàn tất TLS handshake | Hai đầu kiểm tra certificate theo vai trò của mình và tạo keying material mới. TLS 1.3 mã hóa phần lớn handshake sau ServerHello; EAP-TLS không dùng 0-RTT. Certificate lớn có thể phải phân mảnh thành nhiều EAP packet. |
| 5. Chuyển khóa | EAP method đưa keying material cho tầng quản lý | Method tạo MSK/EMSK cho peer và EAP server. Backend chuyển phần được phép dùng cho lower layer tới authenticator qua kênh AAA được bảo vệ; EMSK không được chuyển cho lower layer. Secure Association Protocol giữa peer và authenticator dẫn xuất hoặc thiết lập transient session keys để bảo vệ link. |
| 6. Cấp quyền | Method thành công, sau đó policy quyết định cách mở port | `EAP-Success` báo method đã thành công; nó không có nghĩa người dùng được mọi quyền. Authenticator áp dụng VLAN, role, ACL hoặc policy khác từ cấu hình/AAA. Trên Wi-Fi, association/key handshake còn hoàn tất việc cài khóa link; trên Ethernet, muốn mã hóa frame cần cấu hình MACsec riêng. |

EAP vận hành theo nhịp request–response. Request được gửi lại có cùng Identifier; Response không tự retransmit theo timer, nhưng peer gửi lại response trước đó nếu nhận request trùng. EAP lõi không tự phân mảnh mọi method; method phải định nghĩa cách của mình. EAP-TLS có cơ chế chia TLS message lớn thành nhiều gói EAP, nên certificate chain dài có thể làm tăng số lượt trao đổi hoặc vướng giới hạn packet của thiết bị mạng ([RFC 3748](https://www.rfc-editor.org/rfc/rfc3748.html), [RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html)).

Trong EAP-TLS 1.3, identity ban đầu có thể được dùng để định tuyến nhưng chưa được xác thực. Có thể dùng anonymous identity để giảm lộ tên người dùng; certificate client và server nằm trong phần TLS được mã hóa, dù kích thước certificate vẫn có thể lộ một ít thông tin. Server gửi protected success indication trong TLS trước khi kết thúc EAP thành công. Vì vậy, đừng xem riêng một identity ngoài TLS hay một gói Success đứng lẻ là bằng chứng đủ cho mọi quyết định tin cậy ([RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html)).

### Mỗi EAP method có giới hạn bảo mật riêng

EAP là khung trao đổi, không tự làm mọi phương thức bên trong mạnh như EAP-TLS. Một số phương thức dựa trên mật khẩu có thể để lại dữ liệu xác thực đủ cho attacker thử đoán từ điển; rủi ro cụ thể phụ thuộc cách method tạo challenge, bảo vệ kênh và xác minh server.

Với phương thức tunneled, TLS ngoài chỉ hữu ích nếu peer xác minh đúng certificate và tên server. Sau đó, kết quả xác thực bên trong cũng cần gắn với phiên ngoài theo quy tắc của method. Nếu peer chấp nhận server giả hoặc tunnel không ràng buộc hai lớp xác thực, kẻ đứng giữa có thể chuyển tiếp trao đổi và khiến danh tính hai phía bị nhầm. Đây là mô hình rủi ro để kiểm tra method, không phải khẳng định rằng mọi EAP tunnel hiện nay đều có lỗi. EAP-TLS dùng certificate hai phía thay cho việc dựa vào mật khẩu người dùng, nhưng vẫn cần kiểm tra trust chain, tên server và policy cấp quyền.

## Port state và guest access

Trước auth, port có thể chỉ cho phép EAP/control traffic; sau auth policy mở quyền. Guest VLAN/quarantine xử lý thiết bị không xác thực. Fail-open/fail-closed policy ảnh hưởng availability khi RADIUS down.

## Encryption khác authentication

WPA2/3 link encryption bảo vệ radio frames theo association key; 802.1X/EAP xác thực thiết bị và cung cấp keying material trong enterprise mode. Trên Ethernet, MACsec (IEEE 802.1AE) có thể dùng key do MKA phân phối để mã hóa và xác thực frame giữa các peer đã xác thực. Wired 802.1X một mình chỉ kiểm soát quyền vào port, không tự mã hóa frame; MACsec cũng chỉ bảo vệ link được cấu hình, không thay TLS end-to-end. Hai đầu cần hỗ trợ và bật MACsec ([IEEE 802.1X](https://1.ieee802.org/security/802-1x/), [IEEE 802.1AE](https://1.ieee802.org/security/802-1ae/)).

## Tóm tắt

- Supplicant tham gia method; authenticator giữ port; EAP server kiểm tra danh tính và method.
- EAP-TLS 1.3 xác thực bằng certificate; client phải kiểm tra cả chain lẫn tên server.
- MSK đi qua quản lý AAA tới authenticator; lower layer dùng secure association để có traffic keys.
- Identity ban đầu có thể chưa được xác thực; authentication thành công vẫn cần policy để quyết định quyền.
- Port authentication và link/application encryption là bảo đảm khác nhau.

## Tự kiểm tra

**EAP là cipher suite?** Không.

**802.1X wired luôn mã hóa frame?** Không.

**EAP success chứng minh user được mọi quyền?** Không; authorization policy quyết định.

**Authenticator bắt buộc phải tự chạy EAP-TLS?** Không; nó có thể chuyển tiếp gói EAP tới backend server.

**Có thể dùng `EAP-Response/Identity` làm danh tính đã xác minh?** Không; identity này có thể chỉ phục vụ định tuyến và chưa được method xác thực.

**EAP bảo đảm một phương thức dùng mật khẩu không bị đoán từ điển hay MITM?** Không. EAP chỉ là framework; cần kiểm tra method, xác thực server của tunnel và cách method ràng buộc xác thực bên trong với phiên ngoài.

## Đọc tiếp

Ghép EAP với firewall segmentation và TLS trong kiến trúc zero-trust có policy nhiều lớp.
