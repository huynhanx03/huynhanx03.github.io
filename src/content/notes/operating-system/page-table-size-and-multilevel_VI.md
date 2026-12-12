---
title: "Kích thước page table và ánh xạ địa chỉ thưa"
category: "Operating System"
tags: ["memory", "page table", "paging", "address space"]
description: "Tính chi phí page table phẳng, lần page walk và hiểu multi-level table trong không gian thưa."
updated: 2026-10-29
translationKey: "operating-system/page-table-size-and-multilevel"
---

Page table phẳng có một entry cho mọi virtual page trong không gian được hỗ trợ. Với địa chỉ 32-bit và page 4 KiB, có `2^32 / 2^12 = 2^20` page. Nếu mỗi PTE 4 byte, một bảng liên tục cần 4 MiB cho mỗi process, kể cả phần lớn address space chưa dùng.

Theo cùng giả định, 100 process cần khoảng 400 MiB chỉ để chứa các bảng này. Đây là phép tính cho mô hình bảng tuyến tính đầy đủ của sách, không phải dự đoán mức dùng RAM của Linux hay mọi hệ điều hành hiện nay.

Con số trên là minh họa giả định, không mô tả mọi CPU/OS. Với địa chỉ 64-bit, không gian khả dụng lớn hơn nhiều và cấu trúc phẳng sẽ càng lãng phí.

## Multi-level page table

Chia chỉ số virtual page thành các trường theo cấp. Trong ví dụ hai cấp, page directory entry (PDE) cho biết bảng con tương ứng có tồn tại và nằm ở frame nào; các entry trong bảng con (PTE) mới cho biết page ảo ánh xạ tới frame nào và với quyền gì. Nếu PDE không hợp lệ thì không có bảng con cần tra. Nếu PDE hợp lệ, phần index còn lại chọn PTE. Bit valid ở PDE vì thế nói rằng có ít nhất một PTE hợp lệ trong vùng bảng con; nó không thay cho bit valid của từng PTE.

Bảng con thường được chia sao cho mỗi mảnh vừa một page vật lý. Ví dụ minh họa: địa chỉ 14-bit có page 64 byte nên offset chiếm 6 bit, còn VPN 8 bit. Nếu mỗi PTE 4 byte, page table tuyến tính có 256 entry (1 KiB), tức 16 page table pages. Chia VPN thành 4 bit directory index và 4 bit table index cho phép directory trỏ tới từng page bảng con; nếu chỉ code, heap và stack ở hai đầu đang dùng, hệ thống chỉ cần giữ những mảnh bảng chứa mapping đó cùng directory, thay vì đủ 16 trang liên tiếp.

Chia bảng thành các page riêng còn giúp kernel cấp phát từng mảnh ở frame vật lý khác nhau. Một bảng tuyến tính 4 MiB phải có một vùng vật lý liên tục trong mô hình đơn giản của sách; khi RAM bị chia nhỏ, tìm vùng lớn như vậy khó hơn tìm từng page rời. Đổi lại, mỗi cấp bổ sung thêm metadata và đường tra cứu phức tạp hơn.

### Đọc bảng trang phẳng trong ví dụ 16 KiB

Hình 20.1–20.2 dùng một mô hình khác: không gian ảo 16 KiB, page 1 KiB, nên có 16 VPN. Chỉ bốn entry hợp lệ:

| Vùng | VPN → PFN | Quyền trong hình | Trạng thái trong hình |
| --- | --- | --- | --- |
| Code | `0 → 10` | `r-x` | valid=1, present=1, dirty=0 |
| Heap | `4 → 23` | `rw-` | valid=1, present=1, dirty=1 |
| Stack | `14 → 28`; `15 → 4` | `rw-` | valid=1, present=1, dirty=1 |

Mười hai entry còn lại có valid=0. Bảng tuyến tính vẫn dành chỗ cho cả 16 VPN dù chỉ bốn page có mapping; đó là phần trống mà cấu trúc nhiều cấp có thể tránh cấp phát. Các cột `present` và `dirty` ở đây ghi lại đúng trạng thái minh họa của sách, không phải cam kết mọi kiến trúc có cùng định dạng hay quy tắc cập nhật bit.

Không gian sparse tiết kiệm nhiều metadata và bảng con có thể đặt ở các frame bất kỳ, nhưng page walk phức tạp hơn. TLB hit vẫn trả mapping trực tiếp; khi miss, bảng hai cấp cần đọc PDE rồi PTE, nhiều hơn một lần đọc so với bảng tuyến tính. Càng nhiều cấp càng tiết kiệm được vùng bảng không dùng nhưng tăng công tra cứu khi miss. Đây là đánh đổi thời gian–không gian.

Hình 20.6 tóm tắt đường đi: TLB hit thì kiểm tra quyền và ghép PFN với offset; TLB miss thì đọc PDE, rồi PTE; entry không hợp lệ gây fault, quyền không đủ gây protection fault; mapping hợp lệ được nạp vào TLB và lệnh gây miss được chạy lại. Với bảng hai cấp trong mô hình không cache, đường miss cần hai lần đọc metadata trước khi truy cập dữ liệu. Hardware page walker và page-walk cache giảm chi phí trên kiến trúc hỗ trợ.

## Lần một địa chỉ qua đủ hai cấp

Tiếp tục mô hình 14-bit, page 64 byte, cả PDE/PTE đều 4 byte. Mỗi bảng con chứa `64/4=16` entry, cần 4 bit index; directory cũng có 16 entry và vừa một page. Địa chỉ tách thành `directory[4 bit] | table[4 bit] | offset[6 bit]`. Giả sử bảng/target đều trong RAM, TLB miss, thao tác là đọc một byte, các quyền liên quan cho phép đọc, và không có huge page.

Ta lần theo đúng ví dụ trong Hình 20.5 của sách. Hình cho biết PDE 0 trỏ tới page-table frame 100, PDE 15 trỏ tới frame 101; PTE 14 ở frame 101 ánh xạ sang data frame 55. Sách không gán frame cho page directory, nên để tính địa chỉ byte của PDE, ta giả sử directory đặt ở frame 10 (base 640). Địa chỉ ảo `0x3F80` là 16256; VPN là `16256 // 64 = 254 = 1111 1110₂`, offset bằng 0. Bốn bit đầu chọn PDE 15, bốn bit sau chọn PTE 14:

| Bước | Phép tính | Ý nghĩa |
| --- | --- | --- |
| Đọc PDE | `640 + 15 × 4 = 700` | PDE 15 hợp lệ và trỏ tới page-table PFN 101 |
| Đọc PTE | `101 × 64 + 14 × 4 = 6520` | PTE 14 trong page table chứa ở frame 101 |
| Giải mã PTE | PFN 55 → data base `55 × 64 = 3520` | Page 254 ánh xạ tới physical frame 55 |
| Đọc byte | `3520 + 0 = 3520 = 0x0DC0` | Offset 0 được giữ nguyên |

Nếu PDE 15 invalid, dừng trước khi đọc địa chỉ 6520. Nếu PDE hợp lệ nhưng PTE 14 invalid, vẫn không được đọc địa chỉ dữ liệu 3520: một bảng con tồn tại không có nghĩa mọi page nó mô tả đều hợp lệ. Với TLB hit hợp lệ cho VPN 254, phép dịch có thể lấy PFN 55 trực tiếp sau khi kiểm tra quyền, bỏ qua hai lần đọc metadata. Đếm hai metadata read ở đây là mô hình không cache; không khẳng định có hai lần truy cập DRAM trên máy thật.

## Tính bộ nhớ phải cấp, không chỉ đếm PTE dùng được

Hình 20.4–20.5 dùng mô hình 16 KiB với page 64 byte, tức 256 VPN; sáu page đang dùng là VPN 0, 1, 4, 5, 254, 255. Bốn page đầu cùng thuộc directory index 0, hai page cuối thuộc index 15, nên cần 2 bảng con và 1 directory: `3 × 64 = 192 byte` metadata. Bảng tuyến tính cần `256 × 4 = 1024 byte`. Đừng tính `6 × 4=24 byte`: khi một bảng con đã được cấp, cả page 64 byte của nó chiếm RAM dù nhiều entry invalid. Sáu data page còn tốn `6 × 64=384 byte`, là khoản riêng với metadata 192 byte.

**Thay cách đặt cùng 6 page:** VPN 0, 16, 32, 48, 64, 80 rơi vào 6 directory index khác nhau, nên cần 6 bảng con + 1 directory = 448 byte. Không gian vẫn sparse nhưng metadata tăng dù số data page không đổi. Nếu toàn bộ 256 VPN đều dùng, cần 16 bảng con + 1 directory = 1088 byte, còn lớn hơn bảng tuyến tính 1024 byte. Multi-level tiết kiệm nhờ các nhánh trống có thể bỏ, không phải mọi trường hợp đều ít RAM hơn.

### Khi directory cũng không vừa một page

Với địa chỉ 30-bit, page 512 byte và entry 4 byte, offset 9 bit, VPN 21 bit. Một page bảng chứa 128 entry, nên mỗi cấp index 7 bit. Nếu chỉ dùng hai cấp, 7 bit cuối VPN chọn PTE nhưng directory còn 14 bit index, tức `2^14 × 4=65536 byte`, không vừa page 512 byte. Chia thành ba cấp cho `7 | 7 | 7 | 9` bit: root, directory con, bảng PTE và offset. Bài toán là phân hoạch các bit VPN theo sức chứa mỗi page bảng; không thể lấy độ rộng địa chỉ rồi đoán mọi hệ đều dùng hai cấp.

**Tự kiểm tra:** Đổi entry từ 4 thành 8 byte, giữ page 512 byte và địa chỉ 30-bit. Một page chứa 64 entry, mỗi index tối đa 6 bit. VPN vẫn 21 bit, nên cần 4 cấp nếu bắt mọi bảng nằm trong một page: `3 | 6 | 6 | 6 | 9` là một cách chia. Root dùng 8 entry nhưng vẫn có thể được cấp trọn một page. Ví dụ là cấu trúc tự thiết kế, không phải định dạng của ISA cụ thể.

## Page lớn: bảng nhỏ hơn nhưng phân mảnh bên trong tăng

Giữ địa chỉ 32-bit và PTE 4 byte như ví dụ đầu bài. Với page 4 KiB, VPN có 20 bit nên bảng tuyến tính có `2^20 × 4 = 4 MiB`. Nếu page tăng lên 16 KiB, VPN còn 18 bit: bảng có `2^18` entry và tốn `2^18 × 4 = 1 MiB`. Page lớn gấp bốn làm số entry và dung lượng bảng giảm bốn lần. Trong mô hình này, 100 process giảm từ 400 MiB xuống 100 MiB cho page table.

Phần tiết kiệm đó có giá. Page là đơn vị cấp phát và bảo vệ; nếu process chỉ dùng 1 KiB trong một page 16 KiB đã được cấp, 15 KiB còn lại không thể cấp cho một mapping độc lập. Đó là **internal fragmentation**: phần trống nằm bên trong đơn vị đã cấp. Vì vậy tăng kích thước page không tự động làm tổng lượng RAM cần dùng giảm.

Hệ thống có thể hỗ trợ nhiều kích thước cùng lúc để chỉ dùng page lớn cho vùng phù hợp. Mục tiêu nổi bật của multiple page sizes là tăng vùng nhớ mà một TLB entry bao phủ, nhờ đó giảm TLB miss; tiết kiệm page-table metadata là một lợi ích khác. Nhưng nhiều kích thước làm quản lý bộ nhớ ảo phức tạp hơn. Trong mô hình có mapping lớn ở cấp trên của page table, một entry có thể ánh xạ vùng lớn; hãy phân biệt điều đó với việc kernel chỉ gom nhiều page cơ sở thành một allocation lớn.

Linux hiện có Transparent Huge Pages (THP) với cơ chế tự động promotion/demotion. Multi-size THP có thể cấp nhóm lớn hơn page cơ sở nhưng vẫn dùng các PTE riêng; nó có thể giảm số page fault mà không đồng nghĩa toàn vùng được biểu diễn bằng một TLB entry. Chính sách còn phụ thuộc cấu hình kernel, tiến trình và vùng nhớ; không nên giả định mọi mapping đều nhận page lớn ([Linux: Transparent Hugepage Support](https://docs.kernel.org/admin-guide/mm/transhuge.html), đối chiếu ngày 2026-10-29).

## Kernel mapping và chia sẻ bảng

Kernel có thể dùng một số mapping chung ở nhiều address space để chuyển vào kernel hiệu quả, với quyền bảo vệ phù hợp. Các page table của process khác nhau có thể cùng trỏ tới frame chứa thư viện hoặc shared memory; chia sẻ frame dữ liệu không đòi hỏi chia sẻ mọi page-table page. COW/fork có thể chia sẻ page ban đầu rồi copy khi ghi.

Ví dụ, khi process gọi `write(fd, p, n)`, kernel phải đọc dữ liệu từ địa chỉ ảo `p` do process cung cấp. Trong thiết kế giữ user mapping hiện hành khi vào kernel, địa chỉ này vẫn có ý nghĩa trong cùng address space; kernel truy cập nó ở privilege cao hơn. Điều đó không làm `p` đáng tin: kernel vẫn phải kiểm tra và sao chép dữ liệu an toàn vì pointer có thể sai, vùng không đọc được hoặc thay đổi trong lúc xử lý. Quyền user/kernel ngăn chương trình user tự đọc hay sửa trang kernel. Đây là một cách tổ chức, không phải bố cục bắt buộc của mọi hệ điều hành.

## Các cách tổ chức khác

### Hybrid segmentation và paging

Sách mô tả một thiết kế kết hợp segmentation với paging. Giả sử địa chỉ 32-bit dùng hai bit cao để chọn segment: `00` là vùng không dùng, `01` là code, `10` là heap và `11` là stack. Các bit còn lại trong phần địa chỉ trước offset xác định page bên trong segment. Khi process chạy, mỗi segment đang dùng có một cặp thanh ghi **base/bounds**: `base` trỏ tới page table của segment trong RAM; `bounds` giới hạn số page mà bảng đó mô tả. Khi context switch, OS phải nạp các cặp này của process mới.

Ví dụ, địa chỉ có `segment=10`, `VPN=5`, `offset=0x123`. Giả sử base của bảng heap là `0x8000`, giới hạn là 8 entry và mỗi PTE dài 4 byte. Hardware chọn cặp thanh ghi của heap; vì `5 < 8`, nó tính địa chỉ PTE là `0x8000 + 5 × 4 = 0x8014`. Nếu entry hợp lệ, cho phép đọc và ánh xạ tới PFN 23, địa chỉ vật lý là `23 × 4096 + 0x123 = 0x17123`. Nếu VPN bằng 8, bounds check thất bại trước khi đọc PTE; một frame vật lý đang rảnh không làm địa chỉ vượt giới hạn trở nên hợp lệ.

Mỗi bảng chỉ cần mô tả phần của address space thuộc segment đó, nên các khoảng trống lớn giữa code, heap và stack không cần entry. Nhưng thiết kế vẫn dựa vào ranh giới segment; một heap lớn nhưng thưa vẫn cần entry cho khoảng trống bên trong heap. Các bảng có kích thước biến đổi cũng khó tìm chỗ đặt liên tục và có thể gặp external fragmentation. Hybrid giảm phần lãng phí giữa các vùng nhưng không giải quyết tổng quát bài toán address space thưa như multi-level table.

**Thử đổi một điều kiện:** giữ base, bounds và PTE của heap như trên nhưng truy cập `VPN=8`. Kết quả có thể dùng PFN trong PTE để truy cập không? **Không.** Bounds giới hạn miền page mà segment được phép mô tả; kiểm tra này xảy ra trước khi PTE được đọc.

Inverted page table đảo chiều tổ chức: giữ một bảng chung với một entry cho mỗi frame vật lý, entry ghi process/address space và virtual page đang chiếm frame đó. Cấu trúc này giảm metadata phụ thuộc số virtual page, nhưng tìm mapping từ địa chỉ ảo khó hơn; thường cần hash lookup thay vì quét tuyến tính. Page table cũng cần RAM. OSTEP §20.5 mô tả một số thiết kế đặt bảng trong kernel virtual memory để có thể đưa một phần bảng ra storage khi áp lực bộ nhớ tăng. Khi cần tra phần đó, hệ thống phải có cơ chế đưa nó về và tránh vòng phụ thuộc fault vô hạn. Không suy ra mọi kernel hiện tại swap được page table, hoặc phải nạp toàn bộ cây trước mỗi lần schedule; điều này phụ thuộc cách MMU và kernel quản lý bảng.

### Bài thực hành: lần theo page walk

Với mỗi cấu hình, tính số bit offset từ page size, số bit VPN còn lại, số PTE chứa được trong một page bảng (page size chia kích thước PTE), rồi chia VPN thành index của các cấp. Sau đó tự lần một địa chỉ qua directory và bảng con, kiểm tra kết quả bằng một page-table simulator nếu có. So sánh một, hai và ba cấp: mỗi cấp thêm điều kiện nào để tiếp tục walk, bao nhiêu cấp có thể được bỏ qua khi PDE không hợp lệ, và có bao nhiêu bảng con cần cấp cho một address space chỉ dùng code/heap/stack ở vài vùng. Một walk sâu hơn làm TLB miss đắt hơn; nó không làm mỗi truy cập chậm như vậy khi đã có TLB hit.

## Tóm tắt

- Page table phẳng tiêu tốn entry ngay cả cho address space thưa.
- Multi-level table chỉ tạo bảng con cho vùng được dùng, đổi lại page-walk sâu hơn.
- Page lớn giảm số entry nhưng tăng internal fragmentation; lợi ích TLB và lợi ích metadata là hai điều cần phân biệt.
- Hybrid segmentation/paging bỏ entry cho khoảng trống giữa segment, nhưng không loại bỏ lãng phí bên trong segment.
- PDE trỏ tới mảnh page table; PTE ánh xạ page cụ thể sang frame và quyền.
- Inverted page table tiết kiệm metadata theo frame vật lý nhưng cần tra cứu ngược hiệu quả.
- TLB/page-walk cache giảm chi phí dịch lặp lại.
- Huge page giảm translation pressure nhưng tăng granularity và fragmentation.
- Mapping chung có quyền riêng; chia sẻ không có nghĩa cho mọi process quyền ghi.
- Tính số entry/page và tách VPN thành index giúp kiểm tra từng bước của page walk.

## Tự kiểm tra

**Không gian địa chỉ 64-bit làm page table phẳng rẻ hơn?** Ngược lại, số page tiềm năng rất lớn.

**Huge page luôn giảm memory usage?** Nó giảm metadata nhưng có thể lãng phí data page.

**TLB thay page table?** Không; nó cache một phần kết quả dịch.

## Nguồn đối chiếu

[OSTEP, chương 20](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-smalltables.pdf), bản PDF được cung cấp trang PDF 226–238, trang trong chương 1–13; chương 23 §23.3, PDF trang 271, giải thích kernel mapping được bảo vệ và việc xử lý pointer từ user. Các ví dụ số thêm ở đây là mô hình giảng dạy để suy luận, chưa được chạy hay đo trên phần cứng.

[Linux kernel: Page Tables](https://docs.kernel.org/mm/page_tables.html), đối chiếu ngày 2026-10-27, mô tả phân cấp phần mềm có thể fold cấp không dùng và mapping lớn có thể kết thúc ở cấp trên. Vì vậy số cấp walk thực tế phụ thuộc kiến trúc/mapping; mô hình hai cấp trong bài không phải cấu hình chung của Linux.

## Đọc tiếp

Page table cho biết mapping nhưng kernel còn phải quyết định trang nào resident và xử lý swap.
