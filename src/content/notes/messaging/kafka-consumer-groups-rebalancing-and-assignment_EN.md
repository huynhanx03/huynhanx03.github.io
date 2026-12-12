---
title: "Consumer Groups, Partition Assignment, and Rebalancing"
category: "Messaging"
tags: ["kafka", "consumer-group", "rebalance", "partition-assignment", "scaling"]
description: "Follow partition ownership as consumers join, slow down, leave, or restart; understand how rebalances transfer work and how applications must protect in-flight effects."
updated: 2026-11-26
translationKey: "messaging/kafka-consumer-groups-rebalancing-and-assignment"
draft: false
---

A consumer processes data from a partition. When it needs more capacity, an operator may add consumers. But if two instances process the same partition in the same group, ownership and ordering become unclear. Kafka addresses this with consumer groups: each partition has at most one member as its owner at a time, and the group coordinator organizes handoffs when membership or subscriptions change.

The difficult case is a consumer that slows down or loses its connection while its previous work is still running. Kafka can move a partition to another instance, but it cannot cancel a database write that the old instance already sent. To reason about a safe rebalance, separate the ownership Kafka manages from the business effect the application manages.

## 1. A consumer group shares work; other groups read independently

A consumer group is a set of consumers that coordinate to read topics. Within a group, Kafka assigns each partition to at most one consumer at a time. That lets members divide the work without intentionally processing the same partition together.

This is the **classic consumer-group** model. Kafka 4.4 also documents the Share Consumer API: multiple share-group members can receive different records from the same partition under temporary acquisition locks, then acknowledge, release, or reject a record. This work-sharing model does not preserve the classic model’s per-partition processing order. Share groups require a supporting broker/client version; check compatibility before using them. See the [Kafka 4.4 Share Consumer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html).

A different group is an independent reader. For example, the `billing` group can read an event to update an invoice while the `analytics` group reads the same event to calculate a report. Kafka retains the log so each group can keep its own checkpoint; one group reading a record does not remove it from the others.

Think of each group as one logical subscriber. Consumers in the same group divide partitions among themselves; every other group reads the full record stream with its own progress. Adding a consumer to `billing` divides billing work, while creating an `analytics` group lets another application read the whole stream.

## 2. `group.id` names the coordinated group

Consumers with the same `group.id` request a shared partition assignment and use that group’s committed offsets. A consumer with a different `group.id` belongs to a different group, so it can read the same topic with an independent checkpoint.

`group.id` is not a topic name or an identifier for one consumer process. If a deployment accidentally changes the group ID, the application may create a new group with no previous checkpoint and start according to `auto.offset.reset`. Use a separate ID when environments need separate progress; keep the ID stable when they should resume the same progress.

## 3. A partition is an ownership unit and a unit of parallelism

Within one group, a partition has one owner at a time. Records in a partition are ordered, so a consumer can process each partition sequentially while using parallelism across multiple partitions.

This creates a natural capacity limit: the number of consumers that own partitions cannot exceed the number of partitions the group needs to read. Figures 4-1 through 4-4 use one topic with four partitions:

| Consumers in the group | Illustrative assignment | What it shows |
| --- | --- | --- |
| 1 | One consumer reads all four partitions | One process can own several partitions. |
| 2 | Each consumer reads two partitions | The group divides work among members. |
| 4 | Each consumer reads one partition | Four partitions allow at most four active consumers. |
| 5 | Four consumers receive partitions; one is idle | An extra consumer does not add read capacity. |

These are examples for one topic; with multiple topics or a different assignment strategy, Kafka decides the exact mapping. The core rule remains: a partition has at most one owner in a group at a time, so adding consumers cannot increase parallelism inside that partition.

## 4. `subscribe()` asks Kafka to manage assignment

With `subscribe()`, the application declares the topics or topic pattern it wants to read. The consumer joins a group, sends its subscription, and lets group management assign partitions. An assignment may be recalculated when a topic or member changes.

`assign()` is the alternative: the application names specific `TopicPartition` values itself. This is useful for operational tools or when another coordinator controls the read range. In return, Kafka does not automatically divide partitions among instances through the group protocol. `subscribe()` and `assign()` differ in who decides ownership, not just in API syntax.

Under the `classic` protocol described by the book, a consumer sends a join request to the group coordinator. One member is selected as the group leader; that member's client-side assignor calculates an assignment from the subscriptions of all members, and the coordinator distributes the result to each consumer. The group leader is a consumer doing assignment work; the coordinator is the broker managing membership. Kafka 4.4 also has the `consumer` protocol, which moves assignment to a server-side assignor; section 18 keeps the two models distinct.

## 5. A membership change can require a new assignment

A group must recalculate its assignment when something changes the set of members or partitions to read. Examples include a consumer joining or leaving, a subscription changing, or a topic gaining partitions. Kafka calls this reassignment process a rebalance.

A rebalance is not inherently an error. It is when the group coordinates a new answer to “which consumer owns which partition?” However, consumers may pause work during a handoff; frequent rebalances reduce useful processing time and can force local caches to reload.

## 6. Eager rebalancing pauses broadly to reassign work

Under the eager protocol, participating consumers revoke their entire partition assignment before receiving the new assignment. The sequence is easy to reason about: current owners give up their partitions, then the group distributes them again. The cost is that partitions that do not actually need to move may be stopped and reassigned too.

Imagine four partitions evenly split between two consumers. When a third consumer joins, only some work needs to move. An eager rebalance can still revoke all four partitions first. The pause is broader than the actual change.

## 7. Cooperative rebalancing hands off only the partitions that must move

Cooperative rebalancing lets consumers keep partitions whose owners do not change and revokes only the partitions that need to move. Figure 4-7 shows one partition being handed off while the others continue to be processed. The old consumer stops owning a partition before the new consumer starts using it; when needed, the group completes the move over multiple rounds instead of revoking the full assignment at once.

This reduces the interruption area; it does not skip the handoff. The application still needs to stop old work on partitions that are leaving, save safe progress, and prepare state for new partitions. With `CooperativeStickyAssignor`, every member of the group must support the same cooperative protocol; do not change assignors casually across running versions.

## 8. Static membership keeps an identity across a restart

By default, a consumer joins as a dynamic member. If its process disappears, the coordinator must detect that it left and then recalculate the assignment. For a service that restarts frequently, even a short interruption can cause an unnecessary rebalance.

Kafka Java can use `group.instance.id` to declare a stable member identity. When a process restarts with the same group and instance ID, Kafka can recognize it as a returning member instead of a completely new one. Each ID should represent at most one active instance in a group; if two processes share one ID, their identities cannot be distinguished safely.

## 9. Static membership reduces rebalances but delays failure detection

Static membership is useful when an instance pauses briefly for a restart or deployment. When the consumer closes, the coordinator need not move its partitions immediately: it can hold the static member's place until the session timeout expires, allowing the instance to return with the same `group.instance.id`. This avoids some rebalances caused by short interruptions.

The same mechanism creates a tradeoff: if the process has actually died, the remaining members may wait for a timeout before receiving those partitions. A longer wait makes short restarts less disruptive but slows detection of real failures. Choose `group.instance.id` and timeouts for the service’s recovery goals; do not enable static membership just because the setting sounds stable.

## 10. Heartbeats and the session timeout measure membership

With `group.protocol=classic`, a consumer sends heartbeats so the coordinator knows it still belongs to the group. `session.timeout.ms` is how long the coordinator waits without a heartbeat before treating the member as lost. `heartbeat.interval.ms` sets the heartbeat cadence; it is usually shorter than the session timeout so a delayed heartbeat can be retried.

In Kafka Java 4.4, `group.protocol` still defaults to `classic`; `heartbeat.interval.ms` defaults to 3 seconds and `session.timeout.ms` to 45 seconds. These values belong to the named Java client and broker version, not to every language or Kafka configuration. With the `consumer` protocol, the broker controls the corresponding timers; see section 18.

## 11. `max.poll.interval.ms` tracks whether the application keeps calling `poll()`

A heartbeat says that the consumer is still communicating with the coordinator; it does not prove that the application finished processing its records. `max.poll.interval.ms` limits the time between `poll()` calls when the consumer uses group management. If the application receives a batch and processes it for too long without polling again, Kafka can treat the member as no longer making progress and begin moving its partitions.

For example, a consumer may still send heartbeats while a handler is stuck in an external service call. The process is alive from a connection perspective but has not returned to poll. Bound the work per poll, set I/O timeouts, or structure workers so the poll loop continues at a safe pace without committing ahead of completed work. The companion note [Consumers, Polling, and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) explains batches and offsets in detail.

For a static member with `group.instance.id`, exceeding `max.poll.interval.ms` does not necessarily reassign its partitions immediately. The client stops heartbeating; reassignment waits for the session timeout—`session.timeout.ms` with `classic`, or the broker-controlled `group.consumer.session.timeout.ms` with `consumer`. This resembles a static member shutting down: it reduces rebalance churn for short interruptions but can lengthen recovery when the member is truly gone.

## 12. `ConsumerRebalanceListener` marks the handoff boundary

When group-managed subscription is used, the application can register a `ConsumerRebalanceListener`. Its callbacks tell the application which partitions are about to leave, which were just assigned, or which were lost. This is where the application cleans up local state and prepares the new owner; it is not a request for Kafka to wait indefinitely for a business operation.

The callbacks run inside `poll()` on the thread that owns the consumer; nested calls to the consumer normally run on that same thread. `onPartitionsAssigned` runs after a rebalance completes and before the next fetch, so the application can load state or prepare the position. It reports the newly assigned partitions; under the cooperative protocol, this is usually only the changed subset rather than the full assignment. Kafka Java calls `onPartitionsAssigned` after every rebalance, even when the new partition set is empty, so this callback can also signal that a rebalance completed.

Keep callback work short and bounded so the application can return to `poll()` on time. If a callback throws, the exception propagates from `poll()`; it does not cancel or reject the assignment Kafka just computed.

## 13. `revoked` is different from `lost`

`onPartitionsRevoked` is an orderly handoff: the consumer knows that it is about to give up some partitions and can commit safe progress, flush state, or close resources. Under the eager protocol, it begins the rebalance and may receive the full assignment; with the cooperative protocol, it receives only partitions actually being revoked, so it may not run if the consumer keeps all of its partitions. In a normal handoff, the old owner runs this callback before the new owner is notified of its assignment.

`onPartitionsLost` reports a later situation: the consumer realizes that a partition may already belong to another owner, such as after a session expires or group membership is lost unexpectedly. Do not assume the old consumer still has permission to commit that partition's offset. Stop or fence its local work instead of overwriting the current owner's progress. By default, the API may delegate `lost` handling to the `revoked` callback; override it when the application needs to distinguish the cases and avoid trying to commit after ownership is gone.

This is a version-sensitive point: the book introduces `onPartitionsLost` in the context of cooperative rebalancing, while the Kafka Java 4.4 API describes it as exceptional handling when the consumer discovers that it has already lost ownership, such as after session expiry or a fatal membership error. Check the client API and protocol in use before relying on this callback.

## 14. Checkpoint only durable progress before giving up a partition

In a partition-revocation callback, the application can commit an offset if it knows exactly which work has completed. “The consumer received a record” does not mean “the database stored its effect.” If workers process in parallel, commit only the contiguous completed prefix in that partition; do not jump over a record that is still retrying. Bound the time spent waiting for workers or flushing state: the callback runs in the rebalance path and is not a way to lock the group forever.

If a commit fails because the group has changed owners, do not treat that error as a harmless detail and continue reporting success. Let the previous checkpoint remain usable so a record can be replayed, then protect the business effect with idempotency or an inbox. The companion note [Consumers, Polling, and Offset Commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) traces commit and side-effect order in detail.

## 15. A rebalance does not automatically stop an old worker

Suppose consumer A starts processing a record from partition 2 and then hangs. The coordinator moves partition 2 to consumer B, which continues from the committed checkpoint. If A wakes up later, a database request it sent before losing ownership may still finish. Kafka manages assignment, but does not cancel a request already running in a database or another service.

The application must handle that boundary where it creates the effect: propagate cancellation when possible, check ownership before writing, use a token or epoch to reject an old owner if the system supports it, and make effects safe to repeat. These measures complement rebalancing; a callback alone does not guarantee that an old worker has stopped.

## 16. An assignment strategy chooses how to distribute and retain work

Different strategies optimize different goals. Assume two consumers, C1 and C2, subscribe to topics T1 and T2, each with partitions 0, 1, and 2:

| Strategy | Assignment rule | What to understand |
| --- | --- | --- |
| `RangeAssignor` | Divides each topic into consecutive partition ranges. C1 receives T1-0, T1-1, T2-0, T2-1; C2 receives T1-2 and T2-2. | Each topic is considered separately, so six partitions and two consumers can still produce a 4–2 partition-count split. |
| `RoundRobinAssignor` | Flattens the subscribed topics' partitions into a list and assigns them one at a time in rotation. | With the example and identical subscriptions, each consumer gets three partitions; different subscriptions can make the result less even. |
| `StickyAssignor` | Seeks a balanced assignment while retaining as many existing owners as possible when the group changes. | Moving fewer partitions reduces consumer interruption and cache reload; equal partition counts do not guarantee equal workloads. |
| `CooperativeStickyAssignor` | Keeps Sticky's balancing and low-movement goals while using cooperative rebalancing. | Partitions that do not need a new owner can keep processing; partitions that move still need a completed handoff. |

The right strategy depends on topic layout, partition count, subscriptions, per-partition workload, cache-movement cost, and the protocol all members support. Do not inspect only the total partition count per consumer; also measure lag and processing time by partition.

## 17. More consumers than partitions do not add throughput

A consumer group cannot process one partition in parallel by assigning it to multiple members. When the number of consumers exceeds the number of subscribed partitions, some consumers have no partitions; Figure 4-4 shows five consumers reading a topic with only four partitions. More members help only while there are partitions to assign.

If an application needs to process the stream faster, adding consumers to the same group helps only when partitions remain available for assignment. If a different application also needs every event, give it a separate group: that group receives the full stream with its own checkpoint instead of taking a partition away from the existing group. These two scaling choices solve different needs.

If one partition is hotter than the others, an assignment that is balanced by partition count can still produce uneven load. A consumer with two heavy partitions may fall behind a consumer with many light partitions. Measure lag per partition, processing time, key distribution, and rebalance duration before concluding that the group needs more instances.

## 18. Kafka 4.4 has two group protocols to distinguish

`classic` is the traditional protocol. The client uses `partition.assignment.strategy`; heartbeat and session timeouts are configured with `heartbeat.interval.ms` and `session.timeout.ms`. `consumer` is the newer protocol from KIP-848: Kafka 4.0 made it generally available, with incremental assignment that does not require a group-wide synchronization barrier like the earlier protocol.

In Kafka 4.4, the Java consumer still defaults to `group.protocol=classic`; using the new protocol requires `group.protocol=consumer`, and the broker must support it. With `classic`, the default `partition.assignment.strategy` list puts `RangeAssignor` before `CooperativeStickyAssignor`, so Range is preferred; the list also supports a staged move to the cooperative assignor through the documented upgrade procedure.

With `consumer`, the broker controls heartbeat/session settings and the assignor; client settings for `heartbeat.interval.ms`, `session.timeout.ms`, and `partition.assignment.strategy` no longer apply. The server-side assignors include `uniform` and `range`; in Kafka 4.4, `RangeAssignor` maps to `range`, while `RoundRobinAssignor`, `StickyAssignor`, and `CooperativeStickyAssignor` map to `uniform`. A classic client class name is therefore not an assignor list for the new protocol. Both protocols manage membership and assignment, but their configuration, callbacks, and compatibility differ.

## 19. A protocol upgrade changes the behavior of the whole group

Before changing `group.protocol`, check broker and client versions, the current assignor, custom metadata, callbacks, deployment method, and rollback options. Kafka 4.4 supports moving a group from `classic` to `consumer`; it can be converted offline when the group is empty or upgraded online under the documented compatibility conditions. Do not mix assumptions about classic `partition.assignment.strategy` with the server-side configuration of the consumer protocol.

After rollout, observe rebalance count, time to a stable group, lag per partition, consumers removed for exceeding the poll interval, and commit errors after losing an assignment. If the system has large local state, try a small change and verify recovery before applying it to every group. The [Kafka 4.4 Consumer Rebalance Protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/) describes migration constraints; [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/) and [Group Configs](https://kafka.apache.org/44/configuration/group-configs/) describe client and broker settings.

## 20. Summary: Kafka transfers ownership; the application protects work

A consumer group is one logical read divided among its members; a different group ID creates an independent read for another application. The number of partitions limits how many members can own work, and changes to members, topics, or subscriptions trigger a rebalance. The eager protocol may revoke the full assignment; the cooperative protocol moves only the partitions that need to change. Static membership reduces disruption during short restarts but can slow detection of a dead process. Heartbeats track membership, while `max.poll.interval.ms` tracks whether the application calls `poll()` often enough.

Before a partition leaves a consumer, checkpoint only durable work and stop local work that could still create an effect after ownership is gone. Once a partition is lost, do not assume the old consumer may still commit. Kafka cannot protect a database from an old worker that is still running; idempotency, fencing, and write-ownership checks belong in the application design.

The book source is Chapter 4, PDF pp.135–188, of *Kafka: The Definitive Guide*, 2nd edition; the pages and Figures 4-1 through 4-9 were read and checked. Group, rebalance, and protocol material is handled here; W174 focuses on polling, offsets, and commits. Current Java behavior and defaults are separately checked against Kafka 4.4 documentation and are not generalized to every client.

Current documentation: [KafkaConsumer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html), [Consumer Rebalance Protocol](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Group Configs](https://kafka.apache.org/44/configuration/group-configs/), [ConsumerRebalanceListener Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRebalanceListener.html), [CooperativeStickyAssignor Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/CooperativeStickyAssignor.html), and [StickyAssignor Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/StickyAssignor.html). The scenario in this note is a reasoning example; no cluster or consumer program was run.
