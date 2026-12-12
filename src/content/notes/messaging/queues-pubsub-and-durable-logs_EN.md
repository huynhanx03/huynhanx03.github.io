---
title: "Queues, pub/sub, and durable logs: who receives a message, and how far have they read?"
category: "Messaging"
tags: ["messaging", "queue", "pub-sub", "event-log", "kafka", "distributed-systems"]
description: "Follow one record through a work queue, independent pub/sub subscriptions, and a durable log. Learn how distribution, acknowledgements, offsets, retention, replay, backlog, and subscriber state differ."
updated: 2026-11-26
translationKey: "messaging/queues-pubsub-and-durable-logs"
draft: false
---

A service emits `PaymentCaptured`. Billing needs to record the result, Analytics needs to calculate revenue, and Notifications needs to send a receipt. If the producer connects directly to one consumer, adding another recipient forces the producer to learn another address and another failure mode. Messaging separates senders from receivers, but the word “broker” does not tell us how messages are divided, stored, redelivered, or removed.

This note follows the same record through three models: a work queue that shares jobs among workers, pub/sub that gives each subscription an independent read, and a durable log whose consumers manage their own read positions. We will distinguish acknowledgement from offset, retention from replay, and fan-out from load balancing. Later notes will examine Kafka, CDC, event time, stream joins, and fault tolerance in depth; here, we build the foundation for understanding each mechanism.

If you need to distinguish a command from an event before choosing a transport, read [Messages, commands, events, and contracts](/en/notes/messaging/messages-commands-events-and-contracts/). The [outbox and publication boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains how to record database state and the intent to publish together. The [backend order-system case study](/en/notes/system-design/backend-design-case-study/) shows that a broker is an architectural choice with costs, not a default requirement.

## 1. A stream is data that keeps arriving over time

A batch job usually receives a bounded input: read the file, calculate a result, then write the output. A stream processor receives data piece by piece while new data continues to arrive. A user activity feed, database changes, or sensor measurements may have no final record that tells us the dataset is complete.

Here, an **event** is a small, independent, immutable fact about something that happened, usually with a timestamp showing its wall-clock time. Examples include a user opening a page, a purchase, a sensor reading, or one line in a web-server log. A producer creates an event; one or more consumers can read it to update their own systems.

An event can be encoded as text, JSON, or a binary format. We can append it to a file, write it to a relational table or document database, or send it over a network. The encoding describes how bytes are represented; the contract still needs to define what the event means, which fields are required, and how consumers should handle it.

If a producer writes events to a file or database, consumers can periodically poll for new data. That can be enough for a daily batch job. When low delay matters, frequent polls with no new data create expensive empty requests. A notification or messaging system can instead tell consumers when an event appears. Database triggers can react to changes, but they are limited in many systems, so a dedicated messaging system often provides notifications.

Because data keeps arriving, a receiver needs a way to learn that new data is available, track what it has processed, and respond when it falls behind or stops temporarily. Queues, pub/sub, and logs provide different mechanisms for these needs. They do not decide the business meaning of the message; its contract still has to be clear.

## 2. Point-to-point turns each consumer into another connection

Suppose Order Service sends an event directly to Billing over HTTP. When Analytics and Notifications are added, the producer must learn more endpoints, timeouts, retries, credentials, and what to do when each recipient is offline. Sending requests one by one lets a slow consumer delay the flow; sending them concurrently leaves the producer to handle several independent outcomes.

Pub/sub inserts a boundary: the producer publishes a kind of data, and consumers subscribe to the kinds they need. The producer does not need to know how many consumers exist. In return, the broker becomes a component that must store data, distribute it, limit load, and expose its health.

## 3. A queue shares work among workers

In a work queue, several workers serve the same queue. A message is assigned to one worker for processing at a time; the workers divide the workload instead of each receiving a copy.

```text
producer → queue → worker A or worker B
```

This model fits work that should be performed by one worker, such as sending one email or creating one thumbnail. After a worker finishes and acknowledges the message, the broker can remove it from the queue. Other workers on that queue do not need to receive a job that has already completed.

## 4. Pub/sub sends a message to independent subscribers

With fan-out, each subscription has its own consumption stream. If an event has three subscriptions—Billing, Analytics, and Notifications—all three can receive the same fact. A slow subscription should not move another subscription’s read position or make it lose records.

```text
producer → topic/event stream
                  ├─ Billing subscription
                  ├─ Analytics subscription
                  └─ Notifications subscription
```

Each subscription can contain several worker processes that share work internally. So “deliver an event to every subscription” and “assign a message to one worker in a subscription” can happen together: fan-out occurs between subscriptions, while load balancing occurs within each group.

## 5. Fan-out is different from load balancing

These models solve different problems:

| Question | Load balancing within one group | Fan-out across groups |
|---|---|---|
| Who receives a message? | One worker in the group | Each independent subscription reads the message |
| Purpose | Divide one kind of work | Let multiple applications use the same source data |
| Consumer state | The group shares progress according to the broker’s rules | Each subscription keeps its own progress |
| Example | Four email workers read `email-jobs` | Billing and Analytics both read `PaymentCaptured` |

If Billing and Analytics are accidentally put in the same consumer group or queue, they may divide records between themselves: when Billing receives one record, Analytics will not. If both systems must act on the same fact, they need independent subscriptions.

## 6. An acknowledgement says a queue message was handled

A queue broker often needs to know whether a worker has processed a message. The consumer receives the message, performs the job, and sends an acknowledgement (ack). Depending on the system’s semantics, the broker removes the message or marks it complete only after receiving the ack.

Acknowledging too early can lose work: the consumer confirms receipt and then crashes before saving the result. Acknowledging after saving is safer against that crash, but if the result was saved and the ack was lost, the broker may send the message again. The operation can then run twice.

An ack therefore does not prove that a business effect happened exactly once. It is one part of a delivery protocol; the boundary between acknowledgement, database writes, and retries must be designed together. Later notes in this topic examine delivery semantics and idempotency in detail.

## 7. Redelivery can create duplicates and change completion order

Suppose Consumer A receives `m3` but stops halfway through processing it. Consumer B receives `m4` and finishes. The broker then delivers `m3` to B again. The observed completion order may be `m4`, then `m3`, then `m5`, even though the producer sent `m3` before `m4`.

This is not a defect unique to one broker. When multiple workers run in parallel and a message can be redelivered, completion order can differ from receive order. That may be fine when messages are independent. When they update the same account or order in sequence, the system needs an appropriate partitioning key or ordering mechanism.

## 8. A poison message can block a queue

A malformed message may crash a consumer every time it is delivered. If the broker keeps retrying that message and preserves strict order, later messages may never be processed. If the broker lets the consumer skip it, the system can still waste resources on retries and accumulate backlog.

A dead-letter queue (DLQ) moves a message that keeps failing to a separate place so the main queue can continue. A DLQ does not fix the data by itself: someone must be alerted and decide whether to fix the consumer and replay the message, repair the message under a controlled rule, or discard it. Silently dropping a message without a metric makes data loss hard to discover.

## 9. A slow consumer forces the system to choose a response

If producers create messages faster than consumers can process them, the system can:

- **Drop:** discard some messages. This can work for replaceable measurements, but it corrupts a count if every event matters.
- **Buffer:** keep messages in memory or on disk for later processing. The backlog grows, and storage is finite.
- **Apply backpressure:** slow or pause producers, or reject work when capacity is exhausted. This protects the receiver but can move the delay upstream.

A buffer is not an unlimited solution. Decide how much backlog is allowed, how long it can remain, how to alert, and whether to shed work or slow producers before capacity runs out. Durable storage increases the amount of work that survives a process restart, but it does not remove capacity limits or the cost of writing to disk.

How much message loss is acceptable depends on the application. Missing one periodic sensor reading may matter little if another arrives soon; losing many readings without noticing can still make a metric wrong. For financial events or exact counters, every lost record matters. Writing to disk or replicating data can reduce loss risk but costs resources; an application that can tolerate some loss may trade durability for higher throughput and lower latency on the same hardware.

## 10. Direct delivery can be fast, but leaves failure handling to the application

Some systems send directly from a producer to consumers without a broker. UDP multicast can distribute low-latency market data to many machines; ZeroMQ and nanomsg provide brokerless messaging libraries over TCP or IP multicast. Metrics agents such as StatsD may also send UDP to avoid slowing the main path, accepting approximate measurements. A service can push an HTTP/RPC request or call a webhook when an event occurs.

Direct delivery has fewer components, but the application owns delivery. UDP does not guarantee that a datagram arrives; an application protocol can add sequence numbers and request retransmission. Direct connections usually assume that producers and consumers are online at the same time. If a consumer is unavailable, a message may be lost; if the producer buffers retries and then crashes, that buffer may be lost too. An HTTP timeout leaves an uncertain result: the consumer may have processed the request even though its response was lost. This model can fit a workload that accepts those limits or needs a synchronous response; if an offline receiver must catch up later, the system needs durable storage and redelivery.

## 11. A broker and a database both store data, but serve different access patterns

Brokers and databases share some traits, but differ in how they retain and expose data:

| Question | Database | Queue-style message broker |
|---|---|---|
| How is data usually retained? | Until the application deletes or replaces it | Often removed after successful delivery and acknowledgement |
| What if a consumer is slow? | Rows remain under the table’s retention policy | The queue buffers work; a large backlog may fill memory, spill to disk, and slow processing |
| How is data selected? | Queries can use keys, predicates, and secondary indexes | Consumers usually subscribe to a topic or pattern, with narrower search capabilities |
| How does a consumer learn about changes? | A query returns a snapshot; later writes do not notify an earlier client | A broker can notify clients when a new message arrives, but does not provide arbitrary queries or edits to sent messages |

Because a queue often removes a message after delivery, it is not a long-term store. If data must remain queryable, choose a database or a broker with retention that matches that requirement; the word “broker” alone does not tell us what it guarantees. In the other direction, a database table does not create a delivery protocol: the application still has to track which consumers processed which records and how retries work.

Some products combine the roles, but retention, search, and notification policies still need to be checked separately. A database query usually returns a snapshot; a broker can notify a client about a new record but usually does not let it run arbitrary queries across all messages. Do not infer semantics from a product name.

## 12. Queue brokers and log brokers emphasize different kinds of work

A classic work queue emphasizes handing a job to a worker, tracking whether it was acknowledged, and removing completed work according to its policy. A log broker emphasizes appending records and letting each consumer keep a position from which it can read.

In the book’s comparison, an event broker keeps one shared ledger and lets each consumer access needed history from its own position. When several applications share one queue, messages are usually distributed among them; each application sees only its assigned work, not a full copy of every event. To give each system all records, use independent subscriptions or consumer groups according to the broker’s semantics.

Products can offer both patterns, and their exact semantics vary by configuration and version. The distinction in this note is conceptual: ask whether the main unit of progress is an unacknowledged job, or a consumer’s position in retained history. Later notes will examine Kafka’s own record, group, offset, and delivery behavior.

The difference is in how progress changes stored data. In a common AMQP/JMS-style queue, delivery and acknowledgement remove a message from the set of work still waiting. Reading a log is non-destructive: the record remains while each consumer’s offset moves forward. A database or file can also retain history for later readers; a queue that gives a new subscriber only future messages cannot do that. These are common models described in the book, not guarantees shared by every product.

Figure 2-6 in the book places two consumer groups side by side, with each group tracking its own offset for every partition. Both groups can read the same history while remaining at different positions. Figure 2-7 models a queue with offsets and acknowledgement marks: one instance receives a message, and acknowledgement removes it from the waiting work. If a worker fails, the message may return while another worker moves ahead, so completion order need not match log order. Queues remain useful in event-driven architectures, but this work-distribution pattern does not replace the retained history and independent subscriptions of an event log. The book also distinguishes that a queue does not require partitioning to work, although partitioning may help performance; the details depend on the broker.

## 13. A durable log is an ordered, append-only sequence of records

A durable log appends records rather than updating an old record in place. Each record receives a position within an ordered sequence. Consumers can read records from a position and, if the data is still retained, read them again.

“Ordered” needs a boundary. A single partition has an order; several partitions do not form one global order unless a system imposes an additional coordination rule. “Durable” also needs a boundary: replication, disk flush, acknowledgement policy, and retention determine which failures a record can survive and how long it remains available.

Think of each partition as a notebook that only accepts new lines at the end. A producer appends a record; a consumer keeps its own bookmark and reads forward from there. At the end, it waits for the next append. A topic is the logical name that groups partitions, while each partition is a separately stored and served sequence. Figure 12-3 draws this boundary: one topic has several partitions, and a consumer group reads them by position.

When describing storage requirements, *Building Event-Driven Microservices* calls for strict order within each partition, immutability after publication, an index that lets a consumer choose where to read, replayability, and very long—potentially infinite—retention. To correct a published fact, an immutable log calls for a new record with a clear relationship to the old one, not a silent overwrite. “Infinite” is the book’s storage goal, not a guarantee that a broker provides by default: a real system must choose retention, archival, and storage budgets, and that boundary determines how far back a consumer can replay.

## 14. A topic names a stream; a partition defines an order and a scaling unit

A topic groups records of a related kind. A partition splits that topic into independently ordered sequences so producers and consumers can work in parallel. A record’s key commonly helps route related records to the same partition, which can preserve their order relative to one another.

More partitions can increase parallelism, but they also increase coordination and operational work. Records with different keys may land in different partitions and therefore have no shared order. A topic name alone does not promise one total sequence across all its partitions.

Local order also affects slow processing. If the first record in a partition cannot finish, a consumer that must preserve order normally has to keep later records in that partition behind it. A partition is therefore the smallest parallel work unit in the usual group model. More workers help only when there are enough partitions and the keys distribute work sensibly; adding workers does not create another ordering boundary or more partition-level parallelism.

## 15. An offset is a consumer’s position in the log

Each record in a partition has a position called an offset. A consumer group tracks which position it has processed or committed for each assigned partition. If Analytics has read through offset 120 while Billing has reached 180, they can progress independently even though they read the same topic.

An offset is not the same as a queue acknowledgement. A consumer may commit an offset before its side effect is safely stored, risking lost work after a crash; it may commit after the side effect, risking replay and duplicate work. The processing boundary and the progress boundary must be reasoned about together.

An offset is also a replay control. A consumer can move back to an earlier position to run history through revised code, or a new consumer can start from yesterday’s position and write its output to a separate destination. Each consumer controls its own progress; rewinding one offset neither deletes records nor moves another consumer. This remains possible only while retention keeps the required records.

A broker can assign an index when it writes a record. The distance between a consumer’s position and the log tail is consumer lag; it helps show how closely the consumer is keeping up and can inform capacity decisions. Lag alone does not identify the cause or the right scaling action: also inspect partition count, key distribution, processing rate, and downstream bottlenecks.

The book also mentions using lag to add or remove consumers, or to wake a serverless function when work arrives. This is a platform-specific orchestration choice, not a broker’s automatic knowledge of how to scale safely; partition count, startup time, state restoration, and downstream limits still determine whether it helps.

The note on [Kafka consumers, polling, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) examines the difference between the current read position, committed offset, and a durably stored side effect.

## 16. A consumer group divides partitions; independent groups create fan-out

Within a consumer group, partitions are assigned among the group’s consumers. Ordinarily, a partition is read by one consumer in that group at a time, allowing the group to divide the topic while maintaining partition order. If the group has more consumers than partitions, some consumers have no partition to process.

Kafka 4.4 also documents a separate Share Consumer API: multiple members can receive different records from the same partition using time-limited acquisition locks, then acknowledge, release, or reject each record. This work-sharing model does not preserve the classic consumer group’s per-partition processing order; availability depends on the broker and client version. See the [Kafka 4.4 Share Consumer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html).

A second consumer group has its own offsets and can read the same retained records independently. That is the log-based form of fan-out. A group does not mean that every member receives every record; that requires separate groups or an equivalent independent subscription.

When a consumer leaves a group or a new one joins, the broker must reassign partitions to the members. Processing can pause during that handover; the application restores progress from its checkpoint and allows for rereads at an uncommitted boundary. Protocols and APIs vary by broker, but the core limit remains: a group can process partitions in parallel only up to the partitions assigned to it. A slow consumer need not stop an independent group, although groups still share machine resources and the same retention limit.

In the book’s Figure 2-6, every group has its own pointer for each partition, so two systems can read the same topic at different speeds. With a work queue, by contrast, one instance handles a message and its acknowledgement removes that item from the queue. Queue-style work distribution is not constrained by the number of log partitions in the same way, but it does not preserve the same history and ordering semantics.

The note on [Kafka consumer groups, assignment, and rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/) explains that handover in more detail.

## 17. Retention is a storage policy, not a promise to keep data forever

A log commonly retains records for a configured amount of time or until it reaches a size limit. Retention determines how far back a consumer can replay and how long an offline subscriber has to catch up. If a consumer falls behind beyond that boundary, it may no longer be able to resume from its old position.

The book treats unlimited retention as a minimum when the log must remain the source from which state can be rebuilt and history replayed. In a deployment, translate that goal into a policy: how long data stays online, whether it is archived, who pays for it, and how long retrieval from the archive takes. If retention is finite, provide a snapshot or another recovery source for history that has left the broker.

A retention policy must account for traffic peaks, outages, replication, compaction, disk capacity, and the time required to recover. A large configured duration does not guarantee that every desired record will remain if a size-based limit removes old segments sooner.

Logs are commonly divided into disk segments. The active segment accepts new writes; older segments can be deleted by age or size, or moved to a cheaper storage tier. The book gives an illustrative calculation: reading 20 TB from a disk at 250 MB/s takes about 22 hours before accounting for startup, processing, or output writes. That is a hardware-dependent example, not a current benchmark. It shows that replay must be compared with read throughput, processing capacity, and the recovery deadline. Tiered or object storage reduces local disk pressure but does not remove limits on read time, availability, or retention policy.

The note on [Kafka brokers, log segments, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) expands on segments, the page cache, and data lifecycle in one concrete product.

## 18. Replay can rebuild a derived state, but does not make side effects safe

A consumer can read retained records again to rebuild a search index, cache, or materialized view. This is valuable when code changes or derived state is lost. It also gives a new consumer a way to process history without asking the producer to send every record again. The same history can be replayed more than once, processed with revised logic, and written to a separate destination for comparison without asking the producer to resend each event.

Replay can send the same record to the application more than once. Rebuilding an isolated view by replacement is often easier to reason about than replaying payments, emails, or other external side effects. Use idempotency, deduplication, or an explicit replay mode when repeated processing could change the outside world.

Replay has a batch-like quality: the input history is recorded and a transformation can be run again. The difference is that a log can keep growing while a consumer works. The consumer needs a start position, a clear end for the replay range, and a safe transition to new records so that it neither skips nor applies them twice.

The note on [replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) walks through building a baseline, catching up with new changes, and publishing the rebuilt projection safely.

## 19. Lag and record age show whether a subscriber is keeping up

Consumer lag measures how far a consumer’s position trails the end of the log, usually in records or offsets. Record age measures how long the oldest unprocessed data has waited. Neither metric alone tells the whole story: a large lag on a low-volume partition can be harmless, while a small lag on a rapidly growing stream can be urgent.

Track lag and age by consumer group and partition, together with production rate, processing rate, errors, and retention headroom. If a group is falling behind, determine whether it is blocked, under-provisioned, retrying a bad record, or receiving a sudden traffic increase.

## 20. Replication improves survival, but guarantees depend on configuration

A partition may have copies on several brokers. One replica can lead writes while others follow. If the leader fails, a suitable replica can take over, but the record’s survival depends on which replicas had received it and what acknowledgement policy the producer used.

Replication consumes network and disk capacity and does not prevent every failure. It cannot protect against a bad retention policy, a faulty consumer, accidental deletion, or a region-wide outage by itself. Describe the failure model and recovery objective before treating a replication factor as a durability guarantee.

## 21. A key can represent an entity, a grouping, or a routing choice

A record key is metadata for identification, grouping, or routing. It is not necessarily an entity’s primary key, and it does not make the payload a complete snapshot of that entity.

Chapter 2 uses one book to distinguish three shapes:

| Shape | Key | What the value describes | When it helps |
|---|---|---|---|
| Unkeyed event | None | One fact: a user opened a book; the value includes ISBN `372719` and timestamp `1538913600` | The occurrence does not need grouping by an entity |
| Entity event | Entity ID, such as ISBN `372719` | The entity’s state at a point in time; the example value says `Author: Adam Bellemare` | Materializing the entity’s current state |
| Keyed event | A grouping or routing key, ISBN here | An action related to the key: user `A537FE` or `BB0012` opened the book | Grouping facts by key or keeping them local during processing |

These values are the book’s examples. Do not confuse `eventId` with a key: an event ID identifies one occurrence, while a key may identify an entity, group facts, or route a record. Some brokers use keys to select partitions; this can preserve locality and order for a key within a partition, but does not create a global order. The Kafka records, topics, partitions, and offsets note develops that product-specific behavior.

## 22. Table-stream duality connects a log with current state

A keyed log can feed a key/value table. The consumer reads changes in order and upserts each value under its key. Figure 2-3 shows records `CC=22`, `AA=103`, `CC=300`, and `AA=100`: after all four are applied, the table contains `CC=300` and `AA=100`, the latest value for each key.

The reverse direction is useful too. A relational table is created and changed through insert, update, and delete commands; those operations can become events in a local append-only log or an external stream. If every table change is written to a changelog, `Upsert(BB, 1)`, `Upsert(DD, 2)`, and `Upsert(BB, 5)` produce a log of all three writes, while the current table only needs `BB=5` and `DD=2` (Figure 2-4). Another consumer can read those changes to build its own copy of the state. Replay reconstructs the table when the log still contains every required change, the application order is meaningful, and the data baseline is defined.

The two views answer different questions. A table answers “what is the current value?”; a stream answers “which changes led to it?” A search index can be initialized from a log and then updated as new records arrive. But a log rebuilds correct state only if its remaining records contain enough information to apply; compaction, retention, and event shape determine which history remains.

## 23. Tombstones and compaction trade history for a compacted state

In a keyed log, a tombstone is a record with a key and a null value that marks an entity as deleted. When a consumer applies it, the consumer removes that row from its local state. Compaction keeps the latest effective record for each key and can discard older records; it can also remove a tombstone once the cleanup policy allows it.

Figure 2-5 shows a log with `A=100` at offset 0, `C=-1` at 1, `B=33` at 2, `B=77` at 3, a tombstone for C at 4, and `A=900` at 5. After compaction, the example retains `B=77` at offset 3 and `A=900` at offset 5; C’s tombstone and older C records have been cleaned up. The surviving records are not renumbered into a new sequence: offsets remain positions in the log, so gaps can remain. This reduces storage and the number of records a consumer applies to reach current state, but the consumer can no longer learn the earlier values from that log.

Compaction can replace history only when each latest record contains enough state to restore. If CDC emits the full new row after every update, the last row can rebuild the current row. If a record only says “increase the balance by 5,” earlier operations or a baseline snapshot are needed; the last operation alone is insufficient. A business event such as “an item was added to a cart” also cannot replace the whole journey just because it is the latest event.

A compacted log and an event history therefore serve different purposes. Compaction suits rebuilding the latest state by key; auditing, behavior analysis, and reconstruction of earlier steps need a history with suitable retention. The [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/) note explains product-specific log compaction.

## 24. Immutable logs and mutable tables answer different questions

A table keeps current state for fast queries; an append-only log retains ordered changes for fan-out, replay, or rebuilding views. The two structures complement each other: the log can be durable input, while tables, caches, and indexes are projections optimized for particular reads. If an application records each immutable business event and builds state by applying those events in sequence, the event log can become its system of record; queryable tables and views are derived results.

One way to picture current state is as the accumulation of earlier changes: apply a stream to state to get today’s value; describe the differences between successive states as a stream. This is a guiding analogy, not a perfect mathematical identity for discrete data. In practice, if enough of the log remains, a table can be rebuilt from it; the table keeps results for fast queries, while the log records the path that produced them. Log compaction brings these forms closer when only current state is needed.

Do not confuse a database’s internal replication log with an application event contract. Replicas can reach the same state when they apply the same deterministic sequence in the same order; this is the state-machine replication idea. But an internal log can expose implementation details, change between versions, and omit business meaning. CDC publishes database changes through a controlled boundary; event sourcing makes business facts the source of truth from the beginning.

Immutable events also retain information that final state has forgotten. If a cart ends empty, that state does not reveal whether the customer never added anything or added and then removed an item. A financial ledger corrects an error with a compensating entry instead of erasing the old trace. History helps with audits, investigation, and creating different projections, but uses storage and complicates deletion requirements. Retention, compaction, backups, personal data, and deletion policy must be designed together; “keep every event forever” is not a safe default.

An event log can also simplify a write when a business action is represented as one self-contained event. Instead of changing several related objects in different places, the application appends one event and uses that write as its commit point. If the event and the state it updates are sharded together, a single-threaded consumer can apply events in order without competing writers. An action that touches several shards still needs coordination; append-only storage does not create a cross-shard transaction.

Keeping immutable history forever also has costs. A workload that mostly adds data needs fewer deletions; a workload that repeatedly updates or deletes a small dataset can create a large history, fragmentation, and operational pressure on compaction and garbage collection. Sometimes laws or privacy obligations require personal information to be truly deleted; appending a “deleted” event does not remove earlier copies from the log, replicas, backups, or storage devices.

Crypto-shredding can make encrypted data unreadable by destroying its decryption key. It provides the required granularity only if keys are separated at the right data boundary; a key shared across too many records cannot delete one record independently. It also removes the ability to recover data with that key, but does not mean every ciphertext copy was physically overwritten. Retention, encryption, backups, and deletion procedures therefore need to be designed before an immutable log becomes a store for sensitive data.

One key per record allows precise deletion but creates a large key store, potentially comparable to the primary data. The book cites *excision* in Datomic and *shunning* in Fossil as historical examples of removing traces; it also mentions puncturable encryption as a way to revoke selected decryption capabilities, while noting that the technique was not widely used at the time of publication. These examples illustrate design limits; they are not recommendations for current products. Immutability is not unique to event sourcing: databases can retain old versions for snapshots/MVCC, and version-control systems use immutable objects to preserve history.

## 25. CDC can publish database changes to a log for derived systems

Change Data Capture (CDC) reads committed database changes and emits them as a stream. An ordered path from the source database through a broker lets a search index, warehouse, and other consumers observe the same sequence of changes instead of having the application write independently to several places. The database remains the authoritative source of state; the broker transports and buffers changes so a slow consumer can catch up within the retention period.

A new consumer often needs a baseline because the database log may have been truncated before it starts reading. The snapshot must align with a particular position in the change log: the snapshot represents state at that boundary, and the consumer applies newer changes afterward. If a snapshot finishes before CDC starts without coordinating the offset, writes in between can be missed; uncontrolled overlap can apply a change twice. Snapshot and log retention must also be coordinated so needed records do not disappear before the consumer catches up. A compacted topic containing complete latest values per key may let a new consumer rebuild current state without scanning the database again, but it cannot restore history already compacted away.

CDC differs from event sourcing. CDC usually publishes row-level changes from a database with mutable state; event sourcing designs application-level business facts as the source of truth from the start. If CDC exposes table schemas directly, the database becomes an accidental API: dropping or renaming a column can break consumers even while the source application still works. An outbox can store a separate contract payload in the same business transaction, but still requires schema mapping and adds work and storage to the write path.

CDC does not automatically provide one global order. With a single-leader source, its committed change log can provide an order for multiple views to apply consistently; if several nodes can accept writes, consumers need an appropriate merge and conflict-handling rule. The book lists Debezium, Kafka Connect, Maxwell, Oracle GoldenGate, and pgcapture as implementation examples from its publication period; a current choice must be checked against the documentation and capabilities of the specific version.

The [outbox and CDC](/en/notes/messaging/outbox-cdc-and-event-publication/) note covers snapshots, schema boundaries, and the choice between row changes and business events. [CDC connectors and pipeline contracts](/en/notes/messaging/connectors-cdc-and-pipeline-contracts/) explains offsets, schema evolution, and connector-specific limits. For rebuilding a view, see [replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 26. One durable log can feed several derived views

From the same change log, Billing can update reconciliation state, Analytics can calculate revenue totals, and Search can refresh lookup data. Each consumer keeps its own progress and representation; a new view can read the log without requiring the producer to add another direct connection. When the database is the single source of writes, its commit order helps consumers build more consistent results than two independent writes that can complete in opposite orders.

The views are still updated asynchronously. A database commit does not mean the search index or dashboard changes at the same moment; a consumer may be lagging or retrying. This is not an atomic transaction across the database, broker, and every sink. Set a freshness contract, monitor lag, and keep a replay/rebuild path so “not visible because it has not caught up” can be distinguished from “the change was lost.”

When the data model changes, a new view can be built beside the old one from the same source, compared, and then adopted by readers gradually. This makes migration verifiable and gives a rollback path; it also uses extra resources while both views exist and needs a clear cutover process. The [batch, stream, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/) note connects this approach with ownership and freshness for each derived view.

## 27. Stream processing continuously computes over data with no fixed end

A stream processor commonly has three kinds of output: write events to a database, cache, or search index for clients to query; send notifications to people; or transform one or more input streams into new streams. A processing step is often called an operator or job. It reads its input without changing it and appends output elsewhere; a pipeline can connect several operators before the result is stored or delivered.

This does not make a stream an endless batch job. A batch has finite input, so it can sort the complete dataset or restart from the beginning after a short failure. A long-running stream has no end at which to sort, and replaying several years of input after every crash is impractical. The engine must manage progress, state, and recovery from checkpoints or logs; the framework, checkpoint, and replay notes cover those mechanisms.

Examples include counting requests, detecting fraud, keeping a search index synchronized, and building a near-real-time dashboard. This is processing on top of a durable log, not a new delivery semantic. Event time, out-of-order or late events, windows, joins, checkpoints, and side-effect guarantees need their own rules; a broker supplies only part of that foundation.

## 28. Choose a queue or a log by the question the system must answer

| Constraint | A queue often fits when | A log often fits when |
|---|---|---|
| Should one worker perform each job? | Yes; distribute a message and acknowledge the job | A consumer group can model this, depending on broker semantics |
| Do several systems need the same record? | Use independent subscriptions or explicit fan-out | Each consumer group can keep its own read position |
| Must a new consumer replay history? | Only if the queue retains enough data | Yes, within retention or from compacted state |
| Where must order hold? | According to queue semantics; redelivery may change completion order | Within a partition; separate partitions have no global order |
| What happens when a consumer is slow? | Backlog, TTL, rejection, or DLQ depend on the broker | Lag grows; old records may expire under retention |

Do not choose based on labels such as “queues are fast” or “Kafka scales.” First state the required semantics, traffic rate, message size, retention, fan-out, key locality, latency, failure handling, and operational capacity; then compare products.

## 29. A broker has an operational cost

An event broker is the runtime that receives events, stores them in a queue or partitioned stream, and serves consumers. At scale, it commonly runs as a distributed cluster: adding nodes can increase write, read, and storage capacity; replicas help keep data available through node failures; clients can connect to another node; and nodes share load. These are design goals, not unconditional uptime or throughput guarantees. Results depend on replication, acknowledgements, failover, clients, and workload bottlenecks. The book’s reference to hundreds of thousands of reads or writes per second describes a capability target, not a universal SLA.

The cluster and its clients need provisioning, quotas, access control, schema and message inspection, throughput and lag monitoring, storage alerts, disaster recovery, and supported client libraries. Broker selection also involves event/schema browsing tools, product maturity, community support, production adoption, and the availability of people who know how to operate it. A hosted service can reduce server management but add provider dependency, network limits, or storage-based charges; check whether the provider handles monitoring, scaling, disaster recovery, replication, and multi-zone deployment.

Tiered storage can move older segments from fast local disks or serving nodes to cheaper tiers such as Amazon S3, Google Cloud Storage, or Azure Storage, with different retrieval latency. These are examples in the book, not a requirement to choose a particular provider. Check whether the broker moves data between tiers automatically, whether usage can drive that movement, and whether consumers can read seamlessly from every tier. Clients and frameworks must fit the team’s languages and processing model, or the team must account for the cost of building and maintaining its own clients. If every team runs a separate cluster and deployment method, tools fragment; if everything is centralized, the platform team can become a bottleneck.

The microservice tax includes financial, staffing, and opportunity costs for managing and operating the broker, container-management system, release pipeline, monitoring, and logging. An organization can pay centrally for a shared platform with consistent workflows and room to scale, or let each team build its own and accept duplicated solutions, fragmented tooling, and difficult maintenance. For a small workload or an unclear domain, a modular monolith may be more appropriate than a large event-driven platform; a larger organization should include the cost of building and maintaining the platform in its long-term roadmap. At the start of p.55, the book observes that open-source/hosted services and integrations among container managers, brokers, and common tools were reducing this tax, while still requiring an upfront organizational investment. That is an observation from the book’s publication era, not a current market forecast. Containers, virtual machines, and orchestration do not replace retention, acknowledgements, or replay; see [Compute Provisioning and Container Orchestration](/en/notes/messaging/event-platform-tooling-and-deployment/).

## 30. Follow one `PaymentCaptured` event to three systems

**Input:** a producer emits `PaymentCaptured` with `eventId=E-901`, `orderId=O-81`, an amount, and a timestamp. Billing, Analytics, and Notifications all need it. These identifiers and values are synthetic teaching data.

| Step | Work queue | Pub/sub fan-out | Durable log |
|---|---|---|---|
| Publish | Add one job to the queue | Publish to each subscription | Append a record to a topic/partition |
| Recipient | One worker in the queue group | Each subscription reads its own copy | Each consumer group keeps its own offset |
| After processing | Worker acknowledges; policy may remove the job | Each subscription advances independently | Group commits its position; log retains data by policy |
| Billing offline | Queue buffers if its policy allows | Billing has its own backlog | Billing’s offset stays put while records remain retained |
| Analytics added later | Sees only messages still in the queue or separately copied | Can create a new subscription if the system supports retention | Can read from an offset that is still available |

In all three models, the event is still one fact. A broker does not make Billing and Analytics both read when they share one queue for load balancing. Consumers also need to handle duplicates when acknowledgements or offsets and side effects do not share an atomic boundary.

## 31. Change one condition: Analytics stops reading for six hours

Suppose the log retains data for 48 hours, with time and size limits, and Analytics is stopped for six hours while Billing continues. With fan-out, Billing advances on its subscription. With a log, Analytics keeps its older offset as new records are appended.

When Analytics restarts, it can continue if its old offset is still within retention. If the backlog exceeds the storage policy or the broker has already removed the required segment, Analytics must rebuild from a snapshot, warehouse, or another source. A queue is safe only while its backlog remains within its size or TTL limits. So, does one consumer reading make another independent consumer lose data? **No, when they have separate subscriptions or offsets.** But retention can still expire records for all subscribers.

## 32. What the later stream-processing notes will cover


Stream processing covers several kinds of work. **Complex event processing (CEP)** keeps long-lived pattern queries in state, checks each new event for a sequence or combination, and emits a complex event when it finds a match. It resembles a search expression that runs continuously rather than a short query sent to a table. **Stream analytics** more often aggregates many events into rates, rolling averages, or comparisons between time intervals. Probabilistic algorithms such as Bloom filters, HyperLogLog, and percentile estimators can trade some precision for lower memory use, but stream processing is not inherently approximate or lossy.

**Materialized-view maintenance** uses a change stream to update a cache, search index, warehouse, or aggregate table. A view based on event sourcing may need all the history required to reconstruct its state; a short time window is usually insufficient unless older events have been replaced by compacted current state. A full `REFRESH MATERIALIZED VIEW`-style recomputation can do unnecessary work and remain stale until its next refresh; for suitable queries, incremental view maintenance recomputes only the affected part. The [materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) note explains inserts, updates, deletes, joins, and limits of the calculations.

**Searching a stream** reverses the familiar search-index direction: instead of indexing documents first and querying them later, a system keeps long-lived queries and tests each incoming document against them. Testing every document against every query can be slow, so indexing both queries and documents can narrow the candidates. This differs from updating a search index from CDC.

Actor frameworks and RPC also pass messages, but are not synonymous with stream processors. Actors primarily organize concurrency and execution of communicating modules; stream processing primarily manages data flows. Actor messages are often ephemeral and one-to-one, and actors can form cycles; event logs are durable and multi-subscriber, while stream pipelines are usually graphs of transformations with explicit inputs and outputs. An actor framework can still process a stream, but delivery after a crash requires retries or another guarantee if the framework does not provide it.

The deeper notes keep these boundaries separate: [batch and stream](/en/notes/messaging/batch-stream-models-and-data-integration/), [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/), [processing frameworks and checkpoints](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/), and [replay and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/). Queues, fan-out, event logs, CDC, schemas, and processing guarantees are not synonyms; when reading a diagram, follow the task, state, and failure boundary of each arrow.

The chapter also leads into [windows and aggregation](/en/notes/messaging/windows-aggregation-and-late-results/), [stream joins, enrichment, and state](/en/notes/messaging/stream-joins-enrichment-and-state/), and [state stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/). They answer how to group events over time, join streams or reference data, and recover state when a long-running job fails.

## 33. From scattered connections to a shared data pipeline

Kafka Guide describes a historical setting in which metrics, logs, activity tracking, and analytics used separate systems, formats, and batch intervals. A shared broker aimed to separate producers from consumers, store messages durably, support multiple consumers, and scale through partitions.

The first-edition foreword traces Kafka’s origin at LinkedIn: databases already handled storing and looking up data, but the infrastructure still lacked a good way to handle a continuous flow. The second-edition foreword broadens the setting to a company with many applications, microservices, databases, SaaS services, and analytics platforms that need to work together in real time. Both forewords put streams at the center of connecting systems instead of making each producer know each consumer.

The authors call Kafka a **streaming platform** because it combines three jobs over streams: publish/subscribe to connect producers and consumers, store records so consumers can read at their own pace, and process streams to produce derived streams or datasets. The foreword describes Kafka data as replicated and persistent; in a real system, durability depends on replication, acknowledgements, failure domains, and retention settings. A successful send therefore does not mean a record is kept forever, and storing a record does not by itself guarantee that a calculation or side effect runs exactly once. The [Kafka replication, ISR, and acknowledgement](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) and [Kafka brokers, logs, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) notes explain those conditions.

Each comparison highlights a different aspect. Messaging systems also provide publish/subscribe; the foreword emphasizes Kafka’s combination of distribution with durable log storage and stream processing. That is a difference in the model, not a promise to retain every record forever or execute every side effect exactly once. Hadoop is also distributed and processes large datasets; the authors offer “real-time Hadoop” as one lens for Kafka, but Hadoop commonly runs batch jobs over collected files while Kafka targets continuous streams and low latency. The two approaches can coexist because they serve different rhythms and workloads. Traditional ETL extracts data from a source system and loads it into a destination; the book’s lens puts the event stream at the center so connectors and custom applications can read the same stream to move data or create new behavior. These comparisons explain roles; they are not absolute boundaries or proof that other technologies cannot support real-time work.

Putting streams at the center requires a shift if we are used to request/response applications and relational databases, where we tend to look at the current state in a table. Instead of asking only “what is the current record?”, an application can follow “what just happened?” and react as an event arrives. When business events keep occurring, reacting as they happen can power core workflows and update customer experiences instead of waiting for data to be collected for a report. The authors argue that these flows are as central to a modern company as cash flows are in a financial statement. The combination of publish/subscribe, stream storage, and continuous processing is what makes the streaming-platform idea; a broker that only hands off messages does not provide all three roles.

Figure 1-9 draws Kafka as a shared circulation path between many data sources and users. Metrics, logs, transactions, and IoT data can enter; online applications, stream processors, and batch analytics can read from it or publish results back. A producer therefore does not need to know exactly which applications use its data or how many consumers exist. Adding a consumer usually does not force every producer to change. The figure describes a data pipeline; it does not imply that every stream has the same schema, retention, latency, or tolerance for loss.

Kafka Connect and Kafka Streams are introduced as APIs and libraries for building integration and stream-processing applications. They are not a complete runtime such as YARN. Connect focuses on moving data between Kafka and source or sink systems; Streams supplies a library for continuous transformations. Connector operations, deployment, and stream-processor state belong in specialist notes; Figure 1-9 simply places them in the wider data ecosystem.

The Chapter 1 examples show one broker serving different purposes. Activity tracking sends user actions to reports, search systems, or analytical models. A centralized messaging application can standardize notification formatting, combine several messages into one delivery, and apply user preferences. Metrics and logs can feed near-real-time alerting while remaining available for longer-term analysis. With a commit log, database changes can be published as a stream so other systems update a replica or consolidate changes. These examples do not erase the difference between a command, a fact, a metric, and a changelog; each still needs an appropriate contract, key, retention policy, and recovery path.

The book uses “stream processing” in two senses that should be separated. Broadly, any application that processes Kafka messages could be called stream processing. In the Use Cases section, the authors often mean the narrower case: a continuously running application that computes, repartitions, or combines data, similar to map/reduce but responding as data arrives instead of waiting for a large batch. Hadoop is the contrasting example for offline processing. The notes on [batch and stream](/en/notes/messaging/batch-stream-models-and-data-integration/), [windows and aggregation](/en/notes/messaging/windows-aggregation-and-late-results/), [stream joins](/en/notes/messaging/stream-joins-enrichment-and-state/), and [checkpoints](/en/notes/messaging/state-stores-checkpoints-and-recovery/) explain the time, state, and recovery boundaries in more depth.

The second-edition foreword lists areas in which the product had expanded by the book’s publication: connectors and stream processing, an Admin API, MirrorMaker 2, a Raft-based controller architecture, tiered storage, and authentication, authorization, and encryption options. This is the book’s product context, not a guarantee about every current version or configuration; the specialist Kafka notes explain the relevant mechanisms and trade-offs.

The foreword also compares Kafka’s deployment and use between editions. The authors describe most installations around the first edition as running in data centers with traditional deployment scripts; ETL and messaging were common use cases, while stream processing was still emerging. By the second edition, they describe most installations as running in the cloud, with many on Kubernetes. ETL and messaging remained, alongside event-driven microservices, real-time stream processing, IoT, and machine-learning pipelines. The book illustrates industry-specific uses with insurance-claims processing, trading systems in banks, real-time gameplay, and personalization in video games and streaming services. These are publication-era observations and examples, not a current adoption measure or a recommendation that every workload should use Kafka or Kubernetes.

The two forewords also give different adoption estimates from their respective publication periods: the first-edition foreword says Kafka was used by tens of thousands of organizations and more than one-third of Fortune 500 companies; the second recalls an estimate of about 30% for the first edition and claims more than 70% by the second edition. These are attributed claims from separate forewords, not a consistent, independently verified time series or current statistics.

The LinkedIn origin story explains why these streams were brought together. Monitoring at the time relied heavily on polling, long measurement intervals, and inconsistent metric names; activity tracking used periodic requests and hourly XML batches. Schema changes required coordination across systems, parsing was costly, and the data arrived too late for alerting. The two services had related data but different processing rhythms and formats, so a single dedicated backend did not serve both well. Trials with existing message brokers had scale and stability limits in their deployment. This is the history described by the book, not a current evaluation of those products.

The first-edition foreword adds examples of Kafka moving from internal social-network infrastructure into industry-scale use: retailers reshaping processes around continuous streams, car companies collecting real-time data from connected cars, and banks rethinking processes and systems around Kafka. The authors use these examples to show how streams can feed core applications; they do not establish Kafka as the right choice for every organization.

The Kafka team’s design goals provide a useful lens for the chapters that follow: decouple producers and consumers with a push/pull model; persist messages so multiple consumers can read them; provide high throughput; and scale as data grows. Kafka combines a familiar publish/subscribe interface with append-only log storage. These goals explain the design choices; they do not guarantee a specific throughput or latency without a workload, configuration, and hardware context.

The chapter also records open-source milestones, the founders’ names, commercial companies, and scale figures from the book’s publication period. Those details help explain the project’s history but are not knowledge needed to choose or operate Kafka today. The [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/) note keeps product history separate and distinguishes replication within a cluster from copying between clusters.

## 34. Summary: subscriber state defines delivery behavior


- A queue usually tracks unacknowledged jobs and shares work among workers; redelivery can produce duplicates.
- Pub/sub lets independent subscribers read the same kind of data; workers within one subscription can still share load.
- A durable log appends records in partition order; consumers keep independent offsets and can replay within retention.
- A partition and its key determine routing and the scope of ordering; a multi-partition topic has no global order by default.
- Retention, compaction, acknowledgement, and offset are different mechanisms; a durable log is not automatically permanent history.
- Backlog, lag, DLQ, buffer capacity, replicas, tooling, and ownership are all part of the design and operating decision.

The chapter also connects durable logs to processing above them: a stream–stream join finds related events within a time interval; a stream–table join enriches events from current state maintained by a changelog; and a table–table join maintains a materialized view as either table changes. When a pipeline has state, replay and recovery must preserve the relationship among input, state, and output. The notes on [windows](/en/notes/messaging/windows-aggregation-and-late-results/), [stream joins](/en/notes/messaging/stream-joins-enrichment-and-state/), [checkpoints](/en/notes/messaging/state-stores-checkpoints-and-recovery/), and [correctness/exactly-once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) explain each boundary further.

## 35. Further reading and source scope

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 2, PDF pp. 39–56: topology, event types, keys, table-stream duality, brokers, queue/log consumer modes, retention, replay, and operations.
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd edition, Chapter 12, PDF pp. 511–562: event streams, messaging, log-based brokers, CDC, immutability, stream processing, time, joins, and fault tolerance. This note uses pp.511–526 for queue/log foundations, replay, and the log/database connection; CDC from p.527 onward and detailed processing are linked to specialist notes.
- Gwen Shapira et al., *Kafka: The Definitive Guide*, 2nd edition, the second- and first-edition forewords, PDF pp. 7–13, and Chapter 1, PDF pp. 22–47: data in motion, the streaming-platform model, pub/sub, topics, partitions, producers/consumers, retention, use cases, and Kafka’s origins.
- [Messages, commands, events, and contracts](/en/notes/messaging/messages-commands-events-and-contracts/) explains payload meaning and contracts.
- [Outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains how to record state and the intent to publish in one transaction.

The throughput, outage duration, and retention values in the example are teaching assumptions. For a real system, replace them with measured traffic, capacity, replay window, latency target, and failure model.
