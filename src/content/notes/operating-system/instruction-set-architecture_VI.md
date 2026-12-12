---
title: "Lệnh máy và ISA: hợp đồng giữa phần mềm với CPU"
category: "Operating System"
tags: ["computer architecture", "isa", "machine code"]
description: "Hiểu lệnh máy, thanh ghi, bộ nhớ và vì sao chương trình cần một giao diện kiến trúc rõ ràng."
updated: 2026-10-29
translationKey: "operating-system/instruction-set-architecture"
---

CPU không thực thi trực tiếp ý tưởng “tính tổng danh sách” hay “mở cửa sổ”. Nó thực hiện những thao tác nhỏ được mã hóa thành lệnh máy: cộng hai giá trị, nạp dữ liệu từ bộ nhớ, so sánh, hoặc chuyển điều khiển sang một vị trí khác.

Tập lệnh mà phần mềm có thể dựa vào được gọi là **Instruction Set Architecture (ISA)**. ISA là một hợp đồng: nó mô tả những trạng thái và thao tác mà phần mềm nhìn thấy, còn vi kiến trúc là cách một CPU cụ thể thực hiện hợp đồng đó.

## Chương trình trở thành chuỗi lệnh

Ví dụ, một ngôn ngữ cấp cao có biểu thức:

```c
sum = a + b;
```

Compiler có thể biến nó thành một chuỗi thao tác gần với dạng minh họa sau:

```text
load r1, [address_of_a]
load r2, [address_of_b]
add  r3, r1, r2
store [address_of_sum], r3
```

Đây là mã giả; tên lệnh và quy tắc thật thay đổi theo ISA. Ý chính là phép tính có thể cần đọc dữ liệu, tính trong CPU, rồi ghi kết quả. Compiler được quyền chọn cách khác nếu vẫn bảo toàn ý nghĩa chương trình.

Có thể nhìn phép tính theo hai cách bổ sung nhau. Mô hình **calculator** nhấn mạnh lệnh áp dụng phép toán lên operand để tạo result. Mô hình **read-modify-write** nhấn mạnh CPU đọc các số ở đâu, thay đổi giá trị nào, rồi ghi kết quả vào đâu. Với lệnh add rC, rA, rB, CPU lấy giá trị từ hai register, ALU cộng chúng và ghi vào register đích. Khi dữ liệu còn ở RAM, chương trình phải dùng load trước và store sau theo quy tắc của ISA:

```text
load  rA, [0x1000]   # rA = 6
load  rB, [0x1004]   # rB = 2
add   rC, rA, rB     # rC = 8
store [0x1008], rC   # ghi 8 vào bộ nhớ
```

Đây là chuỗi minh họa, không phải mọi ISA đều dùng đúng cú pháp hoặc bắt buộc tách như vậy. Nhiều ISA load/store yêu cầu phép số học làm việc trên register; ISA khác có thể cho phép một operand nằm trong memory. Điểm cần theo dõi là nguồn operand, nơi phép tính diễn ra và đích ghi kết quả—ba việc này có thể dùng các cấu trúc phần cứng khác nhau.

Trong mô hình nhập môn, register file và ALU nằm trong CPU; RAM chính lớn hơn nhưng ở ngoài lõi tính toán. Register là chỗ rất nhanh để giữ một phần dữ liệu CPU đang xử lý, nhưng diện tích trên chip có giới hạn nên register file không thể thay thế sức chứa của RAM. Vì vậy chương trình thường load một phần dữ liệu vào register, tính toán, rồi store kết quả trở lại nơi cần thiết. Số register mà phần mềm nhìn thấy do ISA quy định; số register vật lý và cách tổ chức bên trong là lựa chọn của từng vi kiến trúc.

Trong mô hình DLW-1, sách gọi đường đưa dữ liệu giữa storage và ALU là **data bus**, còn đường đưa lệnh tới ALU là **instruction bus**. Đây là hai loại traffic khác nhau: PC xác định instruction fetch; load/store dùng địa chỉ hiệu dụng để truy cập dữ liệu. Cách gọi này giúp theo dõi luồng thông tin, nhưng không khẳng định CPU thật có đúng hai bus vật lý riêng. Cache, controller và interconnect có thể được tổ chức khác nhau theo từng vi kiến trúc.

Phép tính có thể rẻ nhưng chuyển dữ liệu từ RAM tới register vẫn tốn độ trễ và tài nguyên. Chi tiết về luồng instruction fetch và vị trí dữ liệu trong cache sẽ xuất hiện ở các bài CPU thực thi và memory hierarchy.

Trong **stored-program computer**, chính các lệnh cũng nằm trong bộ nhớ để CPU lấy và diễn giải theo PC. Lệnh và dữ liệu là hai vai trò khác nhau, dù chúng đều được biểu diễn bằng bit; sơ đồ trong sách tách code và data để dễ nhìn, không khẳng định chúng luôn nằm trong hai vùng RAM vật lý độc lập.

## Ba vai trò trong một chuỗi lệnh

Một chương trình không chỉ tính toán. Ở mức nhập môn, ta có thể nhóm lệnh theo công việc chúng làm:

| Vai trò | Ví dụ | Trạng thái chính bị tác động |
| --- | --- | --- |
| Chuyển dữ liệu | `load`, `store` | Đưa giá trị giữa memory và register |
| Tính hoặc biến đổi giá trị | `add`, `compare` | Ghi register hoặc cờ theo quy tắc ISA |
| Điều khiển luồng | `branch`, `call`, `return` | Chọn địa chỉ lệnh kế tiếp trong PC |

Đây là cách nhóm theo vai trò, không phải ba format lệnh tách biệt. Một ISA có thể cho phép phép tính đọc operand từ memory; còn lệnh nhánh thường dựa vào register hoặc cờ do phép trước tạo ra. Cách nhánh mã hóa địa chỉ và kiểm tra điều kiện thay đổi theo ISA.

Ví dụ dưới đây dùng mã giả có lệnh `branch_if_zero` kiểm tra trực tiếp register. Ban đầu `r1=6`, `r2=-6`, và `MEM[sum]=99`:

```text
add r3, r1, r2               # r3 = 0
branch_if_zero r3, done      # PC chuyển tới done
store [sum], r3              # bị bỏ qua
done:
```

Lệnh `add` đổi `r3`; lệnh nhánh đổi PC; lệnh `store` sẽ đổi memory nhưng không chạy trong trace này. Vì thế kết quả cuối là `r3=0` và `MEM[sum]=99`. Branch không tự ghi kết quả phép tính vào memory.

## Trạng thái mà lệnh máy thao tác

Một CPU có trạng thái kiến trúc, thường gồm:

- **Program counter (PC):** vị trí lệnh tiếp theo theo mô hình ISA.
- **Thanh ghi:** các ô lưu trữ nhỏ, nằm ngay trong CPU và được lệnh sử dụng.
- **Cờ trạng thái:** ghi nhận kết quả như bằng không hoặc tràn, tùy ISA.
- **Bộ nhớ:** nơi chứa lệnh và dữ liệu mà lệnh có thể truy cập theo các quy tắc nhất định.

Lệnh số học thường thao tác với thanh ghi. Lệnh load đọc từ bộ nhớ vào thanh ghi; lệnh store ghi từ thanh ghi ra bộ nhớ. Không phải ISA nào cũng cho phép mọi phép toán trực tiếp trên ô nhớ.

PC không phải lúc nào cũng chỉ tăng một đơn vị đơn giản. Lệnh nhảy có điều kiện, gọi hàm, trả về và ngắt có thể thay đổi luồng điều khiển. Kích thước lệnh và quy tắc tăng PC phụ thuộc ISA.

## Mnemonic được mã hóa thành byte

CPU không thực thi chữ `add`; assembler chuyển mnemonic, tên thanh ghi và toán hạng thành mã máy theo encoding của ISA. Có thể xem một lệnh x86-64 thật:

```asm
addq %rbx, %rax
```

Trong cú pháp AT&T, nguồn đứng trước đích; lệnh này tính `RAX = RAX + RBX` và cập nhật các cờ theo quy tắc ISA. Một cách mã hóa hợp lệ của dạng này là ba byte `48 01 D8`:

| Byte | Vai trò |
| --- | --- |
| `48` | Prefix REX với bit W bật, chọn toán hạng 64 bit |
| `01` | Opcode `ADD r/m64, r64` |
| `D8` | ModRM `11 011 000`: `11` chọn hai thanh ghi, `011` là nguồn `RBX`, `000` là đích `RAX` |

Nếu ban đầu `RAX=10` và `RBX=3`, kết quả là `RAX=13`; `RBX` vẫn bằng 3. Một byte không tự mang ý nghĩa opcode hay dữ liệu nếu thiếu ngữ cảnh: bộ giải mã cần biết ISA, chế độ hoạt động, ranh giới lệnh và format đang áp dụng. Xem [Intel SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) để tra opcode, prefix và trường ModRM.

x86 dùng lệnh có độ dài biến đổi, tối đa 15 byte. Tùy dạng lệnh, encoding có thể gồm prefix, opcode, ModRM/SIB, displacement và immediate; không phải lệnh nào cũng có đủ các trường này. Assembler tạo byte mã máy và relocation khi cần; compiler thường đi qua assembly, object code hoặc các bước trung gian khác.

## ISA định nghĩa nhiều hơn tên lệnh

Để hai chương trình và CPU hiểu nhau, ISA cần quy định cách biểu diễn lệnh và dữ liệu, thanh ghi nhìn thấy được, chế độ địa chỉ, hành vi của phép toán, cách xử lý một số sự kiện và mô hình truy cập bộ nhớ ở mức kiến trúc.

Ví dụ, hai lệnh “load” có thể khác nhau ở kích thước dữ liệu, dấu/không dấu, căn chỉnh hay cách tính địa chỉ. Một ISA cũng có thể quy định phép toán tràn tạo kết quả nào hoặc cờ nào được cập nhật. Những chi tiết này ảnh hưởng compiler, hệ điều hành và phần mềm mức thấp.

## ISA khác với vi kiến trúc

ISA nói **CPU phải thể hiện hành vi gì**. Vi kiến trúc nói **CPU tổ chức phần cứng ra sao để thực hiện hành vi đó**.

Hai bộ xử lý khác nhau có thể cùng thực hiện một ISA nhưng khác số lõi, độ sâu pipeline, kích thước cache, khả năng thực thi ngoài thứ tự và mức tiêu thụ điện. Vì vậy, cùng một chương trình máy có thể chạy trên cả hai nhưng đạt hiệu năng khác nhau.

Ngược lại, một chương trình biên dịch cho ISA này thường không chạy trực tiếp trên ISA khác nếu không có biên dịch lại hoặc lớp chuyển dịch. Hệ điều hành và ABI còn đặt thêm quy ước về gọi hàm, định dạng tệp thực thi và giao tiếp với thư viện; ISA không tự định nghĩa toàn bộ môi trường chương trình.

### Một lệnh nhìn thấy được có thể thành nhiều thao tác bên trong

Phần mềm nhìn thấy một lệnh kiến trúc, chẳng hạn phép cộng có một toán hạng lấy từ bộ nhớ. CPU có thể giải mã lệnh đó thành một hay nhiều **micro-operation** (µop) nội bộ: ví dụ cần tạo địa chỉ, lấy dữ liệu, rồi cộng. µop không phải lệnh mới mà chương trình tự chọn; nó là cách một vi kiến trúc chia việc để điều khiển execution unit. Một số lệnh được xử lý trực tiếp, một số lệnh phức tạp có thể đi qua microcode. Cách chia và số µop phụ thuộc mô hình CPU, nên không thể suy ra từ tên lệnh ISA.

Đây là lý do cùng một hợp đồng ISA có thể tồn tại qua nhiều thế hệ phần cứng. CPU mới được phép đổi pipeline, số execution unit, cách decode và cách dùng microcode, miễn hành vi kiến trúc mà chương trình được phép quan sát vẫn đúng. Tài liệu tối ưu hóa của Intel mô tả µop và bộ giải mã cho những vi kiến trúc Intel cụ thể; con số trong đó không phải đặc tính chung của mọi CPU x86. Đặc tả RISC-V cũng tách rõ giao diện mà phần mềm nhìn thấy khỏi thiết kế của một hiện vật phần cứng cụ thể.

### Số toán hạng quyết định giá trị nào bị ghi đè

Một ISA có thể định nghĩa lệnh mà đích cũng là một nguồn, hoặc lệnh có đích riêng. Với dạng hai toán hạng truyền thống trong x86:

```text
ADD A, B       # A = A + B; giá trị cũ của A bị thay thế
```

Nếu `A=10`, `B=3` và chương trình còn cần giá trị cũ của `A`, nó phải đặt giá trị đó vào nơi khác trước khi cộng:

```text
MOV C, A       # C = 10
ADD C, B       # C = 13; A vẫn bằng 10
```

Dạng ba toán hạng có thể viết kết quả vào thanh ghi riêng ngay từ đầu:

```text
ADD C, A, B    # C = A + B
```

Đây là khác biệt về **hành vi ISA**, không tự quyết định lệnh nào chạy nhanh hơn. Compiler có thể tránh bản sao nếu giá trị cũ của `A` đã chết; bộ xử lý có thể đổi tên register nội bộ để giảm xung đột WAR/WAW, nhưng renaming không tự khôi phục giá trị kiến trúc đã bị ghi đè. Cũng đừng khái quát rằng mọi lệnh x86 chỉ có hai toán hạng: AVX dùng nhiều lệnh vector ba toán hạng không phá hủy, còn một số lệnh có toán hạng thứ tư.

### Số thực và vector trên x86-64 hiện nay

Trong x86-64, mã ứng dụng thường dùng các lệnh SSE2 để thao tác số thực scalar hoặc nhiều lane trong thanh ghi XMM. AVX mở rộng thanh ghi vector lên YMM và cung cấp nhiều lệnh ba toán hạng không phá hủy nguồn. Ví dụ `VADDSD XMM0, XMM1, XMM2` cộng hai số double ở `XMM1` và `XMM2` rồi ghi kết quả vào `XMM0`, giữ nguyên hai nguồn theo hợp đồng của lệnh. Lệnh dạng packed như `VADDPS` áp dụng phép cộng cho nhiều lane float cùng lúc.

Đây vẫn là hợp đồng ISA: compiler chọn dạng lệnh phù hợp với kiểu dữ liệu và feature mà CPU hỗ trợ; CPU có thể tách lệnh thành một hay nhiều µop, đổi tên register nội bộ và thực thi song song. Vì vậy số toán hạng nhìn thấy trong assembly không cho biết trực tiếp số thao tác nội bộ hay tốc độ. Tài liệu Intel mô tả encoding và semantics; các feature AVX/AVX-512 cụ thể phụ thuộc CPU và trạng thái hệ điều hành hỗ trợ lưu vector state.
### Encoding là bài toán phân chia ngân sách bit

Mỗi lệnh phải biểu diễn thao tác, toán hạng và đôi khi cả hằng số hoặc địa chỉ. Một ISA cố định độ dài có thể dành một số bit cố định cho từng trường; x86 dùng format dài thay đổi và các trường xuất hiện tùy lệnh. Prefix có thể mở rộng kích thước/toán hạng, ModRM chọn register hoặc bộ nhớ, SIB diễn tả base-index-scale, còn displacement/immediate mang độ lệch hoặc giá trị. Đổi lại, bộ giải mã phải nhận ra ranh giới lệnh và diễn giải đúng tổ hợp trường.

Đây là đánh đổi giữa mật độ code, khả năng biểu đạt và độ phức tạp decode. Vì lệnh x86 dài tối đa 15 byte nhưng không có một độ dài cố định, CPU không thể chỉ chia luồng byte thành từng nhóm có kích thước bằng nhau. Độ dài và cách giải mã được định nghĩa bởi ISA; pipeline cụ thể để tìm ranh giới và cấp lệnh cho execution unit thuộc vi kiến trúc.

## Vì sao có lệnh đặc quyền?

Nếu ứng dụng bình thường có thể tùy ý sửa bảng ánh xạ bộ nhớ, cấu hình thiết bị hay trạng thái của tiến trình khác, một lỗi nhỏ cũng có thể làm hỏng cả máy. CPU vì vậy thường có các mức quyền hoặc chế độ thực thi. Một số thao tác chỉ được thực hiện ở chế độ đặc quyền.

Khi ứng dụng cần dịch vụ như tạo tiến trình hoặc truy cập tệp, nó đi qua system call. Cơ chế chuyển quyền được CPU hỗ trợ; kernel kiểm tra tham số và quyền trước khi thực hiện. Đây là điểm gặp nhau giữa ISA và thiết kế hệ điều hành.

## Tóm tắt

- ISA là hợp đồng phần mềm có thể dựa vào khi chạy trên CPU.
- Lệnh máy thao tác với PC, thanh ghi, bộ nhớ và trạng thái kiến trúc.
- Compiler biến ý nghĩa của chương trình thành lệnh phù hợp với ISA.
- Nhiều vi kiến trúc có thể cùng triển khai một ISA nhưng hiệu năng khác nhau.
- Cơ chế đặc quyền giúp kernel bảo vệ tài nguyên khỏi chương trình thông thường.

## Tự kiểm tra

**ISA có nói CPU dùng pipeline dài bao nhiêu tầng không?** Không; đó thường là chi tiết vi kiến trúc.

**Hai CPU cùng ISA có bắt buộc chạy chương trình với tốc độ như nhau không?** Không. Cache, lõi, pipeline, xung nhịp và nhiều yếu tố khác có thể khác.

**ISA có đồng nghĩa với ngôn ngữ lập trình không?** Không. Ngôn ngữ lập trình là cách biểu đạt chương trình ở mức cao hơn; compiler có thể dịch nó thành lệnh của một ISA.

**Một lệnh ISA tương ứng đúng một µop trên mọi CPU cùng ISA không?** Không. Số và cách xử lý µop là lựa chọn của từng vi kiến trúc; phần mềm chỉ dựa vào hành vi ISA.

**Với hai số 6 và 2 đang ở RAM, vì sao không thể chỉ yêu cầu ALU cộng ngay?** ALU cần operand tại đầu vào. Với mô hình load/store, CPU trước hết load dữ liệu vào register, thực hiện phép cộng trên register, rồi store kết quả nếu chương trình cần ghi nó về RAM.

**Vì sao không giữ mọi dữ liệu của chương trình trong register để CPU truy cập nhanh hơn?** Register nằm gần đơn vị thực thi nhưng số chỗ lưu trữ trên chip có giới hạn; RAM cung cấp sức chứa lớn hơn với chi phí truy cập cao hơn. CPU đưa phần dữ liệu cần xử lý vào register rồi chuyển tiếp giữa các tầng bộ nhớ khi cần. Số register kiến trúc và cách CPU hiện thực register vật lý còn tùy ISA và vi kiến trúc.

**Sách vẽ riêng data bus và instruction bus. Điều đó có chứng minh mọi CPU đều có đúng hai bus vật lý riêng không?** Không. Trong mô hình DLW-1, chúng phân biệt luồng lấy lệnh với luồng truy cập dữ liệu; wiring và cache của CPU thật phụ thuộc vi kiến trúc.

**Trong trace trên, nếu đổi `r2` thành `-5` thì memory cuối cùng là bao nhiêu?** `add` tạo `r3=1`, nên `branch_if_zero` không nhảy. Lệnh `store` chạy và ghi `1` vào `MEM[sum]`. Phép tính đổi register; nhánh quyết định lệnh kế tiếp; store mới cập nhật memory.

**Stored-program có nghĩa lệnh và dữ liệu phải ở hai chip nhớ khác nhau không?** Không. Nó nói chương trình được lưu để CPU có thể lấy lệnh từ bộ nhớ; cách bố trí bộ nhớ vật lý phụ thuộc kiến trúc hệ thống.

**`VADDSD XMM0, XMM1, XMM2` có làm thay đổi hai thanh ghi nguồn không?** Không. Lệnh AVX ghi kết quả vào thanh ghi đích riêng, còn hai nguồn giữ nguyên theo hợp đồng ISA.

**Đổi tên thanh ghi có làm `ADD A, B` giữ lại giá trị cũ của A theo ISA không?** Không. Renaming giảm xung đột tên nội bộ; nếu code cần giá trị cũ sau một phép cộng phá hủy, compiler phải giữ nó ở thanh ghi khác hoặc chọn lệnh không phá hủy nếu ISA hỗ trợ.

## Đọc tiếp

Ở bài [CPU thực thi chương trình](/vi/notes/operating-system/cpu-execution/), ta sẽ lần theo chu kỳ lấy lệnh, giải mã và thực thi.

## Nguồn đối chiếu

- Chương 1 của *Inside the Machine* dùng mô hình calculator và stored-program computer, register file, chuỗi load/add/store, luồng instruction/data và ba vai trò lệnh số học/truy cập bộ nhớ/nhánh để giải thích code, dữ liệu, kết quả và luồng điều khiển. Mục “Bus” (trang in 5; PDF 27) thuộc sơ đồ DLW-1, không phải sơ đồ wiring phổ quát.
- *Inside the Machine*, chương 2, các mục về machine language, encoding phép toán/truy cập bộ nhớ và dịch chương trình, giới thiệu opcode, register field và cách mnemonic thành mã máy. Ví dụ x86-64 trong bài áp dụng các ý đó vào format ISA đang dùng rộng rãi.
- [Intel 64 and IA-32 Architectures Software Developer’s Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) định nghĩa mã hóa, hành vi lệnh và SSE/AVX; [Optimization Reference Manual](https://www.intel.com/content/dam/doc/manual/64-ia-32-architectures-optimization-manual.pdf) mô tả vi kiến trúc Intel cụ thể. [RISC-V ISA: Introduction](https://docs.riscv.org/reference/isa/v20240411/unpriv/intro.html) trình bày ISA như giao diện phần mềm có nhiều cách triển khai phần cứng.
