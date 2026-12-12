---
title: "Consumer Idempotency: Inbox Transactions and External Side Effects"
category: "Messaging"
tags: ["messaging", "idempotency", "consumer", "inbox", "transactions"]
description: "Trace an OrderPlaced event through redelivery, an inbox transaction, and an external payment call to see which boundary each mechanism protects."
updated: 2026-11-18
translationKey: "messaging/consumer-idempotency-inbox-and-side-effects"
draft: false
---

A consumer receives OrderPlaced, reduces inventory from 8 to 6, writes the database, and acknowledges the broker. The process stops just after the database commit but before the broker receives the acknowledgement. The broker cannot know that the inventory update happened, so it delivers the message again.

If the consumer subtracts two more units, inventory becomes 4 even though there is only one order. If it acknowledges before saving the change, a failure in between may make the broker skip an order the database never recorded. We need to put the database write and acknowledgement in a recoverable order, then make a redelivery recognizable.

This note separates three mechanisms often grouped under “exactly once”: business logic that is inherently idempotent, an inbox that deduplicates within a local transaction, and an idempotency key for an external service. Each mechanism protects a different scope.

## 1. Redelivery is a recovery mechanism, not proof that the consumer failed

With at-least-once delivery, a broker keeps an unacknowledged message and may deliver it again after a consumer disconnects, a process restarts, or an acknowledgement is lost. The message may have been processed successfully; the broker simply does not know that.

Consider this sequence:

1. The consumer receives event ID evt-order-42-v1.
2. The database commits the business effect.
3. The consumer sends an acknowledgement.
4. The connection breaks before the acknowledgement reaches the broker.
5. The broker delivers the same event again.

The consumer sees the second delivery but cannot infer from “received again” that the first attempt rolled back. Two events must be kept separate: whether the database committed and whether the broker learned of the acknowledgement. They belong to separate systems and separate confirmation boundaries.

With Kafka, marking the consumer position it has read is also a checkpoint separate from the application database transaction. [Consumers, Polling, and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) explains which offsets can be replayed or skipped. Here we narrow the question: how can a local database effect avoid being applied twice when the same event returns?

## 2. An idempotent handler and deduplication are not the same approach

An operation is idempotent if applying the same input again does not change the target state further after the first application. If a function maps state x to f(x), this property can be written as f(f(x)) = f(x). For example, setting a shipment status to SHIPPED twice can have the same result as setting it once, provided the operation does not create other side effects.

By contrast, subtracting two units from inventory is not idempotent: one application changes 8 to 6; two applications change 6 to 4. Sending email, creating a charge, or adding reward points also usually creates an effect on every call.

A handler can tolerate redelivery in two ways:

| Approach | Mechanism | Question to answer |
| --- | --- | --- |
| Design an idempotent operation | Repeating the same command still reaches the same result | Does it really only set the same state, or does it also send email, add money, and write an audit entry each time? |
| Track processed IDs | Store a stable identity and skip a repeated delivery | Which ID identifies the same event, and how long will the deduplication evidence remain? |

The two approaches can be combined. Idempotent handlers reduce damage when a replay outlives inbox retention. An inbox is still useful for operations that cannot be reduced to a simple state assignment. But an inbox does not make an external payment API part of the database transaction.

## 3. Choose an identity for one logical processing operation

The producer creates an event ID when it creates a logical event. If it resends that event because of a retry, relay, or consumer restart, the ID must stay the same. A delivery attempt is one transport try; it is not a new event.

| Value | Meaning | Suitable as a deduplication key? |
| --- | --- | --- |
| eventId | Identity of one logical event | Yes, if it stays stable across all redeliveries |
| attemptId | Identity of one delivery attempt or call | No; retries create a new attemptId and let duplicates through |
| orderId | The order the event refers to | Usually not; one order can emit OrderPlaced, OrderPaid, and OrderCancelled |
| Kafka offset | Position in one partition of one log | Only for a specific read arrangement; it can change when data is copied, republished, or moved to another stream |
| consumerName | Scope of the effect owned by a consumer | Pair it with eventId when separate handlers must process the same event independently |

A common inbox key is the pair (consumerName, eventId). consumerName should name a durable effect, such as inventory-reservation-v1, not the ID of a process that just started. If two business consumers receive the same event, each has its own inbox; the fact that consumer A processed it does not mean consumer B can skip it. Renaming consumerName or adding a new version also changes the key namespace: the old inbox will not block the new handler. Do that only when you truly intend to create a new effect or projection and have a replay plan; do not rename it on every deployment.

Identity also needs a contract. If the producer sends the same eventId with a different payload meaning, the inbox will treat it as a duplicate and may hide a data error. A system can store event type, aggregate version, or a payload hash to detect “same ID, different content”; this is a consistency check, not a substitute for defining eventId.

## 4. The inbox must commit with the local business effect

Suppose a consumer needs to reserve inventory for order O-42. We store the event marker and the inventory change in the same database transaction. The inbox table needs a unique key for the correct consumer and event scope:

Figure 3.12 in *Microservices Patterns* illustrates this local boundary by inserting the message ID into a `PROCESSED_MESSAGES` table and updating the business table in the same transaction. An existing ID makes the insert fail, so a redelivery does not repeat an already committed update. This note extends that example with consumer-scoped identity, concurrent attempts, and the limits when an effect lives outside the database.

~~~sql
CREATE TABLE processed_messages (
    consumer_name text NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    processed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (consumer_name, event_id)
);
~~~

Each column has a purpose. consumer_name separates the effects owned by independent handlers; event_id keeps its identity across redelivery; event_type helps with tracing and detecting mix-ups. The primary key both forbids duplicates and prevents a NULL identity. This is an illustrative schema; ID type, retention, partitioning, and operational columns depend on the system.

The processing order in PostgreSQL can be expressed as follows. The check for the number of rows returned is application pseudocode, not a standalone SQL statement:

~~~sql
BEGIN;

INSERT INTO processed_messages (consumer_name, event_id, event_type)
VALUES ('inventory-reservation-v1', 'evt-order-42-v1', 'OrderPlaced')
ON CONFLICT (consumer_name, event_id) DO NOTHING
RETURNING event_id;

-- If INSERT returns event_id:
--   apply the local business change, such as subtracting inventory once.
-- If it returns no row:
--   this consumer has already recorded the event; do not repeat the effect.

COMMIT;
-- Acknowledge the message to the broker only after the local commit.
~~~

When INSERT returns the ID, this new handler transaction has claimed the right to apply the effect. The inventory update must run before COMMIT, in the same transaction. When INSERT returns no row, this consumer already has the event ID in its inbox; this transaction does not run the inventory change again, and the consumer can acknowledge the redelivery afterward.

Do not commit the inbox row separately and then run the business logic. If the process stops after saving the inbox but before updating inventory, the next delivery will be treated as processed and the stock will never be reserved. Do not commit the business effect first and write the inbox in a second transaction either: a crash between those transactions lets redelivery subtract inventory again.

If the business update fails, roll back the entire transaction so the new inbox row disappears along with the incomplete effect. The broker has not been acknowledged. A retry can then start over. A permanent failure needs a different policy, such as a dead-letter flow or a durable rejection record; do not mark it successful just to avoid retrying.

## 5. A unique constraint arbitrates two concurrent deliveries

The approach “SELECT to see if eventId exists, then process if absent” has a race. Two workers can both read that no row exists and then both subtract inventory. A mutex in one process is also insufficient if multiple replicas or workers run on different machines.

The database unique key is the shared arbitration point. If two transactions insert the same consumerName/eventId pair, the database will not let both commit that row. The second transaction may wait for the first to finish: if the first commits, the second follows the conflict path; if the first rolls back, the second may still insert and become the worker that processes the event.

In PostgreSQL 18, UNIQUE/PRIMARY KEY defines uniqueness across one or more columns; INSERT ... ON CONFLICT DO NOTHING lets the application skip a conflict with a suitable index or constraint. This removes the race at the point where processing is claimed, but it does not preserve ordering between different events, call an external API, or replace the transaction around the business update. This SQL behavior is PostgreSQL-specific, not portable SQL syntax.

## 6. Put commit and acknowledgement in a recoverable order

After the database commits successfully, the consumer sends its acknowledgement or commits the corresponding offset. This order lets a redelivery after a crash become harmless:

~~~mermaid
sequenceDiagram
    participant B as Broker
    participant C as Consumer
    participant D as Consumer database
    B->>C: Deliver evt-order-42-v1
    C->>D: BEGIN; claim inbox identity
    C->>D: Apply local inventory update
    D-->>C: COMMIT succeeds
    C->>B: Acknowledge or commit checkpoint
    B-->>C: Record is no longer pending for this consumer
~~~

If the database has committed but the acknowledgement is lost, the broker may redeliver. The inbox recognizes the same eventId and prevents a second local effect. If the consumer acknowledges before the database commit, then the transaction rolls back, the broker may advance its checkpoint without a business effect. When the consumer can still receive the message in order, commit-before-ack therefore prefers a duplicate that can be deduplicated over losing uncommitted work.

Kafka and many brokers do not share one atomic transaction with an arbitrary application database. A Kafka transaction can coordinate reads and writes within Kafka under Kafka’s conditions, but it does not automatically combine a PostgreSQL commit or an HTTP request into the same transaction. [Consumers, Polling, and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) and [Kafka Transactions and Delivery Boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) explain these boundaries.

## 7. A crash matrix shows why the inbox and effect need one commit

Suppose the event reduces inventory from 8 to 6. The inbox key is (inventory-reservation-v1, evt-order-42-v1):

| Where did the process stop? | Database state after recovery | What happens on redelivery? |
| --- | --- | --- |
| Before the transaction starts | No inbox row; inventory is still 8 | The next attempt can insert the ID and process normally |
| After inserting the inbox row but before the update | Not committed; the transaction rolls back | The ID is gone, so the next attempt may process it |
| After updating inventory but before commit | Both insert and update roll back; inventory stays 8 | The next attempt runs again and may commit from the start |
| After commit but before acknowledgement | Inbox contains the ID; inventory is 6 | The duplicate is recognized; inventory is not reduced to 4 |
| After acknowledgement but before database commit | Only possible if processing order is wrong | The broker may skip an event while inventory stays 8 |
| Client loses its connection while waiting for COMMIT | The client does not know whether the transaction committed or rolled back | Do not infer the result from a timeout; retry the same eventId so the inbox can arbitrate |

A database transaction groups the two local changes as all-or-nothing. If the client loses the response at COMMIT, what the client observed differs from the database state: the commit may be durable even though its response did not arrive. Keeping the eventId unchanged across retries lets the unique key distinguish the two possibilities. Creating a new eventId after a timeout breaks this mechanism.

## 8. Follow the OrderPlaced trace instead of trusting the label “exactly once”

SKU-7 starts with 8 units. Event evt-order-42-v1 says order O-42 needs two. Consumer inventory-reservation-v1 does the following:

1. Open a transaction and insert the inbox key containing consumerName inventory-reservation-v1 and eventId evt-order-42-v1.
2. Subtract 2 from inventory: 8 becomes 6.
3. Commit the inbox row and inventory together.
4. The process stops before acknowledgement. The broker redelivers the same eventId.
5. The next attempt conflicts on the inbox key; the application does not subtract again, commits the unchanged work, and acknowledges the message.

Inventory remains 6, not 4. Change the condition at step 3: if the transaction rolls back because stock ran out or a write failed, the inbox row and subtraction disappear together. The message has not been acknowledged, so a retry can process it if conditions change, or route it through the error policy.

This mechanism protects the reservation effect in that database. It does not prove that an email was sent, a payment succeeded, or another service received an update.

## 9. An external API creates a boundary the local inbox cannot include

Suppose the handler writes an inbox row to PostgreSQL and also calls a payment provider. No ordering automatically turns the two systems into one transaction:

| Order | Failure | Possible result |
| --- | --- | --- |
| Call the payment provider, then commit the inbox | The provider charged the card; the process stops before commit | Redelivery may charge the card again |
| Commit the inbox, then call the provider | The process stops between the two operations | The inbox says processed, but payment was never requested |
| Call the provider and receive a timeout | The response is lost after the provider may have processed the request | The consumer does not know whether the charge exists |

A timeout is missing information, not proof that the operation failed. If retrying a call can create a new charge, a successful operation with a lost response is the most dangerous case.

A common design is to write the inbox, change local business state to PAYMENT_PENDING, and create a payment command/outbox row with a stable ID such as pay-42 in one consumer-local transaction. After commit, the consumer acknowledges the message. A separate worker calls the provider with idempotency key pay-42 and records the provider reference and result. If the provider receives the request but the response is lost before the worker records the result, the retry still sends pay-42; while the provider retains that key’s result, it can return the previous result instead of creating another charge. This connects the inbox to a transactional outbox; [Dual Writes and the Message Publication Boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains the outbox and relay in more depth.

The outbox does not make the provider a transaction participant. It preserves the intent to call in the local database, while a provider-side key may make repeated calls for one command return the same result. If the provider has no idempotency key, the system may need to look up a transaction by a separate reference, reconcile with the provider, or use a compensation process. Do not claim “exactly once” for an external side effect without a supporting contract.

## 10. An API’s idempotency key has provider-defined scope and lifetime

The key sent to an external API should represent one stable logical command, such as payment-command-42, not a new UUID every time a worker retries. If the first request was processed but its response was lost, resending the same key can help the provider recognize the same operation.

Stripe is one concrete example, not a rule for every API. Stripe’s current API v1 documentation says it stores the status code and body of the first request after endpoint execution begins; retries with the same key receive the saved result, including a 500 response. Validation failures before execution begins, or conflicts with another request using the same key that is currently executing, do not save an idempotency result. Retry parameters must match the original request. Keys may be pruned after they are at least 24 hours old; reusing a key after it has been removed is treated as a new request. API v2 has different retry behavior, so check the API version and provider actually in use.

This creates an operational limit: if an outbox row may be retried after the provider has forgotten the key, sending the same key string does not necessarily deduplicate the operation anymore. Before a late retry, the system may need to look up the created transaction, reconcile, or ask an operator to decide. Do not turn “same idempotency key” into a permanent promise when the provider keeps the result only for a limited period.

## 11. Inbox retention must match the replay horizon

An inbox only blocks a duplicate while its row still exists. If the row is deleted after seven days but an event can be replayed from an archive after three months, that replay looks new to the handler. Inventory or a payment may be applied again.

Choose retention by listing how a message can return: ordinary retry, time in a retry queue, dead-letter and redrive, log retention, backfill, replay after an incident, and backup recovery. Inbox rows must live long enough for the duplicate horizon the business needs to control. There is no universally correct TTL.

Backup lifecycles must line up too. If the database is restored to an old snapshot containing the business effect but not the corresponding inbox row, a later replay may repeat the effect. Restoring both inbox and business state from the same transactionally consistent snapshot better preserves their relationship; replay sources outside that snapshot still need review.

Long retention makes the table and index larger and raises the cost of inserts/lookups, vacuum, partitioning, backup, and data administration. Short retention makes replay dangerous. If the system needs cleanup, choose a business horizon and make the replay and reconciliation process explicit.

## 12. Deduplication does not solve event ordering

The inbox prevents applying evt-order-42-v1 twice. It says nothing about a new event evt-order-42-v2. If v2 cancels the order before v1 creates it, both have distinct IDs and appear new; processing them in arrival order may produce the wrong state.

When business logic depends on order, each aggregate can carry an increasing version. The handler checks expectedVersion before updating: v2 applies only when the current state is at v1; if v1 is missing, retain or retry the event according to policy. The version check must be checked and written atomically with the business update so two workers cannot both pass it. [Delivery, Ordering, and Message Processing](/en/notes/messaging/message-delivery-ordering-and-processing/) introduces the ordering boundary; the point here is that an inbox recognizes a repeat of the same event but does not restore the order of different events.

Duplicates and out-of-order events are separate dimensions:

| Situation | Identity | Main mechanism |
| --- | --- | --- |
| The same event is delivered twice | Same eventId | Inbox or idempotent handler |
| Two different events arrive out of order | Different eventId and version | Ordering, version check, state transition, or buffering |
| Same eventId arrives with different payloads | Same identity, conflicting content | Detect a contract violation, alert, or quarantine |

## 13. Observe duplicates and effects, not just handler errors

A system can be correct while seeing many duplicates due to rebalances, timeouts, or retries. Track inbox conflict counts and duplicate rates by consumer; a spike can point to slow acknowledgements, timeouts, repeated rebalances, or provider failures. Do not treat every duplicate as a bug: with at-least-once delivery, some redelivery is normal.

Useful signals include the age of unfinished messages, time from processing to commit, commit errors, inbox rows per consumer, inbox cleanup rate, provider calls retried per idempotency key, and provider results still marked “unknown.” Logs should record eventId, consumerName, aggregateId, and attemptId separately, while keeping sensitive data out of keys and logs.

When investigating a repeated charge or update, trace identity through the event, inbox, outbox command, and provider reference. If each layer uses a different ID without a stored mapping, it is difficult to tell whether two calls are retries of one command or two real business commands.

## 14. Check yourself: what gap remains if the ID is stored in a separate transaction?

A consumer receives PaymentRequested with ID pay-42. It writes pay-42 to a processed table in transaction A and commits, then reduces accounts receivable in transaction B. The process stops between A and B. The broker redelivers pay-42, the consumer sees the ID and skips it; accounts receivable was never reduced, but the message is acknowledged. Reverse the order: if the receivable update commits first and the process stops before the ID is stored, redelivery may reduce it again.

**Answer:** the deduplication marker and the database effect it protects must be written in the same local transaction. The broker acknowledgement follows that commit. If the effect lives in an external API, the local transaction cannot include it; use a durable command/outbox, an idempotency key under the provider’s contract, or reconciliation when the outcome is unknown.

## 15. Decisions to settle before implementation

| Decision | Specific question |
| --- | --- |
| Identity | When does the producer create eventId, and does it stay stable through retry, mirroring, and redrive? |
| Deduplication scope | Which effect does the consumerName/eventId pair represent? Are there independent handlers that each need to process the event? |
| Atomicity | Which inbox, state transition, and emitted data must commit together? |
| ACK/checkpoint | After which durable boundary does the broker receive acknowledgement? How are uncertain commit outcomes handled? |
| Concurrency | Which unique key arbitrates when two workers receive the same ID at once? |
| External API | What does the provider guarantee for the same key, same parameters, an in-progress request, and a lost response? |
| Retention | How long can retry, DLQ, archive replay, and restore return the event? |
| Ordering | What version or order do two distinct events for the same aggregate need? |
| Reconciliation | If a provider forgets the key or does not support keys, how is the side effect verified? |

## 16. “Exactly once” must name an effect and a boundary

An inbox does not make the broker deliver a message only once. The broker can still invoke the handler multiple times. What we can protect is one specific effect in one specific database: with a stable eventId, the right unique-key scope, and a transaction that covers both inbox and business update, redeliveries while the inbox row is retained do not create a second committed effect.

That scope does not include a payment API call, email, another database, or a replay after the inbox row is deleted. It also does not automatically ensure that two different events are handled in the right order. So when someone says “exactly once,” finish the sentence: “one which effect, under which identity, in which transaction, protected until when?” If there is no answer, the label is hiding the real boundary.

Correctness comes from a stable identity, a unique constraint to arbitrate concurrency, committing the inbox with the business update, and acknowledging the broker afterward. Every external side effect needs its own idempotency boundary or reconciliation path.

## Sources and further reading

- Chris Richardson, *Microservices Patterns*, section 3.3.6, “Handling duplicate messages,” PDF pp. 125–126. The book covers at-least-once redelivery, idempotent handlers, and a table for tracking message IDs.
- Narkhede, Shapira, and Palino, *Kafka: The Definitive Guide*, 2nd edition, Chapter 4, “Commits and Offsets” and “Commit Current Offset,” PDF pp. 163–168. Used to compare a Kafka checkpoint with business processing.
- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [INSERT and ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html), [Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html). The SQL example in this note is PostgreSQL 18.
- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests). A provider-specific example; retention and behavior depend on API version.
- Related notes: [Consumers, Polling, and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/), [Dual Writes and the Message Publication Boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [Delivery, Ordering, and Message Processing](/en/notes/messaging/message-delivery-ordering-and-processing/), [Kafka Transactions and Delivery Boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).
