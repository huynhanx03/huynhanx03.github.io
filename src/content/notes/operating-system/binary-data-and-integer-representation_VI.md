---
title: "Bit, byte và cách CPU biểu diễn số nguyên"
category: "Operating System"
tags: ["computer architecture", "binary", "integer representation"]
description: "Từ bit và hệ hexadecimal tới số không dấu, bù hai, tràn số và endianness."
updated: 2026-10-30
translationKey: "operating-system/binary-data-and-integer-representation"
---

CPU lưu dữ liệu dưới dạng bit. Một bit có hai trạng thái được diễn giải là 0 hoặc 1; nhóm 8 bit thường gọi là byte. Từ các bit, kiến trúc định nghĩa cách biểu diễn số, ký tự, địa chỉ và lệnh. Cùng một dãy bit có thể mang ý nghĩa khác tùy instruction và kiểu dữ liệu. Vì vậy, khi đọc một giá trị trong memory dump, ta cần biết cả độ rộng lẫn cách diễn giải: `1111_0011` có thể là 243 nếu không dấu hoặc −13 nếu là số bù hai 8-bit.

## Nhị phân và hexadecimal

Trong hệ nhị phân, mỗi vị trí có trọng số lũy thừa của 2. `1011₂ = 8 + 0 + 2 + 1 = 11₁₀`. Hexadecimal dùng cơ số 16; một chữ số hex tương ứng đúng 4 bit, nên dễ đọc dump bộ nhớ: `0x2F` = `0010 1111₂` = 47.

Địa chỉ thường được in ở dạng hex vì ngắn gọn. Prefix `0x` là cách ghi phổ biến chứ không phải một giá trị đặc biệt trong CPU.

## Số nguyên không dấu và bù hai

Với n bit unsigned, biểu diễn từ 0 tới `2^n - 1`. N bit không thể biểu diễn mọi số nguyên; cộng quá giới hạn có thể wrap theo semantics phần cứng/ngôn ngữ hoặc bị kiểm tra/undefined tùy ngôn ngữ.

Signed integer phổ biến dùng **two's complement**. Với n bit, phạm vi là `-2^(n-1)` tới `2^(n-1)-1`. Cách tạo mẫu bit âm trong n bit là lấy `2^n - |x|`; thao tác quen thuộc “đảo bit rồi cộng 1” cho cùng kết quả. Ví dụ 8-bit, `−13`: `13 = 0000_1101`; đảo bit được `1111_0010`; cộng 1 thành `1111_0011` (`0xF3`). Đọc mẫu này như unsigned cho `243`; đọc như signed two's complement thì bit cao có trọng số `−128`, nên `−128+64+32+16+2+1=−13`.

## Khi tăng độ rộng, phải giữ đúng ý nghĩa

Mở rộng một mẫu bit cần biết nó là signed hay unsigned. **Zero extension** thêm các số 0 ở bên trái: `1111_0011` thành `0000_0000_1111_0011`, vẫn là 243. **Sign extension** lặp bit dấu: `1111_0011` thành `1111_1111_1111_0011`, vẫn là −13. Nếu dùng cách mở rộng sai, con số đổi dù byte ban đầu không đổi.

Trong Go, điều này thấy rõ qua các kiểu có độ rộng cố định:

```go
package main

import "fmt"

func main() {
	var raw uint8 = 0b1111_0011
	signed := int8(raw) // -13: giữ 8 bit rồi diễn giải theo int8
	fmt.Println(raw, signed) // 243 -13
	fmt.Printf("%04x %04x\n", uint16(raw), uint16(int16(signed)))
	// 00f3 fff3: unsigned được zero-extend; signed được sign-extend
}
```

Trên x86, các lệnh như `MOVZX` và `MOVSX` thể hiện trực tiếp hai lựa chọn này. Tên lệnh cụ thể tùy ISA; nguyên tắc cần nhớ là **độ rộng đích và signedness cùng quyết định các bit được thêm**.

## Đọc phép cộng bằng bit và bằng kiểu số

Một phép cộng n-bit chỉ giữ n bit kết quả; carry ra ngoài bit cao nhất có thể bị bỏ khỏi mẫu kết quả. Với unsigned 8-bit, `1111_1111 + 0000_0001` tạo `1_0000_0000`; giữ 8 bit thấp được `0000_0000`, tức `255+1 ≡ 0 (mod 256)`. Carry-out báo rằng tổng unsigned vượt miền.

Signed overflow là câu hỏi khác. Trong 8-bit two's complement, `0111_1111 + 0000_0001` cho mẫu `1000_0000`. Mẫu đó biểu diễn −128, nhưng tổng toán học là 128 và không nằm trong miền `−128..127`; đây là signed overflow dù không có carry-out. Trên x86, `CF` và `OF` tách hai tín hiệu này. Không nên biến tên cờ của một ISA thành quy tắc chung cho mọi CPU.

Phép cộng phần cứng có thể giống nhau cho signed và unsigned; cách diễn giải cờ overflow và semantics ngôn ngữ khác nhau. Signed overflow trong C không được phép suy luận theo wrap đơn giản nếu chuẩn coi hành vi đó undefined.

## Tràn số

Với 8-bit unsigned, `255 + 1` wrap thành 0 trong modulo 256. Với signed 8-bit, cộng `127 + 1` cho mẫu bit `0x80`, nhưng ý nghĩa ở cấp ngôn ngữ không giống nhau: Go định nghĩa kết quả phép toán signed có độ rộng cố định một cách xác định; trong C11, phép toán signed có kết quả ngoài miền biểu diễn là undefined behavior. CPU có thể đặt cờ trạng thái, nhưng cờ đó không tự quyết định hợp đồng của ngôn ngữ hay khiến chương trình tự báo lỗi.

Khi tính allocation size, offset hoặc packet length, overflow có thể biến số lớn thành số nhỏ rồi dẫn tới buffer quá ngắn. Kiểm tra giới hạn trước phép nhân/cộng khi dữ liệu đến từ input.

## Bit mask: chọn một cờ mà không đổi các cờ khác

Các phép AND, OR và XOR thao tác trên từng bit. Với `flags = 1011_0100₂`, mask `0010_0000₂` chọn bit số 5 (đếm từ 0 ở phía phải): `flags & mask != 0` cho biết bit đó đang bật. Phép OR với mask bật bit; phép AND với phần bù của mask xóa bit. Trong Go, `flags &^= mask` là phép “AND NOT” gọn để xóa riêng bit được chọn. Hãy luôn dựng mask bằng kiểu đủ rộng và kiểm tra chỉ số bit; dịch một bit ra ngoài độ rộng dự kiến có thể cho kết quả khác mong muốn.

## Endianness

Endian mô tả thứ tự byte của số nhiều byte trong bộ nhớ. Big-endian đặt byte cao trước; little-endian đặt byte thấp trước. Một số giao thức mạng quy định network byte order riêng; code cần chuyển đổi thay vì đọc struct theo endian host một cách mù.

Endianness không thay thứ tự bit bên trong mọi phép tính CPU. Nó là quy tắc tổ chức byte trong một giá trị đa byte.

Ví dụ, số `0x12_34_56_78` chiếm bốn byte:

| Địa chỉ tăng dần | Big-endian | Little-endian |
| --- | --- | --- |
| `0x1000` | `0x12` | `0x78` |
| `0x1001` | `0x34` | `0x56` |
| `0x1002` | `0x56` | `0x34` |
| `0x1003` | `0x78` | `0x12` |

Cả hai cách có thể biểu diễn cùng giá trị số khi CPU đọc đúng độ rộng. Nhưng khi gửi bốn byte qua mạng, ghi file nhị phân, hoặc trao đổi dữ liệu giữa hai chương trình, bên nhận cần biết thứ tự byte đã thỏa thuận. Padding của `struct` là vấn đề khác với endianness; không nên gửi raw `struct` như một định dạng portable nếu chưa định nghĩa layout.

## Tóm tắt

- Hex biểu diễn gọn các nhóm 4 bit.
- N bit chỉ biểu diễn được một miền hữu hạn; signed/unsigned có miền khác.
- Two's complement là cách biểu diễn signed phổ biến.
- Zero extension và sign extension giữ ý nghĩa khác nhau khi tăng độ rộng.
- Carry-out và signed overflow trả lời hai câu hỏi khác nhau.
- Tràn số có semantics phần cứng và ngôn ngữ khác nhau; có thể gây lỗi bảo mật.
- Endianness quyết định thứ tự byte trong memory/protocol.

## Tự kiểm tra

**`0xFF` luôn là -1?** Không; còn phụ thuộc độ rộng và diễn giải signed/unsigned.

**Signed overflow trong mọi ngôn ngữ đều wrap?** Không.

**Little-endian nghĩa CPU xử lý bit từ phải sang trái?** Không; nó nói thứ tự byte trong memory.

**Mở rộng `0xF3` từ 8 lên 16 bit có thể ra những giá trị nào?** Zero-extend thành `0x00F3` = 243; sign-extend thành `0xFFF3` = −13. Chọn cách nào tùy dữ liệu gốc là unsigned hay signed.

**Vì sao `127+1` signed 8-bit tràn dù không có carry-out?** Hai số dương tạo bit dấu 1 ở kết quả; `0x80` không còn biểu diễn được tổng dương 128 trong miền `−128..127`.

**Nếu bit 5 đang bật trong `flags`, mask `1<<5` có đổi các bit khác không?** Không. AND mask chỉ giữ bit được chọn; `flags &^ mask` xóa riêng bit đó trong Go.

## Nguồn đối chiếu

- [Go language specification: integer types, conversions, shifts, and overflow](https://go.dev/ref/spec#Numeric_types): độ rộng các kiểu số nguyên, signed/unsigned extension, phép dịch và quy tắc tràn.
- [Intel 64 and IA-32 Architectures Software Developer’s Manual, Volume 1](https://cdrdv2-public.intel.com/874241/253665-090-sdm-vol-1.pdf): cờ arithmetic của x86 và các lệnh `MOVSX`/`MOVZX`; ví dụ này chỉ nói về x86.
- [WG14 N1570, C11 draft, §6.5](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf): phạm vi undefined behavior của biểu thức C và các giới hạn của phép bitwise trên kiểu signed; chi tiết phụ thuộc chuẩn/ngôn ngữ, không suy từ phần cứng.

## Đọc tiếp

Lệnh máy thao tác với các biểu diễn này qua addressing mode và thanh ghi.
