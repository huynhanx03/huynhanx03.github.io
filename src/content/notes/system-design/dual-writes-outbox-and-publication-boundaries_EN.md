---
title: "Dual Writes and Message Publication Boundaries"
category: "System Design"
tags: ["system-design", "dual-write", "outbox", "messaging", "idempotency", "cdc"]
description: "Follow an order from database commit to consumer processing to understand the outbox, relay, duplicate delivery, and the limits of each transaction."
updated: 2026-11-28
translationKey: "system-design/dual-writes-outbox-and-publication-boundaries"
draft: false
---

Order **O-42** has just been saved successfully. But right after the database commits, the **Order Service** process stops before sending **OrderCreated**. To the **Inventory Service**, the event never happened; it has no reason to reserve stock.

Reversing the order does not solve the problem. If the service publishes first and the database transaction later rolls back, a consumer can receive **OrderCreated** for an order that was never created. Two writes to two separate systems do not become one transaction just because they appear in the same function.

This note follows that boundary from the database to the broker and consumer. We will see how a transactional outbox preserves the intent to publish an event alongside business data, then why the relay and consumer still need to tolerate duplicate messages.

## One business change, two writes

Suppose the Order Service creates an order and notifies interested services. Two operations must agree:

1. Write the order to the Order Service database.
2. Send OrderCreated to a broker for other services to process.

If the service writes the database first and publishes second, the process can fail between those steps. The order exists, but the event is missing. If the service publishes first and then writes the database, that database transaction can fail after the broker has delivered the message. A consumer then sees an event for a change that does not exist.

| Order of operations | Failure between them | Remaining state |
| --- | --- | --- |
| Commit the database, then publish | Process stops after commit | Order exists; event has not reached the broker |
| Publish, then commit the database | Database rolls back after the broker receives the event | Consumer sees an event for a change that never existed |
| Write business data and an outbox row in one local transaction | Process stops after commit | Both the order and the intent to publish remain in the database |

The hard part is not choosing which statement runs first. The two systems have independent commit state. Without a transaction protocol coordinated across the database and broker, no single statement turns both writes into one atomic commit.

The book also considers a distributed transaction spanning the database and broker, then rejects it as the default for modern applications. The author notes that some brokers in the book’s publication context do not support this coordination. That statement belongs to the edition’s technology landscape; the durable point is to verify the exact protocol and transaction scope that both systems support before relying on it.

## The outbox stores the publication intent with business data

A **transactional outbox** adds a row to an outbox table inside the same transaction that saves the business change. The service does not need to send a message while that transaction is running. Instead, it stores a durable promise: “if this order commits, the event to publish is ready too.”

The following SQL is illustrative; table names and syntax depend on the database:

~~~sql
BEGIN;

INSERT INTO orders (id, status)
VALUES ('O-42', 'PENDING');

INSERT INTO outbox_events (
  event_id,
  aggregate_id,
  aggregate_version,
  event_type,
  schema_version,
  payload
)
VALUES (
  'evt-42-v1',
  'O-42',
  1,
  'OrderCreated',
  1,
  '{"orderId":"O-42","status":"PENDING"}'
);

COMMIT;
~~~

Both rows commit or roll back together. If the transaction rolls back, neither the order nor the event appears. If it commits, a relay can find the outbox row even if the application process stops before calling the broker.

An outbox can also hold a **command**, not only an event that has already happened. In the book’s `CreateOrder` example, Order Service stores the order as `PENDING` alongside commands asking Consumer and Restaurant to validate its details; the API returns the order ID only after the local transaction commits. Validation happens after the response and may finish later. The outbox protects the intent to continue the workflow, but it does not turn the initial response into confirmation that the order passed validation. The [service-communication note](/en/notes/system-design/service-communication-and-contract-boundaries/) traces the states and the contract visible to the client.

The outbox is therefore neither a small broker nor proof that a consumer received the message. It is a temporary queue in the producer’s database. A worker, usually called a **relay**, is responsible for moving committed rows to the broker.

| Common data | What it is for |
| --- | --- |
| **event_id** | Keeps the identity stable when the same event is sent again |
| **aggregate_id** | Identifies the order or aggregate that owns the event |
| **aggregate_version** or sequence | Helps detect order within one aggregate when needed |
| **event_type**, **schema_version** | Identifies the contract and payload version a consumer is reading |
| **payload**, **created_at** | Stores the content to publish and its creation time for tracing |

This is an illustrative design, not a required schema. Keep only fields with a clear purpose; a payload can contain sensitive data, so access and retention need deliberate policies. When an event shape changes, a schema version and compatibility rules help producers, relays, and consumers evolve without a lockstep deployment.

## Follow an event through the relay

A relay usually reads pending outbox rows, sends them to the broker, then records that a row has been handled in whatever way the implementation chooses. Some systems set published_at; others delete a row after the broker acknowledges it. The exact mechanism differs, but the order between acknowledgement and recording creates an important failure window.

~~~mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant O as Order Service
    participant D as Order database
    participant R as Outbox relay
    participant B as Message broker
    participant I as Inventory consumer
    participant ID as Inventory database

    C->>O: Create O-42
    O->>D: BEGIN; insert order + outbox event
    D-->>O: COMMIT
    O-->>C: Order is PENDING
    R->>D: Read evt-42-v1
    D-->>R: Committed outbox row
    R->>B: Publish evt-42-v1
    B-->>R: Broker acknowledgement
    R->>D: Mark row published
    B->>I: Deliver evt-42-v1
    I->>ID: BEGIN; record inbox ID + apply local effect
    ID-->>I: COMMIT
    I-->>B: Consumer acknowledgement
~~~

The client response can say the order was accepted or is PENDING. It should not imply that every consumer has finished processing it. The outbox lets the service resume publishing after a commit; downstream processing delay remains part of the business contract.

## A crash between publish and recording can cause a duplicate

Suppose the broker has received the event, but the relay stops before recording the outbox row as sent. After restarting, the relay sees the row still pending and sends it again. If the relay marks the row complete before the broker confirms durable acceptance, a crash in the opposite window can lose the event.

Because the relay cannot always know whether the broker received a message after a connection failure, designs commonly prefer retaining the row and retrying. This avoids forgetting an event that committed, but it can publish the event more than once. “Send once” and “recover when the outcome is unknown” are different goals.

| Failure point | Durable evidence | Recovery |
| --- | --- | --- |
| Before the order transaction commits | No order or outbox row has committed | The client can retry; order creation needs its own identity if a retry must not create another order |
| After commit, before the relay reads | The order and outbox row remain in the database | The relay reads and publishes the row when it resumes |
| Broker receives the event, relay has not recorded the acknowledgement | The outbox row can still appear pending | The relay can publish the same event_id again |
| Relay records completion before the broker durably confirms | The outbox is no longer treated as pending | The broker might not have the event; this order risks losing the notification |
| Consumer commits its effect, then stops before acknowledging | The local effect committed, but the broker has no acknowledgement | The broker can redeliver; the consumer must recognize the processed event |

What a “broker acknowledgement” guarantees also depends on the broker’s configuration and contract: an acknowledgement might only mean the broker received a request, or it might confirm a specific persistence policy. The relay must rely on the broker’s actual guarantee rather than assume that every acknowledgement means the same thing.

## An inbox makes local effects tolerate redelivery

A consumer can store processed event IDs in an **inbox** or processed_messages table. The inbox row and the consumer’s business update should be in the same local database transaction:

~~~text
BEGIN consumer-local transaction
  INSERT inbox(consumer_name, event_id)
  if event_id is new:
    apply the local business change
COMMIT
ACK message
~~~

If the message was already processed, a unique constraint on `(consumer_name, event_id)` tells this consumer not to repeat the effect. The composite key lets another consumer process the same event independently. If the consumer stops before commit, both the inbox row and business update roll back, so the message can be retried. If it stops after commit but before acknowledging, the next delivery finds the ID and skips the second update.

This makes **one effect in the local database** tolerate retries, provided that the ID stays stable and the inbox is retained long enough for the replay window. It does not include a payment gateway call, email, or write to another database in the inbox transaction. Those external effects need their own idempotency contract or another outbox owned by the service that performs them.

## Follow order O-42 through a process failure

We start with a database that has no order O-42. The client asks to create it:

1. The Order Service starts a transaction, writes the order as PENDING, and adds evt-42-v1 / OrderCreated to the outbox.
2. The database commits both rows. Order Service returns an accepted result.
3. The process stops before the relay reads the outbox. No event is lost: the outbox row is still pending work.
4. The relay resumes and sends evt-42-v1 to the broker. The broker receives the message, but the relay stops before updating published_at.
5. After restarting, the relay sends evt-42-v1 again. The broker or consumer can observe two deliveries.
6. Inventory Service receives the first delivery, records the ID in its inbox, and applies its local inventory update in the same transaction. It commits, then acknowledges the message.
7. When the duplicate arrives, the inbox already contains the ID; the consumer does not reserve stock a second time and still acknowledges the message.

The order commit remains paired with the intent to publish. Change the condition at step 4—the broker did not receive the event—and the relay still has a pending row to retry. If the relay cannot distinguish “the broker did not receive it” from “the broker received it but the acknowledgement was lost,” retrying can create a duplicate. The consumer must make that retry harmless.

## Polling and transaction-log tailing are two relay options

The book describes two common ways to move outbox data to a broker:

| Approach | What the relay does | Costs and conditions |
| --- | --- | --- |
| Polling publisher | Periodically queries pending outbox rows, sends a batch, then updates their status | Simple and often sufficient at small scale; frequent polling adds query load, and multiple workers need a way to claim batches without racing for the same rows |
| Transaction-log tailing / CDC | Reads committed changes from the transaction log, filters outbox changes, then publishes them | Can reduce polling queries and latency; requires operating a connector, tracking offsets, log-reading permissions, retention, and recovery after the connector falls behind |

Some NoSQL databases can store an event with the update to one record, such as appending an event to an aggregate attribute. This preserves the write boundary only if the database provides a suitable atomic operation; finding and publishing pending events then depends on the database’s query or change-stream capabilities.

CDC does not automatically turn every table change into a good business contract. If consumers receive internal column names directly, the database schema has silently become an API. An outbox lets the service write an intentional event; CDC is one way to read those rows. The [Debezium Outbox Event Router documentation](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html) shows how an event ID and aggregate ID can be used when converting outbox rows into messages. With Kafka, using the aggregate ID as a key can help events for one aggregate reach the same partition; detailed ordering and parallel processing belong in [service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/).

### The book’s CDC examples belong to its publication context

To compare ways of reading committed changes, Richardson names Debezium, LinkedIn Databus, DynamoDB Streams, and Eventuate Tram. In the book’s descriptions, Debezium sends database changes to Kafka; Databus reads Oracle’s transaction log to synchronize derived data stores; DynamoDB Streams retains a time-ordered sequence of item changes for 24 hours; and Eventuate Tram can read the MySQL binlog, PostgreSQL WAL, or use polling to move outbox rows to Kafka. The 24-hour window and product mappings are descriptions from the book’s edition, not a current feature matrix.

The book calls transaction-log tailing a more sophisticated approach than polling, but one that is harder to implement: it may require database-specific APIs or a connector. The author describes Debezium as capturing changes from MySQL, PostgreSQL, or MongoDB but leaving application-level message APIs outside its scope. He presents Eventuate Tram as a framework that combines messaging APIs with transaction-log reading or polling. Whichever tool you choose, verify offset persistence, log-retention windows, duplicate handling, and recovery after a long connector outage.

## Identity and ordering need their own rules

Different IDs answer different questions. Reusing one ID for everything makes retries, tracing, and deduplication harder to reason about:

| Identity | Question it answers |
| --- | --- |
| orderId / aggregateId | Which order or aggregate is this event about? |
| eventId | Is this the same logical event being delivered again? |
| correlationId | Which business workflow do these requests and messages belong to? |
| attempt | Which relay or consumer attempt is this? |

A retry of the same event keeps its eventId; the attempt count changes independently. Changing eventId on every retry makes the inbox see each delivery as a new event and repeat its effect.

If one aggregate emits OrderCreated and then OrderCancelled, a consumer might need to preserve that order. Sorting outbox rows by timestamp alone does not necessarily preserve processing order when several relays run or when a broker distributes messages across partitions. A design must choose the required scope—often per aggregate—record a meaningful sequence or version, use a matching routing key, and let consumers detect gaps or out-of-order events. Do not assume the entire system has one global order. See also [Service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/).

## The outbox solves one boundary, not the whole workflow

The outbox pairs **a change in one database** with **the intent to publish an event** in the same local transaction. It does not:

- commit the producer database and broker as one distributed transaction;
- confirm that a consumer finished its work;
- prevent the relay from delivering a message more than once;
- make an external effect outside the consumer database idempotent;
- preserve ordering if the publisher and broker were not designed to do so;
- guarantee the relay will run if pending rows are ignored or the transaction log expires.

If a business process crosses several services, each service still needs to protect its own local transaction and business state. Workflow coordination, retries, compensation, and recovery belong in [Sagas and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) and [Saga concurrency and recovery](/en/notes/system-design/saga-concurrency-and-recovery/).

## A framework can package boilerplate; it does not change the guarantee boundary

In Chris Richardson’s Java examples, Eventuate Tram places higher-level APIs on top of basic message sending and receiving:

| API layer in the example | Responsibility it illustrates |
| --- | --- |
| `MessageProducer` and `MessageConsumer` | Send messages to a channel and subscribe to messages from a channel |
| `DomainEventPublisher` and `DomainEventDispatcher` | Publish events emitted when an aggregate is created, updated, or deleted, and route them to handlers by aggregate and event type |
| `CommandProducer` and `CommandDispatcher` | Send a command to a service with a reply channel and return a command ID; the dispatcher routes each message type to its handler |

These APIs let an example name a business interaction instead of repeating low-level transport code. The book’s explanatory box also discloses that the author uses frameworks he developed: in his assessment at publication time, many capabilities needed for microservices lacked widely used frameworks; otherwise, examples would expose much more boilerplate or depend on a less widely adopted framework. He offers two options to readers: use the framework or study it and implement the ideas themselves. This is the author’s explanation for the book’s choice, not a survey of today’s ecosystem.

The book says Eventuate Tram supports transactional messaging and duplicate-message detection. Those are capabilities of the implementation it describes; they do not follow from using any broker or client library. Duplicate detection only protects the effects inside the transaction coordinated by the framework; it does not make a payment-gateway call or a write to another database atomic. Keep the mechanism separate from the library: store the event with the data in a local transaction, let a relay deliver it, and protect each consumer’s own effect.

## Check your understanding

**1. Why is UPDATE orders followed by a broker call unsafe even when both lines are in one function?**

Because the database and broker commit independently. The process can stop after the database commit but before publish, or the broker can receive a message before the database transaction rolls back.

**2. What does the outbox guarantee for creating O-42?**

If the local transaction commits, both the order and outbox row exist; if it rolls back, neither exists. The relay can find the event after the application process stops.

**3. The broker receives the event, but the relay stops before published_at. What can happen?**

The relay can send the same event again after restarting. That is why eventId stays stable and consumers must tolerate duplicates.

**4. Why record the inbox ID and update a projection in the same transaction?**

So that “this ID was processed” cannot commit separately from its local effect. If the writes are separate, the consumer could save the inbox row and stop before the business update, or update the business data and stop before saving the inbox row.

**5. Does the outbox guarantee that a payment is charged once?**

No. If the consumer calls an external payment gateway and then writes its inbox row, the process can stop after the gateway charges the card but before the inbox commits. The gateway needs an idempotency key or a separate coordination mechanism.

**6. What happens if the process stops before the order-creation transaction commits?**

The order and outbox row both roll back, so the relay does not publish OrderCreated. If the client retries, the create-order API still needs to recognize the same logical request if it must not create two orders. The outbox protects one local write; it does not replace idempotency for the incoming request.

## References

- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, sections 3.3.6–3.3.8, Figures 3.12–3.14, and the Eventuate Tram examples (physical PDF pp.126–133); section 3.4.2 and Figure 3.18 on writing a `PENDING` order and validation commands to the outbox before returning (pp.136–138). The replica, validation outcomes, and response contract are explained in the service-communication note.
- [AWS Prescriptive Guidance: Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), checked for dual writes, duplicate delivery, and consumer idempotency on 2026-11-02.
- [Debezium Documentation: Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), checked for event IDs, aggregate keys, routing, and payload on 2026-11-02.

