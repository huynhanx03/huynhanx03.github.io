---
title: "Event loop và I/O bất đồng bộ"
category: "Operating System"
tags: ["concurrency", "event loop", "asynchronous io"]
description: "Theo dấu một request qua readiness, completion, handler và worker để hiểu event-driven server vận hành ra sao."
sources:
  - title: "Linux man-pages: epoll(7)"
    url: "https://man7.org/linux/man-pages/man7/epoll.7.html"
  - title: "Linux man-pages: io_uring(7)"
    url: "https://man7.org/linux/man-pages/man7/io_uring.7.html"
  - title: "Linux man-pages: select(2) and poll(2)"
    url: "https://man7.org/linux/man-pages/man2/select.2.html"
  - title: "Linux man-pages: POSIX AIO"
    url: "https://man7.org/linux/man-pages/man7/aio.7.html"
  - title: "Linux man-pages: signal safety"
    url: "https://man7.org/linux/man-pages/man7/signal-safety.7.html"
  - title: "Linux man-pages: signalfd(2)"
    url: "https://man7.org/linux/man-pages/man2/signalfd.2.html"
  - title: "Linux man-pages: signal(7)"
    url: "https://man7.org/linux/man-pages/man7/signal.7.html"
  - title: "Linux man-pages: sigevent(3type)"
    url: "https://man7.org/linux/man-pages/man3/sigevent.3type.html"
  - title: "OSTEP, chapter 33: Event-based Concurrency"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/threads-events.pdf"
updated: 2026-10-29
translationKey: "operating-system/event-based-concurrency"
---

Một server có thể dùng một thread cho mỗi kết nối, hoặc để một event loop theo dõi nhiều kết nối rồi chạy handler khi có việc cần xử lý. Event loop giúp một số workload I/O phục vụ nhiều kết nối bằng ít thread hơn. Đổi lại, mỗi handler phải trả quyền điều khiển nhanh, còn chương trình phải tự quản lý trạng thái của request qua nhiều lần I/O.

## Một request đi qua event loop như thế nào?

Vòng lặp thường có bốn bước:

1. Đăng ký socket, timer và thao tác cần chờ.
2. Ngủ chờ một hoặc nhiều sự kiện sẵn sàng hoặc hoàn tất.
3. Chọn event, tra state gắn với request rồi gọi handler.
4. Handler xử lý một phần công việc, lưu state còn cần và đăng ký lần chờ tiếp theo.

Ví dụ client gửi một request cần đọc file rồi trả dữ liệu qua socket:

```text
socket readable
    → đọc request tới khi hết dữ liệu hiện có
    → tạo yêu cầu đọc file
    → chờ file I/O hoàn tất
    → nhận completion và tra request_id
    → ghi response, tiếp tục nếu write chưa gửi hết
```

Một handler không nhất thiết hoàn thành cả request trong một lượt. Nó có thể xử lý một lượng dữ liệu giới hạn rồi nhường lượt cho connection khác, nhờ vậy một client gửi dữ liệu liên tục không giữ event loop quá lâu.

## Readiness và completion là hai loại tín hiệu khác nhau

**Readiness** báo rằng một thao tác I/O có thể thử mà không phải chờ descriptor đó trở nên sẵn sàng. Nó không bảo đảm lần `read`/`write` tiếp theo hoàn tất trọn buffer: thao tác có thể trả ít byte, `EAGAIN`, EOF hoặc lỗi. Ứng dụng vẫn thực hiện I/O và cập nhật buffer/state.

Trên Linux, `epoll` giữ danh sách descriptor được theo dõi và trả về descriptor đang sẵn sàng. Chế độ **level-triggered** tiếp tục báo khi điều kiện sẵn sàng còn đúng; **edge-triggered** báo khi trạng thái chuyển đổi. Với edge-triggered, socket thường phải đặt nonblocking và được đọc/ghi lặp tới khi nhận `EAGAIN`; dừng sớm có thể để dữ liệu lại mà không nhận thông báo mới đúng như mong đợi. Dù dùng chế độ nào, response TCP có thể được ghi từng phần và cần một outbound buffer cùng offset.

**Completion** báo thao tác đã kết thúc và kèm kết quả. Linux `io_uring` dùng submission queue để gửi yêu cầu và completion queue để nhận kết quả. Ứng dụng gắn `request_id` vào yêu cầu để biết completion thuộc request nào; không giả định nhiều thao tác độc lập hoàn tất theo thứ tự gửi. Buffer mà kernel đang đọc hoặc ghi phải sống tới khi thao tác hoàn tất. `io_uring` không biến mọi thao tác thành zero-copy hay bảo đảm mỗi opcode luôn tránh worker/kernel path; cần đọc semantics của thao tác và đo trên workload thật.

| Mô hình | Sự kiện nói gì? | Sau sự kiện, chương trình làm gì? |
| --- | --- | --- |
| Readiness, như `epoll` | Có thể thử I/O trên descriptor | Gọi I/O nonblocking, xử lý partial result/EAGAIN rồi cập nhật state |
| Completion, như `io_uring` | Yêu cầu I/O đã có kết quả | Đọc status/byte count, gắn kết quả vào đúng request và chuyển state |

### `select` và `poll`: chờ descriptor sẵn sàng

Trong mô hình readiness cổ điển, `select` nhận các tập descriptor cần theo dõi cho đọc/ghi/lỗi, rồi trả các tập đã được đánh dấu sẵn sàng. Tham số `nfds` là descriptor lớn nhất cộng một. Hàm sửa các tập ngay trong lần gọi, nên loop phải dựng lại chúng trước lượt kế tiếp. `poll` biểu diễn danh sách dưới dạng mảng `pollfd`: chương trình điền `fd` và `events`, còn kernel ghi các sự kiện thực tế vào `revents`.

Luồng tối giản giống Hình 33.1:

```text
loop:
    readfds = copy(watched_read_sockets)  // select sửa tập này
    nready = select(max_fd + 1, &readfds, NULL, NULL, &timeout)
    for fd in watched_read_sockets:
        if FD_ISSET(fd, &readfds):
            handle_readable(fd)
```

Hình 33.1 là khung minh họa: mỗi vòng lặp tạo lại `fd_set`, thêm các descriptor cần theo dõi, gọi `select` với tập đọc rồi quét những descriptor được đánh dấu sẵn sàng. Ví dụ truyền timeout bằng `NULL`, nên có thể ngủ vô thời hạn; nó cũng chỉ xét khả năng đọc và không trình bày nhánh xử lý lỗi trả về từ `select`. Server thật cần theo dõi đúng các socket đang hoạt động, đặt timeout nếu tác vụ cần thời hạn, và đăng ký tập ghi khi có dữ liệu chờ gửi.

Cả hai API đều báo “thử thao tác tương ứng mà không phải chờ descriptor”, chứ không nói toàn bộ message đã tới hoặc cả buffer sẽ được ghi. Nếu trạng thái đổi trước lúc handler chạy, I/O nonblocking vẫn có thể trả `EAGAIN`; ứng dụng phải giữ lại buffer và chờ readiness tiếp theo. Trên Linux, số hiệu descriptor đưa vào `select` phải nhỏ hơn `FD_SETSIZE` (1024); `poll` và `epoll` tránh giới hạn `fd_set` này. `epoll` giữ đăng ký descriptor qua nhiều vòng, còn `select`/`poll` nhận tập cần xét ở từng lần gọi.

### POSIX AIO: gắn yêu cầu với một control block

POSIX AIO dùng một `aiocb` cho mỗi thao tác đang chờ. Control block giữ descriptor file, offset, buffer, số byte cần đọc/ghi và cách báo hoàn tất. Chương trình điền các trường này rồi gọi `aio_read`; lời gọi trả về khi request đã được xếp hàng, không có nghĩa dữ liệu đã đọc xong. `aio_error` cho biết request còn `EINPROGRESS`, đã xong hay lỗi; sau khi hoàn tất, `aio_return` lấy kết quả. Có thể chờ một nhóm request bằng `aio_suspend` hoặc chọn notification như signal/thread thay vì liên tục polling.

Trong lúc I/O còn chạy, không sửa `aiocb` hoặc giải phóng vùng nhớ nó trỏ tới; buffer và request state phải sống đến khi API xác nhận hoàn tất hoặc hủy. POSIX AIO và `io_uring` cùng biểu diễn completion nhưng là các API khác nhau, không dùng chung cấu trúc hay contract. Cách triển khai POSIX AIO cũng phụ thuộc hệ điều hành, nên cần xem tài liệu mục tiêu thay vì suy ra hiệu năng từ chữ “asynchronous”.

Trên Linux, man-pages hiện mô tả POSIX AIO là implementation ở user space của glibc, dùng các thread để thực hiện I/O và có thể tốn kém, mở rộng kém khi có nhiều request. Đây là chi tiết implementation của Linux, không phải định nghĩa POSIX AIO cho mọi hệ điều hành; nó nhấn mạnh rằng API trả về sớm không tự chứng minh I/O không dùng thread hay tiết kiệm tài nguyên.

Signal báo AIO hoàn tất là notification, không thay cho kết quả của thao tác. Cấu hình `sigevent` có thể kèm một giá trị nhận diện để handler tìm request; sau đó chương trình vẫn phải lấy trạng thái và số byte/lỗi bằng `aio_error`/`aio_return`. Handler chạy trên thread nhận signal và có thể ngắt thread đó giữa lúc nó đang cập nhật state; nếu thread đó là event loop, handler có thể chen vào giữa một chuyển trạng thái. Vì vậy handler không nên chạy cả bước xử lý request; chỉ dùng thao tác async-signal-safe, chẳng hạn ghi một byte vào self-pipe, rồi để loop xử lý completion ở ngữ cảnh bình thường. Ví dụ OSTEP gọi `printf` trong handler để minh họa luồng điều khiển; không nên xem đó là mẫu production vì stdio không async-signal-safe.

Trên Linux, `signalfd` có thể biến một signal đã được block thành descriptor đọc được để đưa vào `select`, `poll` hoặc `epoll`; đây là API riêng của Linux. Signal thường không phải hàng đợi một-một cho từng I/O: nếu cùng một standard signal phát sinh nhiều lần khi đang bị block, Linux chỉ giữ một instance pending. Hãy xem signal như lời nhắc kiểm tra các request đang chờ, không đếm mỗi signal thành một completion; trạng thái vẫn phải lấy từ từng `aiocb`.

## Blocking làm dừng cả loop

Nếu handler gọi thao tác có thể chờ đĩa, dịch vụ mạng khác hoặc mutex lâu, thread loop sẽ không chạy handler khác trong lúc chờ. Một API có tên “async” cũng không đủ để kết luận toàn đường đi không chặn; thư viện có thể gọi code blocking, truy cập trang chưa có trong RAM, hoặc chờ một lock.

Chọn cách bố trí theo loại việc:

- Socket readiness: event loop cùng I/O nonblocking.
- I/O có completion API phù hợp: submit request, giữ state/buffer tới completion.
- API bắt buộc blocking: chuyển sang worker pool có giới hạn.
- Tính toán CPU dài: tách thành bước nhỏ hoặc chạy ở worker để loop tiếp tục nhận event.

Worker pool cần giới hạn số worker và độ dài queue. Khi queue đầy, server phải trì hoãn đọc thêm, từ chối/backoff hoặc áp dụng quota; nếu cứ nhận request vào bộ nhớ, tải tăng sẽ biến queue thành một hàng chờ không giới hạn.

## State machine thay cho call stack đang chờ

Thread bị chặn giữ phần tiếp theo của hàm trên stack. Ví dụ, thread đọc file bằng `fd=8` rồi gửi dữ liệu qua socket `sd=12`; khi `read` trả về, stack vẫn giữ `sd`, buffer và lệnh `write` kế tiếp. Với kiểu event loop dùng manual continuation như trong ví dụ này, chương trình không giữ stack chờ riêng cho từng request mà lưu continuation—thông tin cần để tiếp tục công việc sau event—trong state object. Coroutine hoặc fiber có thể giữ stack theo cách khác, nhưng vẫn phải quản lý state và vòng đời dữ liệu.

Giả sử cùng một file descriptor phục vụ hai request đọc hai vùng khác nhau và trả kết quả cho hai client:

| `request_id` | File descriptor / offset | Socket trả lời |
| --- | --- | --- |
| 71 | `fd=8`, offset `0` | `sd=12` |
| 72 | `fd=8`, offset `4096` | `sd=15` |

Mỗi record còn giữ `aiocb`, buffer riêng, số byte đã đọc, phase và write offset. Nếu completion của request 72 tới trước 71, loop dùng `request_id` để tìm đúng socket `sd=15`; chỉ nhìn `fd=8` thì không phân biệt được hai continuation. Khi đọc xong, chương trình lấy số byte thực tế từ AIO result, chuyển state sang gửi response, rồi giữ write offset nếu socket chỉ nhận được một phần. Đây là phiên bản nhiều request của ví dụ trong sách: hash table `fd→sd` minh họa ý tưởng continuation, còn state theo request giữ được nhiều thao tác đồng thời trên cùng file descriptor.

Một record có thể được biểu diễn như sau:

```text
Request {
  id,
  aio_request,
  file_fd,
  socket_fd,
  file_offset,
  requested_bytes,
  phase: READING_FILE | WRITING_RESPONSE | DONE,
  buffer,
  bytes_read,
  write_offset,
  cancellation_state
}
```

Khi completion tới, `id` tìm đúng object, `phase` xác định bước kế tiếp, còn `write_offset` cho biết đã gửi bao nhiêu byte. Object và buffer chỉ được giải phóng sau khi mọi thao tác đang tham chiếu chúng đã hoàn tất hoặc bị hủy theo contract của API. Timeout/cancel cũng cần chuyển state rõ ràng để completion tới muộn không truy cập object đã giải phóng.

## Một loop không đồng nghĩa toàn chương trình chỉ có một luồng

Một loop đơn chỉ tuần tự hóa handler chạy trên loop đó. Worker pool, nhiều loop, callback reentrant và cache dùng chung vẫn tạo race và cần ownership/synchronization. Khi chạy nhiều loop trên nhiều core, xác định mỗi connection thuộc loop nào hoặc đồng bộ các state được chia sẻ.

Ngoài ra, fairness cũng cần thiết: một handler không nên đọc hàng megabyte hay xử lý CPU không giới hạn trước khi nhường lượt. Dùng quota theo lượt, outbound buffer có giới hạn và backpressure để chặn một connection chiếm hết CPU hoặc RAM.

## Chọn mô hình theo workload

Thread-per-task dễ theo dõi khi số tác vụ vừa phải và blocking là cách lập trình phù hợp. Event loop hợp với nhiều I/O đang chờ, nếu API và thư viện trên đường đi có semantics nonblocking/completion rõ ràng. Worker pool giúp cô lập API blocking và việc CPU; nhiều hệ thống ghép loop với pool. Đánh giá bằng tail latency, memory/thread count, queue depth và độ phức tạp vận hành, không chỉ bằng số connection tối đa.

## Tóm tắt

- Event loop nhận sự kiện, chạy một handler ngắn, lưu state rồi quay lại chờ.
- Readiness cho biết có thể thử I/O; completion cho biết thao tác đã trả kết quả.
- Partial read/write, EOF, `EAGAIN`, lỗi và thứ tự completion đều phải được xử lý.
- Buffer và request state phải sống đúng thời gian I/O còn sử dụng chúng.
- Blocking, worker pool không giới hạn, handler dài và nhiều loop đều có thể làm mất tiến triển hoặc gây quá tải.

## Tự kiểm tra

**`epoll` báo socket readable nghĩa là đọc đủ toàn bộ request chưa?** Chưa. Hãy đọc nonblocking và tiếp tục xử lý kết quả từng phần tới khi giao thức kết thúc hoặc I/O trả `EAGAIN`.

**Request A được submit trước request B thì completion của A chắc chắn tới trước?** Không. Gắn ID để phân biệt completion và chỉ tuần tự hóa các thao tác có yêu cầu thứ tự.

**Hai AIO cùng đọc từ `fd=8`, nhưng completion của request 72 tới trước. Kết quả phải gửi vào socket nào?** Socket được lưu trong continuation của request 72 (`sd=15` trong bảng), không phải socket gắn với file descriptor hay request gửi trước.

**Worker pool có 8 worker nhưng queue không giới hạn; điều đó có bảo vệ server khi tải tăng?** Không. Queue vẫn có thể phình tới khi cạn memory; cần giới hạn và backpressure.

**Hai AIO cùng phát `SIGUSR1` trong lúc signal bị block; có thể lấy số signal làm số request đã xong không?** Không. Standard signal có thể bị gộp; hãy duyệt trạng thái các `aiocb` liên quan rồi thu kết quả từng request.

## Đọc tiếp

Xem [vòng đời kết nối TCP](/vi/notes/network/tcp-connection-state-machine/) để nối readiness của descriptor với trạng thái dữ liệu và đóng kết nối ở tầng mạng.

Xem thêm [signal và IPC](/vi/notes/operating-system/signals-interprocess-communication/) để biết giới hạn của handler và cách đánh thức event loop an toàn.

Nguồn: OSTEP, chương 33, §§33.1–33.9, Hình 33.1; Linux man-pages [`select(2)`](https://man7.org/linux/man-pages/man2/select.2.html), [`poll(2)`](https://man7.org/linux/man-pages/man2/poll.2.html), [`aio(7)`](https://man7.org/linux/man-pages/man7/aio.7.html), [`aio_read(3)`](https://man7.org/linux/man-pages/man3/aio_read.3.html), [`aio_error(3)`](https://man7.org/linux/man-pages/man3/aio_error.3.html), [`aio_return(3)`](https://man7.org/linux/man-pages/man3/aio_return.3.html), [`aio_suspend(3)`](https://man7.org/linux/man-pages/man3/aio_suspend.3.html), [`sigevent(3type)`](https://man7.org/linux/man-pages/man3/sigevent.3type.html), [`signal-safety(7)`](https://man7.org/linux/man-pages/man7/signal-safety.7.html), [`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html), và [`signalfd(2)`](https://man7.org/linux/man-pages/man2/signalfd.2.html).
