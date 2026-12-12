---
title: "TLB: tăng tốc dịch địa chỉ ảo"
category: "Operating System"
tags: ["memory", "tlb", "paging", "mmu"]
description: "Hiểu TLB, dịch địa chỉ song song với cache L1, TLB miss và ảnh hưởng của locality."
sources:
  - title: "Linux kernel documentation: Process Addresses"
    url: "https://docs.kernel.org/mm/process_addrs.html"
  - title: "MIPS R4000 Microprocessor User's Manual, second edition"
    url: "https://minnie.tuhs.org/CompArch/Resources/R4400_Uman_book_Ed2.pdf"
  - title: "A Survey on the Interaction Between Caching, Translation and Protection"
    url: "https://cgi.cse.unsw.edu.au/~cs9242/papers/Wiggins_03:tr.pdf"
updated: 2026-10-29
translationKey: "operating-system/tlb-address-translation"
---

Page table cho phép dịch địa chỉ ảo nhưng có thể cần nhiều lần đọc bộ nhớ để lần theo từng cấp. Nếu mỗi lần lấy một lệnh lại phải tra bảng trang từ RAM, chính hoạt động dịch địa chỉ sẽ thêm độ trễ đáng kể.

CPU thường dùng **Translation Lookaside Buffer (TLB)**, một cache nhỏ giữ các ánh xạ địa chỉ ảo sang frame vừa dùng. TLB không thay page table; nó lưu kết quả tra cứu gần đây để MMU tìm nhanh hơn.

## TLB hit và TLB miss

Khi có địa chỉ ảo:

1. MMU kiểm tra TLB theo các phần địa chỉ liên quan, như virtual page number và định danh không gian địa chỉ.
2. Nếu tìm thấy entry hợp lệ và quyền phù hợp (**TLB hit**), MMU có thể lấy frame mà không lần lại page table trong RAM.
3. Nếu không có (**TLB miss**), phần cứng có thể đi bộ page table hoặc trap vào kernel, tùy kiến trúc.
4. Sau khi tìm ánh xạ, entry có thể được đưa vào TLB để lần truy cập sau dùng lại.

TLB miss không đồng nghĩa dữ liệu không có trong RAM. Nó có thể chỉ là ánh xạ chưa được cache trong TLB. Ngược lại, page fault có thể xảy ra nếu page chưa resident hoặc quyền không hợp lệ. Phân biệt hai loại này rất quan trọng khi đọc số liệu hiệu năng.

## TLB locality

TLB dựa vào hai dạng locality. **Temporal locality**: trang vừa dùng có khả năng sớm được dùng lại, như vòng lặp lặp lại trên cùng vùng dữ liệu. **Spatial locality**: sau khi đọc một địa chỉ, chương trình thường sớm truy cập địa chỉ gần nó; một mảng liên tiếp tận dụng điều này vì nhiều phần tử cùng page. Ví dụ, mảng 10 số nguyên 4 byte bắt đầu ở offset 4 của trang 16 byte sẽ chạm ba page: lần đầu của mỗi page miss, các phần tử tiếp theo trong page hit. Nếu lặp lại vòng quét khi các mapping còn trong TLB, các truy cập có thể hit hết.

Nhưng nếu working set gồm nhiều page hơn TLB giữ được, entry liên tục bị thay thế; tỷ lệ miss tăng. Số page mà TLB có thể bao phủ vì thế ảnh hưởng hiệu năng của truy cập ngẫu nhiên. Page lớn có thể tăng coverage, đổi lại fragmentation và granularity quản lý lớn hơn.

Khi cài entry mới, TLB phải thay một entry cũ. LRU tận dụng ý tưởng entry lâu không dùng có thể ít cần hơn; random đơn giản và đôi khi tránh các mẫu truy cập xấu của LRU (chẳng hạn xoay tuần tự qua nhiều page hơn số entry một đơn vị).

## Tự đếm hit rate và xem giả định nào làm nó đổi

Cụ thể hóa mảng đã nêu: `a[0]` ở địa chỉ 100, mỗi phần tử 4 byte, page 16 byte. Chỉ tính các load mảng, TLB fully associative ban đầu rỗng, đủ ít nhất 3 entry cho các page này và không có mapping khác đẩy chúng ra; các page resident và được phép đọc.

| Phần tử | Địa chỉ byte đầu | VPN | Kết quả TLB lượt quét đầu |
| --- | --- | --- | --- |
| a[0], a[1], a[2] | 100, 104, 108 | 6 | miss, hit, hit |
| a[3], a[4], a[5], a[6] | 112, 116, 120, 124 | 7 | miss, hit, hit, hit |
| a[7], a[8], a[9] | 128, 132, 136 | 8 | miss, hit, hit |

Có 3 miss và 7 hit, tỷ lệ hit 70%. “Đọc mảng lần đầu” không có nghĩa mọi lần đều miss: một translation dùng cho nhiều phần tử chung page. Lượt hai có thể hit cả 10 nếu entry còn đó; đây là giả định về residency trong TLB, khác với residency của data trong RAM.

Nếu chỉ có 2 entry fully associative và thay bằng LRU, lượt quét liên tiếp tiếp theo vẫn miss khi lần đầu tới mỗi page 6, 7, 8: trước lượt mới, hai entry đang giữ 7 và 8; chạm 6 đẩy 7, chạm 7 đẩy 8, rồi chạm 8 lại miss. Những load còn lại trong mỗi page vẫn hit. Với pattern khác `6, 7, 8, 6, 7, 8`, mỗi lần chỉ đọc một phần tử mỗi page, TLB 2-entry LRU miss ở mọi reference dù toàn bộ data vẫn ở RAM. Đây là giới hạn coverage, chưa phải thrashing do swap.

**Thử đổi alignment:** Giữ 10 số 4 byte nhưng bắt đầu ở địa chỉ 112, page 16 byte. Bao nhiêu compulsory miss khi TLB đủ lớn và rỗng? **Ba:** page 7 có 4 số, page 8 có 4 số, page 9 có 2 số. Vẫn 7/10 hit. Alignment làm phân nhóm thay đổi nhưng chưa đủ để giảm số page trong trường hợp này; phải tính cả byte đầu lẫn byte cuối của vùng.

## Ai xử lý TLB miss?

Tùy kiến trúc, hardware có thể tự đi bộ page table rồi nạp mapping vào TLB, hoặc phát sinh exception để kernel xử lý. Với software-managed TLB, handler tra page table, ghi entry bằng lệnh đặc quyền rồi quay lại chạy lại chính instruction gây miss. Đây là điểm khác với system call thông thường, vốn tiếp tục từ instruction sau trap. Handler phải tránh tự gây miss lặp đi lặp lại; một số kiến trúc dành mapping/entry cố định cho mã và dữ liệu handler.

TLB entry thường giữ VPN, PFN, quyền truy cập và một số bit trạng thái; TLB nhỏ fully associative có thể so sánh VPN song song với các entry. Valid bit của TLB cho biết entry cache có thể được dùng hay không. Ở nhiều kiến trúc, present/valid bit của PTE cho biết page hiện có ánh xạ dùng được trong RAM; kernel còn giữ metadata vùng địa chỉ (VMA trên Linux) để quyết định địa chỉ đó có hợp lệ với process hay không. Tên bit và ý nghĩa chi tiết thay đổi theo kiến trúc, nên không nên đồng nhất một bit “valid” ở TLB với tính hợp lệ của toàn vùng địa chỉ ([Linux: Process Addresses](https://docs.kernel.org/mm/process_addrs.html)).

### Theo dấu một lần truy cập bộ nhớ

Giả sử process đọc một địa chỉ ảo. Có thể lần theo bốn nhánh sau:

1. **Có translation trong TLB và quyền đọc phù hợp:** MMU ghép PFN với offset trong page rồi tiếp tục đọc. Không cần tra page table cho địa chỉ này.
2. **TLB miss nhưng page table có mapping đang hiện diện và quyền phù hợp:** phần cứng đi bộ page table hoặc kernel tra cứu (tùy kiến trúc), nạp translation vào TLB rồi chạy lại instruction. Đây là miss cần refill; dữ liệu vẫn có thể đang ở RAM, nên chưa phải page fault cần nạp từ đĩa.
3. **Không có mapping resident, hoặc quyền truy cập cần được kernel xử lý:** CPU chuyển sang đường xử lý page fault/exception. Trên Linux, kernel đối chiếu địa chỉ và thao tác đọc/ghi/thực thi với VMA. Nếu vùng hợp lệ, kernel có thể tạo page zero, đọc page từ file/swap, hoặc xử lý copy-on-write; sau khi cập nhật mapping, instruction được thử lại.
4. **Địa chỉ nằm ngoài vùng hợp lệ hoặc thao tác bị cấm hẳn:** kernel không thể sửa mapping để cho phép truy cập đó và thường gửi `SIGSEGV` cho process.

“Page fault” vì vậy không đồng nghĩa “chương trình hỏng”: demand paging và ghi lần đầu lên page copy-on-write đều có thể tạo fault mà kernel xử lý thành công. Còn TLB miss có thể chỉ cần nạp lại translation. Phần cứng và tên exception cụ thể khác nhau giữa kiến trúc; trên Linux, VMA giúp phân biệt vùng process được dùng với page hiện đang có trong RAM. Xem [Demand paging và page fault](/vi/notes/operating-system/demand-paging-page-faults/) để theo dõi riêng bước kernel lấy nội dung page và cho process chạy lại ([Linux: Page Tables](https://docs.kernel.org/mm/page_tables.html)).

### Một TLB entry cụ thể: MIPS R4000

Hình trong OSTEP dùng R4000 để cho thấy phần cứng có thể lưu nhiều hơn một phép dịch. Ở chế độ 32-bit của R4000, một TLB entry ghép hai trang kề nhau: `EntryLo0` giữ ánh xạ trang chẵn, `EntryLo1` giữ trang lẻ; `VPN2` là VPN chia đôi để nhận diện cặp trang. Với page 4 KiB, phần offset dài 12 bit, VPN của địa chỉ 32-bit dài 20 bit và `VPN2` dài 19 bit. Manual mô tả entry 32-bit rộng 128 bit; layout này là chi tiết của dòng R4000, không phải định dạng bắt buộc của mọi TLB.

Mỗi nửa entry có PFN 24 bit, ba bit `C` cho thuộc tính cache/coherency, `D`, `V` và một bit `G`; cặp này còn mang ASID 8 bit. `V` cho biết nửa ánh xạ có hợp lệ không. `D` trong R4000 cho phép ghi khi được bật—tên “dirty” dễ gây nhầm với trạng thái dirty của cache, nên không được hiểu là định nghĩa dirty chung. Nếu cả hai bit `G` đều bật, TLB bỏ qua ASID khi match; nếu không, VPN2 phải đi cùng đúng ASID. Nhờ vậy, một entry có thể giữ hai PFN cho hai trang kề nhau, còn không gian tiến trình vẫn được phân biệt. R4000 có PFN 24 bit cộng offset 12 bit nên định dạng địa chỉ vật lý hỗ trợ tối đa 36 bit; dung lượng RAM thực tế của máy có thể thấp hơn. Chi tiết field và lookup này được đối chiếu với [MIPS R4000 Microprocessor User's Manual, mục “Format of a TLB Entry” và “EntryLo0/EntryLo1”](https://minnie.tuhs.org/CompArch/Resources/R4400_Uman_book_Ed2.pdf).

Một vòng lặp quét vùng nhớ rất lớn có thể chạm nhiều trang dù mỗi lần đọc một phần tử. Kích thước page lớn có thể giảm số page cần ánh xạ, song có đánh đổi về fragmentation, khả năng cấp phát và quản lý. Không có lựa chọn tối ưu chung cho mọi workload.

## TLB và context switch

Hai tiến trình có thể dùng cùng địa chỉ ảo nhưng ánh xạ khác nhau. Giải pháp đơn giản là flush TLB khi đổi page table/context; tiến trình mới sẽ chịu cold misses khi chạm các page. ASID cho phép gắn entry với định danh address space để nhiều tiến trình cùng giữ mapping trong TLB, miễn phần cứng chọn đúng ASID hiện hành. Các mapping chia sẻ code có thể trỏ tới cùng physical frame dù VPN của mỗi tiến trình khác nhau.

Điều này tạo một phần chi phí cho context switch, nhưng không nên suy rằng mọi lần chuyển tiến trình sẽ xóa toàn bộ cache và TLB. Cơ chế hiện đại phức tạp hơn mô hình đơn giản “switch xong thì mọi thứ lạnh”.

Ví dụ với page 4 KiB: P1 dùng ASID 1, VPN 10→PFN 100; P2 dùng ASID 2, VPN 10→PFN 170. Cùng virtual address `10 × 4096+20=40980` lần lượt dịch thành 409620 và 696340. Chỉ so VPN 10 sẽ không đủ chọn entry đúng; lookup phải nhận diện address space thích hợp hoặc xóa entry cũ trước khi chuyển.

ASID có số bit hữu hạn và không nhất thiết bằng PID. **Tự suy luận:** Nếu ASID 1 được tái dùng cho P3 có VPN 10→PFN 200, giữ nguyên entry cũ `(ASID 1, VPN 10)→PFN 100` có an toàn không? **Không:** phần cứng có thể dùng nhầm mapping P1 cho P3. Trước khi tái dùng định danh, OS phải bảo đảm entry cũ không còn được chọn, ví dụ invalidate phù hợp theo kiến trúc. ASID tránh flush không cần thiết, không miễn mọi việc duy trì translation nhất quán.

Khi hai CPU cùng có thể giữ translation của một address space, việc invalidate phải bao phủ cả hai trước khi frame cũ được tái sử dụng. Xem [TLB shootdown và chuyển address space](/vi/notes/operating-system/tlb-shootdown-and-address-space-switch/) để theo dõi trạng thái đó từng bước.

## TLB và chi phí bộ nhớ thực tế

Hiệu năng truy cập phụ thuộc cả cache dữ liệu và dịch địa chỉ. Một lần truy cập có thể hit TLB nhưng miss cache dữ liệu; hoặc miss TLB nhưng page vẫn nằm trong RAM. Phần mềm profiling có thể cung cấp bộ đếm cho TLB, cache và page fault, nhưng tên và cách diễn giải cần đối chiếu với tài liệu bộ xử lý.

Nếu chương trình chậm, đừng kết luận ngay “thiếu RAM” từ một chỉ số đơn lẻ. Xem tổng thể resident set, page fault, cache/TLB miss, CPU utilization và mẫu truy cập trước khi thay page size hoặc cấu trúc dữ liệu.

### Vì sao TLB và L1 có thể tra cùng lúc?

Nếu chờ TLB dịch xong rồi mới bắt đầu tra cache L1, độ trễ hai bước sẽ nối tiếp nhau. Một thiết kế thường gặp trong mô hình cache L1 là **virtually indexed, physically tagged (VIPT)**: địa chỉ ảo chọn set, cache đọc các tag/dòng dữ liệu ứng viên trong lúc TLB dịch địa chỉ; khi PFN về, cache so sánh physical tag để xác nhận dòng dữ liệu đúng. Hai thao tác bắt đầu gần như đồng thời, nhưng kết quả chỉ hợp lệ khi translation và quyền truy cập cũng hợp lệ.

```text
Địa chỉ ảo: [ VPN | page offset ] ───────► chọn set ──► đọc tag + dữ liệu ứng viên
                 │                                               │
                 └──► TLB ──► PFN ──────────────────► so physical tag
                                                            │
                                       tag khớp + đủ quyền ──► dùng dữ liệu
```

Điểm cần chú ý là các bit page offset không đổi khi dịch địa chỉ; VPN mới được thay bằng PFN. Vì vậy, cách đơn giản để tránh hai địa chỉ ảo khác nhau của cùng một frame chọn hai set khác nhau là để toàn bộ bit chọn set nằm trong page offset. Với cache set-associative thông thường, điều kiện này tương đương **dung lượng cache / số way ≤ kích thước page**. Đây là quy tắc thiết kế cho trường hợp cơ bản; kiến trúc có thể dùng page size khác nhau hoặc cơ chế xử lý alias riêng.

Ví dụ với page 4 KiB, cache L1 32 KiB, 8-way: mỗi way chiếm 4 KiB, nên set có thể được chọn chỉ bằng các bit trong page offset. Nhưng cache 64 KiB, 4-way có 16 KiB mỗi way; để chọn set phải dùng thêm bit thuộc VPN. Khi hai VPN khác nhau cùng ánh xạ tới một physical frame, các alias ấy có thể chọn set khác nhau. Cache khi đó cần quy tắc bổ sung—chẳng hạn giới hạn cách OS đặt page, phát hiện và vô hiệu hóa alias, hoặc cơ chế phần cứng phù hợp—để không giữ hai bản có thể lệch nhau.

Ta gọi các virtual address khác nhau cùng trỏ tới một physical address là **synonyms**. Ngược lại, **homonym** là cùng một virtual address được dùng trong hai address space nhưng trỏ tới hai physical address khác nhau. Physical tag của VIPT phân biệt hai frame trong trường hợp homonym; nó không tự giải quyết việc synonyms chọn hai set. Khi mapping page thay đổi, cache write-back còn phải tuân theo quy tắc nhất quán của kiến trúc để dữ liệu cũ không bị ghi nhầm vào frame mới. Chi tiết xử lý phụ thuộc CPU và hệ điều hành; sơ đồ này giải thích nguyên lý, không khẳng định mọi máy hiện nay dùng cùng một chính sách. [Bài khảo sát của Adam Wiggins về cache, dịch địa chỉ và bảo vệ, §§2.3.2 và 3.1](https://cgi.cse.unsw.edu.au/~cs9242/papers/Wiggins_03:tr.pdf) phân tích các kiểu index/tag và các hướng xử lý alias.

## Thực hành: quan sát working set của TLB

Tạo một vùng nhớ lớn, chạm một phần tử ở mỗi page rồi lặp lại phép truy cập đủ lâu để thời gian đo ổn định. Tăng dần số page được chạm và vẽ thời gian trung bình theo working set. Một điểm tăng chi phí có thể gợi ý TLB cấp nào đó đã quá tải, nhưng không trực tiếp cho biết dung lượng entry chính xác.

Khởi tạo vùng nhớ trước khi đo để giảm nhiễu do demand-zero/page fault; đảm bảo compiler không xóa vòng lặp; pin thread vào một CPU nếu mục tiêu là so sánh trên cùng TLB; lặp nhiều lần và ghi nhận độ dao động. Cache, prefetch, page size, frequency scaling và nhiều tầng TLB đều ảnh hưởng kết quả, nên benchmark minh họa xu hướng chứ không thay tài liệu CPU hay performance counter.

## Tóm tắt

- TLB cache các ánh xạ địa chỉ, giúp tránh tra lại page table thường xuyên.
- TLB miss khác page fault: một bên là thiếu entry cache, bên kia liên quan trạng thái/quyền page.
- Locality của các page ảnh hưởng hit rate của TLB.
- Context switch cần phân biệt không gian địa chỉ, nhưng không luôn xóa sạch mọi trạng thái.
- Cache dữ liệu và TLB là các tầng khác nhau; cần đo đúng loại sự kiện.

## Tự kiểm tra

**TLB miss có nghĩa trang đã bị đẩy ra khỏi RAM?** Không. Ánh xạ có thể chỉ vắng khỏi TLB.

**TLB hit bảo đảm dữ liệu nằm trong L1 cache?** Không. TLB cache ánh xạ; cache dữ liệu giữ nội dung bộ nhớ.

**Tăng kích thước page luôn làm chương trình nhanh hơn?** Không. Nó có thể giảm áp lực TLB nhưng tăng lãng phí và ảnh hưởng cấp phát.

## Nguồn đối chiếu

[OSTEP, chương 19](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-tlbs.pdf), bản PDF được cung cấp trang PDF 209–220, trang trong chương 1–12. Các ví dụ số thêm ở đây là mô hình giảng dạy để suy luận, chưa được chạy hay đo trên phần cứng.

## Đọc tiếp

Sau khi hiểu dịch địa chỉ, ta xem chuyện gì xảy ra khi page hợp lệ nhưng chưa resident: [Demand paging và page fault](/vi/notes/operating-system/demand-paging-page-faults/).
