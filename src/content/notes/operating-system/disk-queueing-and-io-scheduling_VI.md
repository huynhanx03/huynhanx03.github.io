---
title: "Hàng đợi I/O và lập lịch thiết bị lưu trữ"
category: "Operating System"
tags: ["operating-system", "io", "storage"]
description: "Theo dấu request qua nhiều hàng đợi, hiểu queue depth và chọn cách đo latency cùng throughput."
updated: 2026-10-30
translationKey: "operating-system/disk-queueing-and-io-scheduling"
---

Một request đọc/ghi không đi thẳng từ process xuống platter hay NAND. Nó đi qua filesystem, block layer, driver và controller; mỗi tầng có thể giữ, gộp, chia hoặc sắp thứ tự request. Vì vậy **latency của một I/O gồm cả thời gian xếp hàng lẫn thời gian thiết bị phục vụ**.

## Queue depth đang đếm cái gì?

Queue depth (QD) là số request đang chờ hoặc đang được xử lý tại một phạm vi nhất định. Queue ở application, filesystem, Linux block layer và thiết bị không nhất thiết có cùng độ sâu. Một request cũng có thể bị giữ trong ứng dụng trước khi kernel nhìn thấy nó.

Ở máy HDD, scheduler có thể sắp lại request để giảm seek; cách đó thường đổi thời gian chờ của process này lấy việc giảm chuyển động đầu đọc tổng thể. Với SSD/NVMe, tối ưu theo vị trí cơ học ít ý nghĩa hơn, nhưng fairness, hạn chế starvation, merge và latency vẫn quan trọng.

Linux dùng multi-queue block layer (blk-mq): request có thể đi qua software queue theo CPU và hardware dispatch queue tùy driver. Scheduler chỉ có thể sắp request còn nằm trong phạm vi queue mà nó quản lý; controller có thể xử lý đồng thời hoặc hoàn tất khác thứ tự submit. Vì thế submit order không tự bảo đảm completion order.

## Tăng QD: thông lượng đổi lấy thời gian chờ

Một thiết bị có thể cần nhiều request đồng thời để giữ các kênh NAND bận. QD thấp có thể làm thiết bị đói việc; QD cao giúp tận dụng song song nhưng tạo thêm request phải chờ. Một quan hệ gần đúng từ Little's law là:

**request đang bay ≈ throughput × latency trung bình**

Giả sử một lần đo minh họa có QD trung bình 8 và latency 1 ms, thì throughput xấp xỉ 8,000 IOPS. Nếu workload khác đẩy latency lên 8 ms nhưng thiết bị vẫn chỉ xử lý trung bình 8 request, throughput gần đúng chỉ 1,000 IOPS. Đây là phép tính minh họa từ số đo giả định, không phải dự đoán cho mọi SSD. QD cao tự nó không nói hiệu năng tốt; cần nhìn cùng lúc throughput, latency và phân phối tail.

Queue dài thường làm p99/p99.9 tăng trước khi throughput tăng thêm. Với dịch vụ tương tác, vài request bị giữ lâu có thể quan trọng hơn mức IOPS trung bình. Với batch, tăng latency có thể chấp nhận được nếu throughput tăng đủ nhiều.

## Linux I/O scheduler không phải một nút “nhanh hơn”

Tùy kernel, driver và thiết bị, danh sách scheduler có thể có **none**, **mq-deadline**, **bfq** hoặc **kyber**.

- **none** bỏ bước sắp lịch bổ sung ở tầng block; request vẫn có thể được queue trong driver và thiết bị.
- **mq-deadline** ưu tiên giới hạn thời gian chờ theo hướng đọc/ghi trong các trường hợp mà scheduler quản lý.
- **bfq** hướng tới chia sẻ tài nguyên theo nhóm/process và fairness cho thiết bị hỗ trợ.
- **kyber** điều tiết độ trễ theo lớp request trong các cấu hình có scheduler này.

Tên scheduler có mặt không đồng nghĩa phù hợp mọi workload. Driver có thể không cung cấp mọi lựa chọn; mặc định cũng khác giữa thiết bị và kernel. Có thể xem lựa chọn đang có bằng lệnh cat /sys/block/DEVICE/queue/scheduler; không đổi setting trên production chỉ dựa vào một benchmark ngắn.

## Đo thay vì đoán từ utilization

iostat -xz 1 giúp xem throughput, average request size, average queue và await; pidstat -d liên hệ I/O với process. Cần ghi rõ loại I/O buffered/direct, kích thước block, read/write mix, QD, filesystem, device và thời gian chạy.

%util gần 100% trên một HDD tuần tự có thể là dấu hiệu thiết bị luôn bận; trên NVMe nhiều queue, nó không đơn giản bằng “100% nghĩa đã hết khả năng”. So sánh latency tail, throughput và queue theo cùng workload. Nếu storage chậm vì dirty-page writeback hoặc sync barrier, chỉ tăng QD có thể làm phần chờ khó hơn chứ không sửa nguyên nhân.

## Tự kiểm tra

**QD 64 luôn nhanh hơn QD 8?** Không. Có thể tận dụng thêm song song, nhưng cũng có thể chủ yếu tăng thời gian chờ và tail latency.

**Scheduler none nghĩa là không có queue?** Không. Nó bỏ scheduler ở một tầng; driver/controller vẫn có thể xếp và xử lý request.

**NVMe hoàn tất theo thứ tự submit?** Không nên giả định vậy. Dùng request ID/completion để khớp kết quả với thao tác ban đầu.

## Đọc tiếp

- [Disk scheduling algorithms](../disk-scheduling-and-queues/) so sánh FCFS, SSTF, SCAN và fairness trên HDD.
- [SSD, garbage collection, TRIM và NVMe queue](../ssd-gc-trim-nvme-queues/) giải thích queue và công việc nội bộ của flash.
- [Hợp đồng I/O: buffer, completion và durability](../io-durability-contracts/) tách completion khỏi việc ghi bền vững.

## Nguồn tham khảo

- [Linux kernel: blk-mq](https://docs.kernel.org/block/blk-mq.html), đường multi-queue của block layer.
- [Linux kernel: Switching I/O schedulers](https://docs.kernel.org/block/switching-sched.html), các lựa chọn runtime theo thiết bị/kernel.
- [Linux kernel: BFQ](https://docs.kernel.org/block/bfq-iosched.html), mục tiêu fairness và chi phí scheduler.

