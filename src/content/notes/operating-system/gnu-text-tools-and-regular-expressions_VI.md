---
title: "grep, sed, awk và xử lý văn bản theo luồng"
category: "Operating System"
tags: ["linux", "command-line", "text-processing"]
description: "Chọn công cụ lọc, thay thế và xử lý cột phù hợp; hiểu regex cơ bản cùng giới hạn của pipeline text."
updated: 2026-10-29
translationKey: "operating-system/gnu-text-tools-and-regular-expressions"
---

Unix thường kết hợp chương trình nhỏ qua stdin và stdout. `grep` chọn dòng, `sed` biến đổi luồng, `awk` xử lý bản ghi và trường. Các lệnh này cũng minh họa một nguyên tắc làm việc: bắt đầu từ câu hỏi nhỏ, chọn công cụ có đầu vào/đầu ra rõ, rồi kiểm tra kết quả ở từng bước.

## Lọc với grep

`grep -n` thêm số dòng, `-i` bỏ phân biệt hoa thường, `-v` đảo điều kiện và `-E` dùng extended regular expression. Regex mô tả mẫu trong văn bản; nó không tự hiểu cú pháp lồng nhau như JSON, HTML hay ngôn ngữ lập trình.

Ký tự regex thường đồng thời có ý nghĩa trong shell, vì thế quote mẫu: `grep -E 'error|failed' app.log`. Dùng `-F` khi cần chuỗi cố định, tránh regex không cần thiết.

Với GNU `grep`, mã thoát cho biết kết quả tìm kiếm: `0` nghĩa là có ít nhất một dòng khớp, `1` nghĩa là không có dòng nào khớp, còn `2` thường báo lỗi như không đọc được file. Vì vậy, “không tìm thấy” là một kết quả bình thường, không đồng nghĩa file bị lỗi. Nếu dùng `grep` trong script có `set -e`, hãy xử lý trường hợp không khớp có chủ ý; [bài về status và pipeline](/vi/notes/operating-system/shell-quoting-exit-status-pipelines/) giải thích vì sao lệnh trả mã khác 0 có thể làm script dừng.

## Biến đổi với sed

`sed 's/old/new/g'` thay các khớp trên mỗi dòng. Mặc định sed xử lý theo dòng, nên pattern đa dòng cần tùy chọn/cách viết phù hợp. `sed -i` sửa file tại chỗ và cú pháp khác nhau giữa GNU/BSD; tạo backup hoặc ghi ra file mới khi dữ liệu quan trọng.

## Trường với awk

Awk chia dòng thành trường theo separator, mặc định là khoảng trắng. `$1`, `$2` là trường; `$0` là toàn dòng. Có thể lọc bằng điều kiện rồi in kết quả, ví dụ `awk '$3 > 100 { print $1, $3 }'`. Nếu dữ liệu chứa dấu phẩy có quote hoặc trường đa dòng, CSV parser đúng chuẩn an toàn hơn awk mặc định.

Với GNU `awk` từ phiên bản 5.3, có thể dùng `gawk --csv` để đọc CSV theo quy tắc có quote và dấu phẩy bên trong trường. Đây là tính năng của một triển khai cụ thể, không phải option mà mọi chương trình tên `awk` đều có. Khi bật chế độ này, đừng tự đặt `FS` hoặc `RS` như lúc đọc bản ghi văn bản thông thường; chế độ CSV tự quyết định ranh giới trường và bản ghi.

## Theo một log từ lọc đến thống kê

Giả sử `service.log` có bốn dòng dưới đây. Ta muốn xem cảnh báo và lỗi, che một token trước khi chia sẻ log, rồi đếm riêng số lỗi.

```text
10:02 INFO worker=2 api started
10:03 ERROR worker=2 token=ab12 database unavailable
10:04 WARN worker=2 retry in 1s
10:05 ERROR worker=1 disk full
```

Trước hết, `grep` chọn các dòng có từ trạng thái đứng riêng:

```sh
grep -nE '(^|[[:space:]])(ERROR|WARN)([[:space:]]|$)' service.log
```

Với đúng dữ liệu trên, kết quả dự kiến là:

```text
2:10:03 ERROR worker=2 token=ab12 database unavailable
3:10:04 WARN worker=2 retry in 1s
4:10:05 ERROR worker=1 disk full
```

`-n` thêm số dòng; `-E` cho phép nhóm và phép chọn `ERROR|WARN`. Hai đầu `[[:space:]]` ngăn mẫu khớp một từ dài hơn như `ERROR_CODE`. Dấu nháy đơn để shell chuyển nguyên mẫu cho `grep`, thay vì diễn giải ký tự của nó trước.

Nếu cần che token nhưng giữ log gốc, `sed` có thể tạo một luồng đã biến đổi:

```sh
sed -E 's/(token=)[^[:space:]]+/\1[REDACTED]/g' service.log
```

Với dữ liệu giả định, kết quả dự kiến là:

```text
10:02 INFO worker=2 api started
10:03 ERROR worker=2 token=[REDACTED] database unavailable
10:04 WARN worker=2 retry in 1s
10:05 ERROR worker=1 disk full
```

`sed` in cả bốn dòng ra stdout và không sửa file đầu vào ở đây. Mẫu chỉ nhận token không có khoảng trắng, nên không phải cách che bí mật đáng tin cậy cho mọi định dạng log; `sed -i` còn thay đổi file tại chỗ và cú pháp của nó khác giữa GNU với BSD.

Cuối cùng, `awk` dùng trường thứ hai để đếm lỗi và in thời gian cùng worker:

```sh
awk '$2 == "ERROR" { errors++; print $1, $3 }
     END { print "error_count", errors + 0 }' service.log
```

Theo dữ liệu giả định, kết quả dự kiến là:

```text
10:03 worker=2
10:05 worker=1
error_count 2
```

Mặc định, `awk` xem một dòng là một record và các chuỗi khoảng trắng liên tiếp là ranh giới field; vì vậy `$1` là thời gian, `$2` là mức log, còn `$3` là worker. Khối `END` chỉ chạy sau khi đã đọc hết đầu vào; `errors + 0` giúp in số 0 nếu không có dòng lỗi.

Ba lệnh đang trả lời ba câu hỏi khác nhau: `grep` chọn dòng theo mẫu, `sed` thay nội dung trên luồng, còn `awk` áp điều kiện lên các trường rồi tổng hợp trạng thái. Có thể nối chúng bằng pipe, nhưng mỗi bước chỉ hiểu cấu trúc mà ta đã chỉ rõ. Khi định dạng thay đổi — chẳng hạn log chuyển sang JSON hoặc CSV có dấu phẩy trong chuỗi quote — hãy dùng parser hiểu định dạng đó thay vì cố kéo dài một regex.

## Giữ pipeline dễ kiểm tra

Một pipeline nên có bước rõ ràng, xử lý encoding và lỗi đọc file. `sort`, `uniq`, `cut`, `tr`, `head` và `tail` bổ trợ các thao tác phổ biến, nhưng các lệnh dòng không thay thế parser có hiểu schema. Với tên file tùy ý hoặc binary, đừng giả định dữ liệu là các dòng text sạch.

## Chọn công cụ tìm và xem dữ liệu

`find /var/log -name '*.log' -print` duyệt filesystem tại thời điểm chạy. `find` có thể lọc theo tên, loại file, tuổi hoặc thuộc tính khác; pattern phải được quote để shell không mở rộng trước. `locate app.conf` thường tra một index dựng trước, nên chạy nhanh nhưng có thể chưa thấy file mới hoặc vẫn nhắc tới path đã xóa.

`head file` đọc phần đầu, `tail file` đọc phần cuối; `tail -n 50` đổi số dòng. `sort` sắp theo thứ tự từ vựng theo locale hiện tại, còn `sort -n` dùng thứ tự số; `sort -r` đảo thứ tự. `uniq -c` chỉ gộp các dòng trùng nhau liền kề, vì vậy thường cần `sort | uniq -c`. `diff -u old new` cho thấy vùng khác nhau theo ngữ cảnh, dễ gửi cho người khác hoặc đọc từng thay đổi.

`file path` đoán định dạng từ nội dung và metadata; đây là nhận định của công cụ, không phải xác thực an toàn hay bảo đảm mọi byte đều hợp lệ. `less` mở output theo trang, cho phép tìm tiến/lùi và thoát bằng `q`; nếu hệ tối giản không có `less`, có thể thử `more`.

## Dùng tài liệu và đọc lỗi như dữ liệu

`man ls` mở tài liệu tham khảo cho lệnh. Nhiều tên có nhiều trang man: `man 1 passwd` là chương trình, còn `man 5 passwd` mô tả định dạng file. `man -k sort` tìm theo từ khóa; `command --help` thường đưa tóm tắt option; `info command` có thể chứa tài liệu dài hơn; package cũng có thể đặt tài liệu trong `/usr/share/doc`.

Khi command lỗi, đọc theo cấu trúc **chương trình → path/tài nguyên → nguyên nhân**. `No such file or directory` có thể chỉ một thành phần path thiếu; `Not a directory` chỉ một thành phần giữa đường là file thường; `Permission denied` liên quan quyền hoặc policy; `No space left on device` có thể là block hoặc inode đã cạn; `Segmentation fault` thường là chương trình truy cập sai bộ nhớ, không phải lỗi cú pháp shell. Tìm lỗi đầu tiên trước vì thông báo sau có thể là hậu quả dây chuyền. Warning cho biết điều kiện đáng chú ý nhưng process có thể vẫn tiếp tục.

## Chọn đúng lớp mẫu

Glob được shell áp dụng lên tên file trước khi command chạy; regex được `grep`/`sed`/`awk` hiểu như mẫu trong nội dung. Ví dụ `*.log` có thể được shell đổi thành danh sách path, còn `'.*\.log'` được `grep -E` dùng để so khớp từng dòng. Quote không làm hai loại mẫu giống nhau; nó chỉ quyết định phần nào shell được phép diễn giải.

## Tự kiểm tra

**Regex có phải parser tổng quát cho mọi định dạng lồng nhau?** Không.

**`grep -F` phù hợp lúc nào?** Khi tìm chuỗi literal.

**Awk mặc định parse CSV có quote đúng chuẩn không?** Không.

**Vì sao `sort file | uniq -c` thường dùng được còn `uniq -c file` có thể bỏ sót nhóm?** `uniq` chỉ gộp các dòng giống nhau đứng liền nhau; `sort` đặt những dòng giống nhau cạnh nhau trước.

**`locate` không tìm thấy file mới chứng minh file chưa tồn tại?** Không. Index của nó có thể chưa được cập nhật; `find` quét cây tại lúc chạy.

**`Permission denied` có luôn nghĩa file cuối thiếu quyền đọc?** Không. Có thể thiếu quyền traverse ở directory cha, sai danh tính process hoặc gặp policy/mount khác.

**Nếu không có dòng nào chứa `ERROR` hoặc `WARN`, GNU `grep` trả mã gì?** `1`: không có dòng khớp. Đó không phải lỗi đọc; mã `2` thường báo lỗi thật. Script có thể coi “không có cảnh báo” là nhánh xử lý bình thường.

**Một field CSV có nội dung `"disk full, retry later"` có thể đọc đúng bằng `awk -F,` không?** Không. Dấu phẩy bên trong quote vẫn thuộc cùng một field, và CSV còn có thể chứa newline bên trong field. Dùng `gawk --csv` nếu phiên bản và môi trường đã xác nhận hỗ trợ, hoặc dùng thư viện CSV phù hợp.

## Đọc tiếp

Các công cụ archive nén và đóng gói cũng thường nối thành pipeline; cần phân biệt lưu trữ, nén và mã hóa.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 2, tr. 19–21, 26–30: `grep`, `less`, `find`, `locate`, `head`, `tail`, `sort`, `diff`, `file`, trang trợ giúp và chẩn đoán lỗi.
- [GNU Grep manual: regular expressions](https://www.gnu.org/software/grep/manual/html_node/Regular-Expressions.html) và [exit status](https://www.gnu.org/s/grep/manual/html_node/Exit-Status.html) — cú pháp `-E` và kết quả 0/1/2.
- [GNU sed manual: substitution command](https://www.gnu.org/software/sed/manual/sed.html#The-s-Command) — cách `s/regexp/replacement/flags` hoạt động.
- [GNU Awk manual: default field splitting](https://www.gnu.org/software/gawk/manual/html_node/Default-Field-Splitting.html), [CSV records](https://www.gnu.org/software/gawk/manual/html_node/Comma-Separated-Fields.html), [feature history](https://www.gnu.org/software/gawk/manual/html_node/Feature-History.html) — whitespace mặc định và CSV mode có từ gawk 5.3.
- [GNU Coreutils manual](https://www.gnu.org/software/coreutils/manual/coreutils.html) và [GNU Bash manual](https://www.gnu.org/software/bash/manual/bash.html).
