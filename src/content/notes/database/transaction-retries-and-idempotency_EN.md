---
title: "The commit response was lost. Is it safe to retry?"
category: "Database"
tags: ["database", "transactions", "idempotency", "retries"]
description: "Distinguish an aborted transaction from an unknown commit outcome, then follow whole-transaction retries and database-backed deduplication."
updated: 2026-11-06
translationKey: "database/transaction-retries-and-idempotency"
---

A customer asks to transfer 11 units from account A to account B. The database debits A, credits B, and commits. The connection drops just as the server sends its response. The customer sees a timeout. If the client submits the transfer as a new request, both accounts may be updated a second time.

A timeout tells us only that **the client did not receive the result**. It does not prove that the transaction failed. To handle it correctly, we must track what the database knows separately from what the client observed. The SQL example below uses PostgreSQL 18; the general ideas apply to transactional databases with uniqueness constraints.

## One commit, two outcomes the client can observe

~~~mermaid
sequenceDiagram
    participant C as Client
    participant D as Database
    C->>D: BEGIN; record request R; update A and B
    C->>D: COMMIT
    alt Transaction commits
        D->>D: Store effect and result
        D--xC: Successful commit response is lost
    else Transaction aborts
        D--xC: Error response is lost
    end
    Note over C: The same timeout leaves the database outcome unknown
    C->>D: Retry using the same request_id R
    D-->>C: Return the old result or execute R if the first attempt aborted
~~~

The lost response comes after the commit. Therefore the client cannot infer that the transaction aborted. A new TCP connection does not remember the bytes sent on the old connection, and databases commonly associate a transaction with that connection. In Chapter 13, *Designing Data-Intensive Applications* uses a money transfer to show the consequence: if every retry adds or subtracts another 11, two executions transfer 22.

These three states require different responses:

| What the client knows | Example | Response |
| --- | --- | --- |
| The database reported that the transaction aborted | Serialization failure or a deadlock victim response | If the error is transient, begin a new transaction and rerun the full logic |
| The outcome is unknown | Connection lost while sending or awaiting <code>COMMIT</code> | Do not create a new business request. Look up or retry with the same <code>request_id</code> |
| The error is permanent | Invalid input or a fixed business constraint violation | Correct the input or return the error; repeating the same request usually cannot help |

An explicit <code>ROLLBACK</code> or a serialization error returned by the database gives different evidence from a client-side timeout. The [ACID note](/en/notes/database/acid/) explains the transaction boundary; the [isolation note](/en/notes/database/isolation-levels-and-concurrency-anomalies/) explains why a database may reject a transaction to protect correctness.

## When the database says the transaction aborted

Suppose the initial balances are A = 20 and B = 40. Transaction R reads both balances, checks that A can cover 11, and prepares a transfer. Before R commits, another transaction changes A. If the database reports a serialization failure and rolls R back, a retry must not reuse the old reads.

Retry the **entire logical unit**: read the balances again, check the condition, decide what to do, and write the changes. Reissuing only the final <code>UPDATE</code> can apply a decision based on a stale snapshot. PostgreSQL 18 requires retrying the complete transaction, including the logic that chooses the SQL statements and values; 40001 is <code>serialization_failure</code>. Deadlock error 40P01 may also be retried. [PostgreSQL serialization failure handling](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)

Not every error means the whole transaction was rolled back. InnoDB 8.4 rolls back the entire transaction on a deadlock. By default, a lock-wait timeout rolls back only the statement that waited; enabling <code>innodb_rollback_on_timeout</code> changes this to a full transaction rollback. The application must know whether the transaction is still open before proceeding. A conservative and easier-to-reason-about approach is to end the current transaction according to the engine's state and start the full calculation again when retrying. [InnoDB error handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html), [InnoDB deadlocks](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html)

Retries also have a cost. If errors come from an overloaded server or many transactions contending for the same row, immediate retries can make the server busier and create more contention. Limit attempts, increase the wait between attempts, and handle overload separately from transient transaction errors. PostgreSQL also warns that retries do not guarantee eventual success. A constraint violation is often permanent; do not automatically retry every unique violation as if it were transient. Some unique violations can result from two transactions choosing the same value after reading stale state. Retry one only when the application knows that this specific error represents a transient race and will reread the data before deciding. [PostgreSQL serialization failure handling](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)

## When the client cannot tell whether <code>COMMIT</code> finished

For an unknown outcome, resubmitting the operation with a new ID is wrong: the database sees it as a different intent. The client needs a **stable ID for the same business request** and must reuse that ID on every retry. We will call it <code>request_id</code> or an idempotency key.

An operation is **idempotent** when applying the same operation once or many times leads to the same final state. Setting an order's status to shipped can be idempotent; adding 11 to a balance is not, because two executions add 22. A money transfer is not naturally idempotent. We use a request ID and a committed database record to recognize that a later call is a retry of the same call, then return the saved result without repeating the effect.

In this example, the request to transfer 11 from A to B receives ID R-204. A retry after a timeout is still R-204; a separate transfer initiated by the customer gets a different ID. Generate the key once per intent, retain it through reconnects and retries, and pass it to the database. Deduplication within one connection is not enough: after reconnect, the database cannot know a new request is the same as the old one unless the ID travels with it.

To bind an ID to its content, the database can store a fingerprint or normalized business fields such as the source account, destination account, and amount. If the same <code>request_id</code> arrives with different content, report a conflict instead of returning the old result for a new request. A key is often scoped to a tenant or customer, for example (<code>tenant_id</code>, <code>request_id</code>), so two customers can generate the same ID without colliding.

## Record the request, effect, and result in one transaction

A “processed requests” table alone is not enough. If we mark a request first and crash before transferring the money, a retry will think the transfer happened even though its effect is missing. If we transfer first and crash before recording the ID, a retry may transfer again. The deduplication record and the business changes need the same atomic boundary.

~~~sql
CREATE TABLE request_results (
    tenant_id      bigint NOT NULL,
    request_id     uuid NOT NULL,
    request_hash   bytea NOT NULL,
    result         jsonb,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, request_id)
);
~~~

<code>request_hash</code> represents a normalized business payload. The application must compare the fingerprint when an old ID appears; the same ID with a different fingerprint is a conflict, not a valid retry. result stores the finalized outcome so a retry can receive the same answer. In the flow below, the application controls branching between SQL statements while using the same transaction connection:

~~~sql
BEGIN;

INSERT INTO request_results
    (tenant_id, request_id, request_hash)
VALUES
    (7, 'b02baf9a-2d5b-4e55-a701-8420e2a7e204', decode('a1b2', 'hex'))
ON CONFLICT (tenant_id, request_id) DO NOTHING
RETURNING request_id;
~~~

If <code>INSERT</code> returns a row, this transaction is the first to claim the ID. In **the same transaction**, check and update the accounts, then store the result:

~~~sql
-- This example assumes both accounts exist and the source has sufficient funds.
UPDATE accounts
SET balance = balance - 11
WHERE account_id = 'A' AND balance >= 11;

UPDATE accounts
SET balance = balance + 11
WHERE account_id = 'B';

UPDATE request_results
SET result = jsonb_build_object(
    'status', 'transferred',
    'from', 'A',
    'to', 'B',
    'amount', 11
)
WHERE tenant_id = 7
  AND request_id = 'b02baf9a-2d5b-4e55-a701-8420e2a7e204';

COMMIT;
~~~

The application must confirm that the debit actually updated one row before crediting the destination; a complete implementation also needs a positive-amount constraint and handling for missing accounts. If the business condition is not met, choose the semantics deliberately: save a final rejection result with the key so retries receive that same result, or roll back everything so the request can be evaluated again later. Do not commit a separate “in progress” row and assume the effect is complete.

The request row can also serve as a record of committed requests. That can help with auditing or provide data for CDC, but a deduplication table does not by itself make a complete event-sourcing design. This note uses it to recognize retries and return a result; storing business history, detecting changes, and maintaining projections require their own design.

If <code>INSERT</code> returns no row, the key already exists. At PostgreSQL's <code>READ COMMITTED</code> level, the next <code>SELECT</code> statement receives a new snapshot and can read the committed row:

~~~sql
SELECT request_hash, result
FROM request_results
WHERE tenant_id = 7
  AND request_id = 'b02baf9a-2d5b-4e55-a701-8420e2a7e204';
~~~

If the fingerprint matches, return the stored result and do not run the two <code>UPDATE</code> statements again. If it differs, reject the request because the client reused one ID for two different operations. This example uses PostgreSQL syntax: <code>ON CONFLICT</code> relies on a unique constraint or index to choose an action, and <code>RETURNING</code> returns only rows actually inserted or updated. At <code>READ COMMITTED</code>, successive statements can see different snapshots: the <code>INSERT</code> may skip a row because another transaction just committed it even though the row was not visible in the insert's snapshot, while the following <code>SELECT</code> gets a new snapshot and can read the result. At stronger isolation levels, a transaction may need to restart after a serialization failure; do not assume every isolation level uses the same snapshot. [PostgreSQL <code>INSERT</code> and <code>ON CONFLICT</code>](https://www.postgresql.org/docs/18/sql-insert.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html)

Do not replace this statement with another dialect's syntax without checking its meaning. In MySQL 8.4, <code>INSERT ... ON DUPLICATE KEY UPDATE</code> updates the conflicting row; it is not another name for <code>DO NOTHING</code>. The MySQL manual also warns that behavior can be difficult to reason about when a table has multiple unique indexes. For deduplication, ensure the duplicate path only reads and returns the old result; it must not accidentally update the effect or result. [MySQL <code>INSERT ... ON DUPLICATE KEY UPDATE</code>](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html)

### Two identical submissions at the same time

The unique constraint is the arbitration point protected by the database; an application-level <code>SELECT</code> followed by <code>INSERT</code> is not safe when two clients run concurrently.

| Step | Transaction T1 | Transaction T2 |
| --- | --- | --- |
| 1 | Insert key R-204, not yet committed | |
| 2 | | Also insert R-204; the unique index makes T2 wait for T1's outcome |
| 3a | If T1 commits, write the transfer and result | T2 cannot insert; it reads the committed result and returns it |
| 3b | If T1 rolls back, no effect or request row has committed | T2 can insert the ID, apply the effect, and commit |

Because the request row, both balance changes, and the result share one transaction, a crash before commit leaves none of them committed; a lost response after commit lets a retry read the result. This is **one logical database effect for a retained ID**, even though code and statements may be invoked multiple times. It does not mean the server physically executes a statement exactly once at every layer.

If the request ID is stored on one shard and the business effect on another, local transactions on each shard cannot by themselves guarantee that both commit. The database needs an internal cross-shard transaction protocol, or the partition key must be designed so the ID and effect share one transaction boundary. Even then, the database commit does not include acknowledging a message at a broker or calling another service; do not describe it as cross-system atomic commit. DDIA 2 uses the case where the ID and main data live on different shards to explain why an internal distributed transaction can still be useful.

## Deduplication does not replace invariants

<code>request_id</code> prevents the same intent from being applied twice. Two different requests have different IDs and can still spend the same balance at the same time. The rule “do not debit more than the available balance” still needs to be enforced by a transaction, a <code>balance >= amount</code> condition, a suitable constraint, or isolation/locking that matches the data model. The [MVCC and locks note](/en/notes/database/concurrency-control-mvcc-and-locks/) explains these concurrency controls.

Likewise, a database transaction covers only changes within that database. If code sends an email or calls an external payment service and then the transaction rolls back, the outside call is not undone. Design the boundary of external effects separately; do not describe an internal transaction as a guarantee for the whole system.

Deduplication protects one request invariant. To know whether all data is still correct after many transactions and recovery, we also need to test histories, reconcile against an authoritative source, and check other business invariants. The [How do we know our data and guarantees are still correct? note](/en/notes/database/database-correctness-testing-and-audits/) continues from that boundary.

## How long should an ID be kept?

If R-204 is deleted soon but a client or user retries later, the database has lost its evidence and may apply the transfer again. Keep IDs and results for at least the retry/replay period the system promises. Keeping them longer uses more table and index space; cleaning them earlier shortens the protection window. If keys expire, define whether an expired request is rejected or treated as a new request—do not silently give an old key a new meaning.

## Check your understanding

Account A has 20 and B has 40. The client sends request R-204 to transfer 11. The database commits, but the response is lost. The client reconnects and sends R-204 again; then a separate transaction with ID R-205 also requests a transfer of 11. What is the correct outcome?

**Answer:** the retry of R-204 reads the stored result, so the balances remain A = 9 and B = 51. R-205 is a separate intent, so the database must evaluate it as a new request. With the `<code>balance >= 11</code>` debit condition in the example, the debit fails and the balances remain A = 9 and B = 51. Without that condition or an equivalent constraint, the new transfer could make A negative: deduplication does not protect the balance invariant by itself. Now change the payload for R-204 to transfer 15: the database must report a fingerprint conflict, not return the result of the 11-unit transfer as though both payloads matched.

Before writing a retry handler, answer three questions: did this error confirm a rollback? Which business key stays the same across retries? Are the effect and its result committed in one database transaction? The answers determine whether a retry recovers the request or creates another effect.

## Further reading

- *Designing Data-Intensive Applications*, 2nd ed., Ch.8, PDF pp.311–312 and pp.358–359; Ch.13, PDF pp.586–589. Only the transaction, retry, request identity, deduplication, and database-atomicity material is included; broker and API implementations remain out of scope.
- The same book, Chapter 13 summary, PDF pp.603–604: request identifiers and idempotency are part of end-to-end retry correctness.
- [PostgreSQL 18: Serialization Failure Handling](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html), [INSERT / ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html), [Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html).
- [MySQL 8.4: InnoDB Error Handling](https://dev.mysql.com/doc/refman/8.4/en/innodb-error-handling.html), [Deadlocks in InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks.html), [<code>INSERT ... ON DUPLICATE KEY UPDATE</code>](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html).
