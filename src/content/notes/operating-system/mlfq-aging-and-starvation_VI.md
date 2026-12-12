---
title: "MLFQ: priority boost, aging và chống starvation"
category: "Operating System"
tags: ["scheduling", "mlfq", "starvation", "fairness"]
description: "Xem rule set MLFQ, vì sao cần ghi nhận CPU allotment và cách priority boost chống đói CPU."
updated: 2026-10-29
translationKey: "operating-system/mlfq-aging-and-starvation"
---

Multi-level feedback queue xếp task vào nhiều mức ưu tiên. MLFQ dự đoán hành vi từ lịch sử: task thường nhường CPU sớm có vẻ interactive; task dùng hết quantum có vẻ CPU-bound. Dự đoán có thể sai, nên policy cần quy tắc phục hồi công bằng.

## Quy tắc điển hình

- Task mới vào hàng ưu tiên cao.
- Mỗi mức có quantum riêng, thường dài hơn ở queue ưu tiên thấp.
- Dùng hết allotment CPU làm hạ mức, kể cả chia thành nhiều lượt.
- Nhường sớm vì I/O có thể giữ mức cao.
- Định kỳ boost toàn bộ task lên mức cao để chống starvation/behavior drift.

Nếu chỉ tính mỗi lượt quantum, task có thể nhường ngay trước khi hết quantum rồi giả interactive mãi. Allotment tổng CPU ở mức ưu tiên giúp hạn chế gaming.

## Một lần boost thực sự thay đổi ai được chạy?

Giả sử một CPU, Q2 cao hơn Q1, quantum Q2 là 4 ms. Ngay trước `t=20`, A đang ready ở Q1, còn B và C ready ở Q2. Nếu B/C liên tục có việc, A không được chọn vì strict priority. Tại `t=20`, boost đưa A lên Q2. Giả sử policy xếp queue sau boost thành `[B, C, A]`, job mới nối vào cuối queue, các job đều ready suốt ví dụ, không có boost khác trước `t=32`, và bỏ qua overhead.

B chạy `[20,24)`, C chạy `[24,28)`, A chạy `[28,32)`. A phải đợi hai lượt dù vừa được boost; boost không có nghĩa chạy ngay, cũng không tạo thêm CPU. Nó xóa bất lợi do mức ưu tiên cũ để round-robin cho A một lượt. Một bảo đảm tiến triển còn cần scheduler phục vụ công bằng trong queue và workload không chèn vô hạn job trước A. Đây không phải bảo đảm deadline hay chia đều CPU dài hạn.

**Tự suy luận:** Nếu đổi quantum Q2 từ 4 thành 8 ms, giữ nguyên thứ tự và không có boost tiếp theo trước `t=44`, A bắt đầu lúc nào? B chạy `[20,28)`, C `[28,36)`, nên A bắt đầu tại 36. Quantum dài giảm số lần chuyển lượt nhưng tăng thời gian chờ lượt đầu của A; chỉ đếm “số queue” chưa đủ dự đoán latency.

## Chọn quantum và tham số thế nào?

Không có một bộ tham số MLFQ tốt cho mọi máy và mọi workload. Khi thiết kế hoặc đọc một cấu hình, hãy tách ít nhất ba quyết định: có bao nhiêu queue, quantum ở mỗi queue dài bao lâu, và sau khoảng `S` nào thì boost. Số queue quyết định độ mịn của các mức ưu tiên; quantum và `S` quyết định job phải chờ bao lâu, scheduler chuyển lượt thường xuyên tới đâu, và lịch sử hành vi cũ được giữ trong bao lâu.

| Queue minh họa | Vị trí ưu tiên | Quantum minh họa |
| --- | --- | ---: |
| Q2 | Cao | 10 ms |
| Q1 | Trung bình | 20 ms |
| Q0 | Thấp | 40 ms |

Hình 8.7 của OSTEP dùng các giá trị 10, 20 và 40 ms để minh họa nguyên tắc: quantum ở queue thấp có thể dài hơn. Đây là ví dụ giảng dạy, không phải cấu hình mặc định hay khuyến nghị cho hệ điều hành hiện nay. Quantum ngắn ở mức cao giúp job ngắn được xem xét sớm hơn nhưng làm tăng số lần chuyển lượt; quantum dài ở mức thấp giảm chuyển lượt cho CPU-bound job nhưng có thể khiến job khác cùng mức phải chờ lâu hơn.

Ousterhout gọi các hằng số khó chọn bằng tên vui “voo-doo constants”. Con số trông hợp lý trên giấy vẫn có thể sai với tải thật. Cần đo response time, thời gian chờ, throughput và chi phí chuyển ngữ cảnh trên workload mục tiêu; không thể suy ra một quantum hay chu kỳ boost tối ưu chỉ từ số queue.

Boost định kỳ cải thiện cơ hội của job đã chờ lâu, nhưng cũng đưa CPU-bound job trở lại queue cao và có thể làm tăng latency của job tương tác. Nếu boost quá thường xuyên, scheduler quên khác biệt hành vi quá nhanh; nếu quá thưa, job thấp có thể chờ lâu. Vì vậy `S` cũng là tham số cần đánh giá cùng workload.

### Tính chu kỳ boost từ một mức CPU mục tiêu

Có thể ước lượng `S` từ quantum cao nhất, nhưng chỉ khi ghi rõ điều kiện. Giả sử một CPU, một job CPU-bound dài hạn là job duy nhất ở queue cao ngay sau mỗi lần boost, job đó được chạy trọn quantum `q`, boost diễn ra đều mỗi `S` ms, và bỏ qua thời gian chuyển ngữ cảnh. Khi đó, trong mỗi chu kỳ job nhận `q` ms CPU trên `S` ms, nên share là `q/S`.

Nếu quantum cao nhất là `10 ms` và muốn job nhận ít nhất `5%`, cần:

`q / S ≥ 0.05  ⇒  S ≤ 10 / 0.05 = 200 ms`.

Vì thế, `-B 200` là lựa chọn sát ngưỡng trong mô hình đơn giản này; chu kỳ ngắn hơn làm tăng phần CPU được cấp. Đây không phải bảo đảm phổ quát cho mọi tải. Nếu nhiều job cùng queue cao, job vừa được boost có thể phải chờ lượt; nếu không biết số job và thứ tự hàng đợi, quantum 10 ms một mình không bảo đảm share 5%. Cần mô hình hóa tranh chấp hoặc đo workload thật.

**Thử đổi giả định:** nếu quantum cao nhất tăng lên `20 ms` và các điều kiện trên vẫn đúng, để đạt ít nhất `5%` cần `S ≤ 20 / 0.05 = 400 ms`. Nếu có thêm job ở queue cao, phép chia này chỉ là mức lý tưởng của một job chạy đủ quantum, không còn là bảo đảm.

## Cùng mục tiêu, nhiều cách hiện thực

MLFQ trong chương là một mô hình chính sách. Hệ điều hành thật có thể dùng bảng tham số, công thức suy giảm CPU usage, hoặc cơ chế khác; không nên coi mọi cách đều có cùng quy tắc.

| Ví dụ trong OSTEP | Cơ chế được mô tả | Cách đọc cho đúng |
| --- | --- | --- |
| Solaris Time-Sharing (TS) trong phiên bản sách | Bảng cấu hình quyết định mức ưu tiên theo vòng đời, quantum mỗi mức và thời điểm boost. Sách ghi nhận bảng thời đó có 60 mức, quantum từ 20 ms tới vài trăm ms và boost khoảng mỗi giây. | Đây là ảnh chụp lịch sử trong sách, không phải giá trị mặc định hiện hành. |
| FreeBSD 4.3 trong phiên bản sách | Công thức tính mức ưu tiên dựa trên CPU đã dùng; mức sử dụng được suy giảm theo thời gian, nên mức ưu tiên hồi phục dần thay vì cần một lần boost toàn hệ thống giống mô hình chương. | Sách không đưa công thức cụ thể ở đây. Không thể lấy mô tả này làm quy tắc cho bản FreeBSD hiện nay. |

Tài liệu Oracle Solaris 11.4 hiện mô tả TS là một scheduling class động, có bảng `ts_dptbl` với quantum, queue đích sau khi hết quantum, queue đích khi thức dậy và ngưỡng chờ để chống starvation. Hệ thống còn ánh xạ ưu tiên trong từng class sang global priority. Đây là ví dụ về một thiết kế có cùng mục tiêu nhưng nhiều tầng và tham số hơn mô hình MLFQ trong hình; muốn biết cấu hình của máy cụ thể phải xem bảng đang chạy, không lấy số lịch sử trong sách làm mặc định.

## Priority không chỉ có các queue trong hình

Trong mô hình MLFQ, “queue cao nhất” chỉ là queue cao nhất của mô hình. Một hệ điều hành có thể chia scheduler thành nhiều scheduling class và dành mức ưu tiên toàn cục cao hơn cho công việc của kernel hoặc tác vụ realtime. Vì thế, không nên đọc Q2 trong hình thành “mọi ứng dụng đang ở mức ưu tiên cao nhất toàn hệ thống”.

Hệ điều hành thường cho chương trình hoặc quản trị viên gửi **advice** vì OS không biết chính xác ý định của mọi chương trình. Trên Unix, `nice` có thể điều chỉnh ưu tiên tương đối; `madvise` gợi ý cách một vùng nhớ có thể được dùng; file system cũng có thể nhận hint về đọc trước hoặc cache. Hint giúp OS chọn chính sách, nhưng OS có thể diễn giải theo cơ chế riêng. `nice` không cam kết một tỷ lệ CPU, thời điểm chạy hay deadline; `madvise` cũng không thay đổi quy tắc đúng/sai của chương trình ngoài các trường hợp API nêu rõ.

## Starvation và priority inversion

Task thấp có thể không chạy nếu task cao liên tục ready. Aging nâng dần priority theo thời gian chờ; quota/weight giới hạn nhóm. Priority inversion xảy ra khi task cao chờ lock của task thấp đang bị task trung bình preempt; inheritance/ceiling là giải pháp trong một số scheduler.

## Năm quy tắc cần nhớ

1. Nếu A có ưu tiên cao hơn B, scheduler chọn A trước.
2. Nếu A và B cùng mức, chúng luân phiên theo Round Robin.
3. Job mới bắt đầu ở queue ưu tiên cao nhất của mô hình.
4. Dùng hết CPU allotment ở một mức thì job xuống mức thấp hơn, dù allotment được tiêu qua nhiều lượt.
5. Theo mô hình trong sách, sau khoảng `S`, đưa mọi job lên queue cao nhất để chống starvation và làm mới lịch sử hành vi.

Đây là năm quy tắc của mô hình trong sách. Quantum, cách boost, aging và các scheduling class bên ngoài mô hình phụ thuộc implementation.

## Tự kiểm tra

**Task yield trước quantum luôn được giữ ưu tiên cao?** MLFQ tốt cần tính allotment tích lũy.

**Priority boost không ảnh hưởng throughput?** Có thể tạo churn và đổi phân bổ.

**Priority inheritance làm mọi lock contention biến mất?** Không; nó chỉ giảm một dạng inversion.

**Các giá trị 10/20/40 ms trong hình có phải mặc định Solaris hiện nay?** Không. Chúng minh họa quantum tăng dần theo queue; sách còn ghi các giá trị lịch sử khác cho Solaris.

**`nice` có bảo đảm process nhận đúng một tỷ lệ CPU không?** Không. Nó là một đầu vào cho chính sách scheduler, không phải cam kết về share hay deadline.

## Nguồn đối chiếu

[OSTEP, Scheduling: The Multi-Level Feedback Queue](https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched-mlfq.pdf), §§8.5–8.6, PDF 102–104; Hình 8.7 và các khung “Avoid Voo-doo Constants” / “Use Advice Where Possible”. Bài tập Chương 8 ở PDF 106 hỏi cách chọn boost cho quantum cao nhất 10 ms; ví dụ `q/S` trên nêu rõ giả định cạnh tranh đơn giản. Các số Solaris và mô tả FreeBSD 4.3 ở trên là ví dụ của phiên bản sách.

[README simulator MLFQ chính thức](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/README.md), đối chiếu ý nghĩa của cờ `-B` và cách boost các job về queue ưu tiên cao nhất trong mô hình.

[Oracle Solaris 11.4: Overview of the Scheduler](https://docs.oracle.com/en/operating-systems/solaris/oracle-solaris/11.4/prog-interfaces/overview-scheduler.html) và [`ts_dptbl(5)`](https://docs.oracle.com/cd/E88353_01/html/E37852/ts-dptbl-5.html), đối chiếu các scheduling class và trường trong bảng TS.

[Linux `nice(1)`](https://man7.org/linux/man-pages/man1/nice.1.html), [`sched(7)`](https://man7.org/linux/man-pages/man7/sched.7.html), và [`madvise(2)`](https://man7.org/linux/man-pages/man2/madvise.2.html), dùng để phân biệt giá trị/hint đầu vào với bảo đảm của scheduler.

[FreeBSD, The Design and Implementation of the 4.4BSD Operating System](https://docs.freebsd.org/en/books/design-44bsd/), mục 2.1.4, chỉ dùng để minh họa vai trò của `nice` trong một hệ thống cụ thể; không dùng làm bằng chứng rằng thuật toán FreeBSD 4.3 trong sách OSTEP còn là chính sách hiện hành.

## Đọc tiếp

Lập lịch realtime có deadline cần phân tích khác với MLFQ thông thường.
