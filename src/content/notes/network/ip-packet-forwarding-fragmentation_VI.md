---
title: "IP forwarding: từ route đến next hop"
category: "Network"
tags: ["network", "ip", "forwarding", "routing", "mtu"]
description: "Theo một IP packet qua host và router, từ route lookup đến next hop, interface và frame mới."
updated: 2026-10-28
sources:
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "Default Address Selection for IPv6 (RFC 6724)"
    url: "https://www.rfc-editor.org/rfc/rfc6724.html"
  - title: "Host Requirements (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "ip-route(8)"
    url: "https://man7.org/linux/man-pages/man8/ip-route.8.html"
translationKey: "network/ip-packet-forwarding-fragmentation"
---

IP chỉ hứa **cố gắng chuyển datagram** tới đích. Nó không tạo một kết nối có trạng thái ở các router, không bảo đảm packet tới nơi, đúng thứ tự hay chỉ xuất hiện một lần. Nếu ứng dụng cần reliability, nó phải dùng cơ chế ở tầng trên như TCP hoặc tự xây trong protocol của mình.

Khi đọc đường đi, hãy tách hai câu hỏi: **IP sẽ gửi packet về đâu tiếp theo?** và **link hiện tại cần frame gửi tới MAC nào?** Route quyết định next hop; Ethernet/Wi-Fi chỉ chở packet tới next hop trên một link.

## Router xử lý packet như thế nào?

Với packet cần forward, một router thường thực hiện các bước sau:

1. Kiểm tra header và xác định địa chỉ đích IP.
2. Áp dụng policy/routing table để tìm route phù hợp nhất.
3. Chọn next hop và interface ra; route kết nối trực tiếp có thể không cần router trung gian.
4. Nếu link cần địa chỉ lớp 2, tìm MAC của next hop trong neighbor table hoặc phân giải nó bằng ARP/IPv6 ND.
5. Giảm TTL IPv4 hoặc Hop Limit IPv6. Nếu giá trị hết, packet bị loại; router thường gửi ICMP Time Exceeded nếu policy cho phép.
6. Tạo frame lớp liên kết mới cho link ra. Router không chuyển tiếp nguyên frame nhận được.

Địa chỉ IP nguồn/đích thường giữ nguyên qua các router IP thông thường. NAT có thể sửa địa chỉ hoặc port; tunnel thêm header IP ngoài; một số routing extension có thể ảnh hưởng địa chỉ đích trong quá trình xử lý. Những thay đổi đó cần được nhận diện riêng, không nên nhầm với hành vi forwarding cơ bản.

## Route lookup: chọn prefix khớp cụ thể nhất

Forwarding table ánh xạ một đích hoặc prefix tới next hop, interface và các thuộc tính khác. Router chọn **longest-prefix match**: trong các route khớp địa chỉ đích, prefix có nhiều bit cố định nhất thắng.

Ví dụ, bảng có `10.0.0.0/8 via R1` và `10.20.0.0/16 via R2`. Đích `10.20.3.4` khớp cả hai, nhưng `/16` cụ thể hơn nên chọn R2. Route `0.0.0.0/0` hoặc `::/0` là default route: chỉ thắng khi không có route khớp cụ thể hơn. Nếu nhiều route cùng prefix length, metric, policy routing, ECMP và quy tắc của hệ điều hành/thiết bị có thể quyết định hoặc phân phối traffic.

Direct/on-link route đưa datagram tới một host trên link hiện tại; route có gateway đưa nó tới router kế tiếp. Route không nhất thiết mô tả toàn bộ con đường tới đích: mỗi router chỉ chọn bước tiếp theo từ vị trí của mình.

## IP packet và frame thay đổi ra sao qua các hop?

Giả sử máy A gửi tới server B qua router R1 rồi R2. IP destination thường vẫn là B trên các link. Nhưng frame trên A→R1 có destination MAC của R1; frame trên R1→R2 có destination MAC của R2; frame trên R2→B có destination MAC của B. Mỗi router đọc packet IP, chọn next hop mới và đóng gói lại cho link kế tiếp.

Switch chuyển frame trong một link/VLAN dựa trên MAC. Router kết thúc frame của link vào, xử lý IP header và tạo frame của link ra. Vì thế MAC nguồn/đích thường đổi ở từng hop, trong khi địa chỉ IP đầu-cuối thường không đổi.

## Host nhận hay forward packet?

Host nhận packet trước hết kiểm tra đích có phải địa chỉ local, broadcast hoặc multicast mà nó tham gia hay không. Packet dành cho host được chuyển tới protocol kế tiếp theo Protocol/Next Header. Packet không dành cho host chỉ được forward khi IP forwarding được bật; máy client thông thường loại packet đó. Nếu không tìm được route, thiết bị có thể gửi ICMP unreachable; firewall hoặc policy cũng có thể loại im lặng.

Trên Linux, `ip route get 203.0.113.10` hỏi kernel sẽ dùng route, interface và source nào cho một đích IPv4. Với IPv6 có thể dùng `ip -6 route get 2001:db8::10`; thêm `from <source>` khi cần kiểm tra một source address cụ thể. Đây là cách hữu ích để phân biệt lỗi route với lỗi phân giải neighbor hoặc firewall.

## Máy có nhiều interface và nhiều địa chỉ

Một host nhiều interface có thể có nhiều địa chỉ và nhiều route. Cần xem đồng thời route đã chọn, interface ra, source address, scope, trạng thái địa chỉ và policy lọc. Link-local IPv6 chỉ có ý nghĩa trên một link, vì vậy lệnh hoặc ứng dụng phải xác định interface/scope phù hợp.

**Strong host model** gắn chặt địa chỉ với interface sở hữu nó khi gửi/nhận; **weak host model** cho phép địa chỉ local được nhận hoặc dùng qua interface khác. Đây là hai cách mô tả hành vi, không phải nút chọn giống nhau trên mọi hệ điều hành. Hành vi thật phụ thuộc OS, cấu hình, firewall và policy routing; không nên dựa vào giả định mặc định mà chưa kiểm tra máy đang chạy.

Khi ứng dụng không chọn source address, hệ điều hành chọn một địa chỉ phù hợp với route và destination. IPv6 có quy tắc mặc định trong RFC 6724: xét khả năng dùng được, scope, địa chỉ preferred hay deprecated, nhãn policy, interface và prefix chung; quản trị viên hoặc ứng dụng có thể điều chỉnh policy. Khi DNS trả nhiều địa chỉ, thứ tự thử IPv4/IPv6 còn do thuật toán ứng dụng quyết định. Vì vậy “có route tới server” chưa bảo đảm connection dùng đúng source hoặc đúng address family.

## Fragmentation và kích thước packet

Nếu IPv4 datagram lớn hơn MTU của link ra, router có thể chia nó thành fragments khi cờ DF không cấm và thiết bị cho phép. Đích mới lắp datagram; mất một fragment có thể làm cả datagram không dùng được. IPv6 router không fragment packet đang forward: nguồn nhận ICMPv6 Packet Too Big, giảm kích thước hoặc chủ động tạo Fragment header khi protocol cần.

Trong hệ thống hiện nay, thiết kế thường cố tránh IP fragmentation ngoài dự kiến bằng PMTUD/PLPMTUD và packet sizing phù hợp. ICMP lỗi cần thiết phải tới được sender; chặn chúng có thể làm handshake nhỏ chạy nhưng dữ liệu lớn bị treo. Xem [IPv4 fragmentation](/vi/notes/network/ipv4-fragmentation-details/) và [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/) để lần từng bước.

## Tóm tắt

- Route lookup chọn next hop cho mỗi chặng; nó không lưu cả đường đi đầu-cuối trong mỗi packet.
- Longest-prefix match chọn route khớp cụ thể nhất; metric/policy xử lý các trường hợp còn hòa.
- Router giảm TTL/Hop Limit, rồi tạo frame mới cho interface ra.
- MAC destination hướng tới next hop của link hiện tại; IP destination thường vẫn là host cuối.
- Host chỉ forward packet không dành cho mình khi được cấu hình làm router.
- Multi-homing cần kiểm tra route, source address, interface, scope và policy cùng nhau.
- MTU nhỏ có thể dẫn tới ICMP, PMTUD hoặc fragmentation; IPv6 router không fragment.

## Tự kiểm tra

**Đích là `10.20.3.4`; route `/8` và `/16` cùng khớp. Route nào thắng?** `/16`, vì dài và cụ thể hơn.

**Sau router đầu tiên, Ethernet destination có còn là MAC của host nguồn?** Không. Mỗi link dùng MAC của next hop trên link đó.

**Máy có địa chỉ local trên một interface thì luôn nhận packet gửi tới địa chỉ đó từ mọi interface?** Không; còn phụ thuộc host model, OS và policy.

**Nếu IPv6 packet quá lớn cho link tiếp theo, router chia nó thành mảnh?** Không. Router báo Packet Too Big; sender điều chỉnh packet hoặc tự phân mảnh theo yêu cầu.

## Đọc tiếp

Để xem từng bit của header và checksum, đọc [header IPv4 và IPv6](/vi/notes/network/ipv4-header-and-options/).
