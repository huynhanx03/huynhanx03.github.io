---
title: "SSD, garbage collection, TRIM và hàng đợi NVMe"
category: "Operating System"
tags: ["operating-system", "ssd", "nvme"]
description: "Theo một lần ghi từ LBA qua FTL tới NAND, rồi hiểu vì sao garbage collection, TRIM và queue ảnh hưởng hiệu năng."
updated: 2026-10-30
translationKey: "operating-system/ssd-gc-trim-nvme-queues"
---

Hệ điều hành gửi yêu cầu đọc hoặc ghi theo logical block address (LBA). Nó không chọn trực tiếp chip NAND hay vị trí page bên trong ổ SSD. Controller dùng Flash Translation Layer (FTL) để dịch địa chỉ logic thành vị trí vật lý, đồng thời sắp xếp việc ghi, thu hồi chỗ trống và phân bố hao mòn.

Để hiểu hiệu năng SSD, hãy theo cả hai lớp: giao diện block mà hệ điều hành nhìn thấy và cách NAND thật sự phải xử lý dữ liệu.

## Vì sao NAND cần FTL?

Ở mô hình cơ bản, NAND đọc và lập trình theo page, nhưng chỉ xóa được cả erase block gồm nhiều page. Một page đã lập trình không thể được ghi đè tùy ý như một sector trên HDD. Khi host sửa LBA, controller thường ghi phiên bản mới vào page trống, cập nhật ánh xạ LBA đó, rồi đánh dấu page cũ là không còn hợp lệ.

Ví dụ, một block có bốn page đang giữ A, B, C, D. Host thay B bằng B'. Controller có thể ghi B' vào page trống ở một block khác và đổi ánh xạ để LBA của B trỏ tới B'. Page chứa B cũ trở thành rác. Khi cần lấy lại block cũ, controller phải giữ các page còn sống, xóa cả block rồi mới dùng lại.

Các page có thể ở trạng thái khái niệm là đã xóa và sẵn sàng ghi, còn hợp lệ, hoặc đã lỗi thời. NAND nhiều kênh và nhiều chip có thể làm việc song song; cách chia dữ liệu lên các kênh ảnh hưởng băng thông và độ trễ. Chi tiết cụ thể phụ thuộc loại NAND và firmware.

## FTL giữ ánh xạ như thế nào?

FTL duy trì quan hệ giữa LBA và vị trí NAND. Nhiều thiết kế giữ một phần hoặc toàn bộ ánh xạ đang dùng trong RAM để tra cứu nhanh, rồi dùng metadata bền vững, log hoặc checkpoint để khôi phục trạng thái sau khi khởi động lại. Không có một cách duy nhất áp dụng cho mọi SSD; bảng ánh xạ cũng có thể được chia tầng hoặc nạp theo nhu cầu.

Độ hạt của ánh xạ tạo ra một đánh đổi:

- **Ánh xạ theo page** có thể trỏ từng page logic tới bất kỳ page vật lý nào, nên cập nhật linh hoạt. Nếu giả sử SSD có 1 TiB địa chỉ logic, page 4 KiB và mỗi mục ánh xạ chiếm 4 byte, ta cần 2^40 / 2^12 = 2^28 mục; riêng các mục đó chiếm 2^30 byte, tức 1 GiB. Đây là phép tính mô hình, chưa tính metadata khác, và không có nghĩa một SSD thật phải giữ cả bảng nguyên vẹn trong RAM.
- **Ánh xạ theo block** cần ít mục hơn vì một mục đại diện cho cả block. Đổi lại, một cập nhật nhỏ có thể buộc controller giữ nguyên các page còn sống rồi sắp xếp lại cả block theo quy tắc của thiết kế.
- **Ánh xạ lai** trong mô hình log-block dùng block mapping cho vùng dữ liệu và page mapping cho một số vùng log. Nó giảm kích thước bảng so với ánh xạ từng page nhưng phải hợp nhất log với block dữ liệu.

Trong mô hình log-block cổ điển, có thể hình dung block dữ liệu chứa A, B, C, D còn log chứa bản cập nhật B' và D'. Nếu log có thể thay trọn block dữ liệu theo đúng thứ tự page, controller đổi ánh xạ sang log; kiểu đó gọi là **switch merge**. Nếu log chỉ có một phần page mới, **partial merge** ghép page mới với các page còn sống của block dữ liệu. **Full merge** cần xây lại nội dung từ log và dữ liệu liên quan; tùy mô hình, dữ liệu có thể được gom từ một cặp log/data block hoặc từ nhiều block logic. Vì vậy cần đọc định nghĩa và sơ đồ của FTL cụ thể trước khi so sánh tên gọi. Hai kiểu ghép sau cần thêm đọc/ghi; switch merge thường ít copy nhất.

## Garbage collection thu hồi block

Khi một block có page lỗi thời nhưng vẫn còn page hợp lệ, garbage collection (GC) chọn nơi thu hồi, chuyển page còn sống sang vùng khác, cập nhật ánh xạ rồi xóa block cũ. Block chỉ chứa page lỗi thời rẻ hơn để thu hồi. Block càng nhiều dữ liệu còn sống thì càng phải sao chép nhiều trước khi xóa.

Over-provisioning dành một phần flash cho controller mà host không thấy. Vùng dự phòng tạo thêm chỗ trống để ghi và giúp GC có nhiều lựa chọn hơn, nhưng không xóa bỏ công việc sao chép. Khi ổ gần đầy, ít block trống hơn có thể khiến GC phải chạy trên đường ghi quan trọng và làm độ trễ tăng. Đây là xu hướng, không phải quy luật đủ để dự đoán chính xác một thiết bị cụ thể.

Garbage collection và wear leveling có liên quan nhưng không đồng nghĩa. GC tạo block đã xóa để tiếp tục ghi; wear leveling phân phối số chu kỳ xóa để tránh một vùng flash bị dùng quá nhiều so với vùng khác.

## TRIM báo vùng logic không còn cần giữ

Khi filesystem xóa file, nó biết một số LBA không còn chứa dữ liệu cần giữ nhưng controller thường không thể tự suy ra điều đó. Filesystem có thể gửi discard, thường được gọi là TRIM trong ngữ cảnh SSD, để báo các vùng đó không còn cần bảo toàn. Khi nhận được thông báo, FTL có thể bỏ qua page tương ứng trong lần GC sau.

Discard không nhất thiết xóa NAND ngay tại lúc lệnh chạy và không chứng minh dữ liệu đã bị xóa an toàn. Nếu cần secure erase hoặc sanitize, phải chọn cơ chế phù hợp với thiết bị và mục tiêu bảo mật.

Linux có thể gửi discard theo từng lần giải phóng nếu mount và thiết bị hỗ trợ, hoặc gửi theo đợt bằng fstrim. Gửi thường xuyên không phải lúc nào cũng tốt: lệnh trim có thể tranh chấp tài nguyên I/O, và hỗ trợ queued trim phụ thuộc thiết bị. Chọn lịch theo cấu hình, workload và khuyến nghị của hệ thống; không áp một tần suất cố định cho mọi ổ.

## Hàng đợi NVMe và độ trễ

NVMe cung cấp nhiều submission queue và completion queue để host gửi lệnh và nhận kết quả. Nhiều queue giúp xử lý song song các yêu cầu độc lập và giảm một số điểm tranh chấp trong đường I/O. Nhưng có thêm queue không làm một phép đọc đơn lẻ tự nhiên nhanh hơn.

Tăng số yêu cầu đang chờ, tức queue depth, có thể giúp thiết bị giữ các kênh NAND bận và nâng throughput. Nếu queue quá sâu, một yêu cầu có thể phải chờ lâu hơn; throughput trung bình tăng không đảm bảo tail latency tốt hơn. Nhiều lớp cùng tạo queue — ứng dụng, filesystem, block layer và controller — vì vậy cần xác định đang đo queue nào.

Kết quả còn thay đổi theo loại đọc/ghi, kích thước I/O, mức song song, dữ liệu đang ở cache, GC, nhiệt độ và firmware. Benchmark ngắn trên ổ mới hoặc vừa trim không đại diện cho tải ghi kéo dài.

## Theo dõi đúng lớp

Lệnh như nvme list, smartctl và iostat giúp kiểm tra thiết bị, bộ đếm sức khỏe và hoạt động I/O. Tên trường và đơn vị không giống nhau giữa thiết bị: host bytes written không phải số byte NAND đã lập trình. Một số giá trị SMART được nhà sản xuất định nghĩa riêng. Hãy xem tài liệu của đúng thiết bị và so sánh các bộ đếm trong cùng đơn vị, cùng khoảng thời gian.

Khi chẩn đoán, đặt câu hỏi theo thứ tự: ứng dụng đang gửi loại I/O nào; có bao nhiêu yêu cầu đang chờ; block layer chọn scheduler nào; thiết bị có đang chịu GC hoặc giới hạn nhiệt không; và số liệu nào là host I/O, số liệu nào là hoạt động media.

## Tự kiểm tra

**Host ghi lại page B. NAND có sửa ngay page B cũ không?** Thường không theo mô hình out-of-place: controller ghi phiên bản mới, đổi ánh xạ rồi thu hồi page cũ sau.

**TRIM có nghĩa dữ liệu đã bị xóa vật lý và không thể khôi phục?** Không. Nó báo vùng logic không còn cần được giữ; thời điểm và cách xử lý vật lý do thiết bị quyết định.

**Một queue NVMe sâu hơn luôn làm hệ thống nhanh hơn?** Không. Nó có thể tăng throughput khi còn song song để khai thác, nhưng cũng tăng thời gian chờ và tail latency.

**Ánh xạ theo page cho ví dụ 1 TiB cần khoảng bao nhiêu byte nếu mỗi 4 KiB có một mục 4 byte?** 2^28 mục × 4 byte = 2^30 byte, xấp xỉ 1 GiB, theo các giả định đã nêu.

## Đọc tiếp

- [TRIM, wear leveling và write amplification](../ssd-trim-endurance-write-amplification/) nối hoạt động nội bộ với lượng ghi host và tuổi thọ flash.
- [Hàng đợi I/O và lập lịch thiết bị lưu trữ](../disk-queueing-and-io-scheduling/) phân tích queue depth và scheduler ở block layer.
- [Crash consistency và journaling](../crash-consistency-and-journaling/) xem filesystem sắp thứ tự ghi để phục hồi sau crash.

## Nguồn tham khảo

- [A Comprehensive Study of Energy Efficiency and Performance of Flash-Based SSD](https://www.cse.psu.edu/~buu1/papers/ps/park-jsa11.pdf), mô hình page/block/hybrid mapping và các kiểu merge trong FTL cổ điển.
- [OSTEP 1.10 standalone chapter: Flash-based SSDs](https://pages.cs.wisc.edu/~remzi/Classes/537/Spring2018/Book/file-ssd.pdf), ví dụ về merge trong một mô hình khác; đây là tài liệu bổ sung, không phải chương HDD trong bản OSTEP đang kiểm kê.
- [What Is an SSD? — SNIA](https://www.snia.org/education/what-is-ssd), NAND, endurance và hoạt động của controller.
- [fstrim(8)](https://man7.org/linux/man-pages/man8/fstrim.8.html) và [blkdiscard(8)](https://man7.org/linux/man-pages/man8/blkdiscard.8.html), discard trên Linux và giới hạn của nó.
- [NVM Express specifications](https://nvmexpress.org/specifications/), submission/completion queue và giao thức NVMe.
- OSTEP, Chapter 37, dùng để học ổ đĩa từ tính và lập lịch HDD; mô hình FTL/page mapping ở bài này là phần bổ sung về SSD, không gán cho chương HDD đó.
