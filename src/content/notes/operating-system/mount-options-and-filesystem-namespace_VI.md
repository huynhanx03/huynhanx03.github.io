---
title: "Mount, mount namespace và ranh giới filesystem"
category: "Operating System"
tags: ["operating-system", "filesystem", "mount", "namespace"]
description: "Phân biệt mount với bản sao dữ liệu, hiểu propagation và dùng tùy chọn mount đúng phạm vi."
updated: 2026-10-30
translationKey: "operating-system/mount-options-and-filesystem-namespace"
---

Linux không bắt mỗi filesystem xuất hiện như một ổ riêng có chữ cái. Kernel gắn một filesystem hoặc một cây thư mục vào một đường dẫn trong cây mount. Từ góc nhìn chương trình, nhiều filesystem vì vậy nằm dưới cùng một cây tên bắt đầu từ root.

Điều này tạo ra một câu hỏi quan trọng khi dùng container hoặc bind mount: process đang nhìn thấy **cây mount nào**, và các đường dẫn ấy có trỏ tới cùng dữ liệu hay không?

## Mount namespace là một view, không phải bản sao dữ liệu

Mount namespace xác định tập mount mà process nhìn thấy. Khi tạo namespace mới, kernel khởi tạo nó từ cây mount đang có; sau đó các mount hoặc unmount mới có thể được giới hạn trong namespace ấy, tùy quan hệ propagation. Nhiều process có thể cùng ở một namespace.

Namespace mới không tự sao chép file, phân vùng hay filesystem. Hai namespace có thể có cây mount khác nhau nhưng vẫn trỏ tới cùng một file và cùng dữ liệu. Nếu một process ghi được vào file đó, thay đổi có thể được nhìn thấy từ namespace khác cũng đang truy cập cùng đối tượng.

Vì vậy mount namespace giúp tách **cách nhìn đường dẫn**, nhưng tự nó không tạo bản sao độc lập, không cấp quyền an toàn cho file và không thay thế user namespace, quyền Unix, capabilities hay LSM.

## Bind mount tạo thêm một đường dẫn tới cùng đối tượng

Bind mount gắn một file hoặc thư mục đã tồn tại vào vị trí khác. Nó không copy dữ liệu. Nếu cả hai đường dẫn cho phép ghi, sửa file qua đường này sẽ thấy qua đường còn lại.

Bind thông thường gắn đúng mount được chỉ định. Recursive bind, thường viết là rbind, còn đưa các mount con bên dưới thư mục nguồn sang cây đích. Điều này hữu ích khi container cần nhìn thấy một cây dữ liệu hoàn chỉnh, nhưng cũng có thể vô tình đưa mount nhạy cảm của host vào container.

Một bind mount chỉ-read-only có thể chặn ghi qua **đường dẫn đích** mà vẫn để mount nguồn có thể ghi. Đây là thuộc tính của mount view; nó không biến mọi đường dẫn tới filesystem thành read-only. Nếu cần cô lập, hãy kiểm tra tất cả đường dẫn và mount con có thể truy cập.

## Propagation quyết định sự kiện mount có lan truyền không

Hai mount có thể cùng xuất phát từ một cây mount nhưng khác quy tắc truyền sự kiện mount/unmount. Quy tắc thường gặp:

| Kiểu | Sự kiện mount/unmount |
| --- | --- |
| **shared** | Truyền sang các mount cùng peer group theo cả hai chiều. |
| **slave** | Nhận sự kiện từ mount master; sự kiện tại slave không truyền ngược về master. |
| **private** | Không truyền sự kiện vào hoặc ra. |
| **unbindable** | Giống private, đồng thời không thể dùng làm nguồn bind mount. |

Đây là cách ghi nhớ hướng truyền, không phải bốn loại filesystem. Một mount slave có thể thuộc một peer group riêng; khi đó nó nhận sự kiện từ master nhưng vẫn chia sẻ sự kiện với các peer của chính nó.

Không nên đoán trạng thái propagation từ việc “đã tạo container”. Hành vi mặc định phụ thuộc cách namespace được tạo và cấu hình hệ thống. Một số công cụ tạo mount namespace rồi chuyển cây sang private để tách sự kiện; ứng dụng gọi trực tiếp system call có thể chọn chính sách khác. Hãy kiểm tra thực tế.

## Tùy chọn bảo vệ áp dụng ở mount

Các tùy chọn này thu hẹp cách process dùng mount hiện tại. Chúng không thay cho quyền truy cập và chính sách bảo mật ở các lớp khác.

| Tùy chọn | Tác dụng chính | Giới hạn cần nhớ |
| --- | --- | --- |
| **ro** | Chặn ghi qua mount này. | Một bind mount read-only không làm các mount khác của cùng filesystem thành read-only; quản trị viên có thể thay đổi cấu hình mount nếu có đủ quyền. |
| **nodev** | Không diễn giải file thiết bị đặc biệt trên mount như device node có thể mở để truy cập thiết bị. | Không thay thế quyền file, device cgroup hay policy khác. |
| **nosuid** | Bỏ hiệu lực set-user-ID/set-group-ID trên mount; Linux cũng hạn chế file capabilities theo cờ mount này. | Không loại bỏ mọi cách một chương trình có thể nhận quyền cao. |
| **noexec** | Không cho thực thi trực tiếp file như executable từ mount. | Không chặn mọi cách dùng interpreter để đọc nội dung file; đây không phải sandbox mã độc. |

Một số thuộc tính như nosuid, nodev và noexec gắn với mount point trong lớp VFS, không nhất thiết là cờ chung cho toàn bộ filesystem. Read-only có thêm tương tác giữa thuộc tính mount và filesystem; vì thế cần xem cả VFS options lẫn filesystem options khi điều tra.

## fstab mô tả mount bền vững

/etc/fstab ghi nguồn, điểm gắn, loại filesystem và tùy chọn dùng khi hệ thống cấu hình mount. UUID hoặc LABEL thường ổn định hơn tên như /dev/sdb1, vì thứ tự phát hiện thiết bị có thể đổi.

Tùy chọn như _netdev giúp hệ thống nhận ra mount phụ thuộc mạng; nofail có thể cho phép boot tiếp nếu thiết bị không có. Chỉ dùng chúng khi hệ thống thực sự có thể hoạt động thiếu mount đó. Nếu ứng dụng ghi dữ liệu vào thư mục mount khi ổ chưa gắn, nó có thể vô tình ghi vào thư mục nằm trên filesystem gốc.

Trước khi sửa cấu hình, kiểm tra trạng thái hiện tại, xác nhận đúng thiết bị và thử trong môi trường phù hợp. Một dòng fstab sai có thể làm mount thất bại hoặc khiến boot chờ thiết bị.

## Điều tra mount đang hoạt động

Để xem nguồn, filesystem và các tùy chọn thực tế, dùng:

    findmnt -o TARGET,SOURCE,FSTYPE,VFS-OPTIONS,FS-OPTIONS,PROPAGATION

Trong /proc/self/mountinfo, các nhãn shared, master và propagate_from giúp xác định quan hệ propagation. Kết quả này có ích khi một mount từ host bất ngờ xuất hiện trong container hoặc một thiết bị tháo lắp không hiện ra ở nơi mong đợi.

Một ca chẩn đoán ngắn:

1. Container thấy /app/data nhưng ứng dụng báo không ghi được.
2. Dùng findmnt để xác nhận nguồn của đường dẫn và xem VFS options; ro có thể giải thích lỗi ghi.
3. Nếu container lại thấy file mới được mount ở host, kiểm tra propagation của mount cha.
4. Nếu nội dung sửa từ host cũng đổi trong container, đó là cùng dữ liệu qua bind mount, không phải bản sao bị đồng bộ sai.

## Tự kiểm tra

**Tạo mount namespace mới có copy toàn bộ file không?** Không. Nó tạo một view mount riêng khởi đầu từ cây mount hiện có; dữ liệu vẫn có thể được chia sẻ.

**Bind mount có tạo bản dữ liệu độc lập không?** Không. Nó tạo thêm một đường dẫn tới cùng đối tượng.

**Mount /data với ro có làm mọi đường dẫn khác tới cùng filesystem thành read-only không?** Không nhất thiết. ro có thể chỉ áp dụng cho mount view đó.

**noexec có nghĩa process không thể đọc hoặc diễn giải script ở đó không?** Không. Nó chặn thực thi trực tiếp từ mount, không phải mọi cách tiêu thụ nội dung file.

## Đọc tiếp

- [VFS, pathname và open file](../vfs-path-resolution-and-open-file/) theo đường đi từ tên file đến đối tượng và file descriptor.
- [Filesystem hierarchy trên Linux](../linux-filesystem-hierarchy/) giải thích các thư mục hệ thống và mount point thường gặp.
- [Vòng đời container và các lớp cô lập](../container-lifecycle-and-security/) đặt mount namespace cạnh user, PID và network namespace.

## Nguồn tham khảo

- [mount_namespaces(7)](https://man7.org/linux/man-pages/man7/mount_namespaces.7.html), phạm vi namespace, bind mount và propagation.
- [mount(8)](https://man7.org/linux/man-pages/man8/mount.8.html), tùy chọn VFS, filesystem options và read-only bind mount.
- [mount(2)](https://man7.org/linux/man-pages/man2/mount.2.html) và [mount_setattr(2)](https://man7.org/linux/man-pages/man2/mount_setattr.2.html), hành vi mount ở kernel.
- [findmnt(8)](https://man7.org/linux/man-pages/man8/findmnt.8.html), cách đọc trạng thái mount đang hoạt động.
- [fstab(5)](https://man7.org/linux/man-pages/man5/fstab.5.html), cấu hình mount khi khởi động.
