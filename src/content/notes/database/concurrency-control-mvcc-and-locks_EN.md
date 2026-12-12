---
title: "Database Concurrency: MVCC, Locks, and Deadlocks"
category: "Database"
description: "Follow two transactions touching the same data to distinguish isolation, MVCC, locks, and latches; learn how deadlocks form and how databases handle them."
updated: 2026-11-06
translationKey: "database/concurrency-control-mvcc-and-locks"
---

Two customers try to buy the last chair. Both read a quantity of 1, both subtract 1, and the system records two orders. Each SQL statement may succeed even though the combined result violates a business rule. A database needs concurrency control to decide which changes transactions can see, which transactions must wait, and which execution schedules may commit.

## Which execution schedule can a transaction see?

If transactions ran one at a time in a fixed order, the result would be a **serial schedule**. Real databases interleave operations to use CPU, I/O, and multiple connections efficiently. Isolation limits which interleavings are allowed according to the product's guarantees.

Common anomalies include:

- **Dirty read**: reading another transaction's uncommitted change; if that transaction rolls back, the value never became committed data.
- **Non-repeatable read**: reading the same row twice and seeing a different value after another transaction commits an update.
- **Phantom**: repeating a predicate query and seeing the matching row set change because another transaction inserted or deleted rows.
- **Lost update**: two transactions read an old value and write separate results, so the later write erases the earlier effect.
- **Dirty write**: one transaction overwrites another transaction's uncommitted value. If the first transaction rolls back, the database must recover a value that the second transaction already used; DBMSs generally prevent dirty writes.
- **Write skew**: two transactions read different rows but rely on one overall condition; each changes a separate row and together they make the condition false.

An isolation-level name is not enough to infer every behavior. SQL standards describe levels through phenomena, while a DBMS may use snapshots, locks, or other mechanisms. PostgreSQL, for example, treats Read Uncommitted as Read Committed and its Repeatable Read prevents phantoms; MySQL InnoDB has its own snapshot and range-lock behavior. Read the guarantees of the actual engine, such as [PostgreSQL isolation](https://www.postgresql.org/docs/18/transaction-iso.html) and [InnoDB isolation](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html).

## MVCC keeps multiple versions so readers can use snapshots

**Multiversion Concurrency Control (MVCC)** keeps enough information about several versions of a row for each transaction to read the version that belongs to its snapshot. The database uses transaction start and commit state to decide which version is visible, instead of always making readers and writers wait on the same data.

Suppose `quantity` starts at 4. Transaction A begins and receives snapshot S1. B then changes the quantity to 3 and commits. A still reads the version whose value is 4; transaction C, which starts after B commits, reads 3.

| Version | When it appears | A with snapshot S1 | C starts after B commits |
| --- | --- | --- | --- |
| `quantity = 4` | Committed before A begins | Visible | No longer the current version |
| `quantity = 3` | B writes after A begins, then commits | Not yet visible | Visible |

~~~mermaid
sequenceDiagram
    participant A as Transaction A
    participant B as Transaction B
    participant C as Transaction C
    Note over A: Begins and keeps snapshot S1
    B->>B: Write quantity = 3
    B->>B: COMMIT
    A->>A: Read version quantity = 4
    C->>C: Begins after commit and sees quantity = 3
~~~

To choose a version, the database needs to know which transaction created it and which transaction replaced or deleted it; a snapshot checks the commit visibility of those transactions. So “the version with the latest sequence number” is not always the visible version. PostgreSQL stores creation/deletion metadata such as `xmin`/`xmax` on a tuple; each update creates a new tuple version. InnoDB records `DB_TRX_ID` and a roll pointer that can follow an undo record. This is internal metadata, not an application key. See [PostgreSQL system columns](https://www.postgresql.org/docs/18/ddl-system-columns.html).

A snapshot may be taken for each statement or kept for the whole transaction; that depends on the isolation level and engine. PostgreSQL 18 Read Committed takes a new snapshot for each statement, while Repeatable Read keeps the transaction snapshot. InnoDB also distinguishes consistent reads from locking reads: a snapshot `SELECT` does not by itself lock a row for a later update.

MVCC is a model for seeing data, not a promise that “there are no locks.” Two writers changing the same row still need coordination; DDL, explicit locks, and operations on physical structures may also wait. MVCC can be combined with locks, timestamp ordering, validation, or SSI.

How versions are stored is an engine detail:

| Engine | How it keeps version history | When it reclaims it |
| --- | --- | --- |
| PostgreSQL 18 | `UPDATE` and `DELETE` leave old heap tuples in place instead of removing them immediately. | `VACUUM` removes versions no transaction can still need; free space is normally reused inside the table rather than returned to the operating system. |
| InnoDB 8.4 | Undo logs keep the information needed for rollback and to reconstruct an earlier version for a consistent read. | Purge removes undo history and deleted records after no older snapshot needs them. |

## A snapshot decides which row version a reader can see

A common way to explain visibility is that each row version carries metadata identifying the transaction that created or deleted it. When a transaction begins, its snapshot records the other transactions still in progress. The database then ignores changes from transactions that were still running when the snapshot was created, ignores changes by transactions that started later even if they commit before the reader queries, and ignores all writes from aborted transactions. Changes committed before the snapshot are eligible to be seen. The rule applies to inserts and deletes: a row is visible only if its insert committed before the snapshot and no delete committed before the snapshot removed it.

This is a model for explaining visibility, not an identical internal algorithm across engines. PostgreSQL uses transaction IDs and tuple state; InnoDB relies on a read view and undo chain. Details such as ID wraparound, freezing, vacuum, and purge must be checked for the specific product. (DDIA 2, Ch. 8, PDF pp. 320–321.)

## Indexes and immutable trees must also support snapshots

In a database that keeps multiple row versions, an index entry may lead to an old or new version of a row. A query that uses the index still has to check which version is valid for its snapshot; when garbage collection removes a version that no transaction needs, the corresponding index entry must be cleaned up too. MVCC therefore affects both index reads and index-update costs. PostgreSQL can avoid some index rewrites when versions of the same row fit on the same heap page; some other engines store only the differences between versions instead of copying the whole row. These are implementation optimizations; they do not change the visibility rule.

Another approach uses an **immutable B-tree** with copy-on-write, as in the book’s CouchDB, Datomic, and LMDB examples. When a page changes, the engine creates new pages along the path from the leaf to the root, while sharing unchanged pages. Each new root represents a consistent snapshot; an older root can still serve readers without overwriting the pages they use. The cost is that every write creates more structure; the system needs compaction or garbage collection to reclaim pages no root references anymore. This is a different storage organization from traditional heap row versions. (DDIA 2, Ch. 8, PDF p. 322.)

A read transaction left open for a long time is more than an idle session: its old snapshot can keep versions that vacuum or purge is not yet allowed to reclaim. The result can be table bloat, growing undo history, and more cleanup work. PostgreSQL 18 describes vacuum's version reuse; InnoDB recommends committing read-only transactions too so undo history can be purged. See [PostgreSQL MVCC](https://www.postgresql.org/docs/18/mvcc-intro.html), [routine vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html), and [InnoDB multi-versioning](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html).

## Locks protect logical conflicts

A lock protects logical conflicts between transactions. The introductory model has two modes: several shared (S) locks can read the same object; an exclusive (X) lock conflicts with access that needs to modify or lock that object. This is a simplification: real engines may have more modes and lock granularities.

One lock-based implementation of Read Committed holds an exclusive row lock until the writing transaction commits or rolls back. To prevent dirty reads, a database can also hold shared locks until the writer finishes. A reader then waits when a writer holds a lock for a long time; that wait raises latency and can leave part of an application unresponsive even though the reader only wants to inspect data. MVCC lets many engines serve ordinary reads from an earlier committed version, but it does not mean every operation avoids locks. This is a trade-off of one implementation, not a requirement of every Read Committed implementation. (DDIA 2, Ch. 8, PDF p. 316.)

Do not infer that “a row lock blocks every SELECT.” In PostgreSQL 18, a row lock blocks writers or other transactions trying to lock the same row, but it does not block an ordinary `SELECT`. `SELECT ... FOR UPDATE` holds a row lock until the transaction ends; acquiring it may also write lock information to disk. InnoDB commonly locks the index records scanned by a locking read, `UPDATE`, or `DELETE`, so the access path and index can make the locked range wider than the final result set. See [PostgreSQL explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html) and [locks set by InnoDB statements](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html).

If transactions need several rows, lock order can create a deadlock:

1. A locks row 1.
2. B locks row 2.
3. A waits for row 2, held by B.
4. B waits for row 1, held by A.

A wait-for graph represents these relationships: an edge `T1 → T2` means T1 needs a resource held by T2. A cycle means neither side can make progress on its own.

~~~mermaid
flowchart LR
    T1[Transaction A] -->|waits for row 2| T2[Transaction B]
    T2 -->|waits for row 1| T1
~~~

The database breaks the cycle by aborting a victim; applications should not rely on which transaction will be chosen. A practical way to reduce deadlocks is to acquire multiple locks in the same order in every code path and keep transactions short. PostgreSQL 18 and InnoDB 8.4 normally detect deadlocks; a timeout is a different mechanism and does not prove that a deadlock occurred. With InnoDB, a deadlock rolls back the whole transaction, while the default lock-wait timeout rolls back only the statement that timed out. Handle the specific error at the rollback boundary documented by the engine.

When a deadlock rolls back a transaction and the operation is safe to retry, rerun the **entire** transaction with suitable limits and backoff. Retrying only the last statement may use changed data or omit earlier steps. The dedicated retries/idempotency note covers retry details and unknown commit outcomes.

Range locks can prevent inserts that would change a query result, but they can also make a valid insert wait. The next section distinguishes a logical predicate lock from the way an engine attaches locks to an index range.

## Predicate locks protect a query condition, including rows that do not exist yet

A row lock can be attached only to a row that has been found. But some business rules depend on a set defined by a condition, such as “room 12 has no booking from 10 to 11.” If no matching booking exists yet, locking the rows currently returned does not lock a booking that may be inserted later.

A **predicate lock** is associated with the query condition. If one transaction reads `room_id = 12` during that time range, another transaction inserting or changing a booking that would match the same condition must conflict with that lock. Locking only rows already returned cannot protect an empty result or future matching rows, so 2PL needs predicate locks (or equivalent range protection) to cover phantoms and provide serializability for predicate reads. Finding overlapping predicates can be expensive.

Checking every predicate lock against every write can be expensive. A database therefore often locks a wider index region than the exact condition: with a `room_id` index, it might lock all bookings for that room; with a time index, it might lock a time interval across several rooms. Every row that matches the original predicate falls within the protected region, but unrelated rows may also make a transaction wait. Without a suitable index, the database may have to lock the whole table: safe, but it blocks other writers. InnoDB 8.4 uses a record lock combined with a gap lock as a **next-key lock** to protect an index range; the access path determines how broad that range is. PostgreSQL Serializable uses SSI to record read/write conflicts without immediately making writers wait, instead of using a blocking range lock. (DDIA 2, Ch. 8, PDF p. 341.)

~~~sql
-- With no matching row, locking returned rows does not stop a phantom insert.
SELECT *
FROM bookings
WHERE room_id = 12
  AND start_time < TIMESTAMP '2026-10-27 11:00'
  AND end_time > TIMESTAMP '2026-10-27 10:00';
~~~

The question is not only “which rows were locked?” but also “which transaction could create a new row that changes this predicate's result?”

If the engine cannot protect the predicate directly, an application can pre-create one row per room/time slot and lock that row. The book calls this **materializing conflicts**: it turns a conflict with a row that could be inserted into a conflict over an existing lock row. Every write path must use the same mapping, and the approach can make the schema harder to maintain; it is usually a last resort when Serializable or predicate/range locking is unsuitable. (DDIA 2, Ch. 8, PDF p. 331.)

## Latches protect in-memory structures

A **latch** is usually a short-lived synchronization primitive that protects a shared memory structure, such as a buffer page or index node. Transaction locks usually protect logical meaning for longer and may remain held across SQL operations; latches protect a structure's integrity while a thread reads or modifies it.

| Mechanism | What it protects | Typical lifetime |
| --- | --- | --- |
| Transaction lock | A logical rule over a row, key, range, or predicate | May last until commit or abort |
| Latch | A page/node and pointers in an in-memory structure | Briefly, while a thread reads or changes the structure |

A transaction may hold a row lock while holding a latch on each page only for a short part of processing. A latch does not replace an isolation level; transaction locks alone also cannot stop two threads from corrupting a B-tree pointer if page access is not latched.

While searching a B-tree, a thread may latch a parent and then a child. If the child is safe and an operation cannot split changes upward, a technique such as latch crabbing may release the parent latch early. The safe rule depends on the operation and structure; releasing too early can let a reader follow an outdated pointer.

A B-link tree adds high keys and sibling links so a reader can move sideways during certain structural changes. This is a technique for reducing tight node locking, not a promise that updates need no coordination.

## OCC and PCC choose when to detect conflicts

**Pessimistic** and **optimistic** describe when a mechanism handles conflicts; they are not two names for “uses locks” and “does not use locks.” Pessimistic control detects or prevents a conflict while a transaction is running. Two-phase locking does that with locks and may make a transaction wait; timestamp ordering is another conservative approach that need not use locks, but may abort a transaction when the timestamp order is violated.

**Optimistic concurrency control (OCC)** lets a transaction run first, then checks during validation or commit whether its read and write sets conflict. If so, the transaction is rejected and must restart. OCC fits workloads where validation usually succeeds; when many transactions contend for the same data, discarded work and retries can reduce throughput.

MVCC, locks, and OCC are not mutually exclusive choices. A DBMS can use MVCC for snapshot reads, locks for write conflicts, latches for in-memory pages, and optimistic validation for Serializable isolation.

## Read a schedule to check serializability

A **schedule** is the order in which database operations actually run; pure computation that does not touch state is omitted. A schedule is serializable if its result is equivalent to some order that runs transactions one at a time. For conflict serializability, consider pairs of operations from different transactions on the same item where at least one is a write. Their conflict order creates an edge in a precedence graph: if `T1` acts before `T2` on an item, draw `T1 → T2`. An acyclic graph has an equivalent topological order; a cycle means the schedule is not conflict-serializable.

For example, `T1: read(x), write(x)` and `T2: read(x), write(x)` interleave as `r1(x), r2(x), w1(x), w2(x)`. The conflicts create both `T1 → T2` (r1 before w2) and `T2 → T1` (r2 before w1), so the graph has a cycle. Both may read an old value and write separate results, losing an update.

~~~mermaid
flowchart LR
    T1[Transaction 1] -->|reads before T2 writes| T2[Transaction 2]
    T2 -->|reads before T1 writes| T1
~~~

If a precedence graph has a cycle, that schedule is not **conflict-serializable**; if it is acyclic, a topological order gives an equivalent serial schedule under the conflicts. This is a useful test for common protocols, but conflict serializability is narrower than general behavioral equivalence.

Anomalies help reveal some bad schedules; serializability is the more general criterion. In many systems, snapshot isolation prevents two transactions from both committing an overwrite of the same version through first-committer-wins, but it can still permit write skew when they write different items. Therefore, “no dirty reads” or “each transaction reads a stable snapshot” does not prove that an application invariant is preserved.

## A single transaction thread can provide serializability by avoiding interleaving

The most direct way to get a serializable schedule is to run one transaction at a time on a single execution thread. Since no two transactions change state concurrently, the database does not need to detect transaction conflicts between them. This can work well when the active data fits in RAM, transactions are short and fast, and the write rate fits within one CPU core.

The trade-off is that one slow transaction can make every later transaction wait. If a client sends SQL statements over the network and waits for each result before sending the next, the single thread spends time waiting on round trips. Some designs therefore require a transaction to be one statement or submit all its logic to the database as a stored procedure, so its decisions do not pause between network exchanges. A transaction that waits for a person to confirm is a poor fit: while waiting, it occupies the execution path and may hold locks too long. Keep user interaction outside the transaction; when the user confirms, start a short transaction, reread the needed state, recheck the condition, and write.

The dataset can be divided into shards so that each shard has its own serial transaction thread and throughput can grow when each transaction touches only one shard. A stored procedure spanning multiple shards must coordinate the shards step by step, often running in lockstep and becoming much slower; such transactions may still be supported, but throughput becomes difficult to scale. Scalability therefore depends on whether the data layout and access pattern keep most transactions within one shard. This is a conditional design: the active data must fit in memory, transactions must be short, and write rate must fit one core or be shardable without frequent cross-shard transactions. A long read-only query can use a separate snapshot outside the write transaction queue, so it does not necessarily occupy the serial thread for the whole analysis.

Stored procedures reduce round trips but are not free. Code inside the database can be harder to deploy, debug, test, and monitor than code in a service; its language may be vendor-specific; a procedure that consumes CPU or memory or crashes can affect every client sharing the database; and untrusted code in a multitenant database creates a security risk. General-purpose languages and better tools can ease some of these problems, but do not remove the need to manage code and resource limits. DDIA 2 discusses these trade-offs in Ch.8 PDF pp.333–337.

The book’s examples use different environments: Java/Groovy in VoltDB, Java/Clojure in Datomic, Lua in Redis, and JavaScript in MongoDB. These are product examples, not a common stored-procedure standard. If a procedure is deterministic, replicas can apply the same ordered inputs and arrive at the same state, which is useful for state-machine replication. Current time, random numbers, and external effects must be controlled so replicas do not compute different results. (DDIA 2, Ch. 8, PDF pp. 335–336.)

## OCC has three phases and still needs a commit order

In OCC, a transaction runs a read phase in a private context, collecting read and write sets; validation checks whether overlapping transactions made the old read set stale or caused write conflicts; only then does a write phase publish the valid result. If validation fails, the transaction discards its context and starts again. When validation usually succeeds, OCC avoids long-held locks; under contention, retries and discarded work can reduce throughput.

Validation can compare a transaction with ones that have already committed or with transactions validating at the same time; whichever method is used, validation and publishing the write set must be ordered atomically. Otherwise, two transactions could both validate against old history and both pass.

OCC therefore does not mean “no locks or coordination”; it moves most conflict detection to the end of the transaction. This works best when validation usually succeeds; under high contention, an aborted transaction may have done substantial work before it must restart.

## SSI keeps snapshots but records conflicts instead of making transactions wait

Snapshot isolation lets two transactions read stable snapshots, but the earlier example of two on-call doctors shows that they can still change different rows and jointly break an invariant. **Serializable Snapshot Isolation (SSI)** keeps snapshot reads and tracks read/write dependencies that could make the result differ from every serial ordering.

SSI tracks dependencies in two directions. First, T43 may read an old version because T42 changed a row but had not committed when T43's snapshot was taken. If T42 commits later, T43 made its decision from stale data; when T43 tries to commit a write of its own, the database checks whether that stale read could participate in a nonserializable schedule. A read-only transaction cannot write a decision based on that premise, so a stale read alone is not enough reason to abort it. Second, after one transaction reads a row or predicate, another transaction may change data within that read range. The system records this dependency like a “tripwire”: it warns that the data may be stale without blocking the writer as 2PL predicate/range locks do.

When dependencies combine into a nonserializable schedule, the database aborts a transaction before both can commit an incorrect result. An index can help record which rows or ranges a transaction read; more precise tracking uses more metadata, while coarser tracking costs less but can conservatively abort transactions that would not actually form a cycle. SSI avoids the reader–writer blocking of 2PL, but still has monitoring cost and may require a transaction retry. If a transaction only increments a counter and never reads it to decide another write, the increments commute and can all be applied; if it reads the value and then writes elsewhere, SSI must consider that dependency.

PostgreSQL 18 implements Serializable with SSI on top of Repeatable Read: it monitors conditions that could produce an anomaly without adding blocking beyond Repeatable Read, but can still abort when it detects a possible serialization anomaly. A long read-only transaction does not make a write from a stale premise; it can wait for a safe “deferrable” snapshot before it begins, then read for a long time without holding writers back. A long read/write transaction has more opportunities to encounter new dependencies and abort. SSI can also distribute conflict detection across machines, rather than limiting all writes to one CPU core as actual serial execution does; the book gives FoundationDB as an example. The trade-off is that dependencies across shards must still be tracked, and the abort rate directly affects throughput. See [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html).

## Timestamp ordering and two-phase locking

Timestamp ordering gives each transaction a logical order. For every item, the system tracks the greatest timestamp that read it (`readTS`) and wrote it (`writeTS`). If an older transaction tries to read a value already written by a newer transaction, or to write a value already read by a newer transaction, it aborts so it does not violate timestamp order. An older write than `writeTS` may instead be discarded as obsolete under the **Thomas Write Rule**. An aborted transaction must restart with a new timestamp; reusing the old timestamp can guarantee another abort. This may abort many transactions, but it does not create wait cycles like a lock-based scheme.

**Two-phase locking (2PL)** has a growing phase that only acquires locks and a shrinking phase that only releases them; after the first release, no new lock can be acquired. In the basic model, a reader takes a shared lock (S), and multiple S locks can coexist; a writer needs an exclusive lock (X), which conflicts with other S and X locks. A transaction that already holds S may need to upgrade to X before writing. If two transactions both hold S and request an upgrade, each can wait for the other to release its lock, creating a deadlock. The two-phase rule supports conflict-serializable schedules, but does not by itself require every lock to be held until commit. **Strict 2PL** holds write locks until commit or abort so another transaction cannot read or overwrite uncommitted results; strong-strict/rigorous variants hold read locks to that boundary too. **Conservative 2PL** requires all locks before execution, avoiding waits partway through but possibly rejecting a transaction early and reducing concurrency.

With protocols that keep conflicting locks until a transaction ends, a reader can wait for a writer holding X, and a writer can wait for a reader holding S. A long query that scans and locks many rows — for example, some ways of running a backup, analysis, or a whole-table check — can leave writers queued for a long time. The waits make tail latency unstable and can slow other work; along with lock-management cost, this is why 2PL trades concurrency for ordering guarantees. Ordinary `SELECT` behavior still depends on the engine and isolation level: MVCC may serve it from a snapshot without taking a row lock.

2PL differs from **two-phase commit**: 2PL controls transaction conflicts inside a database; 2PC coordinates a commit decision among distributed participants. Deadlocks are often found with a wait-for graph; a cycle is a deadlock. A system may check periodically or whenever a new wait edge is added. A timeout is simple but may abort a slow transaction that is not deadlocked; conservative 2PL avoids waits partway through by not starting until all locks are available.

To prevent deadlocks based on transaction age, **wait-die** lets an older transaction wait for a younger one, while a younger transaction needing a lock held by an older one aborts. **Wound-wait** lets an older transaction abort a younger lock holder; a younger transaction may wait for an older one. Each rule forces wait edges in one age direction, preventing cycles; aborted transactions must retry, and timestamp/priority policy matters to avoid starvation.

## Reader-writer latches and latch crabbing on a tree

A reader-writer latch lets multiple threads hold a shared latch while reading a page; a writer needs an exclusive latch and waits for other readers/writers. When a page is only read, an exclusive latch would reduce concurrency without adding safety. Some primitives use blocking queues; for a very short critical section, a spin/queue lock may avoid a context switch but burns CPU during a long wait. The choice depends on hold time and contention.

An upgradeable latch starts in shared mode and changes to exclusive when a structural update becomes necessary. If two readers try to upgrade at once, they can wait on each other; implementations often allow one upgrader or make a thread release and retry. Upgrading reduces exclusive hold time for read paths, but needs a rule to prevent upgrade deadlocks.

With **latch crabbing**, a thread descends from the root, latches a child before releasing its parent. During insert, if the child is not full and a split cannot propagate upward, the parent latch can be released. During delete, if the child has enough keys to avoid underflow/merge, the parent can also be released. If a child may trigger a split/merge that reaches the parent, keep latches along the path to update the parent safely. Structural changes rarely reach the root, so the root may be latched optimistically; if a node splits during descent, the thread detects it through high keys/siblings and follows the pointer or retries.

A B-link tree uses high keys and sibling links so a search can move to the correct sibling when the parent pointer has not yet been updated after a split. A node may be in a half-split state: the new page and sibling link are published, while the parent separator is added later. The reader compares the search key with the high key; if it exceeds the boundary, it moves right and does not miss the key. This lets searches run during some structural modifications and avoids holding latches from leaf back to root longer than needed.

## Turn guarantees into a business rule

For the last chair, reading inventory and decrementing it in a later statement can race. One solution is a conditional update:

```sql
UPDATE inventory
SET quantity = quantity - 1
WHERE product_id = 17 AND quantity > 0;
```

The application checks how many rows were updated. If zero, the product is out of stock or does not exist. With several related tables, the remaining steps still need a suitable transaction. Depending on the requirement, the design may need constraints, row locks, stronger isolation, or serialization-failure retries.

Choose a mechanism after stating the invariant: “never sell more than the available quantity,” “at least one doctor remains on call,” or “an idempotency key is recorded only once.” Then construct an interleaving that could violate it, read the isolation semantics, and test how the actual database performs the operation.

## Check your understanding

**Does MVCC mean a writer never waits for a reader?** Do not generalize that far. Some reads and writes do not block each other, but other locks, DDL, vacuum, or resource limits can still cause waits.

**Does pessimistic control always use locks?** No. Timestamp ordering can detect an invalid order and abort instead of making a transaction wait for a lock.

**Is snapshot isolation the same as Serializable?** No. Stable snapshots can still allow write skew; SSI adds conflict tracking and may require a retry.

**Does a deadlock mean a transaction was written incorrectly?** Not necessarily. Each operation may be valid alone; the wait cycle forces the database to abort one side. Applications should treat deadlocks as a possible concurrency outcome and handle them by design.

**Can an application skip retries when Serializable is enabled?** No. Serializable may detect a schedule that is not equivalent to a serial order by aborting a transaction; the application must handle that result.

Reading: *Designing Data-Intensive Applications*, 2nd ed., Ch.8 PDF pp.317–324, p.331, and pp.332–346; *Database Internals*, Ch.5 PDF pp.165–187. Also compared [PostgreSQL 18: MVCC](https://www.postgresql.org/docs/18/mvcc-intro.html), [system columns](https://www.postgresql.org/docs/18/ddl-system-columns.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html), [vacuum](https://www.postgresql.org/docs/18/routine-vacuuming.html), and [MySQL 8.4: InnoDB MVCC](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html), [locking](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html), [locks by statement](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html), [deadlocks](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html), and [error handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html).
