---
title: "Superscalar và thực thi ngoài thứ tự"
category: "Operating System"
tags: ["cpu", "superscalar", "out-of-order", "performance"]
description: "Theo dõi dependency, register renaming, instruction window và cách CPU khai thác lệnh độc lập."
updated: 2026-10-29
translationKey: "operating-system/superscalar-out-of-order-execution"
---

Một chương trình viết theo thứ tự, nhưng không phải mọi lệnh đều cần kết quả của lệnh ngay trước đó. CPU **superscalar** tìm các lệnh độc lập để phát tới nhiều execution unit; CPU **out-of-order** còn có thể cho lệnh đã sẵn sàng chạy trong lúc một lệnh cũ đang chờ. Mục tiêu là giữ phần cứng bận mà vẫn cho chương trình nhìn thấy kết quả đúng như thứ tự kiến trúc.

## Tìm lệnh độc lập

Xét các phép tính:

    A: R3 = R1 + R2
    B: R6 = R4 + R5
    C: R7 = R3 * 2

B và A độc lập nên có thể thực thi chồng lấp nếu có đủ tài nguyên. C cần R3 do A tạo ra nên phải chờ A. CPU không thể xóa một dependency dữ liệu thật bằng cách tăng số ALU.

Có ba quan hệ thường cần phân biệt:

- **RAW (read after write):** lệnh sau đọc giá trị do lệnh trước tạo ra. Đây là dependency thật.
- **WAR (write after read):** lệnh sau ghi vào tên register mà lệnh trước vẫn cần đọc.
- **WAW (write after write):** hai lệnh ghi cùng tên register và phải giữ đúng giá trị cuối cùng.

WAR và WAW có thể chỉ là xung đột do tên register được dùng lại; đó chưa chắc là hai phép tính cần dữ liệu của nhau.

## Register renaming loại phụ thuộc giả

CPU có thể ánh xạ các tên register kiến trúc sang các physical register nội bộ. Mỗi lần ghi tạo một phiên bản đích mới. Lệnh đọc giữ tham chiếu tới phiên bản mà nó cần; lệnh ghi sau không ghi đè dữ liệu mà lệnh trước còn phải đọc. Cách này loại nhiều WAR/WAW giả, nhưng RAW vẫn phải chờ đúng kết quả.

Hãy hình dung R3 ban đầu giữ giá trị cũ. Lệnh A đọc R3 rồi tạo phiên bản mới; một lệnh trẻ hơn ghi R3 sẽ được cấp physical register khác. A vẫn đọc được phiên bản cũ, còn các lệnh sau điểm ghi sẽ dùng phiên bản mới. Khi retirement diễn ra đúng thứ tự, chương trình vẫn thấy tên R3 nhận giá trị cuối theo quy tắc ISA.

## Từ decode đến retirement

Một CPU có thể chia công việc thành các giai đoạn khái quát:

1. **Fetch/decode:** lấy instruction và giải mã thành operation nội bộ.
2. **Rename/dispatch:** gắn nguồn và đích vào phiên bản physical register rồi đưa operation vào cửa sổ lệnh.
3. **Issue/execute:** chọn operation có toán hạng sẵn sàng và tài nguyên phù hợp.
4. **Complete:** ghi nhận kết quả khi phép toán xong.
5. **Retire:** công bố kết quả theo thứ tự chương trình.

Các implementation có thể gộp hoặc tách giai đoạn và dùng cấu trúc khác nhau. Một instruction cũng có thể tạo nhiều operation nội bộ; vì vậy “instruction mỗi chu kỳ” và “operation mỗi chu kỳ” không phải lúc nào cũng cùng đơn vị.

### Mỗi loại lệnh có thể cần một execution unit khác nhau

Superscalar không chỉ là đặt thêm một ALU giống nhau. Front end có thể lấy và giải mã nhiều lệnh, còn back end phân công chúng tới execution unit phù hợp. Cách chia dưới đây là bản đồ khái niệm để đọc luồng công việc; tên khối và cách ghép chúng thay đổi theo ISA và từng CPU.

| Công việc trong mô hình | Execution unit thường được dùng để giải thích | Vai trò |
| --- | --- | --- |
| Cộng số nguyên hoặc phép logic trên số nguyên vô hướng | Integer unit (IU), thường được gọi là integer ALU | Tính số nguyên và thao tác bit như AND, OR, XOR, shift |
| Tính toán số thực vô hướng | Floating-point unit (FPU) | Thực hiện phép toán số thực, vốn có biểu diễn và quy tắc khác số nguyên |
| Đọc hoặc ghi bộ nhớ | Load-store unit (LSU) | Tính địa chỉ hiệu dụng rồi phối hợp việc load/store; một số CPU tách address-generation unit riêng |
| Rẽ nhánh có điều kiện hoặc không điều kiện | Branch execution unit (BEU) trong mô hình của sách | Kiểm tra điều kiện và xác định luồng điều khiển tiếp theo |
| Phép toán trên nhiều lane số nguyên hoặc số thực | Vector/SIMD unit khi CPU có hỗ trợ | Áp dụng một lệnh lên nhiều phần tử; [bài SIMD](/vi/notes/operating-system/simd-data-parallelism/) giải thích cách dữ liệu được chia lane |

Trong cách dùng của chương này, **ALU** là tên khái quát cho mạch thực thi phép toán số học hoặc logic; IU và FPU là các loại được phân biệt theo kiểu dữ liệu. Không nên hiểu bảng là sơ đồ cứng cho mọi chip: một CPU có thể có nhiều unit cùng loại, gộp chức năng, tách một unit thành nhiều pipeline, hoặc biến một instruction thành nhiều micro-operation.

### Dispatcher không thể dùng cả hai ALU cho mọi cặp

Trong mô hình DLW-2, mạch **dispatch** xem hai lệnh vừa lấy và quyết định chúng có thể chạy cùng một chu kỳ không. Cặp A và B ở đầu bài không phụ thuộc nhau, nên mô hình có thể gửi một lệnh tới mỗi ALU. Nhưng cặp A và C không thể chạy như vậy: C cần giá trị `R3` mà A chưa tính xong. Dispatcher đưa chúng tới ALU thứ nhất theo đúng thứ tự, còn ALU thứ hai có thể để trống.

Đây là quy tắc của mô hình hai-ALU trong sách, không phải cách mọi CPU hiện đại lập lịch. CPU out-of-order có thể tìm một operation độc lập ở xa hơn trong instruction window; tuy vậy, nó vẫn không thể cho C dùng `R3` trước khi A tạo ra giá trị đó.

Ta có thể nhìn giới hạn tài nguyên qua một đoạn mã giả:

    I1: R8 = R1 + R2
    I2: F4 = F2 + F3
    I3: R7 = MEM[R5 + 8]
    I4: R9 = R8 + R10

I1 cần unit số nguyên, I2 cần đường thực thi số thực, còn I3 cần đường load/store. Nếu chúng không phụ thuộc nhau, front end đủ rộng và các unit tương ứng đang rảnh, CPU có thể cho một phần công việc chồng lấp. Nhưng I4 phải đợi giá trị `R8` do I1 tạo ra, dù còn ALU khác đang rảnh. Ngược lại, nếu chương trình chủ yếu chờ load và đường LSU hoặc băng thông bộ nhớ đã bận, thêm ALU số nguyên không xử lý đúng điểm nghẽn. Đây là mô hình giải thích loại tài nguyên; nó không dự đoán số lệnh thực tế hoàn tất trong một chu kỳ của CPU cụ thể.

### Fetch hai lệnh vẫn có thể lãng phí một slot

Mô hình DLW-2 trong sách có lệnh dài 2 byte và lấy một cặp lệnh liền nhau, tổng cộng 4 byte, mỗi lượt fetch. Giả sử cặp bắt đầu ở địa chỉ `0x100`:

Các lệnh dưới đây dùng cú pháp giả lập để cho thấy địa chỉ và đường điều khiển; chúng không phải mã máy hay mnemonic chính xác của DLW-2.

| Slot được fetch | Địa chỉ | Lệnh | Thuộc đường nào? |
| --- | --- | --- | --- |
| 0 | `0x100` | `if Z=1 goto 0x200` | Lệnh nhánh |
| 1 | `0x102` | `R4 = R4 + 1` | Đường chạy tiếp tuần tự |

Nếu điều kiện làm nhánh đi tới `0x200`, lệnh ở `0x102` không thuộc đường chạy đúng; DLW-2 phải bỏ nó và chuyển fetch tới đích. Một slot đã dùng để lấy lệnh nhưng không cung cấp công việc hữu ích cho đường mới, tạo bubble trong mô hình này. Vì vậy, fetch hai lệnh mỗi chu kỳ không đồng nghĩa CPU luôn đưa được hai lệnh đúng đường vào back end. Với CPU thật, predictor, cách nhóm lệnh và vị trí giải quyết nhánh làm thay đổi chi phí; xem thêm [bài dự đoán nhánh](/vi/notes/operating-system/branch-prediction-and-speculation/).

**Instruction window** giữ các operation đang chờ hoặc đang chạy. Scheduler tìm operation đủ toán hạng và có execution unit thích hợp. Nếu một load đang đợi cache, phép cộng độc lập phía sau có thể chạy trước. Nếu mọi operation còn lại đều phụ thuộc vào load đó, cửa sổ lớn hơn cũng không tạo ra việc độc lập để làm.

### Theo dấu một lần ghi đè register

Giả sử ban đầu `R1` trỏ tới physical register `P1`, `R2` tới `P2`, và tương tự với các register khác. Ta có `R2 = 2`, `R3 = 10`, `R5 = 1`, còn lần đọc `MEM[A]` sẽ trả về `7` nhưng đang chờ bộ nhớ:

| Lệnh theo thứ tự chương trình | Phiên bản được đọc | Phiên bản đích mới |
| --- | --- | --- |
| I1: `R1 = MEM[A]` | địa chỉ `A` | `R1 → P6` |
| I2: `R4 = R1 + R2` | `P6`, `P2` | `R4 → P7` |
| I3: `R1 = R3 + R5` | `P3`, `P5` | `R1 → P8` |
| I4: `R6 = R1 + R4` | `P8`, `P7` | `R6 → P9` |

Khi rename I2, CPU ghi nhớ rằng nó cần phiên bản `R1` do I1 tạo ra (`P6`). I3 ghi một phiên bản mới (`P8`), không ghi đè `P6`; vì vậy phép cộng của I3 có thể hoàn tất trong lúc I1 còn chờ. Đây là cách loại xung đột do I2 đọc và I3 ghi cùng tên `R1` (**WAR**), đồng thời cho phép hai lần ghi `R1` hoàn tất khác thứ tự mà không đảo giá trị cuối (**WAW**).

Một lịch hoàn tất có thể là `I3 → I1 → I2 → I4`: I3 ghi `11` vào `P8`; khi load về, I1 ghi `7` vào `P6`, I2 ghi `9` vào `P7`, rồi I4 ghi `20` vào `P9`. I4 phải chờ cả `P8` lẫn `P7`, nên vẫn đọc đúng phiên bản `R1` mới và kết quả `R4` cần thiết. Dù I3 hoàn tất trước, các lệnh chỉ retire theo thứ tự `I1 → I2 → I3 → I4`; do đó giá trị kiến trúc cuối của `R1` là `11`, không phải giá trị cũ `7` của I1.

Đây là một lịch minh họa, không phải dự đoán số chu kỳ: độ trễ, số lệnh có thể phát mỗi chu kỳ và cách biểu diễn ROB thay đổi theo bộ xử lý. Retirement cũng không nhất thiết chép mọi giá trị vào một “register file kiến trúc” riêng; trong nhiều thiết kế, nó xác nhận thứ tự và cập nhật ánh xạ trạng thái có thể phục hồi.

## ROB giữ trạng thái có thể khôi phục

**Reorder buffer (ROB)** hoặc cơ chế tương đương theo dõi các operation theo thứ tự chương trình. Operation có thể hoàn tất khác thứ tự, nhưng chỉ những operation đã tới đầu hàng và không còn lỗi mới được retire. Nhờ vậy, CPU có thể giữ trạng thái kiến trúc theo thứ tự ngay cả khi bên trong chạy out-of-order.

Nếu exception hoặc dự đoán nhánh sai xảy ra, CPU bỏ phần operation trẻ chưa retire và phục hồi trạng thái từ điểm kiến trúc hợp lệ. ROB không làm phép tính nhanh hơn; nó cho phép phần cứng trì hoãn việc công bố kết quả cho đến khi biết chúng có thể trở thành trạng thái chương trình hay chưa.

## Load/store và dependency của bộ nhớ

Với hai truy cập bộ nhớ, CPU có thể chưa biết chúng trỏ tới cùng một địa chỉ cho tới khi tính xong địa chỉ. Nếu load trẻ chạy trước một store già mà sau đó phát hiện cùng địa chỉ, load có thể đã đọc dữ liệu cũ. Bộ xử lý vì vậy theo dõi load/store trong queue, chuyển tiếp dữ liệu từ store khi điều kiện phù hợp, hoặc kiểm tra lại và chạy lại phần bị ảnh hưởng.

Đây là **memory disambiguation**: dự đoán hoặc kiểm tra liệu hai truy cập có alias. Nó giúp tránh chờ một store khi địa chỉ store chưa rõ nhưng cuối cùng thuộc vùng khác. Cơ chế cụ thể phụ thuộc CPU; ứng dụng vẫn phải tuân theo memory model của ISA và ngôn ngữ. Không được suy luận rằng vì CPU chạy nội bộ ngoài thứ tự nên thread khác sẽ quan sát mọi thứ theo thứ tự bất kỳ.

## Vì sao CPU vẫn không chạy vô hạn việc song song?

Khả năng khai thác song song bị giới hạn bởi:

- RAW dependency và chuỗi phép toán tuần tự.
- Nhánh phải chờ kết quả hoặc predictor đoán sai.
- Cache miss và độ trễ RAM.
- Số execution unit cùng loại, cổng đọc/ghi và băng thông.
- Kích thước cửa sổ lệnh, ROB, queue và giới hạn công suất.

Thêm queue hoặc mở rộng bộ lập lịch có chi phí diện tích, điện năng và độ phức tạp. Nếu workload không có đủ operation độc lập, nhiều entry hơn không giúp tăng tốc đáng kể. Hãy xem latency và throughput theo đúng instruction, CPU và dữ liệu đang dùng; không lấy một peak của nhà sản xuất làm tốc độ mọi chương trình.

### Structural hazard: việc độc lập vẫn có thể tranh cùng tài nguyên

Xét hai lệnh không phụ thuộc nhau:

    I1: R8 = R1 + R2
    I2: R9 = R3 + R4

Nếu có hai ALU sẵn sàng, phần tính toán có thể chạy đồng thời. Nhưng trong một mô hình đơn giản có register file dùng chung, mỗi lệnh cần đọc hai toán hạng và ghi một kết quả. Để phục vụ cả hai lệnh cùng lúc, giao diện đó phải đáp ứng được bốn lượt đọc và hai lượt ghi trong khoảng thời gian tương ứng. Thiếu cổng hoặc băng thông ở một bước thì một lệnh phải đợi, dù không có dependency dữ liệu.

Đây là **structural hazard**: tranh chấp do năng lực của tài nguyên, khác với **RAW**, nơi lệnh sau thật sự cần kết quả của lệnh trước. Cổng đọc/ghi là mô hình minh họa từ sách; CPU hiện đại có thể dùng physical register file, bank, queue và đường forwarding với tổ chức khác. Thêm cổng tốn diện tích và dây nối; sách mô tả chi phí register file tăng xấp xỉ theo bình phương số cổng, nhưng không nên đọc đó như định luật diện tích chính xác cho mọi thiết kế. Một file dùng chung lớn hơn cũng có thể tăng độ trễ truy cập, nên thiết kế có thể tách file số nguyên, số thực và vector để giảm mức độ tranh cổng. Đó là một đánh đổi kiến trúc, không phải tuyên bố rằng mọi CPU hiện nay dùng đúng một cách bố trí.

Vì thế, “hai lệnh độc lập” chỉ có nghĩa là chúng không phải chờ kết quả của nhau. Chúng vẫn cần đủ execution unit, khả năng đọc toán hạng và chỗ nhận kết quả. Khi tối ưu, hãy hỏi chính xác bước nào đang bão hòa; thêm ALU sẽ không giúp nếu điểm nghẽn nằm ở đường cấp toán hạng hoặc băng thông ghi kết quả.

## Tự kiểm tra

**Register renaming có thể bỏ RAW dependency không?** Không. Lệnh đọc vẫn cần đúng giá trị do lệnh trước tạo ra.

**Một operation hoàn tất out-of-order có lập tức trở thành trạng thái chương trình không?** Không. Nó thường chờ đến khi có thể retire an toàn theo thứ tự kiến trúc.

**CPU có thể cho load vượt một store chưa rõ địa chỉ không?** Có thể thử nếu implementation cho phép; khi phát hiện alias, phần phụ thuộc phải được sửa hoặc chạy lại để giữ đúng kết quả.

**Cửa sổ lệnh lớn hơn có luôn tăng hiệu năng không?** Không. Nó chỉ giúp tìm thêm việc độc lập; dependency, cache, băng thông và tài nguyên thực thi vẫn giới hạn.

**Hai phép cộng không phụ thuộc nhau có chắc chạy cùng lúc không?** Không. Chúng còn cần đủ ALU và năng lực đọc/ghi toán hạng; tranh chấp tài nguyên có thể buộc một lệnh chờ.

**Một workload có nhiều load độc lập, trong khi ALU số nguyên thường rảnh. Thêm ALU có chắc giúp nhanh hơn không?** Không. Nếu load/store unit, cache hoặc băng thông bộ nhớ mới là tài nguyên bão hòa, thêm ALU không làm các lần đọc dữ liệu hoàn tất sớm hơn.

**DLW-2 lấy hai lệnh cùng lúc, lệnh đầu là nhánh taken. Có chắc cả hai slot đều trở thành lệnh hữu ích không?** Không. Trong mô hình sách, lệnh tuần tự ở slot thứ hai bị bỏ vì luồng điều khiển chuyển sang đích nhánh; slot đó trở thành bubble.

**Trong DLW-2, cặp A rồi C có thể chạy đồng thời trên hai ALU không?** Không. C đọc `R3` do A tạo ra, nên đây là RAW dependency và dispatcher phải giữ thứ tự.

## Nguồn đối chiếu

- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia-32-architectures-optimization.html): hướng dẫn tối ưu cùng dữ liệu latency/throughput theo CPU.
- [AMD Software Optimization Guide for the Zen 5 Microarchitecture](https://docs.amd.com/v/u/en-US/58455_1.00): các đặc tính implementation hiện hành và cách tối ưu code.
- [Intel 64 and IA-32 Architectures Software Developer’s Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html): ISA, memory ordering và trạng thái kiến trúc.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 2, document 356477-050US](https://cdrdv2-public.intel.com/821614/356477-Optimization-Reference-Manual-V2-050.pdf), §§6.8.2.1–6.8.2.2: ví dụ pipeline và AGU riêng trên Intel Atom; đây là mô tả implementation cụ thể, không phải sơ đồ mọi CPU.
- *Inside the Machine*, Chapter 4, printed pp. 63–78: two-wide fetch and the taken-branch slot discard, scalar/vector data types, specialized execution-unit roles, data hazards, register renaming, structural hazards, and register-file port/latency tradeoffs.
- Xem thêm [dự đoán nhánh và speculative execution](/vi/notes/operating-system/branch-prediction-and-speculation/) và [CPU pipeline](/vi/notes/operating-system/cpu-pipeline/).
