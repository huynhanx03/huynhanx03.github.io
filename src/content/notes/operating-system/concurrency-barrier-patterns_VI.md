---
title: "Pattern đồng bộ: barrier, producer-consumer và rendezvous"
category: "Operating System"
tags: ["concurrency", "barrier", "producer consumer", "synchronization"]
description: "Dùng barrier để đồng bộ phase, queue để tạo backpressure và rendezvous để phối hợp hai bên."
updated: 2026-10-30
translationKey: "operating-system/concurrency-barrier-patterns"
---

Primitive như mutex, semaphore và condition variable là công cụ; **pattern đồng bộ** mô tả nhiều thread kết hợp chúng để đạt mục tiêu. Cách phối hợp có tên giúp ta nhìn ra invariant và failure mode trước khi viết code.

## Producer-consumer với queue có giới hạn

Giả sử queue có capacity N, head/tail được mutex bảo vệ, và condition variable báo hai predicate: **not_empty** và **not_full**.

- Producer đợi khi queue đầy; sau khi thêm item, nó đánh thức consumer đang chờ queue không rỗng.
- Consumer đợi khi queue rỗng; sau khi lấy item, nó đánh thức producer đang chờ chỗ trống.
- Capacity hữu hạn tạo **backpressure**: upstream phải chậm lại thay vì để memory tăng vô hạn.

Điều kiện phải kiểm tra trong vòng lặp **while**, không phải **if**: condition variable chỉ báo “có thể kiểm tra lại”, không đảm bảo predicate vẫn đúng khi thread lấy mutex lại. Ví dụ hai consumer cùng được đánh thức; consumer đầu lấy item duy nhất, consumer sau phải ngủ tiếp.

| Thời điểm | Queue | Producer | Consumer |
| --- | --- | --- | --- |
| Ban đầu | rỗng | runnable | chờ not_empty |
| Producer thêm X | [X] | chạy | được đánh thức |
| Consumer lấy X | rỗng | có thể đang chờ nếu queue full | tiếp tục |
| Queue đóng | không nhận item mới | thoát/hoàn tất | xử lý phần còn lại rồi thoát |

Shutdown là một phần protocol. Cần thống nhất dùng sentinel, cờ closed kèm broadcast, hay cancellation; phải đánh thức mọi waiter để chúng không mắc kẹt. Xem bài [Producer-consumer với condition variable](../producer-consumer-condition-variables/) để theo dõi đầy đủ invariant và trace của bounded buffer.

## Barrier chia công việc thành phase

Barrier là điểm hẹn theo nhóm. Nếu cần N thread, mỗi thread hoàn tất phần việc của phase k rồi gọi pthread_barrier_wait; không thread nào qua phase k+1 cho tới khi đủ N lần đến.

Ví dụ bốn worker tính tổng từng phần của mảng. Mỗi worker ghi partial[i], rồi chờ barrier. Sau khi cả bốn tới, một thread có thể gom bốn tổng thành kết quả phase 1; nhóm tiếp tục dùng kết quả đó ở phase 2.

| Phase 0 | Chờ | Phase 1 |
| --- | --- | --- |
| W0 tính partial[0] | W0 tới barrier trước | Cả nhóm có thể đọc đủ bốn phần |
| W1 tính partial[1] | W1 chờ | Một worker gom kết quả |
| W2 tính partial[2] | W2 chờ | Các worker bắt đầu phase tiếp |
| W3 tính partial[3] | W3 tới cuối, mở barrier | Barrier được dùng lại cho lượt kế |

Trong POSIX, một thread được chọn không xác định nhận PTHREAD_BARRIER_SERIAL_THREAD; những thread còn lại nhận 0. Mã có thể dùng kết quả đặc biệt này để chọn một worker làm bước tổng hợp, nhưng không được giả định đó là thread cuối cùng đến hoặc cùng thread ở lượt sau.

Barrier đồng bộ phase và làm cho các thao tác trước barrier có thứ tự đồng bộ theo hợp đồng API. Nó không phải mutex cho phần code sau barrier: nếu nhiều thread cùng ghi một biến sau đó, vẫn cần ownership hoặc lock riêng.

## Khi một participant không tới

Barrier cố định đếm N participant. Nếu một thread lỗi, return sớm hoặc chờ I/O vô hạn trước khi tới, những thread đã tới có thể chờ mãi. Vì vậy barrier phù hợp khi số participant và tiến độ của chúng được điều phối. Với worker có thể bị hủy hoặc lỗi, cần protocol báo lỗi cho coordinator, đánh thức waiter hoặc kết thúc cả computation; POSIX barrier không tự chuyển sang “broken state” để sửa luồng điều khiển ứng dụng.

Dùng barrier tái sử dụng qua nhiều phase cũng cần mọi thread đồng ý về cùng thứ tự phase. Nếu một thread đi nhầm lượt, các lượt có thể trộn lẫn hoặc deadlock. Nhiều worker pool dùng counter generation dưới mutex/condition variable khi cần barrier có thể hủy, timeout hoặc thay đổi số participant.

## Rendezvous và pipeline

**Rendezvous** yêu cầu hai bên cùng đến một điểm để trao đổi dữ liệu hoặc xác nhận bước; bên nhanh chờ bên chậm. Nó hữu ích khi mỗi message phải bắt cặp ngay, nhưng không tạo buffer để hấp thụ burst.

**Pipeline** chia xử lý thành các stage nối bằng queue. Stage đầu đọc request, stage giữa parse, stage cuối ghi kết quả. Queue capacity giới hạn lượng việc đang chờ: queue đầy tạo backpressure. Throughput dài hạn bị giới hạn bởi stage chậm nhất; tăng worker ở stage khác chỉ làm queue phình và latency tăng.

## Chọn pattern theo invariant

- Cần giới hạn số việc đang bay và tách producer khỏi consumer: bounded queue.
- Cần mọi worker kết thúc một vòng trước khi bắt đầu vòng sau: barrier.
- Cần hai bên trao đổi đồng thời và không muốn giữ message lại: rendezvous.
- Cần xử lý streaming theo nhiều bước: pipeline; đo capacity và stage bottleneck.
- Với mọi pattern, xác định cách đóng, lỗi, hủy và đánh thức thread đang chờ.

## Tự kiểm tra

**Semaphore items có tự bảo vệ head và tail?** Không. Nó đếm số item; queue vẫn cần mutex hoặc thuật toán concurrent queue để bảo vệ cấu trúc.

**Barrier làm mọi worker hoàn tất cùng thời điểm?** Không. Worker nhanh chờ tại barrier; sau khi mở, chúng vẫn được scheduler chạy vào các thời điểm khác nhau.

**Tăng queue lên rất lớn có luôn tăng throughput?** Không. Nó thường chỉ cho phép backlog và latency tăng trước khi downstream xử lý xong.

## Đọc tiếp

- [Condition variable](../condition-variables/) giải thích wait-loop theo predicate.
- [Producer-consumer với condition variable](../producer-consumer-condition-variables/) đi sâu vào bounded-buffer protocol.
- [Deadlock và livelock](../deadlocks-and-livelocks/) giúp phân biệt chờ hợp lệ với không còn tiến triển.

## Nguồn tham khảo

- [POSIX Programmer's Manual: pthread_barrier_wait(3p)](https://man7.org/linux/man-pages/man3/pthread_barrier_wait.3p.html), barrier reusable và giá trị trả về PTHREAD_BARRIER_SERIAL_THREAD.
- [GNU C Library manual: POSIX Barriers](https://www.gnu.org/software/libc/manual/html_node/POSIX-Barriers.html), khởi tạo barrier theo số participant và kết quả mỗi lượt.

