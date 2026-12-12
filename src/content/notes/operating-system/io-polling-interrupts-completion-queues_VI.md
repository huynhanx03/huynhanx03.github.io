---
title: "Polling, interrupt và completion queue"
category: "Operating System"
tags: ["operating-system", "io", "interrupt"]
description: "So sánh cách chờ thiết bị và theo dấu request qua completion queue để hiểu latency, batch và mức sử dụng CPU."
sources:
  - title: "Linux kernel: NAPI"
    url: "https://docs.kernel.org/networking/napi.html"
  - title: "Linux man-pages: io_uring(7)"
    url: "https://man7.org/linux/man-pages/man7/io_uring.7.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
updated: 2026-10-29
translationKey: "operating-system/io-polling-interrupts-completion-queues"
---

Sau khi gửi I/O, CPU có thể liên tục hỏi “xong chưa?”, ngủ chờ thiết bị báo, hoặc gửi nhiều yêu cầu vào queue rồi đọc completion sau. Mỗi cách đổi lượng CPU bị tiêu tốn, độ trễ và số việc có thể chạy đồng thời.

## Polling hay interrupt?

Giả sử process A yêu cầu đọc dữ liệu từ thiết bị:

```text
Polling:   A gửi request → CPU kiểm tra lặp lại → thấy xong → A tiếp tục
Interrupt: A gửi request → A ngủ, CPU chạy B → thiết bị báo → A được đánh thức
```

Polling hợp khi thao tác thường xong rất nhanh hoặc latency cực thấp quan trọng hơn CPU rảnh. Nếu thiết bị chậm, CPU polling chỉ đốt chu kỳ trong lúc không thể làm việc hữu ích khác. Interrupt giúp kernel cho A ngủ và chạy process B; khi thiết bị xong, handler ghi nhận trạng thái và đánh thức waiter. Đổi lại, vào/ra interrupt, schedule và context switch cũng tốn thời gian.

| Điều kiện | Thường nên cân nhắc | Chi phí cần nhìn |
| --- | --- | --- |
| Request rất ngắn, ít việc khác sẵn sàng | Polling ngắn hoặc busy poll có giới hạn | CPU bị giữ bận |
| Thời gian hoàn tất dài hoặc biến động | Interrupt hoặc completion wait | Handler, wakeup và scheduling |
| Nhiều event dồn dập | Poll theo batch có ngân sách | Batch lớn làm tăng latency |
| Tải thay đổi theo thời gian | Chuyển polling ngắn sang chờ interrupt | Phức tạp hơn, cần đo điểm chuyển |

### Theo dấu khoảng chờ trong các timeline của §36.4

Các timeline trong §36.4 minh họa một yêu cầu đĩa mất năm ô thời gian sau khi được gửi. Khi **polling**, process A tiếp tục chạy nhưng các ô `p` chỉ là lần đọc status register; CPU không làm việc hữu ích khác trong lúc đĩa phục vụ request. Với **interrupt**, A ngủ, CPU chạy process B trong khoảng đó, rồi interrupt đánh thức A khi đĩa xong. Cả hai cách vẫn chờ cùng một thiết bị; khác nhau là CPU có thể làm việc khác hay không.

Nếu thiết bị hoàn tất gần như ngay lập tức, vài lần polling có thể rẻ hơn vào handler và schedule qua lại. Nếu thời gian chờ dài hoặc biến động, interrupt thường tận dụng CPU tốt hơn. Polling ngắn rồi chuyển sang ngủ kết hợp hai phía. Các ô trong timeline chỉ giải thích overlap, không phải benchmark hay thời gian cố định của thiết bị thật.

## Mỗi packet một interrupt có thể quá đắt

Nếu card mạng phát interrupt cho từng packet ở tốc độ cao, CPU có thể dành gần hết thời gian vào handler mà ứng dụng không kịp xử lý request. Cơ chế batching giảm số lần vào kernel, nhưng nếu đợi gom đủ batch sẽ tăng thời gian chờ của packet đầu tiên.

Khi interrupt đến liên tục, CPU vẫn đang “bận làm việc”: nó liên tục chạy handler để nhận packet mới. Nhưng nếu gần như không còn thời gian cho tiến trình người dùng chạy, ứng dụng không xử lý kịp các request đã nhận. Trạng thái này gọi là **interrupt livelock**: hệ thống không đứng yên như deadlock, nhưng phần việc cần hoàn tất lại tiến rất chậm hoặc không tiến. OSTEP dùng tình huống luồng packet lớn làm ví dụ cho vấn đề này.

### Coalescing đổi overhead lấy độ trễ

Thiết bị có thể đợi một khoảng ngắn sau completion đầu tiên, rồi dùng một interrupt để báo nhiều completion đã xảy ra trong lúc chờ. Ta mô hình hóa bằng một cửa sổ cố định 2 ms, bắt đầu tại completion đầu tiên; bỏ qua thời gian chạy handler và độ lệch timer:

| Completion | Không coalescing: lúc báo | Cửa sổ 2 ms: batch và lúc báo | Thời gian chờ thêm trong mô hình |
|---:|---:|---|---:|
| 0.0 ms | 0.0 ms | Batch 1, báo lúc 2.0 ms | 2.0 ms |
| 0.8 ms | 0.8 ms | Batch 1, báo lúc 2.0 ms | 1.2 ms |
| 1.7 ms | 1.7 ms | Batch 1, báo lúc 2.0 ms | 0.3 ms |
| 2.3 ms | 2.3 ms | Batch 2, báo lúc 4.3 ms | 2.0 ms |

Trong trace này, bốn interrupt giảm còn hai. Đổi lại, completion đầu tiên chờ thêm 2 ms trước khi CPU được thông báo. Cửa sổ dài hơn có thể gom nhiều completion hơn nhưng cũng có thể làm tăng độ trễ; đây là mô hình minh họa nguyên lý, không phải lịch cố định của mọi card mạng. Phần cứng có thể dùng ngưỡng packet, timer thích nghi hoặc quy tắc riêng.

**Tự kiểm tra:** Nếu giữ nguyên bốn thời điểm completion nhưng tăng cửa sổ thành 3 ms, có bao nhiêu interrupt và completion nào chờ lâu nhất? **Lời giải:** Cả bốn completion đều rơi trong batch đầu và được báo lúc 3.0 ms. Còn một interrupt; completion đầu chờ thêm 3 ms, lâu nhất trong batch. Số lần vào handler giảm, nhưng request sớm nhất phải đợi lâu hơn.

Linux dùng **NAPI** để xử lý nhận packet theo lượt có giới hạn. Interrupt báo queue có việc và driver lên lịch poll; lượt poll xử lý tối đa `budget` packet. Nếu đã dùng hết budget, kernel gọi lại để xử lý phần còn lại. Khi queue đã cạn, driver hoàn tất NAPI rồi bật lại interrupt. Giới hạn này giúp một queue không giữ CPU mãi. NAPI cũng có thể được cấu hình chạy trong thread riêng; chi tiết phụ thuộc driver/kernel ([Linux NAPI](https://docs.kernel.org/networking/napi.html)).

NAPI và **interrupt coalescing** liên quan nhưng không đồng nghĩa: NAPI quyết định cách poll/tiếp tục một lượt; coalescing ở thiết bị trì hoãn hoặc gộp thông báo interrupt. Gộp nhiều packet giảm overhead nhưng đổi lại latency; NAPI không tự bật coalescing phần cứng.

## Completion queue ghép nhiều request với kết quả

Với completion-based I/O, ứng dụng có thể submit nhiều request mà không chờ từng request một. Kernel/thiết bị xử lý chúng; khi mỗi thao tác có kết quả, completion queue ghi một entry chứa mã request và status/byte count.

```text
Submit:   A(read block 10), B(write block 20)
Complete: B(id=B, result=4096), A(id=A, result=4096)
```

Thứ tự hoàn tất có thể khác thứ tự gửi. Mỗi entry cần được ghép với request tương ứng; một write hoàn tất ít byte hơn yêu cầu vẫn cần xử lý phần còn lại hoặc báo lỗi. Buffer được kernel/thiết bị dùng phải còn sống tới completion. Queue depth lớn hơn có thể tận dụng song song của thiết bị, nhưng cũng làm tăng lượng request đang chờ, bộ nhớ và tail latency; tăng queue không tự làm thao tác đơn nhanh hơn.

## Chọn cách chờ bằng số đo

Khi so sánh, ghi lại CPU time, throughput, p50/p99 latency, số request outstanding và độ dài queue. Đo ở tải thấp lẫn cao: busy poll có thể giảm latency khi queue nóng nhưng tiêu thụ core khi queue rỗng; batching có thể tăng throughput nhưng làm chậm request đầu batch. Giới hạn queue và backpressure để hệ thống không nhận thêm việc nhanh hơn tốc độ hoàn thành.

## Tóm tắt

- Polling hỏi lặp lại và giữ CPU bận; interrupt cho CPU làm việc khác trong lúc thiết bị chạy.
- Polling có thể hợp với request rất ngắn; chờ interrupt thường hợp với thao tác dài hơn.
- Interrupt flood có thể gây livelock; coalescing giảm số lần báo nhưng tăng thời gian chờ của completion đến sớm.
- NAPI poll packet theo budget; NAPI và interrupt coalescing giải quyết hai phần khác nhau của đường nhận packet.
- Completion queue cho phép nhiều request outstanding và ghép kết quả bằng ID.
- Queue depth, batch size và thời gian chờ là các trade-off cần đo theo workload.

## Tự kiểm tra

**Request xong sau 20 ms. CPU polling suốt 20 ms trong khi còn process B runnable: hệ thống đã tận dụng tốt CPU chưa?** Chưa; interrupt/wait có thể cho B chạy trong thời gian thiết bị làm việc.

**Đã nhận NAPI event nghĩa là có thể xử lý mọi packet trong queue ở một lượt?** Không. `budget` giới hạn công việc mỗi lượt; nếu còn packet, NAPI được poll tiếp.

**A gửi trước B thì completion của A luôn đứng trước B?** Không. Ghép bằng ID và giữ thứ tự riêng cho những thao tác có yêu cầu ordering.

## Đọc tiếp

NVMe mở rộng ý tưởng submission/completion queue để thiết bị storage xử lý nhiều request song song.
