---
title: "Keep, Grant, and Delete Data Deliberately"
category: "Database"
tags: ["database", "security", "privacy", "retention", "encryption"]
description: "Design access, encryption, logging, and retention; trace a deletion through its base table, index, replica, view, logs, and backups."
updated: 2026-10-27
translationKey: "database/database-security-privacy-and-data-lifecycle"
---

Someone wants their email removed from a profile. The application deletes the field from the main table, but the email still appears in a read replica, a materialized search table, a query log, and an older backup. The `DELETE` statement succeeded—but the data passed through several layers, each with its own lifecycle.

To protect data, we need to know who can read or change each part, when the data is protected, where it can remain after deletion, and what happens when a backup is restored. This note covers database design principles; it does not interpret laws or regulations.

## Start with who needs to read what

**Least privilege** means giving a role only the permissions needed for a specific job. Instead of granting one application user administrative access, separate roles by task:

| Role | Permissions needed for this example | Not needed by default |
| --- | --- | --- |
| Request-serving application | Read or update the tables and columns needed for requests | Create tables, grant privileges, read every schema |
| Reporting | Read a limited view or dataset | Modify source profiles or read unused sensitive columns |
| Migration | Change the schema during a controlled deployment | Serve as the everyday connection identity |
| Emergency operations | Broader permissions to diagnose or repair an approved incident | Permanent presence in application configuration |

A database first authenticates the connection identity, then checks permission for the requested operation on an object. Roles and `GRANT` statements limit those operations; row-level security (RLS) can add per-row filtering when an application needs to isolate users or tenants. RLS does not replace object privileges, and privileged roles or object owners may be able to bypass ordinary restrictions. Check the connection path, role membership, table/view/function grants, and special privileges together.

A **trust boundary** is a point where our assumptions about who can read data change: the application process, database machine, DBA, logging platform, backup operator, and restore environment are separate access domains. Database grants do not protect a backup file copied to a laptop; TLS does not stop an authorized role from reading too many columns. Writing down these boundaries helps choose the right protection for the right threat.

## Encryption protects data at different times

Encryption is not one switch. It protects different data paths, and does not automatically narrow the permissions of an authenticated user.

| Layer | When it helps | What it does not solve by itself |
| --- | --- | --- |
| **In transit** — client/server connection encryption | When queries, results, passwords, and connection details travel over a network | A fake server if the client does not verify the certificate; an authorized user can still read data |
| **At rest** — volume/file or tablespace encryption | When a disk or file is removed from the unlocked environment and the attacker lacks the key | A privileged user on the running host/database; copies or logs outside the encrypted scope |
| **Column/client-side encryption** | When selected fields must remain ciphertext or the database host should not see plaintext | Search/order over encrypted data is harder; keys and plaintext still need protection where decryption occurs |

Connection encryption needs both encryption and confirmation that the client reached the right server. In PostgreSQL 18, `sslmode=verify-full` requires TLS and verifies the hostname in the certificate; the libpq documentation warns that the default `prefer` mode can fall back to an unencrypted connection. MySQL 8.4 also distinguishes encryption alone from `VERIFY_CA`/`VERIFY_IDENTITY`, and the server can require secure transport. Syntax varies by client, so check the actual connection configuration instead of merely enabling TLS on the server.

At-rest encryption protects data when media is removed from an unlocked environment. PostgreSQL describes filesystem/block encryption as an option at the storage layer; after the filesystem is mounted, the operating system still sees ordinary data. MySQL InnoDB has optional tablespace encryption backed by a keyring; table, redo/undo, and configuration coverage need to be checked separately. Losing the key can make encrypted data unrecoverable. Key management is therefore part of backup design: preserve keys safely, restrict who can use them, plan rotation, and test restore with the required keys.

Column encryption has a different trade-off. If the database must decrypt a field to filter, compare, or index it, plaintext may appear in the server or logs. PostgreSQL states that `pgcrypto` functions run inside the server, so data and passwords travel in plaintext between the function and client; if the server or administrator is outside the trust boundary, consider client-side encryption. Choose the encryption layer based on whom we want to prevent from reading the data, not just on a feature name.

## Queries, logs, and audits are sensitive data too

A SQL statement can contain an email, token, account number, or user-entered text. General query logs, slow query logs, binary logs, audit logs, and their copies therefore need access controls and retention limits. Calling something “just a log” does not make its contents less sensitive.

PostgreSQL can be configured to log statements and bind parameters; its documentation warns that logged statements may contain sensitive data or plaintext passwords. Access to log files is restricted by default, and the documentation advises against making them readable by everyone. MySQL documents that the general query log contains statements received from clients. MySQL 8.4 rewrites some passwords in account-management statements, but not every statement is rewritten, and `--log-raw` disables that rewriting. This is why raw logging should not be enabled more broadly than an investigation needs.

A useful audit record should help answer “who did what, to which object, when, and with what result?” without copying every sensitive value if it is not needed. It can use a request/transaction ID, role, object, operation type, timestamp, and result. Audit trails need restricted readers and their own retention policy; if an audit log contains raw PII, the log itself extends that PII’s lifecycle.

## Collecting less means fewer places to protect

*Designing Data-Intensive Applications* emphasizes data minimization: keep a field because it serves a specific purpose, not because it might be useful someday. For each field, answer three questions: which feature uses it; which roles can read it; and what condition means it is no longer needed?

Privacy here does not mean that everything must remain secret. It also means having control over what information is revealed, to whom, and for what purpose. A patient might allow a research group to use medical records for one study but not want an employer to use the same data to screen job applicants. An inventory should therefore record the collection purpose and permitted users, not just the field name.

A purpose can change even when the schema does not. For example, a system collects click events to improve search ranking, then another group joins those events to user accounts to build advertising profiles. That is a new use of the data, not just another query. `GRANT` privileges or RLS can limit objects or rows based on a database identity, but the database does not know the human purpose behind a request. If several features share one application role, the database sees the same identity for every request. Use roles, views, or row filters for boundaries the engine can enforce; check purpose rules in a trusted service, with audit context when you need to establish who used data for what. RLS is also not present or implemented identically in every engine.

Collecting less does not replace security controls, but it reduces the amount of sensitive data that must be protected and could be exposed in an incident. For example, if aggregate metrics are enough to evaluate search quality, the system can stop retaining the link to user identity after aggregation—provided the feature no longer needs that link.

A practical inventory can record:

| Data | Purpose | Where copies appear | When to review/delete |
| --- | --- | --- | --- |
| `customer.email` | Send notifications requested by the user | Main table, email index, replica, error log, backup | When the account closes or the purpose ends—under the chosen policy |
| `request_id` | Deduplicate retries | Request table, index, WAL/binlog, backup | After the promised retry/replay period ends |
| `search_click` | Improve search ranking | Click event; link to an account only when the feature needs it | After enough aggregate metrics have been produced for this purpose—under a defined retention period |
| Audit event | Investigate access | Audit table and retained log copy | Under the incident review period; avoid unnecessary payloads |

The source data’s retention period does not automatically become the retention period for every copy. If an email is deleted from the main table today but remains in a backup for 30 days, those are two different dates that belong in the procedure. Balance operational/recovery needs with avoiding indefinite retention; the [Database backups and recovery objectives note](/en/notes/database/database-backups-and-recovery-objectives/) explains how backups and RPO/RTO affect recovery windows.

## Trace a deletion through the layers

Suppose `customer_id = 42` needs its email removed. Start with an inventory: identify the source table, foreign keys, indexes, replicas, stored views, logs, and backups that may contain the value. If we do not know the copies, we cannot establish that the deletion process has reached them all.

~~~mermaid
flowchart TD
    R[Deletion request for customer 42] --> P[Primary source table]
    P --> I[Index maintained by the engine]
    P --> W[WAL / redo / binlog]
    W --> Q[Replica and recovery copies]
    P --> V[Materialized view / derived data]
    R --> L[Logs and audit]
    W --> B[Backup and point-in-time recovery]
    V --> C[Recheck after refresh / restore]
    Q --> C
    L --> C
    B --> C
~~~

| Layer | What to do | Evidence to check |
| --- | --- | --- |
| Source table | Delete or reduce identifiability under the chosen policy in a transaction; identify related rows with a stable key | A verification query no longer returns the field; record the transaction/position |
| Index | Let the engine update the index with the table change; do not edit index files manually | An indexed query no longer returns the deleted row; understand the engine’s cleanup process |
| Replica | Wait until the replica has applied through the position containing the delete; retain a deletion marker long enough for offline replicas according to the system’s protocol | Compare the replication position and query every replica that can serve reads |
| View or derived table | Refresh, replay, or rebuild from the source after the deletion position | Compare derived data with the source at the same watermark |
| WAL, redo, binlog, and audit log | Set retention; restrict readers; recognize they can contain pre-deletion records | Check expiration dates and where logs are backed up |
| Backup/PITR | Older backups contain the data until their retention expires; restore may bring the row back | Test restore and apply required deletions before opening the data to users |

In PostgreSQL, `DELETE` makes a tuple logically deleted; a tuple version may remain until `VACUUM` cleans it up. `VACUUM` usually makes the space reusable within the same table rather than immediately returning it to the filesystem. That is useful for storage management, but it shows why one `DELETE` does not mean every byte on the device has been overwritten. Other engines have their own purge and reclamation behavior.

Deleting from the primary does not modify old backups in place. Backups and WAL/binlogs must be retained for recovery goals, so a restore procedure needs to know which deletes happened after its recovery point and apply them before queries are allowed. If a replica is offline too long, deletion markers and replication logs must be retained long enough to prevent stale data from returning during repair. This belongs to restore design; a single `DELETE` cannot promise it.

“Cryptographic erasure” is sometimes proposed as deleting a key instead of overwriting every byte. It only makes sense if every sensitive copy is actually encrypted with the corresponding isolated key, every key copy/backup is controlled, and no plaintext remains in logs, caches, or exports. Until those assumptions are proven, deleting a key is not evidence that the data has disappeared.

## Access permissions need review over time

A role matrix is not just a diagram for the day the system starts. Permissions change as teams are added, old jobs are removed, schemas grow, or someone receives temporary access to investigate an incident.

A permission review can ask:

1. Which identities connect directly, and which ones are shared? Can an action be tied to a specific actor?
2. What objects and operations do the app, reports, migrations, and backups actually need? Are any grants broader than the real task?
3. Who can read PII through a table, view, function, log, export, or backup—not just through the main screen?
4. Who can grant privileges, change role membership, use keys, or remove audit evidence?
5. When temporary access expires or a team member leaves, can credentials, sessions, and copied keys/logs be revoked?

RLS is useful when two users share a table but should see different rows. Still, test the policy under the actual application role; a query run as the owner or a privileged role may not be subject to the same restrictions. Do not treat RLS as a blanket guarantee without checking the engine’s exceptions.

## Check your understanding

Customer 42’s email is gone from the primary and main screen. The replica is five minutes behind, the materialized view refreshes hourly, and PITR backups are kept for 14 days. Have we proved the email is completely deleted? What else must we check?

**Answer:** no. The primary proves only one copy’s state at one point in time. Wait for the replica to pass the log position containing the delete; refresh/rebuild the view and compare at the same watermark; account for logs/backups that may retain the old value until expiration; and test restore to ensure the delete is reapplied before the data is served. Also check whether audit/log records contain the raw email and who can read them. If policy allows data to remain in backups for a stated period, state that period and the restore condition instead of calling it “deleted everywhere.”

One more question: does enabling TLS encrypt data everywhere? No. Correctly configured TLS protects the network path; at-rest protection, role privileges, key management, logs, and backups are separate layers.

## Further reading

- [How do we know our data and guarantees are still correct?](/en/notes/database/database-correctness-testing-and-audits/) — use invariants, reconciliation, and restore tests to verify outcomes.
- [Database backups and recovery objectives](/en/notes/database/database-backups-and-recovery-objectives/) — retain backups and logs according to recovery goals.
- [Database restore and point-in-time recovery](/en/notes/database/database-restore-and-point-in-time-recovery/) — understand how recovery can bring old data back.
- [Materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) — update or rebuild derived data.
- [Replication, consistency, and anti-entropy](/en/notes/database/replication-consistency-and-anti-entropy/) — track replicas and deletion records when nodes lag.
- [Design a Database and Defend Each Decision](/en/notes/database/database-design-case-study/) — see privileges, logs, retention, and recovery in one end-to-end design.

**Book sources:** *Designing Data-Intensive Applications*, second edition, Chapter 1, “Data Systems, Law, and Society” (PDF pp. 48–49) for storage risk and data minimization; Chapter 14: database-relevant passages in “Privacy and Tracking” (PDF p. 613), “Privacy and Use of Data” (pp. 616–617), the data-minimization principle in “Legislation and Self-Regulation” (p. 620; without interpreting regulation), and the summary (pp. 621–622). Predictive analytics, discrimination, surveillance, social power, and legal analysis are not carried into this database note.

**Implementation references:** PostgreSQL 18 on [roles](https://www.postgresql.org/docs/18/user-manag.html), [privileges](https://www.postgresql.org/docs/18/ddl-priv.html), [row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [encryption](https://www.postgresql.org/docs/18/encryption-options.html), [TLS](https://www.postgresql.org/docs/18/libpq-ssl.html), [logging](https://www.postgresql.org/docs/18/runtime-config-logging.html), and [`VACUUM`](https://www.postgresql.org/docs/18/sql-vacuum.html); MySQL 8.4 on [access control](https://dev.mysql.com/doc/refman/8.4/en/access-control.html), [TLS connections](https://dev.mysql.com/doc/refman/8.4/en/using-encrypted-connections.html), [InnoDB at-rest encryption](https://dev.mysql.com/doc/refman/8.4/en/innodb-data-encryption.html), [server logs](https://dev.mysql.com/doc/refman/8.4/en/server-logs.html), [password logging](https://dev.mysql.com/doc/refman/8.4/en/password-logging.html), and [binary log retention](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html).
