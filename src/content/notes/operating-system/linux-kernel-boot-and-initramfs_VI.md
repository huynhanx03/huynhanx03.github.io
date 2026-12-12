---
title: "Kernel, bootloader và initramfs: Linux bắt đầu chạy ra sao?"
category: "Operating System"
tags: ["linux", "kernel", "boot", "initramfs"]
description: "Lần theo đường đi từ firmware đến kernel và root filesystem, đồng thời biết chỗ kiểm tra khi máy không khởi động."
updated: 2026-10-29
translationKey: "operating-system/linux-kernel-boot-and-initramfs"
---

Khi bật máy, Linux chưa thể lập tức chạy ứng dụng. Firmware phải tìm thiết bị khởi động; bootloader nạp kernel; nhiều hệ thống dùng một môi trường tạm để tìm và gắn root filesystem thật. Mỗi chặng có trách nhiệm riêng, nên lỗi khởi động thường được khoanh vùng theo thứ tự này.

## Từ firmware đến bootloader

Trên máy UEFI, firmware khởi tạo phần cứng rồi dùng Boot Manager để chọn một ứng dụng UEFI theo cấu hình boot. EFI System Partition thường chứa các chương trình `.efi`; GRUB có thể đưa ra menu để chọn kernel và tham số dòng lệnh.

UEFI entry, Secure Boot và chuỗi kiểm tra chữ ký được giải thích riêng trong [bài về UEFI Boot Manager và Secure Boot](/vi/notes/operating-system/linux-boot-process/).

Bootloader không phải Linux kernel. Nó chọn và nạp kernel cùng initramfs vào bộ nhớ, rồi chuyển quyền điều khiển. Tham số kernel như `root=`, `ro` hoặc `quiet` ảnh hưởng giai đoạn kernel khởi động.

## Kernel và initramfs

Kernel khởi tạo bộ nhớ, bộ lập lịch, driver thiết yếu và các subsystem. Theo thứ tự khái quát, kernel nhận diện CPU và memory, đưa bus lên, dò thiết bị rồi khởi tạo thêm subsystem trước khi mount root và bắt đầu user space. Thứ tự phụ thuộc giữa các thành phần mới là điểm quan trọng: driver thiết bị lưu trữ có thể cần bus hoặc subsystem khác sẵn sàng trước. Root filesystem thật có thể nằm trên NVMe cần driver, trong volume mã hóa, LVM hoặc thiết bị mạng; kernel chưa thể đọc nơi chứa chính hệ thống nếu thiếu các thành phần đó.

Initramfs là root filesystem nhỏ được nạp cùng kernel. Một chương trình khởi tạo trong đó có thể nạp module, mở khóa ổ mã hóa, ghép RAID/LVM, rồi tìm và mount root thật. Sau đó nó bàn giao cho hệ thống thật; cách chuyển root phụ thuộc kernel, rootfs và công cụ của distro. Initramfs không phải filesystem gốc lâu dài.

## Initrd, initramfs và lần bàn giao root

Tên `initrd.img` không đủ để biết định dạng ảnh. **Initrd kiểu cũ** là ảnh filesystem dạng đĩa, được kernel đưa ra như RAM disk dạng block device. **Initramfs hiện đại** thường là archive cpio được kernel giải nén vào rootfs ban đầu trong RAM. Kernel có thể nhận ra archive cpio dù cấu hình boot và tên file vẫn gọi nó là `initrd`; hãy kiểm tra nội dung hoặc dùng công cụ của distro thay vì suy luận từ tên. Công cụ tạo ảnh có thể là `mkinitramfs`, `dracut` hoặc công cụ riêng của bản phân phối.

Initramfs chỉ là trạm trung gian: `/init` tìm và chuẩn bị root đã cài, thường mount nó ở một đường dẫn tạm như `/sysroot`, rồi bàn giao PID 1 cho init của hệ thống thật.

```text
kernel giải nén initramfs → /init nạp driver/mở khóa/ghép volume
                         → mount root thật → chuyển root → exec init thật
```

Sách dùng từ “pivot” cho ý tưởng chuyển từ root tạm sang root thật. Lệnh cụ thể phụ thuộc phiên bản kernel và cách bố trí rootfs. Kernel 7.0 trở lên dùng `nullfs` làm root bất biến của cây mount, cho phép `pivot_root(2)` chuyển khỏi initramfs; tài liệu kernel hiện hành xem đây là đường ưu tiên. Nhiều hệ thống cũ dùng `switch_root`: helper này chuyển các mount cần giữ như `/proc`, `/dev`, `/sys`, `/run`, xóa đệ quy nội dung root tạm, đặt root thật làm `/` rồi exec init mới. Xóa root tạm giúp thu hồi bộ nhớ. `switch_root` có thể xóa mọi file dưới root hiện tại, nên chỉ dùng trong quy trình early userspace phù hợp, không chạy như lệnh dọn dẹp tùy ý trên hệ thống đang hoạt động. Một số trang man cũ còn ghi rootfs không thể `pivot_root`; khi đọc, đối chiếu phiên bản tài liệu với thay đổi `nullfs` của kernel 7.0.

## PID 1 và userspace

Khi initramfs có `/init`, kernel đã chạy nó với PID 1 trước khi root thật sẵn sàng. Chương trình này chuẩn bị root rồi chuyển quyền điều khiển sang init của hệ thống bằng `exec`, vẫn giữ PID 1. Nếu không có `/init` trong initramfs, kernel có thể mount root rồi chạy init trực tiếp. Trên nhiều bản phân phối, init cuối cùng là systemd, dựng dịch vụ và target để người dùng đăng nhập. Xem [tài liệu initramfs của kernel](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html).

## Khoanh vùng lỗi khởi động

Nếu không thấy đĩa trong firmware, hãy kiểm tra phần cứng và thứ tự boot. Nếu thấy GRUB nhưng không thấy kernel phù hợp, kiểm tra cấu hình boot và phân vùng EFI. Nếu kernel panic khi tìm root, tập trung vào `root=`, driver lưu trữ, initramfs, UUID, mã hóa và cấu hình LVM/RAID. Nếu đã tới emergency mode, kernel đã chạy; lỗi thường nằm ở mount, filesystem hoặc dịch vụ userspace.

Các công cụ thường hữu ích sau khi vào được hệ thống gồm `journalctl -b`, `dmesg`, `lsblk -f`, `blkid`, `findmnt` và `systemctl --failed`. Từ một bản live USB, có thể kiểm tra filesystem và cấu hình trên đĩa mà không cần boot vào hệ thống đó.

### Đọc log như bằng chứng về từng chặng

`journalctl -k -b` lọc thông điệp kernel của lần boot hiện tại; `journalctl -b` cho xem các thông điệp còn được journal giữ lại trong lần boot đó, gồm cả thông điệp dịch vụ. Có thể dùng `journalctl -k -b -1` hoặc `journalctl -b -1` để xem lần boot trước nếu journal còn lưu dữ liệu của lần ấy. `-k` chỉ lọc log kernel, còn `dmesg` đọc kernel ring buffer; chúng không thay thế log của dịch vụ. Nếu máy không dùng journald, distro có thể ghi log kernel vào file như `/var/log/kern.log`. [Tài liệu `journalctl`](https://www.freedesktop.org/software/systemd/man/255/journalctl.html) định nghĩa bộ lọc theo boot và kernel; [tài liệu `systemd-journald`](https://www.freedesktop.org/software/systemd/man/261/systemd-journald.html) giải thích journal volatile nằm dưới `/run` và mất khi reboot, còn journal persistent có thể được giữ qua các lần khởi động cho tới khi bị xoay vòng hoặc dọn theo chính sách lưu trữ.

Tên dòng log thay đổi theo kernel, distro và phiên bản. Trong ví dụ của sách, `Freeing unused kernel memory` là thông điệp kernel đang dọn phần bộ nhớ không còn cần; nó chưa cho biết root thật đã mount. `Run /init as init process` cho biết kernel bắt đầu chạy chương trình init đầu tiên trong user space. Nếu bootloader đã nạp initramfs có `/init`, chương trình này có thể là init tạm trong RAM chứ chưa phải init của root đã cài. Một dòng như `systemd[1]: ... running in system mode` cho biết systemd đang ghi log với PID 1 trong môi trường đó; nếu initramfs cũng dùng systemd, dòng ấy chưa tự chứng minh hệ thống đã chuyển sang root thật hay đã sẵn sàng đăng nhập. Hãy ghép dấu mốc với thông điệp tìm/mount root và chuyển root, rồi mới kết luận chặng nào đã hoàn tất.

**Tình huống:** journal có `Run /init as init process`, sau đó máy dừng vì không tìm thấy root. Đã có bằng chứng nào và còn thiếu gì? Kernel đã chạy được init đầu tiên trong user space, thường là `/init` của initramfs trong cấu hình này; log chưa chứng minh root thật đã tìm thấy, mount hay được bàn giao. Bước kế tiếp là đọc `/proc/cmdline`, kiểm tra thiết bị có xuất hiện không và xem initramfs có driver/công cụ cần thiết không.

## Hai chữ root nhưng hai nhiệm vụ khác nhau

Giả sử máy UEFI có ba partition: p1 chứa ESP, p2 chứa filesystem `/boot`, p3 là PV của VG `system`, cấp LV `root` có ext4. Trong Linux đang chạy, p2 mount tại `/boot`, còn LV mount tại `/`. Ký hiệu `BOOT_UUID`, `ROOT_UUID`, `K` dưới đây là placeholder để theo dõi, không phải cấu hình chạy trực tiếp:

```text
GRUB: search --fs-uuid --set=root BOOT_UUID
GRUB: linux /vmlinuz-K root=UUID=ROOT_UUID ro
GRUB: initrd /initramfs-K.img
```

`search` đặt biến `root` của **GRUB** thành filesystem p2 để GRUB đọc hai file ảnh. Trong cách bố trí `/boot` riêng này, kernel xuất hiện là `/vmlinuz-K` đối với GRUB, nhưng là `/boot/vmlinuz-K` trong Linux đã mount p2. Nếu `/boot` nằm chung filesystem root, đường dẫn trong menu thường khác. Đừng sửa bằng cách thêm hoặc bỏ `/boot` mà chưa xác định filesystem nào GRUB đang đọc.

`root=UUID=ROOT_UUID` nằm trong command line trao cho Linux và early userspace; nó chỉ filesystem trên LV cần trở thành `/` thật. Hai UUID có thể khác nhau mà hoàn toàn đúng. GRUB có thể đọc p2 và nạp kernel thành công trong khi Linux vẫn không tìm được LV. Tương tự, `insmod` trong menu nạp module **GRUB**, không nạp module `.ko` của Linux. [GNU GRUB search](https://www.gnu.org/software/grub/manual/grub/html_node/search.html) mô tả tìm filesystem và gán biến này.

Trong dòng `linux`, `ro` yêu cầu khởi động với root filesystem ở chế độ chỉ đọc; `rw` yêu cầu chế độ đọc-ghi. Khi root nằm sau LUKS/LVM, early userspace có thể là nơi tìm thiết bị, chạy checker nếu cấu hình cần rồi mount/chuyển root. Vì thế `ro` không chứng minh mọi lần boot đều đã chạy một lượt `fsck`: systemd chỉ kiểm tra theo cấu hình và điều kiện của filesystem, còn root có thể đã được kiểm tra trong initramfs. `/proc/cmdline` cho biết tham số của lần boot đang chạy, hữu ích hơn việc chỉ nhìn file cấu hình đã sửa. Tham số có thể được xử lý bởi kernel, initramfs hoặc init; hãy kiểm tra đúng tài liệu cho tham số đang điều tra. [Tài liệu kernel về tham số dòng lệnh](https://docs.kernel.org/admin-guide/kernel-parameters.html) mô tả `root=`, `ro` và `rw`; [systemd-fsck](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html) nêu điều kiện kiểm tra filesystem.

Một token lạ chưa chắc bị bỏ qua. Theo quy tắc kernel, một số tham số không nhận diện và không có dấu chấm có thể được chuyển cho init: dạng `key=value` thành biến môi trường, dạng không có `=` thành đối số. Nếu `/init` trong initramfs đang chạy trước init cuối, chương trình đó có thể nhận hoặc xử lý tham số trước. Vì vậy, khi một flag dường như “không có tác dụng”, cần xác định thành phần nào nhận nó và kiểm tra log/command line thật, thay vì chỉ đổi tên hoặc thêm tùy chọn đoán mò.

Ví dụ `-s` trong sách là đối số để chương trình `init` chọn chế độ single-user; kernel không tự chuyển sang một trạng thái chung tên “single-user”. systemd có tham số riêng mà chính systemd đọc từ command line: `systemd.unit=rescue.target` chọn unit khởi động của hệ thống đã cài, còn `rd.systemd.unit=rescue.target` áp dụng cho systemd đang chạy trong initramfs. `single` và `1` là shortcut tới rescue target trong systemd hiện nay. Chọn target chỉ có tác dụng khi systemd tương ứng đã chạy; nó không thể sửa việc kernel chưa thấy disk hoặc chưa mount được root. Xem [bài về rescue và emergency target](/vi/notes/operating-system/linux-boot-targets-rescue-emergency/) để phân biệt hai môi trường. [Tham số command line của systemd 262](https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html) giải thích phạm vi `systemd.unit=`/`rd.systemd.unit=`; [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html) mô tả rescue target.

ESP là nơi firmware tìm chương trình `.efi`, chẳng hạn shim hoặc GRUB; nó không buộc là filesystem chứa Linux `/`. ESP, filesystem `/boot` và root filesystem có thể nằm trên ba phân vùng khác nhau. Partition scheme, firmware boot entry và vị trí `/boot` là các cấu hình liên quan nhưng không đồng nhất.

## Theo dõi từ kernel image tới init của hệ thống

Với layout trên và một initramfs có đủ công cụ LVM, đường đi dự kiến như sau:

| Chặng | State đã có | Phần còn phải làm |
| --- | --- | --- |
| GRUB đọc file | Kernel image, initramfs và command line đã ở RAM | Chuyển điều khiển cho kernel |
| Kernel chạy | Khởi tạo CPU, memory và driver có sẵn; giải nén initramfs | Chạy `/init` trong môi trường tạm |
| Early userspace chạy | `/init` là PID 1, có thể đọc module/công cụ từ RAM | Phát hiện storage, đọc metadata LVM và tạo mapping LV |
| Root thật sẵn sàng | Block device LV có ext4 với UUID cần tìm | Mount nó tại path tạm, ví dụ `/sysroot` |
| Chuyển root | Môi trường tạm đã chuẩn bị root thật | Chuyển cây root và exec init của hệ thống, vẫn PID 1 |
| Init hệ thống chạy | Có cấu hình, thư viện, unit trên root thật | Dựng các mount/service còn lại và phiên login |

Đây là thứ tự phụ thuộc, không phải timeline có độ dài cố định. Một driver cần bus/subsystem sẵn sàng trước; LVM cần PV được nhìn thấy trước khi có mapping; mount cần filesystem driver. Với storage mã hóa, phải thêm bước mở khóa ở vị trí đúng trong stack. Ví dụ LVM trên LUKS cần mở lớp mã hóa trước khi đọc PV bên trong, khác với LUKS nằm trong một LV đã được activate.

Initramfs giải quyết vòng phụ thuộc “cần module để đọc disk, nhưng module đang nằm trên disk đó”: bootloader mang bản module và công cụ cần thiết vào RAM trước. Tuy nhiên, một initramfs thiếu module, thiếu công cụ activate volume, thiếu cấu hình khóa hoặc không khớp kernel không tự có khả năng đọc root. Sau thay đổi phần cứng/kernel/storage, phải kiểm tra ảnh dành cho **kernel sẽ boot**, không chỉ module đang có trên root của phiên hiện tại.

Tên file `initrd.img` không cho biết bên trong có dạng gì. Initramfs thường là archive cpio, có thể nén hoặc gồm nhiều thành phần. Dùng công cụ đọc ảnh của distro, như `lsinitramfs`/`unmkinitramfs` hoặc `lsinitrd` với hệ dracut, thay vì mặc định mọi ảnh đều là một file gzip để bung một lần. [Kernel initramfs documentation](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html) mô tả vai trò `/init` và archive.

Bỏ initramfs chỉ hợp lệ khi kernel và cấu hình boot còn đủ mọi dependency để mount root và thực thi init. Chẳng hạn filesystem UUID thường do early userspace dò; `root=UUID=...` đang dùng được cùng initramfs không chứng minh nó sẽ được giải quyết theo cùng cách khi bỏ ảnh. [GRUB root identification](https://www.gnu.org/software/grub/manual/grub/html_node/Root-Identification-Heuristics.html) giải thích vì sao chọn UUID/PARTUUID phụ thuộc đường boot.

## Dùng lỗi để xác định bước chưa hoàn tất

Giả sử sau khi cập nhật kernel, máy dừng ở shell initramfs với thông báo chờ root. Việc đã có shell này chứng minh kernel và một phần early userspace chạy được; chưa chứng minh LV hay root thật mount được. Bắt đầu bằng dữ kiện, rồi chọn giả thuyết:

1. Đọc `/proc/cmdline` để biết **lần boot này** tìm root gì. File cấu hình trên disk có thể vừa bị sửa nhưng chưa được bootloader dùng.
2. Kiểm tra block device và kernel log trong công cụ mà ảnh rescue có. Không có disk nền thì ưu tiên driver, controller, kết nối và phát hiện thiết bị; chỉnh fstab chưa tạo ra disk.
3. Disk/PV xuất hiện nhưng LV không có thì kiểm tra metadata và bước activate/mapping LVM. Lệnh `pvs`, `vgs`, `lvs` hữu ích nếu có trong ảnh; không mặc định mọi rescue shell đều có đủ command.
4. LV có nhưng UUID khác command line thì xem có chọn sai volume, tạo filesystem mới hay clone trùng nhận dạng không. Root filesystem UUID không phải UUID của VG/PV.
5. Đã mount root nhưng init không chạy thì kiểm tra executable, quyền, interpreter/dynamic loader và thư viện cần thiết. `No such file` không luôn có nghĩa chính file binary vắng mặt; interpreter mà kernel cần để chạy nó có thể vắng.

Nếu GRUB báo không đọc được kernel image, những bước Linux trên chưa xảy ra; điều tra GRUB root, path và khả năng đọc filesystem. Nếu init hệ thống đã chạy rồi mount `/srv/data` thất bại, đó là chặng khác: kiểm tra fstab, mount unit và service dependency. Nhận dạng đúng giai đoạn tránh sửa config của hệ thống thật khi đang nhìn root filesystem tạm.

## Khôi phục mà vẫn biết mình đang sửa hệ nào

Một entry kernel cũ còn hoạt động giúp so sánh kernel/initramfs trước và sau thay đổi. Live/rescue image cho môi trường độc lập khi không vào được root cài đặt. Khi mount hệ cần sửa tại `/mnt/system`, file `/etc/fstab` của live image khác `/mnt/system/etc/fstab`; `/boot` và ESP của hệ đích có thể cần mount riêng mới nhìn thấy đúng ảnh/config.

`chroot` đổi root pathname của process, không đổi kernel đang chạy sang kernel của hệ đích. Do đó `uname -r` trong chroot vẫn nói về kernel live/rescue. Một công cụ regenerate initramfs cần nhắm đúng kernel cài trên hệ đích và đúng partition `/boot`; tạo ảnh thành công ở directory không được bootloader đọc sẽ không sửa lần boot sau.

Sửa entry trong menu GRUB thường chỉ ảnh hưởng lần boot đang chọn. Sửa bền vững phải theo cơ chế config của distro; nhiều hệ generate `grub.cfg` từ file nguồn, nên chỉnh file generate có thể bị lần cập nhật sau ghi đè. Không coi một lệnh `grub-install` là câu trả lời chung cho lỗi root: nếu đã tới initramfs, bootloader đã hoàn thành một phần đáng kể nhiệm vụ nạp ảnh.

## Tự suy luận theo timeline

**1. GRUB search dùng BOOT_UUID, command line dùng ROOT_UUID. Có phải phải đổi hai giá trị cho giống nhau không?** Không trong layout `/boot` riêng. Một bên tìm file ảnh cho GRUB, bên kia tìm filesystem `/` của Linux.

**2. Sau update có disk nền trong rescue shell nhưng không có `/dev/mapper/system-root`. Chỉ thay root thành `/dev/sda3` có đúng không?** Không nếu sda3 là PV. PV không là filesystem ext4 trên LV; cần kiểm tra khâu activate và mapping.

**3. Đã thêm driver vào module directory của hệ thật, nhưng kernel mới vẫn không tìm root. Vì sao?** Nếu driver cần để đọc chính root đó, nó phải có sẵn trong kernel hoặc ảnh early userspace thích hợp. File trên root chưa đọc được không tự được nạp.

**4. Trong chroot từ live USB, `uname -r` hiện kernel khác kernel định sửa. Nó chứng minh chroot thất bại không?** Không. Chroot không đổi kernel; kiểm tra kernel target và nơi ghi ảnh thay vì lấy uname làm mục tiêu mặc định.

**File tên `initrd.img` chắc chắn là RAM disk kiểu cũ?** Không. Tên có thể được giữ lại cho archive cpio của initramfs; phải xét định dạng bên trong.

**Kernel hiện nay nào cũng phải dùng `switch_root` vì `pivot_root(2)` không chạy trong initramfs?** Không. Từ Linux 7.0, `nullfs` cho phép pivot khỏi initramfs; kernel cũ hoặc công cụ cũ có thể cần `switch_root` để dọn root tạm.

## Tự kiểm tra

**Bootloader có phải kernel không?** Không. Bootloader nạp kernel và chuyển quyền điều khiển.

**Vì sao cần initramfs nếu đã có kernel?** Kernel có thể cần driver hoặc logic userspace để tìm, mở khóa và ghép root filesystem.

**GRUB hiện menu nghĩa là Linux đã chạy chưa?** Chưa; đó mới là bootloader.

## Đọc tiếp

Sau khi chuyển sang root thật, init của hệ thống (thường là systemd) tiếp tục với PID 1 và quản lý unit, dependency cùng các dịch vụ.

## Nguồn và giới hạn

Brian Ward, *How Linux Works*, 3rd ed., chương 5, tr. 117–135; §6.7–6.8, tr. 163–165. Hình 5-1/5-2 ở tr. 124 được xem trực tiếp để đối chiếu menu, hai loại root và đường ảnh. Tài liệu kernel và GRUB liên kết trong bài được kiểm tra ngày 2026-10-27; quy trình dựng ảnh, Secure Boot và menu cụ thể còn phụ thuộc distro/phiên bản. Ví dụ là suy luận về state, không phải một lần reboot/recovery đã thực hiện.

[Tài liệu tham số dòng lệnh của kernel](https://docs.kernel.org/admin-guide/kernel-parameters.html) và [systemd-fsck](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html) được đối chiếu ngày 2026-10-28 để mô tả `root=`, `ro`, `rw` và điều kiện kiểm tra filesystem. Tài liệu [journalctl 255](https://www.freedesktop.org/software/systemd/man/255/journalctl.html) và [systemd-journald 261](https://www.freedesktop.org/software/systemd/man/261/systemd-journald.html) được đối chiếu ngày 2026-10-29 cho việc đọc log theo lần boot và lưu trữ log.

Tài liệu [kernel-command-line 262](https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html) và [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html) được đối chiếu ngày 2026-10-29 để phân biệt tùy chọn rescue của systemd trong initramfs và hệ thống chính.

Phân biệt initrd dạng RAM disk với initramfs cpio và đường chuyển root được đối chiếu với [tài liệu kernel về ramfs, rootfs và initramfs](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html). Thay đổi từ kernel 7.0 đưa `nullfs` làm root bất biến của cây mount được kiểm tra trong [commit upstream](https://linux.googlesource.com/linux/kernel/git/torvalds/linux/%2B/313c47f4fe4d07eb2969f429a66ad331eceae1f3%5E%21/) và [thông báo pull cho Linux 7.0](https://www.spinics.net/lists/linux-fsdevel/msg327643.html). So sánh [`pivot_root(2)`](https://man7.org/linux/man-pages/man2/pivot_root.2.html) với [`switch_root(8)`](https://www.man7.org/linux/man-pages/man8/switch_root.8.html) làm rõ vì sao một số trang man cũ chưa phản ánh cùng lúc thay đổi của kernel.
