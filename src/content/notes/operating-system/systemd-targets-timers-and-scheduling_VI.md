---
title: "systemd target, timer và lịch công việc"
category: "Operating System"
tags: ["linux", "systemd", "cron"]
description: "Hiểu target như điểm gom phụ thuộc, phân biệt loại timer và lần theo lý do một job chưa chạy."
updated: 2026-10-30
translationKey: "operating-system/systemd-targets-timers-and-scheduling"
---

systemd quản lý hệ thống bằng các **unit**: service, mount, socket, device, timer và một số loại khác. Một unit không nhất thiết là process. Service thường đại diện cho công việc hoặc daemon; target là một điểm gom các unit và quan hệ cần có để máy đạt một trạng thái.

## Target gom trạng thái, không chạy chương trình

multi-user.target thường gom các dịch vụ cần cho máy nhiều người dùng; graphical.target kéo thêm giao diện đồ họa. Chúng có vai trò gần với runlevel trong các init system cũ, nhưng không phải cùng một số trạng thái cố định.

Ba kiểu quan hệ thường gặp có ý nghĩa khác nhau:

- Wants= yêu cầu systemd đưa unit khác vào transaction, nhưng lỗi của unit được muốn không nhất thiết làm target thất bại.
- Requires= tạo phụ thuộc mạnh hơn; kết quả khi unit phụ thuộc thất bại hoặc dừng còn tùy loại unit và thứ tự đã cấu hình.
- After= chỉ sắp thứ tự nếu cả hai unit đã được đưa vào transaction; riêng nó không tự khởi động unit kia.

Ví dụ, đặt After=network-online.target không tự kéo network-online.target vào. Muốn phụ thuộc và thứ tự, cấu hình Wants=network-online.target cùng After=network-online.target; ngay cả vậy, target online chỉ phản ánh trạng thái mà network manager báo, không chứng minh máy gọi được một endpoint Internet cụ thể.

systemctl get-default cho biết target mặc định khi boot. systemctl list-dependencies graphical.target giúp lần theo nhóm unit được kéo vào. Lệnh systemctl isolate thay đổi trạng thái đang chạy nên không dùng như lệnh chỉ đọc để khám phá target.

## Timer lịch theo đồng hồ và timer theo thời gian đã trôi

Một timer unit kích hoạt một unit khác, thường là service có cùng basename. Chẳng hạn report.timer thường gọi report.service; có thể đổi đích bằng Unit=. Service dạng oneshot phù hợp với một tác vụ chạy xong rồi thoát.

OnCalendar= đặt giờ theo đồng hồ thực, ví dụ mỗi ngày trong tuần lúc 09:00. OnBootSec= và OnUnitActiveSec= đặt thời điểm tương đối với lúc boot hoặc lần kích hoạt trước; chúng không cần biết múi giờ. AccuracySec= tạo cửa sổ thời gian cho systemd gom các lần đánh thức và tiết kiệm điện, nên giờ đặt không phải lúc nào cũng là thời điểm chạy chính xác đến từng giây.

Persistent=true chỉ có tác dụng với timer dùng OnCalendar=. systemd lưu lần service được kích hoạt gần nhất; khi timer khởi động lại, nếu có ít nhất một lịch đã bị bỏ lỡ lúc máy tắt, nó kích hoạt service để bắt kịp. Nhiều lần lỡ không được phát lại thành nhiều instance. Vì job có thể chạy lại sau gián đoạn, thiết kế nó idempotent: chạy lần nữa không làm hỏng hoặc nhân đôi trạng thái.

Nếu service vẫn đang active khi timer tới hạn, timer không tự sinh thêm một instance song song của service đó. Nếu cần xử lý mọi sự kiện bị lỡ đúng một lần, timer đơn thuần không thay thế được hàng đợi hay nhật ký công việc bền vững.

## Ví dụ một tác vụ định kỳ

Giả sử report.service là service oneshot tạo báo cáo, còn report.timer chạy nó vào sáng ngày làm việc. Unit timer có thể chứa các thiết lập chính như sau:

    [Timer]
    OnCalendar=Mon..Fri *-*-* 09:00:00
    Persistent=true
    AccuracySec=1min

    [Install]
    WantedBy=timers.target

Tập tin service vẫn cần được tạo riêng, có User= phù hợp, đường dẫn ExecStart= đúng và thư mục làm việc nếu chương trình cần. Timer không tự thừa hưởng PATH, biến môi trường, thư mục hiện hành hay quyền của terminal đang mở. Đó là lý do lệnh chạy tay được nhưng service chạy theo lịch lại lỗi.

## Cron và systemd timer giải quyết nhu cầu khác nhau

Cron tiện cho một lịch lệnh đơn giản. systemd timer kích hoạt unit nên có thể dùng dependency, giới hạn tài nguyên, sandbox, trạng thái service và nhật ký của systemd. Nhưng timer không tự bảo đảm tác vụ thành công; cần kiểm tra kết quả, mã thoát và lần chạy cuối.

Network-online không nên dùng như phép thử ứng dụng đầu cuối. Nếu tác vụ cần máy chủ cụ thể, service nên retry có giới hạn, timeout rõ và ghi log khi endpoint chưa sẵn sàng.

## Lần theo một timer bị bỏ lỡ

1. systemctl list-timers --all cho biết timer được nạp, lần chạy trước và lần tới.
2. systemctl status report.timer report.service cho biết trạng thái unit và lỗi gần nhất.
3. journalctl -u report.service xem stdout, stderr và thông tin từ service manager.
4. systemd-analyze calendar 'Mon..Fri *-*-* 09:00:00' giúp diễn giải biểu thức lịch.
5. Kiểm tra timezone, thời gian hệ thống, quyền, đường dẫn tuyệt đối, working directory, environment và liệu lần chạy trước còn active hay không.

## Tự kiểm tra

**Target là một process chạy nền?** Không. Nó gom unit và phụ thuộc để biểu diễn một trạng thái.

**After=network-online.target tự khởi động network-online.target?** Không. After chỉ sắp thứ tự; cần thêm quan hệ kéo unit vào transaction nếu cần.

**Persistent=true phát lại từng lần lịch đã bỏ lỡ khi laptop tắt?** Không. Với timer lịch, nó kích hoạt bù một lần nếu có lịch bị lỡ.

**Timer chạy đúng giây ghi trong OnCalendar=?** Không nhất thiết. AccuracySec= và thời điểm hệ thống có thể làm giờ thực tế lệch.

+**Bài suy luận:** Laptop tắt ba ngày và bỏ lỡ ba lịch chạy của một timer có OnCalendar= và Persistent=true. Khi khởi động lại, service chạy bù ba lần liên tiếp không? Nếu lần chạy bù vẫn active khi lịch kế tiếp tới thì sao?

**Lời giải:** Không. Persistent=true yêu cầu một lần kích hoạt bù nếu có lịch bị lỡ; nó không dựng lại từng lần chạy đã bỏ qua. Nếu service vẫn active ở lần tới hạn, timer không tạo thêm instance song song của cùng service. Công việc phải xử lý đủ từng kỳ cần tự lưu hàng đợi hoặc lịch sử sự kiện.

## Đọc tiếp

- [Unit, boot và dependency trên Linux](../systemd-units-and-boot/) đi sâu vào graph unit và thứ tự khởi động.
- [Service, dependency và timer trong systemd](../systemd-service-dependencies-and-timers/) theo dõi lifecycle của service.
- [Môi trường shell và service](../environment-login-shell-profile/) giải thích vì sao PATH trong terminal khác môi trường system service.

## Nguồn tham khảo

- [systemd.timer(5)](https://www.man7.org/linux/man-pages/man5/systemd.timer.5.html), OnCalendar, monotonic timer, Persistent và AccuracySec.
- [systemd.target(5)](https://www.man7.org/linux/man-pages/man5/systemd.target.5.html) và [systemd.unit(5)](https://www.man7.org/linux/man-pages/man5/systemd.unit.5.html), target, Wants, Requires và After.
- [systemd.special(7)](https://www.man7.org/linux/man-pages/man7/systemd.special.7.html), target đặc biệt như timers.target và network-online.target.
- [systemd-analyze(1)](https://www.man7.org/linux/man-pages/man1/systemd-analyze.1.html), kiểm tra biểu thức lịch.
