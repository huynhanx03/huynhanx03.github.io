---
title: "Locality trong filesystem: FFS đặt dữ liệu theo workload ra sao?"
category: "Operating System"
tags: ["filesystem", "locality", "ffs", "storage"]
description: "Theo một layout bị phân mảnh, hiểu cylinder group của FFS và đối chiếu locality với cách ext4 cấp phát hiện nay."
updated: 2026-10-29
translationKey: "operating-system/filesystem-locality-and-ffs"
sources:
  - title: "Operating Systems: Three Easy Pieces, Chapter 41: Locality and The Fast File System"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-ffs.pdf"
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 allocation policy"
    url: "https://docs.kernel.org/filesystems/ext4/allocators.html"
  - title: "Linux kernel documentation: ext4 global structures"
    url: "https://docs.kernel.org/filesystems/ext4/globals.html"
---

Một file có thể gồm các block liền nhau theo thứ tự logic, nhưng nằm rải rác trên thiết bị. Trên ổ đĩa quay (HDD), đọc file đó có thể buộc đầu đọc di chuyển qua lại; thời gian tìm vị trí đôi khi lớn hơn thời gian truyền dữ liệu. Filesystem vì vậy không chỉ cần tìm block trống. Nó còn cần dự đoán dữ liệu nào thường được dùng cùng nhau và đặt chúng gần nhau.

Fast File System (FFS) là một ví dụ kinh điển về cách thiết kế theo đặc tính thiết bị. Ta sẽ dùng nó để hiểu locality, fragmentation và chính sách cấp phát, sau đó đối chiếu với block group và allocator của Linux ext4 hiện nay. Các cấu trúc cụ thể của FFS là lịch sử; nguyên tắc đoán workload rồi chọn vị trí vẫn còn hữu ích.

## Vì sao layout cũ làm tuần tự thành ngẫu nhiên?

Filesystem UNIX đời đầu có layout đơn giản: superblock, vùng inode, vùng data và free list chứa các block trống. Khi cần block, allocator lấy block kế tiếp trong free list. Cách này dễ xây dựng nhưng không cố giữ dữ liệu của cùng file gần nhau. Xóa file để lại những khoảng trống rời rạc; file mới có thể phải ghép các khoảng đó lại thành một file logic.

Giả sử ban đầu có bốn file, mỗi file hai block:

```text
A1 A2 B1 B2 C1 C2 D1 D2
```

Xóa B và D tạo ra hai khoảng trống. Cấp một file E dài bốn block từ các khoảng ấy có thể cho layout:

```text
A1 A2 E1 E2 C1 C2 E3 E4
```

Đọc E theo thứ tự logic lúc này đọc E1, E2, phải định vị lại, rồi mới đọc E3, E4. File vẫn đúng về nội dung, nhưng một lần đọc tuần tự đã biến thành nhiều lần định vị. Khi kiểu phân mảnh này tích lũy, nghiên cứu Berkeley được sách dẫn lại đo được filesystem cũ chỉ đạt khoảng 2% tổng băng thông đĩa. Đây là kết quả lịch sử trên hệ thống và workload thời đó, không phải benchmark cho filesystem hiện nay.

Kích thước block cũng tạo ra một đánh đổi. Block 512 byte giảm phần dung lượng bị bỏ phí trong file nhỏ, nhưng nhiều block nhỏ làm tăng số lần định vị và chi phí mỗi lần truyền. Block lớn hơn gom được nhiều dữ liệu vào một lần I/O, nhưng file nhỏ có thể chỉ dùng một phần block. Filesystem phải chọn đơn vị cấp phát dựa trên cả chi phí truy cập lẫn dung lượng lãng phí bên trong block.

## Locality là một giả thuyết về workload

Hai file cùng thư mục thường được mở gần nhau khi build một project; inode và data của một file cũng thường cần được đọc trong cùng thao tác. Nếu đặt các đối tượng liên quan gần nhau, HDD giảm seek. Với SSD không còn đầu đọc cơ học, nhưng gom dữ liệu vẫn có thể giảm số request và tăng kích thước mỗi request. Locality có ích theo cách khác tùy thiết bị; không nên áp nguyên xi tối ưu cho HDD lên mọi SSD.

Sách kiểm tra giả thuyết “file gần nhau trong cây thư mục thường được truy cập gần nhau” bằng trace SEER. Khoảng cách giữa hai lần mở được tính bằng số cạnh phải đi lên tới thư mục tổ tiên chung: mở lại cùng file có khoảng cách 0; mở file khác cùng thư mục có khoảng cách 1; chuyển giữa `proj/src/foo.c` và `proj/obj/foo.o` có khoảng cách 2 vì `proj` là tổ tiên chung.

Trong trace được đo, khoảng 7% lần mở là mở lại file vừa dùng; gần 40% là cùng file hoặc file khác trong cùng thư mục; khoảng 25% tiếp theo có khoảng cách 2. Trace xáo ngẫu nhiên các file có locality thấp hơn, nhưng vẫn có khoảng cách hữu hạn vì mọi đường dẫn cuối cùng đều chung tổ tiên root. Đây là một lý do hợp lý để đặt các file trong cùng thư mục gần nhau, đồng thời cũng chỉ ra điểm mù: FFS không tự nhận ra quan hệ giữa `src` và `obj` ở hai thư mục anh em. Kết quả SEER là dữ liệu năm 1994 trên nhóm workstation cụ thể, không phải quy luật cho mọi workload.

## Cylinder group gom metadata và data

FFS chia HDD thành các **cylinder group**. Cylinder là các track nằm cùng khoảng cách từ tâm trên nhiều mặt đĩa; một group gom một số cylinder liên tiếp để vùng đọc có khả năng ở gần nhau. Mỗi group quản lý inode và data block riêng, thay vì để toàn bộ inode ở một đầu đĩa còn data nằm ở đầu kia.

Trong mô hình FFS của sách, một group có bản sao superblock, inode bitmap, data bitmap, vùng inode và vùng data. Hai bitmap cho allocator biết inode/block nào còn trống; vùng inode và data giữ những đối tượng mà group quản lý. Bản sao superblock giúp còn có thể mount nếu một bản bị hỏng.

Ổ đĩa hiện đại thường không cho filesystem biết cylinder vật lý nào đang chứa một logical block. Linux ext2/3/4 vì vậy tổ chức không gian địa chỉ logic thành **block group**, chứ không thể giả định cylinder group đúng nghĩa vật lý. ext4 đặt metadata tĩnh theo group, nhưng bản sao superblock được bố trí theo feature và group được chọn; sơ đồ “mỗi group có một bản” của FFS không phải layout chung cho mọi filesystem.

## Các heuristic đặt dữ liệu liên quan gần nhau

FFS dùng một quy tắc dễ nhớ: đặt thứ có khả năng được dùng cùng nhau gần nhau, đồng thời tránh để một đối tượng chiếm hết chỗ của các đối tượng liên quan khác.

| Đối tượng | Heuristic của FFS | Lý do |
| --- | --- | --- |
| Directory mới | Chọn group có ít directory nhưng còn nhiều inode trống | Cân bằng directory và để file con có chỗ được cấp cùng group |
| File mới | Cố đặt inode và data block của file trong cùng group | Mở file thường cần đọc inode rồi mới tới data |
| Các file trong một directory | Cố đặt trong group của directory | Build hoặc duyệt một thư mục thường dùng nhiều file trong đó |
| File rất lớn | Sau một đoạn đầu, đặt chunk kế tiếp ở group khác | Giữ chỗ trong group cho file liên quan khác |

Đây là heuristic, không phải bảo đảm mọi file được đặt đúng chỗ hay mọi truy cập đều nhanh. Filesystem gần đầy có ít vùng trống phù hợp hơn; dữ liệu có thể phân mảnh, và workload thực tế có thể không giống giả định của allocator.

### Tạo một file một block phải cập nhật nhiều cấu trúc

Giả sử `/foo` đã tồn tại và ta tạo `/foo/bar.txt` với 4 KiB dữ liệu. Filesystem phải cấp inode, ghi dữ liệu, rồi thêm tên `bar.txt` vào directory cha. Trong mô hình của sách, riêng việc cấp inode và block dữ liệu đã cần ít nhất bốn lần ghi cấu trúc: inode bitmap, inode mới, data bitmap và block chứa nội dung. Directory cha còn phải ghi entry trỏ tới inode mới, đồng thời cập nhật metadata như kích thước và thời gian sửa đổi.

Nếu block directory hiện tại hết chỗ, filesystem phải cấp thêm block cho directory, cập nhật data bitmap và inode của `/foo`; các thay đổi này làm lượng ghi tăng thêm. Con số “bốn lần ghi” là phép đếm cấu trúc trên đĩa trong ví dụ của sách, không phải dự đoán số I/O vật lý: write-back, buffering, journaling và cách gộp request có thể đổi số lần thiết bị thực sự nhận lệnh. Heuristic FFS cố giữ inode, data của file và các file cùng directory trong cùng group, giúp những cập nhật liên quan ít phải seek xa trên HDD. Cách đặt gần nhau không tự bảo đảm một thao tác tạo file là atomic hay durable; phần đó thuộc bài [crash consistency và journaling](../crash-consistency-and-journaling/). Xem thêm trace bitmap/inode của [filesystem implementation](../filesystem-implementation/).

ext4 hiện cũng theo đuổi locality nhưng bằng block group và allocator riêng. Tài liệu kernel mô tả multi-block allocator cố gắng lấy nhiều block liên tiếp, delayed allocation trì hoãn chọn vị trí đến lúc writeback để có thêm thông tin, và allocator cố giữ data của file gần inode khi có thể. ext4 cũng cố nhóm inode của file trong cùng directory với directory đó khi khả thi. Đây là quyết định placement có điều kiện, không phải hợp đồng rằng data luôn nằm cạnh nhau. Xem thêm bài [filesystem implementation](../filesystem-implementation/) và [cấp phát file, extent, locality](../filesystem-extents-allocation-locality/).

## File lớn: giữ chỗ cho hàng xóm hay đọc liền mạch?

Nếu một file lớn chiếm hết group, các file khác trong directory không còn chỗ gần đó. FFS giải quyết bằng ngoại lệ: 12 direct block đầu thường ở group của inode; những block lớn hơn được gom thành chunk theo các indirect block rồi đặt ở các group khác nhau. Với block 4 KiB và pointer 4 byte, một indirect block chứa `4096 / 4 = 1024` pointer, tức có thể đại diện khoảng 4 MiB dữ liệu. Do đó, ví dụ sách đặt mỗi chunk lớn tiếp theo ở group khác sau 48 KiB đầu.

Chunk nhỏ giảm lượng chỗ một file giữ trong mỗi group nhưng khiến đọc tuần tự phải định vị lại thường xuyên. Gọi `t_p` là thời gian định vị và `C` là lượng dữ liệu trong một chunk. Một chu kỳ gồm định vị rồi truyền chunk; phần thời gian truyền dữ liệu hữu ích là `u = (C/R) / (t_p + C/R)`, trong đó `R` là tốc độ truyền. Giải phương trình theo `C`, ta được `C = R × t_p × u/(1-u)`. Công thức cho thấy chunk cần lớn hơn khi ta muốn phần thời gian truyền chiếm tỷ lệ cao hơn.

Giả sử định vị mất trung bình 10 ms và tốc độ truyền là `40 MiB/s`. Dùng nhất quán đơn vị nhị phân, các kích thước gần đúng là:

```text
50%: 40 MiB/s × 0.010 s = 0.4 MiB = 409.6 KiB
90%: 9 × 0.4 MiB = 3.6 MiB
99%: 99 × 0.4 MiB = 39.6 MiB
```

Các giá trị này theo mô hình HDD đơn giản: bỏ qua thời gian xếp hàng, cache và chi phí khác. Sách ghi `40 MB/s` và nêu lần lượt `409.6 KB`, `3.69 MB`, `40.6 MB`; phép tính dùng `1024 KB/MB` ở bước đầu nhưng các nhãn MB ở bước sau không hoàn toàn nhất quán. Vì vậy phần này giữ kết luận của sách nhưng dùng lại đơn vị nhị phân thống nhất cho số học. Tỷ lệ là điểm chính: để đạt 90%, chunk cần gấp 9 lần mốc 50%; để đạt 99%, cần gấp 99 lần. Càng muốn amortize chi phí định vị, chunk càng lớn.

Tốc độ truyền của đĩa tăng nhanh hơn tốc độ seek và quay đĩa, như sách nhận xét. Khi cơ khí gần như không đổi, mỗi lần định vị trở nên đắt hơn so với lượng dữ liệu có thể truyền; theo công thức, nếu tốc độ truyền tăng gấp đôi thì chunk cũng phải tăng gấp đôi để giữ cùng mức `u`. FFS không đo chunk bằng công thức này: nó dựa vào cấu trúc indirect block, tạo các chunk khoảng 4 MiB. Với giả định `40 MiB/s`, truyền 4 MiB mất khoảng 100 ms; cộng 10 ms định vị thì tỷ lệ truyền hữu ích là `100/(100+10) ≈ 91%`. ext4 hiện dùng extent tree và delayed allocation để biểu diễn/cấp phát dải block, không nên mô tả allocator hiện tại như quy tắc phân tán chunk theo từng indirect block của FFS. Xem [extent tree của ext4](https://docs.kernel.org/filesystems/ext4/dynamic.html).

## Các tối ưu lịch sử giải quyết hai chi phí khác nhau

FFS dùng **sub-block 512 byte** bên trong block 4 KiB để file nhỏ không chiếm nguyên một block. File 1 KiB có thể dùng hai sub-block. Khi file lớn đến 4 KiB, filesystem cấp một block đầy đủ, chép dữ liệu sang đó rồi trả sub-block cũ về pool. Cách này giảm internal fragmentation nhưng việc nâng cấp block cần thêm công việc và I/O. Sách cũng mô tả thư viện đệm ghi thành cụm 4 KiB để ít gặp quá trình chuyển đổi ấy. Đây là cơ chế của thiết kế FFS, không phải mô tả cách ext4 hiện xử lý mọi file nhỏ.

Một tối ưu khác xử lý rotation delay trên đĩa đời cũ: nếu request đọc block 0 mất đủ lâu để block 1 quay qua đầu đọc trước khi host gửi request kế tiếp, lần đọc sau phải chờ thêm một vòng. FFS đặt block kế tiếp cách ra vài sector (rotational interleaving/parameterization), chọn khoảng cách theo đặc tính thiết bị để host kịp yêu cầu. Đây là đổi chác giữa thời gian chờ và mật độ dữ liệu: trong ví dụ của sách, cách bố trí để cách mỗi block vật lý một sector giúp host bắt kịp request kế tiếp, nhưng phải quay hai vòng mới đọc hết dữ liệu của track, nên chỉ đạt khoảng 50% băng thông cực đại. Con số này thuộc layout minh họa, không phải mức hiệu năng chung của FFS hay ổ hiện đại. Controller có thể tự đọc trước và cache cả track; khi đó filesystem nhìn thấy logical block address và không cần tự xếp sector theo spindle.

**Tự kiểm tra:** vì sao cách bố trí interleaving có thể giúp đọc tuần tự nhưng vẫn chỉ đạt nửa băng thông trong ví dụ? Nó tạo khoảng thời gian để host gửi request kế tiếp trước khi sector tương ứng quay qua, nhưng các block logic được rải trên track nên cần hai vòng quay để đọc cùng lượng dữ liệu.

FFS còn phổ biến các tiện ích như tên file dài, symbolic link và `rename` nguyên tử. Đây là cải tiến ở giao diện hệ thống, bên cạnh hiệu năng layout. Atomic rename không đồng nghĩa dữ liệu đã bền qua mất điện; ranh giới đó nằm trong bài [atomicity, rename và fsync](../filesystem-fsync-rename-atomicity/).

## Tự kiểm tra

**Nếu block của `/foo` đã đầy khi tạo file con mới, ngoài inode và data của file đó còn cần cập nhật gì?** Filesystem cần cấp block mới cho directory, đánh dấu block ấy trong data bitmap, ghi entry tên file vào block mới và cập nhật inode của `/foo`; vì vậy chi phí vượt quá bốn lần ghi inode/data trong phép đếm tối giản của sách.

**Một chương trình build mở `proj/src/a.c` rồi `proj/obj/a.o`. Vì sao quy tắc “file cùng directory đặt gần nhau” chưa chắc giữ hai file này gần?** Hai file ở hai directory anh em; khoảng cách cây thư mục là 2, trong khi heuristic đơn giản của FFS gom theo từng directory. Trace SEER cho thấy loại locality này có thật, nhưng một chính sách gọn không nhất thiết nhận ra mọi quan hệ.

**Với tốc độ 40 MiB/s và định vị 10 ms, chunk 4 MiB giúp đọc tuần tự ra sao?** Truyền 4 MiB mất xấp xỉ 100 ms. Nếu mỗi chunk cần thêm 10 ms định vị, thời gian hữu ích khoảng `100 / 110 ≈ 91%`; đây là ước lượng theo mô hình sách.

**Tốc độ truyền tăng gấp đôi nhưng thời gian định vị giữ nguyên; để giữ cùng mức sử dụng băng thông cần đổi chunk thế nào?** Tăng chunk gấp đôi. Theo `C = R × t_p × u/(1-u)`, khi `t_p` và `u` cố định, `C` tỷ lệ thuận với `R`.

**SSD làm mọi nguyên tắc locality của FFS vô nghĩa?** Không. Lợi ích không còn là giảm chuyển động đầu đọc, nhưng gom dữ liệu vẫn có thể giảm số request, tăng kích thước request và cải thiện cache. Cần đo trên thiết bị và workload mục tiêu.

## Tóm tắt

- Free list đơn giản nhưng có thể tạo layout rời rạc; file logic tuần tự khi ấy gây nhiều lần định vị vật lý.
- FFS tổ chức dữ liệu theo cylinder group và đặt inode, data, directory theo giả thuyết về locality.
- File lớn tạo xung đột giữa giữ chỗ cho file liên quan và đọc tuần tự; chunk lớn amortize định vị tốt hơn.
- Sub-block và rotational interleaving giải quyết giới hạn của thiết bị/lựa chọn block thời kỳ FFS; chúng không phải layout mặc định của filesystem hiện đại.
- ext4 vẫn dùng block group, allocator nhiều block và delayed allocation để cải thiện locality, nhưng đây là heuristic phụ thuộc điều kiện.

## Đọc tiếp

Sau khi hiểu vì sao allocator đặt block ở một vị trí, đọc [crash consistency và journaling](../crash-consistency-and-journaling/) để biết điều gì xảy ra nếu metadata bị ghi dở.
