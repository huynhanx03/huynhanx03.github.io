---
title: "Lập lịch đa lõi: coherence, affinity và cân bằng tải"
category: "Operating System"
tags: ["scheduling", "multiprocessor", "cpu affinity", "cache coherence"]
description: "Hiểu vì sao nhiều lõi làm nảy sinh tranh chấp cache, lock contention và mất cân bằng tải; so sánh hàng đợi toàn cục với hàng đợi riêng từng CPU."
updated: 2026-10-29
translationKey: "operating-system/multiprocessor-scheduling"
---

Trên máy một lõi, scheduler chọn **task nào chạy tiếp**. Trên máy nhiều lõi, nó còn phải quyết định **task chạy trên CPU nào**. Nếu chỉ rải việc cho đều, task có thể mất dữ liệu đang nóng trong cache. Nếu luôn giữ task tại chỗ, một CPU có thể quá tải trong khi CPU khác rảnh.

Để hiểu lựa chọn này, ta cần tách ba câu hỏi thường bị gộp làm một:

1. Các lõi nhìn thấy dữ liệu chia sẻ nhất quán bằng cách nào?
2. Làm sao tránh hai luồng cùng sửa một cấu trúc dữ liệu sai cách?
3. Làm sao phân việc giữa các CPU mà không trả quá nhiều chi phí đồng bộ và mất locality?

## Cache coherence giữ các bản sao dữ liệu nhất quán

Mỗi CPU thường có cache riêng để tránh phải đọc RAM chậm sau mỗi lần dùng dữ liệu. Nếu chương trình dùng lại cùng dữ liệu, cache tận dụng **temporal locality**; nếu nó đọc các địa chỉ gần nhau, cache tận dụng **spatial locality**. Đó là lý do một task thường chạy nhanh hơn khi quay lại CPU vừa xử lý nó.

Nhưng giờ hãy xét hai lõi cùng có thể nhìn thấy một địa chỉ `x`:

1. CPU 0 đọc `x = 5`; giá trị này được đưa vào cache của CPU 0.
2. CPU 0 ghi `x = 9`; cache của nó có bản mới, còn một bản khác có thể vẫn ghi `5`.
3. Task chuyển sang CPU 1 và đọc `x`.

Nếu CPU 1 dùng bản cũ, cùng một vùng nhớ sẽ có hai giá trị mà chương trình quan sát được. Phần cứng giải quyết lớp vấn đề này bằng **cache-coherence protocol**. Các cache theo dõi quyền sở hữu/bản sao của cache line; cơ chế như bus snooping có thể phát hiện một lõi ghi và làm bản sao ở lõi khác mất hiệu lực hoặc được cập nhật. Với write-back cache, dữ liệu vừa ghi có thể còn nằm trong cache thay vì lập tức xuống RAM, khiến việc phối hợp coherence phức tạp hơn. Chi tiết giao thức phụ thuộc kiến trúc, nhưng mục tiêu là các lõi có một cách nhìn nhất quán về vùng nhớ chia sẻ.

Coherence **không** có nghĩa mọi chuỗi lệnh của chương trình tự trở thành nguyên tử. Nó giúp các lõi không đọc mãi một bản sao cũ của cùng địa chỉ; nó không quyết định rằng một thao tác gồm nhiều bước phải chạy trọn vẹn trước luồng khác.

## Coherence không thay thế lock

Giả sử danh sách liên kết có `head` trỏ tới `A`, rồi tới `B`. Hàm lấy phần tử đầu có thể được viết như sau:

```text
List_Pop():
    tmp   = head
    value = tmp.value
    head  = tmp.next
    free(tmp)
    return value
```

Nếu T1 và T2 cùng gọi hàm, một lịch xen kẽ hợp lệ là:

| Bước | T1 | T2 | `head` |
| --- | --- | --- | --- |
| 1 | đọc `head` → `A` |  | `A` |
| 2 |  | đọc `head` → `A` | `A` |
| 3 | đọc `A.value` | đọc `A.value` | `A` |
| 4 | ghi `head = A.next` |  | `B` |
| 5 |  | ghi `head = A.next` | `B` |
| 6 | giải phóng `A`, trả giá trị của A | giải phóng `A`, trả cùng giá trị | `B` |

Kết quả sai không phải vì T2 nhất thiết đọc một bản cache cũ. Cả hai lõi có thể thấy đúng các lần ghi vào `head`, nhưng hai lần `pop` vẫn cùng lấy `A`; chương trình có thể trả trùng phần tử hoặc giải phóng cùng vùng nhớ hai lần. **Cache coherence giữ bản sao dữ liệu nhất quán; lock tạo loại trừ lẫn nhau cho cả đoạn thao tác cần bảo vệ.** Có thể xây cấu trúc lock-free, nhưng phối hợp cập nhật nhiều bước theo cách nguyên tử khó hơn và chỉ đúng khi thiết kế đáp ứng các bảo đảm cần thiết; đó không phải cách bỏ lock miễn phí.

Đặt lock quanh hàm sẽ tuần tự hóa các lần `pop` và khôi phục tính đúng. Đổi lại, khi nhiều CPU cùng chờ một lock trên cấu trúc dùng chung, chúng phải tranh nhau quyền truy cập. Số lõi tăng không đảm bảo throughput tăng; thời gian chờ lock và chi phí quản lý nó có thể ăn mất phần song song.

## Cache affinity là locality, không phải tính đúng

Sau khi task chạy trên CPU 0, dữ liệu và địa chỉ dịch gần đây của nó có thể còn trong cache/TLB gần CPU đó. Nếu scheduler đưa task sang CPU 1, task vẫn có thể chạy đúng nhờ cơ chế coherence và bộ nhớ ảo, nhưng CPU 1 có thể phải nạp lại dữ liệu hoặc nhận quyền sở hữu cache line. Giữ task trên CPU cũ khi điều đó có lợi gọi là **cache affinity**.

Affinity là một ưu tiên hiệu năng, không phải bảo đảm tuyệt đối và không phải lock. **CPU affinity** thường nói về tập CPU mà task được phép chạy; scheduler có thể ưu tiên CPU quen thuộc trong tập hợp đó. Pin mọi worker vào một lõi có thể giữ cache nóng nhưng cũng khiến lõi ấy thành nút nghẽn.

Đừng gộp cache locality với **NUMA locality**. Cache locality nói về dữ liệu đang ở cache gần lõi nào; NUMA locality nói về vùng RAM nào gần node/socket nào. Một task có thể bị ảnh hưởng bởi cả hai, và migration giữa socket có thể làm thay đổi cả vị trí CPU lẫn chi phí truy cập RAM.

## Một hàng đợi toàn cục đơn giản nhưng khó mở rộng

**Single-queue multiprocessor scheduling (SQMS)** đặt mọi task sẵn sàng vào một hàng đợi chung. Mỗi CPU lấy task tiếp theo từ hàng đó. Nếu cần chọn các job tốt nhất theo chính sách, scheduler có thể nhìn một danh sách duy nhất thay vì phải so sánh nhiều queue.

Điểm yếu đầu tiên là mọi CPU cùng sửa cấu trúc queue. Một lock bảo vệ queue giúp code đúng, nhưng lock đơn trở thành điểm tranh chấp khi số CPU tăng. Điểm yếu thứ hai là task dễ đổi CPU. Với queue `A → B → C → D → E` và bốn CPU chạy Round Robin, các lượt có thể thành:

| Lượt | CPU 0 | CPU 1 | CPU 2 | CPU 3 |
| --- | --- | --- | --- | --- |
| 1 | A | B | C | D |
| 2 | E | A | B | C |
| 3 | D | E | A | B |

Như vậy A–D liên tục luân phiên giữa lõi; dữ liệu nóng của chúng cũng phải chạy theo. Scheduler có thể thêm affinity để giữ A, B, C, D ở lõi ban đầu và chỉ chuyển E khi cần lấp chỗ trống. Đổi lại, việc giữ affinity và bảo đảm công bằng trở nên phức tạp hơn.

SQMS vì thế dễ hình dung và tận dụng tải chung, nhưng lock contention làm giảm khả năng mở rộng còn chuyển CPU thường xuyên làm locality kém đi.

## Queue riêng từng CPU mở rộng tốt hơn, nhưng dễ lệch tải

**Multi-queue multiprocessor scheduling (MQMS)** thường cho mỗi CPU một run queue. Task được đặt vào một queue theo heuristic — chẳng hạn chọn ngẫu nhiên hoặc queue ngắn hơn — rồi mỗi CPU chọn task từ queue của mình, chẳng hạn theo Round Robin. Quy tắc đặt ban đầu không thể tự ngăn tải lệch khi task hoàn tất hoặc có việc mới xuất hiện.

Ví dụ có hai CPU và bốn task:

```text
Q0: A → C       Q1: B → D
```

Mỗi CPU có thể chạy queue của mình mà không khóa một queue toàn cục ở mỗi lượt. Task thường ở lại cùng CPU nên cache affinity cũng tự nhiên hơn. Nhưng quyết định đặt task ban đầu giờ có thể tạo ra mất cân bằng.

Giả sử C hoàn tất, còn các queue là `Q0: A` và `Q1: B → D`. CPU 0 chạy A suốt; CPU 1 chia thời gian giữa B và D. Nếu đo trên tổng năng lực của cả hai CPU, A nhận 50% CPU toàn máy, B nhận 25%, D nhận 25%. Đó có thể không phải mức chia mong muốn, dù mỗi queue riêng vẫn đang chạy đúng Round Robin.

Nếu A cũng hoàn tất, Q0 rỗng còn Q1 vẫn có B và D. CPU 0 rảnh trong khi CPU 1 còn việc. Đây là **load imbalance**: công việc đang chờ không được phân bố đều trên các CPU có thể chạy nó.

## Migration và work stealing sửa lệch tải có chi phí

Kernel có thể **migrate** một task từ queue đông sang CPU rảnh. Nếu chỉ cần chuyển một task để lấp CPU đang trống, quyết định khá rõ. Nếu một queue luôn có nhiều việc hơn queue kia, một lần chuyển có thể chỉ làm hai bên cân bằng trong chốc lát.

Một cách tiếp cận là **work stealing**. Queue ít việc (source) thỉnh thoảng kiểm tra queue nhiều việc (target), rồi lấy một hoặc vài task nếu chênh lệch vượt một ngưỡng. Tần suất kiểm tra và ngưỡng đều là chính sách:

- Kiểm tra quá thường xuyên làm tăng chi phí tìm queue, đồng bộ và migration.
- Kiểm tra quá thưa để CPU rảnh hoặc quá tải lâu hơn.
- Chuyển task có thể cải thiện mức sử dụng CPU nhưng làm mất cache/NUMA locality.

Không có một ngưỡng đúng cho mọi workload. Scheduler phải cân bằng lợi ích của việc dùng thêm CPU với chi phí di chuyển và giữ trạng thái cục bộ. Đây là lý do “queue riêng” cần cơ chế cân bằng tải đi kèm.

## Ba scheduler Linux trong phiên bản sách

*Operating Systems: Three Easy Pieces* ghi lại bức tranh Linux ở thời điểm sách được viết: khi ấy chưa có một lựa chọn lập lịch đa lõi duy nhất được cộng đồng Linux thống nhất; O(1) và CFS dùng nhiều queue, còn BFS dùng một queue. Đây là các ví dụ lịch sử cho thấy nhiều cách tổ chức và chính sách đã được thử; chúng không khẳng định các tên và chi tiết ấy vẫn mô tả Linux ngày nay.

Các scheduler này còn khác nhau ở cách chia CPU. O(1) thay đổi priority của process theo thời gian, gần với ý tưởng MLFQ, rồi ưu tiên process có priority cao; khả năng phản hồi cho chương trình tương tác là một mục tiêu rõ rệt. CFS theo hướng chia CPU theo tỷ lệ xác định. BFS cũng chia theo tỷ lệ nhưng phiên bản sách mô tả BFS dùng EEVDF. Như vậy, “một queue hay nhiều queue” nói về cách tổ chức; nó không tự quyết định scheduler ưu tiên phản hồi, công bằng hay thông lượng theo cách nào.

## Lập lịch công bằng của Linux hiện nay

Tài liệu scheduler hiện hành của Linux mô tả EEVDF: theo dõi virtual run time và lag của mỗi task runnable, rồi chọn task đủ điều kiện có virtual deadline sớm nhất. Task nhận ít CPU hơn phần chia công bằng có thể sớm đủ điều kiện chạy; lát chạy ngắn được yêu cầu có thể tăng khả năng phản hồi cho công việc nhạy latency. Đây là chính sách hiện tại đặt lên cùng các bài toán đa lõi đã phân tích ở trên: đưa task vào queue nào, giữ CPU affinity ra sao, xử lý contention/locality và cân bằng tải. Dù tên EEVDF cũng xuất hiện trong phần BFS của sách, không nên suy ra hai mô tả là cùng một bản triển khai.

Hành vi cụ thể phụ thuộc kernel version, scheduling class, policy của task và cấu hình máy. Khi cần hiểu một hệ thống thật, dùng tài liệu chính thức của kernel đang xét; đừng suy mọi chi tiết triển khai từ mô hình queue khái quát hoặc từ sách nguồn.

## Chọn cách nghĩ khi phân tích máy nhiều lõi

Khi một chương trình không tăng tốc như mong đợi, lần lượt hỏi:

1. **Có thật việc song song để chạy không?** Nếu chỉ một luồng runnable thì thêm CPU không tạo thêm phần việc.
2. **Các luồng có tranh dữ liệu hoặc lock không?** Coherence không giải quyết race ở mức thao tác.
3. **Queue đang dùng chung hay riêng?** Queue chung có thể tranh lock; queue riêng có thể lệch tải.
4. **Task có được giữ gần dữ liệu không?** Cache/NUMA locality ảnh hưởng hiệu năng nhưng không thay thế tính đúng.
5. **Migration có giải quyết nút nghẽn đủ để bù chi phí không?** Đo workload thật thay vì bật affinity hay cân bằng thường xuyên theo cảm tính.

Giới hạn song song tuần tự, lock contention và băng thông bộ nhớ cũng giải thích vì sao số lõi không chuyển thẳng thành mức tăng tốc tương ứng. Định luật Amdahl giúp ước lượng phần tuần tự; trace profiler giúp tìm nơi chương trình thật sự chờ.

## Tự kiểm tra

**T1 và T2 đều đọc được giá trị mới nhất của `head`; vậy hai lần `pop` chắc chắn lấy hai node khác nhau chứ?** Không. Coherence không gộp chuỗi đọc–cập nhật–giải phóng thành một thao tác nguyên tử. Hai luồng vẫn có thể đọc A trước khi một luồng hoàn tất; cần lock hoặc cấu trúc lock-free được thiết kế đúng.

**Vì sao SQMS có thể mất hiệu năng khi thêm CPU dù luôn có job trong queue?** Các CPU tranh lock trên queue chung và task có thể đổi lõi, làm tăng chi phí đồng bộ và giảm cache affinity.

**Nếu một queue riêng hết việc còn queue kia có hai task, cứ steal một task là giải quyết xong chứ?** Một lần steal có thể cân bằng hiện tại, nhưng việc đến/kết thúc của task tiếp tục làm trạng thái đổi. Kiểm tra quá thường xuyên tốn chi phí; quá thưa thì để tải lệch kéo dài.

**Pin mọi task vào CPU đã chạy nó có luôn tốt hơn không?** Không. Nó có thể giữ locality nhưng làm một CPU quá tải và CPU khác rảnh. Pin chỉ có ý nghĩa khi giới hạn workload/topology đã được đo và cân nhắc.

## Đọc tiếp và nguồn

Đọc tiếp bài [Lock và mutex](/vi/notes/operating-system/locks-and-mutexes/) để xem cách bảo vệ đoạn dữ liệu chia sẻ, rồi tới bài [NUMA](/vi/notes/operating-system/numa-memory-locality/) để phân tích vị trí RAM theo node. Trong sách, phần này là *Operating Systems: Three Easy Pieces*, chương 10, “Multiprocessor Scheduling (Advanced)”, PDF trang 117–126; sơ đồ cache, list race, SQMS, MQMS và work stealing ở các hình 10.1–10.3 cùng các trace trên PDF trang 122–125.

Để đọc policy công bằng hiện hành của Linux, xem [tài liệu EEVDF của Linux kernel](https://docs.kernel.org/scheduler/sched-eevdf.html). Khi cần chi tiết triển khai, hãy kiểm tra tài liệu đúng kernel version và scheduling policy.
