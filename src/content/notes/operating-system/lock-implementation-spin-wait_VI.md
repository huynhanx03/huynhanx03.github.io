---
title: "Mutex tranh chấp: spin hay ngủ chờ?"
category: "Operating System"
tags: ["concurrency", "mutex", "spinlock", "futex"]
description: "Theo dõi đường đi của một mutex từ fast path đến hàng đợi ngủ, rồi chọn cách chờ theo tải thực tế."
updated: 2026-10-28
translationKey: "operating-system/lock-implementation-spin-wait"
---

Khi dùng mutex, ta chỉ cần biết hợp đồng: một thread lấy được khóa thì thread khác phải chờ. Phần thư viện và hệ điều hành quyết định cách chờ đó diễn ra. Một lần lấy khóa không có tranh chấp có thể hoàn tất bằng vài thao tác atomic trong user space; khi có nhiều thread cùng chờ, implementation có thể cho chúng spin ngắn hoặc đưa chúng vào trạng thái ngủ.

## Vì sao cờ thường không tạo được khóa?

Hãy thử biểu diễn khóa bằng `flag = 0` khi rảnh và `flag = 1` khi đang giữ. Nếu thao tác lấy khóa chỉ đọc rồi ghi riêng rẽ, lịch chạy sau hoàn toàn có thể xảy ra:

| Bước | Thread 1 | Thread 2 | `flag` |
| --- | --- | --- | --- |
| 1 | Đọc thấy `0` |  | `0` |
| 2 | Bị tạm dừng | Đọc thấy `0` | `0` |
| 3 |  | Ghi `1`, vào vùng tới hạn | `1` |
| 4 | Ghi `1`, cũng vào vùng tới hạn |  | `1` |

Hai thread cùng vào vùng tới hạn vì “kiểm tra đang rảnh” và “đánh dấu đang giữ” không phải một hành động nguyên tử. Lịch chạy không cần thường xuyên xảy ra; chỉ cần nó có thể xảy ra là đủ để bác bỏ tính đúng của thuật toán.

**Test-and-set** gộp đọc giá trị cũ và ghi giá trị mới thành một thao tác nguyên tử. Thread đầu tiên nhận lại `0` nên lấy được khóa; các thread sau nhận `1` và tiếp tục chờ. Compare-and-swap cũng cho phép cập nhật có điều kiện: chỉ thay giá trị nếu nó vẫn bằng giá trị mong đợi. Load-linked/store-conditional dùng một cặp thao tác khác: store chỉ thành công nếu không có lần ghi xen vào địa chỉ đã load; nếu thất bại, thread thử lại. Tên lệnh và bảo đảm chi tiết tùy kiến trúc, nên đây là cách hiểu về cơ chế chứ không phải hướng dẫn tự viết khóa bằng mã C thường.

Một khóa spin đơn giản dựa trên test-and-set có thể đúng về mutual exclusion, nhưng mọi waiter vẫn lặp thao tác atomic trên cùng một vị trí. Nó đốt CPU, tạo lưu lượng đồng bộ giữa các cache và không đảm bảo thread nào sẽ lấy khóa tiếp theo. **Nguyên tử** cũng chưa đồng nghĩa với **thứ tự bộ nhớ đầy đủ**: thao tác lấy/nhả khóa còn phải dùng quy tắc acquire/release phù hợp để dữ liệu trong vùng tới hạn được nhìn thấy đúng.

## Ticket lock: xếp thứ tự người chờ

Ticket lock dùng `fetch-and-add` để mỗi thread nhận một số thứ tự riêng. Thread chỉ vào vùng tới hạn khi số của nó bằng `turn` hiện tại; khi nhả khóa, owner tăng `turn` để gọi thread kế tiếp. Nhờ vậy, các yêu cầu đã nhận vé được phục vụ theo thứ tự, thay vì để một thread liên tục thua cuộc đua như với test-and-set.

Đổi lại, ticket lock vẫn spin. Tất cả waiter theo dõi cùng một `turn`, nên khi có nhiều CPU tranh chấp, cache line đó vẫn có thể di chuyển liên tục giữa các CPU. Thứ tự chờ cải thiện fairness, nhưng không tự giải quyết chi phí CPU hay bảo đảm thời gian chạy nếu scheduler không cấp CPU cho thread đang tới lượt.

## Đường đi của một mutex trên Linux

Đây là mô hình giúp đọc implementation, không phải hợp đồng buộc mọi phiên bản Linux hoặc mọi thư viện phải có đúng các bước này.

1. **Khóa đang rảnh:** thread thử chiếm khóa bằng thao tác atomic. Nếu thành công, nó đi vào critical section mà không cần đánh thức scheduler.
2. **Có tranh chấp:** thread đọc trạng thái khóa thấy khóa đang được giữ. Implementation có thể spin ngắn nếu owner đang chạy và có khả năng sớm nhả khóa.
3. **Chờ lâu hơn:** nếu spin không có ích, thread được đưa vào hàng đợi chờ và nhường CPU. CPU có thể chạy công việc khác thay vì để thread liên tục đọc một cache line.
4. **Owner mở khóa:** thao tác unlock công bố các ghi trước đó theo memory ordering của mutex. Nếu có waiter, implementation đánh thức một hoặc nhiều thread theo chính sách của nó.
5. **Waiter chạy lại:** được đánh thức không có nghĩa là đã sở hữu khóa. Thread phải thử lấy khóa lại; một thread khác có thể đã thắng trước.

Ví dụ, T0 lấy khóa, cập nhật `balance`, rồi nhả. T1 thử lấy trong lúc T0 còn giữ khóa. Nếu T0 vẫn chạy và sắp xong, chờ ngắn có thể tiết kiệm chi phí ngủ/đánh thức. Nếu T0 bị deschedule hoặc critical section kéo dài, cho T1 ngủ thường tránh lãng phí CPU hơn. Quyết định đúng phụ thuộc vào trạng thái owner và tải, không chỉ vào một ngưỡng thời gian cố định.

## Futex nối user space với kernel như thế nào?

Trên Linux, thư viện có thể dùng futex làm nền cho phần chờ của mutex. Phần lớn thao tác không tranh chấp vẫn diễn ra trong user space; syscall futex thường chỉ cần khi thread có khả năng phải block hoặc cần đánh thức waiter. Ứng dụng thông thường nên dùng mutex của thư viện thay vì tự gọi futex.

Điểm quan trọng của thao tác chờ là **so sánh trạng thái và đưa thread vào ngủ phải không có khe hở**. Thread yêu cầu kernel chỉ ngủ nếu từ khóa futex vẫn bằng giá trị mà nó vừa quan sát. Kernel kiểm tra giá trị đó và block theo một thao tác compare-and-block có thứ tự với các thao tác khác trên cùng từ khóa. Nếu owner đã đổi trạng thái trước khi waiter ngủ, waiter không bị bỏ quên trong trạng thái ngủ vô hạn: nó quay lại xử lý trạng thái mới.

Đây là cách xử lý một lỗi dễ bỏ sót gọi là **lost wakeup**. Nếu waiter vừa được đưa vào hàng đợi nhưng chưa ngủ, trong lúc đó owner đã mở khóa và gửi tín hiệu đánh thức, waiter có thể ngủ sau khi tín hiệu đã trôi qua. Một giao thức park/unpark cần ghi nhận trạng thái “sắp ngủ” trước khi nhả phần bảo vệ hàng đợi; futex đóng khe hở bằng kiểm tra giá trị kỳ vọng ngay lúc block. Trong cả hai trường hợp, trạng thái khóa và hàng đợi phải được phối hợp sao cho waiter không thể vừa bỏ lỡ tín hiệu vừa ngủ vô hạn.

Một số khóa hàng đợi còn **chuyển quyền giữ khóa trực tiếp** cho waiter được đánh thức: nếu đã có người chờ, owner không đặt cờ khóa về rảnh giữa hai owner. Cách bàn giao này ngăn thread mới chen lên trước người đang chờ. Trong ví dụ của sách, một `guard` spinlock bảo vệ các cập nhật rất ngắn lên cờ và hàng đợi; thread không spin trong vùng tới hạn của ứng dụng. Đây là mô hình giải thích, không phải một triển khai portable để chép vào chương trình.

## Spin, ngủ và đánh đổi thực tế

| Cách chờ | Có thể hữu ích khi | Chi phí hoặc giới hạn |
| --- | --- | --- |
| **Spin** | Owner đang chạy, critical section rất ngắn, và CPU còn dư | Đốt CPU; nhiều waiter đọc/ghi cùng cache line gây tranh chấp coherence; không tự bảo đảm fairness |
| **Ngủ chờ** | Owner có thể bị deschedule, thời gian giữ khóa khó đoán, hoặc CPU đang quá tải | Có chi phí enqueue, chuyển trạng thái, wakeup và lập lịch lại |
| **Spin rồi ngủ** | Workload có cả trường hợp nhả khóa nhanh lẫn chờ lâu | Cần policy thích ứng; lợi ích phụ thuộc scheduler, số CPU, priority và workload |

Một mutex có thể phối hợp cả ba đường: fast path atomic, spin có điều kiện, rồi slow path ngủ. Linux kernel mô tả mutex của mình theo các đường fast, optimistic-spin và slow; đó là chi tiết triển khai kernel, không phải lời hứa về POSIX `pthread_mutex_t` hay một cấu hình khác.

Chương OSTEP cũng so sánh `yield` với ngủ chờ. `yield` giúp waiter nhường CPU thay vì quay vòng, nhưng khi có nhiều waiter, từng thread vẫn phải được đánh thức, thấy khóa còn bận rồi yield lần nữa; cách này tốn nhiều lượt lập lịch và không xếp hàng công bằng. Hàng đợi ngủ chọn waiter cụ thể để đánh thức, còn khóa **hai pha** spin ngắn trước rồi mới ngủ nếu chưa lấy được. Hai pha có thể hợp lý khi khóa thường sắp được nhả, nhưng thời gian spin cần cân nhắc theo tải và trạng thái owner.

Figure 28.10 trong sách minh họa một fast path không tranh chấp và một slow path dùng futex; ví dụ glibc đó gói trạng thái khóa cùng số waiter trong một số nguyên. Đây là mã minh họa theo phiên bản sách, không phải hợp đồng của futex hay mô tả mặc định về glibc hiện nay.

## Đừng nhầm tính đúng với hiệu năng

Một phép đọc cờ rồi ghi cờ riêng rẽ không tạo khóa: T0 và T1 có thể cùng đọc “rảnh” trước khi một bên kịp ghi “đang giữ”. Đây là lịch xen kẽ để giải thích lỗi; trong C, truy cập cờ thường như vậy còn là data race, nên không thể dựa vào nó làm chương trình kiểm chứng kết quả. Lệnh read-modify-write atomic giúp phép kiểm tra và chiếm khóa thành một bước không thể bị chen giữa. Nhưng atomicity của thao tác lấy khóa chưa nói hết câu chuyện: chương trình còn cần quy tắc memory ordering để dữ liệu được bảo vệ hiển thị đúng khi unlock/lock.

Khi so sánh implementation, hãy tách ba câu hỏi:

- **Đúng:** có nhiều hơn một thread vào critical section không?
- **Có tiến triển:** waiter có thể bị bỏ đói vô hạn không?
- **Có hiệu quả:** CPU time, độ trễ p95/p99 và throughput đổi thế nào khi contention tăng?

Thứ tự FIFO có thể giảm starvation nhưng không tự làm throughput cao. Queue lock có thể giảm việc nhiều CPU liên tục giành cùng một cache line, đổi lại cần thêm trạng thái và logic. Hãy dùng mutex chuẩn trước; chỉ cân nhắc primitive thấp hơn khi profiling chỉ ra mutex là nút thắt và bạn có thể kiểm tra memory ordering, fairness cùng hành vi trên môi trường triển khai.

## Chọn cách chờ

- **Ứng dụng POSIX:** dùng `pthread_mutex_t`; để thư viện chọn fast path và slow path. Không tự xây mutex bằng một biến thường hoặc gọi futex trực tiếp nếu không viết runtime đồng bộ hóa chuyên biệt.
- **Kernel:** chọn primitive theo context. Mutex cho phép ngủ nên chỉ dùng trong context có thể sleep; spinlock dành cho vùng rất ngắn hoặc context không thể sleep. Quy tắc cụ thể còn phụ thuộc cấu hình kernel, nhất là PREEMPT_RT.
- **Tối ưu:** đo cả lúc uncontended lẫn contention, gồm thời gian CPU chờ, tail latency, số waiter và phân bố thời gian giữ khóa. Một phép đo trung bình đơn lẻ có thể che mất starvation hoặc lock convoy.

## Tóm tắt

- Mutex hiện đại thường có fast path atomic và đường chờ khi bị tranh chấp.
- Spin tiết kiệm chi phí ngủ nếu owner sắp nhả khóa; spin quá lâu làm CPU và cache traffic lãng phí.
- Futex cho kernel kiểm tra trạng thái trước khi block, tránh khe hở làm mất wakeup.
- Test-and-set đảm bảo một thread thắng thao tác lấy khóa; ticket lock thêm thứ tự cho các waiter.
- `yield`, hàng đợi ngủ và khóa hai pha giải quyết lãng phí spin theo các cách khác nhau.
- Wakeup chỉ cho waiter cơ hội chạy; waiter vẫn phải giành khóa lại.
- Dùng API mutex chuẩn trước; tối ưu thấp hơn chỉ sau khi đo và hiểu rõ memory ordering.

## Tự kiểm tra

**T1 được đánh thức sau khi T0 unlock. T1 chắc chắn đang giữ mutex chưa?** Chưa. Nó chỉ được runnable; T2 có thể lấy khóa trước, nên T1 phải thử lại.

**Owner bị deschedule khi T1 đang spin thì sao?** T1 có thể đốt CPU trong lúc owner chưa được chạy để nhả khóa. Đây là lý do spin có điều kiện và đường ngủ quan trọng.

**Vì sao futex wait nhận giá trị kỳ vọng?** Kernel chỉ block nếu trạng thái chưa đổi; điều này khép khe hở giữa lúc kiểm tra khóa và lúc ngủ.

**Ticket lock có hết mọi vấn đề fairness và hiệu năng không?** Không. Nó xếp thứ tự các vé, nhưng waiter vẫn spin trên `turn`; scheduler vẫn phải chạy thread đang tới lượt.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 28, §§28.1–28.17 (PDF được cung cấp trang 310–328): phản ví dụ cờ thường, test-and-set, compare-and-swap, load-linked/store-conditional, ticket lock, chi phí spin, `yield`, hàng đợi ngủ/đánh thức, lost-wakeup race, futex và khóa hai pha. Tên lệnh và giao thức park cụ thể được trình bày như ví dụ lịch sử/kiến trúc, không phải API portable.
- [Linux futex(2)](https://man7.org/linux/man-pages/man2/futex.2.html) và [futex(7)](https://man7.org/linux/man-pages/man7/futex.7.html): user-space synchronization, compare-and-block và thời điểm dùng syscall.
- [Linux kernel: Generic Mutex Subsystem](https://docs.kernel.org/7.2/locking/mutex-design.html): fast path, optimistic spinning và slow path trong kernel mutex.
- [Linux kernel: Lock types and their rules](https://docs.kernel.org/locking/locktypes.html): sleeping locks, spinning locks, context và các lưu ý PREEMPT_RT.

## Đọc tiếp

Mutex bảo vệ invariant dữ liệu. Khi nhiều thread cùng cập nhật cấu trúc, tiếp theo hãy xem cách đặt phạm vi khóa quanh các thao tác của cấu trúc đó.
