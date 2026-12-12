---
title: "Case Study: Designing an Order Backend at Three Scales"
category: "System Design"
tags: ["system-design", "backend", "microservices", "architecture", "case-study"]
description: "Design the same order flow at three load levels; connect requirements, business boundaries, transactions, consistency, failures, deployment, and operational evidence into a decision you can explain."
updated: 2026-11-28
translationKey: "system-design/backend-design-case-study"
draft: false
---

Backend design does not start with “How many services should we use?” Start with what users need to do, which state must remain correct, how load arrives, and how the team can operate the system. The same product may need a different architecture as its scale, organization, or consistency requirements change.

This note uses a hypothetical order system to connect the ideas we have studied. We keep the business behavior the same, change three sets of constraints, and observe which parts of the design actually need to change. The numbers are illustrative inputs, not benchmarks or thresholds that a real product should meet.

For background, read [backend requirements and quality attributes](/en/notes/system-design/backend-requirements-and-quality-attributes/), [capacity, latency, and queueing](/en/notes/system-design/capacity-latency-and-queueing/), [bounded contexts and ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/), and [service boundaries and independent deployment](/en/notes/system-design/service-boundaries-and-independent-deployment/). The notes on [transactions and ACID](/en/notes/database/acid/), [sagas and compensation](/en/notes/system-design/sagas-compensation-and-business-invariants/), [database decomposition and migration](/en/notes/system-design/database-decomposition-and-data-migration/), [distributed testing](/en/notes/system-design/distributed-testing-and-contract-confidence/), and [observability](/en/notes/system-design/observability-slos-and-incident-reasoning/) explain the mechanisms used here in more depth.

## 1. Design is a reasoned choice, not a diagram drawn first

A diagram with many boxes does not prove that the system solves the problem. For every component, state which requirement makes it necessary, which state it owns, what happens when it slows down or fails, and what evidence would show that the design meets the need.

A microservice architecture can expand the available choices and team autonomy, but it also adds decisions and coordination cost. If the domain is not understood yet, service boundaries are likely to change repeatedly. A modular monolith may be a safer place to learn the domain before splitting processes.

Burns illustrates the boundary change with two diagrams: a monolith keeps functions in one tightly coordinated application, while microservices split them into processes that communicate through APIs. A service can focus on one function, and a small team can develop and release it independently; a stable API contract reduces the need for teams to synchronize every change. Separate services can also choose scaling approaches that fit their workloads: stateless replicas are often easier to add horizontally, while stateful services need a way to share or shard state. The trade-off is that network failures, multiple communication styles, and coordination paths make incidents harder to reproduce, debugging harder, and system design more demanding. These benefits depend on contracts, ownership, and operating capacity; splitting processes alone does not create them.

Microservice principles work best as a system of ideas that support one another, not as a checklist applied in isolation. Business-shaped boundaries help when services own their data and decisions, teams can operate them, contracts permit independent deployment, and automation and observability help find problems. An organization can adapt the practices to its context; if it drops a principle, it should understand which benefit is lost and how to compensate.

Figure 12-1 places seven principles around the goal of **small autonomous services**: model around business concepts, automate, hide implementation details, decentralize decisions, deploy independently, isolate failure, and improve observability. It is a map of ideas that reinforce one another, not an architecture diagram that requires seven separate components.

## 2. Three workload inputs for comparing the same problem

Suppose an online shop has three situations. The following numbers let us reason with one consistent set of inputs:

| Situation | Assumed load and organization | What must remain true |
|---|---|---|
| Starting out | Up to 5 order submissions per second, a small team, one region | One request must not create two orders; stock must not be oversold |
| Growth | 200 requests/second normally, bursts to 2,000/second; five teams need independent releases | Preserve stock limits, tolerate a bounded backlog, and track order state |
| Flash sale | 20,000 attempts/second for one SKU with only 500 items | At most 500 reservations succeed; other requests are rejected or wait within a limit |

Average traffic does not tell the whole story. One hot SKU may overload a small part of the system while the rest is idle. Similarly, a requirement for five teams to release independently is organizational pressure, not proof that the database needs five different engines.

## 3. Write the invariants before choosing service boundaries

The customer sends `CreateOrder` with a customer, SKU, quantity, and idempotency key. The system must ensure that the same key does not create two orders; a SKU cannot be reserved beyond its allowed quantity; payment must not be captured for an order that was rejected; and the user can find out the order’s current state.

These are invariants to preserve in every architecture. Higher load may change latency or availability, but if the business forbids overselling, we cannot drop that condition just so every region can write independently.

## 4. Model business concepts, not table types

The main concepts may be Order, Inventory Reservation, Payment, and Fulfillment. They have different lifecycles: an order is created, a reservation is accepted or rejected, a payment is authorized/captured/refunded, and fulfillment is packed and shipped.

A good boundary keeps data with the decisions that make its state valid. Do not split the system into “controller service,” “database service,” and “business logic service” if those are only technical layers of one capability. A boundary should reflect a business responsibility that people can explain and a team can own.

Domain-Driven Design calls a region with a shared model and business language a **bounded context**. Use contexts to find candidate boundaries, then check which data, invariants, and business decisions belong together. A bounded context does not automatically need to become a process or microservice: if the domain is still unclear or independent releases are not needed, it can remain a module inside a monolith.

## 5. Hide internal data behind a meaningful contract

A consumer needs to request a stock reservation; it does not need to know which table Inventory uses, what cache it has, or how data is physically partitioned. The contract should define the input, result, errors, timeouts, idempotency, and the meaning of an expired reservation.

If a caller queries Inventory’s tables directly, the service cannot change its schema independently. An API or event does not create a good boundary by itself; the contract still needs to preserve business behavior and avoid exposing every internal detail. REST or RPC contracts can both hide implementation when the boundary is clear; avoid tightly coupled generated client stubs that force consumers and providers to change together. Reporting should use a projection or data/event pump, not direct access to a business database. Where practical, a technology-agnostic API also leaves a service freer to change its stack; a clear boundary matters more than forcing every service to use the same interaction style.

## 6. Autonomy requires ownership and a way to coordinate

The Order team owns the order lifecycle; Inventory owns available stock and reservations; Payments handles the payment provider’s state. Teams can choose how to implement responsibilities inside their boundaries, but they need agreement on contracts and failure handling at those boundaries.

When a decision affects the organization—such as a public API, security standard, or shared platform—it needs cross-team governance. For a reversible decision inside one service, giving the owner authority avoids unnecessary centralized approval. Self-service deployment, testing, and development reduce dependence on an intermediary team. Internal open source can let people outside the owner team change a service, but requires tools and review responsibility. Align teams around domains so Conway’s law reflects business boundaries; a technical group can maintain a shared direction without centralizing every decision in one architect.

Also ask whether a decision is being pulled back toward one center. An ESB or workflow orchestrator can accumulate business logic in middleware and leave services as passive executors. Keep business decisions with the service owner; choreography can support that autonomy, but its distributed flow is harder to follow. If orchestration makes a process clearer, do not let the coordinator take ownership of other domains’ state and rules.

## 7. Start with a modular monolith and short transactions

For the lower load, one modular application can contain Order, Inventory, Payments, and Fulfillment modules with a relational database. We keep module boundaries in code and in access permissions; sharing a deployment does not mean every module may query every other module’s tables.

Within one local transaction, the application can create a pending order and reserve stock with a conditional check such as `available >= quantity`, then write the reservation. If the condition fails, the transaction does not confirm the order. There is no need to add a network call or queue to every step if a short transaction preserves the invariant and the system is within its current capacity.

## 8. Do not keep a database transaction open while calling a payment provider

A payment provider is outside the database and may time out after processing a request. Calling it while holding an inventory lock makes the transaction longer, keeps resources occupied, and creates an unknown result if the response is lost.

Instead, record a `PENDING_PAYMENT` state and a durable command in one database transaction, then let a worker call the provider with an idempotency key. When the result arrives, update state in a new transaction. If payment fails, release the reservation or send the order through a recovery process; do not assume a local rollback reverses an operation at the provider.

## 9. Split transactions along a visible state machine

One flow might be `PENDING_STOCK → PENDING_PAYMENT → CONFIRMED`, or it might end in `REJECTED` or `CANCELLED`. Each step needs an owner, a transition condition, and an action for timeouts. The user can receive “accepted for processing” instead of making the server connection wait for every dependency.

If the business requires an immediate result, still set a timeout and describe the unknown-result case. A timeout does not prove the provider did not charge the customer; the client should look up the order or idempotency key before sending another request.

## 10. When does splitting a process create a real benefit?

Turning a module into a service helps when there is a concrete reason: another team needs to own and release it independently, a workload must scale separately, or current boundaries create measurable coordination and failure. Renaming a module as a service while consumers still read its tables does not remove coupling.

Extract one capability at a time to limit what must be learned. Start with a part that has a contract, an owner, and a clear migration path; do not split the entire system at once for diagrammatic symmetry.

The scaling options also differ by workload. A stateless service can often add replicas horizontally; a stateful service needs a way to share or shard its state before it can expand. Splitting a process creates a choice of scaling approach; it does not make every service easy to scale.

## 11. At growth, Order, Inventory, and Payment can have separate owners

Suppose the number of teams grows and Inventory’s workload differs from Order’s read path. We might extract Inventory while leaving Fulfillment and Notifications in existing modules or services. There is no need to split every capability just because one was extracted.

Order owns orders and their process state. Inventory owns available quantity and reservations. Payment owns its interaction state with the provider. Reporting reads a projection instead of writing to these transaction databases. Each service controls its own state; consumers obtain required data through contracts or projections.

## 12. Asynchronous flow can absorb bursts, but it changes the experience

`POST /orders` can write a request and message to an outbox in one short transaction, then return `202 Accepted` with an `order_id`. A worker sends a reservation command to Inventory. Inventory checks stock and writes a reservation once; it sends a result back. An orchestrator or Order state machine updates the order, then requests payment.

A queue smooths bursts within its capacity, but it does not create unlimited processing power. If arrivals remain faster than processing, backlog and message age keep growing. The system needs admission limits, queue-age monitoring, bounded retries, and clear dead-letter/recovery procedures. Users need an endpoint or notification to see whether an order is pending or rejected.

## 13. Idempotency and outbox protect boundaries from retries

A client may retry after losing a response; a broker may also deliver a message again. Order Service should store an idempotency key with the created result. A consumer should store an event ID or version it has handled so it does not apply the same reservation twice.

An outbox lets a service commit state and the intention to publish a message in the same database transaction; a publisher sends it later and can retry. The outbox does not turn the entire workflow into a distributed transaction: consumers still need idempotency, queues can lag, and intermediate states need monitoring.

## 14. Flash-sale scale: traffic concentrates on one SKU

Suppose 20,000 requests/second all try to buy one SKU with 500 items left. Adding Order instances does not create more stock. The bottleneck is deciding the order of reservations for the same key.

Inventory remains the authority for that SKU. Requests can be routed to one owner/partition that accepts writes, handled with a conditional update, or served from a finite quota preallocated to regions or workers. Each approach preserves the invariant differently and has limits; a queue can regulate requests but cannot make 20,000 attempts into 20,000 successful orders.

## 15. Separate fast reads from correct write decisions

The product page may show a stock projection that is several seconds stale if users accept that. At checkout, Inventory still has to check the authoritative source and approve a new reservation.

Separating a read projection from write authority scales queries without sending every view through the inventory service. But if the interface promises “one item left” while the projection is stale, its wording must reflect that the value can change before checkout completes.

## 16. Consistency and availability can force different choices

If one SKU is written independently in several regions but the system must never oversell globally, the regions must coordinate or receive separate quotas. Synchronous coordination can add latency and make writes unavailable when regions lose connectivity; local quotas may leave stock in another region while the current region reports none.

There is no design that removes all coordination, lets every region write freely, and still guarantees one immediate global inventory value during a network partition. Choose the business requirement first: can a region report “sold out” early, should it wait for another region, or should only one owner accept writes?

## 17. Isolate dependency failures

For every call from Order to Inventory, Inventory to Payment, and a service to the broker, record its timeout, what happens if the request arrived but the response was lost, what retries do, and which state is shown to the customer. A remote call is not like a local function call: the network can fail after the downstream service has already changed state. A client library may make a contract easier to use, but must not hide network errors as though the call were local. When a dependency fails, define what the customer sees and whether the service should degrade or fail fast.

Timeout budgets, backoff retries, circuit breakers, bulkheads, or asynchronous handling can limit the impact, but each may turn a failure into a faster error, a backlog, or a longer pending state. The team needs a recovery path that can identify which steps succeeded.

## 18. Independent deployment requires compatible contracts

Order Service should be deployable without requiring Inventory or Payment to deploy at the same time. Add a field or event before requiring consumers to use it; remove the old format only after there is evidence that no consumers remain. Consumer-driven contracts, two-step migrations, and canaries help catch problems before expanding their impact.

An isolated process or container per service can reduce deployment side effects on unrelated processes, but increases the number of processes to manage. Blue/green or canary techniques separate deployment from enabling a release for users. Consumers choose when to move to a new version; consumer-driven contracts help detect breaking changes beforehand. For an incompatible change, two contract versions can coexist during migration; track consumers still using the old one before removing it. Independent deployment is a capability of the organization and its contracts, not merely attaching one container to every module.

Newman also names a **one-service-per-host** model as a way to reduce the impact of one service’s deployment on another; the cost is more machines and operating units to manage. This is an isolation option from the book’s context, not a requirement that every current service use its own host. The chapter also warns against integrations that tightly bind clients to servers through generated stubs, such as Java RMI: if an API change forces the provider and every consumer to regenerate code and release in lockstep, the contract does not allow independent deployment.

## 19. Automation reduces the cost of many moving parts

As services and environments grow, builds, tests, configuration, deployment, and rollback should be repeatable. One consistent deployment command, clear environment definitions, and immutable images make environments easier to compare, operations easier to repeat, and manual errors less likely.

Environment definitions describe differences between development, test, and production while preserving a uniform deployment method. Custom images can make deployments repeatable; immutable servers avoid unrecorded changes to running machines. Automation needs fast feedback: which test failed, which version is running, which database migration has been applied, and whether rollback preserves state. Automating an unsafe process only makes it fail faster.

## 20. Observability must follow an order through the system

Use an order ID as the business identifier and correlation/trace IDs to connect requests, events, logs, and spans. Track successful checkouts, rejected reservations, payments with unknown outcomes, queue age, retries, dependency latency, and how long an order remains in each state.

A “process is alive” health check does not prove users can buy something. A synthetic transaction can exercise a test flow with controlled accounts and a payment sandbox; test data must not trigger real shipping. Aggregate logs and metrics across services to trace a customer symptom to the dependency causing it; follow semantic transactions instead of inferring whole-system health from one machine. Choose SLOs from the required user experience, then alert on impact rather than one machine’s CPU alone.

## 21. Evidence for deciding to scale

Before adding complexity, measure the bottleneck: request volume, hot keys, p95/p99 latency, database locks/waits, consumer lag, error rate, deployment failures, and incident response time. If reads are hot but writes are light, a cache or read projection may be enough before extracting another service. If teams are blocked by coordinated releases, the real problem may be contracts and ownership.

Each change needs a hypothesis, an expected metric, a blast-radius limit, a stop condition, and a recovery path. Connect architecture diagrams to decisions and evidence; do not add a broker, shard, or service before stating which problem it solves.

## 22. Shared patterns keep teams from rebuilding every mechanism

*Designing Distributed Systems* emphasizes sidecars, ambassadors, sharded services, FaaS, and work queues as reusable patterns instead of mechanisms every developer builds from scratch. When using middleware, keep business logic and data near the service owner; an enterprise service bus or central orchestrator can pull logic into one place and leave services passive. Choreography with simple middleware and smart endpoints is one option, not a rule for every workflow. Patterns and abstractions can let more people build distributed systems, but an abstraction can also hide failure modes.
The conclusion places these patterns in the context of digital transformation: APIs and services increasingly power mobile applications, IoT, and more critical systems. Their growing importance calls for redundancy, fault tolerance, and high availability; businesses also need fast releases, iteration, and interface experiments. Yet building, changing, and operating distributed systems remains expensive, while experienced practitioners are scarce. In the edition’s context, Burns sees containers and container orchestration as a new abstraction layer—much as compilers and programming languages were, followed by object-oriented languages and managed code—that can package expert practices so more developers can build these systems.

The closing argument encourages practitioners to collaborate on canonical implementations that can be reused instead of rebuilding each pattern independently. This is the author’s direction and hope, not a promise that tools make a system safe automatically. Abstractions reduce the need to assemble every mechanism from scratch, but teams still need to understand ownership, state, contracts, limits, and failure behavior.

At the end of the Adapter chapter, Burns adds a less visible benefit: a pattern gives developers shared language for learning from one another, exchanging solutions, and building a community of practice. A useful pattern therefore carries both a way to think and known limits; copying code without its conditions is not safe reuse.

Choose a pattern for a requirement: a sidecar or ambassador can separate network support; a queue can regulate workload; sharding splits data but adds routing and rebalancing; FaaS reduces some operational work while imposing platform limits. Reusing an implementation does not replace understanding its contract, state, and recovery behavior.

## 23. When should we not use microservices yet?

If the domain is new, the team does not understand its boundaries, or a shared deployment is not blocking work, a modular monolith lets the team learn with fewer moving parts. With a greenfield system, there is no existing structure to split and the domain is often new; starting monolithically and extracting when boundaries stabilize may be safer. Manual practices may work for one or two services but not necessarily for five or ten. As service calls grow, CPU/RAM metrics alone also stop showing whether the whole system is working.

Do not wait for every problem before preparing logging, tests, and deployment. But do not build a large platform just because it might be needed one day. Move in steps to learn whether the organization can absorb and operate the change.

As an example, Newman recalls that REA and Gilt spent time building tools and operating practices before they could manage many services well. These are organizations’ experiences in the book’s publication context, not a universal service-count target. The lesson is to consider the organization’s readiness and ability to change, then expand practices step by step.

## 24. Three architectures for the same system

| Choice | Boundaries and data | Fits when | Costs to accept |
|---|---|---|---|
| Modular monolith | Clear business modules, one deployable, local transactions where needed | Small team, evolving domain, no need to scale parts independently | Shared releases; module boundaries and tests must be enforced |
| A few selectively extracted services | Owners/databases for justified capabilities; contracts and asynchronous workflows | Teams, releases, or workloads have different needs | Network failures, saga state, observability, and automation |
| Large service estate with hot inventory | Owner per SKU/partition, queue admission, read projections, quotas or coordination | Flash workloads and an organization with platform/operating capacity | Routing, backlog, capacity, cross-region trade-offs, and on-call |

None of these choices is a mandatory maturity destination. Choose the smallest shape that meets confirmed requirements and can change when evidence invalidates the current assumptions.

## 25. Worked example: follow one request from checkout to outcome

**Synthetic data used throughout the trace:** `request_id=R-81`, `customer_id=C-9`, `sku=SKU-RED`, `quantity=1`, `idempotency_key=K-81`; the Order Service creates `order_id=O-42`. Inventory starts with 500 items, and the payment provider may respond slowly. These values are illustrative.

The IDs have different jobs. `R-81` connects the logs and messages for one execution; `K-81` lets the API recognize that the client is retrying the same request; `O-42` identifies the order; `cmd-42-v1` identifies the `ReserveInventory` command; and `evt-42-v1` identifies the `OrderConfirmed` event. Both command and event IDs stay stable when the same logical message is redelivered. The `v1` suffix is part of each example ID label, not the version of O-42, which describes that aggregate’s own update sequence. Payment uses its own stable idempotency key for this order operation, such as `pay:O-42`.

1. **The API receives the request.** It authenticates the caller, validates the input, and looks up the result for `K-81`. If the client retries with the same key, the API returns the existing O-42 rather than creating another order. The `request_id` may differ across HTTP attempts while the idempotency key still represents the same business request.
2. **Order records state and requests stock.** In this example, Order orchestrates the Saga: it stores the current state and chooses the next command from the result it receives. In one database transaction, Order stores O-42 in `PENDING_STOCK` and adds a `ReserveInventory` command to its outbox with `message_id=cmd-42-v1`, `aggregate_id=O-42`, and `correlation_id=R-81`. The command asks Inventory to decide whether it can reserve stock; it is not evidence that stock is already reserved. Both rows commit or roll back together.
3. **The API reports only what it knows.** After commit, the API can return `202 Accepted`, `order_id=O-42`, status `PENDING_STOCK`, and a lookup URL. The response confirms that Order accepted the request; it does not confirm that Inventory reserved stock or Payment processed a charge. If the database has not committed, the API must not report durable acceptance.
4. **The relay moves the command to Kafka.** The relay reads committed outbox rows, publishes `ReserveInventory` with key `O-42`, receives a broker acknowledgement under the configured policy, and only then marks the row as published. If it stops after the broker accepts the command but before recording that fact, it may publish the same `message_id` again after restart. Inventory must tolerate duplicates. The key can place O-42 messages in one partition, but parallel workers can still complete effects out of order. A broker acknowledgement does not prove that Inventory processed the command.
5. **Inventory reserves stock in its own transaction.** Its consumer opens a transaction in the Inventory database, inserts `cmd-42-v1` into an inbox with a uniqueness constraint, and conditionally reserves one item. The inbox, reservation, and outbox row for `InventoryReserved` or `InventoryRejected` commit together. Only then does the consumer commit its offset through the contiguous range it has finished processing. On redelivery, the inbox prevents a second reservation. Inventory publishes the result through its own outbox rather than having Order write directly to the Inventory database.
6. **Order coordinates payment, while Payment owns the provider result.** Order handles the Inventory result, records its message ID in an inbox, and updates its state in one transaction. If stock is unavailable, the order becomes `REJECTED`; if it is reserved, Order changes to `PENDING_PAYMENT` and writes an `AuthorizePayment` command to its outbox. The Payment Service calls the provider outside a database transaction with `pay:O-42` if the provider supports idempotency; otherwise, its adapter needs a reconciliation path before retrying. A timeout leaves an unknown outcome, not a decline. Once Payment knows the result, it commits its payment state and a `PaymentAuthorized` or `PaymentDeclined` event to its local outbox.
7. **Order records the result or begins compensation.** Order handles the Payment event through its inbox and a local transaction. When Payment confirms, Order records `CONFIRMED` together with an `OrderConfirmed` outbox event whose `event_id` is `evt-42-v1`. If Payment definitively declines, Order records `COMPENSATION_PENDING` with a `ReleaseInventory` command; the order reaches a final cancelled state only after the appropriate release result arrives. If compensation keeps failing, the Saga remains unfinished; the system must retain the error and retry history for retries, reconciliation, or operator handling instead of marking the order cancelled. An unknown timeout is not a decline. This is a Saga made of local transactions and compensation, not one distributed transaction.
8. **The projection updates history by version.** The query projector records the event ID in an inbox and updates its read view in the same projection-database transaction. It stores a version for O-42: duplicate events are not applied again; an older snapshot may be ignored under the contract; a delta event must detect a gap instead of silently skipping a change. The consumer commits its offset only after the database effect commits and only through the contiguous range of completed records. If the process stops between those operations, Kafka may redeliver the event and the inbox protects the local effect. An offset commit and a transaction in another database are not atomic by default.
9. **The read path may lag behind the write path.** A history `GET` may not show O-42, or may still show an older version, after Order has committed. The response should expose synchronization status or `asOfVersion`; “not present in the projection yet” does not mean order creation failed. If a screen needs the latest state for this order, it can read from the Order owner, while a combined list continues to use an asynchronous projection.

| Component | Evidence it can confirm | What it cannot conclude yet |
| --- | --- | --- |
| API returns `202` | Order and publication intent committed locally | Inventory reserved stock or Payment charged |
| Outbox relay receives a broker acknowledgement | The broker acknowledged under the selected policy | A consumer completed the business effect |
| Inventory consumer commits | Inventory’s reservation is durable and the command ID is recorded | Order updated its state or the buyer was charged |
| Payment Service commits | Payment state and a result message are durable at Payment | Order applied the payment result |
| Order Service commits state | The new state and next message are durable at Order | The projection or notification has caught up |
| Query projector commits a version | The read view applied the recorded version for O-42 | Every service or aggregate is at one system-wide snapshot |

A correct result is more than HTTP 200 or an event appearing in Kafka. We need to know what each boundary committed, which identity stays stable across retries, which version was applied, and which caller can observe that state. Continue with [outbox and publication](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [service communication and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/), [Saga and compensation](/en/notes/system-design/sagas-compensation-and-business-invariants/), [message delivery and offsets](/en/notes/messaging/message-delivery-ordering-and-processing/), [partition keys and ordering](/en/notes/messaging/event-ordering-partition-keys-and-concurrency/), [inboxes and idempotency](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), and [projections and read-your-writes](/en/notes/system-design/cqrs-projections-and-query-consistency/).

## 26. Change the condition: the stock display can be stale, but checkout cannot oversell

Suppose the original requirement says every page must show inventory exactly as it is right now. After testing, the business accepts a product page that can be stale for a few seconds, but still forbids two checkouts from reserving the last item.

We can update a projection asynchronously and cache the read path; the transaction or atomic reservation remains at Inventory’s authority. This reduces read load without weakening the write invariant. The answer about consistency is: require freshness only where the business needs it; do not require a high consistency level for every query, and do not let a stale projection decide a reservation.

## 27. Architecture decisions should be small and reversible

Newman closes the book with two reminders. First, give yourself time and gather enough information to make reasoned decisions: do not copy other people’s choices; understand your problem and context, assess the options, and stay open to changing direction when new evidence warrants it. Second, adopt microservices and their related technologies and practices incrementally. Every architecture is different; learn from others, but find an approach that fits your context. Breaking the journey into manageable steps lets the team observe results and adapt. Microservices are not for every system; the closing chapter asks readers to judge whether they fit and, if so, how to begin.

This reinforces the patterns in this note: any decision can be wrong, so keep changes small enough that a mistake affects only a limited part of the system. This is **evolutionary architecture**: let the design change as the team learns instead of waiting for a perfect diagram and then attempting a big-bang rewrite. Start monolithically when the domain is unclear, measure pain points, and extract a capability once its contract and owner are understood. When new evidence appears, update the decision record: which assumption was wrong, which metric showed it, what cost the old choice created, and how the system will move. Architecture is not a static diagram; it is a sequence of changes whose reasons and impact the team understands and controls.

## 28. Further reading and source scope

- Sam Newman, *Building Microservices*, 1st edition, Chapter 12, PDF pp. 265–270: microservice principles, automation, business concepts, implementation hiding, decentralization, independent deployment, failure isolation, observability, when not to use microservices, and evolutionary change.
- Brendan Burns, *Designing Distributed Systems*, Part II and “Introduction to Microservices,” physical PDF pp.56–58: monoliths compared with API-connected processes; benefits in focused scope, small teams, independent releases, and scaling; and the costs of debugging, reproducing failures, and coordinating a distributed system. This introduction frames the trade-off; it does not recommend splitting every system into microservices. P.59 is blank; p.60 begins Chapter 5.
- Brendan Burns, *Designing Distributed Systems*, Chapter 13, PDF pp. 158–159: abstraction, reusable patterns, sidecars, ambassadors, sharded services, FaaS, and work queues.
- Sam Newman, *Monolith to Microservices*, Chapter 6, PDF pp. 254–255: context-based decisions, incremental adoption, and keeping architecture changeable.

The three load profiles and order trace are teaching assumptions, not benchmarks. For a real design, replace them with that system’s workload, invariants, SLOs, observed failures, and team capacity.
