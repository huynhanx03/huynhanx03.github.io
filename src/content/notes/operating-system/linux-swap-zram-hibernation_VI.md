---
title: "Swap file, zram và hibernation"
category: "Operating System"
tags: ["linux", "memory", "swap"]
description: "Phân biệt swap disk với zram và swap dùng cho hibernation; kiểm tra kích thước, priority và resume device."
updated: 2026-10-30
translationKey: "operating-system/linux-swap-zram-hibernation"
---

Linux có thể dùng partition/file trên storage làm swap, hoặc nén trang trong RAM bằng zram. Swap disk giải phóng RAM nhưng I/O chậm; zram đổi CPU để giữ thêm dữ liệu nén trong memory. Đây là lựa chọn khác nhau theo workload và không tạo RAM vật lý mới.

## Swap là nơi giữ trang ít hoạt động, không phải RAM nhanh hơn

Khi memory pressure tăng, kernel có thể chuyển một số page ít được dùng tới swap để dành RAM cho dữ liệu nóng hơn. Nếu workload thường xuyên phải đọc lại các page đó từ storage chậm, hệ thống có thể thrash: CPU chờ paging thay vì làm việc hữu ích. Có swap không tự bảo đảm ứng dụng không bị OOM; cần quan sát mức paging, độ trễ và memory pressure của workload.

`swapon --show` liệt kê các swap area đang hoạt động; `free -h` cho tổng quan RAM và swap. Nhiều swap area có thể có priority khác nhau: priority cao được ưu tiên dùng trước; những vùng cùng priority có thể được phân phối xen kẽ. Đây là chính sách chọn nơi đặt page, không phải phân tầng tự động theo tốc độ thiết bị. [swapon(8)](https://man7.org/linux/man-pages/man8/swapon.8.html) mô tả cách kích hoạt và priority.

## Tạo swap file mà không tạo file có hole

Kernel cần ánh xạ swap file tới các block ổn định. File sparse/hole do `truncate` hoặc một số cách copy tạo ra bị `swapon` từ chối; `fallocate` cũng không tương thích trên mọi filesystem. Kiểm tra mount và loại filesystem trước khi tạo. `mkswap --file --size` tạo file swap với block đã được cấp và permission phù hợp; từ util-linux 2.41, lệnh còn tự đặt NOCOW cho file mới để hỗ trợ Btrfs. Xem [`mkswap(8)`](https://man7.org/linux/man-pages/man8/mkswap.8.html) để kiểm tra tùy chọn của phiên bản đang cài:

```sh
findmnt --target /swapfile
sudo mkswap --file --size 4G /swapfile
sudo swapon /swapfile
swapon --show
```

Đây là ví dụ thao tác thật: chỉ dùng đường dẫn mới mà bạn đã xác nhận, vì `mkswap` ghi swap signature và không giữ nội dung file cũ. Để bật khi boot, khai báo file trong `/etc/fstab` với type `swap`; trường mount point theo quy ước là `none`, hai trường cuối thường là `0 0`. Trước khi tắt một swap area bằng `swapoff`, kiểm tra RAM và các swap còn lại: kernel phải đưa page đang nằm ở vùng đó sang RAM hoặc vùng khác, và lệnh có thể thất bại vì thiếu memory.

### Btrfs có thêm ràng buộc

Btrfs dùng copy-on-write nên swap file phải được preallocate và đánh dấu NOCOW; các extent của file phải nằm trên một device và một data profile. Bản thân filesystem đa thiết bị không nhất thiết bị cấm, nhưng file swap phải thỏa điều kiện mapping của nó. Tài liệu Btrfs ghi lệnh `btrfs filesystem mkswapfile` từ phiên bản 6.1; với công cụ cũ, cần dùng quy trình tạo file đáp ứng các ràng buộc trên. Sau đó kích hoạt bằng `swapon`. Trong khi file đang active, không thể snapshot subvolume chứa nó; `balance` và `scrub` có thể bỏ qua các block group liên quan. Đây là ảnh hưởng vận hành cần tính trước, đặc biệt nếu file nằm trên root filesystem. [Tài liệu Btrfs về swap file](https://btrfs.readthedocs.io/en/latest/Swapfile.html) ghi rõ các giới hạn.

## Hibernation phải tìm lại đúng image sau lần boot mới

Suspend-to-RAM giữ trạng thái trong RAM nên cần nguồn duy trì memory. Hibernation chụp trạng thái memory, ghi image vào persistent storage rồi tắt gần như toàn bộ phần cứng; lần bật sau, một kernel mới tìm image và khôi phục trạng thái cũ. Vì thế hibernation cần vị trí resume được cấu hình đúng, đường dẫn thiết bị sẵn sàng đủ sớm trong initramfs, dung lượng phù hợp với image và cách xử lý encryption nhất quán. Có swap dùng cho paging không tự cấu hình được quy trình resume. [Kernel system sleep states](https://docs.kernel.org/admin-guide/pm/sleep-states.html) mô tả hai cơ chế khác nhau.

Swap partition dùng `resume=` trỏ tới đúng thiết bị. Swap file cần thêm physical resume offset; với Btrfs, dùng `btrfs inspect-internal map-swapfile` để kiểm tra file và lấy offset đúng, không lấy trực tiếp offset từ công cụ khác. Thay đổi partition, file hoặc encryption sau khi cấu hình có thể làm resume không tìm được image. Kích thước swap vì vậy phụ thuộc memory image và chính sách máy, không có công thức “luôn gấp đôi RAM” đúng cho mọi workload.

## zram đổi CPU lấy thêm sức chứa hiệu dụng

zram tạo block device nằm trong RAM; page được ghi vào đó sẽ được nén và vẫn chiếm memory. Nếu dữ liệu nén tốt, dung lượng logic của các page có thể lớn hơn lượng RAM allocator thực cấp; nếu dữ liệu khó nén thì lợi ích giảm và CPU vẫn phải làm việc. Xem `zramctl` hoặc `/sys/block/zram0/mm_stat`: `orig_data_size`, `compr_data_size`, `mem_used_total` và `huge_pages` giúp phân biệt kích thước dữ liệu gốc, kích thước sau nén, RAM thực cấp và page khó nén. zram không tạo thêm RAM vật lý hay storage bền vững. zswap khác: nó là cache nén trước một swap backend khác, trong khi zram tự nó là swap block device. [Kernel zram documentation](https://docs.kernel.org/admin-guide/blockdev/zram.html) định nghĩa các bộ đếm này.

## Tự kiểm tra

**zram tạo dung lượng RAM miễn phí?** Không; nó nén dữ liệu và tiêu thụ CPU/RAM.

**Swap disk nhanh bằng RAM?** Không.

**Có swap nghĩa hibernation hoạt động?** Không.

## Đọc tiếp

Memory pressure và OOM behavior cho biết swap có giúp workload hay chỉ che thrashing.
