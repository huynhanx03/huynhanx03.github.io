---
title: "Dynamic programming: states, transitions, and evaluation order"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/dynamic-programming"
series: "Advanced DSA"
seriesOrder: 3
tags: ["dynamic-programming", "memoization", "tabulation", "invariant"]
description: "Design DP from a recurrence, establish that states retain enough information, and reduce memory."
draft: false
updated: 2026-10-28
---

To count ways of climbing 5 stairs using steps of length 1 or 2, we could enumerate every step sequence. But whenever branches reach stair 3, they face the same remaining two-stair problem. When multiple branches need the same subproblem, these are called **overlapping subproblems**. Dynamic programming saves answers so they can be reused. It organizes a solution around states and dependencies; creating a table alone does not make a DP efficient.

Designing DP starts by stating the question a state answers. Table dimensions come later. An incomplete state incorrectly merges histories with different possible continuations, however quickly the table is computed. In optimization, the condition that an optimal solution can be assembled from suitable optimal subproblem solutions is often called **optimal substructure**. The state must preserve the conditions that make this combination valid.

## Count by the final step

Let `dp[i]` count ways to stand exactly on stair `i`, starting at stair 0. Every route to `i` ends with a step of length 1 from `i-1` or length 2 from `i-2`. These groups are disjoint because their final steps differ; removing that step gives a correspondence with routes to the preceding stair. Thus `dp[i]=dp[i-1]+dp[i-2]` for `i>=2`.

The base `dp[0]=1` counts one way of taking no steps. There are not zero ways: this empty route produces `[1]` and `[2]` when a step is appended. For `n>=1`, `dp[1]=1`. The initial table is:

| Stair i | 0 | 1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ways | 1 | 1 | 2 | 3 | 5 | 8 |

For example, the 5 routes to stair 4 followed by 1, and the 3 routes to stair 3 followed by 2, produce all 8 routes to stair 5. Each route has exactly one final step, preventing double counting.

```note-visualization
{"id":"stairs-bottom-up","preset":"normal"}
```

Each cell takes a constant number of operations, and there are `n+1` cells: `O(n)` time and `O(n)` memory. If only the final answer is needed, retain two consecutive numbers instead of the whole table, reducing memory to `O(1)`. These bounds assume constant-cost machine-integer addition. Counts grow quickly: choose a sufficiently wide type, arbitrary-precision integers, or a modulus as required. Arbitrary-precision addition costs depend on the number of digits.

## The same position need not mean the same state

Suppose two consecutive steps of length 2 are forbidden. Two routes at stair 4, one ending in 1 and the other in 2, have different next choices. Keeping only `i` discards necessary information.

Use `dp[i][last]`, where `last` records whether the final step was 2. A step of length 1 accepts both types at `i-1`; a step of length 2 accepts only the type not ending in 2 at `i-2`. Treat stair 0 as having no preceding step of length 2. The extra dimension retains history that affects the future, without storing the entire route.

A state must retain every part of the past that can change future choices or scores. Two histories can share a state when they have the same legal continuations and each continuation has the same effect on the future. For optimization, keep only the best solution for a state when a worse solution cannot win after the same continuation. For counting, add the numbers of corresponding histories; do not discard them merely because their states match.

Define a state in a complete sentence, such as “the number of ways to reach stair i” or “the LCS length of the two suffixes starting at i and j.” Then check three things: does the state contain all information that affects the remainder; can its next choices be described from the state alone; and which state gives the original answer? If any answer is unclear, expand or redesign the state before writing loops.

## Choose when to evaluate a state

Top-down starts with `ways(n)`, recurses through the formula, and caches results. Without caching, calls such as `ways(n-2)` recur many times. Memoization reuses their answers, often computing only reached states, but still uses the call stack. Distinguish “not computed” from a valid result of 0; a separate `seen` array makes this explicit.

```note-visualization
{"id":"stairs-memo","preset":"normal"}
```

Bottom-up chooses an order in which dependencies are available first. Increasing stair indices work because `i-1,i-2<i`. For more complex states, draw edges from a dependency to the state using it: if the graph is a DAG, a topological order gives a valid evaluation order. Top-down computes only reached states, but recursion depth can overflow the call stack; bottom-up often computes some unreachable states but avoids recursive calls.

Each dependency must move toward a solved state or decrease a measure with a lower bound. Memoization does not resolve a cycle: if `solve(x)` calls `solve(x)` while `x` is still being computed, there is no answer to return. A state can be expanded to make the relation acyclic. For example, `d[k][v]` can mean the shortest path to `v` using at most `k` edges. Set `d[0][s]=0` and start every other vertex at infinity; then `d[k][v]=min(d[k-1][v], min_{(u,v)∈E}(d[k-1][u]+w(u,v)))`. Every state at layer `k` depends only on layer `k-1`, so increasing `k` is a valid order. This is the dynamic-programming view of Bellman–Ford; [Shortest paths](/en/notes/data-structures-algorithms/shortest-paths/) covers the algorithm and its conditions.

## Count states before guessing the complexity

With `S` states and `C` choices to examine per state, running time is often `O(S·C)`; more exactly, sum the processing cost across states. LCS has `(m+1)(n+1)` states and a constant number of choices per state, so it runs in `O(mn)`. The basic LIS recurrence has `n` states, but each may inspect up to `n` later positions, so it runs in `O(n²)`. A full table usually needs `O(S)` memory, plus storage for `parent` pointers when reconstructing a solution. Table dimensions alone do not determine time or memory; count states, branches, and retained data.

Subset sum shows that the number of states may depend on input values. Let `can[i][t]` ask whether a subset of the first `i` numbers sums to `t`. For `n` numbers and target `T`, the direct method has `O(nT)` states and time. `T` takes about `log₂T` bits to encode, so `O(nT)` is not always polynomial in the input length; it is pseudopolynomial time. This is useful when `T` is moderate, but can be too slow when `T` is very large even if its written representation is short. [Three DP patterns](/en/notes/data-structures-algorithms/dp-classics/) explores subset-sum and knapsack table updates.

For min/max, do not use `0` for every unreached state when `0` is also a valid answer. Represent unreachable states explicitly, for example with `+∞` for minimization or a `reachable` flag; in counting problems, `0` usually means there are no ways. A base case must describe the empty subproblem correctly: `dp[0]=1` for stair counting because there is exactly one way to do nothing, while an empty-subarray maximum may use `0`, depending on the problem's rules.

## From a recurrence to proof and reconstruction

Prove correctness in evaluation order: establish the bases, assume preceding states are correct, classify all choices for the current state, then use the appropriate sum, minimum, or maximum. Counting requires no duplicates; optimization requires every best solution to be covered by a transition and every transition to produce a valid solution.

An optimal value alone may not suffice to output a route or decisions. Store `parent`/choices per state, or reconstruct from the complete table. Rolling arrays may erase information needed for reconstruction. Even when only the value matters, in-place updates must distinguish cells from the old and new rounds; [Three DP patterns](/en/notes/data-structures-algorithms/dp-classics/) shows how iteration direction changes knapsack.

## Rebuild the state for a variation

**1.** What recurrence allows steps of length 1, 2, or 3? **2.** What if landing on stair 3 is forbidden? **3.** Why is `dp[i]` insufficient when consecutive steps of length 2 are forbidden?

**Explanations:** Sum `dp[i-d]` for `d∈{1,2,3}` with `i-d>=0`, retaining `dp[0]=1`. For a forbidden landing, set `dp[3]=0` and compute later states; a two-stair step may jump over it if only landing is prohibited, whereas a prohibition on crossing it requires different transitions. The consecutive-step rule needs the previous step type, so histories at the same stair cannot yet be merged into one state.

## Sources and further reading

MIT OpenCourseWare, [6.006 — Lecture Notes](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/lecture-notes/): Lecture 15 presents subproblem definitions, recurrences, topological order, bases, the original answer, and time analysis; Lecture 16 uses LCS/LIS to illustrate state expansion; Lecture 17 connects topological order to Bellman–Ford and Floyd–Warshall; Lecture 18 explains subset sum and pseudopolynomial time. Continue with [Three DP patterns](/en/notes/data-structures-algorithms/dp-classics/) for table-order rules in concrete problems.
