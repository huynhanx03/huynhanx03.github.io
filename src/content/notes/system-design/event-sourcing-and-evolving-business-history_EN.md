---
title: "Event Sourcing and Evolving Business History"
category: "System Design"
tags: ["system-design", "event-sourcing", "event-store", "domain-events", "schema-evolution", "cqrs"]
description: "Follow Order O-42 from command to event store to learn how to rebuild an aggregate, preserve an old pricing decision, evolve events, use snapshots, and handle sensitive data."
updated: 2026-11-28
translationKey: "system-design/event-sourcing-and-evolving-business-history"
draft: false
---

Order O-42 was created when a dish cost VND 120,000. Six months later, the current price is VND 150,000, and the team needs to replay history to rebuild the order. Which total should the old order have? If the system recalculates it with today’s price list, it may produce a history that never happened.

That is the central question behind **event sourcing**: instead of storing only the latest state, the system stores the accepted business events. It reconstructs the current state by applying those events in order. We will follow O-42 through that process, then see what changes when the system needs to replay history, evolve an event schema, speed up recovery with snapshots, remove sensitive data, or coordinate a saga.

## 1. Store the final result or the things that happened?

With conventional persistence, an order row might move from `PENDING` to `APPROVED` and then to `SHIPPED`. After each update, the database keeps the latest state; the previous state is usually gone from the main table. If the application needs a history, the team must add an audit table or record events in a separate branch of logic.

Conventional persistence still fits many applications. But it often maps an aggregate with an object structure to relational tables, keeps only current state, and leaves audit or event publication as additional logic. If the audit or publication path is not kept in sync with business logic, it can omit or misstate a change. Event sourcing makes accepted changes the aggregate’s primary data; it reduces the chance of forgetting to record a domain event, but event serialization and query design still matter.

Chapter 6 groups four difficulties of conventional persistence into one picture:

| Difficulty | Why it appears | What event sourcing changes |
| --- | --- | --- |
| Object–relational impedance mismatch | An aggregate may be an object graph, while a relational database represents data as tables, columns, and keys. An ORM helps map them but does not erase the difference between the models. | History is stored as structured events; serialization and query design still matter. |
| No aggregate history | An update usually replaces the old state with the new one. | State changes are retained in order instead of keeping only the final result. |
| Audit is hard to keep in sync | Logic for recording who did what is often added on a separate path and can drift from business logic. | Events form a change history; audit requirements still need the actor, time, and other required details. |
| Event publication is bolted on | Business logic can update the database but forget to create or send the corresponding event. | An event becomes required in the aggregate’s state history. This protects recording the fact alongside an aggregate change when the event store is designed correctly; it does not guarantee that a broker delivered the message exactly once. |

These points explain why a team might consider event sourcing; they do not prove that it is better for every application. If the system needs only the latest state and has no business-history requirement, conventional tables are often simpler.

Event sourcing stores each aggregate as a sequence of events. Each event describes a change that happened, such as `OrderCreated`, `OrderApproved`, or `OrderShipped`. When the aggregate is created or updated, the system appends a new event to its sequence. When it needs the aggregate, it loads that aggregate’s events in order and applies them to rebuild its state.

Figure 6.2 illustrates one relational representation with an `EVENTS` table: each row has an event ID, event type, aggregate type, aggregate ID, and serialized event data such as JSON. This is an example schema, not a requirement. What matters is being able to find one aggregate’s stream and restore the events’ order within that stream.

| Data | What question does it answer? | O-42 example |
| --- | --- | --- |
| Current state | What state is the order in now? | `status = SHIPPED`, `total = 120000` |
| Business event | Which changes were accepted? | `OrderCreated`, `OrderApproved`, `OrderShipped` |
| Audit record | Who did what, for which audit requirement? | User A clicked “approve” at 10:15 |
| Broker message | Which message was sent to subscribers, and for how long is it retained? | `OrderShipped` on a topic |

These data types can contain similar information, but they do not have the same contract. A business event is a fact in an aggregate’s history; an audit record may describe a user action; a broker message is intended for delivery. They are interchangeable only when the system is designed to meet the same requirements for identity, ordering, retention, and replay.

Events are often named in the past tense because they record something that happened: the order **was created**, **was approved**, or **was canceled**. If the order is canceled, the old event does not disappear; `OrderCancelled` is appended later. The system keeps both facts and derives current state by applying them in order.

An event log resembles a fact table because both record things that happened, but they do not have the same structure. Rows in a fact table usually share one set of columns, and a table does not promise a read order unless the query requests `ORDER BY`. An event log can contain many event types with different properties; stream order is part of its history. If an order is created and then canceled, processing `OrderCancelled` before `OrderCreated` would misrepresent what happened.

When a projection’s result depends on stream order, its consumer must apply events in that order or detect and recover gaps. A commutative update or a version-checked replacement of full state may tolerate out-of-order delivery, but only when the rule guarantees it. Applying `OrderCancelled` before `OrderCreated`, for example, could build a state that never existed. In a distributed system, consistent interpretation of one history across views is not automatic just because events are delivered. A view can preserve order and still lag behind another view: that is a difference in freshness, not order.

## 2. A command decides; an event records an accepted decision

A command is a request to attempt a business change. For example, `PlaceOrder` asks the system to create an order. The command can be rejected if the cart is empty, an item is no longer sold, or the total is below a minimum. An event is different: it is created only after the request is valid and the change to record has been determined.

In an event-sourced aggregate, business logic is commonly split into two operations:

1. `process(command)` checks the current state and business rules, then returns one or more events. It does not directly change the in-memory state.
2. `apply(event)` applies an accepted event to move the aggregate to its next state.

For example, O-42 is `PENDING`. The `ApproveOrder` command is valid, so `process` emits `OrderApproved`. Applying that event changes the state to `APPROVED`. If the order has already been canceled, the command can be rejected and no `OrderApproved` event is stored.

Listings 6.1–6.2 make this separation concrete with an `Order` aggregate. It holds state, a consumer ID, a restaurant ID, line items, delivery and payment information, and the order minimum (`orderMinimum`). The order ID is used as the event-store stream key; it does not have to be a field inside the aggregate.

| Command | Guard and emitted event | What `apply(event)` changes |
| --- | --- | --- |
| `CreateOrderCommand` | Creates the order and returns an `OrderCreatedEvent` with the facts needed to rebuild it | Initializes the order details and sets the state to `APPROVAL_PENDING` |
| `ReviseOrder` | Accepted only while the order is `APPROVED`; calculates the new total and rejects it if it is below `orderMinimum`; otherwise emits `OrderRevisionProposed` with the current and proposed totals | Moves the state to `REVISION_PENDING` while coordination completes |
| `ConfirmReviseOrder` | Accepted only while the order is `REVISION_PENDING`; emits `OrderRevised` | Updates the changed line-item quantities and returns the state to `APPROVED` |

A proposal event does not mean the revision is complete: it records a pending request. Only `OrderRevised` carries the completed result for `apply` to update the line items. Replay can therefore distinguish an accepted change from a proposal that still depends on an external workflow.

The book describes two aggregate paths. For creation, instantiate the aggregate, call `process` to produce events, apply those events to the in-memory aggregate, and save them to the stream. For an update, load the stream, instantiate the aggregate, replay its existing events in order, process the new command, apply the new events in memory, and append them. A framework may apply events before appending; if the version check or transaction fails, discard that temporary instance. Treat the change as committed only after the event store confirms the append.

~~~mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Order aggregate
    participant S as Event store

    C->>A: ApproveOrder
    A->>A: Check state and rules
    A-->>S: OrderApproved
    S-->>A: Append succeeds at version N
    A->>A: apply(OrderApproved)
    A-->>C: Order approved
~~~

The diagram shows the logical flow; it does not require every framework to call `apply` only after the database commit. A framework may apply an event to a temporary aggregate before saving it. If the append is rejected because the version changed, or the transaction fails, that temporary state must not be returned as committed state. The key requirement is that the event is successfully stored at a valid version before the system treats the change as durable.

An event must contain enough information to describe its state transition. `OrderShipped` may only need to record the status change if the aggregate needs no additional data. But an event that creates the order may need to retain the facts required to restore its line items, the price that was committed, and delivery details as they were fixed at that time.

An event that has been stored is a fact, so applying it during replay needs stable behavior: when a valid event is read again, it should not unexpectedly fail because a new rule has just been deployed. The rules for accepting a command belong in command processing; the event records the result that was accepted. If an old event lacks information needed for safe application, that is a schema or migration problem to address deliberately.

Chapter 6 makes clear why `process` and `apply` should not be collapsed into one operation. `process(command)` checks the request and returns the events without mutating state; it can report an error when the command is invalid. `apply(event)` takes one specific event and updates state from the accepted fact. It does not rerun business decision-making and reject a valid fact in the history. If an append fails because of a version conflict or transaction failure, discard the temporary state; do not return it to the caller as saved state.

In this model, an event is not merely a notification for subscribers. A conventional aggregate might emit only events that a consumer cares about; event sourcing requires an event for every state change, including aggregate creation. The aggregate determines which event describes its own change, and the event must carry the facts needed for `apply` to build the next state. A consumer may need only a subset or a different representation, so communication with subscribers still needs its own contract.

Two requests can read O-42 at version 8 and both try to append. The event store must detect the conflict instead of letting one request overwrite the other’s history. A common approach is to append with an expected version: accept the event only if the current version is still 8; the losing request must load the new state and process its command again under the business rules. The version may be derived from the number of events in the stream or stored as an explicit counter. Either way, it belongs to O-42’s stream; it is not a clock shared by every aggregate.

## 3. Replay rebuilds state; replay does not mean repeating every side effect

Suppose O-42 has this event stream:

| Order | Stored event | Effect when applied |
| --- | --- | --- |
| 1 | `OrderCreated` | Creates the order with its committed line items and prices |
| 2 | `PaymentAuthorized` | Records that payment was authorized |
| 3 | `OrderShipped` | Moves the order to `SHIPPED` |

When loading the aggregate, the system starts from an initial state and applies 1, 2, and 3 in sequence. This is a fold: each step combines the state so far with the next event to produce a new state. Order matters; applying `OrderShipped` before `OrderCreated` may make no sense.

Replay has at least two common purposes. One is to rebuild an aggregate before processing its next command. Another is to rebuild a projection or read model after a view is corrupted, a schema changes, or a new query is needed. They use the same history but are separate processing paths; the mechanics for maintaining views are covered in [CQRS, projections, and query freshness](/en/notes/system-design/cqrs-projections-and-query-consistency/).

Replaying a projection should not resend a confirmation email, charge a card, call a shipping provider, or trigger an external side effect as if the business event just occurred. Those effects must be kept separate from rebuilding the view, or protected by the right identity and idempotency rules. Otherwise, a rebuild may send the customer another email or charge them twice.

Replay produces the same result only when the inputs that determine the result remain stable. If processing uses an exchange rate, price list, tax configuration, or external data that changes over time, calling the current source again does not guarantee the same state. The event must record the value that was used, or record a version/reference that can retrieve the same historical value. That is why an `OrderPriced` event may need the amount, currency, discount, and pricing-policy version that were applied.

## 4. Should today’s pricing rule rebuild an old order?

Return to O-42. The create-order command was accepted when pricing policy version 3 produced a total of VND 120,000. Policy version 4 later changes the price to VND 150,000. When rebuilding O-42, the system should restore the version 3 decision; it should not silently run `PlaceOrder` again under version 4.

| Operation | Which rule should it use? | Why |
| --- | --- | --- |
| Rebuild O-42’s stored state | The committed price facts in the event; use an older rule version only if it is needed and can still be reproduced | This reconstructs an accepted fact |
| Create a new order today | The current pricing policy | This is a new decision |
| Intentionally change O-42’s price under a new policy | A clear business command followed by a new event such as `OrderRepriced` | This is a new change, not a replay |
| Calculate a test report | The new rule may run on a copy, but label the result as a simulation | The result is not accepted business state |

An event does not need to copy the entire catalog into every order. It needs enough facts and identity/version information to reconstruct what the aggregate treats as a fact: for example, the accepted unit price, currency, discount, or a pricing decision that can be retrieved immutably. Choose the smallest boundary that still lets the decision be rebuilt. If the business permits repricing after order creation, that change should be a new command and a new event.

The transfer question therefore has a concrete answer: replaying O-42 uses the price decision that was recorded, or the historical inputs that identify it; it does not automatically use the current rule. Use a new rule only for a new decision, or when intentionally running a simulation and clearly marking it as something other than the accepted historical state.

## 5. The event store keeps history; the broker delivers events to subscribers

An **event store** needs to append to and read an aggregate’s ordered event stream. Delivering those events to subscribers is a separate integration capability: a product may include subscriptions, or the system may pair the store with a relay and broker. The book describes Eventuate Local as one combination of a database, broker, and relay.

When a system combines these roles, its architecture can look like a **database paired with a message broker**: the database keeps the source stream while the broker distributes events to services. One option is to build it from relational event tables and let subscribers poll; this is simple but can be slow and must handle event ordering. The book also names specialized stores/frameworks such as EventStore, Lagom, Axon, and Eventuate. These are examples from the book’s publication context, not a current product recommendation list.

“Keeping history” and “delivering messages” are different roles even when one product performs both. A broker topic is a business-history store only if its retention, ordering, identity, replay, and retrieval behavior are designed to meet those requirements. The fact that a broker keeps a message for some period does not automatically make it an event store for an aggregate’s lifecycle.

When an event store uses a relational database, a relay can read new events and publish them to a broker. Finding new events has a trap: increasing IDs do not necessarily reflect commit order. Transaction A may create event ID 1010 but commit after transaction B with ID 1020. A publisher that remembers “I reached 1020” may then skip 1010. The implementation must track publication safely, for example by managing a published state for each event or tailing the transaction log/CDC with an appropriate checkpoint.

One polling approach in the book adds a `PUBLISHED` column. The relay queries unmarked events in `event_id` order, publishes each one, and then marks it as published. This avoids losing an event merely because a lower ID committed late. However, if the relay publishes successfully and stops before writing `PUBLISHED = 1`, it may send that event again on its next run. The marker therefore does not make delivery exactly once; consumers still need idempotency. Another option is to read the transaction log: the Eventuate Local relay tails the MySQL binlog and saves a checkpoint so it can resume after restarting.

For the boundary between two writes to a database and a broker, see [Dual writes and message publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). An event store may be the home of the original event history, while an outbox is a durable way to publish notifications from a system that stores current state conventionally. They should not be treated as the same model just because both involve events.

A consumer can still receive the same message more than once. With a relational store, one approach is to record the processed message ID in the same transaction that updates the aggregate. With a store that has limited transactions, the ID can be attached to generated events. But a command may leave state unchanged, so there is no ordinary event in which to store the receipt. The book describes creating a pseudo-event whose only purpose is to record the message ID; when the relay publishes it, business consumers ignore it because it does not represent a domain change. Having an event store does not automatically give subscribers exactly-once processing.

The book describes another deduplication option in its framework: assign every published event a monotonically increasing ID, let a handler remember the highest ID it has processed, and ignore an event whose ID it has already seen. This is safe only when delivery order and checkpoint scope match the ID contract. With parallel or out-of-order processing, one global high-water mark can cause a late event to be skipped; use per-message receipts or a checkpoint aligned with each partition instead.

### Eventuate Local shows one way to combine the components

The book uses Eventuate Local as an example, not a required blueprint. Figure 6.9 combines three parts: a database for events and snapshots, a broker for subscriber delivery, and a relay that moves stored events to the broker. Its example database has three tables:

| Table | Data and role |
| --- | --- |
| `events` | `event_id`, `event_type`, `event_data`, `entity_type`, `entity_id`, and `triggering_event`; the last column stores the message/event ID whose processing produced this event, supporting duplicate detection |
| `entities` | Composite key `entity_type` + `entity_id`, plus the current `entity_version` for optimistic locking |
| `snapshots` | Entity type and ID, `entity_version`, `snapshot_type`, serialized JSON, and the events that triggered the snapshot |

When reading an aggregate, `find()` loads the latest snapshot if one exists and then events whose versions are later than the snapshot; without a snapshot it loads the whole stream. It also reads the current version from `entities`. `create()` inserts the entity and its initial events. `update()` appends new events and uses compare-and-swap to change `entity_version` only if it still equals the version that was read; these operations run in one transaction so the event history and entity version cannot diverge.

An event relay moves persisted events from the database to the broker. In the MySQL example, the relay connects through the replication protocol like a replica, reads the binlog, and publishes only inserts into `events`; it ignores other database changes. Events go to a topic for their aggregate type, with the aggregate ID as the partition key to preserve order within one aggregate and let consumers scale by partition. The relay stores the binlog filename and offset in a separate checkpoint topic; after a restart it reads the latest checkpoint and resumes from there. These details belong to Eventuate Local’s implementation, not every event store.

Eventuate’s Java client provides an `AggregateRepository` with `save`, `find`, and `update`. Its two write operations package the command/event lifecycle:

| Operation | Framework steps |
| --- | --- |
| `save(command)` for a new aggregate | Instantiate an empty aggregate with its default constructor → call `process(command)` → apply the generated events in memory → append them to the event store; the result includes an ID and version |
| `update(id, command)` for an existing aggregate | Load the aggregate by ID → call `process(command)` → apply the new events → append them to the stream |

Figure 6.10 also shows aggregates extending `ReflectiveMutableCommandProcessingAggregate`, commands implementing `Command`, events implementing `Event`, and `EventSubscriber` marking a handler that subscribes to events. The base class uses reflection to dispatch commands to `process()` and events to `apply()`. Listing 6.3 illustrates `Order.process(CreateOrderCommand)` producing `OrderCreated` and `Order.apply(OrderCreatedEvent)` updating the aggregate. Reflection and generic base classes are details of the Java client: they reduce boilerplate but are not required architecture.

An event handler can register a durable subscription with a stable ID. If the service is stopped, the framework’s subscription mechanism can deliver stored events when the handler starts again. This is Eventuate client behavior, not an automatic guarantee of every broker.

## 6. A snapshot shortens the path to rebuilt state

A short-lived aggregate with a few dozen events may be rebuilt by loading its whole stream. An account that has existed for years may have millions of changes; folding from the first event on every load becomes increasingly expensive.

A snapshot records state rebuilt through a specific version. If O-42 has a snapshot at version 800, the system loads it and applies events from version 801 onward:

~~~text
Snapshot(O-42, version=800)
       + event 801
       + event 802
       + event 803
       = current state
~~~

A snapshot is derived data that makes startup faster; it does not replace the original event sequence. It should record the aggregate identity, version/checkpoint, and schema representation. If a snapshot is corrupt or unreadable, the system needs a recovery path from the event source. An old snapshot must be upgraded or discarded when the state shape changes. If a snapshot cannot be rebuilt or checked, it has become a second hard-to-control source of data.

An aggregate with a simple structure can be serialized directly, for example as JSON. For a complex object graph, the book suggests a separate snapshot representation in the **Memento** style: store only what is needed to restore the aggregate instead of mirroring every internal code field. Either way, the snapshot must match the stream version so the system does not skip or reapply events.

Snapshot frequency trades off reconstruction time, storage, and snapshot creation cost. Taking a snapshot after every event may waste storage; taking one only after millions of events may not reduce load time enough. Measure stream length and the aggregate’s latency target instead of choosing one interval for every aggregate.

## 7. Event schemas change as the domain becomes better understood

Long-lived events make their schemas long-lived too. Change can happen at three levels: adding or removing aggregate types; adding, removing, or renaming an aggregate’s event types; and adding, deleting, renaming, or changing the type of an event field.

Some changes are easier to keep compatible, such as adding an optional field that old readers can ignore. Renaming an event or field, removing a field that a reader still needs, or changing a data type usually requires consumer migration. Actual compatibility depends on the serializer, default values, and how each consumer handles unknown or missing fields; “adding a field is safe” is not universal across codecs.

| Schema level | Changes that are often easier to keep compatible | Changes that often break compatibility |
| --- | --- | --- |
| Aggregate type | Add a new aggregate type | Remove or rename a type already stored |
| Event type | Add a new event type | Remove or rename an old event type |
| Event field | Add a field if old consumers ignore unknown fields | Remove, rename, or change the type of a field consumers need |

Use this as a starting point for review, not as a conclusion independent of the serializer. Before release, check real events and every consumer that reads them.

One way to manage change is **upcasting**: when an older event version is loaded, a transformation converts it to the current representation before the aggregate logic applies it. For example, an old event stores only `unitPrice`, while the new event shape needs `currency` and `pricingPolicyVersion`. An upcaster may supply a default only when the value has a sound basis, or retrieve immutable historical metadata. If the currency cannot be inferred correctly, the upcaster should not guess.

Upcasting keeps the original event intact and separates history upgrades from the logic that applies current events. It also adds code to the read path and should be checked against real old events. Snapshots have their own schema, so they also need a compatibility plan: upgrade them, regenerate them, or discard them and rebuild from events. A change in business interpretation should not be hidden inside an upcaster whose only stated purpose is to make JSON parse.

## 8. Immutable history makes personal data harder to erase

Keeping history is one benefit of event sourcing, but it conflicts with requests to remove or limit retention of sensitive information. A `deleted=true` flag hides an aggregate from a screen; it does not remove an email address already stored in `CustomerRegistered`, nor remove that value from a projection, backup, broker, or operations log.

Several strategies are commonly considered:

| Design | Mechanism | Cost or limitation |
| --- | --- | --- |
| Keep personal data out of events | Events use an internal identity and minimal business facts; contact data stays in a separate store | Replay may need another read; the separate store still needs a deletion process |
| Encrypt sensitive data with a subject-specific key | Encrypt personal fields before appending events with a key unique to the person; on deletion, remove the key record so the ciphertext can no longer be decrypted (crypto-shredding) | The key store must truly be separate; keys, ciphertext, backups, caches, and copies all need management; deleting the key can make some replays impossible |
| Pseudonymize identity | Use a UUID/token as the aggregate ID in events and keep the token-to-person mapping in a separate store; delete the mapping when erasing the person | The token can still be linked back while the mapping remains; an email used as an aggregate key can expose personal data elsewhere |
| Append a compensating event | Write a new fact that corrects or neutralizes an effect in current state | The old event remains; this does not mean personal data has been removed from every copy |

No single technique automatically handles the whole data lifecycle. During design, map every place where personal data might appear: payload, event ID, aggregate key, snapshot, read model, broker retention, backup, tracing, and analytics. Balance auditability, replay, and the product’s retention/deletion requirements. If replay needs data that has already been erased, that trade-off should be known in advance rather than discovered later.

## 9. Difficult queries are why read models often accompany event sourcing

An event store is usually organized to answer “load O-42’s stream.” It may not efficiently answer “find every customer who has exhausted a credit limit” or “show this customer’s 20 newest orders.” For example, the current credit limit may require starting with the initial limit and folding later adjustment events; a direct query on a `credit_limit` column cannot work if no current-state column exists. A NoSQL event store may support only primary-key lookups, making cross-stream filtering harder still. Answering those questions may require folding many streams or building a separate table/query model.

CQRS keeps a write model that handles rules and one or more read models derived from events. These views can be rebuilt from the log if the events are retained and processing is reproducible. CQRS separates read and write responsibilities; it does not require event sourcing. A system can keep current state in a database and use an outbox to update views, while an event-sourced system can start with a few queries over streams before it needs more projections.

Validation belongs to command handling before an event is stored. Once a valid command has produced an event, a projection consumes that fact; it is not another place to accept or reject the business decision. If a projection cannot understand an event, it should surface the error so it can be fixed or replayed; silently dropping the event makes the view disagree with its source history.

Each read model can use a representation suited to its queries: relational tables, documents, a search index, or an in-memory structure. Views can live in the same database as the events or in another store; an in-memory-only view can also work if it is acceptable to rebuild it after a process restarts. Separate stores or multiple projections add update steps, storage, and monitoring, so begin with the queries the application actually needs to answer.

When rebuilding a projection, run only the data transformation. If a handler has external side effects, separate them or control idempotency so that each rebuild does not trigger unintended real-world actions. See [CQRS and projections](/en/notes/system-design/cqrs-projections-and-query-consistency/) for lag, duplicates, ordering, and read-your-writes.

## 10. Event sourcing changes concurrency and saga integration

Two requests that update the same aggregate need to append at a version so that one cannot overwrite the other. Subscribers, meanwhile, may receive a message at least once in many systems; handlers need stable identity, deduplication, and an appropriate transaction. If an event is published from an event store to a broker, a consumer can be called again after it finishes its work but before it acknowledges the message. State the scope of a guarantee precisely: one stream append, one local transaction, or one consumer—not “exactly once” for the whole system.

Event sourcing can also work with sagas. Choreography is natural: one aggregate emits an event, and a handler in another service receives it and updates its aggregate. But event sourcing uses events to record state transitions; choreography may also want to publish a rejection when an aggregate has no state change. Those purposes do not always align. For a more complex saga, orchestration can make the command/reply flow clearer.

Orchestration adds a transaction problem. When a saga starts, a service often needs to create or update the business aggregate and create the saga orchestrator. The orchestrator then needs to consume replies, update its saga state, and send the next command; each participant must consume commands, update its aggregate with one business effect, and send a durable reply. An event store whose transaction covers only one aggregate does not make all these actions one ACID transaction.

There is an even harder case: a participant may be unable to create an aggregate at all, so there is no aggregate from which to emit a rejection event. This is one reason the two event purposes—recording state changes and communicating workflow outcomes—must be modeled deliberately.

Transaction boundaries become a concern. With a relational event store that can participate in the same transaction, a service may save an event and create saga state in one commit. With a store that cannot share a transaction, an event handler can create the saga after receiving an event, but it must deduplicate so one event does not create two saga instances. Likewise, a saga participant needs to handle duplicate commands and send replies durably. The book illustrates pseudo-events such as `SagaReplyRequested` and `SagaCommandEvent` to record reply/command intent before a handler sends the message; the names and framework are implementation-specific, while the principle is to avoid splitting recorded state and required publication into unrecoverable paths.

The difference between relational and NoSQL event stores is the transaction boundary. With a relational store that can share an ACID transaction, `OrderService` can persist the Order-created event and create `CreateOrderSaga` in one commit. A NoSQL store that updates only one aggregate at a time may instead save the Order first; the later `OrderCreated` event triggers a handler that creates the saga. Because that event may be redelivered, the handler must guarantee that it creates only one saga. It can derive the saga ID from the Order ID when each Order has one such saga, or from the event ID when each event starts a distinct saga.

An orchestrator can itself be an event-sourced aggregate: its creation and updates are recorded as events such as `SagaOrchestratorCreated` and `SagaOrchestratorUpdated`. When it needs to send a command, the orchestrator records a `SagaCommandEvent` containing both the command and its destination channel in the event store alongside the saga-state change. A handler reads that event and sends the message. If the handler is invoked again, it may send the command more than once; in the book’s example, the unique ID of the `SagaCommandEvent` is also used as the command message ID, so every retry carries the same identity and the participant can discard a duplicate. This ensures that the intent to send was persisted and that delivery is attempted at least once; it does not make delivery exactly once. The orchestrator must also deduplicate replies: it records the reply message ID in an event created while processing the reply, then uses that history to recognize redelivery.

An event-sourced participant can detect a repeated command by checking the message ID stored with prior events before processing the command again. Listing 6.6 passes the message ID into `AggregateRepository.update`, so the ID is stored with the events generated by that command and a redelivery can be discarded. The example also maps `AccountDisabledException` to an `AccountDisabledReply` instead of letting a business failure disappear from the reply contract. A reply must be durable too. If the command leaves aggregate state unchanged, there may be no domain event; the handler can still persist a `SagaReplyRequested` pseudo-event so another event handler can construct the reply and send it on the orchestrator’s reply channel. In the book’s example, `AccountingService` handles `AuthorizeAccount`, stores `AccountAuthorized` with the reply intent, and then a handler replies to `CreateOrderSaga`. The pseudo-event records communication intent, not a business change. This supports recovery and idempotency within these boundaries; it does not provide exactly-once execution for the whole saga.

For deeper coverage of compensation, idempotency, concurrency, and saga recovery, see [Sagas: compensation and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) and [Saga concurrency and recovery](/en/notes/system-design/saga-concurrency-and-recovery/).

## 11. When is event history worth the cost?

Event sourcing is useful when business history itself has value: the system must explain why the current state exists, query a past state, audit changes, or create new projections from history. It also ties domain-event creation to every aggregate change instead of leaving event publication as a separate branch that can be forgotten. The book groups the main benefits and costs this way:

| Benefit | Why it helps | Related cost |
| --- | --- | --- |
| Connects domain events to aggregate changes | The event store can relay events durably after each state change; this supports service integration and recording the actor for auditing | The application becomes message-based; delivery can still repeat, so handlers need idempotency |
| Preserves aggregate history | State at a past point can be rebuilt by folding events up to that point | Events and snapshots must evolve over time, and code must keep reading old history |
| Events are often easier to serialize than object graphs | Can reduce some object-relational mapping friction | The event store still needs snapshots and representations suited to queries |
| Provides a “time machine” for recorded data | Can answer new questions about past behavior, such as who added and later removed an item, if those actions were stored | Unrecorded behavior cannot be recovered; detailed history increases privacy and retention obligations |

The book names five costs to weigh: a different programming model and learning curve; the complexity of a message-based application; event-schema evolution; data deletion; and difficult event-store queries. This list is not a reason to avoid event sourcing automatically; it helps compare the need for history with the complexity the team must operate.

Temporal queries rebuild state by starting from its initial form and folding events through the requested point in time. If an action was never recorded, the system cannot infer it. Easier-to-serialize events do not create a query view or snapshot automatically; those still need their own representations.

If a product only needs its latest state and has no real history requirement, a current-state table with an audit/outbox mechanism may be simpler and cheaper than event sourcing. Choose event sourcing when history solves a concrete need valuable enough to justify operating the store, projections, schemas, and replay.

An append-oriented event log may absorb bursts of writes and let projections process them at their own pace; sequential access can help write throughput. This depends on the actual storage and workload, not a guarantee that every event store is faster than every database. Consumers still need to catch up, and prolonged lag can leave a read model stale.

| Design question | If the answer is yes |
| --- | --- |
| Must the system reconstruct why an aggregate reached its current state? | Event history may address a real requirement |
| Must the system inspect state at a past point in time? | Event history may support temporal queries |
| Do many queries need different data shapes? | Read models may help, but include CQRS costs |
| Can the system identify and retain enough facts for replay? | Reproducibility is more achievable |
| Is there a plan for schema evolution, personal data, and retention? | Operational risks are lower |
| Can the team operate the store, projections, and replay? | The model better fits current capabilities |

Event sourcing does not mean “turn every log into an event,” and it is not the default for every service. Start from the history requirement, define the aggregate and event order, then design query, evolution, deletion, and recovery before choosing a storage product.

## 12. Check your understanding

**1. Why is `PlaceOrder` a command while `OrderCreated` is an event?**  
A command requests an operation and can be rejected. An event records an accepted change, so it appears only after the business rules accept the command.

**2. O-42 was created for VND 120,000; today the price is VND 150,000. Should replay recalculate the old order?**  
No. Replay reconstructs recorded state. The event must retain the accepted pricing decision or enough historical inputs to reproduce it. To change the price, issue a new command and append a new event.

**3. Snapshot version 800 is corrupt. Can it be the only source for recovery?**  
No. A snapshot is derived data. If the event history is available, discard the bad snapshot and rebuild, or start from an earlier snapshot and replay the remaining events.

**4. An old event has no currency field. Can an upcaster always fill in USD?**  
No. Only do that if there is evidence that those events used USD. Otherwise, use trustworthy historical metadata or mark that the event cannot be upgraded automatically.

**5. A consumer replays the log to rebuild a view. Why should it not send a confirmation email in the same handler?**  
Because a rebuild may run more than once, while each email is an external side effect. Separate view rebuilding from that side effect or use a dedicated identity/idempotency mechanism for sending.

**6. Does `deleted=true` ensure that the customer’s email has been removed from event history?**  
No. The flag changes state only. The email may remain in payloads, snapshots, projections, backups, brokers, or logs. A deletion design must cover each copy and identifier.

**7. Why not use an increasing ID and only read events whose ID is greater than the last published ID?**  
Because the transaction that created a lower ID can commit after the transaction that created a higher ID. If the publisher advances past the higher ID, it can skip the later-committing event. Publication progress needs a mechanism that is safe with commit order.

**8. Must every event-sourced service use CQRS?**  
No. Event sourcing describes how history is written and state is recovered; CQRS describes separation of query and command models/flows. They are often combined, but are separate design choices.

**9. A saga is created from `OrderCreated`, but the event is delivered twice. What must be prevented?**  
The duplicate must not create a second saga. Use a stable saga identity derived from the aggregate or event, and make saga creation idempotent.

**10. How should you answer this note’s transfer question?**  
Replaying O-42 uses the price and rule version decided when the order was accepted; it does not automatically use the current rule. If the business needs repricing, issue a command and append an event for the new decision. If the goal is only to study the effect of a new rule, run a simulation outside accepted business state.

## Further reading

- [CQRS, projections, and query freshness](/en/notes/system-design/cqrs-projections-and-query-consistency/) for derived views from events.
- [Dual writes and message publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) to compare an event store with an outbox.
- [Sagas: compensation and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) for sagas across services.
- [Saga concurrency and recovery](/en/notes/system-design/saga-concurrency-and-recovery/) for retries, duplicate messages, and recovery.

## References

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chapter 3, “Data Models and Query Languages,” section “Event Sourcing and CQRS” and the Summary, physical PDF pp.125–132. This note uses its discussion of event sourcing, event logs, projection ordering, reproducibility, external data, side effects, and privacy; the chapter’s other data-model material is routed to Database/Go.
- [Microsoft Learn: Event Sourcing pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/event-sourcing), checked for the event-store/broker boundary, per-entity stream ordering, projections, snapshots, and optimistic concurrency; accessed 2026-11-28.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 6, “Developing business logic with event sourcing,” physical PDF pp.213–249 (printed pp.183–219). R0213 checks Figures 6.1–6.5: conventional-persistence limitations, per-aggregate event streams, the rule that every state change has an event, and the split between command processing and event application. R0221 checks Listings 6.1–6.2, Figures 6.6–6.8, and Table 6.1: the Order aggregate lifecycle, optimistic locking, polling/transaction-log tailing, snapshots, and schema compatibility. R0229 checks Figures 6.9–6.10 and Listing 6.3: event-store options, data erasure, queries, Eventuate Local’s schema, relay/checkpoints, and the Java client. R0237 checks Listings 6.4–6.5, the opening of Listing 6.6, and Figures 6.11–6.12: repository operations, durable subscriptions, saga creation, and replies from an event-sourced participant. R0245 checks the rest of Listing 6.6, Figure 6.13, and the summary: command/reply idempotency, orchestrator state, at-least-once command dispatch, message deduplication, and the chapter synthesis. Physical p250 opens the query chapter and belongs to the next work order. Eventuate/Java details remain examples, not a required blueprint.
