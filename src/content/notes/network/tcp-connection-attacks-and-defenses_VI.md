---
title: "Tấn công vào kết nối TCP: SYN flood, giả mạo và cách phòng vệ"
category: "Network"
tags: ["network", "tcp", "security", "protocol"]
description: "Hiểu cách SYN flood, zero-window và packet giả chiếm tài nguyên hoặc làm gián đoạn TCP, cùng giới hạn của từng lớp phòng vệ."
updated: 2026-10-29
sources:
  - title: "Transmission Control Protocol (RFC 9293)"
    url: "https://www.rfc-editor.org/rfc/rfc9293.html"
  - title: "TCP SYN Flooding Attacks and Common Mitigations (RFC 4987)"
    url: "https://www.rfc-editor.org/rfc/rfc4987.html"
  - title: "Improving TCP's Robustness to Blind In-Window Attacks (RFC 5961)"
    url: "https://www.rfc-editor.org/rfc/rfc5961.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
  - title: "Packetization Layer Path MTU Discovery (RFC 4821)"
    url: "https://www.rfc-editor.org/rfc/rfc4821.html"
  - title: "The TCP Authentication Option (RFC 5925)"
    url: "https://www.rfc-editor.org/rfc/rfc5925.html"
  - title: "TCP User Timeout Option (RFC 5482)"
    url: "https://www.rfc-editor.org/rfc/rfc5482.html"
  - title: "Linux TCP socket options (tcp(7))"
    url: "https://man7.org/linux/man-pages/man7/tcp.7.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
translationKey: "network/tcp-connection-attacks-and-defenses"
---

TCP phải giữ state cho mỗi kết nối: địa chỉ và port của hai đầu, sequence number, cửa sổ, timer và trạng thái hiện tại. Chính state đó giúp TCP truyền byte tin cậy và khôi phục sau mất gói; nó cũng tiêu tốn bộ nhớ và khiến TCP phải quyết định packet nào thật sự thuộc về kết nối. Các tấn công trong bài này nhắm vào hai điểm đó.

Ta xét attacker có thể gửi packet từ xa và có thể giả địa chỉ nguồn trong một số mạng. Attacker không nhất thiết nhìn thấy traffic hai chiều. Đây là mô hình khác với kẻ đã kiểm soát một endpoint hoặc có thể quan sát toàn bộ đường truyền.

## SYN flood: giữ server ở trạng thái chờ

Khi server nhận SYN cho một port đang listen, TCP bắt đầu handshake và tạm giữ tài nguyên cho kết nối chưa hoàn tất. Nếu server gửi SYN-ACK nhưng không nhận ACK cuối hợp lệ từ client, state có thể nằm trong SYN-RECEIVED đến khi timer hết hạn.

Hãy hình dung một server có giới hạn số yêu cầu bắt tay đang chờ. Attacker gửi SYN liên tục, thường với địa chỉ nguồn giả hoặc từ nhiều máy, nhưng không hoàn tất handshake. Tài nguyên và chỗ trong queue dần bị chiếm; client hợp lệ mới có thể phải chờ hoặc bị từ chối. Đây là tấn công từ chối dịch vụ nhắm vào việc lập kết nối, không nhất thiết làm gián đoạn các kết nối đã established.

Các biện pháp khác nhau giảm state phải giữ trước khi handshake xong:

| Cơ chế | Cách giảm áp lực | Đánh đổi |
| --- | --- | --- |
| SYN cache | Chỉ lưu một phần nhỏ state trước; tạo đầy đủ TCP control block khi handshake thành công | Vẫn có state và bộ nhớ cho các SYN đang chờ |
| SYN cookies | Mã hóa đủ thông tin để dựng lại state vào sequence number của SYN-ACK; chỉ cấp state đầy đủ khi ACK quay về hợp lệ | Số bit ít nên có thể phải giới hạn một số option; cách mã hóa và hỗ trợ tùy implementation |
| Firewall/proxy | Hoàn tất hoặc sàng lọc handshake ở thiết bị trung gian trước server đích | Chuyển tải và state sang thiết bị khác; thêm cấu hình, độ trễ hoặc điểm nghẽn mới |

SYN cookie tạo một giá trị xác thực gắn với kết nối và thời điểm, rồi mã hóa đủ state vào sequence number của SYN-ACK để server dựng lại sau khi ACK hợp lệ quay về. Vì không còn chỗ lưu mọi thông tin thương lượng, một số TCP option có thể không được giữ trong handshake dùng cookie. Trên Linux, `tcp_syncookies` là cơ chế dự phòng khi SYN backlog đầy; tài liệu kernel cảnh báo không dùng nó thay cho việc xử lý quá tải do lưu lượng hợp lệ. Cách triển khai cụ thể phụ thuộc TCP stack.

Cuốn sách minh họa chi phí nén state bằng cách mô tả một cách mã hóa Linux tại thời điểm sách xuất bản. Sequence number 32 bit của SYN-ACK dành 5 bit cao cho một bộ đếm thời gian thô, 3 bit cho một trong tám lựa chọn MSS, và 24 bit còn lại cho hash mật mã của 4-tuple cùng thời điểm. Khi ACK cuối quay lại, server có thể dùng số ACK để kiểm tra cookie và dựng state thay vì đọc một bản ghi SYN đã giữ trong bộ nhớ. Cách chia bit này cho thấy giới hạn: server chỉ giữ được một tập nhỏ giá trị MSS và thông tin thương lượng không thể tùy ý phong phú. Cuốn sách cũng lưu ý cách mã hóa thời gian này có thể làm handshake quá 64 giây thất bại; đó là giới hạn của ví dụ triển khai trong ấn bản này, không phải timeout chung của TCP. Đây là thiết kế lịch sử trong sách, không phải công thức chung cho mọi TCP stack hay lời khẳng định về mã nguồn Linux hiện tại.

Tăng backlog có thể giúp hấp thụ đợt đến ngắn, nhưng chỉ tăng lượng chờ; nó không loại bỏ nguồn SYN giả hay tự giải quyết lưu lượng tấn công kéo dài. Điều tra cần xem SYN đến, SYN-ACK được gửi, ACK quay về, queue nào đầy và mức tải CPU/mạng. Bài [TCP server và backlog](/vi/notes/network/tcp-server-sockets-backlog/) giải thích hai hàng đợi thường bị nhầm với nhau.

## Zero-window có thể giữ tài nguyên sau khi kết nối đã mở

Một kết nối established vẫn có thể ngừng truyền dữ liệu nếu receiver liên tục quảng bá `win=0`. Sender giữ connection state và dữ liệu đang chờ; zero-window probe giúp phát hiện lúc cửa sổ mở lại. [RFC 9293 §3.8.6.1](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.6.1) cho phép receiver giữ cửa sổ đóng trong thời gian dài nếu vẫn trả lời probe, trong giới hạn quản lý tài nguyên của TCP stack. Vì vậy một client đọc rất chậm, hoặc peer cố tình không đọc, có thể giữ bộ nhớ và slot kết nối sau khi handshake hoàn tất. Đây là áp lực lên kết nối đang chạy, khác với việc chiếm state SYN-RECEIVED trong SYN flood.

Dịch vụ có thể áp dụng backpressure, giới hạn lượng dữ liệu xếp hàng và deadline theo request. Trên Linux, `TCP_USER_TIMEOUT` giới hạn thời gian data đã gửi chưa ACK hoặc data bị chặn bởi zero-window có thể nằm chờ trước khi TCP đóng socket. Nó không mở cửa sổ của peer, không thay lịch retransmission/persist probe và không cho biết ứng dụng server đã commit request hay chưa. RFC 5482 định nghĩa thêm option UTO để thông báo timeout cho peer tham khảo; đó là lời khuyên trên wire, không phải cam kết peer áp dụng cùng giá trị.

## Giả mạo RST: kết thúc một kết nối đang chạy

TCP nhận diện kết nối bằng 4-tuple: địa chỉ IP và port ở mỗi đầu. Segment TCP có sequence number; receiver chỉ chấp nhận dữ liệu nằm trong vùng byte phù hợp với state và cửa sổ hiện tại. Nếu attacker đoán đúng kết nối và sequence number hợp lệ, một RST giả có thể khiến một đầu hủy kết nối.

Theo [RFC 5961](https://www.rfc-editor.org/rfc/rfc5961.html), trong các state đồng bộ, RST có sequence number đúng bằng <code>RCV.NXT</code> có thể reset kết nối; nếu nó nằm trong cửa sổ nhưng không khớp chính xác, TCP gửi challenge ACK và loại segment đó. RST ngoài cửa sổ bị loại. Cách xử lý cụ thể còn phụ thuộc state và TCP implementation.

Challenge ACK không phải mật mã. Nó buộc attacker đoán chính xác hơn và giúp peer hợp lệ báo state hiện tại; nếu attacker nhìn được traffic hoặc kiểm soát endpoint, mô hình đe dọa đã khác.

## Sequence injection và hijacking

Nếu hai endpoint bị làm lệch state — chẳng hạn một bên tin một vùng byte đã được nhận còn bên kia thì không — dữ liệu hợp lệ ở tầng TCP có thể không còn khớp với hiểu biết của ứng dụng. Attacker có thể cố chèn data vào kết nối bằng cách giả 4-tuple và đoán sequence number trong cửa sổ. Đây là một dạng sequence-number attack; việc chỉ biết port dịch vụ là chưa đủ, nhưng sequence space rộng không tự thay thế xác thực mật mã.

Chương TCP nêu hai con đường dẫn đến lệch state: gây một chuyển trạng thái không hợp lệ khi bắt tay, như tình huống TIME_WAIT assassination ở bài liên quan; hoặc chèn thêm dữ liệu giả khi kết nối đã ở ESTABLISHED. Trong cả hai trường hợp, vấn đề là hai đầu không còn đồng ý về byte nào đã được gửi và nhận. Bài này tập trung vào mô hình và giới hạn của TCP; chi tiết trạng thái và sequence number nằm trong [bài state machine](/vi/notes/network/tcp-connection-state-machine/).

TCP chọn Initial Sequence Number khó đoán hơn để giảm khả năng attacker đoán một kết nối khác từ ISN đã quan sát. Port nguồn ngẫu nhiên và lọc packet cũng làm giảm một số cơ hội giả mạo. Chương sách còn nêu việc kiểm tra giá trị Timestamp mong đợi như một lớp kiểm tra state khi option được thương lượng. Timestamp có thể giúp nhận ra một số segment cũ, nhưng không phải MAC và không chứng minh ai đã gửi packet. Các biện pháp này tăng độ khó nhưng không mã hóa dữ liệu hoặc chứng minh danh tính peer; xem [bài TCP timestamps](/vi/notes/network/tcp-options-mss-window-scaling/) để phân biệt freshness với xác thực.

## ICMP giả có thể làm sai PMTU hoặc đóng kết nối

ICMP Fragmentation Needed ở IPv4 và Packet Too Big ở IPv6 giúp sender biết packet nào không vừa đường đi. Nếu một TCP stack tin thông báo giả có MTU quá nhỏ, nó vẫn có thể truyền dữ liệu nhưng phải chia dữ liệu thành nhiều segment hơn. Một thông báo ICMP lỗi khác có thể khiến TCP cho rằng kết nối hoặc host đã gặp lỗi.

### Theo một gói Packet Too Big giả

Giả sử đường IPv4 đã hoạt động với PMTU 1500 byte: một packet 1500 byte đã được ACK, và một packet cùng cỡ khác đang chờ ACK. Không có IP/TCP option, header IPv4 và TCP mỗi cái dài 20 byte, nên một segment có thể mang 1500 − 20 − 20 = 1460 byte data. Một attacker ngoài đường truyền có thể giả ICMP Fragmentation Needed, trích dẫn đúng kết nối cùng sequence number của packet đang chờ ACK, rồi báo MTU chỉ 68 byte.

Nếu stack lập tức tin giá trị đó, payload tối đa theo cùng giả định thành 68 − 20 − 20 = 28 byte. Thay vì một segment 1460 byte, cùng lượng data cần `ceil(1460 / 28) = 53` segment. Số packet, header và công xử lý tăng; thông lượng có thể giảm mạnh. Đây là ví dụ tính kích thước, không phải cam kết tốc độ giảm đúng 53 lần: TCP options, loss, ACK, giới hạn cửa sổ và đặc điểm đường truyền đều ảnh hưởng kết quả.

### Kiểm tra trước khi hạ PMTU

ICMP error thường chứa một phần header của packet gây lỗi. TCP có thể kiểm tra địa chỉ/port trong phần trích dẫn khớp với 4-tuple của socket và sequence number được báo có nằm trong vùng đã gửi nhưng chưa ACK hay không: `SND.UNA ≤ SEG.SEQ < SND.NXT`. Kiểm tra này loại được nhiều thông báo cũ hoặc không liên quan, nhưng không phải xác thực mật mã; attacker đoán đúng kết nối và sequence number vẫn có thể vượt qua.

[RFC 5927 §7](https://www.rfc-editor.org/rfc/rfc5927.html#section-7) mô tả một cách thận trọng hơn cho trường hợp PMTU đã được phát hiện: nếu MTU được báo nhỏ hơn packet lớn nhất mà peer đã ACK, TCP ghi nhận lỗi đang chờ thay vì hạ PMTU ngay. Nếu dữ liệu tiếp tục được ACK, thông báo chờ bị loại; nếu segment liên quan timeout, dấu hiệu mất packet khiến stack có cơ sở áp dụng mức MTU thấp hơn. RFC 5927 là tài liệu Informational đưa ra countermeasure; chi tiết phụ thuộc implementation. Chờ có thể làm phản ứng với một thay đổi PMTU thật chậm hơn.

§13.8 của sách kể thêm ba cách chống việc bị ép xuống MTU cực nhỏ: tắt PMTUD cho host; bỏ qua IPv4 Packet Too Big nếu MTU báo nhỏ hơn 576 byte; hoặc, theo cách Linux được mô tả trong ấn bản ấy, áp dụng mức sàn cho packet TCP lớn và không đặt IPv4 DF cho packet lớn hơn mức đó để router có thể fragment. Đây là các lựa chọn triển khai được sách bàn tại thời điểm xuất bản, không phải khuyến nghị cấu hình Linux hiện nay. Tắt PMTUD hoặc cho phép fragmentation đổi một dạng lỗi lấy chi phí khác; luôn kiểm tra tài liệu đúng hệ điều hành và phiên bản trước khi kết luận.

PLPMTUD bổ sung một cách kiểm tra bằng cách chủ động probe các packet lớn dần. Probe thành công chứng minh packet cỡ đó đi qua; chỉ một probe bị mất có thể gợi ý giới hạn MTU, còn nhiều loss hoặc timeout khiến kết quả chưa kết luận được và vẫn cần xử lý congestion. Cách này giảm lệ thuộc vào ICMP nhưng không biến mọi packet quá cỡ thành lỗi MTU. Trên Linux hiện hành, `tcp_mtu_probing` có chế độ tắt, bật khi phát hiện ICMP black hole, hoặc luôn bật; hãy xem tài liệu đúng kernel trước khi đổi cấu hình. [Bài PMTU](/vi/notes/network/path-mtu-discovery-black-hole/) trình bày probe và black hole chi tiết hơn.

Với ICMP error có thể đóng kết nối, TCP stack cũng cần đối chiếu thông báo với packet và state của connection. Một lỗi không khớp traffic hiện hành không nên tự động hủy kết nối. Dù vậy, chặn toàn bộ ICMP không phải cách sửa an toàn: Fragmentation Needed và Packet Too Big hợp lệ vẫn cần thiết cho PMTUD.

## Phòng vệ nằm ở đúng lớp

| Mục tiêu | Biện pháp phù hợp | Điều biện pháp đó không làm |
| --- | --- | --- |
| Giảm tài nguyên cho handshake chưa xong | SYN cache, SYN cookies, proxy hoặc chính sách chống flood | Không sửa lỗi capacity của ứng dụng sau handshake |
| Làm khó packet TCP giả mạo | ISN khó đoán, sequence validation, challenge ACK, kiểm tra timestamp theo state, lọc packet | Không tạo bí mật mã hóa hay xác thực mạnh cho mọi mạng |
| Bảo vệ segment TCP bằng khóa chia sẻ | TCP-AO | Không mã hóa payload và không tự phân phối khóa |
| Bảo vệ nội dung ứng dụng | TLS | Không ngăn mọi RST giả làm TCP đóng kết nối |
| Bảo vệ packet/control ở tầng IP | IPsec theo cấu hình phù hợp | Cần chính sách và key management ở các đầu liên quan |

TCP-AO xác thực segment theo khóa được cấu hình; IPsec có thể bảo vệ ở tầng IP. TLS bảo vệ nội dung ứng dụng giữa các endpoint TLS, nhưng TCP vẫn xử lý RST, sequence number và state bên dưới TLS. Do đó, “đã dùng HTTPS” không đồng nghĩa mọi packet control TCP đều được xác thực bằng TLS.

## Tự kiểm tra

**SYN-ACK đã được gửi nghĩa server đã cấp kết nối cho ứng dụng?** Chưa. Server thường chỉ chuyển kết nối sang state established sau khi nhận ACK cuối hợp lệ; SYN flood nhắm vào các yêu cầu còn chờ này.

**Tăng backlog có ngăn SYN flood kéo dài?** Không tự nó. Nó tăng chỗ chờ, nhưng nguồn SYN vẫn có thể vượt khả năng xử lý và duy trì hàng đợi đầy.

**Peer giữ `win=0` và vẫn ACK probe. Keepalive có làm request tiến triển không?** Không. Keepalive kiểm tra phản hồi của TCP peer; nó không mở receive window. Một giới hạn `TCP_USER_TIMEOUT` có thể kết thúc connection bị chờ quá lâu, nhưng ứng dụng vẫn cần xử lý kết quả nghiệp vụ chưa biết.

**TLS có khiến một RST giả không thể đóng TCP connection?** Không. TLS có thể phát hiện dữ liệu ứng dụng bị sửa, nhưng RST tác động tới state TCP phía dưới TLS.

**Một packet IPv4 1500 byte đã được ACK; packet 1500 byte kế tiếp vẫn đang chờ ACK, nhưng một ICMP trích dẫn packet đó và báo MTU 68. Vì sao stack thận trọng có thể chưa giảm PMTU ngay?** Packet lớn vừa được ACK chứng minh đường mới đây chở được packet đó. Stack có thể ghi nhận PTB để chờ thêm dấu hiệu mất packet, rồi bỏ thông báo nếu dữ liệu tiếp tục tiến triển. Cách này giảm nguy cơ bị ép xuống MTU giả nhưng phản ứng chậm hơn nếu đường thật sự vừa thay đổi.

**Sách nêu ba cách phản ứng với ICMP giả báo MTU cực nhỏ. Vì sao không có cách nào là lựa chọn tốt cho mọi hệ thống?** Tắt PMTUD bỏ khả năng tránh fragmentation; bỏ qua MTU dưới 576 chỉ chặn một dải giá trị; cho phép router fragment đổi packet nhỏ giả thành nguy cơ fragmentation và chi phí xử lý. Đây là lựa chọn triển khai của ấn bản sách, không phải cấu hình chung hiện nay.

## Đọc tiếp

Xem [state machine, reset và TIME_WAIT](/vi/notes/network/tcp-state-edge-cases/), [TCP server và backlog](/vi/notes/network/tcp-server-sockets-backlog/), cùng [TCP-AO trong bài options](/vi/notes/network/tcp-options-mss-window-scaling/).
