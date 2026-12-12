---
title: "Changing a schema while data is still being read and written"
category: "Database"
tags: ["database", "schema", "migration", "backfill", "operations"]
description: "Follow a schema change across application versions, batched backfills, constraint checks, and the point when the old schema can be removed safely."
updated: 2026-10-27
translationKey: "database/schema-migrations-backfills-and-rolling-upgrades"
---

A table contains millions of users, and the service keeps reading and writing while we work. We want to replace `name` with `first_name` and `last_name`. If we rename the column first and then deploy new code, an old instance may still query `name` and fail. If we deploy the new code first, the database may not yet have the columns it needs.

There is another complication: a value written today may be read by an older instance a moment later, and rows written years ago may still be in the table. Code can be replaced in minutes; data does not disappear with it. A safe schema change must coordinate **the database structure, the stored data, and the versions of readers and writers**.

We will use splitting a name as a running example. To make the transformation traceable, temporarily assume every value has exactly two parts under the application’s rule, such as `Ada Lovelace`. Single-part names, middle names, compound family names, and language differences can make a real name split lossy. A production system must define its rule and storage model before running the migration.

## One database may serve several code versions

During a rolling deployment, some instances run new code while others still run the old version. We call the program that writes a value a **writer**, and the program that reads it a **reader**. An application often does both.

- **Backward compatibility**: a new reader can understand data written by an old writer.
- **Forward compatibility**: an old reader does not break when it encounters data written by a new writer.

A database may need both directions at once. It is accessed by several instances concurrently, and it also retains values written at different times and under different schema formats. A new reader often needs to understand old data. During deployment, an old reader may encounter new data once a new writer starts producing it.

“Schemaless” does not mean “without structure.” If the database does not check a structure when data is written, reading code still tends to assume which fields exist and what their types are. The difference is whether the database checks those assumptions explicitly or leaves them scattered across readers. An explicit schema can detect invalid data and check compatibility earlier; in return, schema changes must be deployed in order.

## A safe change takes several phases

A substantial change often follows **expand → backfill → validate → contract**. Each phase has a different purpose; a phase does not have to be a single deployment.

| Phase | Database and data | Allowed readers and writers | What must be true before continuing |
| --- | --- | --- | --- |
| Expand | Add nullable new columns; keep `name` | Old code still reads/writes `name`; new bridge code still reads `name` and writes both representations | DDL has completed; the expanded schema works with old code |
| Drain old writers | Keep the old column; backfill may not have started | Only versions that keep both representations synchronized remain | No process, worker, or script still writes only `name` |
| Backfill | Recompute new values from `name` in resumable batches | Readers may still use `name`; new writers update old and new columns in one transaction | No mismatched rows remain; backfill is serialized safely with live writes |
| Validate and move readers | Check data, then enable appropriate constraints | New readers use the new columns; writers keep the old column during the rollback window | New columns are complete, valid under the chosen rule, and protected by the database where needed |
| Contract | Remove the old read/write path, then drop `name` later | Only code that supports the new schema may run | No code depends on the old schema; direct rollback to old code is no longer available |

### Expand first so both schema versions can coexist

Add the new columns without removing the old one:

```sql
ALTER TABLE users
  ADD COLUMN first_name text,
  ADD COLUMN last_name text;
```

After this step, old rows still have `name`; the two new columns are usually `NULL`. While old writers are still running, bridge code should keep reading `name` but write `name`, `first_name`, and `last_name` in one transaction. Switch readers to the new columns only after old writers have been drained and the backfill is complete.

While both application versions run, an old writer updates only `name`, while the bridge version writes both representations. Therefore, **the new columns are not yet complete for every row**. A fallback that checks only whether a new column is `NULL` is not enough: an old writer can update `name` on a row that was already dual-written, leaving a non-NULL but stale new value. Keep readers on `name` while old writers are active unless a trigger or version-aware mechanism detects and synchronizes old writes.

Keeping both forms needs a rule for what happens when they disagree: for example, one transaction updates all three columns; every write path has been inventoried; and old processes have been stopped or given a database-level compatibility mechanism. Two independent requests are not equivalent to one transaction: the first may succeed and the second may fail, leaving inconsistent representations.

### Coordinate the backfill with live writes

A backfill reads old rows and fills in new values. Do not assume one enormous `UPDATE` is harmless under load. On a large table, it may rewrite much data, add I/O pressure, hold row locks for too long, grow logs, or affect replicas. A backfill job commonly divides work by a stable key, records a checkpoint, limits batch size, and monitors database load.

Batching alone does not prevent a race. Suppose row 42 contains `name = 'Ada Lovelace'` and both new fields are `NULL`:

1. The backfill reads the old name and computes `Ada`, `Lovelace`.
2. The user changes the name to `Grace Hopper`; the new application updates all three columns.
3. The backfill writes its old result into the two new columns.

Now `name = 'Grace Hopper'`, but the new columns contain Ada. If the application later switches readers to the new columns, the backfill has moved the data backward.

For this design, start the backfill only after every old writer that knows only `name` has been stopped. Remaining writers atomically update both representations in one transaction. The backfill recomputes the new columns from the current `name` for **every row in range**, including rows where the new fields are already populated: an old writer may have changed `name` after bridge code wrote both forms, leaving non-NULL but stale new values. Filling only `NULL` values would miss those rows.

The SQL statement reads `name` in the same `UPDATE`, instead of holding a value read long ago in the client and sending it back later:

```sql
UPDATE users
SET first_name = split_part(name, ' ', 1),
    last_name  = split_part(name, ' ', 2)
WHERE id > :last_id
  AND id <= :high_water_mark;
```

`split_part` is PostgreSQL syntax here, and only illustrates the assumed two-part naming rule. MySQL uses a different function; more importantly, the business rule must be defined first. `:last_id` is the previous batch checkpoint; `:high_water_mark` bounds the set of rows to migrate so the worker can finish a finite range; the colon-prefixed names are illustrative bind parameters, and the actual syntax depends on the driver. Set this mark only after draining old writers and their transactions; if a transaction has allocated an ID but has not committed, a sequential scan may pass that ID before the row becomes visible. After the batches, run a final check for rows in the migration set whose new columns are still `NULL` or disagree with `name` under the migration rule. If keys are not monotonically increasing or rows can be inserted behind the mark, define the scan set with an appropriate snapshot/cursor and rely on the final check, not only on `high_water_mark`. New rows beyond the mark must be fully written by the new application.

The operation can be retried because it recomputes the new columns from the current `name` instead of sending a stale value computed in the client. The database serializes updates to the same row: if the backfill writes first, the new writer later writes all three columns from its newer value. If the new writer goes first, the backfill `UPDATE` must compute from the current row under that engine's semantics. This works only after **every old writer that updates only `name` has been drained** and remaining writers always keep both representations consistent. Verify concurrent-update and isolation behavior on the engine and version you use; if the engine does not provide the needed ordering, use a version check/compare-and-set to reject stale work. The SQL example does not replace checking the exact semantics.

For multiple systems or data that cannot be transformed with one SQL statement, use a version column, update timestamp, or optimistic compare-and-set if appropriate. Whichever method you choose, its update condition must prove that a result computed from an old version cannot replace a newer one. Repeated scans are not sufficient evidence while old writers are still active.

## Validate before switching the read source

Finishing a loop over all IDs does not prove the data is correct. Before moving readers, check at least:

- How many rows still have `first_name` or `last_name` as `NULL` in the set that must have a value?
- Are there rows with only one new field populated, or new values that are older than `name`?
- Under the chosen transformation rule, how many new pairs disagree with `name`?
- Are there empty names, unusual whitespace, single-part names, or characters that need a special rule?
- Do any new unique, foreign-key, or check constraints fail on existing data?
- Are processing time, locks, log volume, and replica lag within operational limits?

Distinguish “the scan finished” from “the result is correct.” If valid exceptions exist, document how to classify and handle them; do not erase exceptions just to make a verification query return zero.

A constraint is a guard for **current and future transactions**, not a tool that repairs old rows. Clean the data first, then validate the constraint. PostgreSQL lets you add some `CHECK` or foreign-key constraints as `NOT VALID`, then run `VALIDATE CONSTRAINT` to check old data while new rows remain constrained. This can reduce the time spent holding a strong lock, but validation still reads the data. For a unique constraint, you can build a unique index with `CREATE UNIQUE INDEX CONCURRENTLY` and then attach it as a constraint. A concurrent build may take longer, increase I/O, wait for old transactions, and leave an `INVALID` index if it fails. Uniqueness enforcement can also affect concurrent writes before the index is marked valid. Resolve the failed index before retrying.

After the data and constraints pass, roll out the new reader to groups of instances, monitor errors, and compare results. During the rollback window, writers can continue maintaining `name` alongside the two new columns. Stop dual writes only after this window, then run contract as a separate phase.

## “Online DDL” can still slow the system or wait

The word *online* describes which concurrent access an operation supports; it does not guarantee that the operation is free or has no waiting period. The result depends on the change, engine, version, configuration, table size, and active transactions.

| System and operation | What to plan for |
| --- | --- |
| PostgreSQL 18 `ALTER TABLE` | Most `ALTER TABLE` forms take `ACCESS EXCLUSIVE` unless the documentation for that form says otherwise. Adding a column with a non-volatile default may only change metadata; a volatile default or type change normally rewrites the table and indexes and can temporarily require up to twice the space. Adding a constraint may scan the table; `NOT VALID` followed by `VALIDATE CONSTRAINT` changes when that scan happens and the lock level. |
| PostgreSQL 18 index creation | `CREATE INDEX CONCURRENTLY` allows DML to continue, but scans the table twice, waits for some transactions, and adds CPU/I/O load. It cannot run inside a transaction block; a failure can leave an `INVALID` index. |
| MySQL 8.4 InnoDB | Different changes may support `INSTANT`, `INPLACE`, or `COPY`. `INPLACE` does not mean the table is not rebuilt; for example, changing a column type may require a copy. You can specify `ALGORITHM`/`LOCK` so a statement fails if it cannot meet the expected level instead of silently accepting a heavier method. Some operations record concurrent DML in an online log and apply it later; applying that log can still encounter a duplicate-key error. Long rebuilds can add load, make rollback expensive, and cause replica lag; not every operation can be paused or throttled. |
| MySQL 8.4 metadata locks | Online DDL still needs metadata locks when it starts or commits the new definition. A long transaction holding a metadata lock can make DDL wait; a pending exclusive request can also make later accesses queue. Check transactions and lock waits, not just the status of the `ALTER` statement. |

Before running on production, verify the exact operation on the exact engine and version, read the support matrix, estimate temporary space, rehearse on a representative copy, set an appropriate timeout, and monitor locks, CPU/I/O, log volume, replica lag, and application errors. A small rehearsal helps identify the operation type; it does not predict the duration on a large table or under real load.

## Rollback has limits; a forward fix may be safer

During expand, application rollback is usually still simple because the old column and data remain. After readers switch to `first_name` and `last_name`, an old release may still work if writers keep `name` accurate.

After dual writes stop or `name` is removed, old code may fail to start or may read stale data. Also, splitting a name string can lose information; the original value may not be reconstructible by joining the two new fields. Reverting code does not undo a lossy data transformation.

Set a **rollback boundary** before contract: preserve old data, keep a recoverable backup, and check that all new writes remain readable by the old version. Past that boundary, rollback may require restoring data or schema; in many cases, a forward fix—continuing on the new schema—is safer than reintroducing old code. The right choice depends on data reversibility, backup retention, and the release process.

## Check your understanding

Suppose the worker reads row 420’s `name` and computes Ada/Lovelace in the application. Before the worker writes the result, the new application changes the name to Grace Hopper and updates all three columns. Why should the worker not blindly write its precomputed pair?

**Answer:** Ada/Lovelace was computed from an old state. If it writes unconditionally, the worker can overwrite the Grace/Hopper pair that was just stored. The sample `UPDATE` computes from `name` in the statement itself: if it runs first, the new writer then writes all three columns; if the new writer goes first, the backfill must recompute from the current row under that engine's semantics. If the worker must send a value computed in the application, it needs an expected version or old value in its update condition, then must recompute when that condition no longer matches. Either approach requires old writers to be drained and remaining writers to update all related columns in the same transaction.

After `name` has been dropped, can we roll back by deploying the old binary again? **Do not assume so.** The old binary still needs the dropped column, and the new data may not transform back exactly. Keep the schema compatible during the rollback window or use a forward fix/data restore plan.

## Read next

- [Schema as a contract between writer and reader](/en/notes/database/schema-compatibility-protobuf-and-avro/)
- [Relational, document, key-value, and graph data models](/en/notes/database/data-models-relational-document-key-value-and-graph/)
- [Transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/)

## Sources

- Designing Data-Intensive Applications, 2nd Edition, Chapter 3, “Schema flexibility in the document model,” PDF pp.104–106.
- Designing Data-Intensive Applications, 2nd Edition, Chapter 5, “The Merits of Schemas” and “Dataflow Through Databases,” PDF pp.202–203.
- [PostgreSQL 18: `ALTER TABLE`](https://www.postgresql.org/docs/18/sql-altertable.html), [concurrent index creation](https://www.postgresql.org/docs/18/sql-createindex.html).
- MySQL 8.4 Reference Manual: [InnoDB Online DDL](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl.html), [operation matrix](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html), [performance and concurrency](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-performance.html), [limitations](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-limitations.html), [metadata locking](https://dev.mysql.com/doc/refman/8.4/en/metadata-locking.html).
