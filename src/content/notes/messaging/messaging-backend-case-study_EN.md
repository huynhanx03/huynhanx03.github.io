---
title: "Case Study: An API, Database, and Kafka Failing Together"
category: "Messaging"
tags: ["event-driven", "outbox", "kafka", "recovery", "projections"]
description: "Follow one order through an API, transaction, outbox, Kafka, and three consumers; trace each crash window to distinguish durable state, possible replays, and what the caller actually knows."
updated: 2026-11-07
translationKey: "messaging/messaging-backend-case-study"
draft: false
---

A customer clicks “Place order” while the connection between the browser and server is unstable. The server may have committed the order while the response never reached the browser. Later, a connector may publish an event to Kafka and stop before persisting its checkpoint. A consumer may update a projection and stop before committing its offset. All three situations can look like “loading” or “retry” in the interface, but the durable state inside the system is different.

This article follows one order through an API, database, outbox, Kafka, and three consumers. The goal is not to label the entire system “exactly once.” It is to identify which invariant each boundary protects, what state a crash can leave behind, and what the caller can know.

For an explanation of each mechanism, see [service communication](/en/notes/network/api-communication/), [ACID and transaction boundaries](/en/notes/database/acid/), [outbox and CDC](/en/notes/messaging/outbox-cdc-and-event-publication/), [consumer idempotency and inboxes](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [Kafka transactions](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/), and [replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/). Here we connect them into one flow so we can see what no individual mechanism can protect on its own.

## 1. What must remain true about the order?

Suppose a customer submits order `O-784`, containing two units of product `P-12` and one unit of `P-37`, for a total of 850,000 VND. The API receives request key `checkout-9f2`. The system has three independent consumers:

1. **Inventory** maintains an inventory projection and creates a reservation.
2. **Notifications** sends an order-received email; the email does not claim that inventory has been reserved.
3. **Order view** updates the order history page that the customer queries.

We need to distinguish three states often collapsed into “the order is done”:

- **The order was accepted:** the order service committed the order and the event it needs to publish.
- **The event was distributed:** Kafka stored the event and consumers can read it.
- **Downstream effects completed:** each consumer updated its own state or performed its assigned side effect.

The API may return `202 Accepted` when it has recorded the order but the consumers have not finished. That response only says the request was accepted for processing; it does not prove that inventory is reserved or that a packing job exists. If the product needs a completion status, the API must provide a way to query it later.

## 2. Choose data ownership boundaries

The order service owns the order lifecycle: creating an order, checking order conditions, and deciding when its state changes. It stores that state in its database. Inventory, notifications, and order view keep their own data for their read needs; these projections are not three peer owners of the same order record.

The conclusion of *Building Event-Driven Microservices* positions the event broker as a data-distribution layer between bounded contexts: a domain publishes data through an event contract, while each consumer builds the read model that fits its domain. This separates communication from business logic and lets new services compose from streams. In this example, the Order database remains authoritative for the official order state; Kafka is a durable distribution log for downstream consumers. Another architecture might choose a broker as the source of truth for a particular stream, but it must define retention, ordering, correction, and ownership before using that phrase.

Sharing Kafka, a schema registry, and data-discovery tools helps teams explore contracts; container orchestration, CI/CD, monitoring, and logging support operations. Sharing one internal database so services can read one another’s tables blurs ownership: a column change can make another domain depend on a schema it does not control. Shared infrastructure should make contracts clear and operations repeatable; it does not replace data ownership.

## 3. Write the order and the intent to publish in one transaction

If the order service writes the order to its database and then calls Kafka, those two writes do not belong to a shared transaction. Two failure windows follow:

- The database commits but the Kafka send fails: the order exists but the event does not arrive.
- Kafka receives the event while the database rolls back or has not committed: consumers hear about something the domain has not recorded.

The outbox narrows this gap. In **one database transaction**, the order service writes the `orders` row and an `outbox_events` row describing the `OrderPlaced` event. If the transaction commits, both rows exist; if it rolls back, both disappear. PostgreSQL describes a transaction as an all-or-nothing group of operations, but that transaction covers only operations in the database; it does not pull Kafka into the same boundary automatically.

The outbox row and relay add writes, storage, cleanup, and operational work; local atomicity does not make the pattern free. [The outbox and CDC note](/en/notes/messaging/outbox-cdc-and-event-publication/) compares these costs, queue ordering, and serialization before or after the write.

~~~sql
BEGIN;

INSERT INTO orders (order_id, customer_id, status, total_vnd)
VALUES ('O-784', 'C-17', 'ACCEPTED', 850000);

INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
VALUES (
  'evt-O-784-1',
  'O-784',
  'OrderPlaced',
  '{"orderId":"O-784","customerId":"C-17","items":[{"sku":"P-12","quantity":2},{"sku":"P-37","quantity":1}],"totalVnd":850000,"schemaVersion":1}'
);

COMMIT;
~~~

This is illustrative SQL for showing the boundary, not a complete schema or a command that was executed. Money uses `total_vnd` to avoid decimal ambiguity; production code also needs constraints, an idempotency key, inventory validation, access controls, and an outbox retention policy. The order service should publish a domain event consumers need, not automatically turn every table row change into a public event.

## 4. A request key lets the caller retry the same intent

The outbox protects the relationship between a database change and the intent to publish an event. It does not by itself solve the client resending an HTTP request after losing the response.

The order service can accept an idempotency key such as `checkout-9f2`, scoped to the caller and operation. In the transaction, the service stores the key, a payload fingerprint, `order_id`, and the result to return; the key has a uniqueness constraint. When a request arrives again:

- Same key, same payload: return the stored result without creating another order or event.
- Same key, different payload: reject it as a conflict, because a key must not change meaning across retries.
- New key: begin a new business request.

This is an application contract that must be designed, not behavior that HTTP or Kafka provides automatically. The retention period for keys must exceed the real retry window. If the key is removed too soon, an old request may be interpreted as a new order.

## 5. A lost response does not tell us the transaction rolled back

Suppose the database successfully commits `O-784` and outbox event `evt-O-784-1`, but the process dies before the `202` response reaches the browser. The database has durable data; the browser sees only a timeout. A timeout says the caller did not receive a response before its deadline, not that the server failed to commit.

When the browser resends `checkout-9f2`, the service looks up the stored key and returns the same `O-784`. If the first attempt did not commit, the transaction leaves no order or outbox row and the retry can create the result. If the server loses its database connection exactly while sending `COMMIT`, the application also needs to look up the stable key instead of guessing that the commit failed.

So “the data committed” and “the caller knows it committed” are different facts. The idempotency key connects the two observations to the same business operation.

## 6. A relay moves the outbox to Kafka, across another boundary

A relay can poll the outbox table or use CDC to read the transaction log. It takes a committed event and publishes it to the `orders.events` topic, using `O-784` as the message key; with the default hash partitioner and an unchanged partition count, events with the same key normally go to the same partition. If the partitioner is customized or the partition count changes, verify the resulting order. The relay preserves `evt-O-784-1` as the event identity.

If the relay stops before publishing, the outbox row remains the data that still needs to be sent; the connector can resume from its checkpoint after recovery. If the broker acknowledges the publish but the relay stops before advancing its source checkpoint, the same event can be sent again when the relay resumes. The exact behavior depends on the connector, checkpoint, and offset storage; consumers should still recognize replays using a stable event ID.

The current Debezium Outbox Event Router has default conventions for event ID, aggregate ID/key, aggregate type, and payload; the event ID can help detect duplicates, while the key associates the event with a partition. This is Debezium behavior under the relevant configuration, not a guarantee shared by every relay. Monitor connector lag, the age of unpublished outbox rows, WAL/retention when using log-based CDC, and cleanup procedures.

## 7. Three consumers keep three separate outcomes

Kafka lets each consumer group read the same event independently. One event for `O-784` can create three processing paths:

| Consumer | Its own state or effect | A retry is safe when |
| --- | --- | --- |
| Inventory | Creates a reservation by `order_id` and updates an inventory projection | The same event ID/order cannot create a second reservation |
| Notifications | Sends an “order received” email through a provider | The provider supports an idempotency key or the workflow can reconcile sends |
| Order view | Updates the projection used by the order history page | Upsert by `order_id` and event version cannot regress state |

One slow consumer does not necessarily block the other consumer groups. Conversely, an API returning `202` does not mean all three are done. If the customer page needs to show progress, the order service can store downstream status reported by events or a workflow; that status aggregation has its own failure boundary and is not included in the original `202` promise.

Each consumer must decide whether its projection represents **current state** or **a history of transitions**. Upserting the same current state can be idempotent; incrementing a counter or sending email is not automatically idempotent just because the message content is unchanged.

## 8. Update the projection and write the inbox in one transaction

Suppose the `order-view` consumer processes the event. It can open a local transaction, insert `evt-O-784-1` into an inbox table with a unique key, update the projection for `O-784`, and commit. The consumer commits the Kafka offset only after the local transaction succeeds.

If the event is delivered again, the unique constraint on the event ID tells the consumer it has already applied it. If the inbox and projection are in the same database transaction, either both commit or neither does. This is commonly called an inbox or consumer-side deduplication. Schema details and offset ordering are covered in [consumer idempotency and inboxes](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

Offset ordering matters:

- **Write the projection, then commit the offset:** a crash in between can cause replay; the inbox/idempotent update absorbs it.
- **Commit the offset, then write the projection:** a crash in between can make Kafka skip the event even though the projection was never updated.

Therefore, “commit after the side effect” favors replay and requires idempotency; “commit before the side effect” can lose the effect. If the destination state lives in a database outside Kafka, a Kafka transaction does not automatically combine the offset commit with that database transaction.

## 9. Crash matrix: what is durable, and what does the caller know?

The table assumes the database is durable under its configuration, Kafka retains an acknowledged record under its replication configuration, and operations are ordered as described. “Caller” means the application that called the API; it cannot infer consumer status from a `202` response alone.

| Stop point | Durable state that may remain | What the caller knows | How to continue |
| --- | --- | --- | --- |
| Before DB commit; transaction rolls back | No committed order or outbox row | It may see an error/timeout; the response alone may not reveal how far processing got | Retry with the same request key |
| DB commit succeeds; HTTP response is lost | Order, idempotency record, and outbox are durable together | It does not know the first attempt committed or whether consumers finished | Retry the same key, get the same `order_id`, then query status |
| Relay reads outbox but has not published | Order and outbox remain in the DB; event is not in Kafka yet | The API caller only knows the request was accepted if it received a response | Relay resumes from the source; monitor row age/connector lag |
| Kafka has the event; relay checkpoint is not durable | Kafka may have the event while the source record is not yet marked read | The API caller does not know whether the internal relay delivered it | A replay may duplicate; consumers deduplicate by event ID |
| Consumer stops before DB commit | No inbox/projection commit for that event | The API caller does not know the consumer attempted it | Offset has not advanced under the selected order; read again |
| Consumer DB commit succeeds; offset is not committed | Inbox/projection are durable; Kafka may deliver the event again | The caller still knows only what an API/status endpoint has reported | Replay; inbox/unique event ID suppresses the repeated effect |
| Offset commits before projection write | Offset may advance while projection is missing | The caller cannot see the gap without status/monitoring | This order is dangerous; recover/replay from a checkpoint or rebuild |
| Email/provider accepts the request; consumer stops before recording it | Email may have been sent; inbox/offset may not be durable | The API caller does not know the email was sent | It may be sent again; use provider idempotency if available or reconcile |

Each row answers two different questions: what the system stored, and what evidence the caller has about the outcome. The same timeout can mean no commit, a committed operation with a lost response, or a slow consumer. A status resource, idempotency, and internal observability help narrow what remains unknown.

## 10. Kafka’s “exactly once” stops at Kafka’s boundary

Kafka supports transactions that group output-topic records and consumer-group offsets into one Kafka decision. A `read_committed` consumer does not return records from aborted transactions; records that are not part of a transaction can still be read. This is useful when a pipeline reads from Kafka and writes its result back to Kafka.

In this case study, resources include the HTTP caller, the order database, the CDC connector, Kafka, a projection database, and an email service. A Kafka transaction cannot roll back a PostgreSQL commit, retract an HTTP response, or undo an email already sent by the provider. For a non-Kafka destination to participate in a guarantee, it must cooperate through a suitable shared transaction, idempotency, inbox/outbox, or a stateful workflow with compensation.

State a guarantee at its actual scope: “consumer writes output topic X and offset Y in the same Kafka transaction” is clearer than “the system processes an order exactly once.” No configuration flag automatically stretches the transaction across every service.

## 11. Retry depends on the error and the state

Transient failures, such as a connection timeout or an unavailable broker, may be retried with suitable backoff and limits. An event with an invalid schema or a violated invariant may not recover by retrying; a hot retry loop only increases load and hides the problem.

A consumer usually distinguishes retryable failures, failures that should pause a partition or move to an error flow, and business failures that need a person to act. A dead-letter flow should preserve the event ID, origin, error, attempt count, and redrive capability; putting a message in a DLQ does not prove the business operation succeeded. After fixing the cause and replaying, know whether a projection can receive the old event again or needs to be rebuilt.

API retries and message retries are different too. The API uses a request idempotency key to avoid creating another order. A consumer uses an event ID or business key to avoid repeating a side effect. A key at one boundary cannot replace the key for another boundary.

## 12. Evolve the schema without breaking three consumers at once

Suppose `OrderPlaced` v1 has `orderId`, `customerId`, `items`, and `totalVnd`. The order service wants to add `deliveryWindow`. If the field is optional and old consumers ignore unknown fields, a rollout might use an expand-first sequence: deploy consumers that can read the new form, then have the producer start writing the field.

Renaming or changing the meaning of `totalVnd` to another unit is not compatible just because the JSON remains valid. Define the schema/version, check compatibility under the selected serializer/registry, upgrade consumers before the producer needs them, and keep a way to read old records during replay. If a consumer cannot understand v1 and v2 together, versioning the event or separating topics may be clearer.

A schema registry can enforce its configured schema policy; schema-generated models and discovery services can help producers and consumers use the same contract. They cannot guarantee business compatibility, correct deployment order, or that consumers have upgraded. Check the contract at both producer and consumer, including old payloads that remain within retention.

## 13. Replay and projection rebuilds need a clear cutover point

A new consumer group can read history to build a projection from scratch if the topic still retains enough data and the events contain enough information. For a projection already serving requests, it is often safer to build a new generation alongside it:

1. Create `order-view-v2` and a separate consumer group.
2. Read from a chosen historical position while recording processed offsets for every partition.
3. Track lag and validate invariants: record counts, final states, missing or duplicate orders.
4. Catch up with the live stream to a defined cutover point; do not compare projections at different watermarks.
5. Switch the read alias/path to v2 in a destination-appropriate atomic way, then keep v1 long enough to roll back.

If the stream has expired under retention or contains only events insufficient to reconstruct the state, another snapshot/baseline is needed. If projection semantics change, replaying the same events with new code can produce different results; record the pipeline version and how to reproduce it. Rebuilding also increases load on the broker, database, and downstream services. Chapter 17 emphasizes that deployment must account for state re-consumption, SLA, downstream load, and the cost of blue/green deployments that run two consumer groups.

## 14. A domain event is not a table name copied into a message

`OrderPlaced` says something meaningful to the domain: an order was accepted under a defined contract. A row change `orders.status = 'ACCEPTED'` only says the data changed; consumers must still guess its meaning, which fields are public, and what state they can trust.

The order service should publish enough payload for supported consumers without accidentally exposing its entire database model. Event design should choose a clear purpose, names and field types, a stable event ID, an aggregate key, business time, and suitable versioning. Each consumer owns turning that contract into its own read model; it should not query the producer’s internal tables.

This does not require every service to be tiny. Chapter 17 discusses shaping services around business domains and bounded contexts rather than splitting them by technology. Service size depends on ownership, deployment ability, teams, and operations; an event broker does not turn an arbitrary technical boundary into the right domain boundary.

## 15. Test the flow with the broker and contract in view

Unit tests can check state-transition rules or event mapping, but they cannot check whether the actual connector reads the outbox, the schema registry rejects a new schema, or an offset is committed in the wrong order. Chapter 17 emphasizes event-driven integration tests with the broker/schema registry and important interactions. A local test can start the broker, registry, and dependencies in the test process or a sidecar container, then simulate load, timing, interruptions, and failures to observe the flow.

For more production-like checks, create a temporary cluster, run smoke/performance tests, try one instance and then horizontal scaling, and discard the environment afterward. If production data is copied to create realistic traffic, control privacy and access; a temporary environment does not make sensitive data safe.

A useful flow test should verify at least that:

- a new request commits an order and exactly one outbox intent in the same transaction;
- retrying the same key returns the same order, while a different payload under the old key follows the contract;
- the relay publishes the expected key, ID, and schema;
- a consumer applies an event, replays it, and handles a duplicate without multiplying its projection;
- a new producer schema remains compatible with old consumers in the selected rollout;
- a rebuild creates a new projection and switches reads at the right cutover point.

Integration tests do not replace broader fault injection, lag measurement, or production-scale load tests. If production data is copied to create test traffic, control privacy and security; an ephemeral broker does not make sensitive data safe by itself.

## 16. Deployment and recovery are system behavior too

Deploying producers and consumers independently lets teams own their services, but contracts and SLAs still need coordination. Before adding consumer instances, check the partition count and assignment policy. Before running blue/green, account for the SLA, state re-consumption, downstream load, quotas, and monitoring; decide whether the two groups will repeat the same side effect or have separate state/identity. If both send email, “run in parallel for safety” can send two emails.

Blue-green also means monitoring two consumer groups during the transition; if autoscaling uses lag, account for both groups’ signals. This consumes extra resources and makes operations more complex. Chapter 16 describes another option: keep a thin, always-on synchronous serving layer, then replace the event-processing backend and let it re-consume data at its own pace. The serving projection may be stale during a rebuild; if the SLA permits that staleness, this can avoid taking the endpoint offline and reduce the need for complicated swapping tools. The team must state acceptable staleness and the rollback path, then choose based on load and cutover needs.

At minimum, observe: API commit/response uncertainty, number and age of unpublished outbox rows, connector lag, Kafka consumer lag, duplicate/dedup rates, schema failures, DLQ, rebuild duration, projection watermarks, and gaps between authoritative state and projections. Metrics show symptoms; event IDs, correlation IDs, and carefully scoped logs help connect one request to its event and consumers without logging excessive sensitive data.

## 17. One order through the whole flow

For `O-784`, the normal sequence is:

1. The client submits a request with `checkout-9f2`.
2. The order service creates the order, idempotency record, and `OrderPlaced` outbox event in one database transaction.
3. After commit, the API returns `202` with the `order_id` and a status path.
4. The CDC relay reads the outbox and publishes an event with ID `evt-O-784-1` and key `O-784`.
5. Inventory, notifications, and order-view consume independently in their own groups.
6. Each consumer writes its inbox/dedup record and local state, then advances the offset in the chosen order.
7. A status API aggregates downstream results if the product needs to report progress; that is another projection/workflow, not part of the original `202` promise.

If the response is lost at step 3, the client retries with the same key. If the relay repeats the event at step 4, each consumer absorbs the duplicate by event ID. If order-view commits and crashes before step 6’s offset commit, replay does not multiply the projection. If an email provider accepts a request but the consumer has not recorded it, that external effect may still be repeated unless the provider or workflow has suitable idempotency.

The flow can recover across several failure windows because each boundary has its own identity and continuation rule. It does not turn the whole flow into one transaction.

## 18. Conclusion: the data communication layer is a shared capability

The final chapter connects the decisions in this article into an organizational picture. As each domain’s data grows, having every service pull data from other services repeats the work of querying, copying, and distributing it. An event-based communication layer can retain and distribute published events so multiple teams can build their own consumers; a suitable platform may support ordering within a defined scope, near-real-time access, and large data streams. Those properties depend on the platform and configuration; they do not promise one total order for every event across the system. By separating distribution from business processing, services can focus on their bounded contexts, reduce synchronous-call dependencies, and compose new projections or services from existing streams.

That only works when data boundaries have clear owners and contracts. Producers publish events with stable schemas and meanings; consumers build read models for their own needs instead of reading a producer’s internal tables. No extraction method is free: direct API calls can couple availability, while copies or extracted data can be stale, expose internal schemas, or create privacy risks. Prioritize the data that matters and choose a governed contract. “Liberating data” does not mean granting access to every dataset. Depending on the design, a broker can be a durable distribution log or a shared source for selected streams; this does not make every topic the final authority. In this article’s O-784 example, the order database still owns order state, while events and projections have separate roles.

The shared layer also needs investment and operations. A broker, schema registry or schema-discovery service, container management, CI/CD, monitoring, and logging can save teams from rebuilding the same tools; in return, they create platform cost and need accountable owners. Organizations can standardize incrementally, use cloud services, or operate the tools themselves, depending on scale and capability. A lightweight framework may provide useful functionality with less infrastructure; a heavier platform may separate clusters and resource pools but needs matching operational investment. Long-running runtimes, managed platforms, and FaaS also differ in state control, execution time, concurrency, and how reproducible replay can be. Basic producer/consumer or FaaS solutions can work across languages and environments, but often provide only basic patterns; without dedicated event scheduling, deterministic processing is harder, so use custom libraries or keep the use case simple.

So event-driven microservices are not “add a broker and you are done.” Contracts must be tested with the broker and schema; test data needs careful handling; deployments and replay must account for retention, state to rebuild, SLAs, and downstream load. Blue-green can shorten a transition but runs two groups and can repeat side effects; an always-available serving layer may be simpler if temporary staleness is acceptable. The conclusion does not promise one transaction across the whole system. It proposes a way to share data across domains while each domain retains ownership of its state, contract, and recovery approach.

The `O-784` flow above applies these principles; it is not a verbatim example from the book. It shows one concrete choice: a local transaction protects the order and intent to publish; the broker distributes it; each consumer owns a separate projection; and retry, replay, and cutover rules are defined at each boundary.

## 19. Check your understanding

### 1. The API committed the order and outbox, but the caller timed out. Should the caller retry with a new key or the old one?

**Answer:** Retry with the same key and payload. If the first transaction committed, the service finds the old result and returns the same order. A new key represents a new intent and could create a second order.

### 2. A consumer updates its database projection, then the process dies before committing the offset. Can replay corrupt the projection?

**Answer:** Kafka may deliver the event again because the offset is still at its earlier position. If the event ID inbox and projection commit in the same transaction, the consumer sees that the event was already applied and does not update it again. If it only increments a non-idempotent counter with no deduplication, the projection can be counted twice.

### 3. A consumer successfully sends email and dies before committing the offset. Can a Kafka transaction retract the email?

**Answer:** No. The email provider is outside the Kafka transaction. A retry may send the email again. Use provider-supported idempotency, a stateful sending service, or reconciliation/compensation; state the guarantee at the correct boundary.

### 4. Does adding an optional `deliveryWindow` field guarantee all consumers can read the new event?

**Answer:** No. We need to know the serializer/registry and compatibility mode, how consumers handle unknown fields, and the rollout order. Optionality reduces one kind of conflict; it does not prove the whole contract is compatible.

### 5. **Changed condition:** projection v2 is being rebuilt, but the topic has expired some old events under retention. Can it be recovered just by starting the consumer at the beginning of the topic?

**Answer:** No. Expired records are no longer available to replay from the log. A snapshot/baseline or another reproducible history is needed, followed by an exact offset for joining the remaining stream. Without the source data, we cannot claim that running a consumer alone produced a complete projection.

## References

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 17, “Conclusion,” PDF pp.303–309 (printed pp.285–291). PDF p.310 is blank. The chapter synthesizes communication layers, bounded contexts, shared infrastructure, schematized events, data liberation, microservices, testing, and deployment. The order/API/outbox/three-consumer flow here is an applied case study, not a verbatim book example.
- Adam Bellemare, *Building Event-Driven Microservices*, Chapter 4, “Liberating Data Using Outbox Tables,” PDF pp.82–86: committing the business row and outbox together, at-least-once relay, cost and ordering, internal-model isolation, and serialization before or after the outbox write. The capture mechanics are explained in detail in the [outbox and CDC note](/en/notes/messaging/outbox-cdc-and-event-publication/).
- [PostgreSQL 18: Transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html), transaction blocks and all-or-nothing behavior; accessed 2026-11-03.
- [RFC 9110, §15.3.3, 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3), meaning of a response while processing remains incomplete; accessed 2026-11-03.
- [Apache Kafka 4.4: Design](https://kafka.apache.org/44/design/design/), “Message Delivery Semantics” and “Using Transactions”; [Kafka Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), `isolation.level`; scope Kafka semantics to Kafka; 4.4 docs checked 2026-11-02.
- [Debezium 3.7: Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), event ID/key, topic routing, and SMT application; connector behavior depends on configuration, accessed 2026-11-03.
- Further reading: [Outbox and CDC](/en/notes/messaging/outbox-cdc-and-event-publication/), [consumer idempotency and inboxes](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), [Kafka transactions and exactly-once boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/), and [replay and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/).

The values, table names, crash trace, and situations in this article are illustrative assumptions; no API, database, Kafka broker, or email provider was run.
