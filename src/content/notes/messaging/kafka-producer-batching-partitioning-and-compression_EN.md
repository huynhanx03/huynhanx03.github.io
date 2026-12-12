---
title: "Producers, partitioning, batching, and compression"
category: "Messaging"
tags: ["kafka", "producer", "partitioning", "batching", "compression", "schema"]
description: "Follow a record from application data to the broker response; understand keys, partitions, batches, compression, retries, and how producers fit into event-driven microservices."
updated: "2026-11-11"
translationKey: "messaging/kafka-producer-batching-partitioning-and-compression"
draft: false
---

A producer is where application data becomes a Kafka record. A send call looks simple, but behind it are serialization, partition selection, batching, network delivery, retries, and asynchronous results. Looking only at the send function can hide important limits such as per-key ordering, a full buffer, or an error that arrives after the function has returned.

This note follows that path from beginning to end. It also looks at which microservices fit the basic producer/consumer pattern, when a full stream-processing framework is needed, and why client defaults can give the same application different latency, batching, or partition distribution.

## 1. Start with the application's requirements

A producer may write payment transactions, user activity, logs, metrics, or device data. Those records do not have the same requirements. A transaction may need protection against loss and duplicates; a click event may be acceptable a few seconds late; a metric may prioritize throughput and cost over any individual record.

The opening example in Chapter 3 makes the difference concrete. The book’s credit-card transaction processor treats lost or duplicate transactions as unacceptable; its example allows latency up to about 500 ms and sets a very high throughput target, as high as one million messages per second. By contrast, click data may tolerate some loss or duplication if the next page still loads immediately; a few seconds of delivery latency may not affect the experience, while throughput depends on actual traffic. These are workload examples for framing requirements, not Kafka SLAs or guaranteed benchmarks.

Before choosing an API or changing configuration, answer four questions: which records must not be lost; can duplicates cause harm; what ordering must be preserved; and how much producer latency can the application accept? Those answers shape result handling, partition keys, acknowledgements, and deadlines. There is no single producer configuration for every workload.

## 2. What happens to one record?

We create a ProducerRecord with a topic and value, and may add a key, partition, timestamp, or headers. When send is called, the producer serializes the key and value into bytes. If the application did not choose a partition, a partitioner selects one. The record joins a batch for that topic-partition. A sender thread collects batches and sends requests to brokers. A broker responds with success or an error; the producer may retry a transient error, then completes a Future or callback. Figure 3-1 shows this path from record through serializer and partitioner to a batch, broker, and returned result. On success, the result can provide RecordMetadata, including the topic, partition, and offset where the record was written.

Send is a network call, not a local function call, as the note on [API boundaries and remote calls](/en/notes/network/api-communication/) explains. There are two time intervals to distinguish. The send call may wait for metadata or buffer space before it returns. After it returns normally, the record may still be waiting to send, retrying, or waiting for an acknowledgement. So “send returned a Future” does not mean the broker has stored the record; we must observe completion.

## 3. ProducerRecord is the contract for one send

A record identifies a topic and value. Its key may be absent; when present, it is often both business data and an input to partition selection. The application may specify a partition directly, but then it owns the choice and must understand the effect of partition count. A timestamp and headers add metadata to the record.

These fields have different jobs. A key often affects partitioning and per-entity ordering; the value carries the event; headers are for small metadata that should travel with it. Do not put important business data in a header merely because it is convenient: consumers, retention, schemas, and inspection all depend on the contract design.

## 4. A producer is a long-lived resource

In the Java client, KafkaProducer is thread-safe and can be shared by multiple threads. A producer holds buffers and a background sender thread to batch and transmit records. Creating a new producer for every record loses batching benefits and wastes resources. Create a producer for the application lifecycle, make it available to the code that sends records, and close it deliberately during shutdown.

bootstrap.servers is only the initial list used to discover the cluster; it does not need every broker. The book recommends at least two addresses so one unavailable bootstrap broker does not block the initial connection. The producer also needs key.serializer and value.serializer to convert application types to bytes; both settings are required even when a record has no key. Java generic key/value types must match their serializers.

## 5. A serializer turns program types into a data format

A broker does not understand an application's Customer object or Order struct; it stores bytes. A serializer defines which bytes represent the key and value. A consumer must decode the same format. So a serializer is part of the data contract between systems, not just a utility that lets send accept an object.

For common types, the Kafka Java client includes serializers such as ByteArraySerializer, StringSerializer, and IntegerSerializer. If only values are sent, the key serializer is still required; VoidSerializer can represent a missing key.

The book's custom `Customer` example encodes a byte sequence: 4 bytes for `customerID`, 4 bytes for the name length in UTF-8 bytes, then N bytes for the name. A null `Customer` object is encoded as null; if only `customerName` is null, its length is zero. That representation makes a null name and an empty string both length zero, so a consumer cannot distinguish them unless the format adds another convention.

This format works only while every consumer agrees on field order, widths, byte order, null representation, and version rules. Changing the ID from `int` to `long` or adding `startDate` can make an older reader misinterpret the bytes; debugging is also difficult because it means comparing raw byte arrays. Multiple teams would need to roll out the change together. The book therefore recommends an existing serialization library such as JSON, Avro, Thrift, or Protobuf instead of maintaining a custom wire format. Whichever format we choose, its schema and compatibility rules remain data contracts to manage.

## 6. Three send styles differ in how they receive errors
Fire-and-forget calls `send()` and ignores the Future and callback. It is simple, but asynchronous delivery failures may never reach application logic. Use it only when losing a record is acceptable and there is an appropriate way to observe the outcome.

A synchronous send calls `send(record).get()` and waits before continuing to the next record. On success, the application receives `RecordMetadata` with the record's partition and offset; on failure, the waiting call throws an exception. The thread is occupied for the round trip and usually does no other work while it waits. The book illustrates the cost with an approximately 10 ms round trip: sending 100 records sequentially can spend close to a second waiting for responses alone, before other work is counted. This is an illustration, not a benchmark. Synchronous sending is useful when the next step truly needs the result immediately, but a loop that sends one record at a time leaves its thread waiting on the broker and usually reduces opportunities to batch.

An asynchronous send calls `send()` with a callback or keeps the Future for a later result. The book's example uses a callback so the application can keep sending while earlier records are waiting for the broker. Under the same illustrative 10 ms round trip, this avoids making the application wait for each record before sending the next one. The producer still needs a final outcome for every record; asynchronous sending overlaps work, but it does not turn failures into success or guarantee that every record is written. The application must define where it records success, handles failure, and ensures shutdown does not discard pending results.

## 7. Handle asynchronous results explicitly
When the broker acknowledges a record, the callback receives `RecordMetadata`; when delivery ends in failure, it receives an exception instead of valid metadata. The book's Java example implements `onCompletion(metadata, exception)` and checks the exception before recording the result. Keep both paths: success identifies the topic, partition, and offset; an error says the producer did not receive final success under the selected configuration and deadline. It does not, by itself, prove that the record cannot exist if a response was lost.

The second edition describes callbacks running on the producer's main thread and in send order for records in the same partition; it uses this to explain why a slow callback can block later sends. That is the book's version-specific description. Kafka Java 4.4 says callbacks generally run on a background I/O thread, so do not carry the book's thread or ordering assumption into a current client. Keeping callbacks short still matters: blocking work can interfere with processing other responses. If the application must write to a database, call an API, or retry at the business level, move that work to a separate controlled path.

## 8. Errors can happen before a record is queued

A serialization error, invalid configuration, unavailable metadata, or full producer buffer can surface while send is being called. The book’s example names SerializationException, BufferExhaustedException or TimeoutException when the buffer is full, and InterruptedException if the sending thread is interrupted. Other failures become known only after a broker response or a timeout. Catching exceptions around send is therefore not enough to detect every failure: the application must inspect a Future, callback, or the client's delivery report.

Distinguish bad data from transient failures. An oversized payload, malformed key, or denied permission will not usually be fixed by retrying. A leader transition or temporary network failure may recover. If the application retries every exception forever, a permanent error can become an unbounded queue that keeps repeating.

## 9. Close the producer to finish work and release resources

A producer manages threads, buffers, connections, and in-flight requests. The Java client should be closed during shutdown so pending records can be flushed and resources released. If the process exits abruptly before buffered records are sent, the application may lose records that do not have a final outcome.

Shutdown also needs a deadline. Waiting forever can prevent a process from stopping; waiting too briefly can abandon sends in progress. Align the time allowed for producer close with the application's shutdown budget and its policy for unacknowledged records.

## 10. Buffers create backpressure when producers outrun brokers
The producer keeps records in memory before sending them. If the application creates data faster than the broker accepts it for a short period, the buffer absorbs the difference. If the input rate remains higher than the output rate, the buffer eventually fills; later sends wait for space or fail after `max.block.ms`.

Increasing the buffer only absorbs a longer burst; it does not fix a persistent rate mismatch. When producers exceed broker capacity, backlog, memory pressure, and latency grow. If the buffer fills, a new `send()` call may wait for space until `max.block.ms` expires and then throw `TimeoutException`; records already placed in a batch may exceed `delivery.timeout.ms` and receive `TimeoutException` through their callback. These are different points in the send path: one fails before the call obtains buffer space, while the other fails after the producer has accepted the record but before delivery completes. Measure input rate, broker throughput, queueing time, and buffer errors, then adjust load, partition count, broker capacity, or quotas.

Quotas solve a different problem from buffers: the broker uses quotas to keep one client group from taking too much network bandwidth or processing time, while a buffer absorbs a temporary difference between application and send rates. The book names three quota types across two mechanism groups: byte rates for producing or consuming, and broker time spent processing requests.

| Quota | What it measures | What it limits |
| --- | --- | --- |
| `producer_byte_rate` | Bytes written per second | A producer group's share of write bandwidth |
| `consumer_byte_rate` | Bytes read per second | A consumer group's share of read bandwidth |
| `request_percentage` | Percentage of broker network and I/O thread time | A group sending too many requests or using too much broker processing time |

Quotas can be scoped to a `client.id`, a user principal, or a user-client pair. Instances in the same group share the quota; byte limits are applied per broker, so they are not a single cluster-wide cap. In a secured cluster, the user principal usually represents an authenticated user; for unauthenticated clients, the broker can group identities through a configured `PrincipalBuilder`. A `client.id` is still only a logical name supplied by the application, not a login credential.

When a client exceeds its limit, the broker calculates a delay and returns it in the response; it temporarily stops processing more requests on that connection while the client also waits before sending again. Throttling slows the client instead of immediately turning every over-limit request into an error. But if the upstream application keeps creating records, the producer buffer still fills; a quota does not create end-to-end backpressure by itself.

This Kafka 4.4 example sets a 2 MiB/s produce quota for the `client.id` group named `checkout-api`:

```sh
bin/kafka-configs.sh --bootstrap-server broker:9092 --alter \\
  --add-config 'producer_byte_rate=2097152' \\
  --entity-type clients --entity-name checkout-api
```

`2097152` is bytes per second. Producers with this `client.id` share the corresponding quota on each broker. Kafka 4.4 gives clients unlimited quotas by default; operators can set quotas for a user, `client.id`, user-client pair, or a default group. The most specific matching configuration takes precedence. The book illustrates a default broker-file setting such as `quota.producer.default=2M`, then a per-client override such as `quota.producer.override="clientA:4M,clientB:10M"`; file-based settings are static and require broker restarts. In Kafka 4.4, the `producer_byte_rate` example above uses dynamic quota configuration through `kafka-configs.sh` or the Admin API without restarting every broker.

To diagnose a slow producer, compare its throughput with the broker `throttle-time` metric and producer `produce-throttle-time-avg`/`produce-throttle-time-max` metrics; consumers expose `fetch-throttle-time-avg`/`fetch-throttle-time-max`. If throttling rises together with `record-queue-time-avg`, the broker is limiting the client while the local queue is also building up.

`client.id` is the logical producer name sent with requests so the broker can distinguish an application in logs and track its activity. Choose a recognizable value such as a service or workload name. It helps locate requests beyond their IP address and port, but it is not an authentication credential. Keep it consistent with how the team assigns quotas and reads metrics.

## 11. Batches are grouped per topic-partition

The producer does not put every record into one shared batch. Each topic-partition has its own batch because the broker stores and orders records within each partition. Records for the same partition can share request costs; records for a different partition need another batch. A request to one broker can contain multiple batches, one for each partition led by that broker.

This connects partitioning to batching. A hot key can concentrate records on one partition, creating a large batch and overloading that partition's broker while others are idle. Conversely, too many lightly used partitions make each batch hard to fill and require the producer to manage more separate buffers.

## 12. batch.size is a byte limit for a batch, not a record count

In the Kafka Java client, batch.size sets the default byte size for a batch on each partition. A batch may be sent before it is full; the producer does not have to wait until it reaches the configured size. If it fills, it can be sent early. A batch that is too small causes more frequent requests; a batch that is too large increases the memory reserved for active partitions.

Kafka 4.4 documents a default batch.size of 16 KiB. This is the Java client default for that release, not a promise that every batch contains exactly 16 KiB of data. Actual size also depends on traffic, key-to-partition mapping, linger, record size, and broker responses.

## 13. linger.ms gives the producer a chance to gather more records

When a batch is not full, linger.ms lets the producer wait briefly so another record may join the same batch. If the batch fills sooner, the producer can send it immediately. With low traffic, the newest record may wait close to the configured interval before being sent.

Kafka 4.4 sets the default linger.ms to 5 ms; this default changed from 0 to 5 in Kafka 4.0. A short delay can reduce request count and overhead, but when no more records arrive, it adds latency to the record. Under heavy load, batches may fill before linger expires, so the effect differs from a single record sent during an idle period.

## 14. Batching reduces overhead but does not create unlimited throughput

Every request has protocol, network-processing, and broker-processing costs. Putting more records in a batch shares those costs, often improving throughput and reducing requests for the same workload. But batching cannot make CPU, disk, or network faster than their limits; if serialization or one hot partition is the bottleneck, a larger batch may not fix the actual problem.

Measure latency percentiles, request rate, actual batch sizes, CPU, network, and broker load. Looking only at total throughput can hide a hot key or a final record waiting for linger. A useful configuration must fit the latency target and the workload's real distribution.

## 15. Compression applies to batches

The Kafka 4.4 producer can compress record batches using none, gzip, snappy, lz4, or zstd. Compressing a batch is often more effective than compressing each record independently because fields and strings can repeat across records. Larger batches can improve compression ratio, reducing network bytes and bytes stored by brokers.

Compression also uses CPU and may add time before sending. The book suggests Snappy when lower CPU cost and good performance matter, and gzip when a better compression ratio justifies more CPU and time. That is guidance from the book's publication context, not a winner for every workload. Choose a codec by benchmarking actual data: logs, repetitive JSON, and already-compressed payloads behave differently. If payloads barely compress, the CPU cost may not be worthwhile. Record the codec, compression level if used, test data, batch size, and where bytes were measured.

## 16. Requests and batches are different layers

batch.size limits the target batch for a partition. max.request.size limits the size of the producer request and effectively caps the maximum uncompressed record batch size. The broker has its own limit for accepted record batches; the topic may also override that limit. Consumers have separate fetch limits for reading large batches. send.buffer.bytes and receive.buffer.bytes set TCP socket buffers; a value of -1 leaves the operating-system default in use. Larger socket buffers are worth considering only when a link has a large bandwidth-delay product, such as a high-latency cross-region path; measure the network before changing them.

The book's example uses a 1 MiB `max.request.size`: the producer can send one message up to about 1 MiB, or batch about 1,024 messages of roughly 1 KiB into one request. This illustrates the limit in the book's release; Kafka Java 4.4 also documents a 1 MiB default, while the broker still has its own maximum batch limit. One request can contain several batches, and `max.request.size` also effectively caps the largest uncompressed batch, so increasing `batch.size` alone cannot bypass the other limits.

A record's successful path therefore does not depend on one setting. Check producer, topic, broker, and consumer together, including serialization overhead, headers, and compression. Kafka has a rule that can let consumers make progress with a first batch above the fetch limit in some cases; do not interpret the fetch limit as a simple payload truncation.

## 17. Timeouts govern different parts of the timeline
`max.block.ms` limits how long the `send()` call may wait for metadata or buffer space; time spent inside an application-supplied serializer or partitioner is not counted against this metadata/buffer wait. `request.timeout.ms` limits how long the producer waits for a response to one request. `delivery.timeout.ms` limits the total time a record may wait for batching, sending, retries, and a broker response after `send()` has returned successfully.

Figure 3-2 divides the timeline into two intervals: from calling `send()` until the call returns, and from a successful return until the callback reports an outcome. In the first interval, `max.block.ms` bounds waiting for metadata or buffer space; once the record enters the send path, `linger.ms` may hold it for batching, `request.timeout.ms` bounds one response wait, and `retry.backoff.ms` spaces retries. The book's figure gives the illustrative relation `delivery.timeout.ms ≥ linger.ms + retry.backoff.ms + request.timeout.ms`. Kafka 4.4's producer configuration defines the formal lower bound as `request.timeout.ms + linger.ms`; do not apply the figure's equation as a universal rule across versions.

Do not add the timeouts as if they were three independent retry windows. They surround different parts of one path. In Kafka 4.4, `delivery.timeout.ms` defaults to 120 seconds and `max.block.ms` to 60 seconds. Set deadlines from the request's objective and the cluster's recovery time, and make sure an outer application timeout does not unexpectedly expire sooner.

## 18. Retries handle transient errors; idempotence addresses retry duplicates

When a broker changes leaders or the network briefly fails, the producer can send a record again. Retries increase the chance that a write completes, but if the broker stored the record and the response was lost, another send can create a duplicate unless the producer uses idempotence. Retries can also reorder in-flight batches if an earlier batch fails, a later one succeeds, and the earlier batch is then written.

The Kafka Java 4.4 client enables idempotence by default when there are no conflicting settings. It uses sequence numbers so the broker can recognize a repeated send within one producer session. It does not deduplicate a new ProducerRecord that the application creates and sends again as a separate business operation. Exactly-once behavior across an application also needs suitable consumer, transaction, or business idempotency design.

## 19. Acknowledgements connect the producer to topic durability
The producer knows that a send succeeded according to its `acks` setting. `acks=0` does not wait for a response; `acks=1` waits for the leader; `acks=all` waits for the in-sync replicas according to Kafka's rules. The Kafka 4.4 Java client defaults to `acks=all` and `idempotence=true`, but actual protection also depends on replication factor, `min.insync.replicas`, ISR, and the cluster's remaining state.

The book separates producer latency from end-to-end latency: in its replication model, consumers cannot read a record until it has replicated to the in-sync replicas, so a weaker `acks` setting may let the producer receive a response sooner without making the record visible to consumers sooner. Treat this as reasoning tied to the book's model and version, not a guarantee that changing `acks` can never affect user-visible latency. Consumer visibility still depends on replication state and read configuration; when the effect matters, measure both producer completion and when a consumer can see the record.

Defaults also change by release. The book notes the Kafka 3.0 milestone at which the Java producer began defaulting to idempotence and `acks=all` when configurations are compatible. Kafka Java 4.4 documentation confirms those defaults; check the client version and conflicting settings instead of treating a book's version table as the current default.

The note on [replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) analyzes those conditions. Here, remember that a successful callback is a response under the chosen configuration; it is not an independent guarantee of topology, replica state, or consumer processing.

## 20. In-flight requests affect ordering and throughput

max.in.flight.requests.per.connection limits the number of requests sent on a connection before responses arrive. Multiple in-flight requests help hide network latency and improve throughput. But if idempotence is disabled while retries and multiple in-flight requests are allowed, a later batch can be written before an earlier failed batch is retried.

In Kafka Java 4.4, idempotence preserves order with up to five in-flight requests and requires acks=all and valid retry settings. Do not reduce in-flight requests to one by habit if the goal needs throughput; do not increase them without understanding ordering. Reason about order at partition scope and check the client version.

## 21. A key is usually a decision about ordering and processing location

When a key is present and the application has not named a partition, the default partitioner hashes the serialized key bytes and maps the result to a topic partition. A useful mental model is `partition = positiveHash(keyBytes) % partitionCount`; this explains the mapping but does not promise that every Kafka client uses the same hash algorithm. Producers that must route the same key together should agree on key serialization, partitioner, and partition count. With the same key bytes and the same default Java configuration, a key maps consistently while the partition count stays fixed.

Using `order-42` as the key keeps updates for that order in one partition; a consumer processing that partition can read them in log order. Using `customer-17` instead groups all of that customer's orders together, but a high-volume customer can make that partition hotter than the others. The key therefore determines both the scope of ordering and how load is divided.

A key is therefore a business choice, not decoration. It can group updates for one entity into a partition so they have log order; on a compacted topic, the key also helps Kafka recognize records for the same entity when cleaning older values under the compaction policy. Within a consumer group, those records stay in that partition and are assigned to one consumer at a time.

The key hash maps across all topic partitions, not only the partitions currently available for writes. If the selected partition is unavailable, the producer may wait for metadata or a retry, or return an error; silently moving the key to another partition could break stable routing. Exact wait and error behavior depends on the client, so read it with the retry mechanisms in the [producer retry and idempotence note](/en/notes/messaging/kafka-producer-errors-retries-and-idempotence/).

A skewed key distribution can create a hot partition; a different key can split updates that need to remain sequential. Records can be sent without a key, but then there is no key-based grouping for ordering or compaction. Before deciding, identify the entity whose order matters, whether compaction by entity matters, and measure key frequency.

## 22. Keyless records use sticky partitioning in the current Java client

When neither a partition nor a key is specified, Kafka Java 4.4 chooses a partition and keeps that choice while the batch is being formed. Once the batch reaches its threshold, the producer switches to another partition. Sticky partitioning still spreads records over time, but it avoids changing partitions after every record, so batches tend to hold more data and the producer can send fewer requests.

The book describes `RoundRobinPartitioner` and `UniformStickyPartitioner` as choices for distributing records that have keys too. Round robin changes partitions after each record; sticky partitioning keeps one partition until its batch fills. The trade-off is that these strategies do not keep records with the same key together, so they do not preserve per-key ordering or compaction affinity. Kafka Java 4.4 already defaults to sticky partitioning for keyless records; `RoundRobinPartitioner` remains an explicit choice. `UniformStickyPartitioner` has been deprecated since Kafka 3.3; the current way to ignore keys is to keep the default partitioner and set `partitioner.ignore.keys=true`. Do not treat the book's partitioner description as a current default.

## 23. Increasing the partition count can change where a key goes

A key hash is usually mapped using the current number of partitions. When the partition count changes, a key can map to a different partition; old records remain in the old partition while new ones go elsewhere. Each partition still keeps its own order, but the key's entire history is now spread across logs with no natural global ordering between them.

The book recommends creating a topic with enough partitions at the start and not increasing the count; that is the simplest way to keep default key mapping stable. If expansion is necessary, Kafka does not move old records to new partitions. Treat the change as a routing-contract migration, not only as a way to add workers. Evaluate per-key order, consumers, state stores, replay, and batching before making the change.

## 24. A custom partitioner can address skew but adds responsibility

A major customer may generate more than 10% of traffic. Simple hash partitioning may put all of that customer's records on one partition, making it hotter than the rest. A custom partitioner could dedicate a partition to that customer and hash other keys over the remaining partitions.

The book calls the large customer `Banana`. With a five-partition topic, we could reserve partition 4 for `Banana` and hash other keys onto partitions 0–3. `Banana`'s records still have their own order, but one partition must carry all of that customer's traffic. This isolates a hot key; it does not make one key run in parallel. Splitting that same key across partitions would require accepting weaker total ordering or sorting the results in the application.

The logic can be split into two branches as follows; this is abbreviated pseudocode, not a complete implementation:

```text
partition(topic, key, keyBytes, cluster):
    partitions = cluster.partitionsFor(topic)
    require partitions.count >= 2
    bananaPartition = partitions.count - 1

    if key is not a String:
        reject the record
    if key == configuredBananaCustomer:
        return bananaPartition
    return positiveHash(keyBytes) % bananaPartition
```

The book's sample checks for a `String` key and hard-codes one customer; its callout suggests passing the name through `configure()` instead. A real partitioner must read its configuration in `configure`, use the topic's `Cluster` metadata, handle null keys or incomplete metadata, and always return a valid partition index. With only one partition, it needs a separate decision because there is no regular partition range left for hashing. Hash conversion also needs care: `Math.abs(Integer.MIN_VALUE)` is still negative, so production code should convert a hash to a non-negative range safely instead of calling `abs` directly.

Each client can load a custom partitioner through `partitioner.class`. If the partition count grows, reserving “the last partition” also moves the partition reserved for `Banana`; use a stable partition ID, stable configuration, or a controlled migration. A custom partitioner is part of the data contract and needs consistent versions and configuration across producers.

## 25. Different clients can share Kafka but use different defaults

The Kafka protocol does not require every client to batch or partition the same way. Kafka Java 4.4 defaults batch.size to 16 KiB and linger.ms to 5 ms; it hashes keyed records and uses sticky partitioning for null keys. The segmentio/kafka-go Writer documentation describes a default target batch of 100 messages, a 1 MiB request limit, flushing incomplete batches at least every second, and round-robin balancing.

The book explains that Kafka has a binary wire protocol, so applications in C++, Python, Go, and other languages can also exchange records with brokers. Third-party clients are not part of the Apache Kafka project and are outside the chapter's Java-focused treatment. Sharing a protocol lets different languages connect to the cluster, but does not guarantee the same API, defaults, batching, or result handling; check the specific library and version.

| What to compare | Kafka Java 4.4 | segmentio/kafka-go Writer |
| --- | --- | --- |
| Default batch size | 16 KiB per partition | target of 100 messages; request limit 1 MiB |
| Batch waiting | linger 5 ms | default BatchTimeout of 1 second |
| Partition choice | key hash; sticky for null keys | round-robin when no balancer is set |
| Default acknowledgement | all | RequireNone in Writer |
| Delivery result | Future or callback | synchronous WriteMessages by default; Async and Completion are available |

This compares two specific clients in their checked documentation; it is not a rule that all Go clients behave alike. In particular, 100 messages is not equivalent to 16 KiB: large records make the byte size very different. The kafka-go Writer defaults to round-robin even when records have keys; if Java-compatible key hashing is needed, the library provides Murmur2Balancer for explicit configuration. Its default RequireNone also means the Writer does not wait for replica acknowledgements; change it when the application's durability requirement calls for a different acknowledgement level. With synchronous WriteMessages and a batch size greater than one, the call may wait until the batch fills or the default BatchTimeout expires; records are counted per partition, so the balancer also affects when a batch is flushed.

When changing languages or libraries, record the client name, version, defaults, and measured behavior instead of copying Java numbers.

## 26. Avro addresses part of schema change

Avro is a language-neutral serialization format: schemas are commonly written in JSON, while records are usually encoded as binary data. A schema describes how a writer encodes a record; a reader may expect a different schema. Avro needs the writer schema to know which fields the original bytes contain, then uses the reader schema to create the object the current application needs. When the schemas differ, Avro matches fields by name and applies resolution rules instead of guessing a layout from the bytes.

Consider an older Customer with `id`, `name`, and `faxNumber`; `faxNumber` is a `null|string` union with a `null` default. A new version removes `faxNumber` and adds `email`, also nullable with a null default. If an old reader sees a new record, it does not find `faxNumber`, so it uses the default; the extra `email` field is ignored by the old schema. If a new reader reads an old record, the writer did not include `email`, so the reader uses its default. Both directions can work in this example because the added and removed fields have suitable defaults.

A default belongs to the reader schema: it fills a field the writer did not write; it does not alter a stored record. So a new application still needs to accept `email == null` when reading old data, and an old application may see `faxNumber == null` on new records. Schema compatibility avoids a decoding error in this case, but it does not preserve business meaning or make new values appear in historical data.

## 27. A Schema Registry stores schemas and helps clients find the writer schema

Embedding the full schema in every record can more than double its size. The book uses a Schema Registry to store schemas separately and put a schema ID with each record: the producer serializer registers or looks up a schema, while the consumer retrieves the matching writer schema from the ID and decodes into the application's reader schema. The exact ID placement depends on the serializer and wire format.

In Confluent's current default wire format, the payload begins with a version byte, then a four-byte schema ID, followed by binary Avro data. This is a Confluent convention, not a record format required by Kafka core. Starting with Confluent Platform 8.1.1, a schema GUID can optionally be configured in a 16-byte message header instead of the payload ID; that change requires an intentional client rollout, and we should not assume all clients use the same format.

Schema Registry is a separate service, not part of Apache Kafka core. The broker still stores key/value bytes; serializers and deserializers work with the Registry to register, look up, and resolve schemas. The Registry therefore adds dependencies on availability, access, cache, subjects, and version policy. In the book's Java example, Avro classes are generated from the schema with `avro-tools` or a Maven plugin; `KafkaAvroSerializer` accepts generated Avro objects and does not turn an arbitrary POJO into Avro automatically. For map-like records, use `GenericRecord` and provide a schema explicitly. The serializer can also handle primitives such as `String`.

## 28. Compatibility must match the rollout order

Backward compatibility asks whether a reader using a new schema can read data written with an old schema. Forward compatibility asks whether an old reader can read data written with a new schema. Full compatibility requires both directions. Transitive compatibility checks all earlier versions, not only the immediately preceding one. For Avro, field names, unions, types, and defaults all affect the result; similarly named modes do not guarantee identical rules across registries.

The fax-to-email change can be compatible in both decoding directions when the added and removed fields have a null default. But old data still has no email, and an old consumer does not understand what email means. For Confluent Schema Registry, the current default is non-transitive `BACKWARD`: a new schema is checked against the latest prior version. `*_TRANSITIVE` modes check older versions too. This is Confluent-specific policy, not a default shared by Kafka or every registry.

Compatibility also determines rollout order. With backward compatibility, upgrade consumers to the new schema before producers start writing it; old consumers are not guaranteed to read new records. With forward compatibility, upgrade producers first, then upgrade consumers only after old data no longer needs to be read. Full compatibility permits independent upgrades between adjacent versions, but only when the policy really covers the retained data and clients in use.

A Registry accepting a schema does not prove the application logic is correct. Compatibility checks cannot know whether `email` has the same business meaning as `faxNumber`, whether code handles null, or whether all long-retained topic data is still readable. Check schemas in the direction of rollout, run consumers against historical records, and plan a migration or new topic when a change is breaking.

## 29. Headers add metadata without changing the value

Headers are an ordered list of string keys and byte values. For example, a `customer-17 → France` record can keep its key and value while adding a `trace-id` for an intermediary that needs to follow a request without decoding the payload:

```java
ProducerRecord<String, String> record =
    new ProducerRecord<>("customer-country", "customer-17", "France");
record.headers().add("trace-id", "trace-84".getBytes(StandardCharsets.UTF_8));
```

The snippet omits the `StandardCharsets` import to focus on the record structure. A header does not change the key/value or their schema; it adds metadata beside the record. Because a header value is bytes, producers and consumers must agree on an encoding such as UTF-8. Kafka preserves header order and allows repeated names; a consumer should decide whether to read all values or only the last one. Tracing, lineage, routing, envelope versions, and data classification commonly use this metadata.

If a router makes decisions from headers, producers and consumers must agree on names, encoding, and meaning. Intermediate pipelines or export tools may ignore headers; information required to understand the business record should remain in the main contract. Headers are sent and stored with the record, so do not place tokens or secrets there: a consumer allowed to read the record can also read its metadata.

## 30. Interceptors extend the send path

`ProducerInterceptor` is a plugin configured through `interceptor.classes`. Its send lifecycle has two main points: `onSend(record)` runs before serialization and before partition selection when the record has no explicit partition; the producer then serializes and sends the record. When the send completes or fails before reaching the broker, `onAcknowledgement(metadata, exception)` receives the result. `configure()` receives setup properties, and `close()` releases resources.

`onSend` can return a different `ProducerRecord`. If it changes the key, the partitioner uses the new key; if it changes the value, that new value is serialized. Multiple interceptors run in configuration order, and each receives the record returned by the previous one. This chain can change routing and the data contract, especially when compaction depends on the key.

The book's interceptor example counts records sent and acknowledgements in fixed time windows: it keeps atomic counters, schedules a task with `ScheduledExecutorService`, prints and resets the counters with get-and-reset operations, then stops the scheduler in `close()`. A custom window can be read through `configure()`; `kafka-console-producer` can load the interceptor JAR on its classpath and use a producer config file. This is an observation example, not a replacement for production monitoring.

There is an important correction when interpreting the example: the acknowledgement callback runs on success and on failure. If `numAcked` is incremented unconditionally as in the book's illustration, it counts completed callbacks, not only records acknowledged successfully. To count success, increment that counter when `exception == null` and count failures separately.

In the current Kafka Java client, interceptor callbacks may run from multiple threads; `onAcknowledgement` generally runs on a background I/O thread and should return quickly. If an interceptor method throws, Kafka catches and logs the exception instead of returning it to the application. An interceptor therefore cannot reject a record or enforce a mandatory business rule. If a redaction interceptor fails and its exception is ignored, the original record can continue; do not rely on it as the only security layer. Keep the plugin short, thread-safe, deterministic, and release schedulers, connections, or files in `close()`.

## 31. Example: two keys create two batches; change batch size between runs

Suppose a topic has partitions 2 and 5. Four 4 KiB records with key order-42 hash to partition 2; four 4 KiB records with key user-9 go to partition 5. The producer keeps separate batches for those partitions, so they do not become one 32 KiB batch simply because they came from the same application.

In run A, set batch.size=16 KiB and keep linger short: each partition may collect four 4 KiB records before reaching the approximate limit, assuming record overhead does not change the calculation materially. In run B, change batch.size=64 KiB and send the same records at the same rate: each partition may hold more records before filling, but at low traffic linger can still send a partial batch. batch.size is a shared setting applied to partitions, not a separate per-key size.

If the two partitions have leaders on different brokers, the producer sends requests to their respective brokers; if both are led by the same broker, one produce request can carry batches for both partitions. Do not infer request count from batch count alone. Measure actual batch size, request count, CPU, and latency in both runs, holding payload, partition count, and sending rate constant.

## 32. Basic producer/consumer microservices keep a workflow in one service

In the basic producer/consumer (BPC) pattern, a service reads one or more event streams, applies the necessary transformation or business logic, then emits output events. The bounded context's workflow lives in one application, making it easier to start, package, and deploy. Kafka clients available in many languages also reduce the infrastructure needed at the beginning.

A BPC does not provide every capability of a stream-processing framework. It usually lacks integrated event-time scheduling, watermarks, materialization, state changelogs, and managed scaling of stateful processing. If the business needs those guarantees, we must build and operate them ourselves or choose a purpose-built framework.

## 33. A sidecar connects an existing system to event streams

An older system may be difficult to change so it can publish or consume events. A sidecar can run beside the application, read product or stock streams, and upsert a read model that a frontend already uses. This can replace a scheduled batch synchronization with near-real-time updates without a deep change to the monolith.

The sidecar still needs testing with the service it supports and is usually part of the same deployable unit. If the sidecar fails or deploys out of step, the read model can become stale; if the stream is replayed, the upsert must tolerate repeated records. “No change to the old code” does not remove ownership or operational work.

## 34. Gating works when all events matter more than their arrival order

A publisher prints a book only after it has the manuscript, cover, and price. Those events may arrive in any order; what matters is that all of them exist. The microservice stores each event in a table keyed by ISBN, then checks for the others whenever a new event arrives. When all requirements are present, it emits the ready-to-publish event. A workflow may also wait for a condition outside the streams, such as an editor's approval of the manuscript.

This is the gating pattern. State usually lives in an external store so multiple service instances can access it and recover after failure. Define duplicate events, late updates, a price change after publication, and whether output emission can be repeated. Not needing event order does not remove the need for state consistency; when the state lives in a database, define the transaction and failure guarantees as discussed in the [ACID note](/en/notes/database/acid/).

## 35. A BPC fits when the data layer does the heavy work

If business logic mostly runs inside a geospatial database, search engine, classification system, or ML model, a Kafka service may only connect the data: receive an event, call the data layer, then emit a result. For example, a new-product event can call an existing classifier; an app-open event can combine a user's location with a geospatial database to select nearby retailers and relevant advertisements. A simple BPC can integrate these systems without implementing a full stream-processing framework.

This works when the backend data service already owns the needed logic and capability. Its dependencies still affect latency, retries, duplicate results, and workflow availability. Put timeouts, retries, and idempotency at the right boundaries; otherwise a slow query can keep a consumer busy and create backlog.

## 36. Processing can scale separately from state

The book's example aggregates user-behavior events into 24-hour sessions to find popular products, then emits each result to an output stream. An external store holds aggregate state by `userId` and `timestamp`; after a session completes, emitting its result lets the session data be removed from the store. The example separates the volume of events awaiting processing from state that must remain accessible.

Event traffic is often heavy during the day and light at night. At low load, one processor can own all partitions; during the day, more instances can share the work. Reducing the processor count does not shrink the user population or the aggregate state that still needs to be accessible.

The data store also sees more read/write load as processor count rises; a service that charges per operation can make those extra queries a direct cost. Caching, partitioning, and batched queries can reduce calls or distribute pressure, but we must measure them against the workload. If state lives locally in each instance without synchronization or recovery, scaling and replacing instances can lose or fragment it.

## 37. A hybrid BPC delegates heavy stream work to a framework

A BPC can start a job on an external stream processor to join large event streams by key. The framework materializes streams into tables, performs the join, and writes results to an intermediate stream; the BPC reads that result, updates a data store, serves request/response queries, or emits an event according to the service workflow. This pattern is also useful when a BPC client cannot directly perform a stream operation such as a SQL-based join.

The hybrid design adds a deployment and testing boundary. The client must work with the framework, and a language or API may not expose every feature. When the service stops, the external job must also stop correctly to prevent ghost processes. Debugging, rollback, and integration tests become more complex because more components participate in one workflow.

## 38. Self-check: how does a larger batch affect latency?

We increase batch.size from 16 KiB to 64 KiB. Will throughput rise and latency fall?

**Answer:** we cannot tell from the setting alone. A larger batch can reduce requests and overhead when enough records reach the same partition. At low traffic, records may wait for linger and still be sent in a partial batch; increasing batch.size does not force the producer to wait until it is full. Compression CPU, memory across partitions, hot keys, broker capacity, and tail latency also matter. Keep the workload fixed, benchmark at several rates, and compare actual batch size, request rate, p95/p99 latency, throughput, CPU, and buffer pressure.

## 39. Self-check: two sends with the same key reach two partitions

A service increases its partition count from 8 to 12. A key that used to go to partition 3 now has new records going to another partition. Can we rely on Kafka to preserve the order of the key's entire history?

**Answer:** Kafka preserves order within each partition; it does not create a total order between partition 3 and the new partition. After partition count changes, the key-to-partition mapping may change, leaving old and new records in different logs. If the business requires continuous ordering, use a fixed partitioning strategy, a migration, or application-level ordering.

## Sources and scope

The producer path from sending through batching, compression, request limits, retries, serializers, Avro, Schema Registry, partitioning, headers, interceptors, and quotas is checked against Chapter 3, physical PDF pp.91–134, of *Kafka: The Definitive Guide*, second edition. R0107 receives page credit for pp.107–114, R0115 for pp.115–122, R0123 for pp.123–130, and R0131 for pp.131–134. Pp.131–132 were inspected early to close the quota explanation but are credited only once, under R0131. Current callback behavior, defaults, quotas, partitioners, and headers are checked separately against Apache Kafka 4.4; schema evolution and wire format are checked against Apache Avro and Confluent Schema Registry documentation.

References checked: [Kafka 4.4 producer configuration](https://kafka.apache.org/44/configuration/producer-configs/), [Kafka 4.4 Partitioner API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/Partitioner.html), [Kafka 4.4 ProducerRecord API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [Kafka 4.4 ProducerInterceptor API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerInterceptor.html), [Kafka 4.4 Headers API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/header/Headers.html), [Kafka 4.4 record format](https://kafka.apache.org/44/implementation/message-format/), [Kafka 4.4 quota design](https://kafka.apache.org/44/design/design/#quotas), [Kafka 4.4 basic operations and quotas](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Kafka 4.4 monitoring](https://kafka.apache.org/44/operations/monitoring/), [Kafka Java 3.7 `UniformStickyPartitioner` deprecation](https://kafka.apache.org/37/javadoc/org/apache/kafka/clients/producer/UniformStickyPartitioner.html), [segmentio/kafka-go Writer](https://pkg.go.dev/github.com/segmentio/kafka-go#Writer), [kafka-go Java compatibility](https://github.com/segmentio/kafka-go#java), [Apache Avro specification](https://avro.apache.org/docs/current/specification/), [Schema Registry schema evolution](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html), and [Schema Registry serializers and wire format](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html).

Default values are snapshots of documentation checked on 2026-11-11 and are tied to the named client and version. Traces, workloads, and outcomes in this note are reasoned examples; no Kafka cluster or benchmark was run.
