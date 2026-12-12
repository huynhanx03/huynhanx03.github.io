---
title: "Multiprocessor scheduling: coherence, affinity, and load balance"
category: "Operating System"
tags: ["scheduling", "multiprocessor", "cpu affinity", "cache coherence"]
description: "Understand why multiple cores introduce cache and lock contention, load imbalance, and tradeoffs between a global queue and per-CPU run queues."
updated: 2026-10-29
translationKey: "operating-system/multiprocessor-scheduling"
---

On a single-core machine, the scheduler chooses **which task runs next**. On a multicore machine, it must also decide **which CPU runs it**. Spreading work evenly can move a task away from data that is warm in a cache. Keeping every task in place can leave one CPU overloaded while another sits idle.

To understand the choice, separate three questions that are easy to conflate:

1. How do cores see shared data consistently?
2. How do we stop two threads from modifying a shared structure incorrectly?
3. How do we distribute work across CPUs without paying too much for synchronization and lost locality?

## Cache coherence keeps data copies consistent

Each CPU commonly has private caches so it does not need to fetch from slower RAM on every access. If a program reuses data, a cache benefits from **temporal locality**; if it reads nearby addresses, it benefits from **spatial locality**. That is one reason a task can run faster when it returns to the CPU that handled it recently.

Now consider two cores that can both access address `x`:

1. CPU 0 reads `x = 5`; the value enters CPU 0's cache.
2. CPU 0 writes `x = 9`; its cache has the new value while another copy might still contain `5`.
3. The task moves to CPU 1 and reads `x`.

If CPU 1 uses the stale copy, the same shared memory location appears to have two values. Hardware handles this layer with a **cache-coherence protocol**. Caches track ownership and copies of cache lines; mechanisms such as bus snooping can detect a write and invalidate another core's copy or update it. With a write-back cache, a recent write may remain in cache instead of immediately reaching RAM, which makes coherence coordination more complex. Protocol details depend on the architecture, but the goal is a consistent view of shared memory across cores.

Coherence does **not** make every sequence of program instructions atomic. It helps cores avoid reading an obsolete copy of the same location indefinitely; it does not guarantee that a multi-step operation finishes before another thread runs.

## Coherence does not replace a lock

Suppose a linked list has `head` pointing to `A`, followed by `B`. A function that removes the first item might look like this:

```text
List_Pop():
    tmp   = head
    value = tmp.value
    head  = tmp.next
    free(tmp)
    return value
```

If T1 and T2 call it concurrently, one valid interleaving is:

| Step | T1 | T2 | `head` |
| --- | --- | --- | --- |
| 1 | read `head` → `A` |  | `A` |
| 2 |  | read `head` → `A` | `A` |
| 3 | read `A.value` | read `A.value` | `A` |
| 4 | write `head = A.next` |  | `B` |
| 5 |  | write `head = A.next` | `B` |
| 6 | free `A`, return its value | free `A`, return the same value | `B` |

The bug is not necessarily caused by T2 reading a stale cache copy. Both cores can observe the writes to `head` correctly, yet both `pop` calls still remove `A`; the program can return the same item twice or free the same allocation twice. **Cache coherence keeps data copies consistent; a lock provides mutual exclusion for the whole operation that needs protection.** Lock-free structures are possible, but coordinating multi-step updates atomically is harder and only works when the design meets the required guarantees; they are not a free way to remove locks.

Putting a lock around the function serializes `pop` calls and restores correctness. The tradeoff is that many CPUs accessing the same shared structure must compete for the lock. More cores do not guarantee more throughput: lock waiting and lock-management costs can consume the available parallelism.

## Cache affinity is locality, not correctness

After a task runs on CPU 0, its data and recently translated addresses may remain in a cache or TLB near that CPU. If the scheduler moves it to CPU 1, virtual memory and coherence can keep execution correct, but CPU 1 may need to fetch data again or obtain ownership of cache lines. Preferring the old CPU when useful is called **cache affinity**.

Affinity is a performance preference, not an absolute guarantee or a lock. **CPU affinity** usually means the set of CPUs on which a task is allowed to run; within that set, a scheduler may prefer a familiar CPU. Pinning every worker to one core can preserve warm cache state but can also turn that core into a bottleneck.

Do not conflate cache locality with **NUMA locality**. Cache locality concerns which core has data in its cache; NUMA locality concerns which memory region is close to which node or socket. A task can be affected by both, and migration between sockets can change both CPU placement and RAM access cost.

## A single global queue is simple but hard to scale

**Single-queue multiprocessor scheduling (SQMS)** puts all ready tasks in one shared queue. Every CPU takes the next task from it. If the policy needs to select the best jobs, the scheduler can inspect one list instead of comparing several queues.

The first weakness is that every CPU modifies the same queue. A lock makes queue access correct, but one lock becomes a contention point as the number of CPUs grows. The second weakness is that tasks can change CPUs often. With queue `A → B → C → D → E` and four CPUs running Round Robin, the turns might look like this:

| Turn | CPU 0 | CPU 1 | CPU 2 | CPU 3 |
| --- | --- | --- | --- | --- |
| 1 | A | B | C | D |
| 2 | E | A | B | C |
| 3 | D | E | A | B |

A–D keep rotating among cores, and their warm data has to follow. The scheduler could add affinity so A, B, C, and D stay on their original CPUs and only E moves to fill an open slot. The cost is a more complicated policy for maintaining affinity and fairness.

SQMS is therefore easy to reason about and draws from a common pool of work, but lock contention limits scalability while frequent CPU changes hurt locality.

## Per-CPU queues scale better but can become imbalanced

**Multi-queue multiprocessor scheduling (MQMS)** commonly gives each CPU its own run queue. A placement heuristic assigns each ready task to a queue—for example, randomly or to a shorter queue—and each CPU then chooses from its queue, for example using Round Robin. Initial placement alone cannot prevent imbalance as tasks finish or new work arrives.

With two CPUs and four tasks, the queues might be:

```text
Q0: A → C       Q1: B → D
```

Each CPU can run its queue without locking one global queue on every turn. Tasks also tend to stay on the same CPU, so cache affinity comes naturally. But the initial placement can now create an imbalance.

Suppose C finishes, leaving `Q0: A` and `Q1: B → D`. CPU 0 runs A continuously; CPU 1 splits time between B and D. Measured against the total capacity of both CPUs, A receives 50% of the machine's CPU time, B receives 25%, and D receives 25%. That may not be the intended split even though each queue is following Round Robin correctly.

If A finishes too, Q0 is empty while Q1 still contains B and D. CPU 0 is idle although work remains on CPU 1. This is **load imbalance**: ready work is not distributed evenly across CPUs that could execute it.

## Migration and work stealing correct imbalance at a cost

The kernel can **migrate** a task from a busy queue to an idle CPU. If moving one task fills an otherwise idle CPU, the choice is fairly clear. If one queue remains busier, a single move may only make things balanced for a moment.

One approach is **work stealing**. A queue with little work (the source) occasionally checks a busier queue (the target) and takes one or more tasks if the difference crosses a threshold. The checking frequency and threshold are policy choices:

- Checking too often adds queue-search, synchronization, and migration costs.
- Checking too rarely lets idle or overloaded CPUs persist longer.
- Moving a task can improve CPU utilization while losing cache or NUMA locality.

There is no threshold that works for every workload. A scheduler balances the benefit of using more CPUs against migration costs and local state. That is why per-CPU queues need load balancing alongside them.

## Three Linux schedulers in the book's edition

*Operating Systems: Three Easy Pieces* records a snapshot of Linux from the time it was written: there was no single multiprocessor-scheduling choice accepted across the Linux community; O(1) and CFS used multiple queues, while BFS used one. These historical examples show that multiple organizations and policies were tried; they do not claim that those names and details still describe Linux today.

The schedulers also differ in how they divide CPU time. O(1) changes process priorities over time, much like the MLFQ idea, then favors higher-priority processes; responsiveness for interactive programs is an explicit goal. CFS takes a deterministic proportional-share approach. BFS also divides CPU proportionally, but the book's version describes BFS as using EEVDF. This shows that “one queue or many queues” describes organization; it does not by itself determine whether a scheduler favors responsiveness, fairness, or throughput.

## Linux fair scheduling today

Linux's current fair-scheduler documentation describes EEVDF: it tracks each runnable task's virtual run time and lag, then chooses an eligible task with the earliest virtual deadline. A task that has received less than its fair share can become eligible sooner; a requested shorter slice can improve responsiveness for latency-sensitive work. This is a current policy layered on top of the same multicore problems discussed above: queue placement, CPU affinity, contention, locality, and load balancing. Although EEVDF also appears in the book's discussion of BFS, the two descriptions should not be assumed to refer to the same implementation.

The exact scheduler behavior depends on kernel version, scheduling class, task policy, and machine configuration. Use the official documentation for the kernel you are studying; do not infer every implementation detail from the general queue model or the source book.

## A checklist for analyzing a multicore program

When a program does not speed up as expected, ask in order:

1. **Is there parallel work to run?** If only one thread is runnable, extra CPUs cannot create more work.
2. **Do threads contend over data or locks?** Coherence does not solve races at the operation level.
3. **Are queues shared or private?** A shared queue can contend on a lock; private queues can become imbalanced.
4. **Does each task stay near its data?** Cache and NUMA locality affect performance, not correctness.
5. **Does migration solve enough of the bottleneck to justify its cost?** Measure the real workload instead of enabling affinity or frequent balancing by intuition.

Serial work, lock contention, and memory bandwidth also explain why the core count does not translate directly into the same speedup. Amdahl's law estimates the limit imposed by serial work; a profiler trace helps locate where the actual program waits.

## Check your understanding

**T1 and T2 both see the newest value of `head`; does that guarantee two `pop` calls remove different nodes?** No. Coherence does not turn the read–update–free sequence into one atomic operation. Both threads can read A before either completes; use a lock or a correctly designed lock-free structure.

**Why can SQMS lose performance as CPUs are added even when the queue always has work?** CPUs contend on the shared queue lock, and tasks can move between cores, increasing synchronization costs and reducing cache affinity.

**If one private queue is empty and another has two tasks, does stealing one task solve the problem once and for all?** One steal can balance the current state, but arrivals and completions keep changing it. Checking too often costs time; checking too rarely lets imbalance last.

**Is pinning every task to the CPU where it last ran always better?** No. It can preserve locality but overload one CPU while another is idle. Pinning is useful only after measuring the workload and considering the machine topology.

## Further reading and sources

Continue with [locks and mutexes](/en/notes/operating-system/locks-and-mutexes/) to study how to protect shared data, then [NUMA](/en/notes/operating-system/numa-memory-locality/) to analyze RAM placement across nodes. In the book, this is *Operating Systems: Three Easy Pieces*, chapter 10, “Multiprocessor Scheduling (Advanced),” PDF pages 117–126; the cache, linked-list race, SQMS, MQMS, and work-stealing diagrams and traces appear in Figures 10.1–10.3 and on PDF pages 122–125.

For current Linux fair scheduling, see the [Linux kernel's EEVDF documentation](https://docs.kernel.org/scheduler/sched-eevdf.html). Check the documentation for the target kernel and scheduling policy when implementation details matter.
