---
title: "CPU thực thi chương trình: từ PC đến kết quả"
category: "Operating System"
tags: ["cpu", "instruction cycle", "computer architecture"]
description: "Theo dấu một chuỗi lệnh qua program counter, thanh ghi, bộ nhớ và luồng điều khiển."
updated: 2026-10-29
translationKey: "operating-system/cpu-execution"
---

Ta thường nói “CPU chạy chương trình”, nhưng câu đó gói gọn một chuỗi sự kiện. CPU phải tìm lệnh tiếp theo, hiểu lệnh yêu cầu gì, lấy dữ liệu cần thiết, thực hiện phép toán rồi xác định bước kế tiếp. Mô hình này giúp đọc sơ đồ kiến trúc và hiểu vì sao truy cập bộ nhớ có thể ảnh hưởng mạnh đến thời gian chạy.

## Chu kỳ lệnh ở mức khái niệm

Sáu bước trên giúp tách câu hỏi “lệnh cần làm gì?” thành các phần dễ theo dõi. Chúng không phải sáu giai đoạn cố định mà mọi bộ xử lý phải triển khai y hệt. Trên nhiều CPU x86-64 hiện đại, front end lấy và giải mã lệnh thành các thao tác nội bộ; bộ xử lý có thể đổi tên thanh ghi, đưa các thao tác độc lập chạy song song rồi retire kết quả theo quy tắc kiến trúc. Số stage, tên gọi và cách ghép việc phụ thuộc vi kiến trúc.

Điều người viết chương trình dựa vào là hợp đồng ISA: trạng thái kiến trúc sau khi lệnh được xử lý phải đúng. Những hàng đợi, buffer và bước dự đoán giúp đạt kết quả đó là chi tiết triển khai, không phải một chuỗi tuần tự mà mã nguồn có thể nhìn thấy.

## Theo một lệnh qua PC và IR

Trên x86-64, `RIP` là instruction pointer kiến trúc; sau mỗi lệnh, nó xác định vị trí tiếp theo của luồng lệnh. Lệnh x86 có độ dài biến đổi, từ 1 đến 15 byte, nên địa chỉ lệnh kế tiếp không được tính bằng cách luôn cộng cùng một số. Khi đi tuần tự, nó là địa chỉ ngay sau các byte của lệnh hiện tại; lệnh nhánh có thể chọn một đích khác. Front end thường lấy trước và giải mã nhiều byte/lệnh, nên CPU không nhất thiết có một thanh ghi IR đơn lẻ mà phần mềm đọc được.

## Nhánh đổi địa chỉ fetch kế tiếp

Một lệnh so sánh có thể cập nhật cờ trạng thái; lệnh nhánh đọc điều kiện đó để chọn luồng điều khiển. Cú pháp AT&T x86-64 dưới đây so sánh `RDI` với 12 rồi nhảy nếu bằng nhau:

```asm
cmpq $12, %rdi
je .Lequal
addq $15, %rdi
.Lequal:
```

Nếu ban đầu `RDI=12`, phép so sánh tạo kết quả zero và đặt cờ ZF; `je` lấy nhánh tới `.Lequal`, bỏ qua phép cộng. Nếu `RDI=10`, nhánh không được lấy và lệnh cộng làm giá trị thành 25. Khi nhánh được lấy, địa chỉ lệnh tiếp theo theo kiến trúc chuyển tới label; assembler gắn label với đích, còn mã máy x86 mã hóa nhánh có điều kiện bằng độ lệch tương đối từ lệnh kế tiếp. CPU có thể dự đoán hướng nhánh trước khi biết kết quả, nhưng phải đưa trạng thái quan sát được về đúng luồng sau khi điều kiện được xác định.

## Nhịp clock và giới hạn của ví dụ

Clock đồng bộ một phần hoạt động của mạch, nhưng không có quy tắc “một lệnh máy bằng một chu kỳ”. Một lệnh có thể có độ trễ nhiều chu kỳ; pipeline có thể chồng lấp nhiều lệnh và một CPU superscalar có thể hoàn tất hơn một lệnh trong một chu kỳ khi điều kiện phù hợp. Độ trễ của một thao tác cũng khác throughput của chuỗi thao tác độc lập. Cache miss, phụ thuộc dữ liệu, nhánh và giới hạn điện/nhiệt đều ảnh hưởng tốc độ; tăng tần số không tự làm chương trình nhanh hơn theo cùng tỷ lệ.

## Một ví dụ từng bước

Lệnh x86-64 sau cộng giá trị 64 bit tại địa chỉ trong `RDI` vào `RAX`:

```asm
addq (%rdi), %rax
```

Giả sử `RDI=0x1000`, ô nhớ 64 bit ở địa chỉ đó chứa 7 và `RAX=10`. Lệnh đọc 7, cộng với 10 rồi ghi 17 vào `RAX`; vùng nhớ vẫn chứa 7. ISA cho phép toán hạng lấy từ bộ nhớ, còn một vi kiến trúc cụ thể có thể tách việc tính địa chỉ, load và cộng thành nhiều thao tác nội bộ. Nếu địa chỉ chưa có trong cache, việc đọc vẫn đúng nhưng có thể phải chờ tầng nhớ thấp hơn.

## Khi dữ liệu chưa ở thanh ghi

Khi lệnh đọc một địa chỉ bộ nhớ, CPU phải tìm dữ liệu trong hệ thống cache và xác định địa chỉ ảo đó ánh xạ tới đâu. Hai việc này có thể diễn ra song song hoặc một phần chồng lấp; thứ tự cụ thể phụ thuộc vi kiến trúc. Nếu dữ liệu không có ở L1, nó vẫn có thể có trong L2 hoặc cache dùng chung. Chỉ khi các tầng cache phù hợp đều không có dòng dữ liệu đó, CPU mới cần lấy dữ liệu từ RAM. Một lần miss ở cache gần lõi vì thế chưa chắc đã phải đi tới RAM.

Địa chỉ cũng có một đường xử lý riêng. TLB giữ các bản dịch địa chỉ ảo sang địa chỉ vật lý vừa dùng gần đây. Trên x86-64, TLB miss thường khiến phần cứng đi qua các page table; nếu ánh xạ hợp lệ và quyền truy cập cho phép, CPU nạp bản dịch rồi tiếp tục lệnh. **Page fault** là ngoại lệ trong quá trình dịch hoặc kiểm tra truy cập; các nguyên nhân thường gặp là trang chưa được ánh xạ hoặc quyền truy cập bị vi phạm. x86-64 còn định nghĩa một số nguyên nhân kiến trúc khác. Kernel có thể nạp trang theo nhu cầu, xử lý copy-on-write hoặc từ chối truy cập. Vì vậy, cache miss, TLB miss và page fault là ba sự kiện khác nhau: một sự kiện tìm dữ liệu, một sự kiện tìm bản dịch, và một ngoại lệ về ánh xạ hoặc quyền của trang. Xem tiếp [cách TLB dịch địa chỉ](/vi/notes/operating-system/tlb-address-translation/) và [các loại page fault, gồm copy-on-write](/vi/notes/operating-system/page-fault-types-and-copy-on-write/).

### Theo dấu một load: TLB miss nhưng không có page fault

Giả sử trang ảo `0x40001000–0x40001FFF` đã được ánh xạ vào frame vật lý bắt đầu tại `0xABC000`, TLB chưa giữ bản dịch này, dòng dữ liệu cần đọc không có ở L1 nhưng có ở L2. Lệnh đọc địa chỉ `0x40001234` đi qua các bước sau:

1. **TLB miss:** CPU chưa có sẵn bản dịch cho VPN `0x40001`, nên phần cứng duyệt page table.
2. **Tìm thấy ánh xạ hợp lệ:** PTE cho biết trang đang resident và cho phép đọc. Offset `0x234` được giữ nguyên, nên địa chỉ vật lý là `0xABC234`; CPU có thể lưu bản dịch vào TLB.
3. **L1 miss, L2 hit:** Cache gần lõi không có dòng chứa địa chỉ đó, nhưng L2 có. Dữ liệu được đưa lên cho lệnh và load tiếp tục.

Kết quả là một TLB miss và một cache miss ở L1, nhưng không có page fault và không cần đọc từ thiết bị lưu trữ. Nếu PTE thay vào đó đánh dấu trang chưa present, page-table walk gây page fault. Kernel có thể cấp trang mới hoặc nạp nội dung từ backing store, cập nhật ánh xạ rồi cho lệnh thử lại; nếu địa chỉ hay quyền truy cập không hợp lệ, kernel có thể từ chối yêu cầu. Một thay đổi nhỏ trong trạng thái ánh xạ làm đường đi từ cache lookup bình thường thành ngoại lệ cần OS xử lý.

Điều này giải thích vì sao hai đoạn code có cùng số phép cộng vẫn có thời gian khác nhau. Một đoạn liên tục đọc dữ liệu gần nhau có thể tận dụng cache; đoạn kia truy cập ngẫu nhiên trên vùng lớn có thể thường xuyên chờ bộ nhớ. Số lệnh là một phần của hiệu năng, không phải toàn bộ câu chuyện.

## Lệnh nhảy làm thay đổi đường đi

Lệnh tuần tự giúp CPU đoán vị trí kế tiếp dễ dàng: thường là lệnh sau lệnh hiện tại. Lệnh nhảy có điều kiện khiến đường đi phụ thuộc dữ liệu. CPU hiện đại thường dự đoán nhánh để bắt đầu làm việc sớm; nếu dự đoán sai, một phần công việc đầu cơ có thể bị loại bỏ và CPU phải khôi phục trạng thái phù hợp.

Không nên rút gọn điều này thành “mọi if đều chậm”. Hiệu quả còn phụ thuộc khả năng dự đoán, dữ liệu, trình biên dịch và phần cứng. Tối ưu nhánh chỉ nên dựa vào phép đo trên workload thực.

## Từ mô hình tuần tự đến pipeline

Nếu mỗi lệnh phải hoàn tất đủ sáu bước rồi CPU mới bắt đầu lệnh kế, nhiều phần cứng sẽ nhàn rỗi. Pipeline chia công việc thành giai đoạn để các lệnh khác nhau cùng hiện diện ở các giai đoạn khác nhau. Ví dụ, khi lệnh A đang thực thi, lệnh B có thể được giải mã và lệnh C đang được lấy.

Pipeline tăng khả năng hoàn thành nhiều lệnh theo thời gian, nhưng không làm độ trễ của mọi lệnh biến mất. Phụ thuộc dữ liệu, nhánh, cache miss và tranh chấp tài nguyên có thể khiến pipeline phải chờ. Bài sau sẽ đi sâu vào pipeline và các hazard.

## CPU không nhất thiết chạy đúng thứ tự nội bộ

Một CPU ngoài thứ tự có thể bắt đầu lệnh sau trước khi lệnh trước hoàn tất, nếu chúng độc lập và có tài nguyên sẵn. Ví dụ phép cộng hai số có thể hoàn thành trong lúc một phép load đang chờ RAM. CPU vẫn phải làm cho chương trình quan sát được hành vi kiến trúc đúng, thường bằng cách hoàn tất/commit kết quả theo các quy tắc được thiết kế.

Vì vậy, “thứ tự code” và “thứ tự mạch xử lý” không luôn giống nhau. Lập trình đa luồng còn cần mô hình bộ nhớ và đồng bộ để xác định khi nào thay đổi của một lõi được lõi khác nhìn thấy. Đây là lý do chương concurrency không thể chỉ dựa vào việc nhìn thứ tự dòng lệnh.

## Tóm tắt

- PC xác định luồng điều khiển; lệnh đọc và ghi trạng thái kiến trúc.
- Fetch/decode/execute là mô hình hữu ích, không phải lịch hoạt động chính xác của CPU hiện đại.
- Cache và bộ nhớ ảnh hưởng thời gian chờ dữ liệu.
- Pipeline chồng lấp công việc; hazard có thể làm nó phải dừng.
- CPU có thể xử lý nội bộ ngoài thứ tự nhưng phải giữ hành vi kiến trúc đúng.

## Tự kiểm tra

**Mỗi lệnh luôn chạy tuần tự từ fetch đến write-back rồi mới bắt đầu lệnh sau?** Không. Đó là mô hình cơ bản; CPU hiện đại thường chồng lấp và tối ưu thứ tự nội bộ.

**Cùng số phép toán có nghĩa là cùng tốc độ?** Không. Truy cập bộ nhớ, nhánh, cache, mức song song và nhiều yếu tố khác cũng ảnh hưởng.

**CPU thực thi ngoài thứ tự có làm chương trình nhìn thấy kết quả sai thứ tự không?** Thiết kế CPU phải bảo toàn hành vi kiến trúc; nhưng chia sẻ bộ nhớ giữa các luồng vẫn cần quy tắc đồng bộ phù hợp.

**Với `cmpq $12, %rdi` theo sau bởi `je .Lequal`, điều gì xảy ra khi `RDI=12`?** So sánh đặt cờ ZF và nhánh được lấy, nên lệnh cộng bị bỏ qua và luồng tiếp tục tại label.

**L1 miss có đồng nghĩa CPU phải đọc RAM không?** Không. Dữ liệu có thể được tìm thấy trong L2 hoặc cache dùng chung.

**TLB miss có luôn gây page fault không?** Không. Trên x86-64, phần cứng có thể đi qua page table và tiếp tục nếu ánh xạ hợp lệ; page fault chỉ xuất hiện khi quá trình dịch phát hiện vấn đề về ánh xạ hoặc quyền truy cập.

## Đọc tiếp

Tiếp theo: [Pipeline và hazard trong CPU](/vi/notes/operating-system/cpu-pipeline/).

## Nguồn

- *Inside the Machine*, chương 2, các mục về instruction register, program counter, vòng fetch-execute, clock và branch instructions, cung cấp mô hình nền để theo dõi luồng lệnh.
- [Intel 64 and IA-32 Architectures Software Developer Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) định nghĩa `RIP`, độ dài lệnh x86, cờ trạng thái và lệnh nhánh; Volume 3A §§5.10.2 và 5.7 mô tả TLB cùng các nguyên nhân của page fault. [Optimization Reference Manual](https://www.intel.com/content/dam/doc/manual/64-ia-32-architectures-optimization-manual.pdf) mô tả cách các vi kiến trúc Intel cụ thể xử lý lệnh và pipeline.
