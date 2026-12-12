---
title: "Composition and embedding: assembly without inheritance"
category: "Go"
tags: ["golang", "composition", "struct-embedding", "fundamentals"]
description: "Composition means building a component from other components. Go supports ordinary fields, embedded fields, and interfaces; embedding is only one composition technique."
updated: 2026-11-28
translationKey: "go/composition"
---

A checkout use case needs to log and send a payment request. A caller wants to start a checkout; it does not necessarily need access to the logger or payment SDK through the checkout object. This is the design question behind composition: which components make up an object, and which operations belong to its public API?

Go supports composition through ordinary fields, embedded fields, and interfaces. Embedding adds selector and method promotion, so it is worth learning precisely what that convenience exposes. This article builds on [Structs](/en/notes/go/structs/), [Methods](/en/notes/go/methods/), and [Interfaces](/en/notes/go/interfaces/). Each code block is a separate snippet unless it explicitly reuses earlier types; put methods at package scope and statements in `main`, adding imports such as `context`, `errors`, `fmt`, `io`, `log`, and `sync` where used. Comments describe expected results; traces are reasoned from the code and have not been run.

## Start with an explicit dependency

A named field lets the checkout decide how it uses a logger:

```go
type Logger interface { Println(...any) }

type Checkout struct {
    logger Logger
}

func NewCheckout(logger Logger) *Checkout {
    return &Checkout{logger: logger}
}

func (c *Checkout) Place(orderID string) {
    c.logger.Println("placing order", orderID)
}
```

`Place` calls the component through `c.logger`. A caller can use `Place`, but this field does not automatically give `Checkout` a `Println` method. Logging remains an implementation dependency. With the standard `log` package, `NewCheckout(log.Default()).Place("A17")` logs the operation; the exact log prefix depends on logger configuration.

The constructor requires a usable logger. A nil interface cannot receive a method call, and an interface containing a typed nil has whatever behavior its concrete method provides. This sample does not validate that dependency. `Place` also only demonstrates logging, not a completed order transaction. The `any` spelling requires Go 1.18 or later.

If the field were embedded as `Logger`, `Println` would be promoted and callers could invoke it through the checkout. Both designs assemble behavior from another component. The named field is appropriate when the component should stay internal; embedding is appropriate when the promoted behavior is deliberately part of the outer API.

## Swap a payment adapter while keeping the use case stable

The use case needs a small contract through which it can request a payment. It does not need to know whether a provider calls that operation creating a charge or debiting a wallet:

```go
type PaymentGateway interface {
    Charge(ctx context.Context, orderID string, amountCents int64) error
}

type Order struct {
    ID          string
    AmountCents int64
}

var ErrInvalidAmount = errors.New("amount must be positive")

type CheckoutUseCase struct {
    payments PaymentGateway
}

func NewCheckoutUseCase(payments PaymentGateway) *CheckoutUseCase {
    return &CheckoutUseCase{payments: payments}
}

func (u *CheckoutUseCase) Pay(ctx context.Context, order Order) error {
    if order.AmountCents <= 0 {
        return ErrInvalidAmount
    }
    return u.payments.Charge(ctx, order.ID, order.AmountCents)
}
```

`Order` carries data only. The rule that an amount must be positive belongs to the use case, which decides whether to call its dependency. `PaymentGateway` belongs near the use case that needs it and describes only that use case's requirement: one `Charge` operation is enough. The constructor assumes it receives a usable implementation; it does not handle a nil interface or an interface containing a typed nil.

Two adapters can translate that contract into two providers' APIs:

```go
type CardAPI interface {
    CreateCharge(ctx context.Context, amountCents int64, reference string) error
}

type CardAdapter struct{ client CardAPI }

func NewCardAdapter(client CardAPI) CardAdapter {
    return CardAdapter{client: client}
}

func (a CardAdapter) Charge(ctx context.Context, orderID string, amountCents int64) error {
    return a.client.CreateCharge(ctx, amountCents, orderID)
}

type WalletAPI interface {
    DebitOrder(ctx context.Context, orderID string, amountCents int64) error
}

type WalletAdapter struct{ client WalletAPI }

func NewWalletAdapter(client WalletAPI) WalletAdapter {
    return WalletAdapter{client: client}
}

func (a WalletAdapter) Charge(ctx context.Context, orderID string, amountCents int64) error {
    return a.client.DebitOrder(ctx, orderID, amountCents)
}

var _ PaymentGateway = CardAdapter{}
var _ PaymentGateway = WalletAdapter{}
```

`CardAPI` and `WalletAPI` describe already-created SDK clients at the application's startup boundary; they are not the real API of a specific provider. Each adapter uses a named `client` field and translates parameter order and names itself. A constructor lets a wiring package create an adapter even though this field is unexported. The adapter does not embed the SDK, so the SDK's other methods do not automatically appear on it.

At the composition root, choose an implementation when constructing the use case. In a real HTTP/RPC handler, `ctx` usually comes from the request; `context.Background()` below only makes the example inputs explicit:

```go
ctx := context.Background()
order := Order{ID: "ORD-17", AmountCents: 12_500}

checkout := NewCheckoutUseCase(NewCardAdapter(cardAPI))
err := checkout.Pay(ctx, order)
// CardAPI receives CreateCharge(ctx, 12500, "ORD-17").

checkout = NewCheckoutUseCase(NewWalletAdapter(walletAPI))
err = checkout.Pay(ctx, order)
// WalletAPI receives DebitOrder(ctx, "ORD-17", 12500).
```

Assume each client accepts the request and returns `nil`; both calls then return `nil`. The use case checks `12_500 > 0`, calls once through `PaymentGateway`, and returns the adapter's error. This example does not normalize provider-specific errors; a real adapter can map them to application-level errors while preserving the cause for diagnosis. When the adapter changes, the wiring changes; the rule inside `Pay` does not. If the amount is zero or negative, the use case returns `ErrInvalidAmount` before calling the adapter. The example assumes the amount uses cents and the currency has already been chosen; a real system must carry currency and its payment rules too. A provider timeout does not prove that it failed to process the payment; retries and idempotency need to be designed at the appropriate boundary.

## What embedding changes in a selector

```go
type Persona struct { Name string }
func (p Persona) Greet() string { return "Hello, " + p.Name }

type Employee struct {
    Persona
    ID int
}

e := Employee{Persona: Persona{Name: "An"}, ID: 7}
fmt.Println(e.Name, e.Greet()) // An Hello, An
```

The declaration `Persona` omits an explicit field name. The type name becomes the field name, so `Employee` still has an actual `Persona` field. Go lets the selectors `e.Name` and `e.Greet` stand for `e.Persona.Name` and `e.Persona.Greet`; these are **promoted** selectors. Both paths reach the same `Persona.Name` field; embedding does not create a second copy of the data. Figure 2.8 in *100 Go Mistakes* shows the same mechanism: `Baz` is promoted through an embedded `Bar`, while the explicit path `Foo.Bar.Baz` remains available.

Construction still follows the real fields. But keyed struct literals changed in Go 1.27. For a file using Go language version 1.27 or later — usually set by the `go` line in `go.mod` — a key may be any valid selector of the type, including a promoted field, provided the path does not pass through an embedded pointer field. Thus `Employee{Name: "An", ID: 7}` initializes `Name` inside `Persona`.

Before Go 1.27, write `Employee{Persona: Persona{Name: "An"}, ID: 7}`. `Name` is still not declared directly in `Employee`; Go now permits a promoted selector as a key. You cannot specify both `Persona: Persona{...}` and `Name: ...` in one literal because the two keys overlap inside the same embedded struct. This rule does not change the real field list used by an unkeyed literal.

## The embedded object remains its own receiver

An `Employee` contains a `Persona`, but it is not a subtype that can automatically be passed to a function accepting `Persona`. Pass `e.Persona` to that function. A function accepting a suitable interface can accept either type when both method sets satisfy the interface. Generics offer another form of typed reuse, with their own constraints; embedding is not a replacement for either mechanism.

The same boundary applies to methods. Extend the earlier example with these package-level methods:

```go
func (p Persona) Introduction() string { return p.Greet() }
func (e Employee) Greet() string { return "Employee " + e.Name }
```

For the same `e`, `e.Greet()` returns `Employee An`, while `e.Introduction()` returns `Hello, An`. The direct `Employee.Greet` shadows the promoted selector. But `Introduction` still runs with a `Persona` receiver, and `p.Greet()` resolves to `Persona.Greet`. Embedding does not introduce virtual dispatch to an outer object's similarly named method.

This matters when reusing a component whose internal methods call one another. Adding an outer method changes what callers select from the outer type; it does not rewrite the component's internal behavior.

Figure 2.9 in the book places embedding beside subclassing to show the receiver difference: a promoted method still runs with the embedded component as its receiver; Go does not replace it with the outer type. In our example, `Persona.Introduction` calls `Persona.Greet`, even though `Employee` defines its own `Greet`.

## Resolve conflicts by following the field path

```go
type A struct { Name string }
type B struct { Name string }
type C struct { A; B }

c := C{A: A{Name: "A"}, B: B{Name: "B"}}
fmt.Println(c.A.Name) // A
// c.Name is ambiguous.
```

`C` is a valid declaration. The problem arises when trying to use `c.Name`: two candidate fields occur at the same selector depth. Go cannot choose between them. The explicit path `c.A.Name` identifies the intended component and works.

A shallower field or method can shadow a name at a deeper level. Thus resolution follows selector depth and method-set rules, rather than a general inheritance hierarchy. Explicit paths also document who owns the state, which can be useful even when the shorter selector is legal.

## Promotion can become an interface promise

```go
type Logger struct{}
func (Logger) Log(message string) { fmt.Println(message) }

type Service struct { Logger }
type Logging interface { Log(string) }
var _ Logging = Service{}
```

This is separate from the earlier `Logger` interface example. `Service` satisfies `Logging` through the promoted `Log` method. A caller accepting `Logging` can therefore receive a `Service` and call that method without knowing about the embedded field.

Pointer receivers require considering both the outer type and the embedded field:

| Embedded field | Method declared on `T` | Method declared on `*T` |
| --- | --- | --- |
| `T` | Promoted into `Outer` and `*Outer` | Promoted into `*Outer` |
| `*T` | Promoted into `Outer` and `*Outer` | Promoted into `Outer` and `*Outer` |

This table assumes the method name is unambiguous and unshadowed. It describes method sets, not a guarantee that every call has usable receiver data. Embedding `*T` can share the same object across outer structs, but the outer zero value contains a nil pointer. A promoted method that needs that object's fields can panic. Establish whether the zero value is usable or whether construction must supply the embedded component.

Promotion also has an API cost: newly exported methods of the embedded type may become visible through the outer type. Deliberate embedding should account for that relationship, rather than treating it only as a way to save forwarding lines.

## Do not let promotion expose behavior that should stay private

A mutex often protects data inside a struct. If `sync.Mutex` is embedded, its `Lock` and `Unlock` methods are promoted as methods of the outer type:

```go
type InMem struct {
    sync.Mutex
    m map[string]int
}

func (i *InMem) Get(key string) (int, bool) {
    i.Lock()
    defer i.Unlock()
    value, ok := i.m[key]
    return value, ok
}
```

`m` is unexported, but the embedded field named `Mutex` is exported, and clients of the package can still call `store.Lock()` and `store.Unlock()` through promotion. A client can hold the lock longer than expected. For example, if it calls `store.Lock()` and then `store.Get()`, `Get` tries to lock the same `sync.Mutex` again; a mutex is not reentrant, so the call blocks. The API has also given callers control over synchronization that the struct should manage itself.

A named field keeps the mutex inside:

```go
type InMem struct {
    mu sync.Mutex
    m  map[string]int
}

func (i *InMem) Get(key string) (int, bool) {
    i.mu.Lock()
    defer i.mu.Unlock()
    value, ok := i.m[key]
    return value, ok
}
```

`mu` is unexported, no method is promoted into `InMem`'s API, and `Get` still protects the read. The `sync.Mutex` documentation says not to copy a mutex after first use, so code should keep and pass `InMem` by pointer and avoid copying a value that is already in use. If the only goal of embedding is to write `outer.Value` instead of `outer.inner.Value`, a named field usually expresses ownership more clearly without expanding the selectors visible outside the package.

Embedding is reasonable when the assembled component is meant to become part of the public contract. The logger below deliberately provides the operations of `io.WriteCloser`:

```go
type Logger struct {
    io.WriteCloser
}

var _ io.WriteCloser = Logger{}
```

`Write` and `Close` are promoted, so `Logger` satisfies `io.WriteCloser` without two forwarding-only methods. Callers are allowed to use both operations; they are part of the chosen API. During construction, the `WriteCloser` field must receive a usable value; the zero value `Logger{}` contains a nil interface, so calling a promoted method panics. If a wrapper needs to change behavior, such as adding metrics around `Write`, declare the method explicitly and call the dependency inside it.

On an exported struct, a new method on an embedded type can enlarge the method set or make a selector ambiguous with another embedding path. Public types therefore need a review when their embedded dependency changes. This is part of maintaining the promoted API.

## Combine contracts or delegate behavior

An interface can combine other interfaces without containing runtime component fields:

```go
type Reader interface { Read([]byte) (int, error) }
type Writer interface { Write([]byte) (int, error) }
type ReadWriter interface { Reader; Writer }
```

A value satisfies `ReadWriter` when its method set provides both operations. Overlapping methods must have compatible, identical signatures; two different `Read` signatures cannot become overloads.

Item #10 in the book focuses on embedded fields in structs. Embedding interfaces to combine method sets is a different mechanism; see the [Interfaces note](/en/notes/go/interfaces/) for the `io.Reader`, `io.Writer`, and `io.ReadWriter` contracts.

By contrast, a named field holds an actual dependency and requires explicit forwarding:

```go
type Service struct { logger Logging }
func (s Service) Run() { s.logger.Log("start") }
```

This `Service` is a separate snippet from the embedded version and assumes `Logging` above. It provides `Run`, but does not automatically satisfy `Logging`. A decorator or proxy can follow this same pattern: hold an interface, declare the methods it intends to expose, add logging or metrics, and delegate to the wrapped value. Retries require additional operation-specific safety rules; merely wrapping a dependency does not make retrying safe.

## Choose the relationship before the syntax

**1.** When a module uses Go language version 1.27 or later, why is `Employee{Name: "An"}` valid even though `Name` is declared in `Persona`? Which syntax is needed in earlier Go versions?

**2.** A service needs a logger but should not offer logging as a public operation. Which field form expresses that design, and does the service automatically satisfy the logger interface?

**3.** If `Log` changes to a `*Logger` receiver while `Service` embeds a `Logger` value, will `Service{}` still satisfy `Logging`? What about `*Service`?

**4.** A client calls `store.Lock()` and then `store.Get("x")` on an `InMem` type that embeds `sync.Mutex`. What happens, and how should the field change?

**Answers:**

1. Go language version 1.27 allows a key to be any valid selector of the type, including a field promoted through an embedded non-pointer field. Thus `Employee{Name: "An"}` initializes `Persona.Name`. Before Go 1.27, write `Employee{Persona: Persona{Name: "An"}}`. The actual declared field remains `Persona`.
2. Use a named field such as `logger Logging` and call it explicitly. The service needs its own `Log` method to satisfy `Logging`; the field alone does not promote one.
3. The value `Service` no longer has that promoted method in its method set. `*Service` does, assuming no ambiguity or shadowing. An addressable `Service` variable may still call the pointer method using shorthand; interface satisfaction still follows the type's method set.
4. `Get` tries to lock the same mutex again and blocks because `sync.Mutex` is not reentrant. Give it a named `mu sync.Mutex` field instead of embedding it; the use case keeps control of locking inside its methods.

## References

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 2, item #10, PDF pp.56–59 (printed pp.36–39), Figures 2.8–2.9 — promotion, exposing `Lock`/`Unlock` by embedding a mutex, forwarding `io.WriteCloser`, and the receiver of a promoted method.
- [Go 1.27 specification: struct types](https://go.dev/ref/spec#Struct_types), [selectors](https://go.dev/ref/spec#Selectors), [method sets](https://go.dev/ref/spec#Method_sets), [composite literals](https://go.dev/ref/spec#Composite_literals), and [embedded interfaces](https://go.dev/ref/spec#Embedded_interfaces); [Go 1.27 release notes](https://go.dev/doc/go1.27) — keyed literals can use promoted-field selectors starting in Go 1.27; checked on 2026-11-28.
- [Effective Go: embedding](https://go.dev/doc/effective_go#embedding) — forwarding methods and how embedding differs from subclassing.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) and [Handle Errors](https://go.dev/wiki/CodeReviewComments#handle-errors) — pass `context.Context` explicitly and handle returned errors.
- [Go Toolchains](https://go.dev/doc/toolchain) — a module's `go` line sets the language version enforced by the compiler.
- [sync.Mutex documentation](https://pkg.go.dev/sync#Mutex) — `Lock` blocks while the mutex is held; a mutex must not be copied after first use, checked against Go 1.27.4 on 2026-11-28.
