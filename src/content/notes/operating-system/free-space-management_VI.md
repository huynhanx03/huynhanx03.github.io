---
title: "Free-space management: fit, split và coalesce"
category: "Operating System"
tags: ["memory", "allocator", "fragmentation", "free list"]
description: "So sánh first fit, best fit, splitting, coalescing và cách alignment ảnh hưởng allocator."
updated: 2026-10-29
translationKey: "operating-system/free-space-management"
---

Allocator phải tìm vùng trống đủ lớn cho yêu cầu, ghi nhận vùng đã cấp và tái sử dụng khi caller giải phóng. Bài toán xuất hiện ở cả thư viện `malloc` quản lý heap của process lẫn hệ điều hành quản lý các vùng vật lý khi dùng segmentation. Nếu vùng được chia sẵn thành block cùng kích thước, cấp một block khá đơn giản: lấy một phần tử khỏi danh sách. Khó hơn là khi mỗi yêu cầu có kích thước khác nhau và cần một vùng liên tục.

Giả sử còn tổng cộng 20 byte nhưng nằm trong hai khoảng trống, mỗi khoảng 10 byte. Yêu cầu 15 byte vẫn thất bại: allocator cần một khoảng đơn lẻ đủ lớn, không thể cộng dung lượng của hai lỗ rời nhau. Đó là **external fragmentation**. Allocator cũng có thể lãng phí bên trong một block nếu cấp block lớn hơn yêu cầu; phần chênh lệch này là **internal fragmentation**.

Các ví dụ của chương giả định heap là một vùng byte liên tục và block đã trả cho caller không thể bị di chuyển cho đến khi caller gọi `free`. Một chương trình C có thể giữ cùng một địa chỉ trong nhiều biến, stack hoặc register; allocator không thể an toàn tìm và sửa mọi bản sao con trỏ đó. Vì thế, compacting các block đang dùng thường không phải lựa chọn của user-space allocator. Hệ điều hành có thể di chuyển segment khi kiểm soát việc dừng process và cập nhật mapping; đó là bối cảnh khác.

## First fit và best fit

First fit tìm từ đầu danh sách tới block đầu tiên đủ lớn; đơn giản nhưng có thể để lại nhiều mảnh nhỏ gần đầu. Best fit tìm block nhỏ nhất vẫn đủ; nó cố giảm phần dư cho một allocation nhưng cần tìm sâu và có thể tạo mảnh rất nhỏ khó dùng.

Worst fit lấy block trống lớn nhất rồi giữ phần dư lớn; dù nghe có vẻ tránh mảnh vụn, cách này thường vừa tốn công quét toàn danh sách vừa cho kết quả phân mảnh kém. Next fit tiếp tục tìm từ vị trí lần trước để tránh dồn các mảnh nhỏ ở đầu danh sách. Với first fit, giữ free list theo địa chỉ có thể giúp tìm neighbor để coalesce dễ hơn.

### Theo dấu một lần cấp phát

Giả sử free list đang có ba block theo thứ tự `[10, 30, 20]` và caller yêu cầu 15 byte. Bỏ qua header để chỉ nhìn policy:

| Policy | Block được chọn | Free list sau khi lấy 15 byte | Tìm kiếm |
| --- | ---: | --- | --- |
| First fit | 30 | `[10, 15, 20]` | Dừng ở block thứ hai |
| Best fit | 20 | `[10, 30, 5]` | Xem hết danh sách để biết block nhỏ nhất vẫn đủ |
| Worst fit | 30 | `[10, 15, 20]` | Xem hết danh sách để biết block lớn nhất |

Best fit để lại mảnh 5 byte, có thể không dùng được cho yêu cầu sau. First fit tìm nhanh hơn trong trace này, nhưng nếu luôn quét từ đầu, các block nhỏ có thể tích tụ ở đầu list. Đây là một ví dụ cụ thể, không phải bằng chứng policy nào thắng trên mọi chuỗi cấp phát/giải phóng. Thứ tự list, coalescing, header và phân phối kích thước đều làm kết quả thay đổi.

Segregated lists dành các danh sách riêng cho kích thước thường gặp. Slab allocator là biến thể dùng nhiều trong kernel: cache các kiểu object thường dùng (như inode hoặc lock), lấy slab từ allocator tổng quát khi cần và trả slab về khi các object bên trong không còn dùng. Một số slab allocator giữ object đã giải phóng ở trạng thái khởi tạo để tránh lặp lại chi phí khởi tạo/hủy.

Buddy allocator bắt đầu từ vùng có kích thước lũy thừa hai, chia đôi đệ quy tới block nhỏ nhất vẫn chứa được yêu cầu. Khi free, nó kiểm tra block buddy cùng kích thước; nếu cả hai đều trống thì gộp, rồi tiếp tục kiểm tra ở cấp lớn hơn. Quan hệ địa chỉ có cấu trúc này làm coalescing nhanh và dễ xác định, nhưng cấp phát theo bậc hai có thể lãng phí phần bên trong block (internal fragmentation).

Ví dụ, vùng 64 KiB được chia thành 32, 16 rồi 8 KiB để chứa yêu cầu 7 KiB. Caller nhận block 8 KiB, nên 1 KiB chưa dùng nằm bên trong block đã cấp. Khi block được trả lại, allocator chỉ gộp nó với buddy cùng cỡ nếu buddy đó cũng đang trống; việc gộp có thể tiếp tục từ 8 lên 16, rồi 32 và 64 KiB. Hai buddy có địa chỉ liên hệ theo một bit tương ứng với tầng chia, nên allocator tìm cặp để gộp có cấu trúc hơn so với dò mọi block tự do.

Không có heuristic tốt nhất cho mọi phân phối kích thước/vòng đời. Quét linked list có thể chậm khi danh sách lớn; allocator nâng cao dùng cây cân bằng hoặc cấu trúc khác và đánh đổi độ phức tạp để tăng tốc hoặc mở rộng tốt trên workload đa luồng.

## Split và coalesce

Nếu block trống lớn hơn yêu cầu, allocator có thể split thành block cấp phát và block dư. Khi block được free, coalescing gộp các free neighbor để tạo vùng lớn. Coalescing tức thời đơn giản cho allocation kế tiếp, nhưng metadata/layout có chi phí.

Ví dụ heap 30 byte có trạng thái `free 10 | used 10 | free 10`. Nếu cấp 1 byte từ vùng cuối, allocator có thể trả địa chỉ 20 và đổi phần trống đó thành `free 9` bắt đầu ở địa chỉ 21. Nếu vùng giữa sau đó được giải phóng, free list có thể chứa ba node 10 byte dù cả heap đã trống. Coalescing nhận ra ba vùng kề nhau theo địa chỉ và gộp lại thành một vùng 30 byte; chỉ liên kết các node mà không gộp không làm vùng nhớ liền lại.

API `free(ptr)` không nhận kích thước, nên allocator phải suy ra kích thước từ metadata gắn với block. Một cách phổ biến là đặt header ngay trước vùng trả về cho chương trình. Header có thể giữ kích thước và giá trị kiểm tra; khi `free` nhận con trỏ, allocator lùi lại tới header, kiểm tra metadata rồi đưa toàn bộ block — gồm cả header — trở lại vùng trống. Vì vậy yêu cầu `N` byte thường cần một block lớn hơn `N`.

Free list không nhất thiết nằm trong một vùng metadata riêng. Khi block đã trống, chính phần bộ nhớ trống có thể chứa các liên kết `next` và kích thước của node. Nhờ vậy allocator không cần gọi lại `malloc` để cấp phát node cho danh sách đang quản lý heap. Khi block được cấp phát, allocator tách phần cần dùng (kể cả header) khỏi free chunk; khi `free`, nó nối block lại vào danh sách. Nếu chỉ nối mà không nhập các vùng địa chỉ kề nhau, heap có thể trông như còn nhiều mảnh nhỏ dù tổng dung lượng trống đủ lớn. Coalescing khôi phục các vùng liền kề thành extent lớn hơn.

Trong các allocator thực tế, boundary tag hoặc metadata tương đương giúp xác định neighbor; cách bố trí cụ thể thay đổi theo allocator. Metadata hỏng do ghi tràn có thể làm allocator lỗi hoặc tạo lỗ hổng an toàn bộ nhớ.

Trên Linux với glibc, request `malloc(100)` không có một overhead cố định như “header 8 byte”. Allocator làm tròn kích thước theo alignment và quản lý chunk bằng metadata riêng; nhiều request nhỏ có thể được phục vụ từ arena rồi tái sử dụng sau `free`, còn chunk lớn có thể được cấp bằng `mmap`. Nếu không ép bằng tunable, ngưỡng `mmap` có thể được điều chỉnh theo mẫu cấp phát. Vì vậy số byte ứng dụng yêu cầu không cho biết trực tiếp số byte được giữ trong allocator hay lượng RAM resident. Xem [tài liệu glibc về memory allocation tunables](https://sourceware.org/glibc/manual/latest/html_node/Memory-Allocation-Tunables.html).

## Khi heap cần lớn thêm

Khi pool hiện có không đủ, allocator xin thêm không gian địa chỉ ảo từ hệ điều hành rồi chia vùng đó thành các block. Trên Linux, `malloc` có thể dùng các vùng anonymous `mmap`; với block nhỏ, allocator thường phục vụ nhiều yêu cầu từ những arena đã giữ sẵn. Page vật lý có thể chỉ được cấp khi chương trình thật sự chạm vào page, nên địa chỉ trả về và RAM đang resident là hai khái niệm khác nhau. Gọi `free` cũng có thể chỉ trả block về allocator để tái sử dụng, chứ chưa thu hồi ngay mapping.

## Alignment và size class

Một số kiểu dữ liệu cần alignment để CPU truy cập đúng/hiệu quả; allocator làm tròn size/alignment và lưu metadata. Size class giúp tìm nhanh nhưng phần dư trong block là internal fragmentation. Các block được phân phối trong arena/page, nên giải phóng object nhỏ không đồng nghĩa trả page cho kernel.

## Đánh giá allocator

Đo allocation rate, latency percentile, fragmentation, memory resident và số object sống trên workload. Một microbenchmark lặp cùng size có thể chỉ đo fast path; workload thật có size/lifetime đa dạng hơn.

### Bài thực hành: quan sát free list

Giữ cùng một chuỗi cấp phát/giải phóng rồi đổi first fit, best fit và worst fit. Ghi lại block được chọn, phần dư sau split và số lần phải quét danh sách; sau đó đổi thứ tự free list giữa theo địa chỉ và theo kích thước. Tiếp theo chạy chuỗi dài hơn với coalescing bật/tắt, đồng thời tăng tỷ lệ block đang được giữ. Quan sát vì sao cùng tổng dung lượng trống nhưng một yêu cầu lớn vẫn thất bại khi vùng trống bị phân mảnh. Kết quả phụ thuộc trace và cách sắp danh sách, nên một lần chạy không chứng minh policy nào tốt nhất nói chung.

## Giải bài tập OSTEP: đọc free list qua từng yêu cầu

Các câu dưới đây dùng `malloc.py` trong bài tập OSTEP Chương 17. Cần phân biệt **kích thước vùng trống** với địa chỉ con trỏ trả cho caller: mô phỏng lưu kích thước allocation trong `sizemap`, còn `-H` cộng header vào phần bị lấy khỏi heap. Khi không bật `-C`, `free` chỉ thêm block vào danh sách; nó không tự nhập hai block kề nhau.

### 1. Tái tạo trace mặc định với BEST fit

Lệnh của sách là:

```sh
python3 malloc.py -n 10 -H 0 -p BEST -s 0 -c
```

Các cờ còn lại giữ mặc định: heap 100 byte từ địa chỉ 1000, không căn chỉnh, free list xếp tăng theo địa chỉ, xác suất allocation 50%, range yêu cầu tối đa 10 byte và không coalesce. Seed 0 tạo trace gồm mười thao tác hợp lệ dưới đây. Danh sách ghi theo dạng `[địa chỉ:kích thước]` sau mỗi thao tác:

| Thao tác | Kết quả | Free list sau thao tác |
| --- | --- | --- |
| `Alloc(3)` | con trỏ `1000` | `[1003:97]` |
| `Free(ptr[0])` | thành công (`0`) | `[1000:3], [1003:97]` |
| `Alloc(5)` | con trỏ `1003` | `[1000:3], [1008:92]` |
| `Free(ptr[1])` | thành công (`0`) | `[1000:3], [1003:5], [1008:92]` |
| `Alloc(8)` | con trỏ `1008` | `[1000:3], [1003:5], [1016:84]` |
| `Free(ptr[2])` | thành công (`0`) | `[1000:3], [1003:5], [1008:8], [1016:84]` |
| `Alloc(8)` | con trỏ `1008` | `[1000:3], [1003:5], [1016:84]` |
| `Free(ptr[3])` | thành công (`0`) | `[1000:3], [1003:5], [1008:8], [1016:84]` |
| `Alloc(2)` | con trỏ `1000` | `[1002:1], [1003:5], [1008:8], [1016:84]` |
| `Alloc(7)` | con trỏ `1008` | `[1002:1], [1003:5], [1015:1], [1016:84]` |

Allocator chia block khi cần và giữ phần dư trong free list. Vì không có coalescing, các free nhỏ cạnh nhau vẫn là node tách biệt; ví dụ `[1002:1]` và `[1003:5]` chiếm hai khoảng địa chỉ liền nhau nhưng vẫn chưa được nhập. Khi dự đoán trace, ở mỗi bước hãy cập nhật cả block caller đang giữ lẫn list còn trống. Simulator không tính lần chọn free khi chưa có pointer sống là một thao tác trong `-n`; vòng sinh sẽ thử lại tới khi tạo được thao tác hợp lệ.

### 2–3. So BEST, WORST và FIRST trên cùng trạng thái

Tạo trạng thái `[1000:20], [1050:15], [1085:15]`, rồi xin 12 byte. BEST chọn một block 15 byte, để lại 3 byte; WORST chọn block 20 byte, để lại 8 byte; FIRST với `ADDRSORT` cũng chọn block đầu tiên 20 byte. Nếu hòa giữa hai block 15 byte, BEST chọn block gặp trước trong list. Đây là một trace cụ thể, không chứng minh BEST luôn ít phân mảnh nhất.

Trong mã simulator, FIRST dừng ngay khi thấy block vừa, nên số node đã xem có thể ít hơn. BEST và WORST phải quét hết free list để biết block đủ nào nhỏ nhất/lớn nhất; đổi thứ tự list không giảm số lần quét của hai policy này trong mã đó. Ở allocator thật, cấu trúc dữ liệu và tối ưu có thể khác.

### 4. Thứ tự free list làm thay đổi điều gì?

Sau khi free các block trên, `ADDRSORT` cho list `[1000:20], [1050:15], [1085:15]`; `SIZESORT+` đưa hai block 15 byte lên trước; `SIZESORT-` đặt block 20 byte trước. Với FIRST, phần tử đầu tiên đủ lớn quyết định cả vị trí cấp phát và phần dư. BEST/WORST vẫn quét hết list, nhưng thứ tự quyết định block nào thắng khi có nhiều block cùng kích thước phù hợp. Trong mã này, hai policy đó vẫn tính số phần tử đã quét tới hết list.

Ví dụ thao tác chính xác để quan sát ba policy:

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -l ADDRSORT -p FIRST -A +20,+30,+15,+20,-0,-2,+12 -c
```

Thay `FIRST` lần lượt bằng `BEST` và `WORST`; ngay trước `Alloc(12)`, ba lỗ là `20,15,15`. FIRST/WORST lấy lỗ 20 ở địa chỉ 1000; BEST lấy lỗ 15 đầu tiên ở địa chỉ 1050 và để lại lỗ 3 byte.

### 5. Coalescing, yêu cầu lớn và kích thước danh sách

Coalescing chỉ gộp các vùng vật lý kề nhau. Để thấy khác biệt, cấp mười block 10 byte trong heap 100 byte, free ba block đầu rồi xin 25 byte:

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -l ADDRSORT -p BEST -A +10,+10,+10,+10,+10,+10,+10,+10,+10,+10,-0,-1,-2,+25 -c
```

Không có `-C`, free list trước yêu cầu cuối là ba node `[1000:10], [1010:10], [1020:10]`; tổng cộng có 30 byte nhưng không node nào chứa được 25 byte nên allocation thất bại. Thêm `-C`, ba node liền nhau nhập thành `[1000:30]`; allocation 25 byte thành công và còn `[1025:5]`.

Với chuỗi ngẫu nhiên dài như `-n 1000`, kết quả chính xác phụ thuộc seed, tỷ lệ allocate/free và kích thước yêu cầu. Không coalesce thường làm nhiều lỗ nhỏ và node list tồn tại lâu hơn; coalesce có thể giữ các vùng kề nhau thành block lớn, giúp yêu cầu lớn dù tổng byte trống không đổi. Số node không giảm đơn điệu vì split tạo node mới và free thêm node. Trong simulator này, `-C` duyệt các node theo thứ tự hiện tại và chỉ nhập khi node kế tiếp bắt đầu đúng tại cuối node trước; do đó `ADDRSORT` rất quan trọng. Các thứ tự theo size không đảm bảo gộp mọi neighbor vật lý trong implementation giáo khoa này. Đây là giới hạn của simulator, không phải yêu cầu chung cho mọi allocator.

### 6. Tăng hoặc giảm phần trăm allocation

`-P` là xác suất một thao tác sinh ra là allocation. Khi vượt 50%, heap có xu hướng tích lũy thêm allocation đang sống; gần 100%, frees hiếm nên dung lượng trống dần cạn và allocation thất bại tăng. Ở đúng 100%, không có free để thu hồi block. Khi giảm gần 0%, trace có nhiều frees hơn và lượng đang giữ thường thấp hơn, nhưng vẫn phụ thuộc ngẫu nhiên và kích thước mỗi yêu cầu. Simulator yêu cầu `-P` lớn hơn 0; không dùng đúng `-P 0`. Nếu chưa có allocation nào sống mà bộ sinh chọn free, nó thử lại và chưa tăng số thao tác đã hoàn tất.

### 7. Tạo phân mảnh cao bằng yêu cầu tường minh

Cấp mười block 10 byte rồi free xen kẽ các block chỉ số chẵn. Free list còn năm lỗ 10 byte xen giữa các block đang dùng: tổng trống 50 byte, nhưng yêu cầu 11 byte vẫn thất bại. Cờ `-A` làm trace này lặp lại được; bật `-C` cũng không thể gộp các lỗ bị block đang dùng ngăn cách.

```sh
python3 malloc.py -S 100 -b 1000 -H 0 -a 1 -p BEST -l ADDRSORT -C -A +10,+10,+10,+10,+10,+10,+10,+10,+10,+10,-0,-2,-4,-6,-8,+11 -c
```

Đổi `BEST` sang `FIRST` hoặc `WORST`, rồi đổi `ADDRSORT` sang `SIZESORT+`/`SIZESORT-` để xem node nào được chọn và thứ tự nào quyết định tie. Vì cả năm lỗ đều chỉ có 10 byte, ba fit policy đều từ chối yêu cầu 11 byte; đổi policy không thể tạo ra một vùng liên tục lớn hơn. Khi chỉ quan sát `malloc.py`, nhớ rằng coalescing với list không xếp theo địa chỉ bị giới hạn bởi cách simulator duyệt list.

## Tóm tắt

- Fit policy quyết định block trống nào được chọn.
- Split tận dụng block lớn; coalesce gộp neighbor trống.
- Size class/alignment đánh đổi tốc độ với internal fragmentation.
- Free object có thể chưa trả page về kernel.
- Benchmark cần phản ánh kích thước và lifetime thật.
- So sánh allocator bằng cùng trace, nhưng đổi fit policy, thứ tự danh sách và coalescing.

## Tự kiểm tra

**Best fit luôn giảm tổng fragmentation?** Không; mảnh nhỏ vẫn có thể tích lũy và scan tốn chi phí.

**Coalesce gộp mọi block trống trên heap?** Chỉ những vùng liên tiếp và compatible theo allocator.

**Free object nhỏ làm RSS giảm ngay?** Không nhất thiết.

## Đọc tiếp

Ở cấp kernel, page table cũng cần quản lý dung lượng hiệu quả cho địa chỉ thưa.

## Nguồn đối chiếu

Nguồn nền tảng: OSTEP, chương 17, về free-list, fragmentation và cấp phát vùng nhớ. Lời giải bài tập đối chiếu [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-freespace/README.md) và [mã simulator](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-freespace/malloc.py); các trace được tái tạo theo seed và logic mã nguồn, không phải output từ lần chạy simulator trong lượt rà này. Xem thêm [`malloc(3)`](https://man7.org/linux/man-pages/man3/malloc.3.html) và [`mmap(2)`](https://man7.org/linux/man-pages/man2/mmap.2.html) để nối mô hình allocator với giao diện Linux.
