---
title: "SOLID: designing boundaries for change"
category: "Fundamentals"
tags: ["solid", "clean-code", "design-patterns", "architecture"]
description: "Learn the five principles through one Go payment flow, from reasons to change to contracts, interfaces, and dependencies—without splitting types mechanically."
updated: 2026-11-28
translationKey: "fundamentals/solid"
---

Order `O-17` needs to collect USD 12,500 cents. The system uses payment gateway A today; next month, operations wants to add gateway B because some customers in a new region cannot use A. The order policy stays the same, but if order rules, provider HTTP codes, response decoding, and email rendering all live in one function, a small change can reach unrelated parts of the system.

SOLID gives us five questions for following those boundaries: what changes, and at whose request; which variation point truly needs extension; which promises may a caller rely on; which operations does each caller need; and which details does the policy depend on? The five letters are not a list of types that must be created. An abstraction helps only when we can point to a contract or a direction of change that it protects.

Martin’s Chapter 19 is an abridged and edited excerpt from *Clean Architecture*, intended as a quick reference rather than a substitute for deeper study. He compares clean code to well-made bricks: architecture cannot rescue poor bricks, but good bricks can still be assembled into a tangled system. SOLID concerns how groups of functions and data are arranged and connected at the module-design level—above an individual function, below principles for components and architecture. Here, a “class” simply means a coupled grouping of functions and data; the principles also apply when a system calls that grouping a module or package. Good structures at this level should tolerate change, be easy to understand, and be reusable in other systems. Well-designed modules can still form a poor system, so the book continues to component and architectural principles later.

Martin says he began assembling these design principles in the late 1980s while debating on Usenet; the group changed before stabilizing in the early 2000s. In his account, Michael Feathers noticed around 2004 that rearranging the initials of the five principle names would spell “SOLID.” This is the author’s history of the name, not a reason to create a mandatory type for every letter.

Both books use Java examples; this article keeps their design reasoning but translates the main example into Go. This repository requires model/entity/DTO types to contain data only, with business rules in services/use cases. Therefore `PaymentOrder` holds data; `Checkout` checks its conditions and calls a payment capability. This is only a USD charge boundary, not a complete payment flow: order persistence, database transactions, duplicate-request protection, and reconciliation are outside the fragment.

The code fragments assume the application supplies a valid `PaymentCharger`; constructing the SDK client, loading configuration, and checking for a nil dependency at the composition root are not implemented here.

```go
package checkout

import (
	"context"
	"errors"
)

type PaymentOrder struct {
	ID          string
	AmountMinor int64 // For this USD example, the minor unit is a cent.
	Currency    string
}

type ChargeRequest struct {
	OrderID     string
	AmountMinor int64
	Currency    string
}

type Receipt struct {
	ProviderReference string
}

var (
	ErrInvalidAmount         = errors.New("payment amount must be positive")
	ErrUnsupportedCurrency   = errors.New("currency is not supported")
	ErrPaymentDeclined       = errors.New("payment was definitively declined")
	ErrPaymentOutcomeUnknown = errors.New("payment outcome is unknown")
)

// PaymentCharger is the contract the use case needs from a payment gateway.
type PaymentCharger interface {
	Charge(context.Context, ChargeRequest) (Receipt, error)
}

// PaymentOrder contains data only; Checkout owns the processing rule.
type Checkout struct {
	charger PaymentCharger
}

func NewCheckout(charger PaymentCharger) Checkout {
	return Checkout{charger: charger}
}

func (c Checkout) Pay(ctx context.Context, order PaymentOrder) (Receipt, error) {
	if order.AmountMinor <= 0 {
		return Receipt{}, ErrInvalidAmount
	}
	if order.Currency != "USD" {
		return Receipt{}, ErrUnsupportedCurrency
	}
	return c.charger.Charge(ctx, ChargeRequest{
		OrderID:     order.ID,
		AmountMinor: order.AmountMinor,
		Currency:    order.Currency,
	})
}
```

The `Charge` contract in this example needs to be described beyond its signature: it returns `nil` and a `Receipt` when the provider confirms the charge; `ErrPaymentDeclined` only when the charge is known to have been rejected; and `ErrPaymentOutcomeUnknown` when we do not know whether the provider processed it. An adapter converts the provider’s request format and SDK errors into this contract. The Go compiler can check the method set, but it cannot prove that an adapter interprets a timeout or payment result the way its caller expects.

We will keep order `O-17`, the amount, currency, and contract constant across all five principles. That makes it possible to see what changes when the gateway changes and which business promises must remain intact.

For input `O-17 / 12,500 USD`, both checks in `Pay` pass. If gateway A returns `Receipt{ProviderReference: "A-91"}` with `nil`, `Checkout.Pay` returns that receipt to its caller. When adapter B replaces it and returns `B-44` under the same contract, the caller can handle success as before; only the integration detail changed. Updating the persisted order state happens in the order workflow, which is outside this fragment.

## S: group work that changes for the same reason

The **Single Responsibility Principle** does not mean a type may have only one method, and it is not the lower-level “one function does one thing” rule used when extracting a long function. Martin traces its wording from “one reason to change,” through “one user or stakeholder,” to “one actor.” An actor is one person or a group of people who need the system to change in the same direction; a module should be responsible to one actor. A module is a cohesive set of functions and data, and cohesion is the force that holds together code serving that actor. For example, the finance team may change the conditions under which an order can be charged; an integration team may need to change request signing when the provider changes its API. Those requests do not necessarily belong in the same block of code.

### Employee: one shared function can connect two actors

In the book’s payroll example, `Employee` has `calculatePay`, `reportHours`, and `save`. The three behaviors serve accounting reporting to the CFO, human resources reporting to the COO, and DBAs reporting to the CTO.

| Behavior | Actor in the example | Rule they may want to change |
| --- | --- | --- |
| `calculatePay` | Accounting / CFO | How pay and regular hours are calculated |
| `reportHours` | Human resources / COO | How work hours are reported |
| `save` | DBA / CTO | How employee data is stored |

The risk appears when `calculatePay` and `reportHours` both call `regularHours`. The CFO wants to change how non-overtime hours are calculated for payroll, but HR uses that same number for another purpose. A developer tests the change with accounting and deploys it; the HR report silently changes too and now contains incorrect numbers. In Martin’s story, this costs the organization millions of dollars in budget. It is an illustration of shared code connecting two actors, not a rule that every repeated fragment must be split.

One solution in the book creates `PayCalculator`, `HourReporter`, and `EmployeeSaver`, all reading a plain `EmployeeData` structure without knowing about one another. This makes it harder for a change to one behavior to leak into another actor’s work; the cost is constructing and tracking three objects. An `EmployeeFacade` can centralize their construction and delegation. Martin also offers the option of keeping the most important business rule close to the data and using `Employee` as a facade for secondary behaviors; he notes that each resulting class can still contain many functions, rather than one class per function.

In this repository’s Go adaptation, `EmployeeData` should remain a plain data struct. Services/use cases own payroll calculation, reporting, or persistence; the startup package wires components that need to work together. The implementation can differ from Java while preserving the question: can one actor change a rule used by another actor through shared code?

`Checkout.Pay` coordinates the amount policy and calls the payment capability. It does not need to know how the SDK encodes HTTP. The gateway adapter converts `ChargeRequest` to the provider’s format, then maps the provider’s response and errors into results the use case understands. If the email template changes, email presentation has a separate reason to change; HTML does not belong in the payment adapter.

Separating boundaries does not make every change touch only one file. If the policy starts to allow another currency, the rule in `Checkout` and its verification must intentionally change. SRP helps avoid grouping independent reasons to change; it does not promise that every request changes exactly one module.

Splitting too aggressively also has a cost: more names, dependencies, navigation, and concepts to understand. If two parts always change together, splitting them may not create a useful boundary. Identify who requests the change before concluding that you need another type or package.

This principle appears at higher levels too: Martin calls its component-level counterpart the **Common Closure Principle**; at the architectural level, boundaries can form around axes of change. Later chapters develop these ideas. For now, an actor is a useful way to find the code that should change together.

## O: extend at a variation point with a real reason

The **Open–Closed Principle** encourages adding a new implementation while reducing edits to stable policy. Martin credits Bertrand Meyer with coining the principle in 1988; the footnote points to *Object-Oriented Software Construction*, p.23. In this example, if `Checkout` contains `switch providerName` and builds each SDK’s request itself, every new gateway expands that branch. A new adapter can satisfy `PaymentCharger` while `Checkout.Pay` keeps the same flow.

### Financial report: add a presentation without coupling it to calculation

Martin asks us to imagine a web page that displays a scrollable financial summary, with negative numbers shown in red. Stakeholders now want the same data in a black-and-white printed report with pagination, page headers and footers, column labels, and parentheses around negative values. The question is not whether new code is needed—it is—but how much existing code must change. A good architecture tries to keep unrelated changes to a minimum, ideally close to zero.

The diagram on p.388 separates the flow into financial data → an analyzer that produces reportable data → two presentation processes for web and print. This is SRP: calculating the data to report and presenting it are separate responsibilities. DIP then organizes dependencies between them so a new reporter does not force the calculation to change.

### The report diagram: protect policy through dependency direction

The continuation on p.389 turns the report flow into components: a `Controller`, an `Interactor`, a `Database`, and `Presenter`/`View` pairs for the screen and printed report. Read the diagram’s notation carefully: `<I>` marks an interface, `<DS>` a data structure, open arrowheads show use relationships, and closed arrowheads show implementation or inheritance. `FinancialReportController` sends a request to `FinancialReportGenerator` through the `FinancialReportRequester` interface; after preparing report data, the Interactor calls the `FinancialReportPresenter` interface to deliver the response to the screen or print presenter. The generator works with `FinancialEntities` through `FinancialDataGateway`; the database side contains `FinancialDataMapper` and `FinancialDatabase`. Screen and print presenters build their respective view models and pass them to `ScreenView`/`PrintView`; the concrete views are web and PDF. This structure separates business calculation and data from how a person sees or prints the report. These arrows describe **source-code dependencies**: if A points to B, A’s source mentions B by name; B need not know A exists. This is not necessarily the runtime call direction.

Component boundaries are crossed in one direction. Arrows point toward the component that should be protected from change: if A must remain stable when B changes, B should depend on A. The `Interactor` contains the highest-level business rules and policy, so changes to the database, controller, presenters, or views should not force it to change. The `Controller` can still be central to presenters and views, while a presenter is more stable than a view. This creates a hierarchy: central policy sits above peripheral presentation and storage details.

Some interfaces in the diagram solve two different problems. `FinancialDataGateway` inverts the dependency that would otherwise run from the `Interactor` to the database; `FinancialReportPresenter` and the view interfaces create similar boundaries. `FinancialReportRequester`, however, mainly hides the `Interactor`’s internals from the `Controller`. Without it, the controller could acquire a transitive dependency on `FinancialEntities` that it does not directly use. That is a different purpose from dependency inversion: **inversion** protects policy from details; **information hiding** keeps a caller from learning what it does not need. Martin connects these unnecessary transitive dependencies to ISP and the Common Reuse Principle (CRP).

In Go, a use-case package may declare the interface for the capability it needs; database and presenter adapters can satisfy that contract; the startup package wires the pieces together. This is an adaptation, not a requirement to reproduce every component or interface from the Java diagram. Ask which change needs isolation, which contract each caller needs to know, and whether the import direction keeps policy independent. The chapter’s OCP conclusion is to partition functionality by how, why, and when it changes, then arrange components in a hierarchy so lower-level changes have less impact on higher-level components.

```go
// Assume the adapter has already been built with application configuration.
// The application composition package selects it at startup.
checkout := NewCheckout(primaryGatewayAdapter)
```

When configuration switches to adapter B, the composition root changes the supplied object. The use case still checks amount and currency in the same way. That is the variation being protected; startup configuration of course still has to know which concrete adapter to use.

OCP does not mean existing code is never changed. If the product starts supporting EUR, the current USD-only policy must be deliberately updated; if charge results gain a pending state, the contract also needs reconsideration. Extend variation that is expected to recur, rather than building a plugin around every `if`. An interface is worthwhile only when it protects real change without making the call path harder to follow.

Having one adapter today does not automatically make an interface unnecessary; the use case may need a stable boundary that keeps it independent of an SDK. Conversely, predicting “there will probably be a second adapter later” is not enough reason to add an abstraction. Name the change the boundary contains, along with the cost it introduces.

Chapter 3 of *Clean Code* traces this decision through its room-rental example: it first puts stable prices and tax rates in `enum` data to reduce repeated edits, then moves item and bonus variation behind `CatalogItem` and `Bonus` contracts with concrete implementations. Pages 86–90 make that extension point concrete: rooms get a 10% discount for exactly five days, while `CookieBonus` adds cookies only when an order includes both a large room and coffee rented for five days. `RentalOrder` knows less about each item, but `RentalItem` remains shared data that can still pull several parts into a change. See the [consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) for the diagrams, test wiring, and costs of the Java example. This is one response to expected variation in that context, not a reason to build a plugin for every Go branch.

## L: replace an implementation without misleading its caller

The **Liskov Substitution Principle** asks whether a new implementation preserves what callers are entitled to rely on. Barbara Liskov stated the substitution property in 1988: if replacing an object with another object of a subtype leaves the behavior of programs written against the parent type unchanged, the subtype is genuinely substitutable. In the book’s example, `License` exposes `calcFee`; `PersonalLicense` and `BusinessLicense` use different fee algorithms, yet `Billing` does not need to know which one it receives. Matching `Charge(...) (Receipt, error)` is not enough: both adapters must also understand the same currency unit, the meaning of `Receipt`, and the boundary between a definitive rejection and an unknown result.

| Input for O-17 | Gateway A | Gateway B is substitutable when… |
| --- | --- | --- |
| `12,500` cents, `USD` | Returns a receipt when the charge is confirmed | It returns a receipt under the same confirmation condition |
| Amount is zero | The use case rejects before calling the gateway | Gateway B does not require the caller to bypass that check |
| Provider definitively declines | Returns `ErrPaymentDeclined` | Gateway B preserves the meaning of a definitive decline |
| Request times out; charge status is unknown | Returns `ErrPaymentOutcomeUnknown` | Gateway B does not relabel an unknown result as a known failure |

Suppose gateway B only supports bank transfers and returns “request received, waiting for funds.” If the caller interprets `nil` as a confirmed charge, adapter B cannot return `nil` as if the operation were complete. A bank transfer needs a flow with a `pending` state, a callback, or separate reconciliation. Forcing two semantically different payment methods into the same contract will make callers handle them incorrectly.

LSP does not forbid a subtype from returning errors. It requires that failures and preconditions do not break earlier promises. A useful contract can state when the call succeeds, when it definitively fails, when the result is still uncertain, and which data must remain unchanged. With a real payment, a timeout is not evidence that the transaction did not happen; retry and idempotency policy must be designed at a separate scope.

Likewise, a shared repository interface does not make MySQL and PostgreSQL share the same data types, transaction semantics, or error behavior. A contract hides only the differences it describes; engine-specific features may still need separate paths.

The book’s rectangle/square example shows why inheritance alone does not prove substitutability. A `Rectangle` allows width and height to change independently; a `Square` must change both together. A caller sets width to 5, height to 2, and expects an area of 10. If the actual object is a `Square`, setting width to 5 and then height to 2 makes both sides 2; its area is 4, not 10, so the assertion fails. The caller must add an `if` to ask whether the object is a square; its behavior now depends on the concrete type and will need another edit when a new subtype appears. Martin therefore calls an LSP violation a latent OCP violation.

The book broadens LSP beyond inheritance: it applies to interfaces and implementations, including multiple services that expose the same REST API. In the taxi example, a company may disagree about the meaning of the `destination` field; when Acme sends `dest`, the aggregator cannot plug that service in as though it honored the same contract. An `if` keyed by hostname (`acme.com`) makes dispatch policy depend on provider details. Martin also warns that embedding a provider name directly in code can create hard-to-trace errors and security risks. Branding is a fragile key if a company renames itself or systems are consolidated.

The book’s table illustrates two URI formats: Acme uses the `dest` field, while the other companies use `destination`.

| Company URI | Dispatch pattern in the example |
| --- | --- |
| `Acme.com` | `/pickupAddress/%s/pickupTime/%s/dest/%s` |
| Other companies (`*.*`) | `/pickupAddress/%s/pickupTime/%s/destination/%s` |

The book shows how the cost can grow: it proposes moving dispatch rules into configuration looked up by URI, with one format for Acme and a default format for other companies. That removes the hard-coded branch from the caller but adds a configuration database, a rule-selection mechanism, and operational state to maintain. The lesson is not that every difference needs a framework; first make the contract explicit and verify it. If an adapter must use a different field name, translate it at the adapter when the meaning is equivalent. If services truly have different semantics, represent that difference in the contract instead of pretending they are interchangeable.

## I: each caller depends only on the capabilities it uses

The **Interface Segregation Principle** looks at an interface from the client’s point of view. The book opens with three users that call `op1`, `op2`, and `op3` respectively on one `OPS` class. In a language such as C++, `User1`’s source still depends on the declarations of `op2` and `op3`; changing `op2` may force User1 to rebuild and redeploy even though it never calls that operation. Martin’s footnote says Java and C# are subtler: their compilers track declaration changes rather than file dates alone. The general lesson is that unused dependencies can spread the impact of change; the next part of the example segregates operations by client.

In this flow, `Checkout` only needs to charge, so `PaymentCharger` exposes only `Charge`. It should not require every adapter to implement `Refund`, `Reconcile`, or `CloseBatch` when this use case never calls those operations.

Refunds may need a different capability; reconciliation may need a separate reader. One provider may satisfy several interfaces, but that does not require a payment use case to depend on every provider capability. Conversely, if two methods are always used together by a group of callers as one cohesive contract, splitting them just to make an interface “as small as possible” can make their relationship harder to see.

Go checks interfaces by method set: a type with the required methods satisfies the interface without declaring `implements`. That means the calling package is often a good place to describe the capability it needs; an adapter can satisfy it without making the use case import the SDK package. This is a language rule plus a useful organizational direction, not a requirement that every interface have exactly one method. [The Go interfaces note](/en/notes/go/interfaces/) explains method sets and interface placement in more detail.

### Split operations around each caller

The diagram on p.397 turns `OPS` into three small contracts: `U1Ops` exposes only `op1`, `U2Ops` only `op2`, and `U3Ops` only `op3`; `OPS` can implement all three. `User1` now compiles against `U1Ops` rather than the `OPS` name and unrelated operations. A change to `op2` no longer forces User1 to rebuild/redeploy if the `U1Ops` contract stays unchanged.

Martin distinguishes the impact by language. In C++, included declarations create source dependencies and can trigger recompilation/redeployment; in Java/C#, the compiler tracks individual declarations, so an implementation change need not affect a client if the declaration stays the same. In Ruby/Python, interfaces are inferred at runtime instead of being declared in source; Martin treats the lack of declared dependencies as one reason dynamic systems have less source coupling. This is an observation about dependency and build impact, not a claim that dynamic programs have no contracts or cannot fail at runtime.

The example shows that ISP is not just a rule to “make interfaces have fewer methods.” The deeper question is whether a module brings along capabilities, dependencies, or risks a caller does not need.

### Do not inherit dependencies you do not need

Martin expands ISP from operations to whole modules. Suppose system `S` uses framework `F`, and `F` is bound to database `D`. If `D` has a feature that `F` does not use, changing that feature may still force `F` and then `S` to redeploy; a failure in the feature may also propagate through the framework into the system. Unnecessary dependencies can therefore bring baggage in release cadence as well as failure.

The author’s summary is: **do not depend on things you do not need**. This bridges ISP to the Common Reuse Principle (CRP), developed in Chapter 20. When choosing a library or package, ask not only whether its API has operations you do not use, but also which dependencies, changes, and failures it brings that your use case does not need.

## D: keep policy independent from the specific SDK

The chapter opens DIP with James Grenning’s reminder to depend on what you control instead of letting an uncontrolled dependency control you. The **Dependency Inversion Principle** concerns source dependency direction: stable policy should not directly import details that change more often. `Checkout` accepts `PaymentCharger`; the adapter depends on the application’s request and receipt types before calling the external SDK. The application’s startup package can see both sides and connect them.

At runtime, calls still move from `Checkout` to the adapter and then the SDK. “Dependency inversion” does not mean the runtime call flow must point in reverse. What is inverted is the compile-time relationship and the ownership of the contract: business code does not need an SDK name to describe the capability it requires.

`NewCheckout(primaryGatewayAdapter)` uses **Dependency Injection**: the caller supplies a dependency to the use case. DI is a way to pass an object; it does not automatically make the design follow DIP. If an interface merely wraps an SDK without protecting a contract or a reason to change, it only adds another layer of indirection.

### From flow of control to dependency inversion

Martin describes programs in the 1960s and 1970s as commonly having source-code dependencies follow the flow of control: a high-level module calls a low-level module and therefore imports its name. Polymorphic interfaces let the two directions separate: `HL1` still calls function `f` implemented by `ML1`, but the call goes through interface `I`; `ML1` implements `I`, so its source dependency points from the detail toward the abstraction, against the runtime flow. The caller no longer has to import the implementation module directly. Martin treats the ability to redirect a problematic dependency by inserting an interface as an important form of design control.

In the plug-in example, `BusinessRules` declares the abstractions; both `UI` and `Database` depend on and implement interfaces owned by the policy side. Source-code arrows point from lower-level modules toward higher-level modules. Martin argues that flexible designs make dependencies refer to abstractions rather than concretions. The same rule applies to Ruby and Python, although it is harder to identify a concrete module in a dynamically typed language; in this discussion, it is the module where the called functions are implemented. In Go, a natural adaptation is for the use-case package to define the interface its caller needs, an adapter package to implement it, and the startup package to wire both sides. Runtime calls still reach the adapter as usual; only compile-time/import direction points toward policy.

### Stable abstractions, volatile concretions

Each change to an abstract interface requires its implementations to be updated; internal implementation changes usually do not require interface changes. Interfaces are therefore generally less volatile than implementations. Designers should keep contracts stable and add capability in implementations when that does not require callers to change. Martin uses `String` and platform facilities as examples of stable concretions that are reasonable to depend on; the target is volatile concretions under active development. This is not a rule to “never import a concrete type.”

His four warnings can be read as questions to consider when code changes:

1. Does policy refer directly to a concrete class/module that changes often, when it could depend on a stable abstraction?
2. Does it inherit from a volatile concretion, creating a tighter dependency than composition or a contract would?
3. Does it override a concrete function whose implementation depends on parent details that the subclass still inherits?
4. Does the name of a volatile concretion leak into high-level policy?

These are warnings to weigh, not absolute laws. Martin says slavish compliance can create an explosion of interfaces no one needs; ignoring the warnings entirely can make software rigid and tangled. Add abstractions gradually when real changes call for them, and use a trusted test suite to make dependency inversion safer.

### Where should object creation depend on a concrete type?

Constructing a concretion creates a source dependency by itself: code that calls its constructor must know its concrete type. When policy must use `Service` without knowing `ConcreteImpl`, the book’s Java example introduces `ServiceFactory` with `makeSvc()`. The application calls the factory interface; `ServiceFactoryImpl` creates `ConcreteImpl` and returns it as `Service`. The footnote points to the GoF Abstract Factory pattern (1995). The book notes that avoiding a dependency on a concretion can require an abstraction for object creation, commonly an Abstract Factory in its Java example. A factory is useful when it isolates a real implementation-creation decision; if the composition root already knows the concrete adapter at startup, an ordinary constructor/factory function may be enough.

The curved line in the diagram is an architectural boundary between abstract and concrete. All source-code dependencies cross it toward abstraction; runtime flow crosses in the opposite direction. Concrete code still has necessary dependencies, so the book gathers them into a small number of implementation components—often a `main`/composition root—instead of spreading them through policy. The example puts `ServiceFactoryImpl` in `main` and stores the interface globally; footnote 6 defines `main` as the function the operating system invokes when the application first starts. For this repository’s Go code, read that as a diagram of roles: startup creates the concrete adapter and passes it explicitly to services/use cases. There is no need to copy the global state.

Martin connects this boundary to the “Dependency Rule” in later architecture chapters: the boundary can take different shapes, but source dependencies still point toward the abstract/policy side.

In Chapter 3’s architecture diagram, dependencies that cross the boundary between low-level details and high-level policy point toward the policy. Yet `RentalItem` remains a concrete data type understood by several modules; the author notes that changing it could force much of the system to be recompiled and leaves that problem for later. Page 94 calls the two components independently deployable when each sits in its own JAR, but that promise does not remove coupling through shared data. Page 95 also notes that extra modules and indirection add a cognitive price and may add dispatch cost; these are trade-offs in the Java example, not a claim about Go performance. DIP therefore isolates some changes without removing every coupling or cost. The [consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) explains those diagrams and the limits of the Java example.

This also clarifies the Head First principle “program to an interface.” In Java, the book uses an interface or supertype so a caller is not locked to a concrete class. In Go, an interface describes a method set and is satisfied implicitly; the caller should declare the capability it needs. The common idea is that callers depend on promised behavior, not implementation details.

## Design principles behind SOLID

The first chapter of *Head First Design Patterns* starts with a small change: adding `fly()` to the `Duck` class makes rubber ducks fly too. Editing the base class seems local, but the effect spreads to subclasses that should not have that behavior. Adding only `Flyable` can also make each flying type repeat its implementation. This leads to a useful principle: identify what changes, then separate it from what stays stable.

Three ideas from that chapter relate to SOLID without being identical to it:

- **Separate variation:** keep stable policy in the use case; put provider-specific communication in an adapter.
- **Program to a supertype:** callers know the capability they need while the concrete type can change. In Go, the supertype in this example is the small `PaymentCharger` interface, satisfied implicitly.
- **Favor composition when it fits:** `Checkout` *has* a `PaymentCharger`; it does not inherit from an SDK or adapter. A field lets the composition root select the implementation.

The duck example also reveals the cost of the first attempted fixes. Adding `fly()` to the base class makes rubber ducks fly; overriding it to disable flight for rubber and decoy ducks forces each subclass to know its exception. Adding `Flyable` fixes which types may fly, but a Java interface does not provide shared flight code. If dozens of classes repeat the same behavior, one change must be found and applied in many places; it also becomes harder to see every type’s behavior and to change behavior per instance at runtime. The chapter’s puzzle about characters changing weapons uses the same HAS-A idea: a character holds the capability it currently uses instead of pretending every character is a kind of weapon. The full Strategy implementation and behavior-change trace belong in their own article.

Head First uses the same idea to build **Strategy**: a family of algorithms is encapsulated and can be substituted. When an application needs to change behavior at runtime, the object in use can receive another implementation; that does not mean every Go service should have a setter that replaces its dependency after startup. Choose composition and configuration timing to fit the actual call flow. A pattern is not a library or framework with ready-made code to plug into an application; it describes a structure for a family of problems, which the team must adapt to its own contract. Libraries and frameworks provide concrete implementations that can be linked into a program; some use patterns internally, so pattern knowledge can also make their APIs easier to understand. Flexible designs are not always obvious: patterns distill experience from solving recurring problems; they are not formulas that let a team skip the design work. Pattern names provide shared vocabulary. Saying “we use Strategy” communicates more than a label: it suggests behavior is encapsulated in separate implementations that can be extended or replaced at runtime. When a team shares those qualities, characteristics, and constraints, it can communicate more quickly at the design level, reduce misunderstandings, and help newer developers learn from experienced teammates. But neither OO basics nor pattern names guarantee a good design: designers still need to examine context, limits, and costs. Calling every small function a pattern is “pattern fever,” not reasoned use of SOLID.

At the end of its introduction, the book asks readers to list reasons code changes and suggests two situations: users want new functionality; or a company switches to another database vendor or receives data from another supplier in a different format. Other sources of change are common too: protocols and technologies evolve, or a team understands its system better and wants to improve it. No design removes the need for change; a good boundary only reduces the unrelated parts dragged into the same edit.

## Use SOLID as questions during change

| Sign in the payment flow | Question to ask |
| --- | --- |
| Amount policy and SDK HTTP codes change together | Are independent reasons for change tied together? |
| Every new gateway adds a branch to `Checkout` | Which variation is expected to recur, and does an interface actually keep the use case stable? |
| A new gateway makes `pending` look like a completed charge | Does the replacement preserve the state and error contract? |
| The use case must implement `Refund` even though it only calls `Charge` | Does the interface include operations the caller does not need? |
| `Checkout` must import an SDK to create its client | Does policy depend on a detail, or receive a capability from the composition root? |

**Check your understanding.** Gateway B accepts only bank transfers and returns a `pending` result; the current caller treats a successful receipt as a confirmed charge. Can B be plugged into `PaymentCharger` while keeping the use case unchanged?

No. If the adapter turns `pending` into a successful receipt, the caller receives a false promise. B needs a contract or use case that represents a pending state and later confirmation. We preserve gateway A’s behavior by refusing to force B into the same abstraction; an interface cannot erase business differences.

[The OOP note](/en/notes/fundamentals/oop/) explains objects, data structures, and behavioral contracts; the Go interfaces link above goes deeper into method sets and consumer-side interfaces.

## References

- Robert C. Martin, *Clean Code, Second Edition*, Chapter 19, “The SOLID Principles,” PDF pp. 381–404: the goals of mid-level design, SRP by actor and its payroll example, OCP through the financial-report example, LSP, ISP, and DIP. The chapter is an abridged excerpt from *Clean Architecture*; its p.383 footnote names [PPP02] and “Principles of OOD” for further study, while the p.387 footnote points to *Object-Oriented Software Construction*, p.23, for Bertrand Meyer’s OCP statement.
- Barbara Liskov, “Data Abstraction and Hierarchy,” *ACM SIGPLAN Notices* 23, no. 5 (May 1988): 17–34; cited in Martin, *Clean Code*, 2e, p.393.
- Robert C. Martin, *Clean Code, Second Edition*, Chapter 3, PDF pp. 70–90: the progression from repeated switches to separating policy from `CatalogItem`/`Bonus`, the architecture diagram with dependencies pointing toward high-level policy, and concrete discount/bonus implementations. This Java example illustrates OCP/DIP and the remaining cost of shared data; the Go-specific explanation and the test wiring on pp.91–93 are in the [consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/).
- Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides, *Design Patterns: Elements of Reusable Object-Oriented Software* (1995), the GoF reference named in Clean Code 2e p.403 for Abstract Factory.
- Eric Freeman and Elisabeth Robson, *Head First Design Patterns, Second Edition*, Chapter 1, PDF pp. 39–74: changes in SimUDuck, encapsulating variation, programming to a supertype, composition, Strategy, and pattern vocabulary. The full Strategy code walkthrough belongs in its own article.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types) and [method sets](https://go.dev/ref/spec#Method_sets): language rules for interfaces and method sets.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): guidance on placing an interface in the package that uses it; this is review guidance, not a syntax rule.
