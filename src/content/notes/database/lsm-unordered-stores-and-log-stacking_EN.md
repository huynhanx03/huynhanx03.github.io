---
title: "Deep Dive: Bitcask, WiscKey, and Stacked Logs"
category: "Database"
description: "Compare where Bitcask and WiscKey store keys and values, then trace one write through an LSM, filesystem, and SSD."
updated: 2026-10-27
translationKey: "database/lsm-unordered-stores-and-log-stacking"
---

An LSM turns some random writes into sequential writes, but no one structure is optimal for every read pattern and value size. Bitcask keeps records in an append log and uses an in-memory keydir. WiscKey keeps ordered keys in an LSM but separates values into a value log. Both aim to reduce rewritten data, but move costs into memory, lookups, range scans, or garbage collection.

There is a broader question, too: after a database writes sequentially, do the filesystem and SSD also write sequentially in the same way? Each layer may have its own logs, buffers, and garbage collection. This note follows keys, values, and copies through the layers. It continues from [the introductory LSM note](/en/notes/database/lsm-and-write-optimized-storage/) and [the deep dive on SSTable lookups](/en/notes/database/lsm-lookup-and-reconciliation/).

## Bitcask: the keydir points only to the newest record

In Bitcask, a write appends a record containing the key and value to the end of a logfile. There is no key-sorted memtable like an LSM has. The keydir is an in-memory hash map that keeps a pointer to the newest record for each key:

1. Append the new record to the logfile.
2. Update the keydir so the key points to the new offset.
3. For a point read, look up the keydir and read the record at that offset.

For example, writing **profile:42 → v1** and then **profile:42 → v2** creates two records in the log. The keydir points only to **v2**; **v1** still occupies space but is no longer current. A deletion must also be recorded so restart or compaction does not resurrect an older value.

```mermaid
flowchart LR
  W["put profile:42 = v2"] --> L["Append logfile: profile:42, v2"]
  L --> K["Update in-memory keydir"]
  K --> P["profile:42 → offset of v2"]
  R["get profile:42"] --> K
  K --> O["Read v2 at pointed offset"]
```

The write and point-read paths are simple: a new value is appended, and a lookup finds the newest record directly through the hash map instead of reconciling the same key across several SSTables. In exchange, the keydir must hold all live keys in RAM and has to be rebuilt from the logfiles at startup. Since neither the keydir nor logfiles are sorted by key, efficient range scans are not a strength of this design.

Compaction reads logfiles sequentially, keeps only live records, and writes new segments. When a live record moves to a new offset, the keydir must point to the new location. Replacing old segments with new ones needs a clear recovery protocol so a crash cannot lose both the old copy and the relocated copy. The implementation details vary; do not assume every Bitcask-style store uses the same manifest format.

In the Bitcask model described in *Database Internals*, the logfile itself stores the records, so a separate WAL for the same purpose is unnecessary; this removes one layer of writes and log overhead. This does not promise that every product using the Bitcask name has identical durability settings or recovery implementation.

## WiscKey: keep keys ordered and separate values into a vLog

WiscKey addresses Bitcask’s lack of ordering by separating keys from values. Keys and pointers to values live in an LSM tree; values are appended to a value log, or **vLog**. Since keys are usually smaller than values, compaction can move more keys and pointers instead of copying large payloads.

Suppose a 24-byte key points to a 64 KiB value. When an LSM stores the entire value, compaction may need to read and rewrite that large payload as the record moves through merge levels. With key/value separation, LSM compaction mostly handles the key and offset; the value is stored in the vLog. These sizes are illustrative, not a benchmark. The payload work is reduced in LSM compaction, but it does not disappear from total cost.

```mermaid
flowchart LR
  W["Write key, value"] --> T["LSM tree: sorted key → vLog pointer"]
  W --> V["Append value to vLog"]
  R["Point lookup"] --> T
  T -->|offset| V
  S["Range scan"] -->|ordered keys| T
  T -->|scattered pointers| V
```

A point lookup has two steps: find the key in the LSM, then follow the pointer into the vLog to fetch the value. If the value is not cached, the second step may be a scattered read. A range scan still walks keys in order, but values may be spread across the vLog; key order does not imply value order.

The book describes WiscKey using internal SSD parallelism to prefetch blocks during range scans, reducing the wait for random reads. However, the amount of data transferred can remain high: fetching a record may require reading the whole page that contains it. Prefetching hides latency by issuing reads concurrently; it does not make the value log sequential in key order.

## Garbage collection must ask the key tree which values are still live

Each update appends a new value to the vLog. The pointer in the LSM moves to the new location, while the old value remains in the log. A deletion also leaves physical bytes behind until garbage collection (GC) reclaims them. Without GC, the vLog grows even though the database’s logical state no longer contains all those versions.

GC must connect information from two structures:

1. Choose a vLog region or segment to reclaim.
2. Determine which records in it are still referenced by the key tree.
3. Read the source region sequentially and copy live values to a new region.
4. Update pointers in the key tree to the new locations.
5. Reclaim the old region only when the pointers and recovery state are safe.

Because the vLog is unordered and does not say by itself which record is still referenced, checking liveness may require scanning the key tree. WiscKey uses head/tail pointers to track vLog segments that contain live keys, but that does not remove the need to coordinate GC with the key tree. This is a major difference from an ordinary LSM: compaction can reconcile the selected input SSTables, while vLog GC must cross-check pointers against a separate key index.

The design is more attractive when values are large relative to keys and the workload does not constantly create dead values that need cleanup. With frequent updates/deletes, or point reads that already pay for an extra seek to the value, GC, pointer updates, and value reads can outweigh the savings from compacting only small keys. The right question is not “does WiscKey have lower write amplification?” but “which layer rewrites less, and can the workload tolerate the new reads and GC?”.

## Compare the paths taken by keys and values

| Operation | Bitcask | WiscKey | LSM storing key/value together |
| --- | --- | --- | --- |
| Write a new value | Append key and value to logfile; update keydir pointer | Append value to vLog; write key and pointer to LSM | Write record to memtable/WAL, then flush to SSTable |
| Point lookup | In-memory keydir → offset → logfile | LSM lookup → pointer → vLog | Search sources/SSTables and read the block containing key/value |
| Range scan | No natural key order | Keys are ordered; value fetches may be scattered | Keys/values follow SSTable order; sources must be merged |
| Reclaim old values | Compact logfile and update keydir | GC vLog, check key tree, update pointers | Compact SSTables and retain tombstones until safe |
| Main cost | RAM for every key, keydir rebuild | Extra value read, key-tree liveness check, GC | Rewrite payload during flush/compaction |

This table compares the designs at the storage level. Record format, caching, durability, flush count, and compaction policy vary across implementations. Value size, point/range-read ratio, update/delete rate, and memory available for the index all belong in a representative benchmark.

## Log stacking: one layer’s sequential write can become several copies

A write may pass through a database log/memtable/SSTable, filesystem, block layer, and SSD flash translation layer (FTL). “Append” describes what one layer does; it does not mean the entire path appends exactly once.

| Layer | Unit or history it manages | Work it may repeat |
| --- | --- | --- |
| Database | WAL, memtable, SSTable/value log | Flush, compaction, GC, version rewrite |
| Filesystem | File segments, metadata, journal or writeback depending on filesystem | Metadata/data writes, grouping or journaling changes |
| SSD FTL | Logical pages mapped to physical pages | Move live pages, erase blocks, wear-level |

NAND can program a page that has been erased; it cannot arbitrarily overwrite a page that already contains data. Erasure happens at block granularity, so if a block still has live pages, the FTL must move those pages elsewhere before erasing the block. The FTL manages logical-to-physical addresses, page state, and the distribution of program/erase cycles so one region does not wear out early. This is a separate garbage-collection layer from database compaction.

```mermaid
flowchart LR
  A["Database append/flush"] --> F["Filesystem buffering, metadata, journal/writeback"]
  F --> B["Block requests"]
  B --> T["FTL logical-to-physical mapping"]
  T --> P["Program free NAND page"]
  T --> G["GC: copy live pages, erase a block, reclaim pages"]
  G --> P
```

If multiple layers rewrite or relocate data, total device-written bytes can exceed the application’s logical bytes. A number measured at the database layer therefore does not represent write amplification at the filesystem or NAND layer by itself. State whether you measure application bytes submitted, database bytes written, host writes, or physical NAND programming. Telemetry and metric names depend on the device, so do not treat an arbitrary SMART counter as the true NAND byte count.

## Misalignment and multiple write streams break locality

Log layers do not necessarily use the same segment sizes or expose their reclamation schedules to one another. If an upper-layer segment does not align with lower-layer segment/page boundaries, discarding one region at the top may leave live fragments in several lower-layer regions. The lower layer may still have to retain or relocate those pieces.

A database may also have multiple write streams at once, such as a WAL alongside data flushes. Both streams may append in their own order but interleave at the filesystem or device; physical blocks are not guaranteed to be placed in each stream’s write order. Writes that are not aligned to pages and interleaved streams can increase fragmentation or read-modify-write work.

Putting the WAL on a separate device can sometimes isolate workloads and make each stream easier to measure. It is not a universal fix for write amplification: the book stresses that aligning partitions and writes to hardware units also matters, and can matter more. Measure latency, backlog, and bytes at each layer, and check alignment before changing the device layout.

## LLAMA: let the storage layer understand what it is collecting

A storage layer that does not know the data semantics can only move bytes during GC. It may place deltas near each other but not know that it can apply them and discard some history. Readers then still load the base node and replay deltas, while another layer may perform GC again after consolidating them.

LLAMA is the log-structured, latch-free, **access-method-aware** storage subsystem described beneath the Bw-tree in the book. A logical Bw-tree node consists of a chain of immutable delta nodes, from the newest update back to a base node; an in-memory mapping table points to the newest delta. LLAMA buffers deltas, flushes them sequentially, and garbage-collects old pages. Because the storage layer understands the Bw-tree structure, when GC reads a node’s deltas, it can consolidate them into a new base node and write that node at a new location. If two operations cancel each other, such as an insert followed by a delete, the consolidated state may need to preserve only the delete.

One GC pass can then reclaim pages, reduce fragmentation, reduce the number of deltas a reader must replay, and lower the total space used by a logical node. This shows that log stacking does not have to mean completely unaware layers: a good API and the right information between layers can remove duplicated work.

The cost is coupling. When an access method and storage layer coordinate, their interface must define ownership of versions, atomic publication, recovery, and reclamation. A lower layer can optimize better when it understands semantics, but changes to those semantics may require a protocol change between the layers.

## Open-Channel SSDs: trade abstraction for control

Open-Channel SSDs are a research direction the book uses to illustrate removing indirection: software can bypass the filesystem and FTL to manage placement, GC, wear-leveling, and scheduling more directly. The book names LOCS, LightNVM, and Software Defined Flash (SDF) as related projects/designs.

Moving some mapping and garbage collection into software can let the system coordinate one log layer instead of stacking several. But software must understand device geometry, page/erase units, parallel channels, failures, and recovery. Removing the simple abstraction returns more operational responsibilities to the application. This is research architecture discussed in the book, not the default behavior of an ordinary SSD.

## Check your understanding

**If Bitcask updates profile:42 three times, does the old value disappear from the file immediately?** No. The keydir points to the newest record; old records keep occupying space until compaction reclaims them.

**What work does WiscKey reduce, and what work does it add?** It reduces large-payload work during LSM compaction, but adds pointer-based value reads, liveness checks between the vLog and key tree, vLog GC, and pointer updates.

**If a database reports sequential writes, is that enough to conclude the SSD also writes sequentially?** No. The filesystem and FTL have their own buffers, segments, mappings, and garbage collection; alignment, multiple streams, and page relocation can change the physical write path.

**Read next:** [The introductory LSM note](/en/notes/database/lsm-and-write-optimized-storage/), [SSTable lookups and version reconciliation](/en/notes/database/lsm-lookup-and-reconciliation/), and then [database file formats, checksums, and page integrity](/en/notes/database/database-file-formats-and-page-integrity/).
