---
title: "TCP retransmission, RTO và SACK"
category: "Network"
tags: ["network", "tcp", "retransmission", "sack"]
description: "Giải thích RTT estimator, timeout, fast retransmit, duplicate ACK và selective acknowledgment."
sources:
  - title: "Computing TCP's Retransmission Timer"
    url: "https://www.rfc-editor.org/rfc/rfc6298.html"
  - title: "TCP Selective Acknowledgment Options"
    url: "https://www.rfc-editor.org/rfc/rfc2018.html"
  - title: "An Extension to the Selective Acknowledgment (SACK) Option for TCP"
    url: "https://www.rfc-editor.org/rfc/rfc2883.html"
  - title: "The Eifel Detection Algorithm for TCP"
    url: "https://www.rfc-editor.org/rfc/rfc3522.html"
  - title: "Forward RTO-Recovery (F-RTO)"
    url: "https://www.rfc-editor.org/rfc/rfc5682.html"
  - title: "Using TCP DSACKs to Detect Spurious Retransmissions (RFC 3708)"
    url: "https://www.rfc-editor.org/rfc/rfc3708.html"
  - title: "The Eifel Response Algorithm for TCP (RFC 4015)"
    url: "https://www.rfc-editor.org/rfc/rfc4015.html"
  - title: "TCP NewReno Modification to TCP's Fast Recovery Algorithm"
    url: "https://www.rfc-editor.org/rfc/rfc6582.html"
  - title: "Improving TCP's Robustness to Blind In-Window Attacks (RFC 5961)"
    url: "https://www.rfc-editor.org/rfc/rfc5961.html"
  - title: "Low-Rate TCP-Targeted Denial of Service Attacks (The Shrew Attack)"
    url: "https://doi.org/10.1145/863955.863966"
  - title: "Conservative SACK Loss Recovery (RFC 6675)"
    url: "https://www.rfc-editor.org/rfc/rfc6675.html"
  - title: "RACK-TLP Loss Detection (RFC 8985)"
    url: "https://www.rfc-editor.org/rfc/rfc8985.html"
  - title: "ip-tcp_metrics(8), iproute2"
    url: "https://man7.org/linux/man-pages/man8/ip-tcp_metrics.8.html"
updated: 2026-10-29
translationKey: "network/tcp-retransmission-rto-sack"
---

Packet có thể mất, bị duplicate hoặc tới sai thứ tự. TCP phải quyết định khi nào retransmit để vừa phục hồi loss vừa tránh gửi lại quá sớm. Quyết định đó dựa trên RTT quan sát và phản hồi ACK.

Bài này theo §14.2 và §§14.5–14.11 của *TCP/IP Illustrated, Volume 1, second edition*, rồi đối chiếu loss recovery với RFC hiện hành. Ta đi từ ACK tích lũy và SACK tới reorder, duplicate, metrics theo đích, repacketization và tấn công vào timer. Các ví dụ dùng byte range cụ thể để thấy sender suy ra lỗ hổng từ feedback chứ không nhìn thấy packet đã mất trực tiếp. Cần biết [TCP cung cấp byte stream](/vi/notes/network/tcp-service-byte-stream/); phần tính estimator chi tiết nằm ở [ước lượng RTT và RTO](/vi/notes/network/tcp-rtt-estimation-rto/).

## RTT và retransmission timeout

Sender đo round-trip time (RTT) cho dữ liệu được ACK. Sau mẫu đầu tiên `R`, thuật toán khuyến nghị trong RFC 6298 đặt `SRTT = R`, `RTTVAR = R/2`, rồi tính `RTO = SRTT + max(G, 4 × RTTVAR)`; `G` là độ phân giải đồng hồ. Ví dụ, `R = 100 ms` cho kết quả công thức `300 ms`, nhưng RFC khuyến nghị làm tròn RTO lên ít nhất `1 s` để tránh retransmit quá sớm. Các stack có thể có thuật toán bổ sung hoặc cách triển khai khác.

Với mẫu tiếp theo `R′`, `RTTVAR` được cập nhật từ độ lệch giữa mẫu mới và `SRTT` cũ, rồi `SRTT` được làm mượt theo mẫu mới. Khi timeout lặp lại, sender tăng gấp đôi RTO (backoff), thường tới một mức trần. Vì vậy RTO phản ánh cả độ trễ lẫn độ dao động của đường truyền, chứ không phải một hằng số toàn cục.

Karn’s algorithm tránh dùng RTT sample mơ hồ từ segment đã retransmit, vì ACK không cho biết bản gửi nào tới. TCP timestamps giúp một số phép đo/phân biệt tốt hơn theo implementation.

## Timeout và fast retransmit

Nếu không có ACK tới khi RTO hết, sender retransmit và thường giảm tốc độ. Nếu receiver nhận bytes sau một khoảng trống, nó có thể gửi duplicate ACK báo sequence tiếp theo còn thiếu. Nhiều duplicate ACK liên tiếp có thể kích hoạt fast retransmit trước timeout.

Duplicate ACK phải được đọc trong ngữ cảnh: ACK có cùng số nhưng đổi receive window là window update, không nhất thiết là tín hiệu loss. Receiver thường ACK ngay khi nhận segment ngoài thứ tự; sender đợi một ngưỡng duplicate ACK trước khi suy ra có lỗ hổng, vì reorder cũng tạo duplicate ACK. RFC 5681 mô tả fast retransmit khi có ba duplicate ACK; TCP stack có thể điều chỉnh trigger theo cơ chế recovery đang dùng. Fast retransmit thường đi cùng congestion response; quyết định gói nào gửi lại và gửi thêm dữ liệu thuộc thuật toán recovery/congestion control.

Trong NewReno (biến thể TCP recovery không cần SACK), một partial ACK trong lúc recovery cho biết lỗ hổng kế tiếp vẫn còn; sender có thể retransmit segment thiếu tiếp theo mà chưa thoát recovery. Không phải mọi TCP variant đều xử lý partial ACK giống nhau. RTO hết hạn thường nghiêm trọng hơn duplicate ACK vì sender không còn nhận được dấu hiệu tiến triển.

Reordering có thể trông giống loss, dẫn tới retransmit thừa. Duplicate SACK (DSACK) và thuật toán undo có thể giúp phát hiện một số spurious retransmission, nhưng hoạt động tùy stack.

## SACK

ACK cumulative nói tới byte liên tục tiếp theo mà receiver cần. Selective Acknowledgment cho biết các block khác đã nhận, giúp sender chỉ retransmit khoảng thiếu thay vì gửi lại mọi thứ sau cumulative ACK. SACK option được thương lượng khi mở connection.

Receiver thường đặt block mới nhất vừa nhận vào đầu SACK list rồi lặp lại một số block cũ để thông tin còn hữu ích nếu ACK trước bị mất. Sender cần tự duy trì map các byte đã được SACK và thực hiện selective repeat; việc chỉ nhận SACK option không tự đảm bảo recovery hiệu quả. SACK block mang tính advisory: receiver có thể renege dữ liệu out-of-order, vì vậy sender không giải phóng retransmission buffer chỉ dựa vào SACK; cumulative ACK phải tiến qua byte đó. Sau RTO, sender thận trọng và có thể bỏ hiểu biết SACK trước đó cho tới khi receiver báo lại.

DSACK mở rộng SACK để báo một dải byte đã nhận trùng, kể cả khi nó nằm dưới cumulative ACK. Sender có thể dùng DSACK để suy ra duplicate packet, reorder hoặc retransmission không cần thiết; thông tin DSACK chỉ xuất hiện trong một ACK nên có thể mất.

## Theo dõi hai lỗ hổng bằng byte range

Giả sử hai đầu đã trao đổi SACK-Permitted trong SYN, receiver có đủ buffer, cửa sổ không đổi và không mất ACK. Sender gửi tám segment 1000 byte, từ A `[1001,2001)` đến H `[8001,9001)`. Ký hiệu `[a,b)` gồm a nhưng không gồm b. B và D bị mất; các segment còn lại đến đúng thứ tự. Receiver ACK ngay từng lần nhận dữ liệu ngoài thứ tự để báo lỗ hổng.

| Receiver vừa nhận | Cumulative ACK | SACK blocks, block mới nhất đứng đầu | Điều sender biết sau khi nhận ACK |
| --- | --- | --- | --- |
| A `[1001,2001)` | 2001 | Không có | Prefix đến byte 2000 đã liên tục |
| C `[3001,4001)` | 2001 | `[3001,4001)` | B còn thiếu; C đã được giữ lại |
| E `[5001,6001)` | 2001 | `[5001,6001)`, `[3001,4001)` | Có hai lỗ hổng trước dữ liệu đã nhận: B và D |
| F `[6001,7001)` | 2001 | `[5001,7001)`, `[3001,4001)` | E/F gộp thành một block liên tục |
| G rồi H | 2001 | `[5001,9001)`, `[3001,4001)` | Dữ liệu sau cả hai lỗ hổng tiếp tục tới |
| B retransmit `[2001,3001)` | 4001 | `[5001,9001)` | Prefix đã qua C; D vẫn thiếu |
| D retransmit `[4001,5001)` | 9001 | Không cần block ngoài thứ tự | Toàn bộ prefix đến 9000 đã liên tục |

Sau C, số ACK vẫn là 2001: receiver chưa thể giao một byte stream liên tục qua B cho ứng dụng, dù đã giữ C. Sau F, SACK block `[5001,7001)` là 2000 byte gồm E và F; nó không có nghĩa 7001 cũng được nhận. Sender tích lũy các range trong một **scoreboard** để nhớ phần đã SACK và phần còn thiếu, thay vì chỉ xem SACK cuối cùng như toàn bộ trạng thái receiver.

Không đồng nhất “nhìn thấy hai lỗ hổng” với “được gửi lại cả hai ngay sau ACK của E”. Sender còn cần tiêu chí suy ra loss và quyền gửi theo congestion window. Với ngưỡng ba của phương pháp SACK bảo thủ trong [RFC 6675](https://www.rfc-editor.org/rfc/rfc6675.html#section-4), lượng dữ liệu đã SACK phía trên D sau E/F mới bằng 2000 byte; sau G nó là 3000 byte, vượt `(3−1)×1000`. Lúc đó D đáp ứng tiêu chí suy loss theo số byte của phương pháp này, ngay cả trước khi ACK của bản B retransmit về. Điều này giải thích khả năng sửa nhiều lỗ hổng trong cùng một RTT; không bảo đảm mọi trace phải có cùng lịch gửi.

Nếu tắt SACK và dùng NewReno, duplicate ACK chỉ giữ ACK 2001 nên không mô tả được D ngay từ đầu. Sau khi B tới, ACK 4001 là **partial ACK** so với recovery point 9001 (byte kế tiếp sau dữ liệu đã gửi lúc bắt đầu recovery). NewReno giữ trạng thái recovery và gửi lại D, rồi ACK 9001 mới phủ recovery point. Do phải chờ phản hồi của lần sửa B để học lỗ hổng kế tiếp, tình huống này tốn thêm một vòng phản hồi so với sender có đủ SACK evidence và quyền gửi cả hai lần sửa sớm.

### Điều thay đổi nếu một ACK bị mất?

Giả sử ACK báo `[3001,4001)` sau C bị mất. ACK sau E vẫn nhắc lại block C bên cạnh block E, nên sender có thể học lại phần đã nhận. ACK thuần không có cơ chế retransmit riêng; sự lặp thông tin này tạo độ bền cho feedback. Nhưng option space hữu hạn: SACK dùng `2 + 8×n` byte cho n block, tối đa bốn block trong 40 byte TCP options; với timestamp và padding thường còn chỗ cho ba. Không thấy một block trong ACK mới không chứng minh receiver đã bỏ block ấy.

Dù đã SACK C/E/F/G/H, sender vẫn phải giữ dữ liệu đó cho tới cumulative ACK phủ qua. Nếu receiver thiếu bộ nhớ và renege dữ liệu ngoài thứ tự, sender còn bản sao để phục hồi. SACK giúp chọn dữ liệu nên tránh gửi lại; cumulative ACK mới cho phép giải phóng phần retransmission buffer tương ứng. Cái giá là buffer và scoreboard ở sender, buffer ngoài thứ tự ở receiver, và bytes option trên đường truyền.

## Sender chọn gói kế tiếp ra sao?

Scoreboard trả lời “receiver đã báo nhận những byte nào?”, nhưng sender còn phải trả lời hai câu khác: “byte nào đủ bằng chứng là mất?” và “còn chỗ nào trong congestion window để gửi?”. [RFC 6675 §4](https://www.rfc-editor.org/rfc/rfc6675.html#section-4) mô tả một cách bảo thủ để nối ba bước ấy. Đây là một thuật toán recovery cụ thể; các TCP stack có thể dùng thuật toán khác hoặc kết hợp với bộ phát hiện loss khác.

### Trạng thái sender cần theo dõi

| Trạng thái | Ý nghĩa trong recovery |
| --- | --- |
| `HighACK` | Byte cao nhất đã được cumulative ACK xác nhận; phần kế tiếp chưa được ACK liên tục nằm sau điểm này. |
| `HighData` | Byte sequence cao nhất sender đã truyền tới. |
| `HighRxt` | Điểm cao nhất sender đã retransmit trong lượt recovery hiện tại. |
| `RecoveryPoint` | Ranh giới dữ liệu đã gửi khi bước vào recovery; cumulative ACK vượt điểm này thì lượt recovery kết thúc. |
| `Pipe` | Ước lượng số byte còn đang truyền trên đường mạng, kể cả bản retransmit được thuật toán tính là đang trên đường. Đây là ước lượng, không phải bộ đếm packet thật trong router. |
| `RescueRxt` | Ghi nhớ lần retransmit “cứu” cuối flight, để không gửi lặp quá một segment cứu hộ trong cùng lượt recovery. |

Khi ACK tới, `Update` gộp cả cumulative ACK lẫn các SACK block vào scoreboard. Sender giữ payload đã SACK trong retransmission buffer cho đến khi cumulative ACK đi qua byte đó, vì receiver có thể reneging. Sau đó, hàm `IsLost(x)` xem byte `x` là mất nếu phía trên nó có ít nhất `DupThresh` dải SACK rời nhau, hoặc có hơn `(DupThresh − 1) × SMSS` byte đã SACK. Với `DupThresh = 3` và `SMSS = 1000`, điều kiện theo lượng byte là **hơn** 2000 byte, không phải đúng 2000. Cách đánh dấu byte và tính scoreboard được mô tả ở [RFC 6675 §§3–4](https://www.rfc-editor.org/rfc/rfc6675.html#section-3).

`SetPipe` đi từ `HighACK` tới `HighData` và ước lượng byte còn trong flight: byte chưa SACK mà chưa được kết luận là mất vẫn được tính; nếu byte nằm ở hoặc dưới `HighRxt`, quy tắc còn cộng thêm phần retransmission. Ví dụ, A `[1001,2001)` chưa SACK và chưa đủ `IsLost`, nhưng có dữ liệu phía sau đã SACK. Nếu `NextSeg` retransmit A theo quy tắc dự phòng số 3 rồi cập nhật `HighRxt`, lần `SetPipe` sau tính 1000 byte của bản gốc (vẫn chưa kết luận mất) cộng 1000 byte của bản retransmit, tổng cộng 2000. `Pipe` có thể lớn hơn hoặc nhỏ hơn số byte thực sự còn trên mạng; nó là công cụ giữ nhịp gửi thận trọng khi ACK/SACK đến trễ.

### `NextSeg` ưu tiên dữ liệu nào?

Khi còn chỗ, `NextSeg` tìm tối đa một segment có kích thước tới `SMSS`, theo thứ tự ưu tiên này:

| Thứ tự | Dữ liệu được chọn | Vì sao |
| ---: | --- | --- |
| 1 | Lỗ hổng nhỏ nhất đã đủ tiêu chí `IsLost`, chưa retransmit, và nằm trước vùng SACK mới nhất. | Bằng chứng loss mạnh nhất; gửi lại trước. |
| 2 | Dữ liệu mới chưa gửi, nếu receiver window cho phép. | Không để connection đứng yên khi vẫn còn dữ liệu mới và chưa có lỗ hổng chắc chắn hơn cần sửa. |
| 3 | Lỗ hổng chưa SACK nằm trước dữ liệu SACK mới nhất nhưng chưa đủ ngưỡng `IsLost`. | Có thể duy trì ACK clock, nhưng độ chắc chắn thấp hơn; một bản gốc còn đang bị reorder có thể tạo bản trùng. |
| 4 | Một segment rescue chứa byte chưa SACK cao nhất còn outstanding, tối đa một lần cho mỗi lượt recovery. | Giúp giữ ACK clock khi mất dữ liệu ở cuối flight; không được coi là bằng chứng rằng segment ấy chắc chắn mất. |

Nếu không có mục nào áp dụng, `NextSeg` báo không có gì để gửi. Quy tắc này giải thích vì sao sender không đơn giản gửi lại mọi SACK hole ngay khi thấy chúng: nó sắp xếp theo độ tin cậy, có thể gửi dữ liệu mới, rồi mới dùng retransmission “last resort”. Cả retransmission lẫn dữ liệu mới vẫn phải nằm trong receive window và ngân sách `cwnd - Pipe`.

### Một vòng recovery

1. Sender vào recovery khi đủ duplicate ACK theo ngưỡng, hoặc khi SACK scoreboard đã đủ bằng chứng rằng byte kế tiếp sau `HighACK` mất.
2. Sender lưu `RecoveryPoint`, giảm cửa sổ theo congestion-control rule đang áp dụng, rồi retransmit lỗ hổng đầu tiên.
3. Sender chạy `SetPipe`. Với mỗi ACK tiếp theo chưa phủ qua `RecoveryPoint`, nó cập nhật scoreboard, tính lại `Pipe`, rồi gọi `NextSeg` khi còn ít nhất một `SMSS` chỗ trống trong `cwnd - Pipe`.
4. Mỗi segment đã gửi làm thay đổi trạng thái: retransmit cập nhật `HighRxt`; dữ liệu mới cập nhật `HighData`; cả hai làm `Pipe` tăng theo số byte được gửi. Vòng lặp dừng khi hết chỗ hoặc `NextSeg` không tìm thấy dữ liệu.
5. Khi cumulative ACK đi qua `RecoveryPoint`, sender rời recovery. Thông tin scoreboard phía sau ACK mới vẫn có thể cần giữ lại cho dữ liệu còn outstanding.

Trong trace A–H phía trên, sau khi G tới thì D đã vượt ngưỡng byte loss: `[5001,8001)` chứa 3000 byte, lớn hơn 2000. Nếu sender còn chỗ theo `cwnd - Pipe`, `NextSeg` có thể chọn D trước dữ liệu mới. Nếu cửa sổ không còn chỗ, sender phải chờ ACK/SACK làm `Pipe` giảm; “biết D mất” không tự tạo thêm quyền gửi. Đây là ranh giới giữa **phát hiện loss** và **kiểm soát tốc độ**.

### RTO làm thay đổi cách dùng SACK

Timeout có thể báo receiver đã bỏ dữ liệu đã SACK để giải phóng bộ nhớ. Theo đường xử lý RFC 6675 mô tả, sender không dùng SACK cũ để quyết định sau RTO phải retransmit byte nào; nó retransmit dữ liệu cần thiết rồi có thể tận dụng SACK mới nhận được. Nếu RTO xảy ra giữa một lượt recovery, sender lưu lại `RecoveryPoint` mới và không khởi động một lượt recovery khác trước khi ACK catch up tới ranh giới ấy. RFC này không định nghĩa `NextSeg` cho recovery sau RTO.

RFC 6675 §§5.1 và 6 cũng nêu tương tác timer: cách chuẩn trong RFC 6298 khởi động lại RTO khi cumulative ACK tiến; một implementation có thể chọn biến thể thận trọng hơn, re-arm timer mỗi lần retransmit trong recovery. Lựa chọn đó có thể tránh timeout/retransmit thừa khi recovery nhiều lỗ hổng kéo dài, nhưng không phải cùng một quy tắc bắt buộc cho mọi stack.

## Loss detection và phục hồi hiện nay

Chỉ nhìn ACK number không đủ để quyết định một ACK có mang feedback về dữ liệu ngoài thứ tự hay không. [RFC 6675 §2](https://www.rfc-editor.org/rfc/rfc6675.html#section-2) cho phép ACK chứa byte mới chưa từng được ACK/SACK đóng góp feedback, kể cả khi ACK đồng thời đổi window hoặc làm cumulative ACK tiến lên. Một window update thuần không mang byte SACK mới là trường hợp khác. Khi đọc capture, cần xem cả cumulative ACK, SACK blocks và trạng thái sender thay vì chỉ đếm các dòng có cùng ACK number.

TCP stack có thể dùng RACK-TLP theo [RFC 8985](https://www.rfc-editor.org/rfc/rfc8985.html#section-3). Đây là một loss detector dựa trên thời gian và ACK, còn TLP là cách chủ động xin thêm ACK feedback khi flight có thể mất dữ liệu ở cuối. Để theo RFC này, sender cần SACK và lưu thời điểm gửi gần nhất cho từng segment; độ phân giải đồng hồ phải nhỏ hơn một phần tư RTT nhỏ nhất của connection. Thời điểm đó là state nội bộ sender, không phải giá trị của TCP Timestamps option trên wire.

### RACK suy luận loss từ thời điểm gửi

Mỗi lần gửi mới hoặc retransmit, sender ghi `xmit_ts` cho range tương ứng. Khi ACK/SACK báo một segment được nhận, sender tìm segment được giao gần đây nhất theo thứ tự truyền; nếu nhiều lần gửi có timestamp bằng nhau, RFC dùng thêm sequence space để phân định. Nếu segment được giao đã gửi sau một segment chưa được giao, segment cũ có thể đã mất hoặc chỉ bị reorder. Vì vậy RACK không kết luận chỉ từ thứ tự: nó còn đợi **reordering window** để packet tới trễ có cơ hội bắt kịp. Các segment trong cùng một TCP Segmentation Offload aggregate có thể dùng chung timestamp; khi ấy RACK có thể đánh dấu cả aggregate mất.

Quy tắc dễ nhớ là: **phải có bằng chứng rằng dữ liệu gửi sau đã tới, rồi mới bắt đầu tính xem range cũ đã chờ đủ lâu chưa**. RFC diễn đạt điều kiện bằng thời điểm gửi, RTT gần nhất và khoảng reorder:

```text
segment được gửi sau đã được giao
và
thời gian gửi segment cũ + RTT gần nhất + reo_wnd ≤ thời điểm hiện tại
```

`reo_wnd` là ngân sách chờ reorder. Khi chưa từng quan sát reorder, RFC cho phép cửa sổ ban đầu bằng 0 trong một số tình huống — chẳng hạn đã có ít nhất ba segment SACK kể từ recovery trước, hoặc sender đang ở recovery. Các trường hợp khác nên bắt đầu với một phần nhỏ của RTT; nếu chưa có ước lượng RTT thì có thể bắt đầu bằng 0. Một cửa sổ nhỏ phát hiện loss nhanh nhưng dễ retransmit nhầm packet chỉ đang tới trễ.

Sender có thể nhận DSACK sau khi retransmit nhầm một range mà receiver thực ra đã nhận. Đó là manh mối rằng cửa sổ reorder đang quá nhỏ. RACK tăng `reo_wnd` theo từng round có DSACK: sau N round như vậy, giá trị theo thuật toán là `(N + 1) × min_RTT / 4`, nhưng không vượt SRTT. Giá trị đã tăng được giữ tối đa 16 loss recovery; sau đó nó trở về `min_RTT / 4` để reorder cũ không làm mọi lần phục hồi sau này chậm mãi. DSACK vì vậy giúp học từ reorder, nhưng không chứng minh vị trí packet bị đảo thứ tự.

### Theo dõi một range từ ACK tới retransmission

Giả sử sender gửi ba segment liên tiếp, mỗi segment 1000 byte:

| Segment | Byte range | Thời điểm gửi | Kết quả |
| --- | --- | ---: | --- |
| A | `[1001,2001)` | 0 ms | Chưa có ACK/SACK cho A |
| B | `[2001,3001)` | 1 ms | Receiver nhận và SACK B |
| C | `[3001,4001)` | 2 ms | Chưa cần để suy luận trong ví dụ |

ACK mang SACK cho B chứng minh dữ liệu gửi sau A đã tới, nhưng chưa chứng minh A mất: A có thể đang reorder. Giả sử RTT đo gần đây là 40 ms và `reo_wnd = 10 ms`. Khi ACK của B về ở khoảng 41 ms, điều kiện loss cho A chưa đủ; sender đặt reordering timer để kiểm tra lại sau phần thời gian còn thiếu. Tới khoảng 50 ms, nếu A vẫn chưa được ACK/SACK, RACK có thể đánh dấu A mất và đưa nó vào recovery. Nếu A gốc tới trước mốc ấy, ACK lấp khoảng trống và sender không cần retransmit A.

RACK lưu thời điểm của **lần truyền gần nhất**, kể cả retransmission. Vì thế nếu retransmission của A cũng mất, một ACK cho dữ liệu được gửi sau nó vẫn có thể giúp RACK phát hiện rằng lần gửi lại đã chờ đủ lâu. Đây là điểm quan trọng khiến RACK có thể phát hiện lost retransmission; bộ đếm duplicate ACK cổ điển không tự cung cấp bằng chứng đó.

### TLP xin ACK feedback ở cuối flight

RACK chỉ suy luận khi ACK/SACK đem lại đủ thông tin. Nếu dữ liệu cuối flight mất và không còn segment phía sau để tạo feedback, sender có thể im lặng tới RTO. Tail Loss Probe (TLP) gửi một segment thăm dò trước thời điểm đó để receiver có cơ hội trả ACK. Probe không tự chứng minh range nào mất; ACK do nó khơi ra mới cung cấp bằng chứng cho RACK.

Theo RFC 8985 §7, PTO thường bằng `2 × SRTT`. Nếu chưa có SRTT, giá trị nên là 1 giây. Khi chỉ còn đúng một segment đang bay, implementation có thể cộng thêm `TLP.max_ack_delay` để chờ ACK trễ. Nếu RTO dự kiến tới sớm hơn PTO, probe được lên lịch tại thời điểm RTO đó. Sender thường lên lịch lại PTO sau khi gửi dữ liệu mới hoặc nhận cumulative ACK có tiến triển; nó không làm vậy khi đang fast recovery/RTO recovery hoặc đã có dữ liệu SACK, vì các cơ chế recovery khác đang xử lý tình huống.

Khi PTO hết hạn, sender chỉ gửi probe nếu chưa có probe trước còn outstanding và đã có RTT sample mới kể từ probe trước (hoặc từ lúc bắt đầu connection). Nếu có dữ liệu mới chưa gửi và receive window cho phép, nó gửi segment mới đó. Nếu không, nó retransmit segment có sequence number cao nhất đã gửi. Trường hợp retransmit giúp xử lý mơ hồ: ACK/SACK cho segment cuối cho thấy receiver đã nhận byte cuối flight, dù nó nhận bản gốc hay bản probe; các range trước đó vẫn chưa được ACK có thể là loss. Một probe outstanding có thể tạm thời làm lượng dữ liệu bay vượt `cwnd` đúng một segment; phần vượt này được tính vào trạng thái in-flight và được bù khi ACK về.

Nếu probe tới được receiver, ACK của nó có thể khiến RACK đánh dấu các range trước probe đã mất và bắt đầu fast recovery. Nếu probe cũng mất hoặc không tạo thêm tiến triển, RTO vẫn là đường lui. Khi probe là retransmission và ACK cuối cùng nhảy qua range đó, sender còn phải báo congestion control phản ứng với loss probe đã sửa; nếu DSACK hoặc duplicate ACK không có SACK cho thấy cả hai bản đều tới, probe chỉ là bản trùng và không có loss mới để phản ứng.

### Timer, congestion control và giới hạn

RACK, TLP và RTO là ba thời điểm khác nhau: **reordering timer** kiểm tra lại range đã có bằng chứng gửi sau; **PTO** chủ động gửi probe để xin ACK; **RTO** là timeout bảo thủ cuối cùng. RFC 8985 quy định reordering timer, TLP PTO, RTO và zero-window probe timer dùng trong các tình huống loại trừ nhau; khi bật timer RACK hoặc TLP, sender nên hủy timer pending còn lại. Sau khi thử gửi TLP, nếu vẫn còn dữ liệu in-flight thì sender quay lại dùng RTO làm đường lui thay vì tiếp tục PTO liên tiếp.

RACK đánh dấu range mất nhưng không tự quyết định tốc độ hay quyền gửi lại. Sender chỉ retransmit khi congestion control cho phép; RFC khuyến nghị PRR cho phản ứng trong recovery. RFC 6675 cũng không được ghép nguyên trạng với RACK-TLP: `NextSeg` của nó không xử lý đầy đủ retransmission bị mất và phản ứng congestion tương ứng. Đây là thuật toán và yêu cầu của RFC, không phải khẳng định mọi hệ điều hành bật cùng một cấu hình.

Reordering vượt quá `reo_wnd` vẫn có thể tạo spurious retransmission; timer có thể hết quá sớm, nhất là khi DSACK không có. Đổi lại, RACK dùng thời gian thay vì cần một số lượng segment cố định, nên hoạt động được với flight nhỏ do ứng dụng giới hạn, tail loss và retransmission loss. TLP giảm khả năng chờ RTO khi thiếu feedback nhưng không bảo đảm probe sẽ tới hoặc ACK sẽ quay về. RTO vẫn cần khi feedback và probe không khôi phục tiến triển. Packet tới trễ vẫn có thể trông giống packet mất, nên loss detection là suy luận chứ không phải quan sát trực tiếp.

## Timeout giả, reorder và packet duplicate

Timeout không phải bằng chứng trực tiếp rằng packet mất. Nếu bản gốc chỉ bị trễ, sender retransmit có thể gửi thêm một bản trùng và giảm congestion window không cần thiết. Có ba kiểu bằng chứng thường gặp; cách hoạt động chi tiết của detector và response nằm ở [bài RTT/RTO](/vi/notes/network/tcp-rtt-estimation-rto/).

| Cơ chế | Thời điểm có bằng chứng | Tín hiệu | Giới hạn chính |
| --- | --- | --- | --- |
| DSACK | Sau khi receiver nhận dữ liệu trùng và DSACK quay lại | Một byte range được báo là đã nhận trùng | Đến muộn; cần SACK được thương lượng và ACK tới được sender |
| Eifel | Ngay khi ACK chấp nhận đầu tiên về sau retransmission | TSecr cũ hơn TSval đã lưu của bản retransmit, nên ACK có thể do bản gốc tạo | Cần TCP Timestamps; cần tách detection khỏi congestion-state response |
| F-RTO | Trong các ACK đầu tiên sau RTO | Sender thử gửi dữ liệu mới; ACK tiếp tục tiến cho thấy timeout có thể giả | Không cần option nhưng chỉ xử lý timeout-based retransmission, không xử lý spurious fast retransmit |

Reordering có thể xảy ra ở cả chiều dữ liệu lẫn chiều ACK. IP không cam kết giữ thứ tự packet. Trên chiều dữ liệu, giả sử receiver đang chờ byte đầu của B nhưng C tới trước. Receiver giữ C và ACK tích lũy vẫn chỉ B; các segment tiếp theo tới có thể tạo thêm duplicate ACK. Nếu B tới trước khi bộ phát hiện loss của sender kết luận B bị mất, ACK sẽ nhảy qua các byte đã giữ và không cần retransmit B. Nếu nhiều segment phía sau vượt qua B, thuật toán dựa trên duplicate ACK có thể retransmit B dù bản gốc chỉ bị reorder. RACK kết hợp thời điểm gửi với SACK để suy luận loss theo thời gian; cả hai cách đều phải cân bằng giữa phục hồi nhanh và chờ đủ lâu cho packet bị reorder.

Ở chiều ACK, ACK có số tiến xa có thể tới sender trước một ACK cũ hơn. Sender không lùi `SND.UNA` theo ACK cũ, nhưng việc nhiều ACK gộp lại rồi một ACK tiến xa bất ngờ có thể làm nhịp gửi bursty và khiến sender tận dụng băng thông kém. Đây là lý do capture ở hai chiều có thể cho trình tự trông khác với thứ tự phát.

Packet duplicate cũng tạo dấu hiệu giống loss: nếu một packet bị nhân bản vài lần, mỗi bản đến receiver có thể sinh duplicate ACK. Sender không có SACK có thể nhầm chúng với bằng chứng rằng nhiều packet phía sau đã tới rồi một packet ở giữa bị mất, từ đó kích hoạt fast retransmit thừa. SACK giúp mô tả dữ liệu ngoài thứ tự; DSACK có thể báo chính range bị lặp. Dù vậy, sender có thể đã retransmit trước khi DSACK quay lại.

## Metrics theo đích

Một số TCP implementation giữ metrics theo destination và dùng thông tin phù hợp để khởi tạo connection mới. Trên Linux, xem các metrics đó bằng `ip tcp_metrics show 192.0.2.20` (hoặc thêm `address` trước địa chỉ). Tùy kernel, entry có thể hiển thị `rtt`, `rttvar`, `cwnd`, `ssthresh` hay `reordering`; lệnh và các trường được mô tả trong [ip-tcp_metrics(8)](https://man7.org/linux/man-pages/man8/ip-tcp_metrics.8.html). Đây là trạng thái riêng của Linux, không phải trường hay bảo đảm của TCP trên wire. Cache có giới hạn và các metrics có thể thay đổi trước khi connection kế tiếp dùng chúng.

## Repacketization: byte range giữ nguyên, segment có thể đổi

TCP ACK byte sequence, không ACK “packet số 4”. Vì vậy khi retransmit, sender không bắt buộc dựng lại đúng biên segment ban đầu. Ví dụ trong sách dùng sequence number tương đối và payload văn bản; ta theo dõi các range thay vì ghi nhớ số packet:

| Bước | Bytes / gói | ACK và trạng thái receiver |
| --- | --- | --- |
| Dòng đầu đã tới | `[1,14)`, 13 byte `hello there\r\n` | `ACK=14`; prefix liên tục tới byte 13 |
| Range giữa chưa tới receiver | `[14,29)`, 15 byte `line number 2\r\n` chưa tới | Receiver vẫn chờ byte 14 |
| Dữ liệu mới tới vượt qua gap | `[29,36)`, 7 byte `and 3\r\n` | `ACK=14`, SACK báo `[29,36)`; receiver giữ 7 byte nhưng chưa giao qua gap |
| Sender sửa gap và kết thúc stream | Một segment lớn hơn mang `[14,36)`, gồm 22 byte, kèm FIN | Segment lặp lại 7 byte đã SACK để gộp với 15 byte thiếu; FIN tiêu thụ sequence number kế tiếp, nên ACK cuối có thể là 37 |

Segment retransmit `[14,36)` phủ cả range thiếu `[14,29)` lẫn range đã SACK `[29,36)`. Đó không phải lỗi của SACK: receiver loại phần trùng theo sequence space rồi lấp chỗ trống. FIN đứng sau 22 byte data và tiêu thụ thêm một sequence number. Payload mới không vượt MSS mà peer quảng bá, còn cả IP packet phải nằm trong PMTU. Trace này cho thấy sequence byte là căn cứ phục hồi; ranh giới packet là cách sender đóng gói các byte ở lần truyền đó.

Có một chỗ lệch số trong phần mô tả sách: văn bản gọi dòng `line number 2` là 14 byte, nhưng sequence range trong capture đặt dữ liệu bị thiếu ở `[14,29)`, dài 15 byte. Ví dụ trên ưu tiên range mà capture và phép tính retransmission `[14,36)` cùng xác nhận; không suy đoán byte tăng thêm đến từ kiểu line ending nào.

## Tấn công nhắm vào retransmission

Tấn công low-rate DoS kiểu Shrew gửi burst ngắn theo chu kỳ gần thời điểm sender retransmit. Nếu burst gây loss đúng lúc mỗi lần retry, TCP nhận diện congestion, giảm tốc độ rồi exponential-backoff RTO; throughput có thể gần bằng không dù tốc độ trung bình của burst không cao. Ngẫu nhiên hóa thời điểm RTO được đề xuất để làm lịch retry khó đoán hơn, nhưng đó không phải biện pháp đơn lẻ bảo đảm chống DoS.

Các thao tác khác có thể làm sai nhịp estimator. Kẻ tấn công làm trễ segment/ACK có thể khiến RTT sample lớn và sender chờ lâu hơn khi packet mất. Ngược lại, ACK giả mạo nhưng được sender chấp nhận có thể làm sample RTT nhỏ giả tạo, khiến sender retransmit quá sớm. Điều này phụ thuộc khả năng tạo ACK hợp lệ trong trạng thái connection; không nên suy rằng một ACK bất kỳ trên mạng đều được chấp nhận.

[RFC 5961](https://www.rfc-editor.org/rfc/rfc5961.html) giảm một số blind in-window injection bằng kiểm tra trạng thái và phản hồi challenge ACK trong các trường hợp được quy định. Nó không giải quyết mọi kiểu làm nghẽn, làm sai RTT hay mất gói có chủ đích. TCP checksum cũng không phải cơ chế xác thực đối tác. Vì vậy, khi capture có ACK lạ hoặc retry dồn dập, cần xét cả sequence/window validation, vị trí quan sát, SACK/DSACK và chính sách congestion control; không thể kết luận chỉ từ nhãn “retransmission”.

SACK-based recovery còn tạo thêm một chốt trước một số blind attack cố giả duplicate ACK để làm sender giảm `cwnd`: một segment giả nằm ngoài receive window có thể làm ACK tích lũy lặp lại, nhưng không thể khiến receiver báo một SACK block cho dữ liệu in-window mới mà receiver chưa nhận. Yêu cầu thêm bằng chứng SACK vì vậy chặn được một dạng kích hoạt giả. Đây không phải xác thực ACK và không chống được mọi kiểu tấn công; RFC 6675 mô tả nó là lớp bảo vệ bổ sung, không phải bảo đảm an toàn.

RACK có thêm một giới hạn chống tấn công cụ thể: RFC 8985 nói ACK-splitting không đánh lừa được bộ phát hiện này. Kẻ gửi ACK có thể xác nhận từng byte của cùng một segment bằng nhiều ACK nhỏ, nhưng các byte đó có cùng `xmit_ts`; chúng không tự tạo bằng chứng rằng một segment được gửi sau đã tới để RACK kết luận range trước bị mất. Dù vậy, RFC vẫn giữ các cân nhắc bảo mật liên quan đến SACK của RFC 6675. Đây là khả năng chống một kiểu ACK-splitting, không phải xác thực mọi ACK/SACK hay bảo vệ TCP trước mọi receiver sai chuẩn.

SACK không biến TCP thành message protocol; nó cải thiện recovery dữ liệu trong byte stream. Receiver/sender vẫn cần buffer và state.

## Packet capture và diễn giải

Một capture có duplicate ACK hoặc retransmission chưa đủ xác định packet mất ở đâu. Capture ở sender, receiver, switch mirror và NIC offload có góc nhìn khác nhau. Trình tự timestamp, sequence space, ACK và retransmit cần ghép cùng interface/counter.

## Tóm tắt

- RTO dựa trên RTT và biến thiên, có backoff khi timeout.
- Duplicate ACK có thể báo lỗ hổng byte; fast retransmit giảm thời gian chờ RTO.
- SACK chỉ rõ block đã nhận để sender phục hồi hiệu quả hơn.
- Reordering có thể bị nhầm là loss và tạo retransmission thừa.
- Capture cần xác định điểm quan sát và ảnh hưởng offload.

## Thử thay một sự kiện

**1. B đã được gửi lại và ACK 4001 về, D vẫn thiếu. Sender được giải phóng buffer C `[3001,4001)` chưa? E `[5001,6001)` thì sao?**

C được giải phóng vì cumulative ACK 4001 phủ mọi byte đến 4000. E mới được SACK nên phải giữ lại. Ranh giới ACK là byte kế tiếp cần nhận, không phải byte cuối đã nhận.

**2. B gốc đến muộn ngay trước bản retransmit. Khi đó SACK trước đó có sai không?**

Không. SACK mô tả các range receiver đã nhận ở thời điểm phát ACK; khoảng trống chưa chứng minh packet đã bị hủy trên đường. B gốc đến sẽ làm ACK nhảy qua C, và bản retransmit có thể trở thành duplicate. DSACK có thể báo duplicate nếu được hỗ trợ, nhưng không tự chỉ ra nơi reorder xảy ra.

**3. Chỉ H `[8001,9001)` mất, application không gửi thêm. Có tạo được ba duplicate ACK nhờ các packet trước H không?**

Trong trace trên, packet trước H không đi qua lỗ hổng H nên không tạo chuỗi ACK cho dữ liệu sau nó. Sender có thể phải đợi RTO. TLP khi được triển khai có thể gửi probe để lấy feedback sớm; không suy rằng mọi tail loss đều buộc chờ RTO hoặc mọi stack đều chạy TLP.

**4. Sender còn đúng một `SMSS` trong `cwnd - Pipe`; B và D đều đủ tiêu chí loss, B có sequence thấp hơn. `NextSeg` chọn gì, và D có được gửi ngay sau B không?**

`NextSeg` chọn B vì đây là lỗ hổng đã được đánh dấu mất có sequence thấp nhất. Gửi B dùng hết ngân sách một `SMSS`; D chỉ được gửi ngay nếu sau cập nhật còn đủ chỗ theo `cwnd - Pipe` và receive window, nếu không thì sender chờ thêm feedback.

**5. Một receiver ACK lần lượt từng byte trong cùng một segment `SMSS`. Các ACK nhỏ đó có làm RACK tưởng rằng một segment được gửi sau đã tới không?**

Không. Các byte thuộc cùng lần truyền có cùng `xmit_ts`, nên việc chia nhỏ ACK không làm tiến dấu thời gian truyền mới mà RACK dùng để suy luận loss. Điều này chặn kiểu ACK-splitting cụ thể; nó không biến SACK thành dữ liệu đã được xác thực.

## Đọc tiếp

TCP window điều khiển lượng dữ liệu đang bay và tốc độ receiver có thể tiêu thụ.
