---
title: "Kafka records, topics, partitions, and offsets"
category: "Messaging"
tags: ["kafka", "messaging", "partition", "offset", "event-streaming"]
description: "Trace a record from producer to partition, broker, and consumer to understand key routing, the scope of offsets, and how long a log retains data."
updated: 2026-11-26
translationKey: "messaging/kafka-records-topics-partitions-and-offsets"
draft: false
---

Kafka is often drawn as a pipeline: a producer emits an event, a topic receives it, and a consumer reads it. That picture is useful at first, but it can hide three important questions: **where does the record live**, **which order is guaranteed**, and **where is the consumer in the log**?

We will follow four order events into a topic with two partitions. Each record has a key, the producer routes it to a partition, the log assigns a local offset, and two consumer groups read with separate progress. The numbers are synthetic teaching assumptions, not output from a Kafka cluster.

The note [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) compares message-delivery models. This note goes deeper into Kafka’s record/topic/partition/offset structure; retries and checkpoints are covered in [Message delivery, ordering, and completed processing](/en/notes/messaging/message-delivery-ordering-and-processing/), while schema is covered in [Event encoding and schema evolution](/en/notes/messaging/event-contracts-schemas-and-meaning/).

## 1. Kafka sits between data producers and data users

A web service may emit `OrderPaid`; Billing reconciles money, Search updates status, and Analytics builds reports. If the producer calls each consumer directly, it must know every address, availability window, and protocol. When one consumer is offline, the producer may have to retain a queue and retry itself.

With pub/sub, the producer publishes data across a shared boundary, and consumers subscribe to the data they need. Kafka adds partitioned logs and retention so that a producer does not need a direct connection to every reader. It does not remove responsibility for failure, contracts, or latency; it changes where the components meet.

## 2. Direct connections quickly grow into a web

A connection from one application to one dashboard is enough when there is one source and one destination. Add long-term reports, alerts, storage, and more metric-producing applications, and the number of connections grows. Each application must learn how to send data to multiple destinations; replacing a destination may force source changes.

A broker consolidates the flow and separates senders from the number of subscribers. This is an architectural reason, not proof that every application needs Kafka. For a simple task, a direct call or small queue may be cheaper to operate. Compare the system types in [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/).

## 3. A topic can have independent reader groups

A Kafka topic is not like a queue whose message is immediately removed when one worker receives it. Multiple consumer groups can read the same topic, each with its own progress. Billing may process payments; Analytics can read the same record for reports; a new consumer may start from the beginning if the data is still retained.

Within a consumer group, members divide partitions to share work. Creating a new group creates an independent subscriber. Distinguish “add a worker” from “add a reader group”: the first splits load; the second creates another processing path. [Durable logs and subscriber state](/en/notes/messaging/queues-pubsub-and-durable-logs/) explains the difference further.

## 4. Kafka stores records; it does not understand the value’s meaning

At the broker layer, Kafka mainly stores byte sequences. A record may contain JSON, Avro, Protobuf, text, or a custom format; the broker does not infer that the bytes represent an order, payment state, or date.

This opacity lets producers and consumers use different programming languages. In exchange, they must agree on encoding and data contracts. Do not infer that the broker validated business rules because it accepted a record. [Event encoding and schema evolution](/en/notes/messaging/event-contracts-schemas-and-meaning/) explains how bytes and schemas coexist across versions.

## 5. View a record through its fields and metadata

In a client API, a record is commonly observed through these parts:

| Part | Role |
|---|---|
| Topic | Name of the data feed a producer targets |
| Key | Optional byte sequence, often used to group or choose a partition |
| Value | Record payload; its content is defined by the application |
| Headers | Optional key/value metadata |
| Timestamp | Time attached to the record under the configured timestamp type |
| Partition | Partition receiving the record; the producer may specify it or let a partitioner choose |
| Offset | Record position within the partition after it is written to the log |

A producer typically supplies the topic/key/value and may include a timestamp, headers, or partition. The partition and offset are confirmed in metadata after the write. The current Java APIs show the fields visible to clients in [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) and [ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html); other language APIs may use different names and types.

## 6. A key is not the value and has no automatic business meaning

A key is optional data used for identification or routing; the value contains the content a consumer processes. Both are serialized into bytes. For an order, a key might be `orderId=O-81`, while the value is an `OrderPaid` event containing an amount and time. Kafka does not know that `O-81` is an order ID unless the application defines it that way.

A key is also not necessarily an `eventId`. An `eventId` distinguishes one occurrence of a fact; a partition key chooses where the record goes. Using the same entity ID as the key can group that entity’s changes into one partition, while a separate event ID identifies the occurrence. Choose the key for the ordering and locality invariant consumers need.

## 7. Headers and timestamps do not replace the payload contract

Headers can carry some metadata such as trace context, content type, or a processing version. Do not put important business rules only in headers if consumers need them to understand the fact and the rules are not part of the contract. Middleware can also drop headers when a relay copies only selected fields.

A timestamp may come from the producer or be assigned by the broker according to the topic configuration. In the Java producer API, `CreateTime` uses the record timestamp; `LogAppendTime` replaces it with the broker append time. A timestamp is therefore not automatically “when the business event happened.” Nor does it create a global order across partitions. See the current rules in [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html).

## 8. Batches group records to reduce per-message overhead

Producers commonly group multiple records for the same topic-partition into a batch and send them in one request. A network round trip for every record creates substantial overhead; batching amortizes network and system costs. Batches can also be compressed together to reduce transferred and stored bytes.

A larger batch can improve throughput but may wait longer to collect data, increasing latency for its first record. A smaller batch reduces waiting but creates more requests and overhead. Compression reduces transferred and stored bytes but costs CPU to compress and decompress; the practical benefit depends on the codec and the workload’s bottleneck. Batching is therefore a trade-off among wait time, throughput, CPU, and compression efficiency; producer configuration belongs in the Kafka producer specialist note.

## 9. A topic names a feed; it is not a single file

A topic such as `orders` names a kind of record or feed. Comparing it to a database table or folder is a helpful analogy, but a topic is not necessarily one entity row and does not automatically have a single shared order; it consists of one or more partitions.

Producers write records to a topic; consumers subscribe and read one or more of its partitions. A topic may retain enough history for multiple applications to build their own views, depending on retention. Splitting topics by meaning and owner makes a feed easier to understand; creating hundreds of topics for every query can add operations without improving the contract.

## 10. A partition is an append-only log and a local ordering unit

Each partition is an ordered log: records are appended to its end and consumers read by position. A topic has multiple partitions so logs can be distributed across brokers and multiple consumers in a group can process work in parallel.

A partition is also an ordering boundary and part of the capacity model. If a topic has P partitions, a consumer group usually has at most P useful concurrent assignments for that topic; adding more workers than P does not create more partitions to process. Consumer group and rebalance mechanics belong in the Kafka consumer specialist notes.

## 11. Order in one partition does not create a topic-wide order

If two records are appended to partition 0, their offsets reveal their order in that log. But partition 0 and partition 1 are separate logs. A consumer may read offset 50 in partition 1 before offset 80 in partition 0 without violating Kafka’s ordering guarantee.

If the business requires ordering, name its scope: the entire topic, one order, one account, or another aggregate. Kafka preserves read order within a topic-partition; producer partitioning and concurrent processing after receipt also affect the order of final business effects. A single global sequence through one partition can substantially reduce parallelism.

## 12. A producer chooses a partition before the broker assigns an offset

A producer can specify a partition or let a partitioner choose it. A simple mental model is `hash(key) % partition_count`; changing the partition count can change the mapping. With a key, a partitioner may hash that key so records with the same key go to one partition, preserving locality and per-key order while the mapping remains stable. The exact algorithm depends on the client, version, and partitioner. A custom partitioner can route according to a business rule or ignore keys.

Kafka clients allow a partitioner to use the topic, key/value, and cluster metadata when choosing a partition; this is the [Partitioner API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/Partitioner.html) contract. If a producer specifies a partition directly, that choice can override key-based routing. Document who owns the partition choice and when its rule changes.

## 13. Choosing a key means choosing which records need locality

Suppose every change to an order must remain ordered; `orderId` may be the right key. If every update to an account must be serialized, the key may be `accountId`. Those choices protect different invariants. A customer key can group that customer’s orders, but a very active customer can create a hot partition.

There is no “correct” key without knowing which consumers need data grouped by what. One key cannot guarantee a transaction across multiple entities; a record has one key and cannot automatically co-locate two different aggregates. [Message delivery and ordering](/en/notes/messaging/message-delivery-ordering-and-processing/) explains the cost of ordering and how application processing can break it after records are read.

## 14. A record without a key still needs a distribution rule

If a producer provides no key and specifies no partition, the partitioner still has to choose a partition. The strategy can depend on the client, version, configuration, and batching; some strategies favor distribution, while others keep consecutive records on a partition to build batches efficiently.

Do not assume “no key means round-robin” for every Kafka client. Check the active partitioner, especially when changing a library or version. An unkeyed record can work when ordering by entity is unnecessary; if related facts must be grouped and serialized, missing keys can make that invariant impossible to maintain at the partition layer.

## 15. Adding partitions can change where a key is written

With a hash/modulo partitioner, a key is mapped across the available partitions. When the count changes, the same key may map to a different partition. Old data remains in its original partition; new data for that key may be written elsewhere. Each partition retains its own order, but there is no default sequence joining the two logs.

A change also affects consumer groups, capacity distribution, segment/file counts, and useful parallelism. Before adding partitions, decide whether key history matters, how consumers will rebuild state from two positions, and whether a hot key is actually solved or the bottleneck merely moves. Adding partitions alone does not safely split a hot key.

## 16. A broker receives records and serves part of a log

A Kafka broker is one server in a cluster. A producer uses cluster metadata to locate the broker that owns a partition, sends the record to its leader, and receives write metadata after the broker appends it. Consumers fetch records from partitions they are assigned to read under the cluster/client protocol.

One broker is the leader for a topic-partition at a time, and replicas may exist on other brokers. A topic’s partitions can be distributed across brokers. This helps scaling and recovery but does not turn a topic into one log on one machine. On-disk structures belong in the Kafka broker/log-storage note; replication, ISR, and acknowledgements have their own specialist note.

## 17. Replicas within a cluster are different from multiple partitions

Partitions create independent logs for scaling and local order. Replicas are copies of the same partition on other brokers to protect against broker failure. Adding partitions is not the same as adding replicas; increasing replicas does not create another independent order for consumers.

Producers write to the partition leader; followers update through the replication protocol. Whether a record is considered safe depends on `acks`, ISR, leader election, and cluster state. Seeing “three replicas” does not tell you how many copies confirmed a particular write. A later Kafka replication note will examine that boundary in detail.

## 18. An offset is a record position in one partition

After a record is written to a log, Kafka associates an offset with its position in that partition. An offset is not an `eventId`, a business-created sequence number, a timestamp, or a field in the payload. Clients use offsets to read again or track position; the current record API defines it as the record’s position within its partition ([ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html)).

A common address for a record is `(topic, partition, offset)`. Saying only “offset 100” leaves out essential context: another topic or partition can have a different record at that position. If a topic is deleted and recreated under the same name, the name alone may also fail to identify the same resource forever in every integration.

## 19. Offsets increase through the log but are not a count of visible records

Offsets locate positions in the log, but do not assume two consecutive application records always have adjacent offsets or that the latest offset tells you exactly how many events the consumer received. Transaction markers have offsets but are not returned as application records; `read_committed` consumers also filter records from aborted transactions, so gaps can appear.

Offsets remain useful for location and resuming; a gap does not mean application data was necessarily lost. When calculating lag or inspecting a record, know whether you are comparing a position with the log end, high watermark, or LSO, and which isolation level the consumer uses. Transactional isolation belongs in the reliability note; subtraction of two offsets is not enough to infer application work.

## 20. Consumer progress is stored separately for each partition

A consumer group tracks a position for each partition it reads. Billing may be at offset 81 in partition 0 but only at offset 40 in partition 1; there is no single number that fully describes group progress. Another group reading the same topic has separate positions and may be at the beginning or much farther ahead.

Distinguish the offset of a returned record from the **next offset** the consumer will read. Committing the next offset marks a restart position; it does not prove a business transaction in a database succeeded. Coordination between checkpoints and side effects is covered in [Message delivery and processing](/en/notes/messaging/message-delivery-ordering-and-processing/).

## 21. A group offset does not lock or remove a record from the log

A consumer group commits its position to know where to resume after a restart. The commit does not remove the record or prevent another group from reading it. Kafka retains the log according to the topic’s retention or compaction policy; subscriber progress and log lifecycle are separate mechanisms.

This lets a new consumer start its own read, but only if the required record still exists. If a consumer is stopped longer than the retention period, its committed position may fall before the available log. The consumer must choose how to handle that situation; automatically jumping forward may skip data that has expired.

## 22. Retention determines how long data remains available for replay

A topic may retain records by maximum age, maximum bytes per partition, or another policy. When delete retention reaches its limit, old segments are removed whether a consumer has read them or not. Current Kafka docs describe `retention.ms` and `retention.bytes` in [topic configs](https://kafka.apache.org/44/configuration/topic-configs/); example durations in the book are edition-era illustrations, not permanent defaults.

Retention sets a practical limit for offline consumers, replay, backfills, and investigations. Choose it based on the outage duration to tolerate, write rate, capacity, recovery speed, and other recovery sources. Longer retention also increases storage and the amount of data that needs controls.

## 23. Compaction keeps the latest state, not every event in a full history

A compacted topic often retains the latest value for each key so a consumer can rebuild current state without every older update. A tombstone can represent a deleted key; after compaction and related retention processing, older records for that key may no longer exist.

This is a way to store a smaller state changelog, not proof that every event occurrence remains intact. If you need auditing, an action sequence, or event-by-event replay, a compacted topic may not be enough. The durable-log note compares immutable history with tables and compaction; Kafka storage/cleaner internals will live in a specialist note.

## 24. A timestamp records a time; it does not order partitions

Two records can carry producer timestamps but arrive at different brokers at different times. Clocks can be skewed; events can arrive late; a topic may use broker append time. Within one partition, Kafka reads by append position/offset; it does not reorder the log by timestamp.

If Analytics needs event-time windows, lateness policy, and watermarks, those are stream-processing semantics, not an automatic feature of offsets. Treating timestamps as a global sequence produces wrong results when producers run concurrently or records go to different partitions.

## 25. Replication within a cluster differs from copying across clusters

Replicas keep copies of a partition inside one cluster. To separate data regions, isolate security boundaries, or support cross-datacenter disaster recovery, an organization may copy records to another cluster using an appropriate mechanism. Each cluster has its own topics, partitions, and offsets; a source offset is not necessarily the destination offset.

Chapter 1 describes MirrorMaker as a consumer linked to a producer to move records. That is an edition-era conceptual explanation, not a recommendation for every current deployment. Identify whether the goal is recovery, active-active, migration, or analytics before choosing replication; cross-cluster mechanisms change over time.

## 26. One shared log can support several kinds of work

Activity tracking, logs/metrics, notifications, database changes, and stream processing can all use topics, but they differ in retention, keys, schemas, consumer lag, and the cost of lost data. Kafka provides a shared data path; it does not make every event contract or deadline the same.

One group may read close to real time; another may retain data longer for analysis. A new consumer can rebuild a search index from the log if enough history remains. [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) covers log foundations; separate notes will go deeper into stream processing, CDC, cross-cluster systems, and Kafka internals.

## 27. The LinkedIn problem in the book explains Kafka’s origin

Chapter 1 recounts how LinkedIn then maintained separate systems for monitoring and activity tracking. Polling, hourly batches, inconsistent formats, and many separate connections made it difficult to correlate data and deliver results close to real time. Kafka was developed to bring these flows into a durable pub/sub infrastructure with many producers and consumers and room to scale.

The chapter also records Kafka’s open-source release in 2010, its later move into the Apache project, and the founders’ creation of Confluent. These are historical milestones from the book’s era; its commercial examples do not establish the current state of a product or service. Details about the name and companies do not change how records, logs, or partitions work.

This is the historical context the book uses to explain the design motivation, not current usage data for LinkedIn or a mandatory requirement for every system. The technical lesson is to identify needs for decoupling, replay, multiple subscribers, and throughput, then choose infrastructure proportional to those needs.

## 28. Separate durable concepts from the book’s era-specific setup

The concepts of records, keys, topics, partitions, and offsets remain useful; setup commands, defaults, APIs, and metadata architecture can change. Chapter 1 of the second edition describes history and practices from its publication era. Do not copy an old ZooKeeper-era setup guide verbatim into a current Kafka deployment.

The book records that Jay Kreps, Neha Narkhede, and Jun Rao left LinkedIn in fall 2014 to found Confluent, focused on Kafka development, enterprise support, and training. It also describes Kafka cloud services and Kafka Summit starting in 2016. These are publication-era commercial and community milestones, not a description of current services.

On p.46, Jay Kreps explains that Kafka was named after Franz Kafka because the system was optimized for writing and he liked the writer’s name; he says the connection is not much deeper than that. This is an edition-era naming anecdote, not an architectural claim.

Apache Kafka 4.0 onward supports only KRaft; ZooKeeper mode was removed according to the [official upgrade documentation](https://kafka.apache.org/40/getting-started/upgrade/). Installation and controller/KRaft details belong in specialist notes; here, it is enough to know that cluster metadata architecture does not change the local meaning of an offset.

## 29. Worked example: four events enter two partitions

Suppose topic `orders` has partitions 0 and 1. With an assumed partitioner and configuration, key `O-81` maps to partition 0 and `O-82` to partition 1. Earlier records already exist, so offsets do not start at 0:

| Record | Key | Partition | Offset | Value |
|---|---|---:|---:|---|
| 1 | `O-81` | 0 | 80 | `OrderCreated` |
| 2 | `O-82` | 1 | 130 | `OrderCreated` |
| 3 | `O-81` | 0 | 81 | `OrderAddressChanged` |
| 4 | `O-82` | 1 | 131 | `OrderPaid` |

Both `O-81` records are in partition 0, so the order for that order is visible at offsets 80 then 81. Likewise, `O-82` has two records in partition 1. The table deliberately does not say which record across the partitions happened first; a topic does not create an order across partitions.

## 30. Two groups can be at different positions in the same log

Suppose each group has committed the following **next offsets** for each partition:

| Consumer group | Partition 0: next offset | Partition 1: next offset | Has read through |
|---|---:|---:|---|
| `billing` | 82 | 131 | P0 through 81; P1 through 130 |
| `analytics` | 81 | 132 | P0 through 80; P1 through 131 |

These are four independent positions. `billing` has read both changes to O-81 but not `OrderPaid` for O-82; `analytics` is in the opposite state. A new group does not erase another group’s position, and one group cannot be fully described by a single scalar offset.

## 31. Check your understanding: do offset 100s in two partitions have a global order?

No. `(orders, partition 0, offset 100)` and `(orders, partition 1, offset 100)` are addresses in separate logs. Equal numbers do not reveal which record appeared first, was sent first, or caused the other.

If the business needs an order across partitions, another mechanism is needed, such as a domain sequence, correlation/causation, or coordination through one serialization boundary. Putting all data in one partition can create one append sequence, but trades away throughput and scalability.

## 32. Change the condition: increase the topic from two partitions to three

With the assumed hash-key modulo partition count, increasing from two to three may map `O-81` to a different partition. Old events remain in the original partition; new events may go to partition 2. Consumers still see each partition in order, but Kafka supplies no rule to join the old and new partition into one order for that order ID.

Before changing the count, determine how the actual partitioner maps keys, how to preserve required order across the boundary, and whether writes can be paused/drained or checked with a sequence/epoch. A hot key is not safely split merely by increasing partitions: splitting one key across several partitions usually trades away its ordering guarantee.

## 33. A checklist for designing topics and partitions

- Which feed or fact does the topic represent, who owns it, and which consumers need it?
- What entity or grouping does the key represent, and which ordering must hold within that key?
- Which partitioner is the producer using? Is it custom or directly assigned, and what happens to a null key?
- Are there enough partitions for throughput and consumer parallelism? Could a hot or skewed key overload one partition?
- Does each consumer group store the next position per partition? Where are retries and side effects coordinated?
- Is retention long enough for outages/replay/backfills but no longer than needed?
- Is compaction appropriate when only latest state is required, or does the consumer need all event history?
- Could adding partitions, changing a key, or changing a partitioner alter the ordering boundary?
- Were claims about replication, timestamps, defaults, and setup checked for the actual Kafka version?

## 34. Remember and continue reading

A topic names a feed; a partition is a locally ordered log; a key helps the producer choose how to group/route data; an offset identifies a position in one particular partition; retention determines how long old data remains available for reading. Multiple consumer groups have separate progress, and offsets across partitions do not create a global order.

The foundation for queues, pub/sub, and logs is in [the durable-log note](/en/notes/messaging/queues-pubsub-and-durable-logs/). Next, read the Kafka notes on broker/log storage, producers, consumer offsets/groups, replication, and KRaft as they are completed. The records, keys, offsets, and counts in the example are synthetic; verify defaults and configuration against the actual client/broker version.

The primary source is *Kafka: The Definitive Guide*, second edition, Chapter 1, PDF pp.22–47. Current Kafka behavior was checked against the official [Introduction](https://kafka.apache.org/intro/), [ProducerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [ConsumerRecord](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecord.html), [topic configs](https://kafka.apache.org/44/configuration/topic-configs/), and [Kafka 4.0 upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/). Historical examples in the book are not treated as current defaults or instructions.
