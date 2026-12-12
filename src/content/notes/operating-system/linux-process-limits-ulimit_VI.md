---
title: "Process limits, file descriptor và ulimit"
category: "Operating System"
tags: ["linux", "process", "resource-limits"]
description: "Theo dõi soft/hard limit, file descriptor và giới hạn process để tìm đúng nguyên nhân cạn tài nguyên."
updated: 2026-10-30
translationKey: "operating-system/linux-process-limits-ulimit"
---

Một process không được phép dùng tài nguyên vô hạn. Linux có resource limit (rlimit) gắn với process, giới hạn của toàn hệ thống và giới hạn theo cgroup. Các lớp này có thể cùng ảnh hưởng một thao tác nhưng không thay thế lẫn nhau.

## Soft limit, hard limit và thừa kế

Mỗi rlimit có hai giá trị:

- **Soft limit** là ngưỡng hiện đang được thực thi.
- **Hard limit** là trần mà process không đặc quyền thường không được nâng vượt.

Process có thể hạ soft limit; nó thường có thể nâng soft limit đến hard limit. Nâng hard limit cần quyền thích hợp. Child tạo bằng fork thừa kế các giới hạn của parent và các giới hạn được giữ qua execve. Trên Linux, rlimit là thuộc tính process được các thread trong cùng process chia sẻ.

Lệnh ulimit thường là builtin của shell. Nó sửa giới hạn của shell hiện tại và ảnh hưởng tới process con được tạo sau đó; nó không đổi giới hạn của service đã chạy trong systemd.

## File descriptor: EMFILE khác ENFILE

File descriptor (FD) là số nguyên mà process dùng để tham chiếu file đang mở, socket, pipe, terminal và một số object khác. RLIMIT_NOFILE giới hạn số descriptor mà process có thể mở; Linux định nghĩa giá trị giới hạn là lớn hơn một đơn vị so với descriptor lớn nhất được phép.

- EMFILE thường có nghĩa process chạm giới hạn FD riêng của nó.
- ENFILE thường báo giới hạn bảng file mở toàn hệ thống đã cạn.

Một ứng dụng có thể hết FD do leak, kết nối đồng thời tăng, log/socket không được đóng, hoặc một thư viện mở thêm file. Kiểm tra /proc/PID/fd, /proc/PID/limits và lsof -p PID. Một lần đếm hiện tại có thể chưa thấy leak; hãy quan sát số FD và lỗi theo thời gian.

Unit systemd có thể đặt LimitNOFILE=. Giới hạn ở terminal, unit file, manager và giá trị kernel có thể khác nhau. Trước khi nâng giới hạn, tìm tầng nào đang đặt giá trị và tính xem workload có cần nhiều FD hợp lệ đến vậy không.

## Tạo process hoặc thread thất bại

Trên Linux, RLIMIT_NPROC giới hạn số process hoặc chính xác hơn là số thread thuộc real UID của caller. Nó không chỉ đếm các child của một process. Khi đạt ngưỡng, fork có thể thất bại với EAGAIN; UID 0 và process có một số capability nhất định được miễn kiểm tra RLIMIT_NPROC.

Cgroup có PID controller độc lập: pids.max chặn số task trong một cgroup và có thể khiến fork hoặc tạo thread thất bại dù rlimit còn cao. RAM hoặc stack không đủ, giới hạn toàn host và chính sách runtime cũng có thể gây lỗi tương tự. Vì thế không thể kết luận mọi lỗi “resource temporarily unavailable” đều do ulimit.

## Chẩn đoán theo phạm vi

1. Lấy PID đúng của process đang lỗi, không chỉ shell đã chạy nó.
2. Đọc /proc/PID/limits để xem soft/hard limit thật của process.
3. Với EMFILE, kiểm tra /proc/PID/fd và log lỗi; tìm leak hoặc lượng kết nối tăng.
4. Với lỗi tạo task, kiểm tra pids.current/pids.max của cgroup và tổng thread theo real UID.
5. Nếu service do systemd quản lý, đọc cấu hình unit và LimitNOFILE= hoặc LimitNPROC=, rồi kiểm tra cấu hình hiệu lực.
6. Tăng giới hạn chỉ khi đã tìm được nhu cầu hợp lệ; nếu không, chỉ dời thời điểm cạn tài nguyên.

prlimit --pid PID có thể đọc giới hạn của process khác nếu quyền cho phép. Đổi limit runtime không nhất thiết là cấu hình bền vững; systemd unit, session manager, PAM hoặc cấu hình shell có thể là nguồn đặt giá trị ở lần khởi chạy sau.

## Ví dụ

Một service mở nhiều kết nối và nhận EMFILE. Nếu ulimit -n trong terminal của quản trị viên là 65536, điều đó chưa chứng minh service có cùng limit. Đọc /proc/PID/limits của service; nếu soft limit thấp hơn, tìm LimitNOFILE trong unit và cấu hình manager. Nếu limit đã cao nhưng FD tiếp tục tăng theo thời gian, ưu tiên tìm leak trước khi nâng thêm.

Ngược lại, nếu fork thất bại nhưng số FD ổn định, hãy xem EAGAIN, pids.max và tổng thread theo UID. Hai lỗi có biểu hiện “không tạo được việc mới” nhưng xuất phát từ các bộ đếm khác nhau.

## Tự kiểm tra

**Chạy ulimit -n trong terminal có đổi service đang chạy?** Không. Nó đổi shell và các process con được tạo sau đó.

**Socket có dùng file descriptor?** Có.

**RLIMIT_NPROC trên Linux chỉ đếm child của process hiện tại?** Không. Nó tính process/thread theo real UID, với các ngoại lệ theo capability và UID.

**Tăng hard limit giải quyết được leak FD?** Không. Nó chỉ trì hoãn cạn giới hạn và có thể tăng áp lực lên hệ thống.

+**Bài suy luận:** Terminal báo ulimit -n là 65536, nhưng service đang chạy nhận EMFILE khi mở thêm socket. Con số của terminal có chứng minh service có cùng giới hạn không, và cần xem gì tiếp theo?

**Lời giải:** Không. ulimit đổi giới hạn của shell hiện tại và process con tạo sau đó, không sửa service đã chạy. Đọc /proc/PID/limits và số FD thực tế của chính service; nếu soft limit thấp, kiểm tra cấu hình hiệu lực như LimitNOFILE=. Nếu số FD tăng liên tục dù chưa chạm giới hạn, điều tra leak trước khi nâng giới hạn.

## Đọc tiếp

- [Cgroups CPU, memory và PID](../linux-cgroups-cpu-memory-pids/) giới hạn tài nguyên theo nhóm process.
- [Giám sát tài nguyên và pressure](../linux-resource-monitoring-cgroups/) nối triệu chứng với bộ đếm hệ thống.
- [Process và job control trong shell](../linux-jobs-and-process-control/) phân biệt process con, job và mã thoát.

## Nguồn tham khảo

- [getrlimit(2)](https://man7.org/linux/man-pages/man2/getrlimit.2.html), soft/hard limits, RLIMIT_NOFILE, RLIMIT_NPROC và kế thừa qua fork/exec.
- [prlimit(1)](https://man7.org/linux/man-pages/man1/prlimit.1.html), xem và đổi rlimit của process khi có quyền.
- [systemd.exec(5)](https://www.man7.org/linux/man-pages/man5/systemd.exec.5.html), LimitNOFILE= và các giới hạn service.
- [cgroups(7)](https://man7.org/linux/man-pages/man7/cgroups.7.html), giới hạn PID theo cgroup.
