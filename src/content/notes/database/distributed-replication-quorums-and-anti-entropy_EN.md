---
title: "Quorums, Causal Consistency, and Anti-Entropy"
category: "Database"
description: "Trace replica writes, vector clocks, read repair, hinted handoff, and Merkle trees toward convergence."
updated: 2026-11-05
translationKey: "database/distributed-replication-quorums-and-anti-entropy"
---

A replicated database must decide which nodes accept reads/writes, how many replicas must respond, and how divergence is found and repaired. “Three replicas” alone says nothing about strong consistency or availability; quorums, failure models, conflict rules, and repair behavior matter.

Separate three communication patterns. **Notification broadcast** has one coordinator send an update to nodes; it is simple in a small cluster, but depends on the sender and a complete membership list, and the sender and every recipient must overlap in uptime. **Pairwise anti-entropy** lets replicas periodically compare and synchronize state. **Cooperative dissemination** lets recipients forward information to other peers. A design often separates fast primary delivery from periodic repair that fills missed messages. Anti-entropy reduces replica divergence; it does not require the original coordinator to stay alive forever.

## Quorums and consistency

In **leaderless replication**, there is no single leader that orders every write. A client may send directly to several replicas, or ask a coordinator to forward the request; the coordinator fans out the write but does not turn concurrent writes into one shared order. Therefore one replica can be unavailable without leader failover, but the group must repair data that a node missed.

Let `N` be the number of natural replicas for a key, `W` the number that must acknowledge a write, and `R` the number that must answer a read. If both sets are chosen from the **same fixed group of N replicas**, `R + W > N` forces the read set and the acknowledged write set to share at least one node. The reason is simple: if they did not intersect, their combined size could not exceed N.

For example, with `N=5`, `W=3`, and `R=3`, three nodes acknowledge write version `v8`. A later read chooses any three nodes from the same group and must contact at least one of those three. In the example below, the coordinator receives `v8` from C and `v7` from D and E; it can identify D and E as stale and repair them.

| Replica | Acknowledged write `v8`? | Version before read | In read set `{C,D,E}`? |
| --- | --- | --- | --- |
| A | Yes | `v8` | No |
| B | Yes | `v8` | No |
| C | Yes | `v8` | Yes |
| D | No | `v7` | Yes |
| E | No | `v7` | Yes |

Intersection only means that a read **contacts at least one place that saw the successful write**. The database must still compare version metadata and choose or merge the right value. With two concurrent writes, the “largest version” may not include both changes; the system must keep siblings, merge with application rules, or use a datatype with a suitable merge operation.

| Condition | Why the formula may not provide the guarantee you expect |
| --- | --- |
| Reads and writes use different replica sets after membership changes or rebalancing | `N`, `R`, and `W` prove intersection only within the same membership set. During range movement, the two sides may calculate against different configurations. |
| A sloppy quorum writes to nodes outside the natural replica set | The ACK count still reaches `W`, but the write set is no longer the set used by the quorum calculation. |
| A write times out or reports an error after being applied to some replicas | Replicas that received the data do not automatically roll it back. A later read may see a failed write, while another read may not. |
| Two writes are concurrent or node clocks disagree | A quorum does not establish causal order or real-time order. Version/context and a conflict rule are still needed. |
| A replica loses data after ACK, or a read selects the wrong version | ACK counts do not replace durability, recovery, version comparison, or the protocol’s commit rule. |

Thus, `R + W > N` is a useful intersection condition, not a general proof of linearizability. It assumes the same replica set, well-defined write acknowledgments, and a read that can identify the appropriate version. If a write **reaches some replicas but does not reach W**, different quorum reads can even alternate between the old and new value. Blocking read repair can bring read-path replicas to one version to support monotonic reads, but it must wait for repair acknowledgments and does not make every history linearizable by itself.

Sending requests to replicas in parallel and waiting for `R` or `W` responses avoids waiting for every replica. The tradeoff is that larger quorums usually raise latency and require more nodes to be available at once. `R` and `W` need not both be majorities; their sets only need to intersect under the chosen model. If they are reduced so that `R + W ≤ N`, the system can serve more requests during a partition but stale reads become more likely. With leaderless replication, there is no shared log offset for measuring every replica’s lag. A hint count is only one hard-to-interpret signal: it does not tell us by itself how old the data is or how much divergence remains. Monitor repair age, outstanding hints, divergence, and actual stale reads, and define a meaningful alert threshold for the system’s promise of “eventual” convergence. This helps reveal whether replicas are converging or stuck because of a network/node overload.

With `N=3, W=2, R=2`, a database can usually keep reading and writing while one replica is temporarily unavailable; with `N=5, W=3, R=3`, it can tolerate two nonresponding replicas if membership is unchanged and enough acknowledgments arrive. For odd `N`, using a majority `(N+1)/2` for both `W` and `R` is common, but not required. A read-heavy workload might choose `W=N, R=1`: a read needs only one response, but a write needs every replica, so one failed node can stop writes. Choose `R/W` for the workload, failure tolerance, and consistency contract.

There are still cases where the formula alone cannot prove that a read always returns the latest value. If a node holding the new value fails and is restored from an older replica or backup, the number of copies containing the new value can fall below `W`. During rebalancing, two requests may calculate quorums over different membership sets. A read that overlaps a write may see the new value, while a later read sees the old one. A write that reaches some nodes but not `W` is not automatically rolled back; it may appear in a later read even though the client received an error. Clock skew may also make LWW discard a write that happened later in reality. This is why quorum intersection is a conditional argument, not linearizability or durability by itself.

Linearizable reads/writes respect real-time order; sequential consistency preserves one system-wide order but not necessarily real time; causal consistency preserves cause/effect order; eventual consistency requires replicas to converge if updates stop. Session guarantees such as read-your-writes or monotonic reads can use client-held session tokens/versions.

CAP applies when a partition occurs: the system must choose between responses consistent with single-copy semantics and continuing to serve potentially stale/conflicting responses. In normal operation there are latency/availability/consistency tradeoffs; CAP is not a universal “pick two of three” design rule.

## Vector clocks, conflicts, and CRDTs

Two writes are **concurrent** when neither knows about or depends on the other; this is about causal relationships, not whether their wall-clock times overlap. A **version vector** attaches a counter per replica to record which writes a version has seen. If every component of A is less than or equal to B and at least one is smaller, B has seen A: write B happened after A. If each vector has a component larger than the other, they are incomparable and the writes are concurrent; the system cannot infer that one write is “newer” merely because its wall-clock timestamp is larger.

Figure 6-14 shows three nodes receiving the same two writes in three different histories: node 1 receives only A, node 2 receives A and then B, and node 3 receives B and then A. If nodes blindly overwrite by message arrival order, they can end with different values. A database may detect the conflict while processing writes, or only later when read repair, hinted handoff, or anti-entropy compares replicas. “A write succeeded on one node” and “all nodes agree” are therefore different milestones.

If three replicas blindly overwrite according to message arrival order, they can end up with three different results for the same two concurrent writes:

| Replica | Message arrival order | Final value with blind overwrite |
| --- | --- | --- |
| R1 | Receives only A | A |
| R2 | A, then B | B |
| R3 | B, then A | A |

Version/context metadata helps detect that these writes are not one simple sequence. It tells the system to preserve both branches until an appropriate merge rule is applied.

### Causal context keeps a branch the client has not seen

Even with just **one database server**, two clients can edit the same key based on different reads. The server needs to know which version each client has seen. In the following example, the server assigns increasing version numbers to the `cart` key; a client sends back the version it read along with its new value. The server can process this context without understanding what kind of data the cart contains.

| Step | What the client writes and which context it sends | Branches the server retains after the write |
| --- | --- | --- |
| 1 | Client 1 reads an empty cart and adds milk. There is no earlier version to send. | `[milk]` at v1. |
| 2 | Client 2 is still working from its earlier empty-cart read, adds eggs, and sends context v0. | Client 2 has not seen v1, so `[milk]` and `[eggs]` are siblings; the server returns both. |
| 3 | Client 1 read `[milk]` at v1, adds flour, and sends context v1. | Context v1 replaces `[milk]` but does not include `[eggs]`; the server retains `[milk, flour]` at v3 and `[eggs]` at v2. |
| 4 | Client 2 has not seen the flour write. From its earlier read, it merges `[milk]` and `[eggs]`, adds ham, and sends context v2. | v2 replaces the `[eggs]` branch but is concurrent with `[milk, flour]` at v3; the server retains `[milk, flour]` and `[eggs, milk, ham]` at v4. |
| 5 | Client 1 read `[milk, flour]` and `[eggs]` at v3. It merges them, adds bacon, and sends context v3. | v3 replaces `[milk, flour]` but does not include Client 2's v4 branch. The final values are `[milk, flour, eggs, bacon]` at v5 and `[eggs, milk, ham]` at v4. |

The arrows below mean that a later operation knew about or depended on an earlier one. The clients can keep writing from an older branch without making the server accidentally delete a branch that it has not been told was merged.

```mermaid
flowchart LR
  E["Empty cart"] --> M["+ milk"]
  M --> F["+ flour"]
  E --> G["+ eggs"]
  M --> H["+ ham"]
  G --> H
  F --> B["+ bacon"]
  G --> B
```

The server increments the version after each write. When a write includes the version from an earlier read, the server can remove values that this context already includes, but must keep siblings with a higher version or branches absent from the context. The client therefore needs to read before writing and merge the siblings it receives. If it omits the context, the server does not know which state the new write was based on; it must treat the write as concurrent with prior writes and must not silently overwrite them. An older value can eventually be superseded once a client has merged all branches, but writes are not lost merely because messages arrive in a different order.

This is a scalar version per key on one database server. When several replicas can accept writes, a single number does not show which replica has seen another replica's history. Each replica then increments its own component in a **version vector**. Dominance shows that one vector includes another; incomparable vectors show concurrent branches. Reading from one replica and writing to another may create siblings if the write replica has not seen the full context, but metadata lets the database retain them instead of treating one value as the winner just because it arrived later.

Now consider several replicas editing a cart from an empty copy without seeing each other's changes:

| Change | Version context | Relationship |
| --- | --- | --- |
| Replica A writes `[milk]` | `[1,0]` | First version |
| Replica B, still based on the empty copy, writes `[eggs]` | `[0,1]` | Concurrent with `[1,0]`; both are siblings |
| A client reads both and merges them into `[milk,eggs]` | context `[1,1]` | Has seen both siblings |
| Replica A writes back the merged value | version `[2,1]` | New version includes both ancestors |

The replica returns causal context and all siblings when reading; the client sends that context and its merged value with the next write. The database replaces ancestors that the context says the client saw, but keeps newer siblings that the client did not read. If the client omits context, the database cannot tell which prior version the write was based on, so it may become another concurrent branch. The right resolution depends on the data: merging shopping-cart items may make sense, while replacing an entire profile may require asking the user.

In practice, “version vector” and “vector clock” are sometimes used interchangeably, but not every variant has the same semantics. A dotted version vector ties a write’s dot to causal context to distinguish overwrites from siblings precisely. Metadata grows with the number of replicas/actors; systems need a strategy to bound, compact, or change epochs without discarding causal relationships that are still needed.

Simple locks and compare-and-set rely on one current copy that all writes can see. With multi-leader or leaderless replication, a CAS at replica A can succeed without knowing that replica B just accepted another write; that local operation cannot by itself protect the whole database from lost updates. The system needs a shared coordination point, per-key write ownership, or retained concurrent versions to resolve later. If a database coordinates a distributed transaction or conditional write across the required scope, it can provide stronger protection; check the exact guarantee it offers.

CRDTs put convergence rules into a datatype instead of relying on every replica to process writes in the same order. Two common constructions are:

| Type | What replicas exchange | Core merge condition |
| --- | --- | --- |
| State-based CRDT (CvRDT) | Full or partial state | The join must be associative, commutative, and idempotent; state advances monotonically in a lattice order. |
| Operation-based CRDT (CmRDT) | Generated operations | Concurrent operations must commute; delivery must satisfy the datatype’s causal-delivery condition. |

A pair of operations **commutes** when changing their application order does not change the result. Independent counter increments can accumulate; adding two different elements to a set can also converge to the same result. A conditional write such as “update only if one seat is still available,” by contrast, depends on the state that was read, so two replicas cannot assume they can apply it independently and merge it like addition. When updates do not commute, the database needs coordination or must retain the conflict for another rule to resolve; LWW may silently discard an update.

A G-Counter only increments: each node increments its own component and merge takes the maximum of each component; the sum is the counter value. A PN-Counter adds separate vectors for increments and decrements. An OR-Set tags each add; a remove removes only tags it has observed, so a concurrent add is not accidentally erased. An LWW register selects a value by timestamp/tie-breaker; it is a conflict policy that can discard a concurrent update, not a way to detect causal relationships.

### Merging text: transform positions or use stable IDs?

Figure 6-11 starts with the string **`ice`**. One replica inserts **`n`** at position 0, producing **`nice`**; another concurrently inserts **`!`** at position 3, producing **`ice!`**. If the `!` insertion at position 3 is applied directly to `nice`, the character lands in the wrong place and produces **`nic!e`**.

**Operational transformation (OT)** records an operation's position, then transforms its index when another concurrent operation has already changed the text before it. In this example, after learning that `n` was inserted at the beginning, OT shifts the `!` insertion from position 3 to position 4; the result is **`nice!`**.

A **text CRDT** does not rely only on a mutable position. Each character receives a unique, immutable ID; an insertion carries the new character's ID and the ID of the character it is positioned relative to. When two characters are inserted concurrently at the same position, replicas use the IDs to choose the same order. They can therefore converge without transforming the other operation's index.

These operation representations can also be applied to lists/arrays and other data types, but they have performance and functionality trade-offs; some designs combine their advantages. OT is often used for collaborative text editing, while CRDTs are also used in some distributed databases. For this database discussion, the key difference is the merge mechanism: one transforms operation positions, while the other anchors operations to stably identified elements. Editing interfaces and user collaboration workflows are outside the database scope.

Do not assume every database stores causal vectors. Cassandra 5.0 timestamps each mutation and uses a last-write-wins rule to resolve conflicting mutations on a row; clock skew can therefore cause a write to be discarded. “Dynamo-style” describes a family of ideas, not a guarantee that every engine uses the same version metadata or conflict rule.

A CRDT preserves only the invariants represented by its datatype and operations. Two replicas can converge correctly and still violate a business rule such as “never sell more seats than are available.” Preserving that invariant needs coordination, partitioned ownership, or a datatype/limit designed for it.

When every replica eventually receives the same set of updates and merging produces the same state regardless of their arrival order, the system has **strong eventual consistency**: eventual delivery comes with a convergence guarantee. This still says only that replicas become equal; the oversold-ticket example shows that it does not prove the state satisfies a business invariant.

## Anti-entropy

Read repair detects differences during a read and updates stale replicas; hinted handoff stores a write temporarily for a missing node and delivers later; digest reads compare hashes/versions before fetching full data. A Merkle tree divides keyspace into hash ranges so replicas can find divergent regions without comparing every item. Bitmap version vectors summarize observed writes and missing sequence numbers so replicas can identify which part of a log to exchange.

Gossip gradually spreads membership/version data. Anti-entropy must handle long-offline nodes, tombstone retention, conflict rules, and repair bandwidth; removing a tombstone too soon can resurrect deleted data from an old replica. Full-cluster repair can spike I/O/network, so limit throughput and monitor progress.

## Repair scope and each mechanism’s flow

A coordinator broadcast sends an update to every known member. It is fast and simple in a small cluster, but depends on the sender and complete membership. Pairwise anti-entropy lets two replicas periodically compare state and send missing parts; it repairs missed updates but may read and compare much data. Gossip lets each node choose some peers and forward information; it is more decentralized and handles churn, at the cost of duplicate messages and probabilistic convergence time. Many systems use broadcast for primary delivery and periodic repair to fill gaps.

### Read repair

The coordinator asks the replicas that hold the key/range the client is reading, compares versions/results, and sends missing data to stale copies. For example, three `cart:42` copies have versions `v8`, `v8`, and `v7`: the coordinator returns data under the version rule and repairs `v7`. If repair is synchronous before the response, the current read may wait for a slow node; background repair makes the response faster, but a later read may still see stale data. This only checks keys/ranges that are read, so cold data can remain divergent. A merge iterator can record exactly which records are missing from each replica input and repair only those gaps.

Blocking repair can provide **monotonic reads** with a quorum protocol: after a client has read a version, replicas on the read path are brought up to at least that version before returning, so a later read cannot fall back to an older value if no intervening write occurs. Waiting for target acknowledgments, however, reduces read availability. A non-quorum read that repairs only some replicas cannot guarantee that the next read reaches one of them.

### Digest reads

The coordinator gets the full result from one replica and only a digest/hash from the others. Equal hashes indicate the responses have the same fingerprint; if they differ, the coordinator must fetch full results from those replicas to identify versions and repair. A digest mismatch alone does not say which version is newer. Hash collisions are unlikely but possible; record encoding/canonical order must also match before hashing.

### Hinted handoff and sloppy quorum

When a target replica does not accept a write, the coordinator may store a **hint** containing the mutation, its time/version, and the target node, then replay it when the node returns. A hint is usually not a natural replica’s readable copy; it is a record that helps deliver the mutation later. If the node holding the hint fails, the hint expires, or the target is absent too long, a hint is not a replacement for full anti-entropy. Replay must also be safe to retry and follow the database’s version/conflict rules. Cassandra has a product-specific `ANY` consistency level under which a hint may count as a write response; that does not make the hint a natural replica that can serve reads.

With a **sloppy quorum**, the system may send a write to a healthy node outside the original replica set so it can still accept the request. That node holds the data temporarily and hands it to the correct replica later. This improves write availability during a partition, but acknowledging nodes may not overlap as they would in a quorum over the intended replicas; an acknowledgment count alone does not prove linearizability.

For example, if a key belongs on `{A,B,C}` but `B` is down, the coordinator may write to `{A,C,D}`. The copy on `D` carries a hint that the write was intended for `B`. When `B` recovers, `D` replays the write before removing the hint. A read from `{B,C}` on another partition immediately afterward may not see the write still held by `{A,C,D}`. Sloppy quorum trades certainty about replica placement for the ability to accept requests while an intended replica is missing.

### Merkle trees and bitmap version vectors

A Merkle tree hashes key ranges at its leaves and hashes child nodes above them. Two replicas compare roots; if a root differs, they compare child branches to narrow down the divergent range. A branch with a matching hash can be skipped; a differing branch is opened down to smaller ranges. The tree **locates ranges to compare**; it does not decide which value wins. The database must then read records, compare versions/context, and apply a repair rule.

Smaller leaves make the range to transfer more precise, but produce more tree nodes and cost CPU, RAM, metadata, I/O, and network bytes. Updating a record may require recomputing parent hashes. The replicas must also compare the same key/token ranges, membership/configuration, and compatible data encodings; a schema or canonicalization difference can produce different hashes even when data has the same meaning. Trees may be built per partition or in batches to balance construction cost and freshness.

Imagine two replicas with matching hashes on the left branch but a mismatch on the right. They do not need to transfer the whole dataset: they descend only through the different branch until they reach a small range, then read records to decide how to repair them.

```mermaid
flowchart TD
  AR["A root: H(A-left, A-right)"] --> AL["A-left: H(a1, a2)"]
  AR --> AR2["A-right: H(a3, a4)"]
  BR["B root: H(B-left, B-right)"] --> BL["B-left: H(b1, b2)"]
  BR --> BR2["B-right: H(b3, b4)"]
  AL <-->|"same hash: skip"| BL
  AR2 <-->|"different: descend"| BR2
  AR2 --> A3["A range 3: H(a3)"]
  AR2 --> A4["A range 4: H(a4)"]
  BR2 --> B3["B range 3: H(b3)"]
  BR2 --> B4["B range 4: H(b4)"]
  A3 <-->|"different"| B3
  A4 <-->|"same hash: skip"| B4
  A3 --> RECORDS["Read records in range 3"]
  B3 --> RECORDS
  RECORDS --> REPAIR["Compare version/context, then repair"]
```

A coordinator labels each write with a **dot** `(i, n)`, where `i` is a sequence number that increases locally at node `n`. Every node keeps a logical clock representing the dots it has seen, including writes it coordinated itself and writes received through replication. Its own sequence has no gaps; writes from another node can have gaps when some updates have not arrived. For example, P2 has seen `P1:1..3`, then `P1:5`, `P1:6`, and `P1:8`: a compact representation stores the continuous prefix `3` and a bitmap for later sequence numbers already seen. P1 compares the clocks to find the exact missing writes, `P1:4` and `P1:7`.

The logical clock says **which writes have been seen**; a dotted causal container (DCC) maps each dot to causal information for its key. This lets a node reconstruct the record to exchange and determine whether one write follows another or belongs to a concurrent branch. Knowing only that a sequence is missing is not enough to resolve conflicting values. Only after every node in the system has seen a continuous prefix can metadata and log entries before that prefix be safely compacted. A long-offline node can hold back log truncation for the group; compacting too soon removes the data needed for catch-up.

Bitmap version vectors differ from version vectors that carry causal context for **one key**. They summarize which operation dots in the replication log each node has seen: a continuous prefix plus a bitmap for sequence numbers seen beyond that prefix. A dotted causal container (DCC) connects each dot to causal information and key data, so peers can find both the missing sequence and the record to transfer, along with relationships among versions.

This makes it possible to replay only missing log entries after a short outage. If a node stays disconnected for a long time, however, the group must retain enough log/metadata for it to catch up; truncating too early removes the data needed for replay. The system needs a retention limit, replica-lag monitoring, and a bootstrap/rebuild path for nodes beyond retention.

### Membership, schema, and matching data ranges

A quorum is meaningful only when replicas calculate `N`, `R`, and `W` against the same authoritative configuration. When nodes are added/removed or partitions move, the system must manage the old/new transition with a reconfiguration protocol; two sides cannot use different membership sets and still rely on the old intersection calculation.

Gossip can spread node state, membership, or schema versions, but an eventually converged gossip view does not prove that a new configuration has been committed or that a new node has enough data to serve requests. Distinguish “has heard about the new node/schema” from “is authorized to participate in the quorum.” Merkle comparison also needs matching key/token ranges and compatible schema/encoding; a hash is meaningful only when both sides hash the same representation.

### Tombstones, retention, and resurrected data

A delete in a replicated database often needs a deletion marker (a tombstone) so an old replica does not bring a deleted value back. Suppose A and B have received tombstone `v20`, while C is offline and still has value `v19`. If the tombstone is removed before C is repaired, C may return with old data; reconciliation no longer has a marker showing that the record was deleted.

| Time | Replica A | Replica B | Replica C |
| --- | --- | --- | --- |
| Before delete | `v19` | `v19` | `v19` |
| A and B receive delete | tombstone `v20` | tombstone `v20` | offline, still has `v19` |
| C returns before tombstone expires | repair sends `v20` to C | `v20` | `v20`; deletion is retained |
| Tombstone expires before C catches up | no deletion marker | no deletion marker | `v19` remains |
| C rejoins and is repaired | may receive `v19` as if it were not deleted | same risk | old value may reappear |

Tombstone, hint, and log retention must exceed the outage the system intends to recover from automatically; repair must run often enough. A node beyond retention may need to be bootstrapped again from a clean source instead of rejoining with old data. As a concrete example, Cassandra 5.0 docs describe hints as best-effort, while repair compares token ranges with Merkle trees and streams differences. Repair does not run automatically; an operator schedules it because it uses I/O/network. Incremental repair focuses on data written since the previous incremental repair, so Cassandra still recommends occasional full repairs to check older data and catch some kinds of corruption/data loss that incremental repair does not cover. `gc_grace_seconds` sets the tombstone-retention window per table (the Cassandra 5.0 default is ten days); a tombstone is purged only when a suitable compaction runs after expiry. The repair schedule must prevent that window from passing while a replica remains unsynchronized. These numbers and policies depend on engine and version.

### Gossip, overlays, and hybrid dissemination

Nodes keep “hot” updates, periodically select `f` random peers (**fanout**), and send information; a peer that learns something new forwards it. **Latency** measures time to the convergence criterion; **redundancy** measures repeated sends. Higher fanout usually reduces rounds while increasing traffic. The time when every node has received information and the time gossip stops are different because in-flight messages can cause more repeats.

Gossip does not wait for a cluster-wide ACK proving every node received a message. Each node needs a rule for estimating when to stop forwarding: it can choose a stop probability on each round, or count duplicate copies and stop after a threshold. The threshold must be chosen for the cluster size and fanout; do not reuse one setting unchanged across clusters of different sizes. Higher fanout spreads a message faster but creates more duplicates. Stopping after duplicate sightings can reduce latency and redundancy because nodes stop after the message appears widely propagated; this is still a probabilistic signal, not proof that every node received it. A low threshold reduces traffic but raises the chance of omissions; a high threshold is more reliable but keeps updates hot longer and consumes more bandwidth.

Some epidemic gossip protocols can spread information in about `O(log N)` rounds as cluster size grows. This is a round-count result under a particular model and configuration, not a hard deadline for every node. Fanout and peer selection determine both latency and duplicate messages; a protocol with fewer rounds can still send more messages or bytes than a structured broadcast.

Think of a node that has not received an update as **susceptible**, one actively spreading it as **infective**, and one that has stopped spreading it as **removed**. The protocol does not need a global list to prove that every node received each update; instead, it uses “loss of interest” after an update has spread long enough or has been seen often enough. Stopping early saves bandwidth but increases the chance of missing a node; spreading longer increases reliability and duplicate traffic. Gossip offers probabilistic convergence and tends to make older event views converge; it does not guarantee exactly-once message delivery.

A spanning-tree broadcast uses fewer messages with stable topology, but one failed node/link can cut off a branch. Random gossip has redundant paths and tolerates failures better, but can form peer “islands.” A Plumtree-style hybrid eagerly sends full messages over a small tree and lazily sends message IDs over an overlay; a node that sees an unknown ID asks a peer for the content. If the tree breaks, lazy gossip reveals the gap and helps repair the overlay.

A peer-sampling service maintains a partial view instead of a full cluster list. HyParView keeps a small active view for dissemination and a larger passive view as replacements; nodes periodically shuffle membership. When an active peer fails, a node chooses another peer from the passive view. Too little overlap creates islands; too much overlap increases maintenance costs.

The replacement peer may reject a connection when its active view is already full. A joining node whose view is empty should be admitted so it can enter the overlay; this helps bootstrap and recovery, though another connection may need to be cycled out. Peer-sampling quality is therefore not only about how many peers are retained, but also how quickly the overlay returns to a connected state after churn.

| Situation | Suitable mechanism |
| --- | --- |
| Repair the key being read | Read repair |
| Compare mostly matching replicas without full values | Digest reads |
| Redeliver an update after a short outage | Hinted handoff |
| Find divergence even for rarely read keys | Merkle reconciliation |
| Identify the exact missing write sequence | Bitmap version vector |
| Spread metadata through changing topology | Gossip or a hybrid overlay |

These mechanisms can work together. They do not resolve concurrent values by themselves; the system still needs version ordering, a merge, or a way to retain conflicts for the application. Repair bandwidth also needs limits so synchronization does not raise load enough to delay replication further.

## Choose repair based on what is missing

Anti-entropy mechanisms differ in the scope they check, how much history they retain, and how completely they cover the dataset. These questions help select a mechanism more usefully than asking only which one is fastest.

| Priority | Common mechanism | Tradeoff |
| --- | --- | --- |
| Synchronize only data currently being read | Read repair | Cold keys can remain divergent until someone reads them. |
| Redeliver a few writes missed during a short outage | Hinted handoff or bitmap version vectors | Hints/logs must be retained long enough; after expiry or truncation, there is no event left to replay. |
| Find divergence across the keyspace, including rarely accessed data | Merkle tree | Hash ranges must be scanned or built, costing I/O, CPU, and metadata; trees need refreshing as data changes. |
| Spread metadata quickly through a large cluster | Gossip/hybrid overlay | Convergence is probabilistic; fanout and dissemination duration determine traffic, latency, and miss risk. |

These methods can form layers: primary replication sends writes to active nodes; hints or logs recover events missed during a short outage; Merkle reconciliation finds remaining divergence over a wider scope; gossip spreads metadata so nodes learn where repair is needed. Whichever approach is used, account for nodes offline longer than log retention and for deleted tombstones. Otherwise, repair may lack the missing history or bring deleted data back.

## Witnesses and sessions

In the **witness-replica** design from the consistency chapter, a copy replica stores the full record; a witness normally stores only metadata indicating that a write occurred. It cannot return the record to an application. If a quorum needs it while too few copy replicas are available, the witness must temporarily be upgraded to store the actual record; after copy replicas recover, repair brings them to the right version and the temporary copy can be removed.

For example, group `[1c, 2c, 3w]` has two copies and one witness. If `2c` is unavailable, a write may be stored at `1c` and temporarily at `3w`. When `2c` returns, repair copies the data back; only then can `3w` return to witness duty. This preserves the invariant only when reads/writes use majorities and every quorum contains at least one actual data copy—a metadata-only witness cannot replace the record.

A session token/version is another way to preserve the experience of the **same client**: after writing or reading version `v`, a later read can require a replica at least at `v` or wait for catch-up. This is a session guarantee; it does not make every read in the system linearizable. If the application accepts stale reads, make that choice explicit in its behavior.

*Database Internals*, Ch.11 PDF pp.370–378 and Ch.12 PDF pp.381–401, explains eventual/tunable consistency, quorums, witnesses, CRDTs, read repair, digests, hinted handoff, Merkle trees, bitmap version vectors, and dissemination. *Designing Data-Intensive Applications*, 2nd ed., Ch.6 PDF pp.253–258, 261–266, goes deeper into leaderless reads/writes, quorum edge cases, and version vectors; Ch.8 PDF pp.326–327 explains why local locks/CAS do not solve writes on multiple replicas and why only commuting operations can be merged in different orders without losing updates.

To see how a product applies these ideas, read the official [Cassandra Dynamo consistency-level docs](https://cassandra.apache.org/doc/stable/cassandra/architecture/dynamo.html), [hints](https://cassandra.apache.org/doc/stable/cassandra/managing/operating/hints.html), [repair](https://cassandra.apache.org/doc/stable/cassandra/managing/operating/repair.html), and [tombstones](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html). These describe Cassandra 5.x behavior, not a rule for every database.

## Check your understanding

**Does R+W>N prove linearizability?** No; replication and conflict/order assumptions are also required.

**What do incomparable vector clocks mean?** The updates are concurrent; the application needs a merge or conflict rule.

**What can happen if a tombstone is removed too early?** An old replica may bring deleted data back.

**What is a bitmap version vector for?** It summarizes which operations each node has seen so peers can find log entries to exchange; it does not decide which value wins.

**Can a metadata-only witness serve a read instead of a copy replica?** No. When quorum data is needed, it must hold the actual record or another copy replica must be present.
