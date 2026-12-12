---
title: "Lottery and stride: trace shares across CPU turns"
category: "Operating System"
tags: ["operating-system", "scheduling", "fairness"]
description: "Calculate lottery probabilities, find a winning ticket, measure short-term deviation, and trace stride scheduling's pass values."
updated: 2026-10-29
translationKey: "operating-system/lottery-scheduling-stride"
---

Suppose A should receive about 75% of CPU turns and B 25%. Give A tickets `0` through `74`, B tickets `75` through `99`, then draw one of the 100 tickets each quantum. If 63 is drawn, A runs; if 85 is drawn, B runs. Over many turns, the expected ratio follows the ticket ratio; in a short window, the two jobs may receive noticeably different proportions.

## Trace a lottery sample instead of looking only at its expectation

OSTEP gives 20 winning tickets for the A=75, B=25 example: `63, 85, 70, 39, 76, 17, 29, 41, 36, 39, 10, 99, 68, 83, 63, 62, 43, 0, 49, 49`. Values below 75 belong to A; the rest belong to B. Counting the sequence gives A 16 wins and B 4: an observed 80/20 split against an expected 75/25.

Lottery does not “correct” the result to the target after each quantum. With more independent draws, the observed ratio usually gets closer to the expected ratio, but no finite point guarantees exactness. A job can also lose many draws in a row, so lottery provides neither a hard wait bound nor a deadline guarantee.

Randomness has several benefits in the model: decisions are lightweight, require ticket counts rather than exact per-turn accounting of CPU received by every job, and avoid some fixed periodic patterns. But randomization does not remove variation; a random sequence can still create a long tail wait in one run.

## Find the winning ticket in a list

Suppose a list contains A=100 tickets, B=50, and C=250, for 400 total. The lottery chooses `winner=300` from the range 0 to 399. Tickets occupy half-open intervals:

| Job | Ticket interval | Cumulative total after job |
| --- | --- | ---: |
| A | `[0, 100)` | 100 |
| B | `[100, 150)` | 150 |
| C | `[150, 400)` | 400 |

300 belongs to C's interval, so C runs. A direct implementation accumulates ticket counts while walking the list until the total becomes **greater than** the winner; this takes `O(n)` for `n` jobs. Putting high-ticket jobs first can reduce the average number of nodes visited for some distributions, but does not change the probability of a win. An unbalanced list also does not give the first job extra chances when the ticket range and cumulative sums are correct.

A common boundary bug is choosing from `[0, total]` instead of `[0, total)`. If `winner` can equal `total`, no ticket interval contains it. Check the random range and the `cumulative > winner` condition together.

## Measure fairness in one particular sample

To illustrate variation when two jobs have equal tickets, the book defines `U = earlier completion time / later completion time`. If two jobs each need 10 units but the first finishes at 10 and the second at 20, `U=10/20=0.5`; if they finish close together, U is near 1. This is a metric for a specific two-job experiment, not a general definition of fairness for every scheduler.

In the book's experiment, two jobs each have 100 tickets and the same length `R`; the simulator runs 30 trials for each length from 1 to 1000 quanta. For short jobs, one often finishes well ahead of the other and average U is low; for larger `R`, average U approaches 1. An individual run can still vary. Increasing the quantum reduces the number of draws for the same CPU workload, so completion results should be compared with the quantum recorded.

## Stride turns probability into trackable progress

**Stride scheduling** gives each job a stride inversely proportional to its tickets. Choose a large constant `K`; `stride = K / tickets`. Each job keeps a `pass` value, initially 0 in this example. For every turn, the scheduler picks the job with the smallest pass, runs it for one quantum, then adds that job's stride to its pass.

With `K=10,000`, A=100 tickets has stride 100, B=50 has stride 200, and C=250 has stride 40. All start with pass 0; when tied, choose A first in this example:

| Pass A before turn | Pass B before turn | Pass C before turn | Selected job | That job's pass after turn |
| ---: | ---: | ---: | --- | ---: |
| 0 | 0 | 0 | A | A=100 |
| 100 | 0 | 0 | B | B=200 |
| 100 | 200 | 0 | C | C=40 |
| 100 | 200 | 40 | C | C=80 |
| 100 | 200 | 80 | C | C=120 |
| 100 | 200 | 120 | A | A=200 |
| 200 | 200 | 120 | C | C=160 |
| 200 | 200 | 160 | C | C=200 |

At this boundary, every pass is 200. Across eight turns, A ran 2 times, B once, and C 5 times—exactly the ticket ratio `100:50:250 = 2:1:5`. If passes tie, the chosen order depends on the tie-breaker; this trace starts by choosing A, then the smallest pass is unique until the end of the cycle.

Stride reduces short-term variation because the scheduler tracks accumulated progress instead of drawing randomly. In return, `pass` is global state that needs careful handling. If every new job is assigned pass 0 after existing jobs have advanced, it may run repeatedly until it catches up. Initializing a new job's pass is an important policy decision; the book identifies this as something lottery handles more simply because lottery can add tickets and update the total without per-job progress state.

## Share is not absolute priority or a deadline

Tickets matter when jobs are runnable and competing for CPU. A job blocked for I/O does not run just because it has many tickets. Tickets also do not solve the assignment problem: users may not know how many tickets each workload should receive, and self-increasing tickets is only safe inside a trusted group.

Proportional-share algorithms are useful when resource portions are easy to define, such as dividing CPU among VMs on one host. But I/O, share selection, and user-visible latency make real scheduling harder. The book notes that lottery and stride did not become common general-purpose CPU schedulers; MLFQ and other system schedulers handle varied behavior more naturally. Do not infer that MLFQ is lottery or that every Linux scheduler uses stride.

## Check the mechanisms

**A has 3 tickets and B has 1. Can A win only 4 of 8 turns?** Yes. A has a 3/4 chance on each draw, but exact proportions are not guaranteed in a short sample.

**With stride A=100, B=50, C=250 tickets and K=10,000, which job has the lowest pass after the trace above?** None; all are 200. The next turn needs a tie-breaker, after which the selected job's stride is added.

**Because stride gets the exact ratio at the end of a cycle, must it be fairer than lottery to a new job?** No. If a new job's pass starts too low, it can receive too many turns before catching up. The algorithms handle state differently.

## The `lottery.py` homework: from seeds to fairness

A fixed seed makes the same workload and draw sequence reproducible; it does not make the lottery fairer. With the default `-q 1`, these commands reproduce the inputs and finish times produced by the simulator's algorithm:

```sh
./lottery.py -j 3 -s 1 -c
./lottery.py -j 3 -s 2 -c
./lottery.py -j 3 -s 3 -c
```

| Seed | Generated jobs as `(CPU needed, tickets)` | Per-job finish times |
| ---: | --- | --- |
| 1 | J0 `(1,84)`, J1 `(7,25)`, J2 `(4,44)` | J0 `t=2`, J2 `t=6`, J1 `t=12` |
| 2 | J0 `(9,94)`, J1 `(8,73)`, J2 `(6,30)` | J0 `t=14`, J1 `t=22`, J2 `t=23` |
| 3 | J0 `(2,54)`, J1 `(3,60)`, J2 `(6,6)` | J1 `t=4`, J0 `t=5`, J2 `t=11` |

For seed 1, the first six selected jobs are `J2, J0, J1, J2, J2, J2`. J0 needs only one unit of CPU but does not finish at `t=1`: it wins the second draw and finishes at `t=2`. When solving by hand, track the actual draw sequence as well as the ticket probabilities; probability determines selection chances, while completion time depends on the realized sequence.

### A large ticket imbalance

Try `./lottery.py -l 10:1,10:100 -c`. With the default seed `0` and quantum 1, J1 wins the first 10 turns and finishes at `t=10`; J0 then receives the remaining 10 turns and finishes at `t=20`. In this particular run, J0 does not run before J1 completes.

While both jobs are alive, J0 wins a turn with probability `1/101`, and J1 with `100/101`. J1 needs 10 wins to finish, so the probability that J0 gets no turn before J1 completes is `(100/101)^10`; the probability that J0 runs at least once is `1 - (100/101)^10 ≈ 9.47%`. The expected number of J0 turns before J1 finishes is `10 × (1/100) = 0.1`. One seed may give J0 no turn; another may give it a few. Once J1 finishes, the remaining J0 still runs to completion in this finite workload.

### Equal jobs and a larger quantum

For `./lottery.py -l 100:100,100:100 -s <seed> -c`, define `U = earlier finish time / later finish time`. The first five seeds give:

| Seed | J0 finishes | J1 finishes | `U` |
| ---: | ---: | ---: | ---: |
| 1 | 200 | 196 | 0.980 |
| 2 | 200 | 190 | 0.950 |
| 3 | 196 | 200 | 0.980 |
| 4 | 200 | 199 | 0.995 |
| 5 | 200 | 181 | 0.905 |

The mean for these five runs is `0.962`; it is only a small sample. Changing quantum `q` changes how many draws occur for the same total CPU work. To see the effect more clearly, keep two jobs at 100 units with 100 tickets each, then average `U` across seeds `1..30`:

| Quantum `q` | Mean `U` | Min–max across 30 seeds |
| ---: | ---: | ---: |
| 1 | 0.945 | 0.875–0.995 |
| 2 | 0.935 | 0.840–0.990 |
| 5 | 0.883 | 0.675–0.975 |
| 10 | 0.852 | 0.650–0.950 |
| 20 | 0.767 | 0.600–0.900 |

In this sample, a larger quantum means fewer draws, so each skewed decision has a longer effect and the jobs' completion times tend to separate more. This is an observation from 30 chosen seeds, not a rule that every seed's `U` must fall when the quantum changes.

Read completion times at the simulator's time resolution. Each turn advances the clock by the full `q`, even when a job needs less than one quantum to finish: with `timeleft=1` and `q=2`, the job's work is done, but its completion is recorded at the end of the two-unit turn. If a runtime is not divisible by the quantum, the simulator therefore rounds its completion time up to a quantum boundary. This is a homework-simulator convention, not a general rule about when a real process exits. The tables above use jobs of length 100 and quanta 1, 2, 5, 10, and 20, all of which divide 100, so they have no partial final quantum to round.

### Recreate Figure 9.2 and add stride

To build the lottery curve, for each job length `R` from 1 to 1000, run 30 seeds with `R:100,R:100`; calculate `U` for each run, then plot mean `U` against `R`. As `R` grows, each job gets more draws and the mean curve generally approaches 1, although individual seeds still vary. Repeat with different ticket ratios, quantum sizes, job counts, or metrics such as share deviation and longest wait.

With stride, two jobs with equal tickets, equal run time `R` quanta, and a fixed tie-breaker alternate. One finishes after `2R−1` quanta and the other after `2R`, so `U=(2R−1)/(2R)`. The stride line has no seed-to-seed spread; it starts at `0.5` when `R=1` and steadily approaches `1`. This assumes both jobs arrive together, equal tickets, one CPU, quantum 1, and no newly added job with a skewed initial `pass`.

## Transfer questions

**With 1 ticket versus 100, does the default seed let J0 run before J1?** No: J1 wins the first 10 turns. That does not make J0's probability zero; its chance of running at least once before J1 finishes is about `9.47%`.

**If the quantum grows from 1 to 20, do equal-ticket jobs still get exactly 50/50 on each draw?** The selection chance remains 50/50, but there are only 10 turns instead of 200 across the workload; each turn lasts longer, so finish times can diverge more.

**Does stride have the same seed-dependent randomness?** No. With the same initial state and tie-breaker, stride is deterministic; changing the seed does not change its trace.

## Sources checked

*Operating Systems: Three Easy Pieces*, Chapter 9, §§9.1–9.7 (PDF 107–114), Figures 9.1–9.3; the `lottery.py` homework on PDF 116. Command formats and seed behavior were checked against the [official README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-lottery/README.md) and [simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-lottery/lottery.py). The seed and summary results above were computed by replaying the source algorithm; seed 0 was checked turn by turn against the README example. The official simulator file itself was not run; the 30-seed sample is not a general conclusion.

## Read next

[Proportional CPU sharing](/en/notes/operating-system/proportional-share-scheduling/) explains assigning shares to groups, ticket currency, transfer, and the limits of mapping the model to Linux.
