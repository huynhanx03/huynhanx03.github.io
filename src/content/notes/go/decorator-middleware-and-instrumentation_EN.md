---
title: "Decorator and middleware: wrap behavior while preserving the contract"
category: "Go"
tags: ["golang", "design-patterns", "decorator", "middleware", "instrumentation"]
description: "Follow a request through authentication, logging, metrics, and retry to understand decorators, call order, errors, side effects, and the contracts a wrapper must preserve."
updated: 2026-11-28
translationKey: "go/decorator-middleware-and-instrumentation"
---

An API needs to authenticate callers, write logs, and measure processing time. If we copy all three tasks into every handler, routes repeat the same code. If we create a separate handler type for every combination, the number of types grows with the number of combinations. We need to add behavior around a handler while letting the core operation keep its role.

This idea has the same shape as adding milk, mocha, or whipped cream to a Starbuzz Coffee drink: each wrapper calls the component inside it and then adds its own behavior. In Go, the component may be an object, a function, or an http.Handler, depending on the contract we need to wrap. This note follows an inventory lookup through authentication, logging, metrics, and retry to show how wrapper order changes what we observe. You should know [functions](/en/notes/go/functions/), [interfaces](/en/notes/go/interfaces/), and [error handling](/en/notes/go/errors/) in Go.

The chapter defines Decorator as attaching additional responsibilities to an object at runtime by wrapping it without modifying the original class. Starbuzz begins with an abstract `Beverage` class: it stores a description, provides `getDescription()`, and declares `cost()`; `HouseBlend`, `DarkRoast`, `Decaf`, and `Espresso` provide their own descriptions and costs. This model stays simple while each drink differs only by its base type. The difficulty begins when customers can choose several independent add-ons.

The Go snippets below are reasoned fragments for explaining the design; imports are omitted and the code has not been run. The main request only reads inventory and does not write data. Its first call encounters a temporary error before returning a result; the second call succeeds. This assumption lets us analyze retry without mixing it up with repeated write side effects.

## Adding a responsibility can create too many combinations

Starbuzz starts with one class for each kind of drink. When customers can add steamed milk, soy, mocha, or whipped cream, the first design creates a subclass for every combination: HouseBlendWithMocha, DarkRoastWithWhipAndSoy, EspressoWithSteamedMilkAndMocha, and so on. The number of combinations grows quickly. Every price change requires edits in many classes; adding a topping multiplies the existing drinks into more variants.

A second design puts hasMilk, hasSoy, hasMocha, and hasWhip flags on the Beverage base class. That reduces the number of classes, but every drink now carries state that may not make sense for it. Tea might inherit a hasWhip operation; adding a topping still requires the base class and its pricing logic to know about that topping. Boolean flags also describe only whether a topping is present, while a customer may ask for double mocha.

The book pauses for two exercises: identify the two design principles this flag-based design violates, then write `cost()` for `Beverage` and `DarkRoast` under the current design. The question separates two issues: whether the total is correct and whether each responsibility belongs in the right place. The base class still has to know every topping’s price; a drink with no topping still carries flags it should not need.

The problem is not that inheritance is always wrong. The problem is using it to represent every combination that can vary independently. When each new combination forces us to add a type or edit the base class, behavior that changes easily has become tied to a static structure.

The chapter’s solution page also writes `cost()` for the flag-based design. `Beverage` declares the `milkCost`, `soyCost`, `mochaCost`, and `whipCost` values, along with corresponding getters and setters. Its method initializes `condimentCost` to zero, then adds each price when its matching topping flag is on. `DarkRoast.cost()` returns `1.99 + super.cost()`; its constructor sets the description to `Most Excellent Dark Roast`. The 1.99 figure belongs to this exercise solution; the earlier test-drive example uses a different base price, so do not combine the two calculations as if they were one menu.

The answer shows that the old design can calculate a price, but it does not remove the problems above: the base class still knows every topping, an unsuitable drink still carries those flags, and double mocha still needs a richer way to represent state. This is the answer to the exercise for the older design, not the Decorator solution.

## Decorator extends the parts likely to change

In Chapter 3’s dialogue, the book contrasts two ways to extend behavior. Subclassing chooses behavior when the type is designed; instances of the same subclass receive the same behavior. Composition lets us combine an object with other objects at runtime, so two instances of the same type can have different responsibilities.

Composition can also add multiple responsibilities that the original class author did not anticipate, by writing new wrappers instead of changing stable code. This reduces the chance of regressions or side effects in existing code; it lowers that risk but does not guarantee bug-free changes.

The Open–Closed Principle states the goal: a part of a design should be extendable without repeatedly changing the stable part. It is guidance for reducing change risk, not a requirement to freeze every line of code. Knowing which areas are likely to change takes both design experience and knowledge of the domain; studying examples helps us recognize those change axes. Many design patterns offer time-tested ways to extend behavior. But abstractions everywhere make a program more complex, so create extension points only where change is genuinely likely—such as how an extra charge is computed or which policies surround a request.

The chapter also connects this principle to [Observer](/en/notes/go/observer-events-and-local-notification/): adding an observer extends the listener set without requiring the Subject to know each listener’s name. The patterns share an idea, but solve different problems: Observer separates the set of listeners, while Decorator wraps one component to add behavior.

Decorator is one way to create that extension point. Instead of editing DarkRoast whenever a new topping appears, wrap it with a decorator for that topping. Instead of adding authentication, logging, and metrics to every endpoint, wrap the handler with the corresponding middleware. In both cases, we add behavior around a component with a known contract.

## A wrapper preserves the contract and delegates inward

A decorator has two structural parts. It holds a reference to the component it wraps—the has-a relationship—and it has the same contract type, so a client can use the wrapper wherever it expects the component. When a client calls a method, the decorator can do work first, delegate to the object inside, and then do work afterward; sometimes it can replace part of the behavior.

In the Starbuzz diagram, Beverage is the component; DarkRoast is a concrete component; CondimentDecorator is the decorator base; and Milk, Mocha, Soy, and Whip are concrete decorators. A decorator keeps a Beverage-typed reference to its component, so it can wrap different drinks; a component can also be used by itself or wrapped. In the book’s Java code, a decorator subclasses the abstract Beverage class to match its type. That inheritance matches the contract; it does not supply the new behavior. The new behavior comes from composition and delegation. The beverage decorators need both `cost()` and `getDescription()`, because price and description are composed through the wrapper layers; the exercise below the diagram asks readers to work out both methods. The general diagram also shows that a concrete decorator may hold state or add its own methods; new behavior is typically added by computing before or after an existing method. An interface could serve as the component if the system allowed it; the example keeps the abstract class because Starbuzz already has one.

The Starbuzz Java code keeps `Beverage` unchanged: its description defaults to `Unknown Beverage`, `getDescription()` returns that description, and `cost()` remains abstract for each concrete drink. `CondimentDecorator` extends `Beverage`, stores a `Beverage beverage` field for the wrapped object, and requires concrete decorators to implement `getDescription()`. `Espresso` sets its description and returns $1.99; `HouseBlend` does the same with the House Blend Coffee description and a $0.89 cost. `Mocha` receives a `Beverage` in its constructor, stores that reference, appends `, Mocha` to the inner description, and returns `beverage.cost() + $0.20`. Soy and Whip follow the same structure. This is the book’s Java class implementation; Go has no class inheritance like this example.

A decorator is transparent only to code that uses the shared contract. If a client checks for a concrete type such as HouseBlend after the drink has been wrapped, the check may no longer succeed; if code keeps a reference to Soy instead of the outermost Whip decorator, Whip will not contribute to the result. Managing more objects increases the chance of mistakes while assembling a chain, so Factory or Builder is often used to centralize construction. The outermost decorator receives the client’s call; traversing several layers to turn “Mocha, Whip, Mocha” into “Whip, Double Mocha” goes beyond the pattern’s usual role. The book suggests two ways to handle that requirement if it is real: a separate formatter that parses the final description, or a structured list of descriptions instead of a string. The shared contract supports substitution for the operations it describes, but it does not erase every detail of the wrapper layers.

## Follow a drink from the outer layer to the inner one

Build the order Dark Roast + Mocha + Whip. Start with DarkRoast, wrap it in Mocha, and then wrap that result in Whip. The client calls cost() only on the outermost object. The call moves from Whip to Mocha and then to DarkRoast; as the result comes back out, each layer adds its charge:

| Step | Object receiving the call | What happens | Total returned so far |
| --- | --- | --- | ---: |
| 1 | Whip | Delegates cost() to Mocha. | Not yet |
| 2 | Mocha | Delegates to DarkRoast. | Not yet |
| 3 | DarkRoast | Returns the base price. | $0.99 |
| 4 | Mocha | Adds $0.20. | $1.19 |
| 5 | Whip | Adds $0.10. | $1.29 |

The book prices Dark Roast at $0.99, mocha at $0.20, and whip at $0.10, for a total of $1.29. The outer layer does not need to know how the inner calculation works. It knows that a Beverage has cost(), and it adds its own part after the wrapped object returns a value.

The “double mocha soy latte with whip” exercise checks whether we can build a longer chain. Its hint and solution combine HouseBlend at $0.89, Soy at $0.15, two Mocha layers at $0.20 each, and Whip at $0.10. Build the chain from the inside out: HouseBlend → Soy → Mocha → Mocha → Whip. When the client calls `cost()` on Whip, the call moves inward in this order: Whip → outer Mocha → inner Mocha → Soy → HouseBlend. As results return, HouseBlend returns $0.89; Soy adds $0.15 for $1.04; the two Mocha layers each add $0.20, producing $1.24 and then $1.44; Whip adds $0.10 for a total of $1.54. The prompt says “latte,” but the hint and answer use HouseBlend, so the calculation follows the objects actually constructed in the solution.

The chapter’s final test drive also combines descriptions and prices through the chain: Espresso $1.99, Dark Roast Coffee, Mocha, Mocha, Whip at $1.49, and House Blend Coffee, Soy, Mocha, Whip at $1.34. Each topping delegates to the wrapped object to get its description and cost, then appends or adds its own part.

## A change to the inner contract can affect the wrappers

The size exercise adds a `Size` enum to `Beverage` with `TALL`, `GRANDE`, and `VENTI`; the default is `TALL`, and `setSize()`/`getSize()` allow the size to be read and changed. Soy costs $0.10, $0.15, or $0.20 at those sizes. The book’s solution has `CondimentDecorator.getSize()` return `beverage.getSize()`, allowing the size to pass through each wrapper to the base drink. `Soy.cost()` first gets the base price, reads the wrapped drink’s size, and adds $0.10 for Tall, $0.15 for Grande, or $0.20 for Venti. This shows how a component contract change can require its wrappers to change too.

The exercise also reveals a limit of composition: when the component contract changes, decorators may need to change too. If every decorator must forward many new methods, reconsider whether the component exposes too much detail or needs a different API. Decorator reduces edits in some places; it does not make every change propagate for free.

The chapter names three more costs. A design may contain many small classes; a mistaken order or reference can lose the outermost behavior; and constructing an object with many nested decorators makes object creation longer. A Factory or Builder can centralize chain construction, but those object-creation patterns are separate topics. Add a wrapper only when it separates a responsibility that has a clear reason to exist and clients can still understand the call flow.

## I/O shows that wrappers can transform data too

In Java I/O, `InputStream` is the abstract component and `FilterInputStream` the abstract decorator; `FileInputStream`, `StringBufferInputStream`, and `ByteArrayInputStream` are some concrete components. `BufferedInputStream` wraps input with a buffer to improve performance; `ZipInputStream` adds the ability to read entries from ZIP files. The diagram also lists `PushbackInputStream`, `DataInputStream`, `InflaterInputStream`, and other decorators. Output streams use a similar design; `Reader`/`Writer` closely mirror it, with some differences. The example shows how the pattern can make a library with many small classes easier to understand, while the number of classes can also make the API overwhelming when we do not know how they compose. The chapter also implements `LowerCaseInputStream`, which wraps a stream and converts uppercase letters to lowercase.

That example illustrates the wrapper structure, but converting each byte to a char is a simplified Java example. In UTF-8, one character may occupy multiple bytes; we cannot correctly transform Unicode text by treating each byte as an independent character. When processing text in Go, decode according to the relevant encoding or use a string operation that understands UTF-8 instead of transforming arbitrary bytes.

LowerCaseInputStream overrides both `read()` for one byte and `read(byte[], offset, length)` for a byte array, so it lowercases input whether a client reads one byte at a time or in a batch. The single-byte method preserves `-1` as EOF; the bulk method transforms only the range beginning at `offset` that the wrapped reader returned. The book asks readers to write this decorator but omits imports and package declarations from the listing.

### Compose the streams and inspect the output

The test drive on the next page builds `FileInputStream("test.txt")` → `BufferedInputStream` → `LowerCaseInputStream`. The client works only with the outermost stream: it reads values until it receives `-1`, prints each one, and then closes the stream. The file begins with `I know the Decorator Pattern therefore I RULE!`; the output is `i know the decorator pattern therefore i rule!`. Following one byte through the chain, the file supplies it, the buffer adds buffered reading, and the outer decorator lowercases it before the client receives it.

The example treats each byte as a character to illustrate wrapping; in UTF-8, a character may span multiple bytes, so it cannot correctly transform Unicode by treating each byte as an independent character. When processing text in Go, decode the relevant encoding or use a string operation that understands UTF-8 instead of transforming arbitrary bytes.

Go has a similarly small contract in [io.Reader](https://pkg.go.dev/io@go1.27.4#Reader): a type reads through a Read method. gzip.NewReader accepts an io.Reader and returns a decompressor reader, but its contract also adds Close; it does not close the underlying reader, and the checksum is verified only when the input has been read through io.EOF. This example reminds us that two layers may share a core method while carrying additional resource or state obligations. A client must understand the actual contract it needs, not just recognize a wrapper.

## Middleware is a decorator around a handler

In a Go server, middleware commonly takes a handler and returns another handler that wraps it. In net/http, the contract is http.Handler with a ServeHTTP method; http.HandlerFunc lets us use a function with the right signature as a handler. ServeHTTP does not return an error: the handler writes a response through http.ResponseWriter and then returns to signal that the request is complete. A service error is therefore usually handled at an adapter boundary: translate it to a status and body according to HTTP policy instead of expecting middleware to receive an error return from ServeHTTP.

When we need to represent retry and error propagation explicitly in a service, we can use a small function contract. Request and Response below are data only; behavior belongs to the handler and middleware. Middleware returns a new handler with the same signature as the original:

~~~go
type Request struct {
    Token  string
    Path   string
    UserID string
}

type Response struct {
    Available int
}

type Handler func(context.Context, Request) (Response, error)
type Middleware func(Handler) Handler

func Chain(next Handler, middleware ...Middleware) Handler {
    for i := len(middleware) - 1; i >= 0; i-- {
        next = middleware[i](next)
    }
    return next
}
~~~

Chain(endpoint, auth, log, metrics, retry) creates the nesting order auth → log → metrics → retry → endpoint. The loop walks backward through the list so the first middleware passed is the first one entered. When the endpoint returns, the result travels outward in reverse order. Some libraries use a different argument convention for their chain function; always check the specific convention before reading or ordering middleware.

## Authentication, logs, and metrics observe different boundaries

Authentication usually decides whether the next handler may run. If it rejects the request, the middleware returns an error without calling next. Authenticate below is a function type describing an authentication operation; it does not hold business state:

The example assumes authenticate and record are configured and non-nil. If a constructor receives them from configuration or dependency wiring, validate required functions when building the pipeline so the error appears early instead of when the first request calls a nil function.

~~~go
type Authenticate func(context.Context, string) (string, error)

func WithAuth(authenticate Authenticate) Middleware {
    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            userID, err := authenticate(ctx, request.Token)
            if err != nil {
                return Response{}, fmt.Errorf("authenticate request: %w", err)
            }
            request.UserID = userID
            return next(ctx, request)
        }
    }
}

type Record func(path string, elapsed time.Duration, err error)

func WithRecord(record Record) Middleware {
    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            started := time.Now()
            response, err := next(ctx, request)
            record(request.Path, time.Since(started), err)
            return response, err
        }
    }
}
~~~

WithRecord can be connected to a logger that records duration and errors, or to a metric recorder that counts successful and failed requests. It does not record the token; a token is an authentication secret, not a convenient log field. The callback runs synchronously in this example. If telemetry delivery can block the request or panic, handle that policy explicitly; an instrumentation layer should not silently change the business result.

The layer’s position determines what it observes. If Log wraps Retry, it sees the total request duration and final result. If Log is inside Retry, it runs for each attempt. Metrics work the same way: outside retry they count requests; inside retry they count attempts. Both measurements can be useful, but they answer different questions.

Authentication order also matters. Log → Auth → Handler lets the log record rejected requests; Auth → Log → Handler may return an authentication error before logging runs. If a generic retry wraps authentication, it may repeat an authentication error. Choose the order based on what you need to observe and which failures may be repeated, not just on which arrangement looks neat.

Keep one request with an invalid token, maxAttempts set to 2, and an intentionally wrong retry predicate that accepts every error. With Auth → Retry → Handler, authentication returns ErrUnauthenticated before Retry is reached: authentication runs once, while Retry and the handler do not run. Reorder the stack to Retry → Auth → Handler and Retry calls authentication twice before returning the error; the handler still does not run. If Log is inside Retry, it also records two rejections. The only design condition just changed is Auth’s position relative to Retry; the broad predicate makes the consequence visible. A correct policy excludes authentication errors from retryable failures and usually places Auth before backend retry.

## Retry makes order and side effects visible

Assume the client is authenticated and GET /stock/SKU-7 only reads data. The endpoint returns ErrTemporarilyUnavailable on the first read before producing a response; on the second it returns Available: 12. The handler does not write to a database, send email, or charge a customer. A bounded retry only retries temporary errors and waits according to a cancelable policy:

~~~go
func WithRetry(
    maxAttempts int,
    retryable func(error) bool,
    wait func(context.Context, int) error,
) (Middleware, error) {
    if maxAttempts < 1 || retryable == nil || wait == nil {
        return nil, errors.New("invalid retry policy")
    }

    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            var lastErr error

            for attempt := 1; attempt <= maxAttempts; attempt++ {
                if err := ctx.Err(); err != nil {
                    if lastErr == nil {
                        return Response{}, err
                    }
                    return Response{}, errors.Join(lastErr, err)
                }

                response, err := next(ctx, request)
                if err == nil {
                    return response, nil
                }
                lastErr = err

                if attempt == maxAttempts || !retryable(err) {
                    return Response{}, err
                }
                if err := wait(ctx, attempt); err != nil {
                    return Response{}, errors.Join(lastErr, err)
                }
            }
            return Response{}, lastErr
        }
    }, nil
}
~~~

This snippet assumes that a handler returning an error does not also return a partial response that must be retained; maxAttempts includes the initial call. retryable must classify errors selectively, commonly with errors.Is, and wait owns the application’s backoff/jitter policy. errors.Join was added in Go 1.20. Checking ctx.Err() stops before a new attempt when the caller has canceled; wait must also respect the [context](/en/notes/go/context/). This is an explanatory skeleton, not a complete retry policy for every API.

With the order Auth → Log → Metrics → Retry → Endpoint, the trace is:

| Time | Layer | What it observes |
| --- | --- | --- |
| 1 | Auth | Authenticates once; token is valid. |
| 2 | Log | Starts one request record. |
| 3 | Metrics | Starts one request-duration measurement. |
| 4 | Retry | Calls the endpoint once; it returns a temporary error. |
| 5 | Retry | Waits, then calls the endpoint again; receives Available: 12. |
| 6 | Metrics, then Log | Each records one successful result; elapsed time includes both attempts and the wait. |

If we change the order to Auth → Retry → Log → Metrics → Endpoint, authentication still runs once, but Log and Metrics are inside Retry: the first records an error and the second records success. The endpoint still receives two calls; the number of records changes from one request to two attempts. This observable change comes only from wrapper order, not from the temporary error going away.

Retry is safe in this trace because the handler is a read and the failed attempt has no write side effect. If a handler sends email, charges a card, or creates an order before returning an error because the response was lost, the next attempt may repeat an effect that already happened. When the result of a write is uncertain, do not retry merely because an error appeared; use an idempotency key or a deduplication protocol at the right state boundary.

## Preserve errors and do not hide repeated calls

A wrapper should preserve the core behavior of its contract. A logger can record an error and return that same error; if it adds context, use %w so the caller can still inspect the original. Retry middleware should repeat a call only when its predicate says the error is retryable; authentication errors, invalid data, or business errors usually return immediately. context.Context carries a deadline and cancellation signal; it does not revoke a request that has already run or undo a side effect.

In net/http, a handler writes the response directly. Once it has written headers or a body, middleware cannot pretend no response was produced and safely rerun the whole handler. If a wrapper around `http.ResponseWriter` captures status, preserve capabilities in the way the caller uses them: direct type assertions to `http.Flusher` or `http.Hijacker` require the wrapper to expose those interfaces, while `http.NewResponseController` (Go 1.20+) can pass through a wrapper that implements `Unwrap() http.ResponseWriter` to call supported capabilities on the underlying writer. This is why retry usually belongs around a service call with an explicit error contract, not in an arbitrary wrapper that calls `ServeHTTP` again.

A normal request usually passes through each middleware once. Retry is the intentional exception: it calls next up to maxAttempts times. If a logger or handler calls next twice because of a bug, it may create a duplicate response or side effect. A panic is also different from an error return: a wrapper should not recover and turn a panic into success or an ordinary retry error. Recover only at a boundary with a specific policy, record the panic, and decide on a response; otherwise let it propagate according to the server/runtime behavior.

## Use decorators when the extension has a clear boundary

Decorator fits when we want to combine an additional responsibility, such as buffering around a reader or auth/log/metrics around a handler; the contract between layers remains clear and order matters. It fits poorly when clients depend on concrete types, decorators need to inspect deep details of one another, chain construction becomes hard to follow, or each wrapper must forward too much state and too many methods.

The Design Toolbox recaps four object-oriented basics—abstraction, encapsulation, polymorphism, and inheritance—then revisits the principles from earlier chapters: encapsulate what varies, favor composition over inheritance, program to interfaces rather than concrete implementations, keep coupling between interacting objects low, and design extension points so behavior can be added with fewer changes to stable code. The earlier patterns illustrate these ideas: Strategy packages interchangeable algorithms, Observer creates a one-to-many relationship between a Subject and its Observers, and Decorator attaches a new responsibility by wrapping an object. See the [Strategy](/en/notes/go/strategy-functions-and-composition/), [Observer](/en/notes/go/observer-events-and-local-notification/), and [SOLID](/en/notes/fundamentals/solid/) notes.

The chapter recap also names Decorator’s specific conditions: each decorator preserves the component’s contract; several decorators can wrap one component; a wrapper adds behavior before or after an inner call, or replaces part of it; and a client usually need not know that a decorator is present when it depends only on the shared abstraction. That transparency ends when a client checks a concrete type. Inheritance is one way to extend a design, but not automatically the best way to make it flexible; composition and delegation often let us combine behavior at runtime. The trade-off is that a design may contain many small objects and become hard to follow when wrappers multiply. Extending without changing stable code is a change-control goal, not a promise that every interface or API is immune to change.

The GoF catalog classifies Decorator as **Structural** even though the wrapper introduces new behavior. The classification follows its focus: composing objects into a more flexible structure. Behavioral patterns more often focus on how objects communicate and divide responsibility. A pattern may appear to fit more than one group, and another catalog may group it differently, so use the label to navigate rather than infer the mechanism from the category name alone.

**Check yourself:** the first endpoint call times out after creating an order but before the client receives a response. Retry runs once more, and the second call creates another order. Can we conclude that the first order was not created?

**No.** The error says the caller did not receive a successful result; it does not prove that the side effect did not happen. Use an idempotency key so both attempts represent the same command, or do not retry automatically until the system can determine the outcome. Changing the example from an inventory GET to order creation changes whether retry is safe, even though the middleware stack is unchanged.

## Sources and adaptation scope

The foundation is *Head First Design Patterns*, 2nd edition, Chapter 3, “The Decorator Pattern: Decorating Objects,” PDF pages 117–146 (printed pages 79–108). The note follows the full Starbuzz story: subclass explosion, condiment flags and their solution, the Open–Closed Principle and its limits, composition/delegation, component and decorator contracts, nested price and description calculations, the double-mocha/soy/whip exercise and its call/return order, the size change, Java I/O decorators and their test output, the interview about concrete types and construction complexity, the Design Toolbox, and the chapter recap. The byte example remains in its intended role as a Java illustration; it is not presented as Unicode-processing guidance for Go. Chapter 13, PDF pp.609–616, provides separate support for classifying Decorator as Structural and for the purpose-based taxonomy; the wrapper mechanism remains grounded in Chapter 3.

The Go middleware contract was checked against the [net/http package](https://pkg.go.dev/net/http@go1.27.4#Handler): Handler uses ServeHTTP, HandlerFunc is an adapter, the response is written through ResponseWriter, and a handler completes when ServeHTTP returns. For optional capabilities, [ResponseController](https://pkg.go.dev/net/http@go1.27.4#ResponseController) can pass through a wrapper that provides `Unwrap()`. The service wrapper uses a separate function type with an error result; that signature is not attributed to http.Handler.

The relevant function, method, and interface rules were checked against the [Go specification](https://go.dev/ref/spec). Request cancellation and deadlines were checked against the [context package](https://pkg.go.dev/context); retry classification and error-tree behavior were checked against the [errors package](https://pkg.go.dev/errors). Error/panic handling and guidance to keep abstractions simple were checked against [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html). These sources document contracts and recommendations; they do not claim every handler needs a decorator or that every request is safe to retry.

