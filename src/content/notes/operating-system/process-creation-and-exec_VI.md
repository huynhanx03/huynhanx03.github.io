---
title: "Tạo process: fork, exec và wait"
category: "Operating System"
tags: ["process", "fork", "exec", "unix"]
description: "Hiểu ba thao tác tạo, thay chương trình và thu nhận kết quả tiến trình trong mô hình Unix."
updated: 2026-10-29
translationKey: "operating-system/process-creation-and-exec"
---

Trong Unix-like systems, tạo process thường được dạy qua ba thao tác: `fork` tạo process con từ trạng thái của parent; `exec` thay image đang chạy bằng chương trình khác; `wait` giúp parent thu nhận trạng thái kết thúc của child. Chúng là các API theo họ Unix, không phải quy tắc của mọi hệ điều hành.

## `fork`: tạo một nhánh thực thi mới

Sau `fork`, parent và child tiếp tục chạy từ điểm sau lời gọi. Chúng nhận giá trị trả về khác nhau để phân biệt vai trò: parent nhận PID child, child nhận 0; lỗi thường được báo riêng. Hai process có không gian địa chỉ logic riêng dù ban đầu nội dung có thể được chia sẻ vật lý nhờ copy-on-write.

File descriptor được kế thừa theo quy tắc hệ điều hành và thường cùng tham chiếu tới open file description, nên offset hoặc trạng thái file có thể được chia sẻ. Đây là chi tiết dễ gây bất ngờ nếu giả định child nhận bản sao độc lập hoàn toàn của mọi tài nguyên.

```c
pid_t pid = fork();
if (pid < 0) {
    /* xử lý lỗi */
} else if (pid == 0) {
    /* child */
} else {
    /* parent: pid là PID child */
}
```

Đây là mã C minh họa, cần header và xử lý lỗi đúng trong chương trình thật. Sau `fork`, không nên giả định thứ tự chạy giữa parent và child nếu không có đồng bộ.

### Theo hai nhánh sau `fork`

Giả sử parent có PID 4200 và `fork` tạo child có PID 4201. Cùng một dòng lệnh được tiếp tục ở cả hai process, nhưng giá trị trả về giúp mỗi bên biết mình đang ở nhánh nào:

| Process | Giá trị `fork` trả về | Việc có thể làm tiếp |
| --- | ---: | --- |
| Parent 4200 | 4201 | In `P`, rồi tiếp tục công việc của parent |
| Child 4201 | 0 | In `C`, rồi tiếp tục công việc của child |

Nếu không đồng bộ, cả hai thứ tự `P` rồi `C` và `C` rồi `P` đều có thể xảy ra. Gọi `wait` trước khi parent in phần tiếp theo sẽ buộc phần đó đợi child kết thúc; `wait` tạo quan hệ thứ tự này, chứ không chọn process nào được CPU chạy trước sau `fork`.

Nếu process có nhiều thread, child chỉ giữ lại thread gọi `fork`; trạng thái mutex do thread khác giữ có thể bị sao chép thành trạng thái khóa mà child không thể tự mở. Theo POSIX, trước khi gọi `exec`, child chỉ nên gọi các hàm async-signal-safe. Vì vậy đoạn giữa `fork` và `exec` cần rất ngắn; xem [`fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html).

## `exec`: thay image chương trình

Nhóm hàm `exec` nạp executable mới vào process hiện tại. PID thường giữ nguyên; code, dữ liệu và không gian địa chỉ được thay bằng image mới. Nếu `exec` thành công, nó không quay về dòng lệnh cũ. Nếu thất bại, hàm trả lỗi để chương trình hiện tại xử lý.

### Từ executable trên đĩa tới lần chạy đầu tiên

Khi tạo image mới, hệ điều hành đọc định dạng executable để dựng không gian địa chỉ: code và dữ liệu khởi tạo có thể được nạp eager trước khi chạy, hoặc được map để nạp từng page khi chương trình thật sự chạm tới. Cách nạp lazy tránh đọc trước những phần không dùng, nhưng lần chạm page đầu tiên có thể phải trả thêm độ trễ I/O. Process đã runnable vì thế không có nghĩa toàn bộ executable đã nằm trong RAM.

OS cũng chuẩn bị stack ban đầu và truyền `argc`/`argv` để chương trình biết các đối số trên command line. Stack giữ thông tin cần cho quá trình bắt đầu; vùng heap dùng cho cấp phát động có thể mở rộng khi allocator cần thêm vùng nhớ. Trong mô hình Unix, lệnh thường nhận `stdin`, `stdout` và `stderr` qua file descriptor 0, 1 và 2. Chúng thường được kế thừa từ shell, nhưng có thể đã đóng hoặc được shell thay trước khi chạy chương trình.

Sách mô tả đơn giản hóa rằng OS chuyển CPU tới `main()`. Với hosted C trên hệ Unix-like, runtime startup thường chuẩn bị môi trường rồi gọi `main`; chi tiết entry point phụ thuộc ABI và runtime. Vì vậy hãy phân biệt entry point của executable với hàm `main` mà người viết C thấy.

Kết hợp thường gặp là child `fork` rồi `exec` để chạy lệnh khác. Shell có thể thiết lập pipe, chuyển hướng file descriptor, rồi để child thực thi chương trình mục tiêu. Cách này tách việc dựng process khỏi việc chọn executable.

### Shell chuyển hướng output trước `exec` như thế nào?

Với lệnh `wc file.txt > ket-qua.txt`, shell cần mở file đích và khiến descriptor 1 của child trỏ tới file đó trước khi gọi `exec`. Trong ví dụ giáo khoa, child đóng descriptor 1 rồi `open` file; Unix cấp descriptor số nhỏ nhất đang còn trống, nên lần mở thành công có thể nhận lại số 1. Chương trình `wc` không cần biết shell đã chuyển hướng: khi ghi vào stdout, dữ liệu đi vào file.

Cách cài đặt phổ biến là dùng `dup2` để nối descriptor vừa mở vào descriptor 1, rồi đóng descriptor tạm. Dù dùng cách nào, phải kiểm tra lỗi mở/nối file trước khi `exec`. Descriptor được giữ qua `exec` trừ khi được đánh dấu close-on-exec; nhờ vậy chương trình mới tiếp tục dùng đúng stdin/stdout/stderr đã được chuẩn bị.

Pipe dùng cùng ý tưởng nhưng nối hai process: đầu ghi của pipe trở thành stdout của process trước, đầu đọc trở thành stdin của process sau. Kernel giữ dữ liệu trong hàng đợi pipe. Mỗi process phải đóng các đầu pipe mà nó không dùng; nếu còn bất kỳ tham chiếu nào tới đầu ghi, process đọc có thể không nhận EOF dù writer chính đã kết thúc. Vì `fork` sao chép descriptor tham chiếu tới cùng open file description, hai process cũng có thể chia sẻ offset của một file đã mở trước đó.

## `wait`: parent thu nhận kết quả

Khi child kết thúc, kernel giữ một lượng thông tin tối thiểu để parent biết trạng thái thoát. `wait` thường thu nhận một child trực tiếp bất kỳ; `waitpid` có thể chọn child cụ thể. Lời gọi trả về PID của child được báo trạng thái, còn exit status nằm trong giá trị status mà chương trình cần giải mã. Khi chưa có trạng thái phù hợp, lời gọi có thể chờ; tín hiệu hoặc tùy chọn của `waitpid` cũng có thể làm kết quả khác với trường hợp chờ một child đã kết thúc. Process kết thúc nhưng chưa được parent thu nhận thường được gọi là zombie — nó không còn chạy và không giữ toàn bộ không gian địa chỉ như process sống.

Parent không bắt buộc phải chờ ngay. Có thể xử lý các công việc khác rồi thu nhận child sau. Nếu parent kết thúc trước, hành vi tái gán child phụ thuộc hệ điều hành và cơ chế quản lý tiến trình.

## Vì sao API này hữu ích?

Tách `fork`, cấu hình tài nguyên, `exec` và `wait` cho phép shell kết hợp chương trình, pipeline và chuyển hướng. Mỗi child có thể nhận file descriptor đã được chuẩn bị trước khi image mới bắt đầu. Hệ điều hành vẫn cần kiểm tra quyền thực thi, môi trường và giới hạn tài nguyên.

### Bài thực hành: nối các API thành một pipeline

Viết chương trình nhỏ tạo child bằng `fork`, gọi một biến thể `exec` trong child và thu nhận trạng thái bằng `waitpid` ở parent. So sánh danh sách đối số truyền theo mảng với dạng truyền từng đối số; xác minh `exec` thành công thì child không chạy tiếp đoạn code cũ. Sau đó mở file trước `fork` để quan sát hai process kế thừa descriptor và cùng tham chiếu trạng thái mở; thêm đồng bộ để phân biệt thứ tự được bảo đảm với thứ tự tình cờ. Cuối cùng tạo hai child, nối `pipe` vào stdout/stdin và đóng các đầu pipe không dùng ở từng process, nếu không EOF có thể không tới. Đây là các phép thử để hiểu semantics Unix; chi tiết lỗi, buffering và API khả dụng phụ thuộc hệ điều hành/runtime.

Trên hệ thống khác, tạo process có thể qua API một bước hoặc cơ chế khác. Ngôn ngữ runtime cũng có thể cung cấp abstraction riêng. Khi viết code đa nền tảng, dùng API được runtime hỗ trợ thay vì giả định semantics Unix.

## Bài tập code OSTEP: hiểu process API qua tám câu hỏi

Tám câu dưới đây là phần *Coding Homework* của OSTEP, chương 5 (PDF trang 67–68). Ta lần lượt dự đoán điều chương trình phải làm, rồi giải thích vì sao. Các câu trả lời mô tả mô hình Unix/POSIX và đánh dấu riêng chỗ phụ thuộc Linux, BSD hoặc thư viện C.

### 1. Biến `x` sau `fork`

Giả sử chương trình đặt `x = 100` rồi mới gọi `fork()`. Child đọc được `100`, vì tại thời điểm tạo, trạng thái bộ nhớ của child bắt đầu giống parent. Nhưng `x` trong hai process không còn là một biến dùng chung: nếu child đổi thành `200` và parent đổi thành `300`, child thấy `200`, parent thấy `300`.

Kernel thường trì hoãn việc sao chép các trang bộ nhớ bằng copy-on-write. Ban đầu hai process có thể cùng đọc một trang vật lý; khi một bên ghi, kernel tạo bản riêng để thay đổi đó không lọt sang bên kia. Đây là tối ưu triển khai, còn quy tắc mà chương trình dựa vào là hai không gian địa chỉ độc lập. Muốn chia sẻ thay đổi, phải dùng vùng nhớ chia sẻ hoặc một cơ chế IPC khác.

### 2. Cùng ghi vào file đã mở trước `fork`

Cả parent lẫn child đều có thể dùng số file descriptor mà `open()` trả về. Sau `fork`, mỗi process có một bản sao của descriptor trong bảng descriptor riêng, nhưng hai descriptor đó trỏ tới cùng một *open file description* trong kernel. Vì vậy chúng chia sẻ file offset và các file-status flag như trạng thái append. Bản thân số descriptor và các descriptor flag thuộc từng process.

Nếu hai bên ghi đồng thời, thứ tự giữa các lần ghi phụ thuộc lịch chạy. Đừng giả sử mỗi lời gọi `printf()` hay một bản ghi logic sẽ được ghi thành một khối nguyên vẹn: thư viện có thể tách hoặc giữ dữ liệu trong buffer, và một thao tác của chương trình có thể gồm nhiều lần `write()`. Nếu thứ tự hoặc ranh giới bản ghi quan trọng, hãy đồng bộ hai process hoặc thiết kế định dạng ghi có quy tắc rõ ràng. `O_APPEND` có thể hữu ích cho vị trí ghi ở cuối file trên các hệ hỗ trợ, nhưng không thay thế giao thức đồng bộ cho nhiều bước ghi.

### 3. Cho child in `hello` trước parent mà không dùng `wait`

Chỉ gọi `fork()` rồi để child `printf("hello")` và parent `printf("goodbye")` là chưa đủ: scheduler có thể cho parent chạy trước. `sleep()` cũng không chứng minh được thứ tự.

Có thể tạo một pipe làm tín hiệu đồng bộ. Child ghi `hello` ra stdout, đẩy dữ liệu khỏi buffer bằng `fflush(stdout)` nếu dùng `printf`, rồi ghi một byte vào đầu ghi của pipe. Parent chặn ở đầu đọc cho tới khi nhận byte đó, sau đó mới ghi `goodbye`. Như vậy parent không dùng `wait()`; pipe chỉ báo rằng child đã hoàn tất bước in. Child có thể vẫn chưa kết thúc process. Khi minh họa, dùng `write()` cho cả dòng và tín hiệu cũng tránh nhầm lẫn do buffer của stdio.

### 4. Vì sao có nhiều biến thể `exec`?

Các chữ cái cho biết cách truyền đối số, cách tìm executable và cách chọn môi trường:

| Biến thể | Đối số chương trình | Tìm chương trình | Môi trường mới |
| --- | --- | --- | --- |
| `execl` | Liệt kê từng đối số | Dùng path đã chỉ định | Kế thừa `environ` |
| `execle` | Liệt kê từng đối số | Dùng path đã chỉ định | Truyền `envp` tường minh |
| `execlp` | Liệt kê từng đối số | Tìm qua `PATH` nếu tên không có `/` | Kế thừa `environ` |
| `execv` | Truyền mảng `argv` | Dùng path đã chỉ định | Kế thừa `environ` |
| `execvp` | Truyền mảng `argv` | Tìm qua `PATH` nếu tên không có `/` | Kế thừa `environ` |
| `execvP` | Truyền mảng `argv` | BSD: nhận thêm chuỗi `search_path` riêng | Kế thừa `environ` |

Mẹo nhớ: `l` là danh sách đối số, `v` là vector `argv`, `p` là tìm theo đường dẫn, còn `e` là môi trường được truyền riêng. Ví dụ `execv("/bin/ls", argv)` dùng path cụ thể; `execvp("ls", argv)` tìm `ls` trong `PATH`. Chữ `P` viết hoa trong `execvP` là một giao diện BSD nhận `search_path`; nó không phải cách viết khác của `execvpe`. `execvpe` viết thường là biến thể GNU/Linux khác, có `envp` và tìm qua `PATH`.

Các giao diện này đáp ứng những cách gọi khác nhau của shell và chương trình. Chúng đều thay image của process hiện tại; thành công thì không quay về dòng code cũ và không tạo PID mới. Nếu trả về, đó là lỗi cần xử lý.

### 5. `wait()` trả gì? Gọi `wait()` từ child thì sao?

Trong parent, `wait(&status)` chờ một child trực tiếp kết thúc. Khi thành công, nó trả PID của child vừa được thu nhận; khi lỗi, trả `-1`. Thông tin thoát được ghi vào `status`, rồi cần giải mã bằng các macro như `WIFEXITED(status)` và `WEXITSTATUS(status)` thay vì đọc số nguyên đó như một exit code đơn giản.

`wait()` chỉ chờ child của process đang gọi. Vì thế, nếu child chưa tạo child riêng, gọi `wait()` trong child sẽ thất bại với `ECHILD`; nó không chờ parent. Nếu child có con của nó thì child có thể dùng `wait()` để thu nhận những process đó.

### 6. Khi nào `waitpid()` hữu ích?

`waitpid(pid, &status, 0)` cho phép parent chờ đúng child có PID đã biết. Điều này hữu ích khi một process quản lý nhiều child và cần ghép kết quả với đúng công việc. Với `WNOHANG`, lời gọi trả về ngay nếu child chưa có trạng thái cần thu nhận; chương trình có thể tiếp tục việc khác rồi kiểm tra lại. Hãy xử lý riêng ba kết quả: PID của child, `0` trong trường hợp không chặn mà child chưa sẵn sàng, và `-1` khi lỗi.

### 7. Đóng stdout rồi gọi `printf()`

`close(STDOUT_FILENO)` đóng descriptor số 1 trong child. Đối tượng `stdout` của thư viện C vẫn tồn tại, nhưng khi cần ghi xuống hệ điều hành, nó vẫn cần descriptor đó. Vì vậy `printf()` có thể chỉ đưa chữ vào buffer trước; lúc buffer được flush, thao tác ghi thất bại vì descriptor đã đóng. Nếu flush ngay, chương trình có thể quan sát lỗi (trên Linux thường là `EBADF`).

Do buffering, không thể kết luận rằng `printf()` chắc chắn in được hoặc chắc chắn không tạo ra byte nào: kết quả nhìn thấy còn tùy thời điểm flush, cách cấu hình stdout và descriptor có được mở lại rồi tái sử dụng số 1 hay không. Muốn thí nghiệm có kết quả rõ, kiểm tra giá trị trả về và `fflush(stdout)` sau `printf()`; không xem việc chương trình chạy tiếp là bằng chứng rằng dữ liệu đã tới terminal.

### 8. Nối stdout của child này vào stdin của child kia

`pipe()` tạo hai descriptor: đầu đọc `p[0]` và đầu ghi `p[1]`. Sau đó nối đầu ghi của producer vào stdout bằng `dup2(p[1], STDOUT_FILENO)`, nối đầu đọc của consumer vào stdin bằng `dup2(p[0], STDIN_FILENO)`, rồi mỗi child gọi `exec` chương trình của mình.

```text
producer: stdout → p[1] → [hàng byte trong kernel] → p[0] → stdin :consumer
```

Sau khi `dup2`, mỗi child phải đóng các descriptor pipe gốc mà nó không cần; parent cũng đóng cả hai đầu sau khi tạo child. Nếu còn process nào giữ đầu ghi mở, consumer có thể chờ mãi vì kernel chưa thể báo EOF. Pipe là luồng byte, không tự giữ ranh giới giữa các lần ghi; consumer phải tự hiểu định dạng dữ liệu. Parent thường dùng `waitpid()` để thu nhận cả producer lẫn consumer sau khi chúng kết thúc.

Nhìn tổng thể, `fork` tạo hai nhánh có bộ nhớ riêng; descriptor được kế thừa lại có thể cùng trỏ tới một trạng thái mở; `dup2` đổi chỗ descriptor chuẩn; `exec` thay chương trình nhưng giữ các descriptor chưa đánh dấu close-on-exec; `wait`/`waitpid` thu nhận trạng thái child. Pipeline là kết quả ghép những quy tắc nhỏ đó lại với nhau.

## Tóm tắt

- `fork` tạo child và parent tiếp tục độc lập sau điểm gọi.
- Copy-on-write có thể tránh sao chép ngay toàn bộ nội dung bộ nhớ.
- `exec` thay chương trình đang chạy trong process hiện tại; thành công thì không return.
- `wait` thu nhận trạng thái child đã kết thúc.
- File descriptor và tài nguyên kế thừa có semantics cần kiểm tra.
- `waitpid` chọn child cụ thể; pipe ghép output/input giữa process qua file descriptor.

## Tự kiểm tra

**`exec` tạo PID mới?** Thông thường không; nó thay image trong process hiện tại.

**Parent và child chạy theo thứ tự cố định sau `fork`?** Không nếu không có đồng bộ.

**Zombie là process đang tiếp tục chạy nền?** Không. Nó đã kết thúc; kernel giữ trạng thái chờ được thu nhận.

## Đọc tiếp

Khi nhiều process cùng sẵn sàng, scheduler quyết định ai dùng CPU. Bài tiếp theo xây dựng các mục tiêu lập lịch.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 4, phần “Process Creation: A Little More Detail” (trang chương 4–5; PDF trang 49–50), mô tả code/data, eager/lazy loading, stack, `argc`/`argv`, heap và file descriptor chuẩn; chương 5, §§5.1–5.6 (trang chương 1–9; PDF trang 58–66), trình bày `fork`/`wait`/`exec`, tính không xác định thứ tự chạy, chuyển hướng, pipe và các API quan sát/điều khiển process. Đã đọc đầy đủ tám câu *Coding Homework* ở PDF trang 67–68 và đưa lời giải có giải thích vào mục phía trên; không chạy chương trình bài tập.
- [Linux `fork(2)`](https://man7.org/linux/man-pages/man2/fork.2.html) và [Linux `open(2)`](https://man7.org/linux/man-pages/man2/open.2.html) làm rõ copy-on-write cùng open file description, offset và trạng thái file được chia sẻ sau `fork`.
- [Linux `exec(3)`](https://man7.org/linux/man-pages/man3/exec.3.html) giải thích `l`/`v`/`p`/`e`, môi trường và PATH search; [BSD `execvp(3)`](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/execvp.3.html) ghi API `execvP` nhận search path riêng.
- [Linux `wait(2)`](https://man7.org/linux/man-pages/man2/waitpid.2.html), [`dup(2)`](https://man7.org/linux/man-pages/man2/dup.2.html), [`pipe(7)`](https://man7.org/linux/man-pages/man7/pipe.7.html) và [`fflush(3)`](https://man7.org/linux/man-pages/man3/fflush.3.html) đối chiếu kết quả thu nhận child, ánh xạ descriptor, EOF của pipe và thời điểm đẩy buffer stdio.
- [GNU C Library, Program Arguments](https://sourceware.org/glibc/manual/latest/html_node/Program-Arguments.html), mô tả cách chương trình C nhận `argc` và `argv` khi bắt đầu.
- [POSIX `open()`](https://pubs.opengroup.org/onlinepubs/9799919799/functions/open.html), [POSIX shell redirection](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html), [POSIX `pipe()`](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pipe.html) và [Linux `wait(2)`](https://www.man7.org/linux/man-pages/man2/wait.2.html) làm rõ hành vi descriptor, pipe và thu nhận trạng thái.
