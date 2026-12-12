---
title: "Contended mutexes: spin or sleep?"
category: "Operating System"
tags: ["concurrency", "mutex", "spinlock", "futex"]
description: "Follow a mutex from its fast path to a sleeping wait queue, then choose a waiting strategy for the workload."
updated: 2026-10-28
translationKey: "operating-system/lock-implementation-spin-wait"
---

When using a mutex, the contract is simple: once one thread acquires the lock, other threads must wait. The library and operating system choose how that wait happens. An uncontended acquisition may finish with a few atomic operations in user space; when threads contend, the implementation may spin briefly or put them to sleep.

## Why does an ordinary flag fail as a lock?

Suppose a lock uses `flag = 0` for free and `flag = 1` for held. If acquisition reads and writes the flag separately, this interleaving is possible:

| Step | Thread 1 | Thread 2 | `flag` |
| --- | --- | --- | --- |
| 1 | Reads `0` |  | `0` |
| 2 | Paused | Reads `0` | `0` |
| 3 |  | Writes `1`, enters the critical section | `1` |
| 4 | Writes `1`, also enters the critical section |  | `1` |

Both threads enter because “check that the lock is free” and “mark it held” are not one atomic action. The schedule need not be common; its possibility is enough to show that the algorithm is incorrect.

**Test-and-set** combines reading the old value and writing a new value into one atomic operation. The first thread receives `0` and acquires the lock; later threads receive `1` and keep waiting. Compare-and-swap conditionally updates a value only if it still equals the expected value. Load-linked/store-conditional uses a different pair: the store succeeds only if no intervening write changed the loaded location; otherwise the thread retries. Instruction names and exact guarantees vary by architecture, so these explain the mechanism rather than provide ordinary C code for a home-grown lock.

A simple test-and-set spin lock can provide mutual exclusion, but every waiter still repeats an atomic operation on the same location. It burns CPU, creates synchronization traffic between caches, and does not decide which thread gets the lock next. **Atomicity** also does not mean **complete memory ordering**: lock and unlock need suitable acquire/release rules so data in the critical section becomes visible correctly.

## Ticket locks: ordering the waiters

A ticket lock uses `fetch-and-add` to give each thread a distinct place in line. A thread enters the critical section only when its ticket equals the current `turn`; on unlock, the owner advances `turn` so the next thread can proceed. Requests that have received tickets are served in order, instead of letting one thread repeatedly lose a race as it can with test-and-set.

The trade-off is that a ticket lock still spins. All waiters watch the same `turn`, so with many contending CPUs that cache line can still move between them. Queue order improves fairness, but it does not remove CPU cost or guarantee progress if the scheduler does not run the thread whose turn has arrived.

## How a mutex can proceed on Linux

This model helps explain an implementation. It is not a contract requiring every Linux version or library to use these exact steps.

1. **The lock is free:** a thread tries to acquire it atomically. If successful, it enters the critical section without involving the scheduler.
2. **There is contention:** a thread observes that another thread holds the lock. The implementation may spin briefly if the owner is running and could release it soon.
3. **The wait may last longer:** if spinning is unlikely to help, the thread joins a wait queue and yields the CPU. The CPU can run other work instead of having the thread repeatedly read a cache line.
4. **The owner unlocks:** unlock publishes earlier writes according to the mutex's memory-ordering rules. If waiters exist, the implementation wakes one or more under its own policy.
5. **A waiter runs again:** being woken does not mean it already owns the lock. It must try to acquire it again; another thread may have won first.

For example, T0 acquires the lock, updates `balance`, and unlocks. T1 tries while T0 still owns it. If T0 is running and nearly done, a short wait may avoid sleep/wakeup costs. If T0 is descheduled or the critical section takes longer, letting T1 sleep may avoid wasted CPU. The right choice depends on owner state and system load, not just a fixed time threshold.

## How futex connects user space to the kernel

On Linux, a library can use a futex underneath the contended part of a mutex. Most uncontended operations still happen in user space; a futex system call is generally needed only when a thread may have to block or a waiter must be woken. Ordinary applications should use the library mutex rather than call futex directly.

The key property of a wait operation is that **checking the state and putting a thread to sleep must have no gap**. A thread asks the kernel to sleep only if the futex word still equals the value it observed. The kernel checks that value and blocks using a compare-and-block operation ordered with concurrent operations on the same futex word. If the owner changed the state before the waiter slept, the waiter is not lost in an indefinite sleep; it returns to handle the updated state.

This addresses an easy-to-miss bug called a **lost wakeup**. If a waiter has joined a queue but has not slept yet, the owner could unlock and signal during that gap; the waiter might then sleep after the signal has already passed. A park/unpark protocol must record that the thread is about to sleep before it releases the guard protecting the queue. A futex closes the gap by checking the expected value as the thread blocks. In either design, lock state and waiters must be coordinated so a thread cannot miss a signal and then sleep forever.

Some queued locks also **hand ownership directly** to the selected waiter: when a waiter exists, the owner does not make the lock appear free between owners. This prevents a new arrival from cutting ahead of the queued thread. In the book's example, a small spin `guard` protects brief updates to the flag and queue; the thread does not spin throughout the application's critical section. This is an explanatory model, not portable implementation code to copy into an application.

## Spinning, sleeping, and the trade-offs

| Waiting strategy | May help when | Cost or limit |
| --- | --- | --- |
| **Spin** | The owner is running, the critical section is very short, and CPU capacity is available | Burns CPU; many waiters can contend over the same cache line; fairness is not guaranteed by itself |
| **Sleep** | The owner may be descheduled, lock-hold time is unpredictable, or the CPU is overloaded | Enqueue, state transition, wakeup, and rescheduling have costs |
| **Spin then sleep** | A workload has both quick releases and longer waits | Needs an adaptive policy; benefit depends on scheduler, CPU count, priority, and workload |

A mutex may combine all three paths: an atomic fast path, conditional spinning, and then a sleeping slow path. Linux documents its kernel mutex in terms of fast, optimistic-spin, and slow paths. That is a kernel implementation detail, not a promise about POSIX `pthread_mutex_t` or another configuration.

OSTEP also compares `yield` with sleeping. Yield lets a waiter give up the CPU instead of spinning, but with many waiters each can still be scheduled, find the lock held, and yield again; that costs scheduling work and does not provide a fair queue. A sleeping queue wakes a specific waiter, while a **two-phase lock** spins briefly and sleeps if it still cannot acquire the lock. Two phases can help when the lock is likely to be released soon, but the spin duration must fit the workload and owner state.

Figure 28.10 in the book illustrates an uncontended fast path and a futex-backed slow path; that glibc example packs lock state and a waiter count into one integer. It is version-specific teaching code, not a futex contract or a description of current glibc by default.

## Do not confuse correctness with performance

A separate read of a flag followed by a write does not create a lock: T0 and T1 may both read “free” before either writes “held.” This interleaving explains the algorithmic failure; in C, accessing an ordinary flag this way is also a data race, so it cannot be used as a program with a guaranteed result. An atomic read-modify-write operation makes checking and acquiring one indivisible step. But atomic acquisition alone does not finish the job: the program also needs memory-ordering rules so protected data becomes visible correctly across unlock and lock.

When comparing implementations, separate three questions:

- **Correctness:** can more than one thread enter the critical section?
- **Progress:** can a waiter starve indefinitely?
- **Efficiency:** how do CPU time, p95/p99 latency, and throughput change as contention grows?

FIFO order can reduce starvation without automatically increasing throughput. A queue lock may reduce the number of CPUs repeatedly competing over one cache line, at the cost of additional state and logic. Start with a standard mutex; consider a lower-level primitive only when profiling identifies the mutex as a bottleneck and you can check memory ordering, fairness, and behavior on the target system.

## Choosing how to wait

- **POSIX applications:** use `pthread_mutex_t` and let the library choose the fast and slow paths. Do not build a mutex from an ordinary variable or call futex directly unless you are implementing a specialized synchronization runtime.
- **Kernel code:** choose a primitive for the execution context. A mutex can sleep, so use it only in a context that may sleep. A spinlock is for very short regions or contexts that cannot sleep. Exact rules also depend on kernel configuration, especially PREEMPT_RT.
- **Optimization:** measure uncontended and contended cases, including CPU time spent waiting, tail latency, waiter count, and lock-hold-time distribution. One average can hide starvation or lock convoying.

## Summary

- A modern mutex commonly has an atomic fast path and a contended waiting path.
- Spinning can avoid sleep costs when the owner is about to unlock; spinning too long wastes CPU and cache traffic.
- Test-and-set lets one thread win an acquisition; ticket locks add an order for waiters.
- `yield`, sleeping queues, and two-phase locks address wasted spinning in different ways.
- Futex lets the kernel check a state before blocking, preventing a gap that could lose a wakeup.
- A wakeup only gives a waiter a chance to run; it still has to acquire the lock.
- Start with the standard mutex API; use lower-level primitives only after measuring and understanding memory ordering.

## Check your understanding

**T1 wakes after T0 unlocks. Does T1 definitely own the mutex?** No. It is only runnable; T2 may acquire the lock first, so T1 must try again.

**What if the owner is descheduled while T1 spins?** T1 may burn CPU while the owner cannot run and release the lock. This is why conditional spinning and a sleeping path matter.

**Why does futex wait take an expected value?** The kernel blocks only if the state has not changed, closing the gap between checking the lock and sleeping.

**Does a ticket lock solve every fairness and performance problem?** No. It orders tickets, but waiters still spin on `turn`, and the scheduler must run the thread whose turn has arrived.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 28, §§28.1–28.17 (supplied PDF pp. 310–328): the ordinary-flag counterexample, test-and-set, compare-and-swap, load-linked/store-conditional, ticket locks, spin cost, `yield`, sleep/wakeup queues, the lost-wakeup race, futex, and two-phase locks. Instruction names and specific park protocols are presented as historical/architecture examples, not portable APIs.
- [Linux futex(2)](https://man7.org/linux/man-pages/man2/futex.2.html) and [futex(7)](https://man7.org/linux/man-pages/man7/futex.7.html): user-space synchronization, compare-and-block, and when to use the system call.
- [Linux kernel: Generic Mutex Subsystem](https://docs.kernel.org/7.2/locking/mutex-design.html): fast path, optimistic spinning, and slow path in the kernel mutex.
- [Linux kernel: Lock types and their rules](https://docs.kernel.org/locking/locktypes.html): sleeping locks, spinning locks, execution context, and PREEMPT_RT considerations.

## Read next

A mutex protects data invariants. To see how multiple threads update a larger structure, next examine where to place locks around its operations.
