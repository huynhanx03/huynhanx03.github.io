---
title: "Cache coherence giữa nhiều lõi"
category: "Operating System"
tags: ["cpu", "cache coherence", "multiprocessor", "memory model"]
description: "Hiểu cache line ownership, invalidation, false sharing và khác biệt giữa coherence với consistency."
sources:
  - title: "C++ draft: Order and consistency"
    url: "https://eel.is/c%2B%2Bdraft/atomics.order"
updated: 2026-10-30
translationKey: "operating-system/cpu-cache-coherence-multiprocessor"
---

Mỗi CPU core có thể giữ một bản sao của dữ liệu trong cache riêng. Nếu core 0 ghi một địa chỉ mà core 1 đang cache, các bản sao phải được phối hợp để core 1 không đọc mãi giá trị cũ. Cơ chế cache coherence theo dõi quyền sở hữu và trạng thái của **cache line** — một vùng nhiều byte — để các core có cách nhìn nhất quán về những lần ghi lên cùng địa chỉ.

## Theo một lần ghi qua protocol invalidate

Giả sử cache của hai core cùng giữ line chứa `x=0`. Khi core 0 ghi `x=1`, protocol **write-invalidate** yêu cầu các bản sao khác bỏ trạng thái có thể đọc; core 0 lấy quyền ghi line. Sau đó core 1 đọc `x`, phải lấy dữ liệu mới từ hệ thống cache/bộ nhớ và có thể cùng giữ bản sạch với core 0. Nếu core 1 ghi tiếp `x=2`, nó lại xin quyền ghi và làm bản đọc của core 0 mất hiệu lực.

| Bước | Core 0 | Core 1 | Điều gì xảy ra? |
| --- | --- | --- | --- |
| Ban đầu | có `x=0` | có `x=0` | Cả hai giữ bản có thể đọc |
| Core 0 ghi `x=1` | có quyền ghi, giá trị mới | bản sao mất hiệu lực | Core 0 có thể ghi cục bộ |
| Core 1 đọc `x` | `x=1` | nhận `x=1` | Yêu cầu coherence lấy bản mới nhất |
| Core 1 ghi `x=2` | bản đọc bị vô hiệu | có quyền ghi, `x=2` | Quyền ghi chuyển sang core 1 |

Đây là trace khái niệm, không phải tên state hay chuỗi thông điệp cố định của một CPU. Một protocol **write-update** có thể phát giá trị mới để cập nhật các bản đọc thay vì đánh dấu chúng invalid. Invalidate thường tránh phát lại dữ liệu cho những reader chưa cần đọc; update có thể hữu ích khi nhiều core sắp đọc nhưng mỗi lần ghi đều tạo traffic. Cache write-back làm việc khó hơn: bộ nhớ chính có thể còn giữ giá trị cũ trong khi bản mới đang nằm trong cache có quyền ghi, nên protocol phải biết nơi lấy dữ liệu mới. MESI-like là một họ mô hình quen thuộc; state và chi tiết truyền dữ liệu tùy kiến trúc.

## False sharing

Coherence hoạt động theo cache line chứ không theo từng biến. Giả sử `workerA` tăng biến `countA`, còn `workerB` tăng `countB`; hai biến độc lập nhưng nằm trên cùng line. Mỗi lần một core ghi biến của mình, nó vẫn cần quyền cho cả line và có thể làm bản line của core kia invalid. Line vì thế chạy qua lại giữa core dù chương trình không chia sẻ logic hai biến: đó là **false sharing**.

False sharing không tự tạo data race; hai biến riêng vẫn có thể được cập nhật đúng. Vấn đề là chi phí hiệu năng. Padding/alignment hoặc chia dữ liệu theo core có thể giảm việc chuyển line, nhưng làm tăng bộ nhớ, có thể gây lãng phí cache và phụ thuộc line size/kiến trúc. Trước khi sửa layout, đo workload và kiểm tra xem line có thật sự bị tranh chấp.

## Coherence khác memory consistency

Coherence giúp các core thống nhất cách nhìn những lần ghi vào cùng một địa chỉ. Memory consistency còn quy định quan hệ thứ tự giữa các thao tác trên những địa chỉ khác nhau. Ví dụ, với hai `std::atomic<int>` ban đầu bằng 0, thread A lần lượt ghi `x=1` rồi `y=1` bằng `memory_order_relaxed`; thread B đọc được `y=1` vẫn có thể đọc `x=0`. Hai atomic riêng lẻ đều coherent, nhưng thao tác relaxed không tạo quan hệ đồng bộ nối hai lần ghi. Nếu B đọc `y` bằng acquire và lần đọc đó nhận giá trị từ lần ghi release của A, quan hệ đồng bộ có thể làm lần ghi `x` trước đó hiển thị với B ([C++ draft](https://eel.is/c%2B%2Bdraft/atomics.order)). Vì vậy coherence không thay lock/atomic có ordering phù hợp khi cần publish một nhóm trạng thái.

## Coherence không làm thao tác nhiều bước thành atomic

Giả sử danh sách liên kết có `head=A`, `A.next=B`. Hai thread cùng gọi `List_Pop` mà không khóa:

1. Cả hai đọc `head` và giữ `tmp=A` trong biến riêng.
2. Cả hai đọc giá trị của A.
3. Thread 1 ghi `head=B`; thread 2 cũng ghi `head=B`.
4. Cả hai có thể trả về giá trị của A; một thread có thể giải phóng A trong khi thread kia còn dùng nó.

Coherence có thể phối hợp hai lần ghi lên `head`, nhưng không gộp toàn bộ chuỗi đọc–tính–ghi–giải phóng thành một thao tác không thể xen kẽ. Mutex có thể bảo vệ invariant của cả thao tác. Cấu trúc lock-free cần atomic operation và quy tắc thu hồi bộ nhớ được thiết kế riêng; chỉ đổi `head` thành atomic chưa tự giải quyết lifetime của node.

## Scalability và traffic

Một counter toàn cục có thể serialize do line ownership dù phép tăng atomic. Sharding counter giảm write sharing rồi merge kết quả sau. Các thuật toán lock-free cũng tạo coherence traffic, không loại contention phần cứng.

## Tóm tắt

- Coherence phối hợp cache line của cùng address giữa core.
- Invalidation/ownership làm line chuyển quyền giữa core; write-update là một lựa chọn khác.
- False sharing do biến độc lập cùng line.
- Coherence không khiến thao tác nhiều bước trở thành atomic.
- Coherence không thay memory-order synchronization.
- Sharding giảm hot line nhưng cần merge/consistency.

## Tự kiểm tra

**Cache coherent nghĩa mọi thread luôn thấy mọi ghi ngay theo code order?** Không; memory model và synchronization vẫn quan trọng.

**False sharing là race condition?** Không nhất thiết; có thể code đúng nhưng hiệu năng kém.

**Atomic increment tránh coherence traffic?** Không; nó cần quyền sở hữu line.

**Hai thread pop cùng một list có thể cùng lấy phần tử đầu dù cache coherent không?** Có. Coherence phối hợp giá trị của từng địa chỉ; mutex hoặc thuật toán concurrent đúng mới bảo vệ chuỗi thao tác trên invariant của list.

**Nếu `countA` và `countB` không bao giờ được thread khác đọc, chúng có thể false-share không?** Có. Chỉ cần hai core ghi hai byte/word trên cùng cache line là quyền sở hữu line vẫn có thể chuyển qua lại.

## Đọc tiếp

Liên kết với [atomic operations](/vi/notes/operating-system/atomic-operations-memory-order/) và scheduling đa lõi.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 10 §§10.1–10.2: cache locality, cache coherence trên hệ bus, snooping/invalidate/update, write-back, và ví dụ hai CPU cùng sửa đầu danh sách mà coherence không thay thế mutual exclusion.
- [C++ draft: Order and consistency](https://eel.is/c%2B%2Bdraft/atomics.order): release/acquire và memory ordering trong ví dụ hai biến atomic.
