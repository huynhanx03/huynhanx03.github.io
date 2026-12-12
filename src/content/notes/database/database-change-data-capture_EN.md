---
title: "How does a database expose data changes?"
category: "Database"
tags: ["database", "cdc", "change-log", "replication", "snapshot"]
description: "Learn how change data capture works, how to pair a consistent snapshot with a log position, preserve transaction order, resume after an interruption, and reason about retention."
updated: 2026-10-27
translationKey: "database/database-change-data-capture"
---

A row in a database may also appear in a search index, an aggregate table, or another database built for a different query pattern. If an application writes to each copy independently, they may receive updates in different orders. If the application takes a full database snapshot on a schedule, the copy is stale between snapshots. We need a way to read the changes the database has accepted, in the order chosen by that database.

**Change data capture (CDC)** reads changes recorded by a database and exposes them in a form another system can apply. Think of CDC as an interface for following the database's write log, not as a periodic query over the rows that happen to exist now. This distinction determines how to build the initial copy, handle retries, and recover when a consumer stops reading.

## Why is `updated_at` not a change log?

Suppose a `users` table has `id`, `name`, and `updated_at`. A job runs every minute and fetches rows whose `updated_at` is later than its previous watermark. This can work when the goal is to synchronize current state, but it does not preserve every operation.

If a user's name changes from `An` to `Binh` and then `Chi` within one minute, the next poll sees only `Chi`. The two intermediate states have been overwritten. If a row is deleted, it is no longer there to query; the consumer does not know to delete its own copy unless the application records a tombstone or history row.

A timestamp can also miss a row because its write time differs from its commit time. For example, transaction A updates user 7 and sets `updated_at = 10:00:04`, but has not committed. A poll runs at 10:00:05, cannot see A, but sees another row with timestamp 10:00:05 and saves that watermark. A commits at 10:00:06. The next query uses `updated_at > 10:00:05`, so it never finds user 7 even though A committed.

Timestamp ties, clock precision, and updates from machines with different clocks make the watermark harder to define. Polling can reduce these risks by rereading an overlap window, using `(updated_at, id)` as a cursor, applying rows idempotently, writing tombstones for deletes, and running periodic reconciliation. These measures can make polling useful, but they do not turn a timestamp column into a record of every committed operation.

## What does a change log record?

Databases commonly keep logs for crash recovery and replica synchronization. CDC reads such a log through a supported interface and decodes storage details into consumable change records. A CDC record often identifies the table, row key, operation, related row data, transaction, and log position. The exact schema depends on the database and connector; do not assume every event includes both the complete old row and the complete new row.

The log order records how the database ordered the changes. If two concurrent transactions set the same order's `status` to `paid` and `cancelled`, the database chooses their write order. A consumer that reads the log and applies both transactions in that order can reach the same final state as the source. If the application independently writes the database and search index through separate requests, the second request can reach the index first. CDC avoids that separate ordering by taking the order from the source database.

A log position is not a global clock. PostgreSQL can represent a position with an LSN; MySQL has binary log coordinates and can use a GTID to identify a transaction. These belong to the same family of “progress through a log,” but they are not one interchangeable format and cannot always be compared across independent databases. With multiple sources, each needs its own cursor or another mechanism to define the ordering that matters.

The `P=730`, `P=731` values below are illustrative positions. They do not imply that a real log position is a consecutive integer, that each transaction occupies exactly one position, or that an LSN and a GTID can be converted with simple arithmetic.

CDC is usually asynchronous: the database commits first, and a consumer receives and applies the change later. A slow consumer therefore creates lag in the derived copy, but does not necessarily block source transactions. The trade-off is that a successful source write does not mean a search index or derived table has already changed. If a screen must read its latest write immediately, the system needs to wait for the consumer, read from the source, or make the lag visible.

### PostgreSQL and MySQL use different log formats

In PostgreSQL 18, logical decoding reads WAL and turns it into tuples or another format produced by an output plugin. A logical replication slot tracks a change stream for one database. PostgreSQL can export a snapshot together with the stream's starting position for bootstrapping a copy. `pg_replication_slots` exposes cursor and WAL-retention state. In the basic mode for a large transaction, output callbacks run when the transaction commits; a plugin that supports streaming may send pieces while it is still in progress, so the consumer must still wait for commit before publishing the whole transaction and discard changes from an aborted transaction.

In MySQL 8.4, the binary log can record changes by row, statement, or a mixed format; row-based is the default. A row-based log describes changed rows, but DDL such as `ALTER TABLE` is still logged as a statement. Do not treat a row-change stream as a ledger of every schema change. PostgreSQL logical replication also does not automatically replay DDL to subscribers. How a CDC event represents `UPDATE` and `DELETE` depends on configuration such as replica identity, row image, and the connector. Consumers must use the right key to apply changes and coordinate schema migrations separately.

## Pair a snapshot with the log without leaving a gap

A new consumer has no data to update from recent changes alone. It first needs the current state, then it can catch up with transactions that happen while that state is copied. The snapshot and log must agree on the same boundary.

Suppose a snapshot represents the state after log position `P=730`. While the consumer reads the snapshot, the source commits two transactions: `P=731` changes user 1's name, and `P=732` deletes user 2. The consumer first loads the complete snapshot, then applies changes whose positions are greater than `P=730`:

```mermaid
sequenceDiagram
    participant DB as Source database
    participant C as CDC consumer
    participant V as Derived copy
    DB->>C: Begin consistent snapshot at P=730
    Note over DB: Commit T1 at P=731: UPDATE user 1
    Note over DB: Commit T2 at P=732: DELETE user 2
    DB-->>C: Rows visible in snapshot at P=730
    C->>V: Load rows from snapshot P=730
    C->>V: Apply T1 at P=731
    C->>V: Apply T2 at P=732
```

If we take a snapshot and start reading the log “from now” only after the snapshot finishes, a change between those steps may be in neither the snapshot nor the log range we read. If we start the log first but do not know how far the snapshot already includes, we may apply a change twice and need duplicate handling. The database or CDC tool must coordinate the snapshot with a consistent log position; when combining the two processes manually, the operator must establish the same guarantee.

In a small example, the snapshot at `P=730` contains users `(1, An)`, `(2, Binh)`, and `(3, Chi)`. Transaction `P=731` changes user 1 to `Ân`; transaction `P=732` deletes user 2; transaction `P=733` inserts user 4, `Dung`. After loading the snapshot and applying the three transactions in order, the copy contains `(1, Ân)`, `(3, Chi)`, and `(4, Dung)`. User 2 is absent because the consumer applied a delete operation, not because the row was missing from the snapshot.

## Preserve transaction boundaries and tolerate redelivery

A transaction can change several rows at once. If it transfers money by subtracting from account A, adding to account B, and writing a ledger row, a copy that temporarily applies only two of the three changes represents a state that never committed at the source. A consumer needs to know which changes belong to one transaction and publish them as a unit when the required consistency depends on that boundary.

This model assumes tables with real transactional behavior, such as InnoDB. In MySQL, nontransactional tables cannot roll back like InnoDB; mixing transactional and nontransactional changes in one transaction can produce different logging and rollback behavior. Check the storage engine of each source table before relying on transaction atomicity.

However, a source log position does not make the destination write and checkpoint update one atomic transaction. If the consumer writes the result to the destination and crashes before saving the position, it will read and apply the same transaction again after restart. If it saves the position first and crashes before writing the destination, it can permanently skip the change.

When the destination is a database that can participate in a transaction, the consumer can update the derived data and checkpoint in the same transaction. Otherwise, the design usually has to tolerate redelivery: upsert by source key, store the last applied version or position per key, and make repeated operations leave the same result. For deletes, retain a tombstone or version long enough that an older redelivered record cannot resurrect a deleted row. “Read through position 733” is useful only when the destination state reflects every change through that position.

PostgreSQL also documents that after a crash, a slot may resume from an earlier LSN and send some recent changes again; clients must avoid harmful duplicate effects. This is why “the source has a cursor” is different from “every external effect happens exactly once.” CDC does not provide end-to-end exactly-once behavior by itself.

## Logs expire, and schemas change

Replication logs are usually retained long enough for replicas or consumers to catch up, but not necessarily forever. In PostgreSQL, a slot can retain WAL required by its consumer; unlimited retention can let a stopped consumer fill the WAL directory and exhaust disk. A retention cap can instead make a slot lack the log needed to continue. MySQL 8.4 expires binary logs automatically after 30 days by default; purging a file a replica still needs can prevent that replica from continuing when it reconnects.

Some change-log stores can **compact by key**: keep the latest full version of each row, discard earlier versions, and retain a tombstone to represent a deleted row. This may be enough to reconstruct current state with less data, but it cannot answer which states the row passed through. It is safe only when a new record replaces enough of the old record; a patch containing only a few columns must be combined with prior state. Compaction is therefore a storage representation choice, not a way to preserve audit history.

Therefore, consumers need a durable cursor, monitoring for lag and retained log volume, a retention window longer than the expected interruption, and a plan for rebuilding the copy. If the needed position has been removed, do not skip to a new position and pretend no data was lost. For a view that can be rebuilt from the source's current state, take a new consistent snapshot tied to a new log position and continue from there. If the requirement is to know every intermediate state for years, design a separate audit/history log with an explicit retention policy; an operational replication log is not automatically that history store.

Keeping every change immutable also has a cost: repeated updates and deletes make history grow, and deleting a row from the current table does not automatically remove copies in the change log, snapshots, backups, or derived data. If data must be removed across its whole storage lifecycle, plan retention, compaction, backups, and encryption keys in advance. Crypto-shredding—destroying the key used to decrypt data—can make ciphertext unusable, but the encrypted data still exists, and key granularity determines which data is affected together.

The source schema also becomes a contract with consumers when events contain column names and types. Removing or changing a column's meaning can break a consumer or make it misinterpret data. Use a compatible schema-change process, a versioned contract, or an outbox table with a stable schema. An outbox helps when an application needs to publish a business-meaningful event: write the business row and outbox row in the same transaction so that a committed business change cannot be forgotten by a separate write. Consumers still need to handle retries and schema changes as they do for any CDC source.

## CDC is not the same as a domain event

CDC records a database-level change: for example, `orders.status` changing from `paid` to `cancelled`. It can reproduce the new state, but it does not necessarily say who cancelled the order, why they did it, or which business decision occurred. That information may not be stored in the row, or it may be gone after a later update.

A domain event is named by the application after something that happened in the business, such as `OrderCancelledByCustomer`, and carries the facts needed to understand the action. Event sourcing goes further: it treats an immutable sequence of domain events as the source record and derives current state by replaying them. CDC is commonly added to an existing mutable database to follow row changes; event sourcing requires the application's write model to be built around events from the start.

A CDC log can help build an index, replica, or another view. But it may contain only the latest version of a row, be shortened by retention, or require a snapshot to rebuild. It may not contain business intent or enough history to replay every decision. Choose CDC when you need to synchronize state from a database source; choose domain events when consumers need to know what a business event means. Both approaches can coexist, but a row update does not become a domain event just by renaming it.

## Current state and change history answer different questions

A table often answers **“how much is there now?”** A change log records the steps that changed the state; if enough of the log remains and the transformation is deterministic, replaying it can produce the current state. We can think of the table as a summary computed from changes and the log as the history that led to that summary. A materialized view is also derived state: it stores the answer to a query so reads can be faster.

Suppose `inventory(sku, quantity)` currently has `quantity = 7`. CDC might emit two complete row versions: `quantity = 10`, then `quantity = 7`. If each event replaces the previous full version under the same key, compaction can discard the first and still reconstruct the **current quantity**. But if the log contains business events `Received(10)` and then `Sold(3)`, both explain why the quantity became 7. Removing the first event loses the receipt history; the second does not replace it.

This distinction also determines what can be recovered after a failure. If a local database replica or index is lost, a compacted change log can still rebuild current state when it retains the latest complete version for each key, including the deletion information needed. It cannot restore older versions that compaction removed; rebuilding the full history requires another source that retained every transition.

An immutable log is useful for tracing or correcting bad data: instead of silently erasing an old transaction, a system can append a correcting change so the history shows what happened. In return, the log can grow and data deletion can become harder; a CDC change log with retention or compaction is not automatically a complete audit record. Before using a log to rebuild data, decide whether the requirement is to recover **the latest state** or preserve **every transition and its reason**.

## Check your understanding

A consumer has been stopped longer than the log-retention period. Why is it unsafe to restart at the newest position? Compare a destination that is a rebuildable index with one that must preserve every change over time.

**Explanation:** Starting at the newest position skips changes made while the consumer was stopped, so the destination may silently be wrong. If the destination is only a copy of current state, take a new consistent snapshot, tie it to the corresponding log position, and apply changes after that boundary. If every transition or business reason matters, a current snapshot cannot restore the missing history; a separate event or audit log must have retained it under an appropriate policy. A CDC position only tells you how far the consumer has read in the log that still exists.

## Read next

- [How does a database keep derived data correct?](/en/notes/database/materialized-views-and-incremental-maintenance/)
- [Changing a schema while data is still being read and written](/en/notes/database/schema-migrations-backfills-and-rolling-upgrades/)
- [Transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/)

## References

- Designing Data-Intensive Applications, 2nd Edition, Chapter 1, “Systems of Record and Derived Data,” PDF pp.34–35; Chapter 3, “Event Sourcing and CQRS,” PDF pp.125–128; Chapter 12, “Databases and Streams,” “Keeping Systems in Sync,” “Change Data Capture,” “Initial snapshot,” “CDC versus event sourcing,” “Change Data Capture and Database Schemas,” and “State, Streams, and Immutability,” PDF pp.524–536; database replicas rebuilt from a compacted change stream, PDF p.553.
- The same book, Chapter 13, “Composing Data Storage Technologies,” PDF p.571: indexes, materialized views, and replication logs as database structures with distinct roles.
- [PostgreSQL 18: Logical Decoding Concepts](https://www.postgresql.org/docs/18/logicaldecoding-explanation.html), [logical replication subscription](https://www.postgresql.org/docs/18/logical-replication-subscription.html), [logical replication restrictions](https://www.postgresql.org/docs/18/logical-replication-restrictions.html), [publication and replica identity](https://www.postgresql.org/docs/18/logical-replication-publication.html), [large transactions in logical decoding](https://www.postgresql.org/docs/18/logicaldecoding-streaming.html), [replication slot status](https://www.postgresql.org/docs/18/view-pg-replication-slots.html), [WAL retention limits](https://www.postgresql.org/docs/18/runtime-config-replication.html).
- [MySQL 8.4: Binary Log](https://dev.mysql.com/doc/refman/8.4/en/binary-log.html), [binary log format](https://dev.mysql.com/doc/refman/8.4/en/binary-log-setting.html), [binary log retention and options](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html), [purging binary logs](https://dev.mysql.com/doc/refman/8.4/en/purge-binary-logs.html), [replication and transaction logging](https://dev.mysql.com/doc/refman/8.4/en/replication-features-transactions.html).
