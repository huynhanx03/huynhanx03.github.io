---
title: "Dòng lệnh Linux: path, file và công cụ cơ bản"
category: "Operating System"
tags: ["linux", "command line", "filesystem"]
description: "Dùng path tuyệt đối/tương đối, điều hướng file và các lệnh cơ bản với hiểu biết về tác dụng của chúng."
updated: 2026-10-28
translationKey: "operating-system/linux-command-line-basics"
---

Terminal cung cấp giao diện nhập/xuất; shell đọc lệnh và quyết định cách chạy chúng. Một lệnh thường có tên chương trình, tham số và option, nhưng một số tên là shell builtin hoặc function. Ví dụ, `cd` phải đổi working directory của shell hiện tại nên không thể chỉ chạy trong một process con tách biệt.

## Path tuyệt đối và tương đối

Path tuyệt đối bắt đầu từ `/`; path tương đối được diễn giải từ working directory của process. `.` chỉ thư mục hiện tại, `..` chỉ thư mục cha; `~` thường được shell mở rộng thành home. Dùng `pwd` để biết shell đang đứng ở đâu. `pwd -P` hiển thị đường dẫn vật lý đã lần theo symlink; `pwd` thường có thể giữ cách gọi logic.

```sh
pwd
cd /var/log       # absolute path
cd ../lib         # relative path from /var/log
cd                # return to the shell's home directory
```

Tên bắt đầu bằng dấu chấm vẫn là tên file bình thường; `ls` và glob không hiện/chọn chúng theo mặc định. `ls -la` bao gồm các tên đó và cho xem metadata. Một số Bash option thay đổi hành vi glob, nên script cần biết shell và option đang dùng.

## Tạo, sao chép, đổi tên và xóa

`cat file` đọc nội dung; `touch file` tạo file rỗng nếu chưa có hoặc cập nhật timestamp nếu đã tồn tại. `cp` sao chép; `mv` thường chỉ đổi tên directory entry trong cùng filesystem, còn khi chuyển qua filesystem khác có thể phải copy dữ liệu rồi xóa tên cũ. `rm` xóa tên khỏi directory và thường không đưa file vào thùng rác. Một process còn giữ file descriptor có thể tiếp tục dùng inode đã unlink cho tới khi đóng nó.

`mkdir -p` tạo các cấp directory còn thiếu; `rmdir` chỉ xóa directory rỗng; `rm -r` đi đệ quy qua cả cây. Trước lệnh recursive hoặc force, in path đã mở rộng và kiểm tra biến. Nếu tên bắt đầu bằng dấu `-`, đặt `--` trước tên khi chương trình hỗ trợ, ví dụ `rm -- -notes`. `--` kết thúc phần option; nó không làm một đường dẫn sai trở nên an toàn.

## Glob và tìm kiếm

Shell mở rộng `*.log` thành các tên khớp trước khi gọi chương trình; `grep` thường nhận danh sách kết quả chứ không tự mở rộng dấu sao. `*` khớp không hoặc nhiều ký tự, `?` khớp đúng một ký tự. Trong Bash mặc định, glob không khớp thường được giữ nguyên như chữ; option shell có thể đổi kết quả. Bọc pattern trong quote nếu muốn chuyển nguyên văn cho `find` hoặc `grep`.

`find /path -name '*.log'` duyệt cây thật và có thể lọc theo metadata; dấu nháy ngăn shell mở rộng pattern trước khi `find` nhận nó. `locate` thường tra index được cập nhật định kỳ, nên file mới có thể chưa xuất hiện. `grep` tìm nội dung; `file` đoán định dạng từ bytes và metadata; `stat` xem metadata; phần mở rộng tên file chỉ là quy ước.

Các công cụ `head`, `tail`, `sort`, `uniq`, `diff` và `less` thường kết hợp với pipeline để thu hẹp output. `ls -l` cho một số thuộc tính và quyền; `ls -a` hiện dotfile. Khi chưa rõ cú pháp, dùng `--help`, `info` hoặc trang manual thay vì đoán từ tên lệnh.

## Tìm đúng trang manual

Tên trang có thể trùng nhau giữa lệnh, system call và file cấu hình. `man open` thường hiện trang đầu tiên khớp; thêm section để chọn đúng lớp: `man 1 printf` xem lệnh, `man 2 open` xem system call, `man 3 printf` xem hàm thư viện, còn `man 5 passwd` xem định dạng file tài khoản. Các section phổ biến là 1 lệnh, 2 system call, 3 thư viện, 4 special file, 5 định dạng/quy ước, 6 trò chơi, 7 phần tổng quan/quy ước, 8 lệnh quản trị. Thứ tự hoặc bộ trang cài sẵn có thể khác giữa các hệ thống, nên tên và số section trong kết quả là căn cứ cuối cùng.

`man -k keyword` (thường tương đương `apropos keyword`) tìm trong tên và mô tả ngắn của các trang đã lập chỉ mục. Trang manual chủ yếu là tài liệu tham chiếu: xem `SYNOPSIS` để biết dạng gọi, `OPTIONS` để biết cờ, `DESCRIPTION` để hiểu hành vi và `ERRORS`/`RETURN VALUE` khi cần chẩn đoán. `--help` thường nhanh hơn cho lệnh; `info` có thể chứa hướng dẫn dài hơn cho công cụ GNU.

## Permission cơ bản

`ls -l` hiển thị loại file, owner, group và quyền cho owner/group/others. Trên file thường, `r` cho đọc bytes, `w` cho sửa nội dung, `x` cho chạy file như chương trình. Trên directory, `x` là quyền traverse: thiếu nó thì không đi tới tên con bằng path; `r` cho liệt kê tên nhưng không tự cấp quyền traverse. Khi mở file theo path, quyền trên từng directory cha cũng được xét.

Chuỗi quyền có một ký tự loại đối tượng rồi ba nhóm quyền, mỗi nhóm lần lượt là owner, group và others. Ví dụ `-rwxr-xr--`: dấu `-` đầu chỉ file thường; `rwx` của owner, `r-x` của group, `r--` của others. Dạng số cộng các bit `r=4`, `w=2`, `x=1` trong mỗi nhóm: owner `4+2+1=7`, group `4+0+1=5`, others `4+0+0=4`. Vì vậy cùng quyền đó được viết là `754`. Số này chỉ mã hóa chín bit quyền; ACL, danh tính process, mount option và policy bảo mật khác vẫn có thể ảnh hưởng kết quả.

Một mode số có thể thêm chữ số đầu cho bit đặc biệt: set-user-ID `4`, set-group-ID `2`, sticky `1`. Vì vậy `4755` gồm bit set-user-ID và quyền `755`. Trong `ls -l`, chữ `s` ở vị trí `x` của owner báo bit set-user-ID; khi executable được chạy, kernel có thể đặt effective UID thành owner của file. Điều này còn tùy điều kiện như mount `nosuid`, `no_new_privs` và tracing; process vẫn chạy ở user mode. Chữ `s` ở vị trí group liên quan set-group-ID; `t` trên directory như `/tmp` giới hạn ai được xóa tên file. Đừng thêm các bit này chỉ để “sửa permission”; chúng thay đổi danh tính hoặc quy tắc xóa khi chạy.

`chmod` thay mode; `chown` đổi owner/group và thường cần quyền phù hợp. Cách số như `644` đặt cả ba bộ quyền cùng lúc; cách ký hiệu như `g+r` chỉ thêm một quyền. `umask` lọc quyền mà chương trình yêu cầu lúc tạo file, nên mode thực tế còn tùy chương trình và ACL mặc định.

Symlink lưu một đường dẫn tới target; target có thể chưa tồn tại hoặc lại là symlink. `ln -s target link` tạo symlink, còn `ln target link` tạo hard link nếu filesystem cho phép. Đảo thứ tự đối số hoặc quên `-s` có thể tạo đối tượng khác dự định. Quyền truy cập qua symlink thường được kiểm tra trên target; xóa tên link không đồng nghĩa xóa target.

## Đọc lỗi trước khi sửa

Thông báo lỗi là manh mối về thao tác thất bại, không phải toàn bộ chẩn đoán. Chương trình thường chuyển mã lỗi của system call/thư viện thành một dòng chữ; hãy kiểm tra command, path, danh tính và trạng thái filesystem trước khi đổi quyền hoặc thêm `sudo`.

| Thông báo thường gặp | Điều nên kiểm tra trước |
| --- | --- |
| `No such file or directory` | Một phần của path có thể không tồn tại; kiểm tra từng component và working directory, không chỉ tên cuối. |
| `Not a directory` | Một component nằm giữa path là file hoặc đối tượng không thể dùng làm thư mục. |
| `Permission denied` | Xác nhận UID/GID, quyền trên file và quyền traverse trên từng thư mục cha; xem thêm ACL hoặc security policy nếu cần. |
| `No space left on device` | Xem dung lượng block và inode của filesystem đích; nếu hệ thống dùng quota, kiểm tra quota riêng. |

Ví dụ, nếu `mkdir work/logs` báo `Not a directory`, kiểm tra `work`: có thể đó là file chứ không phải thư mục. Nếu `cat /a/b/report` báo không tìm thấy, kiểm tra từng phần `/a`, `/a/b`, rồi `report`; dòng lỗi không luôn nói phần nào bị thiếu.

## Biến môi trường và tìm lệnh

Shell variable chỉ thuộc shell hiện tại cho tới khi được export; environment variable được truyền cho các process con. `PATH` là danh sách thư mục ngăn bằng dấu `:` mà Bash dùng để tìm executable khi tên lệnh không có dấu `/`. Với Bash, function và builtin được xét trước executable trong `PATH`; trong `PATH`, thư mục xuất hiện trước được tìm trước. Thêm `.` vào đầu path có thể khiến một file lạ chạy thay cho lệnh tin cậy.

```sh
PATH="$HOME/bin:$PATH"
export PATH
command -v ls
```

`command -v` cho biết shell đang phân giải tên như thế nào. Khi gọi chương trình trong script, dùng path và environment có chủ ý; đừng giả định terminal, service và cron có cùng `PATH`.

## Sửa dòng lệnh trước khi chạy

Trong Bash tương tác, Readline cho phép sửa dòng đang gõ trước khi shell thực thi nó. Với keymap mặc định kiểu Emacs, `Ctrl+A` về đầu dòng, `Ctrl+E` tới cuối dòng, `Ctrl+U` xóa phần từ con trỏ về đầu, `Ctrl+K` xóa phần từ con trỏ tới cuối, còn `Ctrl+R` tìm ngược trong lịch sử lệnh. Nhấn Enter mới gửi dòng cho shell; sửa dòng chưa chạy không thay đổi file và cũng không thể hoàn tác tác dụng của một lệnh đã chạy.

Keymap có thể được cấu hình, và Bash cũng có chế độ nhập kiểu vi. Đây vẫn là chỉnh phần văn bản chờ chạy. Muốn sửa nội dung file, hãy mở một trình soạn thảo văn bản như `vi`, `nano` hoặc Emacs nếu máy có cài; thao tác lưu trong editor mới ghi thay đổi vào file.

## Tóm tắt

- Working directory quyết định cách hiểu relative path.
- Shell mở rộng glob trước khi command nhận argv.
- `mv` qua filesystem khác có thể không phải thao tác rename đơn giản.
- `rm` gỡ tên trực tiếp; lệnh recursive/force cần xác minh target.
- Permission, owner, group và symlink ảnh hưởng truy cập thực tế.

## Tự kiểm tra

**`find` có nhận đúng pattern trong `find . -name *.log` không?** Không chắc: shell có thể mở rộng `*.log` trước; viết `find . -name '*.log'` để `find` nhận pattern.

**Một shell variable có tự xuất hiện trong mọi chương trình con?** Không; cần export để đưa nó vào environment.

**`rm` mặc định có thể khôi phục từ trash?** Thông thường không.

**`chmod 644 directory` có đủ để đọc file bên trong bằng path không?** Không. Directory thường cần quyền traverse (`x`) để đi tới entry con.

**`-rw-r-----` tương ứng mode số nào?** `640`: owner có `rw-` (`4+2`), group có `r--` (`4`), others không có quyền (`0`).

**`Ctrl+R` có chạy lại lệnh cũ ngay không?** Không. Nó tìm trong lịch sử; hãy kiểm tra dòng tìm được, sửa nếu cần, rồi nhấn Enter để chạy.

**Muốn xem hợp đồng của system call `open` thì chạy `man open` hay `man 2 open`?** `man 2 open`; section 2 nói về system call. Section 1 có thể chứa một lệnh trùng tên.

**`mkdir work/logs` báo `Not a directory`; có nên chạy lại với `sudo`?** Chưa. Trước hết kiểm tra component `work`; lỗi này thường báo một phần của path không phải directory, điều mà quyền cao hơn không sửa được.

## Đọc tiếp

Nối lệnh qua stream và pipeline trong bài [Shell, stream và pipeline](/vi/notes/operating-system/shell-streams-and-pipelines/); xem thêm [cây thư mục Linux](../linux-filesystem-hierarchy/) và [UID, group, sudo](../linux-user-groups-sudo-authentication/).

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 2, tr. 11–24, 29–40: shell, path, glob, biến, PATH, quyền, lỗi phổ biến, manual sections và symlink.
- [Bash: shell expansions](https://www.gnu.org/software/bash/manual/html_node/Shell-Expansions.html), [command search and execution](https://www.gnu.org/software/bash/manual/html_node/Command-Search-and-Execution.html), và [command-line editing with Readline](https://www.gnu.org/software/bash/manual/html_node/Command-Line-Editing.html); [GNU Coreutils manual](https://www.gnu.org/software/coreutils/manual/coreutils.html).
- Linux man-pages [`man(1)`](https://man7.org/linux/man-pages/man1/man.1.html), [`man-pages(7)`](https://man7.org/linux/man-pages/man7/man-pages.7.html), và [`errno(3)`](https://man7.org/linux/man-pages/man3/errno.3.html): section manual, tra cứu theo section và mã lỗi.
- GNU Coreutils [`chmod(1)`](https://man7.org/linux/man-pages/man1/chmod.1.html) và Linux [`execve(2)`](https://man7.org/linux/man-pages/man2/execve.2.html): special mode bits và điều kiện áp dụng set-user-ID khi chạy chương trình.
