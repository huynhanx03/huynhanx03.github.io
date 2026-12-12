---
title: "Data Models and Where Business Rules Belong"
category: "Go"
tags: ["golang", "models", "services", "validation", "state-transitions"]
description: "Separate data from business decisions in Go: follow a request through validation, invariants, transactions, and state changes without hiding rules in models, mappers, or repositories."
updated: 2026-11-28
translationKey: "go/plain-models-and-service-rules"
---

An order is `pending`, a customer wants to confirm it, and the warehouse has enough stock. If the request arrives over HTTP, we could check everything in the handler. But a worker may need to confirm an order tomorrow. If it calls the service through a different path, handler-only checks no longer protect the rule. We need one place every entry point must pass through before the data changes.

This note follows one confirmation request from its payload through stock reservation and the order-state change. The focus is keeping models, entities, and DTOs as plain data while validation flows, invariants, and state transitions belong to a service or use case under this repository’s conventions. The examples are illustrations based on the stated assumptions; they have not been run. You should know [how structs store data](/en/notes/go/structs/), [functions and errors](/en/notes/go/functions/), [how interfaces express dependencies](/en/notes/go/interfaces/), and [how packages depend on each other](/en/notes/go/packages-cohesion-and-dependencies/).

## Data describes; the service decides what may happen

A struct such as `Order` can store an order ID, status, product ID, and quantity. Those fields describe data; they do not answer “may this order be confirmed?” The answer depends on rules such as the current state, whether the quantity is valid, and whether stock remains. In this system, the code that checks those conditions belongs in a service or use case, not in an `Order` method.

That is this repository’s architectural convention, not a limitation of Go. Go lets us declare methods on types owned by a package. *Clean Code*, Chapter 12, describes two contrasting arrangements: objects hide data and expose behavior; data structures expose data for external functions to process. Each makes a different direction of change easier:

| Arrangement | Easier to add | More costly to add |
| --- | --- | --- |
| Objects that keep state private and expose behavior | New data types that existing behaviors can call through a shared contract | A new behavior that must be added to related objects |
| Data structures with procedures or services outside them | A new behavior applied to existing data | A new data type when procedures branch on the types they already know |

Neither arrangement wins in every system. Ask which kind of change is more common: new data types or new rules applied to existing data? The book uses geometry: adding a new shape to a design with several `switch` statements means updating the relevant branches; adding a new calculation to a centralized procedure may mean adding one function without changing the structures. An object-oriented design reverses that cost. This is a way to reason about likely change, not an order to replace every `switch` with an interface.

*Clean Code* calls this data/object anti-symmetry: object-oriented designs tend to make new data types easier to add, while procedural designs tend to make new functions easier. Mixing both without choosing a boundary can create a **hybrid**: callers can edit exposed fields directly while methods silently assume state always passed through a particular workflow. Callers can bypass invariants, and readers cannot tell which contract is real. Here, data-only structs are intentional; the service expresses the workflow.

**Data abstraction** also means more than hiding fields and adding a corresponding getter. A useful abstraction tells callers what they can do without making them depend on how data is stored. In this architecture, a use-case contract such as `ConfirmOrder` expresses that capability; the model holds data, and the service enforces its rules.

In this notes collection and codebase, models, entities, and DTOs contain fields, tags, and genuinely trivial accessors. Business rules, validation flows, calculations, state transitions, and calls to other services belong in the service, use-case, or handler layer. We therefore use data structures with a use case that has a clear responsibility. That does not mean putting every rule in one enormous `OrderService`: each use case coordinates a business flow, and we can separate functions or service collaborators when a policy has a distinct reason to change. Do not move a decision into a method merely because that method would mutate the struct’s fields.

## A request, an application model, and a database row need not share one type

An incoming JSON request is a contract with a client; an application model holds the data a use case needs; a database row reflects a storage schema. Their shapes may match at first, but their purposes differ.

For example, a request may need only `order_id`; the application model also needs `status`, `sku`, and `quantity`; the database may store `version` to detect a concurrent update. A DTO represents a payload, while a model holds data for an application flow. A mapper can rename fields, parse a representation, and move data between types. But if it silently changes a missing quantity to `1`, changes `pending` to `confirmed`, or drops an invalid row, it has made a behavior decision instead of merely translating data.

This connects to *Clean Code*’s distinction between DTOs and objects. DTOs are useful structures for messages and database reads. An ORM does not make a relational schema and an application model the same concept; it translates stored data into a form a program uses. Reusing one struct for an API, database, and internal logic can be reasonable when their contracts truly coincide. When they change for different reasons, separate types help a schema change from silently changing public JSON.

For example, an API may send `lineItems` nested in JSON, while the database stores each line in an `order_line_items` table with an `order_id` foreign key. A mapper assembles those rows into an application model; this is a translation between representations, not evidence that the table, aggregate, and DTO must share one shape. Storing an order across several rows also does not mean each row may be changed independently of the order’s rules.

### DTOs and ORMs move data across boundaries

*Clean Code* calls a typical data structure a context, class, or struct with public fields and no functions; a DTO is a useful example for sending messages, reading a database, or parsing socket data. It may be the first stage in a series of translations: raw database data is parsed, renamed, or assembled before becoming the form the application uses. A DTO does not need business behavior merely to “look object-oriented.”

The chapter’s JavaBean keeps fields private but exposes each through a getter and setter. The author calls this quasi-encapsulation: if methods only mirror fields and add no policy or representation boundary, they do not provide a more useful boundary than public fields. In Go, a DTO commonly has fields for `encoding/json`, a driver, or a mapper to read and write; that is the type’s purpose. Keep an accessor when it provides a real contract, not merely to imitate a bean.

The chapter recounts that in the late 1980s, as OOP grew more popular, the difference between objects with public behavior/private data and relations with public data/no behavior became clear. Programmers tried to merge the ideas and experimented with object-oriented databases, but in the author’s account those did not solve the problem; they eventually returned to ORMs. This is the chapter’s history of the debate, not a claim that every object database fails in every context. An ORM queries tables, unpacks rows, and assembles data into a form convenient for a program. That helps with translation and querying, but does not make a relational schema and an application model the same model, nor does it decide business invariants or behavior. Martin states strongly that an ORM loads data structures rather than creating objects. Read this as the chapter’s conceptual distinction—an ORM maps data while the application chooses its behavior boundary—not as a claim that every ORM in every language can only read and write fields.

Therefore, using one type for `OrderRow`, a request DTO, and an application model makes sense only when their contracts and reasons to change genuinely coincide. Separate them when the schema, public payload, and business flow must evolve independently; the mapper changes representation, while the use case or service chooses defaults and state transitions. The same principle lets a repository use ORM/SQL conveniently while keeping models plain data under the current coding rule.

Go does not require a getter and setter for every field. *100 Go Mistakes*, mistake #4, notes that a method can be valuable when it adds useful behavior such as hiding a representation, returning a computed value, or preserving an API; wrapping a field with `GetX` and `SetX` without creating a meaningful contract adds another step for readers. The author suggests names such as `Balance()` rather than `GetBalance()`. Under your current repository convention, a model keeps fields and simple accessors; a `SetStatus` method must not secretly confirm an order, check stock, or call a repository. Struct tags are metadata for libraries; by themselves, they do not validate data.

## Put each validation at the right step in the flow

The word “validation” often hides three different questions: can we parse the payload, is the request allowed by business rules, and is the stored state still the state we checked?

| Step | Example | Primary responsibility |
| --- | --- | --- |
| Input contract | Malformed JSON, missing `order_id`, wrong field type | The handler or adapter turns protocol errors into an appropriate response |
| Business rules | The order is no longer `pending`, quantity is not positive, or stock is unavailable | The service or use case decides whether the action is allowed |
| Write correctness | Another request changed the version; two orders compete for the last unit | The repository or transaction uses a conditional write, version, or suitable lock; the service handles the conflict result |

A handler can check protocol conditions before calling the use case, but that does not replace an invariant. An HTTP handler, command handler, and worker should all call the same `ConfirmOrder` use case so every entry point encounters the same business rules. If a worker changes state by calling the repository directly, it has bypassed the invariant.

A constructor is not a shortcut for hiding validation. In this repository’s style, a model constructor should only assemble data when that makes use clearer; it should not check business rules or change state. The service decides whether the data qualifies, and the struct holds the result of that decision. Database constraints remain useful as a final guard, but they do not replace a meaningful business error the use case needs to return.

## Follow one order confirmation from beginning to end

Suppose `O-42` is `pending`, has one line for `SKU-7` with quantity `2`, the warehouse has `5` units, and the order version is `9`. A valid request asks to confirm it. We will use a relational database inside one service and a local transaction to update stock and order status. This is an assumption for the example, not a claim that every system should store both kinds of data in the same transaction.

The model only describes data:

```go
type OrderStatus string

const (
    OrderPending   OrderStatus = "pending"
    OrderConfirmed OrderStatus = "confirmed"
)

type Order struct {
    ID       string
    Status   OrderStatus
    SKU      string
    Quantity int
    Version  int64
}

type ConfirmOrderInput struct {
    OrderID string
}
```

`Order` has no `Confirm`, `Validate`, or `SetStatus` method. `Version` is also just data for a repository to compare when writing; it does not protect the update by itself. The use case owns the policy. Below are the contracts and service flow; repository and transaction-runner implementations are omitted:

```go
package confirmation

import (
    "context"
    "errors"
)

var (
    ErrInvalidOrderID     = errors.New("invalid order id")
    ErrOrderNotFound      = errors.New("order not found")
    ErrInvalidTransition  = errors.New("order cannot be confirmed from this state")
    ErrInvalidQuantity    = errors.New("order quantity must be positive")
    ErrInsufficientStock  = errors.New("insufficient stock")
    ErrConcurrentChange   = errors.New("order changed concurrently")
)

type OrderRepository interface {
    FindByID(context.Context, string) (Order, bool, error)
    SaveIfVersion(context.Context, Order, int64) (bool, error)
}

type StockRepository interface {
    HoldIfAvailable(context.Context, string, int) (bool, error)
}

type TxRepositories interface {
    Orders() OrderRepository
    Stock() StockRepository
}

type TransactionRunner interface {
    Within(context.Context, func(context.Context, TxRepositories) error) error
}

type Service struct {
    tx TransactionRunner
}

func NewService(tx TransactionRunner) *Service {
    return &Service{tx: tx}
}

func (s *Service) ConfirmOrder(ctx context.Context, input ConfirmOrderInput) error {
    if input.OrderID == "" {
        return ErrInvalidOrderID
    }

    return s.tx.Within(ctx, func(ctx context.Context, repos TxRepositories) error {
        order, found, err := repos.Orders().FindByID(ctx, input.OrderID)
        if err != nil {
            return err
        }
        if !found {
            return ErrOrderNotFound
        }
        if order.Status != OrderPending {
            return ErrInvalidTransition
        }
        if order.Quantity <= 0 {
            return ErrInvalidQuantity
        }

        held, err := repos.Stock().HoldIfAvailable(ctx, order.SKU, order.Quantity)
        if err != nil {
            return err
        }
        if !held {
            return ErrInsufficientStock
        }

        expectedVersion := order.Version
        order.Status = OrderConfirmed
        saved, err := repos.Orders().SaveIfVersion(ctx, order, expectedVersion)
        if err != nil {
            return err
        }
        if !saved {
            return ErrConcurrentChange
        }
        return nil
    })
}
```

The order is explicit: the service loads it; checks that it is still `pending`; checks the quantity; asks the warehouse to hold the requested SKU; then changes the status and saves against the version it read. `TransactionRunner.Within` in this example promises that every repository call in the callback uses the same local transaction: an error rolls it back; success attempts to commit it. A real implementation must route every query in the callback through that transaction, not accidentally use a `*sql.DB` outside it. `database/sql` requires a `Tx` to end with `Commit` or `Rollback`; the default isolation level depends on the driver.

The stock repository should perform an operation like “decrease stock only if the current quantity is still sufficient” in one statement or an equivalent atomic mechanism. If it reads `available = 5` and later writes `available = 3` in separate steps, another request may read the same `5` and sell the last units too. The `HoldIfAvailable` contract returns `false` if its write condition no longer holds; the service maps that result to `ErrInsufficientStock`. Similarly, `SaveIfVersion` returns `false` if the version has changed, and the service returns `ErrConcurrentChange`. The repository performs a conditional write; the service decides what that result means to the business. The repository does not move the order to `confirmed` on its own.

In a real repository, `SaveIfVersion` must check the version in the update statement itself, for example `UPDATE ... WHERE id = ? AND version = ?`, then increment the version when one row is updated. Reading a version in the service and writing unconditionally would reopen the race between the check and the save. The `bool` contract only says whether exactly one row was updated; the SQL belongs in the adapter.

With the starting data, the stock hold succeeds, stock falls to `3`, the order changes from `pending` to `confirmed`, and the transaction commits. If saving the order fails because its version is no longer `9`, the transaction returns an error; under the same-transaction assumption, the stock hold also rolls back. If an error occurs during commit or the client loses its connection at exactly that moment, the actual state may need to be reconciled before retrying; do not assume every error proves that the database definitely did not commit.

## Change one condition to test the invariant

Keep `O-42` the same, but change available stock from `5` to `1`. The service can still load the order and see `pending`, but `HoldIfAvailable` cannot hold `2` units. The callback returns `ErrInsufficientStock`; the transaction rolls back; the order remains `pending`, stock remains `1`, and the handler can map the error to an appropriate response. The local transaction does not leave a result in which “the order was confirmed but stock was not held.”

If the order was already `confirmed` before a new request arrived, the service returns `ErrInvalidTransition` immediately after loading it and before calling the stock repository. Another API contract might treat a repeated confirmation as success to provide idempotency; that decision must be stated explicitly, not guessed by a model or mapper.

Two competing requests show why a check based on one read is not enough. Suppose `O-42` and `O-43` each need one `SKU-7`, and only one unit remains. Both requests could read `1`. If the stock repository uses one conditional update where `available >= 1`, the database allows only one update to decrease stock; the other request finds no matching stock and does not confirm its order. The exact SQL, locking, and isolation behavior depend on the database and driver. The important point is that a decision affected by concurrent writes must be rechecked at an atomic write boundary rather than trusting a snapshot that may have gone stale.

That is also why the service must carry context and errors through the transaction. `database/sql.BeginTx` uses its context until commit or rollback; canceling the context causes the package to roll back the transaction and makes `Commit` return an error. That is the Go library contract. Whether to present that as a timeout, retry it, or treat the outcome as unknown depends on the application’s database and API contract.

## An aggregate is a consistency boundary, not a required place for methods

In DDD, an **aggregate** is a group of entities and value objects with an explicit boundary, treated as one consistency unit; the **aggregate root** is the entity at the group’s entry point. It defines which data shares an invariant and which operations must be controlled together. An aggregate is a modeling and consistency boundary; by itself, it is not a service, a table, or a database transaction guarantee.

*Microservices Patterns* gives three operational rules:

| Rule | Meaning when updating |
| --- | --- |
| **Only the root is referenced from outside** | A service loads the aggregate through a repository; changes go through the root so the invariant scope is not bypassed. Under this repository’s Go convention, the use case or service enforces that boundary while the root struct remains plain data. |
| **Other aggregates are linked by identity** | `Order` stores `consumerId` and `restaurantId` rather than object references to `Consumer` or `Restaurant`. This makes ownership explicit and prevents object graphs from crossing service boundaries. |
| **One transaction creates or updates one aggregate** | If a change spans several aggregates, split it into coordinated local transactions; a Saga can update one aggregate at each step. A feature-rich relational database may allow multiple aggregates to be updated in one transaction inside one service, but that is a choice with costs, not a default guarantee. |

Figure 5.5 shows an Order aggregate with the `Order` root, `OrderLineItem` values, and value objects such as address and payment information. In business terms, load/update/delete apply to the aggregate as a unit; the root can be protected by a version or database lock to preserve its invariants. That does not require rewriting every row: the database may update only rows for changed objects, provided no write bypasses the boundary and concurrency control still protects the rule.

The book’s example shows how a fuzzy boundary can break an order-wide invariant. Sam and Mary both read an initial order total `T` and a minimum `M`. Sam reduces one line by `X`, while Mary reduces another by `Y`. Each sees that their own change leaves at least `M` (`T − X ≥ M` and `T − Y ≥ M`), but if both writes succeed the combined total can fall below the minimum (`T − X − Y < M`). Because each person changes a different line, an optimistic lock on each individual line does not detect a conflict; p.183 starts the scenario and p.184 completes the two writes and their outcome. An aggregate makes clear that the invariant and check scope belong to the whole order. The database may still write only the rows that changed, but the decision must pass through the root and concurrency control must protect the right invariant.

DDD building blocks name different responsibilities inside a domain model:

| Role | How to recognize it |
| --- | --- |
| **Entity** | Has persistent identity. Two objects with the same attributes are still different entities when their identities differ; `Order.ID` is an example. |
| **Value object** | Is understood through its constituent values. Two objects with equal values can be used interchangeably; `Money(currency, amount)` is an example. |
| **Factory** | Groups object-creation logic when constructing it directly becomes complicated, or hides the concrete type being created. |
| **Repository** | Provides access to persisted entities while hiding the database access mechanism. |
| **Service** | Implements business behavior that does not naturally belong to an entity or value object. |

In the book, `OrderService` is also the coordinating entry point for an operation: it loads a domain object and invokes the relevant behavior. Do not confuse this role with **Service** in the tactical-pattern list: that term means a domain rule with no natural owner among entities or value objects. Under this repository’s convention, the use case or service coordinates the request and owns business decisions; model structs remain data-only. A factory is not a reason to move validation into a constructor.

In the book’s Order model, the root contains line items and value objects such as delivery and payment information and the order minimum; Consumer and Restaurant are separate aggregates, so an order stores `consumerId` and `restaurantId` rather than pointers to their objects. The point is not to copy the JPA classes as written, but to make clear what belongs to one order, what can only change through its boundary, and what belongs to another service.

The book uses `Order` to show why an aggregate needs a state machine rather than just an enum. An operation that spans several services can first move an order into a pending state, so a competing request knows another process is deciding its outcome, and only then record the result:

| Operation | Starting state | Pending state | Successful result | If coordination is rejected |
| --- | --- | --- | --- | --- |
| Create an order | No order yet | `APPROVAL_PENDING` | `APPROVED` | `REJECTED` |
| Revise an approved order | `APPROVED` | `REVISION_PENDING` | `APPROVED` with revised data | Return to `APPROVED` with the previous data |
| Cancel an approved order | `APPROVED` | `CANCEL_PENDING` | `CANCELLED` | Return to `APPROVED` |

The book’s `*_PENDING` states act as a **semantic lock**: they record that a saga is deciding the outcome, so a new operation cannot pretend the order is still in its previous stable state. This differs from the local stock-confirmation example, where all changes fit in one short database transaction. With a saga, a response from another service may arrive later; the state machine needs to make the prior state, pending state, final result, and failure path explicit. Saga coordination, retries, and recovery belong in the workflow notes.

In the book, methods on the aggregate root check a transition and update state, while `OrderService` is the shared entry point used by the REST API, command handlers, and event consumers; the service also loads data, starts sagas, and coordinates repositories and publishers. That is a behavior-rich domain model. This repository’s rule forbids business methods on models, so we preserve the meaning of the state machine but put transition checks and state updates in the service or use case. Adapters send requests to the shared use case; they do not choose separate state-machine branches.

Applied to Go under this repository’s convention, an aggregate root can still be a plain data struct. The rule “go through the root” becomes a rule about the call flow: an adapter sends the request to a service or use case; the service loads the data it needs, checks state and invariants, then asks a repository to save. External code does not directly modify a child row in the database while bypassing the service. Links between aggregates commonly keep IDs instead of cross-referencing object graphs; that makes ownership and update scope easier to see.

Figure 5.9 puts the Order Service pieces together: an inbound adapter calls `OrderService`; the service uses a repository to load or save aggregates; a domain service handles a rule that does not naturally belong to one aggregate; and a Saga coordinates changes across several steps. A request that affects one aggregate can use a local transaction. If it must change data in another service, do not assume that one repository or aggregate can open a transaction across databases.

The example deliberately keeps both `Order` and stock in one local transaction so we can see a stock failure roll back with the status update. If we treat orders and products as separate aggregates, that choice goes further than the book’s one-aggregate-per-transaction recommendation for microservices. *Microservices Patterns* also acknowledges that a feature-rich RDBMS transaction can update multiple aggregates in one service, but it is a trade-off: competing requests may lock more data and make the two parts harder to split or scale independently. If stock belongs to another service or database, a local transaction cannot cover both; the `pending` then confirm/reject flow needs a saga or separate reservation process. Saga mechanics and recovery belong in the corresponding system-design notes.

Aggregate size also has two sides. Putting more data in one aggregate lets one invariant be updated atomically, but operations on the same root can compete with each other. Splitting it can improve parallelism, but if a rule requires both parts to remain synchronized, we need a different transaction or coordination process. The book illustrates folding several Orders into a Consumer aggregate: a transaction can then update the Consumer and its orders together, but two updates to different orders for the same Consumer are serialized, and order logic must live in the same service as the Consumer. Do not create one aggregate per struct; identify the data that must remain consistent together and the entry point allowed to change it.

In DDD, a **domain event** is a fact about a significant change that has already happened to an aggregate. Names often use the past tense, such as `OrderCreated`, `OrderCancelled`, or `OrderShipped`; an event records an outcome, while a command such as `ConfirmOrder` requests an action that may be accepted or rejected. The event should carry enough meaning for a receiver to understand what happened. Metadata may include an `eventId`, the time it occurred, and the actor; an envelope may carry the aggregate type and ID rather than repeating those values in every event. See [Messages, commands, and events](/en/notes/messaging/messages-commands-events-and-contracts/) and [Event contracts, schemas, and meaning](/en/notes/messaging/event-contracts-schemas-and-meaning/) for the distinction between payload, envelope, and contract.

The book lists several reasons other parties may observe an aggregate change: coordinate a Saga through choreography, update a replica or projection, trigger a business step through a webhook or broker, update a user interface, send a notification, monitor the system, or analyze behavior. For example, `OrderConfirmed` can let another component know the order was confirmed; it does not command that consumer to perform one specific action. Create an event only when the business fact has been recorded according to the process that owns it.

An event is also plain data; the use case or service decides when to create the fact. In the Chapter 5 Java example, an aggregate operation can return an event to the service, which then calls a publisher; another variant has the aggregate root record events in a list. Under this repository’s convention, we keep only that responsibility boundary: the use case/service checks the transition and creates a plain event struct after the business operation succeeds; the model does not call a broker. Sending a message before commit can announce a state change that later rolls back; sending after commit can lose the message if the process stops between the two operations. An outbox closes that gap by writing the fact in the same transaction as the state and having a relay publish it after commit; see [outbox and publication boundaries](/en/notes/system-design/dual-writes-outbox-and-publication-boundaries/) for the mechanism. Page 192 adds the event-enrichment trade-off: consumers need fewer queries when an event carries useful details, but the contract can become less stable. Event storming belongs in the business-language and bounded-context note; detailed contract, consumer, and publication mechanics stay in the messaging notes.

## Transaction script and domain model are not a pass/fail test

Before choosing how to organize the internals, identify where a request crosses the service boundary. Figure 5.1 puts business logic at the core: the REST API and `OrderCommandHandlers` are **inbound adapters** that receive requests and call the logic; the database adapter and domain-event publisher are **outbound adapters** that the logic calls to persist data or publish events. HTTP handlers and workers can therefore be different entry points into the same business flow. An adapter translates a protocol; it should not invent a separate set of invariants.

The chapter compares two ways to arrange behavior and state:

| Organization | Where does behavior live? | When does it fit, and what should you watch for? |
| --- | --- | --- |
| **Transaction Script** | Each request or operation has a method that handles its business flow; a service class holds methods such as `createOrder`, `reviseOrder`, and `cancelOrder`, while the DAO and `Order` mostly store or access data. | Direct and easy to follow when rules are simple. As rules grow, methods can become large or repeat logic around data classes with little behavior. |
| **Domain Model** | Small objects that correspond to domain concepts hold state and most of the behavior related to it; a service usually loads a persisted object and delegates work to it. | Useful for complex rules: responsibilities are easier to read, classes can be tested independently, and suitable patterns can extend the design. It requires deliberate modeling; an object-oriented language does not create a good domain model by itself. |

In Figure 5.2, `OrderService` contains request-oriented logic, while `OrderDao` and `Order` sit on the state/access side. Figure 5.3 moves most behavior into domain objects: `OrderService` becomes thinner, `Order` holds state and operations such as `revise()` and `cancel()`, and the state is hidden behind methods. A transaction script is not a bad choice when the business rules are genuinely simple; the book warns that it becomes harder to maintain as logic grows. Conversely, a domain model is unnecessary for a flow with only a few straightforward rules.

Microservices add two constraints to consider together: an object graph cannot keep references across service boundaries, and an ACID transaction only covers data in its own service/database. The chapter introduces Aggregates as a way to structure a model so each transaction creates or updates one aggregate; when the business flow must coordinate multiple services, that boundary still requires a Saga as described in [Sagas and compensation](/en/notes/system-design/sagas-compensation-and-business-invariants/).

*Microservices Patterns* uses Kitchen Service as a relatively straightforward transaction-script example: a command handler calls `KitchenService`, which loads a Ticket, handles the operation, and returns success or failure. A domain model combines state and behavior in objects; in the more complex Order example, the service coordinates aggregates, repositories, events, and sagas. The author suggests considering a domain model when business rules are complex, but that is an option in the book, not a Go requirement.

Figure 5.11 makes the adapters around Kitchen Service explicit: the REST API, an asynchronous command handler for Saga requests, and an event consumer are three inbound paths; a database adapter accesses the Ticket/Restaurant repositories, while a domain-event publishing adapter sends events outward. All three inbound adapters enter through `KitchenService`, so protocol-specific paths do not duplicate the rule. Under this repository’s Go convention, the service/use case owns business decisions and the model remains plain data.

`Ticket` is an aggregate for the restaurant’s view of an order: it represents what the kitchen must prepare for courier pickup, not a copy of the whole `Order`. Listing 5.10 shows a Ticket holding its ID, state, `restaurantId`, items to prepare, estimated ready time, and timestamps for acceptance, preparation, and pickup. `restaurantId` is a key reference rather than a `Restaurant` object; consumer, payment, and delivery data do not belong in Ticket. This illustrates service ownership and ID references between aggregates.

Kitchen Service’s Ticket is a concrete example of a short state machine inside one service. The `Ticket.create` factory creates a Ticket and returns a `TicketCreatedEvent`. `preparing()` is valid only after the restaurant has accepted the order, while `cancel()` is allowed only before preparation begins:

| Command | Allowed state | New state | Related data/event |
| --- | --- | --- | --- |
| Create Ticket | None yet | `CREATED` | Factory returns the Ticket and `TicketCreatedEvent` |
| Restaurant accepts order | `CREATED` | `ACCEPTED` | Record the estimated ready time |
| Start preparation | `ACCEPTED` | `PREPARING` | Record `preparingTime` and create a preparation-started event |
| Cancel Ticket | `CREATED` or `ACCEPTED` | `CANCELLED` | Create `TicketCancelled` |
| Cancel Ticket | `READY_FOR_PICKUP` | No change | Return a specific error because the food is ready for pickup |
| Command without a defined transition | Any other state | No change | Return an unsupported-transition error |

The book’s aggregate methods check the condition, update state, and return domain events. `preparing()` rejects states other than `ACCEPTED`; `cancel()` rejects cancellation after the food is ready for pickup. Under your plain-model rule, the same flow belongs in a service: load the Ticket, check its state, prepare the new state and timestamp values, save with a mechanism that prevents a competing overwrite, then publish a fact after the change is accepted. Listing 5.12 shows `KitchenService` loading a Ticket by ID, calling `accept()`, and passing the resulting events to a publisher. REST and command handlers use that same service; the command handler maps Saga messages to operations and returns a success or failure reply. This preserves the invariant without moving a business method onto the struct.

Order Service shows a more involved service with several entry paths around one business-logic core. Figure 5.12 places `OrderService` in the middle: the REST API receives consumer requests; `OrderEventConsumer` receives Restaurant Service changes and updates a local replica containing only the restaurant data needed for validation and pricing; command handlers receive asynchronous Saga requests; and `SagaReplyAdapter` receives results. Outbound paths include a database adapter for repositories, a domain-event publisher, and a command-message adapter that sends requests to participants. The Restaurant replica is data Order Service keeps for its own questions; Order Service does not become the owner of the source data.

Figure 5.13 and Listing 5.14 make the Order aggregate boundary concrete. The root contains line items, delivery information, payment information, and an order minimum; `Consumer` and `Restaurant` are separate aggregates and are referenced by ID. Value objects such as `OrderLineItem`, `DeliveryInformation`, `PaymentInformation`, `Address`, and `Money` live inside the Order boundary. The JPA example embeds these values as columns in the `ORDERS` table; that is a storage choice, not a definition that every object needs its own table or aggregate. The `Order.version` field supports optimistic locking to detect competing writes.

Figure 5.14 connects the Order state machine to a Saga. Creating an order first moves it to `APPROVAL_PENDING`; revising or cancelling an approved order uses `REVISION_PENDING` or `CANCEL_PENDING`. These pending states are a **semantic lock**: they show that a business process is deciding the outcome, so a competing command cannot treat the order as if it were still in its previous stable state. When the Saga succeeds, the Order moves to its final result; if a participant rejects the operation, it returns to the previous state or moves to `REJECTED`, depending on the flow. This is business state, not a database lock held while waiting for another service. Saga orchestration, retries, and recovery remain in the workflow notes.

Listings 5.15–5.16 show Order-root operations producing events alongside state transitions. `createOrder()` creates an Order in a pending-approval state and returns an `OrderCreatedEvent` with `OrderDetails`: consumer ID, restaurant ID, line items, total amount, and restaurant name. Once the Saga determines the outcome, `noteApproved()` accepts only `APPROVAL_PENDING` and moves to `APPROVED`; `noteRejected()` also requires the pending state before moving to `REJECTED`. Other transitions are rejected instead of overwriting arbitrary state.

Order revision also has two steps. `revise()` starts only from `APPROVED`, checks that the new total is not below `orderMinimum`, then moves to `REVISION_PENDING` and emits `OrderRevisionProposed` with the current and proposed totals. After the Saga updates the relevant participants, `confirmRevision()` accepts only the pending state, applies changed line items or delivery information, returns the Order to `APPROVED`, and emits `OrderRevised`. Separating “propose” from “confirm” prevents a request that other services have not accepted from being recorded as a completed change.

Listing 5.17 brings that flow into `OrderService`: it loads the Restaurant replica, builds line items, calls the Order factory, saves the Order, publishes the returned events, and then creates a `CreateOrderSaga`; the revision path loads the existing Order and starts a `ReviseOrderSaga`. In the Java example, `@Transactional` scopes the service’s local work; it does not turn a Saga into a cross-service ACID transaction. The call order in the listing also does not by itself prove exactly-once event delivery; the state/outbox and relay boundary is explained separately in [the outbox and event-publication note](/en/notes/messaging/outbox-cdc-and-event-publication/).

This repository’s plain-model convention chooses data-only models and the use case or service as the execution point. When a use case grows, do not turn the handler into the place that does everything or move all the logic into one model. Split the flow into private functions whose names describe the policy, narrow service collaborators, and repositories that only read and write. If a helper merely hides an obvious assignment, it can make the reader jump files without adding a concept. Keep a boundary when it groups a real decision or a reason to change.

### Find reasons to change in `HoldingService` policies

*Clean Code* uses a library-holdings service to show how an interface can look like one responsibility while its implementation still contains several policies. The `dateDue` operation returns the date when an item must be returned; the example policy allows 21 days for books and seven for DVDs. The `checkIn` operation coordinates returning an item to a branch, updating its borrower, marking it available, and assessing a late fine. If checkout and check-in rules can change independently, we can split them into focused collaborators and keep `HoldingService` as the unified entry point. That decision should follow observed reasons to change, not a rule to create a class for every method.

Later in the chapter, the book describes two kinds of service that should not be mixed: a service that orchestrates policy and delegates implementation details, or a component that contains only a related group of domain/utility behaviors. Under this repository’s convention, the use case owns the flow and business decision; a function or policy collaborator performs a calculation with its own reason to change. Split around real responsibilities, not one class per route, condition, or workflow step.

The late-return condition is another hidden policy: comparing the return time with the due date expresses the current rule, but later a library could add a grace period or waive fines for VIP patrons. A comment beside the condition does not replace a named concept. The book’s first step is to extract the comparison as `isLate`; the rest of that refactoring proceeds on later pages. In Go, keep `Holding` as a data struct under this repository’s convention, then let the service/use case or a private function decide the policy:

~~~go
import "time"

func isLate(returnedAt, dueAt time.Time) bool {
	return returnedAt.After(dueAt)
}
~~~

This small function makes the policy visible while reading the check-in flow. We do not need an interface or a separate package just because one condition exists. If late rules truly vary independently by library or member type, we can then extract a collaborator with the contract that requirement needs. See [the package cohesion note](/en/notes/go/packages-cohesion-and-dependencies/) for how to distinguish a genuine reason-to-change boundary from splitting for appearance.


In the book’s Java example, moving `isLate` onto `Holding` addresses feature envy because the method was asking one object two questions to calculate its policy. Then `calculateLateFine` still does not belong comfortably in `Holding`: it asks `Material` for the material type and fine basis to choose a rule. These signals tell us to reconsider who owns each policy; they do not prove that all behavior must move to the model. Under this repository’s Go rule, keep data in `Holding` and let the service/use case or a policy function decide.

When there are genuinely several fine formulas, separate the policy from the check-in flow. The book uses one Strategy based on days late and another with a base fee and a cap, then moves the selection into each material type’s configuration. In Go, a function can express one independent calculation; an interface is useful only when callers need a replaceable contract and the policies have configuration or lifecycle of their own. See [the Strategy functions and composition note](/en/notes/go/strategy-functions-and-composition/) for the formulas, the table of ten material types, and the inconsistency among the source listings. Policy configuration belongs to a service; it does not turn `Holding` or `Material` into a model with business methods.

### The Law of Demeter in a Go application with plain data

*Clean Code* uses the Law of Demeter to warn that a module may know too much about the internal structure of behavior-bearing objects. The chapter’s heuristic allows a method to call methods on the current receiver; an object it creates; an object passed as an argument; or an object it directly holds in a field. It warns against continuing to call methods on an object returned by a previous call, because the caller may then depend on a chain of internal details.

The book’s example is `ctxt.getOptions().getScratchDir().getAbsolutePath()`. Splitting it into `opts`, then `scratchDir`, then `outputDir` makes each step easier to read and debug, but the caller still has to know that the context contains options, options contain a scratch directory, and that directory has an absolute path. Rewriting the chain does not change the dependency itself.

However, the chapter says that the conclusion depends on the kind of data. If `ctxt`, `Options`, and `ScratchDir` are behavior-bearing objects, their structure should be hidden; a caller that knows too many links can make internal changes ripple outward. If they are plain data with no behavior, reading `ctxt.options.scratchDir.absolutePath` is data-structure navigation and the Law of Demeter does not automatically apply. Accessors blur the cases, so ask whether the type promises to preserve an invariant or merely carries data.

In Go, and under this repository’s convention, reading nested fields on a request or DTO is not a reason to add business methods to the struct. Conversely, a service should not have to walk through many behavior-bearing objects to assemble an action that a collaborator should own. Only when the chain reveals a real dependency boundary should you introduce a capability or function with a clear name and responsibility; do not add a getter or forwarding method for every dot. “Train wreck” is a signal to investigate, not a rule that bans every access chain. See also [objects and data structures in the OOP note](/en/notes/fundamentals/oop/).

**Tell the Other Guy** adds a useful question: does the caller need another object to provide a piece of data, or to perform an action? In the book’s example, the caller traverses from `ctxt` through `options` to the scratch directory, gets its path, assembles a filename, and opens a stream. If those links are behavior-bearing objects, an output service or collaborator could create the scratch-file stream from the class filename instead of making the caller assemble paths and streams. Under this repository’s convention, that owner should be a service, use case, or collaborator—not a Go model. If the links are only DTOs or data structures, reading their fields is ordinary data navigation. Martin connects this advice with DRY, “Shy” (the Law of Demeter), message passing, and command/query separation; treat that as a design prompt, not an order to wrap every field access in a method.

The chapter also notes that switches and polymorphism support different directions of change. Martin recommends placing switches at the system edge, at most one per switchable type, with each case creating a polymorphic implementation for the rest of the system; this is his preferred default, not a ban on switches. If behavior changes more often than data types, a procedure or switch may fit. Dispatch can also have a performance cost: the book says a switch may be somewhat faster in the author’s example, but that is not a Go benchmark. Do not create an interface because of unproven performance concerns; if a branch is on a hot path, measure the real Go workload before optimizing locally. [The OOP note](/en/notes/fundamentals/oop/) explains the ShapeManager example, the tradeoff, the limits of OCP/DIP, and the chapter’s conclusion.

## Check your understanding: can the handler protect a worker?

An HTTP handler checks `order.Status == pending` before calling `ConfirmOrder`. A worker calls the same use case without going through HTTP. Assume the initial status is `confirmed`. Is the worker allowed to hold stock again?

**Answer:** no. The handler protects only the HTTP entry point; the worker bypasses that check. The service or use case must check the current state inside the business flow before calling the stock operation. The repository and database must also protect writes against concurrent changes with a version or atomic condition, because the state can change after it was read. A successful call from HTTP or a worker therefore passes through the same invariant; only the adapter’s request format and error presentation differ.

**Transfer question:** if a mapper sees `quantity == 0`, should it silently change it to `1` so an `Order` is always valid?

**Answer:** the mapper should not make that decision implicitly. If the API defines a missing quantity as invalid, the handler or use case should return the appropriate error. If the business truly defines a default quantity of `1`, the use case should apply and state that policy before constructing the model. The mapper changes data shape; the model holds the result after the decision.

## Sources and scope

- Robert C. Martin, *Clean Code*, 2nd ed., Ch.12, PDF pp.288–305: objects and data structures; data abstraction; the different costs of adding functions and types in procedural and object-oriented designs; Law of Demeter and train wrecks; hybrids; DTOs; object/relational mismatch; choosing by expected change; switches, polymorphism, and performance limits. Java examples are adapted as design choices, not converted into a quota or requirement to put business methods on Go models.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.306–327: classes/modules and files, SRP, due-date and late-return policies, predicate extraction, feature envy, OCP, refactoring in response to a real change, and Strategy for fine calculation. See [the package note](/en/notes/go/packages-cohesion-and-dependencies/) for cohesion/feature envy and [the Strategy note](/en/notes/go/strategy-functions-and-composition/) for the Go pattern. The Java source moves behavior onto objects; the repository rule keeps Go models plain. The chapter continues in R0322.
- Chris Richardson, *Microservices Patterns*, Ch.5, PDF pp.176–212: transaction script/domain model; entity, value object, factory, repository, service; aggregate boundary/root/rules/granularity; the Kitchen/Order Service flow and state machine. R0200 checks Listings 5.10–5.14 and Figures 5.12–5.14 for Ticket transitions, Kitchen/Order Service adapters, the Restaurant replica, value objects, and semantic locks. R0208 follows Listings 5.15–5.17: enriched Order events, pending/confirm revision, the order-minimum guard, and `OrderService` starting Sagas after local work. Listing 5.15 is also referenced by W166 for event enrichment. The chapter’s event material was read and routed by scope: event storming to the business-language/bounded-context note; command/event semantics and consumers to the messaging notes on semantics and topology; enrichment to the event-contract note; reliable publication/outbox to the outbox note; and saga/choreography to the saga/workflow notes. W032 explains the purpose and command/event boundary only as needed to follow state changes rather than replacing the dedicated event notes.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.2, #4 “Overusing getters and setters,” PDF pp.37–38: accessors can add validation, a computed value, synchronization, or a representation boundary, but should not wrap fields by habit. The methods note explains Go naming and API trade-offs; the repository rule still keeps models plain. #3 belongs to startup/configuration; #5 about interfaces belongs to the interface note.
- [Go language specification: struct types and method declarations](https://go.dev/ref/spec#Struct_types), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [package `database/sql`](https://pkg.go.dev/database/sql), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html). Official Go documentation was checked on November 28, 2026. Go documentation defines language and transaction APIs; the plain-model rule here is this repository’s architectural choice.
