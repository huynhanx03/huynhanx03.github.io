---
title: "Phân mảnh bộ nhớ, compaction và huge pages"
category: "Operating System"
tags: ["operating-system", "memory", "linux"]
description: "Phân biệt vùng nhớ ảo liên tục với page vật lý liên tục, theo dõi compaction và cân nhắc lợi ích, chi phí của huge pages."
sources:
  - title: "OSTEP, Chapter 20: Beyond Physical Memory"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf"
  - title: "Linux kernel documentation: Concepts overview"
    url: "https://docs.kernel.org/admin-guide/mm/concepts.html"
  - title: "Linux kernel documentation: Transparent Hugepage Support"
    url: "https://docs.kernel.org/admin-guide/mm/transhuge.html"
  - title: "Linux kernel documentation: HugeTLB Pages"
    url: "https://docs.kernel.org/admin-guide/mm/hugetlbpage.html"
  - title: "Linux man-pages: /proc/buddyinfo"
    url: "https://www.man7.org/linux/man-pages/man5/proc_buddyinfo.5.html"
updated: 2026-10-30
translationKey: "operating-system/memory-fragmentation-compaction"
---

Một process có thể nhìn thấy vùng nhớ ảo liên tục dù các page vật lý nằm rải rác trong RAM. Phần cứng và kernel dịch từng page, nên phần lớn cấp phát thông thường không cần một dải RAM vật lý liền nhau. Nhưng một số yêu cầu — chẳng hạn page lớn hoặc một số bộ đệm thiết bị — cần nhiều page vật lý nằm kề nhau. Khi đó, tổng số byte trống chưa đủ để trả lời liệu yêu cầu có được đáp ứng hay không.

Ta cần tách hai vấn đề thường cùng được gọi là **phân mảnh**:

- Trong heap của chương trình, các khoảng trống giữa những object còn sống có thể khiến allocator khó tìm một khoảng đủ lớn. Đây là phân mảnh ở tầng allocator.
- Trong RAM vật lý, page trống có thể bị chia thành nhiều đoạn bởi page đang được dùng. Kernel có thể thiếu một khối liên tục lớn dù tổng page trống có vẻ đủ.

Hai vấn đề liên quan đến việc đặt vùng trống, nhưng không giống nhau. Một vùng heap ảo có thể liên tục trên địa chỉ process mà các page vật lý bên dưới vẫn phân tán. Xem [quản lý vùng trống](../free-space-management/) để theo dõi cách allocator tìm và ghép các khoảng trống trong heap.

## Vì sao tổng RAM trống có thể đánh lừa?

Giả sử máy dùng page cơ sở 4 KiB và cần một page 2 MiB. Trong mô hình này, yêu cầu cần 512 page cơ sở liền kề vì 2 MiB / 4 KiB = 512. Có thể có hơn 512 page trống trên toàn máy nhưng không có đoạn 512 page nào kề nhau. Yêu cầu khối lớn vẫn có thể thất bại hoặc phải fallback, dù tổng số page trống đủ về mặt cộng số học.

Linux dùng buddy allocator để quản lý các khối page theo bậc. **Order 0** là một page cơ sở; **order 1** là hai page liền nhau; mỗi order tiếp theo gấp đôi bậc trước. Với giả định 4 KiB ở trên, một khối 2 MiB tương ứng order 9: 2⁹ = 512 page. Order nói về số page liên tục trong một khối vật lý, không phải một vùng địa chỉ ảo bất kỳ.

### Theo dõi một khối trước và sau compaction

Giả sử page trống đủ nhiều nhưng bị ngăn bởi các page đang được dùng. Trước khi di chuyển, khối lớn nhất liên tục chỉ có 128 page; không có order 9 nào. Nếu phần lớn page đang dùng có thể di chuyển, kernel có thể chuyển chúng sang vị trí khác để gom page trống lại. Nếu page bị pin bởi thiết bị hoặc không thể di chuyển nằm chắn giữa, compaction có thể không tạo được khối 512 page.

Đây là mô hình giải thích, không phải trace địa chỉ thực của một kernel. Nó cho thấy vì sao “RAM còn tổng cộng 3 MiB” không đủ để kết luận một page 2 MiB sẽ cấp phát thành công: còn phải biết các page trống nằm ở đâu, trong zone/node nào và những page chắn giữa có di chuyển được không.

## Reclaim trả page; compaction sắp lại page

**Reclaim** cố lấy lại page đang được dùng: page file sạch có thể bỏ để đọc lại sau, page bẩn cần được ghi, còn anonymous page có thể được swap theo policy. Dữ liệu của page bị bỏ phải có nguồn phục hồi hoặc được lưu lại.

**Compaction** cố giữ dữ liệu nhưng chuyển các page có thể di chuyển sang vị trí khác. Trong mô hình Linux, scanner tìm page trống và page movable để gom vùng trống lớn hơn trong một zone. Kernel có thể làm việc này nền qua kcompactd hoặc đồng bộ khi một allocation cần khối lớn. Hai cơ chế có thể phối hợp: reclaim tạo thêm page trống, rồi compaction gom chúng thành khối liên tục.

Di chuyển page tốn CPU và có thể cần cập nhật mapping, đồng bộ truy cập và xử lý TLB. Nếu compaction chạy ngay trong đường cấp phát, process có thể phải đợi; chạy nền thì dùng CPU/băng thông ngay cả khi chưa có yêu cầu cấp phát lớn. Page bị pin, một số vùng kernel và các điều kiện của zone có thể giới hạn khả năng di chuyển. Vì thế compaction giảm một loại phân mảnh khi điều kiện cho phép, chứ không biến mọi page thành movable.

## Huge pages đổi cả chi phí dịch địa chỉ lẫn chi phí cấp phát

Một page lớn cho phép một TLB entry bao phủ nhiều byte hơn. Với ví dụ 4 KiB và 2 MiB, một page 2 MiB phủ cùng lượng dữ liệu như 512 page 4 KiB. Điều đó có thể giảm số translation entry cần giữ cho working set lớn. Kích thước page thực tế và lợi ích đo được phụ thuộc kiến trúc CPU, TLB và workload; không phải mỗi ứng dụng đều bị giới hạn bởi TLB.

Page lớn cũng có đánh đổi. Nếu chương trình chỉ chạm một phần nhỏ của page, phần còn lại có thể bị lãng phí; khối lớn khó cấp hơn và có thể kéo compaction vào đường chạy. Việc cấp hoặc xóa page lớn tốn nhiều công hơn một page cơ sở. Khi copy-on-write, kernel có thể cần tách mapping hoặc thực hiện công việc trên page lớn; chi tiết phụ thuộc loại page, kiến trúc và kernel. Không nên giả định mọi lần ghi COW luôn copy đúng 2 MiB, cũng không nên giả định luôn chỉ copy 4 KiB.

Linux có hai cách sử dụng chính cần phân biệt:

| Cơ chế | Ai quyết định? | Lợi ích | Chi phí hoặc giới hạn |
| --- | --- | --- | --- |
| Transparent Huge Pages (THP) | Kernel có thể cấp page lớn, gom page nhỏ thành page lớn, hoặc fallback về page nhỏ theo policy | Ứng dụng có thể dùng page lớn mà không tự quản lý pool cho từng cấp phát | Policy và kích thước phụ thuộc kernel/kiến trúc; compaction, footprint và latency có thể đổi |
| hugetlb | Quản trị viên/ứng dụng cấu hình pool hoặc yêu cầu huge page rõ ràng | Placement và dung lượng pool dễ kiểm soát hơn | Cần quản lý tài nguyên trước; vùng chưa dùng có thể không phục vụ cấp phát thường |

Các kernel mới còn có thể hỗ trợ multi-size THP: page lớn hơn page cơ sở nhưng nhỏ hơn mức huge page truyền thống. Vì vậy “THP luôn là 2 MiB” không phải quy tắc chung. THP cũng có thể fallback về page nhỏ khi không tạo được page lớn; yêu cầu THP không tự đồng nghĩa ứng dụng sẽ thất bại nếu page lớn không có sẵn.

## Đọc số liệu mà không kết luận vội

Trên Linux, /proc/buddyinfo cho số khối trống theo order, node và zone. Cột order cao bằng 0 gợi ý zone đó không có khối liên tục ở cỡ tương ứng tại thời điểm chụp; nó không nói toàn bộ nguyên nhân hoặc dự báo lần cấp phát kế tiếp. /proc/vmstat có các counter compaction như compact_stall, compact_success và compact_fail trên kernel hỗ trợ; hãy xem mức thay đổi theo khoảng thời gian thay vì chỉ nhìn một giá trị tích lũy. THP có các counter và trạng thái riêng trong sysfs.

Đặt các số liệu cạnh nhau với loại request, độ trễ ứng dụng, memory pressure và NUMA node. Bộ nhớ trống ở node khác không nhất thiết đáp ứng một allocation bị giới hạn vào node hiện tại. Cũng đừng bật hoặc tắt THP chỉ từ một snapshot: đo workload đại diện, bao gồm latency spike, throughput, footprint và COW behavior.

## Tự kiểm tra

Với page cơ sở 4 KiB và khối mục tiêu 2 MiB, cần bao nhiêu page cơ sở liên tục và order tương ứng là bao nhiêu?

**Lời giải:** 2 MiB / 4 KiB = 512 page. Vì 512 = 2⁹, khối thuộc order 9 trong mô hình này. Nếu có 700 page trống nhưng rải rác, request vẫn có thể thiếu khối liền nhau. Compaction có thể gom chúng nếu page chắn đường di chuyển được; THP cũng có thể fallback theo policy.

Vì sao ảo address space còn một vùng 2 MiB liên tục không chứng minh RAM có 2 MiB vật lý liền nhau?

**Lời giải:** Paging có thể ánh xạ 512 page vật lý rời rạc thành một vùng địa chỉ ảo liên tục. Chỉ khi yêu cầu cụ thể cần khối vật lý liền nhau, như ví dụ huge page này, topology của page trống mới quyết định có cấp được hay không.

## Nguồn đối chiếu

OSTEP Chương 20 §20.1, supplied PDF pp. 226–228, giải thích đánh đổi giữa page size, độ phân mảnh nội bộ, kích thước page table và TLB coverage. Phần compaction và behavior của Linux được bổ sung từ tài liệu kernel về [memory concepts](https://docs.kernel.org/admin-guide/mm/concepts.html), [THP](https://docs.kernel.org/admin-guide/mm/transhuge.html) và [HugeTLB](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html); ý nghĩa order và số liệu /proc/buddyinfo được đối chiếu với [proc_buddyinfo(5)](https://www.man7.org/linux/man-pages/man5/proc_buddyinfo.5.html). Ví dụ 4 KiB/2 MiB là mô hình phổ biến để tính, không phải kích thước được mọi kiến trúc hỗ trợ.

## Đọc tiếp

[NUMA và locality](../numa-memory-locality/) giải thích vì sao page ở node nào cũng quan trọng, không chỉ page có liên tục hay không. [Swap và memory pressure](../swap-memory-pressure-oom/) giải thích việc thu hồi hoặc lưu page khi RAM bị áp lực; reclaim và compaction giải quyết hai vấn đề khác nhau.
