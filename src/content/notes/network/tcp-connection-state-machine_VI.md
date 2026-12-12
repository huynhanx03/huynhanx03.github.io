---
title: "TCP handshake, đóng kết nối và TIME_WAIT"
category: "Network"
tags: ["network", "tcp", "handshake", "time-wait"]
description: "Theo SYN/SYN-ACK/ACK, FIN/RST và các trạng thái TCP khi mở, đóng hoặc lỗi kết nối."
updated: 2026-10-29
translationKey: "network/tcp-connection-state-machine"
---

TCP connection không phải dây vật lý cố định; đó là state ở hai endpoint được nhận dạng bởi địa chỉ/port nguồn và đích cùng protocol. Handshake xác lập sequence space và một số option; đóng kết nối là quá trình trao đổi state riêng.

## Three-way handshake

1. Client gửi SYN với Initial Sequence Number (ISN) của nó.
2. Server trả SYN-ACK, xác nhận ISN client và đưa ISN server.
3. Client ACK lại; hai bên có thể gửi dữ liệu theo state đã thiết lập.

Bit SYN tiêu thụ một sequence number ngoài mọi byte ứng dụng nếu có; trong handshake không mang data đang xét, SYN và SYN-ACK mỗi gói chỉ tiêu thụ một vị trí ([RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4)). Mỗi bên vì vậy xác nhận ISN của peer bằng ISN+1. Bắt tay trao đổi khả năng/options và chứng minh hai chiều có thể nhận thông điệp khởi tạo; nó **không xác thực danh tính** máy chủ. TLS hoặc giao thức ứng dụng mới thiết lập danh tính và bảo vệ dữ liệu. Khi SYN/SYN-ACK mất, TCP thử lại theo timer với khoảng chờ tăng dần; thời gian và số lần retry phụ thuộc stack/chính sách, nên các con số trong packet trace sách không phải SLA chung.

SYN queue/backlog chịu ảnh hưởng bởi tải và cấu hình server. SYN cookie là một kỹ thuật phòng một số dạng queue exhaustion, không thay firewall hay giới hạn kết nối toàn diện.

## ISN giúp phân biệt connection cũ và mới

ISN là sequence number đầu tiên của một chiều TCP. Mỗi endpoint tự chọn ISN của mình; hai chiều không dùng chung một dãy số. TCP cần lựa chọn ISN sao cho segment cũ còn trễ trong mạng khó bị nhầm là dữ liệu thuộc một connection mới. Rủi ro xuất hiện khi cùng 4-tuple được dùng lại quá sớm, hoặc endpoint khởi động lại mà quên sequence number cũ: receiver không có nhãn riêng trong từng segment để biết nó thuộc lần mở nào.

ISN còn có mục tiêu bảo mật. Kẻ tấn công ở ngoài đường truyền có thể thử đoán sequence number hợp lệ để giả segment; vì thế ISN cần khó dự đoán giữa các connection. [RFC 9293 §§3.4.1–3.4.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4.1) yêu cầu cơ chế clock cho việc chọn ISN theo thời gian và khuyến nghị công thức `ISN = M + F(local IP, local port, remote IP, remote port, secret key)`, trong đó `F` là hàm giả ngẫu nhiên có khóa trên 4-tuple. Thành phần `M` giúp sequence number tiến theo thời gian; `F` làm cho việc quan sát một connection không dễ tiết lộ ISN của connection khác. Đây là cách diễn đạt mục tiêu và cấu trúc, không phải công thức ứng dụng nên tự cài đặt. ISN khó đoán chỉ giảm khả năng giả mạo từ ngoài đường truyền; nó không xác thực peer, không mã hóa dữ liệu và không chống người có thể quan sát trực tiếp traffic.

Sách cũng đặt mô hình hiện hành cạnh lịch sử. [RFC 793](https://www.rfc-editor.org/rfc/rfc793.html) từng đề xuất bộ đếm ISN 32-bit tăng xấp xỉ một đơn vị mỗi 4 microsecond; mục tiêu là làm sequence space tiến theo thời gian để giảm nguy cơ segment cũ trùng vùng số của incarnation mới. Mô tả Linux trong ấn bản sách năm 2012 kết hợp bộ đếm với offset theo từng 4-tuple: hash dùng secret đổi định kỳ, một phần bit biểu diễn vòng secret và phần còn lại lấy từ hash. Sách cũng ghi nhận Windows được báo cáo dùng cách tương tự dựa trên RC4. Đây là mô tả lịch sử của ấn bản đó, không phải cam kết về mã nguồn hay mặc định của Linux/Windows hiện nay. Điểm cần giữ lại là hai mục tiêu khác nhau: đồng hồ giúp sequence number dịch chuyển; thành phần giả ngẫu nhiên có khóa làm việc đoán ISN khó hơn. RFC 9293 là chuẩn TCP hiện hành và trình bày dạng `M + F`; chi tiết thuật toán vẫn do TCP stack quản lý.

### Quiet time chỉ liên quan đến lúc mất trạng thái sequence

Hãy xét endpoint khởi động lại và mất thông tin sequence number của một connection còn hoạt động. Một segment của connection cũ có thể vẫn đang trễ trong mạng. Nếu endpoint lập tức mở lại cùng 4-tuple và dùng sequence number chồng lên vùng cũ, peer có thể nhầm dữ liệu cũ thành dữ liệu mới. Quiet time là khoảng chờ để segment cũ có thời gian rời khỏi mạng. [RFC 9293 §3.4.3](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4.3) yêu cầu chờ ít nhất một MSL trước khi phát TCP segment khi endpoint đã mất thông tin sequence number; MSL trong RFC được chọn là hai phút, như một quyết định kỹ thuật.

Đây là tình huống phục hồi sau khi mất trạng thái, không phải timer phải chạy trước mỗi connection và không phải TIME_WAIT. TIME_WAIT giữ state cho một connection đã đóng; quiet time nói về endpoint vừa khởi động lại hoặc phục hồi mà quên sequence number của connection còn mở. RFC cũng nói điều kiện này hiện ít gặp và thường không cần trong phần lớn triển khai ngày nay. Nếu endpoint vẫn giữ được sequence number đã dùng, nó có thể tiếp tục ở một vùng số lớn hơn mà không cần khoảng chờ này. Vì vậy đừng đọc quiet time lịch sử như một bước ngủ cố định mà mọi server phải thực hiện khi bật máy.

Sách minh họa thêm trường hợp mất chính state TIME_WAIT. Giả sử một connection cũ vừa đóng; phía active close còn giữ TIME_WAIT để bộ 4-tuple không bị dùng lại khi segment cũ vẫn có thể tồn tại. Nếu máy đang giữ state đó crash, reboot trước khi segment cũ hết hạn rồi lập tức dùng lại cùng 4-tuple, timer và TCB cũ đã biến mất. Khi peer thiết lập incarnation mới, một segment trễ của incarnation cũ có thể bị hiểu nhầm nếu sequence space chồng lấn. Điểm mấu chốt là crash làm mất bằng chứng mà TIME_WAIT đang giữ; chọn một ISN mới không tự chứng minh rằng mọi segment cũ đã rời mạng.

| Cơ chế | Khi nào dùng | Thời gian / state được giữ | Rủi ro mà nó xử lý |
| --- | --- | --- | --- |
| `TIME_WAIT` | Sau khi một TCP endpoint active-close và gửi ACK cuối | State của connection cụ thể được giữ theo chính sách TIME_WAIT, thường được mô tả là `2 × MSL` trong state machine kinh điển | ACK lại FIN bị gửi lặp và tránh tái dùng tuple khi segment cũ còn có thể tới |
| Quiet time | Sau khởi động/phục hồi khi TCP đã mất sequence number của connection chưa đóng | RFC 9293 yêu cầu không phát bất kỳ TCP segment nào ít nhất một MSL; RFC lấy MSL là hai phút cho đặc tả này | Ngăn sequence space vừa cấp bị trùng với segment cũ còn trên mạng |

Hai khoảng chờ không cộng thành một timer cho mỗi connection. TIME_WAIT phụ thuộc state của một lần kết nối; quiet time là rào chắn phục hồi ở host sau khi mất sequence state. Sách dùng tình huống reboot làm mất TIME_WAIT để giải thích vì sao state đó bảo vệ tuple; RFC 9293 diễn đạt yêu cầu quiet time theo điều kiện mất sequence number của các connection còn mở. Sách cũng giải thích vì sao ít hệ thống chờ tường minh lúc khởi động: reboot thường lâu hơn một MSL, còn checksum hoặc mã hóa ở tầng ứng dụng có thể phát hiện một phần dữ liệu bị hỏng nếu segment cũ bị nhận nhầm là mới. Các kiểm tra ấy không khôi phục state TCP đã mất và không làm cho việc dùng lại tuple trở nên an toàn. Giữ hai cách diễn đạt cạnh nhau giúp không biến ví dụ lịch sử của sách thành một quy tắc khởi động hiện hành áp dụng cho mọi host.

## Một handshake có hai state machine

Giả sử A dùng endpoint `192.0.2.10:50000`, B listen ở `198.51.100.20:443`; ISN minh họa của A là 1000, của B là 7000. Không có payload, TCP Fast Open, loss hay middlebox trong lượt đầu. Sequence number của hai chiều độc lập: 1000 của A không cần gần 7000 của B.

| Sự kiện theo thứ tự | State của A sau sự kiện | State connection mới ở B sau sự kiện | Sequence space liên quan |
| --- | --- | --- | --- |
| A phát `SYN seq=1000` | `SYN_SENT` | B chưa nhận; listener vẫn `LISTEN` | SYN chiếm vị trí 1000 của A |
| B nhận SYN, phát `SYN,ACK seq=7000 ack=1001` | `SYN_SENT` | `SYN_RCVD` | B xác nhận SYN A; SYN B chiếm vị trí 7000 |
| A nhận SYN-ACK hợp lệ, phát `ACK seq=1001 ack=7001` | `ESTABLISHED` | `SYN_RCVD` cho tới khi nhận ACK | ACK thuần không chiếm sequence number |
| B nhận ACK cuối hợp lệ | `ESTABLISHED` | `ESTABLISHED` | Byte dữ liệu đầu của A/B là 1001/7001 |

Listener của B tiếp tục ở `LISTEN` để nhận connection khác; dòng `SYN_RCVD`/`ESTABLISHED` mô tả state của connection mới, không phải listener bị chuyển thành socket của một client duy nhất. Với cùng port 443, hai client khác source port/IP tạo hai 4-tuple khác nhau. `accept()` trả socket của một connection đã hoàn tất theo mô hình sockets thông thường; nó không gửi thêm một bước bắt tay thứ tư.

Giờ chỉ làm mất ACK cuối và giả sử A chưa gửi payload. A đã ở `ESTABLISHED`, B vẫn `SYN_RCVD`: không có thời điểm toàn mạng cùng đổi state nguyên tử. Khi B hết timer, B gửi lại SYN-ACK với **SYN sequence 7000 cũ**, không cấp một ISN mới cho lần retry này. A nhận bản lặp và ACK lại 7001; khi ACK tới B, B mới hoàn tất. ACK thuần không được lưu để tự retransmit theo timer riêng; SYN-ACK được lặp mới tạo ra ACK khác. Nếu A gửi payload kèm ACK hợp lệ sau khi ACK thuần bị mất, chính segment ấy có thể hoàn tất handshake phía B. `connect()` thành công ở A do đó chưa chứng minh ứng dụng B đã `accept()` hay xử lý request.

Handshake còn chống việc một SYN cũ bị coi như một cuộc mở connection mới đã hoàn tất: B cần peer xác nhận sequence của SYN B. Nó không chống người nghe lén/chủ động giả mạo bằng xác thực mật mã. Mục §13.2 và §13.5 của *TCP/IP Illustrated, Volume 1, second edition* mô tả cơ chế này; [RFC 9293 §3.5](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.5) là bản chuẩn hiện đại để đối chiếu.

## Khi SYN của hai đầu đi ngang nhau

Simultaneous open chỉ tạo **một** connection nếu A mở từ `A:50000` tới `B:443` và B đồng thời mở từ `B:443` tới `A:50000`, dùng đúng cặp endpoint đảo chiều. Giả sử A phát SYN 1000 và B phát SYN 7000 trước khi nhận SYN của nhau. Cả hai ban đầu vào `SYN_SENT`; khi nhận SYN chưa ACK từ peer, cả hai vào `SYN_RCVD`, gửi lại SYN của mình kèm ACK: A gửi `SYN,ACK seq=1000 ack=7001`, B gửi `SYN,ACK seq=7000 ack=1001`. Mỗi phía nhận SYN-ACK xác nhận SYN của mình rồi vào `ESTABLISHED`. SYN được gửi lại vẫn là cùng vị trí sequence; nó không tiêu thụ thêm một vị trí chỉ vì xuất hiện trên dây lần nữa.

Nếu A và B mỗi bên dùng một ephemeral port khác để kết nối tới một listener khác ở đầu kia, có hai 4-tuple và hai connection. Đó không phải simultaneous open. Giao thức TCP hỗ trợ simultaneous open; API, NAT và firewall có thể làm việc triển khai thực tế khó hơn, nên trace lý tưởng không phải bảo đảm mọi hệ thống sẽ cho phép nó.

## Đọc sơ đồ trạng thái TCP

Mỗi endpoint giữ state riêng. Một gói đến, một lệnh của ứng dụng hoặc timer có thể làm endpoint chuyển state; vì vậy hai đầu không nhất thiết đổi state cùng lúc. RFC 9293 mô tả 10 state của connection đang tồn tại và thêm `CLOSED` như trạng thái khái niệm khi không có TCP Control Block (TCB):

| State | Điều endpoint đang chờ hoặc đang làm |
| --- | --- |
| `CLOSED` | Không có TCB, nên chưa có connection. Đây là state khái niệm, không phải một connection đang hoạt động. |
| `LISTEN` | Ứng dụng đã passive open; chờ SYN từ một peer phù hợp. |
| `SYN_SENT` | Endpoint đã active open và gửi SYN; chờ SYN tương ứng từ peer. |
| `SYN_RCVD` | Endpoint đã nhận SYN, gửi SYN-ACK và chờ ACK xác nhận SYN của mình. |
| `ESTABLISHED` | Hai chiều đã thiết lập; dữ liệu có thể được trao đổi. |
| `FIN_WAIT_1` | Ứng dụng cục bộ bắt đầu đóng và FIN đã được gửi; endpoint còn chờ FIN của peer, ACK cho FIN của mình, hoặc cả hai. |
| `FIN_WAIT_2` | FIN cục bộ đã được ACK; endpoint còn chờ peer kết thúc chiều gửi của họ. |
| `CLOSE_WAIT` | FIN từ peer đã tới; TCP đã xác nhận nó và chờ ứng dụng cục bộ đóng chiều gửi còn lại. |
| `CLOSING` | Hai bên gửi FIN gần như đồng thời; endpoint chờ ACK cho FIN của chính mình. |
| `LAST_ACK` | Endpoint đã nhận FIN, ứng dụng cục bộ cũng đóng và FIN của nó đã gửi; chờ ACK cuối. |
| `TIME_WAIT` | Endpoint giữ state sau khi đóng để xử lý FIN bị lặp và bảo vệ tuple khỏi segment cũ; thời hạn do TCP implementation quản lý. |

Đường thường gặp là client đi `CLOSED → SYN_SENT → ESTABLISHED`, còn server đi `CLOSED → LISTEN → SYN_RCVD → ESTABLISHED`. Khi client chủ động đóng trước, nó thường đi `FIN_WAIT_1 → FIN_WAIT_2 → TIME_WAIT`; server nhận FIN trước thường đi `CLOSE_WAIT → LAST_ACK → CLOSED`. Hai bên đóng đồng thời có thể đi qua `CLOSING`, và ACK/FIN gộp trong một segment có thể bỏ qua một số state trung gian. Đây là các đường đi thường gặp, không phải quy tắc rằng mọi connection đều phải lần lượt đi qua tất cả state. [RFC 9293 §3.3.2](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.3.2) định nghĩa state machine hiện hành; sơ đồ trong sách còn phân biệt đường đi thường gặp của client và server.

## Đóng hai chiều

TCP là full duplex; mỗi hướng byte stream có thể kết thúc riêng. FIN nói bên gửi không còn dữ liệu theo hướng đó; peer có thể ACK rồi tiếp tục gửi theo hướng ngược. Đây là half-close. RST hủy kết nối đột ngột hoặc báo không có endpoint/listener phù hợp.

Gọi `close()` ở ứng dụng không nhất thiết khiến peer lập tức thấy EOF nếu còn buffer hoặc dữ liệu chưa gửi. Semantics phụ thuộc socket option, shutdown và lỗi.

Một lần đóng graceful thường có bốn bước: FIN, ACK, FIN chiều ngược, ACK cuối. FIN của một phía chỉ đóng chiều gửi đó; peer vẫn được gửi response trước khi đóng chiều còn lại. Hai bên có thể cùng active open hoặc cùng close; state machine hỗ trợ các trường hợp hiếm này. RST là abort: dữ liệu đang xếp hàng có thể bị bỏ và peer nhận lỗi thay vì EOF bình thường. Không nên gộp RST với FIN khi đọc capture.

## TIME_WAIT

Bên chủ động đóng thường có thể vào TIME_WAIT để đảm bảo segment cũ không lẫn vào kết nối mới cùng tuple và để retransmit ACK cuối nếu cần. TIME_WAIT giữ state tạm thời; số lượng cao có thể phản ánh nhiều kết nối ngắn, nhưng không mặc định là leak cần tắt kernel safeguard.

TIME_WAIT giữ state để endpoint có thể ACK lại FIN bị lặp và tránh segment trễ của connection cũ bị nhầm vào connection mới. Thời gian lưu state do TCP stack quản lý; trên Linux, xem các connection hiện có bằng `ss -tan state time-wait`. `SO_REUSEADDR` có semantics khác nhau theo OS và không tự làm việc tái sử dụng cùng 4-tuple an toàn.

### Khi nào có thể mở lại cùng 4-tuple trước khi TIME_WAIT hết?

Một SYN mới có cùng 4-tuple với connection đang ở TIME_WAIT có thể là lần kết nối mới, nhưng cũng có thể chỉ là bản sao SYN cũ đến trễ. RFC 6191 (BCP 159) đưa ra cách phân biệt bằng sequence number và TCP timestamp. Gọi `S_old` là sequence number mà FIN cuối của incarnation cũ đã dùng theo chiều đang xét; đây không nhất thiết là giá trị trong trường Sequence Number của gói FIN. `TS_old` là timestamp cuối đã thấy ở chiều ấy.

| Incarnation cũ có timestamp? | Incarnation mới sẽ thương lượng timestamp? | Chấp nhận SYN mới khi… |
| --- | --- | --- |
| Có | Có | `TSval` mới lớn hơn `TS_old`; hoặc timestamp bằng nhau và ISN mới lớn hơn `S_old`. |
| Có | Không | ISN mới lớn hơn `S_old`. |
| Không | Có | Có thể chấp nhận SYN, vì incarnation mới có thể dùng timestamp để phân biệt các segment. |
| Không | Không | ISN mới lớn hơn `S_old`. |

Nếu điều kiện phù hợp không đạt, thuật toán khuyến nghị bỏ SYN mới và giữ incarnation cũ ở TIME_WAIT. Timestamp chỉ được xem là đã thương lượng nếu SYN đến có tùy chọn timestamp và SYN-ACK trả lời cũng sẽ có tùy chọn đó. Nếu SYN bị bỏ, bên mở mới có thể retransmit; điều này không đảm bảo lần tái sử dụng thành công ngay. Cách xử lý phụ thuộc TCP stack và cách nó tạo ISN/timestamp; RFC 9293 dẫn tới quy tắc timestamp này, còn RFC 6191 ghi thuật toán chi tiết. Đây là cơ chế có điều kiện để một stack chấp nhận incarnation mới sớm hơn, không phải lý do để bỏ qua TIME_WAIT hay cho rằng `SO_REUSEADDR` làm tuple an toàn.

### Quy tắc bind và tái dùng TIME_WAIT là hai việc riêng

| Cơ chế | Nó điều khiển điều gì? | Nó không có nghĩa là… |
| --- | --- | --- |
| `SO_REUSEADDR` | Một số quy tắc kiểm tra địa chỉ cục bộ khi `bind()`; trên Linux, cả socket trước lẫn socket mới đều phải đặt option. | Có thể dùng lại một 4-tuple đang được bảo vệ bởi TIME_WAIT. |
| `SO_REUSEPORT` | Một nhóm socket bind cùng local address/port theo điều kiện của hệ điều hành. | Bỏ qua mọi xung đột port hoặc thay thế xử lý state TCP cũ. |
| Linux `net.ipv4.tcp_tw_reuse` | Cho TCP xem xét tái dùng socket TIME_WAIT cho connection mới khi giao thức cho phép. | Mọi lần tái dùng tuple đều an toàn hoặc nên bật tùy tiện. |

Hai socket option đầu điều khiển bind; sysctl cuối điều khiển một chính sách TCP của Linux. [Tài liệu kernel Linux về IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html) hiện mô tả `tcp_tw_reuse` với giá trị `0` (tắt), `1` (bật toàn cục), `2` (chỉ loopback) và mặc định `2`. `tcp_tw_reuse_delay` mặc định là 1000 ms; ngưỡng dùng lại nằm trong `[N, N+1]` ms để không ngắn hơn giá trị N đã cấu hình. Không nên đặt N thấp hơn nhịp timestamp phía peer, vì PAWS dựa vào nhịp đó để xử lý segment cũ đúng cách. Đây là thông tin theo tài liệu kernel hiện hành, không phải mặc định cho mọi phiên bản hay mọi network namespace; tài liệu của kernel đang chạy mới là căn cứ. Kernel cũng khuyên không đổi các giá trị này nếu không có chuyên gia hướng dẫn. Xem [bài bind và backlog](../tcp-listen-backlog-accept-queue/) để theo các điều kiện bind, và [bài TIME_WAIT assassination](../tcp-fin-time-wait-and-reset/) để xem `tcp_rfc1337`, một sysctl giải quyết vấn đề khác.

### Đọc thí nghiệm bind và tái dùng địa chỉ trong sách

Trong thí nghiệm Chương 13, sau khi một connection cũ để lại endpoint ở TIME_WAIT, khởi động lại server không đặt `SO_REUSEADDR` làm `bind()` vào port nghe cũ thất bại. Đặt option trên socket server cho phép nó bind lại port đó, nhưng chưa có nghĩa client được phép chiếm lại source port của connection cũ. Ở thử nghiệm trên cùng máy, client vẫn gặp lỗi nếu không đặt option; khi cả hai socket dùng option, bản Linux trong sách chấp nhận lần mở lại cùng 4-tuple. Các lần thử giữa hai máy Linux/Windows trong sách cho kết quả khác nhau.

Điểm cần rút ra là phân biệt lỗi ở hai bước: `bind()` xin giữ địa chỉ/port cục bộ; `connect()` mới thử tạo connection tới peer. Qua được bước bind không chứng minh TCP sẽ chấp nhận tuple cũ trước khi TIME_WAIT hết. Kết quả cụ thể trong sách phụ thuộc phiên bản Linux/Windows và chương trình `sock` lúc đó; dùng chúng để hiểu ranh giới giữa bind và bảo vệ TCP, không dùng làm cam kết cho hệ điều hành hiện nay. Khi chẩn đoán thật, ghi lại địa chỉ nguồn/đích, port, state và lời gọi nào thất bại; chỉ thông báo “Address already in use” chưa nói được xung đột xảy ra ở tầng nào.

## Half-open và timeout

Một bên có thể nghĩ connection còn mở trong khi bên kia đã restart hoặc mất mạng. TCP phát hiện theo timeout/retransmit, keepalive hoặc application heartbeat; không có phát hiện tức thì mọi lần cáp rút. Deadline ứng dụng nên ngắn hơn giới hạn chờ vô ích.

Khi peer đã quên connection (ví dụ reboot), segment dữ liệu tiếp theo thường nhận RST vì không còn state phù hợp. RST tới một port không có listener cũng là cách TCP báo connection refused; nó khác UDP, nơi lỗi port thường được báo bằng ICMP. Reset spoof có thể làm gián đoạn kết nối nếu khớp tuple và vượt kiểm tra sequence/window, nên stack áp dụng kiểm tra chặt hơn; encryption ở TLS bảo vệ payload nhưng không tự ngăn mọi dạng DoS tầng TCP.

TIME-WAIT Assassination có thể xảy ra khi segment cũ khiến endpoint đang TIME_WAIT gửi ACK hiện tại tới peer đã xóa state; peer trả RST và endpoint có thể xóa TIME_WAIT trước hạn. [RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) bàn về cách giữ state trước reset này; xem [trace TIME_WAIT và RST](/vi/notes/network/tcp-fin-time-wait-and-reset/) để theo từng bước và các giới hạn của cách phòng vệ.

## Tấn công nhắm vào quản lý kết nối

SYN flood gửi nhiều yêu cầu bắt tay không hoàn tất để làm cạn state/queue dành cho SYN_RCVD. SYN cookies cho phép server trì hoãn cấp state cho tới khi client ACK được SYN-ACK; đây là biện pháp giảm áp lực, không ngăn mọi kiểu flood và có trade-off với một số option. Rate limiting, lọc nguồn giả mạo ở biên, capacity phù hợp và giám sát queue vẫn quan trọng.

Attacker cũng có thể giả segment SYN/RST/ACK để làm rối hoặc ngắt connection nếu đoán đúng 4-tuple và sequence/window hợp lệ. ISN khó đoán, kiểm tra RST chặt, TCP-AO trong môi trường hỗ trợ và lọc ICMP có xác thực ngữ cảnh giúp giảm rủi ro. TCP-AO cần shared key được quản lý ngoài cơ chế đó; TLS mã hóa/xác thực application stream nhưng không ngăn attacker làm cạn queue hoặc làm rớt đường truyền.

## Tóm tắt

- Handshake trao đổi ISN và thiết lập state/option.
- FIN đóng một hướng; TCP hỗ trợ half-close.
- RST reset đột ngột; timeout xử lý peer không phản hồi.
- TIME_WAIT bảo vệ tính đúng đắn của tuple/ACK, không nhất thiết là leak.
- Connection state sống ở hai endpoint và middlebox có thể hết hạn sớm.

## Thử đổi một điều kiện của handshake và TIME_WAIT

**1. ACK cuối của ví dụ bị mất, không có payload. Có nên thấy A và B cùng ở SYN_RCVD cho tới retry không?** Không. A đã nhận SYN-ACK hợp lệ nên ở ESTABLISHED; B chưa có bằng chứng SYN của mình được nhận nên ở SYN_RCVD. Retry SYN-ACK rồi ACK lại sửa sự lệch tạm thời đó.

**2. A gửi 40 byte dữ liệu ngay sau handshake. Byte tiếp theo A sẽ dùng là 1041 hay 1042?** Là 1041: SYN chiếm 1000, payload chiếm `[1001,1041)`, còn ACK thuần không chiếm thêm byte. FIN được gửi sau payload ấy sẽ dùng sequence 1041 và được ACK bằng 1042.

**3. A mở `A:50000→B:443`, B mở `B:50000→A:443`. Có một simultaneous-open connection không?** Không. Các cặp endpoint khác nhau nên đây là hai yêu cầu connection; mỗi phía cần listener phù hợp ở port 443. Đổi thứ tự SYN không hợp nhất hai 4-tuple.

**4. Incarnation cũ và mới đều thương lượng timestamp; `TS_old=500`, `S_old=8000`. SYN mới có `TSval=500`, `ISN=8100`. Endpoint đang ở TIME_WAIT có thể chấp nhận không?** Có, theo RFC 6191: timestamp bằng giá trị cũ nên thuật toán dùng điều kiện phụ, và `8100 > 8000`. Nếu `TSval=499`, điều kiện này không đạt dù ISN lớn hơn; SYN bị bỏ và state cũ tiếp tục ở TIME_WAIT.

**5. Chỉ tăng ISN theo đồng hồ có đủ để chống đoán sequence number không?** Không. Bộ đếm giúp số mới tiến theo thời gian, nhưng một kẻ ngoài đường truyền vẫn có thể suy đoán giá trị tiếp theo; thành phần giả ngẫu nhiên có khóa trong công thức hiện hành xử lý mục tiêu đó. Cả hai mục tiêu đều không thay thế xác thực mật mã.

**6. Máy vừa reboot trước khi MSL hết, đã mất TCB TIME_WAIT và muốn dùng lại cùng 4-tuple. Chỉ chọn ISN mới có bảo đảm segment cũ không bị nhận là dữ liệu mới không?** Không. Máy đã mất state và timer giữ lại thông tin cũ; nếu segment cũ còn trên mạng và sequence space mới chồng lấn, peer có thể nhầm hai incarnation. Quiet time là khoảng chờ phục hồi sau mất sequence state, không phải TIME_WAIT mới cho từng socket.

**7. Ứng dụng Linux đặt `SO_REUSEADDR` rồi muốn mở lại ngay một connection có cùng 4-tuple đang ở TIME_WAIT. Chỉ option đó có cho phép và bảo đảm an toàn không?** Không. `SO_REUSEADDR` nới một số quy tắc `bind()`, không tự vượt qua bảo vệ sequence space của TCP. `tcp_tw_reuse` là chính sách TCP riêng có điều kiện; phải đọc tài liệu của đúng kernel và không bật chỉ để né TIME_WAIT.

## Đọc tiếp

Khi segment mất hoặc đi trễ, TCP ước lượng RTT và retransmit theo timeout/SACK.
