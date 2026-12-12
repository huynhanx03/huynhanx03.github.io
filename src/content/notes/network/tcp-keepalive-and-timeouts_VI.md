---
title: "TCP keepalive, application heartbeat và timeout"
category: "Network"
tags: ["network", "tcp", "keepalive", "timeout"]
description: "Phân biệt TCP keepalive với deadline ứng dụng, idle timeout của NAT và cơ chế phát hiện peer chết."
updated: 2026-10-28
sources:
  - title: "Requirements for Internet Hosts (RFC 1122), TCP Keep-Alives"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.6"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "Linux TCP manual (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "OpenSSH client configuration (ssh_config)"
    url: "https://man.openbsd.org/ssh_config"
  - title: "OpenSSH server configuration (sshd_config)"
    url: "https://man.openbsd.org/sshd_config"
translationKey: "network/tcp-keepalive-and-timeouts"
---

TCP connection có thể im lặng nhưng vẫn hợp lệ; cũng có thể peer đã mất mà local host chưa biết. Keepalive gửi probe sau thời gian idle để kiểm tra một số lỗi kết nối. Nó thường không đủ nhanh cho deadline của request và không thay heartbeat nghiệp vụ.

## TCP keepalive

Ứng dụng bật keepalive riêng trên từng socket bằng `SO_KEEPALIVE`; trên Linux có thể đặt thời gian và số lần probe toàn hệ thống hoặc ghi đè cho từng socket bằng `TCP_KEEPIDLE`, `TCP_KEEPINTVL`, `TCP_KEEPCNT`. RFC 1122 quy định tính năng này tắt mặc định, ứng dụng có thể bật/tắt theo connection, và khoảng idle mặc định không ngắn hơn 2 giờ. Linux hiện đặt mặc định lần lượt là 7200 giây, 75 giây và 9 lần. Xem cấu hình đang chạy bằng `sysctl net.ipv4.tcp_keepalive_time net.ipv4.tcp_keepalive_intvl net.ipv4.tcp_keepalive_probes`; không lấy một mặc định của Linux làm mặc định cho mọi OS.

Keepalive kiểm tra peer/path ở tầng TCP; một process ứng dụng có thể treo nhưng kernel vẫn ACK. Vì vậy kết nối sống không đảm bảo service khỏe.

### Keepalive hoạt động thế nào?

Khi connection không có hoạt động trong khoảng `keepalive time`, endpoint đã bật tính năng gửi probe. Nếu không nhận phản hồi, nó gửi các probe tiếp theo theo `keepalive interval`; một probe mất riêng lẻ không được xem là đủ để kết luận connection đã hỏng. Sau số lần thử cấu hình, TCP báo lỗi cho ứng dụng và thường đóng connection. Phản hồi ACK chỉ chứng minh TCP phía bên kia còn trả lời qua đường đi lúc ấy; nó không chứng minh ứng dụng đang chạy.

Keepalive probe thường không mang dữ liệu ứng dụng. TCP gửi segment có sequence number ngay trước byte kế tiếp mà peer mong đợi, để segment không làm thay đổi stream nhưng vẫn khiến TCP phía kia trả ACK. Một số triển khai có thể gửi một byte “rác” để tương thích với thiết bị xử lý không đúng; ứng dụng nên dựa vào ý nghĩa phản hồi TCP, không phụ thuộc một dạng byte cụ thể. Probe/ACK keepalive không phải dữ liệu ứng dụng mới và không được TCP truyền lại như segment dữ liệu thông thường.

Khi không có ACK, TCP không biết chắc peer đã tắt hay đường truyền đang tạm hỏng. Bốn kết quả có thể quan sát là:

| Tình huống ở peer hoặc đường truyền | Phản hồi quan sát được | Ý nghĩa |
|---|---|---|
| Peer và đường truyền vẫn hoạt động | ACK bình thường | TCP peer phản hồi; service vẫn có thể treo. |
| Peer tắt hoặc chưa khởi động xong | Không có phản hồi | Sau giới hạn thử, TCP báo lỗi; chưa phân biệt được peer với path. |
| Peer khởi động lại, mất state của connection | Thường nhận RST | Connection cũ không còn tồn tại ở peer. |
| Peer còn sống nhưng path tạm unreachable | Thường không có phản hồi | Với TCP, điều này thường giống peer tắt; ICMP lỗi có thể bổ sung thông tin nếu tới được sender. |

### Đọc packet capture: ba kết quả khác nhau

Một probe được ACK cho biết TCP bên kia vẫn giữ state của connection. Nếu máy bên kia đã khởi động lại và quên state đó, probe kế tiếp có thể nhận RST ngay. Nếu đường truyền bị ngắt, probe không nhận được phản hồi; sender không thể tự biết peer đã tắt hay chỉ đang bị cô lập.

Ba trace trong *TCP/IP Illustrated* minh họa ranh giới này. Ở trace thứ hai, probe đầu được ACK trước khi server khởi động lại; probe sau đó nhận RST vì server không còn connection cũ. Ở trace thứ ba, probe đầu cũng được ACK rồi đường truyền bị ngắt. Các probe tiếp theo cách nhau 75 giây đều im lặng; client cuối cùng tự đóng connection. RST cuối mà client gửi để báo việc đóng connection cũng không tới được server vì path vẫn hỏng. Khoảng 75 giây và số probe trong hai trace này là cấu hình của ví dụ, không phải mặc định áp dụng cho mọi hệ điều hành.

Trace đầu còn cho thấy một retransmission dữ liệu sau khoảng 200 ms do delayed ACK. Đó là retransmission timer của dữ liệu, không phải keepalive thử lại: keepalive chạy theo timer riêng và bản thân probe không được TCP truyền lại. Khi đọc capture, hãy nhìn loại segment và timer gây ra nó thay vì gộp mọi gói lặp vào cùng một cơ chế.

Một lần đóng kết nối có trật tự thường gửi FIN, nên peer có thể nhận EOF mà không cần chờ keepalive. Mất điện hoặc crash không gửi FIN; khi kết nối im lặng, keepalive mới có thể giúp phát hiện kiểu mất state đó.

Trên Linux, các mặc định hiện hành là `tcp_keepalive_time=7200` giây, `tcp_keepalive_intvl=75` giây và `tcp_keepalive_probes=9`. Nếu application bật `SO_KEEPALIVE` nhưng không đặt timer riêng, phát hiện có thể mất xấp xỉ `7,200 + 9 × 75 = 7,875` giây, khoảng 2 giờ 11 phút. Đây là thời lượng gần đúng của Linux với các giá trị mặc định; socket, kernel hay hệ điều hành khác có thể đổi các giá trị này.

Keepalive là tùy chọn TCP, không phải polling bắt buộc trong giao thức. Chỉ endpoint gửi probe cần bật keepalive; peer có thể ACK bằng xử lý TCP bình thường mà không cần bật timer riêng ([RFC 1122](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.6)). Linux dùng các giá trị nêu trên nếu ứng dụng không đặt giá trị riêng cho socket; các hệ điều hành khác có tham số và mặc định riêng. [Tài liệu Linux TCP sysctl](https://docs.kernel.org/networking/ip-sysctl.html) mô tả các giá trị hiện hành của kernel.

### Chọn đúng loại kiểm tra

| Cơ chế | Điều nó trả lời | Điều nó không trả lời |
|---|---|---|
| TCP keepalive | TCP peer còn phản hồi trên path sau thời gian idle không? | Process/service có khỏe không? Request đã được xử lý chưa? |
| Application heartbeat | Ứng dụng/service có trả lời thông điệp kiểm tra không? | Thao tác nghiệp vụ cụ thể đã commit hay chưa, trừ khi thông điệp được thiết kế để kiểm tra điều đó. |
| Request deadline | Caller sẽ chờ tối đa bao lâu cho thao tác này? | Idle connection còn dùng được không? |
| `TCP_USER_TIMEOUT` | Dữ liệu gửi đi chưa được ACK, hoặc dữ liệu chờ gửi vì receiver quảng bá zero window, được giữ tối đa bao lâu trước khi TCP đóng connection? | Khi nào probe keepalive được gửi; request nghiệp vụ đã hoàn tất chưa? |
| NAT/load balancer/firewall idle timeout | Middlebox giữ state của connection idle bao lâu? | Peer/service có còn hoạt động không? |

TCP keepalive có thể dọn connection half-open hoặc giữ một số state NAT, nhưng mạng chập chờn có thể làm nó đóng một connection vẫn dùng được. Timeout NAT, load balancer và firewall độc lập; middlebox có thể xóa state trước probe đầu tiên. Cấu hình interval ngắn hơn timeout middlebox có thể giúp giữ state, nhưng chỉ khi thiết bị cho phép probe đi qua và gia hạn state.

Application heartbeat có thể yêu cầu phản hồi từ tầng dịch vụ. Với SSH, `TCPKeepAlive` dùng TCP socket option; `ServerAliveInterval` ở client và `ClientAliveInterval` ở server gửi thông điệp SSH trong kênh được mã hóa. OpenSSH mô tả loại thứ hai chống giả mạo trên đường truyền tốt hơn TCP keepalive thuần.

Đặt interval cần xét cả thời hạn idle của middlebox, độ trễ phát hiện mong muốn, tải probe và khả năng có lỗi mạng tạm thời. `TCP_USER_TIMEOUT` là giới hạn thời gian dữ liệu còn chưa được ACK; trên Linux, khi bật cùng keepalive, nó chi phối lúc đóng connection do keepalive thất bại nhưng không đổi thời điểm gửi probe. Với RPC, heartbeat không thay deadline; retry sau timeout vẫn cần idempotency vì server có thể đã xử lý request nhưng phản hồi bị mất.

### Giới hạn và rủi ro

Probe/ACK TCP không có mã hóa hay xác thực ở tầng TCP; kẻ quan sát có thể suy ra nhịp timer, còn feedback giả mạo có thể kéo dài thời gian giữ tài nguyên trong một số tình huống. Keepalive timer cũng khác retransmission timer: nó kiểm tra connection idle, không thay cơ chế gửi lại dữ liệu chưa được ACK. Vì vậy đừng dùng keepalive để đo sức khỏe ứng dụng, đảm bảo request đã xử lý, hay làm cơ chế duy nhất cho tính sẵn sàng.

## Heartbeat ứng dụng

Heartbeat có thể yêu cầu service xác nhận trạng thái ở tầng ứng dụng, phát hiện worker không xử lý. Nhưng heartbeat quá dày làm tải tăng; timeout quá ngắn gây false positive khi GC pause, scheduler stall hoặc network jitter.

## Deadline và idle timeout middlebox

Deadline giới hạn thời gian caller chờ một thao tác. NAT/load balancer/firewall có thể xóa connection idle trước khi TCP keepalive gửi probe. Thiết kế cần phối hợp interval keepalive, idle timeout middlebox và application deadline.

Retry sau timeout cần idempotency/operation ID vì peer có thể đã xử lý nhưng response bị mất. Đóng connection không rollback công việc phía server.

## Tóm tắt

- TCP keepalive kiểm tra connection idle, thường không phù hợp phát hiện nhanh.
- TCP ACK không chứng minh process ứng dụng đang khỏe.
- Heartbeat ứng dụng kiểm tra semantics cao hơn nhưng cần chọn timeout hợp lý.
- Middlebox có idle timeout riêng; connection có thể bị dọn dù endpoint còn sống.
- Timeout/retry cần idempotency vì trạng thái remote có thể không rõ.

## Tự kiểm tra

**Keepalive thành công chứng minh server xử lý request?** Không; kernel có thể trả ACK thay ứng dụng.

**Timeout nghĩa server chắc chắn không thực hiện thao tác?** Không; response có thể mất sau khi thao tác hoàn tất.

**Đặt heartbeat 1 ms giúp phát hiện lỗi nhanh và tốt hơn?** Không; false positive và overhead có thể tăng.

## Đọc tiếp

Khi server lắng nghe port, backlog và bind address cũng quyết định kết nối vào được nhận thế nào.
