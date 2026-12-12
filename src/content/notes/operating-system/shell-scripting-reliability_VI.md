---
title: "Shell script đáng tin cậy: quoting, lỗi và cleanup"
category: "Operating System"
tags: ["linux", "shell scripting", "automation"]
description: "Viết script có kiểm tra lỗi, quoting và cleanup rõ ràng, tránh các bẫy khi chạy tự động."
updated: 2026-10-28
translationKey: "operating-system/shell-scripting-reliability"
---

Một job đọc log phải phân biệt ba tình huống: tìm thấy dòng lỗi, không có dòng lỗi, và không đọc được log. Nếu gom cả hai trường hợp sau thành “không có lỗi”, job có thể báo hệ thống khỏe trong lúc mất quyền đọc dữ liệu. Viết script đáng tin bắt đầu bằng hợp đồng đầu vào, đầu ra và trạng thái thất bại như vậy.

Bài dùng Bash cho `pipefail` và ví dụ trap; các kết quả bên dưới là dự kiến theo quy tắc shell, không phải log từ một lần chạy. [Quoting và pipeline](/vi/notes/operating-system/shell-quoting-exit-status-pipelines/) giải thích nền về đối số và luồng chuẩn.

## Chọn interpreter trước khi chọn option

```bash
#!/usr/bin/env bash
set -u
set -o pipefail
```

Shebang có hiệu lực khi kernel thực thi trực tiếp file; file phải có quyền đọc và execute, chẳng hạn dùng `chmod 700 script` nếu chỉ owner được chạy. Có thể gọi `./script` hoặc đường dẫn đầy đủ; chỉ gọi `script` nếu thư mục chứa nó nằm trong `PATH`. `env bash` tìm Bash theo `PATH`, nên tính tiện dụng đi kèm phụ thuộc vào môi trường gọi. Khi chạy `sh script`, chính `sh` được chọn; dòng shebang không chuyển nó sang Bash. Không giả định `/bin/sh` là Bash hoặc có mọi Bash option.

`-u` phát hiện nhiều lần dùng biến chưa được đặt; với tham số tùy chọn, `${1:-}` cung cấp giá trị mặc định thay vì truy cập `$1` chưa tồn tại. `pipefail` làm status pipeline bằng status khác 0 của lệnh nằm xa nhất bên phải, hoặc 0 nếu tất cả thành công. Nó không hoàn tác dữ liệu đã ghi.

Ta có thể thêm `set -e`, nhưng phải hiểu ngữ cảnh. Một lệnh thất bại trong điều kiện `if`, nhiều vị trí trong `&&`/`||`, hoặc trước lệnh cuối pipeline không tự làm shell thoát theo cùng một cách. Đặc biệt, nếu gọi function như điều kiện `if`, `-e` có thể bị bỏ qua trong cả thân function. Vì vậy, mỗi bước quyết định dữ liệu cần kiểm tra status rõ ràng; chuỗi `set -euo pipefail` không thay cho thiết kế lỗi. [bash(1): set](https://man7.org/linux/man-pages/man1/bash.1.html) mô tả các ngoại lệ này.

## Giữ đối số là dữ liệu

Giả sử script nhận đúng hai đối số: `"logs/app west.log"` và chuỗi rỗng `""`. Khi dùng `"$@"`, command con vẫn nhận đúng hai đối số đó. Dùng `$@` không quote có thể tách đường dẫn thành hai từ và làm mất đối số rỗng. `$#` đếm đối số; `$0` cho tên script; `$1`, `$2` lấy từng giá trị. `shift` bỏ đối số đầu và dịch phần còn lại, nên chỉ shift khi `$#` còn lớn hơn 0.

```bash
if [ "$#" -ne 1 ]; then
    printf 'usage: %s LOGFILE\n' "$0" >&2
    exit 2
fi
logfile=$1
```

`[` là command (thường là builtin), nên khoảng trắng phân tách các đối số của nó và `]` phải là đối số cuối. `=` so sánh chuỗi, `-eq` so sánh số nguyên: `01` và `1` khác nhau như chuỗi nhưng bằng nhau như số. Với đầu vào tùy ý, xác minh nó là số trước khi dùng phép so sánh số. `-f`, `-d`, `-r` lần lượt kiểm tra file thường, directory và khả năng đọc; một kiểm tra quyền thành công chưa bảo đảm thao tác sau sẽ thành công nếu trạng thái đổi giữa hai bước.

Để duyệt một directory trong Bash mặc định:

```bash
for file in "$directory"/*.log; do
    [ -e "$file" ] || continue
    process_one "$file" || exit 1
done
```

Quote phần directory nhưng giữ `*.log` ngoài quote để nó còn là glob. Nếu không match, Bash mặc định giữ pattern nguyên dạng; `-e` bỏ qua giá trị ấy. Ví dụ xử lý file tồn tại, không nhằm phát hiện symbolic link bị đứt; `nullglob` hay `failglob` sẽ thay đổi cách xử lý trường hợp rỗng. Dùng `--` khi command hỗ trợ để tên bắt đầu bằng `-` không bị hiểu thành option.

Không biến danh sách file thành chuỗi bằng `$(ls ...)`. Tên có thể chứa cả khoảng trắng lẫn newline. Với GNU `find`/`xargs`, delimiter NUL giữ ranh giới tên:

```bash
find ./logs -type f -name '*.log' -print0 | xargs -0 -r file --
```

`-r` ở đây là GNU extension để không gọi `file` khi đầu vào rỗng. Cách khác là `find ./logs -type f -name '*.log' -exec file -- {} +`, gom nhiều tên vào mỗi lần gọi trong giới hạn đối số hệ thống. Mỗi tool vẫn có thể thất bại; tên được truyền đúng chưa bảo đảm xử lý thành công.

## Theo dõi status trước khi nó bị ghi đè

Giả sử GNU grep đọc log và tìm mẫu `ERROR`:

```bash
if grep -e 'ERROR' -- "$logfile"; then
    printf '%s\n' 'matching lines were printed'
else
    status=$?
    case "$status" in
        1) printf '%s\n' 'no matching lines' ;;
        *) printf 'cannot inspect log (status %s)\n' "$status" >&2
           exit "$status" ;;
    esac
fi
```

Không dùng `-q` ở ví dụ này: ta muốn đọc và in dòng match, đồng thời không dùng chế độ quiet vốn có thể báo thành công khi đã có match dù sau đó gặp lỗi. Trong nhánh `else`, phép gán `status=$?` phải đi trước command ghi log khác. Nếu `grep` trả 2 nhưng ta chạy `printf 'checking...\n'` trước, `$?` thường trở thành 0 của `printf`; bằng chứng lỗi đã bị thay.

`if` chọn nhánh theo status 0/khác 0. `case` chọn nhánh bằng pattern chuỗi. `a && b || c` không hoàn toàn tương đương `if a; then b; else c; fi`: nếu `a` thành công nhưng `b` thất bại, `c` vẫn chạy. `while command; do ...; done` cũng kiểm tra status ở mỗi lượt; `for` duyệt các giá trị đã mở rộng. Đây là hai mô hình lặp khác nhau.

`case` thường dễ đọc hơn một chuỗi `elif` khi phân loại option hoặc tên lệnh:

```bash
case ${1:-} in
    --help) show_help; exit 0 ;;
    --output=*) output=${1#--output=} ;;
    *) printf 'unknown option: %s\n' "${1:-}" >&2; exit 2 ;;
esac
```

Quote dữ liệu sau khi shell đã chọn nhánh; pattern ở bên trái của `)` được dùng để khớp, nên `*` tại đó có nghĩa wildcard có chủ đích.

## File tạm có vòng đời cụ thể

Job có thể cần giữ kết quả trung gian trước khi phát ra stdout. Ví dụ sau tạo directory riêng, ghi báo cáo vào trong đó và dọn khi shell thoát. Giả định GNU `mktemp`, Bash và đầu vào là log văn bản; mẫu gồm một directory cha tin cậy `/tmp` với quyền thông thường.

```bash
#!/usr/bin/env bash
set -u
if [ "$#" -ne 1 ]; then
    printf 'usage: %s LOGFILE\n' "$0" >&2
    exit 2
fi
workdir=$(mktemp -d /tmp/log-report.XXXXXX) || exit 1
cleanup() {
    rc=$?
    trap - EXIT
    rm -rf -- "$workdir"
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if grep -e 'ERROR' -- "$1" > "$workdir/report"; then
    :
else
    rc=$?
    [ "$rc" -eq 1 ] || exit "$rc"
fi
cat -- "$workdir/report" || exit 1
```

Theo dõi state: sau `mktemp`, `workdir` chỉ tới directory vừa được tạo riêng. Trước `grep`, shell mở file `report`; nếu `grep` không có match, status 1 được chấp nhận và file rỗng là báo cáo hợp lệ. Nếu không đọc được log, status lỗi đi vào `exit`, kích hoạt cleanup. `cleanup` lưu status gốc trước `rm`, nên dọn thành công không biến job thất bại thành thành công. Nếu `cat` lỗi khi ghi stdout, script thoát khác 0 và vẫn dọn.

Trap `INT`/`TERM` thoát theo quy ước status 128 + số signal trên Linux; trap `EXIT` lo dọn một chỗ. Dùng tên `$workdir` trong function nên nó được mở rộng khi function chạy. Tên này chỉ nhận từ `mktemp` thành công, không từ path tùy ý của caller. `mktemp -u` chỉ sinh tên, không tạo đối tượng, nên không thay được bước cấp directory an toàn. [GNU mktemp](https://www.gnu.org/software/coreutils/manual/html_node/mktemp-invocation.html) giải thích sự khác biệt.

Cleanup vẫn có giới hạn: `SIGKILL`, mất điện hoặc kernel crash không cho shell chạy trap; lỗi xóa có thể để lại file. Không thay `$workdir` bằng biến cấu hình tùy ý rồi mặc định rằng `rm -rf` đã an toàn. Một tên tạm ghép từ `$$` có thể đoán được và bị process khác chiếm trước. `trap` cũng không tạo transaction: dữ liệu đã được command khác gửi ra mạng hoặc ghi nơi khác không tự hoàn tác. [Bash builtins](https://www.gnu.org/s/bash/manual/html_node/Bourne-Shell-Builtins.html) mô tả vòng đời trap.

## Chạy trong shell nào quyết định state còn lại

`(cd "$directory" && process_one)` đổi directory trong subshell; khi nó kết thúc, working directory của shell cha vẫn như cũ. Dùng `&&` để command không chạy nhầm ở directory hiện tại nếu `cd` thất bại. Ngược lại, `. ./config.sh` chạy code ngay trong shell hiện tại: nó có thể đổi biến, option và directory. Chỉ source file code mà bạn tin cậy.

`exec command` thay shell bằng chương trình mới nếu thành công; không có bước quay lại script. Không trông chờ trap `EXIT` dọn sau khi chương trình được `exec` kết thúc: shell đã bị thay. Điều này hữu ích cho wrapper hoặc process chính của container khi không còn công việc cleanup thuộc shell.

`value=$(command)` giữ stdout và bỏ toàn bộ newline ở cuối; nó không phải cách giữ nguyên một file nhị phân. Here document `<<EOF` đưa khối văn bản vào stdin và vẫn mở rộng `$variable`; `<<'EOF'` giữ nội dung literal. `IFS= read -r line` đọc dòng mà không cắt khoảng trắng đầu/cuối hay diễn giải backslash; vẫn cần quyết định xử lý EOF, dòng cuối thiếu newline và input quá lớn. `basename`, `sed` và `awk` hữu ích khi chọn tên, thay văn bản hoặc lọc field; toán nguyên đơn giản có thể dùng `$((...))` thay vì gọi `expr` cho mỗi phép tính.

Nếu kết quả command substitution quyết định nhánh tiếp theo, kiểm tra status ngay: `value=$(command)` thường nhận status của `command`, nhưng phép gán hay command tiếp theo có thể khiến `$?` không còn là bằng chứng bạn định kiểm tra. Stdout được giữ trong bộ nhớ, còn stderr vẫn đi ra nơi hiện tại trừ khi redirect. Đừng dùng substitution để chuyển một danh sách tên file tùy ý; delimiter newline không thể phân biệt tên có newline với ranh giới giữa hai tên.

## Chạy lại, chạy chồng và chọn công cụ

Nếu job tạo ba file rồi lỗi ở file thứ tư, lần chạy sau phải biết giữ, thay hoặc xóa ba file trước. Ghi log từng bước và exit status giúp chẩn đoán; lock giúp tránh hai instance cùng sửa state, nhưng không tự tạo idempotency. Xác định state đích trước khi thêm retry. Khi logic có dữ liệu lồng nhau, transaction, retry nhiều nhánh hay quy tắc Unicode phức tạp, dùng Python/Go/Rust và parser phù hợp thay vì tự parse JSON bằng regex. Shell có lợi khi ghép các chương trình đã làm tốt công việc của chúng.

## Thử thay một điều kiện

**1. Log không tồn tại.** Đoạn báo cáo có in “no matching lines” rồi trả 0 không? Không. `grep` trả lỗi khác 1, script thoát với status đó và dọn directory. Việc không có báo cáo khác với báo cáo hợp lệ nhưng rỗng.

**2. Thêm `printf 'finished\n'` vào đầu nhánh `else` trước `rc=$?`.** Vì sao sai? Status được lưu sẽ là status của `printf`; nó không còn mô tả `grep`. Lưu trước rồi mới log.

**3. Thay `cat` bằng `exec cat` để tiết kiệm process.** Ai dọn directory khi `cat` thành công? Không còn shell thực hiện trap `EXIT` sau đó. Giữ shell cho cleanup, hoặc chuyển quyền quản lý directory cho một cơ chế khác.

**4. Job bị `SIGKILL` sau khi tạo báo cáo.** Có thể hứa không còn file tạm không? Không. Trap không chạy được; cần chính sách dọn file cũ riêng nếu hệ thống cần bảo đảm vận hành đó.

## Nguồn đối chiếu

- Brian Ward, *How Linux Works*, 3rd ed., chương 11, tr. 291–313: quoting, đối số, status, test, loop, command substitution, file tạm, here document, exec và subshell. Các ví dụ được xây lại, có kiểm tra lỗi rõ hơn; đây không phải bản dịch chương sách.
- [Bash command substitution](https://www.gnu.org/s/bash/manual/html_node/Command-Substitution.html) — giữ stdout và bỏ newline cuối.
- Tài liệu GNU/Bash liên kết trong bài được đối chiếu ngày 2026-10-28. Các command minh họa chưa được chạy trong lượt biên tập này.
