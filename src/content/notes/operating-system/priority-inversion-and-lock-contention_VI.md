---
title: "Priority inversion và tranh chấp lock"
category: "Operating System"
tags: ["concurrency", "mutex", "priority inversion"]
description: "Theo dấu priority inversion, hiểu priority inheritance và ceiling, rồi chọn cách giảm thời gian chờ lock."
updated: 2026-10-30
translationKey: "operating-system/priority-inversion-and-lock-contention"
---

Lock bảo vệ invariant của dữ liệu bằng cách chỉ cho một thread vào vùng tới hạn tại một thời điểm. Đổi lại, thread cần lock có thể phải chờ. Trong hệ thống có priority, một thread ưu tiên cao vẫn có thể bị chặn gián tiếp bởi thread ưu tiên thấp: đó là **priority inversion**.

## Theo dấu tình huống ba thread

Giả sử L có ưu tiên thấp, M trung bình, H cao. Cả ba dùng cùng CPU:

1. L lấy mutex M1 và bắt đầu cập nhật dữ liệu.
2. H trở nên runnable, cần M1, nên ngủ chờ L nhả lock.
3. M trở nên runnable nhưng không cần M1. Vì M ưu tiên hơn L, M chạy và đẩy L khỏi CPU.
4. H vẫn phải chờ, dù H ưu tiên hơn M: L chưa được chạy để hoàn tất critical section.

| Thread | Trạng thái | Vì sao |
| --- | --- | --- |
| H | Blocked trên M1 | Lock owner là L |
| M | Running | Priority cao hơn L; H đang chờ nên không runnable |
| L | Runnable nhưng không được chọn | M chiếm CPU nên L chưa thể nhả M1 |

Đây là inversion không bị chặn theo thời gian nếu M có thể chạy mãi. H không tranh dữ liệu với M, nhưng M vẫn làm chậm H thông qua việc trì hoãn chủ lock L.

## Priority inheritance

Với **priority inheritance (PI)**, khi H chờ lock do L giữ, L tạm nhận mức ưu tiên đủ cao để hoàn tất đoạn đang giữ lock. L chạy trước M, nhả M1, rồi trở về mức ưu tiên gốc; H lấy lock và tiếp tục.

| Không có PI | Có PI |
| --- | --- |
| L giữ M1 → H chờ → M chạy lâu → L nhả M1 → H chạy | L giữ M1 → H chờ → L được nâng ưu tiên, nhả M1 → H chạy → M chạy |

Nếu L đang chờ một mutex khác do K giữ, PI có thể truyền qua chuỗi chủ lock để nút đang cản H được chạy. POSIX gọi protocol này PTHREAD_PRIO_INHERIT; Linux RT-mutex cũng truyền priority dọc chuỗi lock được hỗ trợ.

PI không rút ngắn lượng công việc trong critical section. Nó chỉ giúp chủ lock được lập lịch sớm hơn. Nếu chủ lock chờ disk, network, page fault hoặc một event không có bound, H vẫn có thể bị trễ lâu. Cơ chế cũng cần được bật cho đúng mutex và implementation phải hỗ trợ; mutex thông thường không nên được giả định tự có PI.

## Priority ceiling

Một protocol khác là **priority ceiling (PTHREAD_PRIO_PROTECT)**: mỗi mutex được gán một ceiling dựa trên các thread có thể dùng nó; thread giữ mutex chạy ít nhất ở ceiling đó, kể cả khi hiện chưa có thread nào đang chờ. Cách này có thể giới hạn một số dạng inversion, nhưng yêu cầu biết đúng tập người dùng và ceiling của mỗi lock. Cấu hình sai làm policy khó dự đoán hoặc thao tác lock thất bại.

PI phản ứng khi có waiter ưu tiên cao; ceiling nâng ưu tiên ngay khi thread lấy lock. Chúng có giả định và giới hạn khác nhau, và mức hỗ trợ phụ thuộc hệ điều hành. Không nên chọn chỉ theo tên protocol: hãy kiểm tra API trên nền tảng chạy.

## Đo contention và tìm nguyên nhân

Đừng nhìn riêng CPU utilization. Thread đang chờ mutex có thể ngủ trong futex nên CPU thấp, hoặc spin nên CPU cao; cả hai đều có thể là contention. Thu thập ít nhất:

- thời gian từ lúc yêu cầu lock tới khi lấy được;
- thời gian giữ lock và phân phối tail, không chỉ trung bình;
- số lần tranh chấp, số waiter và throughput khi tăng worker;
- call site, owner thread, CPU/NUMA placement và thời điểm I/O.

Nếu critical section chứa network/disk, logging đồng bộ hoặc gọi code không kiểm soát được, contention thường là triệu chứng của phạm vi lock quá rộng.

## Giảm thời gian chờ

- Giữ lock đúng quanh invariant; đưa I/O, allocation tốn thời gian và công việc độc lập ra ngoài.
- Chia dữ liệu thành shard khi các vùng cập nhật không phụ thuộc nhau.
- Dùng read-write lock chỉ khi tỉ lệ đọc/ghi và chính sách fairness phù hợp; reader liên tục có thể làm writer đói.
- Gom thao tác theo batch hoặc để một thread sở hữu dữ liệu và nhận lệnh qua queue.
- Giữ thứ tự lock thống nhất; PI không giải quyết deadlock.
- Chọn spin hay mutex theo thời gian chờ và khả năng chủ lock bị deschedule. Spinning lâu chỉ đốt CPU và có thể làm chủ lock càng khó chạy.

## Tự kiểm tra

**H có lock chung với M không?** Không. M trì hoãn L trên CPU; L giữ lock mà H đang cần, nên ảnh hưởng truyền gián tiếp.

**PI biến thời gian chờ thành 0?** Không. H vẫn phải đợi L hoàn thành đoạn tới hạn; PI giúp giới hạn phần chờ do scheduler chen ngang dưới các giả định phù hợp.

**Có nên thay mọi mutex bằng lock PI?** Không. Cần đo yêu cầu latency, kiểm tra hỗ trợ và đặt giới hạn cho những việc có thể xảy ra khi giữ lock.

## Đọc tiếp

- [Linux real-time scheduling và giới hạn thực tế](../linux-real-time-scheduling-rt/) nối priority và blocking với việc giữ deadline.
- [Lock và mutex](../locks-and-mutexes/) giải thích ownership, critical section và invariant.
- [Robust mutex và xử lý owner chết](../robust-mutexes-owner-death/) xử lý trường hợp chủ lock kết thúc bất thường.

## Nguồn tham khảo

- [POSIX Programmer's Manual: pthread_mutexattr_getprotocol(3p)](https://man7.org/linux/man-pages/man3/pthread_mutexattr_getprotocol.3p.html), semantics của PTHREAD_PRIO_INHERIT và PTHREAD_PRIO_PROTECT.
- [Linux kernel: RT-mutex subsystem with PI support](https://docs.kernel.org/locking/rt-mutex.html), inheritance và propagation qua lock chain.
- [Linux kernel: Real-Time Theory of Operation](https://docs.kernel.org/core-api/real-time/theory.html), giới hạn PI và xử lý lock trong PREEMPT_RT.

