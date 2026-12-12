---
title: "IPsec, EAP và bảo vệ truy cập mạng"
category: "Network"
tags: ["network", "ipsec", "eap", "vpn", "security"]
description: "So sánh bảo vệ ở layer 2/3/transport và hiểu vai trò IKE, ESP, 802.1X/EAP."
updated: 2026-10-28
translationKey: "network/ipsec-eap-network-access"
---

TLS thường bảo vệ một kết nối ứng dụng; IPsec có thể bảo vệ packet IP theo policy; 802.1X/EAP xác thực thiết bị/user trước khi được vào LAN. Chọn tầng theo nơi cần đặt trust boundary và hệ thống cần tương tác.

## IPsec và ESP

IPsec dùng Security Association để xác định thuật toán, key, hướng và tham số bảo vệ. IKEv2 xác thực peer, thương lượng tham số và sinh key; ESP bảo vệ packet bằng mã hóa có xác thực theo policy. Transport mode giữ outer IP header; tunnel mode bọc packet IP gốc trong packet mới. NAT traversal có thể đóng gói IKE/ESP qua UDP khi topology cần.

Transport mode bảo vệ payload IP theo cách giữ header ngoài; tunnel mode bọc packet IP trong packet mới, thường dùng VPN gateway. Tunnel overhead ảnh hưởng MTU và cần được tính khi cấu hình path.

## EAP/802.1X

802.1X kiểm soát truy cập port wired/wireless; supplicant (client), authenticator (switch/AP) và authentication server (thường RADIUS) phối hợp. EAP là framework cho method xác thực; EAP-TLS là một phương thức dùng certificate.

Authenticator có thể chỉ chuyển tiếp EAP giữa supplicant và AAA backend (pass-through), nên không nhất thiết phải tự cài mọi phương thức xác thực. EAP message có request/response và code success/failure; EAP method quyết định credential, mutual authentication và có tạo key hay không. Nếu method xuất key, MSK có thể cung cấp vật liệu khóa cho authenticator và tầng link. EMSK phải ở lại EAP peer/server, không được chuyển cho authenticator ([RFC 5247](https://www.rfc-editor.org/rfc/rfc5247.html#section-1.4)); việc cấp VLAN/role/ACL là quyết định authorization riêng, không chỉ là kết quả có mật khẩu đúng.

Trong Wi-Fi doanh nghiệp, 802.1X dùng EAP để xác thực trước khi cấp quyền truy cập mạng. EAP-TLS xác thực hai chiều bằng certificate; client phải kiểm tra certificate và tên của authentication server, còn AAA trả kết quả xác thực cùng keying material và policy truy cập. EAP-TLS 1.3 cải thiện forward secrecy và bảo vệ danh tính peer; xem [RFC 9190](https://www.rfc-editor.org/rfc/rfc9190.html).

Sau xác thực, policy có thể gán VLAN/role. Trên Ethernet, MACsec (IEEE 802.1AE) có thể mã hóa và xác thực frame giữa các peer đã thiết lập khóa bằng MKA; 802.1X một mình không mã hóa frame. MACsec bảo vệ link, còn TLS/IPsec có thể bảo vệ các ranh giới xa hơn ([IEEE 802.1AE](https://1.ieee802.org/security/802-1ae/)).

## VPN và trust

VPN tạo tunnel nhưng không tự khiến mọi resource bên trong an toàn. Cần route, DNS, authorization, split/full tunnel policy, key rotation và thiết bị endpoint đáng tin. Split tunnel giảm traffic qua gateway nhưng làm policy và threat model phức tạp hơn.

## Tóm tắt

- TLS, IPsec và EAP đặt bảo vệ ở các tầng/vai trò khác nhau.
- IKEv2 thương lượng Security Association; ESP bảo vệ traffic IP theo mode.
- 802.1X/EAP kiểm soát quyền vào link/network, không thay TLS ứng dụng.
- VPN cần policy route/DNS/authorization ngoài việc thiết lập tunnel.
- Protocol choice cần xem NAT, endpoint, key management và interoperability.

## Tự kiểm tra

**VPN kết nối thành công nghĩa user được phép truy cập mọi subnet?** Không; route/firewall/authorization còn quyết định.

**EAP là một thuật toán mã hóa duy nhất?** Không; đó là framework với nhiều method.

**IPsec tunnel làm ứng dụng không cần TLS trong mọi trường hợp?** Không; end-to-end protection và trust endpoint khác nhau.

## Đọc tiếp

DNSSEC và DKIM xác thực dữ liệu DNS/email ở tầng ứng dụng/dịch vụ.
