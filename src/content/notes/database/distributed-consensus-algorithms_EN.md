---
title: "Consensus, Atomic Broadcast, and Replicated Logs"
category: "Database"
description: "Understand consensus through quorums, epochs, and replicated logs; distinguish a decided value from an entry that was only stored."
updated: 2026-10-28
translationKey: "database/distributed-consensus-algorithms"
---

Imagine a database with three replicas. The leader appends an order to its log and sends the entry to a follower. The leader and one follower have stored it, but the leader fails before the client receives a response. Can the entry be lost? If the protocol has already decided it through a quorum, the next leader must retain it. If only one node saw the entry, the answer depends on the protocol and the history of its quorums.

**Consensus** is how nodes agree on a value or a log position while preserving that decision when messages are delayed or lost, or when some processes stop. The goal is not to keep every node active; when there is no longer a reachable quorum, a safe protocol usually stops making new decisions.

Keep four properties distinct:

- **Agreement:** two correct processes do not decide conflicting values.
- **Integrity:** once a process decides, it does not change to another decision.
- **Validity:** a decided value must be a valid value that was proposed.
- **Termination:** every correct process eventually decides, when the protocol's progress conditions hold.

Agreement, integrity, and validity are **safety** properties: no message schedule may cause an incorrect decision. Termination is **liveness**: the system must eventually move forward. In an asynchronous system, a very delayed message looks just like a message from a process that has failed. FLP proves that a deterministic algorithm cannot guarantee termination in every such schedule while preserving safety. A timeout or failure detector helps a protocol retry and elect a leader, but a timeout is only a suspicion; it does not prove the other node has failed. Practical protocols rely on progress conditions such as the network being stable long enough, an active leader, and a reachable quorum.

The books generally use a **non-Byzantine crash-fault model**: a process may stop, restart, or become disconnected; messages may be delayed, lost, duplicated, or reordered, but a correct node follows the protocol and durable state is not fabricated. If a node can lie or send two histories to different groups, that is a Byzantine fault and requires a different protocol.

Consensus is not the same as **linearizability**. Consensus chooses a common decision; for a database to provide a linearizable operation, its read and write paths must also ensure that a client does not get a result from an old leader or a stale replica. Some systems require a quorum for reads; others use leases, which depend on bounds on clock drift. Consensus is often the foundation for a strong guarantee, but it does not make every read fresh by itself.

```mermaid
flowchart LR
  C[Client proposes a command] --> P[Proposer or leader]
  P --> R[Replicas persist a promise or entry]
  R --> Q{Has this protocol's decision rule been met?}
  Q -->|No| W[Wait for replies or retry a round]
  Q -->|Yes| D[Paxos: chosen<br/>Raft or ZAB: committed]
  D --> A[Apply to the state machine in log order]
  D -. response may be lost .-> C
```

The diagram deliberately separates the **protocol decision** from **applying a command** and from replying to the client. `Chosen` and `committed` are not interchangeable across every protocol; each algorithm has its own rule for deciding that an entry is safe.

## Quorums and Paxos

In crash-fault consensus, quorums intersect so two majorities cannot independently decide conflicting values. Paxos divides proposal into prepare/promise and accept: a proposer raises its ballot, asks a majority, must preserve the highest previously accepted value reported by that quorum, then asks a majority to accept. The rule “adopt the previously accepted value” protects safety; it is not optional detail.

With `2f+1` acceptors, a majority of `f+1` can still make progress when up to `f` processes stop responding. Under the crash-fault model, safety should hold even when more than `f` nodes are unavailable, provided acceptors retain their durable promise and accepted state; liveness requires a reachable quorum and eventual communication. A quorum is the threshold to wait for; a proposer can send to more nodes for redundancy but proceeds only after receiving a quorum.

Paxos has three logical roles: a **proposer** receives a client value and proposes a ballot; an **acceptor** durably stores promises and accepted state; a **learner** tracks chosen outcomes. One process may hold several roles. `Prepare(n)` promises that an acceptor will not accept a lower ballot; if it has accepted a value, its Promise returns the value with the highest accepted ballot. After collecting a quorum, the proposer sends `Accept(n,v)`, choosing the old value with the highest ballot if one exists, and otherwise the client’s value. A value accepted by one node is not necessarily chosen; choosing requires a quorum. Proposal numbers must increase and be unique among proposers, often using `(counter, node id)`.

Message delays can force a proposer to retry with a higher ballot; safety holds while progress can slow if proposers compete. Multi-Paxos keeps a stable leader to amortize phase 1 across log slots.

### Why are there so many Paxos variants?

Each variant changes one specific property of the network, quorums, or command relationships; its name does not guarantee that it is automatically faster:

| Variant | Idea | New costs or conditions |
| --- | --- | --- |
| Fast Paxos | A client can send a proposal directly to acceptors in a fast round, avoiding a leader hop when proposals do not conflict. | With `f` failures, a basic configuration uses `3f+1` acceptors and a fast quorum of `2f+1`, larger than the usual `f+1` quorum. Competing values can collide and require slower recovery; frequent collisions can make it slower than classic Paxos. |
| Flexible Paxos | Quorums from every phase need not intersect. Safety requires a Phase 1 quorum to intersect Phase 2 quorums that may have chosen a value; Phase 2 quorums do not necessarily need to intersect each other. | One can trade a smaller Phase 1 for a larger Phase 2, or vice versa, but must prove the quorum relationship for every failover. Both phases cannot be reduced arbitrarily. |
| Generalized Paxos | When commands are independent/commutative, replicas can agree on a partial order instead of immediately forcing all commands into one total order. | The protocol must define exactly which commands commute and handle dependencies/conflicts; dependent commands still need a compatible order. |
| Egalitarian Paxos (EPaxos) | There is no fixed leader for every command; a replica near the client can propose, track dependencies with conflicting commands, and use a fast path when quorum and failure-free conditions hold. | Dependency graphs, recovery, and execution order are more complex; partitions or conflicting commands can remove the fast path. Check the specific paper/implementation before generalizing. |

For example, two replicas receive `add 1 to counter A` and `add 1 to counter B`. If independent, a protocol can commit them in different orders on different replicas while keeping equivalent final state; `set balance=0` and `subtract 5` on the same balance do not commute. The algorithm must detect conflicts from semantics, not just from different payload bytes.

## A write-once register view of consensus

The book also gives another way to express **single-decree consensus**, using write-once registers. This is a model for reasoning about Paxos; do not confuse it with Generalized Paxos, discussed earlier, which handles partial orders of independent commands. Each server has an ordered sequence of registers. Registers at the same position across servers form a register set. A register can be written only once and can be unwritten, contain a value, or contain `nil` to mark a skipped position.

The state of a quorum for one register set can be described as follows:

| State | Meaning |
| --- | --- |
| `Any` | Not yet constrained; the quorum may still decide any valid value. |
| `Maybe v` | If this quorum decides, it must decide `v`; no decision is guaranteed yet. |
| `None` | This quorum cannot decide a value at this position. |
| `Decided v` | The value `v` has been decided. |

A client cannot inspect one server and infer a decision. When reading, it returns a decided value only when the same register set shows that value on a quorum. To write position `r`, phase 1 asks a quorum with `P1A(r)` what has already been written. If the quorum reports a value at an earlier register, the client must continue with the value at the greatest reported index; only when no prior value is present may it use its own input. Servers also mark lower positions with `nil`, preventing another client from returning to an obsolete position. Phase 2 sends `P2A(r, v)`. The client has evidence to return a decision only after a quorum responds. If phase 2 does not reach a quorum, the client must not guess the outcome; it starts phase 1 again to discover which value may have been written.

Consider three servers, `S0`, `S1`, and `S2`, with majority quorums `{S0,S1}`, `{S0,S2}`, and `{S1,S2}`. Client `C0` writes `V` to the first register. If `S0` and `S1` record it, quorum `{S0,S1}` is `Decided V`; the other two quorums are at least constrained to `Maybe V`, because each intersects the deciding quorum at a server that recorded the value. A later client cannot validly write a different value: its phase 1 will discover `V` from a quorum and require it to carry `V` forward. This expresses quorum intersection through state, rather than only through a message diagram.

At the next position, a client may proceed only if earlier positions have compatible states (`None`, `Maybe v`, or `Decided v`). If an earlier position is `Maybe v`, it retries with `v`; if a lower position can no longer be used, clients can mark it `nil` so it cannot leave a gap that enables a conflicting decision. This connects back to Paxos: a new proposer that finds evidence of an old value must carry that value forward, while a new ballot or register position lets later rounds get past competing proposers without invalidating a decision.

A quorum optimization also changes where failures are tolerated: a larger Phase 2 quorum may commit quickly while the leader is healthy, but make writes harder to achieve when nodes are slow; a smaller Phase 1 can make leader election easier but must still intersect prior Phase 2 history. Evaluate latency, fault tolerance, and recovery together. See [Fast Paxos](https://www.microsoft.com/en-us/research/publication/fast-paxos/), [Flexible Paxos](https://fpaxos.github.io/), [Generalized Consensus and Paxos](https://www.microsoft.com/en-us/research/publication/generalized-consensus-and-paxos/), and [EPaxos](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/moraru).

A Multi-Paxos leader may use a lease to serve reads without a quorum round trip, but this is a performance optimization that depends on bounded clock drift; if the clock assumptions fail, linearizable reads are no longer protected. A replicated log must be applied consistently to the state machine; truncate its prefix only when the snapshot matches that log prefix and the snapshot update/truncation is atomic.

## One decision, several representations

Consensus is often introduced as choosing a value, but the same primitive can build more familiar mechanisms. If clients update a register through compare-and-set (CAS), the first successful operation chooses a value. If multiple nodes want to append to a shared log, the protocol decides which entry comes first; each log slot can be treated as a consensus instance. This is the foundation of **state machine replication**: replicas receive the same commands in the same order and run the same deterministic logic, so they produce the same state.

Atomic broadcast (also called total-order broadcast) expresses the log requirement: correct processes deliver the same set of messages in the same order. Reliable delivery alone is not enough; two replicas might receive `set balance=10` and `subtract 3` in different orders and produce different states. Atomic broadcast and consensus can be converted into each other by running consensus for each log slot or deciding the first value in a shared log. A shared log can also decide who gets the last seat, implement compare-and-set, or allocate sequence numbers as fencing tokens; a database can use it to execute deterministic transactions in the same order. If the log is partitioned by shard, each shard still has only its own order; constraints and snapshots that cross shards need more coordination.

**Fetch-and-add** gives another view: clients increment a counter and each receives a different old value. One can build it on a shared log by recording each increment and summing the entries; the resulting sequence can also serve as a fencing token. But do not infer that a standalone linearizable counter solves every consensus problem: DDIA shows that fetch-and-add can solve consensus for at most two proposers in its example model, while with more proposers the process that receives `0` may crash before announcing the winner, leaving the others unable to decide. Thus fetch-and-add has **consensus number 2**; CAS and shared logs can solve consensus for any number of proposers in the model discussed.

DDIA also connects consensus with atomic transaction commit, but their requirements differ. Consensus can choose any valid proposed value. Atomic commit can commit only if every participant voted to commit; if one participant votes to abort, the shared outcome must be abort. That is why 2PC still has its own rules and state, even though both problems require nodes to agree on one decision. See [distributed transactions and consensus](/en/notes/database/distributed-transactions-and-consensus/) and [2PC and 3PC protocols](/en/notes/database/distributed-transaction-protocols/).

## Raft and replicated logs

Raft divides the same problem into leader election, log replication, and safety. Each **term** begins with an election; its monotonically increasing number lets nodes detect messages from an old leader. A term is a logical epoch, not a global clock: different nodes may learn about a new term at different times. A leader isolated by a partition may still believe it is in charge, but it cannot commit new entries without a quorum.

A log entry passes through several different states. In Paxos, when an acceptor receives `Accept`, it has **accepted** the entry; only after a quorum accepts the same value is it **chosen**. In a log protocol, a leader can know that an entry is **committed** when the protocol's quorum and safety rules are satisfied. A replica then **applies** the entry to its state machine in order. A client may lose the response after an entry commits, so a client timeout does not tell us whether the transaction rolled back.

| State | Meaning | What it does not establish |
| --- | --- | --- |
| Proposed | A client or leader suggests a value or command. | Other nodes may not have received it. |
| Accepted / appended | One or more replicas recorded a proposal or entry. | One Paxos acceptor is not enough to call a value chosen. |
| Chosen / committed | The protocol-specific rule protects the decision across failover. | Not every replica has necessarily applied the command. |
| Applied | A replica ran the command after earlier log entries. | The client may still not have received a response. |

For a log to produce the same result, replicas must apply the same commands in the same order using deterministic state transitions. A replicated log alone does not make several commands one atomic SQL transaction; isolation and transaction semantics belong to the database.

Raft elects a candidate whose log is sufficiently up to date. When a leader replicates an entry from its **current term** to a majority, it can conclude that entry is committed; all preceding entries in the log are committed as part of that prefix. Seeing an old-term entry on a majority is not, by itself, enough for a new leader to mark it directly committed. This rule works with the election restriction to keep committed entries in later terms. The [protocol failure-trace note](/en/notes/database/consensus-protocol-failure-traces/) walks through the message schedule.

In standard deployments, voting membership is usually fixed: a node may crash and return, but it does not gain voting rights just because it joined the network. Adding or removing voters requires a reconfiguration protocol that preserves the safety relationship between old and new quorums; done incorrectly, two groups may each believe they have a quorum. Consensus also needs quorum communication for each entry and can be sensitive to latency and timeouts; adding replicas does not automatically increase throughput. Linearizable reads must also confirm that the leader is still valid, often through a quorum or a lease with clock assumptions. See the [quorum and replicated-log failure note](/en/notes/database/consensus-protocol-failure-traces/) for these boundaries.

A minority partition cannot commit new entries; a leader can continue while it has a majority. After a network heals, conflicting uncommitted suffixes are truncated or replaced by the protocol. Snapshot compaction bounds log size but needs safe snapshot-index/term installation. Client retries need request IDs if a committed response is lost.

## Atomic broadcast, ZAB, and virtual synchrony

Best-effort broadcast has the sender deliver to each recipient; a sender crash mid-send can leave some nodes with a message and others without it. Reliable broadcast requires that if one correct process delivers a message, every correct process eventually does. Flooding is a simple repair: recipients forward to other peers. It tolerates sender failure better, but can produce on the order of `N²` messages.

Atomic broadcast adds total order: correct processes deliver not only the same set of messages, but also the same order. Under suitable assumptions, atomic broadcast and consensus are equivalent because the group decides each log position. **Virtual synchrony** handles changing membership: a group has views and each message is attached to its sending view; a received but not universally delivered message remains pending. A view change is a barrier: before entering the next view, the group agrees which messages from the old view were delivered, so no node treats a lone partial message as committed.

ZAB (ZooKeeper Atomic Broadcast) uses leader epochs/zxids and three phases. **Discovery** chooses an epoch greater than every epoch known by followers and collects the highest transaction IDs. **Synchronization** brings followers to a common history and delivers committed proposals from earlier epochs before new messages. **Broadcast** has the leader send proposals, wait for quorum acknowledgments, and commit; proposals from the wrong epoch are rejected. Clients can connect to any node: a follower forwards requests that need leader processing, while the leader temporarily establishes order. A follower that cannot hear from a quorum starts an election; a leader that loses its quorum steps down. During broadcast, the leader waits for an acknowledgment of the previous proposal before sending the next. The book describes two message rounds for the broadcast path and recovery by streaming missing entries from the follower with the highest committed proposal, instead of collecting history from every node. ZAB preserves ordered handling when a message is received more than once; application side effects outside the replicated log still need retry/deduplication handling.

## The Byzantine boundary

Paxos and Raft here assume crash faults: replicas do not intentionally invent data or send conflicting histories. **Byzantine faults** extend the model to arbitrary behavior, which may result from an attack, a bug, or corrupted data. PBFT is one such protocol; the basic model needs `n = 3f + 1` replicas to tolerate up to `f` Byzantine replicas, along with message authentication so nodes cannot impersonate one another. For example, `f=1` requires four replicas. PBFT preserves safety when messages are delayed, but liveness requires the network to recover enough and enough correct replicas to remain. It makes no guarantee when Byzantine faults exceed `f`; it also does not replace data protection, membership management, or key management. Its PRE-PREPARE/PREPARE/COMMIT phases and failure handling are in the [protocol trace note](/en/notes/database/consensus-protocol-failure-traces/).

## What does a coordination service do?

ZooKeeper, etcd, and Consul commonly use a small replica group and consensus to store metadata that needs an agreed order: who holds a lease, which configuration is current, or which node was selected as leader. This data is usually small and changes slowly; a coordination service is not a general-purpose database or a store for thousands of writes per second. Linearizable operations such as compare-and-set let only one client acquire a lease, while a monotonically increasing revision or zxid can serve as a **fencing token** so a protected resource can reject a delayed request from an old owner. However, replicated writes do not imply that every read is linearizable: ZooKeeper's documentation distinguishes linearizable writes from ordinary reads, which may be stale because they do not use a quorum. See [locks, leases, and fencing](/en/notes/database/distributed-locks-leases-and-fencing/) and [ZooKeeper internals](https://zookeeper.apache.org/doc/current/zookeeperInternals.html).

Heartbeats and session timeouts let the service suspect that a client has lost its connection; they do not prove that the process is dead. Change notifications help clients notice updated metadata, but a notification is not itself a consensus decision. Locks and leases therefore need fencing at the protected resource, while watches or failure detection may be delayed and should be followed by a fresh read when correctness depends on the current value.

## Limits and protocol choice

Consensus does not make the network faster, automatically solve multi-database transactions, or make every read linearizable for free. Reads may require a leader/quorum or a lease with clock assumptions. Losing a majority usually stops commits to preserve safety; adding nodes increases quorum communication rather than automatically raising write throughput. Workloads that do not need a strong order may choose multi-leader or leaderless replication with weaker guarantees; see [quorums and replica reconciliation](/en/notes/database/distributed-replication-quorums-and-anti-entropy/). When choosing an implementation, check persistence, membership changes, snapshots, disk-full behavior, slow followers, split votes, client duplicates, and upgrade protocol.

*Database Internals*, chapter 14, compares broadcast, ZAB, Paxos, Raft, and PBFT; check foundational sources: [Raft paper](https://raft.github.io/raft.pdf), [Paxos Made Simple](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf), [ZooKeeper paper](https://zookeeper.apache.org/doc/current/zookeeperInternals), the [EPaxos paper](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf), and the [Database Internals errata](https://www.databass.dev/errata).

**Terminology correction in Database Internals:** Chapter 14, pp.448 and 451–452, sometimes uses “accepted” as if a value had already been decided. In Paxos, a proposal is **chosen** only after a quorum accepts it; one acceptor storing a value does not create a decision. The next note traces this case. The book's EPaxos quorum formula is also checked against the [original paper](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf) and the [book errata](https://www.databass.dev/errata).

## Check your understanding

**Can Paxos choose a value different from the newest proposal?** Yes; a proposer must adopt the highest-ballot accepted value reported by its Phase 1 quorum. “Highest” refers to the ballot, not the time the client sent the request.

**Can a new leader replace an entry that a replica has already applied?** No, when the protocol's safety conditions hold. A consensus log must preserve committed entries across an election.

**Can PBFT tolerate two Byzantine replicas with five nodes?** No; the basic model needs at least `3f+1`, or 7 nodes for `f=2`.
