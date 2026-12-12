---
title: "Rescue mode, emergency mode và boot target"
category: "Operating System"
tags: ["linux", "systemd", "boot"]
description: "Chọn đúng target phục hồi, lần dấu vết lỗi boot và phân biệt thay đổi tạm thời với cấu hình khởi động mặc định."
updated: 2026-10-29
sources:
  - title: "systemd.special (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/systemd.special.html"
  - title: "systemd kernel command line (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/kernel-command-line.html"
  - title: "systemctl (systemd 262)"
    url: "https://www.freedesktop.org/software/systemd/man/262/systemctl.html"
translationKey: "operating-system/linux-boot-targets-rescue-emergency"
---

Khi máy không boot tới màn hình đăng nhập, câu hỏi đầu tiên là lỗi xảy ra ở tầng nào. Firmware hoặc bootloader chưa chạy tới kernel thì systemd chưa thể giúp. Initramfs không tìm thấy root filesystem là lỗi của giai đoạn khởi tạo sớm. Chỉ khi systemd của hệ thống chính đã chạy, các target như `rescue.target` hay `emergency.target` mới chọn được mức userspace để phục hồi. Vì thế, vào được shell không tự chứng minh rằng root filesystem hay các mount khác đã sẵn sàng.

## Target là trạng thái cần đạt, không phải một daemon

Một target chủ yếu nhóm các unit và dependency để systemd đưa máy tới một trạng thái. `default.target` là alias của target mặc định, thường trỏ tới `multi-user.target` hoặc `graphical.target`; nó không phải một daemon duy nhất.

| Target | Điều systemd cố khởi động | Hợp với tình huống | Giới hạn |
| --- | --- | --- | --- |
| `multi-user.target` | Trạng thái nhiều người dùng không có màn hình đăng nhập đồ họa | Máy chủ hoặc máy cần dịch vụ nền nhưng không cần desktop | Thành phần cụ thể phụ thuộc cấu hình distro và các unit đã cài |
| `graphical.target` | `multi-user.target` cùng các unit đăng nhập đồ họa | Máy cần display manager/desktop | Không có nghĩa mọi ứng dụng đồ họa đều đang chạy |
| `rescue.target` | Base system, system mounts, các dịch vụ cơ bản và shell phục hồi | Sửa cấu hình hệ thống khi phần lớn filesystem vẫn mount được | Một mount bắt buộc lỗi có thể cản quá trình tới target; không bảo đảm chạy đủ dịch vụ thường ngày |
| `emergency.target` | Shell trên console chính; không tự kéo thêm service hay mount | Cần môi trường tối thiểu để xem hoặc sửa lỗi khởi động | Root có thể đang read-only hoặc read-write tùy đường boot; không có đủ công cụ/dữ liệu của hệ thống bình thường |

`emergency.target` vẫn do systemd quản lý; nó không đồng nghĩa kernel panic hay `init=/bin/sh`. `rescue.target` là đối ứng gần nhất của single-user mode trong systemd; với System V init, chế độ này thường là runlevel 1. Ví dụ `-s` trong sách là đối số cho init, không phải tham số kernel chung. Bản phân phối và chính sách bảo mật có thể yêu cầu mật khẩu root để vào shell single-user. Alias số và quy trình phục hồi khác nhau giữa các distro, nên hãy xem tài liệu của bản phân phối trước khi thao tác cụ thể.

## Chọn target tạm thời hay đổi mặc định

Để thử một lần, có thể sửa dòng kernel trong menu GRUB cho lần boot đó và truyền `systemd.unit=rescue.target` hoặc `systemd.unit=emergency.target`. Tham số không có tiền tố `rd.` dành cho systemd của hệ thống chính; `rd.systemd.unit=...` dành cho systemd bên trong initramfs. Cách thứ hai chỉ áp dụng nếu initramfs của distro dùng systemd. Tham số của systemd không thể sửa lỗi firmware, lỗi nạp kernel hay lỗi xảy ra trước khi manager tương ứng khởi động.

Khi systemd đã chạy, `systemctl isolate rescue.target` chuyển trạng thái ngay trong lần boot hiện tại. Isolate khởi động target cùng dependency rồi dừng những unit khác không được giữ lại; thao tác này có thể đóng desktop hoặc chính terminal/phiên quản trị đang dùng. Chỉ dùng từ console hoặc kênh quản trị còn sống và phù hợp với tình huống.

`systemctl get-default` cho biết target mà alias `default.target` đang trỏ tới. `systemctl set-default multi-user.target` thay alias đó nên ảnh hưởng các lần boot sau; nó không sửa filesystem hay tự chuyển phiên hiện tại. Đừng đổi mặc định chỉ để thử cứu một lần boot.

## Lần dấu vết từ triệu chứng

Nếu main systemd đã chạy, bắt đầu bằng các bằng chứng chỉ đọc:

```sh
cat /proc/cmdline
systemctl --failed
journalctl -b -p err
```

`/proc/cmdline` cho biết tham số boot thật sự nhận được. Danh sách unit lỗi và journal của boot hiện tại giúp phân biệt lỗi mount, dịch vụ, thiết bị và dependency; một unit failed không tự chứng minh nó là nguyên nhân gốc. Xem thêm log của đúng unit và thông báo ngay trước lỗi đầu tiên.

Ví dụ, máy dừng sau khi ổ tùy chọn `/data` bị rút. Nếu log chỉ ra mount `/data` không tìm được UUID, lần theo UUID trong `/etc/fstab`, xác nhận ổ có thật sự vắng hay cấu hình đã cũ, rồi mới chọn sửa. Đừng thêm `nofail` chỉ để làm cảnh báo biến mất: tùy chọn ấy có thể cho hệ thống tiếp tục mà ứng dụng chạy với dữ liệu không được mount như mong đợi. Nếu `/data` là bắt buộc, sửa nguồn gây lỗi thay vì che lỗi mount.

Trước khi ghi vào file hệ thống, xác nhận shell đang ở đúng root filesystem và kiểm tra nó được mount read-only hay read-write. systemd không tự remount root theo một quy tắc chung khi vào `emergency.target`; trạng thái tùy cách máy tới đó và tham số boot. Nếu cần remount để sửa, làm có chủ đích, chỉ sau khi xác nhận thiết bị/UUID và có bản sao phù hợp. Thay đổi target mặc định không thể sửa UUID sai, ổ không xuất hiện hay filesystem hỏng.

## Khi nào nên dùng môi trường live để cứu hộ

Recovery target thuộc hệ thống đã cài. Một live image hoặc rescue image khởi động một môi trường Linux riêng, thường phù hợp hơn khi cần kiểm tra filesystem hỏng, đặt lại mật khẩu tài khoản, sửa file quan trọng như `/etc/fstab` hoặc `/etc/passwd`, hay khôi phục bản sao lưu. Sách lưu ý shell single-user có thể không có mạng, giao diện đồ họa, thậm chí terminal được cấu hình đúng; bộ công cụ còn phụ thuộc vào image.

Khi sửa filesystem, trước hết nhận diện đúng phân vùng của hệ thống đã cài và bảo đảm nó không được mount rồi mới chạy công cụ kiểm tra phù hợp. Đừng chạy công cụ kiểm tra hay sửa chữa trên filesystem đang được mount; quy trình được hỗ trợ còn tùy filesystem và công cụ. Khi sửa mật khẩu hoặc cấu hình, xác nhận mình đang sửa root đã cài chứ không phải các file của live image; mã hóa đĩa và chính sách tài khoản vẫn có hiệu lực. Dùng hướng dẫn cứu hộ của bản phân phối để biết lệnh cụ thể. Live image là một môi trường riêng, không phải tên gọi khác của `rescue.target`.

## Tự kiểm tra

**GRUB chưa nạp được kernel. `systemd.unit=emergency.target` có sửa được không?** Không; systemd chưa chạy nên chưa thể xử lý tham số của nó.

**`emergency.target` luôn để root read-only?** Không; trạng thái phụ thuộc đường boot và tham số mount.

**Chỉ muốn thử rescue một lần: sửa menu boot hay dùng `set-default`?** Sửa menu cho lần boot đó; `set-default` thay cấu hình mặc định cho các lần sau.

**`systemctl isolate rescue.target` chỉ thêm một shell?** Không; nó còn dừng những unit không thuộc trạng thái mới và có thể ngắt phiên đang dùng.

**Hệ thống đã chạy tới systemd nhưng cấu hình service sai; còn root filesystem thì không mount được. Trường hợp nào hợp với cách nào?** Thử recovery target ở trường hợp đầu nếu các dependency cần thiết vẫn chạy được; boot live/rescue image ở trường hợp sau để kiểm tra filesystem đã cài từ bên ngoài nó.

## Đọc tiếp

Xem [quá trình từ kernel tới initramfs](../linux-kernel-boot-and-initramfs/), [khởi động Linux](../linux-boot-process/), [dependency và trạng thái service](../systemd-units-and-boot/), và [điều tra service lỗi](../linux-service-troubleshooting/) để nối triệu chứng với đúng giai đoạn.
