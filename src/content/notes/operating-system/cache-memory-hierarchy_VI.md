---
title: "Cache và hệ thống bộ nhớ: giữ dữ liệu cần dùng ở gần CPU"
category: "Operating System"
tags: ["cache", "memory hierarchy", "locality", "computer architecture"]
description: "Giải thích vì sao bộ nhớ được tổ chức thành nhiều tầng và chương trình tận dụng locality như thế nào."
updated: 2026-10-29
translationKey: "operating-system/cache-memory-hierarchy"
---

CPU có thể thực hiện phép tính nhanh hơn nhiều so với thời gian cần để lấy dữ liệu từ RAM. Nếu mỗi lần cộng đều phải chờ RAM, nhiều đơn vị tính toán sẽ không có việc. Máy tính giải quyết khoảng cách này bằng một hệ thống bộ nhớ nhiều tầng: phần nhỏ và nhanh nằm gần CPU, phần lớn hơn và chậm hơn nằm xa hơn.

Một sơ đồ khái niệm thường là:

```text
Thanh ghi → L1 cache → L2 cache → L3 cache → RAM → SSD/HDD
nhanh, nhỏ                                      lớn, bền hơn
```

Sơ đồ này không đảm bảo mọi CPU có đúng từng tầng hoặc cấu hình giống nhau. SSD/HDD cũng không phải cache của RAM theo cùng một nghĩa vật lý; sơ đồ nhấn mạnh sự đánh đổi về dung lượng, độ trễ và chi phí.

## Vì sao cache thường dùng SRAM còn RAM chính dùng DRAM?

SRAM và DRAM đều là bộ nhớ khả biến: khi mất nguồn, dữ liệu không còn được giữ. Khác biệt nằm ở cách mỗi loại lưu một bit. Một cell SRAM thường dùng mạch chốt gồm nhiều transistor; cấu hình sáu transistor là ví dụ phổ biến. Một cell DRAM thường dùng một transistor truy cập và một tụ điện để giữ điện tích biểu diễn bit.

| Đặc điểm | SRAM | DRAM |
| --- | --- | --- |
| Cách lưu một bit | Mạch chốt giữ trạng thái; cell sáu transistor là cấu hình phổ biến | Tụ điện giữ điện tích, một transistor dùng để truy cập cell |
| Khi đang có nguồn | Không cần chu kỳ refresh kiểu DRAM | Điện tích rò dần nên phải refresh theo chu kỳ |
| Đánh đổi thường gặp | Nhanh, nhưng tốn diện tích và chi phí hơn cho mỗi bit | Mật độ cao và chi phí mỗi bit thấp hơn, nhưng cần refresh |

Đây là xu hướng tổng quát, không phải cam kết về độ trễ của mọi chip. Thời gian truy cập thực tế còn phụ thuộc thiết kế, tổ chức bộ nhớ và đường truyền.

Sự đánh đổi này giúp giải thích vì sao CPU thường dùng SRAM cho cache nhỏ, gần lõi, còn RAM chính thường dùng DRAM để đạt dung lượng lớn với chi phí hợp lý. Đây không phải quy luật bắt buộc cho mọi hệ thống. Các con số dung lượng và thời gian truy cập trong bảng lịch sử của sách mô tả máy tính ở thời điểm xuất bản, không phải cấu hình CPU hiện nay.

## Cache lưu một bản sao để truy cập nhanh

Cache giữ bản sao của một phần dữ liệu từ tầng xa hơn. Khi CPU yêu cầu địa chỉ:

- **Cache hit:** dữ liệu có trong tầng cache đang kiểm tra.
- **Cache miss:** phải tìm ở tầng tiếp theo hoặc RAM, thường tốn lâu hơn.

Cache không chứa toàn bộ RAM. Nó giữ một tập con được chọn và thay thế khi cần chỗ. Phần cứng thường đưa dữ liệu theo **cache line**, một khối liên tiếp có kích thước phụ thuộc CPU. Do đó, đọc một byte có thể kéo theo nhiều byte lân cận.

Các tầng L1, L2, L3 thường khác nhau về dung lượng, độ trễ, chia sẻ giữa lõi và cách kết hợp. Không nên khẳng định một kích thước hoặc latency cụ thể cho mọi máy; hãy xem tài liệu CPU hoặc đo trên hệ thống đích.

### Cache miss không đồng nghĩa với page fault

Hai sự kiện này kiểm tra hai trạng thái khác nhau. Cache miss hỏi liệu **cache line** có nằm trong tầng cache đang tra hay không. Page fault nghĩa là CPU chưa thể hoàn tất lần truy cập địa chỉ ảo; kernel cần kiểm tra mapping, quyền truy cập và trạng thái resident để quyết định xử lý hay báo lỗi.

| Sự kiện | Ai xử lý tiếp? | Đường đi thường gặp |
| --- | --- | --- |
| Cache miss | Phần cứng cache và memory hierarchy | Tìm line ở tầng thấp hơn; nếu page đang ở RAM, nạp line rồi tiếp tục lệnh |
| Page fault | Kernel sau khi CPU trap | Kiểm tra vùng/quyền; có thể zero-fill, nối page từ page cache, đọc từ file hoặc swap, xử lý copy-on-write, hoặc báo truy cập sai |

Vì thế một cache miss trên page đang resident không cần gọi kernel. Ngược lại, page fault không phải lúc nào cũng đọc SSD/HDD: page có thể được tạo bằng zero-fill, đã có sẵn trong page cache, hoặc cần tách do copy-on-write. Chỉ khi backing phù hợp nằm trên thiết bị lưu trữ mới phải chờ I/O. Hình ảnh “page file là tầng dưới RAM” trong sách giúp hình dung nơi dữ liệu có thể được phục hồi, nhưng không phải một cache level mà CPU tự động tra như L1/L2. Hệ điều hành có thể dùng swap, đọc lại file hoặc tạo page mới tùy mapping; swap cũng không phải cấu hình bắt buộc của mọi máy.

Đọc [bài demand paging và page fault](/vi/notes/operating-system/demand-paging-page-faults/) để theo dõi đường đi qua kernel, backing store và lần chạy lại lệnh.

### Một dòng dữ liệu có nhất thiết nằm ở cả cache gần và xa?

Các tầng cache không phải lúc nào cũng giữ những tập dữ liệu lồng nhau như hình minh họa trong sách. **Inclusive (bao hàm)**, **exclusive (không trùng lặp)** và **non-inclusive (không bảo đảm bao hàm)** mô tả quan hệ dữ liệu giữa một cặp tầng hoặc giữa cache riêng của lõi với cache dùng chung.

| Chính sách | Quan hệ giữa các tầng | Hệ quả cần nhớ |
| --- | --- | --- |
| Inclusive | Mọi dòng có trong tầng gần hơn cũng có bản sao ở tầng thấp hơn. Ví dụ, L1 là tập con của L2. | Một dòng chiếm chỗ ở cả hai tầng. Nếu tầng thấp hơn đẩy bản sao ra, thiết kế phải vô hiệu hóa bản sao gần hơn để giữ chính sách. |
| Exclusive (không trùng lặp) | Với cặp tầng được nêu, một địa chỉ nằm ở tầng này hoặc tầng kia, không nằm ở cả hai cùng lúc. | Tránh giữ bản sao trùng giữa cặp tầng đó; việc chuyển dòng khi miss hoặc eviction phụ thuộc thiết kế. |
| Non-inclusive (không bảo đảm bao hàm) | Tầng thấp hơn không cam kết chứa mọi dòng đang có ở tầng gần hơn. Nhãn này tự nó không có nghĩa là tuyệt đối không có dòng trùng. | Không thể kết luận một dòng vắng ở LLC cũng vắng trong L1/L2; hệ thống có thể cần metadata hoặc snoop filter khác để tìm nơi đang giữ dòng. |

Vì vậy, câu “L1 là tập con của L2” đúng với cache inclusive nhưng không phải quy luật cho mọi CPU. Ví dụ cấu hình Cortex-A9 của AMD cho phép L1 data cache và L2 hoạt động theo kiểu exclusive; một tài liệu Intel mô tả LLC non-inclusive và giải thích rằng việc tìm cache line khi nó vắng ở LLC cần cơ chế theo dõi khác. Các chính sách này còn có thể khác nhau giữa L1/L2 và LLC trong cùng một bộ xử lý, nên hãy tra tài liệu đúng model thay vì cộng dung lượng cache một cách máy móc.

## Locality giúp cache đoán đúng dữ liệu cần giữ

Cache hoạt động hiệu quả vì nhiều chương trình thể hiện locality:

- **Temporal locality:** dữ liệu vừa dùng có khả năng sớm được dùng lại.
- **Spatial locality:** dữ liệu gần địa chỉ vừa dùng có khả năng được dùng tiếp.

Vòng lặp đọc mảng theo thứ tự thường tận dụng cả hai: phần tử kế tiếp gần phần tử hiện tại, và cùng một vùng có thể được truy cập lặp lại. Truy cập các node rải rác trong một cấu trúc liên kết có thể kém locality hơn, dù cả hai đều duyệt cùng số phần tử.

Locality là xu hướng, không phải bảo đảm. Một workload có thể vượt dung lượng cache, truy cập dữ liệu ngẫu nhiên hoặc dùng dữ liệu một lần. Trong trường hợp đó, cache hit rate thấp và lợi ích giảm.

Hai loại locality mô tả hai điều khác nhau. Đọc lại cùng một địa chỉ sau mỗi vòng có temporal locality, nhưng chưa cho thấy ta sẽ dùng các byte lân cận. Ngược lại, đọc một file liên tục rồi bỏ có spatial locality mà ít tái sử dụng dữ liệu. Đừng suy loại này tự động kéo theo loại kia khi phân tích một chương trình.

## Nơi đặt cache line: linh hoạt hay dễ tra cứu

Khi nạp block từ RAM, cache cần quy tắc xác định block đó được phép nằm ở đâu. **Direct-mapped** cho mỗi block đúng một vị trí: tra nhanh, nhưng hai block cùng ánh xạ vào một frame sẽ đẩy nhau ra dù cache còn chỗ khác. **Fully associative** cho block vào bất kỳ frame nào, giảm collision nhưng phải tìm tag trong nhiều vị trí. **N-way set-associative** chia cache thành set; block chỉ vào một set nhất định nhưng được chọn một trong N way trong set đó. Tăng associativity giảm một số conflict nhưng cần so sánh/chọn trong nhiều way và có thể tăng độ trễ/độ phức tạp. Thiết kế thật cân bằng dung lượng, latency, năng lượng và workload.

### Số set thay đổi nhóm block cạnh tranh

Giả sử cache có 12 line và 4 way mỗi set. Khi đó có `12/4=3` set. Trong mô hình modulo đơn giản, block `b` chỉ vào set `b % 3`; vì vậy các block 0, 3, 6 và 9 cùng tranh bốn way của set 0. Nếu đọc tiếp block 12, nó cũng vào set 0 và phải thay một trong bốn block, dù set 1 và set 2 còn trống. Tổng dung lượng chưa nói hết khả năng giữ dữ liệu: cách chia địa chỉ vào set cũng quyết định những block nào cạnh tranh.

Ví dụ này còn cho thấy không phải lúc nào cũng tách địa chỉ thành một nhóm bit index. Nếu số set là lũy thừa của hai, `block % số_set` tương đương lấy các bit thấp của số block. Với ba set, mô hình này cần phép chia dư. CPU thật có thể dùng hàm index hoặc hash riêng, nên phép modulo ở đây là mô hình học để theo dõi xung đột, không mô tả một CPU cụ thể.

### Theo một địa chỉ qua offset, set và tag

Giả sử một cache minh họa có **256 byte dữ liệu**, line 16 byte và 2 way mỗi set. Bỏ qua dung lượng metadata: cache có `256/16=16` line, tức `16/2=8` set. Với mô hình dùng địa chỉ vật lý theo byte và ánh xạ modulo đơn giản:

```text
block = address / 16        // Chia nguyên: block chứa byte cần đọc.
offset = address % 16       // Vị trí byte trong line.
set = block % 8             // Set duy nhất được phép chứa block.
tag = block / 8             // Phân biệt các block cùng set.
```

Địa chỉ `0x134`, tức 308, cho `block=19`, `offset=4`, `set=3`, `tag=2`. Trong địa chỉ 16-bit giả định, ta có 4 bit offset, 3 bit set và 9 bit tag: `[tag | set | offset]`. Cache kiểm tra hai way của set 3; một way chỉ hit khi **valid bit bật và tag bằng 2**. Chỉ trùng set chưa đủ: nhiều block khác nhau cùng vào set ấy.

Giữ cache ban đầu rỗng, đọc các địa chỉ `0x134, 0x1B4, 0x134, 0x234, 0x1B4`. Chúng lần lượt thuộc block 19, 27, 19, 35, 27; cả ba block đều ánh xạ vào set 3. Dùng LRU chính xác trong ví dụ, ta theo dõi:

| Lần đọc | Block/tag | Kết quả | Set 3 sau truy cập, từ cũ đến mới |
| --- | --- | --- | --- |
| `0x134` | 19/2 | Miss, nạp block 19 | 19 |
| `0x1B4` | 27/3 | Miss, nạp vào way trống | 19, 27 |
| `0x134` | 19/2 | Hit, đánh dấu 19 vừa được dùng | 27, 19 |
| `0x234` | 35/4 | Miss, thay block 27 | 19, 35 |
| `0x1B4` | 27/3 | Miss, thay block 19 | 35, 27 |

Cache vẫn còn chỗ trong các set khác, nhưng không thể chuyển block 27 sang đó. Đây là conflict miss. Tăng tổng dung lượng, tăng associativity hoặc đổi cách bố trí dữ liệu có thể thay kết quả; cần theo lại ánh xạ thay vì chỉ nhìn số byte cache còn trống. CPU thật có thể dùng hàm index phức tạp hơn và chính sách thay thế gần đúng; các số trên là mô hình học, không phải mô tả một CPU cụ thể.

## Working set, streaming và cache pollution

Một **working set** là nhóm code/data được chương trình dùng lặp lại trong một giai đoạn. Nếu working set vừa với tầng cache, temporal locality có thể tạo nhiều hit. Dữ liệu streaming được đọc một lần có spatial locality tốt nhưng temporal locality thấp; nạp toàn bộ vào cache có thể đẩy code hoặc dữ liệu sẽ được dùng lại ra ngoài (**cache pollution**). Nhiều kiến trúc tách I-cache và D-cache ở L1 một phần vì code và data có mẫu truy cập khác nhau. Chính sách streaming/non-temporal tùy CPU và không phải lúc nào cũng có lợi; cần đo workload.

## Khi cache đầy: chọn dòng nào để thay?

Khi miss cần nạp một dòng mới nhưng set tương ứng đã đầy, cache phải đẩy một dòng cũ ra. Chính sách thay thế cố tận dụng temporal locality: dòng vừa được dùng có thể còn được dùng lại sớm. Lý tưởng là bỏ dòng sẽ lâu nhất mới được cần lại, nhưng muốn biết điều đó phải đoán tương lai. **LRU** (least recently used) dùng lịch sử gần đây làm dấu hiệu; triển khai LRU chính xác có thể tốn mạch và thời gian, nên phần cứng thường dùng các chính sách gần đúng như pseudo-LRU. FIFO hoặc chọn ngẫu nhiên là những lựa chọn đơn giản hơn, đôi khi hợp với một số thiết kế. Metadata của pseudo-LRU ghi lại dấu hiệu về thứ tự sử dụng; nó không phải **dirty bit**. Dirty bit trong write-back cho biết line có thể khác tầng dưới, không cho biết line gần đây hay lâu rồi chưa được dùng.

Việc thay thế chỉ chọn trong các way của set mà địa chỉ được ánh xạ vào, chứ không nhất thiết được chọn bất kỳ dòng nào trên toàn cache. Vì vậy associativity và replacement cùng ảnh hưởng đến conflict miss. Không có chính sách nào luôn thắng trên mọi workload.

### LRU dùng quá khứ để đoán, không nhìn thấy tương lai

Giả sử cache có hai way, đang rỗng, và các block `A`, `B`, `C` đều ánh xạ vào cùng một set. Với chuỗi truy cập `A, B, C, A`, LRU diễn ra như sau:

| Truy cập | Kết quả | Cache sau truy cập |
| --- | --- | --- |
| `A` | Miss | `A` |
| `B` | Miss | `A, B` |
| `C` | Miss; đẩy `A` ra vì `A` lâu chưa được dùng hơn `B` | `C, B` |
| `A` | Miss; phải nạp lại `A` | `C, A` |

LRU có bốn miss trong bốn truy cập. Một chính sách lý tưởng biết trước phần còn lại của chuỗi sẽ đẩy `B` ra khi nạp `C`, vì `B` không được dùng lại còn `A` sắp được truy cập; lần đọc `A` cuối sẽ hit, tổng cộng ba miss. Chính sách đó thường gọi là **MIN/OPT**: nó là mốc so sánh offline, không thể triển khai như một heuristic thông thường vì cần biết tương lai. Ví dụ không chứng minh LRU luôn kém; nó cho thấy LRU là dự đoán từ lịch sử và không tối ưu trên mọi trace.

## Kích thước cache line là một đánh đổi

Dòng lớn tận dụng spatial locality nếu chương trình sớm dùng các byte lân cận. Nhưng với dung lượng cache cố định, dòng lớn làm giảm số dòng có thể giữ, có thể đưa dữ liệu không cần thiết vào cache và tốn thêm băng thông mỗi lần nạp. Dòng nhỏ giữ working set với độ hạt mịn hơn nhưng có thể bỏ lỡ lợi ích của truy cập tuần tự. Kích thước thực tế do kiến trúc chọn; đây là cách hiểu trade-off, không phải một tham số mà ứng dụng thường tự đổi.

## Ghi dữ liệu: write-through và write-back

Cache cũng phải quyết định khi CPU sửa dữ liệu. Với **write-through**, lần ghi được chuyển ngay xuống tầng thấp hơn; tầng dưới thấy bản cập nhật sớm hơn, đổi lại mỗi lần ghi tạo thêm lưu lượng. Với **write-back**, cache cập nhật bản sao của mình trước và hoãn ghi xuống tầng thấp hơn, thường tới lúc dòng bị đẩy ra hoặc có yêu cầu ghi trả. Cách này có thể giảm lưu lượng ghi lặp lại, nhưng cache phải theo dõi dòng đã bị sửa (dirty) và phối hợp đúng lúc ghi trả.

### Theo dấu hai store lên cùng một line

Xét mô hình đơn giản của một cache L1 và RAM bên dưới. Ban đầu `x = 0`, line đang ở L1 và đồng bộ với RAM. Giả sử cùng một core ghi `x = 1`, rồi `x = 2`, không có core khác truy cập và line chưa bị đẩy ra:

| Thời điểm | Write-through | Write-back |
| --- | --- | --- |
| Sau store `x = 1` | L1 và tầng dưới đều có `1`; line sạch trong mô hình này. | L1 có `1`, RAM còn `0`; line dirty. |
| Sau store `x = 2` | L1 và tầng dưới đều có `2`. | L1 có `2`, RAM vẫn `0`; dirty vẫn là một bit trạng thái, không phải bộ đếm số store. |
| Khi đẩy line dirty ra | Không cần ghi trả dữ liệu cũ từ L1 trong mô hình này. | Ghi phiên bản hiện tại của line xuống tầng dưới; giá trị `x` trở thành `2`. |

Write-back có thể gộp nhiều store vào một lần ghi trả ở mức mô hình này. Bảng theo dõi bản sao logic, không đếm chính xác số transaction vật lý: store buffer, kích thước ghi, nhiều tầng cache và giao thức thiết bị có thể thay đổi lưu lượng thực tế. Ví dụ giữ phạm vi một L1 và RAM để không gán chính sách đơn giản của sách thành hành vi của mọi CPU.

Trên máy nhiều lõi, mỗi lõi thường có cache riêng ở tầng gần CPU và có thể chia sẻ tầng cache lớn hơn. Khi một lõi ghi vào cache line mà lõi khác đang giữ, giao thức coherence phối hợp quyền sở hữu và tính nhất quán giữa các bản sao. **Write-back cũng không có nghĩa dữ liệu đã bền vững trên SSD/HDD**: cache CPU và độ bền sau mất điện là những vấn đề khác nhau.

Một quyết định khác là **làm gì khi store bị miss**. Write-allocate nạp hoặc cấp line rồi cập nhật nó; no-write-allocate chuyển lần ghi xuống tầng dưới mà không đưa line vào tầng cache này. Nếu chương trình sắp đọc lại vùng vừa ghi, write-allocate có thể giúp lần đọc sau hit; nếu chỉ ghi một luồng dữ liệu rồi không dùng lại, nạp line có thể chiếm cache mà không đem lại ích lợi. Store miss và chính sách write-through/write-back là hai câu hỏi tách biệt: một quyết định có đưa line vào cache hay không, quyết định kia nói dữ liệu đã sửa truyền xuống tầng dưới khi nào. Tổ hợp có thể phụ thuộc tầng cache và thiết kế. Với write-back, **dirty** nghĩa là bản sao đã được sửa so với tầng dưới; nó không có nghĩa line đã lâu chưa được dùng. Tuổi dùng gần đây phục vụ replacement, còn dirty state quyết định có cần ghi trả dữ liệu hay không.

## Cache miss có nhiều nguyên nhân

Một cách phân loại nhập môn:

1. **Compulsory miss:** lần đầu chạm tới một cache line.
2. **Capacity miss:** working set lớn hơn khả năng giữ dữ liệu hữu ích của cache.
3. **Conflict miss:** nhiều địa chỉ tranh cùng vị trí/set theo chính sách ánh xạ.

Đây là khung phân tích, không phải cách chẩn đoán hoàn hảo cho mọi CPU. Các bộ tiền nạp, cache nhiều tầng, chia sẻ giữa lõi và chính sách thay thế làm tình hình phức tạp hơn.

### Cache hit chưa có nghĩa lệnh dùng dữ liệu chạy ngay

Một load có thể tìm thấy dữ liệu ở L1 nhưng lệnh phụ thuộc vẫn phải đợi giá trị đi từ cache tới execution unit. Đây là **load-to-use latency**, khác với thời gian xử lý cache miss. Nếu lệnh sau phụ thuộc vào kết quả load, CPU chưa thể thực hiện lệnh đó; các lệnh độc lập khác vẫn có thể chạy trong lúc chờ. Vì vậy, một chuỗi pointer-chasing thường khó che độ trễ hơn phép tính có nhiều dữ liệu độc lập.

Khi cần tìm hiểu máy đang chạy, `lscpu --cache` cho biết dung lượng, loại và mức chia sẻ cache mà hệ điều hành nhận diện. Số liệu cụ thể phụ thuộc CPU; hãy dùng thông tin của đúng máy khi phân tích hiệu năng.

## Hit rate cao vẫn có thể để lại chi phí lớn

Xét mô hình đọc tuần tự từng yêu cầu, không chồng lấp: mỗi lần tra L1 mất 1 ns; nếu miss, phải chờ **thêm** 60 ns để hoàn tất việc lấy dữ liệu. Với 100 lần đọc, 95 hit và 5 miss, tổng thời gian là `100×1 + 5×60 = 400 ns`, trung bình 4 ns/lần. Vì 60 ns đã được định nghĩa là chi phí thêm sau lookup, không cộng chi phí lookup lần nữa vào miss penalty.

Theo giả định ấy, `AMAT = hit time + miss rate × miss penalty`. Nếu thiết kế khác giảm miss rate từ 5% xuống 2% nhưng tăng lookup từ 1 lên 2 ns, trung bình mới là `2 + 0,02×60 = 3,2 ns`: ít miss hơn bù được lookup chậm hơn trong ví dụ này. Nếu penalty chỉ còn 5 ns, thiết kế đầu đạt `1,25 ns`, còn thiết kế sau `2,1 ns`; lựa chọn lại đảo chiều.

Đây là phép tính kỳ vọng trong mô hình đã cho, không phải benchmark. CPU ngoài thứ tự có thể chồng lấp nhiều miss, một số load nằm trên đường phụ thuộc quan trọng hơn các load khác, và tranh băng thông có thể thay penalty. AMAT giúp thấy vì sao phải cân bằng hit time, miss rate và penalty; nó chưa thay thế phép đo thời gian chạy chương trình.

## Một ví dụ: duyệt ma trận

Trong ngôn ngữ lưu mảng hai chiều theo hàng, duyệt từng hàng thường đọc địa chỉ liên tiếp:

```c
for (int row = 0; row < n; row++)
  for (int col = 0; col < n; col++)
    total += matrix[row][col];
```

Nếu đổi thứ tự vòng lặp để bước giữa hai lần đọc nhảy qua một đoạn lớn, chương trình có thể sử dụng ít byte hữu ích trên mỗi cache line hơn. Tuy nhiên, kết quả phụ thuộc layout, kích thước ma trận, compiler và máy. Hãy benchmark đúng chương trình; đừng biến một ví dụ thành quy luật cho mọi ngôn ngữ và cấu trúc dữ liệu.

## Cache và nhiều lõi

Khi nhiều lõi có bản sao của cùng một dòng cache, một lõi ghi dữ liệu có thể yêu cầu các bản sao khác được cập nhật hoặc vô hiệu hóa để giữ tính nhất quán. Giao thức coherence giúp các lõi nhìn thấy quy tắc phù hợp, nhưng giao tiếp giữa cache có chi phí.

Hai biến độc lập nằm cùng một cache line có thể làm các lõi liên tục tranh quyền sở hữu dòng đó — hiện tượng thường gọi false sharing. Chương trình đúng về mặt logic vẫn có thể chậm vì bố trí dữ liệu. Đây là vấn đề tối ưu nâng cao; trước tiên cần đo và phân biệt với contention do cùng sửa một biến.

## Cache không đồng nghĩa với bền vững

CPU cache chủ yếu giúp truy cập nhanh; không nên nhầm nó với bản sao bền vững trên đĩa. Dữ liệu đang ở cache có thể chưa được ghi về RAM hoặc thiết bị. Hệ điều hành và phần cứng có các cơ chế riêng cho thứ tự ghi và tính bền vững. Ta sẽ gặp lại sự khác biệt này khi học filesystem và crash consistency.

## Tóm tắt

- Hệ thống bộ nhớ nhiều tầng cân bằng tốc độ, dung lượng và chi phí.
- SRAM thường đổi diện tích và chi phí mỗi bit để lấy tốc độ; DRAM đổi lấy mật độ cao hơn bằng việc phải refresh.
- Inclusive, exclusive và non-inclusive quyết định liệu các tầng cache có giữ bản sao trùng nhau hay không.
- Cache miss là lần tìm cache line không thấy ở tầng đang tra; page fault cần kernel xử lý ánh xạ địa chỉ ảo.
- Cache giữ bản sao của dữ liệu để giảm số lần đi tới tầng chậm hơn.
- Temporal và spatial locality giải thích vì sao một số mẫu truy cập có hit rate tốt.
- Cache miss, truy cập ngẫu nhiên và tranh chấp giữa lõi có thể làm chương trình chờ.
- Cache CPU không tự bảo đảm dữ liệu đã bền vững trên thiết bị lưu trữ.

## Tự kiểm tra

**Page đã resident trong RAM nhưng line cần đọc không có ở L1: điều đó có bắt buộc gây page fault không?** Không. Đây có thể chỉ là cache miss; phần cứng tìm line ở tầng thấp hơn, nạp nó rồi tiếp tục. Page fault chỉ xuất hiện nếu lần truy cập cũng cần kernel xử lý mapping, residency hoặc quyền truy cập.

**Nếu SRAM nhanh hơn, vì sao không dùng SRAM cho toàn bộ RAM?** Mỗi bit SRAM thường cần nhiều transistor và diện tích hơn, nên làm bộ nhớ dung lượng lớn bằng SRAM sẽ tăng diện tích chip và chi phí. DRAM dùng cell dày đặc hơn nên phù hợp hơn cho RAM chính dung lượng lớn; hệ thống chấp nhận refresh và độ trễ khác để có dung lượng đó. Cả hai vẫn mất dữ liệu khi mất nguồn.

**Nếu một địa chỉ có trong L1, ta có thể suy ra nó cũng có trong LLC không?** Chỉ khi chính sách và cặp tầng cụ thể bảo đảm điều đó. Với inclusive, bản sao phải có ở tầng thấp hơn; với exclusive, hai tầng trong cặp không cùng giữ bản sao; với non-inclusive, LLC có thể không có dòng ấy dù L1/L2 vẫn giữ. Vì thế, “không thấy trong LLC” không đủ để kết luận cache riêng của lõi cũng không có dữ liệu.

**Cache hit có nghĩa dữ liệu được lấy từ RAM nhanh hơn?** Không; hit ở một tầng cache nghĩa là dữ liệu được tìm thấy tại tầng đó.

**Duyệt mảng tuần tự luôn nhanh hơn mọi cách duyệt khác?** Không thể khẳng định nếu chưa biết layout, workload và nền tảng; locality là lý do nên đo mẫu truy cập.

**Cache coherence đồng nghĩa mọi truy cập giữa các lõi không tốn chi phí?** Không. Nó giúp duy trì quy tắc nhất quán nhưng có thể tạo truyền thông và tranh chấp.

**Write-back cache ghi `x=1`, rồi `x=2`; nếu line bị đẩy ra sau đó thì tầng dưới nhận giá trị nào? Write-allocate trả lời câu hỏi này không?** Tầng dưới nhận phiên bản hiện tại `x=2` khi line dirty được ghi trả; hai store trước đó có thể được gộp trong mô hình này. Write-allocate không quyết định lúc ghi trả. Nó chỉ nói cache có nạp line khi store miss hay bỏ qua không đưa line vào cache.

**Cache có 12 line, 4-way; ta đọc các block 2, 5, 8, 11 rồi 14. Vì sao block thứ năm có thể gây eviction dù còn tám line ở set khác?** Cả năm đều có `block % 3 = 2`, nên chỉ set 2 được chứa chúng. Bốn way đầu đầy; block 14 phải thay một trong bốn theo chính sách replacement. Các way ở set 0 và set 1 không thể nhận block này.

**Trong ví dụ set 3, nếu chỉ đọc luân phiên block 19 và 27 sau hai lần nạp đầu, cache 2-way còn miss không? Nếu đổi sang direct-mapped cùng dung lượng 256 byte thì sao?** Với 2-way và không có truy cập khác, hai block cùng được giữ nên các lần sau hit. Direct-mapped có 16 set: `19 mod 16=3`, `27 mod 16=11`, nên hai block này cũng cùng tồn tại. Tăng associativity không tự làm mọi cặp địa chỉ tốt hơn; khi giữ tổng dung lượng, số set cũng đổi. Với cặp block 19 và 35, direct-mapped mới va chạm vì cả hai vào set 3.

**Một load hit ở L1 nhưng lệnh kế tiếp dùng kết quả của nó. Vì sao CPU vẫn có thể phải đợi?** Vì giá trị cần thời gian để đi từ cache tới execution unit. Lệnh độc lập có thể chạy trong lúc đó, nhưng lệnh phụ thuộc chưa thể bắt đầu.

## Đọc tiếp

Cache là một phần của hệ thống bộ nhớ. Học sâu hơn về không gian địa chỉ, paging và bộ nhớ ảo trong topic [Kiến trúc máy tính và bộ nhớ](/vi/notes/topics/computer-architecture-and-memory/).

Nguồn: *Inside the Machine*, chương 11, trang in 215–233 (PDF 237–255); [Intel Technology Journal, tập 17, số 1](https://www.intel.com/content/dam/www/public/us/en/documents/research/2013-vol17-iss-1-intel-technology-journal.pdf), trang PDF 12–15, về cell SRAM/DRAM và đánh đổi của hệ thống bộ nhớ; [AMD Zynq 7000 Technical Reference Manual: cấu hình L1/L2 exclusive](https://docs.amd.com/r/en-US/ug585-zynq-7000-SoC-TRM/Exclusive-L2-L1-Cache-Configuration); [Intel Xeon Scalable: thay đổi chính sách LLC](https://www.intel.com/content/www/us/en/developer/articles/technical/xeon-processor-scalable-family-technical-overview.html); [Cornell CS 3410: Caches](https://courses.cs.cornell.edu/cs3410/2026sp/notes/caches.html) về cache và write policy; [bài tập cache MIT 6.004](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/e3780374f88b6201126fccda717635f7_caches_worksheet.pdf) về phân rã địa chỉ và AMAT. Lệnh quan sát cache: [`lscpu`](https://man7.org/linux/man-pages/man1/lscpu.1.html).
