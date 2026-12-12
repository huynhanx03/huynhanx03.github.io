---
title: "Redis Persistence, Replication, and Data Safety"
category: "Database"
description: "Compare RDB/AOF, understand fork and rewrite, and learn async replication's acknowledged-write loss window."
updated: 2026-10-18
translationKey: "database/redis-persistence-replication-and-safety"
---

Redis may serve a rebuildable cache or data an application cannot afford to lose. Those goals need different durability policies. Persistence creates disk state; replication keeps replicas; neither promises that every write acknowledged to a client survives every failure.

## RDB snapshots

RDB creates a point-in-time snapshot of the dataset. It is compact for backups or fast loading and causes less continuous writing, but a failure between snapshots can lose recent changes. `BGSAVE` commonly forks a child to write; copy-on-write means pages changed after the fork must be kept separately, so memory can rise with write volume during the save. Slow fork or insufficient memory can cause latency or OOM.

Distinguish a snapshot from a verified backup. Redis creates a temporary file and replaces the target after the save completes; but a single copy on the same volume means a volume failure can remove both primary data and snapshot. Copy snapshots to independent storage, verify checksums/metadata, try loading one on a separate instance, and record recovery time. For write-heavy workloads, measure peak memory during the fork because copy-on-write can push total RAM beyond the currently used dataset size.

Redis can take snapshots when a write-count threshold is met within a time window, or on demand with `BGSAVE`. For example, `save 900 1` means at least one change within 900 seconds schedules a snapshot; it is a trigger condition, not a backup schedule or completion deadline. `BGSAVE` lets a child process write while the server continues handling commands; `SAVE` writes synchronously and blocks client command processing until it finishes. Both consume resources, so choose based on acceptable pauses, free disk space, and peak copy-on-write memory.

## AOF and rewrite

AOF records a command stream for replay; `appendfsync` sets the tradeoff between latency and the amount of data at risk on crash. `always` requests an fsync after each write batch, `everysec` groups fsyncs by interval, and `no` leaves flush timing to the operating system. AOF is easy to replay but can grow large. Rewrite creates a compact AOF equivalent to the current dataset instead of retaining the full history; it may also use fork/copy-on-write. If both RDB and AOF are enabled, Redis uses AOF to reconstruct the dataset because it reflects the latest appended writes.

Rewrite does not simply delete the file currently being written. Redis keeps accepting writes while creating a new base, retains additional writes in an incremental log, and then changes a manifest so startup combines the correct pieces. Since Redis 7, AOF uses multiple files and a manifest; do not delete one file based on guesswork. If the final file is truncated by a full disk, `redis-check-aof` can repair the tail in supported cases, but make a copy before changing the original. Monitor free space, rewrite duration, fsync latency, and write errors.

Since Redis 7, AOF consists of a base file, incremental files, and a manifest describing replay order. After rewrite, Redis updates the manifest so startup reads the correct set of files. Do not delete or rename individual files: that can remove history needed to reconstruct the dataset. When reclaiming space, use a Redis-supported operation and check AOF state, free disk space, and backups first.

The fsync modes represent different risk policies: `always` requests the most frequent synchronization and can raise latency/I/O; `everysec` is a common compromise but still has a loss window if the kernel, machine, or drive fails; `no` delegates flush timing to the OS, reducing synchronous work while making the RPO harder to predict. A mode name cannot guarantee that a controller or drive truly retained data after a flush. AOF rewrite collapses repeated updates to the same key into its current state, reducing file size and replay time; it still needs disk headroom, CPU, fork, and copy-on-write memory. At startup, Redis chooses persistence files according to configuration/version; inspect logs and rehearse the restore path instead of guessing which file will be used.

## Asynchronous replication

Redis replication is generally asynchronous: a primary can acknowledge a command before a replica receives and applies it. A sudden primary failure may lose an acknowledged write if failover selects a replica without that write. `WAIT` asks for acknowledgments from a number of replicas at an offset but does not turn replication into consensus or guarantee that data has been fsynced durably on every node. `WAITAOF`, in supported versions, can wait for fsync under specific conditions; read its precise guarantees and limits.

A replica remembers a replication ID and the offset it has applied. On reconnect, `PSYNC` requests the missing portion from the replication backlog; if the history is no longer there or the ID does not match, both sides need a full resynchronization. Full sync creates and transfers a snapshot while buffering new writes to send after the replica loads it; this consumes substantial disk, network, CPU, and memory. A backlog too small for the outage duration/write rate increases full syncs. Check `INFO replication`, `ROLE`, offsets, lag, and sync status instead of only checking the TCP connection.

Full sync combines a snapshot with writes that arrived after synchronization began. The replica requests synchronization; the primary creates a snapshot, retains new writes in a backlog, sends the snapshot, then streams the backlog until the replica catches up. A replica receiving a snapshot may not yet have the newest data, so a connected socket alone is not enough to route reads. Concurrent syncs add fork, copy-on-write, RAM, disk, and network costs. Build the memory budget from peak dataset size, client/replication buffers, persistence workload, and pages that may be copied while a snapshot runs; one fixed RAM percentage does not fit every workload. A replica tree can reduce direct streams from the primary, but downstream nodes depend on intermediate replicas' availability and latency. Redis OSS replication sends changes from primary to replica.

After a write that needs stronger acknowledgment, a client can send `WAIT` or `WAITAOF` on the **same connection**. Redis associates the wait with earlier writes from that connection; calling it on another connection does not confirm the write of interest.

```text
SET order:501 status paid
WAIT 1 1000
```

`WAIT 1 1000` waits up to 1000 ms for at least one replica to acknowledge processing the relevant replication offset. Its reply is the number of replicas that actually acknowledged; the application should treat the threshold as met only when the reply is `>= 1`. A reply of `0` does not mean the primary rolled the write back: the write may already have executed, so a timeout is an uncertain result.

To wait for AOF fsync, Redis 7.2+ provides `WAITAOF`:

```text
SET order:501 status paid
WAITAOF 1 1 1000
```

The reply is `[local_fsync_count, replica_fsync_count]`. For these thresholds, the client must check that both the first value and the second are `>= 1`; local AOF must be enabled, and the replica also needs AOF configured to confirm its fsync. A timeout returns the counts achieved; it does not roll back a write. `WAIT` confirms replica processing, while `WAITAOF` confirms that earlier writes on the connection have been fsynced by the number of nodes in its reply. Both improve practical safety but do not make Redis strongly consistent: a failover can still select a branch without the write, depending on topology and persistence policy.

Failover adds another issue: Sentinel/Cluster selects a new primary using its own mechanism, but cannot recover data already lost from the old branch. Clients must handle reconnects, idempotent retries, and replies lost after a write has executed. Understand fencing and post-failover write authority for the deployment topology.

A replica can serve reads with lag, but read-after-write is not automatic when reading from a replica. The replication backlog supports partial resynchronization; if the gap is too large, the replica needs a full sync and snapshot transfer.

## Failover, backups, and recovery drills

Sentinel/Cluster/orchestrators can promote a replica, but topology and failure detection cannot know every write every client has observed. Choose a realistic RPO/RTO, configure persistence, keep backups outside the instance, monitor replication lag/AOF errors/fork latency/disk, and rehearse recovery. `appendonly yes` on one machine is not an independent backup; a replica does not protect against a propagated delete.

When replacing a node, let Sentinel or Cluster manage discovery and promotion according to the configured topology. For a manual failover, block writes to the former primary before opening the new primary so two branches cannot accept independent writes. Check replication offsets, persistence, and the state of the replica being promoted; it may not have received the latest write that a client saw acknowledged. Use a consistent snapshot to rebuild a replacement node instead of copying persistence files while they are being written.

RPO is the maximum amount of writes that may be lost; RTO is the time until service is restored. RDB interval, AOF fsync, replication lag, failure detection, replica selection, snapshot loading, and endpoint changes all contribute to those values. A plan must test both “the file can be restored” and “the application resumes correctly”: create a backup, verify its hash, load it into an isolated instance, check invariants, measure recovery time, and rehearse rollback.

When a file may be corrupt, distinguish validation from repair. The AOF checker can truncate at the first incomplete command when run in repair mode; commands after that point will not be replayed, so keep the original and estimate the possible data loss. The RDB checker can detect a damaged snapshot but cannot reconstruct its missing data. Multiple independent backups and restore drills matter more than expecting one repair command to recover everything. Checker names and invocation can change by release; confirm the binary shipped with the Redis version in use.

*Redis in Action* chapter 4 discusses persistence and replication; current docs: [Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/), [replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/), [WAIT](https://redis.io/docs/latest/commands/wait/), and [WAITAOF](https://redis.io/docs/latest/commands/waitaof/).

## Check your understanding

**Does enabling RDB guarantee no loss of recently written data?** No; the snapshot interval defines part of the loss window.

**If a replica ACKs, is the write certainly on disk?** No; receipt, application, and fsync are separate states.

**Can persistence replace backups?** No; logical mistakes, accidental deletes, or corruption can be persisted too.
