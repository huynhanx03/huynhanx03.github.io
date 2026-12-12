---
title: "State Stores, Checkpoints, and Recovery"
category: "Messaging"
tags: ["messaging", "stream-processing", "state-store", "checkpoint", "recovery"]
description: "Understand why state, input position, and output must recover from the same boundary; trace an aggregation worker from checkpoint through partition reassignment."
updated: 2026-11-15
translationKey: "messaging/state-stores-checkpoints-and-recovery"
draft: false
---

An aggregation worker receives page-view events and counts views for each shop. For every event, it updates a local total and writes a result to another data store. The worker owns partition `P2` when its machine fails. A new worker takes over. It needs to know two things at the same time: the current total, and which event to read next.

If it restores a total of `70` but resumes after an unapplied `+30` event, the result is short by 30 views. If it restores a total of `100` but reads that `+30` event again, the result becomes 130. Recovering a stateful stream is therefore more than reopening a file. The system must restore state and input position so that both describe the same processed history.

This note moves from state stores to checkpoints, changelogs, failure recovery, and partition ownership transfer. The numbers are intentionally small so we can trace each step; they are teaching values, not measurements from a running system.

## 1. A stateful worker is answering questions about its past

A worker does not always turn each event into an independent result. It may need to remember a total per key, events waiting to be joined, IDs already seen for deduplication, or windows that have not closed. The current result depends on earlier input.

We call information that must survive across events **state**. When a worker processes a new event, it reads old state, applies a business rule, and produces new state. For a simple sum:

```text
new state = old state + event value
```

The calculation is correct only if each event is applied the right number of times and in the order required by the data contract. A restart can replay input, reassignment can move state to another machine, and a deployment can change how state is interpreted. Recovery must account for all three.

## 2. Distinguish state, the input log, and output


These three kinds of data are often grouped under “job data,” but they answer different questions.

| Component | Question it answers | Example |
| --- | --- | --- |
| Input log | Which events happened, and where can we read them again? | A Kafka topic containing `PageViewed` events |
| State store | What does the worker currently know so it can continue computing? | `shop-7 → 70 views` |
| Output | What result has already been published to another system? | An aggregate row in a database or output topic |

An input log may preserve business history. A state store is often a summary or intermediate structure used for fast processing. Output is what an external system has already observed. We may be able to rebuild state from the input log, but that does not undo an output write or its side effect.

A **state store** is where a processor reads and writes state while it handles records. It may live in memory, on local disk, or behind an external service. Storage location affects latency and recoverability, but it does not change the underlying question: through which input has this state been applied?

Batch fault tolerance can divide finite input into independent tasks. If a task fails, the framework retries it on another machine, discards that attempt’s separate output, and exposes output only after the task succeeds; immutable input lets the retry produce the same visible result. An unbounded stream has no “all input processed” point at which to publish everything. The next book pages develop different solutions; for now, the key is that stream recovery must define checkpoint/state/input and output boundaries instead of restarting the entire history.

## 3. Local state stores make processing fast, but local disks are not safe replicas


State is often partitioned by key. The worker that owns `P2` may keep its keys in RocksDB or another local store. Reads on the same machine are usually faster than a network call to a database; with a disk-backed engine, state may also exceed the process heap.

This is the key difference between an internal and an external store.

Figures 14-4 and the following discussion in *Kafka: The Definitive Guide* apply this to stock prices: a partition key sends every event for one symbol to the same state owner, where the processor keeps the minimum, sum, and count for its daily statistics. A local store needs enough resources; spilling to disk increases latency. The book uses embedded RocksDB on local disk as its example, then writes state changes to a compacted changelog topic so a replacement task can rebuild state before processing new input after a rebalance. This is an implementation example from the book’s period; it does not mean every Kafka Streams state store must use RocksDB. An internal store belongs to the processing instance's lifecycle and may use memory or disk; an external store sits outside the processor and often requires a network round trip. Locality can change throughput substantially: the book illustrates that a random SSD access of about 65 microseconds corresponds to a theoretical maximum of roughly 15,400 sequential reads per second on one thread; if the same read path crosses a network volume with a 1 ms RTT, its example falls to about 939 reads per second. RAM can serve millions of reads per second. These figures compare access latency in the book's example; they are not benchmarks guaranteed for every device. Concurrency, cache hit rate, queueing, serialization, and record size all affect actual throughput.

A “local” disk may still be a network-attached volume. If the volume can be detached from a machine's lifecycle and attached to a replacement node, the service may resume from the state already on the volume instead of rebuilding everything from the changelog. That can reduce downtime and support on-demand nodes. But internal state is often limited by volumes defined at runtime. Changing volume size or count commonly requires stopping and restarting the service, and some platforms allow only growth; shrinking a volume may require deleting data. With cyclical traffic, reserving enough disk for the peak can waste capacity and money during quiet periods.

The trade-off is that a machine’s disk can fail, a container can be replaced, or another worker can receive the partition. Local state is therefore usually a working copy, not the only source of truth. The system needs another way to recreate it: a durable checkpoint, a changelog, a standby copy, or replay from the input log.

Not every state needs the same recovery mechanism. A small counter may be cheap to recompute from a retained log. A large state store may need snapshots to avoid reading months of data again. State containing a manual correction may need longer-lived storage because replaying input cannot recreate an out-of-band decision.

There are two broad ways to protect state. Keeping it in a replicated remote datastore lets workers share it, but querying that store for every message can be slow; keeping state local and replicating periodically can reduce round trips but adds restore time. The book names Flink snapshots to a distributed filesystem, Kafka Streams changelog topics with compaction, and VoltDB redundantly computing each input on several nodes as publication-era examples. If state is only an aggregate over a short interval, replaying that interval may be cheaper than restoring a snapshot; a CDC-maintained database replica can be rebuilt from a compacted change stream when only current state is needed. The choice depends on network latency, bandwidth, disk I/O, state size, and recovery time; no storage strategy wins for every workload.

## 4. A changelog records state changes, not necessarily business history

A **changelog** is a log of state updates. For keyed state, it might record that `shop-7` changed from 70 to 100. If the log is held on a broker or other durable storage, a new worker can read it to rebuild a local store.

A changelog and an input log are not automatically interchangeable. The input log might contain each `PageViewed` event; the changelog might keep only the latest aggregate value for each key. If the changelog is compacted, older values may disappear. That can be enough to reconstruct **current state** for some stores, but it cannot answer every historical question or recalculate state with a new algorithm.

Figures 7-2 and 7-3 show the recovery path: the state table represents current values, the changelog records key/value updates, and a new task reads the changelog portion for its partition to recreate the store. When only current state is needed, a compacted changelog can discard older values and keep the latest value for each key. Decide the goal first: restore the current view, or preserve history to run different logic again. A compacted changelog used for the second goal may have already discarded required data.

Tombstones or delete records are part of the restore contract too: ignoring them can resurrect a key that was deleted. In a window store, keys commonly include window information, so retention and cleanup also affect which state can still be rebuilt.

## 5. A checkpoint is a snapshot of state paired with its input positions


A **checkpoint** is more than a copy of state. It must pair operator state with the corresponding positions in each input source. During recovery, the worker resumes from those positions and replays only what lies after the snapshot boundary.

Imagine checkpoint `C7` contains:

```text
partition P2: next offset = 105
shop-7 state: views = 70
```

The next offset being 105 means that state 70 already reflects events through offset 104. These values belong together. Saving only `offset=105` does not tell us how far the state was updated; saving only `views=70` does not tell us which event to read next.

Here, `offset=105` is a source position stored in the same checkpoint as state; it is not necessarily a consumer offset committed separately to the broker. If offset and state are committed in separate operations, a crash between them creates the mismatch examined below.

For a job with many partitions and operators, a checkpoint is a distributed snapshot: a set of input positions and operator states at one logical processing boundary. It does not have to be one file or a wall-clock instant when every machine stops at once.

A **microbatch** design divides a stream into finite batches and processes each as a small batch job. The book’s example uses roughly one second as a compromise: smaller batches increase scheduling and coordination overhead, while larger batches delay visible results. On failure, the system can return to the latest completed checkpoint and discard framework-managed output produced after it. Another approach takes periodic snapshots marked by barriers in the stream; the barrier creates a consistent boundary without requiring a fixed window size. Both approaches protect only output still managed by the framework’s protocol; an external side effect needs its own contract.

## 6. Multiple inputs need a consistent boundary, not a handful of nearby numbers

Suppose an operator reads from partitions `P2` and `P8`. If a snapshot says it has read through offset 105 on `P2` while the state is still missing event 104, and says it has read through offset 210 on `P8` after applying event 210, the snapshot does not describe a valid processed history.

In Flink, checkpoint barriers move through the processing graph to mark a boundary. An operator with multiple inputs aligns the barriers: it records state after processing the pre-checkpoint portion from each input, without including post-checkpoint records in that same snapshot. This creates a **consistent cut** between source positions and operator state.

If an engine skips alignment so it can keep running while an input is slow, it may need to include in-flight channel data in the snapshot. This can reduce the wait for barriers but makes the checkpoint larger. It is an engine-level trade-off, not a reason to combine unrelated offsets and call them a consistent snapshot.

## 7. A checkpoint is usable only after it completes

A checkpoint commonly passes through several stages: a coordinator starts it; sources record positions; barriers pass through operators; operators snapshot state; state is written to checkpoint storage; tasks acknowledge completion; and the coordinator marks the checkpoint successful.

While a checkpoint is in progress, a task can fail or a state write can fail. A partial snapshot is not a safe recovery point. Recovery uses the latest **completed** checkpoint allowed by the engine’s policy; records processed afterward are read again from the source.

A state backend may write snapshots asynchronously so the stream can continue while data is flushed to storage. “Asynchronous” does not mean the system can declare the checkpoint complete before all required pieces are durable. Metadata and state files must also remain available long enough for a future restore to use them.

## 8. Trace `P2`: why C7 must contain both the offset and the total

Before offset 104, `shop-7` has 70 views. The event at offset 104 has already been added to state. Checkpoint `C7` completes with `nextOffset=105` and `views=70`.

The worker then reads offset 105, whose event contributes `+30`, and updates its in-memory state to 100. No newer checkpoint has completed when the machine fails. The replacement worker restores `C7`: state returns to 70 and reading resumes at 105. It reads offset 105 and computes `70 + 30 = 100`. No state contribution is lost or counted twice.

What matters is not whether the event ran in the old process. What matters is whether the chosen snapshot contains both the event’s effect and the input position that has passed it.

## 9. Pairing an offset with the wrong state causes two different failures

| Restored state | Next input position | Result for `+30` at offset 105 |
| --- | --- | --- |
| 70, offset 105 not yet applied | 105 | Correct: read the event and add it, yielding 100 |
| 70, offset 105 not yet applied | 106 | Lost event: skip offset 105 and keep 70 |
| 100, offset 105 already applied | 105 | Repeated event: total becomes 130 |
| 100, offset 105 already applied | 106 | Correct: the event is in state and is not read again |

This is why “commit offsets periodically” and “persist state periodically” need to be one protocol or one transaction boundary. Separate writes can leave a mismatched pair if the process dies between them.

## 10. A crash between steps reveals the missing boundary

Think of one event as a sequence: read input → update state → write output → save checkpoint/offset. If the system cannot make all of this atomic, we need to know what happens after each possible crash: replay, skip, roll back, or write idempotently.

| Failure point | Reasonable recovery | Risk to handle |
| --- | --- | --- |
| Before state changes | Read the event again | Usually safe if there was no external side effect |
| After state changes but before checkpoint completion | Return to the old checkpoint and replay | New local state must be discarded or rebuilt; do not pair it arbitrarily with an old offset |
| After an external output write but before the checkpoint | Replay may write the output again | The sink needs idempotency/transactions, or a duplicate-and-correction contract |
| Offset advances but state is not durable | Required input can be skipped | The result may be lost |
| The process fails while a checkpoint is being written | Use the previous completed checkpoint | An incomplete snapshot must not be treated as a restore source |

Correct recovery depends on the engine, connector, and sink. This table is a framework for asking the right questions; it does not replace each system’s concrete guarantee contract.

## 11. A checkpointer can be framework-managed or owned by application code

The **Checkpointer** pattern keeps input progress together with the state already computed. Frameworks such as Flink or Spark Structured Streaming commonly manage the checkpoint cycle and job metadata. A custom consumer can commit offsets itself, while a library such as the Kinesis Client Library stores checkpoints in an external service.

The book describes two separate axes. The first is **who manages progress storage**: the framework handles job metadata, or the application uses its data-source SDK to persist checkpoints. The second is **who decides when progress is written**: the library takes checkpoints on a configured schedule, or application code explicitly calls a commit operation. Do not treat “framework versus SDK” and “automatic versus explicit” as the same choice; they answer different questions.

The book's examples show what each checkpoint preserves. Spark Structured Streaming writes the offset range processed by each trigger together with running state, such as a window aggregate, to `checkpointLocation` ([Spark 4.3.0 documentation](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html)). Flink snapshots input positions and operator state consistently; after a failure it restores the latest completed checkpoint and replays the source from the corresponding positions. The source must support rewind, and end-to-end guarantees also require the sink to participate ([Flink 2.3: stateful recovery](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/stateful-stream-processing/), [source and sink guarantees](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/datastream/guarantees/)).

With data-source SDKs, Kafka stores a consumer group's committed offsets in the compacted `__consumer_offsets` topic, while a Kinesis Client Library checkpoint is associated with a shard in a DynamoDB lease table ([Kafka 4.4: offset tracking](https://kafka.apache.org/44/implementation/distribution/), [KCL: DynamoDB metadata tables](https://docs.aws.amazon.com/streams/latest/dev/kcl-dynamoDB.html)). These are source positions and shard-ownership metadata; they do not automatically persist every piece of application state. KCL table layouts can change between versions, so check the documentation for the version you run.

When an application manages this itself, it must choose where offsets live, where state lives, how to recover, how to handle a new assignment, and in what order to write. A durable offset does not make state durable; durable state does not reveal which offset was applied. Both must describe the same processing progress.

For a consumer that writes only idempotent output, checkpointing after the output tends toward at-least-once: a failure before the offset commit causes the event to run again. Committing the offset before writing tends toward at-most-once: a failure after the commit can leave the result missing. Choosing the order is a decision about data loss versus duplication, not a minor code optimization.

## 12. An internal checkpoint does not automatically protect external output

A checkpoint can restore internal state correctly while an external database still receives the same write twice. Suppose the worker has sent `views=100` but fails before checkpoint C8 is acknowledged. After starting from C7, it replays `+30` and sends the result 100 again.

If the sink receives “increment by 30,” a duplicate raises the total to 130. If it receives an upsert such as “current value is 100” with a stable revision, repeating that write may leave the result unchanged. If the sink participates in the checkpoint/transaction protocol, it may commit output only when the corresponding checkpoint completes. The right option depends on the sink and connector.

Trace the boundary from source to state to sink. “Exactly-once state” means state changes are restored as one logical application within the selected model; it does not mean the user function ran only once or every external HTTP call happened once. The companion note on [Kafka transactions and exactly-once boundaries](/en/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) examines transactions, idempotency, and external systems in more depth.

Another option is to let the database own both business state and the authoritative input position. The consumer reads from the position stored there; one local transaction updates state and offset together. If the transaction times out or fails, the service discards the uncommitted result, stops consuming until the database recovers, then resumes from the last known-good offset. This aligns state and input progress inside the database boundary; it does not make an event published to a broker outside that transaction exactly-once.

## 13. Recovery means restoring the right progress, not just loading a file

A reliable restore involves at least these decisions:

1. Select a completed checkpoint or snapshot that matches the job and state version.
2. Read its metadata to find which state belongs to each operator/key group/partition and which source positions go with it.
3. Recover state from the snapshot, a reusable local store, a changelog, or replay, depending on the engine.
4. Assign input splits or partitions to new owners and prevent the previous owner from continuing to write as if it still had ownership.
5. Recover the transaction/sink boundary if the connector supports it; otherwise, let the sink handle replay through idempotency or a duplicate contract.
6. Resume processing only after the task state has caught up to the position required by its assignment.

If step 2 is missing, the worker may read the wrong input range. If step 4 is missing, two workers may write the same partition. If step 5 is missing, output can be duplicated even when internal state restores correctly.

## 14. Partition reassignment must move state and write authority

When worker A fails, a coordinator can assign `P2` to worker B. B usually needs the state for `P2` before processing can continue. Kafka Streams restores task state from changelogs; Flink maps keyed state from checkpoints by key group; another system may use leases, an offset table, or its own snapshots.

Each instance materializes only the partitions assigned to it. During a consumer-group rebalance, a partition is revoked from its previous worker; state no longer belonging to that assignment can be removed to avoid leaked storage and two copies appearing to be current sources of truth. The new owner must obtain the matching state—usually from a changelog or by rebuilding from input—before continuing the computation. A partition assignor can use known partition-to-instance mappings to favor a worker that already holds a warm copy.

If B starts with stale state and processes new offsets, its result is wrong. If A has not really stopped and still sends output, A and B may both write. An ownership mechanism therefore needs fencing, epochs, leases, or an equivalent protocol so the system rejects a writer that has lost ownership. The names differ; the goal is to prevent a new assignment from creating two valid owners at once.

When the number of workers changes, state may also need redistribution. Partition keys, key groups, snapshot mapping, and output keys are then part of the design, not just a matter of adding machines.

With a state store outside the processor, a new instance may only need to reconnect to the durable store with its credentials instead of copying local files. But restarting the process does not restore that database’s backups, replicas, or scaling capacity. An external store has its own lifecycle and recovery plan; you still need to verify that the state it serves matches the current input position and ownership.

## 15. Choose a recovery source: local state, changelog, or input replay

| Recovery source | Strength | Limitation |
| --- | --- | --- |
| Surviving local state | Can restart quickly without downloading all state again | Lost with the machine or volume; its offset metadata must still match |
| Durable checkpoint/snapshot | Restores a consistent cut of operator state and input position | Snapshot creation costs I/O and storage; metadata, serializers, and retention matter |
| State-store changelog | Rebuilds a local materialization from state changes | Can be slow; a compacted log may not preserve business history |
| Input-log replay | Recomputes state from original events and can apply new logic | Takes time, requires retained input, and needs output isolation or idempotency |
| External store’s native snapshot | Restores external state using the database’s own tooling and lifecycle | The snapshot may not contain matching stream offsets; both must form one consistent boundary |
| Rebuild an external store from input or a changelog | Does not depend on an old backup and can recreate a projection | Network bandwidth, destination capacity, and rebuild time may exceed the recovery SLA |

Systems often use several layers: keep local state to shorten restarts; use a durable changelog or snapshot for machine loss; retain the input log long enough for backfills or logic fixes. Do not call them interchangeable when their recovery goals differ.

If a consumer uses a deduplication table to remember applied events, that table is state that needs a backup too. After machine loss, restore or rebuild the required deduplication IDs before receiving new input; if processing resumes too early, a redelivered event may look new and change business state again.

Scaling out and recovering from failure have the same first requirement: a new instance must materialize the state its topology needs before processing new events. Otherwise, joins or other stateful calculations run against an incomplete view. With a suitable changelog, reading it is often faster than replaying the entire source history; without one, the input log must be retained long enough and replayed in order.

For an external database, three recovery paths are common. **Replay the source** by resetting every input position and rebuilding state from the beginning; this is usually the slowest path, but it can be reproducible when the original events are retained. Because replay may emit the entire output again, write to a new generation/table/topic or use an idempotent contract, then switch readers when the new result is ready. **Rebuild from a changelog** by creating a fresh store and loading all required state before resuming the stream; this avoids rerunning all business logic but can still be network-intensive and must meet the recovery objective. **Restore a native snapshot** for a usually faster path, but the database snapshot and stream offsets must match. If state updates are idempotent, replay may begin a little before the snapshot’s position to reduce the risk of a gap, accepting some duplicate applications. If updates are not idempotent and duplicates are unacceptable, persist the partition offsets atomically/consistently with the snapshot, then restore them as a pair.

## 16. Rebuilding and migrating solve different problems

**Rebuilding** reprocesses source data to compute state again. It is appropriate when old logic was wrong or we want to change how state is derived. It requires enough input retention, an acceptable replay time, and an output strategy such as a separate generation/table/topic or idempotent keys so the new result does not mix with the old one.

**Migrating** transforms current state from an old schema or format to a new one. It can be cheaper than a rebuild when state is very large and the underlying logic has not changed. In return, the migration must handle every old state shape, missing values, tombstones, and invariants. If the old state already contains a result computed with incorrect logic, migration usually preserves the mistake in a new format.

**Restoring** brings a job back to a saved snapshot or changelog so it can continue under the same processing logic. Restore does not necessarily repair data; migration does not necessarily roll back to an earlier time; rebuild may change the whole result. State the goal before choosing an operation.

When business logic must change, a rebuild often means stopping the service, rewinding every input to the beginning of the range to be recomputed, deleting old intermediate state/changelogs, and creating new state and output under the new logic. The new output belongs to a new generation; it is not necessarily a duplicate of the old output when its meaning or format changed. This works only if the source is retained long enough and the replay fits the SLA. If the change is only a nullable schema field, migration may be faster; complex migration can miss old state shapes or create invariants that differ from a rebuild. Test it against representative data and compare it with a rebuild before choosing it.

## 17. Periodic checkpoints and savepoints support different operational needs

In Flink, periodic checkpoints mainly support automatic failure recovery. A savepoint is usually triggered by an operator for a planned stop, upgrade, topology change, or rescale. Both hold state snapshots, but their lifecycle, cleanup, and operational purpose differ.

A savepoint is useful for carrying state across a planned change. It does not guarantee that the new job is compatible with old state: operator identity, serializer, key-group mapping, and schema still need to match or be migrated. A checkpoint is not a permanent backup either if policy deletes it when the job stops.

Do not answer “can I roll back this deployment?” with “we have checkpoints.” Ask how long the snapshot remains, which code can restore it, what output has already committed, and whether replay can repeat a side effect.

## 18. State schema and code changes are part of recovery too

A snapshot is useful only if new code can read the stored state. Changing a data type, serializer, operator name, key partitioning, or field meaning can make a restore fail—or worse, succeed while computing the wrong result.

Before a change, classify state as compatible, migratable with a verifiable transformation, or requiring a rebuild. In Flink, stable operator UIDs help map old state to the matching operator; Kafka Streams has its own store names and changelog formats. These are framework-specific details, so check documentation for the target version rather than inferring behavior from naming alone.

Changing business logic while keeping the same schema does not mean old state is still correct. If an old total includes bots due to a flawed filter, adding `filterVersion=2` does not remove those views. A semantic change may require replaying the source or a migration with enough information to correct the result.

## 19. Checkpoint frequency changes both incident cost and normal operating cost

More frequent checkpoints usually reduce the amount of input that must be replayed after a crash, but they add snapshot work, storage writes, metadata, and coordination across tasks. If a new checkpoint cannot finish before the next one starts, the system may build up load or discard a checkpoint attempt.

Less frequent checkpoints reduce routine overhead but increase replay time, source load, and the output range that may need to be processed again. Choose an interval based on recovery-time objectives, state size, input rate, replay capacity, and sink guarantees—not only because a default is “common.”

Example 3-26 in the book shows Spark writing metadata for each micro-batch, then contrasts that with time-based Flink checkpoints. These are two ways to trigger checkpoints, not a ranking of delivery guarantees. Current [Spark documentation states that `foreachBatch` provides at-least-once writes by default](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html); `batchId` can be used to deduplicate if the computation is deterministic and the sink write supports it. So assess whether the source can replay, which state is restored, and how the sink handles retries instead of inferring exactly-once from the checkpoint schedule alone.

Retention also needs a deliberate policy. Deleting snapshots too early removes recovery points for a prolonged incident; keeping every snapshot forever increases storage costs and operational confusion. Retain the points that match recovery needs and define cleanup clearly.

Example 3-27 sets a 30-second checkpoint interval, selects `EXACTLY_ONCE`, and retains externalized checkpoints when the job is canceled (`RETAIN_ON_CANCELLATION`). These are three separate choices: snapshot frequency, checkpoint consistency mode, and snapshot lifecycle. In Flink, `EXACTLY_ONCE` describes consistency of state in a checkpoint; by itself it does not guarantee that an external sink sees each side effect only once. Flink 2.3 documentation says this option retains checkpoint state when the job is canceled or fails; after cancellation, the operator must clean up the checkpoint state manually. Read the configured lifecycle for each shutdown state, and decide which snapshots remain, who removes them, and when they are safe to delete.

The book also describes Spark 3.4 asynchronous progress tracking as experimental at the time of publication; it says the open-source Spark release then did not support state stores with this mechanism. Support changes by version and execution mode: Spark 4.3.0 documentation limits micro-batch asynchronous progress tracking to stateless queries using the Kafka Sink, and warns that it does not guarantee end-to-end exactly-once because offset ranges can change after a failure. This is separate from Spark Real-time Mode; in the 4.3.0 documentation, asynchronous progress in Real-time Mode also applies only to stateless queries, while stateful queries update progress synchronously. Do not infer delivery guarantees from “async” or throughput; check the exact mode, sink, and version in use.

## 20. Alignment, backpressure, and unaligned checkpoints

With aligned checkpoints, an operator waits for barriers from its inputs so the snapshot does not mix events on opposite sides of the boundary. If one input is slow due to network delay or backpressure, alignment time can grow. Long waits slow checkpoints; a timeout can fail an attempt.

An unaligned checkpoint can include in-flight buffers or channel state to reduce alignment waits in a congested pipeline. The trade-off is a larger snapshot and more in-flight data to process during recovery. It is a tuning option for a particular workload, not a free shortcut or a guarantee that every checkpoint will be faster.

When checkpoints slow down, separate the time spent starting, aligning, writing state, and completing. One total duration does not identify the bottleneck. Backpressure, large state, slow storage, checkpoint concurrency, and skewed tasks can produce different symptoms.

## 21. Standbys and warmup trade resources for recovery time

A standby replica keeps state close to its current owner. If the owner fails, the replacement already has a recent copy and has less to restore from scratch. Kafka Streams provides standby/warmup tasks and an acceptable recovery lag that helps determine when an instance has caught up enough to receive an active task.

Figure 7-5 shows three instances with two copies of each state partition: one leader used by the join and one hot replica on another instance. Each replica tracks its own offset so the system can tell how far it has caught up with the leader. In the figure, instances 0 and 1 process the two partitions of stream B; instance 1 keeps a hot copy of state A-P0, while instance 2 keeps a hot copy of A-P1 even though it is doing no other event-processing work. The number of instances therefore need not equal the number actively doing the main work: some capacity may be reserved for takeover.

When instance 1 stops in Figure 7-6, the consumer group rebalances its partitions and the assignor favors an instance that already has the hot replica. Instance 2 can take over B-P1 processing using its copy of A-P1 instead of waiting to rebuild that state from scratch. Once processing resumes, missing hot replicas must be rebuilt from the changelog to restore the chosen replication level. Replicas reduce waiting time but do not remove cost: they need disk, changelog traffic, and continuous state updates; if a replica has fallen too far behind, takeover still has to wait for catch-up.

The trade-off is additional disk, network, and state-update work; a full standby can roughly double local state capacity. If a replica is lagging, failover may still wait for restoration. A configured replica count does not prove availability; measure lag, failure-domain placement, and takeover time.

Choose standbys against a recovery-time target and an acceptable cost. For small state, replay may be fast enough. For large state and a short resume target, warmup or standbys may be worthwhile—but local storage and the broker changelog must also handle their load.

## 22. “Restoring the right state” does not mean “every side effect happens once”

An engine may replay events after a checkpoint. Replay is a normal recovery mechanism, not necessarily a bug. The important guarantee is whether the final state and observable output meet their contracts.

If the sink only appends, replay may create duplicates. If the write is `set current value` by key and revision, it can be idempotent. If output and offsets commit in one transaction, the boundary can be tighter. External systems such as email, HTTP calls, or another service that does not join the transaction still need idempotency keys, deduplication, or compensation.

Read “exactly-once” with an explicit scope: exactly-once in the engine’s state, in a transaction-protected topic, or through an external sink as well? Without that scope, two teams can use the same phrase and expect different behavior.

## 23. When recovery is slow, find what is waiting instead of only raising a timeout

| Symptom | What may be happening | What to compare |
| --- | --- | --- |
| Restore reads many changelog records but state changes slowly | A store must be rebuilt remotely or a replica is far behind | Restore bytes/offsets, changelog throughput, reusable local state size |
| A checkpoint takes a long time before writing completes | Barrier alignment or one slow task | Alignment duration per subtask, backpressure, input skew |
| Snapshot writes are slow | Large state, I/O or storage bottleneck, or competing checkpoints | Snapshot bytes, upload duration, storage latency, concurrent checkpoints |
| A task owns a partition but does not process it | Waiting for state catch-up/restore or a lease | Recovery lag, state restoration, assignment/ownership transitions |
| Output spikes after restart | Replay, a non-idempotent sink, or a mismatched offset/state boundary | Restored checkpoint, source positions, transaction/commit logs, output keys |

Record the checkpoint ID, source positions, task/partition owners before and after, restore time, changelog lag, sink commit status, and code/serializer version after an incident. “The worker restarted successfully” does not tell us whether recovery was correct.

## 24. A good recovery plan states order, scope, and limits

Before operating the job, write down answers to these questions:

1. Which sources can replay, how long is data retained, and does an offset mean “processed through” or “read next”?
2. Which state, positions, channel data, and sink metadata are included in a checkpoint?
3. Which completed checkpoints are eligible? Do retention and cleanup preserve the needed recovery points?
4. When a partition moves, does state come from a local copy, changelog, snapshot, or replay? When may the new worker start?
5. How is the old writer fenced after it loses ownership?
6. Can output be replayed? Does the sink use transactions, idempotent upserts, or another duplicate-detection rule?
7. When code or the state schema changes, will we restore, migrate, or rebuild—and what condition stops the operation for manual handling?
8. What are the recovery-time objective and maximum acceptable replay volume?

If a recovery plan cannot answer one of these, there is a boundary left to design. Technology names and a job’s `RUNNING` status do not fill that gap.

## 25. Change one condition to see why output needs its own contract

In the `P2` example, the worker has added offset 105 and its in-memory state is 100. The database then receives `increment views by 30`. The machine fails before C8 is marked complete. After restoring C7, state returns to 70 and the event is read again.

If the database receives the increment again, its total increases twice. But if output is `shop-7, revision=105, views=100` and the database accepts only newer revisions, a repeated write does not add another 30. Or the sink can keep an uncommitted transaction open until the matching checkpoint completes.

The internal state can look the same after restore in both cases; the difference is the output contract. That is why checkpoint and sink guarantees must be traced together, without treating them as one mechanism.

## 26. Choose between restore, replay, and rebuild

| Goal | Starting approach | Question to answer |
| --- | --- | --- |
| Continue after a worker/process failure | Restore the latest eligible completed checkpoint | Is the snapshot accessible and compatible with the code? |
| Recover lost local state | Restore from changelog/standby or replay | Is the changelog complete, and is the recovery lag acceptable? |
| Correct state-computation logic | Rebuild or a justified migration | Is historical input retained, and how will old output be replaced or reconciled? |
| Planned version change or rescale | Savepoint/migration supported by the framework | Are operator/key mappings and serializers compatible? |
| Correct already-published output | Reconcile, publish a correction, or create a new generation | Can consumers handle revisions or retractions? |

These operations can all appear in one incident, but they address different goals. Restore returns a job to recorded progress; replay reapplies input; rebuild recalculates a result; correction changes what downstream systems have observed.

## 27. Check your own recovery boundary

Draw one line from source through processor to sink, then mark checkpoint and commit points. Answer these questions:

1. Which input offset has state `S` in the checkpoint actually incorporated for each source?
2. If the job fails after output succeeds but before the checkpoint, what happens when output is replayed?
3. If only part of a checkpoint completes, which snapshot will the replacement use?
4. If local disk is lost, where does state come from, and how long might recovery take?
5. When ownership moves, how do you prove that the old owner cannot write anymore?
6. Does the changelog preserve current state only, or enough history to recompute with new logic?
7. After a serializer or computation change, is the old state still correct in meaning?

If you cannot answer with a concrete trace, try `70 → +30 → 100` and place a crash after each step. It exposes a missing boundary more clearly than a broad promise that “we have checkpointing.”

## 28. Querying local state does not create a globally current view

Interactive queries let an application read a materialized view that a processor maintains—for example, the current status of an item or the top ten best-selling books. Users usually read results from an output topic; for a current-state table, reading the state store directly can be a shorter, faster path because it avoids another read of the result stream. In Kafka Streams, a stateful operation can create a state store; when the store is given a suitable name, the running application can query it. This is a read path into an already-computed result, not a replay of the whole stream for every request.

In Kafka Streams 4.4, `KafkaStreams.store(...)` obtains a local store by name and type. Each stream partition has corresponding state, and the API can combine local stores of the requested type so callers do not need to know which local partition contains a key. Queries through this API are read-only: the topology and its input remain the only path that updates the state. An application instance can answer only for state it currently owns; a local query does not automatically contact other instances.

To query the full distributed state, an application must connect the pieces: discover running instances and the partitions/stores each owns, then send the request over the network to the appropriate instance. Kafka Streams tracks instance and partition metadata; the application must still provide an RPC layer—often HTTP/REST—that defines endpoints and request routing or forwarding. `application.server` advertises a unique endpoint for each instance so discovery can work. The library does not create a business API or a complete REST server for you.

That is why a “global” result needs extra rules. If a question aggregates across partitions, the caller must know how to combine the pieces and what freshness it accepts; if a key changes owner during a rebalance, the request may need rerouting or retrying. A standby may not have caught up with the active store. The API contract should say when it reads local data, when it forwards, whether it accepts stale results, and what happens while state is unavailable. Interactive queries do not automatically provide an atomic snapshot across partitions.

A state store also does not become a shared database merely because we expose a read endpoint. The query API does not let another service mutate state outside the topology; it does not automatically provide arbitrary queries, cross-service transactions, or immediate synchronization with another database. If readers need flexible filtering or a broader consistent snapshot, publish a suitable projection or use a store designed for that query workload.

## 29. A failed task must restore state before it can process again

In Kafka Streams, a task processes a set of partitions and may keep aggregates in a local state store. If an instance fails, Kafka can assign the task to a thread or instance that remains available. The task resumes from committed input progress, but if its store existed only on the failed machine’s disk, it must rebuild state from the changelog topic before normal processing continues. During restoration, that subset of the data does not advance; output or views served from those partitions may be stale until recovery finishes.

Restore time depends on how much state must be rebuilt and how quickly the changelog can be read. Compaction lets the changelog retain the latest state instead of every historical change, but the log cleaner processes eligible segments; the active segment is not compacted like a closed one. The book suggests lowering `min.compaction.lag.ms` and using 100 MB segments instead of the 1 GB default of its era so older segments become eligible sooner. This is a source-era tuning example, not a production value to copy: earlier compaction can increase broker I/O and must be checked against the workload, retention policy, and current Kafka configuration.

A standby replica keeps a copy of state on another instance so a task can move to a place where much of its state is already restored. In exchange, each standby needs storage and creates additional changelog traffic. A copy helps only while it stays caught up; “a standby exists” does not guarantee instantaneous failover. Kafka Streams 4.4 also has `acceptable.recovery.lag` and warmup replicas to decide when an instance is caught up enough for an active task and to limit how many warmup copies start at once. Measure restore time and lag rather than counting instances alone.

Recovery of window state is not window retention. The changelog restores state the task needs to resume; retention and lateness rules decide which business data remains eligible for late events. A successful restore also does not prove that output outside Kafka happens only once; that guarantee depends on the commit contract in the delivery-correctness note.

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 12, PDF pp.550–553: fault tolerance in stream processing, snapshots/checkpoints, replay, state, and the boundary with output.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.607–618, 628, and 649–650: process-local versus durable/external state, Kafka Streams state stores, changelogs, interactive queries, and recovery after failure. R0604 pp.607–609 covers the local/external state distinction; R0628 audits the interactive-query section. Book examples describe Kafka Streams 2.8-era behavior; current API details are checked against Kafka 4.4.
- *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 7, PDF pp.129–151: internal/external state stores, changelog, scaling/recovery, rebuilding versus migration, and transaction boundaries. Effectively-once processing is connected to the dedicated transaction note.
- *Data Engineering Design Patterns*, Chapter 3, PDF pp.174–184: Fault Tolerance and the Checkpointer pattern, framework-managed versus data-store-managed checkpoints, frequency/replay trade-offs, checkpoint retention, Spark asynchronous progress tracking, and the chapter summary's limits of error handling.
- [Kafka Streams 4.4 Processor API: State Stores](https://kafka.apache.org/44/streams/developer-guide/processor-api/): local state stores, compacted changelogs, restore callbacks, and the effect of disabling changelogging.
- [Kafka Streams 4.4 Interactive Queries](https://kafka.apache.org/44/streams/developer-guide/interactive-queries/): local store queries, metadata discovery, the `application.server` endpoint, and the RPC layer needed for distributed queries; checked on 2026-11-15.
- [Kafka Streams 4.4 configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): standby replicas, warmup tasks, and acceptable recovery lag.
- [Apache Flink 2.3 checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/fault-tolerance/checkpointing/): replayable-source prerequisites, state snapshots, checkpoint storage, and checkpoint configuration.
- [Apache Flink 2.3 checkpoints](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpoints/): restoring state with stream positions, checkpoint storage, and retained checkpoints.
- [Apache Flink 2.3 fault-tolerance guarantees](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/datastream/guarantees/): state guarantees versus end-to-end guarantees and the role of the sink.
- [Apache Flink 2.3 checkpointing under backpressure](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpointing_under_backpressure/): alignment, backpressure, and unaligned checkpoints.
- [Apache Spark Structured Streaming performance tips, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/performance-tips.html): limitations and semantics of asynchronous progress tracking in micro-batch mode.
- [Apache Spark Real-time Mode, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/real-time-mode.html): distinguishes asynchronous progress tracking in Real-time Mode from micro-batch, including the stateful-query limitation.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.615–617, Figure 14-4 (R0612): partition-key ownership, local aggregate state, memory/disk trade-off, RocksDB example, compacted changelog, and restore during rebalance. Kafka Streams 4.4 Architecture/Running Streams Applications were checked.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.649–650: task failover resumes from input progress, rebuilds local state from the changelog, and experiences restore lag; the book discusses compaction/segment sizing and standby replicas to reduce recovery time. Tuning values are publication-era recommendations.
- [Kafka Streams 4.4 Architecture](https://kafka.apache.org/44/streams/architecture/) and [configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): standby state, failover, acceptable recovery lag, and warmup; [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) checks min.compaction.lag.ms, segment.bytes, and active-segment rolling. Checked on 2026-11-15.
