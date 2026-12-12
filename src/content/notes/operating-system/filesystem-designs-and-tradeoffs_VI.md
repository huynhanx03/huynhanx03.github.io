---
title: "Bên trong filesystem: VFS, định dạng và thiết kế lưu trữ"
category: "Operating System"
tags: ["filesystem", "storage", "recovery", "integrity"]
description: "Hiểu VFS, khác biệt về khả năng giữa các định dạng, rồi so sánh cách filesystem ánh xạ block, phục hồi và kiểm tra dữ liệu."
updated: 2026-10-29
translationKey: "operating-system/filesystem-designs-and-tradeoffs"
sources:
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 checksums"
    url: "https://docs.kernel.org/filesystems/ext4/checksums.html"
  - title: "Linux kernel documentation: XFS logging design"
    url: "https://docs.kernel.org/filesystems/xfs/xfs-delayed-logging-design.html"
  - title: "Linux kernel documentation: XFS self-describing metadata"
    url: "https://docs.kernel.org/filesystems/xfs/xfs-self-describing-metadata.html"
  - title: "Btrfs documentation: design and checksumming"
    url: "https://btrfs.readthedocs.io/en/stable/dev/dev-btrfs-design.html"
  - title: "OpenZFS documentation: copy-on-write and checksums"
    url: "https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Copy-on-write.html"
  - title: "Linux kernel documentation: F2FS design and recovery"
    url: "https://docs.kernel.org/filesystems/f2fs.html"
  - title: "Linux kernel source: F2FS fsync and recovery"
    url: "https://github.com/torvalds/linux/blob/master/fs/f2fs/file.c"
  - title: "Linux kernel documentation: FUSE"
    url: "https://docs.kernel.org/filesystems/fuse/fuse.html"
  - title: "Linux kernel documentation: VFAT"
    url: "https://docs.kernel.org/filesystems/vfat.html"
  - title: "Linux kernel documentation: supported filesystems"
    url: "https://docs.kernel.org/filesystems/"
---

Một ứng dụng có thể gọi `open`, `read`, `write` trên các filesystem khác nhau mà không cần biết từng block nằm ở đâu. VFS cung cấp giao diện chung; bên dưới, mỗi filesystem chọn cấu trúc lưu trữ, cách ghi metadata và cách khôi phục riêng. Hiểu các lựa chọn ấy giúp ta không đánh đồng “filesystem đã nhất quán”, “dữ liệu đã được kiểm tra” và “lần ghi mới nhất đã bền”.

Ta sẽ so sánh năm thiết kế qua cùng bốn câu hỏi: file được ánh xạ tới block ra sao, một cập nhật metadata được bảo vệ thế nào, checksum bao phủ phần nào, và đánh đổi nào xuất hiện khi workload thay đổi. Bốn thiết kế đầu cho thấy journal/log và cây copy-on-write; F2FS giúp nối những ý đó với filesystem log-structured được thiết kế quanh đặc tính của flash.

## VFS cho giao diện chung, không đồng nhất khả năng

VFS nhận các thao tác hệ thống như mở, đọc, ghi và tra metadata, rồi chuyển chúng tới filesystem đang giữ path đó. Nhờ vậy ứng dụng dùng một nhóm syscall quen thuộc với ext4, XFS hay filesystem mạng. Nhưng giao diện chung không ép mọi định dạng có cùng đặc tính: một filesystem có thể thiếu hard link, không lưu owner/mode theo kiểu Unix, hoặc có metadata chỉ mang ý nghĩa do driver dựng lên. Con số inode từ `stat`, chẳng hạn, là một định danh hữu ích trong phạm vi filesystem; trên một định dạng khác nó không nhất thiết là số inode vật lý như trong ext.

FUSE đặt một phần xử lý filesystem trong tiến trình user space. Kernel nhận thao tác qua VFS rồi chuyển request qua kết nối FUSE tới daemon; daemon trả dữ liệu hoặc metadata về. Điều này cho phép phát triển filesystem mà không phải đưa mọi định dạng vào kernel, nhưng đường đi có thêm giao tiếp kernel–user space và phụ thuộc vào daemon còn hoạt động. Chi phí thực tế tùy workload và implementation; không nên kết luận rằng mọi FUSE luôn chậm hơn. [Tài liệu FUSE của Linux kernel](https://docs.kernel.org/filesystems/fuse/fuse.html) mô tả các thành phần và vòng đời kết nối.

| Nhóm định dạng | Vì sao ta gặp nó | Điều cần kiểm tra ở Linux |
| --- | --- | --- |
| **ext2, ext3, ext4** | Một dòng filesystem Linux; ext3 đưa journaling vào dòng này, ext4 tiếp tục mở rộng khả năng và cấu trúc. | Đừng suy ra tương thích hai chiều chỉ từ tên. Driver phải hiểu các feature flag ghi trên đĩa; một filesystem mới có thể bật đặc tính mà driver cũ không hỗ trợ. |
| **FAT: `msdos`, `vfat`, `exfat`** | Thường gặp trên thiết bị tháo rời nhờ khả năng trao đổi giữa hệ điều hành. | VFS không thể thêm khái niệm mà định dạng không lưu. VFAT không hỗ trợ hard link kiểu Unix; owner/group và mode có thể được biểu diễn chung qua mount options như `uid`, `gid`, `umask`, thay vì lưu riêng cho mỗi file. |
| **NTFS, HFS+ và ISO 9660** | Các định dạng gắn với hệ điều hành khác hoặc phương tiện quang. | Khả năng đọc/ghi phụ thuộc driver, phiên bản và cách mount. Một syscall được chấp nhận ở filesystem này có thể không được định dạng khác hỗ trợ. |
| **XFS, Btrfs, F2FS và OpenZFS** | Các filesystem có allocator, chỉ mục và recovery riêng; OpenZFS là dự án riêng có hỗ trợ Linux, còn ba cái tên kia nằm trong kernel Linux. Cơ chế được so sánh bên dưới. | So sánh theo workload và feature thực sự bật; tên gọi, mặc định một bản phân phối cũ hay một kết quả benchmark không đủ để kết luận filesystem nào nhanh hơn. |

Đây là bản đồ về khả năng và ranh giới, không phải tuyên bố rằng Linux luôn có sẵn mọi driver. Tài liệu VFAT hiện hành cho thấy owner/group và mask có thể được đặt bằng mount options; hướng dẫn kernel về filesystem liệt kê riêng các implementation được hỗ trợ. Đặc biệt, chi tiết default trong sách—ví dụ loại filesystem mặc định của một distro hoặc loại thường được cài trên USB—phụ thuộc thời điểm và bản phân phối.

## Năm filesystem, năm cách ghép cơ chế

| Filesystem | Cấu trúc và đường cập nhật | Phục hồi và kiểm tra dữ liệu | Chi phí cần nhớ |
| --- | --- | --- | --- |
| **ext4** | Chia không gian thành block group để đặt inode và block gần nhau khi có thể; inode thường ánh xạ file bằng extent tree. JBD2 ghi transaction metadata. | Journal giúp khôi phục cập nhật metadata dang dở. `data=ordered` ghi metadata qua journal và yêu cầu data liên quan được ghi trước metadata commit; `data=writeback` và `data=journal` đổi đường đi của data. Khi bật `metadata_csum`, nhiều cấu trúc metadata/journal được kiểm tra; điều đó không checksum mọi byte file. | Locality là mục tiêu của allocator, không phải cam kết các block luôn liền nhau. Muốn dữ liệu ứng dụng bền phải xét `fsync`, mount mode và thiết bị. |
| **XFS** | Chia filesystem thành allocation group để nhiều luồng cấp phát song song; dùng extent và B-tree cho directory, extent map và free space. | Write-ahead log bảo vệ transaction metadata. Một số thao tác dài nối nhiều transaction bằng intent để recovery có thể hoàn tất hoặc dọn phần việc dở. Định dạng v5 có metadata tự mô tả và CRC32C; kiểm tra metadata không tự xác nhận byte file là nội dung ứng dụng mong muốn. | B-tree và allocation group hỗ trợ quy mô lớn, nhưng transaction có thể chạm nhiều chỉ mục và cần reservation/log space. Tên gọi “high performance” không đảm bảo nhanh hơn cho mọi tải. |
| **Btrfs** | Metadata nằm trong các B-tree; cập nhật dùng copy-on-write (CoW): ghi block mới rồi cập nhật các con trỏ/root. Snapshot và reflink chia sẻ block chưa đổi; subvolume có root riêng. | Mặc định Btrfs checksum data và metadata. Scrub đọc lại để kiểm tra; nếu có bản dư thừa còn tốt, nó có thể dùng bản đó sửa lỗi. `fsync`/`O_SYNC` dùng tree log để không phải chờ full transaction cho mọi lần đồng bộ. | CoW có thể làm file phân mảnh và cần khoảng trống để ghi phiên bản mới. Checksum phát hiện lỗi; không có bản dư thừa hợp lệ thì checksum không tự tạo lại nội dung. |
| **OpenZFS** | Tổ chức pool như cây block CoW. Khi sửa một block, ZFS ghi block mới, ghi các node cha mới rồi chuyển sang uberblock mới; snapshot giữ tham chiếu tới root cũ. | Checksum của block được lưu trong con trỏ cha. Transaction group gom thay đổi; ZIL ghi nhận synchronous write cần phục hồi trước lần commit transaction group kế tiếp. Scrub kiểm tra checksum và có thể sửa khi pool còn bản tốt. | CoW tạo thêm ghi cho đường từ block lên root, có thể làm phân mảnh và cần free space. ZIL không phải write cache cho mọi asynchronous write; hiệu quả phụ thuộc workload đồng bộ. |
| **F2FS** | Log-structured: ghi block mới vào segment thay vì ghi đè tại chỗ. NAT ánh xạ node tới vị trí hiện tại để một lần đổi vị trí không buộc cập nhật lan ngược toàn cây con trỏ. Sáu active log mặc định tách node và data nóng/ấm/lạnh. | Checkpoint chọn các bản NAT/SIT hợp lệ; sau crash, roll-forward có thể phục hồi cập nhật file đã đồng bộ bằng `fsync`. Checkpoint kiểm tra trạng thái metadata, không xác nhận nội dung data có đúng ý ứng dụng. | Cleaner phải tìm block còn sống, chép chúng rồi mới thu hồi segment. Khi ít chỗ trống hoặc nhiều block còn sống, việc dọn có thể gây ghi thêm và độ trễ. Căn chỉnh với FTL chỉ là best effort vì controller vẫn quản lý ánh xạ flash thật. |

Các mô tả hiện hành được đối chiếu với [tài liệu ext4](https://docs.kernel.org/filesystems/ext4/overview.html), [XFS](https://docs.kernel.org/filesystems/xfs/index.html), [Btrfs](https://btrfs.readthedocs.io/en/stable/Introduction.html), [OpenZFS](https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Copy-on-write.html) và [tài liệu F2FS của Linux kernel](https://docs.kernel.org/filesystems/f2fs.html). Đây là bản đồ cơ chế, không phải bảng xếp hạng hay chỉ dẫn rằng một filesystem luôn phù hợp hơn phần còn lại.

## F2FS: log-structured cho flash, không phải cây CoW

F2FS bắt đầu từ một vấn đề của flash: cập nhật block tại chỗ không giống sửa một sector trên HDD. Tầng FTL trong thiết bị ánh xạ địa chỉ logic sang vị trí flash và quản lý việc thu hồi block vật lý. Filesystem vì thế ghi các phiên bản mới ra chỗ khác, rồi đánh dấu phiên bản cũ hết hiệu lực. Cách này gần họ log-structured, nhưng không có nghĩa mọi ghi đều là một dải tuần tự hoàn hảo hay F2FS biết chính xác vị trí vật lý trong NAND.

### NAT ngắt chuỗi cập nhật lan truyền

Một cây con trỏ thông thường có thể buộc thay đổi ở lá lan qua các node cha: đổi block data thì sửa node trỏ tới nó, rồi có thể phải sửa inode và các chỉ mục phía trên. F2FS lưu node ở các block có thể di chuyển, còn **Node Address Table (NAT)** ánh xạ node ID tới block hiện tại. Khi node đổi chỗ, NAT cập nhật địa chỉ của node đó; filesystem không cần ghi lại toàn bộ chuỗi cha chỉ vì vị trí node đổi. NAT không xóa mọi cập nhật metadata—nó tạo một tầng ánh xạ để cắt bớt đường lan truyền.

F2FS mặc định có sáu log đang mở: hot, warm, cold cho node và cho data. Metadata directory, node thường xuyên thay đổi, node ít thay đổi và data lạnh có thể được phân luồng khác nhau. Mục đích là để một đợt dọn không phải di chuyển mọi loại dữ liệu cùng nhau. Đây là gợi ý phân loại theo hành vi ghi, không phải cam kết rằng ứng dụng luôn được phân loại chính xác hoặc mọi ổ đĩa có sáu luồng ghi phần cứng.

### Checkpoint ghi nhớ bản metadata nào hợp lệ

Trên đĩa, F2FS có các vùng chính: superblock, checkpoint (CP), Segment Information Table (SIT), NAT, Segment Summary Area (SSA) và vùng data/node. SIT theo dõi số block hợp lệ và bitmap của từng segment; SSA ghi thông tin chủ sở hữu để cleaner lần ngược block về file/node; NAT tra node ID ra địa chỉ. Checkpoint chứa trạng thái để mount chọn các bản NAT/SIT tương ứng. Các vùng CP, NAT và SIT dùng hai bản luân phiên kiểu shadow copy; khi khởi động, filesystem tìm checkpoint hợp lệ mới nhất thay vì giả định lần ghi dở cuối cùng là hoàn chỉnh.

Checkpoint là ảnh chụp metadata của filesystem tại một mốc. Nó giúp mount dựng trạng thái nhất quán, nhưng một lần checkpoint định kỳ không nhất thiết diễn ra sau mỗi `fsync`. Nếu file được đồng bộ sau checkpoint, F2FS có thể dùng thông tin fsync để roll-forward cập nhật file đó trong quá trình recovery. Mã kernel hiện hành tổ chức data/node và dấu fsync cho đường này; `fsync_mode` cùng lệnh flush của thiết bị ảnh hưởng hợp đồng thực tế. Vì vậy, “có roll-forward” không có nghĩa mọi cập nhật chưa đồng bộ đều được giữ, cũng không vượt qua thiết bị báo flush thành công sai.

### Cleaner đổi dung lượng trống lấy công việc nền

Ghi out-of-place tạo block cũ không còn được tham chiếu. Khi cần segment trống, cleaner chọn victim, dùng summary và chỉ mục cha để xác định block còn sống, chép block sống sang vị trí mới rồi thu hồi segment. F2FS có cleaner chạy khi hệ thống rảnh và cleaner on-demand khi thiếu segment; tài liệu hiện hành mô tả greedy cho on-demand và cost-benefit cho nền. Segment chứa nhiều block còn sống tốn nhiều công để dọn. Khi filesystem đầy hơn, dữ liệu sống phân tán hơn, chi phí cleaning có thể xuất hiện thành ghi khuếch đại và độ trễ khó đoán.

F2FS căn chỉnh vùng checkpoint theo ranh giới segment và vùng Main theo ranh giới zone. Nó dùng section để cố gắng khớp đơn vị garbage collection của FTL, đồng thời phân bổ log qua các zone khi có thể. Nhưng FTL là tầng riêng: ánh xạ flash, garbage collection vật lý và đơn vị erase thực tế thường bị ẩn. Do đó, alignment ở filesystem có thể giúp thiết bị, song không bảo đảm loại bỏ ghi khuếch đại hay làm F2FS luôn nhanh hơn ext4/Btrfs. [Mục thiết kế F2FS trong kernel docs](https://docs.kernel.org/filesystems/f2fs.html) mô tả NAT, CP, các log và cleaner; [mã `fsync` của F2FS](https://github.com/torvalds/linux/blob/master/fs/f2fs/file.c) cho thấy đường đồng bộ gắn thông tin recovery và flush theo cấu hình.

## Theo dấu một lần ghi cần cấp extent mới

Giả sử file đã có nội dung và ứng dụng nối thêm 4 KiB. File cũ kết thúc giữa extent; filesystem phải tìm block trống, ghi dữ liệu mới và cập nhật ánh xạ để lần đọc sau tìm thấy phần vừa nối.

1. **Cấp phát:** allocator tìm vùng trống phù hợp. ext4 tìm trong block group; XFS cập nhật cấu trúc free-space của allocation group; Btrfs và OpenZFS cấp chỗ cho các block mới theo mô hình CoW; F2FS ghi phiên bản mới vào log/segment rồi đánh dấu vị trí cũ có thể thành rác.
2. **Cập nhật ánh xạ:** filesystem cập nhật extent của file cùng kích thước và các metadata liên quan. Với ext4/XFS, những thay đổi cấu trúc này đi qua journal/log transaction. Với Btrfs/OpenZFS, các node mới được ghi và con trỏ dần dẫn tới root mới.
3. **Crash trước khi ứng dụng gọi `fsync`:** recovery phải dựng lại một filesystem có cấu trúc hợp lệ. ext4/XFS replay journal/log; Btrfs/OpenZFS chọn cây CoW hợp lệ; F2FS nạp checkpoint hợp lệ và chỉ có thể roll-forward các cập nhật đủ điều kiện từ lần `fsync` đã hoàn tất trước đó. Phần append đang xét chưa được đồng bộ nên vẫn có thể mất; điều đó không đồng nghĩa filesystem đã hỏng.
4. **Ứng dụng cần dữ liệu bền:** ứng dụng gọi `fsync(fd)` và kiểm tra lỗi trả về. Btrfs có tree log cho đường `fsync`; OpenZFS ghi synchronous intent vào ZIL; F2FS ghi thông tin recovery/flush theo `fsync_mode`; ext4 và XFS áp dụng hợp đồng đồng bộ theo filesystem, mount mode và thiết bị. Không nên suy ra từ `write()` thành công rằng 4 KiB mới chắc chắn sống qua mất điện.

Ranh giới ứng dụng vẫn quan trọng. Nếu thao tác tạo hoặc đổi tên directory entry, đồng bộ nội dung file không nhất thiết đồng bộ luôn tên trong directory; ứng dụng cần hiểu và đồng bộ đúng các đối tượng liên quan. [Bài `fsync` và `rename`](../filesystem-fsync-rename-atomicity/) theo dõi riêng ranh giới đó.

## Nhất quán, toàn vẹn và độ bền là ba câu hỏi

| Câu hỏi | Cơ chế liên quan | Điều cơ chế đó chưa tự bảo đảm |
| --- | --- | --- |
| Sau crash, inode, directory và block map có còn tham chiếu hợp lệ? | Journal/log recovery hoặc cập nhật CoW theo transaction | Nội dung cuối cùng mà ứng dụng định ghi đã bền |
| Block đọc được có còn giống dữ liệu đã checksum? | Checksum và kiểm tra khi đọc/scrub | Nội dung hợp lệ của block chính là phiên bản mới nhất; checksum cũng không xác thực tác giả |
| Có thể sửa khi phát hiện hỏng không? | Mirror, parity hoặc bản copy khác đã được xác nhận tốt | Có thể phục hồi nếu mọi bản đều sai hoặc mất |
| `write`/`fsync` trả thành công có ý nghĩa gì? | Hợp đồng syscall, filesystem, flush và thiết bị | Phần mềm ở tầng trên đã lưu đúng transaction logic của nó |

Vì vậy, journal không thay checksum; checksum không thay redundancy; snapshot không thay backup độc lập; và cả ba không thay protocol commit của ứng dụng. Xem thêm [journal và crash consistency](../crash-consistency-and-journaling/) cùng [filesystem integrity và recovery](../filesystem-integrity-and-recovery/).

## Tự kiểm tra

**Sau mất điện, file chứa một block cũ hoàn chỉnh và checksum của block đó khớp. Có nhất thiết đã xảy ra corruption không?** Không. Block cũ có thể vẫn hợp lệ nhưng lần ghi mới chưa bền. Checksum chỉ trả lời dữ liệu có khớp dấu kiểm của phiên bản đó hay không; để biết lần ghi nào được xác nhận, cần xét transaction và hợp đồng durability.

**Btrfs phát hiện checksum sai trên một filesystem một thiết bị, không có bản copy khác. Scrub có tự khôi phục được nội dung không?** Không. Nó có thể phát hiện và báo lỗi, nhưng cần redundancy hoặc backup có bản đúng để thay thế.

**F2FS có checkpoint hợp lệ trước khi file được `fsync`, rồi mất điện ngay sau `fsync`. Checkpoint có chứa lần sửa đó không?** Có thể chưa. Checkpoint là mốc metadata; F2FS có đường roll-forward dùng thông tin fsync để phục hồi cập nhật file sau mốc đó. Recovery không biến những `write()` chưa được đồng bộ thành dữ liệu bền, và độ bền vẫn phụ thuộc chế độ đồng bộ cùng khả năng flush thật của thiết bị.

## Đọc tiếp

Đọc [log-structured filesystem](../log-structured-filesystems/) để xem sâu hơn segment, inode map, cleaner và roll-forward; đọc [filesystem locality và FFS](../filesystem-locality-and-ffs/) để hiểu vị trí block ảnh hưởng I/O ra sao; đọc [filesystem integrity](../filesystem-integrity-and-recovery/) để theo checksum, scrub và giới hạn phục hồi.
