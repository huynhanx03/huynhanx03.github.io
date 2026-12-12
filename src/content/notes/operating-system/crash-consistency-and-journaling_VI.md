---
title: "Crash consistency và journaling: phục hồi sau khi mất điện"
category: "Operating System"
tags: ["filesystem", "journaling", "crash consistency"]
description: "Phân tích cập nhật nhiều block, write ordering, journaling và giới hạn durability mà ứng dụng cần biết."
updated: 2026-10-29
translationKey: "operating-system/crash-consistency-and-journaling"
---

Tạo file có thể cần cập nhật directory entry, inode, bitmap và block dữ liệu. Nếu máy mất điện sau khi chỉ một phần được ghi xuống thiết bị, filesystem có thể thấy trạng thái không nhất quán: tên trỏ tới block chưa cấp, hoặc block bị cấp nhưng không còn file nào tham chiếu.

## Atomicity ở mức nào?

Một syscall có thể được ứng dụng nhìn như một thao tác, nhưng filesystem phải sửa nhiều block. Thiết bị không nhất thiết ghi tất cả cùng lúc. **Crash consistency** hỏi: sau crash ở bất kỳ thời điểm nào, cấu trúc nào còn hợp lệ và dữ liệu nào được giữ?

`write()` thành công thường nói kernel đã nhận một số byte; dữ liệu có thể còn trong cache. `fsync()`/primitive tương ứng yêu cầu đồng bộ theo hợp đồng hệ thống, nhưng cần đồng bộ đúng file và directory khi tạo/rename để bảo đảm metadata cần thiết. Chi tiết portability và filesystem phải được kiểm tra.

Ví dụ append một block mới có thể phải ghi ba thứ: block dữ liệu mới, inode đã tăng size/trỏ tới block đó, và bitmap đánh dấu block đã cấp. Nếu chỉ inode được ghi, nó có thể trỏ vào dữ liệu rác và bitmap vẫn nói block còn trống; nếu chỉ bitmap được ghi, block thành vùng bị chiếm nhưng không file nào sở hữu. Một số thứ tự ghi có thể chỉ làm mất phần append mới, số khác tạo inconsistency hoặc space leak. Vì vậy “syscall là một thao tác” không có nghĩa các block vật lý được cập nhật nguyên tử.

## Journaling

Filesystem journal ghi trước một log các metadata update hoặc transaction, rồi áp dụng chúng vào vị trí chính thức. Sau crash, recovery đọc journal để hoàn tất hoặc bỏ thao tác chưa commit theo protocol. Journaling metadata giúp cấu trúc filesystem phục hồi nhanh, nhưng không tự bảo đảm mọi data của ứng dụng đã bền vững.

Trong mô hình redo logging, transaction được ghi theo pha: ghi transaction begin và nội dung update vào journal; chỉ sau khi nội dung log bền mới ghi commit/end marker; rồi checkpoint các block mới về vị trí chính thức. Khi mount lại, transaction chưa có commit marker bị bỏ qua; transaction đã commit nhưng checkpoint dang dở được replay. Việc ghi log và commit marker phải có ordering bền vững; nếu thiết bị có write cache, chỉ chờ lệnh ghi hoàn tất có thể chưa đủ. Filesystem dùng flush/barrier hoặc cơ chế tương ứng để duy trì thứ tự, và protocol phụ thuộc implementation.

Để ghi nhiều block transaction hiệu quả, log cần nhận diện transaction hoàn chỉnh (ví dụ bằng commit marker và checksum), thay vì giả định một lệnh ghi lớn được ghi theo đúng thứ tự từng phần. Sau commit, crash trong lúc checkpoint không làm mất transaction: recovery có thể ghi lại các block đã được commit.

Journal hữu hạn thường được dùng như vòng tròn: transaction đã checkpoint có thể được đánh dấu giải phóng để tái sử dụng vùng log.

### Vì sao journal gom nhiều cập nhật?

Tạo hai file liên tiếp trong cùng một thư mục có thể sửa chung nhiều block metadata: inode bitmap cấp chỗ cho inode, block dữ liệu của thư mục chứa entry mới, và inode của thư mục cha đổi thời gian sửa. Hai inode file là riêng, nhưng trong một số cách bố trí chúng còn có thể nằm chung một inode block. Nếu commit từng lần tạo ngay, các block chung có thể phải được ghi vào journal lặp lại.

Một số filesystem, như ext3 trong ví dụ của sách, giữ các block vừa đổi ở RAM và đánh dấu chúng là `dirty` trong transaction đang gom. Khi đến lúc commit, transaction chứa trạng thái cập nhật của cả hai lần tạo, nên journal có thể ghi mỗi block metadata dùng chung một lần thay vì ghi lại sau từng syscall. Sách dùng timeout 5 giây làm ví dụ; con số đó mô tả cơ chế ở bối cảnh sách, không phải cam kết về timeout của mọi phiên bản hay filesystem hiện nay.

Gom cập nhật giảm write traffic khi nhiều thao tác chạm cùng block, nhưng kéo dài thời gian thay đổi chỉ nằm trong RAM trước khi commit. `dirty` chỉ có nghĩa block đã đổi trong bộ nhớ và đang chờ ghi; nó chưa phải dữ liệu bền vững. Vì vậy việc một syscall tạo file trả về không tự chứng minh metadata đã bền qua mất điện; ứng dụng cần dùng primitive đồng bộ phù hợp với hợp đồng của hệ thống.

**Tự kiểm tra:** Trong hai lần tạo file trên, block nào có thể được dùng chung và vì sao transaction chung có thể tránh ghi lại chúng vào journal?

Trong metadata-only journaling, file data không được ghi vào journal. Để inode sau recovery không trỏ tới block chưa ghi dữ liệu, ordered mode buộc data block đến đĩa trước khi transaction metadata được commit. Writeback mode có ordering yếu hơn; journal có thể làm metadata nhất quán nhưng không nhất thiết giữ nội dung mới nhất. Journal cả data và metadata giảm rủi ro về nội dung nhưng tăng write traffic vì data được ghi vào log rồi checkpoint thêm lần nữa.

Tái sử dụng block tạo một trường hợp tinh vi: transaction cũ trong journal có thể chứa directory/data của block đã được giải phóng, trong khi block đó được cấp lại cho file mới. Replay mù transaction cũ có thể ghi đè dữ liệu mới. Một số journal xử lý bằng revoke record để báo recovery không replay nội dung cũ của block đó.

## Dừng ở từng ranh giới: recovery lấy dữ liệu từ đâu?

Ta dùng redo journal ghi cả data và metadata cho một lần append. Ban đầu inode `I1` có size một block, trỏ tới block 4; bitmap `B1` đánh dấu block 5 còn trống. Append tạo `I2` có size hai block, thêm pointer tới block 5; `B2` đánh dấu block 5 đã dùng; `D5` là nội dung mới. Giả sử không có transaction khác, mọi lần ghi được gọi là “bền” đều sống qua mất điện, commit record được nhận diện nguyên vẹn và đúng transaction. Ta không giả định một lệnh ghi nhiều block là nguyên tử.

| Điểm mất điện | Trạng thái bền trước crash | Recovery theo redo protocol |
| --- | --- | --- |
| Trong lúc ghi journal payload | Home vẫn là I1/B1; log có thể mới có một phần I2/B2/D5, chưa có commit hợp lệ | Bỏ qua transaction trong log; home cũ vẫn hợp lệ |
| Payload đã bền, commit chưa bền | Home vẫn là I1/B1; toàn bộ payload có trong log | Vẫn bỏ qua: có dữ liệu log chưa chứng minh transaction đã commit |
| Commit đã bền, chưa checkpoint | Log có đủ I2/B2/D5 và commit; home còn cũ | Replay cả ba block từ log về home |
| Checkpoint mới ghi I2 | Home có thể tạm là I2/B1 với D5 chưa ghi, log đã commit vẫn còn | Replay I2, B2, D5; ghi lại I2 không làm append thêm lần nữa |
| Cả ba home block đã bền, log chưa được giải phóng | Home mới đã đầy đủ, log vẫn còn transaction | Replay cùng các block vẫn cho cùng kết quả; sau đó có thể thu hồi log |

Replay ở đây ghi **ảnh block mới** vào địa chỉ đã ghi trong log. Nó không thực thi lại syscall “append”, nên replay hai lần không tăng size thành ba block. “Bỏ qua transaction chưa commit” cũng không phải undo home writes: protocol đã cấm checkpoint home trước commit. Nếu implementation ghi đè home trước khi log an toàn, bảng này không còn chứng minh được recovery đúng.

Log chỉ được tái sử dụng sau khi checkpoint cần thiết đã bền và việc thu hồi được ghi nhận an toàn. Giải phóng log ngay sau commit sẽ phá trường hợp crash giữa checkpoint: khi ấy home chưa đầy đủ mà bản copy để sửa cũng đã mất. Chi phí lưu ảnh block và giữ log đến checkpoint đổi lấy khả năng phục hồi bằng replay thay vì đoán lại ý định từ metadata rời rạc.

Với ordered metadata journaling, D5 không có trong log. Cả D5 tại home **và** payload I2/B2 trong log phải bền trước commit metadata; hai nhóm ghi có thể chồng lấn, không bắt buộc D5 xong rồi mới bắt đầu ghi payload. Điều kiện bắt buộc là ranh giới commit. Đây là append vào block mới; không suy rộng thành tính nguyên tử cho mọi lần ghi đè nhiều block đã có.

**Thử phá protocol:** Giả sử commit metadata đã bền nhưng D5 chưa bền, rồi mất điện. Recovery có đủ I2/B2 trong log. Nó có sửa được D5 không? **Không.** Nó có thể phục hồi metadata nhất quán, nhưng log không chứa nội dung D5. Inode mới có thể trỏ tới nội dung cũ/rác ở block 5. Vì thế metadata consistency và nội dung ứng dụng đúng là hai bảo đảm phải kiểm tra riêng.

## fsck sửa gì và vì sao chậm?

Filesystem checker thường chạy trước khi cho phép truy cập filesystem và giả định không có hoạt động filesystem khác diễn ra đồng thời. OSTEP mô tả một chuỗi lượt kiểm tra tiêu biểu; tên và cách tổ chức pass cụ thể phụ thuộc filesystem:

| Lượt kiểm tra | Checker đối chiếu | Cách sửa tiêu biểu và giới hạn |
| --- | --- | --- |
| Superblock | Kích thước filesystem, số block cấp phát và các giá trị có hợp lý không | Nếu bản chính đáng ngờ, hệ thống có thể chọn bản sao superblock; bản sao cũng cần được kiểm tra, không mặc nhiên đúng. |
| Block và inode bitmap | Quét inode cùng indirect/double-indirect block để dựng danh sách block đang được trỏ tới | Tạo lại bitmap từ các tham chiếu hợp lệ; nếu inode trỏ block 5 nhưng bitmap nói block 5 còn trống, đánh dấu block đã cấp. |
| Trạng thái inode | Kiểu file và các trường inode có hợp lệ không | Inode lỗi không thể sửa an toàn có thể bị xóa khỏi tập inode đang dùng và cập nhật inode bitmap; directory entry trỏ tới nó cần được xử lý nhất quán. |
| Link count | Duyệt cây directory từ root và đếm số directory entry trỏ tới từng inode | Sửa link count lệch; inode còn được đánh dấu dùng nhưng không có directory tham chiếu có thể được đưa vào `lost+found`. |
| Block bị trỏ trùng | Hai inode có cùng trỏ tới một block hay không | Nếu xác định một inode sai, có thể xóa inode đó; hoặc sao chép block để mỗi inode có block riêng. Checker không luôn biết nội dung nào người dùng định giữ. |
| Block pointer không hợp lệ | Pointer có vượt ngoài phạm vi filesystem không | Xóa pointer hỏng khỏi inode hoặc indirect block; phần dữ liệu đã mất không thể được suy ra từ địa chỉ sai. |
| Directory | Inode đích có đang được cấp không; `.`/`..` có ở vị trí mong đợi không; một directory có bị nối nhiều lần trong cây không | Sửa hoặc bỏ entry sai theo quy tắc của filesystem; checker không hiểu ngữ nghĩa bên trong file thường. |

Ví dụ, nếu inode hợp lệ trỏ tới block 5 nhưng bitmap ghi block 5 còn trống, dùng bitmap đó nguyên trạng có thể cho phép cấp block 5 cho file khác. Checker lần theo inode và indirect block để sửa bitmap, đánh dấu block đã dùng. Ngược lại, bitmap có thể nói block 6 đã cấp nhưng không inode nào trỏ tới; việc dựng lại bitmap có thể trả block đó về vùng trống. Nhưng nếu một inode trỏ nhầm tới một block hợp lệ trong phạm vi filesystem và metadata cấp phát khớp với pointer đó, cấu trúc vẫn có thể trông nhất quán dù block chứa byte rác. Checker không biết byte nào mới là nội dung người dùng mong muốn.

Checker có thể phục hồi cấu trúc metadata nhưng không thể suy ra nội dung người dùng đúng nếu block đã chứa dữ liệu rác. Quét toàn volume tốn thời gian theo kích thước filesystem; journaling rút ngắn recovery bằng cách tập trung vào transaction dang dở, còn checker đầy đủ vẫn hữu ích cho loại lỗi journaling không giải quyết.

## Các hướng thiết kế khác

Ta dùng cùng một thao tác để so sánh: tạo `report.txt` với block dữ liệu `D`, inode `I` trỏ tới `D`, và block thư mục `Dir` ánh xạ tên `report.txt` sang `I`. Điểm khác nhau là lúc nào filesystem cho cấu trúc mới trở thành phiên bản mà recovery nhìn thấy.

| Cách tiếp cận | Thứ tự hoặc ranh giới công bố | Nếu mất điện giữa chừng | Đánh đổi chính |
| --- | --- | --- | --- |
| `fsck` sau crash | Các block được ghi tại chỗ; khi mount, checker quét rồi sửa quan hệ metadata | Checker có thể sửa một số bất nhất metadata nhận ra được; nó không đảm bảo `create` chỉ có kết quả “toàn bộ cũ” hoặc “toàn bộ mới” | Không cần log trước mỗi cập nhật; thời gian phục hồi phụ thuộc kích thước volume |
| Redo journal ghi data và metadata | Ghi `D`, `I`, `Dir` vào journal; commit transaction; sau đó mới checkpoint về home blocks | Trước commit, bỏ transaction và giữ trạng thái cũ; sau commit, replay có thể hoàn tất checkpoint | Thêm log traffic/không gian journal, đổi lại recovery tập trung vào transaction đã commit |
| Soft Updates | Ghi tại chỗ theo quan hệ phụ thuộc: `D` phải sẵn sàng trước khi `I` trỏ tới nó; inode phải được thiết lập trước khi `Dir` công bố tên | Thứ tự tránh để pointer mới trỏ tới block chưa khởi tạo; crash vẫn có thể để lại inode/block đã cấp nhưng không còn đường tên tới | Không cần journal cho cách bảo vệ này, nhưng filesystem phải theo dõi chính xác dependency giữa các cấu trúc |
| Copy-on-write (CoW) | Ghi `D`, `I`, `Dir` và các node cha mới vào vùng trống; chỉ sau khi chúng sẵn sàng mới công bố root mới | Trước khi root mới được công bố, cây cũ vẫn là điểm vào; sau khi chuyển root bền vững, recovery đi theo cây mới | Không ghi đè phiên bản cũ, nhưng cần chỗ trống cho bản mới và cơ chế thu hồi bản cũ |

Bảng chỉ vẽ các dependency chính để giải thích pointer; filesystem thật còn phải quản lý thứ tự cho allocation bitmap, inode state, link count và các metadata liên quan. Đây là mô hình của các cách tiếp cận trong sách, không phải mô tả chi tiết một filesystem hiện hành. Riêng CoW cần một ranh giới công bố root được ghi bền theo đúng protocol; không thể suy từ nhãn “copy-on-write” rằng mọi thao tác ứng dụng tự động nguyên tử hay đã bền. Filesystem cũng có thể kết hợp nhiều kỹ thuật.

**Backpointer-based consistency** thêm tham chiếu ngược vào block, chẳng hạn data block ghi inode sở hữu nó. Khi đọc file, filesystem so forward pointer trong inode với backpointer trên block; nếu hai phía không khớp, nó báo cấu trúc không nhất quán thay vì trả dữ liệu như thể pointer chắc chắn đúng. Cách này phát hiện được một số trạng thái hỏng khi truy cập, nhưng không tự phục hồi nội dung đã mất.

### Optimistic crash consistency: cho phép ghi tự do, kiểm tra khi phục hồi

Với ordered metadata journaling làm baseline, thứ tự cần giữ là `D → JM → JC → M`: ghi data block `D`, ghi metadata vào journal `JM`, ghi commit record `JC`, rồi mới checkpoint metadata về vị trí chính thức `M`. Các ranh giới flush bảo vệ thứ tự đó nhưng làm thiết bị mất cơ hội sắp lịch nhiều I/O cùng lúc. Optimistic crash consistency (OCC) cho phép thiết bị phát và sắp lịch các ghi linh hoạt hơn; đổi lại, filesystem phải biết lúc nào một ghi chỉ được thiết bị nhận và lúc nào nó thật sự bền trên storage. Nghiên cứu OCC đề xuất storage gửi thông báo nhận trước, rồi thông báo durability riêng sau.

Trong OCC, metadata tại vị trí chính thức không được checkpoint chỉ vì lệnh ghi `JC` đã được gửi hoặc thiết bị đã nhận. Filesystem chờ xác nhận bền cho những phần cần thiết của transaction: data `D`, journal metadata `JM` và commit record `JC`. Commit record giữ checksum để recovery kiểm tra cả payload journal lẫn data liên quan. Khi khởi động lại, recovery đọc transaction theo thứ tự; nếu checksum cho thấy một transaction chưa ghi đủ hoặc bị lệch thứ tự, nó bỏ transaction đó và các transaction sau nó, thay vì replay metadata có thể trỏ tới dữ liệu rác. Nếu transaction hợp lệ, journal vẫn có đủ thông tin để replay.

Hãy xét append block `D5` vào file: filesystem phát `D5`, `JM` chứa inode/bitmap mới và `JC` chứa checksum. Thiết bị có thể báo đã nhận `JC` trước khi `D5` thật sự bền. Nếu mất điện lúc ấy, câu trả lời “đã nhận” không cho phép ghi `M` về vị trí chính thức. Sau reboot, checksum trên các block còn lại quyết định transaction có hoàn chỉnh để replay hay phải bỏ; filesystem không suy ra tính bền chỉ từ thứ tự ACK nhận lệnh. Thứ tự checkpoint và thu hồi journal cũng được giữ theo transaction: journal chỉ được tái sử dụng sau khi checkpoint tương ứng đã bền.

Ghi đè block đang dùng cần thêm cơ chế. Nếu chỉ phát data in-place rồi transaction bị checksum loại bỏ, nội dung cũ có thể đã bị ghi đè mà không còn bản đúng để khôi phục. OptFS vì vậy **selectively data-journal** các block bị ghi đè: ghi bản mới `JD` vào journal cùng `JM` và `JC`, rồi chỉ checkpoint data và metadata sau khi những bản ghi journal đã được xác nhận bền. Cách này giữ được bố trí in-place và locality mà không phải biến mọi ghi đè thành copy-on-write, nhưng tạo thêm journal traffic cho trường hợp ghi đè. OCC cũng trì hoãn cấp phát lại block đã giải phóng cho tới khi việc giải phóng cũ được xác nhận bền; nếu cấp lại quá sớm, pointer cũ còn sống sau crash có thể trỏ nhầm vào dữ liệu của file mới.

Ranh giới của ví dụ rất quan trọng: bài báo trình bày OptFS, một prototype dựa trên ext4 của Linux 3.2, và cần giao diện storage có thông báo durability bất đồng bộ. `osync()` (bảo đảm ordering, durability có thể đến sau) và `dsync()` (ordering cùng durability tức thời) là primitive do bài báo đề xuất, không phải API POSIX phổ quát hay cam kết về ext4 hiện nay. OCC làm rõ rằng ordering và durability là hai yêu cầu có thể tách về mặt thiết kế; ứng dụng vẫn cần đồng bộ tức thời thì vẫn phải trả chi phí flush phù hợp.

**Tự kiểm tra:** Filesystem đã phát `D5`, `JM` và `JC`; thiết bị báo đã nhận cả ba nhưng chưa gửi thông báo durability. Có được checkpoint inode/bitmap mới về `M` không? Nếu mất điện, recovery kiểm tra điều gì?

**Lời giải:** Chưa được checkpoint `M`, vì thông báo nhận lệnh không chứng minh các block đã bền. Sau crash, recovery kiểm tra commit record và checksum của payload/data liên quan theo thứ tự transaction. Nếu checksum không khớp hoặc transaction chưa hoàn chỉnh, nó bỏ transaction đó cùng các transaction sau; nếu dữ liệu còn lại tạo thành một transaction hợp lệ, recovery có thể replay từ journal. Đây là kiểm tra sau crash, không phải giả định rằng mọi ghi đã hoàn tất theo thứ tự phát lệnh.

**Tự kiểm tra:** Mất điện sau khi `D` và `I` đã bền nhưng trước khi `Dir` được ghi. Với Soft Updates, trạng thái nào có thể còn lại? Với CoW theo mô hình trên, vì sao cây cũ vẫn có thể là điểm bắt đầu? **Gợi ý:** theo dõi block nào đã được công bố bằng pointer, không chỉ block nào đã được ghi.

**Lời giải:** Soft Updates có thể để lại `D` và `I` đã cấp phát nhưng chưa có tên `report.txt` trỏ tới `I`; đây là tài nguyên mồ côi cần được phát hiện/thu hồi, không phải file đã được công bố đầy đủ cho người dùng. Trong mô hình CoW, `Dir` và root mới chưa được công bố, nên đường đi từ root cũ không trỏ tới các block mới. Sau crash, root cũ vẫn là điểm bắt đầu; các block mới không được xem là bản cập nhật đã commit.

Một số filesystem journal data đầy đủ; số khác chỉ journal metadata hoặc dùng copy-on-write tree. Chế độ journaling và thứ tự ghi ảnh hưởng semantics/hiệu năng. Không nên khái quát từ tên “journal” rằng mọi file content luôn được bảo toàn.

## Ordering và flush

Để transaction đúng, filesystem/device cần đảm bảo ghi theo thứ tự cần thiết. Write barrier, flush và force unit access là các khái niệm liên quan tới thứ tự/bền vững; cache thiết bị có thể làm dữ liệu chưa thật sự tới media khi OS nghĩ thao tác đã xong nếu không dùng đúng cơ chế.

Đây là ranh giới giữa ứng dụng, filesystem, block layer, driver và thiết bị. Durability là thuộc tính xuyên suốt nhiều tầng, không chỉ một lần gọi hàm.

## Atomic rename và mẫu cập nhật file

Mẫu phổ biến là ghi nội dung vào file tạm, đồng bộ file, rename vào vị trí chính thức rồi đồng bộ directory theo semantics cần thiết. Rename trong cùng filesystem thường cung cấp tính nguyên tử cho việc đổi tên quan sát được, nhưng không tự đảm bảo nội dung đã bền vững nếu bỏ qua flush.

Mẫu chính xác phụ thuộc OS, filesystem và yêu cầu ứng dụng. Dữ liệu quan trọng nên có protocol được tài liệu hóa và kiểm thử crash/recovery.

## Tóm tắt

- Một thao tác file có thể sửa nhiều block; crash giữa chừng cần recovery.
- Block data, inode và bitmap có thể lệch nhau nếu crash giữa các lần ghi.
- Journaling ghi log để khôi phục nhất quán, nhưng phạm vi data được journal khác nhau.
- Redo journal commit rồi checkpoint; chỉ replay transaction đã commit.
- Journal có thể batch transaction và tái dùng log dạng vòng; ordered mode ghi data trước commit metadata.
- Revoke record ngăn replay dữ liệu cũ sau khi block đã được cấp lại.
- fsck dựng lại/đối chiếu metadata nhưng cần quét rộng và không sửa được nội dung dữ liệu đã mất.
- Soft Updates dùng thứ tự ghi; copy-on-write ghi bản mới rồi chuyển root.
- Recovery từ journal thường quét log thay vì toàn volume; backpointer kiểm tra quan hệ tham chiếu, còn OCC dùng durability notification, checksum và journal chọn lọc để xử lý ghi không theo thứ tự.
- `write()` thành công không đồng nghĩa durability; cần primitive đồng bộ phù hợp.
- Ordering/flush cần được duy trì xuyên filesystem, driver và thiết bị.
- Rename nguyên tử về namespace không tự bảo đảm nội dung đã bền vững.

## Tự kiểm tra

**Filesystem journaling bảo đảm mọi dữ liệu ứng dụng không mất sau mất điện?** Không nhất thiết; nhiều chế độ chỉ journal metadata.

**Gọi `fsync` một file luôn bảo đảm tên mới của file tồn tại sau crash?** Có thể cần đồng bộ directory theo semantics của hệ thống.

**Atomic rename đồng nghĩa transaction database?** Không; nó có phạm vi và bảo đảm khác.

**Bitmap nói block 5 còn trống nhưng inode hợp lệ đang trỏ tới block đó; checker nên tin bên nào?** Trong mô hình fsck của chương này, nó dựng bitmap từ inode và các block gián tiếp, nên giữ block 5 ở trạng thái đã cấp. Nhưng sửa bitmap không chứng minh nội dung block đúng nếu chính pointer của inode đã hỏng.

## Nguồn đối chiếu

[OSTEP, Crash Consistency: FSCK and Journaling](https://pages.cs.wisc.edu/~remzi/OSTEP/file-journaling.pdf), §42.1–42.5, bản PDF được cung cấp trang PDF 508–525, trang trong chương 1–18. Figures 42.1–42.2 cho thứ tự bắt buộc của journal payload, data, commit và checkpoint. Bảng trên là ví dụ suy luận từ protocol, chưa phải thử nghiệm crash trên filesystem cụ thể.

[Chidambaram et al., “Optimistic Crash Consistency,” SOSP 2013](https://research.cs.wisc.edu/adsl/Publications/optfs-sosp13.pdf), phần giới thiệu, §§4.1–4.4 và 7. Nguồn bổ sung này giải thích notification nhận lệnh so với notification durability, checksum lúc recovery, trì hoãn checkpoint/tái sử dụng journal, block reuse, selective data journaling và hai primitive ordering/durability. Kết quả và API trong bài thuộc prototype OptFS, không được suy rộng thành hành vi của Linux ext4 hiện tại.

## Đọc tiếp

Bài cuối trong nhóm filesystem xem checksum, integrity và các lớp phòng vệ dữ liệu.
