---
title: "Modular Monoliths and Business Boundaries"
category: "System Design"
tags: ["system-design", "modular-monolith", "business-capabilities", "coupling", "ownership"]
description: "Organize an application into modules around business capabilities, keep responsibilities and data ownership clear, and decide when a service boundary is worth its cost."
updated: 2026-11-23
translationKey: "system-design/modular-monolith-and-business-boundaries"
draft: false
---

A team is adding a new order feature. The screen needs an express-delivery option; the pricing step must change; inventory needs to reserve stock; and payment must know the new total. If the interface, order rules, inventory data, and payment behavior all live in shared code with unclear ownership, a small feature can force several teams to change things together. But if the team immediately splits each part into a service, it takes on network calls, retries, deployments, and new failure modes before knowing whether those boundaries are useful.

There is a choice between those extremes: a **modular monolith**. The application is still built and deployed as one unit, but its code is organized into modules with distinct business responsibilities, explicit interfaces, and clear data owners. This does not automatically turn the application into microservices. It helps us understand and protect boundaries before paying the cost of a distributed system.

## Monolith describes deployment, not code quality

In this note, **monolith** primarily means one deployment unit: the application's capabilities must be released together. We can run several copies of that unit behind a load balancer; as long as they are released as one application, it is still a monolith.

Monolith does not mean one enormous source file or an absence of modules. A monolith can have well-separated modules. Conversely, a system made of several processes can still be a **distributed monolith** if a change to one part forces coordinated changes and deployments elsewhere. Architecture describes how parts are grouped and changed; the age of the code does not determine its category.

A single process also does not mean the entire system is non-distributed. The application may call a database, payment gateway, or browser on another machine. The difference is that its business modules still run within the same process and are usually deployed together; external services can still fail independently.

## Monoliths come in different forms, with different consequences

| Form | How to recognize it | What to keep in mind |
| --- | --- | --- |
| Single-process monolith | Most code runs in one process and is released together | Simple to run; a process failure can affect the whole application |
| Modular monolith | One process or deployable with modules that have explicit interfaces and owners | Keeps deployment simple while organizing code around business capabilities |
| Distributed monolith | Several services or processes, but changes, tests, or releases to one often require the others to move with it | Dependencies across boundaries make changes ripple; the system pays for network failures and latency while coordinating as one unit |
| Third-party black box | Packaged software or SaaS that the team cannot modify internally | It may need an adapter or boundary; migration techniques can still help control how our system integrates with it |

When reading architecture material, ask whether “monolith” refers to a code unit, process, database, or deployment unit. Two teams can use the same word while describing different problems.

Newman connects the distributed-monolith outcome to weak information hiding and cohesion: dependencies on internal implementation leak across service boundaries, so a change that appears local ripples into another service. The result pays network latency and failure costs while still coordinating releases like a monolith.

## A monolith helps a team start quickly; growth can make change expensive

A small application often has one deployable that is easy to develop, test, and run. One team can change several parts at once, use method calls instead of network calls, and use a local database transaction when the data model allows it. Many development tools are also built around opening, building, and running one application. Fewer processes also often make deployment topology, monitoring, troubleshooting, and end-to-end testing simpler than in a system that operates many services. That advantage comes from having fewer moving parts; it does not prove that a large codebase is easy to understand or change.

FTGO makes the structure inside a monolith concrete. In Figure 1.1, customers and couriers send requests through a REST API, while restaurant staff use a Web UI. These are inbound adapters: they accept requests from outside and call the business logic. The application contains modules for restaurant management, orders, delivery, billing, payments, and notifications. When the business logic needs storage or an external service, it goes through an adapter to MySQL, Twilio, AWS SES, or Stripe.

This arrangement resembles **hexagonal architecture**: business logic sits at the core, and adapters connect it to user interfaces and external systems. Yet the modules in the figure are still packaged and deployed together as one Java WAR. A system can have logical boundaries inside while keeping one deployment boundary; having modules does not mean it is already a set of microservices.

When the application is small, this single unit has real advantages. The team can change code and the database schema in one project, run end-to-end tests from the REST API through the UI, build a WAR, and copy it to Tomcat. If more capacity is needed, it can run several identical instances behind a load balancer. Changes across modules still belong to one release, so they do not yet require coordination over a network.

Problems appear when the code, team, and rate of change grow without boundaries that hold. In FTGO, each sprint adds features and makes the codebase larger; teams share a repository and must coordinate when a change crosses modules. The application becomes hard to understand, builds and startup slow down, and the edit–build–run loop drags down daily work. Continuous Integration must check the whole application; when a test fails, the team can spend a long time finding the cause in a codebase that few people understand end to end.

The path from commit to production also lengthens: changes wait in a pipeline, pass checks and manual testing, and are then released as one application; the book describes the FTGO team deploying roughly once a month. A release therefore bundles more changes and increases the area that can be affected. This is the FTGO experience in the book, not an inevitable outcome for every monolith.

For contrast, the book gives Amazon as deploying a production change roughly every 11.6 seconds. The opening discussion associates the example with 2011, while page 61 gives 2014; the text does not explain the difference. Either way, this is a historical figure reported by the book, not a current benchmark. The contrast is about delivery and testing capability; splitting into microservices does not create that release cadence by itself.

The modules must also share a process and machine configuration even when their workloads differ. For example, restaurant data is held in an in-memory database that needs RAM, while image processing is CPU-intensive; placing both in one application forces a resource compromise. A module boundary is not a fault boundary either: a bug or memory leak in one module can bring down the application's process. Finally, requiring every part to use one stack makes it harder to upgrade frameworks, experiment with another language such as Go or Node.js, or replace technology for one capability without changing and releasing the entire application.

These are symptoms FTGO encountered as the application and organization grew; they do not prove that every monolith fails.

In the Preface, Richardson adds an experience from his own early Cloud Foundry: provisioning, configuration, monitoring, and management were bundled into one Java WAR. Changing the UI still required testing and redeploying the whole application; a monitoring/management component depended on a CEP engine with in-memory state, which kept him from running multiple instances. This is one concrete case of coupling and stateful components limiting change or replication, not a rule that every in-memory data structure prevents scale-out.

| When the application is small | When structure and organization have grown |
| --- | --- |
| One deployable reduces packaging and deployment steps | A release bundles too many changes and increases the risk surface |
| Method calls and local transactions are easy to follow | Modules call one another and modify shared data; change impact is hard to predict |
| One team can communicate directly | Many teams contend over the same files, data, or release windows |
| Every module shares one machine or process | CPU-bound and memory-bound components must compromise on resources |

The goal is not to eliminate monoliths at any cost. It is to understand which structure lets a team change capabilities at a reasonable cost, then choose a suitable deployment unit.

A monolith also makes code reuse inside the application simpler: one module can call shared functionality directly. Once the parts are separate services, the team has to consider copying logic, extracting a shared library, or creating a shared service; each choice introduces a different kind of dependency and versioning cost. That simplicity is a real architectural advantage, not a sign that the system is obsolete.

## Organize around business capabilities instead of shared technical layers

A **business capability** is something an organization does to create value: accept and manage orders, reserve inventory, collect payment, or deliver an item. It describes business activity, not a technical team, framework, or database table.

A three-tier architecture can group all code by technology: one presentation tier, one business-logic tier, and one data-access tier. That can be useful, but a business change often crosses all three tiers and several teams with different ownership. If we group by capability, each module can contain the interface, use cases, and persistence needed for its own responsibility. A module can still have internal layers; those layers simply are not the system-wide business boundaries.

Newman illustrates this with a request for Music Corp customers to choose a favorite music genre. If the code is grouped by technical tier and team, the change may cross the UI, backend, database, and several groups. If Customer is a capability-oriented module, most of the change can stay within that boundary; Customer can still call Catalog or Recommendation when needed. The example helps us ask where a change is localized; it does not prove that every capability must become a service.

Figures 1-1 and 1-2 make the change path concrete: the UI must show the genre choice, the backend must read and change the current genre, and the database must store the preference. If the UI remains one shared monolith, splitting only the backend may not help the team release a feature faster. Treat the interface as part of the capability and check whether it is still a coordination bottleneck. This section only introduces the issue; the [strangler migration and presentation-splitting note](/en/notes/system-design/strangler-facades-and-anti-corruption-layers/) covers ways to split presentation and UI.

```mermaid
flowchart LR
    subgraph Layered[Grouped by technical tier]
        UI[Shared UI]
        BL[Shared business logic]
        DB[Shared data access]
        UI --> BL --> DB
    end
    subgraph Capabilities[Capabilities within one deployable]
        O[Order module<br/>API · use cases · data access]
        I[Inventory module<br/>API · use cases · data access]
        P[Payment module<br/>API · use cases · data access]
        O -->|internal contract| I
        O -->|internal contract| P
    end
```

The diagram on the right can still represent one application, one process, and one deployment. It shows how the code is grouped by responsibility; it does not promise a separate database server per module or independent releases.

## A module must protect a responsibility, not just have a folder name

A module is a part of the codebase with a business purpose, a set of permitted interfaces, and an implementation of its own. The inventory module might expose operations such as ReserveStock or ReleaseReservation, while its available-stock calculation, internal schema, and repository stay private.

If orders calls an internal inventory function directly or updates an inventory table, the public interface is no longer the real boundary. A change to the inventory schema can break other code; the team has to know about consumers that were never listed in the contract. A boundary matters when it limits what other parts are allowed to depend on.

We can protect boundaries with language-level package or module visibility, dependency rules enforced by the build or CI, tables grouped by ownership, and reviews of cross-module access. Creating three folders while allowing every package to import every other package and change every table only gives the old coupling a new layout. If the rule cannot yet be enforced automatically, state it clearly and add a warning when someone crosses it.

Inside a monolith, an internal interface is usually a call within the process, not a network API. A clear contract does not mean every service needs to be imitated with HTTP. Use the smallest boundary the team can actually protect, and add a network protocol when independent deployment or operations gives a concrete reason.

## Libraries, modules, and services create different boundaries

Dividing code into pieces does not tell us what has become independent. A library can let several places reuse code; a module can have an interface and lifecycle inside one process; a service has its own process and deployment. Choose according to the kind of independence the system actually needs:

| Decomposition | What it can provide | What it does not solve by itself |
| --- | --- | --- |
| Shared library | Reuse a utility or implementation across applications | Consumers depend on the library's API, version, and toolchain. If it is packaged into the application, an update usually requires rebuilding and redeploying the consuming process; dynamic linking can make updates easier but does not remove version coupling |
| In-process module | Organize implementation behind an interface and, depending on the language/runtime, manage its lifecycle while the application runs | The module still shares a process, resources, and failure domain; it does not have its own capacity or deployment process |
| Separate service/process | Create a clearer deployment boundary so a capability can potentially change, scale, or contain failures separately | Communication moves to the network; timeouts, partial failures, compatible contracts, observability, testing, and operations all need design |

Newman uses OSGi as an example of adding module lifecycle management to Java through a framework, and Erlang as an example of deeper runtime support: modules can be stopped, restarted, upgraded, and even run in multiple versions at once. These examples reflect the context of the first edition in 2015; Java 9 was described as a future possibility then, so this passage is not a current inventory of Java's module support. The more durable point is that module boundaries and lifecycles depend on how the language and runtime support them.

Even with strong runtime support, a module in one process is not the same as an independent service. Modules can share memory and resources, cannot scale their process independently, and may end up calling through one another's internal interfaces unless rules prevent it. The author observes that modular separation within a monolithic process is difficult to preserve in practice; a process boundary can enforce more discipline, but it should not be the only reason to split processes. If the need is to keep code and ownership clear, module interfaces and dependency rules in the build or CI may be enough.

Shared libraries still have a place: generic utilities that do not carry business rules or state owned by one capability are often good candidates. But using one shared library as the communication contract between two services can make both follow the same types and release schedule. Reuse has then coupled them to an implementation; an API or event published by the owner usually expresses the business boundary more clearly.

## Data ownership still matters when there is only one database server

Order, Inventory, and Payment can use the same database cluster and still belong to different modules. **Ownership** answers who defines a fact, who may change it, and how another part must request a change. It does not necessarily mean buying one database server per module.

| Module | Facts the module owns | What should another consumer request? |
| --- | --- | --- |
| Order | Order state, confirmed line items, and rules for order transitions | Create an order, read its state, or request cancellation when allowed |
| Inventory | Available quantity and reservations | Reserve or release stock with an identifiable request |
| Payment | Authorization, capture, and refund state, plus payment-gateway references | Request authorization, capture, or refund and receive a result with clear meaning |

Database-per-service is a stronger way to enforce ownership and independent deployment in microservices; it is not a requirement for modules in a monolith. In a shared database, each module should still be the only writer of its own data. Other consumers can read through an internal API or a deliberately published projection, but they need to know when that view updates and who may change its schema.

Figures 1-7 and 1-8 show two levels of organization: the modules remain in one process and still need to be deployed together, but in the second figure the data is divided by module instead of leaving the database as one shared block. With well-defined module boundaries, teams can work in parallel while keeping deployment simple. Newman notes a common challenge here: the code may be modular while the database still contains intertwined tables and dependencies, making later service extraction harder. Dividing data by owner clarifies who may write it and reduces one kind of coupling, but it does not turn a module into a service or guarantee an easy migration. The book cites Shopify as an example of a modular monolith at the time of publication; it is an illustration, not evidence that every organization should choose the same architecture.

In Richardson’s example, the Order Service owns the `ORDERS` table and the Customer Service owns `CUSTOMERS`. This lets the Order team change its internal schema without involving the Customer team in every change; at runtime, Customer also does not depend on Order holding a database lock. “Each service has its own datastore” describes ownership and access paths, not a requirement to buy a separate physical database server for every service. Several datastores can share a server, in which case CPU, memory, I/O, and cluster limits remain shared resources to monitor. Data boundaries clarify who may read or write and which contract to coordinate through; they do not eliminate every form of resource contention.

One transaction across modules can sometimes be a valid choice in one process. The problem is accidentally relying on a transaction across every table to hide the fact that no one owns an invariant. If an operation must change several modules, identify which module coordinates it, which conditions must hold, and how a mid-operation failure is handled. “It uses the same database” does not answer those questions.

## Cohesion: code that changes for the same reason should stay close

**Cohesion** describes how strongly the parts of a module serve one purpose. Newman captures the intuition with “code that changes together stays together.” When related behavior is scattered across modules, cohesion is low; when a change in one module forces another to change, coupling is high. A structure with low cohesion and high coupling is difficult to keep stable and expensive to change. If adding express delivery always changes how an order is priced and its state transitions, those rules may belong to one capability or need a clear interface between two capabilities. Changing how email is sent should not normally change payment state; putting both in a “miscellaneous” module makes responsibilities harder to understand.

Historically, Larry Constantine presented the two concepts at the 1968 National Symposium on Modular Programming, the conference where Conway’s law also got its name. Two NATO-sponsored conferences that year helped bring software engineering to prominence; Constantine and Edward Yourdon’s *Structured Design* later influenced generations of programmers. This is context for the ideas. The practical design question remains whether related changes stay together or become scattered across several places.

“Code that changes together” does not mean putting everything into one large module. Ask which parts tend to change for the same business requirement and the same reason. If changing invoice approval requires finding and redeploying several services, examine whether that logic has been split across boundaries that do not reflect how the business changes. The goal is to reduce the number of places to change and the coordination required, while keeping distinct responsibilities understandable.

A concrete change helps us assess cohesion: add a gift option to an order. Which behaviors need to change? If the change requires a shared model used across many tiers, a central service mapping, a global schema, and unrelated consumers, the capability is scattered. If most of the change stays in orders, inventory receives one clear request, and payments do not change, the boundary looks more useful. This is evidence from a change flow, not a rule that a feature must touch exactly one module.

When applying these ideas to services, the book turns two familiar class/package principles into a way to assess change cost. The **Single Responsibility Principle (SRP)** asks whether one part has a focused responsibility or several independent reasons to change. The **Common Closure Principle (CCP)** suggests grouping parts that tend to change for the same kind of change. At service level, the practical aim is for a business requirement to force only a small number of services and teams to coordinate or release again.

Page 87 makes CCP's target explicit: ideally, one change affects one team and one service; the book calls CCP an antidote to the distributed-monolith antipattern. SRP and CCP are two of Robert C. Martin's 11 principles, which the book finds especially useful for service decomposition; the others primarily target classes and packages. This is not permission to turn every class into a service: capabilities/subdomains plus SRP/CCP help identify candidates, while transaction management and interprocess communication still need solutions.

This is a heuristic, not “one service per class” or a promise that a feature will touch exactly one service. Capabilities still collaborate; splitting boundaries also adds latency, partial failures, and operating work. If Order, Kitchen, Delivery, and Accounting always have to release together because of one order rule, examine which responsibilities are genuinely related and which dependency is spreading the change. If one service calls many others for every small step, consider a batch operation or a simpler boundary. Split when there is a real independent operating or ownership need; combine when network communication costs more than the independence is worth.

## Coupling: four kinds of dependency have different costs

**Coupling** appears when a change in one part forces another to change, run at the same time, or know internal details. Not every dependency is wrong: business capabilities have to coordinate. The questions are which dependencies are necessary, which are accidental, and what they force the team to do.

Newman notes that this is a practical grouping he finds useful when discussing coupling in distributed systems, not an exhaustive taxonomy or a claim that earlier classifications by Meyer, Yourdon, and Constantine were wrong.

| Kind of coupling | Signal | How to reduce it without denying the business need |
| --- | --- | --- |
| Implementation | orders reads inventory's internal schema or tables directly | Hide implementation behind an interface or an owned read model |
| Temporal/runtime | A synchronous call succeeds only when every downstream dependency is available at that moment | Cache where the data allows it, shorten the call chain, or use asynchronous communication if the business accepts it; each option has trade-offs |
| Deployment | A small change still requires building and releasing the whole application, or a release train forces services to move together | Reduce release scope where that is useful; a modular monolith may deliberately deploy as one unit |
| Domain | orders needs to know which order has been reserved or paid | Share the necessary business concept and minimum data through a stable contract; adding a layer cannot remove the business need |

In a distributed system, a slow or failed network call is different from a method call in one process. A change can introduce a timeout, partial failure, or an unknown result. Splitting a service can therefore reduce deployment coupling while adding temporal coupling and communication costs. Name the kind of coupling you are trying to change before choosing a technology.

## Information hiding: let implementations change without forcing consumers to change

**Information hiding** keeps decisions that may change inside a module and preserves a stable interface for other modules. Parnas introduced this idea when discussing how to choose module boundaries; the book’s footnote notes that he had shared it in 1971, before the better-known 1972 paper often cited as its source. The same principle helps services keep consumers independent of internal storage choices.

The core idea is to separate details likely to change often from more stable parts, then place a boundary around those details. When the implementation changes but the contract remains compatible, the module can change without forcing its consumers to change. That is why a module should expose as little as possible: once consumers depend on a field, table, or endpoint, taking it back usually requires coordination. Information hiding is related to object-oriented encapsulation but is not exactly the same. Bundling data and behavior in a class is one technique; information hiding also asks which changeable design decisions belong behind which boundary.

If recommendations needs order information, the shortest path may be querying the orders table. But if Order renames a column, splits a table, or changes databases, the consumer can break even though the idea of a “previously purchased order” has not changed. An interface owned by Order can return data selected for the consumer's need. If the consumer must read a large volume, the owner can publish a separate dataset or projection under its own contract instead of permitting arbitrary reads from the source database.

Figure 1-9 makes the problem concrete: Recommendation reads directly from the database owned by Order. The consumer then depends not only on business data but also on the schema, table organization, SQL dialect, and assumptions about the rows. Figure 1-10 replaces the direct read with an Order API call. Figure 1-11 uses a database published by Order for bulk queries, with a structure better suited to the consumer. Both an API and a published dataset leave the internal database under the owner's control, as long as the published contract is maintained.

Design an interface from the perspective of its user: ask what decision or action the consumer needs to make, then define a contract for that need. Do not expose the entire internal schema just because it is convenient today. Once consumers depend on a field, endpoint, or table, removing it requires coordination. A hidden detail can still be published later; once it is widely exposed, it is hard to take back.

This is **outside-in** thinking: start with the needs of the people or services that will actually call the interface, then define the contract and its implementation. The author compares a service contract to a user interface: ask users, try the design, and refine it so they can get their work done. Do not take the internal data model as-is and assume it is the right API for every consumer.

## Synchronous calls make services depend on one another's availability

**Temporal coupling** appears when sending a request and handling it must happen in the same window of time. Figure 1-12 shows Warehouse making a synchronous HTTP call to Order for an order; Order then calls Customer for customer details. All three services must be running and reachable for the operation to complete. If one link does not respond, the upstream call may wait or fail even while its own service is healthy.

The book offers caching as one way to avoid calling Customer in some cases, when Order already has the information it needs. This reduces an immediate dependency but requires a decision about how stale the data may be. Asynchronous communication through a broker lets a request be sent and handled when the receiving service is available, instead of keeping a synchronous call waiting. The sender does not receive the result immediately in that same call. So first ask whether the business operation needs an immediate answer before choosing caching or messaging; asynchronous communication changes timing and coordination, not the underlying business need.

## Domain coupling is necessary; extra data is not

In a system with multiple services, they still have to interact because steps in the business process are related. That is **domain coupling**: the relationships between services reflect relationships in the domain. Placing an order requires knowing which items the customer selected; shipping requires knowing where the items should go. Different services may own that information, so their contracts need to carry the parts required for the work to continue.

A warehouse needs to know which products to pick and where to send them; it may not need internal purchase prices, card details, or a customer's entire history. Business needs create some domain coupling that cannot disappear. We can, however, limit the shared information to the consumer and its purpose.

For example, a PickInstruction can contain SKU, quantity, delivery address, and an order reference; it does not need a copy of the entire Order object and every sensitive field. If the sender emits an event instead of calling an API, the runtime dependency changes direction: Order no longer needs to wait for Warehouse to finish immediately, but the event's meaning, retries, ordering, and consumer replay behavior must now be defined. Choose a call or event based on the business relationship and timing needs, not merely to “reduce coupling.”

In a monolith, an internal interface can be synchronous without using the network. In microservices, two capabilities must cross a protocol and handle communication failures. The business concept can stay the same while the cost of carrying it out changes.

## Release scope creates deployment coupling

**Deployment coupling** means parts have to be released together. In the example of one process with statically linked modules, even changing a single line of code requires building and deploying the entire monolith. That may be enforced by the packaging technology, but it can also come from a process the team chooses.

A **release train** groups changes made since the previous release and deploys them on a schedule decided in advance. It can be a useful step when on-demand releases are not yet practical, but if every service is deployed on each train whether it changed or not, the schedule adds coupling. Smaller changes usually have a narrower risk surface; if something breaks, the team has fewer changes to investigate and can get feedback sooner. This is one reason continuous delivery favors frequent integration, small releases, and the ability to deploy when needed.

Microservices are not required to reduce deployment coupling. Some runtimes, such as Erlang in the author's example, allow a new module version to be loaded into a running process. That capability depends on the runtime and application architecture; the broader principle is to release fewer unrelated parts using a mechanism suited to the system in place.

## Modules and teams need compatible ownership

Conway's law reminds us that system design often reflects how teams communicate. If an organization divides teams into frontend, database, and Java groups but wants to change customer checkout quickly, a feature still passes through three queues and three release schedules. Organizing code by capability can create more useful technical boundaries, but if team ownership still cuts across them, the coordination cost remains.

Figures 1-4 and 1-5 make that organizational distance visible. In the traditional IT model, technical leadership, management, and delivery teams sit in separate silos; product owners are on the business side, and communication must cross the divide. Newman describes the result as unclear product ownership. In the technology-company model in Figure 1-5, product owners work alongside delivery teams around customer-facing product lines, with technical leadership supporting those teams. This arrangement can align ownership with capabilities and reduce delivery contention. It is one organizational option, not a mandatory template or a benefit that appears just by renaming the system microservices.

A cross-functional team can be responsible for developing, testing, deploying, and operating one or more related capabilities. As a team grows, the number of communication relationships it must coordinate can grow roughly quadratically with team size; smaller teams reduce handoffs and clarify decision ownership. A maximum of about 8–12 people or a “two-pizza team” is the authors' guideline in the context they describe, not a scientific limit that applies everywhere.

Figure 1.16 presents **architecture**, **organization**, and **process** as three sides that support rapid, frequent, reliable delivery. Changing architecture while keeping long handoff queues or a manual release process does not create that delivery cadence. The “reverse Conway maneuver” deliberately shapes how teams communicate around the architecture the organization wants. A team should focus on a business mission or capability and be able to build, test, deploy, and operate what it owns; make clear which team is accountable for the service and its service-level goals. As the organization grows, add teams around capabilities and connect them as a “team of teams” when the work requires coordination, rather than creating a shared functional team for every change. This is the authors' organizational design guidance, not a mandatory template.

Do not create a service or module without knowing who keeps it running, who changes its contract, and who responds when its data is wrong. Ownership also does not mean each team invents every convention; shared operational rules and interface practices can help the whole system cooperate.

Independent deployment also needs a reliable release process. Waterfall with large, infrequent releases and many handoffs weakens the benefit of small services; the book's direction is to combine an iterative way of working with high automation. **Continuous delivery** tests and integrates changes often enough to keep a version safe to release to production or users; deployment remains a separate decision. **Continuous deployment** goes one step further and automatically sends every change that meets the release conditions to production. The ideas are related but not identical. Organizational change also affects people: a group may need to let go of an old way of working, pass through an unsettled period, and then establish a new one. Richardson names these phases Ending/Loss/Letting Go, Neutral Zone, and New Beginning. This is a model for understanding change, not a guaranteed schedule for every organization. The note [Architecture Views and Decisions](/en/notes/system-design/architecture-views-and-decisions/) explains how to make ownership and communication boundaries visible in system views.

The book connects continuous delivery with four measures for judging the flow of change. They cover both speed and stability, so optimizing one number in isolation is risky:

| Measure | Question it answers |
| --- | --- |
| Deployment frequency | How often does a team or service deploy changes to production? |
| Lead time for changes | How long does it take for a committed change to reach production? |
| Mean time to recover | When a change causes an incident, how long does it take to restore the service? |
| Change failure rate | What share of deployments require rollback, a hotfix, or another corrective action? |

On page 61, the book also gives Amazon's deployment cadence as roughly 11.6 seconds and Netflix's lead time as about 16 minutes. These are examples from the period when the book was written, not default targets or current measurements. Read the measures by service or team and over time; forcing deployment frequency upward by itself can increase failures instead of shortening feedback.

The book's transition phases also have a concrete FTGO example. A team that owned the shared data model may feel its role is threatened when each service owns its own data model. Ending/Loss/Letting Go is the point of releasing the old way and can involve resistance; the Neutral Zone is an unsettled period of confusion, experimentation, and possibly lower pace; the New Beginning is when people understand and start to embrace the new approach. These labels help leaders recognize different support needs; they do not predict every person's emotions or timeline.

## Microservices create options; they do not create autonomy by themselves

Newman defines a microservice as an independently deployable service modeled around a business domain, communicating over a network, and owning its data behind a well-defined interface. These are characteristics to reason about boundaries, not a checklist that proves a service is independent merely because it has an endpoint. A line-of-code count does not define a service.

Changing the architecture does not change what users need to do: FTGO still has to take orders, collect payment, and deliver food. What changes is how the software is organized to meet **quality attributes** such as maintainability, extensibility, and testability. In this story, those attributes degrade as the application grows. A service split is worth considering only when a specific boundary can improve that problem; the number of services does not guarantee better quality by itself.

In the chapter opening, Newman traces microservices to practices that already existed: Domain-Driven Design helped model business domains; continuous delivery made frequent releases practical; the web and hexagonal architecture shaped communication and the placement of logic; virtualization and infrastructure automation made environments more flexible; and small teams owning a service lifecycle contributed operating experience. Microservices therefore grew from accumulated ideas and practice rather than appearing as an isolated invention. This is the author’s account of their evolution, not a required path for every organization.

Richardson describes microservices as an **architectural style** in the implementation view: an application consists of multiple deployable components; each component is a service, and the connectors are the protocols through which they collaborate. A monolith, in the same view, is one deployable component. This definition does not dictate the internal structure: a monolith can still have clear modules and use hexagonal architecture; each service can also have its own logical view, with business logic inside and adapters around it. Keep two questions separate: how is code organized internally, and into how many components are the parts released and operated?

The authors treat the interface and ownership as stronger modularity: consumers have a harder time bypassing the API to reach implementation, and a service can be developed, tested, deployed, or scaled independently when its contract and organization really allow it. “Technology agnostic” means the contract does not require consumers to know the implementation; it does not require every service to use a different language. A team can choose one stack for all services if that makes them simpler to build and operate.

This also does not require the team to change its language, cloud platform, and deployment tools all at once. Newman recommends starting with technology the team already knows, addressing distributed-systems problems as they appear, and introducing new technology only when it solves a concrete problem. Kubernetes, Docker, a public cloud, or a separate language for every service are options, not requirements for calling an architecture microservices. Changing several layers at once also makes it harder to tell which change produced a benefit or caused a failure.

| Possible outcome | What must be true for it to appear |
| --- | --- |
| Independent deployment | A service can change and release without requiring a consumer or provider to deploy at the same time |
| Independent scaling | The capability's workload differs enough for separate instance and resource management to be useful |
| Team autonomy | The team owns the contract, data, and pipeline without constantly negotiating cross-service changes |
| Technology experimentation | The team can operate another stack, library set, and safe delivery process |
| Better fault isolation | Processes and resources are truly separate, and a dependency failure does not stop every service together |

Figure 1.7 applies the idea to FTGO. The customer and courier mobile apps enter through an **API Gateway**; restaurants use the **Restaurant Web UI**. The gateway exposes a REST API and routes requests to business services. Each service has a REST API and its own datastore: Order manages orders, Delivery handles delivery, Restaurant stores restaurant information, Kitchen handles meal preparation, Accounting handles billing and payment, and Notification sends messages. Accounting calls Stripe; Notification uses Twilio or Amazon SES. Callers go through a service API instead of reading its private tables.

This is one architecture example, not a standard service list for every food business. Compared with Figure 1.1, capabilities that were modules inside one Java WAR now have separate APIs, datastores, and deployment units. A team can develop, test, deploy, and scale them independently when the contracts and workflow allow it. The note [Service Boundaries and Independent Deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/) explains the conditions that let this independence survive schema changes and periods when old and new versions run together.

Figure 1.8 makes the delivery conditions concrete: the Order, Restaurant, and Delivery teams each have a repository and CI pipeline for getting their service into production. The book links release speed to three capabilities: a service is small enough for automated tests to be practical; a local change can be deployed without waiting for another service; and the team owns development, testing, deployment, and operation. When these conditions hold, the path from change to user feedback gets shorter. If services still share a schema, frequently changing contracts, or a common release train, more processes do not necessarily create more speed or autonomy.

“Key Benefits” also points out that many benefits already belong to distributed systems in general. Microservices’ finer granularity can make them easier to apply selectively, but more services and connections also add deployment, observability, and failure-handling work. A service boundary acts as a **bulkhead** only when a failure cannot spread through dependencies or shared resources; then the rest of the system may continue or deliberately offer reduced functionality. This is a capability to design, not an automatic result of splitting processes.

Figure 1-1 uses a social network as an example: Friends uses Go with a graph database, Posts uses Ruby with a document store, and Pictures uses Java with a blob store. Each capability can choose technology that fits its data and operations. The figure illustrates an option, not a recommendation to create many stacks for every service; skills, libraries, security, observability, and support costs must justify the workload benefit. One common stack may be more sensible when workloads do not differ enough.

The chapter also contrasts microservices with some traditional forms of SOA: a smart ESB, shared protocols, or a shared schema can concentrate logic and data in the pipe or enterprise model, while microservices emphasize simple communication and data ownership by each service. This is the authors’ framing of differences in modularity. SOA is a family of architectures with many variants, so do not infer topology or coupling from the SOA or microservices label without examining how the system actually works.

These are options an architecture can enable, not guarantees. A microservice system with a shared database, shared release train, and frequently changing interfaces can remain tightly coupled. A modular monolith with clear ownership can let teams develop in parallel even though they release together.

## Distributed costs have to be paid every day

A microservice is part of a distributed system. A network call is slower and more variable than a method call; packets can be lost or a service can be unavailable; a call can time out after the other side has already performed the operation; and each dependency needs monitoring, deployment, security, and recovery. A use case that crosses services may need a saga instead of one database transaction, API composition or a CQRS view instead of a direct join, and contract tests instead of relying on one enormous end-to-end test.

Chapter 2 of *Microservices Patterns* turns those costs into five tests for a boundary. **Latency:** count the round trips an operation needs; a batch API can combine calls, but if communication is still too expensive, combine services or keep the call in-process. **Availability:** if Order synchronously calls Consumer, Restaurant, Kitchen, and Accounting to create an order, one unavailable service can block the whole operation; messaging can avoid waiting for an immediate response, but introduces multi-step processing and temporary states. **Consistency:** updates to several databases are no longer covered by one local transaction; the book introduces a Saga as a sequence of local transactions, accepting eventual consistency when the workflow permits it. **A consistent view:** each database can be locally consistent without providing one globally consistent ACID snapshot; if the business truly needs one, the related data may need to live in the same service. Finally, a **god class** often signals that multiple responsibilities and models have been entangled; context-specific models can separate them, but require explicit contracts and synchronization. The Order example and API collaboration map are in [Bounded Contexts and Data Ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/).

More services also mean more moving parts: discovery, deployment automation, health checks, logs, traces, metrics, configuration, security, and on-call work. A feature that spans services needs rollout plans that respect dependencies and compatible contracts. If a service is separated without the automation or delivery skills to operate it, its “independence” exists in the diagram but not in the team's workflow.

This is the point of “No Silver Bullet”: microservices are not free, do not fit every problem as a golden hammer, and retain the difficulty of distributed systems. Before expecting their benefits, a team needs to handle deployment, testing, monitoring, scaling, and resilience well. Questions such as cross-service transactions or CAP can also arise; they need explicit design and do not disappear just because more processes were created. The organization and system determine how far decomposition should go.

This is why a modular monolith is often useful: it lets a team practice boundaries and ownership within one deployable before taking on every network failure mode. It does not remove database failures or external dependency failures; it avoids turning every internal call into a network call.

Richardson calls the result of choosing poor boundaries a **distributed monolith**: services remain tightly coupled and must be released together, while the team also pays for network latency, partial failures, and operational work. The system carries the drawbacks of a monolith and a distributed system without gaining autonomy. There is no general algorithm for choosing the right services up front; decomposition is a design decision to check against the domain, real change patterns, and the team's operating capabilities.

This affects when to adopt the architecture. While a product still needs to experiment with and rapidly change its business model, splitting into services can slow each change because multiple components must be coordinated, tested, and deployed. Starting with a monolith may make sense; when complexity in an existing application becomes a real problem, the team can refactor and separate capabilities with clear boundaries. This is the author's argument in the 2015 edition, not a rule that every startup must use a monolith or every large system must use microservices.

The obstacles also show up in tools and workflow. Traditional IDEs, tests, and development environments often assume one application; testing several services together is harder, so teams need suitable automation and delivery skills. The book names Spinnaker, PaaS offerings such as Cloud Foundry/OpenShift, and Docker Swarm/Kubernetes as publication-era examples. Treat them as illustrations of the need for automation, not current technology recommendations. When a feature changes several services, its rollout plan must respect their dependencies; a monolith can often release the whole change as one unit.

Giving each service its own database also makes cross-service transactions and queries harder. This section previews possible directions: use a Saga to maintain consistency across a multi-service business workflow, and API composition or a CQRS view to query data owned by several services. See [Sagas: compensation and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/), [CQRS, projections, and query freshness](/en/notes/system-design/cqrs-projections-and-query-consistency/), and [API gateways, BFFs, and API composition](/en/notes/system-design/api-gateway-bff-and-composition/) for the mechanisms and their limits.

## The scale cube separates replication from decomposition by responsibility

*Microservices Patterns* uses the scale cube to distinguish three ways to increase a system's capacity:

| Axis | What changes? | What question can it help answer? |
| --- | --- | --- |
| X — horizontal replication | Run N identical instances behind a load balancer | Do we need more capacity or availability for the same application? |
| Z — data partitioning | A router sends requests to the instance responsible for part of the data, such as a customer ID | Can the data or traffic be split into partitions? |
| Y — functional decomposition | Divide the application into services around groups of responsibility | Does complexity or delivery speed require more independent modules? |

Figures 1.4–1.6 show the three axes using the same kind of request. On X, a load balancer sends a request to any replica because the instances perform the same function and have the same logical data. On Z, a router reads the request’s `userId` and sends it to the instance responsible for that user’s partition; the replicas run the same code, but each holds only a subset of the data. On Y, the application is divided by function into Order, Customer, and Review services. A service can still be replicated on X and, when its data fits, partitioned on Z. Y changes functional structure; X and Z change replication or data partitioning.

The book's example makes the cost of the X axis concrete: an application needs 16 GB of memory, so running two identical copies allocates 32 GB. If the Customer module needs about 2 GB to run efficiently, two copies of that module need about 4 GB before overhead, instead of duplicating the whole application. The Y axis can let us scale the Customer capability separately, but this is only illustrative arithmetic; the new service still has overhead, dependencies, and resource needs to measure in a real environment.

Figure 1-2 makes per-service capacity visible: its example has three Posts instances, two Friends instances, and six Pictures instances. If Pictures carries more load, we can add its instances instead of replicating the whole application; the counts illustrate the idea and are not an optimal ratio. Newman also describes Gilt moving away from a Rails monolith as traffic grew, then using on-demand provisioning to allocate resources more closely to demand. The service count he reports is a snapshot from the book’s publication period, not a design target today. Real cost savings still require suitable deployment boundaries, routing, resource provisioning, and trustworthy load measurements.

The Z axis also runs multiple copies, but each one owns only part of the data. If each copy needs to access only its own data, this can use fewer resources than making every copy load the full dataset; if a partition fails, only some data may become temporarily inaccessible. In return, the application needs partition-aware routing and a plan for repartitioning and recovery. Partitioning alone does not guarantee that data remains available; the outcome also depends on replication, backups, and recovery procedures. X and Z mainly change how capacity is added; Y targets functional decomposition and modularity. Y does not mean creating a service for every entity or table. A modular monolith's modules can also be organized along the Y axis while remaining in the same deployable.

## Service size depends on context, not lines of code

The word “micro” can make us search for a line-of-code count or a fixed time limit. Newman treats size as contextual: someone who has worked on a system for 15 years may find a 100,000-line codebase easy to understand, while a new team member may find it too large. A company just beginning a migration, perhaps running ten services or fewer, will answer differently from one that has operated microservices for years and now runs hundreds. A line count or service count by itself therefore cannot tell us whether a boundary is small and understandable for the team doing the work.

The history of the name is another reason not to treat “micro” as a unit of size. Newman recounts that in 2011 James Lewis used “micro-apps” for small, replaceable components that could deliver a function quickly and be rewritten in another technology stack if scaling later required it. In a follow-up discussion in 2012, they realized these were not self-contained applications, so “microservices” was a better description. The central idea is a scope that is easy to understand and change, not a line-count limit.

Newman suggests asking two practical questions: how many services can the team operate, and how can it choose boundaries without creating a tightly coupled system? Richardson describes a service as a focused mini-application, not necessarily an extremely small one. A small, stable interface that is easy to change matters more than an arbitrary code limit. Start with a small number of well-bounded modules or services, observe real changes, and split further only when there is evidence that the team needs it.

A useful question is “small enough, and no smaller”: smaller services can increase some microservice benefits, but they also increase dependencies and coordination. Too many pieces make the system difficult in a different way. Choose a size whose responsibility and contract the team can understand, then split further only when independent change, load, or ownership is worth the added connections. The team’s operating ability and the domain’s actual complexity matter more than a two-week limit or a line count.

*Building Microservices* recounts ThoughtWorks splitting SnapCI and Go-CD rather early; their use cases differed in subtle ways the team had not predicted, so changes began spreading across services. They merged the system to learn the domain, then split it again about a year later along more stable boundaries. This is one team’s experience, not a rule that every system must start as a monolith. The note on [migration goals and readiness](../migration-goals-and-readiness/) gives the fuller account of how an early split can slow learning and when to reconsider it.

## Use the domain to choose boundaries; do not start by organizing the database

A business-capability change helps us see where code may need to stay together. Domain-Driven Design provides concepts for understanding vocabulary, rules, and deeper boundaries:

- An **aggregate** is a domain unit with a lifecycle and state transitions; its state-handling behavior and data are grouped together. Other code can request a transition, but the aggregate can reject it when an invariant would be violated.
- A **bounded context** is a scope in which a model and its language have consistent meaning. It can contain one or more aggregates; some details are exposed through a contract while others remain internal.
- A context is often a useful first boundary for a module or service that contains one or more aggregates. If a real need to split appears, the boundary between aggregates can be considered later. Internal restructuring can remain hidden behind the existing contract.

Figure 1-17 shows two ways to coordinate an invoice aggregate. Payment can send a request for Invoice to transition to `Paid`, or emit a `Payment Received` event for Invoice to react to. Either way, the Invoice aggregate protects its lifecycle and can reject an invalid transition. Figure 1-18 relates Customer and Order as separate aggregates: one Customer may be associated with multiple Orders. A relationship in the real world does not mean every object must belong to one aggregate or service.

Figures 1-13–1-16 use an order to show domain coupling through data and communication. The initial payload sent to Warehouse includes a customer ID, payment amount, card number, and item list; the warehouse does not need payment data to package an order. A `Pick Instruction` narrows the payload, initially to a customer ID and the items to pick. Warehouse still needs to ask Customer for the destination, so Figure 1-15 adds the address and email to the instruction to avoid that call. Every shared field should serve a specific consumer task instead of copying the entire `Order` object.

The instruction can travel through an API, where Order Processing calls Warehouse and depends on it being able to receive the call. Or Order Processing can emit an `Order Placed` event for Warehouse to consume; Warehouse then reacts to the event instead of being called directly. The event changes the direction of dependency between the two capabilities, but it does not remove their need to exchange information for the business process to finish. Both approaches can be reasonable; the choice depends on how the two sides relate and how their work is ordered.

Newman introduces **Event Storming** as a way to explore the domain with people who understand the business, including non-developer colleagues. It helps the team clarify vocabulary and responsibility before turning a cluster into a technical boundary. It is a tool for asking questions; it does not decide that every event or aggregate needs its own service.

A bounded context is also described here as an organizational boundary with explicit responsibilities. For example, Warehouse handles packaging and shipping, while Finance handles payroll or shipping costs; the type of forklift used in the warehouse is an internal detail Finance does not need to know. A context can contain several aggregates, some exposed and others internal. Only when contexts are mapped to services do their relationships become inter-service dependencies.

Aggregates and bounded contexts can both provide cohesive units with a clear interface to the wider system. An aggregate focuses on one concept and its lifecycle; a bounded context groups several aggregates under one model. The book therefore suggests starting with fewer services, each covering a bounded context, then splitting along aggregate boundaries once the domain is better understood and there is a reason. If the inside is decomposed later, a coarser external contract can still hide that change.

This is an introduction to choosing boundaries, not a full analysis of contexts, context maps, invariants, and models. Newman explicitly says that a full treatment of DDD is outside the chapter's scope and points readers to Eric Evans's *Domain-Driven Design: Tackling Complexity in the Heart of Software* or Vaughn Vernon's *Domain-Driven Design Distilled* for further study. These concepts should be grounded in the domain's language rather than applied as a ready-made template to every application.

## Patterns compare solutions along with their limits

A useful pattern describes a problem in a particular context, the **forces** in tension, the outcome—including benefits, drawbacks, and new problems—and relationships to other patterns. Predecessor and successor relationships help explain which problem leads to another; alternatives show different solutions to the same problem; generalization and specialization show broad patterns and particular cases. A pattern is vocabulary and a blueprint for discussion, not a formula that guarantees success.

The book uses Strategy to illustrate the format, starting with accounts that may follow different overdraft policies. An `Overdraft` interface encapsulates the algorithm; concrete strategies implement individual policies; and `Account` uses the selected strategy. The pattern lets us replace the algorithm without packing every variation into one branch of conditionals. It illustrates a solution structure; use it when the policies really need to be interchangeable.

Figure 1.9 emphasizes two more parts of a pattern. **Forces** list requirements that may conflict, helping a designer decide what to prioritize in the current context. **Resulting context** records the benefits achieved, the drawbacks that remain, and new problems introduced by the choice. Relationships between patterns can also group them by problem area. Recording both gains and losses helps prevent a decision from listing only arguments in favor of one technology.

The pattern language in *Microservices Patterns* first helps us decide between a monolith and microservices. If we choose microservices, Figure 1.10 organizes the decisions into three layers: **application patterns** such as decomposition, database architecture, querying, data consistency, and testing; **application-infrastructure patterns** such as cross-cutting concerns, security, messaging, communication, reliability, and observability; and **infrastructure patterns** such as deployment, discovery, and external APIs. Figure 1.11 presents two alternative decomposition strategies: by business capability or by subdomain in domain-driven design. They are ways to frame boundary decisions, not two steps that must always be applied together.

Page 54 also groups communication patterns into five areas: communication style, discovery, reliability, transactional messaging, and external APIs. This is a map for asking what communication mechanism a system needs, how it locates services, how it handles failures, how publication connects to a data transaction, and how external clients reach the system. Examples such as RPC or messaging, a service registry, a circuit breaker, a transactional outbox, and an API gateway are explained in dedicated notes: [service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/), [service discovery and proxies](/en/notes/system-design/service-discovery-proxies-and-sidecars/), [circuit breakers and bulkheads](/en/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/), [outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [deployment and rollback](/en/notes/system-design/deployment-rollouts-and-rollback-boundaries/), and [distributed testing and contract confidence](/en/notes/system-design/distributed-testing-and-contract-confidence/). We do not need to design every group while building a modular monolith. If we split services, however, these are system questions to answer—not details automatically solved by adding another process.

Figure 1.12 moves from group names to concrete examples. The table is a reading map: it helps identify the problem being addressed, while the mechanics, guarantees, and trade-offs are examined in the specialist notes.

| Problem | Choices in the book's map | Question to clarify |
| --- | --- | --- |
| Calling a service | Messaging, remote procedure invocation (RPC), or a domain-specific protocol | Does the caller need an immediate result? If a synchronous call times out, what does that mean for business state? |
| Finding a service | Client-side or server-side discovery; a service registry; self-registration or third-party registration | Who updates instance addresses, and what happens when the registry or an instance is stale? |
| Handling failure | Circuit breaker | Are timeouts and open/closed states defined, or does the caller retry indefinitely? |
| Connecting a data write to message publication | Transactional outbox, polling publisher, or transaction-log tailing | How do we avoid a successful database write with a lost event, or a duplicate event? |
| Serving external clients | API Gateway or Backend for Frontend (BFF) | Can the gateway compose client-facing APIs without becoming the home of all business logic? |

Data-consistency and query patterns sit beside the communication map because they address the consequences of giving each service its own database. The book argues that traditional 2PC is not a suitable foundation for the microservice architecture under discussion; a cross-service business transaction is therefore commonly divided into local transactions in a **Saga**, with a compensating action available when a later step fails. Figure 1.13 places Saga alongside aggregate, domain-event, and event-sourcing patterns to show their relationships. It does not mean every Saga must use event sourcing. The note [Sagas and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) covers the mechanics and trade-offs.

Two representative approaches to combining data from services appear in Figure 1.14. **API Composition** calls the required APIs and joins their results in one place; it is easy to follow but can increase call count, latency, and failure points. **CQRS** maintains a query model updated from the services that own the data; queries can be simpler, but replicas can lag and consistency must be handled. These are alternatives with trade-offs, not steps that must both be used. See [API composition and BFF](/en/notes/system-design/api-gateway-bff-and-composition/) and [CQRS, projections, and consistency lag](/en/notes/system-design/cqrs-projections-and-query-consistency/).

Figure 1.15 contrasts the traditional approach of packaging multiple services in a language-specific format such as WAR with approaches that encapsulate each service's stack: a service per VM, a service per container, a self-service platform for deploying and managing services, or serverless, where the platform runs uploaded code. The figure also relates “multiple services per host” to “one service per host.” Giving each service its own stack avoids requiring the entire system to share one runtime, but VM, container, and managed-platform choices carry different isolation and operating work. The book argues that microservices need highly automated deployment infrastructure; a package format alone does not meet that need well. See [deployment, rollout, and rollback](/en/notes/system-design/deployment-rollouts-and-rollback-boundaries/).

The observability section lists complementary views: a health-check API reports whether a service can meet an operational request; log aggregation collects records; distributed tracing connects spans for one request using a trace ID; exception tracking groups errors for investigation; metrics use counters and gauges to show trends; and audit logs record actions that need traceability. No single signal explains an incident by itself. The note [observability, SLOs, and incident reasoning](/en/notes/system-design/observability-slos-and-incident-reasoning/) explains how to use them together.

Service tests can be faster and more isolated than tests of the whole system, but we still need to verify the services that must collaborate. The book names consumer-driven contract tests, consumer-side contract tests, and service component tests; it also warns that a large end-to-end suite can be slow and brittle, weakening the feedback loop. The goal is not to remove every end-to-end test, but to test at the right boundaries and keep cross-system scenarios deliberate. Externalized configuration lets an application use environment-specific endpoints or credentials; a microservice chassis provides shared infrastructure concerns that services need. For security, the book's example authenticates at an API Gateway, then passes an access token such as JWT for services to validate and use to resolve permissions. This is a pattern to assess against a threat model, not a complete security design for every system. See [distributed testing and contract confidence](/en/notes/system-design/distributed-testing-and-contract-confidence/) and [service identity, authorization, and secrets](/en/notes/system-design/service-security-identity-and-secrets/).

## Choose architecture for the problem and the team's capabilities

| Current situation | Option to consider | What to verify |
| --- | --- | --- |
| The product is still finding product-market fit; one team can work on one deployable | A monolith with modules around capabilities | Can ownership be preserved and arbitrary code/data access avoided as the system grows? |
| Many teams change the same areas and features wait on coordination, but separate releases are not yet needed | A modular monolith | Can module APIs and data-write ownership be enforced before changing the team structure? |
| A capability has sufficiently distinct load, compliance, release cadence, or ownership needs | Consider separating a service | Does the team have the automation, observability, failure handling, and capacity to operate another distributed component? |

These options are not mandatory steps in a fixed ladder. A modular monolith can remain useful for years; a service may not need to be split again; and a team can keep part of the monolith while extracting only a capability with a concrete need. Do not choose microservices in the name of “scale” without saying whether the goal is to scale workload, organization, or the rate of change in a particular area.

## Worked example: order, inventory, and payment in one process

Suppose a customer orders two units of SKU-7 for a total of 500,000 VND. Order coordinates the use case; Inventory owns stock and reservations; Payments owns authorization and capture. The three modules run in one application and may share a database server, but each module changes only its own state.

```mermaid
sequenceDiagram
    actor C as Customer
    participant O as Order module
    participant I as Inventory module
    participant P as Payment module
    C->>O: Create order (SKU-7 × 2)
    O->>O: Validate order rules
    O->>I: Reserve(order-42, SKU-7, 2)
    I-->>O: Reservation res-9 accepted
    O->>P: Authorize(order-42, 500000)
    P-->>O: Authorized payment-31
    O->>O: Mark order accepted
    O-->>C: order-42 accepted
```

**Initial state:** SKU-7 has 12 available units; order-42 does not exist; there is no payment authorization. **Input:** order-42 requests two units for 500,000 VND. **Order:** Order checks its rules, asks Inventory to reserve stock, then asks Payments to authorize the amount. **Outcome:** Inventory holds two units, Payments stores an authorization, Order changes to accepted, and the customer receives the order ID. This illustrates one process; it does not claim every step is in one database transaction or fully define compensation if payment is declined.

If the condition changes and Payment declines the request, the order must not become accepted; Order asks Inventory to release the reservation. If the modules communicate over a network, a timeout does not prove payment failed—the result may be unknown, so the request needs idempotency or a status lookup. In a modular monolith, local calls avoid network timeouts between modules, but business error rules and ownership of state still need to be defined.

If each module keeps its repository and state private, a change to inventory calculations can stay in Inventory. If Order reads the inventory_stock table directly to optimize a query, the module boundary has been broken; today's convenience becomes a hidden dependency for a future migration.

## Self-check: are three folders enough to make three modules?

No. Imagine moving code into orders/, inventory/, and payments/, but all three packages can change a shared Order model, import one another's internal repositories, and write directly to the same tables. Folder names do not stop changes from spreading. The modules still depend on implementation, data ownership is unclear, and one feature may need to change every area.

To make boundaries real, state which operations each module exposes; which entities and invariants it owns; which consumers may read or request data changes; which dependencies are forbidden; how the build or CI checks those rules; and which team takes changes and incidents. Then try a concrete feature such as adding gift wrap: what state and rules change, which modules actually need to coordinate, and is that coordination required by the business or by the way the code is divided?

If a feature needs all three capabilities, coordination may be correct for the domain. The goal is not to force every change through one folder; it is to make each dependency visible, limited, and explainable.

## Sources and scope

This note interprets the sections read directly:

- Chris Richardson, *Microservices Patterns: With Examples in Java*, Preface, PDF pp.19–21 and p.24, and Chapter 1, pp.31–62: the author-attributed Cloud Foundry monolith experience, the scale cube, pattern language, microservice benefits and drawbacks, and when a monolith may fit.
- Sam Newman, *Building Microservices*, Chapter 1, physical PDF pp.21–31: the approach’s historical roots; service size and autonomy; technology heterogeneity (Figure 1-1); resilience and failure boundaries; targeted scaling (Figure 1-2); deployment and team alignment; composability, replaceability, the source’s SOA comparison, shared libraries and in-process modules, and the “No Silver Bullet” limit. Gilt, OSGi, Erlang, and the named technology examples are retained as publication-era illustrations, not current recommendations.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 1, PDF pp.18–49: microservice definitions and independent deployability, capabilities, data ownership, monolith/modular monolith/distributed monolith, cohesion/coupling, information hiding, and an introduction to DDD.
- Sam Newman, *Building Microservices*, Chapter 3, PDF pp.49–58: the criteria for a good service, cohesion and coupling, the cost of changes crossing technical boundaries, the SnapCI/Go-CD example that was split early and then recombined, and the chapter’s boundary-selection summary. This note keeps the implications for modularity and change cost; bounded contexts and business models are explained in more depth in [Bounded Contexts and Domain Ownership](../bounded-contexts-and-domain-ownership/). The SnapCI/Go-CD story is one source example, not a required migration path for every system.
- Huseyin Babal, *gRPC Microservices in Go*, Chapter 2, PDF pp.31–35: monolith/microservice benefits and costs, development/deployment/scaling constraints, and the three scale-cube axes. The chapter’s examples illustrate trade-offs; they do not prove that a product should split services by a fixed rule.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.64–74: software architecture, microservices as an architectural style in the implementation view, the distinction between one monolithic component and multiple deployable services, and their connectors. The note uses this definition to distinguish internal structure from deployment units; APIs and distributed-system costs are explained in their dedicated sections.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, physical PDF pp.79–87: system operations and their pre/postconditions; the FTGO query and business-capability examples; mapping capabilities and subdomains to service candidates; and SRP/CCP as decomposition heuristics. The book’s proposed mapping is an initial design to test against collaboration and change costs, not a fixed service topology.

The Order–Inventory–Payment example is a synthesized teaching scenario. This note does not claim that a modular monolith must be a stepping stone to microservices, that every module must have its own physical database, or that a DDD boundary automatically matches a deployable.
