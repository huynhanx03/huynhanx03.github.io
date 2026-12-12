---
title: "What Must a Multi-Shard Transaction Agree On?"
category: "Database"
description: "Follow a transfer across two shards to distinguish atomic commit, serializability, consensus, quorums, and the cost of coordination."
updated: 2026-11-06
translationKey: "database/distributed-transactions-and-consensus"
---

Alice has 100 dollars on shard A; Bob has 20 dollars on shard B. A transfer of 30 dollars must leave Alice with 70 and Bob with 50. If A records its change but B fails, the system cannot keep a state in which Alice has lost money but Bob has not received it.

On one database node, the log and transaction manager decide together when changes become durable and visible. With several shards, each shard has its own log, process, and failure time. We need to understand two different things: how all shards reach the same commit/abort outcome, and how competing transactions still correspond to a valid global order.

## 2PC turns readiness votes into one shared decision

**Two-phase commit (2PC)** uses a coordinator to manage a transaction across participants. In this example, A and B are participants; the coordinator may run in the application process or inside the database. A unique transaction ID lets every participant recognize repeated messages as belonging to the same transaction.

| Moment | Coordinator | Shard A | Shard B |
| --- | --- | --- | --- |
| Begin | Create an ID for the transfer | Read and calculate Alice's change | Read and calculate Bob's change |
| Prepare | Send a prepare request to A and B | Check conflicts/constraints, durably record prepared state, retain locks, reply YES | Do the same for Bob's record and reply YES |
| Decision | If every participant replies YES, durably record COMMIT; if any replies NO, decide ABORT | Do not decide alone without the final message | Do not decide alone without the final message |
| Finish | Send the same decision to participants; resend if a response is lost | Commit or roll back, then release locks | Commit or roll back, then release locks |

During **prepare**, each shard checks that it can perform its part and stores enough information to recover after a crash. When A replies YES, it promises that it can commit later if the coordinator asks. A therefore keeps a prepared state and usually retains the required locks. YES does not mean the change has committed or is visible to other applications as a completed transaction.

The coordinator may decide to commit only if every participant agrees. Before sending the commit message, it writes the decision to its durable log. That log record is the coordinator's **commit point**: after COMMIT has been recorded, it cannot switch to ABORT just because a message was lost. The coordinator must recover the log and resend the same decision to participants.

If a participant refuses or the coordinator does not receive enough votes within the protocol's timeout before the commit point, the coordinator may decide to abort. A participant that has already prepared still needs to receive that ABORT; its timeout does not tell it which branch the coordinator chose.

## Track what remains when the coordinator or a participant fails

The hardest case is when the coordinator fails after A and B both voted YES but before they received the decision. A and B know they promised they could commit, but they do not know whether the global decision is COMMIT or ABORT. This state is called **in-doubt** or **uncertain**.

| Failure | What does a participant know? | Safe way to continue |
| --- | --- | --- |
| Coordinator fails before prepare reaches a shard | No YES promise exists for this transaction | The local unprepared work can be rolled back |
| Coordinator loses contact while collecting votes | No durable commit decision exists yet | The coordinator may choose abort; a prepared participant still waits for the final message |
| Coordinator fails after all participants prepared but before a durable decision | Some YES promises exist, but COMMIT versus ABORT is unknown | A participant cannot choose; wait for coordinator-log recovery or an authoritative recovery protocol |
| Coordinator records COMMIT and then fails before sending it to B | The durable decision is fixed | A replacement reads the log and resends COMMIT |
| Participant fails after voting YES | Its local log retains the prepared state | On restart it restores that state and waits for the decision |
| Coordinator irrecoverably loses its decision log | There is no authoritative source for the outcome | Recover from a backup log or resolve administratively; guessing can break atomicity |

2PC is **blocking** because a prepared participant cannot safely finish without learning the coordinator's decision. While it waits, locks may remain on the affected rows, so transactions that want to modify the same data may have to wait. Unrelated work can continue; the impact depends on the locked data, isolation level, and number of in-doubt transactions.

This is why the coordinator log is durable state as important as the shard logs. After a restart, the coordinator must read the decision and continue sending it. Repeated commit/abort commands should carry the transaction ID so participants can handle them idempotently.

**Three-phase commit (3PC)** adds an intermediate phase so participants can distinguish a state before the decision can be completed from one after it. It avoids blocking only under assumptions such as synchrony and bounded response times. If the network can partition or a process can pause for an arbitrary duration, participants cannot tell whether a timeout means a process has failed or a message is merely late; the safety or progress guarantees made by 3PC's synchronous model no longer hold. Thus 3PC is not a general fix for uncertainty in a network.

## Atomic commit is not the same as serializability

2PC answers **“does this transaction commit at every participant or abort at every participant?”** It does not automatically check the complete ordering of competing transactions. 2PC can atomically commit a transaction while the system's isolation still permits a non-serializable history.

Consider two shards, A and B, each storing whether one doctor is on call. Initially both doctors are on call; the business rule requires at least one to remain on call.

- T1 reads that B is on call, then turns A off.
- T2 reads that A is on call, then turns B off.

If each shard checks only its local history, at A, T2's read before T1's write creates the order T2 → T1. At B, T1's read before T2's write creates T1 → T2. Combining the histories creates the cycle T1 → T2 → T1; no global serial order can explain it. Both flags may be turned off even though each transaction individually saw another doctor on call.

Therefore, **serializable at each shard does not necessarily mean serializable across the database**. To preserve an invariant across shards, the system needs concurrency control that sees relationships across shards: for example, distributed locks, global conflict/SSI checking, or a shared execution order. 2PC can ensure both changes of T1 commit together, but by itself it does not detect the cycle.

There is another boundary: atomic commit determines the common final outcome, but shards may apply that decision at different times. Figure 8-12 shows the danger of an uncoordinated design: one node makes a change visible while another fails; another transaction may read the first change and commit a decision based on a state that was only partly completed. The later transaction cannot simply be “undone” if it has already produced its own effects. 2PC requires participants to follow one commit/abort decision; making a cross-shard query see a consistent snapshot while participants apply that decision remains a distributed-isolation/read-protocol responsibility, not a guarantee from 2PC alone.

## Consensus keeps each replica group on one log

**Consensus** helps the nodes in a group agree on one value or a log sequence, even when some nodes crash or become isolated. Many databases use one consensus group per shard: a leader proposes an entry; a quorum confirms it; replicas apply the same log in the same order. For a three-node Raft-style group, the quorum is usually two; if no quorum can communicate, the group preserves safety by stopping operations that require a new decision.

These two coordination layers sit next to each other but store different state:

| Layer | What do the nodes agree on? | Example in the money transfer |
| --- | --- | --- |
| Replication inside shard A | A's replicas share one log and agree whether the prepared record is durable | Leader A replies YES only after the prepared state is recorded under group A's durability guarantee |
| Replication inside shard B | B's replicas share one log and agree whether the prepared record is durable | Group B also records the prepared state for Bob's account |
| Atomic commit between A and B | Both participants must follow the same COMMIT or ABORT decision | The coordinator collects votes, records the global decision, then sends it to A and B |

Replication lets each participant recover its local state after a replica fails. It does not replace the transaction decision that connects participants. Conversely, 2PC coordinates a transaction but does not replicate each shard's log by itself. An implementation can combine the two layers; in that case, network round trips and shard durability/consensus are still on the path before the coordinator has enough votes.

2PC and consensus are closely related, but they serve different boundaries in a database implementation:

| Question | Atomic commit / 2PC | Consensus and a replicated log |
| --- | --- | --- |
| What is being decided? | Whether one transaction commits or aborts | A value, leader, or next log entry |
| Who must agree? | Every participant in the transaction must vote YES to commit | A quorum under the protocol can choose a log entry |
| What if one vote is NO? | The whole transaction must abort; without every YES vote it cannot commit | Consensus follows the protocol's valid-value rules; a quorum does not mean every replica must be online |
| When a node loses contact | If a participant has not voted, the coordinator cannot commit; if it has prepared, it may wait for the decision | A group with a quorum may continue; a group without one stops to preserve safety |
| Main boundary | All shards in this transaction have the same outcome | Replicas in one group keep the same history |

DDIA points out that consensus and atomic commitment are closely related ways of formulating a distributed decision, but their validity conditions differ. Consensus can choose a proposal through a quorum under its protocol rules; atomic commit may COMMIT only if every participant agrees, while one NO vote forces the whole transaction to ABORT. A replica group's quorum therefore does not replace the transaction participants' votes. **Raft in shard A and Raft in shard B do not by themselves decide Alice and Bob's transaction**: each group agrees on its own log. A coordinator or a protocol that combines atomic commit with consensus still has to decide globally and handle the participants' votes.

For example, if each shard uses a consensus group, a participant may reply YES only after its prepared state has been durably recorded under the group's protocol. If the coordinator's state is also replicated with consensus, a new leader can recover the decision after the old leader fails. This reduces dependence on one coordinator process, but every shard still has to reach the state needed by the transaction. If one shard lacks a quorum, the transaction may not be able to prepare, or a prepared participant may have to wait for recovery.

## Three designs put coordination in different places

There is no single structure for every distributed transaction. *Database Internals* uses Calvin, Spanner, and Percolator to show different ways of placing ordering, locking, and commit.

| Design | Where does coordination happen? | Condition or limit to remember |
| --- | --- | --- |
| **Calvin** | A sequencer establishes transaction order and boundaries before execution; replicas run the same transactions in that order | Read/write sets must be known ahead of execution; arbitrary reads discovered while running are difficult to plan |
| **Spanner** | Consensus/Paxos keeps each shard's log; 2PC connects shard groups; 2PL protects isolation; TrueTime helps order commits by time | Multi-shard transactions add round trips and hold locks; per-shard quorums do not remove the transaction coordinator |
| **Percolator** | A timestamp oracle assigns timestamps; prewrite locks and checks for conflicts; a primary lock helps recovery if a client stops mid-commit | The described model provides snapshot isolation/first-committer-wins, not full serializability |
| **RAMP / coordination avoidance** | Metadata and merge/read rules let some multi-partition transactions proceed without global locking | Coordination can be avoided only for operations and invariants that satisfy the design; it does not apply automatically to every constraint |

Calvin moves cost into ordering transactions before execution; replicas can then run independent parts in parallel while preserving that order. Spanner puts consensus inside each shard and uses 2PC between shard groups. Percolator is a transaction API built on distributed storage: it uses snapshots and lock metadata to prevent write conflicts; a primary lock tells another transaction how to recover an unfinished commit. These designs differ in isolation and where cost appears, so a protocol name alone does not describe all the guarantees. The [distributed transaction protocols note](../distributed-transactions-and-partitioning/) examines their state machines, recovery, and mechanisms in depth.

Some operations can run independently if merging two valid states still preserves the invariant. When that is true, the system may avoid some coordination. RAMP focuses on preventing readers from seeing only part of a multi-partition write without blocking every reader and writer; it provides read-atomic behavior, not a serializable transaction by itself. The deeper transaction note explores these mechanisms.

## A database that controls every shard can coordinate more deeply than XA

When the shards belong to one database and run the same software, its transaction manager knows each shard's internal protocol, log format, and concurrency-control mechanism. It does not have to control multiple products through one common interface, so it can integrate transactions with replication and isolation instead of relying only on the capabilities shared by XA participants.

| Design choice | What changes? | What still limits it? |
| --- | --- | --- |
| Replicate the coordinator and fail over automatically | Consensus preserves decision state so a new coordinator leader can continue after a crash | A quorum is required; without one, new decisions must stop to preserve safety |
| Let the coordinator communicate directly with shards | Removes application code as a relay for every coordinator/participant step | A decision protocol and coordinator recovery are still needed; only one failure boundary is removed |
| Replicate participating shards | Shard replicas can retain logs/data when one node fails | One replica failure may be tolerated while a quorum remains; losing the quorum still blocks the shard and transaction |
| Integrate atomic commit with distributed concurrency control | The system can reason about conflicts, deadlocks, and reads across shards in one design | 2PC still decides only commit/abort; a separate concurrency-control mechanism must provide stronger isolation |

Databases commonly use consensus to replicate a coordinator or each shard's log. If one node fails while its group retains a quorum, the protocol can elect a new leader and continue without an operator guessing the outcome; if the quorum is lost, operations that require a decision must stop. Strong consistency comes from the consensus and log rules, not merely from every shard running the same product.

Cross-shard isolation is also a choice that a database can build into its internal protocol. Depending on the system, distributed transactions may use snapshot isolation or serializable snapshot isolation. These are different: a snapshot gives reads one consistent view, while Serializable must also detect or handle dependencies that could produce a nonserializable history. Snapshot isolation can still allow write skew. Check the guarantee of the specific database; do not infer its isolation level from multi-shard transaction support alone.

This does not make XA wrong: XA lets a coordinator control independent technologies through a common API. The trade-off is that the coordinator cannot easily use each database's internal knowledge about logs, deadlocks, and SSI, so failure handling and isolation are harder. The [distributed transaction protocols note](../distributed-transactions-and-partitioning/) covers the state machines; the [retry idempotency note](../transaction-retries-and-idempotency/) explains when one logical effect in the database can avoid atomic commit with an external system.

## One stable ID keeps a repeated attempt from creating a second effect

For a request that may be redelivered, the database can write the request ID and business change in one transaction. A unique constraint arbitrates between two workers processing the same ID: the winner records the effect and commits; the other reads the saved result. If a process stops before commit, both the marker and effect roll back. If it stops after commit, a retry sees the existing ID and does not apply the effect again.

This guarantees **one logical effect in the database for the same ID while that ID is retained**. It does not promise that every external system ran exactly once. If the ID and business data live on different shards, an internal cross-shard transaction is needed to commit both together. Acknowledging or deleting a message at a broker remains outside the database transaction; an internal unique constraint does not cover it. See [Commit response lost: is retry safe?](../transaction-retries-and-idempotency/) for the retry, crash, and saved-result trace.

## Latency grows with coordination rounds and the slowest participant

A 2PC transaction sends prepare requests to participants, waits for enough votes, then sends a decision. Before a participant records prepared state and replies YES, it may need to make the changes durable and check for conflicts. The coordinator then has to record the decision, and the shards have to apply it. Network round trips, fsyncs, and replication quorums can add up along the path.

Participants are often asked in parallel, so prepare latency is set by the slowest participant, not the average. Once the transaction is prepared, a slow coordinator or network also extends the time locks remain held. A transaction spanning more shards has more chances that one component is slow or unavailable. This is why designs often keep common operations inside one shard; when an invariant really spans shards, coordination is part of the guarantee.

DDIA also notes that some cloud database services choose not to provide distributed transactions because of their operational cost and failure-handling complexity. That is an architectural trade-off: applications must design the work boundary themselves or accept weaker guarantees; it does not mean atomic commit is unnecessary when an invariant truly spans shards.

[Sharding and data placement](../sharding-routing-and-data-placement/) explains how to choose a partition key. [Failure detection and leader election](../distributed-failure-detection-and-election/) gives the background for coordinator/leader recovery. Continue with [distributed transaction protocols](../distributed-transactions-and-partitioning/), [consensus algorithms](../distributed-consensus-algorithms/), and [failure traces](../consensus-protocol-failure-traces/) for protocol details.

## Check your understanding

**The coordinator crashes after A and B both voted YES, but it is unclear whether the decision was recorded. May A time out and commit on its own?** No. A only knows it prepared; if it commits while the coordinator chose abort, A and B may end with different outcomes. A must wait for the decision to be recovered from the log or from an authoritative recovery protocol.

**Does Raft in every shard, with a quorum in each group, make a transfer atomic by itself?** No. The two Raft groups protect two local logs. The system still needs one shared decision that binds both participants to the same commit/abort outcome, plus concurrency control for the invariant that must be preserved.

**T1 reads “B is on call” and turns A off; T2 reads “A is on call” and turns B off. If each shard confirms its own history is serializable, why can the result still be wrong?** The history on A requires T2 before T1, while the history on B requires T1 before T2. Those constraints form a cycle, so there is no global serial order; distributed serializability is needed.

Reading: *Designing Data-Intensive Applications*, 2nd edition, chapter 8, PDF pp.347–361 and chapter 10, PDF pp.449–463; *Database Internals*, chapter 13, PDF pp.403–434 and chapter 14, PDF pp.435–436.
