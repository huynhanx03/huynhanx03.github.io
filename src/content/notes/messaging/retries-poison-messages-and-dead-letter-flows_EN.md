---
title: "Retries, Poison Messages, and Dead-Letter Flows"
category: "Messaging"
tags: ["messaging", "retry", "dead-letter", "recovery", "ordering"]
description: "Classify failures, bound retries, handle poison records, and recover from a dead-letter queue without silently losing data or breaking business order."
updated: 2026-11-07
translationKey: "messaging/retries-poison-messages-and-dead-letter-flows"
draft: false
---

A consumer reads order changes in sequence. The record at offset 41 has an invalid schema, so the application cannot parse it; records at offsets 42 and 43 are otherwise valid. If the consumer keeps retrying offset 41, the partition may stop moving. If it skips the record and continues, a projection may see order version 43 without ever applying version 41. If the consumer moves the failed record to another stream, the main stream can continue, but the business order has changed.

That is the problem addressed by **retries** and **dead-letter flows**: when should the system repeat an operation, when should it stop, and how can an unprocessable record reach someone who can repair it? Each choice changes where processing happens, how long it waits, and how the data can be observed. We will follow one concrete partition to see those trade-offs.

## 1. A retry only helps when another attempt can have a different outcome

A retry repeats an operation after it failed or did not return a known result. For example, a temporarily overloaded database may accept the same operation a few seconds later. But a record with a required field of the wrong type will still be invalid if it is sent again with the same bytes and the same code.

Before retrying, ask two questions: **could the cause go away on its own**, and **did the previous attempt already produce an effect**? The first helps classify the failure; the second helps prevent duplicate effects. A timeout does not prove that the operation never happened. The database may have committed and lost the response, so retrying a write or payment call can create a second effect unless the operation is idempotent.

## 2. Classify failures by cause, not by exception name

An exception such as `TimeoutException` describes what the client observed; it may not describe what happened on the server. Classify the failure using the boundary and evidence that can be checked:

| Situation | Likely behavior | Initial response |
| --- | --- | --- |
| The database temporarily refuses connections | May recover on its own | Retry within a limit, with a delay |
| An API returns `429` and a retry time | May recover when load falls | Honor the retry time if the contract provides one |
| The payload cannot be decoded with the current schema | Re-sending the same payload usually changes nothing | Isolate it while the schema, converter, or data is repaired |
| A business rule rejects an order | Not an infrastructure failure | Produce the appropriate business outcome; do not retry forever |
| A write times out | The outcome may be unknown | Look up its status or retry with an idempotency key |

“Transient” and “permanent” are operational hypotheses, not immutable labels attached to exceptions. An overloaded database may recover, but retries can add enough load to prolong the outage. A schema error usually will not disappear by itself, but a converter deployment may make the record processable. Record the observed cause and classification so the policy can be reviewed later.

## 3. Retrying a record is different from receiving it again after a crash

In a consumer, “retry” can refer to two different actions. The application may call its processing operation again while it still holds a record in memory. Or the broker may deliver the record again because its offset was not committed or the consumer restarted. Both can repeat a side effect, but the state owner and delay are different.

If the application wrote to the database and crashed before committing the offset, the next run may receive the record again. If it committed the offset before writing to the database and then crashed, the record may be skipped. The [Delivery, Ordering, and Processing Completion](/en/notes/messaging/message-delivery-ordering-and-processing/) note examines the boundary between side effects and checkpoints. A retry policy must work with that boundary: a “successful retry” in a log must not hide whether the record did or did not produce its business effect.

## 4. Bound retry attempts and delay

An unlimited retry loop can hold a worker forever, block a partition, and add load to a failing dependency. A retry policy needs a budget: a maximum number of attempts or a maximum elapsed time, the delay between attempts, and an action for when the budget is exhausted.

If many consumers retry on the same fixed schedule, they can all call a dependency just as it recovers. **Backoff** increases the delay; **jitter** adds random variation so the workers do not wake at the same moment. These are design choices, not one formula that fits every system. Set limits against the business deadline: waiting three minutes for an order may be acceptable, while an inventory decision in a synchronous request may need a faster response.

State exactly what the limit applies to: one record, one request, one process, or the entire processing lifetime. If a restart resets the counter, “five attempts maximum” can become effectively infinite across repeated restarts. For retry topics, carry an attempt count or expiration time in metadata if the limit must survive redelivery.

## 5. Recognize a poison message

A **poison message** is a record that repeatedly makes a consumer or processing step fail, often because its contents, schema, or another deterministic condition will not be fixed by sending the same record again. “Poison” is relative to a consumer and code version: a record rejected by the current converter may work after that converter is fixed.

A repeated failure at the same offset or event ID, with the same error class and stack location, is a signal to investigate. Do not classify from attempt count alone: a long transient outage can also accumulate attempts. Keep the error type, attempt count, first and last failure times, consumer version, and source location; do not put sensitive payloads in logs by default.

## 6. Choose where the next attempt will happen

There are three basic paths, and each preserves a different kind of order:

1. **Retry in the consumer:** keep the current record and wait for the dependency or worker to recover.
2. **Send it to a retry topic:** write the record to a topic for another attempt later; the main consumer may continue.
3. **Quarantine it in a dead-letter queue/topic (DLQ):** move a record that has exhausted its retries or cannot be processed automatically to a place that can be monitored, repaired, and deliberately recovered.

These are application patterns. Kafka does not know which exceptions every consumer should classify, how many retries to make, or which records are safe to skip. Kafka Connect has error reporting and DLQ behavior for a specific scope, which we will distinguish at the end.

## 7. In-place retries keep the flow simple but can block a partition

Suppose `orders-3` has offsets 41, 42, and 43. The consumer processes offset 41, and the database temporarily refuses the connection. If the consumer waits and retries 41, it cannot process 42 or 43 yet. This preserves the partition order because newer records do not pass the failed record.

The trade-off is that every later record waits, even when some records do not depend on that order. If the infrastructure failure lasts, lag and the age of the oldest record grow. The consumer must also manage polling, timeouts, and rebalances so it is not treated as unable to make progress. In-place retry fits short failures when preserving order matters and the wait is bounded.

## 8. A retry topic creates a separate waiting path, but changes observed order

If the consumer sends offset 41 to `orders-retry` and commits progress past 41, the main partition can continue with 42 and 43. That improves progress, but record 41 is no longer processed first in the same flow. By the time the retry consumer reads it again, the system may already have applied newer state.

A retry topic can implement a delay or several delay tiers, but reading from it does not automatically restore the original order. Carry correlation metadata such as the original topic/partition/offset, key, event ID, entity version, attempt number, and processing deadline. Keeping the same key in a retry topic does not create one shared order between the original topic and the retry topic; each partition log has its own positions.

If the business requires every event for an entity to be applied in sequence, options include blocking the original partition, pausing only the affected key, or having the projection check versions and hold later records until the gap is filled. The right choice depends on required isolation and parallelism; a shared retry topic often makes order harder to reason about.

## 9. Follow one invalid-schema record through three offsets

Suppose `orders-3` contains these records. Each event carries a version assigned by the order service; the changes are deltas, so every step must be applied in order.

| Offset | Event | Initial processing result |
| ---: | --- | --- |
| 40 | `OrderCreated`, version 40 | Applied |
| 41 | `AddressChanged`, version 41, invalid schema | Consumer fails while decoding |
| 42 | `OrderPaid`, version 42 | Not read if the consumer stops at 41 |
| 43 | `OrderShipped`, version 43 | Not read if the consumer stops at 41 |

With an in-place retry, offsets 42 and 43 wait; order is preserved, but the partition cannot progress until 41 is processed or someone chooses another action. If 41 goes to a retry topic and the main offset is committed, the consumer may apply 42 and 43. If 41 is later replayed as a delta, the projection is already at version 43; applying the older change can overwrite a newer address or create invalid state.

Because the payloads are deltas, a safe approach is usually to hold dependent steps until 41 is repaired and applied in order, or rebuild the projection from an authoritative source. Skip 41 only if the domain contract proves that the remaining events do not need its effect. A higher offset does not prove that an earlier event has been subsumed.

## 10. A DLQ is a work queue, not a trash can

A DLQ separates the main flow from records that need a person or a different code version. But moving a record to the DLQ only changes its operational status: it has not yet produced its original business effect. A dashboard showing low consumer lag does not prove that every order is updated if failed records are sitting in a DLQ.

Chapter 5 of *Building Event-Driven Microservices* illustrates this boundary with a branch that routes a processing failure to a dead-letter stream instead of silently dropping it. The topology only shows where the event is routed; it does not identify who monitors that branch, how the data is repaired, or when replay is safe.

A usable DLQ needs an owner, an alert when records arrive, a way to inspect the cause, enough retention for investigation, a repair procedure, and an explicit final decision: replay, publish a corrected event, discard with a recorded decision, or ask the source to resend. Without someone receiving the alert or a replay path, the DLQ merely delays data loss.

## 11. Preserve enough evidence to repair and replay

When placing a record in a DLQ, preserve enough information to reconstruct its context:

- the original payload, key, and headers when data policy allows;
- the original topic, partition, offset, and timestamp;
- the event ID, entity ID, and version/sequence when available;
- the consumer or connector, processing version, and failed step;
- the error class, sanitized details, attempt count, and timestamps;
- replay status so the same record is not accidentally replayed more than intended.

It is not always safe to copy a full payload into a log or a topic with broader access. Personal data, credentials, and secrets need appropriate redaction, encryption, authorization, and retention. Diagnostic records should provide enough context to find the cause without silently widening access to the data.

## 12. Recovery must fix the cause and choose a replay point

Before replay, identify whether the cause is in the record, code, or dependency. If the cause remains, replay only creates another failure cycle. After a fix, test a representative record, verify its output and side effects, and then replay the remainder with limits.

Sending a record back to the original topic appends it at the end of the log; it does not return it to its original position. Newer events may already have been applied. A replay therefore needs an ordering rule: rebuild the projection from an appropriate snapshot/checkpoint, send the record through a recovery flow with version checks, or temporarily block the affected entity until it catches up. If side effects can repeat, use a stable event ID or idempotency key; “replayed” does not make an operation idempotent.

Record the source and replay result, the number of successful and failed records, and the replay checkpoint. Do not delete the DLQ copy immediately after republishing; retain enough evidence to reconcile the result and investigate a second failure.

## 13. Writing to a DLQ is also a write that must be confirmed

When a consumer reads a source record, writes it to a DLQ, and commits the source offset, it must coordinate two writes. If it commits the offset first and the DLQ write fails, the record disappears from the main flow without being quarantined. If the DLQ write succeeds and the consumer crashes before committing, the record may be written to the DLQ again on redelivery.

Therefore, the DLQ write needs a stable source identity for recognizing duplicates, and the offset should advance only after the record has been durably saved according to the system’s contract. For consume-produce flows within Kafka, Kafka transactions can coordinate output records with input offsets within the supported Kafka transaction boundary; that does not automatically include a database or external API. The [Kafka Transactions and Exactly-Once Boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) note explains that boundary.

## 14. Kafka Connect provides error reporting within a defined scope

In Kafka Connect 4.4, error reporting covers failures in converters, Single Message Transforms, and sink connectors. The default is fail-fast: retry timeout is zero, tolerance is `none`, logging is off, and no DLQ is configured. To tolerate errors and write to a DLQ, configure that behavior deliberately; `errors.tolerance=all` allows the connector flow to skip problematic records, so consider what skipping means for the target system.

This small example shows the settings to understand; it is not a complete production configuration:

```properties
errors.retry.timeout=600000
errors.retry.delay.max.ms=30000
errors.tolerance=all
errors.log.enable=true
errors.log.include.messages=false
errors.deadletterqueue.topic.name=orders-sink-errors
errors.deadletterqueue.context.headers.enable=true
```

`errors.retry.timeout` limits how long Connect retries a failed operation; `errors.retry.delay.max.ms` sets the maximum delay between attempts, and Kafka 4.4 documents jitter after that maximum is reached. `errors.deadletterqueue.topic.name` names the DLQ for a record that fails in a sink connector, transform, or converter; it does not give every application consumer automatic retry/DLQ behavior. Disabling message logging helps avoid writing sensitive keys, values, or headers to logs. Configuration names and behavior depend on the version; check the documentation for the Connect version in use.

## 15. Observe both the main flow and the error flow

At a minimum, track retries, DLQ rate by error type and connector/consumer, the age of the oldest DLQ record, consumer lag by partition, time from failure to repair/replay, replay success rate, and duplicate replay count. A zero DLQ rate can also mean failures are being swallowed if failures are not recorded elsewhere.

Set thresholds according to business impact. One failed record in a financial audit flow may need an immediate alert; one telemetry record may be discardable under an agreed policy. Metrics need an owner, a response target, and a runbook; otherwise, the team knows a number changed but not what to do next.

## 16. Choose a response based on the invariant and the cost of waiting

| Condition | Often suitable | Risk to accept |
| --- | --- | --- |
| Short failure, retryable operation, order matters | Bounded in-place retry | The partition is blocked during the wait |
| Recoverable failure with a long wait; later records are independent | Scheduled retry topic | Later records may pass; attempts and order must be managed |
| Data needs repair or a repeated failure will not clear itself | Owned DLQ/quarantine | Business work remains incomplete until the DLQ is handled |
| Record is a delta that depends on an earlier version | Hold, repair, or replay in order | Progress is reduced for the affected entity/partition |
| An external effect may have happened before a timeout | Check the outcome or retry idempotently | Requires an identity and protocol with the receiving system |

Do not choose a DLQ just to make the lag dashboard look better. State which records may pass, how long a record may wait, how the system knows whether an effect occurred, who repairs failures, and whether the source permits replay.

## 17. Change one condition, and the recovery outcome changes

Return to `AddressChanged v41`. If the payload uses a `postal_code` field that the old converter cannot understand, retrying the unchanged record will not create a new schema. The converter or record must be repaired before replay. Because the event is a delta, holding dependent versions 42 and 43 preserves order.

Now change one condition: suppose `v43` is a **complete snapshot** of the order, and the source contract confirms that it contains the final state after every update through version 43. Depending on that contract, the projection can apply snapshot 43 and ignore an older snapshot; it need not wait for delta v41 to reconstruct the whole state. But if event 41 also represents an independent effect outside the snapshot—such as a required notification—the snapshot does not replace that obligation. A version sequence alone cannot decide; payload semantics and side effects determine how the gap can be filled.

## 18. Check your reasoning: can the record be sent to the end of the topic?

A partition contains `OrderAddressChanged v41`, `OrderPaid v42`, and `OrderShipped v43`. The consumer cannot decode v41, so it sends the record to a retry topic, commits the main offset, and processes v42 and v43. After the converter is fixed, the operations team republishes v41 at the end of the original topic. What can go wrong, and what condition would make replay safe?

**Answer:** The republished v41 is appended with a new offset after the other records; the consumer does not return to its original position. If the projection already applied 42 and 43, the late delta 41 may overwrite state or create an invalid result. Replay is safe when the recovery flow knows the original entity/version, can detect gaps and apply changes in order, or when the payload is a complete snapshot whose contract permits ignoring older snapshots. Side effects also need duplicate protection through an event ID or idempotency key, and replay results must be tracked while the DLQ copy is retained for reconciliation. A successful publish alone does not prove the data is correct.

## Summary: retrying, blocking, and quarantining are progress decisions

Retry when another attempt has a chance to succeed, the attempt budget is bounded, and an unknown outcome is handled safely. In-place retry preserves partition order but blocks later records; a retry topic lets the main flow continue but changes processing order; a DLQ isolates failures for repair but does not complete the business effect. To recover correctly, preserve source context, assign an owner and runbook, choose a replay point using version and payload semantics, then verify the output and side effects.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 5, “Event-Driven Processing Basics,” PDF pp. 97–106. The branching and merging discussion on PDF p. 99 illustrates routing a failed record to a dead-letter stream instead of silently dropping it. The chapter does not present all of the retry-topic, backoff, or DLQ procedures above; those are supplemental design synthesis and are labeled accordingly.
- [Apache Kafka 4.4: Kafka Connect User Guide — Error Reporting](https://kafka.apache.org/44/kafka-connect/user-guide/): Connect error scope, fail-fast defaults, and retry/log/DLQ example.
- [Apache Kafka 4.4: Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/): retry timeout, maximum delay, tolerance, logging, and DLQ settings.
- [Delivery, Ordering, and Processing Completion](/en/notes/messaging/message-delivery-ordering-and-processing/): delivery, side effects, offsets, and checkpoints.
- [Kafka Transactions and Exactly-Once Boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/): the Kafka transaction boundary between output records and input offsets.
