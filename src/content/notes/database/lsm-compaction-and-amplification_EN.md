---
title: "LSM compaction: bytes, retention, and backpressure"
category: "Database"
description: "Trace keys through compaction, compare leveled with size-tiered policies, measure amplification, and understand when compaction debt slows a system."
updated: 2026-10-27
translationKey: "database/lsm-compaction-and-amplification"
---

An LSM tree does not overwrite each SSTable whenever a key changes. It writes new sorted runs alongside older ones, then periodically merges them to combine history and reclaim obsolete copies. The work has not disappeared: compaction must read its inputs, write its output, keep enough space while both file generations coexist, and avoid dropping a tombstone while an older value it must hide remains below.

This note focuses on compaction. Finding a key through memtables, indexes, and Bloom filters is covered in [LSM lookup and reconciliation](../lsm-lookup-and-reconciliation/). Here we follow files through a merge and ask a practical question: how many bytes did the system read, write, and retain to process the application's data?

## What does compaction do to sorted runs?

Each input SSTable is already sorted by key. Compaction opens an iterator on each input, repeatedly selects the smallest next record, and advances through the runs much like merge sort. When the same key appears more than once, reconciliation chooses the newest version according to the engine's ordering and decides whether the tombstone and older copies can be discarded. The output is also written in key order, often split into one or more files based on target size and key range.

A run being compacted cannot disappear as soon as the job starts. While the output is incomplete, readers continue using the old input files. Once the output is fully written and metadata publishes a new read view, new queries use the output in place of the inputs. A reader holding the old view may still need those inputs; the engine deletes them only after no reader references them. Because output files are immutable, a crash during a write can often be handled by discarding the unfinished file and rebuilding it rather than treating a partial file as a valid SSTable.

~~~mermaid
flowchart LR
  subgraph before["Current read view"]
    direction TB
    A["L0 file A · key range a–m"]
    B["L0 file B · key range h–z"]
    C["L1 file C · key range g–n"]
    D["L1 file D · key range q–t"]
    A -. "overlapping key ranges" .- B
  end
  subgraph job["Compaction job"]
    direction TB
    M["Read sorted inputs<br/>merge + reconcile"]
    O["Write new output<br/>partition by key range"]
    M --> O
  end
  subgraph after["Read view after publication"]
    direction TB
    N1["L1 output · first range"]
    N2["L1 output · next range"]
    N3["L1 output · final range"]
  end
  A --> M
  B --> M
  C --> M
  D --> M
  O --> N1
  O --> N2
  O --> N3
  before -. "inputs keep serving old readers while the job runs" .-> after
~~~

The diagram illustrates range overlap, not a fixed selection of four files or a fixed number of output files. In leveled compaction, an input key range must be checked against destination files whose ranges intersect it. If L0 has file A covering a–m and file B covering h–z, their union covers a–z; therefore the job must account for any L1 file overlapping that union, such as g–n and q–t. Merging only the L0 files while ignoring an overlapping L1 file that contains an older copy can produce an incorrect result or leave an obsolete version behind.

## Leveled and size-tiered: same data, different rewrites

Two common policies differ in how they select inputs, handle overlap, and rewrite data:

| Policy | How files are organized | Where reads usually pay | Writes and temporary space |
| --- | --- | --- | --- |
| Leveled | L0 may overlap; later levels are partitioned into key-range files, usually non-overlapping within a level. Target capacity grows at deeper levels. | Point lookups usually have fewer candidate files at non-overlapping levels; L0 may still require checking several files. | A compaction selects source files and overlapping destination files, so a key may be rewritten as it moves through levels. Output space is needed before inputs can be deleted. |
| Size-tiered | Groups several runs of similar size and merges them into a larger run. Files in a tier may have overlapping key ranges. | A key or range query may need to consider several files that still contain different versions. | Data is often merged in larger batches and may be rewritten fewer times, but more duplicate versions/files can coexist and a compaction can need substantial disk space. |

In a leveled design, flushing a memtable creates L0 files, which may overlap. Once a threshold is reached, the engine selects some L0 files and the files in the next level whose ranges intersect them, then writes merged output ranges. Deeper levels commonly have target capacities that grow geometrically. Newer data sits near the top, while older copies gradually move deeper. Partitioning by range helps exclude files from a point-lookup candidate set, but hot keys may be rewritten through several levels.

Size-tiered compaction groups files by size instead of immediately merging every output into a non-overlapping level. DDIA gives an example in which four 256 MB SSTables merge into one 898 MB file: the output is smaller than 1,024 MB because merging can remove overwritten records, tombstones that are safe to drop, and expired TTL data. Large batch merges can sustain high write throughput, but larger runs are more expensive to merge, need temporary disk space, and may retain more duplicate versions across runs.

Neither policy is “better” by name alone. Leveled compaction usually reduces the number of files a read must check and keeps redundant copies lower, but rewrites data more often. Size-tiered compaction often writes in larger batches and may reduce write amplification, while read/space amplification and peak disk use can rise. Hybrid, time-window, or workload-specific policies choose different points on the same tradeoff.

## Follow one key through three runs

Suppose three sorted runs contain these versions. Sequence numbers illustrate newer versus older records; the actual rule depends on an engine's timestamp/version model.

| Run | Relevant records |
| --- | --- |
| Newer L0 | key A → v3; key D → tombstone t31 |
| Older L1 | key A → v2; key B → v1; key D → v1 |
| Deeper L2 | key A → v1; key D → v0 |

If a job merges only L0 with L1, the output keeps A v3, B v1, and D's tombstone. A v2 and D v1 are hidden by newer versions in these inputs and can be discarded. But L2 still contains D v0. If we drop the tombstone now, a later lookup may find D v0 and make the record appear to have returned. The tombstone must therefore continue until the engine can prove that no older copy remains outside the job's inputs.

If a later compaction covers every run that could contain the old D, no snapshot or read view still needs a discarded version, and no replica still needs the deletion to propagate, the engine may remove both the old D and its tombstone. This is a condition about compaction coverage and visibility, not merely “the tombstone has been read once.”

### When can a version or tombstone be reclaimed?

A tombstone distinguishes “this key never existed” from “this key was deleted, but an old copy remains somewhere else.” The basic safety rule is to drop it only when no old record can still be visible to a reader. In a leveled design, a tombstone commonly has to reach the bottommost level or be proven to have no overlapping lower-level file that contains an old copy. With size-tiered compaction, size-based merging can leave older runs waiting longer.

Distributed engines add replica conditions. *Database Internals* notes that Cassandra retains tombstones until the GC grace period so other nodes have time to observe the deletion; if one node drops the marker while another still has an old value, a later repair can resurrect the deleted value. A storage engine with snapshots or read transactions must also preserve versions visible to those read views. [RocksDB describes snapshots](https://github.com/facebook/rocksdb/wiki/Snapshot) using sequence numbers, with additional transaction-mode caveats. Exact deadlines and algorithms differ by engine; do not copy one time interval or bottommost-level rule to every system.

Size-tiered compaction has a specific problem called table starvation. After a merge, many records may disappear because tombstones or overwritten versions remove them, leaving output too small to meet the threshold for the next tier. Deeper compaction is then delayed, tombstones may not reach a level where they can be proven safe to remove, and readers must consider more history. An engine may need to force compaction in that tier instead of waiting for its usual input count.

Time-window compaction groups files by write time and can fit some time-series workloads with TTL. If every record in a time window has expired, the engine may drop whole files instead of merging and rewriting every record. This is safe only when expiration applies to the entire file and no snapshot, replica, or read view still needs its data. A file that mixes live and expired records cannot be dropped merely because some of its records have expired.

## Publication and concurrent compaction

While compaction runs, inputs must remain readable as part of the current table view. An incomplete output is not yet part of the query view; otherwise a reader could see only the portion already written and conclude that a key disappeared. Once output is complete, the engine changes metadata or the read view atomically or recoverably: the new view contains the output and unaffected files, while the old view contains the original inputs.

A reader that pinned the old view may still need its input files after the switch. Therefore, “removed from current metadata” does not necessarily mean “safe to delete physically now.” The engine waits for old references/snapshots to finish before unlinking or reusing those files. Concurrent compactions generally need disjoint input sets; if two jobs consume the same SSTable, one may publish output that omits the other's changes or delete a file that another view still needs.

Flush and compaction also differ from WAL handling. When a memtable is switched, a new memtable receives writes while the old one continues to serve reads during its flush. Only after the SSTable is fully flushed and the table view replaces the old memtable with the new file may the engine trim the WAL segment containing those writes. The WAL protects data that has not yet been flushed; producing another SSTable through compaction does not replace the flush-completion requirement. Deleting the WAL before a durable flush can lose data after a crash.

Changing the table view must also coordinate with the job scheduler: do not run two jobs on the same inputs, retain old files for readers for the required lifetime, and reserve enough space for both inputs and outputs. These are concurrency and lifecycle concerns, not just merge sort.

## Compaction debt and backpressure

Each new write may create more data that must be flushed or merged. Compaction debt is the amount of compaction work waiting compared with the amount the engine can process. A useful mental model is:

**debt after an interval = prior debt + newly generated work − completed work**

This describes backlog; it is not a counter with the same definition in every engine. If writes arrive faster than flush/compaction can keep up over time, pending bytes grow, L0 gains overlapping files, point reads check more sources, and peak disk use rises because new output coexists with old input. Eventually an engine may stall or throttle writers to avoid filling the disk and to keep the backlog from growing without bound.

Backpressure is a protective brake, not a diagnosis. If disk bandwidth is already saturated, adding compaction threads can make foreground queries compete harder without increasing total throughput. If CPU for decoding/compression is saturated, extra I/O workers may not help. If some ranges or jobs are starved, scheduler priority may matter more than worker count. Check the bottleneck before increasing concurrency.

Track trends rather than a single snapshot: pending compaction bytes, L0 file count/overlap, file creation and deletion rates, write stalls, peak disk use, disk read/write throughput, compaction CPU, tombstone age, and p95/p99 latency. If backlog keeps rising through intervals representative of the normal workload, compaction capacity is below generated work or some job is being delayed.

## Measure amplification in consistent units

“Amplification” is meaningful only when you state the numerator, denominator, and measurement layer:

| Metric | One practical definition | Question it answers |
| --- | --- | --- |
| Write amplification | Storage bytes written / logical bytes the application requested. State whether this includes WAL, flush, compaction, and/or device NAND writes. | How many bytes are written at the measured layer for each application byte? |
| Read amplification | Bytes read at the measured layer / logical bytes returned; report I/O count or SSTable count as separate metrics. | How much extra data must readers examine to return the needed result? |
| Space amplification | Physical bytes occupied / live logical data bytes under the application's definition. | How much extra space is held by old versions, tombstones, and temporary outputs? |

Suppose the application requests 8 MiB of logical writes in one measurement window. Under the chosen accounting, storage writes 8 MiB of WAL, 8 MiB of flushed SSTables, and 20 MiB of compaction output: 36 MiB of host writes total. Write amplification for this measurement is **36 / 8 = 4.5x**. If the device counter also includes SSD page movement during garbage collection, NAND write amplification can be higher than host write amplification. If the metric excludes WAL from the numerator, say so; numbers measured across different boundaries cannot be compared directly.

Suppose in the same window a query returns 4 KiB but reads two 16 KiB blocks from different SSTables. Read amplification by bytes is 32/4 = 8x, even though Bloom filters and indexes may have avoided many other files. Index/filter reads also cost something; benchmarks should report bytes, I/O count, and latency rather than file count alone.

Space amplification must be measured both at steady state and at peak. If input files occupy 10 GiB and new output needs another 8 GiB before publication, the job may need about 18 GiB plus memtables, WAL, manifest, and other headroom while it runs. After the new view is published and old readers release their inputs, usage may fall. Measuring only after compaction finishes misses the peak that can fill a disk in the middle of a job.

These metrics depend on key/value sizes, updates versus inserts, duplicate versions, tombstones/TTL, level policy, compression, cache, snapshot retention, and hardware. Write amplification may be measured in bytes or I/O operations; choose one consistently and do not mix host writes with NAND writes.

## Compare B-trees and LSMs without slogans

A B-tree usually finds a page and rewrites it after an update; if many updates target the same page, buffering/cache and WAL affect writeback. An LSM writes WAL, flushes sorted data, and rewrites records through compaction. These are different sources of write amplification: page writeback for a B-tree and file merging for an LSM. DBI also emphasizes that the answer depends on key/value size, overwrite frequency, update locality, page size, cache, compression, and device.

DDIA offers a rule of thumb: LSMs often suit write-heavy workloads, while B-tree read latency is often more predictable, but a workload can reverse that result. A B-tree range query walks tree/leaf pages; an LSM range query merges multiple runs. In turn, an LSM can write sequentially and use Bloom filters to reduce point reads. Modern SSDs narrow the gap between random and sequential writes compared with HDDs, but they do not eliminate page-program, block-erase, or device garbage-collection costs.

RUM — Read, Update, Memory — is a model for asking how much memory or write work a structure spends to reduce read or update cost. It helps put tradeoffs on the table, but it does not capture latency, access patterns, implementation complexity, maintenance, hardware, replication, or consistency. Use RUM as a first map, then measure the system's real metrics.

## Compaction beyond SSTable LSMs

Bitcask compaction scans log files sequentially, keeps live records, and updates the keydir to their new locations. WiscKey keeps keys in an LSM but values in a value log; moving values requires updating pointers and garbage-collecting the value log. Databases, filesystems, and SSD FTLs can all write or move data at different layers, so host bytes and NAND bytes differ. These mechanisms are covered separately in [Bitcask, WiscKey, and log stacking](../lsm-unordered-stores-and-log-stacking/); the point here is that LSM compaction may not be the only layer rewriting data.

## Check your understanding

**Why can't compaction delete its inputs as soon as it starts?** Readers still use a read view containing those files; only complete output can replace them in a new view.

**Does an L0 job need to include overlapping L1 files?** Yes. Destination files with old copies in the same key range must be reconciled; omitting them can leave hidden history behind or lose data needed in the output.

**Why keep D's tombstone after merging L0 and L1?** L2 still contains an old D. If the marker disappears before all old copies and visibility/replica requirements are handled, the key can reappear.

**If L0 grows and compaction debt rises, should you add workers?** Only after checking the bottleneck. More workers cannot create disk bandwidth when the disk is saturated; inspect pending bytes, disk use, CPU, write stalls, and scheduler behavior.

**How should you compare size-tiered with leveled compaction?** Use the same logical workload, bytes read/written at the same layer, the number of runs/files a read checks, and peak space during compaction. Do not compare by policy name or throughput while the database is still small.

Primary sources: *Database Internals*, chapter 7, PDF pp.227–228, 237–243, 260–261; *Designing Data-Intensive Applications*, second edition, chapter 4, PDF pp.143–148, 153–156. Read with [LSM lookup and reconciliation](../lsm-lookup-and-reconciliation/) and [Bitcask, WiscKey, and log stacking](../lsm-unordered-stores-and-log-stacking/).
