---
title: "Page replacement, swap và thrashing"
category: "Operating System"
tags: ["memory", "page replacement", "swap", "thrashing"]
description: "Hiểu kernel chọn trang nào để thay, khi nào ghi trang ra swap và vì sao thiếu working set gây thrashing."
updated: 2026-10-29
translationKey: "operating-system/page-replacement-and-thrashing"
---

RAM hữu hạn, còn tổng working set của các tiến trình có thể lớn hơn RAM. Khi cần frame mới, kernel phải quyết định trang nào nên rời khỏi bộ nhớ. **Page replacement** chọn nạn nhân; nếu page chứa dữ liệu đã bị sửa và không thể phục hồi từ nguồn khác, nội dung có thể cần ghi ra swap hoặc backing store.

## Trang sạch và trang bẩn

Trang sạch chưa bị sửa so với nguồn phục hồi, chẳng hạn file gốc. Kernel có thể bỏ bản resident và đọc lại sau. Trang bẩn chứa thay đổi chưa được ghi về backing store — có thể là file/page cache hoặc swap. Trước khi tái sử dụng frame, kernel phải bảo toàn nội dung bằng cách ghi ra backing store hoặc dùng cơ chế khác; điều này không đồng nghĩa dữ liệu đã bền qua mất điện.

Bit dirty giúp theo dõi trạng thái ghi, nhưng chi tiết quản lý cache file và writeback phụ thuộc kernel/filesystem. Swap là một phần của chiến lược bộ nhớ ảo, không phải phép cộng đơn giản khiến máy có tốc độ RAM lớn hơn.

### Gom nhiều page thành một lượt ghi

Khi nhiều page bẩn cần được ghi ra backing store, hệ điều hành có thể gom chúng thành một cụm rồi gửi một transfer lớn thay vì phát từng yêu cầu nhỏ. Ví dụ, tám page × 4 KiB tạo thành 32 KiB dữ liệu: nếu đường I/O hỗ trợ, hệ thống có thể chuyển cả cụm trong một lượt thay cho tám lượt 4 KiB. Số byte không giảm; phần được chia sẻ là chi phí khởi tạo và điều phối từng yêu cầu. Đây là phép tính minh họa, không phải kết quả benchmark.

Gom ghi có thể giảm overhead, nhưng chờ đủ page để tạo cụm có thể kéo dài thời gian chúng chờ được writeback hoặc làm chậm reclaim. Vì vậy kích thước và thời điểm gửi batch là một đánh đổi theo thiết bị và workload; một transfer lớn không phải lúc nào cũng nhanh hơn. Gom request cũng không làm dữ liệu tự nhiên trở nên atomic hay bền qua mất điện.

## Chính sách thay trang và locality

Thuật toán lý tưởng OPT loại trang sẽ không được dùng lâu nhất trong tương lai, nhưng kernel không biết tương lai. Các chính sách thực tế xấp xỉ dựa trên lịch sử sử dụng, tuổi trang, working set và áp lực toàn hệ thống.

LRU là mô hình hữu ích: trang ít được dùng gần đây có thể ít cần sớm. Tuy nhiên, triển khai LRU chính xác cho mọi truy cập tốn chi phí; hệ thống thường dùng biến thể hoặc tín hiệu xấp xỉ. Clock/second chance là ví dụ giáo dục về việc dùng bit referenced để tránh loại trang vừa dùng.

Hiệu quả của replacement phụ thuộc **locality**. Nếu tiến trình luân phiên giữa hai vùng dữ liệu lớn hơn RAM dành cho nó, bất kỳ chính sách nào cũng có thể phải nạp/loại trang liên tục. Không thuật toán thay trang nào biến working set vượt quá tài nguyên thành truy cập nhanh.

### Phạm vi chọn nạn nhân: cục bộ hay toàn cục?

Giả sử máy có tám frame: bốn đang giữ page của A, bốn giữ page của B. B tạm thời không chạy, còn working set của A tăng từ bốn lên sáu page. Nếu mỗi tiến trình chỉ được thay page trong phần frame cố định của mình, A vẫn thiếu hai frame dù bốn frame của B đang rảnh. Chính sách cục bộ tạo ranh giới dễ dự đoán hơn, nhưng quota cứng có thể để tài nguyên nhàn rỗi trong khi process khác fault liên tục.

Với thay trang toàn cục, kernel có thể thu hồi page lạnh của B để A dùng tạm; khi B chạy lại, nó có thể phải fault để nạp các page đó. Cách này tận dụng RAM linh hoạt hơn nhưng không tự bảo đảm công bằng: một process có footprint lớn có thể làm process khác phải nạp lại page sớm hơn. Hệ thống có thể kết hợp chọn nạn nhân toàn cục với quota hoặc giới hạn resident set; chi tiết nào được dùng phụ thuộc policy và mục tiêu workload.

## Khi nào nạp page: demand paging hay prefetching

Thay trang trả lời câu hỏi **page nào rời RAM**; một quyết định khác là **khi nào đưa page vào**. OSTEP gọi đây là page selection policy. Với demand paging, hệ điều hành đợi tới lần chạm đầu tiên rồi mới nạp page, nên tiến trình có thể phải chờ page fault. Prefetching dự đoán page sắp được dùng và bắt đầu nạp trước. Chẳng hạn, sau khi chương trình chạy code ở page P, đoạn lệnh kế tiếp có thể nằm ở P+1; nếu việc đọc P+1 hoàn tất trước khi luồng thực thi cần nó, lần chạm đó có thể không phải chờ đọc page.

Dự đoán sai cũng có giá: nếu lệnh rẽ nhánh sang nơi khác và không dùng P+1, hệ thống đã tốn I/O và giữ một frame cho dữ liệu không cần; dưới áp lực bộ nhớ, page đó còn có thể đẩy dữ liệu hữu ích ra ngoài. Vì thế prefetching chỉ có lợi khi xác suất dùng đủ cao và hệ thống có tài nguyên phù hợp; nó không phải bảo đảm rằng mọi page liền kề sẽ được nạp trước. Cơ chế demand paging và page fault được giải thích trong [bài về page fault](/vi/notes/operating-system/demand-paging-page-faults/).

**Tự kiểm tra:** chương trình vừa chạy page P nhưng nhánh kế tiếp thường bỏ qua P+1. Prefetch P+1 có chắc giúp nhanh hơn không? **Không:** nếu page không được dùng, I/O và frame bị lãng phí, thậm chí có thể thay một page đang hữu ích. Prefetch chỉ đáng giá khi dự đoán đúng và page đến kịp lúc.

## Working set và thrashing

Working set là tập page mà tiến trình đang cần tích cực trong một khoảng thời gian. Để tính cụ thể, chọn cửa sổ Δ memory reference cho từng tiến trình; Wᵢ(t, Δ) là tập VPN phân biệt trong Δ lần tham chiếu gần nhất của tiến trình i. Cách chọn Δ ảnh hưởng kết quả: cửa sổ quá ngắn có thể bỏ lỡ một lần tái sử dụng cách xa, còn cửa sổ quá dài giữ lại các page thuộc giai đoạn đã qua. Xem [note thay trang](/vi/notes/operating-system/page-replacement-algorithms/) để biết cách dựng sliding window từ trace.

Giả sử ứng dụng có 10 frame khả dụng, không tính phần dành riêng của kernel. Trong cửa sổ vừa đo, A dùng 6 page và B dùng 5 page khác, không có page vật lý dùng chung:

| Tiến trình | Working set trong cửa sổ | Nhu cầu theo mô hình |
| --- | --- | ---: |
| A | A0–A5 | 6 frame |
| B | B0–B4 | 5 frame |
| Tổng | Không có page dùng chung | 11 frame |

Mô hình báo nhu cầu 11 frame trong khi chỉ có 10, nên không thể giữ đồng thời toàn bộ tập page đang hoạt động theo các giả định trên. Tuy vậy, 11 > 10 chưa tự chứng minh máy đang thrashing: một phần working set có thể tạm thời chưa được dùng. Nếu cả hai process liên tục chạm lại các page vừa bị đẩy, fault và thay trang sẽ lặp lại; khi paging chiếm phần lớn thời gian thay vì công việc ứng dụng, đó là **thrashing**. Tổng working set chỉ ước lượng áp lực, không luôn bằng số frame vật lý thật sự cần: hai process có thể cùng ánh xạ một page vật lý, và phép cộng riêng từng process sẽ đếm page đó hai lần. Working set cũng khác resident set: page đang cần có thể chưa resident và gây fault; page còn trong RAM có thể đã rời cửa sổ hoạt động.

Một phản ứng khả dĩ là admission control: giảm số tiến trình chạy đồng thời hoặc tạm hoãn một phần tải để working set của nhóm còn lại vừa bộ nhớ. Một số hệ thống dùng phản ứng khác như OOM killer để giảm áp lực nhanh, nhưng chọn và kết thúc tiến trình có thể làm hỏng trải nghiệm hoặc công việc đang chạy. Không có policy thay trang nào tự giải quyết được tình trạng tổng working set vượt RAM lâu dài.

Dấu hiệu có thể gồm page fault và I/O paging tăng, độ trễ cao, trong khi CPU utilization giảm hoặc dao động. Không phải mọi máy dùng swap đều thrashing: swap có thể chứa page ít dùng trong lúc ứng dụng vẫn hoạt động tốt.

## Swap không phải RAM thứ hai có cùng đặc tính

Swap cho kernel nơi lưu tạm page anonymous khi áp lực bộ nhớ tăng. Thiết bị lưu trữ chậm hơn RAM nhiều bậc về latency, nên thường xuyên phải đọc lại từ swap có thể làm tương tác rất chậm. Tốc độ thật phụ thuộc thiết bị, workload, nén bộ nhớ và chính sách kernel.

Tắt swap không luôn giải quyết vấn đề; khi thiếu RAM, kernel vẫn cần thu hồi trang, có thể kết thúc tiến trình hoặc làm hệ thống kém ổn định. Dung lượng swap phù hợp tùy workload và mục tiêu (ví dụ hibernation cần điều kiện riêng), không có một tỷ lệ vàng chung.

## Chẩn đoán có thứ tự

1. Xác định máy chậm toàn cục hay chỉ một tiến trình.
2. Xem memory available, RSS, page fault và swap-in/swap-out theo thời gian.
3. Kiểm tra workload có tăng đột biến hoặc memory leak không.
4. Tìm tiến trình đang giữ nhiều trang hoặc tạo áp lực lớn.
5. Điều chỉnh tải, giới hạn tài nguyên hoặc dung lượng sau khi hiểu nguyên nhân.

Các công cụ Linux hiển thị số liệu khác nhau; một snapshot đơn lẻ không nói được xu hướng. Cần quan sát trong đúng khoảng thời gian vấn đề xảy ra.

## Tóm tắt

- Page replacement chọn trang để giải phóng frame.
- Trang bẩn cần được bảo toàn về backing store trước khi frame được tái sử dụng; điều đó chưa chắc đã bền qua mất điện.
- Gom nhiều trang bẩn thành transfer lớn có thể giảm số yêu cầu I/O, nhưng không giảm số byte và có thể tăng thời gian chờ.
- Thay trang cục bộ tạo ranh giới phân bổ; thay trang toàn cục linh hoạt hơn nhưng không tự bảo đảm công bằng giữa process.
- Swap hỗ trợ lưu page ít hoạt động nhưng không có tốc độ của RAM.
- Demand paging đợi tới lần chạm; prefetching đoán page sắp dùng nên có thể tránh chờ, nhưng đoán sai sẽ tốn I/O và frame.
- Thrashing xảy ra khi hệ thống liên tục chuyển trang do working set không vừa tài nguyên.
- Có swap không đồng nghĩa có vấn đề; cần xem page-in/page-out và độ trễ.

## Tự kiểm tra

**Máy có swap là đang thiếu RAM trầm trọng?** Không nhất thiết; có thể chứa trang ít dùng.

**A có 6 page trong working set, B có 5 page khác, nhưng chỉ có 10 frame khả dụng. Tạm dừng B giúp gì và phải đánh đổi điều gì?** Nếu working set A không đổi và không có page dùng chung, 6 page của A có thể nằm trong RAM, giảm cạnh tranh. B không tiến triển trong lúc bị hoãn; khi chạy lại, nó có thể phải fault để nạp page của mình, nên admission control phân bổ thời gian tiến triển chứ không tạo thêm RAM.

**LRU chính xác luôn là chính sách kernel sử dụng?** Không. Đó là mô hình; hệ thống thực dùng chính sách/heuristic tùy implementation.

**A còn thiếu hai frame trong khi B đang giữ bốn frame không dùng; chính sách quota cố định có thể gây gì?** A vẫn fault trong phần quota của mình. Thay trang toàn cục có thể cho A mượn frame lạnh của B, nhưng B có thể phải fault lại khi chạy tiếp.

**Thêm swap có làm workload truy cập ngẫu nhiên nhanh như tăng RAM không?** Không; swap giúp sức chứa và khả năng xử lý áp lực, nhưng truy cập lưu trữ có latency khác RAM.

**Gom tám page 4 KiB thành một batch 32 KiB giúp điều gì, và không đảm bảo điều gì?** Có thể giảm số lượt yêu cầu I/O, nhưng tổng dữ liệu vẫn là 32 KiB; cách gom không tự bảo đảm atomicity, durability hay tốc độ cao hơn trong mọi workload.

## Đọc tiếp

Nối với [demand paging và page fault](/vi/notes/operating-system/demand-paging-page-faults/) để xem kernel xử lý một lần chạm trang cụ thể.

## Nguồn đối chiếu

Nguồn đọc chính là OSTEP trong PDF ở folder `book-os-network`: chương 21, trang PDF 241–248, trình bày cơ chế đưa page vào/ra và swap; chương 22, PDF 263–264, bàn về thrashing và admission control; chương 23 §23.4, PDF 272–273, mô tả clean/dirty page và gom page thành cụm khi ghi. Note giữ lại cơ chế gom I/O có thể áp dụng rộng, còn policy VAX/VMS riêng được loại khỏi lộ trình. [Bản web OSTEP chương 21](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-beyondphys.pdf) là đường dẫn đọc thêm. Phần replacement algorithm và workload nằm ở [note riêng](/vi/notes/operating-system/page-replacement-algorithms/).
