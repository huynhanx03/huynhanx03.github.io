---
title: "Ephemeral port, socket tuple và giới hạn kết nối"
category: "Network"
tags: ["network", "tcp", "socket", "nat"]
description: "Phân biệt cạn cổng ở host, conntrack và NAT; hiểu tuple, TIME_WAIT và cách giảm connection churn."
updated: 2026-10-28
translationKey: "network/socket-nat-ephemeral-ports"
---

Khi client mở kết nối outbound, ứng dụng thường chọn server address/port nhưng để kernel tự cấp **ephemeral source port**. Một kết nối TCP được phân biệt bằng protocol và tuple gồm source IP/port cùng destination IP/port. Vì vậy nhiều client có thể kết nối cùng server port `443`; chúng khác nhau ở source address hoặc source port.

Ephemeral port không phải một số cố định dùng hết sau một lần kết nối. Kernel cấp nó khi cần, tránh tuple đang xung đột, port được ứng dụng bind, và port được reserve. Phạm vi phụ thuộc hệ điều hành và cấu hình; xem giá trị đang chạy thay vì giả định một dải áp dụng cho mọi máy.

## Tuple cho biết giới hạn nằm ở đâu

Một socket kết nối TCP có định danh dạng:

```text
TCP, local-IP:local-port, remote-IP:remote-port
```

Nếu một process tạo nhiều kết nối tới cùng một `remote-IP:remote-port`, mỗi kết nối đồng thời cần tuple local/remote duy nhất. Nếu các đích khác nhau, cùng một local port có thể xuất hiện trong nhiều tuple khác nhau, tùy cách bind và chính sách của kernel. Vì vậy không thể tính số kết nối chỉ bằng cách lấy kích thước port range rồi coi đó là giới hạn tuyệt đối.

TCP cũng giữ một số tuple trong `TIME_WAIT` sau khi đóng. Khoảng giữ này giúp packet cũ không bị nhầm thành dữ liệu của một kết nối mới có cùng tuple. `TIME_WAIT` tăng khi client tạo rồi đóng liên tục nhiều kết nối ngắn; đó có thể là dấu hiệu connection churn, nhưng tự nó không chứng minh hệ thống lỗi.

## Ephemeral range và port được reserve

Linux dùng `net.ipv4.ip_local_port_range` cho port TCP/UDP được cấp tự động và `net.ipv4.ip_local_reserved_ports` để loại một số port khỏi việc cấp tự động. Hai cấu hình này độc lập; một port reserved có thể nằm trong hoặc ngoài range. Hệ điều hành khác có cách xem và điều chỉnh riêng.

```sh
sysctl net.ipv4.ip_local_port_range
sysctl net.ipv4.ip_local_reserved_ports
ss -s
ss -tan state time-wait
```

`ss -s` cho tổng quan socket; `ss -tan state time-wait` đếm các TCP socket đang ở `TIME_WAIT`. Các lệnh cho biết phạm vi và state hiện tại, nhưng muốn kết luận cần gắn số liệu với process, destination, tốc độ mở/đóng và lỗi ứng dụng.

## Có nhiều kiểu “hết port”

| Nơi cạn tài nguyên | Biểu hiện cần điều tra |
| --- | --- |
| **Host/client** | Kernel không cấp được tuple local phù hợp; ứng dụng có thể gặp `EADDRNOTAVAIL` hoặc lỗi bind/connect. |
| **Conntrack** | Bảng flow của router/firewall gần hoặc chạm giới hạn; nhiều flow mới bị drop. |
| **NAT/CGNAT** | Thiết bị dịch thiếu mapping/port phù hợp hoặc áp quota theo địa chỉ/khách hàng. |
| **Server/dịch vụ đích** | Giới hạn accept queue, file descriptor, rate limit hoặc connection quota ở phía đích. |

NAT có thể dịch source port để nhiều máy chia sẻ địa chỉ ngoài. Khi NAT buộc phải dùng cùng pool địa chỉ/port cho nhiều flow, mỗi mapping còn chịu cách cấp port, kiểu filtering, timeout, protocol và số địa chỉ ngoài. CGNAT thêm một pool ở mạng nhà cung cấp; tăng range trên laptop không tăng pool của router hoặc nhà mạng.

Timeout của NAT/conntrack cũng có thể làm ứng dụng tưởng là cạn port: flow nhàn rỗi mất mapping, rồi một phía tiếp tục gửi packet trong khi chiều về không còn được nhận diện. Hãy phân biệt **port allocation failure**, **state table full**, **idle mapping expired** và **server từ chối kết nối** bằng log, socket state và capture ở hai phía.

## Giảm connection churn trước khi chỉnh range

1. Tái sử dụng kết nối và dùng connection pool với giới hạn hợp lý.
2. Với giao thức hỗ trợ, multiplex nhiều request trên ít connection thay vì mở một connection cho mỗi request.
3. Giới hạn concurrency và thêm queue/backpressure để tải đột biến không tạo hàng loạt flow mới.
4. Dọn socket/file descriptor đúng cách; kiểm tra timeout và retry để tránh nhiều retry đồng thời.
5. Đo `TIME_WAIT`, số connection theo destination, tốc độ tạo flow, lỗi `connect()` và conntrack state trước/sau thay đổi.

Chỉ mở rộng ephemeral range nếu phép đo cho thấy host đang thiếu tuple local. Thay range không sửa socket leak, NAT pool cạn, conntrack table đầy hay server giới hạn connection; kiểm tra port reserved và dịch vụ đang bind trước khi đổi cấu hình.

## Tự kiểm tra

**Mọi kết nối tới server port 443 cần một server port riêng?** Không. Server phân biệt kết nối bằng tuple; nhiều client source port có thể cùng kết nối tới destination port 443.

**Có thể lấy số port trong ephemeral range làm giới hạn tuyệt đối mọi kết nối của host?** Không. Tuple còn phụ thuộc địa chỉ/protocol/đích, port reserved, socket đang dùng và cách bind.

**Thấy nhiều `TIME_WAIT` có nghĩa cần tắt `TIME_WAIT`?** Không. Trước tiên tìm connection churn và tận dụng connection reuse; `TIME_WAIT` bảo vệ việc tái sử dụng tuple.

**Tăng ephemeral range trên client có sửa CGNAT hết mapping?** Không. Đó là hai pool tài nguyên ở hai thiết bị khác nhau.

**Ứng dụng báo không connect được thì chắc do ephemeral port?** Không. Kiểm tra lỗi bind/connect, socket state, conntrack/NAT và giới hạn ở server để xác định điểm nghẽn.

## Đọc tiếp

Đọc [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/) để theo mapping qua router; xem [Conntrack, NAT state và timeout của firewall](/vi/notes/network/conntrack-nat-state-timeouts/) để phân biệt timeout với cạn cổng.

## Tài liệu kỹ thuật

- [Linux kernel: IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html)
- [Linux `ss(8)` manual](https://man7.org/linux/man-pages/man8/ss.8.html)
- [RFC 6056 — lựa chọn ephemeral port](https://www.rfc-editor.org/rfc/rfc6056.html)
