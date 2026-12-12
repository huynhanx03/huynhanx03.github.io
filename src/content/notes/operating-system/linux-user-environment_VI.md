---
title: "Environment của process, danh tính user và umask"
category: "Operating System"
tags: ["linux", "environment", "process", "permissions"]
description: "Tách biến môi trường, identity của process và quyền file để tìm ra vì sao chương trình chạy khác nhau giữa terminal và service."
updated: 2026-10-28
translationKey: "operating-system/linux-user-environment"
---

Khi một chương trình chạy được trong terminal nhưng thất bại dưới service, có thể nó đang nhận **một environment khác**, **một danh tính khác**, hoặc **quyền truy cập khác**. Ba thứ này cùng ảnh hưởng chương trình nhưng cần kiểm tra riêng.

## Environment đi từ process cha sang process con

Environment là tập cặp tên–giá trị mà process nhận khi được tạo. Một shell có thể giữ biến nội bộ chưa export; khi chạy chương trình con, chỉ biến được đưa vào environment mới được truyền tiếp. Process con nhận một tập giá trị riêng. Nếu nó đổi `PATH`, thay đổi đó không quay ngược về shell cha hay sửa các process đang chạy.

```sh
APP_MODE=dev
sh -c 'printf "%s\n" "${APP_MODE-unset}"'   # unset
export APP_MODE
sh -c 'printf "%s\n" "$APP_MODE"'          # dev
```

Một số biến phổ biến:

| Biến | Vai trò thường gặp |
| --- | --- |
| `PATH` | Danh sách thư mục chương trình dùng để tìm executable theo tên |
| `HOME` | Thư mục home mà chương trình có thể dùng để tìm cấu hình và dữ liệu user |
| `LANG`, `LC_*` | Locale: ngôn ngữ, định dạng số/ngày và quy tắc ký tự |
| `TMPDIR` | Thư mục tạm mà một số chương trình chọn để ghi file tạm |
| `EDITOR`, `VISUAL`, `PAGER` | Lựa chọn giao diện mà một số công cụ đọc nếu được đặt |

Không phải chương trình nào cũng đọc mọi biến. Environment là một giao diện cấu hình có chủ đích, không phải nơi tự động áp dụng mọi thiết lập hệ thống.

## Identity quyết định chương trình được phép làm gì

Mỗi process có UID, GID và có thể có nhiều supplementary groups. Những ID này được kernel dùng khi kiểm tra quyền file và một số thao tác hệ thống. Tên tài khoản là cách đọc dễ nhớ; permission check chủ yếu dựa vào ID số và ACL.

```sh
id
getent passwd "$USER"
```

`id` cho thấy user và group mà lệnh hiện tại đang dùng; `getent` tra thông tin account qua nguồn mà hệ thống cấu hình. Thêm user vào group không đổi credentials của shell và process đang mở. Hãy mở phiên mới hoặc khởi chạy process mới trong môi trường có group membership được cập nhật.

Hai chương trình cùng tên user nhưng chạy từ hai phiên khác nhau vẫn có thể khác group, environment, working directory hoặc namespace. Để hiểu lỗi quyền, lần theo identity thực tế của process rồi kiểm tra quyền trên từng thư mục trong đường dẫn, ACL, mount và chính sách của service.

## Service không tự đọc profile của terminal

systemd service không mặc định khởi chạy như shell login của user. `ExecStart=` thường chạy executable được chỉ định; shell profile chỉ chạy nếu service gọi shell một cách tường minh. Vì vậy, đừng trông chờ `.bashrc` đưa `PATH` hoặc biến ứng dụng vào service.

Khai báo những gì service cần trong chính unit hoặc drop-in: `User=`, `Group=`, `WorkingDirectory=`, `Environment=` hay `EnvironmentFile=`. Dùng đường dẫn executable rõ ràng, và chỉ thêm biến thật sự cần. Tên service khác với user service; unit user cũng có environment riêng.

```sh
systemctl cat example.service
systemctl show example.service --property=User,Group,WorkingDirectory,Environment
systemctl status example.service
```

Các giá trị `Environment=` có thể chứa thông tin nhạy cảm; đừng sao chép output thẳng vào ticket hoặc chat công khai. Kiểm tra log service và file unit hiệu lực, không chỉ environment của terminal đang dùng để gõ lệnh.

## `umask` giới hạn quyền file mới

`umask` là mask loại bỏ bit quyền khỏi mode chương trình yêu cầu khi tạo file hoặc thư mục. Nó không phải mode cuối cùng, không cấp thêm quyền và không sửa file cũ. Bỏ qua default ACL:

| Mode được yêu cầu | `umask 022` | `umask 077` |
| --- | --- | --- |
| File `0666` | `0644` | `0600` |
| Directory `0777` | `0755` | `0700` |

Tính theo bit: `mode cuối = mode yêu cầu & ~umask`. Chương trình có thể yêu cầu mode chặt hơn hoặc gọi `chmod` sau khi tạo. Default ACL của thư mục cũng có thể khiến kết quả khác phép tính đơn giản này. Một daemon chạy bằng user khác thường không đọc được file tạo dưới `umask 077`; hãy thiết kế group hoặc ACL chia sẻ rõ ràng thay vì mở quyền toàn bộ.

## Environment không phải két giữ secret

Biến môi trường tiện để truyền cấu hình cho child process, nhưng không nên coi là secret store. Giá trị có thể xuất hiện trong log, crash dump hoặc giao diện kiểm tra process tùy hệ thống và quyền người xem. Tránh `printenv` toàn bộ khi chẩn đoán có thể thu thập token hoặc mật khẩu; chỉ in đúng biến cần kiểm tra. Với secret production, dùng cơ chế quản lý secret phù hợp với nền tảng và giới hạn người/tiến trình có thể đọc.

## Một quy trình tìm lỗi khác biệt môi trường

Khi lệnh chạy ở terminal nhưng service lỗi, đi theo các bước sau:

1. Xác định executable và đối số thật mà service khởi chạy; không giả định alias hoặc function được sử dụng.
2. Kiểm tra `User=`, `Group=`, supplementary groups và quyền trên file/thư mục.
3. So sánh `PATH`, `HOME`, locale, `WorkingDirectory=` và biến ứng dụng cần.
4. Xác nhận thư mục dữ liệu, mount, ACL và `umask` phù hợp với identity của service.
5. Đọc log service và môi trường hiệu lực; không dùng cấu hình profile tương tác như cách sửa mặc định.

`pwd`, `id`, `printf '%s\n' "$PATH"`, `command -v executable` và `systemctl show` giúp kiểm tra từng phần. `command -v` mô tả cách shell hiện tại phân giải lệnh; với service, cần xem executable trong unit vì service có thể không gọi shell.

## Tự kiểm tra

**Process con export biến mới rồi thoát; shell cha thấy giá trị đó không?** Không. Environment truyền xuống khi tạo process, không có kênh tự động truyền ngược.

**Service chạy dưới cùng username với terminal thì chắc chắn có cùng quyền?** Không. Group, environment, thư mục làm việc và cấu hình chạy vẫn có thể khác.

**`umask 077` tạo file mode `077`?** Không. Nó loại quyền khỏi mode mà chương trình yêu cầu.

**`PATH` xuất hiện trong terminal nghĩa service cũng thấy?** Không. Service cần nhận giá trị trong môi trường của chính nó.

## Đọc tiếp

- [Environment, login shell và file khởi tạo](/vi/notes/operating-system/environment-login-shell-profile/): Bash startup và cách environment được truyền qua process.
- [Thiết kế shell startup và dotfiles dễ bảo trì](/vi/notes/operating-system/linux-shell-startup-and-dotfiles/): PATH, prompt, umask và mặc định cho user mới.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 13, tr. 335–345: environment người dùng, `PATH`, `umask` và phạm vi cấu hình theo user.
- [`environ(7)`](https://man7.org/linux/man-pages/man7/environ.7.html), [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html), [`umask(2)`](https://man7.org/linux/man-pages/man2/umask.2.html).
- [systemd `systemd.exec`](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html): environment và working directory của process do unit khởi chạy.
