---
title: "Linux real-time scheduling và giới hạn thực tế"
category: "Operating System"
tags: ["linux", "scheduler", "realtime"]
description: "Phân biệt FIFO, RR và deadline scheduling; hiểu budget, blocking và các điều kiện để giữ deadline."
updated: 2026-10-30
translationKey: "operating-system/linux-real-time-scheduling-rt"
---

Trong hệ thống thời gian thực, câu hỏi quan trọng không chỉ là “tác vụ nào chạy trước?” mà là “công việc có hoàn tất trước hạn trong những điều kiện đã nêu không?”. **Real-time mô tả yêu cầu về thời điểm; nó không có nghĩa là xử lý nhanh tuyệt đối.** Một hệ thống chậm nhưng luôn nằm trong giới hạn có thể đáp ứng yêu cầu tốt hơn một hệ thống thường rất nhanh nhưng đôi khi trễ không dự đoán được.

## Ba policy, ba cách chọn việc

Linux gắn policy scheduler với từng thread. Các policy không giống nhau chỉ vì đều có chữ “ưu tiên”.

| Policy | Cách chọn | Điểm phải kiểm soát |
| --- | --- | --- |
| `SCHED_FIFO` | Chạy thread runnable có RT priority cao nhất; cùng mức ưu tiên thì theo hàng đợi, không tự chia quantum. | Thread không block, yield hay kết thúc có thể chiếm CPU rất lâu. |
| `SCHED_RR` | Giống FIFO, nhưng các thread cùng RT priority lần lượt nhận quantum. | Quantum chỉ luân phiên cùng mức; thread ưu tiên cao hơn vẫn có thể chiếm CPU. |
| `SCHED_DEADLINE` | Chọn theo deadline tuyệt đối sớm nhất trong nhóm deadline; mỗi thread có budget runtime trong một period. | Cần admission test, budget đúng và bound cho thời gian chờ lock/I/O. |

Trên Linux, RT priority của FIFO/RR thường nằm từ 1 đến 99; số lớn hơn là ưu tiên cao hơn. Deadline policy có quy tắc riêng và được cấu hình bằng `sched_setattr`, không phải bằng cách gán một con số RT priority.

## FIFO và RR qua một lịch chạy

Giả sử A và B cùng priority, cả hai runnable. A chạy trước. Với FIFO, A giữ CPU cho tới khi block/yield/kết thúc hoặc một thread ưu tiên cao hơn chen vào; B không được quantum tự động chỉ vì đã chờ lâu. Với RR, khi quantum của A hết, A chuyển xuống cuối hàng đợi cùng priority và B có lượt.

Đổi B thành priority cao hơn A thì cả FIFO lẫn RR cho phép B preempt A khi B runnable. Do đó “RR công bằng” chỉ đúng trong nhóm cùng priority; nó không bảo vệ thread thấp khỏi một RT thread cao chạy liên tục.

```text
Cùng priority, FIFO:  A ────────────────────────> block/yield
                      B chờ cho tới lúc đó

Cùng priority, RR:    A ── quantum ──> B ── quantum ──> A ...
```

Một vòng lặp vô hạn không block trong `SCHED_FIFO` có thể làm các thread thường đói CPU. Hãy giới hạn quyền cấp RT priority và chuẩn bị đường phục hồi từ console/service khác. Linux có giới hạn tài nguyên như `RLIMIT_RTTIME`, nhưng giới hạn đó không sửa một thuật toán không nhường CPU.

## Runtime, deadline và period

Với `SCHED_DEADLINE`, cấu hình thường được mô hình hóa bằng ba đại lượng:

- **Runtime (R):** lượng CPU time được cấp cho mỗi job.
- **Deadline (D):** khoảng từ lúc job được phát hành tới hạn hoàn tất.
- **Period (T):** khoảng tối thiểu/chu kỳ phát hành các job tiếp theo.

Linux hiện thực policy này bằng GEDF (Global Earliest Deadline First) cùng CBS (Constant Bandwidth Server): deadline sớm hơn được ưu tiên, còn CBS giữ mỗi thread trong budget đã cấp. Đây là policy scheduling riêng và có ưu tiên cao hơn các policy thông thường/RT khác theo hợp đồng Linux. Kernel yêu cầu `R ≤ D ≤ T`. Ví dụ một vòng điều khiển phát hành mỗi 10 ms, cần tối đa 1.2 ms CPU và phải xong trong 5 ms có thể được mô tả bằng `R=2 ms, D=5 ms, T=10 ms`. Budget 2 ms có dư địa so với nhu cầu dự kiến; tỷ lệ `R/T = 0.2` tương đương 20% một CPU trong mô hình đơn giản.

Đó chưa phải bằng chứng deadline chắc chắn được giữ. Runtime phải phản ánh WCET hợp lý, tập workload phải qua admission test, và thời gian block vì mutex, page fault, I/O, interrupt hoặc firmware phải có giới hạn. Nếu job tiêu hết budget trước period kế tiếp, kernel throttle nó thay vì cho chạy vô hạn. Admission test cũng chỉ xét mô hình scheduler và tài nguyên mà kernel quản lý; nó không thể biến giả định sai về chương trình thành sự thật.

## Priority inversion và blocking

Một RT thread ưu tiên cao có thể chờ mutex đang do thread thấp giữ. Nếu thread trung bình liên tục chiếm CPU, thread thấp không chạy để nhả mutex, nên thread cao bị chặn gián tiếp. Priority inheritance có thể tạm nâng ưu tiên chủ lock để nó hoàn tất critical section, nhưng chỉ xử lý chuỗi lock được cơ chế hỗ trợ. Nó không đặt giới hạn lên I/O, page fault hay critical section không bị giới hạn.

Với workload nhạy deadline, hãy làm rõ ai sở hữu từng lock, giữ lock trong bao lâu, có thể block ở đâu và cách hệ thống xử lý chủ lock chết. Tránh cấp phát, I/O đồng bộ, logging chặn hoặc chờ không giới hạn trong đoạn tới hạn; khóa trang bộ nhớ và pre-fault có thể cần thiết sau khi đo đúng đường chạy.

## Xây dựng và kiểm tra một deadline

1. Ghi chu kỳ phát hành, hạn hoàn tất và thời gian CPU cần cho mỗi loại job.
2. Đo phân phối thời gian thực thi dưới tải xấu, rồi đặt budget dựa trên bound có cơ sở thay vì thời gian trung bình.
3. Liệt kê mọi điểm block: mutex, I/O, page fault, interrupt và quota.
4. Chọn policy, quyền và CPU affinity; để lại CPU/đường điều khiển cho housekeeping và phục hồi.
5. Đo từ thời điểm release tới completion, gồm tail latency và số lần miss deadline; thử khi hệ thống bận và có lỗi.

`PREEMPT_RT` làm nhiều đường kernel preemptible hơn và thay đổi xử lý interrupt/lock, nhưng không tự bảo đảm hạn cho ứng dụng. Bảo đảm chỉ hợp lệ với workload, kernel, driver, firmware, cấu hình và giả định thời gian đã được phân tích.

## Tự kiểm tra

**`SCHED_RR` bảo đảm mọi thread đều chạy trong thời gian hữu hạn?** Không nếu thread RT priority cao hơn liên tục runnable; quantum chỉ chia lượt giữa các thread cùng priority.

**`R/T=20%` chứng minh deadline đáp ứng?** Không. Đây là tỷ lệ budget/period; còn phải xét admission, WCET, blocking và tải tranh chấp.

**Priority inheritance làm mutex không còn gây trễ?** Không. Nó giúp chủ lock được chạy để nhả lock, nhưng không xóa critical section dài hoặc những nguồn block khác.

## Đọc tiếp

Để tìm phần trễ xảy ra trước lần chạy đầu, xem [Preemption, timer tick và độ trễ của scheduler](../scheduler-tickless-preemption-latency/). Cơ chế priority inheritance được minh họa riêng ở bài [Priority inversion và tranh chấp lock](../priority-inversion-and-lock-contention/).

## Nguồn tham khảo

- [`sched(7)` — Linux manual pages](https://man7.org/linux/man-pages/man7/sched.7.html), FIFO/RR, `SCHED_DEADLINE`, runtime/deadline/period, admission và giới hạn RT.
- [`sched_setattr(2)` — Linux manual pages](https://man7.org/linux/man-pages/man2/sched_setattr.2.html), cấu hình deadline và các trường scheduler.
- [Linux kernel: Real-Time Theory of Operation](https://docs.kernel.org/core-api/real-time/theory.html), PREEMPT_RT, lock và priority inheritance.

