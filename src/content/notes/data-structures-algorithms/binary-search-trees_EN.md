---
title: "Binary search trees: preserve order through search, insertion, and deletion"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/binary-search-trees"
series: "DSA Foundations"
seriesOrder: 16
tags: ["bst", "search-tree", "deletion", "invariant"]
description: "Follow the global BST invariant, height-dependent costs, and the three deletion cases."
draft: false
updated: 2026-10-28
---

A binary tree alone does not enable fast search. Comparing a key with the root can eliminate a whole subtree only under a rule covering **all descendants**: every left key is smaller, every right key larger. That is the binary search tree, or BST, invariant.

This article uses distinct keys. Duplicates require a policy: increment a count, retain payloads, direct equals to one side, or reject them. That policy affects search and deletion and must remain consistent.

## Each search step eliminates a key range

Consider root five, left three, right seven with children six and eight. Searching for six goes right at five because all left keys are smaller than five; left at seven because all its right keys exceed seven; then finds six. Reaching nil means the only permitted search path has ended without the key.

This Go function uses `TreeNode` with Value, Left, Right from [trees and traversals](/en/notes/data-structures-algorithms/trees-and-traversals/). Declare it at package scope; no import is needed:

```go
func Contains(root *TreeNode, key int) bool {
    for root != nil {
        if key == root.Value { return true }
        if key < root.Value { root = root.Left } else { root = root.Right }
    }
    return false
}
```

The loop invariant is that a key present originally remains in the subtree at current root. Each comparison selects the allowed range without losing it. One iteration descends a level, giving O(h) time and O(1) auxiliary space in this iterative version, with h measuring path height asymptotically.

```note-visualization
{"id":"bst-search","preset":"normal"}
```

Insertion follows the same path to a nil link and attaches a new node. Its allowed range is the intersection of all ancestor constraints. Checking only the parent is insufficient: root ten, left five, and five's right child twelve violate BST order despite twelve>five on the last edge.

```note-visualization
{"id":"bst-insert","preset":"normal"}
```

Inserting 1,2,3,4 in order creates a right chain in an ordinary BST; h=n−1 and operations can take Θ(n). Two child fields do not imply automatic balance. Only with h=O(log n) do the same search/insertion procedures become logarithmic.

## Inorder ordering follows from whole subtrees

Visit left subtree, node, right subtree. By induction, each subtree's inorder is increasing. All left keys are below the node and all right keys above it, so concatenation is increasing globally. Full traversal costs O(n), unlike an O(h) search path.

Minimum follows left links; maximum follows right. A node's successor, when a right subtree exists, is its minimum. Otherwise use the nearest ancestor for which the node lies in the ancestor's left branch, tracked as a candidate while searching from root. Predecessor is symmetric. Each takes O(h), without traversing the entire tree.

Use these neighbors to schedule landings. Suppose reserved times are `{41, 46, 49, 56}` minutes, and a new time is rejected if it is **less than** `k=3` minutes from an existing one. For `t=44`, the successor is 46, only two minutes away, so reject it. For `t=53`, the predecessor 49 is four minutes away and the successor 56 is exactly three minutes away; no other reservation can be closer, so accept it. Only the two neighbors need checking because all other keys lie farther away in the ordering.

This is why we choose a structure for the whole group of operations rather than for just one:

| Structure | Find the two neighboring times | Insert a time |
| --- | --- | --- |
| Sorted array | O(log n) by binary search | O(n) to shift elements |
| Min-heap | O(n) to find the nearest time | O(log n) |
| Hash set | O(n): equality lookup does not find neighbors | O(1) expected |
| Ordinary BST | O(h) | O(h) |

If times are integer minutes in a small domain, a directly indexed array may work. It is a poor fit for arbitrary precision or a very large time range. A BST supports neighbor lookup and insertion along one search path, but only a tree with `h=O(log n)` gives logarithmic costs.

## Store subtree sizes to count by rank

Sometimes we need to know how many keys are at most a threshold `t`, not merely whether `t` exists. An inorder traversal followed by counting costs O(n). Instead, store each node's subtree size:

```text
49 (6)
├── 46 (2)
│   └── 43 (1)
└── 79 (3)
    ├── 64 (1)
    └── 83 (1)
```

The number in parentheses counts all nodes in that rooted subtree. Define `size(nil)=0`; for node `v`, `size(v)=1+size(v.Left)+size(v.Right)`. This is an augmentation: keys still determine BST ordering, while subtree sizes help answer questions about position.

Add a `SubtreeSize int` field to `TreeNode` from the previous article; a leaf starts with size 1. Under the article's distinct-key assumption, `RankLE` counts keys `≤ key`. Whenever it moves right, the entire left subtree and the current node are known to be no greater than `key`, so they can be added immediately:

```go
func subtreeSize(node *TreeNode) int {
    if node == nil {
        return 0
    }
    return node.SubtreeSize
}

func RankLE(root *TreeNode, key int) int {
    rank := 0
    for root != nil {
        if key < root.Value {
            root = root.Left
        } else {
            rank += subtreeSize(root.Left) + 1
            root = root.Right
        }
    }
    return rank
}
```

For `RankLE(root, 79)`, at 49 we add `size(46)+1=2+1=3` and move right. At 79 we add `size(64)+1=1+1=2` and move right to nil. The result is 5: the inorder sequence is `43, 46, 49, 64, 79, 83`, and exactly five keys are at most 79.

Insertion increases the sizes along the path from the root to the new node. Deletion must recompute affected nodes bottom-up; when deleting a node with two children, the path from the successor's former position must also be updated. If one size is stale, rank queries above it can be wrong even though BST ordering is still valid. `RankLE` takes O(h) time and O(1) auxiliary space. Each node stores one additional integer, and an ordinary BST may still reach height n−1. Subtree sizes do not balance the tree.

**Further reading:** [MIT 6.006 Fall 2011, Lecture 5](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/d9c745bbfb610e9e53f6aef4261f3805_MIT6_006F11_lec05.pdf), pages 6–7: the `Rank` query and subtree-size augmentation.

## A leaf or one-child deletion redirects access

A leaf has no descendants, so detach its parent link. A one-child node is replaced by that child subtree. All child-subtree keys already satisfy the ancestor constraints inherited through the old node, preserving order.

Deleting root has no parent field to update. The deletion function must return the new root or receive access to the caller's root variable. A singleton tree becomes nil; setting a local pointer parameter to nil does not replace the caller's variable.

## With two children, use the nearest key from one side

Delete seven in the example: its successor is eight, minimum of its right subtree. Replace seven's record with eight's, then delete eight's old node. The result has root five, left three, and right eight with left child six. A successor has no left child—otherwise it would not be minimum—so its old position needs only leaf/one-child deletion.

```note-visualization
{"id":"bst-delete","preset":"normal"}
```

Why is eight valid? Every key left of the old node was below seven and thus below eight. Eight was the right subtree's minimum and is removed from its original position, leaving all remaining right keys above it. Both sides preserve their relationship with the replacement. Using the left subtree's maximum predecessor is symmetric.

Move the associated record when nodes contain keys and payloads; changing only the key while retaining another key's payload corrupts the association. If applications retain node handles, copying contents versus physically moving nodes has different consequences: the same handle may now refer to changed contents. The API must choose behavior consistent with ownership and identity.

## Costs and ordered operations

Search, insertion, deletion, min/max, and predecessor/successor take O(h) for the operations described; full traversal O(n). Two-child deletion adds a successor path, but the combined paths remain O(h), rather than h².

Hash tables suit expected equality lookup without providing key order. BSTs support neighbors/ranges, but ordinary ones do not bound h. For worst-case O(log n), use appropriate AVL/red-black invariants or another balanced structure; [balanced search trees](/en/notes/data-structures-algorithms/balanced-search-trees/) develops this step.

## Check your understanding

**1.** What does deleting root from a singleton five tree return? **2.** Why not replace a two-child node with any key in its right subtree? **3.** Does increasing inorder require balance?

**Explanation:** Return nil, which the caller must retain as the new root. An arbitrary nonminimum right key can leave smaller keys on its right, violating the replacement node's invariant; the successor prevents this. Increasing inorder requires BST ordering even in a chain. Balance controls height and path costs rather than the correctness of inorder ordering.
