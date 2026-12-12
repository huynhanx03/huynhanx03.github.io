---
title: "Event Time, Processing Time, and Watermarks"
category: "Messaging"
tags: ["messaging", "event-time", "stream-processing", "watermarks", "late-data"]
description: "Distinguish when an event happened from when a system processes it, then use watermarks to manage progress, late data, and window results."
updated: 2026-11-15
translationKey: "messaging/event-time-processing-time-and-watermarks"
draft: false
---

A device loses its connection at 9 a.m., keeps recording transactions locally, and uploads them to a server at 11. If we group transactions by the time the server receives them, they belong to 11 a.m. But if the question is “what happened between 9 and 10?”, we need the time each transaction actually occurred. Those two clocks answer different questions.

This note develops a way to reason about **event time**, **processing time**, out-of-order records, and **watermarks**. We will follow transactions from the disconnected device, see why a watermark helps a system decide when to emit a result, and understand the limits of that decision. A watermark is an estimate of progress under a processing system's contract; it is not proof that every older event has arrived.

For partition ordering, see [event ordering, partition keys, and concurrency](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/). Retry and failed records are covered in [retries, poison messages, and dead-letter flows](/en/notes/messaging/retries-poison-messages-and-dead-letter-flows/); historical reprocessing is covered in [replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 1. Start with a phone that lost its connection

A ticketing app records three events on a phone while its network is unavailable:

| ID | Device time | Meaning | Server receive time |
| --- | --- | --- | --- |
| e-41 | 09:12 | Ticket A sold: +100 | 11:03 |
| e-42 | 09:27 | Ticket B sold: +80 | 11:03 |
| e-43 | 09:18 | Ticket refunded: -40 | 11:04 |

By receive time, e-43 appears after e-42. By the timestamps recorded on the device, the order is e-41, e-43, e-42. Revenue for the 9–10 interval is `100 - 40 + 80 = 140`; this sum happens to be order-independent, but a calculation of “ticket state after each operation” may not be.

Before choosing an algorithm, state which timestamp answers the business question, which clock produced it, and whether a source can send old data again.

## 2. Three moments often called “time”

An event record often has both an **offset** and a **timestamp**, but they answer different questions. The offset tells a consumer where it has read within one partition; the timestamp expresses when the event is believed to have happened. Offsets from different partitions cannot be compared to establish time order.

| Timestamp | Who assigns it, and what does it describe? |
| --- | --- |
| **Event time** | The producer assigns the local time at which the event occurred. |
| **Broker ingestion time** | The broker assigns a time when it receives the record. Depending on configuration, the broker timestamp can preserve event time or use broker arrival time; the book says preserving event time is more common. If producer event time is unreliable and cannot be fixed, broker arrival time can be a substitute. |
| **Consumer ingestion time** | When the consumer ingests the record. The consumer may use the timestamp carried in the broker record or the current wall clock. |
| **Processing time** | The wall-clock time when the consumer actually processes the event. |

These are often grouped into three semantics: **event time**, **ingestion time**, and **processing time**. But ingestion has at least two useful boundaries: when the broker receives a record and when a consumer reads it. For example, an event may occur at 9:12, reach the broker at 9:13, be read by a consumer at 11:03 after a backlog, and be processed at 11:05. Collapsing these into one “time” hides the difference between business time and pipeline delay.

A framework needs a timestamp before it can choose processing order. A timestamp extractor may read the key, value, or metadata; once the event-time timestamp is assigned to a record, the framework uses it for the rest of processing. State which time is extracted and what it means in the schema and consumer contract.

Kafka Streams makes this step explicit through `TimestampExtractor`. The default extractor reads the timestamp already attached to a record; it cannot tell whether that timestamp represents business time. The topic-level `message.timestamp.type` and broker-level `log.message.timestamp.type` settings choose `CreateTime` (the default, when the producer created the record) or `LogAppendTime` (when the broker appended it to the log). If event time matters, inspect the effective configuration and the source clock. A custom extractor can read a timestamp from the payload, but the schema must define its unit and how missing or invalid values are handled.

The extracted timestamp also travels with records through a topology. In Kafka Streams 4.4, stateless operations keep the input timestamp; an aggregate uses the greatest timestamp among records contributing to that update; a stream–stream join uses the later timestamp of its two matching records; and a stream–table join keeps the stream record’s timestamp. Output created periodically through the Processor API uses the task’s current internal time unless the application assigns another timestamp.

| Operation in Kafka Streams 4.4 | Output timestamp |
| --- | --- |
| Per-record stateless transformation | Input timestamp |
| Aggregation | Greatest timestamp among records contributing to the update |
| Stream–stream join | Later timestamp of the matching records |
| Stream–table join | Timestamp from the stream record |
| Punctuator output | Task’s current internal time; the Processor API can assign another value |

Suppose an aggregate receives events timestamped 09:12 and 09:18, but a backlog means it processes them at 11:03. The aggregate update keeps the timestamp of the latest event that contributed to it; it does not automatically become 11:03. A downstream window may therefore place the output in an earlier time range. These are Kafka Streams 4.4 rules; another framework may propagate timestamps differently.

## 3. Choose a clock for the question


If a dashboard asks “how many records did the server process in the last minute?”, processing time may be appropriate. If a report asks “how many people passed through the gate in each minute?”, event time is usually closer to the intended meaning, even when a device uploads data late.

An event-time report may change after its first display: a newly arrived old event can update an earlier bucket. A processing-time chart reflects when the system observed the data, so it helps with operations but may place a business event at the wrong time.

For a batch, timestamps stored in events let us process records according to when the event happened; rerunning the same calculation on the same input can reproduce the result. Processing time instead depends on when the job runs. For example, a backlog may be processed in a burst after a service restarts: a processing-time chart can look like a sudden request spike even though the actual event-time rate stayed steady. It is like watching *Star Wars* in release order versus story order: “processing time” and “when the event happened” are two different timelines.

Do not choose a timestamp merely because it is available. State its meaning in the schema and consumer contract.

Figure 12-8 in *Designing Data-Intensive Applications* shows a concrete consequence: when a processor recovers and drains a backlog, events per second measured in **processing time** can spike even though the **event-time** arrival rate stays flat. If the question is “how many requests did users send per second?”, group by when requests happened; a processing-time window measures pipeline throughput, not the outside event rate.

## 4. A timestamp has a source and uncertainty


A device timestamp can be wrong because its clock runs fast or slow, its battery died, its time-zone configuration is incorrect, or a user changed the clock. Keep enough information to interpret it: a normalized time, a time zone or offset when needed, the timestamp source, and sometimes receive time for comparison.

For example, two devices record the same event but one clock is four minutes fast. Sorting by absolute timestamps can reverse their order. Converting to UTC removes differences in time-zone representation, but it cannot fix an inaccurate clock. NTP synchronization also estimates clock offset and uncertainty; it does not turn distributed wall clocks into a perfect causal order.

If a business decision requires exact causal order, use ordering information supplied by a protocol or source, such as a sequence number within a device. A wall-clock timestamp alone does not prove that event A happened before event B.

One response to an untrusted device clock is to record three times: when the event occurred according to the device clock, when the device sent it according to that same clock, and when the server received it according to the server clock. The difference between “server received” and “device sent” can estimate clock offset if network delay is small relative to the required accuracy; that estimate can then adjust the event time, assuming the offset did not change much between occurrence and send. This is a conditional estimate, not exact synchronization.

*Building Event-Driven Microservices* also gives figures to illustrate synchronization limits: it cites a few milliseconds of drift after 15 minutes on a local network, 1 ms or less in a favorable case with frequent synchronization, and roughly ±100 ms across the public Internet. These are estimates cited by the book, not guarantees for a current system. NTP synchronization can fail because of outages, misconfiguration, transient problems, an unresponsive time server, or multitenancy effects on a VM. Frequent synchronization may be adequate for many business cases, but small skews and out-of-order events can still occur.

In this section, the book mentions regional atomic and satellite clock sources from cloud providers as redundant references, and notes NTP/GPS improvements aiming for submillisecond error. This is context from the book’s publication period; measure actual clock uncertainty in a deployment instead of treating a provider name or book-era figure as a guarantee.

## 5. Out of order does not mean late

**Out of order** describes observed arrival order: a record with an earlier event timestamp appears after a record already seen. It may arrive only milliseconds later because partitions run in parallel.

**Late** describes a record that appears after a threshold an operator uses to decide that results have progressed far enough. An out-of-order record may still fall within the accepted delay and not be considered late. Conversely, a record arriving minutes later may still be accepted if its window remains open or the system allows corrections.

So “late” depends on policy and processing state, not only on the distance between event time and processing time.

*Building Event-Driven Microservices* defines an event as out of order when its timestamp is earlier than the timestamps of events ahead of it in the stream. Figure 6-7 shows that a partition can present times 35 then 30, or 50 then 40, while the consumer still processes that partition by offset order. The log has not violated its ordering rule; the timestamp values simply do not increase with each record.

A bounded batch has an endpoint. If the job waits until the input is available, it can reason over the complete set and produce a more deterministic result, at the cost of waiting—traditional nightly jobs may not finish until the next day. An unbounded stream has no such endpoint. The business must decide how much latency to accept in exchange for handling late and out-of-order data. The book’s one-hour grace period for a bank account is an example of a business choice, not a default for all streams.

## 6. Why a stream needs an estimate of progress

A batch knows that its input has an endpoint: after reading the whole file, it has reached the end of that file. A stream has no universal signal saying “this is the final event from every source.” If an operator waits for absolute certainty, it may wait forever.

The system therefore needs a rule for estimating how far it has progressed in event time. That rule helps decide when to emit a window result, how long to retain state, or when to route a record to a late-data path. A watermark is one way to represent such a progress boundary.

## 7. What a watermark says

*Building Event-Driven Microservices* introduces a watermark as a declaration to downstream nodes that all events at event time `t` or earlier have been processed. In an actual engine, a watermark is commonly used as a progress boundary based on observed data and configuration: the operator expects that it will not receive older records. It is not a closing signal signed by every producer, and it does not prove that the source emitted every event.

If a source violates the assumption and sends an event older than the watermark, that event may still arrive. Depending on the API and configuration, the engine may process it immediately, mark it late, update a window if corrections remain enabled, route it to a side output, or drop it.

A watermark lets the system move forward without waiting for absolute certainty. The tradeoff is that earlier results may need correction or may exclude data that arrives too late.

## 8. Derive a progress boundary from observations

A simple strategy tracks the largest timestamp seen, `maxSeen`. It creates a candidate boundary with:

```text
candidate = maxSeen - allowedLateness
```

`allowedLateness` is the amount of delay the system is willing to wait for under its policy. If it has seen an event at 10:20 and allows five minutes of lateness, the candidate boundary is 10:15. An event at 10:17 may still arrive without falling behind that candidate.

For a partitioned source, calculate `maxSeen` separately for each partition: the greatest timestamp observed is that partition's progress marker. Do not use the smallest timestamp in one partition as progress; a newly arriving old event could keep pulling the marker back into the past. These are two different aggregation levels: `MAX` records progress inside each partition, while `MIN` or `MAX` may be chosen when combining partitions at the whole-job level.

This formula is one common strategy, not the only definition of a watermark. It assumes that delays rarely exceed five minutes. If a device is offline for two hours, `maxSeen` from other sources cannot prove that the device has finished sending old data.

## 9. Progress boundaries usually move in one direction

If a watermark has been announced at 10:15 and then moves back to 10:10, downstream operators would need to reopen areas they may have closed or emitted. Many engines therefore keep watermarks monotonic.

That makes every decision based on the boundary meaningful: as it advances, the system may emit results or discard state that it will not automatically restore. Old records can still appear afterward, but their treatment follows a late-data policy instead of requiring the whole pipeline to run backward in time.

A clear way to write the aggregation step is:

```text
candidateWatermark = maxSeenForPartition - allowedLateness
outputWatermark = max(inputWatermark, candidateWatermark)
```

For example, with `allowedLateness = 30 minutes`, a partition that has just seen an event at 10:06 has a candidate of 09:36. When the next data advances the greatest timestamp to 10:07, the candidate becomes 09:37; if the prior input watermark was 09:36, the new output watermark is `max(09:36, 09:37) = 09:37`. A 09:20 row is already behind the old boundary and is treated as late in the book's example table. The `max` rule keeps output from moving backward, even when a new candidate falls below an already-emitted boundary.

Why preserve this rule? If a watermark reaches 10:30, a job may emit results and delete old state. If recomputing progress from the inputs with `MIN` then moves the candidate back to 09:00, the job would have to reopen an area it treated as complete. That is the “close, then reopen” loop described in the book. Distinguish the **candidate watermark computed from inputs** from the **output watermark already emitted**: an operator commonly keeps its output watermark monotonic by refusing to move it below the previous value. If MIN is repeatedly pulled into the past, the candidate may fail to advance; old state then cannot be cleaned up and keeps growing. The non-decreasing rule applies to an emitted boundary; the exact guarantee depends on the engine.

## 10. Multiple partitions make progress harder


Suppose an operator joins data from three partitions. One has seen events through 10:30, the second through 10:27, and the third only through 10:04. If each partition reports progress independently, a safe boundary for the join is often held back by the slowest active input: `min(10:30, 10:27, 10:04) = 10:04`.

Taking the minimum preserves a chance to receive old data from every active input, but a slow input can hold state and delay results for the whole operator. Taking the maximum progresses faster but may close a time range before a slow input sends corresponding data. Each engine defines its combined boundary and guarantees; do not infer one formula for every product.

Do not confuse this choice with the calculation in the previous section. First, each partition reports progress using the `MAX(event time observed)` within that partition. Then, when combining multiple partitions or sources, a job may use `MIN` to wait for the slowest input or `MAX` to follow the fastest one. With several sources, the strategy can differ at each level: for example, take `MAX` across the partitions of one source and then `MIN` across sources. Figure 3-4 in the book illustrates this two-level combination; the faster choice reduces waiting but may lose the chance to join data from a slow source.

MAX across multiple sources can move too aggressively when skew is large. The book considers five sources: four encounter network problems and deliver their data 40 minutes later than the remaining source. The healthy source moves the watermark ahead; when records from the four slow sources arrive, they may already be behind the boundary and get dropped. No aggregation rule resolves every skew pattern. Monitor late-event volume and keep a way to reintegrate data when a source falls far behind; the [error records and late-data note](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) explains that repair path.

A source can emit a watermark/control marker meaning “from now on, no event will have a timestamp earlier than t.” With several producers, the consumer must track a separate boundary for each producer; adding or removing producers makes combining the boundaries harder. A marker from one producer does not prove that the others have passed the same point.

Figure 6-4 in *Building Event-Driven Microservices*, continued on p.115, shows why a multi-input operator tracks each branch. Two consumer instances read separate partitions, while `groupByKey` shuffles same-key events to the corresponding aggregate. A source function emits a watermark for the partition it has read; a downstream node updates its event time and emits the next watermark. A node with multiple inputs keeps its event time at the minimum of the input times it tracks. When the watermark from `groupByKey-1` advances from 13 to 15, both aggregate nodes in the example advance their event time from 13 to 15 as well.

A watermark does not select the next record for the scheduler. It only tells a node to treat an event with an earlier timestamp as late. In the book’s example, the `groupByKey + aggregate` shuffle uses communication inside the processing cluster; those records are not emitted back through the broker as messages. The book uses Spark, Flink, and Beam as examples of frameworks that need cluster resources and task coordination; actual deployment depends on the framework and version.

## 11. Idle inputs and watermark alignment

An input may temporarily have no records because it is exhausted, disconnected, or quiet. If the engine still considers it active but it reports no new progress, a minimum boundary can remain stuck. Some systems let an input be marked idle after a period of inactivity; the remaining inputs can then advance progress.

Marking an input idle is a tradeoff. If it was merely slow and later resumes with old events, those records may arrive behind the new watermark and become late. The system chose progress over waiting forever.

Watermark alignment addresses a different problem: if one input runs far ahead, it can force an operator to buffer a large amount of data while waiting for a slower input. Some engines can slow the faster source to keep input progress closer together. This reduces buffer pressure but increases latency and applies only to supported connectors, sources, and configurations.

## 12. Clock skew, offline devices, and backlog cause different delays


An event can be delayed because a device lost connectivity, a producer retried, a broker accumulated a backlog, a consumer lacked capacity, a partition was unevenly loaded, or the source clock was wrong. These causes do not have the same fix.

Increasing `allowedLateness` can absorb some ordinary variation, but it retains state longer and delays final results. It does not fix a systematically wrong clock. If source timestamps are consistently 30 minutes ahead, a watermark strategy based on observed data may mistake every new event for old data.

Measure receive delay and timestamp skew separately to distinguish a slow pipeline from an untrustworthy timestamp.

When a phone is offline, its event timestamp is close to the business occurrence time but may be inaccurate; the server receive time is more trustworthy for when data entered the system but does not say exactly when the user interacted. Keeping occurrence, send, and receive times helps distinguish clock skew from an event buffered in transit. Batch processing has the same timestamp problem; streaming merely makes delay and out-of-order arrival easier to observe.

Chapter 6 names several concrete sources of reordering: source data that is already out of timestamp order, multiple producers writing to multiple partitions, and repartitioning a stream. In the user-ID example, two instances have independent stream times; even a small lead can make an event at time 90 or 95 arrive after a larger timestamp in the output. Uneven partition sizes, unequal processing rates, and backlogs worsen the effect. A single-threaded producer normally preserves the order of its own output unless its input is already out of order. After stream time has advanced past a larger timestamp, many events reordered behind it may be considered late; the impact still depends on the operator’s policy.

## 13. A watermark does not prove completeness

A watermark at `10:15` does not prove that every event before 10:15 existed and was processed. It only says that, under the current strategy, an operator can advance to that boundary. A producer that has not sent data, a long-offline device, or a truncated log may mean that an old event never appears.

This is the boundary between **processing progress** and **business completeness**. To know that a financial day is complete, we need an additional source contract, completion marker, reconciliation, or close-of-business procedure. A watermark alone cannot replace those mechanisms.

## 14. Windows use a boundary to decide when to emit

Suppose we calculate transaction totals for the 9:00–10:00 window. An event-time strategy may wait until the watermark passes 10:00 and then emit the result. An event at 09:59 arriving before the boundary can still contribute to the total.

The exact edge depends on the window definition: a common model is `[09:00, 10:00)`, which includes 09:00 but excludes exactly 10:00. Also distinguish the window's end time from the time the system emits its result: a watermark may make output appear after the window ends.

Table 3-2 uses 10-minute windows and a watermark that allows one hour of lateness. The following steps show why data may remain in state for a while before it is emitted:

| Newly received event time | Watermark after this step | Windows still buffered | Windows just emitted |
| --- | --- | --- | --- |
| 03:15 | 02:15 | 03:10–03:20 | — |
| 03:00 | 02:15 | 03:00–03:10, 03:10–03:20 | — |
| 01:50 | 02:15 | Unchanged; the event is too late | — |
| 03:11 | 02:15 | 03:00–03:10, 03:10–03:20 | — |
| 04:31 | 03:31 | 04:30–04:40 | 03:00–03:10, 03:10–03:20 |

When event 04:31 advances the watermark to 03:31, the two windows around 03:00 become ready to emit. The book’s note simplifies the boundary for readability; Spark may round a watermark to a window end. In a real query, output timing also depends on the output mode and window semantics.

`withWatermark` does not mean “everything behind the boundary is definitely dropped.” Spark 4.3.0 guarantees that data within the configured delay threshold will not be dropped by the watermark; data later than the threshold may or may not be processed. For window aggregations, Append mode waits to write a finalized window, while Update mode can write changes while the state is still retained. Table 3-2 is therefore a trace for the book’s configuration; a real query’s behavior also depends on its delay threshold, output mode, and sink.

## 15. Events arriving after the boundary need an explicit policy


When the 09:18 event arrives after a 10:00 watermark, the system may:

- drop it to keep already-emitted output stable;
- correct the old result if state and the sink contract allow updates;
- route it to a side output for reconciliation or separate handling;
- keep the window open for an additional lateness interval before finalizing;
- request a backfill if the impact warrants it.

None is free. Finalizing early reduces latency but may omit data or require corrections; waiting longer retains more state and delays final results. If the sink only supports appends, a “correction” may need to be a new adjustment record rather than an overwrite.

Distinguish **detecting late data** from **retaining late data**. An engine may know that an event is behind the watermark and drop it without providing a place to recover it. In this book section, Spark is described as detecting and ignoring late events, while Flink is described as more flexible for capture; that reflects the APIs at the time of writing, not a permanent claim about every version. With Flink 2.3's DataStream window API, allowed lateness can permit late firings during the configured interval, after which state is cleaned up; events later than that can be sent to a side output. Make the route explicit: drop with metrics, update results, capture to a side output for reconciliation, or backfill.

The book's Flink example separates classification into several steps: a timestamp assigner extracts event time; a `ProcessFunction` reads the current watermark from the timer service; records already behind the boundary are marked late and sent to a `side output`, while the others go through the main output. The two branches can connect to separate sinks. The decision can be pictured as:

```text
watermark = ctx.timerService().currentWatermark()
if watermark > event.eventTime:
    emit(lateSideOutput, markLate(event))
else:
    emit(mainOutput, event)
```

This is pseudocode for the classification branch, not a complete program. The next example's `WatermarkStrategy.forBoundedOutOfOrderness(5 seconds)` creates watermarks under an assumption that disorder is bounded by five seconds; it is **not** the duration for which a window retains state after its first firing. Keep this `ProcessFunction` pattern distinct from a window's `allowedLateness`: the window configuration retains state for late firings until its cleanup boundary, while a side output collects records that the window no longer accepts. In both cases, durable storage, safe retries, and backfills remain separate pipeline responsibilities.

For a straggler that appears after a window has been published, there are two basic choices. Ignore it, count dropped events, and alert when the rate crosses a threshold; or recalculate the value, publish a correction, and retract the earlier result if needed. The second choice requires enough state to revise the result and a sink/consumer that understands the new output as a replacement or correction. Waiting for a period of silence makes the decision practical, but cannot prove an old event will never arrive.

## 16. Lateness limits and state retention are related decisions

A system may accept late events for a period after the window ends, then discard state. That period determines how long results can be corrected and how much memory is required. Many keys, high volume, or long lateness can make state grow substantially.

After state is removed, an old event may no longer have enough context to update the right bucket. The system may then need an adjustment output, historical data for a rebuild, or a policy that drops the event. State retention must be designed together with recovery; it should not be chosen only by a RAM limit.

The example that starts on book page 133 uses a watermark as a condition for a stateful job to stop accumulating state. This directly connects event-time progress to state lifetime: if the marker stops advancing, state may keep growing; if it advances too early, a late event may lose its chance to correct output. Read the following implementation section before inferring the job's detailed mechanics.

## 17. Static backfill: look back by a fixed amount

After capturing a late event, a pipeline still has to reread historical data to correct the affected partition. A **static lookback** does this with a fixed interval on every run. If a job runs for day D and its lookback is L days, it processes the current partition and the event-time partitions inside the fixed interval before D. The next run shifts that interval with the schedule; it does not expand merely because a very old event has arrived.

The book's example uses a daily job. A pipeline that processes only the current day's partition ignores late data even when the record is still inside the system's 15-day integration allowance. With a 14-day lookback for the 2024-12-31 run, the job rereads partitions from 2024-12-17 through 2024-12-30, as well as the current partition. A record for 2024-12-15 falls outside the interval and is ignored. The two numbers in this example do not mean that a 14-day lookback is always equivalent to a 15-day lateness policy: calculate the first and last partitions that the actual query reads.

A lookback bounds the history that is recomputed; it does not prove that data within that range is complete. If the source can still send older events, a wider intentional backfill or reconciliation against a durable source may be needed. Conversely, an unnecessarily wide interval rereads many partitions on every run, even when they have not changed.

Partitioning by processing time can simplify an upstream flow, but it does not make late data disappear. The book gives an example in which the 09:00 processing-time partition contains 80% of events with 09:00 event time, 10% with 08:00 event time, and 10% with 07:00 event time. A downstream consumer that partitions by event time receives the 07:00 and 08:00 data late. The problem has moved to that consumer. When business time matters, preserve event time and a consistent correction contract across stages instead of using processing-time partitions to hide lateness.

A static lookback fits when lateness has a clear operational bound, historical data remains queryable, and the cost of rereading a fixed interval is acceptable. Define its duration, time boundary, output replacement or merge behavior, and what happens to records beyond the limit. The [late-data and backfill note](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) explains where to place integration in the pipeline and how to plan reruns.

## 18. Dynamic backfill: track integrated progress

A fixed lookback rereads the same range on every run, even when no old partition has changed. Dynamic backfill replaces “how far back should we go?” with “which partitions changed since their last successful processing?” This helps when lateness has no fixed bound, but it requires per-partition progress state.

A minimal state table can keep the most recent successful processing time and the most recent time data in each partition was updated:

| Partition | Last processed | Last update | Backfill? |
| --- | --- | --- | --- |
| 2024-12-17 | 2024-12-17 10:20 | 2024-12-17 03:00 | No |
| 2024-12-18 | 2024-12-18 09:55 | 2024-12-20 10:12 | Yes |

A common selection condition is `last_update_time > last_processed_time`. In this example, data in the December 18 partition changed after its 09:55 processing time, so that partition is a candidate; the December 17 partition has no later update. This compares two markers for the same partition, not event time with the job's execution time.

The “last update” marker must come from a trustworthy storage signal or be recorded by the pipeline. It says that storage observed a change; it does not say when the event happened. If storage exposes only coarse metadata, check whether it reflects deletes, overwrites, and writes through every ingestion path. Without time-based partitions or another meaningful time concept to compare, this pattern has no sound boundary for identifying late data.

After selecting changed partitions, the workflow recomputes their output and advances `last_processed_time` only after that output is successfully written. A query that finds partitions creates a work list; it does not claim exclusive ownership. Two concurrent runs can see the same row and backfill it twice. Coordination must therefore cover claiming/leases, output writes, and state updates; output should also tolerate retries. Stateful pipelines may need to recompute later partitions when an older event changes the state they depend on.

Dynamic backfill makes the repair set explicit and avoids scanning an empty lookback window, but it does not remove recomputation cost, synchronization needs, or historical data limits. The [late-record and backfill note](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) gives more detail on pipeline placement, progress tables, partition metadata, and generating backfill tasks.

A dirty-partition list identifies **candidates**; concurrent executions can still see the same candidate. The pipeline must claim work before creating tasks, advance the processed marker only after output succeeds, and then release the partition so a later update can be detected. When a stream carries state across partitions, correcting one old partition may require replaying the suffix: the book's example rebuilds from `2024-09-21` through the last successful run on `2024-10-20`. The [late-record and backfill note](/en/notes/messaging/data-errors-duplicates-late-records-and-filtering/) explains claim flags, task-level `depends_on_past`, Delta versions, and operational limits in more detail.
## 19. Each engine has its own progress model

In Flink, a watermark is an event-time signal that lets an operator reason about progress; inputs report watermarks independently, and a multi-input operator combines them according to the engine’s semantics. A watermark reports a processing boundary; it does not select the next record for the scheduler. As described earlier, an event whose timestamp is behind that boundary may be treated as late.

*Building Event-Driven Microservices* describes Kafka Streams’ **stream time** as a separate model. A consumer receives records from its assigned partitions, buffers them, and chooses the next record with its scheduler. Stream time is the greatest timestamp among events already processed; it advances only when an event with a greater timestamp passes through the topology and never decreases. Figure 6-5 starts at stream time 20: the consumer selects the next buffered event at time 30, processes it, and advances stream time to 30. A later event whose timestamp is behind current progress may be considered late by an operator; each operator owns its handling policy.

In the model described by the book, one event passes through the topology before the consumer starts the next. A repartition splits the topology into subtopologies; each processes events depth first and maintains its own stream time. Independent subtopologies can run in parallel, while events inside one subtopology are not processed concurrently in the described model. This is Kafka Streams semantics, not a general rule for every stream-processing engine.

Kafka Streams repartitions by writing events to an internal event stream through the broker and reading them again with the new partitioning. It serves a shuffle role similar to communication inside a processing cluster, but uses the broker rather than a separate compute cluster. Figure 6-6 places keys A/B in partition P1 and X/Z in P0; repartitioning preserves each event’s timestamp. Replacing it with the current wall-clock time would destroy the original temporal information. The book also notes that Samza has a standalone mode using watermarks instead of stream time.

In Flink 2.3 DataStream windows, allowedLateness defaults to 0; a larger value may permit late firings before state cleanup, while a side output can retain records arriving beyond the limit. These are DataStream window semantics and should not be generalized to every Flink API.

Spark Structured Streaming 4.3.0 also defines a policy for multiple input watermarks: by default, the query-wide watermark follows the slowest input (min); spark.sql.streaming.multipleWatermarkPolicy=max follows the fastest input but may drop more data from slow inputs. This is a choice for combining input progress, distinct from the MAX event timestamp observed within each partition.

The book names Spark, Flink, Samza, and Beam as systems that use watermarks and recommends Chapters 2–3 of *Streaming Systems* for deeper reading. These systems do not generate watermarks or coordinate progress in the same way. Check the documentation for the relevant version for timestamp extraction, progress combination, idle inputs, late events, recovery, and sink behavior.

## 20. Trace the transactions from the offline device

Suppose the window is `[09:00, 10:00)`, the initial watermark is 09:00, and policy allows ten minutes of lateness. When data arrives at 11:03, the system sees events at 09:12 and 09:27; the 09:18 event arrives at 11:04. Because the boundary has passed 10:00, all three may be classified as late under the current state, even though they were created inside the window.

If the contract allows corrections or side output, the calculation can still update the bucket to `100 - 40 + 80 = 140`. If the system finalized output and dropped late events, the bucket may be incomplete. If the device stays offline longer than the historical retention bound, a backfill or reconciliation from a durable source is needed.

Figures 6-13–6-15 in Chapter 6 show the same problem when a producer loses its broker connection. With normal connectivity, streams A and B deliver events at times 10/50 and 5/35; shared progress reaches 50. The B producer then creates events at 60 and 65 but cannot publish them, while A continues through 75. The consumer cannot see events buffered at the producer, so it may advance progress to 75. When connectivity returns, B publishes 60 and then 65 in its own event-time order; in the live stream, both are now behind the progress the consumer has passed and must be handled as late events. Replay from history can read them in their original event-time order, so it does not encounter the same live-lateness condition. A fixed wait helps only if the outage ends within that interval; waiting longer increases latency, while a longer outage still requires a late-event policy or replay path. If the producer ultimately cannot publish and has no durable copy to retry, the event is lost rather than merely late; the source needs a way to detect and reconcile what was never sent.

## 21. Change one assumption to test the model

Keep the same three transactions, but suppose the phone clock is 20 minutes fast. It records 09:32, 09:47, and 09:38 even though the transactions actually occurred at 09:12, 09:27, and 09:18. A watermark based on observed timestamps may conclude that the source has progressed further than it really has.

Increasing lateness from ten to thirty minutes may help only if the actual skew stays within that bound and the source does not violate another assumption. The root fix is to establish timestamp quality, correct it or preserve uncertainty metadata, and use a business process for untrustworthy records. A delay parameter cannot make an incorrect timestamp correct.

## 22. Answer the transfer question

**If a watermark has passed 10:00, does that prove every event before 10:00 has arrived?** No. A watermark is an operator's progress estimate or contract based on source strategy and configuration. An old event may still arrive afterward; an event that was never sent cannot be detected by the watermark. Proving business completeness requires a source completion contract or independent reconciliation.

When designing a pipeline, ask: where does the timestamp come from, which input can stall, how are watermarks combined, how long is state retained, where can late events correct output, and can the result be rebuilt?

## 23. Check yourself

A processing chart shows a sharp rise in records per minute from 11:00 to 11:05. The system then receives a batch of events timestamped 09:00–09:30 from a device that has just reconnected. Should the processing-time chart and event-time report change in the same way?

**Suggested answer:** The processing-time chart reflects when the system handled the batch, so the 11:00–11:05 interval may rise. The event-time report should update the 09:00–09:30 buckets if the late-data policy still allows it. If those windows are finalized, the system needs a correction output, late-data path, or backfill. The two charts measure different moments.

## 24. In summary: a watermark enables progress; it does not close history

Event time answers when an event matters; ingestion and processing time tell us when the system received and handled it. Out-of-order describes observed sequence, while lateness depends on an operator's boundary and policy.

A watermark helps a stream decide when it can emit an event-time result without waiting forever. It depends on assumptions about progress, multiple inputs, and idle inputs; old events can still arrive later. Design must therefore state clock uncertainty, lateness limits, state lifetime, output correction, and the backfill path.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 6, “Deterministic Stream Processing,” PDF pp. 107–127: event and processing time, timestamps, stream progress, watermarks, out-of-order events, late data, and disconnected inputs; Figures 6-13–6-15 show a producer buffering events while the broker is unreachable, another consumer input advancing, and old events arriving after reconnection.
- *Data Engineering Design Patterns*, Chapter 3, PDF pp. 102–184: failed records and dead-letter handling, deduplication, late-data detection, static and dynamic integration strategies, state, and job coordination. Detailed dead-letter, deduplication, and checkpoint mechanics are routed to specialist notes.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 12, “Stream Processing,” “Reasoning About Time,” PDF pp. 542–548: time in streams, timestamps, clocks, and limits of reasoning from time. This note focuses on event-time progress; joins, checkpoints, and topology are handled elsewhere.
- Apache Flink 2.3, [Time](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/time/) and [Generating Watermarks](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/event-time/generating_watermarks/): watermark semantics, input progress, idle inputs, and alignment within Flink.
- Apache Flink 2.3, [Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): allowed lateness, late firings, state cleanup, and side outputs for too-late events in the DataStream API.
- Apache Flink 2.3, [Process Function](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/): reading the current watermark from the timer service, registering timers, and emitting data through a DataStream side output.
- Apache Flink 2.3, [Side Outputs](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/side_output/): declaring, emitting, and retrieving a side stream from a DataStream operator.
- Apache Spark Structured Streaming 4.3.0, [Programming Guide](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): multiple-input watermark policy (`min`/`max`), late rows, and window-operation state.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.604–607: event time, log-append time, processing time, `TimestampExtractor`, and how Kafka Streams propagates timestamps to outputs. R0604 directly inspected the time definitions, time-zone callout, and output timestamp rules on these pages.
- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [Streams configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/), and [ProcessorContext](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/processor/ProcessorContext.html): the default extractor, `CreateTime`/`LogAppendTime` selection, record-driven stream time, and output timestamps. These are version-scoped semantics, not Flink watermark behavior.
- RFC 5905, [Network Time Protocol Version 4](https://www.rfc-editor.org/rfc/rfc5905.html): network clock synchronization estimates offset and uncertainty; a wall clock does not establish causal order by itself.
- Times and transactions in the examples are teaching assumptions, not guarantees of an engine or accounting policy.
