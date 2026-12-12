---
title: "Why Does a Saved Change Still Look Old?"
category: "Database"
description: "Follow replication lag, three guarantees a read session can provide, and the decisions a database must make during failover."
updated: 2026-10-27
translationKey: "database/replication-lag-session-guarantees-and-failover"
---

Mai changes her delivery address and the database reports success. She reloads the page, but the page reads from a follower that still shows the old address. That does not yet prove the write was lost: the leader accepted the write, while the follower may not have applied the corresponding log entry. The gap between those events is **replication lag**.

## A successful write does not mean every replica has seen it

With asynchronous leader–follower replication, the leader can report success after processing a write without waiting for every follower to receive or apply the log. A slow follower therefore need not block writes. The trade-off is that the same query can return different results depending on which node serves it immediately after the acknowledgment.

| Time | Leader | Follower serving the read |
| --- | --- | --- |
| 1. Mai updates her address | Writes the new address to its history. | Has not received the change. |
| 2. The leader reports success | The write has reached the acknowledgment milestone selected by policy. | Still has the older version. |
| 3. The page reloads | This request is not sent to the leader. | Returns the old address because its log is behind. |
| 4. The follower catches up | Keeps the new address. | Applies the log; a later read can return the new address. |

**Lag is not always a stable time value.** It can be measured as an observed delay or a distance between log positions, but a follower may fall behind because of network, write load, disk activity, or time offline. Eventual consistency generally promises that replicas will converge if writers stop making new changes for long enough and propagation/merging continues; the word “eventually” does not promise convergence within one second or one minute. If the application cannot tolerate long stale reads, it needs an explicit stronger guarantee instead of assuming lag will stay small. This is not unique to NoSQL: a relational database’s asynchronous follower can also be in an eventually consistent state.

Reading from multiple followers can increase read capacity and place data closer to users. This scaling approach usually accepts asynchronous replication. If every follower must synchronously acknowledge every write, one unresponsive node or network path can make writes wait or stop; the more followers there are, the more ways a “wait for all” policy can stall. A real system may wait for one follower, a subset, or a quorum—the acknowledgment point and its consequences depend on the specific protocol. The [replication topologies and log formats note](../replication-topologies-and-log-formats/) explains these milestones.

Do not infer consistency from labels such as “distributed,” “NoSQL,” or “SQL.” Application code can route selected reads to the leader or to a synchronously updated follower to provide stronger behavior than the default read path, but implementing this correctly across sessions and failures is complex and easy to get wrong. The simpler programming model is often a database that provides a strong replica-consistency guarantee, such as linearizability, together with ACID transactions; the application can then reason more like it is using one node. This coordination is not free: it adds latency and affects behavior during a network partition. *Designing Data-Intensive Applications* mentions the trend called NewSQL for databases aiming to combine transactions with distributed scalability—the label itself is not a consistency guarantee. Choosing a weaker consistency guarantee can reduce overhead or allow the system to keep serving through some network failures, but the application must handle stale data and conflicts according to the database’s actual contract. The [distributed consistency models note](../distributed-consistency-models/) distinguishes these guarantees.

## Three ways to avoid seeing data move backward

An application may not need every client in the world to see the same value immediately. But each session may still need stable rules instead of choosing a replica at random for every read.

| Guarantee | What the user needs | How a read can violate it |
| --- | --- | --- |
| **Read-your-writes** | After Mai changes her address, her next read must not return the previous address. | The write goes to the leader, but the next read goes to a follower that has not received the log. |
| **Monotonic reads** | After Mai has seen a newer state, a later read must not return an older state. | The first read goes to a nearly caught-up follower; the next is routed to a more delayed follower. |
| **Consistent prefix reads** | If change B happens after and depends on A, a reader must not see B before A. | A and B propagate through shards or replicas at different speeds, so the answer appears before the question. |

Figure 6-4 shows a different anomaly: user 2345 reads a comment from follower 1 and sees the newly written row. The next read is routed to the slower follower 2, which has not seen it. Time appears to move backward even though no write was undone. The cause is that the two reads were served from different replication positions. To preserve **monotonic reads**, a session must not see a version older than one it has already seen; pinning a user to one follower is an approximation, while changing nodes requires checking the version as described below.

Consistent-prefix reads protect causal order, not just freshness. Imagine a question and its answer stored on two shards: the answer is written after its author has read the question, but the answer shard's replica catches up before the question shard's replica. An observer can see the answer before the question, like hearing an answer before the question was asked. If every write is applied in one global order, readers see only a prefix of that order; independently operating shards have no such shared order, so one read that combines newer data from one shard with older data from another can violate causality. Placing causally related writes on the same shard is one way to preserve local order, but it can constrain data placement. Other systems track dependencies explicitly. The [distributed consistency models note](../distributed-consistency-models/) distinguishes these session guarantees from causal consistency, linearizability, and broader models.

These guarantees describe what one client or reader observes; they do **not** force all clients to see one global order, and they do not mean every read returns the newest data. Reading from the leader can provide read-your-writes for a write on the current authoritative branch; it does not automatically give every client the same order, keep a session monotonic after a branch change, or restore a write dropped during failover.

## How can a system handle the lag?

No routing trick fits every query. Choose a read path based on what the user needs to see, and account for the latency and load it shifts to the leader.

### Read after your own write

If Mai just changed her profile, the system can send reads of her profile to the leader or to a follower that has acknowledged and applied that write. Reads of less time-sensitive content can still use asynchronous followers. Routing by owner only helps if the system knows which record the user just changed; if nearly every screen needs read-after-write behavior, the leader can become a bottleneck.

Another option is to keep a **session token** indicating how far the write got in the log, such as an LSN or version supplied by the engine. For the next read, the database can choose a follower that has applied at least that token, wait for a follower to catch up, route to a newer node, or report that it cannot meet the requirement yet. A token is comparable only within the scope defined by the database: an LSN from one shard does not automatically define a total order across every shard. If the same account uses a phone and a computer, the devices must share session context to know about a write made on the other device.

Routing also depends on where the leader is. A cloud region often contains several availability zones—separate data centers connected by a fast network and isolated power/cooling. Multiple zones can tolerate some zone-level failures but do not protect against an outage affecting the whole region. Replicating across regions increases latency and network cost; if the leader is in one region, a read that must return to it may travel far. Two devices belonging to the same user may also be routed to different regions, so their session token/context must be shared rather than kept only on one device or connection.

The system can temporarily route reads to the leader after a write or exclude followers whose lag exceeds a threshold. This is a policy based on a time-window and lag-measurement assumption; it is not a mathematical guarantee if a follower falls farther behind than expected or the metric does not reflect the data needed by the query.

### Keep a read session from moving backward

**Monotonic reads** can be supported by routing a user to the same follower, for example by choosing a replica from the user ID instead of distributing each request randomly. But if that follower fails, is reinitialized, or is replaced by a node that has not reached the version the user already saw, sticking to a node is no longer enough. When switching nodes, carry a minimum version to read and wait or route to a replica that has reached it.

### Preserve the before-and-after relationship between changes

If a user posts a question and someone else replies, readers should not see the reply before the question. One simple approach is to place causally related changes on the same shard so they follow one order. If that is not possible, the database needs to track dependencies or versions and delay applying a change or returning a result until its predecessors are present. This is broader than a simple session token; it connects to [causal consistency](../distributed-consistency-models/).

## When a leader fails, lag becomes a data decision

A failed follower can often read its local log to find the last position it applied, request the missing portion from the leader, and resume the stream. That catch-up can increase load on both leader and follower. If the leader has deleted a log segment the follower needs, the replica cannot invent the missing history; it usually must be recreated from a suitable snapshot or backup and then replay whatever logs remain available. The [backup and recovery objectives note](../database-backups-and-recovery-objectives/) explains how an operational replica differs from data retained for recovery.

Leader failover is harder because the system must transfer **the authority to accept writes** without letting the old node continue writing in parallel:

| Step | What the system must do | Correctness question |
| --- | --- | --- |
| 1. Detect that the leader is unresponsive | Wait for a timeout or use a safe operational procedure. | Did the node fail, or is it only slow or disconnected? A timeout is evidence for suspicion, not proof. |
| 2. Choose a follower with a suitable history | Elect or appoint a new leader; usually prefer the replica that has applied the most valid log entries. | Which acknowledged writes have not reached this candidate? How much data loss does policy allow? |
| 3. Block the old leader’s authority | Demote and fence the old node before the new one accepts writes. | If both nodes believe they are leader, history can split into two branches. |
| 4. Move traffic and followers | Route clients to the new leader; let other followers continue from the accepted history. | Which replica follows the authoritative branch, and does a returning follower need catch-up or a new bootstrap? |

Automatic failover can reduce downtime, but a timeout that is too short can cause an unnecessary role change during a load spike or network glitch. A longer timeout reduces some false alarms but lengthens recovery when a leader really fails. Because silence cannot prove that a node is dead, some operations teams prefer manual failover for data-sensitive situations. More detail on elections and split-brain prevention appears in the [failure detection and leader election note](../distributed-failure-detection-and-election/) and the [consensus algorithms note](../distributed-consensus-algorithms/).

### When can an acknowledged write be lost?

With asynchronous replication, the leader can acknowledge a write before the follower chosen as the new leader receives it. If the leader fails immediately afterward, the candidate is missing that write. Choosing a replica with the newest log helps **minimize** data loss; it does not turn an asynchronous acknowledgment into a promise that every other node has the write. With synchronous or semisynchronous replication, the follower whose ACK the leader waited for is often the candidate that has the writes covered by that milestone—but only if failover selects a history containing them. Know whether ACK means the log was received, applied, or durably stored.

When the old leader returns, writes that exist only on its branch need a discard or reconciliation policy; the system cannot safely merge two histories merely by comparing timestamps. If database-generated IDs are also used as keys in another data store, losing writes during failover can make a counter move backward and assign an ID again. DDIA describes a MySQL incident in which a new primary reused an auto-incrementing key that was still present in Redis, causing the two systems to associate data with different objects and exposing private data. The lesson is that durability in each individual store does not protect an invariant spanning multiple stores.

**Split brain** occurs when both the old and new leader accept writes. Shutting down one node after detecting the condition may limit damage, but it does not undo writes already made on both branches. A fencing or epoch mechanism must be enforced by the resource that accepts writes, so a leader that has lost authority cannot keep writing; merely changing the leader’s name in a registry is not enough if the old node can still access storage.

## Choose the read path by requirement, not by node name

| Need | A possible read strategy | Cost or limit |
| --- | --- | --- |
| Avoid showing an old value just after the same client writes | Read from the authoritative leader or a replica that has reached the session token | Adds load or latency; the token must be carried across related requests and devices. |
| Scale queries that tolerate slightly stale data | Read from asynchronous followers | The application must tolerate stale reads, growing lag, and a follower that temporarily cannot serve the request. |
| Preserve causal order across related operations | Use the same shard or propagate causal context and wait for dependencies | Routing may be less flexible; context and ordering must be preserved. |
| Protect acknowledged writes during failover | Choose acknowledgment/replication policy for the failure model and verify promotion, fencing, and recovery | Tighter synchronization can slow writes or make them unavailable when replicas are missing; no policy protects against every failure domain by itself. |

Read directly: *Designing Data-Intensive Applications*, second edition, Chapter 6, PDF pp.228–230 for follower recovery, failover, candidate selection, split brain, fencing, and timeouts; pp.233–239 for read scaling, eventual consistency, three anomalies caused by lag, routing/session tokens, multi-device behavior, and consistency choices. This note focuses on lag effects and operational decisions; broader consistency models are covered in the related note.

Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.242–243, introduces the difference between service availability and data durability, then uses a primary/read-replica arrangement to scale reads. It illustrates why a replica may preserve a data copy without making the service operational again, and why a follower may return old data.

## Check your understanding

**Mai receives an ACK from the leader, then reads the old address from a follower. What happened?** The two requests reached nodes at different log positions. The ACK says the write reached the leader’s policy-defined milestone; it does not prove the follower applied the change.

**Mai saw a new comment, then reloaded and the comment disappeared. Which guarantee is needed?** Monotonic reads. Sticking to one follower may help, but after switching nodes the new node still needs to have reached the version Mai already saw.

**An asynchronous write was acknowledged, but the candidate had not received it before promotion. Does reading from the primary after failover guarantee that write will appear?** No. Reading from the current leader avoids a lagging follower on that branch, but it cannot restore a write missing from the chosen history. The acknowledgment/failover policy must address that risk, and the old leader must be fenced so two primaries cannot accept writes.
