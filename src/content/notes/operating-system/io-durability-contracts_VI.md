---
title: "Hợp đồng I/O: buffer, completion và durability"
category: "Operating System"
tags: ["io", "durability", "filesystem", "storage"]
description: "Theo dấu dữ liệu qua các tầng và phân biệt được ghi nhận, hoàn tất, nguyên tử và bền vững."
updated: 2026-10-30
translationKey: "operating-system/io-durability-contracts"
---

Khi một lời gọi ghi trả về, dữ liệu có thể mới đi qua được một phần đường từ ứng dụng tới thiết bị. Muốn biết sự cố mất điện có làm mất dữ liệu hay không, phải hỏi **tầng nào đã xác nhận điều gì**. “Đã nhận request”, “thao tác hoàn tất”, “process khác đọc thấy” và “sống sót sau mất điện” là các hợp đồng khác nhau.

## Theo một lần ghi xuống nhiều tầng

| Tầng | Ví dụ | Điều một completion thường nói |
| --- | --- | --- |
| Thư viện ứng dụng | Buffer của stdio | Bytes có thể mới nằm trong RAM của process; fflush đẩy chúng tới system call chứ chưa đồng nghĩa xuống thiết bị. |
| Kernel và filesystem | Page cache, dirty page | write() có thể đã đưa bytes vào kernel; số bytes trả về có thể ít hơn yêu cầu, nên caller kiểm tra và ghi nốt phần còn lại. |
| Block layer và driver | Request, queue, DMA | Request đã được xếp hàng hoặc chuyển cho controller; thứ tự và trạng thái lỗi phụ thuộc đường I/O. |
| Controller/thiết bị | Write-back cache | Thiết bị có thể báo hoàn tất trước khi bytes được ghi vào media không mất khi mất điện. |
| Media bền | NAND/đĩa hoặc cache có bảo vệ nguồn | Cần semantics đồng bộ/flush mà filesystem, driver và thiết bị cùng thực hiện đúng. |

Ví dụ process ghi “OK” vào file. fwrite có thể chỉ chép vào stdio buffer. fflush gọi xuống kernel; write có thể trả về 2 khi bytes được nhận vào kernel. Một lần đọc sau đó có thể thấy “OK” từ page cache, dù thiết bị chưa cam kết bytes xuống media. **Visibility không phải durability.**

## write, async completion và sync khác nhau thế nào?

write() trả số bytes thực tế ghi, không hứa rằng đã ghi đủ count bytes và cũng không tự cam kết media. Lỗi writeback có thể chỉ lộ ra ở một system call sau hoặc khi gọi fsync, nên phải kiểm tra return value của cả write và sync.

Với API bất đồng bộ như io_uring, submit đưa một mô tả công việc vào submission queue; completion queue entry (CQE) trả kết quả cho request đó. CQE có thể báo số bytes nhỏ hơn yêu cầu hoặc lỗi dạng -errno. Buffer của read/write phải còn hợp lệ cho tới khi operation hoàn tất. Nhưng **completion của một write async vẫn không tự biến nó thành dữ liệu bền vững**; yêu cầu flush/sync là bước riêng.

fsync(fd) yêu cầu đồng bộ dữ liệu file và metadata cần thiết; fdatasync(fd) có thể bỏ metadata không cần để đọc lại nội dung. Linux chuyển yêu cầu flush xuống filesystem/block layer; kernel dùng FLUSH/FUA để điều khiển write-back cache khi thiết bị hỗ trợ. Kết quả vẫn dựa trên driver/controller/device thực hiện đúng contract. Kiểm tra lỗi sync; không coi close() là thay thế fsync().

## File đã bền nhưng tên file thì sao?

Ghi nội dung của file và cập nhật entry trong directory là hai thay đổi khác nhau. Sau khi tạo hoặc rename một file, fsync file không nhất thiết làm directory entry bền; cần sync file descriptor của directory nếu ứng dụng cần tên mới tồn tại sau crash.

Một quy trình thay file cấu hình thường dùng file tạm cùng directory, ghi đủ bytes, sync file tạm, rename sang tên đích, rồi sync directory. Rename trong cùng filesystem cho phép người đọc thấy một trong hai phiên bản ở ranh giới thao tác; nhưng **atomicity của rename không thay cho durability của directory entry**. Chi tiết và các caveat filesystem nằm ở bài [fsync, rename và atomic update](../filesystem-fsync-rename-atomicity/).

## Durability không phải transaction

Nếu ứng dụng cập nhật hai record rồi crash giữa chừng, fsync có thể bảo đảm các bytes đã sync sống sót nhưng không tự biến hai lần ghi thành một transaction all-or-nothing. Atomicity, consistency và durability phải được thiết kế riêng. Filesystem journal chủ yếu bảo vệ các invariant filesystem; nó không tự biết invariant nghiệp vụ của ứng dụng.

Thiết bị cũng là một giả định của hệ thống. Write-back cache volatile cần flush; cache có pin/battery-backed protection có thể có contract khác. Nếu firmware nói dối về flush/FUA hoặc lỗi nằm ngoài khả năng sửa, không có syscall nào ở trên tầng ứng dụng có thể bù lại.

## Tự kiểm tra

**write trả đủ số bytes: chắc chắn mất điện không làm mất dữ liệu?** Không. Nó báo số bytes được hệ thống nhận; durability cần sync và toàn bộ stack phải tôn trọng flush.

**CQE thành công có đồng nghĩa write bền vững?** Không. CQE báo kết quả operation; sync/flush là yêu cầu riêng.

**fsync file có luôn làm tên mới trong directory bền không?** Không. Khi cần, sync cả directory chứa entry.

## Đọc tiếp

- [fsync, rename và atomic update](../filesystem-fsync-rename-atomicity/) theo dấu thứ tự an toàn khi thay file.
- [Crash consistency và journaling](../crash-consistency-and-journaling/) phân biệt invariant filesystem với giao dịch ứng dụng.
- [Linux block storage stack](../linux-block-storage-stack/) đi sâu vào cache, writeback, blk-mq và completion.

## Nguồn tham khảo

- [write(2)](https://man7.org/linux/man-pages/man2/write.2.html), partial write, lỗi writeback trễ và giới hạn durability của write.
- [fsync(2)](https://man7.org/linux/man-pages/man2/fsync.2.html), file data/metadata và nhu cầu sync directory entry.
- [Linux kernel: volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html), FLUSH và FUA.
- [io_uring(7)](https://man7.org/linux/man-pages/man7/io_uring.7.html), SQE/CQE và lifetime của buffer read/write.

