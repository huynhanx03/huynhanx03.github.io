---
title: "Consistency Models: What Does the System Promise for Reads and Writes?"
category: "Database"
description: "Use read/write histories to distinguish linearizability, sequential, causal, session, and eventual consistency."
updated: 2026-11-23
translationKey: "database/distributed-consistency-models"
---

When a value is stored on several nodes, the hard question is not only “how many copies exist?” We also need to know how long another client may read an old value after a successful write; which orders are allowed for overlapping writes; and whether a client can see old data again after seeing newer data. A **consistency model** is a contract that describes which read/write histories the system permits.

We will use a register `x`, initially `0`, to follow the examples. An operation has an invocation and a response time. Two operations do not overlap if the first has completed before the next starts; otherwise they overlap and the system may have several valid ways to order them.

## From safe registers to read/write ordering

When a read overlaps a write, register models place different limits on its result:

- **Safe register:** a read overlapping a write may return any valid register value. This guarantee is weak, but clearly describes what can happen without an ordering rule.
- **Regular register:** a read overlapping a write may return the value before or during the write; a non-overlapping read must see the latest completed write.
- **Atomic register:** every operation appears to fit in one sequential order, consistent with the real-time order of non-overlapping operations. This is close to linearizability for a register.

Let `x` be an integer initialized to `0` while a client is writing `1`. If a read overlaps that write, a **safe register** may return any value in `x`'s domain, such as `7`; if `x` is a bit, repeated reads may even flicker between `0` and `1`. A **regular register** may return only `0` or `1`: the latest old value or the value of the in-progress write. With an **atomic register**, there is one logical boundary: reads ordered before it see `0`, reads ordered after it see `1`, and every client observes results in an order consistent with real time. When no write overlaps, all three models return the latest completed write.

These names describe observable behavior, not the internal algorithm. A distributed system may need messages, logs, or quorums to make replicas produce the desired behavior.

**Strict consistency** is a stronger ideal: every write takes effect instantly everywhere according to a global clock, so every read that starts afterward must see it. Finite network speed and distant nodes make this model impossible to implement literally. Linearizability is more practical: each operation has a linearization point between invocation and response, so a write needs to become consistent at one valid point while it is in progress.

## Linearizability: preserve real-time order

Linearizability requires each operation to appear to take effect at a point between invocation and response. That point is the **linearization point**. If a write completes before a read starts, the read must reflect that write or a later write in the legal order; it cannot return a state older than the completed write.

Assume `x = 0` initially. The timeline below is the same in both cases; only the read result changes:

| Time | Event |
| --- | --- |
| `t1` | A invokes `write(x, 1)`; it is still in progress |
| `t2` | B invokes `write(x, 2)` |
| `t3` | B receives success |
| `t4` | C invokes `read(x)` |
| `t5` | C receives the read result |
| `t6` | A receives success |

**A valid history:** C reads `1`. B must precede C because B completed before C began. But A overlaps both B and C, so it can be placed after B and before C: `B → A → C`. C then reads `1`, making the history linearizable. The fact that B responded before A does not force B to be the last write.

**A forbidden history:** if the same timeline has C read `0`, no legal order can explain the result. B must precede C because those operations do not overlap. If A is before B, the latest value is `2`; if A is between B and C, the latest is `1`; if A is after C, the value at C is still `2`. None permits the initial value `0`.

So do not infer the sequential order from response order alone. Draw invocation and response intervals: non-overlapping operations are constrained by real time, while overlapping operations may fit more than one order. This is where histories and candidate orders help us check linearizability.

Linearizability lets an application reason about an object as if one copy were updated sequentially. In a fault-tolerant replicated system, preserving that guarantee usually requires coordination between nodes; the cost is added latency, especially across a network, and some operations may stop when a quorum cannot be reached. A guarantee for each object separately does not create one atomic transaction across multiple objects.

Recency matters for decisions such as claiming a unique username, allocating the last seat, or acquiring a lock: if two clients read the stale state “available” from different replicas, both may think they won. The database needs one shared decision point for that contested operation. Not every invariant requires linearizability; some constraints, such as attribute or foreign-key checks, can be enforced with other transaction mechanisms. Identify which invariant depends on every client seeing the same latest update.

An atomic write replaces a value without checking an earlier condition; **compare-and-swap (CAS)** replaces it only if it still equals the value the caller observed. CAS can publish a result computed in advance, but if the value changes `A → B → A`, a value-only comparison misses the intermediate state (**the ABA problem**). When that history matters, attach a version/tag instead of comparing only the payload.

RIFL makes the conditions for a correct RPC retry explicit: a lease grants the client ID; each request has an increasing sequence number; a completion object is stored durably with the record; and creating that completion object must be atomic with the record mutation. On retry, the server returns the completion result instead of applying the mutation again. The object remains until the client promises not to retry or the server determines that the client has crashed; once the lease expires, requests from that old client are not committed and its lease metadata can be garbage-collected. If the completion object and mutation are not atomic, a crash between them can still leave “effect applied, dedup record missing.” RIFL is a design for linearizable RPC, not a transport guarantee.

## Serializability and linearizability answer different questions

**Serializability** asks whether the results of concurrent transactions are equivalent to some serial execution. It allows multi-step transactions and can protect invariants across rows or objects. But the chosen serial order does not have to match real time.

**Linearizability** asks about real-time order: if operation A has returned before operation B starts, B cannot behave as though A never happened. Linearizability by itself also does not group several operations into one atomic transaction. **Strict serializability** combines both: transactions are equivalent to a serial schedule, and that schedule respects which transaction completed before another began.

Imagine a serializable but not strictly serializable history: initially `x = 0`; `T1` writes `x = 1`, commits, and returns; only then does `T2` start, but it reads `0`. The result can be explained by the serial order `T2 → T1`, so serializability alone can admit a legal order; however, it contradicts real time because `T1` had completed before `T2` started. If an application needs “once success is returned, a later operation must see it,” it needs recency such as linearizability or strict serializability, not just serializability.

## Sequential consistency: one shared order that may be stale

Sequential consistency requires all operations to fit one shared global order while preserving each client’s own program order. Unlike linearizability, that shared order does not have to respect real-time order between different clients.

For example, A invokes `write(x, 1)` and receives success; only afterward does B invoke `write(x, 2)`. Sequential consistency may still put B’s write before A’s in the global order, even though linearizability cannot. Each client’s own order must still be preserved, and every client’s observations must fit the same history. Therefore, sequential consistency does not mean every read is always the latest.

There is a subtler difference: linearizability composes from individually linearizable objects, but individually sequentially consistent components do not always compose into one sequentially consistent system. Checking each data area in isolation is therefore not enough to conclude that the whole system shares one global order.

## A model is not a protocol or a durability promise

A consistency model is a **specification**: it defines which histories clients are allowed to observe. It does not say whether a database uses a leader, quorum, log, or consensus algorithm; those are **protocol** choices used to implement the specification under a stated failure model. Two databases may claim the same model yet use different protocols and have different operational limits. Conversely, the name of a protocol such as “leader” or “quorum” does not prove a particular consistency model.

Several replication designs show the distinction. **Single-leader** replication can provide linearizable reads and writes when its protocol preserves the current leader and ensures a read follows acknowledged writes; routing a request to a node merely labeled “leader” is not enough if failover or lease state is stale. An asynchronous follower may still return stale data, and careless failover may lose an acknowledged write. **Multi-leader** systems are generally not linearizable because several nodes accept concurrent writes and reconcile conflicts later. **Leaderless quorums** do not become linearizable just because `R + W > N`: version selection, repair, clocks, and concurrent writes still matter; compare-and-swap usually requires consensus. Even a consensus-based protocol must make sure its read path sees the latest state; a direct read from an old follower can still be stale.

**Durability** asks a different question: after the database reports success, which failures must the write survive? You need to know whether the acknowledgment covers memory or disk, one node or multiple failure domains, and what happens during failover. These are conceptually separate properties, but they intersect in observed histories: if a write returns success and, after failover, a read returns a state older than that write, the system has lost data covered by its durability contract and has violated linearizability if that failure is within the model’s scope. Read the model, protocol, acknowledgment, and failure assumptions instead of inferring durability from the words `COMMIT`, `quorum`, or `linearizable`.

Also separate **timeliness** from **integrity**. A replica returning old data is a timeliness problem; under eventual consistency, replicas may converge after updates propagate. A missing index entry or a transaction that loses money is an integrity failure: waiting does not repair it, so the cause must be found and the data checked or restored. Eventual consistency permits some stale reads; it does not permit lost updates or incorrect state. The word “consistency” can therefore refer either to freshness or to business invariants, so say which one a guarantee protects.

## Causal consistency: preserve cause and effect

Not every operation needs a global order. If B is created after someone reads A and responds to it, then B causally depends on A. Causal consistency requires every replica to show A before B. Independent writes have no happens-before relation and may arrive at replicas in different orders.

Consider a forum: Linh posts a question `Q`; Minh reads `Q` and posts a reply `A`. A replica must not show `A` without `Q`, or readers will see an answer with no question. By contrast, two independent posts can appear in different orders at different locations.

Vector clocks or causal metadata attached to operations help replicas know which dependencies must come first. If an update arrives before its dependency, a replica can hold it until the context is complete. A vector clock tells us whether two branches are ordered or concurrent; it does not choose how to resolve concurrent branches. The system needs a business-specific merge or must keep multiple versions for the client.

## Session guarantees: stability from one client’s view

Client-centric models ask whether a client can see state move backward during a sequence of operations. Four common guarantees are:

- **Read-your-writes:** after a client writes `x = 1`, its next read does not return `0`.
- **Monotonic reads:** after a client sees version 5, its next read does not return version 3.
- **Monotonic writes:** writes from one client are applied in the order the client sent them, so an older update does not arrive later and overwrite a newer one.
- **Writes-follow-reads:** a client’s write remains ordered after writes it observed in earlier reads.

One implementation carries a session token or version context with each request and reads only from a replica that has reached that version. If none is ready, the system can wait, route elsewhere, or return an error. Session guarantees do not create an order between different clients. They help with user experiences such as “I can see my update after saving,” but do not replace linearizability for a global invariant such as allocating the last seat exactly once.

A related guarantee is **PRAM/FIFO consistency**: every replica sees writes from one process in the order that process issued them, but writes from different processes need not share one global order. Combined with read-your-writes and monotonic reads, PRAM can give each client a stable view of its own updates without establishing a history like linearizability. “Everyone sees my writes in order” is weaker than “everyone agrees on the order of all writes.”

## Eventual consistency: convergence with no fixed deadline

Eventual consistency says that if a key stops receiving updates and replicas continue exchanging data, they eventually converge according to their conflict-resolution rules. “Eventually” provides no time bound. A client may read stale data for a period that depends on load, network conditions, repair, and system policy.

Convergence only says that replicas reach the same state under the system's rules; it does not prove that state matches business intent. If a wrong write is replicated everywhere, the replicas can agree on the same wrong data. To distinguish a lagging copy from incorrect data, compare at the same log position and check invariants or reconcile against an authoritative source. The [How do we know our data and guarantees are still correct? note](/en/notes/database/database-correctness-testing-and-audits/) explains those checks.

If two replicas write concurrently, the system must define the “final value.” Last-write-wins often compares timestamps, but clock skew can discard a valid update. A vector clock detects concurrent versions but leaves the merge to the application. A CRDT defines a data structure with a merge operation designed to let replicas reach the same state after receiving the same updates.

Strong eventual consistency adds deterministic convergence: once all valid updates have propagated, replicas merge to the same valid state. It does not mean every read before convergence is strongly consistent.

### A G-Counter example

Three nodes keep a vector `[c1, c2, c3]`. Each node increments only its own component. Initially all three have `[0,0,0]`. If node 1 increments once and node 3 increments once, they may hold `[1,0,0]` and `[0,0,1]`. When they exchange state, each replica takes the maximum of every component:

`merge([1,0,0], [0,0,1]) = [1,0,1]`

The counter value is the sum of the components, or 2. A max merge is independent of delivery order, and merging the same state twice changes nothing; because each node only updates its own component, independent increments do not overwrite one another. A PN-Counter uses two vectors: one accumulates increments and the other decrements; the value is the increment total minus the decrement total. Vector metadata grows with participant count, so a large system may need hierarchical dissemination or metadata compaction.

For a register, **last-write-wins (LWW)** chooses the value with the larger timestamp. This is easy to merge but can discard a value because of clock error or concurrent updates. A **multi-value register** keeps concurrent branches for the application to select or merge, at the cost of version context and conflict handling. A CRDT merge rule solves convergence for a particular datatype; it does not automatically preserve a business invariant such as “never sell more tickets than remain.”

## CAP, latency, and how much data to return

CAP considers a network partition: nodes cannot communicate. If the system keeps answering every request on both sides, it may have to return stale data or accept concurrent updates. If only the quorum side is served to preserve linearizability, the other side may reject or wait. This is a choice during a partition, not a “pick any two of three” switch at design time.

Newman’s Figure 11-8 places an inventory service in two data centers: each has a local instance and database, with two-way replication between databases. During a network partition, a write in DC1 has not yet reached DC2. If both sides continue to read and write, each can serve local requests but users may see different states; if an operation requires the newest value, the side without enough information must wait or reject it. When connectivity returns, the data still needs synchronization and conflict handling; two-way replication does not create an atomic transaction across both data centers.


In CAP, **consistency** means linearizable read/write behavior; it does not mean ACID consistency, which concerns data invariants. **Availability** is also a formal condition: a request received by a non-failing node must receive a response. That definition sets no finite latency bound like a practical SLO and is not simply another way to say “high uptime.” CAP focuses on network partitions; it does not by itself answer every product question about crashes/restarts, latency, or durability.

Even when the network is healthy, strong consistency in a replicated system often requires coordination and can increase latency. **PACELC** describes the wider trade-off: during a partition (`P`), choose availability or consistency; else (`E`), you may still trade latency (`L`) for consistency (`C`). It is a way to reason about trade-offs, not a claim that every database belongs to only one of two labels, CP or AP.

Harvest and yield describe response quality by degree. **Yield** is the fraction of requests served; **harvest** is how complete the result is. A search could return 99 of 100 results when one shard is unreachable, keeping yield high while harvest falls. Partial results only fit when the application makes clear what may be missing; it must not silently present an incomplete result as complete.

“It is not all or nothing” also applies at the operation boundary. A catalog read may return an older copy within a published freshness budget, while a stock reservation must coordinate or reject when it cannot confirm current inventory. One product can define different contracts for those operations; labeling the whole service AP or CP hides what a caller is actually promised.

Newman turns that choice into a product question: a five-minute-old inventory listing might still be useful, while a five-minute-old bank balance could let a customer spend more than they have. A loyalty-points service might display a slightly stale balance but still must prevent a redemption that exceeds the confirmed amount. CAP shows that a trade-off exists; the business consequence determines the contract for each operation.

The book also explains why a consistent read across nodes can be expensive: a transactional read must coordinate so nodes do not change the record partway through, often using a lock or equivalent coordination. The read waits on the network; if a partition occurs while one node holds a lock, safe recovery and release are difficult, and other work may be blocked. This is a cost of a stronger protocol, not a reason to build a distributed lock yourself; use a database or coordination service whose guarantees you understand.



Database consistency also cannot guarantee that stored state matches the physical world. If an item is damaged but that event has not been recorded, the database can be perfectly consistent about a number that is now wrong. The system needs a stock count, an adjustment record, and reconciliation to bring physical truth back into the model; replication and consensus cannot observe the warehouse by themselves.

## Tunable consistency and quorum

With N replicas, a protocol may require W replicas to acknowledge a write and R replicas to answer a read. If `R + W > N`, the two response sets overlap in at least one replica in the simple model. For example, `N=3, W=2, R=2`: a write needs two acknowledgments and a read asks two nodes. Depending on topology and protocol, this quorum can tolerate one unavailable node.

Intersection alone does not prove linearizability. We also need to know where an acknowledging replica stored the write, how versions are compared, what happens to concurrent writes, which speculative response a read may use, and whether failover loses the intersecting node. Sloppy quorums and multiple data centers change the assumptions too. A quorum is one part of a protocol, not a replacement for a safety argument.

### A timed-out write can make reads move backward

Suppose three replicas `A, B, C` use `N=3`, read quorum `R=2`, and write quorum `W=2`. A new write reaches `A`, but `B` does not respond, so the write times out before reaching `W`; the client receives no successful acknowledgment. A read quorum `{A,B}` may see the new value, while `{B,C}` sees only the old value. Because the write did not complete, the formal intersection `R + W > N` does not guarantee that every read sees it. Two consecutive reads can return the new value and then the old value if they contact different quorums.

To preserve **monotonic reads** after this case, a protocol may wait for or repair the necessary replicas before returning a result, but blocking read repair reduces availability when enough replicas cannot be contacted. Keep the guarantees separate: quorum intersection applies to writes acknowledged under the protocol; it does not determine the outcome of an incomplete write.

With `N = 2f + 1`, a majority quorum needs `f + 1` responses and can make progress while up to `f` replicas are unavailable, assuming the remaining replicas can communicate and the protocol accepts that quorum. If a write was not confirmed widely enough and the replica elected leader is then lost, a later read may miss a write the client observed elsewhere. Some protocols block reads while repair is needed; others may return a version that is not monotonic. State both what an acknowledgment guarantees about durability and how reads behave during recovery.

A **witness replica** stores metadata that a write occurred instead of the full record. When a quorum includes a witness but at least one data copy remains, the system can recover the record from another replica and bring the copy replica up to date. Witnesses save storage compared with copying every byte, but cannot serve queries that need content they do not hold. Quorum rules must ensure that a read can find the record on a copy or use witness metadata to know where recovery is possible.

In one witness design, if the data-bearing replicas are temporarily unavailable, a witness can be promoted to accept a temporary data copy so the system can still form a quorum. When a data replica returns, the system repairs it and demotes the witness back to metadata-only service. This saves permanent storage, but is safe only when the protocol defines promotion, acknowledged data, and synchronization before demotion.

CRDTs include more than counters and registers. A **G-Set** only adds elements; merging takes the union, so an observed element is never lost. To support removal, a structure must track add/remove metadata, such as an observed-remove set: a remove deletes only adds it has observed, so a concurrent add can remain. A **CmRDT** propagates operations that commute and are applied in causal order; operations must be independently applicable without side effects outside the structure. JSON CRDTs extend these ideas to nested objects, lists, and fields, at the cost of more metadata and conflict rules. CRDTs help replicas converge; they do not preserve every business invariant automatically.

## Choose a model based on what users need to observe

| Product question | Model or technique to consider |
| --- | --- |
| After a successful operation, must another client see it in real-time order? | Linearizability, with matching coordination and quorum |
| Must every client see the same order, but may be stale relative to real time? | Sequential consistency |
| Must a reply appear after the post it depends on? | Causal consistency and context propagation |
| Must one user read back a just-written update? | Read-your-writes/session token |
| Can approximate data or later convergence be acceptable? | Eventual consistency with an explicit conflict/merge policy |

Before choosing, write a small history: which client writes what, which request returns first, where each client reads, and which results are acceptable. That history often reveals whether the real requirement is a session guarantee, causal order, or global linearizability.

## State consistency also includes schema and membership

Data replicas can be eventually consistent while the system still fails because nodes interpret that data using different metadata. Chapter 8 of *Database Internals* gives two Cassandra examples: schema changes reach servers at different times, so one server encodes while another decodes using a different schema; or nodes have different ring views and route a key to the wrong owner or conclude that a record is absent. These examples belong to the book’s version and context. The general lesson is that **data and the metadata used to interpret or route that data have separate consistency contracts**.

A cluster must ask more than “have the replicas converged?” It must also ask: which schema version is each node using; which membership or ownership epoch is active; can a query pass through a node that has not applied the new configuration; and can an older node still read a new encoding during rollout? Versioned metadata, checking schema agreement before sensitive operations, and moving membership through epochs make compatibility boundaries explicit. They do not replace the database’s protocol for propagating and acknowledging configuration.

## Check your understanding

**A write returns successfully before a read starts, but the read returns an old value. Is this linearizable?** No. Real-time order requires the read to see that write or a newer one.

**Can two independent writes reach replicas in different orders without violating causal consistency?** Yes, if they have no causal relation. Operations that depend on one another must keep the same order.

**Does `R + W > N` guarantee that every quorum-based system is linearizable?** No. It only shows overlap in a simple model; the protocol, versioning, concurrent writes, and failover determine the actual guarantee.

*Database Internals*, chapters 8 and 11; *Designing Data-Intensive Applications*, second edition, chapter 10; Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.252–256: Figure 11-8’s two-datacenter inventory example, stale reads during a partition, CAP’s partition-scoped trade-off, operation-level choices, coordination/lock cost of consistent reads, the five-minute catalog-versus-bank-balance question, and the gap between database state and physical inventory. CAP’s formal definition was checked against Gilbert and Lynch, [“Brewer’s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services”](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf). This note moves from register semantics and consistency models to serializability, CAP, quorums, witnesses, and CRDTs.
