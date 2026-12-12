---
title: "WAL and Crash Recovery"
category: "Database"
description: "Follow a transaction from an in-memory page to durable WAL, then see how databases use redo, undo, and checkpoints to recover after a crash."
updated: 2026-11-06
translationKey: "database/write-ahead-logging-and-recovery"
---

A transaction changes a balance from **10 to 7**. The database reports that `COMMIT` succeeded, but the page containing the balance still exists only in RAM. The machine loses power immediately afterward. Where does the database get the value 7 when it starts again?

The answer is the **write-ahead log (WAL)**: before a data page is written to its table file, the database records enough recovery information in a durable log. Commit therefore does not need to wait for every affected page to be written. This is faster than immediately writing many random pages, but it works only when write ordering and the durable boundary are preserved correctly.

## One change has copies in two places

A database commonly keeps a working copy of a page in its buffer pool. When a transaction modifies that page, the in-memory page becomes **dirty**: its new contents have not yet been synchronized with the storage copy. A separate log buffer holds records that describe the operation. These are different buffers; writing to RAM does not make either copy durable.

When the buffer pool is full, a page-replacement policy such as FIFO, LRU, or CLOCK chooses a candidate. A clean page can be evicted when it is no longer in use; a dirty page must be flushed first. Engines often have a background process write some dirty pages ahead of time so a query is less likely to trigger a burst of I/O when it needs a buffer. The replacement policy affects cache performance; WAL preserves the ordering needed for data safety.

```text
Transaction modifies a row
        │
        ├── updates page in buffer pool ──► dirty page ──► data file
        │
        └── creates log record ──► log buffer ──► WAL/redo log ──► durable storage
```

Databases commonly append WAL sequentially, while data pages may be scattered across many files. Forcing one sequential log region to durable storage is usually cheaper than forcing every modified data page immediately. The database can combine several changes to the same page, write that page later, and still recover if a process or machine stops in between.

## Write-ahead is an ordering rule

“Write ahead” does not mean writing the entire log before starting to modify a page. It means **the log must reach durable storage before the corresponding data page**:

1. The database creates a log record for the change.
2. It updates the page in the buffer pool and marks the page dirty.
3. Before writing that page to its data file, the system must make WAL durable at least through the LSN of the change on that page.
4. Before reporting a successful commit under a synchronous policy, the system must make the commit record and all preceding log records durable.

Each log record has a monotonically increasing **log sequence number (LSN)**. A page commonly records the latest LSN applied to it. During recovery, LSNs establish order and help avoid applying a change to a page that already contains it. Exact LSN fields and redo-skip rules vary by engine; this is a common model, not a shared file format used by every database.

This rule explains why “`write()` returned” does not mean “the data is durable.” Data may still be in the log buffer, the operating system's cache, or a device's write cache. `fsync` or an equivalent mechanism asks lower layers to push data to storage, but the result still depends on whether the operating system, filesystem, firmware, and device honor that request. [PostgreSQL 18's reliability documentation](https://www.postgresql.org/docs/18/wal-reliability.html) describes these cache layers and risks.

## Does the log record bytes or operations?

A log may store **before-images** and **after-images**, the bytes changed on a page, or a higher-level operation such as “insert the record with key K.” A physical log identifies exactly which data region to restore; a logical log needs to understand the operation's meaning and the state on which to apply it. Many designs combine the two: physical redo for fast replay and logical undo for more flexible rollback. Not every engine uses one logging style for every phase.

Another approach is **shadow paging**: instead of modifying a published page, the database writes a new copy elsewhere, makes the new pages durable first, and then changes a root/pointer to publish the new version atomically. A crash before the pointer change leaves the old version current; a crash after the new pointer is durable makes the new version current. This avoids some needs for traditional page logging, but pages/trees must be copied, old versions reclaimed, and multi-page updates coordinated; that can cost writes and create fragmentation. WAL and shadow paging have different trade-offs; neither is universally better.

## What does commit wait for, and why can commits share a flush?

With a synchronous policy, the database commonly returns success only after the commit record has been durably flushed. **It does not need to wait for every data page**: recovery can reconstruct a page from WAL if the page was not written yet. With an asynchronous policy, the database can return earlier; a power loss immediately afterward may lose transactions that the application was told had succeeded.

One WAL flush can include commit records for several transactions that are waiting at the same time. This is called **group commit**. Each transaction still learns when its log has crossed the durable boundary, while sharing the cost of the flush. Group commit reduces I/O operations; it does not make a log buffer in RAM durable.

The configuration names and guarantees differ between engines. In PostgreSQL 18, `synchronous_commit` controls how much WAL processing must complete before the response; the default `on` waits for a local WAL flush, while `off` can lose recent transactions after an operating-system or machine crash. For InnoDB in MySQL 8.4, `innodb_flush_log_at_trx_commit=1` writes and flushes redo at each commit; settings `0` and `2` can lose recent transactions. These are version-specific examples, not settings that should be copied from one engine to another. See [PostgreSQL WAL configuration](https://www.postgresql.org/docs/18/runtime-config-wal.html) and [MySQL 8.4 InnoDB parameters](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html).

## Steal and no-force determine what recovery needs

Two questions about the buffer pool determine what information the database must retain in its log:

- **Steal or no-steal:** may a page containing uncommitted changes be written to storage to free a buffer? If so, recovery needs a way to remove those changes.
- **Force or no-force:** must every modified page be written to storage before commit? If not, recovery needs a way to replay committed changes that have not reached their pages.

| Policy | Consequence after a crash | Recovery information that may be needed |
|---|---|---|
| Steal | An uncommitted page may already be on storage | Undo uncommitted changes |
| No-steal | An uncommitted page must not be written to storage | No need to undo that page's change after a crash |
| No-force | A committed transaction's page may not be on storage yet | Redo committed changes |
| Force | A transaction's pages must reach storage before commit | Less need to redo committed transactions, but commit is slower |

**Steal + no-force** lets an engine use its cache flexibly and commit without waiting for every page, so it is a common choice. The trade-off is that recovery needs enough information both to redo committed changes missing from pages and to undo uncommitted changes that may have been written out. This matrix is a general model; engines can organize their logs and recovery differently.

## ARIES recovers in three passes

`Database Internals` uses ARIES to explain one recovery design for steal/no-force systems. ARIES is not another name for WAL, and it does not mean that PostgreSQL or InnoDB implements the algorithm unchanged.

1. **Analysis:** start from a recent checkpoint and reconstruct which transactions were active and which pages may need redo.
2. **Redo:** replay the required history to bring pages to the state that existed just before the crash. In ARIES, this pass may replay actions from transactions that had not committed.
3. **Undo:** follow transactions that had not committed and roll them back in reverse order. Each undo step can write a **compensation log record (CLR)** so that, if another crash occurs, recovery can tell which undo work has already completed.

Imagine that a page on disk has LSN `40`, while the WAL contains changes at LSNs `41` and `42`, and a checkpoint records a state from which recovery can begin. Recovery checks the log and page in order: if the page already reflects a record, there is no need to apply it again; otherwise redo updates the page. If the transaction responsible for LSN `42` had not committed, undo removes its effect from the final state. Replaying first and then rolling back restores a consistent page history instead of guessing which pages had made it to disk.

This is an explanatory model. PostgreSQL 18 describes crash recovery as reading from a redo point in WAL; InnoDB describes applying redo and then rolling back incomplete transactions. The internal details of ARIES should not be attributed to both engines.

The difference is more than terminology. *PostgreSQL 14 Internals* describes PostgreSQL recovering pages by replaying WAL in LSN order; a transaction with no commit status after a crash is treated as aborted, so startup does not need an ARIES-style pass that physically undoes every page. InnoDB redoes the required changes and then rolls back uncommitted transactions using undo information. MySQL 8.4 can continue that rollback in the background after it begins accepting connections, so a recovered transaction may hold locks for a while. This is a difference in how the engines implement recovery, not in the outcome a committed transaction must reach.

## Checkpoints shorten the recovery path

If a database had to read its log from the first day every time it started, recovery would grow slower over time and the log could never be reused. A **checkpoint** records a point from which recovery can reconsider a shorter part of the history, and lets the engine recycle old log when no other requirement still needs it.

A checkpoint is not a backup, and its exact procedure is not universal. ARIES uses a **fuzzy checkpoint**: it records transaction and dirty-page state while normal work continues, then completes once the checkpoint's conditions are satisfied. PostgreSQL 18 flushes the dirty data pages covered by a checkpoint and writes a checkpoint record to WAL; recovery gets the redo point from that record. InnoDB uses fuzzy checkpointing, flushing modified pages in batches and storing a checkpoint LSN in the redo log. Both avoid stopping the entire database to write every page at one instant, but their details and marker names differ. See [PostgreSQL checkpoint configuration](https://www.postgresql.org/docs/18/wal-configuration.html) and [InnoDB checkpoints](https://dev.mysql.com/doc/refman/8.4/en/innodb-checkpoints.html).

Checkpoints that are too frequent increase I/O and can increase the volume of log written after each checkpoint; checkpoints that are too far apart can lengthen recovery and require retaining more log. Checkpointing therefore trades off normal write load, log capacity, and restart time after a failure.

## WAL alone cannot repair every partially written page

WAL ensures that the log precedes a page, but a page write itself can be interrupted. The result is a **torn page**: part of the page contains new data while the rest contains old data. Small log records that describe individual changes may not be enough to interpret such a mixed page.

- PostgreSQL has `full_page_writes`: the first modification of a page after a checkpoint adds a full page image to WAL. Recovery can restore the page if its data-page write was torn. This increases WAL volume.
- InnoDB has a **doublewrite buffer**: it writes flushed pages to an intermediate area before writing them to their final positions in the data file; after a crash, a good copy in that area can repair an incomplete page write.
- A checksum can detect some kinds of damage, but by itself it cannot reconstruct lost contents.

These engine-level mechanisms protect pages; they do not replace backups or repair every kind of storage failure. See [PostgreSQL `full_page_writes`](https://www.postgresql.org/docs/18/runtime-config-wal.html) and the [InnoDB doublewrite buffer](https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html).

## WAL, redo logs, and binary logs are not interchangeable

The names depend on the product. PostgreSQL calls its main recovery log WAL. InnoDB calls its recovery log the **redo log**. Both let an engine recover pages after a crash, but their log layouts and recovery procedures are engine-specific.

MySQL also has a **binary log**. The InnoDB redo log supports crash recovery in the storage engine; the binary log records server-level change events for replication and point-in-time recovery. When both are enabled, redo flushing and binary-log synchronization are separate parts that need to work together. For example, the MySQL 8.4 manual recommends `innodb_flush_log_at_trx_commit=1` and `sync_binlog=1` for a durable transactional replication setup. Durability of one log does not automatically make the other durable.

## Crash recovery differs from backups and PITR

| Tool | Question it answers | Example |
|---|---|---|
| Crash recovery | How can the database return to a consistent state after a process or machine stops unexpectedly? | Read WAL/redo from a checkpoint; redo committed work and handle incomplete work |
| Backup and restore | How can data be recovered if files or a machine are lost, damaged, or data was deleted by mistake? | Restore a verified base copy |
| Point-in-time recovery (PITR) | How can the database be restored to a point before a mistaken operation? | Install a base backup and replay WAL or binary logs to a chosen point |

PITR requires **both a base copy and a continuous log sequence** covering the time from that backup to the desired recovery point. PostgreSQL calls this continuous archiving; MySQL can replay binary logs after a backup is restored. A replica is not a substitute for a backup: an accidental deletion can propagate to replicas. For that reason, test restores, keep backups and logs in suitable failure domains, and define an **RPO** (maximum acceptable data loss) and **RTO** (maximum recovery time). See [PostgreSQL continuous archiving/PITR](https://www.postgresql.org/docs/18/continuous-archiving.html) and [MySQL point-in-time recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).

## Follow two crash boundaries

```mermaid
sequenceDiagram
    participant T as Transaction
    participant B as Buffer pool
    participant W as WAL / redo log
    participant S as Storage
    T->>B: Change balance from 10 to 7
    T->>W: Write log record and commit record
    W->>S: Flush log through commit LSN
    Note over B,S: Crash before the data page is flushed
    S->>B: Recovery reads log from checkpoint
    B->>B: Redo committed work; undo uncommitted work
```

**Crash before the commit record is durable:** the database cannot consider the transaction committed merely because the client sent the request. If its page had been written already (steal), recovery needs to undo it; if the page had not been written, the change may exist only in lost memory.

**Crash after the commit record is durable but before the data page is written:** with synchronous settings and storage that honors flushes, the committed transaction can be redone from the log. If the application allows asynchronous commit, replica acknowledgment differs, `fsync` is disabled, or a device reports success while data remains in a power-volatile cache, the guarantee changes with the configuration and failure model. Making data durable first and the commit record durable afterward creates the transaction's decisive boundary on one node. (DDIA 2, Ch. 8, PDF p. 347.)

## Check your understanding

**Why can a commit succeed before the page reaches its data file?** Because commit waits for the required log to cross the durable boundary; the log can reconstruct the page after a crash.

**Why does steal + no-force need both undo and redo?** Undo removes uncommitted changes that may have reached storage; redo restores committed changes that may not have reached storage yet.

**Is a checkpoint a backup?** No. A checkpoint shortens crash recovery; a backup helps recover lost data or return to a point before a mistaken operation.

**Does `fsync` guarantee protection against every kind of data loss?** No. It depends on the operating system, filesystem, controller, and storage device; the configured flush path and devices must honor their guarantees.

Reading: *Database Internals*, Chapter 5, PDF pp.157–164; *Designing Data-Intensive Applications*, 2nd edition, Chapter 8, PDF pp.306–307; *PostgreSQL 14 Internals*, Chapters 10–11, PDF pp.192–204 and 220; PostgreSQL 18 and MySQL 8.4 Reference Manuals linked in this note. Configuration details are tied to those manual versions, not universal defaults for every database.
