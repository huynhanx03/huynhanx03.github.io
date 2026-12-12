---
title: "Interrupt, exception và system call"
category: "Operating System"
tags: ["computer-architecture", "kernel", "interrupt", "system-call"]
description: "Phân biệt ba đường vào kernel và theo dấu một lần read bị chặn, được thiết bị đánh thức rồi quay lại userspace."
sources:
  - title: "Intel 64 and IA-32 Architectures Software Developer's Manual"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html"
  - title: "Linux kernel: Entry/exit handling"
    url: "https://docs.kernel.org/core-api/entry.html"
  - title: "Linux kernel: Generic IRQ handling"
    url: "https://docs.kernel.org/core-api/genericirq.html"
  - title: "Linux kernel: Unreliable Guide To Locking"
    url: "https://docs.kernel.org/kernel-hacking/locking.html"
updated: 2026-10-29
translationKey: "operating-system/cpu-interrupts-exceptions-and-system-calls"
---

CPU cần chuyển quyền điều khiển tới kernel khi thiết bị cần phục vụ, một instruction gặp điều kiện đặc biệt, hoặc chương trình yêu cầu dịch vụ hệ điều hành. Cả ba đường đều có thể dẫn tới kernel code, nhưng khác nhau ở **ai khởi đầu**, **thời điểm xảy ra**, và **cách kernel tiếp tục chương trình**.

## 1. Ba nguyên nhân, ba ý nghĩa

| Sự kiện | Điều gì khởi đầu? | Gắn với instruction đang chạy? | Ví dụ |
| --- | --- | --- | --- |
| **Interrupt từ thiết bị** | Thiết bị hoặc bộ điều khiển báo sự kiện | Không; nó đến từ bên ngoài luồng instruction và CPU nhận ở một thời điểm kiến trúc cho phép | Thiết bị báo I/O hoàn tất; timer báo một mốc thời gian |
| **Exception** | CPU phát hiện điều kiện khi xử lý instruction | Có; instruction là nơi cần xem để giải quyết hoặc báo lỗi | Page fault, opcode không hợp lệ, lỗi chia của CPU |
| **System call** | Chương trình chủ động yêu cầu dịch vụ kernel | Yêu cầu là chủ động; CPU thường vào kernel bằng một instruction chuyển tiếp đồng bộ như `syscall` hoặc `svc` | `read`, `write`, `open`, `fork` |

Tên gọi cần phân biệt **ý nghĩa** với **cơ chế vào CPU**. System call là yêu cầu của chương trình; trên nhiều kiến trúc, instruction system-call đi qua một đường trap/exception có kiểm soát. Nó không phải một interrupt ngoại vi. Cú pháp, vector, thanh ghi và cách lưu trạng thái phụ thuộc ISA và ABI.

## 2. CPU entry chuyển quyền điều khiển; chưa chắc đã đổi task

Khi nhận sự kiện, CPU dùng cơ chế entry của kiến trúc để chuyển tới handler phù hợp. Phần cứng ghi lại trạng thái trả về mà kiến trúc yêu cầu; entry code của kernel có thể lưu thêm thanh ghi, chọn stack kernel và dựng ngữ cảnh xử lý. Phần cứng không nhất thiết tự lưu toàn bộ trạng thái của một process.

Sau đó handler phân loại sự kiện và cập nhật trạng thái kernel. Khi xử lý xong, kernel có thể:

- quay về đúng task và tiếp tục từ instruction phù hợp;
- trả kết quả system call về userspace;
- hoặc gọi scheduler để chạy một task khác.

Vào kernel **không đồng nghĩa** với context switch. Một interrupt ngắn thường kết thúc rồi task bị ngắt tiếp tục chạy. Ngược lại, system call có thể làm task ngủ; lúc đó kernel phải chuyển sang task khác trước khi lời gọi ban đầu hoàn tất.

Chi tiết như vector table, mức privilege, stack chuyển đổi và lệnh return khác nhau giữa x86-64, Arm và các ISA khác. Ví dụ dưới đây mô tả luồng khái niệm; nó không phải trace từng register của một CPU cụ thể.

## 3. Theo dấu một `read` phải chờ thiết bị

Giả sử một task gọi `read` trên thiết bị và dữ liệu chưa sẵn sàng. Lời gọi thư viện thường đóng gói số system call và tham số theo ABI rồi thực hiện instruction entry.

| Bước | Điều xảy ra | Trạng thái của task gọi `read` |
| --- | --- | --- |
| 1 | CPU đi từ userspace vào system-call entry; kernel lấy số lời gọi và tham số theo ABI. | Đang chạy trong kernel |
| 2 | Kernel kiểm tra descriptor, độ dài và buffer userspace theo quy tắc của syscall. Thiết bị chưa có dữ liệu. | Chuyển sang chờ sự kiện |
| 3 | Kernel đưa task khỏi hàng đợi runnable và scheduler chạy task khác. `read` chưa trả về. | Ngủ; chưa hoàn tất syscall |
| 4 | Thiết bị báo hoàn tất bằng interrupt. IRQ handler nhận diện nguồn, xử lý trạng thái cần thiết và đánh thức task đang chờ. | Runnable, nhưng chưa chắc chạy ngay |
| 5 | Khi scheduler chọn lại task, nó tiếp tục trong kernel ở đường xử lý `read`; kernel hoàn tất kết quả hoặc nhận diện lỗi/partial result. | Đang chạy lại trong kernel |
| 6 | Kernel đi qua đường trả về system call, khôi phục trạng thái cần thiết và chuyển CPU về userspace. | `read` trả số byte hoặc lỗi theo API |

Interrupt chỉ làm task **runnable**; nó không bảo đảm task đó chạy ngay. Scheduler vẫn quyết định task nào được cấp CPU. Nếu dữ liệu đã có trong page cache hoặc buffer kernel, một `read` khác có thể hoàn tất mà không cần chờ interrupt thiết bị. Ví dụ này giả định thao tác thật sự bị chặn chờ thiết bị.

Đường đi thiết bị chi tiết hơn — request, DMA/PIO, completion queue và đánh thức task — nằm trong bài [Interrupt và DMA](/vi/notes/operating-system/interrupts-and-dma/) và [mô hình thiết bị I/O](/vi/notes/operating-system/io-device-model/).

## 4. Exception: xử lý instruction gây ra sự kiện

Exception gắn với quá trình CPU thực hiện instruction, nhưng cách phục hồi tùy loại lỗi và trạng thái chương trình.

- **Fault có thể phục hồi:** page fault có thể xảy ra vì trang chưa ở RAM. Kernel có thể nạp trang và tiếp tục lại instruction; nếu địa chỉ không hợp lệ hoặc quyền truy cập sai, hệ điều hành có thể báo lỗi cho process thay vì tiếp tục.
- **Trap hoặc breakpoint:** thường được dùng để báo một sự kiện có chủ đích như breakpoint/debugging. Quy tắc địa chỉ tiếp tục phụ thuộc ISA và loại trap.
- **Lỗi nghiêm trọng:** một số lỗi phần cứng hoặc trạng thái CPU không thể khôi phục an toàn; kernel có thể dừng task hoặc toàn hệ thống.

`fault`, `trap` và `abort` là các tên phân loại thường gặp trong tài liệu x86; không nên coi mọi kiến trúc dùng chúng với cùng quy tắc. Tương tự, lỗi chia ở mức instruction không có nghĩa mọi biểu thức `x / 0` trong C/C++ phải tạo ra một exception có thể bắt: ngôn ngữ có thể quy định hành vi đó là undefined behavior.

Nếu kernel quay về mà nguyên nhân của một fault chưa được sửa, cùng instruction thường fault lại. Khi fault xảy ra trong kernel code, kết quả không tự động là signal cho process; kernel có thể xử lý riêng, báo lỗi kernel hoặc dừng tùy loại fault và ngữ cảnh.

## 5. Interrupt handler cần tôn trọng execution context

Trong Linux, hard-IRQ handler chạy trong ngữ cảnh interrupt, thường cần làm nhanh: xác nhận đúng thiết bị, đọc/ghi trạng thái cần thiết, ghi nhận sự kiện và giao phần việc dài cho cơ chế deferred work. Handler thường không được ngủ như một task bình thường vì không có task context có thể block theo cách đó.

Một driver có thể đăng ký threaded interrupt handler: primary handler vẫn chạy ở hard-IRQ context, xử lý tối thiểu rồi yêu cầu đánh thức thread; phần xử lý ở thread chạy trong process context và có thể dùng những thao tác có khả năng ngủ theo hợp đồng API. PREEMPT_RT còn thay đổi việc chạy interrupt bằng forced threading và có ngoại lệ riêng. Vì vậy không nên suy từ một cấu hình kernel sang mọi cấu hình khác.

Edge-triggered và level-triggered IRQ cũng khác cách nguồn sự kiện được giữ hoặc ghi nhận. Driver và IRQ controller phải phối hợp acknowledge/mask/EOI theo loại thiết bị; nếu xử lý sai, interrupt có thể lặp hoặc sự kiện có thể bị bỏ sót. Xem tài liệu generic IRQ của Linux khi cần chi tiết implementation.

## 6. Vào kernel khác với chuyển ngữ cảnh

Hai thao tác thường bị gộp nhầm:

1. **Entry/exit** chuyển CPU giữa userspace và kernel để xử lý một request hoặc event.
2. **Context switch** lưu trạng thái cần thiết của task hiện tại và khôi phục trạng thái của task khác.

Một system call nhanh có thể vào rồi ra kernel mà không đổi task. Một timer interrupt có thể dẫn tới scheduler và context switch, nhưng cũng có thể quay lại task vừa chạy. Một system call chờ I/O thường cần đổi task để CPU làm việc hữu ích khác. Đây là ba đường đi có liên hệ, không phải ba tên của cùng một thao tác.

## 7. User pointer là dữ liệu không đáng tin

Tham số như `buf` của `read` là địa chỉ do userspace đưa vào. Kernel không thể coi đó là pointer hợp lệ của kernel: vùng nhớ có thể chưa map, không có quyền phù hợp, hoặc thay đổi trạng thái trong lúc syscall chạy. Kernel phải truy cập theo quy tắc an toàn của hệ điều hành, xử lý lỗi copy và không để lỗi địa chỉ làm hỏng bộ nhớ kernel.

Vì vậy kiểm tra tham số không chỉ là “xem pointer có khác null không”. Chi tiết kiểm tra, copy và khả năng trả partial result phụ thuộc syscall và hệ điều hành. Đọc thêm [system call và trap](/vi/notes/operating-system/system-calls-and-traps/) để theo dõi ranh giới ABI và kernel API.

## 8. Tự kiểm tra

**Thiết bị vừa báo xong I/O. Task đang chờ chắc chắn chạy ngay chứ?** Không. Handler có thể đánh thức task; scheduler quyết định khi nào task chạy.

**Mọi page fault đều là lỗi chương trình?** Không. Demand paging có thể tạo fault bình thường; kernel có thể nạp trang rồi retry instruction.

**Một system call nhanh có bắt buộc context switch?** Không. Kernel có thể xử lý và trả về cho cùng task.

**System call có phải device interrupt không?** Không. Nó là request chủ động từ chương trình, dù ISA thường dùng một đường entry trap/exception để chuyển vào kernel.

## Đọc tiếp

Đọc [chuyển ngữ cảnh và trạng thái process](/vi/notes/operating-system/context-switch-and-process-state/) để xem scheduler lưu/khôi phục task; đọc [I/O polling, interrupt và completion queue](/vi/notes/operating-system/io-polling-interrupts-completion-queues/) để so sánh cách phát hiện hoàn tất.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 6 §§6.1–6.5 (PDF trang 69–80): trap, user/kernel mode, timer preemption, trap state và context switch; chương 36 §§36.1–36.10 (PDF trang 410–420): thiết bị, polling, interrupt, DMA và completion. Đây là các cơ chế trong bản sách được cung cấp, không phải mô tả đầy đủ implementation Linux hiện tại.
- [Intel 64 and IA-32 Architectures Software Developer's Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), Vol. 3A, chương 6 và Vol. 2 mục `SYSCALL`: ví dụ cụ thể về entry, interrupt/exception và instruction; các chi tiết Intel không được áp dụng nguyên xi cho Arm.
- [Linux kernel: entry/exit handling](https://docs.kernel.org/core-api/entry.html), [generic IRQ handling](https://docs.kernel.org/core-api/genericirq.html), và [locking guide](https://docs.kernel.org/kernel-hacking/locking.html): ranh giới entry hiện tại, hard/threaded IRQ và giới hạn thao tác có thể ngủ.
