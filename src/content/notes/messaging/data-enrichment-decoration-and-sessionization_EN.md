---
title: "Enrichment, Decoration, and Sessionization"
category: "Messaging"
tags: ["messaging", "data-pipelines", "enrichment", "sessionization", "ordering"]
description: "Follow data as it gains context, keeps its raw form, becomes sessions, and is written in order; understand state, late events, and each pattern's limits."
updated: 2026-11-04
translationKey: "messaging/data-enrichment-decoration-and-sessionization"
draft: false
---

A website receives three clicks from the same user: they open a product page, read a guide, and then place an order. We want to add the product name to each event, preserve raw input for debugging, group nearby clicks into a visit session, and send the result to another system in the right order. Each step makes the data more useful in a different way. If we mix these goals into one transformation, it becomes hard to tell which information came from the source, which was computed by the pipeline, and when a result may change.

This note connects four questions: **what information should be added**, **where should it live**, **when do events belong to the same session**, and **how can writes preserve order**? [Stream joins, enrichment, and state](/en/notes/messaging/stream-joins-enrichment-and-state/) explains join types in depth. [Windows, aggregation, and late results](/en/notes/messaging/windows-aggregation-and-late-results/) covers windows, aggregation, and session gaps. Here we reuse that foundation and connect it to two data-decoration patterns and two ordered-write patterns.

## 1. Each transformation creates a different kind of value

Follow an access event with `user_id`, `product_id`, `event_time`, and `page`. An **enrichment** looks up `product_id` in a catalog and adds the product name and category. A **decoration** preserves the event while adding a derived value or run context, such as the code version. An **aggregation** reduces many events to one number, such as a view count. **Sessionization** groups events into an activity period. An ordered write step then protects the order a consumer observes.

These steps are not interchangeable. The product name is data a business report may need; the job version may only help the operations team investigate an issue; an aggregate no longer contains each original event. Before choosing a schema, state what the final reader needs to know and what must remain available for replay or correction.

## 2. Enrichment adds facts from another source

An event with `product_id = "p-7"` does not tell us the product name. A join with the product table can add `product_name = "Thermal bottle"`. The result is more useful because it combines two sources, but now we must know which reference dataset was used, which key joins both sides, and whether a product-name change should alter an old event.

If a dimension changes infrequently, a **Static Joiner** can materialize the reference data and look it up by key. If both streams change, a **Dynamic Joiner** must decide which events to wait for, for how long, and what happens when the other side arrives late. These mechanisms have their own state and limits; see W195's stream-join note for snapshots, time-versioned history, and buffering costs.

## 3. Decoration keeps the raw record beside computed values

Enrichment adds a fact from another dataset. Decoration adds a description or value derived during processing. For example, a job can derive `referral_key` from `page` and `referrer`, derive `is_connected` from `connected_since`, or record `job_version` from the execution context.

Both kinds of data can appear in the same event without sharing the same audience. `referral_key` may be a business attribute that downstream users need. `job_version` may only be useful to the on-call engineer. That difference in purpose helps us choose between Wrapper and Metadata Decorator.

## 4. Wrapper creates an envelope for raw and computed data

When several providers send the same kind of event with different schemas, a pipeline may need a stable output form while preserving the original input for debugging. The **Wrapper** pattern places the original value in one part of a record and computed values in another. Computed fields may come from the input or from execution context, such as processing time or job version.

Imagine the input as an envelope that still has its original postmark. The pipeline can attach a normalized address slip while keeping the original envelope. If classification is wrong, we can inspect whether the problem came from the source data or the normalization rule. If we store only the parsed result, we lose evidence for investigation or for applying a new rule.

## 5. Structured tables offer four ways to place a Wrapper

Wrapper can be used with streaming record formats such as Avro, Protobuf, or JSON, and with schema-based tables. Whatever the serialization, the idea is to keep original and computed values in a recognizable contract. The layouts in the book's Figure 5-4 differ in where they put those two parts:

| Layout | Shape | When it may fit | What to consider |
| --- | --- | --- | --- |
| 1 | Original fields live in one `struct` column; computed columns sit beside it in the same row | Consumers need to preserve the original object but still query derived values | Reading a field inside the original object may require nested access |
| 2 | Original fields are separate; computed fields are grouped in one `struct` | Consumers mainly use source fields but need a group of computed results | Querying an individual derived value requires nested access |
| 3 | Original and computed fields are at the same level | Consumers need flexible column queries | Names and schema must distinguish source fields from derived ones |
| 4 | Original and computed data live in separate tables linked by a unique key | The schemas must be isolated or the original table cannot be changed | Reading both parts requires a join; the link key must be stable |

The first two layouts group one side of the data in a `struct`; the third keeps all columns at the same level; the fourth separates them into two tables. The book notes that the first layouts may be faster to read, while separating the data may be slower but can isolate the schemas or preserve the original structure. Actual performance still depends on the store, projection, and query shape; no layout is fastest for every workload.

In a structured table, the row itself is already an envelope. We do not need to pack every column into a nested JSON field just to say that we “wrapped” it. Choose the shape based on how consumers read, column projection, schema evolution, and the requirement to preserve the original structure.

The book's examples show how to turn the idea into a schema. A visit event can keep the source value in `raw_data` and put run context such as `job_version` in `processing_context`, then write that envelope as JSON. Another option creates a `decorated` struct for derived fields: `is_connected` can depend on whether `connected_since` has a value, while `page_referral_key` combines page and referral context. In Spark SQL, `named_struct(name, value, ...)` gives each field an explicit name. We can also promote computed fields to the top level and group the original input in a struct. When all fields sit at the same level, naming conventions must help readers tell where each value came from.

## 6. Keeping the original clarifies provenance but adds work for consumers

Wrapper distinguishes untransformed and transformed values. That helps trace a value back to its source, but consumers need to know where to read it. Someone looking for `user_name` may have to combine fields from two places. For that reason, Wrapper often fits an intermediate area such as a Silver layer better than a final schema exposed to every user.

Computed values also increase record size and network traffic. If a columnar store supports projection, a query can request only needed columns and avoid physically reading the rest. Keeping raw data in the schema does not protect it from being overwritten or deleted, or from overly broad access; those protections must come from storage, policy, and retention processes.

## 7. Metadata Decorator is for technical context that should not look like business data

Suppose every record needs `job_version`, `processing_time`, and `execution_id` for tracing, but analysts do not need those fields when reading the sales table. **Metadata Decorator** places them in the store's metadata layer instead of exposing them as business attributes such as `product_name` or `amount`.

If a system supports native metadata, use the capability at the right grain. A Kafka record can carry a list of key-value headers separate from its key and value; Kafka 4.1's [`ProducerRecord`](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) accepts that list. In [Spark Structured Streaming 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-kafka-integration.html), a Kafka sink schema can contain an optional `headers` array; when reading, `includeHeaders=true` brings headers into the row, and the documentation requires a Kafka client version of 0.11.0.0 or higher for header support. The book's example uses an option from the API available when it was written, so check the API version you run.

An object store can attach metadata to an object or file. [Cloud Storage](https://docs.cloud.google.com/storage/docs/metadata) describes key-value metadata separately from an object's bytes; at this grain, the metadata describes the whole file. If rows in the file have different execution contexts, file-level metadata cannot identify the context of each row.

Not every broker has a separate header layer. The current [Kinesis `PutRecord` schema](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecord.html) accepts a data blob and partition key, along with other write parameters, but does not define a separate header property like Kafka. The pattern must fit the actual sink capability, not the label “streaming”.

## 8. A store without native metadata can simulate a separate layer

In a relational database or a store without row-level metadata, we must simulate the layer in the data while controlling who can read it. One simple option is a `processing_context` column on each row, then expose the table through a view that omits the technical column or grant access only to permitted columns. Table 5-1 shows a row whose context contains `job_version` and `processing_time`; when metadata varies by record, this column preserves a finer grain than a file-level tag.

Another option normalizes context into a separate table. Each execution has a stable key plus values such as load time, code version, and attempt number; data rows store that key so the context can be traced back. The book shows writing an execution context first and then attaching its key to the visits table. This avoids repeating the whole context on every row, but lookups need a join and the linking key must remain available. The technical table and link column can be limited to the operations team.

Views and column privileges are database authorization mechanisms, not decorative labels. PostgreSQL 18 allows `SELECT` to be granted per column; for a view, access to base tables is checked using the view owner's privileges by default, while `security_invoker` switches the check to the querying user. So if a user can still read the base table directly, a view that omits a column does not hide it. Check effective access to the view, base table, and link column; implementation details vary by database.

Metadata describes data or how it was produced. Do not hide `shipment_address` or `invoice_amount` in the metadata layer just because some users should not see them. Those are sensitive business values and need access control based on their meaning, not a change of label.

## 9. Choose Wrapper or Metadata Decorator by audience and grain

| Question | Usually suitable choice |
| --- | --- |
| Does a consumer use the computed attribute as business data? | Wrapper or a separate business column |
| Does the value only help with debugging, lineage, or operations? | Metadata Decorator |
| Does a value apply to a whole file or run? | File/run-level metadata may avoid repeating it on every row |
| Can each row come from a different version or execution? | Per-row metadata or a linked context table |
| Must the raw schema stay unchanged? | Keep the source table and store computed values separately under a key |

This is a guide, not an automatic rule. A field such as `source_system` may be a business attribute in one system and lineage metadata in another. State who reads it, whether it applies to a row or a file, and whether it affects a business decision.

## 10. Aggregation makes data smaller by removing detail

From thousands of visits, a dashboard may need only view counts and average duration by day, device, and region. A **Distributed Aggregator** divides work across machines and combines the results; a **Local Aggregator** computes a partial result on each worker before sending it over the network. If the operation can be combined correctly—such as sum and count—local aggregation can reduce shuffle.

Not every statistic can be combined into one small intermediate value. An exact median may require more data; a hot key can still overload one partition. W194 explains partial aggregation, repartitioning, windows, and session output in depth. For this note, remember that aggregation removes detail, so keep source data or a replay path if a different grain may be needed later.

## 11. A session is activity for one key separated by periods of inactivity

A **session** groups events for the same key when the gap between consecutive events does not exceed the **session gap**. Suppose the key is `user_id` and the gap is 20 minutes. Events at 10:00, 10:05, and 10:15 belong to one session because the gaps are 5 and 10 minutes. An event at 10:45 starts a new session because it is 30 minutes after the previous one.

The gap is not a fixed session duration. A session can last several hours if the user remains active before the gap expires. A static gap applies equally to every event; an engine may also support a dynamic gap when the business rule needs a different wait per record. Sessions are always formed per key: using `device_id` instead of `user_id` can split one person's activity into multiple sessions.

## 12. Event time defines business chronology; processing time only says when the job handled a record

Events can arrive out of order. A user opens a page at 10:00, but a network outage delays delivery until 10:20. **Event time** is when the activity happened according to its timestamp; **processing time** is when the processor receives or handles it. Sessionization by event time needs to sort or keep enough state to handle late arrivals.

A watermark helps a runtime estimate event-time progress and decide when to emit a result or clean up state. It does not prove that the history is complete. A session gap also does not decide how long the system keeps state after emitting a result; that is a separate retention/late-data policy that depends on the engine, watermark, and correction requirements.

## 13. An old event can connect two sessions that appeared separate

With a 30-minute gap, the initial event-time history for user `u-7` has two visits:

| Event | Event time | Time received by the system |
| --- | --- | --- |
| Open page A | 09:40 | 09:40 |
| Open page C | 10:30 | 10:30 |

The 50-minute gap exceeds the threshold, so we have session A `[09:40]` and session C `[10:30]`. Then an event arrives late: page B has event time `10:05` but is not received until `10:40`. Once events are ordered by event time, A→B is 25 minutes and B→C is also 25 minutes. All three events now belong to one session.

The three events are not joined by their arrival times. The engine uses the business timestamp and key; arrival time only tells us how late B was. If the event arrives after state has expired or the engine no longer accepts late data, the current streaming run may drop it, send it to a late-data path, or require a backfill to rebuild the result.

## 14. When session boundaries change, the output contract must correct old results

If we already published `session-A` and `session-C`, then event B connects them, simply emitting one new session row leaves two incorrect old results. A consumer needs a clear contract: upsert by session key, delete/tombstone old keys before writing the new key, or a revisioned output that states which version supersedes which.

The session key must be stable for the same input and logic. If the key is based on `processing_time` or the current clock, a restart may assign a different ID to the same session. One option is to use the business key and first event time after determining the session; but a late event can change the first timestamp and therefore the ID. We must design how corrections are emitted, not just how an ID is computed.

## 15. Incremental Sessionizer separates raw data, completed sessions, and pending sessions

Sessionization does not have to run in real time. When events are already stored and results may be published after each run, an **Incremental Sessionizer** processes new partitions together with pending state. When results need to be fresher, a **Stateful Sessionizer** keeps open sessions in the processor; choose between them based on acceptable output delay and where state must live.

A batch pipeline may read event-time partitions by hour. In the book's example, a session closes after two hours without a new visit; a typical visit session lasts from several minutes to three hours, so it can touch at most three consecutive partitions. Processing each partition alone can split it. The **Incremental Sessionizer** combines new data with sessions waiting from the previous run. Figure 5-6 shows three storage areas:

1. **Input dataset** holds raw events, usually partitioned by event time.
2. **Pending sessions** hold unfinished sessions for the next run to extend; this is private pipeline state, not a public consumer table.
3. **Completed sessions** hold finished output that can be published to users.

Figure 5-6 shows the flow: read new input together with pending sessions from the previous run; process each session; send completed sessions to public output and return unfinished sessions to pending for the next run. For each entity, the job must handle three cases: no pending session, so start a new one; pending plus new events, so restore and accumulate; or pending with no new events, so restore and check its expiry condition again.

Pending and completed data can have different schemas. Pending data may need an execution ID or recovery fields; completed data needs a stable consumer contract. If unfinished sessions are published, mark them with a flag such as `is_final = false`; otherwise, a consumer may mistake them for final output.

## 16. Each run must restore pending state before deciding the result

For each key, a batch may encounter three cases: create a new session; restore a pending session and add new events; or restore a session with no new events. After applying events in order, a session that has met its completion rule moves to completed output; an active session is written back to pending for the next run.

Each entity passes through three logical states. **Initialization** opens a session when a start event or other opening condition appears; **accumulation** adds new events to a live session, perhaps keeping visited pages in order; **finalization** closes it on an end event or after the inactivity threshold. All three steps use the chosen business key and time basis, not merely the job's run date.

Completion can be a business event such as `checkout` or a period of inactivity. For a gap-based session, the job needs the latest event by event time, not just the end of a partition. SQL windows or group-by can implement much of the logic; a custom map/state step may be needed when a session keeps a page sequence or structured intermediate result.

The batch example in the book turns these three states into a restartable run. The orchestrator cleans the in-scope `completed` and `pending` data in separate tasks before rebuilding sessions. New input is staged in a temporary table for that run; if the session query fails, a retry can reuse the prepared input instead of loading the source again. Staging stabilizes the input, but does not by itself make later writes idempotent.

The query that combines new input with earlier pending sessions first brings both sources to the same schema, then groups by key and time. The example uses `COALESCE` to select an available value, `LEAST`/`GREATEST` to retain the two time bounds, and `ARRAY_CAT` to join page sequences. Recompute the expiration time only when the session has new events. With no new event, the run still restores pending state and checks whether the session has expired. It then makes two writes: open sessions return to `pending`, while expired sessions move to `completed`.

The book uses Airflow's `ds` run date to scope cleanup and associate a run with its data. In an implementation, choose the right identity: `ds` is derived from the logical date and is not a unique identifier for every run; `run_id` identifies a DAG run, while `data_interval_start`/`data_interval_end` describe the data interval it processes. Therefore, the retry key must match the output contract: a retry of the same run should identify the same work, and an intentional backfill must specify which partitions or results it replaces. [Airflow's reference explains these time variables and their scope](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html).

## 17. A session backfill may need to rerun following partitions

Suppose data is partitioned by hour and the gap is two hours. An old event in partition 09 can change a session that continues into partition 10; the result in partition 10 can then affect pending state passed to 11. If we fix only the first input partition but leave downstream pending/completed state in place, new state may be combined with stale output.

For a backfill, identify three scopes separately: **which input is reread**, **which pending/completed data is deleted or replaced**, and **which result is published again**. A simple approach is to clear the related output from the target partition onward and rerun in sequence. Example 5-20 begins with separate orchestrator tasks to clean completed and pending sessions before regenerating them; the SQL details continue on the next page. Selective processing by entity can reduce compute, but requires knowing exactly which keys and sessions are affected. Use an execution ID and stable keys so a retry does not create extra sessions.

Input retention is another limit. If raw events are deleted before a problem is found, we cannot reconstruct an old session accurately from expired pending state alone. The pipeline must decide in advance how long to retain raw events and when a partition is no longer considered correctable.

Replaying every partition after the backfilled point is simple to implement but can become expensive because session outputs depend forward: changing the 09:00 session may change 10:00, then the pending state passed to 11:00. Reprocessing only affected entities can reduce work, but requires accurate entity detection and a more complex backfill path.

## 18. Stateful Sessionizer keeps open sessions in a stream processor's state store

When freshness matters, a streaming pipeline can keep state per session key instead of waiting for the next batch. Each event looks up current state; if the session is still open, it updates it; otherwise, it creates new state. On timeout, the processor emits a completed session and removes the state. We can use a built-in session-window API or a custom stateful operator when the gap needs special rules.

Figure 5-7 separates fast-access state from its recovery copy: the processor works with state in memory, then synchronizes it periodically to more resilient storage. The in-memory copy makes event updates fast; the recovery copy helps restore progress after a failure. These are roles in the design, not a claim that every engine uses the same files or synchronization schedule. In Spark Structured Streaming, state is tied to query progress and checkpoints; the engine's API defines the recovery behavior.

A built-in session window usually expresses a key and an inactivity gap: an event that arrives before or at the threshold extends the current session; once the gap is exceeded, the old session can finish and a later event starts another. It is a concise choice when the API supports the required gap and grouping rules. If update, completion, or output behavior needs more customization, an arbitrary stateful operator is more flexible, but the team must define how state is updated, when it expires, what output is emitted, and how state is handled during recovery. Compare those rules with the late-event and output-correction contract before choosing the API.

The book's stateful API example separates the input/output contract from the session logic. Its declaration specifies the event-time column used for expiry, grouping key, session output schema, pending-state schema, output mode, and timeout type. The stateful function then decides how to accumulate, finalize, and emit sessions. The book uses Spark's `applyInPandasWithState`; starting in Spark 4.0, `transformWithState` is the next-generation replacement for older arbitrary-state APIs. The stateful-mapping idea remains, but do not copy the book's syntax directly into a current Spark version.

A variable gap does not always require a custom operator. Current Spark Structured Streaming lets `session_window` accept a gap expression; some engines can express a per-key gap in their window API, while more complex state/output rules need arbitrary stateful processing. Check the exact engine and version before choosing between a window API and a function that manages state directly. [Spark 4.3 documents session windows, watermarks, and its current stateful APIs](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html).

A checkpoint is not written after every event. In the book's model, a job resumes from its latest successful checkpoint and may reread input not included in it; the book calls this at-least-once processing. An output write may therefore be repeated after a restart. Do not build a session key from the current clock: the same session could receive a different key after restart. Derive identity from stable data, then still define how to replace output if a late event changes the session boundary. An engine's checkpoint guarantee and a sink's idempotency are separate boundaries; see [State stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) and [exactly-once boundaries in streaming](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/).

## 19. Use event-time timeouts to avoid closing a session based on a wall clock

A processing-time timeout relies on the execution clock. If the job is delayed by a write retry, the timeout can still advance while an event has not been processed; a session may close too early relative to business activity. An event-time timeout is tied to input timestamp progress and is often easier to reason about with late data.

Watermarks and event timestamps do not imply one universal timeout formula for every engine. Table 5-4 in the book compares a state-expiration deadline based on the watermark with one based on event time:

| Key | Event time | Watermark-based deadline | Event-time-based deadline | New watermark |
| --- | --- | --- | --- | --- |
| A | 10:00 | 10:10 | 10:10 | 09:59 |
| A | 10:01 | 10:09 | 10:11 | 10:00 |
| A | 10:08 | 10:10 | 10:18 | 10:07 |
| B | 10:15 | 10:17 | 10:25 | 10:14 |

For key A at `10:08`, the new watermark is `10:07`; the two policies set deadlines at `10:10` and `10:18`. The watermark has not passed `10:10` at that point, so the table compares expiration targets rather than saying a timer has fired. If the watermark later advances beyond the earlier deadline, that state may be cleaned before the event-time-based deadline. The two choices can coincide in one row and differ in another. Use the running API's semantics; do not turn the book's Spark illustration into a rule for Flink or Kafka Streams.

In Flink 2.3, an event-time timer fires only when the watermark advances to or beyond its registered timestamp; a processing-time timer fires when the execution clock reaches it. A stalled watermark can therefore keep a session open while the wall clock moves, whereas a processing-time timeout can close it while input is delayed. This is Flink 2.3 behavior; Spark has its own timeout/timer APIs, so verify the version in use. [Flink 2.3 explains ProcessFunction timers for both time bases](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/).

The book’s Example 5-29 uses an **event-time** session window with a 10-minute inactivity gap and 15 minutes of `allowedLateness`; a converter turns the records in each window into the final output structure. These durations are not added together: the 10-minute gap decides which events belong to one period of activity, while the 15 minutes lets a window remain in state after its end so it can accept late events. In Flink 2.3, an event within that lateness period can trigger another firing; for session windows, a late event can also connect windows that have not yet been merged. A consumer must therefore treat an additional firing as an updated result and upsert/deduplicate it, or accept a revisable history. [Flink 2.3 describes session gaps, allowed lateness, late firings, and window merging](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/).

Page 339 returns to Table 5-4 with a concrete point in time: session A has been active for eight minutes; when the first event for B advances the watermark to `10:14`, the watermark-expiration policy may emit A because its target is `10:10`, while the event-time deadline `10:18` is still ahead of the watermark. Example 5-28 shows the main state operation: read the old value, append the new visits, update the timeout, and save the state. It illustrates a state update; its clipped code is not enough to infer a universal timeout formula.

Session gap, allowed lateness, and state-retention time are three different conditions.

## 20. Scaling a stateful job means moving state with its keys

A stateless job can add workers and split the next batch. With sessionization, state for a key must move to the new worker before that worker continues processing the key. Rebalancing may slow or pause processing and take time to restore state; scaling is possible, but it is not as simple as adding a worker for an independent map.

A longer gap also keeps more sessions open for longer, increasing memory/disk, checkpoint, and output latency. A shorter gap reduces cost but may split one business activity into several sessions. Choose the gap to model product behavior; measure key cardinality, open sessions, and event-gap distribution to estimate state size.

## 21. Query ordering does not imply durable write ordering

`ORDER BY event_time` in a query sorts the rows in that query's result. If a pipeline sends several requests to a sink concurrently, a later request can still be acknowledged before an earlier one. To preserve order per entity, define the **scope**: which order is protected—for a user, device, order, or entire stream—and at what boundary the sink protects it.

We usually do not need to serialize every entity. We can process key A and key B in parallel while preserving order among events for the same key. The sink's partition key or ordering key must match the business scope; if one entity is split across two streams, the ordering mechanism cannot reconstruct its shared chronology. The book uses a vehicle fleet: if GPS positions arrive out of time order, a map can show a vehicle moving backward or jumping across obstacles. Here, downstream needs chronology for each vehicle as it reconstructs the route.

## 22. A partially committed bulk request can write a newer event before an older one

Suppose a batch contains three events for the same entity: `10:00`, `10:10`, and `10:20`. The sink accepts `10:20` but rejects the two earlier events due to throttling. If we retry the older events while the next batch is already in flight, a consumer may see `10:20` before `10:00` and `10:10`.

Partial commit differs from a request that either wholly succeeds or wholly fails. Some APIs return a status per record; resending the entire batch may duplicate records that were already written. We must preserve order and identify which records need retry. That connects ordering to idempotency, but the two properties remain different.

The book’s scenario synchronizes visits from embedded pages to each partner’s API. One shared job buffers a **10-minute processing-time window**, computes per-minute aggregates, then flushes each provider/minute group in **event-time order**. Those are separate axes: the ten-minute window batches work to reduce cost, but it does not satisfy the ordering contract for an individual provider and minute. Sorting a request without inspecting per-item results can still let a newer record be written before an older one.

The book lists Kinesis `PutRecords`, DynamoDB `BatchWriteItem`, and the Elasticsearch bulk API as partial-commit examples. Current DynamoDB documentation says the batch as a whole is not atomic and returns unprocessed items in `UnprocessedItems`; Elasticsearch returns a result for each submitted action in `items[]` and sets `errors` when any action fails. Inspect each record’s status and retry only what remains, following the sink’s retry policy; a successful HTTP response does not mean every item was written. [DynamoDB `BatchWriteItem`](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchWriteItem.html) · [Elasticsearch Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk).

## 23. Bin Pack Orderer interleaves keys but puts only one event per key in each batch

The **Bin Pack Orderer** sorts input by grouping key and then event time. It then creates delivery bins with at most one event for each key in each bin. Bins are sent in sequence; the next bin must wait until every record in the current bin is acknowledged.

If key A has `A1`, `A2` and key B has `B1`, `B2`, the first bin contains `A1, B1`; the second contains `A2, B2`. If `B1` succeeds but `A1` fails, retry A1 in the current bin. B2 has not been sent, so it cannot overtake B1; A2 has not been sent, so it cannot overtake A1. Different entities in one bin can still be written in parallel or in a bulk request.

Figure 5-9 gives a concrete trace after sorting by key and then event time:

| Delivery bin | Records grouped together |
| --- | --- |
| 1 | `K1@09:04`, `K2@09:04`, `K3@10:15` |
| 2 | `K1@10:00`, `K2@10:00` |
| 3 | `K1@10:04` |

Each bin contains at most one record per key; the next bin waits until the previous one is complete. The trace also shows an important limit: K3 at `10:15` is in bin 1, before K1/K2 at `10:00` in bin 2. Bin Pack preserves chronology **within each key**; it does not create a global event-time order across independent entities.

In the book’s Spark example, preparation sorts data within each partition and then calls the writer for that partition. The writer walks the rows in order: when `visit_id` changes, it resets the bin index to zero; it appends the current row to the bin at that position, then increments the index. Thus the first record for each visit goes to the first bin, the second to the next. The code panel is clipped, so this describes the visible prose and control flow rather than reconstructing the full code.

This method needs each key’s order to be consistent within the processing scope. A local sort does not create an order across the whole Spark job; if rows for one `visit_id` are split across independent partitions, each partition can build separate bins without knowing about the others. Partition by key before the local sort, or use another mechanism that sends every record for a key to the same writer. The example also keeps a list of bins in task memory before delivery; oversized partitions increase memory pressure, so measure partition size and buffered records.

This pattern reduces requests compared with sending each record separately, but needs sorting and bin-building logic. It preserves order within one execution; it does not by itself solve a whole-pipeline retry after earlier bins were published. A rerun may emit old records after a newer execution has already written newer ones. Retrying an entire bin can also duplicate successful records, so retry individual records using their statuses, use event-ID idempotency at the sink where possible, and define a pipeline-level replay policy.

## 24. FIFO Orderer is simpler but pays in requests and latency

The **FIFO Orderer** sends each record in order and waits for its acknowledgement before sending the next record in the same scope. A bulk API can imitate this if it allows only one request in flight at a time and provides suitable full-commit semantics. Sending one event at a time is simpler than Bin Pack, but adds round trips and usually reduces throughput.

The book’s example filters selected visits and forwards them to another stream in the **processing order** observed by the job. It does not buffer for a bulk request or sort by event time; the contract is “send as soon as the record is seen.” We can send one record through a single-record API or use a bulk request with concurrency set to 1. In either case, the writer waits for an acknowledgement of the current record/request before sending the next one. A bulk API is suitable only when the sink has full-commit semantics or the application explicitly handles each item’s status; concurrency 1 does not make a partially committed batch atomic.

Two in-flight requests can reorder delivery: the request with the newer record may complete first, while the earlier request fails and is retried later. A Kafka producer can avoid this by setting `max.in.flight.requests.per.connection` to 1, or use an idempotent producer within its supported configuration; see the version/client details below. Kinesis needs sequential `PutRecord` calls within the same ordering scope, not an assumption that `PutRecords` provides the same guarantee.

Sending one record at a time requires more round trips than one bulk request and increases latency, especially at high volume. We can run multiple processes across different keys, but each process must own a stable set of keys and write each key sequentially. If two processes receive the same key, their local FIFO order does not establish one shared order.

FIFO only describes send/write order within the defined scope; it does not guarantee exactly-once delivery. If the sink accepted an event but the acknowledgement to the source was lost, a restart may send the event again: ordering may remain correct while a side effect is duplicated. Use an idempotency key, a suitable transaction, or reconciliation for that boundary; see [delivery semantics and exactly-once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) and [idempotency for data updates](/en/notes/messaging/pipeline-idempotency-updates-and-immutable-data/).

## 25. Implementing order depends on the service's semantics

| Service | Mechanism and scope to remember |
| --- | --- |
| Amazon Kinesis Data Streams | `PutRecords` can partially succeed and does not guarantee order. Sequential `PutRecord` calls with the same client and partition key can use `SequenceNumberForOrdering` (the preceding record’s sequence) for strictly increasing sequence numbers in that scope; they do not create a total order across shards. If a stream enables service-managed distribution (`AUTO`), AWS says not to send `SequenceNumberForOrdering`; partition-key ordering does not apply. |
| Google Cloud Pub/Sub | Use the same `ordering_key`, publish messages for that key in the same region, and enable ordering on the subscription. The guarantee is per key; there is no shared order across different keys. Redelivery of one message can cause later messages for that key to be redelivered, so ordering does not remove duplicates. |
| Apache Kafka producer | Kafka 4.1 producer documentation enables idempotence by default if there is no conflicting setting; it requires `acks=all`, retries greater than 0, and `max.in.flight.requests.per.connection ≤ 5`. With idempotence on, allowed in-flight values preserve order within a partition; with idempotence off, retries across multiple in-flight requests can let a later batch appear first. This is a producer/broker guarantee within a partition, not exactly-once for every external side effect. |

Pub/Sub and Kinesis represent order in different ways. In Pub/Sub, an `ordering_key` is a label that groups related messages, such as `customer-42`; it is not the previous message's sequence number. If messages for the same key are published in one region and the subscription has ordering enabled, they are delivered in publish order. A message for `customer-99` may appear before or after them because Pub/Sub defines no order across different keys. When a message is redelivered, later messages for that key may also be delivered again, so consumers still need duplicate handling.

The book's Kinesis example chains sequence numbers across writes. Suppose we write serially with the same client and partition key `customer-42`:

1. Send event A with `PutRecord`; the response returns sequence `sA`.
2. Wait for that response, then send event B with `SequenceNumberForOrdering=sA`; the response returns `sB`.
3. Send event C with `SequenceNumberForOrdering=sB`.

The application passes the sequence it just received for the previous record into the next request. This requires sequential writes within the same scope; sequence numbers are shard-specific and do not create a global order across shards. With `AUTO` distribution, AWS does not apply the partition-key ordering contract and requires that `SequenceNumberForOrdering` not be sent.

Kafka producer idempotence prevents a producer retry from writing another copy of a message to the stream within that producer mechanism's scope. It does not combine a source offset, destination database, or API call into the same transaction. Side effects across systems still need a transaction design or idempotency at each boundary.

The Kafka examples 5-34/5-35 use `queue.buffering.max.ms`, a librdkafka configuration name; current librdkafka documentation says `linger.ms` is an alias for `queue.buffering.max.ms`. Apache Kafka’s Java producer also uses `linger.ms`, but configuration names must be read for the client in use. Do not copy a configuration key between clients just because both describe batch buffering. Kafka 4.1 allows an idempotent producer to have up to five unacknowledged requests; idempotence must be on, `acks=all`, retries must be greater than zero, and concurrency must not exceed five. Without idempotence, retries with multiple in-flight requests can let a later batch commit before an earlier failed batch.

The book's final example increases the batching delay so the buffer has more chance to fill before a request is sent. The trade-off is that an event may wait longer before publication. The batching delay affects latency and request size; `max.in.flight` controls how many requests await acknowledgement. These settings address different parts of throughput and ordering.

APIs and settings change across versions. Before implementation, check the SDK/client and version you actually run. Do not turn a guarantee scoped to a key or partition into a claim that “all data is always ordered.”

## 26. Set the scope of each guarantee before choosing a pattern

| Need | Pattern to consider | What still needs handling |
| --- | --- | --- |
| Add a dimension to an event | Static or Dynamic Joiner | Snapshot, key, effective time, late data, and join state |
| Keep raw and computed values in one data contract | Wrapper | Schema evolution, size, and how consumers read both parts |
| Record execution context for operators, not end users | Metadata Decorator | Per-row/file grain, access, and storage capabilities |
| Build sessions continuously in batch | Incremental Sessionizer | Pending state, rerunning later partitions, idempotent writes |
| Build low-latency sessions in a stream | Stateful Sessionizer | Checkpoints, state expiration, watermarks, rebalancing, and output corrections |
| Preserve order with partial bulk success | Bin Pack Orderer | Per-record retries, execution retry, and duplicates |
| Preserve order with simpler logic | FIFO Orderer | Throughput, lost acknowledgements, and duplicate effects |

A pattern protects one boundary. Wrapper does not make a schema evolve safely by itself; a watermark does not prove a source has finished sending; Bin Pack does not make a whole-pipeline retry exactly-once; FIFO does not replace consumer idempotency. Attach every guarantee to a specific key, execution, partition, state, or transaction.

Across Chapter 5, value-changing patterns take two broad directions. Enrichment and decoration add context or a consistent representation. Aggregation reduces detail to make data easier to understand, either locally or across a distributed environment; sessionization summarizes activity using patterns adapted to incremental batch workloads or real-time streams. Ordering is a separate output requirement: Bin Pack coordinates writes in batches, while FIFO trades additional network exchanges for a simpler sending sequence. These patterns rely on error handling and idempotency when retries occur. Chapter 6 takes the next step: connecting and coordinating the data-producing stages as a data flow.

## 27. Check your understanding: can an old event merge two sessions?

User `u-7` has events at `09:40` and `10:30`, with a 30-minute gap. They initially create two sessions. An event at `10:05` then arrives at `10:40`. Explain the result if state is still retained and the event is accepted, then consider what happens if state has expired.

**Answer.** In event-time order, `09:40 → 10:05` is 25 minutes and `10:05 → 10:30` is also 25 minutes. Neither gap exceeds the threshold, so all three events form one session. If the processor has already deleted its state or the lateness policy rejects the event, the current streaming run may not merge them; we need a late-data path or a backfill of affected partitions, then must update/delete the two already-published results. The same event can therefore produce different results depending on whether its state is still alive—retention is part of the observable semantics.

## 28. Sources and scope

This note adapts the relevant parts of Chapter 5, “Data Value Design Patterns,” in *Data Engineering Design Patterns*, PDF pp. 259–358, including the summary on pp. 357–358: Static/Dynamic Joiner (expanded in W195), Wrapper, Metadata Decorator, Local/Distributed Aggregator (W194), Incremental/Stateful Sessionizer, Bin Pack Orderer, FIFO Orderer, their examples, Figures 5-4, 5-6, 5-8, and 5-9, and Tables 5-1 through 5-4. Some patterns overlap, so each mechanism is explained in its linked specialist note instead of being copied in full.

Product behavior was checked against official documentation accessed on 2026-11-04: [Spark SQL `named_struct`/`struct` 4.3.0](https://spark.apache.org/docs/4.3.0/api/sql/struct-functions/), [Spark Structured Streaming–Kafka 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-kafka-integration.html), [Spark Structured Streaming state store 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html), [Spark `transformWithState` 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-transform-with-state.html), [Airflow template variables](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html), [Kafka 4.1 `ProducerRecord`](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [Kafka producer configuration](https://kafka.apache.org/41/generated/producer_config.html), [Kinesis PutRecord](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecord.html) and [PutRecords](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecords.html), [Cloud Storage object metadata](https://docs.cloud.google.com/storage/docs/metadata), [PostgreSQL 18 privileges](https://www.postgresql.org/docs/18/ddl-priv.html) and [`CREATE VIEW`](https://www.postgresql.org/docs/18/sql-createview.html), [Pub/Sub message ordering](https://docs.cloud.google.com/pubsub/docs/ordering), and [Flink 2.3 windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/), [Flink 2.3 `ProcessFunction` timers](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/), [Flink 2.3 stateful stream processing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/stateful-stream-processing/), and [checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpoints/), [DynamoDB `BatchWriteItem`](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchWriteItem.html), the [Elasticsearch Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk), [Kafka 4.1 producer configuration](https://kafka.apache.org/41/configuration/producer-configs/), [librdkafka configuration](https://docs.confluent.io/platform/current/clients/librdkafka/html/md_CONFIGURATION.html), and [Kinesis producer behavior with service-managed distribution](https://docs.aws.amazon.com/streams/latest/dev/service-managed-pk-producing-behavior.html). Patterns in the book describe pipeline organization; a product API can differ by version and does not automatically provide the same guarantee.
