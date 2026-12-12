---
title: "IPv4 fragmentation: ID, offset và reassembly"
category: "Network"
tags: ["network", "ipv4", "fragmentation", "mtu"]
description: "Tính fragment offset, đọc DF/MF và hiểu cách đích lắp lại một IPv4 datagram."
updated: 2026-10-28
sources:
  - title: "Internet Protocol (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "Updated Specification of the IPv4 ID Field (RFC 6864)"
    url: "https://www.rfc-editor.org/rfc/rfc6864.html"
  - title: "Path MTU Discovery (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "Internet Protocol, Version 6 (IPv6) Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "IP Fragmentation Considered Fragile (RFC 8900)"
    url: "https://www.rfc-editor.org/rfc/rfc8900.html"
translationKey: "network/ipv4-fragmentation-details"
---

IPv4 fragmentation chia một datagram lớn thành các datagram nhỏ hơn để mỗi mảnh vừa với MTU của link kế tiếp. Router chỉ được fragment khi **DF (Don't Fragment) = 0**. Mỗi fragment mang header IPv4 riêng; đích mới lắp lại dữ liệu để chuyển lên protocol bên trên.

## Đọc DF, MF và Fragment Offset

- **DF = 1:** không được fragment. Nếu datagram quá lớn cho link ra, router loại nó và thường gửi ICMP Destination Unreachable, code Fragmentation Needed.
- **MF = 1:** còn fragment phía sau; fragment cuối có MF = 0.
- **Fragment Offset:** vị trí byte đầu tiên của payload fragment trong datagram gốc, tính theo đơn vị 8 byte. Vì vậy mọi fragment trừ fragment cuối phải mang payload có độ dài bội số của 8.
- **Total Length:** độ dài fragment cụ thể, gồm header IP riêng của fragment đó và phần payload của nó.

### Tính từng fragment

Giả sử datagram không có IPv4 options, payload gốc dài 4.000 byte và MTU là 1.500 byte. Header 20 byte để lại tối đa 1.480 byte payload mỗi fragment; `1.480` đã là bội số của 8. Kết quả:

| Fragment | Byte của payload gốc | Offset ghi trong header | Payload fragment | Total Length | MF |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 0–1.479 | 0 | 1.480 | 1.500 | 1 |
| 2 | 1.480–2.959 | 185 | 1.480 | 1.500 | 1 |
| 3 | 2.960–3.999 | 370 | 1.040 | 1.060 | 0 |

Offset của fragment thứ hai là `1.480 / 8 = 185`; offset thứ ba là `2.960 / 8 = 370`. Các fragment cùng datagram giữ chung source, destination, protocol và Identification. Header checksum mỗi fragment khác vì Total Length, flags và offset có thể khác.

## Identification có ý nghĩa khi nào?

Identification giúp đích ghép các fragment thuộc cùng datagram. Theo RFC 6864, không nên giả định mọi IPv4 packet đều có ID duy nhất: một **atomic datagram** thỏa `DF=1`, `MF=0`, `offset=0` không cần ID để reassemble và ID của nó có thể là giá trị tùy ý. ID chỉ có ý nghĩa phân mảnh với datagram không atomic; nguồn phải tránh lặp ID trong khoảng thời gian fragment cũ có thể còn tồn tại cho cùng bộ source/destination/protocol.

Vì vậy, trong capture, đừng kết luận hai packet là fragments chỉ vì chúng cùng ID. Hãy kiểm tra MF và offset; fragment sau có offset khác 0, còn fragment đầu có MF=1. Đích dùng tập trường nhận diện để giữ các mảnh chờ nhau, kể cả khi chúng tới sai thứ tự.

## Reassembly và chi phí vận hành

Router thông thường forward fragment như những IP packet riêng; đích giữ buffer cho đến khi có đủ byte để tái dựng datagram. Nếu một fragment mất, datagram không hoàn tất và sau timeout bị loại; IP không tự gửi lại mảnh. TCP hoặc ứng dụng có thể phải truyền lại dữ liệu ở tầng trên.

Fragmentation làm tăng số packet, state và độ phức tạp cho firewall, NAT, load balancer và hệ thống quan sát. Một fragment sau có thể không mang TCP/UDP header ban đầu, nên thiết bị lọc dựa trên port cần xử lý fragment nhất quán. Vì thế mạng thường ưu tiên Path MTU Discovery/PLPMTUD và packet sizing phù hợp hơn là chủ động trông chờ fragmentation.

## Tóm tắt

- DF=1 cấm fragment; DF=0 cho phép fragment khi link kế tiếp cần packet nhỏ hơn.
- MF báo còn fragment; offset tính theo block 8 byte.
- Mỗi fragment có Total Length và checksum header riêng; ID liên hệ mảnh của datagram gốc.
- IPv4 ID không cần duy nhất với atomic datagram; với datagram có thể fragment thì phải đủ an toàn cho reassembly.
- Đích lắp datagram; mất một fragment thường làm mất toàn datagram.
- PMTUD/PLPMTUD giúp giảm fragmentation ngoài ý muốn.

## Tự kiểm tra

**Payload gốc 2.000 byte; MTU 1.500; header 20 byte. Offset của fragment thứ hai là bao nhiêu?** Fragment đầu chứa tối đa 1.480 byte, nên offset là `1.480 / 8 = 185`.

**DF=1 nhưng packet lớn hơn MTU nghĩa router vẫn chia packet?** Không. Router phải giữ DF và báo lỗi phù hợp; sender cần giảm kích thước.

**Hai packet có cùng ID chắc chắn là cùng một datagram?** Không. Trước hết cần biết chúng có phải datagram không atomic và có cùng source, destination, protocol không.

## Đọc tiếp

IPv6 chuyển fragmentation về sender và dùng Fragment extension header; xem [IPv6 extension headers](/vi/notes/network/ipv6-extension-headers-and-nd/).
