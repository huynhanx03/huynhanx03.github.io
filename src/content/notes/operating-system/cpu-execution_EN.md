---
title: "CPU execution: from the program counter to a result"
category: "Operating System"
tags: ["cpu", "instruction cycle", "computer architecture"]
description: "Trace instructions through the program counter, registers, memory, and control flow."
updated: 2026-10-29
translationKey: "operating-system/cpu-execution"
---

We say “the CPU runs a program,” but that phrase hides a sequence of events. The CPU finds the next instruction, determines what it requests, obtains needed data, performs an operation, and chooses what happens next. This model helps with architecture diagrams and explains why memory access can strongly affect runtime.

## The conceptual instruction cycle

The six steps above separate the questions “what does this instruction need?” into parts that are easy to follow. They are not six fixed stages every processor must implement identically. In many modern x86-64 CPUs, the front end fetches and decodes instructions into internal operations; the processor may rename registers, run independent operations in parallel, and retire results according to architectural rules. Stage counts, names, and groupings depend on the microarchitecture.

Software relies on the ISA contract: the architectural state after an instruction must be correct. Queues, buffers, and prediction used to achieve that result are implementation details, not a sequential process visible in source code.

## Follow one instruction through the PC and IR

On x86-64, `RIP` is the architectural instruction pointer; after each instruction, it identifies the next point in the instruction stream. x86 instructions have variable length, from 1 to 15 bytes, so the next instruction address is not calculated by always adding the same amount. During sequential execution it is the address immediately after the current instruction's bytes; a branch can select a different target. The front end commonly fetches and decodes ahead, so the CPU need not have one software-visible IR register.

## A branch changes the next fetch address

A comparison can update status flags; a branch reads a condition to choose the control-flow path. The x86-64 AT&T syntax below compares `RDI` with 12 and branches when they are equal:

```asm
cmpq $12, %rdi
je .Lequal
addq $15, %rdi
.Lequal:
```

If `RDI=12`, the comparison produces zero and sets the zero flag (ZF); `je` takes the branch to `.Lequal`, skipping the addition. If `RDI=10`, the branch is not taken and the addition makes the value 25. When taken, the architectural next-instruction address moves to the label; the assembler associates the label with its target, and x86 machine code encodes the conditional branch as a relative displacement from the next instruction. A CPU may predict the branch before its result is known, but it must restore the correct observable path once the condition is resolved.

## Clock ticks and the limits of the example

A clock coordinates some circuit activity, but there is no rule that “one machine instruction equals one cycle.” An instruction may have a latency of several cycles; a pipeline can overlap instructions, and a superscalar CPU may complete more than one instruction in a cycle when conditions allow. The latency of one operation also differs from the throughput of independent operations. Cache misses, data dependencies, branches, and power or thermal limits all affect runtime; raising frequency alone does not guarantee a proportional speedup.

## A step-by-step example

This x86-64 instruction adds the 64-bit value at the address in `RDI` to `RAX`:

```asm
addq (%rdi), %rax
```

Assume `RDI=0x1000`, the 64-bit memory value at that address is 7, and `RAX=10`. The instruction reads 7, adds it to 10, and writes 17 to `RAX`; memory remains 7. The ISA permits a memory operand, while a particular microarchitecture may split address generation, the load, and the addition into several internal operations. If the address is not cached, the read is still correct but may wait for a lower level of the memory hierarchy.

## When data is not in a register

When an instruction reads a memory address, the CPU must find the data in the cache hierarchy and determine where the virtual address maps. These tasks may happen in parallel or overlap; the exact order depends on the microarchitecture. If the data is absent from L1, it may still be in L2 or a shared cache. Only when the relevant cache levels do not contain the cache line must the CPU fetch it from RAM. A miss in a nearby cache therefore does not necessarily mean a RAM access.

Address translation follows a separate path. A TLB stores recently used translations from virtual to physical addresses. On x86-64, a TLB miss usually causes hardware to walk the page tables; if the mapping is valid and access is permitted, the CPU fills the translation and continues the instruction. A **page fault** is an exception during translation or access checking; common causes include an unmapped page or an access-permission violation. x86-64 defines other architecture-specific causes as well. The kernel may load the page on demand, handle copy-on-write, or reject the access. A cache miss, TLB miss, and page fault are therefore different events: finding data, finding a translation, and an exception about a page's mapping or permissions. Continue with [how the TLB translates addresses](/en/notes/operating-system/tlb-address-translation/) and [page-fault types, including copy-on-write](/en/notes/operating-system/page-fault-types-and-copy-on-write/).

### Trace a load: a TLB miss without a page fault

Assume virtual page `0x40001000–0x40001FFF` is mapped to a physical frame starting at `0xABC000`, the TLB does not contain the translation, and the requested data line is absent from L1 but present in L2. A load from `0x40001234` follows these steps:

1. **TLB miss:** the CPU has no cached translation for VPN `0x40001`, so hardware walks the page tables.
2. **A valid mapping is found:** the PTE says the page is resident and readable. The offset `0x234` stays unchanged, giving physical address `0xABC234`; the CPU can cache the translation in the TLB.
3. **L1 miss, L2 hit:** the nearby cache does not contain the line for that address, but L2 does. The data is supplied to the instruction and the load continues.

The result is a TLB miss and an L1 cache miss, but no page fault and no storage-device read. If the PTE instead marks the page not present, the page-table walk causes a page fault. The kernel may allocate a new page or load its contents from backing storage, update the mapping, and let the instruction retry; if the address or permissions are invalid, the kernel may reject the access. A small change in mapping state turns an ordinary cache lookup into an exception that requires OS handling.

This is why two code paths with the same number of additions can take different amounts of time. One may read nearby data and benefit from cache; another may access a large region randomly and often wait for memory. Instruction count is one part of performance, not the whole story.

## Branches change the path

A branch changes which instruction the PC selects next. A conditional branch depends on a value or status flag. Modern CPUs predict a likely path to avoid waiting. Correct prediction keeps the pipeline busy; a wrong prediction requires discarding speculative work and fetching from the correct path. The CPU must preserve architectural behavior even when its internal work was speculative.

## From sequential model to pipeline

Fetch, decode, execute, and write-back describe the logical work. A pipeline overlaps those stages across instructions; superscalar and out-of-order CPUs can do even more internally. Dependencies, branches, and resource conflicts can still stall progress. Thus, reading instructions in source order does not tell the whole story of cycles or performance.

## A CPU does not always execute internally in program order

An out-of-order CPU may start a later instruction before an earlier one finishes when the instructions are independent and resources are available. For example, an addition can finish while a load waits for RAM. The CPU must still make the program's architectural behavior correct, often by completing or committing results according to its design rules.

So, source order and the order of work inside the processor are not always the same. Multithreaded programs also need memory-model and synchronization rules to determine when one core can observe another core's changes. This is why concurrency cannot be understood by looking only at source-line order.

## Summary

- The PC determines control flow; instructions read and write architectural state.
- Fetch/decode/execute is a useful model, not the exact schedule of a modern CPU.
- Caches and memory affect data-wait time.
- Pipelines overlap work; hazards can stall it.
- A CPU can execute internally out of order while preserving architectural behavior.

## Check your understanding

**Does each instruction finish fetch through write-back before the next begins?** No. That is the basic model; modern CPUs often overlap and reorder internal work.

**Does the same number of operations imply the same speed?** No. Memory access, branches, caches, parallelism, and other factors matter.

**Can out-of-order execution expose results in the wrong architectural order?** The CPU must preserve architectural behavior, but shared memory between threads still needs appropriate synchronization.

**With `cmpq $12, %rdi` followed by `je .Lequal`, what happens when `RDI=12`?** The comparison sets ZF and the branch is taken, so the addition is skipped and control continues at the label.

**Does an L1 miss mean the CPU must read from RAM?** No. The data may still be found in L2 or a shared cache.

**Does a TLB miss always cause a page fault?** No. On x86-64, hardware can walk the page tables and continue if the mapping is valid; a page fault occurs only when translation finds a mapping or access-permission problem.

## Read next

Next: [CPU pipelines and hazards](/en/notes/operating-system/cpu-pipeline/).

## Sources

- *Inside the Machine*, Chapter 2, sections on the instruction register, program counter, fetch-execute loop, clock, and branches, provides an introductory model for tracing instruction flow.
- The [Intel 64 and IA-32 Architectures Software Developer Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) define `RIP`, x86 instruction length, status flags, and branches; Volume 3A §§5.10.2 and 5.7 describe TLBs and page-fault causes. The [Optimization Reference Manual](https://www.intel.com/content/dam/doc/manual/64-ia-32-architectures-optimization-manual.pdf) describes how specific Intel microarchitectures handle instructions and pipelines.
