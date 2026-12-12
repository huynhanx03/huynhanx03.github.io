---
title: "Load average, CPU utilization và runnable task"
category: "Operating System"
tags: ["linux", "cpu", "monitoring"]
description: "Phân biệt CPU bận với load, theo dõi runnable và blocked task rồi tìm đúng nút thắt."
updated: 2026-10-30
translationKey: "operating-system/cpu-utilization-load-average-runnable"
---

CPU utilization trả lời gần đúng câu hỏi “core đang làm việc trong khoảng đo này bao nhiêu phần trăm?”. Load average trả lời một câu khác: “trung bình có bao nhiêu task đang cần chạy hoặc ở trạng thái chờ không thể ngắt?”. Vì hai số đo khác nhau, CPU có thể nhàn nhưng load vẫn cao, hoặc một core có thể bận kín trong khi load average chỉ gần 1.

## Linux tính load average từ những task nào?

Trên Linux, load average là trung bình được làm mượt của số scheduling entity ở trạng thái R (đang chạy hoặc runnable, tức sẵn sàng chạy) và D (ngủ không ngắt được). D thường xuất hiện khi task chờ I/O, nhưng không phải mọi task D đều nhất thiết đang chờ đĩa.

/proc/loadavg hiển thị ba giá trị trung bình trong 1, 5 và 15 phút. Trường thứ tư có dạng runnable/total: số task hiện đang runnable và tổng scheduling entity tồn tại lúc đọc. Vì ba số đầu được làm mượt theo thời gian, chúng không phải ảnh chụp chính xác của hàng chờ tại thời điểm hiện tại.

Load average không được chia cho số CPU. Load 4 trên máy có 4 logical CPU và load 4 trên máy có 64 logical CPU không biểu thị cùng mức tranh chấp. Ngay cả tỷ lệ load/CPU cũng chỉ là chỉ báo sơ bộ: core có thể khác năng lực, SMT chia sẻ tài nguyên, và container có thể chỉ được cấp một phần quota.

## Ba tình huống có thể nhìn giống nhau

Giả sử máy có bốn CPU logic:

- Một thread CPU-bound có thể giữ một CPU bận gần 100%, còn tổng CPU của máy chỉ khoảng 25%. Load average có thể quanh 1 nếu không có nhiều task khác chờ chạy.
- Tám task runnable có thể tạo load cao; với bốn CPU cùng năng lực, một phần task sẽ chờ CPU. Đây là trường hợp cần xem run queue và latency.
- Nhiều task ở trạng thái D có thể làm load tăng trong khi CPU utilization thấp, vì chúng đang chờ một sự kiện không thể bị ngắt. Tìm nguyên nhân ở đường I/O hoặc thiết bị, không chỉ đổi scheduler CPU.

Các số trên là mô hình giúp suy luận, không phải quy đổi chính xác. Load là trung bình trễ, CPU utilization là tỷ lệ thời gian trong khoảng đo, và sức xử lý còn phụ thuộc quota, steal time, IRQ, tần số CPU cùng loại core.

## Đọc các công cụ như một chuỗi bằng chứng

- uptime hoặc top cho ba load average; đọc qua nhiều lần để thấy xu hướng thay vì kết luận từ một dòng.
- vmstat 1 cho runnable queue ở cột r, task blocked ở b, CPU, swap và context switch.
- mpstat -P ALL 1 cho mức dùng từng CPU; trung bình toàn máy có thể che một core bão hòa.
- pidstat -u 1 giúp tìm process dùng CPU; ps với trạng thái và wait channel hỗ trợ tìm task đang chờ.
- /proc/pressure/cpu và /proc/pressure/io cho biết thời gian một nhóm task bị trì hoãn do thiếu tài nguyên CPU hoặc I/O.
- Trong cgroup v2, cpu.stat có bộ đếm throttling; CPU rảnh trên host không có nghĩa container được chạy nếu quota của nó đã hết.

Khi load tăng, đặt hai câu hỏi riêng: có nhiều task R đang chờ CPU không, và có task D đang mắc ở đâu? Sau đó đối chiếu với latency ứng dụng, CPU từng core, cgroup quota, I/O và lịch sử theo thời gian.

## Một quy trình điều tra

1. Ghi load average và thời điểm bắt đầu tăng.
2. Dùng vmstat để xem r và b thay đổi thế nào qua nhiều mẫu.
3. Nếu r cao, xác định core nào bận và process nào tiêu thụ CPU; kiểm tra cgroup throttling hoặc VM steal time.
4. Nếu b hoặc số task D cao, kiểm tra thiết bị, filesystem, mạng lưu trữ và wait channel.
5. So sánh với request latency và workload baseline trước khi đổi priority hay scheduler.

Tăng CPU priority không giải quyết được request đang chờ disk. Tăng queue depth cũng không giải quyết được CPU saturation. Chẩn đoán đúng trạng thái trước khi chọn biện pháp.

## Tự kiểm tra

**Load average 8 có nghĩa CPU đang dùng 800%?** Không. Nó là số task R và D được làm mượt, không phải phần trăm CPU.

**Một core bận 100% trên máy bốn CPU logic có thể đi cùng tổng utilization khoảng 25%?** Có.

**Load cao luôn có nghĩa CPU thiếu năng lực?** Không. Task D chờ I/O cũng góp vào load.

**Load average 4 có nghĩa luôn có đúng bốn task đang chờ?** Không. Đó là trung bình theo thời gian; trường runnable/total trong /proc/loadavg cho biết trạng thái tức thời gần hơn.

+**Bài suy luận:** Máy có bốn CPU logic, load average là 8, tổng CPU utilization chỉ 20%; vmstat cho thấy một task runnable và sáu task blocked. Có nên kết luận ngay máy cần thêm core không?

**Lời giải:** Chưa. Một task R và nhiều task D có thể tạo load cao trong khi phần lớn CPU nhàn. Tìm các task blocked, wait channel và thiết bị/I/O liên quan; sau đó kiểm tra CPU từng core và quota. Nếu số task runnable hoặc run queue cao kéo dài thì mới có bằng chứng mạnh hơn về tranh chấp CPU.

## Đọc tiếp

- [Giám sát tài nguyên và pressure](../linux-resource-monitoring-cgroups/) nối CPU, memory, I/O và cgroup counters.
- [Cgroups CPU, memory và PID](../linux-cgroups-cpu-memory-pids/) giải thích quota và throttling.
- [Namespace và cgroup trong container](../container-namespaces-cgroups/) đặt giới hạn tài nguyên vào mô hình cô lập của runtime.

## Nguồn tham khảo

- [proc_loadavg(5)](https://man7.org/linux/man-pages/man5/proc_loadavg.5.html), các trường load average và số runnable hiện tại.
- [uptime(1)](https://www.man7.org/linux/man-pages/man1/uptime.1.html), trạng thái R/D và giới hạn không chuẩn hóa theo CPU.
- [Linux kernel: Pressure Stall Information](https://docs.kernel.org/accounting/psi.html), trì hoãn do thiếu CPU và I/O.
- [Linux kernel: CPU controller](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu), quota và bộ đếm CPU trong cgroup v2.
