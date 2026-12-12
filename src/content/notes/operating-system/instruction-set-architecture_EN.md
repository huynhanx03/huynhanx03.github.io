---
title: "Machine instructions and the ISA: the software–CPU contract"
category: "Operating System"
tags: ["computer architecture", "isa", "machine code"]
description: "Understand machine instructions, registers, memory, and why programs need a clear architectural interface."
updated: 2026-10-29
translationKey: "operating-system/instruction-set-architecture"
---

A CPU does not directly execute an idea such as “sum a list” or “open a window.” It performs small operations encoded as machine instructions: add values, load data from memory, compare values, or transfer control elsewhere.

The instruction set software can rely on is the **Instruction Set Architecture (ISA)**. An ISA is a contract: it describes the state and operations visible to software, while a microarchitecture describes how a particular CPU implements that contract.

## A program becomes a sequence of instructions

A high-level expression might be:

```c
sum = a + b;
```

A compiler could translate it into operations resembling:

```text
load r1, [address_of_a]
load r2, [address_of_b]
add  r3, r1, r2
store [address_of_sum], r3
```

This is pseudocode; instruction names and rules vary by ISA. The point is that a computation may read data, calculate in the CPU, and then write a result. A compiler may choose a different sequence as long as it preserves program meaning.

Two complementary models help explain this flow. The **calculator** model emphasizes an instruction applying an operation to operands to produce a result. The **read-modify-write** model emphasizes where the CPU reads numbers, which value it changes, and where it writes the result. With an add rC, rA, rB instruction, the CPU reads two registers, the ALU adds their values, and the result is written to the destination register. If the data is still in RAM, a load must come first and a store may follow under the ISA's rules:

```text
load  rA, [0x1000]   # rA = 6
load  rB, [0x1004]   # rB = 2
add   rC, rA, rB     # rC = 8
store [0x1008], rC   # write 8 to memory
```

This is an illustrative sequence, not syntax shared by every ISA or a requirement that every ISA use this exact split. Many load/store ISAs perform arithmetic on registers; other ISAs may allow a memory operand. The useful questions are where each operand comes from, where the calculation happens, and where its result goes—these may involve different hardware structures.

In the introductory model, the register file and ALU are inside the CPU; main RAM is larger but sits outside the computation core. Registers are very fast places to keep some of the data the CPU is working on, but on-chip area is limited, so the register file cannot replace RAM's capacity. A program therefore loads part of its data into registers, computes on it, and stores results where they are needed. The ISA defines the registers visible to software; each microarchitecture chooses how many physical registers to use and how to organize them.

In the DLW-1 model, the book calls the path carrying data between storage and the ALU the **data bus**, and the path carrying instructions to the ALU the **instruction bus**. These are different kinds of traffic: the PC identifies an instruction fetch, while a load/store uses an effective address to access data. This terminology helps trace information flow; it does not establish that every real CPU has exactly two separate physical buses. Cache, controller, and interconnect organization varies by microarchitecture.

Arithmetic may be cheap while moving data from RAM to a register still costs latency and resources. The CPU execution and memory-hierarchy notes follow instruction fetch and data placement in more detail.

In a **stored-program computer**, instructions themselves are kept in memory so the CPU can fetch and interpret them through the PC. Instructions and data have different roles even though both are represented as bits; the book's diagram separates code and data for clarity, not to claim they always occupy independent physical RAM.

## Three roles within an instruction stream

A program does more than calculate. As an introductory model, group instructions by the work they do:

| Role | Examples | Main state affected |
| --- | --- | --- |
| Move data | `load`, `store` | Move a value between memory and a register |
| Compute or transform a value | `add`, `compare` | Update a register or flags under the ISA rules |
| Control flow | `branch`, `call`, `return` | Choose the next instruction address in the PC |

This groups instructions by role; it does not define three separate encoding formats. An ISA may let an arithmetic instruction read an operand from memory, while a branch commonly uses a register or flags produced by an earlier instruction. Branch conditions and target-address encodings vary by ISA.

The pseudocode below has a `branch_if_zero` instruction that checks a register directly. Initially, `r1=6`, `r2=-6`, and `MEM[sum]=99`:

```text
add r3, r1, r2               # r3 = 0
branch_if_zero r3, done      # PC moves to done
store [sum], r3              # skipped
done:
```

The `add` changes `r3`; the branch changes the PC; the `store` would change memory but does not run in this trace. The final state is therefore `r3=0` and `MEM[sum]=99`. A branch does not itself write a calculation's result to memory.

## State manipulated by machine instructions

A CPU has architectural state, commonly including:

- **Program counter (PC):** the next instruction location under the ISA model.
- **Registers:** small storage locations inside the CPU used by instructions.
- **Status flags:** record results such as zero or overflow, depending on the ISA.
- **Memory:** stores instructions and data accessible under defined rules.

Arithmetic instructions usually operate on registers. A load reads memory into a register; a store writes a register to memory. Not every ISA permits every operation directly on memory.

The PC does not always advance by one simple unit. Conditional branches, calls, returns, and interrupts can change control flow. Instruction size and PC update rules depend on the ISA.

## Mnemonics are encoded as bytes

A CPU does not execute the letters `add`; an assembler translates mnemonics, register names, and operands into machine code using the ISA's encoding. Consider a real x86-64 instruction:

```asm
addq %rbx, %rax
```

In AT&T syntax, the source comes before the destination; this instruction computes `RAX = RAX + RBX` and updates flags according to the ISA. One valid encoding of this form is the three bytes `48 01 D8`:

| Byte | Role |
| --- | --- |
| `48` | REX prefix with W set, selecting a 64-bit operand |
| `01` | `ADD r/m64, r64` opcode |
| `D8` | ModRM `11 011 000`: `11` selects two registers, `011` is source `RBX`, and `000` is destination `RAX` |

If `RAX=10` and `RBX=3` initially, the result is `RAX=13`; `RBX` remains 3. A byte has no standalone meaning as an opcode or data without context: the decoder needs the ISA, execution mode, instruction boundary, and format. See the [Intel SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) for opcode, prefix, and ModRM details.

x86 uses variable-length instructions up to 15 bytes. Depending on the instruction form, an encoding can include prefixes, an opcode, ModRM/SIB, displacement, and an immediate; not every instruction has every field. The assembler emits machine-code bytes and relocations when needed; a compiler often passes through assembly, object code, or other intermediate steps.

## An ISA defines more than instruction names

For programs and CPUs to interoperate, an ISA specifies instruction and data representation, visible registers, addressing modes, operation behavior, handling of some events, and architectural memory-access rules.

For example, two “load” instructions may differ in data size, signedness, alignment, or address calculation. An ISA may specify what result or flags arise from an overflow. These details affect compilers, operating systems, and low-level software.

## ISA versus microarchitecture

The ISA says **what behavior the CPU must provide**. The microarchitecture says **how the CPU is organized to provide it**.

Two processors can implement the same ISA while differing in core count, pipeline depth, cache sizes, out-of-order execution, and power use. The same machine-code program can run on both but perform differently.

Conversely, a program compiled for one ISA usually cannot run directly on another without recompilation or a translation layer. The OS and ABI add conventions for function calls, executable formats, and libraries; an ISA does not define the whole programming environment.

### One visible instruction can become several internal operations

Software sees an architectural instruction, such as an addition with one operand in memory. A CPU may decode that instruction into one or more internal **micro-operations** (µops): for example, calculate an address, fetch the data, and then add it. A µop is not a new instruction chosen by the program; it is how a microarchitecture divides work for its execution units. Some instructions are handled directly, while some complex instructions may use microcode. The division and number of µops depend on the CPU model, so they cannot be inferred from the ISA mnemonic.

This is why one ISA contract can span many hardware generations. A newer CPU can change its pipeline, execution-unit count, decoder, and use of microcode as long as the architectural behavior visible to a program remains correct. Intel's optimization manual describes µops and decoders for particular Intel microarchitectures; its numbers are not general properties of every x86 CPU. The RISC-V specification also separates the software-visible interface from the design of a particular hardware artifact.

### Operand count determines which value gets overwritten

An ISA may define an instruction whose destination is also a source, or an instruction with a separate destination. With the traditional two-operand x86 form:

```text
ADD A, B       # A = A + B; the old A is replaced
```

If `A=10`, `B=3`, and the program still needs A's old value, it must copy it elsewhere before adding:

```text
MOV C, A       # C = 10
ADD C, B       # C = 13; A remains 10
```

A three-operand form can name a separate result register from the start:

```text
ADD C, A, B    # C = A + B
```

This is a difference in **ISA behavior**; it does not by itself determine which instruction is faster. A compiler may avoid the copy if A's old value is dead; a processor may rename registers internally to reduce false WAR/WAW conflicts, but renaming does not restore an architectural value that an instruction overwrote. Also, do not generalize that all x86 instructions have two operands: AVX includes many non-destructive three-operand vector forms, and some instructions have a fourth operand.

### Floating point and vectors on current x86-64 systems

On x86-64, application code commonly uses SSE2 instructions for scalar floating-point values or multiple lanes held in XMM registers. AVX widens vector registers to YMM and provides many non-destructive three-operand instructions. For example, `VADDSD XMM0, XMM1, XMM2` adds the double values in `XMM1` and `XMM2` and writes the result to `XMM0`, preserving both sources under the instruction's architectural contract. A packed instruction such as `VADDPS` applies addition to several float lanes at once.

This is still an ISA contract: the compiler selects instructions for the data type and CPU features available; the CPU may decode an instruction into one or more µops, rename registers internally, and execute operations in parallel. The operand count in assembly therefore does not directly reveal internal work or speed. Intel's manuals describe instruction encoding and semantics; specific AVX/AVX-512 features depend on CPU support and operating-system support for saving vector state.
### Encoding is a bit-budget problem

Each instruction must represent an operation and its operands, and sometimes a constant or address. A fixed-length ISA can assign a fixed number of bits to each field; x86 uses variable-length formats whose fields appear as needed. A prefix can extend operand size or select behavior, ModRM chooses a register or memory operand, SIB describes base-index-scale addressing, and displacement/immediate fields carry offsets or values. The trade-off is that the decoder must find instruction boundaries and interpret the selected combination of fields.

This balances code density, expressiveness, and decode complexity. Because x86 instructions are at most 15 bytes but have no single fixed length, the CPU cannot divide the byte stream into equal-sized instruction slots. The ISA defines length and decoding; the pipeline used to find boundaries and feed execution units belongs to the microarchitecture.

## Why are some instructions privileged?

If an ordinary application could freely change memory mappings, configure devices, or modify another process's state, a small bug could damage the whole machine. CPUs therefore provide privilege levels or execution modes. Some operations are allowed only in privileged mode.

When an application needs a service such as creating a process or accessing a file, it makes a system call. The CPU provides the privilege transition; the kernel checks arguments and permissions before carrying out the request. This is where the ISA meets operating-system design.

## Summary

- The ISA is the contract software can rely on when running on a CPU.
- Machine instructions operate on the PC, registers, memory, and architectural state.
- A compiler translates program meaning into instructions for an ISA.
- Multiple microarchitectures can implement one ISA with different performance.
- Privileged operations let the kernel protect resources from ordinary programs.

## Check your understanding

**Does an ISA specify the number of pipeline stages?** No. That is usually a microarchitectural detail.

**Must two CPUs with the same ISA run a program at the same speed?** No. Caches, cores, pipelines, clock rate, and other factors can differ.

**Is an ISA a programming language?** No. A programming language expresses programs at a higher level; a compiler can translate them into one ISA's instructions.

**Does one ISA instruction always correspond to exactly one µop on every CPU implementing that ISA?** No. The number and handling of µops are microarchitectural choices; software relies on ISA behavior.

**Why can't the ALU simply add two values that are still in RAM?** The ALU needs operands at its inputs. In a load/store model, the CPU first loads data into registers, adds the register values, and stores the result back to RAM if the program needs it there.

**Why not keep all program data in registers so the CPU can access it faster?** Registers sit close to execution units, but on-chip storage is limited; RAM provides more capacity at a higher access cost. The CPU brings the data it is working on into registers and moves it through the memory hierarchy as needed. The architectural register set and the physical register implementation depend on the ISA and microarchitecture.

**The book draws separate data and instruction buses. Does that prove every CPU has exactly two separate physical buses?** No. In the DLW-1 model, the labels distinguish instruction fetch from data access; real CPU wiring and caches depend on the microarchitecture.

**In the trace above, what is the final memory value if `r2` changes to `-5`?** The `add` produces `r3=1`, so `branch_if_zero` does not jump. The `store` runs and writes `1` to `MEM[sum]`. The computation changes a register, the branch chooses the next instruction, and the store updates memory.

**Does a stored program mean instructions and data must live on different memory chips?** No. It means the program is stored so the CPU can fetch instructions from memory; physical memory organization depends on the system architecture.

**Does `VADDSD XMM0, XMM1, XMM2` change either source register?** No. The AVX instruction writes its result to a separate destination register, while the two sources remain unchanged under the ISA contract.

**Does register renaming make `ADD A, B` preserve A's old value in the ISA?** No. Renaming reduces internal name conflicts; if code needs the old value after a destructive add, the compiler must keep it in another register or choose a non-destructive instruction if the ISA provides one.

## Read next

In [How a CPU executes a program](/en/notes/operating-system/cpu-execution/), follow fetch, decode, and execution.

## Sources checked

- Chapter 1 of *Inside the Machine* uses the calculator and stored-program models, the register file, the load/add/store sequence, instruction/data traffic, and the arithmetic/memory-access/branch instruction roles to explain code, data, results, and control flow. Its “Bus” section (print p. 5; PDF p. 27) belongs to the DLW-1 diagram, not a universal wiring diagram.
- *Inside the Machine*, Chapter 2, sections on machine language, arithmetic/memory instruction encoding, and program translation, introduces opcodes, register fields, and the translation from mnemonics to machine code. The x86-64 example applies those ideas to an ISA in widespread use.
- The [Intel 64 and IA-32 Architectures Software Developer’s Manual](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) defines encoding, instruction behavior, and SSE/AVX; the [Optimization Reference Manual](https://www.intel.com/content/dam/doc/manual/64-ia-32-architectures-optimization-manual.pdf) describes specific Intel microarchitectures. [RISC-V ISA: Introduction](https://docs.riscv.org/reference/isa/v20240411/unpriv/intro.html) presents an ISA as a software interface with multiple possible hardware implementations.
