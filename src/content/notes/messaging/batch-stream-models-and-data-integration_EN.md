---
title: "Batch, Stream, and Data Integration"
category: "Messaging"
tags: ["messaging", "batch-processing", "stream-processing", "data-integration", "derived-data"]
description: "Understand finite and ongoing inputs, recomputing or incrementally updating derived datasets, and the trade-offs of composing storage systems."
updated: 2026-11-06
translationKey: "messaging/batch-stream-models-and-data-integration"
draft: false
---

A store wants to show today’s revenue. It can wait until the end of the day, read the complete transaction ledger, and calculate a total. Or it can update the number whenever another transaction arrives. Both approaches produce a result derived from source data, but they take different kinds of input, update at different times, and need different recovery paths.

This note builds a shared model for **batch**, **stream**, and composing multiple data stores. We will follow the same transactions through both calculation styles, then see why systems often keep additional indexes, caches, aggregates, or search models. The goal is not to choose a technology by its label. The goal is to know which data is the source, which data is derived, where a calculation can be rerun, and what each boundary must preserve.

If you need a refresher on transactions and call boundaries, read [ACID](/en/notes/database/acid/) and [service communication](/en/notes/network/api-communication/). The notes on [work queues, batch DAGs, and coordination](/en/notes/system-design/work-queues-batch-dags-and-coordination/), [stream processing frameworks and event processing](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/), and [replay and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) provide more background. This note focuses on data models and integration boundaries; it does not teach the API of a particular engine.

## 1. Start with a question we can calculate

Suppose the store wants net revenue for October 11. In this example, each ledger row already has a signed amount: a sale is positive and a refund is negative. We will set aside taxes, fees, currency conversion, and accounting rules so we can focus on the aggregation.

| Transaction ID | Business date | Type | Amount |
| --- | --- | --- | ---: |
| e-101 | Oct 11 | Sale | +100 |
| e-102 | Oct 11 | Sale | +80 |
| e-103 | Oct 11 | Refund | -40 |

The desired result is `100 + 80 - 40 = 140`. We can calculate it from all recorded rows or maintain it as each row arrives. The difference is how the system knows whether the input is complete and how it corrects the result when history changes.

## 2. A bounded input is different from an ongoing input

A **batch** receives a finite input set with a known endpoint, such as yesterday’s transaction file. A job can read the whole set, calculate a result, write it, and finish. We can run the job again over the same input to reproduce its output.

A **stream** has no fixed endpoint. New transactions may arrive a second from now, tomorrow, or years from now. A processor must keep reading and maintain enough state to handle new data without holding the entire input in memory.

Batch often divides an ongoing source into fixed-size intervals, such as processing each day’s data at the end of the day. A change in the input then appears in the output only after that batch window finishes; running hourly or more often reduces delay but increases scheduling and repeated work. Some calculations also have to read a whole window before they can emit output: in a global sort, the record with the smallest key may be the last input record, so the system cannot know what to emit first until it has read the input.

An ongoing input also changes failure recovery. A batch that runs for a few minutes can restart from the beginning; a stream that has processed for years cannot practically replay all its input after every failure. The processor needs a checkpoint or snapshot tied to an input position so it can return to a known point, while retaining enough of the log to restore missing state. The [frameworks, state, and checkpoints](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/) note explains recovery time and the limits of external side effects.

“Finite” describes the scope of one computation, not a small size. A batch can be very large. “Ongoing” does not mean an individual event never ends; it means the system cannot rely on reaching the end of the complete source.

## 3. A batch often computes a new output from existing data

A batch processor reads its input set, applies a transformation, and writes an output set. To make a run explainable and repeatable, treat its input as immutable for that run, record the transformation, and create a separate output instead of mixing it with source data. For the revenue example, the job reads the October 11 rows and groups them by business date. If the ledger is complete and the calculation is correct, it produces a total of 140.

Because the input is finite, batch can reprocess history. If the rule changes from “total by day” to “total by day and product,” we can write a new transformation and run it over historical data to create another derived table. This is useful when fixing logic or when a product needs a new view of the data.

Recomputation is easier to make safe when each run treats its input as immutable and writes a new output version. If validation finds a bad result, we can keep the version currently being served, rerun with corrected logic, compare the two outputs, and move consumers only after the new one is valid. Some object stores and table formats let us read an earlier version at a past point in time; rolling code back cannot undo an email, payment, or direct write that a job already sent outside itself. Versioned outputs and fewer irreversible side effects make recovery from a bug safer.

In return, batch often withholds its result until the whole job finishes. If the input changes by even one byte, a full recomputation may need to read the entire dataset again. This differs from an incremental update, where a processor applies only the new change to existing state. The choice depends on acceptable latency, the cost of retaining history/state, and the need to rebuild a result; scheduler and disk-spill details are covered in [work queues and batch DAGs](/en/notes/system-design/work-queues-batch-dags-and-coordination/).

Batch is not automatically faster, cheaper, or more correct. It may take time to produce a result, consume substantial resources for a period, and require enough data to rerun. The note on [work queues, batch DAGs, and coordination](/en/notes/system-design/work-queues-batch-dags-and-coordination/) goes deeper into job decomposition, dependencies, and scheduling.

## 4. A stream updates state as data arrives

A stream processor treats each transaction row as a change to apply to managed state. For daily revenue, state might be one value per business date:

| Arriving event | Previous state | Update | New state |
| --- | ---: | ---: | ---: |
| e-101: +100 | 0 | 0 + 100 | 100 |
| e-102: +80 | 100 | 100 + 80 | 180 |
| e-103: -40 | 180 | 180 - 40 | 140 |

A user might read 180 before the refund arrives and see 140 afterward. The processor does not wait to learn that “the last event has arrived,” because the source has no final endpoint. It maintains state that can be updated, recovered, and queried.

Lower latency means we must understand where state lives, how checkpoints correspond to input positions, and whether an update is safe when an event is replayed. The note on [choosing a stream processing framework](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/) has examples of stateful operators, checkpointing, and recovery; here we use them only to identify correctness boundaries.

## 5. Both approaches can apply the same transformation

Conceptually, the revenue calculation adds transaction amounts by business date. Batch applies it to the complete finite set. Stream applies a corresponding update step whenever a new row appears.

We should expect the same result only when the corresponding inputs, transaction definitions, ordering or commutativity rules, duplicate handling, and correction semantics line up. “The formula is the same” is not enough if batch ignores refunds while stream includes them, or if the two calculations group by different notions of date.

Simple addition may not depend on order if each amount is added exactly once. Many other calculations do: choosing the latest state, calculating a balance after each state transition, joining a transaction to an exchange rate, or triggering an external side effect. For those, order, time, and reference history are part of the meaning.

## 6. Recalculation and incremental updates serve different needs

**Recomputation** starts from retained historical data and builds a result again. It is useful when changing a rule, recreating a projection, or independently checking the current result.

An **incremental update** takes existing state and applies only new changes. It avoids rescanning all history for every event, which can produce results sooner. In return, the system depends on prior state and needs a recovery path if state and input progress drift apart.

The two approaches often complement each other. A batch can build initial state from a snapshot; a stream can keep applying changes after that snapshot. Or a stream can provide fresh numbers while a batch periodically recomputes them to check and repair a projection. We must specify which log position matches the snapshot: a gap can lose a change; an overlap can apply it twice unless there is a deduplication rule.

## 7. History determines whether we can rebuild a result

To rerun a calculation, we need the required data and a way to interpret it. A current snapshot tells us the state at one point in time, but not necessarily the sequence of changes that produced it. A historical log may allow replay, but only while the log is retained and contains enough information to reproduce the calculation.

If a new requirement needs data older than the log retention window, we need an archive, a suitable baseline snapshot, or another historical source. If a calculation depends on a value that changes over time, such as an exchange rate, reproducing an old result requires the value used at the time. Using today’s rate produces a different result even when the transaction itself is unchanged.

Therefore, “we have replay” does not mean “we can rebuild everything.” Ask which inputs still exist, where the log begins, which point the snapshot represents, and whether the calculation depends on time-varying external data.

## 8. A late event can change a past day

Suppose the +100 and +80 sales have arrived in the morning. The processor shows 180. The next morning it receives a -40 refund whose business date is still October 11. If we group by processing date, the processor adds -40 to the next day and misreports October 11. If we group by business date, it changes the older bucket from 180 to 140.

That is why a stream needs to distinguish **when an event took effect** from **when the processor received it**. The policy for keeping windows open, emitting provisional results, updating old results, or rejecting very late data depends on the problem. The note on [choosing a stream processing framework](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/) has a session-window example; event-time rules must be defined for the workload and engine.

A batch run after the source has received all rows may naturally include the refund. But if “all rows” is only an assumption based on a cutoff time, the batch may also need to run again when late data arrives. Batch does not remove the concept of late data; it just has a finite run boundary set by an operator or schedule.

## 9. A derived dataset is calculated for a particular use

A **derived dataset** is data produced from one or more inputs to answer a question or support a particular access pattern. Integration can read inputs, transform, join, filter, and aggregate them, train or evaluate a model, and write the result where it will be consumed. Example outputs include a search index, a profile cache, a revenue aggregate, a recommendation list, and a predictive model.

Derived data does not become the source of truth just because it is fast to query. The system needs to know which source produced it, which transformation was applied, how fresh it is, and how to rebuild it. If the transformation changes, we must decide whether to update incrementally, build a new generation and switch readers over, or recalculate everything. When restructuring the data model, we can keep the old and new views side by side, move a small group of users first, and increase the share gradually. Keeping a rollback path reduces risk, but costs resources and requires updating both views during the transition.

An application may keep several derived datasets for the same source because different questions need different structures. A relational database may fit key-based queries and transactions; a search index may fit text search; a cache may serve common queries. These are specialized views, not necessarily independent copies that can be edited separately.


Batch output still has to reach a serving system such as a database, key-value store, or search index. One network request per record from many workers can be slow and overload the system serving queries. If a job dies partway through, external readers may already see some output; a retry can create duplicates. Use a versioned generation and an explicit publication rule. A new generation can be bulk-loaded, or a stream can buffer output so consumers read at a rate they can handle; the stream does not hide partial data by itself. Consumers should switch generations only after receiving a completion marker and validating the output. See [work queues and batch DAGs](/en/notes/system-design/work-queues-batch-dags-and-coordination/).

## 10. A database already derives some data internally

When we create a secondary index, the database reads existing data to build it and then maintains the index as the table changes. Conceptually, it is building a view from underlying data and keeping that view aligned with new changes. Materialized views and caches also move some work to the write path to reduce work when reading.

For a large table, one scan is not enough if transactions keep writing while the index is built. The database starts from a consistent snapshot, selects the indexed values, sorts them, and builds the index structure. It must retain writes that happen after the snapshot, apply those changes after the scan, and then maintain the index alongside new writes. Holding a lock long enough can block writes; allowing writes to continue requires a precise starting point and a catch-up path with no gap. This is the same shape as bootstrapping a replica or CDC: build a baseline at a known position, then continue from the change log. Locking and implementation details depend on the database.

Typical examples include secondary indexes, materialized views, replication logs that keep copies up to date, and full-text indexes for keyword search. They create or maintain representations for particular access patterns.

This also shows two different meanings of “simple.” Unix offers a thin abstraction—files and pipes as byte sequences—so programmers compose lower-level tools. A relational database can be simpler for a data question because a short declarative query uses powerful infrastructure such as a query optimizer, indexes, joins, concurrency control, and replication. NoSQL can be viewed as choosing some more Unix-like low-level abstractions for distributed workloads. No abstraction level is always simpler for every person and system.

An integrated database can package transactions, indexes, recovery, and query planning in one product. When its data model and workload fit, an integrated system usually has fewer components to operate. We do not need to split every index into its own service to prove that an architecture can scale.

If a product does not serve a particular access pattern well, we can maintain an additional specialized system. Then work that used to live inside one database is split among pipelines, processors, and other stores. The team must manage synchronization boundaries, schemas, ownership, lag, and recovery.

## 11. Composing systems can unify the read path

A **federated query** presents several data sources through one query interface. Users can combine data from different storage engines without writing separate calls to every source for every query. A polystore can keep each data type in a suitable system and provide a higher-level language for combined reads; an application that needs a specialized model can still access its storage engine directly. The trade-off is that the federation layer must map data models and query semantics across systems, which makes its implementation more complex than the interface suggests.

A shared read interface does not automatically solve updates. It may map data models and execute a query across sources, but when a transaction must update a database, search index, and cache, we still need to ensure each destination receives the right change. Unified querying and synchronized writes are separate problems.

The book illustrates this with two physically separate sources: visit events read from JSON files and a device table read from PostgreSQL over JDBC. Spark can put both into one plan and join them by device type and version while the data remains in two stores. This unifies the read path; it is not one coordinated write transaction across both stores.

A related option is an **external table**: BigQuery stores table metadata while querying data in Cloud Storage without first loading it into a native table. Users still need access to both the table and its source data; external-data queries may be slower, and changes to the source during a query are not guaranteed to be consistent in the same way as a native table. If a workload needs repeatable low-latency reads, materializing a copy may help, but freshness, refresh, and synchronization failures then move to the write path in §12.


## 12. Composing systems can also distribute the write path

**Unbundling** separates storage and processing capabilities into specialized components that can work together. It is useful when no single data model or storage format serves every access pattern well. For example, a primary database keeps transactional data; a change stream carries updates to a search index; a processor updates read metrics; and a cache holds a projection for a particular query path.

The benefit is that each system can focus on the workload it serves well, and teams can develop some components more independently. The cost is that the application must coordinate data flow among components, observe them, and handle divergence when one component stops or falls behind.

Synchronous writes through a distributed transaction across different products are harder than a transaction inside one system. Transaction contracts, network failures, and deployment lifecycles may differ. For that reason, an event log with idempotent consumers is often a more practical integration approach: a producer records a durable event, a slow consumer can catch up later, and other systems do not have to wait for every participant to finish at once.

## 13. An event log contains some failures, but does not remove synchronization

If a search index pauses, a log can retain changes for it to read after recovery. The primary database and other consumers may continue within their own contracts. This is a form of component-level fault containment that is difficult to get when every system is called synchronously.

But a consumer still needs to receive every required change, preserve necessary ordering, and prevent retry from applying an update twice. The team needs to monitor lag, know how long the log retains data, and have a process for rebuilding a damaged index. Async does not remove data dependencies; it moves them from call timing to history, schema, progress, and recovery.

A log also creates organizational loose coupling: a source team can publish a change contract while teams maintaining an index or analytics view deploy, upgrade, and recover on their own schedule. That independence exists only when the contract, ordering, retention, and ownership are explicit. A durable ordered log is a useful synchronization interface, but it does not turn several stores into one atomic transaction.

The systems can still diverge even when both writes report success. Suppose two clients change `X`: client A wants `X = A`, and client B wants `X = B`. The database receives A and then B, so it ends at B. The search index receives B and then A, so it ends at A. Both stores accepted their writes, but they represent different results because they saw updates in a different order.

```text
Database:     X = A  →  X = B   → final value B
Search index: X = B  →  X = A   → final value A
```

This is a race between two write paths, not just “a stale index.” A write may also fail in one system after the other has committed; no single transaction automatically rolls both systems back. Convergence requires an authoritative source, an update order that every consumer follows, retry/idempotency rules, and a way to detect or rebuild a store that has drifted. CDC and a change log can provide an ordered path, but updates remain asynchronous, so a view can temporarily be stale.

The note on [outbox, CDC, and publication](/en/notes/messaging/outbox-cdc-and-event-publication/) covers database change capture and publication. [Message delivery, ordering, and processing](/en/notes/messaging/message-delivery-ordering-and-processing/) explains why receiving a message and completing its effect are separate boundaries.

Figure 12-5 in DDIA shows a different synchronization path: the database writes once, and CDC emits committed changes in the source’s order to a log; the search index, analytics system, or warehouse reads that same change path to update its own view. The application no longer has to make two independent writes that can complete in the opposite order. The tradeoff is that views catch up after commit; they do not commit atomically with the database. If a consumer stops, the log must retain enough changes for it to resume. If its baseline and log position do not align, it can miss or reapply a change.

DDIA places this way of maintaining views beside distributed transactions. Both aim to keep representations from contradicting one another, but they use different mechanisms: a distributed transaction coordinates one atomic commit among participants; log-based derivation lets each consumer recalculate through a deterministic transformation and idempotent operations. The second approach allows components to recover independently, but read models update asynchronously, so a user may not yet see a change they just wrote. A transaction can provide more synchronous results within its participant set, at the cost of coordination and a shared protocol. DDIA describes XA as limited in fault tolerance and performance; that is the authors’ architectural assessment in the book’s context, not a theorem that every distributed transaction is impossible.

So “eventual consistency is something everyone must accept” is not a sufficient contract. If users need read-your-own-writes, state how the system provides it—for example, read from the write source while a view catches up or wait until a consumer confirms the required position—along with the time limit and behavior when that limit is exceeded.

For a source with one leader, commit order can serve as the common order for projections. A distributed source that accepts writes on multiple nodes needs a separate merge/conflict rule; consumers cannot assume one global order. The [outbox and CDC](/en/notes/messaging/outbox-cdc-and-event-publication/) note explains snapshots, CDC offsets, and the limits of compacted history.

This delay also affects the person who just made a write: the application can append an event successfully and still fail to find its own change in a search index or read model immediately afterward. To guarantee read-your-own-writes, a system can return data from the write source, wait for the view to acknowledge the event, or update the view synchronously. The latter approaches require waiting or a transaction across components and are often not worth the added complexity; many systems accept a measurable period before the view catches up.

Event sourcing can reduce some multi-object writes by describing a whole action in one event and appending that event as one write. If the event and derived state are partitioned together, a sequential consumer can apply events in order. When an action spans state on several shards, that benefit is no longer free: the system needs cross-shard coordination or a multi-step process with recovery.

## 14. Not every workload needs unbundling

Every extra component has configuration, versioning, alerts, access control, operational ownership, and failure modes. An integrated database may run a familiar workload with more predictable performance than a system composed from several services and custom code.

If one product meets requirements for queries, writes, latency, and reliability, it is usually a sensible starting point. Composition becomes useful when requirements genuinely differ enough that one storage engine cannot serve them well, or when workload and team boundaries create a concrete benefit from separating components.

Do not split things just because “microservices,” “real-time,” or “event-driven” sounds like the right label. Compare the value of specialized workloads with operational cost, schema-change complexity, and the effort needed to keep derived datasets aligned with their source.

Unbundling is not a claim that a collection of services is always a better replacement for a database. A database remains useful for durable state, transactions, and queries; a search engine, warehouse, or other model can serve a specialized workload. Compose several tools when one product does not meet important requirements. Without that need, extra connectors, schemas, and infrastructure may be premature optimization. The goal is to serve a broader range of workloads, not to reimplement every feature of an integrated database.

## 15. The write path and read path are parts of one journey

The **write path** is the work data goes through before it is ready to query: receiving changes, transforming and joining data, aggregating it, and updating an index or view. The **read path** is the work performed when a user asks a question: querying the prepared dataset, filtering results, and constructing a response.

An index adds work to the write path because entries must be added or removed when a document changes, but it lets the read path avoid scanning every document. A cache for common queries also moves work to the time data changes so some queries can be answered more quickly.

Figure 13-1 in DDIA illustrates a full-text search index. When a document changes, the application server sends its new version through linguistic analysis; that step extracts terms and writes them to the index. On the read path, a query executor analyzes the query, fetches the posting list for each term, and combines the lists. If a query requires `blue AND fox`, the result contains documents present in both lists; if two words are alternatives such as `car OR automobile`, their lists are combined. This is an illustrative search flow, not a particular structure required by every engine.

Without an index, a query may need to scan every document, like `grep`; writes are lighter, but reads become expensive as the corpus grows. We could precompute every possible query result so reads only look up an answer, but the number of term combinations can grow rapidly and the set of real queries is not bounded. A middle ground is to cache or materialize a fixed set of common queries, while serving less common queries through the index. When a document arrives, the system must update the index and any cached results it affects. Indexes, caches, and materialized views are therefore different places to put the boundary between prepared work and work done only when requested.

Updating an index as data changes is a form of **eager evaluation** of derived state; running the search when a user asks is **lazy evaluation**. Eager work makes each write more expensive, even before anyone reads the result. Lazy work makes the query slower, but computes only what someone actually requested. A design chooses a balance based on update frequency, query shape, freshness needs, and available capacity.

We cannot push all work to either side. Precomputing every possible result would make write and storage costs explode; preparing nothing could force a query to scan too much data. The design chooses a boundary based on write frequency, query shape, freshness needs, and available capacity.

When a batch creates derived data for queries, it moves some work from read time to write/publication time. One request per row from many workers can overload the write path, and consumers may see an incomplete generation. Load in bulk or through a buffer, and publish only after the output set is complete. The note on [batch coordination and publication](/en/notes/system-design/work-queues-batch-dags-and-coordination/) explains that boundary.

## 16. Dataflow treats the application as connected transformations

In a dataflow view, each component receives data or a state change, applies a transformation, and emits new data. A search index, cache, or aggregate is the result of a derivation chain. What matters is knowing which inputs an output depends on and how a source change travels through the chain. A database remains useful for durable state, transaction control, and queries; application code running outside it can react to a change and update other derived systems. Instead of only polling state to ask whether anything changed, a consumer can receive a stream of changes and maintain its own view.
Think of a spreadsheet: one cell contains a formula, so changing an input recalculates the cells that depend on it. Applications have similar derivations. A secondary index selects fields and orders them by key; a full-text index tokenizes and normalizes language before building a lookup structure; an ML model derives features from training data; a cache holds the fields a user interface needs. When a source changes, the system must identify which results depend on it and update them. Like Unix programs connected by pipes, operators can compose into a larger dataflow; each block does one job and emits output for the next. The difference is that a data pipeline must make changes durable, preserve the required order, and recover when an operator fails.


Across an organization, batch, stream, and ETL pipelines can look like one “large database” composed of many systems. Each operator transforms input into output for another step. This view helps us trace data dependencies; it does not erase differences among storage engines, schemas, owning teams, or operational tools.

A database can package common derivations such as indexes, triggers, or stored procedures. But transformations tied to a programming language, user interactions, ML libraries, or external services often need application code. The design question is where that function should run and who owns it: inside a database transaction, in a processor, or in the application. Running arbitrary application code inside a database can complicate dependencies, versioning, deployment, monitoring, and network integration; database-side logic can still fit when it needs a local transaction and is managed deliberately.

The “The Future” section of *Building Microservices* gives another example of this idea: order counts are business events; response times, errors, and CPU use are operational events. If each event states what happened and when, systems can put them through a shared collection and analysis path, then route the data to near-real-time dashboards, batch analysis, or log search. Sharing transport does not make the events have the same business meaning, access policy, or retention period. Riemann and Suro are examples from the book’s publication period, not current product recommendations.

The proposal addresses a delay between where data is stored and where a decision is needed. In the book’s example, business metrics may sit in a separate analytics system or warehouse, so some people see them only a day or more later; operational metrics are often already available in near real time. When teams can release several times a day and want to shorten the time from code to production, late business data makes it harder to judge a change in time. A shared path for timestamped events can speed up reporting, but each event type still needs an appropriate schema, audience, and retention policy. (*Building Microservices*, Chapter 8, p.166.)

A database is often used as state that can be read and changed synchronously. To learn that state has changed, another component may poll or receive a notification. Dataflow makes the change an input that consumers can process instead of requiring every consumer to keep asking whether anything new has happened.

This model resembles calculations in a spreadsheet, but distributed systems must also handle failures, durable storage, ordering, and components written by different teams. Drawing arrows between services is not enough; we need to specify data, contracts, and recovery at every boundary.

## 17. Distinguish data ownership from view maintenance

The primary data source owns business meaning and changes. A search index or analytics table is usually a view maintained by a consumer for a particular read pattern. If the consumer loses data, we need to know which source can rebuild it rather than manually editing the projection as if it were a second source of truth.

Several copies can exist with different freshness. A dashboard reading a projection may be a few minutes behind the transactional database. The contract should say how much lag is acceptable, what readers see while a projection is behind, and how we detect a stuck consumer.

The note on [event-driven topology and data ownership](/en/notes/messaging/event-driven-topologies-and-data-ownership/) complements this one: a useful dataflow needs owners for the source, consumers, and schemas, not just a broker in the middle.

## 18. Calculate the same revenue with batch

Assume the finalized October 11 ledger contains e-101, e-102, and e-103, each with a stable ID, business date, and signed amount. The batch filters for October 11, groups rows by date, and adds the amounts: 100 + 80 - 40 = 140.

The output can be one row: October 11, net revenue 140. If we discover a missing refund tomorrow, we add an adjustment to the source and rerun the affected day or range. The new output replaces the old one through an explicit publication process; readers should not see a mixture of old and new output.

Batch can reproduce the result because the input set is complete and the transformation and output-writing rules are known. If one of those changes without being recorded, two runs can differ and the reason may be unclear.

## 19. Calculate the same revenue with a stream

The processor starts with October 11 state at 0. When e-101 arrives, state becomes 100; after e-102, it becomes 180; after e-103, it becomes 140. A consumer can write state after each step so a dashboard can read a provisional result.

For safe restart, the system must coordinate state with the position processed in the source. If state 180 is saved but input progress is not, e-102 may be received again; if input progress advances past e-102 but state is not saved, the increase of 80 may be lost. A framework may provide checkpointing within its scope, but an external system call still needs its own contract.

If the processor receives a refund for an older date, it must update that older bucket. If an event can arrive twice, a plain addition will add it twice. The consumer needs a stable ID and a suitable deduplication rule or idempotent update.

## 20. A changed condition exposes a hidden assumption

In the basic example, the stream receives each event once and in the order shown. Now suppose e-103 is delivered again after a consumer restart. If the processor adds -40 again, the total becomes 100 instead of 140. “Add the amount” was not a complete rule; we also needed to know whether e-103 had already been applied.

Another change: the refund arrives days later, after the archive has removed history and the state store is damaged. The current processor may not be able to reconstruct the exact total without a suitable snapshot or complete transaction source. Low latency while the system was running does not make up for a missing recovery path.

The answer depends on the source and policy: if the log or archive still has enough history, we can replay or rebuild with batch; if the only remaining state is wrong and the required inputs are gone, we need another source for reconciliation. Retention is therefore part of the ability to correct errors, not just a storage-cost decision.

## 21. Batch and stream can live in one architecture

A system can process new events continuously for freshness, then run a batch over historical data to rebuild or check a derived view. To use one engine for both modes, the system needs to replay history through that processor, handle failures so the recovered output is equivalent to a fault-free run within its declared guarantee, and define windows by event time. Current processing time has no meaning when replaying old data. The exact mechanism depends on the engine and sink; this is not a default end-to-end guarantee.

To compare results, we need the same event definitions, transformation, event-time policy, and failure handling. If replay uses processing time instead of event time, historical data may be grouped differently. If a failed task has written partial output, a retry must isolate or discard that partial result before publishing, or the output may contain both gaps and duplicates. If new events use a new schema rule while replay uses new code over old records, the output should be checked as a data migration.

Architectures that used separate paths for recalculation and incremental updates can end up maintaining two implementations of the same logic. Sharing a processor or transformation definition can reduce that drift, but historical input, state, event time, and repeatable output still need to be handled. An architecture label does not replace those conditions.

DDIA calls one earlier proposal the **Lambda architecture**: keep a batch path for recalculating history and a stream path for new events. The two paths can implement the same business rule differently, so their results may drift over time. **Kappa architecture** is a name sometimes used for running historical replay and new data through the same stream system. This chapter identifies three concrete capabilities needed: replay history through the same processor; discard partial output from a failed run so retry matches a fault-free run within the stated boundary; and use event time so old data is not assigned to windows based on the machine’s current clock. The architecture names summarize an organization of the work; they do not provide these guarantees by themselves.

## 22. A checklist for choosing a useful boundary

Before adding a batch job, stream processor, or second data store, answer these questions:

- How fresh must the result be: seconds, minutes, or a report after a cutoff?
- Which source owns the data, and is enough history available to correct or rebuild a view?
- Can the result be updated incrementally, or does a correct calculation need the full input?
- How will duplicate, late, out-of-order, or corrected events be handled?
- Can state, checkpoint, offset, and output be recovered consistently?
- Which workload does a new system serve that the current database cannot serve well?
- Who owns schema, freshness, lag, access, replay, and operations when a consumer stops?

If we cannot answer the history and recovery questions, we should not start by promising real-time numbers. First define how we will detect and repair a wrong result.

## 23. Check yourself: a transaction is recorded late

The dashboard shows 180 for October 11. A -40 refund arrives the next morning, but its business date is still October 11. What must the system do to make the final number correct, and what determines whether it can repair the result after a failure?

**Answer:** The processor must associate the event with its business date rather than its arrival date, then update the October 11 bucket from 180 to 140. It must prevent retry from applying the same event again. During recovery, the result can be rebuilt from a log/archive or a snapshot that matches an input position. If the history has expired and state is damaged, the earlier low latency is not enough to recover the result; another source is needed for reconciliation.

## 24. In summary: design around the source, calculation, and recovery path

Batch calculates over finite input and is often convenient for reprocessing history. A stream maintains state while input continues to arrive, trading for earlier results while requiring clear rules for state, order, duplicates, late data, and recovery.

Both can produce derived datasets. Multiple specialized stores can support different access patterns, but composition exposes synchronization, schema, ownership, and operational boundaries that an integrated database handled internally. Split systems only when the workload calls for it and the team knows how each view will be built, updated, monitored, and repaired.

## Sources and scope

- *Data Engineering Design Patterns*, Chapter 5, PDF pp. 303–305: Spark example reads JSON and PostgreSQL JDBC, plus an external table over GCS. The printed code is clipped, so the note keeps only the visible data flow.
- Apache Spark 4.3.0, [`DataFrame.explain`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.explain.html), for the current API referenced in the aggregation note.
- Google Cloud, [external tables on Cloud Storage](https://docs.cloud.google.com/bigquery/docs/external-data-cloud-storage) and [external tables overview](https://docs.cloud.google.com/bigquery/docs/external-tables): external reads, access requirements, and consistency/performance limits.

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 11, “Batch Processing,” PDF pp. 475–510: batch model, derived inputs and outputs, and serving derived data. Details on MapReduce, DAGs, shuffle, and job coordination are covered in [work queues, batch DAGs, and coordination](/en/notes/system-design/work-queues-batch-dags-and-coordination/).
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 12, “Stream Processing,” PDF pp. 511–562: streams, messaging, databases/change streams, and stateful processing. R0511 supports the bounded-input boundary in §2; R0519 pp.524–526 supports replay, event logs, and races among derived views in §13. Broker, CDC, event-time, join, checkpoint, and delivery details link to specialized notes in the Messaging topic.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems,” PDF pp. 563–584: pp.563–566 introduce data integration, source-of-record ordering, derived data versus distributed transactions, and freshness; pp.568–570 explain derived-state maintenance, reprocessing, gradual migrations, batch/stream unification, and the opening of database unbundling. The note’s existing scope continues through p.584 for dataflow and read/write paths. Client updates, queries as events, and multishard queries connect to [request-response and event integration](/en/notes/messaging/request-response-and-event-integration/), which explains communication boundaries and read-model freshness in more depth.
- *Building Microservices*, Chapter 8, “Monitoring,” “The Future,” PDF p. 186: business and operational metrics can be treated as timestamped events and sent through a shared collection, analysis, and routing pipeline. Riemann and Suro are retained only as historical examples from the book.
- Example scope: the transaction rows and amounts are illustrative. They do not describe accounting rules, a transaction engine, or guarantees of a specific product.
