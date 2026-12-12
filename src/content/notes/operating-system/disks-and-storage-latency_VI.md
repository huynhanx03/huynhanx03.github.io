---
title: "Đĩa, SSD và latency của lưu trữ"
category: "Operating System"
tags: ["storage", "disk", "ssd", "io"]
description: "So sánh đặc tính HDD và SSD, đọc thời gian truy cập và hiểu vì sao I/O ngẫu nhiên khác I/O tuần tự."
updated: 2026-10-29
translationKey: "operating-system/disks-and-storage-latency"
---

CPU có thể thực hiện hàng tỷ chu kỳ trong thời gian ổ lưu trữ tìm một block. Đặc tính của thiết bị định hình cách hệ điều hành xếp I/O, cache dữ liệu và báo độ trễ cho ứng dụng.

## HDD: vị trí cơ học quyết định phần lớn latency

Ổ cứng quay cần đưa đầu đọc tới track phù hợp và chờ sector quay tới. Thời gian gồm seek time, rotational latency và truyền dữ liệu. Request ngẫu nhiên rải rác thường tốn nhiều lần di chuyển; request tuần tự tận dụng vị trí hiện tại và truyền nhiều block liên tục.

## Từ bề mặt đĩa tới sector

Một HDD lưu bit bằng cách thay đổi từ tính trên các mặt đĩa tròn. Mỗi đĩa vật lý, hay *platter*, có hai mặt; mỗi mặt là một *surface*. Động cơ quay các platter quanh trục *spindle* với tốc độ gần như cố định, thường được ghi bằng số vòng mỗi phút (RPM).

Đầu đọc/ghi (*head*) cảm nhận hoặc thay đổi từ tính trên một surface. Mỗi surface có một head; các head gắn với tay đòn (*arm*) di chuyển vào hoặc ra để chọn vị trí theo bán kính. Trên mỗi surface, dữ liệu được tổ chức thành các vòng tròn đồng tâm gọi là *track*; mỗi track lại chia thành các *sector*.

| Thành phần | Nó giúp ta hiểu điều gì? |
| --- | --- |
| Platter và surface | Nơi dữ liệu từ tính được lưu; một platter có hai mặt. |
| Spindle và motor | Làm các platter quay; tốc độ quay quyết định thời gian chờ sector đi tới. |
| Head và arm | Head đọc/ghi một mặt; arm đổi vị trí radial để head tới track khác. |
| Track và sector | Track là vòng dữ liệu; sector là đơn vị vùng nhỏ hơn nằm trên track. |

Hình một track 12 sector trong OSTEP tách riêng thời gian quay: khi head đã ở đúng track, nó vẫn phải đợi sector đích đi qua. Hình ba track sau đó thêm chuyển động của arm để ta thấy seek và rotation diễn ra chồng lấn. Đây là mô hình học tập để giải thích cơ chế; ổ thật có nhiều platter/track hơn và ánh xạ block logic sang vị trí vật lý do firmware/controller quản lý.

## Đĩa trình bày một dãy block

Hệ điều hành thường truy cập ổ qua các block logic được đánh địa chỉ, rồi yêu cầu đọc/ghi một hay nhiều block. Filesystem không cần điều khiển trực tiếp từng track và đầu đọc; firmware/controller đảm nhiệm phần bố trí vật lý. Kích thước sector logic/vật lý và các bảo đảm ghi phụ thuộc thiết bị. OSTEP nêu giao diện ví dụ với sector 512 byte và một lần ghi sector được bảo đảm nguyên tử; hãy xem đó là mô tả trong bối cảnh của sách, không phải lời hứa mặc định cho mọi thiết bị hiện nay.

### Atomicity và durability trả lời hai câu hỏi khác nhau

**Atomicity** hỏi dữ liệu sau một lần cập nhật bị ngắt có ở trạng thái cũ trọn vẹn hoặc mới trọn vẹn hay bị trộn lẫn. **Durability** hỏi dữ liệu đã được xác nhận có sống sót sau mất điện hay không. Một ổ có thể nhận ghi vào cache volatile mà chưa làm nó bền; ngược lại, flush dữ liệu xuống thiết bị cũng không tự làm một cập nhật nhiều block thành nguyên tử. Vì vậy “không bị xé” và “đã bền” là hai bảo đảm riêng.

Trên Linux hiện nay có giao diện tùy chọn `RWF_ATOMIC` cho `pwritev2()` để yêu cầu chống torn write cho đúng vùng dữ liệu được ghi; cờ này có từ Linux 6.11. Điều kiện rất cụ thể: cần direct I/O, offset và kích thước phải thỏa căn chỉnh/giới hạn của filesystem và thiết bị, còn kích thước atomic tối thiểu/tối đa có thể truy vấn bằng `statx()` nếu stack công bố hỗ trợ. Muốn lệnh đồng bộ hoàn tất với dữ liệu được đẩy tới thiết bị, cần ngữ nghĩa `O_SYNC`/`O_DSYNC` hoặc cờ đồng bộ tương ứng. `fsync()` cũng tạo ranh giới đồng bộ cho trạng thái file, nhưng không biến một lần ghi nhiều block bất kỳ thành atomic write. Tài liệu ext4 ghi nhận atomic write một filesystem block từ Linux 6.13; ghi atomic nhiều block cần cấu hình `bigalloc`. ext4 vẫn cần extent, direct I/O và atomic-write support của thiết bị. Các điều kiện được ghi ở [tài liệu atomic writes của ext4](https://docs.kernel.org/filesystems/ext4/atomic_writes.html), [`pwritev2(2)`](https://man7.org/linux/man-pages/man2/pwritev2.2.html), [`statx(2)`](https://man7.org/linux/man-pages/man2/statx.2.html), và [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html), không áp dụng cho mọi filesystem hay ổ đĩa.

**Tự kiểm tra:** một `pwritev2(..., RWF_ATOMIC)` 4 KiB thành công trên stack thật sự hỗ trợ nó, nhưng ứng dụng chưa yêu cầu đồng bộ và mất điện ngay sau đó. Có thể kết luận điều gì? **Đáp án:** với đúng các điều kiện căn chỉnh và hỗ trợ, vùng ghi tránh trạng thái trộn cũ/mới do torn write; nhưng chưa thể kết luận 4 KiB mới đã bền nếu nó còn ở cache volatile. Atomicity không thay durability.

Xem [crash consistency và journaling](../crash-consistency-and-journaling/) để hiểu filesystem giữ nhất quán các cập nhật nhiều block như thế nào.

Chi tiết bố trí vật lý giải thích một số tối ưu trong mô hình HDD cổ điển. **Track skew** đặt sector đầu của track kế tiếp lệch đi để đầu đọc có thời gian chuyển track mà không lỡ sector; **zone recording** đặt nhiều sector hơn ở các track ngoài vì chu vi lớn hơn. Chúng có thể cải thiện đọc tuần tự và băng thông theo vùng, nhưng firmware/controller hiện đại che phần lớn hình học này khỏi hệ điều hành; không nên suy ra hiệu năng chỉ từ địa chỉ LBA.

### Theo một lần đọc: seek và quay diễn ra cùng lúc

Trong mô hình một track có 12 sector, giả sử đầu đọc đang ở sector `6`. Đọc sector `0` cần chờ khoảng nửa vòng; đọc sector `5` có thể cần chờ gần trọn vòng. Đây là rotational delay: đầu đọc đã ở đúng track nhưng phải đợi sector đích quay tới.

Khi cần đổi track, đĩa không dừng quay để chờ đầu đọc. Trong Figure 37.3, đầu đọc bắt đầu ở sector `30` trên track trong và cần đọc sector `11` trên track ngoài. Trong lúc cánh tay seek, mặt đĩa quay thêm khoảng ba vị trí sector. Khi đầu đọc ổn định trên track ngoài, sector `9` sắp đi qua; ổ chỉ còn đợi đến sector `11` rồi mới truyền dữ liệu. Vì vậy, rotational delay trong công thức `T_seek + T_rotation + T_transfer` là phần chờ còn lại sau khi head tới track, không mặc định là thêm một vòng đầy đủ sau seek.

Seek cũng không phải một cú trượt tức thời: cánh tay tăng tốc, chạy ở tốc độ cao, giảm tốc rồi ổn định đầu đọc trên track. OSTEP nêu khoảng `0,5–2 ms` cho giai đoạn ổn định như một ví dụ của bối cảnh ổ đĩa trong sách; không coi đó là hằng số của mọi HDD. Sau khi sector đích nằm dưới đầu đọc, phần transfer mới đọc hoặc ghi dữ liệu.

**Tự kiểm tra:** nếu sector đích vừa quay qua trước khi đầu đọc ổn định xong, ổ có thể phải làm gì? **Lời giải:** Nó đợi sector quay lại ở vòng kế tiếp; phần rotational delay khi ấy có thể gần một vòng. Seek đã xong nhưng dữ liệu chưa thể truyền cho tới khi đúng sector tới đầu đọc.

## Khoảng cách seek trung bình trong mô hình ngẫu nhiên

Quy tắc “seek trung bình bằng khoảng một phần ba toàn dải track” bắt đầu từ một giả định về **vị trí**, không phải từ một công thức thời gian: track bắt đầu và track đích được chọn độc lập, đều nhau trong dải. Với các track đánh số từ `0` đến `N`, khoảng cách toàn dải là `N` track và có `(N+1)²` cặp có thứ tự.

Nếu hai track cách nhau `d`, có `N+1-d` vị trí bắt đầu để đi theo một hướng và bấy nhiêu cặp theo hướng ngược lại. Vì vậy, tổng khoảng cách của mọi cặp là:

`2 × Σ[d × (N+1-d)]`, với `d = 1..N`.

Chia cho số cặp, ta được khoảng cách trung bình rời rạc chính xác:

`E[D] = 2 × Σ[d × (N+1-d)] / (N+1)² = N(N+2) / (3(N+1))`.

Trong sách, tổng này được xấp xỉ bằng tích phân trên một dải liên tục, cho kết quả `N/3`. Khi số track lớn, kết quả rời rạc cũng gần một phần ba toàn dải. Chẳng hạn, với 10 track đánh số `0..9`, `N=9`: giá trị chính xác là `9×11/(3×10) = 3,3` track, còn xấp xỉ liên tục là `9/3 = 3` track.

Đây vẫn chỉ là khoảng cách trung bình của các cặp vị trí đều nhau. Một workload tuần tự hoặc tập trung quanh vùng dữ liệu nóng tạo ra phân bố khác. Và vì thời gian seek còn có tăng tốc, chạy ổn định, giảm tốc, ổn định đầu đọc, khoảng cách trung bình bằng một phần ba **không** kéo theo thời gian seek trung bình bằng một phần ba thời gian seek tối đa.

**Tự kiểm tra:** nếu có mười track `0..9` và hai đầu của mỗi request phân bố đều, vì sao không thể kết luận thời gian seek trung bình bằng một phần ba thời gian seek dài nhất? **Lời giải:** phép tính cho khoảng cách vị trí dưới giả định phân bố đều; thời gian không tăng tuyến tính theo khoảng cách vì cơ cấu đầu đọc phải tăng tốc, giảm tốc và ổn định.

## Tính track skew và băng thông theo zone

Trong simulator của OSTEP, khoảng cách giữa hai track là 40 đơn vị. Nếu đầu đọc đi với tốc độ `S` đơn vị khoảng cách mỗi đơn vị thời gian, seek một track mất `40 / S`. Nếu sector rộng `θ` độ và đĩa quay `R` độ mỗi đơn vị thời gian, thời gian truyền một sector là `θ / R`. Trong mô hình cùng khoảng sector trên hai track liền kề, skew tối thiểu theo số sector xấp xỉ:

`skew = ceil(T_seek / T_sector) = ceil((40 / S) / (θ / R))`

Với mặc định `S=1`, `R=1`, `θ=30°`, seek mất 40 đơn vị nhưng một sector chỉ mất 30; cần lệch ít nhất `ceil(40/30)=2` sector để sector kế tiếp chưa quay qua trong lúc đầu đọc chuyển track. Nếu `S=2`, seek còn 20 đơn vị nên skew tối thiểu là `ceil(20/30)=1`. Đây là kết quả của mô hình giáo dục; ổ thật còn có thời gian ổn định đầu đọc và firmware riêng.

Zone recording đổi góc chiếm chỗ của mỗi sector giữa các track. Với `-z 10,20,30` của simulator, các track ngoài/giữa/trong có sector rộng lần lượt 10°, 20°, 30°. Ở tốc độ 1° mỗi đơn vị thời gian:

| Track | Sector mỗi vòng `360° / θ` | Thời gian một vòng | Throughput sector |
| --- | ---: | ---: | ---: |
| Ngoài, `θ=10°` | 36 | 360 | `36/360 = 0,1` sector/unit |
| Giữa, `θ=20°` | 18 | 360 | `18/360 = 0,05` sector/unit |
| Trong, `θ=30°` | 12 | 360 | `12/360 ≈ 0,033` sector/unit |

Nếu mỗi sector có cùng dung lượng, track ngoài của mô hình truyền dữ liệu nhanh gấp ba track trong vì mỗi vòng quay đi qua ba lần số sector. Firmware hiện đại che phần lớn geometry này; con số trong simulator dùng để hiểu nguyên lý, không dự đoán trực tiếp throughput LBA của ổ đang dùng.

Có thể ước lượng thời gian một request bằng tổng ba phần: `T_io ≈ T_seek + T_rotation + T_transfer`. Với tốc độ quay `RPM`, một vòng mất `60 / RPM` giây; nếu sector đến ngẫu nhiên, thời gian quay trung bình xấp xỉ nửa vòng. Ví dụ ổ 10.000 RPM cần khoảng 6 ms cho một vòng, nên rotational latency trung bình khoảng 3 ms. Con số thực tế còn tùy vị trí, cache và cơ chế firmware.

### Đổi đơn vị trước khi cộng thời gian

Khi tốc độ và kích thước dữ liệu dùng đơn vị khác nhau, hãy viết các hệ số đổi đơn vị sao cho phần không cần thiết triệt tiêu. Ví dụ, với ổ quay `10.000 RPM`:

`1 vòng × (1 phút / 10.000 vòng) × (60 giây / 1 phút) × (1.000 ms / 1 giây) = 6 ms/vòng`

Tương tự, truyền `512 KiB` ở tốc độ `100 MiB/s` mất:

`512 KiB × (1 MiB / 1.024 KiB) × (1 giây / 100 MiB) × (1.000 ms / 1 giây) = 5 ms`

Các đơn vị vòng, phút, giây, KiB và MiB triệt tiêu theo cặp; đơn vị còn lại là thời gian. Trước khi cộng `T_seek + T_rotation + T_transfer`, hãy đổi cả ba về cùng đơn vị. Kiểm tra đơn vị giúp phát hiện phép tính thiếu hệ số `60`, `1.000` hoặc đổi nhầm `KiB` với `MiB`.

**Tự kiểm tra:** truyền `256 KiB` ở tốc độ `64 MiB/s` mất bao lâu? **Lời giải:** `256/1.024 MiB ÷ 64 MiB/s = 1/256 s ≈ 3,91 ms`. MiB triệt tiêu, còn giây; đổi sang mili giây bằng cách nhân `1.000`.

## Tính thử bằng hai ổ đĩa trong sách

Chương HDD của OSTEP đưa thông số hai ổ đời cũ để thấy cơ chế: Cheetah 15K.5 quay 15.000 RPM, seek trung bình 4 ms và transfer tối đa 125 MB/s; Barracuda quay 7.200 RPM, seek trung bình 9 ms và transfer tối đa 105 MB/s. Đây là số liệu minh họa lịch sử, không phải benchmark cho ổ hiện nay.

### Một lần đọc ngẫu nhiên 4 KiB

Với Cheetah, một vòng mất `60 / 15.000 = 4 ms`, nên thời gian quay trung bình là 2 ms. Phần transfer chỉ mất `4 KiB / 125 MB/s ≈ 0,033 ms`. Tổng thời gian xấp xỉ `4 + 2 + 0,033 = 6,03 ms`. Tốc độ hiệu dụng khoảng `4 KiB / 6,03 ms ≈ 0,68 MB/s` (khoảng `0,65 MiB/s`).

Với Barracuda, một vòng mất khoảng `8,33 ms`, nên quay trung bình khoảng `4,17 ms`; transfer 4 KiB mất khoảng `0,039 ms`. Tổng thời gian vào khoảng `9 + 4,17 + 0,039 = 13,21 ms`, tương đương khoảng `0,31 MB/s` hiệu dụng. Khi request nhỏ và ngẫu nhiên, seek cùng thời gian chờ quay lớn hơn nhiều phần truyền dữ liệu.

### Đọc tuần tự 100 MB

Nếu chỉ tính thời gian truyền ở tốc độ tối đa trong bảng, Cheetah cần `100 MB / 125 MB/s = 0,8 s`, còn Barracuda cần `100 MB / 105 MB/s ≈ 0,952 s`. Đây là phép ước lượng lý tưởng hóa: chưa tính vị trí bắt đầu, firmware, contention và đơn vị MB có được dùng theo hệ thập phân hay không. Với một vùng đọc lớn, vài mili giây định vị ban đầu nhỏ hơn nhiều so với gần một giây truyền dữ liệu; với request 4 KiB thì ngược lại.

**Lưu ý khi đọc sách:** một câu trong phần văn bản gắn 800 ms với Barracuda và 950 ms với Cheetah, nhưng bảng thông số và Figure 37.6 ghi Cheetah đạt 125 MB/s, Barracuda 105 MB/s. Tính `100 MB / tốc độ` cho thấy hai nhãn thời gian trong câu đó bị đảo: 800 ms thuộc Cheetah, khoảng 952 ms thuộc Barracuda. Dùng thông số và phép tính để kiểm tra câu chữ thay vì ghi nhớ nhãn bị đảo.

Vì seek và chờ quay có chi phí cố định lớn, một request nhỏ ngẫu nhiên có thể chậm hơn nhiều so với truyền tuần tự cùng lượng dữ liệu. Khi có thể, gom các block liền kề thành request lớn và truy cập tuần tự để chi phí seek/rotation được chia trên nhiều byte.

Scheduler I/O có thể sắp xếp request để giảm di chuyển đầu đọc, nhưng tối ưu fairness và latency vẫn quan trọng. Một hàng đợi quá dài làm thiết bị bận tốt nhưng khiến request cá nhân chờ lâu.

## SSD: không có đầu đọc cơ học nhưng vẫn có giới hạn

Flash SSD truy cập theo page và xóa theo erase block; controller quản lý ánh xạ, wear leveling, garbage collection và sửa lỗi. Đọc ngẫu nhiên thường tốt hơn HDD, nhưng latency vẫn khác giữa workload và trạng thái thiết bị. Ghi kéo dài có thể bị ảnh hưởng bởi garbage collection, cache và dung lượng trống.

### Theo dấu một lần ghi: vì sao SSD có thể ghi nhiều hơn dữ liệu ứng dụng?

Hệ điều hành gửi địa chỉ block logic (LBA), không chỉ định trực tiếp một ô NAND. Controller dùng **Flash Translation Layer (FTL)** để ánh xạ LBA sang vị trí vật lý. Trong mô hình NAND phổ biến, ta có thể ghi vào một page trống nhưng phải xóa cả erase block trước khi dùng lại các page trong block đó. Vì thế, ghi đè một LBA thường được xử lý như ghi dữ liệu mới vào page khác rồi cập nhật ánh xạ; page cũ trở thành dữ liệu không còn hợp lệ.

Xét một ví dụ cố ý nhỏ để nhìn thấy chi phí. Giả sử một erase block có bốn page, mỗi page chứa một đơn vị dữ liệu; để phép đếm dễ theo dõi, một lần ghi của host cũng đúng bằng một page NAND. Ban đầu block `X` chứa `A`, `B`, `C`, `D`. Ứng dụng ghi đè `B` bằng `B′`:

1. Controller ghi `B′` vào một page trống khác rồi đổi ánh xạ LBA của `B` sang page mới.
2. Page `B` cũ trong `X` không còn được ánh xạ tới; `A`, `C`, `D` vẫn còn sống.
3. Khi cần thêm chỗ trống, garbage collection chọn `X`, chép `A`, `C`, `D` sang các page khác, rồi mới xóa toàn bộ `X`.

Trong trace giản lược này, một page ghi từ host dẫn tới một lần ghi page mới cho `B′` và ba lần ghi để chuyển dữ liệu còn sống. Nếu chỉ đếm page được lập trình, đó là bốn page ghi trong NAND cho một page host ghi. Tỉ số dữ liệu được ghi bên trong NAND trên dữ liệu host yêu cầu được gọi là **write amplification**; trong ví dụ này nó bằng 4 theo giả định hai bên dùng cùng cỡ page. Đây không phải tỉ lệ cố định của SSD: số liệu thật phụ thuộc cách ánh xạ, lượng page còn sống, dung lượng dự phòng, workload và thuật toán của controller. Một phần NAND có thể được dành làm dung lượng dự phòng ngoài vùng LBA host nhìn thấy. Nhiều page trống cho controller thêm chỗ chọn nơi di chuyển dữ liệu và thu gom, đổi lại dung lượng không được trình bày cho host. Garbage collection cũng cần vùng trống để chuyển dữ liệu; khi vùng trống ít hoặc phải chuyển nhiều page, thiết bị có thể phát sinh thêm công việc và latency ghi tăng.

Filesystem có thể gửi **discard/TRIM** để báo rằng một dải LBA đã được giải phóng. Thông tin đó giúp controller biết dữ liệu cũ không cần giữ khi thu gom. Discard không có nghĩa page bị xóa ngay lúc lệnh chạy và cũng không tự bảo đảm xóa an toàn mọi bản sao vật lý. Lệnh `fstrim` chỉ gửi các vùng trống mà filesystem báo xuống tầng block; thiết bị hoặc tầng lưu trữ bên dưới có thể không hỗ trợ discard.

**Tự kiểm tra:** nếu cả `A`, `B`, `C`, `D` trong block nạn nhân vẫn còn được ánh xạ tới, controller phải làm gì trước khi xóa block, và riêng việc đó tạo thêm bao nhiêu page trống ròng? **Đáp án:** phải chuyển cả bốn page còn sống sang nơi khác rồi mới xóa block. Bốn page vừa xóa được bù bởi bốn page đã dùng để chuyển dữ liệu, nên thao tác này không tạo thêm page trống ròng trong mô hình; nó chỉ có ích nếu đi cùng các page đã không còn hợp lệ hoặc một lý do tái bố trí khác.

Không nên suy rằng SSD có latency bằng 0 hoặc mọi loại I/O đều như nhau. Queue depth, kích thước request, durability flush, thermal throttling và controller đều ảnh hưởng.

## IOPS, bandwidth và latency

- **Bandwidth:** lượng byte truyền trong một đơn vị thời gian.
- **IOPS:** số thao tác I/O mỗi giây.
- **Latency:** thời gian một request hoàn tất.

Request lớn tuần tự có thể tăng bandwidth nhưng IOPS thấp hơn; request nhỏ ngẫu nhiên có thể quan tâm IOPS/latency. Queue depth tăng đôi khi làm throughput tốt hơn nhưng tail latency xấu đi. Benchmark cần đúng kích thước block, tỷ lệ đọc/ghi, độ sâu queue và điều kiện cache.

## Cache và write durability

Page cache có thể trả dữ liệu nhanh mà chưa chạm thiết bị. Ghi thường được buffer rồi flush sau; nếu ứng dụng cần bảo đảm durability, nó phải dùng API đồng bộ phù hợp và filesystem/device phải thực hiện đúng hợp đồng. Lệnh ghi thành công không tự đồng nghĩa dữ liệu sống sót qua mất điện.

### Cache trên ổ đĩa khác page cache của hệ điều hành

Có ít nhất hai tầng cache cần phân biệt. **Page cache** nằm trong RAM và do hệ điều hành quản lý; nó lưu các trang của file để lần đọc sau có thể không cần gửi request xuống thiết bị. **Cache của thiết bị** nằm trong ổ đĩa hoặc controller SSD, bên dưới giao diện block; nó giữ dữ liệu thiết bị vừa đọc hoặc vừa nhận để xử lý request tiếp theo. Một lần đọc file có thể trúng page cache nên không chạm ổ, hoặc trượt page cache nhưng vẫn được phục vụ từ cache của thiết bị. Read-ahead của hệ điều hành và đọc trước của firmware là hai quyết định ở hai tầng khác nhau. Xem thêm [page cache, buffered I/O và direct I/O](../page-cache-buffered-direct-io/) để theo dõi tầng cache của hệ điều hành.

Trong mô hình HDD ở Chương 37, cache trên ổ còn được gọi là **track buffer**. Sau khi đọc một sector, ổ có thể đọc trước những sector còn lại trên cùng track. Nếu request kế tiếp cần sector vừa được nạp sẵn, ổ trả dữ liệu từ bộ nhớ nội bộ thay vì chờ sector quay tới đầu đọc lần nữa. Đây là cơ chế minh họa trong sách, không phải bảo đảm rằng mọi HDD hay SSD hiện đại sẽ đọc trước cả track; firmware thực tế có thể dùng cache và chính sách khác.

### Write-through và write-back thay đổi ý nghĩa của “ghi xong”

Trong mô hình đơn giản, **write-through** chỉ báo hoàn tất sau khi dữ liệu đã được ghi xuống môi trường lưu trữ không mất khi tắt nguồn. **Write-back** có thể báo hoàn tất ngay khi dữ liệu được chép vào cache của thiết bị, rồi ghi xuống môi trường lưu trữ sau. Nếu cache đó dễ mất khi mất điện, thông báo hoàn tất chỉ cho biết thiết bị đã nhận dữ liệu, chưa chứng minh dữ liệu đã bền. Cách này có thể giảm thời gian chờ, nhưng filesystem phải kiểm soát thứ tự và điểm bền vững của các lần ghi.

Xét filesystem tạo block dữ liệu `D`, rồi cập nhật metadata `P` để trỏ tới block đó. Ý định là nội dung mới của `D` phải bền trước khi `P` công bố nó:

1. Hệ điều hành gửi ghi `D`; thiết bị nhận dữ liệu vào cache volatile và báo hoàn tất.
2. Hệ điều hành gửi ghi `P`. Nếu không có ranh giới thứ tự/bền vững phù hợp, thiết bị có thể làm cho `P` bền trước `D`.
3. Mất điện làm cache volatile mất nội dung `D`. Sau khởi động, filesystem có thể thấy `P` trỏ tới block chưa có dữ liệu mới.

Đây là trace minh họa rủi ro, với giả định cache thiết bị volatile, không có bảo vệ nguồn và chưa có cơ chế ordering/durability thành công; nó không khẳng định mọi thiết bị sẽ đảo thứ tự ghi. Linux có các ranh giới ở block layer: `REQ_PREFLUSH` yêu cầu đẩy các ghi đã hoàn tất trước đó xuống lưu trữ không volatile trước khi ghi phụ thuộc bắt đầu; `REQ_FUA` chỉ báo ghi hoàn tất sau khi dữ liệu của request đã được commit xuống lưu trữ không volatile. Filesystem và thiết bị phải truyền, thực hiện đúng các yêu cầu đó; ứng dụng vẫn cần dùng API đồng bộ theo hợp đồng của filesystem. Một lệnh `write()` thành công riêng lẻ không thay thế các bước này.

**Tự kiểm tra:** thiết bị trả “ghi xong” cho `D` trong write-back. Có thể kết luận `D` đã sống sót qua mất điện không? **Không**, nếu xác nhận chỉ có nghĩa dữ liệu đã vào cache volatile. Cần phân biệt xác nhận I/O với điểm dữ liệu trở nên bền.

## Tóm tắt

- HDD chịu chi phí seek và rotational latency; I/O tuần tự giảm di chuyển.
- Có thể ước lượng HDD I/O bằng seek + rotational delay + transfer; random I/O thường bị chi phối bởi hai khoản đầu.
- Cùng một thiết bị có thể đạt hàng trăm lần chênh lệch giữa đọc nhỏ ngẫu nhiên và đọc lớn tuần tự; phải tính thời gian seek/quay trên từng request.
- Gộp block liền kề cải thiện hiệu quả; write-back cache có thể ảnh hưởng durability.
- SSD bỏ chuyển động cơ học nhưng NAND ghi theo page, xóa theo erase block; FTL có thể phải dời page còn sống, nên write amplification, dung lượng trống và discard ảnh hưởng độ trễ.
- IOPS, bandwidth và latency đo các khía cạnh khác nhau.
- Queue depth có thể tăng throughput nhưng kéo dài tail latency.
- Page cache của hệ điều hành và cache trên thiết bị ở hai tầng khác nhau; write-back cache volatile khiến xác nhận ghi có thể đến trước khi dữ liệu bền.

## Tự kiểm tra

**SSD làm I/O ngẫu nhiên nhanh vô hạn?** Không; vẫn có latency và giới hạn controller/flash.

**IOPS cao chứng minh mỗi request có độ trễ thấp?** Không; throughput và latency là thước đo khác nhau.

**Một ổ ghi 125 MB/s có nghĩa một request ngẫu nhiên 4 KiB cũng chạy gần 125 MB/s?** Không; ở ví dụ Cheetah, định vị mất khoảng 6 ms trong khi truyền 4 KiB chỉ mất khoảng 0,033 ms.

**`write()` thành công luôn bảo đảm dữ liệu qua mất điện?** Không nhất thiết; cần semantics đồng bộ/bền vững phù hợp.

## Đọc tiếp

Khi nhiều đĩa được ghép lại để cân bằng hiệu năng và chịu lỗi, ta có RAID.

## Nguồn đối chiếu

OSTEP, chương 37, *Hard Disk Drives*, PDF trang 423–436 (giao diện và atomic sector: trang in 1, PDF trang 423; phần cache thiết bị: trang in 5, PDF trang 427); bài tập chương 37, PDF trang 438–439. Mô hình, mặc định và cách tính từng request được đối chiếu với [README chính thức của simulator `file-disks`](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/README.md) và [mã `disk.py`](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/disk.py). Cơ chế flush/FUA của Linux được đối chiếu với tài liệu kernel về [explicit volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html). Mô hình SSD được đối chiếu với tài liệu kỹ thuật Micron về [SSD client và enterprise](https://assets.micron.com/adobe/assets/urn:aaid:aem:85722ead-fadb-402f-b30b-4bcaf736ad10/original/as/client-vs-enterprise-performance-use-cases-tech-brief.pdf) và giải thích của NVM Express về [FTL, write amplification, over-provisioning](https://nvmexpress.org/new-nvmetm-specification-defines-zoned-namespaces-zns-as-go-to-industry-technology/). Discard trên Linux được đối chiếu với [`fstrim(8)`](https://man7.org/linux/man-pages/man8/fstrim.8.html) và [`blkdiscard(8)`](https://man7.org/linux/man-pages/man8/blkdiscard.8.html). Atomic write và durability được đối chiếu với [tài liệu kernel ext4](https://docs.kernel.org/filesystems/ext4/atomic_writes.html) cùng [`pwritev2(2)`](https://man7.org/linux/man-pages/man2/pwritev2.2.html), [`statx(2)`](https://man7.org/linux/man-pages/man2/statx.2.html), và [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html). Ánh xạ phần cứng, kích thước page, cách garbage collection và discard thay đổi theo thiết bị; trace bốn page chỉ để minh họa, không phải benchmark sản phẩm. Các phép tính HDD là ví dụ của simulator, không phải benchmark đĩa hiện đại.
