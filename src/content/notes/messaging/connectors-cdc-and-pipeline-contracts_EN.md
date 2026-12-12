---
title: "Connectors, CDC, and Pipeline Contracts"
category: "Messaging"
tags: ["messaging", "kafka-connect", "cdc", "data-pipelines", "connectors"]
description: "Follow data from a database through Kafka to a destination; understand connectors, tasks, schemas, source and sink offsets, replay, and the limits of exactly-once claims."
updated: 2026-11-14
translationKey: "messaging/connectors-cdc-and-pipeline-contracts"
draft: false
---

A MySQL `orders` table needs to reach Kafka so several teams can reuse it, while another copy must update a search index. If we write a separate program for every pair of systems, each program must handle its own connections, schemas, retries, offsets, monitoring, and failures. The first few links may look simple; as the number of sources and destinations grows, the result becomes a network that is difficult to change and hard to reason about.

Kafka Connect addresses the repeated parts of data movement with a shared runtime and connectors that know how to integrate with particular systems. But “processed” can refer to several boundaries: the database committed, the source connector read the log, Kafka received a record, the sink wrote it, or the sink offset was committed. A reliable pipeline names each state correctly and accounts for what happens when a process stops between steps.

For an overview of ingestion strategies and readiness, see [Moving Data into a System: Full Loads, Incremental Loads, and Readiness](/en/notes/messaging/data-ingestion-full-incremental-and-readiness/). [Stream Delivery Correctness and Exactly-Once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) explains why an engine’s guarantee does not automatically cover every external side effect.

## 1. Data integration connects systems with separate owners

A pipeline usually involves at least three roles: a source system that owns the original data, Kafka that holds an intermediate stream, and one or more destination systems that build views for different purposes. A source may be a database, file, or API; a destination may be a warehouse, search index, object store, or another service.

If we look at only one source–destination pair, we may write a separate path for every pair: MySQL to search, an application to object storage, one broker to a warehouse. As systems are added, the number of direct integrations grows. Putting Kafka in the middle can turn many one-off paths into reusable sources/producers and sinks/consumers that share a stream. Each destination team can process data at its own pace and maintenance schedule.

A pipeline may end at Kafka, or use Kafka as an intermediary that several destinations read from. Those shapes differ in where data is consumed and which team owns the final step. When drawing the pipeline, include the source, topics, each destination, and the owner of every step; a single “database → Kafka” arrow does not show who turns the data into something an application can use.

When each application pair has a custom pipeline, teams must maintain separate connections, format conversions, retries, monitoring, and schema behavior for every path. Each new system adds another branch to deploy, observe, and support. The coupling is not only in code: a destination team may have to wait for the source team to change a schema, and experimenting with a new technology becomes more expensive because another integration path must be built. The chapter illustrates this with Logstash→Elasticsearch, Flume→HDFS, Oracle GoldenGate (Oracle→HDFS), and Informatica (MySQL/XML→Oracle): book-era examples of pair-specific integration, not a current connector recommendation list.

That is not a reason to send all data through Kafka. For a one-time transfer of a small file, a simple job may be a better fit. Start with latency, replay, consumer count, data scope, and ownership requirements, then choose the architecture. A shared hub reduces one-off connections but adds responsibility for schema, access, storage capacity, and consumer operations.

## 2. Kafka provides a buffer; it does not repair a bad contract

Kafka retains records long enough that producers and consumers do not have to run at the same speed. Producers can send changes close to real time; consumers can process immediately or batch them hourly or daily. So the requirement “new data” needs a measurable limit: how long from a source write until the destination can use it? If several hours are acceptable, a scheduled batch may be simpler than an always-on pipeline. If the target is a few seconds, include source reads, batch waiting, Kafka transfer, and destination processing in the end-to-end budget.

When a destination slows down, records can accumulate in Kafka instead of forcing the source to wait at the same pace—provided storage, retention, and catch-up capacity are sized for the workload. The buffer absorbs a temporary traffic spike; it does not fix a consumer that stays slower than its producer. If the backlog keeps growing, useful storage or retention may run out before the consumer can replay it.

This buffer reduces timing dependencies, but it does not guarantee that data is correct, complete, or ordered the way the business needs. Kafka preserves order within a partition; multiple partitions do not create a global order. A topic can replay records when a consumer repeats work; if retention removes unread records, the replay no longer has the full input. Assess reliability across the whole path: where can the source be reread, how long does Kafka retain records, and can the destination safely receive the same effect twice? Kafka Connect manages offsets and supports exactly-once behavior for some paths, but that capability depends on the connector, mode, and destination; writing once to Kafka does not make a side effect in an external database or service atomic.

The design must therefore state the key, partitioning, retention, consumer count, lag limits, and recovery behavior when a consumer cannot catch up. [Queues, Pub/Sub, and Durable Logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) explains the role of a durable log in more detail.

## 3. Choose Kafka Connect, producer/consumer clients, or a stream processor

Use Kafka clients inside an application when we own its code and need to publish or read events as part of business logic. For example, an order service may publish `OrderPlaced` as part of its business workflow; that is application behavior, not merely copying a table.

Kafka Connect fits when we need to connect Kafka to an external system whose application code we do not want to modify, and a suitable connector exists. The shared runtime provides standard configuration, offset storage, task deployment, management endpoints, and error handling. If a connector is not available, we can build a Connect connector or write a separate Kafka client application; the choice depends on requirements, operations, and the source/destination protocol.

The book also names two other Debezium runtimes. **Debezium Engine** is a library that runs inside a JVM application; the application receives change events through a handler and decides where offsets live, how events are acknowledged or handed off, and how errors, retries, and process recovery work. If offset persistence and handler side effects are not coordinated, a crash can cause an event to be delivered again, so the handler should tolerate repetition. The Engine avoids a Kafka Connect cluster when an application needs CDC inside its own process, but it also moves operational and availability responsibilities into that application.

**Debezium Server** is a standalone application that packages a configured source connector and sink; it can send change events to several systems without requiring Kafka. It still needs durable offset storage so a restart can resume from the right point. One process is its basic unit of execution and failure, so scaling and failover must be designed separately or managed by an operator. If the destination is Kafka and we need the Connect runtime and its task distribution/rebalancing, Kafka Connect is often a better fit. Delivery and error-handling guarantees depend on the runtime, connector, sink, and configuration; do not assume all three deployment models have the same semantics just because they use Debezium connectors.

If we need joins, aggregates, or state retained across multiple records, a connector is not the right processing engine. Kafka Streams or another stateful stream processor can describe those transformations directly. A pipeline can combine tools: Connect ingests data, a stream processor computes, and Connect writes the result out.

Connect is not the default for every architecture. The book recommends it when Kafka is central and many sources need to connect to many destinations. If the platform mainly revolves around Hadoop or Elasticsearch and Kafka is only one of several inputs, that platform’s ingestion tools—such as Flume, Logstash, or Fluentd—may fit better. The book also names GUI-based ETL platforms such as Informatica, Talend, Pentaho, NiFi, and StreamSets that can read from or write to Kafka.

In its conclusion, the book makes the ETL tradeoff explicit: reusing a platform such as Pentaho can make sense when an organization already uses it or wants to build GUI-based ETL pipelines; adding a heavy workflow platform just to move data into and out of Kafka may add operational complexity. This is the book’s position on that class of tools, not a claim that every ETL platform is unsuitable.

A stream-processing framework can also act as an integration path when it supports the destination and the team already intends to use it for event processing. This may remove the intermediate write back to Kafka, but it can make lost or corrupted messages harder to investigate. Choose based on durable buffering, replay, stateful processing, and the team’s operating model; do not choose only because a framework can read and write.

Finally, reliability does not come automatically from a product name or Kafka’s delivery guarantee. Exercise the actual pipeline under relevant conditions—stopped processes, crashed machines, slow or interrupted networks, and high load—and verify that records are not lost, understand which records can be replayed, and identify what requires reconciliation. At-least-once behavior in one segment does not make the full path correct if a connector, sink, or destination handler mishandles duplicates.

## 4. Kafka Connect has workers, connectors, tasks, and converters

A **worker** is a process that runs the Kafka Connect runtime. It handles REST management requests, loads connector configuration, starts connectors and tasks, moves records between plug-ins and Kafka, maintains offset state, retries work, and reports status. In distributed mode, workers exchange state and heartbeats, detect membership changes, rebalance, and reassign tasks; a task may run on a different worker from the one that received the REST request. A successful REST response therefore does not prove that a task is running successfully.

A **connector** is a plug-in that knows how to connect to a type of system. It accepts settings such as database address, tables to read, or topics to write. The connector decides how much of its work can be split into tasks and creates configuration for each task; it does not copy each record itself.

A **task** performs the actual copy. A source task polls an external system and returns Connect records for the worker to send to the broker; a sink task receives records from the worker and writes them to the destination. The worker gives tasks a context: source tasks can save source positions, while sink tasks can signal backpressure, retry, or use external offset mechanisms when the connector supports them. The connector chooses the feasible task count and creates per-task configurations; `tasks.max` is only an upper bound. In the book’s JDBC example, task count is capped by the number of tables and tables are assigned to tasks, but another connector may split by partition or shard—or may not be parallelizable at all. Tasks move the data; the worker manages the shared runtime.

A **converter** translates Connect’s internal data representation into the serialized form written to Kafka, or converts it back. Keys and values may use separate converters. A source creates a Connect record and a converter serializes its key/value; a sink decodes them before calling the destination. Records may carry a schema or be schema-less, depending on the converter and its configuration. This lets one connector work with multiple formats, but it does not make every schema compatible.

When no suitable connector exists, a team can build one with the Connector API: the connector describes and splits the job into tasks, and tasks read or write records under Connect’s schema and offset contract. Build a custom connector only when existing integrations do not meet the source, destination, or semantic requirements, because its team then owns configuration, task division, offsets, restarts, and operations. Kafka Connect 4.4 has a connector development guide; scaffolding, distribution channels, and community resources mentioned in the book may change over time.

## 5. Standalone and distributed modes serve different purposes

Standalone runs all connectors and tasks in one worker. We can pass configuration files when starting it instead of creating connectors through the REST API. This mode is useful for testing or when a connector must run on a known machine, such as one that listens on a local port or reads a local resource. The tradeoff is a single failure point: if the worker stops, its tasks stop too. Moving to another machine requires a plan for the listening port, local files, permissions, and connector state.

Distributed mode runs multiple workers in one Connect cluster. Workers share configuration, status, and offsets through Kafka’s internal topics; if a worker stops or the cluster changes, tasks can be reassigned to the remaining workers. Connector configuration is usually sent through the REST API. This mode supports scaling and recovery better, but requires appropriate internal-topic settings, permissions, network access between workers, plug-ins, and a secured REST API. Moving a task to another worker helps only if that worker has the plug-in, driver, network access, and resources the connector needs.

Workers in one cluster must share the same `group.id`; it names the Connect cluster, not the consumer group we set for each sink. Settings such as `bootstrap.servers`, `plugin.path`, default converters, and REST listeners belong to the worker. Install the same plug-in versions on every worker so a task can start wherever it is assigned. For many connectors or heavy workloads, the book recommends running Connect separately from brokers to avoid resource contention; this is a deployment choice, not a technical requirement for every environment. The book uses `rest.host.name`/`rest.port`; Kafka 4.4 configures REST listeners with `listeners` and defaults to HTTP on port 8083. `GET /` reports worker, version, and cluster ID to confirm the REST endpoint responds; use `/connectors/{name}/status` to inspect connector and task state.

Configuration, offset, and status topics are important operational data. Their replication factor, partition count, and cleanup policy must fit their roles. Losing an offset topic can make a connector restart from an unexpected position; losing a CDC connector’s schema history can prevent it from interpreting the log. Do not delete or reset these topics as if they were just a cache.

## 6. Connectors divide work; tasks are the execution units

A connector can create one or more tasks. A source database connector may partition work by table or data range; sink parallelism is often limited by Kafka partitions, shards, or destination constraints. `tasks.max` is a requested upper bound, not a promise that exactly that many tasks will run.

When a worker joins or leaves, Connect can reassign tasks. Moving execution ownership helps the cluster recover, but the new task still needs to read the correct offset, reconnect to the source, and restore any required schema or state. If an old task remains alive as ownership changes, fencing or transaction mechanisms in the runtime/connector must prevent that old generation from continuing to write after it has lost ownership.

More tasks help only when the source can be split, Kafka partitions allow parallelism, and the destination can handle the load. Too many tasks can increase database queries, lock contention, or connection count. Measure lag, throughput, and source/destination load before increasing parallelism.

## 7. Key, value, and schema all contribute to a record’s meaning

A pipeline often connects systems that already use different formats: a relational database, XML, or JSON at a source; Avro in Kafka; then CSV, JSON, or Parquet in a storage or analytics destination. A **connector** reads or writes using the external system’s protocol; a **converter** translates between Kafka Connect’s data representation and the byte format stored in Kafka. So a converter does not by itself turn a source schema into a suitable destination schema, and changing a converter does not replace the decision about how fields are mapped.

A Kafka record is more than its value. The **key** often identifies the entity being updated and affects partition assignment; the **value** carries the data; headers can carry metadata; topic, partition, and offset locate the record in the log. A sink that copies only the value may lose identity or context required to update the right destination record.

Kafka Connect represents data with a schema and a value. The converter decides how that representation is serialized into Kafka, such as JSON with a schema, schema-less JSON, Avro, or Protobuf when the appropriate converter is installed. Key and value converters can be configured separately with `key.converter` and `value.converter`. JSON converter settings use the corresponding prefix, such as `key.converter.schemas.enable` or `value.converter.schemas.enable`, to select schema-bearing or schema-less JSON. The book’s example uses Kafka’s included JSON converter; Avro, Protobuf, and JSON Schema require the appropriate converter/registry. A registry can store schemas and check compatibility, but its presence does not make a change compatible by itself.

For example, when a source adds a database column and a sink writes to a warehouse, the pipeline must decide whether to emit the new column, how the record schema changes, and whether the destination creates or updates a corresponding column. If a topic has schemas, state the rules for adding, changing, or removing fields. If the key changes, a record may land in another partition and a sink may create a new destination record instead of updating the old one. Schema compatibility rules belong with the topic contract, not only in connector configuration.

If a pipeline drops schema or source metadata, every consumer must guess field names and types. When a source adds a field, an older consumer may not know how to read it; if every team must deploy at once, the pipeline has created coupling even though data still flows through Kafka. Keeping the schema and evolution rules with the record lets consumers upgrade at their own pace, provided the change follows the chosen compatibility policy.

## 8. Source and sink connectors have different responsibilities

A source connector pulls data from an external system or receives data it emits, converts it into Connect records, and sends those records to Kafka. It is responsible for identifying source position, resuming after a restart, and representing key/value/schema so consumers can interpret the data.

A sink connector reads records from a topic, decodes them with a converter, may apply transformations, and writes them to the destination. It is responsible for mapping records to the destination schema, handling updates/deletes, reporting success or failure, and not acknowledging a record before the destination has reached the condition the connector considers successful.

A connector cannot guarantee business correctness without understanding the source/destination semantics. For example, a sink may write each record as a new row when the actual requirement is an upsert by `order_id`. Before running it, specify which table/topic is authoritative, which key identifies a record, how deletes are represented, and who handles schema changes.

## 9. A source offset is not a Kafka offset

A source task reports a **logical partition** and a **source offset** to Connect. This is a position in the source system, not necessarily a Kafka partition/offset. For a file, the logical partition might be a filename and the offset a byte or line position. For database polling, the offset may be a timestamp or increasing ID. For CDC, it often includes a transaction-log position and the information needed to resume reading.

When a source task sends a batch to Kafka, the worker must know the level at which the broker acknowledged each record before recording the source offset. When the task restarts, it uses the most recently persisted offset to ask the source where to continue. If the source no longer retains that position, the offset number alone is not enough for recovery.

A Kafka offset is the record’s position within a topic partition. For example, `binlog position 810` and `orders partition 2, offset 450` belong to different coordinate systems. Do not compare the numbers directly; relate them through record metadata or connector progress.

The worker persists a source offset only after the corresponding broker acknowledgement under Connect’s processing contract; a restart before that checkpoint is durable can replay source data. In distributed mode, Kafka topics commonly persist offsets (`offset.storage.topic`), connector/task configuration (`config.storage.topic`), and status (`status.storage.topic`). These are distinct control-state stores, not disposable caches: their replication, partitions, and retention matter, and deleting them is not a casual way to reset a connector. Standalone mode commonly stores offsets in a local file instead of the cluster’s internal topics.

## 10. A source crash between publishing and saving an offset can create a duplicate

Suppose a source task reads a change to `orders/o-42` at source position p810. The worker sends the record to Kafka and the broker acknowledges it. If the process stops before source offset p810 is saved, the connector may read p810 again after restart and publish the record again. Kafka may contain two records from the same source position if the first send succeeded but its offset was not stored.

This is a consequence of two separate durable steps: writing a record to Kafka and saving source progress. Kafka Connect can provide a transaction for source connectors that support exactly-once; when configured and implemented correctly, the record and source offset can be written in the same Kafka transaction. But the connector must provide meaningful offsets and be able to resume exactly at the corresponding source position; not every plug-in can do this.

If a connector supports only at-least-once, design the topic and consumers to tolerate replay: use stable keys, upserts, deduplication by event ID, or idempotent processing. State the scope and connector when naming a guarantee.

## 11. Sink offsets have their own crash window

A sink task reads a record from topic partition p450, calls the destination, and then tells Connect that the offset can be committed. If the destination has written the record but the worker stops before committing the offset, the task may read p450 again after restart and write it again. “The sink called the API successfully” and “the offset was committed” are separate milestones.

If the sink uses append-only inserts, replay can create duplicates. If it upserts by a stable key, a second write may produce the same final state—but only if the key and update rule reflect the business requirement. If the task calls an API that causes a side effect, such as sending email or charging a card, a database upsert does not prevent that side effect from repeating.

Some sink connectors can coordinate a transaction or idempotency mechanism with the destination; this depends on the connector and destination. When no shared transaction exists, state where the guarantee stops, how duplicate records are detected, and how results are reconciled.

In Connect, a sink task reports successful processing after its `put` call; the worker then commits the Kafka topic/partition offsets delivered to that task. A connector may extend this with an external offset store or destination-specific transaction, but the framework does not automatically make every external write atomic with the Kafka offset commit.

## 12. Exactly-once is a property of a specific path

Kafka Connect supports exactly-once for some source and sink connectors, but a framework setting alone is not enough. A source connector needs meaningful source offsets and a way to resume accurately; Kafka Connect source exactly-once support is available only in distributed mode, not standalone. A sink connector needs a way to ensure the destination does not apply the same change twice, or a transaction that covers both the write and offset. The version, cluster, mode, and plug-in must all support it.

For a Kafka sink that supports exactly-once, the worker consumer must use the `read_committed` isolation level to ignore records from aborted Kafka transactions. It does not make an external database transactional with Kafka. For an external destination, a crash between the write and Kafka offset commit can still occur unless both participate in one transaction. Upsert/idempotency, a destination transaction, inbox/deduplication, or reconciliation can address that part under a separate contract.

Therefore, do not label a “pipeline exactly-once” just because one connector has a related option. State the boundary: source log to Kafka, Kafka to sink, or the whole business effect; explain crash handling; and verify the actual connector. [Stream Delivery Correctness and Exactly-Once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) examines this boundary in more depth.

## 13. Table polling and CDC observe different sources of truth

In the book’s polling example, a JDBC source queries the database by timestamp or increasing ID. This can work when scheduled latency is acceptable and the cursor will not miss changes, but it repeats queries, cannot see hard deletes by itself, and can fail when timestamps tie or arrive out of commit order. The example also bounds each query to that run’s data interval. Rerunning the same interval reads the same source scope, but does not make destination writes idempotent by itself.

The opening CDC scenario sets a target of moving changes to a broker within 30 seconds. That is a requirement in the example, not an SLA that every CDC setup guarantees. Polling depends on its run interval and query; CDC continuously reads the commit log and forwards committed changes to the broker. End-to-end time still depends on the connector, database, network, broker, load, and configuration.

CDC reads a database transaction log—such as the MySQL binlog or PostgreSQL WAL/logical decoding—to observe committed changes. It can capture inserts, updates, hard deletes, and source ordering according to the connector’s mechanism, but it requires database configuration, replication privileges, slot/binlog retention, schema history, and correct connector operations. A payload may include operation type, change time, or column-type metadata; consumers must rely on the fields the connector actually emits.

CDC is not an automatic copy of everything in a database: table/column scope, transactions, DDL, and change types depend on the connector. If the business needs an event such as `OrderShipped`, a row-level CDC update may not be enough to infer that meaning. [Outbox, CDC, and Event Publication](/en/notes/messaging/outbox-cdc-and-event-publication/) distinguishes row changes from business events.

Figure 2-3 in the book shows the PostgreSQL example’s path: Debezium runs in Kafka Connect, reads the commit log, and emits changes to a topic for each table. The sample configuration filters the `dedp_schema` schema and sets `topic.prefix` to `dedp`, so `dedp_schema.events` is written to `dedp.dedp_schema.events`. The prefix identifies the source in topic names; changing it can change the namespace consumers read, so treat it as a contract change during deployment.

This capture path must be prepared in PostgreSQL: enable logical replication, use `pgoutput` or a suitable logical-decoding plug-in, grant the required replication permissions, and let the connector reach the database. PostgreSQL has included `pgoutput` since version 10. Current Debezium setup also involves `wal_level`, the number of WAL senders, replication slots, and privileges to create publications or slots. A slot retains WAL while a connector is behind, but an unmonitored slot can consume substantial disk. Check the guidance for the PostgreSQL, Debezium, and managed-service versions in use; the book’s example is not a universal production configuration.

The book also introduces Delta Lake CDF. It is a version-based change feed for a Delta table, separate from a connector that reads PostgreSQL WAL. W199 explains how to enable CDF, read versions, and handle its metadata; do not collapse both mechanisms into one universal CDC implementation.

The Confluent JDBC Source is a concrete polling example, not a general feature synonymous with CDC. It queries the database on a schedule and stores a cursor for the next poll. In `timestamp` mode, the column must be updated whenever a row changes; values should increase over time but need not be unique. Rows can be missed when timestamps tie, a batch splits rows with the same timestamp, or transactions commit out of order. `timestamp+incrementing` combines a timestamp with a strictly increasing ID to distinguish rows at the same time, but it does not detect hard deletes by itself. Cursor columns need suitable indexes; `timestamp.delay.interval.ms` can wait for delayed transactions, but it does not turn polling into log-based CDC.

Current Confluent documentation says JDBC Source delivers at least once, so a restart can replay a record; the connector also supports only one task. Therefore `tasks.max` does not make one JDBC query run in parallel. This is a limit of this JDBC Source implementation, not of every Kafka Connect connector. If the source must capture every update/delete with clear commit ordering, compare that requirement with transaction-log CDC instead of inferring it from the phrase “source connector.”

The book recommends Debezium when a suitable connector exists for the database: JDBC polling runs scheduled SQL queries, while Debezium reads transaction-log changes and can follow commit order more directly and efficiently. This is the authors’ recommendation for the connectors compared in the book, not a promise that every CDC setup is more accurate or cheaper under every workload. For MySQL, Debezium requires the binlog to be enabled and begins with a consistent snapshot before continuing through the log; retention must let the connector catch up and resume. Check the database version and topology you actually deploy.

## 14. A snapshot builds the baseline; the log keeps it current

When CDC starts for the first time, reading only new log entries does not create the state of existing rows. A connector usually needs a snapshot to publish the baseline, then must transition to reading the log from a position that relates exactly to the snapshot.

The protocol must close the gap between these two sources: the snapshot represents data at boundary p0, and log continuation includes changes after p0. If a connector scans the table and enables CDC afterward without retaining/reading the log during the scan, a change made in between may appear nowhere. If the snapshot and log overlap, a change may be emitted twice and the sink must know how to handle it.

At the end of this passage, the book begins a Debezium example for PostgreSQL. Current Debezium documentation describes a consistent snapshot followed by changes from the matching WAL position; PostgreSQL logical decoding and its output plug-in are part of this capture path, not query polling. Snapshot, locking, resume, and mode details depend on the connector, database, and version. A PostgreSQL replication slot retains WAL needed by a slow connector, but an unmonitored slot can consume too much disk. Each connector needs its own slot. This is why correctness and retention must be managed together.

## 15. Schema history and record schema serve different purposes

A record schema tells consumers the structure of the emitted value. For CDC, the connector also needs to know the database schema at the log position of an event so it can decode log bytes into the correct fields. A DDL change can alter how subsequent log changes must be read.

Some connectors write DDL/schema history to an internal topic. When restarting at an older position, the connector rebuilds its schema interpretation through that point and then continues decoding. If schema history is deleted or the log is no longer available, simply restarting the task does not ensure correct decoding. Do not reset offsets or delete internal topics based on an online shortcut without understanding the effect.

After the event is decoded, the converter/registry and consumers still need to handle schema evolution: adding an optional field is often easier to keep compatible than changing a type or removing a field, but the result depends on compatibility policy and consumer behavior. Database schema, connector schema history, Kafka record schema, and warehouse schema are separate layers.

## 16. ETL and ELT decide where data is transformed

**ETL** transforms data before or while loading it into the destination. This can save storage or remove sensitive data early, but the pipeline decides which fields remain and which formats are available. If a later consumer needs a removed field, the pipeline must change and historical data may need to be reprocessed.

**ELT** loads data close to its source representation into a raw area, then transforms it in the destination system. This keeps options open for many consumers and can make provenance easier to trace, but it increases storage, compute, and governance responsibilities at the destination.

Neither choice is right for every case. We might standardize timestamps, data types, and lineage once if that helps all consumers, while keeping the original data in a protected area. When filtering fields early, ask whether a future consumer might need the removed data: if so, changing the pipeline usually requires loading again from the source or replaying from a place that still has the full record. Keeping raw data gives more teams room to build their own views, but they share the storage, compute, and governance costs.

Some transformation is usually needed to connect two formats. But if the pipeline also applies an aggregation or filter for one destination’s use case, every other consumer is bound to that same decision. When use cases differ, keeping a sufficiently complete record and letting downstream applications or Kafka Streams build their own views is more flexible, at the cost of additional compute and logic owned by those teams.

PII, secrets, or data that must not be shared may need to be removed or masked before entering a shared topic. Keeping raw data does not mean exposing every field to every reader; a protected storage zone can be separate from topics shared across consumers.

## 17. SMTs fit per-record changes, not stateful computation

A Single Message Transformation (SMT) applies a lightweight operation to each Connect record: rename or remove a field, cast a type, add a header, change a topic, filter by a condition, or mask a field. The transformation chain has a defined order; changing that order can change the output.

An SMT does not retain state across records. Joining streams, aggregating over time, deduplicating within a window, or building sessions requires state and time semantics; use Kafka Streams or another suitable engine instead of turning an SMT into a business-processing system. Every filter can discard data that downstream cannot recover.

Choose an SMT by the part of the record you want to change:

| Need | SMTs in the book’s example | Effect on the record |
| --- | --- | --- |
| Change data type or shape | `Cast`, `Flatten`, `ReplaceField`, `TimestampConverter` | Cast a value, flatten nested data, rename/remove fields, or change a timestamp representation. |
| Add metadata | `HeaderFrom`, `InsertHeader`, `InsertField` | `HeaderFrom` copies or moves a key/value field into a header; `InsertHeader` adds a fixed header value; `InsertField` adds a field from record metadata or a configured value. |
| Filter or route | `Filter`, `RegexRouter`, `TimestampRouter` | A predicate can remove a record; the two routers change its topic based on the name or timestamp. |
| Mask a field | `MaskField` | Replace a field with a type-compatible empty value or a supported configured replacement. |

These are the SMTs the book lists for its publication-era version. The book describes `MaskField` as replacing field contents with null; Kafka 4.4 describes the type-specific behavior in more detail: the replacement may be `0`, `false`, an empty string, or a configured numeric/string value. Kafka 4.4 also includes `DropHeaders`, `ExtractField`, `HoistField`, `SetSchemaMetadata`, and `ValueToKey`. The list and the way a transformation handles schemas, nulls, and data types depend on the version; check the documentation for the worker you run.

Kafka also has SMTs developed by vendors or the community. The book points to examples and collections such as Lenses.io, Aiven, Jeremy Custenborder, and Confluent Hub; these are separate from Kafka’s built-in transformations. Before using one, check its version, dependencies, and trustworthiness on every worker. The book also recommends studying examples before writing an SMT when the operation you need is not already available.

When masking or removing PII, check the key, value, headers, error logs, and DLQ. A connector may log a failed record or write it to an error topic; enabling payload logging without checking sensitivity can expose the very data we meant to protect. Section 23 follows the book’s header example and shows what happens to records that were already in the topic when the configuration changes.

## 18. Connector errors need an explicit policy

By default, many conversion, transformation, or sink-write errors fail a task. This is a safe choice when dropping a record would violate data correctness. We can configure retries for transient failures, log context, or route an unprocessable record to a dead-letter queue (DLQ) for inspection.

A DLQ does not fix a record, does not necessarily capture every source-side error, and does not mean that the record was successfully processed. If a connector skips an error and continues, the main topic advances while the failed record is isolated; someone must classify, repair, and replay it. A DLQ needs retention, access controls, capacity alerts, replay rules, and protection for sensitive data.

The book’s callout uses the singular `error.tolerance`; current Kafka Connect uses the plural `errors.tolerance`. Kafka 4.4 defaults to fail-fast with `errors.tolerance=none`. Related controls include `errors.retry.timeout`, `errors.retry.delay.max.ms`, `errors.log.enable`, and `errors.deadletterqueue.topic.name`. These mechanisms cover only failures the framework or plug-in can associate with a record. Conversion, SMT, and sink-write failures may be reportable to a DLQ; a source database query or connection failure is not automatically a record-level DLQ event. Confirm the failing stage and connector behavior before relying on quarantine.

Do not set `tolerate all` just to make a dashboard green. Before starting, decide how bad records will be detected, which ones must stop the pipeline, which ones can be isolated, and who is allowed to repair them. Some errors are found days later, when a downstream team notices a wrong result; the process must let them find the original record, fix the data or its interpretation, and rerun it without silently losing the old failure.

State which errors retry, which stop the task, which are quarantined, who decides to replay, and how to confirm the record returned to the correct flow. If there is a DLQ, treat it as another processing queue: someone must monitor it, control its retention and access, repair records, and put corrected records back into the right flow.

## 19. Replay is useful only while retention and offsets are sufficient

Kafka Connect stores offsets so a task knows where to continue; Kafka retains topic records according to the topic’s retention policy. These are not interchangeable. Resetting a source offset backward can republish old changes; resetting a sink offset can send old records to the destination again. If topic retention has removed the records, a sink cannot replay them merely by moving its offset backward.

Keeping records in Kafka long enough can recover a destination that lost data: after fixing the sink, replay the retained range to rebuild its projection. But replay does not fix the underlying cause, cannot restore expired records, and may repeat side effects if the destination is not idempotent. If an error may be found days later, retention must exceed the expected time to detect, investigate, and fix it.

For CDC, the source must also retain the log from the position being resumed. MySQL may purge binlogs; a PostgreSQL replication slot retains WAL but can let disk usage grow if a consumer falls behind. If the required source position is gone, the connector may stop or need a new snapshot/reconciliation. Do not jump an offset forward just to “make it run” without quantifying which data will be skipped.

A replay plan must state the range, stable key, destination idempotency, source/topic retention, and how to compare results after replay. For general mechanics, see [Replay, Backfill, and Projection Rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 20. Connector configuration is also a security surface

Connect has at least three areas to protect: the worker-to-Kafka connection, connector connections to sources/sinks, and the REST management plane. Check transport encryption, authentication, and authorization at every boundary. In current Kafka Connect, the REST API is unauthenticated by default; a caller who can reach it can manage every connector and task in the cluster. Restrict network access, configure HTTPS and an authentication mechanism, and grant access only to trusted operators. For PII, state what may be stored, who may read it, and which uses are allowed by the applicable policy.

In distributed mode, workers usually authenticate to Kafka with the same principal for their connectors; Connect does not automatically create a separate Kafka identity for each connector. Grant that principal only the necessary topic and operation permissions, and manage database/object-store and PII permissions in the external systems themselves. If teams need independent trust boundaries, one shared REST API does not isolate them by connector.

Plug-ins, converters, SMTs, predicates, and config providers all run as code inside the worker process, with the worker’s privileges. Install only trusted plug-ins; place each plug-in and all its dependencies in a separate directory scanned by `plugin.path`. Dependencies placed directly at the top-level path may not be discovered, while putting them on Kafka’s shared classpath can cause version conflicts. Install consistently across workers because tasks may move after a rebalance.

Connector configuration may contain credentials for an external system. In distributed mode, configuration is stored in `config.storage.topic`; an inline secret is stored as an ordinary Kafka record. Use a `ConfigProvider` or secret manager to keep the secret value out of the topic. The book names Vault, AWS, and Azure as provider examples; Kafka supplies a framework for plugging providers in, while the specific provider must be installed and checked for the environment. This does not create per-user authorization, however: someone who can call the REST API and knows the template may be able to resolve its value, so the REST layer still needs protection. Do not commit clear-text passwords. Also inspect logs, audit, debug output, and DLQs because they may reveal payloads or other sensitive information.

The book also points to audit logs for accepted and rejected access; verify which events the deployment’s broker/authorizer actually records instead of assuming every installation has the same audit configuration. Encryption and ACLs do not automatically provide lineage for each record. If we need to know which system produced a record, who changed it, or which transformations were applied, preserve provenance in metadata or design an audit trail. The next part of the chapter continues the security discussion beyond its opening on p.334.

## 21. Choose parallelism across the source, Kafka, and destination

Pipeline load often changes by hour, burst, or number of active senders. Kafka lets faster and slower components avoid blocking each other, while Kafka Connect can divide work among tasks on one or more workers. However, the connector and source’s ability to split work determine the actual task count; `tasks.max` is an upper limit, not a way to create parallel work when the connector has only one read stream.

End-to-end throughput is still limited by the slowest component. The database may limit queries and connections; Kafka by partitions, brokers, and network; the sink by write rate or shards. Compression can reduce network bytes and storage, at the cost of CPU for compression and decompression along the producer/broker/consumer path. Measure with real data because the benefit also depends on record repetition and whether batches are large enough to compress well. [Producer Batching, Partitioning, and Compression](/en/notes/messaging/kafka-producer-batching-partitioning-and-compression/) explains producer-side flow and compression costs.

If producers outpace consumers, Kafka accumulates backlog. Lag is work that has not reached the destination; track how quickly it grows and how quickly it can be drained, not just one instantaneous number. If tasks process distinct source ranges, verify that the ranges neither overlap nor leave gaps. Adding workers does not make a single-task source connector parallel if that connector exposes only one task.

Test with representative load, including restarts, rebalances, network delays, and sink failures. Measure throughput, lag, snapshot duration, errors/retries, internal topic size, binlog/WAL retention, and source/destination resources.

## 22. A connector needs a source–topic–sink contract

Before operating the pipeline, write down the following:

- Which source owns the truth; which table/collection/topic is in scope; and how inserts, updates, deletes, and DDL are detected.
- Which key identifies an entity; which partitioning and ordering consumers may rely on.
- What the source offset represents, where it is stored, how long the source log must be retained, and what happens when an offset is lost.
- Which schema/version is emitted, which changes are compatible, who owns schema history, and who updates the sink.
- What freshness/latency is required, what normal and burst throughput look like, and how much backlog/lag is acceptable before recovery or a new snapshot is required.
- Which external formats and field mappings the source and destination expect, and whether the pipeline transforms before loading or the destination transforms retained raw data.
- Whether the sink appends, upserts, or deletes; which side effects may repeat on replay; and how deduplication/reconciliation works.
- Which errors retry, stop, or go to a DLQ; who repairs them and confirms replay is complete.
- Who owns credentials, PII policy, dashboards, alerts, rollback, and decisions when data is late.

This is an agreement between teams, not just a JSON configuration. If no one owns a step, there will be a blind spot during an incident.

## 23. Two examples: files through Connect and MySQL to a search index

### File path: inspect each source–topic–sink step

The book’s file example uses `FileStreamSource` to read a file line by line and send each line to a topic. The source has one `topic` setting; the sink uses `topics` and can read one or more topics into a file. With the JSON converter in the example, a line such as `broker.id=0` becomes a record with a string schema and a `payload` containing that line. The sink reads the topic and converts the record back to a text line. Comparing the input and output files makes each boundary visible: file → Connect record → Kafka bytes → Connect record → file.

This is a learning exercise for source, converter, topic, and sink. The book warns that these simple FileStream connectors do not provide the reliability guarantees needed for production pipelines. Check the plug-in before following the example: in Kafka 4.4, the sample connectors are in `connect-file-4.4.0.jar` and are not automatically available on the worker classpath or `plugin.path`.

### CDC path: MySQL binlog to a search index

Assume an `orders` table has key `order_id`. Debezium reads the MySQL binlog; a Kafka Connect source task turns each committed change into a record in topic `mysql.orders`; a sink connector reads the topic and writes a document to a search index. The converter carries the schema/data types, while key `order_id` lets the sink update the same entity instead of adding a new one.

| Step | Position and action | What is durable |
| --- | --- | --- |
| 1 | MySQL commits a change to `o-42` at binlog p810 | The source retains the change in the binlog |
| 2 | Source task reads from p810 and creates a record keyed by `o-42` | We cannot yet conclude that Kafka received it |
| 3 | Worker publishes to `mysql.orders`, partition 2, offset 450 | Kafka has received the record; Connect still needs to store the matching source offset |
| 4 | Sink reads partition 2, offset 450, decodes the schema, and upserts document `o-42` | Search reflects the change if the destination write committed |
| 5 | Sink reports success; Connect commits the Kafka offset after the record | A restart continues from the committed position |

p810 and offset 450 are examples, not the same numbering system. If the source connector supports exactly-once, a Kafka transaction can coordinate the record and source offset under Connect’s conditions. The sink still needs separate protection against a crash after the search index write but before the Kafka offset commit.

### JDBC path: poll a MySQL table and load Elasticsearch

The book’s second example creates a `login` table with `username` and `login_time`, inserts two rows, then uses a JDBC Source Connector to read MySQL and publish records under the `mysql.` topic prefix before an Elasticsearch sink indexes them. This path differs from the Debezium example above: JDBC Source queries the table using a cursor; Debezium reads the binlog. A table poll does not automatically carry the database’s entire change history.

The book’s callout explains why these capture methods differ: scanning a table with SQL to find new rows can be expensive and sometimes inaccurate while data is changing; a connector can follow changes closer to the source by reading the transaction log the database already writes. The book recommends Debezium when a suitable connector exists for the database. This is a recommendation for change capture; log access, snapshots, and retention still need to be configured for the specific database and connector.

The core configuration in the example selects timestamp mode, limits the source to the `login` table, and uses `login_time` as its cursor:

```json
{
  "connector.class": "JdbcSourceConnector",
  "connection.url": "jdbc:mysql://127.0.0.1:3306/test?user=root",
  "mode": "timestamp",
  "table.whitelist": "login",
  "validate.non.null": "false",
  "timestamp.column.name": "login_time",
  "topic.prefix": "mysql."
}
```

This is a version-era excerpt from the book’s JDBC Connector example, not a current production configuration. `topic.prefix` combines with the table name to produce `mysql.login`; new rows are discovered on a later poll. Therefore, `login_time` must be updated whenever the data changes, or the cursor may miss a change.

Before creating the connector, call `GET /connector-plugins` to see which plug-ins a worker can find. In Connect 4.4, this endpoint checks only the worker that handles the request; during a rolling upgrade, workers can return different lists. Install the connector and its dependencies under `plugin.path` on every worker. Put each plug-in and its dependencies in its own child directory so Connect can isolate class loaders; the JDBC driver must also be placed where the connector’s class loader can see it. After changing plug-ins, restart workers through the chosen deployment process and check the list again.

The REST API also has `PUT /connector-plugins/{connector-type}/config/validate`. Send a minimal configuration containing the connector class to inspect the properties, types, required fields, suggested values, and configuration errors. This validates configuration against the plug-in’s definition; it does not prove the worker can connect to MySQL, read the table, load the JDBC driver, or write to Kafka. After registering the connector, inspect task status and worker logs. The book also notes that a missing driver can prevent startup and table permissions can prevent reads.

The example uses `login_time` to detect new or changed rows, but a timestamp is useful only if the application updates it whenever data changes. If the table stores immutable login events, polling may fit that purpose; if rows can be updated or deleted, design the cursor and change detection accordingly. The current Confluent JDBC Source does not generate a Kafka key by default. In the book’s example, topic `mysql.login` is written to an index with the same name. Because JDBC records have no key, the Elasticsearch configuration sets `key.ignore=true`; the sink forms each document ID from `topic+partition+offset`, so the first two sample records have IDs `mysql.login+0+0` and `mysql.login+0+1`. Each Kafka event gets its own document, while a redelivery of the same event can write to the same ID. This preserves individual events for analysis, but it does not fold updates to one row into a single current-state document. To index the latest row state, emit a stable key from the primary key and configure the sink to use it. This is specific to Confluent’s Elasticsearch sink; current documentation still describes at-least-once delivery, with deterministic IDs to avoid duplicate documents on redelivery. Use a secrets provider for credentials instead of putting a password in connector JSON.

To verify the running path, the book reads `mysql.login` from the beginning and queries the index, which returns its two sample documents. If the topic or index is missing, worker logs help distinguish rejected database credentials, a missing JDBC driver, missing table permissions, or missing Elasticsearch sink configuration/libraries. This is a runtime check; configuration validation does not replace it.

### Add a header to trace a record’s source

After the JDBC example, the book adds a fixed header so an auditor can identify which connector produced a record. This is the `InsertHeader` excerpt from the connector-creation request; the transformation alias in the book is `InsertHeader`:

```json
{
  "name": "mysql-login-connector",
  "config": {
    "transforms": "InsertHeader",
    "transforms.InsertHeader.type": "org.apache.kafka.connect.transforms.InsertHeader",
    "transforms.InsertHeader.header": "MessageSource",
    "transforms.InsertHeader.value.literal": "mysql-login-connector"
  }
}
```

New records carry the header `MessageSource=mysql-login-connector`; the `username` and `login_time` fields in the value are unchanged. To inspect it, the book uses `kafka-console-consumer.sh --from-beginning --property print.headers=true`; its example requires Kafka 2.7 or later for the console consumer to print headers. Existing records show `NO_HEADERS`, while a new record shows `MessageSource:mysql-login-connector`: an SMT runs as records pass through the connector and does not edit history in place. Consumers must therefore allow the header to be absent. The header helps trace the path a record took, but it is not a business identity key or proof that the source is authentic.

The commands and versions in the book reflect its publication-era example: Kafka Connect 3.0 snapshot, JDBC Connector 10.3.x snapshot, Elasticsearch 7.5.2, and Elasticsearch connector 11.1.0 snapshot. Check documentation for the version you deploy for current class names, properties, document IDs, and plug-in packaging.

### When no existing connector fits

At the end of the example, the book notes that the Connect API is public and a connector can be written for an unsupported datastore; it encourages sharing a connector through Confluent Hub or the Kafka community so others can find and use it. Implementation is outside the chapter; §4 explains the `Connector`/`Task` model and the responsibilities of building one.

## 24. Change one condition: the destination appends and the worker stops before committing the offset

Keep the same example, but make the sink append a new document for each record instead of upserting by `order_id`. The search index receives the first document at offset 450. The worker stops before the offset is committed. After restart, the sink reads offset 450 again and creates a second document.

Kafka cannot undo a side effect already made in the search index just because the offset was not committed. If the destination supports idempotent upsert, use a stable document ID derived from `order_id`. If every event must create a separate side effect, use a durable event ID and deduplication/idempotency at the destination. Without either mechanism, accept duplicates or design a reconciliation process; do not call this path exactly-once.

## 25. Self-check: which offset does a connector use after restart?

The question “which offset?” must say whether it means the source or sink. A source connector starts from the most recently saved source offset in Kafka Connect; it can resume accurately only if the source still retains the corresponding log position and the connector understands that offset. A sink connector resumes from the committed Kafka topic-partition offset; a record may be delivered again if the destination write succeeded but the offset was not committed.

If the source log has been purged or the replication slot is gone, a restart cannot recover history from an offset number. A new snapshot and reconciliation may be required. If the sink’s side effect is not idempotent, prepare for duplicate replay. The answer lies in each connector’s retention, transaction, and contract; there is no single offset for the entire pipeline.

## 26. Summary: track every durable boundary

Kafka Connect puts configuration, tasks, REST management, offsets, and data conversion into a shared runtime. A connector integrates with a particular system; source tasks read from the source, sink tasks write to the destination, and workers distribute work and keep state. Converters define how schema-bearing records move through Kafka, while SMTs handle stateless per-record changes.

A source offset is not a Kafka offset. A snapshot must join correctly to CDC log progress; log retention determines whether a connector can resume or must rebuild a baseline. A sink write and an offset commit are separate steps that can be interrupted between. Exactly-once is valid only when the connector, runtime, broker, transaction, and destination all meet the stated conditions.

Before operating the pipeline, answer: how long does the source retain changes; which offsets commit at each boundary; which schema/key identifies a record; how does the destination handle replay; and who handles DLQs, lag, credentials, resnapshotting, or reconciliation?

Chapter 4 frames data liberation as a spectrum. At the tightly integrated end, an application emits contracted events as it writes state; some systems can consume the stream back to maintain their own state. Source owners understand the data, work with consumers on the schema, and protect compatibility. At the reactive end, a framework polls tables or parses CDC logs while source owners have little visibility into which events are produced; incompatible schemas and exposure of internal models become more likely. Connectors can open a feed from systems that are hard to change or receive maintenance-only support, but should not be the default end state for every actively developed product.

A broker is valuable as a shared communication layer only when the stream is accurate and trustworthy. Sending row changes through Kafka without a stable contract does not create a reliable business-event interface. The [outbox, CDC, and event publication note](/en/notes/messaging/outbox-cdc-and-event-publication/) covers capture choices and their ownership boundaries in detail.

## Sources and cross-checks

- *Building Event-Driven Microservices*, Chapter 4, PDF pp.71–96: data liberation, query capture, CDC, eventification, schema/DDL, triggers, sinks, and source responsibilities; the conceptual routes connect to W183.
- *Data Engineering Design Patterns*, Chapter 2, PDF pp.36–54: full/incremental loading and polling; pp.55–60: the CDC scenario’s latency target, commit-log capture, deletes/metadata, and the Debezium/Kafka Connect figure and PostgreSQL topic example; pp.61–63: PostgreSQL `pgoutput` and Delta Lake CDF; pp.64–67: loading/replication distinction and passthrough consequences; p.101 footnote distinguishing Debezium Engine and Server, expanded with official documentation below. R0052 and R0060 read the CDC passages; W199 remains the primary treatment of replication.
- *Kafka: The Definitive Guide*, 2nd ed., Chapter 9, PDF pp.327–368: integration requirements, Connect workers/connectors/tasks/converters, file and MySQL source/sink examples, plug-in installation, configuration validation, SMTs, offsets, errors, and alternatives. The book’s configuration examples use older versions; do not copy them as current production settings.
- [Apache Kafka 4.4 — Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/): worker modes, task limits, converters, SMT order and catalog, header configuration, error reporting, connector-scoped exactly-once support, plug-in discovery, file connector packaging, and REST configuration validation; checked 2026-11-26.
- [Apache Kafka 4.4 — Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/): `plugin.path` discovery and class-loader isolation for plug-ins and their dependencies.
- [Confluent JDBC Source Connector](https://docs.confluent.io/kafka-connectors/jdbc/current/source-connector/index.html) and [configuration reference](https://docs.confluent.io/kafka-connectors/jdbc/current/source-connector/source_config_options.html): connector-specific polling modes, timestamp caveats, at-least-once delivery, task limit, timestamp delay, and required cursor-column properties; these semantics apply to this Confluent plug-in, not all Connect source connectors. Checked 2026-11-26.
- [Confluent Elasticsearch Service Sink](https://docs.confluent.io/kafka-connectors/elasticsearch/current/overview.html) and [configuration reference](https://docs.confluent.io/kafka-connectors/elasticsearch/current/configuration_options.html): document IDs from message keys or `topic+partition+offset`, at-least-once delivery, and idempotent redelivery; these are behaviors of the current Confluent connector, not every Elasticsearch sink. Checked 2026-11-26.
- [Apache Kafka 4.4 — Connector Development Guide](https://kafka.apache.org/44/kafka-connect/connector-development-guide/): connectors create tasks to divide work; source exactly-once needs meaningful offsets and the ability to resume at the matching position; checked 2026-11-14.
- [Apache Kafka 4.4 — Kafka Streams Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): state stores, joins, aggregations, and windowing require state across records.
- [Apache Kafka 4.4 — Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/): cross-checks worker, plug-in, REST API, and credential boundaries; this review focused on the Connect security model.
- [Apache Kafka 4.4 — Kafka Connect Administration](https://kafka.apache.org/44/kafka-connect/administration/): connector/task state, task reassignment, management endpoints, and pause/stop/restart behavior.
- [Apache Kafka 4.4 — Configuration Providers](https://kafka.apache.org/44/configuration/configuration-providers/): references credentials from external providers; file providers should restrict the paths they can read.
- [Debezium PostgreSQL connector 3.7](https://debezium.io/documentation/reference/3.7/connectors/postgresql.html): logical decoding, snapshots, WAL streaming, and resume behavior; this is the stable documentation checked 2026-11-14 and applies specifically to PostgreSQL.
- [Delta Lake Change Data Feed](https://docs.delta.io/delta-change-data-feed/): enabling CDF, reading by version, insert/update/delete metadata, and retention limits; this is a Delta-table change feed, not PostgreSQL WAL CDC.
- [Debezium MySQL connector 3.7](https://debezium.io/documentation/reference/3.7/connectors/mysql.html): a separate cross-check for binlog capture, consistent snapshots, and resume; stable docs checked 2026-11-26.
- [Debezium 3.7 Engine](https://debezium.io/documentation/reference/3.7/development/engine.html) and [Debezium 3.7 Server](https://debezium.io/documentation/reference/3.7/operations/debezium-server.html): current stable-runtime comparison of an in-process JVM engine and a standalone source/sink application, offset storage, failure ownership, and sink-specific delivery boundaries; checked 2026-11-04.

MySQL position p810, Kafka partition 2/offset 450, and key `o-42` are illustrative, not execution results. Exact guarantees depend on the Kafka version, Connect mode, plug-in, configuration, retention, and transaction capabilities of the destination.
