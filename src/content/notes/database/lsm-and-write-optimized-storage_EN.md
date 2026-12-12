---
title: "LSM Trees and Write-Optimized Storage"
category: "Database"
description: "Follow a write from the WAL and memtable into SSTables, then see how compaction trades read, write, and space costs."
updated: 2026-11-05
translationKey: "database/lsm-and-write-optimized-storage"
---

## Why organize data with an LSM?

Start with a database that has only two operations. `db_set(42, "London")` appends a key–value pair to a file; calling `db_set(42, "San Francisco")` again adds another record instead of changing the old one in place. `db_get(42)` reads the file and returns the latest occurrence. This makes writes simple, but a read may scan the whole file: with `n` records, its cost grows as `O(n)`.

Here, a **log** means a sequence of records appended to a file; it is not necessarily a human-readable application log, and may be internal or binary. A real database must also handle concurrent writes, reclaim space used by old records, and detect a partially written record after a crash. Appending remains useful, but those problems need additional mechanisms.

We can avoid scanning the file by keeping an in-memory hash map from each key to the byte offset of its latest value. This is an **index**: a derived structure that speeds up lookup, but every write must update it and it consumes memory. The map must hold every key, needs to be rebuilt after restart if it is not persisted, does not support an ordered key-range query, and leaves older versions in the file. Keeping the hash map on disk is also hard to scale because lookups cause scattered random I/O.

A B-tree can find the right page and update data in place; under a write-heavy workload, those random updates can be expensive. An LSM changes the write path: it keeps recent changes in an ordered in-memory structure, then writes sorted files in larger batches. This preserves sequential writes while supporting key-ordered lookup; the cost is merging files in the background.

Keep three moments separate: the operation is recorded in the **WAL**, the new value becomes visible in the **memtable**, and the data is stored in an **SSTable**. The memtable lets reads see the latest change; the WAL supports recovery if the machine stops before a flush; an SSTable holds data sorted by key. When a write is acknowledged depends on the durability policy: an engine may wait for the WAL to reach durable storage, or group several writes and sync them together.

```mermaid
flowchart LR
    W["Write or delete a key"] --> L["WAL<br/>recovery log"]
    L --> M["Active memtable<br/>accepting writes"]
    M -->|"threshold reached"| S["Switch to a new memtable"]
    S --> N["New memtable<br/>accepts writes"]
    S --> O["Old memtable<br/>still serves reads"]
    O --> T["Write a sorted SSTable"]
    T --> P["Publish a new table view"]
    P --> R["Read memtables and SSTables"]
    P -->|"compaction threshold reached"| C["Background compaction"]
    C --> P
    T -. "crash before publish: discard incomplete file, recover from retained WAL" .-> X["Recovery"]
    P -->|"after the flush is known to be safe"| D["Discard flushed WAL segment"]
```

The diagram shows why a reader must not use an SSTable while it is still being written. The engine switches to the new table view only after the file is complete; that order protects both reads and recovery.

## The path of a write

A typical LSM implementation has a write-ahead log (WAL) for recovery, one or more in-memory structures called memtables, and immutable sorted files on storage, commonly called SSTables.

When it receives `put(k, v)`, the engine usually writes a record to the WAL first according to its configured durability rule, then updates the memtable. When the memtable fills, it is frozen and flushed as a new SSTable. The file is written sequentially and sorted by key, so many workloads avoid random in-place page updates.

The memtable must preserve order for point lookup and range iteration before flush. It can use a red-black tree, skip list, or trie; the shared requirement is ordered insertion and ordered iteration. A common structure is a **skip list**: nodes have multiple forward pointers at different levels; a tall node skips a larger range, while the lowest level links every item. Randomly chosen heights give expected search/insert near `O(log n)` without rotations. The tradeoff is that small, separately allocated nodes can be less cache-friendly than densely packed B-tree pages.

An LSM can use two large components—a memtable plus one disk tree/file—and merge the corresponding portion during each flush, or retain multiple immutable SSTables and compact them periodically. Two components reduce the number of read sources but require more merge work per flush; many components make flushes simpler but add runs to reads/compaction. Every flush must switch writers to a new memtable, keep the old one readable, and publish the SSTable only after completion.

In the original two-component style, the disk component can be an immutable B-tree with densely filled pages. When flushing a region/subtree from the memtable, the engine finds the corresponding disk-tree region, merges the two sorted streams, and writes a replacement subtree; the old subtree is replaced only after output is complete. This resembles copy-on-write because old pages are not modified in place, while the memtable batches several writes before paying the merge cost. A multi-component design keeps disk tables as separate runs: each flush is cheaper, and compaction merges runs later. The designs differ in when they pay merge cost and how many sources a read must examine.

The two-component design is a useful model for understanding merging. It may have to merge an on-disk region at every flush, so frequent flushes can raise write amplification. Do not assume that every LSM stores one tree on disk; a set of SSTables followed by compaction is another design.

### Switching memtables and publishing SSTables safely

When a memtable reaches its threshold, the engine switches writers to a new memtable. The old one remains read-only and visible so queries can still find records that have not reached an SSTable. A target file that is still being written is not part of the read set. Once the SSTable is complete, the engine publishes a new table view containing that file and no longer needing the flushed memtable for those records.

An immutable segment does not have to live on a local disk. DDIA notes object storage as a suitable destination for segment files and gives SlateDB and Delta Lake as examples. This does not make object storage behave like a disk that can be updated at arbitrary byte offsets: the engine still needs its own protocol for writing objects, publishing metadata, and recovering from failures. See [Database storage on the cloud](/en/notes/database/database-deployment-and-cloud-storage/) for the limits of object storage.

The WAL segment needed to recover those records can be discarded only after the engine knows the flush completed safely. If it removes the log first and the machine fails, records that are not in a complete SSTable are no longer available for replay. If a crash happens while the file is being written, the engine can discard the incomplete output and rebuild from the retained WAL; checksums in the log can help detect incomplete or corrupted records. Manifest updates, view publication, and old-file reclamation vary by implementation, but the new file must be ready before it replaces the old one in the read path.

Deletes are often represented by tombstones instead of immediately removing every old copy. A key may appear in the memtable and several files because newer versions supersede older ones. The engine tracks version order to return the newest value or conclude that the key was deleted.

Secondary indexes share the data lifecycle: an engine may keep an in-memory index for a memtable and an index per SSTable; flush/compaction must create or merge the corresponding index pieces. Keeping indexes alongside immutable tables can align their publication/versioning, but a secondary query may need to search/merge several index views and then follow primary keys to fetch rows. “Adding an index” to an LSM can therefore increase memory, flush work, and compaction work too.

### Trace a skip-list search and update

Search begins on the highest level: move right while the next key is smaller than the target; when the next key is larger, drop to a lower level from the current node. Repeat down to level 0 to find the key or insertion point. Sparse levels skip ranges, while level 0 retains every key in order. The maximum number of levels is chosen for the intended size of the structure; each node's height is chosen randomly at insertion.

For insertion, the algorithm records predecessors at the relevant levels, creates a node at its selected height, and connects the corresponding forward pointers. Deletion redirects each predecessor pointer to the following node; it does not rebalance through tree rotations. For example, if level 0 is `1→3→5→7→10` and a higher level is `1→5→10`, searching for `7` follows `1→5`, sees that `10` is too large, descends at `5`, then reaches `7`. This is how a multilevel linked structure achieves expected logarithmic search.

Concurrency still needs a protocol: when a writer updates several levels, a reader must not treat a node as complete before required links are published. One design uses a `fully_linked` flag set after CAS installs all pointers; deleted nodes also need safe reclamation such as reference counting or hazard pointers so an active reader never touches freed memory. These details vary by implementation; a skip list is not automatically concurrency-safe just because it has multiple levels.

### Secondary indexes attached to SSTables

The book uses **SSTable-Attached Secondary Indexes (SASI)** as an example: each SSTable has its own secondary index, built as a memtable flush creates the table; the active memtable also has an in-memory index. A query on a non-primary field searches the index views for the memtable and SSTables, merges candidates like an LSM lookup, then follows primary keys to fetch rows. Compaction creates a new SSTable and its corresponding index; the old index is replaced with the old table when the new view is published.

The advantage is that an index follows the lifecycle of its immutable table instead of updating one global structure in place for every record. In exchange, query/index construction/flush operate across multiple components; secondary indexes consume RAM, flush time, and compaction bytes, and candidates still need version reconciliation. SASI here is the book's implementation example, not a claim that every current Cassandra release uses the same implementation or semantics.

## Follow one key through the memtable and two SSTables

Assume we are reading the latest state, and `v1 < v2 < v3` is the logical order of three operations on one key. To keep the trace small, use `member:42`: write `basic`, update it to `pro`, then delete it. Each write has a WAL record; after a safe flush, its data is in an SSTable.

| State | Current memtable | Newer SSTable B | Older SSTable A | Latest logical value |
| --- | --- | --- | --- | --- |
| After the first write and flush | — | — | `member:42 = basic (v1)` | `basic` |
| After the update and flush | — | `member:42 = pro (v2)` | `member:42 = basic (v1)` | `pro` |
| After the delete, before flush | `member:42 = TOMBSTONE (v3)` | `member:42 = pro (v2)` | `member:42 = basic (v1)` | No `member:42` key |

The read sees the newer tombstone, so it does not return `pro` or `basic`. If the engine simply removed `member:42` from the memtable without writing a tombstone, a later read could return `pro` from SSTable B. A delete record therefore has to remain long enough to hide older copies.

Now suppose A also contains `member:43 = active`, B contains `member:44 = trial`, and the query scans `[member:42, member:45)`. The iterators merge in key order; they group the versions of `member:42` and omit that group because the newest version is a tombstone. The result is `member:43 = active`, `member:44 = trial`. This example uses a simple version order; a transaction snapshot may see only older versions, while a distributed database may use timestamps and its own conflict-resolution rules.

```mermaid
flowchart LR
    M["Memtable<br/>42 = TOMBSTONE v3"] --> H["Merge by key<br/>choose visible version"]
    B["SSTable B<br/>42 = pro v2<br/>44 = trial"] --> H
    A["SSTable A<br/>42 = basic v1<br/>43 = active"] --> H
    H --> O["42 is hidden<br/>43 = active<br/>44 = trial"]
```

## Reads merge several sources

A lookup may check the memtable, immutable memtables waiting to be flushed, and then SSTables from newest to oldest. The engine uses metadata such as key bounds, sparse indexes, caches, and Bloom filters to skip files that cannot contain the key. A Bloom filter can say “definitely absent” or “possibly present”; it does not produce false negatives but can produce false positives.

An SSTable commonly stores sorted records in blocks, with an index pointing to blocks or record offsets. A sparse index keeps some key markers instead of every key in RAM; the engine reads the matching block to confirm a result. Blocks may be compressed to reduce storage and read bandwidth, at the cost of CPU time to decompress them. A Bloom filter helps with point membership—could this key be in this file?—but cannot rule out a file for a range query, because a range may contain many keys.

For a range scan, each sorted source has an iterator. The engine keeps the next key from each iterator in a min-heap, emits the smallest key, advances that iterator, and inserts its next key into the heap. If the same key appears in several sources, the engine groups those versions and applies version and tombstone rules before returning a row. As in the trace above, `member:42` is omitted while other keys in the range remain. This merge uses memory close to the number of sources instead of loading whole SSTables into RAM, but more sources mean more lookups and reconciliation work.

## Compaction reduces history

**Compaction** merges SSTables, selects live versions, removes tombstones when safe, and creates new files. This background work limits the number of files a read must inspect, but consumes CPU, I/O, and temporary space. While it runs, it can compete with application queries and writes for resources.

Input files must keep serving reads until the output is complete and the new table view is published. Compaction therefore needs room for the old inputs and temporary output at the same time; deleting inputs too early can lose data or strand readers that still use them. A tombstone can be dropped only when the engine knows no older copy remains outside the files being merged, no snapshot needs that version, and the engine's retention conditions are satisfied. In a distributed system, waiting for replicas to observe a delete can also affect when its tombstone is reclaimed.

A delete makes the key disappear from the logical result once a transaction sees the tombstone, but that does not mean the old bytes are immediately erased. They may remain in an older SSTable until compaction is allowed to discard the version. Conversely, because SSTables are immutable, a snapshot can record the files in a table view after the memtable state has been flushed; those files must be kept until the snapshot no longer needs them.

Two common strategies make different tradeoffs:

- **Size-tiered compaction** keeps files or runs of similar size and merges them into larger runs. It often rewrites less data per round, but may retain more versions and consume more space.
- **Leveled compaction** commonly allows key-range overlap among L0 files; files in later levels usually have non-overlapping ranges. When a level exceeds its limit, the engine merges selected files with overlapping ranges in the next level, then splits the output into new files. This usually limits how many files a read must check, but a key may be rewritten through several levels.

Names and details vary by engine. Some systems use hybrids or choose files by time window for data with expiration. Size-tiered compaction can suffer table starvation if merges produce small outputs, so older files are compacted together less often and tombstones may remain longer; leveled compaction usually reduces read work while spending more writes. No policy wins for every dataset.

If writes remain faster than flush and compaction, pending files and compaction debt accumulate. Eventually a new memtable may have nowhere to flush; some engines apply backpressure or a write stall to avoid exhausting disk space. A benchmark on a newly created database often understates steady-state cost: compaction has not accumulated yet and is not competing with foreground writes for storage bandwidth.

## Reads, writes, and space are traded against one another

LSM trees often reduce random writes on the foreground path, but WAL, flush, and compaction still write bytes to storage. In DDIA's definition, **write amplification** is total storage bytes written divided by the bytes that the same workload would write to an append-only log without an index. Some operational metrics use application logical bytes as the denominator or count I/O operations instead, so state the denominator. **Read amplification** can be measured as files or blocks touched, or bytes read for the result returned. **Space amplification** compares physical bytes with current live data. Use the same definition and workload when comparing systems.

Combining records into sequential writes generally uses storage bandwidth better than updating scattered pages, especially on HDDs. SSDs have no mechanical seek, so the gap is usually smaller, but NAND still erases blocks and the FTL may relocate live pages to reclaim space. The write pattern and the device's garbage collection therefore still affect real costs.

These dimensions are related. More compaction can reduce the number of files a read must check but increase background writes. Delaying compaction can reduce immediate write pressure while increasing files, tombstones, reads, and space. The RUM conjecture reminds us that read, update/write, and memory efficiency involve tradeoffs; it is a reasoning framework, not a configuration formula.

A larger Bloom filter may avoid reading irrelevant files but consume RAM. A block cache can improve hit rates, but too little cache or a constantly changing workload reduces its benefit. Choose settings using a real workload: get/put/delete ratios, value sizes, key distribution, read-after-write behavior, latency targets, and storage speed.

## Related storage families

Bitcask has no separate memtable: it appends records directly to logfiles and keeps an in-memory keydir pointing to the latest location of each key. Because keydir holds every key, it must be rebuilt from the log at startup; this favors point lookups over range scans and avoids maintaining a second WAL separate from the data log. Log compaction still has to remove old records and update keydir locations.

WiscKey keeps sorted keys in the LSM but puts large values in a value log. Since keys are usually smaller than values, compaction can move fewer bytes. A range scan visits keys in order, but fetching values can become random I/O; reclaiming old values requires identifying which keys are still live and updating pointers after values move.

Lower layers also log and aggregate data: the database, filesystem, and SSD flash translation layer (FTL) may each buffer, rewrite, or relocate blocks. NAND SSDs typically erase a block containing multiple pages; before erasing a block with live pages, the FTL must move those pages elsewhere. Misaligned write streams or layers that do not coordinate reclamation can add fragmentation, garbage collection, and write amplification. “Append-only” at the database layer does not mean the entire storage stack avoids rewriting data; the benefit also depends on the filesystem, FTL, alignment, and device.

## When is an LSM worth considering?

An LSM can suit some workloads with many writes, key-based access, and tolerance for background compaction. A B-tree may fit better when stable lookup and range access over organized data matter, or when reads need fewer merge levels. The answer depends on the implementation, device, and measured workload.

When monitoring an LSM, inspect write stalls, file counts per level, pending compaction bytes, p95/p99 latency, cache hit rates, Bloom filter effectiveness, tombstone volume, and storage write throughput. A system that reports fast writes while compaction falls behind may only be postponing its cost.

## Check your understanding

**Why can an LSM write many bytes to disk even though its foreground path mostly appends?** Compaction merges and rewrites live keys and values across several files.

**Does a Bloom filter answer of “possibly present” mean a key definitely exists?** No. The file must be checked to confirm; only “definitely absent” safely skips it.

**Can a tombstone always be removed immediately?** No. An older copy in another file could make the key reappear if the tombstone is dropped before compaction safely covers the relevant ranges.

**What changes first when compaction stays behind the write rate?** Pending files and compaction debt accumulate; reads check more sources, temporary free space shrinks, and the engine may eventually stall or throttle writes. Adding workers helps only when CPU or compaction concurrency is the bottleneck; it does not create storage bandwidth.

Read next: [SSTable lookup and version reconciliation](/en/notes/database/lsm-lookup-and-reconciliation/) covers blocks, filters, and multiway merge; [compaction and write amplification](/en/notes/database/lsm-compaction-and-amplification/) follows the levels and I/O budget.

Reading: *Designing Data-Intensive Applications*, 2nd edition, chapter 4, PDF pp. 140–148 and 153–156; *Database Internals*, chapter 7, PDF pp. 220–270, covering append-only logs, indexes, LSM trees, SSTables, Bloom filters, skiplists, compaction, Bitcask, WiscKey, and interactions among logging layers.
