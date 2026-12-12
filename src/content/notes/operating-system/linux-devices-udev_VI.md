---
title: "Thiết bị trong Linux: /dev, sysfs và udev"
category: "Operating System"
tags: ["linux", "devices", "udev", "kernel"]
description: "Phân biệt device node với thiết bị vật lý, khám phá sysfs và cách udev phản ứng với sự kiện thiết bị."
updated: 2026-10-29
translationKey: "operating-system/linux-devices-udev"
---

Trong Linux, nhiều thiết bị xuất hiện dưới dạng đường dẫn trong `/dev`, nhưng file ở đó không phải bản thân phần cứng. Device node là một giao diện có kiểu để kernel định tuyến thao tác tới driver tương ứng. `/dev` cho biết chương trình có thể gọi vào đâu; `/sys` cho biết kernel đang mô tả thiết bị và quan hệ của nó như thế nào.

## Device file và major/minor number

Device node có device type cùng major/minor number. Các số này giúp kernel định tuyến thao tác tới giao diện driver và đối tượng thiết bị; đừng xem major/minor là serial number toàn cục hay lời giải thích đầy đủ cho mọi thiết bị hiện đại. Tên như `/dev/sda` hay `/dev/nvme0n1` là quy ước quan sát phổ biến, không đảm bảo mọi máy dùng cùng tên/thứ tự.

Trong mô hình device-number truyền thống, **major** chọn vùng số đã đăng ký cho một giao diện thiết bị; **minor** chọn số thiết bị hoặc endpoint bên trong vùng đó. Kernel hỗ trợ cấp major động, nên không suy ra thiết bị chỉ từ tên file hay nhớ một con số cố định. Node là pathname trỏ tới một cặp số đã đăng ký, không phải bản thân thiết bị.

### `mknod` tạo node, không tạo phần cứng

Cú pháp cho node thiết bị là `mknod PATH b|c MAJOR MINOR`; FIFO dùng `mknod PATH p` và không truyền major/minor. Lệnh tạo một entry đặc biệt trong filesystem. Nó không phát hiện thiết bị, nạp driver hay xác minh rằng cặp số thuộc thiết bị ta định dùng. Trên Linux, tạo node thiết bị thường cần quyền `CAP_MKNOD`.

Ví dụ an toàn để thấy ý nghĩa của cặp số là `mknod /tmp/null-copy c 1 3`: trên Linux, `1:3` là giao diện `/dev/null`, nên node mới chỉ là một tên khác cho cùng thiết bị giả; nó không tạo một “null device” mới. Xóa node thử sau khi đọc xong. Đừng chép số `8 1` trong ví dụ `/dev/sda1` của sách sang máy khác: số thiết bị phụ thuộc hệ thống và driver, còn ghi nhầm vào node block có thể tác động lên dữ liệu thật.

Trên Linux thông thường, hiếm khi cần tự tạo node: `devtmpfs` cung cấp node cơ bản khi kernel phát hiện thiết bị, rồi udev áp chính sách quyền và tạo symlink ổn định. `mknod` hữu ích để hiểu mối nối giữa pathname và device number, hoặc trong môi trường khởi động/cứu hộ tối giản khi cặp số đã được xác nhận.

Một số thiết bị có tên ổn định hơn qua UUID, serial hoặc symlink do udev tạo. Script quản trị không nên mặc định ổ USB luôn là `/dev/sdb`; thứ tự phát hiện có thể thay đổi.

Không phải mọi thiết bị đều có node trong `/dev`: card mạng thường được dùng qua giao diện socket và tên interface như `eth0` hoặc `enp3s0`, chứ không được mở như `/dev/...`. Vì vậy, `/dev` là một phần của giao diện thiết bị Linux, không phải danh sách đầy đủ mọi phần cứng.

Khi đọc `ls -l /dev/...`, ký tự đầu cho biết loại entry: `b` block device, `c` character device, `p` named pipe/FIFO, `s` socket. FIFO và socket là điểm IPC, không phải phần cứng.

### Character device và block device

Character device thường cung cấp luồng byte hoặc thao tác đặc thù; terminal và cổng nối tiếp là ví dụ. Block device cung cấp giao diện lưu trữ theo block/sector và cho phép truy cập theo vùng, như disk hoặc một số thiết bị flash. Đây là cách phân loại giao diện kernel, không phải nói một thiết bị vật lý chỉ có thể làm đúng một việc. Không phải mọi thiết bị đều có device node: card mạng thường dùng network interface và socket API.

Ba pseudo-device cho thấy một node có thể có hành vi riêng thay vì lưu file thông thường:

- `/dev/null`: đọc trả EOF; dữ liệu ghi vào bị bỏ.
- `/dev/zero`: đọc trả các byte 0; dữ liệu ghi vào bị bỏ.
- `/dev/full`: đọc trả byte 0; ghi thất bại với lỗi “no space left on device”, hữu ích để kiểm tra code xử lý disk-full.

`dd` chép dữ liệu theo block. `if=` chọn nguồn, `of=` chọn đích, `bs=` đặt block size, `count=` giới hạn số block và `skip=` bỏ qua block đầu vào. Ví dụ an toàn là tạo file thử từ `/dev/zero`:

```sh
dd if=/dev/zero of=sample.bin bs=1024 count=1
```

`of=` trên file đã có thể cắt file đó trước khi ghi. Cùng lệnh với `of=/dev/sdX` có thể ghi đè dữ liệu thiết bị; luôn kiểm tra đích chính xác và không thử trên disk thật.

### Terminal thật, terminal ảo và pseudoterminal

Kernel cung cấp giao diện terminal thống nhất. Terminal ảo như `/dev/tty1` gắn với một virtual console; pseudoterminal như `/dev/pts/0` mô phỏng giao diện terminal bằng phần mềm, thường được dùng bởi cửa sổ terminal đồ họa hoặc SSH. `/dev/tty` là tên tham chiếu đến controlling terminal của tiến trình hiện tại, nếu tiến trình có terminal điều khiển. Một tiến trình chạy nền có thể không có terminal.

Một **PTY** không phải là riêng cửa sổ terminal. Nó là cặp hai đầu character device nối hai chiều: `master` và `slave`. Trên Linux, mở `/dev/ptmx` cấp một đầu master; đầu slave tương ứng xuất hiện dưới `/dev/pts/N`. `/dev/pts` là filesystem chuyên dụng do kernel cung cấp. Terminal emulator giữ đầu master; shell hoặc chương trình tương tác dùng đầu slave như một terminal bình thường. Vì vậy ứng dụng có thể đọc và ghi qua giao diện terminal dù không nối trực tiếp với bàn phím hay màn hình vật lý.

Theo dõi một lần gõ lệnh:

1. Terminal emulator chuyển phím `h`, `i`, `Enter` thành byte rồi ghi vào đầu master.
2. Giao diện terminal của kernel xử lý các byte theo cấu hình `termios`. Khi bật **canonical mode** (`ICANON`), input thường được giữ đến dấu xuống dòng rồi mới sẵn sàng cho `read` ở đầu slave; nếu bật echo, ký tự được gửi ngược lại để terminal emulator hiển thị.
3. Shell ghi prompt hoặc kết quả ra đầu slave. Terminal emulator đọc các byte đó ở đầu master và vẽ chúng lên màn hình.

Thiết lập `ISIG` độc lập với `ICANON`. Nếu `ISIG` bật, ký tự ngắt đã cấu hình—thường là Ctrl-C—được xử lý như tín hiệu và `SIGINT` được gửi tới process group foreground gắn với terminal, tức nhóm tiến trình mà shell đang đặt ở foreground. Nếu `ISIG` tắt, chương trình có thể nhận ký tự điều khiển như dữ liệu để tự xử lý. Vì vậy Ctrl-C không đơn giản là một byte mà shell luôn phải đọc; terminal driver và cấu hình của nó quyết định hành vi này.

Các cổng serial thường xuất hiện dưới tên `/dev/ttyS*`, `/dev/ttyUSB*` hoặc `/dev/ttyACM*`. Chúng vẫn là terminal device, nhưng cần cấu hình baud rate, flow control và quyền truy cập phù hợp; tên cụ thể phụ thuộc thiết bị và hệ thống.

## sysfs biểu diễn thiết bị và quan hệ

`/sys` là filesystem ảo do kernel cung cấp, phơi bày thuộc tính thiết bị, driver, bus và quan hệ cha-con. Nó giúp công cụ khám phá trạng thái mà không cần đọc register phần cứng trực tiếp. Nội dung có thể thay theo kernel và driver.

Đường dẫn dài dưới `/sys/devices` diễn tả nơi thiết bị nằm trong device model; `/dev/sda` là node để yêu cầu I/O. Hai tên này trả lời hai câu hỏi khác nhau. Symlink như `/sys/block` đưa tới object nằm trong cây `devices`. Dùng `udevadm info --query=all --name=/dev/sda` để nối node với đường dẫn sysfs, thuộc tính và symlink nhận dạng.

Tên thường gặp gồm `/dev/sda` và partition `/dev/sda1`; NVMe như `/dev/nvme0n1` và `/dev/nvme0n1p1`; optical media như `/dev/sr0`; serial như `/dev/ttyS0`, `/dev/ttyUSB0` hoặc `/dev/ttyACM0`; và device-mapper như `/dev/dm-0` cùng tên dễ đọc dưới `/dev/mapper/`. Đây là mẫu tên, không phải cam kết mọi máy dùng cùng topology. Cấu hình bền nên tra UUID hoặc symlink nhận dạng như `/dev/disk/by-id` thay vì đoán rằng một disk luôn là `sda`.

## udev xử lý hotplug

Khi phát hiện thiết bị hoặc trạng thái đổi, kernel gửi `uevent`. `devtmpfs` giúp kernel tạo node cơ bản kịp thời, kể cả giai đoạn đầu của boot. `systemd-udevd` ở user space nhận event, lấy thuộc tính từ sysfs, xét rule, thiết lập quyền/tag và tạo symlink bổ sung như `/dev/disk/by-id/...`; công cụ khác có thể nhận thông báo để mount hoặc hiện thiết bị cho user. Như vậy node có thể tồn tại trước khi toàn bộ chính sách userspace hoàn tất.

Rule được xử lý theo thứ tự và có thể khớp tên kernel, subsystem, driver, thuộc tính sysfs hoặc biến event. Trong cú pháp udev, `==` và `!=` là điều kiện; `=` đặt giá trị; `+=` thêm giá trị; `:=` khóa assignment theo quy tắc hiện hành. Một rule khớp có thể bổ sung thuộc tính hay symlink cho rule phía sau. Đường dẫn rule khác theo phiên bản/distro, thường có file do hệ thống cài và file cấu hình local.

Theo dõi cả event và kết quả xử lý bằng `udevadm monitor --kernel --udev --property`; tra thuộc tính và symlink bằng `udevadm info --query=all --name=/dev/...`. Nếu node có nhưng tên ổn định chưa xuất hiện, hãy kiểm tra event/rule, không tạo node trùng một cách vội vàng. Rule nên làm nhanh; không đặt mount hay tác vụ mạng kéo dài trực tiếp trong handler udev. Lệnh và đường dẫn cấu hình cần xác nhận theo distro.

## Quyền truy cập

Device node có owner, group và mode như file khác. Quyền truy cập quyết định user có thể mở thiết bị, nhưng device-specific permission và policy desktop có thể thay đổi qua session. Không chạy lệnh ghi thiết bị thô nếu chưa xác định chính xác target; ghi nhầm có thể phá partition hoặc dữ liệu.

## Tóm tắt

- `/dev` chứa node giao tiếp với driver, không phải file dữ liệu thông thường.
- Major/minor định tuyến thao tác; tên device có thể đổi theo thứ tự phát hiện.
- `/sys` bộc lộ thuộc tính và topology thiết bị của kernel.
- `devtmpfs` cung cấp node cơ bản; udev xử lý sự kiện ở user space, áp quy tắc và tạo liên kết bổ sung.
- PTY nối đầu master của terminal emulator với đầu slave mà ứng dụng dùng; `/dev/ptmx` cấp master và `/dev/pts/N` là slave tương ứng.
- Quyền device node và lệnh ghi thô cần được kiểm tra cẩn thận.
- `/dev`, sysfs và udev là ba phần liên quan nhưng khác vai trò: giao diện, mô hình thiết bị, và chính sách xử lý event.

## Tự kiểm tra

**`/dev/sda` luôn là ổ trong đầu tiên?** Không; thứ tự có thể thay đổi.

**Device node chứa toàn bộ dữ liệu thiết bị?** Không; nó là giao diện tới driver/kernel.

**`/sys` là thư mục bình thường ghi file xuống đĩa?** Không; phần lớn là giao diện kernel dạng filesystem ảo.

**Vì sao `/dev/zero` đọc được vô hạn byte 0 còn `/dev/null` đọc trả EOF?** Đây là hai giao diện pseudo-device với hành vi được kernel định nghĩa khác nhau, dù đều bỏ mọi byte ghi vào.

**Vì sao Ctrl-C có thể gửi `SIGINT` cho lệnh foreground mà shell không cần đọc byte Ctrl-C?** Khi `ISIG` bật, terminal driver nhận diện ký tự ngắt và gửi tín hiệu tới process group foreground của terminal. Khi `ISIG` tắt, chương trình có thể nhận ký tự đó như dữ liệu.

**Có thể xem `udevadm monitor` chỉ hiện một event cho mỗi lần cắm USB?** Không. Kernel và udev có thể báo nhiều event cho các thiết bị con/interface trên cùng một thiết bị vật lý.

## Đọc tiếp

Thiết bị và driver được khởi tạo trong quá trình boot; tiếp theo là đường đi từ firmware tới kernel.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 3, tr. 47–61; riêng mục terminal, tr. 53–54: device node, sysfs, `dd`, tên thiết bị, `devtmpfs`, uevent và giao diện terminal.
- Linux [`mknod(1)`](https://man7.org/linux/man-pages/man1/mknod.1.html), [`mknod(2)`](https://man7.org/linux/man-pages/man2/mknod.2.html), [allocated device numbers](https://docs.kernel.org/admin-guide/devices.html), [`null(4)`](https://man7.org/linux/man-pages/man4/null.4.html), [`full(4)`](https://man7.org/linux/man-pages/man4/full.4.html), systemd [`udev(7)`](https://www.freedesktop.org/software/systemd/man/latest/udev.html), [kernel device model](https://docs.kernel.org/driver-api/driver-model/overview.html).
- Linux man-pages [`pty(7)`](https://man7.org/linux/man-pages/man7/pty.7.html), [`pts(4)`](https://man7.org/linux/man-pages/man4/pts.4.html) và [`termios(3)`](https://man7.org/linux/man-pages/man3/termios.3.html): cặp master/slave, `/dev/ptmx`, `/dev/pts`, canonical mode, echo và tín hiệu terminal.
