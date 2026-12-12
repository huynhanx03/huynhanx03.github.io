---
title: "Work Queues, Batch DAGs, and Coordination: Rerun the Right Work After a Failure"
category: "System Design"
tags: ["system-design", "batch-processing", "work-queue", "workflow", "dag", "checkpoint"]
description: "Follow an import pipeline to understand work queues, DAG dependencies, partitioning, fan-in, checkpoints, and how to publish output after a crash without losing or duplicating data."
updated: 2026-11-28
translationKey: "system-design/work-queues-batch-dags-and-coordination"
draft: false
---

Every night, a store imports new orders from several files. It could process each order as it arrives, but the store also needs to validate the whole batch, reconcile counts, discard invalid records, and only then let other systems read the result. A synchronous request is a poor fit for work that takes a long time and has several stages.

We can split the batch into independent pieces and let several workers process them at once. But if a machine dies after writing part of the output, the system must know what it can keep, what it must rerun, and when the output is safe to publish. A scheduler reporting “task succeeded” does not prove that the business effect completed correctly exactly once. This note follows those boundaries from a simple queue to a batch pipeline with dependencies, checkpoints, and a publish step.

## 1. A batch creates output from a bounded input set

An online system receives a request and tries to return a result quickly. Its performance is often judged by the latency of each request. A **batch job** receives a defined input set, processes a large amount of data, and produces output; throughput—the amount of data completed in a period—therefore often matters more than the response time of one request.

Part III of the book contrasts batch with a server that runs continuously to handle requests: a batch is a finite job that usually ends when the input set has been processed. “Finite” does not mean it always takes only a few seconds; a job may run for minutes or longer. The book gives telemetry aggregation, daily or weekly sales analysis, and video transcoding as examples. Because each job handles a large amount of data, parallelism helps increase throughput; MapReduce is a well-known pattern, but it is not the only one. The following chapters explore different ways to organize that batch work.

A batch job is easier to recover when we treat its input as immutable and its output as derived data. A **manifest** is durable metadata that identifies the inputs and versions belonging to a run. For example, the manifest for the November 2 order batch lists exactly 12 source files. The job reads that manifest, validates the records, and creates a new output version. If the logic is wrong, we can discard the bad version, fix the program, and rerun it on the same input. Keeping the previous version makes comparison or rollback possible without modifying the source data.

If the system retains multiple output versions, it can return to an earlier result after discovering that a run corrupted the data. Some object stores and open table formats support this kind of **time travel**. With an ordinary transactional database, rolling back the code version does not automatically undo bad rows that the code wrote into a table the application is serving. Versioned outputs and fewer irreversible actions help people recover from a faulty deployment; the same input files can also feed monitoring jobs that compare the new output with the previous run.

This approach has a boundary. If every worker also sends email, charges a card, or writes directly to a table that the application is serving, a rerun is no longer a pure computation that creates new output. This is a side effect: an observable change outside the job’s output. Such an effect can be repeated or only partly completed. The sections on checkpoints and publishing make that boundary explicit.

Batch trades recomputability for latency: downstream consumers often cannot use the output until the whole job finishes. A change of even one byte in the input may require processing the entire dataset again, so a long batch may run for minutes, hours, or days. Jobs are often scheduled periodically, such as once per day. Throughput—the amount of data processed per unit of time—is often the primary measure. When a node fails, a framework may abort and rerun the whole job, or isolate the failure so the remaining nodes can finish; the choice affects recovery time and already-spent resources.

The boundary between online and batch is not absolute: a long database query can look like batch processing. Batch is useful when composing several data systems or computing over large datasets; batch frameworks can use computing resources more efficiently than using online-serving machines to repeat the same work.

Tasks such as training a model, changing data formats, and analyzing a large dataset often need this offline style. MapReduce helped bring batch processing to clusters of commodity machines, but it is a fairly low-level programming model. The book records that MapReduce had by then largely fallen out of use inside Google; the broader point is that batch moved toward easier-to-use dataflow APIs, query languages, and DataFrame APIs. The edition names Spark, Flink, warehouse query engines, and orchestrators such as Airflow, Dagster, and Prefect as examples of that ecosystem. These names are a snapshot from the edition, not a current ranking or recommendation.

## 2. A single-machine pipeline shows how data moves between steps

A Unix pipeline can read logs, extract URLs, sort them, count repeated URLs, and select the five most popular:

```sh
awk '{print $7}' access.log | sort | uniq -c | sort -nr | head -n 5
```

`awk` extracts the URL, `sort` puts equal URLs next to one another, `uniq -c` counts adjacent duplicates, the second `sort -nr` orders counts from largest to smallest, and `head` keeps the first five results. Each command performs a small step; the previous command’s stdout is connected to the next command’s stdin. If the pipe buffer fills, the writer must wait for the reader. This is backpressure: the next stage’s speed limits how much data the previous stage can send.

Web logs commonly contain fields such as client address, time, request, status, and response bytes. The pipeline extracts the right URL only when it knows the log format the server writes; in this example, the URL is field seven under `awk`’s whitespace splitting. To omit CSS requests, we could filter the URL field before counting; to find the most active clients, we could extract IP addresses instead. Because each step has simple text input and output, we can change the question without rewriting one large program.

The same calculation can be written as a program that keeps a hash table in memory:

```python
from collections import defaultdict

counts = defaultdict(int)
with open("access.log", encoding="utf-8") as log:
    for line in log:
        url = line.split()[6]  # seventh field; Python indices start at 0
        counts[url] += 1

top_five = sorted(
    ((count, url) for url, count in counts.items()), reverse=True
)[:5]
for count, url in top_five:
    print(count, url)
```

The program keeps one counter per distinct URL, then sorts the results by count to select the five most popular. Python puts the logic in one place; the Unix pipeline exposes each transformation as a separate step and can be extended by adding another small command.

Hash aggregation works well when the number of distinct URLs and their metadata fit in memory. If the working set exceeds RAM, sorting chunks and merging them can use disk efficiently, even though it reads and writes more data sequentially. So “hashing is faster than sorting” is not a rule independent of data size and RAM.

The deciding factor is not only the number of log rows, but how many distinct URLs must be retained at once. A hash table needs one counter for each distinct URL. Sorting places copies of the same URL next to each other so they can be counted; when the data exceeds RAM, GNU `sort` can spill sorted chunks to disk, merge them, and parallelize across CPU cores. For a sufficiently large input, reading the file may become the bottleneck. Sorting can therefore process a dataset larger than memory without a custom paging mechanism.

When one machine lacks enough storage or CPU, we need to partition the input and execute across machines. At that point, a pipeline is more than a chain of commands: it needs distributed storage, a scheduler, a way to assign work, and a rule for collecting results.

## 3. Distinguish an item, task, attempt, job, and workflow run

These terms are often used interchangeably, but only stable identities help us recover the right work:

| Name | Meaning in the order import |
| --- | --- |
| Work item | One order or one piece of data to process |
| Task | One specific computation, such as normalizing partition 2 |
| Attempt | One launch of a task; the task may have multiple attempts after failures |
| Job/run | One execution with a defined input manifest and logic version |
| Workflow/DAG | The tasks and dependency relationships that form the pipeline |

The task’s logical identity should remain stable across retries, for example `(run_id, step, partition_id)`. Keep `attempt_id` separate. If the attempt becomes part of the logical identity, every retry looks like new work and the system may not know which attempt it replaces. If we omit an attempt ID, logs and partial output from two executions can get mixed together.

A `run_id` should also be tied to an input snapshot and logic version. If the source data changes but we reuse the old run name, a checkpoint might cause the job to skip new data or combine output computed from different input sets.

## 4. A work queue separates the work source from its processing logic

A **work queue** fits items that are mostly independent: creating a thumbnail for each video, sending each invoice, or checking each file. We can separate three responsibilities:

1. **Source** lists the items to process and provides each item’s data.
2. **Queue manager** compares the source with current state, chooses what should run, and creates workers.
3. **Worker** performs one kind of processing and reports its result to the coordinator.

Chapter 11 of *Building Microservices* uses a queue for background work such as creating thumbnails, sending email, or generating reports. Workers can scale up when demand peaks, pause when capacity is scarce, or use machines that are idle overnight while an e-commerce system is quiet. The work then takes longer; we can say it is not lost only when the backlog is durable, items are acknowledged after successful processing, and retry behavior is defined. Continuous worker availability matters less, while the queue/broker and its operations become components that must be protected. The book names a persistent message broker or a coordination system such as ZooKeeper as examples; merely choosing a product does not guarantee a durable queue.

In the book’s example, a source container provides an API to list items and retrieve their details; a worker receives the data through a file mounted in its container. This separation lets us replace an image source with object storage or a pub/sub source without rewriting the whole worker. We can also combine several small workers into one aggregate worker. The interfaces must make clear who owns an item, where the manager reads state, and how the worker receives input.

Think of the pattern as three containers with separate contracts. The **source adapter** is application-specific: it talks to the original data system and presents a stable interface to the queue manager. In the example, the manager calls `GET /api/v1/items` to list items and `GET /api/v1/items/<item-name>` to retrieve one item. Responses include `kind` and `apiVersion`; the list is under `items`, while an individual item’s content is under `data`. Putting the version in the path from the beginning makes contract changes explicit instead of forcing workers to guess the data shape.

The source API answers only “which items exist, and what is each item’s content?” It does not decide whether an item has been processed. That state belongs to the **queue manager**: it compares the source list with existing Jobs, chooses work without a corresponding Job, and asks Kubernetes to run a worker. The source therefore does not need to know about Kubernetes, and the worker does not need to call each source system directly.

In the book’s pattern, a worker is a one-off process for one item. The queue manager creates a Job in a separate container group and passes input through a file mounted into the worker; the `WORK_ITEM_FILE` environment variable gives the file’s path. A generic worker can read that file and invoke the supplied processing program. The file boundary makes the contract visible and testable, but operators still need to decide how input-read and output-write access is granted, how resources are bounded, and how files are cleaned up.

A Kubernetes Job can also act as the item’s state record: the manager annotates it with the item identity, then a reconciliation loop compares the source with existing Jobs and creates missing ones. This reduces the amount of infrastructure to build, but it depends on stable identity and keeping Job history long enough for reconciliation. If a completed Job is deleted before the next scan, the manager may treat the item as never having run and create it again. A Job coordinates execution; it does not make side effects inside the worker exactly-once. See §17 on retries and §18 on checkpoints.

The book’s thumbnailer ties the pieces together: a source lists `.mp4` videos on shared NFS, the manager creates one Job per video, and a worker invokes FFmpeg to write a thumbnail. The book describes `-frames:v 100` as selecting every hundredth frame; this option actually limits output to 100 frames. FFmpeg provides the `framestep` filter for selecting at intervals. For example, `ffmpeg -i input.mp4 -vf "framestep=step=100" thumb-%03d.png` writes an image sequence using the filename pattern. See the [FFmpeg filter documentation](https://ffmpeg.org/ffmpeg-filters.html#framestep) and [FFmpeg image format documentation](https://ffmpeg.org/ffmpeg-formats.html#image2-2). This corrects a technical error in the book’s example; confirm output naming and which frame is selected first for the FFmpeg version used in production.

There is also a security boundary: the queue manager launches programs, so data from the source must not become an arbitrary shell command or configuration. Run only controlled worker images and parameters; restrict the service account, filesystem, network, and resources. An “item” is data to process, not trusted executable code.

At the end of the chapter, the book composes several specialized workers into a **multi-worker aggregate**. The aggregate still accepts an item through the common worker interface, then delegates it to reusable containers. An image workflow might detect faces, label their identities, and blur them; detection differs for faces and cars, while the blur worker can be reused. Figure 10-5 shows the aggregate as an adapter around concrete workers. This composition avoids rewriting shared logic, but the aggregate still has to define ordering, handoff data, and what happens when a child worker fails; the diagram provides neither a transaction nor a guarantee that side effects run once.

The polling pattern “list items, compare them with existing Jobs, create the missing Jobs” is easy to understand and useful as an illustration. A real system must also handle two managers creating the same item, the source changing during a scan, an old Job being cleaned up before comparison, non-unique item names, and state being lost because it was retained for too little time. We need durable state, a conditional lock or claim, suitable retention, and a recovery rule; a listing API does not make claiming work atomic by itself.

## 5. A scheduler coordinates tasks; a worker creates results

An orchestrator usually has three recognizable components:

| Component | What it does | What it does not prove |
| --- | --- | --- |
| Node executor | Starts processes or containers and tracks local resources and status | That an external business effect committed |
| Resource manager | Stores node, task, resource, and cluster state | That the workflow decision is correct for the business |
| Scheduler | Chooses when and where tasks run | That each task runs only once |

A job request usually includes a job ID, task count, parameters, input/output, credentials, the executable or container-image location, and hardware requirements such as CPU, RAM, disk type, or GPU. An executor is a daemon on each node—such as YARN’s NodeManager or Kubernetes’ kubelet in the systems described by the book—that retrieves the executable, starts the process, sends heartbeats, and tracks local status and resources. Many executors use OS mechanisms such as Linux groups to isolate file access and prevent one task from slowing others by consuming excessive resources.

The resource manager keeps a cluster-wide view: CPU/GPU types and capacity, memory/disk, network location, node health, and task status. A scheduler receives requests to start, stop, or inspect jobs, compares requirements with the resource manager’s view, and assigns tasks to compatible nodes; the executor on each node actually runs them. Centralized resource metadata gives the scheduler a global view, but the control plane can become a scalability or availability bottleneck. The book names ZooKeeper with YARN and etcd with Kubernetes as publication-era examples of cluster-state storage; they illustrate the role, not a current deployment recommendation.

**Scheduler state** answers which task is waiting, running, successful, or failed. The **worker** reads input and creates output. Coordination state is important evidence, but it is not the business data itself. If downstream readers must see an output, completion must depend on written data and a published manifest, not only on the process returning exit code 0.

## 6. Scheduling trades fairness against efficiency

A cluster has finite resources. The book’s example has five nodes with 160 cores total and two jobs, each requesting 100 cores. The scheduler could split resources so both jobs make progress, run tasks from the first job before the second, or wait until there is enough capacity to start a group of tasks together—called **gang scheduling**. Every choice has a cost. Splitting evenly may make both jobs take longer. Running one job first may starve the other. Gang scheduling can leave CPUs idle while waiting for enough slots and may deadlock if several jobs each hold some resources while waiting for the rest.

The scheduler may also preempt a low-priority task to make room for higher-priority work. In that case, already-spent compute may be lost and the task may need to run again. Batch work that is not time-sensitive can use spare capacity, but it may be preempted more often; the book names low-cost virtual machines that can be reclaimed as publication-era cloud examples. Finding an optimal schedule with many jobs, resource types, and simultaneous constraints is NP-hard; real systems use heuristics such as FIFO, priority, quota/capacity, dominant-resource fairness, or bin packing. No single schedule maximizes fairness, utilization, and completion time for every workload.

## 7. A queue is stable when processing keeps up with arrivals

Let `λ` be new items per second, `s` the average processing time for one item, and `c` the number of workers running in parallel. A simple throughput approximation is `μ ≈ c / s` items per second. If `λ` stays above `μ`, the backlog grows without bound; increasing queue size only retains more work and makes senders wait longer.

For example, if an item arrives every 60 seconds on average and one worker processes it in 30 seconds, that worker has room to catch up after a burst. If each item takes 2 minutes while one new item still arrives every minute, the queue grows. With four workers and 60 seconds per item, theoretical capacity is close to four items per minute; but variability, startup time, failures, and other resource limits mean we should not run continuously at the theoretical ceiling.

We can express stability using the **interarrival time**—the average interval between new items—and processing time, excluding time spent waiting in the queue. With `c` workers in parallel, theoretical capacity is `μ ≈ c / s`; utilization is roughly `ρ = λs / c`. `ρ < 1` is necessary for the backlog not to grow forever, but operating near `1` lets small variations create long waits. For example, if a worker needs 60 seconds per item and there are four workers, that averages 15 seconds of service capacity per item; to retain headroom, arrivals should be farther apart, perhaps 16 seconds or more. This average ignores startup delay, worker differences, and database limits.

An autoscaler can cap the number of running Jobs to put a ceiling on resource use. The trade-off is longer item latency during heavy load. That cap can still work for short bursts if lower-load periods let the queue catch up; when sustained arrivals exceed capacity, backlog and latency keep growing. Scale-down should preserve some spare capacity—the book gives a heuristic of reducing parallelism until processing time is about 90% of interarrival time. The 90% is an example of headroom, not a universal threshold.

Track arrival rate, processing time, worker count, queue age, and backlog. A burst may be processed after load drops; sustained overload requires real additional capacity, less work, or admission control. Do not autoscale only from queue depth while ignoring CPU, databases, quotas, and cost.

## 8. Partitioning turns a large input into parallel tasks

A job can divide 12 files into four partitions of three files each. A worker reads its assigned portion, processes it independently, and writes its own output. Partitioning increases parallelism and narrows the retry scope: if partition 2 fails, we do not have to recompute the three partitions that already finished.

Partitions need stable identities and a deterministic rule. We can split by file, key range, hash key, or source partition. If the partition key skews the data, one oversized task can become a straggler: every other partition has finished, but the workflow still waits for it. Smaller partitions make scheduling and retry more flexible, but create more task metadata, small files, and overhead. A shard can also be a rollout or failure-domain boundary: a bad worker image need not stop every shard, but spilling work onto healthy shards still needs load limits.

## 9. A DAG describes dependencies between computations

If one task’s output becomes another task’s input, we can represent the workflow as a **directed acyclic graph (DAG)**: nodes are tasks and edges are dependencies. For example:

```text
manifest
   ↓
partition
   ↓
parse/validate each partition (run in parallel)
   ↓
join after all partitions are ready
   ↓
merge and reconcile totals
   ↓
publish the import version
```

The DAG must express both the data dependency and the condition that unlocks downstream work. If aggregation needs the output of four partitions, the scheduler must know which four outputs belong to the same run and unlock the step only after every required input is successful. A task may have several upstream or downstream tasks; one output may be consumed by multiple workflows.

In batch processing, “workflow” usually means a sequence of jobs that take input data and produce output data. It differs from a durable execution engine that coordinates a sequence of RPCs or side effects for a long-running request, although the ideas overlap. A job scheduler usually manages tasks within one job; a workflow scheduler manages dependencies between jobs, schedules, retries, and the state of the whole DAG. The two layers can work together, but should not be assumed to be one scheduler.

A failure in a long-running workflow across services can leave an inconsistent outcome: the card service charged the customer, but the bank service did not deposit the funds. Those calls cannot be wrapped in one database transaction, especially when a step invokes an external payment gateway. A durable execution framework stores the history of RPC calls and state changes in durable storage, such as a write-ahead log. If a task fails and the workflow runs again, the framework re-executes incomplete work but returns the recorded result for successful calls instead of invoking them again. The workflow can therefore resume after a process stops without repeating every completed step. This guarantee depends on durable history and the framework's semantics; it does not turn several services or an external payment provider into one atomic transaction.

A multi-job workflow is useful when several teams need to reuse the same output, a pipeline moves data between tools, or each stage needs a different partitioning key. For example, one job can normalize and partition records by customer; a later job reads that durable output and repartitions it by day for aggregation. Persisting the intermediate lets the jobs run at different times and lets the consuming team inspect its input, at the cost of additional writes, reads, and version management.

## 10. Durable output lets stages run at different times

Unix pipes and some dataflow engines pass results directly from a producer to a consumer. A small buffer creates backpressure and avoids durable writes; in return, the tasks are coupled in time. If the consumer is not ready or the producer dies mid-stream, the system needs a separate way to recover the data.

In a multi-job workflow, a producer often writes output to a distributed filesystem or object store. A distributed filesystem splits files into blocks across data nodes; a metadata service tracks block locations, directories, and permissions. HDFS uses a NameNode for cluster metadata; the book also describes DeepSeek 3FS, which persists metadata through a key-value store such as FoundationDB. The metadata service tells clients where blocks live, but it is itself a control component that needs adequate capacity and availability.

A batch framework needs a protocol for reading and writing files, and that protocol can be replaced as long as the storage implements its contract. At the time the book was written, the S3 API had become a widely supported compatible interface; the book lists MinIO, Cloudflare R2, Tigris, and Backblaze B2 as examples. JuiceFS and Ceph can expose both object and filesystem APIs. A similar API surface does not guarantee the same placement, performance, or consistency. FUSE can present an object API through the VFS as a filesystem; NFS is a familiar network protocol for multiple clients to access files through one endpoint, while the service behind it may distribute metadata and data nodes.

A book callout contrasts **shared-nothing** with shared storage. NAS commonly exposes files from a shared storage appliance; SAN exposes blocks through a dedicated network such as Fibre Channel. Those designs may require specialized hardware or infrastructure. Shared-nothing connects commodity machines through an ordinary datacenter network, then distributes blocks and metadata across them. Commodity machines are cheaper but may fail more often; replication keeps multiple copies, while Reed–Solomon erasure coding spreads data and parity so it can be recovered with less storage overhead than full replication, at the cost of computation and coordination during recovery.

Large blocks reduce metadata for very large datasets. Some systems place computation near a block replica so a task reads locally instead of sending the full input across the network when the executable is much smaller. A consumer can run later, and multiple consumers can read the same output version. This trades durable-write and storage costs for decoupling, inspectability, and the ability to rerun.

Distributed storage still builds on familiar filesystem layers. On one machine, a block-device driver reads and writes raw blocks; a page cache keeps frequently used blocks in RAM; the filesystem maps blocks to files and tracks inodes, directories, and other metadata; **VFS** gives applications one common API for ext4, XFS, or another filesystem. A distributed filesystem spreads file blocks across machines. Its blocks are often much larger than local blocks: HDFS defaults to 128 MiB, while some systems use 4 MiB, compared with a common 4 KiB local-filesystem block. Larger blocks reduce metadata and seek overhead relative to the amount of data read.

A data node is often a daemon on each machine that receives network requests and accesses blocks as files on the local filesystem. This layer uses the operating system’s page cache; some systems add client-side or local-disk cache tiers. Writes can differ too: local storage commonly requires writing a whole block, while distributed storage may represent a shorter final block. For example, a 900 MiB file with 128 MiB blocks has seven full 128 MiB blocks and one 4 MiB block. These details affect metadata, network I/O, and cache hits; a “file” API does not mean every storage layer uses the same block size or write rule.

An object store addresses an object by bucket and key. The book’s example uses an `s3://my-photo-bucket/2025/04/01/birthday.png` URI: the bucket is the namespace and the remainder is the object key; in the S3 model it describes, bucket names are globally unique and keys are unique within a bucket. Slashes in a key only make it look as if there are directories. Prefix listing can return every object under child prefixes, like `ls -R`, but an empty directory is not a separate object; some systems use a zero-byte marker to keep that location visible.

Reading an object commonly uses `get`, and writing uses `put`. Many object stores replace an object by writing the whole value rather than editing it through a file handle; some services support append, but we should not assume that behavior everywhere. Filesystem APIs such as symbolic links, locks, `fseek`, or atomic rename usually have no direct equivalent. Renaming one object often means copying it to a new key and deleting the old key; “renaming a directory” may require this for every object. If publication relies on rename, the workflow must verify the storage system’s exact semantics.

Distributed filesystems and object stores also differ in workload shape. They are commonly used for large objects and less frequent reads; key-value stores are often designed for small values and frequent low-latency access. The boundary is becoming less clear as some object stores add append operations or faster access modes; product examples in the book reflect its publication period, not a current guarantee. With a distributed filesystem, a scheduler may place a task on a node that already holds an input replica. Object storage usually separates compute from storage: data may have to cross the network, but CPU/RAM capacity and stored data can scale independently.

Batch storage has also shifted from distributed filesystems such as HDFS, GlusterFS, and CephFS toward cloud object storage such as S3. Cloud warehouses such as BigQuery and Snowflake can both store data and run batch queries, blurring the boundary between a warehouse and a batch engine. A filesystem-like API does not guarantee filesystem semantics, performance, or consistency; check the actual contract the workflow depends on.

A filesystem may provide atomic rename; an object store often represents “directories” through key prefixes, and rename may be implemented as copy followed by delete. So we should not assume renaming a folder is an atomic publish operation. One option is to write immutable output under a `run_id`, verify checksums and record counts, write a complete manifest, then update a version pointer with a transaction or conditional operation supported by the storage system. The details of blocks, replication, and consistency for each storage product belong in the storage notes; here, the key is knowing which intermediate is durable, who may read it, and when it becomes the official output.

## 11. Queue patterns compose into a workflow

**Fan-out** is where one branch splits into several; **fan-in** is where several branches converge on a later step. The table below names common queue transformations used to describe those shapes.

Chapters 10–11 of *Designing Distributed Systems* separate queue transformations into these patterns:

| Pattern | Input → output | Use it when | Distinction to preserve |
| --- | --- | --- | --- |
| Copier | One stream → multiple equivalent copies | The same item needs independent processing in several ways | Copying work does not mean all branches finish together |
| Filter | Full stream → only items meeting a condition | Some items should not continue | Filtering must be an intentional decision, not data loss |
| Splitter | One stream → streams by category | Routing email or SMS notifications | If an item needs both branches, the splitter may send it to both |
| Sharder | One stream → partitions using a sharding function | Parallelism, balancing load, or limiting failure domains | Handle skewed or failed shards |
| Merger | Several streams → one shared stream | Combining commits from many repositories into one build queue | Receiving items from sources does not prove a whole batch is complete |
| Join/barrier | Several branches → unlock after the required set completes | A downstream step needs the full dataset | Define the expected upstream set and its version |

Use the pattern that matches the business condition. A merger adds results that have arrived to one queue; a join waits for the declared set. Using a merger instead of a join can make an aggregate run on an incomplete dataset.

The book’s examples show the different shapes each pattern handles. A **copier** sends the same video input to several queues so workers can produce 4K, 1080p, mobile-sized, and animated-GIF versions. Those branches can run independently; if a later step must wait for every format, the workflow needs an explicit convergence condition. A **filter** keeps items that satisfy a predicate, such as creating promotional email only for people who explicitly opted in. In the implementation described by the book, an adapter wraps the original source and exposes only the qualifying items. An excluded item is the result of the predicate; it is not work waiting in another queue.

A **splitter** routes notifications according to the selected channel. A shipping event might go to an SMS queue or an email queue; if a recipient chose both, the same event can enter both queues. Copier plus two filters can produce this shape, but a splitter states the routing rule directly. A **sharder** divides one queue using a partition function; the book’s example sends even numbers to queue 0 and odd numbers to queue 1. Shards can limit the impact of a worker rollout: if work is divided into four shards and a bad update is detected in the first rollout phase, roughly one quarter of users may be affected. Shards can also distribute work across regions to balance resource use and avoid concentrating everything in one failure region.

Sharding must also account for queue health. Figures 11-5 and 11-6 show the routing function changing so the one healthy queue receives all new items when the other queue stops receiving work. This can keep the flow moving, but it does not prove that a failed shard finished its in-flight items or that the remaining workers have enough capacity. Monitor the load after work is redirected, define how to recover unfinished items, and do not infer exactly-once processing from the diagram. Finally, a **merger** turns several sources into one shared queue: each repository contributes commits to its own queue, and an adapter combines those sources into the single input stream for a build-and-test system. A merger combines items that have arrived; it does not establish that every repository has submitted all commits for a particular batch.

## 12. Event-driven workflows turn one stage’s result into the next stage’s work

In an event-driven workflow, an output or a “this stage finished” event triggers the next queue. The book’s signup example has two business stages. After signup, the system places users into shards across geographic failure zones; each shard sends verification email. When a user verifies the address, that event starts a separate but related workflow to complete the welcome and notification work.

The opening of Chapter 11 contrasts a simple queue, often one input to one output, with batch applications that need several steps or several outputs from one input. We connect queues so an earlier step’s output becomes the next step’s input; completion of the earlier step is the event that unlocks the next work. Showing the steps and dependencies as a DAG gives us an overall workflow instead of a set of isolated queues. This introduction appears on physical PDF p.135; detailed patterns begin in block R0136.

After verification, a **copier** creates two branches from the same user event. The first queue sends a welcome email and then ends its branch. The second prepares notification registration; two independent filters send the user to the email queue, the SMS queue, or both according to their choice. Someone who selected neither channel enters neither delivery queue. So completing the welcome-email branch does not mean notification registration has also finished. The example shows how fan-out creates independent work; deciding that the whole signup is complete still requires workflow state or a clearly defined join. The signup walkthrough begins on physical PDF p.143 and continues at the start of p.144; p.144 then opens the publisher/subscriber infrastructure section.

Publish/subscribe (pub/sub) provides a topic or queue as a meeting point between publishers and subscribers. A publisher writes a message; a subscriber receives it according to the system’s API. This is one way to connect stages, not a complete description of the DAG: a topic does not know which branches must finish, which event completes a run, or whether a business side effect has happened. Give messages an event/task/run identity; the workflow still needs an owner for its state and a plan for a subscriber receiving the same message again.

The book starts with two ways to pass output between stages: write files to a local directory for the next stage to watch, or put them on a network filesystem accessible from several nodes. The first ties the workflow to one node; the second supports multiple nodes but adds code and deployment complexity. Pub/sub replaces stages polling directories with a message-writing and reading contract. The book names Azure Event Grid, Amazon SQS, and Kafka as examples from different ecosystems; a shared topic/queue label does not mean their APIs, retention, or delivery contracts are interchangeable.

In a batch workflow, a topic commonly carries one module’s output for the next module to consume as input. If a Sharder creates three image-output shards, the workflow can use three topics—`Photos-1`, `Photos-2`, and `Photos-3`—and choose a topic with its partitioning function. These are workflow-level shards. The book’s Kafka example also creates **10 Kafka partitions inside each topic** to distribute the log and processing. Partitions divide load and establish order within each partition; in a normal consumer group, at most one consumer is assigned a partition at a time. Multiple consumer groups can read the same topic independently. Kafka retains messages in a log according to its retention policy; subscribers track their own offsets, so one read does not remove a record for another subscriber, and a consumer can move back and read a record again while it is retained. See also [queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/).

Do not confuse the partition count with the replication factor. In the book’s `--replication-factor 3` command, each Kafka partition has three replicas, including its leader; it does not mean the topic as a whole is copied into only three units. Replicas add fault tolerance, while partitions provide units for distributing load. Three replicas do not by themselves guarantee that every message is safely written before every failure: durability depends on the commit condition, acknowledgments, how many replicas remain in the ISR, and the minimum-replica configuration. In a current Kafka setup, read `acks`, `min.insync.replicas`, and ISR together.

“Reliable delivery” also needs a boundary. A Kafka consumer stores an offset so it can resume or deliberately read again. If it performs a side effect and commits the offset afterward, a failure in between can make the message get delivered again; committing before processing can lose unfinished work. Kafka transactions can coordinate offsets with output written to Kafka, but a side effect in a database or another service still needs a shared transaction or its own idempotency/deduplication design. For these details, see [Kafka records, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/), [consumer groups](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/), [replication and acknowledgments](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/), and [transactions and the exactly-once boundary](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).

A stream can buffer batch output: sequential writes fit bulk workloads, consumers can read at a rate the database can handle, several downstream systems can consume the same output, and the stream can form a network boundary between the batch cluster and production. But a stream does not provide all-or-nothing visibility for a batch by itself. Consumers need to keep a new generation out of serving queries until they receive that run’s completion marker, then publish it. Broker configuration does not replace workflow state or a publication protocol.

The book illustrates Kafka using an incubator Helm chart, `helm init`, ZooKeeper, and Kafka 0.11.0.0 images. This is a historical example of creating a topic, publishing a message, and reading it; do not use it as a current deployment guide. Kafka 4 supports KRaft only and has removed ZooKeeper. The book also contrasts stable charts, which were more thoroughly vetted and supported, with experimental incubator charts that could serve as a proof of concept or starting point. That describes the chart repositories in the book’s publication context, not the status of current charts. Producer/consumer configuration, topic lifecycle, partition assignment, consumer groups, retention, and delivery semantics belong in the messaging notes; this note keeps the key workflow idea: a topic connects one stage’s output to the next stage’s input.

The shell example creates three topics for three shards, uses a console producer to write to `Photos-1`, then starts a console consumer at `--from-beginning`. This shows that a topic can be read again from an earlier offset and lets us verify the publish/consume path; it is not yet a production worker with safe failure handling, offset commits, or side effects. A real application typically uses a client SDK to implement the stage logic.

For current mechanisms, see the [Kafka Design documentation—partitions, replication, and delivery semantics](https://kafka.apache.org/44/design/design/), the [Kafka Protocol reference—partitioning and CreateTopics](https://kafka.apache.org/protocol.html), [Topic Configurations—`min.insync.replicas`](https://kafka.apache.org/44/configuration/topic-configs/), and the [Kafka Upgrade Guide—Kafka 4 requires KRaft](https://kafka.apache.org/44/getting-started/upgrade/).

## 13. Fan-in: a join waits for all inputs; a reduce combines results

Fan-in is the path from multiple upstream tasks to one downstream task. When branches produce partitions of the same batch, we must distinguish “some results have arrived” from “the complete result set for this run has arrived.”

Suppose four partitions count orders by status. There are two different coordination patterns:

- A **join (barrier)** holds downstream work until every partition in the manifest has finished. We know the input set is complete for the final check, but latency is held back by the slowest partition.
- A **reduce** combines partial results into a smaller result, such as adding `paid=30` to `paid=22` to get `paid=52`. Reduction can happen in several levels and may start before every map branch finishes, provided the combine operation preserves the same meaning when work is split.

Join and reduce do not replace each other. Join answers “are all required inputs present?”; reduce answers “how do we combine the results that have been processed?” A provisional total can be computed while waiting, but it can only be marked complete after the manifest confirms every partition.

### Count from partial results

In the book’s example, ten workers count words from ten queues. Pages are assigned according to the last digit of the page number, so each worker counts only its part of the book and emits a local table such as `a: 50`, `the: 17`, `cat: 2`. Reduce combines the tables by word. If another output contains `a: 30`, `the: 25`, `dog: 4`, and `airplane: 2`, the merged result contains `a: 80`, `the: 42`, `dog: 4`, `cat: 2`, and `airplane: 3`. A word absent from one shard contributes zero for that shard.

Each reduce step combines two or more outputs into a new output. We can combine local results into groups, then combine those groups until one table remains. Reduce can process results that are ready while other map branches are still running; to call the final result complete, however, every expected input must eventually be processed.

### Sum and combine histograms

To calculate the population of the United States, the book first shards work by state and then by county. Each county queue emits `(town, population)` pairs. Reduce does not need to know about those two sharding levels: it takes population values and adds multiple partial results into a larger total, repeating until one national total remains. The book combines `(Seattle, 4,000,000)` with `(Northampton, 25,000)` into a partial total of 4,025,000; the town label matters less than the value being added. Addition preserves its meaning when we change the grouping or the number of reduce levels.

A histogram of family size—from zero to ten children—must retain more information than a single sum. One local histogram in the book is `0: 15%`, `1: 25%`, `2: 50%`, `3: 10%`, `4: 5%`. The book combines histograms by weighting each one by the town’s relative population. The principle to preserve is that the denominator must match the quantity being measured: if the histogram describes the share of families by number of children, weight by the number of families measured; if it describes a share of people, weight by population. Convert percentages to counts using the matching denominator, add counts per bucket, then divide by the combined sample. If the zero-child share is 15% among 1,000 families and 40% among 100 families, the combined share is `(150 + 40) / 1,100 ≈ 17.3%`, not the simple average of 27.5%. The reduce accumulator must retain enough counts and denominators for repeated aggregation to remain correct.

### Image recognition and processing pipeline

The book starts with HTTPS URLs pointing to rush-hour traffic images. The goal is to count cars, trucks, motorcycles, and vehicle colors while blurring license plates for privacy. The first stage separates plate detection from blurring into two workers. They can be packaged in one worker group, and the blur worker can also be reused to blur faces. A sharder distributes images across multiple queues to increase parallelism.

After blurring, each image is uploaded to a different location. The original is kept until every blur shard succeeds, so the whole pipeline can be rerun after a catastrophic failure. A join collects the outputs and releases work only when every declared queue/shard has finished. A copier then creates two independent branches: delete the original image and recognize vehicles in the blurred image. Deletion therefore follows the barrier that confirms the privacy-processing stage is complete.

The recognition branch is sharded again. Each queue has one worker that identifies vehicle location and type, and another that identifies color; a join combines the two outputs for each image. Each per-image result is a structure with `vehicles` and `colors` groups, for example:

```json
{
  "vehicles": { "car": 12, "truck": 7, "motorcycle": 4 },
  "colors": { "white": 8, "black": 3, "blue": 6, "red": 6 }
}
```

Reduce adds values with the same key across those structures to produce statistics for the complete image set.

The example’s barrier is dependable only if the system knows which shards are expected and handles failed tasks, duplicate outputs, and retried deletion. In a real system, a per-run manifest, durable outputs, and idempotent deletion make the diagram’s ordering an enforceable condition. A join pays the cost of waiting for the slowest branch; reduce can start sooner, but it represents the full set only after every required input has been accounted for.
## 14. MapReduce gives a standard map, shuffle, and reduce structure

MapReduce processes input shards through map, shuffle/sort, and reduce. A real job has one earlier step: read files and split them into records before the mapper runs.

| Step | Component | Example: count page views by URL |
| --- | --- | --- |
| Read input | The input format reads files from a DFS/object store and splits them into records; for a web log, each line is one record | Treat each log line as an input record |
| Map | Within a normal attempt, the mapper is called for each record and may emit zero, one, or many key/value pairs | `awk '{print $7}'` extracts column 7 as the URL key and leaves the value empty |
| Shuffle/sort | The framework groups the same key at one reducer and sorts by key | Lines with the same URL become adjacent |
| Reduce | The reducer receives the values for one key through an iterator and emits result records | `uniq -c` counts adjacent lines for each URL |

In the Unix example, the input format and reducer correspond to the parser and `uniq -c`; `awk` is the mapper. In one MapReduce job, the developer usually implements the two map/reduce callbacks. The framework handles input assignment, routing mapper output to reducers, and sorting before reduce. If the result needs a second sort — for example, ranking URLs by view count — create another job and use the first job’s output as its input.

Within a normal attempt, a mapper processes each record independently, keeps no state from one record to the next, and can therefore run in parallel across input shards. A reducer processes each key with all of its values; different reducers can work on different keys in parallel. Functional programming makes this possible: a function depends on its assigned input rather than shared mutable state. If a task fails, the framework can call it again with the same input on another node.

Raw MapReduce APIs provide control but also require developers to build operations such as joins themselves. Each job often writes intermediate files; the next job must wait for the earlier job to finish before reading them, so work cannot be pipelined continuously. Starting a process/JVM for many tasks also has a cost. This is why modern dataflow engines often run the same computations faster.

## 15. Shuffle brings related records together

In batch processing, **shuffle is not random mixing**. It is a distributed sort: repartition data by key, bring records that must meet to the same reducer, and preserve key order for the next computation.

Suppose the input has three shards and the job configures three reducers. Each input shard gets a map task; the job author chooses the number of reducers independently of the number of map tasks. For each emitted key/value pair, the framework hashes the key to choose a destination reducer. Each mapper writes a local file for every reducer, so every pair with the same key is routed to the same partition.

As it writes those files, the mapper also sorts pairs by key. If the data does not fit in memory, the framework can sort batches, spill sorted runs to disk, and merge those runs into larger files. When map tasks finish, each reducer fetches its partition from every mapper and merges the sorted files by key. Values for one key are now adjacent; the reducer receives that group through an iterator. Each reducer writes its output as a new shard on the distributed filesystem or object store.

Shuffle can therefore be expensive: data is written to mapper disk, transferred over the network to reducers, then written as output. Data warehouses may keep some shuffle data in memory, use external sorting services, and replicate repartitioned data for resilience. Implementations vary, but the key rule remains: records with the same key must reach the same place for processing.

### Joins and grouping

Suppose we want to attach each user-activity event to that user’s birth date and analyze views by age. The log mapper emits `(user_id, event)`; the user-table mapper emits `(user_id, date_of_birth)`. Shuffle sends both record types for a user to the same reducer. If the inputs contain many files, both datasets can be read in parallel by multiple mappers.

The reducer needs the profile row before that user’s events, then the events in timestamp order. This is **secondary sort**: in addition to the key used to group by user, a secondary sort order arranges records within the group by type and time. The reducer keeps one user’s birth date, walks through the events, and emits each URL with that birth date so a later job can calculate the age distribution. It does not need to make a network request to the user table for every event because shuffle brought related records to the same reducer.

This is a **sort-merge join**: both inputs are sorted by the same key, and the reducer merges them in that order. Similarly, a group-by can shuffle by URL and have reducers count views in each age group. If the inputs use different keys or partitioning rules, records that should join may reach different reducers; the job must change its partitioning or add a data-movement step.

## 16. A dataflow engine extends the DAG across operators in one job

MapReduce often breaks a workflow into separate jobs: map output is written as an intermediate, then the next job reads it again. Spark, Flink, and other dataflow engines describe multiple operators — such as filter, map, join, group-by, and aggregate — in a DAG that can run as one job. They are not restricted to alternating map and reduce stages, so they sort only where needed and can combine adjacent operators when they preserve the same partitioning.

The scheduler can see dependencies between operators and their data. It can place tasks near data, pass output through a same-machine buffer instead of writing and rereading it from DFS, start a downstream operator as soon as its input is ready, and keep intermediates in memory or on local disk. Compared with MapReduce, this often reduces I/O and process startup costs; MapReduce may instead write durable intermediates to distributed storage. If a node fails, memory/local-disk state can disappear: lineage lets the engine rebuild lost computation, while a checkpoint saves a snapshot to reduce the amount recomputed. The approaches trade compute cost for I/O and storage in different ways.

SQL is a common batch interface because users can explore data through a terminal or GUI without writing all of MapReduce themselves. A query engine parses SQL into an expression tree and then physical operators. A cost-based optimizer inspects the inputs and joins, chooses an algorithm, and may reorder joins to reduce intermediate state. The book names Hive, Trino, Spark, and Flink as examples of engines with optimizers; these product names reflect the edition’s publication era, not a current recommendation list.

SQL is not the only interface. Apache Pig describes relational pipelines step by step; DataFrame APIs express filtering, joining, sorting, and aggregation in code; JSON has query languages such as `jq`, JMESPath, and JSONPath; graph processing uses languages such as Gremlin. The right interface depends on the data shape and how users need to express the computation.

A DataFrame is a typed collection of columns and rows: values in a column follow a type, much like a relational table. Users call functions for filtering, joining, sorting, and aggregation instead of writing one large SQL query. The model is common in R and Pandas; distributed engines such as Spark, Flink, and Daft extend similar APIs to datasets larger than one machine.

| Local DataFrame | Distributed DataFrame | What changes when code moves |
| --- | --- | --- |
| Usually resides in one machine’s memory; may have a concrete index and row order | Split across workers; usually has no global row order or index like a local library | Code may run but have different performance or assumptions about row position |
| Pandas usually executes a function when it is called | Spark can translate calls into a query plan, optimize it, and execute later | Understand when work begins and when data crosses the network |

Similar API names do not imply identical semantics. Daft supports both client-side and server-side execution: small operations can run near the user, while larger data runs on a server. Apache Arrow provides a shared columnar representation for client/server data exchange. When moving from a local notebook to a cluster, check ordering, indexing, memory, network, and execution timing instead of only changing imports.

## 17. Retrying a task does not make its side effect happen once

Long-running batch jobs on commodity hardware and networks may encounter node failures, interruptions, or scheduler preemption. When a task fails, the system can discard its partial output and rerun that task on another worker instead of restarting the whole job. Preemption can be intentional for lower-priority work, not only a hardware fault, so tasks must tolerate being stopped and started again. A smaller retry unit means less recomputation, but it requires more state and coordination metadata.

Current Kubernetes documentation states that a new Pod is started when the previous Pod fails or is deleted; even with `parallelism=1`, `completions=1`, and `restartPolicy=Never`, the same program may sometimes start twice. Therefore, “Job Complete” is controller status under its completion rules, not a guarantee that an external side effect happened exactly once. Workers need to tolerate restarts, partial temporary files, and unexpected concurrent execution.

If a worker only creates an immutable artifact under a task identity, a new attempt can write its own artifact and register it only after success. If it sends email or writes money directly, it needs an idempotency key—a stable ID the server uses to recognize an already-applied request—a transaction, or a suitable commit/outbox design. A retry is safe only when the effect is repeatable, deduplicated, or governed by a clear recovery rule. See [timeouts, retries, jitter, and uncertain outcomes](/en/notes/system-design/timeouts-retries-jitter-and-hedging/).

Airflow also distinguishes DAG dependencies from data transfer between tasks: tasks run independently by default; upstream/downstream relationships determine ordering and conditions, while data exchange uses a separate mechanism. So an edge in a DAG should not be read as an unlimited payload channel.

## 18. A checkpoint records a recoverable boundary

A checkpoint is more than a line that says “we reached step 7.” It must give the next run enough information to know which work finished against which input and which output can be reused. For a batch import, it can record:

- `run_id`, a logic version, and an immutable input manifest;
- a stable task key `(run_id, step, partition_id)` and separate `attempt_id`;
- task state, attempt count, and the final error;
- output artifact/version, checksum, record count, and relevant schema;
- the expected partition set and the completed set in the same generation.

The checkpoint must be durable before downstream work relies on it. Writing a checkpoint before the output can make the system trust an artifact that does not exist. Writing output and crashing before the checkpoint can make the task run again. The latter is usually easier to handle if outputs are versioned, attempts have separate paths, and a conditional operation registers one valid artifact.

Checkpoint snapshots and lineage/recomputation are different recovery choices. MapReduce commonly writes task intermediates to a distributed filesystem and lets downstream tasks read them only after the output is complete; this tolerates preemption better but adds I/O. Spark can keep intermediates in memory, spill them to local disk when they do not fit, and use lineage to recompute lost work. Flink uses periodic checkpoints to restore state from a snapshot. Each approach trades I/O and storage costs for a different limit on how much work must be repeated. A queue acknowledgment or scheduler status is a business checkpoint only if it is updated after the output is durable, identifies the correct input/version, and observes a controlled publication boundary.

## 19. Worked example: import 12 files and rerun partition 2

Assume the `orders-2026-11-02-v1` batch has an immutable manifest of 12 files. We split it into four partitions of three files each. The pipeline is `discover → normalize(partition 0..3) → join/validate → publish`. A normalize worker does not write directly to the table served by the API; it creates output at a separate staging path.

For a trace that is easy to follow, assume exactly two worker slots, an unchanged manifest and logic version for the whole run, durable storage for staging output, and task state stored separately from worker memory. Actual processing time is not important here; we are following state when a process crashes.

| Time | State and decision |
| --- | --- |
| `t0` | Create the run ID, save the manifest, logic/schema version, and four normalize task keys. |
| `t1` | Two workers run partitions 0 and 1; the other two wait for capacity. |
| `t2` | Outputs 0 and 1 are durably written, checked for checksum and record count, then marked complete. |
| `t3` | Partition 2 dies while writing a file; no valid completion manifest exists, so partition 2 is still incomplete. |
| `t4` | The scheduler creates another attempt for the same partition 2 task key. It reads the same three files, writes an artifact for the new attempt, and registers it after validation. |
| `t5` | Partition 3 finishes. The join compares completions with the four partitions in the manifest; only then does it run aggregation and validation. |
| `t6` | Publish writes a new version and updates a pointer/catalog with a conditional operation. Consumers read only the published version. |

The partial file from the failed attempt is not considered complete output. It can be retained for debugging and cleaned up later, but downstream tasks only use an artifact referenced by a successful manifest. If the workflow resumes after the crash at partition 2, partitions 0 and 1 can be reused because their run ID, input, and code version match; they need to rerun only if an input or logic change invalidates their output.

**Change one condition:** keep the same input, DAG, and staging, but move the publish crash from before commit to just after the transaction that updates the metadata pointer commits—before the scheduler receives its ACK. The scheduler sees an uncertain result and runs the same task again. If publish uses a stable generation key based on `run_id` and compare-and-set, the retry reads that the generation has already been published and exits without applying the effect again. If we replace publish with an append operation that has no deduplication key, the same run can create duplicate records or events. What matters is whether the business commit occurred and whether the retry recognizes the same effect, not whether the scheduler received an ACK.

## 20. Fan-in readiness and publication need explicit conditions

Create the expected partition set from the manifest before workers run. A task completion should refer to `(run_id, step, partition_id, input_version, output_version)`. When tasks report completion, the coordinator checks each unique key; it must not infer “complete” from the number of messages received if one partition may report twice.

New output becomes visible to users only at a publish step. Create a new generation, validate schema, checksums, record counts, and business invariants, then update one metadata pointer using a transaction or compare-and-set with a stable generation key. If the scheduler retries after commit but before ACK, publish should look up the key and recognize that the generation is already visible instead of applying the effect again. If the storage system does not support that operation, design an equivalent publish protocol instead of assuming rename is atomic. Keep the old generation until the new one is verified so it can be restored if a logic bug is discovered.

For each step, answer three questions: “Which input version did it process?”, “Which artifact is the accepted result?”, and “What condition lets a consumer read it?” Those answers belong in durable state, not only in the scheduler’s memory.

### Moving batch output into a serving system

Batch jobs often precompute recommendations, reports, or model features; a database, key-value store, or search engine then serves them. An output file on DFS/object storage does not automatically become visible in the production read path.

Calling a database client once per record from many tasks is a slow way to load data: each record needs a network request, and the combined write rate can overload a database that also serves queries. If the job fails partway through, some external side effects may already be visible; a retry may write duplicates. “The job output succeeds or fails” applies only to output the job controls; it does not hide writes sent to another system.

One option is to send data through a stream that can batch sequential writes. It can buffer between the batch cluster and a database, let the database read at a manageable rate, and fan the same output to several consumers. It can also provide a network boundary between batch and production. But a stream does not make batch visibility atomic by itself: consumers must keep a new generation out of queries until they receive the corresponding completion marker. See [batch, streams, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/).

### Bootstrap a serving database with a bulk load

When bootstrapping a new database, create an empty generation and bulk-load files directly from DFS, object storage, or a filesystem. The book lists tools such as TiDB Lightning, Hadoop import jobs, and RocksDB SST bulk import as examples from its publication era. Loading a full generation is often fast and makes version switching easier than updating individual rows.

The trade-off is that incremental changes can be harder: a small change may require rebuilding a large amount of data. A hybrid store can support both row-level updates and full dataset swaps. Whether using a stream or a bulk loader, switch consumers only to a generation that has been validated and has a clear identity.

## 21. Batch fits work that processes datasets

Batch fits work over large datasets when each result does not need to appear immediately. The book’s examples include accounting and inventory reconciliation, scheduled demand forecasting, recommendation-model training, and financial workloads that run in batches.

### ETL and data pipelines

ETL extracts data from production, transforms it, and loads it into a downstream system such as a warehouse. ELT keeps more transformation work at the destination; this note uses **ETL** as a convenient name for both. Filtering rows, selecting fields, and many other transformations apply independently to records and can run in parallel. A scheduler schedules work, manages dependencies, and retries temporary failures; if a file has the wrong format, the team can inspect that file, fix the logic, and rerun it.

Teams can own their pipelines when metadata, data contracts, and publication rules are clear. Data mesh, data contracts, and data fabric provide organizational methods, standards, and tools for sharing data; they do not guarantee a dataset is correct. ETL pipelines and analytical queries may also share an engine — the book names Spark SQL, Trino, and DuckDB — so the boundary between data engineering and analytics can blur.

### Analytics: precomputed answers and new questions

OLAP queries often scan many records, then group and aggregate them. A lakehouse stores analytical data on a distributed filesystem or object store, while a catalog maps logical tables to files, schemas, and metadata; the book names Apache Iceberg and Unity Catalog as examples. Scheduled batch can create pre-aggregations, cubes, or data marts for repeated queries, then publish them to an OLAP engine such as Druid or Pinot.

An ad hoc query answers a specific question, investigates behavior, or debugs an issue. Analysts often run several queries as they learn more, so fast responses are valuable. SQL lets batch engines connect to spreadsheets and visualization tools; the book lists Tableau, Power BI, Looker, and Superset, with connectors such as SparkSQL/Presto or Hive/Trino. These are examples from the book, not a requirement to choose those products.

### Machine learning and graph processing

| Workload | Input | Batch output |
| --- | --- | --- |
| Feature engineering | Raw data, text, or discrete values | Numeric features in the format a model needs |
| Model training | A prepared training dataset | The trained model’s weights |
| Batch inference | A large dataset when real-time output is unnecessary | Predictions for the dataset or a test set |

Frameworks such as Spark MLlib and Flink ML provide feature-engineering, statistics, and classifier tools. Recommendation and ranking systems also use graph processing. A graph algorithm may iterate over edges, update each vertex from its neighbors, and repeat until no eligible edges remain or a metric converges. Bulk synchronous parallel (BSP), also known as the Pregel model, divides this into supersteps: workers update their partitions and synchronize before the next round. The book names Apache Giraph, Spark GraphX, and Flink Gelly as examples.

Batch also prepares data for LLMs: read raw text from DFS/object storage; extract text from HTML and fix malformed content; remove low-quality, irrelevant, or duplicate documents; tokenize and create embeddings. The book names Kubeflow, Flyte, and Ray alongside libraries such as PyTorch, TensorFlow, and XGBoost as examples from its publication period. The point here is why preprocessing a dataset fits batch, not how to train a model.

Data scientists may explore data in notebooks such as Jupyter or Hex. A notebook runs Markdown, Python, or SQL cells in sequence to create tables, charts, or other data; cells can call DataFrame APIs or a query engine. Notebooks help with exploration, while production pipelines still need clear inputs/versions, dependencies, and state to rerun.

### Warehouses, batch frameworks, and choosing between them

Warehouses began with relational queries on specialized infrastructure; batch frameworks provide general-purpose code for varied input and output formats. The two increasingly overlap: batch engines support SQL and columnar formats such as Parquet, while cloud warehouses add scheduling, fault tolerance, and shuffle. The book names BigQuery DataFrames, Snowflake Snowpark with Pandas, and Airflow/Prefect/Dagster integrations as examples. Product capabilities change across versions.

Choose by workload, cost, convenience, implementation effort, and availability. Row-by-row computation can be inefficient on columnar storage; iterative graph work, complex ML, or image/audio data can be difficult to express in SQL. A large organization may use several systems; a small team may need only one.

The chapter ends by contrasting **bounded** and **unbounded** input: a batch job has a defined dataset to process and can finish; a stream continues receiving records and has no natural completion point. Streaming therefore needs its own rules for state, freshness, and replay; broker and stream-processing details are covered in [batch, streams, and data integration](/en/notes/messaging/batch-stream-models-and-data-integration/).

## 22. Choose a queue, DAG, join, or stream based on the question

| Need | Suitable mechanism | What else it needs |
| --- | --- | --- |
| Many independent items, each processed according to state | Work queue | Identity, claim/lease, retry, concurrency, and deduplication |
| Several computations depend on each other’s output | DAG/workflow scheduler | Output versions, dependency readiness, and retry granularity |
| The final result requires every partition | Join/barrier | Expected set, generation, and failed-shard policy |
| Combine partial counts | Reduce | A valid multi-level combine rule |
| Continuously react to new events | Stream/event processing | Offsets/checkpoints, ordering, and long-lived state |

These mechanisms can appear together. A DAG may use a queue to assign each partition, a dataflow engine to run map/shuffle/reduce, and a transaction to publish the result. The tool name should not replace an answer about identity, state, retry, and the output boundary.

## 23. Check yourself

**1. Four partitions have reported three completions, but one message was delivered twice. Can the join start because it received three messages?**
No. It must compare unique completion keys with the four partitions expected by the manifest. Three messages might represent only two partitions.

**2. Why can a queue grow even when it has 100 workers?**
Effective throughput still depends on per-task duration and downstream resources. If long-run arrivals exceed completion capacity, the queue keeps growing; more workers help only when the bottleneck can use parallelism.

**3. A Job reports Complete. Can we conclude the worker’s money-transfer function ran once?**
No. A controller may start the same program more than once, and Job status does not include the atomicity of an external side effect. The business boundary needs idempotency or a transaction.

**4. A merger receives output from two shards first. Can it run the final total report?**
Only if the report is defined over the subset already present. If it needs the full total, use a join over the expected set; a merger gathers arriving data but does not confirm that the whole batch is complete.

**5. How should an artifact be handled if a task dies after writing output but before checkpointing?**
Do not let downstream tasks read an artifact that has not been accepted. Write to an attempt/version-specific path, validate it, and register one valid output through a durable conditional operation.

**6. Why are versioned outputs easier to recover when batch code has a bug?**
The original input is unchanged and the old output remains available. We can rerun corrected logic on the same snapshot, compare generations, and switch consumers to the correct one.

**7. Can retrying one DAG node make a downstream task use old data?**
Yes, if downstream reads an unversioned output name or the DAG does not invalidate dependent nodes. Tie each output to run, input, and code versions; when an upstream output changes, recompute affected downstream results.

**8. Where should the checkpoint go to avoid losing or duplicating work?**
Persist the input boundary and logical identity; mark a task complete only when its output is durable and discoverable; distinguish attempts; verify every expected partition before fan-in; and publish a generation with an idempotent or atomic operation supported by the storage system. Side effects outside that boundary need their own deduplication or transaction.

## Foundational reading

- Sam Newman, *Building Microservices*, Chapter 11, PDF p.240: multiple workers can share a work backlog; task semantics and processing capacity determine how work is divided.
- Sam Newman, *Building Microservices*, Chapter 11, PDF p.241: a durable backlog lets workers stop or scale down so work finishes later instead of disappearing; this requires persistence, correct acknowledgment/retry behavior, and resilient broker operations. The book also describes reusing idle compute overnight for reports.

- *Designing Data-Intensive Applications*, 2nd ed., Chapter 11, “Batch Processing,” physical PDF pp. 475–510.
- *Designing Data-Intensive Applications*, 2nd ed., Chapter 5, “Durable Execution and Workflows,” physical PDF pp. 211–212: task graph, orchestrator/executor roles, and replay from durable RPC/state history.
- *Designing Distributed Systems*, Chapters 10 “Work Queue Systems,” 11 “Event-Driven Batch Processing,” and 12 “Coordinated Batch Processing,” physical PDF pp. 124–157.
- [Kubernetes Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/) — retries, Indexed Jobs, and the possibility that the same program starts again.
- [Airflow Tasks](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/tasks.html) — task dependencies, task instances, and retries; data exchange between tasks is a separate mechanism.
- Next: [timeouts, retries, jitter, and uncertain outcomes](/en/notes/system-design/timeouts-retries-jitter-and-hedging/).
