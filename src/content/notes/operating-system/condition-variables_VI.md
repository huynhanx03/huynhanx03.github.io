---
title: "Condition variable: ngủ cho tới khi điều kiện có thể đúng"
category: "Operating System"
tags: ["concurrency", "condition variable", "mutex"]
description: "Hiểu wait/signal, vòng lặp kiểm tra predicate và vì sao notification không phải dữ liệu."
sources:
  - title: "The Open Group: pthread_cond_wait"
    url: "https://pubs.opengroup.org/onlinepubs/7908799/xsh/pthread_cond_wait.html"
updated: 2026-10-28
translationKey: "operating-system/condition-variables"
---

Nếu consumer liên tục hỏi “queue đã có phần tử chưa?”, nó tiêu CPU khi queue rỗng. Condition variable cho phép thread ngủ và được đánh thức khi có thông báo rằng trạng thái liên quan có thể đã đổi.

Condition variable không lưu predicate thay cho chương trình. Điều kiện thật nằm trong dữ liệu được bảo vệ bởi mutex, ví dụ `queue.size() > 0`. Notification chỉ báo “hãy kiểm tra lại”; thread phải đọc trạng thái dưới lock.

## Chờ một thread hoàn thành

Giả sử thread cha muốn đợi thread con làm xong. Cách polling là liên tục đọc một biến `done`; cách này vừa đốt CPU vừa không an toàn nếu nhiều thread đọc/ghi một biến thường mà không đồng bộ. Ta có thể dùng predicate được bảo vệ bởi mutex và condition variable:

```text
shared: done = false
        mutex m
        condition c

child:
  làm công việc
  lock(m)
  done = true
  signal(c)
  unlock(m)

parent:
  lock(m)
  while not done:
    wait(c, m)
  unlock(m)
  tiếp tục
```

Nếu cha lấy mutex trước, nó thấy `done = false`; `wait` nhả mutex rồi mới ngủ để con có thể đặt `done = true` và gửi signal. Nếu con chạy xong trước, cha nhìn thấy `done = true` và không ngủ. Signal không cần được lưu lại vì **predicate vẫn còn trong trạng thái chương trình**.

Vì vậy thứ tự quan sát được là `cha bắt đầu → con hoàn thành → cha tiếp tục`, dù lịch chạy có thể đổi ở giữa. Thứ tự này đến từ việc cha chờ predicate `done`, không phải vì condition variable giữ sẵn một signal.

Ví dụ này giải thích condition variable, nhưng nếu mục tiêu duy nhất là đợi một thread đã tạo kết thúc, `pthread_join` thường là API trực tiếp hơn; condition variable phù hợp khi chờ một điều kiện ứng dụng bất kỳ. Xem thêm [vòng đời thread và join](/vi/notes/operating-system/thread-lifecycle-api/).

## Mẫu producer-consumer

```text
consumer:
  lock(mutex)
  while queue rỗng:
    wait(condition, mutex)
  lấy phần tử khỏi queue
  unlock(mutex)

producer:
  lock(mutex)
  thêm phần tử vào queue
  signal(condition)
  unlock(mutex)
```

Các API thường bảo đảm `wait` nhả mutex nguyên tử khi bắt đầu ngủ và lấy lại mutex trước khi return. Producer dùng cùng mutex để đổi predicate, nên không thể chen vào khoảng giữa lúc consumer kiểm tra predicate và lúc consumer bắt đầu chờ ([The Open Group](https://pubs.opengroup.org/onlinepubs/7908799/xsh/pthread_cond_wait.html)). Cần xác nhận semantics của ngôn ngữ/API cụ thể.

## Vì sao phải dùng `while`, không dùng `if`?

Thread có thể tỉnh dậy dù điều kiện vẫn sai (spurious wakeup), một thread khác có thể lấy phần tử trước, hoặc notification được gửi cho nhiều waiter nhưng chỉ có một phần tử. Vòng `while` kiểm tra lại predicate sau khi lấy mutex bảo vệ.

`if (queue rỗng) wait(); lấy phần tử` có thể đọc queue rỗng sau khi thức dậy và gây lỗi. Đây là lỗi logic phổ biến khi coi notification như thể nó mang theo một phần tử.

Ta theo một interleaving cụ thể, ban đầu queue rỗng, có hai consumer C1/C2 và producer P, tất cả dùng cùng mutex. C1 kiểm tra rỗng rồi `wait`, nhả mutex. P thêm item 7, signal C1 rồi nhả mutex. C1 đã runnable nhưng chưa lấy lại mutex; C2 lấy mutex trước, thấy item 7 và lấy nó. Khi C1 cuối cùng return từ `wait`, queue lại rỗng. `while` đưa C1 trở lại chờ; `if` cho C1 lấy một item không tồn tại. Lỗi này không cần spurious wakeup: thứ tự lập lịch hợp lệ đã đủ tạo ra nó.

## Signal, broadcast và lost wakeup

Trong POSIX, `signal` bỏ chặn ít nhất một waiter nếu có; không nên dựa vào việc chính xác một thread return từ wait. `broadcast` bỏ chặn tất cả waiter hiện đang đợi. Chọn theo số thread có thể tiến triển. Broadcast dễ gây thundering herd nếu nhiều thread tranh cùng một điều kiện.

Trong Mesa semantics (cách dùng phổ biến), signal chỉ chuyển waiter sang trạng thái sẵn sàng; nó không trao mutex ngay và không đảm bảo predicate còn đúng khi waiter chạy. Waiter phải lấy lại lock rồi kiểm tra điều kiện trong `while`. Hoare semantics giả định waiter được chạy ngay khi signal, nhưng khó triển khai hơn và không phải semantics POSIX thông thường. Giữ mutex khi cập nhật predicate và signal là cách dễ reasoning, dù một số trường hợp API cho phép signal sau khi nhả lock.

Lost wakeup có thể xảy ra nếu kiểm tra predicate không đồng bộ rồi mới bắt đầu wait: producer đổi predicate và signal ở khoảng giữa, consumer bắt đầu ngủ sau notification và có thể ngủ mãi. Cả waiter lẫn producer phải dùng cùng mutex khi kiểm tra hoặc đổi predicate; `wait` nhả mutex và bắt đầu chờ nguyên tử theo semantics API, nên notification không thể lọt vào khoảng trống đó.

Đôi khi một condition variable phục vụ nhiều predicate khác nhau, và `signal` có thể đánh thức waiter không đủ điều kiện tiến triển. Nếu không có cách chọn đúng waiter, **covering condition** dùng `broadcast`: mọi thread thức dậy, lấy lock và tự kiểm tra lại predicate. Cách này đúng nhưng có thể đánh thức dư; nếu broadcast là cách duy nhất để code chạy, hãy kiểm tra xem predicate/condition variable đã được tách đúng chưa.

## Buffer có giới hạn cần phân biệt hai nhóm waiter

Mẫu đầu bài chưa chặn producer khi queue đầy. Khi queue có capacity 1, producer phải chờ `count < 1`, consumer chờ `count > 0`. Dùng `while` bảo vệ thao tác nhưng chưa đủ bảo đảm có thread tiến triển nếu cả hai nhóm chờ trên một condition variable và chỉ gọi `signal`.

Giả sử ban đầu `count=0`, không có timeout hay tác nhân khác thêm dữ liệu; mỗi thread lặp lại công việc:

| Bước | Thao tác dưới cùng mutex | Trạng thái sau bước |
| --- | --- | --- |
| 1 | C1 và C2 lần lượt thấy rỗng rồi chờ trên `changed` | C1/C2 ngủ, count 0 |
| 2 | P thêm 7, signal đánh thức C1 | C1 ready, C2 ngủ, count 1 |
| 3 | P quay vòng trước C1, thấy đầy rồi chờ `changed` | P/C2 ngủ, count 1 |
| 4 | C1 lấy 7, signal có thể chọn C2 | P vẫn ngủ, count 0 |
| 5 | C2 kiểm tra lại, thấy rỗng và ngủ; C1 quay vòng cũng ngủ | Cả ba ngủ, dù P có thể thêm dữ liệu |

Không có mutex bị giữ mãi; notification đã đến sai nhóm. Không thể dựa vào spurious wakeup để cứu liveness. Tách hai condition variable dùng chung một mutex giúp gửi thông báo đúng nhóm:

```text
producer(value):
  lock(m)
  while count == capacity: wait(not_full, m)
  enqueue(value); count += 1
  signal(not_empty)
  unlock(m)

consumer():
  lock(m)
  while count == 0: wait(not_empty, m)
  value = dequeue(); count -= 1
  signal(not_full)
  unlock(m)
  return value
```

Đây là pseudocode, giả sử `enqueue/dequeue` không tự sửa `count`, không có lỗi/hủy, và chương trình có protocol kết thúc riêng. Invariant `0 ≤ count ≤ capacity` giữ dưới mutex. Với một item thêm/lấy mỗi lần, mỗi thay đổi cho phép một waiter thuộc nhóm đối diện tiến triển; tất cả vẫn kiểm tra lại bằng `while`. Một CV kết hợp broadcast cũng có thể giải bài toán này nhưng đánh thức dư. Hai CV không tự bảo đảm FIFO hay chống starvation cho từng thread.

### Theo dõi một buffer vòng

Figure 30.11 cài buffer bằng mảng vòng với `fill` là vị trí ghi tiếp, `use` là vị trí đọc tiếp và `count` là số phần tử đang có. Giả sử capacity bằng 3, cả ba giá trị ban đầu bằng 0:

| Thao tác | Ô được dùng | `fill` | `use` | `count` | Hàng đợi theo thứ tự đọc |
| --- | ---: | ---: | ---: | ---: | --- |
| Ban đầu | — | 0 | 0 | 0 | rỗng |
| `put(A)` | 0 | 1 | 0 | 1 | A |
| `put(B)` | 1 | 2 | 0 | 2 | A, B |
| `put(C)` | 2 | 0 | 0 | 3 | A, B, C |
| `get()` trả A | 0 | 0 | 1 | 2 | B, C |
| `put(D)` | 0 | 1 | 1 | 3 | B, C, D |

Sau khi `put(C)`, `fill` quay về 0 vì vị trí kế tiếp được tính theo modulo capacity. `count` phân biệt buffer đầy (`count = 3`) với buffer rỗng (`count = 0`) dù trong cả hai trạng thái `fill` và `use` có thể bằng nhau. Trong cách cài đặt kiểu Figure 30.11, `put/get` tự cập nhật `count`; không cộng/trừ thêm ở lớp gọi ngoài như pseudocode producer-consumer phía trên.

**Thử đổi điều kiện:** Cho capacity bằng 3, đang đầy và có hai producer đợi. Consumer lấy một item rồi signal `not_full`; cả hai producer có thể cùng enqueue mà không kiểm tra lại không? **Không.** Chỉ có một chỗ trống. Producer lấy mutex trước có thể dùng chỗ đó; producer còn lại phải kiểm tra `count` sau khi lấy lại mutex và ngủ tiếp nếu đã đầy. Tăng capacity không biến notification thành quyền sở hữu một slot.

## Khi `signal` đánh thức nhầm waiter

Giả sử hai thread đợi cấp phát lần lượt 20 và 10 byte. Khi chỉ có 15 byte được giải phóng, `signal` có thể đánh thức thread cần 20 byte. Thread đó kiểm tra predicate, thấy vẫn thiếu bộ nhớ rồi ngủ lại; thread cần 10 byte vẫn ngủ dù nó đã có thể chạy. Nếu không thể chọn waiter phù hợp, `broadcast` đánh thức cả hai để mỗi thread tự kiểm tra. Đây là covering condition: đổi thêm lần chạy và tranh lock để giữ đúng tính chất, nhưng có thể tạo thundering herd khi nhiều waiter cùng tỉnh mà chỉ một số ít tiến triển.

Monitor gắn dữ liệu và các thao tác của nó với một mutex ngầm: chỉ một thread ở trong monitor tại một thời điểm. Có thể dựng semaphore đếm bằng monitor: `wait` chờ trong khi số permit bằng 0 rồi giảm một; `post` tăng permit và signal một waiter. Khi viết bằng pthreads, monitor ngầm trở thành mutex tường minh; `pthread_cond_wait` nhận mutex, nhả nó khi ngủ và lấy lại trước khi trả về.

Một số ngôn ngữ cung cấp monitor ở mức ngôn ngữ. Java dùng `synchronized` để bảo vệ phương thức/đối tượng. Condition variable duy nhất kiểu `wait/notify` đời đầu có thể đánh thức nhầm loại waiter trong producer-consumer; `notifyAll` làm giải pháp đúng nhưng có thể đánh thức dư. Nhiều condition variable hoặc `Condition` riêng cho từng predicate giúp chọn nhóm waiter chính xác hơn.

## Timeout và hủy

Wait có timeout cần kiểm tra predicate lần nữa sau khi thức dậy; timeout không chứng minh điều kiện không thể xảy ra ngay sau đó. Hủy thread đang chờ cần đảm bảo mutex và invariant không bị bỏ trong trạng thái sai. Dùng cleanup theo API thay vì giả định thread biến mất mà không có hậu quả.

## Tóm tắt

- Predicate được lưu trong trạng thái ứng dụng; condition variable chỉ phối hợp chờ.
- Wait thường nhả mutex khi ngủ và lấy lại trước khi tiếp tục.
- Luôn kiểm tra predicate trong vòng `while` sau khi thức dậy.
- Signal không phải dữ liệu và không đảm bảo điều kiện chắc chắn đúng.
- Broadcast, timeout và cancellation cần được thiết kế theo số waiter và invariant.

## Tự kiểm tra

**Nhận signal có nghĩa chắc chắn queue có dữ liệu?** Không. Predicate phải được kiểm tra lại dưới mutex.

**Dùng `if` thay `while` được không?** Không an toàn vì wakeup giả hoặc thread khác có thể lấy tài nguyên trước.

**Condition variable thay thế mutex?** Không; mutex bảo vệ predicate và trạng thái chia sẻ.

## Nguồn đối chiếu

*Operating Systems: Three Easy Pieces*, chương 27, §27.4 (PDF được cung cấp trang 305–308), giới thiệu pthread condition wait/signal và mutex đi kèm. [OSTEP, Condition Variables](https://pages.cs.wisc.edu/~remzi/OSTEP/threads-cv.pdf), §30.1–30.4: bản PDF được cung cấp, trang PDF 346–359, trang trong chương 1–14, đặc biệt Figures 30.7–30.12. [POSIX.1-2024: condition waits](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html) xác định nhả/lấy lại mutex và kiểm tra predicate; [POSIX.1-2017: signal/broadcast](https://pubs.opengroup.org/onlinepubs/9699919799/functions/pthread_cond_broadcast.html) phân biệt “ít nhất một” với “tất cả” waiter. Ví dụ số trong bài là minh họa suy luận, chưa được chạy như chương trình.

## Đọc tiếp

Semaphore cũng cho phép đợi, nhưng nó lưu số permit thay vì gắn trực tiếp với predicate tùy ý.
