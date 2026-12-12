---
title: "Preemption, Timer Ticks, and Scheduler Latency"
category: "Operating System"
tags: ["operating-system", "scheduler", "kernel"]
description: "Trace a task from readiness to execution, understand tickless operation, and break scheduler latency into its causes."
updated: 2026-10-30
translationKey: "operating-system/scheduler-tickless-preemption-latency"
---

A task can be **runnable** and still not be executing. Scheduler latency is the interval from an event that makes a task eligible to run until the task actually gets CPU time. To understand that interval, separate three things that are often blurred together: a timer interrupting the kernel, the kernel being able to take control of the CPU, and the scheduler choosing the next task.

## What does a timer tick do?

In the classic mental model, a timer raises an interrupt periodically. Each tick gives the kernel a chance to update time, process timeouts, and consider a task switch. But a tick is not the scheduler, and it does not promise that every task will run within one period. It is one event that lets the kernel reconsider work.

Suppose task A is running, B is waiting for I/O, and C is sleeping until time T. When I/O completes, an interrupt may wake B and put it on the runnable queue. The kernel switches to B only when the execution path permits scheduling and the policy selects B. If the CPU is inside a non-preemptible section, interrupt handling is delayed, or a higher-priority task occupies the CPU, B still has to wait.

```text
I/O completes ──> B becomes runnable ──> kernel reaches a schedule point ──> B is selected ──> B runs
                       │                              │
                       └────── time waiting ─────────┘
```

So a “1 ms tick” does not mean “every task runs within 1 ms.” The next execution depends on preemption points, interrupt handling, other runnable tasks, priority, affinity, locks, quota, and CPU state.

## Which ticks does tickless operation remove?

Tickless does not mean that the CPU has no timers. The kernel can stop the periodic **scheduler-clock tick** when it would not help choose new work, then program a timer for the next deadline, such as a timeout. Two Linux modes are useful to distinguish:

- `NO_HZ_IDLE` omits periodic ticks on an idle CPU. This reduces interrupts and power use, but the CPU must leave idle when work arrives.
- `NO_HZ_FULL` can omit scheduler ticks on a CPU with only one runnable task. It reduces tick noise for long-running workloads, but housekeeping and RCU work must be handled appropriately elsewhere; enabling it does not make a CPU completely silent.

There is a tradeoff that is easy to miss: stopping ticks can reduce interruptions while a CPU is running, but entering or leaving idle and reprogramming timers have costs. Kernel documentation therefore notes that idle wake-up latency can increase for time-sensitive workloads. Whether a tickless mode helps must be measured on the real workload.

## Break latency into parts

A practical measurement can be divided approximately like this:

| Interval | Question to ask |
| --- | --- |
| Wake-up | When did the interrupt or timer reach the kernel? |
| Kernel path | Was a preemption/interrupt-disabled section or long handler running? |
| Queueing | Did the task wait behind a higher-priority task, lock owner, or quota? |
| CPU choice | Did affinity, migration, or a busy CPU delay its first run? |
| First execution | How long from wake-up until the first instruction ran? |

Do not use context-switch counts as a substitute for latency. Two systems can have the same number of switches and very different wait times. Measure the distribution, especially p99/p99.9 and the maximum under load; record CPU, priority, cgroup, interrupts, and workload state so the long tail can be explained.

`perf sched`, tracepoints/ftrace, and eBPF tools can trace wake-up, enqueue, and switch-in times. Event names and collection methods depend on the kernel version, so record the version and measurement configuration.

## What to remember

- A timer tick is a periodic event, not a scheduling guarantee.
- Tickless operation omits some periodic ticks; other timers, deadlines, and interrupts remain.
- Preemption gives the kernel a chance to switch CPUs; scheduler policy still decides which task runs.
- Measure latency from the triggering event until the task actually starts, then classify the cause.
- `PREEMPT_RT` and `NO_HZ` change some sources of jitter, but do not by themselves guarantee an application's deadlines.

## Check your understanding

**B and C are both runnable. Why might B not run when a tick arrives?** The kernel may not yet be at a scheduling point, or policy/priority may select C or another task.

**Can a tickless idle CPU still receive a timer?** Yes. The kernel still needs to handle deadlines and scheduled events; it omits an unnecessary periodic scheduler tick.

**An application measures a 50 µs average wake-up. Does that prove a 100 µs deadline is always met?** No. The average hides the tail, peak load, and rare cases. Specify the deadline, measure worst-case behavior, and control blocking sources.

## Further reading

After locating where time is spent, [Linux real-time scheduling and its practical limits](../linux-real-time-scheduling-rt/) explains policies, priorities, and what is needed to reduce latency.

## Sources

- [Linux kernel: NO_HZ — Reducing Scheduling-Clock Ticks](https://docs.kernel.org/timers/no_hz.html), periodic, idle-tickless, and adaptive-tick modes.
- [Linux kernel: CPU Isolation](https://docs.kernel.org/admin-guide/cpu-isolation.html), housekeeping and CPU isolation for latency-sensitive workloads.
- [Linux kernel: Real-Time Kernel Configuration](https://docs.kernel.org/next/core-api/real-time/kernel-configuration.html), configuration tradeoffs that must be measured for the workload.
