---
title: "Consumer Interfaces and Dependency Wiring"
category: "Go"
tags: ["golang", "interfaces", "dependency-injection", "architecture"]
description: "Derive small interfaces from real caller needs, distinguish contracts from dependency injection, then wire adapters and own their lifecycle at startup."
updated: 2026-11-28
translationKey: "go/consumer-interfaces-and-dependency-wiring"
---

An order-quoting service needs to know how much stock remains and whether a payment method adds a fee. If `OrderService` opens its own database connection and constructs its own payment client, it may work with those two systems, but every place using the service is tied to the same construction choices. We want to replace them with controlled test data or different deployment adapters while keeping the quote policy concerned only with the two facts it needs.

This note follows a concrete request to a small caller-side contract, then traces dependencies through a service, adapters, and the startup boundary. We distinguish an **interface** (the behavior a caller needs) from **dependency injection** (how the caller supplies an implementation), and finish with startup and shutdown ownership. You should know [functions and errors](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), [Go interfaces](/en/notes/go/interfaces/), and [how Go packages depend on one another](/en/notes/go/packages-cohesion-and-dependencies/).

The code snippets are illustrative fragments based on their stated assumptions; they have not been run. Under this repository’s convention, models, entities, and DTOs contain only fields, tags, and simple accessors. Decisions about business rules belong in a service or use case.

## A concrete need shows us what to generalize

Chapter 9 of *Learning Test-Driven Development* begins with a portfolio that only needs to convert EUR to USD at a fixed rate. When the example must also handle USD to KRW, a single rate variable no longer represents enough data. We need a lookup table keyed by both the source and target currencies:

| From | To | Illustrative rate |
| --- | --- | ---: |
| EUR | USD | 1.20 |
| USD | EUR | 0.82 |
| USD | KRW | 1,100 |
| KRW | USD | 0.00090 |
| EUR | KRW | 1,344 |
| KRW | EUR | 0.00073 |

The two directions need not be exact reciprocals. With these values, `100 EUR → 120 USD → 98.4 EUR`; the difference may represent a spread or an assumption in the example, rather than a rounding bug. A test requiring `2 USD = 2,200 KRW` makes the implementation use the rate for that specific pair. The chapter uses **Transformation Priority Premise** to show how concrete tests can lead toward a more general implementation; it does not prescribe an interface for every test.

In Go, a map can hold the rate table. The pair is the key because `EUR → USD` and `USD → EUR` are different lookups:

```go
import (
    "errors"
    "fmt"
)

type Currency string

type CurrencyPair struct {
    From Currency
    To   Currency
}

type Rates map[CurrencyPair]float64

var ErrRateNotFound = errors.New("exchange rate not found")

func Convert(
    rates Rates,
    amount float64,
    from Currency,
    to Currency,
) (float64, error) {
    rate, ok := rates[CurrencyPair{From: from, To: to}]
    if !ok {
        return 0, fmt.Errorf("%s to %s: %w", from, to, ErrRateNotFound)
    }
    return amount * rate, nil
}
```

This example assumes the rates have already been loaded from configuration and the amounts are within a range that `float64` can represent suitably; it focuses on lookup, not on designing an exact financial-money type. If the map has no `USD → GBP` entry, a lookup returns only the zero value when we discard the `ok` result. Multiplication may then return zero without reporting missing data. Reading both the value and the existence flag lets the caller distinguish “a valid zero rate” from “this pair was not found.” Other languages behave differently: Go returns a zero value if we discard the flag, JavaScript may feed `undefined` into arithmetic, and Python raises `KeyError` for a missing key. Do not port the book’s outcome to Go without accounting for Go’s map semantics. [The error-handling note](/en/notes/go/errors/) explains how to propagate error context to a caller.

The book probes this limit by temporarily removing both the EUR → USD and USD → KRW rates. In Go, an unchecked lookup produces zero: the USD 5 + EUR 10 test returns USD 5 instead of USD 17, and the USD 1 + KRW 1,100 test returns KRW 1,100 instead of KRW 2,200. JavaScript gets `undefined`, so multiplication yields `NaN`; Python stops with `KeyError` for the missing key. These are three different runtime outcomes, not one shared error contract. The book adds better error handling to the next feature list; this Go implementation deliberately turns an absent pair into `ErrRateNotFound` at the caller boundary.

What we generalized here is **data and lookup behavior**, not an interface. The design lesson is to start from the conditions already present, notice what changes when a second requirement arrives, and add only the generality those conditions call for. If a function currently uses one stable implementation, calling its concrete type may be clearer.

## The caller defines the capability it actually needs

Suppose the `order` package needs to read stock levels. It does not need every operation a storage package might offer, such as adding stock, deleting it, producing a report, or changing providers. The caller needs one capability:

```go
package order

import "context"

type InventoryReader interface {
    Available(ctx context.Context, sku string) (int, error)
}
```

In Go, a type with the right methods satisfies an interface implicitly; a producer does not need to import the consumer’s interface or declare `implements`. A PostgreSQL adapter can provide `Available`, and an in-memory adapter can provide the same behavior. Each package can define its own small interface when its needs differ. The `order` package may need only `Available`, while an inventory-management package may need `Adjust` or `Reconcile`; grouping everything into `InventoryStore` makes every caller depend on methods it never calls.

An interface earns its place when it expresses a meaningful boundary: several types share behavior, a caller needs to substitute implementations, or the caller needs a narrower capability to avoid invoking an operation it should not have. For example, receiving an `InventoryReader` instead of `InventoryAdmin` prevents `OrderService` from changing stock. This is a contract about which operations are available, not a guarantee that stock will remain unchanged after the read.

Go Mistakes #5 points out that an interface adds a layer of indirection; if it does not clarify shared behavior, a dependency boundary, or a capability restriction, it only makes readers follow another hop. The book also discusses dispatch cost; that observation should not become a universal claim that every interface has a significant runtime cost. First consider whether the code is clear, maintainable, and suitable for its workload; measure performance costs in the actual system.

Go Mistakes #6 describes where an interface lives: on the producer or consumer side. In most application packages, the consumer knows which methods it needs and defines the interface there. A storage package might provide `*CustomerStore`, while a screen package defines an interface with only `GetCustomer`. The producer does not have to choose a large abstraction in advance for every client. Figure 2.4 puts the interface beside the producer; Figure 2.5 moves the narrower contract to the consumer package, and Figure 2.6 emphasizes that a concrete type satisfies it implicitly without importing that package. Because Go checks method sets implicitly, the storage package does not need to import `order` just to write `implements order.InventoryReader`; if `order` already imports storage, that reverse dependency can create an import cycle. [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) likewise recommends putting interfaces in the package that uses their values and returning concrete types from implementations. This is common design guidance, not a compiler requirement.

Go Mistakes #7 concerns return types. A constructor should often return a concrete type so callers retain access to its specific methods when needed:

```go
import "database/sql"

type CustomerStore struct {
    db *sql.DB
}

func NewCustomerStore(db *sql.DB) *CustomerStore {
    return &CustomerStore{db: db}
}
```

A caller that wants a narrower capability can pass that value to its own small interface. Returning an interface is deliberate when the interface itself is the stable API a library intends to publish, not merely because a function could return an interface. The interface return signature also fixes the caller's view to that method set: callers cannot use concrete-only methods without recovering the type. Figure 2.7 shows another consequence when a producer returns an interface defined by a client: the producer must depend on the client package, which can create an import cycle. `error`, `io.Reader`, and some standard abstractions are shared contracts designed that way. Similarly, a producer can define an interface when it really is a common protocol that several implementations must follow, as with abstractions in `io` or `encoding`. “The consumer defines it” has clear exceptions; ask whether the abstraction has real users and a stable purpose. [Google’s Go Best Practices](https://google.github.io/styleguide/go/best-practices.html#interfaces) also recommends small, consumer-owned interfaces in most cases while describing shared-protocol exceptions.

## A method signature is not the whole contract

Two types can both implement `Available(context.Context, string) (int, error)` and still be incompatible in practice. The caller also needs to know whether the result is nonnegative, whether an error means the read failed or the SKU does not exist, whether the method changes state, and whether the data is a snapshot or a reservation. A signature tells the compiler how to call; contract documentation tells people what the result means.

This applies two principles from *Clean Code* Chapter 19. **Interface Segregation** asks whether a caller is forced to depend on methods it does not use. **Liskov Substitution** asks whether a replacement implementation preserves the behavioral promises the caller relies on. A fake that returns negative stock or reports success when a real database would report a failure is not equivalent, even though it satisfies the same interface syntactically. The remaining principles also help us consider boundaries: SRP asks which parts change for the same actor; OCP asks whether there is a real extension point worth protecting; DIP asks whether policy is tied to volatile details. See [the SOLID note](/en/notes/fundamentals/solid/) for the complete principles and their limits. Do not turn five principles into a quota of “one interface per struct.”

`context.Context` is also part of a contract when a caller needs to pass a deadline or cancellation signal. Accepting `ctx` does not guarantee an adapter will stop a query correctly; the implementation must pass it to an API that supports context and handle cancellation. [The context note](/en/notes/go/context/) and [the note on goroutine leaks, deadlocks, and shutdown](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/) discuss cancellation and task lifetimes in more depth.

## Interface and dependency injection answer different questions

An interface answers: **what behavior does the caller need?** Dependency injection (DI) answers: **who supplies the implementation?** An interface can exist without DI—code can still construct a concrete implementation itself and assign it to an interface. DI can pass a concrete dependency without an interface when abstraction provides no benefit. The two often work together, but neither term means the other, and they do not have to appear together.

With constructor injection, the caller creates dependencies and passes them to the service:

```go
type OrderService struct {
    inventory InventoryReader
    fees      PaymentFeeQuoter
}

func NewOrderService(
    inventory InventoryReader,
    fees PaymentFeeQuoter,
) *OrderService {
    return &OrderService{inventory: inventory, fees: fees}
}
```

The constructor returns the concrete `*OrderService`. It receives the behaviors the service uses and does not open a database, create a network client, or read a global variable by itself. Its dependencies are visible where it is assembled. A DI framework is unnecessary for passing two values to a constructor.

This example assumes the caller supplies valid, non-nil dependencies; it omits startup configuration checks. A real application should detect a missing adapter or invalid configuration before accepting requests instead of waiting for the service to call a nil interface.

The Dependency Inversion Principle concerns the **direction of source-code dependencies**. Calls at runtime may go from the service to an adapter, while the policy package does not need to import PostgreSQL or gRPC packages:

```text
Compile-time dependency: adapter ──implements──> interface in the order package
Runtime call flow:       OrderService ─────────> the injected adapter

cmd/main ──creates concrete adapters and the service, then connects them
```

The startup boundary knows both sides and places them together; the service does not need to know which adapter was chosen. If every interface has only one implementation and protects no contract from change, adding it only increases the number of names and hops. DI cannot repair a package boundary that was placed badly.

Chapter 3 of *Clean Code* shows the path toward that boundary in several steps. On page 70, adding `NotePads` could require changing the same decision in as many as five places; the author first moves stable prices and tax rates into Java `enum` data, then moves the enum out of the `Statement` module. But `Statement` still depends on `CatalogItem`, so the book asks which modules would still need recompilation. Martin accepts that a small project may tolerate the cost; in a larger system, recompilation, redeployment, and remembering the dependency graph can become burdensome. This is the argument made in a Java example, not a direct description of Go package builds.

Next, the author separates adding items from aggregating the list with a `RentalItem` record and an `ItemList` module. He also notices that `getItems` still appears to violate SRP, but deliberately leaves that cleanup for later. Because the example assumes continued growth, the directory tree on page 74 serves as a roadmap for new pieces, although splitting can make readers navigate more. Then `CatalogItem` changes from a Java `enum` to an interface with behaviors such as retrieving price, tax, and name, and checking discount eligibility; concrete item types provide the implementations. To keep an item identifier in `RentalItem`, the example changes its field from the enum to a `String`, losing some static type checking. That is a concrete cost of this design in this example, not a rule that every abstraction must use strings.

When adapting the idea to Go, keep model/entity structs as plain data under this repository’s convention; if an interface is useful, place the contract around a capability consumed by a service instead of putting business methods on a data struct. Go package organization should also follow Go’s actual dependencies and toolchain rather than copying Java module counts or recompilation costs. The [package cohesion and dependency note](/en/notes/go/packages-cohesion-and-dependencies/) explains that boundary decision.

Pages 78–81 show each concrete item, such as `SmallRoom`, `Coffee`, and `Cookies`, supplying price, tax, and discount eligibility through `CatalogItem`. The IDE-generated dependency diagram shows the high-level policy classes are still connected in a “rat’s nest,” but price/tax/discount details have moved out of policy and depend on the `CatalogItem` contract. Martin calls these concrete implementations potential plugins: changing the price of `Cookies` or tax rate of `Coffee` need not change the policy flow. This is the diagram and trade-off in a Java example, not a general guarantee that a Go change will avoid recompiling a package.

Page 80 also frames YAGNI as a cost question: what if we do not need room for growth? The author chooses to invest because the CEO is pursuing new markets; that is a business assumption, not advice to build plugins in every application. Page 82 continues the separation by extracting bonuses: `CookieBonus` implements `Bonus`, while the module then called `ItemList` collects and finalizes bonuses. The name becomes `RentalReceipt`; `Statement` becomes `RentalOrder`. As the problem gains concepts, these names make the business roles easier to hold apart in the reader’s mind.

The diagram on page 83 draws a boundary between high-level policy and low-level detail. `RentalOrder` depends on `RentalReceipt`; both use the `Bonus` contract, while `CookieBonus` and catalog item types depend on the more stable contracts. The architectural rule Martin draws is that dependencies cross the boundary in one direction, toward high-level policy. He also marks `RentalItem` as a remaining concrete dependency: changing that record could force many modules to be recompiled or redeployed, and he postpones solving it.

The listings on pages 84–90 make each side’s role clearer. `RentalOrder` still calculates tax and totals; `RentalReceipt` walks the items and calls `Bonus` without knowing each bonus condition. `SmallRoom` and `LargeRoom` apply a 10% discount for exactly five days, while `Coffee` and `Cookies` use their unit prices. `CookieBonus` adds cookies only when an order contains both a large room and coffee, each rented for five days. If the coffee discount changes, the author puts it in `Coffee`; a small-room bonus could be another `Bonus` implementation. The variations live near their implementations instead of turning the receipt flow into a growing set of branches.

That boundary still has a concrete coupling point. Page 87 calls `RentalItem` the remaining coupling: both components understand the record, so changing its shape could force both to be recompiled and redeployed. The author mentions a `HashMap` as an option but defers it because that goes beyond the current goal of making room for growth. An interface localizes some changes; it does not make shared data disappear. This is a trade-off in the Java example, not a Go package rule or a reason to put business methods on a model.

Pages 91–94 answer where the concrete implementations are assembled in this example: `RentalOrderTest.setUp` creates `SmallRoom`, `LargeRoom`, `Coffee`, `Cookies`, and `CookieBonus`, then adds the bonus to the order. The following tests assert receipt fields and totals. For example, a five-day small-room rental costs 450 after the discount and has rounded tax of 23; a one-day small room plus coffee totals 110 with tax of 5. Page 94 adds two five-day cases: a small room with paid coffee and cookies totals 575, with rounded tax of 23; a large room with coffee triggers `CookieBonus` and adds a free-cookie line to the receipt. These results belong to this fixture, not to every possible item combination. This is test-fixture wiring for checking behavior. In Go, production dependencies are usually assembled at a composition root such as `cmd/main`, while a test constructs the service with suitable fakes or implementations. Do not infer that a real application should construct its implementations in tests or that Java’s build costs transfer directly to Go.

Page 94 says the tests predated the refactoring and kept passing at each step. Some production changes required test edits, but keeping test and production details decoupled minimized them; the [safe-refactoring note](/en/notes/go/refactoring-behavior-and-change-safety/) discusses tests as refactoring protection. The same page calls the two components independently deployable: they can become separate Java JARs, and changing one need not redeploy the other. A browser-cache example with JavaScript illustrates reloading only the changed component. That promise assumes the boundary and shared data stay stable; `RentalItem` on page 87 shows how changing a shared contract can still affect both sides.

The final discussion on page 95 acknowledges a cognitive price: extra modules and indirection give readers more paths to follow. The author also expects extra references and polymorphic dispatch to be slower than a `switch`, while judging the difference too small to matter in most applications. This is his assessment of the example, not a measurement for Go or our workload. If latency or throughput is a requirement, measure with a representative workload; otherwise, weigh the reading cost against the changes the boundary actually localizes.

## Trace one quote through two capabilities

The example below creates a **quote** only; it does not reserve stock or charge a card. `InventoryReader` returns a quantity snapshot; `PaymentFeeQuoter` calculates a fee but does not call a payment gateway to collect money. Assume all amounts are cents in one currency, fees are nonnegative, and the total fits in `int64`. The input and output structs hold data only; validation and addition stay in the service under this repository’s convention:

```go
package order

import (
    "context"
    "errors"
    "fmt"
)

var (
    ErrInvalidQuote      = errors.New("invalid quote input")
    ErrInsufficientStock = errors.New("insufficient stock")
    ErrInvalidInventory  = errors.New("inventory returned an invalid quantity")
    ErrInvalidFee        = errors.New("invalid payment fee")
)

const maxInt64 int64 = 1<<63 - 1

type InventoryReader interface {
    // Available returns a nonnegative snapshot; it does not reserve stock.
    Available(context.Context, string) (int, error)
}

type PaymentFeeQuoter interface {
    // FeeCents returns a nonnegative quote and does not charge the customer.
    FeeCents(context.Context, string, int64) (int64, error)
}

type QuoteInput struct {
    SKU           string
    Quantity      int
    PaymentMethod string
    SubtotalCents int64
}

type Quote struct {
    Available  int
    FeeCents   int64
    TotalCents int64
}

type OrderService struct {
    inventory InventoryReader
    fees      PaymentFeeQuoter
}

func NewOrderService(
    inventory InventoryReader,
    fees PaymentFeeQuoter,
) *OrderService {
    return &OrderService{inventory: inventory, fees: fees}
}

func (s *OrderService) Quote(
    ctx context.Context,
    input QuoteInput,
) (Quote, error) {
    if input.SKU == "" || input.Quantity <= 0 ||
        input.PaymentMethod == "" || input.SubtotalCents < 0 {
        return Quote{}, ErrInvalidQuote
    }

    available, err := s.inventory.Available(ctx, input.SKU)
    if err != nil {
        return Quote{}, fmt.Errorf("read inventory: %w", err)
    }
    if available < 0 {
        return Quote{}, ErrInvalidInventory
    }
    if available < input.Quantity {
        return Quote{}, ErrInsufficientStock
    }

    fee, err := s.fees.FeeCents(ctx, input.PaymentMethod, input.SubtotalCents)
    if err != nil {
        return Quote{}, fmt.Errorf("quote payment fee: %w", err)
    }
    if fee < 0 || input.SubtotalCents > maxInt64-fee {
        return Quote{}, ErrInvalidFee
    }

    return Quote{
        Available:  available,
        FeeCents:   fee,
        TotalCents: input.SubtotalCents + fee,
    }, nil
}
```

We can use fake implementations with the same method sets to follow the swap point. They are declared in the consuming package in this illustration; real implementations may live in separate adapter packages:

```go
type fixedInventory int

func (n fixedInventory) Available(context.Context, string) (int, error) {
    return int(n), nil
}

type fixedFee int64

func (f fixedFee) FeeCents(context.Context, string, int64) (int64, error) {
    return int64(f), nil
}

func main() {
    service := NewOrderService(fixedInventory(5), fixedFee(80))
    quote, err := service.Quote(context.Background(), QuoteInput{
        SKU: "BOOK-7", Quantity: 2,
        PaymentMethod: "card", SubtotalCents: 2500,
    })
    fmt.Printf("%+v %v\n", quote, err)
    // {Available:5 FeeCents:80 TotalCents:2580} <nil>
}
```

For this input, the inventory adapter reports 5 items, so the request for 2 passes the stock check. The fee is 80 cents and is added to the 2,500-cent subtotal; the total is 2,580 cents. The two fakes give deterministic results so we can focus on the service flow. This is not a test that has been run.

Now change one input condition: stock falls from `5` to `1`, while the request still asks for `2`. The service returns `ErrInsufficientStock` immediately after `Available`; `FeeCents` is not called and no quote is produced. Because this example only reads, stock remains `1`. The caller can replace `fixedInventory(5)` with a PostgreSQL reader without changing `OrderService`; the interface describes the needed read capability, and DI supplies its implementation.

A stock snapshot does not reserve stock for a later order. If this example becomes a real placement command, it needs a conditional reservation operation and explicit contracts for idempotency, timeouts, release, reconciliation, and unknown outcomes. Reading stock and then calling a payment system does not create one shared transaction. Multi-service workflows are covered in the System Design and Messaging saga/workflow notes.

## The startup boundary owns construction and release

In the ports-and-adapters structure in *gRPC Microservices in Go*, the application core coordinates policy, an inbound adapter translates a protocol such as gRPC into an application call, and an outbound adapter translates a capability such as persistence into database operations. The book’s figure shows “driver” actors entering the core through a port; a database or another service sits on the “driven” side. In Go, the port in the consumer package is usually an interface containing only the methods the core needs.

The chapter’s `Order` example helps distinguish two contracts that are often both called “interfaces.” `APIPort` says which use cases an outside caller may request; `DBPort` describes the persistence capability the application needs. If gRPC is the inbound protocol, a gRPC adapter translates a request into a `PlaceOrder` call. The use case calls `DBPort`, and a GORM adapter performs the database operation:

```text
client → gRPC adapter → APIPort.PlaceOrder → application
application → DBPort.SaveOrder → GORM adapter → database
```

The first line is runtime call flow. Source-code dependencies point the other way: adapters depend on contracts owned or consumed by the core, so the application need not import gRPC or GORM packages. These two directions explain how a database can be replaced by changing an adapter, provided the new adapter preserves the same behavioral contract. The diagram describes boundaries; it does not require one package per box. See [the note on architecture and data boundaries](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) for a deeper explanation of contract ownership and data translation.

The chapter also suggests that Protobuf messages can serve as business models and that duplicating models across hexagonal layers can improve portability. Treat this as an option to evaluate, not an automatic benefit: compiler-generated types are tied to a schema and the Protobuf API; if the application uses those types directly, a transport-contract change can spread into use cases. When the two contracts must evolve independently, the adapter should map the request message into application data. Reuse a type only when both sides truly share a contract and changing together is intentional.

One possible layout for those boundaries is:

```text
cmd/orders/main.go                       build the application and start the server
internal/order/service.go                policy and use cases
internal/order/ports.go                  capabilities the service needs
internal/adapter/inventory/postgres.go   read inventory from PostgreSQL
internal/adapter/transport/grpc/         translate RPCs into use-case calls
```

This is one arrangement, not a required directory template. In Go, each directory is usually a package; split packages when a boundary makes ownership and dependencies clearer. The `order` package defines ports from the service’s needs, while the PostgreSQL and gRPC adapters depend on the core side to do their work. See [the note on package cohesion and dependencies](/en/notes/go/packages-cohesion-and-dependencies/).

At `cmd/main`, the composition root reads configuration, creates concrete adapters, passes them to the service, and starts the server. The following shows the wiring shape:

```go
db, err := sql.Open("mysql", dsn)
if err != nil {
    return fmt.Errorf("open database: %w", err)
}
defer db.Close()

if err := db.PingContext(ctx); err != nil {
    return fmt.Errorf("verify database: %w", err)
}

inventory := postgres.NewInventory(db) // concrete adapter
fees := payment.NewFeeQuoter(client)   // concrete adapter
orders := order.NewOrderService(inventory, fees)
server := grpcapi.NewServer(orders, port)
return server.Run(ctx)
```

The package and constructor names are illustrative, not a complete application. `Server.Run(ctx)` here is an application wrapper; it observes the context and coordinates shutdown. It is not the gRPC library’s `Serve` method. `sql.DB` is a long-lived handle that manages a pool, not a one-use connection; open it during startup and share it with the adapter. If the application must verify the database before accepting requests, `PingContext` reports a connectivity error during startup. Here, `run` owns `db`, so it registers `defer db.Close()` immediately after construction. This short fragment does not handle the error returned by `Close`; production cleanup should decide how to record or combine a cleanup error if it affects the shutdown result. If server construction fails, the database still closes when `run` returns an error. When creating multiple resources in order, clean up any already-created resource if a later step fails; at shutdown, release resources in the reverse order of construction. If a payment client or another adapter owns a resource that must close, the composition root registers that cleanup too.

For gRPC, `GracefulStop` stops accepting new connections and RPCs, then waits for the active RPCs to finish. It can wait indefinitely if an RPC never completes, so the server owner generally sets a time limit and calls `Stop` after it expires; `Stop` closes listeners/connections and cancels active RPCs. Once the server stops serving, `run` returns and the database closes. Calling `DB.Close` for every request would give it the wrong lifetime: the handle is intended to live a long time and be used concurrently; closing it prevents new queries and waits for queries already processing.

The book’s gRPC chapter calls `log.Fatalf` when `Serve` fails. In an application with deferred cleanup, let `run` return an error to its caller instead of calling fatal logging deep inside the stack. `log.Fatal` ends with `os.Exit(1)`, which does not run pending defers; `main` should log or exit only after `run` has returned and cleanup has completed. This makes it clear who owns startup errors, the server, and resource cleanup.

The book’s chapter also builds `Order` with GORM and uses a domain-object constructor method. That is the author’s example, not a rule for this repository. Under `AGENTS.md`, models, entities, and DTOs here keep simple fields, tags, and accessors; an adapter may own the GORM row type and map it to application data, while validation and state changes belong to a service or use case. This separation keeps policy from importing the storage library.

The example also declares `UnitPrice float32`. Read that as a type in an instructional snippet, not as a recommendation for storing money: `float32` has finite floating-point precision. A system that calculates amounts must choose its representation, currency unit, and rounding rules explicitly.

### The persistence adapter maps between stored rows and application data

Figure 4.3 shows one order with many line items: `orders.id` is referenced by `order_items.order_id`. A GORM adapter can keep storage-specific types such as `OrderRow` and `OrderItemRow`; the first holds the slice of items and the second holds the foreign key. Embedding `gorm.Model` in a row adds `ID`, `CreatedAt`, `UpdatedAt`, and `DeletedAt`. Those fields belong to persistence; an application model does not have to embed GORM.

The chapter builds the adapter around `*gorm.DB`, opens a MySQL connection, and calls `AutoMigrate`. That is convenient startup wiring for a small example: GORM creates missing tables, columns, indexes, and constraints. But `AutoMigrate` does not remove an old column just because the struct no longer has that field. When a schema change needs ordered steps, backfills, or rollback, use a versioned migration strategy instead of treating automatic schema synchronization as the whole release process.

The adapter’s `Get` converts rows and their line items into application data; `Save` maps in the other direction, calls `Create`, and copies the database-generated ID back to the object. This is a useful boundary, but two details in the source snippet need correction before treating it as working code:

- `Get` calls `First(&orderEntity, id)` and then loops over `OrderItems` without preloading the association. GORM does not automatically load every has-many relation in this query; if the return contract requires line items, use `Preload("OrderItems")` and handle the query error before mapping.
- `NewOrder` stores `CreatedAt` in Unix seconds, while the source adapter converts `time.Time` with `UnixNano()`. Those units disagree. Choose one unit, state it in the contract, and use it consistently when writing and reading.

The example’s `Save` name also hides its actual behavior: its implementation calls `Create`, which inserts a new order rather than updating an existing one. GORM can save supplied associations when creating a parent, but repeating the create can still produce multiple orders unless the use case has a suitable unique key or idempotency rule. Name the method and document its contract around the behavior callers need; ORM association saving does not decide business retry policy.

### The gRPC adapter turns a request into a use-case call

The inbound adapter holds `APIPort`, receives the method generated for the gRPC service, and connects three steps: map a Protobuf request to application data, call `PlaceOrder`, and map the result to a Protobuf response. The book’s adapter also embeds `UnimplementedOrderServer` to satisfy the generated server interface and preserve compatibility when a service adds a method. With generators using this convention, embed it by value; follow the code generated from the project’s `.proto` for the exact interface and requirement.

Mapping fields in the adapter is translation, not the place to decide whether an order is valid or how its state changes. The book calls `domain.NewOrder` in the handler to assign a status and creation time; under this repository’s plain-data rule, the handler should create use-case input while business defaults and state transitions stay in the service. See [the gRPC note on RPC contracts and servers](/en/notes/network/grpc-go-testing-deployment-and-lifecycle/) to connect this adapter to generated clients, statuses, and checks across the RPC boundary.

### Read configuration before constructing and running adapters

The chapter reads `ENV`, `DATA_SOURCE_URL`, and `APPLICATION_PORT` from the environment to select a runtime environment, open the database, and bind a listener. Read them once at startup into a typed configuration value; check required variables, parse the port, and reject values outside the allowed range before accepting requests. Invalid configuration should return an error to the composition root so it can release resources already opened. A helper that calls `log.Fatalf` for a missing variable or parse error terminates the process with `os.Exit`, so pending cleanup defers do not run.

In the Order example, the entry point wires the DB adapter into Application, passes Application to the gRPC adapter, and then opens the listener. This is constructor injection through a hand-written composition root; no DI framework is required. GORM uses `database/sql` as its connection pool underneath, so the adapter owner must obtain and close that pool when the application stops; do not create or close a pool per RPC. The [server lifecycle and cleanup note](/en/notes/network/grpc-go-testing-deployment-and-lifecycle/) explains the graceful-shutdown deadline that lets resources close after the server stops accepting requests.

## Does an interface for a fake hide an unclear contract?

Ask what the interface protects. If `OrderService` needs only `Available` and `FeeCents`, those two methods describe real capabilities; a fake can help check the service without calling a database or real fee provider. In that case, the interface is a real usage boundary, and the fake is an additional benefit.

If an interface appears before any caller exists, contains every method on a struct, or only renames one implementation without enabling a useful substitution, try calling the concrete type directly. If the caller needs one behavior, narrow the interface in the caller’s package. If the abstraction is a shared stable protocol, the producer may publish it. Either way, document the conditions and errors every implementation must preserve; a fake and a real adapter are interchangeable only when they honor the same behavioral contract.

**Check your understanding.** A PostgreSQL adapter is the only implementation of `InventoryReader`. Must we remove the interface because there is only one implementation today?

Not necessarily. The current number of implementations does not decide by itself. If `OrderService` needs a small capability boundary that keeps policy separate from the database, the interface already has a purpose with one adapter. If there is no boundary, substitution need, restricted capability, or concrete testing benefit, the interface may not be worth its cost. Decide from what the caller needs and which change needs to be isolated, not from a quota.

## Sources and scope

- *Learning Test-Driven Development*, Chapter 9, PDF pp.137–146 (R-learning-tdd-0137 audits pp.137–144; R-learning-tdd-0145 remains for pp.145–146): exchange-rate example, lookup table, tests driving more general code, Go/JavaScript/Python lookup differences, and chapter wrap-up. This note uses that progression to explain finding an abstraction from requirements; the broader testing workflow belongs in the testing notes.
- *Clean Code*, 2nd ed., Chapter 19, PDF pp.381–404: SRP by actor, OCP by separating calculation/presentation and dependency direction, LSP with subtype/service contracts, ISP with callers using method groups, DIP with source dependencies, factories, and a concrete composition point. The principles are applied as lenses for Go boundaries; the full explanation is in [the SOLID note](/en/notes/fundamentals/solid/).
- *Clean Code*, 2nd ed., Chapter 3, PDF pp.70–95: the progression from Java `enum` data and dependency/recompilation costs through `RentalItem`/`ItemList`, `CatalogItem`/`Bonus` implementations, the `RentalReceipt`/`RentalOrder` names, and the architectural boundary. Pages 86–90 show the concrete five-day room discount and `CookieBonus` rule; p.87 leaves `RentalItem` as shared coupling and defers a `HashMap` alternative. Pages 91–94 show test-setup wiring, receipt/tax assertions, and the pre-existing tests surviving the refactor; pp.94–95 discuss independent deployment, cognitive cost, and performance trade-offs. These are trade-offs in Java code, not Go build rules or a reason to put business methods on Go models; use the source as a lens for consumer-owned interfaces.
- *100 Go Mistakes*, Chapter 2, #5–#7, PDF pp.38–49: three reasons to use an interface (#5), why consumers usually own contracts (#6), and why constructors usually return concrete types (#7). The note preserves deliberate exceptions for standard interfaces and shared protocols instead of treating the guidance as an absolute ban.
- [The Go language specification: Packages](https://go.dev/ref/spec#Packages): package import cycles are invalid; implicit interface satisfaction means an implementation need not import a package merely to declare that it satisfies an interface.
- [The Go language specification: Index expressions](https://go.dev/ref/spec#Index_expressions): a map lookup returns the element type’s zero value for an absent key; the two-result form also reports whether the key exists.
- [Organizing a Go module](https://go.dev/doc/modules/layout): `cmd` and `internal` are common layout guidance, not a mandatory directory template for every project.
- [Alistair Cockburn, Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/): the original article describes applications driven through multiple adapters and isolated from UI/database choices.
- [Protobuf Go Generated Code Guide](https://protobuf.dev/reference/go/go-generated/): compiler-generated Go types are part of the Protobuf API, including messages that implement `proto.Message`; this is why transport types and application types may need separate contracts.
- [The Go language specification: numeric types and conversions](https://go.dev/ref/spec#Numeric_types): `float32` is an IEEE 754 32-bit type and conversions round to the precision of the destination type.
- [GORM models](https://gorm.io/docs/models.html), [associations](https://gorm.io/docs/associations.html), [preloading](https://gorm.io/docs/preload.html), [migration](https://gorm.io/docs/migration.html), and [database connections](https://gorm.io/docs/connecting_to_the_database.html): these documents were checked for model conventions, association writes, eager loading, `AutoMigrate` limits, and connection-pool ownership.
- [gRPC-Go generated code](https://grpc.io/docs/languages/go/generated-code/) and [generator guidance for forward-compatible servers](https://github.com/grpc/grpc-go/blob/master/cmd/protoc-gen-go-grpc/README.md): these define server registration and when generated code requires embedding `Unimplemented<Service>Server`.
- [Twelve-Factor App: Config](https://12factor.net/config): runtime environment configuration is supplied outside the code.
- *gRPC Microservices in Go*, Chapter 4, PDF pp.64–81: ports/adapters figures, project layout, application core, database and gRPC ports/adapters, entry-point wiring, configuration, and endpoint call. This note uses the architecture and wiring material; protocol design and RPC calls are reserved for the gRPC note in the curriculum.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) and [Google Go Best Practices: interface ownership](https://google.github.io/styleguide/go/best-practices.html#interfaces): recommendations about interface placement and size; these are design guidance, not language rules.
- [gRPC graceful shutdown](https://grpc.io/docs/guides/server-graceful-stop/), [gRPC-Go API: `GracefulStop`](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop), [the `database/sql` package: `DB.Close`](https://pkg.go.dev/database/sql#DB.Close), and [the `log` package: `Fatal`](https://pkg.go.dev/log#Fatal): shutdown, handle lifetime, and logging exit behavior were checked on 2026-11-28.

The service, adapter, and quote outputs are reasoned examples that have not been run. This note does not claim that a stock snapshot reserves inventory or that two external services can commit atomically together.
