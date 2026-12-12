---
title: "Thread API: tạo, chờ và kết thúc luồng"
category: "Operating System"
tags: ["thread", "pthread", "concurrency"]
description: "Hiểu vòng đời thread, join, truyền dữ liệu và các lỗi phổ biến khi vòng đời không được quản lý."
updated: 2026-10-27
translationKey: "operating-system/thread-lifecycle-api"
---

Thread là luồng thực thi có program counter, thanh ghi và stack riêng, thường chia sẻ nhiều tài nguyên cấp process như heap và file descriptor. API thread cho phép tạo worker, chờ kết quả và xác định khi nào tài nguyên luồng có thể được thu hồi.

Mỗi thread giữ PC và bộ thanh ghi riêng; khi CPU đổi thread, runtime/kernel lưu trạng thái thread cũ và khôi phục trạng thái thread mới. Vì các thread trong cùng process dùng chung address space, context switch giữa chúng thường không cần đổi page table như khi đổi sang process khác. Mỗi thread cũng cần stack riêng cho biến cục bộ, argument và return address. Nhiều stack làm layout address space phức tạp hơn và cùng tiêu thụ không gian; stack quá lớn hoặc recursion sâu có thể đụng giới hạn/stack guard.

## Tạo thread chưa có nghĩa nó chạy sau thread hiện tại

Khi tạo thread, scheduler có thể chạy thread mới ngay, tiếp tục thread gọi, hoặc xen kẽ cả hai. Không nên dựa vào thứ tự tạo để suy ra thứ tự chạy. Nếu thread chính cần dữ liệu do worker tạo, phải chờ hoặc đồng bộ thay vì đọc ngay.

Một mô hình C/POSIX minh họa:

```c
pthread_t worker;
pthread_create(&worker, NULL, run_task, argument);
pthread_join(worker, NULL);
```

Đây là mã khái niệm; code thật cần include header, kiểm tra mã lỗi và định nghĩa hàm đúng chữ ký. POSIX `pthread_join` chờ một thread joinable kết thúc và thu nhận trạng thái/tài nguyên liên quan.

Các hàm pthread thường trả 0 khi thành công và trả trực tiếp mã lỗi khi thất bại; đừng mặc định chúng đặt `errno` như nhiều system call. Hãy xử lý mã trả về theo chính sách của chương trình. Nếu gọi `pthread_join` ngay sau mỗi lần tạo một worker, luồng gọi dừng để chờ nên các worker không có cơ hội chạy song song; thường ta tạo cả nhóm cần thiết rồi join từng thread sau đó.

Trong POSIX C, `pthread_create` nhận function pointer có dạng `void *(*start_routine)(void *)`, một đối số `void *`, và thuộc tính thread tùy chọn (thường để mặc định). `pthread_join` có thể nhận kết quả qua `void **`. Vì kiểu `void *` linh hoạt, caller và worker phải thống nhất kiểu dữ liệu, cách cast và quyền sở hữu. Không được trả pointer tới biến local trên stack của worker: vùng đó hết lifetime khi hàm trả về. Hãy dùng vùng cấp phát có ownership rõ, object sống đủ lâu, hoặc truyền kết quả qua cấu trúc được bảo vệ phù hợp.

## Join và vòng đời

Thread POSIX thường được tạo ở trạng thái **joinable**, trừ khi thuộc tính tạo thread yêu cầu detached. `pthread_join(t, &result)` chờ `t` kết thúc nếu nó còn chạy; nếu `t` đã kết thúc, lời gọi trả về ngay và có thể đưa kết quả `void *` cho caller. Join thu nhận kết quả và xác nhận worker đã kết thúc; nó không hủy worker và không khóa mọi dữ liệu dùng chung.

| Trạng thái | Điều caller có thể làm | Ai thu hồi tài nguyên thread? |
| --- | --- | --- |
| Joinable, còn chạy | Gọi `pthread_join`; caller sẽ chờ tới khi thread kết thúc | Chưa thu hồi |
| Joinable, đã kết thúc | Join trả về ngay, lấy kết quả và xác nhận thread đã dừng | Caller thu nhận qua join; nếu bỏ quên join, metadata có thể còn bị giữ |
| Detached, còn chạy | Không thể chờ bằng `pthread_join` hay lấy kết quả qua join | Runtime sẽ thu hồi khi thread kết thúc |
| Detached, đã kết thúc | Không còn thao tác join để thu kết quả | Runtime đã thu hồi tài nguyên thread |

Join tạo một ranh giới đồng bộ: sau khi join thành công, caller biết các hành động của worker trước khi kết thúc đã hoàn tất và có thể đọc kết quả theo hợp đồng của API/memory model. Điều đó không bảo vệ một biến mà thread khác vẫn đang sửa. Nếu chỉ cần worker tự chạy xong và không cần lấy kết quả bằng join, detached có thể phù hợp; nếu cần biết worker đã xong, giữ joinable và join rõ ràng hơn. Mỗi thread cần có chính sách thu hồi phù hợp, nếu không chương trình tạo nhiều worker theo thời gian có thể giữ lại metadata của các thread đã xong.

Kết thúc một thread không đồng nghĩa kết thúc process. Worker trả về từ hàm start routine để kết thúc chính nó. Nếu thread `main` trả về khỏi `main`, process kết thúc và các worker khác cũng bị dừng; nếu `main` gọi `pthread_exit`, thread chính kết thúc nhưng các thread còn lại có thể tiếp tục. Process kết thúc khi thread cuối cùng kết thúc. Vì vậy ứng dụng cần điều phối shutdown thay vì trông chờ detach giữ process sống.

Không nên lưu pointer tới biến stack của thread cha rồi để worker dùng sau khi biến hết vòng đời. Cũng cần xác định ai sở hữu argument/result và ai giải phóng. Lỗi vòng đời thường bị nhầm với race.

## Truyền kết quả

Thread có thể ghi kết quả vào cấu trúc được truyền qua pointer rồi parent đọc sau khi join. Điểm đồng bộ join thường bảo đảm kết quả trước khi thread kết thúc có thể được thread gọi quan sát theo API/memory model. Nếu nhiều worker cùng ghi cùng cấu trúc, vẫn cần partition dữ liệu hoặc synchronization.

Mẫu tốt là mỗi worker sở hữu vùng output riêng, rồi thread chính gộp sau join. Điều này giảm lock và làm ownership rõ. Nếu worker cần dừng sớm, API cancellation cần quy tắc cleanup; không nên kết thúc thread cưỡng bức khi nó đang giữ lock hoặc cập nhật dữ liệu.

## Cancellation là yêu cầu, không phải nút tắt thread

`pthread_cancel(t)` gửi một yêu cầu tới thread `t`; trả về thành công chỉ cho biết yêu cầu đã được gửi, không cho biết thread đã dừng. Với POSIX threads thông thường, trạng thái cancellation mặc định được bật và kiểu mặc định là **deferred**: worker xử lý yêu cầu tại cancellation point như `pthread_cond_wait`, chứ không bị ngắt tùy tiện giữa một lệnh cập nhật. Nếu worker tạm tắt cancellation, yêu cầu còn chờ tới khi bật lại. Kiểu asynchronous có thể ngắt tại thời điểm bất kỳ, nên có nguy cơ bỏ dở invariant hoặc để lock bị giữ; thường không nên dùng cho worker ứng dụng.

Khi cancellation được xử lý, cleanup handler đã đăng ký chạy theo thứ tự ngược lúc đăng ký, sau đó thread-specific-data destructors chạy rồi thread kết thúc. `pthread_join` mới xác nhận việc hủy đã hoàn tất; kết quả join là `PTHREAD_CANCELED`. Nếu worker đang ở `pthread_cond_wait`, POSIX yêu cầu mutex được lấy lại trước khi cleanup handler đầu tiên chạy. Handler có thể dọn trạng thái dưới lock, nhưng phải chủ động mở khóa; nếu không, các thread khác có thể mắc kẹt. Cancellation không tự hoàn tác thao tác đang làm và cũng không tự bảo vệ tài nguyên ứng dụng.

Trong nhiều thread pool, shutdown hợp tác dễ lập luận hơn: ngừng nhận task mới; dưới mutex đặt predicate `stopping = true`; `broadcast` cho các condition variable mà worker hoặc producer có thể đang chờ; mỗi thread thức dậy, lấy lại mutex và kiểm tra predicate. Producer đang chờ vì queue đầy phải thấy `stopping` rồi thoát mà không enqueue thêm. Sau đó caller join mọi thread có thể còn dùng các đối tượng này, rồi mới hủy mutex, condition variable và queue. Nếu chọn chế độ drain, worker tiếp tục xử lý task còn trong queue trước khi thoát; nếu chọn discard, ứng dụng phải định nghĩa ai hủy task và giải phóng tài nguyên của chúng. `broadcast` chỉ đánh thức thread để chúng kiểm tra trạng thái, không đảm bảo mọi thread lập tức chạy.

## Biên dịch chương trình

Với GCC trên target Unix được hỗ trợ, dùng tùy chọn `-pthread` khi biên dịch và link, ví dụ: `gcc -Wall -Wextra -pthread worker.c -o worker`. Tùy chọn này có thể thiết lập cả cờ compile lẫn thư viện cần link; cách gọi tương ứng tùy toolchain và hệ điều hành.

## Thread pool

Tạo thread cho từng tác vụ có thể tốn chi phí và làm số thread tăng không kiểm soát. Thread pool giữ một số worker lâu dài và đưa task vào queue. Pool cần quy tắc về kích thước, backpressure, lỗi, shutdown và task đang chờ.

Pool quá nhỏ có thể bị nghẽn bởi tác vụ blocking; pool quá lớn tăng context switch và tranh chấp. Số worker nên dựa trên loại tác vụ và phép đo, không chỉ đặt bằng số CPU cho mọi workload. Với worker chờ trên condition variable, quy trình `stopping` + `broadcast` + `join` ở trên tạo ranh giới rõ: ngừng nhận việc, đánh thức waiter, để mỗi worker thoát theo predicate, rồi mới giải phóng đối tượng mà chúng dùng.

## Tóm tắt

- Thread chia sẻ nhiều trạng thái process nhưng có luồng điều khiển riêng.
- Scheduler quyết định thứ tự; tạo thread không bảo đảm thread chạy ngay.
- Join/detach xác định cách thu nhận và kết thúc vòng đời.
- Thread joinable đã kết thúc vẫn cần được join; detached được runtime thu hồi nhưng không thể lấy kết quả bằng join.
- Truyền pointer yêu cầu ownership và lifetime rõ.
- Cancellation gửi yêu cầu; cleanup, mutex và invariant phải được xử lý rõ.
- Thread pool giảm chi phí tạo lặp nhưng cần backpressure và shutdown có kế hoạch.

## Tự kiểm tra

**Thread mới luôn chạy sau dòng `create`?** Không; scheduler có thể chạy nó ngay.

**Join bảo vệ mọi dữ liệu mà các thread khác cùng sửa?** Không. Join chỉ đồng bộ ở ranh giới kết thúc của thread được join.

**`pthread_cancel` trả về 0 có chứng minh worker đã dừng?** Không. Nó chỉ cho biết yêu cầu được gửi thành công; join mới xác nhận thread đã kết thúc.

**Pool càng nhiều worker càng nhanh?** Không. Quá nhiều worker có thể làm tranh chấp và context switch tăng.

## Đọc tiếp

Tiếp theo: [Lock và mutex](/vi/notes/operating-system/locks-and-mutexes/).

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 26, §§26.1–26.2 (PDF được cung cấp trang 284–287), mô tả trạng thái thread, stack riêng, address space dùng chung, tạo thread và sự bất định về thứ tự chạy.
- *Operating Systems: Three Easy Pieces*, chương 27, §§27.1–27.2 (PDF được cung cấp trang 299–303): chữ ký create/join, truyền argument/result, lifetime và việc tạo rồi join tuần tự không tạo parallelism.
- [POSIX.1-2024: pthread_create](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_create.html) và [pthread_join](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_join.html): chữ ký, kết quả trả về, joinable lifecycle và đồng bộ khi worker kết thúc.
- [Linux man-pages: pthread_detach(3)](https://man7.org/linux/man-pages/man3/pthread_detach.3.html), [pthread_exit(3)](https://man7.org/linux/man-pages/man3/pthread_exit.3.html), [pthread_cancel(3)](https://man7.org/linux/man-pages/man3/pthread_cancel.3.html), và [pthread_cleanup_push(3)](https://man7.org/linux/man-pages/man3/pthread_cleanup_push.3.html): thu hồi tài nguyên, kết thúc thread/process, deferred cancellation và thứ tự cleanup.
- [POSIX Programmer's Manual: pthread_cond_wait(3p)](https://man7.org/linux/man-pages/man3/pthread_cond_wait.3p.html): condition wait là cancellation point và mutex được lấy lại trước khi cleanup handler chạy.
- [GCC link options: -pthread](https://gcc.gnu.org/onlinedocs/gcc/Link-Options.html): dùng tùy chọn cho quá trình compile/link trên các target được hỗ trợ.
- [OSTEP 1.10, Chapter 26: Concurrency—An Introduction](https://pages.cs.wisc.edu/~remzi/OSTEP/threads-intro.pdf), “Why Use Threads” and “Thread Creation,” đối chiếu động lực và API ở bản hiện hành.
