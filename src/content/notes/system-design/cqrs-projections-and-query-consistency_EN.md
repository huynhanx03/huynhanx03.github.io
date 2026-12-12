---
title: "CQRS, Projections, and Query Freshness"
category: "System Design"
tags: ["system-design", "microservices", "cqrs", "projection", "eventual-consistency"]
description: "Follow order O-42 from its owning service to the order-history screen to understand read models, projection lag, read-after-write choices, and rebuilds."
updated: 2026-11-28
translationKey: "system-design/cqrs-projections-and-query-consistency"
draft: false
---

A customer has just created order O-42. The API replies that it accepted the order, but the order is still missing when the history screen reloads. Was the data lost? Not necessarily. The command may already be stored by the service that owns the order while the query-specific copy is still waiting for its event to arrive and be processed.

We will follow two representations of the same data: one used to enforce rules when writing and another used to answer queries. That lets us decide when a separate read model is useful, what the system should report while it is catching up, and how to recover a projection that has fallen behind or been deleted.

This note assumes you know [how services own data and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/) and [API composition](/en/notes/system-design/api-gateway-bff-and-composition/). If a few services can still be queried directly and their responses can be combined quickly enough, API composition is usually simpler. CQRS is useful when a query is recurring, expensive, or shaped very differently from the write path. The [dual-write and outbox note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains how to publish changes durably.

## A service may need different models for writing and reading

The Order Service must answer questions such as: may this buyer place the order, is the price still valid, and what state is the order in? Its write model holds the data and rules needed to process those commands. It is organized around business behavior and invariants.

An order-history screen needs a different shape: list many of one customer’s orders, sort them by creation time, and show the restaurant, total, and delivery status. If those fields live in several services, each page load may have to call several places and combine the results. When that composition becomes expensive or needs filtering, sorting, and pagination across services, it can be cheaper to maintain a read model ahead of time.

CQRS stands for *Command Query Responsibility Segregation*: it separates responsibility for handling commands that change data from responsibility for answering queries. This can mean two paths in one application and one database. When the workloads truly differ, the command side and query side may use separate schemas or databases.

CQRS does not require event sourcing. The Order Service may still store the current order in a relational table and publish OrderCreated, OrderPaid, or OrderCancelled after each change. Events can update the query-side view without being the only record from which the entire Order can be reconstructed. CQRS also does not require two different database products.

CQRS can avoid large in-memory joins across services, serve different query shapes with dedicated views, and provide a read side for an event-sourced system. It also separates the model that protects write invariants from the model optimized for read questions. In return, the team must operate query services, event handlers, and copied data; handle replication lag; and provide a repair or rebuild path when a projection is wrong. These are possible benefits and costs, not properties that appear just because a system is called CQRS.

The examples in *Microservices Patterns* show why a query can be difficult even when we know which services own its data. `findOrderHistory(consumerId, pagination, filter)` finds many orders, filters by order age, status, or keywords in restaurant names and menu items, then returns sorted history entries. But the filter and sort fields are not available everywhere: Order and Kitchen store menu data, while Delivery and Accounting do not have it for keyword filtering; some services also do not store `orderCreationDate` for sorting. An API composer could fetch large datasets and join them in memory, as Figure 7.7 shows, or find matching IDs first and then ask each provider for the orders. The second option is practical only when providers offer a bulk API; one request per order can create excessive network traffic.

The `findAvailableRestaurants(address, time)` query instead needs a geospatial search within a delivery area. If the Restaurant Service database supports geospatial types, indexes, and queries, the service can answer efficiently with a geospatial index. If it does not, the system can maintain a copy of restaurant data in a structure designed for that search. The book names the Geospatial Indexing Library for DynamoDB as one example of building a geospatial index over a table; this is an implementation example from the book, not a required choice. The copy must be updated when source data changes. This also shows that the data owner is not always the best place for an important or high-volume query: the Restaurant Service team manages profiles and menus, while the Order Service team could own restaurant search for the ordering flow to separate those responsibilities.

CQRS organizes the write and read paths as separate models. The command side owns the domain model, checks rules, and performs create/update/delete operations; the query side consumes events published by data owners, updates a read model, and serves GET queries. Simple queries, such as non-join primary-key lookups, may still use the command side. More complex queries can use one or more views and select a database suited to each access pattern. A view may live inside a service or in a query-only service: for example, Order History Service receives events from Order, Kitchen, Delivery, and Accounting, then serves `findOrderHistory()`. A query-only service does not accept commands on behalf of those owners; it holds replicated read data for queries, so it can be updated near real time while still having lag. CQRS generalizes the familiar arrangement of an RDBMS as the system of record plus a search database such as Elasticsearch for text queries: query views can use a broader range of stores, but still need to be synchronized with owner events.

Because an event store often supports only basic key-based queries, an event-sourced application needs read views when it must serve other shapes such as history, search, or sorting. The book presents CQRS as the companion read side in that case; the practical point is to choose views for actual queries, not to add CQRS to every service. The same reasoning explains Chapter 7’s four listed benefits: cross-service queries avoid large request-time joins, different queries can have dedicated views, event-sourced applications can build a useful read side, and query responsibility can be separated from the service that owns the data.

## Choose between composing during a read and maintaining a view

Suppose the screen needs order, restaurant, delivery, and payment data. There are two ways to organize the query:

| Approach | When is data combined? | Fits when | Main cost |
| --- | --- | --- | --- |
| API composition | When the request arrives; a composer calls the owning services’ APIs and combines their responses | There are few sources, the number of calls and latency are acceptable, and fresh owner data is useful | Each request depends on provider response time and availability; joining, sorting, or filtering across services can be difficult |
| CQRS read model | Earlier; consumers process changes and update a view shaped for the query | The query is frequent, needs cross-service search or sorting, or read and write workloads differ greatly in load or shape | More event handlers, storage, lag, recovery rules, monitoring, and schema-change work |

The example in *Microservices Patterns* makes composition’s costs concrete: requests across several services and databases use additional network and compute resources and increase operating cost. For `findOrder`, the book illustrates that if the composer and four providers each have 99.5% availability, a simple multiplication for an endpoint requiring all five components is `0.995⁵ ≈ 97.5%`. A composer can return cached data when a provider fails, but that data may be stale; this trades freshness for availability rather than making the data fresh again. The cache discussion continues, and the incomplete-data option and transactional-consistency analysis begin on p258, assigned to R0258. The [API gateway, BFF, and API composition note](/en/notes/system-design/api-gateway-bff-and-composition/) explains composition strategies in detail.

API composition does not create one transactionally consistent snapshot across services. A response might combine Order at time t₁ with Delivery at time t₂. CQRS does not create such a snapshot automatically either: a view is updated from several change streams and may be behind. The difference is that composition asks the owners at read time, while CQRS trades some immediate freshness for more predictable query capability and read load.

Start with API composition if there are only a few calls and the requirements are met. Choose CQRS when there is a specific query that direct composition can no longer serve well; do not add a projection merely because the system already has a broker.

## Follow O-42 from a command to the history screen

Suppose the Order Service stores orders in its own database. After accepting a command, it writes the order state and publication intent in the same local transaction; a relay publishes the event later. The [dual-write and outbox note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains that transaction boundary. A query service receives the event and updates its own history table.

To make the trace easy to follow, assume that an Order has a version that increases with each change to that order. Version 12 means O-42 has passed through 12 updates under the Order Service’s versioning rule; it is not a system-wide sequence number.

| Time | Order Service | Query service | What the customer sees |
| --- | --- | --- | --- |
| t₀ | CreateOrder is validated; the database commits O-42 as Accepted, version 12, together with OrderCreated | Has not received the event | The API may say “created,” while the list does not yet contain O-42 |
| t₁ | Order and event are committed | The event is on its way to the consumer or being processed | The query still returns the old view; this is lag, not proof that source data was lost |
| t₂ | Source remains at version 12 | Consumer writes O-42, status Accepted, and version 12 | O-42 appears in the list |
| t₃ | The order moves to Preparing and emits version 13 | Projection processes the next event | Until the consumer finishes, the list may still show Accepted while the source is Preparing |

~~~mermaid
sequenceDiagram
  participant C as Client
  participant O as Order Service
  participant DB as Order database
  participant B as Event channel
  participant Q as Query projector
  participant V as Read view
  C->>O: CreateOrder
  O->>DB: Commit O-42 + publication intent
  DB-->>O: Commit succeeds
  O-->>C: Accepted, orderId O-42, version 12
  O->>B: OrderCreated(v12)
  B->>Q: Deliver event
  Q->>V: Upsert entry O-42, version 12
  C->>V: GET history
  V-->>C: O-42, asOfVersion 12
~~~

The diagram shows two different moments: the command succeeded in the Order Service database, and the projection caught up with the event. The first response should not pretend that the query view has already changed unless that has been confirmed. Conversely, a query that cannot yet find O-42 is not enough to conclude that the command failed; the client must distinguish the command result from the freshness of the read copy.

In this trace, OrderCreated contains enough data to create the history entry. If an event carries only a partial change, the projector needs a way to detect a missing earlier version rather than silently skip a necessary step. We will return to this when discussing ordering.

## Design a view from the question it must answer

Do not begin with “Which database should we use for CQRS?” Write down the query and the data it needs:

- The screen asks: “Show customer C-17’s orders, newest first, 20 per page.”
- The result needs the order ID, creation time, restaurant, total, and display status.
- Records are looked up by customerId and sorted by createdAt.
- The screen may also filter by status; if so, decide which status is a primary filter and how pagination should behave.

A relational view could represent that query with a table like this. This is an illustrative schema, not a migration that has been run:

~~~sql
CREATE TABLE order_history (
  order_id       TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL,
  created_at     TIMESTAMP NOT NULL,
  restaurant     TEXT NOT NULL,
  total_cents    BIGINT NOT NULL,
  display_status TEXT NOT NULL,
  order_version  BIGINT NOT NULL
);

CREATE INDEX order_history_by_customer_time
  ON order_history (customer_id, created_at DESC);
~~~

Each event becomes an update to the fields owned by the view. A customer might change an address, or the delivery service might change a status. The projector must know which event supplies each field, whether a missing field means “leave unchanged,” “delete,” or “unknown,” and how to handle an older update.

Choose storage based on the read shape, update pattern, volume, and operational cost. A relational table can make joins within a view convenient; a document store can fit when a screen reads one document; a search engine can fit text search; and a graph store can fit multi-step relationship queries. These are choices for a particular projection, not reasons to replace the source service’s database.

### A view needs both a read path and an update path

Figure 7.10 separates a CQRS view into four parts: event handlers receive changes from data-owning services; a Query API receives questions; both use a data access module; and that module isolates access to the view database.

```mermaid
flowchart LR
  Events[Events from data owners] --> Handler[Event handlers]
  Query[Query API] --> Access[Data access module]
  Handler -->|update| Access
  Access --> Store[(View database)]
```

Separate modules do not have to mean separate services or processes. The point is that update and query logic share a data-access boundary instead of each talking directly to the database. This lets the team change the schema or store without exposing table details to the query API, while keeping synchronization, idempotency, and concurrency rules somewhere they can be controlled.

Table 7.1 in the book suggests choosing a store from the query shape. These are examples to compare, not an exhaustive list or a rigid rule:

| Read pattern | Store examples in the book | Example view |
| --- | --- | --- |
| Primary-key lookup of JSON | MongoDB, DynamoDB, or a key-value store such as Redis | Find one order or read one customer’s order-history document |
| Query documents by attributes | MongoDB or DynamoDB | Find a customer document by query conditions |
| Text search | Elasticsearch | Search for words in order content |
| Multi-step relationship queries | Neo4j | Analyze relationships among customers, orders, and related data to detect fraud |
| SQL/BI reporting | An RDBMS | Standard business reports and analytics |

Do not optimize only for reads. Event handlers must also update the view using the keys actually present in events. If Order and Delivery have a one-to-one relationship, they may share an ID. If Delivery has its own key or one Order can have several Deliveries, the handler must find the Order row through `orderId` or a mapping from `deliveryId`. An index on the relationship key can support that lookup in SQL or MongoDB. DynamoDB updates or deletes an item by its primary key; if an event contains only a foreign key, the handler must query a secondary index to find the item’s primary key before updating it. A useful view design accounts for the cost of applying events as well as answering queries.

Figure 7.12 applies this structure to the Order History Service: `OrderHistoryEventHandlers` receives events and calls the DAO to update the table; `OrderHistoryQuery` serves queries such as `findOrderHistory()` and `findOrder()`; and both use `OrderHistoryDataAccess`. This is a query-only service for a composed view. It does not own commands on behalf of Order, Kitchen, Delivery, or Accounting.

A read model is also data that someone must own and operate. Decide who defines its schema, deploys the event handler, repairs a broken view, and may depend on it. Keep event receipt, event-to-view mapping, storage access, and query handling distinct enough that the store can change without moving write-side business rules into the view.

## Consumers must handle duplicates, reordering, and concurrent updates

An event can be delivered again after a timeout or when a consumer finishes its work but fails before acknowledging it. A handler therefore needs a stable event identity and a rule for avoiding repeated effects. If an event increments a number, receiving it twice may increment twice. If it replaces a status with Accepted, repeating the same value is more likely to have the same result, but order still matters.

One option is to record the processed event and update the view in the query store’s same transaction:

~~~text
BEGIN
  INSERT (consumer_name, event_id) into inbox with a uniqueness constraint
  if the pair (consumer_name, event_id) is new:
    update the read-view entry
COMMIT
~~~

If this consumer has already recorded the event ID, the handler skips the repeated effect and acknowledges the message. The composite key keeps each consumer’s deduplication scope separate: two projections can still process the same event. If the inbox and view are in separate places with independent commits, that atomic boundary disappears; the other side needs its own idempotency design. An inbox does not make the whole pipeline “exactly once.”

An event ID identifies an event; by itself, it usually does not say which event came first. To detect missing events, use a monotonically increasing sequence number or position that the producer defines within an aggregate. If one view row maps to exactly one aggregate and the handler applies events in order, storing the highest applied sequence can replace an unbounded set of IDs. But if events may arrive out of order, seeing sequence 13 does not prove sequence 12 was applied; the handler must detect the gap or retain enough information to recover it. A view combining aggregates also needs progress tracked separately for each source rather than one misleading watermark.

Event identity does not establish order. One order may emit versions 12 and 13, but two consumer workers may finish their updates in the opposite order. For a view where each version replaces all relevant state, we can reject a version lower than the one already stored. For an event that carries only a small change, skipping version 12 after version 13 arrives might lose an update. The projector must then detect the gap, wait or retry, read state from the owner, or use a safe merge rule.

The version rule must also name its scope. O-42’s version cannot be compared with O-57’s. A view combining events from several aggregates cannot use one number to prove that every source has been read through the same point in time. If the query needs that guarantee, it needs a suitable watermark or checkpoint per source or partition and a matching consistency contract.

Two different events may also update the same view row. For example, OrderCreated creates the entry while DeliveryAssigned adds a driver. Concurrent handlers can overwrite each other if each reads the whole row and writes back an older copy. Safer choices may include atomic field-level updates, optimistic version checks, conditional updates, or an appropriate lock. Choose based on the store and contention; do not assume two handlers always run one at a time.

## Make lag and the read-your-writes contract explicit

Read-your-writes means that a reader can see a change that they just wrote. It is an observable user requirement, not an automatic property of every CQRS view. Before choosing a solution, ask exactly which screen must see what, and by when.

| Choice | What the API or UI does | Trade-off |
| --- | --- | --- |
| Accept eventual consistency | Command says “accepted/created”; the UI explains that the list may update later and refreshes | Simple, but unsuitable when the user must confirm the new state immediately |
| Return a token/version and query it | Command returns orderId and the committed version; the query can ask to return only when the view reaches that version, wait for a bounded time, then return data or pending | Requires projection progress tracking and a timeout; the token needs a clear scope |
| Read specific state from the owner | After the command, the detail page reads O-42 from the Order Service; the list still uses the projection | Adds load and a read branch; does not make every aggregate query a consistent snapshot |
| Update the UI from the command response | The response contains enough representation to add O-42 while the projection catches up | The UI must distinguish newly confirmed command data from the canonical projection; the command response must contain enough information |

For O-42, the Order Service can return the order ID, Accepted status, and version 12. The UI can add “O-42 — Accepted” with a “history is syncing” label. The query endpoint may report projectionVersion 11 and a pending state, then let the client retry within a limit. Once version 12 has been applied, the query returns the entry and its corresponding version evidence.

This example is meaningful only if version 12 and the projection version refer to the same scope: O-42. If the view combines several streams, the API must explain what the token represents; “caught up through O-42” does not mean “caught up with every service.” It might return per-resource synchronization, a projection watermark, or a pending state the client can understand. Do not return a vague version that callers mistake for a system-wide guarantee.

Waiting synchronously also needs a bound. If the projector is broken or the broker is stopped, a request that waits forever turns a view-update problem into a hung request. After its deadline, the API can return a pending state with a token for retry; it should not change that into “order was not created,” because the command has already committed.

## When should a projection be rebuilt?

A view is derived data, so it may need to be recreated after a schema change, a bug that corrupted many rows, or a storage loss. But replay works only while the source changes are still retained. A broker may delete messages according to its retention policy; a transport stream is not automatically a permanent history store. The book suggests archiving older events in AWS S3 and using a large-scale processing tool such as Apache Spark to read the archive; these are implementation examples, not requirements.

A safe rebuild usually needs a clear boundary:

1. Choose a source that can reproduce the view: an archived event log, owner snapshots, or a snapshot combined with events after a checkpoint.
2. Create a separate version of the view that production queries do not read yet.
3. Replay from a defined checkpoint; handlers still need to tolerate retries and preserve the ordering rules required by the view.
4. Catch up with events produced during the rebuild. The boundary between snapshot and stream must avoid both gaps and harmful overlap.
5. Compare counts, invariants, and representative queries between the new and old views; then switch traffic in a way that can be rolled back.
6. Track progress, processing errors, and the new view’s data time so we know when it is actually ready.

If replaying all history takes too long, intermediate snapshots can reduce the work. A snapshot must be associated with a checkpoint that tells the consumer which events to replay next; the snapshot does not replace business history. Rebuild time, storage, old event schemas, and running versions side by side are all projection costs. When the full history becomes too large, an incremental approach can periodically create a new snapshot for each aggregate by applying recent events to its previous snapshot; a later view build uses the newest snapshots and replays only events after their checkpoints. This reduces the history to scan, but each snapshot checkpoint must match the event boundary exactly.

At minimum, monitor the age of the newest processed event, projection lag, failed events, retries, and the gap between the consumer checkpoint and the source. “The consumer is running” is not enough: it may be stuck on one event or falling behind the incoming rate.

## The book’s DynamoDB example and limits to keep in view

### Start with how the application will read the data

DynamoDB stores items made of named attributes. An attribute can be a scalar value, a list, or a map. The book’s example therefore puts each order in one item in the `ftgo-order-history` table: `orderId` is the primary key; fields such as `consumerId`, `orderCreationTime`, and `status` are separate attributes; and `lineItems` is a list of maps, one for each line item. An item can hold nearly the whole Order aggregate needed by the view instead of requiring child data to be split into relational tables.

The `orderId` primary key supports `findOrder(orderId)`. It does not directly answer “show this customer’s orders in time order.” DynamoDB Query needs a partition key. If the base table used `(consumerId, orderCreationTime)`, two orders for the same customer could have the same creation time, so that composite key would not be unique. The book keeps `orderId` as the primary key and adds a global secondary index named `ftgo-order-history-by-consumer-id-and-creation-time`:

| Access pattern | Lookup key | What it supports |
| --- | --- | --- |
| Find one order | Primary key `orderId` | Read or update one known item |
| View one customer’s history | GSI: partition key `consumerId`, sort key `orderCreationTime` | Retrieve a customer’s orders in time order, optionally within a time range |

Figure 7.13 shows the initial item shape; Figure 7.14 places the table and GSI side by side. The index also projects `orderId` and `status`, allowing the query to use those values without fetching the base item again. This is a design for specific access patterns, not a required schema for every application. If another field must support sorting, filtering, or lookup, check whether the key schema and projected attributes support that read path.

### Separate key conditions from filters

A Query uses a **key condition** to select a partition and restrict the sort-key range. In this example, `consumerId` selects a customer and `orderCreationTime` can limit orders to those created since a given time. Conditions such as `status = CANCELLED` refer to a non-key attribute, so they use a **filter expression**. These expressions have different jobs: the key condition identifies the queryable data range; the filter keeps only items in that range that meet an additional condition. DynamoDB applies the filter after reading candidate items, so it does not reduce the read capacity already consumed. If a query routinely reads many items and discards most of them, redesign the access pattern or index instead of relying on a filter.

Searching by keyword also requires preparing data when the view is projected. The book’s example tokenizes restaurant and menu names into a `keywords` set, then uses `contains` to keep orders with the requested keyword. This shows how to shape a read model for a particular question; it does not provide a full-text search engine, understand synonyms, or rank relevance. Richer search requirements call for a suitable index or search store and the added responsibility of keeping it synchronized.

### Paginate with a continuation position, not a page number

The DAO can accept `pageSize` as a maximum number of items, but one Query is also limited to 1 MB of data read before applying a filter. A page may therefore contain fewer than `pageSize` items, or even no matching items while more data remains. When a Query stops at a page limit, DynamoDB may return `LastEvaluatedKey`; the DAO passes it as `ExclusiveStartKey` to the next Query. A non-empty key gives the next continuation position but does not guarantee that the next page will contain items matching a filter. Only the absence of `LastEvaluatedKey` means the query has reached its end. The Order History Service wraps that continuation position in an opaque page token. The client sends the token when it asks for the next page instead of calculating `offset = pageNumber × pageSize`.

A cursor belongs to the same access pattern and filter criteria. If the client changes the customer, filters, or ordering between pages but reuses the old token, that position may no longer make sense. The API should also treat the token as an implementation detail of the query, not promise that it is an arbitrary page number clients can jump to.

### Turn events into updates that can be retried

Listing 7.1 shows `OrderHistoryEventHandlers` receiving a `DomainEventEnvelope`. On `OrderCreated`, the handler calls the DAO to create an order in the read model; on `DeliveryPickedUp`, it calls another method to change the delivery status. `makeSourceEvent()` extracts the event ID and the type and ID of the aggregate that emitted the event. That information follows the DAO call so the update layer can detect duplicate events. The responsibility boundary is clear: the handler translates an event into a view operation, while `OrderHistoryDaoDynamoDb` knows how to express that operation with the DynamoDB API.

DynamoDB has two operations to distinguish. `PutItem` writes the entire item for a key: if the key already exists, the old value is replaced. If two handlers read one item, each changes a field in memory, then calls `PutItem`, the later write can erase the earlier handler’s change. Optimistic locking can detect a conflict; in the example, `UpdateItem` is a better fit because it directly changes selected attributes without reading and replacing the entire item. `addOrder()` updates status, creation time, customer, line items, keywords, and restaurant name; `notePickedUp()` only sets `deliveryStatus` to `PICKED_UP`.

Updating selected attributes lowers the chance of overwriting changes to other fields and avoids a read before the write. It does not solve every conflict: two events changing the same field still need an appropriate ordering or version condition. In particular, UpdateItem can create an item that does not exist, so a projector must account for out-of-order events and avoid creating an item without required data.

The DAO also uses a conditional update to prevent repeated application. Each Order item stores the highest event ID seen for each source aggregate, under an attribute named from `aggregateType` and `aggregateId`. The condition permits an update only if that attribute is absent or the incoming event ID is greater than its stored value. This is the book’s high-water-mark technique; it is correct only when IDs are comparable within the right scope and that order matches the view’s data. A system with opaque IDs such as UUIDs should store a separate sequence/version instead of comparing IDs. When the condition fails, DynamoDB raises a conditional-check error; `idempotentUpdate()` recognizes it as an old or duplicate event and skips the change.

This high-water-mark rule is safe only when IDs are comparable within the correct aggregate scope and event order matches the way the view is built. If event 13 arrives before event 12, storing 13 and rejecting 12 is incorrect when event 12 carries a distinct change that event 13 does not replace. When reordering is possible, the handler needs to detect a gap, retry or wait, rebuild from owner state, or use a merge rule that preserves meaning. The earlier event-ordering section explains these cases; the DynamoDB example shows how the condition can be attached to the write itself.

`findOrderHistory()` also belongs to the DAO: it builds a `QuerySpec` for the GSI, adds conditions for customer and time, adds filters when requested, sets the result limit, converts a page token into `ExclusiveStartKey`, and maps returned items into `OrderHistory`. When returning a page, the DAO serializes `LastEvaluatedKey` into a JSON token; on the next request, it parses that token and uses `withExclusiveStartKey()` to resume at the saved position. The full path illustrates a general rule: keep key schemas, expressions, conditional writes, data mapping, and storage cursors together in the DAO so the query API does not need to know DynamoDB details.

### DynamoDB-specific limits

This is one access-pattern design, not a required schema for every system. In current DynamoDB, a GSI is updated asynchronously and supports eventually consistent reads only; a read from the GSI immediately after writing an item may not include that change yet. Queries continue from `LastEvaluatedKey`. GSIs also have storage and write costs, and in provisioned-capacity mode an index with insufficient write capacity can throttle writes to the base table. Project only the attributes the query needs when that fits the read path.

Check current details in the [GSI documentation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html), [read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html), [key conditions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html), and [update expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html). These product-specific rules should not be generalized to another database.

## Check your understanding

**1. Does CQRS mean the application must use two different kinds of database?**  
No. Command and query logic can be separated inside one application and one database. Separate stores are justified when query shape, workload, schema, or scaling needs differ.

**2. The API says O-42 was created, but the list does not show it. What can we conclude?**  
If the command committed, the owning service stored the order. The projection may not have processed the event yet. Check a token or progress state instead of inferring that the command failed.

**3. Event handler receives version 13 before version 12. Can it always discard version 12?**  
Only if version 13 replaces all state the view needs or the merge operation makes skipping safe. If event 12 carries a separate change that event 13 does not repeat, the consumer must detect and recover the gap.

**4. The inbox has recorded `(consumer_name, event_id)`, but the view update has not committed. What then?**  
If the inbox and view share a transaction, they commit or roll back together. If they are separate transactions, the event may be marked handled without changing the view; the design has not created the intended deduplication boundary.

**5. Can a system always replay broker events to rebuild a projection from six months ago?**  
No. Broker retention may be shorter than six months. Store history somewhere appropriate or use a checkpointed snapshot plus later events.

**6. What additional information should the API return so the caller can understand this state?**  
At minimum, distinguish whether the command committed from whether the query view caught up. For O-42, the response could include the order ID, command state, committed version, and projection state or a token for checking that version. For a multi-source view, explain the token’s scope; an Order version does not prove that every service is synchronized.

## Further reading

- [API gateways, BFFs, and API composition](/en/notes/system-design/api-gateway-bff-and-composition/) compares composing data at read time with maintaining a view.
- [Dual writes and message publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains how events reach the query side after a source-service commit.
- [Service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/) clarifies ownership, timeouts, and service-to-service semantics.

## References

- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 7, “Implementing queries in a microservice architecture,” physical PDF pp.250–282. R0250 (pp.250–257) compares API composition with CQRS and records fan-out, overhead, availability, and the opening of cache fallback. R0258 (pp.258–265) continues caching, explains partial responses and transactional consistency, and compares CQRS motivations through `findOrderHistory`, `findAvailableRestaurants`, Figures 7.7–7.9, and the four benefits in §§7.2–7.2.3. R0266 (pp.266–273) covers the drawbacks and replication lag, Figure 7.10, store choices in Table 7.1, update/DAO concerns, duplicate or concurrent event handlers in Figure 7.11, view creation, and the Order History Service in Figure 7.12. R0274 (pp.274–281) follows the DynamoDB example from Listing 7.1 through Figures 7.13–7.14 to Listings 7.2–7.5: item modeling, keys and GSI, filters, keyword search, cursor pagination, conditional updates, event-ID deduplication, and DAO responsibilities. R0282 (p282) finishes Listing 7.5, then summarizes the API-composition/CQRS selection rule, the operating cost of views, concurrency/duplicate handling, and eventual consistency for clients. P283 opens Chapter 8 and is outside this audit. Composition mechanics are covered in the gateway/BFF note. This note focuses on CQRS views, updates, consistency, and the OrderHistory example.
- Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.244–245: commands and queries can use different data models, services, infrastructure, and storage types; event sourcing is one command-side option, not a CQRS requirement. The discussion pairs scaling opportunities with their operational and implementation complexity.
- [AWS Prescriptive Guidance: CQRS pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/modernization-data-persistence/cqrs-pattern.html), checked for command/query separation and eventual consistency; accessed 2026-11-28.
- [Amazon DynamoDB: Using Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html), checked for key schemas, projected attributes, index updates, and costs; accessed 2026-11-28.
- [Amazon DynamoDB: Read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html), confirms that GSIs support eventually consistent reads only; accessed 2026-11-28.
- [Amazon DynamoDB: Query key condition expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html), checked for sort keys, result limits, and pagination; accessed 2026-11-28.
- [Amazon DynamoDB: Update expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html), checked for attribute-level updates; accessed 2026-11-28.
- [Amazon DynamoDB: Filter expressions for Query](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.FilterExpression.html), confirms that filtering happens after Query and does not reduce consumed read capacity; accessed 2026-11-28.
- [Amazon DynamoDB: Paginating Query results](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Pagination.html), checked for the 1 MB page cap, `LastEvaluatedKey`/`ExclusiveStartKey`, and continuation-key semantics; accessed 2026-11-28.
- [Amazon DynamoDB API: UpdateItem](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_UpdateItem.html), confirms that the operation can add an item when none exists and supports conditional updates; accessed 2026-11-28.
