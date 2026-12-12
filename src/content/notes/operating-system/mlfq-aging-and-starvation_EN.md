---
title: "MLFQ: Priority Boosts, Aging, and Preventing Starvation"
category: "Operating System"
tags: ["scheduling", "mlfq", "starvation", "fairness"]
description: "Review MLFQ rules, why CPU allotment matters, and how priority boosts prevent starvation."
updated: 2026-10-29
translationKey: "operating-system/mlfq-aging-and-starvation"
---

A multi-level feedback queue places tasks into several priority levels. MLFQ predicts behavior from history: a task that often yields CPU early may be interactive; one that uses its whole quantum may be CPU-bound. Predictions can be wrong, so policy needs a way to restore fairness.

## Typical rules

- New tasks enter the highest-priority queue.
- Each level has its own quantum, often longer in lower-priority queues.
- Using the full CPU allotment demotes a task, even across several turns.
- Yielding early for I/O may keep it at a higher level.
- Periodically boosting all tasks reduces starvation and stale behavioral assumptions.

If the scheduler only counts each individual quantum, a task may yield just before the quantum expires and pretend to be interactive indefinitely. A cumulative CPU allotment at each priority level limits this gaming.

## Who actually runs after a boost?

Assume one CPU, Q2 above Q1, and a 4 ms Q2 quantum. Just before `t=20`, A is ready at Q1 while B and C are ready at Q2. If B/C continually have work, strict priority prevents A from being selected. At `t=20`, a boost moves A to Q2. Assume the post-boost queue order is `[B, C, A]`, new jobs join the tail, all jobs remain ready throughout the example, no further boost occurs before `t=32`, and overhead is ignored.

B runs during `[20,24)`, C during `[24,28)`, and A during `[28,32)`. A waits two turns despite being boosted; a boost does not mean immediate execution or create more CPU. It removes A's old priority disadvantage so round-robin gives A a turn. A progress guarantee also needs fair service within the queue and a workload that cannot insert infinitely many jobs ahead of A. It is not a deadline guarantee or a promise of equal long-term CPU shares.

**Transfer question:** Change the Q2 quantum from 4 to 8 ms, retaining the order and assuming no further boost before `t=44`. When does A start? B runs during `[20,28)` and C during `[28,36)`, so A starts at 36. A longer quantum reduces turn switches but increases A's first-turn wait; counting queues alone cannot predict latency.

## How should you choose quanta and parameters?

There is no single MLFQ configuration that works best for every machine and workload. When designing or reading a configuration, separate at least three decisions: how many queues exist, how long the quantum is at each level, and how often to boost (the interval `S`). The queue count sets the granularity of priority levels; the quanta and `S` determine how long jobs wait, how often the scheduler switches turns, and how long it trusts old behavior.

| Illustrative queue | Priority | Illustrative quantum |
| --- | --- | ---: |
| Q2 | High | 10 ms |
| Q1 | Middle | 20 ms |
| Q0 | Low | 40 ms |

Figure 8.7 in OSTEP uses 10, 20, and 40 ms to illustrate the principle that lower-priority queues can have longer quanta. These are teaching values, not current OS defaults or recommendations. A short quantum near the top lets the scheduler consider short jobs sooner but increases turn switches. A longer quantum lower down reduces switching for CPU-bound jobs, but can make other jobs at that level wait longer.

Ousterhout gives hard-to-choose constants the playful name “voo-doo constants.” A value that looks reasonable on paper can still be wrong for the real workload. Measure response time, waiting time, throughput, and context-switch cost under the target workload; the number of queues alone cannot reveal the best quantum or boost interval.

Periodic boosts improve the chances of jobs that have waited a long time, but also move CPU-bound jobs back up and may affect interactive latency. If boosts happen too often, the scheduler forgets behavioral differences too quickly; if they happen too rarely, low-priority jobs may wait too long. The interval `S` must be evaluated against the workload as well.

### Derive a boost interval from a target CPU share

You can estimate `S` from the highest queue's quantum, but only after stating the assumptions. Assume one CPU, a single long-running CPU-bound job as the only job in the high queue after each boost, a full quantum `q` for that job, boosts every `S` ms, and no context-switch cost. The job then gets `q` ms of CPU per `S` ms, for a share of `q/S`.

If the highest quantum is `10 ms` and the target is at least `5%`, then:

`q / S ≥ 0.05  ⇒  S ≤ 10 / 0.05 = 200 ms`.

So `-B 200` sits at the boundary in this simple model; a shorter interval gives the job a larger share. This is not a universal guarantee under arbitrary load. With several jobs in the high queue, a just-boosted job may wait for its turn; without a bound on the number and order of runnable jobs, a 10 ms quantum alone cannot guarantee a 5% share. Model the contention or measure the real workload.

**Change one assumption:** if the highest quantum becomes `20 ms` and the other assumptions still hold, at least `5%` requires `S ≤ 20 / 0.05 = 400 ms`. With additional high-queue jobs, this calculation is only the ideal share of one full quantum, not a guarantee.

## Different implementations, related goals

MLFQ in the chapter is a policy model. A real OS may use parameter tables, a formula that decays CPU usage, or another mechanism; these approaches do not all follow the same rules.

| Example in OSTEP | Described mechanism | How to read it |
| --- | --- | --- |
| Solaris Time-Sharing (TS) in the book's edition | A configuration table controls priority over a process's lifetime, the quantum at each level, and when to boost. The book reports that the table of its time had 60 levels, quanta from 20 ms to a few hundred milliseconds, and boosts about once per second. | This is a historical snapshot in the book, not a current default. |
| FreeBSD 4.3 in the book's edition | A formula calculates priority based on CPU use; usage decays over time, so priority recovers gradually rather than through a global boost like the chapter's model. | The book does not give the formula here. This description is not a rule for current FreeBSD releases. |

Current Oracle Solaris 11.4 documentation describes TS as a dynamic scheduling class with a `ts_dptbl` table. Its fields include the quantum, the destination queue after quantum expiration, the destination queue on wakeup, and a wait threshold used to prevent starvation. The system also maps priorities within each class to global priorities. This design has related goals but more layers and parameters than the MLFQ diagram. To know a particular machine's configuration, inspect its active table; do not treat the book's historical numbers as defaults.

## Priority levels extend beyond the diagram

In the MLFQ model, “highest queue” means the highest queue in that model. An OS may divide scheduling into multiple classes and reserve higher global priorities for kernel work or real-time tasks. Q2 in the diagram therefore does not mean that an application has the highest priority in the whole system.

Operating systems often let programs or administrators provide **advice** because the OS cannot know every program's intent. On Unix, `nice` can adjust relative scheduling priority; `madvise` suggests how a memory region may be used; a filesystem can also receive hints about prefetching or caching. These hints help the OS choose a policy, but the OS may interpret them according to its own rules. `nice` does not promise a CPU share, run time, or deadline; `madvise` does not change program semantics except where the API explicitly says it does.

## Starvation and priority inversion

A low-priority task may not run while higher-priority tasks remain ready. Aging gradually raises priority with wait time; quotas and weights limit groups. Priority inversion occurs when a high-priority task waits for a lock held by a low-priority task that is preempted by a medium-priority task. Inheritance or priority ceilings help in some schedulers.

## Five rules to remember

1. If A has a higher priority than B, the scheduler chooses A first.
2. If A and B have equal priority, they take turns using Round Robin.
3. A new job starts in the model's highest-priority queue.
4. Once a job uses its CPU allotment at a level, it moves down, even if it spent that allotment across several turns.
5. Under the book's rule, after an interval `S`, all jobs are boosted to the highest queue to reduce starvation and refresh behavioral history.

These are the book's model rules. Quanta, boost mechanics, aging, and scheduling classes outside the model depend on the implementation.

## Check your understanding

**Does a task that yields before its quantum always keep high priority?** A sound MLFQ should account for cumulative allotment.

**Do priority boosts have no effect on throughput?** They can cause churn and change resource allocation.

**Does priority inheritance eliminate all lock contention?** No; it reduces one form of inversion.

**Are the 10/20/40 ms values in the figure current Solaris defaults?** No. They illustrate increasing quanta down the queues; the book also reports different historical Solaris values.

**Does `nice` guarantee a process a fixed CPU share?** No. It is an input to scheduler policy, not a share or deadline promise.

## Sources checked

[OSTEP, Scheduling: The Multi-Level Feedback Queue](https://pages.cs.wisc.edu/~remzi/OSTEP/cpu-sched-mlfq.pdf), §§8.5–8.6, PDF pages 102–104; Figure 8.7 and the “Avoid Voo-doo Constants” / “Use Advice Where Possible” boxes. Chapter 8's homework on PDF page 106 asks how to choose a boost interval for a 10 ms top quantum; the `q/S` example states its simple contention assumptions. The Solaris figures and FreeBSD 4.3 description above are explicitly attributed to the book's edition.

[Official MLFQ simulator README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-mlfq/README.md), checked for the `-B` option and the model's boost behavior.

[Oracle Solaris 11.4: Overview of the Scheduler](https://docs.oracle.com/en/operating-systems/solaris/oracle-solaris/11.4/prog-interfaces/overview-scheduler.html) and [`ts_dptbl(5)`](https://docs.oracle.com/cd/E88353_01/html/E37852/ts-dptbl-5.html), checked for scheduling classes and TS table fields.

Linux [`nice(1)`](https://man7.org/linux/man-pages/man1/nice.1.html), [`sched(7)`](https://man7.org/linux/man-pages/man7/sched.7.html), and [`madvise(2)`](https://man7.org/linux/man-pages/man2/madvise.2.html), used to distinguish policy inputs and hints from scheduler guarantees.

[FreeBSD, The Design and Implementation of the 4.4BSD Operating System](https://docs.freebsd.org/en/books/design-44bsd/), section 2.1.4, is used only to illustrate `nice` in one system; it is not evidence that the FreeBSD 4.3 algorithm described in OSTEP remains current.

## Further reading

Real-time scheduling with deadlines requires different analysis from ordinary MLFQ.
