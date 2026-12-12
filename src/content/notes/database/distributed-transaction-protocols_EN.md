---
title: "Distributed Transactions: 2PC, 3PC, and Ways to Reduce Coordination"
category: "Database"
description: "Follow a transaction across a coordinator and shards, from blocking commit to Calvin, Spanner, Percolator, and coordination avoidance."
updated: 2026-11-06
translationKey: "database/distributed-transaction-protocols"
---

A transfer subtracts money from account A on shard 1 and adds it to B on shard 2. If shard 1 commits while shard 2 loses its connection before commit, the total is wrong. **Atomic commitment** requires participants to either commit together or abort together; it assumes participants are not Byzantine and do not arbitrarily change the coordinator’s decision.

Atomic commitment only decides whether a proposed transaction commits or aborts. Cohorts cannot change the transaction or suggest an alternative; they only vote on whether their part can commit. If one cohort votes NO, the whole transaction cannot commit. For atomicity to survive crashes, changes must be recoverable: on abort, prepared data is undone; on commit, every participating partition must recover the same durable result before serving as if the transaction completed.

In this note, a **participant** is a node taking part in the transaction; protocol literature sometimes calls the same role a **cohort**.

## 2PC: clear, but it can block

The coordinator and each cohort durably log their state. In the first phase, the coordinator sends the transaction; a cohort checks its conditions, records a prepared state, and votes `YES` or `NO`. `YES` promises to retain the change and wait for the final decision; it is not a local commit. If any cohort votes `NO`, the coordinator records `ABORT`; only after every cohort votes `YES` does it durably record `COMMIT` and broadcast the decision.

### Six steps and two decision boundaries

Follow a transfer of 20 units from shard 1 to shard 2. The coordinator first assigns a transaction ID that is unique across the system. The same ID tags the coordinator's state and every participant's records, so a resent message is recognized as belonging to the same transaction.

| Step | What happens | What the state means |
| --- | --- | --- |
| 1. Begin | The application starts local work at each participant and attaches the shared transaction ID. | Reads and writes still happen in local transactions; there is not yet a shared decision. |
| 2. Execute | Each shard reads data and calculates its part of the change. | If something fails before prepare, the coordinator or participant can still cancel local work. |
| 3. Prepare | The coordinator asks each participant whether it can commit its part. The participant checks constraints/conflicts and durably records the data and recovery information it needs. | If it cannot promise a later commit — for example, because the disk is full or its log cannot be written — it must refuse. It cannot vote `YES` and check later. |
| 4. Vote | The participant replies `YES` or `NO`. | `YES` promises the node can finish if it receives `COMMIT`; it retains prepared state and cannot unilaterally abort. `YES` does not publish the change as a completed commit. `NO` means the whole transaction cannot commit. |
| 5. Decide | If every participant votes `YES`, the coordinator durably records `COMMIT`; otherwise it records `ABORT`. | The durable commit record is the **commit point**. After it is written, the coordinator cannot change `COMMIT` to `ABORT`. |
| 6. Finish | The coordinator sends the final decision to each participant and retries until the transaction is completed. | Each participant applies the same decision, records its local state, and only then releases resources. A node that voted `YES` must still commit after recovery if the shared decision is `COMMIT`. |

Two boundaries are easy to conflate. By voting `YES`, a participant gives up the right to abort on its own, but the coordinator may still choose `ABORT` before the commit point. Once the coordinator durably records `COMMIT`, the global outcome is fixed and every participant must follow it. A single-node transaction combines these moments in one local commit; 2PC has to keep them separate so several nodes can reach the same outcome.

| Failure point | Outcome and reason |
| --- | --- |
| The coordinator has not received every YES during prepare | It cannot commit and may record ABORT. A cohort that managed to log prepared but whose YES was lost must still wait for the ABORT decision; a timeout does not let it release the state on its own. |
| A cohort crashes after voting YES | On recovery, it must learn the durable decision from the coordinator or a participant that can prove it received the final decision; prepared state does not let it infer commit or abort. |
| Coordinator fails before sending prepare | No cohort has promised to commit; a replacement can restart the decision. |
| Coordinator fails after a cohort is prepared | The cohort holds locks and waits because it cannot know whether COMMIT was logged. This is blocking. |
| Coordinator logs COMMIT but fails while notifying participants | The durable log has fixed the outcome. On recovery, the coordinator reads the log and resends the same `COMMIT`; it cannot switch to `ABORT`. |
| The coordinator log is lost or corrupted | A prepared participant no longer has a trusted decision to retrieve. The log must be recovered or the case handled manually; guessing can leave shards with different outcomes. |

The trace below focuses on the difficult case: the coordinator recorded its decision, but shard B did not receive it. B does not infer the outcome from a timeout; after restarting, the coordinator reads its log and sends the same decision again.

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant A as Shard A
    participant B as Shard B
    C->>A: PREPARE (transaction T)
    C->>B: PREPARE (transaction T)
    A->>C: YES (durably prepared, locks held)
    B->>C: YES (durably prepared, locks held)
    Note over C: Durably record COMMIT; it cannot change to ABORT now
    C--xB: COMMIT message is lost when the coordinator crashes
    Note over B: In doubt; timeout does not prove that it should ABORT
    Note over C: Coordinator recovers and reads its log
    C->>B: Resend COMMIT for transaction T
    B->>C: ACK after applying the decision and releasing locks
```

A timeout cannot tell a participant whether the coordinator failed before or after logging its decision. Aborting locally after timeout can contradict a durable COMMIT. Replicating the coordinator log or placing 2PC over replica groups can improve recovery, but does not remove prepared state or recovery work.

If the coordinator can recover an intact log, it uses that log as the authority: it resends a recorded decision; under the recovery rule described here, a transaction with no commit record in the log is aborted. This rule is safe only if the log retains the durable state needed for recovery. If the log is lost or corrupted, a lock held by one participant is not enough to infer a safe outcome. For example, if the tail of the log is lost, recovery could treat an already committed transaction as undecided and send ABORT, violating atomicity. An administrator must compare participant states before deciding how to resolve the transaction. Participants could communicate in a different design, but vanilla 2PC does not require them to do so; correctness must not depend on an ad hoc exchange.

### Trace a transfer across two shards

Account A on shard 1 transfers 20 units to account B on shard 2. The coordinator records a transaction ID and sends `PREPARE`; each shard checks its local condition, logs the tentative change and prepared state durably, holds its lock, and replies `YES`. At this point the application must not be told that the transfer committed: both shards are waiting for one shared decision.

After receiving both `YES` votes, the coordinator durably records `COMMIT` and sends it to each shard. Each shard records the commit, publishes its change, and releases its lock. The coordinator must not report commit before the decision is durable; whether success is returned before every participant has applied the decision depends on the transaction manager's semantics. If B cannot proceed, it votes `NO`; the coordinator records `ABORT`, and shard 1 must undo the prepared debit. If the coordinator crashes after recording COMMIT but before notifying shard 2, shard 2 asks the log or another participant. A timeout alone does not let it infer abort.

Track two invariants: every participant must eventually apply the same decision, and a participant that voted `YES` must retain enough log/lock state to apply the final decision after restart. The coordinator's committed decision can reach a participant later; if the application reads each shard independently in the meantime, the distributed isolation layer must decide how to hide or represent the incomplete state. 2PC guarantees atomic commitment; hiding intermediate state from readers depends on the transaction/isolation implementation. These rules make 2PC atomic when the protocol progresses and explain why a prepared transaction can block progress.

### In-doubt state holds locks and can block other work

A participant that voted `YES` cannot expose its change to another transaction as final: it does not yet know whether the coordinator will commit or abort. It therefore keeps the prepared state and the locks needed until it learns the decision. A database commonly holds exclusive locks on rows it modifies to prevent dirty writes; with two-phase locking (2PL) for serializable isolation, it also holds shared locks on data it read. The [concurrency-control note](../concurrency-control-mvcc-and-locks/) explains the lock modes and their trade-offs. 2PC lengthens the time those locks remain held when the coordinator or network is slow.

The impact is concentrated on the locked data. Another transaction that wants to modify the same row has to wait; under some isolation levels, reads can also be blocked. Unrelated work may continue. If the coordinator needs 20 minutes to restart and recover, the affected locks can remain held for 20 minutes. If the decision log cannot be recovered, an orphaned in-doubt transaction may hold locks indefinitely, until a person resolves it.

Manual intervention requires checking every participant to see whether any node has already committed or aborted, then bringing the remaining nodes to a consistent outcome. Some XA implementations provide a **heuristic decision** that lets a participant force its own commit or abort without the coordinator's final decision. This is an emergency escape hatch, not normal recovery: it breaks 2PC's promise and can violate atomicity.

### XA puts the coordinator on the application's path

XA shows how using 2PC across different technologies adds a failure boundary. When every participant runs the same database software, its developers can optimize the protocol for their internal logs and metadata. With participants from different systems, the coordinator must use capabilities they share. XA is a standard API for a coordinator to control prepare, commit, and abort through drivers/client libraries; it is not a network protocol. The application marks which operations belong to the global transaction, the driver sends requests to database participants, and callbacks let the coordinator ask for a vote or issue a decision. The coordinator often runs inside the application process, records the decision in its own log on the application machine, and then calls the driver to notify participants.

If the application process or coordinator machine fails, a database may not have a direct path back to the coordinator. A prepared participant has to wait for the process to restart, the coordinator to read its log, and the driver callback to run again. The coordinator log is therefore durable state that must be protected alongside database logs; replicating only the coordinator may not be enough if the application code cannot restart.

XA also has to use the common capabilities its participants support. Databases do not automatically share all lock or conflict information through the API, so the coordinator cannot assume it can detect deadlocks across different systems or build a global SSI conflict graph. Check the actual isolation each participant provides; the `XA` label describes commit/abort coordination, not an additional distributed isolation level.

When all shards belong to one database, its vendor can integrate atomic commit with internal consensus, replication, and concurrency control. The coordinator can be replicated for failover, shards can retain logs through a node failure, and the transaction manager can detect distributed conflicts that XA cannot see. These mechanisms still require quorums and recovery protocols; they do not make a multi-shard transaction free of latency or failure modes. See [Distributed transactions and consensus](../distributed-transactions-and-consensus/) for a comparison of these boundaries.

## 3PC: an intermediate state under synchrony assumptions

*Database Internals* names the three phases `PROPOSE → PREPARE → COMMIT`; some texts use the nearly equivalent names `CanCommit? → PreCommit → DoCommit`. The labels differ, but the key idea is the same: the middle phase gives the transaction a state between “the final outcome is still unknown” and “recovery may safely proceed to COMMIT.”

| State | What the coordinator knows | Timeout or coordinator-failure path in the 3PC model |
| --- | --- | --- |
| `PROPOSE` | It is sending the transaction and collecting votes; a NO vote means the transaction cannot commit. | Abort on a NO vote or if the coordinator cannot finish collecting votes within the time bound. |
| `PREPARE` in progress | The coordinator received all YES votes and asks each cohort to log prepared; only some cohorts may have received the request so far. | If the protocol has not confirmed that every cohort is prepared, a timeout takes the transaction to ABORT in this variant. A cohort that received PREPARE must follow the same recovery outcome rather than decide arbitrarily. |
| Every cohort is prepared and the coordinator received every ACK | All work is durably prepared; the coordinator has evidence that the protocol passed the intermediate-state barrier. | Under the protocol described in the book, recovery after a coordinator or participant failure proceeds to COMMIT. |
| `COMMIT` | The final decision has been sent. | Resend COMMIT to a cohort that has not received it; participants apply it and release resources. |

```mermaid
stateDiagram-v2
    [*] --> Propose
    Propose --> Abort: NO vote or timeout
    Propose --> Preparing: Every cohort votes YES
    Preparing --> Abort: Not all prepared ACKs arrive before timeout
    Preparing --> ReadyToCommit: Every cohort is prepared and its ACK reaches coordinator
    ReadyToCommit --> Commit: Recovery chooses COMMIT under protocol rules
    Commit --> [*]
    Abort --> [*]
```

This is not a rule that “the transaction commits when time runs out.” The outcome depends on the protocol state reached by the participants. The model requires bounded message delays and processing times; messages are assumed not to be lost because of a partition. If that assumption fails, one cohort may enter `PREPARE` and choose COMMIT after a timeout while a partitioned cohort that never received PREPARE chooses ABORT. That is split brain: nodes follow their local timeout branch, but the transaction ends with contradictory outcomes.

Thus, 3PC reduces blocking only in a narrow failure model with synchrony/bounded delays and suitable recovery. It does not replace consensus for recovering a decision after a crash in a general asynchronous network; a timeout alone still cannot distinguish a dead process from a delayed message.

## Calvin: agree on order before execution

Calvin puts transactions in a log with a predetermined order. Each transaction needs a read set and write set that can be identified early enough. The scheduler knows which shards participate, gathers required read data, and executes transactions in the same order on replicas. This reduces coordination while locks are held; in exchange, sequencing happens before execution and transactions whose reads determine their write set are harder to handle.

If two transactions contend for one record, log order determines which runs first, so replicas reproduce the same history. If a transaction must discover another record during execution, the system must declare the dependency earlier or split the logic into orderable steps. Deterministic execution moves coordination cost to ordering; it does not make the cost disappear.

The sequencer groups transactions into short epochs; a batch is replicated before the scheduler runs it. Workers locate read-set data and active participants holding the write set; nodes send local read data to the participants that need it, then participants execute the batch and persist results. Because inputs and order match, replicas do not need to exchange execution results. The sequencer must agree on each batch/epoch, often through Paxos or leader replication; a leader can reduce latency but recovery must reproduce its state exactly. Calvin fits transactions with known read/write sets; a read that changes the write set must be declared or split into a separately sequenced step.

## Spanner: consensus per shard, 2PC across shards, and commit wait

Spanner uses a Paxos group for each shard. The leader handles writes and a lock table supports concurrency control; a transaction across shards coordinates with 2PC between groups. Therefore, an unavailable participant group can still block a multi-shard transaction.

Spanner distinguishes read-write transactions, read-only transactions, and snapshot reads. Read-write work needs a leader, locks, and concurrency control; a snapshot at a specific timestamp can read immutable versions from a sufficiently up-to-date replica, while a latest-timestamp read must ensure it sees the newest commit. Each shard uses a Paxos group to durably store its log and transaction state. Cross-shard transactions use 2PL for isolation and 2PC for commitment; making cohorts Paxos groups tolerates some member failures, but losing a group quorum still blocks progress.

TrueTime returns an interval `[earliest, latest]` containing the current time. After choosing a commit timestamp, Spanner waits until `earliest` has passed that timestamp before returning the result. Commit wait lets timestamps reflect real-time order despite clock uncertainty. The uncertainty width affects latency. A single-shard transaction uses that group’s protocol; snapshot/read-only transactions can use a chosen timestamp and avoid some write coordination.

In a cross-shard commit, participants log prepare with write timestamps through Paxos; the coordinator chooses a commit timestamp greater than the prepare timestamps, replicates the commit decision, then waits for the uncertainty interval to pass before reporting success and releasing locks. A timestamp is therefore more than a version label: commit wait ensures that a transaction that returned before another started has the earlier timestamp. In exchange, cross-shard transactions pay an extra 2PC cost compared with a design that orders execution in advance, such as Calvin.

## Percolator: a transaction API over distributed storage

Percolator stores values, write metadata, and lock records in separate Bigtable columns, and uses a timestamp oracle with snapshot isolation. A transaction reads values committed before its start timestamp. A consistent snapshot prevents read skew. For example, if `x + y = 100`, T1 reads `x = 70`; then T2 changes the values to `x = 50, y = 50` and commits. Under READ COMMITTED, T1's next read sees `y = 50` and combines them as 120, although no consistent state had that sum. Snapshot isolation keeps T1 on its earlier snapshot, so the second read still sees `y = 30`. If two transactions write the same cell, first-committer-wins lets one commit; snapshot isolation can still permit write skew when both read an invariant and write different cells, allowing both to commit and jointly violate it.

A primary/secondary lock pattern places one primary lock to represent transaction state and secondary locks on other keys. Recovery metadata matters because a commit spans multiple records.

The timestamp oracle is consulted at transaction start and commit. During `prewrite`, the client tries to lock every cell it will write, chooses one primary lock for recovery, and checks for newer writes or unreleased locks. The check and lock placement must be one atomic Bigtable conditional mutation in a single RPC; if they were separate reads and writes, two transactions could both see an empty cell and both acquire it. A conflict aborts the transaction; if prewrite succeeds everywhere, the client enters commit by replacing the primary lock with a write record and then publishing secondaries. If the client crashes during commit and a later transaction finds a secondary lock, it checks the primary to finish commit; if the primary was published, it commits the remaining secondaries. When two recovery attempts encounter the same lock, an atomic conditional mutation prevents both from deciding against stale state. Publishing the primary/secondary records in this order lets recovery know which work remains.

## Shard placement is not transaction atomicity

Modulo hashing, `hash(key) mod N`, is simple, but changing node count N can move most keys. Consistent hashing places tokens on a ring: a key goes to the next token; adding/removing a token usually moves a neighboring range. Virtual tokens improve balance but do not solve hot keys. Range partitioning supports range scans but can create hot ranges; hash partitioning is often more even but makes range queries contact several shards.

After locating a shard, routing, replica ownership, snapshot migration, log catch-up, and routing-epoch changes still need protocols. Consistent hashing solves key mapping; it does not guarantee atomicity for a cross-shard transaction.

## Coordination avoidance must preserve invariants

Invariant confluence asks whether two nodes can update independently from valid state and then merge while the result remains valid. If so, the operation can avoid coordination under those conditions. If two offline nodes both sell the last seat, each local state may look valid, but after merge two tickets have been sold for one seat. The invariant is not confluent; the system must coordinate or pre-allocate rights with reservations/escrow.

A coordination-avoiding design still needs four properties: local and merged states preserve invariants (**global validity**); a reachable node can commit or abort an operation that would violate an invariant (**availability**); replicas converge after updates stop and the network reconnects (**convergence**); and local transactions do not wait for operations on other nodes (**coordination freedom**). Only confluent invariants permit diverged states to merge while remaining valid; other invariants need coordination or rights allocated in advance.

### RAMP: atomic visibility without making every transaction wait

RAMP (*Read Atomic Multi-Partition*) addresses a narrow but practical problem: one transaction updates several partitions, and a reader may reach them while those updates are being published. We want the reader to avoid combining half of the old state with half of the new state, without making every reader and writer hold locks while messages cross machines.

#### What exactly does it guarantee?

Suppose transaction `T7` changes two related records: `x = 1` on partition X and `y = 1` on partition Y. A fractured read occurs if another transaction reads `x = 1` but still reads `y = 0`. Under **Read Atomic (RA) isolation**, a reader must see both writes from `T7` or neither. Its reads still form a snapshot that respects transaction boundaries.

RA is not serializability. It does not by itself stop two concurrent transactions from reading the same balance and both withdrawing, nor does it protect an invariant such as “the number of sold seats never exceeds capacity.” It prevents an inconsistency caused by seeing only part of a write set; it does not force concurrent transactions into an order equivalent to serial execution. RA can fit a bidirectional friendship update, a base record with its secondary index, or source data with a materialized view. It is insufficient when a write decision depends on what was read and competition must preserve an invariant.

RAMP targets two scalability properties:

- **Synchronization independence:** another client's transaction cannot make this transaction wait or abort. A transaction can still be delayed if it cannot contact a partition that it needs.
- **Partition independence:** a transaction contacts only partitions that contain items it accesses; it need not ask the whole cluster where new data might be.

These are algorithmic goals, not a promise that network failures disappear. RAMP separates atomic visibility from mutual-exclusion locking: reads and writes may overlap, while metadata and versions let a reader detect and repair a mismatched read.

#### How does it repair a mismatched read?

Initially, X stores `x@4 = 0` and Y stores `y@4 = 0`. `T7` wants to write `x@7 = 1` and `y@7 = 1`. The writer sends `PREPARE` to both partitions. Each stores the new version with the transaction identity, but does not treat it as committed. Once both writes are in place, the writer sends the commit decision. Network timing may let X receive commit before Y.

During that interval, reader `R` asks X and Y. X returns `x@7` with metadata saying that `T7` also wrote `y`; Y still returns `y@4`. The reader sees that the metadata for `x@7` names a sibling write to `y`, while the version it just read is older. That signals a fractured read. Instead of returning `{x@7, y@4}`, R sends an additional request to Y for the identified version. Since `PREPARE` already placed `y@7` there, Y can return it; R returns `{x@7, y@7}`. If the first round did not observe any write from `T7`, the reader can return the old snapshot `{x@4, y@4}`.

`PREPARE` places new versions on the partitions but does not publish them as committed data. Once all partitions are prepared, the coordinator decides to commit; commit messages may reach partitions at different times. In the example, X has published `x@7` while Y has not published `y@7`, so the first read returns the old `y` version with metadata identifying the missing sibling write. The reader uses that metadata to fetch the matching `y@7` already stored on Y. An ordinary read does not select a prepared version on its own; repair fetches a sibling only when metadata from a committed write shows it is needed. If the transaction aborts, the reader must not include its versions in the result. This lets a reader avoid waiting for every partition to change state at one instant without exposing an aborted transaction or only part of a write set. RAMP still needs a commit protocol and version retention; it avoids making every read wait for a global lock.

Thus, RAMP's “atomic visibility” is a read-boundary guarantee: a reader sees the transaction's complete write set or none of its writes. It does not mean that pages on several machines change physical state at the same instant, and it does not mean RAMP avoids coordination during writes. Prepare/commit still coordinates the write; RAMP avoids making every read wait for a global lock. Old and in-flight versions can be reclaimed only after no active read can need them, or after a bounded read window expires and an overlong reader must retry.

#### Three variants trade metadata for network rounds

| Variant | Metadata attached to each write | Read with no race | When is another round needed? |
| --- | --- | --- | --- |
| **RAMP-Fast** | Nearly the transaction's entire write set | Usually 1 round trip | A second round when metadata identifies a sibling version to fetch |
| **RAMP-Small** | The transaction timestamp | 2 round trips | Always uses a second round so partitions can choose the highest version matching timestamps observed by the reader |
| **RAMP-Hybrid** | A Bloom filter representing the write set | Usually 1 round trip, close to Fast when false positives are few | May fetch more if the filter says an item might belong to the write set; a false positive costs work but does not corrupt the result |

Writes in all three variants use two round trips for `PREPARE` and `COMMIT`. Fast spends metadata proportional to the number of written items; Small keeps per-write metadata compact but always makes readers take another network round; Hybrid uses a Bloom filter to sit between them. A Bloom filter has no false negatives: “absent” guarantees that an item is not in the set, while “present” may be wrong. A false positive can trigger a request for a nonexistent version, but unique timestamps ensure that request does not turn into a wrong value.

“Fast” does not mean fastest for every workload. Large metadata can increase network and storage costs, and another variant may fit a workload dominated by reads that need compact metadata. If reads often race with committing writers, both Fast and Hybrid may need the repair round. The real trade-off is metadata size, round trips, and the chance of repair.

#### How long must old versions remain available?

A reader may fetch its first version from X and only then ask Y for a sibling version. If Y deletes `y@7` too early, the repair cannot finish. A partition must therefore retain versions that a running reader may still need. One implementation bounds read-transaction duration, garbage-collects versions only after that window, and makes an overlong reader restart. Another tracks timestamps of active reads and cleans up only when no reader can request the version. A longer window costs storage; a shorter one makes slow reads more likely to retry.

RAMP can also support read-write transactions when the client declares its read set in advance: it reads that snapshot first, buffers writes locally, then sends the complete write set at commit. This can still allow competing transactions to violate an invariant because RA is not serializability. Preserving such an invariant requires an additional concurrency-control mechanism or a stronger isolation level.
## Check your understanding

**Has a 2PC participant committed after voting YES?** No. It durably prepared and must wait for a decision.

**Does 3PC solve partitions in an asynchronous network?** No. Its timing assumptions may fail, allowing groups to make different decisions.

**Does Spanner use timestamps alone for atomic multi-shard transactions?** No. Timestamps/commit wait work with Paxos replication, locks/concurrency control, and 2PC across shards.

*Database Internals*, chapter 13; *Designing Data-Intensive Applications*, 2nd edition, chapter 8, PDF pp.347–355 and 357. RAMP's primary paper is Peter Bailis et al., SIGMOD 2014: [Scalable Atomic Visibility with RAMP Transactions](https://www.bailis.org/papers/ramp-sigmod2014.pdf). The papers describe different mechanisms and assumptions; current product implementations need to be checked against version-specific documentation.
