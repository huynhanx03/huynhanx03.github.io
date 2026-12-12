---
title: "Stream joins, enrichment, and state"
category: "Messaging"
tags: ["messaging", "stream-processing", "joins", "enrichment", "state"]
description: "Distinguish joining two event streams from looking up current table state; choose keys, time bounds, and state so enrichment stays correct without losing control of latency or cost."
updated: 2026-11-29
translationKey: "messaging/stream-joins-enrichment-and-state"
draft: false
---

A shop writes orders to one stream and payment results to another. Both events describe the same transaction, but they rarely reach the processor at exactly the same time: the order may arrive first by a few seconds, the payment may follow minutes later, or a source may reconnect and send old data. If we join by the order in which the machine receives records, we may miss a pair that matches in business time. If we keep every event forever in case its counterpart appears, memory and disk keep growing.

To design a correct **join**, we need to answer three questions: which key makes two records related, what timing makes them relevant to each other, and how long the system keeps state while it waits for the other side. The answers differ depending on whether we join two event histories, look up an event in a state table, or maintain a join between two changing tables.

This note builds on [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) and [windows, aggregation, and late results](/en/notes/messaging/windows-aggregation-and-late-results/). Those notes explain time and windows; here we use them to connect related records without retaining more data than necessary.

## 1. A join is a data-meaning decision before it is an API call

Suppose we have an `OrderCreated` event and a `PaymentCaptured` event. Joining them merely because both belong to `customer-17` is wrong if that customer has several orders. We need to identify the actual business relationship: which payment settles which order, or which event updates the profile of the same user.

A join on the wrong key can run quickly and still produce the wrong result. A join with the right key but no time rule can connect an old payment to a new order. A join with the right key and timing can still miss a valid pair if state is deleted too early. Write down the data contract first: the identity of the relationship, the acceptable time range, what to do when one side is missing, and how to represent a changing result.

## 2. A stream keeps change history; a table shows current state

A **stream** commonly preserves events that happened: a user changed an address, an order was created, a payment was captured. A **table** is a projection of those changes: for each key, it holds the value currently considered latest. The note on [messages, commands, and events](/en/notes/messaging/messages-commands-events-and-contracts/) explains the contract of each message type in more detail.

In the conceptual model, an event stream has no fixed endpoint: new records keep arriving. Events are ordered, but in Kafka the guaranteed order is within one partition; two partitions do not create one global history. An event is immutable in business meaning: if an address changes from A to B and later back to A, we record those changes rather than rewrite the old event. A stream can be replayed to build another projection while its history remains within retention or in an archive. This is replayability bounded by a storage policy, not a promise to keep events forever.

We can build a table by applying changes from a stream to a state store one by one. For example, `customer-17 → address A`, followed by `customer-17 → address B`: the stream keeps both changes; the current table returns address B. A **changelog** records changes to a state store so the state can be rebuilt; it does not turn every table lookup into a join by event time.

Do not use **materialized state** and **state store** as two names for the same thing. Materialized state is the logical data projection built from events; a state store is where a process keeps business state and intermediate computations so they can be read, updated, or used in later joins. A state store may contain a materialized view, but one term describes the data needed and the other describes where and how it is held.

We also have to choose where state lives. **Local state** lets a processor read nearby data quickly, but capacity is bounded by the instance’s resources and recovery matters if a machine fails or a task moves. Variables that exist only in memory disappear when a process stops; a durable local state store may remain on disk, but still needs a restore path after node loss. **External state** can be shared across instances and scaled separately. In return, every lookup uses the network, the processor depends on the datastore’s availability, and concurrent updates or stale reads need a policy. A local cache cuts round trips but creates another copy that must be kept in sync. The note on [state stores, checkpoints, and recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) explains how state is persisted and rebuilt.

A shoe-store example makes the difference between a stream and a table concrete. Each stream record describes a change; applying those changes in order produces the current inventory table:

| Change applied | Red shoes | Blue shoes | Green shoes |
| --- | ---: | ---: | ---: |
| Receive 300 pairs of each color | 300 | 300 | 300 |
| Sell one blue pair | 300 | 299 | 300 |
| Sell one red pair | 299 | 299 | 300 |
| Return one blue pair | 299 | 300 | 300 |
| Sell one green pair | 299 | 300 | 299 |

The table answers, “How many pairs of each color do we have now?” The stream tells us which sales and returns happened and why inventory changed. To turn a table into a stream, CDC records the database’s inserts, updates, and deletes. A CDC record is a state change; it does not automatically have the same meaning as a business event emitted by an application.

This distinction leads to three joins with different behavior:

| Inputs | Question | What the result usually means |
| --- | --- | --- |
| Stream + stream | Do two events in the histories have the same relationship and occur close enough in time? | An event for each matching pair |
| Stream + table | When this event is processed, what value is currently available for its key? | The event enriched with the current snapshot |
| Table + table | Given the current state on both sides, what is the current joined result? | A result table that continues to change |

Frameworks use different API names, but we should understand the data question before choosing one.

## 3. Choose the grain and join key before choosing an algorithm

**Grain** describes what one row or event represents. If one record is one payment, its join key is often `order_id`; if one record is a page visit, its key may be `user_id` so we can look up a user profile. A key should express the relationship we want to preserve, not merely a field that happens to appear on both sides.

Suppose `customer-17` has orders `o-41` and `o-42`, and payments arrive for both. A join on `customer_id` may produce four pairs: each order with each payment. If the real relationship is one payment per order, joining on `order_id` produces only the intended pairs. For a deliberate many-to-many relationship, state why every resulting pair is valid.

When a key has several parts, create the same canonical representation on both sources, such as `(tenant_id, order_id)`. Normalize type, whitespace, case, and missing-value representation before partitioning; otherwise, two keys that look the same to a person may still differ to the machine.

## 4. Align partitions so both records reach the same state owner

In Kafka Streams, an equi-join by key requires **co-partitioning**: records with the same key must go to the corresponding partition and the same processing task. If `order_id=o-41` is in partition 2 of the order stream but partition 6 of the payment stream, the task holding the order cannot see the payment to join it.

Co-partitioning commonly requires the same partition count and partitioning strategy. If keys change partway through a topology, the framework may need to repartition: write to an intermediate topic, move data over the network, and add latency. Repartitioning brings both sides together; it does not fix a wrongly chosen business key.

A very hot key can also push most state and work onto one partition. Adding more workers does not automatically split a single key across them when the operation requires a shared order or state for that key. We may need to consider a shard key, a second aggregation stage, or a different relationship design; each choice has its own contract and cost.

## 5. Why does a join between two streams need a time bound?

After receiving `OrderCreated(o-41)`, the system cannot know whether `PaymentCaptured(o-41)` will arrive one second later, one day later, or never. Because the streams have no end, it cannot wait forever to prove that no matching counterpart remains.

For many stream–stream joins, a finite time domain is the clearest contract. Some engines still allow an unbounded regular join; in that case, they must keep the needed history from both sides, so state may grow over time. Flink SQL describes this cost explicitly and warns that TTL may change result correctness. For an order at time `t_o`, the business may say that a payment is eligible when:

```text
order_id is the same
and 0 ≤ payment.event_time - order.event_time ≤ 5 minutes
```

This range says both which pairs count as related and after what point an old event cannot match a future event under the contract. Kafka Streams therefore always uses a windowed join for two `KStream`s; without a boundary, the join store would grow indefinitely. Flink provides an interval join over the relative timestamps of two events. The APIs are not identical, so do not infer a specific configuration from the generic phrase “stream join.”

## 6. A time bound is a business rule, not just a memory limit

The five-minute range should come from an answer with business meaning: how long after an order can a valid payment appear? If we choose one minute only to keep state small, the system drops a valid payment that arrives in the third minute. If we choose three days when the process normally finishes in minutes, we retain state, checkpoints, and old data unnecessarily.

The relationship may be asymmetric. A payment may arrive after an order, but it is not valid if its event time precedes the order. We need a range such as ([t_o, t_o+5m]), not merely “no more than five minutes apart.” One API may express an asymmetric relative range; another may define a symmetric window. Check whether the boundaries are inclusive and how the engine defines timestamps on both sides.

A time bound is also not the same as **grace** or state retention. The bound determines whether two events may be joined. Grace or lateness determines how long the engine accepts an event after event-time progress has moved past it. Retention determines how long data remains physically stored. Choose them together so state is not removed while a valid pair can still arrive.

## 7. Follow one order and payment through a stream–stream join


Suppose order `o-41` is worth 1,200,000 đồng. The rule says a payment is valid when it has the same `order_id` and an event time from order creation to five minutes later. Here is illustrative data:

| Record | Key | Event time | Processing time |
| --- | --- | --- | --- |
| `OrderCreated(o-41)` | `o-41` | 10:00:00 | 10:00:01 |
| `PaymentCaptured(o-41)` | `o-41` | 10:03:30 | 10:03:31 |

When the order arrives, the join cannot emit a result yet; the payment has not appeared. The engine keeps the order in state under its key and timestamp. When the payment arrives, the engine finds orders with the same key in the valid range and emits `(o-41, order, payment)`. Later, the two records can be removed when no accepted event can still match them under the configured contract.

Processing time says the payment reached the machine at 10:03:31. Event time says the business recorded the payment at 10:03:30. If the payment is resent after a network outage but its event time is still valid, the lateness or grace policy decides whether it can participate in the join. Receipt order alone does not answer that question.

Click-through can be measured by keeping separate `Searches` and `Clicks` streams, then joining them by `session_id` or `user_id` within the business interval. Figure 14-8 in *Kafka: The Definitive Guide* illustrates a five-second window: the same key is routed to corresponding partitions in both topics so one task can find state from both sides. Five seconds is only an example; a real window should reflect how long a user may still click. The join must also retain enough state to handle a click that arrives before its search or to decide that a search had no click. Embedding search details in click events cannot represent searches that receive no click, so it does not replace the join when the report must include those cases.
## 8. One event may create many pairs when each side has several records

A join does not inherently mean “at most one payment per order.” If two payment attempts with the same key fall within the time range, an event on either side may join every eligible record on the other side. With `m` order events and `n` payment events for one key, there can be up to `m × n` pairs if every timestamp is in range.

That may be correct when payment attempts, retries, or partial captures all matter. But if the payment stream contains both `PaymentAuthorized` and `PaymentCaptured` while the report needs only the final capture, filter or materialize the appropriate state before joining. Otherwise, the output may count money twice even though the join correctly applied its key-and-time condition.

Give the result a sufficiently clear identity, such as `(order_id, payment_id)`, and decide how to handle duplicate events. “The join succeeded” means only that its conditions matched; it does not guarantee a unique result or a completed business process.

## 9. Inner, left, and outer joins answer different questions

An **inner join** keeps only pairs with both sides present. If no payment appears within the bound, the order produces no output row. This fits a query whose main purpose is to find confirmed relationships; it does not fit a list of orders waiting for payment.

A **left join** preserves the left side even when the right side has not been found. In a finite stream, “not found yet” does not mean “will never arrive.” The engine must wait until time progress and grace let it conclude that the chance to match has passed, then emit `payment = null` according to the API’s semantics. If it emits null immediately, a valid late payment may create another result or require revising the earlier one.

An **outer join** preserves unmatched records from both sides, but emission timing and result correction still depend on the engine and API version. The newer Kafka Streams 4.4 APIs wait through grace before emitting unmatched left/outer stream-join results, avoiding premature eager results; deprecated constructors may retain eager behavior. Flink DataStream interval joins currently describe only inner joins. Do not assume that every framework uses the same join types, emission time, or late-event behavior.

## 10. Watermark, grace, and retention are three connected decisions

A watermark represents event-time progress that the engine uses to infer whether older events may still arrive. For a join, progress on both inputs matters: one fast side cannot conclude that the other side has passed the relevant time range while that input is slow or temporarily idle.

Grace or lateness sets the budget for accepting late data around that progress. More grace can save additional valid pairs, but usually delays unmatched results and keeps state alive longer. After grace expires, an old event may be discarded under the engine’s semantics; that is a product boundary, not proof that the event was unimportant.

Retention must be long enough for the full join lifecycle that the configuration allows, including the bound and required lateness. But longer retention does not make an event rejected by grace eligible. Conversely, retention that is too short may delete a record before grace ends and cause the join to miss a pair. Read the exact engine semantics: Kafka grace is based on stream time, while Flink uses watermarks and event time in its operators.

## 11. State is working memory for finding a counterpart

A stream–stream join must remember events that cannot yet be joined and often records that just arrived so they can match several waiting records on the other side. A store may be organized by key, timestamp, or window; when a new event arrives, the engine looks for records with the same key in the eligible time range.

A rough estimate for one side is:

```text
raw state ≈ unmatched event rate × wait duration × event size
```

For example, if 500 unmatched events arrive each second, must be retained for five minutes, and each event occupies about 1 KB, the idealized payload alone is about 150 MB on that side. Indexes, keys, serialization, compaction, replicas, and store overhead make the real number higher; skew may make one partition much larger than the average.

A wider bound increases the number of live records and the chance of matching; it also increases memory or disk use, checkpoints, recovery time, and operating cost. Measure actual unmatched rates and key distribution instead of multiplying by the total throughput of the whole stream.

## 12. A changelog records state changes; it does not replace business history

First, separate three ideas that are often all called “state”:

- **Materialized state** is the current result projected from one or more source streams so it can be queried quickly. It describes what the application has computed so far; it does not replace the event history that produced it.
- A **state store** is where the runtime keeps mutable state that processing must read and update. It may hold a materialized view, a join's working memory, or other intermediate state.
- A **changelog** is a stream of state-store changes. It can be retained durably outside the processor so a new instance can rebuild its local copy after receiving a partition.

Figure 7-1 contrasts a state store inside a processor with an external store. An internal store may use memory or disk; an external store is commonly accessed over a network. Placement depends on who owns the state, how the service is operated, and the required size and access rate. “Internal” describes the relationship between processor and store; it does not guarantee that the storage device is physically in the same machine.

Figures 7-2 and 7-3 clarify the changelog's role. A state table may show the latest value for each key, while the changelog records key/value updates; compaction may retain only the latest value per key when the goal is to rebuild current state. When a task is reassigned, it restores each state partition from the corresponding changelog partition. The changelog is therefore a recovery path for a materialization, not automatically an archive of every business version.

The changelog and source stream answer different questions. The source stream preserves input events under its own contract and retention; the changelog reflects how the application updated its state. If business logic changes and we need to recalculate under new rules, restoring the old store from its changelog is not equivalent to replaying the input with the new logic.

Kafka Streams can create and restore changelogs for its built-in state stores; basic producer/consumer clients do not provide a state store or changelog by themselves. If we build this layer, the application must own writing changes, recording recovery progress, and coordinating both with the input.

A broker changelog is not the only recovery path. A transactional database can keep state durable; periodic snapshots may restore it without retaining every change as a changelog. Whichever option we choose, state and its corresponding input position must be recoverable together. A change-data table can also publish state updates to another service with eventual consistency; applying state once does not mean the output event was published once.

The specialist note on state stores and recovery will go deeper into restoration, ownership, and the boundary between input, state, and output. For this note, remember only that state is the part of a join we pay to retain; a changelog is one way to maintain and rebuild that state.

## 13. A stream–table join looks up current state when a stream event arrives


If we need to add an item name to every transaction, we can keep the latest product table in a `KTable` and look it up by `product_id` when a sales event arrives. The stream event triggers the join; table changes update the state used by future lookups.

This differs from joining two streams: we do not keep each sales event waiting for a specific profile event with a nearby timestamp. We ask, “What state does the table currently have when this event is processed?” In Kafka Streams, a non-windowed stream–table join uses the key; only a record from the stream triggers output. A table update changes lookup state and does not by itself replay every earlier stream event.

The result is usually an event enriched with a snapshot, not an immutable relationship between two historical rows. If `Sale(s-9)` is processed while the price is 100,000 and the table later changes to 120,000, the old output does not update merely because the table changed. If the requirement is to revise earlier output too, we need an updating table join or an explicit recalculation process.

A remote database lookup for every event can add latency and load enough queries to overload the database. One option is to load a local copy of the dimension into a state store—perhaps an in-memory hash table when it is small—so lookups need no network round trip. Because a long-running job outlives changes to the reference table, CDC/change streams can update that copy; the processor then combines the activity stream with a stream of profile changes. The initial snapshot and change-log position must align so bootstrap does not miss updates.

Figure 7-5 shows the same idea at partition level: `Stream B-P0` joins the materialized state for `Stream A-P0`, while `B-P1` uses state `A-P1`. The two sides must be placed so each event reaches the correct state owner. With state next to the processing task, the join reads a local copy instead of calling an external store for every event; in return, the system must partition, retain, and restore that state.

*Kafka: The Definitive Guide* continues with Figure 14-7: CDC turns profile-database changes into a `Profiles` topic; the processor keeps a local copy, joins that topic with `Clicks`, and emits `Enriched clicks`. The click-processing path no longer queries the database for every record. In return, the result uses the latest profile update the processor has consumed. If CDC is behind, enrichment is behind too; the initial snapshot must align with the changelog offset so cache bootstrap does not leave a gap.
## 14. An event-time lookup needs historical versions, not just the latest value


Sometimes the question is not “What is the current price?” but “Which price was effective when the order was created?” A table holding only one current value cannot answer that historical question correctly.

One approach is to store versions with their validity times. Slowly changing dimension (SCD) Type 2 stores each version as a row in one table, with `valid_from`, `valid_to`, and sometimes `is_current`. In Figure 5-1, the current version has an empty `to_date`; older versions retain their start and end dates. A lookup by event time must use the key, such as `user_id`, and select the row whose validity interval contains the event time.

Type 4 separates the data into a current table and a history table. The current table holds only the latest version for looking up what is in effect now; the history table keeps versions over time, including the current version in the book's example. So the questions “What is the current profile?” and “Which profile was effective when the order was placed?” can use different tables. Agree on how to represent the end of an interval and ensure each key has only one current version; overlapping intervals can make one event match multiple rows.

| Layout | Structure | Lookup by time |
|---|---|---|
| SCD Type 2 | One table contains multiple versions of each entity; validity columns distinguish old and current rows. | Filter by key and validity interval, for example `user_id = 7 AND valid_from <= order_time AND (valid_to IS NULL OR order_time < valid_to)` when `NULL` means there is no end date yet. |
| SCD Type 4 | A current table plus a history table containing versions, including the current version in Figure 5-1. | Read the current table for the latest state; look up the history table by key and time when an earlier context is needed. |

Figure 5-1 illustrates two ways to organize history, not two different kinds of join. The data contract still needs to specify the join key, the meaning and time zone of timestamps, and interval boundaries—for example, include the start but exclude the end—so an event matches exactly one version.

Example 5-1 uses `start_date` and `end_date` for validity; the users table key includes both `id` and `start_date`. It assigns the current row an end date far in the future (`9999-12-31`) instead of `NULL`. Example 5-2 joins visits to users by key and checks validity with `NOW() BETWEEN start_date AND end_date`. That asks, “Which profile is valid when the query runs?” For a repeatable backfill, replace `NOW()` with a fixed timestamp saved with the run. If the business question is which profile was valid when a visit happened, use `event_time`.

The example uses a closed interval at both ends (`BETWEEN`), while the earlier table uses a half-open interval. Either can work when every row follows the same convention, but adjacent closed intervals can both match an event at their shared boundary. Choose one rule, state it in the data contract, and handle both open end dates and sentinel values consistently.

Kafka Streams 4.4 can use a versioned KTable for timestamped lookup: it selects the latest-by-timestamp version no later than the stream record’s timestamp, within the history retention. A grace period can be configured to wait for a table update that arrives late but matches the record timestamp. This behavior belongs to a specific API and version; an unversioned KTable looks up current state, while Flink has its own temporal-table-join semantics.

In Flink SQL 2.3, an event-time temporal join looks up a versioned table at the event’s timestamp: “Which profile version was valid at `event_time`?” The join must include the versioned table’s primary key in its key condition; watermarks from both inputs govern join progress and how long history is retained. Unlike an interval join, a temporal join does not require the two events to fall within a short time window: it finds the version at the requested point in time, even if that version is old. A probe-side event arriving after the watermark may be dropped. These are Flink 2.3 semantics; do not assume every engine uses the same syntax or lateness policy. Example 5-6 applies temporal lookup to visits and ads: for each page, the temporal table function selects the latest version whose `update_time <= event_time`, then joins that ad to the visit by page. The book uses Java because the Python API in its example-era stack did not support temporal-table joins; that is a version-era API limitation. The code is clipped, so the note preserves the visible as-of condition without reconstructing a full program.

When a dimension has history, “the value currently visible to the processor” differs from “the value effective when the event happened.” For example, an invoice needs the tax rate on the sale date, not today’s rate. If streams are processed in an unspecified order, the same event can join to different old or new versions across runs. Retaining versions and identifying the applicable version in the event makes the join repeatable; the cost is that history must remain, so the table cannot be compacted to only its latest value. Another option is to place the required reference data directly in the sale event.

## 15. Joining two tables creates a current result that can change


Two current tables can be joined to create a derived table: `orders_by_id` joined with `customers_by_id` to produce a view of orders with customer information. When an order or customer row changes, the corresponding join result may also change.

In Kafka Streams, a `KTable-KTable` join is non-windowed. The two changelogs are materialized into state, and the output is a new KTable—a changelog of the current result. This differs from a stream–stream join, which emits events for historical pairs matching within a bound.

Deletion also needs clear semantics. In a KTable, a tombstone means that a key was deleted, not that a normal record has an empty payload. Deleting one side may remove the result row or alter a left/outer join result. A downstream consumer should read this output as upserts and deletes for a view, not add each output row as a new transaction.

A home-timeline cache is one example: when a user posts, add the post to each follower’s timeline; when a post or account is deleted, remove it from affected timelines; when users follow, load recent posts, and when they unfollow, remove them. This view corresponds to joining `posts` and `follows`, but it is maintained incrementally as both tables change. Each update must be applied in the right order: follow then unfollow is not equivalent to unfollow then follow. This materialized view has write amplification proportional to the number of followers, and its change stream must be distinguished from the current snapshot result.

For an equi-join, Kafka Streams needs both tables to have the same partition count and compatible key-distribution strategies so one task can join matching keys. This is a data-placement requirement, not something implied by the name KTable. The join itself is still non-windowed: it maintains the current view as either changelog changes. The [Kafka Streams 4.4 DSL documentation](https://kafka.apache.org/44/streams/developer-guide/dsl-api/) states this co-partitioning requirement for equi-joins.
## 16. A foreign-key join can fan one change out to many results

An order table may contain `customer_id`, while a customer table is keyed by `customer_id`. This is a foreign-key relationship rather than the same primary key on both sides. The engine needs to know which right-side key each left-side row refers to.

If many orders refer to one customer, changing that customer’s address may update many joined rows. The cost of one input change therefore depends on fan-out, not only on the number of input records. In Kafka Streams 4.4, a foreign-key table join extracts the lookup key from the left value and the framework routes the request, so applications do not have to co-partition both tables as they do for a same-key equi-join. The API supports inner and left joins, but not outer joins. These are version-specific semantics; other libraries may differ in capability and cost.

If a foreign key changes, the old link must be removed and a new link created. If the lookup key does not exist, a left join may preserve the left row with missing right-side information; an inner join may produce no result row. This is a product decision about what the consumer needs to see.

Unlike an equi-join on the same key, a foreign-key join can extract the lookup key from the left row’s value. In Kafka Streams 4.4, foreign-key table joins support inner and left joins, but not outer joins; the framework performs the required routing instead of requiring applications to co-partition the two inputs themselves. An update to one right-side row can still fan out to many left-side rows that reference it, so include that fan-out in the cost.
## 17. A static joiner enriches events with a slowly changing dimension

A page-visit event contains `device_type = "A12"`, but a report needs the model name and device group. If the device catalog is fairly stable, we can materialize the dimension as a table and look it up by `device_type` as events arrive. This is a static joiner: relatively stable reference data is combined with data that is still flowing.

“Static” does not mean the data can never change. It means we choose a process in which each run knows which reference-data version it uses. If a job reads a dimension table while it is only partly written, some inputs may not match or the result may mix two versions. We need to publish a complete snapshot, use a table format with atomic publication, or wait for a readiness marker under the pipeline’s contract.

The stream and its reference table have separate lifecycles: a streaming job does not automatically wait for a batch table update. With an insert-only device table and a contract that allows unmatched events, a `LEFT JOIN` can keep the event while leaving its enrichment empty. If the table is fully rewritten as raw JSON/CSV files without atomic publication, the job may read it while it is empty or incomplete. The book's example uses Delta for the device table; [current Delta documentation](https://docs.delta.io/concurrency-control/) says readers continue to see a consistent snapshot while a job updates the table and see the new version after commit, on supported storage. This is a Delta guarantee under a compatible setup, not an automatic property of JSON/CSV files or every table format.

If information is hidden behind an API, calling it for every record may add a network round trip, increase load, and make the stream depend on the API’s availability. We can synchronize the API in batches into a table and then join locally; bulk requests can also reduce calls when many keys must be fetched.

Figure 14-6 in the book illustrates one profile-database lookup per click; the text estimates an extra 5–15 ms per lookup and contrasts stream-processor and database throughput for its example workload. Treat these as source-era illustrative figures, not a general benchmark. Materializing reference data near the processor can avoid a round trip per record, but freshness, bootstrap, updates/deletes, cache invalidation, and behavior during a datastore outage then become part of the join contract. Example 5-4 illustrates a writer buffering records, waiting for a threshold of 100, and sending a unique list of IPs for a bulk lookup. The code is clipped at the page edge, so it demonstrates batching only; it does not establish the retry policy, per-item error handling, or how the final partial buffer is flushed. Choose based on freshness, API limits, acceptable latency, and recovery needs.

## 18. Freeze the reference-data version so replay has the same meaning

Suppose a replay of last month’s events queries today’s user profile API directly, while the original run used an older profile. Even though the input events are unchanged, the output may differ simply because the reference table changed. Replay no longer reproduces the original calculation.

For repeatable results, we can save a dimension snapshot, dataset version, or SCD validity range and use a fixed time boundary. `NOW()` at query time is not a fixed boundary for every replay; if we use a run time, pass it as an immutable input to that run. For a rule such as “price at the time of order,” look up history using `order_time`, not the time when the job happens to run.

If a provider does not support time-based queries, its API cannot return the exact profile used by an earlier run on demand. In that case, bring enrichment versions into our own data layer and retain their validity through SCD; each backfill can select a known snapshot or time boundary instead of reading a moving state. This controls history; it does not prove that the source data was complete or arrived on time.

That is why materializing API or reference data may matter more than adding a cache: it makes lookup data inspectable and reusable. A cache only reduces calls; without versioning or refresh rules, it can still return stale data without a clear account of how stale it is.

## 19. A dynamic joiner matches two moving sources with different delays

Now suppose both the page-visit stream and the user-profile stream change over time. A visit event may arrive minutes before the matching profile update for the same user. Looking up a table immediately may return an old profile; if the requirement relates two events within a business period, we need a dynamic joiner between the streams.

The engine keeps unmatched records on one or both sides. When a counterpart arrives, it searches for the same key in the allowed time range and emits a pair. With finite bounds and lateness, the buffer acts as a waiting period so the slower source can catch up with the faster one.

In Figure 5-3 of *Data Engineering Design Patterns*, the faster stream keeps unmatched keys; when the slower stream arrives, the join tries to find counterparts in the buffer. If the watermark removes an old record before its counterpart arrives, the pair is missed. A buffer improves the chance of matching, but costs state and latency; it does not guarantee that every pair will be complete.

In the figure, Stream A runs several minutes faster than Stream B. A holds unmatched events; when B catches up, the join searches both newly arrived data and the buffer. The book’s example keeps visits for an extra hour when the user stream is usually an hour late. The GC watermark removes events older than the oldest event time yet seen from B. One hour is the example’s assumption, not a default; a buffer shorter than the usual delay reduces state but increases misses.

Figure 5-3 also shows one concrete matching sequence: Stream A’s buffer holds `Key=1` at `09:56`, `Key=2` at `09:57`, and `Key=3` at `09:58`. Stream B later arrives with the same keys at `10:00`, `10:01`, and `10:02`; the result contains three pairs. The timestamps show how a buffer lets the faster stream wait for the slower one, while a GC watermark can still remove a record before its counterpart appears.

The pattern addresses two desired facts: a profile change should affect the next visit, yet the two streams may arrive at different times. A Dynamic Joiner uses keys and time limits to define which pairs are still worth waiting for. If a profile arrives after the limit, dropping it or revising the result must follow the late-data contract; we cannot retain every event forever just in case its counterpart appears.

Separate the two time limits in the visit–ad example. The business rule allows an ad to appear within two minutes after a visit; the Spark example uses a ten-minute watermark on each stream to tolerate late delivery and give the join time to find a counterpart. Two minutes answers “Which pair is valid?”; ten minutes answers “How long will we wait for late data?” A watermark does not widen the business window, and engines do not all handle records beyond that threshold the same way. Example 5-5 also joins on `visit.page = ad.page` and requires `event_time <= display_time <= event_time + 2 minutes`; it uses a `LEFT OUTER JOIN`. The page key and time interval together define which ad belongs to a visit, while the watermark only sets the late-data waiting budget.

## 20. A watermark is not proof that every source has finished

A watermark helps the engine decide how far event time has progressed and when old state may no longer be needed under a policy. But a device disconnected for hours may send very old events after the watermark has passed. The pair may then be rejected even though the two records are still related in business terms.

If very late data must be accepted, decide whether to extend grace, store late events separately, emit corrections, or run a backfill. Each option has a different cost. Longer grace retains state; corrections require downstream consumers to understand updates; backfills need a defined scope, reference snapshot, and output replacement strategy.

With Spark Structured Streaming 4.3, a stream–stream join uses watermarks to bound tolerated lateness and an event-time condition to determine when state can no longer match a future event. A ten-minute watermark does not promise that a record delayed longer will always be dropped or always processed; beyond the threshold, the result can depend on progress and already observed data. With a `LEFT OUTER JOIN`, the engine must also wait long enough to conclude that no counterpart will arrive, so a quiet input can delay unmatched output. These are Spark 4.3 behaviors; recheck output-mode and API semantics when changing versions.

Do not treat a watermark as a measurement of “data completeness.” It is progress inferred by the runtime from the inputs and current configuration. See [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) for how a slow input can hold back or distort that progress.

## 21. A global table trades locality for a copy on every instance

A small dimension such as country codes or device types can be copied to every instance. When a stream event arrives, the instance performs a local lookup instead of repartitioning the event to the task that owns part of the table. Kafka Streams calls this a `GlobalKTable`; it fits small dimensions that are often used for enrichment.

In return, each instance stores all the data and must receive its updates. If the dimension is large, storage and bootstrapping costs grow with the number of instances. A GlobalKTable has no event-time synchronization with the stream, so a lookup reflects the state the instance has materialized when it processes the stream record, not necessarily the historical version that was valid at event time.

The application must also load its dimension copy before it can look up the full table. As the table grows, startup and synchronization require more time and data on every instance. A “local lookup” does not mean the data appears for free or that every instance is always updated at the same moment.

This is a locality choice: a partitioned table distributes state and requires co-partitioning; a global table pays replication cost for more flexible lookup. Choose based on size, update rate, key skew, and the required “as of” time.

Global state is best suited to small, shared, slowly changing reference data. Avoid using a replicated global table to drive event-processing logic: every instance may see the same input event and emit duplicate output, while each copy may observe updates at a different time. Results can then depend on which instance processed a record and how far its state had caught up. This creates duplicate output and nondeterminism, not merely additional storage use.

## 22. An external lookup looks simple until the network or data store slows down

Calling a database or API for each new event has an intuitive benefit: the code can fetch the latest value. But each record adds a round trip; the external database may not handle the stream’s throughput, may impose request limits, or may be temporarily unavailable. Retries complicate another question: was the event written to output before the timeout?

Local materialization through CDC or a changelog can remove a network lookup from the processing path for every event. Each service keeps state for its own needs; in return, we must understand synchronization lag, bootstrap, partition ownership, storage, and recovery. An external state store can help when we need richer queries or data shared within a service boundary, but it adds network and consistency boundaries to the path.

An external mutable table updated by several processors does not automatically have one shared stream time. One instance may look up a key before another instance materializes an update; a later replay may then produce a different result. If the join needs repeatable decisions, use versioned data, suitable read-after-write guarantees, or an explicit materialization boundary instead of relying on hidden ordering.

An external store also brings operational responsibility: provisioning, scaling, health monitoring, and incident response. A shared platform may provide a managed database, but the service still needs to understand the store’s contract and depends on the platform’s operational capability. A network call can also block a processor when latency rises. Caching, concurrency, or parallel calls may sometimes reduce waiting, but they consume RAM/CPU and make update order and consistency harder to reason about; some workloads cannot use them safely.

An aggregate assembled by several processors can observe partitions advancing at different rates. That makes an intermediate result hard to explain: a foreign key may not yet be materialized when an event needs it, then appear during a later replay. Therefore, “the database returned a value” does not prove that every service observed the same data boundary. If read-after-write behavior is required, define exactly which write a later read must observe; that guarantee does not create a global event-time order by itself.

Services may share a database platform, but each service should own the materialization it needs rather than reading and writing the same changing business-state dataset directly. Each copy costs processing and storage; in return, a service can evolve its projection without making another service depend on its schema and update timing.

## 23. Join output can be a new event or a changelog of a view

A stream–stream join usually produces a new event for each pair. A downstream consumer can process each relationship as it appears, provided the key, event ID, and duplicate contract are clear.

A table–table join usually produces current state that can change. An input update may write the same output key again; a deletion may emit a tombstone. A database sink often applies an upsert or delete. An append-only consumer must retain a revision, sequence, supersedes field, or another way to decide which value is newer.

Before publishing a topic, make clear whether each output is an event or a snapshot; which key identifies it; whether an old update can arrive later; what null or tombstone means; and how a consumer can rebuild the final state. Choose the output contract after you know the join type instead of making topic readers guess.

## 24. Failures often begin before the join operation runs

| Symptom | Possible cause | What to check |
| --- | --- | --- |
| A business-valid pair never appears | Different key formats, no co-partitioning, timestamp outside the bound, or a late event beyond grace | Compare actual keys/timestamps on both sides and partition assignment; check lateness policy |
| One order joins with too many payments | Joining on `customer_id` rather than `order_id`, or unfiltered retries/attempts | Define grain, event IDs, and one-to-many relationships before aggregation |
| Output lacks the latest data | A stream–table lookup used old state; a table update did not replay an old event | Decide current-at-processing-time versus as-of-event-time; use versions/history if needed |
| Memory keeps growing | Unbounded join, many unmatched events, key skew, or excessive retention | Measure state by partition and event age; define a business limit for unmatched data |
| Replay differs from the original run | API/table changed or a query used dynamic `NOW()` | Save the dataset version or as-of time as replay input |
| A consumer double-counts results | It reads a KTable changelog as append-only events or treats each input update as new output | Distinguish upsert/delete from immutable events; define output keys and revisions |

## 25. Change one condition to see the cost of an unbounded join

In the `o-41` example, a payment is valid for up to five minutes after the order. Now remove the time bound because we want to wait for any payment that might arrive. If an order is cancelled before a payment appears, the system has no rule for deciding that it is permanently unmatched. It must keep the order; it may also need to keep old payments while waiting for a future order. That is why a Flink SQL regular streaming join may need to keep state for both tables; a shorter TTL reduces state but can prevent a valid row from joining later.

As the stream runs, more records become inconclusive every second. State therefore grows with time instead of being proportional to a finite wait period. Adding machines or switching to RocksDB does not fix the model; it only delays reaching a limit. To avoid losing a pair while still bounding resources, we need a meaningful bound, a late-correction/backfill policy, or a table/state model with managed history and retention.

## 26. Choose the join type from the question you need to answer

| Question | Model to consider | Decisions to make |
| --- | --- | --- |
| Did event A and B describe the same business activity and occur close together? | Stream–stream time/interval join | Key, event-time range, lateness, unmatched policy, retention |
| Does a new event need a current profile or dimension? | Stream–table lookup | Freshness, stream key, current snapshot, table lifecycle |
| Does an event need the dimension valid when it occurred? | Versioned/temporal lookup or SCD history | Validity interval, event timestamp, history retention, late updates |
| Do two current views need to be combined continuously? | Table–table join | Primary/foreign key, changelog, updates/deletes, fan-out |
| Does a small dimension need lookup by a derived key? | Global or replicated table | Replicated size, bootstrap, update rate, time semantics |

There is no choice that is best for every case. We trade among freshness, completeness, replayability, latency, and state cost. The business question defines what counts as a failure; only then should we select a framework or API.

## 27. Check the design using your own data

Before implementation, try to answer these questions without relying on an operator’s name:

1. Is each input an event history or current state? Is the output a pair event, snapshot, or changelog?
2. Which key expresses the relationship? If three left records and four right records share a key within the time range, which outputs are valid?
3. Which business rule gives the time bound? Is it asymmetric? Which timestamps define its edges?
4. With no counterpart yet, do we wait, emit null, drop the record, or send it to a correction flow? When is that decision considered final?
5. What state is kept for each key and partition? How do unmatched rate, wait duration, and payload size determine state volume?
6. If a dimension changes between event time and processing time, do we want current state or state as of event time? Will replay use the same version?
7. Does the downstream consumer append, upsert, or delete? How does it identify a newer version?

If these questions do not have answers yet, the join API is not the hardest part. The key, time, state, and output contracts are still undefined.

## 28. ClickStream combines profile and search data through two different relationships

The ClickStream Enrichment example has three sources: `Clicks` is a stream of page views, `Searches` is a stream of queries, and `Profiles` is a table holding the current profile by `userId`. First, each click is left-joined with `Profiles`. The resulting `UserActivity` can carry the profile and the page just viewed; if no profile is present in the table, the click is retained with a missing profile. This looks up current state when the click is processed; it is not a historical profile snapshot from the click’s event time.

The topology then correlates click activity with the search stream. Both events must have the same `userId` and satisfy a directional time relationship: in the example, the search happens before the click and no more than one second earlier. A finite window makes “which search is related to this click?” computable and bounds how long unmatched events must stay in state. One second is the book’s illustrative rule; a product must choose a duration that matches its business meaning.

Because both joins use `userId`, corresponding partitions of `Clicks`, `Searches`, and `Profiles` must be distributed compatibly so a task can see the relevant data. Kafka Streams requires compatible partition counts and partitioning by the same join key; otherwise it may need to repartition before the join. That boundary adds an internal topic, serialization, and network I/O. The stream–table join looks up a current value; the stream–stream join retains events from both sides while waiting for a counterpart and can produce a result for each matching pair. If one user has several searches in the window, decide whether every pair is a valid `UserActivity` or whether a separate rule should select one. An event arriving after the window and grace period have closed may no longer match; exact behavior depends on the API version.

The example separates two decisions that are often collapsed: “which profile enriches this click?” and “which search is related to this click?” The first chooses table-lookup semantics; the second defines the key, time direction, window width, and state volume. Make both explicit before choosing operators.

## Sources

- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/) and [Architecture](https://kafka.apache.org/44/streams/architecture/): stream-table duality, local state stores, and the boundary between a logical view and the place that stores state. Detailed recovery remains in the state-store/checkpoint/recovery note.
- *Event-Driven Microservices: Leveraging Organizational Data*, Chapter 7, PDF pp.129–151: materialized state, internal/external/global state stores, changelogs, state rebuilding/migration, and transactions. Figure 7-5 illustrates a stream–table join using materialized state; recovery and effectively-once processing are reserved for specialist notes on state/recovery and correctness.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.596–657: stream–table, table–table, and windowed stream–stream joins; co-partitioning, external lookup/CDC, out-of-sequence data, and clickstream enrichment. R0596 pp.598–599 adds the abstract event-stream model: unbounded input, order within each sequence, immutable business events, and replay subject to retention. The Kafka Streams examples in the book describe the 2.8 generation. R0604 pp.608–611 adds local/external state choices, CDC, materialization, and Figure 14-1’s shoe-inventory example.
- *Data Engineering Design Patterns*, Chapter 2, PDF p.58: introduces the difference between stored data and change streams, including a join across two dynamic sources whose counterpart may arrive later. Chapter 5, PDF pp.259–282, expands this into Data Enrichment, Static Joiner, SCD Type 2/4, dynamic buffering, watermark cleanup, late data, and repeatable enrichment.
- [Kafka Streams 4.4 Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): definition of Kafka Streams as a client library and version-scoped stream/time/state concepts.
- [Kafka Streams 4.4 DSL: Joins](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): join matrix, co-partitioning, stream–stream, stream–table, table–table, versioned table lookup, and current API semantics.
- [Kafka Streams 4.4 upgrade guide](https://kafka.apache.org/44/streams/upgrade-guide/): grace API and unmatched-result behavior changes; choose a specific API instead of reusing an old default from the book.
- [Apache Flink 2.3 DataStream joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/joining/): window and interval joins; interval joins require a common key and timestamp bounds, currently support inner join only, and use event time.
- [Kafka Streams 4.4 JoinWindows API](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/kstream/JoinWindows.html): time differences, before/after bounds, and grace periods for stream–stream joins.
- [Apache Flink 2.3 SQL joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/joins/): event-time temporal joins with `FOR SYSTEM_TIME AS OF`, primary keys in the join condition, watermarks on both inputs, and version history; unbounded regular joins may retain growing state.
- [Apache Spark Structured Streaming 4.3.0 joins](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): watermarks and event-time constraints for stream–stream joins, state cleanup, and outer-join output delay.
- [Delta Lake concurrency control](https://docs.delta.io/concurrency-control/): reader snapshots during table updates and how writers validate and commit a new version; checked on November 4, 2026.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF p.619 (R0612), Figure 14-6: external profile lookup, latency, and stale-cache risk. Throughput/latency figures are source-era illustrations, not current benchmarks.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.620–625, Figures 14-7–14-8: CDC-fed local stream–table materialization, table–table equi/foreign-key joins, and a five-second search/click stream join. Kafka Streams 4.4 DSL docs were checked for current co-partitioning, foreign-key routing, and stream-table trigger semantics.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.637–641: ClickStream Enrichment joins clicks with a `Profiles` KTable and then correlates them with `Searches` in a directional one-second window by `userId`; includes the `UserActivity` output and compatible key-distribution requirements. The example uses Kafka Streams 2.8-era APIs.
- [Kafka Streams 4.4 DSL: Joins](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): checked for co-partitioning, stream–stream conditions, stateful window joins, and current API semantics; the book’s defaults are not generalized to newer versions.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF p.646: a ClickStream join needs compatible input-topic partitions and partitioning by the same join key so a task can see both sides. Checked against Kafka Streams 4.4 Architecture/DSL; repartition and its cost are also routed to W189.
