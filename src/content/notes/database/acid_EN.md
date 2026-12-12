---
title: "ACID: what does a transaction protect?"
category: "Database"
tags: ["database", "transaction", "acid", "consistency"]
description: "Follow a bank transfer to understand transaction boundaries, ACID guarantees, the failures they handle, and what the application still owns."
updated: 2026-11-05
translationKey: "database/acid"
---

A transfer of 100 units from A to B needs at least two changes: subtract from the sender and add to the recipient. If the process stops after the subtraction, the remaining data tells the wrong story: the money left A but never reached B.

A transaction groups the operations for one piece of work so the application can commit or abort them. ACID describes four kinds of guarantees around that unit: atomicity, consistency, isolation, and durability. They do not replace one another, and the letters do not know which business outcome is correct.

The failures that make this boundary useful are not limited to a failed SQL statement. The database can stop in the middle of a write; the application can crash between two steps; the network can disconnect; two clients can overwrite each other's updates, or a read can observe an unfinished state. Without a transaction, the application must account for each failure result and interleaving itself. A transaction groups database work behind one commit-or-abort boundary; business invariants and effects outside the database still need their own handling.

## A transaction creates a boundary for one piece of work

Suppose A has 500, B has 200, and this example requires the total to remain 700. The initial state is (500, 200); the desired committed state is (400, 300).

~~~sql
BEGIN;

UPDATE accounts
SET balance = balance - 100
WHERE id = 1 AND balance >= 100;

-- The application checks that exactly one account was updated.
-- Otherwise, abort instead of continuing.
UPDATE accounts
SET balance = balance + 100
WHERE id = 2;

-- The application must also confirm the recipient exists.
COMMIT;
~~~

`BEGIN` opens a transaction; commands on the same session/connection belong to its boundary; `COMMIT` asks the database to confirm all its changes; `ROLLBACK` asks it to discard changes that have not committed. Real payment SQL needs business rules, checks on each command’s outcome, and duplicate-request handling. This fragment illustrates the boundary, not production payment code.

In PostgreSQL, if you omit `BEGIN`, each statement still runs in its own implicit transaction and commits if successful. A client library may manage transactions automatically, so understand whether your driver uses autocommit or opens a transaction for you. A successful `UPDATE` does not prove that the entire business operation succeeded. PostgreSQL also supports `SAVEPOINT` to mark a point and roll back only later changes; the outer transaction remains open, and uncommitted changes are still invisible to other sessions.

A transaction boundary also does not mean every piece of state in the system can be rolled back. In PostgreSQL, for example, sequence values (`nextval`, often used through `serial`) become visible immediately and are not returned when a transaction rolls back. Gaps in generated IDs are therefore normal; a sequence is not a counter for consecutive business transactions.

The table follows both the state inside the transaction and what another session is allowed to see. The last column assumes an isolation level that does not allow dirty reads.

| Time | A | B | Committed state visible to another transaction |
| --- | ---: | ---: | --- |
| Before the transaction | 500 | 200 | (500, 200) |
| After debiting A, before commit | 400 | 200 | (500, 200) |
| After crediting B, before commit | 400 | 300 | (500, 200) |
| Successful commit | 400 | 300 | (400, 300) |
| Error followed by rollback | 500 | 200 | (500, 200) |

~~~mermaid
flowchart LR
  S0["Committed: A=500, B=200"] --> B["BEGIN"]
  B --> D["Debit A: 400, 200<br/>uncommitted"]
  D --> C["Credit B: 400, 300<br/>uncommitted"]
  C --> M["COMMIT succeeds"]
  M --> S1["New state: A=400, B=300"]
  D -. "failure before commit" .-> R["ROLLBACK: discard both changes"]
  R --> S0
~~~

A transaction can temporarily pass through an intermediate state while it runs. What matters is that a failure must not turn a partial state into a committed outcome, and another transaction must not see that partial state when the configured isolation level forbids it.

## Atomicity and isolation solve different problems

Atomicity means **finish all of the work or leave none of it committed**. If the database processes the debit and then hits an error before the credit, the transaction must abort and discard the debit. Failures may come from a stopped process, a lost connection, a full disk, or a violated constraint. Without atomicity, the application would have to discover how far each part succeeded before deciding what to repair.

Isolation is about **what concurrent transactions may see and how they may interfere**. If one transaction has debited A but not yet credited B, another transaction must not see that partial state when its isolation level forbids dirty reads. Atomicity concerns the final outcome after failure; isolation concerns schedules and visibility while multiple clients work.

The phrase “atomic operation” is also used in multithreaded programming for a read-modify-write that cannot be interrupted. That is not the definition of A in ACID. In ACID, atomicity mainly concerns rolling back a group of writes when work fails; conflicts among concurrently running transactions belong to I.

## Consistency is the set of invariants the work must preserve

In ACID, consistency does not mean the database guesses which data is “reasonable.” It means that if the starting state satisfies the application’s invariants and the transaction is written to preserve them, then the committed state should satisfy them too. For the transfer, an invariant might require the two balances to keep the same total; if overdrafts are forbidden, each balance must also stay non-negative.

In the example, right after debiting A, the sum of the two balances temporarily becomes 600; that is an intermediate state inside the transaction. The transaction must credit B before commit or roll back to the starting state. An invariant must therefore hold at the commit boundary, even though some invariants may be temporarily false between statements.

Some invariants can be declared for the database to check:

- `PRIMARY KEY` and `UNIQUE` prevent identifiers or values that must be unique from being duplicated.
- `FOREIGN KEY` keeps references between rows valid.
- `CHECK` restricts values in one row, such as `balance >= 0`.
- Triggers or transaction logic may be needed for more complex rules.

If the application passes the wrong recipient ID, both commands may succeed and the total may still be 700 while the wrong person receives the money. If the rule “the recipient must belong to the current account owner” has not been modeled or checked, the database cannot detect it. C in ACID depends on explicit invariants, declared constraints, and correct transaction code.

The word *consistency* is used in several other ways, so identify the question being discussed:

| Context | What “consistency” usually refers to |
| --- | --- |
| ACID | Database state is valid under the application’s invariants |
| Replicas | How copies observe and receive updates; eventual consistency concerns convergence delay |
| Consistent snapshot | A snapshot corresponding to one point in time and compatible write ordering |
| Consistent hashing | How keys are assigned to nodes as nodes are added or removed |
| CAP | “Consistency” is commonly used to mean linearizability |

Do not infer ACID consistency from “eventually consistent,” or infer linearizability from a product saying “ACID.” BASE is commonly expanded as “basically available, soft state, eventual consistency,” but it is even more vague and is not a precise technical contract. The terms can intersect in real systems but answer different questions.

## Isolation defines the interference allowed between transactions

A database can have many clients running at once. If two requests both read a counter at 42, each adds 1, and each writes 43, the final result is 43 instead of 44: one update was lost. Each individual statement may be valid; the problem is the read-modify-write schedule of the two transactions.

The strongest reference concept in textbooks is **serializability**: the result of committed transactions is equivalent to some valid order in which they ran one at a time. This does not require the database to lock the whole system and literally run each transaction in sequence; an engine can let them run concurrently, detect conflicts, or abort one transaction.

To increase concurrency and reduce cost, many systems offer levels weaker than serializable. Names such as Read Committed, Repeatable Read, and Serializable are a starting point, not enough to predict behavior. The SQL standard defines minimum anomalies each level must prevent; an engine may provide stronger guarantees or use a different implementation. For example, PostgreSQL 18 treats Read Uncommitted as Read Committed, and PostgreSQL Repeatable Read also prevents phantom reads. The next note will trace individual transaction schedules to show these differences.

A database-side counter increment or conditional update can prevent some lost updates on one row. It does not automatically protect an invariant spanning several rows. If a business rule involves multiple accounts, choose a transaction boundary and isolation/control that covers the entire rule. To distinguish interleaved requests from a data race in memory, see [Data races](/en/notes/fundamentals/concurrency_race/).

## Durability depends on configuration and the failure model

Durability means that after the database acknowledges commit under its configured guarantees, it can recover those changes within the failures that configuration promises to handle. On one node, the database usually writes a WAL or equivalent log to durable storage before reporting success. After a crash, the log can restore the state even if data pages were not fully written yet.

In PostgreSQL 18, a normal synchronous commit waits for WAL to be flushed before returning success. The asynchronous commit option can reply sooner, before WAL reaches storage; if a crash happens in that window, the latest transactions may be lost. PostgreSQL recovers through the last flushed WAL record, so this risks losing the latest commits rather than arbitrarily corrupting the database as disabling `fsync` could. This is a PostgreSQL-specific trade-off, not the general definition for every database. On one node, the database usually asks the OS to flush the log to nonvolatile storage, often through a mechanism such as `fsync`; the guarantee also depends on the OS, filesystem, and device honoring that flush. Checksums can detect some forms of corruption, but cannot replace recovery from a log or backup.

In a replicated system, durability also depends on which replicas, if any, the commit waits for; asynchronous replication may not yet have a copy of the most recent writes. Replicas can help keep a service available when a node fails, but they do not replace backups: correlated failures or a bad write can spread to multiple copies.

No single technique provides perfect durability. Disks can fail, firmware or filesystems can have bugs, power loss can affect multiple nodes together, and backups can fail or already contain corrupted data. WAL, checksums, replicas, and backups reduce different risks; understand them with the failure model instead of calling one copy “impossible to lose.”

If the client connection drops just after sending `COMMIT`, the database may have committed while the response never reached the client. This is an **unknown outcome from the client’s perspective**, not automatically an abort. The application needs a way to look up the result or prevent duplicate processing; a later note covers retry and idempotency in depth.

## One object and multiple objects need different scopes

A storage engine usually protects operations on a single object too. If a long JSON value is being written when the connection is interrupted, the application should not receive half the JSON as a valid value. If a client reads during a write, it should not see half the old value spliced together with half the new one. Recovery logs and locks/versions are among the mechanisms that can provide these guarantees, depending on the engine.

Atomic increments and conditional writes are also useful for one object. They can combine a read-modify-write or only write if the current value still meets a condition. But they are not multi-object transactions: an atomic update to account A does not make an update to account B succeed with it.

A multi-object transaction is useful when several records must all be correct or all remain unchanged:

- Account A is debited and B is credited as one transfer.
- A new email is inserted at the same time as an unread counter is updated; if only one side changes, the mailbox and count disagree.
- A new row references a customer through a foreign key.
- Denormalized data and secondary indexes are updated along with the source row.

A `multi_put` API that writes several keys does not necessarily have transaction semantics; it may write some keys and fail on another. Check the guarantee for the specific operation, object scope, and configuration. In relational databases, `BEGIN`/`COMMIT` usually define a group of statements on the same session; other databases may limit transactions to a document or a group of records.

## Read ACID as a concrete contract

Transactions were created to simplify how applications handle failures and concurrency: instead of reconnecting individual pieces after every error, the application can ask the database to commit or abort one unit of work. That has costs, and not every workload needs the same guarantees; reducing scope or weakening guarantees can improve performance/availability but makes the application’s error handling more complex.

The history of “NoSQL dropped transactions, NewSQL scaled transactions” is not a strict divide. Some systems narrowed transaction scope while prioritizing data models, replication, or sharding; other sharded systems combined sharding with consensus to provide ACID at scale. That shows transactions do not automatically make a system unscalable, but it does not mean every workload is free or every database supports the same boundary.

Before depending on the ACID label, ask:

1. Which statements, objects, or partitions are inside the transaction?
2. Which business invariants does the database check, and which does the application preserve?
3. Which schedules does the actual isolation level allow? How does the database report conflicts?
4. Does “commit succeeded” mean the log was flushed or a replica acknowledged it, and which failures are covered?
5. Is the result a definite abort, a successful commit, or unknown to the client?

Those answers form a contract the application can use. The ACID label alone does not answer them.

## Put the transaction topics together

A transaction is an abstraction that keeps an application from having to handle every intersection of hardware faults, process failures, and concurrent operations by itself. When a failure occurs within the database's controlled boundary, many partial outcomes can become an abort; the application can retry safely when appropriate. A simple operation on one record may not need a transaction. When a unit of work touches several records, indexes, constraints, or decisions based on earlier reads, transactions reduce the number of failure cases the application must handle alone.

Isolation levels prevent only some anomalies. If an invariant must survive every allowed execution schedule, serializable isolation is the strongest level discussed in this chapter; a database can implement it through serial execution, two-phase locking, or SSI, each with its own costs and conditions. See [anomalies by isolation level](../isolation-levels-and-concurrency-anomalies/) to learn what can slip through, then [MVCC and locks](../concurrency-control-mvcc-and-locks/) for how an engine detects or prevents conflicts.

When a transaction spans nodes, 2PC helps participants agree on commit or abort, but it is sensitive to coordinator failures and can leave participants waiting. This scope is useful when the shards belong to one database; coordinating different storage technologies through XA and external control logic adds failure modes. For some request flows, storing a request ID and its effect in each database transaction, then retrying idempotently, can avoid atomic commit across systems. The details are in [distributed transaction protocols](../distributed-transaction-protocols/) and [retries/idempotency](../transaction-retries-and-idempotency/).

The chapter's examples use a relational data model, but transactions are not limited to one data model. For each database, check which objects or partitions its transactions cover and what it actually promises about atomicity, isolation, and durability under failure.

## Check your understanding

- An error occurs after debiting A but before crediting B. Which guarantee must discard the uncommitted debit? Atomicity.
- Another transaction reads A=400, B=200 before commit. Which property is involved? Isolation; atomicity concerns commit/abort on failure.
- If the total remains 700 but the code credits the wrong recipient, does ACID repair it? No. The invariant and business logic must be stated, checked, and correctly implemented.
- PostgreSQL acknowledges asynchronous commit and crashes before WAL is flushed. What may happen? Some of the latest transactions can be lost; the faster mode relaxed durability for a short window.
- Does rolling back SQL after sending an email unsend the email? No. It is outside the database transaction boundary.
- Does `multi_put` guarantee that multiple keys are updated as one transaction? Not necessarily; check the promise of the specific API and object scope.

---

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 8, PDF pp.301–311: the chapter's opening failure examples, transaction goals, ACID, fault handling, durability trade-offs, single-object/multi-object operations, and why changes are grouped; pp.359–361: transactions as a fault-abstraction layer, isolation/anomalies, serializability implementations, distributed commit, and applicability across data models. Detailed weak isolation starts on p.312 and belongs to the next note.
- [PostgreSQL 18: Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html): transaction blocks, commit/rollback, autocommit, and savepoints.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): anomaly definitions and the difference between the standard levels and PostgreSQL behavior.
- [PostgreSQL 18: Asynchronous Commit](https://www.postgresql.org/docs/18/wal-async-commit.html): WAL flush, acknowledgment timing, and risk of losing recent commits.
- [PostgreSQL 18: Reliability](https://www.postgresql.org/docs/18/wal-reliability.html): cache layers between the application and storage device, flush requirements, and checksum/recovery limits.

---
