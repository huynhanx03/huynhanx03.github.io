---
title: "Process: chương trình đang chạy và trạng thái của nó"
category: "Operating System"
tags: ["process", "operating system", "resource management"]
description: "Phân biệt chương trình với process, theo dõi trạng thái tiến trình và vai trò của process control block."
updated: 2026-10-29
translationKey: "operating-system/process-model"
---

Một tệp thực thi nằm trên đĩa là chương trình tĩnh. Khi hệ điều hành tạo một môi trường thực thi cho chương trình đó, ta có **process**: một đơn vị đang chạy với trạng thái CPU, không gian địa chỉ, quyền hạn và các tài nguyên liên quan.

Cùng một tệp có thể được chạy nhiều lần thành nhiều process. Mỗi process có thể có dữ liệu và luồng thực thi riêng, dù một số trang code chỉ đọc có thể được chia sẻ vật lý để tiết kiệm RAM.

## Process gồm những gì?

Ở mức khái niệm, process có:

- trạng thái CPU cần để tiếp tục, như program counter và thanh ghi;
- không gian địa chỉ cùng ánh xạ bộ nhớ;
- danh tính, quyền truy cập và thông tin lập lịch;
- tài nguyên đang mở như file descriptor và socket;
- một hay nhiều thread thực thi.

Kernel giữ metadata cần để quản lý process, thường được gọi chung là process control block (PCB) trong mô hình giáo khoa. Tên cấu trúc và nơi lưu thật tùy kernel. PCB không nhất thiết chứa toàn bộ nội dung RAM của process; nó giữ thông tin điều khiển và tham chiếu tới tài nguyên.

## Cơ chế và chính sách

Một cơ chế trả lời “làm thế nào”: ví dụ context switch lưu trạng thái thread này rồi khôi phục trạng thái thread khác. Chính sách trả lời “chọn ai”: ví dụ scheduler chọn runnable process nào tiếp theo. Tách hai phần giúp thay thuật toán lập lịch mà không phải viết lại cơ chế chuyển CPU.

## Process API thường cung cấp gì?

Tên system call khác nhau giữa hệ điều hành, nhưng một giao diện quản lý process thường cần vài nhóm thao tác:

| Thao tác | Ý nghĩa |
| --- | --- |
| Tạo | Bắt đầu một process mới từ lệnh hoặc executable |
| Kết thúc | Cho process dừng; kernel thu dọn tài nguyên theo quy tắc của hệ thống |
| Chờ | Đợi process khác kết thúc hoặc đạt một trạng thái cần quan sát |
| Điều khiển | Tạm dừng rồi tiếp tục process, nếu hệ điều hành cung cấp thao tác đó |
| Xem trạng thái | Đọc thông tin như PID, trạng thái, thời gian CPU hoặc mã thoát |

Trên Unix-like systems, `fork`, `exec`, `wait`/`waitpid` là các API quen thuộc cho tạo nhánh, thay executable và thu nhận kết quả. Không nên xem tên hoặc semantics của nhóm API này là chuẩn chung cho mọi OS.

## Các trạng thái phổ biến

Một sơ đồ đơn giản:

```text
New → Ready → Running → Exit
         ↑       ↓
         └── Blocked
```

- **New:** đang được tạo.
- **Ready:** đủ điều kiện chạy nhưng đang chờ CPU.
- **Running:** đang được một CPU thực thi.
- **Blocked/Waiting:** chờ sự kiện như I/O, khóa hoặc dữ liệu.
- **Exit:** đã kết thúc; kernel còn có thể giữ một ít thông tin để parent thu nhận trạng thái.

Trong Unix, process mới thường bắt đầu ở trạng thái tạo ban đầu rồi trở thành runnable. Khi kết thúc, nó có thể ở trạng thái zombie trong lúc kernel giữ exit status chờ parent gọi `wait`; zombie không còn chạy và không giữ toàn bộ address space.

Hệ thống thật có thêm trạng thái và phân biệt chi tiết. Một process có thể có nhiều thread; mỗi thread có trạng thái chạy riêng, còn nhiều tài nguyên được chia sẻ ở cấp process.

Ví dụ trong xv6 cho thấy PCB không chỉ là nhãn “đang chạy”: cấu trúc process giữ PID, parent, trạng thái, kích thước vùng nhớ, kernel stack, file đang mở, thư mục hiện tại, register context và trap frame. xv6 gọi trạng thái runnable là `RUNNABLE`, trạng thái chờ là `SLEEPING`, và còn có `EMBRYO`/`ZOMBIE`. Đây là cách đặt tên và bố trí của xv6; process table trong kernel khác có thể có cấu trúc hoàn toàn khác.

## Vì sao process đang chạy lại bị dừng?

Process có thể tự nhường CPU khi chờ I/O hoặc khóa. Timer interrupt cho kernel cơ hội thu hồi CPU sau một khoảng chạy, để một process không chiếm bộ xử lý mãi. Lỗi nghiêm trọng hoặc tín hiệu cũng có thể làm tiến trình dừng/kết thúc.

Khi process chuyển từ running sang ready, kernel lưu trạng thái cần thiết để sau này tiếp tục. Nếu nó chờ sự kiện, kernel đánh dấu blocked và chỉ đưa trở lại ready khi sự kiện phù hợp xảy ra. Process blocked không thể chạy chỉ vì CPU đang rảnh: nó còn thiếu sự kiện cần thiết.

### Hai trace: chỉ chạy CPU và có chờ I/O

Giả sử scheduler của ví dụ lần lượt cấp CPU cho Process 0 rồi Process 1. Nếu cả hai chỉ dùng CPU, không có tiến trình nào bị block:

| Thời điểm | Process 0 | Process 1 | Sự kiện |
| --- | --- | --- | --- |
| 1–3 | Running | Ready | Process 0 dùng CPU |
| 4 | Running → Exit | Ready | Process 0 hoàn tất |
| 5–7 | Exit | Running | Process 1 dùng CPU |
| 8 | Exit | Running → Exit | Process 1 hoàn tất |

Giờ cho Process 0 phát I/O ở thời điểm 3. Trong mô hình của sách, Process 0 block, nên CPU chuyển sang Process 1. I/O hoàn tất ở thời điểm 7, nhưng Process 0 chỉ trở lại ready; scheduler để Process 1 chạy hết rồi mới chạy Process 0:

| Thời điểm | Process 0 | Process 1 | Sự kiện |
| --- | --- | --- | --- |
| 1–2 | Running | Ready | Process 0 dùng CPU |
| 3 | Running → Blocked | Ready | Process 0 phát I/O |
| 4–6 | Blocked | Running | CPU làm việc khác trong lúc thiết bị I/O chạy |
| 7 | Ready | Running | I/O xong; Process 0 chưa được chọn |
| 8 | Ready | Running → Exit | Process 1 hoàn tất |
| 9–10 | Running → Exit | Exit | Process 0 tiếp tục và hoàn tất |

Điểm cần giữ là **I/O hoàn tất chỉ làm process đủ điều kiện chạy**, không tự bảo đảm nó chiếm CPU ngay. Nếu CPU đợi thiết bị thay vì chuyển sang Process 1, thời gian thiết bị hoạt động sẽ làm CPU rảnh; nếu scheduler chạy Process 0 ngay khi I/O xong, thời gian hoàn tất và fairness có thể khác. Đây là trace của mô hình đơn giản, không phải lịch chạy bắt buộc của Linux hay OS hiện đại.

### Bài thực hành: tự đổi điều kiện trong trace

Vẽ trace theo từng bước cho hai process: một process chạy vài lệnh CPU, process kia phát yêu cầu I/O rồi chờ. Với mỗi thời điểm, ghi process nào đang running, ready hay blocked và khi nào thiết bị hoàn tất I/O. Sau đó đổi thứ tự tạo process; so sánh policy “chỉ đổi process khi process hiện tại kết thúc” với “đổi ngay khi nó chờ I/O”, rồi đổi xem process vừa hoàn tất I/O có chạy lại tức thì hay xếp sau process đang chạy. Đo cả thời gian hoàn tất và khoảng CPU bị bỏ trống. Bài tập này cho thấy state transition quyết định cơ hội overlap CPU/I/O; trace cụ thể còn phụ thuộc scheduler và thời điểm hoàn tất thiết bị.

## Giải bài tập OSTEP: đọc trace CPU và I/O

Simulator `process-run.py` chỉ có một CPU, một thiết bị I/O và mỗi instruction chiếm một tick. `X:Y` sinh `X` instruction; mỗi instruction là CPU với xác suất `Y%`, nếu không thì là I/O và simulator thêm một instruction `io_done` để biểu diễn xử lý hoàn tất. I/O mặc định mất 5 tick; simulator đánh dấu hoàn tất ở `tick bắt đầu + 6`. Các con số dưới đây theo đúng mô hình đó, không phải dự đoán thời gian thật của một thiết bị.

### 1–3. Tỷ lệ CPU bận và thứ tự khởi chạy

Với hai CPU-only process, mỗi process có năm instruction:

```sh
python3 process-run.py -l 5:100,5:100 -c -p
```

Process 0 chạy từ tick 1–5, rồi Process 1 chạy từ tick 6–10. CPU thực hiện instruction ở cả 10 tick, nên utilization là `10/10 = 100%`. Đây là hệ quả của workload không chờ I/O; nó không tính chi phí context switch thật.

Đổi thành một CPU-only process 4 instruction và một I/O-only process 1 instruction:

```sh
python3 process-run.py -l 4:100,1:0 -c -p
python3 process-run.py -l 1:0,4:100 -c -p
```

Với thứ tự đầu, process CPU chạy tick 1–4; process I/O gửi request ở tick 5, chờ tới tick 11 rồi chạy `io_done`. Tổng cộng 11 tick. Với thứ tự đảo, I/O bắt đầu ở tick 1; CPU process chạy tick 2–5 trong lúc thiết bị làm việc; CPU rảnh tick 6; I/O hoàn tất và chạy `io_done` ở tick 7. Tổng cộng 7 tick. Thứ tự có ảnh hưởng vì simulator khởi chạy PID 0 trước, không phải vì yêu cầu I/O có thời lượng khác nhau. Trong hai trace, `io` và `io_done` cũng là instruction dùng CPU; “CPU bận” của simulator tính cả hai.

### 4–5. Có chuyển CPU khi process bắt đầu chờ không?

Giữ thứ tự `-l 1:0,4:100` và đổi `-S`:

| Chính sách | Trace rút gọn | Thời gian hoàn tất |
| --- | --- | ---: |
| `SWITCH_ON_END` | Tick 1: P0 gửi I/O rồi block; tick 2–6: CPU rảnh dù P1 ready; tick 7: P0 xử lý xong I/O; tick 8–11: P1 chạy CPU | 11 tick |
| `SWITCH_ON_IO` | Tick 1: P0 gửi I/O rồi nhường CPU; tick 2–5: P1 chạy; tick 6: CPU rảnh; tick 7: P0 xử lý xong I/O | 7 tick |

`SWITCH_ON_END` trong simulator cố tình không chạy process khác khi process hiện tại đang chờ; nó mô phỏng chính sách kém khả năng che độ trễ I/O. `SWITCH_ON_IO` cho CPU làm việc khác trong lúc thiết bị bận. Thời điểm I/O hoàn tất không đổi; phần khác nhau là CPU có việc sẵn để chạy hay không.

### 6–7. Chạy process vừa hoàn tất I/O ngay hay để sau?

Với `-l 3:0,5:100,5:100,5:100 -S SWITCH_ON_IO`, Process 0 có ba I/O; các process 1–3 mỗi process có năm CPU instruction. Giữ I/O dài 5 tick:

| Khi nào | `IO_RUN_LATER` | `IO_RUN_IMMEDIATE` |
| --- | --- | --- |
| Lần I/O đầu | P0 gửi I/O ở tick 1; P1–P3 chạy CPU tick 2–16. I/O xong ở tick 7 nhưng P0 đợi tới tick 17 mới chạy `io_done`. | P0 gửi I/O ở tick 1; P1 chạy tick 2–6. Khi I/O xong ở tick 7, P0 chạy `io_done` ngay và preempt P2. |
| Hai I/O sau | P0 gửi I/O ở tick 18 và 25; vì không còn process khác runnable, CPU rảnh trong lúc chờ. `io_done` chạy ở tick 24 và 31. | P0 gửi I/O tiếp ở tick 8 và 15; P2/P3 chạy xen giữa các lần chờ. `io_done` chạy ngay ở tick 14 và 21. |
| Tổng thời gian | 31 tick | 21 tick |
| CPU bận / thiết bị I/O bận | `21/31 ≈ 67,74%` / `15/31 ≈ 48,39%` | `21/21 = 100%` / `15/21 ≈ 71,43%` |

Trong mô hình này, `IO_RUN_LATER` để process hiện tại tiếp tục khi I/O của process khác xong; `IO_RUN_IMMEDIATE` chuyển sang process vừa thức dậy ngay và có thể ngắt process khác. Chạy lại process vừa có dữ liệu có thể giảm thời gian chờ và giữ CPU bận, nhưng ưu tiên kiểu đó có thể làm process khác phải đợi lâu hơn. Đây là quyết định scheduling, không phải yêu cầu bắt buộc của thiết bị.

### 8. Dự đoán workload được sinh theo seed

Với `-l 3:50,3:50`, mỗi process có ba instruction được sinh ngẫu nhiên. Theo seed 1–3 trong nguồn simulator hiện hành, các workload là:

| Seed | Process 0 | Process 1 |
| ---: | --- | --- |
| 1 | `CPU, I/O, I/O` | `CPU, CPU, CPU` |
| 2 | `I/O, I/O, CPU` | `CPU, I/O, I/O` |
| 3 | `CPU, I/O, CPU` | `I/O, I/O, CPU` |

Ví dụ xem seed 1 trước rồi tính trace:

```sh
python3 process-run.py -s 1 -l 3:50,3:50
python3 process-run.py -s 1 -l 3:50,3:50 -S SWITCH_ON_IO -I IO_RUN_LATER -c -p
```

Giữ cùng seed và workload khi đổi từng cờ. `SWITCH_ON_IO` thường giảm CPU idle bằng cách cho process khác chạy khi có I/O; `SWITCH_ON_END` có thể để CPU rảnh dù process khác còn READY. `IO_RUN_IMMEDIATE` chỉ tạo khác biệt khi một process khác đang chạy đúng lúc I/O hoàn tất; nếu không có process khác runnable, hai chế độ có thể cho trace giống nhau. Trong mã simulator này còn có một cạnh biên: kết hợp `SWITCH_ON_END` với `IO_RUN_IMMEDIATE` có thể đánh thức process đang là `curr_proc` thành READY mà không chuyển nó lại RUNNING. Khi gặp trace không tiến triển ở tổ hợp đó, hãy kiểm tra state trong source; đừng diễn giải hiện tượng ấy thành quy tắc của hệ điều hành.

## Process và thread

Process thường là ranh giới tài nguyên và bảo vệ; thread là luồng thực thi có trạng thái CPU riêng. Các thread trong cùng process thường chia sẻ không gian địa chỉ và file descriptor, nên trao đổi dữ liệu thuận tiện nhưng cần đồng bộ khi đọc/ghi chung.

Hai process thường cách ly địa chỉ với nhau hơn; giao tiếp cần cơ chế như pipe, socket hoặc shared memory. Mô hình process/thread cụ thể thay đổi giữa hệ điều hành; không nên suy rằng mọi thread ánh xạ một-một với một thực thể kernel nếu chưa biết runtime.

## Tóm tắt

- Chương trình là nội dung tĩnh; process là môi trường thực thi đang được quản lý.
- Kernel theo dõi trạng thái CPU, bộ nhớ, danh tính, quyền và tài nguyên.
- Cơ chế thực hiện thao tác; chính sách chọn quyết định như process nào được chạy.
- Ready chờ CPU; blocked chờ sự kiện khác.
- Exit status có thể được giữ tới khi parent thu nhận child.
- Timer và interrupt giúp hệ điều hành lấy lại quyền điều khiển.
- Khi một process block vì I/O, chạy process khác có thể che thời gian thiết bị đang làm việc.
- Process thường là ranh giới tài nguyên; thread là luồng thực thi bên trong.

## Tự kiểm tra

**Process blocked có được scheduler chọn chạy ngay không?** Không, trước tiên sự kiện chờ phải hoàn thành và đưa nó về trạng thái sẵn sàng.

**Hai lần chạy cùng chương trình có phải cùng một process?** Không; thông thường đó là hai process với trạng thái thực thi riêng.

**Mỗi process chỉ có một thread?** Không. Process có thể chứa nhiều thread.

**Process đang chờ I/O được đánh dấu ready ngay lúc phát yêu cầu?** Không. Nó blocked cho tới khi thiết bị báo hoàn tất; sau đó thành ready, còn được chạy lúc nào là quyết định scheduler.

## Đọc tiếp

Để xin dịch vụ từ kernel, process dùng system call. Bài kế tiếp giải thích ranh giới user mode/kernel mode.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 4, “The Abstraction: The Process” (trang chương 1–9; PDF được cung cấp trang 46–54), bao gồm cơ chế/chính sách, machine state, API, khởi tạo, state diagram, hai trace và cấu trúc process của xv6.
- Bài tập PDF trang 56–57 đối chiếu [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-intro/README.md) và [mã simulator](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-intro/process-run.py). Các kết quả là trace suy ra từ source và giả định `-L 5`; simulator không được chạy.
