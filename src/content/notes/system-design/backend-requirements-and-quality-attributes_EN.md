---
title: "Set Backend Requirements Before Choosing an Architecture"
category: "System Design"
tags: ["system-design", "backend", "requirements", "workload", "reliability", "scalability"]
description: "Start backend design with workload, latency, reliability, cost, and the ability to change; understand why every architectural choice has trade-offs."
updated: 2026-11-28
translationKey: "system-design/backend-requirements-and-quality-attributes"
draft: false
---

When ticket sales open, thousands of people may choose seats, pay, and wait for confirmation at the same time. If we begin by asking, “Should we use microservices or which database should we choose?”, we have picked components before understanding what the system must do. First we need to know which operation must always be correct, how load arrives, how long buyers can wait, which failures are acceptable, and what it will cost the organization to run the system.

The first two chapters of *Designing Data-Intensive Applications, 2nd Edition* build this way of thinking. Chapter 1 shows why a backend often combines several data systems, and why choosing cloud, one machine, or many machines involves trade-offs. Chapter 2 turns wishes such as “fast,” “reliable,” and “scalable” into questions we can measure: what shape does the workload have, where does response time begin and end, which failures must the system tolerate, and how will people operate it?

This note is about framing the problem and seeing its trade-offs. Deeper mechanisms such as replication, sharding, cross-service transactions, and stream processing belong in their own notes; here we establish why they might be needed.

## Data-intensive describes the main challenge, not only data size

An application is **data-intensive** when managing data is one of the primary challenges in building it. This does not simply mean that its database contains many rows. The team may need to store and process large volumes, manage changes, keep data consistent during failures or concurrent access, and keep services available.

In a **compute-intensive** system, the difficult part is often dividing a very large computation into parallel work. These labels describe the challenge that dominates the design; they are not mutually exclusive boxes. A product can have difficult data-management needs and expensive computations. Find the real constraint before choosing what to optimize.

## Frontends, backends, and state between requests

A **frontend** is client-side code that runs in a browser or provides the interface for a mobile app. A **backend** is server-side code that handles requests on behalf of many users. A frontend may keep some data on the device; a backend commonly reads or writes a database and may use a cache or other data system.

A backend handler is often reached over HTTP or WebSocket. If it is **stateless per request**, it does not rely on the handler’s memory to remember a previous request after it finishes the current one. Information needed by a later request must be kept on the client or in server-side data infrastructure. So “stateless” does not mean the application has no state: the state still exists, but somewhere it can be retrieved instead of only in the memory of the call that just ended.

## A backend often combines different data workloads

A service may need to store order state, find products by keyword, return results quickly from a cache, react to new events, and summarize years of history by month. These tasks all involve data, but they do not necessarily fit the same storage or query model.

A database stores state so the application or another service can read it later. A cache keeps a result that can be recomputed in order to reduce read time. A search index organizes data for keyword search or filtering. Stream processing reacts to new changes; batch processing summarizes data accumulated over a period. Application code often connects these systems and decides which data is written first, which copy is authoritative, and which copies can be rebuilt.

This does not mean every backend needs all of these components. If one database handles the current requirements well, adding a cache, search service, or queue only creates more state and more failure paths to operate. The goal is to recognize when the actual workload calls for a different capability.

## OLTP and OLAP answer different questions

Compare two requests. A buyer wants to know the status of order ord-42. An analytics team wants to calculate each store’s revenue for the month and find which products are often bought together. The first request looks up a small number of specific records; the second scans and aggregates many records.

| Common characteristic | OLTP — transactional operations | OLAP — analytics |
| --- | --- | --- |
| Users | Application users or other services | Analysts, data scientists, dashboards |
| Reads | Many small queries, often by key | Fewer queries that scan many rows and aggregate them |
| Writes | Create, update, or delete individual records as activity happens | Load batches or consume event streams |
| Queries | Mostly defined by the application | Often ad hoc, to explore data |
| Data view | The latest state | History and trends over time |
| Machine-to-machine example | Check whether an action is authorized | Detect fraud or abuse patterns |
| Illustrative scale in Table 1-1 | Gigabytes to terabytes | Terabytes to petabytes |

These are common patterns, not absolute boundaries. The data volumes are examples from the book’s table, not thresholds for classifying a system. The book also says the meaning of “online” in OLAP is unclear; it may emphasize analysts exploring data interactively rather than only running predefined reports.

An analytics system may serve a live user-facing feature; a database may support both transactions and analytics. But the two workloads put different pressure on data, schemas, storage, and latency. Running a large scan on the database that is processing payments can make buyers wait, even though both queries are valid.

Here, the book uses **transaction** loosely for low-latency reads and writes; the precise definition and guarantees of a transaction are discussed later. OLTP commonly looks up a small number of records by key, then creates, updates, or deletes records in response to user actions. OLAP commonly scans many records to count, aggregate, or find trends.

In an OLTP system, an application usually defines and controls the set of operations. If every user can run arbitrary SQL against an operational database, they may read data they are not allowed to see or run an expensive query that affects other users. Analysts may also be barred from the operational network for security or compliance reasons. An analytics system often needs more freedom because analysts cannot predict every question they will ask.

This split also creates different roles. **Business analysts** prepare reports to support decisions; **data scientists** look for insights or build data-driven product features. They usually read operational data and may create derived datasets rather than changing the original data. **Data engineers** connect operational and analytical systems and take responsibility for broader data infrastructure; **analytics engineers** model and transform data so analysts and data scientists can use it more easily.

## Warehouses, lakes, and HTAP address analytics in different ways

A company may operate several systems: a website, in-store sales, inventory, HR, and suppliers. Querying all of those operational databases directly for reports creates three problems: data is scattered across silos; schemas are optimized for OLTP rather than analytics; and analytical queries can compete with application users for CPU, memory, or I/O.

A **data warehouse** gathers copies from operational systems in a place organized for analytics. Data may be extracted, transformed, and then loaded (**ETL**), or loaded first and transformed inside the warehouse (**ELT**). Cleaning and standardizing data helps reports use consistent meanings. A warehouse commonly serves business intelligence through SQL.

Not every source lets us query its database directly. If the data belongs to a vendor’s SaaS product, we may only be able to retrieve it through an API; a pipeline can use a data connector to call that API and bring a copy into the warehouse. The book names Fivetran, Singer, and Airbyte as connector examples at the time it was written. These illustrate an integration approach; they are not a current product ranking or recommendation.

For a data scientist, a relational warehouse is not always convenient. They may need to turn a table into numerical features for a model or extract topics and sentiment from text or images. Such transformations often require custom code that is not easy to express in SQL.

A **data lake** is a central place for copies of data that might be useful for analysis, usually collected from operational systems through ETL. It stores files without requiring every source to share one format, model, or relational schema: these might be records in Avro or Parquet, text, images, videos, sensor readings, sparse matrices, feature vectors, or genome sequences. This flexibility lets each group transform data for its own questions; file storage on object stores can also cost less than relational storage.

In some architectures, the lake keeps raw input and acts as an intermediate stop before data is loaded and transformed into a warehouse. “Raw data is better” means preserving the input so it can be transformed appropriately later; it does not mean raw data is clean, understandable, or safe for everyone to use. The less schema imposed at ingestion, the more important it becomes to manage catalogs, quality, access, and the meaning of each copy.

**HTAP** (hybrid transactional/analytical processing) aims to let one system handle both transactions and analytical queries. It can help when an application needs both low-latency updates to an individual record and aggregation over many rows. Some HTAP systems still have separate OLTP and analytics components behind one interface; HTAP does not automatically replace a warehouse that combines data from many operational systems.

Real-time product analytics systems such as Pinot, Druid, or ClickHouse illustrate analytical systems that can ingest ongoing data and answer product queries quickly. Traditional warehouses often load in batches and optimize query throughput. Treat these names as examples of workload categories discussed in the book, not as a current ranking of tools.

A data lake is not the end of analytical data management. Teams must also operate pipelines and manage access, quality, and privacy requirements across the copies they create. Analytics input can arrive as event streams rather than only files and tables: scheduled file reruns may be enough for periodic reports, while event processing can help a system react within seconds to fraud or abuse. Data can also flow back to operational systems (**reverse ETL**), for example when an analytical model is deployed to provide recommendations. These are data-flow boundaries; stream-processing and ML deployment mechanisms belong in specialist notes.

## Distinguish the source of truth from data that can be rebuilt

A **system of record** holds the authoritative, canonical version of data. When new data arrives, such as user input, the application writes it here first. Each fact is usually represented once, often in a normalized schema to avoid updating the same fact in several places. If another copy disagrees, the system of record determines the correct value.

A **derived data system** receives data from a source and transforms or processes it for another way of reading. If a derived copy is lost, it can only be rebuilt if the source and the required transformation rules remain available. A cache is an easy example: if it has no value, an application can read from the underlying database. Search indexes, materialized views, denormalized values, warehouses, transformed representations, and models trained on data can also be derived. They are redundant, but often necessary to make reads faster or to view one source in several ways.

Analytics systems are usually consumers of derived data; an operational service may own a primary database and also use derived indexes or caches for common reads. A database, storage engine, or query language is not inherently a system of record: that role depends on how an application uses it. When the source changes, a process must update the derived copy. Many databases assume an application uses only one database, so propagating changes across several systems needs deliberate integration.

## Choose cloud or self-hosting based on workload and capability

The choice between building or renting is a spectrum, not a binary decision. An organization may write and operate its own software; install open-source or commercial software itself; rent virtual machines but manage the database; or use a service that a provider operates through an API.

Separate two questions: who builds the software, and who deploys and operates it. Work that differentiates the organization may be worth building in-house; routine, non-core work may fit a provider.

| Choice | What the team still owns | Common trade-off |
| --- | --- | --- |
| Build and operate in-house | Design, deployment, upgrades, and operations | More control; more internal effort and skills required |
| Buy software and self-host | Installation, configuration, maintenance, and operations | No need to build the software, but infrastructure remains yours |
| Use a managed service or SaaS | Integration, configuration, access, cost, and exit planning | Less machine management; control depends on the API and provider |

Cloud can save time when a team lacks operational experience with a system, when demand changes sharply over time, or when capacity must scale up and down quickly. A provider may build operational expertise across many customers. But cloud is not automatically cheaper: for a stable workload, a team that already knows how to operate the system, and hardware used consistently, self-hosting may be more economical and allow workload-specific tuning. Count staff, incident response time, storage, data transfer, usage-based charges, migration, and the cost of leaving a provider.

Analytics is a clear example of variable demand: one large query may need many compute resources in parallel for a short time, after which they sit idle until the next query. The cloud makes it easier to return unused compute; predefined reports can be queued and scheduled to smooth demand, while interactive queries are harder to predict. For a small dataset, the economic benefit of scaling resources may be less significant.

Renting a service also trades control for convenience. A needed feature or level of customization may be unavailable; when the service has an incident, we depend on the vendor’s response; and the available logs or operating-system details may not be enough to investigate a performance issue. If the API is incompatible with alternatives, vendor lock-in makes migration expensive. Data-location rules, provider price changes, or a discontinued service can also constrain the architecture.

With a managed service, the team may not be able to patch the software or keep using an old version when the provider changes its product. Hardware control may matter for workloads with extreme latency sensitivity, such as high-frequency trading. Risk also depends on where the provider operates: a conflict between countries may affect service access, while privacy and security rules require trust in how the provider protects data.

Organizations can therefore use a hybrid approach: put workloads that fit on managed services while self-hosting parts that need unusual features, control, or latency. Cloud is a deployment option; it does not mean that every existing or specialist system belongs in a public service.

So the useful question is not “Is cloud better than self-hosting?” It is: for the expected workload, current skills, required control, team time, and exit plan, which option offers an acceptable trade-off?

## Cloud-native systems change the boundary between storage and operations

In a traditional system, a machine often runs the program and has the disk that stores its data attached to it. A cloud-native system may separate compute from storage: compute machines can be replaced or scaled independently, while data lives in a separate storage service. A local disk may then be only a temporary cache; if the virtual machine is replaced, that cache can disappear while the source data remains in the storage service.

Cloud-native architecture is not just software running on a cloud VM. Self-hosted systems commonly use CPUs, memory, a filesystem, and an IP network; some workloads also need GPUs or RDMA. IaaS provides VMs with allocated CPU, memory, disk, and bandwidth. They are often quicker to provision and come in more sizes than physical machines, but the team still administers the operating system and database. Cloud-native systems compose lower-level provider services into higher-level data services. A higher-level abstraction reduces work when it fits the use case; otherwise, composing lower-level parts gives more control and more responsibility.

Cloud-native designs aim for benefits such as faster recovery, more flexible compute scaling, support for larger datasets, or better performance on the same hardware. These are goals that depend on the design and workload, not properties every cloud service automatically has.

Table 1-2 in the book illustrates two groups of products. These are examples from that edition, not a current ranking or recommendation.

| Workload | Self-hosted examples in the book | Cloud-native examples in the book |
| --- | --- | --- |
| OLTP | MySQL, PostgreSQL, MongoDB | AWS Aurora, Azure SQL DB Hyperscale, Google Cloud Spanner |
| OLAP | Teradata, ClickHouse, Spark | Snowflake, Google BigQuery, Azure Synapse Analytics |

Traditional disks are often treated as durable; RAID can keep copies across several disks attached to the same machine. A cloud VM’s local disk may become inaccessible when an instance fails or is replaced, so cloud-native systems often treat local disks as short-lived caches. A persistent virtual disk is a remote block device that can be attached to another instance; it lets traditional disk software run, but adds overhead and turns each I/O operation into a network call. Network latency or glitches therefore affect the application’s read and write path directly.

Object storage such as S3 is suited to large objects or files, from hundreds of kilobytes to gigabytes. Its API is simpler than a typical filesystem and should not be treated as a POSIX file that can be updated arbitrarily in place. Individual database rows or values are usually much smaller, so a cloud database may manage small values in another layer and store larger blocks containing many values in object storage. These layers have separate lifecycles, failure modes, latency, and costs.

Cloud services also commonly use **multitenancy**: multiple customers share hardware managed by the same service. This can raise resource utilization and help a provider scale, but isolation must prevent one customer from reading another’s data or slowing them down.

When compute and storage are separate, data often travels over a network to the place where analysis runs. The choice to put data and compute together or in separate services therefore affects transfer volume, latency, and cost.

Cloud reduces the work of managing individual machines; it does not remove operations. DevOps/SRE emphasize automating repeatable work, using replaceable VMs or services, updating applications frequently, learning from incidents, and preserving organizational knowledge. A provider manages its infrastructure; customers still choose and connect services, secure applications and libraries, monitor load, investigate incidents, and plan migrations. A managed service may continue serving users when one machine fails, but teams still need to understand the service’s actual availability commitment and fault model. Capacity planning therefore becomes partly financial planning, and performance optimization is also tied to cost optimization. Teams need to know what resources are used for, which quotas they may approach, and how bills grow with queries, transferred bytes, or compute time. Integrating services often lacks complete common standards and can require manual work.

## Distribution solves some limits and creates new problems

A distributed system consists of multiple nodes communicating over a network. Distribution may be needed because clients run on different devices; data and compute live in separate services; the system must keep working when a machine, network, or datacenter fails; load exceeds one machine; users live in different regions and need nearby service; workloads need different hardware; or regulations require data to be stored and processed in a particular location. When demand changes sharply, cloud resources can scale up or be returned instead of always keeping one machine large enough for peak load. For flexible batch jobs, time and place with cleaner energy can also influence a design.

For example, an object store may use machines with many disks but few CPUs; analytics may need more CPU and memory; model training may benefit from GPUs. This is a reason to match compute to workloads, not a recommendation that every system needs several machine types.

Each reason has a cost.

If each service has its own database, keeping data consistent across sources becomes an application problem. A distributed transaction is one possible technique, but it is rarely used in microservices because many databases do not support it and it makes services more dependent on one another.

Many workloads still run well on one machine or one database. A single node is often cheaper, easier to understand, back up, and debug than a cluster; modern CPUs, memory, and disks are capable enough for many applications. The book gives a single-threaded program outperforming a cluster with more than 100 CPU cores as an illustration that communication and coordination can cost more than the compute that was split up; this is not a machine-sizing rule. DuckDB, SQLite, and KùzuDB are examples of single-node databases in this edition. Distribution should not be added without a specific limit it solves. The notes on [service communication](/en/notes/network/api-communication/) and [ACID](/en/notes/database/acid/) cover network failures, retries, and transactions in more detail.

Once a system is distributed, observability helps a team locate a slowdown instead of merely seeing that the final request was slow. Metrics show overall trends; logs and events describe individual occurrences; and a distributed trace links one request across several services to show how long each step took. OpenTelemetry, Zipkin, and Jaeger are tracing-tool examples named in the book; see the note on [observability, SLOs, and incident reasoning](/en/notes/system-design/observability-slos-and-incident-reasoning/) for signal details and incident investigation.

## Microservices and serverless address organizational problems in their own ways

A microservice is a later refinement of service-oriented architecture (SOA): an application is split into services with clear purposes and APIs, each with a responsible team. Clients commonly call servers over a network, often using HTTP. The [API communication note](/en/notes/network/api-communication/) explains REST and RPC in more detail. A good boundary can let a team deploy independently, choose resources for its workload, and change its implementation without forcing clients to change. Each service usually owns its database; if several services modify one shared schema, that schema is effectively part of their API, and one team’s queries can slow another team down. This approach can be used on-premises as well as in the cloud.

But more services mean more deployments, observability, alerts, tests across integrated environments, authentication, versioning, and API compatibility work. A contract change can break an old client; the failure may only appear after an update reaches staging or production.

Operating many services also needs release processes, resource allocation, logs, health monitoring, and alerts for the on-call engineer. Kubernetes is one example of a platform that coordinates this work. API contracts also need a way to be described and evolved; OpenAPI and gRPC are examples that help clients and servers understand the same interface. They reduce some integration risk, but they do not make a breaking change safe if a team removes or changes a field that a client uses. The notes on [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/) and [microservice operational problems](/en/notes/system-design/microservice-growing-pains-and-governance/) cover these trade-offs in more detail.

Serverless/FaaS delegates more machine provisioning and request-based scaling to the provider. Instead of deciding when to start or stop each VM, an application can pay for code execution time or usage. In exchange, runtimes may have time limits, execution environments may be constrained, cold starts may occur, and each invocation still runs on a server. The term “serverless” is also used for some autoscaling services, such as BigQuery and Kafka offerings. It describes a usage and operations model; it does not mean servers have disappeared. The specialist note on [serverless event handlers](/en/notes/system-design/serverless-event-handlers-and-boundaries/) explains handler constraints in more depth.

High-performance computing (**HPC**) or a supercomputer offers another comparison. It often optimizes compute-heavy scientific jobs such as weather forecasting, climate modeling, molecular dynamics, complex optimization, or solving partial differential equations. These jobs run in batches and checkpoint their state so they can resume after a node fails; sometimes the whole job stops while the node is repaired. Cloud services usually need to keep serving users. HPC may use shared memory and RDMA for high bandwidth and low latency among users who trust one another; cloud services commonly serve mutually untrusted organizations and therefore need resource isolation, encryption, and authentication. Cloud networks often use IP/Ethernet in Clos topologies designed for high bisection bandwidth; supercomputers may use mesh or torus networks for known communication patterns, with nodes located close together. Different trust assumptions, communication patterns, geography, and availability goals lead to different network and failure-handling designs. Large analytics workloads can learn from HPC, but its priorities differ from those of an online request-serving system.

## Data affects people’s rights and lives

Architecture decisions about personal data affect more than storage and latency. They can influence who is approved for a loan, invited to an interview, flagged for fraud, or shown particular recommendations. Social media can influence how people encounter news and form political opinions, with possible effects on elections. The book uses criminalized behavior as an example: a trip to an abortion clinic or a person’s IP-address logs over time can reveal approximate location. Retaining such data can create real danger for users; a breach can also bring reputational damage, legal liability, and fines, while governments or police may compel companies to hand data over. Every team that designs or operates such a system needs to consider these effects.

Laws and policies may set requirements for purpose, access, retention period, processing location, and deletion. For example, the GDPR includes purpose limitation, data minimization, storage limitation, and a qualified right to erasure with specific conditions and exceptions. California and the EU also have separate privacy and AI laws. In some industries, payment processors must follow PCI standards and are evaluated frequently by independent auditors. Enterprise customers may ask vendors to undergo a third-party SOC 2 audit. These laws and standards have different scopes; choosing a technology or holding a certificate does not prove every part of a system complies.

An erasure request exposes an architectural problem: a record may have been copied into append-only logs, backups, a warehouse, a cache, or a training dataset. The system needs to know where data has propagated and whether it can be deleted, have access restricted, or be regenerated. Storing data costs more than the storage bill: it creates risks of exposure, legal costs, reputational damage, and harm to users. **Data minimization** (sometimes called *Datensparsamkeit*) asks the reverse of “store everything in case it may be useful later”: collect and retain data only for a clear purpose and for as long as that purpose requires.

Business benefit must be weighed against the needs and safety of the people represented in the data. This responsibility is not limited to legal or security teams: everyone who designs, builds, or operates a system needs to recognize that data decisions can affect other people’s lives.

Data-intensive systems can also affect access to jobs, loans, or public services. The Post Office Horizon case illustrates the human cost when people and institutions treat a system’s output as unquestionable evidence. A responsible design asks who can challenge a result, how long evidence is kept, how corrections propagate, and who bears the harm when the system is wrong.

These are architectural questions because retention, auditability, deletion, model lineage, access control, and correction paths must be considered before data is distributed across copies and derived systems. The legal references below are primary sources; this note does not determine whether a specific implementation complies with a law.

### Chapter 1 closes with four recurring trade-offs

The chapter summary brings its choices together in four connected points:

1. Operational and analytical systems serve different access patterns, audiences, and questions. Warehouses and lakes therefore receive data from operational systems through ETL, and their internal layouts should fit the queries they need to serve.
2. Neither cloud nor self-hosting wins in every situation. Cost depends on context; cloud-native approaches are changing system architecture, for example by separating compute from storage.
3. Cloud systems are inherently distributed, but distribution brings its own costs. If one machine can meet the requirements, do not add more machines just because it seems like the modern next step; Chapter 9 examines these challenges in depth.
4. Data architecture is shaped by business needs and privacy regulation. There is no general recipe for translating legal requirements into technical design, so the rights and risks of the people represented in the data must stay in view as later decisions are made.

This is a map of questions to weigh, not four rules for choosing technology. The answer depends on workload, users, cost, operational capability, and the consequences of retaining data.

## Turn wishes into requirements we can verify

“The system must be fast, reliable, and scalable” is not enough to choose an architecture. A useful requirement names the user-visible outcome, the workload conditions, the measurement point, the target, and the failure conditions. For example, “95% of seat-availability reads complete within the agreed response-time objective during the measured ticket-sale peak” is more useful than “the database is fast.” The actual target must come from product needs and measurements; this note does not invent one.

Functional requirements describe what the system does: reserve a seat, charge a buyer, show an order, or allow a user to cancel. Quality attributes describe conditions under which it must do that work: response time, reliability, capacity, cost, security, or maintainability. These attributes can conflict. A stronger redundancy target adds infrastructure and operational cost; more synchronous checks can improve certainty but increase latency and make the request depend on more services.

One requirement can be written as a testable hypothesis: “At a load of `L` requests per second and read/write ratio `R`, p99 seat-reservation latency stays below `T`; under a database fault in the fault model, no seat is issued twice and service recovers within `D`.” Product needs, operational data, and service agreements must determine `L`, `R`, `T`, and `D`; an architect should not guess them. Security is also a quality requirement, although this note only places it in the list and does not replace a security review.

These goals can conflict. A cache can reduce read latency while making seat availability staler. Replication can help serve requests after a machine fails but requires a decision about when a record counts as committed. An additional service can clarify team ownership but add network calls and failure modes. Before choosing components, record which goals are mandatory, which are preferences, and what must never happen.

A shared baseline still needs service-specific overrides. Newman gives the example of a reporting system that runs only twice a month: it might tolerate a day or two of downtime, while an e-commerce website might justify blue/green deployment to limit downtime. These are examples for weighing trade-offs, not default configurations. Ask users what happens when a service is unavailable, what service level they actually need, and what cost they accept to get it. If users cannot yet state a measurable target, explain the choices and consequences so the requirement can be agreed on.

The book makes latency concrete with an example target of a 90th-percentile response time under two seconds at “200 concurrent connections per second.” That wording mixes two quantities: **the number of active concurrent connections/requests** and **the rate of new requests per second**. Separate them in a real requirement and include both when each matters. Also name the measured operation, percentile, start/end points, and load conditions; a percentile without its workload is not enough to choose an architecture.

Availability and durability should also be described in terms of what users need protected. A system may tolerate a certain period of downtime, but an online service needs to know whether the current request can be answered; a report of downtime hours remains useful for later operational analysis. For data, the book contrasts session logs that may need retention for a year or less with financial transaction records that may need to be kept for many years. Retention duration alone does not say whether acknowledged data survives a failure; state retention and acceptable data loss separately.

Targets are not checked only before release. The book recommends performance tests under representative load and ongoing production monitoring; production observations show whether the real workload continues to meet the agreed conditions.

Separate three kinds of statements:

- **Requirement:** a product or organization commitment that the system must satisfy.
- **Assumption:** something used for design because evidence is not yet available, such as a predicted peak or a service’s failure rate.
- **Measured evidence:** observation from production, a representative test, or an authoritative data source.

An estimate must not quietly become a fact. Record who owns each assumption and what measurement would confirm or replace it. Before choosing components, define the failure budget: which failures can the user tolerate, for how long, and with what visible outcome? “Reliability” has no useful meaning without a boundary such as an operation, time period, or user impact.

## Model the workload before talking about scale

Load is not one number. It might be measured as requests per second, gigabytes of new data per day, or shopping-cart checkouts per hour; for a variable quantity, the peak—such as simultaneous online users—may matter more than its average. Also describe the read/write ratio, cache-hit rate, items per user, and the difference between common and extreme cases. The same 100 MB per second might come from hundreds of thousands of small requests or a few very large ones; each creates different costs and limits.

The same average throughput can hide very different conditions. A steady 1,000 requests per second differs from an average of 1,000 with brief bursts of 20,000. A small query repeated often differs from a rare query that scans terabytes. A celebrity account or popular event can concentrate access on one key even when total traffic looks moderate.

The goal is usually to keep performance within the service requirements while minimizing operating cost. If doubling resources lets a system handle twice the load without changing performance, that is **linear scalability**. Economies of scale or a better distribution of peaks can sometimes handle twice the load with less than twice the resources. More often, cost grows faster than linearly: with a larger dataset, the same write may require more work than when the dataset was small.

## A social timeline shows why fast reads can require many writes

The book uses a simplified social network to make the trade-offs concrete; the example ignores ads, suggested posts, and other extensions. Its data model has three tables:

| Table | Example fields | Meaning |
| --- | --- | --- |
| `users` | `id`, `screen_name`, `profile_image` | Accounts and display information |
| `posts` | `id`, `sender_id`, `text`, `timestamp` | A post, its author, and when it was created |
| `follows` | `follower_id`, `followee_id` | Which account follows which |

To build a user’s home timeline, the service joins `follows` to `posts` for the followed accounts, joins `users` for author details, sorts newest first, and returns at most 1,000 posts:

```sql
SELECT posts.*, users.*
FROM posts
JOIN follows ON posts.sender_id = follows.followee_id
JOIN users ON posts.sender_id = users.id
WHERE follows.follower_id = :current_user
ORDER BY posts.timestamp DESC
LIMIT 1000;
```

`:current_user` is an illustrative parameter; the actual bind syntax depends on the database driver. The query must find recent posts from each followed account and merge those lists by time. It is an understandable starting design, not yet a design that will be fast at large scale.

The scenario uses illustrative workload assumptions: 500 million posts per day, about 5,800 per second on average, with spikes as high as 150,000 per second. A user follows 200 accounts and has 200 followers on average, but the distribution is highly skewed: most people follow only a few accounts, while some celebrities have more than 100 million followers. The assumed product goal is for followers to see a new post within five seconds.

One simple design has an online client run the query again every five seconds (**polling**). With 10 million users online at once, these checks create `10,000,000 / 5 = 2,000,000` timeline queries per second. If each timeline combines posts from about 200 accounts, that can require `2,000,000 × 200 = 400,000,000` sender-post lookups per second. A user following tens of thousands of accounts makes their individual query even more expensive. This is arithmetic for the book’s scenario, not a forecast for every social network.

Instead of asking clients to poll, the server can push new posts to followers who are online. We can also precompute a timeline for each user: when someone posts, find their followers and add the post to each follower’s timeline, like delivering mail to separate mailboxes. When a user opens the app, the service returns the prepared timeline; the client can subscribe to a stream of new posts added to it.

The trade-off is extra work on every post because a timeline is derived data that must be updated. **Fan-out** is the number of downstream deliveries generated by one original post. At 5,800 posts per second and 200 followers on average, fan-out creates about `5,800 × 200 = 1,160,000` timeline writes per second—still far fewer than the lookups required by polling. During an event-driven spike, timeline deliveries can be queued so the system temporarily shows posts later, if the product accepts that delay.

Two kinds of skew need different handling. If a user follows a very large number of accounts, their timeline may receive posts faster than they can read them; the book notes that a system may drop some timeline writes and show a sample. By contrast, dropping a post from a celebrity with millions of followers is not acceptable. One option is to store celebrity posts separately and merge them into the timeline when it is read instead of writing a copy into millions of timelines. This reduces fan-out but makes reads more complex and still needs substantial infrastructure.
## Throughput and response time answer different questions

**Throughput** is how much work the system completes per unit of time: requests per second, records per second, or bytes per second. **Response time** is how long a user or client waits for one request. A system can have high throughput and still respond slowly to each user.

As utilization approaches capacity, requests spend more time waiting in queues. If a service has capacity for 1,000 requests per second and arrivals are nearly 1,000, a small burst can create a queue that takes a long time to drain. If arrivals stay above capacity, the queue grows without bound until something times out or fails. A service that handles an average of 10,000 requests per second does not therefore guarantee that users receive answers quickly when load repeatedly approaches that limit. Adding retries to an overloaded service can increase load further, creating a feedback loop, retry storm, or metastable failure that persists after the original burst has subsided.

Controls include exponential backoff with jitter, bounded retries, circuit breakers, token-bucket rate limiting, load shedding, and backpressure. Each has a contract: a rejected or delayed operation must have a meaningful outcome, and retries need a safe identity when repeating a request could cause a duplicate effect. These controls help manage overload; they do not increase the underlying service capacity by themselves. The [service communication note](/en/notes/network/api-communication/) goes deeper into deadlines, retries, and uncertain outcomes.

## Measure response time from the client and inspect the tail

**Response time** is the complete elapsed time the client sees; it includes delays throughout the request path, not just handler code. **Service time** is the interval when the service is actively processing; **queueing delay** is the time a request waits for a resource before it can be processed. The book uses **latency** as a general term for time when a request is not actively being processed; **network latency** is the time the request and response spend traveling through the network. A handler can run for only a few milliseconds while the client sees a slow response because the request waited for a CPU or a packet waited to be sent.

Response times vary from request to request because of context switches, packet loss, garbage collection, page faults, or a slow request holding a worker longer than the next one. An average hides this shape. If 99 requests finish in 20 ms and one takes five seconds, the mean and median tell very different stories.

Sort response times from fastest to slowest. The **p50** is the median: half the requests are faster and half slower. If `p50 = 200 ms`, about half finish before that point and half take longer. **p95** is the threshold at or below which 95% complete (for example, a p95 of 1.5 seconds means about 95 of 100 requests finish before that point and the remaining five take at least as long); **p99** and **p99.9** expose a slow tail that users with large datasets or complex request paths may encounter. The remaining tail still matters: a slow response can time out or trigger a retry.

Tail latency becomes especially important when one request waits on many services in parallel. If the user-visible result requires every dependency, the slowest dependency can determine the overall response. Figure 2-6 shows seven backends responding in roughly 76–143 ms except for one call that takes 487 ms; the user-facing request must still wait for that slow call. A small fraction of slow calls can therefore affect a larger fraction of final requests. The exact effect depends on dependency count, latency distributions, and whether calls are truly independent; measure the dependencies the request actually needs from the client side.

Percentiles should be computed from an appropriate histogram or distribution. Averaging p99 values from different instances does not give a meaningful system p99; aggregate observations or histograms before calculating the percentile. For a time window, state the window and which workload observations it includes.

## SLOs and SLAs are measurable targets, not promises that a system is “fast”

An **SLO** (service-level objective) is an internal or customer-facing objective such as a target for availability or latency over a defined period. An **SLA** (service-level agreement) is a contractual commitment that may specify remedies when the provider misses a target. The terms are sometimes used differently by organizations, so a document should define them explicitly.

Latency affects user experience, but measuring how “slower” turns into how many users leave or how much revenue changes is harder than it may seem. The book contrasts several historical studies with very different results; at the time of writing, newer data from those companies did not appear to be publicly available:

| Study discussed in the book | Reported result | What to keep in mind |
| --- | --- | --- |
| Google, 2006 and Google, 2009 | One report associated search time increasing from 400 to 900 ms with a 20% drop in traffic/revenue; the later study reported about 0.6% fewer searches per day after a 400 ms increase | The different results do not support a universal rule |
| Bing, 2009 | A two-second increase in page load time was associated with 4.3% lower ad revenue | This was tied to a particular product and study design |
| Akamai | A cited study reported that a 100 ms increase could accompany conversion falling by up to 7% | The same study also found very fast pages associated with lower conversion; fast 404 pages and failure to separate page content from latency make causation unclear |
| Yahoo | After controlling for search-result quality, the study reported 20–30% more clicks when results arrived at least 1.25 seconds faster | This remains a result from that product and experiment |

These are historical examples in the book, not forecasts or targets for our product. To learn whether latency changes a particular behavior, measure that behavior in the product’s workload and design an experiment that avoids confounding content, errors, or user groups.

For a latency objective, state which operation is measured, where timing starts and ends, which requests count, the measurement window, and the percentile. “p99 under 300 ms” is still incomplete unless we know whether it is client-observed, which workload is included, and what happens to errors and timeouts. Values such as “p50 below 200 ms,” “p99 below one second,” or “99.9% success” are examples of how to express a target, not standards for every application.

Percentiles are not additive and should not be averaged across services. A user-facing SLO also needs the whole request path, not a collection of independent promises. A fast internal database does not guarantee a fast user request if the client waits on authentication, payment, and a search service too.

## Reliability means continuing to behave correctly when something fails

### A fault is a component problem; a failure is a service problem

A **fault** occurs when one part stops working correctly: a disk fails, a machine stops, or an external dependency becomes unavailable. A **failure** occurs when the system as a whole no longer provides the service users need or misses its SLO. The same event can be a failure at one layer and only a fault at a larger one. A single disk has failed; if the larger system still has a usable copy, it has a fault that the service may tolerate.

### Fault tolerance always names a fault model

A **fault-tolerant** system continues to provide its specified service when a defined set of faults occurs. If one component can fail and thereby stop the entire system from meeting its requirements, that component is a **single point of failure (SPOF)**. A useful requirement states which faults are in scope, how many can happen concurrently, what data must survive, and what degraded behavior users can accept. Fault tolerance does not mean tolerating everything: a system might survive two disk failures or one of three nodes stopping, but it cannot serve users if every node is down.

The social-network timeline example makes the requirement concrete. If the machine fanning a post out to followers stops midway, another machine must take over without missing posts that should be delivered or delivering them twice. The book calls this an *exactly-once semantics* problem and examines it later; adding a spare machine alone does not guarantee the outcome.

Sometimes faults should be induced deliberately to exercise recovery paths. **Fault injection** might kill a process without warning to check that the system handles it correctly. **Chaos engineering** uses scoped experiments to increase confidence in fault-tolerance mechanisms. This matters because many serious bugs come from poor error handling. Experiments need boundaries and safeguards for users. Some faults are better prevented than tolerated: once an attacker has accessed sensitive data, that event cannot be undone in the way a failed machine can be replaced.

## Hardware, software, and people create different failure patterns

### Hardware failures become routine at sufficiently large scale

Disks, power supplies, RAM, CPUs, machines, and entire data centers can fail. The figures below are estimates cited by this edition to explain the shape of the risk; they are not guarantees about current equipment or predictions for a particular cluster:

- The book cites **2–5% annual failure rates for magnetic hard drives**. At 10,000 drives, that corresponds to roughly one drive failure per day on average. Rates may improve with newer hardware generations, but faults remain frequent at large scale.
- For **SSDs**, the cited annual device-failure rate is about **0.5–1%**. Some small bit errors are corrected automatically, but uncorrectable errors can still occur roughly once per drive per year, even on fairly new drives; the book notes that this rate is higher than the corresponding magnetic-disk error rate.
- Power supplies, RAID controllers, memory modules, and other components fail too, though the cited data shows them failing less often than hard drives.
- The book cites about **one machine in 1,000** with a CPU core that occasionally computes an incorrect result. Such an error may not crash a process; it can return a wrong value. RAM can flip bits because of random events or physical defects. Even with ECC, more than 1% of machines may see an uncorrectable memory error in a year according to the cited data; some pathological access patterns can also flip bits with high probability.
- A power outage or network misconfiguration can make a data center unavailable; fire, flood, or an earthquake can destroy one. The book also mentions a solar storm as a rare event that could damage power grids and long-distance network cables.

On a small system, replacing faulty hardware may be enough. At large scale, failures happen often enough to become part of normal operations, so the design needs to say which faults should recover automatically and which require an operator.

Newman recalls a Google rack where disks were attached with Velcro so they could be removed and replaced quickly. The anecdote illustrates the mindset “components will fail, so make recovery ordinary and fast”; it is not a hardware-installation prescription for every system.

### Redundancy works best when failures are independent

One response to hardware faults is **redundancy**: RAID spreads data across disks so one failed disk need not cause data loss; a server can have dual power supplies and hot-swappable CPUs; a data center can use batteries and diesel generators. These measures can keep a machine running, but they help only if the spare components do not fail for the same reason.

Correlated failures still happen: multiple disks may share a problem, or an entire rack or data center may lose power or network access. Two nearby copies are less independent than copies in geographically separated locations. An **availability zone** is a cloud provider’s grouping of resources that are physically co-located; resources in the same zone are more likely to fail together than resources in another zone. A distributed system can therefore tolerate the loss of a machine, rack, or zone, but it must know how to move work and preserve correct data.

Multiple nodes also allow a **rolling upgrade**: patch the operating system by restarting one node at a time while the others keep serving. A single-server system usually needs planned downtime to reboot. In exchange, the team must operate a multi-node topology and verify that handoff actually works.

### Software faults are often correlated across replicas

Hardware failures are often relatively independent: one disk failing does not necessarily make the other disks fail immediately. Software faults are often **more highly correlated** because many nodes run the same code and version. They are harder to anticipate and tend to cause more system failures than uncorrelated hardware faults. Identical replicas do not help if the same condition triggers the same bug on all of them. The book gives several patterns:

- A bug can take down multiple nodes at once. On June 30, 2012, a leap second triggered a Linux-kernel-related bug that caused many Java applications to hang and affected several Internet services. Some SSD models also had a firmware bug that made drives fail suddenly after exactly 32,768 hours of operation.
- A runaway process can consume a shared, limited resource: CPU, memory, disk space, network bandwidth, or threads. A large request might use enough memory for the operating system to kill the process; a client-library bug might send far more requests than expected.
- A dependency may slow down, stop responding, or return corrupted data. Interactions among systems can also create emergent behavior that is not visible when each system is tested in isolation.
- A **cascading failure** occurs when a problem in one component overloads and slows the component that calls it, then brings down the next component in turn.

These faults may remain dormant until an unusual set of circumstances occurs. Then an assumption about the environment—usually true, but not always—stops being true. There is no single fix for systematic software faults. The book recommends examining assumptions and interactions, testing thoroughly, isolating processes, allowing them to crash and restart, avoiding feedback loops such as retry storms, and measuring, monitoring, and analyzing production behavior.

### People and operational structures are part of reliability

People design software and operate the systems. Adaptability helps them handle new situations, but actions can also be unpredictable and cause failures despite good intentions. One study of large Internet services cited by the book found that operator configuration changes were the leading cause of outages; hardware and network faults played a role in only 10–25% of the cases studied. That is a finding from that study, not a rate for every team.

Calling an incident “human error” and asking people to be more careful ignores the sociotechnical system in which they work. Repeated testing—including property testing over random inputs—along with quick rollback, gradual rollout, clear monitoring, observability tools, and interfaces that encourage the right action can limit the impact. These measures cost time and money; organizations often prioritize revenue-generating features. When a preventable mistake occurs, blaming the last person to touch a button does not explain what the organization failed to invest in.

**Blameless postmortems** encourage everyone involved to share what happened without fear of punishment. The team can then identify changes needed in processes, tools, priorities, incentives, or operating conditions. Avoid both simplistic answers such as “Bob should have been more careful” and extreme reactions such as “rewrite the backend in Haskell.” The goal is to understand how the system and organization actually work, then improve them using evidence.

### Reliability can protect users’ assets and rights

Bugs in business applications can reduce productivity or create legal risk; an e-commerce outage can cost revenue and reputation. For many products, an outage lasting minutes or hours may be tolerable while permanent data loss or corruption is catastrophic. If a photo application’s database is corrupted, can users restore family photographs from a backup?

The book uses the **Post Office Horizon** scandal in Britain to show the social consequences. From 1999 to 2019, hundreds of branch managers were convicted of theft or fraud because accounting software reported shortfalls; many convictions were later overturned after software bugs became clear. The author connects the tragedy to an assumption in English law that computers operate correctly and computer-generated evidence is reliable unless there is evidence to the contrary. Software engineers know systems can contain bugs, but that knowledge is little comfort to people who were wrongfully convicted, lost their freedom, went bankrupt, or suffered serious harm. Software affecting someone’s work, money, or rights cannot be treated as correct merely because it printed a number.

Sometimes a team may accept lower reliability to reduce development cost, such as when prototyping a product for an unproven market. That can be a reasonable decision if the team states what is being simplified, what consequences may follow, and what must improve before real users depend on the product.

## Scalability is the ability to handle a particular kind of growth

Scalability describes a system’s ability to cope with increased load. A system that works today may degrade as concurrent users grow from 10,000 to 100,000, from one million to ten million, or as it processes much more data. So “Does X scale?” is missing a condition. State the kind of growth, the options for handling it, the resources required, and when the current architecture is likely to reach its limits based on a credible projection.

Not every product should prepare for very large scale from the start. A new product with few users usually benefits from a simple, flexible design that can change as the team learns what customers need. Optimizing for hypothetical load may waste effort; worse, it can lock the team into a difficult-to-change design before the growth direction is known. As usage rises, operational evidence shows which bottleneck is worth solving.

If operational data shows a bottleneck, there are several approaches:

- **Scale up / vertical scaling:** move to a larger machine with more CPU, memory, and disk. Individual CPU cores are no longer getting much faster, so systems often add cores instead of waiting for one core to become twice as fast. This is simple while the workload fits on one node, but a machine with twice the hardware may cost more than twice as much, and bottlenecks can keep it from handling twice the load.
- **Shared memory:** multiple processes or threads on one machine use the same RAM; threads in one process can access the same memory. This avoids network communication between nodes, but they contend for buses, locks, and internal resources; cost also grows faster than linearly when moving to a larger machine.
- **Shared disk:** several machines with separate CPU and memory access the same disk array over a fast network, typically through NAS or SAN. Some data warehouses have used this arrangement; contention and coordination or locking can limit scale.
- **Shared-nothing / scale out:** each node has its own CPU, memory, and disk, and nodes coordinate in software over a conventional network. It can scale close to linearly, use hardware with a good price/performance ratio, add or remove resources as load changes, and improve fault tolerance by spreading across data centers or regions. In exchange, it usually requires explicit **sharding** and careful handling of distributed-system complexity.

A cloud database that separates compute and storage through a specialized storage service resembles shared-disk in some respects, but it does not necessarily expose a filesystem or block device like NAS/SAN. A specialized API for database workloads avoids some scaling limits of traditional shared-disk systems; the interface and storage mechanics determine how it works, not its name.

## Design for growth without creating complexity too early

There is no “magic scaling sauce” that works for every workload. 100,000 requests per second, each 1 KB, is very different from three requests per minute, each 2 GB, even though both move about 100 MB per second. Access patterns, latency, state, bursts, and data skew determine the bottleneck. An architecture suited to today’s load will often not handle ten times that load automatically.

One useful principle is to divide a system into parts that can work largely independently, though it is difficult to know what should stay together and what should be separate. This is the underlying idea behind microservices, sharding, stream processing, and shared-nothing architectures. Smaller components help when each can operate independently without making data flow or responsibility harder to understand.

For a fast-growing service, the architecture may need reconsideration at each order-of-magnitude increase in load. Planning more than one order of magnitude ahead is usually not worthwhile because product needs change too. If a single-machine database meets the requirements, it is usually preferable to a complicated distributed setup. Autoscaling helps when demand is hard to predict; with steady, predictable load, a controlled schedule may create fewer operational surprises. A system with five services is simpler than one with fifty; practical architectures often mix approaches instead of forcing everything into one model.

## Maintainability means being able to operate, understand, and change the system

Software does not wear out like a mechanical part, but the runtime environment, dependencies, and product requirements keep changing; bugs also need to be fixed. **Most software cost usually comes after its initial development**: fixing defects, keeping systems operational, investigating incidents, adapting to platforms, supporting new use cases, paying down technical debt, and adding features.

Any system valuable enough to last will eventually become an older system that someone else must maintain. It may use technologies few engineers still understand, such as mainframes or COBOL; institutional knowledge about why it was designed a certain way can disappear when people leave. Fixing earlier mistakes is also common. Because computer systems are intertwined with the human organizations they support, maintenance is a people and organizational problem as well as a technical one.

### Operability helps operators understand and control the system

**Operability** makes it easier for an organization to keep a system running smoothly. Human operating practices and processes matter at least as much as tools; skilled operators can sometimes work around incomplete software, while even good software cannot run reliably in a poorly operated organization.

At a scale of thousands of machines, automating maintenance is essential. But automation has two sides: there will always be rare situations requiring human intervention, and those are often the most complex cases. More automation therefore requires operators with the skills to handle cases the system cannot understand. An automated system that goes wrong may be harder to diagnose than one that asks an operator to perform some actions; the right level depends on the application and organization.

Good operability makes routine work easy so the team can focus on higher-value tasks. A data system should:

- Let monitoring track key metrics and observability tools explain runtime behavior.
- Let one machine be taken down for maintenance while the rest of the system keeps serving.
- Provide clear documentation and a predictable operating model: “if I do X, Y will happen.”
- Offer sensible defaults while allowing administrators to override them when needed.
- Heal itself where appropriate while allowing operators to control system state when necessary.
- Behave predictably and minimize surprises.

### Simplicity reduces the cost of understanding and changing software

Small projects can be delightfully simple; as they grow, they can turn into a “big ball of mud.” Complexity slows down everyone who maintains the system, overruns budgets and schedules, and increases the chance of bugs because hidden assumptions, side effects, and unexpected interactions are easy to miss. Reducing complexity makes systems easier to reason about, but there is no single objective measure of simplicity: a complex implementation may have a simple interface, while a small implementation may expose many internal details to its users.

One way to reason about complexity is to separate **essential** complexity inherent in the problem from **accidental** complexity caused by tooling limits. That distinction is not fixed either; it can shift as tools evolve. A good abstraction hides unnecessary implementation details behind an understandable interface, can be reused, and can improve quality across the applications that use it. A poor abstraction hides state without reducing what readers have to guess.

High-level languages hide machine code, CPU registers, and system calls. SQL hides on-disk and in-memory structures, concurrent requests from other clients, and inconsistencies that may appear after a crash. Design patterns and domain-driven design create abstractions for particular applications; DDIA focuses mostly on general-purpose abstractions such as transactions, indexes, and event logs, on top of which an application can use DDD.

### Evolvability makes change easier as requirements move

Requirements rarely stand still: teams learn new facts, new use cases appear, business priorities change, users request features, platforms are replaced, laws and regulations change, or growth forces architectural changes. Agile provides organizational ways to adapt; test-driven development and refactoring are technical practices for code that changes often. DDIA looks at agility across a system made of several applications or services.

**Evolvability** describes how easily a data system can change as requirements change; it is closely tied to simplicity and abstraction. Simple, loosely coupled systems are usually easier to modify than complex, tightly coupled ones. A major risk is **irreversibility**: if a migration to a new database fails and cannot return to the old one, the stakes are much higher than for a change with a rollback path. Reducing irreversibility preserves options and makes experiments safer.

## Trace a ticket sale from requirements to architecture

Suppose a product sells tickets for an event. These are assumptions for this example, not numbers or conclusions from the book:

- A buyer can select a seat, create a reservation, pay, and receive a result.
- A seat must not be successfully sold to two people.
- Load arrives in a burst when sales open; peak size, read/write ratio, and user distribution must come from measured tests or a credible forecast before capacity is chosen.
- Buyers need to know the final state; “request received” must not be presented as “ticket confirmed.”

Work through the design in this order:

1. **Define the invariant.** A seat has at most one valid reservation; payment and ticket state must be traceable to a request identity. This is a correctness requirement, not merely a speed target.
2. **Define the workload.** Measure page loads, seat-map reads, reservation attempts, payments, retries, and the difference between a popular event and a less popular one. An average does not replace a peak.
3. **Define the experience.** Set a client-observed response-time objective, separate reservation waiting from secondary work such as email, and choose a relevant percentile. Do not take a number from another system without evidence.
4. **Choose data ownership.** The database that owns reservation state is the system of record. A cache can serve the seat map quickly, but its data may be stale and cannot alone prove that a seat is available.
5. **Separate work that can happen later.** If the buyer accepts a “processing” state, email, reporting updates, or some post-processing may be asynchronous. Reserving a seat still requires a rule that determines who owns it.
6. **Choose sufficient scale.** Start with the fewest components that meet load-test results, the fault model, and the team’s operational ability. Split services or distribute data only when independent throughput, latency, ownership, or failure requirements justify it.
7. **Define degraded behavior.** If the payment provider is slow or overloaded, unbounded retries must not create more load. Return a meaningful status, retain the request identity for lookup, and do not issue a ticket from an unconfirmed result.

The output of an initial design is not a diagram with many boxes. It is a set of assumptions and measurable targets, a clear system of record, and decisions with reasons that can be revisited later.

## If the response-time target changes, the synchronous choice can change

**Initial condition:** the product requires the buyer to receive the final result of a seat reservation in the request. The reservation flow must wait for the authority that decides seat state; a cache response is insufficient if it may be stale. The API needs a clear deadline, but a timeout does not prove that the reservation rolled back—the client may have missed the response after the server completed. The request needs an ID that can be queried or an idempotency mechanism.

**Change one condition:** the product now accepts an immediate “request received” response, with the final result delivered later. We can move some work to a queue to smooth a burst and report the state afterward. The client needs an operation ID, a way to check the result, and distinct states for “processing,” “ticket confirmed,” and “failed.” Delaying the response does not remove the seat-reservation invariant; it changes the experience and where work occurs in the flow.

Therefore, latency is not simply “the lower the better.” It determines which steps must finish during the request, what may happen later, and which outcome must be guaranteed before replying to the user.

## Check your decisions

This chapter connects four quality attributes in one design decision: measure performance through response time and percentiles; describe load before discussing scalability; define the faults a system must tolerate to meet reliability needs; and keep the software operable, understandable, and changeable. No single architecture is right for every workload. Familiar building blocks help a team choose a suitable design and revise it as new evidence appears.

- A report scanning several years of data is slowing down purchases. This is a reason to examine OLTP/OLAP workloads and the option of separating analytics, not to add CPU before measuring.
- A handler forgets data after returning an HTTP response. Does that erase a saved order? No, if the needed state was written to the client or server-side data infrastructure; stateless describes how the handler processes requests.
- A system has a lot of data, but its hardest problem is parallelizing a huge computation. Is data volume alone enough to call it data-intensive? No; look at the dominant design challenge.
- A seat-availability cache returns a seat that already has a reservation. Which copy is the system of record, and which write path decides ownership?
- A request times out after sending a payment. Does the client know that the payment did not happen? No, unless the contract provides that guarantee; a retry needs a request identity or idempotency.
- Every node has the same bug and corrupts the same kind of request. Will identical replicas provide independent failure modes? No.
- A new service lets another team deploy independently but adds three network hops and a database. Weigh ownership benefits against latency, consistency, and operational work.
- Can a database migration return to the previous version? If not, it is a hard-to-reverse change and needs a data-protection plan before execution.

## Sources and scope

The full body of Chapter 1, *Designing Data-Intensive Applications, 2nd Edition*, PDF pp.25–55, was read; p.56 is blank. The full body of Chapter 2, pp.57–80, and its reference pages, pp.81–88, were read. Figures 1-1 and 1-2, Tables 1-1 and 1-2, and Figures 2-1 through 2-6 were inspected. Examples, figures, and numbers are paraphrased in the context of this note; the social-network numbers are the book’s illustrative calculation. The note focuses on workload and quality attributes. Detailed database implementation, transactions, replication, sharding, protocols, and stream processing are routed to their corresponding in-depth notes.

Legal sections are limited to framing architectural requirements and do not determine whether a particular design complies with a law. Privacy statements were checked against official texts; applicability depends on the situation.

## References

- *Designing Data-Intensive Applications, 2nd Edition*, Chapter 1, “Trade-Offs in Data Systems Architecture,” PDF pp.25–55; Chapter 2, “Defining Nonfunctional Requirements,” PDF pp.57–80; references pp.81–88.
- Sam Newman, *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.225–227: assuming components can fail, setting service-specific quality targets, and measuring them in tests and production.
- [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/)
- [EU Artificial Intelligence Act, Regulation (EU) 2024/1689 (consolidated through 27 July 2026)](https://eur-lex.europa.eu/eli/reg/2024/1689/2026-07-27/eng)
- [California Consumer Privacy Act Regulations (effective January 1, 2026)](https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf)
- Further reading: [Service communication: HTTP APIs, RPC, and network failures](/en/notes/network/api-communication/), [ACID: what does a transaction protect?](/en/notes/database/acid/).
