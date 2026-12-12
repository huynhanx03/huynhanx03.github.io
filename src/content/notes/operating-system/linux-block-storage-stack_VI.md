---
title: "Linux block storage stack: device, partition, mapper và filesystem"
category: "Operating System"
tags: ["linux", "block device", "device mapper", "storage"]
description: "Theo request từ filesystem qua block layer tới NVMe/SCSI và các lớp mapper/RAID."
updated: 2026-10-29
translationKey: "operating-system/linux-block-storage-stack"
sources:
  - title: "Linux kernel documentation: VFS and page cache"
    url: "https://docs.kernel.org/filesystems/vfs.html"
  - title: "Linux kernel documentation: blk-mq"
    url: "https://docs.kernel.org/block/blk-mq.html"
  - title: "Linux kernel documentation: volatile write-back cache control"
    url: "https://docs.kernel.org/block/writeback_cache_control.html"
  - title: "Linux man-pages: fsync(2)"
    url: "https://man7.org/linux/man-pages/man2/fsync.2.html"
---

Khi đọc hoặc ghi file trên filesystem lưu trữ block, thao tác có thể đi qua VFS, filesystem, page cache, ánh xạ block, device mapper và driver trước khi tới controller. Device mapper là một lớp block device xếp chồng, nên một request có thể được ánh xạ xuống thiết bị khác trước khi tới hàng đợi của driver. Lần đọc trúng page cache không cần request xuống thiết bị; filesystem mạng hoặc filesystem trong RAM có đường đi khác. Các lớp cho phép ghép mã hóa, LVM, RAID và thiết bị khác nhau mà filesystem vẫn dùng block interface.

## Block device và partition

Block device biểu diễn vùng storage có khả năng đọc/ghi theo block/sector. Partition table mô tả các vùng logic trên device; filesystem được tạo trên partition hoặc logical volume. NVMe/SCSI naming phản ánh bus/namespace topology, không phải thứ tự vốn có.

## Device mapper

Device mapper ánh xạ block logic sang device khác. LVM dùng nó cho logical volume; dm-crypt mã hóa block; multipath chọn giữa nhiều đường tới storage; RAID có thể stripe hoặc mirror dữ liệu. Nhiều tầng xếp chồng làm đường đi của latency và lỗi khó debug hơn.

## Theo một lần đọc xuyên qua các tầng

Giả sử `/var/lib/app/data.db` nằm trên ext4, bên dưới là một mapping `dm-crypt` rồi đến một partition NVMe. Đây là topology minh họa; máy thật có thể dùng lớp khác hoặc không có device mapper.

| Bước | Điều xảy ra khi ứng dụng đọc một vùng của file |
| --- | --- |
| 1. Giao diện file | `read(fd, buffer, length)` đi vào VFS qua file descriptor. VFS gọi giao diện filesystem phù hợp; filesystem xác định vùng file cần đọc. |
| 2. Page cache | Nếu các byte đã có trong cache, Linux có thể chép chúng cho process mà không phát sinh I/O xuống thiết bị. Nếu cache miss, filesystem chuẩn bị request đọc và có thể đọc trước các vùng lân cận. |
| 3. Ánh xạ file sang block | Filesystem tìm các block chứa vùng file trên thiết bị nền. Nếu có device mapper, lớp đó đổi hướng hoặc biến đổi các block logic; `dm-crypt` giải mã dữ liệu đọc từ thiết bị. |
| 4. Hàng đợi block | Block layer biểu diễn I/O thành request. Với multi-queue block layer của Linux, request có thể được ghép với I/O kề nhau và dispatch qua hardware queue; không có bảo đảm chung rằng completion luôn theo thứ tự submit. |
| 5. Thiết bị và đường về | Driver gửi command tới controller. Khi hoàn tất, trạng thái quay ngược qua các lớp block. Filesystem có thể đánh dấu dữ liệu trong page cache sẵn sàng và đánh thức lệnh đọc đang chờ. |

Đây là sơ đồ trách nhiệm, không phải một chuỗi lời gọi cố định. Direct I/O, filesystem mạng, filesystem trong RAM, readahead và các lớp mapper có thể làm đường đi khác. Khi chẩn đoán, hãy hỏi trước request có tới block device không: cache hit không tạo lần đọc mới từ thiết bị.

## Request và completion

Filesystem submit block I/O; block layer có thể merge/split công việc, xếp hàng và dispatch; driver gửi command tới controller; trạng thái completion quay ngược lên. Completion có thể báo lỗi; các tầng trên quyết định retry hay trả lỗi cho caller. Thứ tự hoàn tất không nhất thiết trùng với thứ tự gửi, nên tầng cần thứ tự phải tự phối hợp. Device timeout thường cần phân biệt với filesystem corruption.

## `write()` trả về chưa có nghĩa dữ liệu đã bền

Với buffered I/O, `write()` có thể chép byte vào page cache và đánh dấu các page là dirty. Lời gọi có thể trả về trước khi writeback gửi chúng xuống thiết bị. Writeback nền hoặc yêu cầu đồng bộ file sẽ khởi động đường đi phía dưới:

1. Filesystem ánh xạ vùng file dirty sang block của thiết bị nền rồi submit I/O.
2. Device mapper, nếu có, ánh xạ hoặc biến đổi request trước khi nó tới hàng đợi của thiết bị thật.
3. Block layer và driver gửi request tới controller. Thiết bị có volatile write cache có thể báo một lần ghi thường đã xong trong khi dữ liệu vẫn chỉ nằm trong cache đó.
4. Khi ứng dụng yêu cầu đồng bộ, filesystem và block layer dùng flush hoặc Force Unit Access (FUA) khi cần. Flush đẩy các lần ghi trước đó khỏi volatile cache trước thao tác cần bảo vệ; FUA yêu cầu chỉ báo lần ghi mang cờ này hoàn tất sau khi dữ liệu đã commit xuống bộ lưu trữ không mất điện. Tầng filesystem/block chọn chuỗi thao tác phù hợp với thiết bị.

Trên Linux, `fsync(fd)` yêu cầu đồng bộ dữ liệu file và metadata liên quan, rồi đợi thiết bị báo hoàn tất. Chỉ riêng `write()` thành công chưa xác lập mốc đó. `fsync()` thành công là ranh giới durability mà filesystem, block stack, driver và thiết bị cam kết cung cấp; firmware hoặc phần cứng báo sai về flush vẫn có thể phá vỡ giả định. Nếu thao tác tạo hoặc đổi tên file, `fsync()` trên file không nhất thiết làm entry trong thư mục bền; có thể cần `fsync()` cả thư mục chứa nó.

Đọc bài [page cache, buffered I/O và direct I/O](../page-cache-buffered-direct-io/) để theo các trạng thái page cache và khác biệt giữa `write()` với `fsync()`. Quy trình file tạm, rename và đồng bộ directory được giải thích trong bài [thay file an toàn bằng `fsync` và `rename`](../filesystem-fsync-rename-atomicity/).

## Tóm tắt

- Cache hit có thể trả dữ liệu từ RAM mà không tạo lần đọc mới ở thiết bị.
- Device mapper tạo các lớp block logic cho LVM, mã hóa, multipath và một số cấu hình RAID.
- Block request có thể được merge/split; completion bất đồng bộ không nhất thiết theo thứ tự submit.
- `write()` có thể mới chỉ cập nhật page cache dirty; `fsync()` yêu cầu đồng bộ qua storage stack.
- Đồng bộ file không tự bảo đảm directory entry đã bền.
- Lỗi thiết bị, timeout và filesystem error là các lớp khác nhau.
- Topology thật nên kiểm tra bằng `lsblk`, `dmsetup`, `nvme`/SCSI tools phù hợp.

## Tự kiểm tra

**Filesystem luôn nằm trực tiếp trên ổ vật lý?** Không; có thể nằm trên mapper/RAID/encryption.

**Tên `/dev/dm-0` nói rõ volume nào?** Không; dùng mapper metadata/symlink để xác định.

**Block error đồng nghĩa dữ liệu đã mất chắc?** Cần xem retry, redundancy và filesystem recovery.

**Ứng dụng ghi rồi đọc lại thấy byte mới. Điều đó chứng minh dữ liệu sống sót khi mất điện không?** Không. Đọc lại có thể trúng page cache; cần đồng bộ file và, nếu vừa đổi tên/tạo file, có thể cần đồng bộ directory.

## Đọc tiếp

RAID và device mapper xây lớp logic; endurance và write behavior của SSD vẫn ở bên dưới. Hình 4-2 trong *How Linux Works* cho mô hình phân tầng tổng quát; trace này nối nó với page cache, multi-queue và flush trong Linux hiện nay, nhưng không ngụ ý mọi filesystem dùng cùng implementation.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., Chương 4, §§4.1–4.2, Hình 4-1–4-2: partition/device boundary và đường truy cập qua filesystem hoặc raw block device.
- Linux kernel documentation: [VFS và page cache](https://docs.kernel.org/filesystems/vfs.html), [multi-queue block I/O](https://docs.kernel.org/block/blk-mq.html), [volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html).
- Linux man-pages [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html): đồng bộ dữ liệu/metadata của file và giới hạn với directory entry.
