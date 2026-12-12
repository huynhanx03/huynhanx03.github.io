---
title: "Package manager, shared library và executable"
category: "Operating System"
tags: ["linux", "packages", "linker"]
description: "Phân biệt package với executable, hiểu dynamic linker tìm thư viện thế nào và điều tra lỗi thiếu dependency."
updated: 2026-10-28
translationKey: "operating-system/linux-packages-and-shared-libraries"
---

Một chương trình chạy được thường phụ thuộc vào executable, shared library, cấu hình và dữ liệu. Package manager quản lý cách cài, nâng cấp và gỡ các file này theo metadata dependency; nó không chỉ tải một file binary.

## Package và dependency

Các họ phân phối dùng định dạng và công cụ riêng, như Debian packages với `apt`/`dpkg`, RPM packages với `dnf`/`rpm`. Package manager biết phiên bản, nguồn repository, quan hệ dependency và file thuộc package nào. Trộn repository hoặc cài package không phù hợp bản phân phối có thể làm dependency không nhất quán.

Trước khi cài, xem package đến từ repository nào và script cài đặt có tác động gì. Khi gỡ, cấu hình người dùng có thể được giữ lại; trạng thái thực tế phụ thuộc công cụ và tùy chọn.

## Dynamic linker

Executable ELF có thể ghi các dependency như `libfoo.so.1` trong dynamic section. Dynamic loader phải tìm từng thư viện khi khởi chạy; package đã cài không đồng nghĩa loader tự tìm thấy file, và `-L` lúc link không cấu hình đường dẫn lúc chạy.

Trên glibc, có thể hình dung thứ tự tìm thư viện không có dấu `/` như sau; chi tiết phụ thuộc loại metadata, chế độ thực thi và cấu hình hệ thống:

1. Nếu dependency chứa dấu `/`, loader dùng đường dẫn đó trực tiếp.
2. `DT_RPATH` được xét nếu executable không có `DT_RUNPATH`.
3. `LD_LIBRARY_PATH` được xét, trừ secure-execution mode.
4. `DT_RUNPATH` được xét cho dependency trực tiếp của object khai báo nó; đường dẫn này không tự áp dụng đệ quy cho toàn bộ cây dependency.
5. Cache `/etc/ld.so.cache` được tra, sau đó là các thư mục mặc định của kiến trúc/hệ thống nếu chưa tìm thấy.

`RPATH` và `RUNPATH` là metadata khác nhau, không chỉ hai cách viết cho cùng một cấu hình. Trong một số trường hợp, `$ORIGIN` cho phép đường dẫn nhúng tham chiếu vị trí của executable hoặc shared object; cách dùng phải tính đến bảo mật và cách đóng gói. Không sửa lỗi bằng cách thêm rộng rãi thư mục không tin cậy vào `LD_LIBRARY_PATH`, vì loader có thể nạp nhầm thư viện.

Để điều tra, dùng `readelf -d ./app` hoặc `objdump -p ./app` xem `NEEDED`, `RPATH` và `RUNPATH`; `ldconfig -p` đọc cache hiện tại; `LD_DEBUG=libs ./app` in quá trình tìm thư viện cho chương trình tin cậy. `ldd ./app` tiện để xem dependency đã phân giải, nhưng không chạy tùy tiện trên executable không tin cậy: một số tình huống triển khai có thể thực thi mã. `objdump -p` an toàn hơn để xem các mục `NEEDED` trực tiếp, nhưng không dựng đầy đủ cây dependency đệ quy.

## Static và dynamic linking

Static linking gói phần cần thiết vào executable, có thể làm file lớn hơn và giảm một số dependency runtime. Dynamic linking chia sẻ thư viện giữa nhiều chương trình và cho phép cập nhật thư viện chung, nhưng runtime cần đúng loader và ABI. Cập nhật thư viện cần cân nhắc tương thích ứng dụng.

## Tự kiểm tra

**Package manager có chỉ quản lý executable chính?** Không; package thường chứa nhiều file và metadata.

**`LD_LIBRARY_PATH` là cách bền vững tốt nhất để sửa mọi lỗi thư viện?** Không; nó có thể gây nạp nhầm phiên bản và làm môi trường khó tái hiện.

**Static binary luôn hoàn toàn độc lập?** Không nhất thiết; vẫn có thể phụ thuộc kernel, dữ liệu, plugin hoặc cấu hình.

## Đọc tiếp

Quy trình compile và link biến source thành executable theo nhiều giai đoạn có thể kiểm tra riêng.

## Tài liệu tham khảo

- [`ld.so(8)`: dynamic linker/loader](https://man7.org/linux/man-pages/man8/ld.so.8.html)
- [`ldd(1)`: xem dependency và giới hạn an toàn](https://man7.org/linux/man-pages/man1/ldd.1.html)
- [`ldconfig(8)`: cache thư viện dùng chung](https://man7.org/linux/man-pages/man8/ldconfig.8.html)
- [GCC: link options](https://gcc.gnu.org/onlinedocs/gcc/Link-Options.html)
