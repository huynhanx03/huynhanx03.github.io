---
title: "Event-Driven Workflows and Sagas: Choreography, Orchestration, and Compensation"
category: "Messaging"
tags: ["messaging", "event-driven", "workflow", "saga", "orchestration", "choreography"]
description: "Follow how services coordinate a workflow: who chooses the next step, how to see in-progress state, and what to do when a step or compensation fails."
updated: 2026-11-03
translationKey: "messaging/event-driven-workflows-and-saga-execution"
draft: false
---

An order may pass through several services: reserve inventory, authorize payment, create a shipment, and send a notification. Each service owns only part of the work. The customer, however, sees one process: is the order complete, waiting, or in need of attention?

If a step fails after earlier steps have committed their data, the system needs to know who chooses what happens next, which state has been confirmed, and what can bring the process to an acceptable business outcome. We will look at two ways to coordinate workflows — **choreography** and **orchestration** — then follow an order Saga to see how compensation, monitoring, and recovery fit together.

## 1. A workflow is a business process across services

A **workflow** is a set of actions that make up a process, potentially with branches and compensating actions. Each microservice handles part of the work inside its bounded context; services coordinate to reach a broader goal.

Three questions arise together when designing a workflow:

1. How are the services related, and how can we change the order or add a step?
2. How can we tell whether a request is complete, stuck, or failing somewhere?
3. If several services have committed their own work and a later step fails, what can we do with the work already performed?

This is more than a message diagram. A workflow needs a contract for the next step, progress state, final outcome, and handling of committed work.

## 2. Choreography lets each service react to events

With **choreography**, a service receives an event, performs its work, and publishes the next event. There is no central coordinator issuing commands for each step. A producer publishes business information it owns; it does not need to know which service will consume the event or how a consumer will use it.

This reduces direct dependencies between teams: a new consumer can join without the producer calling its API. But the workflow emerges from relationships between producers and consumers. As the number of services and branches grows, it can become harder to understand the whole flow.

## 3. A simple workflow can emerge from events

Suppose service A publishes `OrderAccepted`; service B consumes it and publishes `PaymentAuthorized`; service C consumes that event and creates a shipping result. In a simple example, C’s output can represent completion of the workflow.

```mermaid
flowchart LR
  A["Service A"] -->|event stream 1| B["Service B"] -->|event stream 2| C["Service C"] --> Done["Output"]
```

No service in the middle tells B to run and then calls C. B and C progress by consuming published data. This works well for independent steps, few branches, and workflows whose teams want events to be reused for other purposes.

## 4. Changing the step order can affect many consumers

If the business changes the order to A → C → B, we are not merely moving an arrow. C and B must change which event streams they consume; the schema on a stream may no longer fit. Other consumers of that stream can also be affected even if they are not part of the business change.

Before changing the topology, account for events already published through the old flow. If some events have passed through A and B but not C, part of the workflow may be processed twice, skipped, or left inconsistent. A schema change also requires a decision about whether old data will be transformed, retained, or replaced with a new stream.

Choreography is often easier to extend at the end than to insert a step in the middle. When the workflow changes often or its logic is spread across many services, changing the order may require updating several consumers at once.

## 5. Monitoring choreography starts by choosing what to observe

There is no single place that automatically knows the state of the whole workflow. To track an order, a view might consume a few public events such as payment, fulfillment, and shipping notification, then build current state. Tracking every internal operation could require joining dozens of streams — more work, and more vulnerable to workflow changes.

First ask who needs visibility and what question they need answered. A customer may need to know “paid,” “shipping,” or “delivered”; operations may need to know which event is stuck and which consumer is delayed. Not every internal step needs to appear in a shared status view.

A state view built from several streams is a projection. It must be updated, checked for lag, and repaired when an event is missed. The [Replay, Backfill, and Projection Rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) note explains how to recover a projection from history.

## 6. Orchestration puts workflow decisions in an orchestrator

With **orchestration**, a service called the **orchestrator** owns the workflow logic. It tracks which steps are complete, running, or not yet started; sends commands to workers; receives results; and chooses the next step.

```mermaid
flowchart LR
  Input["Input event"] --> O["Orchestrator"]
  O -->|command| A["Worker A"]
  A -->|result| O
  O -->|command| B["Worker B"]
  B -->|result| O
  O --> Output["Workflow result"]
```

Workers still own their business rules. The orchestrator may learn that payment succeeded or failed, but should not decide every internal step of the Payment Service. If Payment needs to retry a connection three times, Payment manages those attempts and returns a clear business outcome.

## 7. Orchestrator state shows where each request is

An orchestrator can store each worker’s result by **input request ID**. The table below paraphrases the book’s example; `Dispatched` means a command was sent but has no final result yet.

| Input event ID | Service A | Service B | Service C | Workflow status |
| ---: | --- | --- | --- | --- |
| 100 | Result received | Result received | Result received | Done |
| 101 | Result received | Result received | Command dispatched | Processing |
| 102 | Command dispatched | Not started | Not started | Processing |

From this state, the orchestrator knows that request 100 is complete, 101 is waiting on C, and 102 has just started at A. It can choose the next step or create the final output when it has enough results.

State must be tied to a durable identity for the workflow and its steps. Keeping a variable only in the process’s memory is not enough to recover after the process stops; the [Sagas Under Concurrency and Crashes](/en/notes/system-design/saga-concurrency-and-recovery/) note covers persisted state, resumption, and concurrency in depth.

## 8. Choose event-driven or direct calls based on failure modes

Orchestration can control workers through command/reply events, or call their APIs directly using request/response.

| Worker communication | Strength | Cost and responsibility |
| --- | --- | --- |
| Event-driven | A broker can retain events for replay within its configured durability/retention policy; the two sides depend less on the other being available at the same moment; other consumers can use the events | The extra write/read path usually adds latency and operational cost; lag, identity, timeout, and retry still need attention |
| Direct call | A shorter path, usually faster when dependencies meet their SLAs | The orchestrator waits for a response; it must handle timeout, connectivity errors, and unknown outcomes when a response is lost |

Both approaches can appear in one workflow. For example, internal steps may use a broker while an older API is called directly. Each boundary needs its own failure rule; do not assume an event retry and an HTTP retry behave the same way.

The book also points to direct-call orchestration as an option that can fit Function-as-a-Service. This is an implementation consideration for the same workflow; it does not change the trade-off between synchronous calls and event streams.

## 9. An orchestrator centralizes changes but creates explicit dependencies

When workflow logic lives in the orchestrator, there is one place to change step order and handle results. If each request’s state is stored, many changes can be deployed without stopping every workflow already in progress.

In exchange, the orchestrator must know its workers and their command/reply contracts. This is deliberate coordination; it is different from letting every worker call one another in an invisible chain. Changes must preserve the meaning of existing state: a workflow that began under an earlier version of the logic cannot necessarily jump safely to a new step.

## 10. Do not make the orchestrator perform the business work

The orchestrator should decide **which step runs next**, not perform a participant’s work itself. An anti-pattern is a “God service” that sends overly granular commands to many weak workers, splitting business logic between the orchestrator and those workers.

For example, the orchestrator can decide to “ask Payment to authorize this charge,” but Payment must own acceptance rules, retry limits, and transaction state. Inventory must protect stock quantity. This boundary lets each service continue to own its data and invariants.

## 11. Observe orchestration through workflow state and results

Because the orchestrator materializes step state, an operator can look up an `orderId` to see which services have returned results, which command is waiting, and where an error appeared. “Where is this workflow stuck?” becomes a state query rather than a guess from many streams.

In practice, state should be accompanied by a start time, current step, most recent attempt, and final outcome. Useful operational signals may include workflows waiting at each step, time spent in each state, timeout counts, and unfinished compensations. These are operational extensions; the book focuses on materialized state and progress visibility rather than prescribing one metrics set.

## 12. A Saga coordinates local transactions and compensating actions

A distributed transaction spans multiple services. Each participant handles the part it owns; if the process must be canceled, that same service should own both the logic that performs the work and the logic that reverses or compensates for it. In event-driven systems, this kind of coordination is often called a **Saga**.

Steps and compensations must tolerate retries after transient failures. Avoid adding a distributed transaction when a simpler workflow meets the requirement; coordination, rollback, and network failures add risk and complexity. But a Saga does not turn separate databases into one shared ACID transaction: each local transaction may have committed, and intermediate state may be visible. [Sagas, Compensation, and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) goes deeper into compensation, invariants, and this boundary.

## 13. A choreographed Saga publishes events to move forward or compensate

In choreography, services pass work along through events. If A, B, and C complete in turn, C may publish the success output. If C returns a known business failure and policy says the workflow must end, the Saga compensates for the steps that already committed; in this simple sequence, that means B and then A. A transient technical failure may instead be retried or recovered forward; if the outcome is unknown, resolve the step’s state before deciding to compensate.

This keeps the flow distributed but makes rollback harder. Each service must know how to compensate for its work; when the workflow order changes, both the forward and compensating paths need review. This approach better fits short transactions with few participants, stable ordering, and little likelihood of change.

## 14. A choreography’s final outcome may live on multiple streams

In the book’s example, C publishes the success status, while A publishes the failure status after a rollback. A consumer that needs the final result must read both streams. But reading only final outcomes still does not reveal a workflow that is running or stuck.

Visibility into progress requires materializing the relevant streams or asking participants for state through an API. The **single-writer principle** also matters: do not let several services write to one output stream just to combine results. Choreography can keep processing independent, but end-to-end visibility still needs its own design.

## 15. An orchestrated Saga centralizes state and compensation commands

In an orchestrated Saga, the orchestrator stores completed steps and their corresponding compensations. When a worker returns an error, a timeout occurs, or an operator requests cancellation, the orchestrator chooses which completed steps to compensate and in what order.

Workers remain responsible for internal retries, their own error handling, and keeping local state consistent after compensation. The orchestrator issues compensation commands and waits for confirmation; it cannot declare rollback successful just because it sent a command. If a compensation fails, the workflow remains open until retry or reconciliation completes.

Orchestration often makes dependencies and state more visible and workflow changes easier to manage, but adds operational cost for the coordinator and its state. That state must be recoverable; a single coordinator process without durable progress can still leave a workflow stuck when the process stops.

## 16. Timeout, retry, and compensation are different decisions

If Payment returns `DECLINED`, that is a known business result. If a call to Payment times out, we only know that no response arrived: Payment may not have processed the request, may have declined it, or may have accepted it before losing the response.

Do not treat these cases as equivalent. A worker retries requests according to its own policy; the orchestrator decides whether to continue or compensate prior steps once it has a sufficiently clear result. With an unknown response, the system may need to query status or retry using the same operation identity under the idempotency contract. The deeper Saga note explains `PaymentUnknown`, known failures, and pending compensation.

## 17. Compensation can be a business remedy after a failure

Not every workflow needs to undo all work as if nothing happened. Imagine a store confirmed payment but then found it did not have enough stock because several orders were processed concurrently.

One option is to refund the payment and tell the customer the order is canceled. Another response may be better for the customer: order new stock, explain the delay, offer a discount code, or let the customer choose between cancellation and waiting. This is a **compensation** chosen by business policy, not always a technical reversal of data. Some situations have no suitable compensation; before designing a Saga, ask what outcome the business will accept.

## 18. Choose a pattern based on complexity and change

| Situation | Choreography | Orchestration |
| --- | --- | --- |
| Few steps, few branches, relatively independent services | Often easier to keep teams decoupled | May add an unnecessary coordinator |
| Long workflow, many branches, or frequent order changes | Relationships and monitoring are harder to follow; several services may need edits | One place for control makes state and branches more explicit |
| Need to know which step an order is at | Join events into a projection for the required view | Read materialized state from the orchestrator |
| Participants need domain-specific retry | Services retry their own work | Workers still retry; the orchestrator waits for the business outcome |

There is no right choice for every process. Choreography reduces direct coordination but becomes harder to understand as the workflow grows; orchestration improves visibility and control but creates a dependency on the coordinator and its state. Choose based on participant count, how stable the step order is, visibility needs, and ownership of business rules.

## 19. Example: compensate an order after shipping fails

Suppose order `O-701` has Saga ID `S-701`. The orchestrator asks to reserve inventory, then authorize payment. Shipping later reports that it cannot create a shipment because the address is outside its service area.

| Step | Message/owner | Recorded result |
| --- | --- | --- |
| 1 | `OrderSubmitted`, `sagaId=S-701` | Orchestrator creates `RUNNING` state |
| 2 | Inventory handles `ReserveInventory`, operation `S-701:reserve` | `InventoryReserved`, reservation `R-701` |
| 3 | Payment handles `AuthorizePayment`, operation `S-701:authorize` | `PaymentAuthorized` |
| 4 | Shipping handles `CreateShipment`, operation `S-701:ship` | `ShippingRejected` — a known business result |
| 5 | Orchestrator sends `VoidPayment`, then `ReleaseReservation` | Close the Saga only after participants confirm compensation |

Change one condition: Shipping times out after it may have created the shipment. Do not immediately void the payment as if we knew no shipment existed. Query or retry with the same operation identity; if the shipment exists, continue delivery; if the service confirms it was not created, compensate payment and inventory. While the outcome is unknown, keep the state at `SHIPPING_UNKNOWN` rather than closing the Saga.

If `VoidPayment` times out, the state should be `COMPENSATION_PENDING`, not `CANCELLED`. The orchestrator queries or retries the **same operation identity** under Payment’s idempotency contract. If compensation continues to fail, alert and reconcile instead of assuming the refund succeeded. This is a teaching example; event and state names must match each service’s actual contract.

## 20. Check your reasoning: which ID should a retried step keep?

A worker reserved inventory, but its response was lost. The orchestrator restarts and needs to send the command again. Which identity helps the worker recognize the same step is being delivered again, rather than a request for a second reservation?

**Answer:** Keep the same `sagaId` for the workflow, the same `orderId` for the business entity, and a stable `operationId`/`commandId` for the reservation step; a retry must not invent a new identity. The worker stores the result by that identity so it can return the previous outcome or continue safely. An `eventId` identifies one message, while an operation identity identifies the business effect that must be deduplicated — they are related but should not automatically be treated as the same value. See [Consumer Inbox, Idempotency, and Side Effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) and [Sagas Under Concurrency and Crashes](/en/notes/system-design/saga-concurrency-and-recovery/).

## Summary: state makes a workflow understandable and recoverable

Choreography lets services react to events; orchestration keeps flow decisions and state in a coordinator. A Saga adds compensating actions when local transactions have committed but the entire workflow cannot finish. Choose how to coordinate based on complexity, visibility needs, and likelihood of change; keep business rules with participants, persist enough identity and state for retries, and do not treat a sent command as proof that compensation is complete.

## Sources and scope

- *Building Event-Driven Microservices*, Chapter 8, “Building Workflows with Microservices,” PDF pp. 153–168. W187 focuses on choreography, orchestration, workflow visibility and change, Sagas, and compensation; Figures 8-1–8-9 and Table 8-1 were inspected.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 5, sections 5.2.5 and 5.5, PDF pp.189–190, 203, 212: coordinating a Saga across local transactions, workflow state, and recovery.
- [AWS Prescriptive Guidance: Saga patterns](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-patterns.html) for the two coordination styles and the roles of continuation and compensation.
- [Sagas, Compensation, and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) for local transaction boundaries, compensation, and business invariants.
- [Sagas Under Concurrency and Crashes](/en/notes/system-design/saga-concurrency-and-recovery/) for durable state, retry identity, timeout, and recovery.
- [Consumer Inbox, Idempotency, and Side Effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/) for message identity and duplicate handling.
- [Replay, Backfill, and Projection Rebuilds](/en/notes/messaging/replay-backfill-and-projection-rebuilds/) for rebuilding a monitoring view from event history.
