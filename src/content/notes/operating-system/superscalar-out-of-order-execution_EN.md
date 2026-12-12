---
title: "Superscalar and Out-of-Order Execution"
category: "Operating System"
tags: ["cpu", "superscalar", "out-of-order", "performance"]
description: "Follow dependencies, register renaming, the instruction window, and how a CPU finds independent work."
updated: 2026-10-29
translationKey: "operating-system/superscalar-out-of-order-execution"
---

A program is written in an order, but not every instruction needs the result of the instruction immediately before it. A **superscalar** CPU finds independent instructions to send to multiple execution units; an **out-of-order** CPU can also let a ready instruction run while an older one waits. The goal is to keep hardware busy while preserving the result the program expects from the architectural instruction order.

## Find independent instructions

Consider these calculations:

    A: R3 = R1 + R2
    B: R6 = R4 + R5
    C: R7 = R3 * 2

B and A are independent, so they can overlap if enough resources are available. C needs the value produced by A in R3 and must wait for A. A CPU cannot remove a true data dependency by adding more ALUs.

It helps to distinguish three relationships:

- **RAW (read after write):** a later instruction reads a value produced by an earlier instruction. This is a true dependency.
- **WAR (write after read):** a later instruction writes a register name that an earlier instruction still needs to read.
- **WAW (write after write):** two instructions write the same register name, and the final value must be preserved.

WAR and WAW may be conflicts caused by reusing a register name; they do not necessarily mean the calculations depend on one another.

## Register renaming removes false dependencies

A CPU can map architectural register names to internal physical registers. Each write creates a new destination version. A read keeps a reference to the version it needs; a later write does not overwrite data an earlier instruction still needs to read. This removes many false WAR/WAW dependencies, but RAW still has to wait for the correct result.

Imagine R3 initially holds an old value. Instruction A reads R3 and creates a new version; a younger instruction that writes R3 receives a different physical register. A can still read the old version, while instructions after the write use the new version. When retirement follows program order, the program still sees R3 receive its final value according to the ISA rules.

## From decode to retirement

A CPU may organize work into these broad stages:

1. **Fetch/decode:** retrieve instructions and decode them into internal operations.
2. **Rename/dispatch:** assign sources and destinations to physical-register versions and place operations in the instruction window.
3. **Issue/execute:** select an operation whose operands are ready and whose execution resource is available.
4. **Complete:** record the result when the operation finishes.
5. **Retire:** publish the result in program order.

Implementations may combine or split stages and use different structures. One instruction may also produce multiple internal operations, so “instructions per cycle” and “operations per cycle” are not always the same unit.

### Different instructions may need different execution units

Superscalar does not simply mean adding another identical ALU. The front end may fetch and decode several instructions, while the back end sends them to suitable execution units. The map below is a conceptual guide to the work; unit names and how they are combined vary across ISAs and CPUs.

| Work in the model | Execution unit commonly used to explain it | Role |
| --- | --- | --- |
| Integer addition or logic on scalar integers | Integer unit (IU), often called an integer ALU | Computes integers and bit operations such as AND, OR, XOR, and shifts |
| Scalar floating-point calculation | Floating-point unit (FPU) | Performs floating-point operations, which use representations and rules different from integers |
| Reading or writing memory | Load-store unit (LSU) | Computes an effective address and coordinates loads/stores; some CPUs have a separate address-generation unit |
| Conditional or unconditional branch | Branch execution unit (BEU) in the book's model | Checks a condition and determines the next control-flow path |
| Operations on multiple integer or floating-point lanes | Vector/SIMD unit where supported | Applies one instruction to multiple elements; the [SIMD note](/en/notes/operating-system/simd-data-parallelism/) explains how data is divided into lanes |

In this chapter's terminology, **ALU** is a general name for circuitry that executes arithmetic or logical operations; IU and FPU distinguish types by data. Do not read the table as a fixed diagram for every chip: a CPU may have several units of one type, combine functions, split a unit across pipelines, or translate one instruction into multiple micro-operations.

### The dispatcher cannot use both ALUs for every pair

In the DLW-2 model, **dispatch** logic examines two fetched instructions and decides whether they can run in the same cycle. A and B from the opening example are independent, so the model can send one to each ALU. But A and C cannot run that way: C needs the value of `R3` that A has not produced yet. The dispatcher sends them to the first ALU in program order, and the second ALU may sit idle.

This is the rule of the book's two-ALU model, not how every modern CPU schedules instructions. An out-of-order CPU may find an independent operation farther along in the instruction window; it still cannot let C use `R3` before A produces the value.

We can see resource limits in a short pseudocode sequence:

    I1: R8 = R1 + R2
    I2: F4 = F2 + F3
    I3: R7 = MEM[R5 + 8]
    I4: R9 = R8 + R10

I1 needs an integer unit, I2 needs a floating-point execution path, and I3 needs the load-store path. If they do not depend on one another, the front end is wide enough, and the corresponding units are free, the CPU may overlap some of this work. But I4 must wait for the value of `R8` produced by I1, even if another ALU is idle. Conversely, if a program mostly waits on loads while the LSU path or memory bandwidth is busy, adding an integer ALU does not address the bottleneck. This model explains resource categories; it does not predict how many instructions a particular CPU completes in one cycle.

### Fetching two instructions can still waste a slot

The book's DLW-2 model has two-byte instructions and fetches an adjacent pair, four bytes total, each time. Suppose the pair begins at address `0x100`:

The instructions below use illustrative pseudocode to show addresses and control flow; they are not exact DLW-2 machine code or mnemonics.

| Fetched slot | Address | Instruction | Which path? |
| --- | --- | --- | --- |
| 0 | `0x100` | `if Z=1 goto 0x200` | The branch |
| 1 | `0x102` | `R4 = R4 + 1` | Sequential fall-through |

If the condition sends control to `0x200`, the instruction at `0x102` is not on the correct path; DLW-2 must discard it and redirect fetch to the target. One slot was spent fetching an instruction that provides no useful work on the new path, creating a bubble in this model. Therefore, fetching two instructions per cycle does not mean the back end always receives two useful instructions. On a real CPU, prediction, instruction grouping, and where the branch resolves change the cost; see the [branch-prediction note](/en/notes/operating-system/branch-prediction-and-speculation/).

The **instruction window** holds operations that are waiting or running. The scheduler finds operations with ready operands and a suitable execution unit. If a load is waiting on a cache, an independent addition behind it may run first. If every remaining operation depends on that load, a larger window cannot create independent work.

### Trace a register overwrite

Suppose `R1` initially maps to physical register `P1`, `R2` to `P2`, and so on. Let `R2 = 2`, `R3 = 10`, and `R5 = 1`; a read from `MEM[A]` will return `7` but is waiting on memory:

| Instruction in program order | Version it reads | New destination version |
| --- | --- | --- |
| I1: `R1 = MEM[A]` | address `A` | `R1 → P6` |
| I2: `R4 = R1 + R2` | `P6`, `P2` | `R4 → P7` |
| I3: `R1 = R3 + R5` | `P3`, `P5` | `R1 → P8` |
| I4: `R6 = R1 + R4` | `P8`, `P7` | `R6 → P9` |

When renaming I2, the CPU records that it needs the version of `R1` produced by I1 (`P6`). I3 writes a new version (`P8`) without overwriting `P6`, so I3's addition can finish while I1 is still waiting. This removes the conflict in which I2 reads and I3 writes the same register name (**WAR**). It also lets the two writes to `R1` finish in a different order without changing the final value (**WAW**).

One possible completion schedule is `I3 → I1 → I2 → I4`: I3 writes `11` to `P8`; when the load returns, I1 writes `7` to `P6`, I2 writes `9` to `P7`, and then I4 writes `20` to `P9`. I4 must wait for both `P8` and `P7`, so it reads the correct new version of `R1` and the required value of `R4`. Although I3 completes first, the instructions retire only in the order `I1 → I2 → I3 → I4`; the final architectural value of `R1` is therefore `11`, not I1's older value `7`.

This is an illustrative schedule, not a cycle-count prediction: latency, issue width, and ROB representation vary by processor. Retirement also does not necessarily copy every value into a separate “architectural register file”; in many designs it confirms order and updates the recoverable state mapping.

## The ROB keeps state recoverable

A **reorder buffer (ROB)**, or an equivalent mechanism, tracks operations in program order. Operations may complete out of order, but only operations that reach the head and have no remaining fault can retire. This lets the CPU keep architectural state ordered even when internal execution is out of order.

If an exception or wrong branch prediction occurs, the CPU discards younger operations that have not retired and recovers from a valid architectural point. The ROB does not make a calculation faster; it lets hardware delay publishing results until it knows they can become program state.

## Loads, stores, and memory dependencies

For two memory accesses, the CPU may not know whether they refer to the same address until address calculation finishes. If a younger load runs before an older store and is later found to use the same address, the load may have read stale data. The processor therefore tracks loads and stores in queues, forwards data from a store when conditions allow, or checks again and replays affected work.

This is **memory disambiguation**: predicting or checking whether two accesses alias. It can avoid waiting for a store whose address is unknown but eventually points elsewhere. The exact mechanism depends on the CPU; applications must still follow the ISA and language memory models. Internal out-of-order execution does not mean another thread can observe arbitrary ordering.

## Why does the CPU not run unlimited parallel work?

The ability to exploit parallelism is limited by:

- RAW dependencies and sequential calculation chains.
- Branches that need a result or are mispredicted.
- Cache misses and RAM latency.
- Execution units of the required type, read/write ports, and bandwidth.
- The instruction window, ROB, queues, and power limits.

Adding queues or a wider scheduler costs area, energy, and complexity. If a workload has too few independent operations, more entries may not help much. Check latency and throughput for the instruction, CPU, and data in use; do not treat one vendor peak as the speed of every program.

### Structural hazards: independent work can still compete for resources

Consider two instructions with no dependency between them:

    I1: R8 = R1 + R2
    I2: R9 = R3 + R4

If two ALUs are ready, their arithmetic can run at the same time. But in a simple model with a shared register file, each instruction needs two operand reads and one result write. To serve both instructions simultaneously, that interface must support four reads and two writes over the corresponding interval. If a stage lacks enough ports or bandwidth, one instruction must wait even though there is no data dependency.

This is a **structural hazard**: competition for a resource's capacity, unlike **RAW**, where a later instruction truly needs an earlier result. Read/write ports are the book's teaching model; a modern CPU may organize its physical register files, banks, queues, and forwarding paths differently. More ports cost area and wiring; the book describes register-file area as growing roughly with the square of port count, but that should not be treated as an exact area law for every design. A larger shared file can also take longer to access, so a design may separate integer, floating-point, and vector files to reduce port contention. This is an architectural tradeoff, not a claim that every current CPU uses one specific layout.

So “two independent instructions” means only that neither must wait for the other's result. They still need enough execution units, operand-read capacity, and result bandwidth. When optimizing, identify which stage is saturated; adding an ALU will not help if operand delivery or result bandwidth is the bottleneck.

## Check your understanding

**Can register renaming remove a RAW dependency?** No. The later instruction still needs the correct value produced by the earlier one.

**Does an out-of-order completion immediately become program state?** No. It normally waits until it can retire safely in architectural order.

**Can a CPU let a load pass a store whose address is not yet known?** It may try if the implementation allows it; if aliasing is later detected, dependent work must be corrected or replayed to preserve the right result.

**Will a larger instruction window always improve performance?** No. It helps only when it can find more independent work; dependencies, caches, bandwidth, and execution resources still limit it.

**Can two independent additions always run at the same time?** No. They also need enough ALUs and operand read/write capacity; resource contention may make one wait.

**A workload has many independent loads, while its integer ALUs are usually idle. Will adding another ALU necessarily help?** No. If the load-store unit, cache, or memory bandwidth is saturated, another ALU will not make those reads finish sooner.

**DLW-2 fetches two instructions together, and the first is a taken branch. Are both slots guaranteed to become useful instructions?** No. In the book's model, the sequential instruction in the second slot is discarded because control moves to the branch target; that slot becomes a bubble.

**Can the DLW-2 run the A-then-C pair on both ALUs at once?** No. C reads the `R3` value produced by A, so this is a RAW dependency and the dispatcher must preserve the order.

## Sources

- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia-32-architectures-optimization.html): optimization guidance and CPU-specific latency/throughput data.
- [AMD Software Optimization Guide for the Zen 5 Microarchitecture](https://docs.amd.com/v/u/en-US/58455_1.00): current implementation behavior and code optimization.
- [Intel 64 and IA-32 Architectures Software Developer’s Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html): ISA, memory ordering, and architectural state.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 2, document 356477-050US](https://cdrdv2-public.intel.com/821614/356477-Optimization-Reference-Manual-V2-050.pdf), §§6.8.2.1–6.8.2.2: Intel Atom-specific pipeline and separate-AGU examples; these describe one implementation, not every CPU.
- *Inside the Machine*, Chapter 4, printed pp. 63–78: two-wide fetch and the taken-branch slot discard, scalar/vector data types, specialized execution-unit roles, data hazards, register renaming, structural hazards, and register-file port/latency tradeoffs.
- See also [branch prediction and speculative execution](/en/notes/operating-system/branch-prediction-and-speculation/) and [CPU pipeline](/en/notes/operating-system/cpu-pipeline/).
