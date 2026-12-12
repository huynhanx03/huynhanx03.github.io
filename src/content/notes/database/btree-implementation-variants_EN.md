---
title: "On-disk B-trees: splits, sibling links, and update variants"
category: "Database"
description: "Follow splits, merges, and how B-tree variants move costs across reads, writes, memory, and page reclamation."
updated: 2026-11-05
translationKey: "database/btree-implementation-variants"
---

A B-tree keeps keys ordered across finite-sized pages. When an insert fills a page, the tree must create another page without making any key unreachable. The work does not end at splitting the page: while the parent has not yet learned about the new page, readers must still find the right key; after deletes, sparse pages may need balancing; and an old page cannot be reclaimed while a reader still needs it.

We will follow one small example throughout the note. Leaf page P contains **[10, 20, 30]**, its next page R contains **[40, 50]**, and we insert key **25**. The example uses a leaf-oriented tree such as a B+ tree, where separators in internal pages route to leaves. Some B-tree presentations store records in internal pages too, so their exact shape differs, but the range-partitioning idea remains.

On disk, a parent commonly stores a **page number** or page ID rather than a RAM address. If fixed-size pages are laid out in one file, the database can locate a page with `byte_offset = page_number × page_size`. This converts a page number to a file position; an engine may need another mapping layer when pages live in different tablespaces, segments, or files.

## Which key range does a page serve?

An internal page uses separator keys to divide ranges among child pages. In this example, separator **40** means keys below 40 go to P, while keys from 40 onward go to R. The exact boundary convention depends on how separators are stored and how duplicate keys are handled; an implementation may add a tie-breaker such as a row ID to make the ordering unambiguous.

An internal page with N separators usually needs N+1 child pointers. Separators define boundaries; pointers refer to the range before, between, and after those boundaries. Some formats store the final child pointer in the page header because it has no separator after it. This is how the parent represents its rightmost child, not the same thing as a child's high key.

A page is an I/O unit and is commonly searched with binary search over its separators or slots. Larger pages increase fanout, which can reduce tree height and the number of pages a lookup visits; however, a page may require reading or decoding more bytes, and long keys or payloads reduce how many entries fit. A split therefore usually needs to account for byte size and cell layout, not simply divide the number of keys in half.

## A split must keep readers on the right path

When P fills, sort its keys after the insert and distribute them across two pages. Here P contains **[10, 20, 25, 30]**; one possible split leaves **[10, 20]** on the left and moves **[25, 30]** to a new page Q. The parent needs boundary separator **25** so new lookups can route directly to the right page. Depending on the tree and split policy, the separator may copy the first key on the right page or be an equivalent boundary value.

A split can propagate through several levels:

1. Find the leaf and confirm that it cannot fit the new entry.
2. Allocate Q and distribute cells, slots, and key ranges between P and Q.
3. Update sibling links and high keys if the format uses them; ensure the new page can be read before publishing a pointer to it.
4. Insert a separator and child pointer into the parent.
5. If the parent also overflows, split it in turn. If the root splits, create a new root and increase the tree height by one.

A split is a structural change, so the engine must coordinate concurrent readers and writers and remain recoverable after a crash. WAL, page latches, versioning, or another publication protocol may protect the operation; there is no single write order that fits every engine. The required invariant is that no key range disappears from the tree observed by a reader and that recovery can explain the state if a new page or parent pointer was only partly written.

### Readers during a half-split

A B-link tree adds high keys and sibling links so that the parent can be updated later. A high key is the upper bound of the range currently served by a page. If a reader follows the old parent to P but its search key is greater than P's high key, it moves to the right sibling instead of stopping at the old page. During that transition, Q is reachable through the sibling link even though the parent does not yet point to Q directly.

In the diagram, separator 40 is still in the parent during the intermediate state. A reader searching for 25 therefore enters P, sees that 25 is greater than its high key 20, and follows the link to Q. Once the parent contains separator 25, readers starting afterward can descend directly to Q. Sibling links remain useful for range scans and moving between pages.

```mermaid
flowchart LR
  subgraph before["1. Before the split"]
    direction TB
    P1["Parent: separator 40"] -->|"key below 40"| L1["P: 10, 20, 30 · high key 30"]
    P1 -->|"key from 40 onward"| R1["R: 40, 50"]
    L1 -. "sibling" .-> R1
  end
  subgraph half["2. Half-split · parent is still old"]
    direction TB
    P2["Old parent: separator 40"] -->|"key below 40"| L2["P: 10, 20 · high key 20"]
    P2 -->|"key from 40 onward"| R2["R: 40, 50"]
    L2 -. "25 exceeds high key · move right" .-> Q2["Q: 25, 30 · high key 30"]
    Q2 -. "sibling" .-> R2
  end
  subgraph after["3. Parent is updated"]
    direction TB
    P3["Parent: separators 25, 40"] -->|"key below 25"| L3["P: 10, 20"]
    P3 -->|"25 to below 40"| Q3["Q: 25, 30"]
    P3 -->|"key from 40 onward"| R3["R: 40, 50"]
    L3 -. "sibling" .-> Q3
    Q3 -. "sibling" .-> R3
  end
```

A high key and a rightmost child pointer have different roles. The rightmost pointer is how the parent represents its final child among its N+1 ranges. A high key bounds the range served by a page; a sibling link lets a reader continue after reaching an old page. A B-link tree combines a high key with a sibling link to tolerate a delayed parent update. Not every engine uses B-link trees, and bidirectional sibling links can make splits and merges perform extra writes to repair both forward and backward links.

## Merges and rebalancing after deletes

Deleting a key can leave a page nearly empty. If too many pages stay sparse, the tree uses space poorly and a range scan may visit more pages. An engine can move entries from a fuller sibling to keep both pages sufficiently occupied; if two pages fit in one, it can merge them and remove the corresponding separator/pointer from the parent. If the parent then becomes too sparse, balancing may propagate upward.

Rebalancing can improve occupancy and sometimes keep the tree shorter, but it adds pages to lock, write, and update with new separators. A B*-tree delays splits by redistributing entries between neighboring siblings. Once both are full, it can divide the contents of two pages into three, each roughly two-thirds full. The tradeoff is that a split must coordinate more siblings and separators. Do not treat that occupancy ratio as a guarantee for every implementation: variable-sized payloads and a specific split policy affect the result.

An engine may also use lazy deletion or ghost records. A logical delete then does not immediately merge pages; cleanup waits until no reader needs the old version. This moves work away from the current transaction, but the page or index can remain larger until maintenance runs.

## Metadata, slots, and overflow determine how pages are read

A page header commonly contains its type, tree level, slot count, free-space boundaries, status flags, and some navigation metadata. Binary search does not have to compare cells stored consecutively in physical order. In a slotted page, cells may remain in insertion order while a slot-offset array is sorted by key. The search checks a middle slot, follows its offset to read the key, compares it, and narrows the remaining range. This avoids moving every payload when inserting in the middle, but the slot array and cell offsets still need updating.

With long keys or payloads, a page may run out of bytes before it reaches its entry-count limit. A format may keep the material needed for routing on the main page and place the remaining payload in overflow pages. This keeps navigation nodes compact, but reading a large record takes extra steps; overflow pages also need to be found and reclaimed when a record is replaced or deleted. Overflow pages are a format-specific choice, not a guarantee of every B-tree.

Deleting a cell does not necessarily combine its bytes into one contiguous free region. Gaps may remain between cells, so the total free bytes can be sufficient while no single gap can fit the next cell. Page compaction rewrites live cells, updates slots and offsets, and consolidates free space. Once a page is entirely empty, the engine may put its page ID on a freelist for reuse. The freelist must be protected by the recovery protocol: allocating one page to two objects corrupts data, while reusing a page that an old reader still references is also unsafe.

Transaction or MVCC visibility can delay reclamation. The engine can reclaim an old cell or page safely only when no reader still needs it. Vacuum, compaction, and index rebuild therefore reclaim space while also creating I/O, WAL, and contention; they can raise tail latency when they overlap with heavy workloads. When observing a B-tree, track page splits, page density, garbage/dead records, index size, page reuse, and maintenance latency together.

## Fast paths for increasing keys and bulk loading

With monotonically increasing keys, inserts tend to reach the rightmost leaf. If a new key is greater than the current keys and the rightmost page has room, an engine can use a cached rightmost leaf instead of rereading the path from the root. PostgreSQL calls the relevant case a fast path. It helps append workloads; it does not make old-key inserts or random updates cheaper.

When the rightmost page is full but the new key is still the largest, SQLite quickbalance can allocate a new rightmost page instead of splitting the old page into two halves. The new page starts sparse, but later appends may fill it. If the workload mixes many randomly ordered keys, the benefit of this append-specific path declines.

When input is already sorted, bulk loading can write leaves page by page and build parent levels from the bottom up. The child pointers are available before the higher level is written, so the loader avoids ordinary per-record split/merge work. It can also keep less tree state in memory than keeping the entire tree. Pages in an immutable tree can be filled more densely because they do not need as much free space for in-place updates; a mutable tree often leaves room to reduce future splits.

## Fragmentation and page compression

Fragmentation can happen inside a page after inserts, updates, or deletes, and across a file as pages move or become empty. Defragmentation rearranges useful cells to create contiguous free space; vacuum or compaction may merge pages or return empty pages to a reusable pool. These operations must update affected locators or rely on page-ID indirection; an old physical pointer cannot automatically refer to content that has moved.

Compressing each page allows that page to be read and decompressed independently. Compressing a larger region or whole file may require decompressing data beyond the page being searched. Device block size also affects I/O: a compressed page smaller than one block may still cause the whole block to be read, while a page spanning blocks may need multiple transfers. Compression increases useful data per cache or storage byte, but costs CPU, compressed/decompressed buffers, and update work. Measure it with real data and access patterns.

## Short separators and nearby leaf pages

A separator in an internal page needs only enough information to divide two key ranges correctly. When the key ordering allows it, an engine can store a short prefix instead of repeating the full key. More compact separators let a page hold more child pointers, increasing fanout and potentially reducing tree height. Abbreviation must preserve the comparison order and the boundary between ranges, including the effects of collation and duplicate keys; it is an engine and format decision, not arbitrary string truncation.

Some implementations also try to place leaf pages next to one another on disk in key order, so a range scan makes fewer jumps between locations. As the tree grows, splits, merges, and updates make that physical order difficult to maintain. Sibling links let a reader move across leaves in key order without returning to parent pages, but they do **not** mean that logically adjacent pages are physically adjacent on disk. A sibling link provides the traversal path; any reduction in seeks depends on layout and maintenance.

## Three questions for describing a storage structure

A B-tree variant differs in more than its name or balancing algorithm. *Database Internals* suggests comparing storage structures along three independent dimensions:

| Dimension | Question to ask | What it tends to change |
| --- | --- | --- |
| Buffering | Where are updates collected in memory before they are written to a lower layer? | Combines small writes, but reads must consider buffers and flush/merge work remains |
| Mutability | Does an update modify a page in place or write a new page/version? | Changes reader/writer coordination, how long old pages stay live, and reclamation |
| Ordering | Are records stored in key order across pages/files? | Affects range scans and whether the write path must preserve or restore order |

These are not mutually exclusive categories. A tree can buffer updates and still modify pages in place; an immutable structure can still preserve key order. COW is an example of creating immutable pages while copying a path that preserves B-tree order. Buffering can combine updates to one page, but deferred writes still need reconciliation; immutable runs may need multi-level merging. Ordering enables range scans but requires the write path to preserve or restore order. Use the three questions to find where the cost is paid rather than deciding that a variant is “faster” from its name.

## COW: copy a path, then publish a new root

Copy-on-write does not modify pages that existing readers are using. When a key changes, the writer creates a new leaf and then new copies of each ancestor on the path to the root; unchanged branches can be reused. Old readers continue from the old root, while new readers see the new root after it is published. In exchange, one update may write several pages along the tree height, and both versions temporarily consume space.

The root switch must also be safe across a crash. The new root cannot point to pages that have not been made durable; the root must be published atomically or through a recovery protocol that can choose the old or new root after restart. COW alone does not make every write durable or guarantee that every filesystem supports an atomic root update. Pages used only by the old version can be reclaimed once its readers have finished.

> In the *Database Internals* description of LMDB, data is accessed directly through a memory map and the writer copies branch pages along the root-to-leaf path while old readers keep using the old version. The design described in the book does not use a page cache, WAL, checkpoint, or compaction in the usual way. Since LMDB does not rely on sibling pointers for scans, a range scan may have to ascend to a parent to find the next leaf. These are properties of the specific design, not assumptions to apply to every COW tree.

## Buffered trees and FD-trees: combine updates

A node in memory can be edited directly in page bytes, materialized as an object/native struct and serialized on flush, or accessed through a wrapper that operates on a backing buffer. An intermediate object can make logic easier to organize but increases RAM use because both bytes and objects coexist. A direct buffer avoids a copy but requires careful layout, lifetime, and concurrent-access management. File images, cached pages, and in-memory representations can have separate lifecycles; that separation enables buffering updates and reconciling them later.

### Lazy B-trees and LA-trees

A lazy B-tree keeps updates in a buffer instead of rewriting a page after every change. In the WiredTiger model described by the book, a read combines a base page with its update buffer to see recent state; when the page is flushed, reconciliation merges the updates into a new page image and may split it if it becomes too large. Background work can handle some splits and merges, so a foreground request does not necessarily perform all structural work immediately. The costs move to reads, reconciliation, and flushing; the buffer also consumes memory.

An LA-tree attaches buffers to subtrees. Updates enter a buffer near the root; when it fills, a batch moves to the next level and is eventually applied at the leaves. Grouping changes for different nodes reduces random writes and repeated structural updates. In exchange, lookups must account for buffers along the path or combine state across levels, and a flush can create a large background burst. Neither buffering method removes work: each changes where updates are collected and when they are reconciled.

### FD-trees: a mutable head and immutable sorted runs

An FD-tree keeps a small mutable head B-tree along with multiple immutable sorted runs. When the head fills, data moves into a run; merges and cascades create levels whose sizes grow by a chosen factor, preventing the number of runs from growing without bound. This limits random updates across the full tree, but a key may need to be searched in several runs and compaction must read and rewrite runs.

Fractional cascading uses bridges or fences between sorted arrays. A reader binary-searches the top level; a bridge takes the next search near the target instead of restarting over the entire next array. To keep gaps between bridges bounded, some lower-level elements are sampled into the level above with pointers to their counterparts below. Bridges save repeated search work but use space and must be rebuilt during merges.

Deletes in runs usually need tombstones to hide older copies at lower levels. A tombstone cannot be discarded merely because a newer record exists; compaction must have passed every copy the tombstone needs to hide. Once it has reached the lowest level and no older copy can remain hidden beneath it, the tombstone can be removed safely. This is the same kind of liveness problem that log-structured indexes must solve.

## Bw-trees: immutable deltas and a mapping table

A Bw-tree keeps base nodes and delta nodes immutable. Each update creates a new delta; a logical page ID is resolved through an in-memory mapping table to find the latest base/chain. The writer uses compare-and-swap (CAS) to replace a mapping entry. If two writers start from the same old pointer, one CAS wins and the other rereads the state and retries. A reader reconstructs the logical node by applying deltas from newest to base.

The mapping table lets the engine change a node's physical location without immediately rewriting every parent pointer. But a long delta chain makes reads replay many changes, so the engine must consolidate the chain into a new base. After the mapping points to the new base, old pages/deltas may still be in use by an active reader. Epoch-based reclamation waits until no reader from the old epoch remains before reusing that memory/page.

A split remains a multi-step structural modification operation (SMO). The engine first consolidates deltas to learn the current contents, creates a sibling page, publishes a split delta containing the separator and sibling link, and only then adds the child pointer to the parent. During that interval, a reader encountering a half-split follows the sibling link. A merge likewise has to make the right node's contents reachable through the left node before removing the right child pointer from the parent. The Bw-tree uses deltas such as abort markers to prevent competing SMOs from editing the same parent; immutable states and CAS coordinate the process, but they do not package an entire split or merge into one CAS.

The book calls this node-update approach lock-free/latch-free because writers coordinate through CAS instead of holding an exclusive page latch. That does not mean every request necessarily finishes immediately: contention can make CAS fail and require retries; SMOs, consolidation, and garbage collection still exist. “Lock-free” describes a synchronization mechanism, not a system without contention or maintenance.

## Cache-oblivious B-trees: reason across memory levels

Traditional B-trees usually choose page/node size for a particular transfer unit. A cache-oblivious structure aims for good block-transfer costs across memory-hierarchy levels without requiring the algorithm to know the size of each cache line, filesystem block, or disk page in advance. This is a result under a theoretical model; it does not automatically optimize every real access.

The design in the book combines a static tree with a van Emde Boas layout and a dynamic packed array. The van Emde Boas layout recursively places related subtrees in contiguous regions by splitting the tree by height. The packed array leaves gaps according to a density threshold so inserts can fit; when a region becomes too dense or sparse, elements must move and the region must be rebuilt, with its index updated to follow them. This approach targets locality across memory levels, but relocation and updates are complex. The book's observation that few nonacademic implementations were known at publication time is historical and should not be treated as a statement about the current market.

## Where each variant pays

| Design | Write path | Read path | Maintenance and reclamation |
| --- | --- | --- | --- |
| In-place B-tree | Splits/rebalancing may write pages and parents | Search separators; scan leaves/links | Vacuum, compaction, page reuse |
| COW B-tree | Copy path and publish root | Reader chooses a root version; scan may ascend to a parent | Retain old pages until readers finish |
| Lazy/LA-tree | Buffer updates, then batch flush/reconcile | Combine base with node/subtree buffers | Flush, reconcile, split/merge |
| FD-tree | Write a small head, then cascade/merge runs | Search head and multiple runs; bridges reduce repeated search | Merge runs and safely remove tombstones |
| Bw-tree | Write deltas, CAS mapping, retry under contention | Replay delta chains | Consolidate, perform SMOs, epoch-based reclamation |
| Cache-oblivious | May move elements or rebuild regions | Use locality across block/cache levels | Maintain density and update the index |

No variant eliminates all costs. A design may reduce random writes but increase reads or compaction; immutable pages let readers use a stable version but require old-page reclamation; key order helps scans but requires the write path to preserve that order. Consider read/write balance, range scans, tail latency, RAM, concurrency, crash recovery, and space limits. Measure the real workload instead of inferring speed from the structure's name.

## Check your understanding

**How can a reader find 25 before the parent has its new separator?** It follows the old parent to P, compares 25 with high key 20, and follows the sibling link to Q. After the parent has separator 25, new lookups can descend directly to Q.

**Is a high key the same as a rightmost child pointer?** No. A rightmost pointer lets a parent refer to its final child range; a high key bounds the range served by the current page. A B-link tree combines a high key and sibling link to cross the delayed-parent-update state.

**Does a COW update write only one page?** Usually not. It creates new pages along the path from the leaf to the root and publishes a new root; those pages must be durable and root publication recoverable before the old version is reclaimed.

**Do FD-trees or Bw-trees eliminate merging?** No. FD-trees merge sorted runs; Bw-trees consolidate delta chains. They move some work away from each update and into reads or maintenance.

*Database Internals*, chapters 2, 4, 5, and 6, covers buffering/immutability/ordering, page formats, splits/merges, B-link trees, and COW, lazy B-tree, FD-tree, Bw-tree, and cache-oblivious variants. *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, PDF pp. 149–152, covers abbreviated separators, fanout, leaf links, and the difficulty of keeping leaves physically adjacent on disk. See also [B-tree indexes and maintenance](../btree-indexes-and-maintenance/).
