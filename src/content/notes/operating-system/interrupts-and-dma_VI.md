---
title: "Interrupt và DMA: để CPU không phải chờ từng byte"
category: "Operating System"
tags: ["interrupt", "dma", "io", "device"]
description: "Phân tích interrupt handler, deferred work và DMA trong một lần truyền dữ liệu thiết bị."
sources:
  - title: "Linux kernel: Dynamic DMA mapping API"
    url: "https://docs.kernel.org/core-api/dma-api.html"
  - title: "Linux kernel: Bus-independent device I/O"
    url: "https://docs.kernel.org/driver-api/device-io.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
updated: 2026-10-29
translationKey: "operating-system/interrupts-and-dma"
---

CPU có thể gửi request tới thiết bị rồi đợi, nhưng chờ bận liên tục sẽ lãng phí chu kỳ tính toán. Interrupt và DMA cho phép thiết bị báo sự kiện và chuyển dữ liệu theo khối, để CPU làm việc khác trong lúc I/O đang diễn ra.

## Thiết bị có giao diện và giao thức riêng

CPU, RAM và thiết bị thường nối qua các lớp interconnect khác nhau. Bộ nhớ cần băng thông cao nên nằm gần CPU; bus nhanh thường tốn kém và bị giới hạn về chiều dài/kết nối, trong khi bus ngoại vi chậm hơn có thể nối nhiều thiết bị. Đây là một mô hình khái niệm; máy hiện đại dùng nhiều loại fabric và controller khác nhau.

Thiết bị cũng có hai mặt: **giao diện** mà driver nhìn thấy và **phần triển khai bên trong**. Một giao diện minh họa có thanh ghi trạng thái, lệnh và dữ liệu. Driver kiểm tra thiết bị sẵn sàng, chuyển dữ liệu, ghi lệnh rồi nhận completion hoặc lỗi qua status/interrupt. Thiết bị thật có thể dùng queue, descriptor, doorbell hay protocol phức tạp hơn, nhưng nguyên tắc vẫn là driver phải tuân thủ giao thức của nó.

## Chọn polling hay interrupt?

Polling đọc thanh ghi trạng thái lặp đi lặp lại cho tới khi thiết bị sẵn sàng. Cách này đơn giản và có thể nhanh nếu thao tác hoàn tất gần như ngay lập tức; với thiết bị chậm, CPU chỉ tốn thời gian quay vòng kiểm tra.

Interrupt đảo cách chờ: kernel gửi yêu cầu, cho tiến trình ngủ hoặc chạy việc khác, rồi thiết bị báo khi có kết quả. Như vậy CPU và thiết bị có thể làm việc chồng lấp. Nhưng interrupt cũng có chi phí vào handler, đổi tiến trình và quay lại. Khi thiết bị rất nhanh, chi phí đó có thể lớn hơn việc polling vài lần. Một cách kết hợp là polling trong một khoảng ngắn rồi mới chuyển sang chờ interrupt.

Ở tải mạng cao, mỗi gói tin tạo một interrupt có thể khiến CPU chỉ lo xử lý interrupt mà không kịp chạy ứng dụng để tiêu thụ gói tin. Polling có kiểm soát hoặc gộp nhiều completion thành một interrupt giúp giảm overhead; đổi lại, gộp lâu làm tăng latency. Vì thế không có một chế độ luôn tốt nhất: lựa chọn phụ thuộc tốc độ thiết bị, tải và mục tiêu latency.

## Interrupt đi vào kernel như thế nào?

Thiết bị phát tín hiệu interrupt. CPU lưu đủ trạng thái, chuyển sang handler đã đăng ký và vào chế độ đặc quyền. Handler xác định nguồn, đọc trạng thái thiết bị, xác nhận interrupt và thực hiện phần công việc cần nhanh.

Không nên làm công việc dài hoặc có thể block trong hard interrupt handler. Kernel thường đẩy phần xử lý nặng sang cơ chế deferred work như softirq/workqueue tùy hệ thống. Interrupt có thể bị mask, gộp hoặc phân phối lên CPU khác.

## DMA chuyển dữ liệu theo vùng

DMA giảm việc CPU phải chuyển từng byte, nhưng không loại CPU khỏi đường đi. Trên Linux, địa chỉ ảo CPU không mặc định là địa chỉ mà thiết bị dùng được. Driver ánh xạ buffer bằng DMA API để nhận `dma_addr_t`; ánh xạ có thể thất bại nếu thiết bị không truy cập được vùng đó. IOMMU hoặc bounce buffer có thể giúp, nhưng driver vẫn phải xử lý lỗi map.

Một chu kỳ truyền có thể hình dung như sau:

1. Driver sở hữu buffer và chuẩn bị descriptor: địa chỉ DMA, độ dài, hướng truyền.
2. Driver dùng API map/sync phù hợp rồi công bố descriptor theo thứ tự thiết bị yêu cầu.
3. Driver báo controller bắt đầu, thường qua register/doorbell.
4. Thiết bị DMA đọc buffer (`DMA_TO_DEVICE`) hoặc ghi dữ liệu vào buffer (`DMA_FROM_DEVICE`).
5. Thiết bị báo hoàn tất; driver kiểm tra trạng thái, chuyển ownership về CPU nếu cần sync, rồi bỏ mapping khi thiết bị không còn dùng buffer.

Buffer và descriptor phải còn sống đến đúng thời điểm hoàn tất. Mapping coherent không có nghĩa bỏ mọi memory barrier; CPU vẫn phải công bố descriptor trước khi báo thiết bị. Dùng DMA API để xử lý address translation, mapping, cache sync và ownership thay vì tự đoán physical address ([Linux DMA API](https://docs.kernel.org/core-api/dma-api.html)). DMA cũng không đồng nghĩa zero-copy toàn tuyến: các lớp khác vẫn có thể tạo bản sao.

Hai timeline trong §36.5 cho thấy phần CPU mà DMA có thể giải phóng. Trong timeline PIO, CPU dùng ba ô `c` để copy dữ liệu trước khi thiết bị tiếp tục; trong timeline DMA, bộ điều khiển thực hiện các ô copy trong lúc CPU chạy process khác. Các timeline đơn giản hóa thời gian để tách chi phí copy khỏi thời gian thiết bị; DMA vẫn chiếm băng thông bộ nhớ và cần CPU khởi tạo request, xử lý completion. Vì vậy kết luận đúng là CPU bớt copy trực tiếp, không phải truyền dữ liệu “miễn phí”.

Trên hệ có IOMMU, thiết bị có thể được giới hạn vào vùng địa chỉ DMA được ánh xạ. Đây là lớp bảo vệ bổ sung, không nên giả định mọi thiết bị/máy có cùng cấu hình. Dữ liệu từ thiết bị cần được xem là đầu vào không đáng tin nếu protocol không xác thực.

## Ordering và coherency

CPU, cache và thiết bị có thể quan sát bộ nhớ theo cách cần đồng bộ. Driver phải đảm bảo descriptor được ghi xong trước khi báo thiết bị bắt đầu; sau khi DMA hoàn tất, CPU phải thấy dữ liệu mới. API kernel cung cấp memory barrier/cache sync phù hợp nền tảng.

Code user space không nên tự thay thế các primitive driver bằng cách ghi vào địa chỉ thiết bị tùy tiện. Một lỗi ordering có thể hiếm khi xảy ra, khó tái hiện và phụ thuộc kiến trúc.

## Driver che giấu giao thức riêng của thiết bị

Các thiết bị có thanh ghi và giao thức khác nhau. Driver chứa phần hiểu giao thức đó; subsystem phía trên gọi giao diện chung, chẳng hạn block read/write, thay vì tự biết cách điều khiển từng loại ổ. Cách phân lớp này giúp filesystem dùng được nhiều thiết bị qua cùng một giao diện.

Đổi lại, giao diện chung có thể làm mất chi tiết mà một thiết bị cụ thể cung cấp, ví dụ mã lỗi giàu thông tin bị rút gọn thành lỗi I/O chung. Driver cũng là phần mềm chạy trong vùng đặc quyền, nên lỗi ở đây có thể ảnh hưởng toàn hệ thống. Khi điều tra sự cố, cần phân biệt lỗi ứng dụng/filesystem, lỗi block layer và lỗi driver/controller thay vì gom tất cả thành “ổ đĩa hỏng”.

Một driver đĩa đơn giản thường chờ thiết bị sẵn sàng, ghi địa chỉ block và số sector vào thanh ghi, phát lệnh đọc/ghi, rồi xử lý completion. Với đọc, handler lấy dữ liệu và đánh thức tiến trình đang chờ; sau đó driver có thể khởi chạy request kế tiếp trong hàng đợi. Thứ tự cụ thể tùy giao thức và driver, nhưng vòng đời request–completion này là mẫu hữu ích để hiểu I/O bất đồng bộ.

### Theo dấu hai request trong driver IDE giáo khoa của xv6

OSTEP dùng một driver IDE đơn giản trong xv6 để cho thấy queue, sleep và interrupt phối hợp ra sao. Đây là mô hình minh họa một request một sector bằng thanh ghi IDE và programmed I/O (PIO); nó không mô tả Linux hiện tại hay thiết bị NVMe.

Giả sử process A cần đọc sector 10, rồi process B yêu cầu sector 20:

Trace dưới đây giả sử cả hai request đều thành công. Nhánh lỗi của giao thức IDE được tách riêng sau bảng.

| Bước | Queue và thiết bị | Process đang chờ |
| --- | --- | --- |
| A gửi yêu cầu | Driver khóa queue, thêm A vào queue đang rỗng, chờ IDE không còn busy và đã ready, rồi ghi sector count, LBA và lệnh READ vào thanh ghi | A chưa thể hoàn tất |
| A chờ completion | Driver đưa buffer A vào `sleep` trên buffer với `ide_lock`; cơ chế sleep nhả khóa khi A chờ để request khác có thể vào queue | A ngủ thay vì quay vòng hỏi thiết bị |
| B gửi yêu cầu | Driver nối B vào cuối queue `[A, B]`; vì A vẫn ở đầu, lệnh B chưa được phát | B cũng chờ lượt của nó |
| IDE báo interrupt cho A | Handler khóa queue; với READ, nó đọc dữ liệu từ data port vào buffer A bằng PIO, đánh dấu buffer hợp lệ, xóa trạng thái dirty rồi đánh thức A | A trở thành runnable, nhưng chưa chắc đang chạy |
| Handler tiếp tục queue | Khi còn giữ khóa, handler bắt đầu request kế tiếp của B rồi mới kết thúc | A chỉ tiếp tục sau khi scheduler cho chạy và nó lấy lại được khóa |

Điểm dễ nhầm là **wakeup không phải bàn giao CPU**. Interrupt handler có thể đánh thức A rồi phát lệnh cho B trước khi A thực sự chạy lại. Khi A được schedule, nó kiểm tra trạng thái buffer dưới khóa rồi mới rời đường chờ. Trình tự này giúp completion của A không làm mất request B và cũng tránh giả định rằng tiến trình được đánh thức sẽ chạy ngay.

Đường WRITE hơi khác ở bước truyền dữ liệu: driver phát lệnh WRITE rồi chép sector từ buffer qua data port bằng `outsl`; khi thiết bị báo xong, handler đánh dấu buffer hoàn tất và xử lý queue tiếp theo. READ dùng `insl` trong handler để lấy dữ liệu. Cả hai nhánh trong ví dụ đều dùng PIO; phần DMA phía trên giải thích cách bộ điều khiển có thể thay CPU làm việc copy. Driver thật có protocol, batch size và phương thức truyền riêng; source code xv6 chỉ giúp thấy một state machine tối giản.

### Completion không đồng nghĩa với thành công

Interrupt cho biết thiết bị cần được phục vụ hoặc request đã tới một trạng thái hoàn tất; nó không tự chứng minh thao tác thành công. Giao thức IDE được mô tả ngay sau Figure 36.4 yêu cầu driver đọc status sau mỗi operation. Nếu bit `ERROR` bật, driver đọc error register để biết chi tiết hơn, chẳng hạn `UNC` (dữ liệu không thể sửa) hoặc `ABRT` (lệnh bị hủy).

Vì vậy, một READ kết thúc với `ERROR=1` không được trả lên như buffer chứa dữ liệu hợp lệ. Đường xử lý đầy đủ phải giữ kết quả lỗi của request và để caller nhận thất bại; nó vẫn cần đánh thức process đang ngủ để process không chờ vô hạn.

Cách đặt ranh giới này cũng giúp đọc đúng Figure 36.5: code `ide_intr()` trong hình được ghi là giản lược, và nó đặt `B_VALID` mà không kiểm tra status/error register. Hình minh họa queue, sleep, interrupt và wakeup; nó không phải một triển khai hoàn chỉnh của nhánh báo lỗi mà §36.8 vừa mô tả.

**Tự kiểm tra:** Interrupt của A vừa đánh thức process A. Có thể kết luận B chưa được gửi tới đĩa cho tới khi A chạy lại không?

**Lời giải:** Không. Trong ví dụ xv6, handler đánh thức A rồi lấy request kế tiếp và khởi chạy B khi vẫn xử lý completion. `wakeup` chỉ làm A đủ điều kiện chạy; scheduler có thể cho B đã được gửi xuống thiết bị xử lý trước khi A lấy CPU.

## Gói mạng tốc độ cao: NAPI

Linux dùng **NAPI** để xử lý event mạng theo lượt. Interrupt báo rằng queue có công việc; driver lên lịch NAPI và giữ interrupt tương ứng ở trạng thái mask trong lúc poll. Hàm poll xử lý tối đa `budget` packet nhận. Nếu còn việc, nó trả về rằng đã dùng hết ngân sách và kernel gọi poll tiếp; khi queue cạn, driver hoàn tất NAPI rồi bật lại interrupt. Ngân sách giới hạn một lượt để một queue không chiếm CPU mãi. NAPI có thể chạy trong softirq hoặc threaded mode tùy cấu hình ([Linux NAPI](https://docs.kernel.org/networking/napi.html)).

NAPI là cơ chế điều phối polling; nó tự nó không gộp interrupt phần cứng. Card mạng có thể dùng interrupt coalescing để báo một batch thay vì từng packet; chờ batch lớn hơn giảm overhead nhưng làm tăng độ trễ. Vì vậy khi tuning cần xem throughput, p50/p99 latency, ngân sách mỗi lượt, queue depth và mức CPU, không chỉ đếm interrupt.

## Tóm tắt

- Interrupt báo CPU về sự kiện; handler cần ngắn và xử lý phần nặng theo cơ chế phù hợp.
- Polling hợp với thao tác rất nhanh; interrupt giúp CPU làm việc khác khi thiết bị chậm. Có thể kết hợp polling ngắn với interrupt.
- DMA truyền khối dữ liệu giữa thiết bị và RAM, giảm công việc copy của CPU.
- Driver quản lý buffer lifetime, địa chỉ, quyền và đồng bộ.
- Driver giấu giao thức riêng sau giao diện subsystem chung, nhưng lớp trừu tượng có thể làm mất một số chi tiết thiết bị.
- Trong driver xv6 minh họa, process ngủ trên buffer; interrupt hoàn tất request hiện tại, đánh thức waiter và có thể khởi chạy request kế tiếp trước khi waiter chạy lại.
- Status/error register phân biệt request đã kết thúc với request thành công; code xv6 trong hình giản lược nhánh báo lỗi.
- Ordering giữa CPU và thiết bị cần barrier/cache sync theo API nền tảng.
- Gộp interrupt giảm overhead nhưng có thể tăng latency; tải interrupt quá cao còn có thể làm đói ứng dụng.
- NAPI kết hợp thông báo interrupt với polling có ngân sách để xử lý packet theo batch.
- DMA cần mapping, ownership, ordering và buffer lifetime đúng theo API nền tảng.

## Tự kiểm tra

**DMA xong thì CPU chắc chắn nhìn thấy dữ liệu mới ngay?** Driver phải tuân thủ quy tắc coherency và đồng bộ phù hợp.

**Interrupt handler có nên chờ đĩa hoàn tất?** Không; handler không nên block theo kiểu thông thường.

**Gộp interrupt chỉ có lợi?** Nó giảm overhead nhưng đổi lại độ trễ.

**IDE báo interrupt sau READ, nhưng status có `ERROR=1` và error register có `UNC`. Có nên trả buffer như một lần đọc thành công?** Không. Driver phải giữ và truyền kết quả lỗi lên caller; interrupt chỉ báo sự kiện, còn status/error cho biết request thất bại.

## Đọc tiếp

Áp dụng các khái niệm này vào thiết bị lưu trữ trong bài HDD, SSD và latency.
