---
title: "Deadlock, livelock và starvation"
category: "Operating System"
tags: ["concurrency", "deadlock", "livelock", "starvation"]
description: "Phân biệt ba kiểu tiến trình không hoàn thành, hiểu điều kiện deadlock và các cách phòng tránh."
updated: 2026-10-28
translationKey: "operating-system/deadlocks-and-livelocks"
---

Hai thread có thể không sai dữ liệu nhưng vẫn không hoàn thành việc. **Deadlock** là nhóm thread chờ tài nguyên do nhau giữ, tạo vòng phụ thuộc. **Livelock** là các thread vẫn hoạt động nhưng liên tục nhường/đổi trạng thái mà không tiến tới kết quả. **Starvation** là một thread bị bỏ đói vì liên tục không được cấp tài nguyên.

## Ví dụ deadlock

Thread A giữ lock L1 rồi chờ L2; thread B giữ L2 rồi chờ L1. Cả hai không thể tiếp tục:

```text
A: lock(L1) ── chờ L2
B: lock(L2) ── chờ L1
```

Hệ thống có thể vẫn sử dụng CPU ở nơi khác, nên deadlock không đồng nghĩa toàn máy treo. Process bị deadlock có thể giữ tài nguyên và làm các request sau ùn lại.

Dining philosophers minh họa vòng chờ: mỗi người cầm nĩa bên trái rồi đợi nĩa bên phải. Nếu tất cả cùng lấy nĩa trái trước, mỗi người giữ một tài nguyên và chờ người kế bên — tạo circular wait. Đánh số nĩa và luôn lấy theo thứ tự toàn cục sẽ phá vòng; trong ví dụ năm người, cho một người lấy nĩa theo thứ tự ngược cũng đủ phá đối xứng. Điều đó loại deadlock theo chu trình này nhưng tự nó chưa đảm bảo mọi người được phục vụ công bằng.

## Bốn điều kiện Coffman

Deadlock cổ điển cần đồng thời bốn điều kiện:

1. **Mutual exclusion:** tài nguyên chỉ một bên dùng tại một thời điểm.
2. **Hold and wait:** thread giữ tài nguyên trong lúc chờ thêm tài nguyên.
3. **No preemption:** không thể cưỡng bức lấy tài nguyên khỏi thread.
4. **Circular wait:** tồn tại vòng chờ tài nguyên.

Phòng deadlock bằng cách phá một điều kiện, chẳng hạn áp thứ tự toàn cục lên lock, lấy tất cả tài nguyên cùng lúc, hoặc dùng timeout/cancellation phù hợp. Timeout không phải lời giải phổ quát: thao tác có thể đã gây side effect trước khi timeout.

Với hàm nhận nhiều lock động, gán mỗi lock một **rank ổn định** rồi lấy lock theo rank tăng dần. Hai caller nhận `L1,L2` và `L2,L1` vẫn acquire theo cùng thứ tự. Không dùng phép so sánh con trỏ thô như một quy tắc phổ quát: thứ tự giữa object không liên quan phụ thuộc ngôn ngữ và runtime. `trylock` rồi nhả lock đã lấy nếu lock kế tiếp bận cũng có thể tránh chờ vòng; nhưng hai thread có thể lặp lại cùng nhịp và livelock, nên backoff ngẫu nhiên đôi khi giúp. Khi retry, phải trả cả resource phụ đã lấy và hoàn tác phần state đã đổi. Thứ tự lock thường đơn giản, dễ kiểm tra hơn giao thức retry.

Lock hierarchy chỉ đúng nếu mọi đường gọi tuân theo nó, kể cả callback và helper lồng nhau. Khi một API cần giữ hai object lock cùng lúc, hãy nêu rõ thứ tự trong contract hoặc gom thao tác vào một abstraction có thứ tự thống nhất; nếu chỉ sửa một call site, deadlock có thể còn ở đường khác.

Lock ẩn bên trong API cũng tạo phụ thuộc. Ví dụ, `v1.addAll(v2)` có thể khóa cả `v1` lẫn `v2`; nếu luồng khác đồng thời gọi `v2.addAll(v1)` và mỗi lời gọi khóa object đích trước, hai lời gọi sẽ lấy lock theo thứ tự ngược. Người gọi không thấy thao tác `lock` nào, nhưng chu trình vẫn có thật. API nhiều object nên tự sắp thứ tự khóa ổn định hoặc công bố rõ thứ tự mà caller phải tuân theo.

Phân biệt ba chiến lược: **prevention** phá một điều kiện cần (thường circular wait); **avoidance** chỉ cấp tài nguyên/lên lịch nếu biết trước nhu cầu và trạng thái an toàn (ví dụ Banker), nên hiếm dùng cho workload tổng quát; **detection/recovery** cho deadlock xảy ra rồi tìm chu trình và hủy/rollback/restart một nạn nhân. Mỗi cách đổi chi phí thiết kế, mức concurrency và khả năng phục hồi.

Phá **hold-and-wait** bằng cách yêu cầu lấy mọi lock cùng lúc có thể làm giảm concurrency và buộc caller biết chi tiết bên trong của hàm. Một global gate trước mọi lần lấy lock cũng phá chu trình nhưng biến gate thành điểm tranh chấp. `trylock` tránh giữ lock này trong lúc chờ lock kia, nhưng retry không có nhịp backoff vẫn có thể livelock. Chọn biện pháp dựa trên dependency thật, không áp một mẹo cho mọi lock.

### Tránh deadlock bằng cách lập lịch

Một scheduler có thể tránh deadlock nếu biết trước thread nào có thể cần lock nào. Ví dụ của sách dùng hai lock `L1`, `L2` và hai CPU:

| Thread | Có thể cần `L1` | Có thể cần `L2` |
| --- | --- | --- |
| `T1` | Có | Có |
| `T2` | Có | Có |
| `T3` | Không | Có |
| `T4` | Không | Không |

Scheduler không cho `T1` và `T2` chạy đồng thời, nhưng có thể cho `T3` chạy cùng một trong hai: `T3` chỉ lấy `L2`, nên không giữ một lock rồi chờ lock còn lại để khép chu trình. Nếu `T1`, `T2` và `T3` đều có thể cần cả hai lock, lịch an toàn có thể phải tuần tự hóa cả ba. Cách này đổi concurrency lấy bảo đảm an toàn; nó chỉ khả thi khi scheduler biết trước tập task và nhu cầu tài nguyên. Banker là ví dụ cùng họ ý tưởng nhưng cần khai báo nhu cầu tối đa và trạng thái cấp phát.

## Livelock và starvation

Hai thread có thể mỗi lần thấy xung đột đều nhả lock rồi thử lại cùng lúc; chúng hoạt động liên tục nhưng không ai lấy được tài nguyên. Random backoff hoặc điều phối công bằng có thể giúp.

Starvation thường đến từ ưu tiên cố định hoặc scheduler/tài nguyên không công bằng. Aging, quota và fairness queue giảm rủi ro nhưng có thể làm giảm throughput ở nơi khác.

## Cách phòng và phát hiện

- Quy định thứ tự acquire lock và ghi rõ trong code.
- Giữ critical section ngắn, tránh I/O/callback khi đang giữ lock.
- Dùng try-lock hoặc timeout khi semantics cho phép và có kế hoạch rollback.
- Thu thập thread dump/stack trace khi hệ thống kẹt.
- Ghi log việc chờ lock kèm danh tính tài nguyên và thời gian chờ.

Phát hiện deadlock có thể dựa vào wait-for graph: node là thread/resource, cạnh biểu diễn quan hệ chờ/giữ. Vòng trong đồ thị chỉ ra chu trình ứng viên; việc kết luận chính xác phụ thuộc mô hình tài nguyên và khả năng share.

Ví dụ, A giữ `L1` và đợi `L2`, còn B giữ `L2` và đợi `L1`. Wait-for graph có cạnh `A → B` và `B → A`; chu trình cho thấy cả hai đang đợi nhau. Khi mỗi tài nguyên chỉ có một instance, chu trình chỉ ra deadlock. Nếu một loại tài nguyên có nhiều instance, chu trình đơn thuần chưa đủ; cần xét số instance còn trống, ai đang giữ chúng và các request còn lại.

## Không khóa vẫn cần bảo đảm tiến triển

CAS loop có thể cập nhật state mà không giữ mutex. Nếu một thread thử lại vì giá trị đã đổi, các thread khác vẫn có thể hoàn tất; đây thường là **lock-free** progress. Nhưng một thread riêng lẻ có thể thử mãi và bị starvation. **Wait-free** mạnh hơn: mỗi thao tác hoàn tất trong số bước hữu hạn của chính nó. Một CAS loop không tự bảo đảm wait-free.

Ví dụ, để cộng `delta` vào `x`, một thread đọc giá trị cũ, tính giá trị mới rồi thử thay `x` chỉ khi nó vẫn bằng giá trị cũ:

```text
repeat:
    old = atomic_load(x)
    new = old + delta
until compare_exchange(x, old, new) succeeds
```

Nếu thread khác đổi `x` sau lần đọc, phép so sánh thất bại và thread tính lại từ giá trị mới. Cách này tránh khóa tường minh cho phép cập nhật đơn giản, nhưng tranh chấp cao vẫn làm nhiều lần thử thất bại; nó không tự bảo đảm lifetime của node, publication an toàn cho các trường liên quan nếu memory order sai, hay fairness cho một thread cụ thể.

Lock-free linked list còn phải giải quyết lifetime: sau khi gỡ node, không được giải phóng bộ nhớ khi thread khác vẫn có thể đọc node đó. Hazard pointer, epoch-based reclamation hoặc cơ chế tương đương mới bảo vệ được việc thu hồi. Bỏ mutex không đồng nghĩa bỏ đồng bộ, lỗi tiến triển hoặc lỗi bộ nhớ.

## Tóm tắt

- Deadlock là chờ vòng; livelock là hoạt động không tiến; starvation là bị bỏ đói.
- Bốn điều kiện Coffman cung cấp cách suy nghĩ về phòng ngừa deadlock.
- Lock ordering là biện pháp thực dụng để phá circular wait.
- Timeout cần semantics xử lý side effect, không chỉ bỏ qua lỗi.
- Thread dump và wait graph hỗ trợ tìm nguyên nhân.

## Tự kiểm tra

**Deadlock luôn làm CPU utilization 0%?** Không. Các thread khác vẫn có thể chạy.

**Timeout đảm bảo thao tác được rollback?** Không. Thao tác có thể đã commit ở tầng khác.

**Livelock giống deadlock?** Cả hai không tiến tới hoàn tất, nhưng livelock vẫn tiêu tốn công việc và thay đổi trạng thái.

## Đọc tiếp

Event-based concurrency dùng event loop thay vì một thread chờ cho mỗi I/O; nó giải quyết dạng vấn đề khác chứ không tự loại mọi race.

Nguồn: OSTEP, chương 32, §§32.1–32.4, Hình 32.1–32.2.
