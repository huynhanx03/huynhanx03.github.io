---
title: "Filesystem implementation: block, inode và free space"
category: "Operating System"
tags: ["filesystem", "block allocation", "inode"]
description: "Khám phá superblock, inode, bitmap, block dữ liệu và các cách filesystem ánh xạ file lớn."
updated: 2026-10-29
translationKey: "operating-system/filesystem-implementation"
sources:
  - title: "Linux kernel documentation: ext4 high-level design"
    url: "https://docs.kernel.org/filesystems/ext4/overview.html"
  - title: "Linux kernel documentation: ext4 directory entries"
    url: "https://docs.kernel.org/filesystems/ext4/directory.html"
  - title: "Linux kernel documentation: ext4 extent trees"
    url: "https://docs.kernel.org/filesystems/ext4/dynamic.html"
  - title: "OSTEP file-implementation homework README"
    url: "https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-implementation/README.md"
  - title: "OSTEP VSFS simulator source"
    url: "https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-implementation/vsfs.py"
---

Ứng dụng nhìn thấy file và directory; thiết bị lưu trữ làm việc theo block. Filesystem phải ánh xạ các khái niệm logic sang block, quản lý block đang dùng và cập nhật metadata sao cho mount lại được sau khi máy khởi động.

## Các vùng metadata cơ bản

Một filesystem truyền thống có thể chứa superblock với thông tin tổng quan, inode table, bitmap/free-space map và các block dữ liệu. Filesystem hiện đại có thể dùng cây, extent, journal, checksum và cấu trúc khác; sơ đồ cổ điển giúp hiểu vai trò, không mô tả chính xác mọi định dạng.

## Dựng một layout VSFS có thể tính được

Sách dùng VSFS (*Very Simple File System*) để theo dõi từng block, không xem sơ đồ này là layout bắt buộc của Linux hay filesystem hiện đại. Giả sử partition có 64 block, mỗi block 4 KiB. Một layout mẫu dành block 0 cho superblock, block 1 cho inode bitmap, block 2 cho data bitmap, block 3–7 cho inode table và block 8–63 cho file data.

| Vùng | Block | Vai trò |
| --- | --- | --- |
| Superblock | 0 | Mô tả filesystem: số inode/data block, vị trí các vùng, dấu nhận diện loại filesystem |
| Inode bitmap | 1 | Một bit theo dõi một inode đang rảnh hay đã cấp |
| Data bitmap | 2 | Một bit theo dõi một data block đang rảnh hay đã cấp |
| Inode table | 3–7 | Các inode có kích thước cố định |
| Data region | 8–63 | Nội dung file và directory |

Nếu inode dài 256 byte, một block 4 KiB chứa 16 inode; năm block inode table chứa 80 inode. Đây là một giới hạn khác với dung lượng nội dung: filesystem có thể còn data block nhưng hết inode nên không tạo thêm file được.

Có thể suy ra vị trí inode 32 mà không quét toàn bộ bảng. Bảng bắt đầu ở 12 KiB, nên offset của inode đó là `32 × 256 = 8192` byte; địa chỉ byte tuyệt đối là `12 KiB + 8 KiB = 20 KiB`. Với sector 512 byte trong ví dụ sách, địa chỉ tương ứng là sector `20 × 1024 / 512 = 40`. Công thức tổng quát là `inode_byte = inode_table_start + inumber × inode_size`; cách đổi sang sector/block phụ thuộc đơn vị địa chỉ của thiết bị và filesystem.

Inode cần ánh xạ offset trong file sang block dữ liệu. Một inode cũng giữ loại, quyền, owner/group, kích thước, thời gian và số hard link; chính xác field nào và kích thước của nó phụ thuộc định dạng filesystem. Inode là metadata và bản đồ tới nội dung, không phải nơi chứa toàn bộ byte của file.

## Inode ánh xạ offset file tới block như thế nào?

Một thiết kế dùng direct pointers cho vùng đầu file và các cấp indirect pointer khi file lớn hơn. Indirect pointer trỏ tới một block chỉ chứa địa chỉ block khác. Lối đi này tối ưu file nhỏ: phần lớn thao tác không cần đọc thêm cấp chỉ mục; đổi lại file rất lớn cần nhiều metadata và nhiều bước tra cứu.

Ví dụ của sách giả sử block 4 KiB và địa chỉ block dài 4 byte. Một indirect block chứa `4096 / 4 = 1024` địa chỉ. Với 12 direct pointer, một single-indirect và một double-indirect, khả năng ánh xạ là `(12 + 1024 + 1024²) × 4 KiB`, xấp xỉ 4 GiB. Thêm triple-indirect cho công thức `(12 + 1024 + 1024² + 1024³) × 4 KiB`, xấp xỉ 4 TiB. Đây là giới hạn lý thuyết của cấu trúc ví dụ; giới hạn file thực tế còn phụ thuộc định dạng, số bit địa chỉ và filesystem.

Extent mô tả một dải block liên tục bằng vị trí đầu và độ dài. Một file có thể có nhiều extent khi bị phân mảnh. Cách này gọn và nhanh khi dữ liệu nằm thành vùng dài, nhưng phải quản lý metadata extent khi các vùng trống bị chia nhỏ. Phần so sánh với linked allocation và các phép tính bố trí file nằm ở bài [cấp phát file, extent và locality](../filesystem-extents-allocation-locality/).

Trong Linux ext4, `i_block` của inode có thể chứa mapping direct/indirect hoặc gốc của extent tree, tùy cờ của inode. Khi dùng extent, node lá mô tả các dải block logic liên tiếp; các node trong trỏ tới node ở cấp dưới. Gốc cây có thể nằm ngay trong inode, nên không cần đọc một block metadata riêng cho những extent đầu tiên. Vì vậy, direct/indirect trong VSFS là mô hình hữu ích để học cách tìm block, còn extent tree là cách biểu diễn cần nhận diện khi đọc thiết kế ext4 hiện nay. Xem [mô tả extent tree của ext4](https://docs.kernel.org/filesystems/ext4/dynamic.html).

## Cấp phát block

Bitmap dùng một bit cho mỗi block để biết đang trống hay đã cấp; cấu trúc khác có thể dùng free list hoặc cây. Khi ghi file, filesystem chọn block, cập nhật ánh xạ inode, dung lượng và metadata. Nếu cập nhật bị ngắt giữa chừng, cấu trúc có thể không nhất quán nếu thiếu cơ chế phục hồi.

Bitmap dễ hiểu và kiểm tra trạng thái theo nhóm; free list nối các block trống bằng con trỏ; cây có thể mô tả các vùng trống liên tiếp gọn hơn khi thiết bị lớn. Khi cấp block, filesystem cần tìm vùng phù hợp và cập nhật cả allocation map lẫn inode. Một heuristic trong ext2/ext3 mà sách nêu là tìm trước một chuỗi khoảng tám block trống để file có cơ hội được đặt liên tục. Đây là ví dụ của edition sách, không phải cam kết mọi filesystem hiện nay sẽ cấp đúng tám block.

Chọn block gần nhau thường cải thiện locality, nhưng file có thể phân mảnh khi hệ thống dùng lâu. Allocation cần cân bằng tìm kiếm nhanh, gộp vùng trống và khả năng mở rộng.

## Theo dõi một workload và tài nguyên cạn

README homework của OSTEP đưa một trace mẫu với seed `16`. Filesystem ban đầu có inode `0` và data block `0` dành cho root. Cột bitmap ghi `1` khi phần tử đã cấp phát; mọi inode hoặc block chưa có trong bitmap vẫn còn trống. Bảng seed `16` bên dưới chép từ README; các trace seed `17–24` ở phần sau được chạy trực tiếp bằng simulator.

| Thao tác | Inode và data thay đổi | Inode bitmap / data bitmap |
| --- | --- | --- |
| Ban đầu | Root inode `0` dùng block `0`. | `10000000` / `10000000` |
| `creat("/y")` | Cấp inode `1` cho file rỗng: `f, addr=-1, ref=1`; thêm tên `y` vào root. Chưa cần data block cho nội dung file. | `11000000` / `10000000` |
| Ghi một block vào `/y` | Cấp data block `1`, đặt `addr=1`; nội dung mẫu trong block là `u`. | `11000000` / `11000000` |
| `link("/y", "/m")` | Thêm tên `m` cùng trỏ inode `1`; `ref` của inode tăng `1→2`. Không cấp inode hay data block mới. | `11000000` / `11000000` |
| `unlink("/m")` | Bỏ một tên; `ref` giảm `2→1`. `/y` vẫn tồn tại nên inode `1` và block `1` chưa được giải phóng. | `11000000` / `11000000` |
| `creat("/z")` | Cấp inode `2` cho file rỗng; bitmap data không đổi. | `11100000` / `11000000` |
| `mkdir("/f")` | Cấp inode `3` và block `2` cho directory; block chứa `.` trỏ `3`, `..` trỏ `0`. Root có thêm directory con nên ref tăng `2→3`; inode directory mới có ref `2`. | `11110000` / `11100000` |

Trace seed `16` ở trên là ví dụ được README công bố. Các trace bài tập bên dưới được chạy bằng simulator `vsfs.py` chính thức; mã nguồn và README được kiểm tra ở phiên bản blob lần lượt `e0cad8492f55bd3191682df61f94e12a9b08709f` và `9fb9278f3f00ebe4c025ba34db4a433b1e27fde1`. Dùng `-c` để hiện cả thao tác và trạng thái sau từng bước; `-r` chỉ hiện chuỗi thao tác để người học tự dựng lại trạng thái. Trong các bảng, `write(path)` viết một block bằng `open(..., O_APPEND)`, `write(..., BLOCKSIZE)`, rồi `close()`.

Trace này cho thấy ba thao tác trông gần nhau lại tiêu thụ tài nguyên khác nhau: file rỗng dùng inode nhưng chưa dùng data block; hard link chỉ thêm tên và tăng link count; directory mới cần cả inode lẫn block để lưu `.` và `..`. Xóa một hard link chưa giải phóng file nếu còn tên khác trỏ cùng inode.

Trong `vsfs.py`, mỗi bitmap được quét từ index `0` và cấp phần tử `0` đầu tiên đang trống. Đây là quy tắc của simulator giảng dạy, không phải lời khẳng định rằng ext4 hoặc mọi filesystem dùng cách cấp phát đó. Simulator thử lại khi một thao tác không hợp lệ hoặc không thực hiện được; một dòng được in trong trace là thao tác đã thành công.

### Bài tập Chương 40: đọc trace VSFS và suy luận bộ cấp phát

#### Câu 1: tìm thao tác từ các trạng thái (seed 17–20)

Đây là chuỗi thao tác simulator in ra khi chạy `python3 vsfs.py -s SEED -c` với mặc định 8 inode, 8 data block và 10 request. Tên file do bộ sinh chọn ngẫu nhiên; ý nghĩa của thao tác mới là điều cần suy ra từ chênh lệch giữa hai trạng thái.

| Seed | Chuỗi thao tác theo đúng thứ tự |
| --- | --- |
| `17` | `mkdir("/u")` → `creat("/a")` → `unlink("/a")` → `mkdir("/z")` → `mkdir("/s")` → `creat("/z/x")` → `link("/z/x", "/u/b")` → `unlink("/u/b")` → `write("/z/x")` → `creat("/u/b")` |
| `18` | `mkdir("/f")` → `creat("/s")` → `mkdir("/h")` → `write("/s")` → `creat("/f/o")` → `creat("/c")` → `unlink("/c")` → `write("/f/o")` → `unlink("/s")` → `unlink("/f/o")` |
| `19` | `creat("/k")` → `creat("/g")` → `write("/k")` → `link("/k", "/b")` → `link("/b", "/t")` → `unlink("/k")` → `mkdir("/r")` → `mkdir("/p")` → `mkdir("/r/d")` → `link("/g", "/s")` |
| `20` | `creat("/x")` → `write("/x")` → `creat("/k")` → `creat("/y")` → `unlink("/x")` → `unlink("/y")` → `unlink("/k")` → `creat("/p")` → `write("/p")` → `link("/p", "/s")` |

Hãy đọc mỗi lệnh như một thay đổi của nhiều cấu trúc cùng lúc. Trong VSFS, `mkdir` cấp inode và data block cho directory mới, thêm entry vào directory cha, đồng thời tăng link count của cha. `creat` file thường chỉ cấp inode và thêm entry; inode có `addr=-1` cho tới lần ghi đầu. `write` cấp block dữ liệu rồi ghi địa chỉ đó vào inode. `link` thêm một directory entry trỏ tới inode hiện hữu và tăng link count; nó không tạo bản sao file. `unlink` bỏ một entry; chỉ khi link count về 0 thì inode và data block của file mới được trả lại.

Seed `17` cho thấy hai tên `/z/x` và `/u/b` cùng chỉ inode `4`: link count đổi `1→2`, rồi unlink `/u/b` đổi `2→1`, nên `/z/x` còn nguyên. Ghi sau đó cấp block `4`. Lệnh `creat("/u/b")` cuối trace tạo một file mới với inode `5`; tên được dùng lại không có nghĩa inode cũ được khôi phục. Seed `19` cho thấy hai hard link `/b` và `/t` cùng inode với `/k`; xóa `/k` chỉ giảm count `3→2`, không giải phóng file.

Seed `20` minh họa tái sử dụng tài nguyên: `/x` lấy inode `1`, lần ghi lấy block `1`; sau khi xóa `/x`, `/y`, `/k`, bitmap trở về trạng thái chỉ root còn dùng. `/p` lấy lại inode `1`, và lần ghi của `/p` lấy lại block `1`. Việc tái sử dụng là dấu hiệu trực tiếp cho thấy bitmap đã đánh dấu chỗ cũ là trống.

#### Câu 2: suy luận trạng thái từ thao tác (seed 21–24, `-r`)

Chạy `python3 vsfs.py -s SEED -r`. Cờ `-r` đổi cách hiển thị: chương trình cho biết thao tác, còn người học phải tự cập nhật inode bitmap, inode table, data bitmap, directory block và nội dung file. Các chuỗi thao tác là:

| Seed | Chuỗi thao tác |
| --- | --- |
| `21` | `mkdir("/o")` → `creat("/b")` → `creat("/o/q")` → `write("/b")` → `write("/o/q")` → `creat("/o/j")` → `unlink("/b")` → `write("/o/j")` → `creat("/o/x")` → `mkdir("/o/t")` |
| `22` | `creat("/z")` → `write("/z")` → `unlink("/z")` → `creat("/y")` → `link("/y", "/s")` → `creat("/e")` → `creat("/u")` → `creat("/q")` → `write("/q")` → `mkdir("/d")` |
| `23` | `mkdir("/c")` → `creat("/c/t")` → `unlink("/c/t")` → `creat("/c/q")` → `creat("/c/j")` → `link("/c/q", "/c/h")` → `unlink("/c/h")` → `link("/c/q", "/r")` → `write("/c/q")` → `creat("/g")` |
| `24` | `mkdir("/z")` → `creat("/z/t")` → `creat("/z/z")` → `write("/z/z")` → `creat("/y")` → `write("/y")` → `write("/z/t")` → `link("/y", "/x")` → `unlink("/x")` → `mkdir("/z/w")` |

Theo dõi các vị trí được giải phóng rồi cấp lại để nhận ra chính sách:

| Seed | Dấu vết cần tính | Kết luận |
| --- | --- | --- |
| `21` | Root dùng inode/block `0`; `/o` dùng inode/block `1`; `/b` dùng inode `2`, lần ghi dùng block `2`. `unlink("/b")` trả inode và block `2`; sau đó `/o/x` nhận inode `2`, còn lần ghi `/o/j` nhận block `2`. | Cả inode lẫn data block đều được chọn theo thứ tự first-free trong bitmap. |
| `22` | `/z` lấy inode `1`, lần ghi lấy block `1`; unlink cuối cùng giải phóng cả hai. `/y` nhận lại inode `1`; lần ghi `/q` nhận block `1`. | Xóa file về link count 0 làm cả inode và block được tái sử dụng từ vị trí thấp nhất đang trống. |
| `23` | `/c/t` lấy inode `2`; unlink giải phóng inode đó, rồi `/c/q` lấy lại inode `2`. Hard link `/c/h` và `/r` chỉ trỏ inode `2`, làm ref count tăng/giảm mà không cấp inode mới. Lần ghi `/c/q` nhận block `2`. | Hard link thay đổi tên và ref count, không sao chép inode hoặc dữ liệu. |
| `24` | `/z` dùng inode/block `1`; `/z/t` và `/z/z` lấy inode `2`, `3`; block file lần lượt là `2`, `3`, `4` theo thứ tự các lần ghi. `/y` và `/x` cùng trỏ inode `4`. | Cấp phát tuần tự first-free; hard link không lấy thêm block. |

Mã `bitmap.alloc()` quét từ chỉ số `0` lên trên và dừng ở bit `0` đầu tiên. Vì vậy các trace chứng minh được thuật toán của **bài tập VSFS này**, không chứng minh cách cấp phát của filesystem thực như ext4. Không nên suy ra rằng filesystem thật luôn chọn block thấp nhất: nó còn xét nhóm block, locality, extent, workload và cấu trúc metadata.

#### Câu 3–4: khi bitmap cạn, simulator dừng ở đâu?

Trong mỗi lần tạo đối tượng, file thường cần inode; directory cần inode và một data block riêng cho `.`/`..`. File rỗng chưa cần block nội dung; lần ghi đầu mới cấp block. Root đã chiếm inode `0` và data block `0`. Các lệnh dưới đây chạy seed `0`, 100 request, và dùng `-c` để thấy chính xác vì sao trace dừng:

| Cấu hình | Thao tác cuối được in | Bitmap/trạng thái suy ra ngay sau thao tác | Lý do dừng |
| --- | --- | --- | --- |
| `-i 8 -d 2` | `mkdir("/g")` | Inode `0` là root, inode `1` là `/g`; block `0` là root, block `1` là directory `/g`. Hai bitmap bắt đầu bằng `11`; không có regular file nào. | Hết data block. |
| `-i 2 -d 8` | `mkdir("/g")` | Cùng layout root và `/g`; inode bitmap là `11`, data bitmap là `11000000`. | Hết inode; còn data block trống. |

Các trạng thái sau thao tác này là **tính lại từ lệnh được in và mã simulator**; simulator không in snapshot cuối vì kiểm tra bitmap rồi gọi `exit(1)` trước đoạn dump kế tiếp. Do đó `-n 100` là số request tối đa, không bảo đảm chạy đủ 100 bước.

Với chỉ hai data block, directory con tiêu thụ block cuối; một regular file rỗng có thể được tạo trước đó mà chưa tốn block, nhưng lần ghi đầu hoặc `mkdir` sẽ chạm giới hạn. Với chỉ hai inode, root để lại đúng một inode: một `creat` hoặc `mkdir` thành công sẽ dùng hết nó. Hard link không cần inode mới và write không cần inode mới, nhưng trong simulator hiện tại chúng không thể được thử sau bước làm bitmap inode cạn, vì chương trình dừng ngay. Nếu trạng thái chưa cạn và thư mục cha còn chỗ, `link` có thể thêm tên; nếu data block còn trống, `write` có thể cấp một block.

Khi tài nguyên chưa cạn, lệnh tạo có thể thất bại nếu không còn inode, `mkdir` còn cần block directory, `write` cần block dữ liệu, còn thao tác thêm entry có thể hết chỗ trong directory. Bộ sinh workload bỏ qua lần thử thất bại và chọn lại một thao tác hợp lệ. Nhưng ngay khi một thao tác thành công làm inode hoặc data bitmap hết chỗ, phiên bản mã này thoát thay vì tiếp tục cho phép `unlink` giải phóng tài nguyên. Vì thế trạng thái cuối thường chỉ có root cùng các file rỗng/directory đã được tạo trước thời điểm cạn; nó phụ thuộc seed và thao tác nào dùng phần tử cuối. Đây là hành vi của simulator, không phải quy tắc chung của filesystem.

## Directory là dữ liệu có cấu trúc

Directory cũng là một file có inode và data block, nhưng byte của nó được filesystem diễn giải thành record thay vì đưa nguyên xi cho ứng dụng như nội dung regular file. Mô hình VSFS dùng các trường `inode number`, `record length`, `name length` và `name`. `.` trỏ tới directory hiện tại, `..` tới cha. Khi xóa một tên, record có thể được đánh dấu là không dùng rồi tái sử dụng khoảng trống; format thật quy định chính xác cách đóng gói record.

Directory nhỏ có thể tìm bằng cách quét danh sách. Khi số entry tăng, quét tuần tự tốn hơn; filesystem có thể index bằng cây hoặc cấu trúc băm. VSFS dùng danh sách để dễ theo dõi, trong khi thiết kế như XFS dùng cây B để tăng tốc lookup và create ở directory lớn. Linux ext4 có directory entry theo block và có thể dùng htree index; đây là chi tiết riêng của ext4, không nên gán cho mọi filesystem.

Tên file và inode tách nhau giúp rename trong cùng filesystem có thể chủ yếu cập nhật directory entry thay vì sao chép data. Di chuyển qua filesystem khác thường cần copy rồi xóa vì inode/block mapping thuộc hai filesystem riêng.

## Cache và writeback

Kernel thường cache dữ liệu file và metadata trong RAM. Đọc lặp lại có thể tránh thiết bị; ghi có thể được gom và flush sau. Điều này tăng tốc nhưng khiến trạng thái trên RAM và thiết bị lệch nhau trong một khoảng thời gian.

Ứng dụng cần durability phải dùng các primitive đồng bộ đúng và hiểu semantics của filesystem/thiết bị. `close()` không phải lúc nào cũng tương đương “đã bền vững qua mất điện”.

## Lần theo I/O lạnh và chi phí metadata

Giả sử VSFS đã mount nên superblock đã ở RAM, nhưng inode và directory block cần tìm chưa có trong cache. Với `open("/foo/bar", O_RDONLY)`, filesystem bắt đầu ở root inode có số đã biết (thường là inode 2 trong các ví dụ Unix của sách), đọc directory block gốc để tìm `foo` và lấy inode number của nó. Tiếp đó filesystem đọc inode và directory data của `foo`, tìm `bar`, đọc inode cuối, kiểm tra quyền rồi cấp FD trong bảng open-file của process.

Đường tìm tên dài hơn khi pathname có nhiều component hoặc directory trải trên nhiều block. Một lần `read` sau đó dùng inode để tìm block dữ liệu tại offset hiện tại; nó không cần đọc bitmap vì inode và các block chỉ mục đã chỉ ra block nào thuộc file. `read` có thể làm filesystem ghi nhận atime; trong mô hình sách điều này có thể tạo metadata write, còn chính sách atime và cache của filesystem thật có thể gộp hoặc tránh nhiều lần cập nhật. `close` giải phóng trạng thái FD; trong mô hình đơn giản này, nó không tự phát disk I/O. Dentry, inode và data cache làm các lần truy cập lặp lại rẻ hơn.

### Đếm I/O trước khi cache gộp chúng

Trong trace VSFS của sách, ghi một data block mới có thể cần năm I/O: đọc và ghi data bitmap để cấp block, đọc và ghi inode để cập nhật mapping/kích thước, rồi ghi block nội dung. Ghi đè block đã cấp không cần cặp I/O cấp phát này.

Ví dụ trong sách tạo `/foo/bar` rồi ghi ba block 4 KiB mới. Đường `open` lạnh để lần pathname và tạo file tốn khoảng 10 I/O trong timeline VSFS; mỗi lần ghi block mới thêm 5. Tổng theo mô hình là `10 + 3 × 5 = 25` I/O, chưa áp dụng cache hay write buffering. Đây là cách đếm để nhìn ra nơi phát sinh công việc, không phải dự báo số lệnh thiết bị cho một lần `write` trên Linux.

Tạo file cần thêm inode mới, bitmap inode, directory entry và metadata của directory cha. Nếu directory phải nở thêm block, filesystem còn phải cấp data block và cập nhật cấu trúc liên quan. Vì vậy write buffering, batching, journaling và allocation policy ảnh hưởng mạnh đến lượng I/O quan sát được; số thực tế thay đổi theo cache, layout, transaction và implementation.

## Tóm tắt

- Filesystem ánh xạ file logic vào block và metadata trên thiết bị.
- Inode/extent/pointer cấu trúc liên hệ giữa file offset và data blocks.
- Bitmap/free-space structures theo dõi dung lượng trống.
- Locality và fragmentation ảnh hưởng số lần truy cập thiết bị.
- Cache/writeback tăng tốc nhưng đặt ra yêu cầu durability và phục hồi.
- Cold `open` có thể đọc cấu trúc từng cấp pathname; đọc dữ liệu bình thường không cần tra bitmap cấp phát.
- Ghi block mới và tạo file khuếch đại I/O do cần cập nhật bitmap, inode và directory metadata.

## Tự kiểm tra

**Inode thường chứa toàn bộ nội dung file?** Không; nó chứa metadata và thông tin ánh xạ tới block/extent.

**Bitmap trống nhiều nghĩa có một vùng liền đủ lớn?** Không nhất thiết; các block có thể rời rạc.

**Filesystem cache chỉ cache nội dung, không metadata?** Nhiều metadata cũng được cache.

**File rỗng có dùng data block không?** Trong VSFS, không: file dùng inode và directory entry; block nội dung chỉ được cấp khi ghi. **Hard link có cấp inode mới không?** Không: nó thêm tên trỏ tới inode hiện hữu và tăng ref count. **Khi block cuối vừa được cấp, simulator có chạy tiếp để lần unlink sau tái sử dụng nó không?** Không ở phiên bản đã kiểm tra: simulator thoát ngay sau thao tác làm bitmap cạn, trước snapshot kế tiếp.

**Tạo một file rỗng có lấy data block không?** Trong VSFS, không; nó lấy inode và directory entry. Block nội dung chỉ được lấy khi ghi. **Tạo hard link có tạo inode mới không?** Không; nó thêm tên trỏ tới inode cũ và tăng ref count. **Nếu block cuối vừa được cấp, simulator có chạy tiếp để thử xóa và tái sử dụng không?** Không ở phiên bản đã kiểm tra: nó thoát ngay sau thao tác làm bitmap cạn, trước snapshot kế tiếp.

## Đọc tiếp

Đọc [các thiết kế filesystem và đánh đổi](../filesystem-designs-and-tradeoffs/) để so sánh ext4, XFS, Btrfs và OpenZFS. Locality vẫn là nguyên tắc quan trọng khi đặt block và thiết kế filesystem hiệu năng cao.
