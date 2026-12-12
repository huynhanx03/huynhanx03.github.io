---
title: "Modern CPU Architecture: ISA, Microarchitecture, and Performance"
category: "Operating System"
tags: ["cpu", "isa", "microarchitecture", "performance"]
description: "Separate the ISA from how a CPU implements it, then reason about performance through latency, throughput, parallelism, and workload."
updated: 2026-10-30
sources:
  - title: "Inside the Machine, Chapters 8 and 12: processor back ends and SIMD"
    url: "https://nostarch.com/insidemachine"
  - title: "Intel 64 and IA-32 Architectures Optimization"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html"
  - title: "AMD Software Optimization Guide for the Zen 5 Microarchitecture"
    url: "https://docs.amd.com/v/u/en-US/58455_1.00"
  - title: "Arm A-Profile Architecture Developments 2026"
    url: "https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026"
translationKey: "operating-system/cpu-architecture-evolution"
---

A CPU is not simply “fast” or “slow.” Software makes requests through an ISA; hardware decides how to execute them; and the workload determines which resource becomes the bottleneck. Understanding these layers helps us read specifications correctly and avoid confusing clock speed with real performance.

## ISA, microarchitecture, and product

The **ISA** is the contract software relies on: instructions, visible registers, memory-access rules, exceptions, and other architectural requirements. The **microarchitecture** is the internal design that implements this contract: pipelines, predictors, caches, execution units, and schedulers. A **product** is a particular configuration, such as core count, cache capacity, power limits, and enabled features.

A program compiled for an ISA can run on multiple CPUs that support it, but its speed can differ because their microarchitectures and configurations differ. Conversely, a program may not run even when the ISAs are related if the ABI, executable format, operating system, or libraries do not match.

## An example from the book: same goal, different architectures

*Inside the Machine* contrasts the PowerPC/AltiVec G4e with the x86/SSE Pentium 4. It describes the G4e as “wide and shallow,” with more independent execution resources, while the Pentium 4 is “narrow and deep,” relying more on a deep pipeline, high clock rate, and fast data supply. This is not a test that proves PowerPC or x86 is always faster; the processors implement different ISAs, and results depend on the workload.

Later chapters also show that CPUs in the x86 family can substantially change their vector datapaths and internal throughput across microarchitectures. The G4e, Pentium 4, and Core examples belong to a specific historical period. Their value is to show that an ISA does not determine the whole design; do not use the book's pipeline counts, latencies, or benchmark results as specifications for today's CPUs.

## Latency is not throughput

**Latency** is how long one operation takes to produce a result. **Throughput** is how quickly a system can accept or complete many independent operations. A multiply may take several cycles to produce a result while the execution unit still accepts another multiply every cycle.

If A must wait for B, and B must then wait for C, the chain is limited by latency. If many calculations are independent, the CPU can overlap them to use its throughput. The same instruction may therefore fit workloads with many independent elements but provide little benefit to a sequential dependency chain.

## CPUs exploit parallelism at several levels

Modern CPUs look for work at multiple levels:

- **Instruction-level parallelism:** execute independent instructions together or overlap their waiting time.
- **Data-level parallelism:** apply an operation to several elements with vector instructions.
- **Thread-level parallelism:** run threads on multiple cores.

These forms require software to provide enough independent work. Dependencies, hard-to-predict branches, cache misses, memory bandwidth, synchronization, and power limits can all leave a core waiting. More cores or wider vectors do not turn a dependent sequence into parallel work.

Some CPUs combine core types with different performance and energy characteristics. The operating system and runtime must place threads according to latency, throughput, and power needs; a benchmark should state the system and scheduling policy it uses.

## An ISA is not a CPU ranking

Names such as x86-64, AArch64, and RISC-V describe instruction contracts; they do not directly tell us how many pipelines a CPU has or how quickly it runs an application. An ISA can add extensions; software must check CPU features or use a compiler/runtime to select a suitable code path. Different implementations can have different latency and throughput for the same instruction.

CISC/RISC labels help explain ISA structure, but they are not enough to compare performance. The compiler, microarchitecture, memory system, and workload all contribute to the result.

## Reading specifications and benchmarks

A higher clock rate means more cycles per second; it does not tell us how much work completes in each cycle. A rough view is:

**CPU time ≈ number of cycles × time per cycle**

Cycle count depends on instructions, data dependencies, cache misses, branches, and execution resources. A fair comparison runs the same workload and data with the same compiler and flags; records temperature, power limits, and boost policy; measures several times; and reports the latency or throughput that matters.

## Check your understanding

**Will two CPUs that support the same ISA run an application equally fast?** No. Their microarchitecture, caches, core count, power limits, and workload differ.

**Does high throughput mean one calculation returns quickly?** No. Check the latency along that dependency.

**Will adding cores speed up a single-threaded program?** Usually not, unless the software or runtime can divide the work.

## Sources

Book scope: *Inside the Machine*, Chapters 8 and 12, uses the G4e, Pentium 4, and Core as examples of how execution resources, pipeline depth, vector datapaths, clock rate, and bandwidth combine to affect performance. These are historical microarchitectures; the note uses them to explain principles, not to compare current products. Intel and AMD guides describe behavior for specific processor families; Arm's article illustrates that an ISA continues to evolve. Vendor documentation cannot replace a benchmark on the workload that matters.


- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html): optimization guidance and CPU-specific latency/throughput data.
- [AMD Software Optimization Guide for the Zen 5 Microarchitecture](https://docs.amd.com/v/u/en-US/58455_1.00): behavior and optimization for a specific processor family.
- [Arm A-Profile Architecture Developments 2026](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026): how an ISA continues to evolve with workloads, performance, efficiency, and security needs.
- See also [CPU pipeline](/en/notes/operating-system/cpu-pipeline/) and [superscalar, out-of-order execution](/en/notes/operating-system/superscalar-out-of-order-execution/).
