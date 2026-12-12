---
title: "Log Linux: journal, syslog và xoay vòng log"
category: "Operating System"
tags: ["linux", "logging", "journalctl"]
description: "Tìm đúng nguồn log, lọc bản ghi có mục tiêu và quản lý dung lượng mà không làm mất dấu vết cần điều tra."
updated: 2026-10-28
translationKey: "operating-system/linux-journal-logging-rotation"
---

Log chỉ có ích khi ta biết ai đã ghi, bản ghi đang nằm ở đâu và hệ thống còn giữ nó hay không. Trên Linux, một máy có thể dùng systemd journal, syslog daemon, log riêng của ứng dụng hoặc cả ba. Đừng bắt đầu bằng việc đoán một đường dẫn cố định.

## Tìm nơi thông điệp được ghi

Trên máy dùng systemd, `systemd-journald` nhận thông điệp từ kernel, systemd service và chương trình gửi log qua giao diện được hỗ trợ. Dùng `journalctl` để đọc journal. Syslog daemon như rsyslog hoặc syslog-ng có thể nhận hoặc chuyển tiếp thông điệp rồi ghi file; ứng dụng cũng có thể tự ghi file riêng. Vì vậy `/var/log/syslog`, `/var/log/messages` hay `/var/log/auth.log` không phải đường dẫn bảo đảm có trên mọi bản phân phối.

Bắt đầu bằng cách xác định service và logger thực tế. `systemctl status ten.service` cho trạng thái và một phần log gần đây; `journalctl -u ten.service` truy vấn journal theo unit. Nếu không thấy thông điệp, kiểm tra cấu hình logger của ứng dụng, syslog daemon, file cấu hình của service và nơi log được chuyển tiếp. Tiến trình có thể gửi message vào journal nhưng message không mang metadata unit như log được systemd thu trực tiếp; khi đó lọc theo unit có thể bỏ sót nó.

Syslog phân loại thông điệp theo **facility** (nguồn hoặc nhóm như kernel, auth, mail) và **severity** (mức khẩn cấp). Journal lưu các trường có cấu trúc cùng metadata do systemd thu thập. `PRIORITY` dùng cùng thang số với syslog: 0 là khẩn cấp nhất, 7 là debug. Facility cho biết loại nguồn, không chứng minh danh tính nguồn; nội dung do ứng dụng cung cấp vẫn cần được đánh giá theo ranh giới tin cậy.

## Lọc theo câu hỏi cần trả lời

- `journalctl -b`: mọi thông điệp trong lần boot hiện tại.
- `journalctl -b -1`: lần boot trước, nếu bản ghi đó còn được giữ.
- `journalctl --list-boots`: liệt kê boot ID và khoảng thời gian bản ghi còn lưu.
- `journalctl -k -b`: thông điệp kernel của lần boot này.
- `journalctl -u ssh.service --since "2026-10-28 10:00" --until "2026-10-28 10:30"`: một khoảng thời gian của service.
- `journalctl -p 0..4`: lọc mức khẩn cấp từ emergency tới warning.
- `journalctl -f -u ten.service`: theo dõi message mới của service.
- `journalctl -o verbose -n 1`: xem các field có cấu trúc của một bản ghi.

Khi so log từ nhiều máy, ghi timezone hoặc chuẩn hóa thời điểm sang UTC. Đọc vài dòng trước và sau lỗi: thông điệp cuối cùng thường mô tả nơi lỗi được phát hiện, không nhất thiết là nguyên nhân ban đầu. Dùng request ID, PID, boot ID hoặc field của ứng dụng để nối các dòng thuộc cùng một thao tác.

## Journal có thể mất khi reboot hoặc được giữ trên đĩa

`journald.conf` điều khiển `Storage=`. Chế độ `volatile` ghi dưới `/run/log/journal`, nên dữ liệu biến mất khi reboot. `persistent` ưu tiên `/var/log/journal`; `auto` chọn cách lưu bền khi thư mục đó tồn tại; `none` không lưu bản ghi vào journal, dù cấu hình forwarding khác vẫn có thể hoạt động. Giá trị mặc định và cách khởi tạo thư mục tùy phiên bản, bản đóng gói và cấu hình máy; hãy xem trạng thái thực tế thay vì suy ra từ tên distro.

Kiểm tra dung lượng hiện dùng bằng `journalctl --disk-usage`. `SystemMaxUse=` và `SystemKeepFree=` giới hạn journal trên filesystem thường; `RuntimeMaxUse=` và `RuntimeKeepFree=` áp dụng cho lưu trữ runtime. `SystemMaxFileSize=` và `RuntimeMaxFileSize=` ảnh hưởng lúc file journal được luân phiên, còn `MaxRetentionSec=` đặt giới hạn tuổi bản ghi. Hạn mức dung lượng và retention là hai chính sách khác nhau: một cái giới hạn không gian, cái kia giới hạn thời gian giữ.

Khi cần thu nhỏ thủ công, `journalctl --vacuum-size=...` hoặc `--vacuum-time=...` dọn các file journal đã archive. File đang được ghi không nhất thiết bị xóa trong lượt đó, nên dung lượng cuối có thể khác con số mong muốn. Có thể ghép `--rotate` với lệnh vacuum để archive file đang active trước khi dọn. Vacuum xóa dữ liệu cũ và có thể làm mất chứng cứ điều tra; đặt chính sách retention trước, rồi chỉ vacuum khi hiểu rõ hậu quả.

## File log và logrotate

Với file log, `logrotate` thường đổi tên file hiện tại, tạo file mới, rồi nén hoặc xóa các bản cũ theo lịch và retention policy. Tiến trình đang ghi cần được báo để mở lại file mới; cấu hình thường làm việc này trong hook sau rotation. Nếu chỉ đổi tên mà không báo process, nó có thể tiếp tục ghi vào inode cũ.

`copytruncate` sao chép file rồi cắt file đang mở, nhờ vậy không cần process reopen nhưng có một cửa sổ nhỏ trong đó dữ liệu mới có thể bị mất. Đây là một trade-off, không phải lựa chọn an toàn cho mọi ứng dụng. Dùng phương thức reopen/rotate được ứng dụng hỗ trợ nếu có, kiểm tra hook và quyền owner/mode của file mới, rồi xác nhận process đang ghi đúng file.

Nếu `df` cho thấy filesystem còn bận nhưng `du` không tìm được file tương ứng, process có thể đang giữ file đã unlink mở. Tìm descriptor đang mở và yêu cầu service đóng/reopen file theo cơ chế của nó; không xóa thêm log một cách mù quáng.

## Log tập trung và ranh giới tin cậy

Gửi log sang máy tập trung giúp giữ bản ghi khi host nguồn hỏng và đối chiếu nhiều service. Nhưng đường truyền mã hóa chỉ bảo vệ dữ liệu khi di chuyển; nó không chứng minh process nguồn không ghi sai hoặc máy gửi chưa bị xâm nhập. Khi log có dữ liệu nhạy cảm, giới hạn người đọc, đặt retention phù hợp, bảo vệ transport và tránh ghi password, token hay secret vào message.

## Tự kiểm tra

**`journalctl -b -1` có bảo đảm đọc được lần boot trước không?** Không. Journal có thể chỉ volatile, hoặc retention đã dọn bản ghi.

**`journalctl --vacuum-size=1G` luôn khiến tổng journal đúng bằng 1 GB?** Không nhất thiết; file đang active không bị xóa như file archive và giới hạn được áp theo cách quản lý file journal.

**Đổi tên file log đã đủ để process chuyển sang file mới chưa?** Chưa. Process có thể vẫn giữ file descriptor tới file cũ cho tới khi được báo reopen.

**Không thấy log với `-u service` chứng minh service không phát log?** Không. Message có thể được ghi theo đường khác hoặc thiếu metadata unit.

## Đọc tiếp

Bài [Logs, time, and scheduled jobs on Linux](../linux-logs-time-jobs/) giải thích clock và scheduler. Khi log liên quan tới một lần đăng nhập, xem [Linux users, groups, permissions, and PAM](../linux-users-permissions-pam/).

## Tài liệu tham khảo

- [systemd-journald](https://www.freedesktop.org/software/systemd/man/latest/systemd-journald.service.html)
- [journald.conf: storage and limits](https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html)
- [journalctl](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)
- [logrotate manual](https://man7.org/linux/man-pages/man8/logrotate.8.html)
