---
title: "Concurrency: nhiều luồng cùng tiến triển"
category: "Operating System"
tags: ["concurrency", "thread", "race condition"]
description: "Phân biệt concurrency với parallelism và hiểu vì sao xen kẽ thực thi làm lộ lỗi trên trạng thái dùng chung."
updated: 2026-10-28
translationKey: "operating-system/concurrency-fundamentals"
---

Một chương trình có thể xử lý nhiều việc bằng cách để các luồng tiến triển xen kẽ, dù CPU chỉ có một lõi. Trên máy nhiều lõi, một số luồng còn có thể chạy thật sự cùng lúc. Cả hai tình huống đều tạo bài toán chung: kết quả không nên phụ thuộc vào một thứ tự chạy ngẫu nhiên mà chương trình không kiểm soát.

## Concurrency và parallelism

**Concurrency** là cách tổ chức nhiều công việc có thể tiến triển trong các khoảng thời gian chồng lấp. **Parallelism** là thực hiện nhiều công việc đồng thời trên các tài nguyên tính toán khác nhau. Một chương trình concurrent có thể chạy trên một lõi; chương trình parallel cần phần cứng thực thi song song.

Có hai lý do thường gặp để dùng nhiều thread. Với phép tính trên mảng lớn, ta có thể chia các đoạn độc lập cho nhiều thread để chạy trên nhiều lõi; cách này chỉ có lợi khi phần tính toán đủ song song và không bị giới hạn bởi memory bandwidth hay chi phí chia/gộp việc. Với tác vụ chờ network, disk hoặc page fault, thread đang chờ có thể block để scheduler chạy thread khác; việc đó chồng lấp thời gian chờ với công việc khác chứ không làm thiết bị I/O phản hồi nhanh hơn.

Process cũng có thể chạy công việc song song hoặc chồng lấp I/O. Thread tiện khi các worker cần chia sẻ dữ liệu trong cùng address space, nhưng chính vùng nhớ dùng chung tạo thêm trách nhiệm đồng bộ. Nếu các tác vụ cần cách ly và ít trao đổi dữ liệu, process có thể là lựa chọn rõ ràng hơn. Dù dùng process hay thread, chuyển ngữ cảnh, đồng bộ, giao tiếp và tranh chấp cache vẫn có chi phí.

## Interleaving làm thay đổi kết quả

Giả sử hai thread cùng tăng biến `count` từ 0. Phép `count++` thường là chuỗi đọc, cộng, ghi chứ không phải thao tác nguyên tử:

```text
Thread A: đọc 0
Thread B: đọc 0
Thread A: ghi 1
Thread B: ghi 1
```

Kết quả cuối là 1 thay vì 2. Lỗi này là **race condition**: kết quả phụ thuộc vào thứ tự các thao tác đồng thời. **Data race** xảy ra khi nhiều luồng truy cập cùng một vị trí bộ nhớ đồng thời, có ít nhất một thao tác ghi, mà không được đồng bộ theo mô hình bộ nhớ của ngôn ngữ. Hai thuật ngữ liên quan nhưng không hoàn toàn đồng nghĩa.

Trace trên minh họa một lịch chạy gây lost update; nó không dự đoán đầy đủ hành vi của chương trình C đang có data race. Theo C11, hai thao tác xung đột không atomic giữa các thread mà không có quan hệ happens-before tạo data race và dẫn tới undefined behavior. `volatile` cũng không biến `count++` thành atomic; ví dụ OSTEP dùng `volatile int` để phục vụ minh họa nhưng không phải mẫu code đồng bộ đúng theo chuẩn C. Dùng mutex hoặc atomic operation theo đúng mục tiêu của chương trình.

### Theo dấu lost update trong Figure 26.7

Sách cho thấy lỗi ngay ở các lệnh máy. Giả sử `counter=50`; mỗi thread nạp giá trị vào thanh ghi `eax`, cộng 1 trong thanh ghi rồi ghi ngược ra bộ nhớ:

```text
T1: mov counter, %eax     // eax=50; memory=50
T1: add $1, %eax          // eax=51; memory=50
                           // interrupt: kernel saves T1's registers
T2: mov counter, %eax     // eax=50; memory=50
T2: add $1, %eax          // eax=51; memory=50
T2: mov %eax, counter     // eax=51; memory=51
                           // interrupt: kernel restores T1's eax=51
T1: mov %eax, counter     // eax=51; memory=51
```

Hai lần tăng lẽ ra đưa `counter` lên 52, nhưng kết quả là 51. Bước cộng của T1 chưa cập nhật bộ nhớ; nó chỉ đổi thanh ghi của T1. Khi T1 bị ngắt, kernel lưu thanh ghi để T1 có thể tiếp tục sau này. T2 đọc cùng giá trị cũ 50 và ghi 51; T1 trở lại với bản 51 đã giữ trong thanh ghi rồi ghi đè 51 thêm lần nữa. Địa chỉ và lệnh cụ thể trong hình là ví dụ x86 của sách; invariant cần bảo vệ—mỗi lần tăng phải được tính dựa trên giá trị mới nhất—không phụ thuộc ISA.

## Critical section và atomicity

Đoạn code truy cập trạng thái dùng chung cần một quy tắc bảo vệ. Critical section là vùng mà các thread phải phối hợp để không tạo lịch chạy làm hỏng invariant. Nếu cập nhật số dư cần bảo đảm “không âm”, invariant đó có thể đòi hỏi khóa cả chuỗi kiểm tra và cập nhật, không chỉ phép ghi cuối.

Atomic operation xuất hiện như một thao tác không bị quan sát ở trạng thái nửa chừng theo hợp đồng của kiến trúc/ngôn ngữ. Atomic không có nghĩa cả thuật toán nhiều bước tự động trở thành nguyên tử; cần thiết kế đúng order và phạm vi đồng bộ.

Ý “all or nothing” còn xuất hiện ngoài concurrency: filesystem có thể dùng journal hoặc copy-on-write để phục hồi một chuyển trạng thái sau crash; database gom nhiều thao tác thành transaction. Đây là cùng một trực giác về trạng thái trung gian không được công bố, nhưng failure model và cơ chế bảo đảm khác nhau. Mutex bảo vệ khỏi interleaving của thread không tự làm dữ liệu bền qua mất điện; journal không tự bảo vệ invariant giữa hai thread.

## Chờ một luồng khác

Không phải mọi phối hợp đều nhằm bảo vệ critical section. Có lúc một thread phải ngủ cho tới khi thread khác hoàn thành một việc — ví dụ I/O xong hoặc producer đưa dữ liệu vào queue. Đây là bài toán chờ/đánh thức, được xử lý bằng condition variable hoặc primitive tương tự; chờ không nên biến thành vòng lặp bận kiểm tra điều kiện.

Concurrency quan trọng trong môn hệ điều hành vì chính kernel là chương trình concurrent đầu tiên: interrupt và nhiều CPU có thể chạm cùng lúc vào page table, danh sách process, inode hoặc bitmap cấp phát. Kernel cũng cần bảo vệ invariant của mình; race trong kernel có thể làm hỏng trạng thái toàn hệ thống.

## Lịch chạy không do chương trình quyết định hoàn toàn

Thread có thể bị ngắt giữa hai lệnh, block vì I/O hoặc chạy trên lõi khác. Compiler và CPU cũng có thể đổi thứ tự nội bộ nếu vẫn giữ ngữ nghĩa được cho phép. Vì vậy, code đúng không nên dựa vào “lần nào cũng chạy A trước B” trừ khi có cơ chế thiết lập quan hệ thứ tự.

Stress test có thể làm lỗi dễ xuất hiện hơn nhưng không chứng minh lỗi không tồn tại. Hãy mô tả invariant, tìm dữ liệu chia sẻ, xác định synchronization edge, rồi dùng công cụ race detector nếu ngôn ngữ hỗ trợ.

## Thực hành: lần theo một interleaving

Viết `count++` như ba bước đọc, cộng và ghi. Với hai thread, liệt kê các cách xen kẽ hợp lệ và tính giá trị cuối; sau đó đặt lock quanh critical section rồi lặp lại. Thử thêm một vòng chờ “đợi thread kia đổi cờ” và xem khi nào nó chỉ đốt CPU mà không tiến triển. Mục tiêu là chỉ ra đúng thao tác nào phải được bảo vệ và thao tác nào chỉ cần chờ/đánh thức.

## Các cách giảm trạng thái dùng chung

- **Ownership:** một luồng chịu trách nhiệm sửa dữ liệu.
- **Message passing:** gửi bản tin giữa các worker thay vì cùng ghi một cấu trúc.
- **Immutable data:** sau khi công bố, dữ liệu không đổi.
- **Synchronization:** lock, condition variable, semaphore hoặc atomic được dùng quanh invariant.

Không có lựa chọn nào tốt tuyệt đối. Message passing vẫn có thể cần đồng bộ ở queue; immutable data có thể tốn sao chép; lock đơn giản nhưng có thể giảm parallelism. Chọn cách làm rõ quyền sở hữu và vòng đời dữ liệu.

## Chỉ thêm concurrency khi bài toán cần

Trước khi tạo thread, hãy hỏi liệu chương trình có thật sự cần nhiều việc tiến triển cùng lúc hay chỉ cần một luồng điều khiển dễ hiểu. Concurrency có chi phí: phải nghĩ tới nhiều cách xen kẽ, phối hợp trạng thái và xử lý lỗi khó tái hiện. Nếu một luồng đáp ứng được yêu cầu, đó thường là thiết kế dễ kiểm chứng hơn.

Khi cần, ưu tiên mẫu đã quen thuộc như lock quanh invariant hoặc producer–consumer queue thay vì tự tạo giao thức phối hợp mới. Nếu mục tiêu là **parallelism** trên dữ liệu lớn, có thể tìm abstraction gom bớt đồng bộ mức thấp. MapReduce là một ví dụ: chia dữ liệu thành phần để xử lý độc lập (map), rồi gộp kết quả (reduce). Nó không phù hợp mọi workload, nhưng có thể tránh việc mỗi bước tính toán phải tự quản lý lock và condition variable.

Đây không phải quy tắc cấm concurrency. Hãy dùng nó khi độ phản hồi, I/O chồng lấp hoặc thông lượng song song cần thiết xứng đáng với phần phức tạp phải trả thêm.

## Tóm tắt

- Concurrency nói về nhiều công việc tiến triển; parallelism nói về thực thi đồng thời.
- Race condition làm kết quả phụ thuộc thứ tự interleaving.
- Data race là một loại truy cập xung đột thiếu đồng bộ theo mô hình ngôn ngữ.
- Bảo vệ invariant, không chỉ một lệnh riêng lẻ.
- Cách đơn giản nhất đôi khi là giảm hoặc loại bỏ trạng thái dùng chung.

## Tự kiểm tra

**Một lõi CPU có thể chạy chương trình concurrent không?** Có; scheduler xen kẽ các thread.

**Atomic increment khiến toàn bộ hàm cập nhật tài khoản nguyên tử?** Không; chỉ thao tác atomic được bảo đảm theo hợp đồng của nó.

**Race condition chỉ xảy ra trên nhiều lõi, và stress test có chứng minh chương trình race-free không?** Không. Interleaving trên một lõi cũng đủ tạo lỗi, còn stress test không thể bao phủ mọi lịch chạy.

## Đọc tiếp

Để tạo và phối hợp thread, trước hết xem [Thread API](/vi/notes/operating-system/thread-lifecycle-api/), rồi học cách bảo vệ critical section bằng lock.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 2, “Concurrency” (trang chương 6–8; PDF trang 29–31), trình bày `counter++` như các bước load/add/store và cho thấy một lịch chạy bị mất cập nhật.
- *Operating Systems: Three Easy Pieces*, chương 26, §§26.2–26.6 (PDF được cung cấp trang 288–295), phân tích shared counter, race, critical section, atomicity, chờ/đánh thức và vì sao kernel cũng cần đồng bộ.
- [OSTEP 1.10, Chapter 26: Concurrency—An Introduction](https://pages.cs.wisc.edu/~remzi/OSTEP/threads-intro.pdf), phần “Why Use Threads”, bổ sung hai động lực: parallelism và chồng lấp I/O.
- [WG14 N1570, C11 committee draft, §5.1.2.4](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf): data race và undefined behavior đối với thao tác xung đột không atomic thiếu happens-before.
