---
title: "TCP window, flow control và Nagle"
category: "Network"
tags: ["network", "tcp", "flow control", "window"]
description: "Hiểu sliding window, receive window, zero-window, delayed ACK và tương tác với Nagle."
sources:
  - title: "Congestion Control in IP/TCP Internetworks"
    url: "https://www.rfc-editor.org/rfc/rfc896.html"
  - title: "Requirements for Internet Hosts — Communication Layers"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Transmission Control Protocol (TCP)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "Linux socket options (socket(7))"
    url: "https://man7.org/linux/man-pages/man7/socket.7.html"
  - title: "Linux TCP receive-buffer autotuning implementation"
    url: "https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c"
updated: 2026-10-30
translationKey: "network/tcp-flow-control-windows"
---

TCP không gửi từng byte rồi dừng chờ ACK từng byte. Sliding window cho phép nhiều bytes đang “in flight” cùng lúc. Receiver quảng bá receive window để báo còn bao nhiêu buffer; sender không nên vượt khả năng tiếp nhận đó.

## Flow control khác congestion control

**Flow control** bảo vệ receiver khỏi bị tràn buffer. **Congestion control** bảo vệ mạng khỏi quá tải. Lượng dữ liệu sender có thể gửi thường bị giới hạn bởi minimum của receive window và congestion window.

Receive window quá nhỏ giới hạn throughput trên đường có bandwidth-delay product lớn. Window scale option cho phép biểu diễn cửa sổ lớn hơn 65,535 bytes; nó được thương lượng khi handshake.

Mỗi chiều TCP có send window và receive window riêng. Receive window là số byte còn có thể nhận, tính từ ACK number kế tiếp; nó giới hạn điểm cuối của byte sequence mà sender có thể đưa vào mạng vì bảo vệ buffer peer. Send window theo dõi byte đã ACK, đang in-flight và còn được phép gửi. Lượng gửi mới còn có thể bị chặn bởi congestion window, nên flow control của receiver và congestion control của mạng là hai giới hạn độc lập.

ACK number tiến làm mép trái của offered window đi tới; receiver đọc dữ liệu khỏi buffer thì có thể đẩy mép phải ra xa bằng window update. Gọi `SND.UNA` là byte đầu chưa ACK, `SND.WND` là offered window, `SND.NXT` là byte kế tiếp sender sẽ gửi; lượng cửa sổ dùng được gần bằng `SND.UNA + SND.WND - SND.NXT`. TCP ưu tiên tránh làm mép phải co lùi (window shrink), kể cả khi điều đó có nghĩa phải quảng bá cửa sổ nhỏ.

## Tính byte còn được gửi, không chỉ lấy min hai cửa sổ

Giả sử một chiều A→B có đủ dữ liệu ứng dụng chờ gửi, MSS=1000 byte, không có loss, reorder, retransmission hay SACK recovery. Window scale đã được tính vào số byte bên dưới; không dùng trực tiếp giá trị 16 bit chưa scale từ header. Ta bỏ qua pacing và giới hạn cục bộ khác để nhìn rõ flow/congestion control.

B quảng bá `ACK=1001, rwnd=8000`, cho phép khoảng `[1001,9001)`. A đã gửi `[1001,4001)` và chưa nhận ACK mới: `SND.UNA=1001`, `SND.NXT=4001`, nên có 3000 byte đang chờ ACK. Giả sử `cwnd=5000` byte.

```text
Phần còn trống theo receive window = 1001 + 8000 − 4001 = 5000 byte
Phần còn trống theo congestion window = 5000 − 3000 = 2000 byte
Payload mới được phép gửi tối đa = min(5000, 2000) = 2000 byte
```

`min(rwnd,cwnd)=5000` là giới hạn tổng dữ liệu outstanding trong mô hình này, không phải quyền gửi **thêm** 5000 byte sau khi đã có 3000 byte outstanding. Flight size ở đây được tính bằng `SND.NXT−SND.UNA` vì giả định không loss/recovery; trong recovery có SACK, ước lượng dữ liệu thực sự còn trong mạng phức tạp hơn phép trừ prefix ấy. Byte đã được receiver giữ nhưng ACK còn đang trên đường vẫn được sender tính là chưa ACK.

Bây giờ B nhận hai segment đầu (2000 byte) nhưng ứng dụng chưa đọc. B gửi `ACK=3001, rwnd=6000`. Mép phải vẫn là `3001+6000=9001`: advertised window nhỏ đi 2000 nhưng **không shrink**, vì quyền nhận tới mép phải cũ vẫn còn. Ở A, khi ACK đó tới, chỉ còn `[3001,4001)` gồm 1000 byte outstanding. Nếu cwnd vẫn 5000, A còn 5000 byte chỗ theo rwnd và 4000 byte chỗ theo cwnd, nên được gửi thêm tối đa 4000 byte.

Nếu ứng dụng B sau đó đọc 2000 byte và gửi `ACK=3001, rwnd=8000`, ACK không tiến nhưng mép phải tăng tới 11001. Đây là window update: application read giải phóng buffer, không nhận thêm byte từ mạng. Với cwnd vẫn 5000 và 1000 byte outstanding, allowance gửi mới vẫn chỉ 4000. Tăng receive window chưa giải quyết giới hạn do congestion window. Với `cwnd=2000`, allowance chỉ còn 1000 dù rwnd đã 8000.

Số window là quyền nhận một khoảng sequence, liên quan tới buffer nhưng không phải mọi lúc đều bằng số byte vật lý rảnh. Receiver còn có SWS avoidance, out-of-order data và chính sách cấp buffer. Các ACK/window update có thể bị reorder, nên sender phải xét tính mới của thông tin; không lấy giá trị win của packet cuối cùng xuất hiện trên màn hình làm trạng thái chắc chắn.

### Nhận ra window update cũ sau khi segment bị đảo thứ tự

TCP không chọn window theo kiểu “packet đến sau cùng thắng”. Với một segment đã qua kiểm tra sequence và ACK, sender chỉ cập nhật `SND.WND` nếu ACK nằm trong phạm vi chấp nhận `SND.UNA ≤ SEG.ACK ≤ SND.NXT` và cặp sequence/ACK của nó không cũ hơn cặp đã dùng lần trước. Hai biến `SND.WL1` và `SND.WL2` lưu lần lượt `SEG.SEQ` và `SEG.ACK` của window update được nhận gần nhất. Quy tắc là:

```text
chấp nhận window update nếu:
    SND.WL1 < SEG.SEQ
    hoặc (SND.WL1 == SEG.SEQ và SND.WL2 ≤ SEG.ACK)
```

Nếu nhận, TCP gán `SND.WND = SEG.WND` và lưu cặp sequence/ACK mới vào `SND.WL1/SND.WL2`. Sequence number là số modulo 2³²; so sánh thực tế dùng quy tắc thứ tự TCP, không dùng phép `<` số nguyên thông thường qua điểm wraparound. Trace dưới đây dùng số nhỏ, không wrap, và giả định mọi segment đều qua các kiểm tra nhận dữ liệu/ACK khác; bảng chỉ theo dõi việc cập nhật window.

Giả sử `SND.UNA=1200`, `SND.NXT=2000`, marker hiện tại là `(SND.WL1,SND.WL2)=(5000,1200)` và `SND.WND=4000`.

| Segment đến | Quyết định với marker hiện tại | Trạng thái sau đó |
| --- | --- | --- |
| `(SEQ=5001, ACK=1200, WND=6000)` | SEQ lớn hơn 5000, nhận update | `WND=6000`, marker `(5001,1200)` |
| `(SEQ=5000, ACK=1200, WND=0)` đến trễ | SEQ nhỏ hơn marker; bỏ qua window cũ | `WND` vẫn là 6000, marker không đổi |
| `(SEQ=5001, ACK=1300, WND=7000)` | SEQ bằng marker, ACK không nhỏ hơn 1200; nhận update | `WND=7000`, marker `(5001,1300)` |

ACK cũ có thể vẫn đủ điều kiện trong phạm vi `SND.UNA…SND.NXT`, vì vậy cặp `SND.WL1/SND.WL2` có vai trò riêng: nó ngăn một quảng bá cửa sổ cũ ghi đè trạng thái mới chỉ vì segment bị reorder. Cơ chế này chỉ quyết định có thay `SND.WND` hay không; nó không thay thế kiểm tra sequence, ACK, loss recovery hoặc congestion control. Đối chiếu [RFC 9293 §3.10.7](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7), quy tắc xử lý segment đến.

Mô hình sliding window dựa trên §15.5.1 của *TCP/IP Illustrated, Volume 1, second edition*; [RFC 9293 §3.8.6](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6) đối chiếu quản lý window. Công thức ở đây là giới hạn cho trace đã nêu, không phải mô phỏng toàn bộ scheduler TCP.

## Zero window và persist

Receiver có thể quảng bá window bằng 0 khi buffer đầy. Sender tạm dừng dữ liệu nhưng dùng persist timer/probe để biết khi window mở lại, tránh deadlock nếu cập nhật window bị mất. Ứng dụng đọc chậm socket có thể gây zero-window dù mạng vẫn khỏe.

Window update thường là pure ACK nên bản thân nó không được retransmit như byte dữ liệu. Nếu update mở cửa sổ bị mất, sender và receiver có thể cùng chờ. Persist timer làm sender thăm dò định kỳ bằng segment nhỏ buộc peer gửi ACK kèm window hiện tại; khoảng thăm dò thường backoff. Persist khác retransmission timer: mục đích của nó là phá deadlock cửa sổ đóng, và nó có thể tiếp tục lâu khi peer vẫn quảng bá zero window. Điều này giữ state/tài nguyên nên application cũng cần deadline và chính sách timeout riêng.

### Một update mất, hai đầu chờ nhau

Giả sử B có receive buffer cố định 4000 byte, đã nhận đủ `[1,4001)` nhưng ứng dụng chưa đọc. B đã ACK 4001 và quảng bá win=0; A còn dữ liệu bắt đầu ở byte 4001 đang chờ gửi. Không có dữ liệu cũ chưa ACK trong ví dụ này.

| Bước | Sender A biết gì? | Receiver B thực sự có gì? | Kết quả |
| --- | --- | --- | --- |
| 1. Nhận `ACK=4001, win=0` | Không được phát payload mới thông thường | Buffer chứa 4000 byte | A giữ dữ liệu chờ gửi và vào cơ chế persist |
| 2. A probe một byte tại seq=4001 | Chưa biết cửa sổ đã mở chưa | Buffer vẫn đầy | B không nhận byte đó, trả `ACK=4001, win=0` |
| 3. Ứng dụng B đọc 2000 byte | A vẫn chỉ biết win=0 | B có 2000 byte rảnh | B gửi `ACK=4001, win=2000`, nhưng update bị mất |
| 4. Probe kế tiếp gửi lại byte seq=4001 | A vẫn đang dò cửa sổ | B có chỗ và nhận một byte | B trả `ACK=4002, win=1999`; A biết stream đã tiến và window đã mở |
| 5. A tiếp tục gửi | Có quyền gửi trong window mới | Buffer còn 1999 byte theo trace | Vẫn phải tuân cwnd và các giới hạn gửi khác |

Nếu không có bước 4, A chờ update trong khi B chờ dữ liệu, dù mạng đã có thể truyền và buffer đã có chỗ. Probe không mở buffer thay cho ứng dụng; nó làm **trạng thái cửa sổ hiện tại** được báo lại. Nếu B vẫn đầy, ACK vẫn 4001; không được coi byte probe là đã nhận chỉ vì B có trả lời.

Trace chọn probe chứa byte dữ liệu đang chờ để minh họa; stack có thể chọn dạng probe khác. [RFC 1122 §4.2.2.17](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.2.17) yêu cầu hỗ trợ zero-window probing và khuyến nghị gửi probe đầu sau một RTO, rồi tăng dần khoảng chờ. Thời điểm chính xác phụ thuộc TCP stack; ứng dụng không nên dựa vào một chu kỳ cố định.

| Cơ chế | Điều kiện cần xử lý | Probe/ACK cho biết gì? | Điều không thể kết luận |
| --- | --- | --- | --- |
| Retransmission | Byte đã gửi chưa được xác nhận | Receiver đã ACK thêm byte nào, có lỗ hổng nào | Một timeout không tự chứng minh packet đã mất |
| Persist / zero-window probe | Có dữ liệu muốn gửi nhưng cửa sổ peer đóng | Window hiện tại; byte probe có thể được nhận khi có chỗ | Peer trả ACK win=0 không chứng minh ứng dụng đang đọc |
| TCP keepalive | Connection idle, không có dữ liệu mới/chưa ACK để gửi, tùy chọn đã bật | TCP peer/path còn phản hồi một probe | Không chứng minh nghiệp vụ ứng dụng khỏe hay request sẽ hoàn tất |

`SO_KEEPALIVE` không thay persist và không buộc receiver đọc socket. Peer có thể ACK probe win=0 lâu dài; giao thức cho phép việc ấy, còn ứng dụng và hệ điều hành vẫn cần chính sách deadline/quản lý tài nguyên phù hợp. [RFC 9293 §3.8.6.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.1) nêu giới hạn quản lý tài nguyên này; không biến lời “persist có thể chờ lâu” thành cam kết giữ socket vô hạn bất kể tài nguyên.

### Persist, retransmission và user timeout giải quyết việc khác nhau

Persist probe hỏi receiver xem cửa sổ đã mở chưa. Retransmission timer gửi lại byte đã gửi nhưng chưa được ACK. Cả hai giữ connection tiếp tục thử tiến triển, nên một ứng dụng có thể cần giới hạn riêng về thời gian chờ.

Trên Linux, socket option `TCP_USER_TIMEOUT` đặt số mili giây tối đa mà dữ liệu đã gửi có thể chưa được ACK hoặc dữ liệu bị kẹt vì zero window có thể nằm chờ trước khi TCP đóng connection và báo `ETIMEDOUT`. Nó **không** thay đổi thời điểm gửi lại packet hay nhịp gửi persist probe. Do đó timeout này là giới hạn vòng đời connection, còn RTO/persist điều khiển hành động truyền tiếp theo. Xem [tcp(7)](https://man7.org/linux/man-pages/man7/tcp.7.html).

RFC 5482 còn định nghĩa TCP User Timeout Option (UTO), một option có thể quảng bá thời gian chờ để peer tham khảo. Giá trị UTO chỉ là lời khuyên cho đầu kia; mỗi endpoint vẫn áp dụng chính sách cục bộ và có thể không nhận hoặc không áp dụng nó. UTO trên wire cũng không đồng nghĩa với việc ứng dụng đã đặt `TCP_USER_TIMEOUT` trên Linux. Dù chọn timeout nào, nếu request bị hủy sau khi connection đóng thì ứng dụng vẫn có thể chưa biết server đã xử lý request đến đâu.

## Delayed ACK và Nagle

Delayed ACK quyết định lúc receiver gửi ACK; Nagle quyết định lúc sender phát các mẩu dữ liệu nhỏ khi còn byte chưa được xác nhận. Hai cơ chế có thể làm một luồng request/response chờ theo lượt, nhưng mỗi cơ chế giải quyết một chi phí khác nhau. [Bài Nagle, delayed ACK và độ trễ TCP](/vi/notes/network/tcp-nagle-delayed-ack-latency/) theo dõi trace chi tiết, điều kiện tạo vòng chờ và cách cân nhắc `TCP_NODELAY` theo phép đo.

## Silly window syndrome và buffer autotuning

Nếu receiver quảng bá các cửa sổ rất nhỏ liên tục, sender có thể gửi nhiều segment nhỏ; thuật toán tránh silly window syndrome cố gắng gom dữ liệu/đợi đủ lượng. TCP stack hiện đại có autotuning buffer, nhưng cấu hình giới hạn có thể ảnh hưởng throughput.

Silly window syndrome (SWS) xảy ra khi sender liên tục gửi payload rất nhỏ hoặc receiver liên tục quảng bá cửa sổ nhỏ. Receiver-side avoidance thường đợi buffer rảnh đủ lớn trước khi quảng bá thêm cửa sổ; sender-side avoidance gom byte nhỏ cho tới khi có thể gửi gần một MSS, đủ một phần đáng kể của cửa sổ lớn nhất đã thấy, hoặc cần gửi hết phần dữ liệu còn lại theo điều kiện Nagle. Thuật toán phải tránh co mép phải lùi của window, vì điều đó làm protocol khó tiến triển.

### Sender quyết định khi nào nhả dữ liệu nhỏ

Receiver SWS quyết định lúc nào mở rộng quyền nhận; sender SWS quyết định lúc nào nhả dữ liệu nhỏ đang chờ trong send buffer. RFC 1122 đưa ra thuật toán khuyến nghị: sender dùng `Max(SND.WND)`, cửa sổ nhận lớn nhất nó từng thấy, làm ước lượng cho tổng receive buffer của peer. Đây chỉ là ước lượng vì peer có thể giảm buffer trong lúc kết nối đang chạy.

Gọi `D` là số byte ứng dụng đã giao cho TCP nhưng chưa gửi, `U` là chỗ còn dùng được trong cửa sổ peer đã quảng bá, và `MSS` là effective send MSS. Có thể tính:

```text
U = SND.UNA + SND.WND - SND.NXT
```

`SND.UNA` là byte đầu tiên chưa được ACK; `SND.NXT` là byte kế tiếp TCP sẽ gửi. Vì vậy `U` là phần cửa sổ còn lại sau các byte đã gửi nhưng chưa ACK. Theo các điều kiện RFC 1122, sender có thể gửi khi một trong các trường hợp sau đúng:

1. Có thể gửi ít nhất một segment đầy: `min(D, U) >= MSS`.
2. Dữ liệu đã được PUSH và toàn bộ phần đang chờ vừa trong `U`: `D <= U`. Khi Nagle bật, điều kiện này còn đòi không có dữ liệu đang in-flight (`SND.NXT = SND.UNA`).
3. Khi Nagle bật, không có dữ liệu đang in-flight và có thể gửi ít nhất một nửa cửa sổ lớn nhất từng thấy: `min(D, U) >= 0.5 × Max(SND.WND)`. Điều kiện “không có dữ liệu in-flight” trong nhánh này cũng là phần Nagle áp thêm; RFC khuyến nghị hệ số `0.5`, không bắt mọi hệ điều hành dùng ngưỡng cố định ấy.
4. Dữ liệu đã được PUSH và bộ hẹn giờ override hết hạn. RFC 1122 gợi ý khoảng 0,1–1,0 giây để tránh chờ vô hạn nếu peer bất ngờ thu nhỏ buffer; thời gian cụ thể phụ thuộc triển khai.

Các điều kiện này giúp phân biệt Nagle với sender SWS. Nagle thường giữ một mẩu nhỏ khi còn byte chưa ACK, rồi nhả nó khi ACK đến hoặc khi có đủ một MSS. Sender SWS cũng có thể đợi khi không còn byte in-flight, nếu lượng dữ liệu vẫn quá nhỏ so với cửa sổ đã quan sát. `PUSH` báo rằng ứng dụng muốn đẩy phần dữ liệu hiện có; nó không tạo ranh giới bản ghi mà ứng dụng bên kia sẽ nhìn thấy. Giới hạn congestion control vẫn áp dụng song song, nên thỏa một điều kiện ở trên chưa có nghĩa chắc chắn TCP phát segment ngay.

Ví dụ: `MSS=1000`, `Max(SND.WND)=4000`, `U=2500`; có 500 byte chưa ACK và thêm `D=600` byte đang chờ, đã được PUSH. `min(D,U)=600`, nên chưa đủ segment MSS; cũng chưa đạt ngưỡng nửa cửa sổ `2000`. Vì vẫn còn byte in-flight, Nagle chưa cho nhả mẩu 600 byte. Khi ACK xác nhận 500 byte cũ, dữ liệu in-flight hết; vì toàn bộ 600 byte đã PUSH và vừa cửa sổ còn dùng được, sender có thể gửi mẩu cuối đó. Nếu ứng dụng chưa PUSH, hai nhánh dành cho dữ liệu PUSH không áp dụng; TCP phải chờ tới khi điều kiện MSS hoặc ngưỡng cửa sổ thỏa mãn, hoặc chờ dữ liệu được PUSH trước khi timeout override có thể áp dụng.

RFC 1122 ghi đây là các điều kiện thuật toán được khuyến nghị cho sender; timeout override và cách áp dụng `PUSH` không nên được hiểu là cùng một lịch gửi cố định trên mọi stack. Trong trường hợp buffer peer co lại khiến sender phải đợi, RFC yêu cầu cơ chế timeout để phá deadlock hiếm gặp.

Receive buffer nhỏ giới hạn receive window, từ đó giới hạn dữ liệu in-flight và throughput dù link còn dung lượng. Cửa sổ cần đủ lớn để phủ bandwidth-delay product (băng thông × RTT), nhưng buffer lớn làm tăng memory pressure và có thể giữ queue lâu hơn. Linux bật receive-buffer autotuning theo mặc định; giới hạn trên phụ thuộc `net.ipv4.tcp_rmem` và `net.ipv4.tcp_moderate_rcvbuf`. Khi chẩn đoán Linux, xem `ss -tinm` để đọc thông tin TCP và socket memory, rồi đối chiếu `sysctl net.ipv4.tcp_rmem net.ipv4.tcp_moderate_rcvbuf`. Chỉ đổi giới hạn sau khi đo throughput, RTT/queueing delay và memory trên workload thật.

### Linux điều chỉnh buffer theo nhịp ứng dụng đọc

BDP cho ta biết cần giữ khoảng bao nhiêu byte trên đường truyền để không để link rảnh. Nhưng một receive buffer lớn chỉ giúp khi ứng dụng lấy dữ liệu khỏi socket đủ đều; nếu ứng dụng đọc chậm, queue vẫn đầy và receiver phải thu nhỏ window hoặc quảng bá zero-window.

Linux có ba giá trị `tcp_rmem = min default max`: mức tối thiểu dành cho TCP socket, mức khởi đầu, và giới hạn tối đa cho buffer được tự chọn. `tcp_moderate_rcvbuf=1` bật autotuning và mặc định hiện được tài liệu kernel ghi là bật. Ứng dụng gọi `setsockopt(SO_RCVBUF)` để cố định receive buffer thì khóa autotuning của socket đó; khi ấy `tcp_rmem[2]` không phải mức trần được dùng cho socket đã khóa.

### Giá trị `SO_RCVBUF` không phải lượng dữ liệu ứng dụng nhận được

Trên Linux, nếu ứng dụng yêu cầu `SO_RCVBUF=65.536` byte và `net.core.rmem_max` cho phép, `getsockopt(SO_RCVBUF)` sẽ báo `131.072` byte: kernel nhân đôi giá trị để dành chỗ cho bookkeeping. Đây là cách hạch toán bộ nhớ socket, không có nghĩa ứng dụng chắc chắn chứa được đúng 131.072 byte payload hay peer đang được phép gửi đúng từng ấy byte. Advertised window còn phụ thuộc chỗ trống, trạng thái TCP và giới hạn window riêng.

Với ứng dụng không có quyền quản trị mạng, `net.core.rmem_max` giới hạn yêu cầu đặt thủ công; `SO_RCVBUFFORCE` cho process có `CAP_NET_ADMIN` vượt giới hạn đó. Đừng nhầm giới hạn này với `tcp_rmem[2]`: `rmem_max` chặn yêu cầu `SO_RCVBUF`, còn `tcp_rmem[2]` chặn buffer TCP do autotuning chọn. Việc đặt `SO_RCVBUF` vẫn khóa autotuning cho socket ấy. Xem [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html) và [`tcp(7)`](https://man7.org/linux/man-pages/man7/tcp.7.html).

### Send buffer không phải receive window

Khi A gửi dữ liệu cho B, `SO_SNDBUF` ở A là chỗ kernel giữ dữ liệu ứng dụng đã ghi nhưng TCP chưa giải phóng khỏi send queue. Nó không phải receive window (`rwnd`): B quảng bá `rwnd` để nói hiện còn nhận được bao nhiêu byte. Congestion control ở A đặt `cwnd`; lượng byte mới có thể đi vào mạng còn tùy `rwnd`, `cwnd`, dữ liệu đang in-flight và trạng thái đường truyền. Send buffer lớn chỉ giúp TCP có đủ dữ liệu chờ gửi; nó không vượt qua cửa sổ nhỏ của B hay giới hạn congestion.

Linux có `tcp_wmem = min default max` cho send buffer TCP. `min` là mức tối thiểu được dành cho mỗi socket ngay cả khi memory chịu áp lực vừa phải, `default` là mức khởi đầu của TCP socket và `max` chặn mức tự điều chỉnh; giá trị TCP-specific này thay cho `net.core.wmem_default`. `net.core.wmem_max` giới hạn giá trị ứng dụng yêu cầu bằng `SO_SNDBUF`. Gọi `setsockopt(SO_SNDBUF)` sẽ khóa autotuning của send buffer cho socket đó; kernel nhân đôi giá trị yêu cầu để dành chỗ cho bookkeeping, nên `getsockopt(SO_SNDBUF)` trả giá trị đã nhân đôi. `SO_SNDBUFFORCE` cho process có `CAP_NET_ADMIN` vượt `wmem_max`. Các giá trị này là giới hạn bộ nhớ socket, không phải `cwnd`, `rwnd` hay mức throughput được bảo đảm. Xem [tài liệu kernel về `tcp_wmem`](https://docs.kernel.org/networking/ip-sysctl.html#tcp-wmem) và [`socket(7)`](https://man7.org/linux/man-pages/man7/socket.7.html).

Sách dùng Windows Vista/7 để minh họa autotuning phía nhận: ví dụ tắt heuristics bằng `netsh interface tcp set heuristics disabled`, rồi chọn `autotuninglevel` là `disabled`, `highlyrestricted`, `restricted`, `normal` hoặc `experimental`. Sách cảnh báo mức `experimental` vì một số website hoặc firewall khi đó xử lý TCP Window Scale không đúng. Đây là ví dụ theo phiên bản sách, không phải bộ cấu hình dùng chung cho Windows hiện nay.

Sách cũng in các giá trị mẫu của một hệ Linux thời đó. Giữ chúng ở đây để nhận ra các tên biến trong nguồn, không dùng như cấu hình ngày nay:

```text
net.core.rmem_max=131071       net.core.wmem_max=131071
net.core.rmem_default=110592  net.core.wmem_default=110592
net.ipv4.tcp_rmem=4096 87380 174760
net.ipv4.tcp_wmem=4096 16384 131072
```

Ngay trong sách, các giá trị này được ghi chú là có thể thay đổi theo bản phân phối. Trên máy thật, đọc cấu hình đang chạy bằng `sysctl`; tài liệu kernel hiện hành giải thích ý nghĩa và mặc định theo kernel, không thể suy ra từ con số in trong sách.

BDP của đường 1 Gbit/s với RTT 100 ms là `1×10⁹ × 0,1 / 8 = 12,5 MB`. Nếu một TCP flow chỉ giữ được tối đa 64 KiB chưa ACK/in-flight, mô hình một RTT cho khoảng `65.536 × 8 / 0,1 ≈ 5,24 Mbit/s` trước khi xét overhead và giới hạn khác. Đó là phép tính cho lượng dữ liệu đang nằm trên đường truyền; `SO_SNDBUF=64 KiB` không tự động biến thành đúng một cửa sổ 64 KiB vì buffer còn chứa bookkeeping và byte ở các trạng thái khác nhau. Hãy tìm giới hạn đang chặn: ứng dụng có ghi đủ không, send queue có đầy không, `rwnd` của peer và `cwnd` có mở đủ không. Chỉ tăng buffer nếu phép đo cho thấy buffer là giới hạn; tăng nó khi peer đang quảng bá `win=0` không làm peer đọc nhanh hơn.

Trong snapshot mã nguồn Linux mainline được đối chiếu ngày 29/10/2026, `tcp_rcv_space_adjust()` chạy khi dữ liệu được chép lên ứng dụng. Nó theo dõi lượng ứng dụng đã đọc, dữ liệu vẫn còn trong receive queue và một khoảng thời gian dựa trên RTT. Nếu nhịp ứng dụng lấy dữ liệu vượt ước lượng hiện tại, `tcp_rcvbuf_grow()` có thể tăng buffer nhưng chặn mức mới theo `tcp_rmem[2]` rồi cập nhật window clamp (mức trần Linux đặt cho receive window có thể quảng bá). Một nhánh riêng điều chỉnh receive window khi máy chịu áp lực bộ nhớ. Với RTT rất nhỏ, nhánh `tcp_rcvbuf_low_rtt` làm buffer tăng dè dặt hơn để tránh cấp phát quá lớn và làm nóng cache; tài liệu kernel hiện ghi mặc định ngưỡng này là 1 ms.

Đây là cách Linux triển khai, không phải quy tắc TCP bắt mọi hệ điều hành làm theo. Autotuning không ép ứng dụng đọc nhanh hơn, không vượt qua giới hạn bộ nhớ, và không tự sửa congestion control. Khi xem `ss -tinm`, hãy đọc thông tin receive space cùng bộ nhớ socket; một giá trị buffer không tự cho biết peer đang được quảng bá chính xác bao nhiêu byte.

Ví dụ, đường truyền 100 Mbit/s với RTT 100 ms có BDP khoảng `100×10⁶ × 0,1 / 8 = 1,25 MB`. Nếu ứng dụng đọc đều và không chạm trần buffer, autotuning có thể tăng receive buffer để tiến gần nhu cầu đó. Nếu ứng dụng dừng đọc, tăng `tcp_rmem[2]` không giải phóng queue; nếu ứng dụng đã khóa `SO_RCVBUF` ở mức thấp, autotuning cũng không tự nới socket ấy.

### Trace trong sách: cửa sổ đóng khi ứng dụng chưa đọc

§15.5.4.1 theo dõi một receiver Linux 2.6.11 và sender Windows XP. Ứng dụng phía nhận cố ý đợi 20 giây mới đọc socket. Đây là packet trace của hai phiên bản và cấu hình đó; nó giúp ta đọc cơ chế, không phải lịch tăng window mà mọi kernel hiện nay phải tạo ra.

| Mốc | Dấu hiệu trong capture | Điều đang xảy ra |
| --- | --- | --- |
| Bắt đầu connection | Window ban đầu là `1.460 B`, MSS là `1.412 B`; window-scale shift bằng `2`, cho phép biểu diễn window tối đa khoảng `256 KiB`. | Mức tối đa được phép biểu diễn không phải lượng sender được gửi ngay. Cwnd, dữ liệu đang in-flight và buffer thực tế vẫn giới hạn luồng. |
| Sender tăng nhịp gửi khi ứng dụng còn chờ | Window được quảng bá tăng `10.712 → 13.536 → 16.360 → 19.184 B...`; mỗi bước là `2 × 1.412 = 2.824 B`. | Trong trace này, receiver mở rộng lượng dữ liệu có thể nhận khi nhịp gửi tăng; ứng dụng chưa đọc nhưng buffer vẫn còn chỗ trong giai đoạn đầu. |
| Receive queue dần đầy | Khoảng `0,678 s`, window đạt khoảng `33.304 B`, rồi ngừng tăng và co lại. Cuối cùng receiver quảng bá `win=0` ở packet 117; sender gửi zero-window probe. | Autotuning không tạo ra chỗ trống khi ứng dụng chưa lấy dữ liệu khỏi queue. Khi không còn chỗ nhận, flow control buộc sender dừng dữ liệu mới. |
| Ứng dụng bắt đầu đọc lúc `20,043 s` | Receiver gửi window update; window lại tăng theo các bước `2 × MSS` và đạt `67.808 B`. | Đọc socket giải phóng chỗ. Receiver có thể cho phép gửi tiếp và tăng window vượt mức cao nhất của pha trước. |

Ba đại lượng không nên nhập làm một: window scaling mở rộng cách mã hóa giá trị; advertised window là lượng byte peer hiện được phép gửi; còn receive-buffer occupancy cho biết buffer cục bộ đang được dùng đến đâu. `win=0` là tạm dừng do flow control, không tự chứng minh packet loss hay congestion. Zero-window probe giúp sender phát hiện cửa sổ đã mở lại; nó không thay ứng dụng đọc dữ liệu.

### Khi nhiều socket cùng chịu áp lực bộ nhớ TCP

`tcp_rmem = min/default/max` là giới hạn theo từng TCP socket; `tcp_mem = min/pressure/max` theo dõi lượng bộ nhớ tính theo page mà các TCP socket cộng lại đang dùng. Vượt ngưỡng `pressure`, Linux vào memory-pressure mode; khi tổng mức dùng giảm dưới `min`, chế độ này kết thúc. Vì thế `tcp_rmem[2]` là trần cho autotuning của một socket, không phải phần bộ nhớ được đặt trước cho socket đó. [Tài liệu kernel về IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html) nói mức `tcp_rmem[0]` tối thiểu vẫn được bảo đảm cho mỗi socket trong áp lực vừa phải; điều đó không hứa mọi socket sẽ được tăng tới `max`.

Trong snapshot [mã nguồn Linux mainline `tcp_input.c`](https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c) đã đối chiếu ngày 29/10/2026, `tcp_grow_window()` chỉ dùng nhánh tăng receive-window threshold thông thường khi hệ thống chưa chịu memory pressure. Khi áp lực xuất hiện, nó điều chỉnh `rcv_ssthresh` theo lượng bộ nhớ đã dành trước; `tcp_clamp_window()` cũng không nới `sk_rcvbuf` khi đang ở chế độ này. Nếu phần buffer socket đã dùng vượt giới hạn hiện tại, mã nguồn hạ ngưỡng window cho các lần xử lý sau. Đây là biện pháp phân bổ tài nguyên theo implementation, không phải TCP protocol rule.

Memory pressure không đồng nghĩa mọi connection lập tức quảng bá `win=0`. Mỗi advertised window còn phụ thuộc dữ liệu đang đợi ứng dụng đọc, chỗ trống của socket và cửa sổ đã được quảng bá trước đó. Khi điều tra server nhiều connection, hãy đọc socket memory và receive space theo từng socket cùng giới hạn TCP tổng; chỉ thấy `tcp_rmem[2]` lớn không đủ kết luận autotuning còn tăng được.

### Giải phóng 100 byte chưa chắc nên quảng bá 100 byte

Giả sử buffer B có 4000 byte và MSS=1000; buffer đầy và win=0. Nếu ứng dụng cứ đọc 100 byte rồi receiver lập tức quảng bá đúng 100 byte, sender có thể lặp việc gửi payload 100 byte kèm TCP/IP headers và ACK. Ta có tiến triển nhưng phải xử lý quá nhiều segment cho cùng lượng dữ liệu.

Theo receiver SWS avoidance trong [RFC 1122 §4.2.3.3](https://www.rfc-editor.org/rfc/rfc1122.html#section-4.2.3.3), một ngưỡng minh họa là `min(MSS, buffer/2)=min(1000,2000)=1000` byte. Đọc 100 rồi thêm 200 byte chưa cần mở window; khi chỗ trống đạt 1000 byte, receiver có thể quảng bá thêm một MSS. Vì vậy win=0 không nhất thiết có nghĩa mọi byte buffer vật lý đều đang bận. Sender SWS avoidance vẫn cần riêng; Nagle gom các write nhỏ và bổ sung cho cơ chế đó.

Nếu trước đó đã quảng bá `ACK=4001, win=2000`, mép phải cam kết là 6001. Khi nhận 1500 byte và gửi ACK 5501, receiver phải còn cho biết ít nhất 500 byte để không kéo mép phải lùi dưới 6001, dù 500 nhỏ hơn MSS. Quy tắc tránh window shrink có thể cần giữ quảng bá phần nhỏ đã hứa; không áp dụng ngưỡng SWS bằng cách tự đặt win=0 trong mọi ACK nhỏ.

## Tóm tắt

- Sliding window cho phép nhiều byte in-flight.
- Receive window là flow control; congestion window là congestion control.
- Zero-window thường liên quan buffer receiver, có persist probe.
- `TCP_USER_TIMEOUT` giới hạn thời gian giữ connection; nó không chỉnh RTO hay lịch persist probe.
- Sender SWS gom dữ liệu nhỏ theo MSS, usable window và cửa sổ lớn nhất đã thấy; Nagle bổ sung điều kiện khi còn byte chưa ACK.
- Linux receive-buffer autotuning dựa trên nhu cầu ứng dụng đọc và có thể bị khóa theo socket bằng `SO_RCVBUF`.
- Send buffer Linux có autotuning riêng qua `tcp_wmem`; `SO_SNDBUF`, `rwnd` và `cwnd` là những giới hạn khác nhau.
- Delayed ACK/Nagle có thể tương tác gây chờ với message nhỏ.
- Tắt Nagle hay tăng buffer cần benchmark theo workload.

## Thử đổi giới hạn đang nghẽn

**1. Với rwnd=8000, cwnd=5000 và 3000 byte outstanding, A gửi thêm 5000 byte có đúng không?** Không. Cwnd chỉ còn cho phép thêm 2000; sau khi gửi thêm 5000, tổng outstanding thành 8000 và vượt cwnd. Đừng nhầm giới hạn tổng với phần còn trống.

**2. Win giảm từ 8000 xuống 6000 khi ACK tăng từ 1001 lên 3001. Có phải peer shrink window không?** Không. Cả hai đều có mép phải 9001. Nếu ACK không đổi mà win từ 8000 xuống 6000 thì mép phải mới lùi 2000; đó mới là shrink và sender phải xử lý thận trọng.

**3. Trong trace persist, B trả ACK 4001 win=0 đều đặn nhưng ứng dụng B không đọc trong 30 giây. Bật keepalive ở A có giúp gửi nốt request không?** Không. TCP B vẫn sống nhưng chưa mở quyền nhận dữ liệu; keepalive không giải phóng buffer hay làm ứng dụng đọc. Cần tìm nguyên nhân chậm đọc, áp dụng backpressure và deadline nghiệp vụ. Nếu kết nối bị hủy, kết quả request đã làm đến đâu còn là vấn đề ứng dụng.

**4. Link 1 Gbit/s, RTT 100 ms nhưng receive window chỉ 64 KiB. Bỏ qua mọi bottleneck khác, throughput bị chặn khoảng bao nhiêu?** Khoảng `65536 / 0,1 = 655360 byte/s`, tức 0,625 MiB/s, khoảng 5,24 Mbit/s. Để phủ 1 Gbit/s trong 100 ms cần khoảng `10⁹×0,1/8 = 12,5 MB` outstanding, cùng cwnd và buffer đủ lớn. Đây là giới hạn mô hình, không phải benchmark hay khuyến nghị cấp đúng 12,5 MB cho mọi socket.

**5. Linux connection có dữ liệu bị giữ vì peer quảng bá win=0. Nếu đặt `TCP_USER_TIMEOUT=10000`, TCP sẽ làm gì?** Nếu trạng thái chờ vượt giới hạn 10 giây, Linux có thể đóng connection và báo `ETIMEDOUT`; option không làm peer mở cửa sổ, không gửi probe nhanh hơn và không cho biết server đã xử lý request đến đâu.

**6. `MSS=1000`, cửa sổ lớn nhất từng thấy là 4000 byte, `U=2500`; còn 500 byte chưa ACK và ứng dụng PUSH thêm 600 byte. Sender có nhả ngay 600 byte không?** Không khi Nagle đang bật: 600 byte chưa đủ MSS, còn byte in-flight và cũng dưới ngưỡng `0.5×4000=2000`. Sau khi ACK dọn 500 byte cũ, sender có thể nhả cả 600 byte vì chúng đã PUSH và vừa trong cửa sổ còn dùng được. Nếu chưa PUSH, nhánh gửi hết phần đã PUSH không áp dụng; sender đợi điều kiện MSS hoặc ngưỡng cửa sổ, hoặc chờ ứng dụng PUSH trước khi timeout override có thể áp dụng.

**7. Linux nhận luồng 100 Mbit/s với RTT 100 ms; ứng dụng đọc đều, `tcp_moderate_rcvbuf=1` và `tcp_rmem[2]` đủ lớn, nhưng chương trình đã gọi `setsockopt(SO_RCVBUF)` để khóa buffer socket ở mức thấp. Vì sao autotuning không nới receive buffer của socket này?** Lời gọi `SO_RCVBUF` khóa autotuning cho socket đó; mức trần `tcp_rmem[2]` không mở khóa nó. BDP là khoảng 1,25 MB, nhưng chỉ tăng sysctl không thay được giới hạn đã khóa. Kiểm tra cấu hình socket, nhịp đọc và window thực tế trước khi kết luận link là nút thắt.

**8. Trong trace §15.5.4.1, vì sao window về `0` dù receiver có autotuning, rồi tăng lên `67.808 B` sau khi ứng dụng đọc?** Trong 20 giây đầu, sender đưa dữ liệu vào nhanh hơn ứng dụng lấy ra, làm receive queue đầy; autotuning không thể tự giải phóng các byte đó. Khi ứng dụng bắt đầu đọc lúc `20,043 s`, chỗ trống xuất hiện và receiver gửi window update. Trong capture này, window sau đó tăng theo nhịp nhận/đọc cho tới `67.808 B`. Đây là trace Linux 2.6.11 cụ thể, không phải giá trị hay lịch tăng bắt buộc của TCP.

**9. Một server có nhiều TCP socket; tổng bộ nhớ TCP đã vượt ngưỡng `tcp_mem` tên `pressure`, nhưng từng socket vẫn thấp hơn `tcp_rmem[2]`. Autotuning có chắc tiếp tục tăng từng socket tới mức `max` không?** Không. `tcp_mem` phản ánh áp lực tổng, còn `tcp_rmem[2]` chỉ là trần cho một socket. Trong snapshot Linux đã đối chiếu, memory-pressure mode điều chỉnh nhánh tăng receive-window threshold; `tcp_clamp_window()` không nới `sk_rcvbuf` trong chế độ này. Giá trị `max` không dành sẵn cho từng connection; hãy xem áp lực tổng, mức dùng của socket và nhịp ứng dụng đọc cùng nhau.

**10. Trên Linux, ứng dụng yêu cầu `SO_RCVBUF=65.536` byte rồi `getsockopt` trả `131.072`. Peer có chắc được gửi 131.072 byte không?** Không. Kernel nhân đôi giá trị để hạch toán bộ nhớ; con số trả về không phải advertised window hay cam kết chứa payload. Cần tách yêu cầu `SO_RCVBUF`, giới hạn `net.core.rmem_max`, buffer TCP thực tế, chỗ trống trong socket và window được quảng bá.

**11. Sender tăng `tcp_wmem[2]`, nhưng peer quảng bá `win=0`. Send buffer lớn hơn có làm dữ liệu mới chạy tiếp không?** Không. Nó có thể cho thêm chỗ xếp hàng cục bộ, nhưng receive window của peer vẫn đang chặn flow; hãy kiểm tra thêm `cwnd`, byte in-flight và việc ứng dụng nhận có đọc socket hay không.

## Đọc tiếp

Congestion control điều chỉnh gửi theo tình trạng đường mạng, không chỉ buffer peer.
