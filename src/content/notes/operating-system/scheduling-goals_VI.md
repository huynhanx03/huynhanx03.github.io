---
title: "Lập lịch CPU: mục tiêu nào đang được tối ưu?"
category: "Operating System"
tags: ["scheduling", "process", "operating system"]
description: "Theo dõi turnaround, waiting, response, throughput và fairness để hiểu vì sao một scheduler không thể tối ưu mọi mục tiêu cùng lúc."
updated: 2026-10-27
translationKey: "operating-system/scheduling-goals"
---

Khi nhiều process cùng ở trạng thái ready, một lõi CPU chỉ chạy được một process tại một thời điểm. Scheduler chọn lượt tiếp theo. Muốn so sánh hai cách chọn, trước hết phải thống nhất workload và đo điều người dùng thật sự quan tâm; nếu không, cùng một lịch chạy có thể trông tốt theo metric này nhưng tệ theo metric khác.

## Bắt đầu bằng một mô hình đủ đơn giản

Để suy luận về thuật toán, ta tạm xét một CPU, các job chỉ chạy CPU, cùng sẵn sàng tại thời điểm 0 và có burst CPU đã biết. Một số thuật toán còn cho job chạy đến hết burst; một số cho phép ngắt nó. Đây là mô hình học tập, không phải mô tả đầy đủ của một máy thật. Chương này sẽ lần lượt bỏ giả định “đến cùng lúc”, “không có I/O” và “biết trước thời lượng”.

Một **CPU burst** là khoảng process đang chạy CPU liên tục trước khi block, nhường CPU hoặc kết thúc. Nếu process chờ I/O, thời gian đó không phải CPU burst và process không nằm trong ready queue trong suốt thời gian bị block.

## Ba mốc thời gian không thể đánh đồng

Với một job, gọi `arrival` là lúc đến hệ thống, `first_run` là lúc được CPU chạy lần đầu, và `finish` là lúc hoàn tất:

```text
turnaround = finish - arrival
response   = first_run - arrival
```

**Turnaround time** tính toàn bộ thời gian từ lúc đến đến lúc xong. Nó gồm CPU time, thời gian chờ trong ready queue và cả thời gian bị block vì I/O. **Response time** trong mô hình lập lịch của OSTEP là thời gian từ lúc đến đến lần đầu được scheduler chạy. Với ứng dụng tương tác, độ trễ đến kết quả người dùng nhìn thấy có thể khác mốc “được chạy lần đầu”; khi đo dịch vụ, hãy định nghĩa mốc phản hồi cụ thể.

**Ready-queue waiting time** chỉ cộng những khoảng job đã sẵn sàng nhưng chưa được CPU chọn. Trong workload chỉ có CPU, không có I/O, ta có thể tính `waiting = turnaround - tổng CPU burst`. Có I/O thì phải trừ riêng thời gian blocked hoặc cộng trực tiếp các khoảng ở ready; lấy turnaround trừ CPU burst sẽ gộp nhầm thời gian I/O vào waiting.

## Các mục tiêu rộng hơn

| Metric | Câu hỏi nó trả lời | Điều nó không tự nói lên |
| --- | --- | --- |
| Turnaround | Một job mất bao lâu để hoàn tất kể từ lúc đến? | Người dùng có nhận phản hồi sớm hay không |
| Response | Job được chạy lần đầu nhanh đến đâu? | Job hoàn tất nhanh hay tổng độ trễ tới kết quả hữu ích |
| Ready waiting | Job phải chờ CPU bao lâu khi đã sẵn sàng? | Thời gian chạy và thời gian chờ I/O |
| Throughput | Có bao nhiêu job hoàn tất trong một khoảng thời gian? | Mỗi job hoặc nhóm người dùng có được phục vụ công bằng không |
| CPU utilization | CPU bận bao nhiêu phần thời gian theo cách đo đã chọn? | CPU bận có tạo ra tiến triển hữu ích hay hệ thống có latency tốt không |
| Fairness | CPU được chia theo quy tắc công bằng đã định nghĩa ra sao? | “Công bằng” nếu chưa nói đơn vị là thread, người dùng hay nhóm dịch vụ |

Turnaround và fairness có thể xung đột: luôn chạy job ngắn trước có thể giúp nhiều job hoàn tất sớm, nhưng một job dài có thể chờ rất lâu. Chia lượt CPU đều thường giúp job đang hoạt động có cơ hội chạy sớm, nhưng có thể kéo dài thời điểm hoàn tất. Vì vậy, không có một con số tổng quát thay thế được mục tiêu của workload.

Utilization cũng cần đọc đúng. CPU utilization cao có thể là dấu hiệu tài nguyên được dùng tốt; nhưng nếu CPU bận quay vòng chờ lock hoặc xử lý công việc vô ích, con số cao không chứng minh hệ thống khỏe. Với dịch vụ tương tác, throughput trung bình cũng chưa cho biết tail latency. Chọn metric và cửa sổ đo trước khi diễn giải biểu đồ.

## Preemption là khả năng của cơ chế; chọn ai là chính sách

Scheduler **non-preemptive** thường để job đang chạy tiếp tục đến khi nó kết thúc burst, block hoặc tự nhường CPU. Scheduler **preemptive** có thể tạm dừng job để chạy job khác, chẳng hạn khi timer interrupt báo hết quantum. Preemption giúp phản ứng trước job mới đến, nhưng cần lưu và khôi phục trạng thái; chuyển ngữ cảnh và thay đổi trạng thái cache/TLB cũng có thể tạo chi phí.

Timer interrupt và context switch là cơ chế cho phép kernel lấy CPU về và chuyển lượt. Quy tắc “chạy job ngắn nhất” hay “chia quantum luân phiên” là chính sách. Cơ chế tốt không tự quyết định chính sách nào phù hợp; chính sách cũng không thể dùng preemption nếu cơ chế không cho kernel giành lại CPU an toàn.

## Thử tính với một job bị block

Giả sử job đến lúc 10 ms, được chạy lần đầu ở 12 ms, dùng CPU tổng cộng 3 ms, block vì I/O 8 ms, chờ ready tổng cộng 2 ms, rồi hoàn tất lúc 25 ms.

- `response = 12 - 10 = 2 ms`.
- `turnaround = 25 - 10 = 15 ms`.
- `ready waiting = 2 ms`; phần còn lại là 3 ms CPU và 8 ms blocked.

Ba phần cộng lại đúng 15 ms. Nếu gọi cả 10 ms không chạy CPU là “waiting”, ta mất thông tin quan trọng: scheduler không thể giúp một job đang chờ thiết bị bằng cách cấp thêm CPU.

## Tự kiểm tra

**Một job có turnaround 30 ms và dùng CPU 5 ms. Nó đã chờ CPU 25 ms?** Chưa thể kết luận. Nếu có 12 ms blocked vì I/O thì ready waiting là 13 ms; cần biết trạng thái của các khoảng còn lại.

**Response time giảm thì turnaround chắc chắn giảm?** Không. Một job có thể được chạy sớm rồi bị chia CPU thành nhiều lượt, nên phản hồi đầu đến sớm nhưng hoàn tất muộn hơn.

**CPU utilization gần 100% chứng minh người dùng thấy hệ thống nhanh?** Không. Cần xem job ở ready hay blocked, response/tail latency, throughput và công việc CPU đang làm.

## Đọc tiếp

[Các thuật toán lập lịch cơ bản](/vi/notes/operating-system/scheduling-algorithms/) giữ nguyên một workload rồi thay chính sách để xem từng metric đổi ra sao. Bài [ví dụ lập lịch có lời giải](/vi/notes/operating-system/scheduling-worked-example/) đi qua từng mốc trên timeline.

Nguồn nền: *Operating Systems: Three Easy Pieces*, chương 7, §§7.1–7.2 và §7.6 (bản PDF trong `book-os-network`, PDF pp. 83–94; chương in pp. 1–12). Các metric throughput/utilization và ví dụ có I/O trong bài là phần giải thích bổ sung để nối mô hình với workload thực tế.
