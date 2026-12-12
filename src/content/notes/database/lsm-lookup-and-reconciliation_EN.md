---
title: "Deep Dive: SSTable Lookups and Version Reconciliation"
category: "Database"
description: "Trace a read through memtables, Bloom filters, indexes, and SSTables, then reconcile versions using snapshots and tombstones."
updated: 2026-10-27
translationKey: "database/lsm-lookup-and-reconciliation"
---

A key in an LSM does not necessarily have just one record. For example, **cart:42** may still have an old value in one SSTable, a newer value in another, and a tombstone in the memtable. A read therefore asks more than “which file contains this record?” It also asks “which version is visible in this read view?”.

This note separates two jobs that are often blurred together: **merge iteration** orders records from several sources; **reconciliation** decides which version matters to the read. Names and internal details vary across engines, but each must handle older versions, deletions, and recoverable state. The introductory note on [LSM and write-optimized storage](/en/notes/database/lsm-and-write-optimized-storage/) introduced the write path; this one follows the read path in more detail.

## A read must find the right version in the right read view

Follow one shopping cart through three writes:

| Source | Key | Version |
| --- | --- | --- |
| Older SSTable | **cart:42** | **basic**, sequence 4 |
| Newer SSTable | **cart:42** | **pro**, sequence 9 |
| Current memtable | **cart:42** | tombstone, sequence 12 |

If the application reads from a snapshot at sequence 6, it cannot yet see the changes at sequences 9 and 12; the visible value is **basic**. A snapshot at 10 sees **pro**, because the sequence-12 tombstone is still in that snapshot’s future. The newest read view, at sequence 12 or later, sees the tombstone and returns “not found.”

This is a useful model for an engine with increasing sequence numbers. It is not a universal contract for every database: an engine may use timestamps, transaction state, or more involved visibility rules. For example, RocksDB documents snapshots in terms of sequence numbers, while noting that some transaction modes require additional visibility checks. The key lesson is not to use the newest version in absolute terms when the read view requests an earlier state.

## Find a point key with cheap checks before reading a block

A point lookup can avoid reading many files by ruling out places that definitely cannot contain the key:

1. **Choose a read view.** Identify the memtables and SSTables visible to this read, based on its snapshot or transaction context.
2. **Check memtables.** Search the active memtable and memtables being flushed. A newer source may contain an update or tombstone.
3. **Skip SSTables outside the key range.** Metadata can rule out a file when the key is outside its range. This is only a filter: overlapping ranges do not prove the key is present.
4. **Consult a filter, if a suitable one exists.** A Bloom filter can say “definitely not in the filtered set” or “possibly present.”
5. **Use an index to find a candidate block.** A fence key or index block narrows down where to read.
6. **Read and search the data block.** It may already be in cache. Otherwise, the engine reads it, checks integrity according to its mechanism, decompresses if needed, and searches using its comparator.
7. **Compare enough versions to answer.** Combine the candidate with newer or older sources as required by the snapshot; return a value only after versions and tombstones have been handled correctly.

```mermaid
flowchart LR
  R["Read view / snapshot"] --> M["Memtables"]
  R --> T["SSTable candidates"]
  T --> G["Key-range metadata"]
  G --> F["Bloom filter: definitely absent / maybe"]
  F --> I["Index block"]
  I --> D["Data block"]
  M --> V["Reconcile visible versions"]
  D --> V
  V --> O["Value or not found"]
```

The real order depends on level layout and cache state. For example, an engine may check overlapping L0 files first and then follow its level rules for the remaining files. A negative filter result can skip only the set of keys that the filter represents; a filter does not decide which version wins, replace an index, or scan an arbitrary key range. A range scan needs ordered iterators.

## Bloom filters trade false positives for speed

A Bloom filter is a bit array associated with a set of keys. When a key is added, several hash functions determine which bits to set. When checking a key:

- If **at least one bit is unset**, the key is definitely not in the set added to the filter.
- If **all bits are set**, the key may be in the set. Different keys may have set the same positions.

For example, with a 16-bit array and three hash positions per key, **key1** sets {3, 5, 10} and **key2** sets {5, 8, 14}. A key that was never added, **key3**, hashes to {3, 10, 14}; the filter says “possibly present.” This is a **false positive**: the engine does extra work reading a block or file, then discovers the key is absent. If **key4** hashes to {5, 9, 15}, bits 9 and 15 are still zero, so the engine can skip that source.

For a Bloom filter correctly built from the same key set and queried using the same key policy, false positives are acceptable but false negatives are not: a negative result must allow the engine to skip the source without losing a result. A filter does not protect against a corrupt file, a format mismatch, or an implementation bug; those need their own integrity checks and recovery behavior.

### False-positive rate costs memory

Increasing the number of bits per key usually lowers the false-positive rate but uses more memory. *Designing Data-Intensive Applications* (DDIA) gives a rough rule of about 10 bits per key for a false-positive rate near 1%; adding another 5 bits per key can lower the rate by about a factor of ten. This is a starting point for understanding the trade-off, not an optimal setting for every engine or workload.

Estimate the scale: 10 million keys times 10 bits is 100 million bits, or about **12.5 MB** for the raw bit array alone, before block rounding, metadata, and management structures. The cost is usually based on what the SSTables contain, not only on the number of logically live keys: old versions and tombstones may remain in files until compaction. The filters can add up to a significant part of the cache.

Whether that cost is worthwhile depends on how often reads miss, how many SSTables are candidates, and how expensive a prevented read would be. Bloom filters help most with point lookups; queries that read many known keys or scan a range may benefit less. Also distinguish filters pinned in memory from filters cached by block. RocksDB supports whole-file filters, partitioned filters, and different index/filter caching choices; the layout affects the maximum memory one read may need to load.

## Inside an SSTable, an index leads to a block

An SSTable is an immutable file written in comparator order. At a conceptual level, it has **data blocks**, an **index**, and may also have **filters or metadata**. A sparse index does not need a pointer for every record: it can store fence keys that identify the block whose key range contains the target. The engine then searches within that block. Some formats use a different index structure or divide indexes and filters into partitions.

```mermaid
flowchart TB
  Q["Look up key k"] --> X["Index: which block covers k?"]
  Q --> Y["Filter: might this file/partition contain k?"]
  Y -->|maybe| X
  X --> B1["Data block 1"]
  X --> B2["Data block 2"]
  B1 --> C["Read from block cache or storage"]
  B2 --> C
```

The diagram shows reference relationships; it does not claim every format has the same byte order. One concrete RocksDB BlockBasedTable format places data blocks alongside metadata blocks, and its footer contains handles for finding the index and metaindex; the metaindex points to filters/properties when present. RocksDB documentation also distinguishes whole-file filters, partitioned filters, and an older block-based filter layout. So “every SSTable has one Bloom filter at byte position X” is not a general rule.

Block size is a trade-off. Small blocks reduce the amount of unnecessary data a point lookup reads, but increase the number of blocks, metadata, and I/O operations. Large blocks suit sequential reads better, but a point lookup may pull many extra bytes into cache. Compression reduces stored bytes and read bandwidth at the cost of CPU for decompression. Prefix compression or other format encoding can reduce size further; how to find and decode records depends on the specific layout.

## Multiway merge orders records; reconciliation chooses a value

Each memtable or SSTable has its own iterator. To produce an ordered stream from **k** iterators, merge iteration keeps the first item from each source in a min-heap:

1. Put the first item from each nonempty iterator into the heap.
2. Remove the smallest item according to the comparator.
3. Advance the iterator that supplied it and put its next item into the heap.
4. When multiple versions of one user key appear, group them so reconciliation can decide which one belongs to the read view.

If **n** records are consumed from **k** sources, the heap uses about **O(k)** memory and choosing an item usually costs **O(log k)**; the whole merge costs about **O(n log k)**. This avoids loading every file into memory and sorting it again.

Merge iteration only creates order. It cannot conclude that the first record in byte order is the final answer. Reconciliation needs record metadata—such as a timestamp or sequence number—to decide which version is newer and visible. A version shadowed by a newer visible version is not returned to the client; a tombstone hides an older value even though the tombstone itself is not a value to return.

Return to **cart:42**:

| Read view | Ignore | Newest visible version | Result |
| --- | --- | --- | --- |
| Snapshot 6 | **pro@9**, tombstone **@12** because they are after the snapshot | **basic@4** | **basic** |
| Snapshot 10 | tombstone **@12** because it is after the snapshot | **pro@9** | **pro** |
| Snapshot 12 | None | tombstone **@12** | Not found |

The **@** notation in this table represents a sequence number in the example. In RocksDB, updates are tagged with sequence numbers and an ordinary snapshot allows reads through its snapshot sequence; the official documentation notes that some transaction modes have more complex visibility rules. Treat this table as a mental model, not as a universal description of another engine’s internals.

A range scan applies the same logic to each user key in the merged stream: group the key’s versions, choose what the snapshot can see, skip the key if the result is a tombstone, then advance to the next key. A **range tombstone** hides an interval of keys; inclusive/exclusive boundaries and interactions with file boundaries must be handled correctly. If a tombstone is removed before older values beneath it can no longer appear, deleted data may be resurrected.

## Flush and compaction must change the read view safely

When a memtable needs a flush, writers switch to a new memtable while the old one remains readable as its SSTable is written. An incomplete output file must not be treated as a valid read table. Once the contents are ready, the engine publishes a new read view in which the SSTable replaces the flushed memtable. The WAL can be reclaimed only in an order that guarantees recovery still has the data after a crash—either from the published SSTable or from the retained WAL. The precise sync point and manifest format depend on the engine.

```mermaid
flowchart LR
  W["Write"] --> L["WAL"]
  W --> M["Active memtable"]
  M -->|switch| I["Immutable memtable: still readable"]
  M --> N["New active memtable"]
  I --> S["Write complete SSTable"]
  S --> P["Publish new table/read view"]
  P --> R["Retire flushed memtable"]
  P --> C["Reclaim WAL only when recovery state is safe"]
```

A safe flush preserves three facts: new writes go to the right memtable; readers do not lose data during the transition; and the WAL is not discarded before the corresponding data can be recovered. Database Internals describes switching the memtable, keeping both sides readable, replacing them in the table view, and trimming the WAL after a flush. DDIA explains that an unfinished SSTable can be discarded after a crash while the WAL remains the recovery source. RocksDB uses a MANIFEST/Version Edit mechanism to record file state and recover a consistent version; that is one implementation, not a requirement that every engine use a file with that exact name.

Compaction also writes new output files and then switches the table view. Readers already using the old view must remain able to read its input files; new readers switch to the output after the new view is published. Retire old files only after no reader needs them. Concurrent compactions also must not replace the same input in a way that loses or duplicates state.

A tombstone can leave history only when the engine knows there are no older values left that it must hide and no snapshot still needs an earlier version. In a distributed database, the retention period may also depend on replicas that have not caught up and on repair procedures. Exact conditions belong to the engine’s compaction/replication policy; the note on [compaction and write amplification](/en/notes/database/lsm-compaction-and-amplification/) explores history reduction and I/O budgets in more detail.

## Check your understanding

**Does “possibly present” from a Bloom filter let you return a record?** No. It only tells you whether the file might be skipped or needs deeper checking through its index and data block.

**Why can snapshot 6 still see basic@4 when a newer SSTable has pro@9?** Because pro@9 is after the snapshot. The read must find the newest version the snapshot is allowed to see, not the newest version in absolute terms.

**Can the WAL be removed when a memtable begins flushing?** No. The flush has not yet produced a complete SSTable and a safe recovery state. Reclaim the WAL only after the engine guarantees that enough state has been saved to recover the data.

**Read next:** [The introductory LSM note](/en/notes/database/lsm-and-write-optimized-storage/), followed by [compaction and write amplification](/en/notes/database/lsm-compaction-and-amplification/). For a concrete implementation, see the official RocksDB documentation for [Bloom filters](https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter), [BlockBasedTable format](https://github.com/facebook/rocksdb/wiki/Rocksdb-BlockBasedTable-Format), [snapshots](https://github.com/facebook/rocksdb/wiki/Snapshot), and [MANIFEST](https://github.com/facebook/rocksdb/wiki/MANIFEST).
