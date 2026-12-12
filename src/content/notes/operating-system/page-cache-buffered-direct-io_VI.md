---
title: "Page cache, buffered I/O và direct I/O"
category: "Operating System"
tags: ["filesystem", "page cache", "io", "linux"]
description: "Hiểu read/write qua page cache, writeback và lý do O_DIRECT không phải đường tắt luôn nhanh."
updated: 2026-10-28
translationKey: "operating-system/page-cache-buffered-direct-io"
sources:
  - title: "Linux kernel documentation: page cache"
    url: "https://docs.kernel.org/mm/page_cache.html"
  - title: "Linux kernel documentation: buffered I/O and writeback"
    url: "https://docs.kernel.org/filesystems/iomap/operations.html"
---

Buffered file I/O thường đi qua page cache của kernel. Đọc có thể được phục vụ từ RAM; ghi cập nhật cache rồi được writeback xuống thiết bị sau. Cơ chế này giảm truy cập thiết bị và gom I/O, nhưng ứng dụng cần hiểu dirty data/durability.

## Read cache và readahead

Kernel giữ page gần đây và có thể prefetch page kế tiếp khi nhận diện truy cập tuần tự. Truy cập ngẫu nhiên lớn có thể làm cache hit thấp hoặc đẩy dữ liệu hữu ích khác ra. `posix_fadvise`/cơ chế tương ứng gợi ý pattern nhưng không bắt buộc kernel tuân tuyệt đối.

Một lý do cache động hữu ích là chương trình, file và ánh xạ `mmap` cùng cạnh tranh RAM. Nếu dành sẵn một vùng cố định cho cache file, vùng đó có thể bị bỏ phí khi ít file được đọc, trong khi ứng dụng khác thiếu bộ nhớ. Sách dùng cache cố định chiếm 10% RAM làm ví dụ: dễ dự đoán, nhưng phần dành sẵn có thể không được dùng. Một page cache dùng chung có thể tăng hoặc giảm theo working set; đổi lại, kernel phải quyết định page nào giữ lại khi RAM bị áp lực. Mức 10% và writeback sau một khoảng thời gian trong sách là mô hình để so sánh thiết kế, không phải cấu hình mặc định của Linux hiện nay. Linux dùng page cache cho các thao tác đọc/ghi thông thường và cả `mmap`.

## Writeback

Write syscall có thể hoàn tất khi bytes đã vào page cache. Kernel đánh dấu dữ liệu dirty rồi writeback theo policy; nó có thể gom các vùng ghi liên tiếp thành ít I/O lớn hơn. Nếu ứng dụng tạo rồi xóa file trước khi dữ liệu được ghi ra, một số lần ghi nội dung có thể không cần chạm thiết bị; điều này không thay đổi yêu cầu durability nếu ứng dụng đã tuyên bố cần dữ liệu bền.

Vì vậy, “`write` trả về” và “dữ liệu đã bền qua mất điện” là hai mốc khác nhau. `fsync` yêu cầu đồng bộ file theo contract của hệ thống; lỗi writeback cũng có thể được báo ở lần đồng bộ sau. Muốn bảo đảm thay đổi tên file như create/rename còn tồn tại sau crash, cần hiểu thêm đồng bộ directory và filesystem cụ thể; xem bài [atomicity, rename và fsync](../filesystem-fsync-rename-atomicity/). Đừng lấy khoảng 5–30 giây trong ví dụ sách làm thời hạn writeback mặc định trên Linux hiện nay.

## Direct I/O

`O_DIRECT` cố gắng tránh page cache cho data path trong một số hệ thống, yêu cầu alignment và có semantics riêng với concurrent buffered I/O. Nó có thể hữu ích với database quản lý cache riêng, nhưng không tự nhanh hơn; alignment sai có thể trả error, còn I/O nhỏ/metadata vẫn có chi phí.

## Tóm tắt

- Page cache giữ data file trong RAM và tăng tốc read/write.
- Writeback khiến syscall complete sớm hơn durable media write.
- Readahead giúp tuần tự nhưng có thể lãng phí với random workload.
- Direct I/O có alignment/semantics riêng và cần benchmark.
- Cache coherence giữa direct và buffered access cần tránh trộn tùy tiện.

## Tự kiểm tra

**Đọc file lần hai luôn chạm SSD?** Không; page cache có thể trả dữ liệu.

**O_DIRECT đồng nghĩa không qua kernel?** Không; vẫn qua kernel/block/driver path.

**Buffered write return nghĩa thiết bị đã commit?** Không.

## Đọc tiếp

Page cache nối với memory pressure/reclaim và filesystem durability.
