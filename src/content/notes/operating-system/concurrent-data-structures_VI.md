---
title: "Cấu trúc dữ liệu concurrent: từ một lock tới sharding"
category: "Operating System"
tags: ["concurrency", "data structures", "lock"]
description: "Thiết kế queue, counter và hash table an toàn khi nhiều luồng thao tác, rồi tối ưu contention có đo lường."
updated: 2026-10-28
translationKey: "operating-system/concurrent-data-structures"
---

Một cấu trúc dữ liệu tuần tự thường giả định chỉ một luồng thay đổi trạng thái tại một thời điểm. Khi nhiều thread cùng gọi `push`, `pop` hoặc cập nhật hash table, ta phải xác định các thao tác nào được quan sát như một đơn vị và những invariant nào luôn đúng.

## Bắt đầu bằng coarse-grained lock

Cách dễ kiểm chứng nhất là đặt một mutex quanh mỗi thao tác công khai. Với queue, lock giữ cho head, tail và count thay đổi nhất quán. Đây là thiết kế hợp lý cho nhiều workload; không cần lock-free chỉ vì có nhiều thread.

Điểm yếu là các thao tác độc lập cũng chờ nhau. Nếu critical section ngắn và contention thấp, chi phí có thể chấp nhận được. Đo throughput và latency trước khi chia lock.

## Counter chính xác: đúng nhưng các lần cập nhật phải chờ nhau

Counter là ví dụ nhỏ để thấy một lock có thể làm cấu trúc đúng ra sao và vì sao nó trở thành điểm nghẽn. Nếu hai thread cùng đọc `value = 10`, mỗi bên cộng 1 rồi ghi 11, kết quả cuối có thể là 11 thay vì 12. Đây là trace của một mô hình xen kẽ; trong C, không được dùng counter thường không đồng bộ để dự đoán kết quả vì data race khiến chương trình không có bảo đảm của ngôn ngữ. Đặt mutex quanh toàn bộ thao tác `increment`, `decrement` và `get` làm phép đọc–sửa–ghi của mỗi update diễn ra như một đơn vị, đồng thời buộc `get` đọc dưới cùng quy tắc khóa.

Đổi lại, dù có nhiều CPU, chỉ một thread được cập nhật counter tại một thời điểm. Figure 29.3 so sánh counter chính xác với một counter chia nhỏ: trong phép đo của sách, thời gian của counter chính xác tăng mạnh khi thêm thread tranh chấp, còn bản chia nhỏ mở rộng tốt hơn. Đây là xu hướng giải thích contention, không phải benchmark dự đoán tốc độ trên máy hiện nay.

## Fine-grained locking

Có thể dùng lock riêng cho từng bucket trong hash table, để thao tác trên bucket khác nhau chạy song song. Khi resize, cần giao thức điều phối để không thread nào nhìn cấu trúc nửa chuyển đổi. Mỗi lock nhỏ tăng khả năng song song nhưng thêm metadata, thứ tự khóa và nhánh lỗi.

Lock ordering giúp tránh deadlock: nếu thao tác cần hai lock, mọi thread phải lấy chúng theo cùng thứ tự toàn cục. Không nên khóa container trong một thứ tự dựa trên hash không ổn định nếu có thể tạo chu trình.

## Sharding và partitioning

Sharding tách trạng thái thành nhiều phần theo key hoặc worker. Ví dụ, mỗi shard có counter riêng; khi cần tổng, chương trình cộng chúng. Điều này giảm contention trên một biến nóng nhưng làm snapshot nhất quán và merge phức tạp hơn.

Một ví dụ là **sloppy counter**: mỗi CPU có local counter/lock riêng và thỉnh thoảng chuyển phần cộng dồn sang global counter. Thread thường chỉ khóa local counter của CPU mình. Khi local chạm ngưỡng `S`, nó lấy thêm lock của global counter, cộng phần local vào global rồi đặt local về 0. `get()` chỉ khóa và đọc global nên chạy nhanh, nhưng có thể trả về một tổng gần đúng.

Với `P` CPU, mỗi cập nhật tăng 1 và transfer hoàn tất trước khi update trả về, sau mỗi thao tác xong mỗi local giữ nhiều nhất `S−1` đơn vị chưa chuyển. Vì thế một lần `get()` chỉ đọc global có thể thiếu tối đa `P × (S−1)`. Nếu phép đọc có thể chen giữa lúc local vừa chạm `S` và lúc nó chuyển sang global, dùng cận bảo thủ `P × S`. Nếu update cộng số lượng lớn hơn 1, cần cộng phần vượt ngưỡng trước khi flush vào cận. Với update âm, phải phân tích lại theo quy tắc flush; không áp dụng nguyên công thức này.

Muốn đọc **tổng chính xác**, có thể lần lượt khóa mọi local counter theo cùng một thứ tự, cộng chúng với global rồi mở khóa. Cách này tạo điểm đồng bộ toàn cục và làm các cập nhật chờ nhau; lấy nhiều lock không theo thứ tự nhất quán còn có thể gây deadlock. `S` thấp giúp kết quả global sát hơn nhưng chuyển dữ liệu thường xuyên, làm global lock nóng. `S` cao giảm tranh chấp nhưng tăng độ trễ dữ liệu. Bởi vậy, sloppy counter hợp với telemetry có thể chịu sai số tạm thời, không phù hợp cho số dư tài khoản cần chính xác.

Ví dụ có hai CPU-local counter, `S = 3` và global `G = 0`. CPU 0 cộng ba lần, rồi chuyển `3` vào G và đặt local về `0`. CPU 1 mới cộng hai lần, nên trạng thái là `G=3`, `L0=0`, `L1=2`. `get()` chỉ đọc G trả `3`, trong khi tổng logic đã là `5`; sai lệch hiện tại là `2`. Khi local còn dưới S, mỗi CPU có thể đang giữ tối đa `S−1` đơn vị chưa chuyển. Nếu thao tác tăng biến thiên lớn, cần tính thêm khoảng thời gian cập nhật đã vượt ngưỡng nhưng chưa hoàn tất bước transfer.

Partitioning hiệu quả khi thao tác thường tập trung trong một shard. Nếu mọi request dùng cùng key, contention vẫn ở shard đó. Hash phân phối không đều cũng tạo hot spot.

## Lock-free không đồng nghĩa không chờ

Lock-free algorithm dùng atomic operation để cập nhật trạng thái mà không giữ mutex, nhưng thread vẫn có thể retry vòng lặp nhiều lần và CPU vẫn tranh cache line. Wait-free mạnh hơn: mỗi thao tác hoàn thành trong số bước hữu hạn cho từng thread theo định nghĩa thuật toán, nhưng khó xây và không phải thư viện nào cũng cung cấp.

CAS loop cần xử lý ABA, reclamation bộ nhớ và memory ordering. Một queue lock-free nhỏ nhìn có vẻ gọn nhưng có thể khó chứng minh và kém hơn mutex trên workload thực. Dùng implementation đã được kiểm chứng nếu cần.

## Chọn cấu trúc theo API và workload

Xác định trước: đọc/ghi tỷ lệ bao nhiêu, có cần thứ tự toàn cục không, queue có giới hạn không, thread có block được không, latency tail quan trọng thế nào. SPSC queue (một producer, một consumer) có giả định đơn giản hơn MPMC queue (nhiều producer/consumer); thay đổi số worker có thể làm implementation sai.

### Linked list: khóa đúng vùng cập nhật

Một linked list có thể bắt đầu bằng một lock cho toàn danh sách. Khi chèn đầu danh sách, cấp phát node và điền `key` trước khi lấy lock; sau đó, trong critical section, đọc `head` hiện tại, gán nó vào `new.next` rồi đổi `head = new`. Nếu cấp phát thất bại, chưa có lock nào cần nhả. Khi tìm kiếm, giữ lock trong lúc lần theo các `next` để node không bị thay đổi hoặc giải phóng giữa chừng. Mọi nhánh return sau khi lấy lock đều phải unlock.

**Lock coupling** (còn gọi là hand-over-hand locking) gắn lock với từng node. Khi đang giữ lock A, thread đọc liên kết `A.next` để biết node B là gì, lấy lock B nếu node đó tồn tại, rồi mới nhả lock A. Nhờ vậy, nhiều thread có thể ở các đoạn khác nhau của list. Nhưng mỗi bước duyệt lại phải acquire/release lock, còn xóa node cần phối hợp cả quyền sở hữu node và việc thread khác có thể đang giữ tham chiếu. Với list lớn, overhead này có thể cao hơn lợi ích; sách đề nghị chỉ cân nhắc sau khi đo.

### Queue: tách khóa ở hai đầu

Queue có thể bảo vệ `head` và `tail` bằng một mutex duy nhất. Cách khác, như queue hai-lock của Michael–Scott trong Figure 29.9, dùng một node giả (*dummy* hoặc *sentinel*) không chứa phần tử thật; khi queue rỗng, `head` và `tail` cùng trỏ tới node đó. Enqueue khóa phía `tail`, nối node mới vào cuối rồi cập nhật `tail`; dequeue khóa phía `head`, kiểm tra node kế tiếp, lấy giá trị và tiến `head`. Hai đầu có thể được thao tác độc lập thường xuyên hơn.

Khi dequeue, node đầu cũ được giải phóng còn node vừa lấy giá trị trở thành dummy mới. Nếu không có node kế tiếp, queue đang rỗng và dequeue trả trạng thái rỗng thay vì đọc giá trị từ sentinel. Đây là queue concurrent không giới hạn; để producer đợi khi đầy hoặc consumer đợi khi rỗng, cần thêm predicate được bảo vệ cùng condition variable/semaphore.

Hai mutex riêng không tự đồng bộ việc enqueue ghi `tail.next` với dequeue đọc liên kết đó. Một triển khai bằng ngôn ngữ có memory model cần công bố `next` an toàn, chẳng hạn atomic link với release/acquire phù hợp. Pseudocode trong sách giải thích cấu trúc dữ liệu; không nên xem nó là mã C portable dùng nguyên trạng. [Pseudocode queue hai-lock của Michael–Scott](https://www.cs.rochester.edu/research/synchronization/pseudocode/queues.html) là nguồn tham khảo thêm.

### Hash table: chia contention theo bucket

Hash table concurrent trong Figure 29.10 chia bảng thành 101 bucket; mỗi bucket có một linked list và lock riêng. Nếu `bucket = hash(key) mod 101`, key 41 và 142 cùng vào bucket 41 nên vẫn tranh một lock, còn key rơi vào bucket 43 có thể tiến hành đồng thời. Nhiều bucket chỉ giúp khi phân bố key/workload không dồn vào một vài bucket.

Ví dụ trên giả sử hash không âm; trong code thật, không dùng phép `%` trực tiếp nếu biểu diễn key có thể làm kết quả âm. Figure 29.11 cho thấy trong benchmark của sách, hash table có lock theo bucket tăng tốt hơn linked list chỉ có một lock khi số lần insert tăng. Hình giúp giải thích việc giảm serialization, không cung cấp tốc độ tham chiếu cho máy hiện nay.

Resize hash table cần giao thức chuyển bucket: khóa toàn bảng khi chuyển dễ suy luận nhưng chặn truy cập; chuyển dần cần version/state để mỗi thao tác biết bucket thuộc bảng nào và không bỏ sót cập nhật. Resize không chỉ là “cấp thêm mảng”, vì node có thể đang được thread khác duyệt. Hãy bắt đầu từ cách khóa dễ kiểm chứng, rồi chỉ chia lock hoặc shard khi phép đo cho thấy contention là nút thắt.

## Tóm tắt

- Bảo vệ invariant với coarse lock là điểm khởi đầu tốt.
- Fine-grained lock tăng song song nhưng làm thứ tự khóa phức tạp.
- Sharding giảm hot spot nếu workload phân phối được.
- Lock per-bucket cho phép các key khác bucket chạy đồng thời; resize cần protocol riêng.
- Lock-free vẫn có retry, cache contention và vấn đề reclamation.
- Chọn theo workload và hợp đồng API; benchmark trước khi tối ưu.

## Tự kiểm tra

**Lock-free có nghĩa mọi thread luôn tiến triển đều nhau?** Không. Một thread có thể retry nhiều lần trong khi hệ thống vẫn tiến triển nhờ thread khác.

**Thay mutex bằng CAS chắc chắn giảm latency?** Không; cache line contention và retry có thể làm kết quả tệ hơn.

**Queue SPSC có thể dùng nguyên vẹn cho nhiều producer?** Không; giả định đồng thời khác làm mất bảo đảm.

**Có ba CPU-local counter, `S = 4`, global bằng 18 và local lần lượt là 3, 0, 2. Một `get()` chỉ đọc global sẽ trả gì, và tổng logic là bao nhiêu?** Nó trả 18; tổng logic là `18 + 3 + 0 + 2 = 23`. Sai lệch hiện tại là 5. Với các update tăng 1 và trạng thái sau khi update hoàn tất, mỗi local giữ nhiều nhất `S−1 = 3`, nên sai lệch tối đa là `3 × 3 = 9`.

**Hai mutex `headLock` và `tailLock` có tự làm việc ghi `tail.next` an toàn cho dequeue không?** Không. Dequeue không lấy `tailLock`, nên cần cơ chế công bố liên kết theo memory model; tách mutex chỉ giảm tranh chấp, không tự tạo đồng bộ cho mọi field.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 29, §§29.1–29.5 (PDF được cung cấp trang 333–344): counter chính xác và sloppy counter, trace ngưỡng/local-to-global, benchmark scalability, linked list và nhánh lỗi, lock coupling, queue hai lock với dummy node, hash table theo bucket, và đánh đổi giữa mức concurrency với overhead. Figures 29.1–29.11 được rà trực quan; số đo cũ được giải thích theo xu hướng, không dùng làm benchmark hiện hành.
- [Maged M. Michael và Michael L. Scott, “Nonblocking Algorithms and Preemption-Safe Locking” (1998)](https://www.cs.rochester.edu/u/scott/papers/1998_JPDC_nonblocking.pdf): bài gốc có pseudocode queue hai lock và thảo luận cách tách thao tác enqueue/dequeue.
- [POSIX.1-2024 mutex contract](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_mutex_lock.html): đồng bộ hóa truy cập dữ liệu qua mutex.
- Xem thêm [lock và memory ordering](../locks-and-mutexes/) trước khi tự cài đặt cấu trúc dùng atomic.

## Đọc tiếp

Khi lỗi đồng thời không còn là race mà là chờ nhau mãi, xem bài về deadlock và livelock.
