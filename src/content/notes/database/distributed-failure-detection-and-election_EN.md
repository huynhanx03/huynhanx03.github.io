---
title: "From Suspecting a Node to Safe Write Authority"
category: "Database"
description: "Separate failure detection, leader election, and commit decisions to understand how a database cluster can transfer coordination safely."
updated: 2026-10-27
translationKey: "database/distributed-failure-detection-and-election"
---

Imagine a five-node cluster. A is the leader in term 7 and has committed a command to its log. The network then splits: A can reach only itself, while B, C, D, and E can still communicate. When B stops receiving A's heartbeat before its deadline, B may suspect that A has failed. But a timeout only says that **B did not receive a reply**; A may have stopped, slowed down, or become isolated by the network.

Three different questions follow: which node is suspect, who will coordinate the remaining nodes, and which command has the cluster accepted? Compressing all three into “the leader died, so another node takes over” can create split brain or lose data that was already committed.

## Three decisions that cannot replace one another

| Mechanism | It answers | It does not prove |
| --- | --- | --- |
| **Failure detector** | Is the node responding within the cluster's chosen cadence and thresholds? | That the node truly crashed or that all other nodes agree it should be removed |
| **Leader election** | Which process is selected to coordinate a group under the protocol's view? | That only one leader is valid everywhere, that its log is current enough, or that a new write has committed |
| **Consensus/replicated-log protocol** | Which decisions or entries do the nodes accept, and in what order? | That the system can keep progressing without enough quorum members |
| **Atomic transaction commit** | Do all participating shards commit or abort the same transaction? | Who the leader is or which log gets replicated |
| **Fencing at the write recipient** | Will a request carrying old authority be rejected? | Safety if the protected storage or resource does not check the token |

A **ping** asks, “Are you there?” A **heartbeat** is a periodic signal sent by the node itself. When a reply does not arrive before the timeout, the detector usually changes the node to `suspect`. That word matters: in an asynchronous network with no known upper bound on delay, a late message and a stopped process can look the same.

A short timeout allows a fast reaction but may falsely suspect a live node. A long timeout reduces false suspicions but delays failover. Moving work away from a node that is merely overloaded can also push extra work onto other nodes, lengthen their queues, and trigger a cascade. Suspicion should therefore be input to a protocol; a timeout by itself should not grant write authority to a new leader.

## An election picks a coordinator; it does not commit data

A leader reduces communication between all nodes: instead of having every node coordinate each operation with every other node, one process receives requests, orders work, or manages a replica set. In exchange, the leader can become a bottleneck and must be replaced when it is unreachable. A large database may have one leader per shard rather than one leader for the entire system.

Introductory algorithms such as **Bully** and **Ring** show how membership, rank, and messages can produce a winner. They help explain election flow, but a network partition can let each group choose a winner from its own view. B “winning” among B–E does not tell A that it has lost the role.

A distributed lock answers a different question: which process may use an exclusive resource? Other processes may only need to know whether the lock is held or released. A leader must be known to the members that send work to it. Both must handle processes that pause or lose contact; a node's belief that it still owns authority is not proof that the authority is current.

## A new term needs a quorum and a sufficiently current log

**Consensus** means that nodes reach the same decision. Choosing a leader can be one such decision; accepting many commands in the same order in a replicated log is a sequence of decisions. Protocols such as Raft and Paxos add rules for preserving earlier decisions when nodes fail or candidates compete. An election based only on rank does not provide those rules by itself.

Protocols such as **Raft** attach stricter conditions to an election than simply choosing the highest ID. A term is a monotonically increasing protocol generation; it is not a timestamp and does not use wall-clock time to decide which leader is newer. When B suspects that A is unreachable, B can become a candidate in term 8 and request votes. In Raft, a node votes for at most one candidate per term, and a candidate needs a majority.

A majority of votes is not enough by itself: the candidate must also have a sufficiently up-to-date log under Raft's rules. The vote request includes term and last-log information; a follower rejects a candidate whose log is older than its own. This protects committed entries from a new leader that lacks them. Log comparison and term handling belong in the consensus/Raft note; Raft's specific rules should not be applied to Bully, Ring, or every other election style.

In the five-node example, suppose the committed command is present on A, B, and C. After A is isolated, B can request votes from C and D: B votes for itself, C has the entry, and D can vote if B's log is current enough. Three votes form a quorum. If B then writes a new command, the leader must replicate it under the protocol and report it committed only after meeting the relevant quorum rule. Election picks a coordinator; **replication and commit rules** determine which data the cluster has accepted.

Committing an entry to a replicated log is also different from atomically committing a transaction across shards. A distributed transaction needs a separate answer: must all participants commit together or abort together? The note on distributed transactions compares atomic commit with replication consensus.

If the communicating group is too small to form a quorum, a quorum-based protocol usually has to stop committing new writes. That reduces availability to preserve safety. Any two majorities in the same membership set must share at least one node. But intersection is only a starting condition: the protocol must also define how that node votes and how prior terms or log entries constrain a new decision. Individual nodes can still temporarily hold different old and new beliefs.

## An epoch blocks the old leader only when authority is checked

After term 8 is accepted, members that know the new term reject messages from term 7 under the protocol's rules. When A reconnects, it must learn the newer term, stop acting as the old leader, and synchronize its log according to the protocol. A may still be running and may still “believe” it is leader while isolated; what matters is that it cannot commit a write as if it still had a quorum.

If a leader uses a resource outside the replicated log—such as a separate storage service—the term in a message does not protect that resource by itself. The resource must check a monotonically increasing **fencing token** and reject an old token after accepting a newer one. If the write recipient does not check the token, a process that wakes after a pause can still send a write using expired authority. The note about leases and fencing goes deeper into this case.

## Follow the boundaries in the trace

```mermaid
sequenceDiagram
    participant A as A · leader term 7
    participant B as B · candidate term 8
    participant C as C · follower
    participant D as D · follower
    Note over A,D: Network split: A is isolated; B, C, D, E can communicate
    B->>B: Timeout expires · mark A suspect
    B->>C: RequestVote(term 8, last log)
    B->>D: RequestVote(term 8, last log)
    C-->>B: Vote if B's log is current enough
    D-->>B: Vote if B's log is current enough
    Note over B,D: Election needs a quorum; a timeout is not enough
    B->>C: AppendEntries for a new write
    B->>D: AppendEntries for a new write
    C-->>B: Persisted
    D-->>B: Persisted
    Note over B,D: Commit only under the protocol's quorum rule
    A-->>B: A reconnects with an old term
    B-->>A: Report newer term; A steps down and catches up
```

The trace uses Raft as an example, not as a universal election procedure. Separating the layers makes incidents easier to diagnose: heartbeats show what the detector observed; votes show which election condition was met; the log and quorum show whether a write committed; fencing shows whether a resource rejects old authority.

## Read the next note for the question you have

- [Failure Detection: Heartbeats, SWIM, Phi, and Gossip](../distributed-failure-detection/) goes deeper into collecting heartbeats, forming suspicion, and spreading membership information.
- [Leader Election: Bully, Invitation, and Ring](../distributed-leader-election/) compares introductory election algorithms and their limits.
- [Consensus](../distributed-consensus-algorithms/) explains quorum, terms, and replicated logs; [distributed transactions](../distributed-transactions-and-consensus/) separates atomic commit from replication consensus.

**Scope of this note:** connect the concepts and mark the boundary between detector, election, commit, and fencing. It does not replace the detailed notes on failure detectors, election variants, Raft/Paxos, 2PC, or fencing.

## Check your understanding

**B stops receiving A's heartbeat before the timeout. Has B proved that A crashed?** No. B only knows that no reply arrived within its deadline; network delay, a process pause, and a crash can look alike.

**B wins an election because it has the highest ID. Is the cluster now certain to have one safe leader?** No. A local rank rule does not prove that other partitions agree, that the log is current enough, or that write recipients reject the old leader.

**In Raft, why does a candidate need an up-to-date log as well as a quorum of votes?** The quorum identifies which group can make progress; the freshness rule prevents a new leader from losing committed entries. Raft's particular rule does not automatically apply to every election algorithm.

**What is needed for safe write authority after a leader change?** The protocol must limit who can commit; if an external resource is involved, that resource must check a fencing token and reject old authority.

Sources read: *Database Internals*, Chapter 9, PDF pp.314–326; Chapter 10, pp.327–339; and the Raft section in Chapter 14, pp.468–471. *Designing Data-Intensive Applications*, 2nd edition, Chapter 9, PDF pp.376–381 and 396–397, and Chapter 10, pp.449–453 and 465–466. Detailed clock/timeout, election algorithm, consensus log, and lease/fencing concepts are expanded in the related notes.
