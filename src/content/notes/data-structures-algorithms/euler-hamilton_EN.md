---
title: "Euler and Hamilton paths: using every edge or visiting every vertex?"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/euler-hamilton"
series: "Advanced DSA"
seriesOrder: 18
tags: ["euler-path", "hamilton-path", "hierholzer", "backtracking"]
description: "Euler conditions and Hierholzer, and why general Hamilton problems require harder search."
sources:
  - title: "Paths — Cornell CS 2800, Lecture 36"
    url: "https://www.cs.cornell.edu/courses/cs2800/2017sp/lectures/lec36-graphs2.html"
  - title: "Eulerian algorithms — NetworkX 3.7 source and documentation"
    url: "https://networkx.org/documentation/stable/_modules/networkx/algorithms/euler.html"
  - title: "DAGs and Dynamic Programming — CMU 15-451, Spring 2026, Lecture 3"
    url: "https://www.cs.cmu.edu/~yangp/15-451/lecture3.pdf"
draft: false
updated: 2026-10-28
---

A road-inspection vehicle must traverse every road segment; a visitor must visit every location exactly once. Both are graph routes, but they constrain different objects. Euler uses **each edge exactly once**, allowing repeated vertices; Hamilton visits **each vertex exactly once**.

Their cycle variants return to the starting point. Undirected Euler problems have degree/connectivity criteria and a linear algorithm. General Hamilton problems need search or exponential DP; Euler's degree conditions cannot decide them. This article presents Euler conditions only for undirected graphs.

On general graphs, deciding whether a Hamiltonian path exists is NP-complete: a proposed route is quick to verify, but no polynomial-time algorithm is known for all inputs. This does not prove that such an algorithm is impossible; the question is tied to P versus NP. For Hamilton problems, this article focuses on backtracking and dynamic programming on small graphs.

## Pair each arrival with a departure

At an internal vertex of an Euler trail, every arrival needs another edge for departure. Incident edges therefore occur in pairs. In an open trail, only its endpoints can have one unmatched departure or arrival. Consequently, the number of odd-degree vertices must be 0 or 2.

All vertices incident to edges must also belong to one connected component: a route cannot traverse two disconnected edge groups. Ignore isolated vertices when checking this. Together the conditions are sufficient: all degrees even gives an Euler cycle; exactly two odd degrees gives an open trail between them. Any other odd-degree count rules out an Euler trail.

For `0-1-2`, degrees `[1,2,1]` permit the open trail 0→1→2. A triangle has all degrees 2 and the cycle 0→1→2→0. Adding an isolated vertex preserves the ability to traverse all edges; adding a disconnected edge does not. A self-loop contributes 2 to its vertex's degree, representing one departure and arrival at the same vertex.

```note-visualization
{"id":"euler-check","preset":"normal"}
```

## Hierholzer records vertices after exhausting their edges

Start at an odd-degree vertex if there are two; otherwise choose one incident to an edge. Push it onto a stack. While the top vertex has an unused edge, traverse it, mark its ID, and push the other endpoint. When none remain, pop the vertex into the result. Reverse the result at the end.

For a triangle, the stack becomes `0`, `0,1`, `0,1,2`, `0,1,2,0`. The top 0 has no remaining edges, so append it, then pop 2,1,0. Pop order `[0,2,1,0]` reverses to `[0,1,2,0]`. A different adjacency order may produce another valid cycle.

Why record on popping? A partial walk can return to a vertex with unused branches. The stack retains places to splice additional cycles at shared vertices; a vertex is fixed in completion order only after its edges are exhausted. Reversing completion order joins those cycles into a trail using every edge. The degree conditions prevent becoming stuck at an incorrect internal vertex in the portion still needing connection.

```note-visualization
{"id":"hierholzer","preset":"normal"}
```

Maintain an adjacency cursor per vertex to avoid rescanning. Each edge record is skipped or traversed only a bounded number of times, giving `O(V+E)` time and `O(E)` stack/result memory beyond the representation. The two undirected adjacency records share one edge ID; parallel edges need distinct IDs. Marking endpoint pairs would lose a real edge.

Afterwards, check that all `E` IDs were used and that the result has `E+1` vertices when edges exist. This matters if connectivity was not checked beforehand. An edgeless graph needs a separate convention: return an empty trail or a selected vertex according to the problem, rather than searching for a nonexistent incident vertex.

## Hamilton needs the set of visited vertices

Two triangles sharing only one vertex have even degrees and an Euler cycle: traverse one triangle, then the other. They have no Hamilton cycle through all vertices: connecting both sides and returning requires revisiting the shared vertex. The example distinguishes using edges once from using vertices once.

Hamilton backtracking chooses an unvisited neighbor, marks it, recurses, and undoes the mark. `visited` enforces vertex uniqueness but does not guarantee few branches. Enumerating every vertex order gives `V!` candidates; checking up to `V−1` edges in each gives a safe `O(V·V!)` time bound. Backtracking can reject a bad order as soon as it finds a missing edge, but its worst case remains factorial. The current path and `visited` use `O(V)` memory.

For small `V`, let `dp[mask][v]` indicate a path that uses exactly the vertices in `mask` and ends at `v`. To ask whether a **Hamiltonian path can start anywhere**, initialize `dp[1<<v][v]=true` for every `v`. From a true state, extend from endpoint `u` to a new vertex `v` when edge `u-v` exists:

`dp[mask][v] = OR dp[mask without v][u]` over each `u` in `mask without v` adjacent to `v`.

When `mask` contains every vertex, a Hamiltonian path exists if any `dp[mask][v]` is true. For a **Hamiltonian cycle**, fix vertex 0 as the start because rotating a cycle does not change it: initialize only `dp[1<<0][0]=true`, then accept a full-mask state ending at `v` only when edge `v-0` closes the cycle. Do not use the fixed-0 base case to decide a Hamiltonian path with no specified start; a valid path may not start at 0.

If edges have costs and we want the cheapest route through every vertex, store the minimum cost instead of a Boolean. For an unrestricted path, each singleton state starts at cost 0; for a cycle fixed at 0, only vertex 0's singleton state starts at 0. Transition with `min(dp[mask without v][u]+cost(u,v))`. For a cycle, add the cost of returning to 0 before taking the minimum.

There are `2^V V` states; trying up to `V` previous vertices per state with an adjacency matrix takes `O(2^V V²)` time and `O(2^V V)` memory. Store predecessors or reconstruct from the table to output a route. The bitmask type must accommodate `V`; memory usually becomes the limit before bit width.

```note-visualization
{"id":"hamilton-search","preset":"normal"}
```

Sufficient conditions such as Dirac's theorem have their own assumptions and do not provide a simple necessary-and-sufficient test for general Hamilton problems. A weighted problem seeking the shortest cycle through every vertex is TSP: it adds cost optimization to Hamilton existence and needs suitable algorithms/states, not just degree checks.

**Check yourself:** Does 0-1-2 have an Euler cycle? Why give parallel edges separate IDs? How do the DP base cases differ for an unrestricted Hamilton path and a cycle fixed at vertex 0?

**Explanations:** The path has an open Euler trail but no cycle because two degrees are odd. Parallel edges represent independent uses; sharing an ID marks an untraversed edge incorrectly. An unrestricted Hamilton path initializes every singleton `dp[1<<v][v]`; a cycle fixed at 0 initializes only `dp[1<<0][0]` and also requires edge `v→0`. Visiting every vertex alone establishes only a Hamilton path.
