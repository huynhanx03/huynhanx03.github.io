---
title: "Minimum-cost flow: sending the required amount at minimum total cost"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/min-cost-flow"
series: "Advanced DSA"
seriesOrder: 27
tags: ["graph", "min-cost-flow", "residual-network", "potentials"]
description: "Combine capacity and cost using reverse edges and cheapest residual augmenting paths."
sources:
  - title: "Minimum-Cost Flows — Jeff Erickson, UIUC CS 473 course notes"
    url: "https://courses.grainger.illinois.edu/cs473/fa2024/notes/G-mincostflow.pdf"
  - title: "Min-cost flow — VNOI Wiki"
    url: "https://wiki.vnoi.info/algo/graph-theory/min-cost-flow"
draft: false
updated: 2026-10-28
---

Maximum flow asks how much can be sent. If every route also charges per unit, minimum-cost flow asks for **exactly F** at the lowest total cost. Cheap but insufficient delivery does not satisfy the problem; insufficient network capacity must produce infeasibility or a separate delivered-amount/incomplete status.

This article connects [residual networks](/en/notes/data-structures-algorithms/max-flow/) with shortest paths. To explain successive shortest augmenting paths clearly, first assume nonnegative integer capacities and `F`, finite costs, zero initial flow, and **no negative cycle** in the initial residual network. Nonnegative original costs are a simple sufficient condition for the last assumption.

## First, choose the quantity to optimize

Each edge `e` has a flow limit `0≤f(e)≤capacity(e)` and a cost per flow unit. Total cost is `Σ f(e)·cost(e)`. At every intermediate vertex, inflow must equal outflow. To send exactly `F` from `s` to `t`, net flow leaving `s` must be `F`, and net flow entering `t` must also be `F`.

Three common formulations can return different answers:

- **Send exactly F units at minimum cost:** if the network cannot send all `F`, the request is infeasible.
- **Send as much as possible, then minimize cost:** first find the maximum-flow value `Fmax`, then minimize cost among flows of exactly `Fmax`.
- **Minimize a circulation:** there may be no distinguished source or sink; cycle flows can lower cost without changing delivered amount. This article focuses on the two source-to-sink formulations.

Therefore, a cheap flow smaller than `F` does not replace a feasible exact-`F` answer, and a maximum flow is not necessarily the cheapest flow of that same value.

## Undoing a unit must refund its original cost

Original edge `u→v` with capacity 3, cost 5, and flow 2 has residual forward capacity 1 cost 5 and reverse capacity 2 cost -5. Removing one old flow unit reduces total cost by 5, explaining the negative reverse cost. Even nonnegative original costs do not keep residual costs nonnegative after augmentation.

Each round finds the cheapest residual path, sends `delta=min(bottleneck,F-flow)`, updates residual pairs, and adds `delta*pathCost` to total cost. Reverse edges participate normally; omitting them prevents revising earlier routing.

## One augmentation can change two existing routes

All capacities are 1, with parenthesized costs: `s→a(0),s→b(0),a→b(0),a→t(1),b→t(0)`. The first unit may use `s→a→b→t` at cost 0. The second uses `s→b→a→t` at cost 1, where `b→a` reverses `a→b` at cost 0.

After both rounds, flow on `a→b` returns to 0. Actual routes are `s→a→t` costing 1 and `s→b→t` costing 0, totaling 1. Considering only residual capacity in original directions after the first round would falsely report no second route. If the canceled edge had positive cost, its negative reverse cost would also ensure correct accounting.

```note-visualization
{"id":"min-cost-flow","preset":"normal"}
```

## Potentials relabel edges while preserving path comparisons

Dijkstra needs nonnegative weights, so cannot run directly on potentially negative residual costs. Assign potentials `h[v]` and reduced cost `w'(u,v)=w(u,v)+h[u]-h[v]`. On an `s→t` path, internal potentials cancel: `cost'=cost+h[s]-h[t]`. Every path between those endpoints shifts equally, preserving the cheapest choice.

If reduced costs are nonnegative in the source-reachable residual region, run Dijkstra for `dist'`. Then add `dist'[v]` to `h[v]` for reachable vertices. The shortest-path inequality `dist'[v]<=dist'[u]+w'(u,v)` makes new reduced costs nonnegative on relevant edges. Newly enabled reverse edges along a shortest path have reduced cost 0, allowing Dijkstra again.

In the example above, after the first round every `h` is still 0. The second path `s→b→a→t` has actual cost 1 and reduced edge costs `0,0,1`, so Dijkstra records `dist'(s,b,a,t)=(0,0,0,1)`. Update potentials only for vertices with finite distance:

| Vertex | `s` | `b` | `a` | `t` |
| --- | ---: | ---: | ---: | ---: |
| This round's `dist'` | 0 | 0 | 0 | 1 |
| New `h` | 0 | 0 | 0 | 1 |

After the update, the path edges have reduced costs `0,0,0`; the newly enabled reverse edge `t→a` also has reduced cost 0. Thus the path's actual cost remains 1 even though Dijkstra sees a label of 0. In general, compute `pathCost=dist'[t]-h[s]+h[t]` **with the old potentials before updating them**; do not add `INF` to an unreachable vertex's potential.

With nonnegative original costs, initialize `h=0`. With negative edges but no negative cycle, Bellman–Ford distances can initialize potentials; for globally feasible potentials, temporarily add a super-source with zero-cost edges to all vertices. Before updating potentials, actual path cost is `dist'[t]-h[s]+h[t]`. Use potentials from the same moment rather than mixing pre/post-update values.

## Why does cheapest augmentation preserve optimality?

For a fixed flow value, a positive-capacity negative-cost residual cycle can reduce cost without changing value. Conversely, the difference from a cheaper equal-value flow decomposes into residual cycles, at least one reducing cost. Absence of negative cycles therefore characterizes minimum cost for the current flow amount.

Under the stated starting assumption, zero flow is optimal for value zero. Cheapest augmentation with potential updates preserves absence of improving cycles, making each resulting amount minimum-cost. Reverse edges let this criterion include revisions of earlier decisions.

An initially negative cycle can make zero flow suboptimal even at value zero: a circulation around it lowers cost without sending more from `s` to `t`. A finite-capacity negative cycle does not automatically make the answer unbounded, but requires appropriate circulation/cycle handling. Merely running Bellman–Ford does not repair that starting assumption; this article does not supply a general solver for it.

## Implementation data and bounds

Store `(to,rev,cap,cost)`, creating forward `(c,w)` and reverse `(0,-w)` records together. After Dijkstra, store both `parentVertex` and `parentEdgeIndex`: trace backwards once for the bottleneck and again to update exact pairs. First check that the sink is reachable; otherwise the requested `F` cannot be completed by this procedure.

Integer capacities increase delivered flow by at least 1 per round, so there are at most `F` rounds, often fewer because an entire bottleneck can be sent. With a binary heap that supports decrease-key, one Dijkstra run costs `O((V+E)log V)`, giving `O(F(V+E)log V)` overall. If negative costs require potential initialization, Bellman–Ford adds `O(VE)`. A lazy heap may create many records; on a multigraph, its logarithmic factor must account for the record count rather than assuming `log E=O(log V)`. Because the bound depends on the numeric value of `F`, successive shortest paths can take many rounds when `F` is large even if its input representation is short. `delta*pathCost` and total cost can also overflow `int`; select suitable numeric types and limits.

**Try it:** Why is reverse cost -5? Does maximum matching solve cheapest assignment? Does Bellman–Ford always provide potentials with an initial negative cycle?

**Explanations:** Undoing one unit refunds 5. Maximum matching optimizes pair count, whereas assignment adds a cost objective. A negative cycle prevents suitable finite distances and globally nonnegative reduced costs; fix the assumptions/algorithm before treating it as an ordinary negative-edge Dijkstra problem.

*Further reading: [Minimum-Cost Flows — UIUC CS 473 notes](https://courses.grainger.illinois.edu/cs473/fa2024/notes/G-mincostflow.pdf), §§G.1–G.3; [VNOI — Min-cost flow](https://wiki.vnoi.info/algo/graph-theory/min-cost-flow).*
