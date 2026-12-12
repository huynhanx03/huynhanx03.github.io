---
title: "Bringing Data into a System: Full Loads, Incremental Loads, and Readiness"
category: "Messaging"
tags: ["messaging", "data-ingestion", "cdc", "data-pipelines", "readiness"]
description: "Follow a large table from its initial load to ongoing changes; understand full and incremental loads, CDC, replication, compaction, and signals that tell downstream consumers when to proceed."
updated: 2026-11-24
translationKey: "messaging/data-ingestion-full-incremental-and-readiness"
draft: false
---

An orders table contains tens of millions of rows. An analytics team needs a copy in a lakehouse, while other services want updates soon after an order changes. Copying the whole table every minute gets more expensive as the table grows. Reading only rows with a newer update time can miss a hard delete or a transaction that commits late. Even when the right data is captured, a downstream job may still read a batch that is only half written.

This note follows one source through its initial load, later changes, replication between environments, and publication to consumers. The goal is to choose a suitable movement strategy, understand what a progress marker actually means, and let consumers begin only after an agreed condition is true.

For the distinction between batch and stream processing, see [Batch, stream, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/). [Event time, processing time, and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains watermarks in stream processing.

## 1. Ingestion is part of the design

Analytics systems rarely create their own business data. Data comes from applications, databases, partner files, brokers, or another pipeline. Each source has its own publication method, update cadence, reliability, and constraints.

If a consumer reads data before the source has finished writing it, it may publish an incomplete report. If a pipeline reads already processed data again without recognizing it, it may write duplicates. If the source deletes a row but an incremental feed cannot see the deletion, the copy retains a row that no longer exists.

So the question is more than “which command copies the data?” A producer may be another pipeline on the same team, a different team, or a separate organization; each brings technical and business constraints. If we fail to adapt, we may get no data—or publish an incomplete, poorly organized, or broken dataset that requires restoration and backfilling. We need to know which system owns the truth, how changes are detected, where a run begins and ends, what must be true before publication, and how to recover if a job stops partway through.

## 2. A design pattern is a recipe with conditions

A data engineering design pattern is a named solution to a recurring problem. The author compares it to a recipe: the ingredients and steps form a predefined but customizable template; the situation tells us which problem it addresses; and when a similar problem returns, we can reuse it instead of starting from scratch. A pattern also has consequences we must accept. In the author’s analogy, a recipe tested by many people can save time and provide shared vocabulary. That does not make a pattern a recipe for every system.

The author arrived at this view after moving from software engineering into data engineering. The Adapter pattern helped him build a backend with pluggable I/O abstractions; Template Method helped him write adaptable business logic; and Builder helped him set up a maintainable unit-test layer. Across projects in different business domains and with different technologies, he kept encountering similar solutions. He connected those recurring cases into a list of data-engineering patterns and continued enriching it. This is the author's account of how the book began, not evidence that every pattern is an industry-wide standard.

A pattern is not code to paste everywhere. Software patterns such as Singleton or Factory help organize code; the Gang of Four set mentioned by the author comprises 23 patterns in Erich Gamma and three coauthors’ 1994 book *Design Patterns: Elements of Reusable Object-Oriented Software*, published by Addison-Wesley. But maintainable code alone is not enough for data engineering: we must also think about failures, backfills, idempotency, correctness, quality, and movement between stores. A pattern can save effort, but it still has costs. Full Loader fits when we need the complete dataset; it becomes expensive as the table keeps growing. A Readiness Marker says that a dataset has reached a publication condition; a marker written too early cannot make incomplete data complete.

The opening chapter illustrates the idea with a malformed record in a continuously running job. A transformation can throw an exception and stop the whole job even though only one record is invalid. We can wrap the transformation in `try-catch` and write the failed record elsewhere for analysis; if we only need to track frequency, the author’s example also allows counting occurrences. Routing a record to a separate path is called the **Dead-Letter pattern**; the same reasoning can apply in ELT even when the processing context changes. The error path adds code complexity, and counting a record is not the same as preserving it. [Error Records, Duplicates, Late Data, and Filtering](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) explains failure context and recovery in more depth.

The author presents each pattern in a consistent sequence: **Problem** identifies the situation, **Solution** explains the pattern and its implementation model, **Consequences** covers trade-offs, gotchas, and mitigations, and **Examples** show how it can be applied with specific tools. Use those examples to understand the design choice; do not treat sample code or a named product as a recipe to copy unchanged. The companion repository is organized by chapter, and each chapter directory has a README that guides you through its demo. Running the examples requires an IDE and Docker Compose. The book illustrates patterns with Spark, Flink, Airflow, PostgreSQL, Delta Lake, Python, and SQL, and sometimes Scala or Java where appropriate.

The author also suggests choosing a reading path based on experience. Readers who are new and have not encountered many of the book’s problems can read it from beginning to end. Experienced readers can start with unfamiliar patterns, then return to familiar ones and compare them with their own implementations. After reading and trying the examples, the book can serve as a reference when a new problem appears. This is the author’s suggested way to learn and look things up; a real system still needs a pattern that fits its own context.

The book assumes familiarity with ETL/ELT, data warehouses, ingestion, and orchestration; a basic understanding of managed cloud services; and hands-on experience writing or running production data-processing logic in Java, Scala, Python, or SQL. The author suggests that around six months of commercial experience can make the material easier to follow. That is guidance about the intended reader, not a technical condition for a pattern to work. Readers filling foundational gaps are pointed to *Fundamentals of Data Engineering* by Joe Reis and Matt Housley.

Figure 1-1 groups the case study into three parts. Read it from left to right: user events on the blogs pass through an API gateway into a raw topic; providers bring static internal or external datasets through ingestion jobs on a less regular schedule, perhaps hourly. Real-time jobs read events from the broker. A business-facing job might aggregate sessions; a technical job might synchronize data into the lakehouse for ad hoc queries. A reference dataset can also feed a job that enriches events and publishes an enriched topic.

| Layer | Data or work | Meaning in the case study |
| --- | --- | --- |
| Online and offline ingestion | User events and static provider datasets. | The sources arrive at different rates: events are frequent, reference data less so. |
| Real-time processing | Jobs read the broker, produce business data, or synchronize into at-rest storage. | Examples include session aggregation and synchronization for ad hoc queries. |
| Data organization | Bronze keeps raw data that may have quality issues; Silver contains cleansed and enriched data; Gold exposes data for end users, such as data marts or reference datasets. | Each layer represents a different maturity level. Patterns that create business value often expose Gold; other patterns may operate behind it in Bronze or Silver. |

Orchestration and observability sit above the jobs. The diagram deliberately leaves implementation technology open; each pattern has its own Examples section with implementations. The author calls the Bronze/Silver/Gold organization the Medallion architecture and points readers to Chapter 4 of *Delta Lake: The Definitive Guide* (Denny Lee et al., O’Reilly, 2024). This is a teaching model for patterns, not a required architecture for every organization.

The book organizes patterns along a general data flow, from ingestion through publication and monitoring. This is the author’s reading map; real systems may repeat stages or run them in parallel.

| Chapter | Problem area introduced | Related note |
| --- | --- | --- |
| 2. Data Ingestion | Bring data into the system so processing has an input. | This note |
| 3. Error Management | Handle failures from code or providers that do not meet their data commitments. | [Error Records, Duplicates, Late Data, and Filtering](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) |
| 4. Idempotency | Make retries and historical runs avoid unintended output. | [Idempotency in Data Writes and Updates](/en/notes/messaging/pipeline-idempotency-updates-and-immutable-data/), [Replay, Backfill, and Projection Rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) |
| 5. Data Value | Summarize or combine data into useful datasets for business users. | [Enrichment, Decoration, and Sessionization](/en/notes/messaging/data-enrichment-decoration-and-sessionization/) |
| 6. Data Flow | Define how value-generating pipelines interact with other data components. | [Organizing data flows and orchestration](/en/notes/messaging/data-flow-sequence-fan-in-fan-out-and-orchestration/) |
| 7. Data Security | Protect storage and meet data-privacy requirements. | [Protecting data from access to deletion](/en/notes/messaging/data-security-access-deletion-and-connectivity/) |
| 8. Data Storage | Choose storage techniques that reduce latency and improve the read experience. | [Choosing Data Layout and Representation for Queries](/en/notes/messaging/data-partitioning-layout-and-representation/) |
| 9. Data Quality | Detect and address issues that make a dataset irrelevant to its users. | [Data Quality, Schema Evolution, and Observation](/en/notes/messaging/data-quality-enforcement-and-schema-consistency/) |
| 10. Data Observability | Track metrics and alert when a problem is happening or about to happen. | [Data observability: freshness, detectors, and lineage](/en/notes/messaging/data-observability-freshness-and-lineage/) |

Each chapter groups problems before naming patterns that may address them. One problem can have several solutions; the category helps establish where a pattern applies. The book ends with a pattern summary table, and the companion repository includes a glossary of frequently used acronyms.

## 3. Choose a pattern by what it must protect

| Need | Common approach | What to check |
| --- | --- | --- |
| Load a complete baseline or refresh a small table | Full load | Is the snapshot consistent? Can consumers see the table while it is only partly written? |
| Load new portions of a growing dataset | Incremental loader | Does the cursor reflect trustworthy source progress? Are there deletes or late data? |
| Capture row changes at low latency, including deletes | CDC from a commit log | Is the log enabled and retained long enough? Which log position matches the initial snapshot? |
| Move a dataset while preserving its meaning | Passthrough replication | Are metadata, ordering, keys, and sensitive data handled correctly? |
| Remove or mask fields before copying | Transformation replication | Can the schema change? Could new sensitive fields go unnoticed? |
| Reduce read costs caused by many small files | Compaction | Can readers see a consistent state during rewriting? When are old files removed? |
| Tell consumers they can begin | Readiness marker | Which dataset, partition, or version does the marker refer to? |
| Run when data arrives irregularly | External trigger | Does the notification carry enough context, and is there an error path? |

These choices do not replace one another. A pipeline can use a full load to build a baseline, CDC to keep up with changes, readiness to publish a version, and compaction to improve how it is read. The chapter also points out that every ingestion pattern directly affects analytics and data-science workloads: incoming data is their input.

## 4. A full load reads the entire dataset

A full load reads all source data on each run. It is useful for creating an initial copy, refreshing a small reference dataset, working with a source that has no trustworthy change column or position, or choosing a complete reload that is simpler than handling every update case.

For example, a provider may have fewer than one million device rows and change them only a few times a week, but it does not expose a last-updated column. A job can export the whole table and load it into Silver. Native commands can perform Extract–Load (EL) between compatible stores without changing the data. The book calls these EL flows **passthrough jobs** because the data passes through unchanged. When stores or formats differ, a thin transformation layer between extract and load turns the pipeline into Extract–Transform–Load (ETL). “Passthrough job” here describes EL without transformation; read the later Passthrough Replicator pattern in its specific replication context.

The amount of work depends on the total dataset size, not on the number of new rows. If the table doubles in size, runtime, bandwidth, and compute may rise substantially. Autoscaling can absorb changes in workload, but it does not remove the cost of reading everything. The book’s S3 example says destination-only objects can be removed with `--delete`, although the printed command omits that flag. Current AWS CLI documentation confirms that `aws s3 sync` does not delete target-only objects unless `--delete` is supplied. Before enabling it, verify source-to-destination direction, bucket, and prefix; AWS also provides `--dryrun` to preview operations. In the book’s example, distributed Spark can process changing volumes when the compute infrastructure is scaled accordingly; Delta Lake adds transactions and versioning for publication. Both still need a correct data boundary, and extra compute does not appear unless the infrastructure is provisioned for it.

## 5. A completed write still needs a consistent publication

Suppose a consumer reads the table while a full load drops the old table and inserts new rows. The consumer may see an empty table, only part of the new data, or inconsistent results across queries. “The job is running” is not a safe signal for consumers.

If the store supports a suitable transaction, the replacement can be written in one transaction so readers see either the prior version or the version after commit. Otherwise, write to a new technical table, validate it, then switch a public view from the old table to the new one. The old table continues serving reads while the new one is being built.

The book’s PostgreSQL/Airflow example splits this into two tasks: an ingestion task uses `COPY` to write a versioned table such as `devices_${version}`, and an exposition task switches the public view with `CREATE OR REPLACE VIEW`. Readers keep querying one stable name while the physical table version changes. The snippet is abbreviated; the book says input retrieval and versioned-table creation are omitted and the full example is in the repository.

Keeping the prior version also helps with rollback when the input is wrong. A table format with time travel or versioning can retain history; the book names Delta Lake, Apache Iceberg, and GCP BigQuery as examples. Its Spark example reads JSON with a schema and writes a Delta Lake table; transactions and versioning are the consistency support in that example, not an automatic property of every Spark write. If the store lacks such a feature, versioned tables can sit behind one publication point as in Figure 2-1. Actual capabilities and retention depend on the product and its configuration. Overwriting in place without a transaction, version, or publication layer makes consistent reads and recovery harder.

## 6. An incremental loader reads only part of a dataset

In the book’s case study, most visit events arrive from a broker, while some older producers still write to a transactional database. These visits are immutable; because volume keeps growing, a separate job only needs to bring new visits into Bronze.

For a large, growing dataset, an incremental loader reads new or changed portions since a progress point instead of rereading everything. One approach uses a **delta column**, such as ingestion time or updated_at, to filter rows. Another divides data into partitions by day or hour and loads only a completed partition.

Suppose an hourly job has completed through 10:00. One clear next window is [10:00, 11:00); store 11:00 as progress only after the window has been read, written, and validated. Half-open intervals keep adjacent windows from both claiming the same boundary timestamp.

This point is the source’s **high-water mark**: the position the pipeline claims to have processed. It should not advance as soon as reading begins. If a job advances the mark before its output is complete, a retry may skip data that was never fully written.

## 7. A source cursor is different from an event-time watermark

The word “watermark” is used for two different things:

- A **high-water mark or ingestion cursor** records progress loaded from the source, such as a commit-log position, sequence number, or update-time boundary.
- An **event-time watermark** in a stream processor estimates how far the system can progress in event time, based on assumptions about lateness.

Some pipelines also call the source cursor a **business watermark** or ingestion watermark. It answers, “Through which source position has the pipeline loaded?” An event-time watermark answers, “For which event-time region can the operator emit results under its current policy?” Neither proves that every business event before that point exists or has definitely arrived.

A timestamp alone may be an unsafe cursor. If several rows share a timestamp and the query uses a strict greater-than comparison, a row at the boundary can be skipped. A pair such as (updated_at, primary_key), a trustworthy sequence, or rereading an overlapping interval followed by an idempotent upsert may help. The right choice depends on source ordering and its guarantees; an application-written timestamp does not create commit order by itself. The book also warns against using **event time** as a delta column without care: a late event may have event time before the processed mark and be missed. A stream-processing event-time watermark is not the source-ingestion cursor either.

## 8. Partitioning bounds the work

If the source divides data into daily partitions, a job can process one day at a time. Unlike a delta-column loader, which must remember its latest ingestion time, a partition-based loader can derive the target from its schedule: an 11:00 run can target the previous hour’s 10:00–11:00 partition. Working one partition at a time bounds the input; the job still needs to know whether the partition is complete before loading it.

This is simplest when a partition represents a completed region that will not change. The book points to the Readiness Marker pattern to decide whether a new partition is ready for ingestion; its condition must still match the producer’s write contract. If partitions are based on event time, a late event can still belong to yesterday’s partition. If consumers have already treated that partition as closed, silently adding a row changes a result after processing.

State which partitions count as complete, whether a published partition may still change, and whether consumers will be notified or must rerun when it does. A partition is a way to organize data; it does not create a readiness guarantee by itself. The book’s S3 example syncs the `date=2024-01-01` source prefix to the same destination prefix. Omitting that partition prefix on the destination side flattens the output layout. The Airflow/Spark example on the following pages completes this wait: a `FileSensor` waits for the partition, the DAG triggers a Spark job, then waits for that job to finish. A sensor only confirms the condition it was configured to check. If a producer writes directly to the final path while the file is still being written, file existence alone may not mean that the partition is complete. The book sets the sensor to `mode="reschedule"`. Current Airflow documentation says `poke` occupies a worker slot while waiting, whereas `reschedule` releases it between checks. This trades worker use against detection latency; it does not replace the producer’s readiness contract. The book also names sensors for AWS Glue Data Catalog, BigQuery, and Databricks. They are supplied through Airflow providers, so exact class names and capabilities depend on provider versions.

## 9. Incremental queries have trouble detecting deleted data

If a row changes, a delta column may let the loader fetch its newest version. A hard delete removes the row from the query result. Because the deleted row no longer exists to carry a new timestamp, the incremental job cannot know that the corresponding copy should be removed.

Three common approaches are:

1. The source uses a **soft delete**: instead of removing the row, it writes a deleted flag or similar state. The consumer sees the change and applies its deletion policy.
2. The source keeps an **append-only or insert-only log**: each update or deletion is represented by a new row, and the consumer reconstructs current state from the history.
3. Use **CDC** or a complete reconciliation method that can detect changes and deletes.

Do not call a table append-only if the system can silently modify old rows. The data contract must say whether records are immutable and who is responsible for rebuilding the latest state.

## 10. A backfill needs a bounded window

A backfill loads data from a historical region, such as rerunning one day after fixing a bug. In *Data Engineering Design Patterns*, the author uses the term broadly for any task that processes past data, whether it was processed before or not; he also notes a small technical distinction from reprocessing. For a precise distinction among replay, backfill, and rebuild, see [Replay, Backfill, and Projection Rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/). If an incremental loader simply reads “everything newer than the old mark,” a two-month backfill can unexpectedly become a full load and exceed expected compute.

A bounded window such as [10:00, 11:00) limits each run. The book illustrates this with SQL `BETWEEN start AND start + INTERVAL '1 HOUR'`; this note uses half-open intervals so adjacent windows do not both include their endpoint. Translate that convention into the database’s actual predicate rather than copying it without checking boundary semantics. Each partition or time range can be loaded, validated, and run in parallel when the source and destination support it. Fix the execution time as a job parameter so retrying a partition reads the same input region.

The Airflow example in the book uses `{{ ds }}` to build the input and output partition paths. For a time-scheduled DAG, `ds` represents that DAG run’s logical date in date format; it helps bind a job to a calendar date, but it is not a unique run identifier. If a query needs a meaningful data-time range, pass the data interval’s start and end explicitly; use the run ID to identify a particular run. Fixing the input interval lets a retry or backfill read the same scope.

For the delta-column variant, the book removes the partition wait and lets the job read rows in a supplied time window. A fixed window makes the input repeatable, but does not prevent duplicate writes: if a row can be returned again or windows overlap, the destination still needs a stable key and an upsert or deduplication rule. See [Replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 11. CDC reads the database’s change log

In the CDC pattern’s opening scenario, the book sets a requirement to move database changes to a central broker within 30 seconds. That is the target in this scenario, not a general latency guarantee for every CDC setup. Polling must wait for a run interval and repeats queries; CDC continuously reads committed changes from the database commit log and emits them to the broker. Actual end-to-end latency still depends on the source, connector, network, broker, load, and configuration.

A CDC stream can carry inserts, updates, and hard deletes, along with metadata such as operation type, change time, or column types. This lets downstream systems distinguish a deleted row from one that merely disappeared from an incremental query. The meaning and exact metadata fields depend on the connector and database; consumers must apply deletes according to their own contract. A consumer can keep every change as append-only history or use the key to update a latest-state copy. The second option makes current lookups convenient, but it does not preserve old versions when they are overwritten.

CDC is not the same as running a SELECT query repeatedly. It uses database mechanisms, so it requires permissions, log configuration, enough retained log space, and a recovery plan for a slow consumer. A connector that is stopped for a long time can require the database to retain more log. If the needed log is removed before the connector resumes, a new baseline or another recovery procedure may be required.

CDC also has a scope. If the connector begins capturing when it is installed, it does not automatically know the table’s earlier state. It must be paired with a snapshot or another historical source. The deeper treatment of connectors, PostgreSQL logical decoding, Debezium, schemas, and event contracts is in [Outbox, CDC, and event publication](/en/notes/messaging/outbox-cdc-and-event-publication/).

Delta Lake has a separate mechanism called **Change Data Feed (CDF)**: a Delta table records changes by version so a pipeline can read inserts, updates, and deletes. Enable `delta.enableChangeDataFeed = true` for the table; a session default can apply to newly created tables. A stream reader uses `readChangeFeed = true` and can begin at a specific `startingVersion`. CDF records only changes made after it is enabled, so a consumer that needs a baseline must read the existing snapshot and continue from a version that is still retained.

The book’s example limits the amount read per trigger with `maxFilesPerTrigger` or `maxBytesPerTrigger`. These options regulate input to a stream query; they do not promise a latency or capacity limit for the whole system. CDF output adds `_change_type`, `_commit_version`, and `_commit_timestamp`; an update can appear as an `update_preimage` and `update_postimage` pair. A consumer must apply both according to the appropriate key and version. CDF is a change feed for a Delta table, not PostgreSQL WAL or a universal database mechanism. Change files follow the table’s retention and can be removed by `VACUUM`, so an old version may no longer be readable.

## 12. The snapshot and CDC need a shared boundary

Imagine an orders table with ten million rows. We need an initial copy without losing transactions that occur while the table is scanned. If we take a snapshot at 10:00 and enable CDC only at 10:30, a change made at 10:12 may be absent from the old snapshot and from the new CDC stream.

A setup can associate a consistent snapshot with a position, p0, in the commit log. The snapshot represents source state at that boundary; CDC continues after p0. Products establish this boundary differently, so check the contract for the specific connector and database. Do not assume that every “take a snapshot, then enable CDC” procedure is gap-free.

| Stage | State to preserve |
| --- | --- |
| Begin a consistent snapshot | Record source boundary p0 |
| Load snapshot rows into a new generation | Consumers keep reading the old generation |
| Apply CDC changes after p0 | Upsert or delete by key and source position |
| Validate the snapshot and catch up through p37 | No gap remains in the scope being published |
| Publish the new generation with mark p37 | Consumers read the completed version |
| Continue CDC from p38 | Keep the copy current |

This table is a reasoning model. It assumes that the connector and source can produce a consistent snapshot and a matching continuation position; otherwise, a different bootstrap protocol must be verified. The goal is to avoid a gap between the baseline and new changes, and to avoid applying changes in an overlap twice.

## 13. CDC turns stored data into a change stream

A database row is **data at rest**. When CDC emits a change to that row, the change becomes **data in motion**. That difference changes how a consumer should reason.

For two static tables, a join with no result usually means no matching row exists now. For two changing streams, one side may arrive later; the first join attempt may not find a match, but a late record from the other stream can create the pair later. An absent result now does not prove that the records will never match. Consumers need to understand join keys, waiting periods, order, late data, and how results are corrected. [Stream joins and state enrichment](/en/notes/messaging/stream-joins-enrichment-and-state/) explains buffering, watermarks, and state for stream–stream joins.

CDC often emits row-level changes; it does not necessarily emit a domain event with a business-defined name. A consumer should not infer “order shipped” from a status-column change unless the source contract defines that meaning. The connector note and [Outbox, CDC, and event publication](/en/notes/messaging/outbox-cdc-and-event-publication/) explain event boundaries and publishing in more depth.

## 14. Replication must preserve what consumers depend on

**Loading** moves data from a source to a destination; the two sides may use different storage representations, so transformation can be part of the work. **Replication** aims to preserve data and meaningful metadata when copying between compatible systems. Before choosing a tool, write down the contract: which rows, keys, order, schema, snapshot time, and metadata must be retained?

Copying files does not necessarily copy a table. In Delta Lake, Parquet files are physical data, while the transaction log identifies which files belong to a table version and which state has been committed. Copying Parquet files without the appropriate metadata and log may not make the destination expose the same table snapshot. Likewise, a Kafka record may depend on its key, value, headers, partition, and order within that partition; keeping only the value can change how a consumer partitions or reconstructs state.

Infrastructure replication can also have latency. Measure it or read the service commitment for the specific provider, replication mode, and configuration; do not assume that “managed” means immediate. S3 Replication Time Control is an example with an AWS-specific time threshold and conditions, not a general guarantee for every object store. The pipeline needs to know how this delay affects when staging can read the data or how recovery works.

A copy is “the same” only under the criteria we selected. Two buckets with identical object bytes but different versioning, delete markers, or synchronization times may behave differently for an application. Two tables with the same current rows but different history or versions are not necessarily equivalent either. Check what consumers actually rely on instead of comparing only file or row counts.

## 15. A passthrough replicator copies data without interpreting it

A **Passthrough Replicator** reads and writes data without intentionally changing its content. The book’s example is a staging environment that needs the same reference dataset used in production because an external API is not idempotent; calling it again may return a different result. Copying production’s output lets both environments test against the same input.

The examples use two common implementations: a compute-level job that reads and writes the data, or an infrastructure-level replication policy that lets the storage provider transfer objects. A custom job makes it easy to add checks or change formats, but every parse/serialize step creates another place where data can be altered. Infrastructure policy reduces code to operate, but we must verify which metadata it preserves, which objects it copies, and its actual latency. If the database has a suitable native copy operation, it often avoids an unnecessary interpretation layer.

For JSON Lines, when the goal is to transfer the original representation, reading each line as text and writing it back can avoid changing date formatting, floating-point values, or escape sequences. The tradeoff is that a distributed framework may create a different number of files or filenames. Row-level equality does not imply an identical file layout.

The book’s Kafka example needs to retain fields such as `key`, `value`, `partition`, `headers`, and `offset`, then sort records by offset before writing. The core operation looks like this:

```python
records.select("key", "value", "partition", "headers", "offset") \
       .sortWithinPartitions("offset", ascending=True)
```

An `offset` orders records within each source partition; it does not create a global order across partitions. `sortWithinPartitions` also sorts only within Spark partitions. If the destination Kafka topic must preserve order for each source partition, the pipeline must ensure related records stay together and are written to the corresponding destination partition. The sort operation alone does not prove that the whole path preserves order.

For copying topics between Kafka clusters, MirrorMaker 2 is an option built on Kafka Connect; for copying objects between buckets, a cloud provider’s replication feature may fit. Each is a separate mechanism with its own configuration, metadata, and operational state. After choosing a tool, verify that it preserves the parts of the contract consumers need.

## 16. Replicating production affects ownership, latency, and resources

If production owns the dataset, a **push** lets that environment decide when and how quickly to send a copy to staging. With a **pull**, staging can make production absorb load from its schedule or from a faulty loop. Push reduces arbitrary access and query pressure on the source, but still needs rate limits and job monitoring.

Replication is not free just because infrastructure runs it automatically. It consumes bandwidth, requests, compute, or shared network resources. In the book’s example, a job can take the last available IP address in a data-processing subnet, preventing other jobs from starting until it is released. Track queued data, replication rate, latency, errors, and resource usage to distinguish “slow” from “stuck.”

Copying into another environment also expands who can access the data. If staging is less protected than production, sending raw PII there can violate policy even when replication works correctly. This is where passthrough gives way to a **Transformation Replicator**: share only approved fields and values before writing the destination.

## 17. A transformation replicator changes data under a policy

A **Transformation Replicator** reads, transforms, and writes data. The book’s scenario is a staging environment that needs production-like data to reproduce a problem, while developers must not see personal information. The pipeline can remove unnecessary fields, mask or replace sensitive values with structured test data, or pass through only approved fields. Transformations may be implemented as a Spark/Flink mapping function or as a SQL projection.

The book’s SQL example removes `ip`, `latitude`, and `longitude`:

```sql
SELECT * EXCEPT (ip, latitude, longitude)
FROM source_events;
```

`SELECT * EXCEPT` is available in some dialects such as BigQuery and Databricks SQL, but it is not portable SQL across every database. With PySpark, the named fields can be dropped:

```python
safe = events.drop("ip", "latitude", "longitude")
```

This is a denylist: we need to know every field to remove in advance. If the schema adds `precise_location` or renames a sensitive field, the old list may let the new data through. For strict privacy requirements, an allowlist of fields that may pass is usually easier to audit; schema and data classification still need review whenever upstream changes.

Transformations can also break the data contract. In the book’s example, the source timestamp format does not match the destination schema/format; the field may be omitted from the result or make the write incompatible. Keeping the timestamp as raw text can preserve its value until a verified conversion rule exists, but consumers must then know that it has not been normalized into a timestamp. Do not coerce a value just to make the schema “look right”: check the format, time zone, invalid values, and destination behavior before publishing.

Privacy rules need to keep up with schema changes. Sensitivity labels in a data catalog or data contract can drive or validate projections; if the policy is still a hand-maintained field list, make an unclassified schema change fail closed instead of passing it through automatically. A safe copy is not just a pipeline that removed three columns yesterday; it is a contract maintained as data and access change.

Sometimes the row itself must remain available: a staging job may need it to reproduce a bug, while not every field is needed. One alternative is to leave the data at the source and grant access only to the required columns. The book’s Amazon Redshift example gives `user_a` access to `visit_id`, `event_time`, and `user_id` on the `visits` table. This limits what that identity can query; it does not create a sanitized copy. If data must be copied into a more broadly accessible environment, it still needs to be transformed or projected before the write. See also [column, row, and resource access control](/en/notes/messaging/data-security-access-deletion-and-connectivity/).

## 18. Compaction addresses the cost of many small files

A streaming pipeline may write many small files to object storage. In the book’s example, after three months a batch job spends about 70% of its execution time listing files and 30% processing them. These are measurements from the illustrative case, not a general ratio for every system. As the file count grows, metadata listing, opening and closing files, and starting reads can take more time than processing records. A **Compactor** combines small files into fewer, larger files to reduce that overhead.

Compaction is a real processing job. It uses compute and I/O and can compete with ingestion. Running it more often lets consumers benefit from the new layout sooner, but may add load and compute cost to ingestion. Running it too rarely leaves small files slowing queries. The book suggests that a workload tolerant of delay might compact on a sparse schedule, such as outside busy hours; if small files are already slowing consumers, compaction may run as part of ingestion. These are two ends of a trade-off, not a default schedule. Measure file-listing time, consumer latency, compute cost, and resource contention before choosing a cadence.

## 19. Table compaction and Kafka log compaction do different things

For files and tables, compaction usually rewrites several files into a new layout that represents the same logical dataset. The operation and publication mechanism depend on the format: Apache Iceberg provides `rewrite_data_files`; Delta Lake uses `OPTIMIZE`; in Hudi Merge-on-Read, updates live in log files and compaction merges those logs into columnar base files to reduce read work. These all change a table’s layout under its own metadata or commit mechanism; they do not share one protocol or identical safety conditions. Raw JSON or CSV does not provide the same commit boundary by itself, so consumers may need a manifest or a separate publication procedure.

For a keyed Kafka topic, log compaction is a key-based log-cleanup policy: the broker retains the latest value it has seen for each key within each partition, so a consumer can reconstruct current state. It is not a way to merge Parquet files, and it does not guarantee that “exactly one record per key exists right now.” The cleaner runs in the background, so older records may remain until cleanup. A tombstone represents deletion and has its own retention policy; if a consumer scans the log too slowly, a tombstone can expire before the consumer reaches it. A compacted topic therefore fits a changelog or keyed state better than a complete event log when consumers need every historical event.

Kafka exposes cleanup and compaction-lag settings. `cleanup.policy=compact` enables this policy; `min.compaction.lag.ms` keeps a record uncompacted for at least a configured interval; and `max.compaction.lag.ms` limits how long a record remains ineligible for compaction. The broker has corresponding defaults such as `log.cleaner.min.compaction.lag.ms` and `log.cleaner.max.compaction.lag.ms`. The cleaner also considers the dirty-record ratio (`min.cleanable.dirty.ratio`); the active segment cannot be compacted, so the maximum lag can cause that segment to roll sooner. These settings define cleanup eligibility, not an exact execution schedule: the cleaner still runs in the background, and old records may remain after they become eligible. Do not rely on a fixed interval to conclude that every key has been reduced to one record.

The term “log compaction” also does not mean that every system performs the same operation. Hudi has major compaction, which merges log files with base files for a Merge-on-Read table, and log compaction, which stitches small log blocks together; both differ from Kafka’s key-based cleanup. The time when Kafka’s cleaner runs is not a signal that a batch is complete or a guarantee that every old record has disappeared.

## 20. Removing old files is a separate operation

After table compaction creates new files, old files may remain for time travel or because of retention. Compaction creates a new layout; cleanup decides when unreferenced files may be deleted. A table service may coordinate both, but they solve different problems. Deleting too early removes the ability to read an earlier version and may conflict with a reader or stream using an older snapshot.

Choose cleanup by storage engine, not by command name. In Delta Lake, `OPTIMIZE` rewrites the layout; `VACUUM` deletes unreferenced data files after the retention threshold. The current Delta documentation sets that threshold to seven days by default; deleting earlier can remove time-travel history and break readers or streams that still need the files. Iceberg compacts through rewrites, while snapshot expiration removes expired snapshots and makes files no longer needed by retained snapshots eligible for deletion; orphan-file cleanup is separate and needs enough time for in-flight writes. Hudi’s cleaner deletes older file slices under the table’s retention policy. These are separate contracts for each format.

`VACUUM` in PostgreSQL instead collects dead tuples so their space can be reused inside the table; it usually does not shrink the file on the operating system. `VACUUM FULL` rewrites the table and needs a strong lock. Amazon Redshift also has a `VACUUM` command, but it may reorder rows and reclaim deleted space under its own semantics, which differ from PostgreSQL. The book gives a separate Delta Lake warning: a retention window that is too short may let VACUUM remove files from a write that is still running or has not committed, corrupting the table result. Choose retention with the longest write, commit boundary, and reader/stream lifetime in mind; do not simply minimize it to save storage. With raw files, there is no transaction log to tell us which files still belong to a version that must be retained: we need to manage manifests, reader lifetimes, and publication before deleting them. The same command name does not imply the same guarantee.

## 21. Readiness is a publication condition, not a filename

A **Readiness Marker** tells consumers when a dataset or partition has reached the condition for processing. The marker may be a flag file written after a successful job, a table-format commit or version, or equivalent metadata emitted by an orchestrator.

The marker needs a specific meaning: which dataset, partition, version, and validation does it represent? If the dataset consists of multiple files, the marker should appear only after all required files and metadata have been written and checked. Consumers must also verify that the marker belongs to the input they need, rather than seeing an old flag from a previous run and assuming the new batch is ready. A file marker or a “next partition” convention cannot force a consumer to comply; producers and consumers must agree on how to interpret the signal and what happens if it is ignored.

Some frameworks create a file such as `_SUCCESS` after a file-writing job completes. In the book’s example, a downstream job waits for this marker before reading the output. The marker is reliable only if the right job and generation create it after every required file; its existence alone does not prove that business rules or data-quality checks passed. For a table with a transaction log, a committed table version usually gives a clearer publication boundary than checking for physical files.

The book illustrates this path with Spark and Airflow: Spark writes the files and creates `_SUCCESS`; a `FileSensor` waits for the marker before the read task runs. If the wait may be long, `mode="reschedule"` releases the worker slot between checks. The sensor still polls at its configured interval, so this choice trades check frequency against worker usage. It only reports that the file appeared; it does not verify that the marker belongs to the required partition or version.

When storage or the framework provides no suitable marker, orchestration can create one in the DAG’s final task. The chapter’s final example removes the old target dataset, generates the new dataset, and only then writes the completion marker. The dependency order matters: the marker task must wait for every required write and validation, and it should run only after those tasks succeed. If an earlier task fails, readiness must not be published.

The example’s order also has a consequence: `delete_dataset()` removes the old data before `generate_dataset()` creates the replacement. If generation fails partway through, no marker appears, but the previous valid dataset is already gone. A Readiness Marker does not provide rollback or atomic replacement. If consumers must keep reading valid data during a rebuild, write the replacement to a separate version or path, then switch the published read target only after the new output is complete.

A marker remains a producer-consumer contract; it does not lock the data, prevent late writes, or force consumers to comply.

## 22. Using the next partition as a marker is a convention

If a job writes hourly partitions, a consumer may treat partition 10 as ready when the producer begins writing partition 11. The idea is that the producer has left the prior interval and moved to the next one. This is an implicit convention: no explicit marker confirms that partition 10 is closed, so both sides must agree on its meaning and risk before using it.

This convention is valid only if the producer will not return to modify the earlier partition, or if every modification is republished and downstream can rerun. If partitions use event time, an event that arrives late at 12:00 may still belong to the 09:00 partition. A consumer that already processed 09:00 will not know by itself that it needs an update.

Choose one contract: a closed partition is immutable, or a partition can change and the producer publishes a new version or readiness signal. Otherwise, “the next partition exists” is only a guess about completeness.

## 23. An external trigger wakes a pipeline when data arrives irregularly

A feature dataset may be updated only when an upstream process finishes, while the scheduler runs a job every day. Runs with no new data still consume resources. The book uses this kind of case to ask: when input arrives irregularly, should the system wait for the producer to notify it instead of repeatedly asking?

An **External Trigger** starts a workflow or job when an outside event signals that work may be needed. The pattern usually has three steps:

1. **Subscribe to an event** from the source or notification channel.
2. **Inspect and interpret the notification.** If the event bus can filter for the event types of interest, put the condition there; otherwise, the handler must discard irrelevant events and validate the input.
3. **Route to processing.** The handler can call an orchestrator to run a sequence of tasks, or directly run a small job. One notification may wake one pipeline; if several pipelines depend on the same data, it may also be routed to multiple consumers.

| Wake-up method | Mechanism | What to consider |
| --- | --- | --- |
| **Pull** | A scheduler periodically asks whether the condition is satisfied. | Empty checks add cost, and latency depends on the polling interval. This is useful when the source cannot send events or the consumer needs to control its query rate. |
| **Push** | The producer or an intermediary sends a notification when something changes. | It avoids empty polling, but the handler must tolerate duplicate, out-of-order, late, or unsuccessfully processed events. |

Here, pull means polling to decide when to start a workflow. It is not the incremental delta-column query contrasted with reading a source log through CDC. These questions often appear near each other in ingestion design, but they describe different mechanisms.

A notification is a signal; by itself, it does not prove that the whole dataset is ready. If a table consists of several files or partitions, an event saying “a file was created” may arrive before the rest. The handler must check the input contract—such as a manifest, published version, or readiness marker—before allowing downstream consumers to read. This connects External Trigger to the Readiness Marker in the previous section: the marker answers “is enough data ready?”, while the trigger answers “when should we start checking or processing?”.

### Include enough context to explain and repeat a run

The book warns that a bare “ping, run now” call does not tell an operator why a run started or which input it should process. Retain the original event or notification envelope along with details such as source, dataset/partition, object or version, handler version, event time, processing time, and run ID. A conceptual envelope might look like this; the actual structure depends on the event-producing service:

```json
{
  "event_id": "evt-2026-11-04-001",
  "source": "feature-publisher",
  "dataset": "daily_features",
  "object": "features/2026-11-04/part-000.parquet",
  "event_time": "2026-11-04T01:00:00Z",
  "received_at": "2026-11-04T01:00:03Z",
  "handler_version": 2
}
```

`event_time` says when the event belongs in the business timeline; `received_at` says when the system received it. Their difference helps reveal late arrivals. A stable event ID or idempotency key lets the handler recognize redelivery, record prior processing, and avoid repeating side effects. If a failed attempt needs to be retried, retaining the original notification and its context is more useful than recording only “job failed.”

The book’s example has S3 invoke Lambda, which then calls Airflow. The Lambda function decodes the object key with `unquote_plus` because an S3 notification encodes the key using URL/form encoding: `red flower.jpg` may appear as `red+flower.jpg`. A handler can read the wrong path if it treats the event string as an already-decoded filename. For S3 `PUT`/`DELETE` events, `sequencer` can compare event order for the **same object key**; it does not establish a global order across different keys. S3 notifications are delivered at least once and are not guaranteed to arrive in event order, so consumers still need duplicate handling and a rule for older events that arrive late.

### An Airflow trigger starts a run; it does not confirm the pipeline has finished

In the book’s example, the DAG is not scheduled periodically (`schedule_interval=None`); Lambda calls the Airflow API to create a DAG run and pass event details. An API response saying that the run-creation request was accepted does not mean the DAG tasks succeeded. If the caller needs the final result, it must monitor the run state or receive a separate completion signal.

Names and APIs change by version. The book’s example uses `schedule_interval=None`, the `/api/v1` endpoint, and Basic authentication. In current Airflow 3.3 documentation, a DAG that should not run on a schedule uses `schedule=None`; the public REST API creates a run at `/api/v2/dags/{dag_id}/dagRuns` and can pass `conf`. Authentication must follow the deployment’s configuration; do not copy a fixed credential into source code. When retrying a request that timed out, use a stable `dag_run_id` for the same event and check whether that run already exists; the API may return a conflict if the request collides with an existing run. If every retry creates a new ID, one event can start multiple DAG runs.

The example DAG also sets `max_active_runs=5` and `depends_on_past=False`. The first setting caps the DAG at five active runs; once it reaches that limit, the scheduler does not create another active run. The second means a task in the current run does not have to wait for the corresponding task in the previous run to succeed. These settings control concurrency and dependencies between runs; they do not deduplicate events. A stable run identity and a check for prior event processing are still needed. If every redelivery gets a new `dag_run_id`, a duplicate event can still become a separate run whenever capacity remains below the limit.

The book’s code builds the run ID from `ctx.aws_request_id`, the request ID associated with a Lambda invocation. This is useful for correlating a run with the request that invoked the function. But S3 notifications are delivered at least once, so do not assume that a Lambda request ID is a stable business key across redeliveries. This is a design implication of the two mechanisms: derive deduplication identity from the event or object version supplied by the producer, and use the Lambda request ID to trace an execution attempt.

The callout on p.100 says that the book’s snippets favor readability. An example may therefore use a fixed credential to make the flow easier to follow, but the author explicitly warns that hardcoding credentials in code is unsafe because secrets can leak. Load authentication from a secret store or another deployment-appropriate secure configuration mechanism. This is the author’s security warning and a pointer to the security patterns in Chapter 7, not an instruction to copy credentials from the example.

Delivery layers can retry differently. S3 notifications are delivered at least once; for an asynchronous Lambda invocation, Lambda retries function errors twice by default, and an event can still be invoked more than once even when a prior attempt reported no error. Events may be discarded after they exceed their age limit or exhaust retries. Depending on the service, configure a failure queue or on-failure destination, monitoring, and a replay procedure. Distinguish retained failed events from the retry logic of the broker, Lambda, handler, and Airflow; a dead-letter queue alone does not make the whole pipeline recoverable.

Finally, prevent a handler from triggering itself forever: if Lambda runs when a new object appears under an S3 prefix, writing output to that same prefix can invoke the function again. Use a separate bucket or scope the trigger to the input prefix. These details apply to S3/Lambda; the general pattern remains: receive an event, identify the input and readiness contract, start work with a stable identity, and retain enough evidence to observe and recover it.

## 24. Combine patterns into a pipeline that can be published

A practical pipeline may have these layers:

1. **Bootstrap**: take a full snapshot of the source table into a hidden generation.
2. **Catch up**: apply CDC after the snapshot boundary while preserving required deletes and source order.
3. **Validate**: check partition coverage, row counts, or agreed invariants.
4. **Publish**: switch a pointer, view, or manifest to the validated generation and write readiness for that version.
5. **Continue**: keep receiving changes from the checkpoint.
6. **Optimize**: compact and clean up under a separate policy; do not confuse this with publication.
7. **Trigger**: notify downstream or let consumers check readiness using an agreed convention.

Not every system needs every step. The important part is to separate three milestones: data has been read from the source; data has been written and checked at the destination; and a version has been published to consumers. A source checkpoint does not by itself say that the output has been published.

## 25. Main example: load a large orders table, then catch up with changes

Assume the source database contains tens of millions of orders. We need a complete Bronze baseline and want downstream to start only after the copy includes the committed changes in scope. The connector and database provide a consistent snapshot associated with log position p0. Changes have stable order keys; updates apply to the row with the same key, and deletes are represented correctly at the destination.

| Time | Source / pipeline | Destination and what consumers may see |
| --- | --- | --- |
| T0 | Open a snapshot at boundary p0 | Consumers keep reading the old generation |
| T1 | Scan orders in the snapshot | Write to a new, unpublished generation |
| T2 | Source commits order o-42, changing its state to shipped at p1 | CDC places the change after p0 in the stream |
| T3 | Source deletes order o-17 at p2 | CDC emits a delete; the copy removes or tombstones it |
| T4 | Snapshot finishes; apply p1, p2, and catch up through p37 | Validate the baseline, changes, and progress |
| T5 | Publish the new generation with version/checkpoint p37 | Consumers start from the completed version |
| T6 | Receive p38 onward | Continue maintaining the copy |

p0 and p37 are illustrative log positions, not numbers used by every database. We assume the connector has a protocol that joins the snapshot to the log, the output supports upsert/delete by key, and version publication is atomic or hidden behind a manifest or view. If CDC starts only after the snapshot scan with no shared boundary, p1 could be lost.

The p37 mark does not mean that every event with an earlier event time has arrived. It describes capture and application progress at the source. An event-time watermark answers a different question.

## 26. Change one condition: the marker appears before the final file

Suppose downstream sees READY at 10:00:00, while the final file is not written until 10:00:04. The consumer opens the dataset as soon as it sees the marker and aggregates the files that are present. It publishes a partial result. The marker was wrong because the producer wrote it before the final step.

Write readiness only after all required files and metadata have been written, the correct generation or partition has been checked, and the version can be published. If a write fails, no marker appears; the consumer keeps waiting or receives a failure signal. If a directory contains an old marker, give each run a version or its own path so it cannot reuse a stale signal.

## 27. Self-check: yesterday’s data arrives late

A consumer has processed an event-time partition for Monday. On Wednesday, a device sends another row whose event time is Monday. Under an immutable-partition contract, the consumer will not see the new row. Under a mutable-partition contract, the producer must publish a new version or send a signal that causes the consumer to rerun the affected region.

Do not use an event-time watermark or the existence of Tuesday’s partition as proof that no more Monday rows can arrive unless the source contract guarantees it. If the business needs an absolute close, it needs a separate closeout or reconciliation process beyond stream-processing progress.

## 28. Summary: keep progress, completeness, and publication distinct

The Chapter 2 summary makes clear that ingestion is not just a one-time front door for data. Full loads, incremental loads, CDC, replication, compaction, readiness, and triggers solve different problems; they can be used in an ETL/ELT extract stage or inside a business job. A pattern is useful only when its assumptions fit the source, destination, and consumers.

The summary connects two patterns to practical costs. Without a readiness marker, a consumer may read a dataset that is missing files or partitions. Without suitable compaction, a lakehouse may spend many API calls listing and opening too many small files; compaction reduces that kind of overhead but still needs compute, I/O, and safe publication/cleanup rules. This is the consequence described by the author, not a guarantee about every lakehouse.

Replication prioritizes preserving data and metadata; transformation replication changes data before sharing it. Readiness markers and external triggers help coordinate consumers, but answer different questions: is the data complete, and when should work start checking or processing it? Before downstream reads, answer three questions: how far has the source been read, what has been written and verified at the destination, and which version has been published? Those answers distinguish pipeline progress, data completeness, and readiness.

The four footnotes at the end of the chapter are reading pointers, not full explanations in Chapter 2: the Proxy Pattern is developed in Chapter 4; Debezium also has Embedded Engine and Server runtimes alongside Kafka Connect; in-depth MirrorMaker 2 behavior is deferred to Apache’s documentation; and the small-file discussion points to Chapters 4–5 of Rukmani Gopalan’s *The Cloud Data Lake* (O’Reilly, 2023). For the mechanisms, continue with the [Proxy Pattern](/en/notes/messaging/pipeline-idempotency-updates-and-immutable-data/) and [Kafka Connect and CDC contracts](/en/notes/messaging/connectors-cdc-and-pipeline-contracts/); MirrorMaker 2 is covered in the [Kafka Geo-Replication documentation](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/). These notes direct readers to deeper sources; the footnotes do not add mechanisms that Chapter 2 does not explain.

Ingestion is only one stage of data processing. The author ends the chapter by reminding readers that processing has its own failure patterns; Chapter 3 turns to them. Continue with [Data Errors, Duplicates, Late Records, and Filtering](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/).

## Sources and cross-checks

- *Data Engineering Design Patterns*, Preface and “How to Use This Book”, PDF pp. 10–17 (p. 17 only resolves the repository sentence continued from p. 16): pattern origin, anatomy, trade-offs, reader background, and companion-code setup.
- *Data Engineering Design Patterns*, Chapter 1, “Introducing Data Engineering Design Patterns”, PDF pp. 24–35: the recipe analogy for pattern fit, reuse, and consequences; the Dead-Letter example on pp. 26–27; the Chapter 2–10 roadmap on pp. 29–31; and the blog analytics case study. Figure 1-1 on p.32 and the Gang of Four, backfill, and Medallion footnotes on p.35 were checked.
- *Data Engineering Design Patterns*, Chapter 2, “Data Ingestion Design Patterns”: Full Loader and version-publication examples, PDF pp. 36–45; Incremental Loader, delta columns, partitions, deletes, backfills, and Airflow/Spark example, PDF pp. 46–54; Debezium/PostgreSQL CDC, Delta Lake Change Data Feed, Replication, and Passthrough Replicator, PDF pp. 55–67; replication latency, Kafka/object replication, the Transformation Replicator, PII, schema drift, and SQL/Spark projections, PDF pp. 68–77; Compactor, small-file costs, table/Kafka compaction, and cleanup boundaries, PDF pp. 78–84; Data Readiness, Readiness Marker, partition markers, `_SUCCESS`, Airflow FileSensor, and the final publication task, PDF pp. 85–91; Event Driven and External Trigger, push versus pull, context propagation, and the S3/Lambda/Airflow example, PDF pp. 92–99; the Chapter 2 summary, credential warning in an example, and footnotes pointing to Proxy, Debezium Embedded Engine/Server, MirrorMaker 2, and small-file reading, PDF pp. 100–101.
- Product references: [Amazon Redshift column-level GRANT](https://docs.aws.amazon.com/redshift/latest/dg/r_GRANT.html); [Delta Lake table utilities](https://docs.delta.io/delta-utility/); [Apache Iceberg 1.9.2 maintenance](https://iceberg.apache.org/docs/1.9.2/maintenance/) and [Spark procedures](https://iceberg.apache.org/docs/1.9.2/spark-procedures/); [Apache Hudi 1.2.0 compaction](https://hudi.apache.org/docs/1.2.0/compaction/) and [cleaning](https://hudi.apache.org/docs/1.2.0/cleaning/); [Apache Kafka 4.4 topic configurations](https://kafka.apache.org/44/configuration/topic-configs/) and [Kafka 4.1 log compaction design](https://kafka.apache.org/41/design/design/#log_compaction); [Apache Airflow 3.3 Sensors](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html); [Hadoop 3.4.3 Manifest Committer Protocol](https://hadoop.apache.org/docs/r3.4.3/hadoop-mapreduce-client/hadoop-mapreduce-client-core/manifest_committer_protocol.html); [PostgreSQL 18 VACUUM](https://www.postgresql.org/docs/18/sql-vacuum.html); [Amazon Redshift VACUUM](https://docs.aws.amazon.com/redshift/latest/dg/r_VACUUM_command.html). These product operations were checked separately; they are not treated as one shared compaction or cleanup standard.
- *Data Engineering Design Patterns*, Appendix, “Summary of Patterns”, PDF pp. 702–730: cross-check of use cases and gotchas for the ingestion patterns covered here.
- [Debezium PostgreSQL connector documentation](https://debezium.io/documentation/reference/stable/connectors/postgresql.html): current cross-check of snapshots, change streaming, and WAL positions; configuration depends on database and connector versions.
- [Apache Kafka 4.1, Log Compaction](https://kafka.apache.org/41/design/design/#log_compaction) and [Kafka 4.2 topic configurations](https://kafka.apache.org/42/configuration/topic-configs/): per-key log compaction, tombstones, and background cleanup.
- [Delta Lake Change Data Feed](https://docs.delta.io/delta-change-data-feed/): an example of row-level changes, version positions, and retention.
- [Kafka 4.4 Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/): cross-check of MirrorMaker 2 for copying topics between Kafka clusters; this is inter-cluster replication, distinct from replication within a cluster.
- [Amazon S3 Replication](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication.html) and [S3 Replication Time Control](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-time-control.html): cross-check of one product’s configuration, latency, metrics, and conditions; SLA thresholds have a specific scope and conditions.
- [BigQuery `SELECT * EXCEPT`](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/query-syntax.md) and the [Databricks `*` clause](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-star): cross-check of column exclusion syntax and dialect limits.
- [PySpark DataFrame API](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/dataframe.html) and [`DataFrame.drop`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.drop.html): cross-check of column dropping and `sortWithinPartitions`; the latter sorts only within each Spark partition.
- [AWS CLI `s3 sync`](https://docs.aws.amazon.com/cli/latest/reference/s3/sync.html): `--delete` removes objects that exist only at the destination; `--dryrun` can preview a planned operation.
- [Apache Airflow Sensors](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html): sensors wait for a condition; `poke` occupies a worker slot, while `reschedule` releases it between checks.
- [Apache Airflow templates reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html): `ds` is the logical date for DAG runs with one; data intervals represent data-time ranges, while `run_id` identifies a run.
- [Airflow Amazon Glue Catalog partition sensor](https://airflow.apache.org/docs/apache-airflow-providers-amazon/stable/_modules/airflow/providers/amazon/aws/sensors/glue_catalog_partition.html), [Google Cloud BigQuery sensors](https://airflow.apache.org/docs/apache-airflow-providers-google/stable/_api/airflow/providers/google/cloud/sensors/bigquery/index.html), and [Databricks operators and sensors](https://airflow.apache.org/docs/apache-airflow-providers-databricks/stable/operators/index.html): current cross-checks for these integrations; exact names and behavior depend on provider version.
- [Apache Airflow event-driven scheduling](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/event-scheduling.html): a current example of starting a DAG from an external event.
- [Apache Airflow 3.3 Dag Runs](https://airflow.apache.org/docs/apache-airflow/stable/dag-run.html), [FAQ](https://airflow.apache.org/docs/apache-airflow/3.3.1/faq.html), [Airflow 3.3.1 configuration reference](https://airflow.apache.org/docs/apache-airflow/3.3.1/configurations-ref.html), and [public REST API reference](https://airflow.apache.org/docs/apache-airflow/stable/stable-rest-api-ref.html): current `schedule=None`, externally triggered runs, `conf`, the DAG Run API v2 endpoint, and its conflict response; `max_active_runs` caps active runs while `depends_on_past` controls task dependencies across runs. These references update the book’s older API example; they do not imply exactly-once execution.
- [Amazon S3 Event Notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html), [event message structure](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-content-structure.html), and [Lambda context](https://docs.aws.amazon.com/lambda/latest/dg/python-context.html): S3 is at-least-once and may reorder delivery; object keys are URL/form encoded; `sequencer` compares order only for the same key; Lambda context supplies an invocation request ID. The need for a separate stable business key is a design conclusion from these semantics, not an exactly-once guarantee. [S3 notification loop guidance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html) explains how a function writing to its own triggering bucket can recursively invoke itself.
- [AWS Lambda asynchronous error handling](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html), [invocation configuration](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-configuring.html), and [retaining invocation records](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-retain-records.html): default retries for function errors, event-age limits, duplicate deliveries, and dead-letter/on-failure destinations. These are Lambda-specific behaviors, not a guarantee for every trigger system.

The p0 and p37 positions, table and row names, and times in the example are illustrative; they are not a benchmark or a claim about a connector that was run. Snapshot-to-log alignment, version publication, and storage cleanup must be verified for the specific product in use.
