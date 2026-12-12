---
title: "Minimum spanning trees: Kruskal, Prim, and the cut property"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/minimum-spanning-trees"
series: "Advanced DSA"
seriesOrder: 15
tags: ["mst", "kruskal", "prim", "cut-property"]
description: "Trace Kruskal and Prim, prove safe choices, and use an MST for path and forced-edge problems."
draft: false
updated: 2026-10-28
---

Connecting locations with the cheapest cable network does not require the shortest route between every pair. The objective minimizes total network cost. In a connected weighted undirected graph, a spanning tree has `V-1` edges connecting all vertices without cycles; a **minimum spanning tree (MST)** is a spanning tree with the lowest total weight.

Negative weights are valid. Every spanning tree has exactly `V−1` edges, so its total is still defined; a negative edge does not make the problem infeasible. A disconnected graph has no spanning tree covering all vertices; instead find a minimum spanning forest, one MST per component.

## Contract a known edge to get a smaller problem

Suppose we know that an edge `e` belongs to an MST. Contract its endpoints into one new vertex, then solve the MST problem on the contracted graph. If `T'` is an MST after contraction, expanding the new vertex and adding `e` gives an MST of the original graph. To see why, take an MST `T*` containing `e`; after contraction, `T*` is still a spanning tree of the smaller graph. Since `T'` is minimum there, `weight(T') ≤ weight(T*/e)`. Add `e` to both sides: the expanded tree is no heavier than `T*`, so it is optimal too.

After contraction, several edges may connect the same pair of new vertices. Keep only the lightest one: if a tree used a heavier parallel edge, replacing it with the lighter edge would connect the same components at lower total cost. The contraction lemma gives optimal substructure, but it does not tell us which edge belongs to an MST. Guessing an edge and trying many choices still creates many branches. The cut property below lets us select a safe edge without guessing.

## A cut provides a provably safe choice

A cut partitions vertices into nonempty `S` and `V\S`. A lightest crossing edge can belong to an MST. Take an MST excluding that edge `e`; adding it forms a cycle. Its old endpoint-to-endpoint path contains another crossing edge `f`. Since `w(e)<=w(f)`, replacing `f` with `e` yields a spanning tree no heavier.

When edges have already been selected, maintain the invariant that some MST contains all of them. Use that particular MST for the exchange above and choose a cut that crosses none of the selected edges. Then removed edge `f` is not committed, so the exchange preserves previous choices. The resulting MST contains both the old set and the new edge, preserving the invariant. This is the safety property Kruskal and Prim need, stronger than saying a light edge belongs to some unrelated MST.

```note-visualization
{"id":"mst-cut","preset":"normal"}
```

## Kruskal merges currently disconnected components

Sort edges by increasing weight. For `(u,v)`, if its endpoints belong to different sets in [DSU (Disjoint Set Union)](/en/notes/data-structures-algorithms/union-find/), accept the edge and merge the sets; otherwise reject it because it would form a cycle. DSU exactly represents components of the accepted forest.

Following the DSU state shows what the algorithm protects. Consider edges `A-B=1`, `B-C=2`, `A-C=3`, `C-D=4`, `B-D=5`, `D-E=6`, and `C-E=7`. Kruskal examines them in increasing order:

| Edge | Components before examining it | Decision | Reason |
| --- | --- | --- | --- |
| `A-B (1)` | `{A} {B} {C} {D} {E}` | Accept | Joins two different components |
| `B-C (2)` | `{AB} {C} {D} {E}` | Accept | Adds a new component to the forest |
| `A-C (3)` | `{ABC} {D} {E}` | Reject | `A` and `C` already have a path; this edge would form a cycle |
| `C-D (4)` | `{ABC} {D} {E}` | Accept | Joins two different components |
| `B-D (5)` | `{ABCD} {E}` | Reject | Its endpoints are already connected |
| `D-E (6)` | `{ABCD} {E}` | Accept | Brings `E` into the network |

At this point the algorithm has `V−1 = 4` edges, so it stops; `C-E (7)` cannot improve the total. The tree weighs `1+2+4+6=13`. Every accepted edge joins different components, so it cannot create a cycle. If the input graph is connected, continuing with the lightest edge that joins the last two components yields `V−1` edges connecting all vertices.

Rejecting an edge in one Kruskal run does not mean that edge belongs to no MST. Equal-weight edges can replace one another; a single run chooses one optimal alternative. The classification section below shows how to identify all such choices.

To see why each accepted edge is safe, use a current DSU component as one side of a cut. Every accepted edge stays wholly on one side or the other. The edge Kruskal examines is the lightest unprocessed edge that can cross this cut: any lighter crossing edge was already examined and would have joined the two sides. The cut exchange therefore never removes an earlier committed choice.

Sorting `E` edges costs `O(E log E)`. Union by size/rank with path compression contributes near-linear total DSU work; graph and DSU storage use `O(V+E)`. Finishing below `V-1` accepted edges on a disconnected graph produces a minimum spanning forest, not a tree connecting everything.

```note-visualization
{"id":"kruskal","preset":"normal"}
```

## Prim grows one tree across its boundary

Start at one vertex with set `S` of included vertices. Repeatedly choose the lightest edge from `S` outward. Cut `(S,V\S)` respects the current tree, making the edge safe; it introduces one outside vertex and no cycle.

Prim looks like Dijkstra because both often use a priority queue, but they order different values. Prim stores **the weight of a single edge connecting a vertex to `S`**; Dijkstra stores **the total length of a path from its source**. Since Prim compares only edges crossing the cut, negative edge weights are valid. Standard Dijkstra requires nonnegative weights; its `dist[u] + w(u,v)` update is not Prim's rule.

Start from `A` in the graph above. Lazy Prim stores boundary edges in a heap; discard a stale edge once both endpoints are in `S`:

| Edge popped from the heap | Result | `S` after the operation |
| --- | --- | --- |
| `A-B (1)` | Add `B`; insert `B-C (2)` and `B-D (5)` | `{A,B}` |
| `B-C (2)` | Add `C`; insert `C-D (4)` and `C-E (7)` | `{A,B,C}` |
| `A-C (3)` | Discard: both endpoints are already in `S` | `{A,B,C}` |
| `C-D (4)` | Add `D`; insert `D-E (6)` | `{A,B,C,D}` |
| `B-D (5)` | Discard: both endpoints are already in `S` | `{A,B,C,D}` |
| `D-E (6)` | Add `E`; all vertices are included | `{A,B,C,D,E}` |

The heap may still contain `C-E (7)`, but the tree already has `V−1` edges, so there is no need to pop it. Prim returns the same weight-13 tree as Kruskal; the order differs, but both choices are safe.

Lazy Prim may store all boundary edges in a min-heap. A former boundary edge becomes internal if its destination has since entered the tree; discard such records. For simple graphs, the bound is commonly `O(E log V)`; a general edge heap holds `O(E)` records, so multigraphs directly give `O(E log(E+1))`. Eager Prim retains one best key per vertex: a binary heap gives `O(E log V)`, while a Fibonacci heap gives `O(E + V log V)` amortized. With an adjacency matrix, linearly selecting the cheapest vertex each round takes `O(V²)`, which can suit dense graphs better than a heap.

```note-visualization
{"id":"prim","preset":"normal"}
```

For a forest, restart Prim at an unvisited vertex. An empty heap before all vertices are included means the current component is exhausted, not that every vertex was connected.

## An MST minimizes total network cost, not each route

A triangle has `A-B=2,B-C=2,A-C=3`. Its MST takes both weight-2 edges, total 4; A-to-C distance in the tree is 4, though the direct edge costs 3. MST minimizes the entire network; shortest paths minimize a route. Different objectives produce different choices.

An MST does give a useful guarantee for a different question: for any vertices `u` and `v`, the tree path **minimizes its largest edge** among all `u-v` paths in the graph. Let `f` be the heaviest edge on the tree path. Removing `f` splits the tree into two sides. Every alternate `u-v` path must cross this cut. If an alternate path used only edges lighter than `f`, we could add one of its crossing edges and remove `f`, lowering the tree's total weight. That contradicts the original tree being an MST. Therefore:

`maxEdgeOnTreePath(u,v) = min over all u-v paths P of maxEdge(P)`

This solves problems such as connecting two locations while minimizing the cost of the most expensive link on their route. It does **not** say the total path length in the MST is shortest. This is a different objective from Dijkstra or Floyd–Warshall.

## Which edges belong to every, some, or no MST?

Kruskal can also classify each edge by how many minimum spanning trees can contain it. For an edge `e` with weight `w`, first merge only components connected by edges **lighter than `w`**. Contract each such component into one vertex:

1. If both endpoints of `e` are already in the same component, a path using lighter edges already connects them. No MST can contain `e`.
2. If its endpoints are still different, build a temporary multigraph from all weight-`w` edges between these components. Build the entire weight group before unioning any edge from that group.
3. A bridge in the temporary graph must be used to connect its component, so the original edge belongs to every MST. A non-bridge can be chosen in one spanning tree and omitted in another, so it belongs to at least one but not every MST.
4. After classifying the whole group, union all its edges in DSU and continue to the next weight.

Consider edges `A-B=1`, `A-C=2`, `B-C=2`, `B-D=4`, `C-D=4`, and `A-D=7`:

| Weight | Graph after contracting lighter edges | Conclusion |
| --- | --- | --- |
| `1` | `A-B` is a bridge | `A-B` is in every MST |
| `2` | `A-B` contracts to `X`; `A-C` and `B-C` become parallel `X-C` edges | Each weight-2 edge is in some, but not all, MSTs |
| `4` | `A,B,C` contract to `Y`; the two edges to `D` are parallel | Each weight-4 edge is in some, but not all, MSTs |
| `7` | `A` and `D` are already one component | `A-D` is in no MST |

Every MST weighs `1+2+4=7`: it must take `A-B`, one of the weight-2 edges, and one of the weight-4 edges. When finding bridges in a temporary multigraph with parallel edges, skip the exact **parent edge ID**, not every edge to the parent vertex; otherwise a parallel edge can be mistaken for a bridge. See the [bridge-finding note](/en/notes/data-structures-algorithms/bridges-articulation/) for the low-link rule.

If an edge is the unique lightest edge crossing a cut, every MST contains it. This is a stronger case of the cut property above, which guarantees at least one MST contains a lightest crossing edge when weights tie. Likewise, the unique heaviest edge on a cycle cannot belong to any MST. “Unique” matters: when several cycle edges tie for the maximum, the cycle property alone cannot rule out each particular edge. Distinct weights are sufficient for an MST to be unique, but not necessary; a graph that is already a tree has one spanning tree even with repeated weights.

After sorting, each edge makes a constant number of DSU calls. Across all weight groups, the temporary graphs contain at most `E` edges and only vertices incident to those edges. With union by size/rank and path compression, total time is `O(V + E log E + E α(V))`; memory is `O(V+E)`. Ordinary Kruskal needs only sorting and one DSU if edge classification is not required.

## The cheapest tree required to contain an edge

Another problem asks: for each edge `e`, what is the minimum total weight of a spanning tree **required to contain `e`**? Assume the graph is connected and first build an MST `T` with total weight `W`.

- If `e` is already in `T`, the answer is `W`.
- If `e=(u,v)` is outside `T`, adding it creates one cycle: `e` plus the tree path from `u` to `v`. To restore a tree, remove the heaviest edge `f` on that tree path. The answer is `W + w(e) − w(f)`.

Why remove the heaviest edge? Removing any edge on the cycle preserves connectivity, but removing a lighter edge makes the result more expensive. We can also prove this is the cheapest tree required to contain `e`. Take another tree `T'` that contains `e`; removing `e` splits it into two sides. The `u-v` path in the MST `T` must cross this cut on some edge `g`. Replacing `e` by `g` in `T'` makes another spanning tree, so optimality of `T` gives `W ≤ weight(T') − w(e) + w(g)`. Let `M` be the heaviest edge on the tree path in `T`. Since `w(g) ≤ M`, we get `weight(T') ≥ W + w(e) − M`. Adding `e` to `T` and removing its heaviest path edge achieves this lower bound.

In the previous graph, an MST has `W=7` with `A-B(1), B-C(2), C-D(4)`. If `A-C(2)` is required, the heaviest edge on `A-B-C` weighs 2, so the answer remains `7`; the swap produces another MST. If `A-D(7)` is required, the heaviest edge on `A-B-C-D` weighs 4, so the answer is `7+7−4=10`; because this is more than the unconstrained MST, `A-D` belongs to no MST. A non-tree edge whose weight equals the heaviest edge on its tree path may belong to some MST; a heavier one belongs to none. Self-loops cannot belong to a spanning tree.

For many queries, preprocess maximum-edge path queries with LCA/binary lifting; each query then costs `O(log V)`. The [LCA and binary-lifting note](/en/notes/data-structures-algorithms/lca-binary-lifting/) explains this structure. If weights can be negative, initialize the path maximum to `−∞`, not 0; the total-weight type must also be wide enough to avoid overflow.

**Try it:** In the six-edge graph in the classification table, which edge is in every MST? Why must `A-C(2)` and `B-C(2)` be examined before either is unioned into DSU? If `A-D(7)` is required, what is the minimum total?

**Explanations:** `A-B(1)` is a bridge after contracting components connected by lighter edges, so every MST contains it. Both weight-2 edges must be classified against the same DSU state; unioning the first too early would make the second look cycle-forming and erase the fact that either choice can appear. For `A-D(7)`, remove the weight-4 edge on the current tree path, giving `7+7−4=10`.

## Further reading

- [VNOI Wiki — Minimum spanning trees in graphs](https://wiki.vnoi.info/algo/graph-theory/minimum-spanning-tree.md): the cycle and bottleneck properties, Kruskal, Prim, edge classification, and forced-edge application.
- [MIT 6.046J, Spring 2015, Lecture 12 notes](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/4a7fdddff3bc419c70bb470106a1663a_MIT6_046JS15_lec12.pdf): cut-based greedy proof, Prim/Kruskal invariants, and how priority-queue choices affect runtime.

Lecture 12 also mentions the randomized Karger–Klein–Tarjan MST algorithm with expected linear time `O(V+E)`, but does not explain its steps. Mentioning the name and bound is not enough to claim that this article teaches the method.
