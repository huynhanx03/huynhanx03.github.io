---
title: "Page replacement: OPT, FIFO, LRU và Clock"
category: "Operating System"
tags: ["memory", "page replacement", "lru", "paging"]
description: "Mô phỏng chuỗi page reference để so sánh fault count và trade-off của các chính sách thay trang."
updated: 2026-10-29
translationKey: "operating-system/page-replacement-algorithms"
---

Giả sử có 3 frame và reference string `1, 2, 3, 1, 4, 1, 2`. Mỗi lần page không resident là fault; khi đầy, policy chọn trang bị thay. Ví dụ giúp thấy thuật toán ảnh hưởng fault count, nhưng workload thực có locality và page size phức tạp hơn.

RAM có thể được xem như cache của các page ảo. Mục tiêu thường là giảm miss/page fault, nhưng fault cần đọc từ storage thường đắt hơn truy cập page đang resident rất nhiều. Có thể viết mô hình kỳ vọng giản lược là `E[T] = P(hit) × T_hit + P(fault) × T_fault`, trong đó `T_hit` và `T_fault` là **tổng** thời gian phục vụ có điều kiện cho mỗi trường hợp. Vì `T_fault` thường lớn, tỷ lệ fault nhỏ vẫn có thể chi phối thời gian trung bình. Một cách viết khác tách riêng chi phí RAM và chi phí disk phát sinh thêm khi miss: `AMAT = T_mem + P(fault) × T_disk`. Cả hai đều cần định nghĩa rõ `T_fault`/`T_disk`; một số page fault xử lý được không cần đọc storage.

Với page 4 KiB, địa chỉ ảo `0x1234` tách thành VPN `1` và offset `0x234`. Nếu VPN 1 chưa resident, CPU phát page fault; kernel tìm nội dung từ file hoặc swap, chọn frame nếu cần, cập nhật page table rồi tiếp tục lệnh. Để thấy vì sao fault đắt, giả sử hit RAM mất 100 ns còn một fault cần đọc storage mất 1 ms. Với 90% hit, `E[T] = 0,9×100 ns + 0,1×1 ms = 100,09 μs`; với 99,9% hit, `E[T] = 1,0999 μs`. Đây là mô hình minh họa: một page fault không phải lúc nào cũng đọc storage.

## OPT

OPT thay page sẽ được dùng xa nhất trong tương lai. Với chuỗi ví dụ, trước khi cần page 4, frame giữ 1,2,3; tương lai sau đó dùng 1,2 nhưng không dùng 3, nên OPT thay 3. OPT là lower bound để so sánh, không triển khai được vì kernel không biết tương lai. Khi báo hit rate của thuật toán thực, so với OPT trên cùng chuỗi giúp biết còn cách biệt bao xa.

## FIFO

FIFO thay page được nạp lâu nhất. Nó đơn giản nhưng page cũ có thể vẫn được dùng thường xuyên. FIFO có thể gặp Belady anomaly: tăng số frame đôi khi làm fault count tăng với một số chuỗi.

Phản ví dụ kinh điển dùng chuỗi `1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5`: FIFO có 9 fault với 3 frame nhưng 10 fault với 4 frame. Cache lớn hơn đã gây nhiều fault hơn trên chuỗi cụ thể này; đây là **Belady anomaly**, không phải quy luật cho mọi trace.

Một chuỗi tham chiếu page được phân tích qua ba loại miss thường gặp trong nghiên cứu cache: **compulsory/cold-start** là lần đầu chạm page; **capacity** xảy ra vì số frame không đủ giữ tập đang dùng; **conflict** trong cache phần cứng do giới hạn vị trí theo set. Page cache của OS thường fully associative nên không gặp conflict miss theo nghĩa set-associative này. FIFO không có stack property: tăng sức chứa có thể làm số miss tăng (Belady anomaly); LRU có stack property nên số page được giữ với N frame là tập con của tập giữ với N+1 frame.

So sánh trên cùng trace giúp nhìn rõ chính sách. Với 3 frame và chuỗi `0, 1, 2, 0, 1, 3, 0, 3, 1, 2, 1`, OSTEP ghi OPT 6 hit/5 miss (54.5%), FIFO 4 hit/7 miss (36.4%), LRU 6 hit/5 miss (54.5%). Một lần chạy Random trong sách có 5 hit/6 miss, nhưng kết quả phụ thuộc seed. Bỏ các lần chạm page đầu tiên, hit rate lần lượt là 85.7% với OPT, 57.1% với FIFO và 85.7% với LRU. So sánh này chỉ đúng với trace và số frame đã nêu.

## Random

Random chọn ngẫu nhiên một frame làm nạn nhân. Thuật toán đơn giản và đôi khi né được mẫu truy cập xấu của FIFO/LRU, nhưng kết quả một trace phụ thuộc seed. Trong thí nghiệm 10.000 lần với trace ba frame ở trên, sách ghi Random đạt đủ 6 hit trong hơn 40% lượt; một số lượt chỉ đạt 2 hit hoặc ít hơn. Vì vậy cần xem phân phối kết quả, không chỉ một lần chạy.

## LRU và Clock

LRU thay page ít được dùng gần đây, tận dụng temporal locality. Exact LRU cần cập nhật thứ tự mỗi memory reference, không chỉ lúc fault; làm việc này quá thường xuyên có thể tốn đáng kể. Clock xấp xỉ LRU bằng vòng frame và reference bit: page vừa được dùng được “second chance”, bit xóa rồi tiếp tục quét tới page có bit 0. Random và FIFO đôi khi chống được mẫu tuần tự xoay qua N+1 page khi cache chứa N page tốt hơn LRU, nên policy cần được xem theo workload chứ không chỉ theo trực giác.

Recency không phải frequency. **LFU** loại page được dùng ít lần nhất; **MFU** loại page được dùng nhiều lần nhất; **MRU** loại page vừa được dùng gần đây nhất. Chúng là các chính sách khác nhau, không có tên nào tự đảm bảo hợp với workload. Tương tự, locality có hai dạng: **temporal** là page vừa dùng có thể sớm được dùng lại; **spatial** là truy cập page `P` làm các page gần `P` có khả năng được chạm tới. Đây là heuristic hữu ích chứ không phải bảo đảm; workload gần ngẫu nhiên có thể không hưởng lợi.

### Page bẩn làm thay đổi chi phí chọn nạn nhân

Reference bit cho biết page có được chạm tới trong khoảng lấy mẫu hay không; **modified/dirty bit** cho biết page đã bị ghi thay đổi khi resident. Bit này giúp OS nhận ra khi nào có thể bỏ page và khi nào cần giữ nội dung mới bằng writeback trước lúc tái sử dụng frame. Trong mô hình của sách, page sạch có thể bỏ rồi đọc lại từ file; page bẩn phải được ghi trả ra storage trước. Chi tiết backing store phụ thuộc loại page, nhưng hai nạn nhân cùng ít được dùng gần đây vẫn có thể có chi phí thay thế khác nhau.

Ví dụ dưới đây là biến thể Clock ưu tiên page vừa ít được dùng vừa sạch. Giả sử clock hand bắt đầu ở `B`, quét theo thứ tự vòng `A→B→C→D→A`, và các reference bit đều đã bằng 0:

| Frame | A | B | C | D |
| --- | --- | --- | --- | --- |
| Trạng thái | sạch | bẩn | bẩn | sạch |

Clock chỉ xét reference bit có thể chọn `B` ngay. Biến thể có xét dirty bit bỏ qua `B` và `C`, rồi chọn `D` sạch để tránh ghi page ra backing store trong lượt này. Nếu không có page sạch phù hợp, thuật toán vẫn phải chọn một page bẩn và ghi trả nó trước khi dùng lại frame. Cái giá của ưu tiên page sạch là có thể quét thêm frame; page sạch cũng có thể cần đọc lại từ file nếu ứng dụng chạm tới nó về sau. Đây là một chính sách minh họa, không phải thứ tự bắt buộc của mọi hệ điều hành.

**Tự kiểm tra:** hand bắt đầu ở `B` trong bảng trên. Vì sao biến thể này chọn `D`, và việc bỏ `D` có nghĩa là lần truy cập sau chắc chắn không cần I/O? **Lời giải:** nếu cần giữ dữ liệu, `B` và `C` phải được ghi trả trước khi nhường frame; `D` sạch có thể nhường frame ngay. Nhưng nếu ứng dụng cần `D` lại và bản sạch không còn trong RAM, hệ điều hành vẫn có thể phải đọc nội dung từ file.

### Vì sao không luôn dùng LRU chính xác?

LRU chính xác phải ghi nhận recency ở mỗi memory reference, kể cả instruction fetch, load và store. Một cách tưởng tượng là phần cứng đóng dấu thời gian cho mỗi page rồi kernel quét các dấu để tìm page cũ nhất; nhưng 4 GiB RAM với page 4 KiB đã có khoảng một triệu page để xét. Chi phí cập nhật ở mỗi truy cập và quét nhiều page khiến cách làm chính xác không thực tế ở quy mô đó. Vì vậy hệ thống thường xấp xỉ lịch sử bằng bit reference/use do phần cứng đặt thành 1 mỗi lần truy cập; kernel xóa bit đó khi cần.

Trong Clock, các frame xếp thành vòng và clock hand chỉ vị trí đang xét. Gặp bit 1 thì kernel xóa bit và cho page thêm cơ hội, rồi chuyển sang frame kế tiếp. Gặp bit 0 thì chọn page đó làm nạn nhân. Nếu mọi bit ban đầu đều là 1, một vòng quét xóa chúng; lần gặp lại bit 0 có thể chọn nạn nhân. Đây là xấp xỉ recency, không phải thứ tự LRU chính xác.

Nếu phần cứng không cung cấp reference bit, một kỹ thuật phần mềm là tạm tắt quyền truy cập của page sau một lần lấy mẫu và lưu quyền thật trong metadata của kernel. Lần chạm kế tiếp sẽ gây protection fault; nếu thao tác vốn được phép, kernel ghi nhận page vừa được dùng, khôi phục quyền đúng rồi cho lệnh chạy lại. Fault lúc này là tín hiệu đo hoạt động, không phải lỗi của chương trình. Cách làm này chỉ phù hợp khi kiến trúc và cơ chế bảo vệ cho phép phân biệt an toàn hai trường hợp đó. Lấy mẫu quá thường xuyên tạo nhiều trap; quá thưa thì gần như page nào cũng có vẻ vừa được dùng.

**Đừng nhầm Clock trong sách với `CLOCK` của simulator homework.** Mã `paging-policy.py` hiện tại lưu bộ đếm tham chiếu cho mỗi page, tăng bộ đếm tới giới hạn `clockbits`, rồi khi cần nạn nhân sẽ chọn ngẫu nhiên một frame. Nếu bộ đếm còn dương, simulator giảm nó và thử chọn tiếp; nếu đã bằng 0, nó loại page đó. Việc chọn có thể gặp lại cùng frame, nên đây không phải một vòng quét xác định với clock hand. Tên `clockbits` cũng dễ gây hiểu nhầm: source so sánh bộ đếm trực tiếp với giá trị này, nên `-b 2` giới hạn bộ đếm ở 2, không phải giá trị lớn nhất của một số nguyên hai bit là 3. Khi thử `-b 1` và `-b 2`, giữ trace, số frame và seed cố định; đổi thêm seed để thấy phần ngẫu nhiên. Kết quả này mô tả simulator học tập, không phải mọi cách triển khai Clock trong kernel.

## Workload quyết định policy nào có lợi

Thí nghiệm của sách cho thấy không có policy thắng trong mọi trace:

| Workload | Trace | Điều quan sát được |
| --- | --- | --- |
| Gần như không có locality | 100 page được chọn ngẫu nhiên, 10.000 lần chạm | LRU, FIFO và Random cho kết quả gần nhau; dung lượng cache quyết định phần lớn hit rate. OPT làm mốc cao hơn. |
| Hot/cold kiểu 80–20 | 80% lượt chạm vào 20% trong 100 page | LRU thường giữ được nhóm hot tốt hơn FIFO/Random; OPT vẫn có thể tốt hơn. |
| Quét vòng tuần tự | Lặp `0..49` suốt 10.000 lượt với 49 frame | FIFO và LRU có thể cho 0% hit; Random trong ví dụ có hit khác 0. |

### Khi trace chọn page ngẫu nhiên, không thiên về page nào

Hãy giả sử mỗi reference độc lập chọn đều một trong `N=100` page. Với policy online như FIFO, LRU và RAND, cache chỉ phụ thuộc các reference trước đó (và lựa chọn ngẫu nhiên độc lập của policy), nên khi cache đầy và giữ `C` page khác nhau, reference kế tiếp có xác suất `C/100` rơi vào cache. Cache 10 page vì thế có hit chance 10% sau warm-up; cache 50 page có 50%. Đây là kỳ vọng của policy online theo giả định phân phối đều, không phải số hit bảo đảm cho mọi trace hữu hạn.

OPT là ngoại lệ quan trọng: nó dùng các reference tương lai để chọn nạn nhân, nên những page đang nằm trong cache có thể phụ thuộc vào reference sắp tới. Vì vậy không thể áp dụng `C/N` cho OPT. Trên cùng một trace, OPT có thể giữ page sắp được dùng và đạt hit rate cao hơn nhiều.

Để kiểm tra kích thước của hiệu ứng, simulator OSTEP tạo 10.000 reference đồng đều từ 100 page với seed `0..4`; mỗi seed được chạy qua FIFO, LRU, RAND và OPT với cache ban đầu rỗng. Bảng ghi hit rate trung bình và khoảng thấp–cao của năm trace:

| Số frame | FIFO | LRU | RAND | OPT |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 9.92% (9.68–10.34%) | 9.94% (9.72–10.26%) | 10.03% (9.91–10.25%) | 35.28% (35.02–35.66%) |
| 50 | 50.01% (49.55–50.61%) | 50.11% (49.44–50.78%) | 50.18% (49.65–51.08%) | 78.82% (78.53–79.18%) |
| 100 | 99.00% | 99.00% | 99.00% | 99.00% |

Với 100 frame, cả bốn policy gặp 100 compulsory faults rồi hit trong 9.900 reference còn lại. Các số OPT cao hơn ở cache nhỏ là kết quả của việc biết trước trace, không phải lợi thế mà policy online có thể tái tạo. Năm seed chỉ minh họa simulator và workload đã nêu; chúng không thay thế kết luận xác suất hay bảo đảm hiệu năng cho trace khác.

Figure 22.6 trong OSTEP vẽ đúng mẫu này cho 10.000 reference: LRU, FIFO và RAND bám gần cùng đường thẳng khi cache tăng từ 1 tới 100 page; OPT cao hơn vì được phép nhìn các reference còn lại. Khi cache đủ chứa cả 100 page, mọi policy cuối cùng đạt 100% hit sau lúc các page đã được nạp. Lý do các policy online gần nhau là lịch sử gần đây không giúp đoán một lần chọn độc lập, đồng đều. Một trace hữu hạn vẫn có thể lệch khỏi kỳ vọng, nhất là với RAND; không suy từ hình rằng các policy luôn có cùng số fault trên cùng một chuỗi cụ thể.

Đổi phân phối sẽ đổi kết luận: nếu 80% reference tập trung vào 20 page nóng trong tổng số 100, xác suất hit không còn chỉ là `C/100`. Lịch sử có thể giúp LRU giữ nhóm nóng, như workload 80–20 ngay dưới đây. Điều kiện “đều và độc lập” là phần làm cho phép tính `C/N` đúng.

Với trace tuần tự, page cũ được dùng lại ngay sau khi vòng lặp quay lại, nhưng LRU/FIFO có thể loại nó trước lúc đó. Đây là lý do scan-resistant policy xuất hiện. Khi miss rất đắt, một chút hit rate tăng cũng có thể quan trọng; khi miss rẻ hơn, chi phí metadata của policy phức tạp có thể không đáng.

### Một trace làm MRU đuổi đúng page sắp dùng lại

MRU không chỉ là LRU đảo ngược một cách vô hại: nếu chương trình vừa dùng xong một page nóng rồi cần nó ngay sau khi chạm page khác, MRU có thể tự loại page nóng đó.

Xét cache ban đầu rỗng, có 5 frame, và chuỗi `1, 2, 3, 4, 5, 6, 5, 6, 5, 6`:

| Chính sách | Kết quả trên 5 frame | Kết quả trên 6 frame |
| --- | --- | --- |
| FIFO, LRU hoặc OPT | 6 fault, 4 hit | 6 fault ban đầu, rồi 4 hit |
| MRU | 10 fault | 6 fault ban đầu, rồi 4 hit |

Sau năm lần đầu, frame chứa `1, 2, 3, 4, 5`. Khi truy cập `6`, MRU loại `5` vì đó là page vừa được dùng. Lần truy cập `5` kế tiếp lại fault và loại `6`; vì vậy hai page `5` và `6` luân phiên loại nhau dù cả hai đều đang nóng. FIFO/LRU loại một page cũ trong nhóm `1..4`, còn OPT biết nhóm ấy không được dùng lại trong trace, nên các chính sách này giữ được `5` và `6`. Tăng từ 5 lên 6 frame (20%) đủ chứa cả working set của ví dụ, khiến mọi policy chỉ còn sáu compulsory fault.

FIFO và LRU có một worst case khác: lặp chu kỳ `1, 2, 3, 4, 5, 6` với 5 frame. Sau khi nạp đầy, mỗi page bị loại ngay trước khi vòng lặp quay lại, nên mọi lần chạm tiếp theo đều fault. Với 6 frame, chu kỳ vừa khít: sáu lần đầu fault, các lượt sau hit. Đây là kết quả của hai trace cụ thể, không phải quy tắc rằng tăng cache 20% luôn đủ; workload có working set lớn hơn cần được phân tích riêng.

#### Đối chiếu trace xấu nhất bằng simulator

Chạy hai trace trên với cache ban đầu rỗng bằng simulator trong bài tập OSTEP cho kết quả:

| Trace và policy | 5 frame | 6 frame |
| --- | --- | --- |
| Chu kỳ `1,2,3,4,5,6` lặp hai lần; FIFO | 0 hit, 12 fault | 6 hit, 6 fault |
| Cùng chu kỳ; LRU | 0 hit, 12 fault | 6 hit, 6 fault |
| `1,2,3,4,5,6,5,6,5,6`; MRU | 0 hit, 10 fault | 4 hit, 6 fault |

Ở cả ba trường hợp, thêm một frame làm trace vừa với working set của ví dụ; các fault còn lại đều là lần nạp đầu tiên. Đây là kiểm chứng cho đúng ba chuỗi trên, không phải quy luật rằng tăng cache 20% sẽ luôn loại bỏ thrashing.

Có thể kiểm tra trace MRU bằng [bài tập OSTEP](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/vm-beyondphys-policy): `./paging-policy.py --addresses=1,2,3,4,5,6,5,6,5,6 --policy=MRU --cachesize=5 -c`. Source của simulator có nhánh MRU, dù danh sách policy trong README hiện không ghi tên này. Đây là chi tiết của simulator học tập, không phải khuyến nghị chọn MRU cho hệ điều hành thực.

ARC thích nghi giữa hai tín hiệu: trang vừa được truy cập gần đây và trang được truy cập thường xuyên. Mục tiêu là giữ nhóm có khả năng dùng lại, đồng thời hạn chế một lượt quét lớn đẩy toàn bộ dữ liệu nóng ra khỏi cache. Đây là một cách thiết kế policy có thể so sánh với các thuật toán dựa trên recency/frequency.

### Linux hiện nay: Multi-Gen LRU và áp lực bộ nhớ

Linux có Multi-Gen LRU (MGLRU), nhóm page theo các thế hệ thể hiện độ mới của lần truy cập. Kernel quan sát page nào được dùng lại và dùng tỷ lệ refault để điều chỉnh việc bảo vệ hay thu hồi page ẩn danh và page cache. Như vậy, thay trang không chỉ là tìm một “page già nhất”: kernel phải cân bằng chi phí đọc lại file, swap, ghi page bẩn và phản hồi nhanh trước áp lực RAM.

Page sạch có thể bỏ rồi đọc lại từ file; page bẩn phải được ghi ra backing store trước khi frame được tái dùng. Kernel cân nhắc chi phí ghi đó cùng lịch sử truy cập: một page rất cũ nhưng dirty có thể chưa phải lựa chọn rẻ nhất nếu có page sạch khác. Có thể kiểm tra trạng thái MGLRU tại `/sys/kernel/mm/lru_gen/enabled` nếu kernel hỗ trợ; cấu hình và mặc định phụ thuộc kernel. `/proc/pressure/memory` cho biết task mất thời gian chờ vì thiếu bộ nhớ. Xem [tài liệu MGLRU](https://docs.kernel.org/admin-guide/mm/multigen_lru.html) và [Pressure Stall Information](https://docs.kernel.org/accounting/psi.html).

## Các policy bộ nhớ ảo khác

Page replacement chọn nạn nhân; hệ điều hành còn phải quyết định khi nào nạp page và khi nào ghi page ra backing store. **Demand paging** đợi lần truy cập đầu tiên; **prefetching** nạp trước dựa trên locality dự đoán. Đoán sai sẽ tốn I/O và RAM. Khi có nhiều page bẩn cần ghi, gom các lần ghi thành batch (clustering) có thể hiệu quả hơn nhiều lần ghi nhỏ trên một số thiết bị lưu trữ.

## Đếm fault đúng cách

Kết quả phụ thuộc số frame ban đầu, quy tắc nạp, có tính fault lần đầu hay không và chuỗi reference. Thay một biến trong chương trình có thể chạm nhiều page. Fault count không trực tiếp bằng thời gian vì page source, cache, device và concurrency khác nhau.

OPT chỉ dùng được khi đã biết trace tương lai, nên hữu ích làm mốc mô phỏng chứ không triển khai trực tiếp trong kernel tổng quát. Khi báo fault rate, ghi cả trace, số frame, trạng thái ban đầu, seed của Random và việc có loại cold-start faults khỏi tỷ lệ hay không.

### Tạo page trace từ một ứng dụng thật

Bài tập chương 22 gợi ý dùng Valgrind Lackey để quan sát gần như mọi truy cập bộ nhớ của một chương trình. Chạy ứng dụng với đúng dữ liệu đại diện cho việc bạn muốn tìm hiểu:

```sh
valgrind --tool=lackey --trace-mem=yes --basic-counts=no \
  --log-file=lackey.log -- ./my-app input.dat
```

`--trace-mem=yes` ghi địa chỉ và kích thước của gần như mọi memory access; log có thể rất lớn. Hãy đọc định dạng của phiên bản Valgrind đang dùng và lấy các bản ghi truy cập từ đó, thay vì nhầm số đếm instruction tổng kết với địa chỉ truy cập. Để bám sát đề bài, giữ cả instruction references lẫn data accesses; nếu chỉ muốn đo dữ liệu, lọc nhất quán và ghi rõ lựa chọn. Trace chỉ gần đầy đủ và có những giới hạn được Lackey ghi rõ: nó không theo dõi mã kernel, còn các thao tác đọc/ghi bộ đệm do system call thực hiện bên trong kernel có thể vắng khỏi log. Địa chỉ do chương trình nhận dưới Valgrind có thể khác khi chạy trực tiếp, và Lackey ghi nhận một số trường hợp truy cập bị mô tả sai, chẳng hạn một số lệnh x86 `bts`, `btc`, `btr`. Trace cũng không cho biết ánh xạ từ VPN sang frame vật lý. Vì vậy nó hữu ích để nghiên cứu tính locality tương đối của lần chạy được instrument, nhưng không phải bản ghi đầy đủ của mọi truy cập phần cứng hay dữ liệu về page fault thật. Nếu chương trình tạo process con, mặc định Valgrind không theo dõi chúng; chỉ bật `--trace-children=yes` khi muốn tính cả hành vi đó.

Chọn page size `P` phù hợp với hệ thống cần mô hình hóa; trên Linux, `getconf PAGESIZE` cho biết kích thước trang cơ sở của máy đang chạy. Với page size `P` byte, truy cập bắt đầu ở địa chỉ `a` và dài `n` byte chạm các page từ `floor(a/P)` đến `floor((a+n−1)/P)`. Nếu `P=2^k`, VPN của địa chỉ đầu là `a >> k`. Ví dụ, với trang 4 KiB, truy cập `a=0x12FFF`, `n=4` chạm VPN `0x12` và `0x13`: ba byte nằm ở trang đầu, byte cuối nằm ở trang kế tiếp. Vì vậy, chỉ chuyển địa chỉ bắt đầu thành VPN sẽ bỏ sót trang thứ hai khi một lần truy cập băng qua ranh giới. Mô hình một kích thước trang duy nhất là giả định; hệ thống dùng huge page có thể cần phân tích riêng.

Phần đọc log phụ thuộc định dạng Lackey; sau khi parser đã tạo được các cặp `(address, size)` theo thứ tự, bước đổi chúng thành `pages.txt` có thể viết như sau:

```python
def pages_touched(address, size, page_size):
    if size <= 0:
        raise ValueError("access size must be positive")
    first = address // page_size
    last = (address + size - 1) // page_size
    return range(first, last + 1)

with open("pages.txt", "w") as output:
    for address, size in access_records:
        for vpn in pages_touched(address, size, page_size=4096):
            output.write(f"{vpn}\n")
```

Đoạn này chỉ làm phần chuyển địa chỉ, không phải parser cho mọi phiên bản log; `access_records` phải được trích theo đúng định dạng phiên bản Valgrind đang dùng. Thay `4096` bằng page size đã chọn ở trên.

#### Đọc trace dài theo luồng

Cách trên ghi cả log Lackey lẫn danh sách page ra đĩa; với lần chạy lớn, hai file có thể phình rất nhanh. Valgrind cho phép gửi commentary tới một file descriptor riêng bằng tùy chọn --log-fd=N. Ta có thể nối descriptor đó tới một parser đọc từng dòng qua pipe hoặc FIFO, rồi biến mỗi bản ghi thành VPN ngay khi nhận được. Parser vẫn phải nhận diện đúng định dạng Lackey của phiên bản đang chạy và bỏ qua các dòng thống kê không phải memory reference; đây không phải bộ phân tích có sẵn trong Valgrind. Tài liệu Valgrind cảnh báo file descriptor này có thể đụng với descriptor mà chương trình ứng dụng sử dụng, nên hãy chọn một descriptor còn trống và giữ log của ứng dụng tách biệt.

Khi VPN đi qua parser, có thể cập nhật đồng thời bộ mô phỏng LRU cho từng capacity đang khảo sát: mỗi capacity giữ danh sách recency và bộ đếm hit/miss riêng. Để tính working set cho các cửa sổ đã chọn, giữ một hàng đợi tối đa Δ VPN cùng bộ đếm tần suất; khi một VPN rời cửa sổ, giảm tần suất của nó và giảm số page phân biệt nếu tần suất về 0. Chỉ giữ giá trị lớn nhất quan sát được nếu không cần dựng lại toàn bộ đường cong theo thời gian. Cách này bỏ nhu cầu lưu raw log và toàn bộ pages.txt, nhưng số trạng thái vẫn tăng theo tổng dung lượng cache và độ dài các cửa sổ. OPT cần biết phần trace phía sau, nên không thể mô phỏng chính xác một lượt thuần streaming nếu không lưu lại chuỗi VPN gọn để chạy lượt sau.

Streaming không làm phép đo miễn phí: Lackey vẫn instrument gần như từng truy cập; parser và pipe vẫn tiêu tốn CPU, và khi parser không đọc kịp, backpressure có thể làm chậm tiến trình được đo. Vì vậy, không dùng thời gian chạy dưới Lackey để suy ra tốc độ native. Nếu chỉ cần thử quy trình hoặc muốn giới hạn chi phí, thu một prefix có độ dài cố định như mẫu bên dưới, rồi ghi rõ đây không phải toàn bộ lần chạy.

Thử đổi dữ liệu: nếu `P=4096`, truy cập bắt đầu ở `0x4FFE` và dài 8 byte thì file phải có hai dòng `4` và `5`. Byte đầu nằm ở trang 4; byte cuối là `0x5005`, thuộc trang 5. Nếu cùng địa chỉ chỉ dài 2 byte, truy cập dừng ở `0x4FFF` nên chỉ tạo dòng `4`.

Ghi mỗi VPN theo hệ thập phân trên một dòng trong `pages.txt`, theo đúng thứ tự trace. Sau đó chạy cùng file với từng dung lượng cache:

```sh
./paging-policy.py --addressfile=pages.txt --policy=LRU \
  --cachesize=32 --seed=0 --compute --notrace
```

Lặp lại với số frame như `4, 8, 16, 32, 64`; dùng cùng trace và cùng policy để so sánh công bằng. Vẽ số frame trên trục ngang và tỷ lệ hit trên trục dọc; nếu muốn tìm cache nhỏ nhất đạt mục tiêu, chọn trước ngưỡng ứng dụng cần, chẳng hạn 95%, rồi đọc điểm đầu tiên đạt ngưỡng. Mỗi dòng đầu vào simulator là một **page reference**, còn dung lượng cache tính bằng số page/frame, không phải byte. Với `RAND` và biến thể `CLOCK` của homework, giữ seed cố định khi so sánh dung lượng, rồi thử nhiều seed riêng để thấy độ biến thiên.

Biểu đồ này là đường cong hit rate theo capacity; nó chưa phải định nghĩa working set. Với cửa sổ dài `Δ` reference, working set tại thời điểm `t` là tập các VPN khác nhau xuất hiện trong `Δ` reference gần nhất; kích thước là số phần tử của tập đó. Có thể vẽ kích thước ấy theo thời gian cho một `Δ` cố định để xem nhu cầu page thay đổi ra sao. Đừng gọi số frame ở điểm đạt 95% là working-set size nếu chưa nêu cửa sổ và cách tính.

Kết quả mô phỏng mô tả chính sách trên trace đã thu, không dự đoán trực tiếp thời gian chạy hay hành vi thay trang của kernel thật. Trace phụ thuộc input, giai đoạn chạy, thư viện và process được theo dõi; page size được chọn cũng là giả định của mô hình. Page fault thật còn phụ thuộc trang đã resident hay chưa, nguồn đọc, dirty-page writeback, prefetch, bộ nhớ nhiều process và quyết định riêng của kernel.

### Một mẫu trace thực tế: GNU `ls`

Để thấy quy trình chạy ra sao, mình đo `/bin/ls -1` trên Debian 13 ARM64 trong container, với Valgrind Lackey 3.24.0 và page size 4096 byte. Thư mục thử nghiệm có tám file nhỏ. Một dòng trace mẫu có dạng `I  0401b2c0,4`: loại truy cập, địa chỉ và số byte; địa chỉ trong output này không có tiền tố `0x`. `I`, `L`, `S`, `M` lần lượt là instruction fetch, data load, data store và modify; một `M` được tính thành lượt đọc rồi ghi. Định dạng có thể khác theo phiên bản, nên parser phải khớp đúng phiên bản đang chạy.

Lackey tạo dữ liệu quá lớn nếu ghi trọn lần chạy: log đã vượt 2 GB trong chưa đầy một phút. Vì vậy, chương trình đọc stream và dừng sau đúng 100.000 page reference đầu tiên. Đây là **prefix của trace**, không phải toàn bộ lần chạy. Prefix chạm 64 VPN khác nhau; LRU cho kết quả sau, bắt đầu với cache rỗng:

![Đường cong tỷ lệ hit của LRU theo dung lượng cache trên prefix 100.000 page reference](/images/notes/operating-system/page-replacement-hit-rate-vi.svg)

Biểu đồ dùng trục frame theo cấp số nhân: mỗi vạch ngang là dung lượng gấp đôi vạch trước. Mốc 95% chỉ là ngưỡng minh họa. Trên prefix này, 4 frame là dung lượng đầu tiên trong các mức đã đo vượt mốc; 3 frame chưa được đo. Bảng dưới giữ số hit và miss chính xác để có thể kiểm tra lại đường cong.

| Số frame | Hit | Miss | Hit rate |
| ---: | ---: | ---: | ---: |
| 1 | 47.634 | 52.366 | 47,63% |
| 2 | 92.263 | 7.737 | 92,26% |
| 4 | 97.399 | 2.601 | 97,40% |
| 8 | 98.872 | 1.128 | 98,87% |
| 16 | 99.560 | 440 | 99,56% |
| 32 | 99.842 | 158 | 99,84% |
| 64 | 99.936 | 64 | 99,94% |

Nếu đặt ngưỡng minh họa là 95%, trong các dung lượng đã thử thì 4 frame là mức đầu tiên vượt ngưỡng; 3 frame chưa được đo nên không thể kết luận 4 là mức nhỏ nhất tuyệt đối. Cửa sổ working set dài `Δ` reference có số VPN phân biệt lớn nhất như sau:

| `Δ` reference | VPN phân biệt tối đa trong một cửa sổ |
| ---: | ---: |
| 1 | 1 |
| 10 | 6 |
| 100 | 13 |
| 1.000 | 29 |
| 10.000 | 45 |
| 50.000 | 63 |

Điều này không mâu thuẫn với hit rate cao khi chỉ có 16 frame: working set đếm mỗi VPN một lần trong cửa sổ, còn hit rate tính mọi lần truy cập; một nhóm nhỏ page nóng có thể được đọc lặp lại rất nhiều. Đây chỉ là minh họa trên một chương trình ngắn, một container và một prefix cụ thể; nó không đại diện cho `ls` ở mọi máy hay cho workload ứng dụng khác.

**Tự kiểm tra:** cửa sổ 50.000 reference có thể chứa 63 VPN khác nhau, vậy vì sao cache 16 frame vẫn đạt 99,56% hit trên toàn prefix? **Đáp án:** 63 là số page phân biệt tối đa trong một cửa sổ, không phải số page được dùng đều nhau. Các page nóng được tham chiếu lặp lại có thể chiếm gần như toàn bộ lượt truy cập; số page lạnh chỉ xuất hiện thưa vẫn làm working set rộng nhưng đóng góp ít lần miss.

## Thực hành: chính sách nào hợp với chuỗi nào?

Một trace locality đơn giản với 5 frame là `0,1,2,3,4, 0,1,2,3,5, 0,1,2,3,6`. Các page `0..3` là nhóm nóng, được chạm 12 lần; `4,5,6` mỗi page xuất hiện một lần. Với LRU, năm lần đầu fault để nạp `0..4`; bốn lượt nóng tiếp theo hit; `5` fault và loại page lạnh `4`; bốn lượt nóng lại hit; `6` fault và loại `5`. Tổng cộng là 7 fault và 8 hit. Trace cho thấy LRU giữ được nhóm nóng sau khi cache được khởi động. Ở lần fault do page lạnh mới khi cache đang chứa bốn page nóng và một page lạnh, RAND có xác suất `4/5` loại page nóng và `1/5` loại page lạnh. Nếu loại page nóng, lượt lặp nhóm nóng tiếp theo sẽ fault; LRU chọn page lạnh cũ nhất. Đây là lý do trace này thường có lợi cho LRU, không phải bảo đảm LRU thắng mọi trace.

Giữ nguyên trace và cache để so sánh LRU với RAND; RAND có kết quả phụ thuộc seed, vì vậy một lượt chạy không đại diện cho mọi lượt. Ví dụ: `./paging-policy.py --addresses=0,1,2,3,4,0,1,2,3,5,0,1,2,3,6 --policy=LRU --cachesize=5 --seed=0 -c`. Thay policy thành `RAND` hoặc `CLOCK --clockbits=1`, rồi thử `--clockbits=2` và nhiều seed. Đọc kết quả theo đúng mô hình simulator đã nêu ở trên. Sau đó tự tạo trace gần ngẫu nhiên và trace locality khác, chạy FIFO, LRU, MRU, RAND, CLOCK và OPT, ghi seed cùng fault count, rồi vẽ số fault theo số frame.

Để xem seed làm thay đổi kết quả ra sao, cùng trace 15 reference trên được chạy với cache 5 frame và seed `0–9`. LRU có 7 miss. Với các policy ngẫu nhiên, bảng ghi tổng số miss theo đúng thứ tự seed; trung bình và khoảng min–max chỉ mô tả 10 lần chạy này:

| Chính sách | Miss theo seed `0,1,…,9` | Trung bình | Khoảng |
| --- | --- | ---: | ---: |
| LRU | `7` (không đổi theo seed) | `7.0` | `7–7` |
| RAND | `7, 8, 7, 9, 8, 8, 8, 8, 8, 8` | `7.9` | `7–9` |
| CLOCK, `clockbits=1` | `9, 8, 7, 8, 8, 8, 8, 9, 9, 9` | `8.3` | `7–9` |
| CLOCK, `clockbits=2` | `8, 8, 7, 9, 8, 8, 8, 11, 7, 7` | `8.1` | `7–11` |

LRU cũng bằng OPT với 7 miss trên trace cụ thể này: nó giữ bốn page nóng `0..3` và thay page lạnh cũ bằng page lạnh mới. RAND và CLOCK đôi lúc loại một page nóng nên lượt chạm lại bị miss. Kết quả không khẳng định LRU luôn thắng; đây là một workload ngắn được tạo để có locality, chỉ chạy mười seed. `clockbits` ở đây là giới hạn bộ đếm trong simulator này; thuật toán CLOCK của nó lấy ngẫu nhiên page resident để thử, không phải vòng hand xác định như mô hình sách.

Khi đọc kết quả, kiểm tra ba điều: OPT có làm mốc dưới lý tưởng không; FIFO có xuất hiện Belady anomaly trên trace nào không; và LRU/Clock có tận dụng được reuse trong trace có locality không. Thử thay đổi kích thước nhóm page thường dùng để quan sát working set tăng thì cần thêm frame ra sao. Không kết luận từ một trace duy nhất: chính chuỗi truy cập quyết định policy nào có lợi.

### Bài tập OSTEP: từng lần truy cập là hit hay miss?

Bài tập Chương 22 yêu cầu tạo 10 page reference cho mỗi seed `0`, `1`, `2`, rồi chạy FIFO, LRU và OPT. Với phiên bản simulator đã đối chiếu, lệnh tương đương là `python3 paging-policy.py --seed=0 --numaddrs=10 --policy=FIFO --cachesize=3 --maxpage=10 --compute`; thay seed và policy để chạy các trường hợp còn lại. Mặc định cache bắt đầu rỗng, có 3 frame; `maxpage=10` sinh các page ID từ `0` đến `9`. Mỗi chuỗi H/M dưới đây có cùng thứ tự với cột page reference.

| Seed | Page reference | FIFO: H/M theo từng lượt | LRU: H/M theo từng lượt | OPT: H/M theo từng lượt |
| --- | --- | --- | --- | --- |
| `0` | `8, 7, 4, 2, 5, 4, 7, 3, 4, 5` | `M M M M M H M M M M` — 1 hit, 9 miss | `M M M M M H M M H M` — 2 hit, 8 miss | `M M M M M H H M H H` — 4 hit, 6 miss |
| `1` | `1, 8, 7, 2, 4, 4, 6, 7, 0, 0` | `M M M M M H M M M H` — 2 hit, 8 miss | `M M M M M H M M M H` — 2 hit, 8 miss | `M M M M M H M H M H` — 3 hit, 7 miss |
| `2` | `9, 9, 0, 0, 8, 7, 6, 3, 6, 6` | `M H M H M M M M H H` — 4 hit, 6 miss | `M H M H M M M M H H` — 4 hit, 6 miss | `M H M H M M M M H H` — 4 hit, 6 miss |

Ví dụ, ở seed `0`, năm reference đầu `8,7,4,2,5` đều miss vì cache chỉ chứa được ba page. Reference thứ sáu là `4`: FIFO vẫn còn `4` nên hit; LRU cũng hit và chuyển `4` thành page vừa dùng gần nhất; OPT hit vì `4` đang resident. Trước reference thứ bảy `7`, FIFO đã đuổi `7` khi nạp page `5`; LRU cũng đã đuổi `7` ở miss page `5`; OPT vẫn giữ `7` vì biết nó sẽ được dùng lại ngay. Trace này cho thấy sự khác nhau đến từ page nào còn resident, chứ không phải từ cách đếm hit.

Trong các trace nhỏ này, OPT không nhiều miss hơn FIFO hoặc LRU; đây là hệ quả của việc OPT biết phần còn lại của đúng chuỗi reference và là chuẩn so sánh lý tưởng. Nhưng seed `2` cho cả ba policy cùng 6 miss, còn seed `0` và `1` tách kết quả khác nhau. Một trace 10 phần tử không đủ để xếp hạng policy cho workload thật: nó chỉ cho thấy cách mô phỏng và cách tự cập nhật cache.

Các con số trên được chạy bằng simulator homework có blob `4f8eca5f0df51470e8a6fde4f4f86a598b80cedb`. Cố định seed, số reference, miền page và dung lượng cache để so policy trên cùng một chuỗi; nếu đổi seed, trước hết sẽ đổi workload chứ không chỉ đổi policy.

## Tóm tắt

- OPT là lower bound lý tưởng; FIFO dễ cài nhưng không xét locality.
- LRU tận dụng recency, Clock xấp xỉ với reference bit; protection fault cũng có thể lấy mẫu việc dùng page khi thiếu bit phần cứng, đổi lại bằng chi phí trap.
- Belady anomaly là phản ví dụ cho FIFO khi tăng frame.
- Fault count cần assumptions rõ.
- Runtime latency phụ thuộc nguồn page và tầng I/O.

## Tự kiểm tra

**LRU luôn ít fault hơn FIFO với mọi chuỗi?** Không có kết luận từ mọi thuật toán; so theo chuỗi cụ thể.

**Vì sao một seed cho FIFO/LRU/OPT cùng số miss còn seed khác thì không?** Vì các page reference lặp lại ở vị trí khác nhau; thứ tự lặp quyết định page nào mỗi policy đã giữ hoặc đuổi. So sánh phải giữ nguyên chuỗi.

**OPT dùng được trong kernel?** Không biết reference tương lai.

**Vì sao MRU fault liên tiếp trên `..., 5, 6, 5, 6` với 5 frame?** Mỗi lần fault, nó loại page vừa dùng ở bước trước; khi working set vừa trong 6 frame, cả `5` và `6` cùng ở lại nên trace này chỉ còn compulsory fault.

**Ít page fault hơn luôn đồng nghĩa nhanh hơn?** Không nhất thiết; chi phí fault khác nhau.

**Không có reference bit thì kernel còn cách nào biết một page vừa được chạm?** Nếu quyền trang hỗ trợ, kernel có thể tạm thu hồi quyền, bắt protection fault ở lần chạm hợp lệ tiếp theo, ghi nhận hoạt động rồi khôi phục quyền. Đổi lại, mỗi lần lấy mẫu như vậy tạo trap.

## Đọc tiếp

Nếu working set vượt RAM, policy tốt vẫn không tránh được thrashing.

## Nguồn đối chiếu

Nguồn nền tảng: OSTEP, chương 22 về chính sách thay trang và bài tập trang 267; chương 23 §23.4, phần reference-bit aside, PDF trang 273, về lấy mẫu page bằng protection fault khi thiếu bit phần cứng. Bài tập và mã của [paging-policy simulator](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/vm-beyondphys-policy) được dùng để phân tích các trace trong note. Cách Lackey tạo trace và các giới hạn được mô tả trong [Valgrind User Manual: Lackey](https://valgrind.org/docs/manual/lk-manual.html); cách chuyển commentary sang file descriptor riêng được mô tả trong [Valgrind Core Manual](https://valgrind.org/docs/manual/manual-core.html). Cách Linux quản lý reclaim hiện nay được trình bày trong [tài liệu MGLRU](https://docs.kernel.org/admin-guide/mm/multigen_lru.html) và [Pressure Stall Information](https://docs.kernel.org/accounting/psi.html).
