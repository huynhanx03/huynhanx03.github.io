---
title: "Mount namespace và đường dẫn trong Linux"
category: "Operating System"
tags: ["linux", "filesystem", "mount namespace", "path"]
description: "Hiểu namespace tạo góc nhìn mount riêng ra sao, cách mount propagation truyền sự kiện và cách lần theo filesystem mà process thật sự nhìn thấy."
updated: 2026-10-30
translationKey: "operating-system/filesystem-mount-namespace"
---

Linux phân giải đường dẫn trên một cây mount. **Mount namespace** cho phép một nhóm process nhìn thấy một cấu trúc mount riêng: cùng pathname như `/data` có thể trỏ tới nội dung khác tùy process. Namespace không copy filesystem, và tạo namespace mới không tự tạo một bản sao độc lập của dữ liệu.

Phân biệt ba lớp sẽ giúp tránh nhầm: filesystem chứa dữ liệu; mount gắn filesystem hoặc cây con vào một điểm trong cây pathname; namespace xác định những mount nào process có thể nhìn thấy. Một mount có thể che nội dung đã nằm ở mount point trong góc nhìn đó, nhưng không xóa nội dung bị che trên thiết bị.

## Process nhận mount namespace nào?

Mỗi process thuộc về một mount namespace. Nhiều process có thể cùng tham chiếu một namespace; `fork` thường kế thừa namespace của parent, còn `unshare` hoặc `clone` có thể tạo ranh giới mới nếu caller đủ quyền. Điều này không đồng nghĩa mỗi process có cây mount duy nhất của riêng nó.

Ví dụ, shell host nhìn `/app` là thư mục trên filesystem host. Một process trong namespace khác có thể thấy một filesystem riêng được mount vào đúng `/app`. Tên đường dẫn giống nhau, nhưng kernel phân giải tên qua mount tree mà process đó đang dùng. Root directory và current working directory của process cũng ảnh hưởng điểm bắt đầu phân giải đường dẫn tương đối.

## Bind mount: cùng dữ liệu, thêm một lối vào

Bind mount làm một file hoặc cây thư mục hiện ra ở vị trí khác mà không copy dữ liệu. Container runtime thường dùng cách này để cung cấp thư mục host cho container. Vì hai đường dẫn có thể truy cập cùng nội dung, mount một thư mục host ở chế độ ghi cho workload không tin cậy có thể cho phép workload sửa dữ liệu host trong phạm vi quyền hiệu lực.

Bind mount cũng không tự bảo đảm cây con được cô lập khỏi các mount lồng bên trong. Cờ recursive quyết định có đưa các mount con hiện hữu theo hay không; cấu hình lại propagation quyết định mount mới có truyền qua ranh giới namespace không. Kiểm tra toàn bộ cây mount thay vì chỉ nhìn dòng mount ở đích.

## Mount propagation: truyền sự kiện mount, không truyền file write

Propagation mô tả cách **thay đổi cấu trúc mount** được thông báo giữa các mount. Nó không quyết định nội dung file có được chia sẻ hay dữ liệu ghi có được sao chép. Nếu hai namespace tham chiếu cùng filesystem hoặc bind mount, chúng có thể thấy thay đổi file theo cách khác với quy tắc propagation.

- `shared`: mount mới trong một peer group có thể lan sang các mount shared cùng nhóm.
- `slave`: nhận sự kiện từ master nhưng không gửi sự kiện ngược về master.
- `private`: không gửi và không nhận sự kiện propagation.
- `unbindable`: giống private về truyền sự kiện và không thể dùng làm nguồn bind mount.

`rprivate`, `rshared` và `rslave` áp dụng quy tắc theo cây con đệ quy. Một số runtime thay đổi propagation trước khi dựng container; đừng suy ra cấu hình chỉ từ tên công cụ. Dùng `findmnt` để kiểm tra trạng thái thực tế.

## Unmount, mount point bận và dữ liệu bị che

Unmount có thể báo bận khi một process vẫn có current directory, file đang mở, root directory hoặc mount lồng sử dụng cây mount. Tìm process liên quan bằng `fuser` hoặc `lsof` nếu có, rồi kiểm tra namespace của nó; process trong namespace khác cũng có thể giữ tham chiếu.

Lazy unmount tách mount khỏi cây nhìn thấy ngay, nhưng kernel giữ tài nguyên đến khi tham chiếu cuối cùng biến mất. Nó không phải bằng chứng rằng dữ liệu đã giải phóng hoặc process giữ mount đã dừng. Nếu mount một filesystem lên thư mục đang chứa file, file cũ chỉ bị che trong namespace; sau unmount nó có thể lại hiện ra.

## Quan sát đúng góc nhìn của process

`findmnt` trong shell host chỉ cho thấy mount tree mà shell hiện tại nhìn thấy. Để điều tra process cụ thể, kiểm tra `/proc/PID/mountinfo`, namespace link của nó và, khi phù hợp, chạy công cụ trong mount namespace đó.

    findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS,PROPAGATION
    cat /proc/PID/mountinfo
    readlink /proc/PID/ns/mnt
    nsenter -t PID -m -- findmnt

Các lệnh cuối cần quyền đọc thông tin process hoặc quyền gia nhập namespace tương ứng. Trước khi chạy thao tác thay đổi mount, xác nhận đúng PID và đúng namespace; một lệnh `mount` trong host shell không nhất thiết sửa cây mount của container.

## Tự kiểm tra

**Tạo mount namespace có copy dữ liệu sang nơi khác không?** Không. Nó tạo góc nhìn mount tách biệt; filesystem và mount có thể vẫn dùng chung underlying object.

**Bind mount có luôn tạo bản sao riêng?** Không. Nó đưa cùng file hoặc cây thư mục vào vị trí khác.

**Propagation `shared` có nghĩa mọi lần ghi file được nhân bản qua namespace?** Không. Nó nói về sự kiện thay đổi mount, không phải đồng bộ nội dung file.

**Lazy unmount có lập tức đóng mọi file đang mở?** Không. Nó tách mount khỏi cây nhìn thấy; tham chiếu còn sống vẫn được kernel giữ.

**Bài suy luận:** Host bind-mount thư mục `/srv/app` vào `/data` trong container. Container ghi `/data/report.txt`, rồi mount thêm tmpfs lên `/data/cache`. Với propagation là `private`, host có thấy file report mới không, và có thấy mount tmpfs mới không?

**Lời giải:** Nếu bind mount đang cho phép ghi và không có lớp filesystem khác che đường dẫn, host thấy `report.txt` vì hai đường dẫn truy cập cùng dữ liệu underlying. Host không nhận sự kiện mount tmpfs mới vì propagation `private` không gửi sự kiện sang namespace khác. Chia sẻ file data và truyền thay đổi mount là hai cơ chế riêng.

## Đọc tiếp

- [Mount option, namespace và ranh giới hệ thống tệp](../mount-options-and-filesystem-namespace/) đi sâu vào tùy chọn mount, `nodev`, `nosuid`, `noexec` và propagation.
- [Vòng đời container và các lớp cô lập](../container-lifecycle-and-security/) đặt mount namespace cạnh user, PID, network namespace và cgroup.
- [Đường dẫn, VFS và file đang mở](../vfs-path-resolution-and-open-file/) giải thích cách kernel đi từ pathname tới đối tượng file.

## Tài liệu tham khảo

- [mount_namespaces(7)](https://man7.org/linux/man-pages/man7/mount_namespaces.7.html), mount tree, namespace và propagation.
- [proc_pid_mountinfo(5)](https://man7.org/linux/man-pages/man5/proc_pid_mountinfo.5.html), định dạng mountinfo của từng process.
- [findmnt(8)](https://man7.org/linux/man-pages/man8/findmnt.8.html) và [unshare(1)](https://man7.org/linux/man-pages/man1/unshare.1.html), kiểm tra mount tree và tạo namespace.
