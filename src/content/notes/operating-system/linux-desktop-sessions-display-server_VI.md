---
title: "Linux desktop session, display server và user services"
category: "Operating System"
tags: ["linux", "desktop", "systemd", "display"]
description: "Phân biệt display manager với desktop session, hiểu X11/Wayland và các user service chạy trong phiên đăng nhập."
updated: 2026-10-29
translationKey: "operating-system/linux-desktop-sessions-display-server"
---

Desktop Linux gồm nhiều lớp. Display manager đưa màn hình đăng nhập; sau xác thực, session manager khởi chạy desktop environment; display server/protocol phối hợp hiển thị cửa sổ và input. Lỗi “màn hình đen” có thể nằm ở bất kỳ lớp nào.

## Session và display protocol

X11 dùng X server trung tâm và client kết nối qua protocol X; Wayland compositor quản lý display/input và client gửi buffer theo giao thức Wayland. Desktop environment như GNOME/KDE còn gồm panel, settings, file manager và dịch vụ khác. Display manager không phải desktop environment.

Trong Wayland, protocol không phải một desktop server duy nhất: compositor của desktop thực hiện vai trò quản lý cửa sổ/kết hợp buffer và cung cấp socket cho client. `WAYLAND_DISPLAY` thường nêu tên socket trong `XDG_RUNTIME_DIR`; `Xwayland` cho phép ứng dụng X11 cũ chạy như client tương thích trong phiên Wayland. Nhiều compositor dùng `libinput` để đọc sự kiện từ thiết bị `/dev/input/event*` rồi chuẩn hóa trước khi gửi tới ứng dụng. Vì vậy, thấy Xwayland chạy không có nghĩa toàn bộ desktop đang dùng Xorg.

Trong X11, biến `DISPLAY` chỉ display mà client kết nối tới, thường có dạng `:0`; nó không chỉ riêng một màn hình vật lý. Một tiến trình GUI cần đúng socket và quyền xác thực của session. Chạy một compositor Wayland lồng bên trong X có thể khiến ứng dụng tự chọn nhầm display, nhất là khi cả `WAYLAND_DISPLAY` lẫn `DISPLAY` còn được kế thừa; khi chẩn đoán, kiểm tra các biến môi trường trong đúng process/session.

## Những thành phần ghép thành desktop

Desktop không có một cấu trúc duy nhất mà mọi distribution phải dùng. Hãy phân biệt các vai trò sau:

| Thành phần | Trách nhiệm |
| --- | --- |
| Kernel và driver | Điều khiển thiết bị đồ họa, input và cấp giao diện để user space dùng chúng. |
| X server hoặc Wayland compositor | Cấp display cho ứng dụng, ghép cửa sổ và đưa input tới đúng client. |
| Window manager | Quyết định cửa sổ được đặt, xếp lớp và trang trí thế nào. Trong X11 thường là client riêng; trên Wayland thường tích hợp trong compositor. |
| Toolkit | Cung cấp widget và kết nối ứng dụng với display stack; GTK và Qt là ví dụ. |
| Desktop environment | Ghép shell desktop, panel, settings, biểu tượng và dịch vụ nền thành trải nghiệm thống nhất. |
| Ứng dụng | Tạo cửa sổ; có thể trao đổi với ứng dụng khác qua IPC như D-Bus. |

Framebuffer là cách hình dung đơn giản về vùng pixel màn hình. Đồ họa hiện đại còn dùng GPU buffer, compositing và hardware plane; không nên suy ra CPU luôn ghi trực tiếp từng pixel vào một vùng RAM duy nhất.

## Xác định đúng session trước khi chẩn đoán

Display manager như GDM hoặc SDDM thường xác thực user và khởi chạy desktop session. Nó không phải desktop environment hay compositor. Có thể khởi chạy X session từ console bằng `startx` hoặc `xinit`, nhưng startup files và tập client có thể khác phiên do display manager tạo. Chạy riêng X server thường chỉ cho màn hình trống vì chưa có window manager hay ứng dụng desktop.

Hãy lấy biến từ chính session đang gặp lỗi:

```sh
printf 'session=%s\n' "$XDG_SESSION_TYPE"
printf 'wayland=%s\n' "$WAYLAND_DISPLAY"
printf 'x11=%s\n' "$DISPLAY"
printf 'runtime=%s\n' "$XDG_RUNTIME_DIR"
loginctl session-status
```

`XDG_SESSION_TYPE` thường là `x11` hoặc `wayland` nếu login stack đặt biến này. Đây là tín hiệu, không bảo đảm mọi ứng dụng cùng dùng protocol. SSH headless session không tự có display. Đặt `DISPLAY=:0` bằng tay cũng chưa đủ: display phải đang chạy, socket truy cập được và process cần đúng thông tin xác thực.

Trong X11, `DISPLAY` thường có dạng `:0` hoặc `hostname:display.screen`. Một display có thể gồm nhiều màn hình vật lý. Trong Wayland, `WAYLAND_DISPLAY` thường là tên socket trong `XDG_RUNTIME_DIR`, nhưng có thể là đường dẫn tuyệt đối; đừng nối thư mục thêm nếu biến đã là đường dẫn tuyệt đối.

## Input và lớp tương thích Xwayland

`libinput` là thư viện phổ biến để đọc và chuẩn hóa input device. Nó không phải display server, và Wayland protocol không bắt buộc compositor phải dùng thư viện cụ thể này. Nếu đã cài libinput, có thể xem thiết bị và sự kiện:

```sh
sudo libinput list-devices
sudo libinput debug-events
```

`debug-events` có thể hiện phím vừa gõ. Chỉ quan sát trong session mình kiểm soát và dừng ngay sau khi kiểm tra. Quyền đọc input device thường bị giới hạn vì nó có thể tiết lộ nội dung người dùng nhập.

Ứng dụng X11 vẫn có thể chạy trong Wayland qua Xwayland: một X server tương thích chạy như client Wayland. Ứng dụng hỗ trợ Wayland nối trực tiếp compositor; ứng dụng chỉ biết X11 đi qua lớp này. Vì vậy, process Xwayland đang chạy không chứng minh cả desktop dùng phiên Xorg. Chạy compositor lồng trong một session khác cũng có thể làm ứng dụng chọn nhầm display nếu các biến và socket bị kế thừa lẫn nhau.

## Quan sát X11 bằng công cụ nhỏ

Các lệnh sau chỉ áp dụng cho X11, không điều khiển trực tiếp mọi session Wayland:

| Lệnh | Dùng để |
| --- | --- |
| `xwininfo` | Chọn cửa sổ và xem ID, kích thước, vị trí. |
| `xlsclients -l` | Liệt kê X client đang kết nối. |
| `xev` | Quan sát event chuột, bàn phím hoặc focus của cửa sổ thử. |
| `xinput --list` | Xem thiết bị input mà X server nhận biết. |
| `xinput --list-props ID` | Xem property thiết bị; một số property có thể thay đổi. |
| `setxkbmap`, `xmodmap` | Kiểm tra hoặc thay đổi cấu hình bàn phím X11. |
| `xset q` | Xem một số trạng thái screensaver và DPMS. |

`xev` có thể in phím vừa gõ, còn `xinput` có thể đổi trạng thái thiết bị. Dùng cửa sổ thử riêng và không chia sẻ output nhạy cảm. Nếu remap phím không có hiệu lực, desktop settings hoặc lớp XKB khác có thể đang ghi đè. Hãy xác định lớp thật sự sở hữu setting thay vì chạy nhiều công cụ cùng lúc.

### XKB biến lựa chọn layout thành keymap thế nào?

Trong X11, XKB mô tả cách server hiểu một phím và trạng thái modifier. Người dùng thường chọn model, layout, variant và options; rules kết hợp các lựa chọn đó thành một keymap hoàn chỉnh.

| Thành phần | Vai trò trong đường ánh xạ |
| --- | --- |
| Keycodes | Đặt tên cho mã phím mà thiết bị gửi tới display stack. |
| Symbols | Ánh xạ keycode sang ký hiệu như `a`, `A` hoặc `Caps_Lock`. |
| Types | Quy định modifier đang bật làm phím chọn ký hiệu ở mức nào. |
| Compatibility | Mô tả hành động của modifier và một số phím đặc biệt. |

Ví dụ, remap Caps Lock thành Control không đổi phím vật lý; nó thay đổi quy tắc trong keymap. XKB cho phép ghép thêm một phần định nghĩa vào layout có sẵn và cấu hình riêng từng keyboard mà X server nhận biết. `xkbcomp` biên dịch các phần thành keymap; `setxkbmap` gửi lựa chọn layout tới X server để áp dụng. Đây là ranh giới ở display stack, không phải cấu hình phím của Linux console.

Trên Wayland, compositor thường dùng `libxkbcommon` để đọc và xử lý keymap, nhưng nó quản lý input thay cho một X server. Vì thế `setxkbmap` và `xkbcomp` không phải cách đổi layout cho một session Wayland native; hãy dùng phần cài đặt của desktop hoặc cách cấu hình mà compositor hỗ trợ. Bước nào được chạy và cách lưu lựa chọn phụ thuộc môi trường.

**Tự kiểm tra:** Nếu cùng một bàn phím gõ đúng trong terminal nhưng sai trong một ứng dụng X11 từ xa, hãy kiểm tra display/server và keymap đang áp dụng; sửa keymap của console sẽ không nhất thiết thay đổi X11.

## Đồ họa từ xa và ranh giới bảo mật

X11 từng cho phép client ở máy khác kết nối trực tiếp tới X server. Nhiều distribution tắt TCP listener mặc định vì giao thức X11 truyền thống không tự mã hóa; client được cấp quyền có thể quan sát hoặc điều khiển nhiều phần của session. Không mở truy cập bằng `xhost +`.

SSH X forwarding tạo đường hầm được mã hóa, nhưng ứng dụng từ xa vẫn nhận quyền tương tác với display tương ứng. Chỉ cấp quyền cho máy và tài khoản đáng tin. Wayland không có cùng mô hình client TCP trực tiếp; remote desktop thường phụ thuộc compositor, portal và giao thức như RDP, nên cần theo tài liệu desktop đang chạy.

## User systemd và environment

systemd có user manager cho mỗi user, quản lý service trong session hoặc linger mode. Các ứng dụng desktop có thể cần D-Bus session, `XDG_RUNTIME_DIR`, display socket và environment do session set. Chạy service bằng system manager nhưng thiếu environment desktop có thể khiến app không mở UI.

## Chẩn đoán

Phân biệt lỗi login, tạo session, compositor/GPU, display server và ứng dụng. Kiểm tra journal user/session, `systemctl --user --failed`, driver GPU và quyền socket. SSH headless session không nhất thiết có cùng display environment.

## Tự kiểm tra

**Display manager và compositor là một?** Không.

**Wayland là desktop environment?** Không; đó là protocol/display architecture.

**Service system-wide tự có display socket user?** Không.

**Thấy Xwayland nghĩa là session đang dùng Xorg?** Không. Xwayland phục vụ ứng dụng X11 trong phiên Wayland.

**Đặt `DISPLAY=:0` có đủ để service mở cửa sổ?** Không. Còn cần session tồn tại, quyền xác thực và socket phù hợp.

## Đọc tiếp

Print service cũng là một hệ thống userspace độc lập, nhận job từ ứng dụng và chuyển qua queue tới thiết bị.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 14, tr. 347–359: thành phần desktop, X11, Wayland, input và công cụ quan sát.
- [Wayland protocol documentation](https://wayland.freedesktop.org/docs/html/) và [Wayland architecture](https://wayland.freedesktop.org/architecture.html).
- [X.Org: X Window System concepts](https://www.x.org/guide/concepts/) và [X Window System protocol](https://www.x.org/releases/current/doc/xproto/x11protocol.pdf).
- [X.Org keyboard guide](https://www.x.org/guide/hutterer-kbd/), [libxkbcommon: Introduction to XKB](https://xkbcommon.org/doc/current/xkb-intro.html), và [libxkbcommon custom configuration](https://xkbcommon.org/doc/current/custom-configuration.html).
- [libinput documentation](https://wayland.freedesktop.org/libinput/doc/latest/).
- [systemd-logind](https://www.freedesktop.org/software/systemd/man/latest/systemd-logind.service.html): session, seat và user manager.
