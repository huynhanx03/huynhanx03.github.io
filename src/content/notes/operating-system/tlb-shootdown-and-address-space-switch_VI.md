---
title: "TLB shootdown: giữ page table và nhiều CPU nhất quán"
category: "Operating System"
tags: ["memory", "tlb", "multiprocessor", "page-table"]
description: "Theo dõi cách kernel vô hiệu hóa translation cũ trên các CPU và vì sao phải chờ trước khi tái sử dụng frame."
sources:
  - title: "OSTEP, Chapter 19: Paging: Faster Translations (TLBs)"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/vm-tlbs.pdf"
  - title: "Linux kernel documentation: Cache and TLB Flushing Under Linux"
    url: "https://docs.kernel.org/core-api/cachetlb.html"
  - title: "Linux kernel documentation: The TLB (x86)"
    url: "https://docs.kernel.org/arch/x86/tlb.html"
  - title: "Linux x86 TLB implementation"
    url: "https://github.com/torvalds/linux/blob/master/arch/x86/mm/tlb.c"
updated: 2026-10-29
translationKey: "operating-system/tlb-shootdown-and-address-space-switch"
---

Page table là trạng thái mà kernel sửa; TLB là bản dịch gần đây mà từng CPU đã cache. Hai nơi này không tự cập nhật cùng lúc. Khi một mapping đổi, CPU khác có thể vẫn dùng địa chỉ vật lý hoặc quyền cũ. Kernel phải làm cho mọi bản dịch có thể được dùng trở nên vô hiệu trước khi coi mapping mới là an toàn.

## Khi chuyển sang address space khác

Hai process có thể cùng dùng một virtual address nhưng cần tới hai physical frame khác nhau. Nếu TLB không gắn entry với address space, cách đơn giản là xóa các entry cũ khi đổi page table. Process mới chịu một số TLB miss khi truy cập lại.

ASID hoặc PCID cho phép TLB giữ entry của nhiều address space cùng lúc. Phần cứng so cả định danh lẫn virtual page number, nên `VPN 7` của process A không bị nhầm với `VPN 7` của process B. Định danh có số lượng hữu hạn; khi kernel tái sử dụng một ID, nó phải bảo đảm entry cũ không còn được chọn. Tag giúp giảm flush khi chuyển process, nhưng không tự xử lý thay đổi mapping bên trong cùng một address space.

## Theo dấu một mapping đổi trên hai CPU

Giả sử page có kích thước 4 KiB. Hai thread của cùng process A đang chạy trên CPU 0 và CPU 1. Cả hai TLB đều giữ `VPN 7 → PFN 12` với quyền đọc/ghi. Địa chỉ `0x7040` có VPN 7 và offset `0x040`, nên hiện ánh xạ tới `PFN 12 × 0x1000 + 0x040 = 0xC040`.

Kernel thay PTE thành `VPN 7 → PFN 33`, chỉ đọc. Địa chỉ đó từ nay phải tới `0x21040`; phép đổi page table không tự xóa hai bản dịch đã cache:

| Bước | Page table của A | TLB CPU 0 | TLB CPU 1 | Ý nghĩa |
| --- | --- | --- | --- | --- |
| Ban đầu | `7 → 12`, đọc/ghi | `7 → 12`, đọc/ghi | `7 → 12`, đọc/ghi | Cả hai CPU dùng mapping cũ |
| Kernel sửa PTE | `7 → 33`, chỉ đọc | `7 → 12`, đọc/ghi | `7 → 12`, đọc/ghi | TLB chưa tự biết PTE đã đổi |
| Chỉ CPU 0 invalidate | `7 → 33`, chỉ đọc | Không còn entry cũ | `7 → 12`, đọc/ghi | CPU 1 vẫn có thể ghi vào `0xC040` |
| Invalidate hoàn tất | `7 → 33`, chỉ đọc | Miss rồi nạp `7 → 33` | Miss rồi nạp `7 → 33` | Cả hai dùng PFN và quyền mới |

Nếu frame 12 đã được trả về allocator và cấp cho process khác ở bước thứ ba, CPU 1 có thể tiếp tục truy cập frame đó qua entry cũ. Vì vậy, sửa PTE và invalidate một CPU là chưa đủ. Kernel phải bao phủ các CPU có thể còn giữ translation, rồi chỉ tái sử dụng frame cũ sau khi đã bảo đảm không CPU nào dùng được mapping stale.

Một **TLB shootdown** là quá trình phối hợp việc invalidate translation trên các CPU liên quan. IPI là một cách thường dùng để yêu cầu CPU khác chạy thao tác invalidate tại chỗ, nhưng đó không phải định nghĩa bắt buộc: kernel và kiến trúc có thể dùng cơ chế broadcast hoặc theo dõi thế hệ mapping rồi trì hoãn flush cho tới trước lần dùng kế tiếp. Linux x86 hiện có các nhánh xử lý IPI và broadcast phần cứng; đây là chi tiết triển khai có thể đổi theo CPU và kernel ([mã nguồn TLB x86](https://github.com/torvalds/linux/blob/master/arch/x86/mm/tlb.c)). Chi tiết đồng bộ phụ thuộc kiến trúc; invariant cần giữ là không ai được dùng translation cũ sau khi kernel đã cho phép frame hoặc quyền cũ bị thu hồi.

## Linux giới hạn flush ở phạm vi cần thiết

Linux mô tả các thao tác flush theo phạm vi: một địa chỉ, một dải địa chỉ, một address space hoặc toàn bộ TLB. Với SMP, kết quả phải có hiệu lực trên các CPU có thể dùng address space đó. Kernel có thể tránh gửi công việc tới CPU đã chứng minh là chưa từng chạy address space này; đây là tối ưu hóa, không phải nới lỏng yêu cầu nhất quán ([Linux: Cache and TLB Flushing](https://docs.kernel.org/core-api/cachetlb.html)).

Invalidate từng trang giữ lại các entry TLB không liên quan nhưng có thể tốn nhiều thao tác cho một dải lớn. Xóa TLB rộng hơn đơn giản hơn với dải đủ lớn, song các entry khác cũng mất và phải được nạp lại. Tài liệu x86 của Linux nêu rằng lựa chọn còn phụ thuộc kích thước dải, nội dung TLB, số tầng và vi kiến trúc; không có một ngưỡng đúng cho mọi CPU và workload ([Linux x86: The TLB](https://docs.kernel.org/arch/x86/tlb.html)). Chi phí không chỉ là lệnh invalidate: shootdown còn có thể buộc các CPU khác phối hợp và làm phát sinh miss sau đó.

## Tự kiểm tra

**PTE đã đổi sang `PFN 33`, CPU 0 đã invalidate, nhưng CPU 1 vẫn giữ `VPN 7 → PFN 12`. Có thể cấp PFN 12 cho process khác chưa?** Chưa. CPU 1 còn có thể hit entry cũ và truy cập frame 12. Kernel phải invalidate entry ở CPU đó hoặc bảo đảm CPU đó không thể dùng address space A cho tới khi tự flush; chỉ sau ranh giới an toàn ấy mới được tái sử dụng frame.

**CPU 1 hiện không chạy thread của A. Điều đó tự chứng minh entry của A đã biến mất chưa?** Không. ASID/PCID có thể giữ entry sau khi thread chuyển sang process khác. Kernel cần theo dõi CPU nào có thể giữ entry hoặc dùng một cơ chế thế hệ để buộc flush trước lần quay lại; trạng thái “không chạy ngay lúc này” chưa đủ.

**Xóa toàn bộ TLB có luôn nhanh hơn invalidate từng trang không?** Không. Flush rộng tránh nhiều lệnh invalidate khi dải lớn, nhưng làm mất cả entry không liên quan; flush hẹp tốn công theo số trang nhưng giữ lại phần còn dùng. Điểm cân bằng phụ thuộc CPU và workload.

## Tóm tắt

- Page table và TLB là hai trạng thái riêng; sửa một nơi không tự sửa nơi kia.
- Khi mapping hoặc quyền đổi, mọi CPU có thể dùng translation cũ phải được đưa về trạng thái an toàn.
- Không tái sử dụng physical frame cũ trước khi translation stale không còn dùng được.
- ASID/PCID giảm flush khi đổi address space, nhưng cần xử lý khi ID hoặc mapping được tái sử dụng.
- Flush một trang, một dải hay cả TLB là đánh đổi hiệu năng; kernel chọn theo kiến trúc và phạm vi thay đổi.

## Đọc tiếp

Để xem TLB hit, miss, ASID và cách translation được nạp, đọc [TLB: tăng tốc dịch địa chỉ ảo](/vi/notes/operating-system/tlb-address-translation/). Sau đó xem [Demand paging và page fault](/vi/notes/operating-system/demand-paging-page-faults/) để nối mapping với vòng đời trang trong RAM.
