---
title: "Bipartite matching and assignment"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/bipartite-matching"
series: "Advanced DSA"
seriesOrder: 17
tags: ["bipartite-matching", "augmenting-path", "assignment", "hopcroft-karp"]
description: "Use augmenting paths for maximum matching, then distinguish cardinality from assignment cost."
sources:
  - title: "Lecture Notes on Bipartite Matching — MIT 18.433"
    url: "https://math.mit.edu/~goemans/18433S15/matching-notes.pdf"
  - title: "An n^(5/2) Algorithm for Maximum Matchings in Bipartite Graphs"
    url: "https://doi.org/10.1137/0202019"
  - title: "The Hopcroft–Karp Algorithm — Cornell CS 6820"
    url: "https://www.cs.cornell.edu/courses/cs6820/2024fa/handouts/matchings.pdf"
draft: false
updated: 2026-10-28
---

Two people A,B and jobs one,two: A can do either, B only one. Matching A to one first leaves B unable to take the vacant two directly. Yet moving A to two and B to one matches both. Reassigning accepted pairs is central to matching algorithms.

A bipartite graph divides vertices into L,R with edges only across sides. A matching has no shared endpoints. A **maximum** matching has greatest cardinality; **maximal** merely means no further edge can be directly added. `{A-1}` here is maximal without being maximum.

The two sides may be given by the problem, as with people and jobs. If the input is only an undirected graph, BFS/DFS can color each connected component with two colors; an edge whose endpoints receive the same color proves the graph is not bipartite, so the algorithms in this note do not apply directly. General-graph matching algorithms need additional blossom handling.

## An augmenting path describes the reassignment exactly

`B→1→A→2` starts at a free left vertex and ends at a free right one, alternating unmatched and matched edges. Remove A-1, add B-1,A-2, increasing cardinality from one to two. Generally an augmenting path has exactly one more unmatched than matched edge; flipping them retains at most one partner per vertex.

An augmenting path proves the matching is not maximum. Berge's theorem gives the converse: compare with a larger matching, considering edges belonging to exactly one. Components are alternating paths/cycles; some component must have more edges from the larger matching, forming an augmenting path for the current one. Thus absence of augmenting paths certifies maximum, stronger than no directly addable edge.

```note-visualization
{"id":"bipartite-augment","preset":"normal"}
```

## DFS finds a new place for an existing partner

Keep matchR[v], the left partner of right vertex v or an unmatched sentinel. From a left vertex, try right neighbors. Accept a free one; for an occupied one, recursively relocate its current partner. Update matches only when recursion succeeds, ensuring the reassignment chain reaches an actually free vertex.

In a common implementation, `seenR[v]` prevents DFS from revisiting a right vertex during one augmenting-path search. Start a fresh search for each new left root: the matching has changed, so a branch that failed earlier may succeed after another flip. Keeping `seenR` globally can stop at a maximal matching rather than a maximum one. A search-generation stamp avoids clearing the whole array each time.

A DFS examines at most O(E) edges, and the basic algorithm tries at most |L| left vertices, giving O(|L|E) search work. Visited bookkeeping also counts: clearing a length-V array every time can add O(|L|V). Search timestamps or clearing only touched entries, together with skipping isolated vertices, avoid that full-array reset; initializing/reading the input still costs O(V+E).

Hopcroft–Karp uses BFS to find the shortest augmenting-path length, then DFS to find an **inclusion-maximal** family of pairwise vertex-disjoint shortest paths. “Maximal” means no additional shortest path can be added without intersecting the selected ones; the family need not have the largest possible number of paths. One phase blocks all remaining shortest augmenting paths, so the next phase must handle longer ones.

Why are there `O(√V)` phases? Early phases increase the shortest-path length by at least one, so after at most about `√V` phases that length exceeds `√V`. Relative to a maximum matching, each remaining augmenting path then needs more than `√V` vertices; these paths are vertex-disjoint, so at most about `√V` such paths remain. Each later phase augments at least one. Thus there are `O(√V)` phases total; after isolated vertices are excluded, the main work is `O(E√V)`, plus `O(V)` to initialize and handle the vertices. [Cornell CS 6820](https://www.cs.cornell.edu/courses/cs6820/2024fa/handouts/matchings.pdf) analyzes the blocking family and phases; the original [Hopcroft–Karp paper](https://doi.org/10.1137/0202019) gives the `O((E+V)√V)` bound.

## Check feasibility and certify optimality

A maximum matching found by an algorithm does not by itself answer whether everyone on the left can be matched. Hall's theorem gives a necessary and sufficient condition: a matching that covers every vertex in `L` exists exactly when every set `S ⊆ L` has at least as many neighbors as vertices, `|N(S)| ≥ |S|`. When `|L|=|R|`, a matching covering `L` is a perfect matching covering both sides.

Consider `L={A,B,C}`, `R={1,2,3}`, with edges `A:{1}`, `B:{1}`, `C:{2,3}`. For `S={A,B}`, `N(S)={1}`, so `|N(S)|=1<2=|S|`. A and B have only one job between them. Therefore all three people cannot be assigned, even though jobs 2 and 3 are still unassigned.

We can also produce a short certificate that the current matching is largest. A **vertex cover** is a set of vertices touching every edge. Each edge in a matching needs its own cover vertex because matching edges have disjoint endpoints. Therefore a matching cannot be larger than any vertex cover. Kőnig's theorem says that in a bipartite graph, there is always a cover whose size equals that of a maximum matching.

For matching `{A-1,C-2}`, B is an unmatched left vertex. Start from every unmatched vertex in L, follow unmatched edges `L→R`, then matched edges `R→L`. Let `Z_L,Z_R` be the reachable vertices. A minimum vertex cover contains every left vertex outside `Z_L`, together with `Z_R`:

| Search step from B | Reachable set after the step | Meaning |
| --- | --- | --- |
| Start at B | `Z_L={B}` | B is unmatched |
| Follow unmatched edge `B-1` | `Z_R={1}` | We could try to move to vertex 1 |
| Follow matched edge `1-A` | `Z_L={A,B}` | Taking 1 requires moving A |
| A is adjacent only to 1 | No unmatched R is reached | There is no augmenting path from B |

The left vertices not reached are `{C}`; combining them with `Z_R={1}` gives the cover `{C,1}`. It touches edges `A-1`, `B-1`, `C-2`, and `C-3`; its size is 2, equal to matching `{A-1,C-2}`. A size-2 matching and a size-2 cover pin the optimum from both sides, so we do not need to compare against every other matching. This illustrates König's theorem and how to extract a minimum vertex cover from a maximum matching.

## Convert matching into integral flow

Connect source to every left vertex with capacity one, direct original edges L→R with capacity one, and connect right vertices to sink with capacity one. A size-k matching gives k units along source–left–right–sink paths.

Conversely, integral flow selects at most one crossing edge per left/right vertex because boundary capacities are one. Crossing edges carrying one form a matching. Integer-capacity augmenting algorithms preserve integrality, so max flow yields maximum matching. Larger capacities model multiple assignments per person/group, changing the original one-to-one problem.

```note-visualization
{"id":"matching-as-flow","preset":"normal"}
```

## Cardinality and total cost are different objectives

Let costs be A-1:1,A-2:2,B-1:2,B-2:100. Both complete matchings have two pairs. `{A-1,B-2}` costs 101, `{A-2,B-1}` four. Cardinality-only matching contains no criterion preferring the latter.

Assignment often requires one job per person while minimizing total cost. Standard Hungarian implementations take `O(n³)` for a square `n×n` cost matrix; pad a rectangular matrix with dummy rows or columns only when they represent an allowed “unassigned” choice with an appropriate penalty. If the goal is the largest matching and then the least cost among those of that size, first find `k`, the maximum cardinality, then use min-cost flow to send exactly `k` units. If every person must be assigned, check feasibility before optimizing cost; a perfect matching need not exist.

Forbidden pairs should be absent edges where the model allows. A huge matrix cost must exceed every relevant valid solution comparison without overflowing sums; afterwards verify no forbidden pair was selected. A large number does not turn infeasibility into a valid assignment.

```note-visualization
{"id":"min-cost-assignment","preset":"normal"}
```

**Check your understanding:** Which path improves `{A-1}` initially? What does `S={A,B}` say about assigning all three people? Why is `{A-1,C-2}` now proven to be maximum? How far apart are the complete cost examples?

**Explanation:** Flip B-1-A-2, replacing A-1 with B-1,A-2. For `S={A,B}`, Hall's condition fails because both people have only job 1, so all three cannot be assigned. The size-2 matching and size-2 cover `{C,1}` certify by König's theorem that the matching is maximum. Totals 101 and four differ by ninety-seven; equal cardinality hides cost differences. An assignment specification needs both coverage and cost objectives.
