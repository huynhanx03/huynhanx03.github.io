---
title: "Ước lượng RTT và tính retransmission timeout"
category: "Network"
tags: ["network", "tcp", "rto", "rtt"]
description: "Hiểu smoothed RTT, variation, timer backoff và vì sao timeout không thể chọn bằng một hằng số cho mọi đường."
sources:
  - title: "Computing TCP's Retransmission Timer (RFC 6298)"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Extensions for High Performance (RFC 7323)"
    url: "https://www.rfc-editor.org/rfc/rfc7323.html"
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "TCP DSACKs (RFC 3708)"
    url: "https://www.rfc-editor.org/rfc/rfc3708.html"
  - title: "The Eifel Detection Algorithm (RFC 3522)"
    url: "https://www.rfc-editor.org/rfc/rfc3522.html"
  - title: "Forward RTO-Recovery (F-RTO) (RFC 5682)"
    url: "https://www.rfc-editor.org/rfc/rfc5682.html"
  - title: "The Eifel Response Algorithm for TCP (RFC 4015)"
    url: "https://www.rfc-editor.org/rfc/rfc4015.html"
  - title: "Linux TCP RTT estimator (tcp_input.c)"
    url: "https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c"
  - title: "Linux TCP RTO calculation (include/net/tcp.h)"
    url: "https://github.com/torvalds/linux/blob/master/include/net/tcp.h"
updated: 2026-10-28
translationKey: "network/tcp-rtt-estimation-rto"
---

RTT thay đổi theo congestion, route, queue và tải endpoint. Nếu timeout quá ngắn, sender retransmit dữ liệu đã tới (spurious retransmission); nếu quá dài, loss phục hồi chậm. TCP dùng estimator thay vì một timeout cố định.

Bài này theo §§14.1–14.4 và các cơ chế phát hiện timeout giả trong §14.7 của *TCP/IP Illustrated, Volume 1, second edition* (trang in 647–667 và 677–682), rồi đối chiếu timer và timestamps với RFC bên dưới. Cần biết TCP đánh số byte và ACK báo byte kế tiếp còn thiếu; nếu chưa quen, đọc [sequence number và options](/vi/notes/network/tcp-sequence-numbers-and-options/) trước.

## Smoothed RTT và variation

Estimator trong [RFC 6298](https://www.rfc-editor.org/rfc/rfc6298.html) dùng `SRTT` để biểu diễn RTT đã làm mượt và `RTTVAR` để theo dõi mức dao động. Nó tính RTO bằng `SRTT + max(G, 4 × RTTVAR)`, trong đó `G` là độ hạt timer. Biên độ dự phòng tăng theo mức dao động của RTT, rồi RTO chịu các giới hạn phù hợp.

Với sample RTT đầu tiên `R`, TCP đặt `SRTT = R`, `RTTVAR = R/2`; các sample sau cập nhật hai EWMA với trọng số khác nhau. RFC khuyến nghị làm tròn RTO dưới một giây lên một giây. Mỗi implementation vẫn có thể áp dụng giới hạn phù hợp với timer và chính sách của nó.

Ước lượng RTT thường tính riêng cho từng kết nối. TCP theo dõi timer cho dữ liệu đang chờ ACK có tiêu thụ sequence number, gồm cả SYN/FIN; ACK thuần không tự tiêu thụ sequence space. Sample timestamp echo có thể giúp lấy mẫu thường xuyên hơn và phân biệt bản truyền lại, nhưng clock TCP phải tăng phù hợp; hai máy không cần đồng bộ giờ.

Sample mới có thể nhiễu; EWMA làm mượt nhưng phản ứng chậm với thay đổi đột ngột. Timer granularity và scheduling cũng tạo sai số.

## Tính một lần cập nhật, giữ đúng trạng thái cũ

Để tính lần lượt theo RFC 6298, dùng đơn vị ms, `G = 1 ms` và không làm tròn số trung gian. Hai mẫu đầu `100 ms` và `140 ms` đều đến từ dữ liệu chưa retransmit. `RTTVAR` là ước lượng độ lệch tuyệt đối đã làm mượt; nó không phải phương sai theo đơn vị ms².

| Mẫu RTT | SRTT trước cập nhật | RTTVAR mới | SRTT mới | RTO theo công thức | RTO sau biên dưới 1 s |
| --- | --- | --- | --- | --- | --- |
| Đầu tiên: 100 ms | Chưa có | 100/2 = 50 | 100 | 100 + 4×50 = 300 | 1000 ms |
| Tiếp theo: 140 ms | 100 | ¾×50 + ¼×\|100−140\| = 47,5 | ⅞×100 + ⅛×140 = 105 | 105 + 4×47,5 = 295 | 1000 ms |

Ở mẫu thứ hai, sai lệch được tính với **SRTT cũ bằng 100**, trước khi thay SRTT bằng 105. Nếu cập nhật SRTT trước rồi dùng 105 để tính sai lệch, ta đã thay thuật toán. RTO theo công thức giảm từ 300 xuống 295 ms dù RTT mới lớn hơn: mẫu mới vẫn nằm khá gần SRTT so với RTTVAR ban đầu vốn được khởi tạo lớn. Vì thế không thể suy “RTT tăng thì RTO của lần cập nhật ấy luôn tăng”. Biên dưới làm cả hai kết quả sử dụng thực tế trong ví dụ đều là một giây.

Nếu đường đi đổi đột ngột sang RTT 900 ms, giữ trạng thái vừa tính, ta có `RTTVAR = ¾×47,5 + ¼×|105−900| = 234,375 ms`, `SRTT = 204,375 ms`, nên RTO mới là `1141,875 ms`. Thành phần biến thiên phản ứng mạnh hơn SRTT vì trọng số mẫu mới là ¼ thay vì ⅛. Đổi lại, estimator cần giữ đủ lịch sử để không quên một đợt queue dài sau vài mẫu ngắn liên tiếp.

Đây là kết quả suy ra từ RFC và các giả định đã nêu, không phải số đo của một kernel cụ thể. [RFC 6298 §2](https://www.rfc-editor.org/rfc/rfc6298.html#section-2) quy định thứ tự cập nhật estimator và mức yêu cầu; các giá trị đo được có thể khác vì timer granularity, giới hạn cấu hình và chi tiết implementation.

## Linux giữ biên độ biến thiên theo một chặng dữ liệu

Công thức RFC ở trên là mô hình chuẩn để hiểu thuật toán. Mã nguồn Linux hiện hành có thêm trạng thái nhằm phản ứng với mẫu RTT thường xuyên và giữ lại đỉnh biến thiên trong một chặng gửi. Đây là chi tiết riêng của implementation, không phải công thức RFC mới.

Linux lưu `srtt_us` theo tỉ lệ 8, nên `srtt_us >> 3` là SRTT dùng trong công thức RTO. `mdev_us` và `mdev_max_us` dùng tỉ lệ 4: đặt `D = mdev_us / 4` để đọc độ lệch hiện tại theo đơn vị thời gian. `rttvar_us` cũng bằng bốn lần thành phần RTTVAR; vì vậy Linux cộng thẳng nó vào SRTT khi tính RTO, rồi đổi sang tick timer và giới hạn theo cấu hình.

Với mẫu hợp lệ `R`, gọi `e = R − SRTT_cũ`. Linux cập nhật `SRTT_mới = SRTT_cũ + e/8`. Độ lệch `D` thường tiến một phần tư về `|e|`: `D_mới = D + (|e|−D)/4`. Có một nhánh đặc biệt khi RTT giảm (`e < 0`) và độ lệch mới lớn hơn `D`: Linux chia phần hiệu chỉnh dương thêm cho 8, tương đương `D_mới = D + (|e|−D)/32`. Điều này làm biên độ tăng chậm hơn trong trường hợp đó; phép dịch bit trên số nguyên có thể cắt phần lẻ.

Linux còn giữ `mdev_max_us`, tức độ lệch lớn nhất quan sát được trong chặng sequence hiện tại. Nếu giá trị này tăng, `rttvar_us` tăng ngay để RTO không quên một spike vừa xảy ra. Khi ACK cộng dồn đi qua mốc `rtt_seq`, kernel khép chặng: nếu đỉnh mới thấp hơn `rttvar_us`, nó kéo `rttvar_us` về phía đỉnh một phần tư; sau đó đặt mốc sequence mới và khởi tạo đỉnh chặng tiếp theo từ `tcp_rto_min_us`. Đây là ranh giới theo tiến triển sequence, không phải một timer wall-clock độc lập.

### Một mẫu cho thấy vì sao Linux khác bảng RFC

Giả sử mẫu đầu là `100 ms`, `tcp_rto_min_us ≤ 200 ms`, chưa có giới hạn khác và bỏ qua làm tròn số nguyên.

| Mẫu | SRTT cũ | Sai lệch `e` | SRTT mới | `D` mới | `mdev_max` / `rttvar` trong chặng |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 ms, mẫu đầu | — | — | 100 ms | 50 ms | 200 ms / 200 ms |
| 140 ms | 100 ms | +40 ms | 105 ms | `50 + (40−50)/4 = 47,5 ms` | Đỉnh vẫn là 200 ms; `rttvar` vẫn 200 ms |

Mẫu thứ hai làm độ lệch hiện tại giảm còn `47,5 ms`, nhưng Linux chưa hạ `rttvar` ngay vì đỉnh `200 ms` vẫn thuộc chặng chưa khép. RTO trước chuyển đổi sang tick và giới hạn là `105 + 200 = 305 ms`. Bảng RFC theo từng mẫu cho `105 + 4×47,5 = 295 ms`. Hai kết quả khác nhau vì Linux giữ đỉnh theo chặng; không nên thay một bảng bằng bảng kia khi đang nói về implementation cụ thể.

Mã nguồn có thể đổi theo kernel release; xem [estimator trong `tcp_input.c`](https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c) và [helper RTO trong `include/net/tcp.h`](https://github.com/torvalds/linux/blob/master/include/net/tcp.h). Ví dụ là phép tính mô phỏng từ thuật toán, không phải kết quả chạy trên một kernel.

## Ambiguous ACK và Karn

Nếu sender retransmit segment, ACK nhận được có thể trả lời bản đầu hoặc bản retransmit. Không biết sample RTT nào đúng; Karn’s algorithm bỏ RTT sample mơ hồ trừ khi timestamp giúp phân biệt. Timeout liên tiếp thường exponential backoff để giảm tải trên đường đang lỗi.

Karn’s algorithm xử lý sự mơ hồ RTT bằng cách bỏ sample của dữ liệu đã retransmit nếu không thể biết ACK thuộc bản gửi nào. Sau mỗi RTO, [RFC 6298](https://www.rfc-editor.org/rfc/rfc6298.html) yêu cầu tăng gấp đôi RTO; khi có sample hợp lệ từ dữ liệu không retransmit, TCP cập nhật estimator và tính RTO từ `SRTT`/`RTTVAR`. Timeout cũng báo congestion control giảm nhịp gửi trong lúc đường truyền chưa tiến triển.

Một TCP connection thường chỉ cần một retransmission timer đang hoạt động cho dữ liệu chưa xác nhận; khi ACK tiến lên, timer được hủy/cập nhật cho phần dữ liệu còn lại. Đây là timer phục hồi cuối cùng khi không có đủ ACK để fast retransmit. Nó được thiết kế để không kích hoạt trong tình huống bình thường.

## Timer theo dõi tiến triển nào?

Phân biệt **độ dài RTO** với **thời điểm timer hết hạn**. Với cách quản lý được khuyến nghị trong [RFC 6298 §5](https://www.rfc-editor.org/rfc/rfc6298.html#section-5), gửi dữ liệu khi timer chưa chạy sẽ bật timer; ACK xác nhận dữ liệu mới sẽ khởi động lại timer nếu còn dữ liệu chưa được ACK. Khi đã ACK hết, tắt timer. Gửi thêm dữ liệu khi timer đang chạy không tự dời deadline; duplicate ACK không xác nhận byte mới cũng không tự dời deadline theo quy tắc này. Khi timer hết hạn, gửi lại segment sớm nhất còn chưa được ACK, tăng gấp đôi RTO rồi bật lại timer.

### Timeout trong handshake làm đổi RTO của data phase

Trước khi có RTT sample, thuật toán RFC khuyến nghị RTO ban đầu là một giây. Tuy nhiên, một giây có thể ngắn hơn RTT của một số đường đi. Vì thế [RFC 6298 §5.7](https://www.rfc-editor.org/rfc/rfc6298.html#section-5.7) có quy tắc chuyển pha: nếu timer hết hạn khi sender đang chờ ACK cho một SYN và implementation đang dùng RTO dưới ba giây, thì khi three-way handshake hoàn tất và bắt đầu gửi data, RTO phải được đặt lại thành ba giây.

Ví dụ, sender gửi SYN với RTO một giây. Không có ACK nên timer hết hạn và sender retransmit SYN; backoff làm RTO thành hai giây. Nếu handshake hoàn tất trước lần timeout kế tiếp, RTO được đặt thành ba giây lúc data phase bắt đầu. Quy tắc này **không** bắt sender chờ ba giây mới retransmit SYN: lần retry đầu vẫn theo timer đang chạy. Nếu RTO sau backoff đã từ ba giây trở lên, quy tắc không kéo nó giảm xuống ba giây. Tách hai pha như vậy giữ lần thử kết nối ban đầu nhanh, nhưng làm timeout dữ liệu sau một handshake đã bị trễ thận trọng hơn.

Giả sử connection đã mở, `RTO = 1 s`, không dùng timestamps, không có fast recovery hay probe khác. Sender gửi ba segment 1000 byte; ký hiệu `[a,b)` gồm byte a đến b−1. Mốc thời gian dưới đây là thời gian tại sender.

| Thời điểm | Sự kiện | Trạng thái sau sự kiện |
| --- | --- | --- |
| 0,00 s | Gửi A `[1001,2001)` | Timer bắt đầu; deadline 1,00 s |
| 0,20 s | Gửi B `[2001,3001)` | Timer đã chạy; deadline vẫn 1,00 s |
| 0,40 s | Gửi C `[3001,4001)` | Deadline vẫn 1,00 s |
| 0,60 s | Nhận ACK 2001 cho A | Còn B/C; restart timer tới 1,60 s, giả sử RTO sau cập nhật vẫn 1 s |
| 0,80 s | Nhận duplicate ACK 2001 do C tới trước B | Không xác nhận byte mới; deadline vẫn 1,60 s |
| 1,60 s | Timer hết hạn | Gửi lại B; RTO thành 2 s, deadline mới 3,60 s |
| 1,75 s | Nhận ACK 4001 | B lấp lỗ hổng, C đã được giữ lại; ACK hết dữ liệu nên tắt timer |

Ở 1,75 s, ta không lấy `1,75−1,60 = 0,15 s` làm RTT cho B: ACK có thể được tạo bởi bản B gốc chỉ đến muộn. Cũng không lấy `1,75−0,20 = 1,55 s` nếu chưa biết bản nào tạo ACK. Theo Karn, giữ mẫu này ngoài estimator khi không giải được sự mơ hồ. RTO đã backoff không lập tức trở về 1 s chỉ vì ACK đã đến; một mẫu hợp lệ mới có thể cho phép tính lại nó. Nếu B tiếp tục không được ACK, lần chờ tiếp theo là 2 s rồi 4 s, trong giới hạn và chính sách bỏ connection của stack.

Timeline cũng cho thấy RTO không phải deadline của ứng dụng. Timer có thể được restart khi một phần dữ liệu tiến triển, và connection có thể thử lại nhiều lần. Một request cần kết thúc trong hai giây vẫn phải có deadline ở tầng ứng dụng và cách xử lý kết quả chưa biết; giảm RTO không tạo ra cam kết ấy.

## Timestamp và hành vi RTT khi có reorder

TCP Timestamps mang TSval của sender và echo nó ở TSecr của peer. Sender lấy hiệu giữa clock cục bộ hiện tại với TSecr để có RTT sample; hai host không cần đồng bộ đồng hồ. Cùng option đó còn hỗ trợ PAWS, nhưng PAWS dùng thứ tự timestamp để kiểm tra segment cũ chứ không phải phép đo độ trễ. Cách option được thương lượng, quy tắc wrap và `TS.Recent` nằm ở [bài TCP options](/vi/notes/network/tcp-options-mss-window-scaling/).

Khi segment tới sai thứ tự, receiver thường ACK ngay để báo lỗ hổng. Timestamp echo thường gắn với segment gần nhất đã làm tiến ACK liên tục, không phải segment mới nhất bất kỳ vừa tới. Vì vậy RTT sample trong thời kỳ reorder/loss có thể lớn hơn và làm TCP bớt hung hăng retransmit; đây là trade-off giúp giảm retransmission giả.

### Delayed ACK làm mẫu RTT chứa cả thời gian chờ ACK

Giả sử timestamp clock của sender đếm ms; A `[1001,2001)` mang `TSval=100`, B `[2001,3001)` mang `TSval=110`, hai gói tới đúng thứ tự. Receiver trì hoãn ACK cho A, rồi khi B tới gửi `ACK=3001, TSecr=100`. Nếu ACK về khi clock sender bằng 160, mẫu RTT là `160−100 = 60 ms`, không phải 50 ms tính từ B. Việc echo timestamp của A giữ cả độ trễ do delayed ACK trong mẫu: đó cũng là thời gian sender cần chờ để thấy tiến triển.

Nếu B tới trước A trong khi receiver đang đợi byte 1001, B không thay timestamp echo bằng giá trị mới chỉ vì nó vừa tới. ACK cho lỗ hổng vẫn phản ánh trạng thái trước đó; khi A lấp lỗ hổng, ACK 3001 echo timestamp của A. Timestamp hỗ trợ RTTM nhưng không biến mọi echo thành sample hợp lệ: [RFC 7323 §4](https://www.rfc-editor.org/rfc/rfc7323.html#section-4) chỉ cho dùng TSecr để cập nhật RTT khi segment làm `SND.UNA` tiến lên, tức xác nhận dữ liệu mới. Vì vậy, window update không ACK thêm byte không phải RTT sample.

### Echo có timestamp chưa chắc là RTT sample hợp lệ

Một segment nhận được có thể mang `TSecr` dù nó không ACK thêm dữ liệu của sender. Trong luồng một chiều, nếu sender im lặng vì ứng dụng chưa có dữ liệu mà peer vẫn gửi segment, phép trừ clock có thể tính cả khoảng im lặng ấy thành RTT. Quy tắc chỉ cập nhật estimator khi `SND.UNA` tiến ngăn loại sample sai này. Khi đủ điều kiện, sender tính hiệu clock của chính mình với TSecr; không cần biết đồng hồ peer đang là mấy giờ.

Timestamps có thể tạo nhiều RTT sample trong một RTT. Nhưng trọng số `alpha` và `beta` của estimator RFC 6298 được chọn với giả định tối đa một sample mỗi RTT. [RFC 7323 §4.2](https://www.rfc-editor.org/rfc/rfc7323.html#section-4.2) vì vậy khuyên implementation giữ đúng tinh thần lịch sử quan sát của RFC 6298; thêm sample cho mỗi packet không tự làm RTO chính xác hơn và có thể khiến estimator quên lịch sử đường truyền quá nhanh. RTTM là cách quan sát RTT; RFC 6298 vẫn quyết định cách cập nhật SRTT/RTTVAR, tính RTO và xử lý backoff.

## Khi RTO quá sớm: phát hiện và phản ứng

RTO hết hạn chỉ cho biết sender chưa nhận được ACK tiến triển trước deadline. Nó không chứng minh packet đã mất: ACK có thể bị trễ hoặc mất, queue có thể đột ngột dài ra, hoặc packet gốc đang bị reorder. Sender vẫn retransmit để tránh chờ vô hạn, nhưng có thể gửi dữ liệu trùng và thực hiện congestion response như thể vừa phát hiện loss.

Ba cách phát hiện dưới đây dựa vào bằng chứng khác nhau:

| Cơ chế | Bằng chứng | Phát hiện được gì? | Đổi lại |
| --- | --- | --- | --- |
| Duplicate SACK (DSACK) | Receiver báo lại một byte range đã nhận trùng trong SACK | Sender biết có bản sao của range đó tới receiver; có thể phát hiện retransmission không cần thiết sau khi DSACK quay về | Phát hiện thường đến muộn; cần SACK/DSACK hai đầu hỗ trợ và ACK mang DSACK phải tới sender |
| Eifel detection | Sau retransmit, sender so timestamp được echo trong ACK đầu tiên chấp nhận được với TSval đã ghi của bản retransmit | TSecr cũ hơn TSval đó cho thấy ACK được tạo bởi bản gửi gốc; timeout hoặc fast retransmit có thể đã bị kích hoạt nhầm | Cần thương lượng TCP Timestamps; đây là phát hiện sớm, không tự động khôi phục congestion state |
| F-RTO | Sau một RTO, sender quan sát ACK tiến triển và thử gửi dữ liệu mới chưa gửi trước đó | Nếu ACK thứ hai xác nhận dữ liệu không bị retransmit vì RTO, timeout có thể là giả; duplicate ACK không đủ bằng chứng để kết luận như vậy | Không cần TCP option nhưng chỉ xử lý timeout do RTO; cần có dữ liệu mới và cửa sổ cho phép gửi |

DSACK có ích khi bản gốc và bản retransmit đều tới nơi: receiver nhận ra dữ liệu lặp rồi báo range đó. Sender chỉ biết sau vòng ACK, vì vậy có thể đã gửi thêm dữ liệu hoặc giảm congestion window. Eifel có thể báo sớm hơn: RFC 3522 so sánh timestamp của bản retransmit đã lưu với TSecr trong ACK chấp nhận đầu tiên cho dữ liệu ấy. ACK echo timestamp cũ hơn cho thấy bản gốc đã tạo ACK. ACK đơn lẻ bị mất không nhất thiết làm mất bằng chứng, vì ACK tiến triển tiếp theo vẫn có thể echo timestamp cũ. Nếu nhiều ACK cùng mất, DSACK và Eifel có thể giúp phân biệt tình huống mà chỉ một thuật toán khó kết luận.

F-RTO là phép thử phía sender không cần option. Sau khi gửi lại byte đầu tiên chưa được ACK vì RTO, sender chỉ gửi dữ liệu mới chưa gửi nếu ACK đầu tiên tiến cửa sổ và còn chỗ gửi. Sau đó nó quan sát ACK kế tiếp: nếu ACK này tiến tới dữ liệu không bị retransmit do timeout, sender có bằng chứng timeout là giả; nếu một trong hai ACK là duplicate, chưa đủ bằng chứng và sender tiếp tục recovery thông thường. Đây là mô hình giải thích của thuật toán; phiên bản SACK-aware, trường hợp bị giới hạn bởi cửa sổ và các trạng thái recovery có quy tắc riêng trong [RFC 5682](https://www.rfc-editor.org/rfc/rfc5682.html#section-3). F-RTO không phát hiện spurious fast retransmit.

**Phát hiện** không đồng nghĩa với **phản ứng**. RFC 4015 tách Eifel Response khỏi detector nên response có thể nhận kết quả từ detector phù hợp. Khi timeout bắt đầu, thuật toán lưu `SRTT_prev = SRTT + 2G` và `RTTVAR_prev = RTTVAR`. Sau đó, nếu phát hiện timeout giả, nó có thể bỏ go-back-N không cần thiết khi phát hiện sớm và khôi phục congestion state một cách có giới hạn để tránh burst; nếu ACK đồng thời báo congestion bằng ECN, không đảo ngược phản ứng congestion. Với mẫu đầu tiên `m` lấy từ dữ liệu mới vốn chưa gửi lúc timeout xảy ra, estimator được điều chỉnh theo `SRTT = max(SRTT_prev, m)` và `RTTVAR = max(RTTVAR_prev, m/2)`, rồi tính lại RTO và áp dụng bounds. Cách giữ giá trị lớn hơn giúp tránh lập tức thu nhỏ timeout sau một đợt delay spike. Phản ứng được chuẩn hóa cho recovery do timeout; RFC 4015 không quy định response tương ứng cho spurious fast retransmit. Cả detection lẫn response phụ thuộc hỗ trợ của TCP stack, không phải hành vi được mọi kết nối bảo đảm.

## Fast recovery khác RTO

Duplicate ACK/SACK có thể chỉ loss khi vẫn có packet đi qua, giúp fast retransmit. RTO xảy ra khi thiếu tín hiệu ACK đủ lâu và thường làm giảm tốc độ mạnh hơn. Reordering hoặc delayed ACK có thể ảnh hưởng trigger.

## Tóm tắt

- RTO dựa trên smoothed RTT và variation, kèm bound.
- Retransmitted segment làm sample RTT mơ hồ.
- Karn tránh sample sai; timeout lặp backoff để giảm tải.
- Fast retransmit dựa feedback ACK; RTO là timer fallback.
- RTT/latency thay đổi theo queue, route và endpoint.
- Linux lưu estimator theo fixed-point, giữ đỉnh deviation theo chặng sequence và có nhánh gain riêng; không đồng nhất chi tiết đó với bảng RFC.

## Thử đổi điều kiện

**1. Không còn ACK nào sau 0,80 s.** Trong timeline, lần retransmit B kế tiếp xảy ra ở 3,60 hay 2,60 s? Giải thích từ trạng thái timer.

**2. Queue vừa được giải phóng.** Sender có SRTT 300 ms, RTTVAR 20 ms, rồi lấy mẫu hợp lệ 100 ms. Bỏ biên dưới để nhìn rõ công thức: RTO tăng hay giảm?

**3. Chỉ thấy ACK 4001 ở một capture.** Có thể kết luận B đã mất rồi được bản retransmit cứu không?

**4. SRTT cũ là 100 ms, `D = mdev_us/4` là 20 ms và mẫu hợp lệ mới là 40 ms. Bỏ làm tròn số nguyên, tính SRTT và `D` theo nhánh đặc biệt của Linux. Vì sao kết quả khác EWMA độ lệch thông thường?**

**Giải thích:**

1. 3,60 s. Ở 1,60 s đã retransmit và tăng độ dài RTO từ 1 lên 2 s; deadline mới bằng `1,60+2`. Không tính từ thời điểm gửi B ban đầu. Nếu ACK hết dữ liệu đến trước deadline này thì timer bị tắt.
2. `RTTVAR = ¾×20 + ¼×|300−100| = 65 ms`, `SRTT = ⅞×300 + ⅛×100 = 275 ms`; RTO tăng từ `300+4×20 = 380` lên `275+4×65 = 535 ms`. RTT giảm nhưng độ lệch lớn làm khoảng dự phòng rộng hơn. Nếu áp dụng biên dưới 1 s thì cả hai RTO đều thành 1 s. Đây là hệ quả của estimator có thành phần biến thiên; không thể suy ra một timeout phù hợp cho mọi đường truyền chỉ từ RTT trung bình.
3. Chưa. B gốc có thể chỉ đến muộn, hoặc ACK trước đó bị mất. Cần thêm bằng chứng ở hai đầu và thông tin timestamps/DSACK khi có. ACK chỉ chứng minh receiver đã xác nhận prefix byte ấy ở tầng TCP, không chứng minh ứng dụng đã xử lý request. Nếu timestamps không được thương lượng, Eifel không dùng được; F-RTO vẫn có thể phát hiện một số spurious RTO vì nó không cần TCP option.
4. `e = 40−100 = −60 ms`; SRTT mới là `100−60/8 = 92,5 ms`. `|e|−D = 60−20 = 40 ms` dương, nên nhánh Linux chia phần hiệu chỉnh thêm cho 8: `D_mới = 20+40/32 = 21,25 ms`. EWMA thông thường cho `20+40/4 = 30 ms`. Linux giới hạn tốc độ tăng deviation trong nhánh RTT giảm để không làm RTO phình nhanh chỉ vì một mẫu RTT thấp đột ngột.

## Đọc tiếp

SACK và duplicate SACK giúp xử lý reordering, loss và retransmission thừa.
