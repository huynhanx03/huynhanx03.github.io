---
title: "UID, group, sudo và xác thực người dùng"
category: "Operating System"
tags: ["linux", "users", "permissions", "pam"]
description: "Chẩn đoán user, group, quyền file và sudo theo từng tầng thay vì thử lệnh đặc quyền một cách mù quáng."
updated: 2026-10-28
translationKey: "operating-system/linux-user-groups-sudo-authentication"
---

Khi một lệnh báo “permission denied”, đừng vội thêm `sudo`. Trước tiên hãy tìm process đang mang UID/GID nào, tên user được tra từ nguồn nào, và thành phần nào từ chối thao tác. `sudo` có thể giúp kiểm tra quyền quản trị, nhưng dùng nó để che nguyên nhân thường tạo lỗi bảo mật hoặc làm file thuộc sở hữu root.

## Bước 1: xác nhận danh tính đã được phân giải

- `id`: UID, primary GID và supplementary groups của shell hiện tại.
- `id ten-user`: credentials/group được hệ thống trả cho account đó.
- `getent passwd ten-user`: account theo NSS, không chỉ file cục bộ.
- `getent group ten-group`: group theo nguồn lookup đã cấu hình.

Tên giống nhau không bảo đảm UID giống nhau giữa các máy. Với shared storage hoặc container, số UID/GID quyết định ownership trên filesystem. Sau khi đổi group membership, đăng xuất rồi đăng nhập lại hoặc tạo process mới; shell và service đã chạy thường vẫn giữ credentials cũ.

## Đổi mật khẩu và login shell

`passwd` đổi mật khẩu của account. Người dùng thông thường đổi mật khẩu của chính mình; quyền quản trị và policy xác thực có thể cho phép đổi cho account khác. Trên Linux, `passwd` dùng PAM, nên yêu cầu về mật khẩu và nơi xác thực có thể phụ thuộc cấu hình của hệ thống. Khóa password credential cũng không nhất thiết vô hiệu hóa mọi cách đăng nhập khác, chẳng hạn khóa công khai SSH.

`chsh` đổi login shell đã khai báo cho account. Trên nhiều hệ thống dùng util-linux, `chsh -l` liệt kê các shell trong `/etc/shells`, và người dùng thường chỉ chọn được shell hợp lệ trong danh sách đó. Tài khoản lấy từ LDAP hoặc một nguồn NSS khác có thể cần công cụ của dịch vụ danh tính thay vì sửa cấu hình cục bộ. Đổi login shell không thay shell của phiên đang chạy; cần đăng nhập phiên mới để thấy cấu hình có hiệu lực.

## Bước 2: lần theo đường dẫn và ACL

`ls -l` chỉ cho một phần bức tranh. Dùng `namei -l /duong/dan/file` để xem từng directory cha và `getfacl /duong/dan/file` để xem ACL. Để mở file qua path, process cần quyền traverse trên mọi directory thành phần; quyền đọc file không có ích nếu directory cha chặn đường đi. Kiểm tra thêm mount option, symlink đích và policy SELinux/AppArmor nếu mode bits có vẻ cho phép nhưng thao tác vẫn thất bại.

`chmod` đổi mode bits, `chown` đổi owner/group, còn `umask` lọc quyền mà chương trình yêu cầu khi tạo file. Quyền tạo file còn phụ thuộc group của directory và setgid bit; đổi `chmod` tùy tiện có thể làm lộ dữ liệu. Sửa đúng owner/group hoặc ACL cụ thể thường an toàn hơn mở rộng quyền cho mọi người.

## Bước 3: hiểu chính xác `sudo`

`sudo` đánh giá policy rồi chạy lệnh với target identity được cho phép, thường là root. `sudo -l` cho biết lệnh user hiện tại được phép chạy. Trên hệ dùng sudoers, `visudo -c` kiểm tra cú pháp; đừng ghi đè policy một cách mù quáng. Cách xác thực, thời hạn credential và log phụ thuộc cấu hình sudo cùng PAM của máy.

Khi chỉ cần một thao tác đặc quyền, chạy đúng lệnh đó thay vì mở shell root tùy tiện. Kiểm tra path, wildcard, biến môi trường và file mà lệnh sẽ đọc; lệnh chạy bằng root có thể tạo file root-owned hoặc ghi nhầm chỗ. Đừng dùng `sudo` để lách một vấn đề NSS, group, ACL hay mount chưa hiểu rõ.

## Bước 4: phân loại lỗi đăng nhập

SSH, `sudo`, console login và desktop manager có thể dùng PAM service khác nhau. Hỏi theo thứ tự: NSS có tìm được account không; account có bị khóa/hết hạn hoặc policy từ chối không; phương thức auth nào đang dùng; session có tạo được không; home directory và shell có dùng được không? Password không phải nguyên nhân duy nhất.

Đọc journal của đúng service bằng `journalctl -u ten.service`; một số máy chuyển log xác thực vào syslog file hoặc logger khác. Nếu NSS phụ thuộc dịch vụ mạng, kiểm tra dịch vụ danh tính và cache của nó. Nếu PAM báo lỗi, đọc toàn stack cùng các file include; một dòng riêng lẻ không đủ để suy ra quyết định cuối.

## Quy trình an toàn khi quyền bị từ chối

1. Ghi lại user, lệnh, path, thời điểm và thông điệp lỗi đầy đủ.
2. Xác nhận credentials của process đang chạy, không chỉ account bạn nghĩ process đang dùng.
3. Lần theo directory cha, ACL và mount.
4. Kiểm tra log và policy service nếu lỗi nằm ở login hoặc thao tác đặc quyền.
5. Chỉ sửa nguyên nhân đã xác nhận; mở terminal khác để kiểm tra quyền trước và sau.
6. Sau khi đổi PAM hoặc sudo config, giữ phiên khôi phục đến khi login mới thành công.

## Tự kiểm tra

**User vừa được thêm vào group nhưng process cũ vẫn thiếu quyền: vì sao?** Credentials của process được thiết lập lúc tạo; cần session/process mới.

**`ls -l` cho thấy file đọc được, vậy đã chắc chắn mở được chưa?** Chưa. Directory cha, ACL, mount và policy bảo mật cũng tham gia.

**Dùng `sudo` có phải cách sửa mọi lỗi permission không?** Không. Nó có thể che lỗi định danh hoặc tạo file với owner sai.

**Sau `chsh`, terminal hiện tại có chuyển sang shell mới không?** Không. `chsh` đổi login shell được khai báo; phiên hiện tại tiếp tục chạy process shell cũ.

## Đọc tiếp

[User, group, permission và PAM trên Linux](../linux-users-permissions-pam/) giải thích mô hình danh tính và luồng login. [Linux logs: the journal, syslog, and log rotation](../linux-journal-logging-rotation/) hướng dẫn tìm log chẩn đoán.

## Tài liệu tham khảo

- [`id(1)`](https://man7.org/linux/man-pages/man1/id.1.html), [`getent(1)`](https://man7.org/linux/man-pages/man1/getent.1.html)
- [`passwd(1)`](https://man7.org/linux/man-pages/man1/passwd.1.html), [`chsh(1)`](https://man7.org/linux/man-pages/man1/chsh.1.html)
- [`namei(1)`](https://man7.org/linux/man-pages/man1/namei.1.html), [`getfacl(1)`](https://man7.org/linux/man-pages/man1/getfacl.1.html)
- [`sudoers(5)`](https://www.sudo.ws/docs/man/sudoers.man/), [`visudo(8)`](https://www.sudo.ws/docs/man/visudo.man/)
- [Linux-PAM System Administrators' Guide](https://github.com/linux-pam/linux-pam/blob/master/doc/sag/Linux-PAM_SAG.xml)
