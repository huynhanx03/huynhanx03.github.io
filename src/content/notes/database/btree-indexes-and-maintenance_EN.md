---
title: "B-Trees and Indexes: From a Key to a Data Page"
category: "Database"
description: "Follow how a B-tree finds, inserts, and deletes keys in page-based storage; learn which queries an index supports, what it costs, and what its variants change."
updated: 2026-11-05
translationKey: "database/btree-indexes-and-maintenance"
---

Suppose a table contains hundreds of millions of orders. A query for `order_id = 4207` cannot scan every row and still respond reasonably. An index must narrow the search to a small number of page reads while remaining updateable as orders are inserted and deleted. B-trees are common because they keep keys ordered and remain shallow when each page holds many keys.

## Why not use an ordinary binary tree?

A binary search tree can find a key in O(log n) comparisons when balanced. In a database, however, small nodes scattered through memory can require many storage reads. For a database, fetching a page that is not cached is usually far more expensive than performing many comparisons in RAM.

If keys are inserted in increasing order into an unbalanced BST, the tree can become a chain: worst-case lookup grows from O(log n) to O(n). AVL/red-black trees use rotations after inserts/deletes to restore a height bound, but each node still has few children and each step may touch a separate location. A B-tree reduces levels by placing many separators in a page; one lookup can perform several comparisons in RAM after each page is loaded.

In RAM, a child pointer is usually an address that can be dereferenced directly. On disk, a structure commonly stores an offset or page ID; following a pointer to an uncached page makes the database read the whole page, not just the few bytes around a key. Packing several BST nodes into one page improves locality, but the tree still has low fan-out, and balancing may move nodes and require pointer updates. A B-tree shapes its nodes around page transfers: many separators fit in one page, reducing trips to storage.

A B-tree places many keys and child pointers in one node or page. A node may have hundreds of children, depending on key and page sizes. Its height is therefore usually small: a lookup goes from the root through a few internal pages to a leaf. O(log n) still describes the number of levels as the data grows, but the large fan-out is what keeps the number of page accesses low in practice.

### Separate page reads from comparisons

Suppose an internal page holds about 100 separators and a leaf page about 100 entries. For roughly one million entries, a root could point to about 100 internal pages, which point to about 10,000 leaf pages. A lookup touches about three pages if the root is not cached; each page needs a binary search of about `log2(100)`, or roughly seven comparisons in RAM. This is an illustration: separator size, occupancy, duplicate keys, and caching change real counts.

Thus `O(log n)` hides two different costs: page transfers are close to tree height, while total comparisons across nodes are also logarithmic in the number of keys. Root/internal pages are often hot in the buffer cache, so a real query may read only the leaf from storage; cache misses, I/O queues, and random reads still determine tail latency.

## When is it a B-tree, and when is it a B+ tree?

The name **B-tree** is often used for a family of multiway trees. In a general B-tree, keys and values may live in both internal and leaf nodes. In a **B+ tree**, internal nodes keep separators for routing while records or data entries live at the leaves. Every search reaches a leaf, so lookup time is consistent with tree height. Many database indexes called B-trees use rules close to a B+ tree; when tracing an operation, follow the implementation's convention.

If a node can hold at most `N` separators, it needs at most `N + 1` children. The tree maintains occupancy bounds; in many B-tree designs, a non-root node must stay at least about half full. The root is an exception because a small tree may consist of a single root/leaf. Exact thresholds depend on how “order” is defined and whether an engine counts keys or bytes. The important point is that nodes cannot become arbitrarily empty: occupancy bounds keep the tree shallow, while splits, borrowing, and merges restore those bounds after inserts and deletes.


An internal node does not need to contain complete records. It holds separator keys and pointers to children. For ranges `(-∞, 20)`, `[20, 50)`, and `[50, +∞)`, the search key determines the next child. A leaf holds the final index entries; an entry may contain a value, row identifier, or primary key depending on the storage engine.

An internal node with N separators needs N+1 child pointers to represent the range before the first key, ranges between keys, and the range after the last key. For example, separators `[20, 50]` define three ranges; without the final pointer there is no path for keys at least 50. Some implementations store that pointer separately in the header or represent the upper boundary with a high key; see [B-trees on disk](../btree-implementation-variants/).

To find key 42, compare it at the root, choose the range containing 42, descend, and repeat until reaching a leaf. If the leaf contains the key, the index returns the data or location needed to read the row. If not, the lookup ends after checking the appropriate leaf; it does not search every other page.

Figure 4-5 in *Designing Data-Intensive Applications* traces `user_id = 251`: the root chooses the `[200, 300)` range, the next page chooses `[250, 270)`, and the leaf containing keys around `250–254` confirms `251`. Each page routes only within its own range; the number of child references in a page is its **branching factor**. A high fan-out gives the tree fewer levels, so a lookup usually touches fewer pages even though each page still needs several in-memory comparisons.

A common variant links leaves in order. This lets a range scan continue from its first matching leaf to following leaves instead of returning to the root for each key. B-trees therefore support more than equality lookups: they can help with `<`, `>`, `BETWEEN`, ordered prefixes, and `ORDER BY` when the indexed column order fits.

For a multi-column index, “prefix” here means a prefix of the index's key order, not every search for text that begins with some characters. For example, `(tenant_id, created_at)` is ordered by `tenant_id` first and then by `created_at`; a range of `created_at` values is contiguous only within a particular `tenant_id` group. A string-prefix search is usable only when the comparison and collation map it to a contiguous range in the index order.

## Inserts can split pages

If a leaf has room, an insert places the key in order. If the page is full, the engine splits its entries across two pages and promotes a separator to the parent. If the parent is also full, the split can propagate upward. A root split increases the tree's height by one.

Suppose a page holds `[10, 20, 30, 40]` and has room for only four entries. Inserting `25` may produce leaves `[10, 20]` and `[25, 30, 40]`, then update the parent with an appropriate separator. Exact rules depend on the algorithm: B-trees and B+ trees differ in where they keep data keys, separator conventions, and leaf linking.

A split proceeds by finding the leaf and insertion point; allocating a page; distributing entries around a split point; placing a new separator and pointer in the parent; and completing the insert in the correct leaf according to that separator. If the parent is full, splitting continues upward; splitting the root creates a new root. In a B-tree internal split, a separator may be **promoted** as the boundary and removed from the child, while a B+ tree retains keys/values in leaves under its own convention. When reading an implementation, identify its convention before simulating the operation.

Figure 4-6 follows a page responsible for the range `[333, 345)` when key `334` is inserted. The engine splits that range into pages `[333, 337)` and `[337, 345)`, then adds separator `337` and both child references to the parent. If the parent is also full, splitting continues upward; a root split adds a level. Because pages are divided by key range and leaves remain at the same depth, the tree keeps height `O(log n)`. The exact separator depends on the implementation's B-tree/B+ tree convention.

Inserting many keys in ascending order often behaves differently from inserting random keys. Bulk loading can build nearly full leaves in key order and reduce initial splits. Pages that are too full, however, may split more during later updates. Fill factor is a workload choice, not a universally optimal number.

### Page utilization and write amplification

**Page utilization** is the fraction of a page's usable capacity occupied by entries. Dense pages can keep the same key set in fewer pages, making the index smaller and potentially keeping more of it in cache. But an insert into a full page may force a split; lower utilization can make the index larger while leaving room for inserts and updates. Actual capacity is measured in bytes: key width, row locators, slots, and metadata all matter, so counting keys alone is not enough.

A write can touch several structures. For example, adding an order to a table with one primary index and two secondary indexes creates entries in all three indexes. Each entry finds its target leaf; if a leaf is full, a split may allocate a page and update the parent, then propagate upward. One logical change can therefore cause many write operations; the next section gives this gap a name.

The ratio of physical bytes written to the logical bytes requested by the workload is commonly called **write amplification**. Some measurements count I/O operations instead of bytes, so comparisons need the same denominator and measurement layer. In a WAL-based B-tree model, a change usually enters the WAL before the data page is written during a flush; a split may also allocate a page and update its parent, and some configurations log page images to support recovery. One logical change can therefore produce many physical bytes written. The exact path depends on the engine and configuration; not every insert immediately writes a whole page to the device.

Fill factor controls how much room to leave when building an index, but engines define their policies differently. PostgreSQL 18 defaults to fillfactor 90 for B-tree leaf pages during a build and when extending the right edge; leaving room can ease split pressure for some workloads, at the cost of a larger initial index. InnoDB 8.4 tries to leave 1/16 of a clustered-index page free for inserts and updates. During a sorted index build, `innodb_fill_factor` controls how full pages are; pages below `MERGE_THRESHOLD` (50% by default) may be considered for merging. These are engine-specific policies, not settings to apply to every database.

The diagram uses a small B+ tree to show both the structural change and two read paths. Assume each leaf can hold at most three entries and the root is initially a full leaf containing `[10, 20, 30]`. Inserting `40` overflows the leaf; the tree creates two leaves and a new root with separator `30`.

```mermaid
flowchart LR
    subgraph Before["Before inserting 40"]
        old["Root and leaf<br/>10 | 20 | 30<br/>full"]
        incoming["Insert 40"] -.-> old
    end
    subgraph After["After the split"]
        root["Root separator: 30"]
        left["Leaf: 10 | 20"]
        right["Leaf: 30 | 40"]
        root -->|"range: 18 < 30"| left
        root -->|"point: 35 ≥ 30"| right
        left -. "next leaf" .-> right
    end
```

After the split, a point lookup for `35` follows the root to the right leaf `[30, 40]`, then confirms that the key is absent. A range from `18` through `35` descends to the left leaf, returns `20`, follows the sibling link to return `30`, and stops before `40`. For a range with more matches, leaf links let the scan continue in key order without returning to the root for every entry.

### Continue the same tree: insert, then delete

Continue from the diagram: the root has separator `30`, the two leaves are `[10, 20] → [30, 40]`, and each leaf can hold at most three entries. Inserting `50` into the right leaf gives `[10, 20] → [30, 40, 50]`. Now delete `20`:

Suppose ordinary nodes must hold at least two entries. Deleting `20` leaves `[10]` on the left, below the limit. The right leaf has three entries, so it can lend its smallest entry, `30`: the leaves become `[10, 30] → [40, 50]`, and the parent separator changes to `40`. If a sibling cannot lend but the leaves fit together, the tree merges them and removes the corresponding separator/pointer from the parent. If the parent then has too few entries, repair may continue upward; when the root has only one child, the tree can lose a level.

This trace teaches the invariants; it is not a specification for every B-tree. A classical B-tree may **promote** a separator and remove it from the child, while a B+ tree usually keeps the separator's key at the leaf and copies its boundary to the parent. Check leaf capacity, minimum occupancy, and separator rules before using a trace to reason about a specific engine.

## Deletes, merges, and empty space

Deleting a leaf entry does not necessarily return its page to the operating system immediately. The tree must preserve balance and may borrow a key from a sibling or merge pages when occupancy gets low. Under concurrent writes, the structure must also prevent a reader descending through the tree from following an invalid pointer. Some engines delay rebalancing or use other mechanisms to reduce synchronization.

When internal pages merge, the corresponding separator in the parent is commonly pulled down between the two child groups; the pointer to the removed page must also be deleted. Underflow can propagate upward just as overflow does during a split. If two siblings cannot fit together within capacity, redistribute entries and update the separator instead of forcing a merge.

Even when the tree remains logically correct, updates and deletes can leave underused pages, dead entries, or free space. Depending on the index type, the engine may need vacuuming, page compaction, merging, rebuilding, or other maintenance. Do not run a “rebuild” merely because a page is not full: first understand how the engine reclaims free space and what locks, I/O, or downtime the operation requires.

Engines do not have to use the textbook borrow/merge steps exactly as shown in the trace. PostgreSQL 18 can delete index tuples known to be safe when a split is approaching; for some updates that create many obsolete versions, a B-tree can also try bottom-up deletion. VACUUM is still needed for broader cleanup and to ensure old tuples can be reclaimed safely. InnoDB 8.4 tries to merge a page when its fullness drops below `MERGE_THRESHOLD`; merging too early can cause a page to split again soon afterward. Thus, deleting a row does not mean its page is returned to the operating system, and `REINDEX` or a rebuild is not a universal maintenance schedule for B-trees.

## Which queries can an index support?

B-trees suit operators that need key order: equality, ranges, prefixes with compatible collation, or sorting. A composite index `(tenant_id, created_at)` often supports conditions that begin with `tenant_id` and then filter or sort by `created_at`; it is not automatically equivalent to an index on `created_at` alone.

A **covering** index contains enough columns for a query, so in some cases an engine can return results from the index without reading the page that stores the row. In InnoDB, a secondary-index entry also carries the primary key used to find the row in the clustered index; if the index already contains every needed column, that lookup may be unnecessary. PostgreSQL can use an index-only scan, but it may still need to check the heap for MVCC visibility when the visibility map does not mark the page all-visible. Adding columns to an index can avoid row reads for some queries, but makes entries larger, reduces entries per page, and increases write and maintenance work.

A non-covering secondary index usually adds another step: descend from the root to a leaf to obtain a row locator, then read the page that contains the row. PostgreSQL uses a TID to find a tuple in the heap; InnoDB uses the primary key in a secondary-index entry to continue through the clustered index. If many locators are scattered, a range query returning many rows can cause many data-page reads; an index scan is not automatically cheaper than a sequential scan.

The optimizer is not guaranteed to use an index. If a query returns most of a table, a sequential read may be cheaper than many random lookups. Inaccurate statistics or skewed data can also lead to a poor row-count estimate. In PostgreSQL, `ANALYZE` updates statistics and `EXPLAIN` shows which access path the planner intends to choose; `EXPLAIN ANALYZE` actually runs the statement, so consider side effects before using it with a write. Inspect plans and measure real workloads before and after instead of treating the presence of an index as proof that a query is fast.

## Why engines organize trees differently

Some B-tree variants change update policies to reduce in-place writes or locking:

- A **copy-on-write tree** writes new pages during an update and then publishes a new root. Readers can keep using the old tree, but updates produce additional writes and old versions must be reclaimed safely.
- A **lazy B-tree** batches or delays some structural changes to reduce the number of pages written immediately; reads or maintenance must then handle accumulated state.
- **FD-trees and log-structured tree variants** use several sorted runs, batch writes, and merge later; they are closer to the LSM family than to a directly updated B-tree.
- A **Bw-tree** uses delta/update chains and atomic operations such as compare-and-swap to reduce node locking; it must periodically consolidate chains and reclaim memory safely.
- **Cache-oblivious layouts** arrange pages to exploit locality across cache levels without targeting one fixed cache size; results depend on workload and implementation.

These are design directions, not guarantees of every database called a B-tree. *Database Internals* discusses examples such as LMDB, WiredTiger, and the Bw-tree to show how the same goal of key lookup can trade off writes, synchronization, and page reclamation differently.

## B-trees are not every kind of index

Hash indexes optimize equality in a different way but do not provide range order. GiST, GIN, SP-GiST, and BRIN target different data domains or search methods. PostgreSQL documents them as access methods with their own operator classes; MySQL also has index types and rules that depend on the storage engine. We will study product-specific structures in each product topic instead of calling every index a B-tree.

## Building an index while writes continue requires catch-up

A new index must describe the same data that current transactions can see. A useful conceptual sequence is: choose a consistent snapshot, scan the keys to index, process the backlog of writes made during the scan, and then maintain the index alongside later transactions. If the catch-up step is skipped, the index can be missing a row or keeping an old value even though the source table is correct.

This is a principle, not a claim that every engine uses the same algorithm or locks. Online/concurrent index creation, writer blocking, change capture, and failure conditions vary by database and version. Rebuilding a **materialized view** or another derived index has the same snapshot–catch-up–publish problem; see the [derived-data note](/en/notes/database/materialized-views-and-incremental-maintenance/) for comparison.

## Check your understanding

**Why does a high-fan-out B-tree reduce storage reads?** Each internal page routes to many children, so one level covers far more keys than a binary tree level.

**Does an index on `created_at` guarantee that `ORDER BY created_at` is always fast?** No. The optimizer considers row counts, index order, filters, heap access costs, and statistics. Check the plan against real data.

**Can adding an index make a system slower?** Yes. Writes may update another structure, and the index consumes cache and storage. Create indexes when a workload justifies them.

**Will an index on `(tenant_id, created_at)` necessarily help a query that filters only on `created_at`?** We cannot conclude that from the column names alone. The tree orders by `tenant_id` first, so the same timestamps are spread across tenant groups. Check the query predicates, the engine's capabilities, and its execution plan.

**Will a lower fill factor always make inserts faster?** No. Extra free space can postpone some splits, but the index is larger and consumes more cache; the result depends on key distribution, insert order, update rate, and workload.

Additional source: *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “Composing Data Storage Technologies” and “Creating an Index,” PDF pp.571–572.

Reading: *Database Internals*, chapters 2, 4, and 6; *Designing Data-Intensive Applications*, 2nd edition, chapter 4, PDF pp.149–152 (including Figures 4-5 and 4-6); *High Performance MySQL*, 3rd edition, chapter 5 (used for its principles and InnoDB examples from its publication period, not as a substitute for current version rules); the official docs for [PostgreSQL 18 B-trees](https://www.postgresql.org/docs/18/btree.html), [PostgreSQL 18 index creation and fillfactor](https://www.postgresql.org/docs/18/sql-createindex.html), [PostgreSQL 18 index-only scans](https://www.postgresql.org/docs/18/indexes-index-only-scans.html), [PostgreSQL 18 index usage](https://www.postgresql.org/docs/18/indexes-examine.html), [InnoDB 8.4 clustered and secondary indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html), [InnoDB 8.4 physical index structure](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html), and [InnoDB 8.4 page merge threshold](https://dev.mysql.com/doc/refman/8.4/en/index-page-merge-threshold.html).
