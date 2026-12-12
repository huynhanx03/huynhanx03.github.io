---
title: "Linux boot: từ firmware tới kernel"
category: "Operating System"
tags: ["linux", "boot", "uefi", "kernel"]
description: "Lần theo trình tự firmware, bootloader, kernel, initramfs và tiến trình PID 1 khi Linux khởi động."
updated: 2026-10-29
translationKey: "operating-system/linux-boot-process"
---

Khi bật máy, Linux chưa chạy ngay. Firmware khởi tạo phần cứng và tìm chương trình boot; bootloader nạp kernel; kernel khởi tạo subsystem và tìm root filesystem; cuối cùng chương trình init khởi động dịch vụ user space.

## Firmware và bootloader

Trên PC và server hiện nay, UEFI thường khởi tạo nền tảng. Nếu bật Secure Boot, firmware kiểm tra chữ ký theo chính sách tin cậy đã cấu hình khi các thành phần boot được nạp, rồi chuyển quyền cho ứng dụng UEFI đã chọn.

**UEFI Boot Manager** dùng biến NVRAM như `BootOrder` và `Boot####` để chọn device path rồi chạy một ứng dụng UEFI. Một mục thường trỏ tới file `.efi` trên EFI System Partition, nhưng device path đầy đủ và loader được chọn phụ thuộc cấu hình máy. OS loader được chọn sẽ chuẩn bị rồi khởi động kernel Linux.

Bootloader không phải kernel. Nó chuẩn bị môi trường để kernel bắt đầu, nhưng không quản lý process user sau khi hệ thống đã lên. Menu có thể giữ nhiều kernel và bộ tham số, cho phép sửa lệnh tạm thời hoặc chuyển sang hệ điều hành khác. Loader phải tìm được ảnh kernel trước khi các driver của Linux có thể tiếp quản việc đọc ổ đĩa.

### Vì sao bootloader có đường đọc riêng?

Linux kernel cần driver để đọc thiết bị lưu trữ, nhưng driver ấy chưa thể chạy cho đến khi kernel đã được nạp vào bộ nhớ. Bootloader giải quyết vòng phụ thuộc này bằng đường đọc ban đầu của firmware và khả năng đọc riêng của chính nó. Trên UEFI, firmware có thể mở file boot qua các giao thức file/block mà nền tảng hỗ trợ; sau khi GRUB chạy, các module filesystem của GRUB giúp nó tìm kernel và initramfs. Đây là mã đọc riêng của firmware hoặc GRUB, không phải driver Linux. GRUB thường chỉ cần đọc dữ liệu boot; nó không thay thế các driver đầy đủ mà kernel dùng sau khi khởi động.

Trong mô hình PC mà sách mô tả, firmware cho bootloader đọc block bằng **LBA** (*Logical Block Addressing*): mỗi block được gọi theo số hiệu logic, không cần bootloader tự điều khiển chi tiết phần cứng của ổ. Sách nhận xét đường đọc này đơn giản nhưng chậm hơn driver riêng của kernel. Đó là so sánh trong mô hình của sách, không phải một mức hiệu năng chung cho mọi firmware và thiết bị hiện nay.

Giả sử ESP dùng FAT, còn `/boot` là ext4:

| Chặng | Ai đọc dữ liệu? | Việc cần làm |
| --- | --- | --- |
| Firmware UEFI | Giao thức file của firmware | Đọc ứng dụng GRUB `.efi` từ ESP. Firmware chuẩn hóa hỗ trợ filesystem EFI dựa trên FAT; điều này không có nghĩa nó đọc được mọi filesystem Linux. |
| Bootloader GRUB | Module filesystem của GRUB | Đọc `/boot/vmlinuz` và initramfs từ ext4. Module `ext2` của GRUB hỗ trợ ext2, ext3 và ext4; nó khác driver ext4 của Linux. |
| Kernel và initramfs | Driver Linux tích hợp sẵn hoặc có trong initramfs | Sau khi kernel đã chạy, các driver này tiếp quản I/O và giúp tìm root filesystem thật. |

Trace này giả sử GRUB đã có module cần thiết và các file nằm đúng đường dẫn. Nếu kernel nằm trên filesystem mà bootloader không đọc được, việc Linux có driver cho filesystem đó không giúp ích ở bước này: kernel chưa chạy để dùng driver ấy.

GRUB có cách gọi và đánh địa chỉ thiết bị riêng; chữ `root` trong cấu hình GRUB có thể chỉ nơi GRUB tìm file kernel, còn tham số Linux `root=` chỉ filesystem mà kernel phải mount làm `/`. Chúng là hai khái niệm khác nhau dù cùng dùng tên `root`. GRUB là một OS loader; firmware interface và loader cụ thể có thể khác theo nền tảng và bản phân phối.

### Các đường khởi động Linux trên UEFI

Danh sách ở §5.4.2 của sách có nhiều tên, nhưng chúng không cùng làm một việc. Đặt từng cái vào đúng tầng sẽ giúp ta chọn đường boot và lần lỗi chính xác hơn:

| Thành phần | Nó làm gì? | Điều cần biết |
| --- | --- | --- |
| **GRUB** | OS loader đa năng: có thể chọn kernel, tham số, initramfs hoặc hệ điều hành khác. | Có thể chạy trên BIOS hoặc UEFI. GRUB có mã riêng để đọc filesystem và nạp các file cần cho kernel; khả năng đó khác với driver Linux. |
| **systemd-boot** | Boot manager gọn cho UEFI, hiện menu và chọn một boot entry. | Chỉ hỗ trợ UEFI. Entry, kernel, initramfs và EFI image thường phải nằm trên ESP hoặc XBOOTLDR. Để chạy trực tiếp kernel như EFI image, kernel cần được build với `CONFIG_EFI_STUB`. |
| **EFI stub** | Một phần được build cùng kernel, giúp firmware UEFI thực thi kernel như chương trình EFI. | Đây là cách để firmware khởi chạy kernel mà không cần một EFI bootloader thông thường. Nó không tự tạo một menu nhiều entry như systemd-boot; phải cung cấp tham số và initramfs theo đường mà firmware, kernel và cấu hình boot hỗ trợ. |
| **coreboot** | Firmware khởi tạo phần cứng rồi chuyển quyền cho một payload. | Không phải boot manager cùng tầng với GRUB hay systemd-boot. Payload mới quyết định cách tìm và khởi chạy hệ điều hành; payload có thể là GRUB, một môi trường EFI, hoặc cấu hình nhúng kernel trực tiếp. |

Sách cũng liệt kê LILO và ELILO, SYSLINUX, LOADLIN, cùng efilinux. Mỗi tên đại diện cho một cách dùng hoặc nền tảng riêng: ELILO hướng tới UEFI, SYSLINUX cấu hình được cho nhiều loại filesystem, LOADLIN khởi chạy kernel từ MS-DOS, còn efilinux được viết như mẫu tham khảo cho bootloader UEFI. Đây là phần đọc danh sách của sách; khi chọn một đường boot để học hoặc vận hành máy hiện nay, trước hết hãy xác định firmware là BIOS hay UEFI, thành phần nào đọc được nơi chứa kernel, và cần menu/chọn hệ điều hành ở tầng nào.

Sách nêu ba lý do người ta chọn bootloader khác: cấu hình đơn giản hơn, tốc độ, hoặc chức năng chuyên biệt. Đó là các mục tiêu tùy trường hợp, không phải kết luận rằng một bootloader luôn nhanh hơn hay phù hợp hơn mọi hệ thống.

Nhiều distro tạo `grub.cfg` từ các file cấu hình và script khác; sửa trực tiếp file được sinh có thể bị ghi đè. Dùng quy trình cấu hình của distro rồi tạo lại cấu hình theo tài liệu của phiên bản đang chạy.

## File EFI và boot entry là hai thứ riêng

UEFI lưu các lựa chọn khởi động trong NVRAM. `BootOrder` cho biết thứ tự firmware thử; mỗi `Boot####` là một lựa chọn có device path tới thiết bị và file UEFI; `BootCurrent` cho biết lựa chọn đã dùng ở lần boot này. Vì vậy, có file `GRUBX64.EFI` trên ESP chưa chứng minh firmware có entry trỏ tới nó. Ngược lại, entry có thể tồn tại nhưng trỏ tới đường dẫn không còn đúng.

ESP là phân vùng FAT mà firmware có thể đọc. Trên đĩa, loader thường nằm dưới thư mục `EFI/<nhà-cung-cấp>/`, chẳng hạn thư mục riêng của hệ điều hành hoặc nhà sản xuất máy. Các loader có thể cùng tồn tại trên một ESP; Boot Manager vẫn cần một boot option trỏ tới file cụ thể. Thư mục và file là cấu trúc trên filesystem, còn `Boot####` là lựa chọn lưu trong NVRAM.

Để điều tra từ Linux đang chạy, `efibootmgr -v` đọc entry, thứ tự và đường dẫn chi tiết; `lsblk -f` cùng `findmnt` giúp xác định ESP đang mount ở đâu. Nếu cần cài hoặc sửa bootloader, dùng quy trình của bản phân phối: việc cài file EFI vào ESP và tạo NVRAM entry là hai bước có thể độc lập, và công cụ/package của distro quyết định cách thực hiện an toàn.

## BIOS và MBR: GRUB khởi động qua nhiều giai đoạn

Máy dùng BIOS không mở file `.efi` như UEFI. BIOS đọc sector khởi động đầu tiên của đĩa (thường là sector 512 byte) và chạy đoạn mã nhỏ của GRUB. Đoạn này chưa hiểu filesystem; khi cài, GRUB ghi vị trí của phần ảnh kế tiếp để nó nạp `core.img`. `core.img` mang các chức năng nền tảng để GRUB bắt đầu đọc đĩa, filesystem và cấu hình, sau đó mới nạp thêm module cần thiết, hiện menu và đọc `grub.cfg`.

Với bảng phân vùng MBR, `core.img` thường được nhúng vào khoảng trống giữa MBR và phân vùng đầu tiên. Vì khoảng đó không thuộc filesystem hay partition nào, công cụ khác có thể ghi đè nó. Trên GPT khởi động bằng BIOS, GRUB có thể dùng một **BIOS Boot Partition** riêng để chứa phần ảnh này. Đây là vùng dành cho mã GRUB, không phải ESP và không phải filesystem `/boot`; không tự format hay lưu file dữ liệu vào đó. GNU GRUB mô tả luồng `boot.img` → sector đầu của core image → phần còn lại của `core.img` trong [tài liệu image của GRUB](https://www.gnu.org/software/grub/manual/grub/html_node/Images.html), và cách đặt core image trong [tài liệu cài đặt BIOS](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html).

BIOS còn có thể khởi chạy `core.img` như một file trong filesystem thường. Bootstrap ở sector đầu không đọc được filesystem, nên lúc cài GRUB ghi sẵn danh sách block của file để bootstrap đọc thẳng các sector đó. Nếu một tính năng filesystem hoặc công cụ kiểm tra/sửa filesystem chuyển file sang block khác, danh sách cũ không còn trỏ đúng tới core image và GRUB có thể dừng trước khi đọc được cấu hình. Cách dự phòng này còn yêu cầu filesystem `/boot` ở cùng đĩa mà BIOS khởi động; nếu khác đĩa, bootstrap phải đoán số ổ BIOS. GNU GRUB xem đây là cách mong manh và [khuyến nghị ưu tiên vùng nhúng hoặc BIOS Boot Partition riêng](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html) khi có thể. UEFI khác ở điểm firmware có đường đọc filesystem để mở file `.efi`; nó không cần bootstrap BIOS dùng block list.

Điểm khác với UEFI nằm ở chặng đầu: BIOS chạy mã khởi động theo sector; UEFI đọc một ứng dụng `.efi` như file trên ESP. Cả hai con đường sau đó vẫn cần một loader tìm cấu hình, nạp kernel và chuyển quyền điều khiển. Vì vậy, một máy GPT vẫn có thể khởi động bằng BIOS, và BIOS Boot Partition không thể thay cho ESP trên máy UEFI.

### Theo dấu một lần GRUB khởi động

Chuỗi chín bước trong sách có thể đọc như một lần bàn giao quyền điều khiển. Tên file và cách đặt các phần của GRUB thay đổi giữa BIOS và UEFI, nhưng câu hỏi chẩn đoán vẫn giống nhau: chặng nào đã chạy, và chặng kế tiếp đã nhận được dữ liệu gì?

| Chặng | Điều vừa xảy ra | Điều đó cho biết gì? |
| --- | --- | --- |
| 1. Firmware khởi tạo máy | Firmware khởi tạo phần cứng rồi chọn thiết bị hoặc boot option theo thứ tự của nó. | Ở UEFI, xem `BootOrder` và `Boot####`; ở BIOS, xác định đĩa được thử trước. |
| 2. Mã khởi động bắt đầu chạy | BIOS chạy bootstrap ở sector khởi động; UEFI mở ứng dụng `.efi` theo device path. | Hai firmware vào bootloader bằng hai loại đầu vào khác nhau. |
| 3. Phần GRUB còn lại được nạp | Với BIOS, bootstrap tìm và nạp core image; với UEFI, firmware có thể chạy ảnh GRUB như một file EFI. | Nếu tới GRUB prompt hoặc menu, firmware đã bàn giao tới một phần của GRUB; điều đó chưa chứng minh kernel đã chạy. |
| 4. GRUB khởi tạo khả năng đọc | Core và các module cần thiết giúp GRUB truy cập đĩa, filesystem và cấu hình. | Lỗi đọc filesystem ở đây thuộc đường đọc của GRUB; driver Linux chưa thể giúp vì kernel chưa nhận quyền. |
| 5. GRUB tìm cấu hình | GRUB xác định nơi chứa cấu hình và đọc `grub.cfg`. | Cấu hình có thể nằm ở phân vùng hoặc đường dẫn khác với nơi đặt ảnh loader. |
| 6. Menu chờ lựa chọn | GRUB hiện các entry; người dùng có thể chọn hoặc sửa tạm một entry. | Sửa từ menu chỉ áp dụng cho lần boot đó, trừ khi thay nguồn cấu hình rồi sinh lại file. |
| 7. Cấu hình được thực thi | Sau lựa chọn hoặc timeout, GRUB diễn giải các lệnh trong entry. | Một menu hiện ra chưa có nghĩa entry đã chạy thành công. |
| 8. File và module cần thiết được nạp | GRUB có thể nạp thêm module, kernel và initramfs từ nơi nó đọc được. | Thiếu module hoặc sai đường dẫn có thể làm quá trình dừng trước khi có log kernel. |
| 9. Quyền được chuyển cho kernel | Các lệnh boot của GRUB khởi chạy kernel với tham số đã chọn; initramfs được truyền nếu cấu hình có dùng. | Khi đã thấy log kernel, lần điều tra chuyển sang command line, driver, initramfs và việc tìm root thật. |

Ví dụ: firmware chọn đúng entry và menu GRUB hiện ra, nhưng sau khi chọn Linux không có dòng log kernel. Ta biết firmware đã chạy được GRUB, nhưng chưa có bằng chứng GRUB đã đọc đúng cấu hình, tìm thấy kernel hoặc chuyển quyền thành công. Nếu log kernel đã xuất hiện rồi máy dừng vì không tìm thấy root, lỗi nằm sau bàn giao cho kernel; cần xem `root=`, driver và initramfs trước khi sửa NVRAM hay cài lại GRUB.

## GRUB tìm và tạo cấu hình boot ra sao?

Trong menu GRUB, nhấn `e` thường cho phép sửa tạm lệnh của mục đang chọn trước một lần boot; thay đổi đó không tự lưu thành cấu hình bền vững. Từ dấu nhắc GRUB, `ls` có thể liệt kê đĩa, phân vùng hoặc nội dung filesystem; `ls -l` có thể cho thấy UUID nếu GRUB đọc được filesystem. Tên như `(hd0,msdos1)` phụ thuộc cách GRUB thấy thiết bị, nên tìm theo UUID thường giúp tránh đoán sai ổ. Lệnh `set` cho biết biến GRUB hiện tại; `$root` và `$prefix` lần lượt giúp lần theo nơi tìm file boot và thư mục hỗ trợ/cấu hình.

Ví dụ sau minh họa cách kiểm tra filesystem trước khi sửa cấu hình. Tên thiết bị và `BOOT_UUID` là placeholder; lệnh ở đây chỉ dò và liệt kê:

```text
grub> ls
(hd0) (hd0,gpt1) (hd0,gpt2)
grub> search --fs-uuid --set=root BOOT_UUID
grub> echo $root
hd0,gpt2
grub> ls ($root)/
```

File `grub.cfg` thường là các lệnh mà GRUB sẽ đọc lúc boot, chẳng hạn `search`, `insmod`, `linux` và `initrd`. Trên nhiều distro, `grub-mkconfig` dựng file này trong Linux đang chạy từ cấu hình distro và script sinh menu; GRUB không chạy các script shell trong `/etc/grub.d` lúc boot. Đó là hai giai đoạn khác nhau: công cụ user space tạo cấu hình, rồi GRUB diễn giải cấu hình ở lần khởi động sau. Tên lệnh, đường dẫn và cách thêm menu tùy distro; thường nên sửa nguồn cấu hình theo hướng dẫn của distro, rồi dùng lệnh chính distro cung cấp để sinh lại file. GNU GRUB mô tả [cách xử lý cấu hình đơn giản](https://www.gnu.org/software/grub/manual/grub/html_node/Simple-configuration.html) và [lệnh tạo `grub.cfg`](https://www.gnu.org/software/grub/manual/grub/html_node/Invoking-grub_002dmkconfig.html).

Tạo lại `grub.cfg` không giống cài GRUB lên thiết bị boot. Một thao tác cập nhật cấu hình chỉ thay các lệnh/menu được GRUB đọc; cài loader lại có thể đặt ảnh boot ở vị trí khác hoặc cập nhật thông tin firmware. Bản cài còn phụ thuộc máy khởi động bằng BIOS hay UEFI, kiến trúc, đĩa đích, thư mục `/boot` của hệ cần sửa và—với UEFI—điểm mount ESP. Nếu sửa một đĩa ngoài từ live system, các đường dẫn phải chỉ tới hệ trên đĩa đích chứ không phải `/boot` của live system. Khi máy không vào kernel, trước tiên xác định GRUB đang đọc đúng phân vùng và `grub.cfg` nào; đừng mặc định rằng cần cài lại loader.

## Secure Boot xác thực từng chặng

Khi Secure Boot bật, firmware kiểm tra ứng dụng UEFI trước khi chạy. Theo image-validation policy của UEFI, `db` chứa chữ ký hoặc hash được phép; `dbx` chứa chữ ký/hash bị cấm hoặc đã bị thu hồi. Image không khớp `db`, hoặc bị `dbx` chặn, sẽ không được khởi chạy; firmware có thể thử boot option tiếp theo. Nền tảng còn có thể áp dụng policy riêng, nên chi tiết phụ thuộc thiết bị và distro.

`PK` và `KEK` quản lý quyền thay đổi cấu hình tin cậy; chúng không phải danh sách image được chạy trực tiếp. `PK` thiết lập quan hệ chủ sở hữu nền tảng, còn `KEK` cho phép cập nhật các database chữ ký như `db` và `dbx`. Phân biệt hai việc: ai được thay trust store, và image nào được phép chạy theo trust store hiện tại.

Sau khi firmware xác thực loader đầu tiên, distro có thể tiếp tục xác thực các chặng bằng khóa được nhúng hoặc được nạp riêng. Một luồng thường gặp là firmware → `shim` → GRUB của distro → kernel đã ký → module kernel đã ký. Cách đóng gói và khóa cụ thể không giống nhau giữa các distro; chẳng hạn RHEL 10 mô tả `shim` xác thực GRUB/kernel, rồi kernel kiểm tra module theo keyring của nó. Vì thế lỗi “Security Violation” có thể phát sinh ở nhiều chặng khác nhau, không chỉ ở firmware.

Secure Boot xác thực một phần đường chạy mã lúc boot; nó không mã hóa filesystem, không bảo vệ dữ liệu đang nằm trên đĩa và không chứng minh phần mềm đã được ký là không có lỗi. Nếu tự build kernel hoặc module, cần biết chính sách chữ ký của distro và enroll/đưa khóa vào đúng trust store mà chặng tương ứng kiểm tra.

Ta có thể tắt Secure Boot trong firmware để thử một bootloader tự build chưa được tin cậy. Đổi lại, firmware không còn kiểm tra chữ ký cho đường boot ấy. Sách cảnh báo lựa chọn này có thể làm dual-boot với Windows không hoạt động. Với máy hiện nay, không nên hiểu câu đó thành quy tắc cho mọi bản Windows: Microsoft nói yêu cầu nâng cấp lên Windows 11 là firmware UEFI có khả năng Secure Boot; trang hỗ trợ cũng cho phép tạm tắt để xử lý một số vấn đề và khuyên bật lại sau đó. Vì vậy, “máy hỗ trợ Secure Boot”, “Secure Boot đang bật” và “chính sách của hệ điều hành hoặc đơn vị quản lý máy” là ba thông tin khác nhau. Hành vi thực tế còn phụ thuộc firmware và cấu hình boot của máy.

## Chainload bộ nạp của hệ điều hành khác

Chainloading là để GRUB chuyển quyền điều khiển cho bootloader khác thay vì tự nạp kernel của hệ đó. Đích phải đúng loại với đường boot: trên UEFI, GRUB nạp một `.efi` application, thường nằm trên ESP; trên BIOS/MBR, GRUB có thể nạp boot code ở sector đầu của một partition, chẳng hạn bằng lệnh `chainloader +1`. Loader được gọi tiếp sẽ tự đọc cấu hình và tiếp tục khởi động hệ điều hành. Hai cách này không dùng cùng một định dạng đích.

Với đường UEFI, chainloading vẫn là nạp một UEFI image nên phải đáp ứng trust policy của Secure Boot; nó không bỏ qua kiểm tra chữ ký. Với đường BIOS/MBR, lỗi thường cần kiểm tra partition đích có boot code và GRUB có đọc đúng đĩa/phân vùng không. Khi điều tra, trước hết xác định loại firmware và kiểu loader đích; sau đó kiểm tra đúng file `.efi` hoặc boot sector tương ứng.

## Kernel và initial RAM filesystem

Kernel khởi tạo bộ nhớ, CPU, interrupt, driver và các subsystem cần thiết. Để tìm root filesystem, kernel có thể cần module hoặc công cụ chưa có trên root disk ban đầu. **initramfs** cung cấp một filesystem tạm trong RAM với driver/script cần để khám phá thiết bị, mở mã hóa/RAID/LVM nếu cấu hình, rồi chuyển root sang filesystem thật.

Nếu kernel không tìm được root device, lỗi có thể nằm ở boot parameter, driver, UUID, initramfs hoặc cấu hình storage. Dòng log console thường giúp xác định bước cuối thành công.

Kernel command line hiện tại nằm ở `/proc/cmdline`. `journalctl -k` xem log kernel của lần boot hiện tại; `journalctl -k -b -1` thường xem lần boot trước nếu journal lưu log persistent. Nếu không có systemd-journald, `dmesg` hoặc log kernel của distro có thể cung cấp thông tin tương tự.

## PID 1 và user space

Nếu initramfs có `/init`, kernel chạy chương trình đó với PID 1 ngay trong môi trường tạm. Sau khi tìm và mount root thật, nó có thể chuyển root rồi `exec` init của hệ thống, giữ nguyên PID 1. Khi không dùng initramfs có `/init`, kernel có thể mount root rồi chạy init trực tiếp. Trên nhiều distro hiện đại, init cuối cùng là systemd; hệ thống khác có thể dùng init khác. PID 1 tiếp tục khởi chạy dịch vụ và quản lý vòng đời chúng. Xem [tài liệu initramfs của kernel](https://docs.kernel.org/filesystems/ramfs-rootfs-initramfs.html).

Nếu init không chạy hoặc thoát không đúng, hệ thống có thể dừng ở emergency shell hoặc kernel panic tùy lỗi. Vì PID 1 chịu trách nhiệm đặc biệt, hành vi signal và dọn dẹp của nó có quy tắc riêng.

## Cách điều tra lỗi boot

1. Xác định lỗi trước hay sau khi bootloader khởi chạy kernel.
2. Ghi lại thông báo kernel và kernel command line.
3. Kiểm tra root device, UUID, driver và initramfs.
4. Nếu tới user space, xem trạng thái unit/init và journal.
5. Thay từng yếu tố có thể đảo lại, tránh chỉnh partition/bootloader khi chưa có bản sao cấu hình.

Boot có nhiều tầng; “màn hình đen” chưa chỉ ra tầng nào hỏng. Distro và firmware khác nhau, nên hướng dẫn sửa cụ thể cần dựa trên log và layout máy.

### Dùng triệu chứng để xác định chặng boot

Giả sử firmware hiện menu GRUB, kernel bắt đầu in log, rồi máy dừng ở shell của initramfs với thông báo đang chờ root device. Điều đó cho biết bootloader đã chuyển quyền cho kernel và early userspace đã chạy; chưa có bằng chứng root filesystem thật đã được tìm thấy hay mount. Nếu shell đúng là của initramfs, `/init` trong môi trường tạm có thể đang giữ PID 1, còn init của hệ thống cài đặt chưa nhất thiết được chạy. Vì vậy đừng vội kết luận systemd service làm boot thất bại hoặc cài lại GRUB.

Từ shell đó, xem `/proc/cmdline` để biết lần boot này đang tìm root nào; sau đó kiểm tra thiết bị có được phát hiện không, và ảnh initramfs có driver/công cụ cần để mở khóa hoặc dựng LVM hay không. UUID sai và thiết bị chưa xuất hiện là hai lỗi khác nhau. Rescue image cũng khác nhau về công cụ có sẵn. Bài [kernel, initramfs và chuyển sang root thật](/vi/notes/operating-system/linux-kernel-boot-and-initramfs/) lần theo các nhánh này chi tiết hơn.

**Tự kiểm tra:** shell initramfs xuất hiện sau log kernel có chứng minh `/sbin/init` của root thật đã chạy không? **Không.** Kernel có thể đã chạy `/init` tạm trong initramfs làm PID 1, nhưng còn phải tìm và mount root thật rồi mới chuyển sang init của hệ thống.

## Tóm tắt

- Firmware chọn và khởi chạy bootloader.
- Bootloader nạp kernel cùng tham số và có thể truyền initramfs.
- Kernel khởi tạo driver/subsystem; initramfs giúp tìm và mount root.
- Kernel khởi chạy PID 1 để đưa user space lên.
- Lỗi boot cần định vị theo tầng từ firmware tới init.

## Tự kiểm tra

**GRUB là thành phần quản lý dịch vụ sau khi Linux boot xong?** Không; nó là bootloader.

**initramfs là root filesystem lâu dài?** Thường không; đó là môi trường tạm hỗ trợ boot tới root thật.

**PID 1 luôn là systemd?** Không; tùy hệ thống.

**UEFI Boot Manager có phải là Linux bootloader hoặc kernel không?** Không. Nó là thành phần firmware chọn và nạp UEFI driver/ứng dụng; một OS loader có thể nhận quyền tiếp theo, rồi mới nạp kernel.

**systemd-boot và EFI stub có phải là hai tên cho cùng một bootloader không?** Không. systemd-boot là boot manager hiện menu và chọn entry; EFI stub là phần của kernel giúp firmware UEFI khởi chạy kernel như một EFI image.

**coreboot có tự thay GRUB đọc kernel từ đĩa không?** Không nhất thiết. coreboot chủ yếu khởi tạo phần cứng và chạy payload; khả năng đọc boot media phụ thuộc payload được chọn.

**File `.efi` còn trên ESP nhưng không có trong menu firmware chứng minh điều gì?** Chưa đủ kết luận file hỏng. NVRAM entry hoặc thứ tự boot có thể không trỏ tới file đó.

**Secure Boot bật có đồng nghĩa dữ liệu trên disk đã mã hóa không?** Không. Secure Boot kiểm tra việc nạp code theo trust policy; mã hóa dữ liệu là cơ chế khác.

**Máy báo UEFI và có khả năng Secure Boot, nhưng trạng thái Secure Boot là Off. Điều đó tự nó chứng minh Windows 11 không thể khởi động?** Không. Khả năng hỗ trợ Secure Boot và việc tính năng đang bật là hai điều khác nhau. Trạng thái Off cho biết firmware hiện không áp dụng bước kiểm tra ấy; nó không tự kết luận khả năng khởi động của mọi cấu hình Windows.

**Linux có driver ext4 nhưng GRUB không có module đọc ext4; kernel nằm trên `/boot` ext4. Kernel có tự đọc được file của chính nó không?** Không. GRUB phải đọc và nạp kernel trước; driver ext4 của kernel chỉ chạy sau khi kernel được khởi động. Cần đặt file ở nơi loader đọc được hoặc cung cấp module phù hợp cho loader.

**Nếu filesystem di chuyển các block của file `core.img` trên đường boot BIOS, bootstrap có tự tìm lại file không?** Không. Bootstrap dùng block list đã ghi lúc cài, không đọc filesystem để tra lại tên file. Danh sách cũ có thể trỏ sai; đó là lý do GNU GRUB xem cách cài này là mong manh và ưu tiên vùng nhúng hoặc BIOS Boot Partition riêng.

**Chainloading có bỏ qua Secure Boot trên UEFI không?** Không. UEFI image tiếp theo vẫn phải vượt qua trust policy của firmware hoặc tầng xác thực phía sau.

## Đọc tiếp

Trên hệ dùng systemd, PID 1 quản lý unit và thứ tự dịch vụ như thế nào? Xem bài kế tiếp.

## Nguồn

- *How Linux Works*, ấn bản 3, §5.8.1–§5.8.3 (trang in 132–135), cho luồng GRUB nhiều giai đoạn, chín bước bàn giao từ firmware đến kernel, vùng nhúng và BIOS Boot Partition.
- [GNU GRUB manual 2.14: simple configuration](https://www.gnu.org/software/grub/manual/grub/html_node/Simple-configuration.html), [grub-mkconfig](https://www.gnu.org/software/grub/manual/grub/html_node/Invoking-grub_002dmkconfig.html) và [GRUB installation](https://www.gnu.org/software/grub/manual/grub/html_node/Installation.html) mô tả cấu hình nguồn, lệnh sinh `grub.cfg` và việc cài loader.
- *Inside the Machine*, chương 2, “Excursus: Booting Up” (trang in 34; PDF 56), giới thiệu bước bàn giao từ nền tảng sang OS loader; bài này trình bày luồng UEFI Boot Manager đang dùng trên PC và server hiện nay.
- [UEFI Specification 2.11: Boot Manager](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html) mô tả Boot Manager, `BootOrder`, `Boot####` và `BootCurrent`; [UEFI Specification 2.11: Secure Boot and Driver Signing](https://uefi.org/specs/UEFI/2.11/32_Secure_Boot_and_Driver_Signing.html) mô tả `PK`, `KEK`, `db`/`dbx` và image validation.
- *How Linux Works*, ấn bản 3, §5.6 (trang in 130–131), nói về loader có chữ ký, chuỗi `shim` và đánh đổi khi tắt Secure Boot. Hướng dẫn hiện hành của Microsoft về [Windows 11 và Secure Boot](https://support.microsoft.com/en-us/windows/security/devicesecurity/windows-11-and-secure-boot) phân biệt khả năng hỗ trợ với trạng thái đang bật và mô tả việc tạm tắt.
- *How Linux Works*, ấn bản 3, §5.4 (trang in 121–122), giải thích vì sao bootloader cần truy cập ổ đĩa và filesystem trước khi kernel có driver. [UEFI Specification 2.11: Boot Manager](https://uefi.org/specs/UEFI/2.11/03_Boot_Manager.html) và [Media Access protocols](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) mô tả đường đọc file/block của firmware; [GNU GRUB 2.14 `ext2` module](https://www.gnu.org/software/grub/manual/grub/html_node/ext2_005fmodule.html) ghi rõ khả năng đọc ext2/3/4.
- *How Linux Works*, ấn bản 3, §5.4.2 (trang in 123; PDF 149), liệt kê GRUB, LILO/ELILO, SYSLINUX, LOADLIN, systemd-boot, coreboot, EFI stub và efilinux; phần này giữ lại chức năng mà sách nêu, đồng thời phân biệt loader, boot manager, thành phần kernel và firmware. Tài liệu hiện hành của [systemd-boot](https://www.freedesktop.org/software/systemd/man/latest/systemd-boot.html), [Linux EFI boot stub](https://docs.kernel.org/admin-guide/efi-stub.html) và [coreboot FAQ](https://doc.coreboot.org/getting_started/faq.html) xác nhận các giới hạn và ranh giới tầng được mô tả ở trên.
- [UEFI Specification 2.11: System Partition and Directory Structure](https://uefi.org/specs/UEFI/2.11/13_Protocols_Media_Access.html) mô tả filesystem FAT và thư mục `EFI` trên system partition.
- [efibootmgr README](https://github.com/rhboot/efibootmgr/blob/main/README.md) mô tả cách xem cài đặt Boot Manager từ Linux. [GNU GRUB manual 2.14: chainloader](https://www.gnu.org/software/grub/manual/grub/html_node/chainloader.html), [GRUB images](https://www.gnu.org/software/grub/manual/grub/html_node/Images.html) và [BIOS installation](https://www.gnu.org/software/grub/manual/grub/html_node/BIOS-installation.html) mô tả chuyển quyền, bootstrap, core image và vì sao lưu core thành file rồi dùng block list là cách dự phòng mong manh; [RHEL 10 Secure Boot documentation](https://docs.redhat.com/en/documentation/red_hat/enterprise_linux/10/html/managing_monitoring_and_updating_the_kernel/signing-a-kernel-and-modules-for-secure-boot) là ví dụ theo distro, không phải quy tắc chung cho mọi Linux.
