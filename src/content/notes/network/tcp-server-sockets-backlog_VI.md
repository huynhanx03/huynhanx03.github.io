---
title: "TCP server: socket, bind, listen và backlog"
category: "Network"
tags: ["network", "tcp", "socket", "server"]
description: "Theo một TCP server từ lúc tạo socket đến khi nhận client, và hiểu listener khác connection ở đâu."
updated: 2026-10-29
translationKey: "network/tcp-server-sockets-backlog"
---

Một port đang mở chỉ cho biết máy có endpoint đang chờ hoặc nhận kết nối ở thời điểm đó. Để hiểu server thực sự làm gì, hãy lần theo đường đi từ socket listener tới socket riêng của từng client.

## Từ socket đến client đầu tiên

Với Berkeley sockets, server thường đi qua bốn bước:

1. `socket()` tạo endpoint TCP và trả về file descriptor để chương trình dùng.
2. `bind()` gắn endpoint với địa chỉ IP cục bộ và port mà server muốn nhận kết nối.
3. `listen()` đánh dấu socket là listener thụ động, sẵn sàng nhận yêu cầu kết nối.
4. `accept()` nhận một kết nối đang chờ và trả về file descriptor mới cho socket đã kết nối.

Socket là endpoint do kernel quản lý; file descriptor chỉ là tay cầm trong tiến trình. `accept()` không thay listener bằng client mới. Listener gốc tiếp tục chờ các client khác, còn socket mới đại diện cho một kết nối cụ thể.

## Bind giới hạn địa chỉ đích

Địa chỉ bind cho kernel biết gói gửi tới địa chỉ cục bộ nào có thể khớp với listener:

| Listener | Phạm vi cơ bản |
| --- | --- |
| `127.0.0.1:8080` | Chỉ nhận kết nối gửi tới loopback IPv4 của chính máy. |
| `192.0.2.20:8080` | Nhận kết nối gửi tới địa chỉ cục bộ `192.0.2.20`. |
| `0.0.0.0:8080` | Wildcard IPv4, dùng cho các địa chỉ IPv4 cục bộ mà socket bao phủ. |

Bind vào IP cụ thể không tự mở firewall hay tạo route; bind một IP cũng không đồng nghĩa bắt buộc packet phải đi vào qua đúng một thiết bị mạng. Nếu muốn chọn thiết bị, đó là ràng buộc riêng và phụ thuộc hệ điều hành. IPv4/IPv6 cũng có quy tắc riêng về việc một listener có nhận được cả hai họ địa chỉ hay không.

## Vì sao nhiều client dùng chung một port được?

Sau khi TCP thiết lập kết nối, kernel nhận diện mỗi kết nối bằng bộ bốn giá trị:

```text
địa chỉ IP cục bộ, port cục bộ, địa chỉ IP peer, port peer
```

Ví dụ hai client cùng kết nối `192.0.2.20:443`:

```text
192.0.2.20:443 ↔ 198.51.100.8:52000
192.0.2.20:443 ↔ 198.51.100.8:52001
```

Port server giống nhau nhưng port nguồn khác nhau, nên đây là hai connection riêng. Listener vẫn ở trạng thái `LISTEN`; mỗi connection đã thiết lập có socket riêng. Port `443` vì vậy không phải danh tính của một connection hay bằng chứng ứng dụng đang khỏe.

## `listen()` và `accept()` không xảy ra cùng lúc

TCP có thể hoàn tất three-way handshake trước khi ứng dụng gọi `accept()`. Vì thế client có thể thấy `connect()` thành công trong lúc connection vẫn đang chờ server xử lý. Nếu client gửi dữ liệu sớm, TCP phía server có thể giữ dữ liệu trong buffer để ứng dụng đọc sau.

Hãy phân biệt hai câu hỏi: “TCP đã thiết lập connection chưa?” và “Ứng dụng đã nhận, đọc và xử lý request chưa?”. Một probe thành công ở tầng kết nối không trả lời câu hỏi thứ hai.

`backlog` liên quan đến số connection đang chờ ứng dụng nhận; nó không phải số worker hay tổng số client server có thể phục vụ. SYN chưa hoàn tất và connection đã bắt tay xong là hai giai đoạn khác nhau. Cách kernel tính giới hạn và xử lý lúc queue đầy phụ thuộc hệ điều hành, phiên bản và cấu hình.

Để xem trace hai queue, giới hạn `somaxconn`, SYN cookies, khác biệt `SO_REUSEADDR`/`SO_REUSEPORT` và cách chẩn đoán server quá tải, đọc bài [TCP listen backlog, SYN queue và accept queue](../tcp-listen-backlog-accept-queue/).

## Vòng đời và tài nguyên

Lỗi tại `socket()`, `bind()`, `listen()` và `accept()` có thể chỉ các vấn đề khác nhau. Nếu setup thất bại, đóng các file descriptor đã tạo; khi một phiên kết thúc, cũng đóng socket kết nối tương ứng. Timeout và giới hạn concurrency giúp client chậm không giữ tài nguyên vô hạn.

## Tóm tắt

- Listener bind địa chỉ/port cục bộ rồi chờ connection mới.
- `accept()` trả socket mới cho một client; listener gốc vẫn tiếp tục hoạt động.
- TCP phân biệt connection bằng bộ 4-tuple, nên nhiều client có thể cùng dùng port server.
- Bắt tay xong không có nghĩa ứng dụng đã đọc hay xử lý request.
- Backlog là một queue limit; chi tiết quá tải thuộc hệ điều hành và cấu hình.

## Tự kiểm tra

**Hai client dùng cùng địa chỉ và port server `192.0.2.20:443`. Vì sao TCP không gộp họ thành một connection?** Vì địa chỉ/port peer khác nhau làm bộ 4-tuple khác nhau.

**`accept()` trả về listener hay socket khác?** Socket đã kết nối mới cho client đó; listener gốc tiếp tục nhận client khác.

**`connect()` thành công có chứng minh server đã xử lý request chưa?** Không. Nó cho biết kết quả kết nối TCP từ góc nhìn client; ứng dụng server có thể chưa gọi `accept()` hoặc chưa đọc dữ liệu.

## Đọc tiếp

Để đi sâu vào hàng đợi TCP và hành vi khi quá tải, mở bài [TCP listen backlog, SYN queue và accept queue](../tcp-listen-backlog-accept-queue/).

## Nguồn

- *TCP/IP Illustrated, Volume 1*, 2nd ed., §13.7.1–§13.7.4, tr. 632–640: port, listener, địa chỉ bind, endpoint của client, hàng đợi và ranh giới giữa handshake với `accept()`.
- Linux [`ip(7)`](https://man7.org/linux/man-pages/man7/ip.7.html), [`listen(2)`](https://man7.org/linux/man-pages/man2/listen.2.html) và [`accept(2)`](https://man7.org/linux/man-pages/man2/accept.2.html) cho hành vi API Linux.
