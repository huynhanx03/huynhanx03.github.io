---
title: "Sagas, Compensation, and Business Invariants"
category: "System Design"
tags: ["system-design", "saga", "compensation", "transactions", "business-invariants", "microservices"]
description: "Follow an order from inventory reservation through successful payment, rejection, or unfinished compensation to understand local transactions, Sagas, orchestration, and consistency across services."
updated: 2026-11-28
translationKey: "system-design/sagas-compensation-and-business-invariants"
draft: false
---

A store receives an order for two products. The `Inventory Service` has already reserved the items, but the `Payment Service` declines the payment. Those changes live in different databases; there is no single `ROLLBACK` statement that can undo both services. If we only mark the order as failed, the two items may remain reserved indefinitely.

This is where a **Saga** helps: a process made of local transactions, with a forward path for success and compensating actions for business failures. To design one safely, we must know what each service commits, which states are still in progress, and what happens when a compensating action cannot run either.

This note assumes you know [ACID transactions](/en/notes/database/acid/) and [how services own data and contracts](/en/notes/system-design/service-communication-and-contract-boundaries/). The 2PC/XA discussion provides a boundary for comparison; protocol details belong in [distributed transactions and partitioning](/en/notes/database/distributed-transactions-and-partitioning/).

## One business request can touch several databases

In an application that writes to one database, we can group multiple writes in one local transaction. If a step fails before commit, the database discards the uncommitted writes. That transaction usually protects a set of data managed by the same database.

A multi-service order workflow may involve `Order Service`, `Inventory Service`, and `Payment Service`. Each service owns a database and its own rules. `Order Service` cannot open one SQL transaction and use `ROLLBACK` to take back a reservation that `Inventory Service` committed, or erase a payment record written by `Payment Service`.

Before choosing a coordination mechanism, write down the **business invariants**: conditions that must hold for the data users and the business rely on. For example:

- Available inventory must not become negative.
- An order moves to `APPROVED` only when it has a valid reservation and a confirmed payment.
- A payment counts as collected only once, even if a request is resent.
- If an order is rejected after reserving stock, the reservation must be released or remain visibly unresolved.

A service’s database checks some conditions in its local transaction. Conditions spanning several services require a coordinated workflow; naming a pattern does not make an invariant true by itself.

## A Saga is a coordinated sequence of local transactions

A **Saga** is a sequence of local transactions, each updating data in one service. The result of one step triggers the next through a message. If the business process cannot continue, the workflow can run one or more compensating transactions to reach an acceptable business state.

Figure 5.7 in *Microservices Patterns* makes this rule more concrete: each Saga step creates or updates exactly one aggregate. For example, one Order Service local transaction changes an `Order`; a later step in Kitchen Service changes a `Ticket`. The steps can belong to one business process without sharing an ACID transaction across both databases. If a step within one service must change several aggregates, choose the boundary and consistency mechanism deliberately; the book treats a feature-rich RDBMS transaction as a possible exception with greater contention and coupling costs. See the note on [aggregate boundaries](/en/notes/go/plain-models-and-service-rules/) when deciding granularity before coordinating steps.

| Part | Meaning | In the order example |
| --- | --- | --- |
| Local transaction | A write committed by one service’s database | Inventory records a reservation; Payment records an authorization result |
| Participant | A service that performs a Saga step | Inventory, Payment, or Order |
| Saga instance | The state of one specific execution | The Saga for order `O-42`, not a shared definition for all orders |
| Message | A result or command that connects steps | `InventoryReserved`, `AuthorizePayment`, or `PaymentDeclined` |
| Compensation | A new transaction that addresses an earlier committed effect | Release the reservation after payment is declined |

A Saga lets a process continue when a participant temporarily cannot receive a message, provided the message is stored durably and can be delivered again. But observers can see intermediate states, and a compensation can fail too. A Saga is **not** a global ACID transaction with one commit point.

The book describes this model as **ACD**: Atomicity, Consistency, and Durability. Each local database protects durability and consistency within the data it owns; services must jointly preserve invariants that span databases. The workflow aims to complete its forward steps or compensate for changes that have already committed. But “atomicity” here does not mean the entire Saga commits or rolls back atomically like one ACID transaction: intermediate states may be observed, compensation may fail, and some side effects cannot be reversed. A Saga lacks **Isolation**, so concurrent work needs countermeasures.

Sam Newman traces Sagas to the **long-lived transaction (LLT)** problem: instead of holding one database transaction open for minutes, hours, or days and locking data for that whole time, split the process into short transactions to reduce lock scope and contention. Figure 4-50 in *Monolith to Microservices* shows a flow different from FTGO: Warehouse reserves stock, Payment Gateway charges the customer, Loyalty awards points, then Warehouse packages and ships. Each service commits only its own step. Figure 4-51 deliberately shows packaging fail after earlier steps succeed; the workflow then needs a recovery decision with business meaning. [The database-decomposition note](/en/notes/system-design/database-decomposition-and-data-migration/) walks through the example and its transaction boundary.

## A Saga and 2PC/XA make different promises

**Two-phase commit (2PC)** coordinates participants in two phases. The coordinator asks each participant whether it is prepared to commit; only when all agree does the coordinator decide to commit. This aims to preserve atomic commit across participants. **XA** is an interface for coordinating transactions across technologies that support the corresponding protocol.

In the Saga introduction, Richardson describes X/Open DTP as the de facto standard for distributed transaction management. An XA stack needs XA-capable databases and brokers, compatible drivers and messaging APIs, and a way to propagate the global transaction ID between processes; Java EE applications can use JTA. Those are several compatibility boundaries that must line up. The book uses MongoDB, Cassandra, RabbitMQ, and Kafka as examples of modern technologies that did not support distributed transactions in the edition’s context; treat that as a source-era claim, not a current feature matrix.

| Coordination | What it protects | Failure behavior and limits |
| --- | --- | --- |
| 2PC/XA | Participants commit or abort according to one shared decision | A participant that voted `prepare` may have to wait for the coordinator to recover; transactions and locks can remain held while the outcome is unknown |
| Saga | Each service commits locally; the process continues or uses compensating actions | No global isolation; compensation can fail, cannot erase history, and may not reverse every side effect perfectly |

These approaches are not interchangeable in every situation. DDIA distinguishes distributed transactions inside one database from heterogeneous transactions across different technologies. A distributed database can optimize a protocol for its own nodes; XA across different technologies has additional compatibility constraints. 2PC also has round-trip costs and can block when a coordinator fails while a participant is waiting for its decision.

2PC also creates a synchronous dependency: every participant must be available for the transaction to reach commit. Richardson illustrates that two required services at 99.5% availability yield about 99% when both must succeed; adding participants keeps multiplying their availability figures if failures are assumed independent. This is an illustrative model, not an availability prediction for every system. The book also invokes CAP to frame the trade-off during a network partition; the sentence that “architects today prefer availability over consistency” is the author’s framing, not a conclusion that CAP applies identically to every business operation.

If every participant supports the same commit protocol and the workflow requires a genuinely atomic decision, 2PC can fit. If the business process is long-running, crosses independent services, and can accept controlled intermediate states, a Saga may fit better. Do not decide based on “microservices never use transactions”; start with the invariant, participant capabilities, and recovery behavior. See [distributed transaction protocols in a database](/en/notes/database/distributed-transaction-protocols/).

In the database-decomposition chapter, Sam Newman gives a stronger recommendation for migration to microservices: avoid using 2PC to coordinate services; if an invariant truly requires atomicity, keep the related state and logic in one owner/database or separate another area first. This is the choice in that chapter’s decomposition context. It complements the comparison here: 2PC remains a protocol to consider when participants support it and the system’s requirements fit, but it is not a default way to connect independent APIs. See [the 2PC discussion in the database-decomposition note](/en/notes/system-design/database-decomposition-and-data-migration/).

Newman cites Pat Helland to make the operational risk concrete: in a distributed-transaction design where one failed node can stall the commit decision, the application must wait and may become stuck. A process that depends on many participants being ready has more opportunities for a failure along that path as it grows. Helland compares it to an airplane that needs every engine to work: under that condition, adding an engine can reduce availability. This is a warning about coordination with that dependency, not a claim that every distributed protocol loses availability whenever a node is added.

From his experience, Newman argues that modeling a core business process explicitly as a Saga avoids many of those challenges and makes workflows that were hidden in service interactions visible. Making the process visible does not turn a Saga into atomic commit: its transactions still commit locally, and intermediate states still need handling.

## Compensation is a new business transaction, not ROLLBACK

In a database transaction, `ROLLBACK` discards that transaction’s uncommitted changes. In a Saga, earlier steps may already be committed and visible to other services. We cannot pretend they never happened; we send a new transaction to **compensate** for the effect according to business meaning.

If committed steps are `T1 … Tn` and the next step fails, the workflow commonly runs the matching compensations in reverse order: `Cn … C1`. Reverse order helps respect dependencies as they were created. Still, compensation is not a mathematical inverse of the original action:

In the Order–Payment–Shipping example in *gRPC Microservices in Go*, if shipping fails after the order and payment have been recorded, the orchestrator runs compensations in reverse: cancel the Shipping step if needed, refund Payment, then cancel Order. Each action remains a new local transaction owned by its service; the book’s figure illustrates the order of compensation, not one shared transaction.

- A reservation may be compensated by releasing it.
- A captured payment may be compensated by a refund; the transaction history remains.
- An email or shipped package may not be retractable; the business may need a notification, return request, or manual resolution.
- A read-only step made no change and usually needs no compensation.

Compensation also needs a stable identifier and safe repeated handling. If `ReleaseReservation` is delivered twice, the second delivery must not add inventory a second time.

## Saga steps have different roles

*Microservices Patterns* distinguishes three step types so we can decide which steps can be compensated and which must continue to completion:

| Role | Meaning | Design question |
| --- | --- | --- |
| Compensatable | There may be a compensating transaction for the committed change | If a later step fails, what action reaches an acceptable business state? |
| Pivot | The business decision point between continuing and stopping | Which condition must be true before crossing this point? |
| Retriable | A step after the pivot, designed for safe retry until completion | Can the participant process the same command more than once without duplicating its effect? |

In the book’s example, order creation and ticket creation may need compensation; customer verification is read-only; card authorization is the pivot; and final approval steps are designed to be retried. “Retriable” does not mean the network guarantees success. It is a design requirement: handlers must tolerate retries, and the system must track or intervene if a step cannot make progress.

Figure 4.8 assigns these roles to the six FTGO steps. The book classifies `createOrder()`, `verifyConsumerDetails()`, and `createTicket()` as compensatable; the customer-verification step is read-only and needs no compensation, while the two data-creation steps have their own compensations. `authorizeCreditCard()` is the pivot; `approveRestaurantOrder()` and `approveOrder()` are retriable steps after the pivot. “Compensatable” describes a transaction’s role in the sequence; it does not mean every step must write data or have a separate compensation command.

## Trace the book’s Create Order Saga

The FTGO example shows a `createOrder()` operation crossing four services, while each step still commits only in the database owned by that service. Consumer details are read from `Consumer Service`; Order, Ticket, and authorization work happens at the participants that own the relevant data.

| Step | Participant | Local transaction | State or meaning after the step |
| --- | --- | --- | --- |
| 1 | `Order Service` | `createOrder()` | Create the Order in `APPROVAL_PENDING` |
| 2 | `Consumer Service` | `verifyConsumerDetails()` | Verify that the customer may place an order; this is read-only |
| 3 | `Kitchen Service` | `createTicket()` | Validate the order details and create a Ticket in `CREATE_PENDING` |
| 4 | `Accounting Service` | `authorizeCreditCard()` | Authorize payment; this is the example’s pivot |
| 5 | `Kitchen Service` | `approveTicket()` | Change the Ticket to `AWAITING_ACCEPTANCE` |
| 6 | `Order Service` | `approveOrder()` | Change the Order to `APPROVED` |

Each participant publishes a message after its local transaction completes, and that message triggers the next step. A broker can hold the message while a participant is temporarily unavailable. This lets the workflow continue when the service recovers and the message is still durably available for delivery, but it does not guarantee business completion if an outage persists, a message expires, or a step cannot run.

If step 4 is declined, the Saga does not run `ROLLBACK` across all four services. It must bring already committed changes to an acceptable business outcome:

| Committed change | Compensation needed? | Action in the example | Result |
| --- | --- | --- | --- |
| Create Order in step 1 | Yes | `rejectOrder()` | Order moves to `REJECTED` |
| Verify Consumer in step 2 | No | None | This step is read-only |
| Create Ticket in step 3 | Yes | `rejectTicket()` | Ticket moves to `CREATE_REJECTED` |
| Authorization in step 4 | No compensation in the book’s table | None | This is the pivot; a declined authorization has no successful effect to undo, while successful authorization is followed by retryable steps |
| Approve Ticket/Order in steps 5–6 | No | Retry as designed | These post-pivot steps are designed to keep progressing to completion |

The table shows why a forward step does not always need a matching compensation. A read-only step leaves no change behind; after the pivot, completion steps must be designed for retry. The Saga coordinator needs to know how far the workflow committed so it compensates only effects that actually exist.

## Example: inventory is reserved, but payment is declined

Suppose a customer creates order `O-42` for two items. Each Saga execution has its own `sagaId`; inventory reservation and payment authorization also have stable idempotency keys. `Inventory Service` creates a reservation with ID `RSV-42` rather than changing an untraceable counter alone.

| Step | Local transaction | State after commit |
| --- | --- | --- |
| 1 | Order creates `O-42`, stores the Saga instance, and marks the order `PAYMENT_PENDING` | The process is traceable; the order is not yet approved |
| 2 | Inventory creates reservation `RSV-42` | Items are held, but the sale is not complete |
| 3 | Payment authorizes using the same idempotency key if a retry is needed | The result may be `AUTHORIZED`, `DECLINED`, or unknown because of a timeout |
| 4a | If `AUTHORIZED`, run the post-pivot steps to confirm inventory and approve the order | Move to `APPROVED` only when the terminal conditions hold |
| 4b | If `DECLINED`, the Saga sends `ReleaseReservation(RSV-42)` | The order and reservation are in the compensation path |

The failure path shows why intermediate state must be explicit. A payment decline is a known business result; the Saga can release the reservation. If the release request times out, we do not know whether Inventory processed it. The order should not say “fully cancelled” while the reservation may still be holding two items.

```mermaid
stateDiagram-v2
  [*] --> OrderPending
  OrderPending --> InventoryReserved: inventory reservation succeeds
  OrderPending --> Rejected: out of stock
  InventoryReserved --> PaymentPending: send authorization request
  PaymentPending --> Approved: payment confirmed and final steps complete
  PaymentPending --> Rejected: declined and reservation released
  PaymentPending --> CompensationPending: declined, release failed
  PaymentPending --> PaymentUnknown: request timed out, outcome unknown
  PaymentUnknown --> Approved: lookup confirms authorization
  PaymentUnknown --> CompensationPending: lookup confirms decline
  PaymentUnknown --> PaymentPending: retry with the same idempotency key
  CompensationPending --> Rejected: retry confirms reservation released
  CompensationPending --> NeedsReconciliation: prolonged failure requires reconciliation
  NeedsReconciliation --> Rejected: state repaired and inventory release confirmed
```

`PaymentUnknown` is different from `PaymentDeclined`. If Payment authorized the charge but its response was lost, a new request with a different key could create a second authorization. Look up the result or retry with the same idempotency key under the payment provider’s contract; compensate only after the business outcome is known.

## Choreography distributes the flow through events

With **choreography**, participants react to events published by other services. For example, `OrderCreated` triggers Inventory; `InventoryReserved` triggers Payment; `PaymentAuthorized` allows the services to finish the order. There is no coordinator in the middle issuing every step. Newman calls it “trust but verify”: each service does its own work, while the system still needs a way to check how far the whole Saga has progressed.

Figure 4-55 shows a fulfillment flow driven by events: `Order Placed` starts the process; Warehouse reserves stock, Payment Gateway takes payment, Loyalty awards points, and Warehouse then packages and dispatches the order. Each step publishes an event to trigger the next work; if stock is insufficient, Warehouse can publish a failure event that moves the order toward cancellation. Events are broadcast rather than sent to one known service. A topic can have several subscribers; Recommendation, for example, can consume `Order Placed` to build product suggestions without creating a dependency back into fulfillment.

| Benefit | Cost to consider |
| --- | --- |
| Each service publishes an event after creating, updating, or deleting data; participants do not need to call one another directly | The Saga flow is spread across subscriptions and handlers, so it becomes harder to understand as the number of steps grows |
| Events can serve multiple consumers and reduce direct knowledge between services | Participants subscribing to one another’s events can create cyclic dependencies; a change to the order lifecycle may also force another service to change in lockstep |
| This approach often fits a short Saga with few branches | Failure and compensation branches become harder to see in a long flow; tracing requires joining correlation IDs, states, and errors from several services |

### Trace the Create Order Saga through its events

Figure 4.4 uses the same order workflow to show choreography in action. `Order Service` starts the Saga by creating an order in `APPROVAL_PENDING` and publishing `OrderCreated`. Consumer, Kitchen, and Accounting all subscribe to that event, but each service performs work that it owns.

| Step | Participant and local operation | Next event or state |
| --- | --- | --- |
| 1 | `Order Service` runs `createOrder()` | Creates an Order in `APPROVAL_PENDING` and publishes `OrderCreated` |
| 2 | `Consumer Service` receives `OrderCreated` and checks whether the customer may place the order | Publishes `ConsumerVerified` |
| 3 | `Kitchen Service` also receives `OrderCreated`, validates the order, and creates a Ticket | Ticket enters `CREATE_PENDING`; publishes `TicketCreated` |
| 4 | `Accounting Service` receives `OrderCreated` | Creates a `CreditCardAuthorization` in `PENDING` |
| 5 | Accounting receives both `ConsumerVerified` and `TicketCreated`, then attempts authorization | Publishes `CreditCardAuthorized` or `CreditCardAuthorizationFailed` |
| 6 | Kitchen receives the authorization outcome | On success, moves the Ticket to `AWAITING_ACCEPTANCE`; on failure, moves it to `REJECTED` |
| 7 | Order receives the same authorization outcome | On success, moves the Order to `APPROVED` and publishes `OrderApproved`; on failure, moves it to `REJECTED` |

Steps 2 and 3 can proceed independently after `OrderCreated`; Accounting has the required inputs for authorization only after it receives both results. The broker connects these pieces through events, but it does not turn them into one shared transaction. If the card is declined, the failure event causes Kitchen and Order to run their own rejection work; there is no coordinator in the middle issuing a global rollback.

The book names two conditions for reliable event-based choreography. First, a service must commit its database change and event publication atomically at its local boundary. Otherwise it might store a Ticket without publishing `TicketCreated`, or publish an event for a Ticket that never committed. Use transactional messaging to protect this boundary; [the note on outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) explains the mechanism in more detail. Second, an event needs a **correlation ID** so a service can identify the data it belongs to. In the example, `orderId` passes from `TicketCreated` into `CreditCardAuthorized`; Order uses it to find the Order, while Kitchen uses the same ID to find the Ticket. A correlation ID connects messages to business data, but it does not by itself prevent duplicate processing.

A shared broker can become a single point of failure if it is deployed as one node or one unprotected failure domain. This is a topology and operations risk, not a required property of pub/sub: broker replication and failover can reduce it. Consumers still need to tolerate duplicate delivery and replay.

The client can learn the outcome in three ways: wait until the Saga finishes and receive its final state; receive a `sagaId` or operation ID immediately and query a status resource; or keep a WebSocket connection open for pushed updates. These are progress-notification contracts; they do not change the Saga's consistency or compensation semantics. For a long-running process, a status resource lets the client resume tracking after a disconnection; the API should distinguish `PENDING`, terminal states, and an unknown outcome caused by a timeout. An order remaining `PENDING` for hours does not by itself prove that the communication pattern is wrong: compare it with the business SLA and deadline. It is a problem when the workflow is unbounded, its state cannot be observed, or it has no retry, timeout, or reconciliation path to reach a terminal outcome.

Newman points out another choreography gap: without an orchestrator, it is hard to query the Saga’s overall state or know when compensation is needed. Put the same unique **correlation ID** on every Saga event, then let a service consume the event history and project which step each order has reached. This projection helps an operator or an automated process find Sagas that need attention. A broker can durably store and deliver events, but it does not infer the business state of the whole flow.

A participant must publish its event reliably with its local state change. If these are separate writes, the service can commit its database and die before publishing; or publish an event even though its database rolled back. The next section explains how to address this dual write.

## Orchestration makes the sequence explicit with a state machine

With **orchestration**, an orchestrator stores workflow state, sends commands to participants, and decides the next step when it receives a reply. For the order example, it sends `ReserveInventory`, waits for the result, sends `AuthorizePayment`, and then chooses approval or compensation.

A state machine turns a business flow into states and conditional transitions. It makes the success path, business rejection, unknown timeout, retry, and compensation visible. The orchestrator should control **sequence and branching**; `Inventory Service` still protects inventory, and `Payment Service` still enforces its payment rules. If every business decision is pushed into the orchestrator, participants become thin executors and data ownership weakens.

Choreography and orchestration are coordination choices, not absolute right or wrong answers. Choreography is often easier to follow with few participants and a flat flow. Orchestration can make branches and compensation clearer in one place for a longer process. The orchestrator centralizes coordination logic, but it does not have to be a single process: durable state and recovery behavior determine what happens when a process stops.

Newman’s Figure 4-54 uses `Order Processor` as the orchestrator. It calls Warehouse, Payment Gateway, and Loyalty through request/response, so the business process is visible in one place and easier to explain to the team. The trade-off is domain coupling: the orchestrator must know the participating services. If rules are pulled out of their owners, those services can become passive executors. Keep each service’s local state machine and behavior; separate orchestrators for orders, returns, or goods receiving can reuse Warehouse capabilities without turning one coordinator into a central brain.

The book is cautious about BPM tools. In Newman’s experience, nondevelopers rarely ended up defining the process; developers still changed the flows, while some tools required a GUI and made version control or testing difficult. If developers implement the process, he recommends managing it as code and projecting a diagram from the code for onboarding or operations. Camunda and Zeebe are examples of developer-focused frameworks named in the book at publication time, not default choices.

### Trace the Create Order Saga through commands and replies

Figure 4.6 turns the same workflow into orchestration. `CreateOrderSaga` sends asynchronous commands to participants, waits for replies on its reply channel, and then chooses the next step. The book’s happy path has eight coordination steps:

| Step | Command from the orchestrator | Reply or result |
| --- | --- | --- |
| 1–2 | Send `Verify Consumer` to Consumer | Receive `Consumer Verified` |
| 3–4 | Send `Create Ticket` to Kitchen | Receive `Ticket Created` |
| 5–6 | Send `Authorize Card` to Accounting | Receive `Card Authorized` |
| 7 | Send `Approve Ticket` to Kitchen | Participant confirms the step has completed |
| 8 | Send `Approve Order` to Order Service | The Saga reaches its successful state |

At the last step, the orchestrator lives in `Order Service` but still sends a command through that service’s participant interface. The book chooses this so the Order is handled consistently as a participant instead of letting the orchestrator update business data through a separate shortcut.

Figure 4.6 shows the happy path; Figure 4.7 adds rejection branches. Read the state machine as “what is the Saga waiting for?” and “what does that reply allow it to do next?”:

| State waiting for a result | Reply or event | Action and next state |
| --- | --- | --- |
| `Verifying consumer` | `ConsumerVerified` | Send `Create Ticket`; move to `Creating ticket` |
| `Verifying consumer` | `ConsumerVerificationFailed` | Send `RejectOrder`; move to `Rejecting order`, then `Order rejected` |
| `Creating ticket` | `TicketCreated` | Send `AuthorizeCard`; move to `Authorizing card` |
| `Creating ticket` | Ticket creation failed | Send `RejectOrder`; move to `Order rejected` |
| `Authorizing card` | `CardAuthorized` | Send `ApproveTicket`; move to `Approving ticket` |
| `Authorizing card` | Card authorization failed | Send `RejectTicket`; the Order then reaches `Order rejected` |
| `Approving ticket` | `TicketApproved` | Send `ApproveOrder`; move to `Approving order` |
| `Approving order` | `Order approved` | Reach the successful final state |

The state machine makes the current state, valid reply, and next action explicit, which helps design and test each transition. The book’s figure shows the successful path and three rejection branches: consumer verification, Ticket creation, and authorization. It does not define timeout, retry, or failures after `ApproveTicket`/`ApproveOrder`; those behaviors must be added to the real system’s contracts rather than inferred from the diagram.

One source label needs to stay visible: Figure 4.7 names the successful action after `ConsumerVerified` as `send CreateRestaurantOrder`, while the prose on p.123 and Figure 4.6 call the step `Create Ticket`. The table follows the prose/Figure 4.6 name; this is a label discrepancy in the diagram, not a second Saga step.

The two coordination styles can be combined in one Saga. A larger process may use choreography between services while Warehouse orchestrates its own packaging and dispatch subflow. When styles are mixed, the team still needs a clear way to understand what happened and recover after failure. Newman leans toward choreography because, in his experience, the looser coupling is usually worth the added effort of tracking progress; that is the author’s judgment, not a rule for every system.

Newman also ties the choice to team boundaries. When one team owns the entire Saga, he is relaxed about orchestration because the coupling stays within a boundary that team manages. When several teams implement the process, he prefers a more decomposed choreography so responsibility can be distributed and teams can work more independently. This is his experience-based guidance; fit still depends on ownership and how the teams coordinate.

In its comparison, the book says choreography is easy to start with because services publish events after changing data and participants have fewer direct dependencies. The trade-off is that the flow is distributed, may create cyclic dependencies, and can make Accounting track Order’s lifecycle in lockstep. Orchestration makes dependencies more one-way: the orchestrator calls participants, while participants do not need to subscribe to one another’s events. It also localizes coordination and can keep Order simpler, provided the orchestrator mainly sequences work. If it absorbs every business rule, the design ends up with a “smart” orchestrator and passive participant services.

## A durable Saga needs state and a clear message contract

The book illustrates orchestration with Eventuate Tram Saga and Java classes. We do not need to copy that framework to understand each responsibility:

| Part | Responsibility |
| --- | --- |
| Business service | Applies the service owner’s rules and local transaction |
| Saga definition | Declares steps, commands, replies, failure branches, and compensations |
| Saga state | Stores `sagaId`, `orderId`, data needed by the next step, and current state |
| Manager/runner | Loads state, executes the next step, stores updated state, and connects to message transport |
| Participant endpoint and handler | Defines command/reply types; routes a command to business logic and returns a result |
| `reply_to` | Names where a participant should send a command's reply; it is a routing address, not proof that the business operation completed |
| Correlation ID | Connects a reply/event to the correct Saga instance for tracing; it does not replace a message ID or idempotency key |

In the book’s example, `Order Service` starts a Saga and also participates in some Sagas; the Saga state is persisted in a database. Proxies define message endpoints and participant handlers call business services. This is an example of responsibility boundaries, not a setup guide for a particular library.

A command or event should carry a `sagaId`/`orderId`, `messageId`, event type, timestamp, and suitable version. In a command channel, `reply_to` names the response channel and `correlation_id` connects the request and reply in the same flow. A participant should check the current state before applying a change. When a message is duplicated or arrives late, the system must return the recorded result or reject an invalid transition rather than repeat the side effect.

Persisted information must also be sufficient to resume the workflow after a process stops. For forward recovery, the system needs to know which step is unfinished, the data it needs, and the recorded outcomes from prior steps; retrying a command without persisted progress does not guarantee that the process resumes at the correct point.

### From the create-order request to the first command

Listing 4.1 shows `OrderService.createOrder()` running in an `Order Service` transaction. The method creates an Order, saves it through `OrderRepository`, publishes the Order’s domain events, and builds `CreateOrderSagaState` from the `orderId` and `OrderDetails`. It then calls `SagaManager.create(...)` and returns the Order to the caller. Because the Saga still has to wait for other services, an API response means the Order was created; it does not mean the whole workflow has been approved.

`CreateOrderSaga` is a reusable state-machine definition, while each request gets its own persisted `CreateOrderSagaState`. The definition declares the order and role of each step: the first step defines compensation to reject the Order; Consumer verifies the details; Kitchen creates a Ticket; Accounting authorizes the card; Kitchen confirms the Ticket; and Order Service approves the Order. The Ticket-creation step shows three parts clearly: create a command, handle a successful reply, and define a compensating command. The `CreateTicketReply` contains a `ticketId`; the state stores that ID so a later step or compensation can address the right Ticket.

State is more than a label such as `RUNNING`. In the book’s listing, it stores `orderId`, `orderDetails`, and `ticketId`. It also has methods to create commands such as `CreateTicket` and `CancelCreateTicket`, and a reply handler that records the Ticket ID. Keeping the step definition separate from per-instance data lets one Saga definition be reused without mixing the data of two orders.

Proxy classes such as `KitchenServiceProxy` define a typed endpoint: the command type, destination channel, and expected reply type. A proxy is not conceptually required, but it makes the participant API easier to read and helps catch command/reply mismatches. It also gives tests a narrow boundary for checking that Order Service sends the right command to the right participant.

Listing 4.3 contains an inconsistency in its explanation: the code routes compensation through `kitchenService.cancel`, and the proxy on the next page also defines a `cancel` endpoint; the prose immediately below the listing says that compensation is sent to `kitchenService.create`. Read together, the listing and proxy show `cancel` as the intended compensation path. Do not copy the mistaken prose as a design that sends a cancellation command to the Ticket-creation channel.

Figure 4.12 divides Eventuate Tram Saga into orchestration and participant packages. `SagaManager` creates and manages instances, runs the definition, sends commands, receives replies, and stores state; `SimpleSaga` is the base interface for an orchestrator; `SagaDefinition` describes the steps; `CommandEndpoint` describes a message endpoint; and the participant side has a dispatcher and builder to route commands to handlers. The framework uses Eventuate Tram’s transactional-messaging capabilities, so its sequence diagrams show one framework’s call flow; they do not prove that every system has the same guarantees by default.

Figures 4.13–4.14 trace Saga creation and the arrival of a participant reply. When a reply arrives, the manager loads the Saga instance, obtains its definition, executes the next step, asks the state to create a command, sends it through Eventuate Tram, and saves the updated state. In the creation sequence, the first command is generated and sent during `SagaManager.create(...)`, and the Saga instance is then saved; the diagram should not be simplified into “state is saved, so the command is definitely sent.” The framework says it uses transactional messaging; a real implementation still needs its transaction boundary and adapter behavior checked for state/message durability across crashes.

## An outbox prevents local writes and messages from drifting apart

A service often needs to write its own data and publish a message about the same change. These two operations create a **dual write**: if the database commits but publishing fails, another service never learns about the change; if the event goes out and the database rolls back, the consumer processes an event that never happened.

A **transactional outbox** writes both the business change and the event to publish in the same local transaction. A relay later sends the event from the outbox to a broker. The relay may send it again if it cannot tell whether the broker received the message before the relay stopped, so consumers still need idempotency and duplicate protection. An outbox does not create an ACID commit across databases; it makes the boundary between one service’s database and its messages reliable. See [AWS Prescriptive Guidance on transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

AWS also describes a Saga as local transactions with forward or compensating paths, and notes that debugging becomes harder and costs rise as participants are added. This is AWS guidance; a specific choice still depends on the technology and contracts of the system being built. See [AWS Prescriptive Guidance on Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html).

## A Saga has no global isolation

In an ACID transaction, isolation limits which states other concurrent transactions can observe. In a Saga, each committed local transaction becomes visible in its service’s database even though the overall workflow is unfinished. Two Sagas may read or modify the same data in the middle of their processes.

| Anomaly | How it happens in a business workflow | Possible consequence |
| --- | --- | --- |
| Lost update | A create-order Saga reads `PENDING`; another Saga cancels the order; the first Saga’s final step writes `APPROVED` from stale data | A cancelled order is shipped |
| Dirty read | A cancellation Saga increases available credit before confirming delivery cancellation; a create-order Saga spends that temporary credit | The customer exceeds their limit when the cancellation later compensates |
| Fuzzy/nonrepeatable read | Two steps of one Saga read the same data, but another Saga changes it in between | One decision uses an old value while a later step sees a new one |

The first two scenarios show why “each step has a local transaction” is not enough. A final step can overwrite a newer decision, while another workflow can temporarily spend a value that the earlier Saga will later have to take back. The book identifies lost update and dirty read as the most common and challenging anomalies here. In this context, “dirty read” means one Saga reads an intermediate state that another Saga may compensate; that state has already been committed by its local transaction, so this is not necessarily a database read of an uncommitted row under the usual isolation definition. A fuzzy read also means steps in one workflow no longer rely on the same observation.

These names describe risk between Sagas; they do not turn separate databases into one shared snapshot. Database isolation levels, MVCC, and serializability are covered in [Database isolation levels and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/).

## Choose a countermeasure for the invariant at risk

*Microservices Patterns* collects six ways to deal with missing isolation and cites Frank and Zahle (1998) for this set of techniques. Each protects against a different kind of risk and has its own cost:

| Technique | Mechanism and book example | What to consider |
| --- | --- | --- |
| Semantic lock | The transaction that creates or changes a record marks it with a state such as `APPROVAL_PENDING`. A competing command sees that the record is unfinished; the Saga advances the state after a retriable step succeeds or compensation runs. | This is a business-level signal, not a row lock held across services. Choose how a competing command responds and provide a way to clear or advance the state. |
| Commutative updates | Design operations so their order does not change the result. The book uses account `debit()` and `credit()` operations: they commute if overdraft checks are ignored; compensation can add an offsetting entry instead of overwriting an old balance. | Overdraft checks or business limits can make order matter again. Separate addition/subtraction is safe only if the invariant is still checked correctly. |
| Pessimistic view | Reorder a cancellation Saga: cancel the Order, cancel Delivery, and only then increase available credit. A create-order Saga therefore cannot spend credit that was provisionally restored before the delivery was actually cancelled. | Moving a risky step later can lengthen cancellation; check that the new order preserves business meaning and service deadlines. |
| Reread value | Just before writing, read the value again and verify it has not changed. In the example, the final Order approval checks that the Order still matches its earlier state; if another Saga cancelled it, the create-order Saga stops and compensates. | This is a form of optimistic concurrency control. Define the conflict path and whether to restart the Saga. |
| Version file | Record operations received for a record so their order can be resolved. If `Cancel Authorization` arrives before `Authorize Card`, Accounting records the cancellation; when authorization arrives later, it sees that cancellation and skips it. | The book’s name refers to an operation log needed to order work, not a software-version file. Define how long to retain and safely clean this history. |
| By value | Select a concurrency mechanism according to request risk: a Saga with countermeasures for lower-risk requests, and a distributed transaction for high-risk requests such as a large monetary amount. This allows the application to trade business risk, availability, and scalability per request. | This creates multiple execution paths. A distributed transaction is an option only when participants support the same protocol and accept its blocking and failure behavior. |

The examples show that each countermeasure addresses a different conflict. None creates global isolation: Inventory still has to protect its own quantity, Accounting must order credit or authorization operations, and Order Service must prevent approval from overwriting a newer cancellation. W138 connects semantic locks to how two competing requests are answered and how the Order Service components coordinate.

## Choose backward recovery, forward recovery, or both

When a step fails, **backward recovery** uses compensating transactions to address changes that already committed. **Forward recovery** resumes at the failed step by retrying; this requires the Saga to persist enough information to run the needed step again. A process may choose one direction or combine both according to its business rules. In Newman’s fulfillment flow, packaging fails after stock was reserved, payment was taken, and points were awarded; the team must decide whether to cancel or let the order continue through a path such as back order. The Saga does not choose that policy for the business.

Figure 4-52 shows one backward path: release the Warehouse reservation, refund the payment through Payment Gateway, and remove the Loyalty points. These are new compensating transactions; they add history rather than erase the commits that already happened. Figure 4-53 reorders the flow so points are awarded only after dispatch. If packaging or dispatch fails, the award step has not run and needs no compensation. When business rules allow, moving likely-to-fail steps earlier can reduce later compensations.

Newman also gives a case for moving forward instead of canceling. If an order is packed but the carrier has no space on its vans today, the system can retry dispatch; if it keeps failing, a person may need to resolve it. A Saga can compensate for one failure and retry through another.

## If compensation fails, the Saga is not finished

Separate a **known business failure** from an **infrastructure failure with an unknown outcome**. `DECLINED` from Payment is a business result. A timeout calling Payment only means the caller did not receive a reply; authorization may not have run, may have been declined, or may have succeeded with the response lost.

| Situation | What we know | Safe next step |
| --- | --- | --- |
| Inventory confirms insufficient stock | No reservation was created | Reject the order; do not release a reservation that does not exist |
| Payment returns `DECLINED` | Payment was declined | Compensate by releasing the reservation already created |
| Payment request times out | We do not know whether it was authorized | Look up the same payment key or retry idempotently under the contract; do not compensate blindly |
| Reservation release times out or fails temporarily | We do not know whether inventory was released | Keep the Saga in `COMPENSATION_PENDING`; retry with the same reservation ID or read its state |
| Release keeps failing or state cannot be determined | The workflow cannot safely finish by itself | Alert and reconcile; record a repair action instead of pretending rollback completed |

A failed compensation does not necessarily ruin an order permanently, but it leaves the workflow open. Record the state, attempt count, latest error, and age; define a retry limit, backoff, alert, and manual repair path. If the system has reservation expiry, it can be an extra safeguard, but still confirm release before declaring the business process complete.

Finally, define terminal states around invariants. `APPROVED` only when payment is confirmed and the reservation remains valid. `REJECTED` only after the rejection conditions and cleanup reach an accepted business state. If the business wants to answer the customer before cleanup finishes, represent `REJECTED_CLEANUP_PENDING` separately; do not use a label that implies the items have already returned to stock.

## Following a Saga from beginning to end

Chapter 4 takes us through four connected decisions. First, each service commits only the data it owns; messages coordinate those commits. Next, we choose who owns the flow: choreography lets events trigger participants, while orchestration uses a state machine to send commands and wait for replies. Then we define compensation for committed changes that must lead to an acceptable business result. Finally, we handle isolation because multiple Sagas can still observe and modify data in the middle of their workflows.

These decisions belong to different layers. `CreateOrderSaga` chooses the next step; a participant handler routes a command to a service; `OrderService` or `KitchenService` applies its rules and changes its own data. A framework can wire the classes and persist state to reduce coordination code, but it cannot choose the invariant, conflict policy, or business meaning of compensation for us.

There is also a cost to face directly: transaction management is more complex in a microservice architecture when several services take part in one business operation. A Saga trades one distributed transaction for multiple local transactions, asynchronous messages, visible intermediate states, and compensation paths that must be operated. Before implementing it, we should be able to describe the flow in one sentence: **which service commits what, which message opens the next step, which failures have known outcomes, which compensation runs, and which invariant remains protected while the workflow waits**.

## Check your understanding

1. A reservation has committed and payment is declined. Why can’t Order Service simply call `ROLLBACK`?
2. A payment request times out. Can we conclude that payment was declined and release inventory right away?
3. A service publishes an event after writing its database. What can happen if the process dies between the two operations, and which part does an outbox address?
4. In FTGO, Accounting has received `TicketCreated` but not `ConsumerVerified`. Should it authorize the card yet? Which event field connects the replies to the Order and Ticket?
5. Why does the orchestrator in `Order Service` still send `Approve Order` to that service’s participant instead of updating the Order itself?
6. When does choreography fit better, and when does orchestration make the flow clearer?
7. The order is in `COMPENSATION_PENDING`. Can we tell the customer that inventory is fully available again?
8. Can compensation erase the history of a committed transaction or guarantee that every side effect returns to its previous state?

**Suggested answers:**

1. No. The reservation is a separate committed transaction in Inventory’s database; Order has no shared transaction that can undo it. It needs a compensating command for Inventory to release the reservation.
2. No. A timeout is an unknown result; Payment may already have authorized. Look up or retry with the same idempotency key before choosing compensation, or we could both charge and release the stock.
3. A consumer might never receive the event even though the business change committed. An outbox stores the event with the local data in one transaction and a relay republishes it; the consumer still needs idempotency because delivery can repeat.
4. Not yet. The example requires Accounting to receive both `TicketCreated` and `ConsumerVerified` before authorizing; the order of those events does not change the business requirement. `orderId` is a correlation ID that lets Order find the Order and Kitchen find the Ticket; it is not proof against duplicate messages.
5. So the Order goes through the same participant boundary and rules owned by `Order Service`; the orchestrator chooses the next step instead of bypassing the service to update its data directly.
6. Choreography fits a small set of participants and a flat event flow; orchestration helps when branches and sequencing need to be visible in one state machine. Weigh traceability, dependencies, and ownership of the flow.
7. Not yet. That state says the Saga has not confirmed cleanup. Only after Inventory confirms that the reservation has been released, or another explicit business state applies, should the response claim completion.
8. No. The original transaction committed and may already have been observed by another service or a user. Compensation is a new transaction intended to reach an acceptable business state; it does not erase audit history, sent notifications, or fees already incurred. An irreversible side effect may require a new action, a return request, or manual handling.

## Read next

- [ACID and local transactions](/en/notes/database/acid/) to distinguish atomicity/isolation in one database from a Saga’s goal.
- [Distributed transaction protocols](/en/notes/database/distributed-transaction-protocols/) to understand prepare, the coordinator, and 2PC in-doubt transactions.
- [Database isolation levels and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/) to learn more about dirty reads, lost updates, and serializability in a database.
- [Service discovery, proxies, and sidecars](/en/notes/system-design/service-discovery-proxies-and-sidecars/) to connect service communication, endpoints, and network failures to a Saga.
- [API idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) to design requests that can be safely repeated.

## Sources and scope

- Sam Newman, *Building Microservices*, Chapter 4 “Integration,” physical PDF pp.59–66 and 75–82: integration-contract choices, a high-level contrast between orchestration and choreography, and services modeled as state machines. This is complementary coordination context; durable Saga state, compensation, and recovery mechanics remain grounded primarily in *Microservices Patterns*, Chapter 4, pp.140–175.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 4, physical PDF pp.206–223: Figures 4-46/4-47 on transaction boundaries; 2PC mechanisms, failure modes, and costs; the recommendation to preserve an invariant boundary during decomposition; the LLT origin of Sagas, fulfillment in Figures 4-50/4-51, semantic rollback and step reordering in Figures 4-52/4-53, and orchestration, choreography, BPM tools, correlation IDs, status tracking, and team-boundary choices for coordination in Figures 4-54/4-55 and p.222. Pages 222–223 close the chapter with Saga versus distributed-transaction trade-offs and incremental decomposition along seams. Footnote 12 points to nested Sagas outside scope; footnote 13 cites Pat Helland; footnote 14 clarifies that Building Microservices and Enterprise Integration Patterns are suggested for deeper orchestration/choreography, not as Saga-specific treatments.
- Pat Helland, “Life Beyond Distributed Transactions,” *ACM Queue* 14, no. 5, cited in Newman’s footnote 13 for the risk of stalled commit decisions and reduced availability when every participant must be available.
- *Microservices Patterns*, Chapter 4, physical PDF pp.140–175: pp.140–147 introduce cross-service transaction boundaries, X/Open DTP/XA and compatibility requirements, 2PC availability trade-offs, Saga ACD, the six local transactions in the FTGO Create Order Saga, Table 4.1 compensation, and the opening definitions of choreography/orchestration. Pp.148–155 follow the same example through event choreography and command/reply orchestration, correlation IDs, the state machine, transactional-messaging requirements, and the trade-offs of both coordination styles. Later pages develop compensation, missing isolation, countermeasures, recovery, and framework implementation; each block is reconciled through its work order.
- *Microservices Patterns*, Chapter 5, physical PDF pp.184–189: aggregates as invariant boundaries; the rule that a transaction updates one aggregate; Figure 5.7 applying that rule to each Saga step; and the trade-offs of larger aggregates or one RDBMS transaction updating several aggregates. The Go aggregate note explains root rules, ID references, and granularity in more detail; this section uses only what clarifies a Saga step’s local transaction scope.
- Huseyin Babal, *gRPC Microservices in Go*, Chapter 2, PDF pp.35–39: transaction boundaries between a monolith and services; 2PC; choreography/orchestration; three ways for a client to receive a Saga outcome; `reply_to` and correlation IDs; and compensation through an Order–Payment–Shipping example. This lesson uses it as an explanatory example, not a guarantee of cross-service atomicity.
- *Designing Data-Intensive Applications*, 2nd Edition, Chapter 8, physical PDF pp.301–368: this note uses local ACID transaction boundaries, the 2PC/XA boundary, coordinator failure, and idempotent message processing to place Sagas in context. Database protocol and isolation details are routed to the specialist Database notes.
- [AWS Prescriptive Guidance: Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html) and [Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), consulted on 2026-11-02 for compensation/forward recovery, choreography/orchestration, dual writes, and duplicate messages.

The Order–Inventory–Payment example is a teaching scenario, not a protocol implementation. Java/Eventuate Tram code in the book is summarized by component responsibility; this note does not turn its code listings into production configuration or prescribe one framework for every system.
