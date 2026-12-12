---
title: "Use cases, repositories, and transaction boundaries in Go"
category: "Go"
tags: ["golang", "usecase", "repository", "transactions", "database"]
description: "Follow an order flow that reserves stock and records payment intent to design repository contracts, group database writes in one transaction, and separate external effects from local atomicity."
updated: 2026-11-01
translationKey: "go/service-usecases-transactions-and-repositories"
---

An order is valid only if the system both saves it and reserves enough stock. If it creates the order first and updates inventory afterward, a failure in the second step can leave an order with nothing reserved. If it calls the payment service between the two steps, the database cannot undo a charge that the other service has already accepted.

We need to identify the use case, the data that must change together, and the part that the database cannot roll back. This note follows one order through a use case, repositories, and a database transaction. Then we change the stock quantity, fail a step, and add an external service call to see exactly where the guarantees stop.

This note builds on [ports and adapters in Go](/en/notes/go/architecture-ports-adapters-and-data-boundaries/), [where business rules belong](/en/notes/go/plain-models-and-service-rules/), and [testing errors when an operation can partially succeed](/en/notes/go/testing-errors-partial-success-and-transactions/). The note on [database/sql, connection pools, and resource ownership](/en/notes/go/sql-connections-context-and-resource-ownership/) goes further into connection, rows, and <code>sql.Tx</code> lifetimes. Isolation, anomalies, retries, and distributed transactions have specialist notes in the Database topic.

## 1. One use case may need several writes

Suppose a store receives an order for three books. The system needs to create an order, subtract three units from inventory, and record an intention to request payment. These changes are related: the order should not be accepted if the stock has not been reserved, and a payment worker should not receive an event for an order that was never saved.

Each write may succeed by itself. The problem appears when a later step fails:

| Step | Intended change |
| --- | --- |
| Create order | Save it as <code>pending_payment</code> |
| Reserve stock | Decrement inventory only if enough units remain |
| Record send intent | Add a <code>PaymentRequested</code> event to an outbox |

If order creation succeeds but reservation fails, the database may contain an order that cannot be fulfilled. If reservation succeeds but the order insert fails, stock is held without a corresponding order. The design question is not “which SQL statement can each repository run?” It is “which changes must commit as one group for this use case’s invariant to remain true?”

## 2. The transaction boundary follows the invariant

A local transaction groups database operations that must either succeed together or be canceled together. In this example, a transaction can cover order creation, stock reservation, and the outbox insert because all three live in one database and serve one business decision.

It does not need to cover the buyer’s entire journey. A buyer may select products, enter an address, leave, and return later; those intervals should not keep a database transaction open. Begin close to the point where the change must be applied, and end as soon as the decision has been stored.

~~~mermaid
flowchart LR
  H[HTTP or worker] --> U[PlaceOrder use case]
  U --> T[Transaction boundary]
  T --> O[Orders repository]
  T --> I[Inventory repository]
  T --> X[Outbox repository]
  T --> C[Local commit]
  C --> D[Dispatcher]
  D --> P[Payment API]
~~~

The use case decides that the three writes belong to one operation. The transaction adapter performs them on the same database transaction. The dispatcher sends the event only after commit. The transaction boundary is therefore visible in the use-case flow instead of being hidden inside one repository that commits work the caller assumed was atomic together.

## 3. Each layer has a different responsibility

A use case may be called from HTTP, a queue, a command-line tool, or a job. Each entry adapter maps its own input into a shared command; the use case checks business conditions and coordinates capabilities; repositories store or retrieve data according to contracts defined for the caller.

| Component | Decision or action it owns |
| --- | --- |
| HTTP handler / worker | Read its protocol, validate representation, call the use case, map the result to a response or ACK |
| Use case | Define the operation’s meaning, check business rules, and choose the group of changes that must be atomic |
| Repository port | Describe the storage capability the use case needs and the semantics of its result |
| Database adapter | Use SQL and a driver to implement the port inside the supplied transaction |
| Transaction runner | Begin a transaction, bind repositories to it, and commit or roll back based on the callback result |

This repository’s rule keeps models, entities, and DTOs as plain data. Validation, orchestration, and status transitions therefore live in a service or use case, not as methods on a model. A persistence adapter may still issue a conditional write to protect data under concurrency; the service interprets that result in business terms.

## 4. The repository contract belongs to its consumer

A useful interface answers a specific use-case question. <code>ReserveIfAvailable</code> says the call reserves stock only if the condition still holds. <code>InsertPending</code> says the use case creates an order in its initial state. <code>Append</code> records an intention to send an event; it does not claim that a broker received it.

The contract should describe what the caller is allowed to infer:

- If <code>ReserveIfAvailable</code> returns <code>true</code>, the stock change has been made in the current transaction.
- If it returns <code>false</code>, the reservation condition was not met; the caller can return the appropriate business result.
- If a method returns an error, the caller cannot infer whether it came from SQL, a connection, or a constraint; the adapter should preserve the cause so the upper layer can decide.
- A repository does not commit on its own. The use case or transaction boundary decides which transaction contains an operation.

Do not create a generic CRUD interface just because it “might be mockable later.” Declare a small capability in the package that uses it. If a use case needs to read the order, reserve stock, and record an event in one transaction, its contract may provide three repositories, but it must say that they share one transaction scope.

## 5. Atomicity is not every other guarantee

Atomicity answers what happens to the transaction’s write group: within that database transaction, either the changes commit or the transaction is rolled back according to the engine’s semantics. It does not say that concurrent transactions behave as if no contention existed.

ACID separates atomicity from isolation. Isolation describes observations among concurrent transactions; consistency refers to application invariants and database constraints that are actually declared; durability depends on the engine, configuration, and failure model. Seeing the word <code>transaction</code> is not proof that every race has been removed. The note on [ACID](/en/notes/database/acid/) explains the broader contract; [isolation and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/) follows concrete read/write schedules.

This example uses a conditional write for inventory. If an invariant depends on several rows or a set of records, the correct protection may require a constraint, lock, version check, or stronger isolation. The specific choices and anomalies depend on the database. Writing through several repositories in one transaction is necessary for atomicity, but does not by itself prove every concurrency invariant.

## 6. Make the transaction contract visible in the use case

One approach is to define a small interface in the application package. Its callback receives a unit of work containing repositories that can participate in one transaction. The adapter does not expose <code>*sql.Tx</code> to business code, but the <code>Within</code> call makes the shared boundary visible.

~~~go
package orderapp

import "context"

type OrderID string

type NewOrder struct {
    OperationID string
    CustomerID  string
    SKU         string
    Quantity    int64
}

type PaymentRequested struct {
    EventID string
    OrderID OrderID
}

type Orders interface {
    InsertPending(context.Context, NewOrder) (OrderID, error)
}

type Inventory interface {
    ReserveIfAvailable(context.Context, string, int64) (bool, error)
}

type Outbox interface {
    AppendPaymentRequested(context.Context, PaymentRequested) error
}

type OrderUnitOfWork interface {
    Orders() Orders
    Inventory() Inventory
    Outbox() Outbox
}

type TransactionRunner interface {
    Within(context.Context, func(context.Context, OrderUnitOfWork) error) error
}
~~~

This contract belongs to the use case. A concrete adapter can create repositories that wrap <code>*sql.Tx</code>, without leaking the driver, row types, or SQL statements into the application package. The ports-and-adapters note explains why the source dependency points from the adapter into the package that defines the port.

## 7. A unit of work must really use the same transaction

Passing an object named <code>OrderUnitOfWork</code> is not enough. Its <code>Orders()</code>, <code>Inventory()</code>, and <code>Outbox()</code> repositories must all send statements through the same active transaction. If a repository secretly retains <code>*sql.DB</code> and calls <code>DB.ExecContext</code>, that statement may use another connection and will not roll back with the rest.

The <code>Within</code> contract in this example is:

1. Begin one local database transaction.
2. Create a unit of work bound to that transaction.
3. Invoke the callback once with the context and unit of work.
4. If the callback returns an error, roll the transaction back and return the error.
5. If the callback returns nil, attempt commit; if commit reports an error, return the error and do not treat earlier results as proof that the data was saved.

Whether the callback can be invoked again must also be part of the contract. This version does not silently rerun it. If an adapter retries a serialization failure by calling the callback again, that callback must contain only database work that is safe to repeat; it must never charge a payment API, send email, or publish directly.

## 8. Follow one order and reservation

Suppose the database begins with five copies of <code>SKU-41</code>. Customer <code>C-7</code> orders three copies, and the operation has stable ID <code>order-op-17</code>. The order must be created, inventory must fall from five to two, and the outbox must receive one payment event.

The use case first validates input that does not need a connection: customer ID and SKU must be present, and quantity must be positive. A condition that depends on current state—such as “is there enough stock?”—must be protected as part of the database operation, rather than checked before the transaction and assumed to remain true.

## 9. The use case coordinates the steps inside one boundary

~~~go
package orderapp

import (
    "context"
    "errors"
    "fmt"
)

var (
    ErrInvalidOrder      = errors.New("invalid order")
    ErrInsufficientStock = errors.New("insufficient stock")
)

type PlaceOrderInput struct {
    OperationID string
    CustomerID  string
    SKU         string
    Quantity    int64
}

type PlaceOrder struct {
    tx TransactionRunner
}

func (uc *PlaceOrder) Execute(ctx context.Context, input PlaceOrderInput) (OrderID, error) {
    if input.OperationID == "" || input.CustomerID == "" ||
        input.SKU == "" || input.Quantity <= 0 {
        return "", ErrInvalidOrder
    }

    var orderID OrderID
    err := uc.tx.Within(ctx, func(txCtx context.Context, work OrderUnitOfWork) error {
        createdID, err := work.Orders().InsertPending(txCtx, NewOrder{
            OperationID: input.OperationID,
            CustomerID:  input.CustomerID,
            SKU:         input.SKU,
            Quantity:    input.Quantity,
        })
        if err != nil {
            return fmt.Errorf("insert pending order: %w", err)
        }

        reserved, err := work.Inventory().ReserveIfAvailable(
            txCtx, input.SKU, input.Quantity,
        )
        if err != nil {
            return fmt.Errorf("reserve stock: %w", err)
        }
        if !reserved {
            return ErrInsufficientStock
        }

        err = work.Outbox().AppendPaymentRequested(txCtx, PaymentRequested{
            EventID: input.OperationID + ":payment-requested",
            OrderID: createdID,
        })
        if err != nil {
            return fmt.Errorf("record payment intent: %w", err)
        }

        orderID = createdID
        return nil
    })
    if err != nil {
        return "", fmt.Errorf("place order: %w", err)
    }
    return orderID, nil
}
~~~

The use case chooses the order and meaning of the steps: create a pending order, reserve stock, then record payment intent. If any step returns an error, the transaction runner must roll back prior database changes. If the callback returns nil, the runner attempts to commit all three. The use case does not call <code>Commit</code> on each repository; doing so would leave the caller unable to tell which writes belong together.

The code uses one SKU to keep the invariant visible. If an order contains several lines, the application needs to define how duplicate SKUs are combined and in what order each SKU is reserved. A consistent lock order can reduce some deadlocks caused by transactions locking SKUs in opposite orders, but it cannot eliminate every deadlock. The database may still abort a transaction; retries need a bounded policy and must not repeat external side effects.

## 10. A repository protects a storage operation, not all business policy

The inventory adapter can issue a conditional update equivalent to:

~~~sql
UPDATE inventory
SET available = available - $1
WHERE sku = $2
  AND available >= $1;
~~~

The <code>$1</code>/<code>$2</code> placeholders are common in PostgreSQL; other drivers and dialects may use different syntax. The repository must use the chosen database’s mechanism to determine whether the condition held, then return <code>true</code> or <code>false</code>. This note does not treat the syntax as portable or as evidence about every engine’s isolation behavior.

A conditional write places the condition at the time of the update instead of relying on a read that may already be stale. The repository implements the storage capability according to its contract. The service/use case still decides whether <code>false</code> means rejecting the order, asking for a different quantity, or returning another business outcome.

Database constraints help too: a unique key protects declared uniqueness, a foreign key protects a declared relationship, and a check constraint protects a value range supported by the schema. These are guards at the storage boundary; they do not replace explaining the invariant and orchestration in the use case.

## 11. The transaction adapter binds repositories to the same <code>sql.Tx</code>

Go’s <code>database/sql</code> provides <code>*sql.DB</code> as a handle safe for multiple goroutines that manages a connection pool. Calling <code>BeginTx</code> returns a <code>*sql.Tx</code> tied to one connection; operations that belong to the group must use the <code>Tx</code> methods. The Go guide warns against mixing calls on <code>DB</code> outside the transaction with transaction calls because they may run outside the transaction and create inconsistent state.

The following is a fragment; imports and the repository-binder implementation are omitted to focus on passing the same <code>tx</code>:

~~~go
type SQLTransactionRunner struct {
    db *sql.DB
}

func (r *SQLTransactionRunner) Within(
    ctx context.Context,
    fn func(context.Context, OrderUnitOfWork) error,
) error {
    tx, err := r.db.BeginTx(ctx, nil)
    if err != nil {
        return fmt.Errorf("begin order transaction: %w", err)
    }
    defer tx.Rollback()

    work := newSQLOrderUnitOfWork(tx)
    if err := fn(ctx, work); err != nil {
        return err
    }
    if err := tx.Commit(); err != nil {
        return fmt.Errorf("commit order transaction: %w", err)
    }
    return nil
}
~~~

This is an adapter sketch to show the binding; rollback error handling, isolation options, and connection lifecycle are covered in more depth in the next <code>database/sql</code> note. Every repository in <code>newSQLOrderUnitOfWork(tx)</code> must use the supplied <code>tx</code>. Do not create another repository from <code>*sql.DB</code> inside and issue a query outside the transaction.

According to the Go 1.27.3 API, the context passed to <code>BeginTx</code> remains in use until the transaction ends; if it is canceled, <code>database/sql</code> rolls the transaction back and <code>Commit</code> returns an error. The driver still affects query-cancellation behavior. If a non-default isolation level is requested but the driver does not support it, <code>BeginTx</code> may return an error. A transaction runner should not pretend every driver has the same mode.

## 12. Change one condition: only two copies remain

Keep the customer, SKU, operation ID, and request the same; change only initial stock from five to two. When the callback reaches <code>ReserveIfAvailable</code> with quantity three, the conditional write cannot reserve the stock. The repository returns <code>false</code>, the use case returns <code>ErrInsufficientStock</code>, and the transaction runner rolls back.

Under the contract we stated, the durable outcome is:

| Data | Before | After reservation fails |
| --- | --- | --- |
| <code>SKU-41</code> stock | 2 | 2 |
| Order <code>order-op-17</code> | Absent | Absent |
| <code>PaymentRequested</code> outbox event | Absent | Absent |
| Use-case result | Not run | Insufficient-stock error |

If the runner rolls back only the inventory repository while another repository writes through <code>*sql.DB</code>, this table no longer follows: the order might remain outside the transaction. “Repositories share one unit of work” must be enforced by the adapter, not just appear in an interface name.

## 13. A callback error and a commit error tell us different things

If order insert, stock reservation, or outbox insert returns an error before commit is called, the transaction runner can request rollback. Under the stated engine contract, those writes should not be treated as committed. If the <code>Commit</code> call itself reports an error, the application knows that the call failed but should not use earlier results as proof that the data was definitely not saved.

The Go <code>database/sql</code> guide says to discard results from queries or executions on a transaction when <code>Commit</code> returns an error. A connection failure around commit can leave the client unsure of the server’s final decision. The note on [transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/) covers this uncertainty in depth. At the use-case layer, returning an error does not mean the caller can safely submit the operation again under a new ID.

The example uses a stable <code>OperationID</code> to support a suitable unique key and lookup of the prior result when the caller repeats the same operation. That helps only if the adapter and schema actually store the operation-to-result relationship and the API defines replay behavior. An ID string in a struct does not create idempotency by itself.

## 14. Why not call the payment API inside the transaction?

Suppose the use case holds a transaction open and calls <code>ChargeCard</code>. If the payment service accepts the charge but the client times out before receiving a response, the use case does not know whether the charge was created. Rolling back the database affects only the local database; it does not send an undo command to the payment service.

Keeping a transaction open while waiting on the network also increases the time that a connection, lock, or snapshot is held. A slow request makes other transactions wait or increases contention. If the payment service is down, database resources remain occupied during the outage. We still have not achieved atomicity across both systems.

| Order | Possible failure | Remaining state |
| --- | --- | --- |
| Call payment, then roll back the DB | Payment was charged but no order exists in the DB | Money was taken, order absent |
| Commit the DB, then call payment | Order was saved but payment is unknown or failed | Order and payment disagree |
| Call payment while holding a DB transaction | Timeout or lost response | Payment outcome unknown; only local DB work can roll back |

We need a workflow with state and reconciliation, not a longer local transaction.

## 15. An outbox commits the send intent with the data

In this example, the use case writes an event intent to an outbox table in the same transaction as the order and inventory changes. After commit, a dispatcher reads pending rows and calls the payment service. If the process stops before the call, the outbox row remains for a later attempt.

Two outcomes must stay distinct:

1. The database transaction can ensure that the order, stock, and event intent are committed or rolled back together in that database.
2. It does not prove that the payment API received or charged anything. The dispatcher communicates across a different boundary and must handle timeouts, retries, and duplicates.

If the dispatcher calls payment successfully and dies before marking the outbox row as sent, the next run may send it again. The payment command therefore needs a stable operation ID, and the consumer needs a suitable idempotency contract. The note on [partial success and transaction boundaries in tests](/en/notes/go/testing-errors-partial-success-and-transactions/) shows the difference between a saved event intent and an event received by a broker.

## 16. An outbox does not make every side effect exactly once

“Exactly once” needs a named object and boundary. A consumer can record a message ID and change its own data in the same transaction. When the message is delivered again, a unique constraint or inbox record can let it discard the duplicate. That is effective duplicate handling in one particular data store, not proof that email, a payment, SMS, or every downstream effect happened once.

If a consumer records the message as processed and then calls an external service, a crash between those steps creates another failure window. If it calls the external service first, a redelivered message may repeat the effect. Each boundary needs its own operation ID, lookup capability, and retry/reconciliation policy. DDIA Chapter 8 distinguishes exactly-once within transactional message processing from transactions across different systems; the Messaging notes go further.
## 17. A saga is a series of local transactions with compensating steps

When a workflow spans a store database and a payment service, each participant typically commits its own data. A saga describes local steps and compensating actions when a later step does not succeed: create the order and reserve stock, request payment, then confirm the order; if payment is declined, release stock and mark the order rejected.

A compensation does not erase history. A captured payment may require a new refund transaction; that refund can fail or take time. The workflow therefore needs intermediate states, operation IDs, timeouts, retries, completion conditions, and a way to investigate. Compensation is a new business rule intended to move the system to an acceptable state; it does not promise to restore the exact bytes that existed before.

## 18. One database transaction is not a distributed transaction

The <code>sql.Tx</code> in this example controls a transaction for one database connection/engine through its driver. Calling two repositories does not turn two independent databases into one transaction. If data lives in two separate databases, each can commit at a different time and leave a partial result.

Distributed transaction protocols such as two-phase commit exist when all participants actually join the protocol. They need a coordinator, a log, prepare/commit decisions, and operational handling when a participant becomes unreachable. An ordinary HTTP API does not participate simply because the application calls it before <code>Commit</code>. Details of 2PC and distributed transactions belong in [distributed transaction protocols](/en/notes/database/distributed-transaction-protocols/) and [distributed transactions and consensus](/en/notes/database/distributed-transactions-and-consensus/).

## 19. A transaction boundary does not replace isolation policy

Suppose two requests read “one seat remains” and then each insert a booking in a different row. Both transactions may commit while violating the invariant “only one person gets the last seat” if the isolation and write mechanism do not detect the conflict. Atomicity guarantees each transaction’s write group; it does not necessarily prevent write skew.

Start by stating the invariant in a clear sentence, finding all data it depends on, and then selecting a database mechanism: a constraint, conditional write, lock, or appropriate isolation. Do not choose an isolation level by a generic name such as <code>RepeatableRead</code>; semantics differ across database systems. The Database note on anomalies has engine-specific timelines and implementations.

## 20. A long transaction has operational costs

A transaction may hold a connection, locks, or data versions needed for its snapshot while it stays open. Placing an HTTP call, waiting for a user, encoding a large file, or doing slow computation inside the callback extends resource usage without increasing atomicity.

Prepare independent data before starting the transaction; keep only the steps needed to protect the invariant inside it; finish as soon as the decision is ready to commit or roll back. But do not move a condition that depends on changeable data outside the transaction and assume it is still true. The next W095 note on <code>database/sql</code> will trace connection pools, <code>Rows</code>, context, and <code>Tx</code> lifecycle in more detail.

## 21. How to read a repository contract

Before adding a repository method, try to answer these questions:

- Which **storage capability** does the caller need to finish this use case?
- Which condition must be checked in the write itself to avoid acting on stale data?
- What may the use case infer from <code>false</code>, <code>ErrNotFound</code>, or a conflict?
- Does this method need to share a transaction with another repository?
- Can the adapter implement that contract with the chosen database and driver?
- Does a retry repeat this method or the entire use case, and are there external side effects?
- If commit returns an error, which operation ID can the system use to look up or reconcile the result?

The answers make the contract precise and keep a repository from becoming a vague CRUD layer. If a use case needs one transaction but its interface cannot express that group of operations, the transaction boundary is hidden in the wrong place.

## 22. Self-check: does wrapping an API call in a transaction make two systems atomic?

A use case opens a database transaction, calls a payment API, and then commits. The payment service may have accepted the request, but its response is lost and the client times out; the database then reports a commit error. Can we conclude that the payment was rolled back?

**Explanation:** No. The database transaction has authority only over operations in that database transaction. The timeout leaves the client unsure of the payment result; the commit error does not prove that payment was canceled. Use a stable operation ID for lookup or payment-side idempotency; use a local transaction to record data and an outbox intent; process payment results through a stateful workflow. If multiple participants support a distributed transaction protocol, that is a different design from placing an HTTP call inside a callback.

## References
To follow an event after commit, read [Dual writes and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) for the relay and crash windows; continue with [Kafka producer retries and idempotence](/en/notes/messaging/kafka-producer-errors-retries-and-idempotence/), [consumer inboxes and side effects](/en/notes/messaging/consumer-idempotency-inbox-and-side-effects/), and then [projections and read consistency](/en/notes/system-design/cqrs-projections-and-query-consistency/). Each note uses a separate example. As you connect the stages, ask which ID identifies the attempt, what state is durable, which order is preserved, and which effect a retry could repeat.


- *Designing Data-Intensive Applications*, 2nd ed., Chapter 8, PDF pp. 301–368: transactions, multi-object operations, isolation/anomalies, serializability, distributed transactions, and exactly-once message processing. Specialist details are routed to the corresponding Database and Messaging notes.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): use <code>sql.Tx</code> for operations inside a transaction; do not mix outside <code>DB</code> calls with the transaction; interpret commit errors.
- [Package <code>database/sql</code>, Go 1.27.3](https://pkg.go.dev/database/sql@go1.27.3): the <code>DB</code> pool, <code>BeginTx</code>, context, and transaction-bound connection.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): place an interface at the consuming side when a contract is needed.
- [ACID](/en/notes/database/acid/), [isolation and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/), [transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/), and [errors and partial success](/en/notes/go/testing-errors-partial-success-and-transactions/).
