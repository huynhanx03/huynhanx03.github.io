---
title: "TCP listen backlog, SYN queue và accept queue"
category: "Network"
tags: ["network", "tcp", "linux", "server"]
description: "Chọn địa chỉ listener, phân biệt các option tái sử dụng socket và hiểu hai hàng đợi TCP khi server quá tải."
updated: 2026-10-29
sources:
  - title: "listen(2) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/listen.2.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "bind(2) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/bind.2.html"
  - title: "ip(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/ip.7.html"
  - title: "socket(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
  - title: "ipv6(7) — Linux manual page"
    url: "https://man7.org/linux/man-pages/man7/ipv6.7.html"
  - title: "IPV6_V6ONLY — Linux manual page"
    url: "https://man7.org/linux/man-pages/man2/IPV6_V6ONLY.2const.html"
translationKey: "network/tcp-listen-backlog-accept-queue"
---

Server gọi `listen()` để nhận kết nối TCP. Trước khi ứng dụng gọi `accept()`, kernel có thể đang giữ state cho một handshake chưa hoàn tất hoặc cho một connection đã thiết lập nhưng đang chờ ứng dụng nhận. Hai giai đoạn này thường được giải thích bằng SYN queue và accept queue.

## bind chọn địa chỉ và port server nhận kết nối

Một TCP socket mới chưa có địa chỉ cục bộ. `bind()` gắn socket với địa chỉ IP và port trên máy; `listen()` đặt socket vào vai trò chờ kết nối. Địa chỉ được bind quyết định gói tới địa chỉ cục bộ nào có thể khớp với listener. Nó không tự mở firewall, tạo route hay làm dịch vụ có thể truy cập từ Internet.

| Địa chỉ listener | Ý nghĩa thực tế |
| --- | --- |
| `127.0.0.1:8080` | Chỉ gắn với loopback IPv4; client từ máy khác gửi tới địa chỉ LAN của server sẽ không khớp listener này. |
| `192.0.2.20:8080` | Gắn với địa chỉ cụ thể đó trên máy; request tới một địa chỉ local khác không tự động được nhận bởi socket này. |
| `0.0.0.0:8080` | Dùng wildcard IPv4 để nhận trên các địa chỉ IPv4 cục bộ; firewall và routing vẫn quyết định đường vào có tới được socket không. |

Trên Linux, bind một địa chỉ không thuộc máy thường trả `EADDRNOTAVAIL`; bind vào địa chỉ đang được socket khác dùng có thể trả `EADDRINUSE` theo quy tắc reuse hiện hành. Tách lỗi gắn địa chỉ ở socket khỏi lỗi firewall hoặc routing: chúng xảy ra ở các bước khác nhau.

Địa chỉ bind và 4-tuple của một connection trả lời hai câu hỏi khác nhau. Listener có thể chờ tại một local address/port; khi client kết nối, child socket đại diện cho một cặp local/remote cụ thể. Vì vậy nhiều client có thể cùng kết nối tới port 443 của một listener mà không bị gộp thành một connection.

`SO_REUSEADDR` và `SO_REUSEPORT` cũng không đồng nghĩa. Trên Linux, `SO_REUSEADDR` nới một số kiểm tra địa chỉ cục bộ khi bind lại, nhưng không cho hai listener đang hoạt động chiếm cùng endpoint. Cụ thể, nếu listener cũ bind wildcard `0.0.0.0:8080`, socket mới không thể bind `192.0.2.20:8080` chỉ nhờ option này. Linux còn yêu cầu cả chương trình đã bind trước đó lẫn chương trình muốn dùng lại port đều đặt `SO_REUSEADDR`; một số hệ điều hành có quy tắc khác. [Linux `socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html) mô tả các ranh giới bind này.

`SO_REUSEPORT` trên Linux cho phép một nhóm socket bind cùng địa chỉ; với TCP, nhiều listener có thể nhận connection qua cùng port. Mỗi socket phải đặt option trước khi bind, và các process phải có cùng effective UID. Đây là cách tổ chức nhiều listener, không phải cách “bỏ qua mọi xung đột port”. Cả hai option đều thuộc quy tắc bind; chúng không tự làm cho việc tái sử dụng một connection 4-tuple trong TIME_WAIT an toàn. Kiểm tra đúng semantics của OS đang dùng trước khi dựa vào chúng.

### TCP phân biệt các endpoint cụ thể đến đâu?

Một port không tự định danh duy nhất một connection. TCP xem địa chỉ IP và port ở cả hai đầu; vì thế nhiều connection có thể cùng đến `192.0.2.20:443` nếu peer hoặc port nguồn khác nhau. Listener vẫn ở `LISTEN`; kernel tạo socket con mang 4-tuple của connection, rồi `accept()` trả descriptor của socket con cho ứng dụng.

§13.7 mô tả thứ tự khớp từ endpoint thụ động cụ thể nhất đến rộng nhất:

| Địa chỉ cục bộ | Địa chỉ phía client | Ý nghĩa |
| --- | --- | --- |
| `local_IP:local_port` | `client_IP:client_port` | Chỉ một peer cụ thể. Mô hình TCP trừu tượng cho phép mô tả endpoint này, nhưng Berkeley sockets thông thường không cho server tạo listener bằng cách `bind()` vào endpoint phía client; server thường chờ rồi kiểm tra peer sau khi nhận connection. |
| `local_IP:local_port` | `*:*` | Mọi peer kết nối tới một địa chỉ local cụ thể và port đó. |
| `*:local_port` | `*:*` | Mọi peer tới port trên các địa chỉ local mà socket bao phủ; đây là dạng wildcard thường gặp. |

Đây là cách hiểu mức giao thức về mức độ cụ thể khi chọn endpoint nhận kết nối. Nó không phải lời hứa rằng mọi tổ hợp listener chồng lấn có thể cùng `bind()` thành công: quy tắc xung đột còn phụ thuộc hệ điều hành, họ địa chỉ và option socket. Trên Linux, `SO_REUSEADDR` không cho một listener mới chiếm một port đang được listener wildcard dùng.

### Listener IPv6 wildcard có nhận IPv4 không?

Một socket `AF_INET6` bind vào `::` có thể nhận cả IPv4 nếu `IPV6_V6ONLY` tắt; khi đó địa chỉ IPv4 thường được biểu diễn dưới dạng IPv4-mapped IPv6, chẳng hạn `::ffff:192.0.2.30`. Nếu `IPV6_V6ONLY` bật, socket chỉ nhận IPv6, nên ứng dụng có thể cần một listener IPv4 riêng. Trên Linux, giá trị mặc định lấy từ `/proc/sys/net/ipv6/bindv6only` và tài liệu hiện hành ghi mặc định thường là `0`; hệ điều hành khác có thể chọn mặc định khác.

Vì vậy, dòng `:::443` trong công cụ quan sát chỉ cho biết socket dùng địa chỉ IPv6 wildcard; nó không đủ để kết luận socket có nhận IPv4 hay không. Kiểm tra `IPV6_V6ONLY` và chính sách của OS đang chạy trước khi quyết định cần một hay hai listener. Firewall và route vẫn là các lớp riêng.

## Backlog

Backlog là gợi ý/giới hạn liên quan số kết nối hoàn tất đang chờ accept; giới hạn thực tế còn phụ thuộc kernel và cấu hình hệ thống như `somaxconn`. SYN backlog và cơ chế SYN cookies có tham số riêng. Tên tham số và chi tiết implementation thay đổi theo kernel.

Trong mô hình Berkeley sockets thường gặp, kernel xử lý SYN và hoàn tất three-way handshake trước khi ứng dụng nhận socket qua `accept()`. Vì vậy listener có thể đã trả lời client thành công trong lúc connection đã established vẫn đang chờ ứng dụng. Hệ điều hành thường quản lý riêng yêu cầu SYN chưa hoàn tất (SYN/request queue) và connection hoàn tất chờ `accept()` (accept queue), nhưng cách tính backlog và giới hạn thay đổi theo kernel.

Khi accept queue đầy, stack có thể trì hoãn phản hồi, bỏ SYN/ACK hoặc dùng hành vi khác; client có thể retransmit và trải qua timeout. Đây không nhất thiết có nghĩa là không có process listen. SYN cookies giúp giảm state phải cấp cho SYN chưa xác thực bằng cách mã hóa đủ thông tin vào SYN-ACK để khôi phục khi ACK hợp lệ trở lại; chúng không làm tăng tốc `accept()` hay sửa accept queue đã đầy. Một số option TCP ít có thể được thương lượng khi dùng cookie, nên đây là cơ chế bảo vệ có trade-off, không phải cách thay thế capacity planning.

Nếu ứng dụng không accept đủ nhanh, accept queue có thể đầy; client thấy retry hoặc timeout tùy cấu hình. Nếu SYN queue chịu flood hoặc nhiều SYN không hoàn tất, kernel dùng cơ chế bảo vệ và state timeout.

## Theo một connection từ SYN tới accept

Ta dùng mô hình hai hàng đợi, không SYN cookies và không TCP Fast Open. Giả sử giới hạn hiệu dụng của accept queue là hai connection; đây là dữ liệu minh họa, không khẳng định `listen(fd, 2)` sẽ có đúng mọi hành vi/biên đếm của một kernel cụ thể. Listener là `198.51.100.20:443`. Ba client dùng endpoint khác nhau; listener vẫn LISTEN khi các child connection đổi state.

| Sự kiện | SYN/request queue | Accept queue | Connection đã giao cho ứng dụng |
| --- | --- | --- | --- |
| C1 gửi SYN, server trả SYN-ACK | C1 trong SYN_RCVD | Rỗng | Chưa có |
| C2 gửi SYN, server trả SYN-ACK | C1, C2 | Rỗng | Chưa có |
| ACK cuối của C1 hợp lệ tới | C2 | C1 đã ESTABLISHED | Chưa có |
| ACK cuối của C2 hợp lệ tới | Rỗng | C1, C2 | Chưa có |
| Ứng dụng gọi `accept()` và nhận C1 | Rỗng | C2 | C1; listener vẫn mở |
| C3 hoàn tất handshake trong chỗ vừa rảnh | Rỗng | C2, C3 | C1 vẫn là connection riêng |

C1/C2 có thể đã `connect()` thành công và gửi request trước khi ứng dụng server gọi accept lần đầu. Kernel có thể buffer dữ liệu của chúng; ACK TCP không có nghĩa handler đã đọc request. Khi ứng dụng bị treo giữa `listen()` và `accept()`, probe kết nối có thể thành công trong lúc request nghiệp vụ chờ rất lâu. Theo dõi connect latency và thời gian tới application response là hai phép đo khác nhau.

`accept()` lấy connection ra khỏi hàng đợi chờ và trả **descriptor mới**; nó không lấy port 443 ra khỏi listener. Một nghìn connection đã accept có thể cùng dùng local port 443 với các remote endpoint khác nhau. Backlog không phải giới hạn tổng số connection đang được ứng dụng phục vụ; những connection ấy còn bị giới hạn bởi memory, descriptor, worker/event loop và tài nguyên downstream.

Nếu C4 tới khi C2/C3 đang lấp accept queue, không suy ra một phản hồi chung cho mọi hệ điều hành. Một stack có thể bỏ qua yêu cầu/retry, một chính sách khác có thể reset; kết quả còn phụ thuộc giai đoạn handshake và cấu hình. Trong một số tình huống client đã nhận SYN-ACK và nghĩ mình ESTABLISHED trong khi phía server chưa thể hoàn tất child connection. Chỉ một `ss` snapshot phía server hoặc một dòng “connect succeeded” ở client không đủ tái dựng trạng thái cả hai đầu.

Trên Linux, `listen(backlog)` đặt giới hạn cho connection đã hoàn tất handshake đang chờ `accept()`, sau đó kernel cap giá trị theo `net.core.somaxconn`. Hàng SYN chưa hoàn tất chịu giới hạn/cơ chế riêng, gồm `net.ipv4.tcp_max_syn_backlog` và SYN cookies. Xem `ss -lnt` để quan sát queue của listener và đối chiếu `sysctl net.core.somaxconn net.ipv4.tcp_max_syn_backlog`; hai queue trả lời hai tình trạng server khác nhau.

### Linux xử lý accept queue đầy như thế nào?

Linux có thêm công tắc `net.ipv4.tcp_abort_on_overflow`. Mặc định là `0`: nếu queue đầy do một đợt tăng kết nối ngắn, kết nối có thể hồi phục khi ứng dụng accept và giải phóng chỗ. Đặt thành `1` khiến kernel reset các kết nối khi dịch vụ nghe quá chậm và không theo kịp. Đây là chính sách riêng của Linux, không phải ý nghĩa portable của `listen()`.

Ví dụ, nếu event loop chỉ khựng vài trăm mili giây rồi chạy lại, reset ngay các connection đang chờ có thể biến một đợt nghẽn ngắn thành lỗi thấy được ở client. Tài liệu kernel khuyên chỉ bật tùy chọn này khi đã chắc daemon không thể được tinh chỉnh để accept nhanh hơn; bật nó còn có thể gây hại cho client. Nó không tăng sức xử lý, không làm accept queue rộng hơn và không sửa hàng SYN đầy. Khi thấy queue tăng, trước hết kiểm tra tốc độ gọi `accept()`, worker/event loop, CPU và downstream.

Cuốn sách ghi lại một phép thử phụ thuộc phiên bản: trên Linux được thử, bốn connection đầu hoàn tất tức thì rồi các lượt sau hoàn tất theo từng cặp cách nhau khoảng chín giây; Solaris 8 và FreeBSD 4.7 hoàn tất hai lượt đầu, còn lượt thứ ba trở đi bị timeout. Đây là kết quả của đúng hệ điều hành, chương trình thử và cấu hình trong sách, không phải dự đoán cho Linux hay BSD hiện nay. Điều cần giữ lại là khi hàng đợi đầy, thời điểm client báo connect thành công và thời điểm ứng dụng bắt đầu xử lý có thể khác nhau; hành vi cụ thể phải được xác định ở stack đang chạy.

## Backlog mua thêm thời gian cho burst

Giả sử sau giai đoạn bắt tay có trung bình ba connection/s muốn vào accept queue, còn ứng dụng chỉ accept một connection/s trong một khoảng tải kéo dài. Bỏ qua retry và dao động để tính gần đúng, hàng đợi tăng hai connection mỗi giây. Queue bốn chỗ từ rỗng sẽ đầy sau khoảng hai giây; tăng lên tám chỗ cho khoảng bốn giây. Tốc độ accept vẫn một/s, nên backlog lớn hơn kéo dài thời gian hấp thụ burst chứ không sửa thiếu năng lực lâu dài.

Nếu burst dừng sớm và ứng dụng tiếp tục accept, backlog có ích: các connection đang chờ có cơ hội được phục vụ thay vì bị từ chối/retry ngay. Đổi lại chúng giữ state/buffer và chịu queueing latency. Khi client có deadline ngắn hơn thời gian chờ dự kiến, giữ nhiều connection hơn có thể làm người dùng chờ lâu rồi vẫn thất bại. Chọn backlog cùng giới hạn concurrency/deadline và khả năng ứng dụng bắt kịp; đừng coi số queue lớn là một mục tiêu tự thân.

## Chẩn đoán

`ss -lnt` hiển thị listener; với socket listening, cột queue có thể cho biết số kết nối đang chờ và backlog giới hạn. `ss -s`, counters TCP trong `/proc/net/netstat`, log ứng dụng và metrics accept rate giúp xác định tầng nghẽn.

Tăng backlog chỉ hấp thụ burst lâu hơn; nó không làm application xử lý nhanh hơn. Cần xem worker count, event loop stall, CPU, file descriptor limit và thời gian accept.

## Thử đổi vị trí đang chờ

**1. Server có 1000 connection đã accept và accept queue rỗng, backlog=128. Có vi phạm backlog không?** Không. 1000 connection đang do ứng dụng giữ không nằm trong queue chờ accept. Chúng có giới hạn tài nguyên khác; backlog không phải pool size.

**2. SYN queue ít nhưng accept queue liên tục đầy, CPU/event loop stall. Bật SYN cookies có sửa tốc độ phục vụ không?** Không. Cookies giảm cấp state cho handshake chưa hoàn tất; không làm accept/handler chạy nhanh hơn. Kiểm tra thời gian giữa các lần accept và nguyên nhân stall; tăng queue chỉ hấp thụ tạm thời.

**3. Client connect thành công nhưng server chưa gọi accept; server có thể từ chối IP client bằng cách làm connect trước đó “chưa từng thành công” không?** Không. Sau khi nhận socket, ứng dụng có thể đóng/reset hoặc từ chối ở giao thức ứng dụng, nhưng không đảo ngược kết quả connect mà client đã quan sát. Lọc trước handshake là một cơ chế khác cần được đặt đúng tầng.

**4. Server bind `127.0.0.1:8080`, firewall cho phép port 8080. Vì sao máy khác vẫn không kết nối được tới địa chỉ LAN của server?** Listener chỉ gắn với loopback, nên gói gửi tới địa chỉ LAN không khớp socket đó. Quy tắc firewall không đổi địa chỉ mà socket đã bind; server phải bind địa chỉ LAN hoặc wildcard nếu muốn nhận ở đó, rồi vẫn cần đường mạng và chính sách lọc phù hợp.

**5. Queue đầy trong một burst ngắn; có nên bật `tcp_abort_on_overflow` để server hồi phục nhanh hơn không?** Không mặc định. Bật nó khiến Linux reset connection khi listener không theo kịp; nó không làm ứng dụng accept nhanh hơn. Trước tiên xác định vì sao accept bị chậm và chỉ cân nhắc công tắc này khi đã hiểu tác động tới client.

**6. Hai connection đã thiết lập cùng dùng local port `443`. Điều đó có làm TCP nhầm chúng không?** Không. TCP phân biệt cả địa chỉ và port hai đầu; khác remote address hoặc remote port thì 4-tuple khác. Listener tiếp tục chờ connection mới, còn mỗi connection được đại diện bằng socket riêng.

**7. Server có một listener `AF_INET6` ở `::`. Có thể khẳng định nó nhận cả client IPv4 không?** Không. Còn tùy `IPV6_V6ONLY` và mặc định của OS. Trên Linux, hãy kiểm tra giá trị `bindv6only` hoặc trạng thái cấu hình socket; `::` tự nó không chứng minh listener dual-stack.

## Đọc tiếp

Socket server cần phối hợp backlog với worker pool, timeout và giới hạn tài nguyên process.
