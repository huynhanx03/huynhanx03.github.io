---
title: "Cache Coherence Across Multiple Cores"
category: "Operating System"
tags: ["cpu", "cache coherence", "multiprocessor", "memory model"]
description: "Understand cache-line ownership, invalidation, false sharing, and the difference between coherence and consistency."
sources:
  - title: "C++ draft: Order and consistency"
    url: "https://eel.is/c%2B%2Bdraft/atomics.order"
updated: 2026-10-30
translationKey: "operating-system/cpu-cache-coherence-multiprocessor"
---

Each CPU core may hold a copy of data in its own cache. If core 0 writes to an address that core 1 has cached, the copies need coordination so core 1 does not keep reading an old value. Cache coherence tracks ownership and state for a **cache line**—a region of multiple bytes—so cores maintain a consistent view of writes to the same address.

## Follow one write through an invalidate protocol

Suppose two core caches both hold the line containing `x=0`. When core 0 writes `x=1`, a **write-invalidate** protocol requires other copies to lose their readable state; core 0 obtains write ownership. Core 1 must fetch the new data from the cache/memory system when it next reads `x`, and both cores may then hold clean copies. If core 1 writes `x=2`, it requests write ownership and invalidates core 0's readable copy.

| Step | Core 0 | Core 1 | What happens? |
| --- | --- | --- | --- |
| Initially | has `x=0` | has `x=0` | Both hold readable copies |
| Core 0 writes `x=1` | has write ownership and the new value | copy is invalidated | Core 0 can write locally |
| Core 1 reads `x` | `x=1` | receives `x=1` | Coherence retrieves the latest value |
| Core 1 writes `x=2` | readable copy is invalidated | has write ownership and `x=2` | Write ownership moves to core 1 |

This is a conceptual trace, not a fixed set of state names or messages for one CPU. A **write-update** protocol may broadcast the new value to update readable copies rather than invalidate them. Invalidation avoids repeatedly sending data to readers that may not need it; updates can help when many cores will read, but every write creates traffic. Write-back caches make the problem harder: main memory may still contain an old value while the new value lives in a cache with write ownership, so the protocol must know where to obtain the latest data. MESI-like protocols are a familiar family of models; states and data-transfer details depend on the architecture.

## False sharing

Coherence operates on cache lines, not individual variables. Suppose `workerA` increments `countA`, while `workerB` increments `countB`; the variables are independent but occupy the same line. Whenever one core writes its variable, it still needs ownership of the whole line and may invalidate the other core's copy. The line can bounce between cores even though the program does not logically share the two variables: this is **false sharing**.

False sharing does not automatically create a data race; the separate variables can still be updated correctly. The problem is performance cost. Padding/alignment or per-core partitioning may reduce line transfers, but increases memory use, can waste cache, and depends on line size and architecture. Measure the workload and confirm line contention before changing the layout.

## Coherence differs from memory consistency

Coherence helps cores agree on writes to the same address. Memory consistency also defines ordering relationships across operations on different addresses. For example, with two `std::atomic<int>` values initially set to zero, thread A can store `x=1` and then `y=1` using `memory_order_relaxed`; if thread B reads `y=1`, it may still read `x=0`. Each atomic is coherent on its own, but relaxed operations do not synchronize the two stores. If B reads `y` with acquire and that load takes its value from A's release store, the synchronization can make A's earlier write to `x` visible to B ([C++ draft](https://eel.is/c%2B%2Bdraft/atomics.order)). Coherence alone therefore cannot replace a lock or appropriately ordered atomics when publishing a group of state.

## Coherence does not make a multi-step operation atomic

Suppose a linked list starts with `head=A` and `A.next=B`. Two threads call `List_Pop` without a lock:

1. Both read `head` and keep `tmp=A` in a private variable.
2. Both read A's value.
3. Thread 1 stores `head=B`; thread 2 also stores `head=B`.
4. Both may return A's value; one thread may free A while the other still uses it.

Coherence can coordinate the two writes to `head`, but it does not combine the whole read–compute–write–free sequence into an indivisible operation. A mutex protects the operation's invariant. A lock-free design needs carefully designed atomic operations and a memory-reclamation rule; merely making `head` atomic does not solve node lifetime.

## Scalability and traffic

A global counter may serialize through cache-line ownership even when increments are atomic. Sharding a counter reduces write sharing, then results can be combined later. Lock-free algorithms also generate coherence traffic; they do not eliminate hardware contention.

## Summary

- Coherence coordinates cache lines for the same address across cores.
- Invalidation and ownership transfers move lines between cores; write-update is another option.
- False sharing occurs when independent variables occupy the same line.
- Coherence does not make a multi-step operation atomic.
- Coherence does not replace memory-order synchronization.
- Sharding reduces hot-line contention but requires aggregation and consistency.

## Check your understanding

**Does a coherent cache mean every thread immediately sees every write in source-code order?** No; the memory model and synchronization still matter.

**Is false sharing a race condition?** Not necessarily; the code can be correct but slow.

**Does atomic increment avoid coherence traffic?** No; it still needs ownership of the line.

**Can two threads pop the same list head even if the cache is coherent?** Yes. Coherence coordinates each address's value; a mutex or a correct concurrent algorithm must protect the list operation's invariant.

**Can `countA` and `countB` false-share if no thread ever reads the other counter?** Yes. If two cores write different bytes or words on one cache line, line ownership can still bounce between them.

## Further reading

Connect this to [Atomic Operations and Memory Ordering](/en/notes/operating-system/atomic-operations-memory-order/) and multicore scheduling.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 10 §§10.1–10.2: cache locality, bus-based coherence, snooping/invalidate/update, write-back, and the example of two CPUs modifying a list head where coherence does not replace mutual exclusion.
- [C++ draft: Order and consistency](https://eel.is/c%2B%2Bdraft/atomics.order): release/acquire and memory ordering in the two-atomic example.
