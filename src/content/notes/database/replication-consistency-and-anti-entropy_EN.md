---
title: "Divergent Replicas: How Do We Detect and Repair Them?"
category: "Database"
description: "Follow missing, stale, conflicting, and deleted versions through quorum, read repair, anti-entropy, and the limits of convergence."
updated: 2026-11-05
translationKey: "database/replication-consistency-and-anti-entropy"
---

A product has three replicas: A, B, and C. B loses its connection just as A receives new updates. When B returns, its data is still readable, but it may no longer describe the system's current state. The database has to answer two separate questions: **which copy differs, and what rule should reconcile the copies?**

We will follow two kinds of divergence: two edits based on the same old version, and a replica that misses both an update and a deletion. They help distinguish three states that are often grouped together as “divergent data.”

## Missing, stale, and conflicting are different states

Suppose a record starts at version **v1**.

- **Missing:** a replica has no record or is missing a required version.
- **Stale:** a replica has a version known to precede a newer version.
- **Conflicting:** there are versions whose causal history does not tell us which one replaces the other.

A stale record may be repaired by replaying updates after it. A conflict needs a rule to choose or merge values. Looking only at payloads does not tell us whether one value is old, new, or independently created.

This can happen even when each individual write is valid. Replicas A and B cannot communicate for a while, so each sees only part of the history.

## A version vector detects causal relationships

A **version vector** records counters by replica. Each time A creates a version, A's counter increases; B does the same with its own counter. These numbers are not timestamps. They answer the question: which updates did this version know about?

Figure 6-14 shows two clients writing the same key while three nodes receive messages in different orders: one node receives only A, the second receives A and then B, and the third receives B and then A. Blindly overwriting by arrival order can leave replicas inconsistent. A conflict may be detected while the write arrives, or only later when read repair, hinted handoff, or anti-entropy compares replicas. A write reaching one node therefore does not mean the whole cluster has seen or merged it.

Suppose both replicas start from **status=draft** with vector **{A:1, B:0}**. Then:

1. A changes the status to **approved**. A's version is **{A:2, B:0}**.
2. B has not received that change. Based on **draft**, B changes the status to **review**. B's version is **{A:1, B:1}**.
3. When the versions meet, compare each component: A's version has a larger A counter but a smaller B counter. Neither vector is greater than or equal to the other in every component.

The two versions therefore **cannot be ordered by the causal relationship they record**. They are concurrent: each side wrote a change the other side had not seen.

| Version | Vector | What it tells us |
| --- | --- | --- |
| Initial state | {A:1, B:0} | A and B both started here |
| A writes approved | {A:2, B:0} | A created one more version |
| B writes review from stale data | {A:1, B:1} | B has not seen A's new write |

If B receives **{A:2, B:0}** before editing, the vector for B's new write becomes **{A:2, B:1}**. It includes A's full history and is causally later than A's version. B has then edited the newest version it knows.

In the simple model, vector **x** precedes **y** when every component of **x** is no greater than the corresponding component of **y**, and at least one component is smaller. Equal vectors represent the same version context. If each vector is larger in a different component, we cannot say that one is “newer.”

A version vector **detects** version relationships; it does not decide which value is correct. A system may choose last-write-wins, keep both branches for the application to handle, or merge according to the data type's rules. Last-write-wins converges easily, but clock skew can discard an update. Automatic merging is correct only when its rule preserves the data's meaning. CRDTs define rules for some data types; they do not automatically protect every business constraint. See [consistency models](../distributed-consistency-models/) and the [deep dive into replicas, quorums, conflicts, and anti-entropy](../distributed-replication-quorums-and-anti-entropy/).

The name **last-write-wins** can suggest that the system knows which write truly happened later. But two concurrent writes have no causal “last”; the greater timestamp is only a tie-break rule. If timestamps come from wall clocks, a fast clock on one node can make another node's write lose even if that write happened later in reality. Replicas may converge on one value while losing a change that was acknowledged.

If the system should not immediately discard one branch, the database can retain concurrent values as **siblings** and return multiple values on a read. The client or data-specific rule can merge them and write back with causal context indicating which branches it saw. If two places resolve the conflict without seeing each other's resolution, those resolutions can create another conflict. The deep dive on [quorums, conflicts, and anti-entropy](../distributed-replication-quorums-and-anti-entropy/) explains causal context and datatype merges.

### Keep several versions or choose one?

Imagine two people editing a wiki title from **A** to two different values: the first writes **B**, and the second writes **C** while still reading **A**. Both leaders may have reported success. When replication brings the writes together, the database detects two **concurrent** writes—neither side knew about the other when it wrote—not necessarily two people typing at the exact same time.

**Last-write-wins (LWW)** selects a branch by timestamp and silently discards the other. If timestamps tie, a system may use a stable secondary rule, such as comparing the values; the result is then repeatable, but that does not make it the business-correct choice. A logical clock can help order causal events without relying entirely on wall-clock accuracy; if two writes are still concurrent, the system still needs a tie-break or merge rule. None of these choices restores the discarded write's content. See the note on [physical clocks, logical clocks, and database IDs](../physical-logical-clocks-and-database-ids/).

**Keeping siblings for manual resolution** avoids discarding data immediately: the database returns both **B** and **C**, and an application or user chooses/merges them and writes back with causal context. This makes the read API more complex because one record can have multiple values, and it pushes a decision into the application. Asking users to resolve every conflict can also be tiring and confusing. A generic “take everything” merge can be wrong: if one replica removes **Book** and another removes **DVD** from the old cart `{Book, DVD}`, a simple union can make both items reappear. The system must represent deletions and which additions each deletion observed. The [deep dive on quorums, conflicts, and anti-entropy](../distributed-replication-quorums-and-anti-entropy/) explains how datatype-specific metadata supports merging.

**Automatic datatype-specific merging** can give every replica the same result once it has received the same set of writes, even when messages arrived in different orders. This convergence property is often called **strong eventual consistency**; it does not enforce a business limit or rule by itself. For example, if a list may contain at most five items and two replicas add items past that limit, the system still has to reject or drop an item, or coordinate beforehand to allocate who may add. For an invariant such as a nonnegative balance, convergence does not replace a transaction or coordination.

### A conflict can span several records

Not every conflict is two people writing different values to the same column. Two people might both check that a meeting room is free, then insert two bookings for overlapping time ranges. The inserts affect different rows, so there may be no same-key conflict for LWW to detect, but the business invariant “one room can host only one meeting at a time” is still violated. The database needs a constraint or an authoritative transaction covering the room and time range; checking in the application and inserting afterward can still race.

## Follow a deletion that one replica missed

Now consider record **customer:42**. Initially, A, B, and C all have **plan=trial** at version **v1**. B loses its connection. While it is away, A changes the plan to **pro** and then deletes the customer; A and C have received the deletion. When B returns:

| Replica | State before repair |
| --- | --- |
| A | No record; metadata says the record was deleted |
| C | No record; matching deletion metadata |
| B | Still has plan=trial at v1 |

If the database only sees “A has no record, B has a record,” it cannot tell whether A deleted the record or never had it. The system needs to retain the deletion's history. A **tombstone** is a versioned deletion marker: it says “this record was deleted here,” rather than merely “no value was found.”

When B returns, replicas can compare metadata, notice that B is missing changes after **v1**, and send the required state to B. Depending on the protocol, this may begin when B reads the key, during background synchronization, or while comparing a key range. After repair, B no longer returns **plan=trial**.

| Repair step | A and C | B |
| --- | --- | --- |
| Before B returns | Have a tombstone after v1 | Still has the old v1 value |
| Compare a key or range | Detect different histories | Needs the newer state |
| After repair | Retain deletion metadata under policy | No longer returns the deleted record |

A tombstone must remain long enough that a stale replica cannot return and resurrect the record. But a replica may stay offline indefinitely, so a finite retention period cannot prove that every old node has updated. Before dropping a tombstone, the system needs evidence that the relevant replicas passed that point, or it must reject an old copy and bootstrap it again from a current snapshot. If the marker is removed while B still holds **v1**, a later sync may treat B's record as unseen data and restore a deleted customer.

This is why **repair and retention are connected**: if the system removes both the value and the deletion history too early, repair can no longer distinguish “deleted” from “not yet replicated.”

## Repair a key or a range

**Read repair** can detect divergence when an application reads a key from several replicas. The database compares versions, returns a result according to policy, and sends needed data or metadata to stale replicas. If repair finishes before the response, the current read may take longer, but the replicas involved in that read have moved closer together. If repair runs in the background after the response, users get a faster response, but a nearby read may still reach a replica that has not been repaired.

Read repair mainly helps keys that are being read. A rarely accessed key may remain divergent for a long time. Many systems therefore also run background **anti-entropy** to compare replicas even when applications do not read those keys.

To avoid sending all data, two replicas can compare digests (summaries or hashes) first. If the digests differ, they compare more deeply to find the divergence. A **Merkle tree** divides the keyspace into hashed ranges: when the root hashes differ, the replicas descend into differing branches until they locate the range that needs synchronization. A hash only helps find where copies differ; it does not say which value wins. Correct repair still needs version metadata and a conflict-resolution rule.

**Hinted handoff** handles a different situation: the intended replica cannot receive a write temporarily, so a healthy node keeps a hint and delivers the write later. A hint reduces the time a copy is missing, but it may not be a full replica that can serve every read. Hints can expire, or the node holding one can fail; an anti-entropy pass is still needed to find any remaining divergence.

| Mechanism | What starts it? | What can it miss? |
| --- | --- | --- |
| Read repair | A key/range the application is reading | Cold data that has not been read |
| Digest or Merkle reconciliation | A keyspace region selected for comparison | It does not resolve conflicting values |
| Hinted handoff | A write that could not reach its target replica | An expired hint or a failed hint holder |
| Rebootstrap from a snapshot | A replica too stale to catch up safely | It requires transferring and validating a large amount of data |

Details of digest reads, hinted handoff, sloppy quorums, Merkle trees, and repair metadata are in the [deep dive on quorums and anti-entropy](../distributed-replication-quorums-and-anti-entropy/).

## What assumptions does quorum overlap need?

Let **N** be the number of replicas for a key, **W** the number that must acknowledge a write, and **R** the number asked by a read. In a fixed-set model, if **R + W > N**, the read and write response sets must overlap.

With **N=3, W=2, R=2**, a write acknowledged by two replicas and a read that asks two replicas share at least one node. If all replicas in this example hold consistent data, responses count according to the protocol, and the read can recognize the newest version, that shared node is a path for the read to see the acknowledged write.

The formula only describes **node-set intersection**. To draw a guarantee from it, the protocol needs more assumptions: membership and the replica set do not change between the write and read; W/R count the exact acknowledgments the system defines; reads compare versions well enough to choose or retain the newest one; failover does not discard required history; and placement changes do not remove the overlap. If an acknowledgment only means “received in memory,” it does not prove the data survived power loss. If the system uses a sloppy quorum on nodes outside the key's intended replica set, the formula over the primary set no longer applies as written.

A write timeout must also be distinguished from a write acknowledged by W replicas. For example, with **N=3**, an update reaches A and then times out; A has **v2**, while B and C have **v1**. A read asking **{A,B}** may see **v2**; a later read asking **{B,C}** may see **v1** if the protocol permits the response and does not block for repair. **R+W>N** does not make a write that failed to reach W behave as if it had been acknowledged.

Even when quorum works as intended, overlap alone does not create **linearizability**. Concurrent writes can still conflict; the protocol needs ordering rules and an appropriate read decision. A shared member is only one part of the safety argument. The [consistency-model note](../distributed-consistency-models/) and the [deep dive on quorums and repair](../distributed-replication-quorums-and-anti-entropy/) examine these conditions further.

## Convergence does not enforce business rules

Suppose a store has one ticket left. While two regions cannot communicate, replicas A and B both read **available=1**. Each region accepts an order for the last ticket. Once connectivity returns, the replicas can exchange every update and converge to the same state. But the store has sold two tickets when it had only one.

**Convergence** means replicas eventually reach the same state under a merge rule. A **business invariant** says whether that state is allowed by the product's rules. They are not interchangeable: every replica can agree on a wrong outcome.

If the invariant “never sell more tickets than we have” must hold even while regions are partitioned, the system needs a coordination point or a bounded allocation scheme, such as a transaction/conditional update at a shared authority or preassigned quotas per region. If each region can freely accept every order, a later merge cannot take back a ticket already confirmed to a customer. The right choice depends on whether the product can reject transactions when regions cannot communicate.

## Redis shows that WAIT adds an acknowledgment, not certainty

Redis Open Source uses asynchronous replication by default. **WAIT** waits for replicas to receive prior write commands on the same connection and returns the number of replicas that acknowledged them; the client should compare that number with the requested level. The command improves the chance that a write survives a failure, but it does not make Redis strongly consistent: a write can still be lost during failover, depending on persistence configuration and which replica is promoted. Redis Cluster also states that acknowledged writes can be lost because it uses asynchronous replication. See [WAIT](https://redis.io/docs/latest/commands/wait/), [Redis Open Source replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/), and the [Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

Continue with [replication topologies and logs](../replication-topologies-and-log-formats/), [replication lag, session guarantees, and failover](../replication-lag-session-guarantees-and-failover/), and the [deep dive on quorums and anti-entropy](../distributed-replication-quorums-and-anti-entropy/).

## Check your understanding

**What does it tell us when two version vectors cannot be compared?** It tells us the two branches have no recorded before/after relationship. We still need a conflict policy, a business-specific merge, or both versions retained for the application.

**Can B still have plan=trial after A deleted the customer?** Yes, while B is offline. When it returns, the tombstone or deletion metadata must still be available to repair B. If the marker was removed too early, stale data may be restored.

**Why can two replicas converge and still oversell tickets?** Because a merge can leave both accepted orders in the state shared by all replicas. Convergence makes states match; it does not retroactively enforce an invariant that each region ignored.

Reading: *Designing Data-Intensive Applications*, 2nd edition, chapter 6, PDF pp.246–266; *Database Internals*, chapters 11–12, PDF pp.365–402; Redis Open Source documentation on WAIT, replication, and Redis Cluster.
