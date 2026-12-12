---
title: "systemd: unit, dependency và thứ tự khởi động"
category: "Operating System"
tags: ["linux", "systemd", "init", "services"]
description: "Hiểu unit và dependency graph, phân biệt wants/requires với ordering và dùng systemctl an toàn."
updated: 2026-10-29
translationKey: "operating-system/systemd-units-and-boot"
---

systemd là một system manager phổ biến trên Linux, thường chạy làm PID 1. Nó khởi động dịch vụ, theo dõi process và quản lý nhiều tài nguyên qua các đối tượng gọi là **unit**. Không phải mọi Linux đều dùng systemd; trước khi chạy lệnh, xác định init đang hoạt động.

## Init mở đầu cho user space

Kernel khởi tạo phần nền tảng cần thiết rồi bắt đầu chương trình đầu tiên của user space. Trên một hệ Linux đầy đủ, chương trình này thường giữ PID 1 và đảm nhiệm việc đưa các dịch vụ còn lại lên. Khi máy dùng initramfs, giai đoạn user space đầu tiên có thể bắt đầu bằng `/init`; chương trình đó tìm và mount root filesystem thật rồi bàn giao sang init của hệ thống đã cài. Bài [kernel boot và initramfs](/vi/notes/operating-system/linux-kernel-boot-and-initramfs/) theo dõi bước bàn giao này.

Để hình dung hệ thống lớn dần, sách đưa ra thứ tự gần đúng: init; dịch vụ nền tảng như quản lý thiết bị và log; cấu hình mạng; dịch vụ cấp cao hơn như lịch chạy và in; cuối cùng là màn hình đăng nhập, giao diện đồ họa và ứng dụng. Đây là sơ đồ khái niệm, không phải một lịch chạy bắt buộc. systemd có thể khởi động các unit độc lập song song và kích hoạt unit mới khi có sự kiện.

Các hệ init khác nhau vì chuỗi script tuần tự có một số giới hạn thực tế:

| Khó khăn của cách làm tuần tự | Cơ chế giúp xử lý | Giới hạn còn lại |
| --- | --- | --- |
| Hai nhánh khởi động độc lập vẫn phải chờ nhau nếu dispatcher chạy từng script một. | Dependency graph cho phép chạy song song những unit không cần đợi nhau. | Cạnh tranh CPU hoặc I/O vẫn có thể khiến boot chậm; song song không tự bảo đảm nhanh hơn. |
| Script thường chỉ biết PID được ghi ra hoặc phải tìm process bằng công cụ riêng. | systemd theo dõi nhóm process của service qua cgroup, thay vì chỉ dựa vào một PID. | Phải kiểm tra đúng cgroup và trạng thái unit; một PID biến mất chưa mô tả hết vòng đời service. |
| Nhiều script lặp lại phần kiểm tra, dừng và khởi động process. | Unit file mô tả ý định và system manager dùng chung quy tắc điều khiển. | Unit khai báo sai vẫn có thể tạo thứ tự hoặc quyền truy cập sai. |
| Nhiều dịch vụ được bật ngay lúc boot dù lúc đó chưa có yêu cầu. | Socket, timer và một số nguồn sự kiện có thể kích hoạt unit khi cần. | Cần cấu hình trigger và service phù hợp; unit type riêng lẻ chưa tạo ra quy trình activation. |

Sách nhắc tới nhiều họ init như System V init, Upstart, runit, init của Android và BSD. Mỗi hệ có cách cấu hình và giám sát riêng; phần này tập trung vào systemd và dùng System V làm đối chiếu ở phần sau.

## Xác định init đang chạy

Đừng suy ra init đang chạy chỉ từ việc máy có lệnh `systemctl` hay một thư mục cấu hình nào đó. Trên Linux, có thể hỏi process PID 1 trong môi trường hiện tại:

```sh
ps -p 1 -o pid=,comm=,args=
readlink /proc/1/exe
```

`ps` đọc danh sách process từ procfs đang mount; khi procfs phản ánh PID namespace hiện tại, nó cho biết process có PID 1 của namespace đó. `/proc/1/exe` trỏ tới chương trình đã được thực thi nếu quyền truy cập cho phép. Trong container có PID namespace riêng và procfs tương ứng, đây là PID 1 của container, không phải PID 1 của host. Các thư mục `/usr/lib/systemd`, `/etc/systemd`, `/etc/init` hoặc file `/etc/inittab` là manh mối về cấu hình có trên đĩa, nhưng sự tồn tại của chúng không chứng minh manager tương ứng đang điều khiển máy.

## Unit không chỉ là service

Unit có thể đại diện cho service, mount, socket, device, timer, target và loại tài nguyên khác. File unit khai báo cấu hình mong muốn; runtime state cho biết unit hiện active, failed hay đang chờ.

`systemctl status ssh.service` xem trạng thái service; `systemctl list-units` liệt kê unit đã nạp. Tên service khác theo distro, ví dụ sshd có thể được gọi `ssh` hoặc `sshd`.

### systemd còn có daemon và chương trình hỗ trợ

PID 1 điều phối unit, nhưng không tự làm mọi việc của hệ thống. Dự án systemd còn có các daemon và helper riêng; chúng chạy như những tiến trình/unit khác, mỗi chương trình nhận một trách nhiệm cụ thể. Mục 6.3.8 trong sách nêu bốn ví dụ:

| Thành phần | Việc nó đảm nhận | Ranh giới cần nhớ |
| --- | --- | --- |
| `systemd-udevd` | Nhận sự kiện thiết bị từ kernel và áp dụng các udev rule tương ứng. | Nó xử lý sự kiện và quy tắc ở userspace; driver và đường truyền dữ liệu thiết bị vẫn thuộc các tầng khác. Xem bài [thiết bị Linux](/vi/notes/operating-system/linux-devices-udev/). |
| `systemd-journald` | Thu log kernel, log qua syslog/native API và stdout/stderr của service; lưu thành journal có cấu trúc. | Log có thể ở vùng tạm dưới `/run` hoặc được giữ trên `/var`, tùy cấu hình. Xem bài [đọc và quản lý log](/vi/notes/operating-system/linux-journal-logging-rotation/). |
| `systemd-resolved` | Cung cấp dịch vụ phân giải tên cục bộ, cache DNS và các khả năng như DNSSEC, LLMNR hoặc mDNS khi được cấu hình. | Đây là một thành phần tùy chọn; ứng dụng chỉ đi qua nó nếu cấu hình NSS, API hoặc DNS stub dẫn yêu cầu tới đó. Xem bài [phân giải tên trên Linux](/vi/notes/network/linux-name-resolution/). |
| `systemd-fsck` | Đưa việc kiểm tra filesystem vào đúng unit và thời điểm boot theo cấu hình mount. | Nó gọi checker dành cho từng loại filesystem; checker mới hiểu cấu trúc và quyết định có cần kiểm tra hay sửa hay không. Xem bài [kiểm tra và khôi phục filesystem](/vi/notes/operating-system/backup-restore-and-filesystem-checks/). |

Ví dụ, thông báo boot đang chạy `fsck` không có nghĩa PID 1 tự đọc bitmap hay journal của ext4. systemd điều phối tiến trình kiểm tra; `e2fsck` hiểu định dạng ext filesystem. Tương tự, `systemd-resolved` có thể trả lời truy vấn tên nhưng không thay driver mạng hay tự bảo đảm đường truyền tới DNS server hoạt động. Tách đúng thành phần giúp ta tìm nơi cần kiểm tra thay vì coi mọi lỗi boot, log hoặc mạng là lỗi của một unit duy nhất.

## Dependency khác thứ tự

Trong unit file, `Wants=`/`Requires=` biểu diễn quan hệ kéo theo phụ thuộc với mức ràng buộc khác nhau; `After=`/`Before=` đặt thứ tự khởi động/dừng. Có dependency không tự nghĩa là chạy trước: cần khai báo ordering phù hợp.

systemd xây dependency graph và có thể khởi động các nhánh độc lập song song. Đây là cách boot nhanh hơn so với chuỗi script tuần tự, nhưng lỗi ở một unit không nhất thiết làm toàn máy dừng nếu dependency không yêu cầu.

Đồ thị là graph chứ không nhất thiết là tree: hai unit có thể cùng cần một mount hoặc dịch vụ nền, nên các nhánh hội tụ tại cùng một dependency. Khi nhiều đường dependency kéo cùng một unit vào, đó vẫn là một unit trong manager, không phải nhiều bản sao được tạo theo từng đường. Có thể xuất quan hệ để xem bằng Graphviz:

```sh
systemd-analyze dot 'my-app*' | dot -Tsvg > units.svg
```

Lệnh này cần Graphviz có lệnh `dot` và giúp quan sát phần đồ thị khớp mẫu; đồ thị toàn hệ thống có thể rất lớn. Mặc định đầu ra gồm cả dependency và ordering, nên phải đọc ký hiệu cạnh trước khi kết luận một unit kéo unit khác lên hay chỉ đứng trước nó.

### Tài nguyên sẵn sàng sớm để các unit khởi động song song

Hình 6-2 trong sách mô tả một khởi động tuần tự: service E cung cấp tài nguyên R; các service A, B và C đều cần R nhưng không phụ thuộc lẫn nhau. Hệ thống phải chờ E khởi động xong rồi mới chạy lần lượt A, B, C, dù mỗi service có thể làm một phần công việc trước khi thật sự cần R.

Hình 6-3 tách giao diện tài nguyên thành một unit phụ R. systemd có thể làm R sẵn sàng nhanh, đồng thời bắt đầu E, A, B và C. Khi E khởi tạo xong, nó tiếp quản R. Nhờ vậy A, B và C có thể bắt đầu sớm; chúng chỉ phải đợi tới lúc cần chính tài nguyên mà R đại diện. Socket unit là một ví dụ về giao diện tài nguyên có thể được mở trước service; cách bàn giao cụ thể phụ thuộc loại unit và ứng dụng, như phần [socket activation](../systemd-service-dependencies-and-timers/) giải thích.

`R` trong hình là mô hình giải thích, không phải tên một unit type chung hay cấu hình dùng được nguyên xi cho mọi service. Việc khởi động chồng lấp cũng không bảo đảm boot luôn nhanh hơn: nếu nhiều unit cùng tranh CPU hoặc I/O, máy có thể chậm tạm thời. Phải phân biệt “giao diện tài nguyên đã sẵn sàng” với “service cung cấp tài nguyên đã hoàn tất khởi tạo”.

## Target mô tả trạng thái hệ thống

Target gom các unit để đạt trạng thái hệ thống như multi-user hoặc graphical. Target có thể kéo theo dịch vụ và mount; `default.target` xác định trạng thái thường được yêu cầu khi boot. Tên và cách cấu hình cụ thể tùy distro, nên xem `systemctl get-default` trước khi đổi default.

Enable/disable điều chỉnh việc tự khởi động qua symlink/dependency; start/stop tác động trạng thái hiện tại. `enable` không nhất thiết start ngay, và `start` không nhất thiết enable sau reboot.

## Runlevel System V chọn một nhóm dịch vụ

Trước systemd, nhiều hệ Linux dùng **System V init** làm PID 1. Thay vì mô tả hệ thống bằng một đồ thị unit, mô hình này chọn một runlevel — một số đại diện cho nhóm dịch vụ và tiến trình cần có. Ý nghĩa chính xác của từng mức thay đổi theo bản phân phối; thường mức 0 dùng để tắt máy, 1 để bảo trì một người dùng, 5 để vào giao diện đồ họa và 6 để khởi động lại. Các mức 2–4 thường do distro quy định.

`/etc/inittab` cho init biết cần chạy gì. Một dòng có dạng `id:runlevels:action:process`; chẳng hạn `id:3:initdefault:` yêu cầu mức mặc định là 3. `sysinit` chạy lệnh khởi tạo sớm, `wait` chạy lệnh một lần rồi đợi lệnh đó xong, `respawn` khởi chạy lại tiến trình khi nó kết thúc, còn `ctrlaltdel` gắn lệnh với tổ hợp phím tương ứng. Đây là cú pháp của System V init; máy dùng systemd thường không dùng `/etc/inittab` để định nghĩa boot.

Khi vào một mức, script điều phối như `rc 3` chọn các liên kết trong thư mục `/etc/rc3.d/`. Những liên kết này thường trỏ tới script dùng chung trong `/etc/init.d/`, nên mỗi runlevel chọn một nhóm thao tác mà không cần chép nhiều bản script. Tên `S20network` có nghĩa là gọi script tương ứng với đối số `start`; `K20network` gọi nó với `stop`. Chữ `S`/`K` chọn hành động, còn số giúp sắp thứ tự gọi. Trình điều phối thường dừng dịch vụ không thuộc mức mới rồi khởi chạy dịch vụ cần có; chi tiết thứ tự và script điều phối phụ thuộc distro.

Một helper như `run-parts` có thể chạy các chương trình đủ điều kiện trong một thư mục. Tên file, quyền thực thi và thứ tự được chấp nhận phụ thuộc cách distro cấu hình helper, vì vậy không nên suy ra mọi hệ đều xử lý một thư mục theo cùng quy tắc chỉ từ tên lệnh.

Trên hệ còn dùng System V init, `telinit 5` yêu cầu chuyển sang mức 5; `telinit q` yêu cầu đọc lại `/etc/inittab`. Lệnh và hiệu ứng này chỉ áp dụng khi init đang chạy thật sự hỗ trợ giao thức đó.

systemd không dùng runlevel làm mô hình khởi động chính. Một target có thể nhóm nhiều unit và systemd có thể giữ nhiều target hoạt động đồng thời. Ở systemd 262, tài liệu kernel command line vẫn ghi ba shortcut số: `1` yêu cầu `rescue.target`, `3` yêu cầu `multi-user.target`, còn `5` yêu cầu `graphical.target`. Đây là cách gõ ngắn để chọn target lúc boot, không có nghĩa hệ thống đang chạy cả bộ runlevel System V.

Ranh giới phiên bản rất quan trọng: systemd 253 còn có `systemd-sysv-generator`, tạo unit bọc cho script `/etc/init.d/` và chuyển một phần thứ tự từ LSB header thành dependency; các unit này chạy sau `basic.target`, không tham gia boot sớm. Từ systemd 260, upstream đã bỏ hỗ trợ script dịch vụ System V và generator đó. Vì vậy, không thể giả định script cũ sẽ chạy dưới systemd chỉ vì máy còn lệnh `systemctl`; hãy kiểm tra phiên bản và cấu hình thực tế. Dịch vụ mới nên được mô tả bằng unit native và target phù hợp.

## Quản trị an toàn

Trước khi thay unit: đọc `systemctl cat`, kiểm tra `status`, xem journal và hiểu dependency. Sau khi sửa drop-in/unit, chạy daemon-reload; restart service có thể làm gián đoạn kết nối. Nên có console/rollback khi chỉnh dịch vụ mạng từ xa.

Service sandboxing và resource controls có thể hạn chế quyền, nhưng một unit file tự khai báo không đảm bảo mọi lệnh bên trong an toàn. Môi trường production cần review user, capabilities, writable paths, secret handling và restart policy.

## Login trên terminal và tắt máy

Trên máy có console văn bản, `getty.target` gom các terminal login được cấu hình. Một unit như `getty@tty2.service` là instance cho terminal `tty2`; xem trạng thái bằng `systemctl status getty@tty2.service`. Đây là unit của phiên đăng nhập tại terminal, khác với service ứng dụng thông thường.

Để tắt hoặc khởi động lại, gửi yêu cầu cho manager bằng `systemctl poweroff` hoặc `systemctl reboot`. Lệnh bắt đầu một quy trình có nhiều tầng; nó không gọi thao tác tắt nguồn ngay lập tức:

| Bước | Thành phần | Điều xảy ra |
| --- | --- | --- |
| 1. Nhận yêu cầu | `systemctl` và system manager | Manager chọn `poweroff.target` hoặc `reboot.target`; các dependency quyết định những unit nào phải dừng và thứ tự tương đối giữa chúng. |
| 2. Dừng service | system manager và từng unit | systemd gửi tín hiệu dừng đầu tiên, mặc định là `SIGTERM`. Nếu process còn tồn tại quá `TimeoutStopSec=`, systemd thường gửi `SIGKILL`; `KillMode=` quyết định process nào trong cgroup của unit chịu tác động. Service có thể cấu hình các giới hạn này. |
| 3. Hoàn tất tầng lưu trữ | `systemd-shutdown` | Service đặc biệt như `systemd-poweroff.service` chuyển PID 1 sang binary shutdown cuối. Binary này cố unmount filesystem còn lại hoặc ít nhất remount read-only, tắt swap, tháo thiết bị lưu trữ và kết thúc process còn sót. |
| 4. Chuyển trạng thái máy | kernel | Sau các bước userspace, hệ thống yêu cầu kernel halt, poweroff hoặc reboot. `halt`, `poweroff` và `reboot` là kết quả khác nhau; poweroff yêu cầu máy tắt nguồn, còn halt có thể chỉ dừng CPU/hệ điều hành tùy phần cứng. |

Nếu service cần dọn dữ liệu trước khi thoát, nó phải xử lý tín hiệu dừng và hoàn tất công việc trong thời hạn được cấp. `SIGKILL` không cho process cơ hội chạy cleanup handler. Shutdown có thứ tự cũng không tự bảo đảm mọi dữ liệu ứng dụng đã được ghi bền xuống thiết bị.

Lệnh `shutdown` còn có thể hẹn giờ và gửi thông báo cho user đang đăng nhập. Ví dụ `shutdown -r +10` yêu cầu reboot không sớm hơn 10 phút nữa; có thể hủy lịch chưa chạy bằng `shutdown -c`. Theo tài liệu systemd 262, khi có thời gian hẹn, lệnh tạo `/run/nologin` năm phút trước khi tắt để ngăn đăng nhập mới. Sách dùng đường dẫn `/etc/nologin`; hành vi hiện hành của systemd dùng `/run/nologin`.

## Tóm tắt

- systemd quản lý unit và thường là PID 1 trên nhiều distro.
- systemd gồm manager PID 1 và các daemon/helper riêng như udevd, journald, resolved và fsck; mỗi thành phần làm một việc khác nhau.
- Unit đại diện service, mount, timer, socket và nhiều loại tài nguyên.
- Dependency (`Wants`/`Requires`) khác ordering (`After`/`Before`).
- Target nhóm unit để mô tả trạng thái boot; `default.target` là đích mặc định. Một unit tài nguyên có thể cho các service khác bắt đầu sớm trong khi service chính tiếp tục khởi tạo.
- Runlevel System V chọn một nhóm dịch vụ bằng `inittab` và các liên kết `S`/`K`; ý nghĩa mức 2–4 tùy distro, còn mức 5 thường là đồ họa.
- systemd 262 giữ các shortcut boot `1`, `3`, `5`; systemd 260 đã bỏ bộ chuyển script dịch vụ System V.
- Target có thể hoạt động đồng thời; chúng không phải các runlevel loại trừ lẫn nhau.
- Enable khác start: một bên cấu hình boot, một bên trạng thái hiện tại.
- `systemctl poweroff` và `reboot` yêu cầu manager dừng unit theo dependency trước khi chuyển trạng thái máy.
- Shutdown đi qua stop job của unit rồi tới binary `systemd-shutdown`; các bước cuối gồm xử lý filesystem, swap, thiết bị lưu trữ và yêu cầu kernel halt/reboot/poweroff.
- Đọc unit, log và dependency trước khi restart/đổi cấu hình.

## Tự kiểm tra

**Trong container có PID namespace riêng và procfs tương ứng, `ps -p 1` hiện `my-app`. Điều đó cho biết init của host cũng là `my-app` không?** Không. Kết quả chỉ cho biết process PID 1 trong môi trường đó; muốn biết init host phải quan sát từ host hoặc một namespace có quyền nhìn thấy host.

**`api.service` và `worker.service` đều khai báo `Requires=shared.mount` nhưng không có `After=shared.mount`. Điều đó bảo đảm cả hai đợi mount hoàn tất chưa?** Chưa. Hai dependency cùng kéo một `shared.mount` vào graph, nhưng `Requires=` không tạo thứ tự; cần `After=` nếu service phải bắt đầu sau mount.

**`After=network.target` tự kéo network lên?** Không; ordering không tự tạo dependency kéo theo.

**`systemctl enable app` luôn khởi chạy app ngay?** Không nhất thiết; dùng start nếu cần trạng thái hiện tại.

**Restart service từ xa có rủi ro?** Có, nhất là service mạng; chuẩn bị cách khôi phục.

**Shutdown có thứ tự có bảo đảm mọi dữ liệu ứng dụng đã bền vững?** Không. Ứng dụng phải hoàn tất và flush các thay đổi quan trọng; thứ tự dừng unit không thể bảo đảm dữ liệu chưa được ghi sẽ tồn tại sau khi mất điện.

**Nếu một script có `S20network` và script khác có `S80app`, tên số cho ta biết điều gì?** Trình điều phối theo kiểu System V dùng các số đó để sắp thứ tự gọi; nó thường chạy script thứ hai sau script thứ nhất. Điều này chỉ nói thứ tự gọi, không chứng minh dịch vụ mạng đã sẵn sàng nhận kết nối. Với systemd, dependency và ordering cũng là hai quan hệ riêng.

**Trong Hình 6-3, A đã ở trạng thái `Started` khi E vẫn đang `Starting`. Điều đó chứng minh A đã có thể dùng mọi chức năng của E chưa?** Chưa. R chỉ cung cấp giao diện sẵn sàng sớm để A bắt đầu phần việc độc lập; E vẫn cần khởi tạo và tiếp quản tài nguyên. Nếu A cần một chức năng chỉ E mới cung cấp, A vẫn phải kiểm tra readiness phù hợp.

**systemd-fsck báo lỗi khi boot: chương trình nào hiểu cấu trúc filesystem và kiểm tra metadata?** Checker dành cho định dạng đó, chẳng hạn `e2fsck` với ext. systemd-fsck điều phối lúc gọi checker; nó không tự triển khai thuật toán kiểm tra của mọi filesystem.

**Một service vẫn chạy sau khi nhận `SIGTERM` lúc poweroff. Điều gì có thể xảy ra tiếp theo?** Sau `TimeoutStopSec=`, systemd thường gửi `SIGKILL` theo `KillMode=` và các tùy chọn kill của unit. Process không thể chạy cleanup handler sau `SIGKILL`, nên việc ghi dữ liệu quan trọng phải hoàn tất trước thời hạn đó.

## Đọc tiếp

Service chạy dưới user và quyền cụ thể. Bài kế tiếp nói về account, group, permission và authentication.

## Nguồn và phạm vi

Brian Ward, *How Linux Works*, 3rd ed., mục 6.1–6.6 và 6.7–6.8, hình 6-1–6-3, tr. 137–165. Vai trò hiện hành của [udevd](https://www.freedesktop.org/software/systemd/man/latest/systemd-udevd.service.html), [journald](https://www.freedesktop.org/software/systemd/man/latest/systemd-journald.service.html), [resolved](https://www.freedesktop.org/software/systemd/man/latest/systemd-resolved.service.html), [fsck](https://www.freedesktop.org/software/systemd/man/latest/systemd-fsck@.service.html), [shutdown](https://www.freedesktop.org/software/systemd/man/latest/shutdown.html), [shutdown targets](https://www.freedesktop.org/software/systemd/man/latest/systemd.special.html), [final shutdown](https://www.freedesktop.org/software/systemd/man/latest/systemd-shutdown.html), [process kill policy](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html) và cách tạo dependency graph bằng [systemd-analyze 262](https://www.freedesktop.org/software/systemd/man/262/systemd-analyze.html) được đối chiếu với tài liệu systemd. Việc nhận diện process dùng [ps(1)](https://man7.org/linux/man-pages/man1/ps.1.html) và [`/proc/PID/exe`](https://man7.org/linux/man-pages/man5/proc_pid_exe.5.html); giới hạn hiển thị process được kiểm tra theo [PID namespaces(7)](https://man7.org/linux/man-pages/man7/pid_namespaces.7.html). Khác biệt phiên bản được đối chiếu với [systemd-sysv-generator 253](https://www.freedesktop.org/software/systemd/man/253/systemd-sysv-generator.html), [systemd 260 release notes](https://github.com/systemd/systemd/releases/tag/v260), [runlevel 255](https://www.freedesktop.org/software/systemd/man/255/runlevel.html), [systemd init 262](https://www.freedesktop.org/software/systemd/man/262/init.html), [systemd.special 262](https://www.freedesktop.org/software/systemd/man/262/systemd.special.html), [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.kill 262](https://www.freedesktop.org/software/systemd/man/262/systemd.kill.html) và [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html). Tên unit, cách gán runlevel và cấu hình chi tiết có thể khác theo bản phân phối.
