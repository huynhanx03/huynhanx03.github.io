---
title: "TCP service model: byte stream, port và reliability"
category: "Network"
tags: ["network", "tcp", "transport", "socket"]
description: "Hiểu TCP giữ một luồng byte tin cậy bằng ACK, retransmission và cửa sổ như thế nào — cùng những điều nó không thể bảo đảm cho ứng dụng."
sources:
  - title: "Transmission Control Protocol (TCP) (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "Computing TCP's Retransmission Timer (RFC 6298)"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Selective Acknowledgment Options (RFC 2018)"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "More Accurate Explicit Congestion Notification (AccECN) Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
updated: 2026-10-30
translationKey: "network/tcp-service-byte-stream"
---

Hãy tưởng tượng ứng dụng gửi `HELLO` rồi `WORLD` qua TCP. TCP không giữ hai lần ghi thành hai thông điệp. Nó xem chúng như một chuỗi byte `HELLOWORLD`, chia chuỗi thành các segment phù hợp với đường truyền, rồi giúp đầu kia nhận được byte theo đúng thứ tự.

Đó là hợp đồng chính của TCP: **kết nối logic giữa hai endpoint, truyền hai chiều một luồng byte có thứ tự, và phục hồi dữ liệu mất trong phạm vi kết nối**. Kết nối này là state ở hai máy, không phải một mạch vật lý riêng chạy xuyên suốt Internet.

## TCP cung cấp điều gì?

| Thuộc tính | TCP làm gì | Điều đó không có nghĩa là |
| --- | --- | --- |
| Connection-oriented | Hai TCP endpoint thiết lập state trước khi truyền dữ liệu. | Mạng dành riêng băng thông hoặc giữ nguyên một đường đi. |
| Reliable byte stream | Phát hiện lỗi bằng checksum, loại dữ liệu trùng, sắp xếp lại và retransmit khi cần. | Ứng dụng đã xử lý, lưu bền vững hay commit giao dịch. |
| Full-duplex, point-to-point | Hai chiều có thể gửi dữ liệu độc lập; mỗi kết nối có đúng hai endpoint. | TCP hỗ trợ broadcast hoặc multicast. |
| Flow control | Giới hạn lượng dữ liệu đang chờ để bảo vệ bộ đệm nhận. | TCP tự biết router trên đường còn bao nhiêu chỗ trống. |

Ứng dụng ghi byte vào socket; TCP có thể gộp nhiều lần ghi hoặc chia một lần ghi thành nhiều segment. Ở phía nhận, một lần `read()` có thể trả ít byte hơn yêu cầu, đúng số byte, hoặc dữ liệu đi qua ranh giới của nhiều lần ghi phía gửi. Ứng dụng phải tự định nghĩa framing và đọc lặp đến khi nhận đủ một thông điệp.

## ARQ biến mất mát thành lần gửi lại

IP có thể làm mất, lặp hoặc đảo thứ tự packet trên đường nhiều hop. TCP dùng **Automatic Repeat Request (ARQ)**: bên gửi giữ bản sao của dữ liệu chưa được xác nhận; bên nhận báo bằng ACK byte tiếp theo đang chờ. Nếu segment lỗi checksum, bên nhận bỏ nó. Nếu ACK bị mất, bên gửi có thể gửi lại dữ liệu mà bên kia đã nhận; sequence number giúp TCP nhận ra bản trùng để không giao cùng byte hai lần cho ứng dụng.

Có hai cách khác nhau để xử lý bit lỗi. **Mã sửa lỗi tiến (Forward Error Correction, FEC)** thêm bit dư để receiver có thể khôi phục một số dữ liệu hỏng mà không cần yêu cầu gửi lại; khả năng phục hồi phụ thuộc loại mã và mẫu lỗi. Checksum hoặc CRC chủ yếu giúp **phát hiện** dữ liệu có vẻ đã hỏng, chứ không cho biết byte ban đầu là gì. Ở tầng TCP, nếu checksum không hợp lệ, receiver bỏ segment và không tiến ACK qua những byte đó; sender phải suy ra khoảng trống từ ACK nhận được hoặc timeout rồi gửi lại. Link bên dưới TCP có thể tự dùng FEC hay retry riêng, nhưng đó là một cơ chế khác.

Ví dụ, A gửi các byte từ sequence 1001 đến 1500. Nếu B nhận đủ liên tục, ACK 1501 nghĩa là B đang chờ byte 1501. Nếu một đoạn ở giữa bị mất, B không thể dùng ACK thường để xác nhận phần nằm sau lỗ hổng; nó giữ dữ liệu đến sau trong giới hạn bộ nhớ, còn luồng giao cho ứng dụng vẫn dừng tại byte còn thiếu. SACK có thể báo thêm những block đã nhận ngoài thứ tự, nhưng không thay thế cumulative ACK.

TCP đánh số byte chứ không đánh số packet. Vì vậy một luồng có thể được đóng gói thành segment khác nhau khi kích thước dữ liệu, MSS hoặc điều kiện đường truyền thay đổi. Đây là lý do retransmission không yêu cầu gửi lại đúng “packet ban đầu” với cùng ranh giới.

## Cumulative ACK chỉ xác nhận đến đâu?

ACK N xác nhận mọi byte trước N đã được nhận theo thứ tự liên tục và báo N là byte kế tiếp cần. Nó không nói ứng dụng đã gọi `read()`, phân tích payload, ghi database hay trả kết quả nghiệp vụ. ACK có thể được gộp với dữ liệu chiều ngược lại; mỗi hướng vẫn có sequence space riêng.

Nếu ứng dụng cần biết một yêu cầu đã được xử lý bền vững, nó phải nhận phản hồi ở tầng ứng dụng, chẳng hạn mã giao dịch hoặc kết quả commit. Mất kết nối sau khi gửi request có thể để lại trạng thái mơ hồ: server có thể đã hoàn tất nhưng client chưa nhận response. Vì vậy retry thường phải được thiết kế cùng idempotency hoặc mã request duy nhất.

## Điều tiết tốc độ và điều tiết bằng cửa sổ

Có hai cách phổ biến để giới hạn tốc độ gửi nhằm bảo vệ receiver. **Rate-based flow control** cấp cho sender một ngân sách dữ liệu theo thời gian; sender không được vượt tốc độ đó. Cách này phù hợp với luồng cần nhịp gửi được kiểm soát và có thể dùng cho broadcast hoặc multicast. **Window-based flow control** để receiver quảng bá lượng dữ liệu đang bay mà nó còn có thể nhận; khi bộ đệm được giải phóng, receiver có thể cập nhật giá trị này. TCP dùng cách cửa sổ: thông tin ACK và window update thường cùng nằm trong một segment, nhưng chúng trả lời hai câu hỏi khác nhau — đã nhận byte nào và còn nhận được bao nhiêu byte.

## Cửa sổ trượt giữ đường truyền bận

Một mô hình cửa sổ ba packet giúp hình dung mép cửa sổ. Giả sử các packet 4, 5 và 6 đang nằm trong cửa sổ gửi; packet 3 đã được ACK nên sender có thể bỏ bản sao lưu. Packet 7 đã sẵn sàng nhưng nằm ngoài mép phải nên chưa được gửi. Khi ACK 4 đến, cửa sổ trượt sang phải một vị trí: sender bỏ bản sao packet 4 và packet 7 trở nên đủ điều kiện để gửi. Đây là hình dung theo packet; TCP thật đánh số byte, nên ranh giới segment có thể thay đổi khi đóng gói lại dữ liệu.

**Stop-and-wait** chỉ cho phép một segment đang chờ ACK. Trong mô hình lý tưởng không có mất segment hay ACK, bỏ qua thời gian truyền và xử lý, nếu mỗi segment mang 1.200 byte và RTT là 100 ms, throughput tối đa xấp xỉ 1.200 × 8 / 0,1 = 96 kbit/s. Nếu có thể giữ 10 segment cùng lúc trên đường, giới hạn lý tưởng tăng lên khoảng 960 kbit/s. Đây chỉ là ví dụ về ảnh hưởng của RTT, không phải benchmark.

Tổng quát hơn, nếu cửa sổ giữ được `W` packet, mỗi packet có `S` bit và RTT là `R`, mô hình lý tưởng cho tốc độ xấp xỉ `W × S / R`. Suy luận này giả sử sender/receiver đủ nhanh, không mất packet và dung lượng đường truyền không phải giới hạn. Mạng thật còn bị giới hạn bởi tốc độ link, `rwnd`, `cwnd`, header, xử lý và retransmission.

Sliding window cho phép nhiều byte chưa được ACK cùng tồn tại trên đường. Khi ACK tiến lên, cửa sổ trượt và TCP có thể giải phóng phần buffer đã xác nhận. Một kết nối lâu, đường truyền nhanh nhưng RTT lớn thường cần cửa sổ đủ rộng để không làm đường truyền rỗi; window scaling giúp biểu diễn receive window lớn hơn giới hạn 16 bit cơ bản.

Hai giới hạn khác nhau cùng kiểm soát lượng dữ liệu đang bay:

| Giới hạn | Ai đặt ra? | Bảo vệ điều gì? |
| --- | --- | --- |
| Receive window (`rwnd`) | Bên nhận quảng bá qua TCP header. | Bộ đệm của receiver không bị tràn. |
| Congestion window (`cwnd`) | Sender ước lượng dựa trên tình trạng mạng. | Router và các hàng đợi trên đường không bị sender làm quá tải. |

Lượng dữ liệu chưa được ACK mà sender được phép giữ trên đường bị giới hạn bởi cả hai — thường mô tả gần đúng là `min(rwnd, cwnd)`. Receive window không phải phép đo congestion, còn congestion window không phải dung lượng bộ đệm mà peer quảng bá. Xem thêm [flow control và window](/vi/notes/network/tcp-flow-control-windows/) và [congestion control](/vi/notes/network/tcp-congestion-control/).

Receiver báo khả năng nhận bằng window một cách tường minh. Congestion sender khó quan sát trực tiếp hơn: nó có thể suy luận từ dấu hiệu như mất packet hoặc RTT tăng; khi ECN được thương lượng, router có thể đánh dấu congestion trong IP packet và receiver phản hồi cho sender qua TCP. ECN báo congestion mà không cần đợi chính packet đó bị drop, nhưng nó vẫn không cho sender biết chính xác hàng đợi của mọi router. Các quy tắc phản ứng nằm trong [RFC 3168](https://www.rfc-editor.org/rfc/rfc3168.html) và phần feedback chính xác hơn trong [RFC 9768](https://www.rfc-editor.org/rfc/rfc9768.html).

### Throughput và goodput khác nhau khi có retransmission

Throughput đếm lượng dữ liệu được truyền qua mạng theo thời gian; **goodput** đếm phần dữ liệu mới, hữu ích mà ứng dụng nhận được theo thời gian. Khi sender phải retransmit, một số byte đi qua mạng lần nữa nhưng không tạo thêm dữ liệu mới cho ứng dụng.

Giả sử sau handshake, byte đầu tiên của luồng có sequence 1001 và ứng dụng đọc ngay những byte TCP giao được. A gửi ba segment, mỗi segment chứa 1.000 byte:

| Sự kiện | Sequence space | Điều xảy ra ở receiver | ACK tích lũy |
| --- | --- | --- | ---: |
| S1 tới | [1001, 2001) | TCP có thể giao 1.000 byte đầu cho ứng dụng | 2001 |
| S2 bị mất | [2001, 3001) | Receiver chưa có đoạn tiếp theo | 2001 |
| S3 tới | [3001, 4001) | Giữ 1.000 byte ngoài thứ tự; ứng dụng chưa đọc qua lỗ hổng | 2001 |
| A gửi lại S2, lần này tới nơi | [2001, 3001) | Ghép S2 với S3, rồi TCP có thể giao tiếp 2.000 byte theo thứ tự | 4001 |

SACK có thể báo cho A rằng S3 đã tới, nhưng ACK tích lũy vẫn đứng ở 2001 cho đến khi S2 lấp khoảng trống. Trong trace này, A đã phát tổng cộng 4.000 byte TCP payload nếu tính cả lần gửi lại S2; ứng dụng B nhận 3.000 byte dữ liệu mới. Chênh lệch là chi phí retransmission. Đây là phép đếm byte minh họa, không phải tốc độ đo được; nó chưa tính header, ACK, thời gian chờ hay các lần gửi lại khác.

## Timer thích nghi với RTT

TCP không thể biết trước thời gian một ACK sẽ quay về: tải, hàng đợi và đường đi thay đổi. Vì vậy retransmission timeout (RTO) được tính từ các mẫu RTT và độ biến động thay vì đặt bằng một hằng số cho mọi kết nối. Timeout quá ngắn gây retransmission thừa; timeout quá dài làm phát hiện mất mát chậm. RFC 6298 quy định cách tính nền và backoff; các chi tiết mẫu `SRTT`/`RTTVAR` được giải thích trong [ước lượng RTT và RTO](/vi/notes/network/tcp-rtt-estimation-rto/).

Ở mức mô hình, TCP quản lý retransmission timer cho dữ liệu đang chờ xác nhận, thay vì một timer riêng cho từng segment. ACK lặp và SACK cũng có thể giúp phát hiện mất mát trước khi timer hết, tùy thuật toán phục hồi của sender.

## Checksum phát hiện lỗi, không xác thực danh tính

TCP checksum bao phủ header, dữ liệu và pseudo-header lấy địa chỉ từ IP cho từng segment. Nó giúp phát hiện nhiều lỗi bit trong lúc truyền, nhưng checksum 16 bit không phải bằng chứng toàn vẹn mạnh cho một object lớn; ứng dụng có thể cần kiểm tra nội dung hoàn chỉnh bằng checksum/hash riêng và so với giá trị mong đợi đáng tin cậy. Checksum cũng không phải chữ ký mật mã, nên không ngăn kẻ tấn công sửa gói có chủ đích. Khi cần xác thực peer và bảo vệ nội dung trên đường truyền, ứng dụng thường dùng TLS hoặc cơ chế phù hợp ở tầng trên.

## Urgent data không tạo một luồng thứ hai

URG và Urgent Pointer là cơ chế đánh dấu trong TCP sequence space, không tạo một connection hay một kênh truyền độc lập. Một số socket API có thể đưa phần urgent ra cách đọc riêng, nhưng hành vi ứng dụng thấy được phụ thuộc API và implementation. Với giao thức mới, framing rõ ràng hoặc channel điều khiển riêng thường dễ dùng nhất.

## Tóm tắt

- TCP tạo kết nối logic hai endpoint và giao cho ứng dụng một luồng byte có thứ tự.
- Sequence number, cumulative ACK, checksum và retransmission phối hợp để phục hồi mất mát.
- Sliding window tăng throughput khi RTT lớn; receive window và congestion window giải quyết hai giới hạn khác nhau.
- ACK xác nhận transport peer đã nhận byte, không xác nhận ứng dụng đã hoàn tất công việc.
- Ứng dụng vẫn cần framing, timeout, xử lý retry và semantics nghiệp vụ của riêng mình.

## Tự kiểm tra

**Một lần `write()` tương ứng một segment hoặc một `read()`?** Không. TCP tự chia/gộp dữ liệu; ứng dụng phải đóng khung thông điệp.

**ACK 1501 có nghĩa B đã xử lý request?** Không. Nó chỉ xác nhận TCP nhận liên tục các byte trước 1501.

**TCP checksum phát hiện segment hỏng thì có thể sửa lại byte sai không?** Không. Checksum chỉ báo khả năng lỗi; TCP bỏ segment và dựa vào retransmission. Một mã FEC ở tầng khác có thể tự phục hồi một số lỗi theo khả năng của mã đó.

**Receive window nhỏ có nghĩa mạng đang congestion?** Không. Nó cho biết receiver đang quảng bá khả năng nhận; congestion window là ước lượng riêng của sender về mạng.

**ECN mark có nghĩa receive buffer của B đã đầy?** Không. Nó báo router đã gặp congestion trên đường; receiver window vẫn là thông tin riêng về khả năng nhận ở B.

**Mọi TCP segment có checksum hợp lệ thì file đã ghi xuống máy nhận chắc chắn giống file nguồn?** Không. TCP checksum kiểm tra segment trên kết nối, còn ứng dụng cần kiểm tra object hoàn chỉnh và đối chiếu với giá trị tin cậy nếu cần xác nhận nội dung cuối cùng.

**Một giao thức cần giới hạn sender ở một tốc độ gần cố định dù RTT thay đổi thì nên dùng mô hình nào?** Rate-based flow control đặt ngân sách theo thời gian. Window-based control giới hạn lượng dữ liệu đang bay, nên tốc độ tương ứng còn phụ thuộc RTT.

**Trong mô hình ba packet, cửa sổ đang chứa 4–6 và packet 7 đã sẵn sàng. ACK 4 làm gì?** Cửa sổ dịch sang phải một vị trí; sender có thể bỏ bản sao packet 4 và packet 7 đi vào vùng được phép gửi. TCP thật áp dụng ý tưởng này trên byte sequence space.

**Byte đầu có sequence 1001; A gửi ba segment 1.000 byte, đoạn thứ hai mất và được gửi lại một lần. Nếu ứng dụng đọc ngay khi có dữ liệu liên tục, A đã phát bao nhiêu byte payload và ứng dụng nhận bao nhiêu byte mới?** A phát 4.000 byte payload tính cả bản gửi lại; ứng dụng có thể nhận 3.000 byte khác nhau. Trong lúc thiếu đoạn thứ hai, ứng dụng không thể đọc qua lỗ hổng để lấy đoạn thứ ba.

## Đọc tiếp

Để đọc một packet capture chính xác, cần theo sequence space, flags và các option trong TCP header.
