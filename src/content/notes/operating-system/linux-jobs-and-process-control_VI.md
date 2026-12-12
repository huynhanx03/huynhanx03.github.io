---
title: "Process và job control trong shell"
category: "Operating System"
tags: ["linux", "process", "job control", "signals", "bash"]
description: "Theo cách shell gom process thành job, điều khiển foreground và background, xử lý signal và thu nhận trạng thái thoát."
updated: 2026-10-30
translationKey: "operating-system/linux-jobs-and-process-control"
---

Khi gõ một lệnh trong terminal, shell có thể tạo một process hoặc cả pipeline. Nhưng shell không quản lý chúng như những cửa sổ rời rạc: với job control, shell gom các process của một pipeline vào một **job** để chuyển cả nhóm giữa foreground và background, tạm dừng rồi chạy tiếp.

Muốn hiểu vì sao Ctrl-C dừng cả pipeline, vì sao lệnh chạy nền lại bị dừng khi đọc bàn phím, hay vì sao đóng terminal không đảm bảo chương trình tiếp tục chạy, cần phân biệt bốn khái niệm: process, process group, job và session.

## Process, process group, job và session

- **Process** là một tiến trình có PID riêng.
- **Process group** là nhóm process có PGID chung. Terminal gửi các tín hiệu điều khiển như Ctrl-C tới process group đang ở foreground.
- **Job** là cách shell tương tác gọi một pipeline hoặc lệnh bất đồng bộ mà nó đang quản lý. Trong Bash tương tác, một job thường tương ứng với process group, nhưng hai khái niệm thuộc hai lớp khác nhau: job là khái niệm của shell; process group là cơ chế của hệ điều hành.
- **Session** gom các process group và có thể gắn với một terminal điều khiển. Shell tương tác thường là trung tâm của session đó.

Ví dụ `producer | sorter | viewer` có thể tạo ba process trong cùng một process group và được Bash hiển thị như một job. Nếu pipeline chạy foreground, terminal gán quyền nhận input cho process group của nó. Khi pipeline dừng hoặc kết thúc, quyền foreground trở lại shell.

## Chuyển job giữa foreground và background

Gõ `command &` yêu cầu shell khởi chạy lệnh bất đồng bộ. Shell thường trả prompt ngay; nó chưa báo rằng công việc đã hoàn tất. Biến `$!` giữ PID của công việc bất đồng bộ gần nhất theo quy tắc shell, còn `jobs` liệt kê các job mà shell hiện tại biết đến.

Trong Bash tương tác, `Ctrl-Z` thường khiến terminal gửi `SIGTSTP` tới process group foreground. Shell ghi nhận job ở trạng thái stopped rồi đưa prompt trở lại. `bg %1` tiếp tục job số 1 trong background; `fg %1` tiếp tục nó và chuyển quyền terminal cho job ấy. `jobs -l` giúp xem PID cùng trạng thái; `%+` thường là job hiện hành và `%-` là job trước đó.

Một process background không có quyền đọc tùy ý từ terminal. Nếu job cố đọc terminal khi không phải foreground, kernel thường gửi `SIGTTIN` tới process group và dừng nó. Ghi ra terminal từ background thường được phép, trừ khi terminal bật `TOSTOP`; khi đó việc ghi có thể dẫn đến `SIGTTOU`. Đây là quy tắc terminal job control, không phải hạn chế chung cho mọi file.

## Chờ kết quả và giữ đúng trạng thái

Job chạy background vẫn có thể đang chạy, đã dừng, hoặc đã kết thúc. Shell có thể báo trạng thái hoàn tất khi nhận lại quyền điều khiển; `wait %1` đợi job cụ thể và trả status của nó. Trong Bash, `wait "$!"` thường dùng để thu nhận kết quả của job vừa khởi chạy. Lưu status ngay nếu script cần xử lý sau, vì `$?` bị lệnh kế tiếp thay đổi.

Với pipeline, `$?` thường phản ánh status của command cuối theo mặc định. Bash có `set -o pipefail` để pipeline trả về status khác 0 nếu có thành phần thất bại; khi script dựa vào nhiều status, hãy đọc đúng quy tắc của shell đang dùng.

## Signal: yêu cầu dừng và dừng cưỡng bức

`kill PID` thường gửi `SIGTERM`, không phải lệnh xóa process tức thì. `SIGTERM` là yêu cầu kết thúc: chương trình có thể đóng file, flush dữ liệu và giải phóng tài nguyên. Nếu không phản hồi sau thời gian hợp lý, `SIGKILL` buộc kernel kết thúc process. Process không thể bắt, chặn hay bỏ qua `SIGKILL`; `SIGSTOP` cũng không thể bị bắt hoặc bỏ qua.

Kiểm tra PID, command line, user và process group trước khi gửi signal. PID có thể được dùng lại sau khi process cũ đã thoát. `kill -0 PID` chỉ kiểm tra process có vẻ tồn tại và caller có quyền gửi signal; nó không chứng minh PID đó vẫn thuộc về chương trình mà ta định điều khiển.

Nếu cần dừng một job nhiều process, điều khiển process group phù hợp hơn việc chỉ gửi signal cho process đầu tiên. Cú pháp signal tới nhóm phụ thuộc cách viết PID âm và tùy chọn của `kill`; hãy xác nhận PGID trước khi chạy. Không dùng `kill -9` như bước đầu tiên vì nó bỏ qua cleanup của ứng dụng.

## Job nền có sống sau khi terminal đóng không?

Không có bảo đảm chung. Khi terminal/session đóng, shell, terminal multiplexer và cấu hình đăng nhập có thể gửi `SIGHUP` hoặc kết thúc các job theo cách khác nhau. `nohup` giúp một lệnh bỏ qua `SIGHUP`; `disown` thay đổi việc shell theo dõi job; `tmux` giữ một phiên terminal tách khỏi cửa sổ hiện tại. Mỗi cách giải quyết một phần khác nhau và không tự thay thế service manager.

Nếu chương trình phải tự khởi động lại, chạy khi không có người đăng nhập, ghi log và có trạng thái rõ ràng, hãy cấu hình service bằng systemd thay vì dựa vào một job terminal. Background chỉ mô tả cách shell trả prompt; nó không phải cơ chế vận hành bền vững.

## Child, zombie và trách nhiệm thu nhận

Khi child process kết thúc, kernel giữ lại một phần trạng thái để parent đọc exit status bằng `wait` hoặc `waitpid`. Khoảng thời gian child đã kết thúc nhưng chưa được thu nhận được gọi là **zombie**. Zombie không tiếp tục chạy lệnh và thường không tiêu thụ CPU; gửi `SIGKILL` cho nó không có tác dụng. Cần xử lý parent đang giữ nó, để parent gọi `wait`, hoặc để cơ chế reparenting của hệ thống thu nhận nó.

## Quy trình xử lý job bị kẹt

1. Chạy `jobs -l` để xác định job, process và trạng thái trong đúng shell.
2. Dùng `ps -o pid,ppid,pgid,sid,stat,tty,cmd -p PID` để xem quan hệ parent, process group, session và trạng thái.
3. Nếu job stopped, tìm nguyên nhân: `Ctrl-Z`, đọc terminal từ background, hoặc signal khác.
4. Đưa job về foreground bằng `fg %N` khi cần tương tác; nếu muốn dừng sạch, gửi `TERM` cho đúng process hoặc group rồi đợi.
5. Nếu lệnh đã rời khỏi job table, tìm service, session hoặc process owner phù hợp trước khi gửi signal.

## Tự kiểm tra

**Job có đồng nghĩa với một process không?** Không nhất thiết; một job có thể chứa cả pipeline.

**`command &` có nghĩa là chương trình đã tách khỏi terminal và chắc chắn sống sau logout?** Không. Nó chỉ yêu cầu shell chạy bất đồng bộ.

**Vì sao lệnh nền bị dừng khi đọc bàn phím?** Terminal bảo vệ input bằng cách gửi `SIGTTIN` cho process group không ở foreground.

**Có nên gửi `SIGKILL` để xóa zombie?** Không. Zombie đã kết thúc; parent cần thu nhận trạng thái của nó.

**Bài suy luận:** Chạy `cat &` rồi gõ `jobs -l`, thấy job ở trạng thái stopped. Vì sao nó chưa đọc được dữ liệu từ terminal? Nếu sau đó chạy `fg`, điều gì thay đổi?

**Lời giải:** `cat` đang ở background nên process group của nó chưa được terminal cấp quyền đọc. Kernel gửi `SIGTTIN` và dừng job. `fg` chuyển job thành foreground rồi tiếp tục nó; lúc đó `cat` có thể đọc input. Việc chỉ chạy `bg` không giải quyết nguyên nhân, vì job vẫn ở background và lại bị dừng khi đọc terminal.

## Đọc tiếp

- [Luồng dữ liệu, pipe và redirection trong shell](../shell-streams-and-pipelines/) giải thích cách nối stdin, stdout và stderr.
- [Quoting, status và pipeline an toàn](../shell-quoting-exit-status-pipelines/) phân biệt status command với status pipeline.
- [Process, thread và vòng đời signal](../process-thread-signal-lifecycle/) đi sâu vào process và tín hiệu ở cấp hệ điều hành.

## Tài liệu tham khảo

- [Bash Reference Manual: Job Control Basics](https://www.gnu.org/s/bash/manual/html_node/Job-Control-Basics.html) và [Job Control Builtins](https://www.gnu.org/s/bash/manual/html_node/Job-Control-Builtins.html).
- [GNU Bash manual: signals and job control](https://www.gnu.org/software/bash/manual/bash.html).
- [setpgid(2)](https://www.man7.org/linux/man-pages/man2/setpgid.2.html), process group và session trên Linux.
- [wait(2)](https://man7.org/linux/man-pages/man2/wait.2.html) và [kill(2)](https://man7.org/linux/man-pages/man2/kill.2.html), thu nhận child và gửi signal.
