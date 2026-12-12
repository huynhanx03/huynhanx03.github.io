---
title: "x86-64 Registers, the Stack, and Calling Conventions"
category: "Operating System"
tags: ["computer-architecture", "x86-64", "assembly", "abi"]
description: "Trace a function call through registers and the stack, compare System V with Windows x64, and separate a function ABI from the system-call ABI."
sources:
  - title: "System V AMD64 ABI"
    url: "https://gitlab.com/x86-psABIs/x86-64-ABI"
  - title: "Microsoft x64 calling convention"
    url: "https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention?view=msvc-170"
  - title: "Linux man-pages: syscall(2)"
    url: "https://man7.org/linux/man-pages/man2/syscall.2.html"
  - title: "Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 1"
    url: "https://cdrdv2.intel.com/v1/dl/getContent/671436"
updated: 2026-10-30
translationKey: "operating-system/x86-64-registers-calling-convention"
---

When one function calls another, both sides need to agree on where arguments go, where the result comes back, which registers may change, and who must preserve values that are still needed. That agreement is called a **calling convention**. The x86-64 instruction set can be used with different ABIs: Linux commonly uses the System V AMD64 ABI, while Windows uses the Microsoft x64 ABI.

The CPU does not know that a register is “the first argument” or that it must survive a call. The ISA provides registers and instructions; an ABI assigns roles to them so compilers, libraries, and hand-written code can call one another. If the two sides use different ABIs, they may read the wrong arguments, lose live values, or return with a damaged stack even though every individual machine instruction is valid.

## Trace a call through registers

Consider a sample function with six integer arguments: sum(a, b, c, d, e, f). Under System V, the first six integer or pointer arguments go into RDI, RSI, RDX, RCX, R8, and R9. Under Windows x64, the first four argument positions use RCX, RDX, R8, and R9; the fifth and later arguments go on the stack.

| Value | System V AMD64 | Windows x64 |
| --- | --- | --- |
| a | RDI | RCX |
| b | RSI | RDX |
| c | RDX | R8 |
| d | RCX | R9 |
| e | R8 | Stack |
| f | R9 | Stack |
| Integer result | RAX | RAX |

A visible difference is that the third argument is in RDX under System V and in R8 under Windows. If a function uses the wrong convention, it can read the wrong value without crashing immediately.

Floating-point arguments make the rules less obvious. System V classifies arguments by type and uses a separate sequence of XMM registers for floating-point values. In a simple case, floating-point arguments use XMM0 through XMM7. Windows assigns XMM0 through XMM3 according to the argument's position among the first four positions. For example, for f(int a, double b, int c, float d, int e), System V can place a in RDI, b in XMM0, c in RSI, d in XMM1, and e in RDX. Windows places a in RCX, b in XMM1, c in R8, d in XMM3, and e on the stack. Structs, large vectors, and variadic functions have additional classification rules; this example is not a complete ABI specification.

## What the stack holds during a call

On x86-64, the call instruction saves the address of the next instruction and transfers control to the target function. The ret instruction uses that address to return. The stack commonly grows toward lower addresses, and RSP points to its current top. A function may reserve stack space for local data, registers it needs to preserve, or arguments passed on the stack.

There is no mandatory stack-frame diagram for every function. A compiler may keep variables in registers, omit RBP as a frame pointer, combine values, or remove them during optimization. A debug build and an optimized build can therefore have different stack frames for the same source. An ABI constrains the call boundary, such as alignment, argument locations, and preserved registers; it does not require one stack slot for every source variable.

The stack must have the alignment required at the call boundary so the callee can rely on the ABI's assumptions about data and vector instructions. For an ordinary System V AMD64 call, RSP is 16-byte aligned immediately before call. The instruction pushes an 8-byte return address, so at function entry RSP is normally 8 bytes away from a 16-byte boundary. Windows x64 also requires 16-byte alignment outside the prologue and epilogue, and it adds a shadow-space requirement.

Windows x64 requires the caller to reserve 32 bytes of shadow space for the four register argument positions, even if the callee does not need to spill those arguments. System V has no fixed shadow-space area. System V instead defines a 128-byte **red zone** below RSP that user-space signal handlers must leave untouched; a leaf function that makes no other calls can use it without moving RSP. Windows x64 has no equivalent red zone. Kernel code and code running under an environment that does not use the System V user-space ABI must not assume it can use this area.

## Who preserves each register?

A call may overwrite many registers. The ABI divides preservation work into two groups:

| ABI | Commonly caller-saved: callee may overwrite | Callee-saved: a function must restore if it uses them |
| --- | --- | --- |
| System V AMD64 | RAX, RCX, RDX, RSI, RDI, R8–R11; vector registers are volatile | RBX, RBP, R12–R15; RSP must be restored correctly |
| Windows x64 | RAX, RCX, RDX, R8–R11, and XMM0–XMM5 | RBX, RBP, RDI, RSI, R12–R15, and XMM6–XMM15; RSP must be restored correctly |

If the caller keeps a value it will need after a call in R10, it must save it elsewhere or recompute it because both ABIs allow the callee to overwrite R10. If a function wants to use RBX, it must preserve the old value and restore it before returning. This lets a caller keep a value in a callee-saved register across calls without saving it around every call; in exchange, a function that uses that register pays the preservation cost.

“Caller-saved” does not mean the compiler must push a register onto the stack immediately before every call. The compiler can keep the value elsewhere, prove it is no longer needed, or assign it to a different register. The ABI defines the guarantee at the call boundary, not the compiler's exact strategy.

## Return values and data types

A simple integer or pointer result is commonly returned in RAX; a floating-point result is commonly returned in XMM0. A larger structure may be returned in several registers or through memory provided by the caller and an additional hidden pointer. The exact rule depends on the ABI and type classification, so the source-level size of a struct alone is not enough to determine how it is returned.

This is why object code built for two different ABIs is not necessarily binary-compatible even if the functions have the same name and source-level signature. A linker can combine object files, but if one side expects an argument in RDI while the other puts it in RCX, the agreement has already failed. Headers, compiler target, ABI, data layout, and name mangling must match at a library or foreign-function boundary.

## A system call is a different agreement

A user-space function calling convention is not the convention used to pass arguments to the kernel. On Linux x86-64, the syscall instruction uses RAX for the system-call number and RDI, RSI, RDX, R10, R8, and R9 for up to six arguments; the result comes back in RAX. The instruction clobbers RCX and R11. Notice that the fourth argument uses R10, while a System V function call uses RCX.

The C library usually provides a wrapper around a system call. The wrapper handles the architecture's calling convention and converts an error result into errno. If you issue the syscall instruction directly or write assembly, your code must follow the Linux syscall ABI. Replacing call with syscall does not preserve the function-call argument layout. See [System calls and traps](../system-calls-and-traps/) for a closer look at the user/kernel boundary.

## Check your understanding

A Linux System V function has four integer arguments. Which register holds the fourth argument? If it calls the kernel through a Linux x86-64 syscall, where is the fourth argument?

**Answer:** A System V function receives its fourth argument in RCX. A Linux syscall receives its fourth argument in R10. These conventions serve different boundaries; using the wrong register makes the receiver read the wrong value.

A Windows x64 function wants to keep the old value of RDI. May it overwrite RDI and return without restoring it?

**Answer:** No. RDI is nonvolatile under the Windows x64 ABI. A function that uses it must restore the value expected by its caller before returning. Under System V, RDI is caller-saved, so the caller is responsible for preserving a value that must remain live across the call.

## Sources and scope

*Inside the Machine*, Chapter 9, PDF pp. 210–214, introduces the expanded x86-64 register set and explains that the ABI determines how programs use registers. Register aliases and the behavior of 32-bit register writes are checked against Intel SDM Volume 1 §§3.4.1.1 and 3.6.1. System V details come from the [AMD64 psABI](https://gitlab.com/x86-psABIs/x86-64-ABI). Windows-specific argument, shadow-space, save/restore, and alignment rules come from [Microsoft's x64 calling convention documentation](https://learn.microsoft.com/en-us/cpp/build/x64-calling-convention?view=msvc-170). Linux syscall registers are checked against [syscall(2)](https://man7.org/linux/man-pages/man2/syscall.2.html). Each rule is tied to its ABI; one convention should not be treated as universal.

## Read next

[Instruction set architecture](../instruction-set-architecture/) explains instructions and registers at the architectural level. [Assembly addressing and calls](../assembly-addressing-and-calls/) connects function conventions to memory addressing and reading actual instructions.
