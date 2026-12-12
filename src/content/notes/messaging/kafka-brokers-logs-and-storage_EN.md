---
title: "Kafka Brokers, Log Segments, and Storage"
category: "Messaging"
tags: ["kafka", "broker", "storage", "log", "compaction"]
description: "Follow a record through a broker, request, segment, and index to understand how Kafka writes, reads, retains, deletes, and compacts data."
updated: 2026-11-12
translationKey: "messaging/kafka-brokers-logs-and-storage"
draft: false
---

In [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/), we located a record using its topic, partition, and offset. This note goes inside the broker: where requests go, which file receives an append, how an index helps find data again, and when old data actually disappears.

We will follow a fictional topic named **parcel-state**. All offsets, file sizes, and timestamps in the examples are illustrative; they are not output from a running Kafka cluster. The mechanisms are based on Chapter 6 of the second edition of *Kafka: The Definitive Guide*. Version-dependent details are checked separately against Apache Kafka 4.4 documentation.

## 1. Follow a record from producer to log file

A producer sends a record to the broker that leads its partition. The broker validates the request, appends the batch to a local log, updates the necessary metadata, and responds according to the acknowledgement settings. A consumer then sends a fetch request with the partition and position it wants to read. The broker finds the segment containing that position, reads the data, and returns an amount bounded by the request.

~~~text
producer
   │ produce
   ▼
leader broker ── append ──► active segment
   │                           │
   │ fetch(offset)             ├── offset index
   ▼                           └── time index
consumer ◄── records
~~~

This diagram shows the broad path. Replication, authorization, transactions, compression, and protocol versions can add steps or constraints. We will separate those pieces to see what happens before and after a write.

## 2. A broker owns part of the cluster’s work

A Kafka cluster contains multiple brokers. Each broker accepts client requests and stores replicas for many partitions. Because a partition can have replicas on multiple brokers, one broker may lead some partitions and follow others.

A broker is not one shared queue for the entire cluster. Data is stored in separate logs for each partition replica. When a client reads or writes, metadata identifies the broker that currently leads the relevant partition. The data address itself is explained in [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/).

## 3. A broker leaving the cluster does not erase its identity

Membership tells us which brokers are present. It does not prove that a broker’s data is complete or that a replica has caught up. Those questions require examining replication state as well.

In the book’s ZooKeeper model, a broker creates an ephemeral znode under `/brokers/ids` for its session. Brokers and the controller watch that path; if the process stops, the network partitions, or a long GC pause lets the session expire, ZooKeeper removes the node and the cluster learns that the broker left membership. Two processes registering the same `broker.id` conflict because the node already exists. Replica assignments still retain the broker ID, however. A replacement broker reusing that ID can take over the partitions assigned to it, but membership does not restore data if the log files on disk were lost.

## 4. The controller coordinates cluster changes

In the architecture described by the book, one broker also acts as the controller. It watches for brokers joining or leaving, tracks replica state, and decides which partitions need new leaders. Other brokers receive metadata updates so they know where to send produce and fetch requests.

The controller epoch helps brokers reject messages from an old controller. Imagine controller A pauses for a long time, the cluster elects controller B, and then A resumes and starts sending commands again. The epoch lets brokers recognize that A is no longer the current controller. When a broker leaves, the controller chooses a new leader from the partition’s replica list, updates state, and notifies the relevant brokers; changes for several partitions on one broker can be batched. When a broker returns, its replicas start as followers and catch up. These steps describe the architecture covered by the book; current Kafka uses KRaft. Epoch fencing prevents an outdated component from coordinating the cluster.

In Chapter 6’s ZooKeeper flow, the first controller broker creates the ephemeral `/controller` node, and other brokers watch it. If the controller session disappears, another broker creates the node and receives a higher controller epoch. When the controller detects a broker departure, it writes the new leader state to ZooKeeper, sends batched `LeaderAndIsr` requests to brokers holding the replicas, and then sends `UpdateMetadata` so brokers refresh their metadata caches. These request names and ordering explain the book’s architecture; they are not the control path for current KRaft clusters.

## 5. KRaft moves metadata into Kafka, not application records

The book presents KRaft as a design under development. In current Kafka, KRaft is the cluster model that uses a Raft quorum for metadata; Kafka 4.0 removed ZooKeeper mode. The KRaft-specific controller quorum, metadata log, and failover mechanics are covered in a separate note in the curriculum.

The metadata log records cluster changes such as topics, partitions, replicas, and configuration. The active controller coordinates metadata; follower controllers replicate the metadata log and act as hot standbys. Brokers fetch newer changes by offset and persist metadata so they do not have to rebuild everything at startup. An offline broker may remain registered; an online broker with stale metadata may be fenced from serving requests with an outdated leader view. Quorum and failover details belong in W170. The metadata log differs from an application topic’s data log: one records configuration history so brokers can agree on cluster state; the other contains application records. Both use the idea of a log, but they are not the same data stream or replication boundary. The [Kafka 4.0 upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/) confirms that Kafka 4.0 supports KRaft only.

## 6. Every partition replica has a leader or a follower role

A partition has one replica designated as its leader; the others are followers. Producers send data to the leader so writes for a partition have one coordination point. Followers fetch data from the leader and maintain their own copies on their brokers. If the leader fails, an eligible follower may be elected as the new leader; having a copy does not prove that it has caught up.

A replication factor of three therefore means that a partition has three replicas, not three copies on one broker. Broker, rack, and replica catch-up placement determine which replicas can keep the partition available when a broker fails. Followers usually replicate data rather than serve clients. KIP-392 added follower reads to reduce cross-rack traffic: the consumer supplies `client.rack`, while the broker uses `broker.rack` and `replica.selector.class` to choose a preferred replica. Kafka 4.4 still selects the leader by default; a broker can use another selector to choose a follower near the client. See [KIP-392](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/95653762/KIP-392+Allow+consumers+to+fetch+from+closest+replica), [Kafka 4.4 consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/), and [broker configs](https://kafka.apache.org/44/configuration/broker-configs/).

Follower reads still return only committed records. The leader propagates the high watermark in replica fetch responses; a follower learns that boundary after receiving the response, so it may serve a new record later than the leader. If a client asks for an offset that the follower does not yet have or does not yet know is committed, it may need to retry or reconcile with the leader. Reading nearby can reduce network cost while adding latency; `client.rack` alone does not guarantee that every read comes from a particular rack.

## 7. ISR and the high watermark bound what is safe to read

The leader tracks the set of replicas that are keeping up, called the ISR. Followers send fetch requests to the leader to get missing data. If a replica falls behind or stops communicating long enough under the configured rules, it may leave the ISR. In the book’s traditional ISR model, a replica outside the ISR is not an ordinary leader candidate; current Kafka also has the Eligible Leader Replicas feature, so elections depend on version and configuration. Kafka 4.4 [broker configuration documentation](https://kafka.apache.org/44/configuration/broker-configs/) also documents Eligible Leader Replicas separately. The replication note will distinguish these cases.

A follower fetches from the next offset it needs. Because these requests are ordered, the leader can track how far that follower has progressed. The book’s example considers a follower out of sync if it has not fetched or caught up to the leader for more than 10 seconds. That is the book-era threshold, not today’s default: Kafka 4.4 sets `replica.lag.time.max.ms` to 30 seconds by default. The check is based on time since a fetch or failure to reach the leader’s log end offset, not a fixed number of missing records. The [replication note](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explains ISR consequences in detail.

The high watermark marks the boundary of records replicated far enough under the current state. Ordinary consumers read only up to this safe boundary. That prevents a consumer from seeing a record accepted by an old leader that a newly elected replica does not contain. The exact relationship between replica count, ISR, and leader failure belongs in the replication note; here we need it to understand why a fetch may not yet return a record that was just written.

## 8. Requests pass through several broker layers

Clients and brokers communicate over a binary TCP protocol. Each request carries an API key to identify its operation, an API version so different client and broker versions can interpret its structure, a correlation ID to match the response to the request, and a client ID to identify the source in logs. Java, Go, and other clients use this same protocol; see the [Kafka 4.4 protocol guide](https://kafka.apache.org/44/design/protocol/).

The broker accepts requests over TCP connections. The book describes a path with a connection-accepting thread, network threads, a request queue, I/O threads that process requests, a response queue, and network threads that send responses back. On the client connection described by the book, requests are processed in received order; this does not establish a global order across clients. Responses that must wait for a condition, such as a fetch waiting for more data or a topic deletion still in progress, remain in the purgatory instead of occupying an I/O thread while waiting. Figure 6-1 shows the request queue, response queue, and two thread groups along this path.

Thread names and arrangements are implementation details that can change between releases. The useful model is that the broker separates network I/O from request processing so it can manage concurrency, queues, and backpressure. When reading a metric, identify which queue or thread it measures instead of treating every delay as “Kafka is slow.”

## 9. A client uses metadata to find the right broker

A client sends a metadata request to any broker; the response identifies topics, partitions, replica lists, and the current partition leaders. The client then sends produce/fetch requests directly to the broker leading each partition.

If leadership changes while the client has an old address, the wrong broker may return the book’s “Not a Leader for Partition” error. The client refreshes metadata and retries according to its policy. A temporary routing error alone does not prove that a record was partially written; the outcome depends on the response, retries, and producer idempotence.

## 10. Metadata caches need refreshes when the cluster changes

A cache avoids requesting metadata before every record. In exchange, the client accepts that its metadata may be stale between refreshes. Adding a broker, moving a replica, or electing a new leader can change the route even when the topic and partition IDs remain the same.

`metadata.max.age.ms` sets the periodic refresh interval for cached metadata; a routing error such as not-leader may trigger an earlier refresh. Exact error names and retry paths depend on the client and broker version. Figure 6-2 shows a metadata request going to any broker, followed by a producer request to the partition leader. Separate routing from data handling: did the client reach the correct broker, and did that broker accept and store the record?

## 11. A produce request is checked before it is written

When the leader receives a produce request, it validates the request and the caller’s write permission. The book uses acknowledgement settings to explain when the broker responds: without waiting for confirmation, after the leader responds, or after the in-sync replicas required by the request respond. A broker may also refuse a write when the ISR has fallen below the configured safety threshold.

In the book’s example, `acks=0` does not wait for broker confirmation, `acks=1` waits for the leader, and `acks=all` keeps the request in purgatory until the leader sees the required replicas catch up. Kafka 4.4 also accepts `-1` as an alias for `all`; “all” refers to the current ISR, not every replica configured for the partition. The producer and broker rules together determine when the application may treat a write as successful. Merely knowing that a request reached a broker is not enough. A full treatment of `acks`, `min.insync.replicas`, retries, and leader failure belongs in the [replication note](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/).

## 12. Append adds to the end of the log instead of overwriting a row

Kafka organizes each partition’s log as an append sequence. When the producer sends a batch, the leader assigns its real positions in the partition and adds it to the active segment. Old records are not moved to make room for a new record in the middle; the broker uses offsets and indexes to find old positions.

Sequential appends keep the write path simple and suit continuous writes. A change to the current state of a key is represented by a new record with that key, not by overwriting the old record’s bytes. Log compaction may later remove superseded versions, but that is a background cleanup task, not an in-place update when the producer writes.

## 13. The page cache connects Kafka’s write path to the operating system

The broker writes through the filesystem; the operating system often keeps new data in the page cache before flushing it to the storage device. Therefore, “the broker appended it” and “every byte was synchronously flushed to the device” are different statements.

The book explains that Kafka relies heavily on replication and operating-system background flushes rather than waiting for a separate flush after every record. Current Kafka documentation also recommends avoiding unnecessarily frequent flush settings unless there is a specific requirement, because replication and background flushing are often more efficient. Crash durability depends on configuration, failure assumptions, and the replicas that acknowledge; do not infer it from the page cache or a file write alone.

## 14. A fetch request starts from an offset

A consumer asks for records from specific offsets in one or more partitions. The broker checks whether the requested position is still readable, finds the corresponding segment, and returns a batch. The consumer sends size limits for the response, but max_bytes is not always an absolute ceiling: the protocol allows the broker to return the first batch even if it is larger, so the consumer does not get stuck. Account for that exception when sizing memory.

If retention has removed the requested offset or it falls outside the current range—for example, if the consumer asks for a position that does not exist yet—the broker reports an out-of-range error. Whether to reset to earliest or latest is a client/configuration decision that changes which data the application will reread; Kafka cannot know which choice fits the business requirement.

## 15. Fetch can wait for data instead of polling repeatedly

A consumer can set a minimum, per-partition and total response limits, along with a waiting timeout. If a topic has little traffic, the broker may hold the request briefly to gather enough data; if the timeout expires, it returns what is available. Figure 6-3 illustrates the broker holding a fetch request until enough data is ready to return. This reduces network calls that return almost nothing, but it can add delay before the first record is delivered. The book uses 10 KiB as an example minimum, not as a default or universal recommendation. Kafka 4.4 defaults `fetch.min.bytes` to 1 byte and `fetch.max.wait.ms` to 500 ms; other byte limits still apply.

This is a trade-off between request count and waiting time, not an instruction for Kafka to gather data forever. A response-size limit is not always an absolute ceiling: if the first batch in the first non-empty partition exceeds the limit, the broker may still return it so the consumer can make progress. The timeout lets the consumer continue even when traffic is low. The meanings of `fetch.min.bytes`, `fetch.max.wait.ms`, `max.partition.fetch.bytes`, and `fetch.max.bytes` are documented in [Kafka 4.4 consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/).

## 16. Consumers do not necessarily see every byte the leader just received

A record may have been appended to the leader but not yet passed the high-watermark boundary. A normal fetch may not return it yet because, if the leader fails before the required replicas receive the data, a consumer that had already seen the record could retain a history that the rest of the cluster no longer has. Figure 6-4 shows consumers reading only the part of the log before this boundary. Fetches sent by followers to replicate the log must still read the leader’s new tail; applying the same consumer-visibility rule to follower replication would prevent it from catching up.

Transactional reads have their own visibility rule. A consumer using read_committed stops at the last stable offset while an earlier transaction is unfinished; read_uncommitted may see records from an uncommitted transaction. These boundaries differ from a consumer’s committed offset. Treating “appended,” “replicated enough,” “transaction committed,” and “processed by the consumer” as one state leads to incorrect recovery logic.

## 17. Fetch sessions and protocol versions reduce repeated metadata

A consumer reading many partitions might resend the same partition list in every fetch request. A fetch session lets the broker and client retain context so later requests can send only changes; sessions are limited and can be rejected or evicted, in which case the client falls back to sending the full list again.

The Kafka protocol also evolves through request versions. A header contains the request type/API key, version, correlation ID for matching a response to its request, and client ID for identifying the client. `ApiVersions` lets a client ask which version ranges the broker supports for each API, then choose a mutually supported version; that handles request-schema compatibility but does not guarantee that both versions expose the same features or behavior. Check client, broker, and feature compatibility when upgrading.

At the time this edition was written, the book counted 61 request types, including 15 used by consumers; those counts change as the protocol evolves. The same protocol also carries internal broker requests: for example, `LeaderAndIsr` informs brokers about new leader/follower roles, but is not an API for client applications. The book also describes moving consumer offsets from ZooKeeper to the internal `__consumer_offsets` topic through requests such as `OffsetCommit`, `OffsetFetch`, and `ListOffsets`; topic creation moved from direct ZooKeeper writes to `CreateTopics` through `AdminClient` and a broker.

The book’s compatibility example uses old versions of the `Metadata` request and response: a newer broker could return the older format to an old client, while an older broker could not understand a newer request version. That is why the book recommended upgrading brokers before clients in that context. The current protocol includes `ApiVersions` so clients can select an API version supported by both sides, but upgrades still need to account for the actual client, broker, and feature in use. See the [Kafka 4.4 Protocol Guide](https://kafka.apache.org/44/design/protocol/) for schemas by API and version.

## 18. A partition replica is the broker’s storage unit

Each partition replica has a log and supporting files on broker storage. A replica is not a piece of a file that can be spread arbitrarily across brokers; partition and directory placement affect capacity, file counts, and the work involved in moving data.

In the storage model analyzed by the book, a replica is placed on one mount point; RAID can combine devices into that mount point, but Kafka does not automatically split one replica across brokers. This helps explain the limits of a “large partition”: one node must serve that replica. More partitions can spread work, but also create state, files, indexes, and operational activity. `log.dirs` lists directories for log data; do not confuse it with the error-logging settings in `log4j.properties`. See [Kafka 4.4 Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) for the current configuration. Partition count is not a free speed control.

## 19. The log is divided into segments

A partition log contains multiple segments. The segment currently receiving data is the active segment; when it reaches a size or time threshold, the broker rolls the log, closes it, and creates a new segment. Each segment is typically named using the base offset of the records it contains and has a log file with related indexes.

Segmenting the log lets the broker delete old data in chunks and locate offset ranges more easily. It also makes retention less precise than deleting individual records: if old and new records share a segment, Kafka does not cut the file in the middle to remove only the old records under a time policy.

## 20. Sequential reads use the page cache and an efficient transfer path

Consumers often read near the end of the log, where the operating system can serve many bytes from the page cache. Kafka is designed to read batches sequentially and, when conditions permit, reduce intermediate copies between the file and the socket.

The book calls this zero-copy: instead of reading the file into an application-managed buffer and copying it again, the broker uses the operating system’s transfer path. Compression, TLS, the operating system, and implementation version can change the actual path. Think of this as a technique for reducing copy costs, not a promise that every fetch uses one syscall or no CPU.

## 21. Tiered storage separates hot data from older history
The book presents KIP-405 as a project still in development and expected for Kafka 3.0. The operational problem is straightforward: adding brokers to keep more history also adds CPU, memory, and management cost; large local histories can lengthen copying and recovery after a failure or rebalance. Tiered storage separates recent data that benefits from fast local reads from older history that is read less often.

A partition remains a segmented log. The active segment and recent tail reads use the broker’s local tier, where the page cache can help. After a segment closes, Kafka can copy it with its indexes to a remote tier such as HDFS or S3. Historical reads and recovery may then fetch that data from remote storage. `RemoteLogManager` coordinates remote segment lifecycle through a `RemoteStorageManager`, while `RemoteLogMetadataManager` stores metadata. Local and total retention are separate limits; a local segment is eligible for deletion only after its remote upload succeeds.

The status changed after the book: Apache Kafka marks KIP-405 production-ready since Kafka 3.9. In Kafka 4.4, brokers leave tiered storage disabled by default and require a compatible `RemoteStorageManager`; the server does not bundle an implementation for every storage provider. The default metadata manager stores metadata in an internal Kafka topic, and a topic must enable `remote.storage.enable`. Kafka 4.4 does not support tiered storage for compacted topics. If a use case depends on compaction, include this limit in the design. See [KIP-405](https://cwiki.apache.org/confluence/display/KAFKA/KIP-405%3A+Kafka+Tiered+Storage), [Kafka 4.4 Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/), and the [configuration reference](https://kafka.apache.org/44/configuration/tiered-storage-configs/).

## 22. Remote storage can ease broker pressure, but adds a separate read path

New data is usually read near the log tail, so it can use the local disk and page cache. Older data used for backfill or recovery is read less often; keeping all of it in the local tier can make historical reads compete for I/O with tail reads. A remote tier reduces how much history brokers must store and copy, but an old read still depends on the network and the external storage system.

The book cites a KIP-405 measurement: for a high-throughput workload, tail-read p99 rose from 21 ms to 25 ms while brokers shipped segments remotely; historical-read p99 was 60 ms without tiering and 42 ms with it. These are results for the workloads cited in the book, not a universal benchmark or a guarantee for current Kafka. Measure local and remote reads separately, including the latency, availability, and cost of the storage provider.

## 23. Replica placement must account for brokers and racks

When a topic is created, Kafka places each partition’s replicas on brokers. It should distribute copies reasonably evenly, never put two copies of the same partition on one broker, and, when rack metadata is available, spread copies across racks so one shared failure is less likely to remove them all.

The book’s example has six brokers, ten partitions, and replication factor three: 30 replicas in total, or about five per broker on average. Its simplified explanation starts at a random broker, rotates brokers as partition leaders, then places followers at successive positions in the broker list; with rack awareness, the list is interleaved by rack before choosing followers. Figure 6-5 shows the replicas of a partition on different racks. This explains the allocation procedure in the book; it is not a promise that every Kafka version uses that exact order.

The book also distinguishes the preferred leader from the active leader: the first replica in the assignment is preferred, and a rebalance may move leadership back there when appropriate. Preferred leader election changes the active leader; it does not move replicas. Replica reassignment changes which brokers store the copies. See the [Kafka operations note](/en/notes/messaging/kafka-operations-upgrades-and-recovery/) for current checks and procedures.

## 24. Counting partitions does not balance storage capacity

In the book’s placement example, leaders rotate across brokers; for each new partition, Kafka picks the log directory with the fewest partitions. That balances file counts, not bytes, free space, disk speed, or read/write traffic. A new disk can therefore attract more newly created partitions without moving existing replicas onto it.

Two brokers with the same partition count can still have a severe imbalance: one may hold partitions of a few megabytes, while another holds terabytes or most of the traffic. Capacity planning must consider partition size and throughput, replication factor, rack, disk, network, and how much data reassignment must move. Partition count is only one signal.

## 25. Retention deletes by segment; it does not wait for consumers

Kafka does not keep records forever, and it does not wait for every consumer to read them before deletion. With the delete policy, the broker removes old segments when their configured time or size limits are reached. Consumer groups can be at different positions, but retention is a log policy; a slow consumer does not hold an expired segment in place.

A size limit is applied per partition. If a topic has P partitions and each has a limit R bytes, the theoretical total is approximately P × R before accounting for overhead and replication. Adding partitions therefore also changes the total retained capacity when the same per-partition limit is used.

## 26. Segment rolling controls retention granularity

Kafka evaluates retention by segment, so a record reaching its retention age does not mean the file containing it disappears immediately. The active segment cannot be deleted like a closed file; the broker must roll the log, run cleanup, and then remove whole segments. A file can therefore keep some records older than the configured retention limit.

The book illustrates the granularity: with one-day retention but a segment that spans about five days, data may remain for roughly five days; with seven-day retention and a daily roll, about seven segments may be needed before the oldest segment can be removed. This explains file-level granularity, not an exact deletion time: rolling, cleanup, and size limits also affect when deletion occurs.

`segment.bytes` sets the size threshold; `segment.ms` forces a time-based roll even if the file is not full. Kafka 4.4 documents defaults of 1 GiB and 7 days, respectively; overrides can change effective values. Larger segments reduce file counts but make retention boundaries coarser. See [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/).

## 27. Log directories and file handles are operational resources

A broker places replicas in configured log directories. Adding a directory or disk does not automatically rebalance existing partitions according to free capacity; as the previous section explains, placement for a new partition mainly counts partitions.

The broker keeps a file handle for every segment, including inactive segments. Partition, replica, and segment counts therefore determine how many files remain open. A cluster with many small segments can hit the operating system’s file-descriptor limit while using little disk space. When file density is high, plan for handle limits and filesystem metadata/startup costs as well as bytes.

## 28. The log file stores records in batches
Kafka writes and transfers records in versioned batches. Since message format v2 (Kafka 0.11), a producer always sends a record batch, even when it contains only one record. Reusing the batch format on the wire and in the log gives the broker a consistent path; when conditions permit, it can move data without decompressing and recompressing it, and use the zero-copy path discussed in section 20.

A batch groups shared metadata and lets several records be compressed together. The producer creates a batch per partition, while one Produce request can carry multiple batches. The book’s “Message Format Down Conversion” callout on p.254 describes a Kafka 0.11-era compatibility risk: an older consumer might not read a newer batch, so the broker then converted the format at extra CPU and memory cost. That is historical context. Kafka 4.0 and later no longer support down-conversion; in Kafka 4.4, the old `message.downconversion.enable` setting is a no-op and deprecated for removal. Upgrade clients before relying on newer formats, then test the broker–producer–consumer compatibility matrix. Kafka 4.4 still documents conversion metrics for Produce/Fetch requests; they help observe conversions that remain supported, but do not restore the removed down-conversion path. See [Kafka 4.4 Message Format](https://kafka.apache.org/44/implementation/message-format/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), and [conversion monitoring](https://kafka.apache.org/44/operations/monitoring/).

## 29. The batch header stores shared information

In the v2 format analyzed by the book, the batch header stores `baseOffset`, batch size, leader epoch, magic/version, checksum, attributes, `lastOffsetDelta`, first/last timestamps, record count, and producer ID/epoch/base sequence fields used for idempotence or transactions. Each record stores offset and timestamp deltas from the batch base, avoiding repeated full values. The producer sends placeholder positions; the leader assigns real offsets when it appends the batch to the partition.

Attribute bits describe the compression codec, timestamp type, and transaction/control-batch state; the current format also includes a delete horizon. CRC32C protects the batch data defined by the format, but it is not replication or a promise of device persistence. During compaction, Kafka must preserve the required first/last offsets and sequences to recover producer state, so an empty batch can remain. These are versioned implementation details; applications should not parse Kafka’s binary format themselves. See [Kafka 4.4 batch format](https://kafka.apache.org/44/implementation/message-format/).

## 30. Record fields differ from headers supplied by an application

A record in batch v2 contains its length, attributes, timestamp delta, offset delta, key, value, and application headers. The record-level attribute bits are unused in the current v2 format. The batch header holds Kafka metadata such as checksum, codec, transaction state, and producer sequence; record headers are key/value pairs supplied by the application.

An application can put a correlation ID, content type, or trace context in record headers. A header key cannot be null, its value can be null, and header order is preserved across produce and consume. These headers do not replace the key, offset, or batch integrity metadata. See [Kafka 4.4 Message Format](https://kafka.apache.org/44/implementation/message-format/).

## 31. Control batches are not business events
A partition log can contain control batches that mark transaction commits or aborts. In the current format, each control batch contains exactly one control record. Type `0` marks an abort, type `1` a commit, and Kafka uses other types internally for KRaft. The consumer client handles these markers to filter transactional data according to its isolation level instead of exposing them as ordinary business records.

Therefore, when inspecting offsets, do not assume every position maps to an event the application received. Some positions belong to control records or may be skipped after compaction. An offset is a coordinate in the log, not a count of objects delivered to a handler. The book points to `DumpLogSegments` for inspecting a segment; `--deep-iteration` can reveal records inside a compressed batch. This is a file-level diagnostic tool, so use the version shipped with the matching Kafka distribution and do not edit log files manually without understanding the consequences.

## 32. Batch compression trades bytes for CPU

The producer batches records per partition and compresses each batch; a Produce request can carry several batches. The more similar records a batch contains, the more repeated patterns the codec can often exploit. With sparse traffic or too many active partitions, each batch stays small, so headers account for more of it and compression may be weaker.

The book’s `linger.ms=10` is an example from the book’s time, not the current default. Kafka 4.4 defaults `linger.ms` to 5 ms; Kafka 4.0 changed the default from 0 to 5. The producer waits up to that interval to gather records, but sends sooner when a batch reaches `batch.size`. Waiting longer can reduce request count and improve compression, while adding latency when traffic is low.

Compression spends CPU in producers, brokers, and consumers to save network and disk bytes. Choose the codec, `batch.size`, and `linger.ms` from the latency target and measurements on real payloads; a book example is not automatically a good production setting. See [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/).

## 33. Reading an offset uses a sparse index, then a short scan
The offset index maps an offset to an approximate byte position in a segment. It usually does not store an entry for every record; the broker first selects a segment that could contain the offset, finds a nearby index entry, then scans forward in the file to reach the exact offset. Kafka 4.4 adds an offset-index entry roughly every 4 KiB of log data by default through `log.index.interval.bytes`: a sparse index saves space, at the cost of a short scan after lookup.

The time index maps timestamps to offsets for time-based lookups. Offset and time indexes live alongside segments, so their older entries disappear when a segment is deleted. The book notes that indexes have no separate checksum; if one is damaged or missing, the broker rebuilds it by rereading the log segment. Deleting an index therefore does not itself delete records, but it can lengthen broker recovery while locations are rebuilt. An index helps locate records; it is not a backup copy.

## 34. Delete retention and compaction answer different questions
The delete policy asks, “Which segment has exceeded its time or size limit?” The compact policy asks, “For each key, which newest value should remain?” Both can be enabled, but both policies still apply: compaction retains a key’s newest value while that record remains in the log; time or size retention can still delete the segment containing that newest value. This is not permanent state storage.

An event log using the delete policy often keeps recent history. A changelog or state snapshot topic may need compaction to keep each key’s latest state longer. Compaction relies on a stable key to identify records that represent the same entity; Kafka 4.4 rejects records without keys when writing to a compacted topic. Do not confuse a null key with a null value: a non-null key with a null value is a tombstone, the deletion signal for that key. Kafka 4.4 also does not support tiered storage for compacted topics. Choosing the wrong policy can remove history needed for replay, delete the final state through retention, or configure an unsupported combination.

## 35. Compaction cleans old versions in the background; it does not turn the log into an in-place table
Compaction processes closed segments, compares their keys with newer records, then writes the data still needed to replacement segments. Segments being written are not compacted. Cleanup runs in the background and does not block ordinary log reads, so producers and consumers continue; the cleaner still uses CPU, memory, and disk I/O. Its I/O can be throttled to reduce competition with reads and writes.

The offsets of surviving records are not reassigned. If offsets 12 and 15 remain while 13–14 are removed, the gap stays; this preserves coordinates used by consumers and replication. Several versions of a key can remain between the time a record is written and when cleaning finishes. Compaction supports reading the latest state per key when a consumer scans the log under the appropriate conditions; it does not immediately guarantee that only one physical record per key remains.

## 36. The clean head, dirty tail, and key map
Think of the log as a clean portion already compacted and a dirty tail written since the last cleaning. The dirty tail contains updates the cleaner has not yet used to remove older versions; the active segment sits at the new end and is not eligible for cleaning. The cleaner prioritizes an eligible partition with a high dirty ratio. It reads the newer portion to build a key-to-latest-offset map, then scans older segments: if the map shows a newer occurrence of a key, the old record is omitted; otherwise it is still the latest state and is copied to a replacement segment. Once replacement is complete, the new segment replaces the old range in the log.

Figure 6-6 shows that a compacted log can contain offset gaps: cleaning removes old records without renumbering the sequence. Figure 6-7 traces one example. Label the eight positions in the figure with illustrative offsets 0–7: `K1→V1, K2→V1, K3→V1, K4→V1, K1→V2, K2→V2, K2→V3, K5→V1`. After the region containing all these versions becomes eligible and is cleaned, the remaining records in log order are `K3→V1, K4→V1, K1→V2, K2→V3, K5→V1`, at offsets 2, 3, 4, 6, and 7. `K1→V1`, `K2→V1`, and `K2→V2` are removed because a newer record with the same key exists; surviving records keep their offsets.

The book estimates each map entry as a 16-byte key hash plus an 8-byte offset, about 24 bytes per distinct key. A 1 GiB segment with average 1 KiB records has roughly one million records; if nearly all keys differ, the raw map is about 24 MB. This is an illustrative estimate before hash-table structure and allocation overhead; repeated keys lower the number of needed entries. Kafka 4.4 sets the total deduplication memory across cleaner threads with `log.cleaner.dedupe.buffer.size`, defaulting to 128 MiB. If the buffer cannot hold one full segment, Kafka logs an error; an operator needs more deduplication memory or fewer cleaner threads so each thread can use a larger map. If only some segments fit, the cleaner starts with the oldest segments that fit; the rest remain dirty until a later pass. `log.cleaner.io.max.bytes.per.second` can cap I/O. These controls help explain why cleaning may fall behind or compete with producers, consumers, and recovery.

## 37. A tombstone announces that a key was deleted
In a compacted topic, a record with a non-null key and a null value is a tombstone. It tells consumers that the key’s state was deleted; a record with a null key is not a tombstone. The cleaner keeps the marker for the `delete.retention.ms` period, then may remove it along with older values for that key. Kafka 4.4 defaults this period to one day.

A consumer rebuilding a snapshot must read quickly enough to see the tombstone before it expires. If the consumer is offline longer than that period and then scans from the beginning, it may miss the marker and not know to delete its copy of the key from a database or cache. A tombstone synchronizes state; it does not prove that every copy, backup, or external system has been erased.

## 38. Deleting through an offset differs from a tombstone
The `deleteRecords` admin API takes an offset boundary and requests deletion of records whose offsets are smaller than that boundary; for example, if a partition starts at offset 0, deleting before offset 20 targets offsets 0–19. The log start offset identifies the earliest position still readable after the operation. A tombstone deletes by key through compaction. One operation limits a partition’s readable offset range; the other communicates the deletion of an entity to consumers. This API does not replace handling tombstones in copies stored outside Kafka.

The high watermark, log start offset, and consumer position are also different: the high watermark concerns the replication boundary, the log start offset is the earliest position still readable, and the consumer position is a group’s progress. They may advance for different reasons.

## 39. Compaction has a schedule, not an exact deletion deadline
`min.compaction.lag.ms` keeps a record from becoming eligible until its minimum age has passed. `max.compaction.lag.ms` makes the oldest record eligible after a maximum interval, but the active segment must be rolled first. In Kafka 4.4, the time-based roll threshold for a compacted topic is the smaller of `segment.ms` and `max.compaction.lag.ms`; a segment can also roll when it reaches `segment.bytes`. Even after rolling, an eligible record must wait for cleaner threads and resources.

`delete.retention.ms` is the tombstone retention interval, not a deadline by which every consumer is guaranteed to have received it. `min.cleanable.dirty.ratio` defaults to 0.5 in Kafka 4.4 and compares the dirty portion of the log with the total: a higher threshold usually means fewer but larger cleaning passes, leaving duplicate old records in place longer; a lower threshold cleans more often but increases cleaner work. The book treats leaving roughly half of a topic’s disk usage in dirty records before cleaning as a reasonable trade-off; use this as intuition for choosing a threshold, not as a promise that disk use or reclamation will always be exactly 50%. `max.compaction.lag.ms` limits when data becomes eligible, not a completion SLA. Actual timing also depends on segment rolls, queued work, cleaner threads, and I/O throughput. Monitor cleaner throughput and lag alongside consumer progress; these settings do not replace deletion workflows in other systems. The book uses a 30-day deletion requirement to illustrate `max.compaction.lag.ms`; that is an eligibility point, not a promise that compaction will finish within 30 days. If deletion has a deadline, use a separate process and verify the relevant copies instead of relying on one cleaner setting.

## 40. Example: a record is appended, then its segment expires

Suppose partition 0 of parcel-state has two segments:

~~~text
Closed segment, base offset 100:
100  parcel=O-81  status=created
101  parcel=O-82  status=created
102  parcel=O-81  status=packed

Active segment, base offset 103:
103  parcel=O-81  status=shipped
104  parcel=O-82  status=delivered
~~~

The producer appends records 103 and 104 to the active segment. When it reaches the size or time threshold, the broker rolls the log, closes that segment, and creates a new one. Assume the largest timestamp in the segment starting at offset 100 is older than seven days, no other limit changes its eligibility, and the required roll/cleanup has occurred. Under those assumptions, the delete policy may remove the whole segment during a suitable cleanup pass.

Once the file is deleted, offsets 100–102 can no longer be read from this partition. The log start offset moves to the remaining data; records 103 and 104 remain in a newer segment. Kafka does not check whether every consumer processed 100–102 before deleting them.

## 41. Change one condition: increase retention before the segment expires

Keeping the same segment-timestamp assumptions, if the topic retains data for fourteen days, the segment starting at offset 100 is not eligible for time-based deletion on day ten. A consumer at position 101 still has a chance to reread those older records, assuming the segment still exists and no other limit removes the data.

The result changes because the policy controls the segment’s lifetime, not because a consumer position locks the file. Longer retention widens the replay window but uses more disk or remote storage. To predict the replay window, compare the longest consumer outage with actual retention and the rate at which segments roll.

## 42. Check yourself: where can a slow consumer lose its replay position?

A consumer saved position 101 and then stopped for ten days, while the topic retains segments for seven days. When it restarts, the broker cannot return record 101 if the segment holding it has been deleted; the client must handle the out-of-range condition according to its configuration. An old offset checkpoint does not keep data alive forever.

If the business requires replay after a longer outage, increase total retention or provide an appropriate archive/backup and test the recovery path. Increasing retention does not guarantee a complete copy everywhere, but it changes how long Kafka can serve old offsets.

## Remember and continue reading

The broker receives requests, routes them using metadata, appends batches to an active segment, and serves fetches from offsets through indexes. Retention deletes by segment; compaction keeps the latest state per key by cleaning the log in the background. When examining a log, ask: which partition, which broker, which segment, which offsets remain readable, and which policy controls their lifecycle? This chapter is a map of the mechanisms; for unusual behavior or a deep diagnosis, read the implementation for the Kafka version in use.

The next replication note will examine leaders and followers, the ISR, acknowledgements, and durability conditions. KRaft’s controller quorum and metadata have a separate note as well. To revisit record structure before following the log, read [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/).

- *Kafka: The Definitive Guide*, 2nd ed., Chapter 6, physical PDF pp.221–262. Figures 6-1–6-7 and the callouts on preferred leaders, disk space, and message-format conversion were inspected directly.
- [Kafka 4.4: Log implementation](https://kafka.apache.org/44/implementation/log/)
- [Kafka 4.4: Message format](https://kafka.apache.org/44/implementation/message-format/) and [Consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)
- [Kafka protocol reference](https://kafka.apache.org/protocol.html) — fetch response size and transaction visibility.
- [Kafka 4.4: Topic configurations](https://kafka.apache.org/44/configuration/topic-configs/)
- [Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/) and [Tiered Storage configs](https://kafka.apache.org/44/configuration/tiered-storage-configs/)
- [Kafka 4.0: Upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/) — KRaft-only boundary.
- [Kafka 4.0: Design and log compaction](https://kafka.apache.org/40/design/design/)

- *Kafka: The Definitive Guide*, 2nd ed., Chapter 6, physical PDF pp.221–262. Figures 6-1–6-7 and the callouts on preferred leaders, disk space, and message-format conversion were inspected directly.
- [Kafka 4.4: Log implementation](https://kafka.apache.org/44/implementation/log/)
- [Kafka 4.4: Message format](https://kafka.apache.org/44/implementation/message-format/) and [Consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)
- [Kafka protocol reference](https://kafka.apache.org/protocol.html) — fetch response size and transaction visibility.
- [Kafka 4.4: Topic configurations](https://kafka.apache.org/44/configuration/topic-configs/)
- [Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/) and [Tiered Storage configs](https://kafka.apache.org/44/configuration/tiered-storage-configs/)
- [Kafka 4.0: Upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/) — KRaft-only boundary.
- [Kafka 4.0: Design and log compaction](https://kafka.apache.org/40/design/design/)
