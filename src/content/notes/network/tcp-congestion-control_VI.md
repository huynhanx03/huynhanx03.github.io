---
title: "TCP congestion control: slow start, loss và công bằng"
category: "Network"
tags: ["network", "tcp", "congestion control", "cubic"]
description: "Theo congestion window, slow start và recovery để hiểu TCP chia sẻ băng thông giữa các luồng."
updated: 2026-10-29
sources:
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "Congestion Window Validation (RFC 2861, now Historic)"
    url: "https://www.rfc-editor.org/rfc/rfc2861.html"
  - title: "Updating TCP to Support Rate-Limited Traffic (RFC 7661, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc7661.html"
  - title: "CUBIC for Fast and Long-Distance Networks (RFC 9438)"
    url: "https://www.rfc-editor.org/rfc/rfc9438.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "More Accurate Explicit Congestion Notification Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "IETF Recommendations Regarding Active Queue Management (RFC 7567)"
    url: "https://www.rfc-editor.org/rfc/rfc7567.html"
  - title: "FQ-CoDel Linux traffic-control manual"
    url: "https://www.man7.org/linux/man-pages/man8/tc-fq_codel.8.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
translationKey: "network/tcp-congestion-control"
---

Nếu mọi sender truyền hết tốc độ có thể, router queue sẽ đầy, latency tăng và packet bị drop. TCP congestion control điều chỉnh lượng dữ liệu đang bay theo dấu hiệu đường mạng để chia sẻ tài nguyên và giảm congestion collapse.

## Congestion window

`cwnd` giới hạn dữ liệu chưa được xác nhận mà sender đưa vào mạng theo ước lượng congestion; `rwnd` là lượng dữ liệu receiver còn sẵn sàng nhận. Trong mô hình cửa sổ cơ bản, giới hạn dữ liệu đang bay là `W = min(cwnd, rwnd)`. Muốn biết sender còn có thể đưa thêm bao nhiêu dữ liệu ngay lúc này, lấy `max(0, W − FlightSize)`, rồi xét thêm dữ liệu ứng dụng đang có, pacing và những giới hạn khác. `cwnd` là trạng thái ở sender; nó không được quảng bá trực tiếp như `rwnd`.

Ví dụ, nếu `SMSS=1,400` byte, `cwnd=10 SMSS`, `rwnd=8 SMSS` và `FlightSize=7 SMSS`, thì giới hạn nhỏ hơn là 8 SMSS nhưng chỉ còn `8−7=1 SMSS` để gửi thêm. Receiver còn chỗ cho 8 SMSS; trạng thái mạng hiện chỉ cho phép tối đa 10 SMSS chưa xác nhận. `rwnd` trả lời “receiver còn chỗ nhận không?”, còn `cwnd` trả lời “sender đang được phép để bao nhiêu dữ liệu chưa xác nhận trong mạng?”. Trong kết nối hai chiều, mỗi hướng có trạng thái riêng.

ACK tạo nhịp cho sender: khi dữ liệu đã được xác nhận rời khỏi flight, sender có thể đưa dữ liệu mới vào, miễn còn nằm trong cả hai giới hạn. Đây là ACK clock. Trên một đường ổn định, lượng dữ liệu đang bay gần với bandwidth-delay product (BDP) giúp lấp đầy đường truyền; thấp hơn nhiều thì link có thể nhàn, cao hơn nhiều có thể đẩy dữ liệu vào queue và tăng độ trễ. Vì vậy throughput một mình không cho biết đường truyền đang hoạt động tốt hay đang bị queue quá dài.

Ta có thể ước lượng lượng dữ liệu cần đang bay bằng `BDP = bottleneck bandwidth × RTT`. Với bottleneck 100 Mbit/s và RTT 40 ms, BDP là `100,000,000 × 0.040 ÷ 8 = 500,000` byte, tương đương khoảng 357 segment 1,400 byte. Nếu `cwnd` chỉ là 20 segment, ngay cả khi sender luôn có dữ liệu và receiver còn chỗ, giới hạn cửa sổ cho thông lượng khoảng `20 × 1,400 ÷ 0.040 = 700,000` byte/s, tức 5.6 Mbit/s. Đây là ước lượng một chiều khi RTT và bottleneck tương đối ổn định; ứng dụng, CPU, receiver và các giới hạn khác vẫn có thể làm tốc độ thấp hơn.

## Slow start và congestion avoidance

Kết nối bắt đầu với cửa sổ congestion ban đầu rồi tăng khi ACK xác nhận dữ liệu. Slow start dò khả năng đường truyền nhanh; sau đó congestion avoidance tiếp tục thăm dò thận trọng hơn. `cwnd` và `ssthresh` là trạng thái ở sender, còn cách cập nhật cụ thể phụ thuộc controller đang chạy.

Slow start không có nghĩa sender bắt đầu gửi chậm: `cwnd` tăng nhanh theo ACK, xấp xỉ gấp đôi mỗi RTT trong điều kiện ACK xác nhận từng segment. Đây là phép dò capacity, không chứng minh mạng đang “không nghẽn”. Khi cửa sổ chạm ngưỡng hoặc sender nhận tín hiệu congestion, controller chuyển sang cách tăng thận trọng hơn hay giảm tốc độ. `ssthresh` đánh dấu ranh giới điều khiển; nó không phải trần tốc độ cố định.

Loss không chứng minh router quá tải: lỗi đường truyền hoặc reordering cũng có thể làm packet mất hay đến muộn. Ngược lại, queue có thể làm RTT tăng trước khi packet bị drop. Controller phải suy luận tình trạng đường truyền từ ACK, delivery rate, RTT, loss và ECN; nó không nhìn trực tiếp thấy queue trong router.

Đừng gộp phát hiện loss với congestion control. RACK-TLP có thể nhận diện packet bị mất dựa trên thời điểm gửi và ACK/SACK; controller đang chạy mới quyết định thay đổi cửa sổ hoặc nhịp gửi. RTO xử lý trường hợp ACK không còn cho thấy tiến triển. Xem [TCP congestion control hiện nay](/vi/notes/network/tcp-congestion-control-algorithms/) để so sánh CUBIC, BBRv3 và ECN; xem [TCP loss recovery](/vi/notes/network/tcp-retransmission-rto-sack/) để lần kỹ thuật gửi lại.

## Connection nghỉ lâu: `cwnd` cũ có còn đáng tin?

`cwnd` là ước lượng capacity TCP từng dùng được, không phải băng thông được giữ riêng cho connection. Nếu sender ngừng truyền đủ lâu, ACK clock cũng ngừng; trong lúc đó route hoặc lượng traffic cạnh tranh có thể đổi. Phát lại ngay toàn bộ cửa sổ cũ có thể tạo burst mà đường truyền hiện tại không chịu được.

RFC 5681 đặt quy tắc nền cho idle restart: nếu sender không gửi dữ liệu quá một RTO, trước khi truyền tiếp nó **SHOULD** hạ `cwnd` xuống không quá restart window `RW = min(IW, cwnd)`, rồi dùng slow start để tạo lại ACK clock. Đo khoảng nghỉ từ lần **sender gửi dữ liệu gần nhất** là quan trọng. Với HTTP keep-alive, server có thể nhận request mới sau một khoảng rảnh; packet request vừa đến không chứng minh server vừa dùng đường đi theo chiều gửi.

Sách mô tả **Congestion Window Validation** đời đầu trong RFC 2861, khi đó còn Experimental. Cơ chế này tách sender thật sự idle khỏi sender có dữ liệu nhưng bị giới hạn bởi ứng dụng. Cả hai nhánh giữ `ssthresh` làm mốc nhớ cửa sổ trước đó: `ssthresh = max(ssthresh, 3/4 × cwnd)`. Nếu idle, `cwnd` giảm một nửa cho mỗi RTT không dùng, nhưng không thấp hơn 1 SMSS. Nếu application-limited, sender ghi `W_used`, tức lượng cửa sổ thực sự đã dùng, rồi đặt `cwnd = (cwnd + W_used)/2`.

Ví dụ với `cwnd=16 SMSS`, `ssthresh=8 SMSS`, `W_used=4 SMSS`: cả hai nhánh nâng `ssthresh` lên `max(8,12)=12 SMSS`. Sau hai RTT idle, `cwnd` lần lượt giảm `16→8→4 SMSS`; nếu sender không idle nhưng chỉ dùng 4 SMSS, `cwnd` thành `(16+4)/2=10 SMSS`. Hai nhánh xử lý khác nhau vì trường hợp thứ hai vẫn có ACK và một phép đo lượng dữ liệu ứng dụng thực sự cần.

Không nên lấy câu trong sách rằng cơ chế cũ được bật mặc định trên Linux làm mô tả Linux hiện tại. RFC 7661 sau đó đánh giá RFC 2861 không trở thành giải pháp được dùng rộng rãi, chuyển RFC 2861 sang Historic và đưa ra một **CWV mới vẫn Experimental**. Bản mới gộp thời gian idle và application-limited thành rate-limited; nó dùng `pipeACK`, lượng dữ liệu được ACK trong một khoảng đo RTT, để phân biệt cửa sổ còn được kiểm chứng với cửa sổ chỉ phản ánh lịch sử. Ví dụ `cwnd=16 SMSS`, `pipeACK=6 SMSS` đi vào non-validated phase vì `6 < cwnd/2`; sender có thể giữ cửa sổ gần đây trong một thời gian giới hạn (NVP SHOULD NOT dài hơn 5 phút), nhưng ACK không được làm cửa sổ tăng nếu sender chưa dùng hết cửa sổ hiện tại. Nếu lượng data được ACK vượt quá nửa `cwnd`, sender có thể trở lại validated phase. Khi phát hiện mất packet trong non-validated phase, RFC dùng `cwnd = max(pipeACK, LossFlightSize)/2` lúc vào recovery; lúc kết thúc còn trừ lượng data `R` được truyền lại và xem là mất trước khi chia đôi, với sàn 1 MSS. Sau recovery, `pipeACK` được đặt về undefined để phép đo cũ không tiếp tục điều khiển cửa sổ. Đây là một đề xuất Experimental, không phải hành vi có thể giả định ở mọi TCP stack.

## Bufferbloat

Buffer queue quá lớn có thể giữ packet thay vì drop, làm throughput cao nhưng latency tăng mạnh. Active Queue Management/ECN cố kiểm soát queue trước khi buffer đầy. QoS/shaping có thể giúp chia sẻ theo policy, nhưng không tạo thêm băng thông vật lý.

Có thể ước lượng độ trễ do một queue đã đầy bằng `queue bytes × 8 ÷ link bits/s`. Nếu queue giữ 256 KiB trên uplink 250 kbit/s, dữ liệu cuối queue có thể phải chờ khoảng `256 × 1,024 × 8 ÷ 250,000 ≈ 8.4` giây mới được gửi đi. Đây là thời gian xếp hàng trong giả định queue đầy và link phục vụ liên tục, không phải độ trễ cố định của mọi gói. Một buffer lớn giúp hấp thụ burst ngắn; nó gây bufferbloat khi giữ một queue dài dai dẳng.

### AQM và ECN

Drop-tail chỉ loại packet khi queue đầy. AQM chủ động theo dõi queue để giảm delay kéo dài trước khi buffer cạn; endpoint congestion control sau đó điều chỉnh tốc độ theo drop hoặc ECN mark. Linux có `fq_codel`: nó chia traffic thành flow queue để hạn chế một flow độc chiếm queue, rồi dùng CoDel để kiểm soát standing queue delay. Xem cấu hình bằng `tc qdisc show dev eth0`; qdisc ở router/host là cơ chế quản lý queue, không phải TCP sender controller.

Với ECN, sender và receiver thương lượng khả năng ECN; gói được đánh dấu có thể nhận mã CE ở IP thay vì bị drop. Theo cơ chế RFC 3168, receiver echo dấu đó bằng ECE trong ACK; sender giảm congestion window rồi đặt CWR trên gói dữ liệu kế tiếp để báo đã phản ứng. Sender không nên giảm nhiều lần cho cùng một cửa sổ dữ liệu chỉ vì nhận nhiều ECE. RFC 9768 bổ sung Accurate ECN (AccECN), cho feedback chính xác hơn về số lượng dấu trong một RTT; không phải mọi kết nối hay thiết bị trung gian đều thương lượng được biến thể này. ECN chỉ giúp khi hai endpoint và đường đi giữ được tín hiệu. Linux có thể kết hợp ECN với qdisc như `fq_codel`; marking policy và ngưỡng phải khớp workload, không bật riêng ECN rồi mặc định toàn đường đã hỗ trợ.

## Fairness và nhiều luồng

Nhiều TCP flow có thể cạnh tranh cùng bottleneck. Fairness phụ thuộc RTT, controller, queue, ứng dụng và đường đi. Một app mở hàng chục connection có thể chiếm tổng phần lớn hơn app chỉ mở một flow. Vì vậy khi đánh giá hệ thống, cần nói rõ đang đo công bằng theo flow, theo ứng dụng hay theo người dùng: chia đều cho từng flow không tự động chia đều cho từng người.

## Tuning và chẩn đoán

Đo throughput cùng RTT/queueing latency, loss, retransmission và cwnd nếu có công cụ. Tăng socket buffer không tự giải quyết bottleneck; với RTT ổn định, cửa sổ hữu dụng `W` đặt giới hạn xấp xỉ `W / RTT` cho throughput; để tận dụng băng thông `B` cần cửa sổ đủ phủ `B × RTT`. Băng thông bottleneck, receiver, CPU và policy vẫn đặt các giới hạn khác. Chọn congestion controller ở mức máy cần theo workload và quản trị, không theo mẹo chung.

### Đọc dấu hiệu trên một trace

- `cwnd` tăng nhanh lúc đầu thường là slow start; về sau controller dò capacity theo cách riêng.
- ACK/SACK cho biết byte nào đã tới; sender kết hợp chúng với thời điểm gửi để phân biệt mất gói với dữ liệu chỉ đến trễ.
- RACK-TLP tìm các lỗ hổng có khả năng mất gói trước khi sender phải chờ RTO. RTO vẫn cần thiết khi phản hồi không đủ để khôi phục tiến triển.
- Khi đọc trace, đặt `cwnd`/`ssthresh`, bytes in-flight, RTT, ACK/SACK, retransmission, ECN/CWR và tốc độ ứng dụng trên cùng trục thời gian. Những tín hiệu này giúp phân biệt ứng dụng tạm dừng gửi, queue tăng, sender đang thăm dò đường truyền, loss được phục hồi nhanh và lần gửi phải chờ RTO.

Trên Linux, xem controller cho kết nối mới và các lựa chọn đã đăng ký bằng `sysctl net.ipv4.tcp_congestion_control` và `sysctl net.ipv4.tcp_available_congestion_control`. Kernel, module và policy của máy quyết định danh sách thực tế. Đo throughput, RTT khi tải, loss và fairness trên workload đại diện trước khi đổi controller. Bài [TCP congestion control hiện nay](/vi/notes/network/tcp-congestion-control-algorithms/) giải thích CUBIC, BBRv3 và ECN chi tiết hơn.

## Tóm tắt

- Congestion control giới hạn in-flight data theo tình trạng mạng.
- `cwnd` khác receive window `rwnd`.
- Slow start tăng nhanh ban đầu; congestion avoidance điều chỉnh thận trọng hơn.
- Sau một khoảng idle, sender cần kiểm tra lại `cwnd`; RFC 5681 quy định restart window, còn hai đời CWV có status và hành vi khác nhau.
- Loss, ECN, queueing delay là tín hiệu tùy controller.
- Phát hiện loss và điều khiển tốc độ là hai việc khác nhau; RACK-TLP báo loss còn controller quyết định cách gửi.
- AQM quản lý queue; ECN có thể báo congestion bằng dấu thay vì drop nếu cả đường hỗ trợ.
- Fairness phụ thuộc controller, RTT, queue và số lượng flow của từng ứng dụng.
- Bufferbloat làm latency tăng; throughput đơn lẻ không mô tả chất lượng.

## Tự kiểm tra

**TCP congestion control chỉ bảo vệ receiver?** Không; đó là flow control. Congestion control bảo vệ mạng.

**Loss luôn do router quá tải?** Không; lỗi link, wireless và thiết bị cũng gây loss. Reordering còn có thể làm sender suy nhầm là loss dù dữ liệu chỉ đến sai thứ tự.

**Tăng socket buffer luôn tăng tốc download?** Không; có thể chỉ tăng memory/queueing latency. Nếu 256 KiB nằm chờ trên link 250 kbit/s, riêng dữ liệu trong queue đã đại diện cho khoảng 8.4 giây chờ khi queue đầy.

**Một server nhận HTTP request sau thời gian im lặng có thể luôn dùng lại `cwnd` lớn cũ không?** Không. Request vừa nhận không chứng minh sender đã truyền trên đường đi của nó; RFC 5681 yêu cầu giới hạn cửa sổ restart nếu sender đã không gửi quá một RTO.

**Tính lượng gửi mới trong ví dụ `cwnd=10 SMSS`, `rwnd=8 SMSS`, `FlightSize=7 SMSS`?** Giới hạn là 8 SMSS; trừ 7 SMSS đang bay thì còn tối đa 1 SMSS để đưa thêm vào mạng.

**Với 100 Mbit/s và RTT 40 ms, BDP xấp xỉ bao nhiêu?** `100,000,000 × 0.040 ÷ 8 = 500,000` byte, hay khoảng 357 segment 1,400 byte. Đây là mục tiêu để giữ bottleneck bận trong điều kiện ổn định, không phải lời hứa về thông lượng ứng dụng.

## Đọc tiếp

TCP keepalive và ứng dụng heartbeat giúp phát hiện peer không hoạt động, mỗi cơ chế có thời hạn khác nhau.
