---
title: "UDP: datagram nhỏ, semantics đơn giản"
category: "Network"
tags: ["network", "udp", "transport"]
description: "Theo dõi UDP header, message boundary, lỗi truyền và trách nhiệm của ứng dụng khi dùng UDP."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Internet Protocol, Version 6 (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "UDP Usage Guidelines (RFC 8085)"
    url: "https://www.rfc-editor.org/rfc/rfc8085.html"
  - title: "QUIC: A UDP-Based Multiplexed and Secure Transport (RFC 9000)"
    url: "https://www.rfc-editor.org/rfc/rfc9000.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
  - title: "Teredo: Tunneling IPv6 over UDP through NATs (RFC 4380)"
    url: "https://www.rfc-editor.org/rfc/rfc4380.html"
  - title: "Teredo Security Updates (RFC 5991)"
    url: "https://www.rfc-editor.org/rfc/rfc5991.html"
  - title: "IPv4 Address Blocks Reserved for Documentation (RFC 5737)"
    url: "https://www.rfc-editor.org/rfc/rfc5737.html"
  - title: "Teredo Extensions (RFC 6081)"
    url: "https://www.rfc-editor.org/rfc/rfc6081.html"
  - title: "Propagating ECN across IP Tunnel Headers (RFC 9601)"
    url: "https://www.rfc-editor.org/rfc/rfc9601.html"
updated: 2026-10-29
translationKey: "network/udp-datagrams-and-design"
---

Một ứng dụng gửi một message nhỏ và muốn nhận message đó ở đầu kia mà không mở kết nối TCP. UDP đáp ứng nhu cầu này bằng datagram: mỗi lần gửi giữ nguyên ranh giới message. Đổi lại, UDP chỉ cung cấp một dịch vụ tối thiểu trên IP. Nó không tự thiết lập phiên, gửi lại dữ liệu bị mất, sắp thứ tự message hay điều chỉnh tốc độ theo congestion.

Điều đó không có nghĩa mọi ứng dụng UDP đều phải tự viết một transport hoàn chỉnh. Ta cần xác định rõ phần nào UDP làm, phần nào IP làm và phần nào giao thức ứng dụng phải bổ sung.

## Một lần gửi tương ứng với một message

TCP đưa cho ứng dụng một luồng byte. Nếu bên gửi ghi 100 byte rồi ghi thêm 200 byte, bên nhận có thể đọc 50 rồi 250 byte; các lần ghi không tạo ranh giới bắt buộc trong luồng.

UDP giữ ranh giới: một lần gửi tạo một UDP datagram và một lần nhận lấy tối đa một datagram. Nếu buffer nhận nhỏ hơn datagram, API có thể báo hoặc trả dữ liệu đã bị cắt; phần dư thường không trở thành một message riêng để lần đọc tiếp theo nhận nốt. Cách biểu hiện truncation phụ thuộc API. Đây là lỗi khác với receive queue trong kernel đầy: queue đầy thường làm mất cả datagram trước khi ứng dụng đọc nó.

IP vẫn có thể chia một datagram lớn thành các IP fragment trên đường truyền. Tầng UDP chỉ nhìn thấy datagram hoàn chỉnh sau khi IP reassembly thành công. Nếu thiếu một fragment, ứng dụng thường không nhận được message đó; UDP không xin truyền lại riêng mảnh thiếu. Xem [kích thước datagram, fragmentation và truncation](/vi/notes/network/udp-fragmentation-path-mtu/).

## Đọc tám byte header

UDP header dài đúng 8 byte, gồm bốn trường 16-bit:

| Trường | Vai trò |
| --- | --- |
| Source Port | Port của phía gửi; có thể bằng 0 khi phía gửi không cần nhận trả lời. |
| Destination Port | Giúp host đích chọn socket hoặc dịch vụ nhận datagram. |
| Length | Số byte của UDP header và UDP payload; giá trị thông thường tối thiểu là 8. |
| Checksum | Phát hiện lỗi trong header, payload và pseudo-header IP khi được bật hoặc bắt buộc. |

### Theo một datagram qua lớp IP

Hình 10-1 trong sách đặt UDP datagram bên trong payload của một IP packet. Hai lớp có header và phép đếm độ dài riêng. Giả sử ứng dụng gửi 1.200 byte, không có IPv4 option và không có IPv6 extension header:

| Lớp | Cách tính | Độ dài |
| --- | --- | ---: |
| UDP | 8-byte UDP header + 1.200-byte payload | UDP Length = 1.208 byte |
| IPv4 | 20-byte IPv4 header + UDP datagram 1.208 byte | Total Length = 1.228 byte; Protocol = 17 (UDP) |
| IPv6 | 40-byte IPv6 header + UDP datagram 1.208 byte | Payload Length = 1.208 byte; total packet = 1.248 byte; Next Header = 17 (UDP) |

Con số này chưa tính header Ethernet hay framing của link. Nếu IPv6 có extension header, chúng cũng nằm trong IPv6 Payload Length; `Next Header` lần lượt chỉ header kế tiếp cho tới UDP, còn UDP Length vẫn chỉ đếm UDP header cùng payload của nó. Vì vậy không cộng IPv4/IPv6 header vào UDP Length, và đừng so hai trường length mà chưa xác định mỗi trường bắt đầu đếm ở đâu.

Một UDP payload rỗng vẫn hợp lệ: length bằng 8, tức chỉ có header. UDP và TCP dùng hai không gian port tách biệt, dù một dịch vụ thường đăng ký cùng số ở cả hai để dễ nhớ.

UDP Length có vẻ lặp lại độ dài mà IP đã biết, nhưng nó đánh dấu ranh giới của phần UDP. IPv6 jumbogram là ngoại lệ: khi IPv6 dùng Jumbo Payload option cho payload lớn hơn 65.535 byte, trường UDP Length bằng 0 theo quy tắc dành riêng cho jumbogram. Đừng diễn giải số 0 đó như một UDP datagram thông thường có độ dài bằng không.

Checksum có quy tắc riêng giữa IPv4 và IPv6; pseudo-header giúp checksum gắn với đúng cặp địa chỉ IP. Phần chi tiết nằm trong [UDP checksum, pseudo-header và IPv6](/vi/notes/network/udp-checksum-and-ipv6/).

## Mất, trễ, lặp và đảo thứ tự

UDP không hứa datagram sẽ tới nơi, tới đúng thứ tự hay chỉ tới một lần. IP có thể loại packet vì route, MTU, congestion hoặc chính sách; queue của receiver cũng có thể đầy. Một datagram bị trễ không mang thông tin để UDP tự biết liệu nó còn hữu ích với ứng dụng hay không.

Giả sử client yêu cầu tạo một đơn hàng bằng request ID `R-42`:

| Thời điểm | Sự kiện | Điều client biết |
| --- | --- | --- |
| 1 | Client gửi `create-order, R-42`. | Chưa biết server có nhận hay không. |
| 2 | Server lưu đơn hàng và gửi ACK. | Client chưa nhận ACK. |
| 3 | ACK bị mất trên đường về. | Client không biết lệnh đã chạy hay chưa. |
| 4 | Client timeout và gửi lại `R-42`. | Nếu server chạy lại lệnh, có thể tạo đơn thứ hai. |
| 5 | Server nhận ra `R-42` đã hoàn tất, không tạo lại và trả kết quả cũ. | Client có thể nhận kết quả mà không nhân đôi side effect. |

Request ID chỉ giúp nếu server giữ trạng thái khử trùng lặp đủ lâu và trạng thái ấy nhất quán với thao tác tạo đơn. Nếu server lưu đơn nhưng crash trước khi ghi dấu `R-42`, lần retry vẫn có thể tạo đơn lần nữa. Vì vậy, “gửi lại cho tới khi có ACK” không tự tạo ra ngữ nghĩa đúng một lần; ứng dụng cần idempotency, lưu kết quả có điều kiện hoặc một giao thức giao dịch phù hợp.

Nếu ứng dụng cần đảm bảo thứ tự, nó có thể đánh số message và quyết định cách xử lý message đến muộn. Nếu cần sửa lỗi, nó có thể retry hoặc yêu cầu gửi lại dữ liệu thiếu. Mỗi cơ chế thêm state, timeout và trường hợp lỗi cần xử lý; nếu yêu cầu đã giống một transport tin cậy, hãy cân nhắc TCP, QUIC hoặc giao thức đã được thiết kế cho semantics đó.

## Congestion không phải flow control

Flow control trả lời câu hỏi receiver còn đủ buffer để nhận từ một sender hay không. Congestion control trả lời câu hỏi đường mạng còn tải được bao nhiêu mà không gây quá tải cho các luồng khác. UDP tự nó không cung cấp cơ chế nào trong hai cơ chế đó.

Ví dụ, nếu server xử lý 800 message mỗi giây nhưng client gửi 1.000 message mỗi giây trong thời gian dài, khoảng 200 message mỗi giây tích lại trong queue cho tới khi queue đầy. Khi đó packet bị bỏ; UDP không tự báo client giảm tốc. Retry vô hạn có thể làm queue đầy nhanh hơn. Ứng dụng Internet dùng UDP phải có cách phản ứng với dấu hiệu congestion như giảm tốc độ gửi, đặt giới hạn retry và dùng backoff; hướng dẫn hiện hành cho thiết kế UDP nằm trong [RFC 8085](https://www.rfc-editor.org/rfc/rfc8085.html).

UDP server cũng có thể không có socket nào nhận destination port. IP thường tạo ICMP Port Unreachable, nhưng ICMP có thể bị lọc hoặc không được chuyển tới ứng dụng. Một lệnh gửi thành công thường chỉ cho biết hệ điều hành đã nhận dữ liệu để gửi; nó không chứng minh server tồn tại hay đã xử lý request.

## UDP có thể làm lớp nền cho transport khác

QUIC dùng UDP để đi qua API và mạng vốn hỗ trợ rộng rãi, nhưng tự xây connection, stream, mã hóa TLS, retransmission và congestion control ở tầng trên. Vì vậy, đặc tính của QUIC không phải đặc tính tự có của UDP.

Một mở rộng mới hơn là **UDP Options**. [RFC 9868](https://www.rfc-editor.org/rfc/rfc9868.html), xuất bản năm 2025, định nghĩa vùng option ở phần dư sau UDP user data trong IP datagram. [RFC 9869](https://www.rfc-editor.org/rfc/rfc9869.html) dùng Request/Response option để mô tả DPLPMTUD cho UDP Options. Đây là khả năng được chuẩn hóa gần đây; ứng dụng chỉ dùng được khi endpoint, API và đường đi hỗ trợ phù hợp. Nó không làm mọi UDP socket hiện có tự động có reliability hay congestion control.

## Case study: Teredo bọc IPv6 trong UDP

Teredo minh họa cách UDP đi qua một mạng IPv4 có NAT: client bọc IPv6 datagram trong UDP/IPv4. Client gửi Router Solicitation (RS) đã bọc tới server; Router Advertisement (RA) trả về prefix Teredo cùng **Origin Indication** cho biết địa chỉ IPv4/port công khai mà server quan sát được. Nhờ thông tin đó, client kiểm tra NAT traversal và dựng một IPv6 address. Teredo server giúp client khởi tạo và học endpoint; relay là router IPv6 có thể chuyển traffic giữa client Teredo và IPv6 Internet.

Địa chỉ Teredo có cấu trúc cố định: prefix `2001::/32`, IPv4 address của server, flags, UDP port đã ánh xạ và IPv4 address đã ánh xạ. Port và IPv4 cuối được XOR với toàn bit `1` trong địa chỉ (tương đương đảo giá trị từng bit), giúp NAT ít nhận nhầm chúng là port hay địa chỉ cần viết lại bên trong payload. Đây là định dạng địa chỉ có thể dự đoán một phần; [RFC 5991](https://www.rfc-editor.org/rfc/rfc5991.html) cập nhật flags để giảm khả năng dò địa chỉ: cone bit cũ bị deprecate và các bit random phải được tạo ngẫu nhiên. Vì vậy không nên bê nguyên diễn giải flag cũ trong sách thành cách xử lý hiện hành.

### Giải mã port và địa chỉ IPv4 đã ánh xạ

Giả sử endpoint công khai mà NAT cấp là `198.51.100.7:40000`. Dải `198.51.100.0/24` được dành cho tài liệu minh họa theo [RFC 5737](https://www.rfc-editor.org/rfc/rfc5737.html), nên đây không phải endpoint công khai thực. Ta chỉ XOR đúng độ rộng của từng trường:

| Trường gốc | XOR mask | Giá trị ghi trong địa chỉ Teredo |
| --- | --- | --- |
| Port `40000` = `0x9C40` | `0xFFFF` | `0x63BF` = `25535` |
| IPv4 `198.51.100.7` = `C6 33 64 07` | `FF FF FF FF` | `39 CC 9B F8` = `57.204.155.248` |

Khi giải mã, áp dụng lại XOR với cùng mask: `0x63BF XOR 0xFFFF = 0x9C40`, còn `39 CC 9B F8 XOR FF FF FF FF = C6 33 64 07`. Ta khôi phục port `40000` và địa chỉ `198.51.100.7`. XOR đảo chính nó, vì vậy cùng phép tính dùng được cho cả mã hóa lẫn giải mã. Ví dụ này chỉ giải hai trường cuối; prefix, địa chỉ server và flags được xử lý riêng, trong đó flags phải theo cập nhật của RFC 5991.

**Tự kiểm tra:** Nếu hai trường cuối trong địa chỉ chứa port `0x63BF` và IPv4 `39 CC 9B F8`, NAT đã ánh xạ client thành endpoint nào? **Đáp án:** XOR port với `0xFFFF` được `0x9C40` = `40000`; XOR địa chỉ với `FF FF FF FF` được `C6 33 64 07` = `198.51.100.7`.

Sau khi có address, hai client có thể thử mở đường UDP trực tiếp qua NAT bằng **bubble** để tạo hoặc làm mới mapping. Trên cùng link, chúng còn dùng IPv4 multicast `224.0.0.253` để tìm client Teredo khác. Nếu peer ở IPv6 Internet thông thường và client chưa biết relay phù hợp, client gửi một ICMPv6 Echo Request qua server; Echo Reply quay về qua relay gần đích, rồi client cache địa chỉ relay cho traffic sau đó. Server chủ yếu hỗ trợ control/khám phá, còn relay có thể phải chuyển tiếp từng packet và chịu chi phí theo lượng traffic.

[RFC 6081](https://www.rfc-editor.org/rfc/rfc6081.html) mô tả các extension cho một số kiểu NAT khó đi xuyên qua hoặc để giảm tải server: Symmetric NAT Support, UPnP-enabled, Port-Preserving, Sequential Port-Symmetric, Hairpinning và Server Load Reduction. Các extension trao đổi trailer dạng TLV; ví dụ Nonce hỗ trợ chống replay trong các flow dùng nó, Alternate Address mang endpoint khác, ND Option hỗ trợ khám phá/làm mới mapping, còn Random Port mang port dự đoán được. Đây là phần phụ thuộc extension, không phải mọi Teredo packet đều có các trailer này. Tunnel vẫn cần policy và bảo vệ riêng vì UDP encapsulation không tự xác thực hay mã hóa IPv6 payload. RFC 9601 cập nhật quy tắc ECN qua tunnel có shim, gồm Teredo; tunnel endpoint phải xử lý congestion marking đúng thay vì chỉ tháo lớp bọc. Xem thêm [tunneling và mạng overlay](/vi/notes/network/tunneling-and-overlay-networks/).

## Tóm tắt

- UDP giữ ranh giới datagram; TCP cung cấp byte stream.
- Header UDP dài 8 byte; source port có thể bằng 0, còn length bao gồm header và payload.
- UDP không tự truyền lại, sắp thứ tự, khử trùng lặp, flow control hay congestion control.
- Retry cần xử lý ACK mất, duplicate request và side effect; request ID đơn lẻ chưa đủ cho exactly-once.
- API gửi thành công không chứng minh datagram đã tới hoặc được xử lý.
- QUIC, UDP Options và Teredo bổ sung hành vi ở tầng khác hoặc trong phần mở rộng được chuẩn hóa; không nên gán hành vi đó cho UDP cơ bản.

## Tự kiểm tra

**Client retry request `R-42` vì ACK mất. Vì sao server không nên chỉ chạy request lần nữa?** ACK có thể mất sau khi thao tác đã hoàn tất. Server cần nhận diện ID trùng và trả kết quả đã lưu; nếu lưu dấu xử lý không nguyên tử với side effect, crash vẫn có thể tạo duplicate.

**`send()` trả về thành công nghĩa là server đã nhận message?** Không. Điều đó không xác nhận delivery, socket đích hay xử lý ở ứng dụng; UDP không có ACK tích hợp.

**QUIC đáng tin cậy hơn UDP có nghĩa mọi UDP datagram được QUIC bảo vệ?** Không. QUIC chạy trên UDP riêng; chỉ datagram thuộc QUIC connection được QUIC quản lý.

## Đọc tiếp

Xem [UDP datagram size, fragmentation và truncation](/vi/notes/network/udp-fragmentation-path-mtu/) để tính payload, theo dõi fragment và hiểu Path MTU.
