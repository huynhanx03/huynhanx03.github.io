---
title: "Strategy with Functions and Interfaces"
category: "Go"
tags: ["golang", "design-patterns", "strategy", "composition"]
description: "Move from one changing behavior to Strategy in Go: use a function when one call is enough, and an interface when the contract needs a named boundary."
updated: 2026-11-10
translationKey: "go/strategy-functions-and-composition"
---

An order can calculate shipping by delivery zone, by weight, or as free shipping above a subtotal threshold. If all three formulas live inside an order-processing function, that function must understand both the order workflow and which formula applies. Add a fourth policy and we edit the same place that coordinates steps that otherwise stay the same.

This note moves from the design failure in the SimUDuck example in *Head First Design Patterns* to separating a family of policies in Go. We will trace the same shipment through three formulas, change one condition to check the result, and compare functions with interfaces. You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [Go interfaces](/en/notes/go/interfaces/).

The code blocks are connected illustrative fragments. They have been reasoned through but not run. They assume the service receives decoded input, money uses the same cent unit throughout, the delivery zone has already been normalized, and policy configuration is loaded during startup. Data structs hold fields; validation and calculations belong to a service or policy service, not a model.

## Adding behavior to a base class can change unrelated subclasses

The first chapter of *Head First Design Patterns* begins with an application that has several kinds of ducks. A `Duck` class holds common behavior such as display and quacking; concrete kinds inherit from it. When the product needs ducks to fly, adding `fly()` to `Duck` looks like a one-place change. But rubber and decoy ducks inherit that method too, even though they cannot fly.

A design pattern records experience with a recurring kind of design problem. What we reuse is a way to recognize the problem, the roles in a solution, and why those roles work together; we do not transplant a class hierarchy or a block of code into a new system. A pattern helps only when the current problem and constraints are similar enough. Understand the situation first, then adapt the solution to the structure of the program at hand.

We could override `fly()` to do nothing in every non-flying kind. That avoids the immediate wrong behavior, but every subclass must remember to add the right override. Add another behavior or another duck and the exceptions spread. A `Flyable` interface helps identify which kinds can fly, but in the book’s Java example, an interface only declares a promise; many ducks may still have to repeat the same implementation.

The chapter’s self-check confirms four costs of using subclasses for behavior: duplicated code, difficulty changing behavior at runtime, difficulty seeing all behaviors across duck types, and changes that can unintentionally affect other ducks. The two distractors are “we can’t make ducks dance” and “ducks can’t fly and quack at the same time”; neither is a real design limitation.

The problem is not that inheritance is always wrong. The problem is putting behavior that changes often into the same structure used to represent stable traits. Editing `Duck` affects unrelated kinds, while changing how flying works may require edits across many classes.

## Separate what changes and delegate to it

Rather than having each subclass implement flying and quacking, the book identifies two variation families: flying behavior and quacking behavior. Each family has its own contract and multiple implementations. A `Duck` holds references to the behaviors it currently uses and delegates `performFly()` or `performQuack()` to them.

This is **composition**: an object has a capability it uses. In the book, a `Duck` has `FlyBehavior` and `QuackBehavior`; the weapon puzzle requires each `Character` to use one `WeaponBehavior` at a time and allows it to switch weapons at any point during the game. The exercise also asks where `setWeapon()` belongs.

The chapter’s answer uses `Character` as the abstract superclass of `King`, `Queen`, `Knight`, and `Troll`. `Character` holds one `WeaponBehavior`; `setWeapon()` belongs on that superclass, and `fight()` calls `useWeapon()` on the current weapon. `WeaponBehavior` is an interface implemented by the concrete `SwordBehavior`, `BowAndArrowBehavior`, `KnifeBehavior`, and `AxeBehavior` classes. Inheritance represents the character kinds; the weapon is a composed capability that can be replaced. The book deliberately notes that any object could implement this interface, even a paper clip, a tube of toothpaste, or a mutated sea bass: matching the method set proves technical shape, not that an object is a valid weapon in the domain. This is the exercise’s Java diagram; when adapting it to Go, keep models as plain data and let the service/use case coordinate behavior under the repository’s conventions.

The main object remains responsible for its identity and workflow, while a different object owns the varying behavior. That is a HAS-A relationship instead of pretending a kind of duck *is a* kind of flying behavior. From this example, the book states the principle **favor composition over inheritance**: combine behavior when that makes change easier to control; it is not a ban on inheritance or a reason to turn every relationship into an interface.

The book uses *composition* in the broad OO sense of HAS-A; this is not necessarily the stricter UML whole–part relationship with lifecycle semantics. In this Go example, a field and delegation show a dependency; they do not by themselves decide who owns or manages that dependency’s lifecycle.

The book calls this structure **Strategy**: a family of algorithms is encapsulated and made interchangeable so the algorithms can vary independently from the clients that use them. “Encapsulated” means callers use a shared contract instead of knowing each branch’s implementation. “Interchangeable” is true only when implementations keep the same promises about results, errors, and side effects; matching method names are not enough. The GoF catalog classifies Strategy as **Behavioral** because it describes how objects collaborate to use one of several interchangeable behaviors. The label helps readers find and compare patterns; it does not decide whether Go should use a class, interface, or function.

Separating behavior does not mean removing every bit of inheritance or turning `Duck` into an interface. `Duck` can still hold stable shared behavior; the book extracts `fly()` and `quack()` because they vary across duck types. A behavior need not be a stateless function either: an implementation can hold its own configuration, such as the rate table in `ZoneFeePolicy`, or data needed for a particular flight. And when the contract describes a capability, another object such as a `DuckCall` can reuse quacking without becoming a duck.

The book also shows changing one duck’s behavior while the program is running. `ModelDuck` starts with `FlyNoWay`, so `performFly()` prints “I can't fly”; after a setter replaces it with `FlyRocketPowered`, the next call prints “I'm flying with a rocket!”. In the earlier test run, `MallardDuck.performQuack()` delegates and prints `Quack`, while `performFly()` delegates and prints `I'm flying!!`. That is a capability of the structure, not a requirement for Go services to expose setters that can replace dependencies at any time. Choose when configuration can change according to the real request and service lifecycles. The book also points out that the same structure can represent different state sales-tax formulas; the algorithm family is not specific to ducks.

The Java example still has a concrete construction dependency: `MallardDuck` creates `Quack` and `FlyWithWings` in its constructor even though its fields use behavior-interface types. The book calls this initialization inflexible and promises object-creation patterns later. In Go, we can create implementations at the composition root and pass them into a service; an interface-typed field does not decide who constructs the dependency.

In the book, “program to an interface” names the abstract type a caller depends on; it does not require Java’s `interface` syntax, because an abstract class can also be a supertype. In Go, a field typed as an interface can hold any concrete value that satisfies its method set, and satisfaction is implicit. The method set tells us what we can call, but it does not prove that two implementations mean the same thing. A function value can also represent behavior. So when applying Strategy, ask: which behavior actually varies, who chooses the implementation, and what boundary makes the code easier to understand?

We do not always have to wait for code to break before separating variation. If a requirement already shows that a capability will have several implementations, we can design that boundary early; if there is no concrete reason yet, start simply and separate it when a change exposes the cost. Two chapter exercises illustrate the result: add rocket-powered flight with a new implementation of the flight contract, or let a `DuckCall` use the quacking contract without inheriting from `Duck`. Both extend how the behavior is used without tying the caller to the concrete object’s identity.

## Give the fee calculation a shared contract

Assume input has already been decoded and there are three policies:

| Policy | Rule |
| --- | --- |
| **By zone** | Each zone has a configured fee; for example, `Z2` costs 499 cents. |
| **By weight** | Each started kilogram costs 180 cents; a partial kilogram counts as a full one. |
| **Free above a threshold** | Orders of at least 10,000 cents ship free; below the threshold the fee is 550 cents. |

Keep input as plain data. The behavior contract accepts a context because another implementation might ask a carrier over the network in the future; the three local calculations below do not need to use it:

```go
package shipping

import "context"

type ShippingInput struct {
    Zone          string
    WeightGrams   int64
    SubtotalCents int64
}

type FeeCents int64

type FeeStrategy interface {
    Calculate(context.Context, ShippingInput) (FeeCents, error)
}
```

`ShippingInput` and `FeeCents` carry data. `FeeStrategy` belongs near the service that consumes the behavior; it names exactly one capability the service needs. There is no business method on an order model. Types with the matching method satisfy this interface implicitly.

The service checks conditions common to all policies once, then calls the supplied policy:

```go
var (
    ErrInvalidShippingInput = errors.New("invalid shipping input")
    ErrNilContext          = errors.New("nil context")
    ErrMissingFeeStrategy  = errors.New("missing fee strategy")
    ErrNegativeFee         = errors.New("fee strategy returned a negative fee")
)

type ShippingFeeService struct {
    strategy FeeStrategy
}

func NewShippingFeeService(strategy FeeStrategy) ShippingFeeService {
    return ShippingFeeService{strategy: strategy}
}

func (s ShippingFeeService) Quote(
    ctx context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if ctx == nil {
        return 0, ErrNilContext
    }
    if s.strategy == nil {
        return 0, ErrMissingFeeStrategy
    }
    if strings.TrimSpace(in.Zone) == "" || in.WeightGrams <= 0 || in.SubtotalCents < 0 {
        return 0, ErrInvalidShippingInput
    }
    if err := ctx.Err(); err != nil {
        return 0, err
    }

    fee, err := s.strategy.Calculate(ctx, in)
    if err != nil {
        return 0, fmt.Errorf("calculate shipping fee: %w", err)
    }
    if fee < 0 {
        return 0, ErrNegativeFee
    }
    return fee, nil
}
```

This fragment also needs imports for `context`, `errors`, `fmt`, and `strings`. The weight block below also imports `math` for the `MaxInt64` limit. The service rejects a nil context, blank zone, nonpositive weight, and negative subtotal before calling a policy. A policy may correctly return a fee of zero, so the zero value cannot also mean failure. The service wraps errors with `%w` so callers can still identify the cause through `errors.Is` or `errors.As`. Given valid input, if the context was canceled before calculation, the service returns that cancellation error instead of calling the policy.

## Three policies can be interchangeable without changing the contract

The zone policy reads a configuration table. A zone missing from the table is an explicit error; it does not silently become free shipping:

```go
var ErrUnknownZone = errors.New("unknown delivery zone")

type ZoneFeePolicy struct {
    CentsByZone map[string]FeeCents
}

func (p ZoneFeePolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    fee, ok := p.CentsByZone[in.Zone]
    if !ok {
        return 0, fmt.Errorf("zone %q: %w", in.Zone, ErrUnknownZone)
    }
    return fee, nil
}
```

The weight policy counts started kilograms rather than rounding down. With `1,500g`, the result must be two billable kilograms. The expression `1 + (grams-1)/1000` avoids adding 999 to a very large number; check before multiplying to avoid overflowing `int64`:

```go
var ErrInvalidFeePolicy = errors.New("invalid fee policy")

type WeightFeePolicy struct {
    CentsPerStartedKilogram int64
}

func (p WeightFeePolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if p.CentsPerStartedKilogram <= 0 {
        return 0, ErrInvalidFeePolicy
    }

    startedKilograms := 1 + (in.WeightGrams-1)/1000
    if startedKilograms > math.MaxInt64/p.CentsPerStartedKilogram {
        return 0, ErrInvalidFeePolicy
    }
    return FeeCents(startedKilograms * p.CentsPerStartedKilogram), nil
}
```

The threshold policy keeps its two configuration values with the algorithm:

```go
type FreeAboveSubtotalPolicy struct {
    ThresholdCents FeeCents
    FeeBelowCents  FeeCents
}

func (p FreeAboveSubtotalPolicy) Calculate(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    if p.ThresholdCents <= 0 || p.FeeBelowCents < 0 {
        return 0, ErrInvalidFeePolicy
    }
    if FeeCents(in.SubtotalCents) >= p.ThresholdCents {
        return 0, nil
    }
    return p.FeeBelowCents, nil
}
```

These policies are configured service behaviors, not order entities. Each implementation accepts the same input and returns the same kind of result. A remote carrier policy could use `ctx` to call an API; pure calculations do not need to pretend they perform I/O.

The policies in this example are called through `ShippingFeeService`, where shared input has already been validated. If `Calculate` is public and callers may invoke it directly, each implementation must also protect the preconditions the service normally checks; an interface verifies a method signature, not the behavioral contract. Similarly, `s.strategy == nil` catches an ordinary nil interface but not every typed nil pointer stored inside an interface. The wiring point should provide a real policy value, not `(*WeightFeePolicy)(nil)`; [the interface note](/en/notes/go/interfaces/) explains why.

## Trace one order, then change exactly one condition

For input `{Zone: "Z2", WeightGrams: 1500, SubtotalCents: 12000}`, the results are:

| Selected implementation | Steps | Fee |
| --- | --- | ---: |
| `ZoneFeePolicy` | Look up `Z2`; the configured value is 499. | 499 cents |
| `WeightFeePolicy` | `1 + (1500-1)/1000 = 2` started kilograms; `2 × 180`. | 360 cents |
| `FreeAboveSubtotalPolicy` | `12000 >= 10000`, so the fee is waived. | 0 cents |

Change only the weight from `1,500g` to `2,501g`. The weight policy now counts three started kilograms, so its fee becomes `3 × 180 = 540` cents. The zone policy still looks up the same `Z2` entry and returns 499 cents; the threshold policy still sees a 12,000-cent subtotal and returns zero. Changing one condition shows which inputs each algorithm depends on; the word “Strategy” does not prove the calculation is correct.

The caller should choose the strategy where that decision belongs. For example, the composition root can select one policy at startup:

```go
service := NewShippingFeeService(WeightFeePolicy{
    CentsPerStartedKilogram: 180,
})
fee, err := service.Quote(ctx, input)
```

If each order chooses by delivery type or customer contract, a resolver in the use case can select a policy per request from validated data, then create a short-lived service scope for that quote. Do not change the `strategy` field on a shared service through a setter while requests are running: two concurrent requests could accidentally use each other’s policy; if the setter writes while `Quote` reads without synchronization, that is also a data race. Immutable dependencies are usually easier to reason about. The [Go Memory Model](https://go.dev/ref/mem) requires concurrent access to shared data to be serialized.

In the book, `MallardDuck` is constructed with a concrete behavior, then a setter changes the behavior to demonstrate runtime replacement. Go can do the same, but we must separately decide who owns that change and whether requests run concurrently. A pattern’s capability is not a recommendation to use a mutable setter in every service.

## A real change reveals when to separate a late-fine policy

Chapter 13 of *Clean Code*, PDF pages 314–327, connects boundary finding to Strategy through a library example. `isLate` is first extracted from `checkIn`; then `calculateLateFine` moves through several locations because it does more than use the number of days late: it also decides based on material type, fine rate, and incentive policy. The author says to reassess after each move. Calling a method on the object that holds some of the data does not automatically make its responsibility cohesive.

The extension point becomes clear only when a concrete requirement arrives: the library wants to lend puzzles and board games and try a different fine scheme. The book separates calculation from the check-in flow with `LateStrategy`. The first version still selects a strategy with a switch; the next associates a strategy with each `Material` type’s configuration and lets `Holding` delegate the calculation. Strategy therefore groups **replaceable formulas**, while mapping a material type to a formula remains a configuration decision that still needs an owner.

The switch in the page 316 listing is older Java syntax; the author warns that one branch can continue into the next if a `break` is missing. Do not carry that hazard over to Go: a Go `case` does not continue automatically; control transfers only when an explicit `fallthrough` statement is placed at the end of a clause in an expression switch ([Go specification](https://go.dev/ref/spec#Switch_statements)). The transferable lesson is to make clear which material types use which policy and to notice when one switch starts collecting too many reasons to change.

The two formulas in the page 318 listings are:

| Strategy | Formula in the example | Meaning |
| --- | --- | --- |
| `DaysLateStrategy` | `dailyFine × daysLate` | A linear fine for each day late. |
| `ConstrainedFineStrategy` | `min(1000, 100 + dailyFine × daysLate)` | A base fee of 100 and a maximum total fine of 1000. |

The page 319 table shows how the example selects a policy. These numbers are illustrative source values, not recommended real-world rates:

| Material type | Checkout period (days) | Daily fine basis | Strategy |
| --- | ---: | ---: | --- |
| `BOOK` | 21 | 10 | `DaysLateStrategy` |
| `AUDIO_CASSETTE` | 14 | 10 | `ConstrainedFineStrategy` |
| `VINYL_RECORDING` | 14 | 10 | `ConstrainedFineStrategy` |
| `MICRO_FICHE` | 7 | 200 | `ConstrainedFineStrategy` |
| `AUDIO_CD` | 7 | 100 | `ConstrainedFineStrategy` |
| `SOFTWARE_CD` | 7 | 500 | `ConstrainedFineStrategy` |
| `DVD` | 3 | 100 | `ConstrainedFineStrategy` |
| `NEW_RELEASE_DVD` | 1 | 200 | `DaysLateStrategy` |
| `BLU_RAY` | 3 | 200 | `ConstrainedFineStrategy` |
| `VIDEO_CASSETTE` | 7 | 10 | `ConstrainedFineStrategy` |

In Go, `Material` remains data. The policy functions and configuration table can live in a service/use-case package; the snippet below illustrates only the two formulas. Its precondition is that callers pass `daysLate > 0` and `dailyFine >= 0`; the check-in flow decides whether an item is actually late:

```go
type lateFinePolicy func(dailyFine, daysLate int) int

func daysLateFine(dailyFine, daysLate int) int {
    return dailyFine * daysLate
}

func constrainedFine(dailyFine, daysLate int) int {
    fine := 100 + dailyFine*daysLate
    if fine > 1000 {
        return 1000
    }
    return fine
}

type materialRule struct {
    checkoutDays int
    dailyFine    int
    lateFine     lateFinePolicy
}

var materialRules = map[string]materialRule{
    "BOOK": {checkoutDays: 21, dailyFine: 10, lateFine: daysLateFine},
    "DVD":  {checkoutDays: 3, dailyFine: 100, lateFine: constrainedFine},
}
```

The map is abbreviated to two entries to show the wiring; the table contains all ten material types. `materialRule` here is internal service configuration, not an entity/model. A flow can calculate `daysLate`, look up a validated rule, and call `rule.lateFine(rule.dailyFine, daysLate)`. A new material type still needs a mapping; a new formula needs a policy implementation and a selection. Strategy reduces the number of places that contain algorithms, but does not remove every policy-selection branch by itself.
The code only illustrates the formulas; a real application must define the currency unit, validate configuration, and guard multiplication overflow.
Pages 320–321 also consider a singleton per Strategy or using reflection to select a class from enum configuration, then reject the added complexity when it is not needed. The lesson is not “never use reflection”; it is to compare dynamic selection with a simple function map. In Go, a policy configuration map is often the clearer starting point.

Keep two source details visible when learning from this example. First, earlier prose in the chapter gives DVDs a seven-day checkout period, while the `MaterialType` table on page 319 says `DVD(3, 100)`. Treat these as inconsistent illustrative values in the book rather than silently combining them into one rule. Second, the listings do not keep one contract: pages 317–318 call `calculateFine(daysLate)` while the strategy stores `fineBasis`; the page 321 listing calls `calculateFine(dailyFine, daysLate)` and also describes the subclasses as having no data. In an implementation, choose one owner for `dailyFine` and make every policy use the same signature; do not copy disconnected snippets as if they formed one compilable Java program.

Page 321 ends by introducing the solution figure; the complete UML diagram is on page 322. It shows `HoldingService` coordinating `Holding`, `MaterialType`, and `LateStrategy`, while two strategy classes implement the formulas. This explains delegation in the example; it is not evidence that Go should reproduce that class graph. In this system, use a function when each policy is one calculation; use an interface when the caller really needs a replaceable contract with its own configuration/dependencies; keep models as plain data. The feature-envy discussion and the principle of waiting for a real change are in [the package cohesion and boundaries note](/en/notes/go/packages-cohesion-and-dependencies/).

### DegradingFineStrategy: a fine that decreases each day

When the library wants to add puzzles and board games with a new policy, the book adds `DegradingFineStrategy` to `MaterialType`. The Strategy receives an initial fine basis, `fineBasis`, and a decrease rate, `degradationRate`. If the fine decreases by rate `r` each day, the amounts for `d` days are `basis`, `basis(1-r)`, `basis(1-r)^2`, …; summing the geometric series gives:

`total = basis × (1 - (1 - r)^d) / r`

The listing then rounds the total with `Math.round`. With `basis = 1000` and `r = 0.1`, day one is 1000; two days total `1000 + 900 = 1900`; five days total `1000 + 900 + 810 + 729 + 656.1`, rounded to 4095. This differs from the earlier simple “fee per day” strategy: it adds a per-day amount, and each later amount decreases by a ratio.

The Go version below is a function strategy that captures its two configuration values in a closure. It only illustrates the formula and assumes `fineBasis >= 0`, `0 < rate < 1`, and `daysLate >= 1`; production code must validate those conditions, handle a zero rate if the domain permits it, and guard conversion/overflow:

```go
func degradingFine(fineBasis int, rate float64) func(daysLate int) int {
    return func(daysLate int) int {
        total := float64(fineBasis) *
            (1-math.Pow(1-rate, float64(daysLate))) / rate
        return int(math.Round(total))
    }
}
```

Import `math`. The source cases can be expressed as a behavior table:

| Days late | Expected fine |
| ---: | ---: |
| 1 | 1000 |
| 2 | 1900 |
| 5 | 4095 |

This table records results visible to a caller; a test does not need to know the formula’s internals. With a top-down approach, we can first verify the fine through the check-in flow. Test the Strategy directly only when it is a closed, stable, reusable concept or its behavior is hard to observe through the service. Wherever the test lives, derive expected values independently from the requirement.

The book adds `GAMES_AND_PUZZLES(21, new DegradingFineStrategy(500, 0.20))` to the existing enum. The author acknowledges that editing the enum means the new strategy is not fully OCP-closed; he proposes a `MaterialType` class that reads configuration from a database so a new policy can be added with a class and configuration data. This is a trade-off, not proof that database configuration is always better than an enum: it reduces code edits in one place while adding schema/configuration, data-validation, and operational costs.

## A function can also be a Strategy

When a policy needs only one calculation, a function type can carry the behavior without a separate type for every branch. Go lets a function type have a method so it can satisfy `FeeStrategy`:

```go
type FeeFunc func(context.Context, ShippingInput) (FeeCents, error)

func (f FeeFunc) Calculate(
    ctx context.Context,
    in ShippingInput,
) (FeeCents, error) {
    return f(ctx, in)
}

var byWeight FeeStrategy = FeeFunc(func(
    _ context.Context,
    in ShippingInput,
) (FeeCents, error) {
    startedKilograms := 1 + (in.WeightGrams-1)/1000
    return FeeCents(startedKilograms * 180), nil
})
```

This short closure illustrates the same behavior; before using it in a real service, still check the rate and multiplication overflow as `WeightFeePolicy` does above. The `FeeFunc.Calculate` adapter adds no business rule: it only makes a function fit the named contract.

If a caller needs exactly one call and does not need to store the dependency in a service, it can accept a function directly:

```go
func QuoteOneOperation(
    ctx context.Context,
    subtotalCents int64,
    calculate func(context.Context, int64) (FeeCents, error),
) (FeeCents, error) {
    if ctx == nil {
        return 0, ErrNilContext
    }
    if calculate == nil {
        return 0, ErrMissingFeeStrategy
    }
    if subtotalCents < 0 {
        return 0, ErrInvalidShippingInput
    }
    if err := ctx.Err(); err != nil {
        return 0, err
    }
    fee, err := calculate(ctx, subtotalCents)
    if err != nil {
        return 0, fmt.Errorf("calculate shipping fee: %w", err)
    }
    if fee < 0 {
        return 0, ErrNegativeFee
    }
    return fee, nil
}
```

Here the function signature states the one behavior needed. There is no policy object to hold configuration; if a closure captures external configuration, the caller still needs to know where that configuration is created and kept.

| Representation | Fits when | Watch for |
| --- | --- | --- |
| Function or `FeeFunc` | One call fully expresses the capability; no other methods or lifecycle need to travel with it. | A closure may hide captured configuration; check for nil because calling a nil function panics. |
| Interface such as `FeeStrategy` | The caller wants a named contract for wiring multiple implementations; a policy has its own configuration or dependencies; or several methods truly belong to one capability. | It adds a type and an indirection step; the interface still does not state the full meaning, determinism, or side effects of a result. |
| Inheritance hierarchy | Go does not have Java-style class inheritance; trying to imitate it often hides who owns the behavior. | Use interfaces and composition where needed, not an artificial hierarchy. |

A single function can also be passed directly without an interface. An interface is not automatically “better” than a function; it is useful when a capability name or replacement contract helps callers understand the system. A closure is not always simpler either: if configuration needs to be observed, changed, or given a lifecycle, a policy type with explicit fields may be easier to inspect. Both functions and interfaces carry behavior; the difference is which contract the code needs to express.

## Errors, context, and limits of the substitution point

The service checks shared input; each policy checks its own configuration and calculation-specific conditions. `ErrUnknownZone` means no zone has been configured. An error from a carrier API is wrapped with the operation while preserving its cause. The caller decides whether to retry, report the problem, or stop. A policy must not turn an error into a fee of zero: zero is a valid price and silently substituting it could lose revenue.

`context.Context` is passed as the first parameter in the strategy contract. A strategy that calls an external service should pass the context to an API that supports cancellation and deadlines; it should not store the context in a struct. A local policy may ignore it because it has no I/O to cancel. Context cancellation signals that the caller no longer wants to wait or wants cooperative work to stop; it does not undo a transaction or a request already sent to a carrier. See [the context note](/en/notes/go/context/) for cancellation lifecycles.

Strategy makes one variation axis visible, but it has a cost: another dispatch step, a contract to keep stable, and potentially configuration to track across policies. If one formula is unlikely to change and an `if` statement makes the intent clearer, another interface may make readers jump between files without reducing ripple. If branches change for independent reasons, need separate policy handling, or the use case must avoid depending on a carrier, the boundary may pay for itself.

Strategy is not ready-made code to paste into an application, and naming an interface does not make it a universal substitute for every algorithm. A pattern is a structure used to handle a kind of design pressure; we still have to check the real contract, data, errors, and costs in our application.

## Check yourself: when is a function parameter enough?

Suppose `Quote` only needs to call one pure calculation: take a subtotal and return a delivery fee. There is one caller, no separate configuration to retain, no network access, and no extra lifecycle. Do we need a `FeeStrategy` interface, three policy structs, and a factory from the start?

**Not yet.** Passing a function with a clear signature is enough for the caller to provide the algorithm. If requirements later bring several independent policies, configuration that should be explicit, or a capability shared by multiple packages, we have a reason to move to an interface. Starting with a function keeps the number of concepts small; add the interface when a concrete need shows that the boundary helps. If an application already has the three delivery policies from this note, either a one-method interface or `FeeFunc` may be reasonable—the decision follows where selection and configuration live, not whether the pattern has a name.

## Sources

- Robert C. Martin, *Clean Code*, 2nd ed., Chapter 13, physical PDF pp.314–327; p.321 cues the updated-solution figure; the complete UML diagram is on p.322. Read the late-policy extraction, feature envy, change-driven refactoring, all three Strategy formulas, ten existing material mappings, the new strategy configuration, its behavior examples, and footnotes 5–12. The source listings differ in fine-policy signatures and data ownership; this note identifies the inconsistency instead of treating the snippets as one compilable program.
- Eric Freeman and Elisabeth Robson, *Head First Design Patterns, Second Edition*, “Read Me,” PDF pp. 34–35; the Chapter 1 opening, PDF p. 13; Chapter 1 body, PDF pp. 39–74; and Chapter 13, “Patterns in the Real World,” PDF pp. 609–616. Chapter 13 classifies Strategy as Behavioral; this is a purpose-based catalog label, not a prescription for Go implementation. The opening presents patterns as reusable design experience for recognizing and handling similar problems, not code to copy unchanged. Chapter 1 covers change in SimUDuck, encapsulating flying/quacking behavior, delegation, runtime behavior replacement, Strategy, and the weapon example; the book uses composition broadly for HAS-A and intentionally simplifies some Java examples to clarify the idea. [The SOLID note](/en/notes/fundamentals/solid/) explains the change context and pattern vocabulary; this note completes the Go Strategy mechanism.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types), [function types](https://go.dev/ref/spec#Function_types), and [method sets](https://go.dev/ref/spec#Method_sets): implicit interface satisfaction, function types, and method sets. The [math package](https://pkg.go.dev/math#MaxInt64) defines the `MaxInt64` limit used in the overflow check.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): interface-design guidance for consumers, not a syntax rule.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) and [package context](https://pkg.go.dev/context): explicit context passing and cancellation/deadline use.
- [Go Memory Model](https://go.dev/ref/mem): concurrent accesses must be serialized; this document is versioned June 6, 2022.
- [Go style guide: Simplicity](https://google.github.io/styleguide/go/guide.html#simplicity): guidance to balance clarity, simplicity, and mechanism; it is not a language guarantee.
