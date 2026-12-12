---
title: "Determinism and Reprocessing"
category: "Messaging"
tags: ["messaging", "stream-processing", "determinism", "replay", "reprocessing"]
description: "Understand why the same event log can produce a different result, and how to keep logic, reference data, ordering, state, and side effects controlled when replaying history."
updated: 2026-11-15
translationKey: "messaging/deterministic-processing-ordering-and-reprocessing"
draft: false
---

A pipeline receives a transaction for 100 USD and converts it to EUR. When the transaction arrives, the exchange-rate service returns 0.92, so the pipeline records 92 EUR. A month later, the team fixes a bug and replays the same event log. If the pipeline asks for the current rate, the service returns 0.88 and the new run produces 88 EUR.

The event log did not change, but the result did because the calculation also depended on external data. This is the central question of this note: if a replay must explain and reproduce a result, what needs to be preserved besides the events themselves? The answer includes the logic version, reference data, ordering and time rules, state boundaries, and policies for external effects.

## 1. Determinism is a property of a complete calculation

A deterministic transformation produces the same result when it receives the same complete inputs under the same rules. We can write it as:

~~~text
output = Transform(version, ordered inputs, reference data, configuration)
~~~

Here, input means more than the payload stored in a topic. It may also include timestamps, partitions and offsets, lookup data, configuration, schema versions, late-event policies, and earlier state created by a stateful processor.

If any of these components changes, a different output may be correct. We need to know whether the output changed because the history changed or because the calculation ran in a different environment that was not recorded.

## 2. The same event log is not necessarily the same input

Distinguish the **stored event history** from the **complete input to the calculation**. A topic may store a purchase but not the exchange rate that was used. It may store an event without the inventory lookup result, risk threshold, or model version used to score it.

During replay, missing information is often filled with the current value: call a new API, read the latest reference table, use today's deployed configuration, or read the current clock. The “Deterministic Stream Processing” chapter in *Building Event-Driven Microservices* uses scheduling, calls to external systems, and reprocessing examples to show why replay does not automatically reproduce a previous run.

Before replay, ask: “If all external connections were turned off and only stored data remained, would the program have enough information to calculate the output?” If not, the calculation still depends on an input that was not stored or versioned.

## 3. Live processing and replay run under different conditions

In live processing, events arrive at the source's pace. A consumer may wait for a slow partition, receive late events, call a service that is live at that moment, and emit results with low latency.

Replay often reads retained history as fast as possible. An hour of events may be processed in minutes; an external service may have changed; new code may have been deployed; downstream systems may still be receiving output from the old version. If the calculation uses wall-clock time, current state, or API calls, replay no longer runs in the same context as the original live run.

State the goal of replay explicitly: **reproduce the result of an earlier run**, or **recalculate history under a new rule**? Both are valid, but they need distinct names, versions, and output so readers do not confuse a new result with a restored copy of the old one.

## 4. Exchange-rate example: the event is the same, the lookup is not

Suppose event `T-41` contains an amount of `100 USD` and a transaction time of `10:00`. The live run calls the exchange-rate service with the question “what is the current rate?” and receives 0.92 EUR per USD.

| Run | Transaction event | Rate input | Result |
| --- | --- | --- | ---: |
| Live on transaction day | `T-41`, 100 USD | Revision `FX-2026-05-10-1000`, 0.92 | 92 EUR |
| Replay one month later | `T-41`, 100 USD | Current rate, 0.88 | 88 EUR |

The second replay did not calculate incorrectly using the current rate. It answered a different question. If the report must reflect the decision made when the transaction was accepted, it needs revision 0.92. If the report intentionally converts all history using the latest rate, 0.88 may be the desired result. The business contract determines which answer is correct.

## 5. Record reference data so old questions remain answerable

There are several ways to preserve reference inputs:

1. **Record the value used in the event or decision result.** Store the rate, currency codes, source, and effective time. This is easy to audit, but enlarges the event or output and requires a clear definition of which value is authoritative.
2. **Keep immutable versions of the reference table.** An event can carry `rateRevision`, and the job can query that exact revision. The history must be retained for as long as replay is supported.
3. **Put reference data into a replayable log.** When transactions must be joined with rates, the pipeline can consume both streams with explicit effective-time and join rules.
4. **Record external service responses as controlled inputs.** An adapter can persist the request key, response, revision, timestamp, and error status so a later run does not silently receive a different answer.

Not every system needs to snapshot every response. Preserve enough information to reproduce the business decision, while avoiding unnecessary secrets or personal data.

## 6. “As of the transaction time” only helps when history is retained

A common request is to look up “the rate that was effective at 10:00.” This clarifies the business meaning of time, but does not by itself make replay possible. The lookup must retain historical versions, know its time zone and boundary rules, and distinguish **when a value was effective** from **when the system received that value**.

If a provider later revises an old rate retroactively, “what rate was effective at 10:00?” may have two answers: the value the pipeline knew when it ran live, and the value corrected afterward. To reproduce the earlier decision, store the observed revision. To recalculate using corrected data, record that this is a recalculation after the correction.

## 7. Code version is part of the meaning of an output

Suppose version 1 rounds each transaction to cents and then sums; version 2 sums exact values first and rounds once. The same transactions can produce different totals. A time-zone change, filter, schema mapping, or deduplication algorithm can also change the result.

A replay run can be described as:

~~~text
run = (input range, transform version, reference snapshot, config, output generation)
~~~

Record the transform artifact or commit, schema version, output-affecting configuration, and reference-data revision. If the logic changed, do not call the new output an unchanged restoration; treat it as a generation recalculated under a new rule.

Versioning does not mean keeping every container image forever. It means retaining enough information to explain which rules created the data and to rerun them for as long as the system promises to support.

## 8. Processing order is part of the calculation

Within one Kafka partition, offsets define the order in which records were appended to that partition. Offsets do not create a global order across partitions. Events for one entity often need the same key so they land in one partition; an entity-level sequence or version is more useful than a timestamp alone when detecting missing or reversed steps.

If two operations do not commute, changing their order can change the result. “Set the balance to 100, then add 10” produces 110; “add 10, then set the balance to 100” produces 100. Timestamp order does not prove causality: source clocks can drift, timestamps can tie, and old events can arrive late.

The note on [event ordering, partition keys, and concurrency](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/) explains ordering scopes in logs and per entity. The key point here is that replay must preserve the same ordering contract, including how events with equal timestamps or versions are resolved.

## 9. Multiple partitions need a stable merge rule

When a processor reads multiple partitions, each has an internal order but there is no natural cross-partition order. A scheduler may merge them by event time, by the progress of each input, or by a custom policy.

If two events share a timestamp and the result depends on their order, define a durable tie-breaker such as `(event_time, source_id, partition, offset)` or an entity sequence. Adding timestamps alone does not help when they tie. If the calculation is truly order-independent, demonstrate that rather than assuming it.

Increasing the worker count or changing partitioning may change how records from different keys interleave. For repeatable results, preserve the order needed by the business rule; do not impose an expensive global order when keys are independent.

## 10. Wall-clock time makes replay difficult to reproduce

`Processing time` is the time when the process handles a record. Live and replay run at different speeds, so the two runs observe different processing times. If code reads the system clock to choose a rate, close a window, determine a limit, or assign a reporting date, replay can produce different output.

When logic is about the time an event occurred, use a timestamp stored in the input and an explicit event-time policy. Kafka Streams lets an application configure a timestamp extractor; Kafka 4.4 documentation distinguishes producer timestamp `CreateTime` from broker receipt time `LogAppendTime`, and describes `WallclockTimestampExtractor` as using the system clock. The extractor changes semantics and should be controlled as configuration.

In Chapter 6’s replay discussion, the author favors event-time processing over opening and closing windows by the system clock: the same history may run at a different speed during replay, so processing-time boundaries do not necessarily reproduce the live result.

Event time still does not replace every business ordering rule. Two events with close timestamps may require an account sequence. The note on [event time, processing time, and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) explains time progress; here we use those ideas to ask whether the same events are scheduled consistently during replay.

## 11. Watermarks and late-event policies can change which records are included

A pipeline may wait for a period for late events, drop events after a grace period, or emit a provisional result and update it later. If the live run stopped waiting at point A but replay scans the complete log quickly under a different policy, the set of records included in an aggregate may change.

A watermark is an estimate of progress under an engine's semantics, not proof that every producer has finished sending. A network outage can cause an old event to reach the broker after the live pipeline has passed a point. Replay may later find it in the log, but the late-data policy still determines whether it belongs in the final result.

Keep grace, retention, and correction rules fixed within a replay run. Window and corrected-result details are covered in [windows, aggregation, and late results](/en/notes/messaging/windows-aggregation-and-late-results/).

*Kafka: The Definitive Guide* treats an out-of-sequence event as one whose event time is older than current progress. Figure 14-9 illustrates an older event arriving later and changing a result that has already been emitted. The application needs a **reconciliation horizon**: repairing a three-hour delay but discarding data older than three weeks is a policy example from the book, not a default. Writing a correction to a database may use `put` or `update`; email needs a separate correction contract because an earlier message does not disappear. A longer horizon retains windows/state for longer and delays when output can be treated as stable.

With Kafka Streams, a windowed aggregate may emit a provisional result and then emit a new value when a late event changes that window. Keeping aggregates available longer accepts more late data but consumes more state. Results are commonly written to a result topic; a compacted topic retains the latest value per key after log cleanup. A consumer must treat the newer record as an **updated window value**, not as another increment to add to the previous result.

## 12. Floating-point addition can change the result

Floating-point addition does not always produce the same bit result when its order changes, because each addition can round. The binary representation of `0.1 + 0.2` is not exactly the decimal value; summing millions of values in a parallel tree with a different grouping can differ in the last few digits from a sequential sum.

If output must be exactly reproducible, consider integer minor units, decimals with an explicit scale and rounding rule, or a stable aggregation algorithm. Also define when rounding happens: per event, per group, or when output is emitted. This shows that identical payloads are not enough; representation and algorithm are part of the contract too.

## 13. Write a manifest for each replay run

Before starting a replay, record a manifest that answers “what did this job calculate with?”

| Component | What to fix or record |
| --- | --- |
| Input | Topic/table, partitions, offsets, or snapshot start and end |
| Order | Key, sequence, timestamp extractor, and tie-breaker |
| Code | Artifact/commit, transform version, and relevant dependencies |
| Reference data | Snapshot, revision, model, or external response used |
| Time | Event-time semantics, time zone, watermark, grace, and late policy |
| Configuration | Every parameter that changes filtering, rounding, or business logic |
| State | Starting point, state store/changelog, and all participating stateful inputs |
| Output | Target generation, downstream consumers, and side-effect policy |

A manifest cannot make incorrect calculations correct. It lets operators identify which run created an output and compare whether two generations used the same conditions.

## 14. Stateful pipelines must start from a consistent boundary

A join between transactions and rates keeps state from both inputs. If you reset only transaction offsets but keep old rate state, some transactions may join to an unrelated rate version. If you reset both without knowing their starting points, the replay can still make incorrect matches.

Identify every input and state that affects the output; choose a meaningful starting boundary for each source; then restore or rebuild state from those same boundaries. If the pipeline also has state outside the engine, snapshot, refresh, or isolate it too. [State stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) focuses on aligning state with its corresponding input position.

## 15. Do not replay into output that users still treat as current

If replay overwrites a projection that is serving requests, users may see old and new results mixed together. If the job fails halfway through, it may be difficult to know which records were replaced.

Create a separate generation, such as `revenue-v3-replay-2026-11-02`, and write to a separate topic or table. Compare counts, checksums, sample keys, and watermarks; after it meets the criteria, switch the read path to the new generation. Keep the old generation long enough to investigate or roll back.

The book distinguishes two reasons to reprocess: run an improved application over the same history and compare it with the old version, or recalculate after fixing a bug. In its Kafka example, the new version uses a separate consumer group, reads retained input from the required starting offset, and writes to a separate result stream; switch clients only after comparing the results. Input retention must cover the replay, while separate output generations keep users from reading a mixture of two calculations. Page 627 recommends running the new version in parallel when capacity permits; resetting the existing app requires rebuilding state from a consistent boundary and handling old output yourself.

This separates “the replay job finished” from “the new result has been accepted.” The job's completion should not automatically make its output visible to end users.

Kafka Streams 4.4 has an Application Reset Tool, but its reset scope is limited. The tool can move input offsets to a selected position and delete internal topics according to the selected options; the documentation requires instances to be stopped before a reset. The tool **does not** delete output topics that downstream applications consume, and it does **not** clean local state on every machine.

## 16. Resetting offsets does not reset the entire system

If output contains increments or downstream systems have sent notifications, moving a consumer back to the beginning may leave old output in place while new output is added. Inventory inputs, internal state, local state, output, downstream consumers, and the creation of a new generation. The [Kafka Streams 4.4 Application Reset Tool documentation](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/) describes what is reset and what the application must handle itself.

## 17. Replay is not a reason to repeat a side effect

History may contain an `OrderPaid` event, but replaying it does not mean the customer should be charged again or receive another receipt email. Replay usually recalculates state or a projection; a side effect is an action that has already reached the outside world.

Separate replayable calculation from email or payment handling. If one consumer must support both modes, use an explicit run mode and reject disallowed side effects during backfill; better yet, have the sink check a stable idempotency key. Do not assume that an old run “must have sent it”: a timeout can leave the caller unsure whether the remote service accepted the request.

Chapter 6’s example is a package notification: if a package has already shipped, replaying the data should not send another delivery email as if the shipment had just happened.

## 18. Exactly-once does not make every dependency deterministic

An exactly-once guarantee from a stream processor applies to the boundary managed by that engine. Kafka Streams 4.4 describes `exactly_once_v2` and transactions for operations integrated with Kafka; its documentation also warns that manual writes to external systems are side effects not managed by the runtime's guarantee.

Even if Kafka output and input offsets commit atomically, an HTTP call for an exchange rate can return a different value during replay. An email does not roll back when a Kafka transaction aborts. Identify exactly which input, state store, output topic, or sink a guarantee covers; do not expand the name exactly-once into “the function ran once” or “every external system was updated once.”

## 19. Unbounded streams and failures put limits on determinism

An unbounded stream has no known final event. A producer can lose connectivity temporarily, a partition can fall behind, timestamps can be wrong, or a record can arrive after the chosen wait period. The system still has to decide when to publish a result and whether that result may be corrected later.

The book therefore presents determinism in a continuous stream as a best-effort goal under specific source and failure conditions, not an absolute guarantee for every possible ordering. State assumptions about timestamps, order, lateness, and reference data; measure when assumptions fail; and say whether output may be revised retroactively.

## 20. Estimate operational cost and impact before replay

Replay may read old data faster than live ingestion, exhaust API quotas, compete with state-store I/O, increase another consumer's lag, or send a large burst to downstream systems. If the source retains only part of its history, the job may stop halfway without rebuilding the desired state.

Chapter 6 recommends estimating data volume and bottlenecks before a run; setting quotas so replay does not consume all broker I/O; warning downstream systems if output will rise sharply; and estimating rebuild time and how long downstream results may remain stale. More consumer parallelism can shorten replay, but should be reduced afterward so the system does not keep unnecessary load. Estimate input volume, read/write throughput, quotas, state size, retention, and downstream capacity; try a small range, throttle if needed, and monitor lag, errors, and output.

For a stateful pipeline, the book recommends starting again from the beginning of every stream the consumer subscribes to, especially entity streams containing the facts from which state is built. Starting partway through history without the corresponding baseline can omit facts—for example, replaying a bank balance from an expense while missing earlier paychecks. Reset all relevant stateful input positions together; start from a shorter range only when a consistent baseline/snapshot is explicitly defined. Choosing such a snapshot baseline is an additional design condition; it does not remove the need for a consistent state-to-input boundary.

## 21. Trace a replay with a manifest

Suppose transaction `T-41` contains `100 USD`, timestamp `10:00`, key `account-7`, partition `P3`, and offset `8421`. The live run used transform `convert-v4` and rate revision `FX-1000 = 0.92`:

~~~text
T-41: 100 USD × FX-1000 (0.92) = 92 EUR
~~~

The replay keeps the input, uses `convert-v4`, reads revision `FX-1000`, and writes to generation `eur-ledger-v4-rebuild`. The result remains 92 EUR. Although the job runs faster than live, it does not use processing time to choose a rate and does not resend a payment email.

If the team wants to apply the corrected rate `FX-1000R = 0.915`, it runs the approved rule into a new generation. The output is then 91.50 EUR. The difference has an explanation and points to the new revision instead of appearing silently because an endpoint called “current rate” returned a different answer.

## 22. Change one condition: the historical revision is gone

Suppose the provider exposes only the latest rate and keeps no snapshots or historical revisions. One month later, replay receives 0.88. No technique can reliably infer 0.92 from each transaction event if that rate was never recorded.

The team can report a recalculation at the current rate, find another archive, or conclude that the historical conversion cannot be reproduced. It should not label the 88 EUR output “restored from history” as if it were equivalent to the original 92 EUR result.

## 23. Predict: why might the same history differ a month later?

Suppose the event log, code, and configuration stay the same, but a replay uses more workers. Two events with the same timestamp are in different partitions: one sets a balance to 100, while the other adds 10. There is no sequence or tie-breaker between them. Is the result guaranteed to match the live run? Try to answer before reading on.

**Explanation — read after trying:**

These facts alone cannot guarantee the same result. Offsets preserve order within each partition, but they do not decide which event across the two partitions is applied first. The operations do not commute: set then add produces 110, while add then set produces 100. If the engine or application defines a stable merge rule, record and preserve it during replay; if no business ordering fits, the calculation must be order-independent. Worker count should not accidentally become a business rule.

This is another reason why the same event history may not mean the same calculation. When comparing runs, state whether the goal is to reproduce the old result or recalculate under a new rule. If one component intentionally changes, write to a new generation and explain why the output differs.

## 24. Checklist before replaying data

- Define the goal: restore old output, fix a bug, or build a projection under a new rule.
- Choose the input range and state boundary for **every** contributing source.
- Fix or record code, schema, configuration, timestamp semantics, ordering, and tie-breaks.
- Identify external lookups that affect output; pin the required revision, snapshot, or response.
- Choose late-data, watermark, and window policies that match the replay goal.
- When rebuilding state from history, start every relevant stateful input from the beginning or prove that a baseline/snapshot and offsets form a consistent boundary.
- Write to an isolated generation; prevent email, payment, and unrelated external side effects.
- Estimate replay duration, temporary downstream staleness, quotas, and broker load; notify/prepare downstream capacity for a burst of output.
- Check retention, state size, lag, recovery from failure, and the plan to reduce parallelism afterward.
- Compare output against predefined criteria before switching readers to the new generation.

## In summary: reliable replay requires knowing what the calculation saw

The log tells us which events were stored; it does not necessarily record the code, reference data, timestamp policy, merge order, or external service responses. A replay can reproduce an old result when these inputs and rules remain stable. When code or reference data intentionally changes, treat the result as a new calculation with an explicit version and generation.

## Sources and scope

- *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 6, “Deterministic Stream Processing,” PDF pp.107–127. This note uses the chapter's discussion of determinism, timestamps and schedulers, external calls, watermark/stream-time behavior, out-of-order and late events, replaying history, and side effects. Pages 124–127 explain choosing a start point across stateful inputs, estimating data volume/quotas/downstream capacity, replay duration, and the effect on output freshness; Figures 6-13–6-15 show how a producer outage makes live processing differ from replay. PDF p.128 was checked and is blank. Detailed timestamp, watermark, window, ordering, and recovery semantics are developed in the related notes in this topic.
- *Kafka The Definitive Guide: Real-Time Data and Stream Processing at Scale*, second edition, Chapter 14, “Out-of-Sequence Events” and “Reprocessing,” PDF pp.625–627: reconciliation horizons, handling old events in a stream, updated aggregates, state-retention costs, and running a new version over history with a separate consumer group and result stream.
- [Apache Kafka 4.4: Configuring a Streams Application](https://kafka.apache.org/44/streams/developer-guide/config-streams/): timestamp extractors, processing time, and the scope of `processing.guarantee`; the documentation distinguishes Kafka Streams output from manual writes to external systems.
- [Apache Kafka 4.4: Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): grace periods, window state, late events, and updated aggregate results.
- [Apache Kafka 4.4: Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/): the `compact` policy retains the latest value per key; cleanup timing depends on compaction.
- [Apache Kafka 4.4: Processor API](https://kafka.apache.org/44/streams/developer-guide/processor-api/): how timestamps and stream-time punctuation are driven by records or wall-clock time, and the scope of state stores.
- [Apache Kafka 4.4: Application Reset Tool](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/): input offsets, internal topics, output topics, local state, and the requirement to stop application instances before a reset.
- [Event ordering, partition keys, and concurrency](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/), [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/), [windows, aggregation, and late results](/en/notes/messaging/windows-aggregation-and-late-results/), [state stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/), and [replay, backfill, and projection rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) explain related mechanisms in more depth.

- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF p.612: a grace-period example for accepting out-of-order events that update an older window. R0612 adds the four-hour example; it is a policy choice, not a general guarantee.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.625–627, Figure 14-9: identify late events by event time, choose a reconciliation horizon, revise results in the stream, and compare a parallel replay (new consumer group/result generation) with resetting the existing application. Kafka Streams 4.4 Reset Tool docs were checked for reset boundaries.
- Section 12’s discussion of floating-point summation order is supporting technical explanation; it is not attributed to the book pages listed above.
