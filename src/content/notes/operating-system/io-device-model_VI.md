---
title: "I/O device: từ system call tới thiết bị"
category: "Operating System"
tags: ["io", "device", "driver", "operating system"]
description: "Theo đường đi của một yêu cầu I/O qua system call, kernel, driver, controller và thiết bị."
sources:
  - title: "Linux kernel: Bus-independent device I/O"
    url: "https://docs.kernel.org/driver-api/device-io.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
  - title: "Linux SCSI result to block status mapping"
    url: "https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_lib.c"
  - title: "Linux block status and errno mapping"
    url: "https://github.com/torvalds/linux/blob/master/block/blk-core.c"
  - title: "Linux SG_IO result and sense-buffer handling"
    url: "https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_ioctl.c"
  - title: "Chou et al., An Empirical Study of Operating System Errors"
    url: "https://www.cs.columbia.edu/~junfeng/papers/metrics/"
  - title: "Swift et al., Improving the Reliability of Commodity Operating Systems"
    url: "https://pages.cs.wisc.edu/~swift/papers/improving-reliability.pdf"
updated: 2026-10-29
translationKey: "operating-system/io-device-model"
---

Ứng dụng thường yêu cầu đọc một file hoặc ghi ra socket, không điều khiển tín hiệu điện của ổ đĩa hay card mạng. Hệ điều hành biến yêu cầu mức cao thành các lệnh phù hợp với thiết bị thông qua nhiều lớp: API, kernel subsystem, driver, controller và phần cứng.

## Một yêu cầu đọc đi qua đâu?

```text
ứng dụng → system call → filesystem/block layer → driver
         → controller/device → hoàn tất → dữ liệu trả về
```

Với một buffered read không bật `O_DIRECT`, giả sử ứng dụng đọc 4 KiB ở vị trí `offset` bằng `read(fd, buffer, 4096)`. Kernel kiểm tra descriptor/quyền và tìm dữ liệu trong page cache. Cache hit có thể trả dữ liệu mà không chạm storage device. Cache miss khiến filesystem xác định block cần đọc; block layer có thể gộp request, xếp hàng và gửi xuống driver. Driver chuẩn bị descriptor/buffer cho controller, thiết bị đọc dữ liệu và báo completion. Kernel hoàn tất đường đi rồi trả số byte thực đọc hoặc lỗi. Nếu file ngắn hơn 4 KiB, `read` có thể trả ít byte mà không phải lỗi.

Không phải thiết bị nào cũng qua block layer: socket đi qua network stack và driver mạng; USB input đi theo đường subsystem của nó. Phần bất biến là các lớp chuyển từ hợp đồng của ứng dụng sang giao thức mà thiết bị hiểu, rồi chuyển completion hoặc error ngược lên.

Với một yêu cầu file thông thường, có thể hình dung lớp cụ thể như sau: POSIX `read` → filesystem → giao diện block chung → block layer → giao diện riêng của thiết bị → driver SCSI/ATA/NVMe → controller. Ứng dụng và filesystem không phải tự biết thanh ghi của từng ổ. Lớp chung giúp thay thiết bị mà không đổi chương trình, nhưng có thể gộp nhiều mã lỗi riêng thành một lỗi I/O chung.

## Lớp trừu tượng có thể làm lỗi bớt chi tiết

Giả sử một ổ đĩa SCSI không đọc được một vùng dữ liệu. Ở giao thức thiết bị, lỗi có thể đi kèm **sense data**: mã cho biết nhóm lỗi và thông tin bổ sung để chẩn đoán. Tệp mô tả I/O thông thường không nhất thiết chuyển nguyên bộ chẩn đoán đó cho ứng dụng. Lệnh `read()` có thể chỉ trả `-1` và đặt `errno` thành `EIO`; ứng dụng biết lần đọc thất bại, nhưng không thể chỉ từ `EIO` mà kết luận chính xác thiết bị báo gì.

Điều đó không có nghĩa Linux vứt bỏ mọi chi tiết lỗi SCSI. Lớp SCSI của Linux đọc sense data để xử lý lỗi và quyết định có thử lại hay không. Khi chuyển kết quả xuống block layer, một số loại lỗi vẫn có trạng thái riêng, chẳng hạn lỗi môi trường lưu trữ, hết chỗ, xung đột reservation hoặc lỗi đường truyền; các trường hợp không phân loại được có thể thành lỗi I/O chung. Ở giao diện block thông thường, một trạng thái chung như vậy có thể hiện lên thành `EIO`. Có thể xem các bước ánh xạ trong [mã xử lý kết quả SCSI](https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_lib.c) và [mã đổi giữa block status với errno](https://github.com/torvalds/linux/blob/master/block/blk-core.c).

Một chương trình chẩn đoán có thể dùng giao diện **SG_IO** để gửi lệnh SCSI và nhận lại status cùng sense buffer nếu thiết bị, driver, quyền truy cập và lệnh cho phép. Linux điền status vào header và sao chép sense buffer sang vùng đệm mà ứng dụng cung cấp ([mã hoàn tất SG_IO](https://github.com/torvalds/linux/blob/master/drivers/scsi/scsi_ioctl.c)). Vì vậy, điều cần nhớ là **mỗi lớp đưa ra một hợp đồng khác nhau**: API file đơn giản hóa điều ứng dụng cần xử lý hằng ngày; công cụ chẩn đoán chuyên dụng có thể hỏi sâu hơn. Chi tiết có thể bị ẩn ở một ranh giới, nhưng không nhất thiết biến mất khỏi toàn bộ hệ thống.

| Người gọi | Thường nhận được gì? | Không nên suy ra điều gì? |
| --- | --- | --- |
| Chương trình gọi `read()` | Số byte, hoặc lỗi như `EIO` | Không thể suy ra riêng từ `EIO` rằng sector nào hỏng hay ổ đĩa trả mã SCSI nào |
| Công cụ gửi lệnh qua SG_IO | Status của lệnh và sense data nếu đường đi hỗ trợ, cho phép | Không phải mọi thiết bị hay mọi lỗi đều cung cấp cùng một bộ chẩn đoán |

Ví dụ SCSI so với ATA/IDE trong OSTEP minh họa cái giá tiềm tàng của một giao diện chung: tầng trên có thể chỉ thấy một lỗi đọc chung dù thiết bị biết thêm nguyên nhân. Đây là ví dụ trong bối cảnh sách trình bày, không phải quy luật rằng mọi thiết bị hiện đại hay mọi đường I/O Linux đều làm mất cùng một thông tin.

## Vì sao driver làm tăng gánh nặng bảo trì của kernel?

Driver nằm ở ranh giới giữa kernel và thiết bị: kernel cần giao diện ổn định, còn mỗi thiết bị có giao thức, tình huống lỗi và tốc độ phát triển riêng. Vì driver chạy với quyền kernel, một lỗi không được xử lý đúng có thể làm sai trạng thái I/O hoặc ảnh hưởng toàn hệ thống. Số lượng thiết bị và biến thể khiến phần code dành cho driver lớn, dù một máy cụ thể chỉ cần nạp những driver phù hợp với phần cứng của nó.

OSTEP dẫn hai kết quả nghiên cứu cũ để minh họa quy mô của vấn đề. Chou và cộng sự (2001) khảo sát 21 snapshot Linux trong bảy năm, chỉ tính phần kiến trúc x86. Trong các snapshot Linux 1.0 và 2.4.1, driver chiếm khoảng 70% phần mã được đo; ở các phiên bản giữa kỳ, tỷ lệ giảm xuống hơn 50%. Đây là tỷ trọng trong cây mã nguồn được khảo sát, không phải tỷ lệ code đang chạy trên mọi máy. Nghiên cứu đó cũng đo một số loại lỗi mà các static checker cụ thể có thể phát hiện: với một số checker, **tỷ lệ lỗi trên số cơ hội được kiểm tra** ở driver cao gấp khoảng 3–7 lần phần còn lại của kernel. Con số này không nói driver có 7 lần mọi loại bug.

Swift, Bershad và Levy (2003) nêu driver là nguồn gây lỗi hệ thống đáng kể và dẫn số liệu đương thời rằng 85% các failure được báo cáo trên Windows XP liên quan tới driver. Cùng bài báo nghiên cứu Nooks, một cách ly driver trong protection domain nhẹ để hạn chế một số lỗi driver lan sang kernel và hỗ trợ phục hồi. Cả tỷ lệ Windows XP lẫn Nooks đều thuộc bối cảnh nghiên cứu đầu những năm 2000; không dùng chúng như thống kê hay mô tả kiến trúc hệ điều hành ngày nay. Bài báo và phạm vi của hai nghiên cứu được tóm tắt trong [nghiên cứu của Chou và cộng sự](https://www.cs.columbia.edu/~junfeng/papers/metrics/) và [nghiên cứu Nooks](https://pages.cs.wisc.edu/~swift/papers/improving-reliability.pdf).

Sách cũng lưu ý rằng driver thường do những người không thuộc nhóm phát triển lõi kernel viết. Nên hiểu đây là một rủi ro tổ chức có thể gặp: người viết hiểu phần cứng rất rõ nhưng chưa chắc nắm hết các quy tắc nội bộ kernel; điều đó không phải đánh giá mọi tác giả driver. Hệ quả thiết kế vẫn còn giá trị: interface rõ, kiểm tra lỗi đầy đủ, review và cơ chế cách ly giúp giảm tác động khi một driver sai.

**Tự kiểm tra:** nếu nghiên cứu nói driver chiếm khoảng 70% mã nguồn Linux trong một số snapshot cũ, có nghĩa máy Linux đang chạy nạp toàn bộ số driver ấy không? **Không.** Tỷ lệ mô tả cây mã nguồn được đếm; mỗi máy chỉ dùng một phần driver. Tương tự, tỷ lệ lỗi 3–7 lần chỉ áp dụng cho một số loại lỗi và cách đo trong nghiên cứu, không phải mọi kernel hay mọi thế hệ driver.

## Register và memory-mapped I/O

Thiết bị có thanh ghi điều khiển và trạng thái. Một số kiến trúc có lệnh I/O riêng truy cập port; một số khác dùng **memory-mapped I/O (MMIO)**, nơi thanh ghi thiết bị được ánh xạ vào không gian địa chỉ bộ nhớ. MMIO không phải RAM thường: đọc/ghi có thể tạo side effect, không được cache/speculate tùy ý, và thứ tự phải theo quy tắc nền tảng. Cả hai kiểu đều cần quyền phù hợp và semantics theo kiến trúc. Trong Linux kernel, driver dùng accessor như `readl()`/`writel()` cho vùng `__iomem`; không tự dereference một con trỏ C rồi giả định mọi kiến trúc có cùng semantics ([Linux device I/O](https://docs.kernel.org/driver-api/device-io.html)).

I/O port cần lệnh riêng như `in` và `out` để nêu rõ port cần truy cập. MMIO dùng địa chỉ của thanh ghi thiết bị như đích của lệnh load/store thông thường, nên không cần bổ sung một nhóm lệnh I/O riêng vào tập lệnh CPU. Đó là khác biệt về cách biểu diễn và truy cập, không phải bằng chứng rằng MMIO luôn nhanh hơn: load/store tới vùng thiết bị vẫn có quy tắc riêng và có thể tạo tác động bên ngoài. Vì vậy, như sách nhấn mạnh, không có phương thức nào thắng trong mọi trường hợp; cả hai vẫn được dùng tùy kiến trúc và thiết bị.

**Tự kiểm tra:** nếu driver dùng lệnh load/store để đọc một thanh ghi MMIO, có thể xem địa chỉ đó như một ô RAM thông thường và kết luận cách này nhanh hơn I/O port không? **Không.** Lệnh CPU trông giống truy cập bộ nhớ, nhưng địa chỉ trỏ tới thiết bị nên việc đọc/ghi vẫn có side effect và quy tắc ordering riêng; cú pháp không đủ để xếp hạng hiệu năng.

Trong mô hình thiết bị giáo khoa, ba thanh ghi biểu diễn trạng thái, lệnh và dữ liệu. Giao thức có thể đọc thành bốn bước: đợi status báo thiết bị sẵn sàng; ghi dữ liệu/tham số vào data register; ghi command để bắt đầu; rồi chờ completion và đọc status/error. Với programmed I/O, CPU tự chuyển dữ liệu qua thanh ghi data; interrupt chỉ thay cách báo hoàn tất, không tự chuyển khối dữ liệu. DMA thay phần copy đó bằng một bộ điều khiển có thể truy cập RAM.

## Ví dụ cụ thể trong sách: các port của ổ IDE

Để biến mô hình chung thành một giao thức thật, OSTEP dùng một ổ IDE trên x86 làm ví dụ. Ở ví dụ này, driver truy cập **I/O port** bằng lệnh `in` và `out`; đây là cách của thiết bị trong sách, không phải sơ đồ thanh ghi cho mọi ổ đĩa hiện nay.

| Port | Vai trò trong ví dụ |
| --- | --- |
| `0x1F0` | Data: đọc dữ liệu hoặc gửi dữ liệu cho thiết bị |
| `0x1F1` | Error: đọc chi tiết khi status báo `ERROR` |
| `0x1F2` | Sector count: số sector của request |
| `0x1F3`–`0x1F5` | Ba byte thấp của logical block address (LBA) |
| `0x1F6` | Chọn drive và chứa các bit LBA cao theo định dạng của ví dụ |
| `0x1F7` | Ghi để gửi command; đọc để lấy status |
| `0x3F6` | Control: reset và điều khiển interrupt; trong hình sách, `E=0` nghĩa là bật interrupt |

Status tại `0x1F7` có các cờ theo thứ tự bit từ cao xuống thấp: `BUSY`, `READY`, `FAULT`, `SEEK`, `DRQ`, `CORR`, `IDDEX`, `ERROR`. Để gửi một request, driver trước hết chờ `BUSY=0` và `READY=1`, rồi ghi sector count, LBA và drive vào các port tham số. Sau đó nó ghi lệnh đọc hoặc ghi vào `0x1F7`. Với thao tác ghi, mô tả giao thức trong sách chờ `READY=1` và `DRQ=1` trước khi gửi dữ liệu qua `0x1F0`.

Khi status có `ERROR=1`, driver đọc port `0x1F1`. Các cờ lỗi trong hình của sách, cũng theo bit cao xuống thấp, là `BBK`, `UNC`, `MC`, `IDNF`, `MCR`, `ABRT`, `T0NF`, `AMNF`: lần lượt là bad block, lỗi dữ liệu không sửa được, media đã đổi, không tìm thấy ID mark, thiết bị yêu cầu đổi media, command bị hủy, không tìm thấy track 0 và không tìm thấy address mark. Như vậy status trả lời “request có gặp lỗi không?”, còn error register bổ sung “thiết bị báo loại lỗi nào?”.

Hình xv6 kế tiếp cố ý đơn giản hóa trình tự: hàm gửi request ghi command rồi chuyển sector dữ liệu cho thao tác ghi ngay trong đường PIO, trong khi mô tả giao thức tổng quát nói chờ `DRQ`. Mã xv6 đặt sector count bằng `1`, nên đây là đường đi một sector, không phải một driver đầy đủ cho mọi kích thước request. Hãy giữ đây là hai mức mô tả của ví dụ trong sách, không ghép chúng thành một quy tắc timing cho mọi IDE controller. Một lượt hoàn tất có thể gây interrupt theo từng sector hoặc gom lại để chỉ báo một lần ở cuối; sau thao tác, driver vẫn phải kiểm tra status và đọc error register khi có lỗi.

**Tự kiểm tra:** nếu sau interrupt, `BUSY=0` nhưng `ERROR=1`, driver có nên đánh dấu buffer đọc là hợp lệ không? **Không.** Thiết bị đã ngừng bận nhưng request thất bại; driver cần đọc `0x1F1`, giữ trạng thái lỗi của request và báo hoàn tất thất bại cho bên chờ. `BUSY=0` chỉ nói thiết bị không còn thực hiện lệnh, không đồng nghĩa dữ liệu hợp lệ.

Driver chuyển thao tác chung thành giao thức riêng của thiết bị: chuẩn bị buffer, cấu hình lệnh, phát request và xử lý hoàn tất/lỗi. Tách driver giúp filesystem hoặc network stack dùng interface thống nhất, nhưng abstraction có thể làm mất chi tiết lỗi riêng của thiết bị. Driver chạy ở vùng đặc quyền nên một lỗi driver có thể ảnh hưởng kernel.

## Polling, interrupt và DMA

Với **polling**, CPU hỏi thiết bị lặp đi lặp lại xem đã xong chưa. Cách này đơn giản nhưng có thể lãng phí nếu thời gian chờ dài. **Interrupt** để thiết bị báo khi cần CPU xử lý; quá nhiều interrupt nhỏ lại tạo overhead.

**DMA** cho phép controller chuyển một khối dữ liệu giữa thiết bị và bộ nhớ mà CPU không phải copy từng byte. CPU vẫn thiết lập vùng/buffer, bảo đảm quyền và xử lý hoàn tất. Trên hệ thống có cache không đồng nhất, kernel/driver cần tuân thủ quy tắc đồng bộ cache và thiết bị.

## Nguồn gốc của interrupt và DMA còn có điểm chưa chắc chắn

OSTEP dành một đoạn ngắn cho lịch sử, đồng thời nhấn mạnh rằng một số mốc vẫn còn tranh luận. Sách ghi rằng UNIVAC đầu thập niên 1950 có một dạng **interrupt vectoring**, nhưng không rõ chính xác năm nào; nguồn gốc DMA thường được gán cho DYSEAC hoặc IBM SAGE; TX-2 cũng được nêu như một ứng viên sớm cho vectored interrupt, nhưng điều đó không chắc chắn. Đến giữa thập niên 1950 đã có các hệ thống vừa cho thiết bị truy cập trực tiếp bộ nhớ vừa ngắt CPU khi xong. Đây là các ghi nhận lịch sử trong sách, không phải một mốc “ai phát minh đầu tiên” đã được xác định chắc chắn.

Điều có ích cho việc học cơ chế không phụ thuộc vào việc phân xử các mốc đó: CPU xử lý nhanh hơn nhiều thiết bị, nên hệ thống cần để CPU làm việc khác trong lúc I/O đang diễn ra. Interrupt giúp thiết bị gọi CPU khi cần chú ý; DMA cho controller chuyển dữ liệu mà CPU không phải chép từng byte.

**Tự kiểm tra:** nếu chưa biết chính xác máy nào đầu tiên có DMA, ta vẫn giải thích được vì sao DMA hữu ích chứ? **Được.** Lý do nằm ở chênh lệch tốc độ CPU–thiết bị và khả năng chồng lấp tính toán với truyền dữ liệu, không phụ thuộc vào tên máy đầu tiên.

## Buffering, caching và queueing

Buffer hấp thụ chênh lệch tốc độ hoặc gom dữ liệu thành khối. Cache giữ bản sao để phục vụ đọc lặp lại. Queue sắp xếp nhiều request và có thể cải thiện hiệu suất thiết bị. Chúng có thể tăng độ trễ nhìn thấy hoặc làm phát sinh câu hỏi “ghi thành công đã bền vững chưa?”. Tầng nào xác nhận hoàn tất phải được hiểu theo hợp đồng cụ thể.

## Tóm tắt

- I/O đi qua API/kernel subsystem, driver, controller và thiết bị.
- Page cache có thể phục vụ file mà không gọi thiết bị.
- Driver quản lý giao thức thiết bị; register I/O có quy tắc riêng, không phải RAM thường.
- Sơ đồ port IDE trong OSTEP giúp đọc một giao thức cụ thể, nhưng chỉ thuộc ví dụ x86 trong sách.
- Giao diện file có thể chỉ trả lỗi tổng quát, trong khi lớp thiết bị hoặc đường chẩn đoán vẫn giữ thêm chi tiết.
- Driver mở rộng phần code đặc thù thiết bị; số liệu nghiên cứu lịch sử phải giữ đúng phạm vi đo.
- Polling, interrupt và DMA là các cách phối hợp hoàn tất I/O.
- Lịch sử nguồn gốc interrupt/DMA còn tranh luận; lý do dùng chúng nằm ở chênh lệch tốc độ CPU–thiết bị.
- Buffer/cache/queue đổi hiệu năng và semantics quan sát được.

## Tự kiểm tra

**Mọi `read()` đều đọc trực tiếp đĩa?** Không; có thể dữ liệu đã ở cache.

**DMA nghĩa là CPU không tham gia I/O?** Không; CPU/driver vẫn thiết lập và xử lý request.

**Nếu `read()` trả `EIO`, ta đã biết nguyên nhân cụ thể của thiết bị chưa?** Chưa. `EIO` nói thao tác I/O thất bại; để chẩn đoán sâu hơn cần xem log và dùng giao diện/công cụ phù hợp. Với một thiết bị SCSI, SG_IO có thể cung cấp status và sense data khi đường đi hỗ trợ.

**Interrupt luôn hiệu quả hơn polling?** Không. Đánh đổi phụ thuộc tần suất và thời gian chờ.

**Cache miss trên file có nghĩa chắc chắn đã phát lệnh đọc đĩa?** Chưa. Kernel còn có thể thỏa mãn dữ liệu từ cache ở tầng storage khác hoặc trả lỗi trước khi request tới thiết bị.

## Đọc tiếp

Đĩa là thiết bị có latency và cách xếp request riêng; tiếp theo là mô hình HDD/SSD.
