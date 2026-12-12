---
title: "How Do We Know Our Data and Guarantees Are Still Correct?"
category: "Database"
tags: ["database", "correctness", "testing", "integrity", "auditing"]
description: "Use invariants, execution histories, fault-aware tests, reconciliation, and engine checks to find divergence—and understand what each check can and cannot establish."
updated: 2026-10-27
translationKey: "database/database-correctness-testing-and-audits"
---

A customer asks to transfer 10 units from account A to B. The database debits A, credits B, and commits, but the response is lost on its way back. The client sees only a timeout and sends the request again. If the database treats the retry as a new request, the money moves twice even though both transactions were atomic and neither reported an error.

That is the difficult part of correctness: an individual operation can follow its own contract while the full history still produces the wrong state. We need to check what the system must preserve across operations, retries, crashes, and recovery—and understand the limits of each check.

## A small example of an invariant

Suppose A has 100 and B has 0. We want to transfer 10 exactly once. In this example, each request has a `request_id`; when it is applied, the database writes a ledger record and updates both balances in the same transaction.

| Step | Ledger for request R-17 | Balance A | Balance B | What the client knows |
| --- | --- | ---: | ---: | --- |
| Initial state | None | 100 | 0 | Not sent |
| First transaction commits | `-10 A, +10 B` | 90 | 10 | No response yet |
| Response is lost | Still one transfer row | 90 | 10 | Sees only a timeout |
| Retry with R-17 and deduplication | No new row | 90 | 10 | Receives the stored result |
| Retry treated as a new command | Second transfer row | 80 | 20 | May appear successful |

The condition `A + B = 100` still holds in the last row. Checking the total alone therefore misses the duplicate transfer. We need invariants that fit the behavior we care about, such as:

- One `request_id` can commit at most one transfer effect.
- Total balances equal the opening balances plus changes recorded in the ledger.
- The debit and credit for one transfer either both appear or both remain absent.

An **invariant** is a condition that must hold in every state considered valid. It may describe one row, a relationship across tables, or the entire history of a request. A `CHECK` constraint can prevent a negative balance in one row; “one request has one effect” often needs a unique request key and a transaction that combines recording the key with the effect. No general constraint can express every business rule automatically.

## A strict constraint needs one place to arbitrate

Suppose two customers try to register the username `an.nguyen` at the same time. In one database, a unique index or constraint must choose one request to succeed and reject the other; application code that “SELECTs to see whether the name exists, then INSERTs” has a race between those two operations and is not safe by itself under concurrency.

When data is split across shards, requests that can conflict must reach the same arbitration point—perhaps the shard selected by the username hash—and be processed in an authoritative order. If two regions accept writes independently and replicate asynchronously, both can accept the same name before seeing the other's write. An immediate **no-duplicates** guarantee therefore needs suitable coordination or consensus; sharding by key narrows where coordination happens but does not remove arbitration. If an operation must update several shards and the requirement is for all changes to become visible together or not at all, the system needs a cross-shard atomicity boundary, usually with coordination. A different asynchronous process can still preserve integrity if it records the intent once, safely handles retries, and eventually applies all changes; its results do not have to appear at the same time. That process is outside this note's scope; the [distributed-transactions note](/en/notes/database/distributed-transaction-protocols/) explains atomic commit boundaries.

Not every business requirement has to be checked before writing. A shop might accept more reservations than its current stock if policy allows waiting for a restock or canceling and refunding. In that case, the system no longer preserves the strict invariant `available >= 0` at every instant; the invariant must instead say that each request is recorded, the overage is tracked, and every request is eventually resolved. This trades timeliness for less coordination; it is not a reason to abandon integrity checks. If a duplicate or lost write is unacceptable, the write path must keep the strict constraint.

## Read a history, not just one statement

We describe an execution using a **history**: which request started, what the transaction read and wrote, when it committed, which response reached the client, what failure occurred, and how the client retried. The two paths below can end differently even though they start with the same call:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant D as Database
    C->>D: R-17: write request_id + ledger + balances
    D-->>D: Commit all three in one transaction
    D--xC: Response is lost
    C->>D: Retry R-17
    D-->>C: Return stored result without applying the effect again
~~~

If a retry does not preserve a stable ID, the database cannot know it is the same intent. If the ID is committed in one transaction and the balance is updated in another, a crash between them can leave a deduplication marker without the effect—or an effect without the marker. The [Commit response lost: is retry safe? note](/en/notes/database/transaction-retries-and-idempotency/) explains how to keep the ID, effect, and result inside one atomic boundary.

A history must say which operations overlap, which operation returned before another began, and what the client observed. Do not infer a global order from log line order alone when requests run concurrently. When testing a failure, state whether the crash happened before or after the durable commit point; “timeout” by itself does not tell us whether the database committed.

## Safety and liveness answer different questions

Two groups of properties help make the contract explicit:

- **Safety (nothing bad happens):** no `request_id` creates two effects; a balance never becomes negative; a transaction does not leave half a transfer committed.
- **Liveness (progress eventually happens):** a valid request is eventually processed or receives a clear result, if required assumptions—such as the database recovering, the network eventually delivering messages, and the client retrying with the same ID—hold.

Testing a million histories without finding a duplicate is evidence about the histories that ran, but it does not prove every history safe. A test cannot establish liveness if the test environment does not model recovery conditions. Conversely, a system that always rejects every request can preserve some safety properties while doing no useful work. Record both the property and its assumptions: which process failures are allowed, whether the network can lose or delay a message forever, what data is durable when an ACK is sent, and whether the client retries with the same ID.

## Each testing method provides a different kind of evidence

| Check | What it can find | What a clean result does not prove |
| --- | --- | --- |
| Unit/integration test with a real database | A defect in a chosen operation, constraint, isolation behavior, or retry path | It does not cover every concurrent history or crash point |
| Property-based/randomized test | Generates data and operation sequences to find invariant counterexamples; saving the seed helps replay a failure | It does not guarantee that a rare sequence or every boundary value was generated |
| Model checking | Explores every transition in a finite model, bounded by nodes, requests, steps, or failure types | It says nothing about states beyond the bounds; the model may differ from real code |
| Fault injection | Deliberately stops a process, loses a response, delays an operation, or breaks a step to inspect recovery and retry | It covers only the injected failure types, timing, and configuration |
| Deterministic simulation testing | Runs real code with controlled scheduling, network, clocks, or I/O so a failing history can be replayed | It does not make libraries, kernels, or hardware behave identically to production |

### Example: test a retry around the commit boundary

A test that only sends a request and receives HTTP 200 misses the hardest case. We need to move the failure point:

1. The client sends R-17; the database records the request ID, ledger row, both balance changes, and commits them in one transaction.
2. The test lets the database commit but blocks the response before the client receives it.
3. The client sends R-17 again.
4. Check that balances remain A = 90 and B = 10, the ledger contains one transfer, and the retry receives the stored result.
5. Repeat with a crash before commit: no request row, ledger entry, or balance change is committed. After recovery, the same ID may safely execute once.

The test also needs two clients sending the same ID concurrently. A unique constraint must arbitrate inside the database; application code that “checks whether the ID exists, then inserts” has a race between those steps. If the same ID arrives with a different payload, the system should report a conflict instead of returning a misleading old result.

## A model checker needs bounds—and those bounds limit the evidence

A model checker represents the database as a simplified state machine: state contains balances, request IDs, and active transactions; actions include `begin`, `write`, `commit`, `crash`, `retry`, and `recover`. It explores every action order within the chosen bounds and reports a **counterexample** if an invariant breaks.

For example, allowing at most two requests, two accounts, and six steps may catch a race between “check the request ID” and “write the ID.” But “no counterexample found” means only that this small model did not find a failure among the histories it explored. It does not cover every client count, memory state, or bug in the real engine. The model may also omit the exact detail that causes a bug if its author assumes every ACK arrives.

Formal verification can provide stronger guarantees when its assumptions and proof cover the actual system. Still, proving a specification does not prove the implementation matches it. A useful testing strategy connects several layers: specify invariants; use a model checker to find adversarial histories; run property tests and fault injection against code; use integration tests to check how code uses the database; and audit production data for divergence after deployment.

## Correctness must be checked end to end

Checksums at the transport layer can detect some byte changes in transit; a database transaction can protect a group of writes from committing only halfway. Yet both can succeed “correctly” within their own scope while the user receives the wrong result: the application sent the wrong amount, read the wrong input, or built a projection from incomplete data. The final question must therefore connect the original intent to the committed database state and the result the user sees. A stable request ID, an appropriate constraint, and a transaction containing both the identity record and the effect help verify that path; a lower-level source cannot infer that two commands express the same intent.

Constraints and transactions protect rules the database can express. They cannot know that an application used the wrong exchange rate, sent the wrong amount, or computed a projection from incomplete data if the result still satisfies its types and constraints.

Keep a comparison path grounded in a trusted source. For example, the ledger is the history of record, while `accounts.balance` is an aggregate kept for fast reads. At the same snapshot or log position `L`, calculate the expected balance from entries applied through `L`, then compare it with the accounts table. If the ledger gives A = 970 but the balance table says 960, there is a discrepancy to investigate. Comparing two copies from different points in time can mistake ordinary lag for corruption.

| Object | Useful check | What must stay aligned |
| --- | --- | --- |
| A business request | Compare its ID with the number of committed effects and results | Same key, retention period, and tenant scope |
| Balance or materialized view | Rebuild from the ledger/source and compare totals or keys | Same snapshot/log watermark; define which copy is authoritative |
| Replica | Compare version, row count, or hashes of normalized data ranges | Same schema and replication position |
| Backup | Compare files/checksums/manifest, then restore and check that the data is usable | Restore environment, version, and required WAL |

A checksum detects many byte-level changes; a matching checksum does not mean a business value is correct. A row `balance = 970` can have a perfectly valid checksum even though faulty logic wrote 960. Per-range hashes help locate different regions; a Merkle tree can compare structured subsets, but it only shows differences relative to the data being compared. It does not identify which copy is correct.

Reconciliation is more valuable when it is independent of the write path. If the “expected” table is recomputed with the same faulty function, both sides may match and still be wrong. State the source of truth, schema version, time range, watermark, and normalization rule before comparing. If a view is rebuilt from a log, retain enough history or a trusted snapshot; otherwise, the missing portion cannot be inferred automatically.

## Stale is different from corrupt

A replica or view can be **stale**: its contents are correct through the data it has received at position `L`, but it has not received newer changes yet. If the log is complete and the replica keeps catching up, waiting or replaying can resolve the lag.

Data is **corrupt or divergent** when it is missing, duplicated, contradictory, or computed incorrectly—even if the latest available update has been applied. Waiting does not repair an incorrect logical value. Detect it with invariants or reconciliation, find the trusted source, then replay, rebuild, restore, or make a controlled correction. The [Consistency models and freshness note](/en/notes/database/distributed-consistency-models/) explains the difference between freshness and consistency guarantees.

## Engine tools have specific scopes

On PostgreSQL 18, `pg_amcheck` invokes `amcheck` checks for selected relations and B-tree indexes. It checks selected structural invariants; one run without errors **does not prove the absence of corruption**. Some stronger checks need additional locks or resources. Page checksums target errors in data pages when they are read; they do not validate business constraints, every internal structure, or application logic. [The `amcheck` documentation](https://www.postgresql.org/docs/18/amcheck.html), [data checksums](https://www.postgresql.org/docs/18/checksums.html)

For PostgreSQL backups, `pg_verifybackup` compares files and checksums with the manifest and checks that the WAL needed for recovery can be read and parsed. The documentation is explicit that this does not cover every recovery failure; restore the backup in a test environment and check the resulting data as well. [The `pg_verifybackup` documentation](https://www.postgresql.org/docs/18/app-pgverifybackup.html)

On MySQL 8.4, `CHECK TABLE` supports InnoDB but has engine-specific limits: it checks page/index structure under selected rules, does not follow a key pointer to a clustered record or a BLOB pointer path, may block other threads on large tables, and can make the server exit when it encounters a corrupt page. Read the engine notes and operational runbook before running it; an `OK` result is not a certification of business correctness or of every byte in every file. [MySQL 8.4 `CHECK TABLE` documentation](https://dev.mysql.com/doc/refman/8.4/en/check-table.html)

Engine checks and business audits complement each other: the former look for some structural faults in storage/index layers; the latter ask whether data still satisfies rules users care about. Neither replaces a restore test of a backup.

## Build a verification process that can be repeated

1. Write invariants in a form that can be calculated or checked; separate safety from liveness and record failure assumptions.
2. Choose tests that match the risk: boundary unit tests, concurrent histories, randomized sequences, a small model, crash/retry, or restore.
3. Save seeds, operation histories, code/schema versions, configuration, and injected failures so a result can be reproduced.
4. Choose periodic audits for logical constraints, derived data, replicas, and backups; measure read and lock costs so the check does not overload the system being inspected.
5. When a discrepancy appears, preserve evidence before repairing it; identify the authoritative source, watermark, cause, and affected range.
6. After repair, rebuild, or restore, rerun the check that found the issue and an independent check. Record how recurrence will be prevented.

A useful “pass” states **what was checked, under which assumptions, across what scope, and what was not checked**. That is more informative than a general “database healthy” label.

## Check your understanding

A report from a replica is 12 minutes behind but matches its log through position `L`. Another report has applied through the same `L`, but its total balances differ from the ledger at the same snapshot by 40. Which case can catch up by waiting, and which needs an integrity investigation?

**Answer:** the first report is stale if the log is complete and the replica matches what it has received; it may converge after replaying more of the log. The second report is an integrity discrepancy because it still differs at the same watermark. Waiting does not explain or fix it. Confirm that the ledger is authoritative, preserve evidence, find the request or transaction that caused the gap, then replay or rebuild the view under control.

One more check: `pg_verifybackup` reports that a backup matches its manifest. What have we established? Only that the file, checksum, and WAL checks covered by the tool satisfy its criteria. We have not proved the server will restore every value with the intended meaning; restore it and check invariants on the recovered database.

## Further reading

- [Commit response lost: is retry safe?](/en/notes/database/transaction-retries-and-idempotency/) — tie a request ID to one atomic effect so retries are safe.
- [Keep, grant, and delete data deliberately](/en/notes/database/database-security-privacy-and-data-lifecycle/) — follow access, logs, replicas, and backups through the data lifecycle.
- [Consistency models and freshness](/en/notes/database/distributed-consistency-models/) — distinguish stale reads from consistency guarantees.
- [Materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) — build, check, and reconstruct derived data.
- [Database backups and recovery objectives](/en/notes/database/database-backups-and-recovery-objectives/) — choose backups by RPO/RTO and check recoverability.

**Book sources:** *Designing Data-Intensive Applications*, second edition, Chapter 9, “Formal Methods and Randomized Testing” (PDF pp. 408–411); Chapter 13, “Aiming for Correctness” (PDF pp. 585–602), and the correctness/data-checks summary (PDF pp. 603–604). Material outside the database scope—such as broker design, stream-processing frameworks, and application workflow architecture—is excluded.

Chapter 13, “Enforcing Constraints” and “Timeliness and Integrity,” PDF pp. 590–598: distributed uniqueness, arbitration and coordination, and cases where a business rule can be checked later if its invariant allows it.
