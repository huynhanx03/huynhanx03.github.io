---
title: "Replay, Backfill, and Projection Rebuilds"
category: "Messaging"
tags: ["messaging", "replay", "backfill", "projection", "recovery"]
description: "Follow how historical data creates a new projection, coordinate a snapshot with a change stream, keep the old version for rollback, and prevent replay from repeating side effects."
updated: 2026-11-04
translationKey: "messaging/replay-backfill-and-projection-rebuilds"
draft: false
---

A store wants to replace its search index so it can support new product names, synonyms, and ranking. The current product table contains only the latest state; the change stream can be replayed, but its history is retained for a limited time. The old index is still serving customers, while the new application needs several years of data to compute its new fields.

This is when teams use **replay**, **backfill**, or **rebuild**. The terms are often mixed together, but they answer different questions: which data will we run again, which missing range will we fill, and from what source will we recreate the target state? We will use a search index to follow both the write and read paths, then change one condition to see when we can switch to the new version.

## 1. A projection is state computed from another source

A **projection** is a structure created to serve a particular kind of read: a search index, cache, aggregate table, or materialized view. An authoritative source holds the data or events; the projection applies a transformation so searches or queries are faster.

A product change follows the **write path**: the application writes source data, then processing steps update the index. When a customer searches, the **read path** reads the index and constructs a response. Figure 13-1 in DDIA uses a search index to show these paths meeting at derived data. Changing the index does not change the source data; it changes how the system prepares results before a customer asks for them.

## 2. Replay, backfill, and rebuild have different scopes

In this note, we use three working definitions:

- **Replay**: feed a range of stored data through a processing pipeline again to continue processing or recompute output.
- **Backfill**: add missing data to a projection, time range, tenant, or new field. A backfill may use replay, a snapshot, a source query, or a combination.
- **Rebuild**: create a projection’s state again from the beginning or from a consistent snapshot, usually to fix a defect or change the data model.

Teams may use the terms differently. The important part is to record the input range, target output, starting and ending checkpoint, and whether live data continues to arrive during the job.

One example shows why the convention should be explicit: *Data Engineering Design Patterns* uses backfill for any task that processes past data, including data that was already processed; the author notes a small technical difference between reprocessing and backfill. The definitions above are this note’s working usage. When reading another source, confirm its scope instead of inferring it from the label.

## 3. History lets a projection evolve with new requirements

DDIA distinguishes stream processing, which reflects new input in a derived view with low delay, from batch processing, which reprocesses large amounts of accumulated data. When history can be run again, we can create a different data model instead of only adding an optional field to the old schema.

For example, the current index stores `name` and `category`; a new requirement needs `normalized_name`, `search_terms`, and `ranking_features`. A new projection can compute these fields from stored source data. If the required data is no longer available, new code cannot reconstruct the past by itself.

## 4. A rebuild is a transformation with inputs and a version

To reason about a projection, write it as a function: `Projection = Transform_v(Inputs)`. The `v` is the rule version; `Inputs` include events or snapshots, reference data, and configuration that changes the result.

If the same inputs, transformation version, and reference data always produce the same output, we can rerun the job to recover or compare results. If the code silently calls the current exchange-rate service, an external API, or the current clock, two replays may produce different answers. Record the factors that affect the output: transformation version, schema, dictionary, timezone, configuration, and versioned reference data.

DDIA notes that a derivation from an event log can be designed to be **deterministic** and **idempotent**: the same ordered history and rules produce the same state, while reprocessing does not create an unintended extra effect. This depends on stable inputs and transformations; storing events in a log does not by itself make an email or external API call safe to repeat.

The transformation version is also part of the data’s meaning. When `Transform_v2` changes name normalization, do not overwrite the v1 index while calculating it; create a new output generation so we know which rule produced each record.

## 5. Choose the historical source before choosing a replay command

Two common input sources are:

1. **A snapshot of current state**: useful for building a view of today’s state when the snapshot contains every required field.
2. **A change log**: needed when the projection depends on order, history, time, or past transitions.

The latest snapshot cannot answer every question about the past. If we recompute daily search counts or the exchange rate at purchase time, current state does not contain enough history to derive those results. Conversely, if we only need the products currently for sale, a current snapshot may be enough; processing every old event would add unnecessary work.

Define when the output must be correct: current state, state as of a point in time, or the full transition history. Choose inputs that answer that question.

## 6. Retention limits what can be rebuilt

“Replay from the beginning” is meaningful only if the source still retains enough data. In Kafka, a topic with the `delete` policy can remove old segments based on a time or size limit. A topic with `compact` keeps the latest value for each key and may remove intermediate states. The `delete,compact` policy can apply both kinds of cleanup.

Therefore, a compacted log may be enough to rebuild the latest state for every product, but not enough to reconstruct every change over time. Tombstones that represent deletions also have their own retention; a consumer taking a long time to scan a snapshot may no longer see a tombstone by the end. Check retention for each partition and the tombstone policy before promising that a backfill can be rerun.

If the broker no longer has enough history, options include taking a snapshot from the authoritative source, using another historical store, rebuilding an approximate state accepted by the business, or stopping and changing the requirement. Increasing retention after old events have been deleted does not bring them back.

## 7. Combine a snapshot and a stream without leaving a gap

When we need current state while changes continue to occur, a single snapshot becomes stale as soon as it is taken. We need a consistent point `H`: the snapshot reflects the source at `H`, and the change stream records every update after `H`.

A common process is:

1. Take a source snapshot together with a watermark or position from the CDC mechanism or source.
2. Build the projection from the snapshot and record generation and watermark `H`.
3. Read changes strictly after `H` in order and apply them until the generation catches up with live traffic.
4. If there is an overlap, identify events by ID or version so the same change is not applied twice.

Without a trustworthy snapshot watermark, guessing where to start the log can miss changes; starting too early may deliver some changes twice. The merge rule must detect duplicates and gaps, not merely run two jobs at the same time.

## 8. Time-dependent external data can make replay differ

DDIA gives the example of a purchase made in one currency when the product is priced in another. The processing flow can query an exchange-rate service on every purchase, or it can subscribe to rate updates and keep local state. If we replay an old purchase today and fetch the **current exchange rate**, the result differs from the rate used when the customer bought the product.

These lookup choices behave differently in operation. A synchronous rate-service call on every transaction asks for the rate available at that moment, but each purchase waits on a network call and depends on the other service being up. If we receive rate changes ahead of time and keep them in a local database, the processor can join a purchase event with local state instead of making an RPC. The path is usually shorter and less exposed to a rate-service outage; the local state is only as current as the updates it has received, so freshness and catch-up still need a contract.

This join depends on time: the current rate is not necessarily the rate used when the purchase occurred. To reconstruct the original result, store the rate that was used or keep enough history/versioning to query it as of the purchase time. Moving the lookup to a stream does not make the computation reproducible by itself.

To reproduce an earlier decision, we need to know which inputs were visible at the time: exchange rate, inventory state, configuration, model, or query result. We can store the reference value used, its version/as-of time, or the result of an important query. Saving the purchase event alone is not enough if its result also depends on external data that has changed.

This is why replay must inventory dependencies, not just reread messages. For an aggregation based on when an event happened, use event time or a recorded timestamp; the replay machine’s processing time is not the business time of the event. The [Per-Entity Ordering, Partition Keys, and Concurrent Updates](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/) note further distinguishes log order, versions, and time.

## 9. Separate projection rebuilds from business side effects

An event such as `PurchaseCompleted` may update a dashboard and trigger an email or a payment call. When rebuilding the dashboard, we want to recompute the projection; we do not want to send the receipt again or charge the customer again.

Separate those jobs into different handlers or outputs: the projection handler can run over history, while the side-effect handler receives live work only after the relevant state is confirmed. If one pipeline must serve both modes, pass an explicit replay mode and reject side effects that are not allowed; do not rely on “hoping the retry does not hit the API.” Event IDs and idempotency keys are still useful, but they do not replace limiting the rebuild’s purpose. The [Consumer Inbox, Idempotency, and Side Effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) note explains duplicate protection in more depth.

## 10. Example: build products-v2 beside products-v1

Suppose `catalog` is the authoritative source and CDC writes changes to a `catalog-changes` topic. The `products-v1` index serves current queries; `products-v2` needs `normalized_name` and `search_terms`. We want v2 to reflect the source at watermark 8,000 and continue updating until it catches up with live traffic.

| Component | Initial state | Role in the rebuild |
| --- | --- | --- |
| `catalog` table | Current state can be read consistently | Base snapshot if event history is insufficient |
| `catalog-changes` | Log keyed by product | Captures changes after the watermark |
| `products-v1` | Serving customer queries | Remains available and provides rollback |
| `products-v2` | Empty or new generation | Separate target for `Transform_v2` |

`H = 8,000` is illustrative. In a real system, the watermark must come from a snapshot/CDC handshake or an equivalent mechanism; do not guess it from clock times on two machines.

## 11. Create a new generation instead of overwriting the live index

Give the run a generation ID such as `products-v2-run-2026-11-02`. Record the transformation version, schema, source, starting watermark, start time, and output destination. If the job fails partway through, we can identify which output belongs to the incomplete run.

Keep v1 serving queries while v2 is computed. A defect in the new transformation that overwrites live data can both damage current results and remove the rollback path. A separate generation makes the rebuild observable and testable.

DDIA’s “Schema Migrations on Railways” box uses railway tracks to explain the transition: when changing track gauge, a third rail can let old and new trains run during the conversion; after the trains have moved over, the old rail is removed. For data, keep the old and new views side by side, move a small group of readers first, watch for errors, then increase traffic gradually. Each step can still return to the old view, but both generations must coexist and receive updates for a while, which costs extra resources.

## 12. Build a baseline from a snapshot or from history

If `catalog-changes` retains enough history and `Transform_v2` needs individual transitions, read the required history and apply it in order per key. If only part of the log remains, take a consistent snapshot at `H = 8,000` to create the baseline state. Replay pre-H events only if the projection logic needs history rather than just current state.

When a product is deleted, the snapshot must represent that it is no longer current. If the snapshot exports only the list of surviving products and has no deletion/tombstone information, a new index can accidentally keep results from an earlier run. A new generation avoids mixing old output into the new build; the snapshot and stream must still describe the source state at a defined point.

## 13. Consume live changes while the historical job runs

After recording `H`, read changes with positions greater than H and buffer or apply them to v2 in order. Consider v2 caught up only after it has processed through a newer watermark `C`, not merely because the snapshot job has finished.

If a product update appears in both the snapshot and CDC, a version check or event ID can prevent applying it twice. If v2 is slower than live traffic, set a lag threshold and throttle the backfill so it does not consume the CPU, I/O, or quota needed by the serving system.

## 14. Backfill in ranges that can stop and resume

A large backfill should be divided by partition, tenant, key, or time range. For each slice, record the start/end cursor, records read/written, errors, transformation version, and status. After a crash, resume from the last safely confirmed position instead of guessing how far the job got.

The output write must tolerate a partial rerun. For a search index, upserting by `product_id` and accepting only a newer version can make the same input produce the same target state. If the transformation creates a new row on every run, use a unique key or generation to keep retries from multiplying output.

A checkpoint must represent completed work, not merely data removed from the broker. If output is not durable when the cursor advances, an event can be skipped; if output is durable but the checkpoint does not advance, an event can run again. Either ordering needs idempotency or a transaction at the correct boundary.

## 15. Validate the new projection before switching readers

A job that “read every record” has not proved that the index is correct. Compare counts by state and partition, check deleted products, compare a sample of keys with the authoritative source, run important queries, check the latest version, and measure how far v2 lags behind live data. Equal row counts do not reveal wrong values in individual records.

Then run **shadow reads**: execute the same query against v1 and v2, but return only v1’s result to customers; measure differences for investigation. Once the contract and acceptable differences are defined, send some traffic to v2 and increase it gradually. Keep v1 until v2 meets stability criteria and rollback is no longer needed. A separate note on dataflow correctness will go deeper on end-to-end verification.

## 16. Replaying history through the same engine requires the right notion of time

DDIA describes one way to unify batch and stream processing: replay old data through the same engine used for the live stream. The chapter calls the output requirement **exactly-once semantics**: after a retry caused by a fault, the result should be equivalent to a fault-free run; partial output from a failed task must not become the final result. This is a requirement on the computation and the engine’s output boundary, not a promise that an email or write to an external system happens only once. The stream engine also needs enough history and time windows based on **event time** rather than the replay machine’s processing time. If it uses processing time, last year’s records replayed today fall into today’s windows.

Not every application needs one engine for both modes. What matters is that the historical and live computations have compatible semantics: the same logic, or an explicit and verified difference. If code, schema, or time semantics differ, the outputs may no longer be comparable.

## 17. A Kafka Streams example is a specific tool, not a general rule

Kafka Streams 4.4 provides an Application Reset Tool that can move input offsets to a selected position and delete internal topics as part of the reset process. The documentation requires stopping all instances first and recommends using `--dry-run` to review the changes. The tool does **not** reset output topics used by downstream consumers or automatically delete local state on every machine.

Resetting an application ID therefore does not mean that every output is clean for a rebuild. Determine which downstream consumers use the output, where local state remains, and which data will be deleted or replayed. This describes Kafka Streams 4.4; other frameworks have their own mechanisms and boundaries.

## 18. Change one condition, and rebuildability changes

In the product example, suppose `catalog-changes` still retains history from before `normalized_name` was introduced. We can replay that history through `Transform_v2`, keep v1 serving users, then compare and shift gradually.

Now change one condition: the log was compacted and only the latest state for each product key remains; old rename events have been cleaned up. If v2 only needs the current product list, a `catalog` snapshot may still build the current index. But if `search_terms` must reflect the synonyms and names at the time of an old transaction, the latest state cannot reconstruct that result after history is gone. Find another archive/versioned snapshot or accept a changed goal. Retention is not a minor operations detail; it determines which questions the system can still answer.

## 19. Check your reasoning: will replay send the email again?

A pipeline receives `PurchaseCompleted`, updates a revenue projection, and calls an email service to send a receipt. The team wants to fix the projection formula and replay three months of history. How can they prevent the emails from being sent again, and what should be checked first?

**Answer:** Create a rebuild path that only updates the projection, or use an explicit replay mode that blocks the email handler; do not treat a historical event as a new command to send a receipt. If replaying an email is allowed for a separate business case, use a stable idempotency key and define how previous recipients/results are handled. Before starting, verify that the source contains enough history and reference inputs to reproduce results; pin the transformation version and watermark; record the generation and checkpoint; test a small range; and confirm that the v2 output will not trigger unintended downstream effects.

## Summary: reprocessing is a deployment that uses historical data

Replay runs stored input again; backfill fills a missing scope; rebuild recreates a projection. For trustworthy results, choose the right source and snapshot point, retain enough history, version the transformation, record external inputs that affect output, isolate side effects, and build new output beside the version currently in use. Switch the read path only after v2 is caught up, compared with its source, and has a clear rollback path.

## Sources and scope

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems,” PDF pp. 563–608. W186 focuses on making derivations from logs deterministic/idempotent when inputs and rules are stable (p. 565), reprocessing history to evolve derived views (pp. 569–570), the derived-data/read-path boundary (pp. 579–581), and time-dependent inputs such as exchange rates. The “Schema Migrations on Railways” box on p. 569 uses a parallel, gradual, reversible transition between track gauges to explain the migration pattern. Unbundling/data integration routes to W183; batch/stream models to W192; API/event integration to W188; correctness and end-to-end guarantees to W198.
- *Data Engineering Design Patterns*, Chapter 1, footnote 2, PDF p. 35: the author uses “backfill” broadly for any task processing past data, including data already processed, while noting a small technical distinction from reprocessing.
- [Apache Kafka 4.4: Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/): retention, `cleanup.policy`, log compaction, and tombstone retention.
- [Apache Kafka 4.4: Kafka Streams Application Reset Tool](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/): the reset scope for input offsets, internal topics, output topics, and local state.
- [Kafka Transactions and Exactly-Once Boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/): the Kafka transaction boundary; it does not automatically include email, databases, or external APIs.
- [Outbox, CDC, and Event Publication](/en/notes/messaging/outbox-cdc-and-event-publication/): change sources and the snapshot/CDC handoff.
- [Consumer Inbox, Idempotency, and Side Effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/): duplicate delivery and protection for business effects.
- [Per-Entity Ordering, Partition Keys, and Concurrent Updates](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/): log order, keys, and versions when events depend on one another.
