---
title: "Kafka Replication, ISR, and Acknowledgements"
category: "Messaging"
tags: ["kafka", "replication", "isr", "acks", "durability"]
description: "Follow a write through the leader, followers, ISR, and producer configuration to see what Kafka protects when a broker fails."
updated: 2026-11-12
translationKey: "messaging/kafka-replication-isr-and-acknowledgements"
draft: false
---

In [Kafka brokers, log segments, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/), we followed a record into a broker log. This note addresses the next question: when a producer receives a successful response, which replicas have caught up with that record, and what kinds of failures can the cluster withstand?

The answer does not live in one setting. It comes from the replication factor, ISR membership, high watermark, leader election, `acks`, `min.insync.replicas`, producer retries, and the way an application handles an uncertain result. We will trace each boundary to see what Kafka promises and which assumptions remain.

## 1. “Write succeeded” needs a boundary

An application may call `send`, receive a successful callback, and then write business state to a database. Failures can occur between those steps: the record never reaches a broker, the leader accepts it before a follower catches up, the broker replies but the response is lost, or a consumer handles the record without saving its offset.

So “success” needs a specific milestone. This note focuses on the point when the producer receives Kafka’s acknowledgement. That milestone describes a write to one partition under the configured policy; by itself, it does not confirm that another service has performed the business operation.

## 2. Replication factor is the number of replicas assigned to a partition

When a partition has a replication factor of three, Kafka intends to maintain three replicas across three brokers. One replica is the leader at a time; the others are followers. A third copy increases the chance of recovery while adding storage, network, and catch-up work.

The replication factor describes the assigned replicas. It does not say that all three are always online or synchronized. The current state is represented by the ISR set. [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/) explains a partition as the scope of ordering; replication protects copies of that scope. Each additional replica stores roughly another copy of the data and requires followers to receive it over the network. For a 10 MB/s write stream, inter-broker replication payload is roughly `(RF − 1) × 10 MB/s`: about 10 MB/s at RF=2, 20 MB/s at RF=3, and 40 MB/s at RF=5. This is an intuition-building estimate before protocol overhead, batching, compression, or network limits. More replicas increase recovery options but also traffic and, when writes wait for every current ISR member, potentially the wait time.

Do not turn “RF=N can tolerate N−1 broker failures” into an unconditional promise. A sufficiently up-to-date ISR copy must remain, election must be able to choose it, and `min.insync.replicas` must permit writes; otherwise Kafka may preserve data by rejecting new writes. Kafka 4.4 defaults `default.replication.factor` to 1, so do not assume a newly created topic has RF=3. Inspect the effective configuration and actual replica assignment ([Kafka 4.4 broker configs](https://kafka.apache.org/44/configuration/broker-configs/)).

## 3. The leader accepts writes and followers replicate the log

A producer sends a record to the partition leader. The leader validates the request, assigns an offset, and appends the batch to its log. A follower fetches data from the leader and appends it to its own replica log. The write path therefore starts at a specific leader, while its safety depends on the replication state that follows.

Each partition has its own leader; a broker can lead some partitions and follow others. When a broker fails, Kafka may elect a new leader for each affected partition. There is no single cluster-wide leader that receives every business record.

## 4. Followers actively fetch data from the leader

In the Kafka model described by the book, a follower sends fetch requests to the leader to retrieve missing log data. The leader does not need to push every record to each follower through a separate per-record call. Fetches are batched to use network and sequential I/O efficiently.

This pull model also explains why a follower can fall behind: its connection may fail, it may lack resources, it may be restarting, or it may need to catch up with a large backlog. “A copy exists on another broker” describes its location; it does not tell us how far that copy has progressed. A fetch request carries the next offset the follower wants to receive. Because these requests arrive in order, the leader can use the most recently requested position to track how far the follower has caught up. This does not mean every follower runs at the same speed or has flushed every byte to its device.

## 5. A replica’s log end offset shows its progress

Each replica has a log end offset (LEO), the next offset it will use when appending a record. If the leader’s LEO is 501, the next record may receive offset 501; if the follower’s LEO is 498, it is missing log data starting around offset 498.

LEO is the end boundary of a replica’s log, not the number of records currently in the cluster. Compare progress within the same partition. Offsets from two different partitions do not form a global order.

## 6. ISR contains replicas currently considered in sync

ISR means in-sync replicas: the leader and followers Kafka currently considers caught up enough to participate in replication decisions. With a replication factor of three, one state might be ISR = {B1, B2, B3}; after B3 falls behind, the ISR could shrink to {B1, B2}.

ISR is not another name for the replication factor. RF describes the configured replicas; ISR describes the members meeting the synchronization condition at a particular time. When reading operational data, look at assigned replica count, current ISR membership, and the leader serving the partition.

## 7. “In sync” is a policy with a threshold

Brokers use fetch activity and offset progress to decide whether a follower remains in sync or has fallen behind. Kafka 4.4 uses `replica.lag.time.max.ms`: the leader removes a follower from the ISR if it has not sent a fetch request or caught up to the leader’s log end offset within the configured interval. Kafka 4.4 defaults this setting to 30 seconds ([Kafka 4.4 broker configs](https://kafka.apache.org/44/configuration/broker-configs/)). The book describes an older ZooKeeper model: a follower had to keep its session active with roughly 6-second heartbeats and fetch/catch-up within windows of about 10 seconds. Kafka 2.5 raised the default `zookeeper.session.timeout.ms` from 6 to 18 seconds and the follower lag threshold from 10 to 30 seconds. Kafka 4.4 uses KRaft as the default metadata mode; for current brokers, `replica.lag.time.max.ms` still defaults to 30 seconds. The ZooKeeper values in the book explain the history of ISR membership, not today’s configuration. Both approaches consider elapsed time and progress, not a fixed offset distance.

This differs from a simple rule such as “remove a follower that is exactly N records behind.” A low-traffic partition may need to distinguish elapsed time from the amount of data waiting. A threshold that is too short can make ISR membership fluctuate during network hiccups; one that is too long can keep an ineffective follower in ISR longer than useful.

## 8. ISR shrinks when a follower falls behind

When a follower exceeds the lag threshold, the leader and controller update the state so that the follower no longer counts as part of ISR. This reduces the number of replicas a write with `acks=all` must wait for. If the remaining ISR still meets `min.insync.replicas`, the producer may continue writing under that policy.

ISR shrinking because a follower is slow does not mean a record has already been lost. It means Kafka no longer relies on that follower as an in-sync copy for the current decision. The follower may recover from a fault, restart, or network interruption and then catch up with the log.

## 9. A follower rejoins ISR after catching up

A returning broker usually needs to fetch missing log data before it is considered in sync again. Once the follower catches up under the leader’s rules, ISR may expand. A broker being “online” is not enough to conclude that its replica is ready to participate in a write using `acks=all`.

Watch ISR shrink and expansion rates together with recovery time. Repeated shrinking and expanding may point to network, disk, garbage collection, CPU, or timeout problems. Increasing a timeout can hide a symptom; it does not make the follower process data faster. The book’s callout describes older ISR flapping caused by oversized requests and long JVM garbage-collection pauses that interrupted ZooKeeper connections; it says this became less common in the releases current when the book was written. Treat that as historical context for a failure mode, not as proof that a modern cluster cannot flap.

## 10. The high watermark marks the replication-confirmed part of the log

When the leader serves a follower with a Fetch response, it also propagates the current high watermark so the follower knows which records have committed. Because this boundary travels through a fetch round trip, a follower may expose a new record later than the leader. [KIP-392](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/95653762/KIP-392+Allow+consumers+to+fetch+from+closest+replica) describes committed-data visibility and the latency introduced by follower fetches. The high watermark (HW) is the boundary up to which ordinary consumers can read a partition. Kafka makes the log visible to consumers only after replication has confirmed data up to that boundary. While a follower is behind, the leader’s LEO can move beyond the HW.

Treat the HW as a boundary: records with offsets below it may be considered committed under the replication protocol; the record at the HW itself is still outside the published range. This is one reason a consumer may not yet see bytes that the leader has appended.

## 11. LEO, high watermark, and consumer offset answer different questions

LEO says how far a replica has appended its log. HW says which part is exposed as sufficiently replicated for reading. A consumer offset says where a consumer group intends to continue. These values can differ without contradicting one another.

If a consumer offset has passed a record, that says something about group progress; it does not prove that every replica durably stored it. If the leader’s LEO is ahead of HW, the tail is still awaiting replication confirmation. During an incident, ask which value is being measured instead of calling all of them “the offset.”

## 12. Producer acknowledgement and consumer visibility are separate milestones

The producer receives a response according to `acks`, while consumers read according to the replication boundary and, when transactions are involved, the transaction state. In current Kafka, a record is not visible to consumers until the replica and relevant `min.insync.replicas` condition is met; transactions also have a separate LSO boundary.

Therefore, producer success should not be read as “every consumer has seen the record.” A consumer may be behind, may use `read_committed`, or may still be processing an earlier offset. Here, replication-committed means the record passed the replication boundary; that is separate from transaction state. A `read_uncommitted` consumer may read an aborted transaction’s record once it has passed replication, while `read_committed` uses the last stable offset to withhold records from open transactions and filters aborted records. [Kafka brokers, log segments, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) also distinguishes HW, LSO, and log start offset.

## 13. Replication withstands failures within a specific model

Replication protects records against some individual broker failures when a replica with enough data remains available. The number of copies, their placement, the number of replicas in ISR, and leader selection together define the failure window. State the model explicitly, such as “one broker may fail while at least one in-sync copy remains available.”

Kafka states a narrower guarantee: a committed record is not lost as long as at least one ISR replica remains alive and can be used to continue. This does not cover every simultaneous failure. If all copies lose data, no sufficiently up-to-date replica can be selected under the current election policy, an application deletes the wrong record, or every copy shares one failure domain, the configured RF alone cannot guarantee safety ([Kafka 4.4 Design](https://kafka.apache.org/44/design/design/)). `acks=all` and `min.insync.replicas` together define which copies the producer waits for; rejecting writes when ISR falls short can protect data rather than indicate a setting to disable.

## 14. Place replicas across brokers and failure domains

Kafka can distribute replicas across brokers and use `broker.rack` to reduce the chance that one rack or availability-zone failure removes every copy of a partition. Replica assignment attempts to span as many racks as possible: a partition can use at most `min(number of racks, RF)` distinct racks. If racks have unequal broker counts, racks with fewer brokers may hold more replicas and carry more storage and replication traffic ([Kafka 4.4 rack-aware operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [`broker.rack`](https://kafka.apache.org/44/configuration/broker-configs/)).

When choosing RF, consider disk capacity, replication traffic, tail latency, and the failure level the organization needs to tolerate. Increasing RF increases resource use; reducing it reduces room to recover when a broker fails. The configuration only helps when replicas are placed across the failure domains the system needs to survive.

## 15. `acks` defines what the producer waits for

`acks` is the producer’s response policy. It determines how much the producer requires the leader to receive before considering a request complete. It affects latency and the amount of replication awaited, but it does not replace the replication factor or leader-election policy.

Kafka 4.4 documents `0`, `1`, and `all`; `-1` is an alias for `all`. The current producer-config default is `all`, but deployments should check which client version they run and whether any setting overrides it.

## 16. With `acks=0`, the producer waits for no broker acknowledgement

With `acks=0`, the producer places data in the socket buffer and considers it sent without waiting for a broker response. The client cannot know whether the broker received the record, so it cannot reliably retry based on a reported broker failure; the record’s returned offset is -1 in the current documentation.

This only shortens the producer’s acknowledgement wait; it does not make a record visible to consumers sooner by itself. In Kafka 4.4, consumers still read a record only after it has been replicated to the current ISR and the `min.insync.replicas` condition is met. `acks=0` leaves the producer unable to know where the request went, so a producer response cannot establish the record’s state ([producer config](https://kafka.apache.org/44/configuration/producer-configs/), [topic config](https://kafka.apache.org/44/configuration/topic-configs/)). This fits only when losing a record is an acceptable outcome or the application has another recovery path.

## 17. With `acks=1`, the leader responds after its local log append

With `acks=1`, the leader appends the record to its own log and responds without waiting for the full ISR to acknowledge it. If the leader fails immediately after the response, before another follower has replicated the record, the new leader may not have it.

This can reduce replication wait in exchange for a risk window where the leader is the only copy that received the record. The producer may receive success before a follower catches up; that success does not prove the record has passed the high watermark or become visible to consumers. In Kafka 4.4, consumer visibility still waits for the replication and `min.insync.replicas` conditions, regardless of the producer’s `acks` setting ([producer config](https://kafka.apache.org/44/configuration/producer-configs/), [topic config](https://kafka.apache.org/44/configuration/topic-configs/)). “Appended to the local log” also does not mean every hardware layer has forced the data to durable media; we separate those ideas in the section on flush.

## 18. With `acks=all`, the leader waits for the current ISR

`acks=all` asks the leader to wait for the replicas currently in the partition’s ISR to acknowledge the record. It does not mean waiting for every replica ever assigned, regardless of whether that replica is currently outside ISR. If ISR has three members, all three are awaited; if ISR has two, those two are awaited.

This gives a stronger replication acknowledgement when the ISR and failure model fit the requirement. It can also make writes slower or return errors when replicas fall behind. Kafka 4.4 treats `all` and `-1` as equivalent in producer configuration.

## 19. “All ISR” differs from “every configured replica”

Suppose RF=3 but one follower was removed from ISR for falling behind. Then `acks=all` waits for the remaining ISR; it does not wait until the outside replica catches up before replying. This lets the cluster continue writing when a copy has a problem, provided `min.insync.replicas` is still satisfied.

So `acks=all` alone does not tell us the minimum number of copies required. Read it together with `min.insync.replicas` and the actual ISR at request time. Ignoring one of these three factors leads to a mistaken view of the partition’s remaining safety margin.

## 20. `min.insync.replicas` sets a write admission threshold

`min.insync.replicas` specifies the minimum number of ISR members for a write using `acks=all` to succeed. For example, with RF=3 and min ISR=2, the cluster may write with two ISR members, but will refuse an `acks=all` write when ISR shrinks to one.

Min ISR is a safety/availability threshold, not the exact acknowledgement count in every situation. When ISR has three members and min ISR is two, `acks=all` still waits for all three current ISR members. The threshold determines when there are too few in-sync replicas to accept another write. Kafka 4.4 defaults topic `min.insync.replicas` to 1, so RF=3 alone does not mean Kafka always requires at least two copies. To accept writes only while at least two ISR members remain, set min ISR to at least 2 and use `acks=all`. ELR can change part of this condition’s semantics, so clusters using ELR need the version-specific rules ([Kafka 4.4 topic configs](https://kafka.apache.org/44/configuration/topic-configs/)).

## 21. RF=3 and min ISR=2 are an example, not a universal formula

Three replicas and a threshold of two are commonly used to illustrate a tradeoff: one copy can be absent while writes continue, while two in-sync replicas participate when ISR has exactly two members. This combines a failure margin with continued write availability.

Those numbers alone do not prove “majority consensus” for every property of the system. They also do not say which racks hold the replicas, whether the leader flushed to disk, or whether the application processed the event. Tie the configuration to the failures, failure domains, and outage duration the system can accept.

## 22. Kafka may reject a write when ISR is below min ISR

With `acks=all`, if current ISR has fewer members than min ISR, the producer may receive `NotEnoughReplicas` or `NotEnoughReplicasAfterAppend`. The error name helps locate where the request was rejected, but the application still needs to handle the result according to the protocol and its retry policy.

The “after append” case reminds us that the broker may have appended data before it determined that it could not complete the acknowledgement. An error returned to the producer does not always prove that no replica contains the record. The book distinguishes retryable errors such as `LEADER_NOT_AVAILABLE` from errors such as `INVALID_CONFIG`, which a resend cannot fix; change the configuration instead of looping on the same invalid request. For transient failures, use producer idempotence and design application operations to tolerate an uncertain result.

## 23. A timeout leaves the result unknown; it does not mean “definitely not written”

A producer sends a request; the broker may finish processing it, but the response is lost or arrives after the deadline. The producer sees a timeout while the cluster may already have written the record. The broker may also have failed to finish replication, or the operation may truly have failed. Those cases can look similar to the client.

So a timeout is an uncertain result. The producer retries transient errors within the delivery deadline; an error it cannot retry or an expired deadline is reported to the application. Serialization can fail before the broker receives a request; authorization or an oversized record requires fixing the cause; a timeout after sending can leave the outcome unknown. If the application retries a request that may still be in progress, it needs an idempotency key or reconciliation to avoid repeating the effect. Buffer failures before `send()` returns and callbacks after sending have different boundaries; see [producer batching and callbacks](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 24. Automatic retries are bounded by the record delivery deadline

The producer retries transient errors instead of requiring the application to resend each failed request immediately. In Kafka 4.4’s Java producer, `retries` defaults to a very large value (`2147483647`), but actual retry time is still bounded by `delivery.timeout.ms`; the docs recommend leaving `retries` unset and using the deadline to control retry behavior. This deadline covers time waiting before the record is sent, waiting for acknowledgement, and retrying. An unrecoverable error, exhausted retries, or an earlier batch expiration may cause the producer to report failure sooner.

`delivery.timeout.ms` applies after `send()` returns; blocking before the record is accepted into the buffer belongs to `max.block.ms`. These timeouts answer different questions. The delivery deadline must also be at least the sum of `request.timeout.ms` and `linger.ms`. Set it within the service’s latency budget, then handle the final error according to its cause instead of assuming that a returned error always means the broker did not write the record.

## 25. An idempotent producer suppresses retry duplicates from that producer

An idempotent producer uses a producer identity and sequence numbers so the broker can recognize a batch resent within the producer protocol. This helps ensure that a retry after a network failure does not create an extra record merely because the original acknowledgement was lost. In Kafka 4.4, idempotence is enabled by default when no conflicting configuration is set; it requires `acks=all`, retries greater than zero, and `max.in.flight.requests.per.connection` no greater than 5.

That scope is the producer write path. It does not turn an HTTP call, database update, email, and consumer side effect into one transaction. “Idempotent producer” is a specific guarantee between Kafka client and broker; exactly-once business behavior requires additional work at application boundaries.

## 26. Retries can reorder batches that are in flight

If idempotence is disabled and the producer allows several unacknowledged requests to be in flight for one partition, a later batch can succeed before an earlier batch. When the earlier one is retried, log order may differ from the order in which the application called send.

Kafka 4.4 preserves order with idempotence enabled within its supported in-flight limit. With idempotence disabled, consider `max.in.flight.requests.per.connection` alongside retries. This is an ordering rule per partition; Kafka does not create a global order across partitions.

## 27. Clean leader election prefers a replica with enough data

When the current leader stops serving, Kafka chooses a new leader from eligible replicas, usually preferring one in ISR. If an ISR replica remains alive and contains the required replicated data, the partition can continue from it without using an older log as the source of truth.

The partition may be temporarily unable to accept writes while a suitable leader is unavailable. This is the availability cost the system accepts to preserve data under its replication model. Leader election happens per partition; many partitions on one broker can go through different transitions.

## 28. Unclean leader election trades availability for data-loss risk

If every ISR replica is unavailable, Kafka can wait for one to return or allow a replica outside ISR to become leader. The second option may bring the partition back sooner, but the chosen replica may lack records for which the producer already received success.

In Kafka 4.4, `unclean.leader.election.enable` defaults to `false`; this setting allows a replica outside ISR to be elected as a last resort and can cause data loss ([Kafka 4.4 broker configs](https://kafka.apache.org/44/configuration/broker-configs/)). Consider RF=3: leader R2 has appended offsets 100–200, while R0 has a log only through 99. If R2 fails and R0 is elected uncleanly, producers may continue on a different history from R0; some consumers may have read 100–200 from the old history while others read new data at those offsets. When R2 returns as a follower, it must discard the tail that no longer matches the new leader; the old 100–200 records will no longer be available to future consumers. If an outside-ISR replica cannot lead, the partition must wait for a sufficiently up-to-date copy to return or for operator recovery. Unclean election therefore trades a specific kind of data loss and inconsistent history for availability; it is not just a timeout change.

## 29. Eligible Leader Replicas change part of modern leader election

Kafka added Eligible Leader Replicas (ELR) in 4.0; the 4.4 documentation says ELR is enabled by default on new clusters starting with 4.1. When strict min ISR prevents the high watermark from advancing because ISR has fallen below the threshold, the controller can record some replicas outside ISR that are still eligible to become a safe leader.

During election, Kafka prefers a valid ISR member, then an unfenced ELR, and then the last known unfenced leader. ELR does not make every lagging replica safe. It is version- and controller-state-dependent, so diagnosing Kafka 4.x requires the ELR rules rather than applying only the book’s simpler ISR-only picture.

## 30. A replication acknowledgement and a disk flush are separate mechanisms

A replica acknowledgement says the broker processed the write/replication according to the protocol; flushing controls when data from memory and the page cache is requested to be written to the device. Kafka uses the page cache for efficient writes and reads, so a producer response should not be interpreted as a promise that every device performed a physical fsync for every record.

The `log.flush.interval.messages` and `log.flush.interval.ms` settings can control flush behavior, but Kafka 4.4 generally recommends leaving forced fsync intervals unset and relying on replication plus the operating system’s background flushing for efficiency. The actual policy still depends on the operating system, device, controller, and deployment ([Kafka 4.4 topic configs](https://kafka.apache.org/44/configuration/topic-configs/)). Replication across brokers protects against some machine failures; it does not replace understanding caches, simultaneous power loss, or corruption across all copies.

## 31. Independent copies need independent failure domains

If two replicas are on one broker, a broker failure can remove both. If they are on different brokers but share a rack, switch, or power supply, one shared failure can still affect multiple copies. RF counts replicas; it does not say whether their failure domains are independent.

Kafka can use rack metadata to spread replicas of a partition across racks. The book illustrates interleaving brokers by rack and then choosing followers to avoid placing copies next to one another in the same rack (Figure 6-5). If rack metadata is missing or incorrect, do not assume the assignment protects against a rack failure; inspect the actual broker list for each partition. W168 explains the allocation procedure and the difference between leader election and replica reassignment.

For important data, consider broker racks, deployment zones, power, network, disk capacity, and broker replacement procedures. Adding replicas increases cost, but placing a new copy in the same failure domain as an existing one may provide less protection than the RF number suggests.

## 32. Track a write from producer to application

A producer may see higher latency while waiting for ISR; errors may be timeouts, insufficient replicas, or configuration problems; brokers may be shrinking ISR; consumers may be slow or have uncommitted offsets. Each observation belongs to a different layer, so a “send failed” log does not establish whether the record exists or what the application should do next.

[Delivery, ordering, and business completion](/en/notes/messaging/message-delivery-ordering-and-processing/) focuses on consumers, offsets, and processing failure windows. [Event contracts and schemas](/en/notes/messaging/event-contracts-schemas-and-meaning/) covers payload meaning. We use those links here to set the boundary of a replication promise.

## 33. An offset commit does not make a producer send a business transaction

A consumer may process a record and then commit its offset. If the application writes to a database and crashes before committing, it may process the record again. If it commits before saving the business result and then crashes, the record may be skipped when the consumer resumes.

That is a different boundary from producer replication. To update a database and publish an event consistently, a design such as the transactional outbox is needed; for consumer side effects that may run again, use idempotency or a suitable coordination protocol. Kafka replication does not combine two systems’ transactions by itself.

## 34. Configuration has several scopes and effective values can be overridden

Some policies live in the producer client, such as `acks` and `enable.idempotence`; others can be set per topic, such as `min.insync.replicas` and `unclean.leader.election.enable`; brokers also provide defaults and operational constraints. A value in one config file may not be the effective value for the topic and client involved.

When investigating, identify the client version, producer config, topic override, broker default, current ISR, and replica state. In a new cluster supporting ELR, cluster-scoped min ISR may also matter. Reading one setting in isolation is not enough to infer which requests Kafka currently accepts.

## 35. Check configuration before an incident forces guesswork

Before releasing an important topic, confirm its RF, replica placement, effective min ISR, producer `acks`, idempotence, timeouts, and unclean election policy. Then check how the application actually handles timeout and insufficient-replica errors: does it retry, record an uncertain result, or take another business action?

You can start with a Kafka-only check: `VerifiableProducer` generates an increasing sequence and prints JSON showing which records were acknowledged; `VerifiableConsumer` reports consumed data, offsets, and rebalances. These tools help separate producer/consumer configuration checks from business logic. Then run integration tests with the real application code, because a verification tool does not test business side effects, idempotency, or application retry policy. Apache Kafka’s current source contains [VerifiableProducer](https://github.com/apache/kafka/blob/trunk/tools/src/main/java/org/apache/kafka/tools/VerifiableProducer.java) and [VerifiableConsumer](https://github.com/apache/kafka/blob/trunk/tools/src/main/java/org/apache/kafka/tools/VerifiableConsumer.java); they are test tools, so check the Kafka version used by the team.

The goal is not to choose the highest value for every setting. A higher `min.insync.replicas` reduces the chance of writing when a broker fails; a shorter timeout reports an error sooner but may increase uncertain outcomes. Good configuration matches the data-loss and interruption level the product accepts. The [delivery and processing order](/en/notes/messaging/message-delivery-ordering-and-processing/) note explains the three validation layers: configuration, application, and production.

## 36. Monitor replicas, producers, consumers, and end-to-end flow

Kafka 4.4 exposes metrics such as `UnderReplicatedPartitions`, `UnderMinIsrPartitionCount`, `AtMinIsrPartitionCount`, `OfflineReplicaCount`, `IsrShrinksPerSec`, `IsrExpandsPerSec`, and `FailedIsrUpdatesPerSec`. They help identify replicas behind, partitions below or near the write threshold, offline replicas, and ISR churn. Alert on duration and impact: a brief ISR shrink followed by recovery differs from many partitions staying below min ISR for minutes.

On producers, watch `record-error-rate`, `record-retry-rate`, send rate, and client logs. In the book’s example, retry warnings and terminal errors appear at different log levels; when delivery finally fails, retain the broker error code so a timeout, an exhausted retryable error, and an unrecoverable error are not collapsed together. Metric names and structures vary by client/version; Kafka 4.4 lists its producer metrics in the [official monitoring documentation](https://kafka.apache.org/44/operations/monitoring/). Distinguish a duplicate-sequence response for a retry the broker already accepted from an out-of-sequence error that can point to a missing batch. The book describes the first as a protocol signal handled by the producer; do not turn every rise in an error metric into a critical alert, but do not ignore a sequence gap either. KIP-360 changed how some newer clients retain producer state and handle failed batches; classify the event using its error code and client version.

On consumers, `records-lag-max` measures lag in **records** between the consumer position and the log end; it is emitted by the client and is based on current position, not the committed offset. Lag can fluctuate because `poll()` returns a batch that the application then needs time to process. Look at the trend: does the consumer catch up after a load increase, or keep falling farther behind? Record-count lag does not directly measure data age; measure end-to-end time separately.

Count producer events and consumer processing by a shared tracking key, then reconcile counts and IDs to detect missing or repeated work. A record timestamp can estimate time from creation to processing, but first establish what the timestamp means: Kafka 4.4 defaults `message.timestamp.type` to `CreateTime`, while a topic can use `LogAppendTime` so the broker records append time. Producer clock skew, an application-supplied timestamp, or broker replacement with append time can invalidate the measurement. Record the timestamp source and synchronize clocks before using it for an SLO.

On brokers, inspect `FailedProduceRequestsPerSec`, `FailedFetchRequestsPerSec`, and `ErrorsPerSec` grouped by request/error code. Some errors can rise briefly while leaders move between brokers; sustained or unexplained increases need investigation. The book mentions Burrow for checking lag and Confluent Control Center as an end-to-end monitoring example from its publication era; these are tool examples, not guarantees or current defaults.

## 37. Example: the leader fails after the producer receives success

Suppose a partition has RF=3 across B1, B2, and B3; B1 is leader; ISR={B1,B2,B3}; `min.insync.replicas=2`; and the producer uses `acks=all`. B1 appends a record at offset 40. Once B2 and B3 acknowledge the corresponding log position, the leader returns success. At that point, all three ISR copies participated in this write.

If B1 fails after the response and B2 remains available, Kafka can select B2 as leader from the eligible replicas. The record was replicated to B2 and can remain readable as committed data. This conclusion assumes an individual broker failure and at least one sufficiently up-to-date replica surviving; it does not cover simultaneous data loss on every copy.

## 38. Change one condition: only one replica remains in ISR before the write

Keep RF=3, `acks=all`, and `min.insync.replicas=2`, but B2 and B3 have been removed from ISR; only B1 remains. A new request does not meet the minimum ISR count for a successful `acks=all` write. Kafka may return an insufficient-replica error; depending on when the error occurs, the leader may have appended the record before it discovered it could not finish acknowledgement.

The system is reducing write availability to maintain its minimum-replica condition. Once B2 or B3 catches up and ISR returns to at least two members, writes can proceed under that policy. To answer “was data lost?”, inspect the specific record, the failure, and the replicas that still contain it.

## 39. A checklist for reading a replication incident

When a producer reports an error, identify the partition and leader; RF and brokers currently in ISR; producer `acks`, timeout, and idempotence; topic min ISR; and whether the error happened before append, after append, or only because the response was lost. Check whether a leader election or ISR change happened at the same time. A timeout can leave the result uncertain, while some request errors are expected during topology changes.

Then trace the whole path: which event IDs did the producer intend to send, and which records did the broker acknowledge? How far has the consumer read, which offset did it commit, and which external effects completed? Reconcile records sent, acknowledged, consumed, and applied; compare retry/error metrics, lag by partition, broker error codes, and time from the source timestamp to processing. These signals complement one another; no single metric proves the entire system avoided loss or duplicate business effects.

If this failure mode has not been tested, define an explicit expectation: maximum pause, which records may be redelivered, which IDs must not be lost, and when the consumer must catch up. Use verifiable producer/consumer tools to isolate configuration, then exercise the real application under failure. The general checklist is in [delivery and processing order](/en/notes/messaging/message-delivery-ordering-and-processing/).

## 40. Check yourself

A partition has RF=3 and ISR={B1,B2,B3}, min ISR=2, and the producer uses `acks=all`. B1 is leader. If B3 leaves ISR before the request, which replicas must be awaited? If B2 also fails and ISR has only B1, why should the producer not consider a new send successful? If the leader replies successfully and then B1 fails, what condition helps preserve the record?

**Suggested answer:** `acks=all` waits for the whole current ISR, so with ISR={B1,B2} it waits for B1 and B2. With only B1, the ISR count is below min ISR=2, so the write is rejected under the policy; the result may be uncertain if the record was appended before the error. After the leader fails, the record remains protected if a sufficiently up-to-date replica survives and is selected under the safe leader policy. Raising min ISR trades availability for a stricter write threshold; ELR adds a separate leader-election rule in newer Kafka versions.

## Sources and version scope

- *Kafka: The Definitive Guide*, 2nd ed., Chapter 6, physical PDF pp.221–262, and Chapter 7, pp.263–294. Replication figures and callouts were read alongside the chapter body; consumer reliability material is connected to the delivery and offset note.
- [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/) — `acks`, idempotence, retries, request and delivery timeouts.
- [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) — `min.insync.replicas` and unclean leader election.
- [Kafka 4.4 Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) — follower lag and flush.
- [Kafka 4.4 Eligible Leader Replicas](https://kafka.apache.org/44/operations/eligible-leader-replicas/) — ELR, leader-selection order, and version scope.
- [Kafka 4.4 Monitoring](https://kafka.apache.org/44/operations/monitoring/) — replica, ISR, and partition metrics.

The book presents the protocol and examples as they stood at publication; default values, controller state, and leader-election rules are checked separately against Kafka 4.4 documentation. Brokers, offsets, failure times, and responses in the two examples are synthetic teaching data, not results from a running cluster.

