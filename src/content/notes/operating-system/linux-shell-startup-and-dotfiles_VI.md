---
title: "Thiết kế shell startup và dotfiles dễ bảo trì"
category: "Operating System"
tags: ["linux", "shell", "environment", "dotfiles"]
description: "Chọn đúng file khởi tạo cho Bash và tcsh, đặt mặc định gọn, rồi thử chúng như một người dùng mới."
updated: 2026-10-28
translationKey: "operating-system/linux-shell-startup-and-dotfiles"
---

Shell startup files được chạy mỗi khi một shell phù hợp bắt đầu. Chúng có thể đặt `PATH`, prompt, alias và `umask`, nhưng cũng có thể làm mọi lần mở terminal chậm, làm lộ cấu hình sai sang service, hoặc phá một giao thức đang dùng stdout. Mục tiêu của một bộ dotfiles tốt là đủ để người dùng làm việc, nhưng vẫn ngắn, dễ đọc và dễ sửa.

## Trước khi sửa cấu hình

Chỉ đổi mặc định khi có nhu cầu cụ thể: prompt khó đọc, phần mềm cài ở đường dẫn riêng thật sự cần được tìm thấy, hoặc file hiện tại bị lỗi. Trước khi ghi đè file của distribution, xem chúng có đang nạp `/etc/profile.d/`, cấu hình riêng của terminal hay công cụ package hay không. Một thiết lập cục bộ đôi khi đang dựa vào những file đó.

Giữ file khởi tạo ít và ngắn. Viết comment giải thích vì sao một cấu hình tồn tại, không chỉ lặp lại tên biến. Với nhiều người dùng, một dòng cấu hình dễ hiểu thường tốt hơn nhiều điều kiện theo hostname, loại terminal và lịch sử shell.

## Bash: loại shell quyết định file nào chạy

Login và interactive là hai thuộc tính riêng. Một shell có thể là cả hai, chỉ một trong hai, hoặc không thuộc cái nào. Bash ở chế độ thông thường dùng các nhánh sau:

| Cách Bash được khởi chạy | File người dùng được tìm |
| --- | --- |
| Interactive login | Đọc `/etc/profile`, rồi chỉ đọc file đầu tiên tồn tại và đọc được trong `~/.bash_profile`, `~/.bash_login`, `~/.profile` |
| Interactive, không phải login | `~/.bashrc` |
| Noninteractive như `bash script` | Không đọc các file trên; nếu có `BASH_ENV`, đọc file mà biến này chỉ tới |

Có một ngoại lệ thường gặp: Bash được gọi không tương tác qua một số remote shell daemon có thể đọc `~/.bashrc`. Bash chạy với tên `sh`, chạy trong POSIX mode, hoặc chạy với tùy chọn đặc biệt có quy tắc khác. Một số distribution cũng thêm file hệ thống như `/etc/bash.bashrc`. Vì thế hãy xem bảng này là quy tắc của Bash, rồi xác nhận cấu hình của máy.

Một cách tổ chức dễ hiểu là để profile login nạp môi trường cần cho phiên đăng nhập, sau đó nạp `.bashrc` cho thiết lập tương tác:

```bash
# ~/.bash_profile
[ ! -r "$HOME/.profile" ] || . "$HOME/.profile"
[ ! -r "$HOME/.bashrc" ] || . "$HOME/.bashrc"
```

Không để hai file source lẫn nhau tạo vòng lặp. Trong `.bashrc`, kiểm tra shell có tương tác trước khi đặt prompt, alias hoặc chạy command chỉ dành cho terminal:

```bash
case $- in
    *i*) ;;
    *) return ;;
esac

PS1='\u@\h:\W\$ '
```

Nếu tạo `~/.bash_profile` mới mà không nạp `.profile`, các biến trước đó trong `.profile` có thể biến mất ở login mới. Lý do là Bash chỉ chọn profile đầu tiên tồn tại, không chạy lần lượt cả ba.

Để xem đúng file nào đã chạy, thử một shell mới theo đúng đường đăng nhập cần kiểm tra: terminal, SSH, console hoặc shell script. `shopt -q login_shell` kiểm tra Bash login; ký tự `i` trong `$-` chỉ shell interactive. Có TTY không đủ để suy ra toàn bộ startup path.

## tcsh có cú pháp và file riêng

tcsh không đọc cú pháp Bash. Khi khởi chạy, nó tìm `~/.tcshrc`; nếu không có file đó, nó dùng `~/.cshrc`. tcsh không chia login và non-login theo cùng mô hình Bash. Một file dành cho csh/tcsh có thể dùng `setenv` để truyền biến cho chương trình con:

```csh
setenv PATH "$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
setenv EDITOR vi
setenv PAGER less
umask 022
set prompt="%m:%/%% "
```

Các lệnh Bash như `export`, `[[ ... ]]` và `case` không thể chép nguyên vào `.cshrc`. Nếu người dùng cần tcsh, giữ cấu hình ngắn và riêng cho shell đó; với script mới, chọn Bash hoặc shell POSIX có quy tắc script rõ ràng thay vì dùng csh/tcsh làm ngôn ngữ tự động hóa.

## Chọn những gì đáng đưa vào file khởi tạo

**`PATH`.** Ưu tiên các thư mục thực thi hệ thống mà distribution đã cấu hình, thường có `/usr/local/bin` và `/usr/bin`; thứ tự thể hiện thư mục nào được ưu tiên nếu trùng tên. Thêm `~/.local/bin` hoặc `~/bin` khi người dùng thật sự cài lệnh ở đó. Đừng thêm mọi thư mục cài đặt riêng vào PATH; dùng symlink tới `~/bin` hoặc wrapper nếu cần một lối gọi ổn định. Không thêm `.` hoặc thành phần rỗng như `:/usr/bin`: khi đó lệnh trong thư mục hiện tại có thể chạy thay lệnh tin cậy. Gọi `./tool` một cách tường minh nếu đó là ý định.

**`MANPATH`.** Thông thường không cần đặt biến này. Trên nhiều hệ thống, `man` tự tìm các manual page theo cấu hình hệ thống; đặt `MANPATH` không đầy đủ có thể làm mất những mục mặc định.

**Prompt.** Chỉ để thông tin người dùng cần nhìn thấy, như username, hostname ngắn hoặc thư mục hiện tại. Bash có thể dùng `\u`, `\h`, `\W` và `\$`; `\W` chỉ hiện thành phần cuối của thư mục. Tránh prompt dài và ký tự dễ bị hiểu như cú pháp shell. Đặc biệt, dấu `>` là redirection; vô tình dán một dòng bắt đầu bằng dấu đó có thể tạo file rỗng.

**Alias và function.** Alias hợp với viết tắt đơn giản nhưng khó xử lý đối số, thường không được truyền sang shell con và gây nhầm trong script. Dùng function khi cần logic hoặc xử lý tham số; dùng script riêng khi hành vi cần chạy nhất quán ngoài shell tương tác. Không đổi âm thầm hành vi lệnh chuẩn, chẳng hạn tự thêm option xóa hoặc ghi đè.

**`umask`.** Đây là mask loại quyền khỏi mode chương trình yêu cầu khi tạo file; nó không cộng hay trừ số học và không sửa file đã tồn tại. Bỏ qua default ACL để tính dễ theo dõi:

| Mask | File được yêu cầu `0666` | Directory được yêu cầu `0777` | Ý nghĩa thường gặp |
| --- | --- | --- | --- |
| `022` | `0644` | `0755` | Người khác có thể đọc; phù hợp khi cần chia sẻ mặc định |
| `077` | `0600` | `0700` | Chỉ user sở hữu có quyền mặc định; riêng tư hơn trên máy nhiều user |

Chương trình có thể chọn mode khác hoặc đổi quyền sau khi tạo; default ACL cũng ảnh hưởng kết quả. Mail client và một số chương trình khác tự chọn mode riêng tư. Nếu đặt `077`, người dùng có thể cần tạo nhóm/chia sẻ rõ ràng thay vì nới quyền tất cả file.

Các biến `EDITOR`, `VISUAL`, `PAGER` chỉ có tác dụng với ứng dụng đọc chúng. Chọn giá trị sẵn có trên máy và giải thích khi đặt. Đừng biến startup file thành nơi đặt mọi tùy chọn ứng dụng.

## Mặc định cho người dùng mới phải được thử như người dùng mới

Trên hệ thống dùng `useradd`, file mẫu trong `/etc/skel` được sao chép khi tạo home với tùy chọn tạo home; cách phân phối account có thể dùng công cụ khác và có default riêng. Xem `useradd -D` và tài liệu của distribution trước khi đổi cấu hình tạo user. Đừng chép nguyên dotfiles của quản trị viên: chúng thường chứa path, alias, plugin hoặc secret chỉ phù hợp với máy đó.

Tạo một user thử với home sạch, viết file mặc định từ đầu, rồi đăng nhập bằng các đường người dùng sẽ sử dụng: console, SSH, terminal đồ họa và ứng dụng cần manual page/editor. Sau đó thử thêm một user mới nhận cùng file mẫu. Bước thứ hai giúp phát hiện file phụ thuộc vào ownership hoặc state đã có trong home đầu tiên.

## Những thứ không nên đặt trong shell startup

- Không chạy ứng dụng đồ họa trong file shell; không phải mỗi shell đều thuộc phiên đồ họa.
- Không đặt cứng `DISPLAY` hoặc `TERM`; login manager và terminal cần cung cấp giá trị phù hợp với phiên đang chạy.
- Không in banner hay thông tin ra stdout trong file có thể được shell remote hoặc automation đọc. Output thừa có thể làm hỏng giao thức.
- Không đặt `LD_LIBRARY_PATH` toàn cục; một thư viện sai có thể ảnh hưởng nhiều chương trình. Dùng wrapper hoặc cấu hình riêng cho ứng dụng cần nó.
- Không chạy lệnh tìm update, plugin chậm hoặc tác vụ mạng mỗi lần mở shell; chúng làm chậm cả shell không cần tính năng đó.

File khởi động desktop không có một quy tắc chung cho mọi môi trường. `.xsession` và `.xinitrc` là một số ví dụ, nhưng display manager và desktop hiện đại có thể dùng cơ chế khác. Hãy kiểm tra đường khởi động thực tế trước khi thêm file; người dùng mới thường không cần bạn sửa cấu hình đồ họa.

## Quản lý dotfiles

Version control hoặc symlink giúp đồng bộ cấu hình giữa máy, nhưng repository không nên chứa token, credential, dữ liệu runtime hay path riêng của một máy mà không có điều kiện. Tách cấu hình chung với phần theo máy, giữ backup trước khi thay file đang dùng, và thử cấu hình mới trong một terminal thứ hai trước khi đóng phiên có thể dùng để khôi phục.

## Tự kiểm tra

**Tạo `~/.bash_profile` có tự chạy cả `~/.profile` và `~/.bashrc` không?** Không. File profile mới cần chủ động source file khác nếu muốn giữ cấu hình đó.

**`PATH=/usr/bin:` có an toàn như `PATH=/usr/bin` không?** Không. Thành phần rỗng có thể chỉ thư mục hiện tại.

**Alias đặt trong `.bashrc` có áp dụng cho `bash script` không?** Không theo cách mặc định thông thường; script noninteractive không đọc `.bashrc` trừ khi được cấu hình đặc biệt.

**Có nên đưa mọi dotfile vào git không?** Chỉ sau khi loại secret, dữ liệu runtime và cấu hình riêng của máy.

## Đọc tiếp

- [Environment, login shell và file khởi tạo](/vi/notes/operating-system/environment-login-shell-profile/): phân biệt environment của process và thứ tự Bash chọn startup file.
- [Môi trường process, user và umask](/vi/notes/operating-system/linux-user-environment/): identity, service environment và quyền tạo file.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 13, tr. 335–345: nguyên tắc thiết kế, PATH, MANPATH, prompt, alias, umask, Bash/tcsh, mặc định user và các bẫy startup.
- [GNU Bash Reference Manual: Startup Files](https://www.gnu.org/software/bash/manual/html_node/Bash-Startup-Files).
- [`tcsh(1)`](https://manpages.debian.org/trixie/tcsh/tcsh.1.en.html): file khởi tạo và biến môi trường của tcsh.
- [`useradd(8)`](https://man7.org/linux/man-pages/man8/useradd.8.html): home, file mẫu và default khi tạo user.
