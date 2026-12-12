---
title: "Bits, Bytes, and How CPUs Represent Integers"
category: "Operating System"
tags: ["computer architecture", "binary", "integer representation"]
description: "Move from bits and hexadecimal to unsigned integers, two's complement, overflow, and endianness."
updated: 2026-10-30
translationKey: "operating-system/binary-data-and-integer-representation"
---

CPUs store data as bits. A bit has two states, interpreted as 0 or 1; a group of 8 bits is commonly called a byte. The architecture defines how bits represent numbers, characters, addresses, and instructions. The same bit pattern can mean different things depending on the instruction and data type. When reading a memory dump, we therefore need both the width and the interpretation: `1111_0011` can mean 243 as unsigned or −13 as an 8-bit two's-complement value.

## Binary and hexadecimal

In binary, each position has a weight that is a power of 2. `1011₂ = 8 + 0 + 2 + 1 = 11₁₀`. Hexadecimal uses base 16; one hex digit corresponds to exactly 4 bits, making memory dumps easier to read: `0x2F` = `0010 1111₂` = 47.

Addresses are often printed in hexadecimal because it is compact. The `0x` prefix is a common notation, not a special value inside the CPU.

## Unsigned integers and two's complement

An n-bit unsigned value ranges from 0 to `2^n - 1`. N bits cannot represent every integer; addition beyond the range may wrap according to hardware or language semantics, or be checked or undefined depending on the language.

Signed integers commonly use **two's complement**. With n bits, the range is `-2^(n-1)` to `2^(n-1)-1`. One way to form the n-bit pattern for a negative number x is `2^n - |x|`; the familiar “invert the bits, then add 1” gives the same result. For example, for −13 in 8 bits: `13 = 0000_1101`; invert to get `1111_0010`; add 1 to get `1111_0011` (`0xF3`). Read as unsigned, this pattern is `243`; read as signed two's complement, the high bit has weight `−128`, so `−128+64+32+16+2+1=−13`.

## Increasing the width must preserve the meaning

Extending a bit pattern requires knowing whether it is signed or unsigned. **Zero extension** adds zeroes on the left: `1111_0011` becomes `0000_0000_1111_0011`, still 243. **Sign extension** repeats the sign bit: `1111_0011` becomes `1111_1111_1111_0011`, still −13. The wrong extension changes the number even though the original byte is unchanged.

In Go, the distinction is visible with fixed-width types:

```go
package main

import "fmt"

func main() {
	var raw uint8 = 0b1111_0011
	signed := int8(raw) // -13: keep 8 bits, then interpret as int8
	fmt.Println(raw, signed) // 243 -13
	fmt.Printf("%04x %04x\n", uint16(raw), uint16(int16(signed)))
	// 00f3 fff3: unsigned is zero-extended; signed is sign-extended
}
```

On x86, instructions such as `MOVZX` and `MOVSX` implement these two choices directly. The instruction names vary by ISA; remember that **the destination width and signedness together determine which bits are added**.

## Read addition as bits and as a typed number

An n-bit addition keeps only n result bits; a carry beyond the high bit may be discarded from the result pattern. For 8-bit unsigned values, `1111_1111 + 0000_0001` produces `1_0000_0000`; keeping the low 8 bits gives `0000_0000`, or `255+1 ≡ 0 (mod 256)`. The carry-out indicates that the unsigned sum exceeded its range.

Signed overflow is a different question. In 8-bit two's complement, `0111_1111 + 0000_0001` yields the pattern `1000_0000`. That pattern represents −128, while the mathematical sum is 128, outside the `−128..127` range. This is signed overflow even though there is no carry-out. On x86, `CF` and `OF` distinguish these signals. Do not generalize an ISA's flag names to every CPU.

The hardware addition may be the same for signed and unsigned values; overflow flags and language semantics differ. In C, signed overflow cannot safely be assumed to wrap if the standard treats that behavior as undefined.

## Overflow

For an 8-bit unsigned value, `255 + 1` wraps to 0 modulo 256. For a signed 8-bit value, `127 + 1` produces the bit pattern `0x80`, but the language-level meaning differs: Go defines fixed-width signed overflow deterministically; in C11, a signed operation whose result is outside the representable range has undefined behavior. A CPU may set a status flag, but that flag does not decide the language contract or make the program report an error automatically.

When calculating allocation sizes, offsets, or packet lengths, overflow can turn a large number into a small one and lead to an undersized buffer. Check bounds before multiplication or addition when handling input.

## Bit masks: select one flag without changing the others

AND, OR, and XOR operate on each bit. With `flags = 1011_0100₂`, the mask `0010_0000₂` selects bit 5 (counting from 0 at the right): `flags & mask != 0` tells us whether that bit is set. OR with the mask sets the bit; AND with the inverted mask clears it. In Go, `flags &^= mask` is a concise AND-NOT operation for clearing just the selected bit. Build the mask with a sufficiently wide type and validate the bit index; shifting a bit beyond the intended width can produce a different result than expected.

## Endianness

Endianness describes the byte order of a multi-byte number in memory. Big-endian stores the high-order byte first; little-endian stores the low-order byte first. Some network protocols define a separate network byte order; code should convert explicitly rather than blindly reading a structure using the host's byte order.

Endianness does not change the bit order of every CPU calculation. It is a rule for arranging the bytes of a multi-byte value.

For example, `0x12_34_56_78` occupies four bytes:

| Increasing address | Big-endian | Little-endian |
| --- | --- | --- |
| `0x1000` | `0x12` | `0x78` |
| `0x1001` | `0x34` | `0x56` |
| `0x1002` | `0x56` | `0x34` |
| `0x1003` | `0x78` | `0x12` |

Both can represent the same numeric value when the CPU reads the correct width. But when sending four bytes over a network, writing a binary file, or exchanging data between programs, the receiver needs to know the agreed byte order. Structure padding is a separate issue from endianness; do not send a raw `struct` as a portable format unless its layout is defined.

## Summary

- Hexadecimal compactly represents groups of 4 bits.
- N bits represent a finite range; signed and unsigned types use different ranges.
- Two's complement is the common representation for signed integers.
- Zero extension and sign extension preserve different meanings when widening a value.
- Carry-out and signed overflow answer different questions.
- Overflow semantics differ between hardware and languages and can cause security bugs.
- Endianness determines byte order in memory and protocols.

## Check your understanding

**Is `0xFF` always -1?** No; it depends on width and signed or unsigned interpretation.

**Does signed overflow wrap in every language?** No.

**Does little-endian mean the CPU processes bits from right to left?** No; it describes byte order in memory.

**What values can `0xF3` become when widened from 8 to 16 bits?** Zero extension gives `0x00F3` = 243; sign extension gives `0xFFF3` = −13. The choice depends on whether the original data is unsigned or signed.

**Why does signed 8-bit `127+1` overflow without a carry-out?** Two positive operands produce a result whose sign bit is 1; `0x80` cannot represent the positive value 128 in the `−128..127` range.

**If bit 5 is set in `flags`, does mask `1<<5` change the other bits?** No. AND with the mask selects that bit; `flags &^ mask` clears only that bit in Go.

## Cross-checks

- [Go language specification: integer types, conversions, shifts, and overflow](https://go.dev/ref/spec#Numeric_types): integer type widths, signed/unsigned extension, shifts, and overflow rules.
- [Intel 64 and IA-32 Architectures Software Developer’s Manual, Volume 1](https://cdrdv2-public.intel.com/874241/253665-090-sdm-vol-1.pdf): x86 arithmetic flags and `MOVSX`/`MOVZX`; these examples are x86-specific.
- [WG14 N1570, C11 draft, §6.5](https://www.open-std.org/jtc1/sc22/wg14/www/docs/n1570.pdf): C expression undefined behavior and limits on bitwise operations with signed types; these details depend on language and standard, not just hardware.

## Further reading

Machine instructions operate on these representations through addressing modes and registers.
