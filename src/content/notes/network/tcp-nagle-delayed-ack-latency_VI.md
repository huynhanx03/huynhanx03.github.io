---
title: "Nagle, delayed ACK và độ trễ TCP"
category: "Network"
tags: ["network", "tcp", "latency"]
description: "Giải thích tương tác giữa Nagle algorithm và delayed ACK, cùng cách đo thay vì tắt tối ưu theo cảm tính."
sources:
  - title: "Congestion Control in IP/TCP Internetworks"
    url: "https://www.rfc-editor.org/rfc/rfc896.html"
  - title: "Requirements for Internet Hosts — Communication Layers"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Transmission Control Protocol (TCP)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
updated: 2026-10-28
translationKey: "network/tcp-nagle-delayed-ack-latency"
---

Khi một ứng dụng gửi nhiều mẩu dữ liệu nhỏ, TCP phải cân bằng hai điều: gửi ngay để giảm thời gian chờ hay ghép các mẩu lại để giảm số segment. Nagle xử lý phía gửi; delayed ACK xử lý phía nhận. Chúng giảm lượng packet ở nhiều workload, nhưng một luồng request/response có thể phải chờ ACK trước khi gửi phần tiếp theo.

## ACK có thể đi cùng dữ liệu phản hồi

Trong một ứng dụng tương tác, client gửi một byte người dùng vừa nhập. Server nhận byte đó rồi ứng dụng tạo byte echo để gửi ngược lại. TCP server có thể đặt ACK xác nhận byte từ client và dữ liệu echo vào cùng một segment. Nếu ACK được gửi riêng trước khi echo sẵn sàng, server cần thêm một segment nữa cho dữ liệu phản hồi. Gộp ACK với dữ liệu hữu ích thường giảm packet mà vẫn giữ nguyên hai luồng byte độc lập.

Việc gộp phụ thuộc thời điểm dữ liệu ứng dụng sẵn sàng và lúc TCP quyết định gửi ACK; TCP không cam kết mỗi lần nhập ký tự sẽ tạo đúng một packet. PSH không tạo ranh giới message và cũng không buộc Nagle gửi ngay một mẩu nhỏ khi còn dữ liệu chưa ACK.

## Khi nào Nagle giữ dữ liệu lại?

Giả sử một kết nối chưa có byte nào đang chờ ACK. Ứng dụng gọi `write()` với 12 byte, nhỏ hơn MSS hiệu dụng. TCP có thể gửi chúng ngay vì chưa có dữ liệu đang bay. Trước khi ACK quay về, ứng dụng gọi `write()` thêm 8 byte. Theo Nagle, TCP giữ 8 byte trong send buffer nếu tổng dữ liệu chưa đủ một segment đầy; khi ACK xác nhận phần đang bay hoặc buffer có đủ MSS, dữ liệu được gửi tiếp. Cờ PSH không buộc TCP bỏ qua quy tắc này.

Quy tắc đó ghép các write nhỏ trong lúc mạng đang bận, giảm header và chi phí xử lý. Đổi lại, nếu ứng dụng hoặc phía nhận đang chờ chính mẩu byte bị giữ, thời gian hoàn tất message có thể phụ thuộc vào lúc ACK đến.

## Delayed ACK giảm lượt phản hồi

Receiver có thể ACK mỗi segment, nhưng như vậy một chiều dữ liệu tạo thêm gần một lượng ACK tương đương ở chiều ngược lại. Delayed ACK cho phép gộp xác nhận với dữ liệu phản hồi hoặc ACK hai segment đầy đủ bằng một lần. [RFC 9293 §3.8.6.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.3) yêu cầu không trì hoãn ACK quá 0,5 giây và khuyến nghị ACK ít nhất mỗi hai segment đầy đủ hoặc `2 × RMSS` byte dữ liệu mới. Đây là giới hạn và nhịp tối thiểu của chuẩn; ứng dụng không nên giả định mọi hệ thống dùng cùng một timer cụ thể.

## Theo dấu một lần chờ

Giả sử client gửi xong request, rồi server tạo response thành hai phần: một segment đầy MSS và một đoạn cuối 200 byte. Segment đầy được gửi đi trước. Khi ứng dụng server ghi thêm 200 byte trong lúc segment đầu còn chưa ACK, Nagle giữ phần cuối trong send buffer.

Client nhận segment đầu nhưng chưa nhận đủ response để hoàn tất thao tác. Nó trì hoãn ACK ngắn để xem có thể gộp ACK với dữ liệu gửi ngược chiều hay không. Server cần ACK để gửi nốt phần response; ứng dụng client lại đang chờ phần response còn thiếu.

| Bước | Server | Client | Vì sao chưa tiến triển? |
| --- | --- | --- | --- |
| 1 | Gửi segment response đủ MSS | Chưa nhận dữ liệu | Segment đầu tạo byte đang chờ ACK |
| 2 | Ghi thêm 200 byte; Nagle giữ lại | Nhận segment đầu, response chưa hoàn chỉnh | Server còn dữ liệu chưa gửi; client chưa có dữ liệu để trả lời cùng ACK |
| 3 | Chờ ACK cho segment đầu | Delayed ACK timer đang chạy | Server chờ ACK, ứng dụng client chờ response tiếp |
| 4 | Nhận ACK và gửi 200 byte còn lại | Nhận đủ response | Timer delayed ACK tạo ACK, phá vòng chờ |

Đây là deadlock tạm thời: delayed ACK timer cuối cùng tạo ACK nên TCP vẫn tiến triển. Thời gian cụ thể phụ thuộc cách ứng dụng chia response, thời điểm segment đến và chính sách ACK của stack. Nếu server gộp đủ response trước lần gửi, hoặc client có dữ liệu gửi ngược chiều để piggyback ACK, vòng chờ không hình thành.

Một ví dụ đo trong sách cho thấy vì sao ít packet không đồng nghĩa với latency thấp hơn: trên trace có RTT xấp xỉ 190 ms, tắt Nagle tạo 19 packet và hoàn tất trong khoảng 0,58 giây; bật Nagle còn 11 packet nhưng mất khoảng 0,80 giây. Với workload đó, gom dữ liệu giảm packet nhưng khiến một số bước phải chờ ACK theo lượt. Đây là kết quả của trace cụ thể, không phải mức tăng cố định cho mọi kết nối.

## Chọn cách xử lý theo workload

Trước tiên kiểm tra ranh giới message ở ứng dụng. Nếu protocol đã biết toàn bộ request, gom các phần rồi gửi liền nhau thường tránh tạo khoảng chờ giữa những write nhỏ. Nếu ứng dụng cần gửi ngay từng mẩu nhỏ, phép đo cho thấy Nagle tạo latency vượt ngân sách, có thể bật `TCP_NODELAY` cho socket đó. Trên Linux, tùy chọn này tắt Nagle trên connection; TCP vẫn chịu congestion control, flow control và các giới hạn gửi khác.

Tắt Nagle có thể tăng packet rate, header overhead và tải CPU. Nó không bỏ qua delayed ACK của peer, không biến TCP thành giao thức giữ ranh giới message, và không sửa buffering trong thư viện ứng dụng hoặc queueing trên đường mạng. Chọn theo latency đầu-cuối và chi phí trên workload thật, không chỉ theo cảm giác một request nhỏ phải được gửi ngay.

Khi chẩn đoán, so sánh thời điểm `write()`/`read()` với segment và ACK ở cả hai đầu. `tcpdump`/Wireshark giúp thấy sequence, ACK và khoảng chờ; `ss -ti` cho trạng thái TCP trên Linux. Capture ngay trên host có thể bị TSO/GSO/GRO thay đổi cách phân đoạn hiển thị, nên phân biệt packet mà TCP tạo với frame quan sát trên đường truyền.

## Thử đổi một điều kiện

**Client gửi 12 byte, chờ ACK, rồi gửi thêm 8 byte. Nếu gộp cả 20 byte vào một write và không có giới hạn khác, Nagle còn lý do nào để giữ phần thứ hai không?** Không: TCP có cả 20 byte trước lần gửi đầu, nên có thể gửi chung một segment nhỏ ngay khi cửa sổ cho phép. Nếu MSS nhỏ hơn 20 hoặc cửa sổ chưa mở đủ, giới hạn khác vẫn có thể chia/giữ dữ liệu.

**Bật `TCP_NODELAY` có đảm bảo server trả lời sớm hơn không?** Không. Nó chỉ bỏ điều kiện Nagle ở phía client; server vẫn có thể đợi đủ message, ACK vẫn có thể trễ, và network queue vẫn có thể tăng latency.

## Đọc tiếp

Flow control quyết định receiver còn nhận được bao nhiêu byte; congestion control quyết định sender được phép đưa bao nhiêu byte lên mạng.
