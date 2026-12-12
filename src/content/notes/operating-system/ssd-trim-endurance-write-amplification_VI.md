---
title: "SSD: TRIM, wear leveling và write amplification"
category: "Operating System"
tags: ["storage", "ssd", "trim", "flash"]
description: "Tách host writes khỏi NAND writes, theo dấu garbage collection và hiểu endurance không phải đồng hồ đếm ngược."
updated: 2026-10-30
translationKey: "operating-system/ssd-trim-endurance-write-amplification"
---

Filesystem gửi logical block address (LBA), nhưng NAND bên trong SSD không ghi đè một page đã lập trình tùy ý. Controller dùng Flash Translation Layer (FTL) ánh xạ LBA sang page vật lý, rồi tự quyết định vị trí ghi. NAND được lập trình theo page nhưng thu hồi theo erase block lớn hơn, nên cập nhật một vùng nhỏ đôi khi kéo theo việc chuyển các page còn sống.

## Từ một lần ghi tới garbage collection

Giả sử erase block có bốn page. Ba page còn chứa dữ liệu hợp lệ; page thứ tư đã cũ. Để thu hồi block, controller chép ba page còn sống sang nơi khác, cập nhật mapping rồi mới xóa cả block. Những lần chép nội bộ này không xuất hiện như bytes mới mà ứng dụng yêu cầu.

Controller cũng chạy **wear leveling**, phân phối erase cycles để không làm một vùng flash mòn quá sớm. Garbage collection và wear leveling giúp thiết bị dùng được lâu, nhưng tạo thêm công việc và có thể làm latency ghi tăng, nhất là khi ổ gần đầy và ít block trống.

## Write amplification đo phần ghi nội bộ thêm

**WAF = bytes ghi vào NAND / bytes ghi từ host**

Ví dụ, trong cùng khoảng đo, ứng dụng/host gửi 100 GB write còn controller ghi 160 GB xuống NAND thì WAF quan sát được là 1.6. Đây là số của workload và thiết bị đó, không phải hằng số của mọi SSD. Một erase-block trace đơn giản có thể cho tỷ lệ rất cao nếu phải chép nhiều page sống; workload tuần tự kéo dài, cache nén, metadata và firmware có thể tạo kết quả khác.

Không gộp nhầm các lớp:

- Application/database writes là cập nhật logic của ứng dụng.
- Host writes là dữ liệu mà hệ điều hành gửi xuống thiết bị.
- NAND/media writes là lượng công việc ghi nội bộ của controller.

Filesystem journaling, database WAL, copy-on-write và FTL có thể cùng tạo thêm ghi ở các tầng khác nhau. Khi so sánh WAF, phải dùng counter có cùng đơn vị và cùng khoảng thời gian; một số thiết bị chỉ cung cấp host writes, một số trường SMART phụ thuộc vendor.

## TRIM/discard nói gì với SSD?

Khi filesystem biết một vùng LBA không còn chứa dữ liệu cần giữ, nó có thể gửi discard/TRIM. Đây là thông báo cho thiết bị rằng các logical blocks ấy không cần được bảo toàn khi GC; nó không buộc NAND xóa ngay tại thời điểm lệnh chạy và **không phải secure erase**.

Có thể gửi discard liên tục qua mount option hoặc chạy theo đợt bằng fstrim, nếu filesystem/device hỗ trợ. Mỗi cách có trade-off: discard theo từng lần giải phóng có thể nằm trên đường I/O quan trọng; trim theo đợt gom nhiều vùng nhưng tự nó cũng tạo công việc. Không phải mọi thiết bị đều hỗ trợ queued trim; man page util-linux lưu ý trim quá thường xuyên có thể gây overhead và ảnh hưởng endurance của một số SSD chất lượng thấp. Dùng chính sách phù hợp với thiết bị và cấu hình hệ thống, không áp một lịch cố định cho tất cả.

Nếu mục tiêu là xóa dữ liệu khó phục hồi, cần cơ chế sanitize/secure erase phù hợp chuẩn, firmware và threat model; không suy ra an toàn chỉ từ việc filesystem đã gửi TRIM.

## Endurance, TBW và health counter

Nhà sản xuất có thể công bố endurance bằng TBW (tổng host terabytes written) hoặc DWPD (số lần ghi đầy dung lượng mỗi ngày trong một thời hạn). Đây là rating theo workload, firmware, dung lượng dự phòng và điều kiện bảo hành đã đặt ra; không phải thời điểm chính xác ổ sẽ hỏng.

SMART/NVMe health log có thể báo lượng host data written, percentage used, media errors hoặc thông tin vendor-specific. Diễn giải theo định nghĩa của đúng thiết bị. Một counter tốt hôm nay không loại trừ lỗi controller, firmware, nguồn điện hoặc lỗi dữ liệu ngày mai. Theo dõi, kiểm thử restore và backup vẫn cần thiết.

## Tự kiểm tra

**Host ghi 1 TB thì NAND chắc chắn ghi đúng 1 TB?** Không. GC, wear leveling và metadata có thể làm media writes khác host writes.

**TRIM đồng nghĩa dữ liệu đã bị xóa vật lý và không thể phục hồi?** Không. Nó báo vùng LBA không còn cần; không phải cam kết xóa an toàn tức thời.

**Ổ còn 20% dung lượng trống thì chắc chắn WAF thấp?** Không. Free space giúp FTL có thêm chỗ làm việc, nhưng kết quả còn phụ thuộc workload, firmware và trạng thái ổ.

## Đọc tiếp

- [SSD, garbage collection, TRIM và NVMe queue](../ssd-gc-trim-nvme-queues/) đi sâu vào FTL và bảng ánh xạ.
- [Hàng đợi I/O và lập lịch thiết bị lưu trữ](../disk-queueing-and-io-scheduling/) nối queue depth với latency.
- [Crash consistency và journaling](../crash-consistency-and-journaling/) phân tích các lớp ghi bổ sung ở filesystem.

## Nguồn tham khảo

- [SNIA: What is an SSD?](https://www.snia.org/education/what-is-ssd), NAND page/block, endurance ratings và ảnh hưởng workload/free space.
- [SNIA: How Controllers Maximize SSD Life](https://www.snia.org/sites/default/files/SSSITECHNOTES_HowControllersMaximizeSSDLife.pdf), GC copies và write amplification.
- [fstrim(8)](https://man7.org/linux/man-pages/man8/fstrim.8.html), phạm vi discard, hỗ trợ thiết bị và chi phí trim.
- [Linux kernel: blk-mq](https://docs.kernel.org/block/blk-mq.html), request queues và khả năng song song ở block layer.

