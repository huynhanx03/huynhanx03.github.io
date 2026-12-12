---
title: "Environment, login shell và file khởi tạo"
category: "Operating System"
tags: ["linux", "shell", "environment"]
description: "Biết process nhận environment từ đâu, PATH hoạt động thế nào và vì sao terminal tương tác khác service."
updated: 2026-10-28
translationKey: "operating-system/environment-login-shell-profile"
---

Environment là tập cặp tên–giá trị được process kế thừa khi tạo process con. Nó truyền cấu hình như `PATH`, `HOME`, locale và proxy, nhưng mỗi process nhận một bản môi trường riêng; đổi trong shell hiện tại không tự sửa môi trường của process đã chạy.

## `PATH` và tìm chương trình

Khi gọi lệnh không có dấu `/`, shell tìm executable trong các thư mục của `PATH` theo thứ tự. `command -v tool` cho biết shell sẽ chọn gì; `which` có thể là chương trình riêng và không phải lúc nào cũng phản ánh alias/function. Thêm thư mục không tin cậy vào đầu `PATH` có thể khiến binary giả được chạy trước.

`export NAME=value` đưa biến vào environment của lệnh con. Gán `NAME=value command` chỉ áp dụng cho process được gọi. `env` xem hoặc dựng environment; `env -i` khởi chạy với môi trường sạch để tái hiện lỗi phụ thuộc biến ẩn.

## Login, interactive và noninteractive

Shell login có thể đọc file profile; shell tương tác đọc file cấu hình tương tác; chi tiết tên và thứ tự phụ thuộc shell. Bash thường phân biệt `.bash_profile`/`.profile` với `.bashrc`. Một terminal emulator, SSH login, cron job và systemd service có thể khởi chạy shell theo cách khác nhau.

Vì thế, lệnh chạy trong terminal nhưng thất bại khi là service thường liên quan `PATH`, `HOME`, quyền, working directory, locale hoặc thiếu TTY. Unit nên khai báo rõ `Environment=`, `EnvironmentFile=`, `WorkingDirectory=` và đường dẫn executable khi cần.

## Theo dõi một biến qua cha, con và lần chạy sau

Giả sử đang ở Bash thông thường, không có startup hook tự thay `APP_MODE`. Ví dụ chỉ dùng biến minh họa này, không sửa cấu hình máy:

```bash
unset APP_MODE
APP_MODE=dev
sh -c 'printf "<%s>\n" "${APP_MODE-unset}"'  # <unset>
export APP_MODE
sh -c 'APP_MODE=child; printf "<%s>\n" "$APP_MODE"'  # <child>
printf '<%s>\n' "$APP_MODE"  # <dev>
APP_MODE=once sh -c 'printf "<%s>\n" "$APP_MODE"'  # <once>
printf '<%s>\n' "$APP_MODE"  # <dev>
```

Lần đầu, `APP_MODE` chỉ là biến shell nên không nằm trong environment đưa cho `sh`. `export` đánh dấu nó để các lệnh được thực thi sau nhận giá trị hiện tại. Shell con đổi bản của nó thành `child`; cha vẫn giữ `dev`. Phép gán trước command ngoài `sh` tạo giá trị `once` cho lần gọi ấy, rồi cha tiếp tục với `dev`. Đây là kết quả dự kiến theo quy tắc, không phải transcript đã chạy.

`export` không gửi cập nhật đến process đã chạy, cũng không tạo kênh truyền ngược. Nếu muốn child thay cấu hình của cha, cần một giao thức rõ ràng hoặc source code trong cha. `. ./settings.sh` chạy nội dung file ngay trong shell hiện tại, nên có thể đổi cả biến lẫn directory; đó là thực thi code, không phải chỉ đọc dữ liệu an toàn. Function và alias cũng thuộc state shell; không mặc định rằng mọi command chạy từ child sẽ có chúng.

## Bash chọn file nào khi bắt đầu?

Login và interactive là hai thuộc tính riêng: một shell có thể thuộc cả hai, một trong hai hoặc không thuộc cái nào. Bảng này mô tả Bash được gọi bằng tên `bash` trong chế độ thông thường, không có option tắt startup hoặc trường hợp đặc biệt về đặc quyền:

| Cách gọi | File được đọc |
| --- | --- |
| Interactive login, hoặc noninteractive với `--login` | `/etc/profile`, rồi file đầu tiên tồn tại và đọc được trong `~/.bash_profile`, `~/.bash_login`, `~/.profile` |
| Interactive không login | `~/.bashrc` |
| Noninteractive thông thường, chẳng hạn `bash script` | File mà `BASH_ENV` chỉ tới nếu biến này được đặt |

Bash không tự đọc cả ba profile của user. Nếu bạn tạo `.bash_profile` trong khi trước đó chỉ có `.profile`, các thiết lập cũ có thể biến mất ở lần login sau vì file mới được chọn trước. `.bashrc` được đọc bởi login shell khi profile chủ động source nó, không phải vì mọi login shell tự đọc `.bashrc`. Một số distribution thêm `/etc/bash.bashrc` hoặc source `/etc/profile.d/`; kiểm tra file của máy thay vì xem đó là quy tắc phổ quát của Bash.

Có ngoại lệ cần biết khi debug: Bash noninteractive được remote shell daemon gọi có thể đọc `.bashrc`; Bash được gọi bằng tên `sh` có quy tắc khác. Vì thế, “không tương tác thì không bao giờ đọc rc” cũng quá mạnh. [GNU Bash: startup files](https://www.gnu.org/software/bash/manual/html_node/Bash-Startup-Files) quy định những nhánh này; bài đối chiếu manual ngày 2026-10-27.

Trong Bash, `case $- in *i*) ... ;; esac` xác định interactive; `shopt -q login_shell` kiểm tra login. `$0` bắt đầu bằng `-` là dấu hiệu của một cách khởi chạy login truyền thống, nhưng `bash --login` không buộc `$0` phải có dấu đó. Có TTY cũng chưa đủ để suy ra toàn bộ loại shell và startup file.

## Một thay đổi profile làm mất command ra sao?

Giả sử `.profile` hiện có `export PATH="$HOME/.local/bin:$PATH"`; thư mục đó chứa `report-tool`. Sau đó bạn tạo `.bash_profile` chỉ có lời chào. Login Bash chọn file mới, nên chưa thêm `.local/bin`. Terminal đang mở vẫn chạy được tool vì giữ environment cũ, trong khi login mới báo không tìm thấy. Hai lần chạy đang bắt đầu từ hai state khác nhau.

Một cấu hình có chủ ý có thể để `.bash_profile` source `.profile` rồi source `.bashrc`, với điều kiện `.profile` là code tương thích và không source ngược tạo vòng lặp:

```bash
# ~/.bash_profile
[ ! -r "$HOME/.profile" ] || . "$HOME/.profile"
[ ! -r "$HOME/.bashrc" ] || . "$HOME/.bashrc"
```

Trong `.bashrc`, đặt guard trước phần chỉ dành cho tương tác:

```bash
case $- in
    *i*) ;;
    *) return ;;
esac
PS1='\u@\h:\w\$ '
```

Guard ngăn prompt, alias hoặc command có output chạy trong một số phiên noninteractive đọc rc. Thiết lập mà script thật sự cần không nên nằm sau guard rồi chờ script tự tìm thấy. Không thêm lời chào vào stdout của các file có thể được remote command đọc: output ấy có thể làm hỏng luồng mà chương trình gọi đang parse. `TERM` và `DISPLAY` do phiên terminal/đồ họa cấp; đặt cố định trong startup thường làm sai phiên khác. Thay đổi startup không sửa các shell đã chạy; source lại cũng chạy lại mọi tác dụng phụ trong file.

## PATH và quyền tạo file là hai cấu hình khác nhau

Với `PATH=/opt/team/bin:/usr/bin`, command ngoài tên `report-tool` ưu tiên executable trong `/opt/team/bin` nếu không có function, builtin hoặc alias tương ứng che trước. Dùng `type -a report-tool` để xem nhiều ứng viên. `./report-tool` có dấu `/`, nên không dùng phép tìm theo PATH đó. Bash có cache command; `hash -r` hữu ích sau khi cài/xóa executable khiến kết quả cũ khó hiểu.

Không chỉ dấu `.` mới chỉ directory hiện tại: thành phần rỗng trong `PATH` như `/usr/bin:` hoặc `:/usr/bin` cũng có ý nghĩa ấy. Đưa directory làm việc vào đường tìm kiếm khiến cùng một tên command có thể chạy code khác khi đổi directory; ưu tiên gọi `./tool` rõ ràng khi thật sự cần. [Bash: PATH](https://www.gnu.org/s/bash/manual/html_node/Bourne-Shell-Variables.html) nêu quy tắc thành phần rỗng.

`umask` điều khiển các bit quyền bị bỏ khi tạo file, không phải đường tìm command. Bỏ qua default ACL cho phép tính minh họa: nếu chương trình yêu cầu mode `0666`, mask `0022` cho `0644`; nếu tạo directory với `0777`, kết quả là `0755`. Với mask `0077`, hai mode ấy thành `0600` và `0700`. Theo [umask(2)](https://man7.org/linux/man-pages/man2/umask.2.html), công thức là `requested & ~mask`, không phải phép trừ số học tổng quát; file thường không tự được thêm execute. Nó không sửa quyền file đã tồn tại, và chương trình có thể đổi mode sau khi tạo. Một daemon chạy bằng user khác có thể không đọc được file mới với `0077`; cần quyết định cách chia sẻ thay vì mở quyền toàn bộ.

Các biến `EDITOR`, `VISUAL`, `PAGER`, locale và option của pager chỉ có hiệu lực với chương trình thực sự sử dụng chúng. Cấu hình càng rộng càng ảnh hưởng nhiều chương trình: đặt `LD_LIBRARY_PATH` toàn cục có thể làm nhiều ứng dụng nạp thư viện không mong muốn; dùng wrapper riêng khi cần thay môi trường cho một ứng dụng.

## Bí mật và chẩn đoán

Environment tiện cấu hình nhưng không phải kho bí mật hoàn hảo: có thể bị lộ qua dump, log hoặc quyền quan sát process tùy hệ thống. Không in toàn bộ environment khi chia sẻ log. Với secret quan trọng, dùng cơ chế secret phù hợp và giới hạn quyền.

Để so sánh môi trường, dùng `env | sort` cẩn thận, `printf '%s\n' "$PATH"`, `pwd`, `id` và kiểm tra cách process được khởi chạy. Đừng thêm `export` toàn cục vào mọi profile chỉ để chữa một service.

## Thử suy luận từ môi trường mới

**1. Thêm tool vào `.bashrc`, rồi systemd service vẫn không thấy nó. Có cần thêm vào tất cả profile không?** Không. Trước hết xác định service chạy executable nào, bằng user nào và có chạy shell không. Khai báo môi trường/path tại nơi khởi chạy service; interactive rc không phải hợp đồng của service.

**2. Một script con `export APP_MODE=prod` rồi thoát. Terminal cha in giá trị nào?** Giá trị trước đó của cha. Export điều khiển những command được child thực thi sau, không đổi environment của ancestor.

**3. `.profile` có PATH cần thiết nhưng `.bash_profile` mới không source nó. Vì sao chỉ login mới lỗi?** Bash chọn profile đầu tiên đọc được; shell cũ giữ state đã nhận trước thay đổi. Sửa quan hệ source và kiểm tra lại một phiên mới.

**4. Với request mode `0600` và umask `0022`, file có thành `0644` không?** Không. Mask chỉ bỏ bit, không thêm bit đọc cho group/others; kết quả vẫn `0600` trong giả định không default ACL.

## Tự kiểm tra

**Process con đổi `PATH` có đổi `PATH` của cha không?** Không.

**Cron chắc chắn đọc `.bashrc`?** Không.

**`PATH` chỉ ảnh hưởng shell?** Nó thường được truyền cho chương trình con và thư viện có thể dùng để tìm executable.

## Đọc tiếp

Khi build phần mềm, environment, compiler, linker và đường dẫn thư viện cùng quyết định chương trình nào được tạo và chạy.

## Nguồn

Brian Ward, *How Linux Works*, 3rd ed., chương 13, tr. 335–345: environment, PATH và cách Bash chọn profile theo loại shell. Phần thiết kế mặc định cho Bash/tcsh và tài khoản mới nằm ở [bài shell startup và dotfiles](/vi/notes/operating-system/linux-shell-startup-and-dotfiles/). Các ví dụ chưa chạy trong lượt biên tập này.
