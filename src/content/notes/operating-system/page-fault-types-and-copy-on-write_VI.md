---
title: "Page fault: demand-zero, file-backed và copy-on-write"
category: "Operating System"
tags: ["operating-system", "memory", "page-fault"]
description: "Phân biệt page fault hợp lệ với lỗi bảo vệ, và theo dõi xử lý demand-zero, file mapping cùng COW."
updated: 2026-10-30
translationKey: "operating-system/page-fault-types-and-copy-on-write"
---

Page fault là exception khi mapping hiện tại chưa thể đáp ứng một truy cập: có thể page chưa được ánh xạ/resident, hoặc quyền trong page table không cho phép thao tác. Nó không tự nói trang “không có trong RAM” hay chương trình sai; kernel phải xem địa chỉ, quyền truy cập và mapping để quyết định hành động.

## Các đường xử lý phổ biến

- **Demand-zero:** địa chỉ thuộc vùng hợp lệ nhưng chưa có trang riêng. Kernel cấp trang zeroed (hoặc dùng zero page cho đọc) và cập nhật mapping.
- **File-backed:** trang thuộc mapping file nhưng chưa resident. Kernel đọc từ page cache/storage, có thể chặn thread chờ I/O.
- **Copy-on-write:** trang được chia sẻ read-only. Khi ghi, kernel cấp/copy trang riêng rồi đổi mapping và quyền.
- **Protection fault:** truy cập ngoài vùng hoặc vi phạm quyền (ví dụ ghi trang read-only không phải COW); kernel có thể gửi signal như `SIGSEGV`.

File mapping còn cho thấy vì sao phải xét cả backing object. Một địa chỉ có thể nằm trong vùng đã `mmap`, nhưng page tương ứng nằm hoàn toàn sau cuối tệp; Linux có thể gửi `SIGBUS`. Bytes nằm trong phần dư của page cuối cùng có quy tắc riêng, nên không nên gộp hai trường hợp thành “mọi địa chỉ sau EOF đều giống nhau”. `SIGSEGV` và `SIGBUS` là kết quả quan sát được ở user space; nguyên nhân phải được suy từ mapping, quyền và đối tượng backing.

## Chi phí

Minor fault được xử lý mà không cần đọc từ thiết bị lưu trữ, chẳng hạn page đã có trong page cache hoặc kernel chỉ cần cấp trang và cập nhật mapping. Major fault cần chờ I/O từ storage và thường đắt hơn nhiều. Cách phân loại chi tiết phụ thuộc hệ điều hành; fault rate cao có thể đến từ working set lớn, memory pressure, mẫu truy cập mapping hoặc một ứng dụng mới khởi động.

## Linux hiểu minor và major theo cách nào?

Trên Linux, hai tên này mô tả **đường xử lý có cần I/O để lấy nội dung page hay không**. Minor không có nghĩa “không tốn chi phí”: kernel vẫn có thể phải cấp/zero page, cập nhật page table và làm mới translation. Major không có nghĩa chương trình truy cập sai; nó nói fault cần I/O, và nguyên nhân không chỉ là swap.

| Tình huống thường gặp | Phân loại Linux thường thấy | Vì sao |
| --- | --- | --- |
| Lần đầu chạm anonymous page, kernel tạo page zero-filled | Minor | Không cần đọc page từ thiết bị lưu trữ |
| File-backed page đã có sẵn trong page cache | Minor | Kernel có thể ánh xạ page resident mà không chờ đọc thiết bị |
| File-backed page chưa có trong cache và phải đọc file từ thiết bị | Major | Đường fault phải chờ I/O lấy nội dung |
| Ghi vào COW page có bản gốc đang resident | Minor | Kernel tạo/copy page riêng từ dữ liệu đang ở RAM |
| Page cần thiết đang ở swap và phải được đọc lại | Major | Phải chờ I/O từ backing storage |

Linux `getrusage(2)` ghi số tích lũy vào `ru_minflt` và `ru_majflt`. Nếu đã cài `sysstat`, có thể xem tốc độ theo process bằng `pidstat -r -p 1234 1 5`; `minflt/s` và `majflt/s` là số fault mỗi giây trong các khoảng lấy mẫu, không phải số page riêng biệt từng được chạm.

**Đọc kết quả:** nếu `minflt/s` tăng nhưng `majflt/s` gần 0, process vẫn đang fault; các fault đó được phục vụ mà không cần đọc page từ storage. Điều này không tự chứng minh máy thiếu RAM hay đang ổn. Nếu `majflt/s` tăng, page có thể đến từ file mapping hoặc swap; hãy ghép với I/O latency, memory PSI, reclaim và working set để tìm nguyên nhân. Cả minor lẫn major đều là counter sự kiện, không phải số page duy nhất.

Đây là quy ước kế toán của Linux. Hệ điều hành khác có thể phân loại fault hoặc đặt tên metric khác.

## Tự kiểm tra

**Mỗi page fault đều cần đọc đĩa?** Không.

**COW ghi vào trang chia sẻ luôn báo segmentation fault?** Không; kernel có thể cấp bản riêng.

**Fault trên địa chỉ hợp lệ chắc chắn major?** Không.

## Đọc tiếp

Đọc [Demand paging và page fault](../demand-paging-page-faults/) để theo dõi handler từ lúc trap tới khi lệnh chạy lại; bài [bảo vệ và chia sẻ bộ nhớ](../shared-memory-and-copy-on-write/) theo dõi kỹ hơn vì sao `fork` có thể dùng COW. Bài [giám sát tài nguyên Linux](../linux-resource-monitoring-cgroups/) chỉ cách quan sát fault cùng CPU, memory pressure và I/O.

## Nguồn tham khảo

- [`getrusage(2)`](https://man7.org/linux/man-pages/man2/getrusage.2.html): ý nghĩa `ru_minflt` và `ru_majflt` trên Linux.
- [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html): tùy chọn `-r`, `minflt/s`, `majflt/s` và ví dụ lấy mẫu theo process.
- [`mmap(2)`](https://man7.org/linux/man-pages/man2/mmap.2.html): signal có thể xảy ra khi truy cập mapping file vượt quá phần được backing bởi tệp.
- OSTEP, Chương 18, “Paging: Introduction” (PDF trang 195–205), trình bày fault, page table và demand paging; §23.5 (PDF trang 274) minh họa COW qua `fork` và page dùng chung.
