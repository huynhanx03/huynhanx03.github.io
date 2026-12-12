---
title: "Consumers, Polling, and Offset Commits"
category: "Messaging"
tags: ["kafka", "consumer", "offsets", "poll", "delivery-semantics"]
description: "Follow a consumer's read position and committed offset through polling, processing, crashes, and restarts to see why commit order determines whether an effect is repeated or lost."
updated: 2026-11-12
translationKey: "messaging/kafka-consumer-polling-offsets-and-commits"
draft: false
---

A consumer does not receive a message and remove it from Kafka. It reads records from partition logs and keeps state describing where it will read next. That state has two parts that are easy to confuse: the position the consumer is following in its current session, and the checkpoint committed for recovery after the process stops.

We will follow one record from the moment `poll()` returns it, through the application's external effect, to the point where its offset is stored. Along the way, we will distinguish fetching from processing, the read position from the checkpoint, synchronous from asynchronous commits, and see what a crash changes.

## 1. A consumer reads the log; the application decides what a record means

Kafka stores records in order within each topic partition. A consumer fetches data from the log; Kafka does not normally delete a record as soon as one consumer has read it. Another group, or the same group after recovering from an older checkpoint, can still read it while the data is retained.

A consumer is therefore more than “a queue that has taken a message.” It is a process that tracks partitions, fetches records, interprets them, and decides how far it can safely mark them as processed. Kafka manages the log and group checkpoints; the application owns business effects such as updating an order or writing to a database.

## 2. A partition defines the boundary of a read position

Each record belongs to a topic partition and has an offset within that partition. An offset identifies a record's position; it is not a global sequence across all topics and it is not a business transaction ID.

A consumer group can divide partitions among multiple consumers. At a time, each partition belongs to at most one consumer in the same group, while a different group can read the same partition independently with its own checkpoint. The details of assignment and what happens when members join or leave are explained in [Consumer Groups, Assignment, and Rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

## 3. `subscribe()` and `assign()` select two ways to own partitions

With `subscribe()`, a consumer subscribes to topics and joins group coordination so Kafka can assign partitions. This fits multiple instances processing one data stream when Kafka should manage the work distribution.

With `assign()`, the application specifies partitions itself. The consumer does not ask the group to assign or automatically move partitions among members. This can be useful when an application has a special reason to own particular partitions, but the application must solve assignment, recovery, and coordination among instances. `assign()` does not mean that Kafka offsets are unusable: with a suitable group configuration, the application can still commit checkpoints; it is automatic membership coordination and assignment that are not being used as they are with `subscribe()`.

The Java client can also subscribe with either a topic list or a pattern. With the `classic` protocol's `subscribe(Pattern)` API, the client periodically checks the pattern against the topics in its metadata; a cluster with many topics and partitions can incur substantial metadata cost, sometimes more than the record traffic. The book also warns that this path may require broad `DESCRIBE` permission to see metadata for cluster topics even though the application reads only matching topics. Kafka 4.4 has a separate `subscribe(SubscriptionPattern)` API for the `consumer` protocol: it uses RE2/J syntax and evaluates the pattern on the server. The book's warning about client-side pattern filtering is therefore tied to the classic protocol and should not be applied unchanged to the newer API. Either way, matching topics still require appropriate read permission.

## 4. `poll()` returns records and maintains the communication loop

The application calls `poll(Duration)` to retrieve records the consumer has fetched or can fetch while it waits. The first call may cause the client to find the coordinator, join the group, and receive an assignment; rebalances and their listeners are also handled inside this loop. Errors from Kafka communication or callbacks can therefore surface from `poll`, not only from the record handler.

The poll loop is therefore the consumer's operating rhythm. The `Duration` mainly bounds how long the call waits for data; it is not a deadline for the record handler. If the application stops calling `poll` for too long while processing a batch, the group may stop seeing progress and give the partition to another consumer while a worker from the old consumer is still working. `max.poll.interval.ms` bounds the gap between polls; heartbeat/session timeouts are a different liveness signal. The note on [consumer groups and rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/) examines the assignment consequences in detail.

## 5. A `KafkaConsumer` is not a shared object for multiple threads

The Kafka Java API states that `KafkaConsumer` is not thread-safe: multiple threads must not call operations concurrently on one instance. The easiest design to reason about is to let one thread own the consumer and call `poll`, control pause/resume, seek, commit, and close it. The deliberate exception is `wakeup()`: another thread may use it to interrupt a blocked operation, usually to ask the poll loop to stop; the full shutdown sequence appears in the consumer shutdown section.

Two common designs use more than one thread. The first creates one consumer per thread. It makes per-partition ordering easy because a thread processes records in the order it receives them, but it adds connections and requests, reduces batching, and the useful consumer count is still bounded by the number of partitions.

The second keeps a poll thread and puts batches on a queue for workers. The poll thread still owns the consumer, and the queue needs a bound so slow workers cannot grow memory without limit. The application must track completion order and checkpoints: a worker finishing offset 52 does not mean we can commit past offset 51 if record 51 is still running. Confirm only the contiguous completed portion of each partition; otherwise a restart may skip unfinished work.

## 6. A returned batch is not a completed processing batch

One `poll()` call can return many records from many partitions. Once the client has handed those records to the application, its internal read position may already have advanced to the end of the batch; that does not prove the processing function has finished updating the database for each record.

Keep three events separate: a record was fetched, a record was returned to the application, and its business effect completed. The consumer knows the first two. Only the application knows the third. Committing the batch's current position by mistake is a common way to skip incomplete work after a restart.

## 7. `max.poll.records` limits how many records are returned at once

In Kafka Java 4.4, `max.poll.records` defaults to 500. It limits the number of records returned by one `poll()` call; it does not limit the number of bytes fetched from the broker or remove data already cached in the client.

Reducing records per call may help each processing cycle finish sooner. But making batches too small forces more frequent poll calls and may reduce processing efficiency. Consider worst-case processing time, desired latency, and `max.poll.interval.ms`; do not tune only from the average record count.

## 8. Fetching batches data to trade latency for throughput

`fetch.min.bytes` tells the broker how much data it should try to accumulate before returning a fetch; if the amount is not available, the broker may wait up to `fetch.max.wait.ms`. In Kafka Java 4.4, their defaults are 1 byte and 500 ms. The small default lets a fetch return quickly when data is available; increasing the threshold may produce larger batches at the cost of more waiting.

For example, with a 1 MiB threshold and a 100 ms maximum wait, the broker may respond as soon as 1 MiB is available or return the available data when 100 ms has elapsed. A larger threshold may reduce small exchanges and handling overhead on a quiet topic or with many consumers, but new records may wait close to that interval before becoming visible to the consumer.

The minimum does not force every response to reach that exact size. Per-partition limits and the total fetch limit can still make a response smaller. These settings trade request overhead, throughput, and latency; they do not guarantee that a consumer always waits for a fixed-size batch.

## 9. Fetch limits help manage memory but have a progress exception

`max.partition.fetch.bytes` sets the target data limit for each partition in a fetch; `fetch.max.bytes` sets the limit for the whole request. In Kafka Java 4.4, they default to 1 MiB per partition and 50 MiB per fetch.

These values are not absolute caps in every situation. If the first batch in the first non-empty partition is larger than the limit, Kafka may still return it so the consumer can make progress instead of getting stuck forever before a record it cannot read. A consumer can also fetch from several partitions concurrently, so the limit on one response is not the process's total memory budget. Actual memory use also depends on assigned partition count, parallel fetches, batches already cached, and broker/topic record-size settings. `fetch.max.bytes` is usually the more useful starting point when you want to bound a whole fetch response; check the largest record batch the system must read as well.

## 10. Batch processing time must fit the poll rhythm

`max.poll.interval.ms` limits the delay between `poll()` calls when group management is used. Kafka Java 4.4 defaults it to five minutes. If one processing cycle takes too long, the client leaves the group and its partitions are reassigned. Raising the limit for a long batch can avoid an incorrect eviction, but it also delays detection of a consumer that is truly stuck.

We can roughly estimate batch time by multiplying record count by per-record processing time, but we also need to measure tail latency, slow queries, service-call retries, and garbage collection. For long-running work, reduce the batch, break the work into smaller units, or use a worker pool with bounded load and ordered checkpointing. Do not merely increase the timeout to hide a stuck processing loop.

## 11. Heartbeats, sessions, and poll progress are different clocks

A heartbeat tells the broker that a member is connected; `session.timeout.ms` tells the broker how long to wait for a heartbeat before treating the member as lost. With Kafka Java 4.4 and the `classic` protocol, the defaults are a 3-second heartbeat interval and a 45-second session timeout; the heartbeat interval must be shorter than the session timeout and is typically no more than one third of it. Lowering the session timeout detects a lost connection sooner but can cause unwanted rebalances; raising it reduces false detection but delays recovery when a consumer is truly gone.

In Kafka Java 4.4, the default group protocol is `classic`; with this protocol, the client configures heartbeat and session timeouts. With the `consumer` protocol, the broker controls the corresponding intervals, so those two client settings do not apply. Under either protocol, the process may continue heartbeating while its processing thread is stuck and no longer calls `poll`; a heartbeat therefore describes membership liveness, not record completion. `max.poll.interval.ms` adds a signal about poll progress. W175 examines how these timeouts affect ownership and rebalancing.

## 12. API timeouts do not replace the poll limit

`request.timeout.ms` limits how long the client waits for one network request; Kafka Java 4.4 defaults it to 30 seconds. `default.api.timeout.ms` is the default timeout for client APIs that do not receive a timeout of their own; the default is 60 seconds and can cover request retries. `poll(Duration)` has its own duration to bound waiting for records. Both API timeout types measure something different from `max.poll.interval.ms`: how long the application may go without calling poll under group management.

If a commit times out, its outcome may need to be reconciled based on the particular API and error; do not infer from “the client ran out of time” that the broker certainly did not store the checkpoint. As with a send timeout in [Producer Retries and Idempotence](/en/notes/messaging/kafka-producer-errors-retries-and-idempotence/), the client's observation of a timeout does not settle what took effect on the broker.

## 13. Some settings describe identity, networking, and assignment

| Setting | What it is for | Boundary to remember |
| --- | --- | --- |
| `bootstrap.servers` | Initial addresses the client uses to discover the cluster | It need not list every broker and does not pin record storage to those brokers |
| `key.deserializer`, `value.deserializer` | Convert key/value bytes into application types | Both sides must agree on the data format; deserialization is covered later |
| `group.id` | Names the group the consumer joins | Instances with one ID divide work; a different ID gets independent progress |
| `client.id` | Labels the application in requests so brokers can identify the client in logs, metrics, and quotas | It is not a group ID or checkpoint |
| `client.rack` | Sends the client's location label so a broker can choose a nearby replica when configured to do so | Declaring a rack alone does not enable nearby-replica reads; partition offset order is unchanged |
| `group.instance.id` | Gives a member a stable identity for static membership | Membership recovery is covered in W175 |
| `partition.assignment.strategy` | Selects how partitions are assigned under group management | Policy and rebalance effects are covered in W175 |
| `receive.buffer.bytes`, `send.buffer.bytes` | Tune TCP socket buffers; `-1` requests the operating system default | They may help on distant, high-latency links; they do not limit the record batch returned by poll |

These settings belong to different layers. Treating them all as one “Kafka tuning” problem makes causes harder to find: a network buffer cannot fix processing time, and a client name cannot replace group identity.

To use a replica in the same rack, the consumer supplies `client.rack`, brokers expose `broker.rack`, and brokers need a rack-aware replica selector such as `RackAwareReplicaSelector`. Kafka 4.4 selects the leader replica by default, so `client.rack` alone describes location but does not guarantee a nearby fetch.

## 14. `auto.offset.reset` selects a starting point only when a checkpoint cannot be used

If a group has no valid offset, or its stored offset is outside the data still available on the broker, `auto.offset.reset` chooses what to do: `earliest`, `latest`, `none`, or `by_duration:<duration>`. Kafka Java 4.4 defaults to `latest`.

This setting does not rewind every consumer on each restart. If the current checkpoint remains valid, the consumer continues from it. `earliest` may read all data still retained; `latest` skips older data before the log end; `none` asks the application to handle the missing-offset case instead of choosing automatically.

## 15. Adding partitions can make `latest` skip records during discovery

When a topic gains a partition, a producer may write to the new partition before a consumer group discovers and receives it. If the new partition has no committed offset and reset is `latest`, the client may start at the log end and skip records written during the discovery interval.

Kafka 4.4 adds `by_duration:<duration>` to move back to a time boundary that covers the partition-discovery interval, if the duration fits the group protocol and rebalance time. This is not a replacement for a checkpoint: it applies only when an offset is missing or invalid. Choose the duration from actual discovery latency and accept that some records may be replayed.

## 16. Group offsets have a broker-managed lifetime

Committed offsets do not exist forever in every situation. In Kafka 4.4, the broker default for `offsets.retention.minutes` is 10080 minutes, or seven days; for subscribed consumers, expiry is tied to when the group becomes empty or no longer tracks the relevant topic. For a consumer using manual assignment, offsets also expire after this period since the last commit. Deleting a group or topic may remove its related checkpoint sooner.

So “a restart continues at the right place” requires two things: the data to read still exists in the log, and the checkpoint is still retained. If the checkpoint expires, the next starting point depends again on `auto.offset.reset`. Do not confuse checkpoint retention with topic-record retention; they are different policies.

The checkpoint store changed as Kafka evolved. The older consumers described in the book stored group membership, subscribed topics, and partition offsets in ZooKeeper; Kafka 0.9’s consumer interface moved this management to the brokers. With the older ZooKeeper path, every commit interval wrote offsets for each partition; a shorter interval narrowed the amount of data that could be replayed after failure but made the ensemble handle more writes. Current Kafka group coordinators append offsets to the compacted `__consumer_offsets` topic ([how Kafka tracks offsets](https://kafka.apache.org/44/implementation/distribution/)). The commit interval still affects the recovery window and request cost, but it does not create ZooKeeper write load. Kafka 4.0 removed ZooKeeper mode; see the historical architecture in the [KRaft note](/en/notes/messaging/kafka-kraft-metadata-and-controller/).

## 17. `position` is progress in this session; a committed offset is a recovery point

For each partition, the consumer keeps a `position`: the offset of the next record it will return in a later poll. The client advances this position as it hands records to the application. It also has a `committed position`: the checkpoint stored in Kafka and used on restart or after certain assignment changes.

These values often differ while the application runs. For example, poll may return offsets 41 and 42 so the position has advanced past the batch, while the application has only finished processing 41. If it commits the current position then, it may mark 42 as complete before it actually is.

## 18. A commit stores the next offset to read, not the offset just read

If record offset 41 has been processed successfully and we want to restart at the next record, the checkpoint must represent the next position to read. In a contiguous example, that could be 42. A committed offset does not mean “the record at this offset is done”; it is the starting point for resuming.

Kafka offsets are not guaranteed to be contiguous. Compaction or transactions may mean the next offset after a record is not `record.offset() + 1`. Do not increment the observed offset by one in every case; use the next position provided by the consumer or the offset of the next unprocessed record.

## 19. Auto commit saves code but does not know whether business work is finished

Kafka Java 4.4 enables `enable.auto.commit` by default and commits periodically; `auto.commit.interval.ms` defaults to five seconds. In the client described by the book, the poll loop checks whether the commit interval has elapsed. Whatever the current client's internal scheduling, the Kafka Java API requires the application to finish every record returned by a poll before the next poll or before closing the consumer. The client knows that it returned records; it does not ask the database whether their business effects committed.

If the application polls again or closes the consumer while some records from the previous batch remain unfinished, the checkpoint may move ahead of completed effects. After a crash, the consumer resumes after that checkpoint and the unfinished work may be skipped. If a crash happens while the checkpoint still trails effects that already ran, records may be delivered again and effects can repeat. `close()` may also commit current offsets when auto commit is enabled and the commit finishes within the close timeout. Auto commit fits only when the application processes each batch at the required pace and accepts its recovery window; for side effects that need control, disable it and choose checkpoints deliberately.

## 20. A manual commit should follow what has been confirmed

For a record that updates a database, the easiest flow to reason about is: successfully process the database transaction, then commit the Kafka offset. If the commit fails or the process dies between the two steps, the record may be read again; the application must make repeated handling safe.

The reverse flow—commit first, then update the database—may skip the record if the process dies after commit but before the effect. This is why a commit cannot be treated as a general business receipt. The note on [ACID and transaction boundaries](/en/notes/database/acid/) explains why a database transaction only covers operations inside that database transaction.

Figures 4-8 and 4-9 put the checkpoint beside the last record processed. Assume one partition has consecutive offsets 0–11 and the application has finished processing only through offset 10:

| Processing completed through | Committed next offset | What happens on restart |
| --- | --- | --- |
| 10 | 7 | The consumer reads again from 7; some effects may repeat, but unfinished work was not checkpointed past. |
| 5 | 12 | The consumer resumes at 12; offsets 6–11 are skipped even though processing did not finish. |

This example uses consecutive offsets to make the two directions of error visible. Kafka does not guarantee a record at every offset. For example, after processing record offset 41, an application may commit position 42 even if the next record returned by `poll()` has offset 47; the consumer scans past the empty positions. `record.offset() + 1` is the log position after the current record, not a claim that a record exists there. For a fully processed batch, Kafka Java 4.4 provides `ConsumerRecords.nextOffsets()` to obtain the next position for each partition together with its leader epoch. If only part of a batch has completed, commit only the position after the contiguous completed prefix; do not commit the end of the batch while a record remains unfinished.

## 21. `commitSync()` waits for the result and reports errors to the caller

`commitSync()` blocks the current thread until the commit succeeds, an unrecoverable error occurs, or the timeout expires. Without an offset map, Kafka Java commits the offsets returned by the most recent `poll()`; an overload taking a map lets the application specify a position for each partition. In Kafka Java 4.4, the no-argument overload uses `default.api.timeout.ms` as its default timeout; an overload taking `Duration` accepts a separate limit.

The book's example processes the whole batch before calling `commitSync()`. If the database effect is complete but the commit is not stored, the group may read again from its older checkpoint; if the application commits before the batch is complete, a restart may skip unfinished records. Waiting for the result puts the commit request on the processing path and can lengthen the poll cycle; a `TimeoutException` still does not prove that the broker failed to store the checkpoint.

## 22. `commitAsync()` reduces waiting time but its errors need an owner

`commitAsync()` sends a commit and returns before the broker responds. A callback receives an error if one is provided; without a callback, an error may be discarded. Asynchronous does not mean “succeeded”; it changes when the application learns the result.

Consider two checkpoints in order: the application sends position 2000 but receives no confirmation; it then processes more and sends 3000, which the broker confirms. If an old callback causes the application to resend 2000 after that, the checkpoint can move backward and a range of processed work can be replayed. Kafka Java 4.4 sends asynchronous commits and invokes their callbacks in call order, but application-scheduled retries must still discard an old request once a newer checkpoint exists. One option is a monotonically increasing sequence number per commit; retry only if the failed request remains the newest one. Always record failures through a callback or metric.

## 23. Combine async and sync at a boundary that needs confirmation

A processing loop can commit asynchronously at intervals to avoid blocking after every batch, then call `commitSync()` at a boundary where it needs to know the result, such as before closing the consumer or giving up a partition. In Kafka Java 4.4, the guarantee that earlier asynchronous commits finish before `commitSync()` returns applies only when the consumer uses the new `group.protocol=consumer`.

Check the protocol condition and the client API actually in use instead of generalizing this guarantee to every version or library. Put the final commit at the right point in the lifecycle; shutdown cannot repair unfinished work or an incorrect side-effect order.

## 24. Commit a separate offset for each partition

One poll may contain records from multiple partitions, and each partition may have different progress. The API accepts a map from `TopicPartition` to `OffsetAndMetadata`, so each partition can be committed at its own next position instead of being collapsed into one offset. If the application has processed record offset 5000 from `customers-3` and wants the next read to start after it, that partition's checkpoint is 5001; the application tracks separate progress for other partitions.

Kafka Java 4.4 provides `ConsumerRecords.nextOffsets()` to get the next position for each partition whose position advanced in the poll; the metadata can include the leader epoch. If a batch is processed sequentially and every record completes, this map avoids assembling the checkpoint by hand. If only part of a batch succeeds, commit the offset of the next unprocessed record instead of committing the end-of-batch map and skipping unfinished work. With `subscribe()`, commits must belong to partitions currently assigned to that consumer.

## 25. Parallel processing should commit only the completed prefix

Suppose one partition returns records 50, 51, and 52 to three workers. The worker for 52 finishes first, while 51 is retrying. Committing the position after 52 now would cause a restart to begin after unfinished work for 51, even though its database update never happened.

Track completion by partition and commit only through the continuous completed sequence. If 50 and 51 are done but 52 is not, the checkpoint may advance to the next record after 51; if 51 is unfinished, completing 52 alone is not enough to pass it. This requires buffering completion state, bounding workers, and coordinating when a partition is revoked; if parallelism is unnecessary, sequential processing is simpler.

## 26. Follow an order through polling and processing

Assume the illustrative records in `orders-0` are offset 40 `OrderCreated`, 41 `PaymentCaptured`, and 42 `OrderPacked`. The consumer has committed 41, meaning it will resume from position 41. One poll returns records 41 and 42; the in-session position may already have advanced to the position after the batch.

The application handles `PaymentCaptured` by writing the payment status to the database. That effect succeeds, but the process stops before committing a new checkpoint. This is the trace's assumption; the offsets are contiguous only for ease of explanation and do not imply that every real partition has consecutive offsets.

## 27. A crash after the side effect but before commit usually causes replay

After the process starts again, Kafka uses the stored checkpoint 41. `PaymentCaptured` is delivered again even though the database already applied its effect once. The consumer cannot know that the database finished because the Kafka commit and database transaction are separate boundaries.

This is a common commit-after-effect choice: prefer not to skip unfinished work, while accepting that it may be replayed. If the operation charges money or creates a shipment, repeated handling must be blocked or merged by an atomic business rule where the effect is stored.

## 28. Reverse the order: committing before the database can lose the effect

Keep record 41, but change the order: the application commits offset 42 first, then updates the database. If the process stops just after the commit, Kafka starts at 42 on restart; `PaymentCaptured` is not delivered again under that group checkpoint even though the database never stored the payment.

So commit-after-effect trades toward replay/duplicates; commit-before-effect trades toward missing/lost effects. No offset placement creates exactly-once behavior between Kafka and a database by itself. The answer depends on whether the business can better tolerate replay or omission, and what additional mechanism protects the effect.

## 29. Make repeated effects safe at the business boundary

A common pattern is to store `eventId` in an inbox table with a unique constraint in the same database transaction as the business update. When Kafka redelivers an event, the transaction finds the ID and avoids repeating the effect; the consumer can then commit its offset. If the database transaction succeeds but the Kafka commit is lost, replay is still deduplicated in the database.

This guarantee belongs to the application design when the operations share one database transaction and the key is actually unique; the Kafka offset is not part of that transaction. [Producer Retries and Idempotence](/en/notes/messaging/kafka-producer-errors-retries-and-idempotence/) covers retries on the sending side; a Kafka transactions note will separately discuss how to group operations inside Kafka.

## 30. Restart starts from a checkpoint that is still valid

When a new process joins a group, it recovers the committed offset for its assigned partition if the checkpoint still exists and remains within the log's range. The new process's consumer position is initialized from that point, and `poll()` continues fetching records.

If the committed offset has expired or the log has deleted that position, the consumer needs a reset policy or reports an error according to `auto.offset.reset`. A restart therefore does not mean “read from the beginning” and does not mean “never repeat”: the starting point depends on the checkpoint, reset policy, and data still retained.

## 31. `seek` changes the current position; it does not commit a new checkpoint

`seek(partition, offset)` changes the consumer's **local position**: the offset that will be used as the starting point for its next fetch. It does not change the log or write a checkpoint to Kafka. Suppose the consumer has committed offset 12. After the partition is assigned, the application calls `seek(partition, 20)`. The next poll starts at 20, but the committed offset remains 12 until the application commits a new value.

These two positions answer different questions:

| State | Question it answers | Changed by |
| --- | --- | --- |
| Current position | Where does the next fetch start? | `seek`, `seekToBeginning`, `seekToEnd`, or polling |
| Committed offset | Where does the consumer recover after a restart? | `commitSync`, `commitAsync`, or auto commit |

So, seeking backward to 8 and processing from there may replay data; if the process dies before a new commit, the next run returns to checkpoint 12. Seeking forward to 20 may intentionally skip earlier records; if the application commits the new position, the next run resumes there. Offsets need not be consecutive, so the numeric gap does not tell you exactly how many records were skipped.

`seek` requires the partition to be assigned to the consumer. `seekToBeginning()` and `seekToEnd()` apply the same idea to the specified partitions. Use them when the replay or inspection goal is clear, and decide which checkpoint to save and how to handle repeated side effects.

## 32. Looking up an offset by time differs from choosing a reset policy

Suppose we need to replay data from 10:00 after an incident. Each partition has its own sequence of offsets and timestamps; choosing one offset for the whole topic would be wrong because an offset is meaningful only within its partition.

| Partition | A few records `(offset, timestamp)` | Lookup result from 10:00 |
| --- | --- | --- |
| `orders-0` | `(40, 09:58)`, `(44, 10:03)` | offset `44` |
| `orders-1` | `(81, 09:59)`, `(82, 10:04)` | offset `82` |

`offsetsForTimes` looks up each partition separately and returns the first offset whose timestamp is equal to or later than the requested time. It does not promise a record stamped exactly 10:00. The result is metadata; it does not move the consumer's position. After each partition is assigned, the application calls `seek` with the result and then polls from that point. If a partition has no matching record, its result may be `null`; the application must decide whether to skip that partition, read from its beginning or end, or report that the desired data is unavailable.

The timestamp lookup is a blocking call that waits for the broker. A timestamp is also a property of a record, not an absolute business clock: its value depends on how the producer created the record and on the topic's timestamp configuration. For precise recovery, record the requested time, partition, offset found, and the decision for null results or timeouts.

`auto.offset.reset` does something different: it selects a starting point when there is no valid committed offset, for example when no checkpoint exists yet or it falls outside the retained data. Timestamp lookup is an explicit replay decision made by the application. Neither can recover records that retention has already removed.

**Check your understanding.** `offsetsForTimes` returns offset 44 for `orders-0`. Does that mean Kafka has saved checkpoint 44?

**Answer:** No. We have only looked up a candidate starting position. Once the partition is assigned, `seek` changes the local position to 44; only a commit saves a checkpoint for the next run.

## 33. A rebalance listener is for handing off a partition, not guessing about effects

`ConsumerRebalanceListener` runs inside a `poll()` call on the thread that owns the consumer. When assignment is about to change, it gives the application a chance to checkpoint completed work, clean local state, or close resources before losing a partition. After a new partition is assigned, the corresponding callback lets the application load state or prepare a seek before fetching resumes.

Commit only a checkpoint for work that is known to be complete; an old worker may still be running after ownership moves. Keep callbacks short so the owner thread can return to polling. A revoked partition allows an orderly handoff; if a partition has already been lost, do not assume the consumer still has permission to commit it. Stop or await old work, or fence its effects through application design.

The book's example passes a listener to `subscribe`, then commits tracked offsets in `onPartitionsRevoked` before the handoff. When the poll loop ends, `finally` performs one last synchronous commit before closing the consumer. Both steps are safe only when the offset map represents completed processing; do not use the end position of an entire batch while a worker is still running. The companion [Consumer Groups, Assignment, and Rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/) note explains callback order and eager/cooperative differences in detail.

## 34. Stop a consumer by waking up poll and closing its resources

The consumer often waits for data inside `poll()`. If the application management thread only sets `stopping = true`, the consumer may not see the flag until the poll timeout expires. `wakeup()` lets another thread wake a poll that is waiting. This is the only thread-safe exception on `KafkaConsumer`; all other operations must still be performed by the consumer-owning thread.

The following snippet shows only the shutdown boundary; declarations/imports and `processAndFinish` are omitted:

```java
AtomicBoolean stopping = new AtomicBoolean(false);

try {
    while (!stopping.get()) {
        ConsumerRecords<String, String> records =
            consumer.poll(Duration.ofMillis(500));
        processAndFinish(records);
    }
} catch (WakeupException e) {
    if (!stopping.get()) throw e; // a wakeup outside shutdown is an error to handle
} finally {
    consumer.close();
}

// Called from the shutdown thread:
stopping.set(true);
consumer.wakeup();
```

If no thread is currently blocked in an operation that can be woken, `wakeup()` causes the next applicable call to throw `WakeupException`. The consumer therefore ignores that exception only after the shutdown flag is set; otherwise it could hide a real failure. The consumer-owning thread then calls `close()` in `finally` to release connections and leave the group.

Waking `poll()` does not cancel application work that is already running. If a batch has been sent to other workers, the application needs to wait for or cancel those workers according to its policy, commit only completed work, and then close the consumer. `close()` is not proof that a business side effect finished. In Kafka Java 4.4, `close(CloseOptions)` waits up to 30 seconds by default; with auto commit enabled, closing may commit the current position if it completes within that time. With manual commits, save a safe checkpoint before closing.

## 35. A deserializer turns bytes into application values

The broker stores keys and values as bytes; it does not know whether those bytes represent a `Customer`, a JSON string, or an integer. A producer uses serializers to turn each part into bytes; a consumer uses `key.deserializer` and `value.deserializer` to reconstruct values. Both sides must understand the same **wire format**—the byte-level contract—not necessarily use the same programming language or application class.

```text
producer's Customer
    → serializer
    → bytes in a Kafka record
    → consumer's deserializer
    → value received by application logic
```

Key and value are separate paths and can use different deserializers. For example, a producer may send a value as UTF-8 JSON while the consumer is configured with an Avro deserializer. The record can still be in Kafka, but the consumer cannot interpret its bytes as the format it expects. This is a serialization contract failure, before database work or business rules run.

The value `null` also needs to keep its meaning. The Kafka Java API recommends that a deserializer return `null` for a `null` byte array; in a compacted topic, a null value can be a tombstone that requests deletion of a key. Do not turn `null`, an empty byte array, and malformed data into the same default object. After successful decoding, the application still checks its own business rules.

## 36. Custom deserializers and Avro need a clear contract

A custom deserializer implements the byte-to-field contract. For example, an illustrative format might store a 4-byte `id`, a 4-byte name length, and then exactly that many UTF-8 bytes for `name`. Before creating an object, the decoder must check that the payload contains both integers, the length is nonnegative, the declared length matches the remaining bytes, and any version tag used by the format is supported.

```java
Customer decode(byte[] data) {
    if (data == null) return null;
    if (data.length < 8) {
        throw new SerializationException("Customer payload is truncated");
    }

    ByteBuffer input = ByteBuffer.wrap(data); // this format uses the default byte order
    int id = input.getInt();
    int nameLength = input.getInt();
    if (nameLength < 0 || nameLength != input.remaining()) {
        throw new SerializationException("Invalid customer name length");
    }

    byte[] nameBytes = new byte[nameLength];
    input.get(nameBytes);
    String name = new String(nameBytes, StandardCharsets.UTF_8);
    return new Customer(id, name);
}
```

This is the core boundary-checking logic; imports, the plain-data `Customer` model, and class registration are omitted. A real system should enforce a maximum size, decide whether invalid UTF-8 is acceptable, and throw a serialization error instead of returning a fake customer. `new String(..., UTF_8)` replaces malformed UTF-8 bytes with a replacement character; if the format requires rejecting invalid bytes, use a decoder configured to report errors. Fields such as `name` still need business validation in the service or use-case layer after decoding.

A deserialization failure can prevent the consumer from delivering a record to business code. If the process restarts and reads the same offset again, a malformed payload can repeatedly stop progress. Define an error path—stop and fix the producer, quarantine the record, or skip it under an explicit policy after recording enough information—and advance the checkpoint only when that decision matches the data requirements. Do not swallow the error and return an empty object, because the consumer may then commit as though processing succeeded.

Kafka Java deserializers created from a configured class generally need a no-argument constructor; the API also exposes `configure` and `close` for configuration and resources. The book warns that custom serializers and deserializers tightly couple producers and consumers to a private wire format, which can become fragile as more applications read and write it. Design a custom byte layout only for a clear reason and with a plan for versioning. Otherwise, prefer a widely used format such as JSON, Thrift, Protobuf, or Avro with a suitable compatibility policy. A shared format does not automatically solve schema changes, but it avoids inventing the entire contract yourself.

With Avro in the Confluent ecosystem, the producer-side serializer registers or looks up a schema according to its configuration; the consumer uses `KafkaAvroDeserializer` and the corresponding Schema Registry URL to decode the record. A Confluent payload contains a magic byte, a schema ID, and the encoded Avro data. The deserializer uses that ID to retrieve the schema instead of requiring every message to carry the entire schema. This is Confluent's wire format, not a format every Kafka client understands by itself.

```java
Properties props = new Properties();
props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG,
          StringDeserializer.class.getName());
props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG,
          KafkaAvroDeserializer.class.getName());
props.put("schema.registry.url", "http://localhost:8081");
props.put("specific.avro.reader", true);

KafkaConsumer<String, Customer> consumer = new KafkaConsumer<>(props);
// After poll(), record.value() has the generated Customer type.
```

This is an Avro configuration fragment; broker, group, subscription, error-handling, and close setup are omitted. `Customer` must be generated from the schema and implement `SpecificRecord`. With `specific.avro.reader` enabled, the deserializer returns that concrete class; without it, the default path returns a `GenericRecord`. `KafkaAvroDeserializer`, the registry URL, and this option come from Confluent's library. This note follows the consumer read path; [Producer, Partitioning, Batching, and Compression](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/) explains the producer-side schema contract and how schemas change over time.

## 37. Manual partition assignment fits application-managed ownership

With `subscribe()`, a consumer relies on a group to manage membership and divide partitions. With `assign()`, the application names the partitions itself; the two methods are mutually exclusive on one consumer. To commit checkpoints to Kafka, the consumer can still have a `group.id`; that ID names the checkpoint and does not make `assign()` participate in automatic group assignment. An administrative tool can ask for metadata with `partitionsFor(topic)`, build a list of `TopicPartition` values, and assign it before polling:

```java
List<PartitionInfo> metadata = consumer.partitionsFor(topic);
List<TopicPartition> assigned = new ArrayList<>();
for (PartitionInfo partition : metadata) {
    assigned.add(new TopicPartition(topic, partition.partition()));
}
consumer.assign(assigned);

while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
    for (ConsumerRecord<String, String> record : records) {
        handle(record); // this example processes records sequentially
    }
    consumer.commitSync(); // commit only after the whole batch succeeds
}
```

This is the core flow; imports, declarations for `topic` and `running`, `handle`, configuration, and `close` are omitted. If `handle` throws, the loop does not reach `commitSync()`. Because this example is sequential, committing after the batch can follow the completed work. With parallel processing, do not commit the highest position merely because a later record finished; track each partition's last continuously completed offset, as explained in the earlier commit sections.

`assign()` does not join the group protocol for work sharing, rebalancing, or automatic partition transfer when a process leaves. If the group gains a partition after the metadata query, the consumer does not acquire it automatically: the application must query metadata again and call `assign()` with the updated list. A consumer can set `group.id` to commit checkpoints to Kafka while still deciding assignments itself; without a group ID, it must store progress elsewhere. Multiple instances need their own coordinator or locking mechanism to avoid processing the same partition. If independent manual consumers commit for the same group and partition, their checkpoints can overwrite each other, so choose group IDs and ownership deliberately.

This approach fits administrative tasks, bounded reads, or an application with its own coordinator. For a typical consumer service, `subscribe()` is usually a better fit because Kafka can manage membership and assignment; the application still has to handle in-flight effects safely during a rebalance.

## 38. Self-check: commit before or after the effect?

A consumer updates `orders` in PostgreSQL and then commits its Kafka offset. The process dies after PostgreSQL commits but before Kafka stores the checkpoint. What happens on restart, and what prevents the update from being repeated?

**Answer:** Kafka may redeliver the record from the older checkpoint because the commit was not confirmed. If the database update is not protected, it may run twice. Store `eventId` and the business update in one database transaction so replay recognizes the event as already handled; then the consumer commits the offset. If the order is reversed, committing Kafka before PostgreSQL can cause a crash in between to skip a record whose effect was never stored.

## 39. Summary and source scope

`poll()` returns records to the application and maintains the consumer's operating rhythm; an advancing position does not mean a side effect has finished. A committed offset is the recovery checkpoint and represents the next record to read. Committing after an effect protects against skipping unfinished work but allows replay; committing before it may lose the effect. Auto commit, parallel processing, reset policy, retention, and rebalance all affect where a safe checkpoint lies. A deserializer defines which bytes become a record and must reject malformed payloads under an explicit policy; Confluent Avro connects records to a Schema Registry ID. `assign()` lets an application choose partitions, while also making it responsible for discovering new partitions, coordinating instances, and storing checkpoints.

The consumer, poll loop, fetch tuning, offset, commit, seek, shutdown, deserialization, and standalone-assignment material is synthesized from Chapter 4, PDF pp.135–188, of *Kafka: The Definitive Guide*, 2nd edition. Figures 4-1 through 4-9 were reviewed with their surrounding pages. Chapter 10 of *Building Event-Driven Microservices* provides context about producer/consumer microservices and external state; the offset, commit, and replay mechanics in this note come from Chapter 4 and official Kafka documentation. The Chapter 10 pages were read in an earlier work order and are not counted again in this note's new page total.

Current behavior and defaults were checked separately against Kafka 4.4 documentation: [KafkaConsumer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html), [ConsumerRecords Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecords.html), [Deserializer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/serialization/Deserializer.html), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), and [Consumer Offset Tracking](https://kafka.apache.org/44/implementation/distribution/). Avro details were checked separately against [Confluent Platform 7.9 documentation for Avro serializers, deserializers, and Schema Registry](https://docs.confluent.io/platform/7.9/schema-registry/fundamentals/serdes-develop/serdes-avro.html); this is Confluent documentation, not the Apache Kafka core API. Defaults are identified as Java client or broker settings for Kafka 4.4, not universal rules across clients. The order trace is a reasoned example and was not run against a Kafka cluster.
