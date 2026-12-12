---
title: "Ports, Adapters, and Data Boundaries in Go"
category: "Go"
tags: ["golang", "architecture", "ports-and-adapters", "clean-architecture"]
description: "Follow one use case across HTTP, a worker, application data, and a database; understand ports, adapters, dependency direction, and context scope."
updated: 2026-11-08
translationKey: "go/architecture-ports-adapters-and-data-boundaries"
---

An order may be created by a user sending an HTTP request or by a worker reading a message. The two inputs may use different field names, formats, and validation rules. But if both mean “create this order,” we do not want to copy the quantity rule into two paths and wait for them to drift apart. We want each input translated into the same use case input, while HTTP and the queue retain control over how data arrives, how a response is returned, and when a message is acknowledged or retried.

This note follows one order from a transport DTO through a use case and a storage port to a PostgreSQL adapter and back. We will distinguish **runtime call flow** from **compile-time dependency direction**, then see which data may cross each boundary. You should know [functions and errors](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), [Go interfaces](/en/notes/go/interfaces/), and [package organization and dependencies](/en/notes/go/packages-cohesion-and-dependencies/). The [consumer-side interfaces note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) goes deeper into choosing a small contract.

The code focuses on boundaries and has been reasoned about, not run. `CreateOrderData`, `PlaceOrderInput`, and the DTOs hold data only; the use case owns the rules under this repository’s convention. The example assumes callers provide a valid `context.Context`, the adapter has been built at the composition root, and `OrderWriter.Create` has a clear storage contract. SQL implementation, transactions, duplicate protection during worker retries, authorization, and complete schema validation are outside these fragments.

## Architecture should reveal use cases and preserve useful choices

In *Clean Code*, the chapter “Independence” groups architecture’s goals into four needs. They all matter, but architecture starts by making the system’s purpose visible.

**Use cases — the structure shows what the system does.** The book uses a shopping-cart application: its architecture should make shopping-cart flows recognizable. Architecture does not determine most detailed behavior and leaves only a few behavioral choices open. Its main contribution is to make behavior visible at a high level through clearly named, prominent classes, functions, or modules. In this note’s example, `PlaceOrder` should be easier to find than the details of an HTTP framework or database driver. That helps readers locate the rules; it does not by itself prove those rules correct.

**Operation — each use case must meet its operating needs.** Architecture has a more direct role here: one flow may require throughput of 100,000 transactions per second, while another may need to query large data cubes in milliseconds. These are the book’s examples of why workload and latency must be considered per use case; they are not performance promises for every system. The book describes several execution arrangements: services running in parallel across servers; many lightweight threads sharing an address space in one process; a few processes with isolated address spaces; or a monolithic program in one process. A good architecture does not assume that every system must use all of these. It preserves the ability to choose an appropriate form when components are sufficiently isolated and their communication is not tightly bound to one execution model. A monolith that depends deeply on its single-process structure is harder to move to multiple threads, processes, or services. In Go, a goroutine is a runtime-level execution option; it should not be equated with an OS thread or treated as something that can be turned into a service by changing configuration.

**Development — teams need room to work on their parts independently.** When an organization has many teams and concerns, its architecture should partition the system into components isolated enough that one team does not continually block another. The book connects this to Conway’s Law and the Single Responsibility Principle (SRP): the structure should support the organization that actually develops the product. A package boundary helps only when its contract and change scope are clear; adding packages does not make teams independent by itself.

**Deployment — a build should be ready to run.** The book calls the goal “immediate deployment”: avoid a fragile process that depends on dozens of configuration scripts, property edits, or directories and files created manually in just the right order. Isolation also applies to the components that orchestrate the system: they must start, integrate, and supervise the other components reliably. This is a goal of reducing deployment friction; it does not mean real systems need no configuration or environment checks.

**Leaving options open — keep choices available while they are useful.** At the start, we may not know every use case, operating constraint, team structure, or deployment requirement. Even when we do know them, those goals change over a product’s life. The book recommends using architectural principles with reasonable cost to create isolated components and retain more ways to change the system when needed. “Easy to change” does not mean predicting every future or abstracting everything. Keep an option open when its benefit justifies the boundary’s cost, then choose an execution form based on observed requirements.

That does not mean every system should become a set of microservices. A single-process program may be the right choice; another system may need goroutines, multiple processes, or multiple services. If code assumes every part must live in one process and communicate through a tightly bound mechanism, changing its operating model will cost more. Sensible boundaries make a change more feasible; they do not make a later extraction free. Likewise, splitting code so multiple teams can work in parallel helps only when the parts have APIs and change schedules that are independent enough; adding packages does not automatically solve coordination.

Clean Architecture is one way to draw these relationships. Chapter 27 places it alongside Alistair Cockburn’s Hexagonal Architecture (Ports and Adapters), DCI by James Coplien and Trygve Reenskaug, and BCE by Ivar Jacobson. The book notes that Steve Freeman and Nat Pryce used Ports and Adapters in *Growing Object-Oriented Software, Guided by Tests*. The names and details differ, but these approaches share the goal of separating business rules from outside interfaces and mechanisms. The circles below are a thinking map, not a requirement that every project create exactly four directories.

| Area in the diagram | Question | Example in order creation |
| --- | --- | --- |
| **Entities** | Which core business rules are least specific to one application? | Order rules that can be reused across applications. |
| **Use cases** | How does this application coordinate data and rules to reach a goal? | Validate a create-order request, coordinate data and storage, return an order ID. |
| **Interface adapters** | How is outside data translated into a form the use case needs? | HTTP handler, worker, presenter, and database adapter. |
| **Frameworks and drivers** | Which specific tools and protocols communicate with the outside world? | `net/http`, a queue client, `database/sql`, and a PostgreSQL driver; mostly details and glue code. |

Chapter 27 connects these boundaries to five outcomes: business rules do not depend on a framework, they can be checked without constructing the UI or database, the UI can change, the database can be replaced, and policy does not need to know an external service’s interface. “Can be replaced” does not mean data migration or transaction differences disappear; the point is that policy packages do not import the outside tool’s specific types and names. The outermost area usually contains frameworks, databases, and tools; the code we write there should mostly be glue that talks to the next circle inward.

The book’s `Entities` label does not require every repository to create an `entity` package and put business methods on its models. In the book, entities hold the broadest, most stable business rules; use cases coordinate them to carry out application-specific rules. An entity may be an object with methods or data structures used with functions. A change to an application’s page navigation or security should not change its entities; a change to how the application performs a use case may change the use-case layer, but should not pull the UI, database, or framework into it. This repository requires model/entity/DTO types to contain only fields, tags, or trivial accessors, with business rules in a service/use case. So this note keeps validation and coordination in `PlaceOrder` and passes `CreateOrderData` through the port. That adapts the organization to this repository; it is neither a Go requirement nor the only form Clean Architecture can take. When policy does not depend on HTTP and the database, it can be checked without constructing the UI, database, web server, or other external elements. That makes testing easier, but does not prove the logic is correct.

The book does not require exactly four circles. A system may need fewer or more; abstraction and policy increase as we move inward, while concrete details stay outside. The central idea is that source code depends inward toward more stable policy; HTTP, databases, and frameworks should not force the inner code to import their names and data types.

## Runtime flow and dependency direction are different stories

First, look at the path of a request while the program is running. Two adapters enter the same use case; the use case calls the order-storage port. The PostgreSQL adapter implements that port and issues the database command.

```mermaid
flowchart LR
  H[HTTP adapter] -->|DTO to input| U[PlaceOrder use case]
  W[Worker adapter] -->|message to input| U
  U -->|calls Create| P[OrderWriter port]
  P -. implemented by .-> A[PostgreSQL adapter]
  A -->|SQL| DB[(PostgreSQL)]
  U -->|output| H
  U -->|output or error| W
```

Solid arrows show calls or results at runtime; the dotted arrow shows an implementation relationship. The port is the behavior the use case needs. When a method on the interface is called, Go dispatches to the concrete adapter supplied at startup. The service does not need to know which driver will execute the command.

Now look at the imports needed at compile time. The PostgreSQL adapter imports the package that declares `CreateOrderData` and `OrderWriter` so it can implement the method. The use case does not import the PostgreSQL package. The startup package may import both and connect them.

```mermaid
flowchart LR
  H[HTTP package] --> U[orderapp: use case and port]
  W[worker package] --> U
  A[postgres package] -. imports type / implements port .-> U
  M[cmd/api or cmd/worker] --> H
  M --> W
  M --> A
  M --> U
  A --> DB[(PostgreSQL)]
```

Package arrows show source dependencies, not request order. When `PlaceOrder` calls `OrderWriter.Create`, runtime dispatch goes from the use case through the interface to the PostgreSQL adapter; the source dependency still points from the adapter inward to the use case package. The two directions can differ because a contract is placed at the boundary. This is an application of the Dependency Inversion Principle; see the [SOLID note](/en/notes/fundamentals/solid/) for the full distinction between DIP and Dependency Injection.

## The use case owns its input, output, and application rules

The two adapters have their own formats, so the use case should not receive an `http.Request`, JSON DTO, or queue message directly. It receives an application-defined data structure. The storage port accepts an application-owned data contract rather than a driver row type. The use case may map from its input to a distinct port type when the two boundaries have different purposes.

```go
package orderapp

import (
    "context"
    "errors"
    "fmt"
)

var ErrInvalidOrder = errors.New("invalid order")

type LineInput struct {
    SKU      string
    Quantity int
}

type PlaceOrderInput struct {
    CustomerID string
    Lines      []LineInput
}

type PlaceOrderOutput struct {
    OrderID string
}

// CreateOrderData is application-owned data sent through the storage port; the adapter maps it to rows or SQL parameters.
type CreateOrderData struct {
    CustomerID string
    Lines      []CreateOrderLineData
}

type CreateOrderLineData struct {
    SKU      string
    Quantity int
}

// OrderWriter is the capability PlaceOrder needs to persist an order.
type OrderWriter interface {
    Create(context.Context, CreateOrderData) (string, error)
}

type PlaceOrder struct {
    orders OrderWriter
}

func NewPlaceOrder(orders OrderWriter) *PlaceOrder {
    return &PlaceOrder{orders: orders}
}

func (uc *PlaceOrder) Execute(
    ctx context.Context,
    input PlaceOrderInput,
) (PlaceOrderOutput, error) {
    if input.CustomerID == "" || len(input.Lines) == 0 {
        return PlaceOrderOutput{}, ErrInvalidOrder
    }

    lines := make([]CreateOrderLineData, len(input.Lines))
    for i, line := range input.Lines {
        if line.SKU == "" || line.Quantity <= 0 {
            return PlaceOrderOutput{}, fmt.Errorf("line %d: %w", i, ErrInvalidOrder)
        }
        lines[i] = CreateOrderLineData{SKU: line.SKU, Quantity: line.Quantity}
    }

    orderID, err := uc.orders.Create(ctx, CreateOrderData{
        CustomerID: input.CustomerID,
        Lines:      lines,
    })
    if err != nil {
        return PlaceOrderOutput{}, fmt.Errorf("create order: %w", err)
    }
    return PlaceOrderOutput{OrderID: orderID}, nil
}
```

`CreateOrderData` and the input/output types carry data only; `Execute` owns the invariant: there must be a customer, at least one line, a nonempty SKU, and a positive quantity. It maps each input line into the storage port’s data contract, then calls the port. If the input violates a rule, `OrderWriter.Create` is never called. If storage returns an error, the use case adds context and preserves the cause so its caller can decide what to do. The constructor assumes a non-nil port; checking adapter configuration is the composition root’s job.

The example’s `Create` contract returns an ID only when storage reports success and returns an error when it cannot confirm completion. The fragment does not solve a commit that succeeds while its response is lost, or a message that is delivered again later. A worker creating orders must not assume every error is safe to retry: production needs an idempotency contract or a way to reconcile an uncertain result. The `Create` signature alone does not provide either.

## Each adapter translates its own input

Suppose HTTP receives `customer_id` and `lines`, while a worker receives `buyer_ref` and `products`. These are two external schemas. Each adapter checks that its representation can be read and contains required fields, then converts it to `PlaceOrderInput`. If a JSON field is renamed next month, the HTTP mapper should change; the worker message and use case should not have to change with it.

```go
package transport

import "example.com/shop/internal/orderapp"

type httpLine struct {
    SKU      *string `json:"sku"`
    Quantity *int    `json:"quantity"`
}

type createOrderRequest struct {
    CustomerID *string     `json:"customer_id"`
    Lines      *[]httpLine `json:"lines"`
}

type queueLine struct {
    Code  string
    Units int
}

type createOrderEvent struct {
    BuyerRef string
    Products []queueLine
}

func fromHTTP(req createOrderRequest) (orderapp.PlaceOrderInput, error) {
    if req.CustomerID == nil || req.Lines == nil {
        return orderapp.PlaceOrderInput{}, ErrMalformedRequest
    }

    lines := make([]orderapp.LineInput, len(*req.Lines))
    for i, line := range *req.Lines {
        if line.SKU == nil || line.Quantity == nil {
            return orderapp.PlaceOrderInput{}, ErrMalformedRequest
        }
        lines[i] = orderapp.LineInput{SKU: *line.SKU, Quantity: *line.Quantity}
    }
    return orderapp.PlaceOrderInput{CustomerID: *req.CustomerID, Lines: lines}, nil
}

func fromWorker(event createOrderEvent) orderapp.PlaceOrderInput {
    lines := make([]orderapp.LineInput, len(event.Products))
    for i, line := range event.Products {
        lines[i] = orderapp.LineInput{SKU: line.Code, Quantity: line.Units}
    }
    return orderapp.PlaceOrderInput{CustomerID: event.BuyerRef, Lines: lines}
}
```

`ErrMalformedRequest` belongs to the transport package here; its declaration is omitted from this block. Pointers in the HTTP DTO distinguish a missing field from a supplied field with its zero value. A worker event is decoded and schema-checked before `fromWorker`; if a required field is missing, that adapter handles it according to the queue protocol before calling the use case. The DTOs are still plain data and have no business methods.

Both paths then call the same method:

```go
input, err := fromHTTP(request)
if err != nil {
    // The HTTP adapter returns a representation error, such as 400.
    return
}

output, err := placeOrder.Execute(r.Context(), input)
```

The worker uses the same input but a different cancellation source:

```go
func (w *Worker) Handle(jobCtx context.Context, event createOrderEvent) error {
    input := fromWorker(event)
    _, err := w.placeOrder.Execute(jobCtx, input)
    return err
}
```

With customer `C-7` and one line `{SKU: "BOOK-1", Quantity: 2}`, both mappers produce the same `PlaceOrderInput`. The use case passes validation and calls `Create` with `CreateOrderData{CustomerID: "C-7", Lines: [...]}`. If the PostgreSQL adapter saves it and returns `O-42`, the use case returns `PlaceOrderOutput{OrderID: "O-42"}`. The HTTP adapter projects that output to status `201` and JSON `{"order_id":"O-42"}`. The worker returns nil so its runner can acknowledge according to the queue contract; on an error, the runner applies its retry or dead-letter policy. The use case does not need to know HTTP status codes, message acknowledgements, or a queue client.

## Boundary data should not carry adapter details inward

Clean Architecture says data crossing a boundary should be convenient for the inner part. The book allows function arguments, simple structs/DTOs, maps, or objects; the packaging matters less than keeping the data from pulling an outside dependency into inner code. In this Go example, typed structs make the contract visible, but a map is not inherently wrong if it still preserves an independent boundary. A controller can map JSON to `PlaceOrderInput`, a database adapter can map `CreateOrderData` to SQL statements, and a presenter can map `PlaceOrderOutput` to a response.

| Boundary | Data that crosses | What should not be pushed across |
| --- | --- | --- |
| HTTP → use case | `PlaceOrderInput` defined by the application | `*gin.Context`, `http.Request`, JSON decoder, or header map |
| Worker → use case | The same `PlaceOrderInput` | Queue message type, acknowledgement handle, or SDK client |
| Use case → storage port | Application-owned `CreateOrderData` and a result defined by the contract | `*sql.Rows`, an ORM row, or a database model that imports the driver |
| Use case → caller | `PlaceOrderOutput` and application errors | HTTP status, response writer, or queue acknowledgement command |

A separate struct for every mapping is not always necessary. If two formats match and create no harmful dependency, they may use the same simple type. But do not pass an entity tied to an outer layer or a database row inward merely to avoid a boundary type; that can force inner code to know the outside detail’s API and meaning. Changing a driver can then drag business code along with it. Mapping has a cost, so add a distinct type when it makes the contract or dependency boundary clearer.

For a database, the adapter maps `CreateOrderData` to internal row data or SQL parameters, then performs storage calls with the context. On reads, it maps driver results back to application data before returning through the port. If a use case needs atomicity for an order and its line items, the adapter contract and transaction must provide it within the selected database’s guarantees. If the commit result is unknown, idempotency and reconciliation remain separate problems; an interface does not supply them.

## A port can lead to a remote service call

The Order-to-Payment flow in *gRPC Microservices in Go* is another example of the same boundary. The use case calls a `PaymentPort` capability; an adapter implements that port, owns the generated gRPC client, and translates application data into a Protobuf request. The generated stub looks like a Go method, but it still marshals data, sends a network RPC, and waits for a status/response. The port keeps Order policy from importing Payment’s Protobuf package; it does not make the call local, fast, or certain to succeed.

```go
type ChargeInput struct {
    OrderID     string
    CustomerID  string
    AmountMinor int64
    Currency    string
}

type PaymentPort interface {
    Charge(context.Context, ChargeInput) error
}
```

`ChargeInput` is plain data defined by the application. The adapter maps it to a generated `.proto` request, calls the client, and maps the RPC error to the contract understood by the use case. Keep the generated client, request, response, and gRPC status inside the adapter; do not let them leak into the model or use case. This structure can let the transport change without changing policy, but only if the adapter preserves the port’s meaning.

Three details in the book’s listing need correction when applying it to this codebase. First, its `NewAdapter` calls `defer conn.Close()` and then returns an adapter that holds a client using `conn`. The deferred call runs as soon as the constructor returns, so the connection is closed before the first `Charge`. Transfer connection ownership to the adapter or composition root, then close it during orderly shutdown. Current gRPC-Go recommends `grpc.NewClient`; see [the channel and ClientConn lifecycle note](/en/notes/network/grpc-channels-resolution-and-load-balancing/) for the API, connectivity state, and resource shutdown distinctions.

Second, `Charge` in the listing creates the RPC with `context.Background()`. That context disconnects the Payment call from the use case’s cancellation/deadline. Pass the caller’s `ctx` through the port to the generated client so an expired or canceled request can stop the RPC under the same lifecycle. A deadline still needs an appropriate timeout policy; cancellation cannot undo a payment that Payment has already committed.

Third, the example puts `TotalPrice()` on `domain.Order` and represents money with `float32`. Under this repository’s rules, models/entities hold data and trivial accessors; the calculation and amount decision belong in the service/use case. Do not use binary floating point as a money contract: choose an exact representation, currency, and business rounding rule, then pass the result through the port as data. If an RPC reports an error after Payment may have recorded the transaction, a blind retry can charge twice. The port needs an idempotency contract or a way to query/reconcile an uncertain result; see [deadlines, cancellation, and retries in gRPC](/en/notes/network/grpc-deadlines-cancellation-and-retries/).

The book’s web/database scenario shows both sides of the boundary: a controller packages input as a plain object and passes it through an input boundary to a use-case interactor; the use case obtains data through a data-access interface, coordinates entities, builds plain `OutputData`, and sends it through an output boundary to the **Presenter**. The output boundary is declared inside; the outer presenter implements it. Control flows from controller through the use case and then to the presenter, while source dependencies still point inward. The presenter packages data as a `ViewModel` for the UI: dates or money are formatted as strings, and buttons or menu items can have display names and enabled/disabled flags so the View mainly renders HTML. This note uses a smaller Go shape: the use case returns `PlaceOrderOutput`, and the caller adapter maps it to an HTTP response or job result. That is a simpler form for this example; when presentation needs its own boundary, define the output-port interface inside the application and implement it in an outer presenter, following the book’s direction.

## Validate the schema outside and business rules in the use case

Validation depends on the question being answered. Unparseable JSON, a missing required field, or a quantity that cannot be represented as an integer is an HTTP representation problem; the handler returns an error according to its API contract without calling the use case. A message with an invalid schema is rejected or routed through the queue adapter’s failure path.

By contrast, a quantity of zero may be perfectly valid JSON and a valid message while still failing to describe a meaningful order in this example. The rule `Quantity > 0` belongs in `PlaceOrder`, because HTTP and the worker must get the same decision. Both map zero to `LineInput{Quantity: 0}`; the use case returns `ErrInvalidOrder` before calling storage. HTTP might map that error to `422`; a worker might treat it as permanent and dead-letter the message, depending on its queue contract. Those transport decisions do not belong in the use case.

Change one condition to trace the effect: keep customer `C-7` and `BOOK-1`, but change the quantity from `2` to `0`. The decoder still understands the representation; the mapper creates input; the use case detects the violated rule and returns `ErrInvalidOrder`. No `Create` call reaches the adapter and the database does not create `O-42`. The HTTP path maps the error to a validation response; the worker returns it to its runner. If both handlers implement the rule independently, one may forget to reject zero and the two callers will behave differently.

## Context: pass cancellation signals, not the whole framework

Do not pass `*gin.Context`, `*echo.Context`, or a similar object through every package. A framework context usually contains a request, response writer, route parameters, and helper methods for HTTP. If the use case depends on it, a worker cannot call that use case without pretending to be an HTTP request; the business package may also start choosing status codes or writing responses. The adapter should extract the required fields into a DTO and keep HTTP handling outside.

That does **not** mean dropping Go’s standard `context.Context`. When a use case calls storage or another operation that can wait for I/O, it accepts `ctx context.Context` explicitly and passes it to methods that need cancellation or deadlines. An HTTP handler uses `r.Context()`; a worker uses a context tied to the job or worker lifecycle. The `net/http` documentation states that an incoming request context is canceled when the client connection closes, the HTTP/2 request is canceled, or the handler returns. If work must continue after the response, do not keep `r.Context()` for background processing; hand the job to a queue/worker with its own lifecycle. The [Go Context package](https://pkg.go.dev/context#Context), [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts), and [`Request.Context` documentation](https://pkg.go.dev/net/http#Request.Context) describe these contracts.

Go recommends passing `context.Context` as the first parameter to functions that need it and not storing it in a struct field. We also do not put `CustomerID`, order lines, or optional business inputs in `ctx.Value`; they are explicit use case inputs. Context is for request-scoped information that needs to travel across APIs, such as cancellation, deadlines, credentials, or tracing when the application needs them. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#contexts) and [Go Style Best Practices](https://google.github.io/styleguide/go/best-practices.html) give Go design guidance; style guidance does not replace the application’s contract.

## Choose the right boundary instead of drawing four circles everywhere

A small system may have an HTTP handler, one use case, and a repository adapter in a few packages; it does not need to create `entities`, `usecases`, `interfaces`, and `frameworks` just to resemble the diagram. Conversely, if a framework leaks into business policy, HTTP and worker paths contain duplicated rules, or database rows flow through every package, that is concrete evidence that a boundary is missing or misplaced.

This is the chapter’s conclusion: layers and the inward Dependency Rule make policy easier to test; when the UI, database, or framework becomes obsolete, the outer detail can be replaced with less disruption. “Less disruption” does not mean no cost: data migration, transaction differences, API compatibility, and operations still need work. Read the promise of Clean Architecture within its scope. It makes policy more visible and easier to separate from some details; it does not make UI, database, queue, or external-service changes free. An interface helps only when it protects a contract, dependency direction, or capability that we can name. Each new layer adds concepts, mappers, and navigation. If parts always change together, a smaller package may be clearer.

**Check your understanding.** An HTTP handler calls `PlaceOrder.Execute` using `r.Context()`. After the user receives a response, a worker still needs to retry saving the order if the database is temporarily unavailable. Why not pass `*gin.Context` into `PlaceOrder` and keep it for retries? Which context should be used for the next attempt?

**Answer.** `*gin.Context` belongs to the HTTP handler and includes response-writing capabilities; it is not a use case input and does not represent the worker’s lifetime. `r.Context()` is also canceled when the handler ends, so it cannot be retained for work after the response. Hand the durable message to a worker, then let the worker start the attempt with a `context.Context` from that job’s lifecycle; pass it to `PlaceOrder.Execute` and storage for that attempt. Use idempotency/reconciliation if the earlier write has an uncertain result. Both callers still use the same use case and application input, but each invocation has its own context and retry policy.

The [SOLID note](/en/notes/fundamentals/solid/) explains dependency direction and the limits of DIP. The [consumer-side interfaces note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) separates contracts from implementation wiring. The [Context note](/en/notes/go/context/) goes deeper into deadlines, cancellation, and `context.Context`.

## References

- Robert C. Martin, *Clean Code, Second Edition*, Chapter 24, “Independence,” PDF pp. 493–495: architecture supports use cases, operation, development, deployment, and leaves choices open as goals change.
- Robert C. Martin, *Clean Code, Second Edition*, Chapter 27, “The Clean Architecture,” PDF pp. 530–537: policy/adapter/framework areas, the Dependency Rule, dependency direction, boundary data, the typical web/database scenario, and the warning that the number of circles is schematic.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts): pass Context explicitly, do not store it in structs, and scope its values.
- [Go `context` package](https://pkg.go.dev/context#Context) and [Go `net/http.Request.Context`](https://pkg.go.dev/net/http#Request.Context): the standard Context role and cancellation of incoming HTTP requests.
- [Google Go Style Best Practices](https://google.github.io/styleguide/go/best-practices.html): guidance about packages, interfaces, and context; this is style advice for Google Go projects, not language semantics.
- *gRPC Microservices in Go*, Chapter 5, PDF pp.82–89, Figures 5.1–5.6 and Table 5.1: the Order/Payment flow, server-side/client-side balancing, Payment port, and adapter. Connection lifecycle, context, and monetary representation issues are checked against repository rules and current documentation.
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc), [gRPC-Go client creation anti-patterns](https://github.com/grpc/grpc-go/blob/master/Documentation/anti-patterns.md), [Deadlines](https://grpc.io/docs/guides/deadlines/), and [Cancellation](https://grpc.io/docs/guides/cancellation/): ClientConn lifecycle, client creation, deadline propagation, and RPC cancellation.
