---
title: "FCFS, SJF, STCF, and Round Robin"
category: "Operating System"
tags: ["scheduling", "round robin", "operating system"]
description: "Trace FCFS, SJF, STCF, and Round Robin on the same workload to see the tradeoffs among turnaround, response, and switching costs."
updated: 2026-10-27
translationKey: "operating-system/scheduling-algorithms"
---

A ready queue can be handled in several ways. Favoring short jobs can make a long job wait. Rotating CPU turns can let every job run sooner while delaying completion. Keep the workload fixed and change the policy to see this tradeoff.

## FCFS: serve jobs in arrival order

**First-Come, First-Served (FCFS)**, also called FIFO, runs the job that arrived first. In the simple model, a running job is not interrupted before its burst ends. The policy is easy to implement and its order is predictable.

Its weakness appears when a long job is at the front. Suppose A needs 100 CPU units and B and C need 10 each; all three arrive at time zero in the order A, B, C. FCFS runs A first, so B completes at 110 and C at 120. Turnaround times are 100, 110, and 120, averaging 110. Short jobs stuck behind a long one create the **convoy effect**.

## SJF: shortest job first

**Shortest Job First (SJF)** selects the shortest CPU burst and does not preempt. With one CPU, all jobs ready at the same time, CPU-only work, and exact burst lengths known, SJF runs B, C, A. Completion/turnaround times are 10, 20, and 120, averaging 50 instead of FCFS's 110. Under precisely this model, sorting bursts in ascending order minimizes average turnaround time.

That result depends on the assumptions. SJF does not interrupt a running job when a shorter one arrives. If A arrives at time 0 with a burst of 100 while B and C arrive at time 10 with bursts of 10, SJF has already started A and lets it finish; B and C still wait until time 100. Turnaround is A=100, B=100, C=110, averaging about 103.33. A short job arriving later cannot benefit from a non-preemptive policy.

## STCF: shortest time to completion first

**Shortest Time-to-Completion First (STCF)**, also called Preemptive SJF, adds preemption. Whenever a new job arrives or state changes, the scheduler compares the remaining CPU time of ready jobs and chooses the shortest.

For A(arrives at 0, needs 100), B(arrives at 10, needs 10), and C(arrives at 10, needs 10), the trace is:

```text
0        10       20       30                           120
|   A    |   B    |   C    |             A              |
```

At time 10, A has 90 left while B and C need 10 each, so A yields the CPU to B. After B, C is shorter than A's remaining burst; A runs its remainder last. Turnaround is A=120, B=10, C=20, averaging 50. Response is A=0, B=0, C=10. This example shows how a policy can reduce turnaround relative to SJF when jobs arrive later and also get short jobs onto the CPU sooner.

STCF still needs to know the remaining runtime. A general-purpose OS usually has no oracle that knows exactly how long a program will use the CPU before its next block or completion. STCF is therefore a comparison policy for understanding the goal, not a promise that a kernel can always identify the shortest job.

## Round Robin: divide CPU time into turns

**Round Robin (RR)** runs each job for at most one quantum, then moves an unfinished job to the end of the ready queue. If A, B, and C arrive together and each needs 5 seconds, a 1-second quantum produces `A B C A B C ...`. Each job gets an early chance to run; in this example, response times are 0, 1, and 2 seconds, averaging 1 second. Non-preemptive SJF gives response times 0, 5, and 10, averaging 5 seconds.

The cost is that each job is split across many turns. In the same example, RR completes the jobs at seconds 13, 14, and 15, so average turnaround is 14 seconds. SJF completes them at 5, 10, and 15, averaging 10 seconds. RR improves response but can worsen turnaround.

The quantum must align with the timer-interrupt granularity in the model. A long quantum makes RR approach FCFS; a very short one causes frequent context switches. The cost is not just saving and restoring a few registers: the CPU may need to reload cache, TLB, and branch-prediction state useful to the job that was paused. A longer quantum amortizes switching costs over more execution, but also delays response.

With `N` jobs ready in one RR queue, quantum `q`, no overhead, and no job blocking or completing, the last job in the initial order waits `(N−1)q` before its first turn. This follows from that model's initial queue; it is not a latency bound for a real scheduler with multiple priorities and CPUs.

## Add I/O to the schedule

A process waiting for I/O is **blocked**, so it cannot use the CPU. When the device completes, an interrupt notifies the kernel; the process becomes **ready**, and only then can the scheduler choose it. Meanwhile, the scheduler can run another process so CPU work overlaps device work.

Suppose A needs five CPU bursts of 10 ms each, with a 10 ms I/O operation between the first four bursts; B needs 50 ms of continuous CPU time. If A runs before B, A uses the CPU at `0–10`, `20–30`, `40–50`, `60–70`, and `80–90`; the I/O waits leave the CPU idle. A completes at 90 ms; B runs at `90–140` and completes at 140 ms.

If the scheduler runs B while A is blocked, one possible STCF trace is:

| Time | CPU | A / device |
| --- | --- | --- |
| 0–10 | A, burst 1 | A starts I/O at 10 |
| 10–20 | B | A waits for I/O |
| 20–30 | A, burst 2 | A starts I/O at 30 |
| 30–40 | B | A waits for I/O |
| 40–50 | A, burst 3 | A starts I/O at 50 |
| 50–60 | B | A waits for I/O |
| 60–70 | A, burst 4 | A starts I/O at 70 |
| 70–80 | B | A waits for I/O |
| 80–90 | A, burst 5 | A finishes its CPU work |
| 90–100 | B | B completes; A is already done |

The CPU stays busy from 0 through 100 ms while A's I/O overlaps B's execution. This is why an I/O workload should not be treated as one long CPU burst: a process can move among ready, running, and blocked states. The table assumes known bursts and I/O durations to illustrate the mechanism; a real scheduler does not know this perfect future schedule.

## Why the next chapter needs MLFQ

SJF/STCF need future burst lengths; RR responds quickly but can extend turnaround. A general-purpose OS usually does not know exactly how long a job will run, so it must infer job behavior from observations. **Multi-level feedback queue (MLFQ)** addresses this with CPU-usage history and priority-adjustment rules; see [how MLFQ updates priority and prevents starvation](/en/notes/operating-system/mlfq-priority-boost-and-feedback/). MLFQ belongs to the next OSTEP chapter, rather than being another policy demonstrated in this chapter's basic algorithms.

| Policy | Main goal in the model | Main limitation |
| --- | --- | --- |
| FCFS | Simplicity and arrival order | A long job at the front creates a convoy |
| SJF | Low average turnaround when all jobs arrive together and bursts are known | No preemption; future bursts are usually unknown |
| STCF | Good turnaround with different arrival times and known remaining work | Needs an oracle and preemption |
| RR | Early response for active jobs | Very short quanta add overhead; turnaround can rise |

## Check your understanding

**A short job B arrives while A is running. Does SJF switch to B?** No. SJF is non-preemptive; STCF compares remaining times and may interrupt A.

**Does a shorter RR quantum always improve every metric?** No. Response may improve, while context switches grow and turnaround can worsen.

**Does a process get the CPU as soon as its I/O completes?** Not necessarily. It moves from blocked to ready; the scheduler still chooses according to policy and system state.

Source: *Operating Systems: Three Easy Pieces*, Chapter 7, §§7.1–7.10 (PDF pp. 83–94; chapter pp. 1–12), especially Figures 7.1–7.9. The end-of-chapter exercise was read, but the simulator was not run.
