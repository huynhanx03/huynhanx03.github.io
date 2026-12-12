---
title: "Robust mutex và xử lý owner chết"
category: "Operating System"
tags: ["concurrency", "mutex", "recovery"]
description: "Theo dấu trạng thái dữ liệu khi chủ mutex chết và thiết kế đường phục hồi đúng với POSIX robust mutex."
updated: 2026-10-30
translationKey: "operating-system/robust-mutexes-owner-death"
---

Mutex thường bảo đảm loại trừ lẫn nhau khi mọi owner đi đúng đường: lấy lock, duy trì invariant rồi nhả lock. Nhưng nếu thread/process kết thúc bất thường khi vẫn giữ lock thì hai vấn đề tách biệt xuất hiện: **lock đang bị giữ bởi owner không còn sống**, và **dữ liệu có thể mới được cập nhật một nửa**. Robust mutex giúp phát hiện vấn đề thứ nhất; ứng dụng vẫn phải phục hồi vấn đề thứ hai.

## Mutex thường và robust mutex khác nhau thế nào?

Với mutex kiểu mặc định PTHREAD_MUTEX_STALLED, owner chết mà chưa unlock thì mutex vẫn bị khóa; lần lock sau có thể chờ mãi. Robust mutex được tạo với PTHREAD_MUTEX_ROBUST. Khi owner chết lúc đang giữ lock, lần lock kế tiếp trả EOWNERDEAD nhưng vẫn chuyển quyền sở hữu mutex cho thread gọi.

Điểm dễ viết bug: EOWNERDEAD là mã khác 0, nhưng không có nghĩa “không lấy được lock”. Caller đang giữ lock và dữ liệu được đánh dấu không nhất quán. Không được đọc/ghi tiếp như thể pthread_mutex_lock trả về 0.

## Trình tự phục hồi

Giả sử shared memory chứa một cặp số dư available và reserved, với invariant available + reserved = total. Owner chuyển 30 đơn vị bằng cách trừ available trước khi cộng reserved, rồi bị kill ở giữa. Invariant tạm thời bị phá.

| Bước | Trạng thái |
| --- | --- |
| Owner bắt đầu | Lấy lock; available giảm 30; owner chết trước khi tăng reserved |
| Hàng đợi kế tiếp | pthread_mutex_lock trả EOWNERDEAD; caller đang sở hữu lock |
| Phục hồi | Caller đọc journal/version để xác định thao tác dở dang rồi sửa hoặc rollback |
| Thành công | Gọi pthread_mutex_consistent, sau đó unlock |
| Không thể phục hồi | Unlock mà không gọi consistent; mutex trở thành ENOTRECOVERABLE |

Nếu thread phục hồi cũng chết trước khi gọi pthread_mutex_consistent, waiter kế tiếp tiếp tục nhận EOWNERDEAD. Nếu lock được mở khóa trong trạng thái không nhất quán, các lần lock kế tiếp trả ENOTRECOVERABLE; theo hợp đồng API, mutex đó chỉ còn được destroy. Robustness không tự rollback, replay journal hay biết số dư nào là đúng.

## Phạm vi và thiết lập

Robustness là thuộc tính được cấu hình lúc khởi tạo mutex; nó không phải hành vi mặc định. Với nhiều process, dữ liệu mutex phải nằm trong vùng nhớ dùng chung và mutex phải được đặt PTHREAD_PROCESS_SHARED **đồng thời** với PTHREAD_MUTEX_ROBUST. Tất cả process cần cùng hiểu protocol phục hồi và vòng đời của shared memory.

Trong Linux, man page ghi thêm trường hợp đặc thù: với process-shared robust mutex, owner gọi execve mà chưa unlock cũng có thể tạo thông báo EOWNERDEAD. Đây là chi tiết triển khai Linux, không nên suy rộng thành quy tắc POSIX cho mọi hệ thống.

## Thiết kế dữ liệu có thể phục hồi

Robust mutex chỉ báo “owner trước đã biến mất khi đang giữ lock”. Nó không cho biết update đã ghi tới đâu. Muốn phục hồi đáng tin, critical section cần một invariant có thể kiểm tra và một cách xác định bước dở dang, chẳng hạn:

- ghi journal ý định trước khi sửa, rồi đánh dấu commit sau khi đủ các bước;
- ghi bản mới vào vùng khác rồi đổi con trỏ/version ở bước cuối;
- dùng version/checksum để nhận ra cấu trúc không hoàn chỉnh;
- nếu không thể xác định trạng thái đúng, báo lỗi và tái tạo dữ liệu từ nguồn có thẩm quyền.

Không phải dữ liệu nào cũng có thể rollback. Ví dụ gửi email hay gọi dịch vụ bên ngoài không thể “undo” chỉ bằng mutex; cần idempotency key hoặc protocol giao dịch ở cấp ứng dụng.

## Tự kiểm tra

**pthread_mutex_lock trả EOWNERDEAD: caller có giữ lock không?** Có. Caller sở hữu mutex và phải quyết định phục hồi hay đánh dấu không thể phục hồi.

**Gọi pthread_mutex_consistent trước khi sửa dữ liệu có an toàn không?** Không. Lệnh này tuyên bố dữ liệu đã được sửa; gọi quá sớm có thể cho thread sau dùng invariant vẫn hỏng.

**Robust mutex thay thế journal được không?** Không. Nó báo owner chết, còn journal/version hay transaction là cách ứng dụng tìm lại trạng thái dữ liệu.

## Đọc tiếp

- [Lock và mutex](../locks-and-mutexes/) giải thích ownership và invariant trong đường chạy bình thường.
- [Deadlock và livelock](../deadlocks-and-livelocks/) phân biệt thread mắc kẹt vì chờ nhau với recovery sau owner chết.

## Nguồn tham khảo

- [Linux man-pages: pthread_mutexattr_setrobust(3)](https://man7.org/linux/man-pages/man3/pthread_mutexattr_setrobust.3.html), trạng thái stalled/robust và hành vi Linux.
- [POSIX Programmer's Manual: pthread_mutex_lock(3p)](https://man7.org/linux/man-pages/man3/pthread_mutex_lock.3p.html), quyền sở hữu khi trả EOWNERDEAD và trạng thái không thể phục hồi.
- [POSIX Programmer's Manual: pthread_mutex_consistent(3p)](https://man7.org/linux/man-pages/man3/pthread_mutex_consistent.3p.html), hợp đồng xác nhận phục hồi.

