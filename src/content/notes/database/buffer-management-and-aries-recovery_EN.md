---
title: "Buffer Pools, Page Replacement, and ARIES Recovery"
category: "Database"
description: "From page caching and eviction to WAL semantics and ARIES analysis, redo, and undo phases."
updated: 2026-10-27
translationKey: "database/buffer-management-and-aries-recovery"
---

A database cannot read every page from disk for every query, so it keeps pages in a buffer pool. The buffer manager decides which pages stay in RAM, pins them while in use, and chooses a victim when space is needed. Recovery must also ensure a dirty page is not written before its required log. These concerns are linked: eviction affects I/O, while WAL protects durability.

## Buffer hits, pins, and dirty pages

When a query needs a page, the buffer pool looks up its page ID. A hit uses the RAM frame; a miss chooses a reusable frame, writes a dirty page if needed, and reads the new page. A pin/reference count prevents replacement while an operation uses the frame; a latch protects page contents from concurrent mutation. A pin/latch is not a transaction lock.

A database can use its own buffer pool instead of letting the kernel page cache manage the file. If both caches hold the same page, it can consume RAM twice and make eviction harder for the engine to control; some engines use direct I/O to avoid the kernel cache layer. This trades database control over I/O/memory for operating-system and storage alignment, behavior, and durability requirements. A pinned page must be unpinned before it becomes an eviction candidate; a background writer may flush dirty pages before they are needed so eviction does not wait for I/O on a query path.

### Two cache layers and choosing an I/O path

Imagine the same data block in both the database buffer pool and the kernel page cache. Keeping two cached copies can avoid some physical reads, but it spends RAM on the same data and makes it harder for the engine to predict which copy will be evicted. `O_DIRECT` on some operating systems reduces or bypasses kernel caching of file contents to avoid double buffering; alignment requirements and support depend on the operating system, filesystem, device, and database engine.

`O_DIRECT` does not mean data is durable on the device. Durability still needs an appropriate flush path such as `fsync`/`fdatasync`, and the device must report writes correctly. Do not choose direct I/O only to improve a hit ratio or because of a generic benchmark. MySQL 8.4 documents `innodb_flush_method` as platform- and workload-dependent. For example, `O_DIRECT` still uses `fsync` for data and log files, while `O_DIRECT_NO_FSYNC` skips `fsync` after each write; these direct-I/O modes do not have the same durability behavior. PostgreSQL, meanwhile, relies on both `shared_buffers` and the operating-system cache. This is an engine- and workload-specific decision, not a universal rule.

The kernel can also receive sequential/random access advice through `posix_fadvise`, but advice does not force it to retain or discard a page. Memory mapping (`mmap`) lets a program access a file through memory addresses, while pages remain managed by the kernel page cache; a database gives up some direct control over caching/writeback in exchange for a different access path. When reading documentation or a benchmark, ask which I/O path is in use, which cache is counted, and whether the measurement uses a cold or warm cache.

A dirty page differs from disk. A database may use steal (flush a page with uncommitted changes) or no-steal; force (flush every transaction page on commit) or no-force. Steal needs undo to roll back uncommitted data; no-force needs redo to recover an acknowledged commit whose data page was not written. WAL typically must be durable before a dirty page (write-ahead rule).

The page cache separates a tree's logical page address from its location in RAM: it receives a page ID, finds the frame that contains it or reads it from its storage address, then returns a buffer to the storage engine. Since a page can occupy any frame in RAM, frame order need not match disk order. An engine can **prefetch** upcoming leaves during a range scan so I/O starts before the query needs them. Conversely, a page read for a one-pass scan can be evicted early; PostgreSQL uses a circular buffer for some large sequential scans. Pinning nodes near the root can keep upper B-tree levels in RAM and reduce disk visits. Structural changes accumulated in cache can also be written with fewer I/O operations.

## FIFO, LRU, CLOCK, and scan pollution

Replacement policy affects disk reads, but “more cache always means fewer evictions” is not true for every algorithm: **Bélády's anomaly** describes cases where adding frames increases page faults under some replacement policies. FIFO sees only load order, so it can evict a root page first even when that page is used often. LRU moves a recently accessed page to the end of its queue, but updating the list on every hit can create contention among concurrent threads.

CLOCK-sweep keeps pages and access bits in a circle. The clock hand skips a page that is currently referenced; for an unreferenced page, it clears a bit set to 1 to give the page another chance, while a bit already at 0 makes the page a victim candidate. This scan is cheaper than exact LRU; a circular buffer and compare-and-swap can keep updates compact, though behavior depends on the variant. Two-queue policies such as 2Q distinguish first touches from reused pages; LRU-K uses the last K references to estimate how hot a page is.

LFU chooses a victim by access count; when the workload changes, an item that used to be hot can keep its advantage for too long. TinyLFU addresses part of this problem at the **admission** step: a small frequency sketch with aging estimates how often an item was used recently. When a new item would displace a victim, the admission policy compares their estimates and decides whether to admit it. The compact counters save memory but introduce error and do not retain a complete history.

Admission, probation, and protected regions are cache-organization choices that can be combined with a frequency estimator; they are not three queues required by the definition of TinyLFU. For example, W-TinyLFU combines a small LRU window for new items with a main cache using Segmented LRU; TinyLFU decides which candidate is admitted to the main cache. This gives an item a chance during a burst of recent accesses while making a one-pass scan less likely to displace the working set. See the [original TinyLFU paper](https://arxiv.org/abs/1512.00727) to distinguish admission from replacement.

A large sequential scan can evict the working set (scan pollution). Buffer pools may use scan-resistant regions, pinning, or engine-specific methods; applications can also chunk queries or bound scans. Cache policy must match workload, not just maximize aggregate hit ratio.

## ARIES: analysis, redo, undo

ARIES is a WAL-based recovery model with LSNs, a dirty-page table, and transaction table. After a crash:

1. **Analysis** starts at a checkpoint and reconstructs in-flight transactions and dirty pages with their earliest `recLSN`.
2. **Redo** starts at the smallest required LSN and repeats history so every update is reflected on pages; pageLSN lets recovery skip an already applied record.
3. **Undo** walks backward through loser transactions and writes compensation log records (CLRs), making undo resumable after another crash.

For example, a transaction writes page A then B, but its commit record was not flushed at crash. Recovery may redo both updates, then undo the loser transaction so the final state contains no uncommitted change. A transaction committed before the crash is redone even if its pages were not flushed.

### Trace `recLSN`, `pageLSN`, and CLRs

Assume the disk initially contains P=4 and Q=6, both with `pageLSN=0`. The notation `5@10` means a page contains value 5 with `pageLSN=10`. We deliberately flush P and dirty it again to see why a DPT restored from a checkpoint can contain an old `recLSN`.

| Moment | Log record or action | P in buffer → on disk | Q in buffer → on disk |
| --- | --- | --- | --- |
| Initial state | — | not loaded → `4@0` | not loaded → `6@0` |
| LSN 10 | T1 changes P: 4→5 | `5@10`, dirty → `4@0` | — → `6@0` |
| Checkpoint | Snapshot stores DPT `{P:10}`; T1 remains active | `5@10`, dirty → `4@0` | — → `6@0` |
| LSN 20 | T2 changes Q: 6→7 | `5@10` → `4@0` | `7@20`, dirty → `6@0` |
| LSN 30 | T1 commits; assume WAL is durable through 30 | `5@10` → `4@0` | `7@20` → `6@0` |
| Flush P | WAL through 10 is durable before the data page | `5@10`, clean → `5@10` | `7@20` → `6@0` |
| LSN 40 | T2 changes P: 5→8; assume the log is durable through 40 | `8@40`, dirty → `5@10` | `7@20`, dirty → `6@0` |
| Crash | T2 has not committed; RAM frames are lost | lost → `5@10` | lost → `6@0` |

When P is flushed, the live buffer manager removes it from the in-memory DPT. When P becomes dirty again at LSN 40, its **current** `recLSN` is 40. But the checkpoint already saved `{P:10}`. A page flush does not necessarily create a log record saying “P is clean,” so Analysis starts with the checkpoint DPT, sees P already present when it reads LSN 40, and retains `recLSN=10`. This old marker is safe but conservative: recovery may inspect extra log, but it will not skip a required change.

**Analysis** scans forward from a valid checkpoint. T1 leaves the transaction table at commit LSN 30; T2 remains active because it has no commit/end record. Q is added to the DPT with `recLSN=20`. After LSN 40, the DPT is `P:10, Q:20`, so redo starts at `min(recLSN)=10`.

**Redo** repeats history, including T2's update. At LSN 10, P on disk already has `pageLSN=10`, so recovery skips it; ARIES can advance `DPT[P].recLSN` to `pageLSN+1=11`. At LSN 20, Q has `pageLSN=0`, so recovery redoes it as `Q=7@20`. LSN 30 is a commit, not a page update. At LSN 40, P still has `pageLSN=10`, so recovery redoes it as `P=8@40`. Redo restores physical state at the crash; it does not commit T2. The transaction table still marks T2 as a loser.

**Undo** follows T2's `prevLSN` chain backward: 40, then 20. Each undo creates a CLR (*compensation log record*) recording the compensating action and `undoNextLSN`. A CLR can be redone but is never itself undone. The page gets the CLR's LSN; WAL protects the CLR before the page can be flushed.

| New log record | Undo action | Page afterward | `undoNextLSN` |
| --- | --- | --- | --- |
| CLR LSN 50 | Undo LSN 40: P 8→5 | `P=5@50` | 20 |
| CLR LSN 60 | Undo LSN 20: Q 7→6 | `Q=6@60` | 0 — no update remains to undo |
| END LSN 70 | Finish T2 | T1's committed result remains | — |

If a crash occurs after CLR 50 is durable but before LSN 20 is undone, the next recovery redoes CLR 50 so P remains 5, then resumes from `undoNextLSN=20`. It undoes Q without undoing P again. The final result is P=5, Q=6: T1 committed, while T2's changes were removed.

`recLSN` selects the log range worth inspecting; `pageLSN` says whether a particular page already has a record; `undoNextLSN` records rollback progress. ARIES also specifies transaction tables, fuzzy checkpoints, partial rollback, WAL, and log chains; see the [original ARIES paper](https://www.cs.cmu.edu/~15849g/readings/mohan92.pdf).

Here we assume LSN 40 is durable before the crash even though T2 has not committed. If that log record were not durable, recovery could not replay it; the assumption shows why an uncommitted transaction may still leave a log record that must be redone before undo.

During Redo, each log record is checked in order; these conditions avoid unnecessary reads or reapplication:

| Record considered for redo | Decision | Reason |
| --- | --- | --- |
| Its page is absent from the dirty-page table | Skip | Recovery has recorded no possibly unflushed update for this page since the checkpoint. |
| The record LSN is less than `recLSN(page)` | Skip | A record before this point cannot be the earliest update still missing from the page. |
| The on-disk `pageLSN` is ≥ the record LSN | Skip | The page already contains this record or a newer change. |
| The page is dirty, the record is ≥ `recLSN`, and `pageLSN` is less than the record | Redo | This change may still be missing from the page needed to reconstruct crash-time state. |

This is the page-level decision order; recovery also considers record type, log chains, and transaction state. `recLSN` bounds the log region worth examining, while `pageLSN` decides whether that specific page already has the change.

Three events are easy to confuse: **a log record was created**, **the log was durably flushed**, and **the data page was flushed**. WAL requires the relevant log to be durable before a dirty page is written; commit policy determines when an ACK is sent. `pageLSN` and checksums help identify replay/torn-page issues but cannot compensate for storage that claims a flush completed before it is durable.

### Checkpoints, WAL, and the recovery boundary

A fuzzy checkpoint writes `begin_checkpoint` and then `end_checkpoint` containing the transaction table and dirty-page table (DPT), while transactions and page writes continue. Recovery uses only a checkpoint durably published in WAL control metadata; if a crash interrupts a new checkpoint, it falls back to the preceding complete one. A checkpoint narrows the log scan; it is not a full database snapshot.

A distinction matters when reading the book. *Database Internals*, printed page 160, describes an operating pattern where the checkpoint waits for listed pages to flush before updating `last_checkpoint`. The original ARIES paper explicitly says the algorithm does not require dirty pages to be forced as part of a checkpoint; a background writer may write them continuously. Thus, “a checkpoint must flush the entire DPT” is a policy of one implementation, not an ARIES invariant. Whether or not a checkpoint proactively flushes additional pages, the DPT and `recLSN` give recovery a safe redo start.

A WAL segment cannot be recycled just because a checkpoint exists. The system must retain log from the earliest point still needed by a dirty page or a running transaction’s undo chain, along with anything still needed by archives, backups, or replicas. Scanning less log speeds startup; retaining it longer consumes more disk.

## WAL, commit, and durability

A WAL is append-only; each record receives a monotonically increasing **LSN**. Records are batched in a log buffer and written in order. In ARIES’s durable-commit model, a transaction is acknowledged only after the log is durable through its commit LSN. This is an engine durability setting: PostgreSQL’s `synchronous_commit=off` can acknowledge before the local flush, while MySQL 8.4’s `innodb_flush_log_at_trx_commit` values change when logs are flushed. Under asynchronous settings, some acknowledged transactions can be lost after a crash even though recovery keeps the database consistent. This differs from **no-force**: no-force says data pages need not be flushed at commit; it does not mean WAL is left unflushed. A checkpoint narrows the log needed at startup, but records can be trimmed only when required pages are synchronized and no backup, replica, or consumer still needs that segment. A fuzzy checkpoint records its start and end together with a transaction table and dirty-page table; transactions keep running while it proceeds.

A **physical log** stores a before/after image or byte changes to a page; redo is direct, but tied to the layout. A **logical log** stores an operation such as “insert record X for key Y”; it expresses operation-level undo but must define which state it applies to and preserve ordering/idempotence. An engine may combine logical undo with physical redo. Shadow paging is another option: write new pages with copy-on-write, then publish them by switching a pointer from the old version to the new one.

Durability also depends on whether the operating system and storage device actually complete a flush. `fsync` requests synchronization to storage, but I/O errors and operating-system error reporting can be subtle; a database must design for, test, and react to flush failures instead of assuming that one successful call proves every page was written correctly.

### `fsync` errors can arrive late and depend on the operating system

With buffered I/O, a `write` can put data only in the kernel's page cache. The real error may appear later when the kernel writes that page to the device, so an application can see it on a subsequent `fsync`, possibly through a different descriptor open on the same file. On Linux, kernel 4.13 improved writeback error tracking: most local filesystems report an error to file descriptors that were open when the error was recorded. A descriptor opened afterward is not guaranteed to see an older error; network filesystems may track the descriptor responsible more precisely. Behavior therefore varies by filesystem and version.

This is more than a logging problem. After a writeback failure, some operating systems may not know exactly which data remains in the page cache; another `fsync` can report success even though an earlier write was forgotten. PostgreSQL 14 defaults `data_sync_retry` to `off`: a data-file flush failure raises PANIC and stops the server rather than continuing with uncertain state. Enabling `data_sync_retry` lets the server report an error and retry the flush at a later checkpoint, but should be considered only after understanding the OS and storage semantics. PostgreSQL 14 separately warns that during startup synchronization of files before crash recovery, Linux before 5.8 might not report some I/O errors to PostgreSQL; the message may appear only in the kernel log. When a flush fails, diagnose the hardware/filesystem and follow WAL recovery procedures; a successful retry alone does not prove the data is safe.

Keep three events distinct: the kernel accepted a write, writeback failure became visible, and data became durable on the device. Read [PostgreSQL 14 error handling](https://www.postgresql.org/docs/14/runtime-config-error-handling.html), [Linux `fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html), and [Linux VFS writeback errors](https://www.kernel.org/doc/html/latest/filesystems/vfs.html#handling-errors-during-writeback) for the deployed OS and filesystem.

Recovery must handle torn pages, checksums, partial writes, doublewrite/copy-on-write, and disk-flush behavior specific to the engine. This is why WAL, checkpoints, and buffer eviction form one protocol: a dirty page cannot be forgotten while the log needed to reconstruct or undo it is gone.

*Database Internals*, chapter 5, uses ARIES as a recovery framework and analyzes cache replacement. Compare engine I/O and buffer behavior in [InnoDB redo log](https://dev.mysql.com/doc/refman/8.4/en/innodb-redo-log.html), [MySQL 8.4 `innodb_flush_method`](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_flush_method), [PostgreSQL 14 resource consumption](https://www.postgresql.org/docs/14/runtime-config-resource.html), and [Linux page cache](https://docs.kernel.org/6.10/mm/page_cache.html). Compare commit and atomicity details in [PostgreSQL 18 WAL introduction](https://www.postgresql.org/docs/18/wal-intro.html), [PostgreSQL 18 WAL settings](https://www.postgresql.org/docs/18/runtime-config-wal.html), [MySQL 8.4 flush at commit](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_flush_log_at_trx_commit), and [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html).

## Check your understanding

**Why does no-force need redo?** A commit can be durable while its data page has not yet been flushed.

**Why does steal need undo?** A page with uncommitted changes may already have reached disk.

**Is CLOCK exact LRU?** No; it is a lower-overhead approximation.

**The checkpoint stores `recLSN(P)=10`, but P was flushed and dirtied again at LSN 40. Why will redo not miss update 40?** The checkpoint DPT keeps the older marker conservatively; disk P has `pageLSN=10`, so redo skips LSN 10 and still reapplies LSN 40.

**If the machine crashes after CLR LSN 50 but before undoing Q, how does recovery know where to resume?** It redoes CLR 50, reads `undoNextLSN=20`, and continues undo at LSN 20 without undoing P again.
