---
title: "Topological order and strongly connected components"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/topological-scc"
series: "Advanced DSA"
seriesOrder: 11
tags: ["topological-sort", "scc", "dag", "kahn", "tarjan"]
description: "Order dependencies in a DAG, then group directed cycles into strongly connected components."
draft: false
updated: 2026-10-28
---

Deployment needs a finished build; a build needs source and dependencies. An edge u→v says u must come before v. A topological order arranges all vertices so these constraints hold. It exists exactly for directed acyclic graphs, or DAGs.

For circular dependencies, instead of forcing vertices around a cycle into a line, group mutually reachable vertices. Strongly connected components provide these groups, and the graph between groups becomes a DAG.

## Kahn removes work with no remaining predecessors

Compute indegree[v], the number of incoming edges. Queue every zero-indegree vertex. Remove u, append it to output, decrement indegrees along u→v, and queue v when its indegree becomes zero. Interpret indegree as incoming edges **from unprocessed vertices**: decrementing removes completed work's dependency.

For 0→1,0→2,1→3,2→3, initial indegrees are [0,1,1,2]. Removing 0 readies 1 and 2. Removing 1 leaves 3 at indegree 1; only after removing 2 does 3 become ready. Both 0,1,2,3 and 0,2,1,3 are valid.

Add 3→1. After removing 0 and 2, the queue empties while 1 and 3 wait for each other. Only two of four vertices are returned, so no complete topological order exists. Unprocessed vertices contain a cycle, but need not all lie on a cycle: downstream dependencies can also remain stuck.

```note-visualization
{"id":"kahn-topo","preset":"normal"}
```

Each vertex enters once and each edge causes one decrement: O(V+E) time, O(V) auxiliary space. For the lexicographically smallest ID order, replace the queue with a min-heap. A simple bound is O((V+E)log V); more precisely heap operations are per vertex while scanning edges remains linear.

## DFS outputs a vertex after its successors

DFS can record each vertex after processing outgoing edges, then reverse finish order. For u→v in a DAG, v finishes before u if reached through u, or has already finished in another branch. Reversal puts u before v.

The DAG condition must be checked. Use three colors: unseen, on the current recursion stack, and finished. An edge to a current-stack vertex closes a cycle. One visited bit cannot distinguish that from an edge to finished work. DFS also takes O(V+E), with stack depth up to O(V).

```note-visualization
{"id":"dfs-topo","preset":"normal"}
```

## SCCs group mutual reachability

Vertices u,v share a strongly connected component if paths exist both u→v and v→u. Each SCC is maximal under that relation. For 0↔1,1→2,2↔3, the groups are {0,1} and {2,3}, with an edge from the first to the second.

Contract each group into one vertex to form the condensation graph. It cannot contain a cycle: groups around a directed cycle would all be mutually reachable and therefore one SCC. Scheduling is possible between groups, though each group's internal circular dependencies still need their own resolution.

```note-visualization
{"id":"scc-condensation","preset":"normal"}
```

## Tarjan keeps vertices whose components are still open

DFS assigns discovery time disc[u] and pushes u onto an SCC stack. This differs from the call stack: a call may return while its vertex remains on the SCC stack until its group is finalized. low[u] records the smallest discovery index reachable under the DFS rules through this still-open region.

For a tree edge to unseen v, recurse and update low[u]=min(low[u],low[v]). For an already-seen v **still on the SCC stack**, use disc[v]. If v has been popped into a completed SCC, do not use that edge to lower low. These branches define this Tarjan variant; substituting low[v] for disc[v] on a visited edge changes the invariant and must not be mixed casually across variants.

When low[u]==disc[u], no connection requires u's group to stay open with a vertex discovered before it. Pop through u inclusive; those vertices form an SCC. Each vertex enters/leaves once and each edge is examined once: O(V+E) time, O(V) auxiliary memory.

```note-visualization
{"id":"tarjan-scc","preset":"normal"}
```

### Follow an edge into an already finalized SCC

Consider edges `0→1`, `1→0`, `2→3`, `3→2`, and `3→1`, with DFS starting vertices in the order `0,1,2,3`. Vertices 0 and 1 are finalized before DFS starts at 2:

| Event | SCC stack | Result |
| --- | --- | --- |
| Enter 0, then 1 | `[0,1]` | `disc[0]=0`, `disc[1]=1` |
| 1 sees `1→0`; 0 is still on the stack | `[0,1]` | `low[1]=disc[0]=0` |
| 1 returns; 0 has `low[0]=disc[0]` | `[]` | Pop 1 and 0; finalize `{0,1}` |
| DFS later enters 2, then 3; 3 sees `3→2` | `[2,3]` | 2 is open, so `low[3]=disc[2]=2` |
| 3 sees `3→1` | `[2,3]` | 1 has left the stack; ignore this edge when updating low |
| 2 finishes with `low[2]=disc[2]` | `[]` | Pop 3 and 2; finalize `{2,3}` |

Edge `3→1` does not merge the groups into one SCC: `{2,3}` can reach `{0,1}`, but there is no path back. If `disc[1]` lowered `low[3]` after 1 had been popped, the algorithm could incorrectly leave `{2,3}` open. The “still on the SCC stack” condition distinguishes a return path into the unfinished region from an edge to a completed result.

Kosaraju separates the task into two passes: DFS the original graph for finish order, reverse all edges, then DFS in decreasing finish order. Each second-pass traversal collects one SCC. This also costs O(V+E), but storing the reverse graph needs edge storage in addition to the O(V) arrays.

```note-visualization
{"id":"kosaraju-scc","preset":"normal"}
```

**Check:** What does an incomplete Kahn output prove? Which SCCs occur in the example? Can an edge to a finalized SCC lower low in this Tarjan version?

**Answers:** It proves a cycle remains, not that every unprocessed vertex belongs to one. The example has {0,1} and {2,3}, condensed to one directed edge. An edge to a closed component does not lower low because that component is outside the stack awaiting grouping. Distinguishing the SCC stack from the call stack is essential when simulating Tarjan.

## References

- MIT OpenCourseWare, [6.006 Fall 2011, Lecture 14: Depth-First Search and Topological Sort](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/e59f8a55929028498953691891229a17_MIT6_006F11_lec14.pdf): DFS edge classes, cycle detection, and the proof that reversed finish order is topological.
- Robert Tarjan, [“Depth-First Search and Linear Graph Algorithms”](https://epubs.siam.org/doi/10.1137/0201010), *SIAM Journal on Computing*, 1972, strong-connectivity section: lowlink, SCC stack, component-root condition, and linear-time bound.
