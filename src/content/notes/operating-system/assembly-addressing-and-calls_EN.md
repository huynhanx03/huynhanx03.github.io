---
title: "Assembly, Addressing Modes, and Function Calls"
category: "Operating System"
tags: ["computer architecture", "assembly", "abi", "stack"]
description: "Read assembly instructions, distinguish addressing modes, and follow registers and the stack through a function call."
updated: 2026-10-29
translationKey: "operating-system/assembly-addressing-and-calls"
---

Assembly is a more readable notation for machine instructions, but it is still tied to a particular ISA. `mov`, `add`, `load`, and `branch` do not have the same syntax and semantics on every architecture. A compiler often emits assembly before encoding it as bytes, or passes through an intermediate representation first.

## Addressing modes

An addressing mode says where an operand is and how the CPU finds it. A number written in an instruction may be an **immediate value** used in a calculation or a **memory address**; the instruction's operand type determines how the bits are interpreted:

| Form | Pseudocode example | Meaning |
| --- | --- | --- |
| Immediate | `add rA, 2, rA` | Add the constant 2; the value is encoded in the instruction |
| Direct address | `load rA, [0x1000]` | Read data at address 0x1000 |
| Register-indirect | `load rA, [rBase]` | Read from the address held in rBase |
| Base + offset | `load rA, [rBase + 4]` | Add a 4-byte offset to the base, then read |
| Pointer stored in memory | `load rPtr, [p]`; `load rValue, [rPtr]` | Read an address from a memory cell, then use it to read data; this example takes two reads |

### Is the address in the instruction or in a register?

*Inside the Machine* places two ways of reading the same memory cell side by side. In Program 1-1, `load #12, A` writes address 12 directly in the instruction. In Program 1-2, when `D=12`, `load #D, A` uses the value in D as the address. With `M[12]=6`, either form puts 6 in A; the remaining add and store instructions are the same, so both leave 8 in `M[14]`. In DLW-1, `#` marks an operand being used as an address; it does not make D the name of a memory cell.

The difference appears when the address changes: if `D=13`, Program 1-2 reads `M[13]=2`; because the other operand is still `M[13]=2`, the new result is 4 and `M[14]` receives 4. The hard-coded `#12` still reads `M[12]=6` and yields 8. Similarly, setting `D=14` lets `store C, #D` choose the destination at run time. Getting an address from a register is useful when traversing array elements or working with data structures whose locations vary. Program 1-3 takes one more level of indirection: address `12` is stored in `M[11]`, so the program must read cell 11 before using that value as an address.

### When the address itself is in memory

An address is still a numeric value. A program can store that value in a memory cell, load it into a register, and then use the register to find the data. In the book's DLW-1 notation, `load #11, D` reads the value in cell `#11` into `D`; `load #D, A` then uses the value in `D` as the address to read.

Suppose memory initially contains `M[11]=12`, `M[12]=6`, `M[13]=2`, and `M[14]=3`:

```text
load rPtr, [11]       # rPtr = 12: cell 11 contains an address
load rA,   [rPtr]     # rA = M[12] = 6: follow that address
load rB,   [13]       # rB = 2
add  rSum, rA, rB     # rSum = 8
store      [14], rSum # M[14] = 8
```

The first instruction does not use `12` as a value to add; it uses `12` as the address for the next read. `rPtr` therefore holds a pointer, while `rA` holds the data that pointer refers to. Many ISAs express this as two separate load instructions; DLW-1 syntax is a teaching model, not general assembly syntax.

The example below uses illustrative syntax, not assembly for a particular ISA. Assume each value occupies four bytes and memory initially contains Mem32[0x1000]=6, Mem32[0x1004]=2, and Mem32[0x1008]=3:

In this model, an address identifies one byte. Each Mem32 value occupies four consecutive bytes, so the next value begins at offset `+4`; an offset is a byte distance, not an element number.

```text
rBase = 0x1000
load rA,   [rBase + 0]   # rA = 6
load rB,   [rBase + 4]   # rB = 2
add  rSum, rA, rB        # rSum = 8
store      [rBase + 8], rSum
```

After the last instruction, Mem32[0x1008]=8. Register rBase holds an **address**; rA, rB, and rSum hold **data**. At the bit level, an address is still a numeric value; the load/store instruction tells the CPU to interpret it as a location to access.

For `load [rBase + 4]`, the CPU must calculate the effective address `rBase + 4` before reading memory. The book calls this address calculation; it is part of the load/store operation, not an extra data read. A register such as rBase can hold an integer, data, or an address, which is why these are called **general-purpose registers**. The bits do not mark a value as “a pointer”; the instruction that uses the register determines how to interpret it.

If the same data block moves to 0x5000, the program only needs rBase=0x5000; offsets 0, 4, and 8 stay the same. Base-relative addressing therefore avoids binding each instruction to a fixed absolute address. A real executable may use relocations handled by the loader or compiler-generated position-independent code; the choice depends on the executable format, ISA, and ABI. On modern virtual-memory systems, the base in this example is typically a process virtual address, not a direct DRAM address.

Addressing modes affect instruction count, expressiveness, and decode complexity. More instruction forms do not automatically make a program faster; the microarchitecture determines how they are decoded, dispatched, and executed.

## A label gives the tools a name for a branch target

Instead of writing a fragile absolute address, assembly usually places a label on the target instruction:

```text
sub    rA, rB, rC
jumpz  equal
add    rA, 15, rA
equal:
add    rA, rB, rB
```

If the subtraction result is zero, the CPU moves the PC to `equal`; otherwise it executes the next `add`. `equal` is a name in the source, not a string the CPU searches for at runtime. An assembler can calculate the target when instruction locations are known. If an address still depends on another section or object, it records a symbol or relocation for the linker; a loader may apply a dynamic relocation when loading. Some ISAs encode branches relative to the PC rather than storing a full address. Thus “a label becomes an address” describes the result, while the tool and timing depend on the executable format.

The same idea can be followed with x86-64 AT&T syntax:

```asm
cmpq $0, %rax
je .Lequal
addq $15, %rax
.Lequal:
```

Assume `RAX=0`: `cmpq` sets the zero flag because the operands are equal, and `je` branches to `.Lequal`, skipping the addition. If `RAX=2`, the branch is not taken, so the addition makes it 17 before execution reaches the label. In x86-64, a conditional branch carries a relative displacement from the next instruction; the assembler associates the label with its target and emits a relocation when needed. A label remains a source-level name, not data the CPU searches for. The ISA defines the instructions in the [Intel 64 and IA-32 Architectures Software Developer Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html).

## A function call is an ABI contract

When calling a function, the caller and callee must agree on where arguments and results go, which registers must be preserved, which may be overwritten, how the stack is aligned, and how control returns. The ABI defines these conventions.

A conceptual prologue and epilogue may save required registers, create a stack frame, allocate local space, and restore state before returning. Compiler optimizations may omit the frame pointer, keep values in registers, or inline the function; not every function creates a textbook frame.

## Stack frames and recursion

Each unfinished call needs enough state to resume after the function returns. Recursion creates multiple activation records, usually on the thread's stack. Deep recursion or large frames can exhaust the stack. Tail-call optimization can reduce frames when the compiler and ABI permit it; do not assume every language performs it.

A pointer to a local variable is valid only for the appropriate lifetime. The language and compilation model determine whether a value escapes to the heap or becomes a dangling pointer error.

## From assembly to a process

An executable contains code, data, and metadata that the loader uses to map sections, resolve dynamic libraries, and set the entry point. The loader does not necessarily read the entire file immediately; demand paging may bring in a page when it is accessed.

## Summary

- Assembly is notation for an ISA, not an architecture-independent language.
- Addressing modes define where operands come from.
- The ABI coordinates registers, arguments, results, and stack use between functions.
- A stack frame is a model for call state; compilers may optimize it away or change its form.
- The loader maps an executable into a process; pages may be loaded on demand.

## Check your understanding

**Does every function call always push all local variables onto the stack?** No; register allocation, inlining, and optimization change that.

**Does the same `add` mnemonic always have the same encoding?** No; the ISA and operand form determine it.

**Is the entire executable read into RAM before it runs?** Not necessarily; the loader may use demand paging.

**If the data block moves from 0x1000 to 0x5000, must the four instructions in the example change?** No, if only rBase is updated; the relative offsets remain 0, 4, and 8. If an instruction contains an absolute address, the loader or executable format must account for the location change.

**Does a branch to `equal` mean the CPU searches RAM for the text `equal`?** No. The build tools map the label to a branch target or relocation; the CPU executes the instruction encoding.

**If `M[11]` changes to `15` and `M[15]=9`, while `M[13]=2`, what value is written to `M[14]`?** The first load puts `15` in `rPtr`; the second reads `M[15]=9`; the sum is `11`, so `M[14]` receives `11`.

## Sources

- *Inside the Machine*, Chapter 1, “Immediate Values,” addresses stored in registers, and addresses stored in memory (print pp. 14–17; PDF pp. 36–39, especially Program 1-3 on PDF p. 38), introduces loading a pointer and then reading from its target. The example above rewrites the DLW-1 idea as two separate loads and labels it as a teaching trace.
- *Inside the Machine*, Chapter 2, “Branch Instructions and Labels” (print pp. 33–34; PDF pp. 55–56), uses labels to represent branch targets and explains associating a target with a code address. This note adds the assembler/linker/loader distinction used by modern executable formats.

## Further reading

The CPU processes multiple instructions through a pipeline; modern designs use superscalar execution and dynamic scheduling to maintain throughput.
