---
title: "CPU scheduling: which goal is being optimized?"
category: "Operating System"
tags: ["scheduling", "process", "operating system"]
description: "Track turnaround, waiting, response, throughput, and fairness to see why one scheduler cannot optimize every goal at once."
updated: 2026-10-27
translationKey: "operating-system/scheduling-goals"
---

When several processes are ready, one CPU core can run only one at a time. The scheduler chooses the next one. To compare two policies, first agree on the workload and measure what matters to the system; otherwise, the same schedule can look good under one metric and poor under another.

## Start with a deliberately small model

To reason about algorithms, begin with one CPU, CPU-only jobs, all ready at time zero, and known CPU bursts. Some policies let a job finish its burst; others can interrupt it. This is a teaching model, not a complete description of a real machine. The chapter gradually removes the assumptions that jobs arrive together, perform no I/O, and have known runtimes.

A **CPU burst** is an interval during which a process runs continuously on the CPU before it blocks, yields, or finishes. If a process waits for I/O, that interval is not a CPU burst, and the process is not in the ready queue while blocked.

## Three timestamps that must stay distinct

For a job, let `arrival` be when it enters the system, `first_run` when the scheduler runs it for the first time, and `finish` when it completes:

```text
turnaround = finish - arrival
response   = first_run - arrival
```

**Turnaround time** covers everything from arrival to completion: CPU time, ready-queue waiting, and time blocked for I/O. In OSTEP's scheduling model, **response time** runs from arrival until the job is first scheduled. For an interactive application, time until the user sees a useful result may have a different endpoint; define that endpoint explicitly when measuring a service.

**Ready-queue waiting time** adds only intervals when the job is ready but has not been selected. For CPU-only jobs with no I/O, `waiting = turnaround - total CPU burst`. With I/O, subtract blocked time separately or add ready intervals directly. Subtracting only CPU time from turnaround would incorrectly count I/O blocking as ready waiting.

## Broader goals

| Metric | The question it answers | What it does not establish by itself |
| --- | --- | --- |
| Turnaround | How long from arrival until a job completes? | Whether the user gets an early response |
| Response | How soon is the job first scheduled? | Whether it finishes quickly or when useful output arrives |
| Ready waiting | How long does a ready job wait for CPU? | Runtime or I/O wait |
| Throughput | How many jobs complete in an interval? | Whether each job or user group is treated fairly |
| CPU utilization | What fraction of measured time is the CPU busy? | Whether that work makes useful progress or the system has low latency |
| Fairness | How is CPU time divided under the chosen definition of fairness? | What is fair if the unit—thread, user, or service group—is unspecified |

Turnaround and fairness can conflict. Always running short jobs first may complete many jobs early while making a long job wait. Dividing CPU turns more evenly gives active jobs chances to run sooner, but can delay their completion. No single aggregate number replaces the workload's actual goal.

Read utilization carefully too. High CPU utilization can mean the resource is being used well, but a CPU spinning on a lock or doing unproductive work can also be busy. Average throughput does not reveal tail latency for an interactive service. Choose the metric and measurement window before interpreting a graph.

## Preemption is a mechanism; choosing the next job is policy

A **non-preemptive** scheduler generally lets a running job continue until its burst ends, it blocks, or it yields. A **preemptive** scheduler can pause it to run another job, for example when a timer interrupt reports that a quantum has expired. Preemption allows the system to react to newly ready work, but requires state to be saved and restored; context switches and changes to cache/TLB state can also cost time.

Timer interrupts and context switches are mechanisms that let the kernel regain control and switch execution. “Run the shortest job” and “rotate jobs by quantum” are policies. A mechanism does not decide which policy fits; a policy cannot use preemption unless the mechanism lets the kernel take the CPU back safely.

## Calculate a job that blocks

Suppose a job arrives at 10 ms, first runs at 12 ms, uses 3 ms of CPU in total, blocks for I/O for 8 ms, waits in the ready queue for 2 ms, and finishes at 25 ms.

- `response = 12 - 10 = 2 ms`.
- `turnaround = 25 - 10 = 15 ms`.
- `ready waiting = 2 ms`; the remaining time is 3 ms of CPU and 8 ms blocked.

The three intervals sum to 15 ms. Calling all 10 ms off-CPU “waiting” would hide an important fact: a scheduler cannot help a job that is waiting for a device by giving it more CPU.

## Check your understanding

**A job has 30 ms turnaround and uses 5 ms of CPU. Did it wait 25 ms for CPU?** Not necessarily. If 12 ms were blocked for I/O, ready waiting was 13 ms; the other intervals must be known.

**If response time falls, must turnaround also fall?** No. A job can start early and then receive CPU in many short turns, finishing later.

**Does CPU utilization near 100% prove the system feels fast?** No. Check whether jobs are ready or blocked, along with response/tail latency, throughput, and what the CPU is doing.

## Read next

[Basic scheduling algorithms](/en/notes/operating-system/scheduling-algorithms/) hold the workload fixed and change the policy to see how each metric responds. The [worked scheduling examples](/en/notes/operating-system/scheduling-worked-example/) trace each timestamp.

Source: *Operating Systems: Three Easy Pieces*, Chapter 7, §§7.1–7.2 and §7.6 (the supplied PDF in `book-os-network`, PDF pp. 83–94; chapter pp. 1–12). Throughput/utilization and the I/O example in this note are additional explanations connecting the model to practical workloads.
