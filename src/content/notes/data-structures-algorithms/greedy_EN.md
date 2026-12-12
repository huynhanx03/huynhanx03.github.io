---
title: "Greedy algorithms: local choices with a global optimality proof"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/greedy"
series: "Advanced DSA"
seriesOrder: 2
tags: ["greedy", "exchange-argument", "interval-scheduling"]
description: "Distinguish a greedy intuition from a proof using interval scheduling and counterexamples."
draft: false
updated: 2026-10-28
---

One room can host one job at a time. Jobs have fixed start and end times; we want to accept as many as possible. Choosing the earliest start sounds plausible, but one all-day job can block many short jobs. A greedy algorithm needs a precise criterion and a proof that committing to it preserves an optimal solution.

Greedy algorithms build a solution without revisiting choices. A correctness proof usually shows that a local choice can appear in some optimum—the **greedy-choice property**—and that the remaining problem keeps the same structure to solve next—**optimal substructure**. The choice need not belong to every optimum; it is enough that at least one optimum agrees with it.

## Which opportunities does an early finish preserve?

Jobs are intervals `[start,end)`, assuming `start<end` here. A later job is compatible when it starts `>=` the preceding finish. Earlier finishing leaves more time available. Sort by increasing `end`, then accept the next job that does not conflict with the last accepted one.

For `[0,6),[1,3),[3,5),[5,7)`, finish order puts `[1,3)` first. Accept `[3,5)` because it starts at 3; reject `[0,6)` because its start precedes 5; accept `[5,7)`. The result contains 3 jobs. The rule chooses the earliest release time at each step, rather than the shortest individual duration.

```go
type Interval struct { Start, End int }

func SelectMax(intervals []Interval) []Interval {
    sort.Slice(intervals, func(i, j int) bool {
        return intervals[i].End < intervals[j].End
    })
    chosen := make([]Interval, 0)
    for _, in := range intervals {
        if len(chosen) == 0 || in.Start >= chosen[len(chosen)-1].End {
            chosen = append(chosen, in)
        }
    }
    return chosen
}
```

This Go declaration needs `import "sort"` and sorts the input slice in place; copy it first to preserve original order. Checking `len(chosen)` avoids an artificial `lastEnd` sentinel that could mishandle negative times. Empty input returns an empty schedule.

The `Start<End` contract requires positive durations. Allowing `Start==End` needs explicit compatibility and tie-handling conventions; sorting only by `End` does not resolve every empty-interval convention. Positive-duration jobs sharing a finish may be considered in either order: they leave the same boundary for subsequent jobs.

## Prove the choice with one exchange

Let `g` finish earliest and `o` be the first job in an optimum schedule. Since `end(g)<=end(o)`, every job after `o` also starts no earlier than `end(g)`. Replacing `o` with `g` loses no subsequent job and preserves the count. Hence an optimum starts with `g`.

After choosing `g`, discard intervals starting before its finish. The remaining task has the same form on the remaining time. Repeating the exchange argument and inducting on remaining jobs proves the whole schedule optimal. This connects the local choice to the global objective beyond the intuition that finishing early is good.

Sorting takes `O(n log n)` and one scan takes `O(n)`. The result stores at most `n` intervals; sorting's auxiliary storage depends on implementation. Accepted decisions are never retried.

A **feasible** schedule simply has no overlapping jobs. A **maximal** schedule cannot accept another job, while a **maximum** schedule contains the most jobs among all feasible schedules. Maximal does not mean maximum: shortest-first can produce a schedule to which no job can be added while still missing a larger schedule. A greedy proof must establish global maximum cardinality.

```note-visualization
{"id":"interval-scheduling","preset":"normal"}
```

## Break another rule with a small input

Earliest-start selection takes `[0,10)` and blocks `[1,2),[2,3),...,[9,10)`. Shortest-duration selection can fail too: `[0,3)` and `[3,6)` are compatible, but shorter `[2,4)` intersects both. Taking it first yields only one job instead of two.

Likewise, coin denominations `[1,3,4]` and target 6 give largest-first `4+1+1`, while `3+3` uses fewer coins. The same denominations with target 5 give the optimal greedy result `4+1`. Success on a few targets does not prove correctness for a denomination system.

```note-visualization
{"id":"greedy-coin-counterexample","preset":"normal"}
```

## When the objective changes, the old rule may fail

In the problem above every job has equal value, so the objective is to maximize **count**. If each job has a weight, the objective becomes maximizing **total weight**. Consider `[0,5)` with weight 100, `[0,2)` with weight 40, and `[2,4)` with weight 40. Earliest-finish selects the two short intervals for 80; the single long interval is worth 100. Finishing early no longer preserves the objective's value.

After sorting by finish time, number intervals from 1 to `n`. Let `p(i)` be the largest index less than `i` with `end[p(i)]<=start[i]`, or 0 if no earlier interval is compatible. Let `best[i]` be the maximum total weight among the first `i` intervals. For interval `i`, either skip it and keep `best[i-1]`, or take it and combine its weight with the best compatible prefix `best[p(i)]`:

`best[i]=max(best[i-1], weight[i]+best[p(i)])`, with `best[0]=0`.

This is dynamic programming: the take/skip decisions lead to already solved subproblems. Binary-search each `p(i)`, then compute the `n` states in order for `O(n log n)` time and `O(n)` memory. See [Dynamic programming: states, transitions, and evaluation order](/en/notes/data-structures-algorithms/dynamic-programming/).

## Identify the assumption supporting the exchange

For fractional knapsack, a unit of weight from a high-ratio item can replace one from a lower-ratio item without decreasing value. Divisibility makes the exchange possible. In 0/1 knapsack arbitrary fractions cannot be exchanged, so the ratio rule loses its guarantee. [Branch and bound](/en/notes/data-structures-algorithms/branch-and-bound/) uses the fractional solution as a bound rather than an integer solution.

Greedy also appears in [MST through the cut property](/en/notes/data-structures-algorithms/minimum-spanning-trees/), fractional knapsack through exchanging fractional weight, and [Huffman coding](/en/notes/data-structures-algorithms/data-compression/) through a proof that the two least frequent symbols can be siblings at maximum depth. Each problem needs its own proof; the label “greedy” does not transfer one rule to another. If no safe choice is apparent, look for a small counterexample or consider fuller state descriptions such as DP.

**Try it:** Why do positive-duration jobs with the same finish need no tie-break for optimal count? Where does shortest-first fail on `[0,3),[2,4),[3,6)`? How many coins make 6 with `[1,3,4]`? With `[0,5)` weighted 100, `[0,2)` weighted 40, and `[2,4)` weighted 40, which jobs should be selected?

**Explanations:** Either equal-finish choice leaves the same possible continuations, preserving the exchange proof. `[2,4)` is shortest but blocks both mutually compatible alternatives. Target 6 needs two coins `3+3`; greedy uses three and is not optimal. With weights, choose `[0,5)` for 100, exceeding the two short intervals' combined 80.

## Sources and further reading

MIT OpenCourseWare, [6.046J Lecture 1: Interval Scheduling](https://live.ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/ff2a7015ff913fc01f0381d8f5126a9a_MIT6_046JS15_lec01.pdf) presents earliest-finish selection, an exchange-and-induction proof, and shows that weighted scheduling needs dynamic programming. [Lecture 2: Interval Scheduling](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2012/7f4951b37f95a0046b215c6abec3af59_MIT6_046JS12_lec02.pdf) adds the runtime after sorting and a weighted-scheduling method.
