---
title: "Swap, memory pressure và OOM killer"
category: "Operating System"
tags: ["operating-system", "memory", "linux"]
description: "Phân biệt page trong RAM với page trong swap, nhận biết memory pressure và hiểu OOM handling."
sources:
  - title: "Operating Systems: Three Easy Pieces, Chapter 21: Beyond Physical Memory"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf"
  - title: "Linux kernel documentation: Control Group v2"
    url: "https://docs.kernel.org/admin-guide/cgroup-v2.html"
updated: 2026-10-28
translationKey: "operating-system/swap-memory-pressure-oom"
---

Virtual memory cho process không đồng nghĩa mọi trang phải luôn nằm trong RAM. Kernel có thể giữ trang dùng gần đây trong RAM, bỏ trang file-backed có thể đọc lại, hoặc chuyển trang anonymous ít dùng sang swap. Swap mở rộng khả năng chịu áp lực bộ nhớ nhưng chậm hơn RAM nhiều và không thay thế dung lượng RAM cho workload cần working set lớn.

## File-backed và anonymous pages

Trang từ executable hoặc file mapping có thể được nạp lại từ file nếu chưa bị sửa. Anonymous memory như heap không có bản gốc trên file; kernel có thể ghi trang đó vào swap để giải phóng RAM. Shared pages, dirty pages và mapping loại khác có quy tắc riêng.

### Một tiến trình có thể có page ở cả RAM lẫn swap

Hình 21.1 của OSTEP là một ảnh chụp nhỏ với bốn frame RAM và tám swap block. Mỗi process có thể có một số page resident, một số page đang ở swap; process không được chuyển nguyên khối giữa hai nơi:

| Process | Page đang ở RAM | Page đang ở swap |
| --- | --- | --- |
| P0 | VPN0 → PFN0 | VPN1 → block0; VPN2 → block1 |
| P1 | VPN2 → PFN1; VPN3 → PFN2 | VPN0 → block3; VPN1 → block4 |
| P2 | VPN0 → PFN3 | VPN1 → block6 |
| P3 | Chưa có page nào trong bốn frame này | VPN0 → block5; VPN1 → block7 |

Block2 đang rảnh. PFN là vị trí trong RAM; block là vị trí trong vùng swap—hai số thuộc hai không gian lưu trữ khác nhau. Đây là snapshot minh họa, không phải cách mọi kernel hiện đại quản lý mọi loại mapping.

## Pressure và thrashing

Khi working set vượt RAM khả dụng, kernel reclaim page cache, ghi dirty pages, swap hoặc trì hoãn cấp phát. Nếu liên tục phải lấy trang ra rồi đọc lại ngay, hệ thống thrash: CPU ít làm công việc ứng dụng trong khi I/O paging tăng. Chỉ nhìn tổng RAM “used” không đủ; Linux tận dụng RAM nhàn rỗi làm cache.

Kernel không nhất thiết đợi RAM cạn hẳn mới thu hồi trang. Hệ điều hành có thể duy trì ngưỡng thấp/cao cho số frame sẵn dùng: khi xuống dưới ngưỡng thấp, một luồng nền thu hồi hoặc ghi ra nhiều trang cho tới khi đạt ngưỡng cao. Gom nhiều trang dirty thành đợt ghi có thể giảm chi phí I/O; tiến trình cần frame có thể phải đợi quá trình reclaim hoàn tất. Cách triển khai và tên ngưỡng/luồng nền khác nhau theo hệ điều hành.

`free -h` cho snapshot; `/proc/meminfo`, `vmstat`, PSI files dưới `/proc/pressure/` và cgroup memory events cho dấu hiệu khác nhau. `si/so` trong `vmstat` là swap-in/out; giá trị liên tục cao cùng latency tăng gợi ý pressure nhưng cần đối chiếu workload.

## OOM handling và cgroup

Khi không thể thu hồi đủ memory, kernel có thể kết thúc process để giữ hệ thống hoạt động. OOM killer chọn nạn nhân theo heuristic, không nhất thiết process “xấu” nhất theo ý ứng dụng. Trong cgroup v2, `memory.high` gây reclaim và throttle mạnh nhưng không gọi OOM killer; `memory.max` là giới hạn cứng và có thể kích hoạt OOM trong nhóm khi reclaim không đủ. Vì vậy container bị kill không chứng minh toàn host hết bộ nhớ; hãy phân biệt đúng limit và kiểm tra `memory.events` ([tài liệu Linux](https://docs.kernel.org/admin-guide/cgroup-v2.html)).

Điều tra bằng kernel log (`journalctl -k`), cgroup memory events, giới hạn hiện tại và thời điểm tăng tải. Cần phân biệt OOM kill với process tự crash hoặc bị supervisor dừng.

## Tự kiểm tra

**Swap tương đương RAM nhanh?** Không.

**RAM used cao luôn là dấu hiệu xấu?** Không; page cache dùng RAM nhàn rỗi và có thể được thu hồi.

**OOM kill trong container chứng minh toàn máy hết RAM?** Không; limit cgroup có thể đã chạm trước.

## Đọc tiếp

Khi memory của VM hoặc container được lồng qua nhiều lớp, guest virtual memory và host memory pressure cùng tác động.
