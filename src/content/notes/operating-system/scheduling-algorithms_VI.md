---
title: "FCFS, SJF, STCF và Round Robin"
category: "Operating System"
tags: ["scheduling", "round robin", "operating system"]
description: "Theo dõi FCFS, SJF, STCF và Round Robin trên cùng workload để thấy đánh đổi giữa turnaround, response và chi phí chuyển lượt."
updated: 2026-10-27
translationKey: "operating-system/scheduling-algorithms"
---

Một hàng ready có thể được xử lý theo nhiều cách. Nếu ưu tiên hoàn tất nhanh các job ngắn, một job dài có thể phải chờ. Nếu chia lượt CPU liên tục, mọi job nhận CPU sớm hơn nhưng thời điểm hoàn tất có thể bị kéo dài. Ta sẽ giữ nguyên workload rồi đổi chính sách để nhìn thấy đánh đổi đó.

## FCFS: phục vụ theo thứ tự đến

**First-Come, First-Served (FCFS)**, còn gọi là FIFO, lấy job đến trước chạy trước. Trong mô hình đơn giản, job đang chạy không bị ngắt cho đến khi burst kết thúc. Cách này dễ cài đặt và thứ tự dễ dự đoán.

Điểm yếu lộ ra khi một job dài đứng đầu hàng. Giả sử A cần 100 đơn vị CPU, còn B và C mỗi job cần 10; cả ba đến tại thời điểm 0 theo thứ tự A, B, C. FCFS cho A chạy trước, nên B chỉ hoàn tất ở 110 và C ở 120. Turnaround lần lượt là 100, 110 và 120, trung bình 110. Các job ngắn bị kẹt sau job dài tạo thành **hiệu ứng đoàn xe** (*convoy effect*).

## SJF: job ngắn nhất trước

**Shortest Job First (SJF)** chọn burst CPU ngắn nhất và không preempt. Với một CPU, mọi job đã sẵn sàng cùng lúc, chỉ có CPU burst, và biết chính xác thời lượng, SJF chạy B, C, A. Completion/turnaround là 10, 20, 120; trung bình 50 thay vì 110 của FCFS. Trong đúng mô hình này, xếp burst tăng dần tối thiểu hóa turnaround trung bình.

Kết luận đó phụ thuộc từng giả định. SJF không tự ngắt job đang chạy khi job ngắn mới xuất hiện. Nếu A đến lúc 0 với burst 100, còn B và C đến lúc 10 với burst 10, SJF đã bắt đầu A nên để A chạy hết; B và C vẫn chờ đến 100. Turnaround lần lượt là A=100, B=100, C=110, trung bình khoảng 103,33. Job ngắn đến muộn không thể hưởng lợi nếu policy không preempt.

## STCF: chọn thời gian còn lại ngắn nhất

**Shortest Time-to-Completion First (STCF)**, còn gọi là Preemptive SJF, thêm khả năng preempt. Mỗi khi job mới đến hoặc trạng thái thay đổi, scheduler so thời gian CPU còn lại của các job ready và chọn job có phần còn lại ngắn nhất.

Với workload A(đến 0, cần 100), B(đến 10, cần 10), C(đến 10, cần 10), trace là:

```text
0        10       20       30                           120
|   A    |   B    |   C    |             A              |
```

Đến lúc 10, A còn 90 nhưng B và C mỗi job cần 10, nên A nhường CPU cho B. Sau B, C ngắn hơn A còn lại; cuối cùng A chạy phần còn lại. Turnaround là A=120, B=10, C=20, trung bình 50. Response là A=0, B=0, C=10. Ví dụ này cho thấy một policy có thể vừa giảm turnaround so với SJF khi có job đến muộn, vừa giúp job ngắn nhận CPU sớm.

STCF vẫn cần biết thời lượng còn lại. Hệ điều hành thông thường không có “oracle” biết chính xác chương trình sẽ dùng CPU bao lâu trước lần block hay kết thúc tiếp theo. Vì vậy đây là chính sách đối chứng để hiểu mục tiêu, không phải lời hứa rằng kernel có thể luôn chọn đúng job ngắn nhất.

## Round Robin: chia CPU thành các lượt

**Round Robin (RR)** chạy mỗi job tối đa một quantum rồi đưa job chưa xong về cuối hàng ready. Nếu A, B, C cùng đến và mỗi job cần 5 giây, quantum 1 giây tạo thứ tự `A B C A B C ...`. Các job có cơ hội bắt đầu sớm; trong ví dụ, response là 0, 1, 2 giây, trung bình 1 giây. SJF không preempt cho response 0, 5, 10, trung bình 5 giây.

Đổi lại, mỗi job bị chia thành nhiều lượt. Trong cùng ví dụ, RR hoàn tất ở giây 13, 14, 15, nên turnaround trung bình là 14 giây. SJF hoàn tất ở 5, 10, 15, trung bình 10 giây. RR giúp response tốt nhưng có thể làm turnaround xấu.

Quantum phải tương thích với nhịp timer interrupt của mô hình đang xét. Quantum dài làm RR tiến gần FCFS; quantum quá ngắn khiến hệ thống chuyển ngữ cảnh thường xuyên. Chi phí không chỉ là vài lần lưu/khôi phục register: CPU có thể phải nạp lại cache, TLB và trạng thái dự đoán nhánh hữu ích cho job vừa bị dừng. Tăng quantum làm chi phí chuyển lượt được phân bổ trên nhiều thời gian chạy hơn (*amortization*), nhưng phản hồi cũng chậm hơn.

Nếu có `N` job cùng ready theo một vòng RR, quantum `q`, không tính overhead và chưa có job nào block/kết thúc, job cuối trong hàng chờ khoảng `(N−1)q` trước lượt đầu. Đây là kết quả của mô hình với cùng hàng đợi ban đầu, không phải giới hạn latency cho scheduler thực tế có nhiều ưu tiên và CPU.

## Đưa I/O vào lịch chạy

Process đang chờ I/O ở trạng thái **blocked**, nên không thể dùng CPU. Khi thiết bị hoàn tất, interrupt báo cho kernel; process chuyển về **ready**, rồi scheduler mới có thể chọn nó. Trong thời gian đó, scheduler có thể chạy process khác để CPU và thiết bị làm việc chồng lấp.

Xét A cần năm CPU burst, mỗi burst 10 ms, và giữa bốn burst đầu có I/O 10 ms; B cần 50 ms CPU liên tục. Nếu để A chạy hết trước B, CPU chạy A ở `0–10`, `20–30`, `40–50`, `60–70`, `80–90`; các khoảng giữa chờ I/O làm CPU rỗi. A hoàn tất ở 90 ms; B chạy `90–140` và hoàn tất ở 140 ms.

Nếu scheduler cho B dùng CPU trong lúc A bị block, một trace khả thi của mô hình STCF là:

| Thời gian | CPU | A / thiết bị |
| --- | --- | --- |
| 0–10 | A, burst 1 | A chuyển sang I/O ở 10 |
| 10–20 | B | A chờ I/O |
| 20–30 | A, burst 2 | A chuyển sang I/O ở 30 |
| 30–40 | B | A chờ I/O |
| 40–50 | A, burst 3 | A chuyển sang I/O ở 50 |
| 50–60 | B | A chờ I/O |
| 60–70 | A, burst 4 | A chuyển sang I/O ở 70 |
| 70–80 | B | A chờ I/O |
| 80–90 | A, burst 5 | A hoàn tất CPU |
| 90–100 | B | B hoàn tất; A đã xong |

CPU bận liên tục từ 0 đến 100 ms; các I/O của A chồng lên thời gian B chạy. Điều này giải thích vì sao workload có I/O không nên được xem như một lần CPU dài duy nhất: process có thể luân phiên giữa ready, running và blocked. Lịch trong bảng dùng burst và thời lượng I/O đã biết để minh họa nguyên lý; scheduler thật không có trước lịch tương lai hoàn hảo như vậy.

## Vì sao chương sau cần MLFQ?

SJF/STCF cần biết độ dài burst trong tương lai; RR phản hồi nhanh nhưng kéo dài turnaround. Hệ điều hành phổ thông thường không biết chính xác job sẽ chạy bao lâu, nên cần suy ra đặc điểm từ hành vi đã quan sát. **Multi-level feedback queue (MLFQ)** giải quyết bài toán đó bằng lịch sử sử dụng CPU và quy tắc điều chỉnh ưu tiên; xem [cách MLFQ cập nhật ưu tiên và ngăn starvation](/vi/notes/operating-system/mlfq-priority-boost-and-feedback/). MLFQ thuộc chương tiếp theo của OSTEP, không phải một biến thể được chứng minh trong chương thuật toán cơ bản này.

| Chính sách | Mục tiêu nổi bật trong mô hình | Giới hạn chính |
| --- | --- | --- |
| FCFS | Đơn giản, theo thứ tự đến | Job dài đầu hàng tạo convoy |
| SJF | Turnaround trung bình thấp khi cùng đến và biết burst | Không preempt; burst tương lai thường chưa biết |
| STCF | Turnaround tốt khi arrival khác nhau và biết thời gian còn lại | Cần oracle và cơ chế preemption |
| RR | Response sớm cho các job đang hoạt động | Quantum quá ngắn tốn overhead; turnaround có thể tăng |

## Tự kiểm tra

**A đang chạy thì job B ngắn hơn đến. SJF có tự chuyển sang B không?** Không. SJF là non-preemptive; STCF mới so sánh phần còn lại rồi có thể ngắt A.

**RR với quantum ngắn hơn luôn làm mọi metric tốt hơn?** Không. Response có thể cải thiện, nhưng số lần chuyển ngữ cảnh tăng và turnaround có thể xấu đi.

**Process vừa hoàn tất I/O có được CPU ngay không?** Không nhất thiết. Nó chuyển từ blocked sang ready; scheduler vẫn phải chọn nó theo policy và trạng thái hệ thống.

Nguồn nền: *Operating Systems: Three Easy Pieces*, chương 7, §§7.1–7.10 (PDF pp. 83–94; chương in pp. 1–12), đặc biệt Figures 7.1–7.9. Phần bài tập cuối chương đã đọc nhưng chưa chạy simulator.
