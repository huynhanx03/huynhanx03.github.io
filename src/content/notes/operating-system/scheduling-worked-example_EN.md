---
title: "Scheduling examples: calculate response and turnaround"
category: "Operating System"
tags: ["scheduling", "fcfs", "round robin", "metrics"]
description: "Calculate each timestamp in FCFS, SJF, STCF, Round Robin, and an I/O workload; check assumptions before comparing results."
updated: 2026-10-29
translationKey: "operating-system/scheduling-worked-example"
---

We will run the same jobs under different policies and calculate when each starts, finishes, and waits. In the CPU-only traces below, one unit is one unit of CPU time; context-switch cost is ignored; and there is one CPU. These conditions keep the arithmetic readable. When arrival times or I/O change, recompute the state instead of mechanically applying the old formula.

For each job:

```text
response   = first_run - arrival
turnaround = finish - arrival
ready_wait = total time ready but not running
```

## Same arrival time: FCFS and SJF

Suppose A needs 100 CPU units, B needs 10, and C needs 10. All arrive at time 0 in the order A, B, C.

### FCFS

```text
0                                100       110       120
|                A                |    B    |    C    |
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 100 | 0 | 100 | 0 |
| B | 100 | 110 | 100 | 110 | 100 |
| C | 110 | 120 | 110 | 120 | 110 |

Average turnaround is `(100+110+120)/3 = 110`. B and C are short, but neither runs until A finishes.

### Non-preemptive SJF

SJF sorts by burst length: B, C, A.

```text
0       10       20                                                       120
|   B    |   C    |                          A                              |
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| B | 0 | 10 | 0 | 10 | 0 |
| C | 10 | 20 | 10 | 20 | 10 |
| A | 20 | 120 | 20 | 120 | 20 |

Average turnaround is `(10+20+120)/3 = 50`; average response is also 10. SJF reduces average turnaround for this workload, but A waits 20 units before its first turn. SJF's optimality result applies only when all jobs are ready together, burst lengths are known, there is one CPU, and no other constraint changes the problem.

## Change arrival times: SJF is not enough; STCF can preempt

Keep the same bursts, but let A arrive at time 0 and B and C at time 10. Non-preemptive SJF has already started A, so it cannot interrupt it:

```text
0                 100       110       120
|        A         |    B    |    C    |
          B and C arrive at time 10
```

Turnaround: A=`100−0=100`, B=`110−10=100`, C=`120−10=110`; average `310/3 ≈ 103.33`. Response: A=0, B=`100−10=90`, C=`110−10=100`.

**STCF** selects the shortest remaining time and preempts A when B and C arrive:

```text
0       10       20       30                                                   120
|   A    |   B    |   C    |                       A                            |
          B and C arrive
```

| Job | First run | Finish | Response | Turnaround | Ready wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 120 | 0 | 120 | 20 |
| B | 10 | 20 | 0 | 10 | 0 |
| C | 20 | 30 | 10 | 20 | 10 |

Average turnaround is `(120+10+20)/3 = 50`. B arrives at 10 and runs immediately; C was also ready then, but waits while B uses the CPU for 10 units. A finishes later than under SJF, yet average turnaround across the group is lower because the two short jobs do not wait behind all 100 units of A.

## Same arrival time: Round Robin trades response for shared turns

Let A, B, and C each need 5 seconds and arrive at time 0. RR uses a 1-second quantum; context-switch time is ignored:

```text
0 A 1 B 2 C 3 A 4 B 5 C 6 A 7 B 8 C 9 A 10 B 11 C 12 A 13 B 14 C 15
```

Response times are A=0, B=1, C=2 seconds, averaging 1. Completion/turnaround times are A=13, B=14, C=15, averaging 14. SJF gives response times 0, 5, and 10, averaging 5; turnaround times are 5, 10, and 15, averaging 10. RR gives every job an early turn, but in this example each one completes later.

### The quantum sets the last job's first-turn delay

Suppose `N` jobs are all ready at time 0 and queued in order `J₁, J₂, …, Jₙ`. Each needs more than one quantum, and none blocks or finishes before its first turn. Ignore context-switch cost. The first round is:

```text
J₁: [0, q)   J₂: [q, 2q)   J₃: [2q, 3q)   …   Jₙ: [(N−1)q, Nq)
```

Job `Jₖ` first runs at `t = (k−1)q`, so `response = first_run − arrival = (k−1)q`. The last job in the queue has the largest response in this group: `(N−1)q`. For example, with four jobs and `q=2`, the last job starts at `t=6`; increasing the quantum to `q=4` moves its first turn to `t=12`. In this model, increasing the quantum raises worst-case response linearly, while a smaller quantum gives jobs earlier first turns but creates more turn changes.

This equation is not a bound for every workload. It assumes `N` jobs are ready in that order, every job ahead uses its full quantum, one CPU, no I/O, and zero context-switch cost. A short job may finish before `q`; switch cost, new arrivals, priorities, and multiple CPUs also change the trace. Chapter 7's homework asks learners to derive how the response trend depends on the quantum and job count; the example above solves it from the queue model rather than from simulator output.

## Let a job block for I/O

Suppose A arrives at time 0, needs five 10 ms CPU bursts, and waits for 10 ms of I/O between the first four bursts. B also arrives at time 0 and needs 50 ms of continuous CPU time.

If the scheduler lets A finish its CPU work before B, the CPU is idle during A's four device waits:

```text
CPU:  A[0–10]  idle[10–20]  A[20–30]  idle[30–40]  A[40–50]
      idle[50–60]  A[60–70]  idle[70–80]  A[80–90]  B[90–140]
I/O:           A[10–20]              A[30–40]              A[50–60]
               A[70–80]
```

A finishes its CPU work at 90 ms; B finishes at 140 ms. The CPU is idle for 40 ms while the device is working. In an interleaved trace, the scheduler runs B while A is blocked:

```text
CPU:  A[0–10] B[10–20] A[20–30] B[30–40] A[40–50]
      B[50–60] A[60–70] B[70–80] A[80–90] B[90–100]
I/O:           A[10–20]         A[30–40]         A[50–60]         A[70–80]
```

A finishes at 90 ms and B at 100 ms; the CPU never idles. In the second trace, B has 50 ms of ready waiting: 10 ms before its first turn and four 10 ms intervals while A runs. B's turnaround is `50 CPU + 50 ready wait = 100 ms`. A uses 50 ms of CPU and 40 ms of I/O, so it finishes after 90 ms.

The difference does not come from a faster CPU. The scheduler uses the intervals when A is blocked to do useful work for B. When I/O completes, A becomes ready; it does not take the CPU automatically unless the policy selects it.

## Solve the chapter's scheduling exercises

The calculations below assume all jobs arrive at time 0, one CPU, and no context-switch cost. The initial RR queue is `J₀, J₁, J₂`. Each `R/T` entry is that job's response/turnaround time.

| Question | Policy and bursts | R/T for J₀, J₁, J₂ | Average response / turnaround |
| --- | --- | --- | --- |
| 1 | FIFO or SJF; `200, 200, 200` | `0/200`, `200/400`, `400/600` | `200 / 400` |
| 2 | FIFO or SJF; `100, 200, 300` | `0/100`, `100/300`, `300/600` | `133⅓ / 333⅓` |
| 3 | RR, `q=1`; `100, 200, 300` | `0/298`, `1/499`, `2/500` | `1 / 432⅓` |

For question 1, SJF has no shorter job to move forward, so its order matches FIFO. For question 2, the input list is already sorted by increasing burst; FIFO therefore happens to use a valid SJF order. If FIFO's input order changes to `300, 100, 200`, SJF reorders the jobs and their individual timestamps change. In question 3, RR's first round gives response times `0,1,2`; after J₀ completes at `t=298`, J₁ and J₂ alternate until they finish at `t=499` and `t=500`. RR gives the later jobs an early turn but produces much larger turnaround in this trace.

**Question 4 — When do SJF and FIFO give the same turnaround?** When FIFO's order is already a valid SJF order: burst lengths are nondecreasing in arrival order, with the same tie-breaking for equal lengths. If every job has the same length, that is a simple example. If FIFO puts a long job before a short one, completion order generally differs.

**Question 5 — When can SJF and RR have the same response times?** One easy sufficient condition is that all jobs arrive together, the initial RR queue is already sorted shortest first as SJF would sort it, and `q` is at least the longest burst. Every job then completes during its first RR turn, so RR reduces to FIFO and both policies start each job at the same time. This is a sufficient condition for this model, not the only way two result sets could happen to match.

**Question 6 — How do longer bursts affect SJF response?** If all jobs are ready at time 0 and SJF sorts them by increasing burst, then `response(Jₖ) = Σ burst(Jᵢ)` for `i < k`. Increasing one job's burst increases the response of jobs behind it; adding `Δ` to every preceding burst increases job `k`'s response by `(k−1)Δ`. A job's own burst does not change its response under non-preemptive SJF, but it increases the wait of later jobs.

Question 7, about quantum and job count, is worked in the preceding section. These are hand-derived traces, not simulator output. Learners can cross-check them with the official [`scheduler.py`](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched/scheduler.py) and [homework instructions](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched/README.md); exact flags and inputs can differ by checkout version.

## Check your understanding by changing one condition

**Keep A=100, B=10, C=10, but let B and C arrive at time 10. Why do SJF and STCF have different average turnaround?** SJF cannot preempt A, so turnaround is 100, 100, and 110, averaging 103.33. STCF interrupts A, runs B and C, then resumes A; turnaround is 120, 10, and 20, averaging 50. A alone finishes later under STCF, while both short jobs receive service earlier.

**If the RR quantum is cut in half, will every job finish in half the time?** No. A smaller quantum often gives an earlier first turn in this workload, but creates more context switches. Completion depends on all bursts, ordering, overhead, and competing jobs.

**A process takes 10 ms on the wall clock, uses 3 ms of CPU, and blocks for 5 ms of I/O. How much is ready waiting?** `10−3−5=2 ms`, if these intervals account for all time after arrival and there are no other states.

## Read next

[Basic scheduling algorithms](/en/notes/operating-system/scheduling-algorithms/) explains the FCFS/SJF/STCF/RR rules and their limits; [scheduling goals](/en/notes/operating-system/scheduling-goals/) defines the metrics and states to record when drawing a trace.

Source: *Operating Systems: Three Easy Pieces*, Chapter 7, §§7.1–7.9 (PDF pp. 83–92; chapter pp. 1–10), Figures 7.1–7.9. Homework questions 1–7 on PDF p. 94 were solved by hand; the simulator was not run.
