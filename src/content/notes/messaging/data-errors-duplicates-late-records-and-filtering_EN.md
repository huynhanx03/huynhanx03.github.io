---
title: "Error Records, Duplicates, Late Data, and Filtering"
category: "Messaging"
tags: ["messaging", "data-quality", "dead-letter", "deduplication", "late-data"]
description: "Follow a record from failure through quarantine, repair, replay, or rejection; understand the limits of deduplication, watermarks, backfills, filter counters, and checkpoints."
updated: 2026-11-04
translationKey: "messaging/data-errors-duplicates-late-records-and-filtering"
draft: false
---

A pipeline receives a file of events each day. Some records have the wrong format, some events are sent again after a network interruption, some data arrives after a report has been finalized, and a filter was just changed but now rejects most valid records. If we only choose between “stop the whole pipeline” and “ignore every error,” both choices can cause harm: one stops new data from flowing, while the other makes the numbers look normal even though data is missing.

This note follows four separate questions: which records cannot be processed, whether two records represent the same occurrence, where late records should go, and which condition rejected them. Finally, it connects these decisions to checkpointing and recovery. The patterns do not replace one another: a dead-letter path preserves failures; deduplication limits repeated processing; a late-data policy manages business time; filter counters expose filtering decisions; and checkpoints record progress.

For a deeper explanation of watermarks and event time, read [Event time, processing time, and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/). State recovery, changelogs, and checkpoints are covered in [State stores, checkpoints, and pipeline recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/); the boundary between retries, transactions, and exactly-once is covered in [Pipeline correctness and exactly-once](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/).

## 1. A record can be wrong in several different ways

“Data error” is not a single kind of incident. A payload may be unreadable because its JSON is malformed; a field may not match the schema; a value may parse but violate a business rule; an event may be valid but arrive after a window has closed; two deliveries may create a duplicate; or a syntactically valid filter may have the wrong meaning and reject good data.

It helps to distinguish three layers:

| Layer | Example | Question to answer |
| --- | --- | --- |
| Technical failure | A database is briefly unavailable, or a worker runs out of memory | Is it safe to retry? |
| Invalid record | A missing event ID, or an amount that cannot be parsed | Can this record be isolated while processing continues? |
| Wrong meaning or rule | A filter rejects valid orders, or late data changes an old day | Who decides what is correct, and how should downstream data be repaired? |

If we put all three into one “error handler,” we may retry a poison record forever, ignore a serious infrastructure failure, or turn a business-data discrepancy into an alert no one owns.

## 2. Transient errors differ from poison records

Transient errors may resolve on their own: a short timeout, a reset connection, or an overloaded destination. Bounded retries with backoff can help, as long as retrying the operation does not repeat a side effect.

A nontransient error will not disappear if we send the same input again. Examples include malformed JSON, an invalid date, or a string in an amount field when the pipeline expects a decimal. Such a record is often called a poison record. Repeated retries only keep the pipeline stopped at the same record or block later records.

Before choosing an action, ask whether the failure is infrastructure or content; whether a retry can fix it or the data/code must change; whether a retry can duplicate a side effect; and whether the input will still exist when we want to try again.

## 3. Fail-fast and continue-processing both have costs

Fail-fast stops the pipeline at the first error. This keeps one property easy to understand: downstream consumers receive no more data beyond a position the pipeline could not process. But in a long-running job, one bad record can stop the whole stream, grow the backlog, and turn a small data issue into a large operational incident.

Continuing with valid records avoids blocking the flow on a small number of bad inputs. The tradeoff is that downstream may see an incomplete state. If the rejected record is a financial transaction or an important change, “the pipeline is green” does not mean the result is correct.

Choose behavior from the data contract. The pipeline may continue while isolating records, but it should monitor their count and rate; it may stop publication when errors exceed a threshold; and it should state which reports are provisional until the errors are resolved.

## 4. Dead-Letter keeps unprocessable records outside the main path

The Dead-Letter pattern starts at places where processing can fail: parsing, validation, field mapping, service calls, or destination writes. When a record cannot continue, the pipeline attaches failure context and writes it to a separate destination instead of losing track of it.

The book’s example copies a Kafka topic into object storage. A poison record stops the job; for three days, an operator restarts the job and adjusts the checkpoint offset to get past it. That may keep progress moving, but it can remove the record from the result without leaving evidence to investigate. Dead-Letter separates two tasks: valid records continue to the destination, while the failed record is preserved for repair and replay.

A useful dead-letter record usually keeps:

- The original payload, or an appropriately protected copy.
- The error code and the processing stage where it occurred.
- Receipt time, event time when available, and source position.
- Pipeline or schema name/version needed to reproduce the failure.
- A record or event ID that reconnects it to the main flow.
- Attempt count and replay status metadata.

The book calls adding failure context beside a payload **Metadata Decorator**: retain the record for investigation and add where it failed and why it was rejected. Preserve the original data needed for diagnosis, but filter or mask sensitive fields before storing it.

The destination can be a broker or object storage, depending on throughput, retention, cost, and access requirements. Each failed record adds a write, so a DLQ also increases I/O load and storage cost; account for that when choosing the destination. Error storage needs durability and monitoring too. If the dead-letter store fails at the same time as the main pipeline, records can disappear just when we need to preserve them most.

## 5. How we isolate a record depends on where processing fails

In imperative code, we can put error handling around parsing or transformation. A data framework may provide a side output that routes invalid records to a separate sink. In SQL or a declarative API, a “safe” function may return NULL instead of throwing an exception; in that case, we must validate the result instead of only catching exceptions.

The important point is to catch the error at the correct boundary. If we inspect only after part of the data has already been written, we may isolate the record but leave a partial side effect behind. If we catch every exception at the top and continue, we may also hide programming errors such as a violated invariant or a serious bug.

The book illustrates this with Apache Flink side outputs: a mapping function catches a per-record failure and sends the failed input to a separate output, which is written to its own Kafka topic; valid records go to the main sink. With Spark SQL and Delta Lake, `CONCAT` may return NULL when an input is missing instead of throwing an exception. The query creates a validation flag, calls `.persist()` on the intermediate result so the transformation is not run twice, then writes valid and invalid branches to separate destinations. Building try-catch-style handling manually in SQL can be verbose and hard to maintain; these examples illustrate two API styles, not shared configuration for every version.

Error context should be sufficient for investigation without exposing secrets. Do not write access tokens, passwords, or all sensitive payload fields into logs or a dead-letter store simply because it is convenient.

## 6. Dead-letter needs monitoring and a repair path

Storing failures is only half the work. The system should alert when the DLQ starts growing, measure error rates by source/schema/version, and name who owns classification. A few isolated failures may be ordinary dirty input; a sudden increase may indicate a producer schema change or a new deployment that broke the parser.

A replay process should first address the cause: change the data, parser, or mapping; validate the repaired record; then send it through a bounded replay job. Do not write DLQ records directly into the main sink unless identity is preserved and the write is known to be idempotent. Track “accepted into DLQ,” “repaired,” “replayed,” and “confirmed at destination” as separate states.

To help downstream recognize a replay, add a flag such as `was_dead_lettered`, or keep richer metadata such as the job name, version, and replay time. A consumer may filter those records separately or track their origin; filtering alone does not repair aggregates computed earlier.

A business may decide that it can lose a small portion of bad data and skip replay. That decision should be explicit. “Not replayed” is a completeness decision, not a default success state.

## 7. Batch and streaming see the data set differently

A stream processes records as they arrive; a bad record is often written individually when detected. A batch processes a data set, so it can group several failed records into one write, or fail the entire batch if correctness requires every row to be valid. Figure 3-1 shows the same flow for both: valid records reach the main data set, errors branch to a monitored Dead-Letter store, and replay is an optional pipeline that returns repaired records.

This changes how deduplication works too. A batch can define its scope as the current file or run, so “this record was already seen” can mean within the data set being processed. A stream is unbounded; the system must decide how long to retain evidence that it has seen a key.

Do not describe both behaviors with the same configuration without stating the scope. A batch rerun may inspect every record for the day; a stateful stream may remember keys only for a finite window.

## 8. A DLQ does not make the pipeline correct by itself

If a job continues despite errors, new data may still reach consumers. Those consumers may produce reports, aggregates, or features without knowing that some input is held outside the main flow. When a record is replayed later, old output may need to be recomputed.

Choose a contract: downstream may use provisional data and receive a backfill notification; downstream reads a partition only after a marker says it is complete; or the pipeline withholds publication when the error rate exceeds a threshold. Publication readiness is explained in [Bringing data into a system: full loads, incremental loads, and readiness](/en/notes/messaging/data-ingestion-full-incremental-and-readiness/).

A large DLQ is not only a producer problem. It changes data-set completeness and must appear in the SLA, dashboard, and communication with data users.

## 9. Replay can create a backfill snowball

Replay may add a record to a partition that downstream has already processed. Suppose consumer A has already aggregated the partition for day 15, and consumer B reads that result to refresh a dashboard. A DLQ replay later adds a record for day 15. If A updates its partition correctly, B may still keep the old result. If B also requires consistency, it must know that day 15 changed and run again.

Figure 3-2 shows how a backfill at the first pipeline can trigger backfills in every downstream consumer, including indirect branches. This is a “backfill snowball”: each layer may need to recompute the dependent data it has already consumed. Skipping replay is the simplest option, but it loses the dead-lettered record. Replay may make the source data set complete while leaving downstream results inconsistent if consumers do not or cannot backfill. Neither choice is free.

Preserve the origin of replayed data—such as replay ID, replay time, and pipeline version—so downstream can decide whether to filter, merge, or recompute it.

## 10. Late replay can also break ordering

Imagine an IoT sensor that emits an event every minute while a consumer closes a session after five minutes of inactivity. If events are quarantined for five consecutive minutes, the consumer sees silence and may close the session while data is still missing. Ordering can also reverse: if 10:00 and 10:02 are written first and 10:01 is replayed later, the sink observes 10:00, 10:02, 10:01. In a “latest value” table, an old event may overwrite new state; in sessionization, a closed session may be missing an event.

When order matters, preserve event time, source position, or version; do not assume replay order is business order. The sink may need to compare a sequence/version before updating, or a consumer may need to apply the correction by key.

A DLQ preserves a failed record. It does not automatically solve ordering, completeness, or consistency of an output that has already been published.

## 11. Errors hidden by “safe” functions still need classification

A safe SQL function may return NULL instead of throwing an error. If the input is present but the output becomes NULL, that may indicate a processing error that should be quarantined. To distinguish the two, retain input and output or create an explicit validation status column. Check each function’s rules: some return NULL because an input was already NULL, so a NULL output alone does not prove the record is invalid.

For example, a string-concatenation operation may return NULL if one piece is absent. That may mean “name not provided” or “transformation failed”; only the data contract can tell us which. Do not infer failure merely from NULL if NULL is valid, and do not treat NULL as valid if it hides a conversion failure.

Queries with safe transformations often need more explicit validation logic. If classification becomes hard to read, separate validation into a step and preserve intermediate results so we can explain why each record took a particular branch.

## 12. A duplicate is an identity question, not just matching payload

Two byte-identical records are not necessarily the same event; two different payloads are not necessarily different events. Deduplication needs a meaningful identity attribute: event ID, source transaction ID, or a business key combined with version/sequence. Choosing the wrong key can merge two valid events or keep a retry as a second occurrence.

Distinguish an entity key from an event ID. An entity key such as order_id answers “which order state is this?” An event ID answers “which change is this?” One order may have many events; deduplicating by order_id can accidentally delete valid updates.

If a producer retries the same occurrence, it should send a stable ID across attempts. If every retry creates a new ID, the consumer cannot reliably tell whether the records are one occurrence or two.

## 13. The Windowed Deduplicator limits the duplicate search scope

The book starts from an operational fact: producers often retry after transient failures, so the same event may be delivered more than once. Deduplication lets data count one occurrence within a chosen scope; it does not turn at-least-once delivery into exactly-once. Before choosing an API, answer two questions: **which key tells us two rows are the same occurrence**, and **from when until when do we remember that we have seen the key**?

For a batch, the scope is usually the entire data set in the current run. This is an implicit global window, not a time window that must be declared in code. Comparing against historical batches requires data or state outside the current set, which increases computation and lookup time.

`DISTINCT` removes rows that match across all columns. An API such as Spark `dropDuplicates(subset)` lets us choose the comparison columns; the book’s example uses the full schema when `subset` is omitted. In SQL, we can partition rows by the key with `ROW_NUMBER() OVER (PARTITION BY ...)` and keep row 1. If we need the newest version, order by a clear version or sequence; selecting one row for a duplicate key without defining the order may retain the wrong version.

With a stream, there is no end point at which the system can collect the full data set and compare all rows. A deduplicator therefore remembers previously seen keys in a finite period using a **state store**. Figure 3-3 describes one processing cycle:

1. Build a stable deduplication key from the chosen attributes and ask the state store whether it has appeared.
2. If it has, mark the row as a duplicate and keep it out of the main processing step.
3. If it has not, let the row continue.
4. Save the processed key so a later retry within the active scope can be recognized.

For example, if `event_id=E42` arrives twice inside the configured deduplication scope, the second occurrence can be dropped. Once that key’s state expires, a later retry may look like a first occurrence because the pipeline no longer has evidence of the earlier one. The exact start and end of the scope depend on the engine and its event-time/watermark policy; do not assume every system measures the window from record receipt.

With Spark Structured Streaming, `dropDuplicates` can maintain state across triggers; without a watermark, that state may need to retain every key seen. `dropDuplicatesWithinWatermark` supports deduplication by selected keys within a watermark bound, but it is only for streaming DataFrames with a watermark. The example below shows the current API available since Spark 3.5:

```python
deduplicated = (
    events
    .withWatermark("event_time", "2 hours")
    .dropDuplicatesWithinWatermark(["event_id"])
)
```

**The book’s Spark example continues on p.126:**

```python
.withWatermark("visit_time", "10 minutes")
.dropDuplicates(["visit_id", "visit_time"])
.drop("visit_time", "visit_id")
```

Here, `visit_time` is both the event-time field used by the watermark and part of the deduplication key with `visit_id`. The example drops both columns from the output afterwards. Because the pair forms the comparison key, do not silently replace it with a different key unless that matches the event identity in the data. The `10 minutes` value is the book’s example configuration, not a default or a general guarantee across Spark versions.

This example uses the standard Structured Streaming API; Spark 4.3.0 Real-time Mode does not currently support `dropDuplicatesWithinWatermark`.

For this API, Spark documents deduplication when the event-time distance between the earliest and latest duplicate is smaller than the configured delay threshold; rows older than the watermark may be dropped. The watermark therefore limits dedup state in this pattern and sets a late-data boundary. The [event-time and watermark note](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains watermark and late-data policy in full; version-pinned current Spark docs are linked at the end of this note.

A short window uses less state but may miss late retries; a longer one retains more retries but increases state size, I/O, and recovery time. Choose the bound from observed retry delays, the business contract, and the state budget, then measure duplicates that arrive beyond it.

## 14. Choosing which record wins is also a decision

If the same event ID appears twice with different payloads, keeping the first may hide a correction; keeping the last may allow stale data to overwrite new data. Define a rule: reject the conflict, choose the highest sequence, choose the latest source version, or send both to investigation.

A batch can sort by source version or ingestion time and select a candidate according to the rule. In a stream, if the later record arrives after the deduplication window, a correction/idempotency mechanism is needed instead of expecting dedup state to retain all history.

Deduplication cannot create a reliable event ID. If the input only has an entity key and a low-resolution timestamp, two valid updates may look like duplicates; the source may need to provide a sequence or a more suitable composite identity.

## 15. A state store trades capacity, latency, and durability

The state store must answer “have we seen this key?” quickly and record new keys. The book distinguishes three ways to place that state; each trades access speed for durability and cost:

| State-store type | How it works | Benefit and limitation |
| --- | --- | --- |
| Local | Keeps state in a worker’s memory | Fastest lookup; if the worker fails and there is no recovery path, dedup history may be lost. |
| Local with persistence | Keeps the main state in memory while writing it to remote storage | Keeps normal access fast and provides a recovery source. Persisting after every update costs more time; persisting less often reduces overhead but leaves older recoverable state. |
| Remote | Reads and writes state directly in a remote store | Can keep state independent of the worker, but each lookup adds network latency and service cost. |

The persistence interval determines how many recent updates are protected when a job stops unexpectedly. If the output has been written but state has not been durably saved, a restart may process the occurrence again; the exact recovery behavior depends on the framework and commit boundary. A state store therefore does not create exactly-once effects by itself.

State also needs an expiration rule. Event time fits when source timestamps are trustworthy and the business cares about when an event happened; processing time is simpler but only tells us when the pipeline received it. A watermark or TTL helps remove old keys, but a duplicate that arrives after its key is removed may be processed as new. Measure state size, new-key rate, expired state, restore time, and late duplicates; throughput alone does not reveal deduplication reliability.

## 16. Deduplication is not exactly-once delivery

Deduplication limits how many times the processing logic accepts an occurrence within its scope; it does not guarantee one message delivery or one side effect. The book notes that a runtime error can restart a job and cause it to reread previously processed records even when deduplication logic exists. If output and deduplication state are not committed in the same transaction, a restart may repeat the side effect or may no longer have state that identifies the earlier processing.

Exactly-once processing, exactly-once delivery, and exactly-once effect are three different guarantees. Producer and consumer retries are still useful for recovering transient failures; downstream systems must then tolerate the same occurrence arriving again. A practical approach is to make the destination operation idempotent: writing the same event ID more than once still produces the same final state. A non-idempotent effect needs a shared transaction or a durable inbox/deduplication mechanism at the destination.

## 17. Event time and processing time answer different questions

Event time says when the event happened according to the source. Processing time says when the pipeline handled it. An event that happened at 10:01 but arrived at 11:20 has processing time 11:20 and event time 10:01. Calling it “late” requires comparing it with event-time progress, not just looking at the receipt timestamp.

A source may send a bad timestamp, a skewed clock, or a timestamp for the correction rather than the original event. Before applying a watermark, define who writes event time, which time zone is used, its precision, and whether a producer can legitimately send an old event.

The detailed explanation of timestamps, partition progress, lateness, and watermarks is in the linked event-time note.

## 18. A Late Data Detector needs a bounded progress marker

A Late Data Detector selects an event-time attribute, tracks partition progress, then subtracts an allowed-lateness interval to create a watermark. A watermark is the point before which the system temporarily assumes that events are unlikely to arrive. It does not prove that no late event will ever come; it is an operational decision about when to close a window or clean up state.

A common strategy is to take the maximum event time seen within each partition so that partition progress does not move backward. Overall pipeline progress can then be the minimum across partitions to follow the slowest one, or the maximum to follow the fastest. The minimum preserves more data but may increase buffering; the maximum reduces buffering while increasing the risk of dropping records from a slow source. A watermark is commonly the chosen progress point minus allowed lateness. The right choice depends on idle sources, event-time skew, and acceptable data loss.

Watch for two opposite failure modes. MIN can pull the **candidate** watermark backward when late data is reintegrated; if the new candidate is confused with an already-emitted output watermark, the job may have to reopen old state. If the candidate remains stuck in the past, state is also hard to clean up. MAX can move too fast: the book gives an example where four of five sources deliver data 40 minutes later than the remaining source, so records from the slow sources are at risk of being treated as late. No single aggregation strategy fits every source. Measure late-event volume by source and keep an integration path for large skews; the [event-time and watermark note](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains the watermark mechanics and MIN/MAX choices.

When a late event is detected, we may drop it, emit a side output, quarantine it, or integrate it later. Keep “late but valid” separate from “malformed”; they have different causes and repair paths.

Detection and capture are separate capabilities. This book section describes Spark as able to identify and then ignore an event that is too late, while Flink can expose such data through a side output; this reflects the APIs at the time of writing. With Flink 2.3 DataStream windows, `allowedLateness` can retain state after the main firing for late firings, while events beyond that limit can be routed to a side output. Window state is cleaned up when the watermark passes the window end plus the lateness interval. The [event-time and watermark note](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains watermark progress, combining multiple inputs, and the limits of its guarantees.

## 19. The Static Late Data Integrator uses a fixed lookback

The Late Data Detector identifies records that arrived late and may route them to a separate path. The Static Late Data Integrator answers the next question: which partitions should each job execution reread so those valid records affect the result? Dropping late data simplifies the pipeline, but if it represents a significant share of the data—such as half of an online store's orders—it must be captured and integrated. This pattern fits a fixed lateness bound. It does not replace a watermark, prove that a source has delivered all data, or automatically catch a record outside the lookback.

The [event-time and watermark note](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains how to select event time and why a watermark does not prove that a source has delivered all its history. Here we focus on the batch step that rereads partitions after late data has been captured.

**Define the range precisely.** State whether the lookback is measured in calendar days or elapsed time, whether it uses event time or processing time, whether it includes the current partition, and whether its endpoints are inclusive. In the book's example, a daily job allows late events to be integrated for up to 15 days but processes only the current partition, so it ignores records from older partitions that are still inside that bound. A static lookback fixes this by rerunning previous partitions. The next example uses a 14-day lookback for 2024-12-31: reread 2024-12-17 through 2024-12-30 and the current day; a record from 2024-12-15 is outside the interval. This demonstrates a specific bound; it is not a formula equating a “15-day lateness allowance” with a “14-day lookback.”

**Choose where integration happens in the pipeline.** Figure 3-6 shows three approaches:

| Strategy | Order | Useful when | Tradeoff to consider |
| --- | --- | --- | --- |
| Sequential, late data first | Integrate older partitions, then process the current partition | The current result depends on corrected history | New data may wait for the backfill |
| Sequential, current partition first | Publish the current partition, then integrate older partitions | A stateless pipeline should release current data first | Historical results are corrected later, so consumers need to understand the update |
| Parallel | Process the current partition and late data at the same time | A stateless pipeline wants to reduce waiting | If both branches write overlapping output, define how results are merged or replaced |

The first two points come directly from the book: a stateful pipeline whose next run depends on previous results should integrate history first to obtain valid state; a stateless pipeline can use all three approaches. If current data must be delivered first, the book suggests integrating late data in parallel or afterwards. The pattern can improve correctness but adds workflow complexity. Whether the branches can collide on output is an engineering consequence to resolve in the specific design, not a guarantee in the figure.

**The lookback also changes how backfills work.** With a four-day window, Table 3-3 lists the historical partitions included in each run:

| Rerun date | Historical dates processed again |
| --- | --- |
| 2024-10-10 | 2024-10-09, 2024-10-08, 2024-10-07, 2024-10-06 |
| 2024-10-11 | 2024-10-10, 2024-10-09, 2024-10-08, 2024-10-07 |
| 2024-10-12 | 2024-10-11, 2024-10-10, 2024-10-09, 2024-10-08 |

Replaying all three executions rereads and rewrites several dates. Before a backfill, identify the partition that needs correction and select the executions whose lookbacks cover that range. The continuation immediately after the table says that, for the example, rerunning only the 2024-10-12 execution is enough instead of replaying all three days. This reduces runs only when the latest execution actually covers the partition to be corrected. If reruns create output, use replacement/upsert semantics or make the operation idempotent so a repeated run does not add the data twice.

**Keep backfills inside the same workflow.** Figure 3-7 warns against letting each old partition trigger a separate pipeline. Independent runs can overlap and repeat the problem shown in Table 3-3. Let the main pipeline create backfill tasks as part of the same workflow so their order and scope are visible together.

A fixed lookback can also scan dates with no late data. A control task can run the integration step only when late data is detected; if the goal is to select exactly which partitions changed, consider the Dynamic Late Data Integrator in the next section. This pattern needs a meaningful time boundary: without time partitions or another time concept to compare, it cannot determine which records are late in this way.

The book's Airflow example uses **Dynamic Task Mapping** to create tasks at runtime: after loading the current partition, the workflow creates one task for each date in a two-day lookback and calls `expand(...)`. This is still a **static two-day lookback**. “Dynamic” in the Airflow feature name means that the number of tasks is expanded from runtime data; it does not mean the system discovers which partitions contain late data. Current Airflow documentation describes expansion from a list or dictionary returned by an upstream task, with limits on the number of mapped tasks and the number that may run concurrently. Check the limits for the Airflow version you deploy ([Dynamic Task Mapping, Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html)).
## 20. The Dynamic Late Data Integrator runs only changed partitions

A 15-day lookback may no longer meet the requirement when a product wants to include even older records. Widening the fixed window scans more unchanged partitions and still introduces a new cutoff. The Dynamic Late Data Integrator replaces that fixed window with the list of partitions that actually changed since their last integration.

**Track each partition.** Table 3-4 stores `last_processed_time` and `last_update_time`. In the book's example, partition `2024-12-17` was processed at `2024-12-17T10:20` and last updated at `2024-12-17T03:00`, so it has no update since processing. Partition `2024-12-18` was processed at `2024-12-18T09:55` and updated at `2024-12-20T10:12`, so it needs a backfill. Example 3-15 uses the condition `last_update_time > last_processed_time`.

**Place detection and state updates in the pipeline.** Figure 3-8 puts processing the current partition and updating its successful marker in the workflow, then generates tasks for old partitions that need integration; each task advances progress after successful processing. Do not advance the processed marker before the output is written successfully, or a later run may incorrectly believe the partition has been repaired. A query that detects changed partitions creates a candidate list; it does not claim a partition or prevent two concurrent executions from backfilling it.

**Choose the right update signal.** The book names BigQuery and Apache Iceberg as systems with partition metadata. Field names have changed across versions: current BigQuery documentation uses `last_modified_time` in `INFORMATION_SCHEMA.PARTITIONS` (the book says `last_modified_timestamp`). This field reflects data written or modified in a partition, but not every record-deletion operation is reflected, and queries on the view are limited to 1,000 tables. Treat it as a useful signal with known limits, not as complete evidence of event time ([BigQuery `INFORMATION_SCHEMA.PARTITIONS`](https://docs.cloud.google.com/bigquery/docs/information-schema-partitions)). Current Iceberg Spark documentation shows `last_updated_at` in the `partitions` metadata table; this describes snapshot/storage metadata and delete files, not a substitute for a business timestamp ([Apache Iceberg Spark metadata tables](https://iceberg.apache.org/docs/latest/spark-queries/#partitions)). If storage does not expose a reliable enough signal, the pipeline must track partition changes itself.

**A backfill does not always need to rewrite a whole partition.** If the affected entities are known precisely, the pipeline can overwrite only their output instead. This saves resources but is harder to implement because it must identify the correct entity set and repair every dependent aggregate.

The dynamic pattern avoids rescanning unchanged partitions, but still has compute cost and requires enough history to remain available. Concurrent executions may select the same partition and create duplicate backfill runs. **Finding a partition does not mean a run has claimed it.** Two runs can read the same dirty row before either updates state.

**Mark a partition before generating its backfill task.** Figure 3-9 and Example 3-16 add an `is_processed` flag to the state table. The condition for selecting an older partition is:

```sql
last_update_time > last_processed_time
AND partition < current_partition
AND is_processed = false
```

The column names here are normalized for readability. In the book, the first task in each pipeline marks the current partition as being processed. The task that generates the backfill list selects older partitions that are not marked, then updates their flags before creating work. The next run therefore does not select partitions that have already been assigned. After output is written successfully, the processing task updates `last_processed_time` and resets the flag to `false`; if storage later records another update, the partition becomes eligible again. Here, `true` means reserved/in progress, not that the backfill output has completed.

The chapter's closing footnote suggests storing `last_update_time` at partition level alongside `last_processed_time`. Keeping both markers together makes it easier for readers and maintainers to see whether a data change came after the last integration. This is a readability and maintenance benefit; placing the fields together does not make their update atomic, claim the partition for one worker, or prove that output was written successfully. Those guarantees still depend on write ordering, the claim mechanism, and the pipeline's commit boundary.

| Partition state | `is_processed` | Condition and next step |
| --- | --- | --- |
| No new change | `false` | `last_update_time <= last_processed_time`; no backfill is needed yet. |
| Changed and unclaimed | `false` | `last_update_time > last_processed_time`; the list-generating task may claim this old partition. |
| Claimed for processing | `true` | Later list-generating tasks skip it until processing finishes. |
| Output written successfully | `false` | Advance `last_processed_time`; a later change can make it eligible again. |

This relies on the list-generating task being serialized and on its state update becoming durable before the next run reads it. If independent coordinators can claim concurrently, a separate `SELECT` followed by an `UPDATE` may not be atomic. In that case, the storage needs a conditional claim in a transaction/CAS or a lease with an owner and expiry; the system also needs a way to find and handle expired claims.

**Serialize only the tasks that protect shared state.** The Airflow example sets `depends_on_past` on the partition-marker task and the backfill-list generator. Airflow documents this as requiring the corresponding task instance in the previous run to succeed before the next run's instance proceeds; the first run has no previous task to wait for. Tasks without that dependency may still run in parallel, as shown by the lighter boxes in Figure 3-10. Backfill tasks can be part of the main pipeline or launched as complete separate pipelines, but splitting them into another DAG does not by itself prevent two executions from claiming the same partition.

Example 3-20 shows two separate controls: the DAG allows up to five active runs (`max_active_runs=5`) and defaults `depends_on_past` to `False`, while the partition-marker and backfill-list tasks explicitly set `depends_on_past=True`. The DAG can therefore retain run-level concurrency while the tasks that protect shared state are ordered across runs. This is the book's illustrative configuration; verify the semantics and limits for the Airflow version you operate.

Serialization has an operational cost. If the task that generates the backfill list fails, later instances of that task may keep waiting for the previous run, leaving the pipeline stuck in progress until an operator investigates and unblocks it. Do not simply clear the wait state: first determine which partitions were claimed, which outputs were written, and which progress markers advanced, so a retry neither skips nor duplicates work.

**Keep each execution's work list separate.** The Delta Lake example on pp.162–164 uses transaction-log versions instead of modification times: it reads added/removed files with `dataChange`, groups the latest version by partition, and compares it with `last_processed_version`. A timestamped configuration file per execution prevents two runs from overwriting each other's partition list. A per-run file isolates the input to task mapping; it does not replace state-table claims, retry-safe output, or a recovery policy for abandoned reservations.

The book's snippet uses the Scala `DeltaLog` class and describes these as Delta Lake-specific Scala classes, so treat that code as implementation-dependent rather than a stable API to copy verbatim. Current Delta documentation describes **Change Data Feed (CDF)** for reading row-level changes when the feature is enabled; CDF records only changes made after enablement, and its data is subject to retention and `VACUUM`. `DESCRIBE HISTORY` exposes table operations and versions, but commit history alone does not identify the complete set of affected partitions. Choose an API for the Delta version you run, and retain log/change data for at least as long as the correction horizon your system promises ([Delta Change Data Feed](https://docs.delta.io/delta-change-data-feed/), [Delta table history](https://docs.delta.io/delta-utility/)).

The following Airflow example reads the current run's work-list file and creates arguments for historical executions. In the visible part of the code, each event-time partition is paired with an `execution_date` and a distinct `trigger_run_id`; this routes a backfill to the intended partition and gives the execution its own identity. Parameter names, DAG-triggering APIs, and historical-run semantics depend on the Airflow version, so check the versioned documentation before copying the example's API.

Airflow Dynamic Task Mapping only creates tasks from a runtime list; it does not discover changed partitions or guarantee exclusive claims. In Airflow 3.3.2, an upstream list/dict is expanded into task instances; the default `max_map_length` is 1024, and `max_active_tis_per_dag` limits concurrent task instances across active DagRuns. An empty list creates zero task instances and marks the mapped task `SKIPPED`. These are limits of the current documented version, not properties of the pattern ([Airflow Dynamic Task Mapping](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html), [Airflow `depends_on_past`](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html)).
## 21. Late backfills may require rebuilding dependent steps

For a stateless pipeline, overwriting a changed partition may be enough when output partitions are independent. A backfill can also spread across pipelines: when a provider corrects partitions, a direct consumer may need to reread them to keep its result consistent. If that consumer feeds another consumer, the recomputation request can keep spreading and turn a small correction into an expensive wave of work.

The book calls this the **snowball effect**: late data makes the provider backfill; consumers that require consistency backfill too; their consumers may then do the same. The provider usually cannot know every downstream policy. Notify direct consumers which partitions and executions were corrected, together with the time and scope of the change, so each consumer can decide whether to replay its own data. This does not remove the cost, but it avoids silently changing data without telling its users.

In a stateful pipeline, an old partition may change state used by later partitions. For example, a session spanning days 10 and 11 may require recomputation from day 10 through the current state when a day-10 event is corrected. Rebuilding only affected entities saves work when dependencies are known precisely; when the affected range is uncertain, use a wider backfill and check consistency. State the historical correction limit as well, so replay cost cannot grow without bound.

The example on p.161 shows why “run only the changed partition” is not enough for a stateful pipeline. The Incremental Sessionizer last completed successfully on `2024-10-20`; the next run finds late data for partition `2024-09-21`. Because later sessions depend on the earlier state, the pipeline must rebuild executions from `2024-09-21` through `2024-10-20` to keep the final data set correct. The dynamic detector finds the start of the correction range; it does not prove that only that one partition is affected.

The system therefore still needs an accepted age limit, even when it builds the backfill list dynamically. That limit must fit the available history, log/change-data retention, recomputation cost, and consumer contract. Data older than the limit needs an explicit reconciliation or manual-repair path instead of being silently ignored or triggering an unbounded backfill.

## 22. A Filter Interceptor measures how many rows each condition removes

A filter is ordinary work: it keeps records relevant to a business use case. But a faulty condition can silently expose incomplete or incorrect data to users. Suppose 15% of rows were rejected before a deployment and 90% afterwards. That could reflect a real source-data change or a regression in the predicate. The execution plan may still report the total rows filtered, but an optimizer can combine several conditions into one step, making it hard to identify which condition caused the jump.

A **Filter Interceptor** records the outcome of each named condition. In a programmatic API, instead of calling a predicate directly, wrap it with measurement logic: evaluate the condition, increment its counter when it fails, then decide whether to keep or drop the row. Gather the counters after the job completes and compare them by run or partition. The book's PySpark example packages a condition name, callable, and Spark accumulator in `FilterWithAccumulator`; a `mapInPandas` step applies the checks, writes valid rows, and lets the driver read accumulator values after execution.

**One detail in the book's example matters:** the visible code returns `False` immediately after the first failed predicate. Each rejected row is therefore assigned to the **first failing reason encountered**; the example does not count every failed condition on that row. To collect overlapping counts, evaluate all predicates before deciding whether to keep the row. These answer different questions: “which reason rejected the row?” and “how many rows violated each rule?”

For SQL, the book suggests exposing the results as columns in a subquery or temporary table, such as `a_is_not_null` for `a IS NOT NULL` and `b_is_not_abc` for `b <> 'abc'`. While these columns are available, aggregate how many rows fail each rule, then use them as predicates when writing valid output. If several rules can fail on one row, the sum of per-rule counters may exceed the number of unique rejected rows; report both quantities so the difference is clear.

The book's SQL Example 3-24 completes this idea with a `status_flag` column: a `CASE` expression checks conditions in order, labels the first one that fails, and leaves the flag `NULL` when a row passes them all. The job groups labeled rows to count each reason, then selects `status_flag IS NULL` as valid output. Because this is an ordered `CASE`, a row that violates several conditions is counted under the first matching label; changing branch order can change the reason counts even when the set of rejected rows stays the same. Do not confuse the reason breakdown with the number of unique rejected rows.

For example, among 1,000 inputs, 100 rows fail condition A, 120 fail B, and 30 fail both. Per-condition counters are A=100 and B=120, but the number of unique rejected rows is only `100 + 120 - 30 = 190`, leaving 810. If we add A and B and claim that 220 rows were rejected, we have counted those 30 rows twice. Define the counting rule before setting alert thresholds.

## 23. Filter metrics expose changes but do not prove correctness

Counters are an observation signal, not proof that the data or business rule is correct. They help answer “which condition is rejecting more rows?” but cannot explain why. A rise may come from a source schema or distribution change, a code deployment, or an upstream incident. Use total input as the denominator; label the measurements with run, partition, time, and rule/deployment version; then compare them with schema, source totals, volume baselines, samples, and code changes. For a small input, percentages can swing sharply, so review absolute counts as well.

The cost depends on the implementation. Local task counters are relatively lightweight, but distributed counters still have to be combined. The current Spark RDD guide warns that accumulator updates inside transformations may be applied more than once when tasks or stages are rerun; transformations are also lazy, so values are not updated until an action evaluates them. The book example uses `mapInPandas`, so check the guarantees for the DataFrame API and Spark version you run instead of assuming the count is exact. The accumulator example is therefore useful for observing trends, but should not be treated as a decisive control total when retries can skew the count ([Spark RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html)). For quality metrics that must reconcile exactly, consider writing per-rule results with a run ID to a metric table and making that write safe to retry.

In SQL, exposing conditions as columns is easy to inspect, but may require materializing a temporary table before aggregation and filtering; the intermediate read and write add I/O and runtime. In a stream, measuring each rule over time requires windows. If the job was stateless, this can introduce state, retention, and cleanup work. Choose processing-time windows that match how operators read trends; a counter accumulated across the entire job lifetime mixes old and new behavior.

There is no need to force everything into SQL because the pipeline already uses SQL, or switch to code simply because this pattern is easier to express in a programmatic API. Choose the tool that fits the measurement, cost, and maintenance needs. When a filter rejects important records, store a reason code and consider quarantine for investigation; do not turn telemetry into a place to keep all PII.

## 24. A checkpoint stores progress so a job can recover

A long-running job needs to know where to read next and how far its state has been computed. A Checkpointer stores the input position and related state in a place more durable than the current process. Two decisions are independent: **who owns progress storage** and **who triggers a progress write**. A framework may manage storage and take checkpoints on a configured schedule; a consumer built with a data-store SDK may save offsets in a broker or external service and explicitly commit after processing. Kafka stores a consumer group's committed offsets in its internal `__consumer_offsets` topic; the Kinesis Client Library stores checkpoints in DynamoDB. Those examples describe source-position storage, not a promise that all application state is automatically stored there. W196 explains why offsets and state must recover the same processing progress.

There are two separate decisions: how often to checkpoint, and whether the checkpoint occurs before or after the output write. Frameworks often take a configured interval and create checkpoints automatically; a custom consumer usually has to commit its offset deliberately after processing. Infrequent checkpoints reduce overhead but may cause more records to be processed again after failure. Very frequent checkpoints increase latency and I/O. If the checkpoint follows a durable output write, a failure may replay the input and create a duplicate—an at-least-once direction. If the checkpoint comes before durable output, a failure may lose the record—an at-most-once direction.

A stateful job must recover state that corresponds to its input position. Saving only the offset while losing window state may make the job continue from a new position while missing old computation. [W196](/en/notes/messaging/state-stores-checkpoints-and-recovery/) explains state stores, changelogs, and restore in detail.

## 25. A checkpoint does not automatically create exactly-once effects

A checkpoint can make it feel as though each input was processed once, but an output side effect can still repeat if the process stops between the write and checkpoint. Conversely, checkpointing before the write may lose the record if the process stops after the checkpoint.

At-least-once commonly writes output before checkpointing, so retries may duplicate writes but progress is not recorded before the data is durable. At-most-once checkpoints before output, avoiding reprocessing but risking record loss when the output fails. Exactly-once effects require a transaction that covers both input progress and output, or an idempotent operation where the real side effect occurs. If the sink is a database outside the framework, check whether sink writes and progress are committed together. If not, deduplication or reconciliation is still needed.

Do not say “checkpointing enables exactly-once” based only on checkpoint configuration. State the framework, sink, transaction boundary, retry policy, and how the system handles output already written while progress is not yet saved.

## 26. Main example: one file contains an error, a duplicate, and a late correction

Today’s file has these rows. Event ID identifies an occurrence; order ID identifies the order’s state.

| Event ID | Order | Amount | Event time | Note |
| --- | --- | ---: | --- | --- |
| e-101 | O-7 | 100 | 10:00 | Order created |
| e-101 | O-7 | 100 | 10:00 | Retry of the same event |
| e-102 | O-8 | 50 | 10:03 | A different order |
| e-103 | O-9 | “50” | 10:04 | A string where a decimal is required |
| e-104 | O-7 | 120 | Yesterday 15:00 | A late correction |

The pipeline uses a 10-minute deduplication window keyed by event ID, requires a decimal amount, and allows up to 30 minutes of lateness at its watermark. The first e-101 is processed; the retry with the same event ID inside the window is dropped. e-102 is processed. e-103 cannot be parsed, so the pipeline preserves its payload, failure stage, source position, and pipeline version in the DLQ. e-104 is schema-valid but its event time is older than the watermark; it is sent to the late-data path for later integration into O-7’s partition.

The provisional output contains O-7=100 and O-8=50, for a total of 150; it does not yet represent the corrected history. After e-103 is repaired to a decimal and safely replayed, the pipeline integrates e-104 as a correction to O-7. The final state is O-7=120, O-8=50, O-9=50, for a total of 220. Downstream is notified that an old partition changed and must update its projection.

## 27. Change one condition: deduplicate by order ID

Keep the same file but change the deduplication key from event ID to order ID. When e-104 arrives, O-7 has already appeared in e-101, so the correction is treated as a duplicate and dropped. After e-103 is repaired, the result is 200: O-7 remains 100, plus O-8=50 and O-9=50; the correct business state is 220.

This shows why the wrong key can be more dangerous than no deduplication: the pipeline runs cleanly, the DLQ does not grow, but a valid update is lost. Deduplication should use occurrence identity; the sink projection may use order ID to upsert the latest state. The two keys solve different problems.

If a retry of e-101 arrives after deduplication state expires, it may be counted again. The sink needs idempotency or a retention period that covers retry delays; a 10-minute window cannot imply an unlimited guarantee.

## 28. Self-check: how can a dropped bad record silently change the total?

Suppose e-103 is dropped from the DLQ and never replayed. The dashboard may show 170 after the correction: O-7=120 plus O-8=50. If O-9 really is an order worth 50, the result is short by exactly 50 even though the job is green and every checkpoint completed. Filter metrics or a dead-letter count can reveal the dropped record; reconciliation with the source or replay is what restores completeness.

The answer is not “never drop any record.” State when dropping is acceptable, who approves it, which report is affected, how the missing amount is measured, and whether the source can restore it. If losing one record makes the output unusable, withhold publication or alert consumers before calling the pipeline successful.

## 29. Summary: choose a repair path for each kind of error

An unparseable record needs isolation and a repair path; a duplicate needs stable identity and a deduplication scope; late data needs an event-time policy and a backfill decision; filters need visibility into rejection reasons; checkpoints need to recover both input position and state. These mechanisms work together, but none replaces the others.

Before operating the pipeline, answer: where does a bad record go; which retries are safe; which ID powers deduplication and how long is state kept; how old can a correction be integrated; who sees filter counters; which state does the checkpoint protect; and what happens when output is written but progress is not committed?

The book's summary makes one important limit explicit: error handling does not make data valid by itself. A retry or backfill can still change results even when the pipeline has checkpoints. Idempotent computations and writes make repeated execution safer, but they do not replace completeness reconciliation or a correction policy. See [the delivery and exactly-once note](/en/notes/messaging/stream-delivery-correctness-and-exactly-once/) for side-effect boundaries and [the consumer idempotency note](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for designing safe repeated operations.

## Sources and cross-checks

- *Data Engineering Design Patterns*, Chapter 3, PDF pp.102–184: Dead-Letter, Windowed Deduplicator, Late Data Detector, Static Late Data Integrator, Dynamic Late Data Integrator, Filter Interceptor, and Checkpointer; Figures 3-1–3-10, Tables 3-1–3-4, and accompanying examples were reviewed.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, section 3.3.6, PDF p.125: detecting and handling duplicate message delivery.
- [Apache Spark Structured Streaming Programming Guide, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): streaming deduplication, state retention with/without watermarks, and late-row handling.
- [PySpark DataFrame API index, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/dataframe.html) and [`dropDuplicatesWithinWatermark`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.dropDuplicatesWithinWatermark.html): selected-key behavior, streaming-only watermark requirement, documented time-distance bound, and API availability since Spark 3.5.
- [Spark 4.3.0 Real-time Mode](https://spark.apache.org/docs/4.3.0/streaming/real-time-mode.html): verifies `dropDuplicatesWithinWatermark` support by execution mode.
- [Apache Flink event time and watermarks](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/event-time/generating_watermarks/): timestamp assigners, watermark generators, and bounded out-of-orderness.
- [Apache Flink 2.3 Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): allowed lateness, late firings, state-cleanup boundary, and side-output capture for too-late events in the DataStream API.
- [Apache Flink 2.3 Process Function](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/) and [Side Outputs](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/side_output/): accessing the current watermark and routing records through a side stream in the DataStream API.
- [Apache Airflow Dynamic Task Mapping](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html): creating runtime-mapped tasks, map limits, and the cost of passing lists through the scheduler.
- Apache Airflow, [DAG concepts: `depends_on_past`](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html): requires the previous run's corresponding task to succeed before its next-run instance proceeds.
- Delta Lake, [Change Data Feed](https://docs.delta.io/delta-change-data-feed/) and [table utility commands](https://docs.delta.io/delta-utility/): reading row-level changes when CDF is enabled, inspecting table versions, and retention limits involving `VACUUM`.
- [Spark RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html): accumulator laziness and task/stage retry behavior for updates inside transformations.
- The Spark, Flink, and Airflow examples in the book reflect the book’s versions. The Spark comparison above was checked against version-pinned 4.3.0 docs; verify the version and execution mode used by a real job before applying it. Trace values are assumptions for explanation, not executed results.

