---
title: "Organizing data flows and orchestration"
category: "Messaging"
tags: ["messaging", "data-pipelines", "orchestration", "fan-in", "fan-out"]
description: "Design task order, parallel branches, joins, and pipeline concurrency; trace retries and define when complete or partial data can be published."
updated: 2026-11-04
translationKey: "messaging/data-flow-sequence-fan-in-fan-out-and-orchestration"
draft: false
---

A daily revenue report needs data from orders, payments, and refunds. Three teams produce those datasets at different times, and one source may arrive late or need to be rerun. If we connect jobs only through a clock schedule, the report may start before one source is complete. If we put all processing in one job, a failure may force us to recompute work that already succeeded. If every branch runs concurrently without an output contract, a consumer may read a new table that has only been partly written.

This note shows how to design that flow as a dependency graph with explicit conditions: which step must run first, which branches are independent, when they may join, and how many runs may overlap. **Orchestration** means scheduling, ordering, and coordinating steps; **processing** means the work that reads, transforms, or writes data. An orchestrator can know that task A must finish before task B. It cannot, by itself, know whether a file contains all the business data it should.

The note [Loading data: full loads, incremental loads, and readiness](/en/notes/messaging/data-ingestion-full-incremental-and-readiness/) introduces readiness and signals to consumers. When retrying might write the same output again, use the principles in [Idempotency in data writes and updates](/en/notes/messaging/pipeline-idempotency-updates-and-immutable-data/). This note focuses on connecting those steps into a flow that people can understand, recover, and scale.

## 1. A pipeline is a dependency graph of work

Imagine a pipeline with tasks A, B, and C. If B needs A's output, draw A → B. If C needs both A and B, draw A → C and B → C. The graph describes dependencies: C must not start until the condition on its upstream tasks is satisfied. It does not necessarily mean that tasks run on the same machine, in the same process, or under the same team.

In a pipeline, a task is often a scheduler-visible unit that can be scheduled, retried, and tracked independently. A task may contain many processing operations. Conversely, a sequence of operations may stay inside one job if they must commit together or depend on local state. When drawing the graph, distinguish two layers:

- **The orchestration graph**: tasks or pipelines, their order, branches, and trigger conditions.
- **The processing flow**: reads, transformations, joins, writes, and state updates inside a job.

The boundaries between these layers may differ. An edge in the scheduler graph does not create a transaction between two tasks; a successful task does not prove that its output dataset is ready to publish.

## 2. Choose where to express the order

We can express sequence in orchestration or inside processing. For example, checking for an input file and loading it into a table can be two separate tasks or two steps in one program. Both express the same logical order, but they differ in retry, visibility, and operations.

Make steps separate tasks when we need to see or rerun them independently, or when the orchestrator has a useful built-in abstraction such as a SQL or API task. Keep operations in one task or job when they must commit together, depend on in-process state, or would become so fragmented that the scheduler has too much coordination work.

If a task name has to list many responsibilities, it may be doing too much. But turning every transformation into a task is not good either: scheduling time, metadata, and graph complexity all increase. Useful boundaries often line up with an independently recoverable point, an expensive computation, or a clear responsibility boundary.

The book suggests three questions: **Will the split make ownership and task names clearer? Will it make maintenance, backfills, and retries easier? Does the tool already provide a suitable task abstraction?** For example, if one job calls ten paid APIs to check readiness and then loads data, a load failure may cause a retry to call all those APIs again even though readiness has not changed. Separate tasks may avoid that repeated work, but they add task state, metadata, and a dependency to operate.

Figure 6-1 contrasts two ways to place the same sequence: two orchestration tasks, `Readiness Marker → Full Loader`, versus both operations inside one processing task. The figure shows where the boundary sits; it does not say that two tasks share a transaction or that their data is automatically safe to publish.

Orchestration is also different from a **cron** schedule. Cron can start a job at a time; orchestration can also represent which step waits for another and how branches proceed. For one isolated job with no dependencies, cron may still be the simpler choice instead of adding an orchestrator.

## 3. Local Sequencer: split a flow into recoverable steps

The **Local Sequencer** orders steps within one pipeline or job. Suppose a job performs three actions: wait for a dataset, load it into an internal table, then refresh a view for users. Because loading needs the dataset, the order is `readiness → load → expose`.

The book names the first two steps **Readiness Marker → Full Loader**: the marker signals that the input is ready, and the loader then reads and loads it. They can be separate tasks or operations inside one processing job. In Airflow, `readiness >> load` declares an upstream/downstream dependency; under the usual rule that waits for upstream success, `load` waits for `readiness` to finish successfully. This syntax records a dependency. It does not inspect whether a file, partition, or manifest contains all the required data; that belongs to the readiness logic and data contract.

At the processing layer, as in PySpark, a dependency can be expressed through values: each transformation receives the DataFrame produced by the previous step, and the final result reaches a write operation. No separate task-chaining operator is needed, but the data's input/output relationship still determines the order. The book's code panel is clipped, so this note preserves the principle without recreating the sample.

The book’s Amazon EMR example also sequences steps, but sets `ActionOnFailure=TERMINATE_CLUSTER` for one step. The purpose is to avoid a later step publishing partial data while the overall job appears successful. That is a specific policy for step failure, not the general meaning of a dependency arrow. The current EMR API also offers `CANCEL_AND_WAIT` and `CONTINUE`; some choices are invalid or behave differently when `StepConcurrencyLevel` is greater than 1. Read both the ordering and the tool’s failure response separately.

Splitting steps only helps when each boundary gives us a genuinely independent recovery option. If the loader fails, we need to know whether the earlier readiness result is still valid. The next section chooses the retry boundary from that condition; the scheduler cannot guarantee that a source has not changed after readiness was emitted.

## 4. Task boundaries determine retry granularity

A task that is too large may force us to recompute many successful steps. A task that is too small makes the graph long, increases orchestration overhead, and can make it harder to read. To choose granularity, ask: “If this step fails, what work should run again?” and “Which operations must succeed together?”

Useful candidates for boundaries include:

- An expensive source operation, such as calling many external APIs.
- An intermediate result that is costly to create and can be reused. Persisting a clearly versioned snapshot lets a retry resume downstream without repeating the expensive computation; in return, the system pays storage cost and must manage the snapshot’s lifetime.
- A data unit that can be backfilled on its own, such as a partition or a day.
- An ownership boundary between a producer and consumer.
- A step that needs different resources, such as CPU-heavy versus memory-heavy compute.

Also ask **which successful tasks should remain complete if the current step fails?** If a `Readiness Marker` confirmed the correct batch and the source is immutable, we can keep the marker successful and retry the `Full Loader`; rerunning the marker adds no new information. This is an important assumption: the chapter's endnote says to run the `Readiness Marker` again if the producer can remove the dataset. If the source can change later, readiness must be tied to a specific version or manifest, or checked again before loading. This restart boundary is different from splitting tasks merely to make the graph look cleaner.

Operations that must commit together generally belong in one transaction. The book illustrates this with a **Dynamic Late Data Integrator** that both integrates late-arriving data and updates the last-processed version in a state table. If the version advances before the output is durable, a later run may skip data that was never integrated; if the output is written but the version is not updated, a retry may integrate it twice. When both changes are in one database, a transaction can commit them together. Across multiple systems, use an equivalent durable recovery protocol; an arrow between two tasks does not create atomicity.

## 5. Isolated Sequencer: connect independent pipelines

The **Isolated Sequencer** describes a dependency between pipelines that are separate in deployment or ownership. For example, a platform team cleans and publishes a device table; an analytics team uses it to build a report. The two pipelines do not have to become one large DAG just because the consumer needs the producer's data.

The same principle applies when one team prepares data for a dashboard while a visualization team owns the dashboard itself: the provider delivers a cleaned dataset, and the consumer owns its transformations and schedule. A producer–consumer boundary lets both teams deploy independently, provided they communicate the data contract and breaking changes.

We can draw the boundary around producer and consumer roles or team ownership. If combining both responsibilities makes the graph hard to understand, or one team has to deploy changes on behalf of another, separate pipelines can clarify ownership. If one team owns both small pieces of work, a single pipeline may be easier to operate.

Separating pipelines does not remove their dependency. It moves that dependency into a contract between the teams: which dataset is delivered, which version is ready, who communicates breaking changes, and what the consumer does when the data is late.

## 6. Trigger from data or call the other side's task?

There are two common ways to connect independent pipelines.

| Connection | Mechanism | Advantage | Cost or risk |
| --- | --- | --- | --- |
| Data-based | The producer publishes a dataset and readiness marker; the consumer waits for the exact dataset, partition, or version | Less dependent on task names; the consumer can choose when to run | Requires a precise marker contract and handling for missing, repeated, or stale markers |
| Task-based | The producer directly calls or triggers a consumer task or pipeline | Useful when there is no shared dataset, such as when the consumer must send a notification | Tightly coupled to task names and schedules; changing or removing a task can break the chain |

Figure 6-2 shows the two connection paths. With a data-based trigger, the consumer pipeline waits for a signal and then reads the published dataset. With a task-based trigger, the provider calls a consumer task. That approach fits a downstream action such as sending a notification, even when the consumer does not read the dataset the provider just wrote.

**A data-based Airflow example.** Example 6-4 uses `FileSensor` to wait for an input file. The sensor can confirm that a matching path has appeared, but that does not prove the file has finished writing, the partition is closed, or its contents are valid. With a directory, the current `FileSensor` can succeed when it finds a file. Readiness should therefore rely on a manifest or marker published last, together with the batch/version and validation rules the consumer needs. A fixed path may be overwritten, while a stale marker may point the consumer at the wrong version.

Modern Airflow also supports scheduling by **Asset**: a producer task declares an output asset; when the task completes successfully, Airflow records an event and can schedule a consumer DAG. If the consumer requires several assets, the default schedule waits until each asset has been updated at least once since the consumer's previous run. This event remains an orchestration signal: Airflow does not inspect file bytes to prove the data is complete. The contract must still identify the completed batch/version and explain how the consumer finds the right data. Airflow 3 renamed the older `Dataset` term to `Asset`.

**A task-based Airflow example.** Example 6-5 connects an `ExternalTaskMarker` in the provider DAG with an `ExternalTaskSensor` in the consumer DAG. The sensor waits for a specific DAG/task for the corresponding logical date; by default, it waits for success. We can configure failed or skipped states so the sensor handles them immediately. Without a configured failed state, a provider failure can leave the consumer waiting until timeout. This pattern creates an explicit dependency on DAG/task names and on how the two schedules map logical dates.

The book describes the marker as automating backfills. The current API has a narrower behavior: `ExternalTaskMarker` lets Airflow follow the dependency and clear downstream tasks when an operator selects **Recursive** while clearing a task. The marker does not repair data, start a backfill by itself, or guarantee that both DAGs use matching time logic. It supports coordinated clearing; the data contract and logical-date mapping still need their own design.

A good data marker identifies the dataset, partition, batch/version, completed-write state, and the objects consumers may read. If the producer publishes the marker before finishing the write, the consumer can follow the schedule correctly and still read incomplete data. If the producer overwrites one fixed path, an old marker can direct the consumer to the wrong version. A task trigger, in turn, couples the consumer to the provider's structure: renaming or removing the target task can break the call. The two pipelines therefore still need an input/output contract and notice of breaking changes, whether they connect through data or tasks.

Ideally, the two pipelines run at compatible frequencies. If their schedules differ, the provider may need to skip its trigger on some runs; alternatively, the consumer may follow the provider's schedule but process only when the data condition is met. Both choices add conditions and make backfills and operations more complex. Security policy may also block a sensor connection between teams. In that case, another sensor cannot replace access rights, clear ownership, or a communication process.

Data lineage helps show which pipelines produce and consume which datasets. It supports impact analysis and data investigation; the lineage graph itself does not wait for tasks, verify readiness, or orchestrate a run. It adds a data view to the orchestration graph, but does not replace dependencies or a readiness contract.

## 7. Fan-in: several branches must join

**Fan-in** occurs when a downstream step needs results from several upstream branches. For example, a daily report needs hourly partial aggregates. We can run 24 separate branches, then create the daily table after they join.

Splitting work lets each branch process a smaller amount and limits how much work must be rerun. But we must decide the join condition: must every branch succeed, or can we accept some of them? Those policies have different business meanings, so we should not let the tool's default decide for us.

At the processing layer, “joining” also means combining datasets. `UNION` stacks rows from datasets with compatible structures; `JOIN` combines rows by key and adds columns. `UNION` is usually a vertical combination, while `JOIN` is horizontal. Actual output depends on schemas, keys, cardinality, and join type; a many-to-many join can increase row count, so it does not always produce fewer rows. With a position-based `UNION`, columns that share types but have different meanings can be combined incorrectly. Use a by-name operation if the engine supports one, and verify input schemas.

## 8. Aligned Fan-In: continue only when every branch meets the condition

**Aligned Fan-In** lets the join task run only when every direct upstream branch has succeeded. Figure 6-3 shows 24 hourly branches: each readiness marker enables a partial aggregate, and the final task waits for all 24 results before producing the daily aggregate. The orchestration graph decides when the final task may start; the processing step still has to read and combine the correct 24 data pieces.

In Example 6-6, the book declares a task template inside a loop so Airflow creates one branch per hour and connects each branch to a shared `clear_context` step. If the task list is fixed, the same-level tasks can also be connected to the join as a group; that form is more explicit but longer. The PDF code is clipped, so we preserve the dependency shape without guessing at missing code.

Aligned Fan-In can also live in the processing layer. For example, `UNION` stacks similarly structured datasets so a later transformation can process them together. But a position-based `UNION` can combine the wrong meanings when the inputs list columns in a different order. Spark provides `unionByName` to combine by column name; with SQL or another engine, verify the schemas and column order instead of assuming they match.

Suppose hours 01–23 finish but hour 24 fails. The aggregate task is not eligible to run. After fixing the problem, we can rerun hour 24 alone if the earlier branches are still valid; once it succeeds, the final task can run. Smaller jobs surface failures sooner and avoid recomputing 23 good hours just because the last one failed.

The final task must wait for the slowest branch. Splitting too much work into tiny tasks also makes the scheduler spend more effort creating, tracking, and coordinating them; a long graph can be harder to read. There is no single right task size for every pipeline. Choose boundaries based on the unit that should be retried or backfilled, operation atomicity, recomputation cost, waiting time, and operational clarity. Running 24 branches at once can create a capacity spike; limiting concurrency or processing each hour before a final daily aggregate are alternatives that trade parallel load for coordination or waiting time.

## 9. Unaligned Fan-In: allow partial results or error handling

Aligned Fan-In can add latency, and it may not fit when the business allows a temporary report with a few missing hours. **Unaligned Fan-In** relaxes the join condition so a downstream task can run under an outcome other than “every upstream succeeded.” This changes orchestration; it does not decide whether partial data is good enough to publish.

Example 6-9 keeps the hourly branches from Aligned Fan-In but changes the aggregate task's trigger to `ALL_DONE`. That means the task waits until every upstream task finishes, whether it succeeded or failed. The example shows how a simple condition can let the pipeline create a partial result, but the condition is hidden in code and is not visible in the graph alone. Example 6-10 adds an `is_approximate` column: the table is marked when the number of processed hours differs from 24. This metadata identifies missing input under the example's rule; it does not prove that each hour has equal business weight or that the result is suitable for every use.

Before choosing a trigger, write down the outcomes the pipeline must handle. If some branches succeed and the missing data is acceptable, downstream can create a temporary result. If every branch fails, the system can run an error-handling or fallback path instead of the aggregation. In Airflow 3.3, `all_done` waits for every upstream task to finish regardless of outcome; it does not mean “at least one branch succeeded” or “the data is usable.” `all_done_min_one_success` requires all non-skipped upstream tasks to finish and at least one branch to succeed; `one_failed` can trigger as soon as a failure occurs, without waiting for the other branches. Choose a rule for the outcome you need to handle, then validate completeness before creating or publishing data.

The book also shows an explicit outcome flow with AWS Step Functions. A partition detector returns the list to process; a `Map` runs a processor for each item and collects boolean results; a final function inspects them and sets `is_partial` if any branch failed. This makes child-result inspection explicit, but the boolean still needs to be tied to a partition, batch, and failure reason if we want to retry the right piece and explain the dataset to consumers. The full workflow is outside the assigned pages, so we do not reconstruct it.

Figure 6-4 shows the problem with connecting two downstream tasks to the same hourly branches: one creates a complete aggregate and the other a partial aggregate. If trigger conditions live only in code, readers cannot tell which path runs. Name the outcomes, draw them separately, or label the condition on each path. Airflow's `on_failure_callback` can respond when a task/DAG state changes; Step Functions `Catch` can route an error to a fallback state. These mechanisms help handle failure states, but they do not define which data consumers may accept.

If we create a dataset from only some upstream results, publish its completeness with the data. For example, 12 of 24 hours is 50% branch coverage; 6 of 24 is 25%. This measures hour-count coverage; it does not prove that the missing business value has the same proportion. We can record completeness in a companion table, object-storage metadata, a field such as `is_partial` or `is_approximate`, or a consumer notification. When missing hours arrive, publish a new revision and define how consumers replace the temporary result.

If consumers must not see incomplete data, keep the result in internal staging until it reaches 100% or an agreed threshold. Do not make a table look complete while mentioning its gaps only in scheduler logs. If consumers can accept a temporary version, the contract should define completeness, the publication condition, later revisions, and whether consumers must reread the result.

## 10. Parallel Split: one input, several independent branches

**Parallel Split** uses one common task or input as a prerequisite for at least two independent downstream branches. In the book's example, a team is replacing an old C# framework with a new Python library but must keep the old pipeline running until consumers migrate. The same processed result therefore has to be written to two locations so old and new consumers can operate during the migration.

Example 6-12 shows this shape in Airflow: one shared `FileSensor` waits for the input; a loop creates two branches, one for Delta and one for CSV; each branch triggers a processing job and waits for that job to finish. There is no common join task at the end—the only shared point is before the split. The PDF code is clipped, so we preserve the topology without reconstructing missing code.

At the processing layer, both outputs often use the same input dataset. Reading and computing that input again for each output can waste I/O and compute. The book uses Spark `persist()` to retain a dataset used more than once and mentions storage levels in memory or in memory and disk. Use it with the right timing: `persist()` sets a storage level; Spark is still lazy and computes the dataset when an action runs. If we need to share data across jobs or keep a checkpoint beyond the application's lifetime, write the intermediate to durable storage instead of relying only on a cache.

On retry, the same batch may be appended twice. The book's Delta Lake example uses `txnAppId` to identify the application or writer and an increasing `txnVersion` to identify the batch. When a write is retried with the same identifier pair and same data, Delta recognizes the duplicate transaction and ignores the repeated write. Each new batch needs a new version; reusing an old pair for changed content can make the new write look like a duplicate and be ignored. This protects a write transaction to a Delta table; it does not protect every side effect or coordinate an atomic commit across multiple sinks. For a sink without an equivalent mechanism, use an idempotency pattern that fits that sink.

Branches must not corrupt one another's shared state. Shared variables should be read-only or changed in a way that remains safe with multiple writers. If two branches write to the same partition or table without clear ownership, results may depend on execution order. Parallel work also needs capacity: provide enough compute or autoscale when runtime matters.

Figure 6-5, completed on the next page, shows an intermediate-dataset generator splitting from the preceding pipeline into two jobs—one CPU-bound and one memory-bound. If downstream jobs have different compute needs, forcing them to use the same hardware configuration may waste resources or constrain the heavier job. Creating an intermediate and running each branch on suitable compute costs extra storage and I/O, but allows independent tuning.

In a time-dependent pipeline, the next run may have to wait for both current branches. The slowest branch can hold up the entire pipeline, and a failure may block later runs. If a slow branch needs its own schedule or reliability, we can move it to a separate pipeline and connect it through a dataset- or task-based dependency, as in the Isolated Sequencer. The faster branch is then less constrained, at the cost of a clearer data contract and more coordination.

## 11. Exclusive Choice: select exactly one branch by condition

**Exclusive Choice** starts from a common point but runs only one downstream branch based on a condition. In the book's example, a new pipeline version becomes effective on January 1, 2024; when backfilling an earlier date, the previous version must run. The goal is to keep one continuous pipeline history instead of creating a new pipeline just to separate versions.

Before writing the branch, state which input drives the condition: a business date in the manifest, the input schema, or a parameter such as `output_type`. Where the condition belongs depends on what it selects. If it determines which job, resources, or sink should run, put the router in the orchestration layer so the graph shows the selected path. If it only chooses how one job writes data, pass a parameter to the processing job and make the choice there.

Figure 6-6 shows a Readiness Marker, then a business-date check that routes by business date to the job for the new or previous version. In the book's Airflow example, the router returns the task ID of the branch to run; the other branch is skipped. Azure Data Factory also provides an If Condition activity for choosing activities. This representation fits when the two versions have different steps, resources, or destinations because an operator can trace the outcome in the graph.

The version condition must be tied to the data being processed. If a batch with `business_date = 2023-12-31` is replayed today, it must still use the version for December 31, not the current date on the worker. The book's Airflow example uses the older `execution_date` name; in current Airflow, `data_interval_start` and `data_interval_end` describe the data interval of a scheduled run. For a manual run, do not assume the supplied date is always the same as the data interval; if the business has its own date, pass it explicitly in the manifest or batch parameters.

Not every condition needs another branch in the graph. The book also shows a PySpark job that receives an `output_type` parameter to choose Delta or CSV. A factory can provide the suitable writer for one processing flow, so we do not duplicate an entire pipeline just because the output format differs. If every factory method repeats the same `if/else` checks, the choice is scattered. The factory can instead return dedicated writers behind a shared interface, with each writer owning its specific behavior.

The condition's input also affects its cost. If we only need to know whether the schema has at least three fields, we can often inspect metadata and choose a destination without scanning every dataset value. If the condition requires reading rows, job time increases. When metadata cannot answer the question, avoid reading the same data several times and consider incremental processing instead of rescanning the entire dataset on every run. The book's code snippets for these branches are clipped horizontally in the PDF, so this note explains the decision flow without reconstructing hidden code.

Every branch adds an outcome to operate and backfill. We can keep several branches in one pipeline when they share a schedule and lifecycle; when versions have different schedules, ownership, or validity periods, separate pipelines with `start_date`/`end_date` may be easier to read. That reduces branches in each graph but requires more contracts and coordination between pipelines. There is no fixed branch-count threshold: try explaining the flow to a new teammate. If they cannot briefly say which condition selects each path, or must inspect code to learn where the data is written, the structure is hiding an important decision.

## 12. Single Runner: allow only one active run at a time

**Single Runner** limits a pipeline to at most one active execution. This is necessary when a run depends on state updated by the previous run, such as processing deltas in order or advancing a cursor through a log.

If an orchestrator has no built-in concurrency limit, we can use a **Readiness Marker** to wait for the previous run to finish before processing more data. The marker is a gate for the next step; it does not necessarily prevent the scheduler from accepting new triggers. Several runs may wait in a queue, so “only one run is processing at a time” does not mean “there is no backlog.” We also need to decide what happens when a run stalls or fails: do waiting runs stop, resume after repair, or get skipped?

In Airflow, two settings answer different questions:

| Setting | What does it limit? | What if the previous run failed? |
| --- | --- | --- |
| `max_active_runs=1` | The number of DAG runs allowed to be active at once. | This limit alone does not say which task must depend on a task in the prior run. |
| `depends_on_past=True` | A task instance must satisfy a dependency on the prior run's instance of that same task. | If the prior instance failed, the next instance cannot pass the dependency until the earlier state is handled. |

Airflow describes these as separate mechanisms. Its current FAQ lists `success` or `skipped` as prior states that can satisfy the dependency, while the DAG concept page summarizes the rule as requiring the prior task to have succeeded. Check the behavior for the Airflow version and task states in use. Neither setting replaces the other. If only one step requires ordering, we can apply the dependency to that step instead of forcing every part of the pipeline to run sequentially.

Sequential execution can make data progressively older when processing takes longer than the interval between arrivals. Suppose the schedule is hourly but each run takes 90 minutes:

| Run scheduled for | Processing starts | Finishes |
| --- | --- | --- |
| 09:00 | 09:00 | 10:30 |
| 10:00 | 10:30 | 12:00 |
| 11:00 | 12:00 | 13:30 |

In this example, a new run arrives every hour while the system completes only two-thirds of a run per hour. The queue grows by about 30 minutes each hour if the scheduler retains every run. Data users and downstream pipelines receive results later as well. We can add compute or reduce processing time; before raising concurrency, we still need to establish that the data is independent.

Backfills are also slow because time windows must run in sequence when later state depends on earlier output. If a configuration change only changes where an already generated dataset is stored, we can load that dataset into the new destination without rerunning every transformation. This is safe only when the intermediate dataset is still available, has the right version, and the new configuration does not change the transformation result. If it changes how the data is produced, recompute the affected part.

Concurrency can be limited at different layers. In the Airflow example, `max_active_runs` applies to DAG runs, while `depends_on_past` applies to individual tasks. Amazon EMR has `StepConcurrencyLevel` for steps on a cluster, but the configured number of steps does not guarantee that all of them can run at once: node resources or YARN configuration can lower effective parallelism. Running steps may also finish in a different order from the order in which they were submitted.

Azure Data Factory sets concurrency for a whole pipeline. The book describes new runs entering a queue of up to 100 and a possible `429` when that queue is full. Treat that as a detail from when the book was written, not a fixed limit for every current configuration or version. Current Microsoft documentation confirms that runs can remain in `Queued` when a concurrency limit is reached and recommends checking for older runs still in progress. ADF also has dependencies between tumbling-window triggers; that is not the same setting as Airflow's `depends_on_past` for an individual task.

## 13. Concurrent Runner: run in parallel when executions are independent

**Concurrent Runner** raises the concurrency limit above one. It fits when executions do not depend on each other's results, such as ingesting independent datasets or backfilling non-overlapping partitions.

“Non-overlapping partitions” is useful, but it is not enough by itself. Before increasing concurrency, check whether each run reads state written by another run, writes to the same control table, cursor, or manifest, and can repeat the same side effect on retry. In Example 6-22, the book sets `max_active_runs=5` for a device-loading DAG and uses `depends_on_past=False` because independent loads do not need to wait for the same task in the previous run. The code is clipped in the PDF, so we preserve the meaning of these settings without reconstructing the missing lines. If only a few tasks need ordering, we can constrain those tasks; the DAG may accept multiple runs while those particular tasks wait for one another.

Concurrency increases throughput when enough processing capacity is available, but it can also make teams compete for shared resources. In a multi-tenant environment, simultaneous backfills may consume scheduler or compute capacity and starve other workloads. Use workload management, queues, pools, or quotas to divide capacity between groups; on EMR, YARN configuration can also cap parallel applications even when the cluster allows more steps.

A high concurrency limit in the orchestration service does not mean the whole system can safely handle that many requests. AWS Step Functions Distributed Map can run up to 10,000 child workflow executions in one Map Run when no lower limit is set. AWS still recommends setting `MaxConcurrency` according to downstream service capacity, such as Lambda, and account or Region quotas. If the destination can handle only 200 concurrent requests, setting 10,000 may turn a fast scheduler into an overload at the destination.

Shared state can make results wrong even when each batch has different input. Consider the Dynamic Late Data Integrator: two runs read “backfilled through day 10” and both decide to process day 11. If updating the state and issuing the backfill request are not coordinated, the system may issue duplicate work; a different read/update order could mark a day as handled before its data is delivered. Before running concurrently, define who owns the state and how progress is recorded. Use a lock, fencing token, compare-and-swap, or suitable idempotent protocol so runs cannot overwrite each other silently.

## 14. Retry one branch or rerun the whole pipeline?

The dependency graph shows which downstream work is affected when a task fails, but it does not choose the correct retry unit for us. Consider:

1. Is the failed branch's input immutable and tied to a known version?
2. Was any output partly written, and could retry create duplicates?
3. Do other branches have side effects whose order or shared state matters?
4. Can the join step safely run again after replacing one branch?
5. Is there a task that must commit with the failed branch to preserve an invariant?

If input is stable, output is idempotent by `batch_id`, and the branch has no shared mutable state, it is usually possible to retry that branch and rerun the join. If branch A has already published a shared table used by branch B, or state cannot be replayed independently, recover from a larger boundary. “Retry the whole DAG” is not automatically safer; “retry one task” is not automatically safe if that task has non-idempotent side effects.

## 15. Main example: three sources and a daily revenue table

Suppose batch `sales-2026-11-01` needs exactly three sources: `orders`, `payments`, and `refunds`. Each source has its own producer. A consumer may see the aggregate only after the output for that business date passes validation. We use a stable batch key and write results to staging areas by source.

The flow looks like this:

```text
orders ready   → process orders   ┐
payments ready → process payments ├→ validate all inputs → publish daily sales
refunds ready  → process refunds  ┘
```

The readiness contract requires each producer to publish a manifest with `batch_id`, business date, schema/version, and the list of complete objects. The consumer checks that the manifest matches the batch and that every object is closed for writing before loading it. Seeing the first file in a directory is not enough; the producer may still be writing the rest.

With **Aligned Fan-In**, if orders and payments succeed but refunds fail, `validate all inputs` and `publish` do not run. We fix the source or processing issue, then retry the refunds branch for that batch. Because staging is replaced by `(batch_id, source_name)`, retry does not add a second copy of refunds. When refunds succeeds, validation checks all three manifests, schema, and business conditions; then it publishes a new revision of the daily table. If storage supports an atomic pointer or view switch, consumers see the old or new revision. Otherwise, we need another publish protocol that prevents consumers from reading incomplete staging.

If the business accepts a temporary report, **Unaligned Fan-In** may publish when at least two sources succeed. The table manifest must say `is_partial = true`, `available_sources = [orders, payments]`, `expected_sources = 3`, and identify the revision. Financial reporting must not treat this revision as final. When refunds arrives, the pipeline creates a complete new revision and tells consumers it replaces the partial one. These are different contracts; enabling a permissive trigger without changing how consumers interpret the output creates business-level data errors.

## 16. Changing one condition changes the join policy

Suppose operations is the only audience and accepts a report that is up to one hour incomplete. We may publish a temporary version, mark its completeness, and update it when the final source arrives. If the audience changes to accounting, which needs closed figures, the same 2-of-3 result no longer qualifies for publication. We switch to an aligned gate or stricter condition and keep staging private until all three sources are ready.

The processing of the three branches can stay the same; the changed parts are the join contract and who can see the output. This is why it helps to separate “process each source” from “publish the shared result.” A change in completeness policy then does not require rewriting each source reader and transformer.

## 17. Observability graphs and lineage answer different questions

The orchestration graph answers: which task ran, which is waiting, what condition allows the next task to start, and which retries occurred? Data lineage answers: which job read which dataset and produced which dataset? When a job succeeds but a consumer receives the wrong table, the DAG graph alone may not be enough; we need to trace input and output versions.

Lineage has limits too. It shows only relationships the tools collect or declare. If a task reads a table through dynamic SQL without recording the actual input, the graph may omit an edge. Combine the graph with logs, run IDs, manifests, and dataset metadata. A clear diagram is not a substitute for checking the actual output.

## 18. Choose a pattern for the condition you have

| Need | Pattern that may fit | Question to answer |
| --- | --- | --- |
| Split a large job into independently retryable steps | Local Sequencer | Which boundary saves recomputation without breaking a transaction? |
| Connect independent pipelines or teams | Isolated Sequencer | Trigger by dataset or task, and who owns the contract? |
| Wait for every branch to succeed | Aligned Fan-In | What happens to a slow or failed branch? |
| Allow partial data or a failure branch | Unaligned Fan-In | How will consumers learn completeness and revision? |
| Serve several consumers or formats from one result | Parallel Split | Are shared computation, resources, state, and retry safe? |
| Select one processing version | Exclusive Choice | Does the condition use the data date or the run clock? |
| Run state-dependent executions in order | Single Runner | Must every run wait, or only a specific task? |
| Run independent executions concurrently | Concurrent Runner | Can resources or write areas conflict? |

These are shapes for reasoning, not a set of patterns every pipeline must use. A good flow may need only a few tasks. Add a branch when it makes a real dependency clearer, improves recovery, or separates genuine resource or ownership needs.

## 19. Check your understanding: which source should be retried?

The orders, payments, and refunds sources have passed readiness. Orders and refunds succeeded; payments failed before publication. Staging is written with an idempotent replacement keyed by `(batch_id, source_name)`. The branches share no state, and publication reads staging only after validation confirms all three sources.

**Must we rerun the whole pipeline?**

Not necessarily. We can retry payments for the same `batch_id`, because the input is versioned and the branch output is replaced by a stable key. After payments succeeds, rerun validation and publication. Do not blindly retry publication if the previous attempt may have partly changed public state; first check whether its revision or commit already exists. If output is not idempotent, input has changed, or a shared side effect has not been coordinated, recover from a larger boundary.

**What changes if the business accepts a 2-of-3 report?**

We may publish a partial revision, but we must record the missing source, completeness, and revision status so consumers can choose whether to use it. When payments is replayed, publish a new revision that replaces the partial one. If consumers still treat every revision as complete, the scheduler may be correct while the data contract is wrong.

**When can we raise the concurrency limit from one to five?**

Only when the five executions do not need one another's sequential results, their write areas are separate or protected by a safe coordination protocol, retries do not duplicate side effects, and the destination can handle the load. “Each run reads a different day” is not enough if they all update the same high-water mark or compete for the same database capacity.

## 20. Keep in mind

Design a data flow from real dataset dependencies and business conditions, then choose tasks, triggers, and concurrency. Local Sequencer defines recovery boundaries; Isolated Sequencer connects ownership through a contract; fan-in defines how branches join; fan-out creates branches; runners determine how many executions overlap.

Retrying the right scope requires identifiable inputs, outputs safe to write again, and controlled shared state. Aligned Fan-In protects the requirement that every branch succeed; Unaligned Fan-In is meaningful only when consumers understand partial data. The orchestrator manages work order, while readiness and publication must be defined by inspectable data state.

Across the chapter, each pattern family answers a different question: sequence defines work order and boundaries; fan-in decides when branch results may join; fan-out starts concurrent branches or selects exactly one; runners decide whether pipeline executions may overlap. Choose among them from the data dependencies and state involved, not from a general desire to “make it faster.” The book next moves from organizing data flow to protecting data; continue with [Protecting data: access, deletion, and secure connections](/en/notes/messaging/data-security-access-deletion-and-connectivity/).

## Sources and version notes

- *Data Engineering Design Patterns*, Chapter 6, “Data Flow Design Patterns,” PDF pp. 359–424. This note re-explains Local Sequencer, Isolated Sequencer, Aligned/Unaligned Fan-In, Parallel Split, Exclusive Choice, Single/Concurrent Runner, and their examples and consequences.
- The book's code examples use orchestration and processing APIs from the time of publication. This note preserves the principles and does not reconstruct code that is clipped in the PDF. Airflow's `>>` dependency syntax was checked against [Airflow 3.3.2: DAGs](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) and [Airflow 101: setting up dependencies](https://airflow.apache.org/docs/apache-airflow/stable/tutorial/fundamentals.html). EMR failure policies were checked against the [Amazon EMR Step API](https://docs.aws.amazon.com/emr/latest/APIReference/API_Step.html). Accessed 2026-11-04.
- Job, run, dataset, and lineage edges were checked against [OpenLineage: Job Facets](https://openlineage.io/docs/spec/facets/job-facets/) and [Lineage Job Facet](https://openlineage.io/docs/1.53.0/spec/facets/job-facets/lineage/), accessed 2026-11-02.

- Current Airflow behavior was checked against the official docs: [Asset-Aware Scheduling — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/asset-scheduling.html), [`FileSensor` — Standard Provider 1.21.0](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/sensors/filesystem/index.html), [`ExternalTaskSensor` and `ExternalTaskMarker` — Standard Provider 1.21.0](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/sensors/external_task/index.html), and the [official cross-DAG dependency example](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/example_dags/example_external_task_marker_dag/index.html), accessed 2026-11-04. These pages distinguish current API behavior from the book's example description.
- Current trigger and callback behavior was checked against [DAGs and Trigger Rules — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) and [Callbacks — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/logging-monitoring/callbacks.html); `Catch` was checked against [AWS Step Functions: error handling](https://docs.aws.amazon.com/step-functions/latest/dg/concepts-error-handling.html), accessed 2026-11-04. The book's loop, `UNION`, trigger-condition, `on_failure_callback`, and `Catch` examples are retained as design patterns; clipped code was not reconstructed.
- Spark lazy evaluation and storage-level behavior were checked against [PySpark 4.3.0 `DataFrame.persist`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html), accessed 2026-11-04.
- Delta retry behavior was checked against [Delta Lake: Idempotent Writes](https://docs.delta.io/delta-streaming/) and [Delta Lake: Batch Reads and Writes](https://docs.delta.io/delta-batch/), accessed 2026-11-04. Current branching was checked against [DAGs — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) and [If Condition activity — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/control-flow-if-condition-activity).
- Current Python branching APIs were checked against [BranchPythonOperator and `@task.branch` — Airflow Standard Provider](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/operators/python.html); run-date semantics were checked against the [Airflow Templates Reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html) and [manual runs in Airflow 3](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html). Data Factory concurrency limits were checked against [Pipeline execution and triggers — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/concepts-pipeline-execution-triggers), accessed 2026-11-04.
- The distinction between active DAG runs and task dependencies across runs was checked against the [Airflow FAQ](https://airflow.apache.org/docs/apache-airflow/stable/faq.html) and [DAGs — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html). ADF's queued pipeline runs were checked against its [pipeline queue troubleshooting guide](https://learn.microsoft.com/en-us/azure/data-factory/pipeline-trigger-troubleshoot-guide); activity dependencies within one pipeline were checked against [Pipelines and activities — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/concepts-pipelines-activities). Cluster step and resource limits were checked against [Amazon EMR: running multiple steps in parallel](https://docs.aws.amazon.com/emr/latest/ManagementGuide/emr-concurrent-steps.html). Distributed Map child-execution quotas and the recommendation to set concurrency to downstream capacity were checked against [AWS Step Functions service quotas](https://docs.aws.amazon.com/step-functions/latest/dg/service-quotas.html) and [Distributed Map](https://docs.aws.amazon.com/step-functions/latest/dg/state-map-distributed.html), accessed 2026-11-04.
- The chapter's p.424 endnotes clarify the immutable-source assumption on p.365, point p.377 readers to OpenLineage, and suggest [Refactoring Guru: Design Patterns](https://refactoring.guru/design-patterns) and *Design Patterns: Elements of Reusable Object-Oriented Software* for further reading on the Factory discussion on p.411. The Factory explanation here follows the example and boundaries presented in the book; it does not claim an exact match to a particular GoF pattern.
