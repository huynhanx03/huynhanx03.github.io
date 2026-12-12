---
title: "Choosing How to Run Event Processing: Consumers, FaaS, or Stream Frameworks"
category: "Messaging"
tags: ["event-driven", "stream-processing", "faas", "kafka-streams", "flink", "operations"]
description: "Compare a basic consumer, FaaS, lightweight frameworks, and heavyweight frameworks on the same workload; learn who owns offsets, state, checkpoints, scaling, and operations."
updated: 2026-11-26
translationKey: "messaging/event-processing-frameworks-and-deployment-choices"
draft: false
---

A **data stream** is a way to model data as a dataset with no fixed endpoint: new events keep arriving. “No fixed endpoint” does not mean that a stream must be huge or contain millions of records per second. It means we cannot wait for a final record before beginning useful work.

Three properties help us reason about event streams:

| Property | Meaning | Important limit |
| --- | --- | --- |
| Ordered | Events form a sequence with a before-and-after relationship. | Kafka preserves order within each partition; it does not create one global order across all partitions. Event timestamps can also move backward. |
| Immutable in meaning | Once something happened, we do not rewrite history to pretend it did not; we add a correcting event such as a refund or cancellation. | The physical log can still expire or compact records. Event immutability does not mean Kafka keeps every record forever. |
| Replayable | We can read history again to fix a bug, calculate a new projection, or audit behavior. | Replay is limited to records still retained or separately archived. Reproducing a result also requires compatible data interpretation and logic versions. |

Stream processing is ongoing computation over one or more streams: read events, filter/transform/group/enrich or join them, then emit results. It is a **processing paradigm**, not the name of one particular framework.

| Processing style | Input and cadence | Typical trade-off |
| --- | --- | --- |
| Request–response | One request triggers one computation; the caller waits for a response. | Low latency, usually limited to the data needed for that request. |
| Batch | Input has a boundary; a job runs on a schedule or when enough data is ready. | Efficiently processes a large set, but results may be stale until the next run. |
| Stream processing | Input keeps arriving; the program runs and updates results while sources remain active. | Fresher results than batch, but state, ordering, timestamps, late data, and result corrections need explicit rules. |

Kafka can occupy two different places in this picture. A system may use the broker as a durable event source for an external engine such as Flink or Spark Streaming, or embed the Kafka Streams client library so an application reads, processes, and writes events in its own process. The broker stores and transports records; processors run in the application/runtime. The book ties Kafka Streams’ arrival to Kafka 0.10.0; that is a historical milestone, not a description of today’s API details.

The same stream of clicks can be processed in several ways to count views per advertisement. We could write a consumer that runs as a service, invoke a function whenever a batch arrives, embed a stream-processing library in each application instance, or submit the workload to a dedicated processing cluster. The visible result may be identical, but the owner of read positions, intermediate state, recovery, and runtime capacity changes with each design.

Choosing a framework therefore does not start with “Which tool is more popular?” Start with the workload: are records independent, or must the system keep state by key? Does it join streams, handle late events, restore a large state, or run in parallel beyond the number of input partitions? Then compare what the framework takes over with what the team must still build and operate.

In this note, “lightweight” and “heavyweight” are architectural categories used in *Building Event-Driven Microservices*, not universal product labels. A framework’s deployment model can change between versions. Treat these terms as thinking tools; before choosing a product, verify the version, connector, and runner you intend to use.

## 1. Decide who owns the processing lifecycle

Four common arrangements are worth comparing. A basic consumer receives records and leaves most processing decisions to application code. FaaS lets a platform start a function when a trigger fires. A lightweight framework runs its processing library with application instances, while the broker and group coordination help distribute partitions, retain logs, and recover state. A heavyweight framework runs a dedicated processing runtime or cluster that schedules tasks and manages checkpoints.

The central difference is responsibility. Each layer automates some work but introduces its own contracts and operational needs. A consumer gives direct control while leaving the application to coordinate offsets with side effects. A framework may coordinate state and input progress, but only within the scope supported by the framework, source, and sink.

## 2. Compare the choices with the same workload

Suppose each event has a userId, adId, eventType, and eventTime. The system counts views per advertisement for a dashboard. If every event simply increments an independent counter, processing is nearly stateless. If the system also counts by user, detects an ad-viewing session, joins events to an ad table, or restores after a process failure, it needs state.

Keep this workload fixed while comparing approaches. If both the algorithm and framework change in every example, it is easy to credit the tool for a result that came from a different input requirement. Ask the same questions each time: who reads the partition, who owns the counter, who stores checkpoints or changelogs, and where does processing resume after a failure?

We can draw this workload as a **topology**: source stream → processor nodes → an output stream or table. Each node is a computation such as filter, count, group-by, or join; the edges show where events flow. This is the logical graph of the work. How nodes become tasks, keep state, recover after failure, and scale across machines depends on the runtime or framework. Time also cuts across the topology: a computation may use when an event happened or when the system processed it; a window selects a finite group from an ongoing input. See [event time and watermarks](/en/notes/messaging/event-time-processing-time-and-watermarks/) and [windows, aggregation, and late results](/en/notes/messaging/windows-aggregation-and-late-results/).

## 3. A basic consumer is the clearest starting point

A basic consumer commonly follows a loop: fetch a batch from the broker, process the records, write a result or publish another event, then advance offsets according to a chosen policy. For independent records, little state, and no multi-stream joins, this design is simple, observable, and often sufficient.

The consumer library does not turn the whole application into a stateful processing engine. The team still designs worker management, graceful shutdown, retries, backpressure, progress storage, state recovery, and side-effect coordination. A client library can provide useful primitives; the application still owns the overall behavior.

## 4. An offset only says how far a consumer has read

An offset is a consumer’s position in a partition. It does not prove that the record’s business effect has been durably stored. If the application commits the offset before a database write succeeds and then crashes, the next run may skip the record and lose the update. If the database write succeeds but the process crashes before the commit, the record may be read again and the side effect may repeat.

A basic consumer therefore needs clear boundaries between “record fetched,” “business effect completed,” and “progress recorded.” Coordinating a database transaction with a broker offset depends on the specific infrastructure. A Go client does not automatically provide a checkpoint spanning in-process state and offsets like a stream engine can. See [Consumer Polling and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) and [The Boundaries of Exactly-Once Processing](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).

## 5. FaaS makes one invocation the unit of execution

With FaaS, a platform invokes a function when a trigger fires. The function receives an event or batch, runs within resource and time limits, and then completes or is reclaimed under the platform’s lifecycle policy. A provider may hide much of machine provisioning and invocation scaling, but the application still needs to know which trigger called it, which batch it is processing, and how failures are reported.

Do not treat a warm process as durable business state. An execution environment may be reused depending on the platform, but an application should not rely on the next invocation running in the same process or retaining its local memory. Lifecycle guarantees differ by provider and product.

A cold start may need to start a container, load code, and establish connections, increasing the first processing latency. Reusing a warm environment can reduce initialization work, but it is a latency optimization rather than a state guarantee. If the function is suspended or reclaimed, the application still needs to reconnect and load durable state by design.

## 6. The trigger determines who owns reading

An event-stream listener may let the platform or framework own the consumer, batch records, and invoke the function. A lag-based trigger may invoke a function that creates its own consumer, reads the log, and commits offsets. Scheduled, webhook, and resource-change triggers have different input and progress models. They all invoke a “function,” but they do not assign partition and offset responsibility to the same actor.

Before implementation, answer three questions: who reads the durable source, who owns the offset, and who decides whether a failed batch is retried? If the platform owns reading, understand its retry, ordering, batching, and poison-event contract. If the function reads the stream itself, its code and client must follow the usual consumer responsibilities.

Identify which consumer group represents each independent processing flow. Two functions in one workflow should not accidentally share read progress if each must receive every event; instances that share work, on the other hand, usually coordinate as members of the same group. Group identity is part of the operational contract.

Treat a trigger as a chain with an explicit owner: the broker stores events, a consumer reads them, a function processes a batch, the function reports a result, and only then is progress acknowledged. With an integrated listener, the framework usually owns the consumer and passes a batch to the function. An adapter outside FaaS, such as Kafka Connect in the book’s model, reads from the broker and invokes the function; the adapter still needs the result before deciding whether to commit offsets. With a lag-based trigger, a monitor only wakes the function: the function itself creates a consumer, reads events, and commits offsets. A schedule, webhook, or resource-change trigger says when to run; the application must still identify its data source and where progress is stored.

An input event may carry a key, value, timestamp, partition, and offset; the context may identify the function, stream, and remaining invocation time. This is a conceptual model. Event shape, context fields, and the meaning of a success response vary by framework, broker, and trigger.

## 7. A function retry can repeat a side effect

A function can write successfully to a database and then fail before the platform acknowledges the batch. The next attempt may receive the same event. If the code only increments a counter, sends an email, or creates a payment without duplicate protection, the effect can happen twice. Retries improve the chance that work completes; they do not prove that an external effect happens once.

Give events stable identities, decide which operations must be idempotent, and choose where applied-event markers live. For batch processing, determine whether the platform retries the entire batch or only failed records, and whether the handler can return per-record results. These behaviors belong to the product and trigger, not to the word “serverless.”

The offset acknowledgment point changes the risk as well. If the platform advances offsets when an invocation starts, a later attempt may not receive the event again even if the function fails repeatedly; some triggers move it to a dead-letter queue or discard it according to policy. If offsets advance only after processing completes, an event may be delivered again when the function already performed a side effect but did not acknowledge it. The latter is closer to at-least-once processing, but still needs duplicate protection. Check whether the platform acknowledges per invocation, per batch, or per record.

## 8. Stateful functions still need durable state

A function can keep a counter in memory while processing its current batch. If the counter must survive another invocation, another instance, or a restart, it needs a durable storage contract. That may be a database, state store, broker log, or a product-specific workflow persistence feature.

External state exposes another coordination problem: if state is written but the offset is not committed, a retry must recognize the earlier update; if the offset advances before state is durable, the record may be lost. A FaaS product with durable workflows may checkpoint progress for a long-running process, but that is a product-specific capability, not a default feature of every short-lived invocation.

## 9. Batch size, timeout, and concurrency create tradeoffs

Larger batches spread startup overhead across more records and may increase throughput. But they hold records longer before processing, increase latency and memory use, and can make the retry scope larger if the whole batch is repeated. A short timeout can interrupt long work; a longer timeout can hold resources and delay detection of a stuck handler.

More invocations can process independent events in parallel. When events share a key or ordering requirement, partition by that key and avoid parallel work that reverses business order. For stream input, useful parallelism still depends on partition count and trigger assignment. More functions do not create more partitions.

A synchronous trigger can wait for one function to finish before sending the next, which makes ordering easier to manage but limits concurrency. An asynchronous trigger can run multiple invocations in parallel, so completion order need not match input order. Multi-stream work that requires co-partitioning needs a consistent scheduler or owner so events for one key reach one stateful lane at a time. Repeatedly scaling short-lived invocations can also create rebalances and warm-up delays, depending on how the framework connects invocations to consumer groups.

When a function creates its own consumer, it may commit offsets incrementally as portions of a batch finish. When a framework reads the batch before calling the handler, the handler often cannot update offsets while it is working; one failure may cause the entire batch to run again. If a batch repeatedly misses its deadline, increasing the timeout or reducing the batch size may address the cause. Some triggers also split a failed batch in half and retry each part; that is a product-specific policy, not general FaaS behavior.

## 10. Call a function directly or publish an event?

When function A calls function B directly, the control flow is easy to follow: A waits, receives a result or error, and chooses the next step. In exchange, B’s latency and failure become part of A’s lifecycle; a retry can repeat the call, and A must know B’s contract.

If A publishes an event for B to consume, A can finish after the broker accepts the event while B works on its own schedule. This reduces synchronous coupling but requires explicit correlation, workflow state, timeouts, observability, and handling for late results. A direct call trades tighter coupling for an immediate response; an event trades that immediate response for independence and asynchronous state.

## 11. Operating FaaS is more than writing a handler

A function needs trigger configuration, read/write permissions, batch size, timeout, memory/CPU, retries, concurrency limits, logs, alerts, and a deployment/version strategy. When many small functions form one business process, metadata should identify each function’s bounded context, data owner, and the team responsible when the process stops partway through.

Sharing one function across products can fragment the business flow and make ownership of changes unclear. Versioning lets each product change independently, but also creates work to maintain multiple versions. Start with enough functions to express the responsibility boundaries; split further when there is a concrete reason around ownership, scale, or deployment lifecycle.

When a function owns a consumer connection, decide how it closes the connection and releases its partitions before stopping. For intermittent invocations, a sleeping instance that still owns an assignment can delay reassignment to the next instance. For an almost-continuous workload with reusable warm environments, keeping the connection may reduce startup cost, but it does not make the process a durable state store.

This model fits intermittent or bursty workloads, stateless work, or independent steps when the platform supports them. It is less natural for continuous connections, large hot local state, event-time coordination across streams, or long-running runtimes. Those workloads may still run on FaaS, but platform costs and orchestration complexity belong in the decision.

Options include open-source FaaS running on a container management system, an in-house FaaS service, or a managed cloud platform. Self-hosting can reuse existing infrastructure but makes the team responsible for the runtime; a cloud provider reduces machine management but may tie functions closely to its broker and other services. Retention figures in the book reflect its publication era and are not used here as current limits for AWS, Google Cloud, or Azure.

## 12. Durable functions are a specific capability, not an erasure of differences

Durable workflow features can persist progress, wait for long periods, and resume from checkpoints, making a long-running process look like a function. Before relying on one, read what state is persisted, which steps can be replayed, whether external side effects are replay-safe, and which time and cost limits apply.

Current AWS Lambda documentation distinguishes ordinary invocations from Durable Functions. The ordinary environment has a runtime limit, while durable workflows add persistence, checkpoints, and waits between steps. This illustrates how FaaS evolves by product and date. Do not transfer AWS limits or guarantees to another provider, or equate durable workflows with a general stream-processing engine.

## 13. A heavyweight framework owns a dedicated processing runtime

A heavyweight framework commonly takes a topology or dataflow, divides it into tasks, and runs them on a processing cluster. The cluster may coordinate jobs, schedule tasks on workers, monitor failures, allocate CPU, memory, and disk, and provide framework-specific state and checkpoint mechanisms. The broker still stores and transports events; a separate processing cluster handles distributed execution.

Figure 11-1 makes the roles concrete. A master accepts a topology, plans it, and assigns tasks; executors on worker nodes run those tasks with the node’s CPU, memory, and disk. A job usually lives as long as a service and keeps processing as events arrive. A task manager monitors work and restarts a failed task on an available executor; a standby task manager helps prevent one node failure from stopping every job. The book’s diagrams use ZooKeeper for coordination and master election. That is a historical example, not a requirement that every current framework use ZooKeeper; what matters is a coordination mechanism suited to the framework.

Figure 11-2 traces a job: a client submits a topology to the master, the master turns it into tasks and assigns them to executors, and those tasks connect to the broker to read a stream. The example maps one task to each partition, but that is not a fixed rule. One task may read several partitions; with a queue-shaped source, several tasks may also divide work from the same source. Because this mapping affects ordering, keyed state, and available parallelism, check the semantics of the specific source and framework.

This family grew out of large-scale batch processing such as Hadoop/MapReduce as demand for near-real-time results increased. The book uses Spark, Flink, Storm, Heron, and Beam as examples of different runtime arrangements. Coordination is still needed, but its mechanism depends on the framework and version.

The benefit is one model for long-running transformations, stateful joins, aggregation, windows, and job recovery. The cost is another distributed system for the team to learn and operate: runtime management, upgrades, resource configuration, checkpoint monitoring, and contention between workloads. Many tools began with analytics workloads; long-lived table materialization, joins, and microservice-style state serving vary across them. A cluster does not make the processing code correct; it supplies mechanisms the application must configure and use properly.

Chapter 11 lists common workloads such as ETL, session/window analysis, anomaly detection, stateful aggregation, and stateless processing. These capabilities make frameworks useful for large-scale analysis, but do not automatically make them small business services. Many were designed around a dedicated cluster rather than independent microservice deployment lifecycles. The book also notes that most heavyweight examples of its time ran on the JVM, constraining implementation languages. One separation is to let the framework build transformations or a state view while a service in another language handles the API and business logic.

Support for retaining an entity table, stream-table joins, and table-table joins varies. Some systems support materialization or global windows, but explain these less clearly than time-window aggregation; custom joins or state views may be needed. Before choosing, check the exact version and API: “supports state” does not by itself mean the state is queryable, joinable, or suitable as a service read model.

## 14. Clusters and applications can be deployed in different ways

A cluster may be a managed service, a dedicated cluster, or resources coordinated by a container management platform. An application may keep its driver outside the cluster to coordinate a job, or submit itself to the cluster so the cluster manages both the driver and workers. These choices affect log location, control APIs, job lifetime, access, and diagnosis when a job loses connectivity.

Chapter 11 distinguishes three ways to own the cluster. A managed service reduces machine provisioning and the need for in-house specialists, but usually costs more; how much infrastructure it hides and which features it includes vary by provider. A self-managed cluster offers more control and can fit workloads that need many workers, while leaving operations to the team. The third option uses a container management system (CMS): cluster nodes can run on CMS-provisioned resources, or the CMS can provision resources and run jobs individually. For example, the CMS may add a node to the framework’s resource pool, after which the framework assigns that capacity to jobs. Choosing a managed service, shared cluster, or separate team clusters also changes upgrade, monitoring, and support responsibilities.

Running a cluster on a CMS can reuse logging, monitoring, resource management, and node restart mechanisms from the microservice platform. However, masters or other highly available components may need stable assignments; repeatedly moving them during scaling can create false alarms or disrupt coordination. When the CMS manages each job, jobs can be isolated, use different framework versions, and follow a service deployment workflow. In return, not every framework, CMS, or cluster feature is fully supported; autoscaling and operations may differ from full cluster mode. The mode names and support levels in the book reflect the technology of its publication period, so check current versioned documentation.

The book’s driver/cluster mode names belong to particular frameworks. Do not assume every current framework exposes the same two modes. For the chosen product, verify which process must remain alive for a job to continue, what happens when the coordinator or driver fails, and who restarts or upgrades the job.

In the book’s Spark/Flink driver-mode examples, a driver process outside the worker cluster coordinates the job; workers still execute the workload. Stopping the driver stops the application, so the driver can be managed like a service that deploys or terminates jobs. In cluster mode, the application is submitted to the cluster, which returns an application ID used through its lifecycle API. The deployment pipeline must then communicate directly with the framework API. These are arrangements for the named frameworks, not a universal engine contract.

## 15. A checkpoint ties state to input positions


A useful checkpoint does not snapshot only a counter. It represents operator state and corresponding input positions so that, after recovery, the engine can resume a consistent execution. If it restores a recent counter but reads from a mismatched position, values may be counted twice. If input progress advances too far while state is lost, results may be incomplete.

In the model presented by the book, a checkpoint keeps input partition/offset positions and keyed state for aggregation, joins, or windows in sync. Apache Flink 2.3 documentation describes checkpoints containing operator state and input positions, then restoring the state and replaying records from those positions. Details depend on source connectors, sinks, and configuration; the word “checkpoint” alone does not prove that external side effects are protected.

After restoration, a task must load the state for its assignment before processing new events. If offsets are restored while the state store is incomplete, operators can run against missing state and produce inconsistent results.

Stateful frameworks commonly keep state in memory for fast access and may spill it to disk when memory is scarce or greater durability is needed. Checkpoint copies should live outside worker nodes so that a node failure or replacement does not remove the only recovery copy. Internal state is fast and scales with the engine, but remains exposed to disk/node failures and CMS resource changes. Each framework checkpoints differently; verify what a snapshot contains, where it is stored, and how assignments and partitions are restored.

The book contrasts two execution rhythms. Spark Streaming uses **microbatches**: each batch creates a processing-time tumbling window, around one second in the example; larger batches reduce coordination frequency but delay visible results. Flink can process continuously and take periodic checkpoints as barriers pass through the dataflow, so checkpoint boundaries do not force windows to use the same size. This is the book’s explanatory model; check the framework and version actually deployed for concrete behavior.

## 16. A checkpoint does not make every side effect exactly-once

When output goes to a sink integrated with the framework’s protocol, the framework may provide a guarantee within the documented scope. If an operator calls an external API and the checkpoint then fails, the framework may run the operator again and call the API again. The external sink then needs a compatible transaction or application-level idempotency and deduplication.

Similarly, Kafka Streams integrates Kafka state stores, input offsets, and output topics to support processing guarantees when configured appropriately. That guarantee does not automatically cover an email service or arbitrary database called by the application. Always ask: exactly once for which objects, between which source and destination, with which connector, version, and configuration?

## 17. State recovery can extend the time before useful processing resumes

When a task moves to another machine, its state must be recovered from a checkpoint, changelog, or snapshot. The larger the state and the slower the replay, the longer before the task resumes useful work. If the source retains data for less time than recovery requires, the application may not be able to read enough data to rebuild its result.

Retention, checkpoint interval, state size, and processing speed are connected. A warm replica reduces restoration work but consumes resources; frequent checkpoints reduce replay but add I/O and overhead. Set a recovery objective first and measure a representative workload instead of selecting parameters just because they are defaults.

## 18. Partitions bound parallelism; state makes scaling harder

For partitioned input, each partition is an ordered source and a unit of work. With too few partitions, extra workers do not create more useful lanes. If key skew makes one partition hot, many partitions can still leave one lane as the bottleneck. Key choice therefore affects order, locality, and load balance.

Stateless tasks are usually easier to move. Stateful tasks also need state transferred or restored for the new key/partition assignment. Rescaling may happen live if a framework supports it, or require stopping the job, taking a checkpoint or savepoint, and restarting at a different parallelism. Details such as incremental state movement, shuffle services, or maximum parallelism are framework- and version-specific, not universal rules.

Scaling a job is different from scaling its cluster: more tasks help only when the cluster has CPU, memory, and network capacity to run them. An autoscaler may use lag, latency, or resource utilization; reacting too quickly to small fluctuations can cause repeated rescaling, state movement, and rebalances. The book uses Spark dynamic allocation with an external shuffle service as one example of keeping shuffled data available after an executor stops. That mechanism belongs to that configuration and must be checked against current Spark documentation before use.

When task counts change while a job is running, the framework must redistribute partitions and state while preserving shuffled data that downstream tasks still need. If an upstream executor stops before a consumer has fetched its intermediate data, the downstream stage may lose its shuffle source. An external shuffle service separates this data from executor lifetime; some later Spark versions also retain the executors that produced shuffle files until consumers finish. Both are specific solutions, not an automatic property of “dynamic scaling.”

A more broadly available strategy is restart-based rescaling: pause consumption, checkpoint, stop the job, then start it with a new worker count/parallelism and restore state. This is easier to apply across frameworks but creates downtime. In a stateful pipeline, the smallest partitioned input often limits useful parallelism; adding workers will not improve throughput if the source still has only a few lanes, even when the cluster has spare capacity. Keep a job’s limit distinct from the cluster’s ability to allocate more nodes.

## 19. A session window shows why an engine can help

Suppose we combine views and clicks by userId into an activity session, where a 30-minute gap closes the current session. Each event contains only part of the information. To know whether a session is complete or can still receive events, the processor keeps state by user, the time of the last activity, and the aggregate to emit.

A stream engine may provide keying, windows or sessions, watermarks, state, and recovery through its API. The application must still choose event-time semantics, late-event behavior, when to emit results, how to clear state, and whether to correct earlier output. A framework cannot know whether the business wants to amend an old report or discard a late click unless that contract is defined.

## 20. A lightweight framework runs inside the application process

In the book’s lightweight model, the stream-processing library is embedded in the application, and instances use the broker’s partition coordination. There is no separate processing cluster to manage. The broker supplies input/output logs, group coordination, and may store internal topics for repartitioning or state changelogs.

This reduces the number of clusters to operate and fits workloads naturally attached to a service. But “lightweight” does not mean state, rebalances, or recovery disappear. They are built on broker facilities and application lifecycle. When an instance leaves a group, its partitions and associated state still need to move or be restored.

*Kafka: The Definitive Guide* calls independent handling of each record **single-event processing**: filter unwanted events, branch high-priority events to a separate topic, or change a representation such as JSON to Avro. Figure 14-3 shows an input log passing through a branch to output topics. Because each result depends only on the current record, the application does not need keyed aggregate state; replacing an instance is simpler than recovering a stateful pipeline. Offsets, retries, external side effects, and sink idempotency still need handling.

## 21. Repartitioning routes events to the same processing lane

A grouping or join may require all records with the same key to reach one processing lane. If the input is partitioned by a different key, the framework can write records to an internal stream repartitioned by the required key. Downstream tasks read the new partitions to process same-key events together.

This shuffle adds reads, writes, serialization, storage, and latency. In exchange, downstream operators can see the records needed to compute state by key. Inspect the topology to identify which operation creates a repartition boundary and whether the key matches the business question. Adding workers cannot fix a bad key choice or an overly hot key.

Figure 14-5 in the book shows repartitioning as a phase in a multi-step computation. Each partition first calculates daily gain or loss per stock symbol; small summaries go to a one-partition intermediate topic, where one task selects the global top 10. The shuffle carries reduced summaries instead of the full trade log. A one-partition topic simplifies the global step but caps its parallelism, so it makes sense only after the data has been reduced enough.

## 22. A changelog provides a recovery path for local state

A lightweight framework can keep state near a task for fast access while writing state changes to a broker-backed changelog. If the task moves or local disk is lost, a new instance rebuilds state by replaying the changelog before continuing with new input. Local state supports fast access; the changelog supports recovery and migration.

The costs remain: restoration can take time, changelogs use disk and bandwidth, and state schemas need compatibility across deployments. State restoration must also match the current partition assignment. Do not delete an internal topic or local state based on guesswork; doing so may force a long rebuild or break a recovery path the runtime depends on.

## 23. A hot standby trades resources for recovery time

Some frameworks maintain a non-active copy of state on another instance. If the active task fails, a nearly caught-up copy may reduce how much changelog must be replayed. Kafka Streams 4.4 documentation describes standby replicas as state copies that can reduce failover latency; they require additional instances, CPU, memory/disk, and replication traffic.

“Hot standby” does not mean instant failover in every failure. The copy must be current enough, a suitable instance must be healthy, and assignment must complete. Measure actual recovery time, include the cost of replicated state, and consider failure domains: placing active and standby copies in the same rack or host may erase the benefit when that domain fails.

## 24. A stream-table join must distinguish updates from deletes

A click stream can be enriched with an ad table: look up an adId, attach its name and type, then publish the enriched click. The table is commonly represented as state by key, while a stream represents events over time. The result depends on key and partition alignment, join type, table update timing, and framework semantics.

On a Kafka compacted topic, a record with a null value is commonly used as a tombstone to indicate deletion, but its precise meaning and retention depend on topic configuration and API. Do not treat a tombstone as an ad object with empty fields and then dereference it. Handle deletion explicitly and consult the current framework documentation for join semantics.

A fuller pattern can start with a session stream, turn each view-click pair into a conversion by adId, aggregate conversion totals into a materialized table, and then join that table with an ad-entity table to publish enriched records. Key changes and grouping may require an internal repartition stream so conversion and entity records for one adId reach the same partition before the join. A full outer join can represent both an ad with no conversions yet and a conversion that arrives before its ad entity. Output updates and deletions still depend on the framework and join type.

One code example in the book checks whether “sum is non-null OR ad is non-null,” then reads both values. That OR condition is unsafe when either side is null. A joiner should handle the case where both sides exist, either side is missing, or a tombstone arrives as separate branches; then verify behavior against the actual API and version rather than copying the illustration.

## 25. Lightweight does not mean lightweight in every dimension

A lightweight framework removes a separate processing cluster, but still requires operating the broker, internal topics, schemas, state recovery, consumer groups, memory, and rolling deployments. When a stateful task rebalances, changelog restoration can increase service lag. If instances scale up and down often, state movement and warm-up can consume much of the processing time.

A heavyweight framework adds a cluster and its operational surface, but may fit many jobs that need stateful windows or a dedicated processing runtime. For multiple teams, separate clusters can provide isolation, while namespaces and quotas share one cluster. Separate clusters add systems and coordination costs; on a shared cluster, a new job replaying from the beginning may consume free capacity and leave running jobs unable to scale, causing SLO misses. Set priorities, preserve spare capacity, limit scaling rates, and define per-team quotas. Quotas protect workloads but can fragment capacity, so resource allocation is part of multitenancy design, not just infrastructure configuration. Compare the total cost across broker, cluster, on-call effort, recovery time, latency, language support, observability, and upgrade risk; component count alone does not measure complexity.

Heavyweight frameworks often have JVM roots, with Java and Scala common; Python and SQL may be convenient for analysis, but available operations and syntax differ. Declarative languages reduce the effort of learning a framework-specific API, but do not guarantee that a runner supports every operation. Include the operating team in framework selection: who monitors the cluster, allocates resources, handles incidents, upgrades it, and assigns costs? A powerful engine without the operational capacity or APIs/connectors it needs may make the system less dependable.

## 26. Beam is a programming model; a runner executes it

Apache Beam separates a pipeline programming API from the runner that executes that pipeline on an engine. This allows some processing to be expressed through a common model, but it does not mean every runner supports every capability or provides identical performance and semantics. Beam maintains a capability matrix for comparing runners and features.

When using a cross-platform abstraction, check three layers: what the API lets you express, which features the runner implements, and which guarantees the connector/source/sink actually provides. Portability helps when there is a real reason to move runtimes. If the team uses only one engine, an extra abstraction can make semantics harder to diagnose without enough value in return.

## 27. A JVM framework does not transfer its guarantees to a Go consumer

Kafka Streams and many APIs in the book are JVM-based. A Go service using a Kafka client can read and write records, but it does not automatically gain a state store, changelog restoration, session-window engine, coordinated multi-operator checkpoints, or atomic commit semantics from another framework.

Java and Scala are common in this family. Some frameworks also expose Python or SQL APIs, but the available operations and syntax differ.

For Go, the team can build those pieces, choose a framework with the required support, or let a separate stream engine handle stateful processing and communicate through topics or APIs. That is an architectural choice with costs. Write down what the client library provides, what the application guarantees itself, and what belongs to another runtime.

## 28. Worked example: count clicks and enrich advertisements

The input has four events: c1=(u7, ad3, view, 10:00), c2=(u8, ad3, click, 10:01), c3=(u7, ad3, click, 10:02), and c4=(u7, ad3, view, 10:03). An ad table maps ad3 to (Name A, banner). The initial requirement is total views/clicks per ad and clicks per user in a session window.

With a 30-minute session gap, u7’s events are in the same session. The 10:00 view has a later click at 10:02, so it creates one conversion for ad3; the 10:03 view has no later click in this input. The u8 click has no earlier view in u8’s session. The conversion table therefore contains ad3 with a total of 1. After joining the entity table, the output can contain ad3 with the name “Name A” and type “banner.” This is a trace under the stated assumptions, not output from a framework that was run.

With a basic consumer, the code reads partitions, updates durable counters by key, stores progress, and emits aggregates. The application owns coordination between state and offsets. With FaaS, a trigger may send a batch to a function; if the function only increments an external counter, retries must be deduplicated. With a lightweight framework, operators may group by ad/user, use changelog-backed local state, and run inside the application. With a heavyweight framework, a topology may run on a cluster and checkpoint operator state with input positions under the engine’s semantics.

In every design, ad3 must reach the same state partition for ad-level counts, and events for u7 must reach the same state for user-level counts. If input is partitioned by userId but the next operation needs adId, repartitioning or shuffling may be needed. The session also needs event-time rules, a 30-minute gap, late-event behavior, and an output policy. The tool provides execution mechanisms; it does not choose the business definition.

## 29. If the requirement changes to “charge once per click”

If the output is a rebuildable dashboard, the system may accept a retry and recompute from the log, provided the rebuild procedure and acceptable staleness are clear. If each click creates an irreversible charge, the pipeline needs an idempotency key or an end-to-end transaction with the sink; an internal checkpoint is not enough when the payment system is outside that protocol.

This change affects tool selection. Check sink integration, transaction support, deduplication storage, timeout recovery, and reconciliation. “The heavyweight framework has exactly-once” is not enough if the payment API does not participate in that guarantee. The guarantee must be established along the entire path from input to the side effect that must not repeat.

## 30. A failure trace locates the real boundary

| Moment | Application-managed consumer | Framework with state/checkpoints |
| --- | --- | --- |
| Read event c1 | The record is in memory | The record belongs to a task/operator |
| Write side effect | Database stores the counter | The sink/operator performs the output |
| Process dies before progress is saved | c1 may be read again; the database needs deduplication | The engine restores a checkpoint; output outside the engine still needs its own contract |
| Restart | The app restores state and chooses an offset | The runtime restores state/input from a checkpoint or changelog, then resumes |

This table does not claim that a framework is always safer. It shows that a framework may coordinate some progress and state that a hand-written consumer must coordinate itself. Effects outside the framework’s transaction scope can still repeat or be lost if the sink lacks the required mechanism.

## 31. Choose according to state and operational capacity

Start with the operation: are records independent, or do they need keyed state, windows, joins, or timers? Then ask how far data must recover, whether partition count and key distribution provide enough parallelism, whether outputs have non-repeatable side effects, and who will operate the new runtime.

A basic consumer often fits narrow logic, little state, and a team that wants direct control. FaaS fits well-bounded triggers or batches when work does not need a continuously running process and retries can be made safe. A lightweight framework fits stateful stream processing tied to an application lifecycle when the team accepts operating broker-backed state. A heavyweight framework is worth considering for rich stateful topologies, a dedicated runtime, or many jobs sharing processing capabilities. These are starting points, not product-selection laws.

Within a category, compare documentation, community, support, adoption, team skills, and the APIs the product actually exposes. A feature-rich framework without operators who can run it, or without support for the required sink, may be a worse choice than a simpler tool the team already knows.

## 32. A checklist before choosing

- Who reads the source, and who owns offsets or checkpoints?
- Where does state live, and how is it updated consistently with input progress?
- What happens if a side effect completes but input acknowledgment does not?
- Does a retry repeat the whole batch or only individual events, and where is per-key order preserved?
- Is parallelism limited by partitions, key skew, concurrency, or quotas?
- How much I/O, storage, and recovery time do repartitioning and state restoration add?
- Are session/window/join/event-time semantics required, and which capabilities does the chosen runner/connector support?
- Who deploys, monitors, upgrades, backs up, and repairs the cluster or durable workflow?
- Which source, state, and sink are covered by “exactly-once,” for which version and configuration?

## 33. Check your understanding: state is updated again after a retry

A function times out and is invoked again. The first attempt incremented a database counter but did not acknowledge the batch; the second receives the same event and increments it again. Will a longer timeout fix the problem?

No. A timeout changes the time limit; it does not make the side effect and progress update one transaction. Use a stable event or operation ID with an idempotent operation, or a transaction protocol that covers state and input acknowledgment. If the platform persists workflow state, still determine whether replay can call the database again and where idempotency is enforced.

## 34. Read the Word Count topology as a complete program

Kafka Streams offers two levels for building a topology. The Streams DSL describes familiar steps such as filtering, changing keys, grouping, and aggregating. The Processor API lets us write processors and connect state stores at a lower level when the DSL is not expressive enough. The processing pattern may carry to another framework, while its code uses a specific API. `StreamsBuilder` constructs the topology graph before it runs; `KafkaStreams` creates and manages its execution. In short, the builder describes the work and the runtime performs it.

Trace Word Count from beginning to end: read a sentence topic; normalize and split words; choose each word as the key; discard words that should not be counted; group by key; count into a state store; emit updated values to an output topic. These transformations form a dataflow; they are not one function call that processes the entire topic. State lets the result remain after the current record passes. The meaning of the count and how a consumer should read updates are explained in [windows and aggregation](/en/notes/messaging/windows-aggregation-and-late-results/).

`application.id` names a logical Kafka Streams application: instances of the same application share an identity for coordination, consumer-group progress, and internal resources; an independent application needs a different ID. `bootstrap.servers` identifies where to begin connecting to Kafka. SerDes define how keys and values cross topic, repartition, and state-store boundaries. If a data type does not match the default SerDes, configure the right SerDes explicitly at the relevant boundary. A wrong ID can make two runs contend for progress or create state different from what we intended; a wrong SerDe can prevent a topology from reading data even when its counting logic is correct.

Each instance runs one or more stream threads, while partitions bound how many tasks can run in parallel. Adding instances does not create partitions or automatically split a hot key; it helps only when partitions/tasks remain available to assign. The book stresses that several processes of the same application can run on a development machine; they coordinate through Kafka and form a processing cluster without installing a separate YARN/Mesos cluster just to run the framework. Production still needs Kafka and the application processes to be operated. “Lightweight” deployment means the library runs inside the application process and Kafka supports coordination, not that the application has no configuration or operations. The demo calls `start()`, sleeps for a while, and calls `close()` to illustrate execution; a real program must keep the runtime alive according to the service lifecycle and close it gracefully during shutdown.

The book’s code uses Kafka Streams 2.8-era APIs. The builder–topology–runtime structure and the role of the application ID remain useful models, but check the exact API, default SerDes, internal-topic names, and shutdown configuration against the version you deploy.

## 35. A topology passes through a logical model, a physical plan, and execution

Figure 14-10 shows that Word Count is more than a chain of DSL calls. The input topic passes through splitting, changing each word into a key, and filtering `the`. `groupByKey()` must bring the same key to the same task; in this example, that creates a repartition topic. The `Count` operator then reads and updates local state before writing results to the output topic. Processors are the graph nodes that perform operations; sources and sinks read from and write to Kafka. A repartition topic is a real data boundary with network, disk, and serialization costs.

Kafka Streams runs a topology in three steps. We declare KStream/KTable objects and DSL operations to form a logical model; `StreamsBuilder.build(...)` turns it into a physical topology; `KafkaStreams.start()` executes that topology, consuming input and producing output. Separating the steps explains why optimization happens after the logical graph exists but before runtime begins.

Kafka Streams can optimize some topologies, for example by reusing a source topic or merging repartition topics when conditions allow. The book sets `topology.optimization` to `OPTIMIZE` and must pass the same `Properties` to `StreamsBuilder.build(properties)`; setting the runtime config alone is insufficient. After enabling optimization, compare the built topology, Kafka write volume, and execution time, and check that business results remain identical. Kafka 4.4 documentation recommends listing specific optimizations in production so a library upgrade does not unexpectedly change the topology.

## 36. Partitions bound the task count; threads and instances place that work

Kafka Streams turns a topology into tasks associated with input partitions. A task reads its assigned partitions and runs every applicable processing step for their records; tasks can make progress independently. Multiple stream threads in one instance, or multiple instances on different machines, let several tasks run at once. But adding a thread does not split one hot task: partition count and key distribution bound parallelism. If there are more instances than tasks, the extra instances may sit idle while remaining available to take over after a failure.

A join between two streams requires each task to see the corresponding partitions from both inputs. Kafka Streams requires compatible partition counts and partitioning by the join key; otherwise the same `userId` can land on different tasks and never meet. This is a data-placement condition, not just a tuning choice. Check co-partitioning before scaling instances; more processes cannot repair a topology that distributes keys incorrectly.

## 37. Repartitioning creates a new boundary inside the topology

The ClickStream input is initially distributed by `userId`. If we want statistics by ZIP code, `groupBy` changes the key and Kafka Streams must route each record to a new partitioning by ZIP code. The framework writes the rekeyed records to a repartition topic; a later set of tasks reads that topic and continues the aggregation. Figure 14-13 shows the topology split into two subtopologies around this topic.

The intermediate topic adds I/O, serialization, storage, and latency, but it also separates the schedules of the two task groups. The first can keep writing at its own rate while the second reads and processes independently. They still have a data dependency—the first group’s output is the second group’s input—but they do not share state or call one another directly. Inspect the topology to find which key changes create real boundaries and estimate the data volume that crosses them.

## 38. Stream processing fills the gap between batch and request/response

With batch processing, a change in a source system may wait until the next run; request/response requires an answer tied to the current request. Stream processing fits when several systems need an update within seconds or minutes, but the application does not need a synchronous response within milliseconds. It sits between “wait for the batch” and “answer immediately in the request.”

The hotel example shows how stream processing can connect steps that would otherwise sit in separate systems. After a reservation, the chain needs to update its hotels and reception desk soon enough to recognize a loyal guest, confirm the booking, charge the card, send a receipt, and answer questions. The goal is to finish these updates within minutes instead of waiting for the next batch; this is still an asynchronous flow, not a promise that every step completes instantly or in one transaction.

## 39. Use cases show where latency has value

For IoT devices, sensor data can reveal a need for maintenance before equipment fails: a switch starts dropping packets, a factory machine needs more force to tighten screws, or a cable box restarts more often. The system aggregates and compares events at scale; a detected pattern should lead to an operational action such as an alert or inspection request. Each device and industry has its own signals, so this describes a class of problem rather than prescribing one general algorithm.

Fraud detection also looks for patterns in an event stream, but delay determines the value of a result. If an unusual transaction is detected before approval, the system may still stop or review it; after several days, cleanup is harder. In cybersecurity, malware inside an organization may periodically beacon out for commands. Comparing destination addresses and connection timing with normal behavior can reveal an unusual pattern sooner. Stream processing gets the data to detection in time; decision rules, false-positive tolerance, and response actions remain application contracts.

These examples do not share one latency requirement: a reservation needs several systems to see an update within minutes, IoT needs to reveal a trend before equipment fails, and fraud detection may need to act before a transaction is approved. Start with the point when a result is still useful, then identify the state to retain, the data to join, and the actions that may be repeated.

## 40. Choose a framework by workload shape and operational capacity

| Workload shape | First question | What to evaluate |
| --- | --- | --- |
| Ingestion and light transformation | Do you only need to move data between systems, change its format, or apply simple filters? | A connector system such as Kafka Connect may be enough; do not operate a stream engine without a need for state or complex logic. |
| Very low-latency action | Must the system answer synchronously inside a request? | Request/response is often a better fit. If you still use streams, evaluate event-by-event processing and the needed latency instead of assuming microbatches will meet it. |
| Asynchronous microservices | Does a service need change events, local state, or a materialized view? | Check message-bus/CDC integration, local stores, state updates, and recovery after failure. |
| Near-real-time analytics | Do you need aggregations, windows, joins, or multidimensional queries? | Evaluate APIs for custom aggregation, windows, and joins, as well as state, shuffle, and restore costs. |

After matching the workload, evaluate deployment, observability, debugging, scaling, and replay; development speed through the APIs; how much difficult work such as recovery the framework handles; and the quality of its documentation, community, connectors, and version support. A feature checklist is not enough: an abstraction is useful when it makes hard work easier while keeping failure boundaries and costs visible to the team.

## 41. Keep development close to the production environment

The opening of Appendix A notes that Kafka runs on the JVM, while performance and bugs can still depend on the operating system. The older guide recommends Linux or a virtual machine resembling production when developing on another desktop OS. Treat this as an environment-parity principle, not a current support matrix: verify installation and recommended OS against the Kafka, Java, and platform versions in use. The book begins Windows installation on this same page and continues setup on the following pages; the note keeps the environment-parity principle without copying publication-era installation steps.

## In summary: choose by responsibility boundaries, not labels

Consumers, FaaS, lightweight frameworks, and heavyweight frameworks can process the same data while placing offsets, state, scheduling, and recovery in different places. For stateless work, an engine may not be worth the extra runtime. When large state, joins, and recovery are central, rebuilding every primitive by hand may cost more than using a dedicated engine.

Choose after tracing one event through both the normal path and a failure: what data is stored, what progress is acknowledged, what state must be restored, and which side effects may repeat? Then the tool’s name becomes useful because we know which responsibilities it takes on and which remain in the application.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 9, PDF pp.169–186: FaaS, triggers, function ownership, state, termination, tuning, and scaling.
- *Building Event-Driven Microservices*, Chapter 11, PDF pp.195–216: heavyweight processing clusters, deployment modes, checkpoints, rescaling, failures, multitenancy, and the session-window example.
- *Building Event-Driven Microservices*, Chapter 12, PDF pp.217–228: lightweight processing, repartitioning, local state, changelogs, hot replicas, Kafka Streams/Samza, and stream-table-table enrichment.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, physical PDF pp.596–603: unbounded event streams, request–response/batch/stream processing, source–processor–sink topology, and the introduction to time and windows. Book examples describe Kafka Streams 2.8-era behavior; current Kafka Streams concepts and architecture are checked separately.
- *Kafka: The Definitive Guide*, 2nd edition, Appendix A, physical PDF p.658: the principle of keeping development close to production; Windows and macOS installation steps are publication-era guidance.
- [Apache Kafka 4.4: Architecture](https://kafka.apache.org/44/streams/architecture/), [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [Running Streams Applications](https://kafka.apache.org/44/streams/developer-guide/running-app/), and [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): tasks/partitions, local state, changelog recovery, scaling, standby replicas, and tombstone/join behavior. Checked against Kafka 4.4 documentation on 2026-11-02; Kafka Streams semantics are not generalized to other clients.
- [Apache Flink 2.3: Stateful Stream Processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/) and [Checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/fault-tolerance/checkpointing/): checkpoints, input positions, operator state, recovery, and source/sink conditions.
- [Apache Beam: Basics of the Beam model](https://beam.apache.org/documentation/basics/): distinguishes SDK, pipeline, and runner; capabilities depend on the runner.
- [AWS Lambda: execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html): one provider’s example of ordinary invocation limits and durable functions; not a general rule for every FaaS product.
- Events c1–c4, the ad table, counters, failure trace, and selection criteria are teaching examples. No consumer, function, cluster, workflow, or benchmark was run.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.614–619, Figures 14-3–14-5: single-event map/filter/branch, local keyed state, and multiphase repartition/top-10. R0612 routes recovery mechanics to W196 and aggregation economics to W205.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.629–632: the Streams DSL and Processor API, topology construction with `StreamsBuilder`, execution through `KafkaStreams`, Word Count configuration, application ID, SerDes, key processing, and application startup/shutdown; pp.633–635 introduce stock statistics and a custom SerDe.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.641–642, Figure 14-10: a Word Count topology with sources/operators/sinks, local state and a repartition topic; the distinction between logical topology, physical topology, and execution; optimization is applied while the builder creates the physical topology.
- [Kafka Streams 4.4 Interactive Queries](https://kafka.apache.org/44/streams/developer-guide/interactive-queries/) and [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): DSL topologies, stateful operations, and exposing results; checked on 2026-11-15. The book examples use Kafka Streams 2.8-era APIs.
- [Kafka Streams 4.4 configuration: `topology.optimization`](https://kafka.apache.org/44/streams/developer-guide/config-streams/): the config must be passed to `StreamsBuilder.build(Properties)`; production should name specific optimizations; checked on 2026-11-15.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.644–649, Figures 14-11–14-13: partitions provide the basis for task parallelism; joins require co-partitioned inputs; changing a key creates a repartition topic and divides a topology into subtopologies. R0644 reads the scaling continuation; p652 is the use-case boundary.
- [Kafka Streams 4.4 Architecture](https://kafka.apache.org/44/streams/architecture/) and [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): tasks/partitions, thread/instance assignment, and join co-partitioning; checked on 2026-11-15.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.651–655: the hotel reservation example, IoT predictive maintenance, fraud/anomaly detection, workload categories for choosing a processing framework, and cross-cutting operability/API/community criteria. The use cases illustrate different latency and state needs; they are not runtime guarantees.
- *Kafka: The Definitive Guide*, 2nd edition, Appendix A, PDF p.658: the book-era note about JVM portability, Linux optimization, and matching development/test environments to production. Windows setup also begins on p.658; verify current OS and Java support instead of copying old installation steps.
