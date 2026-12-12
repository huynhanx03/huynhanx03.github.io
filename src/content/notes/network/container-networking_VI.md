---
title: "Container networking: namespace, bridge và port mapping"
category: "Network"
tags: ["network", "containers", "bridge", "nat"]
description: "Theo gói từ container network namespace qua veth/bridge tới host, NAT và mạng bên ngoài."
sources:
  - title: "Bridge network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/bridge/"
  - title: "Port publishing and mapping: Docker documentation"
    url: "https://docs.docker.com/engine/network/port-publishing/"
  - title: "Network namespaces, Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/network_namespaces.7.html"
  - title: "Virtual Ethernet Device, Linux manual page"
    url: "https://man7.org/linux/man-pages/man4/veth.4.html"
  - title: "Packet filtering and firewalls: Docker documentation"
    url: "https://docs.docker.com/engine/network/packet-filtering-firewalls/"
  - title: "Networking on Docker Desktop"
    url: "https://docs.docker.com/desktop/features/networking/"
  - title: "Rootless mode: Docker documentation"
    url: "https://docs.docker.com/engine/security/rootless/"
  - title: "Rootless networking troubleshooting: Docker documentation"
    url: "https://docs.docker.com/engine/security/rootless/troubleshoot/"
  - title: "Host network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/host/"
  - title: "Container Network Interface specification"
    url: "https://github.com/containernetworking/cni/blob/main/SPEC.md"
  - title: "Overlay network driver: Docker documentation"
    url: "https://docs.docker.com/engine/network/drivers/overlay/"
updated: 2026-10-29
translationKey: "network/container-networking"
---

Trong một mạng kiểu bridge, mỗi container thường có network namespace riêng. Runtime nối namespace đó vào host bằng một datapath như veth và bridge, rồi cấu hình routing, NAT và firewall policy theo chế độ mạng. Đây là mô hình phổ biến chứ không phải điều kiện bắt buộc của mọi container: chế độ host networking có thể dùng chung network namespace với host.

## Veth và bridge

Network namespace tách một phần trạng thái mạng của kernel. Vì vậy hai container có thể cùng thấy interface tên `eth0`, nhưng tên giống nhau không có nghĩa là chúng dùng chung thiết bị hay bảng định tuyến.

| Trạng thái mạng | Điều namespace tách riêng |
| --- | --- |
| Thiết bị và địa chỉ | Interface cùng địa chỉ IPv4/IPv6 mà namespace nhìn thấy. |
| Chuyển tiếp | Bảng route và trạng thái neighbor dùng để tìm next hop. |
| Lọc và cấu hình | Firewall rules và nhiều tham số cấu hình mạng. |
| Socket | Không gian port của socket TCP/UDP; cùng một port có thể được bind trong hai namespace khác nhau. |

Một veth pair là hai đầu Ethernet ảo nối trực tiếp: packet gửi vào một đầu được nhận ở đầu kia. Runtime thường đặt một đầu trong namespace container, đầu còn lại ở host. Nếu một đầu bị đưa xuống, trạng thái link của cặp cũng xuống. Bridge Linux nối nhiều cổng ở lớp 2 và chuyển frame theo địa chỉ MAC đã học; bridge không tự sửa địa chỉ IP hay thay thế thao tác routing.

Trên Linux host chạy Docker rootful với bridge network, Docker thường tạo một bridge ở host, nối mỗi container qua một veth pair và dùng masquerading cho outbound traffic. Với cấu hình mặc định, các container cùng một user-defined bridge có thể trao đổi trực tiếp; Docker cũng cung cấp DNS theo tên hoặc alias trên kiểu mạng này. Các bridge network khác nhau được cô lập theo policy của Docker, trừ các luồng được cho phép như port đã publish. Subnet container bị trùng subnet VPN/LAN có thể làm route chọn nhầm đường; hãy dành các dải không xung đột.

Hình 17-1 trong *How Linux Works* vẽ ba ranh giới cần nhìn: `eth0` của container nằm trong network namespace riêng; một đầu veth nối nó với peer trên host; peer đó nối vào bridge `docker0` trong subnet container. Bridge chuyển frame giữa các port cùng mạng lớp 2. Khi packet được gửi tới gateway của bridge để đi ra mạng khác, host xử lý routing và có thể áp dụng NAT/masquerade; bridge không tự đổi địa chỉ IP.

### Theo một gói đi ra rồi quay về

Giả sử Linux host chạy Docker rootful, container có `172.18.0.5/16`, gateway là `172.18.0.1`, địa chỉ NIC ngoài của host là `192.0.2.10`, và ứng dụng mở kết nối tới `203.0.113.20:443`. Không có route tùy chỉnh hay port collision trong ví dụ. Đường đi outbound là:

| Bước | Nơi packet được xử lý | Điều xảy ra |
| --- | --- | --- |
| 1 | Network namespace container | Đích nằm ngoài `172.18.0.0/16`, nên route chọn gateway `172.18.0.1`. Packet vẫn giữ IP đích `203.0.113.20`. |
| 2 | Veth và bridge trên host | Frame tới MAC của gateway đi qua veth; bridge chuyển frame tới giao diện L3 của host. |
| 3 | IP stack của host | Host tra route tới `203.0.113.20` và chọn NIC ngoài. Nếu bật masquerading, source IP được đổi từ `172.18.0.5` sang `192.0.2.10`; conntrack lưu mapping của luồng. |
| 4 | Router và server | Packet đi tiếp qua mạng bên ngoài. Router trên đường không cần biết địa chỉ container private nếu source đã được dịch. |
| 5 | Chiều trả lời | Response về địa chỉ host khớp state NAT; host khôi phục destination `172.18.0.5`, tra route và gửi qua bridge/veth vào namespace đúng. |

Các địa chỉ trên chỉ để lần theo cơ chế. NAT có thể đổi cả port nguồn nếu cần phân biệt hai luồng, nên không nên xem số port ban đầu luôn được giữ lại. Nếu hai container nằm cùng subnet trên cùng bridge, container gửi frame thẳng tới MAC của nhau; luồng đó không cần đi qua gateway hay masquerade ra ngoài.

## NAT và port publishing

Outbound masquerading và inbound port publishing là hai chiều khác nhau. Với lệnh Docker `-p 8080:80`, host port `8080` được chuyển tới port `80` trong container; nếu không chỉ rõ host IP, Docker mặc định publish trên mọi địa chỉ host. Muốn chỉ mở cho chính host truy cập, có thể bind `127.0.0.1`, nhưng giới hạn đó phụ thuộc phiên bản: trước Docker Engine 28.0.0, một host khác cùng đoạn Layer 2 vẫn có thể chạm vào một số port được bind localhost.

Trong Docker bridge, publish port yêu cầu Docker cấu hình đường chuyển tiếp và firewall rules. NAT thay địa chỉ/port để luồng tới được endpoint đích; firewall policy quyết định luồng nào được phép qua. Vì thế “đã publish” không chứng minh process đang listen, health check đang pass, hay chỉ có đúng nhóm client dự kiến mới tiếp cận được. Docker hiện cũng hỗ trợ routed gateway mode: khi dùng mode này, luồng được phép có thể đi trực tiếp tới IP container, không cần NAT, nhưng mạng bên ngoài phải có route tới subnet đó và firewall vẫn quyết định port nào mở.

Container IP có thể thay đổi khi recreate; service discovery nên dựa tên/service network hoặc control plane thay vì hard-code IP lâu dài.

`host` network mode không tạo một địa chỉ mạng riêng cho container: container dùng network stack của host, và tùy chọn `-p` không có tác dụng. Rootless Docker lại chạy daemon trong user namespace; đường mạng và port forwarding có thể do RootlessKit cùng driver như `slirp4netns` hoặc `pasta` thực hiện. Khả năng giữ source IP và cách publish port phụ thuộc driver, cấu hình và phiên bản.

Trên Docker Desktop cho macOS, Docker Engine chạy bên trong một Linux VM nhẹ. Bridge, veth và IP container nằm bên trong VM; trên macOS, port được publish đi qua backend của Docker Desktop. Vì vậy không thể mặc định sẽ thấy `docker0` hay veth của Linux trực tiếp trên giao diện mạng của macOS.

## Overlay và nhiều host

Overlay tạo một mạng logic trên nhiều host bằng cách đóng gói packet bên trong packet truyền qua underlay. Header bổ sung làm giảm MTU hữu dụng; nếu hai đầu không thống nhất MTU hoặc xử lý Path MTU Discovery không đúng, packet nhỏ có thể chạy nhưng packet lớn bị treo hoặc rớt. Một số overlay có tùy chọn mã hóa riêng, nhưng tên “overlay” tự nó không đảm bảo payload đã được mã hóa.

CNI (Container Network Interface) không phải một kiểu datapath như bridge hay overlay. Đây là giao thức plugin giữa container runtime và chương trình cấu hình mạng: runtime gọi plugin để thêm, kiểm tra hoặc gỡ một attachment; plugin mới quyết định interface, địa chỉ, route và policy cụ thể. Vì thế thấy một cluster dùng CNI chưa đủ để suy ra nó tạo bridge, tunnel hay một loại overlay nào.

Khi debug, bắt đầu bằng việc xác định runtime và mode mạng. Sau đó lần từng chặng: địa chỉ và route bên trong namespace; trạng thái cặp veth và bridge; route và neighbor ở host; NAT/conntrack cùng firewall policy; cuối cùng là process có listen đúng địa chỉ/port hay không. Với overlay, kiểm tra cả đường underlay và MTU. Với Docker Desktop, nhớ rằng một phần đường đi nằm trong VM và backend của Desktop.

## Tóm tắt

- Network namespace tách thiết bị, route, neighbor, firewall rules và không gian port của socket.
- Veth nối hai network namespace; bridge chuyển frame giữa các cổng lớp 2.
- Host routing, NAT và firewall là các bước riêng; port publishing không đồng nghĩa ứng dụng khỏe.
- IP container có thể đổi; dùng service discovery.
- Rootless, host mode và Docker Desktop có thể có đường đi khác bridge rootful.
- Overlay thêm header và ảnh hưởng MTU; CNI chỉ định nghĩa giao diện gọi plugin.

## Tự kiểm tra

**Container có IP private nghĩa là không thể truy cập từ ngoài?** Không. Host có thể publish port bằng NAT/proxy, hoặc mạng có thể route trực tiếp tới IP container; firewall và route quyết định client nào thực sự tới được.

**Hai container cùng bridge có cần NAT để nói chuyện không?** Thường không: nếu cùng subnet, chúng phân giải MAC của nhau và trao đổi frame trong bridge. Đường ra mạng ngoài mới đi qua gateway của host.

**Port publish đồng nghĩa ứng dụng khỏe?** Không. Nó chỉ tạo đường mạng tới port; process có thể chưa listen hoặc trả lỗi ứng dụng.

**Vì sao `docker0` không xuất hiện trên Mac dù container chạy?** Với Docker Desktop, Docker Engine và bridge nằm trong Linux VM; backend Desktop chuyển traffic giữa VM và macOS.

**Overlay MTU luôn bằng interface vật lý?** Không; header encapsulation làm giảm payload hữu dụng, nên cần kiểm tra MTU của đường đi thực tế.

## Đọc tiếp

Đọc tiếp [định tuyến và gateway](/vi/notes/network/routing-next-hop-and-gateway/), [Ethernet và switch learning](/vi/notes/network/ethernet-frame-mtu-and-switch-learning/), [firewall và NAT](/vi/notes/network/firewalls-nat-conntrack/), cùng [namespace và cgroups của container](/vi/notes/operating-system/container-namespaces-cgroups/) để theo sâu từng ranh giới.

## Tài liệu tham khảo

- [Docker bridge network](https://docs.docker.com/engine/network/drivers/bridge/)
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
- [Network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html)
- [veth(4)](https://man7.org/linux/man-pages/man4/veth.4.html)
- [Docker packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [Docker Desktop networking](https://docs.docker.com/desktop/features/networking/)
- [Docker rootless mode](https://docs.docker.com/engine/security/rootless/) và [rootless networking troubleshooting](https://docs.docker.com/engine/security/rootless/troubleshoot/)
- [Docker host networking](https://docs.docker.com/engine/network/drivers/host/)
- [CNI specification](https://github.com/containernetworking/cni/blob/main/SPEC.md)
- [Docker overlay network](https://docs.docker.com/engine/network/drivers/overlay/)
