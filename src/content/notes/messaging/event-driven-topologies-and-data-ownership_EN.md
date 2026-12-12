---
title: "Event-driven topologies and data ownership"
category: "Messaging"
tags: ["messaging", "event-driven", "microservices", "data-ownership", "domain-driven-design"]
description: "Follow a business requirement across domains, teams, services, and event streams to understand who owns data, who may use it, and how asynchronous architecture changes dependencies."
updated: 2026-11-07
translationKey: "messaging/event-driven-topologies-and-data-ownership"
draft: false
---

A store starts with one application for managing orders. Orders, payments, and reports live in the same system, so the team can retrieve data easily. Then Analytics wants its own dashboard, and the company reorganizes into Orders, Billing, and Analytics teams. The same questions follow: who may change each piece of data, where will a new team get it, and will one change force several teams to deploy together?

This is a problem of **boundaries and communication paths**, not merely a choice of Kafka or whether to create another service. We will move from domains to bounded contexts, from team structure to application topology, and then follow one event through its producers and consumers. Event-driven architecture can reduce direct connections and let teams use one another’s data, but it does not erase dependencies on meaning, schemas, ownership, or freshness. Bellemare’s preface also warns against reducing the architecture to asynchronous messages replacing request/response: supporting technology and the way an organization communicates through data both shape the topology. He places this shift in the context of distributed, fault-tolerant brokers that can handle large volumes of events at high speed, combined with demand for near-real-time processing of large-scale data. Containerization and on-demand compute provisioning made it easier to host, scale, and manage many microservices. This is the technological context the preface gives for why these designs became practical, not a guarantee that event-driven architecture is automatically fault tolerant, scalable, or simple to operate.

[Messages, commands, events, and contracts](/en/notes/messaging/messages-commands-events-and-contracts/) distinguishes an intention from a fact that has already occurred. [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) explains how a broker delivers and retains records. This note focuses on why those boundaries exist and how they relate to domains, teams, and data.

## 1. Architecture is a communication graph

A system has components and connections between them. A component may be a module, service, database, team, or business department; a connection may be a function call, HTTP request, database query, event, or data handoff.

Counting services does not tell us whether the architecture is easy to change. A large application can have clear module boundaries, while several small services can act like one distributed application if they must call one another for every operation. We need to look at both **nodes** and **connections**, then ask which responsibilities they represent.

## 2. A domain and its subdomains start with business problems

A **domain** is the problem space a business must deal with: customers, rules, processes, vocabulary, and external conditions it has to account for. It can be wider than what the company currently focuses on. A **subdomain** is a narrower responsibility within the domain, such as sales, inventory, or customer support; a subdomain can also be treated as a smaller domain when we need to analyze it further.

A subdomain is not automatically a service or a team. It helps us recognize groups of rules that belong to different parts of the problem. We can keep dividing a subdomain until its responsibilities are concrete enough for a team to handle and implement independently; this is a way to find useful boundaries, not a rule to create one service for every branch. If we mistake the boundary, we may group two responsibilities only because they use the same database, or split one responsibility into several services only because it has many tables.

## 3. A domain model is a useful representation, not a copy of reality

A domain model selects the concepts and rules needed to achieve a business goal. An order in a Fulfillment system may be modeled around packing status, while a Finance system sees the same order through receivables and reconciliation.

A model is an abstraction of a domain: it keeps the concepts and properties that help with a business goal, so it is part of the solution space rather than a complete copy of the world. We refine it as the domain or priorities change. We should not assume that one representation is right for every team. Two systems can talk about the same customer but need different fields, rules, and lifecycles.

## 4. A bounded context gives meaning a boundary

A **bounded context** is a logical boundary for a consistent model: it defines which inputs, outputs, events, requirements, processes, and data models belong to a subdomain. That boundary directly affects how microservices communicate. A context is usually designed to serve part of a domain; existing systems, technical debt, or third-party integrations can keep it from lining up perfectly with a subdomain.

A context is not automatically the same thing as a service, database, or team. These boundaries are often aligned to clarify ownership, but the right size depends on delivery, organization, and business needs. A bounded context is a boundary for a model; services and teams are ways to implement it.

## 5. Keep related work inside a context and reduce cross-boundary connections

A context has **high cohesion** when its internal rules serve closely related responsibilities. If most decisions require several different contexts, every change needs broad coordination and it becomes harder to identify who is accountable for the outcome.

Connections between contexts should be few and have clear contracts. “Few connections” does not mean “no data sharing.” It means that a change inside Orders should not force Billing to understand Orders’ private table layout. The two can still depend on an `OrderPlaced` event if they agree on what it means and when it is published.

## 6. Boundaries should follow changes in the business

Business requirements change: how fees are calculated, how refunds work, or how customers are classified. A technical detail such as an API layer or database layer may change without changing the business requirement. Organizing teams by technical layers can therefore split one business capability across several groups.

For example, if an API team owns every endpoint while a database team owns every schema, changing a payment flow requires the two teams to coordinate and schedule together. If a Billing team owns the capability from interface through storage, it can make and release decisions within its scope. That model asks each team to cover more skills; in return, responsibility and the path for change are clearer.

Imagine two independent business requirements. When each team owns both the application logic and data for its requirement, it controls the full path of change. If the organization splits teams into application and data layers, one requirement creates an explicit dependency between two technical teams and an implicit dependency between the business requirements they both serve. Business-aligned boundaries may duplicate some logic or data; sharing them to avoid repetition creates cross-boundary connections that can cost more over time. A cross-functional team also needs the right skills and access permissions. The organization can standardize common work so teams can support themselves, then provide specialized expertise across teams when needed.

## 7. Conway’s Law describes a relationship between organization and design

Conway’s Law is commonly expressed as the observation that organizations tend to build systems whose structures reflect the way their teams communicate. Business organization creates teams and responsibility boundaries, and implementations often follow those boundaries. Because each implementation serves its own product’s data well while data communication between products is weak, that structure can restrict other products from using shared domain data. If one team must wait for another to make every change, the architecture often leaves a similar connection in code or APIs.

This is a tendency to observe, not a law that predicts every diagram exactly. Teams can deliberately change their collaboration, contracts, and ownership to support a desired design. But if a service diagram promises autonomy while the organization still requires several teams to approve every small change, the technical structure will not feel autonomous. Without a usable data path, teams may avoid creating a logically separate product; if data in the old monolith is too easy to use, they may keep folding new requirements into it. The costs of these two directions become clearer in the comparison between a new service and the existing one.

## 8. Look separately at three communication structures

| Structure | What it describes | Example |
|---|---|---|
| Business communication | Which teams and departments coordinate to meet a requirement | Sales receives a customer request, Engineering changes the product, Support handles an incident |
| Implementation communication | How code, logic, and data are connected today | A monolithic application reads and writes one database |
| Data communication | How data that must be shared moves from its owner to its users | Billing publishes payment changes for Analytics to build reports |

These structures are related, but they are not the same. An organization chart does not tell us whether data travels through an API or an event; a code diagram does not tell us which team owns the meaning of `PaymentCaptured`.

## 9. Business structure changes with people and goals

Teams receive goals, responsibilities, and decision-making authority. Those can change when departments reorganize, new products appear, or the company enters another market.

If important domain data is trapped inside an application that only its original team understands and operates, transferring responsibility becomes difficult. Domain data needs a way to remain accessible beyond the life of one project, while still making it clear who owns it and who is accountable when it is wrong.

## 10. An implementation structure can help one product and hinder another

An **implementation communication structure** is how logic and data implement a subdomain’s responsibilities. It organizes processes, data structures, and system design so current business work can run efficiently; when business requirements change, that implementation may need several rounds of modification. In a monolithic application, logic can call other logic directly or share state and a database. For a small team, this often shortens the path: the data is already there, the environment exists, and the team can add a feature without building more infrastructure.

The difficulty grows when another group needs part of that data. The original database was designed for one application; if outside consumers query it directly, its private schema becomes a public interface the owner must keep compatible.

## 11. Ad hoc data structures create hard-to-see connections

**A data communication structure** describes how data moves between teams and implementations. Organizations often use email, messages, and meetings to communicate business changes, but software data paths are more often added one need at a time. The implementation structure then serves both its internal logic and the job of sharing data; this ad hoc approach becomes harder to follow as the organization and its products grow.

Teams may use a shared database, a read replica, a scheduled file export, or a private API. Each can solve a particular need, but many direct paths increase the number of relationships that must be coordinated.

Figure 1-5 shows how these paths can accumulate: Sales APIs feed a billing calculation, which reads the Engineering monolith database and calls an external billing API; Support copies and loads data through a file service beside its own monolith database. The figure does not prescribe one component; it shows that each sharing path creates another relationship teams must understand and keep working. A shared database can also encourage hard-to-maintain patterns and still fail to meet load or performance needs. A read-only replica may offload some reads from the original database, but it does not make an internal schema a stable contract by itself.

A replica can reduce reads against the original database while still exposing its internal model and adding replication lag. A batch file is easy to produce, but consumers must know which file is current, handle missing or repeated runs, and understand when the data is synchronized. None of these approaches is always wrong; risk grows when they become an ownerless sharing protocol with no freshness target or change rules.

If a product keeps expanding its scope only because needed data is locked inside one implementation, that is a sign of weak data communication. As more teams, products, and consumers need the same data, point-to-point connections become harder to see and operate.

## 12. Data does not move automatically when a service is split

Suppose a team wants to separate reporting from a monolithic application. Reporting needs customer and order data, but that data lives in the old application’s database. The new team must copy what it needs, decide which fields belong in the copy, and track changes at the source.

In the book’s example, the team can query production data only every 30 minutes to avoid overloading the database. The copy can then be almost one synchronization interval stale, and the consumer must know it is not the latest state. Copying also requires checking the job, handling failed runs, synchronizing schemas, and deciding who fixes a divergence.

Lag is not only the scheduled interval; it also includes the time needed to query and transfer the data. The larger the dataset or the more complex its source, the further a copy may fall behind. If a failed job is not monitored, divergence can persist without the consumer knowing; another team may even copy from a copy and mistake it for the source. When services assume that each other’s data is always equally fresh, the mismatch can harm reporting, analytics, customer support, or financial decisions.

## 13. Adding a feature to the old service is often cheaper at first

If the team keeps the new feature in the existing service, the data and operating processes are already available. The team can release sooner and avoid another database, deployment pipeline, alerts, integration tests, and rollback procedure.

In exchange, the new module may access the old module’s data or logic directly. A “while we’re here, add this condition” can turn into a two-way dependency; the boundary in the diagram no longer matches real ownership. Preserving boundaries takes planning and discipline, but tight schedules, inexperience, or ownership changes can cause those rules to erode. A monolith can be a good choice as long as the team deliberately preserves module boundaries and change authority instead of treating shared access as free.

## 14. No option is free

| Choice | Immediate benefit | Cost that may appear |
|---|---|---|
| Split a service | A separate boundary that can have its own team | Copying or publishing data, another deployment, database, monitoring, and operating process |
| Extend the old service | Reuse existing data, code, and operations | Blurred module boundaries, lower cohesion, broader coordination for changes |
| Share a database | Query needed data immediately | Schema becomes an implicit contract, write ownership is unclear, load and changes become coupled |
| Send scheduled copies | Consumers have their own place to store and read data | Stale values, failed synchronization, multiple “originals,” and operating cost |

Many teams choose to extend the old service because it is the fastest path; that decision is not wrong by itself. Accessing another system’s data can be difficult, especially across business and implementation boundaries or when performance at scale matters. Splitting a service also has substantial overhead if the organization lacks a repeatable way to do it.

Duplicating some logic or storing a separate projection can sometimes cost less than coordinating every query across teams. But a copy also has a cost; create it when a consumer needs its own read model and has a plan to update it, monitor freshness, detect synchronization failures, and rebuild it.

## 15. Growth exposes ownership questions

In the book’s example, the team first chooses to add the new feature to its existing service because that is quick and easy. A year later, it has added several features; the company has grown, and the team needs to split into two smaller groups focused on different business areas. Both groups still need much of the same data, so new questions appear: which team owns which data, where should it live, and what happens when both teams need to change the same value?

The team leads decide to keep sharing the service so the groups can work on different parts. This preserves the original convenience, but makes the teams coordinate and synchronize their work more often, which can reduce productivity. If the company doubles in size again or business responsibilities change further, will the existing service and data structure still support the new organization? This does not prove that choosing a monolith at the start was always wrong; it shows that an implementation structure optimized for the original team may not keep up when responsibilities are reassigned.

Ownership is not merely database access. It is authority over the meaning of a fact, its write rules, and how its changes are published. Without clear ownership, two teams may change the same data under different rules or need to call each other to agree on every update.

## 16. Event-driven architecture gives data communication an explicit path

Instead of letting every consumer connect directly to a producer’s database, the producer publishes shared data as an event stream. Consumers subscribe to that data and build their own models for their work.

Not every piece of data needs to be shared. But when a fact is useful to another team or service, a common stream provides an explicit path for consumers to obtain it without creating a separate point-to-point connection or API call to each service. A consumer can build its own state and combine data from multiple streams when its business task requires it.

This separates two questions: which facts the producer owns and publishes, and how each consumer reads, stores, and queries them. The two sides are not entirely independent: consumers still depend on event meaning and contracts, but they need not depend on private table layouts, internal endpoints, or the producer’s release schedule. The separation only helps when the stream actually contains the data a consumer needs and the organization keeps that path available.

Figure 5.9 in *Microservices Patterns* shows how a consumer handles a fact inside its own service: a `DomainEventDispatcher` receives the event and calls the matching handler. For example, `KitchenServiceEventConsumer` subscribes to `RestaurantMenuRevised`; its handler calls `RestaurantService.reviseMenu()` to update the menu replica that Kitchen owns. The consumer updates its projection through its own service logic rather than writing directly to the producer’s database. A dispatcher is one way to organize code; it does not itself guarantee ordering, exactly-once delivery, or idempotency. Those guarantees depend on the broker, consumer, and progress storage.

## 17. An event is information about what happened, not only a hint to fetch data

An event records something that happened within a business communication structure: a customer received an invoice, booked a room, opened a book, or a new employee was hired. It resembles a log because it records an occurrence, but it is not merely a diagnostic trace for engineers. The producer publishes it as a business data record; a consumer should be able to understand the fact without asking the producer what just happened.

If a producer only emits `OrderChanged`, the consumer still has to call back to ask, “What changed?” If that API is slow, unavailable, or has changed, the consumer cannot process the event on its own. A useful event carries enough information to describe its fact accurately, but that does not mean copying the entire database into the payload.

Choose the payload for the consumer’s question, privacy, and expected change. Sending enough data reduces callbacks, but broadens the contract, may expose unnecessary data, and requires schema-evolution rules. Because events may be retained for a long time and should be read independently of the producer’s implementation, producers and consumers need a shared understanding of the data, much like the two sides of an API need a shared definition. Avro and Protocol Buffers can support structural evolution and generate typed objects in a chosen language, so business code can work with typed data instead of parsing bytes itself. They do not decide which changes are compatible or whether an event still has the same business meaning. See [Event Encoding and Schema Evolution](/en/notes/messaging/event-contracts-schemas-and-meaning/) for those limits.

## 18. An event stream is a published data narrative

In an event-driven model, events record facts that a producer has published. A stream both retains facts under its retention policy and provides an asynchronous communication path to consumers. When a consumer applies relevant events within the ordering scope provided by the contract and broker, it can rebuild a projection, follow changes, or supply data to a new capability. In Kafka, order is guaranteed within one topic-partition; offsets from different partitions do not create a global order. See [Per-Entity Ordering and Partition Keys](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/). Reading an event does not necessarily remove it from the stream; replay depends on retention and the broker.

The book describes the stream as a shared narrative for the organization’s core data. This is trustworthy only when producers publish the right facts, own their contracts, and the write of state and the intent to publish are not split into two unsynchronized actions. An event stream does not fix a dual-write problem by itself; see [Outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Nor should “single source of truth” be read as every service having the same database or the same state at the same instant.

Under this chapter’s model, when the broker is the only place services use to exchange and store data, consumers read events from the stream instead of querying a monolith’s database. The producing team must then ensure that published data reflects business state; a disagreement between the stream and database is a problem the producer must own. A consumer can keep a local copy for its own work, but that copy is a projection that may lag or need rebuilding. “Source of truth” here concerns published facts and their ownership; it does not guarantee that every read model is identical at the same instant.

## 19. Consumers build models for their own questions

The producer cannot know every way its consumers will query data. Billing may need invoice state; Analytics may need daily totals; Notifications may need only an address and language. Each consumer stores the fields it needs and organizes them for its workload.

In return, each consumer is responsible for updating its projection, handling repeated events, tracking lag, combining streams when needed, and recovering state when its local data is lost. The broker transports and retains records; it does not write business logic or provide a universal query API for consumers.

## 20. Publish data that others need, and keep one owner for each fact

Not every database field needs to leave its context. Publish facts that a real consumer needs; keep private, sensitive, or internal details with the owner unless there is a reason to share them.

Each event stream should have one producing microservice responsible for the events written to it. This tells us which service is authoritative and lets us trace data lineage. Access control should enforce write ownership and boundaries; if every service can write to every other service’s stream, “who owns this fact?” becomes difficult to answer.

A consumer can create its own derived fact, such as daily revenue, and publish it through a stream it owns. It should not silently rewrite the producer’s event or write on the producer’s behalf to the source stream. The single-writer principle applies to each stream or fact; it does not mean one writer for all data in the company.

## 21. Event shape affects how a consumer can build state

Chapter 2 distinguishes three common shapes. An **unkeyed event** has no key and records a single fact; the book’s example is a user opening a book, with its ISBN and timestamp in the value. An **entity event** uses the entity’s unique ID as the key and describes its state at a point in time; the example uses ISBN `372719` as the key and the author as value. A **keyed event** also has a key, but its value describes an action related to that key rather than the whole entity; the book’s example groups user interactions with a book by ISBN.

In the next example, users `A537FE` and `BB0012` both interact with the book whose ISBN is `372719`. A consumer can group those events by ISBN, build a list of users for each book, and publish the result as one entity event. The same key helps group actions for processing; it does not turn each individual action into a snapshot of the book.

A key therefore does not prove that the payload is a complete snapshot. An `eventId` identifies an occurrence; an `orderId` or ISBN can group related events; how a broker uses a key for routing depends on that broker. See [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) to distinguish an entity key, grouping key, and partition key.

A consumer can **materialize state** by applying entity events in order to its own table: each event is upserted into the row with the same key, leaving that row at the latest version. If every entity event contains the full state at that point, the latest event is enough to answer “what is the entity’s current state?” If an event is only a patch or an increment command, earlier changes or a baseline snapshot are still needed.

This state supports ordinary business decisions: a retailer checks stock to decide when to reorder and to avoid selling an item it no longer has; accounting tracks accounts payable and receivable; marketing builds a weekly email audience from customers who supplied their addresses. These workflows depend on state formed from earlier events, so we should not assume every event-driven service can be stateless.

Materialization lets a consumer own its read model without owning source data. The producer remains responsible for writing and defining the fact; the consumer is responsible for keeping its projection consistent with the events it receives. Compaction or short retention may remove old steps, so promise state reconstruction only when the record shape and retained data actually allow it.

## 22. Business topology and microservice topology are different diagrams

The **business topology** is the set of microservices, event streams, and APIs that fulfill a complex business function. It is an arbitrary grouping: it may represent services owned by one team or department, or a broader business capability. It shows relationships between services and streams, not the steps inside each service.

The business communication structures from Chapter 1 compose this topology: microservices implement bounded contexts, while event streams carry domain data between contexts.

In Figure 2-2, Service 1 consumes Stream A, transforms data, and publishes Stream B. Services 2 and 3 independently consume B; Service 2 also exposes a REST API for synchronous queries, while Service 3 applies its bounded-context rules and publishes Stream C. Services and streams can be added as business needs change, connected asynchronously through event streams. A box in a business diagram does not have to correspond exactly to one team, bounded context, or process.

The two topologies should relate well enough for each service to have an owner and serve a business capability. But do not turn every box on an organization chart into a service without examining the rules and data inside. One bounded context may need several services; two small capabilities may share an application if their boundaries remain clear.

## 23. An event-driven service can consume, transform, and publish data

The **microservice topology** describes processing inside one microservice: which transformations, storage operations, and emitted events follow from its inputs. Figure 2-1 shows a service reading Stream A and materializing its data into a state store. It reads Stream B, filters out unwanted events, transforms the rest, joins them against the stored state, and writes the result to an output stream.

```text
Stream A ──► Materialize ──► State store
                                  ▲
Stream B ──► Filter ──► Transform ──► Join ──► Output stream
```

A microservice commonly consumes some input streams and produces others; it may be stateless or keep state. It may also expose a request-response API for questions that need an immediate answer. Both communication styles can coexist in one service, while event communication between event-driven microservices remains asynchronous. The diagram shows a processing topology; it does not guarantee a correct join when the key, state, or time rule is missing. See [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/) and [State Stores, Checkpoints, and Recovery](/en/notes/messaging/state-stores-checkpoints-and-recovery/) for deeper mechanics.

## 24. Service boundaries make change more local when overhead is low enough

When a service maps to a bounded context and a clear responsibility, its team can change it as business needs evolve without pulling every other part along. Each service can also scale CPU, memory, disk, and instance count according to its own load. These are the benefits of granularity and independent scaling. Different teams may also choose suitable technologies as long as they communicate through agreed contracts.

Along with those two benefits, the book names five more. **Technology flexibility:** choose suitable languages and prototype with new technology. **Business requirement flexibility:** reassign ownership and respond more quickly to change because there are fewer cross-team dependencies and fewer barriers to data access. **Loose coupling:** services depend on published domain data rather than a particular implementation’s internal API. **Continuous delivery:** ship a small, modular service and roll it back independently. **High testability:** fewer dependencies can make it easier to mock endpoints, check behavior, and improve code coverage.

The book offers a few heuristics for “small,” such as a service taking about two weeks to write or being small enough for one person to understand. These are prompts for thinking about scope, not universal measures. A service can be stateful or stateless, long-running or a function; its runtime form does not decide its domain boundary.

These are conditional benefits; they do not appear automatically just because an application is divided into services. A distributed system still needs contract, integration, and cross-service failure tests. If creating a service requires weeks of approvals for a cluster, secrets, monitoring, deployment, and event access, teams will put more work into the old service. The platform must make services easy to create, observe, and operate; otherwise, the architecture encourages a return to the original coupling.

The next chapter calls the resulting financial, staffing, and opportunity costs the *microservice tax*: teams must build, deploy, monitor, and operate the broker, container-management system, release pipeline, logs, and supporting tools. A larger organization may pay centrally for a shared platform; letting each team build its own can produce duplicate solutions and hard-to-maintain tooling. For a small team or an unsettled domain, a modular monolith may be the more suitable choice. Decide whether to split by including the long-term roadmap and maintenance cost. The note on [broker operating costs](/en/notes/messaging/queues-pubsub-and-durable-logs/#29-a-broker-has-an-operational-cost) examines the event-platform portion in more detail.

## 25. Asynchronous communication reduces waiting, not semantic dependencies

With request-response, the caller usually waits for the callee’s answer before continuing. With events, a producer can publish a fact and continue; a consumer processes it at its own pace. Buffering and independent read positions mean a slow consumer does not necessarily block the others.

But producers and consumers still have to agree on what an event means, how its schema changes, how long old data remains available, and how stale a result may be. Temporal dependency is reduced; data and semantic dependencies remain. If a consumer needs an answer immediately to complete a user operation, an event does not automatically replace a synchronous call.

## 26. Synchronous communication still fits questions that need an immediate answer

HTTP or gRPC request-response fits when a caller needs a result to continue: authenticating a user, reporting on an A/B test, checking a current quota, responding to a web or mobile interface, or consulting a third party. Caller and callee communicate directly, so the caller can use the result in the same flow. Third-party integrations are often synchronous too; HTTP is widely used because it is flexible and does not require both sides to use the same language. Web and mobile applications commonly use request-response to give users a timely answer.

Tracing and detailed logs can also help show which services and functions a flow called and how it moved through the business operation. In return, the caller must handle timeouts, retries, versions, and unavailable dependencies. Request-response is familiar to many teams, so existing skills affect hiring and delivery speed; that is an organizational factor, not proof that one communication style is always better. The [API communication note](/en/notes/network/api-communication/) and [gRPC call lifecycle](/en/notes/network/grpc-call-lifecycle-metadata-and-status/) cover transport details; the architectural question is whether the caller truly needs an immediate answer or can receive the result later through an event.

## 27. A synchronous call chain creates fan-out and linked failures

If Checkout calls Inventory, which then calls Pricing and Fraud, one operation depends on several services being available. More calls make it harder to trace responsibility; latency accumulates, and when traffic rises each dependency may need to scale along the chain. One service’s technology can become a bottleneck, while variable or bursty traffic must be handled synchronously across the whole call path.

When a dependency is unavailable, the caller must decide when to retry, when to stop, and how to recover without leaving data inconsistent. APIs and their underlying data structures also change over time: several versions may need to coexist because not every client can upgrade immediately, which makes coordinating changes across services more complex. Data shared across contexts can remain difficult to access, leaving teams to carry that data-access burden in their implementation structure.

If a team splits a monolith but keeps intertwined point-to-point calls along the old boundaries, a remote service function can replace a local function without changing how the system is designed. Contexts blur and the result becomes a **distributed monolith**—multiple processes that still coordinate, scale, and change as one unit. Integration testing is also difficult because each service needs working dependencies; stubs help with unit tests but rarely cover broader integration and cross-service failure cases.

## 28. Synchronous and asynchronous communication each have a place

| Need | Request-response often fits better | Event-driven often fits better |
|---|---|---|
| Caller needs an answer to complete the request | Yes | Not necessarily; it may return a pending status |
| Several applications need the same fact | Multiple calls are possible, but the producer learns each recipient | Each consumer can read independently from a stream |
| A consumer can be temporarily offline | Caller must wait or queue the work itself | A broker may retain data within its policy |
| Need to look up current state | An API/query can respond directly | A consumer usually needs its own projection or read API |
| Need to react to a change that happened | Polling or callbacks are possible | An event represents the fact and triggers asynchronous work |

This table is a starting point, not a rigid rule. A workflow can use HTTP to receive a request, return `202 Accepted`, and then emit an event for longer work; the client can query status through an API later. Hybrid is normal because different steps answer different questions.

Bellemare points to companies such as Netflix, Lyft, Uber, and Facebook to show that products can succeed with synchronous request-response. But business success alone does not prove that the underlying architecture is high quality; some successful companies still have tangled systems that are hard to change. Both communication styles have a place, so evaluate them against the actual task and constraints.

## 29. Example: OrderPlaced serves Billing, Analytics, and Notifications

**Teaching assumptions:** Orders owns the order lifecycle. Once an order is accepted and stock is reserved, it emits `OrderPlaced` with `eventId=E-901`, `orderId=O-81`, the required line items, currency, and time. Payment may not have been collected yet, so the event must not be interpreted as “paid.”

1. Orders validates its rules, saves the order, and publishes the `OrderPlaced` fact under its contract.
2. Billing reads the event and creates the state it needs for reconciliation. It stores its own projection instead of querying Orders’ private database.
3. Analytics reads the same fact with its own progress position and updates daily totals.
4. Notifications reads its copy, chooses a suitable template and language, and sends an order confirmation.
5. If Analytics stops reading, Billing can continue. Analytics can resume from its own position if the record is still retained; consumers must handle duplicates before triggering side effects.

The identifiers and data are teaching assumptions. W163 explains how queues, fan-out, and logs track progress; the point here is ownership: Orders defines facts about orders, while each consumer owns the model it needs for its work.

**The book’s team example:** a new requirement is related to the current products but different enough that it might deserve its own service. With an event stream, the team no longer has to discover which database is the source, build a batch job to copy its data, or call the old synchronous APIs. It can obtain the needed events from the stream—including earlier history if that data is retained—then choose which fields to keep and how to organize state for the new bounded context. The team can also combine shared data from other products, provided it uses that data only to serve its own context.

This makes it easier to change a service or reassign ownership without taking control of another team’s database. The conditions are that the shared communication path actually contains the needed data and that the organization can create, operate, observe, and manage new services with little overhead. Ownership of event data stays with the service that produces the fact; smaller responsibilities reduce coordination only when teams can all access the data they need.

## 30. Change one condition: the schema stays the same but the meaning changes

Suppose Orders changes its logic to emit `OrderPlaced` as soon as a request arrives, before stock has been reserved. The field names and schema stay the same, so Billing can still parse the event. But Billing might create a receivable for an order that has not been accepted; Notifications might send an order confirmation too early.

The problem is not the bytes; it is the **condition that triggers publication**. “A request arrived” and “the order was accepted and stock was reserved” are different facts. Keep the old contract and publish only when its old condition is true, or publish distinct facts such as `OrderSubmitted` and `OrderAccepted` and migrate consumers. Syntactic schema compatibility does not prove semantic compatibility.

## 31. Choose the boundary before choosing the technology

Before splitting or connecting services, answer these questions:

- Which business rules change together, and who is accountable until the outcome is correct?
- Which context owns the write of each fact, and which contexts only build read models or derived values?
- Does a consumer need the full fact, a notification, or an immediate query result?
- How stale may a consumer be? Must it replay data after being stopped?
- If a producer changes its schema or event trigger, who coordinates the migration?
- If a consumer saves a result and crashes before acknowledging progress, how are duplicates handled?
- Does the platform make it easy to create services, grant access, observe lag, alert, and recover without several approval layers?

If these questions have no answers yet, adding a broker or another service may only make connections harder to see. Starting with clear module boundaries inside a monolith is reasonable; split when ownership, delivery speed, or independent operation creates a concrete benefit.

## 32. Event-driven architecture is not a goal to reach for its own sake

The book emphasizes the flexibility of event-driven microservices, but that approach still has costs: operating a broker, building projections, handling eventual consistency, investigating asynchronous flows, and coordinating contracts. Synchronous services also have successful use cases; monoliths can deliver substantial value when they fit the organization and domain.

A better question than “Should we move everything to event-driven?” is “Which communication path lets the team own its responsibility, data, and failures most clearly?” Keep synchronous calls where a caller truly needs an answer; use streams where several consumers need data or independent progress. Do not turn a queue or log into a detour for querying current state.

## 33. Summary: data flow should follow ownership

- Domains and subdomains name business problems; bounded contexts keep a model and its rules consistent.
- Teams, business, implementation, and data communication are different topologies. They influence one another but are not identical.
- Splitting services by technical layer or sharing schemas directly can create cross-cutting dependencies; a monolith remains valid when it preserves module boundaries.
- An event stream creates a shared data path: the producer owns facts, while each consumer builds its own projection and is responsible for its queries.
- At runtime, a broker provides real-time event streams for other services to consume; containers and container-management systems help operate services at scale but do not replace a state-management plan. See [Compute Provisioning and Container Orchestration](/en/notes/messaging/event-platform-tooling-and-deployment/).
- Event-driven communication reduces the need for a producer to know every consumer and lets consumers progress independently, but schema, meaning, freshness, and ownership remain dependencies.
- Synchronous communication fits when a caller needs an immediate answer; real architectures commonly combine synchronous and asynchronous steps.

## 34. Sources and scope

- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Preface, PDF p.16: event-driven architecture is broader than asynchronous messaging as a replacement for request/response; the preface connects supporting technologies with changes to business and organizational communication. Conventions begin on p.17.
- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 1, PDF pp. 19–38: domains, subdomains, bounded contexts, three communication structures, Conway’s Law, choosing a new service or extending a monolith, event-driven communication, and synchronous/asynchronous trade-offs.
- Adam Bellemare, *Building Event-Driven Microservices: Leveraging Organizational Data*, Chapter 2, PDF pp. 39–56: business and microservice topologies, three event shapes, key/value records, materialized entity state, single-writer ownership, event schemas, and brokers. Building tables from streams, producing streams from table changes, tombstones, and compaction are explained in [Queues, pub/sub, and durable logs](/en/notes/messaging/queues-pubsub-and-durable-logs/); schema evolution is developed further in [Event Encoding and Schema Evolution](/en/notes/messaging/event-contracts-schemas-and-meaning/).
- The footnote on physical p.35 recommends *Building Microservices* by Sam Newman and *Microservices for the Enterprise* by Kasun Indrasiri and Prabath Siriwardena as further reading. This is recorded as a reference, not used as a source read for this note.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, section 5.3.6, PDF pp.197–198; R0192: `DomainEventDispatcher` routes an event to a handler, and the `RestaurantMenuRevised` example updates a Kitchen-owned replica through `RestaurantService`.
- [Apache Kafka: Introduction](https://kafka.apache.org/intro/): records with the same event key go to the same partition, where their written order is preserved.
- [Messages, commands, events, and contracts](/en/notes/messaging/messages-commands-events-and-contracts/) explains facts, intentions, envelopes, and contracts.
- [Outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains why state and the intent to publish need one reliable boundary.

The book presents an event stream as a shared data backbone. This note preserves that architectural idea while distinguishing producer-owned facts from consumers’ asynchronous projections; actual consistency depends on write boundaries, contracts, the broker, and recovery procedures.
