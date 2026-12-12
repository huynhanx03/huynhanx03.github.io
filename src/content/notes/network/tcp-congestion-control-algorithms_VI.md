---
title: "TCP congestion control hiện nay: CUBIC, BBR và ECN"
category: "Network"
tags: ["network", "tcp", "congestion control", "cubic", "bbr", "ecn"]
description: "Phân biệt phát hiện mất gói với điều khiển tốc độ, rồi hiểu CUBIC, BBRv3, ECN và AQM đang phối hợp ra sao."
sources:
  - title: "TCP Congestion Control (RFC 5681)"
    url: "https://www.rfc-editor.org/rfc/rfc5681.html"
  - title: "CUBIC for Fast and Long-Distance Networks (RFC 9438)"
    url: "https://www.rfc-editor.org/rfc/rfc9438.html"
  - title: "High-Speed TCP for Large Congestion Windows (RFC 3649, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc3649.html"
  - title: "Limited Slow-Start for TCP (RFC 3742, Experimental)"
    url: "https://www.rfc-editor.org/rfc/rfc3742.html"
  - title: "TCP Vegas: End to End Congestion Avoidance on a Global Internet (SIGCOMM 1994)"
    url: "https://doi.org/10.1145/190314.190317"
  - title: "FAST TCP: Motivation, Architecture, Algorithms, Performance (2004)"
    url: "https://authors.library.caltech.edu/records/c3vmh-t3e61"
  - title: "A Compound TCP Approach for High-Speed and Long-Distance Networks (2006)"
    url: "https://www.microsoft.com/en-us/research/publication/a-compound-tcp-approach-for-high-speed-and-long-distance-networks/"
  - title: "TCP Westwood: Bandwidth Estimation for Enhanced Transport over Wireless Links (MobiCom 2001)"
    url: "https://doi.org/10.1145/381677.381704"
  - title: "BBR Congestion Control (IETF Internet-Draft)"
    url: "https://datatracker.ietf.org/doc/draft-ietf-ccwg-bbr/"
  - title: "Google BBRv3 source and test release"
    url: "https://github.com/google/bbr/tree/v3"
  - title: "HyStart++: Modified Slow Start for TCP (RFC 9406)"
    url: "https://www.rfc-editor.org/rfc/rfc9406.html"
  - title: "Data Center TCP (DCTCP): TCP Congestion Control for Data Centers (RFC 8257)"
    url: "https://www.rfc-editor.org/rfc/rfc8257.html"
  - title: "Specifying New Congestion Control Algorithms (RFC 9743)"
    url: "https://www.rfc-editor.org/rfc/rfc9743.html"
  - title: "More Accurate Explicit Congestion Notification Feedback in TCP (RFC 9768)"
    url: "https://www.rfc-editor.org/rfc/rfc9768.html"
  - title: "The Addition of Explicit Congestion Notification (ECN) to IP (RFC 3168)"
    url: "https://www.rfc-editor.org/rfc/rfc3168.html"
  - title: "IETF Recommendations Regarding Active Queue Management (RFC 7567)"
    url: "https://www.rfc-editor.org/rfc/rfc7567.html"
  - title: "Linux IP sysctl documentation"
    url: "https://docs.kernel.org/networking/ip-sysctl.html"
updated: 2026-10-29
translationKey: "network/tcp-congestion-control-algorithms"
---

TCP congestion control là cách sender điều chỉnh lượng dữ liệu đưa vào mạng để dùng tốt dung lượng sẵn có mà không làm hàng đợi phình lên mãi. Muốn hiểu các thuật toán hiện nay, trước hết hãy tách bốn việc thường bị gộp làm một: **đo tín hiệu**, **phát hiện mất gói**, **quyết định tốc độ gửi**, và **quản lý hàng đợi**.

| Việc | Thành phần thường làm | Câu hỏi cần trả lời |
|---|---|---|
| Đo tín hiệu | TCP sender/receiver | Bao nhiêu byte đã được giao? RTT đang là bao nhiêu? Có mất gói hay dấu ECN không? |
| Phát hiện mất gói | RACK-TLP hoặc cơ chế TCP khác | Gói nào có khả năng đã mất, và cần đợi bao lâu để loại trừ việc chỉ đến trễ? |
| Điều khiển tốc độ | Reno, CUBIC, BBR | Sender nên giữ bao nhiêu byte đang bay và gửi chúng cách nhau bao lâu? |
| Quản lý queue | AQM và qdisc ở router/host | Làm sao tránh queue kéo dài, trễ cao và drop hàng loạt? |

Một cơ chế ở hàng này không thay thế cơ chế ở hàng khác. Ví dụ, **RACK phát hiện loss; nó không phải congestion controller**. Khi nhận tín hiệu ấy, controller đang chạy mới quyết định điều chỉnh cửa sổ hay tốc độ.

## Reno là đường chuẩn để so sánh

Reno dùng nguyên tắc additive increase/multiplicative decrease (AIMD): khi chưa thấy congestion, nó tăng cửa sổ từ tốn; khi có dấu hiệu congestion, nó giảm cửa sổ. Slow start dò nhanh lúc đầu, còn congestion avoidance tăng gần một SMSS mỗi RTT. Đây vẫn là cách diễn đạt chuẩn hữu ích để hiểu các tín hiệu và làm mốc so sánh; các controller triển khai rộng có thể điều chỉnh cửa sổ theo quy tắc khác.

Trong Reno, ACK vừa xác nhận dữ liệu vừa tạo cơ hội cho sender gửi thêm. Loss thường được dùng làm tín hiệu congestion, nhưng sender không thể biết chỉ từ loss rằng nguyên nhân là queue đầy, lỗi đường truyền hay reordering. ECN bổ sung một tín hiệu rõ hơn: router có thể đánh dấu congestion khi queue bắt đầu đáng lo, thay vì phải chờ drop.

## CUBIC: dò dung lượng bằng đường cong

CUBIC là TCP congestion controller được chuẩn hóa trong [RFC 9438](https://www.rfc-editor.org/rfc/rfc9438.html) và được triển khai rộng trên các hệ điều hành lớn. Nó nhớ kích thước cửa sổ ngay trước sự kiện congestion gần nhất, gọi là `Wmax`, rồi điều chỉnh `cwnd` dựa trên thời gian kể từ sự kiện đó.

Mô hình cốt lõi trong pha congestion avoidance là:

```text
W_cubic(t) = C × (t − K)^3 + Wmax
K = cuberoot(Wmax × (1 − β) / C)
```

`t` là thời gian từ lần điều chỉnh cửa sổ gần nhất; `C` định hình độ cong; `β` là tỷ lệ cửa sổ còn lại sau một sự kiện congestion. RFC khuyến nghị `C = 0.4` và `β = 0.7`. Hình dung đường cong có hai đoạn: lúc `cwnd` còn ở dưới `Wmax`, CUBIC tăng chậm dần khi tiến gần điểm từng gây congestion; quanh điểm đó cửa sổ gần như đi ngang; sau đó nó tăng nhanh dần để thăm dò xem dung lượng đường truyền có tăng không.

Khi đường nhỏ và RTT thấp, Reno có thể tận dụng tốt mà không cần tăng quá mạnh. Vì vậy CUBIC có vùng Reno-friendly để tránh hành xử quá hung hăng trong những điều kiện đó. CUBIC cũng tính đến flow bị giới hạn bởi ứng dụng, để khoảng thời gian ứng dụng ngừng gửi không khiến cửa sổ tăng ảo. RFC 9438 khuyến nghị HyStart++ cho slow start nhằm giảm khả năng tăng cửa sổ quá đà ở đầu kết nối.

Đừng suy ra CUBIC là controller mặc định chỉ từ tên hệ điều hành. Kernel, cấu hình build, module được nạp và policy của máy đều ảnh hưởng lựa chọn thực tế.

## Những hướng thiết kế khác và bài học rút ra

Reno và CUBIC chủ yếu xem mất gói là dấu hiệu mạng đang quá tải. Các nghiên cứu khác đặt câu hỏi: liệu sender có thể nhận ra hàng đợi đang dài lên trước khi packet bị drop, hoặc ước lượng dung lượng từ nhịp ACK để phản ứng phù hợp hơn với đường truyền xa? Những hướng dưới đây giúp hiểu vì sao một thuật toán chọn tín hiệu này thay vì tín hiệu khác. Chúng không đồng nghĩa với việc mọi hệ điều hành hiện nay đều triển khai hoặc bật chúng.

| Hướng | Tín hiệu hoặc ý tưởng chính | Điều cần nhớ |
|---|---|---|
| HighSpeed TCP (HSTCP) | Điều chỉnh độ tăng và mức giảm của AIMD theo kích thước cửa sổ; khi cửa sổ lớn, tăng mạnh hơn và giảm ít hơn Reno. | Nhắm đến đường truyền có bandwidth-delay product lớn. RFC 3649 ghi rõ đây là Experimental; tăng độ hung hăng cũng khiến công bằng với flow Reno trở thành vấn đề cần đánh giá. |
| Limited Slow Start | Giới hạn lượng tăng trong mỗi RTT khi cửa sổ đã rất lớn, thay vì tiếp tục nhân đôi toàn bộ cửa sổ. | Đây là sửa đổi cho slow start để giảm overshoot và lượng dữ liệu dồn vào mạng lúc dò BDP cao; RFC 3742 cũng là Experimental. |
| BIC và CUBIC | BIC dò quanh cửa sổ từng gây congestion bằng các bước tìm kiếm; CUBIC dùng đường cong theo thời gian để thăm dò mượt hơn quanh mốc ấy. | Đây là một nhánh thiết kế cho cửa sổ lớn. Không nên đọc mô tả lịch sử trong sách như bảng xếp hạng hay mặc định triển khai hiện nay. |
| Vegas và FAST | Theo dõi chênh lệch giữa throughput kỳ vọng ở RTT nền và throughput đo được ở RTT hiện tại để ước lượng dữ liệu đang nằm trong queue. | Có thể phản ứng trước khi loss xuất hiện, nhưng kết quả phụ thuộc chất lượng `baseRTT`, đường đi và các flow cạnh tranh. FAST phát triển hướng điều khiển theo độ trễ cho đường truyền tốc độ cao, độ trễ dài. |
| Westwood | Ước lượng băng thông từ ACK; sau congestion, dùng ước lượng đó cùng RTT nền để chọn `ssthresh` thay vì chỉ suy từ một tỷ lệ giảm cố định. | ACK compression, đường ACK bất đối xứng và thay đổi đường đi có thể làm ước lượng kém chính xác. |
| Compound TCP (CTCP) | Ghép cửa sổ kiểu loss-based với một thành phần delay-based; tổng lượng dữ liệu đang bay vẫn bị chặn bởi cửa sổ receiver quảng bá. | Cố gắng giữ khả năng dùng đường BDP cao trong khi tín hiệu độ trễ giúp nhận biết queue. Đây là một thiết kế nghiên cứu/triển khai cụ thể, không phải đặc tính mặc định của TCP. |

### Tính thử tín hiệu queue của Vegas

Giả sử đơn vị cửa sổ là packet, `cwnd = 100`, RTT nền nhỏ nhất đã đo là `baseRTT = 40 ms`, còn RTT hiện tại là `50 ms`. Nếu sender vẫn giữ 100 packet đang bay:

```text
throughput kỳ vọng = cwnd / baseRTT = 100 / 0.040 = 2500 packet/s
throughput đo được = cwnd / RTT      = 100 / 0.050 = 2000 packet/s
diff = throughput chênh lệch × baseRTT = 20 packet
     = cwnd × (1 − baseRTT / RTT)
```

`diff` xấp xỉ lượng dữ liệu đang chờ trong queue theo mô hình đơn giản này. Vegas so nó với hai ngưỡng `α` và `β`: dưới `α` thì tăng cửa sổ để dùng thêm đường truyền; trên `β` thì giảm; ở giữa thì giữ gần ổn định. Nếu minh họa bằng `α = 2`, `β = 4`, giá trị 20 nằm trên ngưỡng trên nên sender sẽ giảm cửa sổ. Hai ngưỡng này chỉ là số minh họa; giá trị và cách cập nhật phụ thuộc thuật toán/triển khai.

Ước lượng cũng có giới hạn. Nếu route đổi và RTT nền cũ không còn đại diện cho đường hiện tại, phép so sánh sẽ sai. Một flow delay-based có thể chủ động nhường queue trước khi flow loss-based nhận thấy đủ loss; khi cùng bottleneck, flow thứ hai có thể chiếm phần lớn dung lượng. Đây là lý do phải đo fairness và loaded RTT bên cạnh throughput.

**Tự kiểm tra:** Nếu `baseRTT` tăng vì route mới dài hơn nhưng sender vẫn giữ giá trị nền cũ, `diff` sẽ bị ước lượng cao hay thấp? Hãy thay `baseRTT` trong công thức và giải thích tác động lên quyết định tăng/giảm cửa sổ.

**Lời giải:** `baseRTT` cũ thấp hơn giá trị nền thật làm `1 − baseRTT / RTT` lớn hơn, nên `diff` bị ước lượng cao. Ví dụ với RTT hiện tại 60 ms, `cwnd = 100` và base RTT thật 50 ms, queue estimate là khoảng 16.7 packet; dùng nhầm 40 ms cho kết quả khoảng 33.3 packet. Sender có thể giảm cửa sổ quá mức. Cách tính này giả định các mẫu RTT so sánh được và bỏ qua các chi tiết như ACK compression.

## BBRv3: dựng mô hình đường truyền rồi điều khiển nhịp gửi

BBR ước lượng đường truyền từ tốc độ dữ liệu thật sự được giao, RTT và loss. Từ đó nó điều khiển hai đại lượng có liên quan nhưng khác nhau:

- **Pacing rate**: gửi packet cách nhau thế nào để nhịp packet đến bottleneck gần với dung lượng sender ước lượng.
- **In-flight data**: giữ bao nhiêu dữ liệu chưa được ACK trên đường để tránh vừa làm link rảnh, vừa chất quá nhiều dữ liệu vào queue.

Trong [bản mô tả BBRv3 hiện tại của IETF](https://datatracker.ietf.org/doc/draft-ietf-ccwg-bbr/), kết nối bắt đầu bằng `STARTUP` để tăng tốc và tìm bandwidth; `DRAIN` giảm lượng dữ liệu còn tồn trong queue; các pha `PROBE_BW` lần lượt giảm nhịp, chạy ổn định, làm đầy lại và tăng nhịp để dò thêm capacity; `PROBE_RTT` hạ lượng dữ liệu đang bay trong thời gian ngắn để đo lại RTT nền. Mỗi pha giải quyết một bài toán đo hoặc điều khiển khác nhau, chứ không chỉ tăng/giảm `cwnd` theo loss.

BBRv3 dùng các mẫu delivery rate, RTT và loss theo nhiều khoảng thời gian để cân bằng throughput, queue pressure và chia sẻ bandwidth. Đây là thuật toán được mô tả trong Internet-Draft của IETF; bản draft chưa phải RFC chuẩn tắc. Bản mã BBRv3 công khai hướng tới cộng tác nghiên cứu và thử nghiệm. Trên một máy Linux, tên `bbr` trong danh sách controller không tự cho biết chính xác biến thể hay phiên bản; phải xem kernel và cách nó được xây dựng.

Không có controller nào luôn cho kết quả tốt nhất. CUBIC, BBRv3 và Reno suy ra congestion theo cách khác nhau; kết quả còn phụ thuộc RTT, queue discipline, loss, ECN, luồng cạnh tranh và việc ứng dụng có gửi liên tục hay không.

## ECN đưa thông tin queue tới sender

Với ECN, router đánh dấu IP packet bằng `CE` thay vì drop để báo queue đang congestion. Receiver phản hồi dấu hiệu đó bằng TCP ACK; sender đang chạy congestion control dùng phản hồi để điều chỉnh tốc độ. Theo cơ chế ECN cổ điển trong RFC 3168, một tín hiệu trong mỗi RTT đã đủ cho controller kiểu Reno/CUBIC vốn giảm theo một tỷ lệ cố định.

[AccECN (RFC 9768)](https://www.rfc-editor.org/rfc/rfc9768.html) bổ sung feedback chính xác hơn để sender biết có bao nhiêu packet bị đánh dấu trong cùng RTT. Đây là thông tin hữu ích cho controller muốn phản ứng theo **mức độ** congestion. DCTCP là ví dụ dành cho mạng datacenter được quản lý: nó dùng tỷ lệ packet bị đánh dấu để điều chỉnh cửa sổ, thay vì coi một dấu CE giống hệt một chuỗi nhiều dấu. Vì vậy DCTCP cần điều kiện triển khai và feedback phù hợp; không nên mặc định coi mọi Internet path đều vận hành như mạng datacenter.

ECN chỉ hoạt động khi hai endpoint thương lượng được cơ chế cần dùng và thiết bị trên đường giữ nguyên dấu cùng feedback. Marking threshold, controller và queue phải được cấu hình thống nhất; nếu không, dấu hiệu có thể bị bỏ hoặc bị hiểu sai.

## Phản hồi congestion cần được xử lý cẩn thận

Sender không thể tự kiểm chứng mọi thông tin một ACK đưa ra về việc dữ liệu đã tới đâu. Tính mức tăng cửa sổ theo số byte được xác nhận giúp chống ACK division: receiver chia feedback cho cùng một lượng dữ liệu thành nhiều ACK nhỏ để làm sender tăng quá nhanh. Duplicate ACK bất thường, ACK báo sớm và ECN mark bị xóa trên đường cũng có thể làm sender suy luận sai. Vì thế TCP cần phản ứng có giới hạn theo quy tắc chuẩn; người vận hành cần kiểm tra middlebox có giữ ECN hay không và thử controller với đúng điều kiện traffic/loss dự kiến.

## AQM xử lý queue ở router và host

Congestion controller chạy ở sender; Active Queue Management (AQM) quản lý queue tại thiết bị chuyển tiếp. Drop-tail chỉ bắt đầu loại packet khi queue đầy. AQM theo dõi queue và có thể drop hoặc ECN-mark trước khi buffer cạn, giúp endpoint nhận tín hiệu sớm hơn và tránh độ trễ kéo dài.

Trên Linux, `fq_codel` vừa tách traffic thành các flow queue để hạn chế một flow chiếm hết queue, vừa dùng CoDel để xử lý standing queue delay. Xem queue discipline của interface bằng:

```sh
tc qdisc show dev eth0
```

Queue discipline không quyết định TCP sender sẽ dùng Reno, CUBIC hay BBR; hai thành phần cần phối hợp nhưng có cấu hình riêng. RFC 7567 khuyến nghị dùng AQM phù hợp với môi trường, không áp một thuật toán hay bộ tham số duy nhất cho mọi mạng.

## Đánh giá đúng một controller

Thông lượng cao chưa chắc kết nối tốt: sender có thể đạt tốc độ cao bằng cách giữ queue dài, khiến mọi ứng dụng cùng bottleneck phải chờ. Khi so sánh controller, đo cùng lúc:

- goodput và thời gian hoàn thành;
- RTT nền và RTT khi tải, để thấy queueing delay;
- loss, retransmission và số lần timeout;
- fairness giữa các flow có RTT giống và khác nhau;
- thời gian phục hồi khi bandwidth đổi, flow mới tham gia hoặc ứng dụng tạm ngừng gửi.

Thử trên bottleneck và workload đại diện, với queue discipline và ECN giống môi trường thật. RFC 9743 nhấn mạnh rằng đánh giá thuật toán mới phải xem throughput, delay, loss và tác động lên những flow khác đang chia sẻ đường truyền. Một benchmark đơn lẻ không thể chứng minh controller phù hợp cho mọi deployment.

Trên Linux, có thể xem controller được chọn cho các kết nối mới và các lựa chọn đã đăng ký:

```sh
sysctl net.ipv4.tcp_congestion_control
sysctl net.ipv4.tcp_available_congestion_control
```

Danh sách có thể khác nhau theo kernel config và module được nạp. Thay đổi controller ảnh hưởng kết nối mới và cách máy chia sẻ bottleneck; hãy đo trên workload cụ thể trước khi áp dụng diện rộng.

## Tóm tắt

- Reno/AIMD là mốc chuẩn để hiểu cách cửa sổ phản ứng với ACK và congestion.
- CUBIC nhớ `Wmax`, đi ngang gần điểm congestion trước đó, rồi tăng nhanh dần để dò capacity mới.
- BBRv3 ước lượng delivery rate, RTT và loss để điều khiển cả pacing rate lẫn dữ liệu in-flight; bản mô tả đang là Internet-Draft.
- ECN đánh dấu congestion thay vì chờ drop; AccECN truyền lượng feedback chính xác hơn.
- AQM quản lý queue, còn congestion control ở sender quyết định phản ứng với các dấu hiệu.
- So sánh thuật toán bằng throughput, delay, loss và fairness cùng lúc.

## Tự kiểm tra

**RACK-TLP có quyết định giảm `cwnd` theo quy tắc của CUBIC không?** Không. RACK-TLP phát hiện loss; controller đang chạy quyết định cách thay đổi tốc độ.

**Tại sao chỉ đo throughput chưa đủ?** Một kết nối có thể truyền nhanh nhưng để queue dài, làm RTT tăng mạnh cho tất cả flow cùng bottleneck.

**CUBIC và BBRv3 nhìn congestion giống nhau không?** Không. CUBIC điều chỉnh cửa sổ bằng đường cong theo thời gian sau sự kiện congestion; BBRv3 dựng mô hình từ delivery rate, RTT và loss rồi điều khiển nhịp gửi cùng lượng in-flight.

**Tên `bbr` trong Linux có đảm bảo đang chạy đúng BBRv3 không?** Không. Phiên bản và triển khai phụ thuộc kernel; cần kiểm tra kernel thực tế, không chỉ tên controller.

## Đọc tiếp

Đọc cách TCP phát hiện loss và phục hồi qua RACK-TLP, SACK và RTO để nối tín hiệu với quyết định gửi lại packet.
