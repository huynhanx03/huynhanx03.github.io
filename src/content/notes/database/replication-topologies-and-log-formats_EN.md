---
title: "How Does a Database Replicate Changes?"
category: "Database"
description: "Compare three write topologies, learn what replication logs carry, and follow how a new replica starts from a snapshot."
updated: 2026-11-05
translationKey: "database/replication-topologies-and-log-formats"
---

A database with several replicas does not make those copies identical by itself. Every write must reach the nodes that store the same data through rules that let them apply changes in the right way and cope with slow or disconnected nodes. A replication design therefore needs to answer three questions: **which node accepts writes, how are writes propagated, and at what milestone does the client receive an acknowledgment?**

Replicas keep copies of the same dataset to improve service when a node fails, place data closer to users, or spread read load. This is not sharding: sharding divides different pieces of data among nodes. Replication is also not a backup; an accidental deletion copied to every replica is still deleted data. The [backup and recovery objectives note](../database-backups-and-recovery-objectives/) explains why these mechanisms protect against different failures.

## Who is allowed to accept writes?

There are three common families of replication topology. They differ first in where a change begins and how other nodes learn about it.

| Topology | Write path | What becomes easier | New cost or question |
| --- | --- | --- | --- |
| **Single-leader** | A client writes to one leader; the leader sends a log to followers. | There is one change order chosen by the leader; followers can serve reads if lag is acceptable. | The leader coordinates writes; when it fails, the system must detect it, choose a new node, and block the old node’s authority. |
| **Multi-leader** | Multiple leaders accept writes independently, often in different regions, then send changes to one another. | Writes can be handled near clients and continue during a temporary inter-region disconnection. | Two leaders can edit the same data; different message order can create conflicts or violate causal order. |
| **Leaderless** | A client or coordinator sends a write to multiple replicas; an ACK threshold determines success. | The system need not wait to elect a single leader; one slow replica need not block every request. | The system must know which replicas have which version, choose versions during reads, and repair missed copies. |

### Do not equate Dynamo with DynamoDB

In this chapter, **Dynamo-style** refers to a family of leaderless databases inspired by Amazon's internal Dynamo design. The original Dynamo system was never released outside Amazon. **DynamoDB** has a similar name but, according to the book, uses a different architecture: single-leader replication based on Multi-Paxos. Riak, Cassandra, and ScyllaDB are examples of open-source databases using leaderless designs. Check how a product accepts writes, selects replicas, and acknowledges quorums instead of inferring its topology from its name.

A topology name does not by itself specify a database’s consistency or durability promise. A topology can be deployed with different policies; inspect the specific system’s write acknowledgments, replica reads, and recovery behavior.

## Single leader: one shared order, many copies following it

Suppose an order changes from “preparing” to “shipped.” The client sends the write to the leader. The leader applies the change and sends enough information for followers to update in the same order. A follower does not accept client writes; if a client reads it before the log arrives, it may still show the old status.

Even with one leader, “write succeeded” depends on when the leader responds. Replicas can use different acknowledgment policies:

| Milestone before the client receives success | What the system can usually do next | Risk to understand |
| --- | --- | --- |
| The leader processes the write without waiting for a follower | Respond quickly and continue while followers lag | If the leader is lost before a follower receives the log, an acknowledged write may be absent from the promoted node. |
| Wait for one follower to acknowledge | Ensure that follower reached the milestone defined by configuration | If the follower does not respond, the write may wait or fail; know whether ACK means received, logged, or durable. |
| Wait for a quorum | A sufficiently large group has acknowledged according to the protocol | This can add latency and does not by itself guarantee every configuration will immediately read the new version. |

**Synchronous** usually means the leader waits for one or more followers to acknowledge before reporting success; **asynchronous** means the leader does not wait for followers to finish before responding. Those words do not fully describe what the ACK confirms. For example, a system may wait for a follower to receive a log without waiting for that log to be flushed to durable storage. Read the engine’s definition rather than inferring it from “sync.”

A **semisynchronous** setup may wait for at least one follower while other followers replicate asynchronously. If the synchronous follower is unavailable, the system may stop accepting writes, choose another follower, or switch policies, depending on configuration. If every replica is required to respond synchronously, one nonresponsive node can reduce write availability. Conversely, if the leader acknowledges before any copy receives the log, a failover can lose the last writes. The [note on what changes when a database has multiple nodes](../distributed-database-failures-and-consistency/) explains why a timeout after a write leaves the client uncertain.

## What information does a replication log carry?

A follower needs enough information to reproduce a change. A database may send the original statement, a physical log from the storage engine, or a logical log describing changed rows.

| Log style | What the follower receives | Advantage | Risk or limitation |
| --- | --- | --- | --- |
| **Statement-based** | A write statement, such as INSERT or UPDATE. | Compact; easy to understand and preserves intent at the SQL level. | The same statement can produce different results if it calls NOW(), RAND(), depends on ordering, or has nondeterministic triggers or side effects. |
| **Physical / WAL shipping** | Low-level information about changed pages, blocks, or bytes in storage. | The follower can recreate the physical structures corresponding to the leader. | Tightly coupled to the engine’s layout and version; mixed-version upgrades may be constrained. |
| **Logical / row-based** | Records describing inserted, updated, or deleted rows, often with transaction boundaries. | Decoupled from page layout; often easier to make version-compatible and can support CDC. | It must identify which rows to change; schema and concurrent changes still need compatibility rules. |

These are families of representations, not one universal wire format. With statement-based logs, followers must run statements in the same order and need deterministic results; if a statement uses the current time, randomness, or side effects, replicas may produce different state.

Physical WAL is designed primarily to recover a storage engine. Because it can describe page- or byte-level changes, it is often closely tied to the physical format. A logical log records data-level changes and separates the replication protocol from page structures. For example, MySQL can use a row-based binlog alongside InnoDB’s WAL; PostgreSQL can decode WAL into row events for logical replication. Exact compatibility still depends on versions and configuration. WAL recovery is covered in the [WAL and recovery note](../write-ahead-logging-and-recovery/).

One way to make statement-based replication safer is for the leader to replace a nondeterministic call such as `NOW()` with its concrete value when it writes the statement to the log. Followers then execute the same statement with the same input and in the same order. This resembles **state machine replication**: nodes start from the same state and process the same deterministic operation sequence. Triggers, stored procedures, and side effects make determinism difficult to guarantee in practice, so some engines switch to row-based logging when a statement may produce different results.

With a row-based log, an `INSERT` record carries the new column values; a `DELETE` record must uniquely identify the deleted row, usually by primary key, or log its old values when no key exists; an `UPDATE` record identifies the row and carries the new values of changed columns. A transaction that changes several rows produces several row events followed by a `COMMIT` record. A follower must preserve that boundary so it does not expose only part of a transaction as if the whole transaction had completed.

Log abstraction also affects database upgrades. Physical WAL is tied to internal layout, so leaders and followers usually need compatible versions and may not be upgradeable independently. A logical log separates data-change events from page layout and can sometimes remain backward-compatible: upgrade followers first, promote an upgraded node, then upgrade the remaining nodes to reduce downtime. This is possible only when the exact versions and configuration support mixed-version replication; the word “logical” alone does not guarantee it. Because logical records are easier for other consumers to parse, an engine can also expose them for change data capture (CDC), for example to an analytical store or specialized index; downstream pipeline design is outside this note.

## Which snapshot does a new replica start from?

A new follower cannot safely copy files that are changing on the leader. If each file is read at a different time, the copied set may not form a consistent snapshot. A safer approach pairs a consistent snapshot with an exact position in the replication log:

| Step | What the new replica does | Why the step matters |
| --- | --- | --- |
| 1. Take a snapshot | Obtain a consistent database snapshot at point S. | Tables and indexes must represent the same logical state. |
| 2. Record a log position | Associate the snapshot with the engine’s LSN, binlog coordinate, GTID, or equivalent locator. | Know which log entries are already included and which must be replayed. |
| 3. Copy the snapshot | Transfer the base data to the new node. | The node needs enough initial state to begin catching up. |
| 4. Replay the backlog | Read the log beginning exactly after the snapshot position up to the present. | Recreate writes that happened while the snapshot was copied. |
| 5. Follow the live stream | Continue receiving new log entries from the leader or active topology. | The node moves from recovery into active replication. |

If the required replication log was deleted before the node caught up, it cannot replay missing history from a position that no longer exists; it usually needs a fresh snapshot. A follower returning after an outage can also create a large catch-up load for itself and the leader. Snapshots and logs may also be used for backup, but retention and recovery goals must be designed explicitly.

## The log also determines change order

With a single leader, the leader chooses an order and followers apply the log in that order. This lets each follower start from the same history, provided it receives all required entries and applies the same semantics. A transaction that changes several rows also needs a commit boundary so that a follower does not expose half of the change as if the transaction were complete.

When multiple leaders accept writes independently, there is no natural global order for every change. For example, A creates a customer row; after seeing that row, B updates its address. But because network paths have different delays, replica C may receive B's `UPDATE` before A's `INSERT`. If it applies messages in arrival order, C sees an update for a row that does not exist and only later sees the insert. This violates causal order: the update depends on the insert, so every replica needs to process them in that relationship. A **concurrent write** does not mean two people must click in the same nanosecond; it means that when each write was made, neither side knew the other write had occurred.

### Writing from several regions: faster locally, harder to keep one history

With a **single leader across regions**, every write still has to reach the region that holds the leader. A distant user may wait for a cross-region network round trip before the write completes. If that region becomes unreachable, users in other regions cannot write until leadership is transferred safely.

With **asynchronous multi-leader replication**, each region has its own leader; inside a region, the database may still use leader–follower replication, while the leaders exchange change logs with one another. Users usually write to the nearest region without waiting for a cross-region round trip. If a region or inter-region link is temporarily disconnected, the other reachable regions can keep accepting writes; when connectivity returns, logs continue to flow and conflicts must be handled. This improves local write latency and the ability to keep writing through some network failures, but readers elsewhere may see stale data, and writes accepted independently by different leaders may violate an invariant when combined.

| Concern | One leader for every region | Multiple asynchronous leaders |
| --- | --- | --- |
| Normal write path | Reaches the leader's region; may pay cross-region network latency. | Is processed near the client, then propagated. |
| Inter-region link failure | Writes from a region that cannot reach the leader usually wait or fail. | Regions may keep writing independently; they converge after reconnection if replication and conflict handling continue. |
| Ordering and invariants | One leader orders writes, making some global constraints easier to enforce. | Two individually valid writes may violate a constraint together; consistency guarantees are usually weaker. |
| Operations | Failover must choose a new leader and prevent two nodes from accepting writes. | Concurrent writes, out-of-order messages, and conflicts must be handled after regions exchange changes. |

Multi-leader replication can be synchronous, but if each leader must wait for its peers, an inter-region outage can block writes. If one node merely forwards every write to another node and waits for the result, the arrangement effectively behaves like single-leader replication. Most of the multi-leader benefits described here therefore depend on asynchronous replication.

The consistency trade-off is about more than displaying stale data. Two regions might simultaneously withdraw money from the same balance or register the same username: each write looks valid on its own, but together they can create a negative balance or a duplicate name. If the database must preserve an invariant like this, it needs an authoritative place to coordinate the decision or a sufficiently strong coordination protocol; multi-leader replication does not preserve the constraint merely because each node runs a local transaction.

Multi-leader replication is less common than single-leader replication, and many products implement it as an add-on feature. This can create configuration traps or subtle interactions with auto-increment keys, triggers, and integrity constraints. Check the documentation for the exact engine and version, and test important failures, conflicts, and constraints before relying on it.

An application that must keep working while a device is offline can keep a local database on each device. A phone, laptop, and other devices can accept reads and writes locally; when connectivity returns, their changes are synchronized asynchronously. This is multi-leader replication at device scale: each copy may follow its own history for a while, and synchronization lag can last hours or days. Reads from two devices that have not caught up can therefore return different results.

A database replica is only one part of the system. In the sync-engine model, the application keeps persistent data on the device, sends changes while online, receives changes from other devices, and merges them into its local copy. Local reads and writes are usually fast and do not have to wait for a network call; that does not mean synchronization always succeeds or that conflicts disappear. An offline-first application lets a user continue working without a connection. Local-first has a broader goal: the application should remain useful even if its provider's online service disappears. These terms describe application-level goals, not a general guarantee made by every database.

This model fits when the data a user needs can be downloaded ahead of time and kept persistently on the device. It does not fit when each device would have to copy an enormous dataset, such as an entire online store catalog. The database questions are which copy may accept writes, when changes travel, how much lag is acceptable, and how versions converge or conflicts are handled. The sync interface, UI updates, and collaboration workflow belong to the application layer; the next section focuses on conflict-resolution mechanisms.

Some conflicts can be avoided by routing every write for a record to one designated leader. If ownership moves, the handoff must avoid a period when both leaders accept writes; otherwise the conflict-avoidance rule fails at the transition. Another example is assigning disjoint ID spaces to leaders—for instance, odd numbers to A and even numbers to B—so they cannot generate the same ID. Disjoint ID spaces prevent duplicate IDs; they do not resolve two writes to the same record or enforce a business invariant.

The leaders also need a path for forwarding changes. Common shapes include:

| Forwarding shape | How changes travel | Failure or ordering concern |
| --- | --- | --- |
| **Circular** | Each leader forwards changes to the next leader, forming a ring. | A failed link or node can interrupt propagation around the ring unless the system reroutes; the system must also recognize changes it has already seen to avoid forwarding them forever. |
| **Star** | Every other leader sends changes through a designated central leader. | The center is a forwarding dependency; failure can delay or interrupt propagation to the other regions. |
| **All-to-all** | Each leader sends its changes directly to every other leader. | There is no single relay, but different network delays can make replicas receive independent changes in different orders. |

These shapes move replication messages; they do not, by themselves, resolve conflicting writes. Choosing a route is therefore separate from choosing how versions are compared or merged.

In a circular or star topology, each node needs to forward changes it received from another node. A log can tag a change with the IDs of the nodes it has passed through; if a receiver finds its own ID in that path, it ignores the change instead of forwarding it forever. This prevents loops but does not prove that every node received the message. Rings and stars also depend on their forwarding links; all-to-all offers more alternate paths but sends more messages and can still deliver independent changes in different orders.

In the example above, replica C receiving an update before its dependent insert is an ordering bug even though the two operations are not concurrent. Wall-clock timestamps alone cannot fix it: clocks may be skewed, and a timestamp does not say that the update depended on the insert. The log must preserve causal relationships or carry suitable causal metadata; many multi-leader systems do not do this well, so their actual guarantees need to be checked.

Version or causal metadata helps distinguish a change that follows another from one that is genuinely concurrent. A wall-clock timestamp is not always enough to infer that relationship. If two concurrent writes update the same value, the topology needs a policy to detect and handle the conflict; choosing “the greatest timestamp wins” may discard a write that was reported as successful. The [replication, quorum, and anti-entropy note](../distributed-replication-quorums-and-anti-entropy/) goes deeper into versions, merging, read repair, and repair logs.

With leaderless replication, each replica may receive a different subset of writes, so a read depends on which replicas have received which version. A quorum specifies how many responses are needed, but a quorum condition alone does not resolve every concurrent write, rebalancing event, or clock skew. Those details must be considered alongside the consistency contract and are revisited in the note on consistency models.

### When replicas are slow: wait for fewer responses, but understand the trade-off

A **single-leader** database can read from its leader to avoid a stale follower read, but all reads compete for the leader's capacity. If the leader is overloaded, every client waits; if it fails, the system must detect the failure and complete failover before the write path is stable again. Reading from followers spreads load, but is safe only under the freshness contract the actual configuration provides.

With leaderless replication, the client or coordinator sends requests to replicas in parallel and waits for `R` responses. If one node is slow while enough others respond, the system can use the `R` fastest responses. Choosing the fastest responses this way is often called **request hedging**; it reduces tail latency when a node is unusually slow (**a gray failure**) but not fully down. The trade-off is that a larger quorum may wait longer and needs more nodes available at once. Increasing `W` also raises the number of acknowledgments required before a write completes.

Leaderless replication is not free when a node returns: replaying hints adds load when the cluster may already be strained. A large partition that leaves fewer than `R` or `W` replicas reachable can still make requests fail. A **sloppy quorum** lets a node outside the natural replica set temporarily accept a write, but a later read from the natural set may not see it until handoff finishes. Multi-leader replication can sometimes tolerate a network interruption better when a client can still reach a nearby leader; in exchange, cross-region writes propagate asynchronously, so another region may be stale.

### Leaderless replication across regions: where is the quorum counted?

A client can send a write to a coordinator in its nearby region. The coordinator fans out to replicas in that region and one replica in each other region; a replica in a remote region then forwards the write to its local peers. The consistency policy determines whether the request must wait for quorums across all regions or only for a local quorum. Waiting for remote regions gives reads a better chance of seeing a recent write across the system, but pays inter-region round trips. Waiting only for the local quorum lowers latency, while the write may not yet have reached other regions, making stale reads there more likely. In the layout described here, `N` may count the key's replicas within one region; do not mistake a local quorum for a quorum covering the whole multi-region database. Consistency-level names and exact guarantees remain engine-specific.

## Summary: replicas address several needs and create more rules

Databases keep replicas for several reasons: to keep serving when a machine or region fails, retain another copy against hardware loss, accept local writes during a network interruption, place data closer to users, and spread read load. These goals do not automatically arrive together. Every copy adds another history to update, so a system must account for network delay, temporarily unavailable nodes, concurrent writes, and faults that are harder to notice, such as silent data corruption.

The three main approaches put writes in different places: single-leader sends writes to one leader; multi-leader allows several locations to accept writes; leaderless sends writes and reads to several replicas to detect or repair stale copies. Replication can also be synchronous or asynchronous: synchronous replication adds waiting for a chosen acknowledgment milestone, while asynchronous replication has a faster write path but may lose recent writes if the leader fails while a follower is behind.

Because a follower may return stale data, a session may need **read-your-writes**, **monotonic reads**, and **consistent-prefix reads**. With multi-leader or leaderless replication, the system needs metadata to tell which writes are causally related and which are concurrent, then a policy such as LWW, manual resolution, or mergeable data types such as CRDTs. Those policies have different limits and do not automatically preserve every business rule. This chapter assumes each replica stores the whole database; when the dataset no longer fits one node, sharding addresses data distribution and introduces new transaction boundaries.

## Check your understanding

**Can a new follower start from any snapshot and request all remaining logs?** No. The snapshot needs a consistent point and an exact log locator. If the corresponding log is no longer retained, the follower needs a fresh snapshot or an equivalent engine-specific bootstrap procedure.

**The leader returns COMMIT before a follower receives the log. What might happen if the leader fails immediately afterward?** A promoted follower may be missing the just-acknowledged write. The outcome depends on which nodes received the log, their replication positions, and the failover policy.

**Two leaders update the same row, but messages reach a replica in a different order. Can choosing the greatest timestamp solve everything?** No. Clocks can be skewed, the writes may be concurrent, and “last write wins” may discard a change. The system must define its conflict semantics and which data can be merged safely.

Sources read: *Designing Data-Intensive Applications*, second edition, Chapter 6, PDF pp.221–232 for single-leader topology, synchronous/asynchronous acknowledgment, snapshots, catch-up, and replication logs; pp.240–248 for multi-leader replication, forwarding, conflict avoidance, causal ordering, and conflicts; pp.253–260 for leaderless replication, versioning, repair, quorum, performance, and multi-region trade-offs; pp.267–268 for the chapter summary. Chapter 13, “Composing Data Storage Technologies,” PDF p.571, also names replication logs as the mechanism that keeps database copies aligned with the leader. The next note examines replication lag, session guarantees, and failover.

