---
title: "Log, thời gian và tác vụ định kỳ trên Linux"
category: "Operating System"
tags: ["linux", "logging", "cron", "systemd timer"]
description: "Hiểu cấu hình hệ thống qua log, đồng hồ và lịch chạy; chọn đúng công cụ và biết giới hạn của chúng."
updated: 2026-10-28
translationKey: "operating-system/linux-logs-time-jobs"
---

Khi một dịch vụ gặp lỗi, ta cần trả lời ba câu hỏi: chuyện gì đã xảy ra, nó xảy ra lúc nào, và có tác vụ nền nào liên quan không? Linux chia những việc này giữa nhiều thành phần. Log có thể nằm trong journal hoặc file; giờ dân dụng được đồng bộ bởi một dịch vụ thời gian; tác vụ có thể do cron hoặc systemd timer kích hoạt. Tên file và chương trình mặc định thay đổi theo bản phân phối, nên trước tiên hãy tìm hệ thống đang chạy thay vì giả định.

## `/etc` chứa cấu hình của máy

`/etc` tập hợp cấu hình cấp hệ thống: thông tin người dùng, tên máy, múi giờ, nguồn tra cứu danh tính và nhiều cấu hình dịch vụ. Đây không phải nơi chứa mọi dữ liệu mà chương trình dùng. Dữ liệu trạng thái thường nằm ở `/var`, dữ liệu tạm ở `/run`, còn thiết lập riêng của người dùng thường ở home directory.

Một file trong `/etc` có thể do quản trị viên sửa trực tiếp, được công cụ tạo ra, hoặc được sinh từ cấu hình quản lý tập trung. Đọc phần chú thích đầu file và tài liệu của bản phân phối trước khi sửa; một số file được tạo tự động sẽ bị ghi đè. Với systemd, unit do gói cài đặt thường ở thư mục vendor, còn thay đổi máy cụ thể nên dùng cơ chế override/drop-in mà systemd hỗ trợ.

## Log là bằng chứng có ngữ cảnh

Log ghi điều một thành phần quan sát được tại một thời điểm. Nó hữu ích khi có nguồn, timestamp, mức độ, service hoặc request liên quan. Tuy vậy, log thiếu dòng không chứng minh sự kiện không xảy ra: bộ lưu có thể chỉ giữ log sau một thời hạn, đồng hồ có thể sai, hoặc ứng dụng có thể không ghi chi tiết cần thiết. Bản ghi từ ứng dụng cũng không tự chứng minh rằng dữ liệu do ứng dụng ghi là đúng.

Trên hệ thống dùng systemd, `systemd-journald` thường thu nhận thông điệp của kernel và service. Bản ghi có thể được lưu trong journal nhị phân và đọc bằng `journalctl`; một syslog daemon cũng có thể chuyển thông điệp sang file hoặc máy tập trung. File dưới `/var/log` và cách cấu hình syslog phụ thuộc bản phân phối, nên hãy kiểm tra cả journal lẫn logger/file mà ứng dụng thực sự dùng.

## Thời gian có hai vai trò khác nhau

**Wall clock** là ngày giờ mà người dùng nhìn thấy. Nó biểu diễn thời điểm dân dụng, có múi giờ và có thể được chỉnh để khớp nguồn thời gian. Trên Linux, `CLOCK_REALTIME` phục vụ nhiều timestamp kiểu lịch; ứng dụng nên lưu và trao đổi thời điểm theo UTC khi cần so sánh giữa máy, rồi đổi sang múi giờ người đọc ở lớp hiển thị.

**Monotonic clock** dùng để đo khoảng thời gian. Nó không bị lùi chỉ vì administrator đổi timezone hoặc NTP chỉnh wall clock. Ví dụ, timeout mạng nên đo “đã trôi qua bao lâu” bằng clock monotonic, không lấy hai lần `date` trừ nhau. Tùy API, monotonic clock có thể tính hoặc không tính khoảng máy ngủ; chọn clock theo định nghĩa thời gian mà ứng dụng cần đo.

Timezone không phải một phần của thời lượng và đổi timezone không làm máy “đi tới tương lai”. Nó chỉ đổi cách timestamp được diễn giải và hiển thị. Chuyển giờ mùa hè khiến một số giờ địa phương bị lặp hoặc không tồn tại, vì vậy lịch chạy theo giờ địa phương cần chủ động tính đến trường hợp đó.

Database múi giờ của hệ thống thường nằm dưới `/usr/share/zoneinfo`; `/etc/localtime` chọn múi giờ mà chương trình hệ thống dùng để hiển thị giờ dân dụng. `timedatectl list-timezones` tra danh sách và `timedatectl set-timezone ...` đặt lựa chọn trên hệ dùng systemd.

RTC là đồng hồ phần cứng mà firmware có thể đọc khi khởi động. Kernel dùng nó để khởi tạo system clock; sau đó dịch vụ đồng bộ mạng điều chỉnh đồng hồ phần mềm. Máy thường để RTC theo UTC để nhiều hệ điều hành không diễn giải khác nhau, nhưng một số cấu hình dual-boot dùng local time. Hãy để công cụ quản lý thời gian của hệ thống điều phối việc này thay vì chỉnh từng đồng hồ độc lập.

## Đồng bộ mạng sửa sai số, không tạo thời gian tuyệt đối

NTP giúp máy ước lượng và giảm độ lệch với các nguồn thời gian. Nó không loại bỏ trễ mạng, đường đi bất đối xứng, sai số của nguồn, hoặc sai số phần cứng. Vì vậy timestamp từ hai máy không phải bằng chứng tuyệt đối cho thứ tự nhân quả. Khi cần điều tra, kết hợp timestamp với request ID, sequence number, log từ nhiều tầng và thông tin về độ lệch đồng hồ.

Một máy desktop hoặc server đơn giản có thể dùng `systemd-timesyncd` nếu nhu cầu SNTP cơ bản phù hợp. Nhu cầu đầy đủ hơn như nhiều nguồn, reference clock hoặc kiểm soát tinh chỉnh thường dùng `chrony`. Không chạy đồng thời nhiều dịch vụ cùng điều chỉnh system clock nếu không có chủ đích. `timedatectl status` cho biết timezone và trạng thái đồng bộ được systemd nhìn thấy; `chronyc tracking` và `chronyc sources` dùng khi máy được quản lý bởi chrony.

## Chọn scheduler theo ý nghĩa của tác vụ

**Cron** phù hợp lịch lặp gọn và có khả năng tương thích rộng. Một crontab người dùng có năm trường thời gian rồi đến lệnh; crontab hệ thống thường có thêm trường user. Cron không nạp nguyên môi trường shell đăng nhập: khai báo PATH rõ ràng, dùng đường dẫn cần thiết, chuyển output vào log hoặc hệ thống giám sát, và trả lỗi sao cho có thể phát hiện. Cú pháp cron cũng có chi tiết riêng giữa các daemon; đọc `crontab(5)` của máy đang dùng.

Năm trường của ví dụ `15 09 * * * /home/mai/bin/backup.sh` lần lượt là phút `15`, giờ `09`, ngày trong tháng `*`, tháng `*`, ngày trong tuần `*`. Dấu `*` cho biết trường đó chấp nhận mọi giá trị hợp lệ, nên ví dụ này chạy lúc 09:15 mỗi ngày theo múi giờ mà daemon cron sử dụng. Đây là lịch, không bảo đảm job chắc chắn chạy đúng phút nếu máy tắt, daemon dừng hoặc lịch giờ dân dụng gặp chuyển đổi giờ; cách bắt kịp và xử lý DST phụ thuộc cron implementation. Kiểm tra `crontab(5)` trên máy để biết hành vi cụ thể.

**Systemd timer** gắn thời điểm kích hoạt với một service unit. Service cho ta identity, sandbox, dependency, giới hạn tài nguyên và log riêng; timer cho lịch kiểu calendar hoặc khoảng thời gian monotonic. `Persistent=true` có thể chạy bù một lần nếu lỡ lịch `OnCalendar=` khi timer không hoạt động. Nó không biến mọi timer thành hàng đợi chạy bù cho từng lần bị lỡ. `AccuracySec` cho phép systemd gom thời điểm gần nhau để giảm wakeup; `RandomizedDelaySec` rải tải trong cửa sổ được chỉ định.

Timer unit thông thường kích hoạt service cùng tên; timer và service là hai unit có vai trò khác nhau. Nếu service vẫn đang active lúc timer tới hạn, systemd để nguyên service đó chứ không tự tạo instance thứ hai. Vì thế service lặp cần hoàn tất, xử lý dữ liệu theo lô hoặc tự quản lý instance một cách rõ ràng.

Timer chạy trong user manager phụ thuộc vòng đời user manager. Nếu tác vụ phải tiếp tục sau khi người dùng logout, cần cấu hình user service manager phù hợp; đừng mặc định mọi user timer luôn chạy nền. Xem `systemctl list-timers` để biết lần chạy trước và lần kế tiếp.

**One-shot job** dùng cho việc chạy một lần. `at` là lựa chọn trên máy đã cài và bật dịch vụ `atd`. `systemd-run --on-active=...` hoặc `--on-calendar=...` tạo transient unit khi cần tận dụng systemd mà không viết file unit lâu dài; hãy lưu ý transient unit không nhất thiết còn sau reboot như cấu hình được cài đặt.

Dù công cụ nào được chọn, tác vụ có thể chạy muộn, chạy lại sau lỗi, hoặc mất kết nối khi đang làm việc. Thiết kế thao tác có thể chạy lặp mà không làm hỏng dữ liệu (idempotent), ghi trạng thái đủ để phát hiện lần chạy dở, và chủ động ngăn hai bản sao cùng xử lý nếu điều đó gây sai kết quả.

## Quy trình chẩn đoán ngắn

1. Xác định service hoặc process nào gặp vấn đề và thời gian gần đúng, kèm timezone.
2. Kiểm tra log cùng lần boot, service, kernel và khoảng thời gian liên quan.
3. Xác nhận máy dùng journal persistent hay volatile; kiểm tra logrotate/syslog nếu ứng dụng ghi file.
4. So trạng thái đồng hồ đồng bộ và độ lệch có thể có giữa các máy.
5. Kiểm tra lịch và lịch sử lần chạy; đọc output, exit status và môi trường thực tế của job.

## Ghi nhớ

- `/etc` chứa cấu hình hệ thống; không phải mọi file ở đó đều nên sửa trực tiếp.
- Journal và file log có thể cùng tồn tại, nhưng đường dẫn và nơi lưu phụ thuộc cấu hình.
- Wall clock trả lời “bây giờ là mấy giờ”; monotonic clock trả lời “đã trôi qua bao lâu”.
- NTP làm đồng hồ nhất quán hơn, không xóa mọi sai số.
- Cron, systemd timer và one-shot job khác nhau về lịch, môi trường, log và khả năng bắt kịp.
- Tác vụ nền cần an toàn khi chạy lại và cần cách phát hiện thất bại.

## Tự kiểm tra

**Đổi timezone có làm `CLOCK_MONOTONIC` lùi lại không?** Không; timezone chỉ đổi cách diễn giải giờ dân dụng.

**`Persistent=true` có chạy bù mọi lần timer bỏ lỡ không?** Không. Với `OnCalendar=`, systemd có thể kích hoạt một lần sau khi timer hoạt động lại nếu đã bỏ lỡ ít nhất một lịch.

**NTP đồng bộ hai timestamp có đủ chứng minh request A xảy ra trước B trên hai máy không?** Không. Cần xét sai số đồng hồ và dùng thêm quan hệ nhân quả như request ID hoặc sequence.

## Đọc tiếp

Bài [Linux logs: journal, syslog, and log rotation](../linux-journal-logging-rotation/) đi sâu vào tìm log và giới hạn lưu. Bài [Linux users, groups, permissions, and PAM](../linux-users-permissions-pam/) nối danh tính người dùng với credentials mà kernel kiểm tra.

## Tài liệu tham khảo

- [systemd time synchronization](https://www.freedesktop.org/software/systemd/man/latest/systemd-timesyncd.service.html)
- [systemd timers](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html) và [time syntax](https://www.freedesktop.org/software/systemd/man/latest/systemd.time.html)
- [chrony documentation](https://chrony-project.org/documentation.html)
- [`systemd-run`](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html)
- [Linux crontab(5)](https://man7.org/linux/man-pages/man5/crontab.5.html)
