---
title: "Hệ điều hành làm gì? Ba trụ cột và các mục tiêu thiết kế"
category: "Operating System"
tags: ["operating system", "virtualization", "concurrency", "persistence"]
description: "Nhìn hệ điều hành như lớp quản lý tài nguyên qua ảo hóa, concurrency và lưu trữ bền vững."
updated: 2026-10-30
translationKey: "operating-system/operating-system-principles"
---

Một chương trình đang chạy liên tục lấy lệnh từ bộ nhớ, giải mã rồi thực thi. Nhưng máy tính thường cần chạy nhiều chương trình, chia sẻ RAM và thiết bị, đồng thời giữ lại dữ liệu sau khi tắt nguồn. Hệ điều hành phối hợp phần cứng và ứng dụng để những việc đó có thể xảy ra mà mỗi chương trình không phải tự điều khiển toàn bộ máy.

OS vừa là **resource manager** phân phối tài nguyên vật lý, vừa cung cấp **abstraction/API** để chương trình yêu cầu dịch vụ. Một phần giao diện trông giống thư viện, nhưng thao tác đặc quyền đi qua system call để kernel kiểm tra quyền và bảo vệ trạng thái máy.

Có thể nhìn môn hệ điều hành qua ba câu hỏi lớn:

| Trụ cột | Vấn đề cần giải quyết | Abstraction quen thuộc |
| --- | --- | --- |
| **Ảo hóa** | Chia CPU, RAM và thiết bị giữa nhiều chương trình mà vẫn tạo giao diện dễ dùng | process, virtual address space, file |
| **Concurrency** | Giữ chương trình và kernel đúng khi nhiều luồng công việc xen kẽ hoặc chạy song song | thread, lock, condition variable, atomic operation |
| **Persistence** | Lưu dữ liệu qua crash hoặc mất điện, tổ chức và tìm lại dữ liệu hiệu quả | file, directory, filesystem, storage device |

Ba nhóm này liên quan nhau nhưng không thay thế nhau. Process có thể được lập lịch để dùng CPU, các process có thể cùng thao tác trên file, và filesystem phải phối hợp request đồng thời trong khi vẫn phục hồi được sau sự cố.

## Ảo hóa: một tài nguyên vật lý, nhiều giao diện logic

### CPU thành các process

Trên một CPU core, kernel chạy một process trong một khoảng thời gian, lưu trạng thái của nó rồi chuyển sang process khác. Việc luân phiên tạo cảm giác mỗi process có CPU riêng. Scheduler quyết định ai được chạy; interrupt và cơ chế privilege giúp kernel giành lại quyền điều khiển khi cần. Trong ví dụ OSTEP, bốn chương trình liên tục in `A`, `B`, `C`, `D` tạo ra đầu ra xen kẽ trên một CPU. Xen kẽ là dấu hiệu các tiến trình cùng được phục vụ theo thời gian; nó không chứng minh chúng đang thực thi song song hay scheduler dùng round robin.

### RAM thành không gian địa chỉ riêng

Một process nhìn thấy các địa chỉ ảo của nó. MMU và page table ánh xạ chúng tới RAM vật lý; process khác có thể dùng cùng con số địa chỉ ảo nhưng nhận mapping khác. OSTEP minh họa bằng hai lần chạy đều in địa chỉ `0x00200000`: mỗi lần tăng bộ đếm riêng mà không làm thay đổi bộ đếm của lần chạy kia. Cùng số địa chỉ ảo không có nghĩa cùng byte vật lý; khi ASLR tắt, ví dụ còn cho thấy isolation không đến từ việc ngẫu nhiên hóa địa chỉ. Cách nhìn riêng này cho phép kernel quản lý RAM chung, còn địa chỉ chương trình in ra không mặc nhiên là địa chỉ vật lý.

### Đĩa và thiết bị qua API

Ứng dụng yêu cầu dịch vụ qua system call, chẳng hạn `open`, `read` và `write`; kernel và driver giao tiếp với thiết bị. Trong ví dụ của OSTEP, `open` tạo file, `write` yêu cầu ghi dữ liệu, rồi `close` đóng file descriptor. Lời gọi `write` báo đã nhận 13 byte của chuỗi C `"hello world\n"`—bao gồm byte NUL kết thúc chuỗi—không tự chứng minh các byte đã bền qua mất điện. Filesystem cũng không nhất thiết tạo một đĩa riêng cho từng process: file thường được chia sẻ giữa editor, compiler và chương trình chạy; quyền truy cập và semantics đồng thời quyết định việc chia sẻ đó an toàn ra sao.

Hai cách chia sẻ tài nguyên thường gặp là **time sharing** và **space sharing**. CPU được luân phiên theo thời gian; bộ nhớ và block trên đĩa thường được chia thành vùng hoặc đơn vị không gian. Một tài nguyên có thể dùng cả hai cách tùy cơ chế: network link có thể chia thời gian truyền giữa flow, còn bộ đệm của nó được chia theo dung lượng. Cách chia ảnh hưởng latency, utilization và mức cô lập.

## Concurrency: cùng lúc không có nghĩa là an toàn

Concurrency xuất hiện khi nhiều công việc có thể tiến triển xen kẽ; trên máy nhiều core, một số công việc còn thực sự chạy đồng thời. Ngay cả một lệnh có vẻ đơn giản như `counter++` thường gồm đọc giá trị, cộng một rồi ghi lại. Ví dụ hai thread cùng tăng từ 0: cả hai đọc 0, cùng tính 1 rồi lần lượt ghi 1; kết quả là 1 thay vì 2 trong lịch chạy này. Đây là trace khái niệm để thấy lost update, không phải kết quả duy nhất mà một chương trình C không đồng bộ được phép tạo ra.

Ví dụ trong sách cho hai thread cùng tăng `volatile int counter`. Với `loops = 1,000`, lần chạy minh họa in `2000`; khi tăng lên `100,000`, hai lần chạy in lần lượt `143012` và `137298`, còn lần khác đôi khi có thể ra kết quả mong đợi `200000`. Đây là output quan sát được trong môi trường của sách, không phải các giá trị chương trình được bảo đảm sẽ in. Theo C11, hai thread truy cập cùng biến không atomic mà thiếu happens-before tạo data race và undefined behavior; `volatile` không biến `counter++` thành atomic. Vì thế, hãy dùng ví dụ để hiểu vì sao cần đồng bộ, không dùng các con số này để dự đoán mọi lần chạy. Chương trình thật cần atomic hoặc mutex phù hợp.

Đây không chỉ là vấn đề của ứng dụng. Interrupt, nhiều CPU và worker kernel có thể cùng chạm vào process table, page table hoặc metadata filesystem. Cần primitive đồng bộ để bảo vệ invariant; “đã chạy đúng một lần” hoặc “thường không lỗi” không chứng minh chương trình đúng với mọi lịch xen kẽ.

## Persistence: `write` không đồng nghĩa dữ liệu đã bền

RAM là volatile: mất điện hoặc crash có thể làm nội dung chưa lưu biến mất. Filesystem quản lý file trên thiết bị lưu trữ, chọn vị trí block, cập nhật metadata và thực hiện I/O. Để tăng hiệu năng, hệ thống có thể gom hoặc trì hoãn ghi; để đảm bảo nhất quán, nó cần quy tắc thứ tự ghi và cách khôi phục, chẳng hạn journaling hoặc copy-on-write.

Do đó, phải phân biệt việc một lệnh ghi trả về với dữ liệu thực sự đã đạt mức durability mà ứng dụng yêu cầu. Buffer, cache, filesystem và thiết bị đều có thể nằm giữa ứng dụng với môi trường lưu trữ bền. Cách bảo đảm cụ thể phụ thuộc API, filesystem, thiết bị và cấu hình.

## Một lần đọc cho thấy các trụ cột nối với nhau

Giả sử một chương trình Linux gọi `read(fd, buffer, 4096)` để đọc một file thường trên filesystem cục bộ. Trang chứa dữ liệu chưa có trong page cache và file nằm trên thiết bị block. Đây là trace khái niệm cho đường buffered I/O bị cache miss; cache hit, direct I/O, socket, terminal và filesystem mạng có đường đi khác.

| Bước | Trạng thái và điều xảy ra |
| --- | --- |
| 1. Process yêu cầu | Thread đang chạy ở user mode gọi `read`. File descriptor trỏ tới file đã mở; kernel tiếp tục từ vị trí file hiện tại. |
| 2. Kernel tìm dữ liệu | System call chuyển quyền vào kernel. VFS và filesystem xác định vùng file cần đọc rồi kiểm tra page cache. Offset trong file, địa chỉ ảo của `buffer`, block của thiết bị và frame RAM là các loại địa chỉ khác nhau. |
| 3. Cache miss | Vì dữ liệu chưa ở RAM, filesystem ánh xạ vùng file đã cấp phát sang block và gửi request đọc xuống storage stack. Readahead có thể yêu cầu thêm dữ liệu lân cận. |
| 4. Process chờ | Nếu lời gọi phải đợi request này, thread chuyển sang trạng thái blocked. Scheduler có thể cấp CPU cho một thread khác trong khi thiết bị làm việc. |
| 5. I/O hoàn tất | Thiết bị báo completion; các lớp kernel xử lý kết quả, làm dữ liệu sẵn sàng và đánh thức thread đang đợi. Thread chuyển thành runnable, nhưng chưa chắc được chạy ngay. |
| 6. Lời gọi trả kết quả | Khi scheduler chọn lại thread, kernel tiếp tục `read`, đưa số byte đọc được vào buffer và trả số byte đó cho ứng dụng. Kết quả có thể ít hơn 4096; 0 nghĩa là EOF, còn lỗi được báo riêng. |

Ta vừa theo dõi ba ý cùng lúc: OS cung cấp file và system-call abstraction; concurrency cho phép CPU làm việc khác trong lúc process chờ I/O; persistence giải thích dữ liệu nằm ở đâu và vì sao storage stack có thể chậm hơn RAM. Nếu trang đã nằm trong page cache, bước gửi request thiết bị và khoảng chờ có thể không xảy ra. Chi tiết VFS, block request và các ngoại lệ nằm trong bài [storage stack của Linux](../linux-block-storage-stack/); semantics của `read` được mô tả trong [`read(2)`](https://man7.org/linux/man-pages/man2/read.2.html).

## Mechanism, policy và mục tiêu thiết kế

**Mechanism** là cách hệ thống thực hiện một chức năng — ví dụ timer interrupt cho kernel cơ hội thu hồi CPU. **Policy** là quyết định dùng chức năng đó thế nào — ví dụ chọn process nào tiếp theo. Tách chúng giúp thay đổi quyết định mà không phải thiết kế lại toàn bộ cơ chế bên dưới.

Hệ điều hành phải cân bằng nhiều mục tiêu:

- **Abstraction và dễ dùng:** cung cấp giao diện dễ hiểu thay vì buộc mỗi ứng dụng thao tác trực tiếp với phần cứng.
- **Hiệu năng:** giảm overhead về thời gian và bộ nhớ mà vẫn giữ được chức năng cần thiết.
- **Protection và isolation:** lỗi hoặc hành vi xấu của một ứng dụng không được tùy tiện làm hỏng ứng dụng khác hay kernel.
- **Reliability:** giữ hệ thống hoạt động và phục hồi trạng thái hợp lý khi phần mềm hoặc phần cứng gặp lỗi.
- **Energy efficiency, security và mobility:** mức ưu tiên thay đổi theo máy chủ, desktop, thiết bị nhúng hay điện thoại.

Không có một policy tối ưu đồng thời cho mọi mục tiêu. Thiết kế OS là chọn trade-off phù hợp với workload và môi trường, rồi đo xem cơ chế đó có tạo overhead hoặc điểm lỗi mới không.

## Lược sử: mỗi giai đoạn làm OS nhận thêm trách nhiệm

Lược sử trong OSTEP không chỉ kể tên hệ điều hành. Nó cho thấy khi cách dùng máy thay đổi, OS phải đảm nhận thêm việc gì. Bảng dưới đây tóm lược các bước chính của câu chuyện trong sách; đây là một đường dẫn nhập môn, không phải lịch sử đầy đủ của mọi hệ thống.

| Giai đoạn trong câu chuyện | Máy được dùng như thế nào? | Trách nhiệm OS phải gánh thêm |
| --- | --- | --- |
| Thư viện và batch | Máy lớn thường chạy từng chương trình một. Người vận hành xếp thứ tự các job; vì máy quá đắt để một người ngồi chờ phần lớn thời gian, người vận hành gom nhiều job thành batch. Thư viện OS giúp lập trình viên không phải tự viết mã I/O mức thấp. | Giao diện chung làm phần cứng dễ dùng hơn, nhưng việc chọn job và bảo vệ dữ liệu chưa phải trách nhiệm đầy đủ của kernel. |
| Bảo vệ và system call | Nhiều chương trình cùng cần dùng máy; nếu ứng dụng được tự đọc mọi vùng đĩa hoặc RAM, nó có thể xem dữ liệu hay phá trạng thái của chương trình khác. | System call tạo lối vào có kiểm soát: trap chuyển CPU tới handler đã đăng ký và phần cứng nâng quyền lên kernel mode; khi trả về, quyền hạ xuống user mode. OSTEP nêu Atlas như một mốc sớm của cách chuyển giao này. |
| Multiprogramming | Máy minicomputer rẻ hơn đưa nhiều job vào RAM. Khi một job chờ thiết bị I/O chậm, kernel chuyển CPU cho job khác thay vì để CPU rảnh. | Overlap tăng mức sử dụng CPU, nhưng cần cách ly bộ nhớ, xử lý interrupt và đồng bộ state dùng chung. Lợi ích về utilization vì thế đi kèm thêm yêu cầu về correctness. |
| Unix và phần mềm có thể kết hợp | Unix gom nhiều ý tưởng thành công cụ nhỏ có thể nối bằng shell và pipe; ví dụ `grep foo file.txt | wc -l` lọc dòng rồi đếm chúng. C, mã nguồn dễ đọc và việc chia sẻ bản sao giúp cộng đồng mở rộng hệ thống. | Một hệ điều hành có thể vừa cung cấp abstraction cho ứng dụng, vừa tạo môi trường để người dùng ghép các chương trình thành workflow mới. |
| Máy tính cá nhân và hệ thống hiện đại | Máy rẻ đưa máy tính từ phòng máy dùng chung tới bàn làm việc. OSTEP dùng DOS và Mac OS 9 làm ví dụ lịch sử cho thiếu bảo vệ bộ nhớ hoặc lập lịch cooperative; một chương trình mắc vòng lặp vô hạn có thể làm cả máy ngừng đáp ứng. | Các hệ điều hành về sau đưa protection và preemption trở lại máy cá nhân, rồi tới thiết bị di động. Tên sản phẩm trong sách mô tả giai đoạn xuất bản của sách, không phải bảng phân loại phiên bản hiện nay. |

Chuỗi nguyên nhân cần nhớ là: **dùng chung máy → cần lối vào đặc quyền có kiểm soát → chạy nhiều job để che thời gian chờ I/O → phải bảo vệ và đồng bộ trạng thái → đưa các abstraction đó tới máy tính cá nhân**. Mỗi bước thêm khả năng mới nhưng cũng thêm cơ chế và điểm lỗi cần quản lý.

OSTEP giải thích ảnh hưởng của Unix không chỉ bằng kernel. Unix tiếp nhận ý tưởng từ Multics, TENEX và Berkeley Time-Sharing System rồi hướng tới cách triển khai đơn giản hơn. Shell và pipe cho phép ghép chương trình nhỏ thành workflow; C và mã nguồn dễ đọc giúp lập trình viên hiểu rồi sửa hệ thống. Sách nêu BSD như ví dụ cộng đồng mở rộng virtual memory, filesystem và networking. Source được chia sẻ giúp thu hút đóng góp, trong khi tranh chấp quyền sở hữu làm quá trình phổ biến chậm lại; nhiều hãng cũng tạo biến thể như SunOS, AIX, HP-UX và IRIX. Vì vậy, ảnh hưởng của Unix gắn với cách tổ chức phần mềm, cộng đồng phát triển và cả cách source được phân phối.

Cuốn sách cũng kể rằng Linux được Linus Torvalds viết theo các ý tưởng Unix nhưng không dùng lại code Unix. Việc được chia sẻ tự do và có thể sửa đổi giúp Linux hấp dẫn với các công ty Internet trong câu chuyện của sách; Android đưa Linux vào điện thoại. Sách nối NeXTStep, một môi trường dựa trên Unix, với lịch sử của Mac OS X; Windows NT được xem là bước tiến của Microsoft về các tính năng hệ điều hành. Đây là ví dụ theo ấn bản năm 2014, không phải mô tả đầy đủ kiến trúc hay thị phần hiện nay của các sản phẩm đó.

Nhìn từ Linux, có thể hình dung shell và các tiện ích là process chạy ở user space; kernel đứng giữa chúng với phần cứng, nhận yêu cầu qua system call, quản lý process và RAM, rồi điều phối driver khi cần thiết bị. Đây là bản đồ khái niệm, không phải một ống xử lý cố định: nhiều dịch vụ cũng chạy ở user space, và cache hit có thể trả dữ liệu file ngay trong RAM mà không cần xuống thiết bị. Chương mở đầu của *How Linux Works* vẽ ranh giới này; trace đọc file bên dưới theo dấu một đường cụ thể qua các lớp.

## Tóm tắt

- Hệ điều hành quản lý tài nguyên và cung cấp abstraction cho ứng dụng.
- Ba trụ cột là ảo hóa, concurrency và persistence.
- Process và virtual address space tạo giao diện chia sẻ CPU/RAM có isolation; filesystem tổ chức dữ liệu bền mà không nhất thiết tạo đĩa riêng cho từng app.
- Concurrency làm lộ race trong ứng dụng lẫn kernel; persistence cần xử lý thứ tự ghi và phục hồi.
- Mechanism trả lời cách thực hiện; policy chọn quyết định.
- Hiệu năng, tiện dụng, protection, reliability, năng lượng và security đòi hỏi trade-off.

## Tự kiểm tra

**Mỗi process có thật một CPU và vùng RAM vật lý riêng?** Thường không. OS và phần cứng tạo các abstraction để chia sẻ tài nguyên vật lý.

**Một lệnh tăng biến luôn atomic vì nó viết trên một dòng?** Không. Compiler/CPU có thể thực hiện nhiều bước; cần cơ chế đồng bộ khi có truy cập cạnh tranh.

**`write()` trả về nghĩa là dữ liệu chắc chắn sống sót sau mất điện?** Không nhất thiết. Durability phụ thuộc semantics API và các lớp lưu trữ bên dưới.

**OS chỉ có một policy đúng cho mọi máy?** Không. Mục tiêu và workload khác nhau nên các trade-off cũng khác.

**Hai process cùng in `0x00200000` thì có đang ghi vào cùng một ô RAM không?** Không thể kết luận từ con số đó. MMU dịch địa chỉ ảo theo page table của process đang chạy; hai mapping có thể trỏ tới hai frame khác nhau.

**Vì sao trace hai thread đọc 0 rồi ghi 1 không đủ để dự đoán một chương trình C sẽ luôn in 1?** Trace chỉ minh họa một lịch chạy ở mức thao tác. Truy cập chia sẻ không atomic và thiếu đồng bộ tạo data race, có undefined behavior theo C11; `volatile` không sửa điều đó.

**Multiprogramming giúp CPU bận hơn khi một job chờ I/O. Vì sao nó đồng thời làm bảo vệ bộ nhớ và xử lý interrupt trở nên cần thiết?** Kernel có thể chuyển sang job khác trong lúc thiết bị làm việc; hai job giờ cùng hiện diện trong RAM và có thể bị ngắt ở thời điểm bất kỳ. Nếu không cách ly vùng nhớ và bảo vệ invariant quanh interrupt, một job hoặc handler có thể làm hỏng state mà job khác đang dùng.

## Đọc tiếp

**Nếu page cache đã có đủ dữ liệu, bước nào có thể được bỏ qua?** Request xuống thiết bị và thời gian chờ I/O có thể không cần; thread vẫn chạy qua kernel để trả dữ liệu.


Đọc tiếp các bài về [process](/vi/notes/operating-system/process-model/), [không gian địa chỉ](/vi/notes/operating-system/memory-address-space/), [concurrency](/vi/notes/operating-system/concurrency-fundamentals/) và [filesystem](/vi/notes/operating-system/filesystem-implementation/).

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 2, “Introduction to Operating Systems” (trang chương 1–16; PDF được cung cấp trang 24–39): các ví dụ CPU, `mem.c`, bộ đếm dùng chung, `open`/`write`/`close`, mục tiêu thiết kế và lược sử. Figures 2.1–2.6 đã được render và kiểm tra trực quan trên PDF trang 26–32; code và output mẫu được đọc từ nguồn, không chạy lại chương trình.
- Brian Ward, *How Linux Works*, ấn bản 3, chương 1, “The Big Picture” (trang in 1–10; PDF được cung cấp trang 27–36): bản đồ user space–kernel–phần cứng, ranh giới đặc quyền và system call. Hình phân lớp là mô hình nhập môn; dịch vụ cụ thể có thể chạy ở user space và một thao tác không nhất thiết đi qua mọi subsystem.
- [Linux VFS and page-cache documentation](https://docs.kernel.org/filesystems/vfs.html) and [page-cache documentation](https://docs.kernel.org/mm/page_cache.html): file mappings, cache lookup, and asynchronous read completion; the detailed block-layer path is linked in the storage-stack note.
- [Linux `read(2)` manual](https://man7.org/linux/man-pages/man2/read.2.html): returned byte count, short reads, EOF, and errors.
- [WG14 N1570, C11 committee draft, §5.1.2.4](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf): định nghĩa data race và quy định hành vi không xác định cho truy cập xung đột không atomic thiếu quan hệ happens-before.
