---
title: "From Backup to a Database Back in Service"
category: "Database"
description: "Follow a restore from its base backup and logs through target selection, validation, and a safe return to application traffic."
updated: 2026-10-27
translationKey: "database/database-restore-and-point-in-time-recovery"
---

An accidental DELETE committed at 14:05. If we have a 09:00 backup and complete logs afterward, we can rebuild the database close to 14:05 while preserving every valid transaction before the deletion. But “we have a backup” is not enough. We need to know which state it represents, where its logs begin, how the engine selects a stopping point, and how to prove the recovered copy is usable.

The previous note helped choose a backup type and set RPO/RTO goals. Here we follow the recovery path: restore the base, replay changes, stop before the harmful transaction, validate the result, and only then let the application connect.

## A base and the history that follows it

A base backup is a starting point; it may not contain everything the database needs to open immediately. A physical backup may need engine recovery or logs generated while the backup was taken. Later logs move the state from that point to later times.

Imagine a store has a consistent base backup from 09:00. Until 14:05, the database records new stock, an address change, a payment, and finally an accidental DELETE. To keep the valid changes and omit the deletion, restore the base, replay history in order, and stop just before the deletion event.

~~~mermaid
timeline
    title Recover to just before the destructive transaction
    09:00 : Consistent base backup
    09:00–14:04 : Replay the continuous log chain
    13:58 : Latest valid transaction
    14:05 : Accidental DELETE — do not replay
    14:12 : Validate the candidate, then cut over
~~~

The logs must connect to the coordinate recorded by the backup, remain continuous through the target, and belong to the correct cluster or server history. A missing or corrupt log, version mismatch, or log from another history branch can stop recovery or produce an unintended state.

Before restoring, inspect the backup’s own manifest and metadata: engine version, sizes and checksums, consistency point, full and dependent incremental backups, tablespaces or files outside the data directory, encryption keys, and required extensions or plugins. Do not infer coordinates from file creation times or server state after restoring.

## Consistency is the point from which logs can safely continue

A consistent base represents a recoverable database state. For a PostgreSQL physical backup, files copied while the server runs do not have to look like a perfect cold copy: WAL contains the information needed to bring the file set to a consistent state during replay. But WAL required for the backup interval and later recovery must remain readable. A SQL dump is a different, logical backup; it cannot serve as the base for WAL replay.

With MySQL, identify the backup type and how its tool records the binary log or GTID coordinate. A logical dump with a consistency point and a prepared physical backup are not the same file set. Copying a few raw files into the data directory does not replace InnoDB’s or the backup tool’s protocol.

Keep three points distinct in the manifest:

1. **The base’s consistency point:** the time or coordinate represented by the backup after it has been restored and prepared correctly.
2. **The log starting point:** the first position to replay so changes after the base are not lost and changes already in the base are not applied twice.
3. **The recovery target:** the desired time, transaction boundary, LSN, GTID, or event position.

A wrong starting point can omit a transaction or replay one already present in the base. A target earlier than the base’s completion cannot be produced from that base; choose an older one.

## Check the log chain before replaying it

PostgreSQL needs the WAL sequence from the point required by the base backup through the target, and may need timeline history files. MySQL needs binary logs beginning at the coordinate recorded by the backup and continuing without a gap through the target. Segment names, byte positions, and the meaning of “the next point” differ between the engines.

A gap means we do not know all changes in that interval. The database may be recoverable to an earlier consistent state, but we cannot claim it reached the requested target. Do not silently skip a missing segment and call the result successful. If the remaining log range is usable, choose an earlier target; otherwise find another base or report the possible data loss clearly.

After archive recovery, PostgreSQL creates a new timeline when it continues accepting writes. A timeline is a history branch; from the fork onward, its WAL may differ from the original branch. History files describe how branches connect. If you try several targets, preserve the old archive and record the selected timeline; the default latest timeline is not necessarily the history you need.

## Select the stopping point using the engine’s rules

“14:04” may not be precise enough: transactions can be close together, time zones can differ, and timestamps may not have enough resolution. When possible, find the faulty event in the log and select the transaction boundary or coordinate immediately before it. A named restore point or marker recorded in a runbook is easier to identify when planned ahead.

Distinguish when a statement starts, when its transaction commits, and where its log event sits. A deletion may start at 14:05 and commit later. “Just before the destructive transaction” usually means keeping every transaction committed before it and excluding that transaction.

### PostgreSQL 18: base backup, WAL, and a recovery target

Archive recovery uses a physical base backup and WAL. On the restored copy, <code>restore_command</code> retrieves segments from the archive; a <code>recovery.signal</code> file tells the server to run targeted recovery. You can specify a target by time, named restore point, transaction ID, or LSN; choose only one type. These settings are checked against PostgreSQL 18 documentation.

~~~ini
restore_command = 'cp /archive/%f %p'
recovery_target_time = '2026-10-27 14:04:59+07'
recovery_target_inclusive = off
recovery_target_action = 'pause'
~~~

<code>recovery_target_inclusive = off</code> asks recovery to stop just before the specified time, LSN, or transaction ID. The target still has to match the real boundary; an approximate timestamp cannot identify a harmful business operation by itself. Include an explicit offset or time zone to avoid interpreting different local times.

By default, PostgreSQL replays WAL through the end of the available history. With a target configured, <code>recovery_target_action = 'pause'</code> can hold the server there so an operator can inspect the data before ending recovery. <code>promote</code> ends recovery and allows connections; do not promote just because the server started. If the archive ends before the target is found, recovery has not reached that target. Check for a missing segment, wrong target, or wrong timeline before changing the configuration.

After validation, finish recovery using the chosen procedure. PostgreSQL creates a new timeline for subsequent writes; retain the old branch’s archive and history files in case you need to return to it. Do not run the recovered copy and the old primary simultaneously as independent writers.

### MySQL 8.4: restore a full backup, then replay binary logs

MySQL PITR commonly restores a full backup, then uses <code>mysqlbinlog</code> to read and replay binary logs to the target. Use the coordinate recorded by the backup and ensure the logs are continuous from that point. Replaying a log executes its recorded changes again, so it may contain DDL and other valid transactions we want to keep.

Use timestamps to locate the suspicious range, not as the final replay boundary. MySQL 8.4 interprets time options in the local time zone of the machine running <code>mysqlbinlog</code>. The documentation recommends inspecting a short interval around the incident to find its file, event, and position, then using positions for replay. A stop position is a byte offset. Events starting at or after it are excluded; an event that started earlier but ends at or beyond the offset is still the last event processed. To omit the faulty event, stop at its start position; do not stop inside it.

~~~sh
mysqlbinlog --start-datetime="2026-10-27 14:03:00" \
  --stop-datetime="2026-10-27 14:07:00" --verbose binlog.000417

mysqlbinlog --start-position=START_POSITION_FROM_BACKUP \
  --stop-position=POSITION_OF_BAD_EVENT binlog.000417 \
  | mysql --host=recovery-db.example
~~~

Replace START_POSITION_FROM_BACKUP and POSITION_OF_BAD_EVENT with coordinates from the manifest and binlog; do not run the example as written. If replay spans multiple files, list them in order and set the stop position on the last file according to <code>mysqlbinlog</code> rules. Apply the sequence through one connection. Never replay on the serving primary: the wrong boundary can execute the destructive operation itself.

Timestamps help locate an event; they do not replace a binary log coordinate. With row-based logging, an event may appear as row data rather than familiar SQL. When you cannot identify the faulty transaction confidently, restoring to a separate instance, isolating it, and comparing states is safer than experimenting on production.

## Validate integrity and application readiness

“Server started” proves only part of the recovery. Check the result in layers:

- **Artifacts:** all required files exist; checksums and manifests pass; logs are continuous; decryption keys work; and tools match the expected version.
- **Engine:** the server finished recovery at the intended target; logs show no missing WAL/binlog, page, tablespace, or index errors.
- **Database:** schemas, tables, indexes, constraints, extensions, and important data are present. Run checks suited to the engine; for example, <code>pg_verifybackup</code> checks a backup against its manifest but does not replace starting a server from that backup.
- **Business rules:** verify important invariants, such as a balanced ledger, a valid order for every payment, or no records beyond the chosen point.
- **Application:** run queries and health checks; verify credentials, permissions, time zones, DNS, connection pools, and latency while caches are cold.

A row count is one signal, not complete proof. A table can have the same number of rows while holding wrong values or missing relationships. If you only need to rescue one table, restore a separate candidate and plan the merge: later transactions may have updated several related tables together.

## A cutover changes both data and traffic

Once the candidate passes validation, return the system to one writer. If the old primary accepted writes after the target, those changes do not appear automatically on the candidate. Switch the old write path to read-only or fence the node, decide how to reconcile later transactions, and only then change the endpoint. Fencing helps prevent both machines from being treated as primary.

A cutover also includes credentials and secrets, DNS or proxies, connection pools, background jobs, replicas, monitoring, and the backup policy for the new history. After recovery is promoted, timeline or GTID history may branch; do not reconnect the old copy as if nothing happened. Record the source backup, target, final coordinate, validation, cutover approval, and transactions needing reconciliation.

Measure RTO from incident start until the business function works, not merely until the database process opens a port. Record download, prepare, replay, validation, cache warmup, and cutover times separately. Actual RPO is the data interval between the incident and the last point recovered, not necessarily the retention value in a policy.

## Restore drills reveal untested steps

A useful restore drill starts as if the source machine were gone: retrieve the artifact and key from backup storage, build an isolated environment, follow the runbook, locate the target, validate it, and rehearse cutover. Record step durations, capacity, permission or version failures, missing logs, and unanswered runbook questions. Creating a backup without ever reading and opening it does not prove the recovery path works.

Practice different incidents: volume loss, machine failure, accidental deletion, a corrupt latest backup, a missing log, lost credentials, or the wrong timeline. You can try several targets, but each attempt needs a fresh candidate or a restart from a clean base; replay changes the candidate’s state.

## Check your understanding

**The base backup is from 09:00, the accidental deletion committed at 14:05, and logs are available only through 13:20. Can we recover to 14:04?**

No. We can recover only to the latest point the base and logs still support, assuming the chain is continuous and valid through that point. Changes after 13:20 are not proven replayable. Find the missing logs or another base; otherwise report the possible data loss clearly.

**MySQL has <code>--stop-datetime</code>; why look for a position anyway?**

Time is useful for narrowing the log, but it uses the utility host’s local time zone and several events can be close together. MySQL recommends using the time range to locate a position, then using <code>--start-position</code> and <code>--stop-position</code> for the exact replay range.

**The candidate reached its target and every table opens. Is it ready for cutover?**

Not yet. Validate business invariants, application behavior, the old write source, transactions after the target, and how traffic will return to a single primary. Restoring database state and restoring product service are related but separate parts of recovery.

References: [PostgreSQL 18: continuous archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html), [WAL recovery configuration and targets](https://www.postgresql.org/docs/18/runtime-config-wal.html), [pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html), [MySQL 8.4: PITR with binary logs](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-binlog.html), [PITR using event positions](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-positions.html), and [mysqlbinlog](https://dev.mysql.com/doc/refman/8.4/en/mysqlbinlog.html).
