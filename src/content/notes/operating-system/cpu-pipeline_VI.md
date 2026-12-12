---
title: "Pipeline CPU: xử lý nhiều lệnh chồng lấp"
category: "Operating System"
tags: ["cpu", "pipeline", "hazards", "computer architecture"]
description: "Hiểu các giai đoạn pipeline và ba loại hazard khiến CPU phải chờ hoặc đổi cách thực thi."
updated: 2026-10-29
translationKey: "operating-system/cpu-pipeline"
---

Nếu mỗi lệnh phải hoàn tất toàn bộ công việc rồi CPU mới bắt đầu lệnh tiếp theo, nhiều bộ phận phần cứng sẽ nhàn rỗi theo từng khoảng. Pipeline chia quá trình xử lý thành các giai đoạn, giống dây chuyền: một lệnh được giải mã trong lúc lệnh trước đang thực thi và lệnh sau đang được lấy.

Pipeline tăng khả năng **throughput** — số lệnh hoàn tất trong một khoảng thời gian — bằng cách chồng lấp công việc. Nó không nhất thiết giảm **latency** của một lệnh đơn. Sự khác nhau này rất quan trọng khi diễn giải câu “pipeline làm CPU nhanh hơn”.

## Mô hình bốn giai đoạn trong sách

Chương 3 của *Inside the Machine* cố ý chỉ theo dõi lệnh số học `add A, B, C`. Tác giả tách nó thành bốn giai đoạn: lấy lệnh (*fetch*), giải mã (*decode*), thực thi (*execute*: đọc A và B rồi cộng), và ghi kết quả (*write-back*: ghi vào C). Trong mô hình này, fetch và decode thuộc **front end**; execute và write-back thuộc **back end**. Đây là cách chia để theo dõi luồng lệnh, không phải ranh giới vật lý giống nhau ở mọi CPU.

Sách so sánh một bộ xử lý **single-cycle** với pipeline bốn giai đoạn. Giả sử cả bốn giai đoạn mất 1 ns, các lệnh độc lập và không có stall:

| Cách tổ chức | Clock | Lệnh đầu hoàn tất | Bốn lệnh hoàn tất | Tốc độ hoàn tất ổn định |
| --- | ---: | ---: | ---: | ---: |
| Single-cycle: một chu kỳ đi qua cả bốn giai đoạn | 4 ns | 4 ns | 16 ns | 0,25 lệnh/ns |
| Pipeline: mỗi giai đoạn có một chu kỳ riêng | 1 ns | 4 ns | 7 ns | 1 lệnh/ns |

Pipeline không làm lệnh đầu xong sớm hơn: nó vẫn cần bốn giai đoạn, tức 4 ns. Khác biệt xuất hiện sau đó: lệnh kế tiếp bắt đầu trước khi lệnh trước rời CPU, nên bốn kết quả lần lượt hoàn tất ở cuối các mốc 4, 5, 6 và 7 ns. Với luồng dài, throughput tối đa tăng bốn lần; với đúng bốn lệnh này, thời gian giảm từ 16 ns xuống 7 ns, tức speedup `16/7 ≈ 2,29`, chưa phải bốn lần. Pipeline cần thời gian lấp đầy trước khi đạt nhịp ổn định.

Hai cách tổ chức đều có thể đạt tối đa **một lệnh mỗi clock** trong mô hình đơn giản. Nhưng clock của single-cycle dài 4 ns, còn clock của pipeline dài 1 ns. Vì vậy cần phân biệt throughput tính theo clock, thường là IPC, với tốc độ hoàn tất theo thời gian: `lệnh/ns = IPC / clock period`.

## Mô hình dây chuyền năm giai đoạn

Một mô hình giảng dạy phổ biến chia lệnh thành:

| Giai đoạn | Công việc khái quát |
| --- | --- |
| IF | Lấy lệnh từ bộ nhớ lệnh/cache |
| ID | Giải mã lệnh và đọc thanh ghi |
| EX | Tính toán hoặc tính địa chỉ |
| MEM | Truy cập bộ nhớ dữ liệu nếu cần |
| WB | Ghi kết quả về thanh ghi |

Đây là sơ đồ đơn giản, không phải sơ đồ của mọi CPU. CPU thật có thể có nhiều giai đoạn hơn, nhiều đơn vị thực thi, cache nhiều tầng và các hàng đợi nội bộ.

Mô hình năm stage này là một cách phân rã phổ biến khác với mô hình bốn giai đoạn số học vừa nêu: nó dành riêng `MEM` cho truy cập dữ liệu, điều hữu ích khi mô tả lệnh load/store. Hai sơ đồ không mâu thuẫn; số stage phụ thuộc cách phân chia công việc và vi kiến trúc đang xét.

Với lệnh độc lập, sau khi dây chuyền được lấp đầy, mô hình lý tưởng **single-issue** có thể hoàn tất gần một lệnh mỗi chu kỳ. CPU superscalar có thể phát hành nhiều lệnh mỗi chu kỳ; giai đoạn chậm nhất và số đơn vị thực thi cùng đặt giới hạn. Phụ thuộc và chờ đợi tạo khoảng trống. Pipeline không biến một phép cộng thành năm phép cộng cùng chạy trên cùng dữ liệu.

## Khởi động dây chuyền và throughput thực tế

Trong mô hình lý tưởng single-issue có `k` giai đoạn, mỗi giai đoạn mất `T/k`, lệnh đầu tiên cần khoảng `T` để đi hết pipeline. Sau khi lấp đầy, pipeline có thể hoàn tất một lệnh mỗi `T/k`. Vì thế lợi ích lớn nhất xuất hiện ở luồng dài; chương trình ngắn phải trả chi phí lấp đầy và xả pipeline. Nếu 4 giai đoạn mỗi 1 ns chạy 4 lệnh, lệnh đầu ra sau 4 ns và sau đó mỗi ns có thêm một lệnh. Với chỉ vài lệnh, không thể lấy throughput ổn định để suy ra speedup toàn chương trình.

Đo throughput theo instructions per cycle (IPC), rồi đổi sang tốc độ lệnh mỗi giây bằng `IPC / clock period`. IPC trung bình thấp hơn giới hạn lý thuyết của thiết kế khi pipeline còn đang lấp đầy hoặc có bubble. Khi một stage stall giữ lệnh hiện tại, các lệnh đã ở những stage xử lý sau nó vẫn có thể tiến; các lệnh trẻ hơn không vượt qua được nên phải chờ. Stage kế tiếp nhận một chỗ trống gọi là **bubble**, rồi chỗ trống đó dịch dần về write-back. Bubble không hoàn tất công việc hữu ích; khi nó tới write-back, chu kỳ ấy không có lệnh nào hoàn tất. Latency của một lệnh là số chu kỳ nó ở trong pipeline: tối thiểu thường gần độ sâu pipeline, nhưng tăng thêm nếu bị stall.

Độ sâu lớn chỉ giúp nếu các stage được cân bằng và clock thật sự ngắn hơn. Clock bị giới hạn bởi stage chậm nhất; stage nhanh hơn phải chờ, pipeline sâu hơn cũng tốn logic điều khiển/buffering và mất lâu hơn để lấp lại sau khi flush. Do đó mức speedup lý tưởng bằng số stage là trần của mô hình, không phải dự báo hiệu năng thực tế.

Pipeline cũng tiêu tốn transistor cho thanh ghi giữa các stage, mạch điều khiển, logic ghi nhận trạng thái và buffer; phần chi phí này tăng theo độ sâu và chiếm diện tích khuôn chip. Vì thế thiết kế không thể cứ chia thêm stage để tăng tần số mà bỏ qua chi phí và độ lệch giữa các stage. Trong mô hình sách, hai điều kiện giữ throughput cao là hạn chế stall và tránh flush/refill không cần thiết. Cache có thể giảm một số stall do chờ RAM, nhưng không xóa phụ thuộc dữ liệu hay mọi nguyên nhân phải dừng.

### Đếm chu kỳ của một chương trình ngắn

Giữ mô hình năm stage ở trên, giả sử mỗi stage mất 1 ns, các lệnh độc lập, bộ nhớ luôn đáp ứng và không có chi phí thanh ghi pipeline. Ta có sáu lệnh I1 đến I6:

```text
Chu kỳ   1   2   3   4   5   6   7   8   9  10
I1      IF  ID  EX MEM  WB
I2          IF  ID  EX MEM  WB
I3              IF  ID  EX MEM  WB
I4                  IF  ID  EX MEM  WB
I5                      IF  ID  EX MEM  WB
I6                          IF  ID  EX MEM  WB
```

I1 hoàn tất ở cuối chu kỳ 5; I6 ở cuối chu kỳ 10. Có sáu kết quả trong 10 ns, nên IPC trung bình là `6/10=0,6`, dù dây chuyền có thể hoàn tất một lệnh mỗi chu kỳ khi đã đầy. Nếu xử lý từng lệnh trọn vẹn rồi mới sang lệnh kế tiếp, sáu lệnh cần `6×5=30 ns`. Speedup của chương trình này là `30/10=3`, chưa phải 5.

Với `n` lệnh, `k` stage bằng nhau và không có stall, số chu kỳ là `n+k-1`: lệnh đầu cần k chu kỳ, mỗi lệnh tiếp theo thêm một. Thêm hai chu kỳ stall không chồng lấp làm ví dụ tăng từ 10 lên 12 ns; thời gian tăng 20%, IPC còn `6/12=0,5`. Phải so với toàn bộ lịch ban đầu, gồm cả lấp đầy pipeline, khi tính phần trăm chậm đi.

Hình 3-11 trong sách so sánh một cửa sổ 10 chu kỳ: pipeline bốn stage hoàn tất 7 lệnh khi không stall (`0,7` lệnh/chu kỳ), nhưng chỉ hoàn tất 5 khi có stall hai chu kỳ (`0,5`). Mức throughput trong cửa sổ đó giảm `(0,7−0,5)/0,7 ≈ 28,6%`. Đây không đồng nghĩa thời gian chạy của cùng chương trình tăng 28,6%. Với 7 lệnh, lịch lý tưởng cần `7+4−1=10` chu kỳ; nếu stall thêm đúng hai chu kỳ thì cần 12, tức tăng 20%. Tỷ lệ trong cửa sổ hữu hạn còn tính cả lúc pipeline khởi động, nên không thể đổi thẳng thành thời gian hoàn thành một lượng công việc cố định. Sách gọi mức giảm throughput 28,6% là mức tăng runtime; hai đại lượng đó không cùng phần trăm.

Hình 3-12 kéo dài ví dụ thành stall 10 chu kỳ ở fetch. Các lệnh cũ hơn vẫn đi xuống pipeline; khi các bubble lần lượt tới write-back, những chu kỳ đó không hoàn tất lệnh nào. Sau khi bubble cuối rời pipeline, throughput tức thời trở lại mức một lệnh mỗi chu kỳ. Throughput trung bình của cả cửa sổ giảm lúc bubble đi qua rồi dần tiến lại gần mức tối đa nếu pipeline tiếp tục đầy.

Ta có thể tự tính ảnh hưởng của cùng 10 bubble trong hai cửa sổ, với mô hình bốn stage, không có stall nào khác và mọi bubble đều nằm trọn trong cửa sổ đo:

| Cửa sổ đo | Lệnh hoàn tất nếu không stall | Lệnh hoàn tất sau 10 bubble | Throughput trung bình: không stall / có stall |
| ---: | ---: | ---: | ---: |
| 100 chu kỳ | `100−3=97` | `97−10=87` | `0,97 / 0,87` lệnh/chu kỳ |
| 1.000 chu kỳ | `1.000−3=997` | `997−10=987` | `0,997 / 0,987` lệnh/chu kỳ |

Ba chu kỳ đầu dùng để lấp pipeline bốn stage, vì vậy cửa sổ 100 chu kỳ không thể có 100 kết quả ngay cả khi không stall. Cùng 10 bubble làm mất 10 kết quả trong cả hai phép đo, nhưng ảnh hưởng lên **tỷ lệ trung bình** nhỏ hơn khi cửa sổ dài hơn. Nếu cửa sổ kết thúc trước khi bubble đi hết hoặc bắt đầu sau lúc stall, phép đếm sẽ khác; vị trí stall và ranh giới đo phải được nêu rõ.

Đổi điều kiện một lần nữa: năm phần việc có độ trễ `1,2,1,1,1 ns`; giả sử mỗi stage còn cần 0,2 ns cho ranh giới pipeline. Chu kỳ phải đủ cho stage chậm nhất, tức ít nhất `2+0,2=2,2 ns`. Giữ mô hình không stall, sáu lệnh cần `10×2,2=22 ns`; lệnh đầu mất `5×2,2=11 ns`. Nếu mô hình không pipeline hoàn tất một lệnh trong tổng 6 ns và bỏ qua overhead riêng của nó, sáu lệnh cần 36 ns. Pipeline vẫn tăng throughput, nhưng latency của lệnh đầu cao hơn và speedup chỉ khoảng `36/22=1,64`. Các số được chọn để lộ đánh đổi, không đại diện cho một chip thật.

## CPU hiện đại: mô hình pipeline và hành vi của phép toán

Sơ đồ năm stage hữu ích để theo dõi phụ thuộc, nhưng một core hiệu năng cao ngày nay thường có front end rộng hơn, nhiều đơn vị thực thi và các hàng đợi nội bộ. Nó có thể theo dõi các lệnh độc lập, cho một số lệnh thực thi ngoài thứ tự, rồi hoàn tất trạng thái kiến trúc theo thứ tự để giữ đúng kết quả của chương trình. Cách tổ chức cụ thể tùy CPU; sơ đồ giảng dạy không phải bản vẽ bên trong chip.

Latency và throughput vẫn là hai giới hạn khác nhau. Giả sử một đơn vị trả kết quả sau bốn chu kỳ kể từ khi bắt đầu một phép toán, nhưng có thể nhận một phép độc lập mới mỗi chu kỳ. Luồng phép độc lập có thể giữ đơn vị bận và nhận kết quả đều sau khi pipeline đầy. Chuỗi mà mỗi phép toán cần kết quả của phép trước thì không làm được vậy: mỗi phép phụ thuộc phải đợi kết quả trước. Latency dài vì thế không tự động đồng nghĩa throughput thấp; throughput cao cũng không xóa được phụ thuộc.

Khi cần câu trả lời đúng cho một CPU cụ thể, tra bảng hiện hành của nhà sản xuất theo đúng model và lệnh, sau đó đo workload thật. Latency và throughput có thể khác theo phép toán, dạng toán hạng, execution port, loại core và trạng thái bộ nhớ. Một con số trung bình cho cả họ sản phẩm không đủ để dự đoán chuỗi phụ thuộc.

## Hazard là gì?

Hazard là tình huống ngăn pipeline tiến theo lịch lý tưởng. Có ba nhóm thường gặp:

1. **Structural hazard:** hai thao tác cần cùng tài nguyên phần cứng trong cùng thời điểm.
2. **Data hazard:** một lệnh cần kết quả mà lệnh trước chưa tạo xong.
3. **Control hazard:** CPU chưa biết đường đi tiếp theo vì nhánh phụ thuộc vào điều kiện.

Thiết kế CPU có thể thêm tài nguyên, chuyển tiếp kết quả, trì hoãn lệnh hoặc dự đoán đường đi. Các biện pháp này giảm một số lần chờ nhưng làm phần cứng phức tạp hơn.

## Data hazard và forwarding

```text
add r3, r1, r2
sub r4, r3, r5
```

Lệnh thứ hai cần `r3`, là kết quả lệnh đầu. Nếu pipeline chỉ đọc thanh ghi trước khi lệnh `add` ghi kết quả về, `sub` phải chờ. CPU có thể **forward** kết quả trực tiếp từ giai đoạn đang giữ nó tới đầu vào phép tính kế tiếp mà chưa cần đợi ghi rồi đọc lại từ register file.

Forwarding không giải quyết mọi phụ thuộc. Một lệnh load có thể chưa nhận dữ liệu từ cache khi lệnh sau cần dùng ngay:

```text
load r3, [r1]
add  r4, r3, r5
```

Đây là load-use dependency. CPU có thể chèn một bubble, tức chu kỳ không đưa lệnh hữu ích tương ứng vào giai đoạn đó, rồi tiếp tục khi dữ liệu sẵn sàng. Số chu kỳ chờ phụ thuộc CPU và tình trạng bộ nhớ.

Trong CPU ngoài thứ tự, lệnh độc lập sau đó có thể được thực thi trong lúc một load chờ. Tuy vậy, nếu nhiều lệnh cùng phụ thuộc dữ liệu chưa về, việc đổi thứ tự không thể tạo ra dữ liệu còn thiếu.

## Control hazard và dự đoán nhánh

```text
if (x == 0) {
    do_a();
} else {
    do_b();
}
```

CPU cần biết nhánh nào được chọn để nạp đúng lệnh tiếp theo. Nó có thể đợi điều kiện hoàn tất, hoặc dự đoán. Nếu dự đoán đúng, pipeline tránh được một phần thời gian chờ. Nếu sai, những lệnh trên đường dự đoán có thể bị loại bỏ trước khi tạo kết quả kiến trúc có thể nhìn thấy; CPU quay lại đường đúng.

Nhánh không có nghĩa mọi chương trình chứa `if` đều chậm. Bộ dự đoán có thể học được nhánh ổn định. Chi phí phụ thuộc mức khó dự đoán và độ sâu pipeline. Đổi code để loại nhánh chỉ có ích nếu phép đo cho thấy nó là nút thắt và phiên bản mới vẫn dễ hiểu.

## Structural hazard

Trong mô hình một cổng bộ nhớ dùng chung, lấy lệnh và đọc dữ liệu có thể tranh cùng tài nguyên. CPU có thể tạm dừng một thao tác hoặc dùng đường dẫn/cache tách biệt để giảm xung đột. Cách giải quyết phụ thuộc thiết kế vi kiến trúc; đây là một lý do không nên lấy sơ đồ pipeline trong sách nhập môn làm bản sao chính xác của một chip cụ thể.

## Vì sao pipeline sâu hơn không phải luôn tốt hơn?

Chia công việc thành nhiều giai đoạn ngắn có thể cho phép tần số cao hơn, nhưng tăng chi phí khi nhánh dự đoán sai và làm dữ liệu phải đi qua nhiều ranh giới hơn. Tần số xung cao hơn không tự bảo đảm hoàn thành nhiều công việc hơn mỗi giây. Hiệu năng phụ thuộc cả số chu kỳ mỗi lệnh, mức song song, cache, công suất và workload.

Ta có thể so sánh pipeline bốn và tám stage trong cùng một mô hình single-issue. Mỗi lệnh có tổng cộng 4 ns công việc hữu ích. Ở mô hình đơn giản này, chu kỳ clock bằng thời gian stage chậm nhất cộng overhead của ranh giới pipeline:

| Mô hình | Công việc mỗi stage | Overhead mỗi ranh giới | Clock | Latency tối thiểu | Throughput tối đa sau khi đầy |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 stage cân bằng | 1 ns | 0 ns | 1 ns | 4 ns | 1 lệnh/ns |
| 8 stage lý tưởng | 0,5 ns | 0 ns | 0,5 ns | 4 ns | 2 lệnh/ns |
| 8 stage có overhead | 0,5 ns | 0,5 ns | 1 ns | 8 ns | 1 lệnh/ns |

Ở hàng cuối, overhead làm chu kỳ của pipeline tám stage tăng từ 0,5 lên 1 ns. Nó không còn lợi thế throughput so với bốn stage, nhưng cần gấp đôi thời gian để hoàn tất lệnh đầu và lấp đầy lại. Sau một lần flush, một đoạn công việc ngắn có thể kết thúc trước khi pipeline sâu kịp đạt steady state. Độ sâu chỉ có ích khi clock và workload thực sự tận dụng được các stage ngắn hơn; đây là mô hình minh họa, không phải số đo của CPU cụ thể.

Khi đổi đơn vị, tính trực tiếp để tránh phóng đại thời gian chờ. Ở 3 GHz có ba chu kỳ mỗi ns, nên một truy cập mất 100 ns tương ứng khoảng **300 chu kỳ**, không phải vài nghìn. Đó vẫn là khoảng cách lớn so với một phép tính ngắn; nhưng CPU có thể che một phần bằng công việc độc lập. Số chu kỳ của độ trễ chưa đồng nghĩa tất cả chúng đều trở thành stall của toàn chương trình.

## Tóm tắt

- Pipeline chồng lấp các giai đoạn của nhiều lệnh để tăng throughput.
- Hazard xuất hiện do tranh chấp tài nguyên, phụ thuộc dữ liệu hoặc nhánh.
- Forwarding và thực thi ngoài thứ tự có thể giảm thời gian chờ, nhưng không xóa phụ thuộc thật.
- Dự đoán nhánh giúp CPU làm trước; đoán sai thì phần việc đầu cơ bị bỏ.
- Pipeline là chi tiết vi kiến trúc; cùng ISA vẫn có thể có pipeline khác nhau.

## Tự kiểm tra

**Pipeline năm giai đoạn có nghĩa một lệnh luôn hoàn tất trong năm chu kỳ?** Không. Các giai đoạn có thể chồng lấp, và latency thực còn phụ thuộc thiết kế cũng như hazard.

**Forwarding có loại bỏ mọi data hazard không?** Không. Ví dụ load-use vẫn có thể phải chờ dữ liệu.

**CPU đoán nhánh sai có trả lại mọi tác dụng phụ đã xảy ra không?** CPU loại bỏ trạng thái đầu cơ theo cơ chế kiến trúc của nó; các tác dụng phụ bên ngoài như truy cập thiết bị không được xem như phép tính thuần để tùy ý đảo ngược.

**Với mô hình lý tưởng năm stage, 100 lệnh độc lập và hai chu kỳ stall không chồng lấp, mất bao nhiêu chu kỳ?** `100+5-1+2=106`. Lấy `100/106` được IPC trung bình khoảng 0,943; không lấy 1 rồi bỏ qua chi phí khởi động. Nếu một cache miss được thực thi chồng với lệnh khác, chỉ cộng phần chờ thực sự kéo dài lịch trong mô hình, không cộng toàn bộ latency của miss một cách máy móc.

**Sau một lần flush, hai pipeline chạy trong cửa sổ 12 ns và không stall: 4 stage với clock 1 ns và 8 stage với clock 1 ns hoàn tất bao nhiêu lệnh?** Pipeline bốn stage hoàn tất ở cuối các chu kỳ 4 đến 12, tức 9 lệnh. Pipeline tám stage chỉ bắt đầu hoàn tất ở cuối chu kỳ 8, nên hoàn tất 5 lệnh. Nếu pipeline tám stage chạy được ở 0,5 ns, kết quả đổi: latency đầu tiên còn 4 ns và throughput tối đa thành 2 lệnh/ns. Vì vậy phải xét cả clock, thời gian refill và độ dài đoạn chạy sau flush.

**Một đơn vị thực thi trả kết quả sau bốn chu kỳ nhưng có thể nhận một phép độc lập mỗi chu kỳ. Phép độc lập thứ hai có phải đợi bốn chu kỳ mới bắt đầu?** Không. Nó có thể bắt đầu ở chu kỳ kế tiếp; kết quả của phép đầu vẫn cần bốn chu kỳ mới sẵn sàng. Phép phụ thuộc phải chờ kết quả đó.

**Xung nhịp cao có bảo đảm hoàn tất nhiều công việc hơn mỗi giây không?** Không. CPU còn phải hoàn tất công việc hữu ích mỗi chu kỳ; phụ thuộc, cache miss, phục hồi nhánh, giới hạn điện năng và workload đều ảnh hưởng.

**Theo mô hình bốn giai đoạn của sách, tám lệnh độc lập mất bao lâu trên single-cycle và trên pipeline, nếu mỗi giai đoạn là 1 ns?** Single-cycle cần `8×4=32 ns`. Pipeline cần `4+8−1=11 ns`: lệnh đầu hoàn tất ở 4 ns, sau đó mỗi ns có thêm một lệnh. Speedup là `32/11 ≈ 2,91`; nó tiến gần bốn lần khi số lệnh tăng, vì chi phí lấp đầy ngày càng nhỏ so với tổng thời gian.

**Trong mô hình bốn stage, cùng 10 bubble nằm trọn trong cửa sổ đo. Throughput trung bình khác nhau thế nào giữa 100 và 1.000 chu kỳ?** Không stall, hai cửa sổ lần lượt hoàn tất 97 và 997 lệnh vì mất ba chu kỳ lấp pipeline. Có 10 bubble thì còn 87 và 987 lệnh, nên throughput là `0,87` và `0,987` lệnh/chu kỳ. Số lệnh mất vẫn là 10; tỷ lệ giảm nhỏ hơn ở cửa sổ dài vì cùng stall được chia cho nhiều chu kỳ hơn.

## Đọc tiếp

Xem [CPU thực thi chương trình](/vi/notes/operating-system/cpu-execution/) để ôn mô hình fetch/decode/execute, rồi đọc phần [cache và hệ thống bộ nhớ](/vi/notes/operating-system/cache-memory-hierarchy/).

Nguồn sách: *Inside the Machine*, chương 3, trang in 35–60 (PDF 57–82), cho mô hình single-cycle và pipeline bốn giai đoạn; chương 6, “Latency and Throughput Revisited” (trang in 117–118; PDF 139–140), cho phân biệt latency/throughput; chương 7, trang in 137–159 (PDF 159–181), cho các đánh đổi tổng quát về pipeline và dự đoán. Các case study và bảng chu kỳ theo model chip không thuộc bài học hiện tại. Khi phân tích một implementation cụ thể, xem tài liệu hiện hành của [Intel](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html), [hướng dẫn tối ưu AMD Zen 5](https://docs.amd.com/v/u/en-US/58455_1.00) và [cập nhật kiến trúc Arm A-profile](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026). Hãy dùng đúng dữ liệu latency/throughput của core cần đo, không chuyển con số giữa các CPU.
