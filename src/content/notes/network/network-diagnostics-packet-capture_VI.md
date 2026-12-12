---
title: "Chẩn đoán mạng: từ route tới packet capture"
category: "Network"
tags: ["network", "diagnostics", "tcpdump", "troubleshooting"]
description: "Dùng giả thuyết và quan sát từng tầng để phân biệt DNS, route, firewall, TCP và lỗi ứng dụng."
updated: 2026-10-28
translationKey: "network/network-diagnostics-packet-capture"
---

“Không vào được server” có thể là DNS sai, route thiếu, firewall drop, TCP port không listen, TLS certificate lỗi hoặc application trả 500. Chẩn đoán hiệu quả bắt đầu bằng cách tái hiện lỗi và xác định tầng cụ thể thay vì thử ngẫu nhiên nhiều thay đổi.

## Quy trình từ gần tới xa

1. Xem interface/link/address: `ip link`, `ip addr`.
2. Xem route/next-hop tới một địa chỉ cụ thể: `ip route get 198.51.100.20`.
3. Kiểm tra neighbor: `ip neigh`.
4. Query DNS riêng, so kết quả với IP mong đợi.
5. Thử TCP connect tới host/port theo policy.
6. Xem TLS handshake và response application.
7. So capture ở client/server khi cần biết packet dừng ở đâu.

Ping hữu ích nhưng không phải cổng kiểm tra duy nhất; firewall có thể chặn ICMP.

## Socket và connection state

Trên Linux, `ss -lntup` xem socket TCP/UDP và process owner theo quyền; `ss -ti` có thể hiển thị thông tin TCP. `lsof -i` là góc nhìn khác. Cột LISTEN chứng minh kernel có socket đang listen tại interface/port hiển thị, không chứng minh downstream app khỏe.

```sh
ss -ltnp                 # TCP listener, địa chỉ bind và process nếu đủ quyền
ss -lunp                 # UDP socket
ss -tn state established # TCP connection đã thiết lập
lsof -nP -i              # bỏ reverse DNS và tra port name để kết quả nhanh, rõ
```

Nếu không thấy process, kiểm tra quyền, network namespace và container trước khi kết luận không có listener. `127.0.0.1:PORT`, `[::1]:PORT` và `0.0.0.0:PORT` có phạm vi nhận khác nhau; xem đúng địa chỉ cụ thể thay vì chỉ nhìn số port.

## Dùng client để kiểm tra từng ranh giới

`nc -vz -w 3 HOST PORT` có thể hỏi TCP connect có hoàn tất từ điểm chạy lệnh hay không. Nó không xác nhận giao thức ứng dụng, TLS, đăng nhập hay quyền truy cập. UDP không có handshake; việc `nc -u` gửi mà không thấy phản hồi không chứng minh server hoặc firewall đang hỏng.

`curl -v --connect-timeout 5 https://HOST/` cho thấy client quan sát được DNS, TCP, TLS và HTTP. Header, cookie, URL hoặc trace có thể chứa secret; dùng dữ liệu thử, lọc output và ẩn thông tin trước khi chia sẻ. Đừng dùng client gửi payload thật khi chưa hiểu thao tác có thể làm thay đổi dữ liệu.

Nmap có thể kiểm tra port và trạng thái nhìn thấy từ một vantage point. Chỉ quét host/range bạn sở hữu hoặc được phép kiểm tra; scan khác nguồn có thể cho kết quả khác do firewall, NAT, route hoặc policy ở giữa. `open`, `closed`, `filtered` mô tả phản hồi quan sát được, không phải đánh giá toàn bộ bảo mật ứng dụng.

## Packet capture

`tcpdump` chỉ bắt packet mà interface và điểm capture của máy có thể quan sát. Capture filter được áp dụng ngay lúc thu; filter quá hẹp có thể loại mất gói cần để hiểu trình tự. Trên switch, máy thường không thấy unicast giữa hai host khác nếu switch không mirror traffic qua SPAN/TAP. Capture phía client và server trả lời câu hỏi khác nhau.

```sh
sudo tcpdump -ni enp1s0 -c 100 'host 198.51.100.20 and (tcp port 443 or port 53)'
sudo tcpdump -ni enp1s0 -w /tmp/connection.pcap 'host 198.51.100.20'
tcpdump -n -r /tmp/connection.pcap
```

`-i` chọn interface, `-n` giữ địa chỉ và port ở dạng số thay vì đổi thành tên, `-c` dừng sau số packet đã định, `-w` ghi packet vào file để đọc lại bằng `-r`. `-s` đặt snap length, tức số byte giữ lại cho mỗi packet: đặt quá thấp có thể cắt mất phần cần xem; thu nhiều byte hơn lại tốn bộ đệm và công xử lý. Khi kết thúc, xem bộ đếm `dropped by kernel` nếu nền tảng cung cấp; số khác 0 cho biết cơ chế capture đã bỏ packet, còn số 0 không chứng minh mọi packet đều quan sát được. Capture có thể cần quyền cao và chứa metadata hoặc payload nhạy cảm. Giới hạn interface, filter, thời gian, snap length và quyền truy cập file; chỉ thu traffic trong phạm vi bạn có quyền quan sát.

Offload NIC có thể làm capture ở host thấy checksum gửi đi chưa được phần cứng tính xong. GSO/TSO có thể khiến phía gửi hiện một packet lớn trước khi nó được chia thành frame trên dây; GRO có thể gộp nhiều packet nhận thành một khối lớn ở host. Vì vậy ranh giới packet và checksum trong host capture không phải lúc nào cũng giống traffic trên dây. Capture tại switch mirror là một góc nhìn khác. Đặt điểm capture và đồng bộ thời gian trước khi kết luận.

### Theo một TCP handshake bị lỗi ở hai đầu

| Capture phía client | Capture phía server | Điều có thể suy ra |
| --- | --- | --- |
| Thấy SYN đi ra | Không thấy SYN tới | Gói có thể mất trước điểm capture server; cũng cần loại trừ sai interface/filter hoặc packet bị rơi ở bộ đệm capture. Chưa biết chính xác hop nào làm mất gói. |
| Thấy SYN đi ra, rồi retransmit | Thấy SYN tới nhưng không có SYN-ACK đi ra | Kiểm tra listener, firewall và xử lý cục bộ ở server. Một capture đơn lẻ vẫn không xác định được thành phần nào là nguyên nhân. |
| Thấy SYN đi ra, không nhận SYN-ACK | Thấy SYN tới và SYN-ACK đi ra | Vấn đề nằm trên đường trả về hoặc ở điểm capture phía client; so route, firewall và capture counter hai bên. |
| Thấy SYN, SYN-ACK, ACK | Thấy cùng handshake | TCP đã thiết lập tại các điểm quan sát này; nếu request vẫn treo, chuyển sang TLS, HTTP và ứng dụng. |

Nếu chỉ một phía thấy RST, chưa thể kết luận tiến trình ở đầu kia đã gửi nó: firewall hoặc middlebox cũng có thể tạo reset. Retransmission có thể do mất gói, trễ, reorder hoặc capture thiếu gói. Các dấu hiệu là đầu mối để chọn phép đo kế tiếp, không phải kết luận duy nhất.

Đây là gợi ý chẩn đoán, không phải kết luận duy nhất.

## Tóm tắt

- Chẩn đoán theo tầng: link, route, neighbor, DNS, transport, TLS, application.
- `ss`/`lsof` cho listener và socket; `nc`/`curl` kiểm tra các bước client đi qua.
- Nmap thể hiện trạng thái thấy từ một nguồn, nên chỉ chạy trong phạm vi được phép.
- Packet capture cho một góc nhìn cụ thể; filter, capture loss, switch và vị trí capture giới hạn traffic nhìn thấy.
- ICMP block không có nghĩa mọi traffic fail.
- Offload và capture point ảnh hưởng cách diễn giải packet.
- Capture có thể chứa dữ liệu nhạy cảm; quản lý phạm vi và retention.

## Tự kiểm tra

**SYN gửi đi chứng minh server đã nhận?** Không; cần thấy phản hồi/quan sát phía server.

**Client thấy SYN nhưng capture server không thấy có nghĩa firewall chắc chắn drop?** Chưa. Có thể mất ở một hop, nhưng trước hết phải kiểm tra interface, filter và số packet bị capture rơi.

**TCP connected nghĩa request application thành công?** Không.

**Wireshark báo bad checksum ở host capture luôn chứng minh packet hỏng trên dây?** Không; offload có thể làm capture trước khi checksum hoàn thiện.

## Đọc tiếp

Đọc [Network service trên Linux: socket, daemon và systemd](../linux-network-services-and-sockets/) để nối port với process; xem [Firewall Linux: nftables, chain và connection state](../linux-firewall-nftables/) để kiểm tra hook, policy và conntrack.

## Tài liệu tham khảo

- Linux man-pages: [`ss(8)`](https://man7.org/linux/man-pages/man8/ss.8.html), [`tcpdump(8)`](https://man7.org/linux/man-pages/man8/tcpdump.8.html), [`pcap-filter(7)`](https://man7.org/linux/man-pages/man7/pcap-filter.7.html)
- Linux kernel: [Segmentation Offloads](https://docs.kernel.org/networking/segmentation-offloads.html)
- [Wireshark User's Guide: checksum offloading and capture filters](https://www.wireshark.org/docs/wsug_html/)
- [curl manual: `--verbose` and `--trace`](https://curl.se/docs/manpage.html)
- [Nmap Reference Guide](https://nmap.org/book/man.html)
