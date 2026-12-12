---
title: "Can Clocks and IDs Tell Us the Order of Data?"
category: "Database"
description: "Distinguish system time, causal order, logical clocks, and ID strategies to understand what each one really guarantees about ordering."
updated: 2026-10-27
translationKey: "database/physical-logical-clocks-and-database-ids"
---

Suppose an application writes data to two shards. A user makes an account private and then uploads a photo. The account shard's counter is at 14, so the permission change gets timestamp 15; the photo shard's counter is at 11, so the later photo upload gets timestamp 12. If an MVCC snapshot is ordered by these timestamps, a snapshot at 13 sees the new photo but not the permission change. It may still treat the account as public and expose the photo. The numbers look clear, but they do not prove which operation happened first.

To choose a clock or ID generator, first separate different questions: **are two values unique, can they be sorted approximately by time, do they preserve causal relationships, or do they provide a linearized order based on when requests complete?** No single number answers all of these.

## Wall clocks and monotonic clocks answer different questions

Computers commonly have at least two kinds of clocks. Both return numbers that change over time, but they are designed for different jobs:

| Clock | A suitable question | Important limitation |
| --- | --- | --- |
| **Time-of-day / wall clock** | “What date and time is it?”, “On what date was this record created?” | Can differ between nodes, jump forward or backward, and cannot be trusted for measuring durations |
| **Monotonic clock** | “How long did this request take?”, “Has the timeout expired?” | Its absolute value is meaningful only on one machine during one run; do not compare it directly across nodes |

A wall clock is synchronized approximately with a time source such as NTP. It is useful for recording `created_at` or displaying a date, but the hardware oscillator can run fast or slow. Network delay limits synchronization accuracy. If a node is too far out of sync, NTP can adjust its time and make the wall clock jump backward or forward. Daylight-saving transitions also complicate local time; UTC avoids most of that problem, but it does not eliminate drift, leap seconds, or differences between machines.

A monotonic clock is better for timeouts and measuring durations because it is designed not to move backward during one run. The operating system may speed it up or slow it down slightly to compensate for drift, but it is not a calendar. `10:00` on node A's monotonic clock is not the same reference point as `10:00` on node B's; the value may be measured from when each machine booted.

A timestamp with six fractional digits is not necessarily accurate to a microsecond. **Precision** describes how fine-grained the number is; **accuracy** describes how close the clock is to the true time. Quartz drift changes with temperature. If a node loses its NTP connection, its error keeps accumulating; congestion makes round-trip network delays less predictable; and a virtual machine can be paused and resumed in ways that disturb its clock. An NTP server can be misconfigured, and a leap second can make a minute 59 or 61 seconds long; some systems smear the adjustment instead of jumping by a full second. NTP can compare multiple sources and discard outliers, but it cannot remove all uncertainty. A database cluster needs to monitor clock offsets. If data correctness depends on accurate time and the uncertainty is unknown, clock errors can silently lose data instead of causing an obvious crash.

## Timestamps on two nodes do not tell us which write is newer

Consider two writes again. Node 1 receives `x = 1` and replicates it to node 3. Client B then reads the value and increments it to `x = 2`. Causally, the write `x = 2` depends on `x = 1`, so the first write must precede the second.

Now suppose node 1's clock is slightly ahead of node 3's:

| Write | Relationship between the writes | Local timestamp |
| --- | --- | --- |
| Node 1 writes `x = 1` | Original write | `42.004` |
| Node 3 receives `x = 1`, then client B writes `x = 2` | `x = 2` reads and increments `x = 1` | `42.003` |

If conflict resolution uses **last write wins (LWW)** and chooses the greatest timestamp, it keeps `x = 1` and discards `x = 2`. The increment happened later in the causal sense but received a smaller number. A clock skew of only 3 ms is enough to make the wrong choice; good NTP synchronization does not turn two clocks into one perfect shared clock.

Timestamps can also collide because of limited resolution. Adding a random tie-breaker makes the winner deterministic, but it only breaks the tie; it does not prove that the winning value is newer or depends on the other one. LWW also cannot tell whether two writes were sequential or concurrent.

## Synchronized clocks still do not give an exact order by themselves

NTP brings nodes close to the same time, but hardware drift, network delay, and time sources always leave some error. A timestamp should therefore be understood as a plausible interval around the reading, not an exact point. If the error is ±100 ms, microsecond digits make the number look more precise without making its ordering more trustworthy.

A clock service can return an uncertainty interval `[earliest, latest]`. If A's interval ends before B's begins, we know B happened after A; if the intervals overlap, the order is still unknown. Spanner uses TrueTime to get this interval and **commit-wait**: a transaction waits until the uncertainty interval for its commit timestamp has elapsed before reporting the commit as complete. This adds latency and requires a suitable clock source and monitoring; it does not come automatically from calling NTP in an application.

MVCC commonly needs monotonically increasing transaction IDs: a write with an ID greater than the snapshot is invisible to it. One node can use a local counter; across shards, a global ID must also preserve causality—if B reads or overwrites A's data, ID(B) must be greater than ID(A). Coordinating this for every fast transaction can become expensive. A wall-clock timestamp is adequate only when the protocol explicitly handles clock uncertainty and guarantees that the snapshot sees a consistent state.

## Happens-before describes what an operation has learned

In a distributed system, two operations are not called concurrent just because they occur in the same millisecond. We say A **happens before** B if B receives information from A, reads A's result, or is created based on A. If neither A→B nor B→A holds, the operations are concurrent—even when their clocks show different times.

For example, client A writes a row. Client B reads that row and updates it: `write A → read B → write B`. B's write depends on A's. If client C independently edits a replica without knowing about A or B, C's write may be concurrent with both. Network delays or an outage can make two operations happen seconds apart in real time and still leave them concurrent, because they did not exchange information.

This diagram shows **causal relationships**, not elapsed time. An arrow means the later operation learned about the earlier one; the disconnected branch has no known causal ordering with the others.

```mermaid
flowchart LR
    A["Node A: writes x = 1"] -->|"replication / message"| B["Node B: reads x = 1"]
    B --> C["Node B: writes x = 2"]
    D["Node C: independent write"]
```

Here, `A → B → C`, while `D` has no known causal relationship with those operations. Whether D's timestamp is smaller or larger does not make it the cause of A, B, or C. To detect conflicts correctly, a database needs to carry dependency information—such as a version vector or causal context—instead of guessing from wall-clock time.

## A Lamport clock creates a stable order that preserves causality

A **logical clock** does not measure seconds; it counts events. A Lamport clock gives each node a counter `L` and a unique node ID:

1. When a node creates an event, it increments `L` and attaches `(L, node_id)` to the event.
2. When a node receives a timestamp from another node, it raises its local counter to at least the received counter. Before the next local timestamp is emitted, the counter is incremented again.
3. Compare timestamps by counter first, then by node ID, to get one unique total order.

Suppose nodes A and C both start at counter 0. They create two independent events:

| Event | Lamport timestamp |
| --- | --- |
| A posts a question | `(1, A)` |
| C posts a comment without seeing the question | `(1, C)` |

Node B receives A's question, raises its counter to at least 1, and replies. When B creates the reply, it increments its counter to 2: `(2, B)`. One comparison order is `(1,A) < (1,C) < (2,B)`. The causal edge A→B is preserved: B's reply is greater than the question it received.

But `(1,A) < (1,C)` comes only from the node-ID tie-break. A and C are still concurrent; it does not mean A happened before C. A Lamport clock guarantees **if A happens before B, then A's timestamp is less than B's**. The converse is false: sorting two timestamps is not enough to infer their causal relationship. Node IDs must be unique, and counters must not be reused in a way that creates duplicate timestamps; handling restarts is an implementation detail.

Lamport clocks are useful for ordering and generating transaction IDs that respect dependencies already observed. They do not prove which data is newest, detect events a node has never seen, or replace linearizability.

## A hybrid logical clock stays closer to physical time

A Lamport timestamp does not tell us approximately what date or time an event occurred. We could store wall time separately, but then we would have to coordinate the two values. A **hybrid logical clock (HLC)** combines physical time with a logical counter:

- The physical component keeps the timestamp close to calendar time, which can help with approximate time-range queries.
- The logical component keeps the timestamp from moving backward when a node receives a greater timestamp, and distinguishes events that share the same physical time.
- When generating a timestamp, the HLC advances. When it receives a timestamp from another node, it moves its local value past the received value before timestamping a dependent event.

If node B's clock says `42.003` but it receives A's HLC event at `42.004`, B's next timestamp must be greater than A's. A node with a fast clock can also push the HLC values of nodes that receive its messages forward. If B's wall clock then jumps backward because of an NTP adjustment, the logical component keeps the HLC moving monotonically; the HLC may temporarily run ahead of wall time. Thus, an HLC preserves causal ordering for dependencies carried through messages without requiring perfectly accurate clocks, but its calendar-time component is still approximate and the system still needs clocks that are roughly synchronized. The book cites CockroachDB as an example of a system that uses HLCs.

An HLC also sorts concurrent events into a deterministic order, but that order by itself does not tell us whether they were concurrent. A vector clock stores a counter for each node so that causal relationships can be compared and states that do not dominate each other can be recognized. The trade-off is that a vector clock grows with the nodes or write sources it tracks. Lamport/HLC clocks are more compact when a causal-compatible order is enough; vector clocks help when the system must distinguish a conflict from an overwrite.

If two nodes have the same physical-time component and logical counter, their raw HLC timestamps can collide. To use an HLC as a global ID, the format needs a node ID or tie-breaker to ensure uniqueness. That tie-breaker still only sorts concurrent events; it does not say which event happened first. In replication, **version vector** and **vector clock** are sometimes used interchangeably, but they are not exactly the same structure; version vectors are commonly used to compare replica states. Variants such as dotted version vectors keep the same goal but have different representation details.

## A unique ID is not the same as a correctly ordered ID

A record needs an ID so other data can refer to it. How that ID is generated also determines its size, speed, ability to be generated on multiple nodes, and the kind of ordering it provides:

| ID strategy | Uniqueness and ordering | Cost or limitation |
| --- | --- | --- |
| Counter on one node | Can be unique; ID assignment is linearized at that generator | A single node is a bottleneck/failure point; the counter must be persisted and replicated |
| Partitioned bits or ranges across nodes | Can be unique if ID ranges do not overlap; no global ordering by creation time | IDs from two nodes do not reveal which record was created first |
| Preallocated ID blocks | Non-overlapping blocks can be handed out quickly; a greater ID is not necessarily assigned later | A node using an older block can create a record after another node using a newer block; crashes can leave gaps |
| Random UUID v4 | Generated locally; collisions are extremely unlikely, not mathematically impossible; order is essentially random | Typically 128 bits; comparing two IDs does not tell which one is newer |
| Timestamp-based IDs such as UUIDv7, Snowflake, or ULID | Can be sorted approximately by time; shard/sequence/random fields may provide uniqueness by design | Clock skew or jumps can misorder time; guarantees vary by format |
| Lamport timestamp `(counter, node_id)` | Totally ordered and unique if node IDs are unique and counters are not reused; preserves happens-before | Concurrent events are ordered arbitrarily by the tie-break; no automatic real-time or commit-order guarantee |
| HLC with a node ID/tie-breaker | Preserves observed causal order and stays closer to wall time; can be a global ID if its format handles collisions | A raw HLC can collide across nodes; concurrent events are still ordered arbitrarily; no automatic commit-order guarantee |

Partitioning the ID space can avoid a generator call for every record: node A might receive IDs 1–1,000 and node B IDs 1,001–2,000, or some ID bits can be reserved for a shard number. Non-overlapping ranges can avoid duplicate IDs, but node B can issue 1,001 before node A later uses 2, so the greater number does not mean the record was created later. If a central generator persists and replicates batches, a crash or failover can leave some IDs unused; in exchange, it does not need to persist and replicate the counter on every request.

A linearizable counter on one node acts like an atomic fetch-and-add: each request gets the next value in one unique order. If ID request A completes before request B starts, B receives a greater ID. If two requests overlap, the generator may order them either way. To avoid duplicate IDs after a crash or restart, the counter must be persisted; replication reduces the failure risk but adds cost. Nodes in distant regions may need a round trip to one central region, and the generator can become a bottleneck. A 64-bit counter is compact; a 32-bit counter can run out after roughly four billion records.

An ID is assigned before its transaction commits, so **ID order is not automatically commit order**. A transaction can take ID 10 first and then run slowly; a transaction that takes ID 11 later can commit first. If IDs determine what is visible in a snapshot, the transaction-ID service and commit protocol need a specific guarantee; an increasing sequence alone is not enough.

This distinction matters in the privacy-change/photo example at the start. If two shards generate their own HLC values, the photo shard may not have seen the account shard's HLC and may assign a smaller timestamp. A shared **linearizable ID generator** guarantees that when the ID request for the permission change completes before the photo's ID request begins, the photo gets a greater ID. But the ID service alone only orders ID assignments; the database must connect that order to its commit protocol and snapshot visibility. If the permission transaction has not committed before the photo flow is allowed to proceed, a central counter cannot fix an application-level race by itself. A database can use one authoritative node with a durable, replicated counter, or a mechanism such as clock intervals plus commit-wait. In exchange, all shards depend on a shared ordering point or a clock protocol with controlled uncertainty.

## Choose the guarantee that answers your actual question

Separate the requirements before choosing an ID:

- **Uniqueness:** can two records receive the same ID? Random UUIDs have an extremely low collision probability; disjoint sequence ranges avoid collisions if their allocations do not overlap.
- **Time-sortable:** when IDs are sorted, do records appear roughly in creation-time order? Timestamp IDs provide an estimate, but clock skew and jumps can reverse the order.
- **Causal order:** if operation B reads from or depends on A, is B's timestamp greater? Lamport/HLC can guarantee this when the dependency is delivered to the node creating B.
- **Linearizable order:** if request A completes before B starts, is B guaranteed to receive a greater ID? This needs a linearized ID generator or an equivalent protocol.
- **Commit order:** which transaction actually committed or became visible first? That is a rule of the transaction system; it cannot be inferred from a UUID, an ID-creation time, or a counter called before commit.

For a key that only needs to be unique, UUIDs may be simpler than a central service. For a feed that should sort approximately by time, a timestamp ID can be convenient if the interface treats its order as approximate. For transaction IDs used to make a snapshot consistent, Lamport/HLC is appropriate only when the protocol preserves the required causal relationships. If correctness depends on the permission update on shard A preceding a write on shard B, propagate causal context or use a guaranteed global order—do not treat a local timestamp as proof.

## Check your understanding

**B writes a value after reading A's value, but B's timestamp is smaller because B's clock is behind. Are the writes concurrent?** No. B depends on A, so A happens before B. The physical timestamps are in the wrong order; LWW can still lose B.

**Lamport timestamps `(1,A)` and `(1,C)` are sorted by node ID. Can we conclude A happened before C?** No. The tie-break creates a total order for comparison, but the events may still be concurrent.

**Does UUIDv7 prove which transaction committed first?** No. Its timestamp prefix can make IDs roughly time-sortable; skew can reverse the order, and the ID may be assigned before commit.

**If B must always receive a greater ID when request A's ID request completed before B's began, what should you use?** A linearizable ID generator or an equivalent guarantee, while accounting for coordination, persistence, replication, and latency costs.

Sources read: *Designing Data-Intensive Applications*, 2nd edition, Chapters 6, 9, and 10. This note focuses on time, causality, and ID ordering; timeouts, process pauses, leases, and fencing are covered in notes about failures and leases.

