---
title: "64-Bit Architecture: Registers, Addresses, and Memory Limits"
category: "Operating System"
tags: ["computer architecture", "64-bit", "memory", "abi"]
description: "Separate integer width, virtual addresses, physical addresses, and the ABI to understand what 64-bit really changes."
updated: 2026-10-29
translationKey: "operating-system/64-bit-architecture-and-addressing"
---

When we hear “64-bit CPU,” it is easy to picture every number and address as exactly 64 bits wide. In practice, the label bundles several properties: the widest operations supported by the ISA, register sizes, the number of address bits the hardware translates, and how the ABI represents data types. Separating them helps explain memory limits and prevents mistaken performance claims.

## Four different questions

| Question | What it describes | Where the limit comes from |
| --- | --- | --- |
| How wide are integer operations? | Operand and general-purpose register widths | The ISA and execution mode |
| How many virtual addresses can a process name? | The address space visible to a program | The ISA, CPU, OS, and process configuration |
| How much RAM can the machine map? | The physical address space | The CPU and platform |
| How many bytes does a pointer occupy? | How a data type is represented | The ABI and data model |

An unsigned n-bit integer has 2^n bit patterns, from 0 through 2^n − 1. A two’s-complement signed integer commonly ranges from −2^(n−1) through 2^(n−1) − 1. But a language’s int type does not change size just because the CPU has 64-bit registers; the compiler and ABI define its actual representation.

For example, the largest unsigned 32-bit value is `2^32−1`, about 4.29 billion; the largest unsigned 64-bit value is `2^64−1`, much larger. If a program stores a 5 GiB offset in an unsigned 32-bit variable, that type cannot represent it. A 64-bit integer widens the calculation range, but does not allocate more RAM or guarantee that a filesystem supports such a file.

## A virtual address is not a RAM address

Applications normally read and write using **virtual addresses**. The MMU uses page tables configured by the operating system to map each address to a **physical address**. Two processes can use the same virtual address, such as 0x400000, while mapping it to different RAM pages. This is the foundation of process memory isolation.

A 64-bit register does not require the CPU to implement 2^64 virtual or physical addresses. On x86-64, a valid linear address must follow the *canonical-address* rule. CPUs can use four- or five-level paging; the translated address width depends on hardware capabilities and the active paging mode. Physical-address width is a separate limit and cannot be inferred from the size of RAX.

PAE on some 32-bit x86 systems is a clear example of these separate limits: hardware and the operating system can use page tables to map 32-bit virtual addresses to RAM frames above 4 GiB. A process still has a 32-bit virtual-address window; the OS can distribute different physical frames among multiple processes, but a 32-bit pointer cannot name all of RAM larger than that window at once. PAE is an x86-specific mechanism, not a general description of modern machines; the physical width also depends on the CPU and operating-system support. [Multilevel page tables](/en/notes/operating-system/page-table-size-and-multilevel/) explains the page-table structure used for translation.
An invalid or unmapped address can cause a page fault. The note on [address translation and the TLB](/en/notes/operating-system/tlb-address-translation/) explains page tables, access permissions, the TLB, and fault handling.

## x86-64 adds registers, but performance depends on how they are used

In x86-64, RAX is a 64-bit register; EAX, AX, and AL select its low 32, 16, and 8 bits. Writing EAX clears the high 32 bits of RAX; writing AX or AL leaves the high part unchanged. For example, after RAX contains all ones, writing 1 to EAX makes the entire RAX equal to 1.

In 64-bit mode, x86-64 has 16 general-purpose registers: the familiar `RAX`–`RDI` plus `R8`–`R15`. The architecture also makes 16 `XMM` registers available to 64-bit code; they hold SIMD data and are separate architectural state from the integer registers. More registers can let a compiler keep more live values in registers and reduce spills to the stack under register pressure, but the result depends on the workload and register allocation. SIMD width is another independent property: XMM registers are 128 bits, while YMM/ZMM availability depends on CPU extensions; neither follows from having 64-bit pointers. See [x86-64 registers and calling conventions](/en/notes/operating-system/x86-64-registers-calling-convention/) and [SIMD and vector data processing](/en/notes/operating-system/simd-data-parallelism/).

## Register width does not make every instruction twice as long

An instruction can operate on 8-, 16-, 32-, or 64-bit operands. In 64-bit mode, many integer operations still default to 32-bit operands; `REX.W` requests the 64-bit form for instructions that support it. For example, `add eax, 1` adds to the low 32 bits and clears the high part of RAX; `add rax, 1` adds across the full register. `REX.W` adds one byte to the encoding of the corresponding instruction, but instructions remain variable length rather than becoming a fixed 64 bits long. Some instructions have fixed widths or different default rules.

Address size is another choice: in 64-bit mode, addresses usually default to 64 bits even when the arithmetic operand is 32 bits. So “64-bit CPU” does not mean every instruction is 64 bits long or every operation uses 64-bit data. Operand, register, and address widths are related choices, but they are distinct.

## Running 32-bit code on a 64-bit operating system

x86-64 has long mode with two ways to execute code: 64-bit mode for x86-64 code and compatibility mode for some 16-/32-bit code. A 64-bit operating system can switch between these modes for the code being run, if the OS and installed environment support that application. A 32-bit application in compatibility mode still uses the registers and addresses of a 32-bit environment; it does not automatically gain `R8`–`R15` or the entire 64-bit virtual-address space. 64-bit code needs an operating system running long mode.

This distinction explains why a 64-bit CPU can run a 32-bit process without removing that process's own limits just because the host has more RAM. Application support depends on the OS, libraries, and ABI; see [x86-64 registers and calling conventions](/en/notes/operating-system/x86-64-registers-calling-convention/).

## The ABI determines how a program sees data types

On many common 64-bit ABIs, a pointer occupies 8 bytes, but the size of long differs between data models. LP64 uses a 64-bit long; LLP64 keeps long at 32 bits while using 64-bit pointers. Source code should not assume a data layout from the CPU label alone.

An array of 1,024 pointers uses 4 KiB if each pointer is four bytes, or 8 KiB if each is eight bytes, before counting objects, alignment, or metadata. The increase can make pointer-heavy structures consume more cache and bandwidth; the actual effect depends on data and workload. Wider pointers can represent addresses in a larger space. An application does not automatically run twice as fast because it uses 64-bit mode.

## Check your understanding

**Does a CPU with a 64-bit RAX have to use 64-bit physical addresses?** No. Register width, translated virtual-address width, and physical-address width are separate limits.

**Can two applications use the same virtual address?** Yes. Each process has its own page tables, so that address can point to different physical pages.

**Does PAE let one process use every byte of RAM on a machine with more than 4 GiB?** No. PAE can let a 32-bit x86 operating system use physical frames above 4 GiB, but one process still maps them through its own 32-bit virtual-address window.

**Can a 32-bit application running on a 64-bit OS automatically use `R8`?** No. In compatibility mode, it uses the 32-bit execution environment. The extended x86-64 registers require 64-bit mode.

**Is long 64 bits on every 64-bit system?** No. The ABI selects the data model; LP64 and LLP64 are two common but different conventions.

## Sources

- *Inside the Machine*, Chapter 9, “64-Bit Computing and x86-64”: background on registers, addresses, and data types.
- [Intel 64 and IA-32 Architectures Software Developer’s Manual, Volume 1, §§3.4.1.1 and 3.6.1](https://cdrdv2.intel.com/v1/dl/getContent/671436): general-purpose registers, register names by width, and operand/address sizes.
- [Intel Software Developer’s Manual, Volume 3A](https://cdrdv2-public.intel.com/874249/253668-090-sdm-vol-3a.pdf): PAE paging, canonical addresses, and four-/five-level paging.
- [AMD64 Architecture Programmer’s Manual, Volume 1, §§1.1.1, 2.2.2, 3.4, 4.2.1, and 5.4.2](https://docs.amd.com/api/khub/documents/sfvvekC9mDflu6vd3R0NXA/content): register extensions, address rules, operand/address sizes, `REX.W`, and SIMD registers in 64-bit mode.
- [AMD64 Architecture Programmer’s Manual, Volume 2](https://docs.amd.com/api/khub/documents/sD1_QL~h4Afq2_tvzxqqSQ/content): long mode and compatibility mode.
- [Microsoft: Physical Address Extension](https://learn.microsoft.com/en-us/windows/win32/memory/physical-address-extension): an OS-specific example of PAE using physical memory above 4 GiB without enlarging each process's virtual address space.
- Continue with [address translation and the TLB](/en/notes/operating-system/tlb-address-translation/).
