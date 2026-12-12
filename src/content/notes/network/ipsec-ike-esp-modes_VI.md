---
title: "IPsec: IKE, ESP và transport/tunnel mode"
category: "Network"
tags: ["network", "ipsec", "ikev2", "esp", "vpn"]
description: "Theo Security Association từ IKEv2 tới ESP packet, hiểu mode, key lifetime và NAT traversal."
sources:
  - title: "Internet Key Exchange Protocol Version 2 (IKEv2) (RFC 7296)"
    url: "https://www.rfc-editor.org/rfc/rfc7296.html"
  - title: "Algorithm Implementation Requirements and Usage Guidance for IKEv2 (RFC 8247)"
    url: "https://www.rfc-editor.org/rfc/rfc8247.html"
  - title: "Minimal IP Encapsulating Security Payload (ESP) (RFC 9333)"
    url: "https://www.rfc-editor.org/rfc/rfc9333.html"
  - title: "IP Encapsulating Security Payload (ESP) (RFC 4303)"
    url: "https://www.rfc-editor.org/rfc/rfc4303.html"
  - title: "IP Authentication Header (AH) (RFC 4302)"
    url: "https://www.rfc-editor.org/rfc/rfc4302.html"
  - title: "Security Architecture for the Internet Protocol (RFC 4301)"
    url: "https://www.rfc-editor.org/rfc/rfc4301.html"
  - title: "IPsec-Network Address Translator Compatibility Requirements (RFC 3715)"
    url: "https://www.rfc-editor.org/rfc/rfc3715.html"
  - title: "Cryptographic Algorithm Guidance for ESP and AH (RFC 8221)"
    url: "https://www.rfc-editor.org/rfc/rfc8221.html"
  - title: "Deprecation of IKEv1 and Obsoleted Algorithms (RFC 9395)"
    url: "https://www.rfc-editor.org/rfc/rfc9395.html"
  - title: "IKEv2 Parameters (IANA)"
    url: "https://www.iana.org/assignments/ikev2-parameters/ikev2-parameters.xhtml"
updated: 2026-10-29
translationKey: "network/ipsec-ike-esp-modes"
---

IPsec là bộ protocol và policy bảo vệ packet IP. IKEv2 xác thực peer, thương lượng tham số và tạo Security Association (SA); ESP áp dụng bảo vệ lên packet. SA giữ SPI, algorithm, key, lifetime, replay window và hướng xử lý. Inbound/outbound SA thường riêng biệt.

Mỗi ESP SA bảo vệ một chiều; hai chiều thường cần một cặp. IKE SA là trạng thái điều khiển hai chiều quản lý các CHILD_SA, nên khác với ESP SA ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296.html#section-1)). Endpoint có thể là host hoặc security gateway. Chính sách không bắt buộc bảo vệ mọi packet: Security Policy Database (SPD) quyết định packet được bỏ qua, loại bỏ hay bảo vệ; Security Association Database (SAD) giữ trạng thái SA; Peer Authorization Database (PAD) gắn peer với cách xác thực được phép. Traffic selector như địa chỉ, protocol và port giúp xác định packet nào thuộc policy/SA.

## IKEv2

IKEv2 xác thực peers, thương lượng policy/algorithms và derive key cho CHILD_SA. Authentication có thể dùng certificate hoặc pre-shared key. Rekey tạo key mới trước khi lifetime hết; identity/mode sai khiến tunnel chỉ hoạt động một chiều hoặc traffic không match policy.

Trong trao đổi ban đầu, `IKE_SA_INIT` thương lượng suite, trao đổi nonce và key share; `IKE_AUTH` xác thực identity hai bên và thiết lập CHILD_SA đầu tiên. Sau đó `CREATE_CHILD_SA` có thể tạo/rekey SA, còn `INFORMATIONAL` báo trạng thái hoặc xóa SA. Message ID ghép request/response và hỗ trợ phát hiện replay. Mỗi peer phải thống nhất proposal cho IKE SA và ESP SA; khi cấu hình, kiểm tra bộ transform đang được hỗ trợ cùng xác thực peer, rekey và anti-replay theo [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247.html) và [registry IANA hiện hành](https://www.iana.org/assignments/ikev2-parameters/ikev2-parameters.xhtml).

## AH: xác thực packet mà không mã hóa

Authentication Header (AH) cung cấp integrity, xác thực nguồn gốc theo SA và có thể chống replay; nó không che nội dung. Khác với ESP transport mode, AH có thể bảo vệ thêm một số trường IP header không đổi trên đường đi. Trường có thể bị router sửa được xử lý theo quy tắc riêng thay vì giả định giá trị luôn giữ nguyên. NAT thường thay địa chỉ IP đã được AH bảo vệ nên AH khó tương thích với thiết bị dịch địa chỉ. Trong nhiều trường hợp, ESP có thể làm integrity-only khi không cần confidentiality, vì vậy triển khai thực tế thường chọn ESP; AH chỉ phù hợp khi policy cần phạm vi xác thực header mà ESP không cung cấp ([RFC 4301](https://www.rfc-editor.org/rfc/rfc4301.html), [RFC 4302](https://www.rfc-editor.org/rfc/rfc4302.html), [RFC 3715](https://www.rfc-editor.org/rfc/rfc3715.html)).

## ESP

ESP có thể cung cấp mã hóa, integrity/authentication hoặc cả hai; dịch vụ thực tế phụ thuộc transform hai peer thương lượng. Khi cần bí mật và chống sửa, dùng mã hóa có xác thực (AEAD) hoặc một cấu hình mã hóa đi cùng integrity phù hợp. Chỉ mã hóa mà không xác thực là nguy hiểm: với một số cipher có tính malleable, sửa ciphertext có thể làm một phần plaintext đổi theo cách dự đoán được.

Trong ví dụ của sách, attacker sửa ESP ciphertext ở tunnel mode. Sau giải mã, trường IHL (*Internet Header Length*, độ dài header IPv4) bên trong có thể mang giá trị khác; parser xử lý header bị biến dạng rồi phát sinh ICMP response. Nếu attacker quan sát được phản hồi, nó có thể trở thành kênh rò rỉ phụ (*side channel*) để suy ra điều về dữ liệu. Đây không có nghĩa mọi bit flip đều tạo ra đúng kết quả đó; bài học là receiver phải kiểm integrity/authentication trước khi đưa plaintext cho parser. Chọn transform hiện đại và policy phù hợp thay vì dựa vào bí mật của ciphertext. RFC 8221 đưa hướng dẫn mức yêu cầu cho thuật toán ESP/AH; RFC 9395 cập nhật danh sách bằng cách loại bỏ IKEv1 và các thuật toán cũ khỏi tình trạng có thể dùng. Khi triển khai, kiểm tra thêm registry IANA và khả năng tương thích của hai đầu ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303.html), [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221.html), [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395.html), [RFC 9333](https://www.rfc-editor.org/rfc/rfc9333.html)).

Transport mode giữ outer IP header của endpoints hiện tại và bảo vệ payload; tunnel mode bọc cả packet IP gốc trong packet mới, phù hợp gateway-to-gateway hoặc remote access.

ESP mang SPI và sequence number; receiver dùng anti-replay window để loại packet trùng hoặc đến quá muộn theo policy. Integrity/authentication bảo vệ sequence number khỏi bị sửa tùy ý. Tunnel mode che nội dung và header IP bên trong, nhưng outer header, kích thước và thời điểm vẫn có thể tiết lộ metadata ([RFC 9333](https://www.rfc-editor.org/rfc/rfc9333.html)).

Tunnel mode thêm header nên làm giảm MTU hữu dụng; cần tính overhead và kiểm tra path MTU để tránh black hole do fragment hoặc packet quá lớn.

## NAT traversal và replay

ESP không có TCP/UDP port để NAT phân luồng như thường lệ. IKE NAT detection có thể bọc IKE và ESP qua UDP, thường dùng port 4500. Traffic selector, route và policy vẫn phải khớp với địa chỉ sau khi đi qua gateway; NAT-T không tự làm mọi topology tương thích. ESP sequence number và anti-replay window bảo vệ khỏi packet replay theo cấu hình; tunnel header cũng làm tăng overhead nên cần kiểm tra MTU.

## Tóm tắt

- IKEv2 thương lượng/authenticate; ESP mang traffic được bảo vệ.
- AH xác thực một số trường IP header và payload nhưng không mã hóa; NAT có thể làm AH thất bại.
- SA có direction/state/lifetime và algorithm/key.
- Transport bảo vệ payload; tunnel bọc packet gốc trong packet mới.
- NAT-T đóng gói ESP qua UDP khi cần.
- Tunnel MTU, route, policy và rekey cần được kiểm tra cùng nhau.

## Tự kiểm tra

**IKE tunnel established nghĩa mọi route được bảo vệ?** Không; policy/selector/route có thể không match.

**ESP luôn mã hóa?** Có thể chọn mode/service; cần cấu hình suite.

**IPsec tunnel không ảnh hưởng MTU?** Sai; header thêm overhead.

**Vì sao chỉ mã hóa inner IP packet chưa đủ?** Nếu ciphertext không được xác thực, sửa đổi có thể tác động tới plaintext sau giải mã. Receiver phải kiểm integrity/authentication trước khi parser xử lý packet bên trong.

## Đọc tiếp

802.1X/EAP kiểm soát truy cập link; IPsec bảo vệ packet path.
