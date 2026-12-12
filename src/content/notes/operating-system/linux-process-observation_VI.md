---
title: "Quan sát process trên Linux: trạng thái, thread và system call"
category: "Operating System"
tags: ["linux", "process", "monitoring", "strace"]
description: "Đọc snapshot và hoạt động theo thời gian của process; lần theo file descriptor, thread và lời gọi kernel."
updated: 2026-10-28
translationKey: "operating-system/linux-process-observation"
---

Một process là một góc nhìn hữu ích để quan sát chương trình đang chạy, nhưng process không phải lúc nào cũng là đơn vị nhỏ nhất dùng CPU. Linux quản lý các task có thể gồm nhiều thread; các thread trong một process chia sẻ phần lớn không gian địa chỉ và tài nguyên, nhưng được scheduler chạy riêng. Muốn hiểu một ứng dụng chậm, cần biết đang quan sát process, thread hay thao tác mà chúng chờ.

## Snapshot và theo dõi liên tục

`ps` chụp danh sách process tại một thời điểm. Dùng nó để xem PID, PPID, user, state và command; các cột tùy chọn giúp thu hẹp điều tra. Ví dụ `ps -eo pid,ppid,user,stat,etime,pcpu,pmem,comm --sort=-pcpu` sắp process theo CPU tại thời điểm chụp. Đây không phải lịch sử: process ngắn hạn có thể biến mất trước khi lệnh chạy.

`top` cập nhật màn hình liên tục. Mặc định các process đang dùng CPU nhiều thường ở đầu danh sách; có thể lọc theo user, sắp theo CPU/RAM hoặc theo dõi một PID. `htop` là công cụ tùy chọn có giao diện khác. Cột và cách tính CPU thay đổi theo công cụ; đọc chú giải thay vì giả sử mọi màn hình dùng cùng một mẫu số.

`/proc` là giao diện pseudo-filesystem tới thông tin kernel, không phải thư mục chứa file log bất biến. `/proc/PID/status`, `/proc/PID/stat`, `/proc/PID/fd` và `/proc/PID/task` cho thấy các góc nhìn khác nhau; quyền truy cập có thể bị giới hạn theo user hoặc cấu hình `hidepid`.

## Trạng thái trả lời “đang chạy hay đang chờ?”

Ký hiệu trạng thái phụ thuộc `ps`/`top`, nhưng thường có thể phân biệt:

- **Running/runnable:** process đang chạy hoặc đã sẵn sàng nhưng đợi CPU.
- **Interruptible sleep:** đang đợi sự kiện; tín hiệu có thể đánh thức hoặc kết thúc việc chờ.
- **Uninterruptible sleep (`D` trong nhiều công cụ):** đang đợi một thao tác kernel không thể ngắt ngay, thường liên quan I/O. Tín hiệu kết thúc có thể chỉ có hiệu lực sau khi thao tác chờ trở về.
- **Stopped/traced:** bị dừng bởi job control, debugger hoặc tracer.
- **Zombie (`Z`):** đã kết thúc nhưng parent chưa thu nhận exit status. Zombie không chạy và không dùng CPU; điều cần tìm là vì sao parent chưa reap nó.

State là ảnh chụp tại đúng lúc đọc. Một process đổi giữa runnable và sleeping rất nhanh; một chữ `D` đơn lẻ không chứng minh thiết bị hỏng. So nhiều lần và đối chiếu I/O, log, parent-child relationship.

## Process và thread

Thread là một task được scheduler lập lịch. Các thread cùng process thường chia sẻ address space, file descriptor và nhiều trạng thái khác; mỗi thread vẫn có TID và stack/CPU state riêng. Thread có thể chạy song song trên nhiều core, nên tổng CPU time của các thread có thể lớn hơn thời gian đồng hồ từ lúc bắt đầu tới lúc kết thúc.

Mặc định `ps` và `top` thường nhóm hoặc chỉ hiện process. Với procps-ng, `ps -L -p PID -o pid,lwp,stat,pcpu,comm` hiện thread ID và `top -H -p PID` bật góc nhìn từng thread. Dùng thread view khi CPU toàn process cao nhưng cần tìm thread nào thực sự bận. Gửi tín hiệu tới một TID riêng thường không phải cách xử lý an toàn nếu chưa hiểu cách chương trình tạo và đồng bộ thread.

## CPU time khác thời gian trôi qua

`time command` đo ba đại lượng:

- **real:** thời gian trôi qua từ đầu tới cuối, gồm cả lúc chờ CPU, disk, network hoặc lock.
- **user:** thời gian CPU chạy mã ở user mode.
- **sys:** thời gian CPU chạy kernel thay mặt chương trình.

Nếu `real` lớn hơn nhiều so với `user + sys`, chương trình có thể đang chờ tài nguyên; đây là đầu mối chứ chưa phải chẩn đoán. Trên chương trình đa thread, tổng user/system CPU có thể lớn hơn real vì nhiều core chạy đồng thời. Shell thường có lệnh `time` riêng; `/usr/bin/time` cung cấp thêm các số liệu như page fault và maximum resident set size.

## File đang mở và đường dẫn đang được dùng

Trong Unix, file descriptor trỏ tới đối tượng kernel đang mở: regular file, directory, pipe, socket, device hoặc event handle. Tên file bị xóa khỏi directory không đồng nghĩa process đã đóng descriptor. `lsof -p PID` liệt kê đối tượng process đang giữ; `lsof /path` tìm process đang tham chiếu đường dẫn đó. Lệnh có thể cần quyền cao hơn để nhìn thấy process của user khác và có thể đọc lượng dữ liệu lớn.

`/proc/PID/fd` hiển thị symbolic link cho descriptor của process. Kết hợp với trạng thái process và dung lượng filesystem để phát hiện trường hợp file đã unlink nhưng vẫn chiếm dung lượng vì descriptor chưa đóng.

## Tracing khi log chưa giải thích được

`strace` ghi system call mà process yêu cầu kernel thực hiện cùng kết quả/error. Chạy `strace -f -o trace.log command ...` để theo cả process con và ghi ra file; `strace -p PID` gắn vào process đang chạy khi quyền cho phép. Lọc theo system call hoặc thời gian có thể giúp tìm file không tồn tại, permission bị từ chối, kết nối lỗi hoặc lời gọi bị chặn. Output thường rất lớn và tracer làm thay đổi timing; tránh dùng lâu hoặc gom dữ liệu nhạy cảm không cần thiết.

`ltrace` quan sát một số lời gọi thư viện động ở ranh giới user space; nó không thay thế `strace`, có giới hạn với binary tĩnh, tối ưu hóa và cơ chế bảo mật. Chỉ dùng khi câu hỏi liên quan đúng tới lời gọi thư viện.

## Cách điều tra một process chậm

1. Ghi PID, parent, user, thời điểm và triệu chứng.
2. So snapshot `ps` với chuỗi thời gian `top`/`pidstat`; xác định process hay một thread đang dùng CPU.
3. Đọc state cùng `wchan`, file đang mở và log để tìm chỗ chờ.
4. So `real`, `user`, `sys` để phân biệt chạy CPU với chờ.
5. Dùng `strace` hoặc profiler có mục tiêu nếu đã có giả thuyết cụ thể; nhớ overhead và dữ liệu nhạy cảm.
6. Xác nhận kết quả bằng cùng một phép đo sau khi sửa nguyên nhân.

Không dùng `kill -9` làm bước đầu. Khi process còn phản hồi, tín hiệu shutdown bình thường cho chương trình cơ hội flush dữ liệu và đóng tài nguyên.

## Tự kiểm tra

**Process có 8 thread chạy đủ tải trên 8 core; tổng CPU time có thể lớn hơn real time không?** Có, vì CPU time cộng trên các thread/core.

**Một file bị unlink có thể tiếp tục chiếm dung lượng không?** Có. Process còn giữ descriptor thì filesystem chưa thể thu hồi inode và blocks.

**`strace` cho biết trực tiếp nguyên nhân gốc của mọi lỗi không?** Không. Nó cho thấy system call và kết quả ở ranh giới kernel; cần diễn giải trong ngữ cảnh chương trình.

## Đọc tiếp

[Giám sát tài nguyên và cgroups trên Linux](../linux-resource-monitoring-cgroups/) nối process với CPU, memory và I/O toàn máy. Bài [Cgroup: giới hạn CPU, memory và số process](../linux-cgroups-cpu-memory-pids/) đi sâu vào giới hạn hiện đại theo nhóm.

## Tài liệu tham khảo

- [`proc(5)`](https://man7.org/linux/man-pages/man5/proc.5.html), [`ps(1)`](https://man7.org/linux/man-pages/man1/ps.1.html), [`top(1)`](https://man7.org/linux/man-pages/man1/top.1.html)
- [`lsof(8)`](https://man7.org/linux/man-pages/man8/lsof.8.html), [`strace(1)`](https://man7.org/linux/man-pages/man1/strace.1.html), [`ltrace(1)`](https://man7.org/linux/man-pages/man1/ltrace.1.html)
- [`time(1)`](https://man7.org/linux/man-pages/man1/time.1.html)
