---
title: "Architecture Boundaries and Dependency Direction"
category: "System Design"
tags: ["system-design", "architecture", "dependency-inversion", "ports-and-adapters"]
description: "Separate business policy from frameworks and databases with an intentional contract; distinguish import direction, runtime calls, and deployment boundaries."
updated: 2026-11-18
translationKey: "system-design/architecture-boundaries-and-dependency-direction"
draft: false
---

An order system may store data in PostgreSQL today and move to MySQL later. If the order-creation rules call the PostgreSQL library directly, the database choice has entered the decision about whether an order is valid. A database change then forces us to change both persistence and the place that owns the policy. A useful architectural boundary lets the use case depend on the contract it needs; an outer adapter turns that contract into database commands.

This note follows one order through the reason for drawing a boundary, where to put its contract, and which way dependencies should point. We will also distinguish three things that are often collapsed into one: which source package imports another, which components a call crosses at runtime, and which processes the system deploys. The example assumes a single-process Go application, an HTTP handler that has authenticated the request, and a policy limited to checking an order ID, customer, items, and quantities. Pricing, inventory, authorization, and duplicate-request handling need their own contracts, so we do not assume this example has solved them.

You should know [how components communicate through APIs](/en/notes/network/api-communication/) and [transactions and ACID properties](/en/notes/database/acid/). The note [Ports, Adapters, and Data Boundaries in Go](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) follows several kinds of data through Go layers; here we focus on why to choose a boundary and what it protects.

## A boundary keeps a changing decision near the part it belongs to

A boundary is a line that says which part may know about another. It can sit between order policy and SQL details, between HTTP and a use case, or between a component released independently and the rest of the system. A useful line prevents a detail that changes for its own reasons from forcing business policy to change with it.

Chapter 25 calls software architecture the art of drawing these boundaries. Some are drawn before code exists so decisions about frameworks, databases, web servers, utility libraries, or dependency injection stay outside core business logic. Others are drawn later, when requirements are clearer. The author’s goal is to reduce the effort needed to build and maintain a system; coupling, especially coupling to a technical decision made too early, increases that effort. A decision worth deferring should not force a use case to change with it and should be possible to make later without major disruption.

Consider two different questions:

- “May we create an order when the customer has no items?” is a question about the use case’s policy.
- “Which commands does PostgreSQL need to store the order and its lines?” is a question for the persistence adapter.

The two parts still cooperate. But the use case does not need to know the schema, query language, table names, placeholder syntax, or driver package to apply its rules. It needs a contract of operations meaningful to its policy, such as “find this order” or “save this order.” The database is a tool that business rules use indirectly through data-retrieval and storage operations; that is why the contract sits behind an interface.

This does not mean a database can never affect business behavior. An interface separates source code from a particular query mechanism; the application still has to define what successful storage, atomicity, constraints, ordering, and data behavior mean to the policy. We separate infrastructure details while making their semantics explicit in the contract.

The chapter also proposes a boundary between the GUI and business rules, and between the GUI and the database: the interface need not import storage details, and business rules should not depend on how a screen is drawn. This is a source-code separation, not a claim that a screen can ignore data or behavior visible to users. The GUI, business rules, and database still have to cooperate through suitable contracts.

A boundary is useful when it reduces a real kind of coupling: changing a framework does not change business rules, changing persistence does not change the HTTP contract, or one team can change its part without forcing consumers to upgrade at the same time. It does not make every change free. We still have to write an adapter, translate data, and show that a new implementation preserves the behavior that matters.

## Distinguish three graphs before talking about “dependency direction”

The word “arrow” can refer to three different relationships. If we do not name the graph, a diagram can lead us to assume that runtime calls must follow import direction.

### The import graph shows which source code needs other source code

In this Go example, the composition root wires the parts together. The HTTP adapter and PostgreSQL adapter both use types or contracts from the use-case package. The use case does not import the handler, SQL driver, or PostgreSQL adapter.

```mermaid
flowchart LR
  CMD[cmd/api<br/>composition root] --> HTTP[HTTP adapter]
  CMD --> PG[PostgreSQL adapter]
  CMD --> APP[order use case]
  HTTP --> APP
  PG --> APP
```

Arrows in this diagram are compile-time dependencies: the package at the tail imports or needs types provided by the package at the head. The graph does not describe the order of calls when a request runs. A Go package is also not automatically a component released on its own or a separate process; see [Package Cohesion and Dependencies in Go](/en/notes/go/packages-cohesion-and-dependencies/) for cohesion and cycles at the right level.

Chapter 25 calls this direction the **Dependency Rule of Architecture**: dependencies that cross a boundary point toward higher-level policy and business rules. The database contract belongs on the business-rules side; its implementation and translation into query language belong in an outer adapter. The book connects this rule to the Dependency Inversion Principle (DIP) and the Stable Abstractions Principle (SAP). In this Go example, that is the direction of the import graph; runtime calls still move from the use case through an interface to an adapter, while packaging and deployment remain separate decisions. The [SOLID note](/en/notes/fundamentals/solid/) explains DIP, and the [Go package-cohesion note](/en/notes/go/packages-cohesion-and-dependencies/) discusses SAP further. Neither principle decides the schema, transaction semantics, or deployment topology for us.

In the book’s diagram, the “Database component” groups the database with its access and translation classes; it is a logical group, not necessarily one process. When the author says that this component needs the business rules in order to exist, the point is that the adapter code must know the consumer-side contract it translates. The physical database server can still run as a separate process. This prevents us from mistaking an arrow between components in the import graph for runtime call direction or a deployment boundary.

### The call graph shows where a request goes at runtime

A create-order request usually moves from the outside into a use case, which then calls the storage port. Interface dispatch sends that call to the PostgreSQL adapter wired at startup.

```text
HTTP request → handler → PlaceOrder → OrderStore.Save → PostgresStore → PostgreSQL
```

At runtime, the call moves from the use case to the adapter. That does not conflict with the import graph above: the adapter imports the interface type from the use case, while the use case invokes a value whose concrete type satisfies that interface. Reversing import direction keeps policy from importing detail; it does not remove the need to call the detail when I/O must happen.

### A deployment boundary shows what is packaged and operated together

In this example, `cmd/api`, the handler, use case, and PostgreSQL adapter can all live in one `api` binary; PostgreSQL remains a separate server.

```text
browser ──HTTP──> api binary [handler + use case + adapter] ──SQL──> PostgreSQL server
```

A separate package does not create a service. An interface does not create independent deployment either. Splitting processes also requires a protocol, configuration, lifecycle management, observability, deployment, and a way to handle network failures. The note on [Modular Monoliths and Business Boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/) explores the relationship between modules and services further.

## Layered and hexagonal styles organize the logical view differently

An architectural style defines a vocabulary of components and connectors, plus constraints on how they can be combined. A **layered architecture** arranges responsibilities in layers; in a familiar three-tier version, presentation calls business logic, and business logic calls persistence. The picture is easy to read, but it can suggest that business rules must depend on the database. In a design that reverses dependencies, business logic defines the port it needs; an outer persistence adapter implements that port.

Richardson points out three limits of the simple three-tier picture: one presentation layer can hide the fact that several clients call the application; one persistence layer can hide the fact that the application uses several databases; and an arrow from business logic to persistence can suggest that business rules need a database to run. In a design that lets policy be tested independently, business logic defines the data-access contract and a persistence adapter implements it. A layer diagram is useful only when it reflects the real dependencies; do not infer from the picture that code must import in the same direction as its arrows.

**Hexagonal architecture** describes the logical view around business logic. An inbound adapter receives a request and calls an inbound port; an outbound port describes a capability the logic needs from outside; an outbound adapter implements that port and calls a database, broker, or another service. Several adapters can serve one port. This helps us test policy without starting a database, but does not remove the need to verify adapters, transactions, and real infrastructure semantics.

| View | Arrangement | What to check |
| --- | --- | --- |
| Three-tier layered | Presentation → business logic → persistence | Do the layer arrows reflect the code's actual imports and dependencies? |
| Hexagonal | Business logic in the center; adapters around its ports | Does each interface describe a capability the policy needs, and does its adapter preserve the contract? |

Layered and hexagonal styles describe internal structure; monoliths and microservices describe how deployable components are organized in another view. A service can use hexagonal architecture, and so can a monolith. Hexagonal does not require exactly six adapters or a literal hexagon in the code. The note on [architecture views and decision records](/en/notes/system-design/architecture-views-and-decisions/) explains how to keep views distinct so code structure is not confused with runtime topology.

## Put the contract near the part that needs the capability

The use case needs a way to save an order. It does not need an interface that covers every database table, transaction, and query. The contract should describe the operation the use case needs and the meaning it relies on.

```go
package order

import (
	"context"
	"errors"
)

var ErrInvalidOrder = errors.New("invalid order")
var ErrAlreadyExists = errors.New("order already exists")

type Item struct {
	SKU      string
	Quantity int
}

// Order carries data only; the service owns the rules.
type Order struct {
	ID         string
	CustomerID string
	Items      []Item
}

type OrderStore interface {
	Save(ctx context.Context, order Order) error
}

type PlaceOrderInput struct {
	ID         string
	CustomerID string
	Items      []Item
}

type Service struct {
	store OrderStore
}

func NewService(store OrderStore) *Service {
	return &Service{store: store}
}

func (s *Service) Place(ctx context.Context, in PlaceOrderInput) error {
	if in.ID == "" || in.CustomerID == "" || len(in.Items) == 0 {
		return ErrInvalidOrder
	}
	for _, item := range in.Items {
		if item.SKU == "" || item.Quantity <= 0 {
			return ErrInvalidOrder
		}
	}
	return s.store.Save(ctx, Order{
		ID: in.ID, CustomerID: in.CustomerID, Items: in.Items,
	})
}
```

The code focuses on the shape of the boundary; HTTP response construction is omitted. `Order` and `Item` are plain data. The service owns validation under this repository’s convention: model, entity, and DTO types contain no business logic. A real application’s inputs and invariants must match its domain rules; this example does not replace authorization, pricing, inventory, or duplicate-request handling.

The interface lives in `order` because that is the consumer that needs the ability to save. The PostgreSQL adapter depends on `order` to satisfy the contract. If we declare a giant interface in a `database` package and require every consumer to use it, the interface may include operations a use case does not need and let database changes affect more code.

For this example, the contract means that `Save` returns `nil` only after the order and its item rows have committed; a duplicate order ID returns `ErrAlreadyExists`; other failures provide enough information for the caller to act without making `order` depend on a driver error type. If commit succeeds but its response is lost, the caller may still not know the outcome; the current contract does not resolve that uncertainty.

## The composition root connects the parts without moving policy outside

One startup location reads configuration, creates the database connection, builds the adapter, creates the service, and attaches the service to a handler. This is where code may see both policy and detail in order to connect them.

```go
store := postgres.NewOrderStore(db)
orders := order.NewService(store)
handler := httpapi.NewOrderHandler(orders)
```

This does not require a dependency-injection framework. The composition root creates implementations and passes them into the consumer. If wiring stays in `cmd/api`, changing the adapter does not force the `order` package to know PostgreSQL configuration or the driver name. If startup logic is scattered through business code, the boundary may exist on a diagram but be hard to control in the repository.

A boundary also has to preserve the meaning of data. The handler turns JSON into use-case input; the adapter turns `Order` into commands that fit the schema. We should not pass `*sql.Rows`, a driver-specific error type, or an HTTP DTO into the core merely to save a few mapping lines. Conversely, we do not need a new struct for every function if the data and its meaning are truly the same.

## An adapter implements the contract in the language of infrastructure

`PostgresStore` can begin a transaction, write the order row, write its item rows, commit, and map driver errors to errors allowed by the contract. It imports `order` to use `Order` and implement `OrderStore`; `order` does not import the PostgreSQL package. If two orders with the same ID are not allowed, the `order` package can define `ErrAlreadyExists`; the adapter maps the engine’s unique-constraint violation to that error. The database still has to enforce uniqueness so two concurrent requests cannot both pass an earlier check before writing.

```go
// Illustrative shape; table names, schema, migrations, and error handling
// must match the application's actual database.
func (p *PostgresStore) Save(ctx context.Context, o order.Order) error {
	tx, err := p.db.BeginTx(ctx, nil)
	if err != nil {
		return mapPostgresError(err)
	}
	defer tx.Rollback()

	if err := insertOrder(ctx, tx, o); err != nil {
		return mapPostgresError(err)
	}
	for _, item := range o.Items {
		if err := insertItem(ctx, tx, o.ID, item); err != nil {
			return mapPostgresError(err)
		}
	}
	if err := tx.Commit(); err != nil {
		return mapPostgresError(err)
	}
	return nil
}
```

`insertOrder`, `insertItem`, and `mapPostgresError` stand for implementations tied to the schema and driver; they are not library functions. The mapper must recognize the order ID’s unique-constraint violation specifically; it should not turn every uniqueness error into `ErrAlreadyExists`. `defer tx.Rollback()` cleans up if execution exits before commit; after commit, rollback cannot undo committed data. This code has not been run and does not prove that a transaction, schema, or error mapping is correct for any particular system.

If an order consists of a header and several items, the contract can say that `Save` succeeds only when the group is committed together. The adapter uses a transaction to meet that contract. Business policy does not need to know SQL, but the system still needs to decide where to enforce invariants: some rules belong in the service, while uniqueness or data constraints should be enforced by the database to protect against concurrent requests.

## Changing databases means checking the contract, not renaming a driver

The use-case input is order O-42 for customer C-17, with SKU-A at quantity 1 and SKU-B at quantity 2. Before storage, the service checks that the order ID and customer are present, the item list is nonempty, each SKU is present, and each quantity is greater than zero. The input passes these checks, so the service sends an `Order` to `OrderStore.Save`.

| Step | Component | State / result |
| --- | --- | --- |
| 1 | HTTP handler | Maps request JSON to `PlaceOrderInput` |
| 2 | `Service.Place` | Checks the rules above; valid input produces an `Order` |
| 3 | `OrderStore.Save` | Receives SKU-A × 1 and SKU-B × 2; the contract requires storing the order as one unit |
| 4 | `PostgresStore` | Writes the header and items in a transaction and commits |
| 5 | Handler | Returns success only after the use case receives `nil`; maps errors to the HTTP contract |

Now change one condition: SKU-B has quantity 0. The service returns `ErrInvalidOrder` before calling `OrderStore.Save`, so the adapter sends no write to the database. This result does not depend on PostgreSQL or MySQL; the service enforces the policy. If the adapter is still called, validation is in the wrong place or the implementation no longer matches the flow above.

When we move from PostgreSQL to MySQL, the adapter, driver, SQL, migrations, and composition root are expected to change. `Service.Place` needs to change only if the contract or user-visible behavior changes too. Still, we must check these details instead of assuming the databases behave identically:

- schema types, defaults, constraints, and migrations;
- whether transactions preserve the boundary that writes the order and all its items together;
- whether a duplicate-key error maps to the same business result;
- whether queries, result ordering, locking, and isolation differ where the application relies on them;
- when a write counts as successful, plus backup, restore, and failure recovery.

The `Save` contract lets us state what must be preserved. It does not prove that a new implementation satisfies it. Appropriate checks may include use-case tests with a fake store for policy, contract tests against adapters, and integration tests with the actual database for transaction and migration behavior. This note only describes such checks; the example code and tests have not been run.

If the client loses its connection just as commit happens, the adapter may not know whether the database committed; the caller should not infer the outcome from a timeout either. Reversing dependency direction does not solve an unknown result, idempotency, or retry. Those require separate design against the request and database contracts.

## “Plug-in” means replaceable after doing the work it requires

Chapter 25 uses FitNesse as a case study to show how a boundary can keep options open across several stages of development.

The “Download and Go” rule required users to download only one JAR. Because a bare-bones web server was simple enough to write, the team built a minimal one instead of choosing a framework early. For data, they defined `WikiPage` for finding, reading, and saving pages. They did not implement those operations at first; for the first three months, the team only translated wiki text into HTML and used `MockWikiPage` with stubbed storage. When they needed runtime state, `InMemoryPage` used a hash table. The team added features this way for about a year and completed the first version, although it still could not save work outside memory. Later, `FileSystemWikiPage` moved data to files. The team had considered MySQL but deferred the choice; after about 18 months without a database, they concluded that files were sufficient and abandoned MySQL. A customer still needed MySQL, so they wrote an implementation using `WikiPage` and had the system running the next day. The team distributed that option for a while, then removed it because nobody else needed it; eventually the customer stopped using it too. The case shows how a boundary keeps an option practical without requiring the team to maintain every adapter forever.

During those 18 months without a database, the team avoided schema, query, database-server, password, and connection-timeout issues; tests also ran quickly because no database had to start. In return, persistence-dependent work could not be completed until an implementation existed. This outcome fit FitNesse’s scale and requirements; it is not a target or recommendation for every project.

The plug-in idea also applies to the GUI. It could be web-based, client/server, SOA-based, a console, or another interface. The database adapter could also use Oracle, MySQL, Couch, Datomic, files, or another technology; these are the book’s examples of deferred choices, not a promise that they have the same semantics or cost. Replacing a web interface with a client/server interface might still require changes to how it communicates with business rules; the boundary makes the change practical, not necessarily small or adjustment-free. The book’s footnote says FitNesse later added Velocity, showing that postponing a framework choice does not forbid adding a framework later.

A contract should describe the capability policy needs today instead of guessing every future implementation. Replacing a database still means translating the contract to a new schema and engine; differences in transactions, data types, or queries may require an adapter change or a clearer use-case requirement. Defer a detail only while performance, consistency, security, cost, and operations do not force the choice. A boundary reduces a decision’s reach; it does not erase the decision or its cost.

## Choose components by cohesion and reasons for change

The chapter on component principles describes competing pressures when grouping or splitting software: parts that change for the same reason may belong together; parts used and released together may be grouped; but callers should not be forced to depend on parts they do not use. The answer depends on who uses the code, who releases it, and which parts must change together.

In our example, order-acceptance policy and item validation form a business part with a shared reason to change. SQL details and database error mapping belong together in the adapter because they change with the schema, driver, or engine. The HTTP handler belongs to the transport boundary. These packages may live in one Go module and one binary; we should not turn each one into a service just to add more boxes to a diagram.

In Go, a package is a source import unit, a module is commonly a version/release unit, and a binary/process is a runtime and deployment unit in many projects. They may align, but they do not have to. Choose a boundary in the graph that needs control. [Package Cohesion and Dependencies in Go](/en/notes/go/packages-cohesion-and-dependencies/) explains the book’s component principles more deeply and why class/module measures should not become an interface quota for Go.

## Signs that an abstraction is hiding a problem

An interface is worth keeping when it names a capability, a policy uses it, and an implementation may change while preserving the same contract. If `OrderStore` has 60 methods but each use case needs only two, it no longer expresses the needed ability clearly. If we create the interface before a caller or a concrete reason to change exists, it may be structure we must maintain without protecting anything.

An adapter should not pretend that the database has no effect. If a use case requires atomicity between an order and its lines, the contract must say which operation is one unit. If a business requirement depends on a particular query, we must ask whether it is a detail or a quality attribute/semantics of the use case. Separating SQL from policy does not separate truth from the place that can enforce it.

| Signal | Question to ask |
| --- | --- |
| The use case imports a driver or HTTP type | Can an adapter translate this detail at the boundary? |
| Many packages change together even though the contract did not | Is the boundary grouping or separating parts according to the reasons they change? |
| An interface repeats one implementation without an independent need | What does the current indirection protect? |
| Changing databases requires changing policy | Is the contract missing behavior the policy truly relies on? |
| A rule is checked differently in an HTTP handler and a worker | Do the transports call the same use case? |
| A service is split out only because it has a package/interface | Is there an independent deployment, scaling, ownership, or fault-boundary need? |

A good boundary makes clear where translation happens and who owns it. It does not hide the fact that the two sides must still agree on contracts, data, and timing.

## Check yourself: change the database while keeping order behavior

The service receives order O-42, with customer C-17 and two item lines. The system moves from PostgreSQL to MySQL. The current contract requires a successful save only after the header and all items commit; a duplicate order ID must produce the same business error for the caller. What should we check?

**Answer:** Keep the policy that checks customer ID, items, and quantities in `Service.Place`; it does not need to know the engine. Write a MySQL adapter that performs the atomic write, maps duplicate-key errors to the same contract error, and wire the adapter in the composition root. Migrate the schema and check data types and transaction semantics on MySQL; run suitable use-case, adapter-contract, and integration checks. If MySQL cannot preserve a business guarantee with the current design, revise the contract or implementation before moving traffic. The interface shows the connection point; it does not establish equivalence.

**Transfer question:** A team proposes moving `OrderStore` into an independent microservice because “we already have an interface.” The interface is currently called inside the same binary. What else must be true for that deployment boundary to help?

**Answer:** There must be a reason for independent operations or ownership; a stable protocol for saving orders; authentication, timeouts, retries, and handling of unknown outcomes; separate observability, configuration, deployment, and recovery; and decisions about data and transactions after the call crosses the network. Inside one binary, failure is an in-process call. After a split, network failures and partial availability become part of behavior. A Go interface does not create these network contracts.

## Read next

- [Ports, Adapters, and Data Boundaries in Go](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) — follows DTOs, a use case, a port, an adapter, and data through one request.
- [SOLID and Dependency Inversion](/en/notes/fundamentals/solid/) — explains dependency direction and the limits of DIP.
- [Modular Monoliths and Business Boundaries](/en/notes/system-design/modular-monolith-and-business-boundaries/) — distinguishes modules, contexts, and services.
- [Bounded Contexts and Data Ownership](/en/notes/system-design/bounded-contexts-and-domain-ownership/) — identifies who owns rules, models, and data.

## Sources and scope

- Robert C. Martin, *Clean Code, Second Edition*, Ch.20, “Component Principles,” PDF pp.405–432: component history, deployment granules, cohesion/coupling, and how the principles affect grouping. The Go package-cohesion note is the primary explanation of REP, CCP, CRP, ADP, SDP, and SAP; this note reuses the part needed to consider system-level boundaries. Go packages, modules, and binaries are not treated as the same unit.
- Robert C. Martin, *Clean Code, Second Edition*, Ch.25, “Architectural Boundaries,” PDF pp.496–502: why and when to draw boundaries; business-rules/GUI/database boundaries; interface on the business-rules side and implementation in an adapter; plug-in architecture; FitNesse case study; and the Dependency Rule of Architecture. Diagrams on PDF pp.497–500 and the p.501 footnote were visually checked.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.67–70: an architectural style as a vocabulary of components/connectors and constraints; layered architecture, its limitations when its three tiers imply dependency direction, and hexagonal architecture with ports/adapters. This adds context for the logical-view comparison; it does not replace the Clean Code material on dependency inversion.
- Repository convention in `AGENTS.md`: model/entity/DTO types contain plain data; validation, state transitions, and business rules live in services/use cases. This is an adaptation for this repository, not a Go requirement or a verbatim interpretation of *Clean Code*.

