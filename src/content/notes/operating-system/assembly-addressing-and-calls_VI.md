---
title: "Assembly, addressing mode và lời gọi hàm"
category: "Operating System"
tags: ["computer architecture", "assembly", "abi", "stack"]
description: "Đọc lệnh assembly, phân biệt addressing mode và theo dõi register/stack qua một lời gọi hàm."
updated: 2026-10-29
translationKey: "operating-system/assembly-addressing-and-calls"
---

Assembly là cách viết dễ đọc hơn của lệnh máy, nhưng vẫn gắn với một ISA cụ thể. `mov`, `add`, `load` hay `branch` không có cùng cú pháp và semantics trên mọi kiến trúc. Compiler thường sinh assembly trước hoặc qua intermediate representation rồi mới mã hóa thành bytes.

## Addressing mode

Addressing mode nói operand nằm ở đâu và CPU tìm nó bằng cách nào. Một con số viết trong lệnh có thể là **immediate value** để tính toán hoặc là **địa chỉ** để truy cập memory; chính loại operand của lệnh quyết định cách hiểu:

| Dạng | Ví dụ giả mã | Ý nghĩa |
| --- | --- | --- |
| Immediate | `add rA, 2, rA` | Cộng hằng số 2; số 2 nằm trong encoding của lệnh |
| Địa chỉ trực tiếp | `load rA, [0x1000]` | Đọc dữ liệu tại địa chỉ 0x1000 |
| Register-indirect | `load rA, [rBase]` | Đọc địa chỉ đang được giữ trong rBase |
| Base + offset | `load rA, [rBase + 4]` | Tính địa chỉ từ base cộng độ lệch 4 byte rồi đọc |
| Pointer nằm trong memory | `load rPtr, [p]`; `load rValue, [rPtr]` | Đọc địa chỉ từ một ô memory, rồi dùng địa chỉ đó để đọc dữ liệu; đây là hai lần đọc trong ví dụ |

### Địa chỉ nằm trong lệnh hay trong register?

*Inside the Machine* đặt cạnh nhau hai cách đọc cùng một ô nhớ. Ở Program 1-1, `load #12, A` ghi thẳng địa chỉ 12 trong lệnh. Ở Program 1-2, nếu `D=12`, lệnh `load #D, A` lấy giá trị trong D làm địa chỉ. Với `M[12]=6`, cả hai cách đều đưa số 6 vào A; các lệnh cộng và lưu kết quả còn lại giống nhau, nên `M[14]` đều nhận 8. Dấu `#` trong DLW-1 cho biết toán hạng được dùng như địa chỉ; nó không biến D thành tên một ô nhớ.

Khác biệt lộ ra khi địa chỉ thay đổi: nếu `D=13`, Program 1-2 đọc `M[13]=2`; vì toán hạng còn lại vẫn là `M[13]=2`, kết quả mới là 4 và `M[14]` nhận 4. Lệnh ghi sẵn `#12` vẫn đọc `M[12]=6` và cho kết quả 8. Tương tự, có thể đặt `D=14` rồi dùng `store C, #D` để chọn ô đích lúc chạy. Cách lấy địa chỉ từ register hữu ích khi chương trình đi qua các phần tử của mảng hoặc xử lý cấu trúc dữ liệu có vị trí thay đổi. Program 1-3 tiến thêm một mức: địa chỉ `12` nằm trong `M[11]`, nên chương trình phải đọc ô 11 trước khi dùng giá trị ấy làm địa chỉ.

### Khi chính địa chỉ cũng nằm trong memory

Một địa chỉ vẫn chỉ là một giá trị số. Chương trình có thể lưu giá trị ấy trong một ô memory, đọc nó vào register, rồi dùng register đó để tìm dữ liệu. Theo ký hiệu DLW-1 trong sách, `load #11, D` lấy giá trị trong ô `#11` vào `D`; sau đó `load #D, A` dùng giá trị của `D` như địa chỉ cần đọc.

Giả sử memory ban đầu có `M[11]=12`, `M[12]=6`, `M[13]=2` và `M[14]=3`:

```text
load rPtr, [11]       # rPtr = 12: ô 11 chứa một địa chỉ
load rA,   [rPtr]     # rA = M[12] = 6: lần theo địa chỉ đó
load rB,   [13]       # rB = 2
add  rSum, rA, rB     # rSum = 8
store      [14], rSum # M[14] = 8
```

Lệnh đầu không lấy số `12` làm toán hạng để cộng; nó lấy `12` làm địa chỉ cho lần đọc kế tiếp. `rPtr` vì vậy chứa pointer, còn `rA` chứa dữ liệu được pointer trỏ tới. Nhiều ISA thể hiện thao tác này bằng hai lệnh load riêng; cú pháp DLW-1 là mô hình minh họa, không phải cú pháp chung của assembly.

Ví dụ dưới đây dùng cú pháp minh họa, không phải assembly của một ISA cụ thể. Giả sử mỗi số chiếm 4 byte và memory ban đầu có Mem32[0x1000]=6, Mem32[0x1004]=2, Mem32[0x1008]=3:

Trong mô hình này, một địa chỉ chỉ tới một byte. Vì mỗi giá trị Mem32 chiếm 4 byte liên tiếp, giá trị kế tiếp bắt đầu ở offset `+4`; offset là khoảng cách theo byte, không phải số thứ tự phần tử.

```text
rBase = 0x1000
load rA,   [rBase + 0]   # rA = 6
load rB,   [rBase + 4]   # rB = 2
add  rSum, rA, rB        # rSum = 8
store      [rBase + 8], rSum
```

Sau lệnh cuối, Mem32[0x1008]=8. Register rBase giữ **địa chỉ**; rA, rB và rSum giữ **dữ liệu**. Ở mức bit, địa chỉ vẫn là một giá trị số; lệnh load/store khiến CPU diễn giải nó như vị trí cần truy cập.

Khi chạy `load [rBase + 4]`, CPU phải tính địa chỉ hiệu dụng `rBase + 4` rồi mới đọc memory. Sách gọi phép cộng này là address calculation; nó là một phần của thao tác load/store, không phải một lần đọc dữ liệu phụ. Register như rBase có thể chứa số nguyên, dữ liệu hoặc địa chỉ, nên chúng được gọi là **general-purpose registers**. Giá trị bit không tự đánh dấu “đây là pointer”; lệnh sử dụng register quyết định cách diễn giải.

Nếu cùng một khối dữ liệu được đặt tại 0x5000, chương trình chỉ cần nhận rBase=0x5000; các offset 0, 4, 8 không đổi. Cách viết base-relative vì vậy tránh gắn mỗi lệnh với một địa chỉ tuyệt đối cố định. Với chương trình thật, loader có thể xử lý relocation hoặc compiler có thể sinh code position-independent; cách nào được dùng phụ thuộc executable format, ISA và ABI. Trên hệ thống bộ nhớ ảo hiện đại, base trong ví dụ thường là địa chỉ ảo của tiến trình, không phải địa chỉ DRAM trực tiếp.

Addressing mode ảnh hưởng số lệnh, khả năng biểu đạt và độ phức tạp giải mã. Nhiều dạng lệnh không tự làm chương trình nhanh hơn; vi kiến trúc quyết định cách decode/dispatch và đường thực thi.

## Label là tên để công cụ tìm địa chỉ nhánh

Thay vì viết một địa chỉ tuyệt đối dễ lỗi, assembly thường đặt label ở lệnh đích:

```text
sub    rA, rB, rC
jumpz  equal
add    rA, 15, rA
equal:
add    rA, rB, rB
```

Nếu kết quả phép trừ bằng 0, CPU chuyển PC tới `equal`; nếu không, nó chạy tiếp lệnh `add` ở dòng kế. `equal` là tên trong source, không phải chuỗi ký tự CPU tìm lúc chạy. Assembler có thể tính đích khi biết vị trí lệnh; nếu địa chỉ còn phụ thuộc section hoặc object khác, nó ghi symbol/relocation để linker xử lý, và loader có thể áp dụng dynamic relocation lúc nạp. Một số ISA mã hóa nhánh tương đối với PC thay vì lưu địa chỉ đầy đủ. Vì vậy, “label được đổi thành địa chỉ” đúng về kết quả cần đạt, nhưng công cụ và thời điểm giải quyết phụ thuộc định dạng chương trình.

Có thể đọc cùng ý tưởng bằng cú pháp AT&T của x86-64:

```asm
cmpq $0, %rax
je .Lequal
addq $15, %rax
.Lequal:
```

Giả sử `RAX=0`, `cmpq` đặt cờ ZF vì hai toán hạng bằng nhau và `je` nhảy tới `.Lequal`, bỏ qua phép cộng. Nếu `RAX=2`, nhánh không được lấy, nên lệnh cộng làm giá trị thành 17 rồi chương trình đi tới label. Trong x86-64, nhánh có điều kiện mang độ lệch tương đối tính từ lệnh kế tiếp; assembler gắn label với vị trí đích và tạo relocation khi cần. Label vẫn chỉ là tên trong source, không phải dữ liệu để CPU tìm kiếm. Cú pháp và hành vi lệnh thuộc ISA được mô tả trong [Intel 64 and IA-32 Architectures Software Developer Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html).

## Lời gọi hàm là hợp đồng ABI

Khi gọi hàm, caller và callee cần thống nhất nơi đặt argument/result, register nào phải giữ, register nào có thể bị ghi đè, cách căn stack và cách quay về. ABI định nghĩa quy ước này.

Một prologue/epilogue khái niệm có thể lưu register cần thiết, tạo stack frame, cấp local space rồi phục hồi trước return. Compiler tối ưu có thể bỏ frame pointer, giữ dữ liệu trong register hoặc inline hàm; không phải hàm nào cũng tạo frame theo sơ đồ giáo khoa.

## Stack frame và đệ quy

Mỗi lời gọi chưa hoàn tất cần đủ trạng thái để tiếp tục sau return. Đệ quy tạo nhiều activation record, thường trên stack của thread. Độ sâu lớn hoặc frame lớn có thể làm cạn stack; tail-call optimization có thể giảm frame trong điều kiện compiler/ABI cho phép, không được giả định mọi ngôn ngữ đều thực hiện.

Pointer tới local variable chỉ hợp lệ trong vòng đời phù hợp của nó. Ngôn ngữ/compile model quyết định có escape/heap allocation hay lỗi dangling pointer.

## Từ assembly tới process

Executable chứa code, data và metadata loader dùng để map section, resolve dynamic library và thiết lập entry point. Loader không nhất thiết nạp toàn bộ file ngay; paging demand có thể đưa page vào khi chạm.

## Tóm tắt

- Assembly là notation cho ISA, không độc lập kiến trúc.
- Addressing mode quy định toán hạng được lấy ở đâu.
- ABI điều phối register, argument, result và stack giữa hàm.
- Stack frame là mô hình cho trạng thái lời gọi; compiler có thể tối ưu khác.
- Loader map executable vào process; page có thể nạp theo nhu cầu.

## Tự kiểm tra

**Mọi lời gọi hàm luôn đẩy toàn bộ biến local lên stack?** Không; register/inlining/optimization thay đổi.

**Cùng mnemonic `add` luôn có cùng encoding?** Không; ISA và operand form quyết định.

**Executable được đọc toàn bộ vào RAM trước khi chạy?** Không nhất thiết; loader có thể demand-page.

**Đổi vị trí khối dữ liệu từ 0x1000 sang 0x5000 thì cần sửa bốn lệnh trong ví dụ không?** Không, nếu chỉ cập nhật rBase; các offset tương đối vẫn là 0, 4 và 8. Nếu lệnh chứa địa chỉ tuyệt đối, loader hoặc cách tạo executable phải xử lý sự thay đổi vị trí.

**Một lệnh nhánh dùng `equal` có nghĩa CPU tra chuỗi chữ `equal` trong RAM?** Không. Công cụ xây dựng chương trình ánh xạ label sang đích nhánh/relocation; CPU chỉ thực thi encoding của lệnh.

**Nếu `M[11]` đổi thành `15` và `M[15]=9`, còn `M[13]=2`, giá trị nào được ghi vào `M[14]`?** Lần load đầu đưa `15` vào `rPtr`; lần thứ hai đọc `M[15]=9`; phép cộng cho `11`, nên `M[14]` nhận `11`.

## Nguồn

- *Inside the Machine*, chương 1, “Immediate Values,” địa chỉ lưu trong register và địa chỉ lưu trong memory (trang in 14–17; PDF 36–39, đặc biệt Program 1-3 ở PDF 38), giới thiệu cách lấy một pointer rồi đọc dữ liệu tại địa chỉ nó trỏ tới. Ví dụ bên trên chuyển ý tưởng DLW-1 thành hai lệnh load riêng và nói rõ đây là trace minh họa.
- *Inside the Machine*, chương 2, “Branch Instructions and Labels” (trang in 33–34; PDF 55–56), dùng label để biểu diễn đích nhánh và giải thích việc gắn đích với địa chỉ code. Note mở rộng để phân biệt assembler, linker và loader theo cách dựng executable hiện đại.

## Đọc tiếp

CPU thực hiện nhiều lệnh qua pipeline; để duy trì throughput, các thiết kế hiện đại dùng superscalar và dynamic scheduling.
