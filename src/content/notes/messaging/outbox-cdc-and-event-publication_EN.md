---
title: "CDC and Outbox: From Rows to Business Events"
category: "Messaging"
tags: ["messaging", "cdc", "outbox", "event-driven", "data-contracts"]
description: "Trace data from a source database to Kafka to distinguish snapshots, CDC, outbox records, and business events; understand capture choices, bootstrap, schema evolution, and data ownership."
updated: 2026-11-07
translationKey: "messaging/outbox-cdc-and-event-publication"
draft: false
---

A customer changes a delivery address. In the database, that may be one `UPDATE customers`. But the warehouse, customer support, and reporting systems may need to know **what happened**, when it happened, and which data they are allowed to rely on.

A connector can observe that a row changed. That does not answer the business question: was this a new delivery address, a data correction, or a change to an internal field that consumers should never see? This note follows the path from a database change to a published event, then separates what CDC can do from what the data owner must decide.

## 1. A changed row is not automatically a business event

Suppose customer row `c-17` changes from `District 1` to `District 5`. **Change-data capture (CDC)** can record that a row in `customers` was updated. Depending on the database, connector, and configuration, it may include the operation and some before-and-after values.

But a row change does not explain why the value changed. It may come from checkout, an admin page, a data-fix script, or a synchronization job. If every row change is sent unchanged to every consumer, the application’s internal schema and table layout have effectively become a public API.

A **business event** states something the domain owner intends to publish, such as `CustomerShippingAddressChanged`. The producer chooses its name, fields, time, identity, and publication conditions. CDC can transport a change; it cannot infer business meaning that was never recorded.

| Observed data | Question still to answer |
| --- | --- |
| `customers.address` changed | Which address: delivery, billing, or contact? |
| A row was updated | Do consumers need every edit or only the latest state? |
| A column was removed or changed type | Is that database change compatible with the event contract? |
| A connector emitted a record | Was the record selected as public data with a stable schema? |

## 2. Data liberation removes point-to-point dependencies

In an existing system, several applications may query the same database directly. Every new connection adds another system that must understand the internal schema; a table change can force updates in many consumers. **Data liberation** publishes useful cross-domain datasets to streams so other systems can receive data without querying the implementation database directly.

~~~mermaid
flowchart LR
    DB[Source database / system of record]
    CAP[Snapshot + query, CDC log, or outbox]
    MAP[Choose meaning and map to an event contract]
    BUS[Event broker / topic]
    CON[Consumers and derived views]
    SINK[Sink back to an existing system if needed]
    DB --> CAP --> MAP --> BUS --> CON
    BUS --> SINK
~~~

During a migration, the old database is often still the **system of record**: the place where users or applications first write the authoritative state. The broker becomes a shared source for enrolled consumers, but only if the stream is maintained completely, has an owner, and follows a clear contract. Do not claim that every broker immediately replaces the source database.

In the chapter’s ideal model, an application publishes changes to a stream first, then the application and other consumers build their state from that same stream. If the stream preserves every required change and each participant applies them in the same order, a table materialized from it can match the source; because propagation takes time, that match is usually eventual consistency rather than immediate synchronization. Figure 4-3 illustrates publishing before materialization; Figure 4-4 shows applications building their views from the shared stream.

That model assumes the source system can read the stream to recover its state. An existing system may be difficult to change because few developers understand it, rewriting its workflow is expensive, or modifications carry unexpected risk. In that case, a one-way stream from the database is a practical migration step: the database retains write authority and remains the system of record; the stream is a shared copy that trails the source and needs reconciliation. Exporting data does not automatically make the broker authoritative or make the source application event-driven.

## 3. Define the contract before choosing a connector

Before choosing queries, log-based CDC, or an outbox, decide **which truth consumers need**. A contract usually answers: who owns the event, which entity it concerns, whether it describes something that happened or the latest state, which fields are public, how versions evolve, and what a consumer should do when an entity is deleted. Because a stream becomes a data interface between teams, the book recommends a shared format, an explicit evolvable schema, and basic data-quality guarantees; do not make each consumer guess the structure or how to validate it. The [messages, commands, and events](/en/notes/messaging/messages-commands-events-and-contracts/) and [event encoding and schema](/en/notes/messaging/event-contracts-schemas-and-meaning/) notes explain these schema principles in more depth.

Time also has several meanings. `occurred_at` may be when a business action happened; `captured_at` is when the capture mechanism read it; `published_at` is when a publisher sent the record. They can differ. Using publication time as if it were business time makes a delayed connector’s old data look new.

For a data-liberation stream, the book recommends ordering records by a change timestamp and placing the source row’s latest `updated_at` in the event header, so the stream timestamp reflects when the change was recorded rather than whether the publisher emitted it quickly or slowly. Use this only after confirming what the source timestamp means and how it is maintained; `updated_at` usually records when a row changed, not every business action. Keep `occurred_at`, `captured_at`, and `published_at` separate when they answer different questions.

When a source stores only `updated_at`, two quick edits may collapse into one final state; a maintenance edit may not deserve a business event at all. Therefore, timestamp order on rows is not automatically the order of every action in the workflow.

## 4. Three capture patterns serve different sources

The book focuses on three main ways to extract data from a state store: queries, log-based CDC, and an outbox. Some databases also maintain a change-data table; triggers can supplement those patterns in a system that is harder to change.

| Pattern | Source of records | Strength | Cost or blind spot |
| --- | --- | --- | --- |
| Query-based | Snapshot and queries for changed rows | Works with many data stores; queries can filter or join data intentionally | Polling loads the source; hard deletes often disappear from results; multiple edits may collapse into the final state |
| Log-based CDC | The database’s transaction/change log | Changes can arrive near commit time; inserts, updates, and deletes may be visible; fewer recurring table scans | Requires a suitable database log and connector; can expose internal schema; needs checkpoint, bootstrap, and log-capacity management |
| Outbox or queue table | The application writes selected events to a database table | The application chooses the event and public payload; an outbox can commit with the business change | Requires application/database integration; adds write/read load; queue cleanup and publication still need design |
| Built-in change-data table | The database records row changes in a tracking table | A connector can query changes without reading the transaction log directly | Usually remains row-level data; check delete handling, retention, and read load |
| Trigger | Database logic that writes changes to a capture table | Can write in the same transaction as the source operation; useful for some existing systems | Runs on the write path; many triggers are difficult to change and scale; schema problems may be found only later |

A change-data table is not the same as an outbox, even though both may be tables. A change-data table usually records row changes seen by a capture mechanism; an outbox is written intentionally by the application for events the domain wants to publish. Similar storage shapes do not give the records the same meaning.

Their costs also land in different places. Query polling adds reads on the source; an outbox and a trigger add writes on the business path; log-based CDC avoids recurring table scans but needs room for the log and resources for the connector. Measure source read/write load, the delay from commit until a consumer receives a record, and how much log or queue data is retained. Throughput by itself does not show where the system is paying the cost.

An outbox may be almost negligible for a small, lightly loaded database, but it can become expensive when the source is large, many tables are captured, or the write path is already busy. Compare that cost with the operations needed to read and decode the database log. This is a system-specific decision, not a rule that an outbox is always cheaper or log CDC is free.

There is no universally best option. Ask which source can provide a trustworthy baseline, which changes must be preserved, how much latency is acceptable, who controls the schema, and which team owns the stream when it is wrong.

## 5. A query needs a baseline before incremental updates

Query-based capture often begins with a **bulk load**: read the existing dataset so a consumer or topic has a baseline. Only then does the capture mechanism read subsequent changes. If incremental querying starts without a baseline, a consumer might receive an update for an entity it has never seen.

A full read of a large dataset can be costly or take too long; measure against the actual data store and divide the snapshot into ranges if needed. New writes can happen while the snapshot is being taken, so the design must say which point in time the snapshot represents and where changes made during the scan will be included. Splitting a snapshot and CDC stream without a shared boundary can lose or duplicate changes.

Queries are useful when only a deliberate subset should be exported: a view or materialized view can hide internal fields, a join can produce a consumer-friendly shape, or a filter can select only eligible partners. Different queries can run at different polling intervals to meet freshness needs without running every expensive query equally often. Before creating the public view, review whether its omitted fields are truly out of scope: a clean boundary should not silently make the shared dataset incomplete, and a source model that entangles unrelated facts may need a deliberate refactor.

More frequent polling can reduce downstream delay, but it increases source load. Ensure one query has finished before another overlapping run can publish older rows over newer ones; a slower full scan may need a longer interval or a read replica, with the extra cost made explicit. The event stream is only as complete and current as its query and update schedule.

## 6. A timestamp or ID cursor must prove it cannot skip rows

A simple approach queries `updated_at > last_seen_time`. It depends on the source reliably updating that timestamp. If two rows have the same timestamp and the cursor stores only the timestamp, a strict `>` condition can skip one of them. If the clock or timestamp precision is insufficient, nearby updates can collide on the same boundary.

A cursor such as `(updated_at, primary_key)` handles ties between rows in one read by ordering on both fields. But it does not fix an incorrect `updated_at`, a transaction that writes first and commits later, or an update that fails to change the timestamp. Re-reading a small overlap window and applying idempotent upserts can reduce risk, but introduces duplicates and requires conflict rules.

Another option is `id > last_seen_id`. This can work well for immutable records or an outbox with increasing IDs. But “assigned a larger ID” does not always mean “committed later”: a transaction can obtain an ID and commit after a transaction that obtained a larger value. If a cursor advances past an uncommitted record, that record may appear behind the cursor. Verify how IDs and commits work in the source, or choose a log, overlap, or checkpoint strategy that is safe for it.

Incremental queries have other limits: hard deletes do not appear in the result; polling sees only selected times and may coalesce several edits; heavy queries can slow the database; a slow scan overlapping the next poll can race or overwrite newer state with older state. If a trustworthy cursor cannot be added, query-based capture may not fit.

A timestamp cursor also has a prerequisite that is easy to overlook: the source must expose an `updated_at` column, and every relevant update path must refresh it. An update that leaves the timestamp untouched can disappear from the next read. Query connectors also often run outside the application that owns the database, so a valid source-column change can break the external mapping or event schema. A hard delete needs a soft-delete flag, tombstone, or another capture mechanism if consumers must learn that the row disappeared. Polling exposes state at intervals; it is not a complete history of every state transition.

## 7. Log-based CDC needs a bootstrap, checkpoint, and room for the log

A transaction log records changes using the database’s own mechanism. A connector reads committed changes, saves its progress, and resumes from its checkpoint after a restart. Since it may reread the tail after a failure, downstream consumers should expect possible duplicate records and use stable identity where needed; see [the consumer idempotency note](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

Logs are rarely retained from the first day of a database. A connector therefore has to join an **initial snapshot** to a starting position in the log so that every change made while the snapshot runs belongs to one side of the boundary or is emitted afterward. The overlap/checkpoint must be defined; “finish the snapshot, then enable CDC” leaves a gap in which writes can disappear.

Log-based CDC can expose hard deletes and reduce repeated source scans, but it sees the structures the database records. If consumers receive normalized table changes unchanged, they must understand internal foreign keys and joins. A database schema change can also break an external pipeline even when the change is valid for the source application.

Not every database keeps a complete change log or has a ready-made connector to read it. Some systems expose change APIs as an abstraction—for example, MongoDB Change Streams or Couchbase’s internal replication protocol—so do not assume they behave exactly like a binlog or WAL. In the book’s description, Debezium is a popular choice for relational databases and can publish to Kafka or Pulsar; Maxwell is an example reader for MySQL and Kafka. These are the tool options described in the book’s edition, not a current support matrix; check the actual connector and version before choosing.

The book describes checkpointed log CDC as **at-least-once**: after a crash, a connector may reread from its last saved position. For a stream that updates entity state, duplicates are often acceptable if the consumer performs an idempotent upsert with a stable key. That does not mean a business event can safely be applied twice; consumers still need an event ID, deduplication, or a corresponding business rule.

## 8. PostgreSQL logical decoding shows that CDC needs more than a connector

In PostgreSQL, **logical decoding** reads changes from the WAL through a replication slot and an output plugin. The WAL is a physical log used for recovery; an output plugin renders changes in a format a consumer can read. **Logical decoding** is the change-decoding capability; **logical replication** is one way to use it to send data from a publisher to a subscriber.

When the snapshot is tied to the right log position, a connector can read a baseline and continue from that position. PostgreSQL can export a snapshot for a replication slot so a database read sees the state corresponding to the start of the change stream. This avoids a gap between “the table was scanned” and “WAL reading began.”

A replication slot retains WAL required by a slow or paused consumer. That allows the consumer to resume from its confirmed position, but creates an operational risk: an abandoned slot can retain WAL and catalog resources longer than expected. Monitor slot progress, disk usage, and connector health; dropping a slot that is still needed can leave no log from which to continue.

Logical decoding exposes the new row for INSERT and UPDATE by default; availability of old row data for UPDATE/DELETE depends on `REPLICA IDENTITY`. PostgreSQL 18 does not turn DDL into change events through logical decoding. A consumer therefore cannot assume the log fully describes an `ALTER TABLE` or every value before a delete.

The Debezium PostgreSQL connector uses logical decoding and replication slots to read changes. Its current documentation requires a distinct slot and publication for each connector, and warns that WAL can grow when the connector falls behind. These are PostgreSQL/Debezium details, not identical properties of every database or connector.

## 9. An outbox lets the application choose what it publishes

An outbox is different from declaring every row change an event. The application that owns the domain chooses when a change matters, which event name is accurate, which fields are safe to expose, and writes that event with its business change in one local transaction. CDC can read the outbox instead of publishing every internal table.

### Keep business transitions separate from broker calls

In *Microservices Patterns*, an aggregate knows when its state changes and can return the corresponding domain events to a service; `KitchenService` loads a `Ticket`, calls `accept()`, and then asks a publisher to publish the event. The book warns that if an aggregate calls the messaging API directly, the business model becomes coupled to infrastructure; the service is where a publisher dependency can live. Another example has the aggregate root record events in an internal list for the service to retrieve afterward. These are two Java implementation options, not a requirement to use a particular superclass or framework.

Applied to Go in this repository, the model remains plain data: the use case/service checks the transition, updates state, and creates event data when the fact is true; the repository writes state and the outbox in one local transaction, while a publisher/relay handles delivery. This preserves the business/transport boundary the book is aiming for and follows the rule against business methods in models. A publisher can also be constrained by aggregate/event type so one service cannot accidentally publish another domain’s event.

An outbox can be split by captured table or shared across changes. Either way, the business-table update and the outbox insert must commit in the same transaction; if only one side succeeds, database state and the event to be published diverge, sometimes in ways that are hard to detect and repair. This is deliberate but more invasive than log CDC: the application or database must change, so the source-owning team needs to participate. The database durably retains pending outbox rows until a relay moves them. A relay commonly reads the queue, publishes, and then deletes or marks a row processed. If the broker accepted an event but the relay dies before checkpointing or cleaning up the row, the next run may publish it again. The relay path is therefore commonly at-least-once; the exact guarantee depends on broker acknowledgement, connector, and cleanup behavior.

A primary key may change many times in quick succession, so outbox rows need a stable ordering identifier. Overwriting the previous row keeps only the latest state, but requires finding and changing that row, adds work, and loses intermediate changes that were never published. The book recommends an auto-incrementing ID assigned at insert time to order publication; it also recommends a `created_at` column to retain when the record was created at the source rather than replacing that time with the publisher’s send time. These fields answer different questions: the ID orders outbox reads, while the timestamp preserves source time for a scheduler that interleaves streams. Do not infer that an increasing ID creates a global order across all transactions or replaces per-entity ordering rules.

With PostgreSQL and Debezium, the Outbox Event Router is one way to turn an outbox row into a message: its default mapping uses event ID, aggregate type, aggregate ID, and payload to produce headers, topic, key, and value. Using the aggregate ID as the message key can help messages for one aggregate reach the same Kafka partition; it does not create a global order across all aggregates.

An outbox is commonly treated as insert-only. Debezium’s router expects outbox changes to be INSERT operations and filters out deletes of outbox rows. Therefore, deleting a row after publication is not the same as publishing a business “delete” event; queue cleanup must be separate from the meaning of the payload consumers read.

The details of the producer transaction, relay, broker acknowledgement, and crash windows are covered in [the dual-write and publication boundary note](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). The key distinction here is that the outbox stores an **intentional event**; a connector only moves that intent to a broker.

## 10. Eventification hides internal models but requires maintaining joins

An outbox or log CDC feed does not need a one-to-one mapping from a table to a public topic. A domain may live in `User`, `Location`, and `Employer` tables; if each raw row is published to everyone, every consumer must reconstruct the join. That exposes the internal model and pushes reconstruction cost to many teams.

You can keep raw row-change streams in a private namespace, materialize intermediate state, then **eventify** it into a consumer-friendly public event such as `UserChanged`. When `Location` changes, the pipeline must find the affected Users and emit the necessary updates. This creates a cleaner contract but requires state, joins, handling of out-of-order changes, and processing capacity.

Alternatively, the application can write a denormalized public payload to the outbox in the original transaction. That makes the event closer to domain intent and avoids downstream joins, but adds logic, storage, and write-path cost. Choose where to denormalize based on data ownership and service-level needs; do not make every consumer infer meaning from the database schema.

## 11. Database schema and event schema evolve separately

A new database column may be valid for the source application but break consumers expecting a different payload shape. Dropping, renaming, or changing a column type is a DDL change; it does not automatically become a compatible event-schema migration.

There are two reasonable places to serialize and validate an event; they put the cost of failure on different sides of the transaction.

**Serialize before the outbox commits.** The application builds a payload against the public schema, validates/serializes it, then writes the business change and serialized event to the database in one transaction. If validation fails, both roll back, so the database does not accept business state that cannot be published under the contract. This is the strongest guarantee for consistency between business state and the payload stored in the outbox; it does not guarantee that the broker or downstream consumers received the event. It also allows one shared outbox to hold serialized keys, payloads, and an output-stream name for relay routing. The tradeoff is that serialization runs on the write path: CPU and latency increase, and an event-contract failure can prevent the business operation from committing.

**Serialize after the outbox write.** The source transaction stores the business change and an unserialized outbox record; a publisher reads the record, selects a schema, serializes it, and then sends it to the broker. This reduces work inside the transaction and commonly uses separate outboxes for each domain model/public schema. But if serialization fails, the source transaction has already committed, so the business change cannot be rolled back as if it never happened. The invalid row must be corrected or handled manually; if the publisher skips it, later valid events may overtake it in the stream. A backlog of incompatible records can take time to repair and may require pausing the flow to prevent further problems.

Choose before or after the transaction according to business policy: may an operation fail when its public event is invalid, and which team can repair data that has already committed? If serialization happens before, budget for the write-path cost; if it happens after, define a failed-record queue, alerts, repair/redrive permissions, and ordering policy. Neither choice turns the relay into a distributed transaction with the broker.

Query connectors often discover a schema change only after the table has changed. A CDC log may include DDL metadata, but a connector does not always emit or support that metadata downstream. PostgreSQL logical decoding does not export DDL as row-change events. Check the exact database and connector, agree on contract changes before changing the source, and test the mapping across source, capture, and event schemas.

DDL can add, drop, or rename columns, change a type, or add/remove a default. A valid change to an internal table can still break the event contract. For example, dropping a non-nullable column without a default leaves consumers using the old schema expecting a value that no longer exists. If compatibility cannot be maintained, producers and consumers need to agree on a new contract before the change is released.

Capture patterns observe DDL at different times. A query connector can inspect the current schema, infer a new event schema, and check compatibility, but the DDL has already been applied. A CDC log may put DDL in its own section so a connector can infer the schema, but parsing and publishing those changes depends on the database and connector. This book edition reports that Debezium then supported DDL changes only for MySQL; treat that as an edition-specific observation, not a guarantee about a deployed connector today. A change-data table can bring schema changes into the source development process: update the capture table and validate it against the output event schema before releasing the source migration. This two-step process reduces the chance of an unintended break reaching production.

Before renaming, dropping, or changing the type of a captured column, find every dependency on it: the query, change-data table schema, trigger, connector, and consumer. You may be able to add a compatible field first, update mappings and consumers, then remove the old field. If the change cannot remain compatible, plan a separate cutover—for example, pause the stream, publish a new contract version, or take a new baseline—and verify which checkpoint the specific connector can resume from.

## 12. Triggers can help some existing systems, but run on the write path

An `AFTER INSERT/UPDATE/DELETE` trigger can write a row to an audit or change-data table in the transaction of the source operation. If the trigger fails, the operation that caused it may fail too; this atomicity can be useful when an existing system has no suitable log or connector.

Figure 4-12 shows the trigger writing a changed row, a timestamp, and a sequence ID to a capture table so the publisher has a progress coordinate. In Figure 4-13, a separate consumer reads the table, validates and serializes each record, then publishes it. If validation fails, the row cannot become a valid event until someone handles it under the business policy. Compare the capture-table schema with the output event schema in tests before deployment.

Triggers exist in most relational databases; for a small number of tables, setup and maintenance can be straightforward, and custom logic can expose only selected fields to downstream consumers. But inline execution can add unacceptable latency and load. The number of triggers grows with the number of captured datasets, DDL changes can be missed, and incompatibilities may surface only after data was written to the capture table. Some databases allow trigger functions in other languages—this edition names C, Python, and Perl in its PostgreSQL example—to validate a schema during trigger execution. Support depends on the system, and running such logic adds complexity and cost. Triggers can fit an existing source with stable load and schemas, a bounded table set, and no suitable modern capture facility. If appropriate log-based CDC is available, compare the costs before adding triggers, especially when dozens or hundreds of tables are involved.

## 13. Sinks and centralized connectors still need owners at both ends

A data flow can go from an existing system to a broker, then **sink** back into the database an application still reads; it can also write to an analytics platform or a data warehouse such as HDFS for batch analysis. A sink reads events from the broker, tracks its own consumption progress, and writes to the destination. It can replace a point-to-point link without immediately changing the destination application. It may run as configuration on a shared framework or as a standalone microservice owned by a product team.

A centralized framework such as Kafka Connect reduces the amount of integration code each team must write. The book also names Apache Gobblin and Apache NiFi as frameworks that can query a source and pipe results into event streams, with more instances used to increase capture capacity; these are examples from the book, not a recommendation that every system needs a shared framework. This can be useful in a large organization with many data stores and integration teams: product teams mostly choose connector configuration while a platform team operates the shared runtime.

Centralization also creates a responsibility boundary. The platform team owns framework health, scaling, and connector operations; the source team may change schema or logic in ways that affect connector behavior and data volume; the consumer team must use the contract correctly. A source change can break a connector while the framework itself remains healthy, and the platform team may be the first to notice. As the number of integrations grows, cross-team dependencies and change coordination can grow too, so state who monitors, reports, and repairs each side.

CDC connectors can bootstrap data liberation; they should not automatically become the final destination of an event-driven architecture. If an organization only adds another source and sink for every integration, applications may never learn to publish and consume events with business meaning. For complex, actively developed products with substantial event needs, plan for product teams to own event publication and contracts. For products with few resources or maintenance-only operation, a shared connector may remain more economical. Either way, teams need explicit agreements about schema/data model, ordering, latency, correctness, and service levels.

## 14. Think of event streams as a way to maintain derived data

Search indexes, caches, materialized views, and analytics tables are often **derived data**: outputs computed from a system of record through a transformation. If all changes pass through one source with a defined order, consumers can build their own representations from the input without writing to several independent systems at once.

Chapter 13 of DDIA emphasizes one principle for related representations: let one system decide the order of input changes, then maintain the views from that same stream. If an application writes separately to a database and a search index, the two stores may apply conflicting updates in different orders. CDC and an application-owned event log are implementation choices; the key is that the views share one change source and ordering rule within the scope that must be preserved. The [batch, stream, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/) note traces the race when two write paths decide the order independently.

A federated query can make several systems look like one place to read, but it does not coordinate writes across those systems. A log or event stream solves a different part of the problem: it carries changes so specialized stores can maintain derived data. Adding databases and connectors also adds operating work; do not split a system just because the architecture looks more modern if one integrated product already fits the workload.

This changes some guarantees. Instead of every location updating immediately in one synchronous transaction, an asynchronous consumer may briefly return stale state. That delay is a **timeliness** issue; losing or misapplying a change is an **integrity** issue that can last. Consumer lag measures freshness; it does not prove that every change was applied correctly. State the accepted lag, reconcile independently at the same watermark, trace data back to its source, and name who owns repair. The [pipeline correctness and exactly-once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) note explains end-to-end checks and repair in more depth.

Not every application needs a broker and several databases. An integrated system may require less operational work and perform better for a suitable workload. Split a system into components only when access patterns, scale, ownership, or recovery needs justify it. Ordering, replay, and projection rebuilds belong in their dedicated Messaging notes; do not infer those properties from “CDC is enabled.”

## 15. Follow customer c-17 from row change to public event

Suppose an existing system stores delivery addresses in `customers`. First, a consumer needs a baseline showing c-17’s current address. Then the user changes the address; the application commits the new value and an outbox event in one transaction.

~~~sql
BEGIN;

UPDATE customers
SET shipping_address = 'District 5', updated_at = '2026-11-02T10:05:00Z'
WHERE customer_id = 'c-17';

INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
VALUES (
  'evt-c17-42',
  'c-17',
  'CustomerShippingAddressChanged',
  '{"customerId":"c-17","shippingAddress":"District 5","version":42}'
);

COMMIT;
~~~

Trace the boundaries:

1. The database commits the new state and intentional event together. If the transaction rolls back, both disappear.
2. CDC reads committed changes. The connector can read the outbox table or a separate row-change source, depending on the design.
3. The router sends the event with stable `event_id`, aggregate key `c-17`, type `CustomerShippingAddressChanged`, and the chosen payload to a topic.
4. Inventory or delivery services read the public contract and update their own projections; they do not need to query `customers`.
5. If the connector stops and rereads the tail of the log, consumers need a rule for duplicate delivery by event identity. If the connector misses DDL or the source schema changes outside the process, the pipeline may fail even though every earlier record worked.

Change one condition: an internal script changes `customers.segment` to normalize data. Generic CDC still sees a row change, but there is no reason to publish `CustomerShippingAddressChanged`. The application can write to the outbox only for meaningful changes, or an eventification layer can filter and map the appropriate row changes. If the address is hard-deleted, a query on `updated_at` may have no row left to read, while log CDC may provide a delete record; the contract must still say whether consumers receive a deletion event, a tombstone, or a state snapshot.

The important checks are not merely “is the connector running?” Ask whether the baseline aligns with the log start, which sources are captured, which changes become events, whether the payload remains compatible, and what replay means for consumers.

## 16. Check your understanding

**1. CDC sees that `customers.address` changed. Why is that not enough to call it `CustomerAddressChanged`?**

The row change does not say which address it is, what the change means, or whether it is a business action worth publishing. The domain owner must choose the semantics and payload.

**2. Why does CDC usually need a snapshot before or alongside reading the log?**

The log may not contain history from the beginning of the database. A snapshot provides the baseline; the snapshot/log boundary must be coordinated so changes made during the snapshot are not missed.

**3. What can an `updated_at > last_seen` cursor miss?**

Rows with equal timestamps, unchanged timestamps, hard deletes, late commits, or updates that arrive behind the cursor. Use a cursor whose ordering matches the source, an overlapping deduplicated read, or a suitable log mechanism.

**4. How is an outbox different from the database’s CDC table?**

The application intentionally selects an event and writes it with the business change. A generic CDC feed can include changes from multiple write paths, including internal edits that should not be published.

**5. How does a replication slot help an interrupted connector, and what risk does it introduce?**

The slot retains its read position and required WAL so the consumer can catch up. If the connector stops advancing, the database may retain more WAL and catalog resources; monitor the slot and remove it carefully when it is no longer needed.

**6. Why does changing a database column type not mean that the event schema is compatible?**

The database migration and event contract serve different readers. An older consumer may not understand the new type; mapping, validation, and producer/consumer rollout need separate checks.

**7. If c-17 changes address twice in a minute, how might polling differ from log CDC?**

Polling may see only the final state, depending on its cursor and frequency. Log CDC may preserve each committed row change if the database and connector capture them. Decide whether consumers need history or only current state.

**8. Does CDC guarantee that a consumer applied a change?**

No. CDC moves a change into a pipeline; consumers still have their own offsets, transactions, retries, and state. The duplicate-delivery and local-effect boundary is covered in [the consumer idempotency note](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

## References

- Adam Bellemare, *Building Event-Driven Microservices*, Chapter 4, “Integrating Event-Driven Architectures with Existing Systems,” PDF pp.71–96 (printed pp.53–78).
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, sections 5.3.1–5.3.6, PDF pp.190–198; R0184 and R0192: event purpose, enrichment, separating aggregate transitions from messaging, publication/outbox, and consumers updating their own projection.
- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chapter 13, “A Philosophy of Streaming Systems,” PDF pp.563–608 (printed pp.539–584). This note uses the data-integration, unbundling, and dataflow sections; correctness, replay, and request/response are expanded in their specialist notes.
- [PostgreSQL 18: Logical Decoding](https://www.postgresql.org/docs/18/logicaldecoding.html), §§47.2, 47.2.2, 47.2.4–47.2.5; [Logical Replication Architecture](https://www.postgresql.org/docs/18/logical-replication-architecture.html), Initial Snapshot. Checked replication slots, output plugins, and snapshots; accessed 2026-11-02.
- [Debezium stable: PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html), snapshots, replication slots, and WAL retention; [Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), outbox schema, event ID/key, routing, and INSERT/DELETE operations. These are documented behaviors for current Debezium, not guarantees shared by every connector; accessed 2026-11-02.
- Further reading: [Dual Writes and Message Publication Boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) for the producer transaction, relay, and crash windows; [Consumer Idempotency, Inbox, and Side Effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for duplicate delivery.
