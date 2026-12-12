---
title: "RAID levels và write hole"
category: "Operating System"
tags: ["storage", "raid", "parity", "durability"]
description: "Tính dung lượng RAID phổ biến, hiểu degraded mode, parity write hole và cache protection."
updated: 2026-10-29
translationKey: "operating-system/raid-levels-write-hole"
---

RAID thường hiện ra phía filesystem như một dãy block có thể đọc và ghi. Khi nhận logical I/O, controller hoặc software RAID ánh xạ block logic thành một hay nhiều I/O vật lý; ứng dụng có thể dùng array mà không cần biết các ổ được ghép ra sao. Bên trong, một RAID phần cứng có thể gồm processor chạy firmware, DRAM đệm dữ liệu, vùng nhớ không mất điện để bảo vệ write và logic tính parity. Tên RAID level cho biết cách bố trí dữ liệu chính, không mô tả hết controller, cache hay failure semantics. Các phép so sánh dưới đây dùng mô hình fail-stop: mỗi ổ hoặc đang hoạt động, hoặc đã hỏng vĩnh viễn và hệ thống phát hiện được. Mô hình này bỏ qua sector không đọc được trên ổ vẫn hoạt động và silent corruption; các lỗi đó cần cơ chế kiểm tra và phục hồi khác.

## Striping và kích thước chunk

RAID 0 rải các block luân phiên qua các ổ để tận dụng song song, nhưng không có redundancy: mất một member có thể làm mất toàn bộ array. Với chunk một block và `N` ổ, logical block `A` nằm ở disk `A % N`, offset `A / N` (chia nguyên). Nếu mỗi chunk có `C` block, tính `q = floor(A / C)`: disk là `q % N`; offset vật lý là `floor(q / N) × C + (A % C)`. Ví dụ `N = 4`, `C = 2`, block logic `A = 14`: `q = 7`, nên block nằm ở disk `3`, offset `2` trên disk đó. Các phép chia trong ánh xạ này là chia nguyên.

Chunk nhỏ giúp một request lớn trải qua nhiều ổ và tăng parallelism bên trong request. Nếu request được chia thành các phần chạy song song, latency của cả request còn phụ thuộc phần chậm nhất trong các ổ tham gia. Chunk lớn giữ nhiều dữ liệu liên tiếp trên một ổ; một request đơn lẻ có thể chạm ít ổ hơn, nhưng nhiều request độc lập vẫn có thể chạy đồng thời. Chọn chunk size cần dựa trên workload và kích thước request, không có một giá trị tốt nhất cho mọi array.

## Dung lượng danh nghĩa

Với `N` ổ, mỗi ổ có `B` block:

- RAID 0: gần `N × B`, không redundancy.
- RAID 1 mirror hai bản: gần `(N × B) / 2` block usable.
- RAID 5: gần `(N - 1) × B`, thường chịu một member failure.
- RAID 6: gần `(N - 2) × B`, thường chịu hai member failure.
- RAID 10: thường gần `(N/2) × B` với số ổ chẵn; failure tolerance phụ thuộc pattern.

Filesystem metadata, reserve, spare và khác dung lượng ổ làm usable khác con số tính nhanh.

## Ước lượng throughput từ một ổ

Latency trả lời một request mất bao lâu; throughput cho biết một hệ thống hoàn thành bao nhiêu dữ liệu trong một khoảng thời gian. Hai đại lượng này đổi khác theo workload. Với truy cập tuần tự, phần lớn thời gian có thể dành cho việc truyền dữ liệu. Với truy cập ngẫu nhiên, seek và chờ đĩa quay thường chiếm phần lớn thời gian.

Gọi `S` là bandwidth của một ổ khi truyền tuần tự và `R` là throughput của ổ đó dưới một luồng request ngẫu nhiên nhỏ. Ví dụ trong sách dùng seek trung bình `7 ms`, rotational delay `3 ms`, tốc độ truyền `50 MB/s`:

- Một request tuần tự `10 MB` mất khoảng `7 + 3 + 200 = 210 ms`, vì truyền `10 MB` ở `50 MB/s` mất `200 ms`. Vậy `S ≈ 10 MB / 0,210 s ≈ 47,62 MB/s`, gần tốc độ tối đa của ổ.
- Một request ngẫu nhiên `10 KB` mất khoảng `7 + 3 + 0,195 = 10,195 ms`. Theo quy ước KB/MB và phép làm tròn của ví dụ trong sách, `R ≈ 0,981 MB/s`. Thời gian định vị làm throughput thấp hơn rất nhiều dù lượng dữ liệu nhỏ.

Các con số này chỉ là mô hình tính toán của sách, không phải benchmark của ổ hiện đại. Khi so sánh array, cần giữ nguyên định nghĩa workload, request size, số request đồng thời và đơn vị.

Với mô hình RAID 1 hai bản sao đang đồng bộ, một lần ghi cần cập nhật cả hai bản; thời điểm báo hoàn tất còn phụ thuộc implementation và chính sách cache. Nếu mất điện sau khi bản đầu đã ghi nhưng trước bản còn lại, hai bản có thể lệch nhau. Một cách xử lý là ghi bền ý định cập nhật vào log trước, rồi mới ghi các bản; khi khởi động lại, recovery phát lại phần cập nhật còn dang dở. Controller phần cứng có thể giữ log trong vùng RAM không mất điện để tránh ghi log riêng xuống đĩa trên mỗi thao tác. Đây là một giải pháp thiết kế; không thể suy ra mọi RAID đều có cơ chế đó chỉ từ tên RAID 1.

Đọc có thể chọn một trong hai bản, nên nhiều lượt đọc ngẫu nhiên có thể phân phối qua các ổ; ghi phải cập nhật mọi bản sao. Tuy nhiên, đọc tuần tự không nhất thiết đạt băng thông của tất cả ổ. Nếu các block liên tiếp lần lượt được đọc từ những member khác nhau, mỗi ổ trong cặp có thể chỉ nhận một block rồi phải chờ qua block bị bỏ qua trên bề mặt; trong mô hình sách, kết quả là khoảng `(N/2) × S`. Đọc ngẫu nhiên có thể phân phối đều hơn và đạt gần `N × R`.

RAID 10 thường stripe qua các cặp mirror; RAID 01 thường mirror hai nhóm stripe. Cách bố trí cụ thể ảnh hưởng nhóm ổ nào cùng hỏng thì làm mất dữ liệu, nên “RAID 1+0” và “RAID 0+1” không nên được xem là cùng một sơ đồ.

RAID 4 dành một ổ cho parity; mỗi stripe còn lại chứa các block dữ liệu. XOR theo từng bit cho phép tái tạo một block bị mất: XOR các block dữ liệu còn đọc được với parity sẽ cho ra block thiếu. RAID 5 dùng cùng nguyên tắc nhưng luân phiên ổ chứa parity giữa các stripe. Cả hai có dung lượng danh nghĩa `(N - 1) × B` và trong mô hình fail-stop chịu được một ổ hỏng.

Parity được tính theo từng bit giữa các block. Nếu `P_old = C0 XOR C1 XOR C2 XOR C3`, thay một block `C2` bằng `C2_new` thì `P_new = P_old XOR C2_old XOR C2_new`. Ví dụ `0 XOR 0 XOR 1 XOR 1 = 0`; đổi `C2` từ `1` thành `0` thì parity mới là `0 XOR 1 XOR 0 = 1`. XOR cả block theo từng bit, không phải XOR một con số đại diện cho block.

Ghi toàn stripe có thể tránh đọc dữ liệu cũ: controller tính parity từ toàn bộ block dữ liệu mới, rồi ghi các block dữ liệu và parity song song. Ghi nhỏ thường không có đủ dữ liệu để làm vậy. Với cách read-modify-write, controller đọc data cũ và parity cũ, tính parity mới bằng công thức trên, rồi ghi data mới và parity mới: hai lượt đọc cộng hai lượt ghi, tổng cộng bốn physical I/O cho một logical write trong mô hình cơ bản.

Có cách additive parity khác: đọc tất cả data block không bị thay, XOR chúng với data mới để tính parity, rồi ghi data và parity. Nếu `N` bao gồm cả một ổ parity thì cách này cần `N - 2` lượt đọc và hai lượt ghi, tổng `N` I/O; read-modify-write cần bốn. Theo số I/O, additive có lợi khi `N < 4`, bằng nhau khi `N = 4`, và read-modify-write ít I/O hơn khi `N > 4`. Số lượt I/O không tự quyết định latency nếu các thao tác có thể chạy song song khác nhau.

Trong RAID 4, mọi stripe đặt parity lên cùng một ổ. Hai ghi nhỏ vào hai stripe khác nhau có thể dùng hai cặp ổ dữ liệu riêng, nhưng vẫn cùng tranh chấp ổ parity; vì mỗi logical write cần đọc rồi ghi parity, ổ đó tuần tự hóa các cập nhật và trở thành nút thắt. Nếu một ổ đạt throughput `R`, riêng hai thao tác parity cho mỗi logical write giới hạn throughput ghi nhỏ lý tưởng của RAID 4 ở khoảng `R/2`, dù ta thêm ổ dữ liệu.

RAID 5 luân phiên ổ giữ parity giữa các stripe. Chẳng hạn, ghi block `1` cùng parity trên disk `4`, và ghi block `10` cùng parity trên disk `2`, có thể chạm hai cặp ổ tách biệt và chạy đồng thời. Khi nhiều ghi độc lập được cân bằng đều, các ổ có thể bận tương đối đồng đều; vì mỗi logical write vẫn tạo bốn I/O vật lý, throughput ghi nhỏ lý tưởng xấp xỉ `(N/4) × R`. RAID 5 vì thế phân tán nút thắt; nó không xóa chi phí bốn I/O của từng ghi nhỏ.

## So sánh các mức trong cùng mô hình

Giả sử có `N` ổ giống nhau, mỗi ổ chứa `B` block; `S` và `R` là throughput tuần tự và ngẫu nhiên của một ổ; `T` là latency của một I/O đến một ổ. Bảng dưới dùng mô hình đơn giản trong sách: nhiều request đủ để tận dụng song song, không tính overhead controller, cache, filesystem hay rebuild.

| Mức | Dung lượng hữu ích | Đọc/ghi tuần tự | Đọc ngẫu nhiên | Ghi ngẫu nhiên |
| --- | --- | --- | --- | --- |
| RAID 0 | `N × B` | `N × S` / `N × S` | `N × R` | `N × R` |
| RAID 1, mirror hai bản | `(N × B) / 2` | `(N/2) × S` / `(N/2) × S` | `N × R` | `(N/2) × R` |
| RAID 4 | `(N - 1) × B` | `(N - 1) × S` / `(N - 1) × S` | `(N - 1) × R` | `R / 2` |
| RAID 5 | `(N - 1) × B` | `(N - 1) × S` / `(N - 1) × S` | `N × R` | `(N/4) × R` |

RAID 0 không chịu được một ổ hỏng; RAID 1 bảo đảm chịu một ổ hỏng và có thể chịu nhiều hơn nếu chúng rơi vào các mirror pair khác nhau; RAID 4/5 trong mô hình chuẩn chịu một ổ hỏng. Với một request đơn lẻ, sách xấp xỉ latency đọc của cả bốn mức là `T`; ghi RAID 0/1 là `T`, còn RAID 4/5 là `2T`. Khi ghi mirror, hai lần ghi chạy song song nhưng phải chờ bản chậm hơn; khi cập nhật parity, lần đọc cũ và lượt ghi mới diễn ra theo hai pha.

Mô hình gợi ý cách chọn chứ không hứa hiệu năng sản phẩm: RAID 0 ưu tiên throughput và dung lượng khi chấp nhận không có redundancy; RAID 1 hợp với nhiều lượt đọc ngẫu nhiên và muốn khôi phục nhanh từ một ổ lỗi, đổi lại mất dung lượng; RAID 5 tiết kiệm dung lượng hơn mirror nhưng ghi nhỏ kém hơn; với ghi tuần tự lớn, RAID 4/5 có thể tận dụng full-stripe write. Workload thực tế thường trộn request, vì vậy phải đo cùng một trace và cấu hình.

## Đo workload thật

Để đo một array đang dùng, chạy `fio` trên file thử nghiệm ở filesystem nằm trên array; chọn block size, tỷ lệ đọc/ghi, mức đồng thời và thời lượng gần workload thật. Ghi IOPS, throughput cùng các percentile latency như p50/p99, rồi so kết quả với cùng cấu hình khi array khỏe mạnh và trong lúc rebuild ở môi trường thử nghiệm. So sánh RAID 5 với mirror phải tính cả dung lượng, chi phí parity của ghi nhỏ và khả năng chịu lỗi; RAID 1 có thể phân phối một số lượt đọc qua các bản sao nhưng vẫn phải ghi mọi bản. RAID 0 chỉ phù hợp khi chấp nhận không có redundancy. Xem [tài liệu fio](https://fio.readthedocs.io/en/latest/fio_doc.html) về workload, thời gian chạy và latency.

## Những câu hỏi nằm ngoài bảng so sánh

Chương sách còn nhắc RAID 2/3 trong taxonomy ban đầu, RAID 6 để chịu nhiều ổ hỏng hơn, hot spare để bắt đầu thay ổ lỗi, hiệu năng khi array degraded hoặc đang rebuild, và software RAID. Các mục này được nêu như hướng cần xét thêm chứ chương không đưa đủ mô hình để so sánh định lượng. Bài [rebuild, scrubbing và failure mode](/vi/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) giải thích cửa sổ rebuild và lỗi sector tiềm ẩn; chính sách hot spare và consistency cụ thể vẫn phụ thuộc implementation. Không nên lấy bảng fail-stop ở trên làm bảo đảm cho mọi array.

## Parity write hole

Parity phải nhất quán với data trong cùng stripe. Mất điện giữa các lần ghi data/parity có thể để lại mismatch; khi rebuild, parity sai có thể tái tạo dữ liệu sai. Trên Linux md, hãy phân biệt các consistency policy: `bitmap` giúp giới hạn vùng cần resync; `journal` ghi transaction để phát lại sau shutdown bất thường; RAID 5 có thể dùng Partial Parity Log (PPL) để khép write hole. PPL lưu partial parity trước khi dispatch các lần ghi, giúp khôi phục tính nhất quán sau crash nhưng không bảo vệ dữ liệu đang bay khỏi mất mát; md cũng không cho dùng PPL cùng write-intent bitmap. Chi tiết nằm trong [tài liệu md RAID](https://docs.kernel.org/admin-guide/md.html#consistency-policy) và [tài liệu PPL](https://docs.kernel.org/driver-api/md/raid5-ppl.html). Cách bảo vệ cụ thể phụ thuộc RAID implementation.

RAID có thể báo degraded và tiếp tục chạy; chạy tiếp lâu tăng rủi ro. Thay ổ, scrub và rebuild cần theo runbook, không rút ổ theo đèn nhấp nháy nếu chưa xác định slot.

## Reliability không phải durability end-to-end

RAID chịu một số ổ hỏng, nhưng ứng dụng vẫn cần flush/ordering đúng, filesystem consistency và backup. Controller có thể xác nhận write khi data còn trong cache volatile nếu cấu hình sai.

### Bài tập mô phỏng: lần theo ánh xạ và chi phí I/O

Bài tập Chương 38 (PDF tr. 458) dùng `raid.py` để nối ba câu hỏi: logical block nằm ở đâu trên các ổ, một request sinh ra những thao tác vật lý nào, và cách phân bố các thao tác ấy ảnh hưởng thời gian hoàn tất ra sao. Các bảng dưới đây dùng đúng simulator trong [bài tập OSTEP](https://github.com/remzi-arpacidusseau/ostep-homework/tree/master/file-raid); kết quả là của mô hình giáo khoa này, không phải benchmark ổ đĩa thật.

#### 1. Một logical block đi qua các RAID level

Với 4 ổ, chunk 4 KiB, một block mỗi request, seed `0` và miền địa chỉ 0–19, simulator sinh lần lượt các logical block `16, 8, 10, 15, 9`. Ký hiệu `D2/5` nghĩa là ổ 2, physical offset 5. Bảng ghi nơi chứa dữ liệu của request đọc; RAID 1 chỉ đọc một bản sao, còn parity không được tính là nơi chứa dữ liệu người dùng.

| Logical block | RAID 0 | RAID 1 | RAID 4 | RAID 5 left-symmetric | RAID 5 left-asymmetric |
| ---: | --- | --- | --- | --- | --- |
| 16 | D0/4 | D0/8 | D1/5 | D0/5 | D1/5 |
| 8 | D0/2 | D0/4 | D2/2 | D0/2 | D3/2 |
| 10 | D2/2 | D1/5 | D1/3 | D1/3 | D1/3 |
| 15 | D3/3 | D3/7 | D0/5 | D3/5 | D0/5 |
| 9 | D1/2 | D2/4 | D0/3 | D1/3 | D1/3 |

Có thể tự tính từng hàng từ số block. Gọi `D` là số ổ, `b` là logical block, `c` là số block trong một chunk, `q = floor(b/c)` là chunk chứa block đó và `r = b mod c` là vị trí bên trong chunk.

- **RAID 0:** ổ `q mod D`, offset `floor(q/D) × c + r`.
- **RAID 1:** đặt cặp mirror số `q mod (D/2)` lên các ổ `2p` và `2p+1`; offset chung là `floor(q/(D/2)) × c + r`. Simulator chỉ đọc một bản sao và chọn ổ dựa trên offset vật lý.
- **RAID 4:** ổ dữ liệu `q mod (D−1)`, offset `floor(q/(D−1)) × c + r`; parity luôn ở ổ `D−1`.
- **RAID 5:** đặt `s = floor(q/(D−1))`, `col = q mod (D−1)`, `rotate = s mod D`, `p = D−1−rotate`; parity ở ổ `p`, offset là `s × c + r`. Left-asymmetric chọn ổ dữ liệu `col + 1` khi `col ≥ p`, nếu không thì chọn `col`; left-symmetric chọn `(col−rotate) mod D`.

Hai layout RAID 5 chứa cùng dữ liệu và parity nhưng có thứ tự cột khác nhau. Vì thế chúng có thể đặt cùng logical block lên các ổ khác nhau, như block 16 trong bảng.

Có một khác biệt đáng chú ý giữa phần mô tả và mã simulator: README nói bộ cân bằng đọc RAID 1 chọn bản sao theo tính chẵn lẻ của logical block; `raid.py` thực tế chọn theo `physical offset % 2`. Ví dụ block logic 10 là số chẵn nhưng offset của nó là 5, nên source đọc từ ổ thứ hai trong cặp D0–D1. Đây là quy tắc của simulator, không phải một thuật toán cân bằng đọc bắt buộc của RAID 1.

#### 2. Chunk lớn làm thay đổi nơi dữ liệu gặp nhau

Với RAID 0 bốn ổ, các logical block 0–7 cho hai cách chia sau. `4 KiB` tương ứng một block trong mỗi chunk; `8 KiB` tương ứng hai block.

| Logical block | Chunk 4 KiB | Chunk 8 KiB |
| ---: | --- | --- |
| 0 | D0, offset 0 | D0, offset 0 |
| 1 | D1, offset 0 | D0, offset 1 |
| 2 | D2, offset 0 | D1, offset 0 |
| 3 | D3, offset 0 | D1, offset 1 |
| 4 | D0, offset 1 | D2, offset 0 |
| 5 | D1, offset 1 | D2, offset 1 |
| 6 | D2, offset 1 | D3, offset 0 |
| 7 | D3, offset 1 | D3, offset 1 |

Chunk lớn giữ nhiều dữ liệu liền kề trên cùng ổ. Vì vậy một request nhỏ có thể dùng ít ổ hơn, trong khi request đủ lớn vẫn trải qua nhiều ổ. Chunk size không làm mất dữ liệu nhưng đổi mức song song và hình dạng I/O mà tầng dưới nhìn thấy.

#### 3. “Đảo ngược” mapping không phải phép nghịch đảo duy nhất

Cờ `-r` yêu cầu simulator in các thao tác vật lý thay vì dòng logical operation. Hãy dùng output đó để quan sát một request đã thành các lượt đọc/ghi nào, nhất là với parity write. Đây là chế độ trình bày đầu ra: source vẫn chạy thuật toán RAID theo chiều tiến và không suy ra duy nhất request ban đầu từ các thao tác vật lý. Nhiều lịch logical khác nhau có thể tạo ra cùng một tập thao tác, nên không nên hiểu `-r` là bộ giải mã ánh xạ hai chiều.

#### 4. Request đọc và ghi tạo bao nhiêu I/O?

Xét một request căn hàng tại logical block 0, 4 ổ và chunk 4 KiB. Mỗi ô dưới đây là tổng số thao tác vật lý do một request đọc hoặc một request ghi sinh ra. Với request ghi RAID 4/5, simulator dùng quy tắc parity của nó: nếu phần stripe được thay đổi đủ lớn, nó đọc các block chưa đổi để tính parity mới; nếu không, nó đọc dữ liệu cũ cùng parity cũ.

| Kích thước request | RAID 0: đọc / ghi | RAID 1: đọc / ghi | RAID 4: đọc / ghi | RAID 5: đọc / ghi |
| ---: | ---: | ---: | ---: | ---: |
| 8 KiB | 2 / 2 | 2 / 4 | 2 / 4 | 2 / 4 |
| 12 KiB | 3 / 3 | 3 / 6 | 3 / 4 | 3 / 4 |
| 16 KiB | 4 / 4 | 4 / 8 | 4 / 8 | 4 / 8 |

Bốn ổ parity có ba block dữ liệu trong một stripe. Bởi vậy một ghi 12 KiB căn hàng phủ đúng một stripe: RAID 4/5 ghi ba block dữ liệu và parity mà không cần đọc dữ liệu cũ. Request 8 KiB chỉ đổi một phần stripe; request 16 KiB phủ một stripe rồi chạm thêm block ở stripe kế tiếp. Kết quả I/O vì thế không chỉ phụ thuộc kích thước request mà còn phụ thuộc điểm bắt đầu và ranh giới stripe.

### Đọc kết quả timing của `raid.py`

Chế độ `-t` dùng mô hình cố ý nhỏ: block 4 KiB, mỗi ổ có 100 track với 100 block mỗi track, seek 10 ms và truyền một block 0,1 ms. Mỗi ổ xử lý hàng đợi thao tác theo thứ tự được đưa vào; thời gian hoàn tất array là thời gian của ổ kết thúc muộn nhất. Trong source, bước nhảy ngắn hơn 100 block hoặc cùng track chỉ cộng khoảng cách nhân 0,1 ms; bước nhảy xa hơn cộng seek và truyền dữ liệu. Mô hình này giúp nhìn ra ổ bận nhất, nhưng không mô phỏng đầy đủ queue/controller, chi phí mỗi lệnh, cache, flush, parity computation hay firmware.

Các bảng sau là output đã chạy từ `raid.py` upstream với seed cố định `1`; request là 4 KiB, trừ phần ghi rõ kích thước khác. Đơn vị là mili giây. Những số này giúp so sánh bên trong cùng mô hình, không dự đoán thời gian của array thật. Có thể tái tạo một hàng random-write bằng lệnh dưới đây; đổi `-w 100` thành `-w 0` để chạy reads, rồi đổi `-D` và `-L` để so số ổ và RAID level. Với Q8, dùng `-W seq` và thay `-S` cùng `-n` theo bảng.

```sh
python3 raid.py -s 1 -D 4 -C 4k -n 100 -S 4k -W rand -R 10000 -w 100 -L 5 -t -c
```

#### 5–7. Đổi số ổ và tỷ lệ đọc/ghi

Mỗi workload có 100 request ngẫu nhiên. Khi tăng số ổ, RAID 1 dùng số ổ chẵn để tạo các cặp mirror.

| Số ổ | RAID 0 đọc | RAID 1 đọc | RAID 4 đọc | RAID 5 đọc |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 492,8 | 498,5 | 1.002,3 | 498,5 |
| 4 | 263,6 | 264,6 | 414,1 | 263,9 |
| 8 | 140,9 | 142,2 | 187,1 | 141,9 |
| 16 | 75,0 | 82,5 | 97,6 | 76,0 |

| Số ổ | RAID 0 ghi | RAID 1 ghi | RAID 4 ghi | RAID 5 ghi |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 492,8 | 1.002,3 | 1.002,3 | 1.002,3 |
| 4 | 263,6 | 492,8 | 977,1 | 552,6 |
| 8 | 140,9 | 263,6 | 957,2 | 296,1 |
| 16 | 75,0 | 140,9 | 885,5 | 185,7 |

Với seed và trace này, RAID 4 bị chậm rõ khi ghi: mọi parity update dồn lên một ổ cố định. Khi thêm ổ, các ổ dữ liệu được chia tải nhưng parity disk vẫn phải xử lý toàn bộ parity, nên nút nghẽn không biến mất. RAID 5 luân phiên parity giữa các ổ; chi phí ghi tăng so với RAID 0 nhưng không dồn toàn bộ parity vào một ổ. RAID 1 phải ghi cả hai bản sao. Đây là lời giải thích cho trace đã chọn, không phải thứ hạng cố định cho mọi workload.

#### 8. Request tuần tự và kích thước request

Lần chạy này giữ 100 request tuần tự. Vì vậy mỗi hàng kích thước có tổng lượng dữ liệu khác nhau; bảng cho thấy kích thước request tăng làm số request cố định chuyển nhiều byte hơn, chứ chưa phải so sánh cùng dung lượng.

| Kích thước | RAID 0 đọc / ghi | RAID 1 đọc / ghi | RAID 4 đọc / ghi | RAID 5 đọc / ghi |
| ---: | ---: | ---: | ---: | ---: |
| 4 KiB | 12,5 / 12,5 | 14,9 / 15,0 | 13,4 / 13,4 | 13,3 / 13,4 |
| 8 KiB | 15,0 / 15,0 | 19,9 / 20,0 | 16,7 / 16,7 | 16,7 / 16,7 |
| 12 KiB | 17,5 / 17,5 | 24,9 / 25,0 | 20,0 / 20,0 | 20,0 / 20,0 |
| 16 KiB | 20,0 / 20,0 | 29,9 / 30,0 | 23,4 / 23,4 | 23,3 / 23,4 |

Để so cùng lượng dữ liệu, một trace khác ghi tuần tự 96 block logic (384 KiB) trên bốn ổ, chunk 4 KiB. Thay kích thước request làm đổi số lần gửi request và cách chúng khớp với stripe:

| Kích thước request | Số request | RAID 4 ghi: physical I/O / ms | RAID 5 ghi: physical I/O / ms |
| ---: | ---: | ---: | ---: |
| 4 KiB | 96 | 384 / 13,2 | 384 / 13,2 |
| 8 KiB | 48 | 256 / 13,2 | 256 / 13,2 |
| 12 KiB | 32 | 128 / 13,2 | 128 / 13,2 |
| 16 KiB | 24 | 192 / 13,2 | 192 / 13,2 |

Request 12 KiB trùng đúng độ rộng ba block dữ liệu của stripe, nên mỗi request có thể ghi full stripe và tránh đọc dữ liệu/parity cũ. Request 16 KiB bắt đầu một stripe mới sau mỗi bốn block; nó thường chạm hai stripe, nên lại cần parity I/O cho phần stripe chưa đủ. Trong mô hình này số thao tác đổi nhưng thời gian làm tròn vẫn 13,2 ms, vì không có chi phí cố định cho mỗi request và lịch đĩa giản lược chi phối kết quả. Không được suy ra rằng số I/O không quan trọng trên phần cứng.

**Câu hỏi chuyển giao.** Bốn ổ, chunk 8 KiB: một stripe RAID 4/5 chứa bao nhiêu dữ liệu trước parity? Ba ổ mang dữ liệu, nên stripe chứa `3 × 8 = 24 KiB` dữ liệu và 8 KiB parity. Một request ghi tuần tự căn hàng 24 KiB có thể ghi trọn stripe; request 32 KiB đi thêm 8 KiB vào stripe kế tiếp và phần cuối đó cần cập nhật parity riêng.

**Trong ví dụ bốn ổ, vì sao request 12 KiB thuận lợi cho RAID 4/5?** Vì nó vừa đúng ba block dữ liệu của một stripe. Có thể ghi data mới cùng parity mà không đọc các block cũ.

**RAID 4 thêm ổ thì parity bottleneck có tự biến mất không?** Không. Ổ dữ liệu được chia tải trên nhiều ổ hơn, nhưng parity vẫn nằm trên một ổ cố định trong RAID 4.

## Tóm tắt

- Usable capacity tùy RAID level, member count và metadata.
- RAID 10 tolerance phụ thuộc ổ nào hỏng, không chỉ số lượng.
- Parity write hole là nguy cơ khi crash giữa update data/parity.
- Cache protection, scrub và rebuild policy quan trọng.
- Redundancy không thay durability của app hay backup.
- Đánh giá RAID bằng cùng trace và request size; logical I/O có thể thành nhiều physical I/O.

## Tự kiểm tra

**RAID 5 mọi cặp ổ hỏng đều sống?** Không; thông thường chỉ chịu một member failure.

**RAID 10 chịu được bất kỳ hai ổ?** Không; pattern hỏng trong cùng mirror pair có thể làm mất array.

**RAID 4 có `N = 8` ổ, trong đó một ổ parity. Thay một block dữ liệu: additive parity cần 8 I/O, còn read-modify-write cần 4. Cách nào tốn ít I/O hơn?** Read-modify-write. Cách additive đọc `N - 2 = 6` block dữ liệu chưa đổi rồi ghi block mới và parity, tổng 8; read-modify-write đọc data cũ và parity cũ rồi ghi data mới và parity mới, tổng 4. Đây là phép so đếm I/O theo mô hình sách, không tính khác biệt về song song hóa.

**Theo mô hình bảng, tám ổ RAID 5 đạt bao nhiêu throughput khi có nhiều ghi ngẫu nhiên nhỏ độc lập?** `(N/4) × R = 2R`, với giả định request đủ để phân bố đều qua các ổ. Mỗi logical write vẫn tạo bốn I/O vật lý; con số này không dự báo được hiệu năng một controller thật.

**Trace 384 KiB có 128 I/O ở request 12 KiB nhưng 384 I/O ở request 4 KiB mà cả hai vẫn ra 13,2 ms. Vậy số I/O không quan trọng?** Không. Mô hình không tính chi phí cố định cho mỗi lệnh; thời gian chủ yếu đến từ lịch truy cập tuần tự giản lược. Trên thiết bị thật, số I/O, queue và chi phí controller vẫn có thể làm thời gian khác.

**Controller ACK write đảm bảo media bền?** Cần kiểm tra cache protection/flush semantics.

## Đọc tiếp

Đọc tiếp [rebuild, scrubbing và failure mode](/vi/notes/operating-system/raid-rebuild-scrubbing-and-failure-modes/) để xem các lỗi vượt qua mô hình fail-stop; bài [crash consistency và journaling](/vi/notes/operating-system/crash-consistency-and-journaling/) giải thích thêm cách filesystem xử lý cập nhật dở dang.
