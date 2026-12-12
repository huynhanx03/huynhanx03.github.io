---
title: "UDP datagram size, fragmentation và truncation"
category: "Network"
tags: ["network", "udp", "fragmentation", "mtu"]
description: "Tính payload theo MTU, theo dõi IP reassembly và chọn cách phát hiện Path MTU phù hợp cho UDP."
sources:
  - title: "UDP Usage Guidelines (RFC 8085)"
    url: "https://www.rfc-editor.org/rfc/rfc8085.html"
  - title: "IPv4 (RFC 791)"
    url: "https://www.rfc-editor.org/rfc/rfc791.html"
  - title: "IPv6 Specification (RFC 8200)"
    url: "https://www.rfc-editor.org/rfc/rfc8200.html"
  - title: "Path MTU Discovery (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "Packetization Layer Path MTU Discovery for Datagram Transports (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
  - title: "DPLPMTUD for UDP Options (RFC 9869)"
    url: "https://www.rfc-editor.org/rfc/rfc9869.html"
  - title: "IP Fragmentation Considered Fragile (RFC 8900)"
    url: "https://www.rfc-editor.org/rfc/rfc8900.html"
  - title: "udp(7) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/udp.7.html"
  - title: "recvmsg(2) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/recvmsg.2.html"
updated: 2026-10-29
translationKey: "network/udp-fragmentation-path-mtu"
---

UDP gửi message theo từng datagram, còn IP phải đặt datagram đó vào packet vừa đường truyền. Nếu kích thước IP packet vượt MTU của một link, nó có thể bị fragment hoặc bị loại và báo lỗi. Từ đây phát sinh một trade-off: một lần `send` vẫn là một message ở tầng ứng dụng, nhưng message lớn có thể cần nhiều IP packet và chỉ giao được nếu đủ fragment cùng tới đích.

## Tính kích thước vừa một link

Giả sử MTU là 1.500 byte, không có IPv4 options và header UDP dài 8 byte:

```text
1500  MTU của link
- 20  IPv4 header cơ bản
-  8  UDP header
-----
1472  UDP payload tối đa trong một IPv4 packet không fragment
```

Nếu ứng dụng gửi payload 1.473 byte, tổng IPv4 packet là `20 + 8 + 1473 = 1501` byte. Với IPv4 và DF=0, host hoặc router có thể fragment packet; với DF=1, router không được chia và thường báo ICMP Fragmentation Needed. IPv6 router transit không fragment; sender IPv6 phải chọn kích thước phù hợp hoặc tự fragment theo protocol IPv6.

Con số 1.472 chỉ đúng với MTU 1.500 và header IPv4 cơ bản. IPv4 options, IPv6 extension headers, tunnel, VPN, PPPoE hoặc đường đi có MTU thấp hơn đều làm giảm payload. Path MTU là giới hạn của toàn đường, không chỉ MTU trên card mạng gần ứng dụng.

## Theo dõi một datagram bị chia thành ba fragment

Giả sử UDP payload dài 2.992 byte. Cộng 8-byte UDP header, IP payload ban đầu là 3.000 byte; với 20-byte IPv4 header, datagram dài 3.020 byte. Trên MTU 1.500, mỗi fragment có tối đa 1.480 byte IP payload vì phải chừa 20 byte header:

| Fragment | Offset (đơn vị 8 byte) | IP payload | Total Length | MF |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0 | 1.480 byte: UDP header 8 + dữ liệu 1.472 | 1.500 | 1 |
| 2 | 185 | 1.480 byte | 1.500 | 1 |
| 3 | 370 | 40 byte | 60 | 0 |

Fragment thứ hai bắt đầu tại byte `1.480` của IP payload gốc nên offset ghi là `1.480 / 8 = 185`. Fragment cuối có 40 byte còn lại. Ba fragment gửi tổng cộng 3.060 byte thay vì 3.020 vì hai header IPv4 mới thêm 40 byte.

Mỗi fragment là một IP packet riêng; IPv4 Identification, source/destination và protocol giúp ghép các fragment cùng datagram. MF cho biết còn mảnh phía sau; offset cho biết vị trí dữ liệu trong packet gốc. Fragment đầu chứa UDP header và port. Các fragment sau không có port, nên firewall/NAT lọc theo port phải giữ state hoặc xử lý chúng nhất quán; chỉ nhìn fragment sau thì không biết nó thuộc UDP flow nào.

## Fragment vẫn cần địa chỉ MAC của next hop

Fragment là IP packet, nhưng Ethernet cần MAC đích để gửi frame trên link hiện tại. Routing quyết định đích nằm ngay trên link hay phải đi qua gateway; ARP (IPv4) hoặc Neighbor Discovery (IPv6) tìm MAC của **next hop**, không nhất thiết MAC của server cuối.

Giả sử `192.0.2.10` gửi một UDP datagram tới `198.51.100.20`, và route chọn gateway `192.0.2.1`. Nếu datagram được chia thành ba IPv4 fragment nhưng neighbor cache chưa có mapping cho gateway, host cần ARP cho `192.0.2.1`. Địa chỉ IP đích của các fragment vẫn là `198.51.100.20`; frame trên link đầu tiên mang MAC của gateway. Router sau đó xử lý từng IP fragment và tạo frame mới cho link kế tiếp. Host không ARP trực tiếp cho server ngoài subnet.

Trong lúc chờ phân giải neighbor, hệ điều hành có thể giữ packet trong queue; giới hạn queue, số lần thử lại và lúc drop phụ thuộc implementation. Queue chờ MAC không phải là IP reassembly: reassembly ở đích cần các fragment tới đủ và ghép theo offset. Xem thêm [ARP và Neighbor Discovery](/vi/notes/network/arp-and-neighbor-discovery/).

**Tự kiểm tra:** route của `192.0.2.10` gửi đích `198.51.100.20` qua `192.0.2.1`, nhưng cache trống. Host cần hỏi ARP MAC của địa chỉ nào? **`192.0.2.1`, gateway next hop.** IP đích cuối không đổi; MAC gateway chỉ dùng trên link đầu tiên.

## Reassembly cần đủ mảnh và bộ nhớ

Router thường chuyển tiếp fragment riêng, không ghép lại giữa đường. Đích giữ buffer để ráp mảnh đến theo offset; chúng có thể tới sai thứ tự. Nếu thiếu dù chỉ một fragment, datagram không thể giao lên UDP và bị bỏ khi thời hạn reassembly hết. IP không gửi lại riêng fragment thất lạc.

Reassembly có chi phí bộ nhớ và state. Fragment không hoàn chỉnh giữ buffer cho tới timeout; giới hạn kích thước, số datagram đang ráp và thời gian giữ là một phần của bảo vệ hệ thống. Một implementation có thể tạo ICMP Time Exceeded Code 1 khi timeout trong một số điều kiện, nhưng ứng dụng không được giả định luôn nhận thông báo này.

Fragment còn làm tăng bề mặt xử lý của firewall và receiver. Packet đầu có header transport nhưng fragment sau thì không; filter stateless có thể nhìn mỗi mảnh như một packet riêng và bỏ sót policy cần áp dụng cho cả datagram. Reassembly chờ một mảnh không bao giờ tới có thể tiêu thụ bộ nhớ; packet chồng lấn hoặc header bất nhất có thể khiến thiết bị trên đường diễn giải khác nhau. RFC 8200 yêu cầu IPv6 receiver bỏ toàn bộ datagram có fragment overlap và yêu cầu first fragment chứa đủ header chain đến upper-layer header. Đây là lý do giới hạn reassembly và tránh phụ thuộc vào IP fragmentation là biện pháp phòng vệ thiết thực, không phải chỉ để tiết kiệm vài header.

## PMTUD: học giới hạn từ lỗi của đường đi

Path MTU Discovery cổ điển gửi packet đủ lớn nhưng không cho router chia packet. Nếu router phát hiện MTU thấp hơn, nó gửi ICMP Fragmentation Needed cho IPv4 hoặc Packet Too Big cho IPv6. IP stack có thể cập nhật cache MTU theo destination; API có thể báo lỗi như “message too long” hoặc expose thông tin path tùy OS.

Lỗi có thể tới bất đồng bộ. Ứng dụng có thể gửi nhiều datagram rồi kết thúc trước khi ICMP trả về; server cũng có thể đang chạy tiếp khi lỗi của lần gửi trước đến. Nếu firewall chặn ICMP cần thiết, packet lớn bị drop mà sender không học được vì sao: đây là PMTU black hole. Không nên coi một lần `send()` thành công là bằng chứng packet vừa MTU toàn đường.

**DPLPMTUD** kiểm tra kích thước packet ở tầng packetization bằng probe và tín hiệu xác nhận end-to-end; cách này không phụ thuộc hoàn toàn vào ICMP. [RFC 8899](https://www.rfc-editor.org/rfc/rfc8899.html) áp dụng cho datagram transports và cập nhật hướng dẫn UDP trong RFC 8085. UDP cơ bản không có ACK, nên ứng dụng cần một response xác nhận probe. Gửi probe lớn nhưng không có cách biết receiver đã nhận sẽ không phân biệt được packet quá lớn với loss thông thường.

Một cập nhật mới là [UDP Options](https://www.rfc-editor.org/rfc/rfc9868.html) và [DPLPMTUD cho UDP Options](https://www.rfc-editor.org/rfc/rfc9869.html), chuẩn hóa năm 2025. Khi hai đầu hỗ trợ, Request/Response option có thể xác nhận probe và giúp ứng dụng tìm Maximum Packet Size; phần mở rộng này không có sẵn trên mọi host hay middlebox. Ghi rõ hỗ trợ và fallback trong thiết kế thay vì giả định mọi đường đều hiểu UDP Options.

## Giới hạn lý thuyết không phải payload nên gửi

Với IPv4 không options, giới hạn lý thuyết của UDP payload là 65.507 byte (`65.535 - 20 - 8`). Với IPv6 không extension headers và không dùng jumbogram, con số lý thuyết là 65.527 byte (`65.535 - 8`). Đây là giới hạn của trường độ dài, không phải kích thước an toàn qua Internet. Một datagram lớn thường phải fragment, dễ bị firewall/middlebox loại hoặc mất toàn bộ nếu một fragment thất lạc.

RFC 8085 khuyên ứng dụng dùng MTU mà IP cung cấp hoặc triển khai PMTUD; RFC 8900 giải thích vì sao IP fragmentation làm giao tiếp Internet mong manh và khuyến nghị protocol mới không phụ thuộc vào nó. Nếu một message logic lớn, ứng dụng có thể chia thành nhiều datagram nhỏ với message ID, số thứ tự, độ dài và giới hạn reassembly; cách đó cần xử lý duplicate, mất mảnh, timeout, memory cap và xác thực riêng.

## Truncation khác với mất do queue đầy

Nếu receive buffer nhỏ hơn datagram, một receive call có thể trả phần đầu và đánh dấu truncation. Trên Linux, `udp(7)` và `recvmsg(2)` mô tả cờ `MSG_TRUNC`; API khác có thể biểu diễn khác. Ứng dụng cần kiểm tra return value/flags và không parse message đã bị cắt như thể đầy đủ. Phần dư thường bị loại cùng lần nhận, không được trả ở lần đọc sau.

Nếu kernel receive queue đầy, packet thường bị drop trước khi ứng dụng gọi receive. Tăng buffer có thể hấp thụ burst ngắn, nhưng không sửa tình trạng tốc độ vào trung bình cao hơn tốc độ xử lý; cần giới hạn queue, đo drop và phản ứng congestion ở protocol ứng dụng.

## Tóm tắt

- MTU tính toàn IP packet; phải trừ IP header, UDP header, extension và tunnel overhead mới ra payload.
- Một UDP datagram bị IP fragment chỉ được giao sau khi đích ráp đủ tất cả mảnh.
- Fragment sau không có UDP port; mất một fragment thường làm mất cả datagram.
- Fragment state có thể bị lạm dụng để tiêu thụ tài nguyên hoặc làm policy filtering khác nhau giữa các thiết bị.
- PMTUD cổ điển dùng ICMP; DPLPMTUD xác nhận probe ở tầng packetization để tránh phụ thuộc hoàn toàn vào ICMP.
- RFC 9868/9869 bổ sung UDP Options và DPLPMTUD cho endpoint có hỗ trợ; đây không phải tính năng mặc định phổ quát.
- Giới hạn length field không phải payload Internet-safe; truncation và receive-queue drop là hai lỗi khác nhau.

## Tự kiểm tra

**Payload UDP 1.473 byte qua IPv4, MTU 1.500, không options. Tại sao có thể cần fragment dù ứng dụng gửi ít hơn 1.500 byte?** Packet còn có 20-byte IPv4 header và 8-byte UDP header: tổng `1.473 + 20 + 8 = 1.501` byte.

**Một fragment trong bộ ba bị mất nhưng hai fragment còn lại tới nơi. UDP trả hai phần dữ liệu đó cho ứng dụng không?** Không. Đích chưa có datagram hoàn chỉnh để chuyển lên UDP; khi timeout, nó bỏ bộ reassembly.

**Ứng dụng UDP gửi probe 1.400 byte nhưng không chờ bất kỳ response nào. Nó có thể biết probe qua đường thành công không?** Không. UDP không có ACK tích hợp; ứng dụng cần xác nhận end-to-end hoặc cơ chế tương đương để phân biệt probe thành công với packet bị mất.

## Đọc tiếp

Xem [IPv4 fragmentation: ID, offset và reassembly](/vi/notes/network/ipv4-fragmentation-details/) để tính cờ DF/MF, offset và cách định danh các mảnh IPv4.
