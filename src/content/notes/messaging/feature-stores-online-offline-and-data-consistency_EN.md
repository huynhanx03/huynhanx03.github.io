---
title: "Feature stores: from historical data to online predictions"
category: "Messaging"
tags: ["feature-store", "machine-learning", "point-in-time", "freshness", "data-products"]
description: "Follow a feature from source data to a historical training set and an online prediction; separate event time, availability time, and storage paths."
updated: 2026-11-03
translationKey: "messaging/feature-stores-online-offline-and-data-consistency"
draft: false
---

A fraud-scoring system needs to know how many times a customer has purchased recently. When we train a model, we must reconstruct what the system could have known at the time of an old transaction. When a new transaction arrives, the service also needs features quickly enough to answer the current request. Both tasks use the same business meaning, but they may read from two different storage paths.

A feature store organizes features for reuse in training and prediction serving. It does not turn raw data into correct features by itself, guarantee that data is fresh, or prevent every kind of leakage. To understand one, we need to follow data, time, and contracts across both paths.

For how data is published as a product for multiple domains, see [Streaming Data Mesh: architecture and practice](/en/notes/messaging/streaming-data-mesh-architecture-and-practice/). The boundaries around transactions are explained in [ACID: how far do transactions protect data?](/en/notes/database/acid/); [service communication](/en/notes/network/api-communication/) explains the limits of remote calls.

## 1. Why did feature stores appear?

A feature is a measurable or calculated value, such as the total order value over 30 days, the number of failed logins, or the minutes since the last purchase. A model does not work directly on the full transaction history; it receives a vector of features with the expected names, types, and meanings.

Before teams had a shared process, data scientists often found tables, cleaned data, and joined histories on their own. The same idea, such as purchase count, could be calculated in several places with different time windows. A model builder might not know when data was updated, who changed it, or whether it was approved for that purpose.

Figure 9-1 in the book cites a 2016 survey estimate: the largest share of time went to cleaning and organizing data, followed by collecting datasets, mining patterns, and other work. This historical example shows that data preparation can take substantial effort; those percentages are neither a law nor a benchmark for every team today.

The book rounds the two largest preparation categories—60% cleaning/organizing and 19% collecting—to about 80% of the work. These figures come from a survey cited in 2016; use them to understand the ownership argument, not to forecast current effort.

## 2. Feature engineering turns data into meaningful inputs

Feature engineering is the work of selecting, cleaning, combining, and representing data for a model’s question. “The last three purchases” is still ambiguous unless we know which transactions count, which time window applies, whether we use event time or system arrival time, and what happens when a purchase is canceled.

A feature needs a stable name, type, unit, entity, calculation rule, and effective time. If a feature changes from “orders in the UTC day” to “orders in a rolling 24-hour window,” its type may remain an integer while its meaning changes. Clear semantics help the training pipeline and serving service interpret the same data.

A feature store organizes feature registration, retrieval, history, and access for analytical or serving workloads. The computation may live in another pipeline. The word “store” does not mean that the system automatically cleans, calculates, and validates every feature.

Data engineers can prepare a feature once and publish it through a contract so multiple experiments or time windows can reuse it, rather than having each data scientist build a nearly identical pipeline. “Write once” is a goal of reducing duplication and logic drift; when definitions, sources, or historical data change, the feature still needs versioning, backfills, and renewed checks.

## 3. Separate data preparation from model experimentation

The book presents data engineers and data scientists as complementary roles. Data engineers find sources, clean and standardize them, build repeatable history, and make features available through a stable interface. Data scientists use those features to test hypotheses, select variables, train, and evaluate models.

Separate responsibilities do not remove the need for discussion. Model builders define the question, label, and prediction horizon; data engineers confirm the source, freshness, missing-data conditions, and feature-generation cost. A feature store reduces the need to ask for every access, but it cannot infer the business requirement.

Figure 9-1 estimates cleaning and organizing at 60%, collecting datasets at 19%, mining patterns at 9%, refining algorithms at 4%, building training sets at 3%, and other work at 5%. These are figures from the survey cited by the book, not universal measurements. The useful lesson is that data preparation needs repeatable ownership; we should not apply old percentages to today’s staffing plan.

## 4. Metadata and lineage help us trust a feature

A feature used for a business decision needs a source, description, owner, update time, and record of the transformations that produced it. When it comes from a data product, that product’s metadata can help users understand its schema, quality, usage rights, and lineage before using it in a model.

The book describes the feature store as inheriting the metadata, documentation, and full lineage attached to a published data product. In a real system, changes to the schema, owner, or transformation need to be synchronized; copying metadata once does not keep it accurate forever.

Lineage connects the source, connector or job, transformation, feature view, storage, and consuming model or service. It helps investigate unexpected values or a changed source. Lineage describes relationships that were recorded; it does not prove that a transformation is correct, data is clean, or a policy was enforced.

## 5. Entities and feature views form a retrieval contract

Features often describe an object. In a fraud system, the entity might be a customer with the join key customer_id. Each feature row must identify which customer it describes and when it is effective; if keys or time zones differ between the source and request, retrieval can return the wrong value even when the feature name matches.

In current Feast documentation, an entity identifies an object, while a feature view groups features with a related source, schema, and time rules. A feature service can group the feature views needed by a model or endpoint. These names form a declarative structure for retrieval; they do not automatically standardize source columns.

Current Feast documentation describes a Field in a feature view mainly as a schema containing a name and type. Feast does not transform a source into a feature just because we declare a field. Check the behavior for the deployed version and view type; some on-demand transformations have limited or alpha status.

## 6. Online and offline stores answer different questions

Choose a store by its access pattern: are we reconstructing history across many rows, or answering a current lookup for one entity?

| Store | Typical question | Data usually kept | Read path |
| --- | --- | --- | --- |
| Offline store | “What feature value applied at the time of this training example?” | Time-series history in a warehouse, lake, or supported backend | Larger queries for training datasets or batch scoring |
| Online store | “What is the latest value loaded for this entity?” | Usually the latest state per entity key | Low-latency lookup in a serving path |

The book names Redis, MongoDB, and Cassandra as online-store examples, and data lakes, warehouses, and query engines as offline examples. These examples illustrate the roles; they are not mandatory deployment choices. Supported backends, transaction properties, and historical-query capability depend on the specific system.

In current Feast documentation, an offline store is an interface for historical feature values; it supports building training data and can provide the source for materializing data into an online store. The online store targets low-latency serving and, by default in the current docs, stores only the latest value for each entity key; it does not automatically keep every historical version.

## 7. One logical feature does not make both stored copies identical

Offline and online paths may share a feature name, entity, and schema while differing in write behavior, queries, history, and updates. An offline query may scan months of data to build a training set. An online lookup needs to find a few keys within a request’s latency budget.

We therefore need a shared contract and separate rules for each path: units and types, keys, timestamps, null or missing-value policy, historical retention, online-load timing, and backend limits. Matching names do not guarantee that the current values in both places agree.

## 8. Historical training requires point-in-time correctness

When training on old data, each row usually has an entity, an assumed prediction time, and a label. We need to join the feature values that applied to that entity at that time, rather than reading the current state and attaching it to the past.

For each entity row, a point-in-time join finds the latest feature whose event timestamp does not exceed the assumed prediction time. If the feature TTL is two hours and the row represents 10:00, a valid value must fall between 08:00 and 10:00. TTL is relative to each row’s timestamp, not to when we run the query.

A prior value may not exist or may fall outside the TTL, so the result can have a missing feature. In Feast, a feature-view TTL bounds how far back historical retrieval looks; do not treat it as a freshness SLO or as an instruction to delete online data. Physical expiration in a serving backend is a separate setting. The training pipeline must define how to handle missing values. We should not silently substitute a newer value just to remove the gap, because that can introduce future information into training.

## 9. Event time is different from when a feature was created or available

Event time says when something happened. Created or availability time says when the system computed the value or could serve it. They differ when events arrive late, processing is delayed, data is backfilled, or a calculation is corrected.

A point-in-time join that constrains only event timestamps may select a value recorded at 09:57 even though the pipeline did not calculate and materialize it until 10:07. For a prediction at 10:00, the live system could not yet have seen that value. If training uses it, offline evaluation can look better than real serving performance.

Current Feast documentation includes filter_by_created_timestamp to also constrain when a feature was created or available. The timestamp field must reflect when the value could actually be used; enabling the filter excludes rows with a NULL created timestamp. Not every offline store supports the option; an unsupported backend reports an error. Check the deployed backend and version instead of assuming a point-in-time join alone removes all leakage.

## 10. Freshness has several clocks

A single “fresh” label does not tell us enough about the data path. To detect delay, separate at least three times:

1. **Event age:** current time minus the source event time.
2. **Time to availability:** when the online store receives the feature minus the event time.
3. **Serving delay:** when the endpoint can read the new value minus when materialization or the update began.

A value can be materialized just now and still be old if its event spent a long time queued. Conversely, an event can have a recent timestamp while its update is not committed or replicated, so a request cannot yet read it. Set SLOs for the data, pipeline, and endpoint separately; each metric must state which timestamp it measures.

## 11. An online request reads state for an entity

When a service receives a transaction for customer C17, it uses the join key C17 and asks for the features needed by the active model version. The feature store looks up the online store and returns a vector with names, types, and missing-value state. An API lets the application use a stable access pattern without knowing each storage backend.

The read path can still fail: the key is missing, a feature has not been materialized, the backend is slow, the model schema changed before the service did, or the request timed out. The endpoint needs a deadline, an allowed fallback, a policy for missing features, and observability for these cases. A timeout does not prove that a downstream query did not run; remote calls still need a clear request/response boundary.

## 12. Materialization loads data into the serving path

Materialization loads features from a source or offline path into the online store so the endpoint can read them quickly. Data in a warehouse does not mean that it has already been materialized; a successful materialization does not prove that every entity or partition was updated.

The workflow should record the loaded time range, watermark or last processed point, row counts, errors by partition, and delay from event to online visibility. If a run stops partway through, consumers need to know what is fresh, what is stale, and whether a retry will duplicate work or resume safely.

Current Feast supports time-range materialization commands and direct writes through push sources. Command names and timestamp choices depend on version. Do not treat one command in the book as a universal feature-store guarantee.

## 13. Shared transformations do not eliminate train-serving skew

Train-serving skew is a difference that causes the features used in training to disagree with those used in live serving. Sharing a transformation definition can reduce differences, but the paths may still differ in time zones, window cutoffs, null handling, event order, late data, backfills, rounding, numeric types, or logic versions.

For example, an offline job may use corrected data through the end of the month while the online store has only materialized data through 10:02. Both call the feature purchases_30d, but one was calculated from a later snapshot. Record the feature-definition version and the training snapshot’s timestamp and watermark, as well as the online pipeline state when each prediction was made.

Check parity with specific entities and times by comparing offline retrieval with the values that were actually available online. If transformations differ between environments, test that boundary; do not infer parity from a shared name.

## 14. Lambda combines historical batches and new streams

Figure 9-2 shows batch and streaming data entering a transformation stage, then serving two needs: online features for real-time inference and offline features for training or batch scoring. This resembles Lambda: one path processes historical data and another handles new updates, with results combined for the intended workload.

In the Feast diagram, the feature-store block is divided into **store**, **serve**, and **register**: sources pass through transformation; prepared features are registered and stored, then exposed as online features for real-time inference or offline features for training and batch scoring. This illustrates the roles; it is not a required deployment diagram or a guarantee that Feast orchestrates every transformation.

The benefit is that history can be recalculated over a large store while new updates do not have to wait for a long batch. The cost is maintaining or coordinating two paths, keeping their schemas aligned, handling duplicate results, and deciding which path can correct the past.

When features are backfilled, we need to know which copy is authoritative, whether the backfill updates online state, and which snapshot the model used. “Both stores were populated” does not mean they have the same watermark or history.

## 15. Kappa uses a stream as the source for training and serving

Figure 9-3 shows a stream being transformed once and written to both online and offline stores. Here, Kappa means that one stream is the primary source rather than maintaining a separate batch source to recalculate all history. History still lives on the offline path, while serving still needs fast state on the online path.

This may reduce the number of feature-calculation pipelines, but it requires enough event history, retention, and replay capability to correct errors or rebuild history. If stream retention is shorter than the model’s training horizon, we need another lake or warehouse or must accept that old history cannot be reconstructed.

In the book’s Kappa diagram, the stream is the only input, but results still go to both online and offline stores; Kappa does not mean there is only one store.

## 16. An online-only store fits only when history has clear limits

Figure 9-4 presents an option with one online store for both real-time retrieval and historical training. The book’s benefits are fewer steps for joining two stores and a possible fit when only a short training lookback is needed; the online store takes full responsibility for retaining history.

Read this as an architectural option, not as the default behavior of Feast. Current Feast documentation says an online store keeps only the latest value per entity; to retain many historical points, use a backend or another storage path that explicitly supports the requirement. Large histories, point-in-time queries, and the cost of keeping data in a low-latency store may make this option less suitable.

The book also suggests using the same storage system for both online and offline roles to avoid merging two stores. Using the same technology or database does not give both roles the same semantics: verify historical writes, point-in-time queries, serving-state updates, and concurrent workload.

Before removing the offline store, confirm that the remaining system can retain and query every training point, handle late corrections, satisfy retention and compliance rules, and reproduce snapshots. A simpler diagram can otherwise hide complexity in a harder-to-observe place.

## 17. Feast is a framework example, not the definition of a feature store

The book uses Feast to illustrate an API: users register features, identify entities, and request values for a list of entities. Example 9-1 shows a notebook retrieving `click_users:views`, `click_users:url`, and `click_users:duration` for USERID 1004 and 1005. A data scientist can read prepared vectors without joining each source table by hand.

In current Feast APIs, get_online_features serves entity-key lookups, while get_historical_features builds historical data from feature views and a timestamped entity dataframe. A feature view provides schema and source information so the framework knows where to find data. Returned values, view types, and supported stores must be checked against the installed version.

A feature store may provide a registry, CLI, feature server, and metadata, but the amount of automation varies. A retrieval API does not mean an endpoint is ready by itself: deployment, permissions, network, materialization, latency budgets, and monitoring still matter.

## 18. The book’s provider illustrates an extension point, not an immutable API

Example 9-2 subclasses LocalProvider, keeps the parent class’s update_infra behavior, and customizes materialize_single_feature_view. In the Kappa variant, this hook replaces offline reads and batch execution with streaming work that reads from the online path; update_infra still receives choices about tables and entities to keep or delete. A provider can change materialization, storage backend, transformation, and read optimization. The code is a skeleton with TODOs, not a ready-to-run connector.

The architectural idea is that a framework can change compute and storage to connect to a streaming pipeline; not every organization has to write a provider like the one in the example.

Feast has evolved since the version represented by the book’s code. Current documentation describes feature views, data sources, offline and online stores, and separate transformation mechanisms; a declared Field is mainly schema, while on-demand transformations have their own limits and support status. Do not copy the older provider class into a new project until the version, interface, and execution location of each transformation are clear.

## 19. Real-time OLAP can also serve features

The book names Apache Druid and Pinot as RTOLAP examples: these stores can answer analytical queries quickly and hold more data than a simple online key-value store. If a model needs time-window aggregates or slices, OLAP may fit better than looking up a single key.

The book suggests using the same transformation definition in RTOLAP to create historical features, then syncing the result to a warehouse or lake; the goal is to reduce training-serving differences. This helps only if logic, version, and inputs really correspond. Sync delay, backfills, changed windows, or data-type differences can still create skew.

The trade-off is that queries against OLAP may increase endpoint latency, variability, or complexity. Check concurrency, query size, cache behavior, freshness, failure modes, and how the same feature is represented for offline training. The name “RTOLAP” does not guarantee low p99 latency or compatibility with every feature API.

## 20. Metadata, ownership, and lineage should follow a product to a model

Data mesh gives a feature store a useful starting point: a feature sourced from a data product can inherit its description, schema, and lineage relationships. The model team still needs to know the product version, owner, permitted purpose, retention, and response process when a source changes.

A useful lineage path can be: topic/source → ingestion job → transformation version → feature view → offline snapshot → online materialization → model service. Keep identifiers, versions, and execution times at each step. If metadata is copied only once during registration, it may quickly become inconsistent with the real pipeline.

The feature owner is not always the model owner. The source domain explains meaning; data engineering maintains feature production; the ML team decides how to use features in a model; the platform team operates the API and stores. A change may require review from several owners.

## 21. Follow a feature from source data to a prediction

Suppose a fraud model needs a customer’s purchases_1h feature. The feature view defines customer_id as the entity key, purchases_1h as a non-negative integer, event timestamp as the purchase time, created timestamp as the time the value became usable, and a 30-minute TTL.

| Entity | Event time | Available/created time | purchases_1h |
| --- | --- | --- | ---: |
| C17 | 09:53 | 09:54 | 3 |
| C17 | 09:57 | 10:07 | 5 |

A new transaction for C17 arrives at 10:00. The online store then contains only the value 3; the row with event time 09:57 has not yet been created and loaded. The endpoint reads purchases_1h = 3, while recording the freshness and feature/model version state that the system needs.

When building a training row for a prediction at 10:00, filtering only by event time would select 5 because 09:57 is before 10:00. But 5 was not available yet. Filtering by both event and created/availability time excludes the newer row and returns 3, matching the value the online request could have read. The 09:53 value is within the 30-minute TTL.

At 10:10, the online store may contain 5 as the newest value. That does not change the training row for 10:00 to 5; each historical row keeps its own prediction time. If the system does not record real availability time, we cannot claim the training set accurately reproduces what serving once knew.

## 22. Change one condition: a late correction arrives

Suppose the source sends a backfill at 10:20 that changes purchases_1h for 09:57 from 5 to 4. Overwriting source history may make a new training run produce a different result even though the transaction and assumed prediction time have not changed.

We must decide whether to preserve the value known at 10:00, audit the correction history, or keep only the final corrected value. If we need to reproduce a decision that was made, we need the time the value became available or an equivalent snapshot/version. If we choose to train on corrected data to reflect a better estimate of truth, we must state that the new dataset uses that correction.

One policy does not fit every use case. Fraud auditing may need the exact state previously served; an aggregate forecasting model may prefer cleaned data after correction. Choose according to the question the model and auditor need to answer.

## 23. Choose an architecture by history, latency, and correction needs

| Condition | Direction to consider | Remaining cost or question |
| --- | --- | --- |
| A request must look up an entity within a few milliseconds | An online store or feature server | Freshness, missing keys, timeout, failover, and materialization lag |
| Training needs many months of data | An offline store or lake/warehouse | Point-in-time joins, reproducible snapshots, and scan cost |
| A continuous stream and complete history are available | Kappa can write from the stream to both stores | Retention, replay, correction, and schema evolution |
| Batch backfill remains the primary history source | Lambda or a hybrid may fit | Logic synchronization, watermarks, and conflicts between paths |
| History is short and can fit in an online backend | Consider an online-only variant | Capacity, historical query, correction, retention, and backend support |
| Features need aggregates across many dimensions | Evaluate RTOLAP with a measured workload | Tail latency, concurrency, query budget, and the model contract |

Compare the same workload: entity count, update rate, history size, latency target, correction rate, model count, retention, and on-call capacity. Choose storage after defining the semantics that must be preserved; do not let a backend choice silently define a feature.

## 24. Check your understanding

1. Why does a feature store often need both offline and online paths?
2. For a prediction at 10:00, why is an event time of 09:57 not enough to prove that the feature was usable?
3. From which time is a two-hour historical-join TTL measured?
4. If an online store keeps only the latest value, can it reconstruct every past training row by itself?
5. Do the same feature name and formula prove training-serving parity?
6. Before choosing Kappa or an online-only layout, what should we check about history and replay?

**Transfer answer.** Take a feature with event time 09:57 but availability time 10:07 and a prediction at 10:00. The row could not have participated in the live decision at 10:00, even though its event timestamp precedes the prediction. If a historical join constrains only event time, it may leak information that was not yet available into training. Filter by availability time or preserve a snapshot that can reproduce the served state; then check TTL, null handling, and backend support. Sharing a transformation does not solve missing availability history.

**Primary source:** *Streaming Data Mesh*, Chapter 9, physical PDF pp.175–182; Feast’s official documentation for [Feature Views](https://docs.feast.dev/getting-started/concepts/feature-view), [Offline Stores](https://docs.feast.dev/getting-started/components/offline-store), [Online Stores](https://docs.feast.dev/getting-started/components/online-store), and [Point-in-Time Joins](https://docs.feast.dev/getting-started/concepts/point-in-time-joins), checked on 2026-11-03. Specific behavior can change by version, offline store, and data source; the book’s Kappa and provider diagrams are architectural examples, not default Feast guarantees.
