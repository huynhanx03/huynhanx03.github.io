---
title: "Network interface và cấu hình mạng trên Linux"
category: "Network"
tags: ["linux", "network", "interface", "networkmanager"]
description: "Khám phá link/address/route, phân biệt cấu hình tạm với persistent và hiểu NetworkManager/systemd-networkd."
updated: 2026-10-28
translationKey: "network/linux-network-interfaces-and-config"
---

Mạng được chia thành các lớp để mỗi lớp giải quyết một câu hỏi. Ứng dụng tạo dữ liệu; TCP hoặc UDP gắn cổng để chuyển dữ liệu tới đúng socket; IP chọn địa chỉ đích và đường đi; Ethernet hoặc Wi-Fi đóng gói IP packet thành frame để gửi trên link kế tiếp. MAC address chỉ có ý nghĩa trên link đó. Khi router chuyển tiếp packet, nó bỏ frame cũ rồi tạo frame mới cho link kế tiếp; IP packet tiếp tục hành trình qua nhiều router.

Kernel biểu diễn card mạng và interface logic; user-space manager cấu hình địa chỉ, route, DNS và trạng thái link. Lệnh `ip` đọc/chỉnh trạng thái kernel hiện tại, còn NetworkManager hoặc systemd-networkd có thể khôi phục cấu hình persistent khi boot hoặc link đổi.

## Link, address, route

```sh
ip link
ip addr
ip route
ip -6 route
```

`ip link` xem trạng thái thiết bị/link; `ip addr` hiển thị address/prefix; `ip route` hiển thị route table. Link up không bảo đảm DHCP, gateway, DNS hay remote service đều hoạt động.

## Địa chỉ IP, prefix và subnet

Địa chỉ IP xác định một interface ở lớp mạng. Máy có nhiều interface hoặc nhiều subnet có thể có nhiều địa chỉ. Với `10.23.2.4/24`, `/24` nói 24 bit đầu là prefix của subnet `10.23.2.0/24`; các bit còn lại xác định địa chỉ bên trong subnet. CIDR viết độ dài prefix thay cho subnet mask dài như `255.255.255.0`.

IPv4 có 32 bit; các dải `10.0.0.0/8`, `172.16.0.0/12` và `192.168.0.0/16` dành cho mạng riêng, nên router Internet không định tuyến chúng như địa chỉ công khai. IPv6 có 128 bit, viết bằng hexadecimal; có thể bỏ số 0 ở đầu nhóm và rút gọn một chuỗi nhóm 0 bằng `::` duy nhất. Một interface IPv6 thường có địa chỉ link-local để nói chuyện trên link và có thể có global address để định tuyến rộng hơn. Prefix `/64` phổ biến trên LAN nhưng không phải quy tắc cho mọi loại mạng.

Địa chỉ `127.0.0.1` và `::1` là loopback: packet quay lại cùng máy, không đi ra card mạng. IPv4 dành cả `127.0.0.0/8` cho loopback. Dịch vụ chỉ bind vào loopback thì máy khác không thể kết nối qua địa chỉ LAN của host.

## Route và default gateway

Route table nói kernel nên đưa packet tới subnet nào, qua interface nào, và nếu cần thì gửi tới next hop nào. Lệnh `ip route show` thường cho thấy route connected cho subnet trực tiếp và một route `default via ...` cho các đích không có route cụ thể hơn. Gateway phải reachable qua một link hiện có. Trên IPv6, default route thường trỏ tới địa chỉ link-local của router.

Kernel chọn route có prefix đích khớp dài nhất; nếu có nhiều candidate tương đương trong bảng đã chọn, metric thấp hơn thường được ưu tiên. Thứ tự dòng trong `ip route` không quyết định kết quả. `ip route get 1.1.1.1 from 10.23.2.4` hỏi kernel sẽ chọn đường nào cho source cụ thể. `ip rule` có thể chọn bảng route khác trước; cấu hình nhiều bảng được giải thích ở bài [Policy routing và nhiều uplink](../linux-policy-routing-and-multiple-uplinks/).

## Neighbor resolution: từ IP next hop tới MAC

IP định tuyến tới host hoặc router; Ethernet frame cần MAC address của thiết bị nhận trên link cục bộ. Với IPv4, ARP hỏi “ai đang sở hữu IP này?”; với IPv6, Neighbor Discovery dùng ICMPv6 Neighbor Solicitation/Advertisement. Nếu đích ở subnet khác, host tìm MAC của gateway chứ không tìm MAC của server xa.

`ip neigh` hiển thị neighbor cache cùng trạng thái như `REACHABLE` hoặc `STALE`. `STALE` thường chỉ có nghĩa entry cần được xác nhận lại, không phải kết nối chắc chắn hỏng. Lệnh cũ `arp` không cần cho workflow mới; dùng `ip neigh` để xem cả hai họ địa chỉ.

## DHCP, IPv6 và dual stack

DHCPv4 cấp lease có thời hạn, thường gồm IP, prefix, gateway và DNS server. Client gia hạn lease; địa chỉ có thể đổi khi mạng hoặc lease thay đổi. DHCP client chạy ở user space qua network manager. Trên cùng một subnet thường chỉ nên có một DHCP server có thẩm quyền, nếu không client có thể nhận cấu hình trái nhau.

IPv6 có thể tự tạo địa chỉ bằng SLAAC: host tạo địa chỉ link-local, kiểm tra trùng trên link, rồi đọc Router Advertisement để nhận prefix và thông tin route. DHCPv6 vẫn có thể cấp thêm địa chỉ hoặc cấu hình khác tùy mạng. IPv4 và IPv6 chạy đồng thời trên cùng interface được gọi là dual stack; ứng dụng hoặc resolver chọn họ địa chỉ phù hợp. Xem `ip -6 address`, `ip -6 route` và `ip -6 neigh` riêng để không bỏ sót lỗi chỉ xảy ra trên một họ địa chỉ.

## Wi-Fi và trạng thái vật lý

Wi-Fi dùng SSID để nhận diện mạng và access point thường làm cầu nối tới LAN có dây. Bảo mật cần cả xác thực lẫn mã hóa; WEP không còn an toàn, còn mạng hiện đại thường dùng WPA2/WPA3. NetworkManager thường điều phối scan, thông tin xác thực, WPA supplicant và IP setup. `iw dev IFACE link` xem association hiện tại; `iw dev IFACE scan` xem mạng lân cận nếu quyền và trạng thái thiết bị cho phép. Với card Ethernet, `ethtool IFACE` giúp kiểm tra tốc độ link và khả năng vật lý.

Trạng thái `UP` là trạng thái quản trị của interface; `LOWER_UP` thường cho biết link layer báo carrier. Cả hai cũng chưa chứng minh router, DNS hay dịch vụ đích đang hoạt động.

## Chọn công cụ cấu hình

NetworkManager quản lý connection profile, Wi-Fi, VPN và thay đổi link động; `nmcli device status`, `nmcli connection show` và `nmcli device wifi list` giúp xem tình trạng và profile. systemd-networkd hợp với cấu hình link khai báo, thường gặp ở server; `networkctl status IFACE` xem interface và `/etc/systemd/network/*.network` mô tả cấu hình. Netplan là lớp cấu hình YAML dùng ở một số hệ Ubuntu và sinh cấu hình cho NetworkManager hoặc systemd-networkd; nó không phải daemon thứ ba quản lý kernel song song.

Chọn công cụ đang sở hữu interface đó. Cài nhiều manager không sao nếu chúng quản lý interface khác nhau; để hai manager cùng áp cấu hình lên một interface có thể khiến địa chỉ, route hoặc DNS bị ghi đè qua lại.

DNS có thể do `systemd-resolved`, NetworkManager hoặc resolver file quản lý. `/etc/resolv.conf` có thể là symlink; sửa tay có thể bị manager ghi đè. Dùng công cụ đúng để xem DNS per-link/VPN.

Lệnh `ip address add` và `ip route add` thường chỉ thay đổi runtime. Ví dụ cấu hình thử một địa chỉ và gateway là `ip address add 10.23.2.4/24 dev enp1s0` và `ip route add default via 10.23.2.1 dev enp1s0`. Network manager có thể thay chúng khi connection được kích hoạt lại; cấu hình persistent cần được ghi vào profile hoặc file của đúng manager. Tránh thử lệnh làm rớt kết nối khi chỉ có SSH từ xa nếu chưa có console hoặc cách rollback.

## Chẩn đoán theo tầng

1. `ip link` và `ethtool` cho thấy interface có trạng thái và carrier phù hợp không?
2. `ip address show dev IFACE` có địa chỉ/prefix đúng cho IPv4 và IPv6 không?
3. `ip route get DEST from SRC` chọn interface, source và gateway nào?
4. `ip neigh show dev IFACE` có MAC next hop hợp lệ không?
5. `ping -4`/`ping -6` hoặc một phép thử TCP tới IP đích có phản hồi không? Echo có thể bị chặn.
6. Tên miền resolve đúng theo NSS và resolver đang dùng không?
7. Port/service/application có lắng nghe và cho phép traffic qua firewall không?

Mỗi bước kiểm tra một ranh giới khác nhau: IP ping thành công không chứng minh DNS hoặc port ứng dụng đúng; `ping` thất bại cũng chưa chứng minh TCP không thể kết nối. Ghi lại interface, source/destination và họ địa chỉ của phép đo để so kết quả có ý nghĩa.

## Tóm tắt

- Kernel giữ trạng thái interface/address/route; manager lưu cấu hình persistent.
- Link up không chứng minh end-to-end network hoạt động.
- Runtime `ip` change có thể mất sau reboot.
- DNS resolver thường do service quản lý; sửa resolv.conf có thể bị ghi đè.
- Điều tra từ link tới application theo từng tầng.

## Tự kiểm tra

**Gửi packet tới server ở subnet khác, host cần MAC của server hay router?** Router, vì đó là next hop trên link hiện tại.

**Prefix `/24` có nghĩa dòng thứ 24 trong route table?** Không. Nó là số bit của network prefix.

**Có default route là mọi địa chỉ đích đều reachable?** Không. Route chỉ nói nơi gửi packet; next hop, forwarding, firewall và mạng phía sau vẫn phải hoạt động.

**`ip link` báo UP nghĩa server truy cập Internet?** Không.

**Sửa route bằng `ip` luôn persistent?** Không.

**`/etc/resolv.conf` luôn là file bình thường do người dùng quản?** Không; có thể được resolver manager sinh ra.

## Đọc tiếp

Network app cần socket/service lifecycle; xem cách daemon lắng nghe và được systemd quản lý.

## Tài liệu tham khảo

- [`ip-address(8)`](https://man7.org/linux/man-pages/man8/ip-address.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html), [`ip-neighbour(8)`](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html), [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html)
- [NetworkManager `nmcli`](https://networkmanager.dev/docs/api/latest/nmcli.html), [Netplan documentation](https://netplan.readthedocs.io/en/latest/), and [systemd.network](https://www.freedesktop.org/software/systemd/man/latest/systemd.network.html)
- [RFC 2131: DHCP](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 4861: IPv6 Neighbor Discovery](https://www.rfc-editor.org/rfc/rfc4861.html), [RFC 4862: IPv6 Stateless Address Autoconfiguration](https://www.rfc-editor.org/rfc/rfc4862.html), and [RFC 1918: private IPv4 addresses](https://www.rfc-editor.org/rfc/rfc1918.html)
