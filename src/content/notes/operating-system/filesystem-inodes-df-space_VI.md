---
title: "Inode, block và vì sao filesystem hết chỗ"
category: "Operating System"
tags: ["operating-system", "filesystem", "storage"]
description: "Chẩn đoán filesystem hết block, hết inode hoặc bị file đã unlink vẫn mở chiếm dung lượng."
updated: 2026-10-28
translationKey: "operating-system/filesystem-inodes-df-space"
---

Filesystem quản lý cả data blocks lẫn metadata như inode. Dung lượng byte còn trống và số inode còn trống là hai tài nguyên độc lập. Hệ thống có thể không tạo được file mới dù `df -h` còn dung lượng nếu inode đã hết.

## Block và inode

`df -h` báo block capacity; `df -i` báo inode capacity. Nhiều file nhỏ tiêu thụ nhiều inode dù tổng byte thấp. Directory tree và metadata cũng chiếm block. `du` đi qua các file đang có đường dẫn; `df` phản ánh block filesystem đã cấp.

## Đọc đúng con số trước khi dọn

```sh
findmnt --target /var/log
df -hT /var/log
df -i /var/log
du -xhd1 /var/log
```

`findmnt` xác định `/var/log` đang nằm trên filesystem nào; `df` đo toàn filesystem đó, còn `du` cộng dung lượng của các đường dẫn mà nó đi qua. `-x` giữ phép đo trong cùng filesystem, tránh cộng nhầm mount con; `-d1` cho tổng theo từng thư mục con ở một cấp. Nếu filesystem đã dùng gần hết block nhưng `du` không tìm thấy thư mục lớn tương ứng, hãy kiểm tra inode, reserved blocks, quota, metadata và file đã unlink nhưng còn mở. Nếu block còn nhiều mà `df -i` gần 100%, tìm cây có số lượng file nhỏ lớn.

Hai lệnh không phải hai cách đo cùng một tập hợp. `df` còn tính metadata và các block filesystem đã cấp; `du` nhìn các file còn có thể đi tới từ đường dẫn. Kết quả `du` cũng là một lượt duyệt tại thời điểm chạy, nên file đang được tạo/xóa có thể làm phép cộng thay đổi. GNU `df` không thể báo dung lượng của filesystem chưa mount. [GNU df(1)](https://man7.org/linux/man-pages/man1/df.1.html) và [GNU du](https://www.gnu.org/software/coreutils/manual/html_node/du-invocation.html) mô tả hai góc nhìn này.

## File đã xóa nhưng vẫn chiếm chỗ

Unlink bỏ directory entry, nhưng nếu process còn file descriptor mở thì inode/data được giữ tới khi descriptor đóng. Vì vậy `df` có thể cho thấy nhiều dung lượng dùng hơn `du`. `lsof +L1` tìm một số deleted-open files; restart/rotate đúng cách để process đóng descriptor.

## Quota và reserved blocks

Quota có thể giới hạn user/group/project trước khi filesystem toàn cục đầy. Một số filesystem giữ phần dung lượng cho root hoặc hoạt động nội bộ. Kiểm tra quota, mount, inode và open file trước khi xóa dữ liệu ngẫu nhiên.

## Tự kiểm tra

**`du` và `df` phải luôn bằng nhau?** Không.

**Hết inode nghĩa là hết byte data block?** Không.

**Xóa file lớn đang mở chắc chắn giải phóng dung lượng ngay?** Không.

## Đọc tiếp

Directory entry trỏ tới inode; hard link count quyết định khi nào dữ liệu có thể được thu hồi.
