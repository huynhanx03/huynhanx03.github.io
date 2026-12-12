---
title: "Shell, stream và pipeline trên Linux"
category: "Operating System"
tags: ["linux", "shell", "pipeline", "stdin"]
description: "Hiểu shell điều phối process, ba stream chuẩn, redirection và cách pipe nối lệnh."
updated: 2026-10-28
translationKey: "operating-system/shell-streams-and-pipelines"
---

Shell là chương trình nhận lệnh, phân tích cú pháp và khởi chạy process; nó không phải kernel. Bash, zsh và `/bin/sh` có cú pháp/khả năng khác nhau. Lệnh `cd` thường là builtin vì shell cần đổi working directory của chính mình; nếu là process con riêng thì thay directory của child không đổi directory shell cha.

## Ba stream chuẩn

Mỗi process thường bắt đầu với file descriptor 0 cho stdin, 1 cho stdout và 2 cho stderr. Chúng thường trỏ tới terminal, nhưng shell có thể chuyển chúng sang file, pipe hoặc một đối tượng khác trước khi chạy lệnh.

Nếu chạy `cat` không có tên file, nó đọc từ stdin rồi chép dữ liệu ra stdout. Trong terminal, Ctrl-D ở dòng rỗng báo EOF cho lần đọc; đó không phải signal. Ctrl-C thường khiến terminal gửi `SIGINT` tới foreground process group. Vì hai thao tác làm việc khác nhau, một chương trình đang đợi input có thể phản ứng khác với chương trình cần bị ngắt.

```sh
command < input.txt > output.txt 2> errors.log
```

`>` mở file đích để ghi và thường cắt file cũ ngay trước khi command chạy; `>>` nối thêm. Dùng nhầm có thể mất dữ liệu. `2>&1` sao chép đích hiện tại của stdout sang stderr, vì vậy thứ tự redirection quan trọng:

```sh
command >all.log 2>&1   # stdout và stderr cùng vào file
command 2>&1 >out.log   # stderr vẫn đi tới stdout ban đầu
```

Đọc `2>&1` như “làm cho descriptor 2 trỏ tới nơi descriptor 1 đang trỏ lúc này”, không phải “luôn gộp mọi output sau này”.

## Pipeline

```sh
grep "ERROR" app.log | sort | uniq -c
```

Pipe nối stdout của process bên trái vào stdin bên phải. Kernel duy trì buffer giới hạn; nếu consumer chậm, producer có thể bị block. Các lệnh trong pipeline thường là process riêng, nên shell chờ và thu nhận trạng thái theo quy tắc của nó.

Pipeline giúp ghép công cụ nhỏ, nhưng cần để ý quoting, exit status và input rỗng. Bash mặc định trả status của command cuối. Với `set -o pipefail`, status là status khác 0 nằm ngoài cùng bên phải, hoặc 0 nếu tất cả thành công. Pipeline có thể truyền 0 byte mà vẫn thành công; nội dung và status trả lời hai câu hỏi khác nhau.

Khi gặp pipeline lạ, chạy từng bước với một mẫu nhỏ, kiểm tra mỗi bước nhận gì và xuất gì, rồi mới ghép lại. `head` hoặc `less` có thể giới hạn thứ người dùng nhìn thấy, nhưng việc pipe output vào một công cụ không tự động khiến công cụ đó chỉ xử lý một phần input.

## Quoting và expansion

Shell có thể mở rộng biến, glob, command substitution và tách từ trước khi chạy lệnh. `"$file"` thường giữ khoảng trắng trong một giá trị path; `$file` không quote có thể bị word splitting/globbing. Single quotes giữ nội dung nguyên văn theo quy tắc shell.

Không ghép input không tin cậy vào chuỗi shell để chạy. Dùng API process với argv riêng trong ngôn ngữ ứng dụng; trong script, quote biến và kiểm tra input.

## Exit status

Mã 0 thường nghĩa thành công; nonzero báo kết quả khác hoặc lỗi theo hợp đồng chương trình. `&&` chỉ chạy lệnh sau khi lệnh trước thành công; `||` dùng nhánh lỗi. Đọc stderr và exit code thay vì chỉ nhìn output.

## Lần theo một pipeline bằng descriptor

Với `grep ERROR app.log | sort > result.txt 2> sort.err`, shell mở file đích cho `sort`, tạo pipe, rồi khởi chạy các command. `grep` ghi những dòng khớp vào đầu pipe; `sort` đọc từ đầu kia và ghi kết quả vào `result.txt`. Chỉ stderr của `sort` được chuyển vào `sort.err`; stderr của `grep` vẫn dùng đích ban đầu. Nếu `grep` không tìm thấy dòng nào, `result.txt` có thể rỗng nhưng `sort` vẫn kết thúc thành công. Nếu cần biết bước tìm kiếm thất bại, đọc status toàn pipeline với `pipefail`.

## Tóm tắt

- Shell phân tích lệnh và tạo process; kernel quản lý process đó.
- stdin/stdout/stderr là file descriptor có thể chuyển hướng.
- Pipe nối stream qua buffer; lỗi giữa pipeline có thể bị che nếu không cấu hình.
- Quoting ngăn shell tách/expand dữ liệu ngoài ý muốn.
- Exit status là một phần hợp đồng của lệnh.
- EOF từ terminal và signal ngắt là những sự kiện khác nhau.

## Tự kiểm tra

**`cd` là process con đổi thư mục cho shell?** Thường là builtin để đổi state của shell hiện tại.

**`2>&1` ở mọi vị trí đều giống nhau?** Không; thứ tự redirection ảnh hưởng đích được sao chép.

**Pipe truyền file trực tiếp giữa hai chương trình?** Nó nối stream qua kernel buffer.

**`command >out 2>&1` có giống `command 2>&1 >out` không?** Không. Ở biểu thức thứ hai, stderr đã sao chép đích stdout cũ trước khi stdout đổi sang `out`.

**Pipeline in ra file rỗng có chắc là đã lỗi?** Không. Có thể không có dòng nào khớp; hãy kiểm tra cả status và nội dung.

## Đọc tiếp

Script shell là chương trình có biến, điều kiện và lỗi; cần viết an toàn hơn một dòng lệnh tương tác.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 2, tr. 12–15 và 28–30: shell, stdin/stdout/stderr, pipeline, redirection và error messages.
- [Bash manual: redirections](https://www.gnu.org/software/bash/manual/html_node/Redirections.html) và [pipeline execution](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html).
