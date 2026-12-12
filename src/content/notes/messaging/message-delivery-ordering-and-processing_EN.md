---
title: "Message delivery, ordering, and completed processing"
category: "Messaging"
tags: ["messaging", "delivery-semantics", "ordering", "consumer", "reliability"]
description: "Follow a message from the log to its side effect and checkpoint to understand at-most-once, at-least-once, per-key order, crash windows, and recovery."
updated: 2026-11-18
translationKey: "messaging/message-delivery-ordering-and-processing"
draft: false
---

A consumer receives an **OrderPaid** event and records the payment in an accounting system. The database has committed the transaction, but the process stops before the consumer records its position in the broker. On restart, the consumer reads the event again. Inserting another payment would charge the customer twice; committing the checkpoint too early creates the opposite failure: the consumer may stop before creating the payment, then skip the event on restart.

To reason about this case, separate three activities that are often collapsed into “processing a message”: the broker delivers a record, the application creates a business effect, and the application records progress so it knows where to resume. The order of these activities determines whether work can be lost or repeated. [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) explains how brokers store and distribute records; this note follows the processing boundary, ordering, retries, and recovery.

## 1. One message crosses several boundaries

We will use a synthetic record: **PaymentCaptured**, **eventId = E-901**, **orderId = O-81**, amount **42.00**. Billing receives it and needs to store one transaction row; afterward, the consumer records a checkpoint so the broker knows which position has been processed.

Those operations live in two different systems: the transaction row is in Billing’s database, while the checkpoint is in the broker. Unless one transaction spans both, we cannot assume they succeed or fail together. Every transition from one boundary to the next leaves a window in which the process can crash.

## 2. Delivery does not mean processing is complete

**Delivery** describes a record being made available to a consumer. **Processing** describes what the application does after receiving it: validate data, calculate a result, write a database, call another service, or publish another record. A **checkpoint** stores progress so the next run can resume.

A consumer may have received a record but done nothing; calculated a result but not saved it; saved the result but not checkpointed; or checkpointed before the result became durable. So “the broker delivered it successfully” describes only one segment of the flow. It does not prove that the business effect completed.

## 3. Name the states before analyzing a crash

In this example, track four milestones:

| Symbol | State |
|---|---|
| `R` | The consumer read record **E-901** |
| `E` | The business effect is durable in the database |
| `C` | The checkpoint advanced past the record |
| `A` | The application received confirmation for the checkpoint |

`E` and `C` belong to separate storage systems. The consumer may not know whether a checkpoint write succeeded when the connection breaks: the broker may have stored it and lost the response, or it may not have stored it. When the outcome is unknown, the consumer must inspect progress or use a safe retry mechanism; it should not assume that a timeout proves the operation failed.

## 4. One crash can lose work or repeat it

Consider two operation orders:

| Operation order | If the process stops between the steps | Result on restart |
|---|---|---|
| Write `C`, then create `E` | The checkpoint passed the record, but the effect did not happen | The record is skipped; the payment may be lost |
| Create `E`, then write `C` | The effect happened, but the checkpoint is still old | The record is read again; the payment may be duplicated |

No sequential placement of these two operations removes both crash windows. The first order favors avoiding repeats but may lose work; the second favors avoiding silent skips but accepts reprocessing. To tolerate reprocessing without repeating the effect, the system needs either a shared transaction boundary or a side effect that can recognize a duplicate.

## 5. At-most-once chooses to avoid repeated processing

With **at-most-once** processing, the consumer writes its checkpoint before performing the effect. If the checkpoint succeeds and the process stops before saving the transaction, the next run skips the record. An event may produce no business result at all.

This can fit cases where losing some processing is acceptable, such as a metric that can be reconstructed from newer samples. It does not fit a payment merely because “duplicates are bad”: a payment that is never recorded is still a violation of the original requirement.

## 6. At-least-once chooses to avoid skipping work and accepts redelivery

With **at-least-once** processing, the consumer advances its checkpoint only after the effect is confirmed. If the process stops after the database write but before the checkpoint, the broker delivers the record again. The consumer gets another chance to complete the work, but it must account for the possibility that the earlier effect succeeded.

This is a common choice when records must not be silently skipped and the consumer can tolerate redelivery. “At least once” means a record can be processed one or more times along the retry path. It does not mean each attempt is guaranteed to finish, nor does it protect an external payment API from being called twice.

## 7. Exactly-once must name the boundary it covers

The name **exactly-once** can make it sound as though the whole system creates one effect. But a broker can only coordinate state within the boundary it manages, or within a specific supported transaction. Kafka transactions can coordinate reading offsets and writing output records in Kafka; they do not automatically include an accounting database or an external payment gateway.

Ask: exactly once for which output record, which offset, inside which transaction, and for which system’s side effect? The [outbox and publication boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains why business state and the intent to publish need a durable boundary; a later inbox and idempotency note will go deeper on protecting local effects when a consumer receives a duplicate.

## 8. Side effects make the boundary matter

A pure transformation such as uppercasing text can run again without making an external system receive another payment. Sending email, reducing inventory, creating an invoice, or calling a payment API is a **side effect**: each run can leave another trace outside the consumer.

To tolerate redelivery, a system often uses a stable business identifier, such as **eventId**, and stores it with the effect in one database transaction. When the record returns, the consumer looks up the identifier already processed and avoids creating the effect again. If the side effect lives in an external API, check whether that API supports an idempotency key; recording **eventId** in a separate database cannot undo a call that already succeeded elsewhere.

## 9. Reliability is a property of the entire path

A record can be lost before the broker confirms it, removed with a failed replica, skipped by a consumer that checkpoints too early, or delivered again after its effect has happened. Reliability therefore depends on the producer, broker, replicas, configuration, consumer, checkpoint, and side-effect store.

A good broker configuration cannot rescue a producer that ignored a failed response; a producer retry cannot rescue a consumer that committed before saving its result; and a correct checkpoint cannot help if retention has removed the record that must be replayed. Each boundary must reflect the requirements for loss, duplicate effects, latency, and availability.

## 10. Replication helps the broker survive replica failures

Kafka stores a partition on a leader and may keep additional replicas. In the model used by the book, replicas that are keeping up form the **in-sync replica set**, or ISR. Replication can let another broker continue when the leader’s machine fails, but the replica count alone does not say how many copies the producer waited for before success.

A larger replication factor generally increases the chance that a usable copy remains, while consuming more disk and network bandwidth. Replica placement also matters: several copies in one failure domain do not protect well against an outage that affects the entire domain. A dedicated Kafka note on replication and acknowledgements will cover partitioning, elections, and ISR in more detail.

## 11. Clean and unclean leader election trade different risks

If a leader fails, a replica that is keeping up is generally a better candidate to take over. **Unclean leader election** permits a replica outside the ISR to become leader in some situations. That replica may lack the tail written by the former leader, so a record a consumer had seen may no longer exist in the new history.

Allowing a lagging replica to lead can restore service sooner; requiring a clean election prioritizes data consistency but may leave the partition unavailable temporarily. If the old leader accepted records that the elected replica lacks, consumers may have seen two different histories; when the old replica rejoins, its divergent tail can be truncated. This is a choice between availability and the risk of losing the lagging tail, not a free “safe” switch. The precise behavior depends on Kafka version and configuration; [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) shows a concrete offset trace.

## 12. Minimum ISR sets a condition for new writes

**min.insync.replicas** sets a minimum number of in-sync replicas required for a write to be accepted under certain producer and broker configurations. If the ISR falls below that threshold, the producer can receive an error instead of an acknowledgement for a write that currently has too few copies.

A higher threshold can reduce the number of surviving replicas under which the system continues accepting writes; in return, failures involving multiple brokers can stop writes sooner. For RF=3 and min ISR=2, a producer using `acks=all` can still write with at least two ISR members; Kafka rejects new writes when only one remains, while consumers can continue reading existing data. Kafka 4.4 defaults `min.insync.replicas` to 1, so RF=3 does not itself require two ISR members for writes. This setting only has an effect together with the required acknowledgement level; by itself it does not guarantee write durability. Treat it as a condition in a fault-tolerance design, not proof that every record survives every failure. [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explains ELR and effective configuration.

## 13. Replicating to brokers and flushing to disk are separate boundaries

Waiting for one or more replicas to acknowledge is one condition; whether data has been flushed from the operating system’s page cache to the storage device is another. The Kafka book describes logs written through operating-system mechanisms and flushed according to configured policy. “Acknowledged by replicas” should not be interpreted as “physically durable on every disk.”

Conversely, making every operation wait for a physical flush can increase latency and reduce throughput. A real durability model needs to account for brokers, page cache, devices, power failure, replication, and recovery policy. Kafka-specific details should be checked against official documentation for the version of the cluster being operated.

## 14. A producer acknowledgement only covers what the producer waited for

A producer sends a record and waits for a chosen level of acknowledgement. With `acks=0`, it only knows that it put the request on the network; it does not know whether a broker received the record. With `acks=1`, the leader may respond after its local append and before a follower copies the record; a failure at that moment can remove an acknowledged record from the surviving history. With `acks=all`, the producer waits for every replica in the current ISR, but min ISR and leader-election policy still matter. Even producer success does not prove that a consumer has seen the record: visibility also depends on replication and the high watermark. [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explores these boundaries further.

The second edition of *Kafka: The Definitive Guide* explains acknowledgement levels as they applied to its Kafka version. Configurations and defaults change over time; do not treat a historical example in the book as a current deployment recommendation without checking documentation for the cluster version in use. The key question is who the producer actually waited for, not just whether “send succeeded.”

## 15. Producer retries need the right error class and a final handling path

If the broker stores a record but the acknowledgement is lost, the producer sees a timeout and cannot tell whether the first write succeeded. A retry may recover from a transient failure, but it may also create a duplicate if the broker wrote the record and the producer never received confirmation. Classify the error before resending: `LEADER_NOT_AVAILABLE` in the book’s example may disappear after a new leader is elected; `INVALID_CONFIG` needs a configuration change, not another retry.

The producer can retry errors it considers transient. Errors that a resend cannot fix—such as serialization, authorization, or an oversized record—and an expired delivery deadline must be surfaced to the application. The application can stop, repair and resend, persist the failure for later work, or apply backpressure according to its business requirements; repeating the same invalid operation does not make the data valid. The [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) note covers retry deadlines and idempotence; a timeout before the producer accepts a record into its buffer has a separate boundary covered in [producer batching and callbacks](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 16. A committed Kafka record and a committed offset are different things

Kafka uses “commit” for two boundaries. A **record committed in a partition** has passed the replication boundary that makes it available to ordinary consumers. A **consumer group’s committed offset** is a checkpoint that says where the group wants to resume. Committing an offset does not confirm that a database stored the business result; see [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) for the replication and visibility boundary.

A consumer’s read position is progress in the current session; the committed offset is progress saved on the broker. Each group has its own checkpoint for each partition: members with the same `group.id` share partitions, while another group can read the same topic with independent progress. If no valid offset exists, `auto.offset.reset` chooses a starting point such as `earliest` or `latest`; that is an initial-position rule, not proof that a record was processed. The [polling, position, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) note explains the APIs and exact commit semantics.

## 17. Commit only the position after a continuously completed prefix

Consumers often receive records in batches. Suppose a batch contains offsets 20, 21, and 22; processing 20 is complete, 21 is retrying, and 22 has finished. Even though 22 finished first, the checkpoint must not skip 21. With these consecutive example offsets, the safe next position is still 21; only after 21 finishes can the consumer commit 23.

A checkpoint represents the **next position to read**, not the last offset received. When processing concurrently, track completion separately for each partition and advance only through its completed prefix. Kafka offsets are not always contiguous, so production code should use the next position provided by the consumer/API instead of always adding one; [polling, position, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) covers the APIs and edge cases.

## 18. Auto and manual commits put responsibility in different places

`enable.auto.commit` asks the client to save progress periodically; in Kafka 4.4’s Java consumer configuration, it is enabled by default and `auto.commit.interval.ms` defaults to five seconds. That timer does not tell Kafka whether a database or external API has finished. Auto-commit fits when the application finishes each batch within its poll loop and does not retain unfinished asynchronous work; if it keeps polling while earlier workers are still running, the checkpoint may pass an incomplete side effect.

A manual commit lets the application choose a checkpoint after successful processing. Committing every record narrows what may need replay but adds requests and latency; committing in batches reduces overhead, but a crash may replay all work completed after the last checkpoint. Either way, commit only through the safe prefix for each partition.

If no valid checkpoint exists, `auto.offset.reset=earliest` usually reads more data again and may repeat effects; `latest` reduces replay but may skip older records waiting in the log. These choices apply only when an offset is missing or outside the log’s range. For asynchronous work, important side effects, or state carried across polls, manage commits explicitly and coordinate the checkpoint with the state’s persistence. Kafka transactions can combine Kafka output with input offsets inside Kafka; they do not enlist a database or HTTP call automatically. The [polling, position, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) note covers `commitSync`, `commitAsync`, and per-partition commits.

## 19. A rebalance transfers partition ownership but does not undo in-flight work

When a group gains or loses a member, a partition may be revoked and assigned to another consumer. A consumer about to lose a partition should stop taking new work, commit the completed prefix if there is still time, and clear or persist state tied to that partition. A record still being processed does not become complete merely because the revoke callback ran.

An old worker may finish a side effect after the partition has been assigned to a new worker. A rebalance does not roll back a database, so replay needs idempotency or a guard against stale writes; the application must also cancel or await old work within a defined limit. Assignment and callback lifecycle are covered in [consumer groups and rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

If a record needs a retry, the consumer can pause its partition and retain it for another attempt without letting later records pass it, or route it to a retry topic and continue the main stream. A retry topic changes observed order and needs its own replay, version, or idempotency rules, covered in [retries, poison messages, and dead-letter flows](/en/notes/messaging/retries-poison-messages-and-dead-letter-flows/). For stateful processing across polls, commit only after the state needed for recovery has also been saved under a consistent protocol.

## 20. A log preserves order within one partition

Records in a partition have sequential positions, and a consumer reads them in log order. A topic with several partitions has a separate ordered sequence in each partition. There is no inherent before-and-after relationship between a record in partition A and one in partition B.

So a multi-partition topic does not create a global order by itself. If the business requirement says only “updates for the same order must be applied in sequence,” we can group those updates under one key and partition instead of forcing every order in the system through a single partition. The log-order guarantee applies within one partition; if several batches are in flight and producer idempotence is disabled, a retry can change order. Current Kafka producers enable idempotence by default when configurations do not conflict; see [producer retries and ordering](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/).

## 21. A key keeps updates for one entity close together

Producers often choose a key from the entity whose order must be preserved, such as **orderId**. With a stable partitioner and configuration, records with the same key go to the same partition; one consumer in the group then processes that partition in log order.

A key does not serialize side effects if the application sends records to multiple workers that finish out of order. It also does not guarantee that one entity is processed sequentially across several independent systems. Each layer after the broker must preserve order if the business requires it.

## 22. Global order has a scaling cost

To give every record one total order, they need to pass through a shared serialization point, often one partition or one coordinator. This reduces consumer parallelism and can make that partition a throughput limit.

Before requiring global order, ask which two events would actually conflict if reordered. If only operations on the same account need serialization, a key by account often preserves parallelism across other accounts. If a transaction depends on ordering across multiple keys, more coordination is needed; one key cannot represent every business relationship at once.

## 23. Changing the key or partition count can change an entity’s route

If a producer changes how it builds keys or which partitioner it uses, an entity may be routed elsewhere. Increasing the partition count can also map a key to a new partition with a hash-based partitioner. Old records remain in the previous partition while new records go to another; each partition is ordered correctly, but the entity no longer has one shared sequence.

If order across a partition change matters, plan the transition: pause or isolate writes, drain old records, use epochs or sequence numbers to detect order, or make state version-aware. Do not assume that a broker capacity change affects performance only.

## 24. A stream-processing topology is a chain of operations with boundaries

A processor can read a stream, filter records, change keys or values, branch, merge, or publish results. Each step changes the number of records, their schema, key, or observable order. Drawing the topology helps us ask which output was durably written before which checkpoint, and which step will run again after a crash.

In Chapter 5 of *Building Event-Driven Microservices*, the topology begins at `processEvent`: the entry point where the application applies business logic and decides whether to emit output. From there, a processor can compose filters, routers, transforms, materializations, aggregations, and other steps into a processing flow for its bounded context. This is the **stream-sourced** model; the book leaves request-response input to a later chapter.

The book’s example creates a consumer and producer, polls one event, calls `processEvent`, writes any required output, and then commits the offset. That example is **at-least-once**: if the output was written but the process stops before committing the offset, the input may be processed again after restart. Writing output before committing does not create a transaction that includes side effects in systems outside the broker; identify the transaction and idempotency boundaries separately, as the earlier sections explain.

This is not an API tutorial for one library. We use Chapter 5’s concepts to understand why changing keys, merging streams, and assigning partitions affect correctness and parallelism.

## 25. A transform may emit no record or several records

A transform processes one event and may emit no event, one event, or several. A **filter** retains or discards its input, so it emits at most one output. A **map** changes the key, value, or both and emits exactly one output; if it changes the key, repartitioning may be needed when a later stage requires events with the same key to share a partition. **MapValue** changes only the value, preserves the key, and emits exactly one output, so that operation alone does not require repartitioning. A custom transform can apply custom logic, look up state, or communicate synchronously with another system.

If a record is filtered, there is no output record to compare. If a transform emits several outputs and stops before checkpointing, a later run may emit some or all of them again, depending on the state boundary. For side effects outside Kafka, examine the transaction and idempotency boundary instead of counting records alone.

Figure 5-1 shows two successive transforms over three records: A has value `11.1`, B has `9.9`, and C has `13.5`. The filter keeps values at least `10.0`, so B stops at the first stage; the next stage removes the decimal point, producing A=`11` and C=`13`. Following each stage makes it clear how a topology can reduce the number of events while changing only the values of those that remain.

## 26. Branching routes data; merging requires a shared contract

**Branching** applies a condition to an event and routes output by properties such as country, time zone, origin, or product. An event may go to the matching branch; some topologies may also publish results to multiple streams. The book’s example sends a record that failed processing to a dead-letter stream instead of silently dropping it. That is the routing mechanism; retry policy, DLQ ownership, and repair/replay procedures need separate design in the [retry and dead-letter flows note](/en/notes/messaging/retries-poison-messages-and-dead-letter-flows/).

**Merging** brings events from several streams into one output stream. Merging is usually unnecessary merely to let a microservice read several sources: it can consume each stream required by its business logic. If the streams truly need to be merged, define a unified schema with meaning in the combined domain. If their events do not belong to one model, keeping the streams separate and redesigning the topology is clearer than hiding the difference behind one connection.

## 27. Repartitioning changes how records are grouped

Repartitioning creates a new stream with one or more changes: a different **partition count** to increase parallelism or match a stream that must be copartitioned; a different **key** to place events for the same entity together; or a different **partitioner** to change how partitions are selected. A partitioner usually maps a key deterministically, often with a hash, so the same key goes to the same partition under the same configuration.

The book’s example takes `userId` from the value of a user-activity event, makes it the key, and produces a new stream. A consumer can then read one partition to build a user’s state instead of gathering data from several places. This locality lets stateful processors scale by user. Repartitioning must transfer and write the new stream, so it adds network and I/O costs and another processing boundary.

Changing the partition key can change an entity’s observed order, as described in section 23. Before adding a repartition step, state which invariant matters: per-entity order, co-location for a join, or throughput. A design may have to trade among them.

## 28. Copartitioning sends the same key to the same place

**Copartitioning** means repartitioning one stream to have the same partition count and partition-assignment logic as another. The book’s example joins a user-event stream with a user-entity stream by the same `userId`: when corresponding keys and partition distributions match, each instance can join the two streams locally. This is a locality condition for a keyed join or stateful operation, not a promise that both events arrive at the same time.

If two streams have incompatible partition counts or assignment logic, one or both may need repartitioning, or the system must use another join strategy with explicit network and state costs. The assignor must also give corresponding copartitioned partitions to the same instance. The book recommends checking that partition counts are equal and failing early if they are not; discovering a topology mismatch while processing records can become a confusing runtime failure.

## 29. A consumer group assigns partitions to instances

A microservice usually has its own consumer group to track progress across its input streams. When an instance registers with the group, the broker or a client-side coordinator assigns partitions to its members; within one group, a partition has only one consumer owner at a time, while other groups can read independently. The coordinating role depends on the broker: the book contrasts Kafka, where a selected client may act as the group leader/assignor, with Pulsar, where the broker owns assignment coordination. These are architectural examples from the book’s edition, not a claim that every current version or client uses one identical protocol.

When group membership changes, partitions may be revoked and reassigned. Processing is commonly paused during the handoff so the old owner stops before the new consumer starts; this avoids two instances continuing to produce output for one partition. The exact mechanism varies by broker and client, so the application must handle revocation and assignment callbacks rather than assume that rebalancing has no pause.

## 30. Partitions limit parallelism within one group

The partition assignor distributes partitions among instances, usually aiming for balance when the instances are assumed to have equivalent capacity. It must also keep copartitioned partition sets on the same consumer for local joins. A partition-count mismatch in streams that require copartitioning should be detected and reported before processing starts.

If a topic has six partitions and a group has ten consumers, at most six consumers can have partitions to process at that moment; the extra instances do not create more parallel work for this topic. Figure 5-5 adds another limit: when one stream has four partitions and two copartitioned streams have three each, the fourth instance receives only the remaining partition from the first stream; another instance adds no parallelism for that set of partitions. Adding partitions may increase parallelism, but it also changes metadata, storage, and how keys are partitioned.

A slow partition can also make a group lag while other partitions are idle. Measure lag per partition, key distribution, and record cost; the group’s total lag can hide one hot partition.

## 31. An assignment strategy changes balancing and recovery

A primary goal is to distribute partitions evenly when instances have comparable processing capacity; a secondary goal may be to minimize how many partitions move when the group changes. This matters when materialized state is sharded across instances: moving a partition can require local state restoration, and unsynchronized ownership can direct later updates to the wrong shard.

Common strategies make different trade-offs:

- **Round-robin** cycles partitions across consumers; the assignor keeps a separate set for copartitioned streams so they are assigned as matching groups. Adding or removing instances may trigger a rebalance.
- Figure 5-4 shows why copartitioning constraints can make the number of partition groups uneven: C0 receives two groups and C1 one because the round-robin cycle starts and ends at C0. When the group grows to four instances in Figure 5-5, C2 gets the matching P2 partitions and stream A’s P2; C3 gets only stream A’s P3. Once all assignable partitions are used, adding more instances does not increase parallelism.
- **Static assignment** ties partitions to specific consumers. It is useful when an instance has materialized a large volume of state locally, usually in an internal state store, because keeping the owner can avoid moving or rebuilding that state. When a consumer leaves the group, the system may wait for that instance to return; depending on the implementation, partitions may still be reassigned after a designated timeout. Waiting for the owner can slow recovery.
- **Custom assignment** uses external signals or tools—such as current lag—to distribute work for a particular need. The assignment logic then becomes another component to maintain and operate.

In Figure 5-4, stream A has four partitions while two copartitioned streams have three each. With two consumers, matching partitions from the latter streams must stay together; C0 receives two copartitioned sets because the round-robin pass starts and ends there. Figure 5-5 adds two consumers: C2 receives the third set, while C3 receives only the final partition from stream A. No corresponding partition remains for C3 in the two copartitioned streams, and adding another consumer does not increase parallelism.

No strategy guarantees every goal at once: balanced load, little movement, fast recovery, locality, and co-assignment can conflict.

## 32. Stateless and stateful processors recover differently

Recovering a stateless processor is effectively like adding a new instance to the consumer group. The processor has no accumulated state to restore; once partitions are assigned, it can start from the saved offset and establish its stream time without waiting for local-state restoration. External side effects can still repeat: if the effect happened but the checkpoint was not saved, the input may be delivered again.

A stateful processor retains accumulated data such as balances, windows, or join results. A new instance also needs to restore state from a log or checkpoint, or replay enough input. The book reserves stateful processing for Chapter 7; Chapter 5 only establishes the boundary so we do not mistake “partition reassigned” for “state ready.”

## 33. Follow a payment through a crash

Suppose group **billing-v1** reads partition 2 at offset 57. Billing’s database uses **eventId** as a unique key for its transaction row. Initially, **E-901** does not exist; the consumer reads **PaymentCaptured** for order **O-81**, writes the **42.00** transaction, then commits the next offset, 58.

Assumptions: the database transaction commits before the consumer sends its offset; the consumer does not send another charge to an external payment gateway; the record remains within retention; and the group checkpoint is the resume position after restart. These are synthetic teaching data, not a benchmark.

## 34. A crash after the effect but before the checkpoint causes redelivery

Timeline:

| Step | Consumer | Database | Checkpoint |
|---|---|---|---|
| 1 | Reads offset 57 | No **E-901** yet | 57 |
| 2 | Writes transaction **E-901**, commits the transaction | One **42.00** row exists | 57 |
| 3 | Process crashes before committing the offset | The row remains | 57 |
| 4 | A new instance reads offset 57 again | The old row remains | 57 |

If the insert uses a unique **eventId** and treats a duplicate as “already completed,” step 4 does not create a second row; the consumer can advance to offset 58. If every read inserts a new row, the database has two transactions. The broker did what at-least-once permits: redeliver a record whose progress was not committed. Inbox/idempotency protects the side-effect boundary from that repeat.

## 35. Change the order: commit before writing the database

Keep the same record but change the sequence: the consumer commits offset 58, then stops before the database transaction. On restart, the group starts after offset 57. **E-901** is not delivered again, and the database has no transaction.

This is a business loss even though the consumer sees no duplicate. If the record must be processed, committing before the effect is the wrong choice. The lesson is not “always commit afterward” when the side effect cannot tolerate repetition; in that case, use idempotency or a shared transaction where supported.

## 36. Retrying an operation with an unknown outcome requires locating the effect

A producer timeout may occur after the broker appends a record but before its acknowledgement reaches the application. A blind retry can create a duplicate if the producer is not idempotent; not retrying can abandon a send that was never written. Distinguish transient broker failures from serialization, authorization, or record-size errors; resending the same payload does not fix the latter.

After the record reaches Kafka, the consumer has a different failure window: an external side effect may succeed and the process may stop before committing its offset. Looking up an idempotency key, reconciling state, retrying a safe operation, or persisting the failure for later work are different ways to resolve uncertainty, depending on where the effect lives. [Retries and dead-letter flows](/en/notes/messaging/retries-poison-messages-and-dead-letter-flows/) covers quarantine and replay; producer idempotence protects producer retries only, not consumer side effects.

## 37. Validate reliability from configuration through production

Reading configuration cannot show how the system behaves under failure. Validate it in three layers: Kafka/client configuration, the real application, and production data flow. Each layer answers a different question.

**1. Validate configuration in isolation.** Use verifiable producer and consumer tools to send an increasing sequence, see which values the broker acknowledges, what order the consumer reads, how offsets are committed, and how rebalances occur. Exercise the `acks`, retry, `delivery.timeout.ms`, and send-rate settings the application plans to use. Keeping this separate from business logic helps locate a problem in broker/client configuration or application code.

**2. Test the application under failure.** Run integration tests with the application’s real error handler, commit logic, and rebalance listener; introduce broker connection loss, high network latency, a full or slow disk, leader election, and rolling restarts of brokers, consumers, and producers. Kafka uses Trogdor to run workloads and inject faults in test environments; do not run this fault-injection tool against a production cluster. Before each test, write down the expected behavior and compare it with the result: pause duration, missing records, duplicates, order, and checkpoints. The book’s example accepts a short pause and at most 1,000 duplicate values during a rolling consumer restart; that is an application-specific example, not a general Kafka guarantee.

**3. Observe production.** Tests cover only the scenarios selected; they do not replace monitoring producer retries and errors, consumer lag, processing rate, and data age. The [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) note explains the relevant metrics and their interpretation.

## 38. Check your reasoning: the consumer called a payment service

A consumer reads **ChargeRequested**, calls a payment API, and receives a successful response. The process stops before committing the offset. After restart, the record is delivered again. What may happen, and what condition makes retry safe?

**Answer:** If the first call charged the customer but the consumer did not checkpoint, redelivery may call the API a second time. A unique key in the consumer’s own database does not automatically stop the payment gateway from charging again. Retry is safe when the payment API accepts the same stable idempotency key for the same business operation and returns the same result, or when the consumer queries the result and follows another defined protocol. After confirming the effect exists, the consumer can advance its checkpoint.

## 39. Summary and source scope

Reliability does not come from one setting. It emerges from application architecture, producer and consumer API usage, client configuration, topic and broker configuration, and how the system confirms side effects and recovers checkpoints. A stronger setting may reduce one kind of data loss but make writes less available; retries can recover temporary failures but increase replay; stronger replication and storage durability usually consume more resources. Start with the failure model and business consequence the system must withstand, then validate that behavior with tests and production signals.

A useful test has explicit expectations: how long a pause may last, which records may be redelivered, which records must not be lost, and how soon consumers must catch up. Use sequence numbers or event IDs to compare records sent, acknowledged, consumed, and reflected in business results; inspect timestamps when measuring time from creation to processing. Consumer lag measures distance in records; by itself it does not say how long data has waited or whether the business effect is complete.

Chapter 5’s summary treats a stateless processor as a consume–process–produce flow in which each event is handled independently. Transforms put events into forms consumers need; repartitioning places events by a new key and partition count. Streams with the same key, partitioner algorithm, and partition count are copartitioned; the assignor distributes them and coassigns corresponding partitions so one consumer instance can process related data locally. Chapter 6 extends the discussion to choosing an order across partitions, late and out-of-order events, and keeping results consistent between near-real-time processing and replay from the beginning of a stream. Continue with [event ordering and concurrency](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/), [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/), and [deterministic processing and reprocessing](/en/notes/messaging/deterministic-processing-ordering-and-reprocessing/). Chapter 7 examines stateful processing in depth.

The Kafka reliability and delivery material follows Chapter 7 of the second edition of *Kafka: The Definitive Guide*, PDF pp.263–294. The transform, repartition, copartition, assignment, stateless recovery, and chapter summary follow Chapter 5 of *Building Event-Driven Microservices*, PDF pp.97–106. Settings, metrics, and defaults can change by version; the book’s test numbers are application examples, not Kafka guarantees.
Chris Richardson, *Microservices Patterns*, Ch.3 §3.3.6, PDF p.125, uses a consumer failure after the business commit but before acknowledgement to explain at-least-once redelivery. The Kafka offset rules in this note remain grounded in Kafka-specific sources.
