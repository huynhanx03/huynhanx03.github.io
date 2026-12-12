---
title: "KRaft, Metadata, and the Kafka Controller"
category: "Messaging"
tags: ["kafka", "kraft", "metadata", "controller", "distributed-systems"]
description: "Follow how Kafka replicates metadata with KRaft, how the controller makes decisions, and why the metadata quorum is separate from record replication."
updated: 2026-11-12
translationKey: "messaging/kafka-kraft-metadata-and-controller"
draft: false
---

When we create a topic, Kafka must choose which brokers host its partitions, which replicas lead them, and which configurations apply. Those decisions are not records that a producer writes to the topic. They describe how the cluster is organized. If the controller changes a leader while another broker is still accepting records, those actions are happening on different request paths.

This note separates those paths and then connects them: the data plane serves records; the control plane manages metadata and makes cluster decisions. We will follow a metadata change from request to quorum commitment, then see how a controller can change while a broker continues serving a partition.

In [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/), we established that a record belongs to a partition log. [Kafka brokers, log segments, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) follows records through brokers; [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explains partition replicas. Here we move to cluster metadata and the controller.

## 1. An administrative operation needs shared cluster state

Suppose an application asks Kafka to create a topic named `orders-v2` with three partitions. Kafka must assign a topic ID, decide which brokers host each partition, choose replicas, store the configuration, and tell brokers about the new metadata. If each broker made those decisions from its own view, they could assign replicas differently or process requests against conflicting states.

The cluster therefore needs an ordered, consistent source of metadata state and a place to make decisions when that state changes. That decision maker is the active controller. The question is not only “which broker holds the data?” but also “who may change the cluster map, and how do nodes learn the new map?”

## 2. The data plane and control plane do different work

The **data plane** is the path where producers send records, partition leaders append them to logs, followers replicate logs, and consumers fetch data. It operates on topic partitions and their replicas. This path is the focus of the notes on [brokers and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) and [replication](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/).

The **control plane** manages broker membership, topics, partition assignments, configuration, and leadership changes. In current Kafka, the controller coordinates this work; KRaft uses a controller quorum to store and replicate metadata. The planes interact because the controller can decide a partition’s leader, but they do not use the same log, quorum, or replication objective.

## 3. The book’s diagram shows the ZooKeeper-based era

Figure 2-1 and the installation material in Chapter 2 of *Kafka: The Definitive Guide*, second edition, show Kafka brokers working with ZooKeeper. Brokers register with ZooKeeper, and the controller uses coordination state there to track the cluster and reflect changes. In that era’s diagram, ZooKeeper is a separate coordination service: Kafka needs to know which nodes participate and which state has been agreed on before reflecting a cluster change.

A ZooKeeper ensemble consists of servers that keep the same state. One server acts as leader while the others follow and replicate changes; a write is acknowledged only after a majority agrees. Three voters therefore need two votes and can tolerate one voter stopping; five need three and can tolerate two. Adding an even-numbered server does not automatically increase fault tolerance: a four-voter ensemble still needs three votes, just like a three-voter ensemble. Observers can serve some read load but do not vote or increase the majority. This explains the ensemble model shown by the book; actual recovery still depends on connectivity, log state, and configuration.

ZooKeeper’s ports also represent two kinds of communication. Clients connect through `clientPort`; servers communicate with one another through a peer port and a leader-election port, commonly declared as the two port fields in `server.X=host:peerPort:leaderPort`. Each server process needs a `myid` that matches `X`, and nodes must resolve hostnames and reach the inter-server ports. Opening the client port does not replace opening peer/election ports between nodes.

In the Kafka configuration from that era, `zookeeper.connect` is a list of `host:clientPort` addresses for servers in the same ensemble; multiple addresses give a broker another connection point if one ZooKeeper server is unavailable. The optional `/path` sets the root namespace for Kafka’s ZooKeeper nodes, like a chroot: multiple applications can share an ensemble while Kafka coordination data stays under its own branch. It does not turn a shared ensemble into a separate failure domain or security service. This is historical Kafka–ZooKeeper syntax; current Kafka uses KRaft. The book’s installation commands and configuration files are routed to [Kafka installation, configuration, and capacity](/en/notes/messaging/kafka-installation-configuration-and-capacity/).

Figure 2-1 also places consumer metadata next to ZooKeeper. In older Kafka consumers, ZooKeeper held group membership, the topics a group subscribed to, and each partition’s offset so another member could continue after a consumer failed. The history on p. 89 says that, starting with Kafka 0.9’s consumer interface, group and offset management moved to the brokers. With the older ZooKeeper commit path, each consumer wrote its offset for every partition on every interval; a shorter interval reduced the amount of data that could be replayed after a failure but increased the number of writes. The book’s one-minute interval is guidance for that ZooKeeper-era context, not a current Kafka default or recommendation.

The administration tools also moved from direct ZooKeeper connections to broker connections using `--bootstrap-server`. Kafka 4.0 removed ZooKeeper mode and the Admin `--zookeeper` options; the Kafka 4.4 [compatibility guide](https://kafka.apache.org/44/getting-started/compatibility/) records that change. Today, the group coordinator appends committed offsets to the internal compacted `__consumer_offsets` topic ([Kafka 4.4’s offset-tracking documentation](https://kafka.apache.org/44/implementation/distribution/)); [polling and offset commits](/en/notes/messaging/kafka-consumer-polling-offsets-and-commits/) explains checkpoints and replay windows in detail. Keep the diagram and older consumer path here as architectural history, but do not carry ZooKeeper offset storage into a new Kafka deployment. Chapter 6 introduces KRaft as a design at the time of publication. We keep the lessons about membership, leader decisions, and metadata, then use versioned Kafka documentation to learn how the current mechanism works.

## 4. Metadata describes the cluster; it does not contain business records

Metadata includes information such as broker or node IDs, topics and topic IDs, partitions, replica assignments, leaders, configurations, and finalized feature levels. From this state, a broker knows which partitions it serves, a producer can find the right leader, and an admin client can request topology changes.

A record such as `OrderPaid` belongs to a partition log. Metadata says which partition that is, where its replicas live, and which replica currently leads. Confusing the two can make us think that the controller quorum replicates business records or that a topic’s replication factor determines whether Kafka can elect a controller. Those are separate mechanisms.

## 5. The metadata log records changes to cluster state

In KRaft, metadata is not just a static configuration file that brokers must synchronize themselves. Kafka records cluster changes in order in the metadata log. From the committed sequence of changes, controllers and brokers build the current metadata state.

For example, when a partition is created, the metadata log must represent its assignment. When a broker is removed or a leader changes, corresponding metadata changes are written. This order lets nodes apply the same steps in the same sequence. The metadata log is the cluster’s control log; it is not a user topic for application consumers to subscribe to.

## 6. KRaft manages its own metadata quorum

KRaft brings the Raft protocol to Kafka controllers. Controllers keep copies of the metadata log; one node is the current quorum leader and the others follow the log. The active controller is also where the cluster’s metadata decisions are handled.

When an operation needs to change metadata, the quorum leader can append the corresponding records to the metadata log and wait for the quorum commit condition. Controllers then apply committed records to build state. In this model, Kafka does not need a separate ZooKeeper service as the metadata authority; metadata storage and quorum leadership are managed inside Kafka.

## 7. Voters, a majority, and the ability to make progress

A **voter** is a controller that can vote in leader elections and contribute to Raft progress. With three voters, a quorum is two; one voter can stop while the remaining majority continues to make decisions. With five voters, three are needed for a majority, so two independent voter failures can be tolerated. To tolerate N simultaneous voter failures, the quorum needs at least `2N + 1` voters.

A majority means the metadata quorum can elect a leader and commit metadata state under the protocol ([Kafka 4.4 KRaft operations](https://kafka.apache.org/44/operations/kraft/)). It does not prove that every topic partition still has enough replicas or that all data-writing APIs are available. Conversely, three healthy topic replicas cannot replace a metadata quorum that has lost its majority.

## 8. Raft epochs distinguish leader terms

The quorum elects a metadata leader for a term. In Raft, a term is a monotonically advancing election period; Kafka represents the corresponding information with an epoch. When a new leader is elected, the epoch advances so other nodes can identify commands or state from an earlier term.

The epoch fences an old controller that may have lost contact with the majority without knowing that it has lost authority. [KIP-595](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=158870126) describes how epochs, voters, and the high watermark work together. If that node keeps trying to change metadata, the quorum and brokers can distinguish it from the current leader. A network partition therefore cannot make two nodes both accepted as the metadata decision maker.

## 9. The active controller turns the metadata log into usable state

The metadata log stores changes; the controller must also interpret them as in-memory cluster state. After a record commits, the active controller applies it to update broker, topic, assignment, and leadership information. Standby controllers follow the log so they can take over if the current leader fails.

Separating the log from in-memory state explains recovery: a new active controller does not have to guess the configuration by asking each broker. It reads the metadata log and a suitable snapshot to rebuild committed state. A change that has not committed is not yet the cluster’s final state.

## 10. Brokers keep a metadata view for request handling

A broker needs to know which topics exist, which partitions it serves, and which replicas are leaders. It updates its internal view as it receives metadata from the controller. A produce or fetch request to a partition leader therefore does not need to ask the controller for every record.

A broker’s view can briefly lag while a change is propagating. If a client has an old leader address, Kafka may return a routing error; the client can refresh metadata and try again. [Kafka records, topics, partitions, and offsets](/en/notes/messaging/kafka-records-topics-partitions-and-offsets/) explains how a client finds a partition; here we focus on the cluster-wide authority that chose that address.

Chapter 6 describes brokers tracking the offset of the latest metadata they fetched and requesting only newer changes; brokers also persist metadata to disk so they can start faster when a cluster has many partitions. The book calls this path `MetadataFetch`. That API name belongs to the design description at publication time; the essential idea is that a broker must catch up with committed metadata before serving in its current role. Fencing prevents a broker with stale metadata from accepting client traffic as if it still held leadership.

## 11. A metadata change passes through several steps

A topic-creation request can be understood as this sequence: an admin client sends a request to a broker; the broker forwards it to the controller; the controller checks policy and determines the metadata change; the controller quorum appends that change to the metadata log; the quorum confirms commitment; controllers and brokers apply the new state; and the result returns through the API.

The details depend on the API and request, but this sequence is useful: receiving a request does not mean its metadata has committed. If the client times out during commitment, the result may be uncertain, just as when a producer loses an acknowledgement. Inspect cluster state before concluding that the topic definitely was not created.

## 12. Brokers register with and maintain a session to the controller

The controller tracks broker membership to know which nodes participate in the cluster. Kafka uses heartbeats and sessions to determine whether a broker remains connected to the controller. If a broker fails to maintain its session within the configured bound, the controller can consider it offline and handle affected partitions.

This is a control-plane relationship. A follower broker also has separate replication progress; a node can maintain its controller session while its follower replica falls too far behind and leaves the ISR under replica policy. “Broker is alive,” “broker is registered,” and “replica is in sync” describe different states.

In KRaft, “registered” and “allowed to serve clients” are separate states. A broker can remain in metadata while fenced during startup or after losing its lease/session with the active controller; a fenced broker is omitted from client metadata and does not serve client traffic using a stale metadata view. Kafka 4.4 also separates liveness into a controller session and follower progress relative to the leader: a broker can be online in the control plane while its data replica falls out of the ISR. These are distinct checks, not two measurements of one heartbeat. [KIP-631](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=165227242) describes broker registration/fencing states; [Kafka 4.4 Design](https://kafka.apache.org/44/design/design/) distinguishes broker sessions from replication lag.

## 13. The controller makes decisions; a broker leader serves a partition

The controller tracks membership and coordinates leadership changes. When a broker fails, the controller evaluates affected partitions and records a new leader according to the eligible replica state. The broker chosen as the new data leader is the one that receives produce requests for that partition.

The active controller does not sit in the path of every record byte. It does not receive every message and forward it to a broker; data goes to the partition leader. So electing a new controller does not automatically move every partition leader or disconnect every producer. The effect depends on which broker or partition failed and which metadata changes are underway.

## 14. The metadata quorum and a partition’s ISR have different members

The **metadata quorum** is the set of controller voters replicating the metadata log with Raft. The **ISR** is the set of data replicas for one topic partition that are caught up enough to participate in replication decisions. A controller voter need not host a topic replica; a broker in an ISR does not thereby become a metadata voter.

Each group has its own leader, progress, and high watermark. The Raft quorum commits metadata when the log is replicated to a majority of voters. A partition’s ISR and high watermark describe replication progress for records in that partition. RF=3 does not say the controller quorum has three nodes, and three controllers do not give every topic RF=3.

## 15. The metadata high watermark differs from the data high watermark

The Raft metadata quorum has a high watermark that marks how far the metadata log has been committed by a majority of voters. A data partition also has its own high watermark, marking the replication boundary that governs when records can be read under the data replication protocol.

Both boundaries mean “confirmed within a replication group,” but their scope and members differ. The metadata high watermark is not the end offset of a topic; a data high watermark does not prove that the controller quorum still has a majority. When reading a tool’s output, ask which quorum or log the high watermark belongs to.

## 16. Snapshots let controllers reload metadata without replaying all history

If a cluster kept an ever-growing metadata log and every restarting controller replayed it from the beginning, recovery time would grow with the log’s history. KRaft creates a metadata state snapshot at a log position; a controller uses the snapshot as a starting point and replays the later part of the log.

A snapshot does not replace the quorum and is not a standalone full backup. It is a starting point for loading current state together with the required log suffix. The distinction between a log file, a snapshot, the high watermark, and applied state matters when inspecting a metadata directory with debugging tools.

## 17. Controller-only, broker-only, and combined servers

In Kafka KRaft, `process.roles` selects `broker`, `controller`, or both `broker,controller`. A controller-only node joins the metadata quorum; a broker-only node serves the data plane; a combined server runs both roles in one process.

Combined mode is convenient for development and small clusters, but broker and controller resources compete. A broker traffic spike may leave a controller in the same process less isolated. [Kafka 4.4 documentation](https://kafka.apache.org/44/operations/kraft/) advises against combined mode for critical deployments; real clusters should choose based on isolation needs, scale, and operational capacity.

## 18. The controller listener serves the control path

Brokers and controllers need the quorum’s addresses to communicate. Kafka 4.4 uses settings such as `controller.listener.names`, `listeners`, and `controller.quorum.bootstrap.servers`. A bootstrap list helps a node find the controllers; it is not one address that every request must always traverse.

Treat the controller listener as a separate network and security boundary. Check which nodes listen on it, the protocol/security map, firewalls, certificates or SASL, and which brokers/controllers must reach it. A broker may still expose its client listener while it cannot reach the controller listener, so a simple client-port health check does not prove that the control plane is healthy.

## 19. Static and dynamic controller quorums depend on feature level

Kafka supports static and dynamic controller quorums. A static quorum lists its voters in each node’s configuration. A dynamic quorum allows controller membership to change through metadata/quorum APIs instead of requiring the old coordinated static-list edits.

Kafka 4.1 added an upgrade path from static to dynamic controller configuration; the [Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) documents `kraft.version` for identifying this quorum feature. Dynamic membership is not a switch to add to a file: quorum state is established when the cluster is formatted and must be managed according to the release procedure. Before changing controllers, inspect the feature level, current membership, and the guide for the exact release.

## 20. Initializing storage requires preserving cluster identity

When creating a KRaft cluster, Kafka generates a cluster ID and formats broker/controller storage with that ID. The controller metadata log lives in `metadata.log.dir`, or in a log directory according to the default configuration. Nodes must belong to the same cluster, and voters must have the matching identity.

Formatting the wrong directory or automatically creating fresh metadata can hide a serious fault. The [Kafka 4.4 guide](https://kafka.apache.org/44/operations/kraft/) requires explicit formatting because if a majority of controllers starts with empty metadata logs, the quorum might elect a leader without previously committed changes. In operations, do not delete or format a metadata directory just to get a node running before understanding the cluster ID, metadata copies, and recovery procedure.

## 21. Separating controllers helps isolate load

In a combined deployment, broker and controller share a process and machine; the controller is easier to start but harder to upgrade or scale independently. With controller-only nodes, operators can reserve resources and failure domains for the metadata quorum.

Separate processes do not automatically make a cluster safe. If three voters share a rack, one rack failure can still remove the majority. Placement must account for power, zones, networks, and restart procedures; node count is meaningful only when the corresponding failure domains match the failure model.

## 22. Example: the controller changes while a broker keeps serving records

Assume a cluster has controllers C1, C2, and C3; C1 is active; and the metadata log is committed through offset 120 in epoch 7. Partition `orders-0` has broker B1 as leader and ISR `{B1, B2, B3}`. The producer has valid metadata, and B1, B2, and B3 remain available. The names and numbers are synthetic.

We want to see what happens if C1 stops while the data brokers remain healthy. Assume the two remaining controllers have enough of the committed metadata log to elect a new leader; do not assume Kafka handles every network failure identically.

## 23. The quorum elects a new active controller and restores state

1. C1 stops sending heartbeats and can no longer coordinate.
2. C2 and C3 remain connected, forming a majority in the three-voter quorum.
3. One node is elected metadata leader in a new epoch. In this trace, C2 wins.
4. C2 confirms that its log/snapshot contains metadata committed through offset 120, then rebuilds state from that snapshot and the log suffix.
5. Brokers learn the new active controller and epoch through the control path.

The new epoch prevents the old C1 from remaining authoritative if it returns after a network partition. If a metadata change had not been committed by the majority, the quorum cannot treat it as final merely because C1 had seen it.

## 24. B1 may continue receiving requests for its existing partition

Under the example’s assumptions, B1 remains leader of `orders-0`, the ISR and producer connection are unchanged, and the producer sends a record to B1. B1 continues processing against the metadata and data-replica state it already has. Replacing C1 with C2 does not move partition data to the controller or make B1 wait for the controller on every append.

At the same time, a request that changes metadata, such as creating a topic, may need to wait for the active controller and quorum to stabilize. This explains why a broker may continue serving records during controller handoff, but it does not guarantee that every API, partition, or failover interval is uninterrupted.

## 25. Change one condition: only one controller remains

Keep the assumptions about B1 and its partition, but now C1 and C2 are both unreachable and only C3 remains. One voter in a three-voter quorum is not a majority, so it cannot elect a valid metadata leader or commit new metadata.

B1 may still serve some requests for the existing partition using metadata it already loaded, but an operation requiring a control-plane decision cannot finish without a quorum. If a broker later loses its controller session or needs a leader-assignment update, the effect may reach the data plane. The precise conclusion is that the control plane cannot make decisions; do not infer that every read or write must continue, or must stop immediately.

## 26. Controller failover is different from data leader election

Controller failover elects a new metadata-quorum leader. A data leader election chooses a broker replica to lead one topic partition. The controller generally coordinates the second decision, but the two elections have different objects and state.

If controller C1 fails while B1 and the replicas remain healthy, the partition need not change data leader. If B1 fails while the controller quorum is healthy, the controller can choose an eligible data replica as the new leader. If both the metadata quorum and data replicas fail, both problems occur and must still be diagnosed separately.

## 27. Losing quorum does not immediately erase every record log

The metadata quorum manages cluster state; record logs live in partition data replicas. Losing a controller majority prevents Kafka from making changes that require the metadata quorum, but it does not erase the data segments already stored on brokers.

However, loaded metadata cannot replace the ability to update state forever. When a broker goes offline, the ISR changes, a partition needs a new leader, or a configuration must be applied, missing controllers can degrade cluster operation. Distinguish “bytes remain on disk,” “broker is serving,” “record is replication-committed,” and “quorum can make a new decision.”

## 28. Read Chapter 2 as historical context, not current Kafka configuration

Chapter 2 of the book focuses heavily on installing Java, ZooKeeper, and brokers, as well as disk, memory, network, CPU, cloud, JVM, and operating-system tuning. Those installation and capacity topics belong to the Kafka installation and configuration note; this note uses only the material explaining ZooKeeper’s place in the cluster and why KRaft was proposed.

Details such as installing ZooKeeper, `zookeeper.connect`, `broker.id`, and ZooKeeper settings must be read in the book’s Kafka context. [Kafka 4.4 documentation on KRaft and ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/) describes the current control architecture; the [upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) confirms Kafka 4.0 removed ZooKeeper mode. Do not copy the book’s settings into a new cluster without checking its version.

## 29. Chapter 6’s controller model remains useful, but KRaft has matured

Chapter 6 explains broker registration, the controller role, and KRaft based on the technology state when the book was written. Its ideas about coordination, one decision maker, and a replicated metadata log are useful foundations. Wording framed as a proposal or experimental configuration is not the same as a current implementation contract.

Use the [Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) to check process roles, bootstrap settings, voter membership, operational commands, and version limits. KIP-500/595 help explain the motivation and Raft foundations; Kafka 4.4 documentation is the source for supported configuration and behavior.

The book gives four reasons for replacing ZooKeeper: metadata could diverge among ZooKeeper, the controller, and brokers as updates passed through different stages; controller restarts had to load and redistribute large metadata sets; metadata ownership was split across controller, brokers, and direct ZooKeeper operations; and operators had to learn a second distributed system. KRaft puts metadata in an ordered log managed by a controller quorum. Brokers track offsets to fetch newer changes and persist metadata locally, while the other voters replicate the log and can take over if the active controller fails. These are the design motivations described by the book; check Kafka 4.4 documentation and [KIP-631](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=165227242) for current protocol and version details.

## 30. Version milestones keep ZooKeeper and KRaft behavior separate

The second edition describes many ZooKeeper-based operations and introduces KRaft at an early stage. KRaft was considered production-ready starting with Kafka 3.3. Kafka 3.9 was the final release in the 3.x line and a bridge for migrating away from ZooKeeper; that release also introduced dynamic controller quorums. Kafka 4.0 onward supports KRaft only; Kafka 4.1 added an upgrade path from static to dynamic quorums. These milestones are confirmed by the [Kafka 3.9 release announcement](https://kafka.apache.org/blog/2024/11/06/apache-kafka-3.9.0-release-announcement/) and the [Kafka 4.4 upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/); the [Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) describes current quorum configuration.

These are broad milestones, not a substitute for the compatibility matrix or upgrade guide. For a real migration, check the source and target releases, metadata version, feature version, client compatibility, the ZooKeeper-to-KRaft path, and rollback limits.

## 31. `metadata.version` and `kraft.version` answer different questions

`metadata.version` identifies the metadata format and feature level the cluster has finalized so nodes can interoperate. `kraft.version` controls KRaft-quorum capabilities, such as dynamic controller membership in releases that support it. Both may appear in feature-level output, but they are not one setting.

Do not raise a feature level just because a new binary understands it. Upgrading metadata version can limit downgrade if the newer release has written metadata that an older release cannot read. Before changing it, compare supported and finalized levels and follow the upgrade guide for that release.

## 32. Observe quorum state, not only the number of online processes

The [Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) provides `kafka-metadata-quorum.sh describe --status` to show metadata-quorum state, including leader ID, leader epoch, high watermark, follower lag, voters, and observers. `describe --replication` helps inspect metadata replication when adding a controller.

When reading the output, ask: who is the leader? Which epoch? How far has the high watermark advanced? Which follower is behind? Does current membership match the intended quorum? Three running processes do not prove a healthy quorum if they cannot communicate or lack an active majority.

## 33. Debug tools inspect metadata logs and snapshots

The [Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) provides `kafka-dump-log.sh --cluster-metadata-decoder` to decode metadata logs and snapshots, and `kafka-metadata-shell.sh` to inspect the state in a snapshot. These tools help determine which metadata records a node stored or what state a snapshot contains.

Do not take an arbitrary snapshot as the current state. Identify its node and cluster, offset and epoch, and how much of the later log has been applied. In particular, avoid editing or formatting data files directly without a recovery procedure and suitable copies.

## 34. Read metadata and controller metrics as signals for specific questions

The [Kafka 4.4 monitoring guide](https://kafka.apache.org/44/operations/monitoring/) exposes Raft metrics such as leader, epoch, log end offset, and high watermark; the controller also exposes metadata-error metrics. Combine quorum state with controller logs, leader-election time, commit latency, and broker heartbeats to distinguish an unresponsive node, a quorum without a majority, and an error applying metadata.

A single metric does not explain an incident. A stalled high watermark might relate to a leader election, follower lag, quorum connectivity, or controller load. Compare nodes and timelines, then correlate them with administrative requests and data-partition state.

## 35. Apply the model: how is a metadata quorum different from topic replication?

Suppose a cluster has three controller voters and topic `orders` has RF=3. When a producer sends a record, which two groups handle the record write and the management of the cluster?

**Suggested answer:** The record goes to the partition’s data leader and is replicated among partition replicas according to RF/ISR, acknowledgements, and the data high watermark. The metadata quorum consists of controller voters and uses Raft to commit changes such as topics, assignments, or leader metadata; it has its own high watermark. Both use replicated logs and leaders/commit boundaries, but their data, members, purposes, and failure scopes differ. Three voters do not mean a record has three copies, and RF=3 cannot elect a controller after the quorum loses its majority.

## 36. Keep this model in mind

KRaft replaces ZooKeeper with a metadata quorum managed by Kafka controllers. The active controller makes decisions; voter quorum replicates the metadata log; brokers load metadata to serve partitions. Each topic partition has its own data leader and replica group.

During a failure, ask questions by plane: does the controller quorum have a leader and majority? Has the metadata change committed? Which broker serves the partition? What are the ISR and data high watermark? Distinguishing those questions helps predict what can continue, what must wait, and which data is actually protected.

## Sources and version scope

- *Kafka: The Definitive Guide*, 2nd ed., Chapter 2, physical PDF pp.48–90, and Chapter 6, pp.221–262. The chapter bodies were read; Figures 2-1 and 2-2 and relevant callouts were inspected.
- [Kafka 4.4 KRaft operations](https://kafka.apache.org/44/operations/kraft/) — roles, controller quorum, configuration, provisioning, membership, and debugging.
- [Kafka 4.4 design](https://kafka.apache.org/44/design/design/) — broker liveness, controller, replication, and failure-model limits.
- [Kafka 4.4 KRaft and ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/) — behavior and configuration differences.
- [Kafka 4.4 upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) — compatibility and release changes.
- [Kafka 4.4 compatibility guide](https://kafka.apache.org/44/getting-started/compatibility/) — removal of Admin `--zookeeper` options.
- [Kafka 4.4 consumer offset tracking](https://kafka.apache.org/44/implementation/distribution/) — the group coordinator and `__consumer_offsets` topic.
- [Kafka 3.9 release announcement](https://kafka.apache.org/blog/2024/11/06/apache-kafka-3.9.0-release-announcement/) — dynamic KRaft quorums and ZooKeeper migration milestones.
- [KIP-500](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=123898922) — the motivation for a self-managed metadata quorum.
- [KIP-595](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=158870126) — Raft protocol, voters, epochs, and metadata high watermark.

Node names, epochs, offsets, and timelines in the examples are synthetic teaching data, not results from running Kafka. Configuration and version milestones must be checked against the cluster’s release.
