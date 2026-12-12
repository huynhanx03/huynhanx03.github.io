---
title: "Kafka Across Clusters: Replication and Failover"
category: "Messaging"
tags: ["kafka", "replication", "mirrormaker", "disaster-recovery", "failover", "offsets"]
description: "Understand how Kafka mirrors data between clusters, how to read lag and translate offsets, and how to design failover and failback around explicit RPO and RTO goals."
updated: 2026-11-26
translationKey: "messaging/kafka-cross-cluster-mirroring-and-failover"
draft: false
---

A company has two data centers. Its Kafka cluster in the north accepts orders from applications there; a cluster in the south should keep serving if the inter-region link fails. The question is not just “did the data get copied?” We also need to know how much data the standby cluster is missing, where consumers should resume, which applications may write after the switch, and when it is safe to return.

Cross-cluster replication is part of a recovery plan, not a switch that turns two clusters into one. This note moves from topology choices to MirrorMaker 2, checkpoints, and offsets, then builds a failover and failback process that can be verified. Claims such as “no data loss” or “matching offsets” only make sense when their conditions and scope are explicit.

## 1. What problem do two clusters solve?

A single cluster can tolerate some broker failures through in-cluster replicas. It does not automatically protect against every regional event: an entire data-center outage, a wide network failure, an operational mistake, or a requirement to keep data in multiple locations.

We can run a local cluster in each region and mirror data between them. Applications in each region connect to their local cluster; the WAN carries only the mirrored stream. If the WAN fails, the local cluster can continue serving while the remote copy falls behind. Each region has its own operational boundary.

Multiple clusters do not always mean that data must be copied. Two departments may need separate security, workload, or SLA boundaries without sharing events. When data does need to move, name the reason. A company may mirror regional data to a central cluster for company-wide reporting; a disaster-recovery cluster may receive a copy of the serving cluster; or data-residency rules may permit only selected datasets to be mirrored across regions.

Other cases include moving part of a system from an on-premises data center to the cloud, or aggregating data from edge clusters in stores, vehicles, and IoT devices into a highly available analytics cluster. Edge clusters may have intermittent connectivity and fewer resources; aggregation reduces the need for each edge location to maintain constant connectivity, durability, and availability. These use cases differ in direction, access policy, retention, and behavior during a link failure; enabling mirroring alone does not satisfy those requirements.

## 2. A standby cluster does not mean synchronous replication

MirrorMaker 2 transfers records from one cluster to another asynchronously. A record is written to the source first; a mirror task reads it, sends it over the network, and writes it to the target. Each step can wait, retry, or be interrupted.

At a given moment, the source may have accepted more records than the target. If the source region fails then, the standby has only the records that have arrived. This gap is state to measure and accept under a policy, not an implementation detail we can ignore.

## 3. Why not stretch one cluster across the WAN?

A Kafka cluster has in-cluster replication and a controller coordinating brokers. Placing brokers from the same cluster across a high-latency link makes writes, leader elections, and quorum depend on inter-region networking. If that link is partitioned, the regions do not automatically continue serving independently.

With two independent clusters, each region manages local brokers and clients; a mirror flow catches data up when the WAN returns. This trades synchronous coordination for regional autonomy and low latency for local applications. Kafka 4.4 guidance recommends local clusters per data center for multi-datacenter deployments; one cluster stretched across a high-latency WAN is generally unsuitable.

The book gives “stretch cluster” its own section for a single logical cluster whose brokers span multiple data centers. This differs from two independent clusters connected by MM2. Because replicas of a partition are placed across racks or data centers, a producer may wait for acknowledgements across the WAN. Inter-region latency and reliability therefore become part of write latency and quorum availability.

Rack awareness can place a partition’s replicas on different racks; if each data center is mapped to an appropriate rack, replicas can be placed across regional boundaries. The book combines this placement with <code>acks=all</code> and <code>min.insync.replicas</code> to require stronger acknowledgement. Read the three together: <code>acks=all</code> waits for replicas currently in the ISR; <code>min.insync.replicas</code> sets the minimum ISR size for accepting a write; rack placement determines where those replicas live. Seeing <code>acks=all</code> alone does not prove that every write is stored in a particular data center. Check replica count, rack locations, ISR membership, and behavior when a link or region is unavailable.

The cost is that writes can slow down over the WAN; if an inter-region replica falls behind, a strict durability configuration may reject writes rather than silently weakening protection. Kafka 4.4 also documents rack-aware placement across configured racks, but assigning rack IDs does not create a correct quorum or move existing replicas across racks by itself: verify the actual assignment and the number of racks and replicas.

The book also describes reading from the closest replica as an option introduced in Kafka 2.4. This optimizes read location; it does not turn the cluster into independent local clusters, remove WAN replication cost, or change which data is safe to read. Understand the consumer’s visibility and freshness guarantees before enabling it.

Part of the book’s stretch-cluster diagram relies on ZooKeeper and a voting arrangement across three data centers—often called the “two-and-a-half data center” layout. This is historical metadata architecture from the ZooKeeper era. Kafka 4.0 and later removed ZooKeeper mode; current Kafka uses a KRaft controller quorum. Do not apply the old “2.5 data centers” voting formula to a new Kafka cluster. With KRaft, design the controller quorum and its placement across failure domains separately from the broker data replicas; these are related but distinct quorum problems.

The book’s concrete example puts Kafka and ZooKeeper in two main data centers, then adds one ZooKeeper node in a small third site to provide the “half” voter. A ZooKeeper cluster needs a majority of its nodes to remain available. If most votes sit in one of the two main sites, losing that site removes the quorum; the third site helps ensure no single site holds a majority. This is a quorum design for the older ZooKeeper architecture, not a KRaft deployment template.

A stretch cluster targets only some data-center failures. It does not automatically protect against application failures, faulty business logic, or every Kafka failure; it also needs multi-site infrastructure and a low-latency inter-site link. The book notes that both sites’ resources are used even when there is no incident, but the design may fit a business or legal requirement for synchronous acknowledgement across locations.

A WAN adds latency with distance and network hops; bandwidth is often lower than within a data center, varies over time, and costs more. High latency also makes it harder to use the available bandwidth fully. If WAN communication is required, avoid having many applications in one region repeatedly read a remote cluster when a local cluster can receive one mirror flow. Kafka 4.4 recommends placing MirrorMaker near the target cluster: consume remotely, produce locally. Batching and buffers help use the link but do not remove latency, disconnections, or cost.

Three principles from the book help review a topology: have at least one cluster per data center; define a mirror flow for each event that must be shared between regions; and, where possible, read through a consumer-to-broker flow instead of having producers write directly across the WAN. “Once” here describes organizing the flow to avoid accidental multiplication; it is not an exactly-once guarantee for the whole application, and retries can still replay records.

## 4. In-cluster replicas differ from cross-cluster mirrors

Kafka replicas belong to the same cluster. They maintain partition copies, participate in the ISR, can be elected leaders, and share cluster metadata. A mirror is a record read from one cluster and written to another; the target has its own log, offsets, permissions, and lifecycle.

That distinction determines what is guaranteed. In-cluster replication protects data according to the source cluster’s configuration and leader-election rules. Cross-cluster mirroring helps create a copy elsewhere, but it has its own delay, may filter topics, and does not automatically carry all application state.

## 5. Choose a topology based on data flow

A topology must first answer three questions: where producers write, which data consumers read, and which cluster is authoritative for each kind of data. Choose a replication mechanism only after that. If we enable two-way flows and expect the system to resolve conflicts automatically, we can create loops or let two regions write histories that cannot be merged.

Read the configuration as arrows: <code>A-&gt;B</code> means reading from A and writing mirrored data to B. One direction commonly serves active-standby; A↔B is active-active; several sources flowing to one cluster is aggregation; one source to several destinations is fan-out; and A→B→C is forwarding. Each flow has its own topics and progress, so make the source, destination, filters, and write authority explicit.

A stretch cluster is different: it is still one cluster, but brokers and replicas span data centers, putting the WAN on the in-cluster replication or write path. Do not confuse this with independent clusters mirrored asynchronously.

Compare topologies by asking “what happens when the WAN fails?” Independent clusters may continue serving locally while mirroring falls behind; a stretch cluster may not complete quorum-dependent writes; active-active may keep accepting writes in several places while creating conflicts. No topology decides consistency, RPO, ownership, application permissions, or cutover time for you. Turn those requirements into rules and exercises.

## 6. Hub-and-spoke aggregates data in one place

Each region writes to a local cluster and mirrors its data to a central cluster. Regional applications keep working with local data, while central reporting or analytics reads an aggregated dataset.

This pattern is convenient when the center is the place for unified reads, but it does not make region A’s records instantly available to a consumer in region B. If region B needs to react to global data, we need a distribution path to B and an explicit acceptable-lag target.

In the book’s hub-and-spoke diagram, each regional cluster receives writes from local applications; a mirroring process in the central data center consumes from each region and writes to the central cluster. Global reports read there, while regional applications continue using local data. If the same topic name exists in several regions, we can merge those records into one central topic or keep a separate topic for each source; the choice affects how downstream systems identify origin and aggregate data.

The book’s supply-and-demand example makes this flow concrete: each region collects local supply and demand, adjusts prices for that region, then mirrors the data to the center for company-wide revenue analysis. A smaller variant uses two clusters: a critical production cluster sends a one-way copy to a less critical cluster for reporting. Having a second cluster does not by itself create a disaster-recovery process; a failover still needs clear write ownership, a cutover point, and an agreed amount of data loss.

The trade-off is that hub-and-spoke is simplest when datasets can be separated by region. For example, a bank could keep profiles and account history in local clusters and mirror copies centrally for analytics. But if a customer visits a branch in another city and the application needs a profile not present in that region, it must query a remote cluster over the WAN or fail to serve the request. This topology does not automatically distribute hub data back to every spoke; decide which datasets must be available in each location.

## 7. Active-standby is simpler, but still asynchronous

In active-standby, the primary normally accepts writes and mirrors data in one direction to a standby cluster that serves only after a failure. Figure 10-4 shows the shape: applications use the production cluster while the standby waits to be activated. Because only one location owns write authority, this avoids most conflicts caused by multiple regions changing the same data.

A cluster that exists only to wait for a disaster wastes resources. A smaller DR cluster costs less, but may not handle the full production load when needed. Another option is to run lower-priority or read-only workloads on it; that starts to resemble a one-spoke hub-and-spoke design, so the DR plan must define resource priority.

The standby also does not have the newest data immediately. If mirroring is behind, switching can lose the tail of data acknowledged by the source. If a consumer processed a record but its checkpoint has not reached the target, reading again can repeat a side effect. Active-standby makes the topology easier to reason about; it does not make failover safe or instantaneous by itself.
## 8. Active-active must resolve conflicts at the application layer

Active-active lets multiple regions serve users and produce data. It is useful when users need local writes or the application must keep operating in another region after a data-center failure.

To help users see their own writes, the book suggests usually keeping them attached to one data center and reading from that same cluster. If a write in San Francisco is immediately read from Houston, asynchronous mirroring may not have delivered it yet; the user sees old state or thinks the write failed. Keeping the user in a home region reduces this case, but does not solve it when the user moves or the home region fails.

If the same entity is changed in two places before both mirrors arrive, Kafka does not choose the correct version for us. The application needs conflict rules such as regional ownership, monotonically increasing business versions, or a merge operation that fits the data. Timestamps help only when clock assumptions and ties are defined. A record reaching both clusters does not mean the two changes were merged correctly.

As data centers are added, the number of bidirectional mirror flows and ownership decisions grows. Choose active-active when local serving is worth the coordination cost, and treat conflicts as something that will occur rather than a rare exception.
For a multi-direction topology, keep all flows in one managed configuration when the deployment mode supports it. The book recommends sharing the same configuration across MirrorMaker processes so processes sharing an internal config topic do not see different topologies. This complements loop prevention; it does not replace application conflict rules.

## 9. A two-way flow needs a loop-prevention rule

If A mirrors a topic to B and B mirrors every topic back to A, a record that arrived in B can be sent back to A and continue circulating. MM2’s default replication policy prefixes a remote topic name with its source alias; for example, <code>users</code> may become <code>SF.users</code>. The prefix identifies origin and helps prevent simple loops.

The book gives two other ways to represent origin: use separate namespaces such as <code>SF.users</code> and <code>NYC.users</code>, or place origin information in a header or record. Namespaces let consumers read one region or use a wildcard across regions. Headers are more flexible, but every connector and tool in the path must preserve their format; do not assume a mirroring tool understands custom headers.

Kafka 4.4 documentation says that when both A→B and B→A are declared in the same MM2 configuration, explicit <code>topics.exclude</code> settings are not needed just to prevent basic loops. This is specific to that topology and replication policy. If flows are split across deployments or the policy changes, trace the record path and verify namespaces again. Do not remove prefixes for cleaner names until the replacement rule has been proven.

## 10. MirrorMaker 2 is a connector running on Kafka Connect

The book distinguishes the original MirrorMaker from MirrorMaker 2. The first MirrorMaker was a replication program in which a consumer read from the source cluster and a producer wrote to the target. It helps explain record copying, but the coordination and offset translation features are discussed with MirrorMaker 2; the older commands and configuration belong to the book’s release context. Kafka 4.4 has removed the first-generation MirrorMaker tool.

MirrorMaker 2 (MM2), introduced in Kafka 2.4.0, is based on Kafka Connect. A replication flow connects a source cluster to a target. The source connector reads records; the checkpoint connector emits translated consumer-group positions; the heartbeat connector signals the replication path. Records, checkpoints, and heartbeats are different flows with different state and lag.

In the book’s model, each MM2 task pairs a consumer with a producer. Kafka Connect distributes tasks across workers; operators do not have to decide how many MirrorMaker streams each process runs on each machine. Connect also provides a REST API for managing connectors and tasks. If you use an existing Connect cluster instead of a dedicated MirrorMaker cluster, follow the right deployment mode: Kafka 4.4 warns that some setting names vary between deployment modes.

MM2 divides work by partition so records from a source partition are written to the corresponding target partition. This preserves partitioning and ordering within a partition; it does not create a global order across partitions or regions. When new topics or partitions are discovered, the corresponding task and target need to be updated.

<code>tasks.max</code> is an upper bound, not a promise that this many tasks will be created. In Kafka 4.4 its default is 1; the docs recommend at least 2, often higher when partitions and resources allow. A connector may create fewer tasks if it cannot achieve that level of parallelism. Scale tasks based on partition count, workers, network, CPU, and measured throughput; more tasks do not fix a disk or WAN bottleneck.

Figure 10-6 draws a concrete active-standby flow: a source connector reads TopicA, TopicB, and TopicC in the NYC cluster; a Connect producer writes them to LON as <code>NYC.TopicA</code>, <code>NYC.TopicB</code>, and <code>NYC.TopicC</code>. The figure connects three ideas: MM2 tasks move records, Connect coordinates connectors, and the target prefix preserves the source alias.

## 11. Connect distributes tasks; mirroring is not one atomic copy

In MM2, the source connector divides reading and writing into tasks, and Kafka Connect assigns those tasks to workers. The book emphasizes that MM2 does not use ordinary consumer-group management to coordinate the mirror flow. A new topic or partition therefore does not require the mirror flow to wait for an ordinary consumer-group rebalance; Connect manages task assignment and lifecycle separately.

Each task is still limited by its partitions and worker resources. If a task stops, Connect can assign it to another worker, but data not yet mirrored remains at the source until retention removes it. Restarts, retries, and reassignment do not erase lag or guarantee exactly-once side effects in an external system.

Keep three paths distinct when diagnosing: the source connector carries records; the checkpoint connector translates consumer-group positions; and the heartbeat connector signals between clusters. A fresh heartbeat does not prove every partition is caught up; a new checkpoint does not prove the application processed a record; records at the target do not prove the group offset was written to <code>__consumer_offsets</code>.

## 12. Mirrored topic names expose the source cluster

MM2 uses cluster aliases to form remote topic names. Under the default replication policy, topic <code>orders</code> in cluster <code>north</code> may appear in the target as <code>north.orders</code>. The prefix identifies origin, distinguishes local from mirrored topics, and helps prevent a remote topic from being sent back to its source as if it were original.

Topic names are part of the application interface. A consumer may subscribe to one region’s namespace or several namespaces for an aggregate view. Subscriptions, ACLs, dashboards, retention, and schema lookups must use the target-side name. If the alias or replication policy changes, treat it as a contract change to check with every consumer.

A flow uses cluster aliases and filters by topic name or regular expression. Check filters against source names and verify the actual remote name before moving a standby application.

## 13. A matching partition key does not imply a matching offset

Records are commonly routed to partitions by key or partitioner. Even when two clusters have the same partition count and partitioning, an offset is still a position in one partition log at one cluster. It is not a global record ID.

Figure 10-5 in the book shows why this matters during failover. The source and mirror logs can have different positions; producer retries or records that already existed on one side can put the same content at different offsets. A consumer group can also commit a position before or after the corresponding record is mirrored and its checkpoint is updated. Therefore, a committed offset from the primary cluster cannot simply be reused as the same number in DR.

The figure’s numbers make the “same offset, different record” problem concrete: Topic A in production has records at offsets 20–27 while its DR copy is at 0–7; Topic B is at 0–6 in production and 0–4 in DR. A consumer group may carry committed positions such as 23 or 6 to DR even though the target log has no matching record at that position. The group offset is separate state; it does not prove the data it expects has arrived.

To identify a position, include cluster, topic, partition, and offset—for example, “cluster north, topic orders, partition 2, offset 500.” When moving a group, MM2 needs to translate the source offset to a target offset. A matching key can keep related records in the same partition, but it does not make the two log histories identical: different topic creation, filtering, retention, retries, compaction, or independent writes can all change offsets.

## 14. Ordering is scoped to a partition

Kafka preserves record order within one partition. When data is created concurrently in multiple clusters, there is no natural global order across regions; arrival time does not prove business order. If the same key is written independently in two places, define regional ownership, use a business-assigned version, or design a merge that does not depend on order.

This matters in active-active: clocks in two regions may differ, and the two updates may arrive in different orders at each cluster. A timestamp is an input to a policy; it does not create a consistent history by itself.
## 15. Filters, topic configs, and ACLs are separate parts of a flow

MM2 declares aliases and bootstrap servers for each cluster, then enables each <code>source-&gt;target</code> direction. A filter can select topics by name or regular expression; a flow-specific setting can override the global selection. Do not enable “all topics” by habit: select the business topics required for recovery and exclude unnecessary test or internal topics. Consumer-group filters are separate; mirroring a topic does not mean every group offset is translated too.

The book’s example declares <code>clusters = NYC, LON</code>, uses <code>NYC.bootstrap.servers</code> and <code>LON.bootstrap.servers</code> for cluster addresses, then enables <code>NYC-&gt;LON.enabled</code>. Prefixes show where a setting applies: <code>{cluster}.{connector_config}</code> for a connector, <code>{cluster}.admin.{admin_config}</code> for an admin client, <code>{source}.consumer.{consumer_config}</code> for the reading consumer, <code>{target}.producer.{producer_config}</code> for the writing producer, and <code>{source}-&gt;{target}.{flow_config}</code> for one flow. More specific settings can override general defaults. This is MM2 configuration syntax; confirm the exact names and precedence for the Kafka version and deployment mode in use.

MM2 can discover new topics, create remote topics, and update partition counts according to the active version, configuration, and refresh interval. In Kafka 4.4, topic refresh defaults to 600 seconds and the replication factor for a new remote topic defaults to 2. These are defaults, not production sizing. Check retention, cleanup policy, partition count, replica placement, and target capacity; an existing topic does not become correctly configured just because the connector is running.

MM2 can synchronize some topic configs and ACLs. Kafka 4.4 enables these sync features by default with a 600-second interval, but its exclusion list includes <code>min.insync.replicas</code>. If the target needs the same durability policy, check the exclusion list for the exact version, set the required target property, and verify the effective value. ACL synchronization does not grant every permission the standby application needs.

In the version described by the book, only literal topic ACLs that match mirrored topics are copied; prefixed or wildcard ACLs and other authorization systems need explicit configuration at the target. <code>Topic:Write</code> ACLs are also not copied, so applications do not automatically gain write access to standby topics. During cutover, grant the application principal access at the right time and scope. Treat this as behavior from the book’s version and recheck it against the current Kafka version and authorizer.

A Schema Registry, application configuration, secrets, consumer state outside Kafka, and database data are outside the replication flow. Keep a separate checklist for them. A green connector proves that tasks are running; it does not prove that the full data contract and operational permissions have moved.

## 16. Secure both clusters and the management path

MM2 reads from the source and writes to the target. Each connection needs the right listener, authentication mechanism, and permissions at that end. TLS encrypts inter-region traffic; SASL authenticates a principal; <code>SASL_SSL</code> combines both when supported. Source, target, and Kafka Connect REST are separate security boundaries. Kafka Connect 4.4 leaves its REST API unauthenticated by default; protect the management listener and network path separately because a secure broker listener does not secure REST. Load secrets from a secret manager instead of writing passwords into configuration files.

The book’s permission list is an operation-by-operation checklist: at the source, the MM2 principal needs <code>Topic:Read</code> to consume data, <code>Topic:DescribeConfigs</code> to fetch topic settings, <code>Group:Describe</code> to inspect group metadata, and <code>Cluster:Describe</code> for some metadata/ACL operations. At the target, examples include <code>Topic:Create</code>, <code>Topic:Write</code>, <code>Topic:AlterConfigs</code>, and <code>Topic:Alter</code> to create/write/update topics and partitions; <code>Group:Read</code> for group offsets; and cluster-level authority to synchronize ACLs when that feature is enabled. MM2 internal topics also need appropriate create/read/write access where they are stored. This is the book’s illustrative list, not a copy-paste ACL: the actual set depends on enabled features, authorizer, and version. Grant minimum permissions and inspect authorization logs in a test environment.

Keep MM2’s permissions separate from application permissions. Synchronizing topic ACLs does not grant every permission the standby application needs, and MM2’s broad administrative role should not be given to consumers. Check each operation against the current authorization model on both clusters.

## 17. A consumer offset is a position from which to continue reading

A consumer group stores a committed position for each partition. This is generally the next offset to read, not the sequence number of the last record processed. If a group commits position 108, it continues from 108 in the log of the cluster it is connected to.

Position 108 in <code>north.orders-0</code> does not identify the corresponding position in the mirrored log at the south cluster. The two clusters assign offsets independently; retries, pre-existing records, filtering, retention, or copy timing can make the same event have different numbers. Figure 10-5 also reminds us that a group’s commit point and the arrival of mirrored records at DR do not necessarily advance together.

Before switching a consumer, translate the source offset to a target offset with a suitable checkpoint and verify the target records. If the checkpoint is not trustworthy, replay versus skipping must be stated as a data decision; it cannot be inferred from the source offset alone.

## 18. A checkpoint connects two offset spaces

MM2 creates offset-sync information to relate source and target positions; the checkpoint connector uses that information to publish translated consumer-group positions. This is a bridge between two independent logs, not a renaming of one number.

The book illustrates offset-sync with points where the offset delta changes: for example, source 495 corresponds to target 500, then source 596 corresponds to target 600. Between points, translation relies on the assumption that the offset relationship still represents that segment of the log. Retries, different histories, filtered records, or pre-existing target data can make the relationship inaccurate for individual events. A mapping point is a useful estimate for restarting a consumer, not a record identity or proof that every side effect completed.

Accuracy is only as good as mapping data that still applies to the current logs. While replication or checkpointing is delayed, the group may have advanced beyond the newest checkpoint; using the nearest position can replay a segment. Jumping farther to reduce replay can skip records that are not at the target. Combine the mapping with target-record checks and business policy.

## 19. Offset-sync frequency is a trade-off

Kafka 4.4 has <code>offset.lag.max</code> to control the maximum distance between some offset-sync records during mirroring. A lower value creates denser mappings and may reduce the amount of reprocessing after failover; it also produces more metadata and write work. The current default is 100 records under this limit; it is a starting configuration value, not a promise of a maximum duplicate count for every situation.

A larger value reduces the mapping footprint but can make the post-failover target position less precise. The documentation also notes that checkpoint precision may degrade when consumers are far behind because of internal optimizations. Choose based on the RPO goal and measured load; a default is not a promise that fits every workload.

## 20. Group-offset synchronization is separate from checkpoints

MM2 can emit translated checkpoints and can write the translated position to <code>__consumer_offsets</code> at the target. A checkpoint describes a position mapping; the group offset in the internal topic is the position the target consumer uses to resume.

In the version described by the book, <code>RemoteClusterUtils</code> lets an application find the latest usable checkpoint in DR to resume reading; starting in MM2 2.7.0, the checkpoint connector can also write translated offsets to the target’s <code>__consumer_offsets</code> periodically. Operators can filter which groups are migrated. This helps a consumer resume; it does not guarantee zero data loss because mirror lag, stale checkpoints, and uncommitted side effects still matter.

In Kafka 4.4, <code>sync.group.offsets.enabled</code> defaults to false. When enabled, MM2 writes translated offsets only if no consumer in that group is active at the target; the synchronization interval is configurable too. This avoids overwriting a running target group’s position, but it also means the checkpoint may be newer than the actual group offset.

Before cutover, verify the group filter, latest checkpoint, target consumer state, and synchronization policy. Once the consumer starts, inspect the group’s actual position; do not infer it from connector status alone.

## 21. A copied record and a processed record have different boundaries

A source consumer may have processed a record without committing its new position. Or the group may have committed at the source while its checkpoint has not reached the target. A record can arrive at DR before its checkpoint; a checkpoint does not prove a DR consumer processed that record. Figure 10-5 shows these processes advancing asynchronously: the committed position, mirrored records, and translated position need not line up.

Suppose a consumer processes an order and calls a payment service. If a failure occurs before a newer checkpoint reaches DR, the consumer may read the order again and call the payment service twice. If we jump to a newer position while the corresponding record is missing at the target, we may skip the order. Kafka cannot infer whether an external side effect committed from the offset alone.

Failover therefore often requires a choice: replay to reduce the risk of skipping data, or jump to a newer position and accept that risk. Event IDs or idempotency can help handle replay; the detailed mechanisms belong in the consumer notes. Do not call these two boundaries the same “commit.”

## 22. RPO states how much data loss is acceptable

Recovery Point Objective (RPO) is the maximum data loss the business accepts, often expressed as a time window or a record range. If mirroring is 20 seconds behind and the source disappears immediately, records from that interval may not exist at the target. The system’s RPO cannot be smaller than the data protected under the chosen failure model.

The book gives a rough calculation to show how lag becomes data at risk: if the source writes one million messages per second and mirroring is 5 ms behind, even in a favorable case the DR cluster may be about 5,000 messages behind. This is an estimate from rate multiplied by lag, not a hard bound; write rate and lag vary, and partitioning and catch-up capacity also matter.

During planned failover, operators can stop writes at the source and wait for mirroring to reach an agreed boundary before opening service at the target. This reduces the known gap if writer shutdown and catch-up checks work. An unplanned failover has no such waiting window, so the plan must allow for possible tail loss. When related events live in several topics, asynchronous mirroring can deliver one part before another; the application must tolerate a temporary partial state.

RPO=0 does not follow from running MM2. Kafka 4.4 supports exactly-once semantics for dedicated MirrorMaker clusters since version 3.5, with the required configuration; its documentation also recommends <code>read_committed</code> for source consumers to filter aborted transactions. This scope protects the MM2 flow’s Kafka writes under the supported configuration. It does not remove WAN lag, prove every source-acknowledged record reached DR before the source failed, or create a business transaction across clusters. A zero-RPO claim requires those conditions to be proven for the concrete failure model and cutover procedure.
## 23. RTO states how long service can remain unavailable

Recovery Time Objective (RTO) is the maximum time from an incident until service has returned to an acceptable business level. A low RTO needs more than a command that changes an address: the target cluster and application must be ready, write authority must move safely, consumers must restart, and the data must pass required checks.

The book points out that a very low RTO is difficult when recovery depends on manual steps and restarting components one by one. Automation can shorten the process, but it needs safeguards against split-brain when only one network path has failed. Measure each phase in an exercise—detection, decision, cutover, consumer rebalance, and business validation—before comparing the total with the RTO.
## 24. Failover is a controlled change of serving location

Failover moves a workload away from a failed or untrusted cluster to a standby. Before doing it, define which failure triggers it, who decides, which consumers stop, which producers may write, and what evidence proves the target has enough data.

The book recommends rehearsing failover. For a planned switch, close write authority at the source, wait until mirroring reaches an approved boundary, then move clients in the tested order. During an unexpected failure, operators should already understand possible tail loss and replay.

MM2 is based on Kafka Connect and can run in several modes. A standalone worker fits development or a single-process test; it does not provide the fault tolerance of a distributed cluster. Production can use a dedicated MM2 cluster or deploy connectors into an existing distributed Connect cluster. Distributed mode assigns tasks across workers and can rebalance when workers change; include other connectors’ load if the cluster is shared.

The book suggests supervising processes with a service manager, deployment scripts, or containers and routing console output to a log system. MM2 workers coordinate through Kafka Connect’s internal state/configuration, so a worker can be replaced; this does not remove lag or eliminate monitoring. Manage configuration, secrets, REST access, restarts, and versions for the current deployment—the background-process commands in the book are examples from its publication era.

If the source still accepts writes while clients move to the target, two data branches can form. Active-standby needs fencing or an equally reliable mechanism so the old source is no longer a writer. “The application changed its endpoint” does not prove there is only one writer.

## 25. Producers and consumers may not switch at the same time

Producers create records; consumers process them. During a planned cutover, we can stop source producers, wait until mirroring reaches an agreed boundary, move consumers to a verified target position, and then open write authority at the new cluster. The exact order depends on whether the service can pause writes.

MM2’s location determines which side crosses the WAN. Kafka 4.4 recommends placing MirrorMaker near the target: consume remotely and produce locally. If the consumer loses its link, unread records remain at the source until retention removes them; a producer writing remotely can encounter a failed network path while sending. This is guidance for reducing network and producer-latency risk, not a delivery guarantee—measure retention, retries, and connector behavior.

There is an exception when only inter-data-center traffic must be encrypted while local traffic does not: the book describes running MM2 at the source, consuming locally, then producing over TLS to the target. The book says SSL could affect consumer performance more because of its read/copy path at that time. Java and Kafka have changed, so treat that as a hypothesis to benchmark on the current runtime, not a universal placement rule. An on-premises-to-cloud flow may also benefit when firewall policy permits only outbound connections from on-premises.

Changing an endpoint does not move group state, caches, schedulers, or dependent systems. Section 29 covers cluster discovery and loading offsets after a regional switch; in every case, prove that only one region is allowed to write.

## 26. A cutover sequence needs stop gates

A practical cutover often has phases: confirm source status, stop or fence source writes according to policy, measure lag, decide how much data may be lost, change endpoints or configuration, start standby clients, inspect output, and only then open the full workload.

Every phase needs an observable gate. If replication lag is not falling or the target cluster is not healthy, stop before shifting traffic. If a consumer starts from an unexpected position, do not let it create broad side effects before the cause is understood.

## 27. Decide the consumer offset during the switch

If the target has a translated and verified group offset, the consumer can continue from that position. If no trustworthy mapping exists, operators must choose to replay from an earlier position, find the nearest position they can reconcile, or skip a range under an explicit business decision.

The book illustrates a time-based starting point: use record timestamps to find an offset near the desired recovery time, then start the consumer there. This is an approximate choice; several records may share a timestamp, timestamps do not necessarily reflect business order, and the selected position can replay processed events or skip events depending on what remains in the log. Kafka distinguishes a producer-supplied record timestamp from the broker append time; if age or freshness matters, know which timestamp type the topic uses.

For example, if a failure begins at 4:05, the book chooses a restart point around 4:03. We may process a few minutes of duplicates, but that decision can be easier to explain and reconcile than jumping to an offset whose preceding business events are unknown. Two minutes is only the book’s example; choose the point from the RPO, timestamp type, and the application’s ability to handle replay.

The book’s example uses <code>kafka-consumer-groups --reset-offsets --to-datetime</code> and requires the group to be stopped before resetting. This command belongs to the book’s release context; check the CLI behavior and matching documentation for the version you run before using it operationally. A time-based offset reset does not replace mapping between clusters.

<code>auto.offset.reset</code> applies only when a consumer has no valid initial offset or its current offset is no longer in the log. <code>earliest</code> starts at the earliest retained record and may replay a large amount; <code>latest</code> starts at the end and may skip unprocessed data; <code>none</code> makes the consumer fail when it cannot find an offset. Kafka 4.4 also supports <code>by_duration</code>, which starts from a time window relative to now. This is consumer configuration, not a source-to-target offset mapping.

Do not use auto-reset as a default DR policy until replay versus skipping is explicit. Retention can mean “earliest” is not far enough back; “latest” can make a dashboard green while data is missing. Record the approved start position, verify the checkpoint and target partition, and use idempotency if replay could repeat side effects.

## 28. Reconcile records after a failover

After cutover, we need to determine which records were processed before the incident, which exist in only one cluster, which were mirrored but not reflected in a checkpoint, and which were processed again. Comparing payloads by eye is not enough: two events with identical content can represent valid separate actions, while a replay can use the same ID and still repeat a side effect.

Use a stable event ID or business key to identify an event, then compare it with the state recorded in the destination system. You may need to preserve the offset ranges on both sides, mirror timestamps, the checkpoint used, and replay/skip decisions so the result can be explained later. Do not delete a “duplicate” only because its payload matches another; first determine whether both records represent the same action under business rules.

The goal of reconciliation is to restore a correct business history, not to force two offset numbers to match. Detailed inbox, idempotency, and side-effect mechanisms belong in the consumer note; this note establishes why cross-cluster recovery must account for them.

## 29. Failback is another migration

Failback returns service from the standby cluster to the original cluster after the old region recovers. It is not simply restarting the old mirror direction: during the outage, the DR cluster may have accepted new writes and become authoritative.

Before returning, identify the source of truth; stop or fence writers elsewhere; choose the mirror direction; wait until data meets the agreed condition; translate and verify consumer positions; then move clients through a rehearsed plan. If both locations accepted independent writes, reconcile before deciding which history to keep. A recovered data center is not necessarily caught up.

The book suggests a stable DNS name that normally points to the primary and can be redirected to the standby during failover. A Kafka client needs to reach only one bootstrap broker to fetch metadata and discover the others, so hardcoding every broker hostname in every application makes a coordinated failover harder. Even after DNS changes, a client may retain connections, metadata, or old group state. In many systems, consumers still need to restart to connect to the intended cluster and read the translated group offset. For a low RTO, build endpoint discovery and restart/offset handling into the client or automation, with fencing that prevents the old region from continuing to write.

## 30. Reverse mirroring can produce incompatible histories

When reversing mirror direction, topic names and prefixes can change; filters, replication policies, and checkpoints can differ too. Reverse mirroring can bring records already present at the old cluster back under another name or create two copies of the same event in the target topic. It copies records according to connector rules; it does not merge business histories.

The book describes a strict option for avoiding mixed histories: treat the old cluster as a clean target, remove its old data and committed offsets through a controlled procedure, then mirror again from the cluster that is now authoritative. This is the book’s strategy under specific conditions, not a general cleanup command. Deleting topics or group offsets is destructive; consider it only after identifying the source of truth, preserving required backups/evidence, testing the procedure, and obtaining operational approval.

Before failback, test the exact topic names, groups, checkpoints, policies, retention, internal topics, and ACLs in the relevant environment. Decide which old records are retained, discarded, or reconciled. A green connector does not prove the application will see the right history after reverse mirroring.

## 31. When the WAN fails, the backlog grows

If producers keep writing at the source while the target link is down, data waiting to mirror accumulates. Once the network returns, the connector must catch up while new records may still arrive. The backlog shrinks only when the mirror rate exceeds the incoming data rate.

For a simple example, suppose the backlog is 900,000 records. After the WAN recovers, the source continues to receive 30,000 records per second and MM2 can transfer 50,000 per second. The backlog decreases at roughly 20,000 per second; the idealized calculation is 900,000 / (50,000 − 30,000) = 45 seconds to clear the initial backlog if the rates stay constant. Real behavior also depends on record size, partitions, retries, and target load.

## 32. Catch-up speed needs spare capacity

Call the rate of new records entering the source **λ**, the rate at which the mirror durably writes at the target **μ**, and the current backlog **B**. Under a roughly steady load, the backlog changes at approximately `λ − μ`. If `μ = λ`, the mirror follows new traffic but does not remove lag. Catch-up requires the target to process faster than the source for some period; otherwise the backlog keeps growing.

When source traffic is nearly constant and `μ > λ`, ideal catch-up time is approximately `B / (μ − λ)`. Section 31 uses a backlog of 900,000 records, a source rate of 30,000 records per second, and a mirror rate of 50,000 records per second; net capacity for draining the backlog is 20,000 records per second, so the ideal result is 45 seconds. Keep the backlog and rate in matching units; if measuring bytes, varying record sizes make record throughput and byte throughput behave differently. Retries, compression, rebalances, and competing workloads can also extend the real time.

The book also points out a kind of contention that a throughput equation does not show: a very large topic or a sudden producer burst can slow a flow that needs low latency. If two flows have different SLOs, they can be isolated in separate MirrorMaker deployments. This reduces competition between flows but adds workers, cost, and operational surface; still measure whether the bottleneck is Connect, a broker, or the WAN.

Before adding tasks, find which stage is limiting the mirror. Compare throughput, lag, CPU, disk, network, and Connect, producer, and consumer metrics over the same interval. The book suggests taking several thread dumps with `jstack`. Comparing them may suggest whether a thread is waiting on I/O or doing work; in the book’s diagnostic method, time spent in `poll()` points toward the consumer side, while time in `send()` points toward the producer side. These are clues to compare with metrics and the state of both processes, not independent proof of a cause. For a load test, keep partition count, record sizes, key distribution, compression, and WAN path close to the real application; `kafka-producer-perf-test.sh` can establish a baseline, but it cannot replace a representative workload.

| Bottleneck to investigate | A useful experiment | Trade-off and limit |
| --- | --- | --- |
| The producer does not batch enough data per request | If metrics show that batches are often only partly filling `batch.size`, try increasing `linger.ms` so the producer waits a few more milliseconds. If batches are full and memory is available, try increasing `batch.size`; watch request count, batch size, and retries. | Waiting to form a batch adds latency; larger batches use more memory. Kafka 4.4 defaults `linger.ms` to 5 ms; this default changed from 0 ms in Kafka 4.0. With idempotence enabled, `max.in.flight.requests.per.connection` can be as high as 5 while preserving order; setting it to 1, as the book’s version context recommends, is not a rule for every current producer. |
| The consumer fetches too little data | If `fetch-size-avg/max` stays near `fetch.max.bytes` and memory is available, try raising that limit. If the consumer makes many fetches but each response is small, try increasing `fetch.min.bytes` and `fetch.max.wait.ms` so the broker can accumulate more data. | Waiting for more data may increase throughput but also adds latency. `fetch.max.bytes` is not an absolute cap: the consumer still receives the first batch if it exceeds the limit so that progress can continue. Per-partition limits can also make a response smaller than expected, while a consumer may fetch several partitions concurrently, so account for total memory. |
| The WAN path cannot keep enough data in flight | Measure RTT, usable bandwidth, and buffers at both ends; compare client and broker socket buffers with OS limits. | Buffers that are too small can limit a high-RTT path; arbitrary increases consume memory and do not fix packet loss, congestion, or an undersized link. |
| Connect lacks useful parallelism | Increase `tasks.max` gradually and measure again; check how many tasks the connector actually creates, how many partitions can be split, and whether workers have resources. | `tasks.max` is only an upper bound. Past saturation, more tasks add CPU and context switching without increasing throughput; a useful count depends on workload and version. |

The book uses 1, 2, 4, 8, 16, 24, and 32 tasks as benchmark points. Treat this as a gradual search for saturation, not a standard configuration. If source records are compressed, MM2 may decompress and compress them again when writing to the target cluster; CPU can therefore run out before WAN bandwidth. Measure throughput and CPU separately instead of inferring one from the other.

TCP buffers also need to be read at the correct layer. Kafka 4.4 defines producer/consumer `send.buffer.bytes` and `receive.buffer.bytes` as socket buffers; the broker has `socket.send.buffer.bytes` and `socket.receive.buffer.bytes`, where `-1` means use the OS default. On Linux, `net.core.rmem_default`/`rmem_max` are the default/maximum receive buffers, while `wmem_default`/`wmem_max` are the send buffers. `net.core.optmem_max` limits ancillary data per socket; it is not the TCP payload buffer to raise for more transfer capacity. The current kernel enables TCP window scaling and, by default, times out the congestion window after an idle period. The book suggests disabling `tcp_slow_start_after_idle` as an experiment for a mirror that is idle at times; that changes TCP behavior after idle, so evaluate it on the actual kernel and network path instead of copying it as a general setting.

Choose headroom from the recovery objective. If almost no peak lag is acceptable, the mirror must handle peak traffic; if a short increase in lag is acceptable, spare capacity must drain the backlog before the chosen RTO. The book’s suggested 75–80% utilization is a heuristic from its example, not a general SLO. Measure a representative load, change one group of settings at a time, and confirm both throughput and latency/lag before keeping the change.
## 33. Choose metrics for the question

Start with Kafka Connect: monitor connector/task status, startup failures, restarting or unassigned tasks, rebalances, and worker metrics. To locate a client bottleneck, inspect consumer <code>fetch-size-avg</code>/<code>fetch-size-max</code>, <code>fetch-rate</code>, and <code>fetch-throttle-time-avg</code>/<code>fetch-throttle-time-max</code>; producer <code>batch-size-avg</code>/<code>batch-size-max</code>, <code>requests-in-flight</code>, and <code>record-retry-rate</code>; and <code>io-ratio</code> plus <code>io-wait-ratio</code> for both. Metric names can vary by client and version. These metrics help locate a bottleneck, but do not prove an event arrived at the target.

MM2 adds metrics by source, target, topic, and partition. <code>record-rate</code> and <code>byte-rate</code> show volume; <code>record-count</code> and <code>byte-count</code> are cumulative totals; <code>record-age-ms</code> and <code>replication-latency-ms</code> describe delay from different angles; <code>checkpoint-latency-ms</code> tracks consumer-position translation. Kafka 4.4 publishes MM2 metrics under the JMX group <code>kafka.connect.mirror</code>. Metric/JMX names can change by version and format; check the deployed exporter configuration before building dashboards.

Heartbeats help show that the connector emits signals, but do not prove every partition is caught up. A zero record rate may mean the source is idle; a new checkpoint does not prove the target consumer processed data. Read metrics per flow, topic, and partition alongside Connect, broker, application, and canary signals.

Record-age and replication-latency metrics depend on record timestamps. Kafka 4.4 warns that they do not distinguish a record’s create timestamp from its broker append timestamp; do not interpret them as exact time since the business event was created.

## 34. Lag needs a clear definition

“Lag” may mean source-to-target offset difference, record age at arrival, replication delay, checkpoint delay, or a consumer that has not processed data. These are different quantities, not one number, and cannot always be converted directly into data-loss time.

The book illustrates two estimates. The first uses <code>kafka-consumer-groups</code> to compare the source log end with the offset MirrorMaker has committed while reading. It can be delayed and jump in steps because MM2 commits on an interval—the book’s example is about one minute. This measures how far the consumer has read, not necessarily whether a record was successfully written at the target. The second tracks the latest offset fetched by the MM2 consumer, including uncommitted data. It may appear closer to the source but still does not prove a successful target write. In the book’s example, actual lag is two records, while one method reports five and the other one.

Figure 10-7 on p.405 shows a source partition ending at offset 7 and the target at 5: the example’s gap is two records. Offsets are positions in logs; they do not verify whether content was dropped, duplicated, or changed. No single offset metric fully detects missing records.

A canary adds an end-to-end check: publish an event with an ID and deadline to a source topic, then verify that the target-side application or consumer reads it within that time. It can reveal a broken or delayed path, but one canary does not prove every topic and partition is healthy. Counts, checksums, or event-ID reconciliation can cover parts of the gap; state which layer each method checks.

A dashboard should show the slowest partition, age/latency, throughput, checkpoints, and task status. Set alerts from SLOs and business behavior, not only the topic-wide average.

## 35. Retention can delete the source needed for catch-up

A mirror must read source records before they expire or are compacted in a way that removes needed history. If the WAN outage lasts longer than available retention, the connector may no longer be able to read every record produced during the gap.

At the same time, the target topic must retain data long enough for recovery and replay. Compare retention with the longest outage to support, backlog, write rate, and audit needs. Compaction keeps a recent state by key; it is not an archive of every change.

## 36. Creating a topic does not migrate the whole data contract

MM2 can discover source topics, create remote topics, and update partitions under the active version, configuration, and flow. When a topic gains partitions, the flow must detect the change; the application must also know the remote name. Adding partitions can change key-to-partition routing, and schema compatibility needs its own rules.

Topic-config synchronization updates only selected properties; excluded properties must be configured and checked separately. A Schema Registry, serializer/deserializer configuration, application permissions, secrets, and database data do not move with the Kafka topic. Verify the topic, schema, ACL, retention, offset, and systems outside Kafka as related but separate contracts.

## 37. A source transaction does not create a cross-cluster transaction

A Kafka transaction has a specific cluster scope. MirrorMaker 2 does not turn a source producer transaction into an atomic transaction covering both source and target writes. A target consumer may observe data at a different boundary than a source consumer, depending on the mirror path and configuration.

If correctness depends on transactions, define which properties must survive mirroring: relationships among records, transaction markers, outbox state, or downstream idempotency. Do not infer “exactly once across clusters” just because transactions or MM2 are in use.

## 38. The target must serve the real application, not only the mirror flow

The target needs enough brokers, disk, network, replica placement, ISR policy, and permissions both to receive mirrors and serve producers/consumers during DR. Plan for backlog catch-up and application traffic arriving at the same time. Connect capacity must account for workers, tasks, CPU, and other connectors on shared workers.

Kafka 4.4 defaults the replication factor of a newly created remote topic to 2; that default does not know the system’s failure domains or durability requirements. Check partition placement, <code>min.insync.replicas</code>, retention, ACLs, schema access, certificates, quotas, and target capacity. Mirroring can work while the target still cannot handle failover traffic.

Set an acceptable lag and catch-up capacity. An exercise should generate representative load, observe connector and broker metrics, switch the application, then verify reads, writes, and side effects. “The record arrived” does not prove that the target can serve the whole system.

## 39. A runbook must distinguish a one-sided failure from split brain

A region can be unreachable over the WAN while still serving local clients; a central health check can fail even though the regional cluster is healthy. If we automatically switch every writer based on one network signal, both regions may accept writes.

The runbook should combine Connect task status, MM2 heartbeat/replication latency, partition progress, broker health, and application processing. If a connector is running but throughput is stuck, a canary misses its deadline, or tasks restart repeatedly, determine whether the source is idle, resources are exhausted, or the link is failing before switching regions.

The book recommends configuring MirrorMaker’s producer with <code>acks=all</code> and enough retries for the chosen failure model, then stopping MirrorMaker on a send error rather than continuing as if nothing happened. <code>acks=all</code> asks for acknowledgment from the replicas currently in the ISR; it does not prove that the target application processed the record or create an RPO=0 guarantee across clusters. Kafka Connect 4.4 defaults <code>errors.tolerance=none</code> for connector errors handled by the framework, which fails the task; <code>all</code> can skip problematic records. This setting is not a blanket rule for every network or produce failure: inspect the connector and producer error path and alert on task failure. If payload logging is enabled for debugging, sensitive data may enter logs.

A canary can publish a periodic event at the source and wait for it at the target; a missed deadline signals a delayed or unavailable flow. Add counts/checksums when dropped-record detection matters, because offset-based lag does not prove content completeness. Alerts should identify source, target, topic, and partition and tie thresholds to the RPO.

A failover policy needs suitable signals and a clear decision owner. In active-standby, fencing must prevent the old source from accepting writes after the target is authorized. If we cannot prove there is one writer, stop cutover or use a safe read-only mode rather than creating two histories we cannot merge.

## 40. Rehearse the return path too

A drill should measure from incident detection until the application successfully processes work at the target, not stop when the connector reports <code>RUNNING</code>. Generate representative load, interrupt the link in a test environment, watch record/byte rate, replication latency, checkpoints, and task state, then move consumers and verify event IDs and side effects.

Use the result to test each assumption: does the canary reach the right remote topic, is the target position inside the approved replay window, has the old writer been fenced, and can the target handle real load? Record duration, maximum lag, missing or duplicate records, and stop conditions. Repeat after topology, configuration, version, or infrastructure changes.

Rehearse failback separately: create data while serving from DR, mirror it back, handle existing topics, and confirm consumers resume at the right position. Do not run a destructive production scenario without authorization, backup, and a safety plan.

The book warns that multicluster Kafka can look easier to manage than a relational database, so an organization may treat it as an afterthought. The chapter closes by requiring a complete process: design, plan, automate deployment, monitor, test, and maintain it. If an organization has many applications and data stores, its recovery or geographic-diversity plan must consider them together; caring for the Kafka flow alone can miss dependencies outside the cluster.

## 41. Choose flows for a need; do not let the topology grow by accident

Aggregation sends several sources one way to a hub; fan-out distributes one source to several regions; forwarding moves data through intermediate clusters. Active-standby commonly uses one direction, A→B; active-active needs A→B and B→A plus ownership and conflict rules. Each direction has its own filters, alias, credentials, and progress.

The book starts with NYC↔LON, then adds an NYC→SF flow to distribute data from one source to multiple clusters. Adding a cluster does not create every required path: list each arrow, enable its flow, select its topics, and define which location may write.

More flows mean more paths to secure, monitor, and check for loops. Where the deployment supports it, use a configuration that describes the whole topology to reduce the risk of separate processes sharing internal config while following different maps. Kafka 4.4 supports dedicated and Connect-cluster modes, and some setting names differ by mode. If deployments are separated, define who owns aliases, internal topics, replication policy, and loop prevention.

Choose the least complex design that meets the need. Analytics often needs only aggregation; active-standby DR needs fencing and cutover; writes in several regions require ownership, idempotency, conflict resolution, and exercises for a lost link.

## 42. Separate a product name from an architectural goal

MM2 is not the only way to move data between clusters. This chapter describes approaches from Uber, LinkedIn, and Confluent to show how each system organizes partition assignment, pipeline management, and offset translation differently. The table below summarizes only what this edition of the book describes; it is not a current feature comparison.

| Solution in the book | Mechanism described by the book | What to weigh |
| --- | --- | --- |
| Uber uReplicator | An Apache Helix controller maintains the topic list; administrators use a REST API to add topics, while Uber’s own consumers receive partition assignments directly from Helix instead of waiting for a consumer group to agree again after every change. | Helix is another control-plane component to operate and keep highly available. The exact topic list still needs management; inconsistent lists can trigger prolonged rebalance cycles. |
| LinkedIn Brooklin | A general distributed streaming service that moves data from different sources into stream-processing systems. The book lists data bridges, CDC, and mirroring between Kafka clusters. It is a shared service managed through REST. | Its scope is broader than Kafka mirroring, which may suit a shared ingestion platform, but the operations team must also understand Brooklin’s data systems and pipelines. The book says Brooklin had been used to mirror trillions of messages per day; this is the scale reported in the edition, not an independent benchmark or a performance guarantee for another deployment. |
| Confluent Replicator | A Kafka Connect-based connector that can use an existing Connect cluster. The book describes several topologies, consumer-offset and topic-configuration migration, metrics/REST/Control Center, and schema migration/translation. | In this edition’s comparison, Replicator does not migrate ACLs; offset translation through a timestamp interceptor is limited to Java clients. It does not use MM2’s local/remote topic naming, but supports aggregate topics and uses provenance headers to prevent loops. These differences belong to the product version described by the book. |
| Multi-Region Cluster (MRC) | The product described in the book uses synchronous and asynchronous replicas, including observers that do not join the ISR. An observer can serve consumers without making a producer using `acks=all` wait for it. The book describes using rack IDs to maintain a minimum number of replicas in each region. Confluent Platform 6.1 adds automatic observer promotion based on configurable criteria: if synchronous replicas fall below `min.insync.replicas`, caught-up observers join the ISR and switch to synchronous replication. This can affect throughput; according to the book, the cluster stays operational without data loss when a region fails, then demotes that region’s observers after recovery. | This is closer to a stretched cluster than ordinary asynchronous mirroring. Observer promotion, the under-50-ms threshold, and the no-data-loss recovery claim belong to the Confluent Server design in the book’s context; do not generalize them into a Kafka-wide guarantee or a current product specification. |
| Cluster Linking | The book introduces Cluster Linking as a preview feature in Confluent Platform 6.0 and describes a directional link from a source cluster to a destination. A mirror partition’s destination leader fetches from the source leader; destination followers use Kafka’s internal replication mechanism. The offset relationship is preserved so clients can move without offset translation. | The book says destination mirror topics are read-only and logically identical to the source topic; consumer offsets, ACLs, topic configuration, and partitions stay synchronized. Replication is not synchronous as with MRC, and client failover is manual and requires a client restart. The design avoids a separate Connect cluster, avoids recompressing records, and sends data only once between data centers; the book lists cluster migration and topic sharing as use cases. These details are a snapshot from the book’s version context. |

These choices solve different problems. MRC puts regions into one stretched cluster with strict network requirements; Cluster Linking creates a one-way flow between clusters but, in the book’s description, requires a manual client switch; MM2 is a mirroring flow built on Kafka Connect; uReplicator and Brooklin add a control plane or a shared service. A product name alone cannot tell you which choice fits.

Before choosing, answer: are both ends Kafka; is the flow one-way or multi-way; which offset must a target consumer resume from; which ACLs, topic settings, and schemas must move; what are the network RTT and reliability; and which additional component can the operations team own? Then check the official documentation for the exact version. The principles of write ownership, loop prevention, offsets, and lag still apply; product names in the table do not replace a current compatibility check.
## 43. Example: move a consumer to the standby region

Suppose partition 0 of <code>north.orders</code> has a group named <code>billing</code>, whose committed next position in the north is 108. The latest checkpoint in the south maps source position 104 to target position 98. These are assumed positions for explanation, not measurements from a real log.

Before switching, operators stop or fence the north-region writer under policy, check the target partition, and read the translated checkpoint. The south-region consumer starts at the corresponding target position. Source records after position 104 may be replayed if they were processed in the north or reached the south without being reflected in the checkpoint. Starting at 108 only because the source group committed there could skip records that never reached the target.

Also verify that the flow includes topic <code>orders</code> and group <code>billing</code>, the remote topic has the required partitions/configuration, and the application can read in the south. A correct checkpoint is useless if filters exclude the topic or group, offsets are not synchronized, or the target is not ready.

After cutover, verify that the group joined the intended cluster, starts at the approved position, processes new records, reduces lag, and only one region is allowed to write. If the checkpoint is too old or cannot be translated, the business must decide whether to replay or skip; do not choose <code>latest</code> just to make the dashboard green.

## 44. Change one condition: a newer checkpoint

Keep the example’s other conditions but suppose a newer checkpoint maps source position 107 to target position 101. This point replays less than the older 104→98 checkpoint; the difference shows that mapping and replication have progressed.

The newer checkpoint helps only if the corresponding records reached the target, the mapping is still valid for the current logs, the topic/group match the filters, and the target partition can serve the consumer. It does not prove every side effect in the north committed, and it creates no transaction between clusters. Verify mapping, data, config, and target permissions before reducing the replay window. Faster mirroring reduces uncertainty; it does not turn asynchronous replication into RPO=0.

## 45. Self-check: do records have the same offset in both clusters?

If a record appears in both clusters, is its offset guaranteed to be the same?

**Answer:** No. Offsets are assigned per partition log at each cluster. If both logs have the same history and write pattern, positions may match, but MM2 needs to map source and target positions because they can diverge. Identify records with a key or event ID and use checkpoints to translate consumer positions; do not use a single offset as a global identifier.

## Sources and scope

The principles and topologies are paraphrased from *Kafka: The Definitive Guide*, second edition, Chapter 10, “Cross-Cluster Data Mirroring,” physical PDF pages 369–419. The topology, offset, and MM2 pipeline figures were inspected on pages 375, 377, 381, 385, 394, and 405.

Current details about multi-data-center deployment, MM2 tasks and flows, topic/ACL synchronization, offset-sync/checkpoints, security, and version boundaries were checked against official [Kafka 4.4 Datacenters](https://kafka.apache.org/44/operations/datacenters/), [Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker 2 Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/), [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Linux /proc/sys/net documentation](https://docs.kernel.org/admin-guide/sysctl/net.html), [Linux IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/), [Basic Operations: rack-aware placement](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/), and [KRaft Operations](https://kafka.apache.org/44/operations/kraft/) documentation. Datacenter and geo-replication guidance was rechecked on 2026-11-26 for R0369. The “two-and-a-half data center” layout, time-based reset command, and first-generation MirrorMaker remain book-era context, not Kafka 4.4 instructions. Examples are reasoned teaching scenarios, not benchmarks or results from a running cluster.

On 2026-11-26, `auto.offset.reset`, consumer-group offset reset, `acks`, `min.insync.replicas`, and KRaft controller-quorum claims were rechecked for R0385. Kafka 4.4 requires the consumer group to have no active members before a reset; use `--dry-run` to inspect proposed positions before execution. Current choices include `--to-datetime` and `--by-duration`; both select a time-based position and do not replace cross-cluster offset translation.

On 2026-11-26, replication flows, topic/group filters, offset synchronization, ACL synchronization, and Kafka Connect security were rechecked for R0393 against [Kafka 4.4 Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker 2 Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/), and the [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/). Specific ACL migration behavior and `RemoteClusterUtils` are labeled as book-version material, not Kafka 4.4 guarantees.

On 2026-11-26, MM2 source/target permissions, Kafka Connect deployment, MM2 placement, metrics and lag, canaries, error handling, and the scope of `acks`/retries were checked for R0401 against Kafka 4.4 [Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/), the [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), and [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/). The book’s permission list and operational advice remain edition-scoped; configure against the deployed version.

On 2026-11-26, the producer/consumer/broker settings and Linux sysctl meanings in the tuning section were rechecked for R0409 against Kafka 4.4 [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), the kernel documentation for [/proc/sys/net](https://docs.kernel.org/admin-guide/sysctl/net.html), and [IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html). uReplicator, Brooklin, Confluent Replicator, MRC, and Cluster Linking are kept as an edition-era product snapshot; no current product status is inferred.
