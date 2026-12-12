---
title: "Data Ownership and Shared Databases"
category: "System Design"
tags: ["system-design", "microservices", "data-ownership", "shared-database", "database-decomposition"]
description: "Decide which service is responsible for data, see how a shared database creates coupling, and transfer ownership without turning migration into a blind cutover."
updated: 2026-11-28
translationKey: "system-design/service-data-ownership-and-shared-databases"
draft: false
---

`Checkout Service` and `Refund Service` can both write to the `payments` table. That seems convenient at first: Checkout creates a payment, while Refund updates its status after a refund. But the two teams are changing the same state machine. If only one service checks that “the total refunded amount cannot exceed the amount captured,” the other path may perform a change that it does not know is invalid. When the `payments` table changes shape, both consumers must also be found, checked, and released.

A shared database usually begins with a reasonable need: different parts of a product need the same information. The architectural question is not whether they may read the same data. It is who decides what that data means, who may write the official fact, and through what contract a consumer receives it.

This lesson follows a payment from creation to refund to distinguish logical ownership from server placement, a shared schema from a read copy, and a local transaction from a process that spans services. It also walks through separating a database that many consumers already access. [Bounded Contexts and Data Ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) explains how to find a business boundary; this lesson focuses on what that boundary means for databases and deployment.

## 1. Data ownership means owning the final rules

A service **owns** data when it is responsible for the data’s lifecycle and valid state transitions. Ownership is more than having a table with a particular name. It includes decisions such as:

- When may a payment be created, authorized, captured, refunded, or marked as disputed?
- Which transitions are valid, and what must be true before a write is accepted?
- Who changes the schema, indexes, constraints, and migration process?
- Which consumers may request changes, and what results may they observe?

In this example, `Payment Service` decides how payment state changes. Checkout may request authorization for an amount; Refund may request a refund. Those services own their order and refund workflows, but they do not therefore co-own one payment record. Requests go through Payment Service’s interface. Payment Service checks the current state, applies its rules, and records the result in its own database.

That interface should speak in the consumer’s work, such as “authorize this payment” or “refund part of the amount,” instead of asking consumers to submit table names or query the owner’s database themselves. If an API hides only the network connection while exposing table structure and a query engine, consumers still depend on internal storage. A capability-based contract lets the owner change its database or reorganize its schema without pulling every consumer along; see [API data models and JSON Schema](/en/notes/go/api-data-models-json-and-schemas/).

Ownership does not mean that a service must keep every value a consumer needs to read. Checkout may store a **read projection** such as `payment_status` to render an order page. That projection helps queries, but it cannot change the official payment status. If the projection is behind, Checkout should show that the result is pending or refresh it; writing `CAPTURED` into a copy cannot charge a card or make a payment captured.

| Question | Owner’s authoritative data | Consumer’s copy or query model |
| --- | --- | --- |
| Who decides state transitions? | The service that owns the state machine | It does not decide the owner’s state |
| Who may write? | The owner, through accepted operations | The consumer updates its own copy |
| Can the data be stale? | According to the owner’s transaction contract | Yes, if updates arrive asynchronously |
| Can the schema be changed freely? | The owner manages it while honoring published contracts | The consumer evolves it for its own queries |

A consumer may store `payment_id`, `amount`, or a final payment status if those fields are needed for its own history. That creates a model owned by the consumer; it does not grant the consumer authority over the fact that the copy represents. Distinguish “this record exists in my database” from “I have the authority to decide that this record is true.”

## 2. A shared database couples both schema and behavior

Consider a more problematic situation: Checkout, Refund, and a reconciliation job all update the same `payments` row. All three can issue `UPDATE payments SET status = ...`, but they may not mean the same thing by `status`. Refund may treat `AUTHORIZED` as refundable; reconciliation may change it to `DISPUTED`; Checkout may overwrite that state using an old response.

MusicCorp offers another example of structural coupling: the Helpdesk, registration website, and Warehouse all access the Customer Database. When the customer schema changes, all three consumers may need edits and regression testing; the database-owning team must know who depends on the table. If each consumer runs its own queries and implements customer updates, sharing rows does not share the business behavior. Consumers are also tied to the database representation and technology the schema requires.

Consumers that access a database directly often depend on more than column names:

- Table and column names, data types, nullability, primary and foreign keys, and indexes.
- Views, triggers, stored procedures, cascades, and update ordering.
- Assumptions such as “each order has one payment,” “this status appears only after capture,” or “a refund request cannot be sent twice.”
- The engine, driver, isolation level, and migration process.

A schema used by multiple consumers becomes an implicit API. That API is often less clear than an HTTP or message contract: the owner may not know which consumer reads which table; consumers may not know which parts are promised to remain stable; and the schema does not express the business reason for an operation. An internal change can therefore require several teams to edit and test together. Release schedules gradually become synchronized, reducing the independent change that services are supposed to provide.

| Kind of coupling | Question to ask | Example in `payments` |
| --- | --- | --- |
| Structural coupling | Which storage details does a consumer know? | Refund assumes `captured_amount` is in the same table |
| Semantic coupling | Do both sides interpret the same value in the same way? | Checkout means `SUCCEEDED` is authorized; Refund means captured |
| Transaction coupling | Which writes must succeed or fail together? | One service changes payment while another changes order through an implicit transaction |
| Deployment coupling | Can each service change and ship independently? | A migration requires Checkout and Refund to release together |

A shared database makes data access easier, but it does not clarify business responsibility. Before keeping one, identify who owns each invariant, who may write, how the schema is managed as a contract, and which services fail when the database is unavailable.

## 3. One database server does not have to mean one owner

The word “database” can mean a database engine, a logical database, a schema, or a set of tables; its meaning depends on the product and context. Clarify this before decomposing a system:

- **Logical schema separation:** each context or service has its own tables, permissions, and migration process. The schemas may still run on one engine.
- **Physical engine separation:** each service uses its own database cluster or instance, which can have separate resource limits, failure behavior, and maintenance schedules.

Logical separation clarifies ownership and reduces the chance that one team accidentally depends on another team’s tables. But two schemas on one engine can still contend for CPU, I/O, and connection pools; they can both be affected by an engine outage or upgrade; and a cluster configuration issue can affect both.

Physical separation can create stronger operational boundaries, but it also adds infrastructure, backup, monitoring, upgrade, and on-call work. Whether that trade-off makes sense depends on resource pressure, blast-radius requirements, availability targets, compliance, and the ability to operate more database systems.

So “one database per service” should first mean **each service has a logical data area and write authority that it manages**. It does not require every service to buy a separate database machine. Separate schemas on a managed cluster can establish a useful boundary, provided that permissions and change processes preserve it. If resource isolation or blast radius requires more, consider separate clusters later.

| | Same physical engine | Separate physical engines |
| --- | --- | --- |
| Separate logical ownership | Can isolate writes, schemas, and migrations; still shares resources and some failure risks | Separates logical responsibility and can isolate resources, operations, and blast radius |
| Shared logical ownership | Multiple services still depend on the same schema and behavior | Services still share logic even if the database is copied or accessed over a network |

Moving to a separate engine without separating write authority only turns an in-process coupling into a network dependency. Conversely, separate schemas can be valuable before separate clusters because they let you record the boundary before paying for physical isolation.

## 4. A read projection shares information without sharing write authority

Some queries need data owned by another service. For an occasional operation, a consumer can call the owner’s API to get the freshest state. For queries with many sources, the owner may publish events or a read-only endpoint; the consumer can build its own projection for display and filtering. The choice depends on freshness, call volume, and query shape.

For example, Checkout wants to display payment history alongside order history. It could:

1. Call the Payment API when opening the page.
2. Receive `PaymentAuthorized`, `PaymentCaptured`, and `PaymentRefunded`, then update Checkout’s own `payment_history` projection.
3. Read from a reporting database if it needs ad hoc queries.

These choices differ in interface and freshness, but none requires Checkout to write to Payment’s authoritative table. A projection can miss an event if a publisher, relay, or consumer fails; a handler may run again; and event schemas need evolution. The consumer therefore needs to track what it processed, handle duplicates appropriately, support rebuild or reconciliation, and know how stale its view may be. [CQRS, Projections, and Query Freshness](/en/notes/system-design/cqrs-projections-and-query-consistency/) explores read models; [Dual Writes and the Message Publication Boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains durable publication.

| Sharing method | What does the consumer do? | What remains under the owner’s control? | Common trade-off |
| --- | --- | --- | --- |
| Query API | Calls the owner through a contract | Storage shape and business rules | Depends on owner availability; multiple calls add latency |
| Events and read model | Receives changes and stores a query-specific shape | Which events are published | View may be stale; needs duplicate handling, rebuild, and schema evolution |
| Database view | Reads a projection created by the database | Source data and published view | Usually read-only; may require the same engine or technology |
| Reporting database | Queries a read-only endpoint | Mapping and update schedule | Adds lag, storage, and mapping to maintain |

Not every copied value is harmful duplication. A copy with an owner, query purpose, update schedule, and repair process can reduce coupling between readers and writers. Problems arise when every consumer keeps a copy and claims that its own copy is the authoritative source.

## 5. A shared database can be a controlled transition

Sometimes a database contains old business logic, complex stored procedures, or constraints that cannot be separated immediately. A practical goal may be to prevent new consumers from reaching deeper into the schema and gradually replace direct SQL with a clear interface.

### Views: publish a limited read shape

A database view can select particular columns, reshape a query, or hide internal tables. A consumer may see only `customer_id` and `loyalty_id` rather than the full customer record. A regular view is queried from its source schema and is read-only; a materialized view is precomputed for faster reads but may lag behind its source.

A view makes the published part of a schema more explicit. However, the owner still needs to update the view when its source changes, and consumers may remain tied to the same database engine or deployment. Manage a view as an interface with an owner and compatibility rules; do not treat it as free access to every underlying table.

### Wrapper service: replace database access with an owner-managed interface

A thin service can sit in front of an older schema. Consumers send API requests; the wrapper chooses which query or stored procedure to call. This allows more flexible behavior and data shaping than a view, while consumers no longer need to know which engine or tables are behind it.

A wrapper is useful when the database is too hard to split immediately or an application cannot yet be replaced. It is a good transition if the same team manages the schema and service contract, consumers give up direct database access, and there is a plan toward clear ownership. If the wrapper merely forwards arbitrary SQL and does not bring rules under the owner, the old coupling remains behind a different protocol.

### A read-only database endpoint: serve large or ad hoc queries

In the chapter’s terminology, `database-as-a-service` means that an owner publishes a read-only database endpoint for consumers; it does not mean a cloud provider’s managed database service. An analytics team may need SQL, joins across many tables, or bulk queries. Routing every such query through a business API may not fit. The owner can publish a separate read-only database populated from its internal database using CDC, events, or a batch process. A mapping engine then becomes the contract layer between the internal schema and the published schema.

This endpoint is usually updated after the internal database. If mapping runs as a nightly batch, consumers may read data that is many hours old; CDC often shortens the window but does not eliminate it. Tell consumers the latest update time or accepted lag. Do not let them join against the internal schema merely because it is convenient today.

These options can help during a transition, but they do not usually replace choosing an owner. Arbitrary write access from multiple services is the first problem to remove; read-only contracts can often migrate more gradually.

## 6. Choose where reference data lives based on change frequency and consistency needs

Country codes, units of measure, and other slowly changing values are used by many services. Not every shared dataset needs a database that every service queries. Ask whether the dataset is large, who may change it, whether every service needs the same value immediately, and whether it participates in a cross-service invariant.

| Where to keep reference data | A good fit when | Cost or risk |
| --- | --- | --- |
| Copy it into each service | The set is small, changes rarely, services use it locally, and version skew is acceptable | Copies can diverge; record which version each service uses |
| Shared library or configuration | The set is small, changes are announced in advance, and deployment can tolerate temporary version differences | Synchronized releases can remove independence; a service may not have updated yet |
| Managed reference schema | The set is large, stable, or needs direct joins | The schema becomes a shared contract; breaking changes affect every consumer |
| Reference-data service | The data has managed behavior, needs audit/change events, or needs a clear endpoint | Adds a service/network dependency and operational cost |

If Warehouse uses a country code only to record where a product was made, while Finance uses it in tax rules, they may not need the same freshness. If both use it to decide the same legal obligation and cannot use different values, the reference data participates in a more important invariant; its synchronization should reflect that requirement. “No duplicate data” is not an end in itself if the price is tying two services to the same release and operations.

In the book’s country-code example, Warehouse needs the manufacturing country while Finance records sales by country; a missing code may be harmless to one service but block the other. See [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/) for the Country Code example and the trade-offs of local copies.

The book’s example shows that Warehouse and Finance may need different freshness for the same country code. A library is easy to use but updates follow service release versions; a shared schema provides one source and joins but becomes a contract; a service is worth creating only when update lifecycle or consistency requirements justify it. [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/) examines each option through Country Code.


## 7. Queries and joins change when data boundaries change

Inside one database, a best-seller report can join `ledger` with `albums` in one SQL query. After `Finance Service` owns the ledger and `Catalog Service` owns album data, Finance cannot use a local foreign key and join. The logical combination still has to happen, but its location and behavior change.

One option is for Finance to read the top-selling SKUs from its ledger and call Catalog for album details. If it calls once per SKU, 500 rows may become 500 network calls. A bulk lookup reduces round trips; a cache reduces repeated reads if the data and freshness requirements allow it. If the report runs monthly, a longer latency may be acceptable. If it runs on every user request, measure p95/p99 latency and the effect of Catalog being slow or unavailable.

If a query frequently joins, filters, or sorts data across services, you may build a query-specific projection or a separate reporting endpoint. That adds event lag, schema changes, and reconciliation. An API-composed response is not automatically a consistent snapshot either: Finance may read its ledger at t₁ and Catalog at t₂.

A local foreign key cannot remain if the two sides live in independent databases. Do not replace it with a reverse check for every producer: if Catalog asks every consumer whether an SKU is still referenced before deleting it, the owner must know about every dependency. Also, a check-then-delete can race with a new reference.

Instead, choose based on the business requirement:

- Keep an album as discontinued (*soft-deleted*) or archive it so historical reports can still resolve it.
- Let the consumer handle a response that says a Catalog resource was deleted; distinguish “no longer exists” from “never existed” if the contract needs to.
- Store a minimal snapshot—such as album name and price at purchase time—if a report or invoice must reproduce what the customer bought.
- Keep data with the same owner if both sides truly must change atomically under a shared invariant.

A service boundary must therefore account for queries as well as writes. If a query forces services to make too many calls to each other, a read model may be needed. If two entities must commit together as one unit and cannot tolerate an intermediate state, they may not yet be good candidates for separate owners.

Splitting the code first while keeping a shared schema can provide earlier deployment, but the new boundary may also move joins from SQL into the application tier or API calls. When evaluating the new service, inspect the read path too: call count, the time represented by joined data, and what happens when an owner is slow. [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/) explores the sequencing and examples in more detail.

Figures 4-37 and 4-38 in the book follow a best-selling-album report: one SQL join between `Ledger` and `Albums` becomes a Finance query for sold `CatalogID` values followed by a Catalog lookup. The logical join remains but now includes a network hop. A month-end report may be aggressively cached; a frequent read path needs bulk lookup, cross-service latency measurement—the book cites Jaeger as an example—and a comparison of that cost with the value of ownership.


## 8. Split tables along ownership boundaries, not reader needs

A table can mix data from multiple bounded contexts. `Item` may contain both catalog name and description and warehouse stock. When decomposing it, Catalog can own `CatalogItem` while Warehouse owns `StockItem`; `sku` connects the models but need not be a foreign key across databases.

More difficult cases occur when several business flows update one column. Suppose Customer changes `status` from `NOT_VERIFIED` to `VERIFIED`, while Finance changes it to `SUSPENDED` when a bill is unpaid. Ask which state machine owns this status. If Customer is the owner, Finance requests suspension through Customer’s contract; it does not update the column directly. If there are really two business concepts—identity verification and credit status—the `status` column may have combined them incorrectly and should become two pieces of data.

To find what needs to be separated, list repositories or data-access layers by bounded context. Also inspect foreign keys, triggers, stored procedures, cron jobs, reporting tools, ETL, and database credentials. A table may have one writer in the main application and still be read directly by an external report. The actual boundary includes consumers outside the primary application code.

Do not split data that must preserve one invariant as though the two parts were independent. `Order` and `OrderLine` often share an order lifecycle; putting line items under another owner can break order creation, editing, or cancellation. `Album` and `LedgerEntry`, by contrast, are related but have different lifecycles: a ledger may retain a reference to an album that is no longer sold. Examine the aggregate and business transaction before removing a foreign key. Detailed examples of splitting `Item` and handling the `Customer.Status` column are in [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/).

## 9. Transfer ownership gradually without keeping two sources of truth forever

Database decomposition changes a live system with existing data and traffic; it is not just drawing a new schema. At each step, know who writes, who reads, and how far the system can roll back. [Saga: Compensation and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) covers multi-service business changes; [Saga Concurrency and Recovery](/en/notes/system-design/saga-concurrency-and-recovery/) goes deeper into recovery and retries. Here, migration focuses on changing where data is managed.

A sequence can be introduced in slices:

1. **Choose the owner and discover access paths.** Assign each business rule and invariant to a service. Find all readers, writers, queries, foreign keys, jobs, and contracts that depend on the schema.
2. **Create the new logical boundary.** Put data-access code and schema migrations under a clear owner. New data for new functionality should go into an owner-managed schema from the start, even while old data remains in the monolith.
3. **Choose whether to split data or code first.** Separating the schema first can reveal query, performance, and transaction issues while the code still deploys together; it does not yet provide independent releases. Splitting code first shows what data the new service actually needs and gives an independently deployable component sooner; the danger is stopping while that service still accesses the shared schema. Splitting both at once makes the change larger and failures harder to diagnose.
4. **Load the initial data and catch up.** Take a consistent snapshot, load the new schema, then apply changes that happened during the copy using CDC or another checkpointed synchronization mechanism. Do not assume that finishing the copy means the new system is caught up.
5. **Choose one authoritative write path for each stage.** If you temporarily write to both places for comparison or rollback, know which one is the source of truth. Dual writes from two services are not one atomic transaction; one side can succeed while the other fails. Use stable identities for safe retries, reconcile records, monitor lag, and know how to stop synchronization.
6. **Move consumers and verify results.** You can let the new service read while the old system remains authoritative, compare results, and then move writes and reads. Monitor counts, checksums or relevant invariants, dead letters, mismatches, and query failures.
7. **Remove the old path once the change is stable.** After all consumers use the new contract and it has been checked long enough, revoke credentials, remove direct database access, and stop old synchronization. If old writers and two sources of truth remain forever, the migration is not complete.

```mermaid
flowchart LR
    A[Old schema is source of truth] --> B[Load a snapshot into new schema]
    B --> C[CDC or sync catches up changes]
    C --> D[Reconcile data and verify consumers]
    D --> E[Move ownership and write path]
    E --> F[Observe, reconcile, keep rollback bounded]
    F --> G[Revoke old access and stop synchronization]
```

During one migration, two copies may need to be synchronized temporarily. Set an end date, owner, synchronization direction, conflict rule, and completion condition. Avoid a situation where the monolith sometimes writes, the new service sometimes writes, and both copy changes back to one another; bidirectional synchronization makes it harder to decide which value wins.

“Tracer write” is one way to migrate gradually: first synchronize a small set of data to the new service; after checking the synchronization, move consumers to read from the new source, expand the data being moved, and eventually remove the old source. It reduces the size of each cutover but accepts a period with two copies and eventual consistency. Measure synchronization time and decide what business-level lag is acceptable. If a payment must never be recorded twice, make the owner’s operation idempotent; do not treat two successful `INSERT` statements as a shared guarantee.

A separate lesson in the curriculum covers detailed database decomposition and data migration, including backfill, dual writes, cutover, and reconciliation. The principle here is to transfer ownership deliberately and then close the old contract.

## 10. Local transactions stop at the owner’s database

In one database, an ACID transaction can make several writes succeed together or fail together, protecting constraints within that database and its chosen isolation level. When `Order Service` and `Payment Service` have two databases, one write at each is two local transactions. A commit in Order cannot be undone with SQL `ROLLBACK` from Payment.

Suppose Checkout marks an order `CONFIRMED` in the Order database and then calls Payment to capture the money. If the process stops after the order commits but before Payment captures the money, the system has a confirmed order without a charge. If the order is reversed, Payment may have captured the money but the response was lost before Order saved the result. The two cases need a business process to resolve them; separate databases do not combine them into one transaction.

Two-phase commit (2PC) attempts to coordinate participants through a coordinator. During the prepare phase, each participant promises that it can commit and usually holds resources or locks so the promise remains valid. The coordinator sends a commit or abort decision after collecting votes. This can be useful in supported environments and appropriate scopes, but it does not make all commits arrive at every participant at the same instant. A participant may block if the coordinator becomes unreachable; long-held locks increase latency and reduce the ability to proceed. Actual behavior depends on the database, transaction manager, and protocol; do not assume every microservice API participates in 2PC.

In the database-decomposition chapter, Sam Newman recommends avoiding 2PC to coordinate changes across microservices because of lock duration, latency, and failure states that can be difficult to unwind. If state must change atomically and there is no safe way to handle an intermediate state, keep it under one owner/database or postpone that boundary; separate another area first. This is the chapter’s recommendation for decomposition, not a blanket ban on 2PC in every environment. See [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/) for the two phases and failure modes; see [Sagas](/en/notes/system-design/sagas-compensation-and-business-invariants/) when a business process needs multiple local steps.

If changes must be atomic and an intermediate state is unacceptable, consider keeping the state and invariant in one owner/database or revising the boundary. If the workflow has multiple business steps and can tolerate a pending state, a Saga uses local transactions with retries or compensations to reach an acceptable outcome. Compensation is a new transaction, not a physical rollback of every side effect. [Saga: Compensation and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) explains that mechanism; [Distributed Transactions and Partitioning](/en/notes/database/distributed-transactions-and-partitioning/) goes deeper into transaction protocols.

A foreign key is part of this guarantee: when both ends of a relationship live in separate databases, no single engine checks the reference and commits both sides. If an API replaces it, account for races, failures between steps, and how consumers handle a record that no longer exists; see the Album–Ledger example in [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/).

This boundary also gives migration a practical unit. Newman’s Chapter 4 closes by recommending seam-based, incremental extraction: each small step surfaces the next problem while keeping the scope of change manageable. See [the database-decomposition and migration note](/en/notes/system-design/database-decomposition-and-data-migration/) for applying that principle to data ownership.

The book’s onboarding example makes the loss concrete: a monolith can set Customer to `VERIFIED` and delete `PendingEnrollment` in one transaction; after Customer and Enrollment use separate databases, each local transaction remains ACID but one side can commit while the other fails. See [Database decomposition and data migration](/en/notes/system-design/database-decomposition-and-data-migration/) for the detailed explanation.


## 11. Revisit the payment example: one owner, several contracts

Suppose a customer buys a course for VND 1,000,000. Payment Service has captured the amount; Checkout stores `order_id = O-42`, `payment_id = P-91`, and a `CAPTURED` projection. Later, Refund Service receives a request to refund VND 700,000 while a reconciliation job marks the payment as `DISPUTED`.

| Time | Component | Correct action under ownership | Result |
| --- | --- | --- | --- |
| t₀ | Checkout | Sends an authorization request with an idempotency key | Payment decides and records `AUTHORIZED` or rejects |
| t₁ | Payment | Captures VND 1,000,000 in a local transaction | Payment becomes the owner of the `CAPTURED` fact |
| t₂ | Refund | Sends a request for VND 700,000; does not edit `payments` | Payment checks state and the amount that remains refundable |
| t₃ | Reconciliation | Sends dispute information to Payment’s contract | Payment accepts a valid transition or returns a business error |
| t₄ | Checkout | Reads the API or updates its projection from an event | It may briefly see an old state; it does not overwrite Payment |

Suppose the requests at t₂ and t₃ arrive close together. If Refund reads `CAPTURED`, computes VND 300,000 remaining, and writes a refund while the job changes the state to `DISPUTED`, each path can commit a result based on a different snapshot. When Payment Service is the only writer, it can serialize the changes or use a conditional update/version to check state in its own transaction. Depending on product rules, the refund may be accepted first, rejected after the dispute is recorded, or moved to `PENDING_REVIEW`; the decision is made in the one place with the right authority and context.

If the Payment event reaches Checkout late, Checkout may still show `CAPTURED` after a refund has been requested. That is read-model lag, not a reason for Checkout to “fix” authoritative payment data. The interface can show “refund in progress,” query the owner when it needs the freshest state, or let the projection catch up within its freshness target. If `RefundRequested` is retried, a stable key lets Payment recognize the same request rather than create a second refund.

Now change one condition: suppose a payment is considered recorded only when the order has also committed, and the business requires that one cannot succeed while the other fails. Then decide whether those states truly belong in one boundary or whether the process can accept an intermediate state and compensation. No database technology choice removes the need to make this ownership decision.

## 12. Extend a remote resource without confusing ownership

A service may need to combine its own data with a resource managed by another service. The Cookbook uses the example of a User Account service that stores account properties while a shopping application needs to keep browsing history such as `pageUrl`, `dwellTime`, and `dateTime`. Do not add those fields to the remote owner’s database if that service does not own their meaning or lifecycle. Store the extension locally, associate it with an identifier for the remote resource, and combine the two parts when producing a response for a consumer.

This is a storage-model extension, not a way to make the remote service change its schema. See [API contract and data-model evolution](/en/notes/go/api-evolution-versioning-and-deprecation/) for the distinction between storage migration and a public API change.

In the example, the association key is the remote account’s URL. The important point is that the two sides have different owners: the remote service remains authoritative for account name and email; the shopping service decides how to store browsing history. A URL can work as the key if the contract guarantees it remains stable. If URLs can change, use a stable ID issued by the owner or keep a mapping that can be updated. Avoid giving a local field the same name as a remote field when they mean different things: an account’s `email` may be personal, while the shopping service needs `workEmail`.

A composed resource does not create a transaction or a consistent snapshot across the two owners. If the remote service does not respond, the application may use a local copy when the business case accepts that it could be stale. State when that copy is refreshed, its maximum acceptable age, and when the consumer must be told that part of the response may be old. [HTTP caching and conditional requests](/en/notes/go/api-caching-conditional-requests-and-negotiation/) explains freshness policy and the limits on serving stale data. If the remote service returns `404`, do not treat that as proof of deletion: HTTP defines 404 as not saying whether the condition is temporary or permanent. `410 Gone` signals that the origin considers the resource unavailable and likely to remain so; even then, local-data cleanup must account for retries, recovery, and reconciliation.

When an association breaks because the remote service cannot find a resource or is failing, choose behavior based on the purpose of the local data. You can use a copy/default when the consumer accepts it, return an error when the operation cannot be completed meaningfully, or retain local history while marking the remote part unavailable. A cleanup job is appropriate only when the local data has truly lost its value. The Cookbook suggests a 4xx-class response when information cannot be provided, but do not use `400 Bad Request` merely because a remote association is missing: the public status must describe the request or resource under the contract, while 404/410 depends on the meaning and permanence confirmed by the owner. Do not delete local data after one timeout or 404.

Likewise, do not put an invariant that needs simultaneous checks in two independent stores and assume both can enforce it together. For example, you cannot ensure that a local extension always has `fullName` whenever a remote account has `email` if the two services write and commit independently. Only an owner with authority over the necessary data can guarantee an invariant. If the business truly requires atomicity across both sides, redesign the boundary or use a suitable consistency workflow; composing a response cannot provide that guarantee.

When a response combines fields from several sources or lets clients select fields through OData/GraphQL, one simple schema may be difficult to describe across every combination. Treat the composed response as its own service contract; do not leak the remote database shape or local property bag. Before implementation, identify each field’s owner, a stable association key, behavior when the remote service fails or deletes a resource, fallback freshness, and any invariant that cannot safely cross the ownership boundary.

## 13. A pass-through proxy edits a subset while preserving the full record

Suppose the Person API owns the complete `PersonData` representation, while a consumer only needs to read and update the address through an Address API. On a read, the Address API calls the Person API, retains both the original body and response metadata, then builds an `AddressData` representation for the consumer. On an update, it merges the new address into the retained full record and sends that record back to the Person API. The Address API translates between contracts; the Person API remains the owner that validates and decides whether to write.

```mermaid
sequenceDiagram
    participant C as Consumer
    participant A as Address API
    participant P as Person Service (owner)
    C->>A: GET address
    A->>P: GET complete PersonData
    P-->>A: PersonData + ETag-P
    A->>A: Retain original body/headers; create AddressData + ETag-A
    A-->>C: AddressData + ETag-A
    C->>A: PUT AddressData, If-Match: ETag-A
    A->>A: Check ETag-A; merge subset into PersonData
    A->>P: PUT complete PersonData, If-Match: ETag-P
    alt Source representation is still current
        P->>P: Validate rules and write
        P-->>A: 2xx, e.g. 204
        A-->>C: 2xx + new AddressData validator
    else PersonData has changed
        P-->>A: 412 Precondition Failed
        A->>A: Classify the conflict under the public contract
        A-->>C: 412 if ETag-A is stale; otherwise a contract-defined conflict
    end
```

The two ETags in the diagram belong to two different representations and boundaries. `ETag-A` validates the `AddressData` representation returned by the Address API to the consumer; `ETag-P` validates the complete `PersonData` representation returned by the Person API to the Address API. Because the bodies and contracts differ, do not expose the Person API’s ETag as if it validated the Address API representation. The proxy must retain `ETag-P` with the original record, issue a validator for its own public representation, and map the client’s precondition to the corresponding condition when it calls the owner.

When a client sends `If-Match: ETag-A`, the Address API first checks that the client is editing the version of `AddressData` it received. The proxy then sends the complete `PersonData` back to its owner with the retained `If-Match: ETag-P`. These checks are not interchangeable: the public precondition prevents a client from writing an outdated address representation; the owner-side precondition prevents the proxy from overwriting a newer full record with an old one. If the Person API returns `412` because `ETag-P` is stale, that does not by itself prove the public `If-Match` on `ETag-A` failed. When `ETag-A` validates only `AddressData` and the address has not changed, do not describe the conflict as a false client precondition. The contract can return a conflict response, such as `409`, and require a reread or safe merge. If `ETag-A` is designed to change with the relevant `PersonData` version, `412` can signal that the public representation is stale. After a successful update, the Address API issues a fresh validator for its own representation. RFC 9110 requires strong comparison for `If-Match`; an ETag is opaque, so do not parse it or compare substrings.

Retaining the complete original response means keeping headers that matter for the later write — especially its validator — rather than keeping only the JSON body. If the proxy stores the body but drops the ETag, it no longer has the source version to send in `If-Match` to the owner; if it uses `ETag-A` instead of `ETag-P`, it checks the condition against the wrong resource. If the Address API must retain state beyond one request, store the full record and validator against the correct resource and version, rather than in temporary worker-local state.

The two APIs may also use different IDs, URLs, and field names. The Address API may need to map a public identifier to the Person API URL and translate properties when names differ or one public field is built from or split into several internal fields. That mapping belongs to the adapter; define what happens when an ID or source field no longer matches the contract. Consumers should continue to see the stable Address API contract even if the backend changes from local storage to pass-through. If the Person API returns a representation that is missing a required field or has a shape the Address API cannot translate, the proxy can return `502 Bad Gateway` because a gateway received an invalid upstream response. The public error should describe the failure under the Address API contract without revealing downstream service names or topology.

“Preserving the complete record” does not make the Address API the owner of Person data. Only fields it is allowed to manage should change; the Person API still checks permissions, invariants, and write rules. The Cookbook also points to `Must Ignore` handling for unknown fields in a whole-record update (see [API evolution and unknown fields](/en/notes/go/api-evolution-versioning-and-deprecation/)). That is another option when preserving compatibility with added fields; it does not replace a proxy retaining the original representation and validator when the adapter must send the complete record back.

Not every intermediary should preserve a full record. The Cookbook warns that proxy layers can stack — “turtles all the way down” — increasing network calls, latency, and the number of places to inspect when something fails. A subset API may also support updates without supporting resource creation or deletion; do not infer lifecycle authority from permission to update part of a resource. Use this pattern when the contract boundary truly needs an intermediary to translate a subset into the representation required by the owner, then measure the cost and state clearly which service holds the data, validates the update, and reports errors.

Distinguish this data-exchange pattern from service discovery or a sidecar: the problem here is preserving a record and its ownership when an API edits a subset; topology, service lookup, and infrastructure proxies are separate topics. See also [API evolution and conditional requests](/en/notes/go/api-evolution-versioning-and-deprecation/) and [HTTP caching, ETags, and preconditions](/en/notes/go/api-caching-conditional-requests-and-negotiation/).

## 14. Check your understanding

**1. Two services use separate schemas on one PostgreSQL cluster. Have they separated ownership?**  
They may have separated logical ownership if each schema has an owner, write permissions, and migrations. They still share resources, the engine’s failure domain, maintenance, and may both be affected by a cluster outage. Separate schemas do not mean separate clusters.

**2. Checkout needs to display payment status. Does it need `UPDATE payments` permission?**  
No. It can call the Payment API or build its own projection. The ability to display state is not the authority to change the payment state machine.

**3. A materialized view was refreshed 20 minutes ago. Can it be treated as the owner’s latest state?**  
No. It is a read copy with a known refresh time. If a decision depends on current data, call the owner or use an appropriate freshness guarantee.

**4. The team creates a `payment_v2` schema and moves it to a new cluster. Why can coupling remain?**  
Consumers may still depend on the old structure and semantics, or both sides may still define payment status. Moving the machine does not replace a contract or a decision owner.

**5. Refund Service and a reconciliation job both write to the payment table. What risk appears first?**  
They may apply state-transition rules differently, and their writes may compete based on stale state. Route the operations through the owner so it can validate and commit within its local transaction.

**6. Split `Order` and `OrderLine` into two owners so each team can deploy independently. What should you check?**  
Check whether they must be created, changed, or cancelled together under one invariant. If order lines are part of the order and must commit with it, the new boundary may lose an important data guarantee.

**7. A report gets 500 SKUs and calls Catalog 500 times. Change one condition to reduce runtime coupling.**  
Use a bulk API if Catalog supports it, a cache if the data and freshness allow it, or a reporting projection. Then measure latency, freshness, and synchronization cost instead of only counting services.

**8. The snapshot load into the new schema is finished. Can ownership move now?**  
Not necessarily. The old source may have accepted writes while the snapshot was loading. Catch up using a checkpoint or CDC, reconcile the data, and verify consumers before cutover.

**9. Two databases received the same command, but only one committed. Does that violate the expectation?**  
If the expectation was one atomic operation across both, yes: two separate writes are not one ACID transaction. Choose one owner/source of truth, make synchronization retryable and reconcilable, or revise the boundary if the invariant requires atomicity.

**10. Several services read a `CountryCode` table. When is a small local copy reasonable?**  
When the data changes rarely, each service uses it for its own purpose, and temporary version skew is acceptable. If all services need the exact same value to preserve an invariant, use a more suitable shared contract and update process.

**11. Answer the transfer question: which kind of coupling does write ownership reduce?**  
It reduces deployment and semantic coupling caused by several services applying rules to the same state. The owner can keep its schema internal, centralize invariant checks, and change independently without requiring consumers to know database details. It does not remove business dependencies, read-model lag, or availability limits at the interface.

## Read next

- [Bounded Contexts and Data Ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) to find boundaries from language, state, and invariants.
- [CQRS, Projections, and Query Freshness](/en/notes/system-design/cqrs-projections-and-query-consistency/) to choose between API composition and read models.
- [Dual Writes and the Message Publication Boundary](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) to understand how an owner publishes changes to consumers.
- [Saga: Compensation and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) to handle workflows that require multiple local transactions.
- [Saga Concurrency and Recovery](/en/notes/system-design/saga-concurrency-and-recovery/) to follow retries, crash windows, and recovery.
- [Distributed Transactions and Partitioning](/en/notes/database/distributed-transactions-and-partitioning/) to study 2PC/XA, transaction scope, and partition boundaries in depth.

## References

- Sam Newman, *Building Microservices*, Chapter 4, “Integration,” physical PDF pp. 59–66: database integration, schema/behavior coupling, and service interface choices.
- Sam Newman, *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.242–244: database availability differs from data durability; read replicas can increase read capacity but may return stale data because of replication lag; shared database infrastructure can become a common failure domain for multiple services.
- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chapter 6, “Replication,” physical PDF pp. 221–274: purposes of replication, leader/follower models, eventual consistency, read-your-writes, and the limits of read copies. Deeper replication topics are routed to the replica and load-balancing lesson.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 4, “Decomposing the Database,” physical PDF pp. 142–223: shared database, views, wrappers, database endpoints, ownership, synchronization, logical/physical separation, schema/query decomposition, and transaction boundaries. Detailed migration steps are assigned to a dedicated work order.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: design an interface around the consumer’s task and keep storage/query technology behind a business contract.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.11 “Extending Remote Data Stores,” physical PDF pp.321–324 (R0317): keep added properties in a local store behind an association key, combine them with remote-owner data, handle fallback/404/410, avoid field-name collisions, and do not enforce invariants across independent stores.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.11 Discussion, physical PDF p.325 (R0325): when a remote association breaks, options include fallback/default, reporting unavailable, or cleaning up local data if it has no remaining value; choose the book’s broad 4xx suggestion according to the HTTP semantics of the contract.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.13 “Using Pass-Through Proxies for Data Exchange,” physical PDF pp.331–337 (R0325, R0333): the proxy retains the full response and source ETag, returns a subset with its own validator, maps IDs/fields and `If-Match`, forwards 2xx/412 outcomes, preserves its public contract, and handles malformed upstream representations.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§13.1.1 and 15.6.3: `If-Match` uses strong comparison to protect updates from lost updates; 502 applies when a gateway or proxy receives an invalid upstream response.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§15.5.5 and 15.5.11: 404 does not establish whether a condition is temporary or permanent; 410 is used when the origin considers the resource gone and likely to remain unavailable.
