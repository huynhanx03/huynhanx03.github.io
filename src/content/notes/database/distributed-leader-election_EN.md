---
title: "Leader Election: Bully, Invitation, and Ring"
category: "Database"
description: "Follow the leader-election algorithms from Database Internals step by step and understand their limits under network partitions."
updated: 2026-10-27
translationKey: "database/distributed-leader-election"
---

Suppose a cluster has processes with IDs from 1 to 6, and process 6 is the leader. When 6 stops responding, a member needs to start a new election. But “not responding” is only a suspicion from a failure detector. The algorithms below show how a group selects and announces a leader under the membership it currently sees; they do not solve the case where two partitioned groups elect separately.

## Before an election: a leader is not a distributed lock

A leader has a coordination role known to multiple members and usually keeps it until failure or replacement. A distributed lock grants access to a critical section; other processes do not necessarily need to know who holds it, as long as the right is eventually released so work can continue.

A leader can reduce peer-to-peer exchanges but become a bottleneck. Data can be split into independent replica sets, each with its own leader. Even then, a successful election from one local view does not prove there is only one leader in the whole cluster.

## Bully: the highest-ranked process wins

Bully assumes each process has a unique ID and processes can message members with higher or lower IDs. A process that detects an unresponsive leader sends `ELECTION` to processes with higher IDs.

Using IDs 1–6, suppose leader 6 stops and process 3 initiates:

1. Process 3 sends `ELECTION` to 4, 5, and 6.
2. Processes 4 and 5 return `ALIVE`; process 6 does not reply.
3. Process 3 does not declare itself leader because a higher-ranked process is alive. It hands the next election step to the highest responder, process 5.
4. Process 5 asks processes ranked above it. No one responds, so 5 announces `COORDINATOR` to lower-ranked processes.

If process 5 also crashes during the steps, 4 can continue the election. A low-ranked process may generate many messages while probing all higher-ranked members. Several processes may also time out together and start overlapping elections; old notifications must be ignored and the rounds eventually converge by rank if membership and connectivity satisfy the assumptions.

A high rank does not mean a node is operationally healthy. If the highest-ranked node is repeatedly slow or crashes soon after election, Bully may keep electing it and the cluster can cycle through elections. The book mentions distributing host-quality metrics as one way to improve selection, but those metrics also need to be refreshed and compared against a suitable membership view.

The **next-in-line** variant stores a backup list in advance, such as `{5, 4}` at leader 6. When 6 is lost, process 3 asks 5 first; if 5 is alive, it can announce itself sooner than a full Bully round. The list helps only while current: if 5 is dead or members have newer state, the process must continue and verify the epoch so it does not announce a stale leader.

A **candidate/ordinary** optimization allows only a candidate subset to become leader. An ordinary process that detects failure asks the candidates, selects the highest-ranked live candidate, and announces the result. A tiebreaker `δ` may delay processes by rank to reduce simultaneous initiators, assuming the delay is chosen sensibly relative to message timing. This limits contenders; it still needs to handle timeouts and inconsistent membership.

## Invitation: merge groups

Invitation starts with several small groups, each with a leader. A leader invites processes outside its group to join. If the invite reaches another leader, the groups exchange information and merge; members are told which leader remains, often the leader of the larger group or the one selected by the system’s rule.

For example, leader 1 manages `{1,2}` and leader 3 manages `{3,4}`. Leader 1 contacts 3; the groups become `{1,2,3,4}`, and members of group 3 learn the new leader. The method builds a group incrementally instead of restarting a global election whenever two groups meet. Choosing the larger group’s leader can reduce notifications because only the smaller group needs updating.

Multiple leaders are normal while groups have not merged. If a partition lasts, each may keep coordinating its own group. When connectivity returns, the merge needs a rule for work accepted under both leaders; announcing a new leader cannot undo conflicting writes by itself.

## Ring: traverse the ring, then announce the result

In a ring election, each process knows its predecessor and successor. An initiator sends a message to its successor. If that successor does not respond, it skips the node and tries the next one. Each live node adds its ID to the visited set and forwards the message.

Consider the ring `[1 → 2 → 3 → 4 → 5 → 6 → 1]`, with 6 failed and 3 initiating. The message visits 4 and 5; 5 cannot reach 6, so it forwards to 1; then 1 and 2 forward it. When the message returns to 3, the live set is `{1,2,3,4,5}`. The highest rank is 5, so 3 starts another pass to announce leader 5 around the ring.

The message can carry only the highest ID seen instead of the full set, reducing message size. Since `max` is associative and commutative, each step only needs to keep the highest ID; after finding the winner, the result still needs to circulate. An election pass takes time proportional to the number of ring members, and announcement adds another pass. A broken link or changed membership can prevent traversal from closing unless the topology is repaired.

## Split brain: each partition can elect from its own view

Consider six nodes with process 6 as the current leader. The network splits into `{1,2,3}` and `{4,5,6}`. Node 6 is still running and communicating with 4 and 5, but `{1,2,3}` stops receiving its heartbeats. If process 3 starts a Bully round in the left group, it asks higher IDs; messages to 4, 5, and 6 do not cross the partition. From its local view, no higher-ranked node replies, so 3 may announce itself coordinator. Meanwhile, 6 remains leader from the right group's perspective.

| Time | Group `{1,2,3}` | Group `{4,5,6}` |
| --- | --- | --- |
| Before partition | Knows process 6 as leader. | Process 6 is the leader. |
| Network splits | Times out 6; election messages to IDs 4–6 cannot cross the partition. | 6 continues responding to 4 and 5. |
| Each group continues | 3 may win inside the left group because it is the highest-ranked reachable process there. | 6 continues as leader for the right group. |
| Network heals | The sides may receive different leader announcements and have separate write histories. | Rank alone does not determine which writes to keep or discard. |

```mermaid
sequenceDiagram
    participant P3 as P3 · left group
    participant P4 as P4
    participant P5 as P5
    participant P6 as P6 · old leader
    Note over P3,P4: Partition blocks communication between {1,2,3} and {4,5,6}
    P3->>P4: ELECTION (message cannot cross partition)
    P3->>P5: ELECTION (message cannot cross partition)
    P3->>P6: ELECTION (message cannot cross partition)
    Note over P3: No higher response · 3 announces a local coordinator
    Note over P6: 6 still responds in the right group and remains its local leader
    Note over P3,P6: After healing, rank election does not merge replicated logs
```

Bully, Ring, and rank-based variants do not have a shared quorum rule to prevent this situation. Invitation is designed to allow multiple leaders for separate groups; if a partition lasts, those groups may keep operating independently and merge later. These introductory algorithms help explain election flow and message cost, but do not by themselves preserve database-log safety when both groups accept writes.

An old node may also restart or resume from a pause without knowing that it lost authority. In quorum protocols such as Raft, increasing terms help a node recognize stale authority; for an external storage/resource, a fencing token must be checked by the resource on every write. Saying “this node is leader” or sending `COORDINATOR` does not make storage reject old requests by itself.

When the network heals, a protocol must resolve the separate histories: which log to keep, which uncommitted entries to discard, and who may continue. Rank and topology cannot answer those questions.

## Electing a leader does not make the database log safe

Election creates an opportunity for **liveness**: after the old leader is no longer reachable, members may choose another coordinator and make progress. But in a database, the new leader must also be eligible to preserve committed entries. Bully and Ring select by rank/topology; they do not inspect or validate a replicated log before choosing a winner.

In Raft, becoming leader is tied to a term, votes, and log freshness. A candidate sends `RequestVote` with its term and information about its last log entry. Each server votes for at most one candidate per term; a voter grants a vote only if the candidate is not stale in term and its log is at least as up-to-date as the voter's. If the last-entry terms differ, the later term wins; if they match, the longer log is considered more up-to-date. Quorum intersection and this rule preserve committed entries. “Highest ID wins” cannot replace it.

For example, in a five-replica cluster, entry `x=8` was committed on a quorum before the leader failed. Another node has a higher ID but lacks that entry. Rank alone cannot make it a safe replacement. Raft rejects its vote request if its log is not fresh enough; replication/commit rules after the election continue to constrain new decisions. An elected leader also does not automatically commit every new write. In Raft, a current-term entry may be marked committed after it is replicated to a majority; an entry from an older term does not become committed merely because it appears on a majority, but is established by the commit rule when a current-term entry is committed.

| Mechanism | How does it choose/recognize a leader? | What protects the committed log? |
| --- | --- | --- |
| Bully / Ring | Rank within the membership/topology a process sees. | No general log-eligibility rule; a partition can create multiple leaders. |
| Invitation | Current groups and their merge rule. | Multiple leaders may coexist; a separate protocol must resolve histories. |
| Raft | Term, at most one vote per server per term, and a majority. | Votes only go to an up-to-date candidate; append/commit follows log and quorum rules. |
| Paxos/Multi-Paxos | Ballots and acceptor quorums; proposers/leaders may change. | Quorum intersection and rules that carry forward previously accepted/chosen values; not rank alone. |

Paxos can also have competing proposers. A proposer winning from one local view is not enough; ballots and quorums require the protocol to preserve accepted values when choosing the next value. “Election identity” is therefore part of a consensus protocol, not something a standalone rank algorithm can replace for a database log.

In consensus protocols, a node can discover a higher term and step down from stale authority. Raft must preserve safety even if a node learns about a newer term late; timeouts/elections affect when the cluster has a leader and can progress, while quorum/log rules constrain what may be committed. For a resource outside the replicated log, fencing at the write recipient is an additional check against old requests.

A **stable leader election** uses rounds and a timeout-based failure detector to keep the same leader while its process remains alive and reachable. “Reachable” matters: a slow network may make one group suspect a leader while another still sees it. Stable election can reduce leadership churn when its assumptions hold, but a timeout is not proof of a crash and does not replace quorum, log eligibility, or fencing.

## Which model should you learn or use?

| Election style | Fits when | Main cost or risk |
| --- | --- | --- |
| Bully | Membership is fairly stable, ranks are clear, and processes can message each other | Many messages when several nodes contend; rank is not a quorum |
| Next-in-line | A backup list is maintained with the current leader | A candidate in the list may be dead or stale |
| Candidate/ordinary | You want to limit which processes can win | The candidate set and tiebreaker still need consistent membership |
| Invitation | Existing groups should merge incrementally | Multiple leaders may exist before merge; conflicts need handling |
| Ring | The ring topology is known and unreachable nodes can be skipped | Election and announcement traverse the ring; partitions can create multiple winners |

In production, prefer election that is part of a consensus protocol with defined safety properties. The classic algorithms remain useful for understanding message costs, rank, topology, and the difference between choosing a coordinator and guaranteeing uniqueness.

## Check your understanding

**In Bully, why does process 3 not announce itself when node 6 times out?** A higher-ranked process may still be alive; in the example, 4 and 5 respond, so 3 hands the election to the highest responder.

**What can happen across partitions `{1,2,3}` and `{4,5,6}`?** The left group may select 3 because it cannot see a higher node, while the right group continues with leader 6. Both elections reflect local membership views.

**Should a high-ranked node with a stale committed log lead a database?** Rank alone cannot decide. A consensus protocol such as Raft checks term/log freshness during voting and commits entries only under its replication/quorum rules.

**What does Ring do after selecting a winner?** It circulates an announcement; traversing the ring to find the highest rank and notifying members are separate logical steps.

**After a partition heals, can `COORDINATOR` announcements reconcile two logs?** No. Consensus/replication rules must choose a valid history, and fencing must stop stale authority from writing.

*Database Internals*, Ch.10 PDF pp.327–339 and Ch.14 (Raft) PDF pp.468–471. See also the [original Raft paper](https://raft.github.io/raft.pdf); rank/group election and quorum/log eligibility are distinct layers.
