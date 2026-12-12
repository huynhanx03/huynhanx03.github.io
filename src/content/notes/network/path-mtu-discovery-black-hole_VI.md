---
title: "Path MTU Discovery: packet lớn qua được đường nhỏ"
category: "Network"
tags: ["network", "ip", "mtu", "tcp", "udp"]
description: "Theo dõi cách TCP chọn kích thước segment, cách ICMP và probe tìm PMTU, và cách chẩn đoán black hole mà không nhầm MSS với MTU."
updated: 2026-10-28
sources:
  - title: "Path MTU Discovery for IPv4 (RFC 1191)"
    url: "https://www.rfc-editor.org/rfc/rfc1191.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
  - title: "Packetization Layer Path MTU Discovery (RFC 4821)"
    url: "https://www.rfc-editor.org/rfc/rfc4821.html"
  - title: "Packetization Layer Path MTU Discovery for Datagram Transports (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
  - title: "TCP Options and Maximum Segment Size (RFC 6691)"
    url: "https://www.rfc-editor.org/rfc/rfc6691.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
translationKey: "network/path-mtu-discovery-black-hole"
---

Một interface có MTU 1500 chỉ cho biết link nối trực tiếp với interface đó chở được packet IP lớn đến đâu. Packet đi qua nhiều link, tunnel và router; chỉ một đoạn nhỏ hơn cũng có thể giới hạn cả đường. **Path MTU (PMTU)** là kích thước packet IP lớn nhất mà đường đi hiện tại có thể chuyển mà không cần router chia packet.

Khi sender gửi packet lớn hơn PMTU, một router có thể loại packet. Gói nhỏ vẫn đi qua nên bắt tay TCP thành công; lỗi chỉ lộ ra khi ứng dụng gửi response lớn, tải file hoặc bắt đầu truyền dữ liệu dài. Nếu sender không nhận được thông tin cần để giảm kích thước và cứ gửi lại packet quá lớn, kết nối có thể trông như bị treo. Ta gọi tình huống này là **PMTU black hole**.

## Ba con số trả lời ba câu hỏi khác nhau

- **Interface MTU**: packet IP tối đa trên một link cụ thể.
- **PMTU**: packet IP tối đa trên toàn đường đi hiện tại.
- **MSS**: số byte TCP data tối đa receiver cho phép trong một segment.

TCP dùng MSS mà peer quảng bá như một giới hạn nhận, nhưng vẫn phải giữ packet trong PMTU. Một cách tính hữu ích cho mỗi packet là:

TCP data tối đa = min(MSS peer quảng bá, PMTU − IP header thực tế − TCP header thực tế)

Các header thực tế có thể dài hơn phần cơ bản vì TCP options, IPv4 options hoặc IPv6 extension headers. MSS không gồm các header đó.

## Tính kích thước trên một đường có PPPoE

Sách dùng ví dụ Ethernet MTU 1500 byte. PPPoE cộng 6 byte header và PPP cộng 2 byte, nên MTU của link PPPoE là 1500 − 6 − 2 = 1492 byte.

Nếu packet là IPv4 với header cơ bản 20 byte và TCP header cơ bản 20 byte, payload TCP tối đa ở MTU 1492 là 1492 − 20 − 20 = 1452 byte. Nếu segment đó mang thêm 12 byte TCP options, data tối đa còn 1492 − 20 − 32 = 1440 byte. Phép trừ header options xảy ra khi sender tạo packet; không nên nhầm nó với việc peer quảng bá một MSS khác.

Đường đi có thể đổi sau khi kết nối mở, và đường đi ngược lại có thể có PMTU khác. Vì vậy MSS trong SYN không phải phép đo cuối cùng của cả hai hướng.

## PMTUD dựa trên ICMP

Với IPv4, sender TCP thường gửi packet có cờ DF để router không phân mảnh packet trên đường đi. Nếu packet quá lớn cho một link, router loại packet và có thể gửi ICMP Destination Unreachable, Fragmentation Needed, kèm MTU của hop kế tiếp. TCP hạ kích thước data trong segment rồi truyền lại.

Trong IPv6, router trung gian không phân mảnh packet. Nếu packet vượt PMTU, router gửi ICMPv6 Packet Too Big; host nguồn phải xử lý, thường bằng cách giảm lượng dữ liệu đóng trong mỗi packet. IPv6 cho phép nguồn tạo Fragment header trong một số tình huống, nhưng router không chia packet thay nguồn. PMTUD áp dụng cho từng đường và từng hướng truyền có thể không giống nhau.

Sách minh họa bằng một link có MTU cố tình hạ xuống 288 byte. Trong capture, sender ban đầu phát IPv4 packet dài 588 byte, gồm 536 byte data, 20 byte IPv4 header và 32 byte TCP header có options. Router báo MTU 288. Packet tiếp theo mang 236 byte data: 288 − 20 − 32 = 236. Nó vừa link mà không cần router fragment. Đây là phép tính của một thí nghiệm cụ thể; MTU 288 và các sysctl trong ví dụ không phải cấu hình mặc định để chép vào máy khác.

## Khi ICMP không tới: black hole

PMTUD cổ điển chỉ giúp TCP giảm packet khi thông báo ICMP liên quan đến packet đang gửi tới được sender. Firewall hoặc tunnel cấu hình sai có thể chặn Fragmentation Needed hay Packet Too Big. Kết quả thường khó nhận ra:

1. SYN và SYN-ACK nhỏ đi qua nên TCP bắt tay thành công.
2. Sender bắt đầu gửi segment lớn hơn PMTU.
3. Router loại packet và gửi ICMP, nhưng ICMP bị chặn trên đường về.
4. Sender không biết cần giảm segment size, retransmit packet lớn, còn ứng dụng chờ.

Nếu hai endpoint chuyển sang đường khác, PMTU cache cũ hoặc route bất đối xứng cũng có thể làm dấu hiệu thay đổi. Một ứng dụng có thể hoạt động qua IPv4 nhưng thất bại qua IPv6 vì hai stack dùng đường, chính sách firewall hoặc ICMP khác nhau.

## PLPMTUD: thử kích thước bằng phản hồi ở tầng packetization

TCP có thể dùng PLPMTUD (Packetization Layer Path MTU Discovery) để thử một packet lớn hơn và suy ra packet có đi qua hay không từ tiến triển của giao thức, thay vì phụ thuộc hoàn toàn vào ICMP. RFC 4821 mô tả phương pháp này cho TCP và đã được RFC 8899 cập nhật. RFC 8899 cũng định nghĩa DPLPMTUD cho các dịch vụ datagram; điều này không có nghĩa mọi ứng dụng UDP tự động có PMTUD. Tầng packetization phải có cách xác định probe đã được peer nhận, chẳng hạn ACK hoặc cơ chế xác nhận của chính giao thức.

ICMP PTB vẫn là thông tin hữu ích. Probe ở tầng packetization bổ sung một đường kiểm tra khi ICMP bị lọc hoặc không đáng tin; nó không phải lý do để chặn mọi ICMP.

## Kiểm tra một black hole theo từng lớp

Bắt đầu bằng việc so sánh trường hợp packet nhỏ và lớn:

| Quan sát | Điều cần kiểm tra |
| --- | --- |
| Handshake thành công, response lớn bị đứng | Packet lớn có retransmit không; Fragmentation Needed/PTB có bị chặn không |
| Đi trực tiếp được nhưng qua VPN lỗi | MTU inner, overhead tunnel và route qua VPN |
| Một chiều truyền được, chiều kia treo | PMTU, route và ICMP theo từng hướng |
| IPv4 và IPv6 có kết quả khác nhau | Route, extension/encapsulation và chính sách ICMP riêng cho mỗi stack |

Trên Linux, có thể kiểm tra interface và route bằng <code>ip link show dev eth0</code> và <code>ip route get &lt;địa-chỉ-đích&gt;</code>. <code>tracepath -4 &lt;địa-chỉ-đích&gt;</code> hoặc <code>tracepath -6 &lt;địa-chỉ-đích&gt;</code> có thể cho manh mối, nhưng kết quả không đầy đủ nếu thiết bị chặn ICMP. Packet capture có thể tìm ICMP lỗi và retransmission, ví dụ <code>tcpdump -ni eth0 'icmp or icmp6'</code>; cần kiểm tra phía sender có thật sự nhận được thông báo không. Trên Linux, <code>ss -ti</code> có thể bổ sung một số metric của socket TCP; trường hiển thị tùy kernel và iproute2, nên không thay cho việc kiểm tra route và ICMP. Ping payload lớn chỉ là phép thử bổ sung, vì ICMP Echo và TCP/UDP có thể đi qua policy khác nhau.

Chỉ giảm interface MTU, tunnel MTU hoặc clamp MSS sau khi đã xác định đường nghẽn. MSS clamping có thể giúp TCP qua một tunnel đã biết, nhưng không sửa packet UDP hay QUIC. Chặn toàn bộ ICMP thường làm mất chính thông tin giúp phát hiện packet quá lớn.

## ICMP giả và kiểm tra tính liên quan

Một ICMP PTB giả có thể quảng bá MTU nhỏ bất thường, khiến TCP dùng segment nhỏ và giảm hiệu năng. TCP stack cần kiểm tra thông báo có liên quan đến kết nối thật hay không. Một cách kiểm tra quan trọng là đối chiếu 4-tuple của packet được trích dẫn và sequence number của nó với dữ liệu đang “bay” — đã gửi nhưng chưa được ACK. Một thông báo cũ hoặc không khớp kết nối không nên tự động thay đổi trạng thái TCP. RFC 5927 phân tích các kiểu tấn công ICMP này.

## Tự kiểm tra

**Máy có interface MTU 1500. Có thể kết luận TCP data mỗi segment luôn là 1460 byte?** Không. 1460 chỉ xuất phát từ PMTU 1500 trừ hai header IPv4/TCP cơ bản; đường nhỏ hơn hoặc header options làm payload giảm.

**Trong capture, handshake thành công nhưng packet 588 byte liên tục mất ở link MTU 288. Router báo ICMP đúng nhưng sender không thấy ICMP. Đâu là khả năng phù hợp?** PMTU black hole: ICMP cần cho PMTUD không tới sender, nên sender chưa giảm kích thước.

**PLPMTUD có nghĩa ta nên bỏ qua Packet Too Big?** Không. ICMP vẫn báo nút thắt; probe tầng packetization giúp xác nhận đường đi ngay cả khi tín hiệu ICMP không đủ.

## Đọc tiếp

Xem [TCP options](/vi/notes/network/tcp-options-mss-window-scaling/) để hiểu MSS và các option trong SYN, rồi đọc [TCP connection attacks](/vi/notes/network/tcp-connection-attacks-and-defenses/) để xem vì sao ICMP PTB cần được xác thực theo ngữ cảnh.
