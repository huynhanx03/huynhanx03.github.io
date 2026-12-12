---
title: "Phát hiện và phục hồi deadlock"
category: "Operating System"
tags: ["concurrency", "deadlock", "resource"]
description: "Khi hệ thống không ngăn deadlock từ đầu, có thể phát hiện chu trình và chọn cách phục hồi với chi phí được kiểm soát."
updated: 2026-10-28
translationKey: "operating-system/deadlock-detection-recovery"
---

Deadlock xảy ra khi một tập process/thread chờ tài nguyên theo chu trình và không thành viên nào có thể tiến tới nhả tài nguyên. Nếu hệ thống chọn detection/recovery thay vì ngăn trước mọi deadlock, nó cần theo dõi ai đang giữ gì, ai đang đợi gì, rồi tìm một cách phá trạng thái kẹt.

## Phát hiện

Với một instance mỗi loại tài nguyên, wait-for graph có chu trình thì có deadlock. Ví dụ A giữ `L1` và đợi `L2`, B giữ `L2` và đợi `L1`; hai cạnh `A → B` và `B → A` tạo vòng.

Khi một loại tài nguyên có nhiều instance, chỉ thấy vòng là chưa đủ. Giả sử hệ thống có hai instance `R1` và một instance `R2`:

| Thread | Đang giữ `(R1, R2)` | Còn cần `(R1, R2)` để tiếp tục |
| --- | ---: | ---: |
| A | `(1, 0)` | `(0, 1)` |
| B | `(0, 1)` | `(1, 0)` |
| Đang trống | `(1, 0)` | — |

A chờ `R2` do B giữ; B chờ một `R1` do A giữ, nên đồ thị có vòng. Nhưng còn một `R1` trống: hệ thống cấp nó cho B, B hoàn tất và nhả `R1` cùng `R2`, rồi A tiếp tục. Đây là trạng thái có vòng chờ nhưng chưa deadlock.

Với nhiều instance, detector có thể bắt đầu bằng `Work = Available`. Lặp lại: tìm thread chưa được đánh dấu hoàn tất mà request hiện tại không vượt quá `Work`; giả lập thread đó chạy xong, rồi cộng tài nguyên nó đang giữ vào `Work`. Mô hình giả định sau khi request đang chờ được đáp ứng, thread có thể hoàn tất và nhả phần đã cấp phát; nếu nó tiếp tục phát sinh một request chặn khác trước khi xong, detector cần xét trạng thái mới. Nếu cuối cùng còn thread chưa thể hoàn tất, chúng là nhóm đang mắc kẹt theo mô hình trong snapshot đó. Cách xét này giả định request và allocation được chụp nhất quán; một snapshot lệch thời điểm có thể tạo kết luận sai.

Theo ví dụ trên, thứ tự kiểm tra có thể theo dõi như sau. Cặp số trong bảng luôn theo thứ tự `(R1, R2)`:

| Bước | `Work` trước khi xét | Request có thể được đáp ứng? | Giả lập thread hoàn tất rồi cập nhật `Work` |
| --- | ---: | --- | --- |
| Bắt đầu | `(1, 0)` | — | — |
| Xét A | `(1, 0)` | Không: A cần `(0, 1)` | Giữ nguyên `(1, 0)` và xét thread khác |
| Xét B | `(1, 0)` | Có: B cần `(1, 0)` | B trả lại phần đang giữ `(0, 1)`, nên `Work = (1, 1)` |
| Xét lại A | `(1, 1)` | Có: A cần `(0, 1)` | A trả lại phần đang giữ `(1, 0)`, nên `Work = (2, 1)` |

Điểm dễ nhầm là vì sao sau khi B hoàn tất, `Work` chỉ cộng `Allocation_B = (0, 1)`, chứ không cộng thêm request `(1, 0)`. Để giả lập B hoàn tất, detector tạm cấp `R1` đang có cho B; khi B kết thúc, `R1` được trả lại đúng nơi nó vừa lấy ra. Vì vậy `Work_sau = Work_trước − Request_B + Allocation_B + Request_B = Work_trước + Allocation_B`. Hai lần chuyển `R1` triệt tiêu nhau; phần làm `Work` tăng ròng là tài nguyên B đã giữ trước snapshot, tức `(0, 1)`. Vì A rồi cũng hoàn tất được, chu trình trong đồ thị không phải deadlock.

Trong ứng dụng, lock graph có thể được instrument để phát hiện thứ tự khóa đảo ngược. Thread dump và trace chờ lock giúp tìm chu trình thực tế, nhưng một snapshot không luôn chứng minh deadlock: thread có thể đang đợi I/O, một callback hoặc dịch vụ bên ngoài vẫn có khả năng hoàn tất. Nên ghép trạng thái chờ với chủ sở hữu tài nguyên, thời gian chờ, tiến triển qua nhiều snapshot và ranh giới timeout của thao tác.

## Phục hồi

Có thể hủy một task, rollback transaction, thu hồi tài nguyên có thể preempt hoặc restart một service. Với transaction, rollback về savepoint hoặc bắt đầu lại có thể an toàn nếu thao tác có ranh giới rõ và side effect bên ngoài được xử lý riêng. Với mutex trong process, cưỡng bức dừng thread đang giữ khóa có thể để invariant dở dang; thường phải dừng/restart đơn vị sở hữu lớn hơn có thể khôi phục an toàn.

Chọn nạn nhân theo độ ưu tiên, lượng công việc sẽ mất, khả năng rollback, chi phí khởi động lại và tác động lên dữ liệu/dịch vụ. Nếu luôn chọn cùng một task, hệ thống có thể biến deadlock thành starvation; có thể tính số lần bị chọn hoặc tăng chi phí của task theo mỗi lần rollback. Sau khi phá vòng, cần xác nhận tài nguyên đã được trả, invariant được khôi phục và request bị hủy có thể retry an toàn.

Timeout giúp phát hiện chờ lâu nhưng không tự giải quyết consistency và cũng không chứng minh chắc chắn có deadlock. Cần cleanup handler, transaction boundary, thao tác idempotent hoặc supervisor có thể restart an toàn. Trước khi retry, xác định yêu cầu trước đã commit hay chưa để tránh tạo side effect hai lần.

## Tự kiểm tra

**Timeout nghĩa là deadlock chắc chắn?** Không; có thể chỉ là thao tác chậm.

**Hủy một thread đang giữ lock luôn an toàn?** Không.

**Có vòng chờ với nhiều instance `R1` và `R2` thì chắc chắn deadlock?** Không. Nếu còn một instance đủ để một thread hoàn tất và nhả tài nguyên, vòng có thể tự tan.

**Khi detector đánh dấu A còn request `(0,1)` và B còn request `(1,0)`, `Available=(1,0)`, ai có thể chạy trước?** B có thể lấy `R1`, hoàn tất và nhả tài nguyên; khi đó `Work=(1,1)`, nên A có thể lấy `R2` rồi hoàn tất. Request của B không làm `Work` tăng ròng: B nhận `R1` để chạy rồi trả lại nó; phần tăng ròng là `R2` B đã giữ từ trước.

**Timeout rồi retry có luôn an toàn?** Không. Lần trước có thể đã ghi dữ liệu hoặc gọi hệ thống khác trước khi mất phản hồi.

## Đọc tiếp

Prevention thường phá một điều kiện cần của deadlock bằng thứ tự lock hoặc quy tắc cấp phát. Thuật toán vector `Work`/`Request` được đối chiếu thêm với [MIT Operating Systems Lecture Notes: Deadlock](https://people.csail.mit.edu/rinard/teaching/osnotes/h4.html); OSTEP chương 32 trình bày chiến lược phát hiện bằng đồ thị tài nguyên và chu trình, không trình bày bảng vector này.
