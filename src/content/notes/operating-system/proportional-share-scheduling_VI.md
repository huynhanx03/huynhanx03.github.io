---
title: "Chia CPU theo tỷ lệ: quyền dùng tài nguyên và giới hạn của nó"
category: "Operating System"
tags: ["scheduling", "lottery scheduling", "fairness"]
description: "Hiểu ticket biểu diễn phần CPU ra sao, cách chia ticket theo nhóm và vì sao share không đồng nghĩa với một mức CPU tối đa."
updated: 2026-10-28
translationKey: "operating-system/proportional-share-scheduling"
---

FCFS, SJF và Round Robin chọn job theo thứ tự, độ dài hoặc lượt chạy. Một hệ thống nhiều người dùng đôi khi cần đặt mục tiêu khác: khi nhiều nhóm cùng tranh CPU, mỗi nhóm nhận một tỷ lệ đã thỏa thuận. **Proportional-share scheduling** biểu diễn phần được quyền dùng bằng trọng số, rồi phân phối CPU theo tương quan giữa các trọng số.

Ví dụ, nếu hai job đều runnable và có lần lượt 75, 25 ticket, mục tiêu dài hạn là chia CPU theo tỷ lệ 75% và 25%. Con số ticket biểu diễn **share tương đối**; nó không phải phần trăm bảo đảm trong từng quantum, cũng không phải giới hạn cứng cấm job dùng CPU khi máy còn rảnh.

## Chỉ các job đang tranh CPU mới tham gia chia lượt

Giả sử A có 75 ticket, B có 25, cả hai luôn runnable. Lottery rút một ticket từ tổng 100 ở mỗi lần quyết định. A có xác suất `75/100`; B có xác suất `25/100`. Nếu A block vì I/O, nó không thể thắng khi đang blocked. Một scheduler có thể phân phối các lượt khả dụng cho B thay vì để phần của A biến thành CPU idle.

Vì vậy, “A nhận 75%” chỉ có nghĩa khi đã nói rõ **tranh chấp nào**, **những task nào active**, **trong khoảng thời gian nào**, và **đo trên CPU hay nhóm nào**. Nếu các sibling cgroup khác nhau cùng hoạt động, weight của chúng có thể quyết định tỷ lệ trong phạm vi nhóm đó; cấu trúc cha-con tạo thêm một tầng phân bổ.

## Currency biến phần của người dùng thành phần toàn hệ thống

Nếu hệ thống chia ticket trực tiếp cho từng process, một user có nhiều process có thể nhận tổng phần lớn hơn người chỉ có một process. **Ticket currency** cho phép mỗi user chia ngân sách của mình theo đơn vị riêng, rồi hệ thống đổi sang global ticket trước khi rút thăm.

Giả sử User A được cấp 100 ticket toàn cục và chia cho A1, A2 mỗi job 500 ticket trong currency riêng, tổng 1000. Mỗi job đổi thành `500/1000 × 100 = 50` ticket toàn cục. User B được 100 ticket toàn cục, có một job B1 nhận toàn bộ 10 ticket trong currency riêng, nên đổi thành 100 global ticket. Lottery toàn hệ thống dùng 200 ticket: A1 25%, A2 25%, B1 50%. Số process của user không tự làm tăng ngân sách tổng đã cấp cho user ấy.

Currency giúp **chia phần đã được cấp**; nó không tự trả lời ai nên nhận bao nhiêu ticket từ đầu. Gán share theo người dùng, dịch vụ, SLA hay workload vẫn là một quyết định chính sách.

## Transfer và inflation thay đổi quyền tạm thời

Trong client/server, client có thể tạm **transfer** ticket cho server đang xử lý yêu cầu của mình. Server có thêm cơ hội được chọn trong lúc phục vụ client, rồi trả ticket khi xong. Điều này biểu diễn quan hệ “server đang làm việc thay client”; nó không tự làm I/O nhanh hơn hay tạo thêm CPU.

**Ticket inflation** cho phép process tăng hoặc giảm ticket tạm thời. Cơ chế này chỉ hợp lý khi các process trong nhóm tin nhau: process tham lam có thể tự tăng ticket và chiếm gần hết cơ hội được chọn. Trong môi trường không tin cậy, chỉ kernel hoặc bên quản lý được quyền quyết định share.

Ticket còn là ý tưởng tổng quát để biểu diễn quyền dùng tài nguyên; sách nhắc nghiên cứu dùng chúng để chia bộ nhớ giữa các guest VM. Khi đổi tài nguyên, cần đổi cả cách đo share lẫn cơ chế áp dụng, không mặc định thuật toán CPU có thể chuyển nguyên xi.

## Lottery và stride là hai cách hiện thực share

**Lottery scheduling** dùng xác suất: ticket càng nhiều, xác suất được chạy ở mỗi lần rút càng cao. Cách này đơn giản và có thể thêm job mới mà không cần cân bằng tiến độ của tất cả job cũ; đổi lại, tỷ lệ trong một cửa sổ ngắn dao động.

**Stride scheduling** dùng giá trị xác định: ticket nhiều thì stride nhỏ; scheduler lặp lại job có `pass` nhỏ nhất rồi cộng stride vào pass của job vừa chạy. Trong mỗi chu kỳ, nó có thể phân phối chính xác số lượt theo tỷ lệ ticket hơn lottery, nhưng phải quyết định `pass` ban đầu cho job mới và xử lý state khi job tham gia/rời hệ thống. Bài [Lottery và stride scheduling](/vi/notes/operating-system/lottery-scheduling-stride/) theo dõi hai thuật toán bằng trace số cụ thể.

## Liên hệ với Linux: weight và quota là hai loại điều khiển

Trong Linux, `cpu.weight` phân phối CPU tương đối giữa các cgroup con đang runnable; trọng số phát huy tác dụng khi chúng cùng tranh chấp. `cpu.max` đặt quota theo chu kỳ và có thể giới hạn nhóm ngay cả khi CPU khác đang rảnh. Hai điều khiển này lần lượt biểu diễn phần chia và mức trần; xem [tài liệu cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html).

Trong lớp lập lịch fair, EEVDF dùng `lag` để ước lượng task đang được nhận nhiều hay ít CPU hơn phần công bằng của nó. Task đủ điều kiện được xét theo virtual deadline; deadline sớm hơn được chạy trước. Xem [tài liệu EEVDF](https://docs.kernel.org/scheduler/sched-eevdf.html) để theo dõi cơ chế chọn task.

## Tự kiểm tra

**A có weight gấp đôi B nhưng CPU còn rảnh. A có bị chặn ở đúng hai phần ba CPU không?** Không. Weight chia tài nguyên tương đối khi các nhóm cùng tranh chấp; nó không tự là mức trần tuyệt đối.

**User có 100 process còn user khác có một process. Chia đều ticket cho mỗi process có công bằng theo user?** Không. Cần phân bổ ở tầng user trước, rồi chia ngân sách của user cho các process, chẳng hạn bằng ticket currency.

**Server đang xử lý request có thể nhận thêm ticket tạm thời thì client có đang chạy song song nhiều hơn?** Không. Transfer thay đổi quyền được chọn trong lúc server làm việc; nó không tạo thêm lõi hay tăng tổng CPU.

Nguồn nền: *Operating Systems: Three Easy Pieces*, chương 9, §§9.1–9.2 và §§9.5–9.7 (PDF pp. 107–109, 112–114; chương in pp. 1–8). Liên hệ Linux được đối chiếu với tài liệu kernel hiện hành, không suy từ thuật ngữ trong sách.
