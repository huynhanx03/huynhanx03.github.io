---
title: "Filesystem hierarchy trên Linux: /etc, /var, /usr, /proc và /sys"
category: "Operating System"
tags: ["linux", "filesystem", "fhs", "procfs"]
description: "Đọc các vùng thư mục Linux theo vai trò, phân biệt file cấu hình với filesystem ảo của kernel."
updated: 2026-10-28
translationKey: "operating-system/linux-filesystem-hierarchy"
---

Linux trình bày các filesystem đã mount thành một cây bắt đầu tại `/`. Tên thư mục chuẩn gợi ý dữ liệu nên nằm ở đâu, giúp người vận hành phân biệt cấu hình theo máy, chương trình dùng chung, dữ liệu thay đổi và trạng thái runtime. Đây là quy ước để chương trình và admin phối hợp, không phải cam kết mọi distro có layout byte-for-byte giống nhau.

## Các thư mục thường gặp

| Path | Vai trò thường gặp | Cách suy luận |
| --- | --- | --- |
| `/etc` | Cấu hình riêng của máy và service | Tìm cấu hình được admin quản lý; không mặc định mọi app đều có file ở đây. |
| `/usr` | Phần lớn chương trình, thư viện, tài liệu và dữ liệu dùng chung | Đây không phải nơi chứa home của user. Nhiều hệ thống quản lý nội dung ở đây bằng package manager và có thể mount read-only. |
| `/var` | Dữ liệu thay đổi: log, spool, cache, state của service | Tìm dữ liệu biến đổi theo thời gian; xác định service sở hữu trước khi dọn. |
| `/home`, `/root` | Home của user thường và root | Home có thể nằm trên filesystem hoặc storage mạng riêng. `/root` nằm tách để admin còn dùng được khi `/home` chưa mount. |
| `/tmp`, `/var/tmp` | File tạm | `/tmp` có thể bị dọn khi reboot hoặc theo chính sách; `/var/tmp` thường dành cho file cần sống lâu hơn, nhưng vẫn cần kiểm tra chính sách máy. |
| `/run` | PID, socket và trạng thái runtime kể từ lần boot hiện tại | Thường là tmpfs; dữ liệu ở đây được dựng lại sau reboot. `/var/run` thường là tên tương thích trỏ tới `/run`. |
| `/dev` | Device node và giao diện thiết bị | Không phải danh sách đầy đủ mọi phần cứng. |
| `/proc` | Process và một số giao diện/tham số kernel | procfs sinh nội dung từ trạng thái kernel; ghi vào một số path có thể đổi tham số. |
| `/sys` | Device model, driver, bus và một số thuộc tính kernel | sysfs phản ánh object kernel; không phải cây file dữ liệu thông thường. |
| `/boot`, `/efi` | Kernel, bootloader và/hoặc EFI System Partition | Tồn tại và được mount riêng tùy loại máy, firmware và cách cài. |
| `/media`, `/mnt` | Điểm mount removable media hoặc mount tạm do admin | Đây là điểm gắn filesystem, không phải định dạng thiết bị. |
| `/opt`, `/usr/local`, `/srv` | Phần mềm bổ sung, phần mềm admin tự cài, hoặc dữ liệu service | Ý nghĩa cụ thể phụ thuộc convention và cách triển khai của hệ thống. |

Trong `/usr`, thường gặp `bin` và `sbin` cho lệnh, `lib`/`libexec` cho thư viện và helper, `share` cho dữ liệu không phụ thuộc kiến trúc, `include` cho header phát triển, `man`/`info` cho tài liệu, và `local` cho phần admin tự cài. Đây là các vị trí theo convention, không nhất thiết là những filesystem riêng.

Filesystem Hierarchy Standard mô tả cách bố trí phổ biến; `file-hierarchy(7)` của systemd mô tả thêm cách nhìn hiện đại trên hệ dùng systemd. Một số distro dùng hợp nhất `/bin`, `/sbin`, `/lib` vào các vị trí dưới `/usr` bằng symlink. Vì vậy cần phân biệt tên path ổn định với layout vật lý cụ thể.

## procfs và sysfs không phải dữ liệu bền vững

`/proc/<pid>` cho góc nhìn về process tương ứng; các file khác như `/proc/meminfo` cho thông tin hệ thống. `/sys/devices` biểu diễn quan hệ thiết bị, còn symlink như `/sys/block` giúp tìm theo loại. Hai filesystem này được kernel dựng như giao diện đọc/ghi; chúng không đại diện cho bản lưu thông thường trên đĩa.

Một số file có side effect khi ghi. Dùng `sysctl` cho kernel parameter được hỗ trợ dưới `/proc/sys`; thuộc tính trong `/sys` cần giao diện được subsystem tài liệu hóa. Đọc hướng dẫn trước khi đổi vì một giá trị sai có thể đổi hành vi thiết bị hoặc kernel ngay lập tức.

## Package ownership

File chương trình trong `/usr` thường do package manager sở hữu. Sửa trực tiếp binary hoặc file vendor có thể bị update ghi đè, làm kiểm tra package sai, hoặc khiến máy khác biệt khó tái tạo. Cấu hình override nên đi qua cơ chế app hỗ trợ — chẳng hạn file trong `/etc` hoặc drop-in — thay vì chỉnh file được cài đặt.

## Từ path tới filesystem thật

Một path là tên được tra qua các directory entry từ `/`; nó không cho biết ổ đĩa, partition hay loại filesystem bên dưới. `findmnt -T /var/log`, `df -T /var/log` và `stat /var/log` trả lời các câu hỏi khác nhau: mount chứa path, dung lượng filesystem và metadata của đối tượng. Symlink có thể khiến tên logic khác với path vật lý; bind mount cũng có thể làm cùng filesystem xuất hiện ở nhiều vị trí.

## Tóm tắt

- Tên path gợi ý vai trò; distro có thể hợp nhất hoặc thay đổi layout vật lý.
- `/etc` thường giữ cấu hình, `/usr` phần mềm dùng chung, `/var` dữ liệu biến đổi, `/run` trạng thái một lần boot.
- `/proc` và `/sys` là giao diện kernel; một số thao tác ghi thay đổi trạng thái thật.
- `/tmp` có thể được dọn; không đặt dữ liệu cần giữ ở đó nếu chưa hiểu policy.
- `/usr` thường do package manager quản lý; dùng vị trí override được hỗ trợ.

## Tự kiểm tra

**Có thể suy ra `/var/log` nằm trên ổ vật lý riêng chỉ từ tên path?** Không. Chỉ mount table và filesystem topology mới cho biết nó nằm ở đâu.

**`/tmp` luôn giữ file sau reboot?** Không đảm bảo.

**Sửa binary trong `/usr/bin` là cách cấu hình app?** Thường không; dùng config/service override/package phù hợp.

**`/sys/devices` là bản sao dữ liệu thiết bị được lưu độc lập?** Không. Nó là góc nhìn sysfs do kernel cung cấp về device model.

## Đọc tiếp

Kết hợp hierarchy với [mount và namespace](../linux-storage-mounts/), [storage](../linux-block-storage-stack/) và [điều tra service](../linux-service-troubleshooting/) để tìm đúng cấu hình, log hoặc thiết bị.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 2, tr. 42–44: root hierarchy, `/usr`, vị trí kernel và các thư mục hệ thống.
- [Filesystem Hierarchy Standard](https://specifications.freedesktop.org/fhs/latest/) và systemd [`file-hierarchy(7)`](https://www.freedesktop.org/software/systemd/man/latest/file-hierarchy.html).
