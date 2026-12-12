---
title: "Linux Real-Time Scheduling and Its Practical Limits"
category: "Operating System"
tags: ["linux", "scheduler", "realtime"]
description: "Distinguish FIFO, RR, and deadline scheduling; understand budgets, blocking, and what it takes to meet a deadline."
updated: 2026-10-30
translationKey: "operating-system/linux-real-time-scheduling-rt"
---

In a real-time system, the important question is not only “which task runs first?” but “does the work finish before its deadline under the stated conditions?” **Real-time describes a timing requirement; it does not mean absolutely fast.** A slower system that stays within a known bound may meet the requirement better than one that is usually fast but occasionally unpredictable.

## Three policies, three ways to choose work

Linux associates a scheduler policy with each thread. These policies are not interchangeable just because they all involve “priority.”

| Policy | How it chooses work | What must be controlled |
| --- | --- | --- |
| `SCHED_FIFO` | Runs the highest-priority runnable RT thread; equal-priority threads follow a queue, without automatic time slicing. | A thread that does not block, yield, or finish can hold the CPU for a long time. |
| `SCHED_RR` | Like FIFO, but threads at the same RT priority take turns using a quantum. | The quantum rotates only peers; a higher-priority thread can still take the CPU. |
| `SCHED_DEADLINE` | Selects the earliest absolute deadline among deadline tasks; each thread receives a runtime budget in a period. | It needs admission testing, a sound budget, and bounds on lock/I/O waits. |

On Linux, FIFO/RR RT priorities are commonly in the range 1 to 99, with larger numbers meaning higher priority. Deadline scheduling has its own rules and is configured through `sched_setattr`, not by assigning an RT-priority number.

## FIFO and RR in a schedule

Suppose A and B have the same priority and are both runnable. A runs first. With FIFO, A keeps the CPU until it blocks, yields, finishes, or a higher-priority thread preempts it; B does not get an automatic quantum just because it has waited. With RR, when A's quantum expires, A moves to the end of the equal-priority queue and B gets a turn.

Now raise B's priority above A's. Both FIFO and RR allow B to preempt A when B becomes runnable. So “RR is fair” applies only within the same priority group; it does not protect a lower-priority thread from a continuously runnable high-priority RT thread.

```text
Same priority, FIFO:  A ────────────────────────> blocks/yields
                      B waits until then

Same priority, RR:    A ── quantum ──> B ── quantum ──> A ...
```

An infinite loop that never blocks under `SCHED_FIFO` can starve ordinary threads. Limit who may receive RT priority and prepare a recovery path from another console or service. Linux provides resource limits such as `RLIMIT_RTTIME`, but a limit does not fix an algorithm that never yields.

## Runtime, deadline, and period

With `SCHED_DEADLINE`, a task is commonly described by three values:

- **Runtime (R):** CPU time budget for each job.
- **Deadline (D):** time from job release until it must finish.
- **Period (T):** minimum interval or cycle between job releases.

Linux implements this policy with GEDF (Global Earliest Deadline First) and CBS (Constant Bandwidth Server): earlier deadlines take precedence, while CBS keeps each thread within its allocated budget. This is a distinct scheduling policy with higher priority than the other ordinary/RT policies under Linux. The kernel requires `R ≤ D ≤ T`. For example, a control loop released every 10 ms that needs at most 1.2 ms of CPU and must finish within 5 ms could be described by `R=2 ms, D=5 ms, T=10 ms`. The 2 ms budget leaves room above expected demand; `R/T = 0.2` represents 20% of one CPU in this simplified model.

That is not proof that the deadline will always be met. Runtime must reflect a defensible WCET estimate, the workload set must pass admission testing, and blocking from mutexes, page faults, I/O, interrupts, or firmware must be bounded. If a job consumes its budget before the next period, the kernel throttles it instead of letting it run without limit. Admission testing also covers only the scheduler model and resources the kernel manages; it cannot make incorrect program assumptions true.

## Priority inversion and blocking

A high-priority RT thread may wait for a mutex held by a low-priority thread. If a medium-priority thread keeps taking the CPU, the low-priority owner cannot run to release the mutex, so the high-priority thread is indirectly blocked. Priority inheritance can temporarily raise the lock owner's priority so it can finish its critical section, but it handles only lock chains supported by the mechanism. It does not bound I/O, page faults, or an unbounded critical section.

For deadline-sensitive work, make clear who owns each lock, how long it can be held, where blocking can occur, and what happens if the owner dies. Avoid allocation, synchronous I/O, blocking logs, or unbounded waits in a time-critical section; memory locking and pre-faulting may be needed after measuring the real path.

## Build and check a deadline

1. Record each job's release period, completion deadline, and required CPU time.
2. Measure execution under adverse load, then choose a budget from a defensible bound rather than the average.
3. List every blocking point: mutexes, I/O, page faults, interrupts, and quota.
4. Choose a policy, permissions, and CPU affinity; leave capacity and a control path for housekeeping and recovery.
5. Measure from release to completion, including tail latency and missed deadlines; repeat under load and faults.

`PREEMPT_RT` makes more kernel paths preemptible and changes interrupt and lock handling, but it does not guarantee an application's deadlines by itself. A guarantee is valid only for the workload, kernel, drivers, firmware, configuration, and timing assumptions that were analyzed.

## Check your understanding

**Does `SCHED_RR` guarantee that every thread runs within a finite time?** No, not if a higher-priority RT thread remains runnable; the quantum rotates only threads at the same priority.

**Does `R/T=20%` prove that the deadline will be met?** No. It is a budget-to-period ratio; admission, WCET, blocking, and competing load still matter.

**Does priority inheritance remove mutex delay?** No. It helps the owner run and release the lock, but does not remove a long critical section or other blocking sources.

## Further reading

To locate delay before a task's first run, see [Preemption, timer ticks, and scheduler latency](../scheduler-tickless-preemption-latency/). Priority inheritance is illustrated separately in [Priority inversion and lock contention](../priority-inversion-and-lock-contention/).

## Sources

- [`sched(7)` — Linux manual pages](https://man7.org/linux/man-pages/man7/sched.7.html), FIFO/RR, `SCHED_DEADLINE`, runtime/deadline/period, admission, and RT limits.
- [`sched_setattr(2)` — Linux manual pages](https://man7.org/linux/man-pages/man2/sched_setattr.2.html), deadline configuration and scheduler fields.
- [Linux kernel: Real-Time Theory of Operation](https://docs.kernel.org/core-api/real-time/theory.html), PREEMPT_RT, locks, and priority inheritance.

