---
title: "Windows, Aggregation, and Late Results"
category: "Messaging"
tags: ["messaging", "stream-processing", "windows", "aggregation", "late-data"]
description: "Follow revenue through tumbling, sliding, and session windows; separate event arrival, result emission, and state expiry."
updated: 2026-11-15
translationKey: "messaging/windows-aggregation-and-late-results"
draft: false
---

A store wants to show revenue by minute. A transaction may be sent immediately, delayed by a network outage, or adjusted later by a refund. If the system adds each event to the minute when the server receives it, the report answers “When did the server receive the money?” rather than “Which minute does the transaction belong to?” If the system waits until it can prove that no older event will arrive, a stream may have to wait forever.

We need to separate three decisions. **Window assignment** decides which time groups contain an event. A **trigger** decides when an engine evaluates or emits a provisional result. **Retention** decides how long state remains available. These decisions affect one another, but they are not the same decision.

The previous note explained [event time, processing time, and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/). This note uses those ideas to build windows, calculate aggregates, handle late events, and choose a contract that tells consumers how published results may change.

## 1. The business question determines the window

Suppose each record is a change to a store’s revenue: a sale adds money, and a refund subtracts it. The report asks, “What was the net revenue for each minute of event time?”

Before choosing an API, we need to know which timestamp is meaningful, where each minute’s boundaries fall, whether an event arriving after the first publication may revise the result, and whether consumers receive one final result or a sequence of updates. Until these questions are settled, “a one-minute window” does not fully describe system behavior.

Another example is a continuously updated stock price and a moving average over the last five minutes. Each new quote can change the result. If a producer loses its connection and later uploads two hours of old data, the system needs to know which earlier windows those quotes belong to and whether they are still accepted. This connects the question of **windows** to [event time, processing time, and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/).

Windows do more than group numbers for an aggregate. Joins between streams are often windowed too: the system pairs events only when they fall within the same time slice. A window therefore also defines which events can be treated as related; the note on [stream joins, enrichment, and state](/en/notes/messaging/stream-joins-enrichment-and-state/) explains join keys and time bounds.

## 2. Assigning events to windows differs from processing events

A window is a finite group formed from a potentially unbounded stream. In an event-time window, events are grouped by their event timestamps, not their processing times. A window can last one minute even if the stream runs for days; it groups only events whose timestamps fall inside it.

Window assignment answers, “Which groups does this event contribute to?” It does not say when a group is calculated, how output is written, or when old state is removed.

Many APIs use half-open intervals, such as [10:00:00, 10:01:00). An event exactly at 10:01:00 belongs to the next minute. Producers, engines, and reports need a consistent boundary convention; otherwise, a boundary event can be counted twice or not at all.

## 3. Tumbling windows form fixed, non-overlapping groups

A one-minute tumbling window has consecutive intervals:

| Window | Event-time interval |
| --- | --- |
| 1 | [10:00, 10:01) |
| 2 | [10:01, 10:02) |
| 3 | [10:02, 10:03) |

Each event belongs to exactly one window per key. This is a natural choice for “revenue for each minute” because each transaction contributes to one bucket.

Tumbling windows are straightforward to aggregate and explain, but a “last 15 minutes” query may need to read and combine several buckets. A fixed window does not by itself produce a continuously moving report.

*Building Event-Driven Microservices* uses Figure 6-10 to show adjacent windows at abstract boundaries t, t+1, and t+2. Its user rows show that an event at each time belongs to one bucket. The book’s business question is to find the peak hour of product usage.

## 4. Sliding and hopping windows create overlapping groups

A five-minute window can start every minute. The groups overlap: an event at 10:04 may contribute to windows starting at 10:00, 10:01, 10:02, 10:03, and 10:04, depending on the engine’s definition and end boundaries. One event can therefore update several aggregates.

Some systems call fixed-size windows with a sliding step **hopping windows**; when the step equals the window size, they become tumbling windows. Other frameworks use **sliding window** for overlapping groups. Kafka Streams 4.4 distinguishes hopping TimeWindows from SlidingWindows: Kafka’s sliding window is defined by pairs of records with the same key whose timestamps fall within a maximum interval, rather than simply being a fixed bucket that opens every minute. Read the API definition instead of inferring behavior from a generic name.

Overlapping windows are useful when a question needs frequent updates, such as revenue over the latest five minutes. The trade-off is that an event may update several pieces of state, increasing state writes and output updates.

Kafka: The Definitive Guide separates two parameters: **window size** is the range of data grouped together, while the **advance interval** (or hop) is how far the window moves each time. A five-minute window with a one-minute hop overlaps; when the hop is also five minutes, it becomes tumbling. How often the result is recalculated is a separate question: an engine may emit after each event or on a schedule without changing which events belong to the window.

There is another independent choice: **where window boundaries are anchored**. A clock-aligned five-minute bucket may start at 00:00; a job aligned to an application that starts at 03:17 may begin with 03:17–03:22. Different anchors produce different bucket identities, so two pipelines cannot compare results just because both say “five minutes.” Kafka Streams 4.4 specifies epoch alignment for tumbling TimeWindows; for another API, check its anchor and boundary convention.

Figure 6-11 in *Building Event-Driven Microservices* uses a fixed window size and advances its start by a smaller step. The ranges overlap, so an event in their intersection can contribute to both aggregates. The book’s example asks how many users clicked a product in the past hour; the window must keep moving to answer that continuously.

## 5. Session windows form around periods of inactivity

A session window has no fixed clock boundaries. For each key, the engine connects nearby events until the gap without an event exceeds the session gap. With a 20-minute gap, events for the same user at 10:00 and 10:15 may belong to one session; an event at 10:40 starts another because it is more than one gap after the previous event.

Sessions fit visits, interactions, or a device’s activity burst. They do not fit reports that need fixed clock buckets. Two sessions for the same key may also be connected if a late event falls between them while their state is still retained.

The gap does not guarantee that a session has ended forever. The engine still needs a trigger, event-time progress, and a late-data policy to know when it may publish or discard state.

The explanation on p.122 of *Building Event-Driven Microservices* describes a session window whose length follows activity: after enough inactivity, the session ends, and activity after the timeout starts a new one. The book mentions a gap in user C’s activity. Whether a late event can join two sessions depends on retained state and the engine’s policy.

Figure 6-12 on p.123 draws timelines for three users: events closer together than the session gap remain in one session, while a longer idle interval separates two sessions. Even after seeing the events currently available, an engine cannot prove that it has received all history; it can only wait for a chosen interval and then decide which events count as too late.

## 6. The key determines which groups are kept separately

If a report needs revenue by store, the key is the store identifier. The aggregate is maintained separately for each key-window combination. Currency or sales channel may also be part of the key if the report needs those dimensions.

A wrong key produces a wrong result before the aggregation algorithm begins. Grouping every store under one key produces a system-wide number; using the transaction ID as the key gives each transaction its own nearly independent aggregate.

In a distributed system, records with the same key usually need to reach the same state partition. If the input is not partitioned by the key to be grouped, the engine may need to repartition or shuffle records across the network. That adds cost, but brings contributions to the same aggregate together.

## 7. An aggregate is state updated by each event

For a revenue window, the minimum state could be the net total. A sale of 120 adds 120; a refund of 30 subtracts 30.

| Event | Revenue change | State after applying it |
| --- | ---: | ---: |
| sale | +120 | 120 |
| refund | -30 | 90 |
| sale | +80 | 170 |

Incremental calculation avoids keeping the full transaction list in memory when the operation can be combined step by step. But if an event is delivered twice, it is still added twice. Deduplication and idempotency are separate contracts; a window does not remove duplicates by itself.

Sums and counts can be combined from partial results. A different statistic, such as an exact median, may need more data or an approximate structure. “Can be aggregated” does not by itself tell us the state cost.

## 8. Local partial aggregation can reduce shuffle

The book uses an OLAP cube built from cleaned visits to show what an aggregation should retain: visit counts and average duration by user geography, device, day, or week. The cube removes event-level detail but keeps the data at the grain needed by its questions. If the entire input fits on one machine, `group by` followed by `reduce` is usually enough. When related rows span machines and no single machine can hold the full input, a **Distributed Aggregator** uses the cluster as one execution unit.

In a distributed calculation, a **shuffle** brings rows with the same key to one place so they can produce a shared result. Figure 5-5 starts with several machines holding different keys; after exchange, one machine receives all rows for some keys and another receives the rest. Reading input from storage onto the compute machines can also cross the network; the shuffle is a separate exchange that reorganizes rows by key. Both have costs, but only the second is required by the grouping step itself.

A Distributed Aggregator has a shape similar to MapReduce: map turns input into key/value pairs, shuffle groups equal keys, and reduce combines each group. The book contrasts disk-oriented Hadoop MapReduce with Spark's memory-first approach. Engines differ, but the data still has to meet at the right place when a reduce operation needs every value for a key.

We do not always need to send each raw row through the shuffle. For a count, each machine can count locally and send only one count per key; the final stage adds those subtotals. This teaching example has 2,600 visits for `shop-7`; it illustrates exchanged data, not a benchmark:

| Machine | `shop-7` visits held locally | Sent after local count |
| --- | ---: | ---: |
| A | 1,200 | 1,200 |
| B | 900 | 900 |
| C | 500 | 500 |
| Final reduce | — | 2,600 |

This is **partial aggregation**: replace 2,600 events with three intermediate results. It is correct only when local state can be combined without changing meaning. Sums and counts can be added; an average needs both a sum and a count, so we cannot simply average local averages. A calculation without a suitable mergeable state may need to move more data.

Shuffle also exposes **data skew**. If `shop-7` has far more visits than other shops, its partition receives more data and takes longer to process; smaller tasks wait for it. One technique salts a hot key, creating `(shop-7, salt)` groups, aggregates each group, then removes the salt and aggregates by `shop-7` again. The numbers below illustrate the two-stage calculation:

| First-stage key | Local count | Final-stage key |
| --- | ---: | --- |
| (`shop-7`, 0) | 40 | `shop-7` |
| (`shop-7`, 1) | 35 | `shop-7` |
| (`shop-7`, 2) | 25 | `shop-7` |
| Final reduce | 100 | `shop-7` |

Salting adds another aggregation and is safe only when partial results can be combined; it distributes work but does not remove the data belonging to that key. The book mentions Spark Adaptive Query Execution (AQE) as one example of native skew handling. In Spark 4.3, AQE can adapt some shuffle partitions using runtime statistics and includes optimizations for eligible skewed joins/rebalance operations; it does not guarantee that every hot-key aggregation will be balanced automatically.

Shuffle also has a resource lifecycle. A node that creates map output commonly keeps shuffle files so reduce tasks can read them again after a retry. An executor that finished its own work may therefore remain unavailable for release while the job still needs those files. An external shuffle service separates storage and serving of shuffle files from the executor, allowing the scheduler to remove an executor while retaining output needed by other tasks. This is the option highlighted in the book; current Spark also documents shuffle tracking, decommission, and other reliable-storage mechanisms, so check the runtime instead of assuming an external service is always required.

We can inspect an execution plan instead of guessing from code. The book's example reads visits from JSON and device data from PostgreSQL over JDBC, then joins by device type and version. `DataFrame.explain()` prints logical and physical plans; an `Exchange hashpartitioning` node shows Spark redistributing data by a key at that point. In the sample plan, a filter runs before the Exchange, so only the filtered rows move forward. A node name helps us ask the right question; use actual metrics and partition sizes to decide whether it is a bottleneck. Reading from two physically separate stores is an example of a unified read path, explained further in [Batch, stream, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/).

A **Local Aggregator** is correct only when every record for one group is already in the same input partition before the consumer starts calculating. The producer must therefore route records by the grouping key, use a stable mapping, and keep the partition count fixed. Increasing or decreasing the count does not move old records into the new layout. One key may then be split across two locations; each task creates a subtotal without knowing it must be merged with the other, so the result may be incomplete or duplicated depending on the output contract.

Changing the layout requires reorganizing the data and recalculating where every record belongs. For a running stream, producers must not switch to the new layout until data remaining on old partitions has been processed. If old and new placement overlap without a clear boundary, records for one key can exist in two places at once. Local Aggregator trades some network exchange for stable placement and a potentially costly transition.

The consumer must group by the same key the producer used. In Kafka Streams 4.4, `groupByKey()` starts from the existing key and repartitions only if an earlier operation marked the stream for repartitioning; `groupBy()` always repartitions because it creates a new key. So `groupByKey()` does not by itself prove that the source topic placed records correctly: the producer and topic must share the same contract, and we must inspect the topology if an earlier operation changed the key.

In the book's Spark example, `sortWithinPartitions` sorts each partition by `visit_id` and then `event_time`; `foreachPartition` invokes a separate writer for each partition. The writer keeps the pages for one current visit and emits the aggregate when the next visit begins. This combines only records present in that partition: a local sort does not bring a visit from another partition over. All records for the same visit must already be colocated; partition-scoped APIs do not replace a shuffle that is required for correctness. See [Data layout and representation](/en/notes/messaging/data-partitioning-layout-and-representation/) for bucketing and layout.

The book also shows two warehouse layouts. Compatible buckets can help an engine preserve placement between writing and reading when the key, bucket count, and execution plan match. Redshift `DISTKEY` can place matching join values on the same node; `DISTSTYLE ALL` copies a reference table to every node, at the cost of more storage and write/update work. This is data prepared by the engine before a query, distinct from a stream producer keeping a fixed partition key. See [Data layout and representation](/en/notes/messaging/data-partitioning-layout-and-representation/).

A fixed layout usually serves one grouping key well. If one consumer groups by `user_id` and another by change type, one placement may not colocate records for both. We can maintain copies for both access patterns if the write and operational cost is acceptable; otherwise, the second consumer can use a Distributed Aggregator and pay for repartitioning. Conversely, when all input fits on one machine, it can be read onto that node and aggregated in memory without Local Aggregator's static-partition constraint.

## 9. State retains just enough history for the question

For an open tumbling window, the engine needs state per key-window to keep updating it. The number of states depends on the number of keys, live windows, aggregate size, and how long the system waits for late events. A short window does not guarantee small state if there are many keys or overlapping windows.

A sliding window may cause one event to update several windows. Session state depends on the number of open sessions and the gap. Retaining state longer increases the chance of revising a result, but also increases memory, storage, checkpoint, and recovery costs.

State may live in memory, a local disk store, or a durable store managed by the engine. Wherever it lives, we need to know how it is recovered after a crash and when old state can be removed.

## 10. A trigger decides when to calculate or emit output


A trigger is the condition that causes an engine to evaluate a window’s state and emit a result. An event-time trigger may wait for the watermark to pass the end. A processing-time trigger may emit after a wall-clock interval; a count-based or custom trigger may emit earlier.

Window assignment and triggers answer different questions. A trigger every 10 seconds does not split a large window into 10-second groups; it may emit the current value of the same window. Early triggers make dashboards fresher but turn output into several versions of the aggregate.

Consumers need to know whether a new result replaces or adds to the old result. The engine cannot infer how consumers read it.

Microbatching is one way to execute a stream in small batches; it is not a separate window type. In the book’s example, batches around one second reduce latency, while smaller batches add scheduling and coordination overhead. The batch size also creates a tumbling window based on **processing time**. A calculation that needs a longer window must carry state across microbatches. Keep “which events belong together?” separate from “how does the engine divide execution into batches?”.

## 11. A watermark lets the engine advance in event time

A watermark is a progress marker used to infer that older-timestamped events may have arrived according to the source strategy. When the watermark reaches a window’s end, an event-time trigger may emit its first result. The note on [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains why this is not proof that every source has sent all its history.

With multiple inputs, a slow input may hold back downstream progress. If watermarks also drive state cleanup, an idle partition, disconnected device, or wrong clock can affect publication time. We need to choose idle-input behavior and understand how the specific engine combines progress.

A watermark says how far the engine believes event time has advanced; it does not define output correction policy, replace retention, or prove business data is complete.

## 12. Allow late events for a bounded period

Suppose the window [10:00, 10:01) has emitted a result after the watermark passed 10:01. An event with timestamp 10:00:55 arrives later. If the engine still retains state and policy allows the late event, it may update the aggregate and trigger a late firing.

Chapter 6 distinguishes three ways to decide when to finalize. **Drop** events after the window closes: output stays stable and requires less state, but late data is excluded. **Wait** for a fixed period before emitting the first result: events that have already been created get more time to arrive, but everyone waits and state is retained longer. **Keep a grace period after the first emission**: emit when the window completes, retain its state, and emit an updated aggregate when a late event arrives; stop accepting events when grace expires. The third option produces an earlier first result than waiting, but consumers must understand that later emissions revise earlier ones. These are the book’s general business choices; an engine’s names and exact semantics may differ.

In Flink 2.3, allowedLateness retains state after the window end until the cleanup boundary calculated by the API from window.maxTimestamp and the lateness value. An event arriving while state remains may cause a late firing; after cleanup, it may be dropped or sent to a side output if configured. The default allowed lateness adds no wait. Behavior must be stated with the operator’s trigger and configuration, not generalized to every engine.

Lateness is a bounded budget for event-time delay, not a promise that every event in the interval will be processed. If input is blocked, a timestamp is wrong, or an event was never sent, a longer wait does not fix the cause.

## 13. Kafka Streams grace is not the same as every lateness setting

Kafka Streams 4.4 uses a grace period in windowed aggregations and joins to determine whether a late event can still be accepted for a window. After the end plus grace has passed according to the task’s stream time, a record that is too late is dropped under the relevant semantics. Kafka Streams time progression is not the same as Flink watermarks.

Kafka: The Definitive Guide, 2nd edition, describes Kafka Streams 2.8 APIs. Do not copy constructors or grace defaults from those examples into Kafka Streams 4.4. The 4.4 documentation changed the older default behavior and requires grace to be selected explicitly for relevant APIs. When upgrading, check the exact API and time boundaries instead of assuming the default is still one day.

Allowed lateness and grace play a related role in limiting late-event acceptance, but they are not the same API or necessarily coupled to state and triggers in the same way. Always state the engine, version, and unit.

In the book’s example, accepting events up to four hours late means an old result may still be recalculated within that period; a later event may be ignored. Four hours is not a default or general recommendation. It is a business decision about completeness versus state lifetime, correction cost, and when users need to see a result.

## 14. Follow one minute of revenue through its first firing and update

Consider the [10:00, 10:01) window for store shop-7. Use event time; net revenue starts at 0. The data below is illustrative.

| Event | Event time | Processing time | Change |
| --- | --- | --- | ---: |
| e-1 | 10:00:12 | 10:00:13 | +120 |
| e-2 | 10:00:37 | 10:00:38 | -30 |
| e-3 | 10:00:55 | 10:01:08 | +80 |

e-1 and e-2 arrive before the watermark passes 10:01, so state becomes 120 and then 90. When the watermark reaches 10:01, the event-time trigger emits 90.

e-3 belongs to the same window but arrives after the first firing. Suppose the current watermark is 10:01:08 and state remains inside a 20-second lateness period. The engine can update state to 170 and emit a late result. Event time determines the bucket; processing time explains why the record came after the first publication.

If another record arrives only after the watermark passed 10:01:20 and state was removed, it cannot update missing state. The system needs a side output, correction, backfill, or rejection under its contract.

## 15. Output may be a snapshot, update, or correction


| Output contract | What consumers see | Requirement |
| --- | --- | --- |
| Emit only a final result | One value after waiting long enough under policy | Consumers accept latency; sources have a suitable completion boundary |
| Emit several snapshots | 90 and later 170 for the same window | A record states that the new value replaces the old one |
| Upsert by key | Write the current total for the store and window start | Sink/consumer supports key-based replacement |
| Append corrections | Initial result, then an adjustment or replacement revision | Consumers understand supersession/revision and deduplicate application |

In Kafka Streams, an aggregation is commonly represented as a KTable that changes by key-window. Converting it to a stream can expose several updates; they are not automatically immutable final records. With Flink, the sink determines whether output is upserted, appended, retracted, or transactional. The engine cannot choose the downstream system’s contract.

These are also the two straggler responses described in the book: ignore the event while recording a metric and alerting when losses become significant; or publish a revised window value and retract the earlier result when the output contract requires it. No choice can simultaneously publish immediately, keep little state, and guarantee that every old event is included. State whether the first output is provisional or final.

In the Kafka Streams example in *Kafka: The Definitive Guide*, a late event that changes an aggregate writes a new value for the same window key; logically, it replaces the earlier snapshot. The book says result topics are often compacted to retain the latest value per key. Compaction is asynchronous log cleanup: it does not remove the old record immediately, and it does not mean consumers should add every update together. Consumers should apply the new record as an upsert for that window. Check the cleanup policy and decide separately whether audit revisions must be retained.
## 16. The output key must identify one result

A stable key may contain store_id, window_start, and other report dimensions. An update to the same result uses the same key so the sink can upsert a new value. If each firing creates a different key and consumers do not know how to group them, a report may add 90 and 170 to get 260.

With append-only output, represent a revision or correction explicitly: “new result for shop-7, minute 10:00, version 2 replaces version 1.” Consumers need to know which version is newer, whether event IDs are needed for deduplication, and what to do if revisions arrive out of order.

An immutable output history helps with auditing; an upsert table helps read the latest state. A system can publish an immutable correction log and materialize it into a current table. These are two representations with different contracts.

## 17. Retention determines when state is removed

**Retention** is how long an engine or state store keeps window data. It is related to late-event handling, but is not the same quantity.

Allowed lateness or grace sets a semantic limit: how late an event can be and still be considered. Retention sets a storage limit on how long state remains available to do that. If storage removes state earlier than the lateness policy allows, the correction promise cannot be fulfilled. Longer retention spends more resources, but does not mean every late event is accepted.

Check window size, the late-event limit, and the actual state-store lifecycle together. Some APIs require retention to cover the window plus grace; validation and units vary by version. Do not set a separate TTL without checking its relationship to timestamps and stream time.

## 18. A session may change boundaries and merge results

With a 20-minute gap, events for the same user at 10:00 and 10:35 form two sessions. An older event with timestamp 10:18 arrives while state for both remains. The new event may connect the two sessions.

The result then changes not only its total but also its window_start and window_end. A sink whose key contains window boundaries must know how to remove or replace old session results; otherwise consumers may retain both old sessions and the merged one.

Exact behavior depends on the engine and late-data policy. A batch sessionizer also needs state for open sessions, a finalization rule, and a way to rerun work when an old event changes a previously computed partition. Detailed sessionization and backfill implementation belongs in a specialist note in the curriculum.

## 19. State must survive failures and restarts

If the running total exists only in RAM, a process restart loses accumulated contributions. Stateful engines commonly combine local state with a changelog, checkpoint, or equivalent recovery mechanism. During recovery, they must restore input position and state through a consistent protocol so they do not lose events or add them again unexpectedly.

That does not by itself guarantee that the sink receives exactly one result. The guarantee depends on how input position, state transition, and output are committed and recovered together. Restoring a total without input progress can double-count; restoring offsets without state can lose results.

State stores, checkpoints, and recovery, as well as delivery correctness, are covered in later notes. Window retention does not replace persistence and recovery policy.

## 20. The number of keys and windows determines state cost


Estimating state requires more than looking at window duration. If each minute has a million keys and each aggregate keeps several dimensions, state can still be large. Long lateness keeps more old windows alive; a hot key can make its partition a bottleneck.

Track open window/state count, state bytes, checkpoint and restore time, traffic distribution by key, events dropped as too late, late firings/corrections, and delay from event time to output. Output records per second alone do not reveal accumulating state or dropped results.

Options include reducing key dimensions, aggregating earlier, splitting hot keys under control, or shortening lateness. Each has a consequence: fewer keys change report meaning; splitting keys needs a final merge; shorter lateness raises the chance of backfill.

A fixed window may need only one counter per key-window when the aggregate can be updated incrementally. A sliding join or stream–stream join, in contrast, may need to buffer individual events waiting for counterparts until the window expires; state grows with keys, rate, and retention time. Long windows or high throughput may require an on-disk state store instead of memory alone, so include state read/write cost when choosing a window.

## 21. Choose policy based on who needs the result and when

The business must decide how much late-data loss is acceptable before choosing a mechanism. For a monetary transaction or a critical system failure, an organization may require that an event not be discarded solely because it arrived behind current progress. For some sensor measurements, dropping a late value may be acceptable. Engineering can measure loss, retain state, wait, or emit corrections; it cannot decide which consequences the business should accept.

Choosing the latency target is also a business decision. Ask how often late events occur, how long to retain a window, what dropping an event would mean, how much additional waiting would help, and how much extra RAM or disk the retained state would use. Compare that cost with the value of the data before setting a limit; there is no duration that fits every business.

| Priority | Possible direction | Trade-off |
| --- | --- | --- |
| Fast dashboard response | Emit early and allow upserts/corrections | Consumers handle several versions |
| Easy-to-reconcile final report | Wait longer or use a source-completion signal | Higher latency; a watermark alone does not prove completeness |
| Preserve historical data | Keep a durable source and a backfill path | More storage, compute, and rebuild time |
| Append-only sink | Emit explicit revisions/corrections | Consumers apply them in order or select the newest version |
| Strict state bound | Limit lateness and retention | Events outside the limit are rejected, rerouted, or reconciled |

No policy both finalizes immediately and accepts infinitely late events with finite state. A sound design makes the trade-off an explicit contract instead of hiding it in a default.

## 22. “Final” has meaning only within a contract

After the watermark passes the end plus lateness or grace and state is removed, the engine may treat a window as closed under its policy. “Closed” does not prove that producers have no old data left; it says the engine passed the processing boundary chosen by the system.

If a source can report “all data for day D has been sent,” or a manifest confirms that a partition is complete, a completion signal can help reconciliation. Otherwise, a job may rebuild from a retained source log. Say whether consumers receive a provisional result, a “final under the 20-second bound” result, or one reconciled from the source.

A guarantee must state its scope: which key/window, which sources, which policy version, and how long after publication a correction may still appear.

## 23. Frameworks have their own terms and behavior

Tumbling, hopping, sliding, and session are useful families for comparison; an API can define them differently. Flink DataStream windows, the Kafka Streams DSL, and another engine may differ in timestamp extraction, watermark/stream-time progress, default triggers, late firing, state cleanup, output tables, and recovery.

Kafka: The Definitive Guide, 2nd edition, describes Kafka Streams 2.8. Its constructors, defaults, and behavior explain the model when the book was written; current runtime details here are checked against Kafka Streams 4.4. The Flink example is scoped to 2.3 documentation and does not claim every version has the same defaults.

For implementation, pin the version and check the actual API: how windows are assigned, when triggers fire, which clock grace/lateness uses, when state is removed, and how the sink receives updates.

## 24. Change one condition: the sink accepts append-only records

Keep the shop-7 example but assume the sink cannot upsert. The first firing appends 90; the late firing appends 170. If a consumer adds every record, it gets 260, which is wrong because 170 is the new total, not the increment.

One option is a delta correction of +80 with a revision ID so consumers apply it once. Another is a snapshot with sequence/revision, requiring consumers to keep the newest version. If the consumer contract cannot change, the pipeline must wait to publish one result or send late corrections to a separate reconciliation flow.

Window assignment did not change: the events still belong to [10:00, 10:01). Only the contract for representing the result changed.

## 25. Answer the transfer question

**Under which contract may a published result be revised?** Choose an upsert under a stable result key, or an appended correction/revision that consumers can apply and deduplicate. If consumers only understand immutable values, delay publication until the policy’s final boundary or provide a separate reconciliation flow.

Then verify that state remains available long enough, that a late event cannot unexpectedly change session boundaries, that recovery cannot duplicate output, and that consumers know how to handle revisions out of order. No output mode answers all these questions by itself.

## 26. Check your understanding

Window [10:00, 10:01) has emitted a total of 90. An event of +80 with event time 10:00:55 arrives while state remains; then an event of +20 with event time 10:00:58 arrives after state has been removed. The sink supports upserts by key.

**Suggested answer:** +80 may update the same key to 170 and replace 90. +20 cannot update removed state; it needs a side output, correction/backfill from retained source data, or rejection under policy. Upsert solves how to replace existing output; it does not restore removed state.

## 27. Word Count shows how a key becomes state

The Kafka Streams Word Count example starts with a topic of sentences. The topology lowercases the text, splits each line into words, makes each word the key, and filters out `the`. After the key changes, equal words must reach the same partition; grouping by key creates a repartition point when the topology needs a new distribution. Without that step, each task would count only the words it sees and could not produce a correct global count.

`count()` keeps an incrementing count for each word in a state store. The result is a table updated by key: whenever a word appears again, its current value increases. Converting the table to a stream and writing it to an output topic emits those updates. A consumer must therefore treat a new record as the replacement count for that word; adding every update would double-count. The book example converts the `Long` value to a string before writing, so both key and value need suitable SerDes at the Kafka boundary.

The example separates three steps that are easy to conflate: the key defines the unit of aggregation; repartitioning places events with the same key on one task; the state store retains the result across events. A framework can handle much of the plumbing, but it cannot choose the business key for us or remove the cost of shuffle and state. This is a Kafka Streams 2.8-era API example; use it to understand the dataflow, and check API names and runtime behavior against the version you run.

## 28. Stock statistics combine windows, keys, and aggregation

The next example consumes stock trades, where each trade has a ticker, an ask price, and an ask size. Ask price is what the seller requests; ask size is the number of shares the seller is willing to sell at that price. The book ignores bids for simplicity and assumes only ten tickers. It calculates three metrics per ticker: minimum ask, trade count, and average ask. Each metric uses a five-second window, but the result is updated every second. Because the advance interval is shorter than the window, the windows overlap: one trade can contribute to multiple time-bucket results rather than only one disjoint five-second group.

The example does not carry a timestamp inside the `Trade` object; it relies on event time populated by the producer on the Kafka record. This is a reminder that a time-based calculation is meaningful only if the input timestamp has the meaning the topology expects. The time a message is created or processed does not automatically replace the trade’s event time.

State is therefore identified by the ticker–window pair. The topology calls `groupByKey()` first to keep events for a ticker on the same lane; in this example the input topic already has the right key, so that step does not need another repartition. The topology then assigns events to windows, updates the aggregate in a store named `trade-aggregates`, converts the result to a stream, and writes it to the `stockstats-output` topic. A windowed key must preserve both the business key and the window information so different time intervals do not overwrite one another; a consumer that needs the latest value for a window must use that key correctly. Five seconds, one second, and ten tickers are teaching assumptions in the book, not general recommendations.

When a new trade changes the aggregate for an open ticker-window, the topology may emit the current value again under the same windowed key. A later record updates that aggregate; it is not automatically a delta to add. An append-only consumer must keep a revision or replace the old value. Adding every snapshot would count the result more than once.

Unlike Word Count’s strings, a trade is an object, so the example uses a custom SerDe (the book illustrates it with Gson) to read and write that type. A windowed output key also needs a suitable SerDe. In a real design, check schema evolution, invalid data, and compatibility between producers and consumers; successful serialization with today’s code does not guarantee old records will remain readable after a deployment.

The continuation makes the `TradeStats` structure explicit: each trade updates the minimum ask, the sum of ask prices, and the number of trades in the window. Average ask is calculated as the price sum divided by the trade count. This is an average across trades in the example, not an `askSize`-weighted average. The state store retains these compact statistics instead of every trade; the output stream computes the average when it emits a result. The windowed SerDe stores the ticker key and window start time; the window size is still needed when reading the record to identify the full interval.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 6, “Deterministic Stream Processing,” PDF pp.121–124: time-sensitive business logic, tumbling/sliding/session windows, Figures 6-10–6-12, and the choices to drop events, wait before the first emission, or retain a grace period for updates. Pages 123–124 were checked in block R0123.


- *Data Engineering Design Patterns*, Chapter 5, “Data Value Design Patterns,” PDF pp. 297–306, 307–338: distributed/local aggregation, incremental/stateful sessionizers, state stores, session gaps, watermarks, and state expiry. Enrichment, decoration, and ordering are routed to specialist notes in the curriculum.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, “Stream Processing,” PDF pp.596–657: stream/table, time and state, time windows, local aggregation, repartitioning, late/out-of-sequence events, topology, and join patterns. Blocks R0596–R0644 have now been audited through p.651: R0596 opens stream processing; R0604/R0612 explain windows and partitioned state; R0620 adds late correction; R0628 adds Word Count/stock aggregation; R0636 completes TradeStats; R0644 notes state restoration from changelogs, while recovery horizon remains distinct from window retention. Page 652 is the boundary and is not credited. Joins, recovery, processing guarantees, and topology are routed to specialist notes.
- Apache Flink 2.3, [Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): window assignment, triggers, allowed lateness, late firing, and watermark-based state cleanup.
- Apache Spark 4.3.0, [`DataFrame.explain`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.explain.html), [SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html), and [configuration](https://spark.apache.org/docs/4.3.0/configuration.html): physical-plan inspection, AQE, skew, and shuffle-output retention options for dynamic allocation.
- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [DSL API](https://kafka.apache.org/44/streams/developer-guide/dsl-api/), [SlidingWindows API](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/kstream/SlidingWindows.html), and [Upgrade Guide](https://kafka.apache.org/44/streams/upgrade-guide/): hopping/sliding distinctions, grace periods, and changes to default grace.
- Apache Kafka Streams 4.4, [DSL API](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): repartition behavior of `groupByKey()` and `groupBy()`. Apache Spark 4.3.0, [`foreachPartition`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.foreachPartition.html), [`sortWithinPartitions`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.sortWithinPartitions.html), and [SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html): partition-scoped operations, bucket/layout use and optimizer conditions for removing exchanges.
- Times, revenue, session gaps, and lateness limits in the examples are teaching assumptions, not benchmarks or guarantees shared by every engine.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.612–613: size, advance interval, grace, session gap, alignment, and Figure 14-2. The four-hour example is illustrative. Kafka Streams 4.4 DSL confirms epoch-aligned tumbling TimeWindows; later blocks have been audited separately through p.635, with p.636 as the next boundary.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.626–627: a late event replaces the earlier aggregate value under the same window key; compacted result topics retain latest values after asynchronous cleanup. Kafka 4.4 Topic Configs was checked for compaction scope.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.630–635: Word Count maps words to keys and maintains a running count; the stock example computes minimum ask, trade count, and average ask in five-second windows advanced every second, using custom trade serialization and windowed output keys. These are Kafka Streams 2.8-era teaching examples, not recommended defaults.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.636–637: `TradeStats` retains minimum, ask-price sum, and trade count to calculate the average; state is materialized under a store name, output uses a windowed SerDe, and the final value is computed when emitting the stream. The example does not weight the average by ask size.
