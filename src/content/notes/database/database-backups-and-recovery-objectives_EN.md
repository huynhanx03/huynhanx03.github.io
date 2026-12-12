---
title: "What kinds of data loss should a backup protect against?"
category: "Database"
tags: ["database", "backup", "recovery", "rpo", "rto"]
description: "Distinguish backups from replicas and crash recovery, then choose backup types, retention, and logs for acceptable data loss and recovery time."
updated: 2026-11-05
translationKey: "database/database-backups-and-recovery-objectives"
---

An operator accidentally deletes the orders table. The statement commits, the application writes more data, and the replica receives the change too. The server is still running. The replica is still in sync. Neither has the orders table anymore.

The question is not simply “Do we have a copy?” It is: **which copy still contains the state from before the deletion, and how long will it take to make that state usable again?** We need to understand which failure we are protecting against before choosing a backup and a retention schedule.

## Different protection layers handle different failures

Crash recovery, a replica, RAID, and a backup can all exist in one system, but they cover different failure domains.

| Mechanism | Helps when | Does not by itself recover from |
| --- | --- | --- |
| Crash recovery through WAL or a redo log | A process or machine stops mid-write and the database must return its files to a consistent state | A user deletes committed data, a disk or site is lost, or a logical mistake is committed |
| Replica | The primary node fails and service needs to move to another node; data loss depends on synchronous or asynchronous replication | A valid delete, application bug, or corrupt data copied to the replica |
| RAID or a mirror | A disk fails within the protected configuration | Loss of the whole machine, logical errors, deletes, corruption written to every disk, or an attacker who can delete both |
| Independently retained backup | Data must be rebuilt from an older point after a logical error, machine loss, or site loss | Data newer than the backup unless logs are available; the outage during restore |

WAL in [write-ahead logging and crash recovery](/en/notes/database/write-ahead-logging-and-recovery/) helps the database recover a consistent state after a crash. It does not automatically retain an unlimited history from which we can select an arbitrary old state. A replica usually copies new changes; that helps us switch nodes quickly, but it also carries a valid delete along. RAID holds a copy at the device layer, not a database history that can be rolled back.

A backup therefore needs to live outside the failure domain it is meant to protect against. If the database administrator’s credentials can delete every backup, or every backup sits on the database’s disk, some failures can remove both.

### Replicas keep current state; backups preserve a way back

Replication and backup can share parts of an infrastructure: a database can store replication logs elsewhere, pair them with periodic snapshots, and use that sequence to rebuild a node. Their goals remain different. A replica tries to follow the active state, so a valid deletion is propagated to it. A backup retains older points that let us choose a state from before an incident. They complement each other; neither replaces the other.

Some engines keep immutable snapshots in the database's own storage for internal operations. If such a snapshot is on the same device or in the same failure domain as the primary data, it is not an independent backup against that storage loss. For longer history, older snapshots and archived logs may be cheaper on object storage while the primary tier keeps current state. Recovery still requires confirming that the snapshot and logs form a consistent chain, then testing restoration with the engine's supported procedure.

## Start with the failure, not the tool name

Before choosing a backup method, write down what can go wrong. A plan for a failed disk may not help with an accidental delete; a plan for a software fault may not help if the account storing backups is compromised.

| Hypothetical failure | What needs protection? | Questions for the plan |
| --- | --- | --- |
| Process or machine stops unexpectedly | Confirmed commits and consistent database files | Can the engine replay its log? Does durable-write behavior rely on trustworthy storage? |
| One disk fails | Ability to keep running or recover quickly | Do RAID or a replica reduce the outage? Is there an independent backup for a larger failure? |
| A user deletes a table or writes bad data | A state from before the mistake | Is there a base backup and enough continuous log to stop before the delete? |
| A machine or site is lost | A copy in another failure domain | Is the remote copy recent enough, accessible, and covered by a procedure that can restore service? |
| Ransomware or a compromised account | A clean copy the attacker cannot delete with the primary data | Are accounts, write permissions, network access, and retention boundaries separated? |
| Silent data corruption | A clean point from before the problem was detected | Are older generations retained long enough to find the fault and verify data correctness? |

This is not an exhaustive disaster list. It makes one principle concrete: each recovery objective needs a specific scenario. “We have a replica” answers whether we can switch nodes quickly; it does not answer how to restore to before yesterday’s delete.

## RPO and RTO describe different limits

**RPO (Recovery Point Objective)** is the data point the system must be able to recover to after a failure. Put simply: how much of the newest data can the organization tolerate losing? **RTO (Recovery Time Objective)** is the time limit a system can spend in recovery before operations are affected. These are scenario-specific targets, not names for backup methods. [NIST defines RPO](https://csrc.nist.gov/glossary/term/RPO) as the point in time to which data must be recovered; its [RTO definition](https://csrc.nist.gov/glossary/term/rto) connects recovery time to impact on operations.

Suppose a store can tolerate losing no more than five minutes of confirmed orders if it loses an entire site. That is an RPO target of five minutes for that scenario. If a full restore must take no more than 45 minutes before customers can order again, that is an RTO target of 45 minutes. The organization must validate these numbers; they do not follow just from scheduling a backup every five minutes or from measuring file-copy speed.

RTO includes several steps: detect the failure, obtain credentials and encryption keys, provision a host, restore the base backup, replay logs, verify the data, and reopen traffic. Measuring only backup-copy time omits most of the work. The next note will cover restore procedures in more depth; here we use the two targets to choose and evaluate a plan.

| Failure | A possible target | Mechanisms to evaluate |
| --- | --- | --- |
| A process crashes while its disk remains healthy | Low RPO for acknowledged commits; short recovery time | Engine crash recovery and reliable flushes to storage |
| A disk or primary node fails | Low RTO to resume service | RAID or a replica can help availability; a backup is still needed for broader data loss |
| An accidental delete at 10:00 | Restore to 09:59:59 without losing earlier data | A base backup from before 10:00, continuous logs, and an exact stopping point |
| An entire site is lost | RPO based on lag in the remote copy; RTO based on access and restore time | Backup and logs in another failure domain, plus usable credentials and keys at the recovery site |

RPO does not need to be the same for every table or every incident. A store might tolerate losing a minute of cart data but not a minute of confirmed payment history. Separate targets make the design intentional; a single “database RPO” can hide the hardest recovery scenario.

## Choose backups across independent dimensions

“Physical backup” does not tell us whether the backup is full or incremental. “Hot backup” does not say which minute in time can be recovered. Treat these as separate dimensions:

| Dimension | Choices | Meaning and trade-off |
| --- | --- | --- |
| Data representation | Logical or physical | Logical backup records database objects and data in a structured form; it is often easier to select tables or schemas and move across architectures. Physical backup copies files in the database layout; it is often faster to restore and more compact, but more closely tied to compatible formats, engines, and versions. |
| Time coverage | Full or incremental | A full backup establishes a complete point for the selected scope. An incremental backup records changes since an earlier point; it saves storage and backup time but requires keeping the right dependent pieces for recovery. |
| Effect while taking it | Hot/online or cold/offline | Online backup reduces the time the database must stop serving, but must create a consistent state while writes continue. Offline backup is simpler to coordinate but requires accepting downtime. |
| How a point-in-time image is made | Database-aware backup or filesystem snapshot | A snapshot can expose a filesystem image at a point in time using copy-on-write, but that alone does not prove several database files form a valid state. |

A logical dump is like a description of how to recreate schema and data using database-level operations. It can be convenient for migration or partial restore, but loading and interpreting the data may take longer. MySQL 8.4 describes logical backups as more portable and often slower and larger than physical backups; physical backups are often faster and more compact but depend on machine and engine layout. These are characteristics of the documented MySQL methods, not guarantees for every tool or workload.

PostgreSQL 18 describes three main approaches: SQL dump, filesystem-level backup, and continuous archiving. An SQL dump recreates a database from SQL commands; a plain file-level copy is not a usable backup if taken arbitrarily while the server is running. The pg_basebackup tool creates a base backup from a running cluster using PostgreSQL’s supported protocol. So do not copy an active data directory with a generic file-copy command and assume it is equivalent to a database-aware backup tool. [PostgreSQL 18: Backup and Restore](https://www.postgresql.org/docs/18/backup.html), [SQL Dump](https://www.postgresql.org/docs/18/backup-dump.html), [File System Level Backup](https://www.postgresql.org/docs/18/backup-file.html), [pg_basebackup](https://www.postgresql.org/docs/18/app-pgbasebackup.html).

One scope detail is easy to miss: pg_dump exports **one database**. If you need the whole cluster and shared objects such as roles or tablespaces, PostgreSQL directs you to pg_dumpall. So a backup plan should say whether it covers one database, the whole cluster, or a selected set of tables; without shared roles or tablespaces, table data may exist while the restored environment still differs from the original. [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html), [pg_dumpall](https://www.postgresql.org/docs/18/app-pg-dumpall.html).

“Full” and “incremental” describe relationships between data points. An incremental chain may depend on a full backup and earlier backups. In some products, a differential backup contains changes since the latest full backup; names and restore rules depend on the tool, so check that tool’s contract. In PostgreSQL 18, an incremental pg_basebackup cannot be used directly: it must be combined with its earlier dependent backups using pg_combinebackup. MySQL 8.4 describes binary logs as a source of changes after a full backup for incremental or point-in-time recovery. Do not assume that a file named “incremental” in two products has the same format or restore rules.

## A backup taken online still needs a consistent state

If a backup reads one table at 10:00 and another at 10:07 while writes continue, the result may not correspond to any actual database state. Database-aware backup tools use snapshots, locks, or log protocols to make the pieces form a valid state. “Online” means the system remains running; it does not mean that every way of copying files while it runs is consistent.

MySQL 8.4 mysqldump with the --single-transaction option uses a consistent read for InnoDB: the dump sees one transactionally consistent snapshot while other InnoDB writes continue. But that condition does not magically apply to every storage engine. If the dump includes nontransactional tables, they must not change during the dump to keep consistency. Concurrent DDL such as dropping or changing a table also has to be avoided under the tool’s constraints. [MySQL 8.4: mysqldump and --single-transaction](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html), [Establishing a Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html).

Likewise, a filesystem snapshot captures blocks at one time according to the storage system’s capabilities. If a database is updating several related files, an uncoordinated snapshot can be like unplugging power and copying the disk. Some engines can use logs to recover a crash-consistent state; that is still different from an application-consistent backup at a committed transaction point. MySQL says filesystem or third-party software provides snapshots, not MySQL itself; PostgreSQL also specifies strict requirements for file-level backups. Use a tool or procedure supported by the database.

## Logs turn an older base backup into a newer recovery point

A full backup from Sunday night gives us a database image from Sunday night. With only that image, Monday’s and Tuesday’s orders are missing from a restore. To move closer to the failure time, a database can record and retain change logs from after the base backup.

~~~mermaid
timeline
    title Base backup, continuous log, and accidental delete
    Sunday 01:00 : Base backup completes
    Monday : WAL or binary log is retained continuously
    Tuesday 09:59 : Last good point before the incident
    Tuesday 10:00 : DROP TABLE commits and propagates to replica
    Tuesday 10:05 : The incident is detected
~~~

For PostgreSQL PITR, we need a base backup and the WAL segments required during and after that backup; recovery replays WAL to a chosen target. If a required log segment is missing, the recovery chain breaks. PostgreSQL also warns us to keep older base backups that later incremental backups depend on and to track those relationships. More frequent base backups can reduce the amount of WAL to replay, but increase the cost of creating and storing base backups. [PostgreSQL 18: Continuous Archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html).

With MySQL 8.4, a full backup and retained binary logs can restore data to a point in time or position before the incident. We need to know where the logs start relative to the full backup and retain every file after that point. Purging logs just to recover disk space may remove the only material that can restore newer changes; if the server has replicas, purging must also account for how far they have read. [MySQL 8.4: Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html), [Point-in-Time Recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).

This is why a retention policy must keep **the whole required chain**, not just the most recent backup file. To recover to Tuesday 09:59, we need a suitable base backup and every required WAL or binary log from the base-backup point up to just before the delete. Choosing the target and performing the restore belong in the next note; here the key insight is that one missing log can make a newer recovery point unusable.

## Retention, encryption, and access boundaries

Keep backups long enough for an incident to be detected before every clean copy is overwritten. If silent corruption starts on Monday but is found on Friday, the newest full backup may already contain bad data. Keeping multiple generations gives us a way to return to a point before the fault, but each generation costs storage, and incrementals may depend on an older base.

A backup contains sensitive data just like the primary database. Encrypt it in transit and at rest, limit who can read, write, or delete it, and protect encryption keys separately from the backup. Separate accounts or storage, read-only or immutable copies, and offline copies can prevent a production incident from erasing history. But excessive isolation can also prevent an authorized operator from obtaining the key at recovery time. The protection process must satisfy both sides: attackers should not be able to change or delete copies easily, while legitimate operators can still restore them.

Logs also need protection. WAL and binary logs can contain information about all database changes; they are both recovery material and sensitive data. Do not treat them as harmless side files that can be stored less securely than the backup.

## A backup file does not prove the database can be restored

A green job may only mean that a tool produced a file. It does not prove that the file is readable, logs join correctly, keys remain available, versions are compatible, or restored data is correct for the application.

Check different layers:

- **File integrity:** Checksums or a manifest can detect some transfer and storage errors. PostgreSQL pg_verifybackup checks a base backup against its manifest, but the documentation says this cannot replace every check a running server performs when using the backup.
- **Chain continuity:** Confirm the backup completed, required logs were archived, and no gaps remain; monitor the age of the base backup and archive lag.
- **Restore capability:** Restore into an isolated environment, then measure the entire process from the start of the procedure until the database is ready.
- **Data correctness:** Check schema, critical values, constraints, and queries the application needs. A database that starts does not necessarily contain the right data at the right point.
- **Operational readiness:** Confirm credentials, storage access, decryption keys, engine configuration, and responsible people still exist.

PostgreSQL recommends test restores even when pg_verifybackup succeeds, then checking that the database works and contains the correct data. That is how RTO becomes a measured number instead of an estimate based on file size. [PostgreSQL 18: pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html).

## Check your understanding

A full backup completed Sunday at 01:00. Every WAL or binary log after the backup has been retained through Tuesday 10:05. At 10:00 Tuesday, a table deletion commits; the team discovers it at 10:05. The store wants to keep orders from before the delete and can tolerate losing changes after 09:59:59. A replica has received all of the latest changes.

Should the team choose the replica or the backup? What pieces are needed to rebuild the state from before the delete? And what still needs to be tested before claiming the RTO has been met?

**Answer:** The latest replica has received the delete, so it does not provide the old state. Use Sunday’s full backup as the base, apply the required logs, and stop immediately before the delete at 10:00. Before claiming recovery succeeded, verify that the log chain is continuous, keys and credentials are available, the restored database contains the correct data, and the measured time—including validation and restoring service—fits the RTO. A backup that exists but lacks logs or has never been test-restored does not prove the requirement is met.

## Sources

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 6, PDF p.222, “Backups and Replication” callout: replication logs can be archived and paired with snapshots; replication propagates deletes while backups preserve historical state; internal snapshots may share storage with the database.
- *Database Internals*, Chapter 1, PDF pp.32–35: recovery manager, volatility of RAM, and why in-memory stores need disk backups; logs plus backups create a snapshot; checkpointing reduces the amount of log to replay. Detailed crash recovery is linked from [Write-Ahead Logging and Crash Recovery](/en/notes/database/write-ahead-logging-and-recovery/).
- [PostgreSQL 18: Backup and Restore](https://www.postgresql.org/docs/18/backup.html), [SQL Dump](https://www.postgresql.org/docs/18/backup-dump.html), [File System Level Backup](https://www.postgresql.org/docs/18/backup-file.html), [Continuous Archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html), [pg_basebackup](https://www.postgresql.org/docs/18/app-pgbasebackup.html), [pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html).
- [MySQL 8.4: Backup and Recovery Types](https://dev.mysql.com/doc/refman/8.4/en/backup-types.html), [Establishing a Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html), [InnoDB Backup](https://dev.mysql.com/doc/refman/8.4/en/innodb-backup.html), [Point-in-Time Recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).
- [NIST: RPO](https://csrc.nist.gov/glossary/term/RPO), [NIST: RTO](https://csrc.nist.gov/glossary/term/rto).
