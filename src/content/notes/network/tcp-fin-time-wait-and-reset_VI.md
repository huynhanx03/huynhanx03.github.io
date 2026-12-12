---
title: "TCP đóng kết nối: FIN, TIME_WAIT và RST"
category: "Network"
tags: ["network", "tcp", "connection"]
description: "Theo dõi TCP half-close, handshake kết thúc, TIME_WAIT và reset để hiểu vì sao port chưa thể tái sử dụng ngay."
updated: 2026-10-29
translationKey: "network/tcp-fin-time-wait-and-reset"
---

TCP là full-duplex: mỗi chiều byte stream có thể kết thúc riêng. FIN báo bên gửi không còn dữ liệu ở chiều đó; ACK xác nhận byte/FIN. Vì hai chiều đóng độc lập, kết thúc một kết nối bình thường thường cần nhiều bước.

## FIN và half-close

Sau khi gửi FIN, một endpoint vẫn có thể nhận dữ liệu từ chiều còn lại. Ứng dụng có thể dùng half-close để báo “đã gửi xong request” nhưng tiếp tục đọc response. Kernel giữ state cho đến khi chiều còn lại kết thúc hoặc timeout.

## Theo dõi request đã hết nhưng response còn tiếp tục

Giả sử một giao thức minh họa dùng EOF để đánh dấu hết request. Hai bên đã ESTABLISHED; A đã gửi đủ 40 byte `[1001,1041)`, B đã nhận liên tục và chưa gửi payload nào, nên byte gửi tiếp của B là 7001. Các số nhỏ này chỉ để dễ theo dõi. Không có loss, reorder hay TLS trong lượt đầu; giao thức thực tế có thể dùng length/framing riêng thay vì EOF.

A gọi `shutdown(fd, SHUT_WR)` để ngừng gửi nhưng tiếp tục giữ socket cho việc đọc. Theo hướng A→B, FIN đứng **sau** 40 byte và chiếm sequence 1041. Theo hướng B→A, sequence space vẫn bắt đầu ở 7001.

| Sự kiện đã xảy ra | State A | State B | Ý nghĩa ở ứng dụng |
| --- | --- | --- | --- |
| A gửi `FIN,ACK seq=1041 ack=7001` | `FIN_WAIT_1` | `ESTABLISHED` trước khi nhận FIN | A không gửi thêm payload theo hướng này |
| B nhận FIN và gửi `ACK seq=7001 ack=1042` | `FIN_WAIT_1` trước khi nhận ACK | `CLOSE_WAIT` | B đọc hết 40 byte rồi thấy EOF; vẫn được gửi response |
| A nhận ACK 1042 | `FIN_WAIT_2` | `CLOSE_WAIT` | FIN của A đã được ACK; chưa có FIN từ B |
| B gửi 200 byte `[7001,7201)`, A nhận và ACK 7201 | `FIN_WAIT_2` | `CLOSE_WAIT` | A vẫn đọc được response sau khi ngừng gửi |
| B hoàn tất chiều gửi, phát `FIN,ACK seq=7201 ack=1042` | `FIN_WAIT_2` trước khi nhận FIN | `LAST_ACK` | B đang đợi ACK cho FIN của mình |
| A nhận FIN và gửi `ACK seq=1042 ack=7202` | `TIME_WAIT` | `LAST_ACK` trước khi nhận ACK | A đọc hết 200 byte còn trong buffer rồi nhận EOF |
| B nhận ACK 7202 | `TIME_WAIT` | `CLOSED` | B giải phóng state connection |
| Hết thời gian TIME_WAIT hợp lệ | `CLOSED` | `CLOSED` | A giải phóng state bảo vệ connection cũ |

Hai tên WAIT dễ nhầm: **CLOSE_WAIT** là đầu đã nhận FIN và đang chờ ứng dụng cục bộ kết thúc chiều gửi; **FIN_WAIT_2** là đầu đã gửi FIN, FIN ấy đã được ACK, nhưng còn đợi FIN của peer. Không có quy tắc bắt B gửi FIN ngay khi nhận FIN của A. Nếu B chưa hoàn tất response, giữ CLOSE_WAIT trong thời gian ấy là đúng. Nếu B quên cleanup sau khi xong, state có thể tồn tại lâu và giữ descriptor/tài nguyên; tăng backlog không sửa lỗi vòng đời này.

FIN chỉ là dấu kết thúc có thứ tự của byte stream, không chứng minh request đã được xử lý hay commit. `ACK=1042` có thể được TCP B phát trước khi ứng dụng B đọc request. Ở socket stream, EOF không xóa những byte đã nhận đang chờ đọc: ứng dụng cần đọc hết dữ liệu trước đó. Gọi `close()` và bỏ descriptor không cung cấp cho caller cùng khả năng tiếp tục đọc như `shutdown(SHUT_WR)`; xử lý dữ liệu chưa đọc, linger và abort còn tùy API/OS. Không áp dụng thao tác half-close raw TCP một cách máy móc cho TLS: TLS có quy tắc đóng riêng.

Trace theo §13.2.1 và §13.5 của *TCP/IP Illustrated, Volume 1, second edition*, đối chiếu [RFC 9293 §3.6](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.6). Các state là state mỗi endpoint, không phải một giá trị duy nhất đồng bộ trên cả connection.

## TIME_WAIT

Endpoint chủ động đóng thường đi vào TIME_WAIT để ACK lại FIN bị retransmit và bảo đảm segment cũ không bị nhầm với kết nối mới dùng cùng tuple. Thời lượng phụ thuộc TCP implementation. Nhiều socket TIME_WAIT không nhất thiết là leak; cần xem tốc độ kết nối mới, tuple reuse, ephemeral port và trạng thái server.

### Nếu ACK cuối bị mất

Trong trace trên, làm mất duy nhất `ACK=7202`. A đã vào TIME_WAIT, nhưng B vẫn LAST_ACK. B còn timer cho FIN 7201 chưa được xác nhận; khi timer hết, B gửi lại chính FIN ấy. A giữ state để nhận ra FIN lặp và phát ACK 7202 lần nữa. ACK cuối không tự có timer retransmit riêng: **FIN được retry tạo ra một ACK mới**. Đây là một lý do TIME_WAIT cần tồn tại sau khi ứng dụng đã đóng xong.

Hai mục tiêu của TIME_WAIT khác nhau: giữ đủ ngữ cảnh để hoàn thành đóng khi FIN/ACK mất, và tránh segment trễ của connection cũ bị coi là thuộc connection mới có cùng 4-tuple. Vì thế port 443 có nhiều TIME_WAIT không có nghĩa mọi connection đến port đó bị chặn: cần xét đầy đủ địa chỉ/port hai đầu và quy tắc bind của OS. Các ngoại lệ tái mở sớm phải phân biệt được sequence/timestamps giữa hai incarnation, không phải cứ bật SO_REUSEADDR là an toàn.

`tcp_fin_timeout` là tham số Linux áp dụng cho connection đã orphan ở trạng thái FIN_WAIT_2; giá trị mặc định hiện trong tài liệu kernel là 60 giây. Nó không đặt thời gian của TIME_WAIT. Hai trạng thái có mục đích và điều kiện kết thúc khác nhau; khi chẩn đoán, xem state trong `ss -tan` thay vì suy timeout từ tên biến. [Linux IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html#tcp-fin-timeout).

### TIME_WAIT Assassination: reset xuất hiện từ đâu?

TIME_WAIT còn giữ một hàng rào để segment cũ không đi vào incarnation mới của cùng 4-tuple. Một segment cũ có thể làm hàng rào này biến mất sớm qua một lượt đi-về bất ngờ:

| Bước | Trạng thái và segment | Điều xảy ra |
| --- | --- | --- |
| 1 | A đã hoàn tất đóng và ở TIME_WAIT; sequence kế tiếp của A là `K`, còn byte tiếp theo A mong từ B là `L`. B đã xóa connection và ở CLOSED. | A còn state trong thời gian chờ; B thì không. |
| 2 | Một segment trễ từ incarnation cũ tới A, chẳng hạn `SEQ=L−100, ACK=K−200`. | Sequence/ACK cũ không khớp state hiện tại. A phản hồi bằng ACK mang giá trị hiện tại `SEQ=K, ACK=L`. |
| 3 | B nhận ACK của A khi đang CLOSED. | B không biết connection này nên phát RST. Đây là một reset mới do segment trễ kích hoạt, không nhất thiết là RST cũ trôi trên mạng. |
| 4 | RST quay lại A trước khi timer TIME_WAIT hết. | Nếu TCP của A xóa state theo RST đó, TIME_WAIT kết thúc sớm. Tình huống này gọi là **TIME-WAIT Assassination** (TWA). |

Nếu hệ thống mở lại cùng 4-tuple trước khi segment cũ hết hạn và sequence space của hai incarnation chồng lấn, segment trễ có thể bị nhận nhầm, làm hai đầu lệch state hoặc làm connection mới thất bại. Các hậu quả này cần những điều kiện đó; chúng không xảy ra với mọi kết nối có TIME_WAIT.

[RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) là tài liệu Informational, không phải TCP standard. RFC phân tích ba hướng xử lý; PAWS có ích nhưng không tự giải quyết trọn TWA. Một segment cũ có thể tới trong cùng một nhịp timestamp, còn ACK do endpoint TIME_WAIT tạo ra để trả lời mang timestamp hiện tại và có thể lọt qua PAWS ở incarnation kế tiếp. Quy tắc challenge-ACK cho RST trong connection đã đồng bộ cũng không nên được suy rộng tự động sang xử lý TIME_WAIT.

| Hướng xử lý trong RFC 1337 | Nó bảo vệ điều gì? | Giới hạn cần giữ lại |
| --- | --- | --- |
| **F1 — Bỏ qua RST trong TIME_WAIT.** | Giữ state tới hết khoảng bảo vệ; theo mô hình đủ `2×MSL` mà RFC phân tích, cách này chặn cả ba hazard: dữ liệu cũ lọt vào (H1), hai đầu lệch sequence/ACK (H2), và connection mới chết vì segment cũ (H3). RFC xem đây là hướng ngắn hạn đơn giản nhất. | RFC 9293 §3.10.7 mô tả RST hợp lệ làm endpoint CLOSED; RFC 1337 phân tích rủi ro và đề xuất khác. Đây là khác biệt về quyết định triển khai, không phải hành vi mọi stack cùng tuân theo. |
| **F2 — Chỉ bỏ qua RST đủ lâu để PAWS phân biệt timestamp.** | Khi hai đầu đã thương lượng timestamp và clock ở cả hai đã tiến lên, PAWS có thể loại data cũ và ngăn H1. | ACK do TIME_WAIT tự tạo có thể mang timestamp mới, khiến một ACK cũ vượt PAWS ở incarnation mới; vì vậy H2/H3 vẫn có thể xảy ra. Lập luận còn giả định timestamp clock tiếp tục tiến qua các connection và host đã chờ quiet time sau crash nếu reboot làm clock nhảy lùi. Đây là biện pháp một phần. |
| **F3 — Mở rộng sequence number lên 64 bit cùng các tham số phù hợp.** | RFC nêu đây là khả năng nghiên cứu để sequence space của incarnation mới không chồng lên sequence space cũ. | Nó không ngăn TIME_WAIT bị xóa sớm; nó nhắm tới việc làm segment cũ không khớp với connection mới. Đây là đề xuất thay đổi giao thức trong RFC 1337, không phải cách TCP 32-bit hiện hành tự động áp dụng. |

RFC 1337 đánh giá F1 là lựa chọn ngắn hạn tốt nhất trong ba hướng; F2 chỉ xử lý một phần hazard, còn F3 cần thay đổi giao thức lớn. Đừng đọc các phương án này như ba option mà ứng dụng có thể bật tùy ý. Bảng state của RFC 9293 vẫn cho thấy cách xử lý RST theo state; stack cụ thể có thể bổ sung chính sách như Linux `tcp_rfc1337`.

**Chi tiết phụ thuộc phiên bản Linux:** trong mã nguồn upstream v6.12, `net.ipv4.tcp_rfc1337=1` giữ TIME_WAIT khi nhận RST hợp lệ trong cửa sổ; giá trị `0` đi vào nhánh xóa trạng thái. Cách xử lý này khớp với ý nghĩa bảo vệ của RFC 1337, nhưng trái với câu “If unset...” trên trang tài liệu IP sysctl hiện hành. Vì tài liệu và mã nguồn đang mâu thuẫn, đừng suy ra hành vi từ riêng câu mô tả sysctl: hãy kiểm tra đúng kernel đang chạy và phiên bản nguồn của nó. [Mã nguồn Linux v6.12](https://github.com/torvalds/linux/blob/v6.12/net/ipv4/tcp_minisocks.c#L176-L201), [tài liệu kernel về IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html#tcp-rfc1337).

### Nếu cả hai cùng đóng

Xét một lượt khác: A đã gửi 40 byte, B đã gửi 200 byte, cả hai vẫn ESTABLISHED với next sequence A=1041/B=7201. Cho cả hai phát FIN trước khi nhận FIN của peer. Cả A và B chuyển ESTABLISHED→FIN_WAIT_1. FIN A chưa ACK FIN B, FIN B chưa ACK FIN A; khi nhận FIN chéo, mỗi đầu gửi ACK và vào **CLOSING** vì FIN cục bộ còn chưa được ACK. Khi ACK cho FIN cục bộ về, mỗi đầu vào TIME_WAIT. Vậy cả hai đầu cùng TIME_WAIT là trường hợp hợp lệ.

Nếu FIN từ peer đồng thời ACK luôn FIN cục bộ, FIN_WAIT_1 có thể chuyển thẳng sang TIME_WAIT. Thứ tự/flags của segment quyết định đường đi; không buộc mọi connection phải quan sát được FIN_WAIT_2 và CLOSING như hai bước nối tiếp. ACK và FIN cũng có thể được gộp, nên “bốn packet đóng” là trace thường gặp, không phải invariant về số packet.

## RST

RST hợp lệ có thể hủy kết nối ngay; nó thường xuất hiện khi port không có listener, ứng dụng abort hoặc đầu nhận không còn connection tương ứng. RST khác FIN: FIN là đóng có trình tự, còn reset báo không tiếp tục stream. Firewall/middlebox cũng có thể phát RST, nên packet capture tại hai đầu giúp phân biệt.

Một RST hợp lệ không có trao đổi FIN/ACK đóng bình thường và bản thân RST không được ACK/retransmit như dữ liệu. Nhưng không phải cứ nhìn thấy cờ RST là biết peer đã chấp nhận reset. Kiểm tra phụ thuộc state: RST trả SYN phải ACK đúng SYN; với bảo vệ RFC 5961 được mô tả trong [RFC 9293 §3.10.7.4](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7.4), RST có sequence đúng `RCV.NXT` mới reset ngay, RST ở trong window nhưng lệch vị trí ấy gây challenge ACK, và ngoài window bị bỏ. Đây là kiểm tra tính hợp lệ của control segment, không phải xác thực mật mã.

Half-open cũng khác half-close: sau khi B reboot quên connection, A có thể còn ESTABLISHED; packet tiếp theo tới B không còn khớp connection nên có thể nhận RST. Nếu đường đi chỉ im lặng làm rớt packet, A không có RST và phải dựa vào retry/deadline. Hai tình huống cho biểu hiện ứng dụng khác nhau.

`ss -tan state time-wait` xem socket ở TIME_WAIT; `ss -ltnp` xem listener. Log ứng dụng cùng packet capture cho biết đóng do peer, process hay mạng.

## Tự suy luận từ state

**1. A thấy FIN_WAIT_2 còn B thấy CLOSE_WAIT trong lúc B đang tính response. Đây có phải SYN handshake chưa xong không?** Không. Connection đã established rồi A half-close; FIN của A đã được ACK. Hướng B→A còn mở. Cần theo dõi tiến độ/cleanup ứng dụng B, không chữa bằng thay SYN backlog.

**2. Trong trace, FIN B đến A trước 100 byte cuối của response. A có được báo EOF trước 100 byte đó không?** Không. FIN đứng sau dữ liệu trong sequence space. A cần lấp khoảng trống trước FIN để giao stream liên tục và EOF; dữ liệu thiếu có thể được retransmit. FIN không cho phép nhảy qua loss.

**3. B đã nhận request và commit công việc, rồi A nhận RST thay response. A có thể coi công việc chưa xảy ra để retry tùy ý không?** Không. RST báo lỗi connection, không rollback công việc đã làm. Retry cần hợp đồng ứng dụng như request ID/idempotency hoặc truy vấn kết quả. TCP ACK/FIN/RST không xác nhận transaction.

**4. Vì sao một segment cũ không hợp lệ vẫn có thể làm TIME_WAIT mất sớm?** A gửi ACK hiện tại để phản hồi segment đó; peer đã xóa state có thể trả RST, và cách TCP xử lý RST trong TIME_WAIT quyết định state có bị xóa trước hạn hay không.

**5. Vì sao đợi timestamp clock tiến lên rồi dựa vào PAWS vẫn chưa chặn hết TWA?** Nó có thể loại data cũ, nhưng ACK mới do endpoint TIME_WAIT phát ra để trả lời data ấy mang timestamp hiện tại. ACK đó có thể đi theo incarnation mới và vẫn vượt PAWS, để lại nguy cơ H2/H3.

## Đọc tiếp

Khi kết nối đã thiết lập, keepalive và timeout của ứng dụng ảnh hưởng phát hiện peer mất.
