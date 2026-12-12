---
title: "Ví dụ lập lịch: tự tính response và turnaround"
category: "Operating System"
tags: ["scheduling", "fcfs", "round robin", "metrics"]
description: "Tính từng mốc trên trace FCFS, SJF, STCF, Round Robin và workload có I/O; kiểm tra giả định trước khi so kết quả."
updated: 2026-10-29
translationKey: "operating-system/scheduling-worked-example"
---

Ta sẽ dùng cùng một job theo nhiều chính sách rồi tính thời điểm bắt đầu, thời điểm kết thúc và thời gian chờ. Trong các trace CPU-only dưới đây, một đơn vị thời gian là một đơn vị CPU; bỏ qua context-switch cost; chỉ có một CPU. Các điều kiện này giúp phép tính đọc được. Khi thêm thời điểm đến hoặc I/O, phải tính lại trạng thái thay vì áp công thức cũ một cách máy móc.

Với mỗi job:

```text
response   = first_run - arrival
turnaround = finish - arrival
ready_wait = tổng thời gian job ready nhưng chưa được chạy
```

## Cùng đến lúc 0: FCFS và SJF

Giả sử A cần 100 đơn vị CPU, B cần 10, C cần 10. Cả ba đến lúc 0 theo thứ tự A, B, C.

### FCFS

```text
0                                100       110       120
|                A                |    B    |    C    |
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 100 | 0 | 100 | 0 |
| B | 100 | 110 | 100 | 110 | 100 |
| C | 110 | 120 | 110 | 120 | 110 |

Turnaround trung bình là `(100+110+120)/3 = 110`. B và C đều ngắn, nhưng phải chờ A hoàn tất trước khi được chạy.

### SJF không preempt

SJF sắp theo burst tăng dần: B, C, A.

```text
0       10       20                                                       120
|   B    |   C    |                          A                              |
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| B | 0 | 10 | 0 | 10 | 0 |
| C | 10 | 20 | 10 | 20 | 10 |
| A | 20 | 120 | 20 | 120 | 20 |

Turnaround trung bình là `(10+20+120)/3 = 50`; response trung bình cũng là 10. SJF giảm turnaround trung bình trong workload này, nhưng A phải chờ 20 đơn vị mới được chạy. Kết luận tối ưu của SJF chỉ áp dụng khi mọi job cùng sẵn sàng, biết trước burst, chạy trên một CPU và không có ràng buộc khác.

## Đổi thời điểm đến: SJF không đủ, STCF có thể preempt

Giữ burst như ví dụ trên, nhưng A đến lúc 0; B và C đến lúc 10. Non-preemptive SJF đã bắt đầu A nên không được ngắt nó:

```text
0                 100       110       120
|        A         |    B    |    C    |
          B, C đến lúc 10
```

Turnaround: A=`100−0=100`, B=`110−10=100`, C=`120−10=110`; trung bình `310/3 ≈ 103,33`. Response: A=0, B=`100−10=90`, C=`110−10=100`.

**STCF** chọn thời gian còn lại ngắn nhất và preempt A khi B, C đến:

```text
0       10       20       30                                                   120
|   A    |   B    |   C    |                       A                            |
          B, C đến
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 120 | 0 | 120 | 20 |
| B | 10 | 20 | 0 | 10 | 0 |
| C | 20 | 30 | 10 | 20 | 10 |

Turnaround trung bình là `(120+10+20)/3 = 50`. B đến ở 10 và được chạy ngay; C đã sẵn sàng cùng lúc nhưng đợi B dùng CPU 10 đơn vị. A hoàn tất muộn hơn SJF, nhưng turnaround trung bình của cả nhóm thấp hơn vì hai job ngắn không phải đứng sau toàn bộ 100 đơn vị của A.

## Cùng đến lúc 0: Round Robin đổi response lấy lượt công bằng hơn

Cho A, B, C mỗi job cần 5 giây, cùng đến lúc 0. RR dùng quantum 1 giây; bỏ qua thời gian chuyển ngữ cảnh:

```text
0 A 1 B 2 C 3 A 4 B 5 C 6 A 7 B 8 C 9 A 10 B 11 C 12 A 13 B 14 C 15
```

Response lần lượt là A=0, B=1, C=2 giây; trung bình 1 giây. Completion/turnaround là A=13, B=14, C=15; trung bình 14 giây. Với SJF, response là 0, 5, 10, trung bình 5; turnaround là 5, 10, 15, trung bình 10. RR cho mỗi job cơ hội chạy sớm, nhưng trong ví dụ này tất cả hoàn tất muộn hơn.

### Quantum quyết định lượt đầu của job cuối

Giả sử có `N` job đều đã ready lúc 0, nằm trong hàng đợi theo thứ tự `J₁, J₂, …, Jₙ`; mỗi job chạy lâu hơn một quantum và chưa job nào block hay kết thúc. Bỏ qua chi phí chuyển ngữ cảnh. Trong lượt đầu, timeline là:

```text
J₁: [0, q)   J₂: [q, 2q)   J₃: [2q, 3q)   …   Jₙ: [(N−1)q, Nq)
```

Job `Jₖ` bắt đầu lần đầu ở `t = (k−1)q`, nên `response = first_run − arrival = (k−1)q`. Job cuối hàng đợi có response lớn nhất trong nhóm: `(N−1)q`. Chẳng hạn, với bốn job và `q=2`, job cuối bắt đầu ở `t=6`; tăng quantum lên `q=4` đẩy lượt đầu đó tới `t=12`. Trong mô hình này, tăng quantum làm worst-case response tăng tuyến tính, còn quantum nhỏ hơn cho các job lượt đầu sớm hơn nhưng tạo nhiều lần chuyển lượt hơn.

Công thức này không phải giới hạn cho mọi workload: nó giả định `N` job đã sẵn sàng theo thứ tự đó, tất cả job đứng trước dùng hết quantum, một CPU, không I/O và không tính chi phí chuyển ngữ cảnh. Job ngắn kết thúc sớm sẽ nhường lượt trước `q`; chi phí switch, job mới đến, ưu tiên và nhiều CPU đều làm trace thực đổi khác. Bài tập Chương 7 hỏi người học tự suy ra xu hướng này theo quantum và số job; ví dụ trên giải bằng mô hình hàng đợi, không phải kết quả chạy simulator.

## Cho một job block vì I/O

Giả sử A đến lúc 0, cần năm CPU burst 10 ms và chờ I/O 10 ms giữa bốn burst đầu. B đến lúc 0 và cần 50 ms CPU liên tục.

Nếu scheduler để A chạy cho tới khi hoàn thành CPU trước, CPU rỗi trong bốn lần A chờ thiết bị:

```text
CPU:  A[0–10]  idle[10–20]  A[20–30]  idle[30–40]  A[40–50]
      idle[50–60]  A[60–70]  idle[70–80]  A[80–90]  B[90–140]
I/O:           A[10–20]              A[30–40]              A[50–60]
               A[70–80]
```

A hoàn tất CPU ở 90 ms; B hoàn tất ở 140 ms. CPU đã rỗi 40 ms trong khi thiết bị làm việc. Trong trace xen kẽ, scheduler chạy B khi A bị block:

```text
CPU:  A[0–10] B[10–20] A[20–30] B[30–40] A[40–50]
      B[50–60] A[60–70] B[70–80] A[80–90] B[90–100]
I/O:           A[10–20]         A[30–40]         A[50–60]         A[70–80]
```

A hoàn tất ở 90 ms và B ở 100 ms; CPU không rỗi. Trong trace thứ hai, B có ready waiting 50 ms: 10 ms trước lượt đầu và bốn khoảng 10 ms khi A chạy. Turnaround của B=`50 CPU + 50 ready wait = 100 ms`. A có 50 ms CPU và 40 ms I/O, nên hoàn tất sau 90 ms.

Sự khác biệt không đến từ việc CPU chạy nhanh hơn. Scheduler dùng khoảng A đang blocked để làm công việc hữu ích của B. Khi I/O hoàn tất, A trở thành ready; nó không tự động chiếm CPU nếu policy chưa chọn nó.

## Tự giải bài tập lập lịch trong sách

Các phép tính dưới đây giả sử mọi job đến lúc 0, một CPU và không tính context-switch cost. Với hàng đợi RR ban đầu, thứ tự là `J₀, J₁, J₂`. `R/T` trong bảng là response/turnaround của từng job.

| Bài | Chính sách và burst | R/T của J₀, J₁, J₂ | Trung bình response / turnaround |
| --- | --- | --- | --- |
| 1 | FIFO hoặc SJF; `200, 200, 200` | `0/200`, `200/400`, `400/600` | `200 / 400` |
| 2 | FIFO hoặc SJF; `100, 200, 300` | `0/100`, `100/300`, `300/600` | `133⅓ / 333⅓` |
| 3 | RR, `q=1`; `100, 200, 300` | `0/298`, `1/499`, `2/500` | `1 / 432⅓` |

Ở bài 1, SJF không có job ngắn hơn để đưa lên trước nên cùng thứ tự với FIFO. Ở bài 2, danh sách đưa vào đã tăng dần theo burst; vì vậy FIFO tình cờ cũng chạy đúng thứ tự SJF. Nếu đổi thứ tự FIFO thành `300, 100, 200`, SJF sẽ xếp lại và các mốc của từng job thay đổi. Ở bài 3, lượt đầu của RR cho response `0,1,2`; sau khi J₀ hoàn tất ở `t=298`, J₁ và J₂ luân phiên cho tới khi kết thúc ở `t=499` và `t=500`. RR giúp hai job sau được chạy sớm nhưng làm turnaround lớn trong trace này.

**Bài 4 — Khi nào SJF và FIFO cho cùng turnaround?** Khi thứ tự FIFO vốn đã là một thứ tự SJF hợp lệ: burst không giảm theo thứ tự đến, với cùng cách xử lý các job bằng nhau. Trường hợp mọi job có cùng độ dài là ví dụ đơn giản. Nếu FIFO đặt job dài trước job ngắn, thứ tự hoàn tất thường khác.

**Bài 5 — Khi nào response của SJF và RR trùng nhau?** Một điều kiện đủ dễ kiểm tra là mọi job đến cùng lúc, thứ tự hàng đợi RR ban đầu đã là thứ tự ngắn trước dài của SJF, và `q` ít nhất bằng burst dài nhất. Khi ấy mỗi job hoàn tất trong lượt RR đầu tiên, nên RR suy biến thành FIFO và hai policy bắt đầu từng job ở cùng mốc. Đây là điều kiện đủ trong mô hình này, không phải điều kiện duy nhất có thể tạo ra các con số trùng nhau.

**Bài 6 — Burst dài hơn ảnh hưởng response của SJF ra sao?** Nếu các job đều sẵn sàng lúc 0 và được xếp theo burst tăng dần, thì `response(Jₖ) = Σ burst(Jᵢ)` với `i < k`. Tăng burst của một job làm response của các job đứng sau tăng theo; tăng mỗi burst đứng trước thêm `Δ` làm response của job thứ `k` tăng `(k−1)Δ`. Burst của một job không làm thay đổi response của chính nó trong SJF non-preemptive, nhưng làm tăng thời gian chờ của các job sau.

Bài 7 về quantum và số job được giải ở mục ngay phía trên. Các câu trả lời là phép tính theo trace, không phải output simulator. Người học có thể tự kiểm tra thêm bằng [mã scheduler.py](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched/scheduler.py) và [hướng dẫn bài tập](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched/README.md); các cờ và input cụ thể có thể khác theo phiên bản checkout.

## Tự kiểm tra bằng cách đổi một điều kiện

**Giữ ba job A=100, B=10, C=10 nhưng cho B, C đến ở 10. Vì sao turnaround trung bình của SJF và STCF khác?** SJF không preempt A đã chạy, nên turnaround là 100, 100, 110, trung bình 103,33. STCF ngắt A, chạy B rồi C, sau đó tiếp tục A; turnaround là 120, 10, 20, trung bình 50. A một mình hoàn tất muộn hơn trong STCF, nhưng hai job ngắn được phục vụ sớm.

**RR quantum giảm một nửa thì mọi job sẽ hoàn tất sớm hơn một nửa?** Không. Trong workload trên, quantum nhỏ hơn thường cho thêm lượt đầu sớm hơn, nhưng số lần chuyển ngữ cảnh tăng. Completion phụ thuộc toàn bộ burst, thứ tự, overhead và các job khác.

**Một process mất 10 ms trên đồng hồ nhưng dùng CPU 3 ms và block I/O 5 ms. Ready waiting là bao nhiêu?** `10−3−5=2 ms`, nếu các khoảng này bao phủ toàn bộ thời gian sau arrival và không có thời gian khác.

## Đọc tiếp

[Các thuật toán lập lịch cơ bản](/vi/notes/operating-system/scheduling-algorithms/) giải thích quy tắc FCFS/SJF/STCF/RR và giới hạn của chúng; [mục tiêu lập lịch](/vi/notes/operating-system/scheduling-goals/) định nghĩa metric và trạng thái cần ghi khi tự vẽ trace.

Nguồn nền: *Operating Systems: Three Easy Pieces*, chương 7, §§7.1–7.9 (PDF pp. 83–92; chương in pp. 1–10), Figures 7.1–7.9. Các câu 1–7 của bài tập trên PDF p. 94 được giải theo mô hình trace; simulator chưa chạy.
