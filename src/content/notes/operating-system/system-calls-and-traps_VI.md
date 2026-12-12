---
title: "System call, trap và ranh giới user mode/kernel mode"
category: "Operating System"
tags: ["system call", "kernel", "protection", "process"]
description: "Theo yêu cầu của ứng dụng vào kernel, cách CPU chuyển quyền và vì sao system call không đơn giản là lời gọi hàm."
updated: 2026-10-29
translationKey: "operating-system/system-calls-and-traps"
---

Ứng dụng cần đọc tệp, tạo process hoặc gửi dữ liệu mạng, nhưng không được trực tiếp thao tác tùy ý lên thiết bị và bộ nhớ của máy. **System call** là giao diện có kiểm soát để chương trình yêu cầu kernel thực hiện những dịch vụ đó.

Một lời gọi thư viện như `read()` có thể chuẩn bị tham số rồi đi qua system call tương ứng. API thư viện và system call không nhất thiết là một-một: thư viện có thể kiểm tra dữ liệu, gộp thao tác hoặc dùng cơ chế khác tùy hệ điều hành. Trong mô hình C/Unix của sách, wrapper đặt số syscall và tham số theo calling convention/ABI, thực hiện lệnh trap do kiến trúc quy định, rồi giải mã kết quả kernel trước khi trả về cho caller. Vì có wrapper này nên code C trông như đang gọi hàm thường, dù ở giữa có một lần chuyển quyền.

## Chuyển quyền điều khiển

Chương trình user chạy với quyền hạn giới hạn. Khi gọi system call, nó đặt mã dịch vụ và tham số theo ABI rồi thực hiện lệnh trap/syscall được CPU hỗ trợ. CPU chuyển sang kernel mode, chọn điểm vào an toàn và lưu trạng thái để kernel xử lý. Kernel kiểm tra pointer, tham số, danh tính và quyền trước khi truy cập tài nguyên.

Sau khi xử lý, kernel ghi kết quả hoặc lỗi theo quy ước ABI rồi trả quyền về user mode. Ứng dụng không thể tự nâng quyền chỉ bằng cách nhảy tới địa chỉ kernel; phần cứng và cấu hình bảng trang tạo ranh giới bảo vệ.

## System call, trap, interrupt và exception

- **System call:** yêu cầu dịch vụ chủ động từ chương trình.
- **Interrupt:** sự kiện bất đồng bộ, thường từ thiết bị hoặc timer, cần CPU chú ý.
- **Exception/fault:** điều kiện phát sinh khi đang thực thi lệnh, như chia cho zero hoặc page fault.
- **Trap:** thuật ngữ kiến trúc cho cơ chế chuyển điều khiển đặc biệt; cách phân loại chính xác khác nhau giữa tài liệu và ISA.

Các sự kiện đều có thể đưa CPU vào kernel, nhưng nguyên nhân và cách tiếp tục khác nhau. Timer interrupt giúp scheduler lấy lại CPU; page fault cho kernel cơ hội nạp trang hoặc báo lỗi; system call bắt đầu từ yêu cầu của ứng dụng.

## Vì sao system call có chi phí?

Chuyển mode cần lưu/khôi phục trạng thái và chạy logic kernel. Thao tác có thể còn chờ thiết bị hoặc bị lập lịch lại. Tuy nhiên, không nên mặc định mỗi system call đều đắt ngang nhau: system call ngắn có thể hoàn tất nhanh, còn `read` từ thiết bị chậm có thể block. Gộp nhiều thao tác đôi khi giảm overhead, nhưng thay đổi semantics và buffering cũng cần được tính.

Kernel phải kiểm tra dữ liệu đến từ user space. Pointer có thể không hợp lệ hoặc vùng nhớ có thể thay đổi giữa các lần kiểm tra; API kernel cần xử lý an toàn. Điều này giải thích vì sao system call có giới hạn và lỗi rõ ràng thay vì tin mọi tham số từ ứng dụng.

### Đo chi phí mà không nhầm với chi phí của một lần gọi hàm

Một system call đi qua ranh giới kernel, nhưng chưa chắc làm CPU chuyển từ process này sang process khác. Nếu kernel xử lý yêu cầu rồi trả về cho đúng thread đang gọi, đó là chuyển quyền vào/ra kernel mà không có context switch. Một lời gọi có thể tốn thêm thời gian khi block, bị preempt hoặc đánh thức công việc khác; vì vậy “chi phí system call” và “chi phí context switch” là hai phép đo khác nhau.

Để ước lượng một đường syscall ngắn, có thể gọi lặp lại thao tác như `read(fd, buffer, 0)` trên một file descriptor hợp lệ. Đặt việc mở file ở ngoài đoạn đo, chạy N lần trong cùng một đợt, rồi tính:

```text
thời gian trung bình mỗi lần ≈ (t_kết_thúc - t_bắt_đầu) / N
```

Đây là chi phí của đúng đường `read` đã chọn trên máy đó: wrapper thư viện, vào/ra kernel, kiểm tra descriptor và các bước khác trên đường đi đều có thể nằm trong kết quả. Nó không phải một hằng số cho mọi system call. Đo một batch dài giúp thời gian đọc đồng hồ và vòng lặp chiếm phần nhỏ hơn; có thể đo thêm một vòng lặp rỗng để thấy phần nền, nhưng không nên mặc định phép trừ sẽ cô lập chính xác chi phí kernel.

Với thời gian trôi qua, dùng `clock_gettime(CLOCK_MONOTONIC, ...)` thay cho đồng hồ lịch có thể nhảy khi giờ hệ thống đổi. Linux còn có `CLOCK_MONOTONIC_RAW`, không chịu hiệu chỉnh tần số nhưng không phải giao diện POSIX phổ dụng. `clock_getres()` cho biết độ phân giải được công bố của clock; con số đó không bảo đảm phép đo không nhiễu hoặc chính xác tới từng nanosecond. Trên một số kiến trúc, `clock_gettime()` được phục vụ qua vDSO trong user space, nên chính thao tác đọc đồng hồ không đại diện cho một system call kernel. Sách gợi ý `gettimeofday()` và `RDTSC`; `gettimeofday()` đo thời gian lịch có thể nhảy, còn `RDTSC` trên x86 không tự tuần tự hóa các lệnh trước/sau nó. Chỉ dùng TSC khi đang làm phép đo đặc thù kiến trúc và đã xử lý đúng thứ tự lệnh, migration và môi trường chạy.

Đo context switch cần làm một thread/process thật sự block để scheduler chạy task khác. Một mô hình đơn giản dùng hai process A và B với hai pipe: A ghi token cho B rồi đọc reply; B đọc token rồi ghi reply lại. Nếu cả hai chạy trên cùng một CPU và lần lượt block ở đầu đọc, mỗi vòng A→B→A có xấp xỉ hai lần đổi process. Gọi tổng thời gian của R vòng là Δt, rồi chia cho số lần đổi thực tế S; trong mô hình này S xấp xỉ 2R. Kết quả `Δt/S` là thời gian handoff trong bài đo, không phải phần “lưu thanh ghi” thuần túy: pipe, system call, đánh thức, quyết định scheduler, cache và code của benchmark đều đóng góp.

Trên Linux, `sched_setaffinity()` có thể giới hạn mỗi process vào cùng một CPU được phép chạy; đọc lại affinity để biết mask hiệu lực. Affinity chỉ giới hạn nơi task đủ điều kiện chạy, không dành riêng CPU đó cho benchmark, và cgroup cpuset có thể thu hẹp mask. Nếu A và B chạy trên hai CPU khác nhau, thời gian đo gồm cả giao tiếp liên lõi và không còn là phép đo context switch trên một CPU như trong mô hình. Khi báo cáo, ghi rõ CPU/OS, cách đồng bộ, số vòng, số lần đổi dùng làm mẫu số, timer và phân bố của nhiều batch; không đưa một con số đơn lẻ thành đặc tính cố định của hệ thống.

## Lỗi được trả về qua hợp đồng

Nếu file không tồn tại, quyền bị từ chối hoặc socket đã đóng, kernel trả trạng thái lỗi. Wrapper thư viện có thể biến nó thành giá trị trả về, mã lỗi hoặc exception tùy ngôn ngữ. Ứng dụng cần phân biệt lỗi có thể retry, lỗi cấu hình và lỗi vĩnh viễn.

Không phải mọi lỗi đều có nghĩa kernel thất bại toàn bộ thao tác. Một lời gọi ghi trả số byte nhỏ hơn yêu cầu có thể là ghi một phần; caller có thể cần tiếp tục. Hãy đọc hợp đồng API thay vì coi return code thành công như bảo đảm mọi byte đã tới đích cuối.

## Tóm tắt

- System call cho user program yêu cầu kernel làm việc được bảo vệ.
- CPU chuyển quyền theo cơ chế kiến trúc; kernel kiểm tra tham số và quyền.
- System call, interrupt và exception có nguồn gốc khác nhau dù đều có thể vào kernel.
- Chi phí phụ thuộc công việc; chờ I/O khác với chuyển mode đơn thuần.
- Vào kernel không tự động đồng nghĩa với context switch; phép đo syscall và phép đo handoff phải tách nhau.
- Kết quả system call có semantics cụ thể, gồm cả thành công một phần và lỗi.

## Tự kiểm tra

**Gọi hàm thư viện luôn là system call?** Không. Hàm có thể chỉ chạy trong user space hoặc gọi system call khi cần.

**Interrupt và system call giống nhau vì đều vào kernel?** Không. Interrupt thường bất đồng bộ; system call bắt đầu từ yêu cầu chủ động của chương trình.

**System call ghi thành công nghĩa dữ liệu đã đến máy nhận qua mạng?** Không. Nó chỉ bảo đảm theo hợp đồng của tầng gửi, không thay thế ACK ứng dụng hay xác nhận xử lý bên nhận.

**`clock_getres()` báo độ phân giải 1 ns; phép đo một system call kéo dài 300 ns vì thế chính xác tuyệt đối chưa?** Chưa. Độ phân giải clock không loại bỏ nhiễu, chi phí vòng lặp, timer và biến động của máy. Hãy đo nhiều thao tác trong một batch và báo kết quả như một ước lượng có điều kiện.

**Hai process ping-pong qua pipe mất 2 μs mỗi vòng; có thể gọi đó là 1 μs cho mọi context switch không?** Không. Chỉ khi trace có đúng hai handoff mỗi vòng mới chia cho hai; thời gian còn chứa syscall, pipe, wakeup, scheduler và cache. Nếu hai process chạy khác CPU, đó còn là một đường đo khác.

## Đọc tiếp

Tiếp theo: cách tạo và kết thúc process bằng các thao tác như `fork`, `exec` và `wait`.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 6 §§6.1–6.2 (trang chương 1–5; PDF được cung cấp trang 69–73), giải thích wrapper thư viện, calling convention, trap instruction, trap table và lưu trạng thái khi vào kernel. Ví dụ thanh ghi/stack x86 trong sách không được khái quát thành quy tắc cho ISA khác.
- *Operating Systems: Three Easy Pieces*, bài tập đo lường cuối chương 6 (trang chương 14; PDF được cung cấp trang 82), đề xuất đo syscall bằng batch lặp, cảnh báo về độ chính xác của timer, mô tả pipe ping-pong và yêu cầu ghim hai process vào cùng CPU.
- [clock_gettime(2)](https://man7.org/linux/man-pages/man2/clock_gettime.2.html), [gettimeofday(2)](https://man7.org/linux/man-pages/man2/gettimeofday.2.html), và [sched_setaffinity(2)](https://man7.org/linux/man-pages/man2/sched_setaffinity.2.html), Linux man-pages 6.19, kiểm tra ngày 2026-10-29. Các chi tiết về clock, vDSO và affinity trong bài được giới hạn cho POSIX/Linux như nguồn tương ứng.
- [Intel 64 and IA-32 Architectures Software Developer's Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), mục lệnh `RDTSC`, kiểm tra ngày 2026-10-29; chỉ dùng để nêu giới hạn tuần tự hóa trên x86.
