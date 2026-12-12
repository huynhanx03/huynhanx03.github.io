---
title: "mmap, ánh xạ file và bộ nhớ chia sẻ"
category: "Operating System"
tags: ["operating-system", "memory", "mmap"]
description: "Theo dõi từ một offset trong file tới vùng nhớ của process, rồi phân biệt MAP_PRIVATE, MAP_SHARED và độ bền dữ liệu."
updated: 2026-10-30
translationKey: "operating-system/virtual-memory-mmap-and-file-mapping"
---

Một file chỉ mục có thể lớn hơn RAM, nhưng chương trình vẫn muốn nhảy tới một bản ghi bất kỳ mà không tự quản lý bộ đệm cho từng đoạn. mmap cho phép gắn một khoảng của file vào không gian địa chỉ ảo. Sau đó chương trình đọc vùng ấy bằng lệnh load thông thường; kernel chịu trách nhiệm đưa page cần thiết vào RAM và quản lý việc ghi nếu mapping cho phép.

Điểm quan trọng là mmap tạo **ánh xạ địa chỉ**, không đọc toàn bộ file ngay lúc gọi. Để hiểu chính xác chi phí và kết quả, ta theo dõi một byte trong file qua ba bước: chọn offset, chạm page và quyết định thay đổi có được chia sẻ hay lưu bền không.

## Từ offset trong file tới địa chỉ trong process

Giả sử page của máy là 4 KiB để tính minh họa. Ứng dụng muốn đọc 100 byte, bắt đầu tại offset 10 MiB + 37. Tham số offset của mmap phải căn theo page, nên ta ánh xạ từ offset 10 MiB, rồi cộng phần lệch 37 byte vào địa chỉ trả về.

| Đại lượng | Giá trị trong ví dụ |
| --- | ---: |
| Offset file ứng dụng cần | 10 MiB + 37 |
| Offset truyền cho mmap | 10 MiB |
| Độ lệch bên trong page | 37 byte |
| Độ dài vùng cần ánh xạ tối thiểu | 100 + 37 = 137 byte |
| Địa chỉ byte đầu ứng dụng cần | địa chỉ mapping + 37 |

Khi dùng offset tùy ý, phải tính cả phần lệch này vào độ dài mapping; nếu chỉ map 100 byte thì byte cuối ứng dụng cần có thể nằm ngoài vùng đã map. Page size là thuộc tính hệ thống, nên chương trình thật phải truy vấn thay vì mặc định 4 KiB. mmap cũng có quyền chọn địa chỉ ảo nếu ứng dụng truyền địa chỉ gợi ý bằng null.

Ánh xạ và file descriptor có vòng đời riêng. Sau khi tạo mapping thành công, đóng descriptor không tự hủy vùng nhớ; gọi munmap hoặc kết thúc process mới bỏ mapping. Lời gọi thất bại trả MAP_FAILED. Còn lỗi khi chạm vùng đã map có thể được báo bằng signal, nên việc tạo mapping thành công chưa chứng minh mọi lần truy cập sau đều hợp lệ.

## Lần chạm đầu đi qua đâu?

Sau mmap, page chưa chắc đã có trong RAM. Khi chương trình đọc một địa chỉ chưa resident, CPU phát sinh page fault. Kernel kiểm tra mapping và quyền, rồi tìm nội dung tương ứng: page có thể đã nằm trong page cache, hoặc kernel phải đọc từ thiết bị lưu trữ. Sau khi cập nhật ánh xạ trang, lệnh bị dừng được chạy tiếp.

Vì vậy, lần đọc đầu có thể đắt hơn các lần sau. Nếu dữ liệu đã ở cache, fault có thể được xử lý mà không chờ thiết bị; nếu phải đọc từ storage, thread có thể phải đợi I/O. Sau đó, các lần đọc vẫn là truy cập bộ nhớ, chịu ảnh hưởng của TLB, CPU cache và locality. Kernel có thể nạp trước page kế bên khi nhận ra truy cập tuần tự, nhưng ứng dụng không nên xem đó là lời hứa về tốc độ.

Trên Linux, file mapping dùng chung các page với page cache. Đây là một lý do mmap và read buffered có thể cùng nhìn thấy dữ liệu đã cache; mmap không tạo ra một bản sao file riêng đầy đủ trong RAM. RAM vẫn có giới hạn: page ít được dùng có thể bị reclaim, và lần chạm sau lại fault.

## MAP_PRIVATE và MAP_SHARED trả lời hai câu hỏi khác nhau

Các process muốn cùng map một đoạn file cần chỉ ra cùng đối tượng nền và các vùng file chồng lấn. Cờ mapping quyết định điều gì xảy ra khi một bên ghi.

| Cách map | Điều process khác thấy | Ghi ngược vào file | Ý nghĩa thực tế |
| --- | --- | --- | --- |
| MAP_SHARED | Thay đổi được chia sẻ qua các mapping tương ứng | Thay đổi có thể được ghi lại vào file | Dùng khi các bên cần chia sẻ cập nhật; vẫn phải đồng bộ truy cập |
| MAP_PRIVATE | Lần ghi của process tạo bản riêng theo copy-on-write | Thay đổi private không được ghi vào file | Dùng khi cần đọc hoặc chỉnh một bản riêng mà không sửa file gốc |

MAP_SHARED không biến một chuỗi nhiều phép gán thành thao tác nguyên tử. Nếu hai process cùng tăng một biến bằng thao tác đọc–cộng–ghi, cả hai vẫn có thể đọc cùng giá trị cũ rồi ghi đè kết quả của nhau. Cần mutex dùng được liên tiến trình, semaphore hoặc atomic operation phù hợp với nền tảng và giao thức dữ liệu. Chia sẻ trang là cơ chế truyền dữ liệu; nó không tự tạo thứ tự hay tính đúng ở cấp ứng dụng.

MAP_PRIVATE cũng không có nghĩa kernel bỏ qua file: nội dung ban đầu vẫn có thể được lấy từ file. Khác biệt nằm ở lần ghi: kernel tách page cho process ghi, còn các process khác không nhận thay đổi đó và file không được sửa bởi các ghi private. Nếu một process khác đồng thời sửa file, việc mapping private quan sát các thay đổi ấy không được bảo đảm theo đặc tả POSIX; đừng dùng nó như giao thức đồng bộ.

## Nhìn thấy thay đổi chưa phải là ghi bền

Với shared file mapping, một phép gán làm thay đổi dữ liệu trong page được map. Kernel đánh dấu page bẩn và có thể ghi lại bất đồng bộ. Có ba mốc không nên gộp làm một:

1. **Process đã ghi vào địa chỉ**: CPU hoàn tất phép store, nhưng dữ liệu có thể mới nằm trong cache của kernel.
2. **Thay đổi được đồng bộ từ mapping**: msync với cờ MS_SYNC yêu cầu đồng bộ vùng chỉ định và chờ thao tác hoàn tất; MS_ASYNC yêu cầu lên lịch rồi trả về. Trên Linux hiện nay, MS_ASYNC không cần tự khởi động writeback vì kernel theo dõi page bẩn.
3. **Ứng dụng có hợp đồng durability qua crash**: cần theo giao thức của filesystem và hệ thống. Ứng dụng có thể cần fsync cho file sau khi đồng bộ mapping; chi tiết còn phụ thuộc dữ liệu, metadata và yêu cầu lưu trữ.

munmap không phải lệnh “commit”, và một phép ghi thường không phải ranh giới durability. Ngay cả khi đã yêu cầu đồng bộ, nhiều cập nhật không tự trở thành một transaction crash-atomic: sau mất điện, chương trình cần định dạng ghi có thể phục hồi và thứ tự đồng bộ phù hợp. Xem thêm [page cache và writeback](../page-cache-buffered-direct-io/) để phân biệt cache với thiết bị lưu trữ.

## Biên file có thể biến truy cập thành lỗi

File được ánh xạ theo page. Nếu kích thước file không tròn page, Linux zero-fill phần byte còn lại trong page cuối; thay đổi ở phần đệm này không được ghi ra file. Chạm vào page nằm sau cuối file có thể gây SIGBUS. Vì thế, “địa chỉ thuộc vùng virtual đã map” chưa chắc đồng nghĩa “byte đó có nội dung hợp lệ trong file”.

Truncate file trong lúc process vẫn đang map cũng nguy hiểm: các vùng tương ứng với phần bị xóa hoặc được thêm có hành vi không được POSIX xác định đầy đủ, và lần chạm sau có thể lỗi. Nếu nhiều process vừa sửa kích thước vừa đọc mapping, chúng cần một giao thức rõ ràng để phối hợp kích thước và thời điểm truy cập.

Quyền PROT_READ, PROT_WRITE và PROT_EXEC giới hạn loại truy cập của mapping. Ghi vào vùng chỉ đọc thường dẫn tới SIGSEGV; đọc sau EOF của file mapping có thể dẫn tới SIGBUS. Đây là hai tình huống khác nhau: một bên vi phạm quyền memory, bên kia chạm page file không có dữ liệu tương ứng.

## Khi nào mmap hợp lý?

Mapping tiện cho truy cập ngẫu nhiên, file lớn có cấu trúc, thư viện chỉ đọc dùng chung hoặc giao tiếp liên tiến trình có kiểm soát. Nó giảm nhu cầu tự viết vòng lặp read/buffer và cho phép truy cập theo offset bằng con trỏ. Đổi lại, page fault có thể đưa I/O vào giữa một phép đọc tưởng như bình thường; thời điểm ghi lại và lỗi I/O có thể khó gắn với một dòng code cụ thể. Với dữ liệu tuần tự, buffered I/O có thể dễ kiểm soát và đo đạc hơn.

Đừng chọn mmap chỉ vì nghe nói nó nhanh hơn. Hiệu năng phụ thuộc pattern truy cập, working set, bộ nhớ còn trống, page cache, cách đồng bộ và filesystem. Nếu mục tiêu là chia sẻ dữ liệu, cần thêm giao thức đồng bộ. Nếu mục tiêu là độ bền, cần thiết kế ranh giới ghi rõ ràng. Bài [file-backed page và page fault](../demand-paging-page-faults/) giải thích đường nạp trang; bài [bộ nhớ chia sẻ và copy-on-write](../shared-memory-and-copy-on-write/) đi sâu vào quyền và việc tách bản.

## Tự kiểm tra

Giả sử page size là 4096 byte và ứng dụng cần đọc 100 byte từ offset file 8197. Offset nào truyền vào mmap, phần lệch là bao nhiêu, và tối thiểu cần map bao nhiêu byte để truy cập đủ dữ liệu?

**Lời giải:** offset căn xuống là 8192, phần lệch là 5 byte, nên độ dài tối thiểu là 100 + 5 = 105 byte. Con trỏ tới byte đầu cần đọc là địa chỉ mapping cộng 5. Ánh xạ 100 byte tính từ 8192 sẽ thiếu 5 byte ở cuối.

Hai process cùng tăng một bộ đếm trong vùng MAP_SHARED. Chỉ vì chúng cùng thấy một page, kết quả cuối có chắc tăng hai không?

**Lời giải:** Không. Mỗi lần tăng gồm đọc, tính và ghi; hai bên có thể đọc cùng giá trị rồi cùng ghi một kết quả. Cần phép cập nhật nguyên tử hoặc lock phù hợp. MAP_SHARED cho biết cách chia sẻ page, không hứa atomicity của thao tác cấp cao.

## Nguồn đối chiếu

OSTEP, “Interlude: Memory API,” §14.5, PDF được cung cấp trang 148, giới thiệu mmap để tạo anonymous region và hướng người đọc tới tài liệu API; sách không mô tả đầy đủ file-mapping semantics. Chi tiết file mapping được đối chiếu với Linux [mmap(2)](https://man7.org/linux/man-pages/man2/mmap.2.html), [msync(2)](https://www.man7.org/linux/man-pages/man2/msync.2.html) và tài liệu kernel về [VFS/page cache](https://docs.kernel.org/filesystems/vfs.html). Các điểm phụ thuộc Linux được ghi rõ; không suy rộng chúng thành hành vi giống hệt trên mọi hệ điều hành.
