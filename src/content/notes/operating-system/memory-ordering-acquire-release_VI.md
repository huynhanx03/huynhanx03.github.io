---
title: "Acquire/release và happens-before"
category: "Operating System"
tags: ["concurrency", "atomic", "memory-model"]
description: "Theo dấu một lần publish dữ liệu qua atomic flag, hiểu happens-before và biết chính xác release/acquire bảo đảm điều gì."
updated: 2026-10-29
translationKey: "operating-system/memory-ordering-acquire-release"
---

## 1. Atomicity và thứ tự bộ nhớ trả lời hai câu hỏi khác nhau

Một atomic operation bảo đảm thao tác trên **chính atomic object đó** tuân theo hợp đồng nguyên tử của ngôn ngữ. Nhưng điều đó chưa tự nói lên thread khác được phép suy ra gì về những biến khác.

Memory ordering trả lời câu hỏi thứ hai: nếu thread này công bố một trạng thái, những thao tác nào trước đó được xem là xảy ra trước những thao tác nào ở thread nhận? C++ và C định nghĩa câu trả lời bằng quan hệ như *sequenced-before*, *synchronizes-with* và *happens-before*. Đây là quy tắc của chương trình, không phải lời hứa rằng CPU phải ghi mọi thứ xuống RAM.

## 2. Dùng release/acquire để công bố dữ liệu

Ví dụ dưới đây công bố một giá trị đúng một lần. Hai hàm chạy trên hai thread khác nhau.

```cpp
#include <atomic>
#include <iostream>
#include <thread>

int payload = 0;
std::atomic<bool> ready{false};

void producer() {
    payload = 42;
    ready.store(true, std::memory_order_release);
}

void consumer() {
    while (!ready.load(std::memory_order_acquire)) {
        // Chờ lần công bố đầu tiên trong ví dụ nhỏ này.
    }
    std::cout << payload << '\n';
}

int main() {
    std::thread writer(producer);
    std::thread reader(consumer);
    writer.join();
    reader.join();
}
```

Lần theo thứ tự:

1. `payload = 42` được thực hiện trước lệnh `store(..., release)` trong producer.
2. Vòng lặp chỉ đi tiếp khi một lần `load(..., acquire)` đọc được `true` do lần release store đó ghi.
3. Trong trường hợp này, release store **synchronizes-with** acquire load.
4. Vì thế phép ghi `payload` *happens-before* phép đọc `payload`: ghi được sequenced-before release, release đồng bộ với acquire, rồi acquire được sequenced-before phép đọc.

Không có phép ghi nào khác vào `payload` sau khi công bố, nên consumer đọc được `42`. Nếu acquire vẫn đọc `false`, nó chưa nhận được tín hiệu công bố; nhánh đó không đọc `payload`.

Lập luận này dựa trên các giả định cụ thể: chỉ có một lần công bố; payload đã được ghi xong trước release; consumer chỉ đọc sau khi acquire nhận tín hiệu; không thread nào sửa payload đồng thời sau đó. Bỏ một giả định thì cần một giao thức đồng bộ khác.

## 3. Vì sao `relaxed` không đủ để công bố payload

Nếu thay hai thứ tự ở trên bằng `memory_order_relaxed`, cờ `ready` vẫn là atomic và các thao tác trên chính cờ vẫn không bị xé thành một phần. Nhưng relaxed không tạo quan hệ đồng bộ với `payload`:

```cpp
payload = 42;
ready.store(true, std::memory_order_relaxed);

// Thread khác
if (ready.load(std::memory_order_relaxed)) {
    std::cout << payload << '\n'; // Không có happens-before bảo vệ phép đọc này.
}
```

Nếu hai thread truy cập `payload` theo cách xung đột mà không có quan hệ *happens-before*, chương trình C/C++ có data race trên biến thường và hành vi là undefined. Đừng kết luận rằng “đã đọc thấy cờ `true` thì chắc chắn payload cũng mới”: relaxed chỉ nói về atomic object, không thiết lập mối nối cần thiết cho dữ liệu còn lại.

Relaxed vẫn hữu ích cho bộ đếm độc lập mà giá trị của nó không công bố hay bảo vệ trạng thái khác. Chọn nó phải xuất phát từ invariant cần bảo đảm, không phải từ việc nó trông nhanh hơn.

## 4. Khi nào acquire thực sự ghép với release?

Acquire cần đọc giá trị từ release store tương ứng trên **cùng atomic object**, hoặc từ một side effect thuộc release sequence của nó theo quy tắc ngôn ngữ. Chỉ đặt chữ `acquire` lên một load bất kỳ không tự tạo quan hệ đồng bộ. Trong ví dụ một lần ở trên, điều kiện này dễ kiểm tra vì `ready` chỉ chuyển từ `false` sang `true` một lần.

Nếu tái sử dụng cờ boolean cho nhiều vòng gửi dữ liệu, giá trị `true` có thể thuộc về một vòng cũ. Khi đó consumer có thể tưởng mình đã nhận dữ liệu mới dù chưa nhận tín hiệu của vòng mới. Hãy dùng sequence number, quyền sở hữu buffer, mutex hoặc giao thức đã được chứng minh để phân biệt các thế hệ; acquire/release không tự giải quyết vòng đời và tái sử dụng dữ liệu.

## 5. Bảo đảm này không có nghĩa là gì?

- **Không phải lệnh “flush mọi cache xuống RAM”.** Release/acquire là semantics ordering mà compiler và phần cứng phải thực hiện theo memory model. Cách hiện thực phụ thuộc kiến trúc.
- **Không bảo đảm consumer sẽ thấy `true` trước một thời hạn.** Acquire quy định điều gì nếu load nhận được giá trị công bố; nó không bảo đảm thread được scheduler chạy đúng lúc hay vòng chờ có fairness.
- **Không bảo vệ các lần ghi sau release.** Quan hệ publish chỉ nối những thao tác đứng trước release với các thao tác đứng sau acquire. Nếu producer tiếp tục sửa payload trong khi consumer đọc, cần đồng bộ thêm.
- **Không tự biến nhiều biến thành một giao dịch nguyên tử.** Nếu invariant gồm nhiều field, một cờ atomic đơn lẻ chưa chắc đủ.

Vòng spin trong ví dụ giúp nhìn rõ giao thức, nhưng thường không phải cách chờ phù hợp cho ứng dụng. Dùng mutex, condition variable hoặc primitive chờ/đánh thức khi cần chặn thread. Chúng cũng tạo quan hệ đồng bộ theo hợp đồng API và thường dễ lập luận hơn.

## 6. Fence và mutex

Fence không phải phép sửa lỗi có thể đặt tùy ý quanh một data race. Fence chỉ có tác dụng trong giao thức atomic có quan hệ nối phù hợp; nếu không xác định được atomic operation nào truyền tín hiệu giữa hai thread, fence đứng riêng không công bố dữ liệu.

Với mutex, mô hình thường đơn giản hơn: thread ghi dữ liệu rồi unlock; thread khác lock **cùng mutex** rồi đọc. Lock/unlock theo hợp đồng của API tạo thứ tự đồng bộ cần thiết. Dùng mutex trước; chỉ viết giao thức atomic riêng khi có lý do rõ và có thể chứng minh các đường chạy.

## 7. Tự kiểm tra

**Consumer load `false` bằng acquire. Nó đã được phép đọc payload vừa ghi chưa?** Chưa. Lần load đó chưa nhận tín hiệu từ release store. Trong ví dụ, consumer tiếp tục chờ và chỉ đọc payload sau lần load thành công.

**Producer ghi payload sau release store. Acquire của consumer có làm lần ghi sau đó an toàn không?** Không. Lần ghi đó không đứng trước release nên không nằm trong quan hệ publish vừa lập; cần đồng bộ riêng.

**Cờ dùng relaxed đã báo `true`. Vì sao vẫn có thể sai khi payload là biến thường?** Vì load không synchronizes-with store; không có happens-before bảo vệ phép đọc payload, nên có thể xảy ra data race.

## Đọc tiếp

Xem [Atomic operation và memory ordering](/vi/notes/operating-system/atomic-operations-memory-order/) để phân biệt atomicity, ordering và invariant nhiều biến; xem [Lock và mutex](/vi/notes/operating-system/locks-and-mutexes/) để dùng primitive đồng bộ cấp cao hơn.

## Nguồn chuẩn

- [WG21 C++ working draft N5014 (2025)](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2025/n5014.pdf), các mục `[atomics.order]` và `[intro.races]`: relaxed, release/acquire, happens-before và data race.
- [WG14 C11 committee draft N1570](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf), §§5.1.2.4 và 7.17.3: quan hệ happens-before, release/acquire, relaxed và data race.
