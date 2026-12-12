---
title: "Proportional CPU sharing: entitlement and its limits"
category: "Operating System"
tags: ["scheduling", "lottery scheduling", "fairness"]
description: "Understand how tickets represent CPU share, how shares can be divided among groups, and why a share is not a CPU ceiling."
updated: 2026-10-28
translationKey: "operating-system/proportional-share-scheduling"
---

FCFS, SJF, and Round Robin choose jobs by order, length, or turn. A multi-user system may need a different goal: when several groups compete for CPU, each should receive an agreed proportion. **Proportional-share scheduling** represents entitlement with weights, then distributes CPU according to the relationship among those weights.

For example, if two jobs are both runnable and have 75 and 25 tickets, the long-run target is a 75%/25% CPU split. Ticket counts represent **relative shares**; they are neither a percentage guaranteed in every quantum nor a hard cap that prevents a job from using idle CPU.

## Only runnable jobs compete for a CPU turn

Suppose A has 75 tickets and B has 25, and both are always runnable. Lottery scheduling draws from 100 tickets at each decision. A has probability `75/100`; B has probability `25/100`. If A blocks for I/O, it cannot win while blocked. A scheduler can give available turns to B rather than leaving A's unused portion as idle CPU.

Thus, “A gets 75%” is meaningful only after defining **which competition**, **which tasks are active**, **over what interval**, and **which CPU or group is measured**. If sibling cgroups are active, their weights may determine the ratio within that group; parent-child structure adds another level of allocation.

## Currency converts a user's share into a global share

If a system gives tickets directly to every process, a user with many processes may receive more in total than a user with one process. **Ticket currency** lets each user divide their own budget in local units, which the system converts to global tickets before drawing.

Suppose User A receives 100 global tickets and gives A1 and A2 500 tickets each in a local currency whose total is 1000. Each job converts to `500/1000 × 100 = 50` global tickets. User B receives 100 global tickets; its single job B1 gets all 10 tickets in a local currency whose total is 10, converting to 100 global tickets. The system-wide lottery uses 200 tickets: A1 gets 25%, A2 gets 25%, and B1 gets 50%. A user's process count does not automatically increase that user's allocated total.

Currency divides a share that has already been allocated; it does not decide who should receive how many tickets in the first place. Assigning shares by user, service, SLA, or workload remains a policy decision.

## Transfer and inflation change temporary entitlement

In a client/server relationship, a client can temporarily **transfer** tickets to the server handling its request. The server gets a better chance of being selected while doing work for that client, then returns the tickets when finished. This represents “the server is working on behalf of the client”; it does not make I/O faster or create more CPU.

**Ticket inflation** lets a process temporarily increase or decrease its tickets. This makes sense only when processes in the group trust each other: a greedy process could give itself more tickets and take most chances to run. In an untrusted environment, the kernel or resource manager must control share allocation.

Tickets are also a general way to express resource entitlement; the book mentions research applying them to memory sharing among guest VMs. When the resource changes, its share metric and enforcement mechanism change too; a CPU algorithm does not automatically transfer unchanged.

## Lottery and stride are two ways to implement shares

**Lottery scheduling** uses probability: more tickets mean a higher chance of running at each draw. It is simple and can add a job without balancing every existing job's progress; in return, the ratio can vary over a short window.

**Stride scheduling** uses deterministic values: more tickets mean a smaller stride; the scheduler repeatedly runs the job with the smallest `pass`, then adds that job's stride to its pass value. Within each cycle, it can distribute the number of turns according to ticket ratios more precisely than a lottery, but must choose an initial `pass` for new jobs and handle state as jobs enter or leave. [Lottery and stride scheduling](/en/notes/operating-system/lottery-scheduling-stride/) traces both algorithms with concrete values.

## Mapping the model to Linux: weight and quota control different things

In Linux, `cpu.weight` distributes CPU relatively among runnable child cgroups; weights matter when those groups compete. `cpu.max` sets a quota over a period and can limit a group even when another CPU is idle. These controls represent a share and a ceiling respectively; see the [cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html).

In Linux's fair scheduling class, EEVDF uses `lag` to estimate whether a task has received more or less than its fair CPU share. Eligible tasks are ranked by virtual deadline; the earliest deadline runs first. See the [EEVDF documentation](https://docs.kernel.org/scheduler/sched-eevdf.html) for the task-selection mechanism.

## Check your understanding

**A has twice B's weight, but CPU is idle. Is A capped at exactly two-thirds of CPU?** No. Weight divides resources relatively when groups compete; it is not automatically an absolute ceiling.

**One user has 100 processes and another has one. Is equal ticket allocation per process fair per user?** No. Allocate at the user level first, then divide each user's budget among its processes, for example with ticket currency.

**If a server temporarily receives tickets while handling a request, does the client now run on more CPUs in parallel?** No. Transfer changes the server's chance of being selected while it works; it does not create a core or increase total CPU.

Source: *Operating Systems: Three Easy Pieces*, Chapter 9, §§9.1–9.2 and §§9.5–9.7 (PDF pp. 107–109, 112–114; chapter pp. 1–8). The Linux mapping was checked against current kernel documentation rather than inferred from the book's terminology.
