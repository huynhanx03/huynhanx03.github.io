---
title: "Lỗi concurrency: atomicity, ordering và lost wakeup"
category: "Operating System"
tags: ["concurrency", "race condition", "ordering", "deadlock"]
description: "Phân loại lỗi đồng thời phổ biến và cách chuyển invariant thành cơ chế đồng bộ cụ thể."
sources:
  - title: "C++ draft: Order and consistency"
    url: "https://eel.is/c%2B%2Bdraft/atomics.order"
  - title: "POSIX.1-2024: condition-wait semantics"
    url: "https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html"
updated: 2026-10-27
translationKey: "operating-system/concurrency-atomicity-ordering-bugs"
---

Race không chỉ tạo kết quả sai ở một biến. Một thread có thể quan sát state nửa cập nhật, signal đến trước khi waiter ngủ, hoặc các thao tác reorder làm dữ liệu publish sai thứ tự. Phân loại lỗi giúp chọn primitive đúng.

## Atomicity violation

Một thao tác logic gồm nhiều bước nhưng thread khác xen vào giữa. Giả sử số dư là 100 và hai request cùng rút 80. Cả hai đọc 100 rồi cùng thấy đủ tiền; cuối cùng cả hai có thể báo thành công dù chỉ một phép trừ còn lại trong state. Từng phép đọc/ghi riêng có thể atomic, nhưng cả chuỗi kiểm tra-cập nhật không atomic. Khóa cần bao trùm toàn bộ invariant:

```text
lock(account)
if balance >= amount:
    balance -= amount
    result = success
else:
    result = insufficient_funds
unlock(account)
```

Khi state nằm trong database, transaction với điều kiện phù hợp có thể bảo vệ invariant đó. Chọn đúng phạm vi: khóa quá hẹp vẫn để lọt interleaving; khóa quá rộng giảm mức chạy song song.

## Ordering violation

Thread tạo worker trước khi gán `worker_config`; worker có thể chạy ngay và đọc con trỏ khi nó vẫn là `NULL`. Đây là **order violation**: chương trình cần bước khởi tạo xảy ra trước bước sử dụng nhưng chưa tạo cạnh đồng bộ.

```text
Khởi tạo: tạo worker → ghi worker_config → công bố ready
Worker:                         chờ ready → đọc worker_config
```

Đặt predicate `ready` dưới cùng mutex với `worker_config`; worker chờ trong vòng `while (!ready)`, còn khởi tạo ghi config rồi đặt `ready = true` và signal khi đang giữ mutex. Một cách khác là công bố cờ atomic bằng release store và đọc bằng acquire load nhận đúng giá trị đó. Khi ấy payload được ghi trước release có thể được đọc an toàn sau acquire, miễn là không có write đồng thời khác vào payload. Trong C++, truy cập đồng thời vào payload thường mà không đồng bộ có thể là data race và dẫn tới undefined behavior; relaxed load tự nó không publish payload. `volatile` trong một số ngôn ngữ chỉ ngăn tối ưu hóa nhất định, không thay đồng bộ thread ([C++ draft](https://eel.is/c%2B%2Bdraft/atomics.order)).

## Lost wakeup và predicate

Condition variable không lưu notification để waiter nhận sau. Nếu predicate được bảo vệ bởi cùng một mutex, waiter kiểm tra nó trong vòng `while` rồi gọi `wait`; API nhả mutex và đưa waiter vào trạng thái ngủ theo một thao tác nguyên tử. Producer cũng khóa mutex đó để đổi predicate, rồi notify. Khi thức dậy, waiter lấy lại mutex và kiểm tra predicate lần nữa, vì notification không bảo đảm điều kiện vẫn đúng lúc nó chạy ([POSIX.1-2024](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html)).

## Lock order và deadlock

Hai thread lấy lock theo thứ tự ngược có thể tạo chu trình. Áp thứ tự toàn cục, gom lock hoặc chuyển sang ownership/message passing. Lock hierarchy cần được tài liệu hóa và giữ nhất quán trên mọi đường code.

## Tách ba câu hỏi khi debug

- **Atomicity:** các thao tác nào phải thành một đơn vị không bị xen ngang?
- **Ordering:** sự kiện nào bắt buộc xảy ra trước sự kiện khác, và primitive nào tạo quan hệ đó?
- **Lifetime:** dữ liệu hoặc object được đọc có thể bị thay thế/giải phóng trong lúc dùng không?

Một mutex có thể giải quyết cả ba nếu mọi reader/writer cùng tuân theo nó. Atomic flag chỉ biểu diễn trạng thái; nó không tự giữ object còn sống sau khi thread khác thay thế hoặc giải phóng object đó.

## Tìm lỗi

- Vẽ state/invariant và liệt kê mọi reader/writer.
- Đánh dấu synchronization edge: mutex, atomic, channel, join.
- Xem lifetime/reclamation khi pointer chia sẻ.
- Dùng race detector/thread sanitizer và stress schedule; chúng giúp tìm lỗi nhưng không chứng minh absence.
- Tạo deterministic test/barrier để ép interleaving nghi vấn khi có thể.

## Tóm tắt

- Atomicity violation làm thao tác nhiều bước bị xen ngang.
- Ordering violation làm dữ liệu publish không đúng quan hệ.
- Lost wakeup do predicate check và wait không đồng bộ.
- Lock order không nhất quán gây deadlock.
- Công cụ phát hiện hỗ trợ nhưng invariant và memory model vẫn phải hiểu.

## Tự kiểm tra

**Mỗi biến atomic nghĩa check-then-act an toàn?** Không.

**`volatile` luôn đủ cho producer-consumer?** Không.

**Race detector pass nghĩa không có race?** Không; nó chỉ quan sát các execution được chạy.

## Đọc tiếp

Barrier và producer-consumer là các pattern phối hợp phổ biến; xem cách tổ chức đồng bộ theo phase.
