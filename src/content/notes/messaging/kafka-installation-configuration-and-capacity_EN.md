---
title: "Installing, Configuring, and Sizing Kafka"
category: "Messaging"
tags: ["kafka", "installation", "configuration", "capacity", "operations"]
description: "Move from a Kafka broker on a laptop to estimating disk, network, broker count, and retention for a real workload."
updated: 2026-11-15
translationKey: "messaging/kafka-installation-configuration-and-capacity"
draft: false
---

A successful Kafka startup tells us that a process can run in its current environment. It does not tell us how much traffic the cluster can handle, whether it stays available after losing a machine, or how much disk is needed to keep data for the promised retention period. To answer those questions, we must connect configuration to workload, replica placement, and hardware limits.

We will begin with one local broker and identify exactly what it proves. Then we will grow the same workload step by step: choose configuration deliberately, calculate retention, multiply storage by the replication factor, and estimate traffic between brokers. The numbers are synthetic learning inputs, not settings recommended for every system.

In [KRaft, metadata, and the Kafka controller](/en/notes/messaging/kafka-kraft-metadata-and-controller/), we saw that the controller manages cluster state. [Kafka brokers, log segments, and storage](/en/notes/messaging/kafka-brokers-logs-and-storage/) followed records to disk, while [replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) explained why a topic may hold multiple copies. This note connects those pieces to deployment planning. Once we understand how to install and operate a cluster, we move to its two client paths: producers write data and consumers read it.

## 1. What does one local broker prove?

Suppose we download Kafka, start one broker, create a topic, send a few records, and read them back. That experiment shows that Java or a container can run; a client can connect to the broker address; a topic and partition can be created; a producer can send a record; and a consumer can read the stored log.

It does **not** prove that Kafka can survive a broker failure, that data has a copy on another machine, that the controller quorum still has a majority, that capacity meets the requested retention, or that the application can handle production traffic. One broker has nowhere else to elect a leader when that broker stops. Local Kafka is useful for learning the operations and data flow; it is not evidence of high availability.

## 2. Read installation instructions with their version

The second edition of *Kafka: The Definitive Guide* was published when Kafka still used ZooKeeper. Its installation chapter covers Java, ZooKeeper, brokers, configuration files, and Kafka settings from that period. It still helps us understand the responsibilities involved, but its `zookeeper-server-start` command, `zookeeper.connect` property, and old defaults are not the procedure for creating a new cluster today.

Kafka 4.x uses KRaft. The 4.4 [quickstart](https://kafka.apache.org/quickstart/) uses Java 17 or later and describes generating a cluster ID, formatting log directories, and starting the server. The [Java version guide](https://kafka.apache.org/44/operations/java-version/) lists Java 17, 21, and 25 as fully supported and recommends the newest LTS release at the time the documentation was updated. Check the documentation for the exact Kafka and Java versions you intend to run before copying a command.

The book’s ZooKeeper discussion also shows why two operating decisions should be considered separately. Kafka metadata writes to ZooKeeper were generally sparse, so the book describes multiple Kafka clusters sharing one ensemble through separate chroot paths. But p. 90 advises against sharing the ensemble with arbitrary applications when it can be avoided. A chroot separates a namespace; it does not separate CPU, disk, network, quorum, or failure domains. A heavy or misbehaving application can slow ZooKeeper or trigger timeouts; dependent brokers may lose sessions at once, partitions can go offline, and the controller can come under additional stress. For an older ZooKeeper-based cluster, isolate noisy workloads and watch latency/timeouts together with broker state. This advice is for Kafka before 4.0: Kafka 4.0 and later run only KRaft, so do not create a ZooKeeper ensemble for a new cluster. See the historical architecture discussion in the [KRaft note](/en/notes/messaging/kafka-kraft-metadata-and-controller/).

## 3. Choose a deployment method for the question you want to answer

Three approaches are common for learning: download the distribution and use its official scripts, run the Docker image, or use a managed Kafka service. The distribution makes each step and configuration file visible. Docker makes it quick to create a test environment, but adds a layer involving ports, volumes, and the address advertised by the container. A managed service reduces the work of operating brokers, while requiring us to understand its limits, price, access controls, and implementation of Kafka features.

Choose based on the question. Use the distribution to understand configuration files. Use local Docker to check that an application can produce and consume records. To evaluate availability and capacity, use a multi-node environment whose topology resembles the target environment; changing the installation method does not turn one broker into a fault-tolerant cluster.

## 4. The current quickstart creates a learning cluster

The Kafka 4.4 quickstart provides two ways to start the service: download the distribution or use the official JVM Docker image. The distribution generates a UUID, formats a data directory in standalone mode, and starts the server. The Docker example in the guide uses `apache/kafka:4.4.0` and publishes port `9092`.

This is a version-specific example for understanding the sequence, not advice to always use `latest` or this image in production. For a lab, choose an explicit version, record the broker and client versions, and keep them fixed throughout the exercise. Then, if the result changes, we can distinguish a workload change from a software change.

## 5. First data-flow exercise: create, write, and read

After the broker starts, the quickstart uses `kafka-topics.sh` to create a topic, `kafka-console-producer.sh` to send records, and `kafka-console-consumer.sh --from-beginning` to read them. We can open the producer and consumer in two terminals, send two lines of text, and watch the consumer receive them.

```bash
bin/kafka-topics.sh --create \
  --topic quickstart-events \
  --bootstrap-server localhost:9092

bin/kafka-console-producer.sh \
  --topic quickstart-events \
  --bootstrap-server localhost:9092

bin/kafka-console-consumer.sh \
  --topic quickstart-events \
  --from-beginning \
  --bootstrap-server localhost:9092
```

The result confirms basic connectivity, topic creation in the lab, record production, and reading. It does not check clients on another machine, production authentication, survival after disk loss, recovery, partition balancing, or maximum throughput. Separating what we observed from what we have not tried is the first step toward evidence-based operations.

## 6. Cluster IDs and formatted data

KRaft needs a cluster ID so nodes can identify which cluster they belong to. `kafka-storage.sh format` writes identity information into log directories. Formatting is part of initializing storage; it is not a cleanup operation to run every time the broker starts.

In a disposable lab, we can create a new cluster and discard the test data afterward. For a cluster with existing data, before formatting, deleting, or replacing `metadata.log.dir` or `log.dirs`, we must understand the metadata, cluster ID, and remaining replicas. Formatting the wrong directory can prevent a node from joining the intended cluster or destroy local data needed for recovery.

## 7. Windows, WSL, macOS, and Linux

Appendix A of the book shows why installation depends on the operating system: Java must be available through `PATH` or `JAVA_HOME`; shell scripts, paths, execute permissions, and background processes differ between Unix and Windows. Figure A-1 shows how to set `JAVA_HOME` on Windows. The book also warns that paths containing spaces can be difficult for some command-line tools to handle.

The book presents WSL as a way to use a Linux-like command environment on Windows, and illustrates Homebrew or a manual install on macOS. These are snapshots of the software ecosystem at publication time. Today, the least confusing approach is to follow the quickstart for the chosen Kafka version and use an environment supported by those scripts or containers. With WSL or Docker, distinguish the host address from the container address; `localhost` in each place may refer to a different process.

Read the installation sequence as a chain of prerequisites: prepare a JDK, configure where Java is found, unpack or install Kafka, then start the processes it needs. The book's WSL example installs Java with `apt`; its native Windows path uses environment variables and `.bat` scripts. The Kafka 2.8 example also starts ZooKeeper separately before the broker, and the Windows scripts run in the foreground, so each process needs its own terminal. This describes the Kafka 2.8 process model; it is not a command sequence for a new Kafka cluster.

On macOS, Homebrew reduces the work of installing dependencies and places commands, configuration, and data in package-manager-managed locations. A manual install gives more control over versions and directories, but makes you responsible for the JDK, `JAVA_HOME`, the extracted path, and invoking the scripts. The `/usr/local` paths and Homebrew layout in the book are not constants: the prefix depends on the machine and installation method. When debugging, find where the binaries, config, and data actually live instead of guessing from an older example.

Choose an environment based on what you need to inspect: WSL helps exercise Linux-like commands and behavior; native Java is useful when you need to see Windows-specific differences; Homebrew is convenient for a macOS lab; a manual install makes the archive and paths explicit. Either way, a broker that starts only proves that installation and startup worked; it does not prove production configuration or recovery capability.

## 8. Java is part of the compatibility matrix

Kafka brokers run on the JVM, so the JDK affects startup, security, performance, and support for a Kafka release. Do not infer that “Java is installed” means “this Kafka version runs with this Java version.” Check the supported Java versions and the server/client compatibility matrix.

In the current Kafka 4.4 documentation, Java 17, 21, and 25 are fully supported; Java 11 is supported only for selected modules, including clients and Streams. The Java version page recommends the newest LTS release and the latest security patch. Heap size, garbage collector, and JVM flags from the book or a particular cluster are context-specific choices, not formulas to paste into every machine.

Appendix A uses Java 16 with Kafka 2.8.0 as its example. Do not turn that example's `JAVA_HOME` into a current default; match the JDK to the support matrix for the Kafka release you will run.

## 9. Moving from a lab to operations changes the requirements

Development usually prioritizes a quick startup, disposable data, few nodes, and visible steps. Production must answer more questions: who may connect; where data is placed; what happens after a broker, disk, zone, or controller fails; who receives alerts; how long recovery takes; and whether an upgrade is compatible with clients.

Do not change a lab configuration file and call the result production. Deployment topology, failure domains, identity, TLS/SASL/ACLs, backup and restore, monitoring, and upgrade procedures belong in the operational design. The notes on [KRaft controllers](/en/notes/messaging/kafka-kraft-metadata-and-controller/), [replication](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/), and [event processing](/en/notes/messaging/message-delivery-ordering-and-processing/) explain the guarantees those choices must protect.

## 10. Recognize the settings that describe each node

In Kafka 4.4, essential settings include `node.id`, `log.dirs`, `process.roles`, `controller.quorum.bootstrap.servers`, and `controller.listener.names`. They identify a node, locate record logs, say whether a process runs as a broker or controller, provide initial addresses for discovering the quorum, and define the listener used for controller traffic.

A configuration should be read as a set of relationships, not a list of unrelated names. `node.id` must be unique within the cluster; the role must match the node’s purpose; brokers and controllers need to reach the appropriate listeners; and storage directories must exist and have enough capacity. The note on [KRaft, metadata, and the controller](/en/notes/messaging/kafka-kraft-metadata-and-controller/) explains controller and quorum behavior in more depth.

The book uses `broker.id` to assign each broker a unique integer and suggests choosing a number that is easy to associate with its hostname. A host-related number can help an operator look up a node, but Kafka requires a unique ID in the cluster; it does not require that the number encode the hostname. For KRaft in Kafka 4.4, the broker reference marks `broker.id` as deprecated and directs users to `node.id`. Read the book’s value as a setting for that release, then check the property used by the version you run.

## 11. `listeners` and `advertised.listeners` answer different questions

`listeners` says which addresses and ports a broker binds to for incoming connections. `advertised.listeners` says which addresses the broker publishes for clients and other brokers to use after receiving metadata. The bind address may be an internal machine address, while the advertised address must be routable from the relevant client.

The book explains why the earlier single-value `port` setting gave way to a listener list: each listener has a name and a URI of the form `<protocol>://<host>:<port>`. If a listener name is not one of the built-in security protocols, the broker needs `listener.security.protocol.map` to map the name to a security protocol. The book’s example helps identify the structure; it is not a complete listener design for a host, container, and external client. In current Kafka, read it alongside `listeners`, `advertised.listeners`, and the broker/controller listeners required by the topology.

This explains a common symptom: “the client connects to the bootstrap broker, then times out.” The bootstrap address only gets the client started; the client also receives metadata containing the addresses of brokers it must contact next. Kafka does not allow advertising the `0.0.0.0` meta-address. With Docker, cloud networking, NAT, or multiple networks, check the route from each type of client rather than only checking whether a port is published ([broker configurations](https://kafka.apache.org/44/configuration/broker-configs/)).

## 12. Separate configuration by where it applies

A value may be a broker setting, a cluster-wide default, a per-broker override, or a topic/client override. Choosing the wrong scope can make a change affect more workloads than intended. For example, a broker’s default retention is not the same as a topic’s `retention.ms`; a topic’s `max.message.bytes` is also not the only limit on the record path.

Before changing a setting, record where it is defined, whether it applies to a node, the cluster, a topic, or a client, which nodes need a restart, and what makes the change take effect. The Kafka 4.4 configuration reference lists `read-only`, `per-broker`, and `cluster-wide` update modes; only some settings can change while the cluster is running.

## 13. Precedence between dynamic and static configuration

Kafka 4.4 describes the precedence order as a per-broker dynamic override, a dynamic cluster-wide default, the static setting in `server.properties`, and finally the Kafka default. So if editing a file appears to have no effect, it does not necessarily mean the file was ignored; a higher-precedence override may be taking effect.

Inspect the effective configuration before drawing a conclusion. The current documentation shows `kafka-configs.sh --describe` for a broker and a cluster default, along with commands to add or remove an override. Removing an override allows the applicable static or default value to take effect again. A dynamic change can still affect the entire cluster; “no restart required” does not mean “no risk.”

## 14. Relate general broker settings to their assumptions

The book groups broker settings around separate questions: which node is running, which port clients use, where log segments live, how many threads the broker needs to start and recover logs, and which administrative behaviors happen automatically. Learning each responsibility makes it easier to predict a setting’s scope than copying an entire `server.properties` file.

`log.dirs` is a list of local directories containing logs; if it is omitted, Kafka uses `log.dir`. A partition lives in one directory at a time. The book describes placing a new partition in the directory with the fewest partitions, not the most free bytes. Therefore, a balanced partition count does not prove balanced capacity or disk speed; section 20 explains how to inspect each device and its actual load.

`num.recovery.threads.per.data.dir` limits the threads used for log recovery during startup and flushing at broker shutdown. After an unclean stop, Kafka must check log state before using it; at shutdown, log files also need to close cleanly. The book’s example sets eight threads per data directory: with three directories, that is 24 threads in total. This multiplication explains the setting’s scope; it is not a recommendation. The book gives one thread per directory as the default in its publication era; Kafka 4.4 documents a default of two threads per directory, so check the release instead of copying the old number.

Three other switches visibly change cluster behavior. `auto.create.topics.enable` lets the broker create a topic when a client requests one that does not exist; this is convenient in a lab but can turn a typo into a new topic. If topology must be reviewed first, create topics explicitly and consider disabling auto-creation. `auto.leader.rebalance.enable` lets the broker periodically check leader distribution and move leaders back to preferred replicas when imbalance exceeds the threshold; it balances leader roles, not replica placement or data. `delete.topic.enable=false` makes the broker reject topic deletion requests; this is one guardrail, not a replacement for authorization, a deletion approval process, or retention planning. Read each property’s default and update mode in [Kafka 4.4 broker configuration](https://kafka.apache.org/44/configuration/broker-configs/).

Kafka 4.4 distinguishes read-only settings from those that can change while running. Do not copy thread counts, heap sizes, flush intervals, or network buffers from a machine in the book to a different system. First measure the workload and observe the bottleneck; then change one related group of settings and compare latency, throughput, errors, and resource use against a baseline.

## 15. Topic defaults determine how data is kept

The broker has baseline values for topics created without explicit topic settings. `num.partitions` is the default partition count per topic; `default.replication.factor` is the replication factor used by some topic-creation paths. Kafka 4.4 lists 1 as the default for both broker properties, but the effective value also depends on the topic-creation path and controller configuration. One replica does not provide broker-failure tolerance. These settings do not promise that every existing topic changes when a broker configuration changes; for important workloads, state the topology when creating the topic instead of relying on an implicit default.

The book presents `num.partitions` mainly for automatically created topics. Too few partitions limit producer/consumer parallelism; too many increase metadata, files, I/O, and background work. Kafka allows a topic’s partition count to increase but not decrease. If the partitioner chooses a partition by hashing a key, increasing the count can send the same key to a different partition; old records do not move automatically, so per-key ordering can become split across two logs. Choose the count from throughput and ordering needs before expansion, then check consumer-group effects in [Kafka 4.4 basic operations](https://kafka.apache.org/44/operations/basic-kafka-operations/).

Replication factor and `min.insync.replicas` are related but answer different questions: replication factor says how many replicas are configured; `min.insync.replicas` sets the minimum ISR size for a producer using `acks=all`. Kafka 4.4 documents RF=3, min ISR=2, and `acks=all` as an example: writes are rejected when fewer than two replicas remain in the ISR; when all three replicas are in the ISR, all three must acknowledge for the `acks=all` write to succeed. Replication factor alone does not determine fault tolerance; consider the current ISR, `acks`, replica placement, and failure domains. See [Kafka replication, ISR, and acknowledgements](/en/notes/messaging/kafka-replication-isr-and-acknowledgements/) to connect this choice to actual failures.

The book suggests choosing an RF at least one replica above `min.insync.replicas`, leaving one copy beyond the write threshold; its “RF++” suggestion adds two replicas above that threshold to leave room for one planned maintenance event and one unexpected failure. For example, with min ISR 2, RF=4 is needed for two replicas beyond that threshold. This is a way to reason about headroom, not a guarantee against any two failures: replicas must occupy independent failure domains, the ISR must keep up with the leader, and `acks`, rack/zone placement, and the failure type all affect the outcome.

The book also notes that requiring more replicas to acknowledge can reduce efficiency because it adds work and broker-to-broker communication. Weigh durability against latency and throughput: a workload that can tolerate losing a small number of records in a rare failure may choose differently from one that cannot tolerate data loss. Do not assume a setting that suits one application is the right default for every topic.

Some per-topic properties in the book have since changed. Names such as `log.retention.hours.per.topic` belong to an older mechanism; today, topic-specific settings are changed through administrative tools, while broker settings provide defaults only when the topic has no override. Do not assume a value in `server.properties` has been applied to every topic.

The book also gives the broker default `log.retention.hours=168` and explains the precedence across units: `log.retention.ms` takes precedence over `log.retention.minutes`, which takes precedence over `log.retention.hours`. [Kafka 4.4 broker configuration](https://kafka.apache.org/44/configuration/broker-configs/) still documents this order; for clarity, set one unit instead of declaring several aliases at once. At topic scope, the current names are `retention.ms` and `retention.bytes`; do not confuse them with broker defaults or older per-topic names.

With the `delete` cleanup policy, Kafka can delete old segments when a time or size retention limit is reached. `retention.ms` describes the maximum age, while `retention.bytes` limits storage **per partition**. To estimate the total for a topic, multiply the per-partition limit by the partition count. It is not a byte limit for the whole topic.

Both limits can be configured; whichever condition is reached first can make an old segment eligible for cleanup. The book’s example sets one day and 1 GB: if a partition writes more than 1 GB that day, the byte limit may arrive before the one-day mark; if it writes less, the time limit may arrive first. The book therefore recommends choosing one limit for predictable behavior unless there is a deliberate reason to use both. Kafka 4.4 lists a seven-day default for topic `retention.ms` and no byte limit by default for `retention.bytes`; these are defaults, not a promise to retain each record until an exact instant.

A source callout explains that time retention uses the timestamp of a closed segment file. Moving partitions can make the file timestamp a poor proxy for record age and can retain data longer than expected. Treat this as a behavior to verify for the Kafka release and movement tool in use; reaching a threshold is not the same as deleting data at that exact moment. Kafka 4.4 also describes retention at segment-file granularity: `segment.bytes` limits size, while `segment.ms` can force an active segment to roll by time. Retention and segment rolling have different roles.

The broker also checks periodically for log segments that are eligible for deletion; [Kafka 4.4 broker configuration](https://kafka.apache.org/44/configuration/broker-configs/) sets `log.retention.check.interval.ms` to five minutes by default. So reaching a threshold makes a segment eligible for cleanup; it does not schedule an exact deletion time for a record. Allow for the delay from segment boundaries, the check schedule, and the broker’s actual activity.

Deletion happens at segment boundaries, so reaching a threshold does not mean one record is removed at that exact instant. `segment.bytes` and `segment.ms` determine when the log rolls; larger segments mean fewer files but less precise cleanup timing. With `compact`, the goal is different: retain the latest state by key. `delete,compact` combines both policies. Check [topic configuration 4.4](https://kafka.apache.org/44/configuration/topic-configs/) before relying on a default.

The `segment.bytes` and `segment.ms` thresholds can also close a segment when either is reached. Smaller segments allow cleanup in smaller groups but make the broker close and allocate files more often, reducing write efficiency; larger segments mean fewer files but less granular retention. The book gives an example of a topic writing 100 MB per day with a 1 GB segment: it takes about ten days to fill one segment; if that closed segment then needs another seven days to age out, data may remain on disk for nearly 17 days. This illustrates the size-roll assumption in the example. Do not transfer the result unchanged to Kafka 4.4: `segment.ms` defaults to seven days and can roll a low-volume active segment earlier; check both effective settings and the release’s retention-check cadence.

Segments also provide the starting point when a client looks up an offset by timestamp. The book describes Kafka locating the segment whose time range fits and returning the offset at that segment’s beginning; the consumer then reads forward to find the record it needs. Segment size and roll cadence can therefore affect how coarse that starting point is and how much data may need scanning, but they do not turn a timestamp into an exact per-record offset. This is the book’s version-specific description; check the current API and client behavior before relying on a particular precision or lookup cost.

If many low-volume partitions roll on the same time boundary, their files can close around the same time and create a burst of disk work. `segment.ms` therefore affects more than data age: measure the I/O impact of time-based rolling, especially on brokers with many quiet partitions.

## 16. A record must fit through several size limits

When an application starts sending larger payloads, a “message too large” error may come from the producer, broker, topic, or consumer. Producer `max.request.size` limits a request or batch sent by the client; broker `message.max.bytes` and topic `max.message.bytes` limit the batch the broker accepts; consumers have `max.partition.fetch.bytes` and `fetch.max.bytes` to control fetch sizes.

These limits are related, but they are not the same setting or necessarily applied to the same representation. Check payload size after serialization and compression, batch overhead, client version, and how the consumer processes a large batch. Kafka has an exception for the first batch in a fetch so the consumer can make progress, so a fetch limit should not be understood as a simple payload cut-off. The Kafka 4.4 producer and consumer references describe each side ([producer configs](https://kafka.apache.org/44/configuration/producer-configs/), [consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)).

The book also points out the cost of raising these limits: larger requests keep the threads handling connections and requests busy for longer, and they produce larger disk writes. The broker limit applies to a record batch after compression; producer `max.request.size` also effectively limits an uncompressed batch. Coordinate producer, broker/topic, consumer, and replica-fetch limits (`replica.fetch.max.bytes`) rather than increasing only one side. Before raising the cap, measure real batches, CPU, network, and disk I/O; large records can also increase egress and processing time for every consumer.

## 17. Start capacity planning with the workload

Before choosing machines, describe the workload: average and maximum record size; records per second; how traffic grows during the day; number of producers and consumers; how much data each independent consumer reads; how long data must be kept; replication factor; and whether partition growth is expected.

Measure traffic at the right layer. If write rate measures payload before compression, the disk may receive fewer bytes after compression; if it measures compressed bytes, do not multiply by the compression ratio again. The example below defines traffic as the **MiB/s actually written to the log for one replica**, after serialization and compression. That assumption matters to the calculation.

When starting to choose machines, the book groups possible performance bottlenecks into disk capacity and throughput, memory, networking, CPU, and the metadata a broker must manage. Kafka has no single required hardware layout for every workload; first identify which limits matter, then match the machines to the budget and growth plan.

## 18. Partitions enable parallelism and add costs

A partition log resides entirely on one broker at a time; replicas may reside on other brokers. More partitions can divide producer and consumer work, but each partition also adds metadata, segments, indexes, files, and background work. Increasing partition count does not make one partition faster; it increases the maximum parallelism available when the application and key distribution can use it.

Choose the count based on required parallelism, traffic each partition can handle, per-key ordering, resource limits, and the expansion plan. The book illustrates an estimate with a target topic read rate of 1 GB/s and an assumed 50 MB/s per consumer per partition: the division gives roughly 20 partitions. This is arithmetic, not a guarantee; actual consumer throughput must be measured with the real database, CPU, network, and application logic. Consider write throughput, broker resources, network, IOPS, and partitions per node as well, not only the target read rate divided by a benchmark number.

When better measurements are not available, the book shares an experience-based heuristic: keeping the retained data on each partition below roughly 6 GB per day often gives satisfactory results. It is an author’s rule of thumb, not a Kafka limit or a current sizing formula. It complements the throughput estimate above. The book also advises starting at a reasonable size and expanding when measurements show a need; every partition adds metadata, memory, and coordination work, so starting too large can add operational cost before it provides useful throughput.

Increasing the count can change a key’s hash-to-partition mapping; Kafka does not redistribute all old records automatically. Clients must also receive new metadata, and a consumer group must discover the new partitions. Kafka 4.4 documents another risk with consumers using `auto.offset.reset=latest`: a record can be written to a new partition before the consumer discovers that partition. Internal topics such as `__consumer_offsets` are managed by Kafka; do not increase their partition counts manually. Plan partitions early, and if expansion is necessary, read the full consequences and handling guidance in [Kafka 4.4 basic operations](https://kafka.apache.org/44/operations/basic-kafka-operations/).



The book records two partition-replica figures: an earlier recommendation of roughly 4,000 replicas per broker and 200,000 per cluster, followed by a publication-era figure of up to about 14,000 per broker and 1 million per cluster in a well-configured environment. These are experience-based figures from the book’s release period, not protocol limits or guarantees for current Kafka. Every replica adds metadata and background work; check memory, controller load, startup and recovery time, request queues, and load during broker failure on the version and topology you actually run.

## 19. Choose broker count from capacity and failure domains

Brokers must have enough capacity to store replicas, serve requests, receive replication traffic, and retain headroom while a node is under maintenance or has failed. Replication factor 3 needs at least three brokers on which each partition’s replicas can be placed separately; having exactly three brokers does not prove the cluster can survive every failure. We must also consider how replicas span racks or zones and what load remains on the surviving brokers.

Multiple brokers address two different needs: distributing load across machines and keeping a copy elsewhere when one system fails. Replication can also let operators maintain a broker while clients continue, provided replica count, ISR, placement, and headroom meet the failure policy. The presence of replicas does not make every maintenance operation transparent; the guarantee still depends on topology and acknowledgement settings.



Figure 2-2 shows producers writing to partitions placed across three brokers and a consumer reading those partitions. It illustrates how work is spread across brokers; it does not draw replica copies, so this figure alone does not demonstrate replication or fault tolerance.

The book gives a simple lower-bound calculation: to retain 10 TB when each broker can store 2 TB requires at least five brokers before replication. With replication factor 2, the log copies nearly double, so the capacity arithmetic calls for about ten brokers. This is only a nominal-capacity floor: subtract space reserved for headroom and account for uneven load, recovery/reassignment, and failure domains. Then check separately whether those brokers can serve request, network, and I/O demand.

## 20. Disks: distinguish capacity from speed

Capacity answers “how long can the data be kept before the disk fills?” Throughput and latency answer “can reads and writes keep up with the load?” A large but slow disk can still increase produce latency. A fast but undersized disk can still run out before the retention target.

Kafka writes sequentially to log segments, but total I/O also includes replica fetches, consumer fetches, indexes, recovery, compaction, reassignment, and operating-system activity. Multiple data directories may increase bandwidth, but a partition usually resides in one directory; uneven placement can make one disk hotter than the others. Measure each device and observe request latency, queue depth, throughput, and disk utilization under the intended workload.

When a producer waits for a broker acknowledgement, the broker’s append/write path contributes to the latency the application observes; what the acknowledgement proves still depends on `acks` and ISR state, and does not automatically prove that data passed every device-flush layer. The book identifies SSDs as helpful when access time matters and for brokers serving a very large number of clients. Treat that as a source-era observation about workload and hardware, then benchmark the current system.

The book contrasts HDDs and SSDs by two different strengths: SSDs usually have lower seek/access times and suit workloads that need performance, while HDDs generally cost less per unit of capacity and can suit workloads that store a great deal of data with less frequent access. More HDDs, more data directories, or RAID can increase throughput, but the result also depends on drive type, controller, interface, and partition placement. The book’s benchmark observations describe hardware from its publication period; choose devices by measuring the current workload, not by copying a fixed number.

## 21. Estimate log capacity from retention

If a topic writes `R` bytes per second for **one replica**, keeps data for `T` seconds, has `P` partitions, and replication factor `F`, a first estimate is:

```text
primary log bytes = R × T
bytes per partition per replica ≈ (R × T) / P
cluster bytes across replicas ≈ R × T × F
```

Then add room for segments and indexes, traffic variation, imbalance, recovery/reassignment, and free space that should remain unused. The safety factor is an operational decision to make explicit; multiplying by the replication factor only counts log copies. It does not give the cluster automatic capacity headroom.

This estimate uses average traffic. If peaks last longer, calculate against the age of the data rather than an attractive average on a dashboard. For several topics, calculate each one using its own retention, partition count, and replication factor, then add the results. Do not assume that every topic has the same record size, growth, or cleanup policy.

The book gives a simple example: if one broker receives 1 TB of log data per day and must retain seven days, the log segments alone need at least 7 TB of usable space. It then adds at least 10% for other files and further room for traffic variation or growth. Keep the example’s scope clear: if 1 TB/day is the log data actually stored on that broker, the multiplication estimates that broker’s need; if it is the cluster’s ingress rate, allocate partitions and replicas across brokers first. Do not multiply by the replication factor twice when the input rate already counts the stored copies.

## 22. Retention is recovery time for a consumer

Retention is not only a disk-cost decision. It determines how long a slow or stopped consumer can be away and still return to the history in the log. If a consumer may be stopped for 24 hours and needs another 8 hours to process its backlog, retention must cover the outage and catch-up time, with room for peak traffic and operational variation.

A consumer can catch up only if its recovery processing rate is greater than the rate at which new records arrive. If the source continuously writes 10 MB/s and the recovering consumer processes only 10 MB/s, the backlog never shrinks. Kafka does not keep segments indefinitely just because a group is behind. Tie retention to recovery objectives and measured processing speed, rather than choosing it only from a default number of days.

## 23. Capacity example: from 2 MiB/s to 5 MiB/s

Assume a topic writes an average of 2 MiB/s after compression, retains data for 48 hours, has 6 partitions, and uses replication factor 3. Before adding margin:

```text
48 hours = 172,800 seconds
primary data = 2 × 172,800 = 345,600 MiB = 337.5 GiB
per partition, per replica ≈ 337.5 / 6 = 56.25 GiB
cluster bytes across 3 replicas ≈ 337.5 × 3 = 1,012.5 GiB
```

If we assume 30% operational headroom, the rough plan is 1,316 GiB, or about 1.29 TiB across the cluster. With three evenly loaded brokers, each broker is expected to hold about 439 GiB for this workload after the same allowance. The 30% is an assumption in this exercise, not a Kafka guarantee or a universal safety threshold.

Now change one condition: traffic rises from 2 to 5 MiB/s while retention, partitions, and replication stay the same. Storage grows by `5/2 = 2.5`: about 843.75 GiB of primary log, about 2,531 GiB across three copies, and roughly 3,290 GiB, or 3.21 TiB, with the same 30% allowance. Each broker in the balanced model needs about 1.07 TiB for this topic. If traffic is uneven or segment cleanup is delayed, the hottest broker may need more than the average.

## 24. Byte retention applies to each partition

In the 5 MiB/s, 6-partition example, an even distribution means each partition writes about 0.833 MiB/s. Over 48 hours, each copy of one partition reaches about 140.6 GiB. This is the starting point for inferring a per-partition `retention.bytes` limit if we want a size cap; do not put the full 843.75 GiB into each partition’s limit.

The book makes the scope concrete another way: a 1 GB limit per partition multiplied by eight partitions gives a theoretical 8 GB limit for one copy of the topic. If the partition count increases while the per-partition limit stays fixed, aggregate byte retention increases too. To estimate total cluster storage, continue by multiplying by the actual replica count; when choosing a per-partition limit, account for uneven traffic instead of assuming all partitions are equal.

However, `retention.ms` and `retention.bytes` are thresholds that make old segments eligible for deletion under the cleanup policy. They do not guarantee that an exact number of records is retained until the exact millisecond. The active segment, segment size, cleanup timing, and uneven traffic make observed usage vary. Compare the estimate with partition `Size`, segment count, the percentage of the retention limit, and actual disk usage.

## 25. The network carries ingress, replicas, and egress

Producers send data to the broker leading each partition. With replication factor 3, each record must also be sent to two follower replicas; so raw replication traffic across the cluster can approach `ingress × (F - 1)`, before protocol overhead and compression effects. Consumers add broker-to-client traffic; multiple independent consumer groups can read the same record and increase egress substantially.



The book illustrates why a producer writing 1 MB/s does not mean the broker only needs to carry 1 MB/s: each independent consumer group can read the full stream and add egress; broker replication and mirroring to another cluster also use the network. Consumers in one group normally divide partitions, while independent groups can each read the same data. Estimate traffic from independent read streams rather than multiplying by every consumer process. Measure peak load and traffic between racks or zones; a nearly saturated NIC can make replicas fall behind and keep the cluster in a vulnerable state for longer.

The book recommends 10 Gb/s NICs and warns that 1 Gb/s interfaces saturate easily. That hardware recommendation belongs to the book’s publication era; it is not a current minimum. Calculate ingress, replication, each consumer stream, mirroring, TLS/protocol overhead, and recovery traffic, then benchmark the actual NIC and network path.

Another book example starts with a broker NIC already using 80% of its capacity at peak, then adds two consumers that need to read at that peak. The question is whether ingress, replication, and egress together still fit the network path; another broker helps only when partitions/leaders and traffic can actually be spread to it. This is a warning to count consumer traffic, not a rule that adding one broker always doubles capacity.

## 26. Compression changes CPU, network, and disk together

If the producer compresses a record batch before sending it, the broker can keep the original codec (`compression.type=producer`) or use a selected topic or broker policy. A good compression ratio reduces network bytes and log size, but encoding and decoding consume CPU. Data that is already difficult to compress may gain little while still spending CPU time.



The book explains broker CPU cost through the path of a compressed batch: the broker decompresses it to validate the batch and assign offsets, then writes the batch in compressed form. Kafka 4.4 documentation also says the broker decompresses a batch for validation before storing a compressed batch; the current format uses a batch-level CRC. The key point is that compression saves bytes but does not eliminate CPU work, and the log is not necessarily stored as uncompressed records. Exact work depends on the codec, topic/broker compression policy, and release; do not assume every batch always changes codecs and is recompressed through one fixed path.

## 27. Memory: JVM heap is not Kafka’s entire cache

Kafka uses the operating system’s page cache for recently written and frequently read log files. So RAM is not only Java heap: the operating system, page cache, request buffers, client connections, compaction, and neighboring processes all use memory.

The book suggests a rough estimate based on write throughput multiplied by the number of seconds to buffer, but this only illustrates part of the need. It does not replace measuring page cache, active working set, garbage collection, request queues, and operating-system behavior under load. An oversized JVM heap can also change garbage-collection behavior; “give it more RAM” does not automatically make Kafka faster.

The mechanism matters because a caught-up consumer often reads near the end of a partition, where recent records may still be in the operating system’s page cache and can be served faster than rereading them from disk. The book gives a source-era example of a broker processing 150,000 messages per second at 200 Mb/s with a 5 GB heap; the remaining RAM can serve the page cache. Do not use those numbers to size a current broker, but they show why the JVM heap should not consume all available RAM. If Kafka shares a host with an application that has a large working set, the processes compete for page cache and consumers may need more disk reads; measure before co-locating them.

## 28. CPU and garbage collection depend on workload shape

CPU handles requests, serialization/conversion, TLS, compression, replication, compaction, and many connections. Small payloads at a high record rate can create a different overhead from large payloads at the same bytes per second. Partition count, request frequency, key skew, and consumer patterns also change load.



The book notes that CPU may not be the first bottleneck in a smaller cluster, but many client connections and requests can change that. Track client and consumer-group counts alongside CPU, request queues, network processors, batch rate, and latency; bytes per second alone do not capture the processing cost of small records or frequent requests.

The broker also runs on the JVM, so garbage collection (GC) matters. G1 divides the heap into regions, collects young regions in short pauses, and can mark and reclaim selected old regions with concurrent work. It balances pause-time goals against throughput; it does not promise that every pause will stay below a target. Concurrent GC work still consumes CPU that the broker needs for requests, compression, and replication.

The book describes a 64 GiB host with a 5 GiB heap, equal `-Xms` and `-Xmx`, G1, `-XX:MaxGCPauseMillis=20`, and `-XX:InitiatingHeapOccupancyPercent=35`. The command immediately afterward instead sets `-Xms6g -Xmx6g`, so the prose and sample command disagree about heap size. Keep this as a source inconsistency rather than choosing one value to apply elsewhere. The sample begins with `-server` and also includes `-XX:MetaspaceSize=96m`, `-XX:G1HeapRegionSize=16M`, `-XX:MinMetaspaceFreeRatio=50`, `-XX:MaxMetaspaceFreeRatio=80`, and `-XX:+ExplicitGCInvokesConcurrent`. These control the initial metaspace-management threshold, G1 region size, free-metaspace ratios after collection, and handling of explicit GC requests; details can vary by JVM.

`MaxGCPauseMillis` is a soft goal, not a hard limit. `InitiatingHeapOccupancyPercent` is the starting threshold for concurrent marking; newer JVMs may adapt that threshold after observing the workload. A lower pause target can make GC run more often or reclaim less per cycle, trading throughput for latency. Setting `-Xms` equal to `-Xmx` keeps heap sizing more predictable, but the rest of RAM must still cover the page cache, metaspace, direct buffers, thread stacks, and the operating system.

Treat these numbers as an example to understand, not a configuration recipe. The Kafka 4.4 Java guide also publishes a reference G1 argument set with a 6 GiB heap and describes it as an operating example, not a guarantee for every cluster. Before tuning, record GC pause p95/p99, young/mixed/full GC frequency, post-collection heap occupancy, allocation rate, CPU, and produce/fetch latency. Then change one variable at a time in a test environment and compare latency with throughput. See the [JDK 25 G1 guide](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html) and [Kafka 4.4 Java guidance](https://kafka.apache.org/44/operations/java-version/).

## 29. Measure operating-system and kernel limits

Kafka opens files for segments and connections and maps indexes into memory. As partitions, segments, and connections grow, operating-system file-descriptor and memory-mapping limits may be reached before CPU or disk capacity. Kafka 4.4 lists 100,000 file descriptors as a starting point to consider, not a value sufficient for every broker. A Kafka segment has two index files that are mapped into memory; one segment per partition therefore needs at least about two map areas, while a real partition usually has multiple segments. For example, 50,000 partitions × two index mappings is already about 100,000 areas before accounting for other segments, libraries, and connections. Calculate from the cluster’s actual partition, segment, and connection counts, then monitor `vm.max_map_count`; current Linux kernel docs list its default as 65,530.

The current Hardware and OS page still contains descriptions of kernels, tools, and benchmark numbers from older environments, such as `pdflush` and old Linux defaults. We use it to identify resource categories to inspect, not to copy settings or tuning commands without checking the kernel, filesystem, and distribution in use.

The book says Linux often adjusts virtual memory automatically; tune only when the Kafka workload and measurements justify it, and follow the distribution’s guidance. It says swap is optional: omitting it can avoid paging memory to disk, while keeping it can provide a buffer before the operating system kills a process for running out of memory. Frequent swapping still harms latency and page-cache availability. Two examples are `vm.swappiness=1` to reduce swapping that competes with the page cache, and `vm.dirty_background_ratio=5` instead of the default 10 to start background writeback sooner. These are recommendations from the book’s publication environment, not defaults to copy to current machines.

Current kernel documentation defines `swappiness` as the relative I/O cost of swap versus filesystem paging, from 0 to 200; the right value depends on the workload. A value of `0` delays initiating swap until free/file-backed pages fall below the high watermark, so it does not mean swap is disabled. For dirty pages, `dirty_background_ratio` is the percentage of available memory at which background flusher threads start writing; `dirty_background_bytes` sets the threshold in bytes, and the two are mutually exclusive. `dirty_ratio` is the higher threshold at which the process generating writes must perform writeback itself. The book gives 60–80 as a range to consider for `dirty_ratio`; a higher value allows a larger burst to accumulate but can also make the writing process hit a long synchronous I/O episode. The threshold is based on available memory, not simply a percentage of all installed RAM. The kernel also provides `dirty_bytes` and `dirty_background_bytes`; use only one setting from each ratio/bytes pair at a time.

The book also recommends `vm.overcommit_memory=0`. In current Linux, mode `0` uses a heuristic to decide whether to accept virtual-memory commitments; mode `1` allows broader overcommit, while mode `2` applies stricter accounting. This is allocation accounting: it does not reserve physical RAM for Kafka or guarantee that a process will avoid memory pressure. Before changing it, account for JVM heap, direct memory, page cache, application allocation patterns, and container limits.

The book gives additional network settings from its publication era: 128 KiB default socket buffers, a 2 MiB cap, TCP `rmem`/`wmem` triples of `4096 65536 2048000`, TCP window scaling enabled, `tcp_max_syn_backlog` above 1024, and `netdev_max_backlog` above 1000 for bursts. The goal is to let TCP hold enough data for paths with a large bandwidth-delay product and to let the kernel absorb bursts of incoming packets; larger buffers can also consume more memory when many sockets are active. Current Linux supports TCP receive-buffer autotuning; `tcp_rmem`/`tcp_wmem` interact with `net.core.rmem_max`/`wmem_max`, and an application setting a buffer through `setsockopt` can change autotuning behavior. These book values are not current Linux defaults. First measure RTT, throughput, retransmissions, socket memory, packet drops, and queue pressure; raise limits only when the measurements show a bottleneck. See the kernel’s [VM sysctl](https://docs.kernel.org/admin-guide/sysctl/vm.html) and [IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html) documentation.

## 30. Default flushing and replication protect different failure boundaries

Kafka writes data through the filesystem; the operating system may hold written pages in the page cache before sending them to the device. `fsync` asks for confirmation that data has been flushed according to the storage semantics, but calling it too often can affect latency and throughput. Replication protects against some node or disk failures by keeping copies elsewhere, so local flushing and replication address different failure boundaries.

Do not infer either “there are replicas, so persistence does not matter” or “we call `fsync`, so we do not need replicas.” Outcomes depend on `acks`, the ISR, leader policy, disks, controller cache, power-loss behavior, and the failure model. The book explains flush trade-offs; before applying a particular setting, check the current broker configuration and the workload’s durability policy.

## 31. Disk layout, filesystem behavior, and RAID create different trade-offs

Kafka can use multiple `log.dirs`, but a partition is placed entirely in one data directory. Multiple disks help only when throughput and replica placement are reasonable across them. One hot partition can keep one directory overloaded while other disks remain idle.

RAID can change balancing and failure behavior, but may also add overhead, reduce usable capacity, or make rebuilds consume I/O. Kafka replication and RAID are not two names for the same feature: replication copies a partition across a cluster, while RAID manages devices inside a machine. Choose based on latency tests, failure handling, and the system’s recovery plan.

Filesystems also affect writeback and metadata behavior. The book compares XFS and Ext4 in the Kafka workloads from its publication era: XFS often delivered good throughput with little tuning, while Ext4 could benefit from a longer `commit` interval to flush metadata less often. This workload-specific result does not establish that XFS is always faster or that Ext4 is always less safe. Both filesystems use delayed block allocation; delaying allocation can combine writes and improve placement, but dirty data that has not reached storage through `fsync` can still be lost on power failure.

With Ext4, the default `data=ordered` mode writes related data before committing metadata to the journal; the journal primarily protects metadata consistency, not a copy of the Kafka log. The `commit=` option limits the maximum age of a metadata transaction (5 seconds by default in the kernel docs), but increasing it does not replace `fsync` and can lengthen the metadata-loss window. Do not copy the book’s suggestion to set it above 5 seconds without considering durability, devices, and crash behavior. XFS also uses delayed allocation and has its own options such as `allocsize`; `largeio` reports a larger I/O block size only for certain stripe/allocsize configurations, so it is not a general speed switch. Check the kernel’s filesystem docs and benchmark the actual devices, mount options, write pattern, and Kafka workload.

The book recommends mounting with `noatime` because Kafka does not need to know when a segment was read and access-time updates can add metadata writes. Current Linux commonly uses `relatime`, which already reduces atime updates; `noatime` disables them entirely and may affect other tools that rely on access timestamps. Measure the effect before changing a mount option. See the kernel documentation for [Ext4](https://docs.kernel.org/admin-guide/ext4.html), [XFS](https://docs.kernel.org/admin-guide/xfs.html), and [Linux atime behavior](https://docs.kernel.org/filesystems/path-lookup.html).

## 32. Place brokers across racks, zones, and independent infrastructure

If every replica for a partition is in one rack, a power or switch failure can take them all down. Kafka can use rack information to place replicas in separate failure domains, but setting a rack label does not create another zone or guarantee that a replication factor can be met.

Map each broker to its machine, rack, and zone, then inspect actual partition placement. Kafka 4.4 says rack constraints are honored when a topic is created or modified, or when replicas are redistributed; setting `broker.rack` does not move replicas that are already in the wrong locations. Inspect the current assignment and deliberately reassign replicas when needed. A partition can span at most `min(number of racks, replication factor)` racks, and a rack label matters only when it reflects a real physical failure domain.

The book also calls out power and networking: brokers in different racks can still fail together if they share a power circuit or switch. Dual power feeds on separate circuits, redundant switches, two network paths, and bonded interfaces reduce some single points of failure only when those paths are truly independent. Record which brokers share racks, circuits, switches, and uplinks, then verify that the cluster has enough capacity when one domain is unavailable. A balancing tool may help preserve rack awareness after the topology changes, but it cannot create independent infrastructure. Controller voters also have failure-domain requirements distinct from data replicas; revisit the KRaft note so the two quorums are not conflated.

## 33. Cloud and managed services shift operational work

Chapter 2 uses Azure and AWS examples to show that Kafka depends on CPU, memory, network, and disks supplied by the infrastructure. In the cloud, account for machine sizes, instance network limits, volume type, quotas, cross-zone latency, egress charges, and storage costs. Product names and instance types in the book may have changed.

A managed service takes on some installation, upgrade, monitoring, or backup work; it does not remove the need to choose partitions, retention, payload size, quotas, and failure policy. Before choosing one, compare guarantees, Kafka version, configuration limits, data regions, access controls, backup, SLA, migration path, and total cost. Do not treat the provider table in the appendix as a current product list.

The Azure and AWS examples show two decisions that can be separated: how much data must be retained and the producer performance required, especially write latency. Faster SSDs may suit a latency-sensitive workload; larger or cheaper volumes may suit one that accepts higher latency. VM families, volume types, and SLAs in the book belong to its publication era. Check current cloud documentation and include quotas, instance network limits, storage and egress costs, and broker recovery in the comparison.

The book’s Azure example separates the VM from disk choice: start with retained-data capacity, then consider producer latency. It names Premium SSD or Ultra SSD for latency-sensitive I/O, and Managed Disks and Blob Storage for other needs. The book also recommends placing nodes in an availability set and warns that data on ephemeral disks can be lost when a VM moves. Families such as Standard D16s v3 and D64s v4, product names, and SLA claims are examples from the book’s publication period, not current selections.

The AWS example contrasts instances with local SSDs and EBS: local SSD can offer better throughput/latency but limits retained data to local capacity; EBS separates storage capacity from local disks, with performance depending on the volume and instance configuration. The book names m4, r3, i2, and d2 to illustrate these trade-offs; those names are from its publication period. If temporary local disks are used, include the loss of one broker copy during replacement or movement and the ability to recover from another replica.

Do not read the book’s Azure Blob example as a volume that can simply be mounted as Kafka `log.dirs`. In Kafka 4.4, tiered storage keeps a local tier on broker disks and uploads completed segments to a remote tier through a `RemoteStorageManager`; the feature must be configured explicitly, and Kafka does not ship a general-purpose remote-storage implementation. Distinguish block storage used as a local device from object storage used in a tiered-storage architecture.

## 34. Read the appendix’s tool list as a map of the ecosystem

Appendix B organizes tools around different questions: whether to operate Kafka ourselves or use a service, how to deploy and administer a cluster, how to observe its data, how applications connect, and how streams are processed. It names Confluent Cloud, Aiven, CloudKarafka, AWS MSK, Azure HDInsight, and Cloudera as platform examples; Strimzi, AKHQ, JulieOps, Cruise Control, and Conduktor for deployment and administration; and Xinfra Monitor, Burrow, Datadog, Streams Explorer, and `kcat` for monitoring and data exploration. The authors present this as a starting point for readers to investigate, not as an endorsement or recommendation. Names and descriptions reflect the book’s publication period. Before choosing a tool, check its maintenance status, supported Kafka/client versions, security, operational model, and current cost.

The client category includes `librdkafka`, Sarama, and `kafka-python`. These examples remind us that applications can use Kafka libraries beyond Java, while the right client still depends on language, API, broker-version compatibility, and the support level we need. The final category turns to stream processing: the book introduces Samza, Spark, Flink, and Beam, but they are not all the same kind of component.

In the book’s descriptions, Kafka Streams is the Kafka project’s stream-processing library; Samza shares some ideas with it but runs on YARN and provides a full application framework. Spark processes streams in micro-batches, adding latency compared with event-by-event processing. The book describes reprocessing as its fault-tolerance approach and calls out Lambda architecture support and a broad community. Flink is presented for low latency; the book lists YARN, Mesos, Kubernetes, and standalone clusters as deployment options, along with high-level Python and R APIs. Beam is a unified programming model for batch and stream processing, not an engine that processes data itself: a runner such as Samza, Spark, or Flink executes the pipeline. These are publication-era distinctions, not a current ranking.

To choose a framework, start with latency, state and recovery needs, the deployment environment, an API the team can operate, and the infrastructure it must own. The note on [choosing how to run event processing: consumers, FaaS, or stream frameworks](/en/notes/messaging/event-processing-frameworks-and-deployment-choices/) explains these trade-offs in more depth.

## 35. A configuration process we can explain

Instead of starting from a sample file, make a table for each workload:

| Question | Record |
| --- | --- |
| Write and read load | bytes/s, records/s, peaks, growth |
| Data | average/maximum size, compression, key distribution |
| Storage | partitions, replication factor, time/byte retention |
| Availability | failure domains to tolerate, recovery time, quorum |
| Resources | disk capacity/throughput, network, CPU, RAM, files/segments |
| Operations | version, update mode, monitoring, backup/restore, upgrades |

Then estimate load and retained bytes; choose a topology for the failure model; consult version-specific configuration; try one controlled change; and measure again. If compression ratio or consumer egress is unknown, mark it as an assumption to measure instead of filling the gap with a precise-looking number.

Before changing the kernel, filesystem, or JVM, record a baseline and a rollback plan. Pin the Kafka, JDK, kernel, and filesystem versions; change one parameter group at a time in staging; and compare latency, throughput, durability, and memory use. Keep a setting only when measurement confirms a benefit for the failure model the system must tolerate.

## 36. Build a lab in three stages to find its limits

**Stage 1 — local:** in a new data directory, use the Kafka 4.4 quickstart to initialize a one-node cluster. Run `format` only once for the lab’s empty log directory:

```bash
KAFKA_CLUSTER_ID="$(bin/kafka-storage.sh random-uuid)"
bin/kafka-storage.sh format --standalone \
  -t "$KAFKA_CLUSTER_ID" \
  -c config/server.properties
bin/kafka-server-start.sh config/server.properties
```

In another terminal, create a topic with one partition, RF=1, and one-hour retention:

```bash
bin/kafka-topics.sh --create \
  --topic capacity-lab \
  --partitions 1 \
  --replication-factor 1 \
  --config retention.ms=3600000 \
  --bootstrap-server localhost:9092
```

Send one record of about 16 KiB, then one of about 256 KiB using the same console producer:

```bash
python3 -c 'print("x" * 16384)' |
  bin/kafka-console-producer.sh --topic capacity-lab --bootstrap-server localhost:9092

python3 -c 'print("x" * 262144)' |
  bin/kafka-console-producer.sh --topic capacity-lab --bootstrap-server localhost:9092
```

Both values are below the default limits discussed in section 16; this lab compares payload sizes without testing the maximum. To illustrate increasing retention from one to two hours, update the topic configuration:

```bash
bin/kafka-configs.sh --bootstrap-server localhost:9092 \
  --entity-type topics --entity-name capacity-lab --alter \
  --add-config retention.ms=7200000
```

The command changes the policy; it does not reserve two hours of disk space or prove that a segment is deleted exactly at the two-hour mark. To estimate capacity, produce records at the same steady rate in both runs; if payload and records per second change together, we will not know which change caused the byte rate to move. Record the version, RF, partition count, listener, and log location.

**Stage 2 — test cluster:** run multiple brokers and controllers with a topology suited to the exercise; set RF above 1; observe assignment, replication traffic, and the result of stopping a node. If the failure model requires it, also test losing a rack or network path. Stop nodes deliberately and use test data. Results still apply only to the topology and version tested.

**Stage 3 — workload:** increase throughput, payload size, partitions, and retention gradually; record disk growth, network in/out, CPU, memory, produce/fetch latency, and consumer lag. Change one main variable per run to identify which resource becomes the bottleneck. This benchmark establishes a lab baseline; it does not by itself become a production capacity guarantee.

## 37. Which observations tell us what will run out first?

Watch Kafka and the operating system together: client bytes in/out, replication bytes in/out, request/error rate, request queue, produce/fetch latency, disk usage, log size, disk latency, CPU, heap/GC, network saturation, offline partitions, and consumer lag. One metric rarely identifies a cause by itself.

For example, an increase in `BytesRejectedPerSec` suggests a record batch exceeded the configured size limit; full disks together with retention backlog suggest a capacity or cleanup issue; low `NetworkProcessorAvgIdlePercent` or a growing request queue may indicate pressure on network processing; rising consumer lag while brokers look healthy may belong to the consumer. For the resource limits in this work order, also track open file descriptors, mapped areas, dirty pages/writeback, TCP memory and retransmissions/drops, GC pause distribution, and post-collection heap occupancy. For an older ZooKeeper-based cluster, read ensemble latency/timeouts together with broker disconnects, offline partitions, and controller changes; a ZooKeeper process being up does not prove that the coordination path is healthy. Kafka 4.0 and later no longer depend on ZooKeeper, so monitor the KRaft metadata quorum as described in section 32. Examine metrics by topic, broker, partition, and time, then compare them with the workload baseline; do not change a sysctl, mount option, or GC flag because one counter briefly increased. The [Kafka 4.4 monitoring guide](https://kafka.apache.org/44/operations/monitoring/) lists current broker and client metrics; remote JMX must also be secured.

## 38. What guarantee does one local broker prove?

Suppose one local broker has one partition and RF=1, a producer receives an acknowledgement, and a consumer reads the record back. We have shown that the broker accepted the request and that the record could be read from the log during the exercise. We have not shown that the record survives disk loss, that the topic is served while the broker is stopped, or that a controller or replica quorum can tolerate a failure.

To demonstrate fault tolerance, run multiple nodes, place replicas across appropriate failure domains, and test the specific loss scenario within the limits of the configuration. One local broker is a good Kafka experiment; a guarantee must be tied to the topology and failure that were tested.

## 39. Self-check: larger records, unchanged throughput

A topic receives the same number of bytes per second as before, but average record size grows by a factor of four. Can we keep disk and network capacity unchanged?

**Answer:** log size and bytes transmitted do not necessarily grow fourfold if the actual serialized/compressed bytes per second truly stay the same. But records per second decrease, batches and requests become larger, size limits may be reached, and serialization, compression, allocation, and latency may change. We must check producer, broker/topic, and consumer size limits, then measure CPU, batch size, request latency, and memory. The answer depends on which layer the phrase “throughput is unchanged” measures.

## Sources and version scope

The installation, configuration, hardware, cloud, and tools concepts come from Chapter 2, Appendix A, and Appendix B of *Kafka: The Definitive Guide*, second edition. Appendix B, physical PDF pp.666–674, is treated as a publication-era ecosystem snapshot; the book does not endorse or recommend the listed tools. Commands and properties can change by release; practical steps in this note are checked against Apache Kafka 4.4 documentation for the [quickstart](https://kafka.apache.org/quickstart/), [Java](https://kafka.apache.org/44/operations/java-version/), [broker configuration](https://kafka.apache.org/44/configuration/broker-configs/), [topic configuration](https://kafka.apache.org/44/configuration/topic-configs/), [producer](https://kafka.apache.org/44/configuration/producer-configs/), [consumer](https://kafka.apache.org/44/configuration/consumer-configs/), [hardware and OS](https://kafka.apache.org/44/operations/hardware-and-os/), [tiered storage](https://kafka.apache.org/44/operations/tiered-storage/), [Kafka design and compression](https://kafka.apache.org/44/design/design/), [record-batch format](https://kafka.apache.org/44/implementation/message-format/), [basic operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), and [monitoring](https://kafka.apache.org/44/operations/monitoring/). Operating-system and JVM behavior is also checked against the [Linux VM sysctl](https://docs.kernel.org/admin-guide/sysctl/vm.html), [Linux IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html), [Ext4](https://docs.kernel.org/admin-guide/ext4.html), [XFS](https://docs.kernel.org/admin-guide/xfs.html), [Linux atime](https://docs.kernel.org/filesystems/path-lookup.html), and [JDK 25 G1](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html) documentation.

Appendix A of *Kafka: The Definitive Guide*, second edition, PDF pp.658–665: WSL and native Java on Windows, `JAVA_HOME`/`PATH`, path and script differences across operating systems, and Homebrew/manual installation on macOS. The book's commands use Java 16, Kafka 2.8.0, and ZooKeeper; use them to understand the sequence, not as a current quickstart.

The current Hardware and OS documentation still includes descriptions of kernels, tools, and benchmark figures from older environments. This note uses it only to identify useful resource categories and failure boundaries; it does not turn a benchmark or tuning command from the book into a new deployment standard.

The ZooKeeper material is retained to explain clusters before Kafka 4.0 and their failure risks. The [Kafka 4.4 upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) confirms that ZooKeeper mode has been removed; do not apply the book’s ensemble setup to a new cluster.

