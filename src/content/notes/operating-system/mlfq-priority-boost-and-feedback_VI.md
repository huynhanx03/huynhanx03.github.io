---
title: "MLFQ: feedback, priority boost và đoán workload"
category: "Operating System"
tags: ["operating-system", "scheduling", "mlfq"]
description: "Hiểu cách MLFQ điều chỉnh ưu tiên theo hành vi CPU, giới hạn của heuristic và cách ngăn starvation."
updated: 2026-10-29
translationKey: "operating-system/mlfq-priority-boost-and-feedback"
---

Multi-Level Feedback Queue (MLFQ) chia runnable jobs vào nhiều queue ưu tiên. Job mới thường được ưu tiên cao để cải thiện response time; khi dùng hết tổng CPU allotment ở một mức, nó bị hạ xuống queue thấp hơn. Một job có thể nhường CPU sớm để chờ I/O, nhưng thời gian CPU đã dùng vẫn phải được cộng dồn; nếu xóa lịch sử sau mỗi lần nhường, job có thể giữ ưu tiên cao bằng cách lách luật.

## Scheduler học từ hành vi

MLFQ không cần biết trước job ngắn hay dài. Nó cập nhật ưu tiên dựa trên cách job sử dụng CPU gần đây. Điều này giúp phản hồi tốt với workload hỗn hợp nhưng cũng khiến job có thể “gaming” scheduler bằng cách nhường CPU sát cuối quantum.

## Quantum khác allotment: theo dõi một job cố lách luật

Ta dùng mô hình minh họa một CPU, ba queue `Q2 > Q1 > Q0`, chọn queue cao nhất đang có job ready và round-robin trong cùng queue. Job mới vào Q2. Ở Q2, quantum là 5 ms, còn **allotment** là tổng 10 ms CPU trước khi bị hạ mức. Bỏ qua chi phí chuyển ngữ cảnh; chưa có boost trong đoạn thời gian này.

Quantum quyết định khi nào nhường lượt cho job cùng mức. Allotment quyết định khi nào mất mức ưu tiên. Hai đại lượng có thể bằng nhau trong một cấu hình, nhưng không phải cùng khái niệm.

| Lượt chạy của A ở Q2 | CPU dùng trong lượt | CPU cộng dồn ở Q2 | Kết quả |
| --- | --- | --- | --- |
| 1 | 4 ms rồi chờ I/O | 4 ms | Còn 6 ms allotment |
| 2, sau khi I/O xong | 4 ms rồi chờ I/O | 8 ms | Còn 2 ms allotment |
| 3 | 2 ms | 10 ms | Hạ xuống Q1, dù quantum lượt này chưa hết |

Thời gian bị block vì I/O không tính vào CPU đã dùng. Một scheduler sai, đặt lại bộ đếm sau mỗi lần A nhường trước 5 ms, sẽ không bao giờ thấy A dùng hết quantum. Cộng dồn giữ invariant: trước một lần reset/boost theo policy, A không thể tiêu hơn allotment Q2 mà vẫn ở Q2. Đây là quy tắc sửa cuối cùng trong OSTEP §8.4, thay cho quy tắc ban đầu “nhường sớm thì giữ ưu tiên”.

Bây giờ thay A bằng B chỉ cần 3 ms CPU rồi hoàn tất. B mới đến vào Q2 và kết thúc trước khi bị hạ mức. Scheduler không biết B ngắn từ trước; nó cho B thử ở ưu tiên cao rồi dùng lượng CPU quan sát được để điều chỉnh. Lịch sử chỉ là dự đoán: job đã chạy lâu vẫn có thể chuyển sang giai đoạn tương tác.

### Job ngắn được thử ở queue ưu tiên cao

Giả sử A đã chạy lâu và đang ở Q0. Tại `t = 100 ms`, B đến và cần tổng cộng 20 ms CPU. Dùng mô hình đơn giản của sách: một CPU, mỗi lượt ở Q2 và Q1 dài 10 ms, B được đưa vào Q2, overhead bằng không và không có job ưu tiên cao hơn khác.

| Thời gian | Job được chạy | Queue | Kết quả |
| --- | --- | --- | --- |
| `[100, 110)` | B | Q2 | Dùng hết lượt, hạ xuống Q1 |
| `[110, 120)` | B | Q1 | Hoàn tất trước khi xuống Q0 |
| từ `120` trở đi | A | Q0 | A tiếp tục sau khi B hoàn tất |

MLFQ không biết trước B sẽ cần đúng 20 ms. Nó cho job mới cơ hội chạy ở mức cao; job ngắn có thể kết thúc sớm, còn job dài sẽ dần bị hạ mức. Đây là cách **xấp xỉ SJF** khi thời gian chạy chưa biết, không phải SJF: một job dài vẫn có thể tạm thời đẩy job thấp hơn phải chờ.

### I/O trả job về ready, nhưng không xóa CPU allotment

Hình 8.4 minh họa job tương tác B dùng khoảng 1 ms CPU rồi chờ I/O; khi I/O hoàn tất, B trở lại hàng đợi ready. Quy tắc ban đầu trong sách giữ B ở cùng mức nếu nó nhường trước khi hết quantum. Nhưng không được hiểu điều đó là “mỗi lần I/O thì bộ đếm CPU về 0”: quy tắc cuối cùng cộng dồn allotment ở từng mức để ngăn job cố tình phát I/O nhằm giữ ưu tiên.

Với quantum Q2 là 5 ms và allotment Q2 là 10 ms, mười lần chạy 1 ms mỗi lần sẽ tiêu hết allotment Q2. Thời gian blocked vì I/O không tính vào 10 ms, nhưng các lần CPU trước đó vẫn được cộng dồn; lần chạy thứ mười đưa B xuống Q1. Như vậy job tương tác vẫn được phục vụ nhanh theo từng đợt ngắn, nhưng việc nhường CPU không tạo ra ưu tiên vô hạn.

## Priority boost và starvation

Nếu job dài luôn bị việc ngắn mới đến đẩy xuống, nó có thể chờ quá lâu. Priority boost định kỳ đưa jobs lên queue cao hơn, giúp job thấp có cơ hội chạy và làm scheduler quên hành vi quá xa trong quá khứ. Boost quá thường xuyên làm giảm phân biệt workload; quá thưa dễ gây starvation.

Quantum thường tăng ở queue ưu tiên thấp để giảm overhead context switch cho CPU-bound job. Tham số cần cân bằng response time, throughput và fairness; một thuật toán MLFQ không có một cấu hình tối ưu cho mọi tải.

## Tự dùng simulator MLFQ của OSTEP

Simulator `mlfq.py` nhận mỗi job theo dạng `thời_điểm_đến, tổng_CPU_cần, tần_suất_IO`. Giá trị cuối bằng `0` nghĩa là job không phát I/O. `-n` đặt số queue, `-q` đặt quantum chung, `-a` đặt allotment theo số quantum, `-s` cố định seed ngẫu nhiên, còn `-c` in trace và thống kê để đối chiếu sau khi tự giải.

Để tạo hai job ngắn, hai queue và lặp lại được cùng một workload:

```sh
./mlfq.py -n 2 -j 2 -m 8 -s 7 -c
```

Đây là workload ngẫu nhiên có thể có I/O. Nếu cần chắc chắn không có I/O, khai báo job tường minh:

```sh
./mlfq.py -n 2 -q 4 -a 1 -l 0,6,0:0,3,0 -c
```

### Bài tập mẫu: hai job, hai queue, không I/O

Để luyện đúng dạng bài tập 1 trong sách, dùng seed cố định và workload ngắn:

```sh
./mlfq.py -n 2 -j 2 -m 8 -M 0 -q 2 -s 7 -c
```

Theo công thức sinh job trong mã `mlfq.py`, seed 7 cho Job 0 cần 3 ms CPU và Job 1 cần 5 ms; với hai lượt sinh `ioFreq` của seed này, cả hai nhận giá trị 0 nên không phát I/O. Hai job cùng đến ở `t=0`, bắt đầu tại queue cao `Q1`; quantum 2 ms và allotment một quantum khiến mỗi job dài hơn 2 ms bị hạ xuống `Q0` sau lượt đầu.

| Khoảng thời gian | Job và queue | Vì sao lịch chuyển như vậy? |
| --- | --- | --- |
| `[0, 2)` | Job 0, `Q1` | Hết allotment ở mức cao; còn 1 ms nên xuống `Q0`. |
| `[2, 4)` | Job 1, `Q1` | Hết allotment ở `Q1`; còn 3 ms nên xuống `Q0` sau Job 0. |
| `[4, 5)` | Job 0, `Q0` | Chạy 1 ms còn lại và hoàn tất. |
| `[5, 7)` | Job 1, `Q0` | Dùng hết quantum nhưng đang ở queue thấp nhất; simulator làm mới quantum rồi giữ job tại `Q0`. |
| `[7, 8)` | Job 1, `Q0` | Chạy 1 ms cuối và hoàn tất. |

Response time là lúc bắt đầu chạy trừ lúc đến: Job 0 là 0 ms, Job 1 là 2 ms. Turnaround time là lúc hoàn tất trừ lúc đến: lần lượt 5 ms và 8 ms. Trung bình là 1 ms response và 6.5 ms turnaround. Đây là trace tự suy ra từ seed và các quy tắc trong mã nguồn; chưa chạy `mlfq.py`. `-M 0` dựa trên cách phiên bản simulator này tính `ioFreq`; nếu muốn bảo đảm tuyệt đối theo một workload đã biết, dùng danh sách `-l` với trường I/O bằng 0 như ví dụ phía trên.

### Tái tạo các ví dụ chính trong chương

Các lệnh dưới đây dùng cùng mô hình của sách. Với ví dụ có nhiều lựa chọn hợp lý, chúng tái tạo cơ chế và thứ tự sự kiện chứ không khẳng định mọi chi tiết đồ thị trùng tuyệt đối với hình gốc.

| Ví dụ | Lệnh | Điều cần quan sát |
| --- | --- | --- |
| Hình 8.2: một job CPU-bound | `./mlfq.py -n 3 -q 10 -l 0,200,0 -c` | Job đi từ `Q2` xuống `Q1`, rồi `Q0`; ở queue thấp nhất, nó tiếp tục nhận quantum mới cho tới khi xong. |
| Hình 8.3: job ngắn đến muộn | `./mlfq.py -n 3 -q 10 -l 0,180,0:100,20,0 -c` | Job 1 bắt đầu ở queue cao khi đến `t=100`, hoàn tất trong hai quantum trước khi job 0 ở queue thấp được chạy lại. |
| Hình 8.4: job tương tác và job CPU-bound | `./mlfq.py -n 3 -q 10 -i 5 -S -l 0,200,0:0,200,1 -c` | Hình này minh họa quy tắc ban đầu 4b: `-S` giữ job 1 ở queue cao sau mỗi lần I/O. Quy tắc accounting cuối chương sửa điểm yếu này; bỏ `-S` để xem job cuối cùng bị hạ queue. |
| Hình 8.5: starvation và priority boost | Chạy `./mlfq.py -n 3 -q 10 -i 1 -S -l 0,220,0:100,200,1:100,200,1 -c`, rồi chạy lại với `-B 50` trước `-c`. | `-S` giữ hai job tương tác ở queue cao như quy tắc ban đầu trong hình. Không boost thì job 0 ở thấp có thể đói CPU trong khoảng quan sát; boost mỗi 50 ms đưa job dài về mức cao để có lượt chạy. Đây là workload tái hiện cơ chế, không phải tham số được ghi đầy đủ trong hình sách. |
| Hình 8.6: gaming trước và sau khi sửa accounting | Dùng lệnh gaming ở mục kế tiếp; chạy một bản có `-S` và một bản bỏ `-S`. | `-S` bật quy tắc cũ: I/O đặt lại allotment để job giữ mức cao. Bỏ `-S` giữ accounting tích lũy nên job bị hạ queue dù chia CPU thành nhiều đợt ngắn. |
| Hình 8.7: quantum dài hơn ở queue thấp | `./mlfq.py -n 3 -Q 10,20,40 -A 1,1,1 -l 0,200,0:0,200,0 -c` | Hai job luân phiên với quantum 10 ms tại `Q2`, 20 ms tại `Q1`, rồi 40 ms tại `Q0`. |

Hình 8.1 chỉ vẽ một trạng thái hàng đợi đã có job ở nhiều mức; simulator không có tham số để khởi tạo trực tiếp trạng thái tùy ý đó. Hãy dùng các lệnh có job mới đến ở queue cao để quan sát riêng hai luật: queue cao hơn luôn được chọn trước, còn các job cùng queue chia lượt Round Robin.

Đọc trace theo từng mốc thời gian rồi tự ghi job nào chạy, queue nào được chọn, lúc nào hết quantum và thời điểm hoàn tất. Cuối cùng mới dùng `-c` để so sánh response time và turnaround time.

### Một queue biến MLFQ thành Round Robin

```sh
./mlfq.py -n 1 -q 4 -l 0,8,0:0,8,0 -c
```

Khi chỉ có một queue, không còn mức ưu tiên để hạ. Hai job CPU-bound cùng ready lần lượt nhận tối đa 4 ms rồi nhường lượt; đó là Round Robin với quantum 4 ms. Không cần boost để mô phỏng chính sách này.

### Dùng I/O để lách luật ưu tiên cũ

```sh
./mlfq.py -Q 100,100,100 -A 1,1,1 -i 1 -S -I -l 0,9900,99:0,9900,0 -c
```

Trong khoảng đến khi job 0 kết thúc, job 0 dùng 99 ms CPU rồi chờ I/O 1 ms; `-S` đặt lại quantum và allotment khi nó phát I/O, còn `-I` đưa nó lên đầu queue khi thức dậy. Vì vậy job 1 chỉ chạy trong các khoảng chờ 1 ms. Job 0 cần 100 đợt × 99 ms = 9900 ms CPU; trước khi nó xong có 99 lần chờ I/O, nên job 1 chạy 99 ms. Phần CPU của job 0 trong khoảng đó là `9900 / (9900 + 99) ≈ 99.01%`.

Đây là cách cố ý khai thác Rules 4a/4b cũ trong bài tập, không phải cách tính cho quy tắc MLFQ đã sửa. `-S` tái hiện việc giữ/reset allotment cũ; `-I` là cơ chế xếp job vừa I/O xong lên đầu queue. Nếu bỏ `-I`, job đang chờ cùng queue có thể chạy tiếp trước job vừa thức dậy, làm thay đổi tỷ lệ.

### `-I` đổi thứ tự thức dậy, không đổi mức ưu tiên

```sh
./mlfq.py -n 1 -q 4 -i 2 -l 0,6,2:0,8,0 -c
```

Job A chạy từ `t=0` đến `t=2` rồi chờ I/O đến `t=4`. Job B chạy trong `[2,4)` và còn 2 ms trong quantum. Khi A thức dậy tại `t=4`, bật `-I` thì A được chèn lên đầu queue và chạy ngay; không bật `-I` thì A vào cuối, nên B dùng nốt quantum đến `t=6` trước khi A chạy. Cờ này đổi độ trễ và thứ tự giữa các job cùng queue; nó không nâng priority và không xóa allotment CPU đã tích lũy.

## Tự kiểm tra

**MLFQ biết chính xác thời gian CPU còn lại của job?** Không.

**Job I/O-bound luôn được ưu tiên đúng trong mọi tải?** Không; heuristic phụ thuộc workload và tham số.

**Priority boost chỉ để tăng tốc?** Nó còn giúp chống starvation.

**Thay đổi workload.** Với quantum 5 ms và allotment 10 ms ở Q2, A chạy 4 ms, chờ I/O 100 ms, chạy 4 ms, rồi cần thêm 4 ms CPU. Giả sử không có boost/reset trong toàn bộ khoảng này. A có chạy cả 4 ms cuối tại Q2 không?

**Giải thích:** Không. A đã dùng 8 ms CPU tại Q2; 100 ms I/O không làm giảm hay đặt lại bộ đếm. A chỉ dùng thêm 2 ms ở Q2 rồi xuống Q1; 2 ms còn lại chạy khi Q1 được chọn. Nếu có boost reset allotment trong lúc chờ I/O, kết quả phải tính lại theo policy đã nêu, không thể dùng đáp án này máy móc.

## Nguồn đối chiếu

[OSTEP, Scheduling: The Multi-Level Feedback Queue](https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched-mlfq.pdf), §§8.1–8.6 và bài tập ở trang PDF 106. Bản PDF người dùng cung cấp: thân chương ở PDF 95–104, số trang trong chương 1–10. Cách dùng cờ và định dạng workload được đối chiếu với [README simulator MLFQ chính thức](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/README.md) và [mã simulator](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/mlfq.py). Các tỷ lệ ở trên được suy ra từ lịch chạy; simulator chưa được chạy trong lần đối chiếu này. Đây là mô hình giảng dạy, không phải cam kết về scheduler của một OS hiện tại.

## Đọc tiếp

Scheduler proportional-share chọn mục tiêu khác: chia CPU theo trọng số thay vì suy đoán thời lượng job.
