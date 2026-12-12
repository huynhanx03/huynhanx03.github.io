---
title: "Saga Concurrency and Crash Recovery"
category: "System Design"
tags: ["system-design", "saga", "concurrency", "recovery", "idempotency", "reservation"]
description: "Follow two Sagas racing for the last item, then trace each crash point to design reservations, retry identity, outboxes, and recovery states that preserve business invariants."
updated: 2026-11-28
translationKey: "system-design/saga-concurrency-and-recovery"
draft: false
---

The warehouse has one camera left. Almost at the same time, two customers place an order. Both ask to reserve that camera; a moment later, the Inventory service has committed its change, but the orchestrator process stops before receiving the reply. When the system starts again, it must know which order owns the reservation, which command already ran, and whether it is safe to send again.

These are different problems that often appear together: **concurrency** determines who may change contested data; **recovery** determines how the workflow continues when a component stops between steps. This note follows both through a concrete reservation. [Sagas, Compensation, and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) explains the Saga model, compensation, orchestration, and choreography.

## Two Sagas see the last item

Suppose SKU `CAM-1` has one item available, so `available = 1`. The Sagas for orders `O-41` and `O-42` read that value before either writes. A “read available stock, then subtract one” sequence is unsafe if the read and write are separate operations that the database does not coordinate atomically:

| Time | Saga O-41 | Saga O-42 | Quantity observed |
| --- | --- | --- | ---: |
| 1 | Read quantity |  | 1 |
| 2 |  | Read quantity | 1 |
| 3 | Write reservation for O-41 |  | 1 item promised |
| 4 |  | Write reservation for O-42 | 2 promises for 1 item |

The flaw is not that the Saga spans services. It is inside Inventory’s local operation: “enough stock remains” and the quantity change are not protected as one atomic decision. Before thinking about timeouts or compensation, the service that owns inventory must protect its local invariant: **the quantity reserved and sold cannot exceed the quantity available for allocation**.

## Put the condition and stock change in one local operation

For one SKU in PostgreSQL, the decision can be expressed as a conditional update:

~~~sql
UPDATE inventory
SET available = available - :quantity
WHERE sku = :sku
  AND available >= :quantity;
~~~

The service checks how many rows were updated. One row means this reservation attempt won; no row means Inventory cannot fulfill the request. The service then creates a uniquely identified reservation, associates it with the order, and records the operation-key result in the **same local transaction**. If a later step fails, these local writes commit or roll back together.

Do not run `SELECT available`, wait on the network or call Payment, and then write a value computed from the old read. The conditional operation brings the predicate and decrement to the same database owner. At PostgreSQL’s Read Committed level, an updater may wait for a concurrent updater; after that transaction commits, PostgreSQL re-evaluates the WHERE predicate against the updated row version. The second request subtracts only if the condition still holds. This is specific PostgreSQL behavior, not a promise every database implements identically; see the [PostgreSQL 18 transaction-isolation documentation](https://www.postgresql.org/docs/18/transaction-iso.html).

If Inventory must create both a reservation and update the quantity, both belong in one Inventory-local transaction. If the conditional update matches no row, the service returns a business result such as `OUT_OF_STOCK`; it does not create a pretend reservation and make the upstream Saga guess.

## A reservation is an owned resource with a lifecycle

Instead of keeping only a counter, Inventory can record a reservation as a traceable resource:

| Field | Question it answers |
| --- | --- |
| `reservationId` | Which exact reservation is being held, confirmed, or released? |
| `orderId` and `sagaId` | Which order and workflow own the reservation? |
| `sku`, `quantity` | Which item and quantity are held? |
| `status` | Is the reservation `HELD`, `CONFIRMED`, `RELEASED`, or `EXPIRED`? |
| `expiresAt` | When may an abandoned hold be considered for expiration? |
| `version` | Is this command based on the current state version? |

These states represent business decisions, not decorative labels. One path may be `HELD → CONFIRMED`; another may be `HELD → RELEASED`; an unconfirmed reservation may reach `EXPIRED` under a defined policy. Each transition must check that the reservation still belongs to the same owner and is in a state that allows the transition.

If `ReleaseReservation(RSV-41)` is delivered twice, the first delivery changes `HELD` to `RELEASED` and returns the quantity to stock. The second must return the recorded result or report that the reservation is already released; it must not add another camera. If an old command arrives after another order reserves the item, it still acts only on `RSV-41`; it cannot release O-42’s new reservation.

`expiresAt` is a limit for recovering an abandoned reservation, not evidence that payment definitely failed. If Payment has an unknown result, expiring the reservation automatically could leave the system with a collected payment and an item sold to another order. Once expiration is safe, the worker must change `HELD → EXPIRED` and return the quantity to stock in the same Inventory transaction, guarded by the expected state, owner, and version. If two workers race, only one state transition commits and only that transaction returns the stock. Do not delete the row with TTL and assume every consequence has been cleaned up.

## A semantic lock tells other requests that the record is unfinished

The book uses `*_PENDING` states as a **semantic lock**: a business-level signal that a Saga is changing a record. This is not a database row lock held across multiple remote calls and services. The application can use the signal to prevent access until the Saga finishes, or treat it as a warning that the data is still in an unstable state; the choice must match the business invariant.

When an order Saga sets `APPROVAL_PENDING`, a cancellation command arriving at the same time needs a clear behavior. It can:

- return `IN_PROGRESS` and ask the client to check or retry later;
- queue the cancellation to run after the current transition — an additional design option;
- wait for a limited time and then return an unfinished result.

In this discussion, the book emphasizes two choices: reject the competing command and ask the client to retry later, or block the command until the semantic lock is released. The first is simple for the service but moves retry work to the client. The second serializes Sagas that update the same record, reducing retries and simplifying some reasoning; in return, the application must manage waiting requests and detect Saga deadlocks so it can roll back and re-execute a Saga. A bounded wait can prevent a request from waiting forever; that is an additional implementation rule. There is no single correct answer for every business.

If cancellation runs in parallel without checking state, the order Saga might approve the order after the cancellation Saga has compensated it. If a request waits indefinitely, clients and resources remain held; the two workflows might form a waiting cycle. A semantic lock therefore needs an owner, state, deadline, conflict policy, and recovery path when its owner is no longer active. When a Saga is cancelled, retried to completion, or requires reconciliation, move the state with a guarded operation; do not leave `PENDING` forever without an owner.

## Do not use one ID for every purpose

Safe retry requires recognizing “this is the same business request again” instead of guessing from request contents. Each identifier should answer a distinct question:

| Identifier | Scope | Does it change when retrying the same operation? |
| --- | --- | --- |
| `sagaId` | One execution of a multi-step workflow | No; trace it from start to terminal state |
| `operationKey` / idempotency key | One business side effect, such as reserving a SKU for `O-41` | No; reuse it for every retry of that effect |
| `messageId` | One logical command or event publication | Keep it when a relay republishes the same outbox row |
| `reservationId` | The resource created by Inventory | Keep it when looking up or replaying the same reservation result |
| `attempt` | A delivery or execution attempt for retry and observability | It may increase; do not use it to make an old operation look new |

One key for one retry is different from one key for a new business intent. Two customers who truly want two identical cameras need two `operationKey` values; a customer resending a request because the response was lost needs the original key. AWS describes using a client request ID to express this intent and recording the key together with the resource mutation in one atomic transaction in [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).

The participant must store the key’s result together with the change it protects. If it records the key and crashes before reserving stock, a retry may receive a false “already processed” result. If it reserves stock but does not record the key, a retry may reserve it again. The operation state and business mutation need one local atomic boundary.

## Crashes leave different gaps

A message timeout does not tell us which step the process reached. Identify what committed before choosing a retry:

| Crash point | What may already be committed | Controlled recovery |
| --- | --- | --- |
| Before the Inventory transaction commits | No durable reservation or result | Send the same operation key again; Inventory can make the decision |
| After Inventory commits but before sending a reply | The reservation may already be held | Look up the result by operation key/reservation ID, or process the duplicate and return the same result |
| Relay publishes an event then stops before recording it as sent | The broker may already have received it | The relay may publish again; the consumer deduplicates and preserves the business result |
| Orchestrator receives a reply but has not committed the next step | Saga may still be at its previous step | The reply is redelivered or looked up; resume with state version and reply identity |
| Saga state and next command are committed to the outbox | Command may not have reached the participant | When the relay recovers, it sends the pending command |
| Compensation commits but its acknowledgement is lost | The compensating action may already have happened | Retry with the same key; the participant returns the saved result instead of compensating twice |

The important distinction is that **sent** does not mean **processed**, and **no reply received** does not mean **not processed**. Recording where each change commits, along with operation identity and reply state, lets the system distinguish these cases.

## An outbox lets a participant replay; an inbox lets it recognize duplicates

Within a service, the database and broker usually do not share one local transaction. If the service updates inventory and publishes a message in two separate writes, the process can stop between them. A **transactional outbox** stores the data change and the message to publish in one local transaction. A relay publishes committed outbox rows.

The relay might stop after the broker receives a message but before the row is marked as sent, so the message can appear more than once. On the receiving side, an **inbox** or processed-message table can store the processed identity with the reservation/update and reply outbox in the participant’s transaction. The next duplicate delivery returns the saved result instead of repeating the side effect.

~~~mermaid
sequenceDiagram
  participant S as Saga orchestrator
  participant O as Orchestrator DB + outbox
  participant R as Relay
  participant I as Inventory participant
  participant D as Inventory DB + inbox
  S->>O: record waiting state for ReserveInventory
  O->>O: commit Saga state and command outbox
  R->>I: publish ReserveInventory
  I->>D: check operationKey
  D->>D: decrement stock, create reservation, and record reply outbox
  R->>S: publish ReservationCreated
  Note over R,S: If relay crashes after publish, the message may repeat
  I->>D: same operationKey arrives again
  D-->>I: return saved result without creating another reservation
~~~

Outbox and inbox do not create a cross-service ACID transaction, prevent disconnection, or guarantee that a message is delivered exactly once. They put durable data and send/processed intent into the correct local transaction; participants still need idempotency. AWS explains the dual-write problem, duplicate messages, and consumer deduplication in its [transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

If the state machine updates Saga state and creates its next command, those actions also need a durable boundary. The orchestrator can write Saga state and the command to an outbox in one local transaction, or use a workflow library with an equivalent contract. If the system writes state and sends a message separately, it must define how to replay and reconcile that gap. Do not infer that “the saga row was saved” means the command was definitely sent.

## Resume from committed state instead of starting over

A Saga instance needs enough data to know which step completed and what must be true before the next step:

- `sagaId`, aggregate such as `orderId`, current status, and state version;
- committed participant results, such as `reservationId`;
- operation key, command/reply identities, and any command still in the outbox;
- next step, compensation path, retry count, and most recent error;
- deadline, start time, and data needed to look up an unknown outcome.

In the Create Order example in *Microservices Patterns*, `OrderService.createOrder()` creates and saves the Order, publishes its domain events, creates state containing `orderId` and `OrderDetails`, and then calls `SagaManager.create()`. The manager starts the first step, sends a command through Eventuate Tram, and persists the Saga instance; the later sequence diagrams show it loading state when a reply arrives so it can continue. This demonstrates that workflow state is stored in a database rather than only in process memory. But pp.164–171 do not explain how to scan pending workflows after a restart, replay a lost command, or deduplicate a duplicate reply; those guarantees must be checked in the framework and implementation.

After a process restarts, the manager loads the saved Saga instance and continues from that state. It does not create a new Saga for the same order, send a new-key command to “make sure,” or advance the state merely because a timeout has elapsed. A late reply must match the `sagaId`, expected step, operation or message identity, and a valid state version. An old reply may be recorded for reconciliation, but it must not blindly overwrite newer state.

*Microservices Patterns* illustrates this with `SagaManager`: the framework stores Saga instances, runs the step definition, sends commands, and handles replies. Figures 4.13–4.15 show the request/reply flow through the manager and command handlers. That is one framework’s division of responsibility; the atomic order between state and message still depends on the implementation’s transactional-messaging adapter. Verify the actual tool’s contract instead of assuming it behaves exactly like the book’s example.

## Order Service both participates in and coordinates a Saga

Figures 4.9 and 4.10 separate Order Service business logic from the message-coordination adapters. This is an architecture shown with Eventuate Tram; the framework name is not required to understand the responsibility boundaries:

| Component in the book | Responsibility shown in the diagrams |
| --- | --- |
| `OrderService` | Applies the rules for creating and updating Orders; calls the repository to persist an Order and `SagaManager` to create a Saga. |
| `OrderRepository` | Stores and reads Order entities owned by the Order Service database. |
| `CreateOrderSaga` | Coordinates the create-order steps and sends commands through participant proxies. |
| `SagaManager` | Creates and manages Saga instances, runs steps, sends commands, receives replies, and persists state; this is a framework component in the book. |
| `KitchenServiceProxy` / `OrderServiceProxy` | Define the message APIs for sending to the corresponding participants. |
| `OrderCommandHandlers` | Receives commands addressed to Order Service and turns them into `OrderService` calls; Order Service therefore both coordinates a Saga and participates in its own Saga. |

Listing 4.1 clarifies the starting point: the `OrderService.createOrder()` transaction creates the Order, saves the entity, publishes domain events, creates Saga state, and calls the manager. Figure 4.13 shows the manager obtaining the Saga definition, executing the first step, asking the state to create a command, sending it through Eventuate Tram, and saving the instance. When a reply arrives, Figure 4.14 shows the manager loading the Saga instance, executing the next step, sending the next command, and saving updated state. This is the call sequence shown for Eventuate Tram; the framework uses transactional messaging, but these diagrams alone do not establish commit/atomicity details for another framework. P.172 is outside R0164; the handler implementation is audited separately in R0172.

In the Saga definition, `CreateOrderSaga` holds the state machine, while `CreateOrderSagaState` contains per-instance data (`orderId`, `orderDetails`, then `ticketId`). The state creates commands and records replies; a proxy such as `KitchenServiceProxy` declares the command class, destination channel, and reply type. This lets the workflow avoid assembling untyped messages itself and gives Order Service a narrow boundary for checking its outbound commands.

### A command enters the participant before reaching business logic

Listing 4.6 shows `OrderCommandHandlers` registering each command type with its handler on the `orderService` channel. For example, the `ApproveOrderCommand` handler extracts `orderId`, calls `OrderService.approveOrder(orderId)`, and returns a success reply; the `RejectOrderCommand` handler does the same with `rejectOrder`. `SagaCommandDispatcher` routes a command to the right handler and sends the reply back. The handler is a message-protocol adapter; the Order change is still made by `OrderService` and its business rules.

Listing 4.7 shows Spring wiring beans for `OrderService`, the Saga manager, `CreateOrderSaga`, the command handler, dispatcher, and participant proxies. This configuration assembles the existing components; it does not change the Saga flow or turn calls across services into one transaction. When reading real code, keep three questions separate: who chooses the next step, who owns the data change, and which layer only routes commands and replies.

The Chapter 4 summary reminds us that `CreateOrderSaga` is only one of Order Service’s many Sagas; `cancelOrder()` and `reviseOrder()` can have their own workflows. So an external API that uses synchronous REST or gRPC does not mean every internal service call must also be synchronous. In the book’s model, much interservice communication happens asynchronously through commands, events, and replies; each flow still needs state, correlation, and rules for handling late results.

## Trace order O-41 through contention and a crash

Now the warehouse has one camera, and two Sagas request it. We add a crash in the middle of the winning order’s workflow:

| Step | Event | Durable state and result |
| --- | --- | --- |
| 1 | O-41 and O-42 send `ReserveInventory`, each with a distinct operation key | Two different intents; they do not share an idempotency key |
| 2 | Inventory performs a conditional update for SKU `CAM-1` | One transaction reduces `available` from 1 to 0 and creates `RSV-41`; the other update affects zero rows |
| 3 | Inventory commits, then the process stops before replying | `RSV-41` and O-41’s key result are durable; the orchestrator does not yet know |
| 4 | The relay/participant redelivers the command or the Saga looks up the key | Inventory returns the same `RSV-41`; it does not decrement stock again |
| 5 | O-41 enters `PAYMENT_PENDING` and sends authorization with a stable key | A timeout leaves `PAYMENT_UNKNOWN`; it does not imply payment was declined |
| 6 | After restart, the orchestrator loads saved state and looks up the same payment operation | If authorized, continue; if declined, compensate only `RSV-41`; if still unknown, remain pending or reconcile |
| 7 | If release times out, the Saga stays `COMPENSATION_PENDING` and retries the same reservation ID | Reject the order only after Inventory confirms the terminal state |

O-42 cannot receive the camera already held by O-41. If O-41’s payment is declined and its reservation is released, O-42 can make a new reservation through a new operation under the current inventory state. Do not reuse O-41’s identity to make a new purchase look like a duplicate.

## A state machine separates reservation, unknown outcomes, and recovery

~~~mermaid
stateDiagram-v2
  [*] --> Reserving
  Reserving --> Held: atomic reservation succeeds
  Reserving --> Rejected: no quantity available
  Held --> PaymentPending: persist command and outbox
  PaymentPending --> Approved: authorization known and final checks pass
  PaymentPending --> PaymentUnknown: timeout or lost reply
  PaymentUnknown --> Approved: lookup confirms authorization
  PaymentUnknown --> Declined: lookup confirms decline
  PaymentUnknown --> PaymentPending: retry same operation key
  PaymentPending --> Declined: explicit decline
  Declined --> CompensationPending: release this reservation ID
  CompensationPending --> Rejected: release confirmed
  CompensationPending --> NeedsReconciliation: retry policy exhausted
  NeedsReconciliation --> Rejected: repair confirms cleanup
  Held --> ExpiryReview: hold deadline reached
  ExpiryReview --> Expired: guarded expiry transition is safe
  ExpiryReview --> NeedsReconciliation: payment or owner state is unknown
~~~

`PaymentUnknown` is not `Declined`; `CompensationPending` is not `Rejected`; `ExpiryReview` is not `Expired`. State names help the API, dashboard, and operators say exactly what the system has confirmed.

## Classify the failure before choosing a retry

| Result received | Meaning | Action |
| --- | --- | --- |
| `OUT_OF_STOCK` | Known business result; no reservation was created | Reject or offer a new attempt as a new intent if the customer still wants it |
| Temporary network error before knowing whether the participant ran | Unknown outcome | Look up or retry with the same operation key; do not create a new ID |
| Payment returns `DECLINED` | Known business rejection | Compensate the reservation that was already created |
| Inventory committed but the reply was lost | The side effect may have happened | Look up or retry with the same key to get the same reservation |
| Compensation fails temporarily | The workflow has not finished cleanup | Keep `COMPENSATION_PENDING`; retry within the defined budget and backoff |
| Retry budget is exhausted or state conflicts | The system cannot safely finish on its own | Enter `NEEDS_RECONCILIATION`, alert, and assign an owner for repair |

Retries should not be an unbounded, rapid loop. Classify which errors are retryable, set timeouts and a total duration, cap attempts, use backoff with jitter when appropriate, and move to an operator-owned state when progress is impossible. AWS also emphasizes that Saga participants need idempotency because they can run again after a crash or orchestrator failure in its [Saga orchestration guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-orchestration.html).

## Operations must reveal where the Saga is stuck

Attach `sagaId`, `orderId`, operation key, and message ID to logs or traces under the system’s data-protection policy. Track at least:

- Saga counts by state and the age of the oldest state;
- reservations nearing expiry, expired but not reconciled, or owned by an inactive Saga;
- outbox age, delivery attempts, and delay from commit to reply;
- deduplicated commands, participant errors, and pending compensations;
- Sagas over their retry budget and manual repairs.

An alert should not rely only on the number of errors. A `PAYMENT_PENDING` Saga that stays too long, a `COMPENSATION_PENDING` Saga with no new attempt, or a steadily aging outbox can all show that the workflow has stopped progressing. A manual repair must record the actor, reason, before/after state, and audit trail; “fixing it” must not erase evidence of committed transactions.

## What a Saga does not guarantee by itself

- A Saga does not give a multi-service order one atomic snapshot.
- Durable state does not automatically deliver a message or process it once.
- Retry is unsafe if a participant cannot recognize the same operation.
- A semantic lock does not expire itself or resolve a deadlock.
- Reservation expiry does not prove payment failed and does not replace reconciliation.
- Compensation does not erase history or reverse every side effect.

Each guarantee must belong to a local transaction, a message contract, or a business rule that the system actually implements and observes.

## Check your understanding

1. Two Sagas both read one item as available and both create a reservation. Where is the invariant broken, and which operation must be atomic?
2. Inventory commits a reservation but loses the reply. Why can’t the caller treat the timeout as “the item was definitely not reserved”?
3. The same `operationKey` arrives three times. What should the participant do to avoid decrementing stock three times?
4. Can a TTL delete an expired reservation without checking the payment state? Why?
5. An outbox relay publishes a message and crashes before marking it sent. Which guarantee should the consumer rely on?
6. The orchestrator restarts. Should it start from the first step or load saved state?

**Suggested answers:**

1. The Inventory check and reservation change were not atomic. Use one conditional update inside a local transaction; if quantity is no longer available, return a rejection.
2. A timeout only says the caller did not receive a reply. The reservation may have committed; look up or retry the same operation key to get the saved result.
3. Store the operation key and inventory/reservation change in the same local transaction. If the key was already processed, return the prior result instead of applying the side effect again.
4. No. Payment may have been authorized while its reply was lost. Distinguish a known result from an unknown one, then check the reservation owner and state before releasing stock.
5. The relay may deliver a duplicate. The consumer needs idempotency or a durable inbox/dedup record tied to its processing transaction; it must not rely on exactly-once delivery.
6. Load the committed Saga instance, check its pending step, command/reply identity, and outbox, then continue or reconcile from that state. Do not create a new Saga for the same order.

## Read next

- [Sagas, Compensation, and Business Invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) for the Saga model, compensation, and six isolation countermeasures.
- [ACID and local transactions](/en/notes/database/acid/) to distinguish a database’s guarantees from the message boundary.
- [Database isolation levels and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/) for deeper transaction guarantees.
- [Distributed transaction protocols](/en/notes/database/distributed-transaction-protocols/) for 2PC and in-doubt transactions.
- [API idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/) for request keys, replay, and conditional changes.

## Sources and scope

- *Microservices Patterns*, Chapter 4, physical PDF pp.140–175; pp.148–155 introduce choreography, orchestration, the state machine, and persisting the Order and Saga before the first command. W138 focuses on pp.156–175: Saga anomalies and countermeasures, semantic locks, persisted/resumed Saga instances, the SagaManager command/reply flow, and participant handlers. Figures 4.13–4.15 explain the sequence in the Eventuate Tram example; it is a Java/framework example, not a guarantee shared by every implementation.
- [AWS Prescriptive Guidance: Saga orchestration](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-orchestration.html), [Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), and [Amazon Builders’ Library: Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/), consulted on 2026-11-02 for recovery, duplicate delivery, idempotency, and observability.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html), consulted on 2026-11-28 for the specific Read Committed behavior of concurrent row updates and predicate re-evaluation.

The SKU and reservation are a teaching design, not a mandatory schema or executed code. Adapt its states, transactions, and messages to the actual system contracts.
