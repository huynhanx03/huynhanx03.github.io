---
title: "Demand paging và page fault: nạp dữ liệu khi cần"
category: "Operating System"
tags: ["memory", "demand paging", "page fault", "virtual memory"]
description: "Theo một page fault hợp lệ từ trap vào kernel tới lúc tiến trình tiếp tục, và phân biệt với truy cập sai."
updated: 2026-10-29
translationKey: "operating-system/demand-paging-page-faults"
---

Không cần nạp toàn bộ dữ liệu của chương trình vào RAM trước khi nó chạy. Hệ điều hành có thể thiết lập không gian địa chỉ rồi chỉ đưa một page vào RAM khi chương trình chạm tới. Cách này gọi là **demand paging**.

Lần đầu truy cập page chưa resident tạo **page fault**. Tên gọi nghe như lỗi, nhưng page fault là một sự kiện phần cứng báo cho kernel; nó có thể là bước bình thường của demand paging hoặc là truy cập vi phạm.

## Đường đi của một page fault hợp lệ

1. CPU phát sinh địa chỉ ảo và MMU phát hiện ánh xạ chưa có trong RAM.
2. CPU dừng luồng thực thi hiện tại và chuyển quyền vào kernel, kèm thông tin về địa chỉ cùng nguyên nhân.
3. Kernel kiểm tra địa chỉ có thuộc vùng hợp lệ và thao tác có đúng quyền không.
4. Nếu hợp lệ, kernel tìm nội dung: có thể cấp frame rồi xóa về zero trước khi cho process nhìn thấy, đọc từ file được ánh xạ hoặc đưa page từ backing store vào RAM.
5. Kernel cập nhật page table, có thể làm mới trạng thái dịch địa chỉ, rồi cho lệnh gây fault chạy lại.

Nếu địa chỉ nằm ngoài vùng ánh xạ hợp lệ hoặc thao tác bị cấm theo quyền logic của vùng đó, kernel không thể sửa bằng cách nạp trang. Quyền phần cứng tạm thời chặt hơn quyền logic, như page copy-on-write được đánh dấu read-only, là trường hợp handler có thể xử lý. Nó báo lỗi cho tiến trình, thường dẫn tới signal/exception như segmentation fault trên Unix-like systems. Tên signal không tiết lộ cơ chế paging bên dưới.

## Một địa chỉ, ba đường đi khác nhau

Dùng mô hình giảng dạy có TLB do phần cứng quản lý và page 4 KiB. Tiến trình P đọc địa chỉ ảo `0x3123`: VPN bằng 3, offset bằng `0x123` (291 byte). Giả sử P được phép đọc page này, TLB chưa có entry, và PTE nói `present=0`; OS lưu vị trí backing của page tại swap slot 17. Các bit/trạng thái đây là mô hình, không phải layout PTE phổ quát.

1. TLB miss dẫn đến tra PTE. Vì page hợp lệ nhưng chưa resident, CPU chuyển vào page-fault handler; TLB miss tự nó chưa phải page fault.
2. Kernel lấy frame trống 9 rồi yêu cầu đọc slot 17 vào frame đó. Trong lúc I/O chưa xong, P bị blocked; scheduler có thể chạy tiến trình Q đang ready. CPU không phải quay vòng chờ P.
3. Khi I/O xong, kernel ghi PFN 9 và trạng thái present vào ánh xạ, bảo đảm trạng thái dịch nhất quán rồi cho P có thể chạy lại. Blocked → ready chưa có nghĩa P được chọn ngay.
4. Khi P chạy lại lệnh, phần cứng có thể cần tra PTE lần nữa để nạp TLB. Địa chỉ vật lý là `9 × 4096 + 291 = 37155 = 0x9123`; lệnh mới lấy được byte cần đọc.

Chỉ đổi PTE ban đầu thành `present=1, PFN=9`: TLB miss vẫn xảy ra, nhưng phần cứng lấy ánh xạ từ PTE và không cần đọc swap hay block P. Chỉ đổi địa chỉ thành vùng P không có quyền đọc: handler không được tùy tiện nạp một page để cho phép truy cập. **Hợp lệ** nói về không gian địa chỉ/quyền của tiến trình; **present** nói về việc page hiện có frame trong RAM. Hai câu hỏi khác nhau.

Ở mô hình này, invalid và present là hai thuộc tính riêng. Trên máy thật, OS còn dùng metadata của vùng ánh xạ để xác định quyền và backing; đừng suy ra chỉ từ một bit phần cứng rằng page đang ở swap, chưa được zero-fill hay truy cập là bất hợp lệ.

## Vì sao cần cho lệnh chạy lại?

Lệnh bị dừng trước khi hoàn tất truy cập bộ nhớ. Sau khi kernel tạo ánh xạ cần thiết, CPU có thể thử lại lệnh như thể việc chờ trang là một phần trong quá trình phục vụ truy cập. Nếu kernel đã ghi trạng thái sai hoặc cho phép tiếp tục trước khi dữ liệu sẵn sàng, chương trình sẽ quan sát kết quả không đúng.

Đây là một ví dụ về hợp đồng giữa phần cứng và hệ điều hành: phần cứng phát hiện điều kiện đặc biệt; kernel quyết định có thể xử lý hay phải báo lỗi; sau đó trạng thái được khôi phục để tiếp tục hoặc kết thúc.

## File-backed và anonymous page

Page có thể gắn với một file: kernel đọc nội dung tương ứng khi cần, và page sạch có thể được nạp lại từ file nếu bị loại khỏi RAM. Vùng anonymous như heap/stack thường không có file gốc; kernel có thể tạo page ban đầu với giá trị zero và dùng swap khi cần lưu tạm nội dung.

### Demand-zero: chỉ cấp và xóa page khi được chạm

Giả sử một vùng anonymous có 100 page nhưng chương trình chỉ truy cập 3 page. Với demand-zero, kernel có thể ghi nhận vùng hợp lệ mà chưa cấp frame vật lý cho các page chưa dùng. Lần chạm hợp lệ đầu tiên gây fault; kernel cấp frame, xóa nội dung cũ về zero trước khi ánh xạ cho process, rồi cho lệnh chạy lại. Bước xóa ngăn process mới đọc được dữ liệu còn sót từ chủ sở hữu frame trước. Nếu 97 page kia không bao giờ được chạm, việc cấp và xóa frame cho chúng có thể được tránh; với page thực sự dùng, chi phí được dời sang lần chạm đầu.

### Copy-on-write: sao chép ở lần ghi đầu

Copy-on-write cho phép nhiều tiến trình ban đầu cùng đọc một page vật lý với mapping chỉ đọc. Nếu một tiến trình thử ghi, protection fault cho kernel biết cần tách bản: kernel cấp frame, chép nội dung, cập nhật mapping của bên ghi rồi chạy lại lệnh. Đọc chung chưa cần copy; `fork` vì vậy tránh sao chép ngay toàn bộ bộ nhớ, còn chi phí xuất hiện ở những page thực sự bị ghi.

## Page replacement và trang bẩn

Nếu RAM thiếu chỗ, kernel có thể chọn page ít cần hơn để giải phóng frame. Trang sạch có thể bị bỏ nếu nội dung phục hồi được từ file; trang bẩn phải được ghi lại trước khi frame dùng cho dữ liệu khác. Chính sách thay thế hiện đại xét lịch sử truy cập và nhiều yếu tố khác; không nên hình dung hệ thống luôn dùng một thuật toán LRU lý tưởng đơn giản.

Nếu các tiến trình liên tục cần lại những page vừa bị loại, máy phải đọc/ghi trang quá nhiều. Đây là hiện tượng thrashing: CPU có thể ít làm công việc hữu ích dù hệ thống đang bận I/O bộ nhớ.

## Giữ frame dự phòng thay vì chờ RAM cạn

Ở ví dụ trên, frame 9 đã trống. Nếu không có frame, đường phục vụ fault còn phải đợi reclaim: chọn victim, lưu nội dung cần giữ rồi mới tái sử dụng frame. Điều này có thể thêm một lần ghi trước lần đọc page P cần. Một page sạch có nguồn phục hồi phù hợp tránh được lần ghi ấy; không phải mọi victim đều tốn chi phí như nhau.

OSTEP §21.6 mô tả reclaim nền với hai ngưỡng: khi số frame trống xuống dưới low watermark, đánh thức page daemon; daemon giải phóng đến high watermark rồi ngủ. Ví dụ minh họa `low=2`, `high=5`, hiện chỉ còn 1 frame trống. Nếu không có cấp phát mới xen vào, daemon phải giải phóng thêm 4 frame để đạt 5. Hai ngưỡng tạo khoảng đệm để tránh bật/tắt daemon sau từng frame; gom ghi còn có thể giảm overhead I/O. Đổi lại, reclaim nền dùng tài nguyên và có thể đẩy ra page sắp cần lại. Đây là mô hình khái niệm, không phải tên/giá trị ngưỡng của mọi kernel.

**Đổi một điều kiện:** Trong lúc daemon vừa giải phóng 4 frame, tiến trình khác lấy mất 2 frame. Daemon đã đạt high watermark chưa? **Chưa:** `1 + 4 - 2 = 3`, vẫn dưới 5. Điều kiện dừng phụ thuộc số frame đang trống, không phải số frame đã đẩy ra. Nếu reclaim không theo kịp, fault vẫn có thể phải chờ; chạy nền không xóa được giới hạn dung lượng RAM.

## “Có page fault” không đồng nghĩa máy đang lỗi

Một chương trình mới khởi động có thể tạo page fault để nạp code/data theo nhu cầu. Đếm tổng page fault mà không phân biệt minor/major hoặc loại truy cập có thể gây hiểu nhầm. Một fault được phục vụ từ RAM/file cache khác chi phí với việc phải đọc thiết bị lưu trữ.

Khi chẩn đoán chậm, cần xem tần suất và loại fault, lượng RAM, working set và I/O đĩa cùng lúc. Một chương trình có fault ban đầu bình thường; fault liên tục do thiếu RAM mới là dấu hiệu cần điều tra thêm.

## Tóm tắt

- Demand paging nạp hoặc tạo page khi chương trình chạm tới.
- Page fault là trap để kernel xử lý, không mặc định là lỗi chương trình.
- Kernel xác thực vùng/quyền, lấy nội dung, cập nhật ánh xạ rồi tiếp tục hoặc báo lỗi.
- Demand-zero trì hoãn cấp frame và zeroing tới lần chạm; xóa trước khi giao page ngăn lộ nội dung của process khác.
- Copy-on-write cho phép đọc chung trước và chỉ sao chép page khi có ghi.
- Page có thể gắn với file, anonymous, copy-on-write hoặc cần ghi ra swap.
- Tần suất fault cao có thể gây thrashing; cần phân loại và đo trước khi kết luận.

## Tự kiểm tra

**Mọi page fault đều làm chương trình crash?** Không. Nhiều fault được kernel phục vụ bình thường.

**Copy-on-write có sao chép toàn bộ bộ nhớ ngay khi fork?** Thường không; các page được chia sẻ trước và sao chép khi có ghi theo cơ chế phù hợp.

**Vì sao kernel phải xóa một frame trước khi dùng demand-zero để giao page cho process?** Để process không đọc được byte còn sót từ process từng sở hữu frame đó. Nếu page chưa bao giờ được chạm, hệ điều hành có thể tránh cả việc cấp frame lẫn zeroing.

**Page sạch trong RAM có thể luôn bỏ ngay không?** Nếu có nguồn phục hồi phù hợp thì có thể bỏ, nhưng chính sách chọn trang còn phụ thuộc kernel và workload.

## Nguồn đối chiếu

[OSTEP, Beyond Physical Memory: Mechanisms](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf), §21.1–21.7, bản PDF được cung cấp trang PDF 241–248, trang trong chương 1–8; Figures 21.2–21.3 phân tách control flow phần cứng và handler. §23.5, PDF 273–274, giải thích demand-zero, việc zero page để cách ly dữ liệu và COW. Các địa chỉ, slot và ngưỡng ở đây là ví dụ tự dựng để tính tay, không phải số đo trên một hệ điều hành.

## Đọc tiếp

Đọc [các loại page fault và copy-on-write](../page-fault-types-and-copy-on-write/) để phân biệt đường xử lý minor/major trên Linux; bài [giám sát tài nguyên Linux](../linux-resource-monitoring-cgroups/) chỉ cách đọc counter cùng I/O và memory pressure. Tiếp theo trong topic **Memory** là cách hệ điều hành lựa chọn page để giữ lại, dùng swap và nhận biết áp lực bộ nhớ.
