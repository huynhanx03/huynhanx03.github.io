---
title: "Linux storage: partition, filesystem, mount và LVM"
category: "Operating System"
tags: ["linux", "storage", "mount", "lvm"]
description: "Theo tầng block device tới mount point, đọc fstab/UUID và hiểu vai trò của swap cùng LVM."
updated: 2026-10-28
translationKey: "operating-system/linux-storage-mounts"
---

Linux thống nhất nhiều filesystem thành một cây đường dẫn bắt đầu từ `/`. Một filesystem trên partition hoặc volume được nối vào cây tại **mount point**. Đường dẫn file vì vậy không nhất thiết tiết lộ thiết bị vật lý đang chứa nó.

## Từ thiết bị tới mount point

```text
thiết bị block → partition/volume → filesystem → mount point → pathname
```

Ổ vật lý có thể chứa partition table; partition lại chứa filesystem hoặc được ghép thành LVM logical volume. UUID giúp tham chiếu filesystem ổn định hơn tên `/dev/sdX`, vốn có thể đổi theo thứ tự phát hiện.

`lsblk -f` xem thiết bị, filesystem và UUID; `blkid` đọc metadata; `findmnt` xem cây mount. Cần xác nhận target trước khi chạy lệnh tạo filesystem vì thao tác format phá dữ liệu trên đối tượng được chọn.

## Mount và `/etc/fstab`

Mount gắn filesystem vào một directory. Các mount options điều chỉnh quyền, cách diễn giải và hành vi I/O. `/etc/fstab` mô tả mount cần thiết lúc boot và một số tùy chọn; cú pháp sai có thể làm boot chờ hoặc vào emergency mode.

Để mount, hệ thống cần biết nguồn (thiết bị/UUID hoặc nguồn logic), loại filesystem và mount point. `mount` hiển thị các filesystem hiện đang gắn; `umount` tháo filesystem khỏi cây, và có thể thất bại khi process còn dùng nó. Không phải nguồn mount nào cũng là ổ đĩa chứa file bền vững:

| Loại | Nó cho ta nhìn thấy gì? | Giới hạn cần nhớ |
| --- | --- | --- |
| `proc` | Giao diện tới thông tin kernel và process đang chạy; `/proc/<PID>` theo từng process, còn `/proc/self` trỏ tới process đang đọc. | Đây là trạng thái runtime; một số vùng điều khiển kernel có thể ghi được và quyền truy cập tùy thuộc đối tượng. [Kernel procfs docs](https://docs.kernel.org/filesystems/proc.html) |
| `sysfs` | Các kernel object như device, driver và thuộc tính của chúng dưới `/sys`. | File thuộc tính là giao diện của kernel, không phải file cấu hình tùy ý; chỉ ghi nơi tài liệu cho phép. |
| `devtmpfs` | Các device node như `/dev/sda` để chương trình truy cập thiết bị. | Node là điểm truy cập thiết bị, không phải bản thân dữ liệu trong filesystem. |
| `tmpfs` | Cây file tạm đặt trong page cache; có thể tăng/giảm và có thể đẩy page ít dùng sang swap. | Dữ liệu mất khi unmount; đặt giới hạn byte và inode phù hợp vì nó vẫn tiêu thụ tài nguyên memory. [Kernel tmpfs docs](https://docs.kernel.org/filesystems/tmpfs.html) |
| `squashfs` | Filesystem chỉ đọc, nén, thường dùng cho image phân phối hoặc root image bất biến. | Không sửa file tại chỗ; cần một lớp ghi khác nếu workload phải thay đổi nội dung. |
| `overlay` | Hợp nhất `lower` và `upper` thành cây nhìn thấy chung; file ở `upper` che file trùng tên ở `lower`. | Ghi file lower lần đầu sẽ copy nội dung lên upper; xóa file lower được biểu diễn bằng whiteout. Dung lượng ghi phát sinh ở upper. [Kernel OverlayFS docs](https://docs.kernel.org/filesystems/overlayfs.html) |

Các loại này giải thích vì sao một mount point có thể là giao diện runtime, vùng tạm trong RAM, image chỉ đọc hoặc lớp hợp nhất thay vì partition thông thường. Ví dụ, `tmpfs` có thể đầy dù disk còn chỗ; mount `overlay` có thể báo thay đổi dù lower image vẫn nguyên vẹn. Trước khi dọn dữ liệu hoặc sửa thiết bị, xác định filesystem type và nguồn bằng `findmnt`.

`mkfs` là giao diện gọi công cụ tạo filesystem tương ứng, chẳng hạn `mkfs -t ext4` gọi trình tạo ext filesystem. Tạo filesystem ghi cấu trúc mới lên thiết bị, vì thế chỉ làm với partition/volume đã xác định đúng và dữ liệu cũ không còn cần giữ.

Sau khi sửa, có thể kiểm tra cấu hình bằng công cụ hệ thống và thử mount có kế hoạch rollback. Trên systemd, mount có thể được chuyển thành unit. Không mount vào directory đang chứa dữ liệu cần thiết mà không hiểu dữ liệu cũ sẽ bị che khuất trong thời gian mount.

## LVM và tầng trừu tượng

Logical Volume Manager gom physical volume thành volume group rồi cấp logical volume. Nó cho phép thay đổi kích thước/ghép thiết bị linh hoạt hơn partition tĩnh, nhưng filesystem phía trên phải hỗ trợ resize tương ứng và thao tác cần đúng thứ tự.

LVM không tự bảo vệ khỏi hỏng thiết bị và không thay RAID/backup. Snapshot LVM là cơ chế theo dõi block thay đổi với giới hạn dung lượng và hiệu năng; không mặc định là backup độc lập.

## Swap

Swap có thể là partition hoặc file được kernel dùng để giữ page ít hoạt động. Dung lượng phù hợp tùy áp lực RAM, workload, hibernation và chính sách máy. Theo dõi paging thực tế thay vì chỉ nhìn phần trăm swap đã dùng.

`/etc/fstab` có sáu trường: nguồn, mount point, filesystem type, options, trường tương thích với `dump`, và thứ tự kiểm tra filesystem lúc boot. Các trường cuối vẫn cần giá trị đúng định dạng dù hệ thống hiện đại có thể ít dùng chúng. `UUID=` giúp cấu hình không phụ thuộc thứ tự `/dev/sdX`; `noauto` bỏ qua entry trong `mount -a`, còn options như `ro`, `nosuid`, `nodev` và `noexec` thay đổi khả năng ghi hoặc diễn giải nội dung. Kiểm tra hành vi theo `mount(8)` và cấu hình distro trước khi áp dụng.

## Theo dấu ổ dữ liệu qua bốn trạng thái

Giả sử một disk dành cho dữ liệu có partition `/dev/sdb1`; ta đang xem cùng một mount namespace và chưa dùng LVM hay mã hóa trong ví dụ. Directory `/srv/data` tồn tại trên root filesystem và ban đầu chứa `local.txt`. Filesystem ext4 trên partition chứa `ledger.csv`. Đây là dữ liệu minh họa để suy luận, không phải output đã chạy.

| State | Disk/partition chứa gì? | `/srv/data` đang dẫn tới đâu? |
| --- | --- | --- |
| Chỉ có disk trống | Chưa có ranh giới partition, chưa có filesystem | Directory trên root filesystem |
| Đã ghi partition table và kernel nhận bảng mới | `/dev/sdb1` biểu diễn một khoảng sector; chưa có cấu trúc file | Vẫn là directory trên root filesystem |
| Đã tạo filesystem trên partition | Có metadata ext4, UUID và cây file riêng | Chưa đổi; tạo filesystem chưa mount nó |
| Đã mount filesystem tại `/srv/data` | Nội dung ext4 không bị di chuyển vào root filesystem | Lookup mới đi vào root directory của ext4; thấy `ledger.csv` |

Phân vùng thay ranh giới block; format ghi cấu trúc filesystem; mount thay quan hệ trong cây pathname. Không thao tác nào trong ba bước đồng nghĩa với hai bước còn lại. Một block device có thể chứa filesystem trực tiếp mà không có partition table; swap hoặc PV của LVM cũng không phải cây file ext4. Vì thế, “không có mount point” chưa đủ kết luận disk rỗng.

`local.txt` không bị xóa lúc mount; nó bị che đối với lookup qua path này. Sau một lần unmount thông thường thành công, lookup `/srv/data/local.txt` lại thấy file cũ, còn `ledger.csv` không còn thấy qua `/srv/data`. Descriptor đã mở trước mount vẫn tham chiếu đối tượng cũ; mount không chuyển descriptor đó sang filesystem mới. Một filesystem có thể được mount ở nhiều nơi, nên việc không thấy nó tại một path không chứng minh không còn người dùng.

Các lệnh dưới chỉ quan sát layout và mount đang tồn tại:

```sh
lsblk -o NAME,TYPE,SIZE,FSTYPE,UUID,PARTUUID,MOUNTPOINTS
findmnt --target /srv/data
blkid /dev/sdb1
```

`lsblk` liên kết tầng block với loại nội dung được nhận diện; `findmnt` trả lời path hiện thuộc mount nào; `blkid` dò nhận dạng filesystem trên nguồn cụ thể. Kết quả khác nhau là tín hiệu để tìm đúng tầng, không phải lý do format lại. Thông tin nhận diện có thể cần quyền đọc phù hợp. [mount(8)](https://man7.org/linux/man-pages/man8/mount.8.html) mô tả việc mount che nội dung cũ và lưu ý UUID có thể trùng sau khi copy.

## UUID giúp tìm nội dung, không bảo đảm disk còn nguyên

Filesystem UUID và partition UUID có vòng đời khác nhau. Nếu tạo filesystem mới trên cùng partition, filesystem UUID thường đổi trong khi PARTUUID có thể giữ nguyên; nếu clone nguyên disk, cả hai có thể bị sao chép. Trường hợp clone cùng được gắn vào máy làm “UUID duy nhất” không còn là giả định đúng. So sánh cả serial/model, dung lượng, UUID và mount trước khi chọn nguồn.

Giả sử hệ thống từng ghi `/dev/sdb1` trong fstab. Sau khi thêm một ổ khác, cùng dữ liệu xuất hiện dưới `/dev/sdc1`. Cấu hình theo UUID vẫn có thể tìm đúng filesystem vì UUID đi cùng nội dung trên disk. Nhưng nếu phần cứng chưa xuất hiện hoặc LV chưa được tạo mapping, không có đối tượng để UUID resolver tìm; đổi tên trong fstab không chữa được driver hay volume bị thiếu.

## Một mount tùy chọn có thể làm ứng dụng ghi nhầm chỗ

Xét dòng fstab minh họa cho ext4 không phải root; UUID là giá trị ví dụ:

```text
UUID=11111111-2222-4333-8444-555555555555 /srv/data ext4 defaults,nofail 0 2
```

Sáu trường có nghĩa: tìm filesystem theo UUID, gắn tại `/srv/data`, dùng ext4, áp dụng options, không dùng dump, và khai báo kiểm tra filesystem ngoài root khi công cụ boot sử dụng trường cuối. Đây không phải một bảo đảm rằng tất cả filesystem đều được kiểm tra giống nhau hay rằng số 2 ấn định thứ tự tuần tự duy nhất trên systemd.

Giả sử disk vắng mặt khi boot. `nofail` cho phép tiến trình boot tiếp tục mà không coi mount đó là yêu cầu bắt buộc của target filesystem. Directory `/srv/data` bên dưới vẫn tồn tại trên root filesystem. Nếu ứng dụng lập tức tạo `/srv/data/new.csv`, nó có thể ghi vào root disk. Khi disk dữ liệu được mount sau đó, file mới bị che và trông như “mất”. Không có phép di chuyển tự động sang disk dữ liệu.

Nếu service thực sự cần mount, khai báo quan hệ đó ở service, chẳng hạn `RequiresMountsFor=/srv/data` trong `[Unit]`, và xử lý lỗi I/O trong ứng dụng. Nó thêm yêu cầu và ordering cho mount cần để tới path này; đây không là lời hứa thiết bị sẽ khỏe mãi sau startup. Cấu hình `nofail` cho toàn máy tiếp tục boot và yêu cầu mount của một service là hai quyết định khác nhau. [systemd.mount](https://www.freedesktop.org/software/systemd/man/257/systemd.mount.html) và [systemd.unit](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html) giải thích hai quan hệ.

Để rà fstab, `findmnt --verify --verbose` kiểm tra cấu hình; nó không chứng minh thiết bị sẽ xuất hiện trong lần boot tới. `mount -a` thực sự có thể thay state nhiều mount, vì thế không phải lệnh kiểm tra thuần đọc. Trên hệ dùng systemd, sau khi sửa fstab cần manager đọc lại cấu hình được generate; việc đó khác với mount mọi thứ hoặc restart ứng dụng.

## Read-only và recovery có giới hạn nào?

`ro` chặn ghi thông thường qua filesystem mount; đừng suy thành “không byte nào trên disk đổi”. Với ext4, kernel có thể replay journal khi mount read-only, qua đó vẫn ghi metadata xuống thiết bị. `ro,noload` ngăn replay nhưng có thể cho thấy state chưa nhất quán sau shutdown lỗi. Quy trình bảo toàn chứng cứ hoặc cứu dữ liệu cần chọn đúng mục tiêu và thường làm việc từ bản sao phù hợp; đổi filesystem type để né journal không là cách sửa tổng quát. [Kernel ext4 documentation](https://docs.kernel.org/admin-guide/ext4.html) nêu cả hai điều kiện.

`errors=remount-ro` là chính sách khi ext4 gặp lỗi filesystem, có thể cả lúc đang vận hành; nó không đơn thuần “thử mount lại nếu lần đầu mount lỗi”. Nếu filesystem tự chuyển read-only, kiểm tra kernel log và trạng thái thiết bị trước khi ép ghi lại. `fsck` là frontend cho checker từng loại; không chạy sửa ext4 đang mount read-write. Không coi “root chỉ đọc” là ngoại lệ an toàn chung cho mọi checker; dùng hướng dẫn công cụ và trạng thái offline phù hợp.

## Thử đổi một tầng

**1. Đã có `/dev/sdb1` nhưng `findmnt` không thấy mount. Có nên chạy mkfs để nó xuất hiện không?** Không. Partition có thể đã chứa filesystem hợp lệ, PV hoặc swap; dò nội dung và cấu hình trước. Tạo filesystem không phải lệnh đăng ký mount.

**2. Ứng dụng tạo file trước khi disk mount, rồi file biến mất. File đã bị xóa?** Chưa đủ căn cứ. Trong timeline trên, file ở root filesystem bị mount mới che; kiểm tra mount và đối tượng lưu trữ trước khi suy mất dữ liệu.

**3. Hai disk clone cùng UUID; dùng UUID thay `/dev/sdX` có giải quyết lựa chọn không?** Không. Cần phân biệt bản gốc/bản clone và giải quyết nhận dạng trùng theo kế hoạch; UUID không xác thực phần cứng hay chứng minh duy nhất sau clone.

**4. Mount ext4 `ro` từ live USB có hứa không sửa disk không?** Không. Journal replay có thể ghi. Lựa chọn `noload` lại có hệ quả về tính nhất quán; mục tiêu recovery quyết định quy trình.

## Tóm tắt

- Mount nối filesystem vào cây pathname thống nhất.
- UUID bền hơn thứ tự tên device nhưng vẫn cần kiểm tra target.
- `fstab` khai báo mount; sai cấu hình có thể ảnh hưởng boot.
- LVM tạo lớp volume linh hoạt nhưng không tự tạo redundancy/backup.
- Swap bổ sung backing cho page ít dùng, không có tốc độ RAM.

## Tự kiểm tra

**`/home` nhất thiết nằm cùng partition với `/`?** Không; có thể là filesystem riêng được mount.

**LVM snapshot là backup ở thiết bị khác?** Không nhất thiết; thường nằm trong cùng storage pool.

**Tên `/dev/sdb` giữ nguyên sau reboot?** Không đảm bảo; dùng nhận dạng ổn định và xác minh.

## Đọc tiếp

Nếu mount hoặc dịch vụ boot lỗi, log và dependency giúp xác định tầng gặp vấn đề.

## Nguồn đối chiếu

Brian Ward, *How Linux Works*, 3rd ed., chương 4, tr. 69–115, đặc biệt §4.1–4.2 và §4.4. Bài giải thích đường đi quản trị; cơ chế inode, journaling và crash consistency có các bài riêng. Tài liệu kernel, util-linux và systemd liên kết trong bài được đọc ngày 2026-10-27. Ví dụ là state dự kiến; không disk, mount hay service nào được thay đổi trong lượt biên tập.
