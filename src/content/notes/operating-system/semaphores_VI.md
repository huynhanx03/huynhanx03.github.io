---
title: "Semaphore: đếm permit và phối hợp công việc"
category: "Operating System"
tags: ["concurrency", "semaphore", "synchronization"]
description: "Dùng counting semaphore để giới hạn tài nguyên và signal sự kiện, đồng thời phân biệt với mutex."
updated: 2026-10-28
translationKey: "operating-system/semaphores"
---

Semaphore là một primitive đồng bộ có giá trị đếm, thường được gọi là số **permit** đang sẵn có. `wait` lấy một permit; nếu chưa có permit, caller chờ. `post` thêm một permit và có thể đánh thức waiter. Với POSIX semaphore, giá trị không giảm xuống dưới 0: nếu nó đang bằng 0, `sem_wait` chờ cho tới khi có permit.

Hãy xem semaphore như một giao thức giữa các luồng, không chỉ là một con số. Phải xác định ai được phép gọi `post`, mỗi `wait` tương ứng với tài nguyên hay sự kiện nào, và permit được trả ở nhánh lỗi hoặc timeout ra sao.

Giá trị ban đầu quyết định giao thức đang biểu diễn điều gì:

| Khởi tạo | Cách dùng điển hình | Ý nghĩa |
| --- | --- | --- |
| `1` | `wait` trước, `post` sau vùng tới hạn | Chỉ một luồng lấy được permit: khóa nhị phân kiểu semaphore |
| `N` | Mỗi tác vụ lấy một permit và trả lại khi xong | Tối đa `N` tác vụ dùng tài nguyên cùng lúc |
| `0` | Bên tạo sự kiện gọi `post`, bên chờ gọi `wait` | Chưa có permit cho tới khi sự kiện được báo |
| `empty = N`, `full = 0` | Producer lấy `empty`; consumer lấy `full` | Đếm riêng số ô trống và ô đã có dữ liệu trong buffer |

Đây là các giao thức khác nhau dùng chung một primitive. Chẳng hạn, semaphore khởi tạo bằng `0` có thể giữ lại một lần báo sự kiện đến sớm; semaphore khởi tạo bằng `1` thường chỉ cần biểu diễn quyền vào vùng tới hạn. Đừng chọn giá trị khởi tạo chỉ vì nó “trông giống số lượng thread”.

## Semaphore giới hạn tài nguyên

Giả sử pool có 5 kết nối. Khởi tạo semaphore với 5 permit. Mỗi worker lấy một permit trước khi mượn kết nối và trả permit khi xong. Nếu mọi đường truy cập đều tuân thủ giao thức này, worker thứ sáu sẽ chờ thay vì mượn kết nối thứ sáu. Semaphore chỉ giới hạn các worker có dùng nó; code bỏ qua permit vẫn có thể vượt giới hạn của pool.

Nếu caller quên trả permit trên nhánh lỗi, sức chứa hiệu dụng giảm dần; dùng scope cleanup/finally/defer tùy ngôn ngữ. Cần đảm bảo mỗi lần lấy permit có đúng một lần trả, kể cả timeout hoặc hủy.

## Semaphore báo hiệu producer-consumer

Có thể dùng semaphore `items` ban đầu bằng 0: producer thêm phần tử rồi post; consumer wait trước khi lấy phần tử. Mỗi `post` tạo thêm một permit, vì vậy nhiều sự kiện có thể được tích lũy khi bên nhận chưa chạy. Queue vẫn cần bảo vệ cấu trúc nội bộ bằng mutex nếu nhiều producer/consumer cùng truy cập. Semaphore đếm số item có thể lấy, nhưng không tự bảo vệ liên kết head/tail.

Trong bounded buffer dung lượng `N`, khởi tạo `empty = N`, `full = 0`. Producer wait `empty`, khóa mutex chỉ quanh thao tác ghi slot/index, nhả mutex rồi post `full`. Consumer làm đối xứng: wait `full`, khóa khi lấy item/cập nhật index, nhả mutex rồi post `empty`. Không giữ mutex trong lúc wait `full` hoặc `empty`: nếu consumer ngủ khi vẫn giữ mutex thì producer không thể vào để tạo item và đánh thức nó — deadlock.

Semaphore có thể phối hợp một sự kiện hoàn tất với giá trị khởi đầu 0. Có hai lịch chạy, nhưng cả hai đều cho parent chỉ đi tiếp sau khi child báo xong:

| Lịch chạy | Trạng thái permit | Điều xảy ra |
| --- | --- | --- |
| Parent `wait` trước | `0 → -1` trong mô hình chờ trừu tượng; parent ngủ. Child `post` làm waiter sẵn sàng. | Parent tiếp tục khi được đánh thức. Với POSIX, giá trị quan sát được không đi xuống dưới 0; đây chỉ là cách vẽ hàng đợi của sách. |
| Child `post` trước | `0 → 1`; chưa cần waiter. Parent `wait` sau làm `1 → 0`. | Parent lấy permit đã được giữ lại và không phải ngủ. |

Đây khác condition variable: signal khi không có waiter không được ghi nhớ. Với condition variable, chương trình giữ predicate riêng, khóa mutex để kiểm tra predicate, rồi chờ theo giao thức nhả và lấy lại mutex; semaphore giữ permit như một bộ đếm sự kiện. `pthread_join` thường là API trực tiếp hơn nếu mục tiêu duy nhất là đợi một thread kết thúc.

Một triển khai giáo dục có thể xây semaphore từ mutex + condition variable + counter. Có thể đọc nó theo ba bước:

1. `wait` khóa mutex. Khi `value == 0`, nó gọi `cond_wait` trong vòng `while`; thao tác chờ nhả mutex atomically rồi lấy lại mutex trước khi trả về.
2. Khi `value > 0`, `wait` giảm counter đúng một lần rồi mở khóa. Vòng `while` kiểm tra lại điều kiện sau mỗi lần thức dậy, kể cả khi luồng khác đã lấy permit trước.
3. `post` khóa mutex, tăng counter trước, báo một waiter nếu có, rồi mở khóa. Permit vẫn còn trong counter nếu hiện chưa có ai chờ.

Trong cách cài đặt này counter không âm; danh sách chờ thuộc condition variable. Pseudocode trừu tượng của sách có thể cho semaphore âm và diễn giải độ lớn là số waiter. Đó là hai mô hình biểu diễn khác nhau, không phải giá trị âm mà caller POSIX có thể dựa vào. Tự cài primitive đồng bộ còn cần xử lý khởi tạo, hủy, lỗi và process-sharing; pseudocode giáo dục chưa phải implementation production.

Một counting semaphore không nhất thiết có ownership như mutex. Theo nhiều API, thread khác có thể post để báo sự kiện. Đó là lý do semaphore có thể dùng để đồng bộ producer với consumer, nhưng cũng khiến lỗi permit khó truy nguyên nếu giao thức không rõ.

Với `N = 2`, trạng thái ban đầu là `(empty, full) = (2, 0)`. Producer lấy một permit `empty`, khóa queue, ghi một slot và tăng chỉ số ghi, mở khóa rồi post `full`; trạng thái thành `(1, 1)`. Consumer lấy permit `full`, khóa queue, đọc slot và tăng chỉ số đọc, mở khóa rồi post `empty`; trạng thái trở lại `(2, 0)`. Hai semaphore đếm slot rỗng/đầy; mutex bảo vệ slot và chỉ số.

Hai lỗi thường gặp giải thích vì sao thứ tự này quan trọng. Nếu bỏ mutex, hai producer có thể cùng đọc một chỉ số ghi và ghi đè cùng slot. Nếu khóa mutex rồi mới chờ `full` hoặc `empty`, thread có thể ngủ trong lúc vẫn giữ mutex; thread duy nhất có thể làm điều kiện đúng lại không vào được vùng tới hạn để thay đổi queue.

## Reader-writer lock và nguy cơ starvation

Reader-writer lock cho phép nhiều reader cùng đọc, còn writer cần quyền độc quyền. Cách semaphore đơn giản trong sách dùng một mutex nhỏ để bảo vệ bộ đếm `readers` và một semaphore `writelock`: reader đầu tiên khóa cổng writer, reader cuối cùng mở cổng đó. Các reader khác chỉ cần tăng/giảm bộ đếm. Cách này bảo vệ dữ liệu nhưng reader mới vẫn có thể vào liên tục khi writer đang đợi: reader đang hoạt động giữ cổng đóng, còn reader đến sau có thể chen vào trước khi bộ đếm về 0. Nếu API ưu tiên reader, writer có thể bị starvation.

Chỉ dùng reader-writer lock khi workload có nhiều đọc đồng thời và việc giảm tranh chấp đáng giá hơn chi phí bộ đếm, cache line và fairness phức tạp hơn. Kiểm tra chính sách công bằng của API mục tiêu; tên “read lock” tự nó không hứa reader hay writer nào được ưu tiên.

## Dining philosophers: phá vòng chờ

Mỗi philosopher cần hai fork kề nhau. Nếu tất cả cùng lấy fork bên trái trước rồi đợi fork bên phải, mỗi người giữ một fork và chờ người kế bên. Các chờ tạo thành một vòng; không ai có thể tiến tới bước nhả fork.

Một cách phá vòng là đặt thứ tự toàn cục cho tài nguyên: luôn lấy fork có số nhỏ hơn trước. Khi mọi luồng chỉ lấy khóa theo thứ tự tăng, một chuỗi chờ không thể quay về tài nguyên nhỏ hơn để tạo chu trình. Trong ví dụ năm philosopher, cũng có thể cho philosopher cuối lấy fork phải trước fork trái, phá mắt xích cuối của vòng. Sau khi lấy đủ tài nguyên, philosopher ăn rồi nhả cả hai fork. Cách này ngăn deadlock do vòng chờ, nhưng không quyết định ai được chọn tiếp theo và không tự đảm bảo công bằng.

Phá deadlock không tự giải quyết starvation. Một philosopher có thể liên tục thua tranh chấp dù hệ thống vẫn tiến triển; fairness cần một chính sách riêng.

## POSIX API và rủi ro khi thiết kế permit

`sem_wait` có thể bị ngắt bởi signal; chương trình POSIX cần kiểm tra giá trị trả về và `errno` (thường thử lại khi `EINTR` nếu giao thức cho phép). `sem_post` có thể lỗi nếu semaphore không hợp lệ hoặc giá trị vượt giới hạn. Khi tạo semaphore cho nhiều process, dữ liệu semaphore phải nằm trong vùng nhớ chia sẻ hoặc dùng named semaphore; kiểm tra hỗ trợ cụ thể của hệ điều hành.

## Mutex hay semaphore?

| Cần biểu diễn | Primitive phù hợp thường gặp |
| --- | --- |
| Chỉ một thread được vào vùng tới hạn | Mutex |
| Tối đa N hoạt động đồng thời | Counting semaphore |
| Ngủ cho tới predicate ứng dụng đúng | Condition variable + mutex |
| Chờ thread kết thúc | Join/future |

Đây là hướng chọn, không thay API cụ thể. Binary semaphore có thể giống mutex về số permit nhưng semantics ownership và khả năng dùng khác nhau. Dùng đúng abstraction làm invariant dễ hiểu hơn.

## Semaphore và condition variable không thay thế nhau tự động

Semaphore có thể mô hình hóa một số sự kiện bằng permit, nhưng không đồng nghĩa với condition variable. Permit được giữ lại cho lần `wait` sau; signal của condition variable chỉ đánh thức waiter hiện tại, còn điều kiện thật phải được lưu trong predicate do ứng dụng quản lý. Vì vậy, condition-variable loop luôn kiểm tra predicate dưới mutex rồi chờ trong `while`.

Chiều ngược lại cũng không đơn giản: bọc một semaphore quanh một condition variable chưa đủ để tạo API condition variable đúng. Implementation còn phải phối hợp predicate, việc đăng ký waiter và bước nhả mutex sao cho signal không lọt vào khoảng hở giữa “đã kiểm tra điều kiện” và “đang ngủ”. Nếu biến mọi signal thành permit mà không gắn với trạng thái cần chờ, một waiter đến sau có thể tiêu thụ permit cũ dù predicate hiện tại không đúng. Dùng API condition variable trực tiếp khi cần chờ predicate; dùng semaphore khi permit/sự kiện đếm được là mô hình tự nhiên.

## Rủi ro khi thiết kế permit

- Khởi tạo sai số permit làm hệ thống cho quá nhiều hoặc quá ít tác vụ.
- Post lặp làm vượt giới hạn nếu semaphore không có cap.
- Quên post gây rò permit và treo waiter.
- Thứ tự acquire nhiều semaphore có thể tạo deadlock.
- Timeout cần xử lý rõ tác vụ đã lấy permit chưa.
- API semaphore thường không hứa waiter nào sẽ được chọn kế tiếp; không giả định FIFO nếu tài liệu không cam kết.

## Tóm tắt

- Semaphore biểu diễn số permit; wait lấy, post trả/thêm.
- Dùng để giới hạn tài nguyên hoặc phối hợp sự kiện theo giao thức rõ ràng.
- Queue dùng với semaphore thường vẫn cần mutex bảo vệ cấu trúc.
- Ownership và semantics không giống mutex.
- Mỗi acquire cần vòng đời release chính xác trên mọi nhánh.

## Tự kiểm tra

**Semaphore bằng 1 luôn giống mutex?** Không nhất thiết; ownership semantics có thể khác.

**Semaphore `items` thay thế lock cho queue?** Không; nó đếm item sẵn có, còn cấu trúc queue vẫn cần bảo vệ.

**Muốn giới hạn pool 10 resource thì khởi tạo bao nhiêu permit?** Thường là 10, nhưng cần đảm bảo mỗi permit gắn với đúng một resource và được trả khi giải phóng.

**Child báo xong trước khi parent gọi `wait` thì parent có bỏ lỡ sự kiện không?** Không. `post` để lại một permit; `wait` sau đó tiêu thụ permit ấy.

**Vì sao không khóa mutex của queue rồi mới `wait(full)`?** Consumer có thể ngủ trong khi giữ mutex. Producer cần chính mutex đó để thêm dữ liệu và post `full`, nên cả hai không thể tiến lên.

## Đọc tiếp

Kết hợp lock, semaphore và tài nguyên theo thứ tự không nhất quán có thể tạo [deadlock](/vi/notes/operating-system/deadlocks-and-livelocks/).

Nguồn: OSTEP, chương 31, §§31.1–31.8, Hình 31.1–31.16; Linux man-pages [`sem_wait`](https://man7.org/linux/man-pages/man3/sem_wait.3.html), [`sem_post`](https://man7.org/linux/man-pages/man3/sem_post.3.html) và [`sem_overview`](https://man7.org/linux/man-pages/man7/sem_overview.7.html).
