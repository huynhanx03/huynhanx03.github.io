---
title: "VFS, path lookup và trạng thái file đang mở"
category: "Operating System"
tags: ["linux", "filesystem", "vfs", "file descriptor"]
description: "Theo pathname qua dentry/inode tới open file description và phân biệt cache namespace với dữ liệu trên đĩa."
sources:
  - title: "Linux man-pages: open(2) và read(2)"
    url: "https://man7.org/linux/man-pages/man2/open.2.html"
  - title: "Linux man-pages: path_resolution(7)"
    url: "https://man7.org/linux/man-pages/man7/path_resolution.7.html"
  - title: "Linux man-pages: lseek(2)"
    url: "https://man7.org/linux/man-pages/man2/lseek.2.html"
updated: 2026-10-29
translationKey: "operating-system/vfs-path-resolution-and-open-file"
---

Linux hỗ trợ nhiều filesystem qua Virtual Filesystem (VFS), một lớp interface để syscall như `open`, `read`, `stat` làm việc với ext4, XFS, NFS, procfs và loại khác. VFS cung cấp object/operation chung; filesystem cụ thể thực hiện semantics riêng.

Ở mức khái niệm, file là dãy byte có tên định danh thấp cấp (thường gắn với inode); directory ánh xạ tên dễ đọc sang đối tượng bên dưới. Tên như `report.txt` chỉ là quy ước: filesystem thường không xác minh phần mở rộng có khớp nội dung hay không. UNIX dùng cùng cây tên để truy cập nhiều loại tài nguyên, nhưng một tên trong namespace không có nghĩa mọi đối tượng phía sau đều là file dữ liệu trên đĩa.

Không phải filesystem nào cũng đọc dữ liệu từ disk. `procfs`, `sysfs` và `devpts` là các filesystem đặc biệt cung cấp giao diện kernel hoặc thiết bị trong cây pathname. FUSE cho phép triển khai filesystem ở user space thông qua giao diện kernel, hữu ích cho các hệ thống file không cần đưa toàn bộ logic vào kernel. VFS giữ API truy cập chung, nhưng không làm cho độ trễ, độ bền dữ liệu hay quyền sở hữu của mọi filesystem trở nên giống nhau.

## Path lookup

Kernel bắt đầu từ root hoặc current working directory, tra từng component. Dentry cache giữ quan hệ tên-directory để tăng tốc lookup; inode cache giữ metadata object. Cache miss có thể cần filesystem/device/network. Permission được kiểm tra qua path và credentials.

Symlink khiến lookup tiếp tục theo target; mount point đổi filesystem được đi vào. Namespace mount có thể làm cùng path nhìn khác giữa process.

## File descriptor và open file description

Mỗi process có bảng descriptor; số FD là handle nhỏ. Descriptor tham chiếu tới open file description trong kernel, chứa flags và file offset, rồi tới inode/file operation. `dup` hoặc fork có thể chia sẻ open file description; hai FD vì vậy có thể dùng chung offset.

`pread`/`pwrite` dùng offset chỉ định, tránh thay đổi shared file offset theo kiểu `read`/`write`. Descriptor inheritance và close-on-exec ảnh hưởng child process.

## Open, read, write và close qua một ví dụ

Với `open("foo", O_CREAT | O_WRONLY | O_TRUNC, 0644)`, chương trình yêu cầu tạo file nếu chưa tồn tại, mở để ghi và xóa nội dung cũ nếu file đã có. Quyền cuối cùng còn phụ thuộc `umask`. `open` trả về FD để những lời gọi tiếp theo thao tác lên đúng đối tượng; pathname được dùng để tìm file lúc mở, còn FD là handle dùng sau đó.

Có thể quan sát một chương trình đọc file bằng `strace -e trace=openat,read,write,close cat foo`. Một trace đơn giản thường có dạng:

```text
openat(..., "foo", O_RDONLY) = 3
read(3, "hello\n", 4096) = 6
write(1, "hello\n", 6) = 6
read(3, "", 4096) = 0
close(3) = 0
```

`cat` lấy dữ liệu từ FD `3`, rồi ghi ra FD `1` là standard output. `read` trả số byte thực sự đọc, không hứa sẽ lấp đầy buffer; chương trình xử lý file lớn hoặc stream phải lặp đến khi đủ dữ liệu, gặp EOF (`0`) hoặc lỗi (`-1`). Tên syscall cụ thể trong trace có thể khác theo hệ điều hành, thư viện và phiên bản; ví dụ Linux hiện đại thường hiện `openat` trong khi sách minh họa `open`.

Sau khi đọc hoặc ghi `n` byte, offset tuần tự thường tăng thêm `n`. `lseek(fd, x, SEEK_SET)` đặt offset thành `x`; `SEEK_CUR` tính từ offset hiện tại, còn `SEEK_END` tính từ cuối file. Lời gọi này chỉ đổi trạng thái offset trong kernel; bản thân nó không đọc đĩa, không gửi yêu cầu I/O và không di chuyển đầu đọc HDD.

`read`/`write` tuần tự thường cập nhật offset hiện tại; trên descriptor có thể seek như regular file, `lseek` đổi offset trong trạng thái file đang mở nhưng không tự di chuyển đầu đọc hay phát I/O. Pipe, FIFO và socket không có offset truy cập ngẫu nhiên nên `lseek` thất bại với `ESPIPE` trên Linux ([lseek(2)](https://man7.org/linux/man-pages/man2/lseek.2.html)). Một lần đọc/ghi sau đó có thể khiến HDD phải seek tùy vị trí block thật. Khi cần kiểm tra chương trình gọi syscall nào, `strace` trên Linux có thể hiện tên syscall, đối số và mã trả về; đó là cách nối hành vi API của ứng dụng với đường đi trong kernel.

## Thực hành Chương 39: bốn công cụ trên cùng một mô hình file

Bài tập cuối Chương 39 (PDF tr. 477) yêu cầu viết `stat`, một bản liệt kê thư mục, `tail -n` và công cụ tìm file đệ quy. Mỗi bài dùng cùng một ý tưởng: chọn đúng API để đi từ tên tới đối tượng, rồi đọc metadata hoặc nội dung mà không nhầm directory entry, inode, file descriptor và dữ liệu file.

### 1. `stat`: hỏi filesystem về metadata

Mở rộng đường dẫn bằng `stat(path, &st)` rồi in những trường có ý nghĩa: loại file và quyền trong `st_mode`, kích thước byte trong `st_size`, số hard link trong `st_nlink`, owner/group ID trong `st_uid`/`st_gid`, và thời gian sửa đổi. Trên Linux, `st_blocks` đếm block 512 byte đã cấp phát; giá trị này không nhất thiết bằng `st_size / 512`, vì file thưa có thể chứa vùng chưa được cấp block và filesystem có thể cấp phát theo đơn vị lớn hơn. Xem [stat(2)](https://man7.org/linux/man-pages/man2/stat.2.html) và [inode(7)](https://man7.org/linux/man-pages/man7/inode.7.html).

`stat` theo symbolic link tới target; `lstat` lấy metadata của chính link. Vì vậy khi in danh sách thư mục, hãy quyết định rõ mình đang mô tả link hay file đích. Link count của file thường tăng mỗi khi thêm một hard link. Với directory, mô hình Unix quen thuộc thường cho `2 + số directory con trực tiếp`; xem phần [link count của directory](/vi/notes/operating-system/directories-pathnames-and-hard-links/). Thêm hoặc xóa file thường không đổi link count của directory cha; tạo hoặc xóa directory con thường làm số đó tăng hoặc giảm một. Đây là hành vi phổ biến chứ không phải cam kết cho mọi filesystem.

### 2. `myls`: đọc tên trước, hỏi metadata sau

Nếu người dùng không truyền path, lấy current working directory bằng `getcwd`. Nếu có path, gọi `opendir(path)`, lặp `readdir` để lấy từng tên, rồi gọi `stat` hoặc `lstat` cho từng entry khi cần chế độ `-l`. Dùng `st_mode` để định dạng quyền và loại file; `st_uid`/`st_gid` là ID nên muốn hiện tên người/nhóm thì cần tra thêm cơ sở dữ liệu user/group.

`readdir` trả `NULL` cả ở cuối stream lẫn khi có lỗi. Trên Linux/POSIX, đặt `errno = 0` trước lần gọi, rồi nếu nhận `NULL` thì kiểm tra errno để phân biệt. Con trỏ kết quả có thể bị lần gọi kế tiếp ghi đè; hãy in hoặc sao chép `d_name` trước khi đọc entry tiếp. Thứ tự entry không được đảm bảo đã sắp xếp. Trường `d_type` chỉ là gợi ý trên một số filesystem; nếu là `DT_UNKNOWN`, dùng metadata từ `stat`/`lstat`. Xem [readdir(3)](https://man7.org/linux/man-pages/man3/readdir.3.html).

Nếu một file bị xóa hoặc đổi tên giữa `readdir` và `stat`, thao tác metadata có thể thất bại. Bản `myls` tốt nên báo lỗi cho entry đó và tiếp tục liệt kê các entry còn lại. Khi cần giảm race do ghép pathname, bản Linux chắc chắn hơn có thể giữ directory FD và dùng `fstatat(dirfd, name, ...)`; đây là phần mở rộng so với bài tập cơ bản.

### 3. `tail -n`: tìm ranh giới từ cuối file

Đọc cả file vào RAM sẽ tốn bộ nhớ theo kích thước file. Với file thường có thể seek, lấy độ dài bằng `fstat`, đặt offset ở EOF, rồi đọc từng block ngược về đầu. Trong mỗi block, quét byte từ cuối lên và đếm ký tự newline. Khi đủ ranh giới, ghi nhớ offset bắt đầu; sau đó seek tới offset đó và copy phần còn lại ra stdout theo thứ tự bình thường. Cách này cần bộ nhớ xấp xỉ một block, ngoài bộ đệm output.

Cần tính đúng newline cuối file. Nếu file kết thúc bằng `\n`, byte đó kết thúc dòng cuối chứ không tạo thêm một dòng rỗng; để lấy `n` dòng, cần tìm `n+1` newline. Nếu file không có newline cuối, cần tìm `n` newline. Nếu đã chạm đầu file trước khi đủ, in toàn bộ file. `n = 0` thì không in gì; file rỗng cũng kết thúc ngay. Dò newline theo byte hoạt động với UTF-8 vì byte newline là `0x0a`; không nên đếm độ dài chuỗi bằng số ký tự Unicode.

`read` có thể trả ít byte hơn yêu cầu, nên vòng lặp phải dùng đúng số byte thực nhận và xử lý `EINTR`/lỗi; xem [read(2)](https://man7.org/linux/man-pages/man2/read.2.html). `lseek(fd, 0, SEEK_END)` đặt offset ở cuối file, nhưng pipe/socket không seek được; xem [lseek(2)](https://man7.org/linux/man-pages/man2/lseek.2.html). Có thể dùng `pread` để đọc block tại offset đã biết mà không thay đổi offset chung của open-file description; xem [pread(2)](https://man7.org/linux/man-pages/man2/pread.2.html).

```text
if n == 0: return
end = file_size
need = n + (last_byte_is_newline ? 1 : 0)
while end > 0 and newline_count < need:
    start = max(0, end - block_size)
    block = read_at(start, end - start)
    scan block backward and count '\n'
    end = start
copy file bytes from the saved start position to EOF
```

Nếu file chỉ có vài dòng, thuật toán vẫn có thể phải đọc gần như toàn bộ file; lợi ích xuất hiện khi phần đuôi ngắn so với file và newline nằm gần cuối. Nếu input không seekable, cần cách khác, chẳng hạn giữ một vòng đệm chứa `n` dòng cuối khi đọc xuôi.

### 4. Tìm cây thư mục như `find`

Bắt đầu từ path được truyền, hoặc current directory nếu không có path. Duyệt depth-first: mở directory, đọc entries, bỏ qua `.` và `..`, in mỗi tên con, rồi đi sâu vào entry là directory. Đóng mọi directory stream sau khi duyệt để không làm cạn file descriptor. `readdir` không bảo đảm thứ tự; nếu output cần ổn định thì gom tên và sắp xếp riêng.

Không đi theo symlink tới directory theo mặc định. Nếu gọi `stat`, symlink có thể bị nhìn như target; dùng `lstat` hoặc `fstatat(..., AT_SYMLINK_NOFOLLOW)` để nhận ra link và tránh vòng lặp. Nếu chương trình hỗ trợ chế độ follow-link, cần phát hiện directory đã thăm, thường dựa trên cặp `(device, inode)`, vì symlink có thể tạo chu trình hoặc quay về ancestor. Quyết định có đi qua mount point hay không cũng nên là một tùy chọn rõ ràng.

Một traversal thực tế phải chịu được permission denied, entry biến mất giữa lúc đọc tên và lấy metadata, path quá dài, directory bị đổi trong lúc chạy và lỗi I/O ở một nhánh. Báo lỗi theo path rồi tiếp tục nhánh khác thường hữu ích hơn dừng toàn bộ lượt tìm. Dù dùng `fstatat`/`openat` để bám vào directory FD và giảm race, filesystem đang thay đổi vẫn không trở thành snapshot nhất quán.

Bốn bài tập này cũng nhắc lại ranh giới của API: directory stream trả tên; metadata đến từ `stat`; file descriptor tham chiếu trạng thái file đang mở; còn `read` lấy byte theo offset. Những lớp ấy liên hệ với nhau nhưng không phải cùng một đối tượng.

## VFS không xóa khác biệt semantics

Network filesystem, procfs và local disk đều có thể mở qua `open`, nhưng latency, locking, durability và error behavior khác nhau. API chung làm code portable hơn trong một số phạm vi, không khiến file trở thành abstraction có semantics giống hệt.

## Tóm tắt

- VFS cung cấp interface chung cho nhiều filesystem.
- Dentry/inode cache tăng tốc path lookup/metadata.
- FD là index process table, open file description giữ offset/flags.
- Directory ánh xạ tên người dùng sang đối tượng; phần mở rộng tên file chỉ là quy ước.
- `dup`/fork có thể chia sẻ offset; pread/pwrite tránh shared sequential offset.
- `lseek` đổi offset logic trong kernel, không đồng nghĩa disk seek hay I/O ngay lúc gọi.
- `read` trả số byte thực tế; `0` là EOF, còn một lần đọc ngắn hơn yêu cầu chưa chắc là lỗi.
- Cùng syscall có latency/durability khác theo filesystem.

## Tự kiểm tra

**FD 5 có cùng giá trị ở mọi process là cùng file?** Không; FD number chỉ có ý nghĩa trong bảng process.

**Hai FD sau `dup` luôn có offset độc lập?** Không; chúng thường cùng open file description.

**VFS làm NFS giống ổ cục bộ?** Không; semantics remote vẫn còn.

**`readdir` trả `NULL` thì đã đến cuối chưa?** Chưa chắc. Nó cũng dùng `NULL` khi có lỗi; kiểm tra `errno` để phân biệt.

**File kết thúc bằng newline thì `tail -n 2` cần tìm bao nhiêu newline?** Ba: newline cuối kết thúc dòng cuối, còn hai newline phía trước xác định ranh giới để lấy đủ hai dòng.

**Có thể luôn theo symlink khi tìm đệ quy không?** Không. Symlink có thể trỏ về directory đã thăm và tạo vòng lặp; mặc định không theo, hoặc ghi nhận cặp device/inode đã thấy.

## Đọc tiếp

Kernel cache file data trong page cache; buffered I/O và direct I/O có đường đi khác.
