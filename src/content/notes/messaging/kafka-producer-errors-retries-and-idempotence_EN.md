---
title: "Producer Retries and Idempotence"
category: "Messaging"
tags: ["kafka", "producer", "retries", "idempotence", "delivery-semantics"]
description: "Learn why a timeout does not prove that a record was not written, how client retries differ from a new application send, and exactly where idempotence applies."
updated: "2026-11-11"
translationKey: "messaging/kafka-producer-errors-retries-and-idempotence"
draft: false
---

When a producer reports an error, the natural reaction is to send the record again. But a connection can fail before the broker receives the record, or after the broker writes it but before the producer receives the acknowledgement. Both cases look similar to the application, yet retrying can produce different outcomes.

This note follows that uncertain gap. We distinguish automatic retries by the Kafka client from a new send created by the application, see how a producer ID and sequence number help the broker recognize a retry, and define which parts of an application it actually protects.

## 1. A send error does not always mean the broker did not write

A record can fail before it reaches the network, be explicitly rejected by the broker, or be appended while the response never makes it back. A serialization error is an example of the first case; an oversized record can be rejected in the second; a lost acknowledgement after the broker writes is the third.

Seeing a `TimeoutException` or an error callback is not enough to know which path occurred. Before choosing how to recover, ask: did the producer send the request, did the broker append it, and what does the error establish with certainty?

## 2. A timeout says the producer ran out of time to wait

The producer and broker communicate over a network, so the client observes requests and responses. If a request leaves the producer and the connection breaks, the producer cannot infer that the broker never received it. As the note on [API boundaries and remote calls](/en/notes/network/api-communication/) explains, a timeout is an observation at the caller; it is not a transaction boundary at the receiver.

There is an important difference: if serialization fails before a request is sent, the broker cannot have appended that record; if the response is lost after the request reaches the broker, the outcome may be uncertain. Both can be described as “send failed,” but one may be safe to send again while the other needs a way to recognize a duplicate.

## 3. A lost acknowledgement creates an uncertain outcome

Suppose a producer sends `PaymentCaptured` for `order-42`. The leader receives the record, appends it to the log, and the required replicas have caught up. Before the acknowledgement reaches the application, the connection drops. The application only knows it timed out; it does not know whether the write completed.

Without idempotence, a retry may append another record with the same contents. With idempotence, the client can resend the same batch with the same producer identity and sequence, allowing the broker to recognize a retry instead of a new record.

## 4. Some errors are reported after an append

Kafka has `NotEnoughReplicasAfterAppendException` for a case where the number of replicas in the ISR falls below `min.insync.replicas` after the message has been appended. The error name says the replication condition was not met; it does not prove the broker never wrote the record.

This is a concrete example of the boundary between “an error was reported” and “nothing took effect.” For an internal retry, idempotence helps the broker recognize the repeated send. If the application creates a new business send, Kafka cannot know that the two records were meant to represent the same operation. The note on [replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explores replica conditions; here we focus on their effect on retries.

## 5. Automatic retries handle errors that may clear with time
A brief connection loss or a partition electing a new leader can often recover once the connection and metadata are refreshed. The Kafka client already knows how to handle many such cases; the application does not need to create another record just because the first request has not produced a result yet.

In its synchronous-send section, the book uses a connection error as an example that may clear after the connection is reestablished; a “not leader for partition” error may clear after Kafka elects a new leader and the producer refreshes metadata. The producer can retry those errors itself. Under the behavior described by the book, if the attempts do not resolve the problem, the application sees a final exception instead of a success acknowledgement. Current retry counts and time limits depend on client configuration.

Retries improve the chance of a successful write when the cause is temporary. They do not fix an invalid schema, an oversized record, missing permissions, an invalid topic, or a serializer bug. Repeating a fixed error only wastes time, makes logs harder to read, and may add load to dependent systems.

## 6. Temporary errors and errors that retries cannot fix need different handling
Temporary errors often involve a leader, a connection, a timeout, or a resource that is briefly busy. The producer may retry after a delay. Configuration, authentication, authorization, serialization, or size-limit errors usually do not disappear just because the same record is sent again.

The contrast is concrete: a lost connection or leader change may recover, so retry can help; the book's “Message size too large” example cannot be fixed by resending the same record. In Kafka Java 4.4, the corresponding size failure may be reported as `RecordTooLargeException`; use the classification for the actual client and version, since exception names are not shared across every library.

Do not put every exception into one “retry” branch. Check the error type, whether it occurred before or after a request was sent, and the retriable/fatal classification of the specific client. Kafka 4.4 has specialized errors such as `RetriableException`, `OutOfOrderSequenceException`, and `ProducerFencedException`; recovery depends on the client and producer state.

## 7. `request.timeout.ms` and `delivery.timeout.ms` measure different intervals
`request.timeout.ms` limits how long the producer waits for a response to one request. If it expires, the client may retry when the failure is retriable. This value is not the total budget for every attempt to deliver a record.

`delivery.timeout.ms` limits the time from when `send()` returns successfully until the producer reports success or failure. That interval includes time waiting in a batch, waiting for responses, and retries. In Kafka Java 4.4 the default is 120 seconds; do not add these timeouts as if each one opened a completely separate retry budget. `delivery.timeout.ms` must be at least the sum of `request.timeout.ms` and `linger.ms`; the producer can still report failure earlier for an unrecoverable error, exhausted retries, or a batch with an earlier expiration deadline. `retry.backoff.ms` sets the initial wait between attempts; the wait grows up to `retry.backoff.max.ms`, preventing a tight request loop while a partition recovers.

Figure 3-2 in the book places `max.block.ms` in the interval before `send()` returns: the call may wait for metadata or buffer space before the record enters the queue. The delivery timeout then covers batching, broker waits, and retries. The figure's illustrative formula adds `linger.ms`, `retry.backoff.ms`, and `request.timeout.ms`; Kafka Java 4.4 defines the configuration lower bound as `request.timeout.ms + linger.ms`. These statements come from different versions and documents, so configure against the documentation for the client that actually runs.

The quota example at the end of the chapter makes the two timeout points concrete. If a producer keeps creating records faster than the broker can accept them, the client buffer eventually fills. A new `send()` call can wait for buffer space until `max.block.ms` expires and fail at the call; that record was not accepted into a batch for delivery. A record already queued follows the `delivery.timeout.ms` clock, and the producer completes its Future or callback with a timeout if delivery still cannot finish. Do not treat these errors as the same send-path state. If a request reached the broker but its acknowledgement was lost, a timeout after queuing can still leave an uncertain outcome, as sections 2–3 explain.

The book also distinguishes callback errors at delivery timeout: if the producer has retried and the broker most recently returned an error, the callback may receive that latest broker error; if the deadline expires while the batch is still waiting to be sent, the callback receives a timeout exception. So do not infer the exception type from the delivery timeout alone; read the final error and the send-path state.

## 8. Set the retry window against the cluster's recovery time

If a leader election typically takes tens of seconds, a delivery limit shorter than that recovery time may cause the producer to give up just before the partition becomes available again. On the other hand, holding a record for too long may exceed the caller's deadline and keep buffers occupied. The book illustrates this with a broker election taking about 30 seconds and a 120-second delivery timeout for extra room; this is a policy example, not a universally optimal cluster setting.

Measure actual recovery time, decide what latency the caller can accept, and then set a delivery timeout with a suitable margin. Intentionally connect the application timeout to the Kafka timeout; if the caller stops waiting too soon while the producer continues sending in the background, a caller retry may run alongside the original send.

## 9. Let the producer retry; let the application handle the final result

The Kafka client has metadata, connection state, and sequence information needed to resend a request correctly. If a callback reports a retriable failure and the producer still has time within its delivery timeout, let the client complete its retry mechanism instead of immediately creating another `ProducerRecord`.

The application still needs to handle the final error, record a business identifier for investigation, alert on permanent failures, and decide whether it can start a new operation or needs reconciliation. “Let the client retry” does not mean ignoring the callback; it means avoiding a blind retry loop on top of a retry loop that already exists.

## 10. At-most-once and at-least-once describe different trade-offs

If a send that might have failed is not retried, a record may be lost, but retry is less likely to create a duplicate. This is close to an at-most-once choice at the producer boundary.

If the producer retries to improve the chance that a record is written, a send whose acknowledgement is uncertain may be processed again. That is the at-least-once risk. Idempotence adds a way to prevent an internal retry from producing two records in the log, but it does not make every external business effect exactly once.

## 11. A client retry and a new application send are different operations

A Kafka client retry of the same record within the same producer session can keep the producer ID and sequence number of that send. The broker has enough information to recognize the repeated request.

If a callback fails and the application builds a new `ProducerRecord` and calls `send()` again, the producer assigns the next sequence number. At the protocol level this is a new record. The same key, value, timestamp, or `eventId` in the payload does not make the broker treat it as a duplicate.

## 12. Multiple in-flight requests can change order during a retry

Suppose a producer has sent batch A and then batch B to the same partition. A fails temporarily, but B succeeds. If the producer retries A afterward, the broker may write B before A. The application's original send order would no longer match the log order.

Setting `max.in.flight.requests.per.connection=1` prevents a later batch from passing an earlier one in this case, but reduces overlap while waiting on the network. Current Kafka Java clients preserve ordering with multiple in-flight requests when idempotence is enabled; understand that guarantee together with the client version and its configuration requirements.

## 13. An idempotent producer associates identity and sequence with a send

An idempotent producer uses a producer ID (PID) to identify a sending session and sequence numbers to number records per partition. When it sends a batch, the protocol carries these values so the broker can check the batch's place in that producer's record sequence.

This is protocol metadata, not an idempotency key supplied by the application. The producer manages its PID and sequence; the application may still use an `eventId` to protect business operations in a database or another service.

## 14. The sequence is tracked separately for each producer and partition

One producer can send to multiple partitions. A sequence must therefore be understood together with the PID and destination partition; it does not create one global order across every record from the producer.

Within each producer-partition stream, the sequence advances as records are sent. If a request is retried after the broker has appended its first copy, the broker can compare the request's sequence with the recorded progress for that PID-partition pair and recognize the repeat.

## 15. The broker does not append a batch whose sequence it has already seen

When the broker receives a sequence already processed for that producer on that partition, it can recognize the retry and avoid appending a second copy. The important part is that the producer resends the same identity and sequence; the broker does not compare JSON payloads to guess that two records are identical.

Kafka 4.4 describes idempotence as preventing a resent record in this mechanism from creating a duplicate in the log. KIP-98 describes the foundation of PID, epoch, sequence, and broker checks. KIP-98 is an accepted design document; current defaults are checked separately against Kafka 4.4 documentation.

## 16. An unexpected sequence signals a problem with send progress

If the broker receives a sequence it did not expect, `OutOfOrderSequenceException` indicates that the producer and broker disagree about which record has been written; the API documentation warns that data may have been lost. Do not treat this as an ordinary timeout and enter an unbounded send loop.

Stop the path according to the client guidance, retain the logs and metadata needed for reconciliation, and determine whether the producer session can still be used or must be replaced. For a transactional producer, fencing and sequence errors can also affect the validity of a whole transaction; the dedicated transaction note analyzes that separately.

## 17. Idempotence preserves ordering without forcing a single in-flight request

In Kafka Java 4.4, `max.in.flight.requests.per.connection` defaults to 5. When idempotence is active, the client preserves partition ordering with a value no greater than 5; with idempotence disabled, retries and multiple in-flight requests can reorder batches when an earlier batch fails.

Setting the in-flight limit to one can still be a reasonable choice when an application wants a very easy-to-reason-about stream, but do not use it as the default fix for every problem. When throughput matters, keep idempotence and compatible settings, then measure latency, request volume, batching, and retry rates.

## 18. Kafka Java 4.4 settings are related

| Setting | Kafka Java 4.4 | Meaning |
| --- | --- | --- |
| `enable.idempotence` | `true` when no conflicting settings are present | Recognizes retries within a producer session |
| `acks` | `all` | Waits for the ISR acknowledgement condition |
| `retries` | `2147483647` | Retries recoverable errors; `delivery.timeout.ms` still limits time |
| `max.in.flight.requests.per.connection` | `5` | Idempotence requires no more than 5 |
| `delivery.timeout.ms` | `120000` ms | Total delivery limit after `send()` returns |

These are Kafka Java client 4.4 defaults, not defaults shared by every Kafka client. If idempotence is explicitly enabled while conflicting settings are present, the producer does not silently ignore the request: it raises a `ConfigException`. If idempotence is not explicitly set and the configuration conflicts, the client may disable it.

## 19. You do not need to set `retries` to a very large value by hand

Kafka Java 4.4 defaults `retries` to a very large value when the idempotence configuration is compatible. Setting `retries=0` disables automatic retries; choosing a small arbitrary count can make the producer give up before the cluster recovers. The book also advises against tuning `retries` and `retry.backoff.ms` by guesswork: measure recovery time, then choose the delivery timeout around the service's recovery needs and the caller's deadline. The book's 100 ms backoff value belongs to its release; current Kafka 4.4 uses an increasing backoff bounded by `retry.backoff.max.ms`.

The actual retry count still depends on how often errors occur, backoff, request timeout, batch waiting time, and the error type. A high `retries` value does not force the producer to keep a record forever; the delivery timeout or a non-retriable error can end the send sooner.

## 20. A final error may call for reconciliation, not a blind resend

When the producer reaches its delivery timeout, the callback reports that the send did not complete within the deadline. If the request reached the broker before the response was lost, the application still needs to consider that the record may have been appended. If the error certainly occurred before a request was sent, the broker could not have written it.

So error handling should retain a correlation ID or `eventId`, classify the error, and make a decision based on evidence. You might look up the business state, wait for a consumer to reflect the result, or replay a new operation using the same business idempotency key. Retrying without knowing whether the first effect happened is an easy way to turn a network incident into a double charge.

## 21. Asynchronous send still requires observing completion

`send()` can return a Future before the broker responds. With a callback, the callback receives the final result after the producer handles the request and its retries. If both the callback and Future are ignored, the application may never learn that a record failed.

A callback should not do heavy work or call back into the producer in a way that blocks it. Record enough information to investigate, count successes and failures, and send business decisions through a controlled path. The division between send, batches, and callbacks is described in [Producer, partitioning, batching, and compression](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 22. Acknowledgement still depends on replication settings

Idempotence handles a repeated send with the same producer identity and sequence; it does not increase the replication factor, keep the ISR large enough, or change the `acks` condition. `acks=all` only makes sense together with the replica state and topic's `min.insync.replicas`.

In other words, the broker may avoid appending the same retry twice while the question of whether the record was replicated safely remains. The note on [replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) separates those conditions.

## 23. Producer idempotence does not control consumers

A producer can write one record to the log for a send that was retried. A consumer may still read and process that record more than once if it stops before saving its checkpoint, as the note on [delivery, ordering, and processing](/en/notes/messaging/message-delivery-ordering-and-processing/) follows.

These are two separate questions: can a producer retry create duplicate records in Kafka; and can a consumer's business effect repeat when the record is delivered again? Producer idempotence answers only the first question, within the scope already described.

## 24. `transactional.id` opens a broader mechanism

`transactional.id` lets producer sessions recognize a stable logical producer, fence an older session, and recover transactions across a restart. It enables idempotence, but transactions add a coordinator, commit/abort boundaries, and requirements for how consumers read data.

Kafka transactions are useful for atomic writes within Kafka and for a suitably designed consume-transform-produce flow. They do not automatically combine a write to PostgreSQL, a payment API call, and a Kafka record into one transaction. A dedicated transaction note will examine those conditions in depth.

## 25. “Exactly once” must say where the effect occurs

“Do not create a duplicate Kafka record because the client retried” is a statement with a defined scope. “An order is charged once even if the process crashes” is a statement about an entire business operation, which may cross Kafka, a database, an external API, and several recovery paths.

If the storage boundary is omitted, a team can mistakenly assume producer idempotence solved a consumer's side effect. Always state exactly once in which log, for which producer session, across which transaction, and in which service.

## 26. A database and Kafka do not share a transaction just because they serve one request

Suppose a service stores a payment in a database and then sends an event. If the database commits but the Kafka send has an uncertain result, the two systems may disagree about whether the event was published. If the order is reversed, the event may arrive before the database has saved the payment.

An ACID transaction protects the transaction boundary of its database. It does not automatically create an atomic transaction with Kafka; the note on [ACID and transaction boundaries](/en/notes/database/acid/) analyzes how a database transaction protects data.

## 27. A business idempotency key must stay stable across attempts

A key such as `paymentRequestId` should be created by the business operation before its send attempts begin. If a callback retry generates a new UUID, the receiving system sees two different operations and cannot merge them.

The component that applies the effect should store the key and result atomically: either both the effect and the processed marker commit, or a later attempt may apply the effect again. If an external service supports an idempotency key, reuse the same key for every attempt of the same operation and follow that service's key-retention window.

## 28. Follow a payment through two kinds of retry

`paymentRequestId=pay-781` asks the system to write `PaymentCaptured` once. The leader appends record sequence 42 to partition 3, but the response is lost before the producer receives it. Compare two ways to continue:

| Moment | Producer's internal retry | Application calls `send()` again as a new request |
| --- | --- | --- |
| First request | PID 900, partition 3, sequence 42 is appended | PID 900, partition 3, sequence 42 is appended |
| After response is lost | Client resends the batch with sequence 42 | Application creates a new record; producer assigns sequence 43 |
| Broker receives it | Sequence was already seen; retry is recognized, no second copy is appended | New sequence; broker treats it as the next record |
| What to expect | One log record for the retried send | There may be two records even if key and value match |

The sequence numbers are illustrative; the application does not assign them. `paymentRequestId` still belongs in the business contract if a consumer or payment API must merge attempts for the same request.

## 29. Change one condition: the producer restarts before the application retries

If the process stops after a timeout and creates a new producer without a `transactional.id`, the new session receives a different PID. When the application resends the same payload, the sequence is evaluated in the new session; the broker cannot compare it with the old PID and conclude that the two calls are the same business operation.

At that point, reconciliation by business identifier or a suitable transaction/coordination mechanism is needed. Producer idempotence still helps with retries inside the new session, but it does not automatically connect business history across sessions.

## 30. Choose an action based on how much of the outcome is known

| What do we know? | Example | Response |
| --- | --- | --- |
| The request could not have been sent | Serialization failed before a request was created | Fix the data or configuration; retry after fixing the cause |
| The broker explicitly rejected it and the error is not retriable | Record exceeds a limit or authorization is missing | Do not repeat unchanged; fix the condition before deciding to send |
| The failure is temporary and the client has time left | Leader is changing or the connection dropped | Let the Kafka client retry and observe the final result |
| The response was lost after the request may have reached the broker | Timeout after broker processing | Retain the `eventId`; do not blindly create a new business operation; reconcile or reuse the same idempotency key |

This table is a way to ask the right questions, not a replacement for the client’s official error classification. For a specific exception, check the documentation for the version in use and whether the broker could have appended before reporting the error.

## 31. Check your understanding: does sending the same payload twice merge the records?

The application calls `send()` twice with the same key, JSON, and `paymentRequestId`. Kafka Java 4.4 has idempotence enabled. Can the broker guarantee that it writes only one record?

**Answer:** No. These are two sends created by the application, so the producer assigns different sequence numbers. Idempotence recognizes a request repeated during a retry; it does not compare content to infer that two calls represent one business operation. A consumer or service applying the effect needs a stable business key if those calls must be merged.

## 32. Summary and source scope

Retries help a producer get through temporary failures; a timeout does not prove that a record was not written. Idempotence gives the broker a producer ID and sequence number to recognize a retried send within a producer session. A new application send, a new producer session without `transactional.id`, a consumer replay, and a side effect in a database or external API all fall outside this deduplication mechanism.

The retry, ordering, `delivery.timeout.ms`, and idempotent-producer mechanisms are synthesized from Chapter 3, PDF pp.99–113, plus the quota/buffer warning on p133 of *Kafka: The Definitive Guide*, second edition. R0107 specifically reads pp.107–113 to close the deadline, backoff, and idempotence-configuration discussion; R0131 checks the p133 warning against the two timeout points. Current configuration and API behavior are checked separately against Kafka 4.4 documentation. KIP-98 is the accepted design source for PIDs, sequences, and transactions; transactions are mentioned only to establish scope, not to replace their dedicated treatment.

Official references checked: [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [KafkaProducer Java API 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html), [Kafka 4.4 error catalog](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/errors/package-summary.html), and [KIP-98: Exactly Once Delivery and Transactional Messaging](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/66854913/KIP-98%2B-%2BExactly%2BOnce%2BDelivery%2Band%2BTransactional%2BMessaging). Defaults are a snapshot of documentation checked on 2026-11-11. The lost-response scenarios and payment traces are illustrative inferences; no Kafka cluster or benchmark was run.
