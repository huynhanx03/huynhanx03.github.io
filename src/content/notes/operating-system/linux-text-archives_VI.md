---
title: "Đọc log và gói file: grep, tail, tar và compression"
category: "Operating System"
tags: ["linux", "text tools", "archives", "compression"]
description: "Kết hợp công cụ dòng lệnh để lọc log, theo dõi file và hiểu archive khác compression."
updated: 2026-10-28
translationKey: "operating-system/linux-text-archives"
---

Unix cung cấp nhiều chương trình nhỏ thao tác trên stream văn bản. Ghép chúng bằng pipe thường thuận tiện cho tác vụ nhỏ, nhưng cần chú ý encoding, quoting và status lỗi. Cùng một ý tưởng stream cũng giúp hiểu archive: một tool đóng gói nhiều path, tool khác nén bytes tạo ra.

## Lọc và theo dõi log

`grep -n` tìm dòng khớp và hiển thị line number; `tail -f` theo dõi file đang tăng; `less` cho phép cuộn; `sort | uniq -c` nhóm các dòng giống nhau sau khi sắp xếp. Nếu log được rotate bằng rename, `tail -f` có thể tiếp tục theo file descriptor cũ; `tail -F` thường theo tên file và mở lại khi thay đổi.

Regex cơ bản của `grep` khác PCRE; ký tự đặc biệt cần quote để vừa tránh shell expansion vừa giữ pattern đúng.

## Archive không giống compression

`tar` gom nhiều path, metadata và nội dung thành một archive; gzip/xz/zstd nén stream. `.tar.gz` thường có nghĩa tar rồi gzip, không phải một định dạng tar “nén sẵn” theo cùng lớp. Nén và mã hóa cũng khác nhau: nén thay cách biểu diễn dữ liệu, mã hóa cần khóa để đọc lại.

```sh
tar -cf backup.tar directory/          # pack, no compression
tar -czf backup.tar.gz directory/     # pack, then gzip
tar -tzf backup.tar.gz                # list entries before extracting
mkdir -p /tmp/restore-check
tar -xzf backup.tar.gz -C /tmp/restore-check
```

Các cờ thường gặp của `tar`: `c` tạo archive, `x` giải nén, `t` liệt kê, `f` chỉ định file archive kế tiếp, `v` in thêm tên file và `z` xử lý gzip. Vì `f` nhận argument ngay sau nó, đọc cả command để tránh ghi archive vào nhầm path. `tar` không xóa archive sau khi giải nén.

Trước khi giải nén nguồn không tin cậy, liệt kê entry, xem tên/path, dự đoán dung lượng và dùng thư mục staging riêng. Path bất thường, symlink trong archive, file trùng tên hoặc dung lượng rất lớn đều có thể làm hỏng file ngoài dự kiến hay lấp đầy filesystem. Bản listing không chứng minh nguồn tin cậy, và checksum chỉ có ý nghĩa xác thực nếu lấy qua kênh đáng tin.

`gzip file` thường thay file gốc bằng `file.gz`; `gunzip file.gz` giải nén. Dùng `gzip -dc file.gz` hoặc `zcat file.gz` để đưa bytes đã giải nén ra stdout mà giữ nguyên nguồn. GNU `tar` hỗ trợ shortcut `-z` cho gzip; có thể dùng `-J` cho xz tùy implementation. Với archive nén, thứ tự xử lý về khái niệm là mở lớp nén rồi đọc cấu trúc tar, dù `tar -xzf` gộp hai bước.

`zip`/`unzip` dùng định dạng ZIP để trao đổi với nhiều hệ thống khác; `bzip2`/`bunzip2` và `xz`/`unxz` là công cụ nén khác. Chọn theo compatibility, tốc độ, tỷ lệ nén và công cụ sẵn có; phần mở rộng giúp nhận dạng convention nhưng không thay thế kiểm tra định dạng.

## Dung lượng và integrity

Compression giảm dung lượng khi dữ liệu có cấu trúc dư thừa; dữ liệu đã nén/mã hóa thường giảm ít. Đọc `.tar.gz` cần giải nén và unpack; đọc `.gz` đơn lẻ chỉ tạo stream/file đầu ra. Hash/checksum có thể phát hiện thay đổi file nhưng không chứng minh nguồn đáng tin nếu hash lấy từ cùng nguồn không xác thực.

## Tóm tắt

- `grep`, `tail`, `less`, `sort` và `uniq` ghép thành pipeline phân tích log.
- `tail -F` hữu ích khi file log bị rotate/đổi tên.
- `tar` archive nhiều file; gzip/xz/zstd nén.
- Xem nội dung archive trước khi extract dữ liệu không tin cậy.
- Checksum phát hiện thay đổi nhưng authenticity cần nguồn tin cậy.
- Archive có thể đọc metadata và đường dẫn; staging giới hạn hậu quả khi giải nén.

## Tự kiểm tra

**`.gz` có thể lưu directory tree và permission một cách độc lập?** Gzip nén một stream; tar thường lưu cây file/metadata.

**Hash đúng chứng minh file đến từ tác giả tin cậy?** Chỉ khi hash được lấy qua kênh xác thực.

**`tail -f` luôn theo file mới sau rotation?** Không nhất thiết; hành vi phụ thuộc option và cách rotate.

**`tar -tzf` chứng minh archive an toàn để extract?** Không. Nó giúp xem entry và đọc stream, nhưng không xác nhận nguồn, không loại bỏ mọi rủi ro path/link, và không bảo đảm đủ dung lượng.

**Vì sao chạy `gzip file` không tạo archive của cả thư mục?** Gzip nén một stream/file; `tar` mới đóng gói nhiều path và metadata thành một cây archive.

## Đọc tiếp

Topic Linux Tools tiếp tục với build, linker và package cài đặt.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 2, tr. 39–42: gzip, tar, các mode create/extract/list, stream nén và công cụ nén khác.
- [GNU tar manual](https://www.gnu.org/software/tar/manual/) và [GNU gzip manual](https://www.gnu.org/software/gzip/manual/).
