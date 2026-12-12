---
title: "Shell quoting, exit status và pipeline an toàn"
category: "Operating System"
tags: ["linux", "shell", "bash"]
description: "Theo cách shell biến dòng lệnh thành đối số và luồng, rồi giữ đúng status khi nối nhiều chương trình."
updated: 2026-10-28
translationKey: "operating-system/shell-quoting-exit-status-pipelines"
---

Shell không đơn thuần chuyển nguyên dòng chữ cho chương trình. Nó đọc cú pháp, nhận ra toán tử như `|` và `>`, mở rộng biến và lệnh, rồi có thể tách giá trị thành từ và mở rộng wildcard trước khi gọi chương trình. Phần lớn lỗi quoting xảy ra vì ta nghĩ “đây là một tên file”, trong khi shell đã biến nó thành nhiều đối số.

Các ví dụ dưới đây dùng Bash. `sh`, Bash, Zsh và PowerShell không có cùng cú pháp hay cùng quy tắc ở mọi trường hợp; khi viết script, chọn interpreter rõ ràng trong shebang và không trộn tùy tiện cú pháp của shell khác.

## Shell tạo đối số theo những bước nào?

Giả sử muốn tìm chuỗi `r.*t` trong `/etc/passwd`:

```sh
grep r.*t /etc/passwd
```

Shell xử lý wildcard `*` trước khi `grep` chạy. Nếu thư mục hiện tại có các tên bắt đầu bằng `r` và kết thúc bằng `t`, shell có thể thay `r.*t` bằng các tên đó. Khi ấy `grep` nhận một lệnh khác với ý định ban đầu. Hãy quote mẫu để shell chuyển nó nguyên vẹn cho `grep`:

```sh
grep -- 'r.*t' /etc/passwd
```

Mô hình đơn giản để suy nghĩ là: shell phân tích cú pháp; mở rộng biến, command substitution và arithmetic; với từ không được quote, có thể thực hiện word splitting rồi globbing; cuối cùng bỏ dấu quote dùng để điều khiển shell. Quote không được truyền nguyên như ký tự tới chương trình. Redirection cũng do shell xử lý để nối stdin/stdout/stderr trước khi command chạy.

`*`, `?`, và `[abc]` là pattern file của shell; chúng không phải regular expression. Pattern truyền cho `grep` là regular expression nên thường phải đặt trong quote. Chọn đúng nơi cần mở rộng: wildcard muốn shell xử lý thì để ngoài quote; regex hoặc dữ liệu muốn command nhận nguyên văn thì quote.

## Single quote, double quote và backslash

| Cách viết | Shell làm gì? | Dùng khi nào? |
| --- | --- | --- |
| `'literal * $name'` | Giữ nguyên các ký tự bên trong; không mở rộng biến hay wildcard. | Dữ liệu hoàn toàn literal như regex, mẫu hoặc văn bản. |
| `"$name/*.log"` | Mở rộng `$name`, nhưng giữ kết quả thành một đối số và không mở rộng `*`. | Đường dẫn có biến; phần wildcard cần đặt ngoài quote nếu muốn glob. |
| `\*` | Escape ký tự kế tiếp ngoài quote. | Một ký tự đặc biệt đơn lẻ. |

Double quote ngăn tách theo khoảng trắng và globbing nhưng vẫn cho phép một số mở rộng như `$name`, `$(command)` và `$((arithmetic))`. Single quote không thể chứa trực tiếp một dấu single quote; có thể đóng quote, escape dấu nháy rồi mở lại:

```sh
printf '%s\n' 'don'\''t split this text'
```

Trong script, `"$100"` không phải ký hiệu cho biến `$100`: shell hiểu `$1` rồi nối thêm hai ký tự `00`. Nếu muốn ghép đối số đầu với hậu tố `00`, viết `"${1}00"`; nếu muốn in đúng chuỗi `$100`, dùng single quote.

Với tên file hoặc giá trị biến, thường dùng `"$value"`. Dùng `printf '%s\n' "$value"` để in dữ liệu ổn định; `echo` có khác biệt giữa các implementation và có thể diễn giải một số chuỗi như option hoặc escape.

## Đối số script là ranh giới cần giữ

`$1`, `$2`, … là positional parameters; `${10}` là cách rõ ràng để tham chiếu đối số thứ mười. `$#` đếm số đối số, `$0` chứa tên script, `$?` chứa status của command vừa chạy, và `$$` là process ID của shell. `shift` bỏ đối số đầu và dịch các đối số còn lại sang trái.

Khi chuyển tiếp toàn bộ đối số, dùng `"$@"`:

```sh
some_command -- "$@"
```

Chỉ thêm `--` nếu chương trình nhận lệnh có hỗ trợ dấu phân cách này.

`"$@"` tạo lại mỗi đối số ban đầu thành đúng một đối số riêng, kể cả đường dẫn có khoảng trắng và đối số rỗng. `$@` không quote có thể tách một giá trị thành nhiều từ rồi mở rộng wildcard. `"$*"` gộp mọi đối số thành một chuỗi duy nhất, nên không thay thế được `"$@"`.

Lưu status trước khi chạy lệnh khác:

```sh
if important_command; then
    printf '%s\n' 'success'
else
    status=$?
    printf 'command failed: %s\n' "$status" >&2
    exit "$status"
fi
```

Mỗi chương trình định nghĩa status của nó. Thường `0` nghĩa là thành công, nhưng `grep` trả `1` khi không tìm thấy mẫu và dùng status khác cho lỗi đọc/cú pháp. Tách “không tìm thấy” khỏi “không đọc được” theo tài liệu của command, thay vì coi mọi số khác 0 là cùng một kiểu lỗi.

## Stdout, stderr và thứ tự redirection

Một process thường nhận input qua file descriptor 0, ghi output thường vào 1, và ghi thông báo lỗi vào 2. Pipeline `a | b` nối stdout của `a` tới stdin của `b`; stderr không tự đi vào pipeline.

```sh
command >result.txt 2>&1
command 2>&1 >result.txt
```

Hai lệnh trên khác nhau. Ở lệnh đầu, stdout chuyển tới file trước, rồi stderr được nối tới nơi stdout đang trỏ — cùng file. Ở lệnh sau, stderr được nối tới stdout ban đầu trước khi stdout chuyển tới file, nên lỗi vẫn ra terminal. Thứ tự redirection là một phần hành vi, không chỉ là cách trình bày.

## Pipeline che hoặc giữ lỗi thế nào?

Theo mặc định, status của pipeline là status của command cuối. Vì vậy:

```bash
producer | transformer | consumer
```

có thể trả `0` nếu `consumer` thành công dù `producer` đã thất bại. Trong Bash, `set -o pipefail` làm status pipeline khác 0 khi có một thành phần thất bại; status là của lệnh thất bại nằm xa nhất bên phải. `pipefail` không hoàn tác dữ liệu command trước đó đã ghi và không tồn tại trong mọi `/bin/sh`.

Đừng coi `set -e` là cơ chế kiểm lỗi đầy đủ. Hành vi của nó phụ thuộc vào vị trí lệnh trong `if`, `while`, `&&`, `||`, pipeline và function. Với các bước có thể xóa, ghi đè hoặc công bố dữ liệu, viết nhánh kiểm tra rõ ràng và quyết định từng status có nghĩa gì.

## Command substitution và subshell

`value=$(command)` đưa stdout của command vào giá trị; Bash bỏ các newline ở cuối. Nó không phù hợp để giữ nguyên file nhị phân hoặc danh sách path tùy ý. Tránh `$(ls)` để lấy tên file: tên có thể chứa newline, và shell cần nhận các tên như những đối số riêng. Dùng glob đã quote đúng, `find -print0`/`xargs -0` hoặc `find -exec` tùy công việc.

`(cd "$directory" && command)` chạy trong subshell; thay đổi directory/biến trong subshell không làm đổi shell cha. `cd "$directory" && command` trong cùng shell giữ thay đổi directory nếu thành công. Dấu chấm `.` dùng để source file: code chạy trong shell hiện tại và có thể sửa environment; chỉ source file đáng tin.

Here document `<<EOF` chuyển nhiều dòng vào stdin và thường vẫn mở rộng biến; `<<'EOF'` giữ nội dung literal. Dùng quote marker theo việc nội dung có cần mở rộng hay không.

## Tự kiểm tra

**`grep $pattern file` có đảm bảo `grep` nhận nguyên văn `$pattern`?** Không. Quote `"$pattern"` để giữ một đối số; nếu chính nội dung pattern cần giữ nguyên, đặt literal trong single quote.

**Vì sao `"$@"` không giống `"$*"`?** Cách thứ nhất giữ từng đối số; cách thứ hai gộp chúng thành một đối số.

**`a | b` thất bại nếu `a` lỗi nhưng `b` trả 0?** Không nhất thiết. Bash cần `pipefail` hoặc xử lý status riêng.

**`2>&1 >file` và `>file 2>&1` giống nhau?** Không. Redirection được áp dụng theo thứ tự từ trái sang phải.

## Đọc tiếp

[Shell script đáng tin cậy: quoting, lỗi và cleanup](../shell-scripting-reliability/) áp dụng những quy tắc này vào kiểm tra input, status, file tạm và signal.

## Tài liệu tham khảo

- [Bash Reference Manual: quoting](https://www.gnu.org/s/bash/manual/html_node/Quoting.html), [shell expansions](https://www.gnu.org/s/bash/manual/html_node/Shell-Expansions.html), and [special parameters](https://www.gnu.org/s/bash/manual/html_node/Special-Parameters.html)
- [Bash Reference Manual: pipelines](https://www.gnu.org/s/bash/manual/html_node/Pipelines.html) and [redirections](https://www.gnu.org/s/bash/manual/html_node/Redirections.html)
