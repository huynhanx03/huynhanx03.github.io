---
title: "Linux desktop và in ấn: session, D-Bus và print queue"
category: "Operating System"
tags: ["linux", "desktop", "dbus", "printing"]
description: "Nhìn desktop như các dịch vụ user space phối hợp qua session bus, display server và hệ thống in."
updated: 2026-10-29
translationKey: "operating-system/linux-desktop-and-printing"
---

Desktop Linux không phải một chương trình đơn lẻ. Một phiên người dùng có display server/compositor, window manager, shell desktop, daemon nền và ứng dụng. Chúng chạy phần lớn ở user space và giao tiếp qua protocol/service.

## System bus và session bus

D-Bus cung cấp cơ chế gọi method, gửi signal và khám phá service. System bus phục vụ dịch vụ cấp máy với policy; session bus gắn với phiên người dùng và ứng dụng desktop. Có thể có nhiều session bus cho user khác nhau.

Ở mức thấp, D-Bus có thể nối trực tiếp hai process. Cách dùng phổ biến hơn là message bus: nhiều process kết nối tới daemon, daemon định tuyến message tới bên nhận. Message có thể là lời gọi method và reply, hoặc signal một chiều. Bus name định danh service; object path và interface cho biết đối tượng cùng nhóm thao tác mà service cung cấp. Một file service có thể cho bus khởi chạy process theo yêu cầu.

System bus là bus cấp máy, thường được khởi chạy cùng hệ thống. Policy giới hạn ai được kết nối, sở hữu tên service và gọi method. User/session bus dành cho ứng dụng của người dùng. D-Bus specification mô tả bus theo login session; trên nhiều desktop dùng systemd, systemd user manager cung cấp user bus có thể được chia sẻ giữa các session cùng UID. Vì vậy cần kiểm tra cấu hình thực tế thay vì giả định mọi distro có cùng vòng đời bus. Session bus không chỉ dành cho ứng dụng có GUI.

`busctl --system list` và `busctl --user list` cho thấy service đang đăng ký trên từng bus nếu công cụ và bus tương ứng có sẵn. `dbus-monitor --system` và `dbus-monitor --session` giúp quan sát message, nhưng nội dung có thể nhạy cảm. Không thấy message trên bus đang xem không chứng minh sự kiện chưa xảy ra: service có thể dùng IPC khác hoặc không phát signal trên bus đó.

D-Bus không tự bảo đảm service đáng tin hoặc request được cấp quyền. Bus policy và service authorization quyết định ai được gọi gì. Log cần xem theo user/session.

## Theo dấu một lời gọi

Khi ứng dụng gọi service qua D-Bus, tách ba câu hỏi:

1. Ứng dụng kết nối được system bus hay user bus nào?
2. Bus có tìm thấy tên service và kích hoạt process nếu cần không?
3. Service có cho phép caller gọi method đó và có hoàn thành tác vụ thật không?

Bus có thể chuyển lời gọi thành công nhưng service vẫn trả lỗi ở tầng nghiệp vụ. Tương tự, signal chỉ là thông báo đã được phát; nó không thay thế việc kiểm tra trạng thái thiết bị hay tài nguyên. Khi một sự kiện như gắn USB chưa tới ứng dụng, kiểm tra nguồn phát, bus phù hợp, policy và log của service, thay vì chỉ restart desktop.

## Display và ứng dụng

X11 và Wayland là các mô hình/protocol hiển thị khác nhau; compositor/window manager quản lý cửa sổ và kết xuất. Ứng dụng desktop có thể dùng toolkit và API khác nhau. Không nên giả định mọi desktop Linux đều cài cùng thành phần.

Đồ họa có driver kernel cùng thư viện user space; lỗi hiển thị có thể nằm ở driver, compositor, session, permissions hoặc ứng dụng. Chẩn đoán cần biết đang dùng stack nào.

Đọc tiếp [Desktop Linux, display server và session](/vi/notes/operating-system/linux-desktop-sessions-display-server/) để theo dõi X11, Wayland và XKB.

## In ấn và filter pipeline

Hệ thống in nhận job, đưa vào queue, chuyển định dạng qua filter rồi gửi tới printer qua backend phù hợp. CUPS là một stack phổ biến; driverless printing và protocol mạng có thể thay đổi theo thiết bị.

Xem bài [CUPS, queue và driver in](/vi/notes/operating-system/linux-printing-cups-and-queues/) để lần theo filter, định dạng trang, backend và trạng thái job.

Job kẹt có thể do queue, filter, backend, kết nối hoặc thiết bị; restart daemon không luôn xóa job hỏng. Kiểm tra queue/log và thử một file đơn giản giúp phân tách vấn đề.

## Tóm tắt

- Desktop là tập hợp dịch vụ user space, không phải kernel.
- D-Bus hỗ trợ IPC; system/session bus có phạm vi khác nhau.
- Display stack và driver khác giữa distro/desktop.
- In ấn đi qua queue, filter và backend; mỗi lớp có thể gây lỗi.
- Chẩn đoán cần xác định stack và session thực tế.

## Tự kiểm tra

**D-Bus là kernel driver?** Không; nó là cơ chế IPC trong user space cùng daemon/policy.

**Desktop environment có vai trò điều khiển process kernel scheduler?** Không; kernel scheduler vẫn quản lý CPU.

**Restart CUPS chắc chắn sửa mọi lỗi in?** Không; cần xác định job/filter/backend/printer.

## Đọc tiếp

Các bài Linux user space nối với topic **Virtualization & Containers**, nơi ranh giới process được mở rộng bằng namespace và cgroup.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 14, tr. 359–362: D-Bus system/session instance và đường đi print job.
- [D-Bus specification](https://dbus.freedesktop.org/doc/dbus-specification.html) và [dbus-daemon](https://dbus.freedesktop.org/doc/dbus-daemon.1.html).
- [systemd user bus API](https://freedesktop.org/software/systemd/man/latest/sd_bus_default_user.html).
- [CUPS overview](https://openprinting.github.io/cups/doc/overview.html).
