---
title: "Log-structured filesystem: gom ghi, tìm phiên bản mới và thu hồi segment"
category: "Operating System"
tags: ["filesystem", "log structured", "storage"]
description: "Theo dấu một bản ghi từ lúc được gom vào segment đến khi inode map, checkpoint, cleaner và recovery tìm lại trạng thái mới nhất."
updated: 2026-10-28
translationKey: "operating-system/log-structured-filesystems"
---

Khi ứng dụng tạo một file nhỏ, filesystem không chỉ ghi nội dung file. Nó còn phải tạo inode, cập nhật directory, đánh dấu chỗ trống đã dùng và sửa metadata liên quan. Trên HDD, nhiều lần ghi nhỏ có thể buộc đầu đọc di chuyển liên tục. Tổng dung lượng ghi ít, nhưng thời gian định vị và chờ đĩa quay vẫn phải trả cho từng lần.

Log-structured filesystem (LFS) đổi cách tổ chức việc ghi: thay vì sửa block cũ ngay tại chỗ, nó gom data và metadata mới vào RAM, rồi ghi chúng thành một đoạn lớn liên tục ở vùng trống. Đổi lại, các phiên bản cũ trở thành rác cần dọn; filesystem cũng cần cách tìm phiên bản hiện hành sau mỗi lần ghi và sau crash.

## Gom nhiều thay đổi thành một lần ghi

Giả sử một chương trình sửa bốn block của file j rồi thêm một block vào file k. LFS có thể gom các block dữ liệu mới cùng inode mới của hai file vào một segment. Trong ví dụ sách, segment minh họa gồm bảy block: bốn block của j, inode của j, block mới của k và inode của k. Filesystem thực tế còn phải ghi các phần inode map và metadata directory tương ứng. Chương này nêu rằng ngay cả tạo file một block trên FFS cũng cần sửa sáu thứ: inode mới, inode bitmap, directory data, inode của directory, data block và data bitmap. LFS gom các loại cập nhật này để gửi thành một đợt lớn; điều đó giúp tránh nhiều ghi nhỏ, dù không tự xóa mọi chi phí của RAID.

Điểm chính là thiết bị nhận một vùng ghi dài, thay vì nhiều yêu cầu nhỏ cách nhau. Ghi hai block liên tiếp nhưng gửi chúng cách xa nhau về thời gian chưa chắc nhanh: trong lúc chờ, HDD có thể quay qua vị trí cần ghi, khiến yêu cầu kế tiếp chờ gần một vòng quay. Gom thành một đợt đủ lớn mới giúp chi phí định vị được chia cho nhiều byte.

Có thể ước lượng kích thước đợt ghi cần thiết bằng mô hình HDD đơn giản. Gọi T_position là thời gian định vị, R_peak là tốc độ truyền cực đại và D là dung lượng ghi trong một đợt. Thời gian ghi là T_position + D/R_peak, nên tốc độ hiệu dụng bằng D/(T_position + D/R_peak). Muốn đạt tỷ lệ F của tốc độ cực đại, ta giải được:

**D = (F / (1 − F)) × R_peak × T_position**

Với thời gian định vị 10 ms và tốc độ cực đại 100 MB/s, nếu muốn đạt 90% thì D = 9 MB. Muốn đạt 95% cần 19 MB; muốn đạt 99% cần 99 MB. Càng muốn sát mức cực đại, kích thước segment cần càng lớn. Ví dụ sách nói segment thực tế thường ở cỡ vài MB; con số cần thiết vẫn phụ thuộc mục tiêu và ổ đĩa. Buffer lớn cần nhiều RAM và có thể làm một thay đổi phải chờ lâu hơn trước khi được đẩy xuống đĩa. Công thức này là mô hình của sách cho HDD, không phải dự đoán hiệu năng cho mọi thiết bị hay filesystem.

## Tìm phiên bản inode mới nhất

Khi ghi nối tiếp vào vùng mới, inode không còn ở một vị trí cố định. Nếu chỉ biết inode number, filesystem chưa biết cần đọc bản inode nào. LFS giải quyết bằng một bảng ánh xạ trung gian:

| Cấu trúc | Nó giúp tìm gì? |
| --- | --- |
| Checkpoint region (CR) | Vị trí các phần mới nhất của inode map |
| Inode map (imap) | Vị trí hiện tại của từng inode number |
| Inode | Các block dữ liệu của file |
| Directory | Ánh xạ tên file sang inode number |

Hãy theo một block dữ liệu D của file có inode number k. LFS ghi D ở địa chỉ A0, ghi inode mới I[k] ở A1 để trỏ tới A0, rồi ghi phần inode map ở A2 để ánh xạ k → A1. Checkpoint region nằm tại vị trí cố định và trỏ tới phần imap mới nhất. Khi mở file, filesystem lần theo CR → imap → inode → data.

Tên trong directory vẫn trỏ tới inode number k, chứ không trỏ thẳng tới địa chỉ vật lý của inode. Vì vậy, khi inode được chuyển từ A1 sang vị trí mới, LFS chỉ cần cập nhật imap. Nó không phải sửa directory chứa file, directory cha của directory đó, rồi tiếp tục sửa mọi thư mục trên đường lên root. Inode map là tầng indirection giúp tránh chuỗi cập nhật đệ quy này.

Inode map cũng không bị ghi vào một vùng cố định mỗi khi file đổi. LFS ghi phần imap mới gần các thay đổi khác trong segment. Nếu imap luôn ở một chỗ cố định, mỗi lượt ghi data lại phải nhảy tới đó để cập nhật, làm mất lợi ích ghi tuần tự.

## Đọc file sau khi mount

Nếu chưa có gì trong RAM, LFS đọc checkpoint region để biết các phần imap mới nhất, rồi nạp inode map vào cache. Từ đó, khi biết inode number, nó tra imap để tìm inode hiện hành và tiếp tục theo pointer đến block dữ liệu. Trong trường hợp phổ biến khi imap đã cache, phần việc thêm vào so với filesystem Unix thông thường là tra cứu ánh xạ inode; đường đọc data vẫn dùng direct hoặc indirect pointer của inode.

Đối với đường dẫn như /home/mai/notes.txt, filesystem còn lần qua các directory. Mỗi directory lưu cặp tên và inode number. Tìm inode number của notes.txt xong, LFS tra imap để biết vị trí inode mới nhất. Directory không phải danh sách các địa chỉ inode vật lý, nhờ đó inode có thể di chuyển mà không làm hỏng mọi liên kết tên.

## Block cũ có thể còn sống

Ghi phiên bản mới không có nghĩa mọi block cũ lập tức thành rác. Nếu sửa block 0, LFS ghi block 0 mới và inode mới; phiên bản cũ của block 0 và inode cũ trở thành garbage. Nhưng nếu chỉ nối thêm block 1, inode mới vẫn có thể trỏ block 0 cũ cùng block 1 mới. Khi đó block 0 cũ vẫn live.

| Thao tác | Block dữ liệu cũ | Inode cũ |
| --- | --- | --- |
| Ghi đè block 0 bằng nội dung mới | Phiên bản cũ thành garbage | Bản inode cũ thành garbage |
| Nối thêm block 1 | Block 0 cũ vẫn live vì inode mới còn trỏ tới nó | Bản inode cũ thành garbage |

Phân biệt hai trường hợp này quan trọng khi thu hồi dung lượng. Nếu giải phóng nhầm block cũ còn được inode hiện hành tham chiếu, filesystem sẽ mất dữ liệu đang dùng.

## Cleaner xác định block nào còn được dùng

LFS chia log thành các segment để vừa ghi theo đợt lớn vừa dọn dung lượng theo vùng. Khi cần chỗ trống, cleaner đọc M segment cũ, xác định block nào còn live, chép các block live sang N segment mới với N < M, rồi đánh dấu M segment cũ có thể tái sử dụng. Nếu các segment được chọn chứa quá nhiều block live, phần lớn I/O chỉ dùng để di chuyển dữ liệu; vì thế chọn segment có ảnh hưởng trực tiếp đến tốc độ ghi.

Mỗi segment có thể mang segment summary ghi inode number và offset trong file của từng block. Với block tại địa chỉ A, cleaner lấy (inode number N, offset T) từ summary, tra imap để tìm inode hiện hành, rồi kiểm tra inode[T]. Nếu inode[T] vẫn bằng A, block còn live; nếu không, đó là phiên bản cũ. Version number giúp rút ngắn một số trường hợp: khi file bị xóa hoặc truncate, cleaner có thể loại các block mang version cũ mà chưa cần đọc thêm inode.

Chính sách cổ điển trong sách phân biệt segment nóng và lạnh. Segment nóng thường xuyên bị ghi đè; chờ thêm có thể khiến nhiều block trong đó tự trở thành garbage, giảm lượng dữ liệu phải chép. Segment lạnh ổn định hơn, nên nếu đã có nhiều chỗ trống thì dọn chúng sớm có thể hiệu quả hơn. Cleaner có thể chạy theo lịch, lúc hệ thống rảnh, hoặc khi cần vùng trống. Đây là heuristic, không phải quy tắc luôn tối ưu cho mọi workload. Buffer quá lâu cũng có thể làm I/O đọc bị trễ bởi một đợt ghi lớn và khiến workload gọi fsync thường xuyên mất lợi ích batching; chương dẫn một nghiên cứu lịch sử nêu đây là điểm yếu cần cân nhắc.

## Checkpoint, crash và roll-forward

Checkpoint region là mốc cố định để tìm inode map, nhưng nếu ghi checkpoint dở thì sau crash filesystem có thể không biết trạng thái nào hợp lệ. Trong thiết kế minh họa của sách, LFS giữ hai checkpoint region ở hai đầu đĩa và luân phiên ghi. Một cập nhật ghi header có timestamp, phần body rồi block cuối có timestamp. Khi khởi động, filesystem chọn bản mới nhất có dấu thời gian nhất quán.

Checkpoint được ghi định kỳ, vì vậy nó có thể cũ hơn những segment đã ghi sau đó. LFS bắt đầu recovery từ checkpoint hợp lệ rồi quét tiếp log để tìm các segment hoàn chỉnh hơn phía sau. Roll-forward áp dụng những cập nhật hợp lệ tìm được sau checkpoint. Vì vậy, checkpoint là điểm khởi đầu của recovery, không phải bản sao chứa mọi nội dung file và cũng không tự đảm bảo mọi thay đổi trước crash đều sẽ được giữ lại.

## Ý tưởng còn gặp trong filesystem hiện đại

Ghi bản mới ở chỗ khác rồi chuyển tham chiếu sang bản mới là ý tưởng chung của log-structured và copy-on-write; chúng giảm việc ghi đè tại chỗ nhưng phải quản lý phiên bản cũ và thu hồi không gian. NetApp WAFL biến một phần bản cũ thành snapshot để người dùng có thể khôi phục file đã ghi đè hoặc xóa nhầm, rồi vẫn thu hồi các phiên bản cũ về sau. Btrfs là filesystem copy-on-write có cây extent, snapshot, checksum cho data và metadata, cùng scrub để kiểm tra. Nó có chung một số động cơ thiết kế với LFS, nhưng không phải bản sao nguyên trạng của LFS trong sách. [Tài liệu kernel về Btrfs](https://docs.kernel.org/filesystems/btrfs.html) mô tả các đặc tính hiện hành.

SSD cũng ghi qua flash translation layer (FTL), nơi controller ánh xạ logical block sang vị trí flash và tự thu hồi block vật lý. Vì vậy, một filesystem có log/copy-on-write có thể tương tác với tầng ghi và garbage collection bên dưới. Không thể kết luận rằng LFS luôn nhanh hơn trên SSD chỉ vì thiết bị không có đầu đọc cơ học.

## Tự kiểm tra

**Muốn đạt 95% peak trong ví dụ 10 ms và 100 MB/s thì cần buffer bao nhiêu?** Thay F = 0.95 vào công thức: D = 0.95/0.05 × 100 MB/s × 0.01 s = 19 MB.

**File k có block 0 ở A0. Khi nối thêm block 1 tại A4, inode mới trỏ tới A0 và A4. A0 còn live không?** Còn. Cleaner kiểm tra inode hiện hành và thấy offset 0 vẫn trỏ tới A0.

**Vì sao LFS cần inode map nếu directory đã chứa tên file?** Directory cho biết inode number, còn inode map cho biết inode number ấy hiện nằm ở đâu. Nếu directory lưu địa chỉ vật lý, mỗi lần inode di chuyển sẽ buộc sửa directory và có thể lan thành nhiều cập nhật cha.

**Roll-forward có thể khôi phục mọi thao tác diễn ra sau checkpoint không?** Không. Nó chỉ áp dụng các segment hợp lệ tìm được; cập nhật chưa được ghi bền hoặc ghi dở có thể không tồn tại sau recovery.

## Đọc tiếp

Đọc [journal và crash consistency](/vi/notes/operating-system/crash-consistency-and-journaling/) để so sánh cách ghi log của filesystem với journaling; đọc tiếp [toàn vẹn và phục hồi dữ liệu](/vi/notes/operating-system/filesystem-integrity-and-recovery/) để phân biệt recovery metadata với phát hiện corruption.
