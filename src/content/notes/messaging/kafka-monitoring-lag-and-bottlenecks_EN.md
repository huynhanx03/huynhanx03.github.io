---
title: "Kafka Monitoring: Lag, Load, and Bottlenecks"
category: "Messaging"
tags: ["kafka", "monitoring", "consumer-lag", "metrics", "slo", "performance"]
description: "Read signals from brokers, clients, the operating system, and applications; distinguish offset lag from data freshness and trace a bottleneck to its source."
updated: 2026-11-26
translationKey: "messaging/kafka-monitoring-lag-and-bottlenecks"
draft: false
---

A payment consumer starts slowing down. The broker dashboard is green and CPU is low, but the number of unprocessed orders grows every minute. If we watch only one number, we might add brokers when the brokers have spare capacity, or add consumers when every partition is already assigned.

Monitoring is useful when it connects three things: **what users experience, which signal points to a problem, and what measurement can distinguish the likely causes**. This chapter moves from SLOs to metrics, from brokers to clients, then uses lag to find the boundary where work is stuck.

## 1. Start with what users need

Kafka users do not buy a CPU chart. They need to write events before a deadline, read them so they can be processed, and receive data that is fresh and correct enough for their business. A broker can be up while a consumer is stalled; a topic can keep receiving records while a business dashboard becomes stale.

Before choosing a metric, ask what the service promises to clients, which failures should wake an operator, and how long data must be retained to investigate a problem. The answers determine what to collect, how much detail to keep, and for how long.

Monitoring does not replace a sound design. It tells us how the system is behaving and helps narrow down why actual behavior differs from what we expected.

There is no metric list that fits every cluster. What to measure depends on the service objective, the people who will read the signals, the tools available, and the budget for operating the monitoring system. Collect too little and diagnosis becomes difficult; collect everything continuously and the cost can rise without improving decisions.

The available metrics change across versions, and no chapter can list them all; some are useful only when investigating Kafka internals. Treat the book as a map for choosing what to ask, then check the metrics for the version actually running.

## 2. A metric is a measurement with a scope, not the whole truth

Every metric answers a limited question. <code>BytesInPerSec</code> describes how quickly a broker receives bytes; it does not say whether the payload is correct or a consumer finished processing it. <code>records-lag-max</code> describes offset distance according to the Kafka client’s semantics; it does not tell us how long the oldest unprocessed record has waited.

When reading a chart, record who emits the metric, what object it counts, its unit, its time window, and when it updates. Without those details, two charts that look similar may measure different things.

## 3. Monitoring data comes from five places

| Source | Example | Question it answers well |
|---|---|---|
| Kafka application metrics | Broker metrics via JMX or a reporter | How is Kafka processing requests? |
| Logs | Broker logs, audit records, error events | Which specific event happened before the failure? |
| Infrastructure | Disk, network, load balancer, VM | Is a resource in the request path behaving differently? |
| Synthetic clients | Independent produce/consume checks | Can a real client still write and read? |
| Client metrics | Processing time, business errors, internal queues | What did the application do after receiving a record? |

In Table 13-1, the book calls the first row *Application metrics*: these are metrics Kafka exposes through JMX, not business measurements calculated by a consumer application. *Client metrics* are a separate group exposed by Kafka clients; to know what the application did after receiving a record, we still need to instrument the application itself.

Broker metrics are detailed but mainly describe the broker's point of view. For example, a broker may look healthy while clients outside the network cannot reach it; an external synthetic client can detect this by attempting a write and read. Client and application metrics are therefore often closer to the actual user experience. A complete system combines these sources instead of treating one as the only truth.

## 4. Separate metrics for alerting, debugging, and planning

Metrics for **alerting** should show a problem that affects users and needs action now. They usually align with service objectives and the current window. **Debugging metrics** can be more internal, detailed, and subjective; they can be queried or enabled when needed instead of continuously sending every dimension into the alerting path.

Metrics for **debugging** need more detail: which request slowed down, which broker is an outlier, which partition is skewed, or which rebalance happened at the same time. They may need to remain available for days or weeks, but not every detailed metric belongs on the alerting path.

**Historical metrics** help plan capacity over months or years: bytes in and out, disk growth, network usage, broker count, partition count, and configuration changes. Keep context, such as when a broker was added or the replication factor changed, or the trend will be difficult to explain.

## 5. Automation needs detail; operators need a signal hierarchy

A program can process thousands of small metrics to choose an action. An on-call operator can be overwhelmed if every metric creates an alert at the same priority. Too many false alarms can make people stop trusting the ones that matter.

Create a small set of service-level signals to decide whether immediate action is needed, then keep detailed metrics for drill-down. Many metrics by topic, partition, client ID, or broker are useful during investigation, but collecting every label indefinitely at high resolution can make storage costs and cardinality grow quickly.

Choose labels by purpose: alerts usually need stable grouping; investigations may enable detailed dimensions on demand or keep them in a system designed for the volume. Alert thresholds also need review when workload, SLOs, or service versions change; otherwise, old thresholds can create false alarms or miss new failure modes.

Think of a car’s check-engine light: the driver needs to know there is a problem and how urgent it is, while a mechanic needs many measurements to locate the faulty part. An on-call dashboard should show prioritized signals and clear actions; an investigation tool can open up detailed metrics.

## 6. Check health independently from whether metrics are still arriving

A broker that stops emitting metrics might be dead, but the agent, network path, monitoring system, or exporter could be broken too. If we alert only when a metric crosses a threshold, a silent data path can look perfectly healthy.

Monitor process liveness and the ability to make a real request. A port or health endpoint check is useful, but a successful TCP connection does not prove that produce and consume work. Pair “no new samples” alerts with an independent check to distinguish a broker failure from a collection failure.

Health checks should reflect what an instance needs to do for its role. A broker process can be alive while its controller, metadata, or storage is unhealthy; process health is not the same as service health.

## 7. Distinguish SLI, SLO, SLA, and OLA
- An **SLI** measures a service property a client experiences, such as the fraction of valid requests that receive a response within a latency limit.
- An **SLO** sets a target for an SLI over a window, such as 99.9% of requests receiving the first response byte within the agreed limit over 7 days.
- An **SLA** is a commitment to a client, often including SLOs, measurement/reporting, support, and consequences for a breach.
- An **OLA** is an operating agreement among internal teams or support providers that help deliver the SLA.

OLAs are discussed less often, but they bring the internal work needed for a service into day-to-day operations. Kafka operators may not have an SLA directly with end users; that does not prevent them from setting and communicating SLOs so everyone understands how Kafka should perform. Calling an internal SLO an SLA can create the wrong expectations, so state who makes the commitment and who owns each part.

One way to define an SLI is **good events divided by total events** in a chosen window. The book’s example counts HTTP 2xx, 3xx, and 4xx responses as successful responses; its illustrative target is at least 99% of responses in those groups over 7 days. This example depends on the service’s definition: a 4xx response may be a valid outcome for one API but an error against a different promise.

The book also uses *service-level threshold* (SLT) for the threshold set for an SLI when describing how to measure a target. Whichever term a team uses, it should state which events count as good, which requests make up the denominator, the threshold, and the measurement window. Record the measurement, threshold, time window, data source, and responsible owner.

## 8. An SLI should stay close to the client experience
A good SLI tells us whether a typical user receives the service as expected. Because that experience happens outside the broker, the book recommends measuring it from outside Kafka: infrastructure metrics help, synthetic clients exercise a real path, and client-side metrics are often closest to user experience. Broker metrics remain important for diagnosis, but they cannot by themselves prove that clients are happy.

Table 13-2 groups common questions for an SLI:

| SLI type | Question to answer |
|---|---|
| Availability | Can the client send a request and receive a response? |
| Latency | How quickly does the response return? |
| Quality | Does the response contain the correct result under the contract? |
| Security | Are requests and responses appropriately protected, authorized, or encrypted? |
| Throughput | Can the client receive enough data at the required speed? |

Customers may also care about data correctness and freshness. If the Kafka operations team does not control the producer, consumer, database, or downstream step that provides those properties, it should not promise an SLO it cannot deliver. Connect the customer to the owning team or define a shared SLO with clear boundaries.

An SLI is often easier to explain when it counts events that meet a threshold, such as requests answered within 100 ms divided by all requests. A percentile such as p99 describes a position in a distribution but does not by itself define which value is good. A histogram still helps inspect that distribution and choose a reasonable threshold before turning it into an SLI.

## 9. Use SLOs to prioritize alerts; do not wait for a breach
SLOs should guide primary alerts because they describe what customers experience; internal metrics help find the cause. SLOs often use long windows such as a week. If a team waits for the full window to breach before alerting, it may learn about the problem too late. Track the rate at which the error budget is being consumed (the burn rate) to see when the service is moving quickly toward a breach.

The book’s example assumes one million requests per week and an SLO that 99.9% of requests send the first response byte within 10 ms. The error budget is 1,000 requests per week. A normal rate of one slow request per hour consumes 0.1% of the budget per hour. When the burn rate rises to 0.4% per hour on Tuesday morning, the weekly objective can still be met. But if it reaches 2% per hour at 2 p.m. Wednesday, that trend will exhaust the budget before Friday lunchtime. After about four hours of investigation, the team reduces the burn rate to 0.4% per hour and keeps it there; by responding before the budget runs out, it avoids breaching that week’s SLO. This is an example for understanding burn rate, not a shared alert threshold for every service.

Choose windows and alert levels based on workload and impact. An internal SLI that fluctuates while users receive the service normally does not always need to wake someone up.

## 10. Do not use Kafka to report that Kafka itself is broken
Some systems send logs and metrics to Kafka, then use another monitoring system to read them. That decouples applications from the monitoring tool, but creates a dangerous dependency if Kafka itself is monitored through that same data path: Kafka can fail and take away the signal that should report the failure.

The book frames this as “who watches the watchers?” One option is a separate monitoring system with no Kafka dependency; another is for datacenters to monitor one another. Whichever design is chosen, Kafka’s alert path must still work when Kafka cannot publish messages. An external synthetic client is a useful independent signal, but the alert delivery path also needs a fallback.

## 11. JMX exposes many metrics, but the management port must be protected

In Kafka 4.4, brokers use Yammer Metrics while Java clients use Kafka Metrics; both can expose metrics through JMX or reporters. Two common collection patterns are a separate process that reads JMX from outside the JVM, or a Java agent inside the process that exposes metrics over HTTP. The book names jmxtrans, Jolokia, and MX4J as examples from its publication era; treat them as historical context rather than current default choices.

Remote JMX and JMX authentication are both disabled by default in Kafka. JMX is not read-only: a remote endpoint may allow operations on the Java application, so treat it as a management and code-execution boundary. A simple approach is to keep JMX bound to localhost and use a local exporter. If remote access is required, configure authentication and TLS, restrict the network path, and limit access to operators. Never expose JMX as a public endpoint.

If a team has little experience operating Java monitoring agents, the book suggests considering a managed monitoring service, which may bundle collectors, metric storage, graphs, and alerts. In exchange, review how it stores data, who can access it, and which operational work remains the team’s responsibility.

The book also describes ZooKeeper-era discovery of a JMX port through the <code>/brokers/ids/&lt;ID&gt;</code> znode. That discovery method depends on ZooKeeper and does not apply to KRaft. With a custom reporter configuration in Kafka 4.4, explicitly include <code>JmxReporter</code> if JMX output is still needed. Metric names and detail depend on the Kafka version and recording level; discover them from the version that is actually running instead of copying MBeans from a book edition.

## 12. Cardinality determines the cost of detailed metrics

Every combination of labels such as <code>topic</code>, <code>partition</code>, <code>client-id</code>, <code>broker</code>, and <code>group</code> can create a separate time series. Multiplying tens of thousands of partitions by many consumers and metric windows can make the data store grow quickly.

Use aggregated, low-cardinality metrics for service alerts; retain topic or partition details to locate outliers when needed. In OpenTelemetry, metric attributes also create aggregation combinations; a cardinality limit can fold excess measurements into an overflow point and reduce detail in attribute-filtered queries. The limit protects resources but does not replace good label design.

## 13. Start an investigation by classifying the scope
The book groups Kafka cluster symptoms into three categories: **a single broker**, **an overloaded cluster**, or **the controller/coordination layer**. Classify the issue before adding capacity or changing configuration because each category calls for different measurements and actions.

Start by comparing equivalent brokers, watching the trend over time, checking OS/hardware, and comparing with client experience. An unusual metric is a clue, not a diagnosis: lag may come from a consumer, latency may come from disk, and metadata symptoms may come from the controller.

## 14. Distinguish a failing broker, an overloaded cluster, and a coordination problem
**One broker has a problem.** It often appears as an outlier in cluster metrics. Check process availability, disk, network, CPU, and OS metrics: a slow disk or resources taken by another process can delay a broker before Kafka reports a clear failure. If OS/hardware issues do not explain it, inspect load imbalance, replica placement, and hot keys/partitions. Kafka may distribute replicas without distributing client traffic or partition access evenly. The book names Cruise Control as an external tool that monitors and balances partitions; it is a separate component, not something the broker automatically uses to fix every imbalance.

If leadership has drifted away from a preferred replica after a broker outage, a preferred replica election can move it back once that replica is eligible. An election changes leadership; it does not copy data or change the replica list. Choose its scope and timing deliberately. The procedure and result checks are covered in the [Kafka operations note](/en/notes/messaging/kafka-operations-upgrades-and-recovery/).

**The cluster is overloaded.** If brokers are balanced but many nodes have high request latency and a low request-handler idle ratio, the cluster may be reaching its serving limit. Compare client request patterns and load over time; if a client suddenly changed how it sends requests, its application team may be able to reduce load. Otherwise, reduce the work or add brokers after confirming that Kafka is the actual limit.

**The controller/coordination layer has a problem.** These issues are harder to diagnose. Signs can include broker metadata that is out of sync, offline replicas while other brokers appear fine, or topic-creation operations that do not complete. Active-controller count and controller queue size provide a high-level signal. Metric names and meanings depend on architecture: use the quorum/controller metrics for the KRaft version in use rather than copying ZooKeeper-era names.

## 15. An under-replicated partition is a signal to understand, not the only alert
An under-replicated partition (URP) has one or more followers that have not caught up with the leader. Table 13-3 in the book describes the per-broker metric this way:

| Property | Meaning in the book |
|---|---|
| JMX MBean | <code>kafka.server:type=ReplicaManager,name=UnderReplicatedPartitions</code> |
| Value | Integer greater than or equal to zero |

The metric says replication is behind but does not identify the cause. A broker outage, slow disk, network failure, or insufficient capacity can all raise URP. Verify the MBean name and reporting behavior on the Kafka version in use.

The book retracts its earlier recommendation to use any nonzero URP count as the primary alert: a short or harmless condition can create false alerts and train operators to ignore them. Use SLOs to detect user impact and URP to investigate, together with ISR changes, offline partitions, request latency, and infrastructure metrics. Current Kafka metrics also distinguish URP from under-min-ISR: a lagging follower and a partition that no longer satisfies <code>min.insync.replicas</code> are different risk levels.

The book separates **offline partitions count** from URP: a URP still has a leader but one or more followers have fallen behind; an offline partition currently has no leader. In Table 13-13, only the broker acting as controller reports this metric; the other brokers report zero. Its MBean is <code>kafka.controller:type=KafkaController,name=OfflinePartitionsCount</code>, and its value is a nonnegative integer. Kafka 4.4 still exposes <code>OfflinePartitionsCount</code> on the controller.

The book gives two reasons a partition may have no leader: every broker that hosts one of its replicas is down; or no in-sync replica is eligible to lead because message counts do not match while unclean leader election is disabled. Read the count with broker, replica, and election-policy state; the metric does not identify one cause by itself.

In production, a leaderless partition can prevent producers from writing and cause retries or backpressure; data consequences depend on configuration and delivery requirements. Treat it as an urgent incident signal. Identify the affected topic-partitions, surviving replicas, and ISR before choosing a response; do not treat offline count as a harmless form of URP.

The book also says that per-partition URP metrics are not very useful for day-to-day operations because there are too many partitions to watch. Keep the broker-wide URP count as a signal; when it rises, use administration tools to list the affected partitions and look for a common replica or broker.

## 16. Read URP by its shape and location, not only as a total
Read URP by **trend, reporting broker, and affected partition**. A steady value reported by many brokers may come from one broker going offline: the other brokers see their followers falling behind, while the offline broker stops emitting metrics. The total number of affected partitions often corresponds to replicas assigned to the missing broker; check that broker’s health first.

If URP fluctuates or stays elevated while no broker is offline, consider a performance/load issue. First distinguish a problem concentrated on one broker from one spread across the cluster. A slow follower on one broker can make multiple leaders report URP; list the affected partitions and look for a common replica broker. If there is no common broker and many nodes are behind, inspect cluster load, disk, network, and replication throughput.

The book’s example uses a list of under-replicated partitions with their leaders, replicas, and ISR to find a common broker. Broker 2 appears across several affected partitions, so it is the starting point for investigating replication on that broker; if there is no common broker, shift the hypothesis toward a cluster-wide issue. The list narrows the scope but does not prove the cause: still compare broker health, disk, network, and load.

Distinguish the leader from the follower that is behind. A broker can report a URP count related to its leader role; adding per-broker values may not produce a simple cluster total. Trace the affected partition and replica instead of relying on one aggregate number.

## 17. Balance is more than the number of partitions

Compare partition count, leader count, messages in, bytes in, and bytes out across brokers. Two brokers can have the same number of replicas but very different traffic because of leader placement, partition skew, or a hot key.

Table 13-4 demonstrates the comparison with three brokers: broker 1 has 100 partitions, 50 leaders, 13,130 messages/s, and 3.56 MBps bytes in; broker 2 has 101, 49, 12,842 messages/s, and 3.66 MBps; broker 3 has 100, 50, 13,086 messages/s, and 3.23 MBps. The close values suggest a fairly balanced workload in this example. The book also calls for comparing bytes out; consider all five metrics instead of using partition count alone as a proxy for load.

If leadership is skewed after an incident, a preferred leader election can return leadership to the configured preferred replicas; it does not replace workload analysis. An external balancing tool may help recommend or perform reassignment, but check rack constraints, disk, traffic, and replication before moving partitions.

The broker does not automatically reassign partitions. The book describes manually reviewing metrics and choosing replica assignments as tedious and error-prone; tools such as LinkedIn’s kafka-assigner in kafka-tools, or equivalent features in some platforms, can help. They can recommend or perform reassignment, but do not replace reviewing load, placement constraints, and the effect of the move.

Balance metrics are clues for narrowing an issue. Do not force every number to be identical when workloads and node roles differ.

Tables 13-11 and 13-12 give two MBeans: <code>kafka.server:type=ReplicaManager,name=PartitionCount</code> and <code>kafka.server:type=ReplicaManager,name=LeaderCount</code>. PartitionCount includes every replica held by a broker; LeaderCount includes only partitions for which that broker is leader. Comparing LeaderCount/PartitionCount helps identify a broker with unusually few or many leaders relative to its replica count. With even placement, RF=2 often means about 50% of each broker’s replicas are leaders; RF=3 means about 33%. These are expectations for spotting imbalance, not required values when placement or workload differs. Kafka 4.4 still documents both metrics; if leader counts are skewed, inspect election history, preferred leaders, and traffic before changing the cluster.

## 18. Find the saturated resource using a baseline

A broker may slow down because of CPU, disk I/O, network, memory pressure, or request queues. Capture a baseline while the cluster is healthy, then compare it with the incident. One absolute threshold for every broker and workload may fire too early or too late.

Signals such as high CPU, rising disk wait, network near capacity, low request-handler idle time, and rising latency together strengthen a hypothesis. If only one metric changes, gather a second piece of evidence before concluding.

The book suggests tracking operating-system metrics: CPU utilization, inbound and outbound network throughput, disk average wait time, and disk percent utilization. An exhausted resource often appears in Kafka as URP because replica fetchers need resources just like other clients. Slow replication can affect customer producers and consumers at the same time. Establish a baseline while the cluster is healthy, set thresholds for the workload, and watch the trend as traffic grows; All Topics Bytes In Rate is a broad indicator of cluster usage, not an independent capacity measurement.

Disk usage percentage is useful for estimating when storage will run out, but the book cautions that it is not itself a processing-capacity measure like CPU saturation: a broker may work normally until the filesystem fills and writes fail abruptly. Also monitor free bytes, inodes, and I/O latency.

## 19. Disk, inodes, and I/O: measure both space and waiting time

Kafka relies on disk to store logs. Track free space, data growth, inode availability, reads/writes, queue size, average wait, and utilization. Running out of space or inodes can break writes even if throughput looked healthy before.

A slow disk can increase producer latency and make follower replication fall behind. Check SMART/hardware health, controller cache, RAID/BBU where present, kernel logs, and I/O changes. A disk can have a soft failure: the machine stays up but becomes slow enough to drag down produce and replication.

Capacity trends should cover the retention policy and expected growth. A “10% disk remaining” alert does not tell us how long remains before it fills.

The book emphasizes disk failure as a common cause of degraded Kafka performance: slow log writes affect producers, while slow replica fetchers leave followers behind and raise URP. Alongside OS-level capacity and I/O, monitor device health with SMART or the hardware-management interface. For RAID, check the controller and its battery backup unit (BBU): if the write-cache battery fails, the controller may disable write cache and slow the disk even though the volume remains online.

## 20. Host-level failures can look like Kafka failures

Check hardware health, kernel messages, network-interface errors, speed/duplex, packet drops, memory pressure, swap, other processes consuming CPU/disk, and configuration differences between nodes. A disk, cable, or unexpected process on one broker can create producer backpressure and slow other clients.

Keep host and broker configurations consistent with configuration management. When one node is an outlier, compare hardware, kernel, mounts, JVM, NIC, disk controller, agents, and recent changes with a healthy node.

Do not blame broker code just because a Kafka dashboard is where the first symptom appeared. Use measurements close to the cause to identify the component.

Not every hardware failure shuts the machine down. A degraded DIMM or CPU can be bypassed while the system keeps running with fewer resources; IPMI and hardware-management tools can expose this, while <code>dmesg</code> shows kernel messages. Check network cables/connectors, speed and duplex at both ends, and NIC error counters; undersized OS network buffers or too many connections can also cause trouble. If hardware looks healthy, find another process consuming CPU/RAM, for example with <code>top</code>, then compare broker and host configuration with the baseline. Central configuration management helps prevent drift between brokers.

A slow disk on one broker can affect more than that node’s own dashboard: producers connect to brokers that lead partitions, and one slow leader can create producer backpressure. When many clients slow down together, check whether they share a broker or resource before concluding that the entire cluster is uniformly overloaded.

## 21. Controller metrics must match the Kafka architecture

The book describes active-controller and controller-queue metrics for the ZooKeeper-era architecture. In Kafka 4.4 KRaft, monitor quorum state/leader, current epoch, high watermark, log end offset, controller event queue/operation timeout, and metadata apply/load errors according to the current documentation.

In the book’s ZooKeeper context, Table 13-5 gives the active-controller MBean as <code>kafka.controller:type=KafkaController,name=ActiveControllerCount</code>, with a value of zero or one. At any time the cluster needs exactly one controller: none can leave state changes such as topic/partition creation unavailable; multiple brokers claiming the role may indicate an old controller thread that did not exit. This is a historical way to interpret the metric, not a restart procedure for KRaft. For a current cluster, identify its metadata mode and version before using a metric or remediation procedure.

Table 13-6 then covers **controller queue size**: the MBean is <code>kafka.controller:type=ControllerEventManager,name=EventQueueSize</code>, with a nonnegative integer value. The queue can rise while brokers send requests or administrators perform operations; one spike is not enough to conclude there is a fault. If it keeps growing or stays high without falling, the controller may not be processing events quickly enough and metadata operations can slow down. Kafka 4.4 also documents EventQueueSize and EventQueueTimeMs; read both queue depth and wait time using the metrics and deployment behavior for the version in use.

A cluster with many “up” brokers does not necessarily have a healthy metadata quorum. Brokers and controllers have different roles; one process can hold multiple roles depending on <code>process.roles</code>. Read only the metrics that apply to a node's role.

If topic creation or leader election is slow while the client data path still works, inspect the control plane separately instead of looking only at bytes in and out.

## 22. Thread idleness and queues show where requests are waiting

Network threads read and write sockets; request handlers process requests. Low <code>RequestHandlerAvgIdlePercent</code> may mean handlers are busy, while a growing request queue means requests are waiting to be handled. Network-processor idle and request/socket metrics help locate pressure in the network layer.

Table 13-7 gives the MBean <code>kafka.server:type=KafkaRequestHandlerPool,name=RequestHandlerAvgIdlePercent</code>, a floating-point value from zero to one. It measures the fraction of time request-handler threads are not busy: 0.2 means the pool is idle about 20% of the time, not that 20% of requests fail. Network threads mainly move data over sockets; request handlers perform request work such as reading/writing messages and can be more affected by broker load.

The book treats idle below 20% as a signal to investigate and below 10% as often indicating an active performance issue. These are book heuristics, not universal thresholds. Kafka 4.4 describes a value above 0.3 as ideal, so start with a baseline, queue, and observed latency rather than copying one threshold. A busy handler pool can mean too few threads or too much work per request. The book suggests using processor count as a starting point for handler count; measure CPU, disk, and request mix before increasing threads. Kafka can place requests that must wait on a condition in purgatory instead of occupying a handler throughout the wait.

Time in a queue differs from local processing and time waiting for followers. A rise in total request latency can come from any phase in the sequence; examining each phase narrows down the bottleneck.

Do not increase thread counts by reflex. If handlers are waiting on disk, a remote follower, or a downstream quota, more threads will not make the constrained resource faster.

The book uses message-format compatibility as an example of unnecessary handler work. Before Kafka 0.10, the broker could have to decompress a batch, validate records, assign offsets, and recompress it; the then-new format let the broker skip some recompression when clients and brokers were compatible. This is history about one protocol transition, not guidance to enable a 0.10 setting today. Kafka 4.4 describes current record batches with magic value 2 and exposes conversion metrics such as <code>MessageConversionsTimeMs</code>, <code>MessageConversionsPerSec</code>, and temporary memory. If conversion work is suspected, inspect current-version metrics and client/broker compatibility; do not copy an old setting.

## 23. Bytes in, bytes out, and replication are different flows

Client bytes in, replication bytes in, bytes out to clients, and replication bytes out should be read separately. Bytes out may be many times bytes in because of replication and multiple consumers; a high ratio does not prove an issue by itself.

The book’s tables name aggregate flows. Table 13-8 uses <code>kafka.server:type=BrokerTopicMetrics,name=BytesInPerSec</code> for producer data entering a broker. Table 13-9 uses <code>...name=BytesOutPerSec</code>, and its callout says bytes out also includes replication traffic. Kafka 4.4 separates these more explicitly: <code>BytesInPerSec</code>/<code>BytesOutPerSec</code> for clients and <code>ReplicationBytesInPerSec</code>/<code>ReplicationBytesOutPerSec</code> for other brokers. When comparing dashboards or billing totals, check whether a metric counts client traffic, replica traffic, or both.

A broker may not know how many individual records it sent if it only forwards batches without opening each message. Therefore, the book explains why there is no broker messages-out metric equivalent to messages-in; fetch request rate counts requests, not records.

Write down which flow a metric includes before using it as a throughput SLI or tenant billing input. A bytes-per-record calculation is meaningful only when the windows and sources match.

Table 13-10 adds <code>kafka.server:type=BrokerTopicMetrics,name=MessagesInPerSec</code>: records received per second regardless of record size. Compare messages in with bytes in over the same scope and window to estimate average record size or find a broker receiving disproportionate traffic. There is no equivalent broker messages-out count because the broker may forward a whole batch without opening every record; fetches/s counts fetch requests, not records sent.

## 24. Rate, total, and time window answer different questions

Kafka commonly exposes both rates and cumulative counters. A one-minute rate reacts quickly to a spike; five-to-fifteen-minute rates smooth variation; a mean since process start is more stable but is not always suitable for alerting. A total counter can show the absolute increase between two samples.

In the book’s rate tables, seven attributes include two descriptive labels (<code>EventType</code>, <code>RateUnit</code>), four rates (<code>OneMinuteRate</code>, <code>FiveMinuteRate</code>, <code>FifteenMinuteRate</code>, <code>MeanRate</code>), and <code>Count</code>. Rates are expressed per second even though their smoothing windows are 1, 5, 15 minutes, or since broker start; <code>Count</code> is cumulative since the process started. Kafka 4.4 has a corresponding cumulative metric with a <code>-total</code> suffix for rate metrics. Do not treat a 15-minute rate as an instantaneous value or compare a counter across a broker restart without handling the reset.

Do not treat an absolute counter as a rate. Calculate its change over time, account for process restarts, and use consistent units: bytes/s, records/s, requests/s, or milliseconds. If a dashboard's sampling window is longer than a spike, the alert may miss it.

A flat average does not prove there is no tail latency. Combine rates with histograms/percentiles and per-broker or per-partition distributions when diagnosing.

The book also includes <code>kafka.server:type=ReplicaManager,name=PartitionCount</code> and <code>...name=LeaderCount</code> among broker metrics. PartitionCount includes every replica assigned to a broker, leaders and followers; LeaderCount includes only partitions for which that broker is leader. The two numbers answer different questions. You can compare LeaderCount/PartitionCount across brokers: with even replica placement, RF=2 often gives each broker about half its replicas as leaders, while RF=3 gives about one third. That is an expectation from balanced placement, not an invariant for every cluster. Kafka 4.4 still documents both metrics; if leader count is skewed, check election history, preferred leaders, and traffic before changing the cluster.

At the end of p564, the book starts moving from URP to **offline partitions count** as a separate signal. It is not the same as a slow follower: a URP still has a leader, while an offline partition affects serviceability. The next block explains the definition and metric in detail; Kafka 4.4 exposes <code>kafka.controller:type=KafkaController,name=OfflinePartitionsCount</code> for the number of offline topic partitions.

## 25. Request latency consists of several broker-side phases

Kafka emits request metrics by API request type. Table 13-14 in the book is an inventory for Kafka 2.5.0. Its names are <code>AddOffsetsToTxn</code>, <code>AddPartitionsToTxn</code>, <code>AlterConfigs</code>, <code>AlterPartitionReassignments</code>, <code>AlterReplicaLogDirs</code>, <code>ApiVersions</code>, <code>ControlledShutdown</code>, <code>CreateAcls</code>, <code>CreateDelegationToken</code>, <code>CreatePartitions</code>, <code>CreateTopics</code>, <code>DeleteAcls</code>, <code>DeleteGroups</code>, <code>DeleteRecords</code>, <code>DeleteTopics</code>, <code>DescribeAcls</code>, <code>DescribeConfigs</code>, <code>DescribeDelegationToken</code>, <code>DescribeGroups</code>, <code>DescribeLogDirs</code>, <code>ElectLeaders</code>, <code>EndTxn</code>, <code>ExpireDelegationToken</code>, <code>Fetch</code>, <code>FetchConsumer</code>, <code>FetchFollower</code>, <code>FindCoordinator</code>, <code>Heartbeat</code>, <code>IncrementalAlterConfigs</code>, <code>InitProducerId</code>, <code>JoinGroup</code>, <code>LeaderAndIsr</code>, <code>LeaveGroup</code>, <code>ListGroups</code>, <code>ListOffsets</code>, <code>ListPartitionReassignments</code>, <code>Metadata</code>, <code>OffsetCommit</code>, <code>OffsetDelete</code>, <code>OffsetFetch</code>, <code>OffsetsForLeaderEpoch</code>, <code>Produce</code>, <code>RenewDelegationToken</code>, <code>SaslAuthenticate</code>, <code>SaslHandshake</code>, <code>StopReplica</code>, <code>SyncGroup</code>, <code>TxnOffsetCommit</code>, <code>UpdateMetadata</code>, and <code>WriteTxnMarkers</code>. This is a release-era inventory; inspect the broker version in use instead of treating the table as a permanent contract.

The book describes eight measurements for each request type. Table 13-15 uses Fetch as its example; substitute the request type being investigated for <code>request=Fetch</code>:

| Metric | MBean in the book | What it measures |
|---|---|---|
| <code>TotalTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=TotalTimeMs,request=Fetch</code> | From broker receipt until the response is sent. |
| <code>RequestQueueTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=RequestQueueTimeMs,request=Fetch</code> | Time the request waits before processing begins. |
| <code>LocalTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=LocalTimeMs,request=Fetch</code> | Leader processing time, including sending data to disk but not necessarily flushing it. |
| <code>RemoteTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=RemoteTimeMs,request=Fetch</code> | Time spent waiting for followers before processing can complete. |
| <code>ThrottleTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ThrottleTimeMs,request=Fetch</code> | Time the response is held to enforce a client quota. |
| <code>ResponseQueueTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ResponseQueueTimeMs,request=Fetch</code> | Time a completed response remains in a queue. |
| <code>ResponseSendTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ResponseSendTimeMs,request=Fetch</code> | Time actually spent sending the response to the client. |
| <code>RequestsPerSec</code> | <code>kafka.network:type=RequestMetrics,name=RequestsPerSec,request=Fetch</code> | Rate at which the broker receives and processes this request type. |

Reading total time with the six timing phases helps locate delay in the queue, local processing, followers, quota, or response path. The rate shows which request type is creating load; some administrative operations are rare, so their low rate says little about normal capacity. Kafka 4.4 still has request-rate and phase-time metrics, but the request list, tags, and export shape can differ from the book's Kafka 2.5.0 table.

Fetch latency also depends on <code>fetch.min.bytes</code>, <code>fetch.max.wait.ms</code>, and available data. A request may wait by design when a topic is quiet, so a high total time does not alone prove that the broker is slow. Compare request type, client configuration, throughput, and phases before diagnosing it.

## 26. Percentiles show the tail, not just a typical request

The mean tells you how long a request typically takes; percentiles show the slow tail. The book lists <code>Count</code>, <code>Min</code>, <code>Max</code>, <code>Mean</code>, <code>StdDev</code>, and the <code>50th</code>, <code>75th</code>, <code>95th</code>, <code>98th</code>, <code>99th</code>, and <code>999thPercentile</code> attributes for timing metrics. In this naming convention, <code>999thPercentile</code> means p99.9, not the 999th percentile. <code>Count</code> is the number of requests since the broker process started; the book also describes statistics in relation to process uptime, so check uptime and how the current release forms its sample window.

p99 is the threshold at or below which 99% of observations in the sample fall; the remaining 1% are slower. p99.9 focuses further into the tail. If the mean or p50 stays stable while p99 rises, a small set of brokers, partitions, or clients may be slow in a way the average hides.

The book recommends collecting, at minimum, the **mean**, one high percentile such as p99 or p99.9 of **TotalTime**, and **RequestsPerSec** for every request type. If the budget allows, collect the six other timing metrics for every type to locate the slow phase. Fixed alert thresholds are difficult: Fetch time depends on how long the client waits, how busy the topic is, and network speed. Build a baseline; p99.9 of TotalTime is especially useful for Produce, and a sharp rise can signal a broad range of performance problems.

A percentile only makes sense with its scope, sample window, and request type. A histogram or aggregation system must retain enough of the distribution; do not average broker p99s and call the result the cluster-wide p99. Use percentile trends as investigation signals, not as a cause by themselves or a replacement for an SLI.

## 27. Topic and partition metrics are for focused investigations

Topic- and partition-level metrics turn a broker-wide symptom into a specific question: which topic suddenly increased traffic, which topic has failed fetch/produce requests, or which partition is retaining more data? Table 13-16 uses <code>TOPICNAME</code> as a placeholder; substitute the real topic when querying JMX.

| Per-topic metric | MBean in the book |
|---|---|
| Bytes in rate | <code>kafka.server:type=BrokerTopicMetrics,name=BytesInPerSec,topic=TOPICNAME</code> |
| Bytes out rate | <code>kafka.server:type=BrokerTopicMetrics,name=BytesOutPerSec,topic=TOPICNAME</code> |
| Failed fetch rate | <code>kafka.server:type=BrokerTopicMetrics,name=FailedFetchRequestsPerSec,topic=TOPICNAME</code> |
| Failed produce rate | <code>kafka.server:type=BrokerTopicMetrics,name=FailedProduceRequestsPerSec,topic=TOPICNAME</code> |
| Messages in rate | <code>kafka.server:type=BrokerTopicMetrics,name=MessagesInPerSec,topic=TOPICNAME</code> |
| Fetch request rate | <code>kafka.server:type=BrokerTopicMetrics,name=TotalFetchRequestsPerSec,topic=TOPICNAME</code> |
| Produce request rate | <code>kafka.server:type=BrokerTopicMetrics,name=TotalProduceRequestsPerSec,topic=TOPICNAME</code> |

This is the book-era JMX inventory. For Kafka 4.4, check the current scope and metric names: client bytes and replication bytes are separated in current monitoring, so do not read the book's bytes-out row as client traffic alone.

Per-topic metrics are often enough for routine dashboards and investigations. Per-partition metrics can create thousands of series: they are useful after narrowing a problem or when tracking retained storage and cost, but are usually not worth collecting at high resolution for every partition at all times. Partition size in bytes estimates data retained on disk; a large size difference between partitions of the same topic may suggest uneven key distribution, but record size or traffic can also differ. Treat it as a clue to investigate, not proof of a partitioner bug.

## 28. Log start and end offsets are not an exact record count

Table 13-17 in the book lists four topic-partition metrics; replace <code>TOPICNAME</code> and the partition number with values from the cluster:

| Metric | MBean in the book | Meaning |
|---|---|---|
| Partition size | <code>kafka.log:type=Log,name=Size,topic=TOPICNAME,partition=0</code> | Bytes retained on disk for the partition. |
| Log-segment count | <code>kafka.log:type=Log,name=NumLogSegments,topic=TOPICNAME,partition=0</code> | Number of log-segment files on disk. |
| Log end offset | <code>kafka.log:type=Log,name=LogEndOffset,topic=TOPICNAME,partition=0</code> | Highest offset recorded in the partition. |
| Log start offset | <code>kafka.log:type=Log,name=LogStartOffset,topic=TOPICNAME,partition=0</code> | Lowest offset still in the partition. |

Kafka 4.4 still exposes metrics for partition size, segment count, and both offset boundaries; verify the exact names, tags, and scope for the running release. Size and segment count help track storage and resource use. But <code>logEndOffset - logStartOffset</code> is not the number of records present: compaction can delete old records while leaving offset gaps, and aborted records can also make the offset range differ from the records a consumer returns.

Offsets are still useful for locating progress. The book gives a use case of mapping a timestamp to a more precise offset and moving a consumer back to a point in time; this matters less after Kafka 0.10.1 introduced a time-based index. Use size metrics for capacity, offsets for position/lag with their defined semantics, and application metrics when the question is how many business events remain to process.

## 29. JVM garbage collection can explain latency and pauses

Broker metrics can show that requests are slow without showing whether the JVM caused it. Read GC counts and time alongside request latency, throughput, heap pressure, and consumer pauses to see whether a JVM pause preceded the incident.

Table 13-18 uses Oracle JRE 1.8 G1 as its example: it names two collectors, <code>G1 Old Generation</code> (full GC) and <code>G1 Young Generation</code>. For each collector, <code>CollectionCount</code> is the number of cycles and <code>CollectionTime</code> is accumulated milliseconds since the JVM started. These are cumulative counters; take deltas over a window to estimate GC rate and the share of process time spent collecting. Average time per cycle can help, but total GC time is usually more useful in normal operations.

G1 bean names and generation labels depend on the runtime and collector, so do not hard-code them into dashboards shared by different JVMs. Java SE 25 still defines <code>GarbageCollectorMXBean</code> with count/time; a JDK-specific extension may provide <code>LastGcInfo</code> and notifications. In the book's example, <code>LastGcInfo</code> is composite data containing duration, GC thread count, ID, startTime, and endTime; duration is the easiest field to use. It describes only the latest GC, so a collector that runs young GC frequently may complete several cycles between scrapes. To observe each cycle, use a notification mechanism supported by the collector rather than treating one <code>LastGcInfo</code> read as full history.

A long GC pause can slow requests, delay heartbeats/polls, trigger rebalances, and create a lag spike even when broker CPU is low. Heap is only part of memory use: Kafka also depends on filesystem cache and native memory, so a heap chart alone cannot describe host RAM pressure.

## 30. File descriptors and operating-system metrics complete the view

A broker opens file descriptors (FDs) for log segments and network connections. The book points to two OperatingSystem MXBean values: <code>MaxFileDescriptorCount</code> is the process limit, and <code>OpenFileDescriptorCount</code> is the number currently open. Many segments and connections add up; a connection-close bug can exhaust the limit before Kafka has an obvious metric for it. The current JDK UnixOperatingSystemMXBean still provides both measurements on supported systems. Track both the value and the open/max ratio to detect FD exhaustion early.

The JVM is not a substitute for an operating-system agent. Track host CPU, memory/swap, disk, and network. Kafka often keeps its heap relatively small so the remaining memory can serve the filesystem cache, but swap use still needs monitoring to detect host pressure or competition from other processes.

For CPU, load average is work waiting for CPU or other resources, not a CPU percentage. Linux reports 1-, 5-, and 15-minute averages; the load includes tasks in uninterruptible sleep such as I/O waits. Compare it with processor count and inspect <code>us</code> (user), <code>sy</code> (kernel), <code>ni</code> (low-priority), <code>id</code> (idle), <code>wa</code> (I/O wait), <code>hi</code>/<code>si</code> (hardware/software interrupts), and <code>st</code> (hypervisor steal) separately. The book uses load 1 on a one-CPU host and load about 24 on a 24-CPU host to illustrate demand relative to CPU count. This is only an approximate comparison: load also counts tasks in uninterruptible I/O sleep, so load 24 does not prove all 24 CPUs are busy. Check idle, I/O wait, and actual CPU utilization as well.

Disk is often the most important subsystem for Kafka because records are persisted. Track space and inodes to avoid filling the volume, especially where partition data is stored; for I/O, observe reads/writes per second, average queue sizes, average wait time, and disk utilization. Network in/out is commonly reported in bits per second. Replication makes a broker send data back out; consumers also read from brokers, so outbound traffic can exceed inbound many times. Multiplying by replication factor is only a workload-level approximation, not a substitute for measuring each broker.

Combine host metrics with hardware health and kernel logs. Kafka metrics cannot tell you that a disk controller's cache battery failed, a NIC started dropping frames, or a kernel error appeared.

## 31. Broker logs need useful defaults and bounded debug windows

INFO logs provide a baseline for broker state; if everything shares one file, disk can fill quickly. The book separates two INFO loggers: <code>kafka.controller</code> records topic creation/modification, broker-state changes, and cluster activity such as preferred-replica elections and partition moves; <code>kafka.server.ClientQuotaManager</code> records produce/consume quota activity. These are edition-era names: verify logger names and controller roles on the Kafka release in use.

There is no single metric proving that every log-compaction thread is healthy. A cleaner failure for one partition can silently stop compaction work. The book suggests the <code>kafka.log.LogCleaner</code>, <code>kafka.log.Cleaner</code>, and <code>kafka.log.LogCleanerManager</code> loggers at DEBUG to see partitions, sizes, and message counts being compacted; under normal workloads this amount may be manageable, but verify volume before enabling it.

To trace individual requests, <code>kafka.request.logger</code> at DEBUG records endpoints, timings, and summaries; TRACE adds topic/partition details but, according to the book, not message payloads. It can generate a very large volume, so use a defined investigation window with an owner who will turn it off, restrict access, and cap disk/retention. Logs contain endpoints and operational metadata and should be protected.

Metrics show that a rate or latency changed; logs help identify the event that preceded it. Send important audit logs somewhere an intruder cannot erase merely by deleting the broker disk.

## 32. Producer metrics reveal errors, buffering, and broker response time

A broker sees only requests that have reached the server; it cannot see records still waiting in an application-side buffer. To know whether a producer can send and where it is waiting, monitor the client itself. This chapter uses the official Java client as its example; libraries in other languages can expose different names and metrics.

Table 13-19 groups producer MBeans into three scopes. The book replaces real IDs with placeholders:

| Scope | MBean pattern in the book |
|---|---|
| Whole producer | <code>kafka.producer:type=producer-metrics,client-id=CLIENTID</code> |
| Per broker node | <code>kafka.producer:type=producer-node-metrics,client-id=CLIENTID,node-id=node-BROKERID</code> |
| Per topic | <code>kafka.producer:type=producer-topic-metrics,client-id=CLIENTID,topic=TOPICNAME</code> |

Newer MBeans group many attributes into fewer beans. This reduces the number of time series to manage, but an overall average can hide one abnormal broker or topic. The older Java producer client described in the book exposed additional percentiles and moving averages but is no longer supported; do not build a new dashboard around its bean layout.

Start by separating four different questions:

| Metric | What it measures | How to read it |
|---|---|---|
| <code>record-error-rate</code> | Rate of record sends that end in an error | The book expects this to be zero. If it is not, inspect callbacks/futures and the failure cause; in the ordinary send path, an error after retries/backoff are exhausted means the producer could not deliver the record. |
| <code>record-retry-rate</code> | Rate of record sends being retried | Retry is a normal recovery mechanism, so not every retry is an incident. Read its trend with final errors and latency. |
| <code>request-latency-avg</code> | Time for a producer request and broker response as observed by the client | Establish a workload-specific baseline. This is request latency, not the full time from application record creation to business completion. |
| <code>record-queue-time-avg</code> | Time a batch spends in the send buffer before it is sent | A rise can indicate batching delay or a blocked sender; it is on the client side, not broker processing time. |

Producer rate metrics use different units. In the book’s example, <code>outgoing-byte-rate</code> is bytes/second, <code>record-send-rate</code> is records/second, and <code>request-rate</code> is requests/second. Kafka 4.4 documentation places <code>outgoing-byte-rate</code> at node scope and <code>byte-rate</code> at topic scope. A request can contain multiple batches, and each batch contains records for one topic-partition. These rates are not interchangeable: request rate can fall while record rate stays steady simply because batching became more efficient.

Size metrics explain that relationship: <code>request-size-avg</code> is request size; <code>batch-size-avg</code> is the average size of a batch for one partition; <code>record-size-avg</code> is record size; and <code>records-per-request-avg</code> is the average number of records in a request. When tuning throughput or latency, read them together instead of optimizing one number in isolation.

After <code>send()</code>, the producer usually waits for one of two conditions before closing its current batch: the batch reaches <code>batch.size</code>, or it has waited for <code>linger.ms</code>. <code>record-queue-time-avg</code> exposes part of that wait and helps evaluate the batching/latency tradeoff. It does not tell whether a record completed downstream processing.

Per-broker metrics help when request latency or connectivity is poor at only one node. Byte/request rates can change with partition leadership and cluster state, so there is no fixed “correct” value for each broker. Per-topic metrics help locate a topic with errors or traffic, but they are worth collecting continuously only when a producer handles a manageable number of topics; a MirrorMaker writing hundreds or thousands creates cardinality and alerting problems. Use detailed scopes to investigate, while regular dashboards start with producer-wide signals and important topics.

Kafka 4.4 still distinguishes producer-wide, per-node, and per-topic scopes. Related signals can include <code>record-error-rate</code>, <code>record-retry-rate</code>, <code>record-queue-time-avg</code>, <code>request-latency-avg</code>, <code>produce-throttle-time-avg</code>, batch size, buffer availability, and waiting threads. Names, scope, and exposure depend on the client version; inspect the client actually running before creating alerts.

## 33. Consumer metrics describe fetches, processing, commits, and group changes

Table 13-20 divides consumer metrics into five scopes. Scope tells you where a measurement comes from; it does not by itself mean that the metric is suitable for alerting:

| Scope | MBean pattern in the book | What it helps observe |
|---|---|---|
| Overall consumer | <code>kafka.consumer:type=consumer-metrics,client-id=CLIENTID</code> | Client activity and some lower-level network details. |
| Fetch manager | <code>kafka.consumer:type=consumer-fetch-manager-metrics,client-id=CLIENTID</code> | Bytes, records, requests, and fetch sizes for the whole consumer. |
| Per topic | The same fetch-manager MBean with <code>topic=TOPICNAME</code> | Isolate traffic by topic when a client consumes several topics. |
| Per broker node | <code>kafka.consumer:type=consumer-node-metrics,client-id=CLIENTID,node-id=node-BROKERID</code> | Narrow down requests or connectivity to one broker. |
| Coordinator | <code>kafka.consumer:type=consumer-coordinator-metrics,client-id=CLIENTID</code> | Observe group work such as commits, heartbeats, and synchronization/rebalances. |

For “how fast is this consumer receiving data?”, the fetch manager is usually more useful than the overall bean. <code>bytes-consumed-rate</code> is bytes/second; <code>records-consumed-rate</code> is records/second; <code>fetch-rate</code> is requests/second; <code>fetch-size-avg</code> is average bytes per fetch; and <code>records-per-request-avg</code> is average records per request. The consumer has no direct equivalent of the producer's <code>record-size-avg</code>; if average record size matters, infer it carefully from rates/counters over the same window or measure after the application receives records.

<code>fetch-latency-avg</code> is fetch request time. Do not automatically treat it as broker saturation: <code>fetch.min.bytes</code> and <code>fetch.max.wait.ms</code> influence how long the server waits before responding to a local-log fetch. In Kafka 4.4, <code>fetch.max.wait.ms</code> does not control remote-fetch waiting; the broker-side <code>remote.fetch.max.wait.ms</code> setting covers that scope. For a steady, busy topic, the metric may help diagnose a problem; for a sparse topic, a fetch may return quickly when data exists and otherwise wait up to the configured limit. Compare it with traffic, fetch size, throttling, and the workload's own baseline.

<code>records-lag-max</code> on the fetch manager looks convenient but has two limits: it reflects the largest partition lag in its window against the current position observed by the client, not the committed offset; and it exists only while the consumer is running and updating the metric. If the client dies or stops scraping, the last value can be stale. Use it to debug the client side, but monitor lag externally from broker end offsets and committed offsets when you need durable group progress. Without external monitoring, this client metric is a fallback rather than a complete measurement.

Do not alert that “consume rate must always exceed X” without checking whether producers have work. Kafka decouples producers and consumers: a producer may correctly stop sending, leaving a consume rate of zero without a failure. Compare input rate, consumer rate, committed lag/age, assignments, and freshness objectives before drawing a conclusion.

Per-broker and per-topic metrics are mainly for narrowing down a problem. Per-broker <code>request-latency-avg</code> can reveal a slow connection; incoming bytes/request rates show which broker the client is reading from. Per-topic metrics help when the client reads several topics; with one topic they repeat the fetch-manager signal, while with thousands of topics cardinality makes dashboards and thresholds hard to maintain. For topic-level drill-down, prioritize consumed bytes/records and fetch size, and collect them only for a scope tied to a concrete diagnostic question.

Kafka 4.4's Java consumer has separate metric groups for polling, fetching, coordination, per-broker, and per-topic activity. Examples include <code>time-between-poll-avg</code>, <code>poll-idle-ratio-avg</code>, commit/rebalance timing, <code>fetch-latency-avg</code>, <code>records-consumed-rate</code>, and current-position lag. Exact names vary by client version and group protocol. Confirm semantics before combining metrics into one alert.

## 34. Polling, processing, commits, and rebalances can all pause progress

A consumer calls <code>poll()</code> to receive records and maintain group membership. If application work blocks the polling thread too long, the client may miss its expected polling cadence or trigger a rebalance, depending on the group protocol and configured limits. During a rebalance, useful processing can pause while partitions move between members.

Compare time between polls, poll idle ratio, processing time, heartbeat response time, sync/rebalance rate and duration, commit latency, and assigned partitions. Repeated rebalances can make a consumer appear slow even if each processing step is fast.

The coordinator tracks group membership through joins and heartbeats, then assigns partitions. In the book’s example, <code>sync-time-avg</code> measures average sync time and <code>sync-rate</code> counts syncs per second; a stable group should have a sync rate near zero, while a spike should be compared with member joins/leaves, deployments, or assignment changes. Offset commits also pass through the coordinator and are stored as records in <code>__consumer_offsets</code>; monitor <code>commit-latency-avg</code> against a baseline. <code>assigned-partitions</code> counts partitions per consumer instance. Compare members to detect imbalance, but equal partition counts do not prove equal work when keys or traffic are skewed. Coordinator metric names and details vary by group protocol.

Do not infer application completion from the time a record left the broker. Measure the business step that matters, such as a database commit or downstream acknowledgement, and keep the offset-commit policy consistent with that step.

## 35. Quota throttling is intentional delay, not necessarily a request error

Kafka quotas limit the traffic or request share assigned to a client/user. The broker may hold responses to keep a client within its quota without returning an ordinary error code that clearly says “throttled.” Monitor producer <code>produce-throttle-time-avg</code> and consumer <code>fetch-throttle-time-avg</code>.

If throttle time rises while client throughput flattens, inspect the effective quota and its scope before adding brokers. Quotas protect shared capacity; raising one may simply move the bottleneck to disk, network, or another tenant. Conversely, an unexpectedly low quota can make a healthy broker look like a slow consumer.

Table 13-21 in the book maps two client signals to their beans: consumer <code>fetch-throttle-time-avg</code> is in the fetch-manager MBean; producer <code>produce-throttle-time-avg</code> is in the producer metrics MBean. Collecting these is safe even when quotas are not currently enabled; it helps reveal a policy applied later. In current Kafka, clients are unlimited by default, and quotas can apply to a user, client ID, or their combination; Kafka 4.4 also has request quotas measured as a percentage of request-processing time in addition to bandwidth quotas.

Record the client ID/principal and quota scope so an operator can connect the throttle signal to the policy that caused it. Throttle time shows that a client was delayed; it does not identify the effective quota or who changed the policy.

## 36. Consumer lag is an offset difference for a group and partition

For partition <code>orders-7</code>, compare the group's committed next offset with the partition's log end offset. Their difference is an offset-lag measurement. Do this for every partition the group consumes; a topic-wide average can hide one partition that is far behind.

Kafka CLI group descriptions show fields such as CURRENT-OFFSET, LOG-END-OFFSET, and LAG. This is useful for investigation and for an external monitor comparing broker state with committed group state. In Kafka 4.4, consumers using the newer consumer group protocol can also change which DESCRIBE permissions an administrative tool needs.

Compaction and offset gaps mean this difference is not always the exact number of readable records. State the unit and source of the lag metric so users know what it represents.

## 37. A consumer's lag metric is not the same as committed-offset lag

The Java consumer publishes <code>records-lag-max</code>, the largest lag across partitions observed by the client. Current Kafka documentation states that this metric uses the consumer's **current position**, not the committed offset. It is also emitted by the consumer, so it may stop updating if the client is stalled or offline.

The current position may advance when records are fetched, before the application finishes processing or committing them. Therefore, the client may report little lag while the committed offset remains far from the log end. If the consumer dies, a stale client metric cannot tell an external monitor whether the process has stopped.

Use the client metric to understand the fetch view of a running client; use an external group-offset view when the question is “how far is the saved checkpoint behind the log end?” Neither measurement alone tells us business freshness.

## 38. Lag count and record age answer different questions

Lag count measures offset distance. Record age or freshness measures the time elapsed from a defined event point to a defined processing point. Ten thousand records can represent milliseconds on a busy topic and hours on a quiet one.

Name the timestamps in the calculation: producer event time, broker append/ingest time, consumer processing time, or downstream completion time. Producer clocks can drift; event-time fields can be backdated; a late event may have an old business timestamp even when it was processed promptly.

For a user-facing freshness promise, measure age where data becomes usable. For a capacity investigation, lag and rate may be more actionable. Keep these as separate signals rather than converting a record count into minutes without a traffic model.

## 39. Growth rate and catch-up time show whether a group is recovering

Let input rate be <code>λ</code> records/s and successful processing rate be <code>μ</code>. While <code>λ &gt; μ</code>, lag grows at approximately <code>λ − μ</code>. If processing later exceeds input and both rates remain stable, an approximate recovery time is:

<code>backlog ÷ (μ − λ)</code>

This is a planning estimate, not a deadline guarantee. Partition skew, changing record sizes, batching, rebalances, retries, downstream latency, retention, and producer bursts can make a simple average-rate calculation wrong.

Graph the lag slope together with input rate, processed/committed rate, and record age. A large backlog that is shrinking differs from a smaller backlog that continues to grow.

## 40. Partition skew can make a group average misleading

Partitions are the unit of consumer parallelism. If one key produces most records for one partition, other consumers may be idle while that partition's lag grows. The total records-per-second rate can look healthy while a hot partition falls behind.

Inspect lag and age per partition, per-partition input/consume rates when available, key distribution, and assigned partitions per member. Compare the busiest partition with the rest. A routing or key-skew problem needs different action from a shortage of cluster-wide capacity.

Adding consumers helps only when there are unassigned partitions and the work can run in parallel. Within one consumer group, a partition is assigned to at most one member at a time.

## 41. Lag can be low while data is stale, missing, or wrong

A consumer may commit offsets before durable business processing, skip a range after an operator resets offsets, send poison records to a dead-letter path, or read the wrong topic. In those cases, low offset lag does not prove that every required event reached the correct business state.

A consumer may also receive no new input: lag stays at zero while the producer has silently stopped. Monitor input activity and synthetic end-to-end checks when “no events arrived” is itself a failure.

Correctness and freshness need application-level signals: source-to-result counts, processing outcomes, age at completion, duplicate/replay rate, and reconciliation with business state. Offset monitoring is necessary but not sufficient.

## 42. External lag monitoring can still see a stopped consumer

A separate process can compare each group's committed offset with the broker's log end offset even when the consumer client is not emitting metrics. This provides a stable view across partitions but can create many time series and a lot of Admin API load in a cluster with thousands of partitions.

The book describes Burrow as one example that evaluates progress and reports a group state such as healthy, falling behind, or stopped. Instead of comparing lag with only a fixed threshold, Burrow stores each partition’s commit history, compares it with the broker’s head offset, then observes how offsets and lag move across a time window. This can distinguish a consumer that is still advancing slowly from one that has stopped; enough history is needed, so results may be incomplete when the monitor first starts.

Burrow is a separate tool, not a Kafka component. Its current README still describes it as a consumer-lag checking service; before deploying it, verify the release, the Kafka permissions required by its version and configuration, protocol compatibility, and its handling of deleted topics/groups. The durable idea is to evaluate progress over time for each partition, not to apply one global lag threshold to every topic regardless of traffic rate.

Kafka's consumer-group CLI is useful for a point-in-time investigation. Continuous monitoring needs safe polling intervals, appropriate permissions, state handling during rebalances, and a way to distinguish a new/empty group from a dead one.

## 43. Synthetic produce/consume checks test the path a client actually uses

A synthetic monitor can periodically write an identifiable canary record and confirm that it can be consumed within a target time. It tests more of the path than broker-process health: DNS/listener access, authentication, authorization, produce, replication as configured, and consume. Its goal is to answer two questions from a client perspective: can it write to the cluster, and can it read data back? A broker can report healthy while a client cannot reach a listener or pass authorization.

Do not inject test traffic into every business topic by default. A dedicated canary topic and consumer group reduce risk, but their partitions and broker placement should cover the paths you intend to test. Store timestamps and end-to-end duration to measure freshness.

The book uses Xinfra Monitor (formerly Kafka Monitor) as an example: it continuously produces and consumes through a topic spread across the cluster to measure per-broker availability and end-to-end latency. The project README also describes derived signals such as produce/consume availability, offset-commit availability/latency, and message-loss rate. It is an external tool, not a Kafka feature; a canary proves only the route it exercises, not correctness across every topic, partition, or business process.

Keep the synthetic monitor independent from Kafka's own data path. Account for its credentials, cleanup/retention, duplicate checks, and the case where the monitoring system itself is unavailable.

## 44. Example: lag rises while broker CPU remains low

Suppose an order topic has six partitions. Producers write about 600 records/s, evenly distributed. A consumer group has three active members, each assigned two partitions. Committed-offset lag rises by about 450 records/s, while broker CPU, network, disk wait, and request queue remain within baseline.

The consumer fetches records, then writes them one at a time to a downstream database. Database response time increases from 4 ms to 20 ms; each consumer now processes more slowly than the input assigned to it. Broker CPU can stay low because the wait is downstream from Kafka, not in broker computation.

Compare committed lag/age per partition with input and processed rates, assignments, consumer poll/processing time, database latency, fetch throttling, commit latency, and rebalance activity. If the partitions are assigned and the consumer spends its time waiting on the database, adding Kafka brokers will not fix the bottleneck.

## 45. Change one condition and predict the result

Now change only one condition in the example: the database recovers to its previous 4 ms response time, while producer rate and partition count stay the same. Each consumer can process faster than the input from its two partitions. The group begins reducing the backlog; catch-up time depends on the surplus processing rate, not on broker CPU increasing.

If instead the group already has one member per partition and each database write is still slow, adding consumer instances will not create more partition assignments. Test downstream batching, concurrency, or processing cost next, while preserving ordering and idempotency requirements.

A controlled experiment changes one factor based on a hypothesis and records which metrics should move. If consumer throughput rises but committed lag does not fall, investigate commits, offset ownership, rebalances, or a mismatch in the metric's topic/group scope.

## 46. A practical sequence for finding the bottleneck
1. Confirm the user-facing symptom and SLI: produce availability, request latency, data freshness, or correctness.
2. Check that monitoring still works; compare synthetic checks with broker/client telemetry and an independent alert path. Test the broker paths that matter, but do not inject synthetic traffic into every business topic.
3. Classify the scope: one broker, overloaded cluster, controller/quorum, topic/partition, or consumer group.
4. Compare group/partition lag, offset distance, record age, input rate, processed/committed rate, and backlog slope.
5. Inspect client assignments, poll/commit/rebalance and client-side stages: producer queue/error/retry/request latency; consumer fetch rate/size/latency, commits/rebalances, and externally measured committed lag. If throughput stalls, compare <code>produce-throttle-time-avg</code>/<code>fetch-throttle-time-avg</code> with quotas for the principal/client ID before adding capacity. For a cluster issue, compare request queue/latency and idle ratio.
6. When URP appears on several brokers, list affected partitions and look for a common replica broker; if none appears, compare resources and traffic across the cluster.
7. Check OS/hardware, disk/network, broker outliers, ISR/URP, and the controller/quorum metrics for the right version. Treat any offline partition as urgent; identify its topic, replicas, and ISR before acting.
8. For latency, compare request rate and the TotalTime tail by request type, then trace queue/local/remote/throttle/response phases. Compare GC pauses, open/max file descriptors, disk wait, and network to locate whether delay is in the JVM, host, or broker. At the client, separate producer queue time from broker request latency; for a consumer, read fetch latency with fetch size, traffic, and wait settings.
9. Use metrics to narrow the time window; use broker/client logs in a bounded debug window to find the event. Form a discriminating hypothesis, change one condition within a suitable scope, observe the expected signals, and keep a rollback path.

For a broker with low handler idleness, separate network I/O threads from the request-handler pool, then compare queues, request latency, disk/network, and message-conversion time. For load imbalance, compare bytes in, bytes out, messages in, PartitionCount, and LeaderCount over the same window; record whether bytes out includes replication.

Moving from user impact to scope and then to a component prevents the broker dashboard from becoming the only lens.

## 47. Check yourself: is broker CPU enough to decide there is spare capacity?

Broker CPU remains low while consumer lag grows. Should the team add brokers immediately?

**Answer:** Not yet. Broker CPU measures one resource and one part of the path. Compare request latency/queue, disk and network, broker throttling, consumer input/processed rates, per-partition lag and age, assigned partitions, poll/commit/rebalance metrics, and downstream processing time. If brokers are healthy while a consumer or downstream service is slow, more brokers are unlikely to help.

Another scenario: several brokers report URP. What should you look for in the list of affected partitions before concluding that the whole cluster is overloaded?

**Answer:** Look for a broker that appears repeatedly as a replica. If one broker is the common point, inspect its disk, network, hardware, and processes first; if there is no common point, compare resources, traffic, and replication throughput across brokers to test a cluster-wide hypothesis.

Request-handler idle ratio falls to 8%. Should you immediately double the thread count?

**Answer:** Not yet. A low value says the pool is busy but does not say why. Separate request queue time from processing time, then check network threads, CPU, disk, conversion, produce/fetch load, and requests waiting on conditions. The book’s 20%/10% thresholds and processor-count suggestion are publication-era heuristics; measure under the real workload and change the pool in a controlled way.

## 48. Check yourself: why can client lag be zero while committed lag stays high?

A consumer fetches a large batch and advances its current position, but application processing is slow and offsets are committed only after the batch finishes. What might the two measurements show?

**Answer:** Client <code>records-lag-max</code> may be low because it uses the current position. An external group view may still show a large committed-offset lag. The application may also have many fetched records waiting in memory. Compare current and committed positions with application queue depth, completion rate, and record age.

## 49. Transfer question: is the consumer slow, or are there too few partitions?

Compare active consumer members with assigned partitions, not just the number of pods. Inspect per-partition input rate, committed lag and age, processing time, poll behavior, downstream latency, fetch throttling, and rebalances. If consumers have no partitions or some partitions are hot while others are idle, assignment or key skew limits parallel work. If every partition is assigned and processing time is dominated by downstream waits, adding partitions alone may not help.

Adding partitions can increase parallelism, but it can also change key-to-partition mapping and affect ordering, storage, metadata load, and downstream work. Verify the ordering contract and partition strategy before changing topic shape.

## 50. Summary

Kafka monitoring connects the client experience with broker, client-library, operating-system, log, and synthetic signals. SLI/SLO defines what matters; detailed metrics help explain why. URP, request latency, ISR, disk, network, JVM, producer, consumer, and quota metrics help classify an issue; they are not an unconditional list of alerts.

Consumer lag is offset distance for a group/partition; record age measures elapsed time. The current client <code>records-lag-max</code> uses current position rather than committed offset, so use external group-offset monitoring when you need to know how far the saved checkpoint is behind the log end. No metric by itself proves that data is correct, fresh, or that business processing is complete.

Book source: *Kafka: The Definitive Guide*, second edition, Chapter 13, PDF pp.533–595. Tables 13-1 through 13-21 were inspected visually; this chapter contains no figures. Compared with Kafka 4.4: [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Message Format](https://kafka.apache.org/44/implementation/message-format/), [Basic Kafka Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [KRaft Operations](https://kafka.apache.org/44/operations/kraft/), [Security Model](https://kafka.apache.org/44/security/security-model/), [OpenTelemetry Metrics](https://opentelemetry.io/docs/specs/otel/metrics/), and the [Metrics SDK](https://opentelemetry.io/docs/specs/otel/metrics/sdk/). Metric names, reporting behavior, and group protocol depend on the version. JVM/OS references: [Java SE 25 GarbageCollectorMXBean](https://docs.oracle.com/en/java/javase/25/docs/api/java.management/java/lang/management/GarbageCollectorMXBean.html), [JDK GC extension](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/GarbageCollectorMXBean.html), [GC notifications](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/GarbageCollectionNotificationInfo.html), [UnixOperatingSystemMXBean](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/UnixOperatingSystemMXBean.html), and the [Linux /proc documentation](https://docs.kernel.org/7.0/filesystems/proc.html). Burrow and Xinfra Monitor: [Burrow source repository](https://github.com/linkedin/Burrow), [Xinfra Monitor source repository](https://github.com/linkedin/kafka-monitor). CLI commands and figures in the note are illustrative; no Kafka cluster was run.
