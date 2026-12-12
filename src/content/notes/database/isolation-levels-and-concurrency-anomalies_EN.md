---
title: "How can concurrent transactions produce wrong data?"
category: "Database"
tags: ["database", "transaction", "isolation", "concurrency", "mvcc"]
description: "Trace interleaved reads and writes to understand dirty reads, read skew, lost updates, phantoms, and write skew, then compare isolation levels in PostgreSQL and MySQL."
updated: 2026-11-05
translationKey: "database/isolation-levels-and-concurrency-anomalies"
---

A transaction can group several changes into one commit. When two transactions overlap, however, the database must decide which version each one can see and when a write must wait. A small change in read/write order can make two pieces of code look reasonable on their own while producing a wrong result together.

We will follow a few concrete schedules. In the tables, `T1` and `T2` are transactions, `r(x)` means read `x`, `w(x)` means write `x`, and `commit` confirms a result. Start with `counter = 7`:

| Step | Transaction 1 | Transaction 2 | Written value |
| --- | --- | --- | ---: |
| 1 | Read `counter = 7` |  | 7 |
| 2 |  | Read `counter = 7` | 7 |
| 3 | Calculate and write `8` |  | 8 |
| 4 | Commit |  | 8 |
| 5 |  | Calculate from the value already read and write `8` | 8 |
| 6 |  | Commit | **8, even though the counter was incremented twice** |

At an isolation level that allows this schedule, both clients correctly calculate `7 + 1`; the later write overwrites the earlier result. This is a **lost update**. The problem is not concurrency by itself. Both clients read an old state, calculate in the application, and write it back as if nothing else had changed.

Figure 8-1 in *Designing Data-Intensive Applications* shows the same schedule with `counter = 42`: both clients read 42 and then write 43, so two increments leave 43 instead of 44. The table above uses 7 to trace the mechanism; the value changes, but the read-modify-write failure is the same.

## Isolation limits how transactions can interfere

If two transactions read and write unrelated data, they can usually run at the same time without affecting each other. Conflicts appear when one transaction depends on data another is changing: one reads while another writes, both write, or both make business decisions from the same condition.

Isolation is the set of rules that limits those schedules. At the strongest level, **serializable** requires the result of committed transactions to be equivalent to some order in which they ran one at a time. The database does not necessarily stop all work and run every transaction sequentially; it can allow concurrent execution, detect an unsafe schedule, and abort a transaction.

Many databases default to a weaker level to preserve throughput and reduce waiting. *Weaker* does not mean data is allowed to become arbitrarily wrong. It means some interleavings are still permitted, and the application must know whether those schedules violate its business rules.

## Dirty reads and dirty writes are different conflicts

A **dirty read** happens when one transaction reads a change another transaction has not committed. Suppose `T1` subtracts 100 from a balance and later aborts. If `T2` has already read the lower balance and sent an alert or rejected a payment based on it, `T2` acted on data that never became an official result.

| Time | T1 | T2 | If dirty reads are allowed |
| --- | --- | --- | --- |
| 1 | Write `balance = 400`, not committed |  |  |
| 2 |  | Read `balance = 400` | Sees an unfinished value |
| 3 | Roll back; balance returns to `500` |  | The value 400 was never committed |

If several transactions read that unfinished value and the first transaction rolls back, the database may have to abort a chain of transactions that depended on it. A simpler rule is to show other transactions only committed versions.

A **dirty write** happens when `T2` overwrites a value written by `T1` before `T1` commits. If a sale must update both the buyer on a listing and the invoice, two concurrent sales must not let one transaction win on the listing while the other wins on the invoice. Engines commonly prevent dirty writes by holding a write lock on a row being changed until the transaction ends; a conflicting write must wait or be rejected.

A dirty read asks, “Can I read data that has not committed?” A dirty write asks, “Can I overwrite another uncommitted write?” Preventing one does not automatically prevent the other anomalies.

## Read Committed hides unfinished writes, but each statement may see a different moment

At **Read Committed**, a `SELECT` sees only data committed before that statement began; uncommitted changes remain hidden. A write also cannot overwrite another transaction's uncommitted write. These are two basic protections: no dirty reads and no dirty writes.

Still, two `SELECT` statements inside one transaction may run at different times. Another transaction can commit between them, so the later read sees a newer value. Reading the same row again and finding that it changed is called a **nonrepeatable read**.

A subtler case is **read skew**: each value read has committed, but the values come from different moments and the whole picture could not have been true at one moment.

Suppose accounts A and B each hold 500, and a transfer moves 100 from B to A. A report that reads A before the transfer and B after it may see `(A=500, B=400)`, a total of 900. No money disappeared from the database; the report combined half of the old state with half of the new one.

| Order | Transfer transaction | Report transaction |
| --- | --- | --- |
| 1 |  | Read A = 500 |
| 2 | Credit A: 500 → 600 |  |
| 3 | Debit B: 500 → 400; commit |  |
| 4 |  | Read B = 400 |
| Result | Database: (600, 400), total 1,000 | Report: (500, 400), total 900 |

Read skew may only make a screen temporarily confusing. But if the same reading pattern creates a backup or an integrity check, the copy can preserve a contradiction. Long analytical queries also need a consistent view if their aggregates are to mean anything.

## Snapshot isolation gives one transaction a stable snapshot

**Snapshot isolation** lets a transaction read a consistent snapshot from one point in time. In the report above, both A and B would be read from `(500, 500)` or both from `(600, 400)`, rather than combining two moments. With multiversion concurrency control (MVCC), the database keeps row versions and selects the versions that a transaction's snapshot is allowed to see.

That is why a long-running transaction can read while writers continue: the reader uses older versions from its snapshot, and writers create newer versions. In exchange, the database must retain old versions long enough; details such as visibility rules, cleanup, and long-transaction costs are covered in [MVCC and locks](/en/notes/database/concurrency-control-mvcc-and-locks/).

A stable snapshot answers, “Am I reading one consistent state?” It does not prevent every write conflict. Two transactions can read the same snapshot and then update different rows, allowing both to commit while breaking a shared invariant.

Snapshots also matter for long-running reads. A backup may take hours; if it copies different parts at different times while the database accepts writes, it can combine one account’s old balance with another’s new balance. Restoring that backup could produce a state that never existed. An analytical query or integrity scan can also return nonsense if it reads different parts of the data at different moments. A consistent snapshot gives the whole operation one stable read point while writers continue. (DDIA 2, Ch. 8, PDF p. 318.)

## Lost updates: two edits to one value erase one another

A lost update often comes from an application-side **read → calculate → write** cycle. A counter makes it easy to see: two requests both read 7, both calculate 8, and the later write leaves the value at 8. Similarly, two people editing a whole JSON document or saving the full contents of a wiki page can erase each other's changes.

If the operation can be expressed in one atomic statement, let the database update the current value instead of sending a number calculated from an old read:

~~~sql
UPDATE counters
SET value = value + 1
WHERE key = 'page_views';
~~~

For one row, the engine locks and applies the update expression so the two statements do not both write `8`; the result is 9. If the rule is too complex for one expression, use a locking read such as `SELECT ... FOR UPDATE`, or a conditional write with a version column that updates only if the version has not changed. The application must check whether the statement actually updated a row.
With MVCC, a plain `SELECT` visibility rule is not necessarily the rule an `UPDATE` or `DELETE` uses to find rows. DDIA notes that some engines let a write statement’s `WHERE` clause see a newer value that an ordinary snapshot read cannot see; if the expected version no longer matches, the write affects no row and the application must reread and recalculate. Do not assume every conditional write is checked against the same snapshot; verify the engine’s semantics. (DDIA 2, Ch. 8, PDF p. 326.)

An engine may implement an atomic operation by exclusively locking the object while applying the update, or by sending those operations through a single execution thread. Both approaches serialize changes to that object. An ORM can accidentally turn a database atomic operation into an application-side read → modify → write cycle; inspect the SQL it actually sends instead of relying on a method name. (DDIA 2, Ch. 8, PDF p. 324.)

These methods are not interchangeable in every situation. An atomic update fits a simple transformation; a lock fits a decision that needs to hold a row while the application reasons; version/CAS reports that the data changed so the application can recalculate. Which locks an engine takes, how it detects lost updates, and when deadlocks occur are explored in article #23.

Locks and compare-and-set often assume that requests rely on one current copy of the data. Some replication designs accept writes on multiple replicas; when two nodes receive writes at the same time, the system needs to detect and merge conflicting versions. Counter increments or set additions are easier to merge because the result does not depend on application order; last-write-wins can discard an update. The replication notes continue this thread in [replication topologies](/en/notes/database/replication-topologies-and-log-formats/) and the deeper note on [quorums, version vectors, and repair](/en/notes/database/distributed-replication-quorums-and-anti-entropy/).

## Write skew: each transaction changes its own row but breaks a shared rule

A hospital needs at least one doctor on call for every shift. Aaliyah and Bryce are both on call. They each start a transaction, both count two doctors, and each turns off only their own shift. They update different rows, so no write overwrites the same row. Both transactions may commit, leaving nobody on call.The same shape appears when two players move different pieces into the same square, or two separate purchases each rely on the original balance to spend the last of the money. Each transaction can change a different row while breaking one shared condition. A duplicate username, by contrast, can be rejected directly by a unique constraint; not every cross-row rule has such a simple declaration. (DDIA 2, Ch. 8, PDF pp. 303–306.)

| Order | T1 — Aaliyah requests leave | T2 — Bryce requests leave | Doctors on call |
| --- | --- | --- | --- |
| Initially |  |  | Aaliyah, Bryce |
| 1 | Read on-call count: 2 |  | Aaliyah, Bryce |
| 2 |  | Read on-call count: 2 | Aaliyah, Bryce |
| 3 | Write Aaliyah's row: `on_call = false` |  | Bryce |
| 4 |  | Write Bryce's row: `on_call = false` | Nobody |
| 5 | Commit | Commit | **The invariant “at least one doctor is on call” is broken** |

~~~mermaid
sequenceDiagram
  participant T1 as T1 · Aaliyah
  participant DB as Database snapshot
  participant T2 as T2 · Bryce
  T1->>DB: SELECT count(on_call) → 2
  T2->>DB: SELECT count(on_call) → 2
  T1->>DB: UPDATE Aaliyah = off call
  T2->>DB: UPDATE Bryce = off call
  T1->>DB: COMMIT
  T2->>DB: COMMIT
  Note over DB: Two different rows changed; on-call count = 0
~~~

This is **write skew**: two transactions read related data but write different objects. It differs from a lost update, where both transactions overwrite the same value. Under snapshot isolation, both can see the same initial condition and then update separate rows, so the engine sees no direct write-write conflict.

A **phantom** occurs when the same predicate query returns a different set of rows the next time it runs. For example, two users both check that “there are no meetings for this room between noon and 1 p.m.” and then each inserts an overlapping booking. If the initial result is empty, `SELECT ... FOR UPDATE` has no specific row to lock. The database needs to lock the range/predicate, enforce a suitable constraint, or detect that the transactions cannot be serialized.

Phantom and write skew are related but not identical. A phantom describes a predicate's result set changing; write skew describes a shared invariant being broken by writes to different objects after transactions read the same snapshot. Repeating a plain `SELECT` under snapshot isolation may show no phantom while a read-then-write transaction still has write skew.

Some ways to protect the rule:

- Use `UNIQUE`, foreign keys, or another constraint when the rule can be stated directly. For example, username uniqueness belongs in a unique constraint, not only in a “check then insert” step.
- Create a row representing the invariant for a shift or room and lock it before checking. Every request must follow the same locking rule. This *materializes the conflict*: it creates a concrete object that both transactions must lock. It is easy to get wrong if one write path skips coordination, couples the schema to a concurrency policy, and is usually a last resort when predicate locking or Serializable is unavailable.
- Use predicate/range locking when the engine and query support it; the condition, index, and isolation level can change the lock range.
- Choose Serializable when the database must protect a general invariant. A transaction may be aborted, so the application must rerun the whole decision against a new snapshot.

## An isolation level's name does not fully predict its behavior

SQL defines minimum anomaly protections for each level. An engine may provide stronger protection than the standard requires, but the same level name across two products still does not promise identical behavior. Dirty writes are commonly prevented with locks and are not part of the standard's main anomaly matrix of dirty reads, nonrepeatable reads, phantoms, and serialization anomalies.

| SQL isolation level | Dirty read | Nonrepeatable read | Phantom read | Serialization anomaly |
| --- | --- | --- | --- | --- |
| Read Uncommitted | Possible | Possible | Possible | Possible |
| Read Committed | No | Possible | Possible | Possible |
| Repeatable Read | No | No | Possible under the standard's minimum guarantee | Possible |
| Serializable | No | No | No | No |

**Snapshot isolation is not a level named in this SQL table.** It is a model that many engines implement with MVCC: a transaction reads from a fixed snapshot. It is often stronger than the standard's minimum Repeatable Read protection against read skew and phantoms in read queries, but it can still allow write skew.

Two common implementations show why the engine matters:

| Behavior | PostgreSQL 18 | MySQL 8.4 with InnoDB |
| --- | --- | --- |
| Read Uncommitted | Accepted as a level name but behaves like Read Committed; dirty data is not read | Allows reading uncommitted values |
| Read Committed | Each statement gets a new snapshot; two reads can see different commits | Each consistent read gets a new snapshot |
| Repeatable Read | One snapshot for the transaction; prevents phantoms but still allows serialization anomalies/write skew | Default level; plain `SELECT` uses the snapshot from the first consistent read, while DML and locking reads have their own locking/current-read rules |
| Two transactions update the same row after reading an old value | Repeatable Read detects that the row changed after the snapshot and aborts one writer | DDIA 2 notes that InnoDB Repeatable Read does not automatically detect this lost-update pattern; the MySQL 8.4 manual does not promise the opposite. Do not treat an application-calculated stale value as safe |
| Serializable | SSI detects dangerous schedules and may abort a transaction to preserve equivalence to a serial order | Strengthens read locking when transaction/autocommit settings apply; range/gap/next-key locking depends on query and index |

DDIA warns against assuming that `REPEATABLE READ` has the same semantics in PostgreSQL and InnoDB. PostgreSQL describes Repeatable Read as snapshot isolation and prevents phantoms at that level. In InnoDB, the snapshot for a plain `SELECT` does not mean every `UPDATE`, `DELETE`, or `SELECT ... FOR UPDATE` uses the same read view; those statements combine locks with their own rules for current versions. DDIA 2 also notes that InnoDB does not automatically detect the lost-update pattern discussed here, while the MySQL 8.4 manual does not document such detection as a guarantee. Avoid read-calculate-write from stale data unless you use an atomic statement, lock, or version check.DDIA 2 also notes that InnoDB does not automatically detect the lost-update pattern discussed here, while the MySQL 8.4 manual does not document such detection as a guarantee. The book gives PostgreSQL Repeatable Read, Oracle Serializable, and SQL Server Snapshot Isolation as examples that detect this lost-update schedule and abort one writer; these are product/level behaviors, not a guarantee implied by the level name. Avoid read-calculate-write from stale data unless you use an atomic statement, lock, or version check. (DDIA 2, Ch. 8, PDF p. 325.) When an invariant matters, read the documentation for the exact engine and version, then reason through a concrete schedule instead of relying on the name.

A `READ UNCOMMITTED` implementation does not necessarily mean “remove every protection.” DDIA describes implementations that still prevent dirty writes while allowing dirty reads and returning the latest value a writer has stored. This may reduce the need to retain multiple versions, but a reader can act on data that is later rolled back; it also only reduces, rather than eliminates, lost updates. This is a trade-off offered by some systems, not a general performance guarantee for every engine. (DDIA 2, Ch. 8, PDF p. 317.)

## Choose protection for the invariant you need to keep

Before choosing an isolation level, write the business rule as a checkable sentence: “the two balances still sum to the same amount,” “the balance cannot go below zero,” “at least one doctor remains on call,” or “no two bookings overlap.” Then ask:

1. Which data can the transactions read, and which rows can they write?
2. At Read Committed, can separate `SELECT` statements see different commits?
3. Under a snapshot, can transactions make the same decision and then update different rows?
4. Can a constraint or one atomic `UPDATE` express the rule?
5. If using locks or Serializable, can the transaction wait, deadlock, or abort, and what unit must the application rerun?

Not every query needs the strongest level. A product list may tolerate changes between reads; debiting money, reserving the last item, and checking a quota need explicit rules. Isolation is only part of the protection: a correct transaction still needs constraints, correct SQL, and suitable error handling.

## Check your understanding

- `T1` and `T2` both read `counter = 7`, and each writes 8. Which anomaly happened? A lost update; use `UPDATE value = value + 1` so the database applies both increments to the current value.
- Why can a report show a total balance of 900 while the database always preserves a total of 1,000? Read skew: the two rows were read from different snapshots.
- Is two doctors taking leave at once a lost update? No. Each transaction updates a different row; it is write skew because both decisions used the condition “two doctors are on call.”
- A “no bookings” query returns an empty set. Why is locking each returned row insufficient to prevent an overlapping booking? There are no rows to lock; protect the predicate/range, use a constraint, or use Serializable.
- Does PostgreSQL 18 `REPEATABLE READ` prevent phantoms? Yes, PostgreSQL does at that level; write skew/serialization anomalies can still occur.
- Can a database abort a transaction at Serializable? Yes. The application must retry the whole transaction with fresh data, not just rerun the final statement.

---

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 8, PDF p.306, Figure 8-1 (the two-client lost-update counter); pp.313–331: Weak Isolation Levels; Read Committed; Snapshot Isolation and Repeatable Read; conceptual MVCC visibility; lost updates; write skew, phantoms, and the conflict-resolution boundary when writes reach multiple replicas. The summary on pp.359–360 revisits the anomaly matrix and notes that snapshot-isolation lost-update behavior depends on the implementation. The retry discussion at the top of p.312 belongs to the separate retry/idempotency note. MVCC/lock implementation details are covered in the next note.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): anomaly definitions, isolation levels, and PostgreSQL's actual behavior.
- [MySQL 8.4: InnoDB Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html): snapshots, lock behavior, and Read Committed/Repeatable Read differences.
- [MySQL 8.4: Consistent Nonlocking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html): snapshots for consistent reads and how they differ from DML snapshots.
- [MySQL 8.4: Locking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html): `FOR UPDATE`/`FOR SHARE`, locks, and latest available data.
- [MySQL 8.4: Phantom Rows](https://dev.mysql.com/doc/refman/8.4/en/innodb-next-key-locking.html): predicates/ranges and next-key locking.
