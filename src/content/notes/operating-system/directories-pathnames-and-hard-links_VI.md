---
title: "Directory, pathname, hard link và symbolic link"
category: "Operating System"
tags: ["operating-system", "filesystem", "inode"]
description: "Hiểu directory là ánh xạ tên tới inode, phân biệt hard link với symlink và lần theo đường dẫn qua mount point."
updated: 2026-10-28
translationKey: "operating-system/directories-pathnames-and-hard-links"
sources:
  - title: "Linux man-pages: readdir(3)"
    url: "https://man7.org/linux/man-pages/man3/readdir.3.html"
  - title: "Linux man-pages: path_resolution(7)"
    url: "https://man7.org/linux/man-pages/man7/path_resolution.7.html"
  - title: "Linux man-pages: link(2)"
    url: "https://man7.org/linux/man-pages/man2/link.2.html"
  - title: "Linux man-pages: unlink(2)"
    url: "https://man7.org/linux/man-pages/man2/unlink.2.html"
  - title: "Linux man-pages: symlink(2)"
    url: "https://man7.org/linux/man-pages/man2/symlink.2.html"
  - title: "Linux man-pages: mount(2)"
    url: "https://man7.org/linux/man-pages/man2/mount.2.html"
  - title: "e2fsprogs: ext4(5)"
    url: "https://man7.org/linux/man-pages/man5/ext4.5.html"
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "e2fsprogs: e2fsck(8)"
    url: "https://man7.org/linux/man-pages/man8/e2fsck.8.html"
  - title: "util-linux: fsck(8)"
    url: "https://man7.org/linux/man-pages/man8/fsck.8.html"
  - title: "e2fsprogs: mklost+found(8)"
    url: "https://man7.org/linux/man-pages/man8/mklost%2Bfound.8.html"
---

Trong Unix-like, tên file không phải chính file. Directory là một cấu trúc dữ liệu ánh xạ tên sang inode; inode giữ metadata và tham chiếu tới nội dung hoặc cấu trúc lưu trữ. Nhiều tên có thể trỏ tới cùng một inode.

Ứng dụng đọc directory qua giao diện riêng như `opendir`/`readdir`, thay vì ghi byte tùy ý vào directory như file thường. Entry thường cho biết tên và inode; muốn biết đầy đủ quyền, owner hay kích thước, chương trình gọi thêm `stat`. Trong cách biểu diễn Unix quen thuộc, `.` chỉ chính directory còn `..` chỉ directory cha; ở root, `..` quay lại root. Linux cũng áp dụng ý nghĩa quy ước này khi phân giải path ngay cả nếu filesystem không lưu vật lý hai entry đó. Vì thế `rmdir` chỉ xóa directory rỗng, còn `mkdir` tạo directory mới.

## Đọc, tạo và xóa directory

Một chương trình liệt kê thư mục mở stream bằng `opendir(path)`, gọi `readdir` lặp lại cho tới khi hết entry, rồi `closedir`. Mỗi lần đọc cho ta một tên và một số thông tin gọn như inode; đây chưa phải bản mô tả đầy đủ của file. `readdir` trả `NULL` khi hết entry hoặc khi có lỗi, nên chương trình cần phân biệt hai trường hợp; vùng dữ liệu trả về cũng có thể bị lần gọi kế tiếp ghi đè. Để in quyền, owner hoặc kích thước như `ls -l`, chương trình còn phải gọi `stat` cho từng entry. Trên Linux, `d_type` có thể giúp đoán loại entry mà không gọi `stat`, nhưng filesystem có thể trả `DT_UNKNOWN`; chương trình tổng quát phải xử lý trường hợp đó.

Không nên coi directory như file văn bản rồi tự ghi entry vào đó. Filesystem giữ cấu trúc này nhất quán và cập nhật nó thông qua thao tác như tạo, đổi tên hoặc xóa entry. `rmdir` chỉ chấp nhận directory rỗng: các entry con phải được gỡ trước. Lệnh xóa đệ quy vì thế cần đi xuống cây, unlink file rồi gỡ từng directory; `rm -rf` là một chuỗi thao tác có thể gây mất dữ liệu lớn nếu chạy từ nhầm vị trí.

### Theo dấu `/dir_1/file_2` từ tên tới dữ liệu

Một đường dẫn có nhiều thành phần phải được tra lần lượt. Trong mô hình minh họa của sách, root bắt đầu ở inode `2`; dữ liệu directory của root ánh xạ tên `dir_1` sang inode `12`. Kernel đọc inode `12` để xác nhận đây là directory, rồi tìm entry `file_2` trong dữ liệu của nó; entry đó trỏ sang inode `14`. Cuối cùng, inode `14` cung cấp metadata và vị trí dữ liệu của file. Directory không chứa nội dung `file_2`; nó nối tên với inode, còn inode nối file với dữ liệu.

Trong cùng sơ đồ, `dir_1/file_3` và `dir_2/file_5` cùng trỏ tới inode `15`. Tên thứ hai vì thế không sao chép inode hay nội dung: nó thêm một directory entry và làm link count tăng. Các số inode này thuộc ví dụ trong sách; một filesystem thật có các số khác.

## Hard link

Hard link là một directory entry khác trỏ tới cùng inode. Hai tên này có cùng nội dung và metadata inode; không có tên nào là “bản gốc” đặc biệt hơn tên còn lại. Xóa một tên chỉ bỏ một liên kết. Dữ liệu có thể được giải phóng khi link count về 0 và không còn process nào mở file.

Ví dụ, tạo `file` cho link count bằng 1, rồi chạy `ln file file2` và `ln file2 file3`: cả ba tên cùng inode, nên `stat` cho thấy số link lần lượt là 1 → 2 → 3. `rm file` chỉ đưa số đó về 2; `file2` và `file3` vẫn mở được cùng dữ liệu. Chỉ khi gỡ tên cuối và không process nào còn giữ FD mở, filesystem mới có thể thu hồi inode cùng các block. Link count đếm tên trong directory; nó không đếm số FD đang mở.

Hard link thường không vượt filesystem vì inode chỉ có ý nghĩa trong filesystem đó. Nhiều filesystem cũng cấm hard link tới directory để tránh vòng lặp trong cây thư mục.

## Link count của directory

Đừng áp dụng ví dụ đếm link của file thường nguyên xi cho directory. Trong mô hình Unix quen thuộc, `st_nlink` của directory thường bằng `2 + số directory con trực tiếp`: có entry `.` trỏ tới chính nó, một entry trong directory cha trỏ tới nó (với root, `..` trỏ lại root), và mỗi directory con có một entry `..` trỏ về cha. Vì thế root có hai directory con thường có link count 4.

Khi đối chiếu hình VSFS ở trang 112 và lời giải thích trang 114 của sách, có một chỗ cần sửa cách hiểu: hình 4-10 không vẽ entry `..` của root, nhưng link count 4 đã bao gồm entry đó. Superblock giúp filesystem tìm inode gốc; tham chiếu này không phải directory entry và không được cộng vào link count. Trang 114 cũng giản lược trường hợp link count về 0: trên Linux, nếu process còn giữ file descriptor mở thì inode và dữ liệu vẫn tồn tại đến khi tham chiếu mở cuối cùng được đóng. Link count 0 nghĩa là không còn tên directory trỏ tới file, không nhất thiết file object đã được thu hồi.

Đây là quy tắc của mô hình Unix/ext4 phổ biến, không phải công thức bắt buộc cho mọi filesystem. ext4 còn có thể dùng `st_nlink = 1` làm dấu hiệu số link của directory không còn biểu diễn chính xác khi vượt ngưỡng hỗ trợ.

## Symbolic link

Symlink là một file đặc biệt mà nội dung của nó là pathname đích. `stat` theo target, còn `lstat` mô tả chính symlink; kích thước symlink thường phản ánh số byte của pathname được lưu, không phải kích thước file đích. Nó có thể vượt filesystem và trỏ tới directory, nhưng target có thể bị xóa hoặc đổi tên, tạo dangling link. `ln -s target link` tạo symlink; `readlink` xem pathname mà link lưu. Path tương đối trong symlink được diễn giải từ thư mục chứa symlink.

## Pathname và mount

Path tuyệt đối bắt đầu từ `/`; path tương đối được diễn giải từ current working directory của process. Kernel lần từng thành phần từ điểm bắt đầu này; quyền search (`x`) trên directory cha quyết định khả năng đi xuyên qua cây. Trong ví dụ, `/foo/bar.txt` và `/bar/foo/bar.txt` là hai file khác nhau: phần tên cuối giống nhau nhưng nằm dưới hai directory cha khác nhau.

`stat` xem metadata inode; `lstat` xem chính symlink thay vì dereference; `findmnt` cho biết mount chứa path. Hai path khác nhau có thể cùng inode; so sánh device và inode giúp kiểm tra hard link.

`unlink` gỡ một tên khỏi directory và giảm link count; file chỉ được thu hồi khi không còn hard link và không còn tham chiếu đang mở. Link count đếm các directory entry trỏ tới inode, không đếm file descriptor đang mở. `rm` gọi thao tác unlink cho file; nó không xóa directory tree bằng một syscall duy nhất.

## Mount ghép nhiều filesystem vào một cây tên

`mkfs` tạo cấu trúc filesystem trên thiết bị hoặc partition. `mount` gắn filesystem đó vào một mount point, làm root của filesystem mới xuất hiện tại vị trí ấy. Ví dụ, sau khi mount `/dev/sda1` vào `/home/users`, các đường dẫn `/home/users/a` và `/home/users/b` đi vào cây của filesystem vừa gắn. Các entry vốn có trong directory mount point bị che trong lúc mount hoạt động, không bị xóa; khi unmount, chúng lại hiện ra.

Cây tên thống nhất có thể chứa nhiều loại filesystem: filesystem trên đĩa, `procfs` phản ánh thông tin process, `tmpfs` dùng bộ nhớ và filesystem mạng. Một pathname vì thế cho ta cách đặt tên chung, nhưng không nói filesystem bên dưới có cùng độ trễ, độ bền hay cách triển khai.

## Inode, block dữ liệu và bitmap cấp phát

Filesystem truyền thống có thể hiểu qua hai phần: **vùng block chứa dữ liệu** và **metadata quản lý vùng đó**. Inode mô tả file và cho biết nơi tìm nội dung; directory nối pathname với inode. Một cách đơn giản để quản lý block trống là **block bitmap**: mỗi bit ứng với một block, `0` nghĩa là còn trống và `1` nghĩa là đang được cấp phát. Đây là mô hình để hiểu invariant; filesystem hiện đại có thể dùng thêm extent, nhóm block, cây chỉ mục và metadata riêng.

Giả sử inode `42` cần thêm một block. Filesystem phải ghi nhận block `900` thuộc file và đồng thời đánh dấu block ấy đã được dùng. Hai phía phải nhất quán: nếu inode trỏ tới block mà bitmap vẫn ghi “trống”, block đó có thể bị cấp cho file khác; nếu bitmap ghi “đã dùng” nhưng không file nào còn tham chiếu tới nó, dung lượng bị giữ mà không có tên file hữu ích. Một directory entry trỏ tới inode không hợp lệ hoặc link count sai là các dạng lệch khác giữa những cấu trúc metadata.

### Vì sao filesystem checker phải đi theo cây dữ liệu?

Sau crash hoặc lỗi ghi, các bản ghi trên đĩa có thể không còn khớp nhau. Với mô hình trong sách, checker đi qua directory và inode, tính lại link count và những block mà file còn tham chiếu tới, rồi so với metadata cấp phát đã lưu. Inode còn dữ liệu nhưng không đi tới được từ cây tên có thể được nối vào `lost+found` nếu checker nhận dạng và cứu được; tên ban đầu có thể không còn.

Điều này sửa **cấu trúc có thể kiểm chứng**, chứ không tái tạo nội dung ứng dụng đã bị ghi đè hay suy ra file nào người dùng định lưu. `fsck` còn là frontend gọi checker riêng cho từng filesystem. Với ext2/3/4, `e2fsck` thường phát lại journal đã commit trước; chỉ chạy kiểm tra offline theo hướng dẫn phù hợp, vì kết quả kiểm tra filesystem đang mount không đáng tin. Vì vậy journal recovery, fsck và backup giải quyết những câu hỏi khác nhau: phục hồi transaction metadata, tìm/sửa mâu thuẫn cấu trúc, và khôi phục bản sao nội dung. [Tài liệu ext4](https://docs.kernel.org/filesystems/ext4/overview.html), [`fsck(8)`](https://man7.org/linux/man-pages/man8/fsck.8.html), [`e2fsck(8)`](https://man7.org/linux/man-pages/man8/e2fsck.8.html) và [`mklost+found(8)`](https://man7.org/linux/man-pages/man8/mklost%2Bfound.8.html) mô tả các ranh giới này.

## Tự kiểm tra

**Xóa một hard link có lập tức xóa dữ liệu?** Chỉ khi không còn directory link nào và không process nào giữ file mở.

**Symlink chứa inode đích?** Không; nó chứa một pathname.

**`x` trên directory có giống quyền chạy file?** Với directory, nó cho phép search/traverse.

**Vì sao `rmdir` từ chối directory còn file bên trong?** Directory entry phải được gỡ trước khi directory rỗng bị xóa.

**Bitmap nói block `900` đang trống nhưng inode vẫn trỏ tới nó. Rủi ro trực tiếp là gì?** Allocator có thể cấp cùng block cho file khác, khiến hai file cùng ghi lên một vùng. Checker có thể phát hiện mâu thuẫn, nhưng không biết nội dung ứng dụng nào là bản đúng.

## Đọc tiếp

Kernel đi từ pathname tới inode qua VFS, mount namespace, quyền và cache đường dẫn.
