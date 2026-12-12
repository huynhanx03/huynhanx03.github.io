---
title: "Paging và page table: ánh xạ bộ nhớ theo từng trang"
category: "Operating System"
tags: ["memory", "paging", "page table"]
description: "Theo dõi cách chia địa chỉ thành page number và offset, rồi ánh xạ trang ảo sang frame vật lý."
updated: 2026-10-28
translationKey: "operating-system/paging-page-tables"
---

Nếu ánh xạ từng byte ảo sang từng byte vật lý, bảng ánh xạ sẽ khổng lồ. Paging chia không gian địa chỉ thành các khối có kích thước cố định gọi là **page**; RAM vật lý cũng chia thành các **frame** cùng kích thước. Bảng trang ánh xạ page ảo sang frame vật lý.

Page và frame có cùng kích thước, nhưng là hai khái niệm khác nhau: page thuộc không gian địa chỉ ảo; frame là vị trí trong RAM. Kích thước trang do kiến trúc/hệ điều hành hỗ trợ quyết định, không nên giả định chỉ có một kích thước.

## Tách địa chỉ thành số trang và offset

Giả sử minh họa dùng page 4 KiB = 4096 byte. Offset trong trang cần 12 bit vì `2^12 = 4096`. Địa chỉ ảo được hiểu như:

```text
virtual address = virtual page number | offset
```

MMU tra virtual page number trong page table để tìm frame tương ứng. Offset giữ nguyên vì vị trí bên trong page được bảo toàn:

```text
page table[virtual page number] = physical frame number
physical address = (physical frame number << offset_bits) | offset
```

Ví dụ, nếu một page ảo ánh xạ tới frame vật lý 20 và offset là 37, byte cần truy cập nằm ở offset 37 trong frame 20. Đây là minh họa số học; địa chỉ thật còn phụ thuộc độ rộng địa chỉ và cách phân trang của CPU.

### Một address space nhỏ nằm rải trong RAM

Hình 18.1–18.2 của OSTEP dùng address space 64 byte, page 16 byte và RAM 128 byte, tức có bốn page ảo và tám frame vật lý. Bốn page của process không cần nằm cạnh nhau:

| Virtual page | Physical frame | Dải địa chỉ vật lý |
| ---: | ---: | ---: |
| 0 | 3 | 48–63 |
| 1 | 7 | 112–127 |
| 2 | 5 | 80–95 |
| 3 | 2 | 32–47 |

Frame 0 được dành cho OS, còn frames 1, 4 và 6 đang trống. Bảng trang ghi đúng các cặp VP→PFN này. Vì thế địa chỉ ảo liên tiếp có thể rơi vào các frame xa nhau; page ảo số 1 không có nghĩa là frame vật lý số 1.

Trong cùng mô hình, địa chỉ ảo `21 = 010101₂` tách thành VPN `01₂ = 1` và offset `0101₂ = 5`. VPN 1 ánh xạ tới PFN 7, nên địa chỉ vật lý là `7 × 16 + 5 = 117`. Offset không đổi; chỉ VPN được thay bằng PFN.

## Page table chứa gì?

Một **page-table entry (PTE)** thường có số frame và các bit điều khiển. Khi đọc một PTE, hãy tách ba câu hỏi: địa chỉ ảo này có thuộc mapping hợp lệ của process không; page ấy hiện có mặt trong RAM không; và thao tác đang định làm có quyền không? Một PTE hoặc cấu trúc liên quan có thể ghi trạng thái cho từng câu hỏi, nhưng cách mã hóa tùy kiến trúc và OS.

Kernel thiết lập và thay đổi bảng trang; phần cứng dùng chúng trong lúc chạy. Mô hình khái niệm của OSTEP gọi một page không thuộc address space là **invalid**; truy cập vào đó gây fault mà OS thường từ chối. Một page hợp lệ nhưng chưa resident có thể đang ở swap hoặc cần được nạp/làm zero; fault lúc này có thể được OS xử lý rồi chạy lại lệnh. Còn mapping resident nhưng không cho phép thao tác sẽ gây protection fault.

Phân biệt này đặc biệt quan trọng khi đọc Figure 18.5: đó là PTE mẫu của x86 32-bit, trong đó bit `P` nói page có **present** trong RAM hay không; nó không đồng nghĩa với khái niệm khái quát “địa chỉ ảo có được map hay không”. Trên Linux, một page không present nhưng đang ở swap vẫn có metadata để tìm swap file và offset; page unmapped thì khác.

PTE x86 trong hình còn minh họa PFN, quyền read/write và user/supervisor, các bit PWT/PCD/PAT liên quan kiểu truy cập/cache, bit accessed/dirty và bit global. Đây là cách đọc các nhóm thông tin, không phải sơ đồ bit dùng chung cho mọi CPU hay mọi chế độ paging. Các lần dịch tuyến tính trong bảng phẳng cần tra PTE tại `page-table base + VPN × sizeof(PTE)`; entry cung cấp PFN để ghép với offset.

| Trạng thái của page | Ý nghĩa | Đường xử lý thường gặp |
| --- | --- | --- |
| Địa chỉ không thuộc mapping hợp lệ | Process không được dùng virtual page này | Fault; OS thường từ chối truy cập |
| Mapping hợp lệ nhưng page chưa resident | Ví dụ page đã swap ra đĩa | Page fault; OS có thể nạp page rồi retry |
| Page resident nhưng thiếu quyền | Ví dụ store vào page chỉ đọc | Protection fault; không thực hiện thao tác bị cấm |
| Page resident và thao tác được phép | Có mapping và quyền phù hợp | Ghép PFN với offset rồi đọc/ghi RAM |

Bảng trang trong RAM cũng tạo chi phí thời gian: nếu không có cache translation, một lần truy cập dữ liệu cần đọc PTE trước rồi mới đọc/ghi dữ liệu. Instruction fetch cũng cần translation. TLB được thêm vào để cache các ánh xạ dùng gần đây; khi TLB hit, không cần đọc PTE từ RAM cho từng reference.

## Bảng trang cũng là dữ liệu phải đọc

Ta tiếp tục dùng máy nhỏ ở trên: địa chỉ ảo 6 bit (64 byte), page 16 byte, RAM 128 byte (8 frame). Để đếm rõ các bước, giả sử mỗi PTE dài 4 byte và bảng trang tuyến tính bắt đầu tại địa chỉ vật lý 0 bên trong frame 0 dành cho OS; các PTE ghi mapping ở bảng trên. Chỉ xét một load dữ liệu một byte tại địa chỉ ảo 21; bỏ instruction fetch, TLB và mọi cache.

`21 = 01|0101` trong nhị phân: VPN 1, offset 5. Đầu tiên phần cứng đọc PTE tại `0 + 1 × 4 = 4`. Entry trả PFN 7 và quyền; sau kiểm tra, nó tạo địa chỉ `(7 << 4) | 5 = 112 + 5 = 117`, rồi đọc byte vật lý 117. Địa chỉ 4 là nơi chứa **mapping**, địa chỉ 117 là nơi chứa **dữ liệu**; nhầm hai địa chỉ sẽ làm sai toàn bộ page walk. Độ rộng vật lý 7 bit trong ví dụ khác độ rộng ảo 6 bit, vì số frame không bắt buộc bằng số page ảo của một tiến trình.

Một reference ảo này cần hai truy cập bộ nhớ trong mô hình không cache. Lệnh thực thi còn phải được fetch: nếu xét cả một instruction fetch và một data load, mỗi reference cần translation riêng, không phải một lần translation cho cả chương trình. Với TLB hit, việc đọc PTE có thể tránh được; với cache dữ liệu/page-walk cache, số lần thật sự ra DRAM còn khác. Do đó phép đếm trên không phải dự đoán chính xác latency máy thật.

### Theo dấu page table trong vòng lặp mảng

Sách dùng một mô hình khác để thấy chi phí lặp lại: địa chỉ ảo 64 KiB, page 1 KiB, PTE 4 byte; bảng trang tuyến tính bắt đầu ở địa chỉ vật lý 1024. Code nằm ở VPN 1, ánh xạ tới PFN 4. Mảng 1000 số nguyên 4 byte bắt đầu ở địa chỉ ảo 40000; các VPN 39–42 lần lượt ánh xạ tới PFN 7–10. Đây là trace dạy cách đếm, không phải bố trí địa chỉ của một executable thật.

Với một store `array[i] = 0`, địa chỉ ảo là `40000 + 4i`. Năm vòng đầu còn trong VPN 39:

| `i` | Địa chỉ ảo của phần tử | VPN / offset | Địa chỉ PTE vật lý | PFN | Địa chỉ dữ liệu vật lý |
| ---: | ---: | --- | ---: | ---: | ---: |
| 0 | 40000 | 39 / 64 | 1180 | 7 | 7232 |
| 1 | 40004 | 39 / 68 | 1180 | 7 | 7236 |
| 2 | 40008 | 39 / 72 | 1180 | 7 | 7240 |
| 3 | 40012 | 39 / 76 | 1180 | 7 | 7244 |
| 4 | 40016 | 39 / 80 | 1180 | 7 | 7248 |

Ví dụ hàng đầu: `40000 = 39 × 1024 + 64`; PTE của VPN 39 ở `1024 + 39 × 4 = 1180`; frame 7 bắt đầu tại `7 × 1024 = 7168`, nên byte đầu của số nguyên nằm ở `7168 + 64 = 7232`. Trong mô hình không có TLB/cache của sách, một vòng lặp có bốn instruction fetch (`mov`, `incl`, `cmp`, `jne`) và một lần ghi dữ liệu. Mỗi reference cần đọc PTE riêng rồi mới fetch/ghi nội dung: tổng cộng 5 lần đọc PTE + 5 truy cập code/data = 10 truy cập bộ nhớ logic mỗi vòng. Năm vòng đầu vì thế tạo 50 reference trong biểu đồ, dù chúng chỉ chạm hai PTE khác nhau: PTE code ở địa chỉ vật lý 1028 và PTE mảng ở 1180. Có TLB thì các lần đọc PTE này có thể trở thành TLB hit; cache và page-walk cache cũng làm số lần đi tới DRAM khác đi.

**Thử dự đoán lúc sang page kế tiếp:** mỗi page chứa `1024 / 4 = 256` số nguyên. Vì vậy `i = 239` còn ở VPN 39, còn `i = 240` bắt đầu VPN 40: PTE đổi sang địa chỉ `1024 + 40 × 4 = 1184`, PFN theo ví dụ là 8, và địa chỉ dữ liệu vật lý thành `8 × 1024 + 0 = 8192`. Các phần tử tiếp theo vẫn liên tục trong địa chỉ ảo, dù bảng trang chuyển sang PTE và frame khác. Trên máy thật, TLB có thể giữ nhiều ánh xạ cùng lúc, nên đổi VPN không có nghĩa chắc chắn phát sinh miss.

**Thử đổi yêu cầu:** Giữ mapping nhưng PTE chỉ cho đọc; chương trình muốn ghi byte 21. Có nên tới bước ghi vật lý 117 rồi mới báo lỗi không? **Không:** quyền phải được kiểm tra trước khi cho phép data store. Mapping tồn tại chưa cấp quyền ghi. Trong mô hình có TLB, quyền được cache cùng translation cũng phải được kiểm tra khi hit; không thể bỏ protection vì đã cache được PFN.

## Bảng trang nhiều cấp giải quyết vấn đề kích thước

Không gian địa chỉ rộng khiến một bảng phẳng có entry cho mọi page tiêu tốn nhiều RAM, kể cả vùng chưa dùng. Nhiều kiến trúc dùng page table nhiều cấp: cấp trên trỏ tới các bảng con, chỉ tạo nhánh cần thiết. Điều này tiết kiệm chỗ cho không gian thưa nhưng làm việc tra cứu phức tạp hơn.

Một địa chỉ có thể được chia thành nhiều trường index:

```text
index cấp 1 | index cấp 2 | ... | page offset
```

MMU lần theo cấu trúc đó để lấy PTE cuối. Số cấp và độ rộng từng index phụ thuộc kiến trúc; hệ điều hành có thể hỗ trợ page lớn để giảm số entry trong một số workload.

## Nội bộ không đồng nghĩa tốn RAM như kích thước ảo

Paging loại bỏ external fragmentation trong cách cấp frame cố định kích thước: một tiến trình không cần các frame liền nhau. Nhưng trang cuối của một vùng có thể còn byte chưa dùng, tạo internal fragmentation. Page table cũng tiêu thụ RAM, và việc cấp page không có nghĩa toàn bộ phần cuối trang được chương trình sử dụng.

Mặt khác, ánh xạ vật lý rời rạc vẫn có thể dùng địa chỉ ảo liên tục. Đây là điểm giúp kernel và allocator trình bày vùng nhớ tiện dụng dù RAM vật lý phân bố phức tạp.

## Quyền trang bảo vệ code và dữ liệu

Kernel có thể cho một vùng chỉ đọc hoặc không thực thi. Ví dụ, mã chương trình thường không cần quyền ghi; stack thường không cần quyền thực thi theo chính sách bảo vệ hiện đại. Quyền cụ thể phụ thuộc nền tảng và cấu hình.

Khi chương trình ghi vào page chỉ đọc, lỗi bảo vệ giúp ngăn hành vi sai hoặc truy cập trái phép. Cơ chế copy-on-write là trường hợp đặc biệt: hai tiến trình tạm chia sẻ trang chỉ đọc; khi một bên ghi, kernel tạo bản sao riêng rồi cập nhật ánh xạ.

## Tóm tắt

- Paging ánh xạ các page ảo thành frame vật lý có cùng kích thước.
- Địa chỉ chia thành số trang và offset; ánh xạ thay đổi phần số trang, giữ nguyên offset.
- PTE chứa frame cùng quyền và trạng thái cần thiết.
- Page table nhiều cấp tiết kiệm chỗ cho không gian địa chỉ thưa.
- Paging tránh yêu cầu vùng vật lý liên tục nhưng vẫn có chi phí bảng trang và internal fragmentation.

## Tự kiểm tra

**Page và frame là cùng một đối tượng?** Không. Page là khối ảo; frame là khối RAM vật lý.

**Paging đảm bảo không có lãng phí bộ nhớ nào?** Không. Trang cuối có thể chưa dùng hết và page table cũng tốn chỗ.

**Offset có bị thay đổi khi dịch địa chỉ?** Không; MMU tìm frame tương ứng rồi giữ vị trí bên trong trang.

## Nguồn đối chiếu

[OSTEP, chương 18](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-paging.pdf), bản PDF được cung cấp trang PDF 195–205, trang trong chương 1–11; [Intel SDM, tập 3A, chương 4](https://cdrdv2-public.intel.com/812386/253668-sdm-vol-3a.pdf) cho các dạng paging x86; và [Linux pagemap documentation](https://docs.kernel.org/admin-guide/mm/pagemap.html) cho cách phân biệt trang unmapped với trang đang ở swap. Các ví dụ số thêm ở đây là mô hình giảng dạy để suy luận, chưa được chạy hay đo trên phần cứng.

## Đọc tiếp

Page table nhiều cấp vẫn phải được tra nhanh. Bài [TLB và dịch địa chỉ](/vi/notes/operating-system/tlb-address-translation/) giải thích cache chuyên dụng cho các ánh xạ gần đây.
