---
title: "Service Boundaries and Independent Deployment"
category: "System Design"
tags: ["system-design", "microservices", "service-boundaries", "independent-deployment"]
description: "Follow why two separate processes may still need coordinated releases when they share a schema, and how contracts, data ownership, and compatible rollouts can create room for independent change."
updated: 2026-11-28
translationKey: "system-design/service-boundaries-and-independent-deployment"
draft: false
---

Order and Billing run as separate processes. The team expects to release either service on its own until it adds `currency_code` to the `orders` table. Order needs to write the currency; Billing also reads and updates the same table. If the migration and the two application versions are not deployed in a compatible order, this small change can make one side reject writes or misread data. The processes are separate, but their data boundary and release still tie them together.

This note breaks “independence” into concrete capabilities: building and deploying separately, changing a contract while consumers continue to work, owning the state a service writes, and operating a component when a dependency fails. We will follow a schema change from a coordinated release to a rollout that can proceed in stages. The example uses two Go services and one PostgreSQL cluster; each service does not need its own physical database server. Order and Billing name responsibilities in this example. They are not a recommendation that every company should split its system in exactly this way. In the preface, Sam Newman describes microservices as relatively small services that collaborate while keeping their own lifecycles, usually modeled around business domains. Separate lifecycles can give teams more autonomy, but each additional service also adds coordination and operational work. The number of services therefore does not measure autonomy by itself: a boundary helps only when it keeps changes independent enough to justify the added distributed-system cost. The book also deliberately focuses on architectural ideas rather than specific technologies because implementation details change faster than the ideas behind them. Read its tool examples in their publication context, and check current documentation before applying them.

You should be familiar with [business boundaries and the modular monolith](/en/notes/system-design/modular-monolith-and-business-boundaries/), [bounded contexts and data ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/), and [architecture boundaries and dependency direction](/en/notes/system-design/architecture-boundaries-and-dependency-direction/). The note on [API communication](/en/notes/network/api-communication/) explores ways to exchange data in more detail.

## A service is an operational boundary, not a directory name

A service can be built, run, changed, and released as a separate component. That capability is useful only when the rest of the system communicates with it through a stable contract instead of reading its implementation or internal data directly. If Billing is a separate process but imports Order’s internal package, shares its schema, and follows the same release pipeline, we have added another process without gaining independent change.

A module in a modular monolith can have clear responsibilities and an internal API while still sharing one binary and one release. A service usually has a separate process or deployable and communicates over a network. A network call does not make the boundary sound by itself: if both teams must change the same schema, release at the same time, and recover together, their autonomy remains low. The [modular monolith](/en/notes/system-design/modular-monolith-and-business-boundaries/) note discusses ownership inside one deployable; here we look at the work that appears when the boundary crosses a process.

## The API is the boundary clients must cross

A service is a standalone software component that can be deployed independently and provides useful functionality. Clients use its API to request that functionality; the API hides the internal implementation. In Richardson’s description, a service API includes commands, queries, and events:

| Element | Role | Example |
| --- | --- | --- |
| Command | Asks the service to perform an action that changes business data | `createOrder(consumerId, items)` |
| Query | Asks the service to read data without requesting a business-state change | `findOrderById(orderId)` |
| Event | A fact the service publishes after a data change; interested clients can subscribe to it | `OrderCreated` |

Commands and queries are the two kinds of operation a client invokes. An event travels in the other direction: the service reports what happened instead of waiting for a client to ask. For example, a client calls `createOrder`; after Order completes the operation and creates the order, the service publishes `OrderCreated` for interested consumers. An operation’s name describes its business meaning; it does not yet decide whether the request travels through REST, RPC, or a message. The [API communication](/en/notes/network/api-communication/) note explores those protocol choices.

For a boundary to work, clients must use the API instead of calling internal functions or accessing the service’s tables directly. If the published contract and behavior remain stable, the service can change how it stores data or organizes code without exposing those details to clients. This helps keep internal changes local; it does not promise that clients have no dependency on the contract.

An API does not force a service into one runtime packaging format. The book gives examples of a standalone process, a web application, an OSGi bundle running in a container, or a serverless function. Packaging can vary; the two essential requirements remain an API and independent deployability. This does not remove every dependency: a synchronous API can still make a client depend on the provider’s latency and availability.

## External APIs and collaboration operations serve different roles

A user story first gives us a **system operation**—the work a user needs to complete—not yet a URL or protocol. In FTGO, `createOrder` is an Order operation requested by a client. To complete it, Order calls operations owned by other services, such as `verifyConsumerDetails`, `verifyOrderDetails`, `createTicket`, and `authorizeCard`. A service API can therefore include operations for external clients and operations used only by collaborating services; do not publish every internal helper as a public API.

A service can also publish **events** so collaborators can continue a workflow. The book points to Sagas for coordinating multiple steps and event-fed CQRS views for queries; external clients can also receive updates through WebSockets. For a query that combines data from several services, an API Gateway can perform API Composition and return one result to the client. Communication choices must fit latency, availability, consistency, and freshness requirements; the [API communication](/en/notes/network/api-communication/), [Saga](/en/notes/system-design/sagas-compensation-and-business-invariants/), and [CQRS](/en/notes/system-design/cqrs-projections-and-query-consistency/) notes explore those choices.

## “Independent deployment” depends on several contracts

Before calling a service independent, ask which capability is independent:

| Capability | What it requires | What it does not prove by itself |
| --- | --- | --- |
| Build separately | Its source, dependencies, and pipeline can produce an artifact for that service | It does not prove that the service can run or deploy by itself |
| Deploy separately | Configuration, migration, rollout, and rollback work with the versions currently running | It does not prove consumers understand a new contract |
| Change a contract separately | Provider and consumer remain compatible while old and new versions overlap during rollout | It does not mean every API change is backward compatible |
| Own data | One service has write authority and responsibility for the data’s invariants | It does not require one physical database server per service |
| Operate separately | Health, metrics, logs/traces, alerts, access, and recovery procedures are in place | It does not remove failures in shared dependencies |

Newman stresses that this has to become a real release habit: the team should be able to put one service into production without deploying any other service. Merely being able to deploy separately on paper is not enough if every change still waits for a shared release. When that happens, find the contract, schema, or process that is forcing the two parts to change together.

Two services do not need different technology stacks. They can use the same language, PostgreSQL cluster, and deployment platform. What matters is limiting changes through contracts. Whether they should use different stacks is a separate decision with costs in hiring, libraries, observability, and operations.

Independence also does not mean releasing at different times every time. The services may be released together for convenience. The question is whether one must release with the other to preserve correct behavior. If so, find the contract, schema, or process that couples them.

## A shared schema forces changes into the same release rhythm

Initially, Order creates rows in the `orders` table. Billing reads order details and updates invoice status in that table as well. Both processes know the schema’s column names, data types, and rules:

```mermaid
flowchart LR
  O[Order service] -->|INSERT / UPDATE orders| DB[(orders table)]
  B[Billing service] -->|SELECT / UPDATE orders| DB
```

Now add support for multiple currencies. Order must write `currency_code`; Billing must read the correct currency before creating an invoice. If a migration adds a required `NOT NULL` column without a default, the old Order version still sends an insert that omits the column, so the database rejects it.

```text
Before migration: Order v1 INSERT (order_id, total_cents) → succeeds
After migration:  Order v1 INSERT (order_id, total_cents) → missing currency_code → error
                  Billing v1 still reads the old schema and cannot interpret the new currency
```

This is a specific, conditional trace: the insert fails if the migration requires a value that the old code does not send and the database does not provide. Adding `DEFAULT 'USD'` may let the insert continue, but only if every old and new order really is denominated in USD. A convenient default can turn a deployment error into silently incorrect data.

If one team owns the schema while another reads or writes it directly, a schema change is no longer internal. The table-owning team must know all consumers, keep versions compatible, and often coordinate releases. A process boundary has not isolated a change that crossed the shared schema.

## A compatible rollout lets versions coexist temporarily

A migration can be deployed in compatible stages. This example is safe only if the system knows the correct currency for existing data. If it does not, stop and find the source of truth instead of inventing a value.

| Step | Change | Condition for keeping old versions working |
| --- | --- | --- |
| 1. Expand | Add `currency_code` as nullable; do not remove the old column or reject missing values yet | Order v1 can still insert; Billing v1 is not forced to read the new field |
| 2. Populate | Backfill old orders from a trusted source; Order v2 writes the currency for new orders | Check the backfill and track rows still written without a currency by Order v1; create only orders in currencies every Billing version receiving traffic can interpret. Keep a feature gate if Billing v1 does not understand the new currency, and do not contract while an old writer remains |
| 3. Consume | Billing v2 reads the currency through the new contract and handles incomplete records explicitly | Billing v1 and v2 handle legacy data correctly; enable the new currency only after every consumer still receiving traffic understands it |
| 4. Contract | Only after old writers are gone and missing data is resolved, require `NOT NULL` or remove the old representation | There is evidence that old versions have stopped and no consumer still depends on the old column |

The main point is not the name “expand/contract”; it is checking each step against both old and new code. Several releases may be necessary, but that differs from requiring Order and Billing to release at the same moment. If data or contract constraints make a compatible overlap impossible, a coordinated release may be the right choice. In that case, this change does not have independent deployability.

A backfill does not keep the data clean forever by itself. While Order v1 still writes, it can create another order without `currency_code` after a backfill has run. Before the contract step, stop or drain every old writer, reconcile the data again after that point, and confirm that no rows are missing the value. If old writers cannot be stopped immediately, the system needs a way to track and repair new incomplete rows until the old version is gone.

## Running multiple service versions at once needs a time limit or a clear reason

Endpoint versions and service versions solve different problems. One service can accept both `/v1` and `/v2` in one deployment; running multiple service versions means two implementations are alive and a routing rule must choose which one receives each request. This can help when a client group cannot upgrade, such as old devices whose application cannot be changed. The book uses Netflix's historical practice of keeping several service versions for devices like these as an example.

Suppose Catalog v1 and Catalog v2 run at the same time. A router might send old clients to v1 and new clients to v2, or shift some traffic to v2 during a rollout. But a pricing bug must be fixed and released in both versions if both still receive traffic. The team must keep two test paths, route configurations, and monitoring views; the routing layer can also grow more complex. If both versions read or write state, the team must identify the source of truth and ensure that each version understands the format and invariants produced by the other.

Short overlap for a blue-green or canary rollout can help shift traffic and roll back in a controlled way. Risk grows when the overlap has no end date, owner, or condition for retiring the old version. Before keeping multiple service versions, ask: which clients cannot upgrade, what selects a version, which versions need each bug fix, is shared state compatible, and what evidence permits removing the old version? If the need is only to preserve contract v1 while consumers migrate, one deployment that serves both old and new endpoints may cost less than two independent services.

Change one condition: telemetry shows that no consumer calls Catalog v1 anymore, but the team keeps it running “just in case.” If no client or operating requirement depends on it, the reason to keep v1 is gone; verify usage across every route, then retire the old version so the team no longer has to patch and test two implementations.

A migration also needs a clear owner. If both services run DDL against one table, naming the migration directory `orders` or `billing` does not decide who has authority to change the schema. The data-owning service should own its migrations and ensure that changes do not break the published contract.

## Data ownership means write authority and responsibility for invariants

Order should be the only service that decides an order’s state; Billing decides an invoice’s state. If Billing needs to create or change an invoice, it writes invoice data that it owns and uses `order_id` plus Order’s contract to refer to the order. It should not update a `billing_status` column in Order’s table just because that SQL statement is convenient.

“A database per service” first means a logical ownership boundary. Two databases or schemas can live on the same PostgreSQL cluster, but another service should not casually read or write their internal tables. If the teams keep one server to save operational effort, they still need permissions and contracts to protect the boundary. Conversely, giving each service a physical server does not create ownership if both still depend on the same table or release process.

```mermaid
flowchart LR
  O[Order service] --> ODB[(Order data)]
  B[Billing service] --> BDB[(Billing data)]
  B -->|GET billable order| O
  O -. OrderBecameBillable event .-> B
```

Billing can ask Order through an API when it needs the current state at the moment it creates an invoice. If Order is unavailable, the call may be slow or fail; Billing needs a timeout and behavior that fits the business rule. Alternatively, Order can publish an event and Billing can maintain a local projection. The projection reduces the need to call synchronously on every request, but it can be stale, events can arrive late or more than once, and Billing must handle those cases. Neither option is automatically “more independent” for every workflow.

A contract does not turn owned data into shared data. An API or event should state its meaning and version; consumers should not depend on the provider’s tables or internal types. If Billing requires a transactionally current state but receives only an asynchronous event, the product requirement and read mechanism do not match. Choose a different contract or state the acceptable delay explicitly.

A contract can also make it possible to compose capabilities into a new workflow or replace an implementation without exposing the provider’s internals. That is not plug-and-play: consumers still depend on the published meaning and behavior, and a synchronous API still adds latency and availability dependencies. Replacing an implementation also requires preserving behavior and planning data migration; an endpoint with the same name is not enough to make the replacement safe.

## Shared code and in-process modules have different trade-offs from services

A shared library helps reuse functions or types. In exchange, consumers are coupled to its language/platform, version, and release process. If a shared library packages an entire database model, a small model change can force many services to upgrade together. A library suits genuinely shared code; it does not replace the contract between two business owners.

The book offers a useful criterion: a shared library fits functionality that is unlikely to change; a generic `Money` type may be a better candidate than an `Order` workflow that changes with one capability’s rules. If several services embed a business object or logic that changes often, one edit can force all of them to rebuild and redeploy. An API between the owners usually makes the change boundary clearer.

A module in one process can have a clear lifecycle or API boundary, especially in a runtime that supports module reloads. But it still shares a process, resources, and most of the failure domain; in some platforms, code may gradually call across its internal APIs. A module helps organize or replace implementations, but does not provide independent network scaling by itself.

A separate service or process creates a clearer seam: one side cannot directly call a function or update a variable inside the other process. In return, all communication goes over a network, adding timeouts, retries, authentication, discovery, schema evolution, and potentially stale data. A process boundary is useful when deployment, scaling, failure, or ownership needs a real boundary. Do not choose it only to force cleaner code if a module boundary meets the need.

## Measure service size by how independently it can change

The word *microservice* can make us assume that a service must be tiny. But line count does not tell us whether its boundary is useful. A more practical question is whether a small team can understand, test, and deploy the service with a short lead time and little coordination with other teams. A service with substantial code can still have a clear boundary; a small service can still be tightly coupled if every change pulls in several neighbors.

Revisit a boundary when one service needs many teams to finish a change, takes a long time to test, or is frequently modified only because a neighboring service changed. Those are signs that its responsibility may combine different capabilities or that the services are not actually loosely coupled. A further split helps only if it reduces that coordination without turning a business operation into a longer chain of network calls. Treat this as a signal to investigate, not an automatic rule to split by headcount or line count.

## A distributed monolith pays distributed-system costs but still releases together

Imagine Order and Billing have separate pipelines on paper, but write the same schema, share database types through an internal library, and wait for one another before each release. Each interaction still needs network calls, timeouts, and observability as in a distributed system, while each change still requires the coordination of a monolith. This is a distributed monolith: multiple processes whose ability to change is still locked together.

A shared database is not the only cause. Constantly changing contracts, synchronous call chains that require many services to be available at once, a shared library released as one version, or an organization-wide release train can also reduce autonomy. Trace one feature: who changes code, which migration runs first, which service needs a new version, which checks must pass, and who waits for whom? The real deployment graph reveals where separate processes still form one coordination unit.

Services do not have to become independent immediately when they are split. A team may first create process boundaries to isolate runtime, then separate write ownership, design compatible contracts, and automate rollout. But name the intermediate state accurately: processes have been split; release and data ownership have not.

## Benefits appear only when the matching operational capabilities exist

| Potential benefit | Required condition | Cost or limit |
| --- | --- | --- |
| Release small changes faster | Automated pipelines, compatible contracts, and workable rollout/rollback | Requires versioning, migrations, and consumer checks |
| Scale one capability on its own | Its workload differs enough and it has separately controllable resources | Adds instances, connection pools, capacity planning, and infrastructure cost |
| Isolate failures | Dependencies and resources do not create one shared failure domain; degradation is reasonable | Networks still fail; timeout, retry, and load shedding need design |
| Choose technology for a workload | Teams can develop and operate multiple stacks | Adds skills, toolchains, libraries, security work, and hiring needs |
| Give teams autonomy | Teams own contracts, data, deployment, and on-call operation | Requires real ownership and API coordination; a poor boundary increases communication |
| Replace or remove an implementation more easily | The contract preserves required behavior and data can be migrated | Migration remains risky; compatibility and rollback need a plan |

An example in *Building Microservices* is an Accounts service that both writes financial records and runs expensive reporting queries. If reports compete with critical writes for CPU, connections, or I/O, the reporting capability can be separated so the workloads and their failure expectations can be managed independently. This still needs a data contract and introduces freshness, operational, and deployment costs; splitting a service does not make reports correct or data consistent by itself. The reporting-store design is covered in [the microservice operations and reporting-store note](/en/notes/system-design/microservice-growing-pains-and-governance/).

Microservices are not a cure for a large codebase. They bring distributed work: deployment automation, configuration and secrets, observability, access control, recovery, support for old versions, contract tests, and handling data across services. If a team cannot support this work, a modular monolith may provide good boundaries with fewer failure modes. The note on [choosing among a monolith, modular monolith, and microservices](/en/notes/system-design/modular-monolith-and-business-boundaries/) explores that decision.

## Check your understanding: are the two processes autonomous?

Order and Billing run in two processes but both read and write the `orders` table. Changing `total_cents` to `amount` requires a migration and releases from both services in the same window. What independence did the process boundary create, and what is still missing?

**Answer:** The two processes can be built or started separately, and some runtime failures can be limited if their resources are truly separated. Independent deployment of this data change is still missing: Billing depends on Order’s internal schema, and both teams write to one table. We need to name Order as the owner, stop Billing’s direct writes, publish a business-level API or event, design a schema/contract that remains compatible across old and new versions, and roll out in stages. If compatibility is impossible, the two services still need a coordinated release for this change. Record that coupling instead of calling them autonomous.

**Transfer question:** A team replaces the shared database with a synchronous API from the data-owning service. Where has autonomy increased, and what new coupling has appeared?

**Answer:** The consumer no longer depends directly on the table and can follow an API contract, so the owner can change its internal schema while preserving that contract. But each call now depends on the network, a deadline, and the provider’s ability to serve it. The caller needs to define timeouts, retries/idempotency, and behavior when the provider is unavailable. If local data can be slightly stale, an event/projection may reduce call dependencies but adds lag, synchronization, and duplicate handling. Choose according to freshness requirements and failures users can accept.

## Read next

- [Modular monolith and business boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/) — choose a decomposition level and consider distributed-system costs.
- [Bounded contexts and data ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) — identify domain models, invariants, and owners.
- [Architecture boundaries and dependency direction](/en/notes/system-design/architecture-boundaries-and-dependency-direction/) — distinguish import, runtime-call, and deployment graphs in Go.
- [API communication](/en/notes/network/api-communication/) — explore synchronous and asynchronous API semantics.

## Sources and scope

- Sam Newman, *Building Microservices*, Preface, PDF pp.15–18: microservices as fine-grained collaborating services with their own lifecycles, often modeled around business domains; the operational burden that accompanies autonomy; and the book’s emphasis on durable ideas while technologies change. This frames W132; the chapter roadmap is navigation, not a substitute for the body chapters.
- Sam Newman, *Building Microservices*, Chapter 1, PDF pp.21–32: small and focused services and autonomy; network/API communication; potential benefits in technology choice, resilience, scaling, deployment, organization, composability, and replaceability; SOA; shared libraries, modules, and processes; and the “no silver bullet” limit. Figures 1-1 and 1-2 on pp.24 and 26 were inspected directly.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 1, PDF pp.31–62 and Chapter 2, pp.63–94: monoliths, microservices, and distributed-system costs; data ownership; decomposition by operations/commands/queries/capabilities; transaction boundaries; and coupling during service extraction. The modular-monolith note covers the general architecture comparison in more depth.
- Sam Newman, *Monolith to Microservices*, Chapter 1, PDF pp.18–49: independent deployability, domain capability, data ownership, modular and distributed monoliths, and the cost of moving a boundary. This note focuses on release contracts and rollout; related System Design notes explain how to discover business boundaries.

The services, schemas, and rollout are teaching examples and were not run against a database. The example does not require a physically separate database for each service and does not claim that APIs or events eliminate all coupling.
- Sam Newman, *Building Microservices*, 1st edition, Chapter 4, “Integration,” physical PDF p.86: the costs of keeping multiple service versions alive long term (duplicated fixes and releases, routing, and shared state), contrasted with short-lived blue/green or canary overlap. This complements the independent-deployment discussion; the passage is not about database-schema migration.
- Sam Newman, *Building Microservices*, Chapter 11, PDF p.237: separating a heavy reporting capability from the core financial-records capability so their workloads and criticality can be operated independently. The example does not imply that every reporting function should become a service.
