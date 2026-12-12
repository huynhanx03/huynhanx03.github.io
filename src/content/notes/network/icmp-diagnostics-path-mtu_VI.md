---
title: "ICMP, ping, traceroute và Path MTU Discovery"
category: "Network"
tags: ["network", "icmp", "diagnostics", "pmtud"]
description: "Hiểu ICMP giúp IP báo tình trạng, đọc kết quả ping/traceroute và tìm lỗi packet lớn bị mất trên đường truyền."
updated: 2026-10-28
sources:
  - title: "Internet Control Message Protocol (RFC 792)"
    url: "https://www.rfc-editor.org/rfc/rfc792.html"
  - title: "Requirements for Internet Hosts — Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "ICMP Router Discovery Messages (RFC 1256)"
    url: "https://www.rfc-editor.org/rfc/rfc1256.html"
  - title: "Internet Control Message Protocol (ICMPv6) (RFC 4443)"
    url: "https://www.rfc-editor.org/rfc/rfc4443.html"
  - title: "Recommendations for Filtering ICMPv6 Messages in Firewalls (RFC 4890)"
    url: "https://www.rfc-editor.org/rfc/rfc4890.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
  - title: "Datagram Packetization Layer Path MTU Discovery (RFC 8899)"
    url: "https://www.rfc-editor.org/rfc/rfc8899.html"
translationKey: "network/icmp-diagnostics-path-mtu"
---

Một kết nối có thể bắt tay thành công nhưng đứng lại khi truyền file hoặc response lớn. Khi đó, chỉ kiểm tra ứng dụng thường chưa đủ: packet có thể bị loại ở một router, còn thông báo cho biết lý do lại không tới được máy gửi. ICMP là một trong những cách IP báo tình trạng như vậy.

## ICMP đứng ở đâu?

ICMP được đóng gói bên trong IP. IPv4 đánh dấu payload này bằng Protocol `1`; IPv6 dùng Next Header `58`. Một ICMP message có Type để chỉ nhóm chức năng, Code để nói rõ nguyên nhân, và checksum để phát hiện hỏng dữ liệu. Checksum ICMPv6 còn tính pseudo-header IPv6, nhờ vậy message được gắn với địa chỉ nguồn và đích của packet.

ICMP không biến IP thành giao thức giao nhận đáng tin cậy. Packet bị loại do nghẽn hàng đợi thường không tạo ra một ICMP error tương ứng; cả ICMP lẫn packet đang mang dữ liệu đều có thể mất hoặc bị lọc. Tầng transport và ứng dụng vẫn phải có cách chịu mất gói, timeout và thử lại.

Có thể chia message thành hai nhóm lớn: **error** cho biết IP không thể xử lý hoặc chuyển tiếp packet như dự định; **informational/control** phục vụ các trao đổi như Echo, Neighbor Discovery và quản lý multicast. Riêng ICMPv6 còn là kênh cho nhiều chức năng cần thiết để IPv6 hoạt động, nên không thể xem nó như phần phụ chỉ dùng cho `ping`.

Khi gửi error, node thường kèm header của packet gây lỗi và phần đầu dữ liệu gốc. Máy nhận dùng phần trích dẫn này để tìm protocol, địa chỉ và port của flow liên quan. Nhờ vậy kernel mới có thể chuyển lỗi đến đúng socket hoặc cập nhật thông tin đường đi. ICMP extension có thể bổ sung dữ liệu như interface hay nhãn MPLS, nhưng không phải mọi loại error hoặc thiết bị đều hỗ trợ phần mở rộng đó.

## Ping kiểm tra điều gì?

`ping` gửi ICMP Echo Request rồi chờ Echo Reply. Trong ICMPv4, hai message này lần lượt có Type `8` và `0`; trong ICMPv6, chúng là `128` và `129`. Identifier giúp phân biệt những tiến trình `ping` đang chạy; Sequence Number giúp nhận ra reply bị mất, lặp hoặc về sai thứ tự. Nếu request có payload, reply trả lại payload đó để chương trình đối chiếu.

Thời gian từ lúc gửi request đến lúc nhận reply là **round-trip time (RTT)**. Nó gộp thời gian đi, thời gian về và xử lý ở hai đầu; nó không cho biết riêng độ trễ một chiều.

Giả sử `ping` tới gateway trả lời đều trong vài mili giây, nhưng kết nối HTTPS tới một máy chủ lại timeout. Kết quả ping chỉ cho thấy Echo qua một đường và một policy cụ thể đang hoạt động. Nó chưa chứng minh DNS phân giải đúng, TCP port mở, TLS hoàn tất hay ứng dụng trả lời. Firewall có thể cho Echo đi qua nhưng chặn HTTPS, hoặc làm điều ngược lại.

Vì thế hãy xem ping là một phép thử nhỏ có ích, không phải phán quyết về toàn bộ kết nối. Ping broadcast IPv4 cũng có thể khiến nhiều máy cùng trả lời; không dùng tùy tiện vì nó tạo thêm traffic trên cả broadcast domain.

## Traceroute hé lộ từng bước như thế nào?

Traceroute gửi các probe với TTL của IPv4 hoặc Hop Limit của IPv6 tăng dần. Router giảm giá trị này khi chuyển tiếp. Khi giá trị hết trước khi packet tới đích, router thường loại packet và gửi ICMP Time Exceeded về nguồn. Probe có TTL 1 thường làm lộ hop đầu; probe có TTL 2 đi xa hơn một hop, rồi quá trình tiếp tục.

Một dòng như `1 192.0.2.1 2.3 ms` có nghĩa probe nhận được phản hồi gắn với hop đầu, có địa chỉ nguồn `192.0.2.1`, với RTT đo được khoảng 2.3 ms. Nếu thấy `*`, công cụ chưa nhận được phản hồi đúng hạn. Router có thể không trả lời, firewall có thể lọc message, hoặc control plane đang rate-limit; dấu `*` không chứng minh router đó đã loại mọi traffic tới đích.

Khi probe đến đích, phản hồi kết thúc trace phụ thuộc loại probe: UDP tới port không có ứng dụng có thể nhận Port Unreachable; ICMP Echo có thể nhận Echo Reply; TCP-based trace có thể nhận phản hồi TCP. Các công cụ có thể chọn probe và port khác nhau, nên hai kiểu traceroute có thể đi qua policy khác. ECMP cũng có thể chọn đường khác giữa các probe. Đường về của ICMP reply có thể không giống đường đi của probe.

Trên Linux, `tracepath -4 <đích>` và `tracepath -6 <đích>` có thể giúp quan sát route cùng thông tin MTU; `traceroute` cũng có tùy chọn chọn kiểu probe. Kết quả phụ thuộc phiên bản công cụ, quyền truy cập và policy mạng. Packet capture ở hai đầu giúp biết probe đã rời máy chưa và message trả lời có quay về không.

## IPv4 Router Discovery xuất hiện ở đâu?

ICMPv4 còn định nghĩa Router Discovery riêng: host gửi Router Solicitation type `10`, router gửi Router Advertisement type `9` để thông báo địa chỉ và mức ưu tiên. Đây là cơ chế khác với RS/RA trong ICMPv6. Trong mạng IPv4 hiện nay, default gateway thường được cấu hình tĩnh hoặc nhận qua DHCP; Router Discovery ít gặp hơn, nhưng có thể nhận diện khi đọc packet capture hoặc tài liệu giao thức cũ. Đừng nhầm ICMPv4 type `9` với ICMPv6 Router Advertisement type `134`.

## Packet lớn liên quan gì đến ICMP?

MTU của card mạng chỉ mô tả link đầu tiên. Trên đường có thể có một link nhỏ hơn hoặc tunnel phải dành chỗ cho header bổ sung. Nếu packet vượt **Path MTU (PMTU)**, router không thể đưa nó qua link kế tiếp theo cách sender yêu cầu.

Trong IPv4, router có thể gửi Destination Unreachable type 3/code 4, thường gọi là *Fragmentation Needed*, khi cờ DF ngăn router chia packet. Trong IPv6, router gửi Packet Too Big (PTB), type 2; router không fragment packet đang chuyển tiếp. Sender dùng MTU được báo để giảm kích thước packet. Nếu PTB hoặc Fragmentation Needed bị chặn, kết nối nhỏ có thể chạy trong khi dữ liệu lớn bị treo: đó là **PMTU black hole**.

Ví dụ, TCP handshake dùng packet nhỏ nên thành công. Sau đó server gửi segment lớn hơn một MTU ẩn bên trong VPN; router bỏ segment và phát PTB, nhưng firewall chặn PTB. Sender không biết phải giảm kích thước, nên retransmit dữ liệu lớn còn người dùng chỉ thấy trang tải mãi. Xem [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/) để theo dõi PMTUD, PLPMTUD và quy trình chẩn đoán.

## Vì sao cần ICMPv6 cho nhiều việc khác?

IPv6 dùng ICMPv6 cho Router Solicitation/Advertisement để tìm router và nhận cấu hình; Neighbor Solicitation/Advertisement để tìm địa chỉ link-layer và duy trì reachability; MLD để quản lý multicast membership. Các chức năng này nằm ở những note riêng: [ARP và Neighbor Discovery](/vi/notes/network/arp-and-neighbor-discovery/) giải thích NS/NA, RS/RA và cache; [IGMP/MLD](/vi/notes/network/multicast-membership-igmp-mld/) giải thích membership multicast.

Do đó, firewall không nên chặn toàn bộ ICMPv6 theo một luật chung. Policy cần tính đến vai trò của thiết bị: host, router, firewall biên hay switch bridge; loại message; hướng đi; và phạm vi link hay transit. Có thể giới hạn Echo theo nhu cầu, nhưng vẫn phải để các message cần cho PMTUD và hoạt động IPv6 đi qua đúng đường. [Note về ICMP error](/vi/notes/network/icmp-errors-and-rate-limits/) phân tích Type/Code, rate limit và cách lọc an toàn hơn.

## Tự kiểm tra

**Ping thành công nhưng ứng dụng không kết nối được. Ta đã biết điều gì?** Ta biết Echo qua đường và policy đang thử có phản hồi. Ta chưa biết DNS, port ứng dụng, TLS hay server khỏe; cần kiểm tra từng bước của flow ứng dụng.

**Traceroute hiện `*` ở hop 3. Có thể kết luận hop đó làm rơi packet tới đích không?** Chưa. Nó có thể chỉ không trả lời probe hoặc rate-limit ICMP. Hãy so sánh probe ở các hop sau và kiểm tra traffic ứng dụng riêng.

**IPv6 truy cập được bằng packet nhỏ nhưng truyền dữ liệu lớn bị treo. Thông điệp nào cần kiểm tra đầu tiên?** Kiểm tra ICMPv6 Packet Too Big và đường quay về sender. Router cần báo packet quá lớn để sender hạ kích thước; chặn PTB có thể tạo PMTU black hole.

Điểm mấu chốt là phân biệt **đường của probe** với **đường của ứng dụng**. ICMP cung cấp bằng chứng hữu ích, nhưng phải đọc nó cùng loại packet, trạng thái flow và policy trên đường đi.
