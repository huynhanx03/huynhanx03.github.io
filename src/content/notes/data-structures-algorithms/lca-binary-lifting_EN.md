---
title: "LCA and binary lifting: finding the lowest common ancestor"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/lca-binary-lifting"
series: "Advanced DSA"
seriesOrder: 23
tags: ["tree", "lca", "binary-lifting", "ancestor"]
description: "Precompute ancestors 1, 2, and 4 edges away for LCA and tree-distance queries."
draft: false
updated: 2026-10-28
---

Two files in different subdirectories have a nearest shared containing directory. In a rooted tree, LCA captures this idea for vertices `u,v`: the deepest vertex on both root-to-vertex paths. Following parents one at a time works, but a query on an `n`-vertex chain can take `O(n)`.

Binary lifting prepares jumps of 1, 2, 4, 8 edges. Every integer distance is a sum of powers of two, avoiding individual edge steps. The main method uses a fixed tree, fixed root, and many queries. A final section covers a separate variant for a tree that only grows by adding leaves.

## Build the table from immediate parents

Run BFS or DFS from `root`, computing `parent[v]` and edge depth `depth[v]`. Use root parent `-1` and depth 0. With undirected adjacency lists, skip the edge back to the parent; if input is not guaranteed to be a tree, validate it or use suitable visited handling.

`up[k][v]` is the ancestor `2^k` edges above `v`, or `-1` if absent. Row 0 contains immediate parents. Travel twice `2^(k-1)` edges to travel `2^k`:

`up[k][v] = up[k-1][up[k-1][v]]`.

If the intermediate vertex is `-1`, the answer is also `-1`; never index with it. Choose enough rows `K` that `2^K>n`. Compute rows in increasing `k`, each with `n` vertices: `O(n log n)` time and memory.

```note-visualization
{"id":"ancestor-table","preset":"normal"}
```

For `0→{1,2}`, `1→{3,4}`, `up[0]=[-1,0,0,1,1]`, `up[1]=[-1,-1,-1,0,0]`, and `up[2]` is entirely -1. Two parent steps from 3 are 3→1→0, hence `up[1][3]=0`; ancestor choice is unrelated to numeric vertex IDs.

## Decompose steps into bits

```go
func Jump(v, steps int, up [][]int) int {
    bit := 0
    for steps > 0 && v != -1 {
        if steps&1 == 1 { v = up[bit][v] }
        steps >>= 1
        bit++
    }
    return v
}
```

This Go function accepts a prebuilt table; require `steps>=0`, a valid starting vertex, and enough rows for every used bit. Processed bits represent edges already traveled and remaining bits the outstanding distance. Jumping 5 edges uses bits 0 and 2: a 1-edge jump followed by a 4-edge jump from the updated vertex. If no ancestor exists, it returns -1 before indexing the table with that value.

LCA uses only the depth difference within a tree. A general-purpose Jump API still needs its caller to handle distances outside table coverage rather than assuming every excessive step count safely returns -1.

## Lift both vertices without crossing the answer

First lift the deeper vertex by the depth difference. If they coincide, that vertex is LCA, including when one original endpoint is the other's ancestor. Otherwise inspect rows from largest to smallest, jumping both only when their ancestors exist and differ.

```go
func LCA(u, v int, depth []int, up [][]int) int {
    if depth[u] < depth[v] { u, v = v, u }
    u = Jump(u, depth[u]-depth[v], up)
    if u == v { return u }
    for k := len(up)-1; k >= 0; k-- {
        pu, pv := up[k][u], up[k][v]
        if pu != -1 && pv != -1 && pu != pv {
            u, v = pu, pv
        }
    }
    return up[0][u]
}
```

Require valid vertices in the same tree and a complete table. At equal depth below the LCA, jumping to different ancestors keeps the vertices on distinct branches below the answer. Equal ancestors might be at or above the LCA, so taking that jump could skip the deepest common vertex. Skip it and try smaller jumps. Afterwards the distinct vertices share a parent, which is their LCA.

In the example, `LCA(3,4)=1`. For `LCA(3,2)`, lift 3 to 1 to equalize depths. Parents of 1 and 2 are both 0, so the loop does not jump to that shared parent; it returns 0 afterwards. `LCA(u,u)=u` returns immediately after depth balancing.

```note-visualization
{"id":"lca-query","preset":"normal"}
```

Jump and row scanning each take `O(log n)`, so does LCA. Forests need component IDs: vertices in different components have no LCA. Do not call the function on them and interpret an accidental parent value as meaningful.

## From common ancestors to distance

The unique `u–v` path ascends to `l=LCA(u,v)` then descends to `v`. Its edge count is `(depth[u]-depth[l])+(depth[v]-depth[l])`, or `depth[u]+depth[v]-2*depth[l]`.

For weights, retain root-distance sums `rootDist` and substitute them into the formula for the unique path's weight. Keep edge depths separately for lifting. With negative weights, this remains the unique tree-path sum, but need not be a nonnegative metric.

```note-visualization
{"id":"tree-distance","preset":"normal"}
```

Changing the root per query changes LCA; the preprocessed-root answer is not directly the new answer. A technique using three LCAs under the old root exists, but this article stays with a fixed root. Making the root its own parent is also a valid convention if absent-ancestor and Jump semantics are adjusted; do not mix it with this code's -1 convention.

Recursive DFS on a deep tree consumes stack; BFS or explicit stacks help control traversal. With only a few queries or a small tree, directly following parents may be simpler than preprocessing.

## When a tree only grows by adding leaves: one jump pointer per node

The `up[k][v]` table stores many ancestors per node, requiring `O(n log n)` memory. If the tree is built by adding leaves, one `jump` pointer per node is enough. Each node stores `parent`, `depth`, and `jump`; adding a leaf creates one new node without changing old nodes. This structure represents the current tree and does not retain historical versions like a persistent data structure.

The root points to itself through `jump`. For a new node `leaf` with parent `p`, compare the lengths of two consecutive jumps from `p`:

The code assumes `p` is non-nil and its `Parent`, `Depth`, and `Jump` are valid. Initialize the root as shown below; every `AncestorAtDepth` call must use a target depth in `[0, u.Depth]`, and both `LCAWithJumps` inputs must belong to the same rooted tree. The snippet omits contract checks to keep the jump rule visible; an API receiving external input should validate these conditions before calling it.

```go
type Node struct {
	Depth  int
	Parent *Node
	Jump   *Node
}

func AddLeaf(p *Node) *Node {
	leaf := &Node{Depth: p.Depth + 1, Parent: p}
	if p.Depth-p.Jump.Depth == p.Jump.Depth-p.Jump.Jump.Depth {
		leaf.Jump = p.Jump.Jump
	} else {
		leaf.Jump = p
	}
	return leaf
}

func AncestorAtDepth(u *Node, targetDepth int) *Node {
	for u.Depth > targetDepth {
		if u.Jump.Depth < targetDepth {
			u = u.Parent
		} else {
			u = u.Jump
		}
	}
	return u
}

func LCAWithJumps(u, v *Node) *Node {
	if u.Depth < v.Depth {
		u, v = v, u
	}
	u = AncestorAtDepth(u, v.Depth)
	for u != v {
		if u.Jump == v.Jump {
			u, v = u.Parent, v.Parent
		} else {
			u, v = u.Jump, v.Jump
		}
	}
	return u
}
```

Initialize the root with `root.Parent=nil`, `root.Depth=0`, and `root.Jump=root`. For `0→{1,2}`, `1→{3,4}`, nodes 3 and 4 both have parent 1, depth 2, and `jump=1`. Since their jump pointers match, `LCAWithJumps(3,4)` follows parents one step to 1. For `LCAWithJumps(3,2)`, first lift 3 to depth 1; then both nodes move to root 0.

The update rule can be understood through jump lengths. Let `d = depth[p] - depth[p.jump]`. If the previous jump also had length `d`, the new leaf points to `p.jump.jump`, crossing `2d+1` edges; otherwise it points directly to `p`. This maintains a grouping of path segments based on a skew-binary representation. To find an ancestor, follow `jump` when it does not pass above the target depth; otherwise move up one edge through `parent`. When equal-depth nodes have different jump pointers, both can skip their separate path segments while moving toward the LCA. When their jump pointers match, that shared jump may be at or above the LCA, so each node moves up one parent edge to avoid passing the first meeting point. Myers proves that ancestor search takes `O(log n)` steps; VNOI also presents LCA with these pointers in `O(log n)`.

Adding one leaf takes `O(1)` time and one node of memory; ancestor and LCA queries take `O(log n)`. The VNOI article also describes removing a leaf by undoing the most recent insertion; the code above implements insertion only and does not manage child lists or deletion. In Go, unlinking can take `O(1)`, but the garbage collector determines when memory is reclaimed. This structure does not support arbitrary reparenting, internal-node deletion, rerooting, or every kind of edge update. If child enumeration is required, store adjacency separately. The `jump` rule is harder to prove than the `2^k` table, so for a fixed tree the standard table above is usually easier to implement and audit.

**Check yourself:** What is `up[1]` in the example? Why skip equal ancestors? What is distance from 3 to 2?

**Explanations:** The row is `[-1,-1,-1,0,0]`. A large shared ancestor can lie above the answer, so retain distinct branches while reducing jump size. Distance is `2+1-2*0=3`, following 3→1→0→2. Splitting at the LCA derives the formula and explains subtracting the root-to-LCA portion twice.

**Variant check:** when adding a leaf with parent `p`, when does `leaf.Jump` point to `p`, and when does it point to `p.Jump.Jump`? Why is this a poor fit if an old node's parent can change?

**Explanation:** If the gaps `p→p.Jump` and `p.Jump→p.Jump.Jump` differ, `leaf.Jump=p`; if they match, the new leaf jumps across both gaps to `p.Jump.Jump`. Changing an old parent changes its ancestor path and can invalidate many descendant jump pointers; the structure updates only the new leaf and does not rebuild them.

## References

- [VNOI Wiki — LCA methods](https://wiki.vnoi.info/vi/algo/data-structures/lca): the binary-lifting section covers the `2^k` ancestor table, depth equalization, lifting both nodes, and `O(n log n)` preprocessing with `O(log n)` queries.
- [USACO Guide — Binary Jumping](https://usaco.guide/plat/binary-jump): bit decomposition of jump lengths, ancestor tables, LCA, and tree distance.
- [VNOI Magazine 2023, “Binary lifting with O(n) memory”](https://oj.vnoi.info/pdf/vnoi-magazine-2023-compressed.pdf), pages 102–106: one `jump` pointer per node, leaf insertion, ancestor/LCA queries, and scope limits.
- Eugene W. Myers, [“An Applicative Random-Access Stack”](https://publications.mpi-cbg.de/Myers_1983_6328.pdf), *Information Processing Letters* 17(5), 1983, pp. 241–248: skew-binary representation, pointer update, random-access query, and its logarithmic bound. The tree variant uses the same idea to find an ancestor in the parent chain.
