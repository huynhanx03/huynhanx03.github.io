---
title: "/proc, /sys và giao diện kernel"
category: "Operating System"
tags: ["linux", "procfs", "sysfs", "kernel"]
description: "Đọc procfs, sysfs và sysctl như các giao diện có hợp đồng riêng, không nhầm chúng với file thường."
updated: 2026-10-30
translationKey: "operating-system/proc-sys-kernel-interfaces"
---

Linux cung cấp thông tin và một số điểm điều khiển kernel qua filesystem ảo. Tên nhìn giống file và thư mục, nhưng nội dung thường phản ánh trạng thái kernel lúc đọc; ghi vào một số đường dẫn có thể đổi cấu hình ngay. Trước khi dùng một giao diện, cần biết nó mô tả điều gì, thuộc namespace nào và liệu thay đổi có tồn tại sau reboot hay không.

## /proc cho biết process và trạng thái hệ thống

/proc là pseudo-filesystem do kernel cung cấp, thường được mount tại /proc. Mỗi thư mục /proc/PID mô tả một process đang nhìn thấy trong PID namespace hiện tại. Ví dụ:

- status tóm tắt trạng thái, UID, thread và bộ nhớ.
- cmdline chứa các đối số được truyền khi chạy chương trình; các chuỗi được ngăn bằng byte NUL chứ không nhất thiết là dấu cách.
- fd/ có một liên kết cho mỗi file descriptor đang mở.
- maps liệt kê vùng địa chỉ ảo đã ánh xạ.
- stat chứa nhiều trường gọn, phù hợp cho công cụ hơn là đọc bằng mắt.

Các đường dẫn như /proc/meminfo, /proc/stat và /proc/interrupts mô tả hệ thống rộng hơn. Một số file chỉ đọc, một số file có thể ghi để điều khiển hành vi. Không nên kết luận rằng mọi thứ dưới /proc đều là dữ liệu tĩnh hoặc cùng một loại API.

PID namespace ảnh hưởng process nào hiện ra và PID nào được hiển thị. Nếu chương trình cần nhìn đúng tập process của container, cả PID namespace lẫn cách mount /proc đều quan trọng. Chính sách mount như hidepid cũng có thể giới hạn thông tin nhìn thấy.

## /sys biểu diễn mô hình thiết bị của kernel

sysfs thường được mount tại /sys. Nó phơi bày mô hình kernel gồm thiết bị, driver, bus, module và quan hệ giữa chúng:

- /sys/devices thể hiện cây thiết bị.
- /sys/class gom các thiết bị theo chức năng, thường bằng liên kết tới /sys/devices.
- /sys/bus cho biết các bus và driver liên quan.
- /sys/module trình bày module kernel đang nạp và một số thuộc tính của chúng.

Udev là thành phần userspace phản ứng với sự kiện thiết bị và áp dụng quy tắc tên/quyền cho /dev. Sysfs thể hiện mô hình bên trong kernel; udev dùng sự kiện đó để tạo quy ước mà ứng dụng và người quản trị thường dùng. Hai thứ phối hợp nhưng không phải cùng một filesystem hay dịch vụ.

Một số thuộc tính sysfs cho phép ghi, nhưng việc ghi có thể đổi trạng thái thiết bị hoặc driver. Chỉ dùng thuộc tính có tài liệu và ABI rõ; một file có thể ghi được không có nghĩa giao diện đó ổn định giữa các kernel.

## /proc/sys và sysctl điều chỉnh tham số kernel

/proc/sys/ chứa một số tham số có thể đọc hoặc thay đổi lúc chạy. Lệnh sysctl cung cấp cách đọc và ghi nhiều tham số theo tên dễ nhớ:

    sysctl net.ipv4.ip_forward

Ghi giá trị bằng sysctl thường đổi trạng thái runtime ngay. Việc đó không tự lưu cấu hình qua reboot. Trên nhiều bản phân phối, cấu hình bền vững nằm trong /etc/sysctl.conf hoặc các file /etc/sysctl.d/*.conf, rồi được nạp bởi cơ chế khởi động.

Không phải mọi tham số sysctl đều có cùng phạm vi. Một số thuộc network namespace, một số tác động toàn hệ thống; một số kernel interface không thể thay đổi tùy ý trong container. Hãy tìm tài liệu cho đúng tên tham số và kiểm tra namespace/phạm vi trước khi chỉnh.

Tách rõ ba việc:

1. Đọc giá trị hiện tại.
2. Thay đổi runtime để thử.
3. Ghi cấu hình để nạp lại khi boot.

Nếu đang điều tra, ghi lại giá trị cũ và nơi đã sửa để có thể hoàn nguyên. Tránh chạy sysctl --system chỉ để xem cấu hình, vì lệnh này nạp các giá trị cấu hình vào kernel.

## Cách kiểm tra giao diện trước khi dựa vào nó

Đầu tiên xem /proc và /sys có đang được mount đúng loại hay không:

    findmnt --target /proc
    findmnt --target /sys

Tiếp theo, đọc tài liệu man page và tài liệu ABI của kernel cho đúng đường dẫn. Với sysfs, ưu tiên các thuộc tính được ghi trong Documentation/ABI; với sysctl, xem tài liệu theo nhóm trong tài liệu admin-guide của kernel. Nếu cần biết góc nhìn namespace của process:

    readlink /proc/PID/ns/pid
    readlink /proc/PID/ns/net

Đường dẫn namespace có inode khác nhau khi process thuộc namespace khác nhau. Cùng một pathname không đảm bảo cùng phạm vi hay cùng giá trị.

Một quy trình an toàn là đọc giá trị, xác nhận phạm vi, tìm tài liệu, thử một thay đổi có thể hoàn tác, rồi mới quyết định có đưa nó vào cấu hình bền vững hay không.

## Tự kiểm tra

**/proc/PID/cmdline luôn là chuỗi có dấu cách như trong terminal?** Không. Các đối số được ngăn bằng byte NUL và thường cần công cụ chuyển đổi để đọc dễ.

**Sysfs và udev là cùng một thành phần?** Không. Sysfs biểu diễn mô hình kernel; udev xử lý sự kiện thiết bị ở userspace.

**sysctl thay đổi runtime có tự tồn tại sau reboot?** Không, trừ khi giá trị được lưu trong cấu hình bền vững.

**Có thể ghi một thuộc tính sysfs chỉ vì quyền file cho phép?** Không. Cần biết hợp đồng, phạm vi và tác động của thuộc tính đó.

+**Bài suy luận:** Bạn đổi một giá trị bằng sysctl trong terminal, rồi reboot và thấy giá trị cũ quay lại. Vì sao? Muốn biết process đang nhìn thấy trạng thái nào của kernel, mô hình thiết bị hay device node thì nên kiểm tra giao diện nào?

**Lời giải:** sysctl thường đổi giá trị runtime; muốn giữ qua boot cần cấu hình bền vững được hệ thống áp dụng lúc khởi động, chẳng hạn file trong sysctl.d. /proc cung cấp trạng thái process và kernel, /sys phơi bày mô hình thiết bị/kernel, còn /dev chứa device node mà chương trình mở. Đây là ba giao diện khác nhau, không thể thay thế nhau.

## Đọc tiếp

- [Thiết bị Linux và udev](../linux-devices-udev/) nối sự kiện phần cứng với tên và quyền trong /dev.
- [Giao diện process và signal trên Linux](../linux-proc-signals-jobs/) dùng procfs để quan sát process.
- [Namespace và cgroup](../container-namespaces-cgroups/) phân biệt cách nhìn tài nguyên với việc giới hạn mức sử dụng.

## Nguồn tham khảo

- [proc(5)](https://man7.org/linux/man-pages/man5/proc.5.html) và [proc_sys(5)](https://www.man7.org/linux/man-pages/man5/proc_sys.5.html), nội dung procfs và tham số /proc/sys.
- [sysfs(5)](https://man7.org/linux/man-pages/man5/sysfs.5.html), cấu trúc sysfs và thuộc tính có thể ghi.
- [Linux kernel: The /proc Filesystem](https://docs.kernel.org/filesystems/proc.html), giao diện procfs.
- [Linux kernel: ABI documentation](https://docs.kernel.org/admin-guide/abi.html), phạm vi và mức ổn định của giao diện kernel.
- [sysctl.d(5)](https://man7.org/linux/man-pages/man5/sysctl.d.5.html), nơi lưu cấu hình sysctl trên nhiều hệ thống systemd.
