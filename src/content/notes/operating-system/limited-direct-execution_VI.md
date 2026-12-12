---
title: "Limited direct execution: chạy nhanh nhưng vẫn giữ quyền kiểm soát"
category: "Operating System"
tags: ["operating system", "cpu virtualization", "trap", "kernel"]
description: "Giải thích vì sao user code chạy trực tiếp trên CPU, còn system call và timer giữ lại quyền của kernel."
updated: 2026-10-29
translationKey: "operating-system/limited-direct-execution"
---

Nếu kernel mô phỏng từng lệnh user bằng phần mềm, chương trình sẽ chậm. Nhưng nếu để chương trình chạy CPU với mọi quyền, nó có thể chiếm CPU mãi hoặc sửa trạng thái hệ thống. **Limited direct execution** giải quyết bằng cách cho user code chạy trực tiếp ở user mode, đồng thời đặt các cổng kiểm soát mà CPU/kernel có thể dùng khi cần.

## User mode và kernel mode

CPU hỗ trợ mức quyền. Lệnh user thông thường chạy trực tiếp để giữ hiệu năng; lệnh đặc quyền như cấu hình điểm vào trap hoặc điều khiển thiết bị chỉ được phép trong kernel mode. User mode không có nghĩa chương trình bị mô phỏng: nó chạy trên CPU thật nhưng không thể tự thực hiện mọi thao tác.

Khi app cần dịch vụ, thư viện chuẩn bị số system call và tham số theo ABI rồi thực hiện lệnh chuyển quyền do CPU hỗ trợ. CPU vào kernel qua entry đã cấu hình và lưu đủ trạng thái để tiếp tục chương trình sau đó; cách lưu cụ thể phụ thuộc kiến trúc. Kernel xác minh request, thực thi và trả kết quả qua cơ chế đặc quyền. User code không tự chọn địa chỉ tùy ý để nhảy vào routine kernel.

## Trap table và trách nhiệm phân chia

Khi boot, kernel ở privileged mode và cài trap table để phần cứng biết handler an toàn cho system call, exception và interrupt. Chỉ code đặc quyền được đổi cấu hình này; nếu user process tự chỉ định handler, nó có thể nhảy qua bước kiểm tra quyền. Khi tạo process, kernel ghi metadata, dựng không gian địa chỉ và stack ban đầu, rồi dùng đường return-from-trap để chuyển CPU sang user mode. Khi `main` trả về, runtime thường gọi `exit`, trap về kernel để kernel thu nhận trạng thái và dọn tài nguyên. Đây là giao thức khái niệm; trình tự và tên lệnh thực tế tùy ISA/OS.

Gọi system call nhìn giống lời gọi hàm vì thư viện user-space bọc lệnh chuyển quyền bằng một hàm theo calling convention thông thường. Bên trong wrapper, tham số và số syscall được đặt theo ABI; sau khi kernel trả về, wrapper giải mã kết quả rồi trả cho chương trình. Vì vậy, lời gọi hàm C và lần vào kernel là hai lớp liên quan nhưng không đồng nhất.

## Timer interrupt thu hồi CPU

Nếu kernel chỉ chờ process tự gọi system call hoặc `yield`, đó là cách hợp tác: chương trình không nhường CPU có thể giữ máy trong vòng lặp vô hạn. Timer interrupt tạo cách lấy quyền điều khiển mà không cần process đồng ý: timer được cấu hình khi boot, tới hạn thì phần cứng chuyển CPU vào handler kernel và scheduler có thể preempt process. Nếu timer không hoạt động hoặc bị che sai, một task có thể làm hệ thống mất responsiveness.

Timer cũng tạo overhead và độ phân giải giới hạn; scheduler hiện đại dùng tickless/timer mechanisms phức tạp hơn mô hình một tick cố định. Interrupt đưa CPU vào kernel nhưng không bắt buộc phải đổi process: scheduler có thể chọn tiếp tục process hiện tại.

## Kernel cũng có thể bị ngắt

Timer không chỉ đến khi CPU đang chạy user code. Nó có thể ngắt kernel giữa lúc kernel đang xử lý system call hoặc một interrupt khác. Vì vậy kernel phải bảo vệ trạng thái nội bộ có nhiều bước cập nhật; nếu không, handler khác có thể đọc trạng thái ở giữa một thay đổi.

Ví dụ minh họa: giả sử run queue giữ cả con trỏ `head` và số phần tử `count`, với invariant “queue rỗng khi và chỉ khi `head == NULL` và `count == 0`”. Khi lấy phần tử cuối, kernel cập nhật `head = NULL` rồi mới giảm `count`. Nếu timer handler chạy giữa hai phép ghi, nó thấy `head == NULL` nhưng `count == 1`. Hai phép ghi riêng lẻ không sai; vấn đề là handler đã quan sát invariant trong lúc nó được cập nhật.

Một kernel đơn giản có thể tắt interrupt cục bộ trong đoạn tới hạn rất ngắn để handler trên cùng CPU không chen vào. Đây chỉ là bảo vệ cục bộ: trên máy nhiều CPU, CPU khác vẫn có thể truy cập queue, nên dữ liệu dùng chung giữa CPU cần cơ chế đồng bộ liên CPU như lock. Tắt interrupt quá lâu cũng làm tăng độ trễ xử lý; tùy thiết bị và kiến trúc, sự kiện có thể bị dồn hoặc mất.

Lock cũng phải phù hợp với context. Nếu code thường giữ spinlock rồi bị interrupt cục bộ preempt, còn handler cố lấy chính lock đó, handler có thể spin mãi: thread giữ lock không thể chạy tiếp để nhả nó cho tới khi handler kết thúc. Kernel phải ngăn kiểu tái nhập này hoặc chọn giao thức khóa an toàn cho các context cùng truy cập. Trong Linux, lựa chọn phụ thuộc loại interrupt và cấu hình kernel; đặc biệt, semantics của `spinlock_t` thay đổi dưới PREEMPT_RT. Đây là mô hình để hiểu race/deadlock trong kernel, không phải hướng dẫn tự tắt interrupt hay tự viết lock trong ứng dụng. Xem thêm [cách lock được triển khai và chờ](/vi/notes/operating-system/lock-implementation-spin-wait/).

## Tạo process an toàn

Kernel tạo address space, thiết lập stack/register ban đầu, đặt entry point và quyền cần thiết, rồi dùng return-from-trap để bắt đầu chạy process ở user mode. Khi timer interrupt tới, phần cứng trước hết lưu một phần trạng thái user để vào kernel; nếu scheduler chọn process khác, kernel lưu tiếp context cần thiết của process cũ, khôi phục context của process mới và đổi kernel stack. Đường return-from-trap sau đó khôi phục trạng thái user của process được chọn. Đây là hai lớp save/restore khác nhau trong ví dụ xv6/kiến trúc của sách, không phải mọi CPU đều có cùng layout.

## Tóm tắt

- User code chạy trực tiếp trên CPU để đạt hiệu năng.
- CPU privilege ngăn user thực hiện thao tác kernel-only.
- Kernel cài handler đặc quyền trước khi chạy user code; system call/trap là lối vào được kiểm soát.
- Timer interrupt cho kernel cơ hội preempt task không tự nhường CPU.
- Interrupt vào kernel chưa đồng nghĩa với context switch.
- Phần cứng tạo cơ chế; kernel thực thi policy và kiểm tra quyền.

## Tự kiểm tra

**Kernel mô phỏng từng lệnh user?** Thường không; user chạy trực tiếp với quyền hạn giới hạn.

**System call là nhảy hàm thường?** Không; CPU chuyển privilege qua cơ chế đặc biệt.

**Process tự nhường CPU là cách duy nhất scheduler đổi task?** Không; timer interrupt hỗ trợ preemption.

**Mỗi system call hoặc timer interrupt đều đổi process?** Không; kernel có thể xử lý sự kiện rồi tiếp tục process hiện tại.

**Tắt interrupt trên một CPU có bảo vệ queue khỏi CPU khác không?** Không. Nó chỉ ngăn một số handler cục bộ chen vào; dữ liệu chia sẻ giữa CPU cần đồng bộ liên CPU.

**Vì sao handler không nên spin chờ lock mà thread bị ngắt đang giữ?** Vì thread chỉ chạy lại để nhả lock sau khi handler kết thúc; nếu handler chờ lock đó, cả hai mắc kẹt.

## Đọc tiếp

Scheduler dùng các queue/weight để phân phối CPU; lottery scheduling là một mô hình chia tỷ lệ.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 6 §§6.1–6.5 (trang chương 1–12; PDF được cung cấp trang 69–80), trình bày limited direct execution, trap table, user/kernel mode, timer interrupt, cooperative/preemptive control và chuỗi context switch. Các chi tiết xv6/x86 trong sách được xem là ví dụ kiến trúc, không phải quy tắc chung.
- Linux kernel documentation, [Lock types and their rules](https://docs.kernel.org/locking/locktypes.html), phân biệt khóa theo execution context, phạm vi local CPU và semantics thay đổi dưới PREEMPT_RT. Đây là đối chiếu implementation Linux hiện hành, không phải quy tắc chung cho mọi OS.
