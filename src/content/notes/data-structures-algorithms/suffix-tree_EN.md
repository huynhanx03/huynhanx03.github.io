---
title: "Suffix trees: a compressed trie of all suffixes"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/suffix-tree"
series: "Advanced DSA"
seriesOrder: 34
tags: ["string", "suffix-tree", "compressed-trie", "ukkonen"]
description: "Understand edge splitting in a simple construction before studying active points and suffix links in Ukkonen."
draft: false
updated: 2026-10-29
---

Putting every suffix of banana into a trie stores many paths with only one continuation. A suffix tree compresses those paths into edges labeled with whole substrings. Crucially, an edge label is stored as indices into the original text rather than a separate copied string.

We first construct a version that is easy to follow, then examine how Ukkonen avoids repeated work. This assumes tries and suffix arrays. The Ukkonen section maps its mechanisms rather than providing a complete linear-time implementation.

## Compress paths while retaining every substring

A root path in a suffix trie spells a suffix prefix, hence a text substring. The raw trie can contain Θ(n²) nodes/symbols. Compressing single-child paths into edges labeled by [start,end) preserves their spelling without storing intermediate nodes.

Append a sentinel # absent from s and build for t=s+#. Every suffix of t ends at its own leaf, including the suffix # alone. No suffix is a proper prefix of another because # occurs only at the end. Without a sentinel, implicit ending points are possible but need explicit handling rather than assuming every suffix reaches a leaf.

```note-visualization
{"id":"suffix-trie-compress","preset":"normal"}
```

For N=|t|, there are N leaves. Every nonroot internal node has at least two children after compression, giving O(N) internal nodes/edges. Two indices store each label in O(1), making memory linear. Copying full edge labels can invalidate that space argument.

## Insert suffixes to understand edge splitting

Start at root and choose an edge by the suffix's first symbol. If absent, add a leaf for the remainder. Otherwise compare along the label. Consume a whole matching edge and descend; on a mismatch within an edge, create a branching node there, split the old label, and add another edge for the new suffix remainder.

```text
banana#
Suffix 5: a#
Suffix 3: ana#  → shared prefix a; split the edge at a
Suffix 1: anana# → continue sharing the ana branch
```

The text example shows shared prefixes among suffixes ending in #. a# and ana# share a, then split at # versus n. Adding anana# can share ana and split afterward. Update edge start/end at the split; each leaf also retains its suffix's starting position for occurrence output.

After each insertion, all processed suffixes have root-to-leaf paths and sibling edges have different first symbols. Splitting preserves the old route and adds exactly the new one. One insertion can compare O(n) symbols, totaling O(n²) time despite O(n) final tree size. A compact result does not prove a fast construction.

## Ukkonen handles many suffixes in one phase

Ukkonen reads the text from left to right. Each new symbol starts a **phase**: open leaf edges grow by one symbol, then the algorithm handles suffixes that still need a matching path. It does not return to the root and reread every suffix from the beginning.

In the common presentation of Ukkonen's algorithm, a phase applies three rules:

1. **Rule 1 — extend the leaves:** append the new symbol to every open leaf edge. Implementations often share one `end` variable across those edges, so one increment updates them all.
2. **Rule 2 — create a missing branch:** if the current suffix has no path containing the new symbol, create a leaf. When its endpoint lies inside an edge, split there: the prefix leads to a branching node, the old continuation stays in place, and the new symbol leads to a leaf. Then follow a suffix link to handle the next pending suffix in the phase.
3. **Rule 3 — the path already exists:** if the new symbol continues from the active point, make no structural change for this extension; advance the active point by one symbol and stop the phase. The remaining suffixes already have paths, even if their endpoints are still inside edges.

The original paper describes these operations through the active point, endpoint, and open transitions; the Rule 1/2/3 numbering is common terminology in explanations and implementations.

Trace the phases of `aba#`, where `#` is absent from the text:

| Prefix just read | Update and rule | Tree after the phase |
| --- | --- | --- |
| `a` | Create an open root edge for suffix `a`. | The root has an `a` edge to a leaf. |
| `ab` | Rule 1 extends the old leaf edge to `ab`; Rule 2 adds a `b` leaf because the root has no edge starting with `b`. | Two leaf paths: `ab` and `b`. |
| `aba` | Rule 1 extends the two leaf edges to `aba` and `ba`. At the active point, the root already has a path starting with `a`, so Rule 3 stops the phase. The endpoint for suffix `a` lies inside an edge, not at a separate leaf. | Leaf paths `aba` and `ba`; suffix `a` is still represented implicitly. |
| `aba#` | Rule 1 extends the old edges to `aba#` and `ba#`. From point `a`, the old edge continues with `b`, not `#`; Rule 2 splits after `a` and adds a leaf for `a#`. The pending suffix `#` is added as a root leaf. | All four suffixes `aba#`, `ba#`, `a#`, `#` end at four leaves. |

At the final split, the root-to-`a` edge uses label `[0,1)`, its old continuation uses `[1,4)` (`ba#`), and the new leaf edge uses `[3,4)` (`#`). The branching node spells `a`; its suffix link points to the root, the node for the string after dropping the first symbol. This trace shows how a unique sentinel turns implicit endpoints into distinct suffix leaves.

The **active point** stores the current endpoint as a node, the first symbol of the next edge, and the number of symbols already consumed on that edge. Common implementations call these `active_node`, `active_edge`, and `active_length`; `active_edge` is usually a text index, not a pointer to an edge object. A counter commonly called `remainder` is another implementation convention: it increases with each new symbol and decreases whenever Rule 2 adds a branch for one pending suffix. If Rule 3 stops the phase, the remaining count carries over; those suffixes already have paths, although their endpoints may remain implicit. Ukkonen's original paper describes the state through the active point and endpoint rather than a variable named `remainder`. Keeping an endpoint inside an edge avoids creating a node for every suffix.

### A reference pair locates a point inside an edge

The original paper represents a point with a **reference pair**: an explicit node `s` plus the text segment still to read from that node. Write it as `(s, [k,p))`: `s` is the anchor, and `[k,p)` is a range in the original text, so edge labels do not need to be copied into new strings. The paper uses inclusive endpoints; this note uses a half-open interval to match the edge labels in its trace.

In the completed `aba#` tree, the root reaches node `a` through `[0,1)`, then the next edge is labeled `[1,4)`, or `ba#`. The point after `ab` can be written `(root, [0,2))`, but that pair is not **canonical** because it passes through the explicit node `a`. Its canonical form is `(node_a, [1,2))`: anchor at the closest explicit node and keep only the remaining `b` on the edge. Both pairs identify the same locus; the canonical one makes the next edge to inspect explicit.

To canonicalize a pair, when its remaining segment covers the whole next edge label, follow that edge to its child and advance the left index by the edge length. Repeat until the segment ends inside an edge or exactly at a node. This is the paper's **canonize** operation and the idea behind skip/count in common implementations: jump over an edge label instead of comparing its characters one by one. When a suffix link moves from node `a` to the root, the remaining `b` is still `[1,2)`; change the anchor, then canonicalize again if needed. The suffix link removes the first symbol of the root path, while canonization locates the remaining suffix in the tree.

Reference pairs also clarify the test before splitting an edge. In the final phase of `aba#`, the point after `a` is still inside an open edge; the old next symbol is `b`, while the new symbol is `#`. They differ, so split at that point: the old branch continues with `[1,4)` (`ba#`), and the new branch uses `[3,4)` (`#`). If the next symbol on the edge already equals the new symbol, the path exists and Rule 3 stops the phase; if the point is an explicit node, inspect its outgoing edge. The paper calls this check-and-split operation `test-and-split`.

A suffix link from a node whose root path spells `cX` points to the node whose root path spells `X`. After a split, this link moves to the next suffix by dropping the first symbol instead of searching again from the root. If a phase creates several branching nodes, the implementation remembers the previous split and fills its link once the corresponding target is known.

Skip/count avoids comparing every character along an edge. If `active_length` covers the whole current edge, jump directly to its child, subtract that edge's length from `active_length`, and continue. Edge labels are still checked by their indices, but their characters do not have to be reread one by one.

These optimizations explain the linear bound. The tree has O(n) leaves and branching nodes. Over the full construction, suffix links decrease the string depth at the active point; each new symbol increases it by only one per phase, so total link traversals are O(n). When active points are canonicalized, each skip removes a positive-length piece from the remaining reference; that reference grows only as new text symbols arrive, for O(n) total skipped work. Thus there are O(n) structural and transition operations. The O(n) bound assumes O(1) edge lookup, often from a fixed alphabet table; a balanced map over an alphabet of σ symbols adds a factor of O(log σ).

Inserting suffixes one at a time is still useful because it makes edge splits and root-to-leaf paths clear, but its worst-case time is O(n²). Ukkonen avoids repetition with the three rules, active point, suffix links, open leaf edges, and skip/count; without the conditions behind these amortized steps, a linear-time claim is not justified.

## A query can end inside an edge

Follow the pattern's labels from root. A mismatch or missing edge means absence. If the entire pattern has been consumed, even inside an edge, every descendant leaf gives an occurrence; the pattern need not end at an explicit node.

```note-visualization
{"id":"suffix-tree-search","preset":"normal"}
```

With O(1) edge lookup, finding and reporting occ positions costs O(|p|+occ). Empty patterns and sentinels need an API convention; users commonly query original s without treating # as real content. Existence alone does not require visiting every leaf.

The deepest internal node by **total label length**, not edge count, gives a longest repeated substring. At least two descendant leaves prove two occurrences. In banana, suffixes at 1 and 3 share ana; they overlap, so nonoverlapping repetition needs an added positional condition.

## Two texts in one tree

For A#B$ with distinct sentinels absent from both texts, classify leaves by whether their start belongs to A or B. The deepest internal node with leaves from both sources gives the longest common substring. Depth counts symbols before separators; crossing a separator does not produce a valid substring of both sources. Distinct sentinels preserve separate endings and prevent false cross-boundary sharing.

For static texts, suffix arrays are often smaller and simpler, while trees directly expose prefix branches and descendant enumeration. Choose by queries and memory rather than only the best linear construction bound. Byte/rune/grapheme units must remain consistent too.

## Try and compare

1. What root edges occur in aba#'s compressed trie, and how does a branch?
2. Why must the sentinel be absent from input?
3. Which banana suffixes share ana, and why measure label length instead of edge count?
4. When extending prefix `ab` by `a`, why does suffix `a` not become a separate leaf? Which rule applies?

**Answers:** (1) Root edges start a,b,#. After a, split into # for a# and ba# for aba#; b leads through ba#. (2) It marks distinct endings without being mistaken for interior content, giving the correct suffix leaves. (3) Positions 1 and 3; compressed edges can span many symbols, so edge count is not string length. (4) After `ab`, the root already has a path starting with `a`; appending `a` triggers Rule 3, so the tree's structure does not change and suffix `a` remains an implicit endpoint on the edge.

## References

[Ukkonen — *On-line construction of suffix trees*, §§3–4](https://www.cs.helsinki.fi/u/ukkonen/SuffixT1withFigs.pdf) explains active points, open leaf edges, splitting rules, and the amortized analysis of the online algorithm. [Suffix-array construction](/en/notes/data-structures-algorithms/suffix-array-construction/) offers an alternative for a static array-based index.
