---
title: "Maximum flow: residual networks and minimum cuts"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/max-flow"
series: "Advanced DSA"
seriesOrder: 16
tags: ["max-flow", "residual-network", "min-cut", "edmonds-karp", "dinic"]
description: "Understand reverse edges, augmenting paths, and optimality certificates from cuts."
draft: false
updated: 2026-10-28
---

A network has several routes from source `s` to sink `t`, each with limited capacity. Finding one route is insufficient: an early choice can block routes needed later. Maximum flow retains both the ability to send more and to retract earlier decisions.

The network is directed with nonnegative capacities. Each original edge carries `0<=f<=c`. At vertices other than `s,t`, total inflow equals outflow: no goods appear or disappear. Flow value is net outflow from the source, outgoing minus incoming. The objective maximizes this value without assigning route costs.

## A reverse edge permits undoing an earlier choice

An original `u→v` edge of capacity 5 carrying 3 gives residual forward capacity 2 and reverse `v→u` capacity 3. Moving forward increases original flow; moving backward reduces it. These are not two independent original transport edges.

Consider capacity-1 edges `s→a,s→b,a→b,a→t,b→t`. First choose `s→a→b→t`, reaching value 1 and saturating `s→a` and `b→t`. Searching only unused original directions seems to find no route. Residual path `s→b→a→t` remains: `b→a` cancels flow on `a→b`. Afterwards actual flow follows `s→a→t` and `s→b→t`, reaching 2. Reverse edges revise routing without rebuilding everything.

```note-visualization
{"id":"max-flow-augment","preset":"normal"}
```

An augmenting path uses positive residual capacity. Let `delta` be its minimum capacity, adjust original flow in the appropriate directions, and update both residual records. The bottleneck prevents exceeding capacity. Intermediate vertices receive and send the same additional `delta`, preserving conservation; total value increases by `delta`.

## Path selection determines the time bound

Ford–Fulkerson repeatedly finds any augmenting path. Integer capacities preserve integer residuals and `delta`, so each round increases flow by at least 1 and there are at most `F*` rounds, where `F*` is maximum flow. A path search takes `O(V+E)`, producing a value-dependent bound, not a polynomial guarantee in capacity bit length.

For arbitrary real capacities, particularly irrational ones, unfavorable path choices can fail to terminate. Removing integrality also removes the “at least one unit” argument.

Edmonds–Karp uses BFS for a residual path with the fewest edges. Residual BFS distances do not decrease over augmentations. An edge can repeatedly become a saturated bottleneck only after relevant path lengths increase; this bounds augmentations by `O(VE)`. Each BFS costs `O(V+E)`, giving the standard `O(VE²)` bound for conventional network representations, independent of numeric flow value.

## Dinic handles a whole layer of shortest paths per phase

Edmonds–Karp augments one BFS path and runs BFS again. Dinic also uses BFS, but groups all currently shortest paths into a **layered network** and finds a **blocking flow** before the next BFS.

1. Run BFS on positive-residual edges; `level[v]` is the minimum number of edges from `s` to `v`.
2. Keep only edges `u→v` where `level[v]=level[u]+1`. Every kept edge moves to the next layer, so the layered network is acyclic.
3. DFS sends flow through edges that still have capacity in this network. `current[v]` records the next edge of each vertex that has not been ruled out; a saturated edge or one that can no longer lead to `t` need not be rescanned in this phase.
4. Continue until no `s→t` path remains in the layered network. The result is a blocking flow: every path in the current shortest-path layer has at least one saturated edge. It need not be a maximum flow of the full residual network.

Take capacity-1 edges `s→a`, `a→t`, `s→b`, `b→c`, `c→t`. In the first phase, `level(s)=0`, `level(a)=level(b)=1`, and `level(c)=level(t)=2`. Edge `c→t` is excluded because its endpoints have the same level. Path `s→a→t` carries 1 and blocks every path in this phase. The next BFS finds `s→b→c→t` at levels `0,1,2,3`, carrying one more unit. Total flow is 2. This trace shows why a blocking flow finishes only one phase; the algorithm must build new levels afterwards.

One BFS phase costs `O(V+E)`. With `current` pointers to avoid rescanning edges that cannot be used, DFS finds a blocking flow in `O(VE)`; the shortest remaining path length increases after each phase, so there are fewer than `V` phases. The general bound is `O(V²E)` time and `O(V+E)` memory. Sharper bounds require special network structure; they do not follow merely because every capacity is 1.

## A cut turns the result into an optimality certificate

A cut `(S,T)` has `s∈S,t∈T`. Its capacity sums **original** edge capacities from `S` to `T`. Summing conservation equations inside `S` cancels internal edges: flow value equals forward cut flow minus reverse cut flow, and cannot exceed cut capacity. Every cut therefore upper-bounds every feasible flow.

When no augmenting path remains, let `S` contain vertices reachable from `s` by positive residual edges. Every original `S→T` edge is saturated, or its destination would be reachable. Every original `T→S` edge carries zero flow, or its reverse residual edge would reach `T` from `S`. Flow value thus equals this cut's capacity. Reaching an upper bound proves both maximum flow and minimum cut.

```note-visualization
{"id":"min-cut","preset":"normal"}
```

Two independent routes with bottlenecks 2 and 3 carry 5. If their source-outgoing edges have capacities 2 and 3, the cut containing only `s` has capacity 5. We have both a feasible value 5 and a certificate ruling out anything larger, rather than merely trusting termination.

## Preserve residual pairs in code

Every residual record should store its counterpart's index `rev`. Parallel edges and opposite-direction original edges create records with identical endpoints but different roles. Updating by endpoint pair alone can undo the wrong edge. A matrix is possible with consistent aggregation/representation conventions, but one cell must not be assumed to retain all edge identities for tracing individual edges.

Use types wide enough for capacities and total flow; require valid, usually distinct source/sink vertices. Verify sink reachability before tracing parents, or the code will read a nonexistent augmenting path.

**Check yourself:** What residual capacities remain for capacity 5 carrying 3? Why must final-cut `T→S` original edges carry zero? How does omitting reverse edges break the five-edge example? Why may Dinic's blocking flow not be a maximum flow of the whole residual network?

**Explanations:** Forward 2 and reverse 3. Positive reverse-direction flow would create a residual `S→T` edge, contradicting reachability. Without reverse edges the example gets stuck at 1 despite a final two-route flow; the missing state transition is a modeling error, not merely an unlucky route choice. A blocking flow blocks every path in the current layered graph; longer paths remain for later phases.

## References

- [E. A. Dinitz, “An algorithm for the solution of the problem of maximal flow in a network with power estimation” (1970)](https://www.cs.bgu.ac.il/~dinitz/D70.pdf): the original polynomial maximum-flow algorithm.
- [Dinitz, algorithms handout](https://www.cs.bgu.ac.il/~dinitz/Course/Algs-10/exam-handout-10.pdf), pages 3–4: layered-network construction, blocking flow, edge saturation, and pruning unusable parts.
- [MIT 6.046J, Lecture 14: Network Flow & Applications](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/bdafe05f4f3c20cabfd08d2fbd099f63_MIT6_046JS15_lec14A.pdf), pages 1–4 and 14–16: the max-flow/min-cut proof and Edmonds–Karp bound.
