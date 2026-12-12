---
title: "Balanced search trees: AVL, red-black, and splay"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/balanced-search-trees"
series: "Advanced DSA"
seriesOrder: 6
tags: ["avl", "red-black-tree", "splay-tree", "rotation"]
description: "Understand how rotations preserve search order and how three balancing strategies provide different guarantees."
sources:
  - title: "Balanced Binary Trees — MIT 6.006 Spring 2020, Recitation 7"
    url: "https://live.ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/16d43dec3488717057d7daff2bac3400_MIT6_006S20_r07.pdf"
  - title: "Red-Black Trees — Open Data Structures, Chapter 9"
    url: "https://opendatastructures.org/newhtml/ods/latex/redblack.html"
  - title: "Red-Black Trees — University of the Witwatersrand, Chapter 7"
    url: "https://courses.ms.wits.ac.za/~steve/aaa/book/large/RedBlack.html"
  - title: "Red-Black Trees — Dartmouth CS 10, Lecture 22"
    url: "https://www.cs.dartmouth.edu/~thc/cs10/lectures/0519/0519.html"
  - title: "Self-Adjusting Binary Search Trees — Sleator and Tarjan"
    url: "https://www.cs.cmu.edu/~sleator/papers/self-adjusting.pdf"
  - title: "Splay Trees — Carnegie Mellon University"
    url: "https://www.cs.cmu.edu/afs/cs.cmu.edu/academic/class/15451-f97/www/splay.html"
draft: false
updated: 2026-10-28
---

Inserting 1,2,3 into an ordinary BST produces a rightward chain. Searching for three follows every node; continuing in increasing order can make paths linear. Balanced search trees add a way to control shape or the total cost of a sequence while preserving BST order.

AVL, red-black, and splay trees all rotate, but their guarantees differ. AVL controls height differences, red-black controls colors and black height, and splay adjusts after accesses with an amortized bound.

## A rotation preserves order by moving the middle subtree

Let x have right child y; A is x's left subtree, B y's left subtree, C y's right subtree. BST order is `A<x<B<y<C`. A left rotation at x makes y the regional root, x its left child, and B x's right child; A and C retain their sides.

Inorder remains A,x,B,y,C. B fits to x's right because its keys lie between x and y. Forgetting that transfer loses nodes or damages links. Right rotation is symmetric. Update the previous parent's link or overall root, plus any height/size metadata.

A rotation changes O(1) local links and metadata. The balancing invariant must explain when and where to apply it.

## AVL bounds height differences at every node

Balance factor `height(left)-height(right)` must be −1, 0, or 1. After insertion/deletion, only ancestors along the modification path can change height; update and check them upward. Untouched subtrees preserve their invariant. If nodes store heights, recompute them after each rotation from the lower node to the higher one; update subtree sizes or aggregates in the same order if they are stored.

Inserting 1,2,3 makes node one right-heavy by two levels, the right-right case. Rotate left at one: root two with children one and three, still inorder 1,2,3. For 3,1,2, the violation at three is left-right: rotate left at child one, then right at three, again producing root two.

```note-visualization
{"id":"avl-insert","preset":"normal"}
```

The four patterns are left-left/right rotation, right-right/left rotation, left-right/two rotations, and its right-left mirror. After deletion, choose the rotation from the balance factor of the imbalanced node and its heavier child, not from the direction of a newly inserted key. With `BF=height(left)-height(right)`, if `BF(x)=+2`, use one right rotation when `BF(left)>=0`, and left-at-child then right-at-x when `BF(left)<0`. If `BF(x)=-2`, use one left rotation when `BF(right)<=0`, and right-at-child then left-at-x when `BF(right)>0`. A child with BF zero occurs only after deletion: one rotation restores balance but does not lower the subtree's height further, so upward repair can stop there. In other cases, the height decrease can continue to affect the next ancestor.

Why does a local rule bound global height? An AVL tree of height h with the fewest nodes has child heights h−1,h−2, giving `N(h)=1+N(h−1)+N(h−2)`. This grows exponentially in h, hence h=O(log n). Search, insertion, and deletion are worst-case O(log n), with constant-time local metadata work and rotations.

## Red-black allows unequal heights while limiting imbalance

Treat nil leaves as black. The root is black; red nodes have no red children; all paths from a node to descendant nil leaves have the same black-node count under one counting convention. Real nodes are red or black. Equal black counts alone would allow arbitrarily many consecutive red nodes on one path; the no-adjacent-red condition is essential.

Without consecutive reds, a path has at most about one red between successive black nodes. Equal black height bounds the longest path by twice the shortest. To connect this to node count, let b count black nodes down to a nil leaf, excluding the starting node but including nil. This subtree contains at least `2^b−1` real nodes: each black level requires two branches attaining the remaining black count. Thus b is at most `log₂(n+1)`, and total height is O(log n). This is asymptotic balance without AVL's maximum height difference of one. [Open Data Structures: Red-Black Trees](https://opendatastructures.org/newhtml/ods/latex/redblack.html) develops this height argument.

One useful mental model treats a red node as “merged” with its black parent into a multi-key node in a 2–4 tree. When insertion overfills such a node, color changes simulate splitting it; when deletion leaves a node short of a key, borrowing from a sibling or merging explains why colors change, rotations occur, or a problem moves to the parent. This links the color rules to a multiway tree whose leaves have equal depth instead of treating them as disconnected tricks.

```note-visualization
{"id":"red-black-insert","preset":"normal"}
```

New nodes are usually inserted red to avoid changing path black counts. If the parent is black, there is no violation. If both parent and uncle are red, color them black, color the grandparent red, and continue checking from the grandparent. If the uncle is black, first rotate at the parent when the node and parent form a bend; that converts it to a straight line. Then color the parent black, the grandparent red, and rotate at the grandparent. The mirrored case swaps left and right. Finally keep the root black. In a standard insertion of 1,2,3, the initial chain has two reds below root one; rotation/recoloring yields black root two with red children one and three.

When deleting a node with two children, copy its successor (the smallest key in its right subtree) into it, then physically remove that successor, which has at most one child. The color of the physically removed node determines repair: removing red does not change black height; replacing a removed black node with a red node is fixed by coloring the replacement black; if the replacement is still black, treat that position as carrying **one extra black unit**. “Double black” is bookkeeping for the deficit, not a third stored color. The table gives one common bottom-up repair algorithm; implementations may organize its cases differently.

Assume `x` is the double-black left child of parent `p`, with sibling `w=p.right`, near child `w.left`, and far child `w.right`. Treat nil nodes as black. If `x` is on the right, mirror left and right in the operations:

| State of `w` | Repair | Result |
| --- | --- | --- |
| `w` is red | Color `w` black and `p` red; rotate left at `p` | The shape changes so `x` has a black sibling; continue with the cases below |
| `w` is black, both children black | Color `w` red; move the extra black from `x` to `p` | If `p` is red, color it black and stop; if `p` is black, continue repairing at `p`; if `p` is the root, discard the extra black there |
| `w` is black, near child red, far child black | Color the near child black and `w` red; rotate right at `w` | Converts the configuration to the far-child-red case |
| `w` is black, far child red | Give `w` the color of `p`; color `p` and the far child black; rotate left at `p` | Absorbs the extra black and finishes |

The first and near-child cases only change the shape so another case can handle the deficit; only the two-black-children case can move it up to the parent. Repair follows at most the tree height, so it remains O(log n). Red-black trees permit more height variation than AVL. In a standard bottom-up implementation, insertion uses at most two rotations and deletion at most three, though color repairs can move up O(log n) levels. Rotation counts and path lengths alone do not determine which implementation is faster on a real workload.

A small example of the two-black-children case: before deletion, black root `4(B)` has black leaf children `2(B)` and `6(B)`. Deleting leaf 2 creates a double-black `NIL` position on the left; sibling 6 and both NIL children are black. Color 6 red and move the extra black up to root 4; the root absorbs it. The left path now contains `4(B), NIL(B)` and the right path `4(B), 6(R), NIL(B)`, so both still contain the same number of black nodes.

## Splay distributes access costs over a sequence

Splay trees require no stored color or height invariant. After access, rotations bring the relevant node to root: zig when its parent is root, zig-zig for matching directions, zig-zag for opposite directions. Standard zig-zig rotates at grandparent then parent; zig-zag rotates at parent then grandparent. Arbitrarily replacing these patterns with repeated single rotations does not inherit the same analysis.

```note-visualization
{"id":"splay-access","preset":"normal"}
```

Accessing three on chain 1→2→3 and splaying with two left rotations can produce root three above two above one. Another access to three is close; another deep access can still cost O(n). Standard unsuccessful searches commonly splay the last visited node, while insertion/deletion use corresponding splay/join procedures preserving BST order.

The basic guarantee is amortized O(log n) for standard operations over a sequence, accounting for the initial state when stating total bounds. The proof assigns potential `Φ=Σ log₂(size(v))`, where `size(v)` is the number of nodes in v's subtree. For a key x being splayed, the access lemma bounds amortized cost by `3(log₂ n−log₂ size(x))+1`, with `size(x)` measured before splaying. An operation's amortized cost is its actual cost plus the change in potential; summed over a sequence, successive potential changes telescope, so expensive operations are paid for by potential accumulated at other steps. Thus each operation has amortized O(log n) cost, although an individual path can still be O(n). Because an accessed node becomes the root, an immediate repeated access is cheap, and the amortized bound does not assume random requests.

Even a search can change links, so concurrent readers cannot assume splay searches perform no writes without suitable synchronization.

| Structure | Guarantee | Trade-off to remember |
| --- | --- | --- |
| AVL | Worst-case O(log n) | Tighter height; deletion can rotate at several ancestors |
| Red-black | Worst-case O(log n) | Few rotations in the standard algorithm, but recoloring can travel O(log n) levels |
| Splay | Amortized O(log n); individual O(n) possible | Learns from the access sequence, but accesses write to the tree |

## Check your reasoning

**1.** Why must a left rotation retain B? **2.** Does equal black height require equal path lengths? **3.** Why must AVL deletion inspect the child's BF? **4.** Why can removing a red node not create a black-height deficit? **5.** What does splay's amortized bound say about one request?

**Explanation:** B's keys lie between x and y; transferring it right of x preserves both nodes and ordering. Equal black counts allow different red counts; prohibiting adjacent reds bounds that difference. After deletion, the child's BF distinguishes a single rotation, a double rotation, and the BF-zero case where height stops decreasing. Removing a red node does not remove a black node from any path. Amortization bounds sequence cost under its analysis conditions; it does not cap one deep access, so per-request deadlines need another guarantee.

Further reading: [CMU: Splay Trees](https://www.cs.cmu.edu/afs/cs.cmu.edu/academic/class/15451-f97/www/splay.html) explains rotations and splay's guarantee.
