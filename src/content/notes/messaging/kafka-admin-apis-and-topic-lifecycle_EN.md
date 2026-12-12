---
title: "Admin API and the Topic Lifecycle"
category: "Messaging"
tags: ["kafka", "admin-api", "topic", "partition", "acl", "operations"]
description: "Create, inspect, and change topics with the Admin API while keeping asynchronous completion, configuration scope, access control, and partition expansion risks clear."
updated: 2026-11-26
translationKey: "messaging/kafka-admin-apis-and-topic-lifecycle"
draft: false
---

A new topic is more than a name in a configuration file. Kafka must record the topic in metadata, create partitions and replicas, distribute that information to brokers, and let producers and consumers use the same structure. An administrative request may therefore be accepted before every broker observes it; increasing partitions may change where a key is routed; and a newly created ACL may not appear immediately in every metadata read.

This note follows three questions through each operation: **what change was requested, what did the API confirm, and which components have observed that change?** We will use the Java Admin API and command-line tools to manage topics while keeping the boundary clear between one request’s response and a cluster-wide converged state.

## 1. The Admin API sends administrative intent to Kafka

An application should not edit broker data files or metadata directly to create a topic. It sends a request describing the desired state: how many partitions and replicas to create, which configuration to change, or which access rule to add. Kafka validates the request, updates metadata through the cluster’s coordination mechanism, and returns a result to the client.

Consider an IoT application that receives data from a new device type. If topics are selected by device type, operations can create the topic in advance, or the application can ask Kafka and create it when that type first appears. The second choice removes a manual step, but it can also turn malformed input or an unexpected device name into many unplanned topics. If topics must be created dynamically, validate the name and device type, limit who can create topics, and use the Admin API to manage the configuration deliberately. Do not rely on sending a test record and catching a missing-topic error, enabling automatic topic creation to hide missing setup, or calling internal APIs with no compatibility guarantee.

In Java, the current shared interface is `Admin`. The book may call the client `AdminClient`; when reading its examples, distinguish the class name from the API shape used today. Code in this note illustrates Kafka 4.4 APIs. It does not claim that defaults are identical in every language or release.

The Admin API fits deployment tools, management interfaces, and automation jobs. It does not make topic design decisions for us: the application still has to choose keys, partition count, replication factor, retention, and access according to its data needs.

The Java Admin API gathers public administrative operations in one large interface: listing, describing, creating, and deleting topics; inspecting clusters and consumer groups; changing configuration; and managing ACLs. The book was written while Kafka still supported ZooKeeper and warned against editing metadata there directly. The warning about internal APIs still applies, but the context has changed: Kafka 4.0 and later support KRaft only. Use the public Admin API to change state; [KRaft Metadata and the Controller](/en/notes/messaging/kafka-kraft-metadata-and-controller/) explains where clusters record metadata today.

Replication factor also depends on replica placement. When brokers have rack metadata and the replica assignor uses it, Kafka can place a partition’s replicas across different racks to reduce the risk that one rack failure affects every copy. RF=3 on brokers in the same failure domain still does not provide three failure domains. The book mentions a flag to disable rack-aware assignment; use it only when the resulting fault-domain trade-off is understood.

The book recommends `--if-not-exists` when a create command should be rerunnable if the topic is already present. By contrast, do not apply `--if-exists` to an alter command mechanically: when the target topic is missing, the flag may turn an error that should be noticed into silence. With either flag, verify the final state.

## 2. The method returns first; the real result is in a Future

Many Admin methods return immediately with a result object such as `CreateTopicsResult` or `AlterConfigsResult`. That object contains `KafkaFuture` instances for the submitted operations. The fact that a Java method returned does not mean the broker has finished the change.

A result object commonly provides `values()` for the Future of each topic or resource and `all()` for an aggregate result. For example, `createTopics(...)` can return a `CreateTopicsResult` immediately; the calling thread learns whether a particular topic was created or rejected only after it waits for the matching Future. A successful Future confirms the part of the operation the API promises; it does not mean every broker has refreshed its local metadata.

Calling `get()` makes the current thread wait for the Future. That can be reasonable in a sequential administration command, but it can tie up an HTTP handler thread. An asynchronous application can attach a callback or compose the Future into its own processing flow while still setting a time limit.

Imagine an HTTP API receiving `GET /topics/invoices`, calling `describeTopics()`, and returning the description when Kafka responds. If the handler calls `get()`, the first request can hold an event loop while it waits; other requests on that loop must wait too, even when they could finish quickly. Connecting the response to the Future lets the handler release the processing thread while Kafka is working. The `KafkaFuture` callback still runs on a client callback thread, so keep it short; if the framework requires a response to be written on the request’s event loop or context, switch back to that context before sending it.

An `Admin` instance returned by the current API is thread-safe. However, Kafka runs `KafkaFuture` callbacks on a single client thread; a long callback or one waiting on unrelated I/O can delay other callbacks. If a callback needs to do substantial work, move that work to an application-owned executor.

A Future timing out does not prove Kafka did nothing. The request may have reached the controller and the change may have been applied while the response was delayed or lost. When the outcome is unknown, read the current state before sending a follow-up request.

Track three separate moments: the Java method returns a result object; the Future for an operation completes at the controller; then other brokers observe the metadata. For example, after a topic is created successfully, `listTopics()` or `describeTopics()` sent to a broker with stale metadata may still omit it for a few seconds. If the next workflow step depends on the observed state, read again with a limit and backoff; do not resend the create command just to force metadata to refresh.

## 3. A batch can partially succeed

APIs that accept several topics or resources often return a result for each item. Creating five topics in one request does not turn all five into one transaction. One topic may be created, another may already exist, and a third may fail because the caller lacks permission.

Inspect the Future for each topic to determine its outcome. If you wait only on one aggregate Future, a failure for one item can obscure the items that already completed. The same rule applies to configuration changes, ACLs, and some replica operations: examine the result per resource, then compare it with the observed state.

Most operations accept a collection of resources so several items can be sent as one batch, which usually reduces round trips. Each operation has its own `Options` class for per-call behavior, commonly including `timeoutMs`; an overload without options uses defaults. Batching saves requests but does not make several topics or resources one shared transaction: inspect each item's outcome.

When designing automation, decide whether an operation can be retried safely or needs a preflight check. Retrying topic creation after a timeout may return `TopicExistsException`; describe the topic and validate its actual settings instead of assuming the first attempt created exactly what was requested.

The Admin interface is flat: topic, broker, ACL, and configuration operations appear on one large public API surface rather than in separate namespaces. That makes the interface broad, but the IDE and Javadoc still show which public operation exists. If a command is not available in the public API, do not substitute an internal endpoint; use a supported tool or wait for the appropriate API.

## 4. Create and close the Admin client within its lifecycle

Create an Admin client from bootstrap server settings and the required security configuration. Reuse it for the lifetime of a service or job rather than creating a new client for every operation, and close it at the end to release threads and connections.

`bootstrap.servers` is a seed list for finding metadata and discovering brokers; it does not need to list every broker in the cluster. Include multiple distinct addresses so the client has another starting point if one broker is down. Kafka 4.4 documentation recommends more than one address and says two or three seeds are generally sufficient. Later operations go to the required node: topic creation goes to the controller, while reads can go to a broker; after a transient error, the client can refresh metadata and retry against the appropriate node.

`close(Duration)` lets the client wait for in-flight operations during a grace period. During close, it accepts no new operations; when the grace period expires, unfinished operations are aborted on the client and their Futures may complete with `TimeoutException`. A typical sequence is to submit requests, wait for or collect results according to application policy, and then close the client.

A timeout in the API also does not promise that every cluster component has read the new metadata. It limits how long the client waits for a result. A later workflow step that depends on another broker observing the change may still need to read the state again.

DNS and timeouts can make an Admin call fail before we know whether the request reached the controller. The two DNS cases in the book address different problems:

| Situation | Resolution setting | What to keep in mind |
|---|---|---|
| One bootstrap name is an alias for brokers with their own hostnames | `resolve_canonical_bootstrap_servers_only` resolves bootstrap entries to canonical names | This can help align the client hostname with a broker principal in some SASL configurations; still verify broker principals and TLS certificate names in the actual environment. This option applies to bootstrap; afterward it behaves like `use_all_dns_ips`. |
| A hostname returns several IP addresses, such as fallback addresses for a load-balancing layer | `use_all_dns_ips` tries each IP until a connection succeeds; after all are tried, it resolves the hostname again | This is the Kafka 4.4 default. It helps avoid being stuck on the first unreachable IP, but it does not replace health checks or guarantee load balancing. |

Timeouts also belong to different layers:

| Limit | Scope | Kafka 4.4 Java Admin client |
|---|---|---|
| `request.timeout.ms` | Waits for a response to one request; after expiry, the client may retry when appropriate or report an error | 30-second default |
| `default.api.timeout.ms` | Default timeout for a complete API operation when the call supplies no explicit timeout | 60-second default |
| `timeoutMs` in `Options` | Per-call limit for the requested operation; can replace the API default | Depends on the operation and application |
| `KafkaFuture.get(timeout)` | How long the application thread is willing to wait for the result | Expiring here does not itself cancel the request or prove the cluster state stayed unchanged |

The book lists a 120-second default for `request.timeout.ms` in the release current at publication; Kafka 4.4 lists 30 seconds. Do not carry an old value into a current client. Increasing any timeout does not make metadata converge faster; choose limits for the request path and read the state again when the outcome is still unknown.

## 5. Topic creation must confirm both configuration and intent

Three initial decisions are easy to overlook: the topic name, partition count, and replication factor. Partition count determines the parallelism available to a group; replication factor determines how many copies are maintained. Both must fit the cluster size and failure goals.

Creating `invoice-events` with 6 partitions and replication factor 3 is reasonable only if the cluster has enough brokers and the application needs that level of parallelism. If the broker permits automatic topic creation when a producer uses a misspelled name, a typo can create a topic with unexpected defaults; a managed lifecycle should define the auto-creation policy and a verification step.

The book gives a concrete reason for choosing topic settings: Kafka Connect and Schema Registry use a topic to store configuration. One partition keeps configuration changes in a single order; a replication factor of 3 adds copies to tolerate broker failures; `cleanup.policy=compact` retains the latest value for each key after compaction runs. These choices solve different problems. A replication factor of 3 is appropriate only if the cluster has enough brokers, and by itself it does not replace producer `acks`/ISR policy or guarantee that no failure can lose data.

Current Kafka 4.4 documentation limits topic names to 249 characters. The book also notes that dots and underscores can make metric names hard to distinguish; avoid two topics that differ only by `.` and `_`, and do not give application topics the internal `__` prefix.

When brokers have rack metadata configured, topic creation can place replicas of a partition in different racks so one rack failure does not remove every copy. `--disable-rack-aware` turns off that placement; use it only when opting out is intentional, not to work around an assignment whose behavior is unclear.

Before running automation, validate the naming convention, partition count, replication factor, cleanup policy, retention, and the principal allowed to create the topic. If the topic already exists, describe its current settings and compare them with the desired state. “Already exists” says only that a topic with that name is present; it does not say its replica count or retention policy is correct.

The book demonstrates topic creation through the CLI by making all three choices explicit: `--topic`, `--partitions`, and `--replication-factor`. An example using Kafka 4.4 syntax is:

~~~bash
bin/kafka-topics.sh --bootstrap-server broker-a:9092 \
  --create --topic invoice-events --partitions 6 --replication-factor 3
~~~

Passing the partition and replica counts avoids accidentally relying on cluster defaults. In the book's example, `my-topic` is created with 8 partitions and a replication factor of 2. When rack-aware assignment is configured, Kafka places each partition's replicas across racks; `--disable-rack-aware` explicitly opts out. Topic configuration can also be supplied at creation, but the book notes that some `kafka-topics.sh` configuration options are deprecated; use `kafka-configs.sh` for later configuration changes. Command success does not prove the topic has enough in-sync replicas; describe and reconcile its state afterward.

Automation may use `--if-not-exists` to make creation rerunnable without an error when the topic is already present; it still needs to verify the desired configuration. The matching `--if-exists` option for `--alter` can hide a missing-topic error, including a topic that should have been created earlier. Use it only when skipping an absent topic is the intended behavior.

## 6. Listing gives names; describing verifies state

`listTopics()` is useful when the caller needs to discover the cluster, but fetching every name just to find one known topic is often unnecessary. When the target name is known, call `describeTopics()` for that name directly. A list of names also does not confirm whether partitions have leaders, which brokers hold replicas, or which configuration is in effect.

`describeTopics()` returns structural metadata such as partition count, leaders, replicas, and ISR; it does not return topic configuration. To check retention or `cleanup.policy`, call `describeConfigs()` for a Topic `ConfigResource`. Keeping these reads separate prevents us from confusing “the topic has the expected partitions and replicas” with “the topic has the expected retention policy.” Describing a nonexistent name fails its Future; treat only the topic-not-found error as absence. A timeout or authorization error does not prove that the topic is missing.

Use topic metadata as a post-change check: does the name match, has the partition count reached the target, does the replication factor match, and does each partition have an active leader? Read the configuration separately to compare the required settings.

A create or partition-expansion request may have succeeded while a broker being queried has not yet observed the new metadata. The Java API documentation warns that brokers can take additional time to become aware of a new topic or partition. If an immediate describe does not show the result, retry with bounded backoff; do not resend a risky mutation just to “force” metadata to refresh.

The book distinguishes several `kafka-topics.sh` views: `--list` returns topic names, generally without a defined order; `--exclude-internal` removes internal topics from that list. `--describe` reports the partition count, replication factor, configuration overrides, and each partition’s leader, replicas, and ISR. Java `describeTopics()` does not return topic configuration, so the Admin API needs a separate `describeConfigs()` read as explained above.

The book’s CLI filters include topics with overrides, internal topics, under-replicated partitions, partitions exactly at min-ISR, partitions below min-ISR, and partitions with no leader. These are ways to narrow an investigation, not a single health verdict: under-replication may occur during planned maintenance; being exactly at min-ISR means no extra in-sync replica remains; below the threshold, producers using `acks=all` may be rejected; a partition with no leader cannot serve normal reads or writes. For Kafka 4.4, compare these conditions with `UnderReplicatedPartitions`, `AtMinIsrPartitionCount`, `UnderMinIsrPartitionCount`, and `OfflineReplicaCount`, then inspect lag and duration before acting.

## 7. Topic configuration has defaults and per-topic overrides

Kafka uses broker defaults as a configuration baseline. A topic can set its own override during creation or later. Without an override, the effective value comes from the server configuration; a description of topic overrides does not necessarily list every baseline value.

For example, `retention.ms` defines the maximum age before Kafka may discard old segments under the `delete` cleanup policy. `retention.bytes` limits log size per partition, so the topic’s approximate total limit depends on its partition count as well. `cleanup.policy=compact` retains the latest records by key through compaction; it does not make each key have exactly one record immediately.

To set an override for one topic, the book uses `kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type topics --entity-name my-topic --add-config retention.ms=3600000`. This sets `my-topic`’s retention period to one hour; it does not change the default for other topics. It is an explicitly set value, so when inspecting it with the CLI remember that `--describe` shows overrides only, as the next section explains.

Choose settings based on how consumers need to replay data. If a consumer must recover after several hours of downtime, retention must cover that outage and the backlog it creates. Retention that is too short can leave a recovering consumer without the data it needs.

Table 12-2 in the book groups many topic settings. We do not need to change all of them, but we should know which part of the log each one controls:

| Group | Representative settings | What to reason through before changing them |
|---|---|---|
| Retention and cleanup | `cleanup.policy`, `retention.ms`, `retention.bytes`, `file.delete.delay.ms` | Time/size retention removes whole segments; `retention.bytes` is per partition. File deletion delay is time before file cleanup, not the business retention period. |
| Log compaction | `min.cleanable.dirty.ratio`, `min.compaction.lag.ms`, `max.compaction.lag.ms`, `delete.retention.ms` | The ratio affects when a log is dirty enough to compact; lag settings constrain eligibility; tombstones must remain long enough for consumers to scan a snapshot. Compaction does not run at write time. |
| Log segments and indexes | `segment.bytes`, `segment.ms`, `segment.jitter.ms`, `segment.index.bytes`, `index.interval.bytes`, `preallocate` | Larger segments reduce file count but make retention boundaries coarser; denser indexes improve offset seeking at a storage cost; jitter reduces synchronized segment rolls. |
| Compression and record-batch size | `compression.type`, `max.message.bytes` | The broker can retain the producer codec or select a topic codec; the batch limit must work with producer, broker, and consumer fetch limits. |
| Timestamps | `message.timestamp.type`, `message.timestamp.difference.max.ms` (the book's key) | `CreateTime` uses the client timestamp; `LogAppendTime` uses broker append time. In the book's release, `message.timestamp.difference.max.ms` limits the difference between the record timestamp and broker time when the record arrives, and applies only to `CreateTime`. Kafka 4.4 replaces that single bound with `message.timestamp.before.max.ms` and `message.timestamp.after.max.ms`, which also apply only to `CreateTime`. |
| Durability and leader election | `min.insync.replicas`, `unclean.leader.election.enable` | With producer `acks=all`, `min.insync.replicas` can reject writes when the ISR is too small; unclean election may restore availability at the cost of records that were not replicated. See [Replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/). |
| Disk flushing | `flush.messages`, `flush.ms` | Frequent forced fsync is not a substitute for replication. Kafka 4.4 generally recommends relying on replication and background OS flushes unless a measured and verified requirement says otherwise. |
| Throttling replica movement | `leader.replication.throttled.replicas`, `follower.replication.throttled.replicas` | These control which replicas are throttled during reassignment; they must be coordinated with the movement plan or can prolong balancing or affect workloads. |
| Settings shown in the book’s table | `message.format.version`, `message.downconversion.enable` | These examples depend on publication era. In Kafka 4.4, `message.downconversion.enable` has no effect; consult current configuration docs instead of copying the older table as-is. |

A setting becomes meaningful when connected to a concrete question: how long data is retained, how far consumers must replay, the largest allowed batch, and the accepted data-loss boundary. Do not change several limits at once without knowing which change produced the new outcome.

## 8. Change configuration according to the operation’s meaning

There are two configuration-reading paths in this chapter, and they should not be treated as equivalent. The Java Admin API’s `describeConfigs()` reads resources such as topics, brokers, and broker loggers. Kafka 4.4 returns default values; `isDefault()`, `ConfigEntry.source()`, and its synonyms help distinguish an effective value from where it was set. Sensitive values are returned as `null`, so the result cannot recover a redacted secret.

`kafka-configs.sh --describe` focuses on explicitly set overrides. The book’s example for `my-topic` prints only `retention.ms=3600000`; it does not combine that override with every broker default to produce a complete effective configuration. If a key is absent, do not infer that Kafka has no value for it. Automation needs to read overrides and keep a separate trusted source for the cluster baseline; static broker configuration must also be managed elsewhere.

`incrementalAlterConfigs` describes each change with a resource, configuration key, and operation. The four operations have different meanings:

| Operation | Meaning | Suitable example |
|---|---|---|
| `SET` | Set a new value | Set `retention.ms` to a specific retention period. |
| `DELETE` | Remove the explicitly set value and fall back to an inherited/default value | Remove a topic’s `retention.ms` override; this does not delete the topic. |
| `APPEND` | Add a value to a list-valued configuration | Add a policy when the key supports list operations. |
| `SUBTRACT` | Remove one item from a list | Remove an item without resending the whole list. |

`APPEND` and `SUBTRACT` apply only to list-valued configurations; they are not general replacements for `SET`. Updates to one resource are atomic according to the API, but a request covering several resources is not one shared transaction: one resource can succeed while another fails. Check each resource’s result.

The book illustrates removing an override with `kafka-configs.sh --alter --entity-type topics --entity-name my-topic --delete-config retention.ms`. Afterward, the topic receives the value from the next configuration layer; the key remains meaningful and the topic remains in place. Before running the command, identify the value that will replace the override, then read the configuration back.

Chapter 12 introduces `kafka-configs.sh` for dynamic changes to topics, brokers, users, and clients; it is a command-line interface alongside the Java Admin API. Options and configuration-file formats depend on the Kafka version, so check the installed binary’s help before automating them. Reading a running configuration is not a reproducible backup: if a broker is down and its only configuration file is lost, the API cannot restore that file’s contents. Keep configuration in version control or another controlled store.

## 9. Partition count is the new total, not the number to add

When increasing partitions through `createPartitions`, the requested value is the new total count. If a topic has 6 partitions and should have 12, request an increase to 12; do not pass 6 to mean “add six more.”

Kafka does not support reducing a topic’s partition count. If the count is too high, the usual adjustment is to create a new topic with the desired structure and migrate data and consumers according to a plan. Removing partitions that hold parts of a log changes data mapping and checkpoints; it is not a simple shrink operation.

More partitions can increase parallelism, but they also increase metadata, logs, file count, and coordination work. Increasing the count just because one consumer is slow may not address a hot partition, slow processing, or a downstream bottleneck.

The book gives two concrete reasons to expand: spread a topic across more brokers to increase aggregate throughput, and let a consumer group run more members. At a time, a partition can be assigned to only one member in a group, so the partition count limits that group's useful parallelism.

A single `createPartitions()` call for several topics is not one shared transaction. One topic may expand while another fails; inspect the Future for each topic and reconcile the actual partition counts before considering the batch complete. Even after one topic’s Future succeeds, other brokers may need time to observe the new partitions.

One additional limit matters: do not manually increase partitions on Kafka internal topics such as `__consumer_offsets`, `__transaction_state`, `__share_group_state`, or `__cluster_metadata`. Kafka manages these topics under internal partitioning rules; changing their partition count can break coordinator mapping, create inconsistent state, or cause cluster failures. Verify that a resource is an application topic before changing it.

## 10. A partition key ties ordering to a storage location

With the default partitioner, records with a key are routed based on the key and partition count. Kafka preserves order within one partition; it does not define a global order across partitions.

Suppose that with six partitions, key `customer-42` currently goes to partition 2. After the count changes to twelve, the default mapping may send that same key to partition 8. Old records remain in partition 2; Kafka does not automatically move history to partition 8.

After the change, a consumer may still be processing an old record from partition 2 while another worker reads the new record from partition 8. If both records cause business effects that depend on order, using the same key alone no longer preserves that sequence across the expansion. With a custom partitioner, the result depends on producer logic; inspect that logic instead of assuming the default formula.

## 11. Example: increase partitions and trace the change

Assume the `orders` topic has 6 partitions and RF=3. A throughput request calls for 12 partitions. The producer uses customer keys and the default partitioner. For illustration, assume the routing function previously mapped `customer-42` to partition 2 and maps it to partition 8 after the increase.

The Java request looks like this:

~~~java
Map<String, NewPartitions> change = Map.of(
    "orders", NewPartitions.increaseTo(12)
);
CreatePartitionsResult result = admin.createPartitions(change);
result.values().get("orders").get(10, TimeUnit.SECONDS);
~~~

The book's CLI example changes `my-topic` to a total of 16 partitions, then describes it to verify the result:

~~~bash
bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --alter --topic my-topic --partitions 16
bin/kafka-topics.sh --bootstrap-server localhost:9092 \
  --describe --topic my-topic
~~~

`--partitions 16` is the target total, not sixteen additional partitions. The `--describe` output includes the partition count, replication factor, configuration overrides, and each partition's leader, replicas, and ISR; compare the actual result with the desired state.

The Future completing means the partition-increase request for that topic succeeded within the API’s scope. It does not move old records from partition 2, wait for consumers to finish their backlog, or prove that every broker and client immediately observed the new metadata.

The metadata window can also affect where a consumer starts. If a producer writes to a new partition before a group discovers it, that partition has no committed offset for the consumer. With `auto.offset.reset=latest`, the consumer may start at the end of the log and skip records written during the gap. Kafka 4.4 operations documentation recommends considering `by_duration` for this situation: it starts far enough back in time to read the newly produced records, at the cost of possible replay and a requirement for synchronized client and broker clocks. Offset and reset-policy choices are explained in Consumer, poll, and offset commits.

If the application continues writing `customer-42`, the new record may go to partition 8 while an old record is still being processed from partition 2. The system preserves order within each partition; it does not merge both partitions into one sequence. Before running the command, data owners must decide whether this ordering boundary is acceptable or whether the topic needs a migration plan.

## 12. Choose between in-place expansion and a new topic

In-place expansion fits when more parallelism is needed and a change in key routing does not break business requirements. Check the producer partitioner, consumer groups, stateful processors, downstream partition limits, and rollout timing.

Kafka does not support reducing a topic’s partition count. Deleting a partition could delete part of the data, while redistributing records to remaining partitions makes ordering difficult to preserve. If fewer partitions are needed, the book recommends deleting and recreating the topic or creating a versioned topic such as `orders-v2`, then moving traffic to it. A new topic requires a plan for copying or replaying data, producers, consumers, offsets, cutover timing, and how long the old topic remains; it is not an in-place shrink operation.

If per-key ordering must remain continuous across old and new history, a new topic can be easier to control. A migration may replay history or forward events for a defined interval, then switch producers and consumers at a verified boundary. This costs additional storage, time, and coordination, but makes clear how far old records are processed and where new records begin.

Both approaches need a plan for offsets and consumers. Do not update the producer and forget the group that reads the topic, or start a new consumer from the beginning without estimating replay effects. See [Records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/) and [Ordering, partition keys, and concurrency](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/) for the related mechanisms.

## 13. Deleting records up to an offset is not secure physical erasure

The Admin API can delete records with offsets below a chosen point in each partition. This truncates the readable prefix of a log so records at those offsets are no longer available through the normal read interface; the result returns a low watermark that lets the caller check the deletion boundary. Kafka cleans up related segments and files through its storage process; they do not necessarily disappear as soon as the response arrives.

Topic retention is not an exact per-record deletion timer either. Kafka removes data by segment; if a segment still contains newer records that must be retained, older records in that same segment can remain beyond the retention boundary. Therefore, “no longer readable by a consumer” is different from “physically erased from every replica or backup.” If the requirement involves legal retention, sensitive data, or confirmed erasure, design the workflow around the cluster and storage layers rather than treating retention or `deleteRecords()` as proof of secure erasure.

Before running the operation, identify the offset for each partition, record the decision, and check which consumers still need that data. The wrong boundary can remove data that applications rely on for replay.

## 14. Topic deletion is destructive and may not disappear immediately

Deleting a topic removes both its structure and every message it contains. This cannot be undone; if the data may still be needed, plan a backup, replay, or migration to another topic first. Confirm the cluster, exact topic name, owner, active consumers, and job dependencies. An empty environment variable or misspelled topic name must never become a delete command.

The book describes topic deletion as asynchronous: the request marks the topic for deletion, the controller notifies brokers, and brokers then remove metadata and log files. Cleanup time depends on the data volume and the controller’s pending work; a large cluster may take longer than the book’s small example. The book therefore recommends deleting only one or two topics at a time and waiting for each batch to finish instead of submitting many deletion requests together.

Sending a command does not prove that the topic has disappeared. The book warns that the CLI may not provide clear feedback that deletion has completed; verify with `--list` or `--describe` and wait for the state to converge. In Kafka 4.4, `delete.topic.enable` defaults to `true`; when set to `false`, the broker rejects delete requests. This setting is read-only and takes effect after a broker restart. An Admin API Future and metadata observed on each broker may also reach their final state at different times, so retry reads with a limit instead of reflexively resending a delete.

Two cases that are often both called “stuck deletion” need different diagnoses. If `delete.topic.enable` is off, Kafka 4.4 rejects the request; inspect the API error and broker configuration instead of waiting for the topic to disappear. If the request was accepted but a replica is offline, the controller may not have all acknowledgements needed to finish. Check broker/controller health, assignments, ISR, and logs; restore cluster health through a reviewed runbook, then read the state again through the API or CLI. Do not edit metadata or remove files to force the operation forward.

When deleting several topics through the Admin API, inspect each topic’s result. A missing permission or rejection for one topic does not restore the others; an aggregate error is not a rollback.

Even a topic without messages consumes disk and log-directory space, file handles, memory, and controller metadata. Deleting an empty topic may free resources, but only after confirming that no one still depends on its name or configuration.
## 15. An ACL states who may do what on which resource

An ACL can be understood through five parts: principal, host, operation, resource, and the resource-name matching pattern. For example, granting `User:billing-api` permission to write to `invoice-events` from approved hosts is much more specific than “grant Kafka access to the service.”

Resources can include topics, consumer groups, the cluster, or transactional IDs. A resource pattern can match one exact name or a prefix. Prefixes are useful when a service owns a family of topics, but a prefix that is too broad can grant access to unrelated resources.

Authentication answers, “Which principal is making this connection?” Authorization answers what that principal is allowed to do. Enabling SASL/TLS without configuring an authorizer does not automatically create a policy that limits permissions. Detailed security, TLS, and SASL behavior belongs in the separate [Kafka Security] note when it is complete.

## 16. Understand the authorizer’s defaults before adding permissions

In Kafka 4.4, a KRaft cluster can use `StandardAuthorizer`. Once an authorizer is enabled, a resource without a matching ACL is generally denied to every principal except a super user. Manage `super.users` as the highest administrative privilege.

The setting `allow.everyone.if.no.acl.found=true` changes the behavior for resources with no ACL to allow everyone. Kafka documentation recommends retaining the default deny behavior in production unless a process ensures every sensitive resource has explicit ACLs. Using this setting as a way to disable access checks can expose newly created topics unexpectedly.

ACLs provide a boundary only if the cluster has an authorizer enabled and principals are identified consistently. Otherwise, an ACL creation request can succeed in metadata without creating the access boundary operators think they enabled.

## 17. Grant only the permissions a client needs

Kafka CLI convenience options such as `--producer` and `--consumer` create common groups of ACLs for those roles. Producers typically need write and describe access to a topic; consumers need read access to both the topic and a consumer group. Verify the permissions produced by the command against the version documentation before applying them, especially when a client needs additional operations.

An illustrative command that grants producer access to one topic is:

    bin/kafka-acls.sh --bootstrap-server broker:9092 --add --allow-principal User:billing-api --producer --topic invoice-events

A consumer should name its group so the permission does not grant read access to every group:

    bin/kafka-acls.sh --bootstrap-server broker:9092 --add --allow-principal User:billing-worker --consumer --topic invoice-events --group billing-v1

The Admin API also provides `createAcls`, `describeAcls`, and `deleteAcls`. Adding an ACL identical to an existing one does not raise an error, but it makes no change; a batch of ACLs can still partially succeed. Reading ACLs immediately after a change may not show every update yet. Grant permissions to each service principal according to its responsibility instead of reusing one administrative credential for producers, consumers, and provisioning jobs.

## 18. Consumer-group operations must respect committed progress

A consumer group coordinates consumers that read partitions. `kafka-consumer-groups.sh` lists groups, inspects state and offsets, deletes groups, or changes checkpoints. Modern Kafka manages consumer groups through the cluster; the book’s box about ZooKeeper-stored groups describes an older implementation, not a Kafka 4.4 procedure. An ad hoc console consumer usually appears as `console-consumer-<id>`, unlike an application-defined group ID.

A committed offset is not stored only in the consumer process memory. The group coordinator appends each commit to the internal `__consumer_offsets` topic. Kafka compacts this topic so it eventually retains the latest update for a group, topic, and partition; log cleaning is asynchronous, so older records do not disappear at commit time. The coordinator also caches offsets to answer later fetches quickly. Kafka 4.4 documentation says the coordinator acknowledges a commit only after the offsets-topic replicas have received it. This checkpoint lets the group resume after a restart; it does not commit a state store or database side effect at the same time. Read or change checkpoints through the consumer-group CLI/Admin API, not by editing the internal topic. Poll and commit mechanics are explained in [Consumer, poll, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/). [Kafka 4.4: Consumer Offset Tracking](https://kafka.apache.org/44/implementation/distribution/)

The book uses `listConsumerGroups()`, but Kafka deprecated that API in 4.1; use `listGroups()` with Kafka 4.4. Its `.valid()` Future returns only groups that could be read and ignores errors, so also inspect `.errors()`. An empty list does not prove that the cluster has no groups if a coordinator did not respond or the principal lacks permission.

`describeConsumerGroups()` reports members, hosts, partition assignments, assignor, state, and coordinator. It does not return committed offsets; read those separately with `listConsumerGroupOffsets()`, then use `listOffsets()` for the earliest/latest boundary or the offset at a timestamp. The book’s `--describe` output combines per-partition progress with consumer identity:

| Column | How to read it |
|---|---|
| `GROUP`, `TOPIC`, `PARTITION` | The group, topic, and partition represented by the row. |
| `CURRENT-OFFSET` | The next position the group will read in the partition; it is the committed checkpoint, not the offset of the last record just processed. |
| `LOG-END-OFFSET` | The next position at the end of the log where the broker would assign a new record. |
| `LAG` | The offset distance from the current offset to the log end. It is not always the number of readable records remaining. |
| `CONSUMER-ID` | A Kafka-generated member ID; it often includes the client ID and instance-specific identity. |
| `HOST`, `CLIENT-ID` | The connecting host address and the client name supplied by the application. Client ID supports client identification/observation; it is not the group ID. |

When the log is contiguous, `LOG-END-OFFSET - CURRENT-OFFSET` gives the number of offset positions ahead. Compaction or record deletion can leave gaps, so lag can remain positive while fewer records are readable. This snapshot does not explain why a consumer is slow; inspect group state, members, assignments, and lag trends over time.

Deleting a group removes its checkpoints. Kafka permits manual deletion only when the group has no active members; a group may also disappear after its last offset expires. If only one topic’s checkpoint must be removed, offsets for that topic’s partitions can be deleted without deleting the entire group, but the group must no longer be actively subscribed to the topic. These outcomes differ: removing a member changes assignment, deleting offsets makes a later read depend on `auto.offset.reset`, and deleting the group removes its metadata and checkpoints.

An offset is the group’s checkpoint for a partition; resetting it can replay records or skip a range. Changing a committed offset updates the stored checkpoint, but it does not erase state already accumulated by the application or change the position held by a consumer that is still running. Kafka 4.4 accepts `alterConsumerGroupOffsets()` only when the group is empty; stop the consumer application directly and verify that no members remain. The application uses the new checkpoint when it starts or is assigned the partition. “Earliest” means the earliest offset still readable, not necessarily offset 0.

To save the current state before a reset, the book uses `--reset-offsets` in dry-run mode and exports CSV. Kafka 4.4’s official syntax separates `--dry-run`, `--execute`, and `--export`; current offsets can be exported like this:

~~~bash
bin/kafka-consumer-groups.sh --bootstrap-server broker:9092 \
  --reset-offsets --group orders-v1 --all-topics \
  --to-current --dry-run --export > offsets.csv
~~~

Keep the exported file unchanged and edit a copy. Then run a dry run with `--from-file` to inspect the proposed offsets before execution. Stop every consumer in the group before importing; a running consumer can commit an old checkpoint over the imported value. Use `--execute` only after checking the cluster, group, topic, partition, and offset values. Describe the group afterward to verify. The CSV saves Kafka checkpoints only; it does not back up external state such as a database, state store, or application side effect.

For example, an application’s state store holds the total shoes sold through 8:00 a.m. If we move its input offset back to 3:00 a.m. but keep the old total, replaying 3:00–8:00 adds those transactions a second time. To recalculate that interval, restore state corresponding to 3:00 or recreate the state store and replay from a suitable input boundary. Changing the offset alone does not produce a consistent recalculation.

Before resetting or deleting a group, save the current state and decide the intended outcome: replay data, skip data, or only remove an old checkpoint. Do not reset a group merely to “clear lag” before understanding why the consumer is slow.

This note only points out where the Admin API participates in group lifecycle. Reading, committing, and rebalancing are explained in [Consumer, poll, and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) and [Consumer groups, partition assignment, and rebalancing](/en/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

## 19. Cluster metadata helps identify the cluster being changed

The Admin API can read the cluster ID, broker nodes, and controller information. A cluster ID is machine-readable, not a recognizable environment name; compare it with the expected ID recorded for staging or production, along with the bootstrap address. The same topic name in two clusters does not prove they are the same system. Verify both signals before a destructive or large change.

Metadata is a view of the state observed at the time of the read. It can change after failover or when brokers join or leave. If a workflow step depends on a particular controller or leader, read the state near the operation and handle an error if it changes between steps.

Do not write directly into internal metadata to “fix” a cluster quickly. Using supported administration APIs lets Kafka apply its checks, coordination, and state updates according to the running version’s mechanisms.

## 20. Leader election and reassignment solve different problems

Leader election chooses which replica becomes the partition leader. Reassignment changes which brokers host replicas. Choosing a leader can change where reads and writes go without changing replica count; reassignment may need to copy data and increase disk and network load.

Preferred leader election tries to return leadership to the first replica in the replica list when that replica is alive and in the ISR. In Kafka 4.4, automatic leader balancing is enabled by default through `auto.leader.rebalance.enable`; its default check interval is 300 seconds and can be changed with `leader.imbalance.check.interval.seconds`. This is a periodic background check, not a promise that a leader will move exactly five minutes later.

Unclean election is a different choice: Kafka can elect a replica outside the ISR when no synchronized replica remains to lead. This can restore service, but records that the chosen replica never received may be lost. Do not enable or run unclean election just to make a partition appear available before identifying which data may be discarded.

`Admin.electLeaders` runs asynchronously. A request covering several partitions is not a transaction: some partitions can change leaders while others fail. Even after the future reports success, brokers may need several more seconds to converge on the new leaders; `describeTopics` can temporarily return the old leader. Read the result for each partition and query the state again instead of reflexively resending the whole request. The Kafka operations note explains the procedures for elections, reassignment, throttling, and recovery.

These operations are uncommon and can be risky, but incidents are exactly when they may be needed. Understand the prerequisites, rehearse the procedure in a safe environment, and decide how to verify success and when to stop before an incident; do not learn the command for the first time in production.

## 21. Reassignment moves data, not just metadata

Moving replicas can read and transfer large amounts of data between brokers. That competes with application traffic for replication bandwidth, disk I/O, page cache, and network resources. A plan therefore usually includes inspecting the current assignment, defining the target, executing it, monitoring progress, verifying completion, and removing throttles afterward.

With `alterPartitionReassignments`, the program submits a target replica list for each partition. Order matters: the first replica is preferred for leadership. For example, changing `[1, 2, 3]` to `[1, 3, 4]` asks Kafka to place replica 4; that broker must copy the log and keep up with new writes before the move finishes. This is not an instantaneous metadata edit.

The result is checked per partition. A successful future means the controller accepted the request to initiate a reassignment; it does not prove that copying has finished. Use `listPartitionReassignments` to inspect moves in progress, then describe the topic and replica placement to verify the final target. When one request covers multiple partitions, some may be accepted while others fail.

Kafka 4.4 lets a client send `Optional.empty()` to cancel the reassignment in progress for that partition. This cancels the active request; it is not a general undo command for any assignment we choose. If there is no reassignment to cancel, that partition’s result can report `NoReassignmentInProgressException`. Save the original assignment, decide the desired state, and verify after the operation. Throttling slows migration but limits impact on current workloads; removing a throttle without observation can increase producer and consumer latency. The Kafka operations note covers the operational procedure in more detail.

Log-dump and replica-verification tools also read substantial data and can create significant load. Use them as scoped diagnostics rather than routine health checks for every partition.

Practicing ahead of time helps the on-call team recognize the initial state, success signals, and safe stopping point. An unfamiliar command during an incident can increase load or make recovery harder.

## 22. Quotas and broker settings have a different scope from topic settings

Kafka can assign quotas to a user, client ID, or user-client pair. A client ID identifies an application or connection for quota enforcement and log attribution; a consumer-group ID tracks shared reading progress. The strings may happen to match, but the identities are not interchangeable.

| Quota | What it limits |
|---|---|
| `producer_byte_rate` | Bytes per second that one client ID may send to one broker. |
| `consumer_byte_rate` | Bytes per second that one client ID may read from one broker. |
| `controller_mutations_rate` | Topic creation, partition creation, and topic deletion requests; the rate is weighted by the number of partitions created or deleted. |
| `request_percentage` | The share of a quota window that a user/client’s requests may use, relative to total I/O and network request-processing capacity: `(num.io.threads + num.network.threads) × 100%`. |

Byte quotas are accounted for separately at each broker, not from one cluster-wide bucket. The book’s example uses five brokers and a producer quota of 10 MB/s: a client may approach 50 MB/s in aggregate if partition leaders are spread evenly. If all leaders are on one broker, the client has only about 10 MB/s there before throttling. Inspect quota together with leader placement and client ID; increasing the quota without correcting skew may not improve throughput. Compatible user and client settings can also be changed together in one operation.

## 23. Command-line tools are useful for controlled inspection

`kafka-topics.sh` creates, lists, describes, and deletes topics. `kafka-configs.sh` reads or changes dynamic configuration. `kafka-acls.sh` manages ACLs. `kafka-consumer-groups.sh` helps inspect groups and checkpoints. Console producer/consumer tools are useful for sending or viewing a small number of records in a test environment; they do not reproduce all of a production application's serialization, authorization, retry, and processing behavior.

### Send a few records with the console producer

The console producer reads standard input line by line, creates one record from each line, and sends it to the topic. In the book's example, a tab separates key from value; a line without a tab has a null key. The tool's default path sends bytes directly and does not call the application's serializer. Send EOF to close input; in common terminals, use Ctrl-D.

A reader can split the key from the value with `:` instead of a tab. The example below uses Kafka 4.4 option names; it is illustrative and was not run:

~~~bash
bin/kafka-console-producer.sh \
  --bootstrap-server broker:9092 \
  --topic orders \
  --command-config client.properties \
  --reader-property parse.key=true \
  --reader-property key.separator=:
~~~

Typing `order-17:paid` creates key `order-17` and value `paid`. Typing `order-18:` creates key `order-18` with an empty value. The line reader described in the book splits at the first separator; if none is present, the key is null and the whole line becomes the value. If `parse.key` is disabled, every line is only a value. In the book’s line reader, `ignore.error` defaults to true: if `parse.key` is enabled but the separator is missing, the reader does not stop with an exception and the record has a null key with the whole line as its value. Setting `ignore.error=false` makes that missing-separator case fail. `parse.key` and the tab separator are also defaults in the book’s line reader, but the example states both explicitly so the split behavior is visible.

The batching options in the book's example have different scopes:

| Console-producer option in the book | What it means |
|---|---|
| `--batch-size` | The maximum number of records in one asynchronous batch; it counts records, not the byte capacity of the producer's `batch.size` setting. |
| `--timeout` | The maximum time to wait for a batch to fill before sending it, so a low-volume topic does not wait too long. |
| `--compression-codec` | Selects the record compression codec. The book lists `none`, `gzip`, `snappy`, `zstd`, and `lz4`, and gives `gzip` as the default for that release; check the codecs and defaults of the installed tool. |
| `--sync` | Waits for an acknowledgement for each record before sending the next; this makes outcomes easier to observe but removes most benefits of asynchronous sending. |

Normal producer settings such as `linger.ms` and `batch.size` remain client configuration: `linger.ms` bounds how long the producer waits to accumulate a batch, while `batch.size` measures capacity in bytes. Do not assume these settings share units or behavior with a console tool's `--batch-size`.

### Select records and output with the console consumer

The console consumer reads a topic and writes to standard output. In the default described by the book, it prints the record value without the key or metadata; a visible line alone therefore does not tell you which partition it came from or what its key was. This example asks it to display the key, partition, and offset as well:

~~~bash
bin/kafka-console-consumer.sh \
  --bootstrap-server broker:9092 \
  --topic orders \
  --from-beginning \
  --max-messages 10 \
  --command-config client.properties \
  --formatter-property print.key=true \
  --formatter-property print.partition=true \
  --formatter-property print.offset=true
~~~

Choose one selection method: `--topic` for one topic, or `--include 'orders-.*'` for topics matching a regular expression in Kafka 4.4. The book uses `--whitelist`; Kafka 4.4 removed that option in favor of `--include`. `--from-beginning` requests the earliest readable position when a partition has no committed checkpoint. If the group already has a checkpoint, the consumer resumes from that checkpoint; retention and compaction can also mean older history is no longer complete. `--partition` and `--offset` narrow the read to one partition/position; the book allows an integer offset, `earliest`, or `latest`. `--max-messages` stops the tool after the chosen number of records. `--skip-message-on-error` skips a processing error and continues, which can help during debugging but can hide records from the output, so do not use it to conceal bad data. Without a record limit, the consumer keeps running until stopped.

The properties in Table 12-4 separate what is displayed from the data in Kafka:

| Property | Effect |
|---|---|
| `print.timestamp`, `print.key`, `print.offset`, `print.partition` | Add the timestamp when available, key, offset, and partition to the displayed line. |
| `key.separator`, `line.separator` | Change the delimiter between key/value or between records in the output. |
| `key.deserializer`, `value.deserializer` | Select classes that decode the key/value before the formatter prints them. |

A deserializer turns bytes into a value using a format. As described in the book, its class implements `org.apache.kafka.common.serialization.Deserializer` and must be on the tool’s classpath; the formatter calls `toString()` on the decoded value. Printing a string does not validate a schema or prove how the application will process the payload. Other formatters serve different observation needs: the logging formatter writes timestamp/key/value through a logger, the checksum formatter prints checksums only, and NoOp consumes records without printing them. Use the payload's correct deserializer; otherwise the output may be hard to read or misleading.

### Do not treat an internal topic as an application topic

On p.513, the book begins to show how to inspect committed offsets in `__consumer_offsets`. This topic stores group checkpoints and is compacted by Kafka; it is not an event topic for applications to read or write as they please. When you need to know a group's position, prefer `kafka-consumer-groups.sh` or the Admin API. Reading raw records from an internal topic requires a formatter that matches the running version; the formatter class names in the book changed in Kafka 4.4. If such a diagnostic is needed, use the class from the running release and keep it read-only: Kafka 4.4 provides `org.apache.kafka.tools.consumer.OffsetsMessageFormatter`. Do not turn internal record structure into a stable data contract, and never write or edit records in this topic.

Another source of confusion is option names. `--property` on the console tools supplies properties to the reader or formatter, not to the Kafka client. In Kafka 4.4, use `--reader-property` for the producer reader, `--formatter-property` for the consumer formatter, `--command-property` for client configuration on the command line, and `--command-config` for a client configuration file. The older example names `--producer-property`, `--consumer-property`, `--producer.config`, and `--consumer.config` have been replaced or deprecated. The custom-reader API changed too: `kafka.common.MessageReader` was removed; the current interface is `org.apache.kafka.tools.api.RecordReader`. Check the installed binary's help and match the tool version to the cluster. [Kafka 4.4 Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/)

Console tools fit small, manually observed checks; they are not a foundation for an application pipeline. A pipe or script around the CLI can lose records, mishandle encoding, or fail to reproduce the real client's serializer, retries, timeouts, and security. Use Kafka's client library or a maintained protocol client for an application. Verify ACLs, metadata, and replication in a suitable cluster instead of inferring them from one successful CLI response. The CLI still uses the configured connection identity and permissions, so restrict access to command execution and protect authentication files.

## 24. Some book examples describe internal operations, not repair procedures

The book’s operations chapter includes manual ZooKeeper metadata procedures for moving a controller or unsticking topic deletion. Those steps depend on the Kafka model and period the book describes; applying them to a current KRaft cluster can make metadata inconsistent or damage data.

For current Kafka, use the supported Admin API, CLI, and version-specific operations documentation. If topic deletion is stuck, a controller has a problem, or metadata must change, collect logs and cluster state and follow a supported runbook; do not delete files or edit internal metadata based on a historical example.

The lesson is to distinguish “possible with operating-system privileges” from “supported as a safe Kafka administrative operation.” Disk access does not replace understanding the cluster’s invariants.

## 25. A verifiable Admin workflow can be retried

Assume a provisioning service must create `invoice-events` if it is absent, set retention to seven days, and verify six partitions. The workflow can be split into three requests:

1. Read the cluster ID and verify that the endpoint belongs to the intended environment.
2. Describe the topic by name. If it is absent, create it with the chosen partition count, replication factor, and required settings; do not let the broker supply defaults when the desired state requires specific values.
3. Wait for each Future within a timeout and inspect the error for that topic. Then describe its metadata and read its configuration separately before reporting success.

The “check, then create” sequence has a race: two services can both observe that the topic is absent and then both call `createTopics()`. One creation may succeed while the other receives `TopicExistsException`. That does not necessarily mean provisioning failed; read the state again and compare it with the desired configuration. Consider the create step complete only after checking the partition count, replicas, and required settings. If the Future times out, the outcome is unknown; do not infer that Kafka did not create the topic.

Retention can be changed with `incrementalAlterConfigs` using a Topic resource and the SET operation. This Java fragment is illustrative; it was not run:

~~~java
ConfigResource resource = new ConfigResource(
    ConfigResource.Type.TOPIC, "invoice-events");
ConfigEntry retention = new ConfigEntry("retention.ms", "604800000");
AlterConfigOp op = new AlterConfigOp(retention, AlterConfigOp.OpType.SET);
AlterConfigsResult changed = admin.incrementalAlterConfigs(
    Map.of(resource, List.of(op)));
changed.values().get(resource).get(10, TimeUnit.SECONDS);
~~~

The Future confirms the change for that resource within the API’s scope. Topic creation and configuration change are separate mutations; if creation succeeds but the configuration step fails, provisioning should report the partial state and retry the configuration step only after checking it.

If the request times out, do not conclude “Kafka did not create the topic.” Describe it first; if it exists with the correct settings, continue. If it exists but has the wrong partition count or retention, stop and apply a deliberate change process instead of silently accepting it. When handling an exception thrown by `Future.get()`, inspect its cause: only a topic-not-found error should enter the create branch; a timeout, lost connection, or authorization failure needs different handling.

## 26. Change one condition to test the workflow

Suppose the same job runs again after a timeout. The topic exists with six partitions, the expected replication factor, and the correct retention, but the earlier Future never returned to the application. The job should verify the state and consider creation complete; it should not create a same-named topic or delete the topic to start over.

If the topic exists with two partitions instead of six, the job cannot ignore routing consequences and arbitrarily increase it. It must report the configuration mismatch and request a decision: is the key-routing change acceptable, or should the system migrate to a new topic? That is the difference between automation that “resends a command” and automation that “reconciles desired state.”

## 27. Self-check: does partition expansion preserve ordering for one key?

The `payments` topic has four partitions. Two consecutive records with the same key currently go to partition 1. We increase the topic to eight partitions, and the default partitioner sends the key’s new record to partition 5. The old record has not finished processing in partition 1. What can happen?

**Answer:** Kafka preserves order within partition 1 and separately within partition 5, but it defines no shared order across the two partitions. A consumer may process the new record in partition 5 before the old record in partition 1 finishes. The same key stays on one route only while the mapping continues to select the same partition; changing the partition count can break that condition. If the business requires continuous per-key ordering across expansion, it needs a migration or synchronization strategy.

## 28. Summary: verify state, not only the response

The Admin API makes management programmable, but a method returning a Future is not a transaction across every resource and broker. Read results per topic or resource; after a timeout or before metadata converges, read the state again before retrying. For elections and reassignments, an accepted request does not mean metadata has converged or replicas have finished copying.

Topic configuration may be an override on top of broker defaults. Increasing partitions changes the total count, cannot be reversed by reducing the count, and may change a key’s route; old records are not moved to new partitions. ACLs require an authorizer and must grant the right principal the right resource and operation. Topic deletion, record deletion, and reassignment need a plan because they affect data or cluster load.

W176 focuses on the Admin API and topic lifecycle. Consumer-group details live in the two consumer notes; the sequence, capacity, throttling, and recovery for reassignment and elections belong in the [Kafka operations note](/en/notes/messaging/kafka-operations-upgrades-and-recovery/); the boundary between mocks and tests against a real cluster belongs in the [event-driven testing note](/en/notes/messaging/event-testing-failure-injection-and-contracts/).

Book pages reviewed in this audit: *Kafka: The Definitive Guide*, second edition, Chapter 5, PDF pp.189–220; p221 was inspected only to identify the next chapter boundary. Chapter 12, PDF pp.482–532. Configuration tables on PDF pp.494, 499–501, 502, and 513 were visually inspected. Current APIs and behavior were separately checked against Kafka 4.4 documentation: [Admin Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html), [ConfigEntry Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ConfigEntry.html), [ListGroupsResult](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ListGroupsResult.html), [ConsumerGroupDescription](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/ConsumerGroupDescription.html), [OffsetSpec](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/OffsetSpec.html), [DeletedRecords](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/DeletedRecords.html), [Basic Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/), [TopicConfig Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/config/TopicConfig.html), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [Security Model](https://kafka.apache.org/44/security/security-model/), [Admin Configs](https://kafka.apache.org/44/configuration/admin-configs/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/), and the [Kafka 4.4 upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) for the removal of ZooKeeper mode. Examples are reasoned scenarios; no cluster or administrative command was run.

Treat CLI output as a diagnostic snapshot: confirm the name, partition count, replica assignment, ISR, and configuration overrides, then compare them with metrics and maintenance events. Do not omit internal topics when checking whole-cluster health, and do not use ordinary topic commands to resize internal partitions.

