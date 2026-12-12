---
title: "Giám sát tài nguyên Linux: CPU, memory và I/O"
category: "Operating System"
tags: ["linux", "monitoring", "cpu", "memory", "io"]
description: "Đo mức sử dụng và mức tranh chấp tài nguyên; đọc vmstat, iostat, pidstat và PSI theo đúng ngữ cảnh."
updated: 2026-10-30
translationKey: "operating-system/linux-resource-monitoring-cgroups"
---

Khi máy chậm, câu hỏi đầu tiên không phải “nên tăng cái gì?” mà là “workload đang dùng tài nguyên nào, và đang phải chờ ở đâu?”. CPU, memory và I/O có thể ảnh hưởng lẫn nhau. Một con số lớn chỉ là manh mối; cần đo theo thời gian và nối nó với process, service hoặc cgroup cụ thể.

## Snapshot khác chuỗi thời gian

`ps`, `top` và `free` giúp nhìn trạng thái hiện tại. `vmstat`, `iostat` và `pidstat` lấy mẫu lặp lại để thấy xu hướng trong lúc sự cố. Với `vmstat` và `iostat`, báo cáo đầu tiên thường là trung bình từ lúc boot; bỏ nó hoặc đánh dấu rõ khi so với các mẫu tiếp theo, vốn chỉ tính cho khoảng lấy mẫu gần nhất. `sar` có thể xem hoạt động quá khứ nếu hệ thống đã cấu hình thu thập và lưu dữ liệu trước khi sự cố xảy ra.

Một quy trình hữu ích là ghi nhận thời điểm, chạy mẫu định kỳ vài giây, rồi xem task nào runnable/blocked và resource nào có dấu hiệu pressure. Cột trong mỗi tiện ích có đơn vị, baseline và cách chuẩn hóa khác nhau; không so trực tiếp hai chỉ số chỉ vì chúng đều có dấu `%`.

## CPU: bận, chờ hay bị quota chặn?

CPU time chia thành user mode và system mode. Trong output của `vmstat`, `us` gần với thời gian xử lý workload user-space, `sy` là kernel; `id` là idle và `wa` là idle trong lúc có I/O disk outstanding. `st` trên máy ảo biểu thị thời gian CPU ảo bị hypervisor lấy dùng cho workload khác. Diễn giải theo khoảng đo chứ không dựa vào một mẫu.

`uptime` cho load average trong 1, 5 và 15 phút. Trên Linux, load phản ánh task runnable cùng một số task chờ không ngắt được; nó không phải CPU utilization. So với số CPU logic chỉ là dấu hiệu sơ bộ. Load cao cùng CPU bận thường gợi ý cạnh tranh CPU; load cao nhưng CPU chưa bận có thể liên quan task blocked, memory pressure hoặc I/O. Xem `top`, state task và thiết bị để tìm nguyên nhân.

`nice` thay đổi mức ưu tiên tương đối của task trong lớp thông thường, không đặt phần trăm CPU cố định. Cgroup CPU weight chia tương đối khi nhóm cạnh tranh; CPU quota đặt trần và có thể làm task bị throttle. Hãy kiểm tra `cpu.stat` hoặc cgroup metrics trước khi kết luận máy thiếu CPU.

Ví dụ service chạy task thuộc fair scheduling class và chậm trong khi host vẫn còn CPU rảnh: cgroup có `cpu.max = 200000 100000`, tức ngân sách tương đương hai CPU bận liên tục. Trong 10 giây, `usage_usec` tăng 20.000.000 thì workload đã dùng trung bình hai CPU; nếu `nr_throttled` cũng tăng rõ, quota là một nguyên nhân cần kiểm tra. So thêm `cpu.pressure` của chính cgroup để biết task có phải chờ CPU hay không, rồi xem `cpu.max`, `AllowedCPUs` và giới hạn ở slice cha. `nr_throttled` là counter tích lũy về số lần bị giới hạn, không đổi trực tiếp thành phần trăm thời gian chờ; `cpu.stat` cũng không bao gồm throttle kế thừa từ ancestor. Tài liệu [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) mô tả counter này; bài [cgroup CPU](../linux-cgroups-cpu-memory-pids/) hướng dẫn tính chu kỳ quota.

## Memory: cache không đồng nghĩa với memory bị lãng phí

`free -h` và `/proc/meminfo` cho cái nhìn tổng thể. Trên Linux, RAM chưa dùng có thể được tận dụng làm page cache; kernel thu hồi phần cache có thể reclaim khi ứng dụng cần. Cột `available` là ước lượng lượng memory có thể cấp thêm mà chưa phải swap nhiều, thường hữu ích hơn chỉ nhìn `free`. Hệ thống có RAM “free” thấp vẫn có thể hoạt động khỏe nếu pressure thấp.

Virtual memory ánh xạ địa chỉ process tới page vật lý. Kernel đưa page vào khi cần (demand paging), vì vậy page fault là một phần bình thường của hoạt động chương trình, không tự động là lỗi. Trên Linux, **minor fault** được xử lý mà không cần đọc page từ storage; **major fault** cần I/O để lấy page, có thể từ file-backed mapping hoặc swap. Minor vẫn tốn CPU và cập nhật mapping; major không tự chứng minh có thrashing. Nếu đã cài `sysstat`, `pidstat -r -p 1234 1 5` hiển thị tốc độ `minflt/s` và `majflt/s` của process qua năm khoảng một giây. Ghép counter với I/O latency, memory PSI và reclaim; không dùng riêng một con số để kết luận thiếu RAM. Bài [các loại page fault và copy-on-write](../page-fault-types-and-copy-on-write/) giải thích cách phân loại này và các đường demand-zero, file-backed, COW.

Trong `vmstat`, `si`/`so` là tốc độ swap-in/swap-out trong khoảng đo. Chỉ thấy swap đã được dùng không có nghĩa máy đang thrash ngay lúc này; hãy xem có paging hoạt động liên tục, `r`/`b`, I/O và memory pressure hay không. `vmstat -y 1 5` bỏ mẫu trung bình từ boot và lấy năm mẫu cách nhau một giây.

### Trace một service bị memory pressure dù host còn RAM

Giả sử máy có 32 GiB RAM, `MemAvailable` khoảng 6 GiB và PSI memory toàn máy thấp. Trong năm mẫu sau khi bỏ baseline của `vmstat -y 1 5`, swap-in/swap-out vẫn bằng 0. Nhưng `api.service` chậm; cgroup của nó đặt `memory.high=2 GiB`, `memory.max=3 GiB`, còn `memory.current` dao động quanh 2.1 GiB. Trong 10 giây, `memory.events.local` tăng `high` từ 12 lên 87 trong khi `max`, `oom` và `oom_kill` vẫn bằng 0; PSI memory của service có `some avg10=24%`.

Các dấu hiệu này không mâu thuẫn. Host chưa cạn RAM, nhưng service đã vượt `memory.high`, nên kernel throttle task của service và đưa chúng qua direct reclaim; usage có thể tạm vượt `high`. Counter `high` là số lần xảy ra sự kiện, còn PSI mới mô tả thời gian task bị stall. Không có delta ở `max`/`oom_kill` nghĩa là trace này chưa cho thấy cgroup chạm hard limit hay có process bị OOM-kill. Đây là dữ liệu dựng để học cách suy luận, không phải kết quả đo trên máy thật.

Để tìm phần chịu trách nhiệm, xem `memory.stat` của cgroup và giới hạn ở slice cha. Nếu `high` chỉ tăng trong `memory.events` phân cấp mà không tăng trong `memory.events.local`, xem các cgroup con: event có thể đến từ descendant chứ không phải task trực tiếp thuộc service. Bài [cgroup v2](../linux-cgroups-cpu-memory-pids/) giải thích ý nghĩa từng counter và khác biệt giữa `memory.high` với `memory.max`.

## I/O: tìm thiết bị nào đang tạo độ trễ

`iostat -xz -y 1 5` lấy mẫu extended statistics cho thiết bị block. Đọc throughput và số request cùng `await`/queue depth; `%util` gần 100% cần được hiểu theo loại thiết bị và khả năng xử lý song song, không phải lúc nào cũng chứng minh SSD/NVMe đã đạt giới hạn. CPU `wa` cũng không chỉ ra thiết bị nào đang chậm.

Số liệu disk và partition có thể chồng lấp: I/O của partition thường cũng xuất hiện ở disk cha. Không cộng cả hai như lượng I/O độc lập. `iotop` cho một góc nhìn per-task (thường hiển thị TID) khi kernel và quyền cho phép; `pidstat -d -p PID 1` ghi I/O theo task qua từng khoảng. `ionice` đặt lớp và mức ưu tiên I/O, nhưng tác dụng phụ thuộc scheduler và thiết bị; hãy đo trước, đừng mặc định đổi priority sẽ tăng tốc mọi ổ đĩa. Cache, filesystem và writeback khiến lượng bytes được quy cho process không luôn bằng bytes vật lý hoàn tất ở thiết bị.

## Pressure Stall Information cho biết tác động lên workload

Linux PSI xuất trong `/proc/pressure/cpu`, `/proc/pressure/memory` và `/proc/pressure/io`. Dòng `some` là khoảng thời gian có ít nhất một task bị stall vì resource; `full` là lúc mọi non-idle task cùng bị stall trên resource đó. Các giá trị `avg10`, `avg60`, `avg300` thể hiện xu hướng phần trăm theo cửa sổ khác nhau; `total` tích lũy thời gian stall.

PSI giúp phân biệt “resource đang được dùng nhiều” với “workload thật sự phải đứng chờ”. Khi PSI memory tăng cùng major faults/reclaim, xem memory limits và workload; PSI I/O cùng `await` tăng có thể dẫn tới thiết bị hoặc tầng lưu trữ; PSI CPU cùng run queue cao có thể cho thấy cạnh tranh CPU. Dữ liệu toàn máy có thể che việc một cgroup riêng bị áp lực, nên đối chiếu PSI cấp cgroup nếu có.

Ở mức toàn hệ thống, dòng `full` của CPU không có định nghĩa hữu ích và kernel trả về 0 vì lý do tương thích. Đừng diễn giải nó như bằng chứng rằng không có task nào phải chờ CPU; hãy xem `some`, run queue và PSI theo cgroup.

## Từ triệu chứng tới phép đo phù hợp

| Dấu hiệu | Đo tiếp | Câu hỏi cần trả lời |
| --- | --- | --- |
| CPU cao kéo dài | `top`, `pidstat -u`, thread view | Process/thread nào dùng CPU? Làm việc hay spin? |
| Load cao, CPU chưa bận | process state, `vmstat`, PSI | Task đang chờ I/O, page hay resource khác? |
| RAM khả dụng giảm, swap-in/out tăng | `free`, `/proc/meminfo`, `vmstat`, PSI memory | Cache reclaim được hay workload đang bị stall? |
| Disk latency/queue tăng | `iostat -xz`, `pidstat -d`, PSI I/O | Thiết bị hay process nào liên quan? |
| Một service chậm nhưng host rảnh | cgroup limits, `cpu.stat`, `memory.events`, service logs | Có quota, memory high/max hay ancestor limit không? |

## Xem lịch sử và accounting riêng

`sar` có thể cho biết máy đã dùng tài nguyên thế nào trong quá khứ nếu bộ thu thập của sysstat đã bật và lưu mẫu từ trước. Process accounting (`acct`) ghi bản ghi khi một process kết thúc, kèm thông tin về process và mức dùng tài nguyên; nó không cho biết process còn chạy đang stall ở đâu. Disk quota giới hạn dung lượng hoặc số inode mà user/group có thể dùng trên filesystem hỗ trợ quota. Đây là giới hạn cho filesystem, không phải trần CPU hay memory cho service.

Linux còn có giới hạn tài nguyên cấp process qua `rlimit`. Cgroup bổ sung khả năng gom nhiều process để áp chính sách và accounting ở cấp workload; hai cơ chế có phạm vi khác nhau.

## Tóm tắt

- Đo theo khoảng thời gian; snapshot và average-since-boot trả lời câu hỏi khác nhau.
- Load average là số task có nhu cầu chạy/chờ nhất định, không phải CPU percent.
- Memory cache thường thu hồi được; nhìn `available`, paging và pressure thay vì riêng `free`.
- Page fault là cơ chế bình thường; major faults chỉ đáng lo khi gắn với I/O wait và latency.
- Disk %util, CPU iowait và process I/O cần được đọc cùng queue, latency và tầng lưu trữ.
- PSI đo thời gian workload bị stall, gần với tác động người dùng cảm nhận hơn một counter usage đơn lẻ.

## Tự kiểm tra

**RAM `free` thấp có chứng minh sắp hết memory không?** Không. Hãy xem `available`, reclaim, swap activity và pressure.

**`vmstat` cho thấy swap đang được dùng. Máy có chắc đang thrash không?** Không. Cần thấy swap-in/out đang hoạt động và workload bị stall.

**Host còn 6 GiB `MemAvailable`, một service có thể vẫn chịu memory pressure không?** Có. Cgroup của service có thể vượt `memory.high` và phải reclaim dù host còn RAM. Hãy xem PSI của cgroup, `memory.events.local`, `memory.max`, counter OOM và giới hạn ở slice cha trước khi kết luận toàn máy thiếu memory.

**Load average 6 trên máy 8 CPU nghĩa mọi CPU đang bận 75%?** Không. Load không phải utilization và còn tính task chờ không ngắt được.

**`nr_throttled` tăng 80 trong lúc `nr_periods` tăng 100 có nghĩa workload chờ đúng 80% thời gian không?** Không. Đây là các counter về số lần/chu kỳ enforcement, không phải phần trăm wall time. Đối chiếu mức tăng `usage_usec`, PSI của cgroup, giới hạn quota và slice cha.

## Đọc tiếp

[Cgroup: giới hạn CPU, memory và số process](../linux-cgroups-cpu-memory-pids/) giải thích số liệu và giới hạn áp cho từng service hoặc container.

## Tài liệu tham khảo

- [`vmstat(8)`](https://man7.org/linux/man-pages/man8/vmstat.8.html), [`iostat(1)`](https://man7.org/linux/man-pages/man1/iostat.1.html), [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html)
- [`free(1)`](https://man7.org/linux/man-pages/man1/free.1.html), [`proc(5)`](https://man7.org/linux/man-pages/man5/proc.5.html)
- [`ionice(1)`](https://man7.org/linux/man-pages/man1/ionice.1.html), [`getrlimit(2)`](https://man7.org/linux/man-pages/man2/getrlimit.2.html), [`acct(2)`](https://man7.org/linux/man-pages/man2/acct.2.html), and [`quota(1)`](https://man7.org/linux/man-pages/man1/quota.1.html)
- [`getrusage(2)`](https://man7.org/linux/man-pages/man2/getrusage.2.html) documents cumulative minor/major fault counts; [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html) documents interval rates.
- [Linux Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) giải thích `memory.high`, `memory.max`, `memory.events` và PSI theo cgroup.
