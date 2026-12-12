---
title: "Pipeline CPU và các dạng hazard"
category: "Operating System"
tags: ["computer-architecture", "cpu", "pipeline"]
description: "Theo dõi instruction qua pipeline và hiểu data, control, structural hazard làm giảm thông lượng như thế nào."
updated: 2026-10-30
translationKey: "operating-system/cpu-instruction-pipeline-hazards"
sources:
  - title: "Inside the Machine, Chapter 4: Superscalar Execution, printed pp. 75–78 / PDF pp. 97–100"
    url: "https://nostarch.com/insidemachine"
---

Pipeline chia việc thực thi instruction thành các giai đoạn như fetch, decode, execute, memory và writeback. Khi pipeline đã đầy, nhiều instruction thuộc các giai đoạn khác nhau có thể tiến song song. Mục tiêu là tăng throughput; latency của một instruction không nhất thiết giảm theo cùng tỷ lệ.

## Ba dạng hazard

- **Data hazard:** instruction sau cần giá trị do instruction trước tạo ra, nhưng giá trị chưa tới được đầu vào cần dùng. Forwarding có thể chuyển kết quả giữa các stage; nếu chưa đủ, pipeline chèn stall/bubble.
- **Control hazard:** nhánh làm chưa biết instruction tiếp theo. CPU có thể dự đoán nhánh; dự đoán sai phải bỏ công việc speculative và nạp lại đường đúng.
- **Structural hazard:** hai thao tác cùng cần một tài nguyên phần cứng không thể phục vụ đồng thời, như một cổng memory dùng chung.

### Ví dụ structural hazard trong mô hình của sách

Sách dùng mô hình DLW-2 có hai ALU và một register file dùng chung. Hai lệnh độc lập có thể tính kết quả cùng lúc, nhưng nếu cả hai cần ghi kết quả trong cùng chu kỳ và register file chỉ có một cổng ghi, phần cứng chưa thể nhận cả hai lần ghi. Đây là structural hazard: dữ liệu không phụ thuộc nhau, nhưng chúng tranh cùng tài nguyên. Thêm cổng ghi, tách register file, hoặc trì hoãn một lệnh là những cách thiết kế có thể xử lý xung đột; mỗi cách có chi phí phần cứng và điều khiển riêng.

### Forwarding giảm thời gian đợi, không xóa dependency

Xét pipeline năm stage cổ điển: **IF** lấy instruction, **ID** giải mã/đọc register, **EX** tính toán, **MEM** truy cập memory, **WB** ghi kết quả. Giả sử đây là hai phép cộng một chu kỳ, `R1` ban đầu bằng 4, `R2=8`, `R3=5`, `R5=2`:

```text
I1: R1 = R2 + R3   // tạo R1 = 13
I2: R4 = R1 + R5   // cần đúng R1 do I1 tạo ra
```

| Chu kỳ | I1 | I2 | Điều gì xảy ra? |
| --- | --- | --- | --- |
| 1 | IF |  | I1 được lấy. |
| 2 | ID | IF | I1 đọc R2 và R3. |
| 3 | EX | ID | I1 tính ra 13. I2 chưa thể đọc kết quả mới từ register file. |
| 4 | MEM | EX | Forwarding đưa 13 từ đường kết quả của I1 tới đầu vào ALU của I2; I2 tính `13+2=15`. |
| 5 | WB | MEM | I1 ghi 13 vào R1; I2 tiếp tục qua pipeline. |
| 6 |  | WB | I2 ghi 15 vào R4. |

Không có forwarding, I2 phải chờ tới khi có thể lấy giá trị mới của R1 sau writeback; pipeline sẽ chèn bubble. Số bubble chính xác phụ thuộc thời điểm đọc/ghi register file và những đường bypass mà thiết kế có. Forwarding không cho I2 tính trước khi I1 tạo ra 13: nó chỉ gửi kết quả sẵn có thẳng tới nơi cần, thay vì chờ nó đi vòng qua register file.

Nếu I1 là `R1 = MEM[R2]`, giá trị thường chỉ sẵn sau khi load hoàn tất truy cập cache/memory. Forwarding không thể gửi data chưa về tới processor, nên một load-use dependency vẫn có thể cần stall. Độ trễ và số stall phụ thuộc pipeline và tầng cache.

Forwarding xử lý dependency thật bằng cách rút ngắn đường tới toán hạng. **Register renaming** giải một vấn đề khác: nó cấp phiên bản vật lý riêng cho các lần ghi cùng tên register để loại nhiều WAR/WAW giả. RAW vẫn giữ nguyên, vì lệnh đọc vẫn cần giá trị mà producer tạo ra. Xem thêm [superscalar và thực thi ngoài thứ tự](/vi/notes/operating-system/superscalar-out-of-order-execution/) để theo dấu renaming và các lệnh hoàn tất ngoài thứ tự.

## CPI và throughput

Trong mô hình lý tưởng **single-issue**, pipeline có thể hoàn tất gần một instruction mỗi chu kỳ sau khi lấp đầy. **IPC** là số instruction hoàn tất trung bình mỗi chu kỳ; **CPI** là số chu kỳ trung bình cho mỗi instruction. Trên cùng một luồng công việc và cùng cách đo, hai đại lượng gần nghịch đảo nhau, nhưng peak issue rate không phải IPC thực tế. CPU superscalar có thể phát hành nhiều instruction mỗi chu kỳ, nên giới hạn lý thuyết của nó cao hơn. Stall, cache miss, dependency và branch misprediction làm IPC giảm. Tổng thời gian còn phụ thuộc clock frequency và số instruction; giảm CPI không đảm bảo chương trình nhanh hơn nếu tần số hoặc số lệnh thay đổi.

Compiler có thể sắp xếp instruction để che latency khi semantics cho phép; CPU out-of-order có thể tìm instruction độc lập phía sau. Cả hai vẫn phải giữ kết quả quan sát được đúng theo kiến trúc.

## Tự kiểm tra

**Pipeline năm stage có nghĩa mỗi instruction hoàn tất trong một phần năm chu kỳ?** Không; các stage chạy song song trên instruction khác nhau.

**Branch misprediction làm sai kết quả chương trình?** Không; kết quả speculative bị bỏ trước khi trở thành trạng thái kiến trúc.

**Throughput và latency giống nhau?** Không.

**`I1: R1=R2+R3`; `I2: R4=R1+R5`. Nếu CPU có hai ALU, hai phép cộng có thể chạy song song ngay không?** Không. I2 có RAW dependency lên kết quả của I1. Forwarding có thể chuyển giá trị ngay khi I1 tính xong, nhưng I2 vẫn phải đợi tới lúc đó.

## Nguồn và phạm vi

*Inside the Machine*, Chương 4, bản in trang 75–78 / PDF trang 97–100, dùng các mô hình DLW-2 để phân tích data hazard, forwarding, register renaming, structural hazard do giới hạn cổng ghi và control hazard do nhánh. Ví dụ năm stage IF/ID/EX/MEM/WB trong bài là mô hình pipeline phổ biến để theo dõi dependency, không phải sơ đồ bắt buộc của mọi CPU. Chi tiết bypass và số bubble phụ thuộc microarchitecture.

## Đọc tiếp

Branch predictor đoán hướng nhánh để giảm bubble, còn speculative execution mở rộng công việc trước khi biết nhánh chắc chắn. [Bài superscalar](/vi/notes/operating-system/superscalar-out-of-order-execution/) giải thích thêm forwarding, register renaming và retirement.
