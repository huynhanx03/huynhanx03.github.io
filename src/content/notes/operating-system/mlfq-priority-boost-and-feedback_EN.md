---
title: "MLFQ: Feedback, Priority Boosts, and Inferring Workloads"
category: "Operating System"
tags: ["operating-system", "scheduling", "mlfq"]
description: "Understand how MLFQ adjusts priority based on CPU behavior, the limits of its heuristics, and ways to prevent starvation."
updated: 2026-10-29
translationKey: "operating-system/mlfq-priority-boost-and-feedback"
---

A Multi-Level Feedback Queue (MLFQ) places runnable jobs in queues with different priorities. New jobs usually start at a high priority to improve response time; a job is demoted after consuming its total CPU allotment at a level. A job can yield early to wait for I/O, but its CPU use must still accumulate; resetting its history after every yield lets it retain high priority by gaming the policy.

## The scheduler learns from behavior

MLFQ does not need to know in advance whether a job is short or long. It adjusts priority based on recent CPU use. This helps with mixed workloads, but a job may be able to “game” the scheduler by yielding just before its quantum ends.

## Quantum versus allotment: follow a job trying to game the rules

Use an illustrative model with one CPU, three queues `Q2 > Q1 > Q0`, strict priority among ready queues, and round-robin within each queue. New jobs enter Q2. At Q2 the quantum is 5 ms, while the **allotment** is 10 ms of total CPU use before demotion. Ignore context-switch cost; no boost occurs during this interval.

The quantum determines when to give another job at the same level a turn. The allotment determines when to lose that priority level. A configuration may make them equal, but they represent different decisions.

| A's turn at Q2 | CPU used this turn | Accumulated CPU at Q2 | Result |
| --- | --- | --- | --- |
| 1 | 4 ms, then waits for I/O | 4 ms | 6 ms of allotment remains |
| 2, after I/O completes | 4 ms, then waits for I/O | 8 ms | 2 ms of allotment remains |
| 3 | 2 ms | 10 ms | Demote to Q1 although this turn's quantum has not expired |

Time blocked for I/O is not CPU use. An incorrect scheduler that resets the counter whenever A yields before 5 ms never sees A exhaust a quantum. Accumulation preserves the invariant: before a policy reset or boost, A cannot consume more than its Q2 allotment while staying at Q2. This is the final repaired rule in OSTEP §8.4, replacing the initial rule that an early yield preserves priority.

Now replace A with B, which needs only 3 ms of CPU before finishing. Newly arriving B enters Q2 and completes before demotion. The scheduler did not know that B was short; it gave B a high-priority trial and then used observed CPU consumption to adjust. History is only a prediction: a job that has run for a long time can still enter an interactive phase.

### A short job gets a trial at high priority

Suppose A has run for a long time and is now in Q0. At `t = 100 ms`, B arrives and needs 20 ms of CPU in total. Use the book's simple model: one CPU, 10 ms turns in Q2 and Q1, B enters Q2, no overhead, and no other higher-priority job.

| Time | Job running | Queue | Result |
| --- | --- | --- | --- |
| `[100, 110)` | B | Q2 | Uses its turn and moves down to Q1 |
| `[110, 120)` | B | Q1 | Finishes before reaching Q0 |
| from `120` onward | A | Q0 | Resumes after B completes |

MLFQ does not know in advance that B needs exactly 20 ms. It gives a new job a chance to run at a high level; a short job may finish quickly, while a long job gradually moves down. This **approximates SJF** when run time is unknown; it is not SJF, and a new long job can temporarily make a lower-priority job wait.

### I/O makes a job ready again but does not erase its CPU allotment

Figure 8.4 illustrates interactive job B using about 1 ms of CPU before waiting for I/O; when the I/O completes, B returns to the ready queue. The book's initial rule keeps B at the same level if it yields before the quantum expires. Do not read that as “each I/O resets CPU use to zero”: the final rule accumulates the allotment at each level to stop a job from deliberately issuing I/O to keep its priority.

With a 5 ms Q2 quantum and a 10 ms Q2 allotment, ten 1 ms CPU bursts consume the Q2 allotment. Time blocked for I/O does not count toward those 10 ms, but prior CPU bursts still accumulate; the tenth burst moves B to Q1. An interactive job can still get quick service in short bursts, but yielding does not create unlimited priority.

## Priority boosts and starvation

If new short jobs continually push a long job down, it may wait too long. A periodic priority boost moves jobs back to higher queues, giving low-priority jobs a chance to run and making the scheduler forget behavior from too far in the past. Boosting too often reduces workload differentiation; doing so too rarely risks starvation.

Quanta often grow in lower-priority queues to reduce context-switch overhead for CPU-bound jobs. Parameters must balance response time, throughput, and fairness; no single MLFQ configuration is optimal for every workload.

## Use OSTEP's MLFQ simulator

The `mlfq.py` simulator describes each job as `arrival_time,total_CPU_needed,IO_frequency`. A final value of `0` means the job performs no I/O. Use `-n` for the queue count, `-q` for a shared quantum, `-a` for allotment in quantum slices, `-s` to fix a random seed, and `-c` to print the trace and statistics after solving it yourself.

To create two short jobs in two queues and reproduce the same random workload:

```sh
./mlfq.py -n 2 -j 2 -m 8 -s 7 -c
```

This is random and may include I/O. To guarantee an I/O-free workload, specify the jobs directly:

```sh
./mlfq.py -n 2 -q 4 -a 1 -l 0,6,0:0,3,0 -c
```

### Worked exercise: two jobs, two queues, no I/O

To practice the form of exercise 1 in the book, fix the seed and keep the workload short:

```sh
./mlfq.py -n 2 -j 2 -m 8 -M 0 -q 2 -s 7 -c
```

Using the job-generation formula in `mlfq.py`, seed 7 gives Job 0 three milliseconds of CPU and Job 1 five milliseconds; the two I/O-frequency draws for this seed are both 0, so neither job issues I/O. Both jobs arrive at `t=0` and enter the higher queue, `Q1`. With a 2 ms quantum and an allotment of one quantum, each job that needs more than 2 ms is demoted to `Q0` after its first turn.

| Time interval | Job and queue | Why the schedule changes |
| --- | --- | --- |
| `[0, 2)` | Job 0, `Q1` | Its high-level allotment expires; it has 1 ms left and moves to `Q0`. |
| `[2, 4)` | Job 1, `Q1` | Its `Q1` allotment expires; it has 3 ms left and moves to `Q0` behind Job 0. |
| `[4, 5)` | Job 0, `Q0` | It runs its last 1 ms and finishes. |
| `[5, 7)` | Job 1, `Q0` | Its quantum expires at the lowest queue; the simulator renews the quantum and keeps it at `Q0`. |
| `[7, 8)` | Job 1, `Q0` | It runs its last millisecond and finishes. |

Response time is first run minus arrival: 0 ms for Job 0 and 2 ms for Job 1. Turnaround time is completion minus arrival: 5 ms and 8 ms, respectively. The averages are 1 ms response and 6.5 ms turnaround. This trace is derived from the seed and the rules in the source code; `mlfq.py` was not executed. `-M 0` relies on this simulator version's `ioFreq` calculation; for an absolute guarantee on a known workload, use `-l` with an I/O field of 0 as in the example above.

### Reproducing the chapter's main examples

The commands below use the same model as the book. Where the source leaves parameters open, they reproduce the mechanism and event ordering rather than claiming an exact match to every plotted duration.

| Example | Command | What to observe |
| --- | --- | --- |
| Figure 8.2: one CPU-bound job | `./mlfq.py -n 3 -q 10 -l 0,200,0 -c` | The job moves from `Q2` to `Q1`, then `Q0`; at the lowest queue it keeps receiving a renewed quantum until it finishes. |
| Figure 8.3: a short job arrives later | `./mlfq.py -n 3 -q 10 -l 0,180,0:100,20,0 -c` | Job 1 starts in the high queue at `t=100` and finishes in two quanta before Job 0 at the low queue runs again. |
| Figure 8.4: interactive and CPU-bound jobs | `./mlfq.py -n 3 -q 10 -i 5 -S -l 0,200,0:0,200,1 -c` | This figure shows the initial Rule 4b: `-S` keeps Job 1 at high priority after each I/O. The chapter's final accounting rule fixes this weakness; remove `-S` to see the job eventually demoted. |
| Figure 8.5: starvation and priority boosts | Run `./mlfq.py -n 3 -q 10 -i 1 -S -l 0,220,0:100,200,1:100,200,1 -c`, then run it again with `-B 50` before `-c`. | `-S` keeps both interactive jobs at high priority as in the figure's initial rules. Without boosts, Job 0 at a low level can starve during the observed interval; a 50 ms boost returns the long job to high priority so it gets a turn. This workload reproduces the mechanism; the book's figure does not specify a complete parameter set. |
| Figure 8.6: gaming before and after accounting is fixed | Use the gaming command in the next section once with `-S` and once without it. | `-S` enables the old rule: I/O resets allotment so a job can stay at high priority. Without `-S`, cumulative accounting demotes it even when it divides CPU use into short bursts. |
| Figure 8.7: longer quanta in lower queues | `./mlfq.py -n 3 -Q 10,20,40 -A 1,1,1 -l 0,200,0:0,200,0 -c` | The jobs alternate with 10 ms quanta at `Q2`, 20 ms at `Q1`, then 40 ms at `Q0`. |

Figure 8.1 is a snapshot with jobs already placed at several queue levels; the simulator has no option to initialize that arbitrary state directly. Use workloads with new arrivals at the top queue to observe the two rules separately: a higher queue runs first, while jobs in the same queue share CPU through Round Robin.

Read the trace at each time step and record which job runs, which queue is selected, when a quantum expires, and when each job finishes. Only then use `-c` to compare response and turnaround times.

### One queue turns MLFQ into Round Robin

```sh
./mlfq.py -n 1 -q 4 -l 0,8,0:0,8,0 -c
```

With one queue, there is no lower priority level to demote to. Two CPU-bound jobs that remain ready each receive up to 4 ms, then give way to the other; this is Round Robin with a 4 ms quantum. No boost is needed for this policy.

### Use I/O to game the old priority rules

```sh
./mlfq.py -Q 100,100,100 -A 1,1,1 -i 1 -S -I -l 0,9900,99:0,9900,0 -c
```

Until Job 0 finishes, it uses 99 ms of CPU and then waits 1 ms for I/O; `-S` resets its quantum and allotment when it issues I/O, while `-I` puts it at the front of its queue when it wakes. Job 1 therefore runs only during those 1 ms waits. Job 0 needs 100 bursts × 99 ms = 9900 ms of CPU; it waits for I/O 99 times before finishing, so Job 1 runs for 99 ms. Job 0's CPU share over that interval is `9900 / (9900 + 99) ≈ 99.01%`.

This intentionally games old Rules 4a/4b from the homework; it is not how to calculate the repaired MLFQ rule. `-S` recreates the old stay/reset behavior, and `-I` puts a just-woken job at the front of its queue. Without `-I`, a ready peer may continue first, changing the share.

### `-I` changes wake-up order, not priority

```sh
./mlfq.py -n 1 -q 4 -i 2 -l 0,6,2:0,8,0 -c
```

Job A runs from `t=0` to `t=2`, then waits for I/O until `t=4`. Job B runs during `[2,4)` and has 2 ms left in its quantum. When A wakes at `t=4`, enabling `-I` puts A at the queue head, so it runs immediately. Without `-I`, A joins the tail and B uses the rest of its quantum until `t=6` before A runs. This flag changes latency and order among jobs at the same queue; it does not raise priority or erase accumulated CPU allotment.

## Check your understanding

**Does MLFQ know exactly how much CPU time a job has left?** No.

**Is an I/O-bound job always prioritized correctly under every load?** No; the heuristic depends on workload and parameters.

**Are priority boosts only for speed?** No; they also help prevent starvation.

**Change the workload.** With a 5 ms quantum and a 10 ms allotment at Q2, A runs for 4 ms, waits for I/O for 100 ms, runs for 4 ms, then needs another 4 ms of CPU. Assume no boost/reset occurs anywhere in this interval. Does A run all of its final 4 ms at Q2?

**Explanation:** No. A has already consumed 8 ms of CPU at Q2; the 100 ms I/O wait neither reduces nor resets that counter. A gets another 2 ms at Q2 before demotion to Q1; the remaining 2 ms runs when Q1 is selected. If a boost resets the allotment during the I/O wait, recalculate using that stated policy rather than applying this answer unchanged.

## Sources checked

[OSTEP, Scheduling: The Multi-Level Feedback Queue](https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched-mlfq.pdf), §§8.1–8.6 and the homework on PDF page 106. In the supplied PDF, the chapter body is on PDF pages 95–104 and uses chapter-local pages 1–10. Command flags and job-list format were checked against the [official MLFQ simulator README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/README.md) and [simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/mlfq.py). The shares above are derived from the schedule; the simulator was not run during this review. This is a teaching model, not a claim about a current OS scheduler.

## Further reading

A proportional-share scheduler optimizes a different goal: divide CPU time by weights instead of inferring job duration.
