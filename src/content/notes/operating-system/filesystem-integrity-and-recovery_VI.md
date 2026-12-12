---
title: "Filesystem integrity: checksum, lỗi từng phần và khả năng phục hồi"
category: "Operating System"
tags: ["filesystem", "integrity", "recovery", "storage"]
description: "Phân loại lỗi lưu trữ, theo checksum từ lúc ghi đến lúc đọc, rồi xem khi nào redundancy và scrub có thể phục hồi dữ liệu."
updated: 2026-10-29
translationKey: "operating-system/filesystem-integrity-and-recovery"
---

Một ổ đĩa không nhất thiết chỉ có hai trạng thái: còn tốt hoàn toàn hoặc hỏng hoàn toàn. Nó có thể đọc được phần lớn dữ liệu nhưng không đọc được một sector; cũng có thể trả về dữ liệu sai mà không báo lỗi. Khi dữ liệu sai được trả về như thể bình thường, ứng dụng không có cách tự biết nếu hệ thống lưu trữ không kiểm tra nó.

Muốn bảo vệ dữ liệu, ta cần trả lời riêng ba câu hỏi: cấu trúc filesystem còn nhất quán không, byte đọc ra có đúng nội dung đã ghi không, và thay đổi đã được xác nhận có thật sự bền qua mất điện không. **fsck**, checksum, journal và backup giải quyết các phần khác nhau của bài toán.

## Hai kiểu lỗi trên một ổ đĩa vẫn đang hoạt động

Mô hình RAID đơn giản thường giả sử một ổ hoặc đang hoạt động hoặc đã hỏng hoàn toàn (*fail-stop*). Thực tế còn có dạng lỗi từng phần (*fail-partial*):

| Lỗi | Điều gì xảy ra khi đọc? | Hệ thống thường nhìn thấy gì? |
| --- | --- | --- |
| Latent sector error (LSE) | Một block không đọc được | Thiết bị trả lỗi đọc; lỗi được phát hiện |
| Corruption im lặng | Block đọc được nhưng chứa dữ liệu sai | Không có lỗi đọc; sai lệch chỉ lộ ra nếu có kiểm tra nội dung |
| Misdirected write | Dữ liệu được ghi nhầm địa chỉ hoặc nhầm thiết bị | Block đích có thể đọc được, nhưng không phải block được yêu cầu |
| Lost write | Thiết bị báo ghi xong nhưng nội dung cũ vẫn còn | Đọc lại thấy dữ liệu cũ; checksum cũ đi cùng dữ liệu cũ vẫn khớp |

Chương 44 dẫn một nghiên cứu lịch sử trên hơn 1,5 triệu ổ trong khoảng ba năm. Trong hai nhóm giá của nghiên cứu, tỷ lệ ổ có ít nhất một LSE là 9,40% ở nhóm giá thấp và 1,40% ở nhóm giá cao; tỷ lệ có corruption lần lượt là 0,50% và 0,05%. Nghiên cứu thường xếp ổ SATA vào nhóm giá thấp, còn SCSI hoặc Fibre Channel vào nhóm giá cao. Đây là kết quả của nhóm ổ được khảo sát, không phải tỷ lệ hiện hành áp dụng cho mọi ổ. Các kết quả còn cho thấy số LSE tăng theo dung lượng ổ; tỷ lệ lỗi hằng năm thường cao hơn vào năm thứ hai. Nhiều ổ có LSE vẫn có dưới 50 lỗi, nhưng một ổ đã có LSE dễ gặp thêm LSE; nhóm ổ giá cao có hơn một LSE vẫn có khả năng phát sinh thêm gần như nhóm giá thấp. Với corruption, tỷ lệ thay đổi theo model và tuổi ổ, ít phụ thuộc workload/dung lượng, thường chỉ có vài lỗi trên mỗi ổ, và chỉ tương quan yếu với LSE. Cả hai loại lỗi đều có tính cục bộ theo không gian và thời gian; corruption không độc lập hoàn toàn trong cùng ổ hoặc giữa các ổ của một RAID. Scrub đã giúp tìm ra nhiều LSE trong nghiên cứu. Vì vậy, không nên tính xác suất như thể mọi block và mọi ổ đều độc lập.

LSE dễ xử lý hơn corruption im lặng vì thiết bị đã nói rõ block không đọc được. Nếu mirror còn bản đọc được, hệ thống thử bản kia; nếu có parity và các block còn lại đọc được, nó có thể tái dựng block. Nhưng khi một ổ đã hỏng hoàn toàn và quá trình rebuild phải đọc toàn bộ các ổ còn lại, chỉ một LSE trong dữ liệu cần dùng cũng có thể làm quá trình tái dựng thất bại nếu redundancy không đủ. Hai parity, như ý tưởng RAID-DP trong sách hoặc RAID 6, tăng khả năng chịu đồng thời nhiều lỗi; chúng vẫn không thay thế checksum nội dung hay backup.

## Checksum nối nội dung với một dấu kiểm

Checksum là giá trị ngắn tính từ một vùng dữ liệu. Khi ghi, hệ thống lưu checksum cùng hoặc bên cạnh dữ liệu. Khi đọc, nó tính lại checksum từ byte vừa nhận và so sánh:

1. Đọc block D và checksum đã lưu C_s(D).
2. Tính checksum mới C_c(D) trên block vừa đọc.
3. Nếu C_s(D) = C_c(D), block qua được phép kiểm tra này.
4. Nếu hai giá trị khác nhau, dữ liệu đã đổi hoặc hỏng; hệ thống cần báo lỗi hoặc tìm bản khác.

Checksum khớp chỉ cho biết không phát hiện sai lệch theo hàm đang dùng. Nó không chứng minh nội dung là đúng tuyệt đối: hai đầu vào khác nhau có thể va chạm thành cùng một checksum, và nếu data lẫn checksum cùng bị thay theo cách nhất quán thì phép so sánh có thể không phát hiện ra.

Các hàm checksum khác nhau đánh đổi tốc độ và khả năng phát hiện lỗi:

| Hàm | Ý tưởng | Giới hạn hoặc điểm cần nhớ |
| --- | --- | --- |
| XOR | XOR các word tương ứng trong block | Hai bit đổi cùng vị trí có thể triệt tiêu nhau |
| Cộng modulo | Cộng các word và bỏ phần tràn | Nhanh, nhưng có thể bỏ sót một số thay đổi như dịch chuyển dữ liệu |
| Fletcher | Tính hai tổng tích lũy modulo 255 | Biến thể trong sách phát hiện mọi lỗi một bit, lỗi hai bit và nhiều lỗi dạng burst; cần xác định biến thể khi triển khai |
| CRC | Xem chuỗi bit như đa thức rồi lấy phần dư theo đa thức đã thống nhất | Dùng rộng rãi để phát hiện lỗi truyền/lưu trữ; vẫn có collision và không phải mã xác thực |

Trong biến thể Fletcher được mô tả, với từng byte dᵢ, ta cập nhật s₁ = (s₁ + dᵢ) mod 255 rồi s₂ = (s₂ + s₁) mod 255; checksum là cặp (s₁, s₂). Tính luỹ tiến giúp checksum phản ánh cả byte lẫn thứ tự của chúng. Ví dụ ngắn sau bắt đầu với s₁ = s₂ = 0; đây là dữ liệu minh hoạ để thấy cách cập nhật, không phải định dạng checksum của một filesystem cụ thể.

### Fletcher: cùng tổng byte, khác thứ tự

| Byte được xử lý | Dữ liệu `[1, 2, 3]`: s₁ | s₂ | Dữ liệu `[3, 2, 1]`: s₁ | s₂ |
| --- | ---: | ---: | ---: | ---: |
| Ban đầu | 0 | 0 | 0 | 0 |
| Byte thứ nhất | 1 | 1 | 3 | 3 |
| Byte thứ hai | 3 | 4 | 5 | 8 |
| Byte thứ ba | 6 | 10 | 6 | 14 |

Cả hai dãy có cùng tổng byte nên cùng `s₁ = 6`, nhưng `s₂` khác vì mỗi byte được cộng vào tổng tích luỹ ở số bước còn lại khác nhau. Điều đó giúp Fletcher phát hiện ví dụ đảo thứ tự này; nó không loại bỏ mọi collision. Ví dụ trong sách lấy 16 byte thành bốn word 32-bit, XOR theo từng cột và nhận checksum `0x201b9403`. Nếu hai word cùng đổi một bit ở cùng vị trí, bit đó bị XOR hai lần và kết quả checksum không đổi. Vì vậy, XOR minh họa ý tưởng checksum nhưng không đủ để bảo vệ tổng quát. Dù dùng hàm nào, checksum hữu hạn đều nén dữ liệu dài thành dấu ngắn nên không thể loại bỏ mọi collision.

## Vị trí lưu checksum cũng quan trọng

Có hai kiểu bố trí đơn giản:

- Thiết bị có thể dành thêm 8 byte cho mỗi block 512 byte, tạo sector 520 byte chứa data và checksum cùng nhau. Khi cập nhật một block, checksum mới có thể được ghi chung lượt.
- Nếu thiết bị chỉ ghi sector kích thước chuẩn, filesystem có thể gom nhiều checksum vào một sector riêng rồi lưu các data block tương ứng kế tiếp. Khi sửa một block, nó có thể phải đọc sector checksum, ghi lại sector checksum và ghi data: một lần đọc cộng hai lần ghi trong ví dụ của sách.

Cách thứ hai dùng được trên thiết bị phổ thông nhưng có thể thêm I/O. Cách thứ nhất phụ thuộc thiết bị hỗ trợ định dạng sector như vậy. Thiết kế phải cân nhắc kích thước đơn vị ghi thực sự, không chỉ kích thước hàm checksum.

Checksum cũng nên gắn với đúng block. Nếu lưu thêm danh tính dự kiến như số thiết bị và địa chỉ block, khi đọc block số 4 trên disk 10 mà metadata lại nói nó là disk 10, block 7, ta có thể phát hiện dữ liệu đã bị ghi nhầm chỗ. Chỉ checksum nội dung thì chưa đủ: nội dung hợp lệ của block khác vẫn có thể có checksum hợp lệ.

Lost write cần thông tin khác. Nếu data cũ và checksum cũ cùng còn nguyên sau khi thiết bị báo ghi thành công, chúng vẫn khớp với nhau và vị trí vật lý vẫn đúng. Hai cách phát hiện được sách nêu là đọc lại ngay sau mỗi lần ghi (read-after-write) hoặc giữ checksum của data trong metadata cha như inode/indirect block. Trong mô hình sách, một lần ghi block vốn cần một I/O; read-after-write thêm một lần đọc kiểm tra, thành hai I/O cho block đó — gấp đôi **số thao tác I/O** trong ví dụ đơn giản. Điều đó không có nghĩa thời gian thực tế luôn gấp đôi: cache, queueing, parallelism và thiết bị quyết định thời gian. Với checksum ở metadata cha, checksum mới kỳ vọng nội dung mới; nếu data mới bị mất nhưng metadata mới đã bền, hai phía không khớp. Cách này phụ thuộc thứ tự ghi. Read-after-write cũng chỉ xác nhận kết quả mà đường đọc trả về; nếu dữ liệu vẫn ở cache có thể mất điện, nó chưa tự chứng minh byte đã xuống môi trường bền. Không cách nào loại trừ trường hợp cả hai lần ghi cùng bị mất.

## Scrub để kiểm tra dữ liệu ít khi được đọc

Checksum chỉ được kiểm tra khi có ai đó đọc block, trừ khi hệ thống chủ động quét. Một file ít được mở có thể nằm nhiều năm mà không ai xác nhận checksum; trong lúc đó các bản sao khác cũng có thể hỏng.

Scrub định kỳ đọc các block và so checksum để phát hiện lỗi tiềm ẩn sớm hơn. Nếu còn redundancy đáng tin, hệ thống có thể lấy bản tốt hoặc tái dựng block rồi sửa bản lỗi. Scrub không tạo ra bản sao dự phòng và không thể sửa nếu mọi bản đều hỏng. Nó cũng tiêu thụ băng thông thiết bị, CPU và thời gian; lịch/quota phải tránh để công việc nền làm nghẽn tải ứng dụng.

Phân biệt scrub với rebuild/resilver: rebuild thường tạo lại redundancy đã mất sau khi thiết bị hỏng; scrub chủ yếu kiểm tra dữ liệu hiện có. Trong OpenZFS, tài liệu phân biệt resilver cho dữ liệu thiếu với scrub quét checksum toàn pool; scrub có thể sửa block hỏng khi pool còn bản hợp lệ. [Tài liệu OpenZFS về scrub và resilver](https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Operations/Scrub%20and%20Resilver.html).

## Chi phí và phạm vi bảo vệ

Với checksum 8 byte cho block 4 KiB, phần lưu checksum xấp xỉ 8/4096 = 0,195% dung lượng data. Khi ghi, CPU tính checksum; khi đọc, CPU tính lại. Có thể gộp việc copy byte và tính checksum vào cùng một lượt xử lý để giảm công việc phụ. Nếu checksum lưu tách khỏi data, có thể cần I/O riêng; scrub cũng tạo thêm đọc nền. Khi data được cache trong RAM, hệ thống có thể cần giữ checksum tương ứng trong lúc xử lý; nếu giữ checksum lâu để bảo vệ cả nội dung RAM, phần bộ nhớ này cũng làm tăng chi phí RAM.

Checksum phát hiện lỗi ngẫu nhiên, không xác thực người gửi. Kẻ tấn công có quyền sửa cả dữ liệu lẫn checksum có thể tính lại checksum. Xác thực nội dung trước một bên không có khóa cần MAC/HMAC hoặc chữ ký số cùng cơ chế bảo vệ khóa; mục tiêu đó khác với phát hiện lỗi thiết bị. [RFC 2104 mô tả HMAC](https://www.rfc-editor.org/rfc/rfc2104.html).

Tính năng thực tế phụ thuộc filesystem. ext4 có feature metadata_csum để kiểm tra nhiều cấu trúc metadata và journal; tên feature phản ánh phạm vi metadata, không đồng nghĩa mọi file data đều có checksum. ext4 còn có fs-verity tùy chọn để xác minh file chỉ đọc bằng Merkle tree. Muốn xác thực file trước một nguồn không đáng tin, ứng dụng còn phải tin cậy digest hoặc chữ ký gắn với file; Merkle tree tự nó không chứng minh ai tạo file. Btrfs hỗ trợ checksum cả data lẫn metadata và scrub. OpenZFS kiểm tra checksum khi đọc và dùng scrub để quét dữ liệu; khả năng tự sửa cần có bản dư thừa hợp lệ. Xem [tài liệu checksum của ext4](https://docs.kernel.org/filesystems/ext4/checksums.html), [tài liệu Btrfs của kernel](https://docs.kernel.org/filesystems/btrfs.html), và [tài liệu fs-verity](https://docs.kernel.org/filesystems/fsverity.html).

## Đừng nhầm integrity với consistency hay durability

Filesystem checker như fsck đối chiếu cấu trúc: directory, inode, block allocation và metadata có tham chiếu hợp lệ không. Journal ghi nhận transaction để khôi phục một số cập nhật metadata sau crash. Checksum kiểm tra byte có khớp dấu đã lưu không. Backup giữ một bản độc lập để khôi phục khi bản chính mất.

Các cơ chế này bổ sung cho nhau. Mount thành công không chứng minh mọi byte của mọi file đúng. Journal replay xong không chứng minh data block không bị silent corruption. Checksum mismatch không tự sửa nội dung nếu không còn bản tốt. Snapshot cùng volume không thay thế backup độc lập.

## Tự kiểm tra

**Block `[1, 2, 3]` đổi thành `[3, 2, 1]` thì Fletcher cho kết quả nào?** `s₁` vẫn là 6 nhưng `s₂` đổi từ 10 thành 14, nên trace này được phát hiện. Điều đó minh họa khả năng xét thứ tự byte, không chứng minh mọi thay đổi đều cho checksum khác.

**Thiết bị báo không đọc được block nhưng các bản parity còn đọc được: đây là LSE hay silent corruption?** Đây là LSE. Lỗi đọc được phát hiện; hệ thống có thể thử phục hồi bằng mirror/parity nếu redundancy còn đủ.

**Block cũ và checksum cũ cùng còn nguyên sau một lost write. Checksum đặt ngay cạnh block có phát hiện được không?** Không nhất thiết. Cả hai vẫn có thể khớp. Checksum cha kỳ vọng phiên bản mới hoặc read-after-write có thể phát hiện, với chi phí và giả định riêng.

**Một checksum mismatch được phát hiện trong mirror. Có thể sửa ngay không?** Chỉ khi hệ thống biết bản còn lại hợp lệ hoặc có checksum/reference khác xác nhận nó. Parity mismatch một mình không luôn chỉ ra bản nào đúng.

**Vì sao phải scrub dữ liệu chưa từng được đọc gần đây?** Vì checksum chỉ được kiểm khi đọc; scrub chủ động quét trước khi lỗi tích lũy làm hỏng mọi bản có thể phục hồi.

**Trong mô hình đơn giản, một lần ghi ban đầu là một I/O. Read-after-write cần bao nhiêu I/O, và có thể suy ra thời gian gấp đôi không?** Cần hai thao tác I/O; không thể suy ra thời gian thực tế gấp đôi.

## Đọc tiếp

Đọc [RAID rebuild và failure mode](/vi/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) để theo dõi redundancy khi ổ lỗi; đọc [journal và crash consistency](/vi/notes/operating-system/crash-consistency-and-journaling/) để phân biệt thứ tự ghi với khả năng kiểm tra nội dung.

## Nguồn

- *Operating Systems: Three Easy Pieces*, Chapter 44, “Data Integrity and Protection” (supplied PDF pp. 543–553; printed chapter pp. 1–11). Historical drive-cohort measurements and device-layout examples are reported in the book’s 2014 edition.
