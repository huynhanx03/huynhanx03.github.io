---
title: "Data Quality, Schema Evolution, and Observation"
category: "Messaging"
tags: ["data-engineering", "data-quality", "schema-evolution", "observability"]
description: "Follow how audits, constraints, schema compatibility, and observers work together so incorrect data does not silently become a consumer contract."
updated: 2026-11-05
translationKey: "messaging/data-quality-enforcement-and-schema-consistency"
---

A sales pipeline can read its file, parse every row, and write its table. A few weeks later, however, a dashboard reports negative revenue. The job still appears healthy; the amount column is still an integer; and the data still has every column consumers expect. The problem is not syntax. A source service sent a value whose meaning was wrong, and the pipeline had no rule to catch it.

To handle this kind of failure, examine data through three questions: does each record satisfy its business rules, can the schema change without breaking consumers, and do the current rules still describe the data being produced? Chapter 9 of *Data Engineering Design Patterns* builds three groups of mechanisms around those questions: **enforcement**, **schema consistency**, and **observation**.

## A valid type does not guarantee a valid meaning

Suppose a batch contains these sales events:

| event_id | event_type | amount_cents |
| --- | --- | ---: |
| S-104 | SALE | 12,000 |
| S-105 | SALE | -20,000 |

Both money values are integers. If the schema only requires event_id and event_type to be strings and amount_cents to be an integer, both rows pass the type checks. Summing them gives 12,000 + (-20,000) = -8,000 cents.

In this example, the business contract says a SALE event must have a positive amount. Row S-105 is therefore wrong even though its structure is valid. If amount_cents is a signed amount shared by SALE and REFUND events, a negative value might be correct. A rule must say which event type it applies to; the number alone does not tell us what it means.

Data quality commonly fails in three ways:

- **Incomplete data:** an expected file, column, record, or time interval is missing.
- **Inaccurate data:** a value does not represent the real event or violates a business rule.
- **Inconsistent data:** related pieces of data do not agree, such as a transaction referring to a customer that does not exist.

Type checking is only one part of the contract. A trustworthy pipeline checks what consumers rely on and understands the limits of each protection layer.

## AWAP audits input and output before publication

**Audit-Write-Audit-Publish (AWAP)** places two checks around a transformation. It extends WAP with a lightweight input check in addition to validating the result before publication. We audit the input, transform it and write the result to a staging area; then we audit that result before allowing it to be published.

The book opens with website-visit statistics. The unique-visitor count fell by 50% in a week, so the product team assumed the system had a problem and started a marketing campaign. While investigating, engineers found that the unique-visitor aggregation itself had been wrong, so the campaign was stopped. The story shows how a pipeline can succeed operationally while leading a team to act on incorrect numbers. AWAP adds checks before results are trusted so important errors do not pass through unnoticed.

Figure 9-1 summarizes the flow: audit input → extract/transform → write an intermediate result → audit output → load into the final store. The figure does not require every check to run twice; each audit observes a different boundary.

For the sales batch, the flow could be:

1. **Audit the input:** check that the file arrived, its format is readable, required fields are present, the schema has not changed unexpectedly, and its size is within a reasonable range.
2. **Transform:** read the events and calculate a daily total.
3. **Write:** put the result in staging, without replacing the partition consumers currently read.
4. **Audit the output:** check result-level conditions, such as a nonnegative total for a batch containing only SALE events, no missing expected date, or no duplicate key.
5. **Publish:** move the staged result to the consumer-facing location only after the required checks pass.

The input and output audits may check similar-looking properties while protecting different boundaries. Checking the input column tells us whether the producer sent the expected structure. Checking the output tells us whether the transformation created unexpected NULL values. If we check only at the input, a bug in the transformation can still pass.

A concrete example in the book is a CSV file expected to contain fields `a`, `b`, and `c`. We can read its first line to confirm that the required fields are present instead of scanning the whole file just to check the header. If the input audit reads every record and transformation reads them again, the pipeline adds I/O even though a structural check did not need the remaining rows.

We do not need to scan the entire dataset twice for every rule. Place each check where it has enough information to detect a problem at a reasonable cost. Format, header, or file-size checks are usually cheap and fit at the input boundary. A check on transformation results must run after the transformation. If a full-dataset NULL check can catch NULLs from both the source and the transformation, running it at the output boundary may avoid reading the data twice. If we need to distinguish producer failures from pipeline failures, retain the relevant input check as well.

The book’s Airflow and PostgreSQL example separates the work into tasks: check that a JSON Lines file is large enough, contains enough lines, and has no invalid JSON lines; flatten the data; verify that required columns are not NULL after processing; and only then load the final table. The input audit focuses on the file delivered by the producer, while the post-transformation audit validates what the pipeline is about to write.

Unit tests remain the first line of defense for logic. They verify cases we deliberately write down; AWAP audits real data, which can change after those tests are written. The two complement each other: an audit does not replace tests, and tests cannot guarantee that future production data will match the cases we already know.

An audit can inspect individual records or the dataset as a whole. A record-level check asks whether a value is valid. A dataset-level check asks whether row counts dropped unexpectedly, keys remain unique, the NULL rate increased, or a total matches an expectation. Dataset-level rules may depend on a time window, reference data, or a comparison threshold. State those assumptions so a real growth event is not mistaken for a failure.

## An audit can block, quarantine, or publish with a warning

An audit finding does not have to produce only one response. Choose the response according to the trust consumers need:

| Audit result | Action | What consumers must know |
| --- | --- | --- |
| The result cannot be trusted | Block publication; keep the data in staging for investigation or retry | The batch is not published; a finished processing job does not mean the data is ready |
| Only some records are invalid and the rest can be used independently | Send invalid records to quarantine and continue checking the valid portion | The dataset may be incomplete; publish it only if the contract allows partial data |
| A small deviation has different acceptable thresholds for different consumers | Publish with a quality report or metadata | Consumers can inspect the issues and decide whether to use the data |

Quarantining an invalid record here is a deliberate business decision, not a dead-letter caused by an unexpected runtime exception. If dropping a row changes the meaning of a total, dashboard, or order state, the remaining rows do not automatically become a complete dataset. In that case, block publication or label the result as partial.

An audit alert does not always prove that the producer is broken. A successful marketing campaign can cause a real spike in visits. A drop in data can result from a holiday or an upstream source that has not finished publishing. An anomaly threshold should start an investigation or a predefined response; statistical change alone should not become a critical failure without context.

## Streaming pipelines use windows or a staging layer

AWAP also works with streaming data, but the processing boundary is different:

- **Processing-time windows:** the job buffers records into a window. When the window closes, it runs the audit and chooses whether to block, dispatch invalid records, or record the issue. This requires window state and delays results until the window is ready to close.
- **Staging-based processing:** the streaming job keeps its main transformation logic and writes output to a staging table. A separate audit job reads staging, filters or blocks the data, and then promotes accepted output to the final location. This separates processing from checking, but adds a storage layer and another job.

Figure 9-2 places two implementation paths side by side. **Window-based** processing groups records into time windows and audits the buffered records when a window closes; the policy can then fail, dispatch, or ignore them. **Staging-based** processing leaves the main transformation logic intact and changes only its output location to staging; a separate audit job decides whether to promote the data to the final output. The first path embeds auditing in the stream job and holds window state. The second separates transformation from auditing but adds storage, another read, and another operational job.

The book’s continuous-stream diagram omits the input audit, making this closer to WAP: there is no complete input file to validate before processing. Many rules become meaningful only after transformation, when fields have been created or changed. This illustrates the rule-placement principle: validate at a boundary that sees enough of the resulting data. An output check can catch problems introduced by both the input and the transformation. This does not rule out checking a schema or format when a record arrives; those checks simply cannot replace an audit of transformed output.

The book’s Spark Structured Streaming example reads visit events from Kafka, parses JSON, and flattens the fields before writing each micro-batch to Delta staging with `foreachBatch`. The staging writer uses a 15-second processing-time trigger. A second audit job reads staging with a 30-second trigger, checks rows, and writes accepted data to the final location and rejected data to an error location; the code also passes `maxBytesPerTrigger = 20,000,000` on the read. These are illustrative settings from the book, not universal workload limits. The printed code omits or clips helper functions, so this note describes its flow and intent rather than reconstructing missing code.

A checkpoint keeps each query’s progress, including the offset range processed by each trigger and the state needed for recovery; it is not the staging data itself. `foreachBatch` runs write logic on a micro-batch, not once per record. The Spark 4.3.0 guide states that this callback provides at-least-once write guarantees by default. If a batch may run again, writes to staging, final, or errors should be idempotent, or use the batch ID with sink-appropriate semantics. The 15/30-second trigger settings are scheduling intervals, not delivery SLAs: if a batch overruns its interval, the next starts when the previous one finishes; if no new data is available, Spark does not start another micro-batch.

These approaches have different costs. Metadata checks such as file-format validation are usually cheap; scanning rows to apply business rules costs more compute. Window-based checks add latency: if we need the NULL distribution for a whole window, data must wait until that window is ready to close. Staging adds I/O, storage, and another job. Datasets also change, so today’s rules may not cover tomorrow’s data; enforcement should not be treated as a 100% guarantee. That is why it needs observation alongside it.

A volume audit must distinguish a real change from a producer failure. The book gives the example of a blog platform being quoted on social media, causing a genuine surge in visits. More data does not mean the source is wrong. An audit failure may call for an alert and investigation rather than an immediate critical incident.

## Constraints Enforcer puts rules near the write boundary

Instead of writing every validation in the pipeline, we can declare some rules in a schema, database, or storage format. **Constraints Enforcer** informs producers about dataset conditions and makes the system reject records that violate those declared conditions. The book’s opening case is a visit-processing batch that had run successfully for months but began producing random NULLs in required fields. Adding manual checks to an already complex job is undesirable; instead, some rules can be delegated to the database or storage format so the write boundary rejects invalid rows.

Before declaring a constraint, identify which attributes are actually required and why. Rules may come from product requirements or legislation. The book uses an orders dataset that requires an order amount and billing address, but stresses that this is a domain decision, not a universal list for every dataset.

Constraints commonly fall into these groups:

| Category | Question | Example |
| --- | --- | --- |
| Type | Is the value a kind that consumers can understand? | amount_cents is an integer; event_time is a timestamp |
| Nullability | May the field be absent? | order_id must have a value; comment may be NULL |
| Value | Is the value inside its allowed domain? | quantity is greater than zero; event_time is not in the future |
| Integrity | Does a key refer to an existing entity? | An order’s customer_id exists in the customer table |

Type and nullability often belong in the schema; the book treats type constraints as a foundation of Schema Consistency. Declaring a column nullable also tells consumers that they may need to filter or otherwise handle NULLs. A value condition may be a database CHECK or a pipeline expression. Referential integrity needs a place that can look up relationships between entities; for example, a visit may reference only a page that exists in the pages table. A simple file format can describe a type but cannot check this relationship by itself.

The book’s Delta Lake example requires `visit_id` and `event_time` to be non-NULL, then adds a CHECK that `event_time` is not in the future. When a row violates a rule, the book names `DELTA_VIOLATE_CONSTRAINT_WITH_VALUES` or `DELTA_NOT_NULL_CONSTRAINT_VIOLATED`; no row from that transaction is written. These are the errors described by the book’s example, not names to assume for every storage format. Current Databricks documentation also distinguishes enforced NOT NULL and CHECK constraints from primary key, foreign key, and unique constraints, which are informational. Scope and transaction semantics depend on the product; do not assume every database enforces the same constraint types.

The book also illustrates Protobuf with Protovalidate. Protobuf describes field types; additional validation requires `visit_id` to have a minimum length, `event_time` to be earlier than now, and `page` not to end in `html`. A rule can use a built-in constraint or custom CEL expression. When the producer calls `validate(...)` on an invalid Visit, the validator raises a `ValidationError` with the violations. Attaching a rule to the schema only helps when the producer or service boundary actually runs that validator.

Constraints give producers feedback near the write, but they have three important limits:

1. **They may use all-or-nothing semantics.** In a transaction, one invalid row can reject the whole batch. This protects the table from an invalid write, but does not necessarily give us a complete list of every error. The book notes that a database often stops at the first error, so the producer may need to fix and retry several times. We could validate on the producer side to collect all errors before writing, but then we own that logic and lose the storage layer’s immediate feedback.
2. **A storage layer may not express every rule.** Foreign keys, cross-table rules, or conditions based on history may not be supported by the format. The pipeline still needs additional checks.
3. **A shared contract may not satisfy every consumer.** Constraints are usually defined from the producer’s side and apply to the shared dataset. A nullable column can be valid for that contract but required for a particular report. That consumer still needs its own validation or filtering.

The key point is that a constraint protects exactly what was declared. It does not guarantee that the data captures the full business truth. A CHECK that amount_cents is positive will not catch a value multiplied by 100 if the incorrect value still satisfies the threshold.

## Schemas change and need a compatibility contract

Constraints usually describe the requirements of one current schema. **Schema Compatibility Enforcer** answers another question: can a new schema coexist with the data and consumers already using an older version?

The book describes three broad enforcement modes:

- **External registry or library:** a producer registers a schema; the component compares the new version with a compatibility policy before accepting it. The book’s Avro SchemaValidator example can detect incompatible changes, but the library does not let us configure a compatibility policy as a registry does.
- **Implicit validation on insert:** a table or storage format rejects writes whose schema does not match. This protects the insert boundary, but does not necessarily expose a full policy for comparing many schema versions.
- **DDL gate:** a pre-change event trigger can reject incompatible operations such as DROP or RENAME. If detailed policy is unnecessary, ALTER TABLE permission can instead be limited to authorized users.

Backward and forward are easy to confuse because they describe the direction of reading, not the direction of deployment:

| Mode | Consumer uses which schema? | Which version’s data can it read? |
| --- | --- | --- |
| Backward | The new schema | Data written with the old schema |
| Forward | The old schema | Data written with the new schema |
| Full | Both new-schema and old-schema consumers | Both old- and new-version data, under the two conditions above |

Table 9-1 in the book summarizes the changes commonly associated with each mode:

| Mode | Actions listed in the book | Reader direction protected |
| --- | --- | --- |
| Backward | Delete a field; add an optional field | A new-schema consumer reads old data |
| Forward | Add a field; delete an optional field | An old-schema consumer reads new data |
| Full | Add or delete an optional field | Both directions |

The book says transitive and nontransitive modes allow the same action types; they differ in how many versions are compared. Treat this as a teaching summary, not a universal rule for every format. For example, deleting a field can depend on whether it was optional or had a default; Confluent publishes separate compatibility tables for Avro, Protobuf, and JSON Schema.

**Transitive** adds another comparison dimension. A nontransitive rule compares the new schema only with the latest version; a transitive rule must preserve compatibility across the relevant schema history. Both approaches may accept the same small step while producing different results after several changes.

Consider the book’s example:

| Version | Schema |
| --- | --- |
| v0 | order_id is required |
| v1 | Add amount as optional, with a default of 0.0 |
| v2 | Make amount required and remove its default |

Under the example’s model, a consumer using v2 can read v1 data because v1 supplies a default for amount. Compared with the most recent version, v2 looks backward-compatible. But v0 data never had amount, so a v2 consumer cannot read all old data. A nontransitive backward policy may accept v2; a transitive backward policy must also consider v0 and reject it. The exact effect of defaults depends on the schema format and serializer, so check the rules of the tool in use.

Current Confluent Schema Registry documentation describes BACKWARD as its default and as nontransitive; BACKWARD_TRANSITIVE, FORWARD_TRANSITIVE, and FULL_TRANSITIVE are available to compare with earlier versions. Compatibility rules also depend on whether the format is Avro, Protobuf, or JSON Schema. The book deliberately leaves NONE out of the protection modes because it disables compatibility checks. Do not call a change “compatible” only because it passes an informal rule of thumb; check the actual schema using the same format, subject, and policy as the producer.

The next examples show where enforcement acts. In the Kafka Schema Registry example, the visit schema is configured as forward-compatible and contains `visit_id` and `event_time`. A producer tries to send a record without `visit_id`; the registry returns a 409 error because the old schema still needs that field and has no default. A producer cannot simply omit the field and expect every old consumer to understand the record.

The Delta Lake example starts with a table containing `visit_id`, `page`, and `event_time`; new input adds `ad_id`. The write is rejected because the target schema does not yet contain that column. The book’s example does not enable schema evolution. Current Delta Lake supports adding columns when evolution is explicitly enabled for a write; syntax and scope depend on the version. The lesson is not that Delta always rejects new columns, but that the target schema changes only under a configured policy.

Schema compatibility protects data exchange while a schema changes. It does not check whether an order amount matches the real transaction. Data quality and schema evolution are related, but neither replaces the other.

## Schema Migrator changes a contract in stages

A compatibility policy does not permit every change we may need. Sometimes a field must be renamed, its type must change, or it must be removed. **Schema Migrator** makes potentially breaking changes in stages so producers can change the structure while consumers still have time to move to the new contract.

The book explains the need with a visit message that has grown to about 60 attributes. Related user fields—such as login, email, and age—are scattered through the message; consumers would rather read them as one `user` entity. Changing the schema all at once would break consumers that still use the old structure. Compatibility Enforcer decides which changes are allowed; it does not organize the migration. In the chapter’s workflow, migration relies on nontransitive compatibility: a policy that requires every new version to remain compatible with the entire history can block a rename or field removal. This is a condition of the described pattern and selected policy, not a universal rule for every format.

A registry also adds interaction overhead: producers need to validate records against the latest schema. That cost should be weighed against catching incompatible changes early.

The main migration cases are:

| Change | Migration approach | When can the old field be removed? |
| --- | --- | --- |
| Rename | Add the new field, keep both fields temporarily, and move consumers in stages | After the transition deadline, when no consumer uses the old name |
| Type change | Create a new field with the target type and conversion logic; run it beside the old field | Once consumers read the new type and old data has been handled |
| Removal | Find a replacement if consumers still need the field; otherwise delay or cancel removal | Only with enough evidence that no consumer depends on it |

A rename from `from_page` to `referral` can be deployed like this:

1. Inventory consumers that read from_page and agree on a transition date.
2. Add referral; during the transition, keep producing both fields with the same meaning. During the agreed grace period, the old schema remains valid so consumers that have not migrated can continue processing it.
3. Update consumers in stages to use referral. Track remaining use of the old field if lineage or telemetry is reliable enough; the [Fine-Grained Tracker in the data-lineage note](/en/notes/messaging/data-observability-freshness-and-lineage/) explains how to trace columns or records.
4. After the transition period and with evidence that consumers have moved, publish a schema without from_page.

The book’s SQL example shows why an in-place rename is unsafe while consumers are still running: `ALTER TABLE ... RENAME COLUMN from_page TO referral` makes the old query fail with `column "from_page" does not exist`. Add referral first, migrate consumers in stages, and remove from_page only afterward. If a consumer still needs the value and there is no replacement field, removal cannot yet be done safely.

A type change often needs a new field and explicit conversion logic. The book’s example is converting a heterogeneous date-time text attribute to an epoch timestamp to make processing easier. If some old strings cannot be parsed, decide how to handle them before stopping production of the old field. Field removal requires evidence that no consumer still uses it; if a consumer depends on it and there is no replacement, delay or cancel the removal.

The period in which both old and new fields exist increases storage, network transfer, I/O, and metadata. This is the cost of giving producers and multiple consumers time to migrate independently. There is no fixed transition period that fits every system; it depends on rollout speed, rollback needs, and how long old data remains stored.

Page 625 gives two more examples of schema-size costs. The book says Protobuf guidance warns against hundreds of fields because each field, even when unset, takes at least **65 bytes**. The current Proto Best Practices guide instead says each field adds roughly **65 bits to a C++ object in memory** (8 bytes for a pointer and another presence bit when the field is optional). These figures differ in both unit and implementation scope; do not treat them as the same measurement. The qualitative warning still matters: a message with too many fields can produce so much code that Java reaches its generated-method-size limit at compile time.

The book also says that, at publication time, Delta Lake collected statistics for the first 32 columns by default and that raising the limit could affect write time. The current Delta documentation still sets `delta.dataSkippingNumIndexedCols` to 32 by default. Changing the property does not automatically recollect statistics for old data; it changes the scope of future collection and how data skipping uses statistics. Schema size therefore has costs beyond storing extra columns: account for metadata, write time, and whether statistics are useful for the chosen column order.

With Protobuf, distinguish the wire format from the schema API. Binary wire data identifies a field by its tag number, so changing only a field name does not change that field’s encoded bytes. Generated code, JSON, or TextFormat may still depend on the name. When deleting a field, Protobuf documentation recommends reserving both its tag number and name so they cannot be reused; changing a type is usually difficult to roll out safely even when some types can parse over the wire. Check every serialization and consumer path, not only binary decoding.

## Observation finds problems that enforcement does not know about

Audits and observers do different jobs:

- An **audit** applies a known set of rules to data and may block publication.
- An **observer** records what the data looks like in practice, such as value distributions, NULL rates, new unprocessed fields, or lag. Those observations help us notice change and update the rules.

In its comparison on page 629, the book uses auditing to mean a check that blocks the pipeline when it finds a problem. Other designs may record an audit result, attach a quality label, or decide based on a threshold; the important point is to state whether the result blocks publication.

Enforcement protects only the rules that have been written down. If we do not yet know whether a new value is valid, an old CHECK may raise no warning. An observer does not decide whether data can be published; it helps a person or another policy recognize that the contract needs review.

Data quality is also different from pipeline availability. A pipeline can finish successfully while producing incorrect data. Conversely, a quality audit can pass on an empty dataset if it never checks whether a new batch was expected. To detect a stopped or late pipeline, or a missing partition, track freshness, expected volume, or offset progress alongside content-quality metrics.

## Offline Observer affects the pipeline less but may report late

An **Offline Observer** is a job separate from the data-generation flow. It can run overnight, read new partitions, calculate row counts, NULL rates, value distributions, or a profile, then store those results in a monitoring table. Since it is not on the main write path, an observation failure usually does not block data generation.

That independence comes with delay. If a pipeline runs hourly and the observer runs once a day, consumers may already have used poor-quality data before the report arrives. Processing many hours in one scan also costs more compute; sampling reduces cost but may miss rare problems.

If the observer retries after failure, it needs to analyze the same data range. The book’s Airflow example has three steps: `wait_for_new_data` uses a `SqlSensor`, `record_new_observation_state` uses a `PostgresOperator`, and `insert_new_observations` also uses a `PostgresOperator`. The state-recording step stores the first and last row IDs for each run; the aggregation task uses that range to write the observation. Example 9-21 limits its query to this ID range with `BETWEEN` and records metrics such as total rows and invalid rows for several fields; the SQL is clipped, so we cannot infer the omitted validation conditions. Freezing the scope lets a retry process the same batch instead of accidentally reading a different one. For a stream, offsets per partition can identify the processed range. This assumes IDs or offsets describe a stable append-only range. If rows in that range can change, minimum and maximum IDs do not freeze their contents; use an appropriate snapshot or version boundary.

The Spark example keeps the Offline Observer as a separate Structured Streaming job and uses `foreachBatch` to run observation logic on each microbatch; it also creates an HTML report with ydata-profiling. Figure 9-4 shows a dataset summary and per-variable analysis, including data types, missing values, and distributions. The book’s code is clipped at the page edge, so it does not support reconstructing the missing trigger, sink, or processing code. Current Spark documentation says `foreachBatch` receives each microbatch’s output and its batch ID; writes are at-least-once by default, so use the batch ID to prevent duplicates or make the sink idempotent if retries can write an observation again.

In the offline lag example, a separate observer compares the last offset committed by the data-generation job in its checkpoint with the latest offset available on the topic. The function returns lag for each partition: `offset_lag = last_available_offset - last_processed_offset`. Keeping one result per partition helps reveal a lagging partition even when the topic appears to be progressing overall. This is a measurement by a separate observer; the next section distinguishes how an Online Observer can collect metrics during processing.

## Online Observer reports sooner but shares the pipeline’s risks

An **Online Observer** runs as part of data generation so metrics are available just after a batch or microbatch. The book motivates it with an unexpected zip-code format: a weekly Offline Observer found the upstream regression, but users saw the bad data first. An Online Observer shortens that delay; by itself it produces observations, so it prevents publication only when the pipeline explicitly connects those results to a gate. For a batch pipeline, there are two common placements:

- **Parallel Split:** after transformation, the load and observation branches run concurrently. This finishes sooner, but the observer may inspect data before loading has completed or before storage applies a conversion. Its view may not match what consumers can actually read.
- **Local Sequencer:** load the data first, then run observation. The report better reflects the consumer-visible state, but the pipeline finishes later. If the goal is to measure the transformation before load, we can deliberately observe staging; then we must call it post-transformation quality, not the quality of published data. The book’s Airflow example can let the main workflow finish even if observation fails, using a final task with the all_done trigger rule. If we do this, record and alert on observation failure separately; a successful job status does not mean fresh metrics exist.

Airflow Example 9-25 puts synchronization, cleanup of old rows, copying data, recording observation state, and inserting metrics in the same DAG as data generation. The book uses a final no-op task with `all_done` so the DAG can report success even when observation fails. Current Airflow documentation confirms that `all_done` only requires upstream tasks to have finished; if the final task succeeds, the DAG run can be marked successful even if an earlier task failed. If pipeline status is intentionally separated from observer status, alert on observation failures through a separate signal.

In streaming, the observer is usually integrated into the processing job rather than run as a separate pipeline. The reader carries each record’s partition and offset; one accumulator keeps the maximum offset per partition, while other accumulators count total events and records missing `event_time`, `user_id`, or `page`. The book uses `foreachPartition` to calculate these values during processing instead of reading the input again for lag and quality metrics. A `PartitionWithOffset` stores the partition/offset pair; when the driver reads the accumulator, Spark merges results from the executors.

An accumulator is a Spark aggregation mechanism, not durable state. Current Spark documentation warns that a merge failure may be ignored even though the task succeeds; updates in actions also have different guarantees from updates in transformations, where re-execution may add them more than once. Accumulator metrics are useful for observation, but they should not be the sole proof of a business invariant or the only publication gate. This collection method differs from the Offline Observer example above: the offline job reads the checkpoint and topic later, while the online job collects metrics as it processes data. In both cases, keep lag per partition so a slow partition is not hidden by overall progress.

Figure 9-6 places data writes and observation writes inside the same streaming job, showing why an observer error or memory pressure can affect processing. Sampling reduces the work but may miss a signal; no sampling rate fits every dataset.

Data observability is broader than record quality: CPU, memory, and disk usage of processing tools are operational signals too, and they are often available close to real time through an Online Observer. Still, a healthy CPU chart does not prove the data is correct; a stable NULL rate does not prove the pipeline is receiving new data. Each signal answers a different question.

The chapter closes by connecting three enforcement layers with two observation patterns. AWAP, Constraints Enforcer, and Schema Compatibility Enforcer protect against problems that have been encoded as rules or described in a schema; they cannot detect what we have not considered. An Offline Observer trades freshness for independence and less impact on the main pipeline. An Online Observer shortens the wait for metrics but adds delay or risk to data generation. Choose based on the cost of late detection, compute cost, and whether observation should decide publication or help the team update its rules. Chapter 10 continues with [data observability and lineage](/en/notes/messaging/data-observability-freshness-and-lineage/).

## Follow one batch through the protection layers

Return to the two sales rows. The input audit confirms that the file is readable, the schema is correct, and the batch has the two rows the source reported. Since no rule yet requires a positive amount for SALE, both rows continue. The transform sums them to -8,000 cents and writes the result to staging. The output audit detects a negative sales total and blocks publication; consumers keep seeing the last confirmed partition instead of new data that has not passed the checks.

After investigating, we add an event-specific rule: SALE must have a positive amount; REFUND may be negative but must refer to a valid sale. The observer tracks anomalous values and the refund rate over time to catch drift. If the business later permits negative adjustments under SALE, we revise the contract and validate by event_type instead of keeping an amount greater than zero rule for every event.

The layers have distinct roles: AWAP decides which batch can be published, constraints reject values with known rules, schema compatibility manages structural change, and observation helps find missing or outdated rules. None of them replaces all the others.

## Check your understanding

An orders table has a string order_id, an integer quantity, and a non-NULL integer amount_cents. If we check only types and NULL values, what conditions might still be missing?

Derive the answer from the table’s meaning; there is no universal rule set for every product. For example: quantity must be greater than zero; order_id is unique; currency is supported; amount_cents is nonnegative for a new order while refunds are represented separately; amount equals quantity times unit price after the rounding rule; customer_id refers to an existing customer; event_time is in a plausible range; order state moves only through allowed transitions; and the batch contains all data the source promised to send. Each rule needs the right scope: a valid refund should not be rejected by a condition that only applies to a sale.

## Further reading

- *Data Engineering Design Patterns*, Chapter 9, “Data Quality Design Patterns,” PDF pp. 584–648. The AWAP section credits the WAP pattern to Michelle Ufford’s 2017 DataWorks Summit talk, “Whoops, the Numbers Are Wrong! Scaling Data Quality @ Netflix.”
- [Confluent Schema Registry: Schema Evolution and Compatibility](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html) — compatibility directions, transitivity, and format-specific rules.
- [Apache Avro 1.12: SchemaValidatorBuilder](https://avro.apache.org/docs/1.12.0/api/java/org/apache/avro/SchemaValidatorBuilder.html) — reader/writer directions and validation against the latest or all supplied schemas.
- [Delta Lake: Table batch reads and writes](https://docs.delta.io/delta-batch/) — default schema enforcement and explicit schema-evolution options by version and operation.
- [PostgreSQL 17: Event Trigger Behavior](https://www.postgresql.org/docs/17/event-trigger-definition.html) and [SQL Server: DDL Triggers](https://learn.microsoft.com/en-us/sql/relational-databases/triggers/ddl-triggers?view=sql-server-ver17) — trigger timing and DDL rejection or rollback differ by database.
- [Protocol Buffers: Proto3 Language Guide](https://protobuf.dev/programming-guides/proto3/) and [Best Practices](https://protobuf.dev/best-practices/dos-donts/) — field numbers, field deletion, and schema-change risks.
- [Delta Lake: Table Properties](https://docs.delta.io/table-properties/) — the current default, statistics-collection scope, and effects of changing `delta.dataSkippingNumIndexedCols`.
- [The author’s Chapter 9 example code](https://github.com/bartosz25/data-engineering-design-patterns-book/tree/master/chapter-09) — supplemental Schema Migrator examples; check the version and environment before applying them.
- [Buf: Protovalidate](https://buf.build/docs/protovalidate/overview/), its [official source repository](https://github.com/bufbuild/protovalidate), and [custom CEL rules](https://buf.build/docs/protovalidate/schemas/custom-rules/) — message and field validation, including rules defined with CEL.
- [Databricks: Constraints](https://docs.databricks.com/aws/en/tables/constraints) — the scope of NOT NULL, CHECK, and informational constraints in this product.
- [Apache Spark 4.3.0: Structured Streaming Programming Guide](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html) — triggers, checkpoint recovery, and `foreachBatch` semantics in micro-batch processing.
- [Apache Spark 4.3.0: RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html) — accumulator access by drivers/executors, action/transformation semantics, and update-merge limits.
- [Apache Airflow: DAGs and trigger rules](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) and [DAG run status](https://airflow.apache.org/docs/apache-airflow/stable/dag-run.html) — `all_done` can result in a successful DAG even when an earlier task fails.
- [YData Profiling](https://docs.profiling.ydata.ai/latest/) — HTML reports, per-variable profiles, missing data, and outliers.
