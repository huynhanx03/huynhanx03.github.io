---
title: "Per-Entity Ordering, Partition Keys, and Concurrent Updates"
category: "Messaging"
tags: ["messaging", "kafka", "ordering", "partitioning", "concurrency"]
description: "Trace one entity’s updates through producers, partitions, and workers; understand what keys can guarantee, use versions to detect stale updates, and decide when a missing event must be awaited."
updated: 2026-11-18
translationKey: "messaging/event-ordering-partition-keys-and-concurrency"
draft: false
---

An order is created and then canceled. The producer publishes `OrderCreated` before `OrderCanceled`, but the consumer finishes processing `OrderCanceled` first. The order does not exist in the projection yet. Is this an invalid event, or did it simply arrive before the rest of the history?

To answer, we need to distinguish log order, the business order of one entity, and the order in which workers finish. Kafka can preserve some ordering at a partition boundary; it does not infer business causality, and it cannot stop an application from reordering work through parallel processing.

## 1. “In order” must name the order we mean

An event can have several different orders:

- **Business order**: the domain rule that one step must happen before another, such as creating an order before canceling it.
- **Log order**: the order in which records are appended to one partition.
- **Time order**: event timestamps indicating when an event is believed to have occurred.
- **Completion order**: the order in which workers finish processing.

These four orders may match, but they do not automatically match. For example, the log has `OrderCreated` at offset 40 and `OrderCanceled` at offset 41; a worker processing offset 41 may finish before the worker handling offset 40. The log remains ordered, but the projection may observe effects in reverse order.

So “Kafka preserves order” is not enough to prove that a business rule is preserved. We must identify which order matters and which boundary is responsible for preserving it.

## 2. One partition is ordered; multiple partitions have no shared order


Within one Kafka partition, records have increasing offsets and a consumer reads them in offset order. An offset is meaningful within its partition; offset 40 in partition P0 cannot be compared with offset 40 in P1 to determine which event happened first.

If a topic has multiple partitions, consumers can read them concurrently. The broker does not provide one global order across every record in the topic. If an application must process multiple streams along one timeline, it must choose a timestamp and a processing schedule; that is a different problem from log ordering. Chapter 6 of *Building Event-Driven Microservices* uses deposits and withdrawals as an example: alternating between two partitions can apply transactions in the wrong temporal order. W193, “Event time, processing time, and watermarks,” will explain that scheduling problem and its limits in more depth.

Partition order does not create an order between two topics. In the book’s example of joining histories, each stream can preserve its own order while the processor still has to choose how to interleave them; if that choice depends on runtime scheduling, the same input can produce a different output. Scheduling by event timestamp can make the result more consistent, but skewed clocks or late arrival still make this a policy with assumptions, not causal order.

## 3. A partition key groups related events together

A **partition key** answers: “Which records need to be placed together so they can be processed near one another?” For order events, the key could be `order_id`; for an account balance, it could be `account_id`.

With Kafka’s default partitioning, records with the same key are sent to the same partition. A consumer of that partition can read the log by offset, so a key is a common way to preserve one entity’s log order within a topic. [Kafka’s documentation](https://kafka.apache.org/intro/) describes both parts: the key influences partition selection, while ordering is guaranteed within a topic-partition.

```mermaid
flowchart LR
    A[Order 8f2: Created v41] --> K[Partition by order_id]
    B[Order 8f2: Canceled v42] --> K
    K --> P[Partition P2: offset 40 → 41]
    P --> S[Process in order for this order]
    P0[Another order] --> W[Another worker can run in parallel]
```

The key should represent the correct boundary for the invariant. If every balance change for an account must share an order, `account_id` is more appropriate than `transaction_id`: using a distinct transaction ID would spread updates to the same account across partitions.

A key does not create business order before records are appended. It only determines where a record is written. If two producers publish events for the same order concurrently, the broker will establish a concrete append order, but that order may not reflect the causal relationship the domain expects.

## 4. Ordering one key does not order records across topics

The same key in the same topic usually goes to the same partition. But if `OrderCreated` is written to topic A and `OrderCanceled` to topic B, each topic has its own partitions and offsets. Those offsets do not form a shared clock.

If a consumer needs one coordinated schedule across multiple inputs, it needs additional information such as event time, a domain-issued sequence number, or another coordination mechanism. Event time helps answer “which event is believed to have happened first?”; a version helps answer “which update of this entity comes before the next?” They are not interchangeable in every workflow.

## 5. Partition keys trade ordering for parallelism

When every event for an entity goes to one partition, a consumer can process them through a stable sequence. But if one key is very hot, its events still pass through the same processing path and can become a bottleneck.

Adding workers does not automatically process one partition concurrently while preserving its order. A consumer group generally assigns each partition to one consumer instance at a time; the number of partitions and workload distribution limit useful parallelism. Inside one instance, code can still send records to a worker pool and change completion order.

Choosing a key is therefore a decision about the **unit that needs consistency**, not only a way to distribute bytes evenly. If all updates for a store must share an order, a store key preserves that invariant but may make a large store a hot key. Splitting the key increases parallelism, but then updates to the same invariant require coordination.

Figure 3.11 in *Microservices Patterns* illustrates this choice with a shard key: the sender puts `orderId` in the header, the broker routes the message to a shard, and then assigns that shard to one receiver in a consumer group. Events for one order reach the same shard so a consumer can read them in that shard’s order. This is not a global order; it also assumes that the broker preserves shard order and that the handler does not complete work concurrently in a different order.

## 6. Two producers can race to establish append order

Suppose service A publishes `OrderCreated` after committing an order; service B receives a cancellation request through a separate workflow and publishes `OrderCanceled`. Both use `order_id` as the key, so both records go to one partition, but the requests can experience different network delays. Partition order reflects the order in which records were appended; it does not know that one operation depends on the other in the database or domain.

If order matters, let one owner publish changes for an entity with a trustworthy sequence, or include a version/sequence assigned where the state transition is decided. Do not use two producers’ clocks to infer causality: clocks can differ, synchronization can be interrupted, and NTP estimates offset within a measurement system. [RFC 5905](https://www.rfc-editor.org/rfc/rfc5905.html) describes offset, delay, and error values used for NTP synchronization; clock synchronization does not turn them into a domain version counter.

## 7. A worker pool can undo the order preserved by the log

A consumer can poll offsets 40, 41, and 42, then send all three records to three workers. If the worker for 41 finishes before the one handling 40, downstream effects no longer follow log order. This is a change introduced by the processing design, not by the log being reordered.

Common ways to preserve ordering at the required scope include:

- process each partition sequentially if every record in that partition depends on earlier records;
- use a sequential queue or execution lane for each entity key, while processing different keys concurrently;
- carry a sequence/version and apply an update only when its sequence is valid;
- if processing concurrently, commit only the offset prefix for which every earlier record has completed safely.

Each approach has a cost: sequential processing increases wait time; one lane per key needs state and lifecycle management; a version does not recover missing data by itself. The [Delivery, ordering, and business completion](/en/notes/messaging/message-delivery-ordering-and-processing/) note explains checkpoints, rebalances, and why committing past an unfinished record can lose the chance to process it again.

Kafka Streams gives a concrete example of this boundary: it completes one selected event through its subtopology before moving to the next. A repartition can split a topology into separate subtopologies; each one processes its own event sequence depth first, while independent subtopologies can run in parallel. This is an engine design described by the book, not a guarantee that every consumer worker pool preserves partition order.

## 8. An event ID and a version answer different questions

An **event ID** helps recognize two deliveries as the same event so it is not applied twice. An **entity version** says where an event belongs in that entity’s sequence of changes. They solve different problems: deduplication does not sort events, and a version does not necessarily detect that the same event was delivered again.

For example, a projection at version 41 receives version 42 twice. An event ID can discard the second delivery; the version also shows how far the projection has advanced. If the projection is at version 40 and receives version 42, it can detect a gap when each event represents a state transition that must be applied.

The [Consumer idempotency, inbox, and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) note focuses on identity and repeated effects. Here we use versions to clarify entity ordering, not to replace idempotency.

## 9. A monotonic version must be assigned by the business owner

A version is useful when it reflects order decided by the data owner: for example, `entity_version = 42` is assigned as the order moves to a new state. It should increase monotonically per entity, rather than using one system-wide counter when only entity-local order is needed.

A timestamp is not a version. Several events can share one timestamp; clocks can differ; and a record written later can describe a change that happened earlier. Sequence 42 followed by 43 states the order defined by the source, while `occurred_at` helps analyze when the business event happened.

A version also needs a clear scope: which entity it belongs to, who assigns it, whether it can reset, and whether it is unique per entity. If two writers independently assign `42`, the number cannot tell us which update is newer. The system needs one sequence owner, compare-and-set, or a coordination mechanism suited to the write boundary.

## 10. Snapshot updates and delta events need different version rules

If a record is a **complete snapshot** of an entity at version 42, a projection may apply it when `42 > current_version`; a delayed version-41 snapshot can be ignored because it does not contain information needed for the latest state.

If a record is a **delta** such as “subtract $10,” ignoring an older delta merely because a higher version arrived can produce the wrong result. A delta consumer usually needs to apply every step once and in sequence, or rebuild state from an authoritative source. If it is at version 40 and sees version 42, it should detect a gap, wait/retry, or fetch version 41 instead of assuming that 42 includes the effect of 41.

Therefore, “accept only a higher version” is valid only when the payload semantics allow the new value to replace state. It is not a universal rule for every event.

## 11. Do not use timestamps as a substitute for causality

A timestamp roughly answers, “Which time point is associated with this event?” It does not necessarily answer, “Which event caused the other?” Even NTP-synchronized systems have measurement delay and error; a producer that loses connectivity may publish old-timestamped records after newer events.

In Kafka Streams, stream time is derived from record timestamps and advances with data; time-dependent operations use it according to the configured semantics. Kafka 4.4 documentation distinguishes event time, processing time, and ingestion time, and notes that stream time only advances when records arrive. Event time therefore fits analysis by when something happened; a version fits entity-update order; an offset fits the read position within one partition.

DDIA extends this boundary: a **total order** orders every event within a chosen scope; deciding it through total-order broadcast is equivalent to solving consensus. Consensus protocols commonly need a node capable of receiving and ordering the whole stream, so throughput is bounded by that node. Sharding the log removes a shared order across shards; deployments across regions often use a separate leader in each region to avoid coordinating across regions for every event; independent microservices and offline clients also have no shared order by default. A total order is therefore not the default goal: it has coordination costs and a scope that must be stated.

## 12. When multiple inputs affect one result, choose a schedule deliberately


Chapter 6 of *Building Event-Driven Microservices* uses Figure 6-2 to illustrate the problem: an account receives a **$10 deposit at event time 10**, another **$20 deposit at event time 100**, and then a **$25 withdrawal at event time 120**. In time order, both deposits are applied before the withdrawal and the balance remains $5. A processor that alternates partitions may read the $10 deposit, then the $25 withdrawal, and only afterward the $20 deposit; the temporary balance reaches −$15 and incurs an overdraft fee even though the correct business order would not.

Event scheduling chooses the next record from multiple input partitions; a common approach selects the oldest timestamp across the partitions assigned to a processor. Many stream-processing frameworks provide a scheduler, but a basic consumer often does not. A service must decide whether event order changes its business result; if it does, the scheduler belongs explicitly in the design.

That schedule needs meaningful timestamps and still offers only best-effort results when events arrive late, partition backlogs differ, or a producer loses connectivity. Some frameworks allow custom schedulers; the book names Apache Samza’s `MessageChooser`, which can prioritize streams, wall-clock time, event time, metadata, or event content. Choices based on the current clock or external data can make replay fail to reproduce an earlier result. Watermark and late-event limits belong in W193; replay consequences belong in W197, “Determinism and reprocessing.”

Within a topic, the log preserves order inside each partition; separate streams or shards usually have no global order. As a result, nearly simultaneous profile updates and activity events may join to different profile versions depending on the processing schedule. If historical results must be deterministic, retain the dimension version/effective time or include the required value in the event; the tradeoff is retaining old versions instead of compacting them away. The [stream joins, enrichment, and state](/en/notes/messaging/stream-joins-enrichment-and-state/) note explains as-of joins and their state costs.

Chapter 13 of DDIA moves from “is there a shared order?” to a more specific question: are two events causally dependent? For example, someone removes an ex-partner as a friend and then sends a complaint to their remaining friends; the ex should not receive a notification because the relationship was removed before the message was sent. If friendship state and messages live in separate systems, a consumer may see `MessageSent` before `Unfriended` and send the wrong notification. Logical timestamps can place events in an order without synchronized clocks, but consumers may still receive them out of order and must carry extra metadata. Another option is for the later event to record the identifier of the state/event the user saw before deciding; a consumer can use that dependency to know what must be complete first. Conflict resolution can help merge state updated in different orders, but it cannot retract an email or notification already sent. The book notes that there is no simple solution that fits every workflow.

## 13. Distinguish a late event from an invalid event

A late event is not necessarily invalid. Its producer may have lost connectivity, a consumer may be slow, repartitioning may have created different timing across workers, or the source may already have emitted data with out-of-order timestamps. “Late” is always relative to a consumer and the deadline accepted by the business.

To evaluate an `OrderCanceled` that arrives before `OrderCreated`, check at least:

1. Is `order_id` the same entity in both events?
2. Does the event carry an `entity_version` or sequence assigned by an authoritative source?
3. Has the consumer received the prior version, or is there a sequence gap?
4. Is the payload a snapshot that can replace state, or a delta that requires intermediate steps?
5. Can the event be retried/backfilled, or does the business allow this state to appear first?

If the sequence indicates that `Created v41` is missing and `Canceled v42` depends on it, holding `v42` to wait or backfill is often safer than immediately marking the data invalid. If the higher version is a complete snapshot and the source permits it, the projection may apply that snapshot and ignore an older one. The answer comes from payload semantics and source evidence, not arrival order alone.

Chapter 6 of *Building Event-Driven Microservices* makes the consumer-specific deadline explicit: one service may consider every out-of-order event late, while another accepts older events for hours. With a watermark, an operator checks whether the event timestamp is behind the emitted boundary; with stream time, it checks whether task progress has advanced past that timestamp. The engines may apply different policies, so out-of-order arrival does not make an event invalid by itself.

A broker outage adds another boundary to distinguish: a producer may create events in increasing event-time order but be unable to publish them, while another input lets the consumer advance. After reconnection, the producer's order is still correct, yet the events may be late relative to the consumer's live progress. The detailed timeline is in [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/); the distinction here is that “producer publish order” does not mean “arrived before the consumer finalized.”

## 14. Changing the key or topology can change the ordering boundary

If code changes how it builds a key, the partitioner, the partition count, or a repartitioning flow, the same entity may take a different processing path. An old path may still have events in flight when the new path has already received the next event. During a migration, decide how to drain/cut over, identify epochs/sequences, and handle late records.

Not every partition-count change breaks an application; the risk depends on the partitioner, old/new data flows, and the invariant. The [Delivery, ordering, and business completion](/en/notes/messaging/message-delivery-ordering-and-processing/) note explains in more detail how changing a key or partition count can change an entity’s route.

Chapter 6 shows another source of reordering: after repartitioning by key, instances have independent stream times and are not synchronized. In Figures 6-8/6-9, one instance is only slightly ahead, yet events at times 90 and 95 appear out of order in the repartitioned stream; uneven partition sizes, different processing rates, and large backlogs make the skew worse. A single-threaded producer does not normally reorder its own output unless its input is already out of order. Repartitioning therefore groups the same key together but does not create one clock or a global order across instances.

## 15. Choose a mechanism based on the invariant to preserve

| Need | Possible mechanism | Limitation to remember |
| --- | --- | --- |
| Preserve one entity’s log order within one topic | Stable entity key and one partition | Does not create global order or know causality before append |
| Process many entities concurrently | Sequential per key, parallel across keys | Requires queue, backpressure, and hot-key management |
| Ignore an older snapshot | Monotonic version and write-only-if-newer condition | Does not work for deltas or missing state transitions |
| Detect a missing event in a sequence | Contiguous sequence, gap detection, retry/repair | Requires an authoritative way to recover the missing part |
| Schedule multiple inputs by time | Event-time scheduler and late-data policy | Timestamps have error; latency, state, and completeness trade off |
| Prevent repeated application | Event ID, inbox, or idempotent operation | Does not fix order or prove all events were received |

## 16. Trace an early cancellation

Assume the order source assigns a contiguous sequence:

| Sequence | Event | Meaning |
| ---: | --- | --- |
| 41 | `OrderCreated` | The order exists in `pending` state |
| 42 | `OrderCanceled` | The order moves from `pending` to `canceled` |

The consumer receives `OrderCanceled v42` but has no order yet. It cannot immediately conclude that the event is invalid. Version 42 suggests a missing state or prior step; the payload and contract determine whether a snapshot can be applied or whether the whole sequence must be processed.

If `OrderCanceled` is a delta that depends on `OrderCreated`, the consumer holds the record, retries, or backfills version 41. Once it has both versions, it applies them in order and commits its checkpoint only after safe completion. If version 42 is a full snapshot of the final state and the source confirms those semantics, the projection can write snapshot 42; when snapshot 41 arrives later, the version condition prevents it from overwriting the newer state.

Without `entity_version`, a timestamp may suggest which event is older, but the consumer cannot know the business order for certain or whether an event is missing. That is why a version should come from the owner of the changes, while a timestamp remains available for time-based questions.

## 17. Self-check: does an earlier arrival mean the event is invalid?

An order is at version 12. The consumer receives `OrderAddressChanged` version 14, then version 13 arrives late. Version 14 contains only the new address; version 13 contains a note-update delta. Can version 13 be ignored because it is older?

**Not by comparing the numbers alone.** Version 14 may replace the address snapshot, but version 13 carries an independent change that version 14 does not include. The consumer needs to know whether the version is an entity-wide sequence or applies only to a field group, whether the payload includes earlier changes, and whether it can backfill a gap. If the sequence is contiguous across the entity, seeing 14 while at 12 is a gap; the consumer should hold or repair that gap before confirming completion. If fields use independent version streams, the contract must explain how to combine them. A version is meaningful only within its defined scope.

## 18. Summary: preserve order at the right boundary

A partition key groups events for one entity and lets a consumer rely on offset order within one partition. It does not order two producers by causality, create a shared order for several topics, or prevent a worker pool from finishing out of order.

To update state correctly, define the invariant, choose a key for the entity that owns it, assign sequence/version at the authoritative source, allow parallel work where it cannot conflict, and handle gaps according to payload semantics. Use event time for questions about when, offset for a position in the log, and version for domain-defined update order.

## Sources and scope

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems,” PDF pp.566–568: limits of total ordering, total-order broadcast and consensus, and causal dependencies across independently stored relationships and messages. The unfriend/message example distinguishes preserving causal dependencies from requiring every event to share a global order.
- *Building Event-Driven Microservices*, Chapter 6, “Deterministic Stream Processing,” PDF pp. 107–127: timestamps, scheduling across multiple inputs, partition-order limits, out-of-order/late events, repartitioning, and connectivity failures. Detailed watermark, window, late-event policy, and replay behavior is routed to the linked specialist notes.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, section 3.3.5, PDF pp.124–125, Figure 3.11: competing receivers increase parallelism; a shard key routes events for one entity to one partition and receiver, within that partition’s ordering scope.
- [Apache Kafka: Introduction](https://kafka.apache.org/intro/): keys, partitions, and ordering within a topic-partition.
- [Apache Kafka 4.4: Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): event/processing/ingestion time, stream time, and windowing.
- [RFC 5905: Network Time Protocol Version 4](https://www.rfc-editor.org/rfc/rfc5905.html): how NTP estimates clock offset, delay, and error.
