---
title: "Priority Inversion and Lock Contention"
category: "Operating System"
tags: ["concurrency", "mutex", "priority inversion"]
description: "Trace priority inversion, understand priority inheritance and ceilings, and choose ways to reduce lock wait time."
updated: 2026-10-30
translationKey: "operating-system/priority-inversion-and-lock-contention"
---

A lock protects a data invariant by allowing only one thread into a critical section at a time. In exchange, a thread that needs the lock may have to wait. On a priority-based system, a high-priority thread can still be indirectly blocked by a low-priority one: this is **priority inversion**.

## Trace the three-thread case

Let L have low priority, M medium priority, and H high priority. All three share one CPU:

1. L acquires mutex M1 and starts updating data.
2. H becomes runnable, needs M1, and blocks until L releases it.
3. M becomes runnable but does not need M1. Since M outranks L, M runs and preempts L.
4. H still has to wait, even though H outranks M: L has not run again to finish its critical section.

| Thread | State | Why |
| --- | --- | --- |
| H | Blocked on M1 | L owns the lock |
| M | Running | It outranks L; H is blocked and not runnable |
| L | Runnable but not selected | M is using the CPU, so L cannot release M1 |

This inversion has no time bound if M can run indefinitely. H does not contend with M for data, yet M delays H by preventing lock owner L from running.

## Priority inheritance

With **priority inheritance (PI)**, when H waits for a lock owned by L, L temporarily receives enough priority to finish the work while holding the lock. L runs ahead of M, releases M1, and returns to its original priority; H acquires the lock and continues.

| Without PI | With PI |
| --- | --- |
| L holds M1 → H waits → M runs for a long time → L releases M1 → H runs | L holds M1 → H waits → L is boosted, releases M1 → H runs → M runs |

If L is itself waiting for another mutex owned by K, PI may propagate along the lock-owner chain so the task blocking H can run. POSIX calls this protocol PTHREAD_PRIO_INHERIT; Linux RT-mutexes also propagate priority through supported lock chains.

PI does not shorten the work inside the critical section. It helps the lock owner get scheduled sooner. If the owner waits on disk, the network, a page fault, or an event with no known bound, H may still be delayed for a long time. The mechanism must also be enabled on the right mutex and supported by the implementation; do not assume an ordinary mutex has PI automatically.

## Priority ceilings

Another protocol is **priority ceiling (PTHREAD_PRIO_PROTECT)**: each mutex is assigned a ceiling based on the threads that may use it; a thread holding the mutex runs at least at that ceiling, even if no thread is currently waiting. This can bound some forms of inversion, but requires knowing the users and setting each lock's ceiling correctly. A wrong configuration can make scheduling unpredictable or cause a lock operation to fail.

PI reacts when a higher-priority waiter appears; a ceiling raises priority when a thread acquires the lock. They have different assumptions and limits, and support depends on the operating system. Do not choose by protocol name alone: check the API on the target platform.

## Measure contention and find the cause

Do not look only at CPU utilization. A thread waiting on a mutex may sleep in a futex, so CPU can be low, or spin, so CPU can be high; either can indicate contention. Collect at least:

- time from requesting a lock until acquiring it;
- lock hold-time distribution and its tail, not only the average;
- contention count, waiter count, and throughput as worker count increases;
- call site, owner thread, CPU/NUMA placement, and I/O timing.

If a critical section contains network/disk I/O, synchronous logging, or uncontrolled code, contention is often a symptom of an overly broad lock scope.

## Reduce lock wait time

- Hold a lock only around the invariant; move I/O, expensive allocation, and independent work outside it.
- Shard data when update regions do not depend on each other.
- Use a reader-writer lock only when its read/write ratio and fairness policy fit; continuous readers can starve a writer.
- Batch operations or let one thread own the data and receive commands through a queue.
- Keep lock order consistent; PI does not solve deadlock.
- Choose spinning or a mutex based on wait duration and whether the owner can be descheduled. Long spinning burns CPU and can make it harder for the owner to run.

## Check your understanding

**Does H share a lock with M?** No. M delays L on the CPU; L owns the lock H needs, so the effect is indirect.

**Does PI make wait time zero?** No. H still waits for L to finish its critical section; under suitable assumptions, PI bounds the extra wait caused by scheduler interference.

**Should every mutex be replaced with a PI lock?** No. Measure the latency requirement, check platform support, and bound the work that can happen while holding the lock.

## Further reading

- [Linux real-time scheduling and its practical limits](../linux-real-time-scheduling-rt/) connects priority and blocking to meeting deadlines.
- [Locks and mutexes](../locks-and-mutexes/) explains ownership, critical sections, and invariants.
- [Robust mutexes and handling owner death](../robust-mutexes-owner-death/) covers abnormal lock-owner termination.

## Sources

- [POSIX Programmer's Manual: pthread_mutexattr_getprotocol(3p)](https://man7.org/linux/man-pages/man3/pthread_mutexattr_getprotocol.3p.html), semantics of PTHREAD_PRIO_INHERIT and PTHREAD_PRIO_PROTECT.
- [Linux kernel: RT-mutex subsystem with PI support](https://docs.kernel.org/locking/rt-mutex.html), inheritance and propagation through a lock chain.
- [Linux kernel: Real-Time Theory of Operation](https://docs.kernel.org/core-api/real-time/theory.html), PI limits and lock handling in PREEMPT_RT.

