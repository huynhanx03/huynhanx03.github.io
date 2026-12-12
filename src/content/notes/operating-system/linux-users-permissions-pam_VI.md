---
title: "User, group, permission và PAM trên Linux"
category: "Operating System"
tags: ["linux", "permissions", "authentication", "pam"]
description: "Theo dõi danh tính từ username tới credentials của process; phân biệt NSS, PAM, xác thực và quyền truy cập."
updated: 2026-10-28
translationKey: "operating-system/linux-users-permissions-pam"
---

Khi chương trình mở file, gửi signal hoặc bind một cổng, kernel kiểm tra credentials số gắn với process và policy của tài nguyên. Username, cơ sở dữ liệu account, cơ chế đăng nhập và quyền file là các tầng có liên quan nhưng không phải cùng một việc.

## Từ username tới quyết định của kernel

Một lần đăng nhập tương tác thường đi qua nhiều bước: terminal hoặc login manager gọi chương trình đăng nhập; chương trình dùng PAM cho các bước được cấu hình; thư viện hệ thống tra account/group qua NSS; sau khi được phép, tiến trình thiết lập UID, GID, group bổ sung, home directory và môi trường rồi chạy shell hoặc ứng dụng. SSH, desktop login và sudo có luồng riêng, nên thứ tự và PAM service có thể khác nhau.

Trên console văn bản, systemd có thể khởi chạy một `getty` cho TTY để hiện prompt; chương trình login tiếp nhận thông tin đăng nhập rồi tạo session. Console serial và container có thể được cấp getty theo cách riêng. SSH daemon và display manager đảm nhiệm giao diện đăng nhập khác, nhưng vẫn có thể gọi cùng những tầng account và PAM.

Hãy tách ba câu hỏi:

1. **Identification:** người dùng khai báo danh tính nào, chẳng hạn username?
2. **Authentication:** cơ chế nào chứng minh người đó có thể dùng danh tính ấy, chẳng hạn password, SSH key hoặc token?
3. **Authorization:** danh tính đã được xác minh có được phép làm thao tác này không?

NSS tìm account/group; nó không chứng minh người đăng nhập sở hữu account. PAM cung cấp giao diện để ứng dụng hỏi module về authentication, account, password và session. Sau cùng, kernel và ứng dụng thực thi quyền theo credentials và policy của chúng. Thành công ở một tầng không tự cấp quyền ở tầng kế tiếp.

## Kernel nhận UID/GID, không nhận username

Username là nhãn tiện đọc; kernel làm phần lớn kiểm tra với UID/GID số. Process giữ real và effective UID/GID, saved IDs cùng danh sách supplementary groups. Effective credentials thường tham gia quyết định truy cập; real ID biểu thị danh tính gọi process trong nhiều thao tác; saved ID cho phép một số chương trình chuyển đổi đặc quyền rồi quay lại theo quy tắc kernel. Không nên suy ra toàn bộ quyền process từ tên account hoặc một cột ps.

File có owner UID, group GID và mode bits cho owner/group/others. ACL có thể mở rộng quyền ngoài mode bits. Quyền execute trên directory thường cho phép traverse/search; để mở file qua path, process còn cần traverse các directory cha. Capability, user namespace và Linux Security Module như SELinux/AppArmor cũng có thể ảnh hưởng kết quả; UID 0 không giải thích một mình mọi trường hợp.

UID 0 có vai trò đặc biệt trong kernel; root là tên userspace thường được gán cho UID đó. Tài khoản dịch vụ có UID riêng để giới hạn thiệt hại nếu service bị xâm nhập. Dải UID, shell không cho login và home directory phụ thuộc công cụ cùng bản phân phối.

## Account file chứa những gì?

`/etc/passwd` có bảy trường phân cách bằng dấu `:`: username, marker/placeholder mật khẩu, UID, primary GID, thông tin mô tả, home directory và login shell. Trên hệ shadow-password, `x` thường báo thông tin password được lưu trong `/etc/shadow`; nó không phải password.

`/etc/shadow` có chín trường phân cách bằng dấu `:`: login name, password verifier, ngày đổi password gần nhất, tuổi tối thiểu/tối đa, số ngày cảnh báo, thời gian bất hoạt, ngày account hết hạn và trường dự trữ. Chuỗi lưu không phải password gốc được mã hóa để giải mã; hệ thống kiểm tra password nhập vào bằng cơ chế băm phù hợp. Marker khóa phụ thuộc công cụ. Khóa password không nhất thiết vô hiệu mọi cách login, vì account có thể còn dùng SSH key hoặc cơ chế khác. Account hết hạn cũng khác password hết hạn.

`/etc/group` có bốn trường: tên group, password marker, GID và danh sách thành viên phân cách bằng dấu phẩy. User cũng có primary group, còn nhóm bổ sung có thể được tra từ nguồn NSS khác. Process đang chạy giữ group credentials được cấp lúc khởi tạo, nên thay membership thường cần session/process mới mới có hiệu lực.

Dùng công cụ quản lý account của hệ thống như `useradd`, `usermod`, `groupadd`, `passwd` và `chage` để giữ các bản ghi liên quan nhất quán. Sửa tay có thể để lại UID trùng, group thiếu hoặc trạng thái password không đồng bộ.

## NSS: tên được tra từ nguồn nào?

Name Service Switch đọc `/etc/nsswitch.conf` để biết thư viện hệ thống nên hỏi nguồn nào cho `passwd`, `group`, `hosts` và các database khác. Nguồn có thể là file cục bộ, LDAP, NIS, systemd user/group records hoặc dịch vụ được cài thêm; thứ tự và rule như “không tìm thấy thì thử tiếp” ảnh hưởng kết quả.

`getent passwd ten-user` và `getent group ten-group` hỏi theo đường NSS của máy. Chúng hữu ích hơn việc chỉ đọc `/etc/passwd`, nhưng không xác minh password. Cùng username ở hai máy có thể ánh xạ tới UID khác nhau; ngược lại, hai tên ánh xạ cùng UID có thể làm ownership hiển thị bất ngờ. Dịch vụ danh tính chậm hoặc không truy cập được cũng có thể làm login và tra cứu bị treo hoặc trả kết quả khác lúc cache còn hiệu lực.

## PAM: ứng dụng gọi một chuỗi module

PAM cho phép ứng dụng dùng chung giao diện trong khi administrator chọn module và policy. Ứng dụng thường chọn stack theo tên service, vì vậy SSH và `sudo` có thể dùng file PAM khác nhau. Không phải mọi đường login đều nhất thiết dùng PAM.

Mỗi dòng stack chỉ định loại việc, control rule, module và tham số:

- `auth`: kiểm tra thông tin xác thực hoặc hoàn tất bước xác thực.
- `account`: kiểm tra account có được phép truy cập lúc này không, ví dụ trạng thái hoặc giới hạn.
- `password`: cập nhật credential.
- `session`: chuẩn bị và dọn dẹp phiên khi ứng dụng mở/đóng session.

Trong các control ngắn thường gặp, `required` ghi nhận thất bại nhưng vẫn chạy các rule sau rồi mới trả thất bại; `requisite` dừng ngay khi thất bại; `sufficient` có thể kết thúc thành công sớm nếu trước đó không có lỗi `required`; `optional` thường không quyết định kết quả nếu không có rule quan trọng khác. Control syntax nâng cao có thể rẽ nhánh theo kết quả module. File có thể include hoặc substack file khác, nên phải đọc toàn bộ đường đi trước khi sửa một dòng.

### Lần theo một stack cụ thể: ví dụ `chsh`

Một cấu hình minh họa trong *How Linux Works* xác thực yêu cầu đổi login shell theo thứ tự sau:

```text
auth sufficient pam_rootok.so
auth requisite  pam_shells.so
auth sufficient pam_unix.so
auth required   pam_deny.so
```

Đây là ví dụ để đọc luồng điều khiển, không phải cấu hình mặc định của mọi bản phân phối. Diễn tiến của riêng pha `auth`:

1. Nếu `pam_rootok` xác nhận real UID của người gọi là 0, control `sufficient` cho phép kết thúc pha xác thực thành công ngay. Module này kiểm tra danh tính đặc quyền theo quy tắc của nó; không có nghĩa user thường đã nhập đúng mật khẩu.
2. Nếu không phải root, `pam_shells` kiểm tra login shell hiện tại có nằm trong `/etc/shells` không. `requisite` khiến stack dừng ngay nếu điều kiện này thất bại.
3. Nếu shell hợp lệ, `pam_unix` kiểm tra password. Thành công với control `sufficient` có thể kết thúc pha `auth`; thất bại thì cho stack đi tiếp.
4. `pam_deny` luôn trả thất bại. Vì nó là `required`, thất bại cuối cùng được ghi nhận và pha `auth` kết thúc thất bại.

Pha `auth` chỉ là một phần của request PAM. Ứng dụng còn có thể gọi pha `account`, `password` hoặc `session`; ví dụ đổi shell còn phải cập nhật account và tuân thủ policy của chính `chsh`. Vì vậy không thể nhìn sơ đồ `auth` rồi kết luận toàn bộ quy trình đã hoàn tất.

PAM không phải một danh sách password và không thay thế authorization của kernel. Một module đặt sai có thể cho qua policy hoặc khóa mọi người khỏi dịch vụ. File dưới `/etc/pam.d` cũng có thể do công cụ bản phân phối sinh ra. Đọc chú thích và quy trình cập nhật; giữ một phiên quản trị hoặc console khôi phục trước khi thay đổi.

## Lần theo lỗi đăng nhập

1. **Account có được tìm thấy không?** Dùng `getent passwd ten-user` và `id ten-user`; xác định nguồn NSS.
2. **Account có đủ điều kiện không?** Kiểm tra trạng thái khóa/hết hạn bằng công cụ quản trị, login shell, home directory và policy service.
3. **Phương thức xác thực nào đang dùng?** Password, SSH key, khóa phần cứng hoặc service khác có thể đi theo nhánh khác.
4. **Stack nào được gọi?** Xác định ứng dụng và PAM service file; lần theo mọi include/substack.
5. **Session có được tạo chưa?** Nếu authentication thành công nhưng shell không chạy, kiểm tra log session, home directory, shell và group setup.
6. **Kernel có cho phép thao tác tiếp theo không?** Kiểm tra UID/GID thực tế, mode bits, ACL, quyền traverse, mount option và policy MAC.

Log có thể nằm trong journal, file syslog hoặc log riêng. Xác nhận cấu hình hiện tại thay vì giả định máy nào cũng có `auth.log`.

## Ghi nhớ

- NSS ánh xạ tên sang dữ liệu account/group; PAM xử lý các bước login mà ứng dụng yêu cầu.
- Kernel chủ yếu kiểm tra UID/GID và credentials số của process.
- Authentication thành công không đồng nghĩa user có quyền root hay đọc mọi file.
- Process mới thường nhận group membership vừa cập nhật; process cũ giữ credentials hiện có.
- PAM stack là luồng điều khiển có thứ tự; một dòng không thể tách khỏi include và rule xung quanh.

## Tự kiểm tra

**`getent passwd alice` có chứng minh password hợp lệ không?** Không. Nó cho biết NSS tra account ra sao.

**Thêm user vào group có đổi credentials của process đang chạy không?** Không tự động; process thường giữ group list lúc được tạo.

**PAM authentication thành công có nghĩa kernel cho đọc mọi file không?** Không. Còn phụ thuộc credentials và policy được kiểm tra tại lúc thao tác.

**Trong ví dụ `chsh`, nếu `pam_unix` từ chối password thì vì sao `pam_deny` vẫn chạy và kết quả cuối là thất bại?** `sufficient` không kết thúc thành công khi module thất bại; stack tiếp tục. `pam_deny` luôn từ chối, còn `required` giữ lại lỗi đó đến cuối pha `auth`.

## Đọc tiếp

[UID, group, sudo và xác thực người dùng](../linux-user-groups-sudo-authentication/) hướng dẫn chẩn đoán quyền. Phần UID, mode bits, ACL và quyền traverse ở trên nối danh tính process với phép kiểm tra filesystem.

## Tài liệu tham khảo

- [`passwd(5)`](https://man7.org/linux/man-pages/man5/passwd.5.html), [`shadow(5)`](https://man7.org/linux/man-pages/man5/shadow.5.html), [`group(5)`](https://man7.org/linux/man-pages/man5/group.5.html)
- [`nsswitch.conf(5)`](https://man7.org/linux/man-pages/man5/nsswitch.conf.5.html)
- [Linux-PAM System Administrators' Guide](https://github.com/linux-pam/linux-pam/blob/master/doc/sag/Linux-PAM_SAG.xml)
- [`pam.d(5)` syntax](https://github.com/linux-pam/linux-pam/blob/master/doc/man/pam.conf-syntax.xml)
- [`pam_rootok(8)`](https://man7.org/linux/man-pages/man8/pam_rootok.8.html), [`pam_shells(8)`](https://man7.org/linux/man-pages/man8/pam_shells.8.html), [`pam_unix(8)`](https://man7.org/linux/man-pages/man8/pam_unix.8.html), [`pam_deny(8)`](https://man7.org/linux/man-pages/man8/pam_deny.8.html)
- [systemd getty generator](https://www.freedesktop.org/software/systemd/man/latest/systemd-getty-generator.html)
