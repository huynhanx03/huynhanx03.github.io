---
title: "Data mesh: who owns data and who serves its consumers?"
category: "Messaging"
tags: ["data-mesh", "data-product", "domain-ownership", "streaming", "governance"]
description: "Understand data mesh through domain ownership, data products, self-service infrastructure, federated governance, and streaming choices."
updated: 2026-11-22
translationKey: "messaging/data-mesh-domains-and-data-products"
---

As a company grows, it adds applications and data sources. A central team may have to ingest data from many departments, repair each pipeline, and answer every analytics request. At first, putting data in one place helps people find it. Later, the central team becomes a queue: it must keep jobs on schedule while explaining what the data means, managing access, and repairing tables used by many groups.

Data mesh starts with questions about **who owns data and how to serve it**. The team that understands a dataset takes responsibility for turning it into a data product that other teams can discover, understand, and trust. A self-service platform lets that team work without building all of its own infrastructure; federated governance keeps products usable together.

A streaming data mesh is one way to implement these ideas using data streams. Streaming is the book’s architectural choice, not a requirement for a system to qualify as a data mesh.

## 1. A centralized data lake eventually meets an organizational limit

A company usually has two data planes. The **operational plane** contains databases and systems that serve transactions, applications, and customers. The **analytical plane** contains a lake, warehouse, or lakehouse where data from multiple systems is combined to find trends and support decisions.

The planes serve different purposes. Large analytical queries run directly against a transactional database can consume the CPU, memory, and I/O that an application needs to process orders. Data is therefore often copied to an analytical environment through ETL. Insights from that environment may then return to operational applications.

Problems arise when one team owns almost every pipeline and analytical table. Business teams understand their data, but must wait for the central group to integrate a source, change a schema, or grant access. As volumes grow, the central team prioritizes keeping jobs within their SLAs; explaining data lineage, quality, and usage rights can fall behind. Users receive a table without knowing when it was produced, who is responsible, or whether its definition is still correct. They lose trust in the data and in the analysis built from it.

Data mesh does not solve this by adding a Kafka cluster beside the lake. It changes how responsibility is divided: analytical data is organized around business domains that have people who understand and care for it.

## 2. Four principles work together to form a data mesh

A data mesh has four principles. The first two create products and responsibility; the other two help many teams work independently while remaining interoperable.

| Principle | Question it answers | What it does not guarantee by itself |
| --- | --- | --- |
| Domain ownership | Who understands and is responsible for this data? | Each team can invent incompatible standards |
| Data as a product | What does a consumer need to find, understand, and use the data? | Renaming a topic or table as a “product” |
| Self-service data platform | What tools let a domain build and operate its data product? | Every domain should build its own platform |
| Federated computational governance | Which shared rules must be enforced across products? | A central team must manually approve every change |

**Ownership** places responsibility close to the people who create and understand the data. A **data product** makes that responsibility visible through an interface others can use. **Self-service** lets a domain perform common tasks itself. **Federated computational governance** defines shared rules—identity, access, schema, metadata, and exchange—and has the platform enforce them.

The name “mesh” borrows an analogy from a service mesh: a platform layer can provide discovery, security, observability, and reliability instead of asking every application to implement them again. Figures 1-1 and 1-2 carry that idea through two decompositions: a monolithic application becomes smaller services, and a monolithic lake becomes domain-owned data products. This is an analogy about distributing capabilities and responsibility; a data mesh does not require sidecars or a copy of the service-mesh deployment model.

A data mesh is therefore not fully decentralized. Each domain builds and operates its products, but the rules that let products work together still need to be agreed. If every domain makes its own decisions without common terminology, schemas, access controls, or metadata, the result is many small silos instead of one large one.

## 3. A domain is a group of people and systems around related data

A domain is an area of data connected by a common purpose, object, or concept, together with the people and systems that create or maintain it. A retailer might have product, customer, sales, and inventory domains.

A domain has **input ports** for consuming data from others and **output ports** for publishing its own data products. Some domains only produce, some only consume, and some do both. A domain exists independently when it has its own business context and accountable owners; using another domain’s data does not automatically make a team a subdomain.

Ownership does not mean that a domain keeps its data private. The producing domain understands the source schema, data types, transformation rules, and quality limits. A consuming domain receives the published product through its contract instead of depending on the producer’s internal tables or implementation. The producer is accountable for what it promises; the consumer is accountable for using it in the right context.

In a streaming data mesh, these ports are often data streams. A stream is only a way to move data. It does not replace business boundaries, a team that owns the data, or an agreement between producer and consumer.

## 4. A data product should help another team use the data

A dataset is useful only if its consumer can find it, understand its meaning and limits, and use it for a real purpose. Data products should therefore be designed backward from the consumer’s question: what decision are they making, what level of detail do they need, how fresh must the data be, and through which interface will they consume it?

The book suggests that products should be easy to consume: clean according to stated rules, prepared for their use, able to provide adequate throughput, and interoperable with other products. Engineers should be able to build them with tools that do not require deep specialization in every system. A catalog makes products searchable, shows usage, security, schema, and lineage metadata, and provides a way to request access.

The book also uses SQL, YAML, and JSON as examples of a generalist skill set, so domain engineers do not need a highly specialized tool for every step. These examples express the platform’s accessibility goal; they are not a complete skills checklist or a universal requirement for every data product.

A useful contract does more than list column names. It states meanings, units, keys, when data is effective, how missing values are represented, promised quality and freshness, access rules, ownership, and version lifecycle. Consumers need to know who responds when an SLA is missed; producers need to know whether a change breaks existing readers. A clear contract reveals disagreement before it becomes an incorrect dashboard.

A data product is not simply a Kafka topic. It may be served as events, streams, files, relational tables, graphs, or APIs, as long as its interface and responsibilities are published. In Zhamak Dehghani’s architectural model, a data product is also treated as a deployable unit containing code, data and metadata, and the infrastructure needed to operate it. This view reminds us not to separate a pipeline from the data it produces and leave consumers to guess the rest.

## 5. Self-service still needs shared rules

A self-service platform provides standard paths for bringing in source data, transforming or enriching it, validating schemas, declaring metadata, managing access, and publishing products. Domain engineers can then focus on business data instead of solving every infrastructure problem first.

The goal is not to copy a central data engineering team into every domain. The platform provides shared capabilities; the domain still decides what its data means and who should use it. If tools are too specialized or every step requires a ticket, self-service exists only on a diagram.

At the task level, a domain may ingest from operational stores, then join, enrich, aggregate, or balance the data before publishing it. The authors picture self-service as “easy buttons” and repeatable workflows using simple tools, so generalist engineers can handle common data work without building a separate platform.

Federated governance aligns the things that make products interoperable: authentication and authorization, schema and serialization, metadata, data and metadata replication, and encryption or tokenization of sensitive data. Domain and platform representatives form shared decisions, then enforce them in tools or pipelines. A catalog and automated rules help domains remain autonomous while consumers can still discover and combine data.

In the book’s example, security between domains and data products includes both authentication and authorization; ACLs or role-based access control are possible implementations. The authors call self-service provisioning and deployment of products and their security **MeshOps**. This is their name for a platform capability, not a required term in every data mesh.

This discipline is similar to an API contract: domains do not need the same database or processor, but they must publish enough meaning and behavior for consumers to rely on. See also [event contracts and schemas](/en/notes/messaging/event-contracts-schemas-and-meaning/) and [data lineage and observability](/en/notes/messaging/data-observability-freshness-and-lineage/).

## 6. A data mesh is not every architecture with “data” in its name

The following approaches can share some goals, but they address different parts of the problem. The book notes that there is no complete agreement on the boundary between a data mesh and a data fabric; the table describes the author’s distinction, not a mandatory classification standard.

| Approach | Main focus | Difference to remember |
| --- | --- | --- |
| Data fabric | Connecting distributed data through metadata and a unified virtual/access layer | It may centralize platform capabilities, including low-code access; a data mesh also emphasizes domain ownership, people, and processes |
| Data gateway | Providing data abstractions, security, scaling, federation, and contract-driven development | It serves as a gateway; it does not establish ownership and product lifecycle by itself |
| Data as a Service | Serving data from its original source as a managed, consumable service through open standards, often as SaaS | It is a delivery model; a data mesh may use SaaS but does not require it |
| Data democratization | Helping nontechnical users find, access, and understand data for decisions | Fewer access barriers do not remove authorization, explanation, or quality controls |
| Data virtualization | Integrating and querying data across sources without moving it to a new storage location | It avoids another copy, but remote queries can be slow and load operational systems |
| Data replication | Moving a copy near consumers for processing | It costs storage and requires governance for lineage, access, freshness, and deletion |

The book’s opening data-fabric discussion on p.22 says the two approaches both care about governance and self-service, while presenting a fabric as a metadata-driven way to connect disparate datasets and tools into a more coherent access experience. The following pages develop the comparison; treat this as the authors’ framing, not a standardized boundary.

In this chapter’s design, a streaming data catalog brings products, metadata, governance, security, and self-service into one shared view. The authors say this extends beyond the scope they assign to a data fabric. That boundary belongs to the book’s classification: the authors also acknowledge that data-fabric terminology is unsettled, so this is not a universal definition of catalog products.

Figures 1-5 and 1-6 make the authors’ comparison more concrete: a fabric builds a shared access/virtualization layer over distributed sources; a mesh gives domain producers more control over managing and publishing products, often through coded APIs. The authors depict a data fabric as a subset of a data mesh. Read that as this book’s explanatory model, not as a set relationship agreed by every source or vendor.

In the book, a data gateway focuses on abstractions, security, scaling, federation, and contract-driven access. DaaS adds a managed service that serves source data through open standards, often on SaaS; Figure 1-7 shows applications and stores using that service. If data starts in an on-premises center and the service runs in the cloud, replication is still needed to place data in the SaaS environment, and its origin must remain clear. A gateway or DaaS can therefore be part of a mesh without replacing domain ownership.

The book’s p25 definition of data democratization emphasizes reducing gatekeeper queues and helping nontechnical users both access and understand data. Read access alone is not enough; people need descriptions, context, and a usable path. In real deployments, authorization boundaries still matter: the goal is to make permitted access easy to find and use.

Virtualization and replication make different tradeoffs. If a source and consumer are far apart, a direct query can pay network latency and compete with the operational application. Replication brings data near its consumers but creates another copy that must be protected, updated, and deleted. The two can be combined: replicate to a suitable region, then virtualize among systems within that region.

The book quotes an implementation viewpoint in which virtualization fits an on-premises setting where storage is expensive and networking is cheap, while replication becomes attractive when cloud networking costs more relative to storage. This is an economic assumption used to explain the choice, not a pricing law for every workload or provider. Measure transfer charges, latency, load on the source, freshness, and the cost of retaining another copy.

Within the original scope the book attributes to Zhamak Dehghani, a data mesh serves analytical use cases and does not require streaming; products may be delivered in batches or streams. This book deliberately extends the idea to data services/DaaS and chooses streaming for its implementation example. That is the book’s choice, not a requirement in the definition of data mesh.

For that choice, the authors favor a platform that retains data in a commit log, name Kafka, Redpanda, and Amazon Kinesis as possibilities, and focus their examples on Kafka and AsyncAPI. AsyncAPI defines an asynchronous API contract; separate tools in its ecosystem can generate documentation or code from a document. The document itself does not provide a catalog, ownership, data quality, or governance for the entire mesh.

## 7. Streaming lowers latency but does not automatically make a system real-time

In the book’s implementation model, a **streaming data mesh** is a data mesh whose products are served as streams. After extraction, data continues through transformations to the consuming domain without stopping in an intermediate store in the pipeline; the product remains in the stream until its retention expires. This does not mean the system stores no data: a commit log retains records for consumers to read and replay, and a consumer can persist its own output. The point is to avoid making every consumer wait for a scheduled write–read step in the middle of the path.

All four data mesh principles therefore have to appear along the streaming path:

| Principle | What it means when a product is served as a stream |
| --- | --- |
| Domain ownership | A domain puts its product in motion and remains responsible for it. |
| Data as a product | The domain makes data discoverable, trustworthy, and fit for use. |
| Self-service platform | Tools help a domain move data from source to consumer while preserving autonomy. |
| Federated computational governance | Shared rules allow access control, interoperability, and cross-domain use. |

For a continuous path, each ETL stage must support streaming: extraction publishes into the stream, a transformation engine processes data in motion, and publication lets consuming domains integrate the product. Adding Kafka to the middle of a batch pipeline does not by itself create a streaming data mesh.

Compared with a pipeline that waits for a scheduled batch, a continuous stream can deliver changes sooner. The book argues that one stream can serve both fresh-data and batch use cases; starting with streaming can avoid having to bolt on a real-time branch when that need appears. This is the authors’ architecture choice, not a reason to stream every workload. The benefit depends on how consumers group records, maintain state, and query history; streaming does not make every computation instantaneous or replace every analytical store.

That can help when operational data changes quickly, such as store-level inventory or new transactions. If model training data is stale compared with the data used for scoring, **training-serving skew** can make predictions less useful. A continuous stream can reduce the time gap between these datasets; it cannot guarantee that both sides use the same rules or model version.

“Streaming” also does not mean every computation finishes immediately. End-to-end latency depends on source extraction, network transit, batching windows, stateful processing, output storage, and how quickly consumers read. A stream processor may persist checkpoints or state stores for recovery; the important point is that processing need not wait for a scheduled batch to begin.

A stream product still needs retention. If data expires before a consumer recovers, the consumer may be unable to rebuild its state. Freshness, retention, replay, and slow-consumer handling must be designed together.

## 8. Writing every event to a lake can create a new bottleneck

In the book’s argument, a streaming platform already organizes data by partition and can support efficient access such as indexing. The exact mechanisms depend on the platform; for example, a Kafka partition is not a secondary index for every query. If data is taken out of the stream and written to an intermediate store before processing is complete, the team must again design partitioning, indexing, bucketing, or compaction so the next stage can read efficiently. If every event becomes its own file, the lake must track metadata for each one; this can increase memory pressure, object-storage requests, and query coordination. Parallel tasks can also become skewed, leaving a few tasks to process most of the data.

The authors warn that the volume of data and metadata requests can increase cloud costs tenfold. Treat that number as a warning about a particular situation, not a fixed multiplier for every lake or workload. The actual impact depends on file size, format, catalog, query engine, and storage design.

One solution is compaction: merge small files into larger ones. But compaction takes work and often delays data reaching a warehouse. It reduces later query costs while adding a step to the current SLA. This is a tradeoff between freshness and read efficiency, not a reason to ban lakes from streaming architectures.

Instead of writing every event as a final file, a system can group records by size or time, then publish a validated generation of data. If consumers need analytical queries or history, an organized persistent copy can still be valuable; the system must say whether the stream or lake is the interface and what freshness each promises. The note on [batch and stream processing for the same computation](/en/notes/messaging/batch-stream-models-and-data-integration/) covers windows, recomputation, and late data in more detail.

Reverse ETL, also called **data activation**, moves data or analytical results from the analytical plane back to operational applications. It can help when data is enriched or standardized in a warehouse, but ETL tools and warehouses are usually optimized for a downstream flow toward analytics, not for a customer application’s hot reads. Placing a warehouse between two tier-one applications can create a dependency on a system not designed for that request path. A mesh lets domains publish through defined interfaces so consumers can use multiple directions; an application can choose a suitable path instead of forcing everything through the warehouse.

## 9. Lambda and Kappa organize history in different ways

A **Lambda architecture** has two branches. The batch branch reads historical data and produces a complete but often delayed result. The streaming branch creates a fresher view, sometimes retaining state only for a limited period. The two results must be synchronized or merged; if the same logic is implemented twice, the branches can disagree.

For example, the batch store may be aggregated through yesterday while a real-time view holds recent events. A customer may appear in the streaming view but not yet in history, or only the newest version may remain in a materialized view. To answer a historical query for the latest state, the pipeline must combine both sources and decide which version wins.

A **Kappa architecture** simplifies this by using one event log as the source for current processing and historical rebuilding. When logic changes, a consumer can replay the log to create a new result instead of maintaining a separate batch branch. In exchange, the log must retain enough data, replay must finish in time, and the system must manage logic versions and rebuilt outputs.

The difference between Lambda’s two branches becomes clearer when they retain data for different periods. The book’s example can be read as follows:

| View | Example state |
| --- | --- |
| Batch history | Key 1 had `foo`, then `bar`; key 2 has `streaming`; key 3 has not been processed by the batch branch yet. |
| Real-time view | Key 1 keeps the latest value, `bar`; key 3 has just arrived with `data mesh`; key 2 has left the online store after its 24-hour retention period. |
| Synchronized result | Keep the latest version of key 1, while recovering key 2 from history and key 3 from the real-time view. |

The materialized view in this example keeps the latest value per key; it does not contain the full history. To produce the latest historical view, the system has to merge the real-time view with batch data, resolve duplicate keys, and determine which source has the newer version. This synchronization is extra work in Lambda in addition to maintaining two branches.

The book uses CAP to explain why historical and real-time branches may show different state. The phrase “choose two of three” can be misleading: during a network partition, a system must decide whether to complete every request or reject some operations to preserve strong consistency. Partition tolerance is not a switch a distributed system can turn off. Treat CAP as a constraint during a partition, not a fixed label for classifying every database as “CP” or “AP.”

The book’s CAP figure places several databases in regions of the diagram as an illustration. Do not use those placements as current classifications: behavior also depends on version, configuration, operation, and network failure. The durable lesson is the constraint during a partition and the specific choice a system makes between consistency and availability.

The book also says Kappa should balance data at the beginning of the pipeline. With reasonable partitioning and workload distribution, later stages can avoid some lengthy compaction and optimization; balancing after the data has become skewed leaves a few tasks as bottlenecks. This is a design direction for reducing extra work in the book’s pipeline, not a guarantee that every sink such as a lake or warehouse needs no storage optimization.

## 10. A log, event-driven design, and event sourcing are not the same thing

In the Kappa model, a log accepts new records at its end, and each record receives an offset. A topic is divided into partitions so multiple consumers can process data in parallel; offsets let a consumer resume after its last read or replay from a chosen position. A log may keep hot records on brokers and move older segments to a cheaper storage tier.

A commit log can retain enough data for a stream processor to perform stateful joins or aggregations across streams, then replay from an offset when it needs to rebuild a result. That is one reason Kappa needs a platform that can return historical data to consumers. If the team stores all history on brokers, it must add brokers and redistribute partitions; this also expands the resources needed in the hot tier. Tiered storage moves infrequently read data to object storage while keeping recent data near the brokers. With a cold tier, consumers must be able to request historical records from that storage layer, unlike a system that serves only the newest messages.

**Event-driven architecture** commonly uses events to announce that state changed so subscribers can act. **Event sourcing** uses a sequence of events as the source of truth from which state is built. A broker with long retention and replay helps build history-based systems, but replaying a log alone does not make a business system event-sourced: the team must define which events are authoritative, how corrections work, and how to rebuild state.

Figure 2-5 places event sourcing inside event-driven architecture. This framing helps distinguish an event-sourced system, which treats events as its authoritative history, from many event-driven systems that publish notifications for subscribers but keep primary state in another database. Using a broker or emitting events does not by itself make a system event-sourced.

A materialized view updates as data arrives, while an ordinary view calculates its result when queried. In Lambda, a materialized view may hold the latest value for each key, but it still has to be combined with batch history for a complete result. Historical relational joins can require repeated disk reads and writes; a stream can combine events as they pass through, but it still needs state, checkpoints, and recovery plans. Tiered storage is not free or universally available: Kafka 4.4 requires configuration and a RemoteStorageManager implementation, and current documentation lists limitations for compacted topics. Check the version, platform, and topic type before relying on tiered storage for historical replay.

## 11. Domain boundaries depend on sources, geography, and law

When identifying a domain, look first at the people and systems that produce the data. The team that understands the business, the application owners, the source, and the system’s location all influence the boundary. Production factors usually matter more than where a consumer uses the product. Consumers expect assurance about quality and reliability; producers are responsible for providing evidence for that promise. The book compares this to choosing produce at a grocery store: shoppers look for protection and origin labels that build trust, while farmers and distributors do the work to maintain quality.

Start with where data is created—the application, source database, business team—or with the group solving a business problem. These signals may not align, so the boundary still needs an accountable team with enough context. Long distances can make communication harder, lengthen the data path, and threaten an SLA; many processing tools are also not designed to span far-flung regions. In that case, an ingestion domain near the source can publish a product through the mesh for the original domain to consume. The source domain replicates the product across the distance and serves a local copy near the consumer; the consumer does not need to operate that topology, and the data still moves through a published product.

Geography also creates legal boundaries. Data sovereignty determines where data may be stored, transmitted, and used. A violation can affect an entire related dataset, not only the particular exposed records, so regional domain boundaries can help put governance in place before sharing. Metadata should record origin and mark sensitive attributes. When rules apply to only a few fields, encrypt, tokenize, obfuscate, or filter those attributes instead of blocking all data. Make rules configurable and independently deployable so teams can respond to changes without a large pipeline rewrite.

A hybrid cloud may keep on-premises and cloud systems in the same domain when security rules prevent on-premises endpoints from being exposed to other domains. The domain can replicate data and metadata from its data center to the cloud, enrich it there, and publish a product; consumers see the product and its lineage, not the protected topology.

Multicloud may improve resilience to a provider outage and let customers use services near them, but replication between clouds also costs money and adds latency. Copies may belong to one domain or several, depending on the use case. For disaster recovery, active-passive keeps one side mostly idle and typically moves all applications there after an outage; active-active uses both sides and moves only applications affected by a failure, but requires bidirectional replication and consistent state handling. In a mesh, a domain may publish a product from a standby database to reduce load on the active database, or read from either active-active database while accounting for replication lag. Analytics on another cloud may be a separate domain consuming products from operational domains. Not every application needs cross-cloud disaster recovery; choose according to promised availability, recovery time, and cost.

## 12. Domains, subdomains, and bounded contexts are related but different

A subdomain describes part of a business area. It does not always need to become a nested data mesh. A deep hierarchy can make catalog and metadata harder to manage; sometimes it is simpler to publish parent-child relationships as metadata so consumers know where a product belongs.

In the book’s model, a subdomain can appear as a regular top-level domain in the mesh, while its parent-child relationship remains metadata. Inheritance can make self-service tools easier to manage, but it adds implementation complexity. A separate subdata mesh may also require too much metadata and make discovery harder; a flat catalog with subdomain relationships in metadata is often simpler to maintain.

A shared domain can contain integration logic or data needed by several teams. Keep its scope small and its name general enough for those teams to understand. With ambiguous boundaries, people may argue about data ownership or edit the same model. Make boundaries explicit around purpose, process, data, and an accountable team, then publish the integration points between them.

For example, a retailer might have product and customer domains maintained by two teams with dedicated expertise. A sales domain consumes both products, combines them with transactions, and publishes sales data for analysis. Each domain needs an accountable Agile/DevOps team and integration points that other teams can understand. If a shared domain is needed for standardization, keep its purpose narrow instead of turning it into a central team that owns everything.

**Domain-driven design (DDD)** helps describe business models and rules. A domain model expresses the concepts and relationships needed for a problem; domain logic is the set of rules that make the domain meaningful. A **bounded context** is the scope where terms and models have consistent meanings. A **ubiquitous language** is a shared vocabulary that business experts and engineers use to discuss the problem.

A domain model brings together the ideas, knowledge, metrics, goals, and vocabulary of a problem, and describes the relationships among its concepts. This helps a team agree on the problem before committing to goals or solutions using conflicting terms. Domain logic explains why the domain exists and contains its business rules; entities express those rules through data and behavior. A **bounded context** groups related logic and complexity into one consistent scope. It can suggest a domain or subdomain, but it does not map one-to-one to a data mesh boundary. A **ubiquitous language** gives business experts and engineers shared terms; it helps engineers explain technical failures in business context and helps experts describe rules at a level engineers can implement.

DDD also emphasizes three practices: focus on the core domain and its logic, base complex designs on a domain model, and collaborate with domain experts. When teams disagree about shared data, the book summarizes four coordination patterns: **Separate Ways** accepts duplication when coordination costs more than sharing; **Customer–Supplier** lets the producer prioritize consumer needs through an agreement; **Partnership** has teams change a shared model together; **Conformist** has a consumer adopt the producer’s model when it cannot influence it, as with a vendor package. Each addresses a different dependency; none removes the need for agreement.

Choose **Separate Ways** when maintaining two models costs less than coordinating, while accepting the duplication. **Customer–Supplier** fits when a producer agrees to consider consumer priorities through an explicit arrangement; the teams may still disagree about ordering work. **Partnership** requires the teams to decide and change an integration model together. **Conformist** often appears when consumers have little influence over a producer, such as when they depend on an external package or an integration is too complex to control themselves. These are coordination patterns between teams, not four database designs.

In the book’s model, events and entities produced by a DDD application can become data and then be published as data products. When several domains need an account or employee concept, DDD helps clarify its meaning before the teams choose a shared product, governed copies, or contracts between separate models.

These concepts suggest where ownership may belong, but they do not map one-to-one. A domain, bounded context, team, service, and data product may be related without being the same object. Do not copy the organization chart into topics or services before understanding which business rules and changes belong together. See also [domains, bounded contexts, and event-driven communication](/en/notes/messaging/event-driven-topologies-and-data-ownership/).

## 13. Who maintains a product after it is published?

The book separates two roles, though one person may perform both.

A **data product engineer** moves data from operational databases into the platform, standardizes types to the data product model or a common format, cleans it, joins or aggregates it, and publishes the product. The engineer applies tokenization or encryption when regulations require it, preserves lineage—including recursive lineage from products in other domains—and maintains inherited governance for derived products. As usage grows, the engineer scales the pipeline and serving layer so more consumers can use the product without degrading its quality.

A **data product owner**, sometimes called a data steward, is a semi-technical role that understands who uses the product, how they use it, and whether they are satisfied. The owner grants access and ensures authentication, authorization, and governance meet security requirements; monitors throughput, performance, quality, and user satisfaction; sends usage metrics to the catalog and shared observability tools; and participates in federated governance decisions.

The owner also coordinates resource provisioning through self-service tools so the product has enough capacity to meet availability, SLA, and security needs. They manage versions, bugs, feature requests, publication, end of life, user feedback, cost, and chargeback. This is more than naming a product: the role ensures it has an operator and a clear lifecycle.

A product with an owner listed in the catalog but nobody on call is not truly owned. The team needs to know who detects an incident, responds to consumers, approves a change, and can publish a new version.

## 14. Tools are implementation choices, not the definition

The book lists tool categories: streaming platforms such as Kafka, Redpanda, Pulsar, or Amazon Kinesis; integration tools such as Kafka Connect; processors such as ksqlDB, Flink, or managed services; a Schema Registry; and a data catalog such as Apache Atlas or Amundsen. Chapter 1 favors platforms with a commit log for its streaming model. Kafka and AsyncAPI are choices in the book’s example, not requirements for a data mesh.

Each tool solves only part of the problem. A broker transports and retains records; a schema registry manages schemas; AsyncAPI describes a message-interface contract; a separate generator can produce documentation or code from that contract; a catalog helps people discover metadata; a processor transforms data. No single tool determines business meaning, ownership, SLA, or how to resolve a consumer’s request.

Choose tools by starting from the capabilities domains must provide themselves: onboarding a source, validating contracts, tracking lineage, managing access, replaying history, and observing quality. A shared platform is valuable when it reduces repeated work without forcing all domains to use the same internal data model.

## 15. Chargebacks need to measure the right kind of cost

When ownership is distributed, another question appears: who pays for a product? The book describes several allocation methods; no single method fits every organization.

| Method | How it works | Tradeoff |
| --- | --- | --- |
| Assign resources to a consumer | Assign specific instances or containers to the consuming team | Easy to limit services by team, but can over-provision; shared services may consume uncharged resources. Tight limits can also reduce a product’s SLA. |
| Meter by task | Measure network, vCPU, and memory for requests, then assign running-resource costs to products/tasks | Works with shared infrastructure and can be recalculated at different times, but needs reliable metering and allocation. |
| Split a fixed cost | Consumers agree to divide total domain operating costs by a fixed percentage | Easy to deploy because it needs no request-level metering, but spikes are hard to predict, inaccurate shares cause over/underbilling, and actual consumer usage stays hidden. |
| Attribute by product and resources | A control-plane monitoring tool measures usage and resources, then attributes costs to each product | Can support automated chargeback, but needs observability, clear units, and a clear cost model. |

If product cost is miscalculated, an owner may optimize for chargeback metrics rather than consumer experience. Publish the unit of measurement, billing interval, and treatment of shared costs. Before charging consumers, provide enough data for them to understand where the bill comes from.

## 16. Example: the Inventory domain publishes an inventory product

Suppose a store application records each inventory change in an operational database. The Inventory team understands SKU, location, available quantity, stock reserved for unpaid orders, and when each value takes effect. The Analytics team wants to know which stores can ship a product immediately.

Inventory is the producer. It extracts changes, defines the fields, checks that quantities follow business rules, attaches timestamps, and publishes an inventory product. The catalog shows the owner, field meanings, schema, access request, freshness, and SLA. Analytics is the consumer: it reads through the contract, combines the product with its order data, and owns its interpretation of the reporting metric.

If Analytics needs updates within seconds, a stream may fit. If the report runs only each night, a batch or snapshot may be a better choice. If the Inventory database is in a distant region, the team may publish a product near the consumer instead of sending every query across the network. If two domains calculate quantity differently, they must resolve the definition and lineage; changing from batch to Kafka does not resolve a semantic mismatch.

### Change one condition

Suppose ownership moves from the Inventory team to the Platform team while the schema stays the same. The contract alone is not enough. The handoff must assign responsibility for quality, SLA, on-call, access, catalog, lineage, versioning, incident response, and budget. Consumers need to know who decides when “available to ship” changes meaning. If the owner’s name changes but decision rights and operational duties do not move, the product has no accountable owner.

## 17. Check your understanding

1. Is a Kafka topic with a schema enough to call it a data product? What else does a consumer need?
2. When is virtualization better than replication? What changes if the source is in a distant region?
3. Why does a data mesh distribute ownership but still need shared governance?
4. Lambda has batch and streaming branches; what does Kappa simplify, and what does it require for retention and replay?
5. If an owner changes but the contract stays the same, which responsibilities must be transferred?
6. A consumer wants a tighter SLA than the source can provide. Should the domain change the contract, the pipeline, or both?
7. A source is far from its consuming domain. When should the team create an ingestion domain, and who remains responsible for the replicated product?
8. When should a subdomain relationship stay in metadata? Which kinds of dependency do Separate Ways, Customer–Supplier, Partnership, and Conformist address?
9. How do the engineer and owner divide responsibility for lineage, access, SLAs, observability, and chargeback?

**A useful way to answer:** trace the producer, contract, consumer, data origin, and operator. A schema standard does not say that data has the right meaning or is fresh enough. Replication reduces long-distance reads but creates another copy to govern. Kappa reduces duplicate computation paths but needs historical logs and replay capacity. An ownership handoff transfers decision rights and operational duties, not just a catalog entry.

## 18. Further reading and source scope

This note draws on *Streaming Data Mesh: A Model for Optimizing Real-Time Data Services*, Chapters 1–3, PDF pp.15–56. The chapters introduce data mesh, streaming data mesh, Lambda/Kappa, event logs, domain boundaries based on sources and organization, data sovereignty, hybrid and multicloud deployments, DDD, domain roles, tooling, and chargebacks.

These references distinguish the original ideas from current implementation choices:

- [Data Mesh Principles and Logical Architecture — Zhamak Dehghani](https://martinfowler.com/articles/data-mesh-principles.html): the four principles and data products in the original data mesh model; this is the author’s account, not a technical standard.
- [Apache Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/): local/remote tier configuration and current implementation limits.
- [AsyncAPI 3.1.0 Specification](https://www.asyncapi.com/docs/reference/specification/v3.1.0): the structure for describing channels, messages, and operations; [AsyncAPI Generator](https://www.asyncapi.com/docs/tools/generator): separate tooling that uses a document to generate documentation or code from templates.
- [Gilbert and Lynch: Brewer’s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf): the CAP conditions when a partition occurs.

This note does not require Kafka, claim that every workload needs streaming, or say that domains and teams must have one-to-one boundaries. SLA thresholds, retention, chargebacks, and data rules must follow consumer needs, applicable law, and operational capacity.
