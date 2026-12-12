---
title: "UDP server: socket binding, peer và giới hạn hàng đợi"
category: "Network"
tags: ["network", "udp", "socket", "server"]
description: "Theo dõi cách địa chỉ local, peer, address family và receive queue quyết định UDP server nhận và trả lời datagram."
sources:
  - title: "User Datagram Protocol (RFC 768)"
    url: "https://www.rfc-editor.org/rfc/rfc768.html"
  - title: "Requirements for Internet Hosts - Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "udp(7) - Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/udp.7.html"
  - title: "ip(7) - Linux IPv4 API"
    url: "https://man7.org/linux/man-pages/man7/ip.7.html"
  - title: "ipv6(7) - Linux IPv6 API"
    url: "https://man7.org/linux/man-pages/man7/ipv6.7.html"
  - title: "socket(7) - Linux socket API"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
updated: 2026-10-28
translationKey: "network/udp-server-socket-behavior"
---

UDP server không mở một kết nối cho mỗi client như TCP. Server tạo socket, bind một endpoint local rồi nhận từng datagram. Mỗi datagram mang source/destination IP ở IP header và source/destination port ở UDP header; kernel dùng các địa chỉ đó để tìm socket phù hợp và cung cấp thông tin peer cho ứng dụng.

Để hiểu server xử lý request nào, cần theo dõi cả địa chỉ local, địa chỉ remote và trạng thái queue. Chỉ nhìn port chưa đủ.

## Bind địa chỉ local: wildcard hay một IP cụ thể?

Socket có thể bind vào một địa chỉ IP local cụ thể cùng port, hoặc bind wildcard như `0.0.0.0:9000`/`[::]:9000`. Wildcard thường nghĩa socket có thể nhận datagram gửi tới nhiều địa chỉ local phù hợp. Bind vào `127.0.0.1:9000` giới hạn packet tới địa chỉ loopback, nhưng bind một IP cụ thể không tự có nghĩa là ứng dụng đã khóa socket vào một thiết bị mạng cụ thể. Ràng buộc interface là tùy chọn/API riêng; chẳng hạn Linux có `SO_BINDTODEVICE`.

Một host có thể có nhiều địa chỉ IP vì nhiều interface, alias, IPv4/IPv6 hoặc scope IPv6. Nếu server bind wildcard, ứng dụng đôi khi cần biết **destination IP/interface của từng datagram** để áp dụng policy hoặc chọn source address cho response. Trên Linux có thể lấy ancillary packet information qua các socket option như `IP_PKTINFO`; tên API và khả năng tương ứng khác nhau giữa hệ điều hành.

## Kernel chọn socket theo mức khớp

Có thể hình dung socket UDP được ràng buộc bằng bốn thành phần:

```text
(local IP, local port, remote IP, remote port)
```

Server wildcard remote address/port để nhận từ nhiều client. Một endpoint có remote IP/port cụ thể chỉ nhận traffic khớp peer đó. Khi có nhiều binding, hệ điều hành xét binding cụ thể trước binding wildcard thường gặp; exact selection và reuse rules phụ thuộc OS cùng socket options.

Ví dụ, trên một IP family có:

| Socket | Local binding | Remote binding | Phạm vi nhận |
| --- | --- | --- | --- |
| A | `203.0.113.10:9000` | wildcard | Tới IP local `203.0.113.10`, từ nhiều client. |
| B | `0.0.0.0:9000` | wildcard | Tới các địa chỉ local khác chưa được socket cụ thể nhận. |
| C | `203.0.113.10:9000` | `198.51.100.8:53000` | Chỉ cặp local/remote cụ thể này. |

Thứ tự trên là mô hình tư duy cho mức độ cụ thể, không thay thế tài liệu API của OS. Nếu nhiều process cần cùng port, `SO_REUSEADDR` và `SO_REUSEPORT` có semantics riêng; đừng giả định chúng phân phối unicast giống nhau trên Linux, BSD và Windows.

## UDP `connect()` gắn peer, không bắt tay

Một UDP socket có thể được `connect()` tới một peer. Hệ điều hành lưu địa chỉ remote mặc định để `send()` không cần truyền destination mỗi lần, chọn route/source address phù hợp và thường lọc packet nhận theo peer đó. `connect()` ở UDP không phát SYN, không đợi ACK và không chứng minh server đang chạy.

Connected UDP socket cũng có thể nhận ICMP error liên quan tới lần gửi trước. Timing và cách ứng dụng nhìn thấy lỗi khác nhau giữa OS; trên Linux lỗi có thể tới bất đồng bộ, kể cả khi socket chưa connect, và lỗi nhận được có thể thuộc một datagram đã gửi trước đó. Vì vậy, khi nhận `ECONNREFUSED` hoặc `EMSGSIZE`, không phải lúc nào cũng là phản hồi cho đúng lần gọi send ngay trước đó. Xem `udp(7)` của hệ điều hành đích.

## Nhiều server, broadcast/multicast và dual-stack

Thông thường chỉ một endpoint sở hữu một local address/port trong một address family. Một số socket option cho phép chia sẻ port, nhưng hành vi nhận phụ thuộc loại destination và implementation. Với unicast, kernel thường chọn một socket/process chứ không gửi bản sao tới mọi server. Với broadcast hoặc multicast, mỗi socket đã đăng ký nhận traffic phù hợp có thể nhận một bản sao; điều này là lý do một số server discovery cần chia sẻ port.

IPv4 và IPv6 có thể dùng chung hoặc tách port space tùy hệ điều hành và `IPV6_V6ONLY`. Một IPv6 wildcard socket có thể nhận IPv4 dưới dạng IPv4-mapped IPv6 address. Nếu chạy hai socket riêng, chọn rõ IPv6-only hay dual-stack để tránh bind conflict và tránh vô tình mở dịch vụ trên một address family không định phục vụ.

## Queue hữu hạn không tạo backpressure

Kernel giữ datagram trong receive queue cho tới khi ứng dụng đọc. Giả sử server xử lý được 800 request/giây nhưng nhận đều 1.000 request/giây. Queue tăng ròng 200 request/giây; nếu còn 500 slot trống, nó đầy sau khoảng `500 / 200 = 2,5` giây trong mô hình đều đặn này. Thực tế có burst, kích thước packet, scheduler và giới hạn bộ nhớ nên con số chỉ là minh họa.

Khi queue đầy, kernel thường drop datagram; UDP không gửi flow-control message bảo client giảm tốc. Router giữa đường cũng có queue; drop ở router ảnh hưởng mọi flow dùng link nghẽn, không chỉ một socket. Tăng socket buffer giúp hấp thụ burst ngắn nhưng không giải quyết overload kéo dài. Server cần đo queue/drop, giới hạn công việc đang chờ, đặt rate limit và dùng worker/concurrency có kiểm soát. Client protocol cần congestion response và backoff; retry dồn dập làm quá tải nặng hơn.

## Xử lý datagram như một request không đáng tin

Khi server nhận datagram, nó thường cần source IP/port để trả lời. Nếu cần source address phản hồi khớp IP đích mà client đã gọi, hoặc policy khác nhau theo địa chỉ đích/interface, server cần ancillary metadata chứ không chỉ payload. Sau đó server nên kiểm tra độ dài/format, xác thực trước response lớn, giới hạn kích thước và tốc độ, rồi mới tạo response.

UDP không handshake nên source IP có thể bị giả mạo trên mạng thiếu ingress filtering. Server gửi phản hồi lớn cho một request nhỏ chưa xác thực có thể trở thành DDoS amplifier. Chỉ dựa vào checksum UDP không xác nhận danh tính; dùng cookie/challenge hoặc xác thực protocol phù hợp trước khi cấp nhiều tài nguyên hay gửi nhiều byte.

Nếu không có socket khớp destination port, host có thể tạo ICMP Port Unreachable. Firewall có thể lọc ICMP và datagram gửi trước đó có thể bị mất; ứng dụng không nên dùng việc không thấy ICMP làm bằng chứng chắc chắn rằng server tồn tại.

## Tóm tắt

- UDP server bind local address/port; wildcard nhận trên nhiều địa chỉ local phù hợp.
- Source peer thường được cung cấp cùng datagram; destination IP/interface đôi khi cần đọc qua ancillary metadata.
- UDP `connect()` đặt peer mặc định/lọc traffic, nhưng không bắt tay hay xác nhận server sống.
- Chia sẻ port, chọn socket cụ thể/wildcard và IPv4/IPv6 dual-stack phụ thuộc OS/options.
- Receive queue đầy làm drop; UDP tự nó không tạo flow control hay backpressure.
- Xác thực trước response lớn, giới hạn tải và xử lý congestion để tránh amplification và quá tải.

## Tự kiểm tra

**Socket bind vào `0.0.0.0:9000` nhận request tới hai địa chỉ IP khác nhau trên cùng host. Vì sao `getsockname()` có thể chưa đủ để chọn IP nguồn của response?** Socket chỉ bind wildcard nên local address của endpoint có thể vẫn là `0.0.0.0`. Nếu response phải dùng đúng destination address/interface của từng request, server cần packet information từ ancillary data.

**Hai process cùng bind UDP port với reuse option có luôn nhận bản sao của mỗi unicast datagram không?** Không. Với unicast, kernel thường chọn một endpoint; broadcast/multicast có thể được nhân bản tới nhiều socket phù hợp. Cách phân phối chính xác phụ thuộc OS và option.

**Queue 500 slot trống, server xử lý 800/giây, client gửi 1.000/giây. Vì sao timeout/retry vô hạn làm queue tệ hơn?** Tốc độ vào đã cao hơn tốc độ xử lý 200/giây; retry thêm request làm tăng tốc độ vào và tạo thêm duplicate work thay vì giảm backlog.

## Đọc tiếp

Xem [UDP: datagram nhỏ, semantics đơn giản](/vi/notes/network/udp-datagrams-and-design/) để hiểu hợp đồng transport mà socket server đang sử dụng.
