---
title: "Centroid decomposition: splitting a tree around balanced vertices"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/centroid-decomposition"
series: "Advanced DSA"
seriesOrder: 25
tags: ["tree", "centroid-decomposition", "distance-query"]
description: "Build a centroid tree and answer nearest-marked-vertex distance queries."
draft: false
updated: 2026-10-29
---

A tree receives red-vertex toggles and nearest-red queries. BFS from each queried vertex may traverse the entire tree. Centroid decomposition prepares balanced intermediate vertices so each original vertex considers only O(log n) such points.

We use an unweighted tree with edge-count distance; the argument extends to nonnegative weights with suitable distance formulas. The first section uses add-only updates to reveal the `best` idea; the final section extends it to toggles with multisets.

## Split at a vertex leaving no oversized component

A centroid of an m-vertex component leaves components of at most m/2 after removal. Root temporarily, compute subtree sizes, and find an oversized side. It can be a child subtree or the parent side, so checking candidate v must include m−size[v].

A tree may have two centroids, but if so they are adjacent; the four-vertex path `0–1–2–3` has centroids 1 and 2. Either choice still leaves components no larger than half, so a decomposition only needs to find one valid centroid.

If a side exceeds half, move toward it. Two sides cannot both exceed half. After moving, the side left behind is no longer oversized in the backward direction; continue into the large remaining side until none violates the limit. This both finds a centroid and explains existence.

Remove it, recurse into components, and connect their centroids to the current one. The resulting **decomposition tree** has different parents from the original tree. Each child component is at most half as large, giving O(log n) depth.

Path 0–1–2–3–4–5–6 has centroid three, then centroids one and five, then 0,2,4,6. Distances still refer to original-tree paths rather than decomposition edges.

```note-visualization
{"id":"centroid-build","preset":"normal"}
```

## Best tracks only updates passing through that centroid

For centroid c, best[c] is the smallest distance to a red vertex **updated through c**: one having c among its decomposition ancestors. Initialize infinity. Marking v walks its centroid-ancestor chain and applies `best[c]=min(best[c],dist(v,c))`.

It need not be the minimum over all red vertices globally: red vertices outside c's decomposition branch do not update it. This narrower candidate set suffices because every pair has a suitable shared centroid ancestor.

Query u takes the minimum `best[c]+dist(u,c)` over its centroid ancestors, ignoring infinite entries. With no red vertices, return absence rather than adding a sentinel as though it were a real distance.

## A shared intermediate point lies on the right path

Let v be the optimal red vertex. At the first decomposition step separating u,v into different components, removed centroid c lies on their unique original path; if either endpoint is itself a centroid, use it. It is an ancestor of both, so v updated best[c]. Since c lies on their path, `dist(u,c)+dist(c,v)=dist(u,v)`, producing a candidate no greater than the true answer.

Conversely, every finite best[c] comes from a real red vertex r. With nonnegative weights, detouring through c cannot be shorter than the shortest u–r path. No candidate can undercut the actual nearest-red distance. The two bounds meet and prove the formula.

The same argument shows that the centroid-tree LCA of u,v is their first separating centroid, which lies on the original u–v path. This connects decomposition to other path queries: if we store a directed value from each vertex to each centroid ancestor, we can combine the two halves at c. For distance, combine by addition. For strings or other noncommutative operations, retain the direction of each half and join them in `u→c→v` order; two directionless scalar values are insufficient.

```note-visualization
{"id":"nearest-red","preset":"normal"}
```

On the seven-vertex path, marking zero updates centroids 0,1,3 by distances 0,1,3. Querying six examines 6,5,3; through three gives 3+3=6. Marking four sets best[5]=1; querying six through five gives 1+1=2. Not every centroid offers a shortest path, but one suitable centroid exists.

## Count paths through a centroid without double-counting

Another application counts pairs of vertices whose path has exactly `K` edges. At centroid `c`, every path through `c` has endpoints in different components after removing `c`, or one endpoint is `c`. Process one component at a time and store `seen[d]`: the number of vertices in components processed earlier whose distance from `c` is `d` edges.

Initialize `seen[0]=1` to include `c` as an endpoint. For each component, first collect its vertices' distances `d` from `c` and add `seen[K-d]` to the answer; only after querying the whole component, insert its distances into `seen`. This ordering never joins two vertices from the same component through `c`: their path does not pass through `c`, so it will be handled recursively inside that component. Frequencies in `seen` count all pairs when several vertices share a distance.

For `K=3`, suppose the two components around `c` have distances `[1,2]` and `[1,3]`:

| Step | Distances being queried | Needed distance `K-d` | New pairs |
| --- | --- | --- | ---: |
| Initialize | — | `seen[0]=1` (vertex `c`) | 0 |
| Component 1 | `1`, `2` | `2`, `1`; neither is in `seen` yet | 0 |
| Component 2 | `1`, `3` | `2`, `0`; each occurs once | 2 |

The two paths are: the distance-2 vertex in component one to the distance-1 vertex in component two; and `c` to the distance-3 vertex. If endpoints lie in separate components, their pair is counted at the first centroid that separates them; if one endpoint is the centroid, `seen[0]` counts it there.

With a hash frequency table, processing one centroid takes expected linear time in its component size; across `O(log n)` levels, expected construction time is `O(n log n)`. An ordered map can add a `log n` factor. For weighted paths, store total path weights from each centroid and do not prune a branch using edge count alone.

## Cost depends on ancestors and distance retrieval

Computing every dist(u,c) through O(log n) LCA while visiting O(log n) centroid ancestors gives O(log²n) per update/query. Precomputing each vertex's distances to centroid ancestors uses O(n log n) data and reduces operations to O(log n). Compute distances during component construction rather than treating decomposition edges as original distances.

Sizes and centroid selection are linear in component size. At a decomposition level, disjoint components total at most n vertices; O(log n) levels give O(n log n) construction. Mark removed centroids to restrict traversals while retaining original adjacency needed for distances; destructively deleting actual edges can lose query information.

## Toggle colors with a multiset at each centroid

`best[c]` stores only one minimum. If it is 2 because red vertex `x` is two edges from `c`, removing `x` does not tell us whether another red vertex remains. We cannot reset `best[c]` to infinity: another vertex may contribute the same distance or a larger one.

Replace `best[c]` with `bag[c]`, a multiset of `(dist(v,c), v)` for every currently red vertex `v` whose decomposition-ancestor chain contains `c`. The vertex ID keeps equal-distance candidates distinct.

- Activate `v`: insert `(dist(v,c), v)` into `bag[c]` for every centroid ancestor `c` of `v`.
- Deactivate `v`: erase that exact pair from each of the same ancestor bags.
- Query from `u`: for each nonempty bag `bag[c]` on `u`'s centroid-ancestor chain, consider `dist(u,c) + bag[c].min`; return the smallest candidate. Return `-1` if all bags are empty.

For example, if red vertices `x` and `y` are both two edges from `c`, then `bag[c]={(2,x),(2,y)}`. Deactivating `x` must remove only `(2,x)`, leaving `(2,y)`. If a multiset stores distances alone, find and erase one iterator; erasing by value may remove every copy of 2.

The query proof is unchanged. For an optimal red vertex `v`, the first shared centroid ancestor that separates `u` and `v` lies on their original path and supplies the exact distance. Other shared centroids may produce detours; with nonnegative weights, a detour cannot be shorter than the true path. The multiset changes how candidates are stored for deletion, not which centroids are examined.

With precomputed distances from each vertex to its centroid ancestors, the decomposition has O(log n) levels. A toggle performs O(log n) insertions/deletions, each O(log n), for O(log² n); a query reads each bag minimum in O(1), for O(log n). If each distance is recomputed with an O(log n) LCA query, both update and query can cost O(log² n). The distance table uses O(n log n) space.

## Longest palindromic path: combine centroid and hashing

An advanced problem such as [Lampice, COCI 2019/2020](https://oj.vnoi.info/problem/coci1920_r3_lampice) labels each vertex with a character and asks for the longest simple path whose labels read the same forward and backward. Here length `L` means the number of vertices, hence the number of characters on the path.

If a palindrome of length `L` exists, removing both endpoints leaves a palindrome of length `L−2`. Therefore, feasibility is monotone as `L` decreases within the odd and even lengths separately. Use two binary searches: the largest odd length `2g+1` and the largest even length `2g`. Length 1 always exists; if no positive even palindrome exists, that search returns 0.

To check one fixed `L`, consider each centroid `c`. A path through `c` either has endpoints in different components after removing `c`, or has `c` as an endpoint. Process one branch at a time: look for a matching endpoint in previously processed branches, then add the current branch's vertices to the table. This avoids joining two endpoints in the same branch; paths entirely inside that branch are checked recursively. Seed the table with `c` itself so it may be one endpoint. Skip vertices with `h(u)>L`, since they cannot fit on a path of L vertices.

For a vertex `u`, let `X_u` be the character sequence from the child of `c` through `u` (excluding `c`), let `h(u)` be the number of vertices on `c…u`, and let `H` be the left-to-right polynomial hash defined in [the rolling-hash note](/en/notes/data-structures-algorithms/rolling-hash/). For target length `L`, define

`key_L(u) = (H(reverse(X_u) · label(c)) · B^(L−h(u)) − H(X_u)) mod M`.

For endpoints `u,v` on a path of `L` vertices, `h(u)+h(v)−1=L`, so `h(v)=L−h(u)+1`. The path string is `reverse(X_u) · label(c) · X_v`; its reverse is `reverse(X_v) · label(c) · X_u`. Expanding the concatenated hashes gives

`H(path(u,v)) − H(path(v,u)) ≡ key_L(u) − key_L(v) (mod M)`.

Thus equal keys mean the two directions have the same hash. At `u`, look for its key in earlier branches at depth `L−h(u)+1`. This is a fingerprint check: an equal hash does not prove the actual strings are equal.

For example, let `c` carry `b` and let two endpoints in different branches each carry `a`; the path is `a-b-a`, with `L=3`. Encode `a=1,b=2`, choose `B=10`, `M=1009`: each endpoint has `X=a`, `h=2`, so `H(reverse(X)c)=H(ab)=12` and `key=12·10^(3−2)−1=119`. The complementary depth is `3−2+1=2`; the keys match, as expected for `aba`.

One fixed-length check visits each vertex at O(log n) centroid levels, taking expected O(n log n) time with expected O(1) hash-table lookups. The two binary searches take expected O(n log² n). The VNOI example uses one fixed base and modulus; several hashes with parameters randomized after the input is fixed reduce collision risk but do not give an absolute guarantee. For certainty, when keys match, compare the candidate characters before declaring `L` feasible; verification can increase the worst-case running time. See the linked rolling-hash note for the collision assumptions.

**Try it:** On path `0–1–2–3–4–5–6`, activate 0 and 6. Why does a query at 3 return 3? If two red vertices are both two edges from one centroid and one is deactivated, how many candidates remain? Why does the centroid-tree LCA of 0 and 6 lie on their original path?

**Explanation:** Both active vertices are three edges from 3, their shared centroid here. When two vertices contribute distance 2, deactivating one removes one `(2, ID)` pair, so one candidate remains. The first decomposition centroid that separates the two path endpoints lies on their original path; for 0 and 6, that centroid is 3.

Further reading: [VNOI Wiki — Centroid decomposition](https://wiki.vnoi.info/vi/algo/graph-theory/centroid-decomposition), including the [reviewed Markdown snapshot](https://github.com/VNOI-Admin/vnoi_wiki/blob/a5c147541a4f5b6b7164203662e489f71d0fb504/algo/graph-theory/centroid-decomposition.md), presents multiset toggles and the Lampice combination of binary search and hashing; [VNOJ — Introduction to Centroid Decomposition](https://oj.vnoi.info/post/72-noobcpp) explains the centroid tree, nearest-red queries, and IOI'11 Race.

[USACO Guide — Centroid decomposition](https://usaco.guide/plat/centroid) discusses construction and precomputed centroid-ancestor distances. [CP-Algorithms — Centroid decomposition](https://cp-algorithms.com/graph/centroid_decomposition.html) also covers counting paths of exact length `K`.
