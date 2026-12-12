---
title: "Journaling mode: data, ordered và writeback"
category: "Operating System"
tags: ["filesystem", "journaling", "ext4", "crash consistency"]
description: "So sánh các mức journaling điển hình và hiểu thứ tự ghi liên quan tới dữ liệu file sau crash."
updated: 2026-10-28
translationKey: "operating-system/filesystem-journaling-modes"
---

Một lần tạo hoặc thay file có thể chạm ít nhất hai loại dữ liệu: **data block** chứa byte của file và **metadata** ghi inode, kích thước, vùng block và directory entry. Journal giúp filesystem phục hồi các thay đổi metadata theo transaction. Nhưng “metadata được journal” và “mọi byte mới của ứng dụng đã bền” là hai điều khác nhau.

Để so sánh, ta xét một file mới `/docs/report`: nội dung nằm trong block `D`, còn metadata `M` làm cho inode và tên file trỏ tới `D`. Các mode dưới đây là ba lựa chọn `data=` của ext4 trên Linux; mặc định được tài liệu kernel mô tả là `data=ordered`, nhưng cấu hình mount thực tế của máy vẫn cần được kiểm tra.

| Mode | File data có đi qua journal? | Thứ tự chính | Điều crash có thể để lại | Đổi lại |
| --- | --- | --- | --- | --- |
| `data=writeback` | Không | Không buộc `D` xuống filesystem trước khi transaction metadata được commit | `M` có thể được phục hồi trong khi `D` chưa được ghi; file gần đây có thể thấy byte cũ hoặc dữ liệu không đúng | Ít ràng buộc ghi data nhất trong ba mode |
| `data=ordered` | Không; journal chứa metadata | Các data block liên quan được đẩy ra vị trí chính thức trước khi metadata transaction tham chiếu tới chúng được commit | Giảm nguy cơ metadata mới trỏ tới data chưa ghi, nhưng không biến mọi lần ghi file thành bền hoặc nguyên tử | Giữ thứ tự cần cho metadata với ít ghi journal hơn full data journaling |
| `data=journal` | Có; cả data và metadata | Data được ghi vào journal trước, rồi mới tới vị trí chính thức | Transaction đã commit có thể được replay để khôi phục cả phần data được journal | Thường ghi data hai lượt; ext4 tắt delayed allocation và `O_DIRECT` ở mode này |

## Theo transaction từ buffer đến journal

Trong ext4, JBD2 tổ chức journal thành các transaction. Một transaction có thể chứa descriptor trỏ tới block cần ghi, các block dữ liệu/metadata hoặc record thu hồi block, rồi một **commit block**. Commit block chỉ đánh dấu transaction hoàn chỉnh; nếu record commit thiếu hoặc checksum không khớp, recovery bỏ transaction đó. Khi hệ thống khởi động lại, các transaction hợp lệ được replay tới vị trí chính thức.

Giả sử `/docs/report` chưa tồn tại. Ứng dụng ghi nội dung mới vào `D`, còn transaction cần cập nhật `M` để tên file và inode truy cập được. Thứ tự của ba mode tạo ra kết quả khác nhau:

1. Với `data=writeback`, ext4 không ghi `D` vào journal và không giữ thứ tự giữa `D` với `M`. Nếu transaction metadata đã được commit nhưng máy mất điện trước khi `D` xuống thiết bị, recovery có thể khôi phục tên và kích thước file mà phần data vẫn cũ hoặc không đúng.
2. Với `data=ordered`, ext4 vẫn chỉ journal metadata, nhưng buộc data block liên quan xuống filesystem trước khi commit transaction metadata tham chiếu tới block ấy. Nếu crash trước commit, thay đổi metadata chưa được công bố qua journal; nếu commit hợp lệ, block data liên quan đã được ghi theo thứ tự mode yêu cầu.
3. Với `data=journal`, `D` và `M` đi qua journal. Chỉ sau khi payload journal được ghi và flush theo protocol mới có commit marker. Nếu crash sau commit nhưng trước checkpoint, recovery replay các block từ journal; nếu crash trước commit, transaction chưa được công bố và bị bỏ qua.

Journaling có chi phí vì cùng một data block có thể được ghi vào journal rồi ghi lần nữa về vị trí chính thức. Đây là lý do full data journaling đổi phạm vi recovery lấy thêm I/O. Commit block và flush cũng quan trọng: chỉ thấy lệnh ghi hoàn tất ở một tầng không tự chứng minh dữ liệu đã qua mọi cache có khả năng mất điện.

## Ordered không đồng nghĩa dữ liệu ứng dụng đã bền

`data=ordered` bảo vệ một quan hệ thứ tự cụ thể giữa data block và metadata transaction. Nó không phải lời hứa rằng mọi lần `write()` đã trả về đều sống qua mất điện. `write()` có thể mới đưa byte vào page cache; ứng dụng cần giao thức đồng bộ phù hợp, thường gồm đồng bộ file và directory khi tạo hoặc thay tên file. `rename()` nguyên tử về namespace cũng không tự đồng bộ mọi byte và metadata xuống thiết bị.

Một giới hạn nữa là ví dụ trên nói về data block mới mà metadata transaction sắp tham chiếu. Không được suy ra rằng ordered mode làm cho một lần ghi đè nhiều block cũ trở thành thao tác nguyên tử, hoặc bảo đảm toàn bộ nội dung mới nhất sau crash. Xem [crash consistency và journaling](/vi/notes/operating-system/crash-consistency-and-journaling/) để theo dõi các điểm mất điện, commit và `fsync` riêng.

## Fast commit trong ext4

Kernel Linux hiện mô tả fast commit cho `data=ordered`: thay vì ghi toàn bộ metadata block của transaction theo lối thông thường, ext4 có thể ghi phần delta tối thiểu cần để dựng lại metadata đã đổi. Fast commit dùng vùng log riêng trong journal; khi vùng đó đầy, fast commit không áp dụng được hoặc timer commit đến hạn, ext4 quay về full commit. Tính năng phải được bật khi tạo filesystem. Cách rút ngắn commit này thay đổi lượng metadata phải ghi, không đổi thành transaction ứng dụng nhiều file và không tự thay yêu cầu `fsync`.

## Chọn và kiểm tra mode

Mode phù hợp tùy workload, giới hạn crash cần chịu và khả năng của thiết bị. Full data journaling tăng lượng ghi; writeback nới thứ tự giữa data và metadata; ordered nằm giữa với cam kết thứ tự hẹp hơn. Không mode nào sửa được cache phần cứng nói sai về flush, thay thế backup, hay bảo đảm chương trình đã gọi đồng bộ đúng lúc.

Khi cần biết máy đang chạy thế nào, hãy xem tùy chọn mount hiệu lực của filesystem thay vì đoán theo tên distro hoặc nội dung `fstab`. Tài liệu kernel mô tả các hành vi của ext4; kernel, tùy chọn mount và tính năng filesystem cụ thể vẫn quyết định cấu hình thật.

## Tóm tắt

- `data=writeback` journal metadata nhưng không giữ thứ tự data trước metadata commit.
- `data=ordered` journal metadata và đẩy data liên quan ra trước commit metadata.
- `data=journal` đưa cả data lẫn metadata qua journal, đổi lấy thêm ghi.
- JBD2 chỉ replay transaction có commit hợp lệ; checksum và flush thuộc đường bảo vệ đó.
- Ordered mode không đồng nghĩa `write()` đã bền, hay mọi lần ghi đè đều nguyên tử.
- ext4 fast commit ghi delta metadata trong một số trường hợp; nó không phải transaction ứng dụng.

## Tự kiểm tra

**Tạo file lớn rồi `write()` trả về trong `data=ordered`: có thể kết luận mọi byte đã bền?** Không. Mode quy định thứ tự data/metadata; muốn bảo đảm qua crash cần protocol sync đúng.

**Transaction JBD2 có payload nhưng không có commit hợp lệ: recovery làm gì?** Bỏ transaction đó; payload chưa chứng minh nó đã được commit.

**`data=journal` có làm một quy trình cập nhật nhiều file thành một transaction không?** Không. Journal transaction của filesystem và transaction logic của ứng dụng có phạm vi khác nhau.

## Đọc tiếp

Kết hợp với [crash consistency](/vi/notes/operating-system/crash-consistency-and-journaling/) và [I/O durability](/vi/notes/operating-system/io-durability-contracts/).

## Nguồn đối chiếu

[Linux kernel, ext4 — Data Mode](https://docs.kernel.org/7.0/admin-guide/ext4.html#data-mode) mô tả ba mode và hành vi `data=ordered`; [Linux kernel, JBD2 journal](https://docs.kernel.org/filesystems/ext4/journal.html) mô tả transaction, commit block, replay, checksum và fast commit. Đây là mô tả triển khai ext4 trong tài liệu kernel hiện hành, không phải quy tắc áp dụng cho mọi filesystem.
