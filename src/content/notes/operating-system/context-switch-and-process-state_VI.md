---
title: "Context switch và vòng đời process"
category: "Operating System"
tags: ["operating-system", "process", "context-switch"]
description: "Theo dõi cách kernel chuyển CPU giữa các luồng thực thi và phân biệt chi phí chuyển ngữ cảnh với trạng thái tiến trình."
sources:
  - title: "Intel: Hyper-Threading Technology Architecture and Microarchitecture"
    url: "https://www.intel.com/content/dam/www/public/us/en/documents/research/2002-vol06-iss-1-intel-technology-journal.pdf"
updated: 2026-10-27
translationKey: "operating-system/context-switch-and-process-state"
---

Mỗi logical CPU thực thi một OS thread tại một thời điểm, nhưng một physical core có SMT có thể cung cấp nhiều logical CPU để nhiều thread cùng tiến triển, chia sẻ tài nguyên thực thi. Nếu không có SMT, hệ điều hành tạo cảm giác nhiều chương trình cùng chạy trên một core bằng cách luân phiên cấp CPU. Khi đổi thread trên một logical CPU, kernel phải lưu trạng thái cần thiết của thread cũ và khôi phục thread mới ([Intel: Hyper-Threading](https://www.intel.com/content/dam/www/public/us/en/documents/research/2002-vol06-iss-1-intel-technology-journal.pdf)).

## Trạng thái process/thread

Một luồng có thể đang chạy, sẵn sàng chờ CPU, hoặc bị chặn chờ sự kiện như I/O, lock hay timer. Khi I/O hoàn tất, kernel chuyển nó từ blocked sang runnable; scheduler có thể chọn nó ở lần cấp CPU kế tiếp. Process chứa tài nguyên và không gian địa chỉ; thread là đơn vị thực thi được lập lịch, thường chia sẻ tài nguyên với các thread cùng process.

Trạng thái kiến trúc có thể mở rộng khi ISA thêm tập thanh ghi mới, chẳng hạn thanh ghi vector/SIMD. Hệ điều hành phải bảo đảm trạng thái đó được bảo toàn khi thread bị đổi hoặc khi ứng dụng dùng extension; chi tiết eager/lazy save và phần trạng thái nào được bật phụ thuộc CPU và OS. Vì vậy, thêm một nhóm lệnh vào ISA còn kéo theo thay đổi cho context management, không chỉ cho compiler.

## Điều gì được chuyển?

Ở một điểm chuyển hợp lệ, kernel lưu program counter, stack pointer, thanh ghi và các trạng thái kiến trúc cần thiết vào cấu trúc thread. Sau đó kernel đổi sang stack và trạng thái của thread đích rồi tiếp tục thực thi. Tùy thiết kế, việc đổi không gian địa chỉ có thể đổi page-table root và làm mất một phần lợi ích của TLB/cache; nhiều kiến trúc có hỗ trợ giảm chi phí này.

Ví dụ cấu trúc `proc` của xv6 trong OSTEP giữ riêng trường `context` cho trạng thái register khi dừng/khởi động lại và trường `tf` trỏ tới trap frame của lần interrupt hiện tại. Cùng cấu trúc còn theo dõi state, PID, parent, kernel stack và file đang mở. Đây là ví dụ thiết kế để thấy saved CPU state là một phần trong metadata process; nó không quy định mọi kernel phải có hai cấu trúc hay tên trường giống nhau.

Trace timer-interrupt trong sách có hai lần lưu khác nhau. Khi ngắt tới, CPU chuyển vào kernel và lưu trạng thái user cần để có thể quay lại, trong ví dụ là trên kernel stack của process đang chạy. Nếu scheduler chọn process khác, mã `swtch` còn lưu register context kernel của A vào cấu trúc process, nạp context kernel của B và đổi kernel stack. Đường return-from-trap sau đó khôi phục trạng thái user của B. Tách hai bước giúp thấy interrupt vào kernel chưa tự nó là context switch; chi tiết lưu nào do CPU làm và mã kernel làm phụ thuộc kiến trúc.

Interrupt timer có thể đưa CPU vào kernel để scheduler quyết định tiếp tục hay đổi thread. Chuyển sang kernel mode nhưng vẫn chạy cùng thread là system call/interrupt entry, chưa chắc đã là context switch. Context switch thường xảy ra khi kernel chọn một thread khác.

## Chi phí và hệ quả

Chi phí không chỉ là số lệnh lưu/khôi phục thanh ghi. Thread mới có thể làm cache nóng của thread trước ít hữu ích; trên nhiều core, cache coherence và migration cũng tạo thêm chi phí. Tuy vậy, chuyển ngữ cảnh cho phép một tác vụ bị chặn nhường CPU để tác vụ khác tiến lên.

Tạo quá nhiều thread có thể làm tăng bộ nhớ stack, tranh chấp lock và số lần chuyển. Pool giới hạn concurrency có thể giữ hệ thống ổn định, nhưng số thread phù hợp phụ thuộc workload: tác vụ CPU-bound và I/O-bound có đặc điểm khác nhau.

### Đo system call và context switch

Muốn ước lượng system-call overhead, lặp một syscall nhỏ rồi chia thời gian tổng cho số lần gọi. Muốn ước lượng chuyển process, cho hai process trên cùng CPU luân phiên gửi/nhận qua hai pipe: mỗi lần một process block chờ đọc, kernel có thể chạy process kia. Đây là phép đo cả vòng trao đổi; cần tách chi phí pipe/read/write khỏi context switch nếu muốn diễn giải con số.

Đo thời gian rất ngắn dễ bị sai bởi độ phân giải timer, chi phí đọc timer, compiler, scheduler, interrupt và CPU migration. Lặp đủ nhiều lần, đo baseline của timer, ghim hai process vào cùng một CPU khi hệ điều hành hỗ trợ, chạy nhiều lượt rồi báo phân phối thay vì chỉ một con số. Kết quả của một máy không phải hằng số kiến trúc phổ quát.

## Tự kiểm tra

**Mỗi lần vào kernel đều context switch?** Không; kernel có thể xử lý system call rồi quay lại cùng thread.

**Thread blocked vì I/O có chiếm CPU liên tục không?** Không; nó chờ sự kiện rồi mới trở lại runnable.

**Context switch chỉ có chi phí lưu thanh ghi?** Không; cache, TLB và migration cũng có thể ảnh hưởng.

**Một vòng pipe ping-pong đo riêng context switch?** Không; syscall, pipe và scheduling cũng góp chi phí.

## Đọc tiếp

Scheduler quyết định runnable thread nào được chạy dựa trên mục tiêu latency, fairness và throughput.

## Nguồn đối chiếu

- *Operating Systems: Three Easy Pieces*, chương 4, phần “Data Structures” (trang chương 7–8; PDF trang 52–53), minh họa `context`, `tf`/trap frame và các metadata khác trong cấu trúc process của xv6.
- *Operating Systems: Three Easy Pieces*, chương 6 §§6.3–6.4 (trang chương 8–11; PDF trang 76–79), phân biệt trạng thái user do trap phần cứng lưu với context kernel do mã switch lưu, và nhắc rằng interrupt/trap lồng nhau tạo bài toán đồng bộ trong kernel.
- *Operating Systems: Three Easy Pieces*, chương 26, phần mở đầu (PDF được cung cấp trang 284–285), đối chiếu trạng thái riêng của thread với address space chung và việc chuyển thread trong cùng process.
