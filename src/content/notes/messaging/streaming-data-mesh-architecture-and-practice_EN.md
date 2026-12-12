---
title: "Streaming data mesh architecture and practice"
category: "Messaging"
tags: ["streaming-data-mesh", "architecture", "data-products", "replication", "lineage", "cdc"]
description: "Follow a streaming data product from infrastructure choices and ingestion through publication, access grants, and delivery to multiple domains."
updated: 2026-11-22
translationKey: "messaging/streaming-data-mesh-architecture-and-practice"
draft: false
---

Imagine that Fulfillment owns order data and wants to publish a stream of late deliveries. Customer Support needs it to show alerts on screen; Analytics wants it to study regional trends. Both teams need data with stable meaning, but they do not have to share a cluster, permissions, or deployment.

A streaming data mesh has to solve two problems at once. Data must move from where it is produced to where it is used with suitable latency and reliability. Teams also need to discover products, understand their contracts, request access, and know who is responsible when something breaks. This note follows the full journey, from architecture to a practical example with one producer and two consumers.

Chapters 7 and 10 of *Streaming Data Mesh* use Kafka, ksqlDB, Kafka Connect, Apicurio, Marquez/OpenLineage, and Airflow as examples. These are choices made by the book, not requirements in the definition of a data mesh. The commands, versions, and screenshots reflect the time when the book was written; we will retain the architectural mechanisms and check operational boundaries against current documentation.

For the foundations of data mesh and the meaning of a product, read [Data mesh: domains and data products](/en/notes/messaging/data-mesh-domains-and-data-products/). The contract and event API are developed further in [Streaming data products and AsyncAPI](/en/notes/messaging/streaming-data-products-and-asyncapi/); self-service, governance, and team responsibilities have a separate note, [Self-service platform and data-owning teams](/en/notes/messaging/self-service-data-platform-and-teams/).

## 1. Start with one product that travels across domains

In our example, the Fulfillment producer reads transactional and clickstream data, normalizes it, and publishes late-orders. Customer Support needs events close to real time. Analytics wants a local copy for queries and may build another product from it. The producer owns the business meaning of “late”; each consumer decides how to use the data in its own system.

The workflow contains several separate decisions:

1. Choose where brokers, connectors, and stream processors will run.
2. Move data from a database or application into a stream.
3. Validate and transform it into a product with a clear schema and meaning.
4. Publish a contract and lineage so consumers can assess it.
5. Authenticate consumers, evaluate access, check capacity, and only then create a delivery path.
6. Monitor freshness, failures, costs, and who must act when a promise is missed.

A single command can hide many of these steps behind a simple interface. Inside the system, however, we still need to know which steps started, completed, or failed. If a catalog lists the product but read access has not been granted, consumers cannot use it. A topic without an owner or schema is not yet a usable product either.

## 2. Separate the data path from the management path

The **data plane** is where records actually travel: source, connector, topic, processor, replication, and consumer. Latency, ordering, partitions, throughput, retention, and network failures directly affect applications here.

The **control plane** configures and coordinates that path: who requested an operation, who approved it, which schema applies, which permissions were granted, which clusters must connect, and what state the workflow is in. It may send commands to agents in each domain, but it does not have to carry every product record.

These planes can fail independently. A successful access workflow does not prove that records are reaching consumers; replication lag may still be growing. Conversely, records may already be replicated while the catalog or lineage is stale. Dashboards and status APIs should therefore distinguish “approved,” “delivery configured,” and “new data received.”

In the Chapter 7 model, a domain agent receives replication commands from the control plane and configures the data plane. Usage and lag metrics go to observability services; security and audit logs go to a SIEM or central logging system. An agent can configure these integrations so a domain does not need to know each vendor, but the platform still has to monitor them and ensure that logs are not lost.

## 3. Choose dedicated or shared infrastructure

The book presents two main shapes. With **dedicated infrastructure**, each domain has its own streaming platform and required runtimes. With **multitenant infrastructure**, several domains share part of a streaming platform and are separated by identity, authorization, quotas, and resource conventions.

| Decision | Dedicated infrastructure per domain | Multitenant infrastructure |
| --- | --- | --- |
| Isolation | More natural; fewer cross-tenant permission boundaries | Access boundaries must be configured and continuously checked |
| Scaling | Scale per domain, with fewer noisy neighbors | Pool capacity efficiently, but manage quotas and allocation |
| Cost | More clusters and repeated operations | May save resources; governance and incident handling get harder |
| Regional compliance | Easier to place data near users or inside a dedicated boundary | Shared regions are possible, but placement and data flows need control |
| Autonomy | Domains can change at their own pace within guardrails | One tenant’s changes may affect shared resources |

Neither choice is always cheaper or safer. Compare infrastructure, on-call staffing, resilience, cross-region transfer, isolation, number of domains, and required skills. Multitenancy may save brokers without lowering total cost if the platform team must build extensive automation and resolve resource contention.

The patterns are not mutually exclusive. A region with strict requirements might use dedicated clusters while another uses a shared cluster. A hybrid design makes the central team manage more conventions, provisioning paths, catalogs, and upgrade strategies.

The book explains why an organization may accept the added cost of dedicated infrastructure: a single tenant makes security implementation simpler; domain-specific logs and usage make chargeback and access review easier; and scaling work or a disruption in one domain is less likely to affect another. Placing components near a domain also keeps its derivatives in that region and reduces cross-region transfer. Each domain can have a DR plan that matches its own SLA. The trade-off is more clusters, operational cost, and on-call capacity. SaaS may reduce the management work, but it does not erase the cost or responsibility.

With multitenant infrastructure, several domains share Kafka, so access control must prevent one domain from reading another’s data. Figure 7-10 keeps Connect in the producing domain and ksqlDB for product processing, while shared Kafka write and read clusters sit in a central space. Shared clusters reduce repeated infrastructure, but quotas, ACLs, noisy neighbors, resource partitioning, and audit become explicit platform-team responsibilities.

## 4. What does a producing domain need?

The book’s basic topology places a database or source service inside or next to a domain; Kafka receives data; Kafka Connect moves data in or out; and ksqlDB or another stream processor cleanses, enriches, and transforms it. The resulting product is written to a topic with a contract and published to consumers.

The producing-domain flow in Figure 7-3 is specific: source database → Kafka Connect → Kafka → ksqlDB → product topic. Connect reads the source; the processor cleans, standardizes, transforms, or obfuscates the data before writing a topic that is ready to publish. If a microservice already emits events, the domain may not need a database connector. If the product needs no transformation, it may not need a processor. This is the example’s minimum topology, not a required component set for every domain.

Each component has a role:

- A **connector runtime** connects source or destination systems to the streaming platform. It does not decide whether a product has the right business meaning or may be shared.
- **Brokers and topics** store and distribute records according to configured partitions and retention.
- A **stream processor** continuously transforms events. If no transformation is needed, a domain may not need a separate processing runtime.
- A **registry or catalog** stores schemas or metadata that help consumers find and interpret products. They need not be the same service.
- **Identity, policy, and monitoring** determine who can do what and reveal whether the flow is healthy.

If a microservice already emits events, the domain may not need a database connector. If the data needs no cleansing or transformation, a separate processor may be unnecessary. Start from the actual data flow and publication contract, then add components when they satisfy a concrete need.

## 5. Consumers can receive streams in different ways

A consumer may run a local Kafka cluster and receive a replicated copy from the producer. The application then reads near its own region, can continue processing the stream, and depends less on cross-cluster networking at query time. Replication runs in the data plane and is often hidden from consumer code.

In the book’s Figure 7-5, the consumer domain receives a replica into its local Kafka cluster; the replication application runs on the consumer side. If the producer uses chargeback, the replication workload therefore belongs to the consumer’s infrastructure. The consumer can continue transforming the stream and publish new products instead of only reading the producer’s data.

A consumer can also use a connector to read from the producer and write into its own database. That may be simpler when the final destination is a reporting table. But if the data becomes a batch snapshot or is processed on a schedule, the application no longer receives the freshness of a continuous stream. That may be the right choice; the contract should say so instead of calling it real time.

If a consumer needs low-latency aggregate queries for dashboards, it can also load the stream into a real-time OLAP database. A processor may prepare or reduce the data before storage so that the database can focus on serving queries. Adding a database creates another place to scale, observe, and own freshness; the product names in the book’s figure are examples, not recommendations.

In the book’s model, a domain without a local streaming platform must operate the processing behind its connector. If it later needs to publish products or transform data continuously, the team may have to add a broker and processor, redesign the pipeline, and change its support model. That is a **topology-change cost**, not a reason every domain must run every component from day one. Compare the value of future flexibility with the infrastructure and on-call burden required today.

Figure 7-7 shows a lower-cost alternative: provision only Kafka Connect in the consumer and write straight to a database. It fits when the actual need is a destination table or batch processing, but the consumer lacks the infrastructure to publish another streaming product; transformations may be pushed into a database or pipeline outside the platform team’s support boundary. If the consumer later needs real time, Kafka and a stream processor must be added and the pipeline reconfigured. The central team must then support both streaming-platform and Connect-to-database paths; the book warns that this coordination cost can turn the initial shortcut into an anti-pattern.

For a consumer without ksqlDB or another stream processor, the book offers three paths: use different infrastructure and write to a database; have the consumer operate Spark/Flink outside the central platform’s support boundary; or ask the producer to publish a product that already meets the need. The third path keeps transformations with the team that understands the product’s semantics and avoids requiring a consumer-operated processor. The first two can still receive data over a stream, but a later batch or database snapshot has different semantics. The contract should state freshness and who supports the transformation.

## 6. Split write and read workloads when there is a reason

For producers with many consumers or expensive transformations, the book proposes separate write and read clusters. The write cluster receives source data and product-development workloads; the read cluster serves published products. Separating them lets the two workloads scale independently and limits the chance that a build job harms a consumer SLA.

Separate clusters also add replication, configuration, monitoring, capacity, and failover work. They do not create disaster recovery automatically. Define RPO/RTO, replication direction, how data divergence is detected, how consumers switch endpoints, and whether both sides have enough capacity when one fails. The book describes failover as a possibility, but failover operations must be designed and rehearsed separately.

For a high-throughput workload, the write cluster is optimized for ingestion and product development; the read cluster serves many consumers and their SLAs. As read demand grows, the read cluster may need more capacity than the write cluster. Replication can use Kafka Connect or Cluster Linking, but Cluster Linking is a Confluent feature while MirrorMaker 2 is an Apache Kafka tool; their feature scope is not identical. The book recommends equal capacity for the two clusters if they must fail over for one another, with the central team automating coordination. This is still not a DR runbook: failover order, acceptable lag, and how applications change endpoints need separate design and testing.

Table 7-1 gives three reasons to split the clusters: more consumer domains may require independent read scaling; expensive transformations should not reduce read capacity; and one cluster should keep doing its work if the other is unavailable. If the write cluster is down, the read cluster may continue serving published products; if the read cluster is down, the write cluster may continue ingesting and building products. This limits impact, but does not provide safe failover or guarantee that consumers see no lag.

Add a read/write split only when measurements show contention between reads, writes, or transformations, or when an SLO requires isolation. A small product with few consumers may start with a simpler topology.

## 7. Keep data near users and handle multiple regions

Applications that read or write across a long network path can face added latency, network failures, and transfer costs. One approach is to place clusters near producers and consumers, then replicate products to consuming regions. Records still have an owned source; replicated copies are distribution points, not automatically independent sources of truth.

Multiple regions need namespaces to prevent topic or schema name collisions. If each region publishes its own employee product, the contract should identify the source region; an aggregate stream can then consume all three. Do not combine data by topic name alone: agree on schema, field definitions, effective time, employee-data permissions, and deduplication.

Cross-region replication is commonly asynchronous. A local consumer may read quickly but see data later than the producer. The SLO should specify acceptable replication lag and application behavior when it is exceeded. If regulations require data to remain in one region, copying it for query convenience may be prohibited even if it improves latency.

Figures 7-11 and 7-12 place read/write platforms in each region, let domains publish and consume locally, and replicate products asynchronously among the Americas, EMEA, and APAC. Replication is continuous, so it does not turn a stream into a batch. Prefixes or namespaces should cover schemas as well as topics. In the employee-data example, regions have different payroll systems and rules but still need a shared employee schema; otherwise, each repeats the same transformation. A global view can combine namespaced regional topics only after semantics, access, and regional data rules are agreed.

## 8. The control plane brings shared work together

The book calls everything outside the domains the central architecture or control plane. We can divide it by responsibility, although a real deployment may combine several responsibilities in one system:

| Plane or function | Responsibility |
| --- | --- |
| Metadata and registry | Schemas, catalog, lineage, approved artifacts, and metadata consumers need to assess a product |
| Management | Operations interface, usage, alerts, audit, quarantine, throttling, and incident status |
| Self-service | APIs and workflows for resource requests, publication, access requests and grants, and status |
| Data plane | Brokers, connectors, processors, replication, and consumers running in or beside domains |

A dashboard that shows the whole system is useful when it connects metadata to runtime state. But one interface does not synchronize data, schema, or policy by itself. Each system still has its own API, version, errors, and source of truth; the control plane needs reconciliation and a plan for partial failures.

Chapter 7 calls everything outside the domains the central architecture, operated by the central team. It manages the self-service CLI and services such as OpenLineage, Schema Registry, and a catalog. Within the control plane, a metadata/registry plane may contain OpenLineage, Apicurio, Schema Registry, and an artifact repository such as JFrog so consumers can inspect contracts, lineage, and approved artifacts. A management plane lets users monitor usage and logs and initiate commands. These are responsibilities; they do not have to be separate products or services.

The management plane is also where the central team responds to incidents: it can disable a service, sever connections, quarantine a domain, or throttle throughput/storage. The metadata plane manages schemas, product deployments, lineage, and connector/UDF artifacts. A “single pane of glass” can combine views from several systems; if one product is replaced, operators should still see the same data-mesh model. An aggregate interface does not mean all metadata is synchronized or every operation succeeded.

The self-service plane is not another dashboard. It is a set of microservices built by the central team for domains to call; they communicate with domain agents and invoke workflows when needed. The control plane can centralize interfaces and policy while keeping actions inside each domain’s agent and authority boundary.

## 9. A domain agent is an adapter with limited authority

A **domain agent**, or sidecar in the book’s analogy, runs beside services in a domain. The control plane sends a request to the agent; the agent calls local APIs such as the broker, connector, or REST service. This can avoid exposing every internal endpoint to the entire organization.

An agent should not become an all-powerful administrative account. It should authenticate commands, verify the domain and environment, restrict actions by policy, write audit records, and return status with a correlation ID. If an agent is compromised, the damage should be limited to its domain.

The book’s examples include downloading connectors/UDFs from a repository, configuring replication between two domains, and publishing a product by creating AsyncAPI, registering schemas, updating lineage, and adding it to the catalog. This is an illustrative task list. The agent could be a service, operator, or another adapter as long as authentication and authority boundaries remain clear.

The artifact flow has an order: the control plane finds a connector/UDF in a central repository, asks the agent to download it into the domain, then instructs the local system to install or upgrade it. Replication coordinates several agents: grant product access, check capacity on both platforms, then configure the consumer replica. Publication creates AsyncAPI YAML, registers the schema, records deployment in OpenLineage, and adds AsyncAPI to the catalog. If a step fails, the control plane must preserve partial state instead of reporting completion just because an agent received a command.

Figure 7-17 expands publication into its own DAG: fetch the schema, product name, cluster, and topic; construct AsyncAPI YAML; prepare metrics/security logging; then register the product in the catalog. Several prerequisites converge before publication. Splitting a large workflow into a few smaller DAGs can make the graph easier to read and failures easier to isolate, as long as their contracts remain clear.

## 10. A workflow DAG makes steps and conditions visible

A cross-domain access request can be represented as a workflow:

1. Authenticate the domain and verify that the product is still published.
2. Check policy, purpose, data region, and sensitive fields.
3. Check capacity in both producer and consumer.
4. Request owner approval when policy requires it.
5. Grant the minimum read permission.
6. Create replication, wait for readiness, and verify that reads work.
7. Update lineage and audit records, then notify the requester.

In the book, an Airflow DAG makes these steps visible and can add GDPR checks, capacity checks, or manual approvals. A DAG helps operators see dependencies, retries, and failed steps. It does not make distributed operations atomic; a DAG can stop after access is granted but before replication is created.

Figures 7-15 and 7-16 show why each check belongs in the graph. In the first example, the GDPR check finds no violation but the access-grant step fails; link creation, testing, and notification therefore are not complete. The next figure places two capacity checks before the grant: the source cluster must be able to add another consumer, and the destination must have space for the product. A detailed graph helps auditors see the guardrails and helps the central team locate a failed step; it does not prove the checks are correctly implemented when a task is only a stub.

Design the workflow as a state machine with explicit states, idempotency keys, timeouts, bounded retries, and compensating actions. If access is granted but a link fails, the system must retry safely or revoke the grant according to policy; it must not report completion. Airflow, a service saga, or another workflow engine is an implementation choice—the business conditions still have to be enforced.

A provisioning workflow does not have to run in real time just because its data is real time. Owner review, policy checks, or compliance approval can take a while; the data plane should continue serving consumers that already have access.

Airflow can start a workflow from an event sensor or be invoked by a microservice with the required parameters. A DAG can still run as a batch job and wait for a human approval until the next day. On completion, add the consumer to the lineage graph through OpenLineage and send metric logs to an observability system such as Prometheus; these are provisioning outcomes, not product records in the data plane.

In Airflow, a DAG describes task relationships and order; each task still needs timeouts, retries, and failure handling that fit its operation. A task that requests replication should check the resulting state after a timeout before sending the request again. See [Apache Airflow DAGs](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) for the distinction between the dependency graph and execution inside each task.

## 11. Learn from the on-premises example without treating it as production guidance

Chapter 10 builds a local example with Docker Compose, Kafka Connect, Kafka, ksqlDB, a registry, Marquez/OpenLineage, a control plane, a domain agent, and Airflow. Its directory separates connector configuration, SQL, workflows, agents, and the control plane. The architectural lesson is that each group of configuration has an owner and a purpose; this example is not a production starter kit.

Figure 10-1 is deliberately reduced: it keeps metadata/registry, management, self-service, and the agent/domain data plane, while crossing out Artifactory and Prometheus/Grafana to reduce local services. Its principles are that domain generalists can build and publish products through self-service, governance is federated across domains, and specialized engineers implement the platform. The people using the platform and the people building it may need different skills.

The walkthrough moves from installing a missing connector and confirming that the worker loaded the plugin, to producing clickstream and user data, defining a stream over a topic, transforming/joining with SQL, and publishing a product for discovery in Apicurio. A consumer requests the product and replicates a local copy; OpenLineage should capture the path through sources, connectors, topics, SQL, clusters, and replication. This is an ordered workflow: create sources → write topics → define streams/tables → transform → record lineage → publish the product → grant access and deliver a consumer copy. Data may already be flowing while the product is still undiscoverable or unavailable to its consumer.

In Example 10-7, Datagen writes synthetic events to the `clickstream` topic; `iterations: -1` keeps the source running continuously. Printing the topic with `PRINT` helps inspect raw records and confirm that data arrived, but it does not create a SQL table or support joins. To read from the beginning, the example sets `auto.offset.reset='earliest'`; this is a read-position choice for the shell, not a guarantee that the topic retains an unlimited history. `SHOW STREAMS` and `DESCRIBE ... EXTENDED` expose which topic a stream reads, its formats and key, and the DDL that declares its schema. A stream declaration is a schema/read layer over a Kafka topic; it does not create a separate PostgreSQL table. The book’s output also warns that the CLI and server versions differ, which can lead to errors or unexpected behavior.

Figures 10-3 through 10-5 turn the workflow into lineage: cylinders are datasets (topics, streams/tables, or source tables), while gears are jobs/connectors/SQL that produce the next data set. The Datagen connector is both the event source and the job that writes the topic; a ksqlDB job then reads the stream and creates another dataset. This graph is useful for tracing dataflow, but lineage is valuable only when the job, configuration version, run, and output stay synchronized. It does not replace record-quality checks. Examples 10-1 through 10-23 illustrate the full sequence. The docker-compose file, localhost addresses, sample credentials, CLI names, Connect/ksqlDB/Debezium/Apicurio versions, and API output in the book are historical examples; do not copy them directly into production.

In the on-premises example, a registry inside the domain holds private schemas, while Apicurio in the control plane handles public cross-domain schemas. The REST Proxy is used to retrieve metadata and create a cluster link. Kafka, Connect, ksqlDB, the registry, and the proxy are not directly exposed outside the domain; management access goes through the domain agent. For a VPC deployment, the book allows outbound traffic from the domain but limits inbound access to the agent from the control plane or cluster-linked domains. This is the example’s arrangement, not a reusable set of network rules for every cloud.

The startup order in Example 10-3 also reveals dependencies: Confluent Platform, Marquez/OpenLineage, Apicurio, control-plane self-services, domain agents, then Airflow. Brokers must be reachable before connectors and processors; metadata/control services must be available before publication and access workflows; and the agent must authenticate and communicate with local systems. The example’s `docker compose`, `astrocloud`, `flask`, ports, and versions describe its book-era environment, not current setup instructions. Production also needs health and readiness checks, secret management, TLS, backups, upgrades, network policies, resource limits, disaster recovery, and alerts that the demo omits. Infrastructure as Code such as Terraform or Ansible can create reviewable, repeatable clusters, workers, and configuration; the workflow still needs approval, apply permissions, state, drift handling, and recovery. Kubernetes can run and scale components, but it does not decide policy or budget. This implementation work belongs to the platform/control plane; a domain does not need to write a broker operator in order to own its product.

The end of Chapter 7 emphasizes that Kafka cluster replication is one implementation. Other streaming platforms may provide their own replication tools; separating storage layers or using tiered storage is outside the book’s scope. Choose tools for the platform and operating requirements rather than copying one product from a figure into every environment.

The central team also needs deeper coding and infrastructure skills. Data engineers from a monolithic data lake or warehouse can transition to this team; the book names Python, Java/Scala, Kubernetes, Terraform, and microservice development as useful skills. Chapter 8 continues with team design. These capabilities help build and operate the platform; they are not a technology list every domain must learn independently.

## 12. Manage connectors like deployed code

A Kafka Connect plugin can contain code that runs in the worker JVM. Installing a connector is therefore not like uploading a harmless file. Check its origin, checksum or signature, dependencies, version, system permissions, update process, and rollback path. In air-gapped environments, mirror approved artifacts into a controlled internal repository instead of downloading arbitrary files from the Internet.

The Kafka Connect REST API is also a powerful control surface: callers can create, update, pause, or delete connectors and may read configuration. Kafka warns that plugins must be trusted and the Connect REST API should not be exposed to untrusted users; apply suitable authentication, network boundaries, and authorization. Configuration may also store credentials in metadata/config topics, so protecting those topics, logs, and APIs is part of secret management.

In the book’s commands, a domain installs a plugin, lists available plugins, then creates a separate connector instance with a configuration. These are different actions: **installing a plugin** adds code to a worker; **creating an instance** declares a specific task with a source, destination, table/topic, transform, and offsets. A restart may be needed for some runtime versions or deployment modes, but restarting the whole cluster is not a universal step. Follow the documentation for the runtime you operate. The [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/) and [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/) describe these boundaries.

Example 10-4 uses the Debezium PostgreSQL connector artifact/version shown in the book; its service retrieves the plugin from a Confluent repository and restarts Connect so workers load the new code. An air-gapped environment needs the package from an internal control-plane repository. The plugin appears in the list only after a worker has loaded it. This is the example’s lifecycle; reload/restart behavior depends on the deployed runtime and version.

Example 10-13 then uses `sdm.py connect connector add` to create a Debezium **instance** from its configuration file, select the USERS and PRODUCTS tables, and begin capturing changes. Lineage now runs from each PostgreSQL table → connector job → its Kafka topic → the corresponding ksqlDB read structure. Adding a table to `table.include.list` is more than editing JSON: check replication/read permissions, publication, schema, topic naming, downstream state, and lineage together.

## 13. Event ingestion and CDC are different sources

The clickstream example uses a Datagen connector to generate continuous sample events. The connector reads its configuration and writes records to a topic; ksqlDB can then define a stream over that topic. It is an easy path for watching events arrive. Fake data is useful for exercising a pipeline, but it does not prove production load, latency, or quality.

The second source is PostgreSQL. Debezium uses logical decoding: an output plugin such as `pgoutput` decodes committed changes from the WAL, while a replication slot retains the reader’s position so the connector can resume after a stop. A snapshot establishes a consistent initial view; the connector then streams WAL changes from the corresponding point, so changes made during the snapshot are not omitted. These are consecutive phases, not a choice between “snapshot” and “WAL.” Snapshot mode, publication, database permissions, plugin, offsets, and PostgreSQL version all affect startup and recovery.

Example 10-12 limits the tables with `table.include.list`, sets `slot.name`, selects `pgoutput`, and demonstrates `snapshot.mode: always`. In current Debezium, `always` means that every connector start takes a snapshot before streaming; it can therefore emit the existing rows again. Do not treat the demo setting as the production default. Choose a mode according to recovery requirements and whether offsets/slots are still valid; each connector needs its own slot, and the publication must match the intended table set. A Kafka Connect connector plugin and a PostgreSQL output plugin are different components: one is loaded into the Connect worker, while the other is used by PostgreSQL for logical decoding. See the [Debezium PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html) and verify properties against the deployed version.

In the example’s DDD terminology, generated clickstream is **fact data**—events between entities—while PostgreSQL supplies **dimension data** describing user entities. A consumer joins the two to make a richer product. The classification depends on the domain model; do not assume every CDC topic is a dimension or every event is a fact unless its semantics fit.

The book configures `REPLICA IDENTITY FULL` for `USERS` and `PRODUCTS`, then inserts one row into each table so the CDC events can be observed. With FULL, logical decoding can include all old column values in UPDATE/DELETE events. By contrast, the usual default provides old key information when a table has a primary key; FULL is therefore not a switch to enable everywhere. It can increase WAL volume and make locating old rows more expensive when there is no suitable index. Use it when downstream consumers truly need more pre-change data than the key. See [Debezium on replica identity](https://debezium.io/documentation/reference/stable/connectors/postgresql.html#replica-identity) and [PostgreSQL logical replication](https://www.postgresql.org/docs/current/logical-replication-publication.html).

Read a CDC envelope as a state transition: an INSERT has `before = null` and `after = the new row`; an UPDATE has before and after images; a DELETE describes the removed row and may be followed by a tombstone, depending on the connector/converter. `op`, source metadata, LSN, and transaction metadata help identify the change and its origin. The concrete JSON/Avro event depends on the converter and configuration, so consumers must follow the connector’s contract instead of treating every `before`/`after` as ordinary data columns. The demo’s SQL uses `after->userid` because it wants current user profiles; without DELETE/tombstone handling, its materialized table could retain a deleted user.

A replication slot helps a connector resume from a recorded position, but can retain WAL while the connector is slow or stopped. Monitor slot lag, WAL disk usage, throughput, and snapshot age; dropping a slot or recreating one incorrectly can make older changes unavailable. Each connector needs an appropriate slot/publication, and sharing them casually is unsafe. Consult the [Debezium PostgreSQL Connector documentation](https://debezium.io/documentation/reference/stable/connectors/postgresql.html) for snapshot, slot, WAL, and version-specific behavior. Book configuration such as snapshot always and RegexRouter must be verified before use.

CDC is not a perfect copy that solves every problem. Consumers need to understand keys, ordering within partitions, delete events, schema evolution, and the possibility of multiple events for one entity. If they build current state, they need the connector-specific rules for applying events and handling deletes or tombstones.

## 14. A stream is an event sequence; a table is state built from events

In the ksqlDB example, `CLICKSTREAM` is a stream because each click is a new event, typically retained as append history. `USERS` begins as a stream of CDC records; a query groups by key `USERID` and applies `LATEST_BY_OFFSET` to fields in `after` to create `USERS_MATERIALIZED_VIEW`. The result is a table/materialized view that represents current user state for queries and joins. `EMIT CHANGES` means the query emits results as state changes; it is not a one-time snapshot query that then exits.

Follow one user through the state transitions: an insert creates current state, an update replaces the current value, and a delete must remove the key from that state. A stream is the sequence of changes; a table is an interpretation of that sequence by key. So a CDC topic does not automatically become the correct current-state table: the key must be stable, the latest record must be selected with the right ordering, `after` must be decoded, and deletes must be handled. The book’s query teaches materialization; it does not fully specify tombstone policy or recovery for every edge case.

Example 10-15 uses `CREATE TABLE ... AS SELECT` to turn the USERS CDC stream into `USERS_MATERIALIZED_VIEW`: group by `after->userid`, then keep the latest field values by offset. In ksqlDB, this result is a keyed table maintained continuously; the Kafka topic behind it carries the state changelog. `SHOW` and `DESCRIBE` can expose its key, fields, and backing topic, while `EMIT CHANGES` means the query keeps running and emits updates. This builds current state from a log; it does not run a PostgreSQL SQL lookup for each join.

Building current state needs explicit rules: what key identifies an entity, which fields to take from `after`, which event wins when several changes exist, and how deletion is represented. `LATEST_BY_OFFSET` selects the value with the largest offset in the partition being processed; an offset is the partition’s log order, not a global clock or business timestamp. Partitions do not provide one total ordering across the topic. If changes for one entity span partitions, the key/partitioning must bring changes that need ordering together or the merge logic needs its own rule.

There is another trap: according to current ksqlDB documentation, `LATEST_BY_OFFSET(col)` ignores NULL by default. If NULL means “clear this field,” the aggregate can keep the old value. Passing `false` can treat NULL as the latest value, but that still does not automatically handle a tombstone that deletes the whole key or a CDC DELETE envelope. Distinguish a NULL field, a DELETE event, and a Kafka tombstone. See [ksqlDB LATEST_BY_OFFSET](https://docs.confluent.io/platform/current/ksqldb/developer-guide/ksqldb-reference/aggregate-functions.html#latest-by-offset).

An incorrect or replayed event can corrupt a view if the transformation is not idempotent. A field omitted from an update can mean something different from a field set to null. Consumers must follow the connector’s CDC contract rather than infer universal semantics from column names such as BEFORE and AFTER.

## 15. Enrichment joins need clear keys and time semantics

The book uses a USERS table to enrich CLICKSTREAM events with user details, then emits a CLICK_USERS stream. We can picture each click record carrying a USERID; the processor looks up suitable user state and creates enriched output. Example 10-17 selects IP, USERID, AGENT, REQUEST, and STATUS from the clickstream and FIRST_NAME, LAST_NAME, and PHONE from the materialized user table:

```sql
CREATE OR REPLACE STREAM CLICK_USERS AS
SELECT c.ip, c.userid, c.agent, c.request, c.status,
       u.first_name, u.last_name, u.phone
FROM CLICKSTREAM c
JOIN USERS_MATERIALIZED_VIEW u ON c.userid = u.userid
EMIT CHANGES;
```

The output is a new stream/topic; it does not mutate either input. Because this is an `INNER JOIN`, a click that cannot find a user in the table state at processing time produces no output. `EMIT CHANGES` keeps the query running for new clicks; a later user update does not revise clicks already emitted.

A production join must also answer: Are `USERID` values the same type and normalized? Is the stream partitioned on a key compatible with the table’s primary key? Was historical user state loaded before click events began? What should happen if no user is found? The simple example can use `USERID` as the key on both sides. If the stream is not partitioned by the join column, the engine may have to repartition it, which writes and reads intermediate data and adds load. A stream-stream join also needs a time window, grace period, and state store; a longer window retains more state. See [ksqlDB partitioning requirements](https://docs.confluent.io/platform/current/ksqldb/developer-guide/joins/partition-data.html).

A stream-table join looks up table state when a stream event is processed: only stream-side events trigger output; later table updates do not automatically replay earlier stream events. If the table has not loaded yet, an INNER JOIN may produce no output; a LEFT JOIN may produce a row with NULL table fields. Late data can therefore produce a result different from what we expected. If the business meaning is “the user valid when the click happened,” looking up today’s current state is not enough; model history/as-of lookup or correct the output later. See [ksqlDB stream-table join semantics](https://docs.confluent.io/platform/current/ksqldb/developer-guide/joins/join-streams-and-tables.html).

Enrichment makes a product more convenient but can expand what is shared. Adding phone numbers, email, or employee attributes can turn a less-sensitive clickstream into a product containing personal data. Before joining and publishing, check purpose, field classification, consumer permissions, and whether the data can be minimized.

## 16. Lineage connects source, transformation, and product

Lineage helps consumers and operators trace data: source table → connector job → topic → stream/table → SQL transform → product topic → replication → consumer domain. Chapter 10 draws this graph in Marquez/OpenLineage and represents datasets and jobs as nodes. Figure 10-6 joins the two PostgreSQL branches (USERS, PRODUCTS) with clickstream, intermediate topics, ksqlDB streams/tables, and the join job that produces CLICK_USERS. Each connector or SQL statement is registered as a job; source tables, topics, and results are datasets. This lets a consumer trace a product field back to its input and transformation, as long as the graph is updated when configuration or queries change. If only the final product name is recorded, it is hard to know where the data came from; if SQL is recorded without its version or run, it is hard to reproduce how a product was built.

Connector, schema, or SQL changes should update lineage alongside the deployed version. If deployment succeeds but lineage recording fails, the workflow should expose the mismatch and make it repairable or retryable. A graph is evidence of declared relationships; it does not prove that data was not corrupted or that a policy was enforced.

The next lineage figure adds a cross-domain replication job and the destination topic, so provenance covers both transformation and delivery. A catalog link to that graph helps a consumer inspect where a product came from; it still cannot certify that runtime records met the contract.

OpenLineage distinguishes static job metadata from individual runs. A batch job may have START followed by COMPLETE; a continuously running streaming job does not necessarily have a natural end. RUNNING heartbeats or checkpoints must match the job type and the backend that consumes them. Do not leave a run open forever and infer health from that state alone. See [OpenLineage Job Facets](https://openlineage.io/docs/spec/facets/job-facets/) and [Run Facets](https://openlineage.io/docs/spec/facets/run-facets/).

## 17. Publish the contract, not just the topic

A published product should help consumers answer: What does the data mean? Who owns it? Which schema/version applies? Which channel/topic and format/key are used? What messages does the producer emit? Where can access be requested? How does lineage lead back to the source? AsyncAPI describes a message-driven API through channels, operations, messages, and suitable bindings. A schema registry governs schemas and compatibility according to its capabilities; a catalog helps users find and read product metadata. These are related concerns, not necessarily one service or one guarantee.

In the book, `sdm.py streaming publish <STREAM_NAME>` reads the Kafka topic behind a ksqlDB stream/table, creates AsyncAPI YAML, and registers the artifact in Apicurio under the producer’s domain group. A SQL product is no longer only a query running in a processor: it has a discoverable name, a readable contract, a schema to validate, and lineage back to its sources.

Apicurio generates a documentation page from AsyncAPI, showing schema, channel/subscription, and a sample payload; the book’s screenshot also shows the SQL used to create the product. This generated description is not a guarantee of business meaning or data quality. The owner still needs to document field meaning, key, retention, ordering, freshness, sensitivity, deprecation, and service level; the contract must change with its query/topic.

AsyncAPI is a specification for describing event-driven APIs, not a broker, schema registry, or execution engine. A successful catalog/API page does not prove that the topic contains records or that consumers may read it. See the [AsyncAPI 3.0 Specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0) for the distinction between channels, operations, messages, and protocol-specific bindings.

## 18. Discovery, approval, and access grants are separate steps

Consumers start in the catalog: find a product, inspect its schema/documentation, and follow the `#lineage` tag to OpenLineage to examine sources and intermediate jobs. Seeing the contract does not mean having permission to read the data. If the information is trustworthy, the consumer switches to its own domain and requests the product from its producer. The book uses an Apicurio Global ID or Content ID to identify the artifact; an ID identifies the product but does not grant access by itself.

The request is stored for review by the owning domain. The owner can grant or revoke access to a specific product for a consumer domain. A grant is only a policy decision; in the example, it triggers an Airflow DAG to create a cluster link. The DAG waits for a request/event through an HTTP endpoint and then invokes the domain agent; the on-premises version uses the REST Proxy included with Confluent Platform to configure the link. Operator/sensor names and APIs are specific to the book’s stack; the important lifecycle is discovery → request → approval/grant → link provisioning → ready → consumer reads, with separate states for each step.

After the link is ready, the product topic appears in the consumer’s Kafka cluster and the consumer processes its local copy. The link makes cross-domain transport less visible to the user of the workflow; it does not make replication disappear: source, destination, lag, capacity, and copied data still exist. Figure 10-10 keeps a private schema registry inside each domain; Apicurio in the control plane manages the schema of a published product so consumer-facing changes can be governed. Blocking a breaking change depends on the compatibility policy and schema version, not merely on having a registry.

These steps have distinct states: requested, under review, approved, provisioning, ready, rejected, failed, or revoked. If access policy, product schema, or consumer purpose changes, existing grants may need review. Revoking access can stop new records, but it does not erase a copy the consumer already stored; retention and deletion are separate obligations.

The book uses an Apicurio ID for the request, an owner grant, and then Airflow/REST Proxy to create a cluster link. That mechanism belongs to its Confluent example: a registry ID is not itself an access grant, and AsyncAPI does not issue broker ACLs. Separating “discoverable,” “approved,” “configured,” and “readable” prevents one green status from hiding a failed step.

## 19. Replication is a service with latency, cost, and semantics

A replicated copy puts data near consumers and reduces dependence on cross-cluster reads. Kafka MirrorMaker 2 can replicate topics and some related metadata according to configuration; its capabilities and semantics are not identical to a commercial cluster-linking feature. Check topic filters, offset translation, consumer-group migration, ordering, ACLs, schemas, loop prevention, and lag for the actual version and configuration.

In Figure 10-11, OpenLineage adds an `east_west` job and the CLICK_USERS topic dataset in the destination domain. The on-premises example uses a cluster link so that the product topic appears in the consumer’s Kafka cluster, where the consumer processes it locally. Even when users do not see every replication step, the platform must monitor source/destination, link readiness, lag, and errors as a separate service. [Kafka Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/) distinguishes replication between clusters from replication among brokers inside a cluster.

Replication creates more data copies, storage, network egress, retention, and operational work. It can also lag, hit quotas, or fall behind when the source load grows. SLOs should measure end-to-end freshness, replication lag, error rate, and recovery time; broker availability alone is not enough.

With two consumers, Support and Analytics can have separate local copies. They may need different retention, schema access, and capacity. Grant access by product and purpose; do not expose an entire cluster because one consumer needs one topic. Decide who pays for the copy, network, and support; chargeback should not count the same resource twice.

## 20. SaaS reduces operations but does not remove the control plane

Managed brokers, connectors, schema services, or stream processors transfer some work—such as upgrades, availability, and capacity—to a provider. The organization still configures identity, network/private connectivity, schemas, policies, catalog, lineage, approval, support, incident response, and cost. The SaaS lists in the book are a snapshot of the market at publication time, not current product recommendations. The examples are grouped by layer:

| Service layer | Examples named in the book |
| --- | --- |
| Streaming platforms/brokers | Confluent Cloud (managed Kafka), Redpanda Fully Managed, StreamNative Pulsar, DataStax Astra Pulsar, Amazon MSK, Aiven, Instaclustr, and Red Hat |
| Stream processors | Decodable, DeltaStream, Popsink, ksqlDB, Materialized, RisingWave, and Timeplus |
| Schema/metadata | Confluent Schema Registry, Aiven Schema Registry, and Red Hat Service Registry |
| Connectors | Confluent, Red Hat, and Aiven |

In the book’s context, there was no SaaS version of the complete control plane it describes, so a team had to assemble separate services. Marquez for lineage still required self-management; accepting AsyncAPI and providing a temporary streaming catalog could also require a self-managed Apicurio deployment. A managed broker does not automatically provide the catalog, lineage, product approval, or workflow.

Security strictness directly affects implementation difficulty. SaaS may simplify broker provisioning, while identity services, private network connectivity, and hybrid cloud/on-premises architectures create additional trust boundaries to secure, configure, and audit. “Managed” describes the provider-operated portion; it does not solve cross-domain trust by itself.

To provision an environment, users need each cloud or provider’s CLI. Each CLI has its own login, credential, and security configuration. The Homebrew or `curl` installation commands in the book reflect the time of writing; before using them, follow the provider’s official installation guide and verify the script source, permissions, and credentials.

A SaaS processor may connect different brokers and reduce the steps a domain must build itself. Portability does not appear automatically: semantics, connectors, SQL dialects, schema formats, delivery guarantees, IAM, quotas, observability, and billing differ. Each abstraction layer is also a service dependency and failure boundary.

Compare self-managed and SaaS by total cost: compute/storage, egress, replication, licenses, on-call, incident response, audit, support, skills, and migration away from a provider. “The provider owns the SLA” is true only for the parts the provider actually operates and the contract covers.

## 21. Workflows and APIs must tolerate partial state

The control plane calls several APIs to grant access, create links, register schemas, write lineage, and build dashboards. These requests may finish at different times or time out even though the server has already applied a change. After a timeout, the client may not know whether the operation never ran or ran while its response was lost.

Give operations request or idempotency keys; record each state transition; use bounded timeouts and retries; explain which owner must act; and reconcile desired state with actual state. For actions that cannot be reversed, record a compensating action or a state requiring manual handling. These principles apply whether the implementation uses an Airflow DAG, service saga, or synchronous API.

For example, an owner grant may succeed while the response is lost; a retry must detect the existing grant. If replication fails because the destination lacks capacity, report “approved, waiting for capacity” or revoke the grant according to policy instead of reporting “product ready.” That is the difference between an orchestration that works once and a platform that can recover from failures.

Self-service APIs may also become ready at different times. A CLI that registers a schema and immediately makes the next call may find that the registry cannot see the new schema yet. A workflow that composes services needs bounded timeouts, backoff-aware retries, callbacks, or status checks; it should not depend on a fixed sleep or assume every API is synchronous.

An Airflow DAG fits a workflow that needs inputs from multiple domains and control planes. Document which DAG owns each step so separate DAGs do not duplicate a grant or link. Microservices coordinated as a saga are possible, but when policies change frequently, each service has its own build/deploy lifecycle and can make policy updates slower than a single DAG deployment. Choose based on change, recovery, and ownership needs rather than the pattern’s name.

The control plane should also integrate applications with clear client APIs. If Airflow and existing applications already provide most self-service operations, the platform team can connect them into a usable domain workflow instead of writing a separate service for every operation.

## 22. Follow one product to two consumers

Suppose Fulfillment emits delivery-status events. The owner publishes delivery-events.v1 with an order ID key, event time, status, source region, and owner. A connector or producer emits the event; a processor normalizes statuses and removes fields that do not need to be shared. Lineage records the source and transformation.

Support requests the product to alert when an order exceeds a threshold. Analytics requests the same product but needs a longer-lived local copy. The control plane authenticates both, checks purpose and policy, verifies producer/consumer capacity, then the owner approves each request. Domain agents create two local replication paths; each consumer reads with access limited to the product it needs. Monitoring measures freshness, lag, and consumer health.

Now change one condition: the producer is close to its bandwidth limit because a third consumer has appeared. The workflow must stop before granting a new path or ask the owner to choose an option: fund more capacity, use an approved relay/fan-out path, reduce frequency or fields, or reject the request. Do not create the ACL first and hope the system can absorb the load.

If Analytics wants to retain a year of data while the source product keeps only seven days, replication does not make retention equal across both sides. The contract and policy should separately state producer and consumer retention, deletion or anonymization rules, and evidence of completion. The producer owns the source and business meaning; the consumer is responsible for its received copy under the organization’s rules.

## 23. Choose an option by asking concrete questions

| Question | If the answer is yes | Consequence to account for |
| --- | --- | --- |
| Does the domain need strong isolation or a regional boundary? | Consider a dedicated cluster/domain or region | More infrastructure, upgrades, support, and disaster recovery |
| Do many domains have small workloads and strong guardrails? | Multitenancy may reduce repeated resources | More ACL, quota, noisy-neighbor, and audit complexity |
| Do reads or transformations affect the producer? | Split read/write or separate processing | Replication lag, extra clusters, and failover work |
| Must a consumer publish streams or build products of its own? | Provide a topology with streaming runtimes | Always-on cost and operational skills |
| Is a periodic analytics table enough? | A connector to a database/warehouse may suffice | Freshness becomes batch; state it in the contract |
| Does data cross regions? | Local replication may improve latency | Egress, lag, namespaces, retention, and residency |

Do not pick the prettiest diagram. Write down a concrete workload, freshness and availability promises, consumer count, data rules, capacity, and on-call owner; then compare the least expensive design that satisfies those conditions.

## 24. What the book’s example is meant to show

Examples 10-1 through 10-23 move from cloning the project and starting services, through installing/configuring Datagen and Debezium, inspecting topics/streams, building state from CDC, enriching it with a join, publishing schema/AsyncAPI, requesting/granting access, and creating a connector for a SaaS option. Example 10-23 combines a CDC connector for USERS with Datagen clickstream; the workflow creates lineage as it proceeds. Figure 10-12 shows a SaaS graph with fewer components; Figure 10-13 uses a SaaS stream processor with Pulsar in both domains. Figure 10-14 illustrates Redpanda as the source and Kafka as the destination through a processor, and mentions Kinesis as a possible source when that processor supports it.

These examples depend on platform capabilities; they are not a general portability guarantee. The book’s ksqlDB path needs a platform with offset semantics it supports, such as Kafka/Redpanda in the example; cluster linking is also tied to compatible Kafka versions. For a current deployment, check the official support matrix for the exact version. A SaaS processor can reduce the steps needed to build and publish a product, but it does not change the data-plane/control-plane boundary or remove lineage responsibilities. Figures 10-15 and 10-16 place SaaS Flink in the architecture and trace lineage from the source, through a join, to the destination cluster.

The lesson is not to memorize command names or products. Products have a lifecycle from source to consumer; access is a multi-step workflow; metadata and lineage should follow deployments; and topology must be chosen according to capacity, locality, security, and total cost. Infrastructure is useful only when domains can publish and consume data under a clear contract without learning every broker detail.

The chapter’s final message is to assemble existing streaming and metadata components into domain self-service. The goal is not to turn every team into a broker specialist: teams need enough streaming and SQL knowledge to create, publish, find, and use products, while the control plane handles repeated integration and operations. This is a design goal, not a promise that every deployment is easy or requires no security, data, or on-call skills.

## 25. Check your understanding

1. When should a consumer receive a local replica, and what costs come with it?
2. Why can shared clusters reduce broker costs while increasing security and coordination work?
3. How is installing a connector plugin different from running a connector instance?
4. Why are a topic and a registered schema not enough to call a stream a published product?
5. If a workflow is approved but replication creation fails, what status should it report?
6. Does a replica automatically inherit the producer’s retention, permissions, lineage, and deletion duties?

**Transfer answer.** Remaining coupling lives in shared contracts and services: schemas and semantics, identity, policies, catalogs, protocols, quotas, workflows, and SLOs. Domains may own their code and infrastructure while still agreeing on how consumers identify fields, request access, assess compatibility, and track failures. Reduce coupling by versioning contracts, limiting shared surfaces, clarifying ownership, automating checks, and allowing domains to replace the implementation underneath while honoring the same contract. Distributing runtimes does not automatically distribute organizational dependencies.

**Primary source:** *Streaming Data Mesh*, Chapter 7, physical PDF pp.141–162, and Chapter 10, pp.183–216. Current cross-checks: [Kafka Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [Kafka multi-tenancy](https://kafka.apache.org/44/operations/multi-tenancy/), [Confluent Cluster Linking](https://docs.confluent.io/platform/current/multi-dc-deployments/cluster-linking/index.html), [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/), [ClickHouse Kafka integration](https://clickhouse.com/integrations/kafka), [Apache Pinot Kafka ingestion](https://docs.pinot.apache.org/build-with-pinot/ingestion/stream-ingestion/import-from-apache-kafka), [Debezium PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html), [AsyncAPI 3.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0), [OpenLineage Job Facets](https://openlineage.io/docs/spec/facets/job-facets/), and [Run Facets](https://openlineage.io/docs/spec/facets/run-facets/).
