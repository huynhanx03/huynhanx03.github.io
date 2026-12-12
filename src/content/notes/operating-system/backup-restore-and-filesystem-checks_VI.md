---
title: "Backup, restore và kiểm tra filesystem"
category: "Operating System"
tags: ["operating-system", "filesystem", "backup"]
description: "Phân biệt consistency check với backup, xây nguyên tắc bản sao độc lập và kiểm tra khả năng restore."
updated: 2026-10-28
translationKey: "operating-system/backup-restore-and-filesystem-checks"
---

Filesystem check sửa một số dạng inconsistency cấu trúc; nó không phục hồi file đã xóa hoặc dữ liệu bị ghi đè. Backup giữ bản sao để phục hồi sau lỗi thiết bị, thao tác nhầm hoặc sự cố bảo mật. Hai việc này giải quyết rủi ro khác nhau.

## Journal recovery và `fsck` giải quyết hai tầng khác nhau

Journal giúp filesystem phục hồi một nhóm thay đổi metadata đã ghi dở sau mất điện hoặc crash. Với ext3/ext4 dùng journal, lần mount sau thường phát lại những transaction đã commit; nếu superblock cho biết cần kiểm tra thêm, đó mới là lúc checker đi sâu hơn. Journal không kiểm chứng mọi block dữ liệu của file và cũng không hoàn tác thao tác xóa/ghi đè.

`fsck` là bộ điều phối gọi checker đúng loại filesystem; với ext2/3/4, checker là `e2fsck`. Một lượt kiểm tra có thể đối chiếu inode, block, kích thước, directory entry, tính liên thông của cây thư mục, tham chiếu tới inode và summary theo block group. Nếu không thể nối một inode tìm thấy với đường dẫn gốc, checker có thể đặt nó trong `lost+found` bằng tên số. Đây là cơ hội giữ lại phần dữ liệu còn nhận diện được, không phải khôi phục nguyên tên và vị trí cũ. [fsck(8)](https://man7.org/linux/man-pages/man8/fsck.8.html) là frontend; [e2fsck(8)](https://man7.org/linux/man-pages/man8/e2fsck.8.html) giải thích hành vi của ext checker.

## Quy trình kiểm tra ext filesystem

1. **Xác định đúng đối tượng và nguyên nhân.** Dùng `lsblk -f`, `findmnt` và log kernel để phân biệt lỗi filesystem với lỗi thiết bị, cáp, controller hoặc nguồn điện. Nếu thiết bị có dấu hiệu lỗi đọc/ghi, ưu tiên tạo bản sao phục hồi từ nguồn trước khi thử sửa trên bản duy nhất.
2. **Dừng writer và đưa filesystem offline.** Checker không được chạy trên filesystem đang mount read-write; với filesystem gốc, khởi động từ môi trường cứu hộ/live system để unmount được thiết bị. Ngay cả `e2fsck -n` trên filesystem đang mount cũng có thể cho kết quả không hợp lệ.
3. **Đọc kết quả mà chưa sửa.** Trên filesystem đã unmount, `sudo e2fsck -fn /dev/DEVICE` buộc kiểm tra và trả lời “không” cho các đề xuất sửa. Đây là bước xem vấn đề; không nhắm vào `/dev/DEVICE` cho tới khi đã xác minh partition/volume đúng.
4. **Chọn cách sửa có chủ đích.** `sudo e2fsck -p /dev/DEVICE` tự sửa các lỗi checker xem là an toàn và dừng khi cần quyết định của quản trị viên. Đọc exit status và thông báo; lỗi còn lại cần điều tra, không phải lý do chạy lặp với chế độ chấp nhận mọi thay đổi. Lệnh sửa ghi dữ liệu, nên giữ bản sao nếu dữ liệu quan trọng.
5. **Mount có kiểm soát rồi xác minh dữ liệu.** Kiểm tra log, file khôi phục được, quyền và ứng dụng trước khi trả storage cho workload. Nếu có orphan trong `lost+found`, nội dung có thể cần nhận diện thủ công.

Không chạy checker sửa chữa trên filesystem đang được mount để “thử xem sao”. Trường hợp `-n` là ngoại lệ hẹp về việc không ghi, nhưng tài liệu `e2fsck` vẫn nói kết quả khi filesystem đang mount là không hợp lệ. Nếu superblock chính hỏng, backup superblock phụ thuộc block size, số block mỗi group và layout; chỉ dùng địa chỉ được suy ra từ đúng cấu hình ban đầu. `mke2fs -n` có thể liệt kê vị trí dự kiến nhưng chỉ khi tham số khớp filesystem gốc. Không chạy `mkfs` để “sửa” filesystem đang chứa dữ liệu.

## Backup có thể phục hồi

Backup nên độc lập failure domain, có retention/versioning, quyền ghi hạn chế và bản sao offline/immutable khi phù hợp. Snapshot trên cùng thiết bị hữu ích cho rollback nhanh nhưng không bảo vệ khỏi lỗi thiết bị hoặc attacker có quyền xóa snapshot.

Restore test kiểm tra quy trình, key, metadata, quyền và thời gian phục hồi. Backup chưa từng restore thử chỉ chứng minh dữ liệu đã được ghi ở đâu đó, không chứng minh có thể dùng lại.

## Tự kiểm tra

**Journal thay backup?** Không.

**Snapshot cùng storage chịu được hỏng storage?** Không.

**Backup job thành công chứng minh restore thành công?** Không.

## Đọc tiếp

Crash consistency giải thích filesystem recovery; application consistency còn cần phối hợp giữa file/database.
