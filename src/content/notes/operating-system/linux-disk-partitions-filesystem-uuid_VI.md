---
title: "Disk, partition, filesystem và UUID"
category: "Operating System"
tags: ["linux", "storage", "filesystem", "partition"]
description: "Lần theo ranh giới partition, đơn vị sector, alignment và các bước sửa bảng phân vùng mà vẫn biết hệ thống đang nhìn thấy state nào."
updated: 2026-10-28
translationKey: "operating-system/linux-disk-partitions-filesystem-uuid"
---

Khi Linux nhìn thấy một ổ dữ liệu, ta thường gặp nhiều lớp nối tiếp nhau: thiết bị block, partition, filesystem rồi mount point. Một lệnh `mkfs` tác động lên filesystem; một partition editor thay ranh giới trong partition table; `mount` chỉ gắn filesystem đã có vào cây thư mục. Nếu trộn ba thao tác này thành một, rất dễ nhầm rằng đổi một lớp sẽ tự sửa các lớp còn lại.

Bài này theo một ổ dữ liệu từ lúc nhận diện thiết bị, đọc chính xác vị trí partition, kiểm tra căn chỉnh, đến lúc kernel cập nhật cách nhìn về bảng mới. Các lệnh chỉnh bảng dưới đây chỉ là ví dụ học tập; cần thay tên thiết bị bằng ổ đã xác minh và không chạy chúng trên ổ đang chứa dữ liệu cần giữ.

## Từ thiết bị tới filesystem

Trên nhiều máy hiện nay, một GPT mô tả các vùng trên thiết bị block. Linux có thể đưa mỗi vùng đó thành một device riêng, ví dụ `/dev/nvme0n1p1`. Filesystem được tạo trong vùng ấy hoặc trên một lớp khác như logical volume. Sau đó mount gắn filesystem vào một thư mục, chẳng hạn `/data`.

Ta có thể bắt đầu bằng một bản đồ chỉ đọc:

```sh
lsblk --bytes -o NAME,PATH,SIZE,TYPE,MODEL,SERIAL,LOG-SEC,PHY-SEC,FSTYPE,UUID,PARTUUID,MOUNTPOINTS
```

Đọc từng cột theo đúng câu hỏi: `TYPE` phân biệt ổ với partition; `SIZE` cho biết dung lượng; `FSTYPE`/`UUID` mô tả filesystem được nhận diện; `PARTUUID` định danh partition; `MOUNTPOINTS` cho biết filesystem đang được gắn ở đâu. `MODEL` và `SERIAL` có thể trống nếu thiết bị không cung cấp chúng. Danh sách cột thay đổi theo phiên bản `util-linux`; nếu một cột không được hỗ trợ, xem `lsblk --list-columns` rồi chọn cột có sẵn.

`lsblk` trình bày quan hệ giữa các block device; `blkid` đọc chữ ký và định danh filesystem; `findmnt` cho biết mount hiện tại. Không công cụ nào trong ba lệnh này chứng minh ổ khỏe hoặc dữ liệu đã có bản sao dự phòng.

## Đọc ranh giới bằng đơn vị chính xác

Partition table ghi điểm bắt đầu và kết thúc của từng vùng. Trong ví dụ dưới, partition bắt đầu ở sector 2,048 và kết thúc ở sector 411,647. Cả hai mốc đều được tính vào vùng, nên số sector là:

```text
411,647 − 2,048 + 1 = 409,600 sectors
409,600 × 512 bytes = 209,715,200 bytes = 200 MiB
2,048 × 512 bytes = 1 MiB from the start of the device
```

Số `+1` xuất hiện vì cả sector đầu và sector cuối đều thuộc partition. Bỏ nó sẽ khiến phép tính thiếu đúng một sector. Điểm bắt đầu ở 2,048 cũng cho thấy vì sao cùng một bảng cần được hiểu cùng đơn vị: với sector 512 byte, offset là 1 MiB.

Xem bảng bằng `fdisk -l /dev/DEVICE` hoặc dùng GNU Parted với đơn vị sector tường minh:

```sh
sudo parted /dev/DEVICE unit s print
```

Đọc dòng mô tả đơn vị mà công cụ in ra. Từ “sector” không phải lúc nào cũng đồng nghĩa với một block vật lý 512 byte: thiết bị có thể đưa ra logical sector 512 byte và physical block 4 KiB, hoặc dùng logical sector 4 KiB. Kích thước hiển thị dạng `G` hay `M` cũng đã được làm tròn; khi kiểm tra biên, ưu tiên start, end và đơn vị gốc thay vì chỉ so sánh con số dễ đọc.

## Alignment đi theo giới hạn của thiết bị

Logical block size là đơn vị nhỏ nhất thiết bị cho phép hệ điều hành định địa chỉ. Physical block size mô tả đơn vị ghi vật lý; nó có thể lớn hơn logical block size. Ví dụ, thiết bị có physical block 4 KiB nhưng công bố logical block 512 byte. Nếu partition bắt đầu ở offset không phù hợp, một I/O nhỏ có thể chạm qua ranh giới vật lý và làm thiết bị phải xử lý thêm công việc.

RAID còn có thể báo kích thước I/O tối thiểu hoặc tối ưu theo stripe. Vì vậy không có một công thức “mọi ổ đều căn theo một số sector cố định” áp dụng đúng cho mọi topology. Xem thông tin kernel và thiết bị:

```sh
lsblk --topology /dev/DEVICE
cat /sys/block/DEVICE/queue/logical_block_size
cat /sys/block/DEVICE/queue/physical_block_size
cat /sys/block/DEVICE/queue/minimum_io_size
cat /sys/block/DEVICE/queue/optimal_io_size
```

Trong các đường dẫn sysfs này, thay `DEVICE` bằng tên disk kernel như `nvme0n1`, không phải tên partition.

Một số giá trị có thể bằng 0 hoặc không được thiết bị báo. Partition editor hiện nay thường chọn điểm bắt đầu hợp lý theo giới hạn nó nhận được; ta vẫn có thể kiểm tra partition số 1 bằng:

```sh
sudo parted /dev/DEVICE align-check optimal 1
```

Kết quả `aligned` có nghĩa điểm bắt đầu đạt tiêu chí `optimal` mà Parted xác định được. Nó không phải benchmark, không chứng minh mọi workload sẽ nhanh hơn và không thay cho việc hiểu topology của RAID hoặc lớp mapper.

## Sửa bảng là một thay đổi có ranh giới commit

Trước khi ghi bảng, cần biết chính xác thiết bị nào sẽ bị sửa. Tên `/dev/sdX` có thể đổi sau khi thiết bị được phát hiện lại; đối chiếu dung lượng, model/serial, partition con, UUID và mount point. Kiểm tra mọi filesystem trên ổ đã được tháo, và kiểm tra các lớp đang giữ thiết bị như LVM, RAID hoặc encryption. Với dữ liệu cần giữ, cần có bản sao dữ liệu đã kiểm tra khôi phục được.

Có thể lưu mô tả partition table trước khi sửa:

```sh
sudo sfdisk --dump /dev/DEVICE > device-layout.sfdisk
```

Tệp này là bản mô tả bố cục, không phải bản sao dữ liệu trong filesystem. Khôi phục bố cục có thể khôi phục cả PARTUUID; chép nó sang ổ khác có thể tạo định danh trùng, nên không được xem việc restore như một bước vô hại.

Với `fdisk`, thay đổi được chuẩn bị trong phiên làm việc để ta có thể in lại và kiểm tra trước khi ghi. Một lượt học tập trên ổ thử nghiệm có thể đi theo nhịp sau:

```text
sudo fdisk /dev/DEVICE
  p   xem bảng hiện tại
  n   khai báo partition mới
  p   xem lại start, end và kích thước
  w   ghi bảng đã kiểm tra
```

Nếu phát hiện sai trước khi ghi, `q` thoát mà không lưu các thay đổi đang chờ. `w` là ranh giới commit: từ thời điểm đó, partition table trên thiết bị đã đổi. GNU Parted có cách làm khác; các lệnh sửa có thể ghi thay đổi khi chạy, nên không nên giả định rằng thoát khỏi chương trình sẽ hoàn tác chúng.

Ghi bảng và cập nhật kernel là hai state liên quan nhưng không giống nhau. Sau khi ghi, kernel phải đọc lại bảng để cập nhật các partition device. Nếu partition đang được sử dụng, kernel có thể từ chối đọc lại. Khi đó đừng suy ra rằng device node hiện tại đã theo bảng mới: thiết bị có thể đang lưu bảng mới trong khi kernel vẫn dùng cách nhìn cũ. Hãy dừng các workload liên quan, tháo mount hoặc thực hiện việc cập nhật trong cửa sổ bảo trì; sau đó kiểm tra lại bằng `lsblk` và `findmnt`.

## Partition mới chưa có filesystem

Tạo partition chỉ khai báo vùng block. Nó không tự tạo filesystem và cũng không tự mount. Trước khi chạy một lệnh tạo filesystem, xác minh lại partition đích và chắc chắn vùng đó không chứa dữ liệu cần giữ: `mkfs` ghi cấu trúc filesystem mới lên thiết bị.

Resize cũng đi qua từng lớp. Tăng partition không tự tăng filesystem; filesystem cần công cụ resize phù hợp sau đó. Thu nhỏ nguy hiểm hơn: nếu filesystem chưa được thu nhỏ trước, dữ liệu của nó có thể nằm ngoài ranh giới partition mới. Không phải filesystem nào cũng hỗ trợ thu nhỏ.

## Định danh và mount bền vững

`/dev/sdX` hoặc tên NVMe mô tả đường kernel phát hiện thiết bị, không phải định danh bền vững cho cấu hình boot. UUID nhận diện filesystem; PARTUUID nhận diện partition; label là tên do quản trị đặt. Dùng `blkid` để xem chữ ký và `findmnt` để đối chiếu filesystem đang được mount.

`/etc/fstab` thường dùng UUID để chọn filesystem qua các lần boot. UUID trùng có thể xảy ra khi clone filesystem; khi đó tham chiếu UUID có thể mơ hồ. Sai UUID hoặc filesystem type có thể khiến mount thất bại lúc boot. `nofail` thay đổi cách xử lý thiết bị vắng mặt, nhưng không làm thiết bị xuất hiện và không chứng minh dữ liệu sẵn sàng. Sau khi chỉnh cấu hình, thử mount và kiểm tra kết quả trước lần khởi động kế tiếp.

## Tự kiểm tra

**Partition có phải là filesystem không?** Không. Partition table mô tả một vùng block; filesystem là cấu trúc dữ liệu riêng nằm trong vùng đó.

**Bảng ghi start 2,048 và end 411,647 thì có bao nhiêu sector?** Có 409,600, vì hai đầu mút đều được tính: `411,647 − 2,048 + 1`.

**`fdisk` đã hiện bảng mới nhưng kernel từ chối đọc lại vì partition đang được dùng. `lsblk` có chắc phản ánh bảng vừa ghi không?** Không. Bảng trên thiết bị và các partition device kernel đang dùng có thể chưa đồng bộ; dừng workload, tháo mount hoặc cập nhật trong cửa sổ bảo trì rồi kiểm tra lại.

**Bài tập:** Trên thiết bị có logical sector 512 byte, một partition chạy từ sector 4,096 đến 528,383. Tính offset và dung lượng.

**Lời giải:** Offset là `4,096 × 512 = 2,097,152 bytes = 2 MiB`. Số sector là `528,383 − 4,096 + 1 = 524,288`; nhân 512 byte được `268,435,456 bytes = 256 MiB`. Kết quả mới mô tả kích thước partition, chưa nói filesystem bên trong đã được tạo hay mở rộng.

## Nguồn

- Brian Ward, *How Linux Works*, ấn bản 3, chương 4, §§4.1.1–4.1.5: xem và sửa bảng, tính start/end, kernel đọc lại partition, thiết bị lưu trữ và alignment.
- [`fdisk(8)`](https://man7.org/linux/man-pages/man8/fdisk.8.html), [`sfdisk(8)`](https://man7.org/linux/man-pages/man8/sfdisk.8.html), và [`lsblk(8)`](https://man7.org/linux/man-pages/man8/lsblk.8.html): cách dùng hiện hành của util-linux và ý nghĩa các thao tác/đầu ra liên quan.
- [GNU Parted Manual](https://www.gnu.org/software/parted/manual/): đơn vị vị trí, tạo partition và kiểm tra alignment.
- [Linux kernel sysfs block ABI](https://docs.kernel.org/admin-guide/abi-stable.html#symbols-under-sys-block): logical/physical block size, alignment offset và I/O topology được kernel công bố.
