---
title: "Network service trên Linux: socket, daemon và systemd"
category: "Network"
tags: ["linux", "network", "socket", "systemd", "service"]
description: "Nối socket API với daemon, port, inetd-style activation, service account và firewall."
updated: 2026-10-28
translationKey: "network/linux-network-services-and-sockets"
---

Network service là process nhận request qua socket. Socket là endpoint giao tiếp do kernel quản lý; process thao tác với endpoint đó qua file descriptor mà `socket()` trả về. Socket có address family, kiểu socket và trạng thái; server bind/listen/accept TCP hoặc bind nhận UDP. Kernel chuyển packet tới socket theo địa chỉ/port và trạng thái.

Với TCP, server giữ một **listening socket** để chờ kết nối. `accept()` tạo socket riêng cho từng kết nối đã nhận; socket nghe tiếp tục phục vụ kết nối mới. Một server đơn giản có thể `fork()` worker cho từng client, nhưng tạo process liên tục tốn chi phí. Server tải cao thường giữ sẵn worker hoặc dùng event loop/thread pool. UDP không có kết nối TCP để `accept()`; process đọc datagram từ socket và xử lý từng message.

Không phải socket nào cũng đi qua IP. **Unix domain socket** kết nối process trên cùng máy bằng địa chỉ cục bộ (thường là pathname như `/run/...sock`, đôi khi là socket không tên), không cần interface, route hay cấu hình mạng. Linux còn có abstract socket name không tương ứng với file trong filesystem. Với pathname socket, owner/mode của file và thư mục cha góp phần kiểm soát quyền kết nối; service vẫn nên xác minh quyền/identity theo đúng ranh giới tin cậy, vì tên socket không tự xác thực request. Unix socket thường tránh phần lớn xử lý IP và hữu ích cho IPC local, nhưng hãy đo workload thật nếu hiệu năng là lý do chọn. D-Bus và một số database dùng kiểu này; `lsof -U` giúp tìm socket Unix đang mở. Loopback IP (`127.0.0.1`/`::1`) vẫn là IP networking qua kernel, còn Unix socket là một họ IPC riêng.

## Daemon lifecycle

Một TCP server thường tách **listener** khỏi socket dữ liệu. Listener gọi `socket()`, `bind()`, `listen()` rồi chờ `accept()`; mỗi lần `accept()` trả về một file descriptor mới cho một connection, còn listener tiếp tục chờ client khác. Server có thể tạo worker bằng `fork()`, giữ sẵn một nhóm process/thread, hoặc dùng event loop. Đây là lựa chọn về cách chia công việc; kernel vẫn quản lý socket và truyền byte qua file descriptor.

UDP server thường `bind()` một datagram socket rồi đọc message bằng `recvfrom()`/`recvmsg()`. Nó không có TCP handshake và không gọi `accept()` để tạo một socket cho mỗi peer. Một UDP socket vì vậy có thể phục vụ nhiều địa chỉ client, nhưng ứng dụng phải tự xử lý message mất, lặp hoặc đến sai thứ tự nếu protocol cần.

Ứng dụng mới nhận được byte/datagram; nó tự hiểu định dạng giao thức. Ví dụ, HTTP client phân biệt header với body bằng cách đọc cấu trúc HTTP và dấu phân cách giữa chúng. Kernel và TCP không biết “đây là header” hay “đây là body”; TCP chỉ giao một luồng byte. `curl -v` giúp quan sát các bước của một request; `--trace` có thể ghi cả nội dung gửi/nhận nên cần xử lý như dữ liệu nhạy cảm.

Service có thể chạy liên tục hoặc được systemd socket-activated: systemd tạo listener trước, rồi khởi động service khi có traffic. Với `Accept=no`, service thường nhận listener và tự xử lý nhiều kết nối; với `Accept=yes`, systemd có thể khởi chạy một instance cho từng kết nối, nếu service được thiết kế cho cách truyền socket đó. Activation hữu ích cho một số service, nhưng không tự làm service nhanh hay an toàn hơn; phải khớp socket unit với cách daemon nhận file descriptor.

`systemctl status`, journal và socket list giúp biết service có chạy, bind port nào và log gì. Service có thể bind loopback, wildcard hoặc interface cụ thể; firewall/NAT quyết định traffic có tới được.

Port thuộc endpoint vận chuyển chứ không phải “process number”. Trên cùng một địa chỉ local, kernel phân luồng bằng protocol, địa chỉ và port cùng trạng thái socket; TCP và UDP có thể dùng cùng số port cho các endpoint khác nhau. Listener ở `127.0.0.1` chỉ nhận traffic local qua IPv4 loopback; wildcard `0.0.0.0` có phạm vi rộng hơn. Địa chỉ bind, route, network namespace, firewall và NAT cùng quyết định ai có thể kết nối.

## Quyền và privilege separation

Service nên chạy với user riêng và quyền tối thiểu. Nếu cần bind privileged port hoặc đọc file riêng, cấp capability/permission cụ thể thay vì chạy toàn bộ daemon dưới root. Secret, working directory và writable path cần bảo vệ.

## SSH như một network service

OpenSSH minh họa hai vai trò: `ssh` là client mở kết nối, `sshd` là server lắng nghe (thường trên TCP/22). **Host key** giúp client nhận ra server; client ghi nhận key đã tin cậy trong `known_hosts`. **User key** dùng để xác thực tài khoản: client chứng minh nó giữ private key, còn server quyết định public key nào được phép, thường qua `~/.ssh/authorized_keys`. Hai loại key có chủ thể và mục đích khác nhau.

Nếu host key đổi, nguyên nhân có thể hợp lệ như cài lại máy, nhưng cảnh báo cũng có thể báo hiệu server giả hoặc tấn công MITM. Xác nhận fingerprint qua console, kênh quản trị hoặc nhà vận hành tin cậy trước khi cập nhật `known_hosts`; đừng xóa cảnh báo chỉ để kết nối chạy tiếp. Private key của user không được gửi lên server; bảo vệ nó bằng quyền file phù hợp, passphrase hoặc agent theo mô hình threat của thiết bị.

Lần kết nối đầu tiên cũng cần xác minh: nếu chỉ chấp nhận fingerprint mà chưa đối chiếu qua kênh đáng tin, trust-on-first-use chưa bảo vệ được trước kẻ chen giữa ngay lần đầu. Client config thường nằm ở `/etc/ssh/ssh_config` hoặc `~/.ssh/config`; server dùng `/etc/ssh/sshd_config`. Đây là hai cấu hình khác nhau cho hai vai trò khác nhau.

Cấu hình server thường nằm dưới `/etc/ssh/`; tên unit là `ssh` hoặc `sshd` tùy distro. `sshd -t` kiểm tra cú pháp và key files; `sshd -T` in cấu hình hiệu lực để xem giá trị sau khi áp dụng mặc định và include. Trước khi reload/restart từ xa, xác nhận port và bind address, giữ một session đang hoạt động cùng một đường khôi phục, rồi xem listener và log:

```sh
sudo sshd -t
sudo sshd -T
ss -ltnp
sudo journalctl -u ssh -u sshd
```

Nếu `sshd_config` có khối `Match`, thêm ngữ cảnh kết nối vào `sshd -T -C user=alice,host=client.example,addr=192.0.2.10` để kiểm tra cấu hình hiệu lực cho user/host đó; thay các giá trị mẫu bằng user, hostname và IP client thực tế.

`ssh -L` hoặc `ssh -R` có thể chuyển tiếp một kết nối qua SSH. Tunnel bảo vệ đoạn client–SSH server; đoạn từ endpoint SSH tới dịch vụ đích vẫn cần được bảo vệ nếu nó đi qua một mạng không tin cậy. `scp`/`sftp` chuyển file qua SSH; `rsync` qua SSH phù hợp khi cần đồng bộ nhiều file và chỉ truyền phần thay đổi.

Giới hạn quyền đăng nhập từ xa theo account và nhu cầu vận hành; thường nên dùng tài khoản định danh rồi nâng quyền có kiểm soát thay vì cho nhiều người đăng nhập trực tiếp bằng root. Xác nhận chính sách thực tế bằng cấu hình hiệu lực và quy trình quản trị của hệ thống.

## inetd và socket activation

inetd và xinetd là các superserver có thể giữ listener rồi khởi chạy chương trình khi có request. systemd cung cấp cơ chế tương tự bằng socket unit và file descriptor được truyền cho service. Không phải daemon nào cũng hỗ trợ nhận socket truyền vào; cấu hình mismatch có thể khiến process mở listener thứ hai hoặc không nhận được request. Kiểm tra unit và tài liệu của service trước khi bật activation.

TCP wrappers (`tcpd`, `/etc/hosts.allow`, `/etc/hosts.deny`) là một lớp kiểm soát truy cập dựa trên cách service được khởi chạy. Không nên cho rằng file đó đang bảo vệ daemon: xác nhận service thực sự tích hợp wrapper. Firewall host/network và policy xác thực của chính dịch vụ vẫn cần được cấu hình riêng.

## Gỡ lỗi listener và request

```sh
ss -ltnp
ss -lunp
lsof -nP -i
curl -v --connect-timeout 5 https://example.com/
```

`ss` cho biết listener TCP/UDP và địa chỉ bind; `lsof` liên hệ socket với process nếu quyền cho phép. `curl -v` cho thấy các bước client quan sát được như DNS, TCP, TLS và HTTP; nó không tự giải thích mọi nguyên nhân của lỗi. Output trace có thể chứa header xác thực, cookie, URL hoặc dữ liệu nhạy cảm, nên hãy lọc và ẩn thông tin trước khi chia sẻ.

## Tóm tắt

- Socket nối process với TCP/UDP endpoint do kernel quản.
- Service có thể bind/listen liên tục hoặc được socket-activate.
- TCP listener, socket được `accept()` và UDP datagram socket có vòng đời khác nhau.
- Bind address xác định network scope; firewall vẫn cần policy.
- Host key xác minh server; user public key xác thực user; `known_hosts` không phải `authorized_keys`.
- Dùng user/capability tối thiểu cho daemon.
- Xác minh service unit và socket unit cùng log.
- Tunnel SSH chỉ bảo vệ tới SSH endpoint; đánh giá riêng chặng còn lại.

## Tự kiểm tra

**Process chạy nghĩa port đang public trên Internet?** Không; bind address, firewall, routing/NAT quyết định.

**Socket activation làm mọi daemon khởi động nhanh hơn?** Không; cần hỗ trợ và workload phù hợp.

**Chạy daemon root là cách đơn giản an toàn?** Không; giảm privilege giảm phạm vi khi bị lỗi.

## Đọc tiếp

Đọc [Chẩn đoán mạng: từ route tới packet capture](../network-diagnostics-packet-capture/) để nối listener với packet quan sát được; xem [TCP và luồng byte](../tcp-service-byte-stream/) để hiểu ứng dụng đọc/ghi trên stream.

## Tài liệu tham khảo

- OpenSSH: [`sshd_config(5)`](https://man.openbsd.org/sshd_config), [`sshd(8)`](https://man.openbsd.org/sshd), [`ssh(1)`](https://man.openbsd.org/ssh), and [`ssh-keygen(1)`](https://man.openbsd.org/ssh-keygen)
- systemd: [`systemd.socket`](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html)
- Linux man-pages: [`socket(2)`](https://man7.org/linux/man-pages/man2/socket.2.html), [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html), [`unix(7)`](https://man7.org/linux/man-pages/man7/unix.7.html), [`ss(8)`](https://man7.org/linux/man-pages/man8/ss.8.html)
