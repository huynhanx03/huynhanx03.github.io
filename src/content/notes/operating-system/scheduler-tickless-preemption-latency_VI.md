---
title: "Preemption, timer tick và độ trễ của scheduler"
category: "Operating System"
tags: ["operating-system", "scheduler", "kernel"]
description: "Theo dấu một tác vụ từ lúc sẵn sàng đến lúc chạy, hiểu tickless và các thành phần tạo nên scheduler latency."
updated: 2026-10-30
translationKey: "operating-system/scheduler-tickless-preemption-latency"
---

Một tác vụ có thể đã **sẵn sàng** mà vẫn chưa được CPU chạy. Scheduler latency là khoảng từ lúc một sự kiện khiến tác vụ đủ điều kiện chạy đến lúc nó thực sự được thực thi. Để hiểu khoảng chờ đó, cần tách ba việc thường bị gộp làm một: timer đánh thức kernel, kernel có thể giành lại CPU hay chưa, và scheduler chọn tác vụ nào tiếp theo.

## Timer tick làm gì?

Ở cách hình dung cổ điển, một timer phát interrupt theo chu kỳ. Mỗi tick cho kernel cơ hội cập nhật thời gian, xử lý timeout và cân nhắc chuyển tác vụ. Nhưng tick không phải scheduler, cũng không phải lời hứa rằng mỗi tác vụ sẽ được chạy trong một chu kỳ. Một tick chỉ là một nguồn sự kiện để kernel xem xét công việc.

Hãy hình dung tác vụ A đang chạy, B đang chờ I/O, còn C đang ngủ đến thời điểm T. Khi I/O hoàn tất, interrupt có thể đánh thức B và đưa B vào hàng đợi runnable. Kernel chỉ chuyển sang B khi đường thực thi cho phép scheduling và chính sách chọn B. Nếu CPU đang xử lý một đoạn không thể preempt, interrupt bị trì hoãn, hoặc tác vụ ưu tiên cao hơn chiếm CPU, B vẫn phải đợi.

```text
I/O hoàn tất ──> B thành runnable ──> kernel tới điểm schedule ──> B được chọn ──> B chạy
                     │                         │
                     └── thời gian chờ ────────┘
```

Vì vậy “tick mỗi 1 ms” không đồng nghĩa “mọi tác vụ chạy trong 1 ms”. Thời gian chạy kế tiếp còn phụ thuộc điểm preemption, thời gian xử lý interrupt, runnable task khác, priority, affinity, lock, quota và trạng thái CPU.

## Tickless giảm tick nào?

Tickless không có nghĩa là CPU không còn timer. Kernel có thể ngừng **scheduler-clock tick định kỳ** khi tick không giúp chọn việc mới, rồi đặt timer cho deadline tiếp theo như timeout hoặc hẹn giờ. Linux có hai chế độ thường cần phân biệt:

- `NO_HZ_IDLE` bỏ tick định kỳ trên CPU đang idle. Điều này giảm interrupt và điện năng, nhưng CPU phải rời trạng thái idle khi có việc đến.
- `NO_HZ_FULL` có thể bỏ scheduler tick trên CPU có một tác vụ runnable duy nhất. Nó giảm nhiễu do tick cho workload chạy dài, nhưng yêu cầu xử lý housekeeping và RCU ở nơi thích hợp; không phải bật lên là CPU hoàn toàn yên tĩnh.

Có một đánh đổi dễ bỏ sót: ngừng tick có thể giảm gián đoạn khi CPU đang chạy, nhưng chuyển vào/ra idle và lập trình lại timer có chi phí. Vì vậy kernel docs lưu ý workload nhạy thời gian có thể bị tăng độ trễ khi đánh thức từ idle; chế độ tickless phù hợp hay không cần đo trên workload thật.

## Tách các nguồn độ trễ

Một phép đo thực tế có thể phân rã gần đúng như sau:

| Khoảng | Câu hỏi cần trả lời |
| --- | --- |
| Đánh thức | Interrupt hoặc timer đến kernel lúc nào? |
| Đường kernel | Có đoạn tắt preemption/interrupt hoặc handler dài nào đang chạy? |
| Hàng đợi | Tác vụ phải chờ task ưu tiên cao hơn, lock owner, hoặc quota nào? |
| Chọn CPU | Affinity, migration hay CPU bận có làm chậm lần chạy đầu? |
| Bắt đầu chạy | Từ lúc wake-up đến instruction đầu tiên mất bao lâu? |

Đừng dùng số lần context switch để thay cho latency. Hai hệ thống có cùng số lần chuyển ngữ cảnh vẫn có thể có thời gian chờ rất khác. Hãy đo phân phối độ trễ, đặc biệt các giá trị p99/p99.9 và cực đại dưới tải; ghi kèm CPU, priority, cgroup, interrupt và trạng thái workload để giải thích đuôi dài.

`perf sched`, tracepoint/ftrace và công cụ eBPF có thể giúp truy dấu thời điểm wake-up, enqueue và switch-in. Tên sự kiện và cách thu thập tùy phiên bản kernel, nên ghi lại phiên bản cùng cấu hình đo.

## Điều cần nhớ

- Timer tick là một sự kiện định kỳ, không phải cam kết lịch chạy.
- Tickless bỏ một số tick định kỳ; timeout, deadline và interrupt khác vẫn tồn tại.
- Preemption chỉ cho kernel cơ hội chuyển CPU; scheduler policy vẫn quyết định ai được chạy.
- Độ trễ phải đo từ mốc sự kiện tới lúc tác vụ bắt đầu chạy, rồi phân loại nguyên nhân.
- `PREEMPT_RT` và `NO_HZ` thay đổi một số nguồn jitter, nhưng không tự biến ứng dụng thành hệ thống có deadline được bảo đảm.

## Tự kiểm tra

**B và C cùng runnable. Vì sao tick đến không chắc B chạy?** Có thể chưa tới điểm scheduling phù hợp, hoặc chính sách/priority chọn C hay một tác vụ khác.

**CPU idle tickless có thể vẫn nhận timer không?** Có. Kernel vẫn cần xử lý deadline và sự kiện đã hẹn; điều bị bỏ là tick scheduler định kỳ không cần thiết.

**Ứng dụng đo thấy wake-up trung bình 50 µs. Điều đó chứng minh deadline 100 µs luôn được giữ?** Không. Trung bình che mất đuôi phân phối, tải cực đại và tình huống hiếm. Cần đặc tả deadline, đo worst-case thực tế và kiểm soát các nguồn blocking.

## Đọc tiếp

Sau khi xác định nơi thời gian bị tiêu tốn, bài [Linux real-time scheduling và giới hạn thực tế](../linux-real-time-scheduling-rt/) giải thích policy, priority và điều kiện cần để giảm độ trễ.

## Nguồn tham khảo

- [Linux kernel: NO_HZ — Reducing Scheduling-Clock Ticks](https://docs.kernel.org/timers/no_hz.html), các chế độ periodic, idle tickless và adaptive ticks.
- [Linux kernel: CPU Isolation](https://docs.kernel.org/admin-guide/cpu-isolation.html), housekeeping và cô lập CPU cho workload nhạy độ trễ.
- [Linux kernel: Real-Time Kernel Configuration](https://docs.kernel.org/next/core-api/real-time/kernel-configuration.html), các đánh đổi cấu hình cần đo theo workload.
