---
title: "Chẩn đoán interface và route trên Linux"
category: "Network"
tags: ["network", "linux", "routing", "diagnostics"]
description: "Lần theo interface, địa chỉ, bảng route và neighbor để tìm điểm gãy trước khi bắt packet."
updated: 2026-10-28
translationKey: "network/network-diagnostics-interfaces-routes"
---

Khi một kết nối không hoạt động, nên lần theo đường đi từ máy nguồn: interface có link không, địa chỉ và prefix đúng chưa, route chọn next hop nào, neighbor đã phân giải được chưa, rồi mới kiểm tra transport và ứng dụng. Cách này tránh quy mọi lỗi thành “DNS” hoặc “firewall”.

## Interface và địa chỉ

`ip link` xem interface, trạng thái và MTU; `ip addr` xem các địa chỉ/prefix; `ip -s link` cho bộ đếm RX/TX. `UP` là trạng thái bật interface ở phía quản trị, không tự chứng minh đã có carrier hoặc đường link sẵn sàng chuyển packet. Tùy loại interface, hãy kiểm tra cáp/switch, Wi-Fi association, VLAN, bridge hoặc interface cha ở lớp dưới. Bộ đếm error/drop là số tích lũy; so sánh hai lần đọc quanh thời điểm lỗi hữu ích hơn nhìn một con số đơn lẻ, và ý nghĩa cụ thể còn tùy driver/interface.

Địa chỉ có thể được cấu hình thủ công, DHCP hoặc IPv6 autoconfiguration. Kiểm tra prefix, địa chỉ trùng và địa chỉ nguồn được chọn. Với IPv6, `tentative` nghĩa là Duplicate Address Detection chưa xong; `dadfailed` cho biết phát hiện trùng thất bại; `deprecated` vẫn có thể còn hiệu lực nhưng không còn được ưu tiên cho kết nối mới. Trên máy có nhiều interface/địa chỉ, source address được chọn có thể không phải địa chỉ mong muốn.

## Route và next hop

`ip route` xem route IPv4; `ip -6 route` xem IPv6. Khi policy routing được cấu hình, kernel xét các rule theo priority để chọn bảng hoặc hành động; trong bảng được tra, route có prefix khớp dài nhất thường thắng, rồi route metric giúp phân xử các route tương đương. Vì vậy một route cụ thể trong bảng khác không tự thắng rule đã chọn bảng trước. Xem `ip rule` và `ip route show table all`; dùng `ip route get 203.0.113.7` để hỏi kết quả lookup thực tế cho đích đó, thay vì đoán từ danh sách route. Nếu rule phụ thuộc source, mark, interface hoặc VRF, đưa cùng điều kiện vào lệnh `ip route get`. ([ip-rule(8)](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [ip-route(8)](https://man7.org/linux/man-pages/man8/ip-route.8.html)).

Nếu đích nằm cùng subnet, máy thường phân giải địa chỉ link-layer của chính đích. Nếu ở mạng khác, nó phân giải MAC của gateway/next hop, không phải MAC của server cuối. `ip neigh` xem cache ARP/NDP gắn với một interface. `REACHABLE` vừa được xác nhận; `STALE` là entry còn dùng được nhưng cần xác minh lại khi dùng tiếp, nên tự nó không phải lỗi; `INCOMPLETE` đang phân giải; `FAILED` nghĩa là các lần probe không thành công. `DELAY` và `PROBE` là các bước đang kiểm tra lại neighbor. Khi route trả về `via 192.0.2.1 dev enp1s0`, có thể kiểm tra đúng neighbor bằng `ip neigh show to 192.0.2.1 dev enp1s0`.

```sh
ip -s link show dev enp1s0
ip rule show
ip route show table all
ip route get 203.0.113.7
ip neigh show to 192.0.2.1 dev enp1s0
```

`ip route get` cho biết kernel chọn đường cục bộ theo các đầu vào của lookup; nó không chứng minh packet tới được đích. Nếu route đã đúng mà neighbor gateway là `FAILED`, điều tra link/VLAN/gateway trước khi đổi DNS hay port ứng dụng.

## Tiếp tục theo tầng

Sau khi xác nhận route, dùng `ping` thận trọng: ICMP có thể bị chặn dù dịch vụ hoạt động. `tracepath`/`traceroute` gợi ý đường đi; `ss -tuna` cho socket; `curl -v` hoặc `nc` thử endpoint; `tcpdump` kiểm tra packet tại interface. So sánh packet ở hai đầu giúp xác định mất ở đường truyền hay ở host.

Giữ lại lệnh, interface, timestamp và kết quả. Cấu hình mạng có thể đổi theo NetworkManager, systemd-networkd, netplan hoặc công cụ khác; kiểm tra ai là nguồn cấu hình để tránh chỉnh runtime rồi bị ghi đè.

## Tự kiểm tra

**Vì sao `ip route show` chưa đủ để biết packet sẽ đi đâu?** Vì policy rule, source address, mark, VRF hoặc interface đầu vào có thể làm lookup dùng bảng khác; `ip route get` kiểm tra quyết định với các điều kiện cụ thể.

**Ping thất bại chứng minh host down?** Không; ICMP có thể bị lọc.

**Đích ngoài subnet cần ARP cho MAC của server cuối?** Thông thường máy chỉ cần MAC của next-hop gateway trên link cục bộ.

## Đọc tiếp

Khi interface và route đã đúng, packet capture giúp xem handshake, retransmission và lỗi transport.

## Tài liệu tham khảo

- Linux man-pages/iproute2: [`ip-link(8)`](https://man7.org/linux/man-pages/man8/ip-link.8.html), [`ip-address(8)`](https://man7.org/linux/man-pages/man8/ip-address.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html), [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html)
