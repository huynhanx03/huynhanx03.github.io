---
title: "Cache Coherence and False Sharing"
category: "Operating System"
tags: ["computer-architecture", "cache", "multiprocessor"]
description: "Follow a cache line across cores, understand why false sharing slows programs, and learn how to investigate it."
sources:
  - title: "A Primer on Memory Consistency and Cache Coherence, 2nd edition"
    url: "https://pages.cs.wisc.edu/~markhill/papers/primer2020_2nd_edition.pdf"
  - title: "Linux kernel documentation: False Sharing"
    url: "https://docs.kernel.org/kernel-hacking/false-sharing.html"
updated: 2026-10-30
translationKey: "operating-system/cache-coherence-false-sharing"
---

## Why does a cache need a coordination protocol?

Private caches let each core read nearby data instead of going to RAM every time. But if two cores hold copies and one writes, the other core's copy may be stale. The system needs rules that determine which core may write and when another copy must be invalidated.

Coherence protocols usually manage a **cache line**—a block of bytes transferred between a cache and memory—not each source-level variable. Line size depends on the processor. Sixty-four bytes is common as an example, but it is not a rule for every machine.

Coherence can be understood through two complementary invariants:

- **Single-writer, multiple-readers (SWMR):** at any moment, either one core has permission to read/write, or several cores have permission to read only. A core cannot write the same coherence data while another core reads or writes it.
- **Data-value invariant:** when permission moves from a writing epoch to a new reading epoch, readers receive the value of the most recent write, not an older copy.

These are conceptual invariants, not the name of one specific protocol. The primer states permissions per memory location, while hardware commonly coordinates at cache-block granularity; line size depends on the processor. Real protocols have additional states, transient states, and implementation-specific coordination mechanisms.

## Trace a simplified MSI protocol

MSI is a three-state model that makes ownership changes visible. It does not claim that a particular CPU uses exactly these three states.

| State | Meaning in this model |
| --- | --- |
| `M` — Modified | The core has the only valid copy and may write it; RAM may hold an older value. |
| `S` — Shared | The core has a valid read-only copy; several cores may hold this state. |
| `I` — Invalid | The copy cannot be used; the next read must obtain a valid line. |

Suppose `x = 0` and `x` is in line `L`.

1. Core 0 reads `x`. It fetches `L` and keeps a readable copy: `C0:S`, `C1:I`.
2. Core 1 also reads `x`. Both read copies are valid: `C0:S`, `C1:S`.
3. Core 0 wants to write `x = 1`. A shared `S` copy alone is not enough to write. Core 0 requests write permission; the protocol invalidates core 1's `S` copy. Once permission is granted, the states are `C0:M`, `C1:I`, and core 0 can complete the store in this model.
4. Core 1 reads `x` again. Its copy is `I`, so the load misses in its cache. Core 1 requests the line; the current holder supplies or coordinates the latest data. In simplified MSI, once both cores read again, the states return to `C0:S`, `C1:S`, and core 1 reads `1`.

If a line is `M`, RAM may still contain the old value because write-back has not happened yet. “Gets the latest value” does not mean every store immediately reaches RAM: the new data may move directly between caches or through a coordinating point in the system.

A real protocol may use snooping or a directory, additional states such as `E` or `O`, and transient states while requests are in flight. Details vary, but managing read/write permission and preventing stale copies from being used are the central ideas. See [Cache Coherence Across Multiple Cores](/en/notes/operating-system/cpu-cache-coherence-multiprocessor/) to connect this invariant to coherence and memory consistency.

## Why can two separate variables still bounce a cache line?

Suppose `worker_a_count` and `worker_b_count` are independent variables, but both occupy line `L`:

- Core 0 repeatedly increments `worker_a_count`.
- Core 1 repeatedly increments `worker_b_count`.
- Each core needs write permission for the **whole line**. When core 0 gets ownership, core 1's copy may be invalidated; when core 1 writes next, the line must transfer back.

The threads do not access the same variable, so this is not automatically a data race. Still, they generate coherence traffic as if they were contending over shared data. This is **false sharing**: sharing at cache-line granularity without logical sharing between the variables.

Contrast **true sharing**: if both cores update the same counter, the data itself is logically shared. Moving two variables to separate lines can address false sharing; it cannot remove contention on one global counter. A global counter still needs an atomic operation or lock for correctness, while per-core or per-thread sharding can reduce the hotspot before results are combined.

False sharing hurts when several conditions coincide: data occupies the same line, multiple cores access it concurrently, and at least one access is a write. Merely seeing two fields next to each other in a structure is not enough to conclude that the program is slow.

## Find and reduce false sharing

First measure a representative workload. On Linux, `perf c2c` helps find lines with heavy cache-to-cache traffic; the kernel documentation shows how to record and inspect a report. `pahole` can show field offsets and how a structure is laid out. Interpret results together with stack traces, workload type, and the actual binary layout.

If an independent hot line is confirmed, you can:

- place fields written concurrently in separate regions or cache lines;
- use padding or alignment appropriate for the platform;
- keep counters local to a thread or core, then combine them in batches.

These approaches trade memory and cache footprint. A larger structure may require more lines, increase TLB pressure, or create a new false-sharing hotspot elsewhere. Measure before and after on the workload that matters. Atomics do not eliminate coherence traffic: an atomic operation still needs the protocol to grant permission to the line containing it.

## Hardware can also reduce false sharing

Padding and separating fields are software techniques. At the hardware level, the architecture primer analyzes **sub-block coherence**: divide a cache block into smaller regions and track permission state for each region. Two cores that modify different regions of one block can then interfere less; in exchange, the processor needs extra state and a more complex protocol.

Another approach predicts that an invalidation happened only because of false sharing, then lets a core use its existing data speculatively while it waits for permission. A correct prediction can hide latency, but it does not reduce coherence traffic on the interconnect; a wrong prediction also needs recovery. These are hardware design options analyzed in the primer, not features that an application can enable on any CPU.

## Coherence is not memory ordering

Coherence coordinates copies of the same address or line. Memory consistency/ordering defines which orderings of operations at different addresses are allowed to be observed. A coherent line does not turn multiple stores into one atomic publication, nor does it guarantee that every core observes them in the desired order.

If a producer must publish data to a consumer, use synchronization with the appropriate semantics—for example, a lock or a correctly paired release/acquire operation. Coherence does not replace the memory model; see [Acquire/Release and Happens-Before](/en/notes/operating-system/memory-ordering-acquire-release/).

## Check your understanding with a new situation

Two workers write independent fields in the same cache line. We then align each field so it occupies a different line. What may change, and what must not be inferred?

**Answer:** If false sharing was the cause, each core may need to acquire ownership of a line modified less often by the other core, so cache-to-cache transfers may fall. This does not guarantee a speedup: another bottleneck may dominate, the footprint may grow, or the new layout may create a different hotspot. It also does not make access to one shared variable safe; correctness still needs the right atomic operation or lock. Measure the same workload again to test the hypothesis.

## Sources and scope

*A Primer on Memory Consistency and Cache Coherence*, second edition, §§2.4.1–2.4.2 presents SWMR, the data-value invariant, and coherence granularity; §9.2.2 analyzes two hardware approaches to mitigating false sharing. The MSI protocol here is a three-state teaching model, not a claim about a specific CPU. Linux documentation supports the practical `perf c2c`/`pahole` workflow and layout trade-offs; cache-line size and measured results must come from the platform in use.

## Further reading

- [Cache Coherence Across Multiple Cores](/en/notes/operating-system/cpu-cache-coherence-multiprocessor/): coherence invariants and how they differ from consistency.
- [Acquire/Release and Happens-Before](/en/notes/operating-system/memory-ordering-acquire-release/): publishing data between threads.
- [Linux kernel: False Sharing](https://docs.kernel.org/kernel-hacking/false-sharing.html): conditions that cause false sharing and the `perf c2c` tool.
- [A Primer on Memory Consistency and Cache Coherence](https://pages.cs.wisc.edu/~markhill/papers/primer2020_2nd_edition.pdf), the Coherence Basics, Coherence Protocols, and Snooping Coherence Protocols chapters.
