---
title: "B-trees and B+ trees: wide trees for page-based storage"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/b-trees"
series: "Advanced DSA"
seriesOrder: 7
tags: ["b-tree", "b-plus-tree", "external-memory", "index"]
description: "Learn how wide nodes search by page, preserve balance through splits, borrowing, and merges, and scan key ranges efficiently."
draft: false
updated: 2026-10-28
---

A balanced BST in RAM needs about `O(log n)` pointer steps to find a key. If each node lives on a different storage page, visiting each node can trigger another page read. A B-tree reduces the number of levels by putting many keys and children in each node. One page read can then eliminate many key ranges at once.

We will begin with the page model, then see how the balance rules work, and use B+ trees to understand why this structure fits range queries. The occupancy limits below follow the chosen theoretical convention; a real engine also has page headers, slot directories, variable-length keys, record pointers, and its own rules.

## Page size determines how many branches fit

Suppose each node occupies a page of `P` bytes, of which `H` bytes hold page metadata. If an average key uses `K` bytes and each child pointer uses `Q` bytes, an internal node can hold approximately:

`q_max ≈ floor((P - H - Q) / (K + Q))`

separator keys and `q_max + 1` children. This estimates fixed-size keys and pointers; per-entry metadata, variable-length keys, and space reserved for updates reduce the actual capacity. For example, with a 4 KiB page, a 256-byte header, an 8-byte key, and an 8-byte pointer, the estimate is about 239 separator keys, or about 240 children. Each level can divide the data into many ranges.

A small height reduces the number of pages on a search path, but it does not remove the work inside each page. We still locate a separator to choose a child; binary search takes about `O(log f)` comparisons for `f` children, while insertion or deletion may shift many entries within a page. A B-tree trades several small in-memory operations for fewer page reads.

A search path with height `h` edges touches at most `h + 1` pages in the one-node-per-page model. That is the number of pages examined, not always the number of device reads: the root and upper levels are often kept in RAM by the buffer pool. Distinguish **page visits** from **physical I/O**. If a page is already cached, the algorithm still visits it but may not read it from storage.

## Fix a convention before counting keys

References use “order,” “degree,” and “fanout” differently. This article uses **minimum degree** `t ≥ 2`:

- Each nonroot node holds between `t - 1` and `2t - 1` sorted keys.
- An internal node has exactly one more child than keys. A nonroot internal node therefore has between `t` and `2t` children.
- A leaf root may be empty when the tree is empty, or hold up to `2t - 1` keys. An internal root has at least one key and two children.
- All leaves are at the same depth.

The examples use **distinct keys** so the child ranges are easy to see. If data can contain duplicate keys, order entries by a pair such as `(value, record_id)`, or define how equal keys are stored and searched as a group. Every search must use one consistent total order.

For a node `[10 | 20 | 30]`, its four children hold keys below 10, from 10 up to but not including 20, from 20 up to but not including 30, and 30 or greater. Searching for 26 follows only the third child. In a classical B-tree, if the record for key 20 is stored in this node, the search can stop here. In a B+ tree, an internal key only guides the search; the search continues to the leaf containing the data.

Equal leaf depth prevents the tree from becoming skewed. Minimum occupancy prevents paths from becoming too long. We can see the height bound by counting the fewest possible keys: if height `h` is the number of edges from the root to a leaf and the root is internal, the minimum key count satisfies `n ≥ 2t^h - 1`. Therefore `h ≤ log_t((n + 1) / 2)`. For example, with `t = 2` and `h = 4`, the tree needs at least 31 keys. Even as the data set grows, the many branches per page keep the number of levels small.

## Search narrows the key range at each level

At each node, compare the target with the sorted separators. If the node contains a record for the key, return it under the classical B-tree model; otherwise choose exactly one interval and follow its child. If the key is absent when we reach a leaf, the search fails.

The height is `O(log_t n)` under this degree convention. When one node corresponds to one page, the path has the same asymptotic number of page visits. Locating an item within a page still costs CPU comparisons; a B-tree does not make the in-page search free just because the page was read once.

## Insertion: split full nodes before descending

One top-down insertion strategy splits a full node before descending into it. With minimum degree `t`, a full node has `2t - 1` keys. Promote its middle key to the parent and leave `t - 1` keys in each new node. If the split node is internal, divide its children according to the new key ranges as well.

Let `t = 2`, so a node holds at most three keys. After inserting 1, 2, and 3, the root leaf is `[1 | 2 | 3]`. Before inserting 4, the root is full. Create a new root containing 2, with children `[1]` and `[3]`. Descend into the right child and insert 4:

```text
        [2]
       /   \
     [1]  [3 | 4]
```

The middle key leaves the old node and becomes a key in its parent, so each new child has one key, the minimum `t - 1`. Splitting the root adds a level to the whole tree; an individual leaf never increases its depth on its own. When a full child is split, its middle key and new child pointer must be inserted into the parent. If the parent is also full, splitting can continue up the path; this is how the height grows while all leaves remain at the same depth.

```note-visualization
{"id":"btree-insert","preset":"normal"}
```

## Deletion: preserve enough space before descending

Deleting from a leaf is straightforward if at least `t - 1` keys remain. The harder case is a child already at minimum occupancy: deleting another key would cause **underflow**. One top-down deletion strategy repairs the child before entering it:

1. If a sibling has more than `t - 1` keys, borrow through the parent.
2. If neither sibling can lend a key, merge the child with a sibling and the parent's separator.
3. If this leaves the parent short of keys, continue repairing at the parent level.

With `t = 2`, consider root `[20]`, children `[10]` and `[25 | 30]`, and a request to delete 10. The left child has one key, but the right child has an extra key. Before descending, move 20 from the parent into the left child and move 25 from the right child up to the parent. Then delete 10:

| Time | Root | Left child | Right child |
| --- | --- | --- | --- |
| Before | `[20]` | `[10]` | `[25 | 30]` |
| Borrow through parent | `[25]` | `[10 | 20]` | `[30]` |
| Delete 10 | `[25]` | `[20]` | `[30]` |

Borrowing does not mean moving an arbitrary key between two nodes. The parent separator changes the ranges, so the donor, recipient, and parent must all be updated consistently. For internal nodes, a boundary child pointer must also move so it still points into the correct range.

Deleting a key from an internal node has three important cases. If its left subtree has at least `t` keys, replace the key with its predecessor, the largest key on the left, then delete that predecessor below. If the right subtree has at least `t` keys, use its smallest key, the successor. If both subtrees have only `t - 1` keys, merge them with the key in the current node and continue deleting inside the merged node. For example, `[10] | 20 | [25]` merges into `[10 | 20 | 25]`; deleting 20 leaves `[10 | 25]`.

If a merge empties an internal root and leaves it with one child, that child becomes the new root and the tree loses one level. If a leaf root loses its last key, the representation becomes an empty tree. These root exceptions matter: ordinary nodes must meet the minimum occupancy, while the root may be smaller as the tree begins or contracts.

```note-visualization
{"id":"btree-delete","preset":"normal"}
```

## B+ trees separate routing from stored records

A classical B-tree can store records in both internal nodes and leaves. A B+ tree stores records, or pointers to records, in the **leaves**; internal nodes hold only separators and child pointers. Because internal nodes do not need space for payloads, they can often fit more separators on a page. Each level can therefore have a high fanout.

Even when a separator matches the target exactly, a B+ search continues to a leaf. If separator `8` is the smallest key in the right subtree, the routing rule can be: keys below 8 go left; keys from 8 onward go right. Leaves are usually linked in sorted order. To read keys from 42 through 80, find the leaf containing 42 once, then follow the leaf links until passing 80.

For a leaf split, suppose each leaf can hold at most three records. Leaf `[3 | 6 | 8]` is full; inserting 9 creates the temporary sequence `[3 | 6 | 8 | 9]`. Split it into `[3 | 6]` and `[8 | 9]`, then **copy** the first key in the right leaf to the parent as its separator. Key 8 stays in the right leaf because that is where its record lives:

```text
            [8]                 separator in the internal node
           /   \
      [3 | 6]  [8 | 9]          record 8 remains in the right leaf
```

This is an important difference from the classical B-tree example: when an internal B-tree node splits, the median moves out of that node and into the parent; when a B+ leaf splits, the record remains in the leaf and its separator is commonly copied upward. Implementations can choose different separators and boundary rules; search, insertion, and deletion must follow the same choice.

Deletion can also underflow a B+ leaf. Suppose the leaves are `[3 | 6 | 8]` and `[10 | 12]`, the parent separator is 10, and each leaf must hold at least two records. Deleting 12 leaves `[10]`, which is short by one record. The left leaf can lend its largest key, 8: the leaves become `[3 | 6]` and `[8 | 10]`, and the parent separator changes to 8. If no sibling can lend, merge the leaves and remove the corresponding parent pointer and separator. An underflow can then propagate up the tree to the root.

Range-scan cost depends on how much data is returned. If `h` is the height and `p` is the number of leaf pages visited, the search must descend once and read the result pages: about `O(h + p)` page visits, plus the comparisons and output work for `k` records. Saying only “a range scan is `O(log n)`” is incomplete: that describes finding the starting point, not reading all result pages.

## B* trees and page occupancy

A B* tree is a B+ tree variant. Before splitting a node, it tries to redistribute keys with a sibling. If the neighboring node is full too, the two nodes can split into three. These rules raise the theoretical minimum occupancy to about two-thirds rather than one-half, but make updates more complex. This is one design choice; it is not required for a correct B+ tree.

Higher occupancy fits more records into fewer pages, but leaves less room for new inserts. In a page-based engine, an insert can fill a page and cause a split; a leaf split adds a pointer to the parent, and splits can cascade upward. A real implementation balances space use, update volume, and page-movement cost. No single occupancy target is best for every workload.

## How database indexes use the idea

The PostgreSQL 18 documentation describes a multi-level page-based B-tree: each level can be traversed as a doubly linked list of pages, leaf tuples point to table rows, and splits can cascade from a leaf to the root. InnoDB 8.4 also stores index records in B-tree leaf pages; its default page size is 16 KiB, determined when the instance is initialized. These are details of two systems, not invariants of every B-tree library.

A tree that preserves ordering and occupancy in RAM is not yet a safe storage engine. Concurrent updates need synchronization; crashes need recovery and write ordering; persistent data needs a buffer manager and durable storage. The tree answers **where to place data**. WAL, latches, and recovery answer different questions.

## Check your understanding

**1.** Do larger pages and separator keys increase or decrease fanout? **2.** With `t = 2`, how is node `[1 | 2 | 3]` split before inserting 4? **3.** In the B+ split of leaves `[3 | 6 | 8]` and `[8 | 9]`, where is record 8 stored? **4.** If a query returns multiple leaf pages, why is its cost not just `O(log n)`?

**Explanation:** A larger page can fit more entries, while larger keys and metadata consume space and reduce the number of children. With `t = 2`, median 2 becomes the new root, the leaves hold `[1]` and `[3]`, and 4 is inserted into the right leaf. In a B+ tree, 8 is copied to the parent for routing but its record remains in the right leaf. `O(log n)` describes finding the starting point; reading and returning result pages still costs time in proportion to the range.

Further reading: [OpenDSA `17.6 — B-trees](https://opendsa-server.cs.vt.edu/ODSA/Books/pubbook/odsa-all-0013bb43-a12f-4ab3-9b86-73b317f1e37e/fall-2017/Public_Access_0926b/html/BTree.html) explains splitting, borrowing, merging, B+ trees, and B* trees; [MIT 6.830 Lecture 6 — Access Methods](https://ocw.mit.edu/courses/6-830-database-systems-fall-2010/1343b2699f7d4c76a768b8f45b1674b1_MIT6_830F10_lec06.pdf) places B+ trees in the page/record model; [PostgreSQL 18 — B-tree indexes](https://www.postgresql.org/docs/18/btree.html) and [MySQL 8.4 — Physical structure of an InnoDB index](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html) document current implementations.
