---
title: "Kafka Transactions and the Scope of Exactly-Once"
category: "Messaging"
tags: ["kafka", "transactions", "exactly-once", "producer", "consumer", "offset"]
description: "Trace a consume–process–produce flow through crashes, transactions, offsets, and consumer isolation to see what Kafka guarantees and which boundaries still belong to the application."
updated: 2026-11-12
translationKey: "messaging/kafka-transactions-and-exactly-once-boundaries"
draft: false
---

A consumer reads a payment event, calculates a result, and writes it to another topic. Two actions must move together: **the result must appear** and **the input offset must advance**. If the result is written but the offset is not committed, the next run may process the input again. If the offset advances before the result is written, the data may be skipped.

Kafka transactions were designed to group changes inside Kafka into one atomic outcome. But “exactly-once” has meaning only when we name the record, the effect, the storage system, and the consumer that reads it. A Kafka transaction can tie output writes to input offsets; it cannot undo a charge, a PostgreSQL update, or an email that has already been sent.

## 1. An exactly-once guarantee must state which effect it covers

“A record is written exactly once” and “the business operation happens exactly once” are different promises. Producer idempotence can remove duplicates caused by an internal retry in one producer session. A transaction can group Kafka output and Kafka offsets into a commit or abort. But an HTTP request or database update remains outside the Kafka transaction.

Before using the phrase exactly-once, answer four questions:

1. What can be repeated: one send, one input record, or one business effect?
2. Which states must change together: an output topic and input offset, or the database too?
3. Which isolation level does the consumer use?
4. What happens if the server did the work but the client timed out before receiving the response?

Kafka’s answer is narrower than some marketing slogans. A precise scope lets us use transactions where they solve the problem and design separately for everything else.

## 2. Exactly-once combines two different mechanisms

In Kafka, idempotent producers and transactions are related, but they solve different layers.

Idempotence recognizes a retry of the same send within a producer session. The broker uses a producer ID, epoch, partition, and sequence to detect a batch it has already received. As a result, if an acknowledgement is lost and the client retries, the retry does not necessarily create another record.

A transaction groups multiple records that may be in different partitions or topics, together with a consumer group offset, into one commit or abort. For a consumer not to see an aborted part, that consumer must also use <code>read_committed</code>.

| Mechanism | What it solves | What it does not solve by itself |
|---|---|---|
| Producer idempotence | A duplicate caused by the Kafka client retrying the same send | Two independent sends, two producers, or an application side effect |
| Kafka transaction | Groups Kafka output and Kafka offsets into one result | A PostgreSQL transaction, external API, file, or email |
| Consumer <code>read_committed</code> | Hides records from open or aborted transactions | Guarantees that every consumer processes a record exactly once in every system |

Exactly-once processing emerges when these pieces are coordinated correctly; it does not come from a single configuration flag.

## 3. An idempotent producer handles its own retries

Idempotence addresses the case where a producer cannot tell whether a batch was written. Suppose the leader accepted the batch and its followers replicated it, but the response was lost on the way back. The producer still needs to retry so it does not drop the record. If the retry reuses the original producer identity and sequence, the broker recognizes the repeated batch and does not append another copy.

The key is to use the Kafka client’s own retry mechanism. Kafka does not inspect payloads to infer that two records have the same meaning. Matching keys, values, or order IDs do not merge two independent sends.

The book shows `enable.idempotence=true` as an explicit setting. In Kafka 3.0 and later, idempotence is enabled by default when no conflicting settings are present; Kafka 4.4 requires `acks=all`, `retries` greater than zero, and `max.in.flight.requests.per.connection` no greater than 5. Defaults have changed across Kafka generations, so check the exact client version for an older system instead of assuming current documentation applies. The [Producer Retries and Idempotence](/en/notes/messaging/kafka-producer-errors-retries-and-idempotence/) note explains configuration and retries in more detail.

This guarantee handles a repeated send caused by the producer’s retry. It does not group output with an input offset, and it does not protect an operation the application deliberately sends again as a new call.

## 4. A PID and sequence number are not business identifiers

The broker identifies a batch using producer ID, producer epoch, target partition, and sequence number. Kafka assigns the producer ID at initialization; sequence numbers advance independently for each partition. The sequence for partition A says nothing about the order of partition B.

Each batch carries its first sequence number and producer information. The broker keeps recent sequence state for a producer-partition pair so it can distinguish a new batch from a retry it has already accepted. The book explains this with the five most recent batches; this also explains why current producer configuration limits `max.in.flight.requests.per.connection` to 5 when idempotence is enabled. That limit allows multiple requests to be in flight while preserving order within a partition. With idempotence disabled, retries and several in-flight batches can let a later batch be written first.

A sequence the broker has already accepted usually signals a retry of the old batch; the book says the broker may return a duplicate error, but the producer handles that response as a completed send. The error may appear in a log or metric, but by itself it does not prove the application sent the business operation twice and should not automatically trigger a critical alert. A sequence higher than the broker expects is different: there may be a gap in the send sequence. The book warns readers to investigate configuration and possible unclean leader election rather than dismiss every sequence error. KIP-360 improved how the client handles some unknown producer-state cases: batches in flight after a failed batch may also fail; with a non-transactional idempotent producer, the application must stop or continue with a risk of duplicates or reordering. Follow the error classification for the client version in use; do not catch every exception and resend it as a new send.

According to the book, enabling idempotence adds one initialization exchange to obtain a PID; each batch carries the PID and its first sequence number, which the book estimates as 96 bits in its description. This is batch metadata, not 96 extra bits on every record. If the producer already uses `acks=all`, the book describes the performance difference in its example as negligible; measure it again with the actual client, batch size, and workload.

Idempotence does not compare record contents. If code calls `send()` twice for two separate records, the second gets a new sequence and is treated as a new operation, even if its payload is identical. Two producer instances also have separate PIDs, so two instances reading the same file and publishing the same event can still create two copies. Those boundaries need a business event ID or idempotency key.

## 5. Producer restarts and broker failover have different boundaries

Two different situations are often collapsed into “producer restart.”

**The producer restarts.** An idempotent producer without `transactional.id` receives a new PID when a new session initializes. If the replacement republishes an input already sent by the old instance, the broker sees another PID and cannot know that the two records have the same business meaning. An old instance that was stuck and later wakes up is not fenced by idempotence alone. A stable `transactional.id` for the same logical producer lets Kafka recognize the new generation, revoke the old generation’s write authority, and resolve unfinished transactions; §§8–11 explain those parts.

**A broker or partition leader restarts.** If the leader fails, an eligible follower can become leader. Replicas receive log data and update producer state while catching up, so the new leader can continue sequence validation. When an old broker returns, Kafka recovers producer state from a snapshot and reads producer metadata from newer segments to catch up. The snapshot speeds startup; it does not replace the log. If a topic has no new records throughout its retention window, there may be no recent log from which to rebuild producer state. The book says the broker can warn that state is absent but still accept new batches and create state from them; within the retained log, there is no recent batch available to retry and duplicate. The retention window and the possibility of a producer resending older data remain part of that explanation.

Producer-state retention and error handling have changed across versions. KIP-360, adopted for Kafka 2.5, changed cached-state retention and handling of `UNKNOWN_PRODUCER_ID` and sequence errors. The book’s snapshot description explains the mechanism, but it is not an instruction to edit broker state by hand. For operations, check the broker/client version and its supported recovery path.

## 6. Transactions are most useful for stateful processing

A transformation that treats each record independently, such as changing a format or filtering by a condition, often depends less on prior state. If repeating the transformation for the same input is acceptable, the application may use producer idempotence or deduplicate by event ID. KIP-98 gives stateless pipelines such as metrics and auditing as use cases for idempotent delivery.

Transactions become more valuable when a result depends on several inputs or accumulated state. For example, a per-hour payment total is wrong if one payment is counted twice; skipping the payment to avoid a duplicate also makes the total wrong. In a consume–process–produce flow, the output and the position of the input already processed need to be part of the same commit/abort decision so recovery does not retain only half the result.

That is why the book emphasizes aggregation and joins. Still, “stateless” does not automatically mean “duplicates do not matter”: if each output triggers an email or a charge, a repeated record can still create two effects. Evaluate what the sink actually does. A Kafka transaction covers changes in Kafka; state and side effects in external systems still need their own mechanism.

Kafka Streams provides an integrated path for stream-processing topologies. With the Java producer/consumer API directly, the application manages transaction lifecycle, offsets, rebalances, and errors. Different frameworks can coordinate checkpoints, state, and output sinks in different ways, so check the guarantee of the framework and sink you actually use. A transaction is a mechanism; exactly-once is a property of the whole flow when input, state, output, and recovery are coordinated correctly. This note focuses on Kafka's native mechanism; see [Kafka Streams concepts](https://kafka.apache.org/44/streams/core-concepts/) when the application uses Streams.

## 7. A crash between output and offset creates two different failures

Without a transaction, the application must write output and commit its offset as two separate operations. Their order determines the risk:

| Order | Crash point | Result on restart |
|---|---|---|
| Write output, then commit offset | After output, before offset | The input is read again; output may be duplicated |
| Commit offset, then write output | After offset, before output | The consumer skips the input; output may never appear |

Committing after the side effect usually changes the risk into replay; committing before the side effect can change it into a lost effect. No manual commit position turns two systems into one shared transaction.

The note [Consumer Offsets and Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) follows these two crash windows when the side effect is in a database. A Kafka transaction closes part of the gap when both output and checkpoint can be written inside Kafka.

## 8. A zombie can keep writing after losing its partition

Consumer A reads a batch, then loses connectivity or stalls. The group detects that A no longer owns the partition and assigns it to consumer B. B reads the batch again, processes it, and writes output. But A can wake up before realizing it was removed and continue writing the same output.

We call A a zombie: an old process that is still running but no longer has valid ownership of the work. Waiting for a rebalance or hoping the old process stops does not prevent it from creating duplicate effects. A transactional ID and epoch help Kafka reject operations from the old producer once a new session has taken over that identity.

This protection applies to operations inside Kafka. If A sent an email before it was fenced, the transaction cannot retract that email. Producer fencing and idempotency for an external side effect are different mechanisms.

## 9. A Kafka transaction groups output and offsets into one decision

A consumer processes input from topic A, a producer writes results to topic B, and the application sends the input offset into the same producer transaction. Kafka stores output in the destination partitions and group offsets in <code>__consumer_offsets</code>.

Figure 8-1 shows the producer writing output to destination partitions and sending the consumer-group checkpoint in the same transaction. The input can be a regular record; it does not need to have been produced by another transaction. What Kafka groups atomically is the Kafka output and the group’s next position to read.

When the transaction commits, the consumer group receives the new checkpoint together with the committed output. When the transaction aborts, the transactional output is not treated as committed and the corresponding offset does not advance. The next run can read the input again and calculate the result.

Atomicity here means that a <code>read_committed</code> reader does not observe aborted output as a completed result while the group checkpoint is also left uncommitted by that same transaction. The physical record may still appear in the log; what changes is its transaction state and visibility.

## 10. <code>transactional.id</code> represents one logical producer

A <code>transactional.id</code> is a stable identity for one logical producer across restarts. The broker associates this ID with an internal producer ID; when a producer restarts and reuses the same ID, Kafka can recognize the same logical producer while advancing the epoch so the new session can fence the old one.

Calling <code>initTransactions()</code> with that ID gives the new producer its internal producer ID/epoch and resolves transactions from the previous instance: an unfinished transaction may be aborted, while a commit or abort already completing is awaited. The new epoch makes later requests from the old producer fail. This is how Kafka connects logical identity to fencing in practice; see the [KafkaProducer 4.4 API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) and [KIP-447](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/103093950/KIP-447+Producer+scalability+for+exactly+once+semantics).

A common choice is to derive the ID from a shard or task with stable ownership, such as <code>billing-shard-07</code>. The same shard should reuse that ID after restart; two concurrently active instances should not casually share one ID because the newer instance may fence the other.

An ID must be stable enough to recognize the same producer after a restart, yet distinct enough to identify producers that run in parallel. If a new ID is created for every request, the broker must track too many producer states. If every replica uses one shared ID, the replicas can repeatedly fence one another.

## 11. Initialize, begin, write, and end a transaction in order

A Java transactional producer has a lifecycle that is easy to follow:

1. Configure <code>transactional.id</code>.
2. Call <code>initTransactions()</code> once before using the producer.
3. For each batch to process, call <code>beginTransaction()</code>.
4. Send every output record belonging to the batch.
5. Add the input offsets with <code>sendOffsetsToTransaction(...)</code>.
6. Only then commit, or abort if the batch cannot safely complete.

The Kafka 4.4 Java API says <code>initTransactions()</code> resolves previous transactions for the same ID: an unfinished transaction from a failed producer can be aborted; if the previous commit or abort had already started completing, the new producer waits for it. The new instance therefore does more than receive a new PID: it resolves transaction state associated with the same identity.

A producer can have only one open transaction at a time. Once <code>transactional.id</code> is set, the producer’s sends must be part of a transaction. Transaction APIs are blocking calls; placing them in a short HTTP handler or keeping a transaction open while waiting on external work can increase latency and hold up consumers.

## 12. The offset in a transaction is the next position to read

A committed offset represents **the position to read next**, not the number of the last record already processed. If the application processed record offset 42, the checkpoint for that partition is usually 43.

With the current Java API, <code>ConsumerRecords.nextOffsets()</code> can provide the next positions together with the appropriate leader epochs. If you construct the map yourself, take care when records are filtered, processed in parallel, or a batch ends at different offsets across partitions. Add a checkpoint to the transaction only after the corresponding part of the application work is complete.

A consumer used in a consume–process–produce flow should disable <code>enable.auto.commit</code> and should not call <code>commitSync()</code> or <code>commitAsync()</code> for those same offsets. If offsets are committed through a separate path, they no longer share one decision with the Kafka output.

## 13. Sending offsets does not mean they are committed yet

<code>sendOffsetsToTransaction()</code> sends offsets to the consumer group coordinator and attaches them to the current transaction. The API can return after the coordinator has acknowledged the request, but the offsets are considered committed only after <code>commitTransaction()</code> succeeds.

The order therefore matters: output first, offsets into the transaction next, transaction completion last. If offsets are added but the transaction is later aborted, the consumer group must not treat that checkpoint as completed work.

This separates three actions that are often all called “commit”: the producer sends an offset request; the group coordinator acknowledges the offset inside a transaction; the transaction coordinator completes the entire transaction. Only the final outcome combines output and checkpoint within Kafka’s guarantee.

## 14. A commit timeout is an unknown outcome, not an abort

<code>commitTransaction()</code> blocks until the transaction completes or the client times out. The Kafka 4.4 Java API says a timeout can happen after the request reached the broker; it does not prove that the transaction failed to commit.

If commit times out, do not call abort as if the commit definitely had not started. The API documentation allows retrying the commit operation itself. If the application does not retry, close the producer as directed by the API, then recover through the same transactional ID and reconcile state before rerunning business logic.

An error before commit, when the application knows the batch cannot be completed, often leads to abort and rereading from the committed checkpoint. An error at the commit boundary may be ambiguous. Classify the stage and type of failure before deciding; the wrong retry can create more output or skip input.

## 15. <code>read_committed</code> hides results that are not complete

Transaction control state is written to the log; records from an aborted transaction may still be present in the physical log. A <code>read_uncommitted</code> consumer may return records from open or aborted transactions. A <code>read_committed</code> consumer returns records from committed transactions together with records that were not part of a transaction.

Figure 8-2 compares the two isolation levels: with the default <code>read_uncommitted</code>, a consumer may read a record before its transaction has a final outcome; <code>read_committed</code> holds records from an open transaction and does not return records from an aborted one. Kafka describes this visibility difference in its [transaction design](https://kafka.apache.org/44/design/design/).

A producer transaction protects the write side only. If a downstream service reads with <code>read_uncommitted</code>, it may see output that the producer intends to abort. Consumer configuration is therefore part of how the application observes results, not a harmless display option.

<code>read_committed</code> also does not turn each poll into a read transaction across multiple topics. It filters records by Kafka transaction state, but it does not give the application a snapshot covering every partition and every topic.

## 16. The LSO creates delay while a transaction remains open

To return records in offset order, a <code>read_committed</code> consumer does not pass the first record of an open transaction. This position is the Last Stable Offset (LSO). Records after the LSO may already be appended and replicated, yet a <code>read_committed</code> consumer waits for the earlier transaction to finish.

For example, a partition contains offsets 70 and 71 from an open transaction. A nontransactional record at offset 72 has finished writing. <code>read_uncommitted</code> may continue through 72; <code>read_committed</code> stays behind the stable boundary until the transaction commits or aborts.

A long-running transaction increases end-to-end latency and can make consumer lag look larger. Finish transactions around bounded batches of work; do not open a transaction and then wait for another service to finish before committing. This delay is a consequence of the visibility ordering guarantee.

Figure 8-2 emphasizes that records after the LSO may already be written while a committed consumer still cannot return them. Once the first blocking transaction commits or aborts, the stable boundary can advance and the consumer can continue.

## 17. A consumer sees records, not the whole transaction

A transaction can write to several topics. A consumer subscribed to only some of those topics may see only the records in the topics it reads. <code>read_committed</code> guarantees that returned records belong to committed transactions, but it does not guarantee that the consumer read every record in the transaction.

An application should not infer “the transaction starts here and ends here” from the sequence of records it receives. Kafka guarantees visibility and commit state through the protocol; the regular consumer API does not provide enough context for one consumer to assemble every record from every topic into one complete business unit.

If the business logic needs to combine data from multiple topics, design a correlation ID, version, or completion rule of its own. <code>read_committed</code> removes aborted records from the observed stream; it does not replace an event contract.

## 18. Kafka Streams is a built-in path to exactly-once processing

When the application is a stream-processing topology, Kafka Streams is often the right place to start. Instead of coordinating polls, offsets, transaction IDs, and fencing directly, set <code>processing.guarantee=exactly_once_v2</code> in Kafka Streams. Streams configures the required consumer and producer behavior, including committed reads and an idempotent producer.

In Kafka 4.4, the current value is <code>exactly_once_v2</code>; the default remains <code>at_least_once</code>. The book, published earlier, uses names such as <code>exactly_once</code> or <code>exactly_once_beta</code>. Do not copy those configuration names into a new application without checking its version.

Exactly-once in Streams still has infrastructure requirements. Kafka recommends a cluster of at least three brokers and suitable replication for transaction state, offsets, internal topics, and output topics. Too little replication can remove the failure tolerance needed for the guarantee we expect.

## 19. The Kafka 4.4 Java API needs consumer group metadata

When writing the consumer–producer loop directly, the Kafka 4.4 Java API requires consumer-group metadata to accompany the transactional offsets. <code>KafkaConsumer.groupMetadata()</code> supplies the metadata the broker needs to check the current generation and member.

A shortened version of the processing flow:

~~~java
producer.initTransactions();

ConsumerRecords<String, String> records =
    consumer.poll(Duration.ofMillis(500));

if (!records.isEmpty()) {
    producer.beginTransaction();
    for (ConsumerRecord<String, String> record : records) {
        producer.send(transform(record));
    }

    producer.sendOffsetsToTransaction(
        records.nextOffsets(),
        consumer.groupMetadata()
    );
    producer.commitTransaction();
}
~~~

This fragment illustrates how to group output with offsets; it is not a complete program with shutdown, timeout, exception policy, or rebalance handling. <code>enable.auto.commit</code> must be disabled. Parallel processing must also ensure that only the contiguous completed portion of each partition is checkpointed.

## 20. Group metadata fences an old consumer after a rebalance

Before KIP-447, fencing an old transactional producer relied heavily on keeping a stable mapping between a <code>transactional.id</code> and the input partitions it owned. That becomes awkward when a consumer group frequently moves partitions: a producer may be processing partition P, pause long enough to lose membership, and then another consumer receives P and continues from the committed offset. If the old consumer wakes up later, the transaction coordinator knows the producer identity but does not know which consumer-group generation that process has lost.

KIP-447 carries consumer-group metadata with the transactional offset commit. The metadata includes the group ID and the current generation and member, which lets the broker compare the request with the group’s latest state. If consumer A is rebalanced away from P and consumer B takes ownership, A’s delayed offset commit carries an old generation and the coordinator rejects it. A can no longer commit a checkpoint as though it still owned that partition. The design is described in [KIP-447](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/103093950/KIP-447+Producer+scalability+for+exactly+once+semantics).

In Kafka 4.4, obtain this metadata with <code>consumer.groupMetadata()</code>; do not construct an object containing only the group ID when you need full fencing. This protects the consumer-group offset boundary only when the application sends offsets through a Kafka transaction. It does not stop business code still running in process A, undo an API call that has already been made, or help when the checkpoint is stored elsewhere. When a partition is revoked, the application must still stop or reclaim in-flight work and commit only the offsets for work that finished. W175 covers group lifecycle and rebalances; this section focuses on where Kafka detects the stale generation.
## 21. The <code>sendOffsetsToTransaction</code> API changed across versions

The book’s example calls an overload that accepts a string group ID. Kafka 4.4 removed <code>sendOffsetsToTransaction(offsets, String)</code>. The current API is <code>sendOffsetsToTransaction(offsets, ConsumerGroupMetadata)</code>, usually with metadata from <code>consumer.groupMetadata()</code>.

This change matters to the mechanism, not just the method name: group metadata carries the generation, member, and instance information needed for fencing after assignments change. Constructing <code>new ConsumerGroupMetadata(groupId)</code> from only the group ID is not equivalent to the full metadata from a consumer that is currently participating in the group.

When adapting the book’s sample, check both the client and broker versions. Code that was valid for the version described in the book may no longer compile on Kafka 4.4.

## 22. A transaction coordinator tracks participating partitions

A <em>transaction coordinator</em> tracks each <code>transactional.id</code>. A transaction ID maps to a partition of the internal <code>__transaction_state</code> topic; the broker leading that partition manages the corresponding coordinator. When <code>initTransactions()</code> runs, the producer finds its coordinator, obtains the current producer ID and epoch, and resolves any unfinished transaction from an earlier producer using the same ID before starting its new lifecycle.

<code>beginTransaction()</code> opens a transaction on the client. When the producer first writes to a partition in that transaction, Kafka registers the partition with the coordinator so it knows where to send the final decision. For a consume–process–produce application, <code>sendOffsetsToTransaction()</code> also sends the next offset to consume with consumer-group metadata; that offset counts as committed only if the transaction succeeds.

The participant list matters because a transaction can write to multiple topics and partitions. The coordinator must know exactly which logs need a commit or abort decision and retain enough durable state to recover. A transaction is therefore more than a flag on a record: it has an identity, epoch, participant set, related offsets, and coordinator-managed state.
## 23. Markers and a transaction log allow recovery after a crash

The transaction state log is the durable record that tells a replacement coordinator what to do after a crash. At a high level, the coordinator records the transaction and its participating partitions; when the producer asks to finish, it records a prepare-commit or prepare-abort decision in <code>__transaction_state</code>; it then sends transaction markers to the participating partitions and finally records completion. A marker lives in a partition log, but it is not an ordinary business record returned to the application.

Suppose the coordinator records the commit decision but crashes before every partition receives its marker. The new coordinator reads the state log, sees that the decision was recorded, and continues sending the missing markers. It does not turn half of the transaction into an abort just because a response was lost. If the crash happens before a commit decision is durably recorded, the transaction cannot yet be treated as committed; the producer may need to abort, or the transaction timeout may move it through the appropriate completion path. “The client did not receive a response” and “the transaction aborted” are different conclusions.

A <code>read_committed</code> consumer relies on markers and the Last Stable Offset to avoid returning records from open or aborted transactions. If a coordinator crash delays a marker, a consumer may have to wait for the stable boundary to advance. A transaction timeout helps handle abandoned transactions, but it does not make an external API a participant or undo an effect outside Kafka.

This can be compared with multi-phase commit to picture the sequence of writes, but a Kafka transaction is not a general XA transaction. Its coordinator manages Kafka state, including data partitions and group offsets; a database or HTTP service does not automatically participate.
## 24. Kafka 4.0+ strengthens transaction boundaries

The book describes the transaction protocol as it worked when the book was published, including the client notifying the coordinator about participating partitions and the coordinator writing markers. Kafka 4.4 documentation adds an important difference: transaction server-side defense, introduced in Kafka 4.0, advances the epoch for each transaction when the new protocol is enabled. This helps prevent a delayed request from an old transaction from being mistaken for part of the next one.

For compatible client versions, the protocol also moves some partition-add and verification work to the server. This removes a request in the normal path, but can make a produce request wait while the server retries because a previous transaction’s marker has not fully propagated. Exact behavior depends on the client, broker, and negotiated transaction feature version.

For application developers, keep the API call order correct and handle errors according to the current client; do not treat a protocol diagram from one release as a permanent description of every release. Kafka 4.4’s Transaction Protocol documentation and KIP-890 explain the newer version boundary.

## 25. Transaction timeout bounds recovery

A Kafka broker aborts a transaction that remains open too long. In Kafka 4.4, the Java producer’s default <code>transaction.timeout.ms</code> is 60 seconds; its timer starts when the first partition is added to the transaction. A producer cannot request more than the broker’s <code>transaction.max.timeout.ms</code>, which defaults to 900,000 ms (15 minutes). That broker setting is configurable; it is not the producer default. See the version-matched [producer configs](https://kafka.apache.org/44/configuration/producer-configs/) and [broker configs](https://kafka.apache.org/44/configuration/broker-configs/).

The book gives a 15-minute default for the version it describes. This value depends on version; it is not a constant of Kafka. In Kafka Streams 4.4, <code>transaction.timeout.ms</code> defaults to 10 seconds when exactly-once is enabled; do not apply the Java producer default or the book’s value to Streams. The [Kafka Streams configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/) also requires the timeout to be at least <code>commit.interval.ms</code> and no greater than the broker limit.

A longer timeout may give a slow batch more time to finish, but it also delays when the broker can fence a zombie producer and when <code>read_committed</code> consumers can pass data held behind the LSO. Do not increase the timeout to hide a stalled pipeline or an abandoned transaction.

## 26. Fatal errors and abortable errors need different responses

Transaction errors do not all mean the same thing. <code>ProducerFencedException</code> means another producer has taken the same <code>transactional.id</code>; the old instance has lost ownership and should close its producer, then stop or restart under the correct ownership. <code>OutOfOrderSequenceException</code> and authorization errors such as <code>AuthorizationException</code> are also fatal in a transactional flow; fix the cause or replace the producer before continuing.

Kafka 4.4 classifies <code>InvalidProducerEpochException</code> separately as application-recoverable: abort the open transaction; <code>abortTransaction()</code> will try to reinitialize the producer ID inside the client. Do not group this epoch error with fatal fencing errors. Read the exact error type and recovery guidance for the client version in use; see the transactional methods in the [KafkaProducer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) and the [Kafka 4.4 error catalog](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/errors/package-summary.html).

If an abortable error occurs before commit and the application knows the batch cannot be completed, it can abort, return the consumer to its committed checkpoint, and process the batch again. Keep this separate from a <code>commitTransaction()</code> timeout: commit may already be completing, and the API does not allow switching to abort as if nothing had happened.

Do not put every <code>KafkaException</code> into one “retry the batch” branch. Record the failure stage, transaction ID, group generation, input offsets, and external-effect state; retry only after understanding producer state and how the business side effect is protected.

## 27. A Kafka transaction cannot undo an external call

This boundary is not limited to payments. A stream processor that sends email, calls a REST API, or writes a file while a Kafka transaction is open creates an effect Kafka cannot undo. For example, suppose an application calls a payment gateway to charge $100 and then writes <code>PaymentSucceeded</code> to Kafka. If the process dies after the gateway charges the customer but before Kafka commits, the next run may call the payment API again. Aborting Kafka changes the state of Kafka records; it does not issue a refund.

If the order is reversed—commit Kafka first, then charge—the application can crash between the two steps with an event marked complete but no charge. Changing the order changes the failure mode; it does not create atomicity between Kafka and HTTP.

Use a stable idempotency key at the payment provider if its API supports it, and design business state for reconciliation. If the workflow must update a database and publish an event, see [Dual Writes, Outbox, and Publication Boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Inbox/outbox patterns address a different application boundary; they do not extend one Kafka transaction to every service.

## 28. Writing a database and committing a Kafka offset are still two systems

A consumer can write to a database first and then commit its Kafka offset. If the database commits but the consumer dies before the offset, the record is read again; an inbox table or unique event ID in the same database transaction can prevent the repeated effect.

If the Kafka offset is committed before the database write, a crash between the two steps can skip the record even though the database update never happened. A Kafka transaction cannot put SQL into the same coordinator to commit both together.

Another option is to store the consumer checkpoint in the database and update the business row and offset in the same database transaction. The database then controls atomicity between those database-side changes; the application cannot also claim that the Kafka group offset committed in that same database transaction. Choose where to store the checkpoint based on the recovery mechanism the application can actually demonstrate.

## 29. Reading a database transaction and forwarding it to Kafka does not preserve its boundary automatically

The book describes two directions for a workflow that needs to write to a database and Kafka. In the Kafka-first direction, a service writes its intent to Kafka; a relay reads that intent and updates the database. The database update must be idempotent because the relay may retry. In the database-first direction, the application writes the business change and an outbox row in one database transaction; a relay reads the outbox table and publishes to Kafka. This direction can use RDBMS constraints such as uniqueness and foreign keys. The two approaches choose different initial durable records; neither creates one transaction across Kafka and the database.

When a relay reads a database transaction, writes records to Kafka, and uses a Kafka transaction to commit the output, Kafka still does not know which records belong to one source transaction or atomically commit the database checkpoint. <code>read_committed</code> filters aborted Kafka records; it does not tell the relay whether every record in a source transaction has arrived. If the relay is lagging on a topic or reads only a subset of topics, it may see only part of a transaction without knowing whether it has the whole transaction.

When moving data through CDC, a connector, or a relay, carry enough metadata if downstream systems must reconstruct source boundaries. The fact that records arrived in Kafka does not prove the entire database transaction was transferred.

For the database-first direction, an outbox in the same database transaction preserves the intent to publish after the business update commits: the business update and outbox row succeed or fail together, then a relay publishes later. An outbox row may be sent again; consumers still need safe repeated processing. In the Kafka-first direction, Kafka is the durable log of intent, and a consumer or relay must apply it to the database idempotently. Choose the direction based on which system is the source of truth for the business change.

## 30. Copying between Kafka clusters does not mean preserving transactions

The book cites a MirrorMaker 2.0 proposal that was still a draft at publication time: each source record could be copied exactly once. That guarantee concerns copying individual records; it does not mean that a group of records and offsets from one source transaction remains atomic on the destination. A source-cluster consumer may lag on a topic or see only a subset of the topics in a transaction, so a relay cannot infer the complete boundary from only the records it has read.

Current dedicated MirrorMaker 2 supports exactly-once writes of replicated records starting with Kafka 3.5. Enable <code>exactly.once.source.support</code> for the target cluster and configure communication among MirrorMaker instances as required by the deployment mode. That still does not by itself state that the source producer’s transaction grouping and commit boundary are preserved at the destination. Check the deployment mode, version, and guarantee in the [geo-replication documentation](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/); do not infer end-to-end atomicity from “exactly once” record copying.

This note keeps the chapter’s core principle: a Kafka transaction covers Kafka partitions and offsets. Cross-cluster replication, failover, and mirroring need their own operations treatment, where we can identify exactly which state follows the replicated data.

## 31. <code>read_committed</code> in pub/sub does not create exactly-once by itself

A publisher can send a batch in a transaction. A <code>read_committed</code> consumer will not see records from an aborted batch. That is useful even when each subscriber manages its own offsets.

But two subscribers can process the same record again after a crash, depending on how each group commits its offsets. The publisher’s transaction does not know which consumer side effects have completed. In pub/sub, the producer transaction provides visibility guarantees; exactly-once processing requires coordinating each consumer’s checkpoint and output in its own flow.

When a consumer writes to an external system, use idempotency at that boundary or an appropriate state mechanism. A publishing transaction does not turn every subscriber into a transaction participant.

## 32. Do not wait for a response while the message is held in a transaction

A pattern that can deadlock is: service A opens a transaction, publishes a request, then waits for service B to receive it and reply before A commits. If B uses <code>read_committed</code>, B cannot see the request until A commits. A is waiting for B, so it never commits.

A safer flow is to commit the command first and handle the response later using a correlation ID and timeout, or model the process as a saga with an intermediate state. If a response can arrive later, the application needs a “waiting” state and a retry/timeout policy.

Do not use a long transaction as a lock that holds a message until another service responds. It can deadlock the business flow and hold the LSO, preventing consumers from reading later parts of the log.

## 33. Producer ID cardinality and lifecycle affect brokers

Each transactional ID needs state so the broker can track its producer ID/epoch, open transactions, and most recent updates. The rate at which new IDs are created therefore affects how much metadata the broker must retain. The book illustrates this with three new IDs per second for one week: <code>3 × 60 × 60 × 24 × 7 = 1,814,400</code>, or about 1.8 million IDs, and estimates about 5 GB of memory for the system at the time it was written. This is the book’s calculation, not a default sizing estimate for a current Kafka cluster.

Choose a stable <code>transactional.id</code> for a logical worker or shard so a restart can identify and fence its previous producer; at the same time, do not let two active producers use the same ID. Creating a new ID for every message or serverless invocation makes cardinality grow quickly. A transactional producer should usually be reused for the lifetime of a worker instead of being constructed for each record.

In Kafka 4.4, <code>transactional.id.expiration.ms</code> defaults to seven days and does not expire while a transaction is ongoing. It is separate from <code>producer.id.expiration.ms</code>, which defaults to one day and applies to producer IDs stored by topic partitions. These settings govern different state, so do not treat them as one “producer retention period.” Check the [Kafka 4.4 Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) for the version you run; changing either expiration also requires considering a dormant worker that returns later, cleanup, and whether its identity needs to be initialized again.
## 34. Transactions add fixed cost and can increase latency

A transaction pays for producer initialization, registering each participating partition, writing completion markers, and committing offsets when they are part of the transaction. Calls such as <code>initTransactions()</code>, sending offsets, and ending a transaction wait for broker responses. If a transaction contains just one record, control work and round trips make up a large share of the total; putting more records in one transaction spreads that fixed cost across them.

Larger batches are not free. A longer transaction keeps the Last Stable Offset behind for longer; a <code>read_committed</code> consumer cannot fetch records past that boundary on the affected partition until the transaction ends. If processing takes too long or the transaction aborts, the application may also need to redo more records. Choose transaction size using the latency target, throughput, processing duration, and <code>transaction.timeout.ms</code>, then observe both end-to-end processing time and the latency seen by consumers.

Do not carry the book’s request count directly into a newer Kafka version. Starting with Kafka 4.0, transaction protocol version 2 adds server-side defense and can combine partition registration into one server-side call instead of a client add request followed by a verification request. If a partition still belongs to the previous transaction, the server retries <code>CONCURRENT_TRANSACTIONS</code>; this can make an individual produce request appear slower, even though Kafka 4.4 documentation says the total time from transaction begin to commit does not increase from this change alone. See the [Kafka 4.4 Transaction Protocol](https://kafka.apache.org/44/operations/transaction-protocol/) when comparing versions. To find bottlenecks, track init/begin/send-offsets/commit/abort time, transaction age, and consumer lag; Kafka exposes producer metrics such as <code>txn-commit-time-ns-total</code> in [Monitoring](https://kafka.apache.org/44/operations/monitoring/).
## 35. Trace a batch through a crash and restart

Suppose consumer group <code>payment-rollup</code> reads two records from <code>payments-raw</code>, partition 0: offset 41 is $70 and offset 42 is $30. The previously committed checkpoint is 41, meaning the next record to read. The application calculates a total of $100, writes one result to <code>hourly-payment-totals</code>, partition 2, then adds checkpoint 43 to the same transaction.

| Time | Output partition 2 | Group checkpoint | What a <code>read_committed</code> consumer sees |
|---|---|---|---|
| Before the batch | No new result | 41 | Starts reading at offset 41 |
| Transaction in progress | The $100 total may already be appended | 43 is not committed | New output is still held back |
| Transaction aborts | The batch is marked aborted | Still 41 | Does not see the aborted total |
| Transaction commits | The batch is committed | 43 is committed in the same transaction | Sees the result; the next read starts at 43 |

If the process dies after the output write but before commit, the new instance initializes with the same transactional ID, resolves the unfinished state according to the protocol, and reads again from the still-valid checkpoint. It recalculates the batch and commits one complete result. This is atomicity between Kafka output and the group offset; it does not prove that any external side effect occurred.

## 36. Changing the isolation level changes the observed result

Keep the input, transaction, and crash from the previous example unchanged, but switch the output consumer from <code>read_committed</code> to <code>read_uncommitted</code>. If the transaction aborts after the total was appended, a <code>read_uncommitted</code> consumer may return the $100 record even though the transaction did not complete.

A <code>read_committed</code> consumer filters the aborted transactional record from its returned results. Only the isolation level changed, but that change determines whether a downstream service can observe a result whose source checkpoint was not committed.

Before calling a Kafka pipeline exactly-once, check that every downstream consumer reads with the right isolation. The producer transaction and consumer isolation together define the visibility boundary; setting only one side is not enough.

## 37. Self-check: is the payment API inside the transaction?

A worker reads <code>ChargeRequested</code>, opens a Kafka transaction, successfully calls a payment API, and writes <code>ChargeCompleted</code> and the offset into the transaction. The process dies just before <code>commitTransaction()</code>. Can the payment API be called again on restart?

**Answer:** It can. Kafka may abort the output and offset, then deliver <code>ChargeRequested</code> again, but the transaction cannot undo a charge that the payment service already completed. Use a stable idempotency key such as <code>paymentRequestId</code> at the payment API if it supports one, and store/reconcile processing state with that ID. The Kafka transaction groups <code>ChargeCompleted</code> with the Kafka offset only. If the database also participates, use an inbox/outbox pattern or a deliberately designed distributed workflow.

## 38. Summary: exactly-once has a defined scope

An idempotent producer recognizes a retry of the same batch within a producer session, using producer ID/epoch and per-partition sequence numbers. It does not deduplicate by payload, merge two <code>send()</code> calls, or replace a business identifier. A new producer without <code>transactional.id</code> gets a new session and has no cross-restart deduplication guarantee.

A Kafka transaction extends the boundary: the coordinator durably records state, tracks participating partitions, and can commit output with the input offset so a consume–process–produce flow can recover consistently. A <code>read_committed</code> consumer uses markers and the LSO to decide which records it can return; an open transaction can hold the LSO and increase downstream latency. Transaction IDs have cardinality and retention costs, and longer transactions add coordination and waiting costs. Side effects outside Kafka remain outside the transaction.

Before calling a pipeline exactly-once, name the input, output, state committed together, producer identity across restarts, consumer isolation, and effects outside Kafka. A configuration flag alone does not prove those boundaries.
