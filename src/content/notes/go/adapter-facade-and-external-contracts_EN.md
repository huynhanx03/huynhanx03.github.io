---
title: "Adapter, Facade, and External Contracts"
category: "Go"
tags: ["golang", "adapter", "facade", "boundaries", "integration", "clean-architecture"]
description: "Distinguish Adapter, Facade, and Decorator; design Go contracts around application needs, preserve meaning across provider integrations, and contain external change."
updated: 2026-11-26
translationKey: "go/adapter-facade-and-external-contracts"
---

A payment service should be able to change providers without rewriting its order flow. Two providers may use different field names, status codes, and procedures. If we only rename fields to make them look alike, then collapse “funds authorized” and “funds captured” into one state, the code may look uniform while its behavior is wrong.

An **Adapter** translates one contract into another so two incompatible parts can work together. A **Facade** gathers a multi-step subsystem behind a simpler interface. Either can wrap one object or many; their intent is what distinguishes them. In Go, the application-side contract should use the concepts the application needs. A data struct should still hold data only; an adapter or service performs translation and behavior.

The Go snippets below are design examples for discussion; they have not been run. For background, see [functions](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

## When two interfaces do not fit

Suppose an application already uses one payment contract but needs to integrate another provider. The new API may require a different request type, return its own result codes, or require several calls. We do not want the use case to know every provider method name, and we usually cannot change an external library to suit our application.

An Adapter sits between the two sides. The application calls a contract it understands; the Adapter turns the request into provider calls, receives the response, and translates it back into application terms. The caller depends on the target interface it needs, while the Adapter depends on the concrete adaptee.

The goal is not to make two genuinely different systems pretend to be identical. We create a stable boundary for the meaning they really share and retain differences the application still needs to know about.

The chapter opens with a **power adapter**: a British wall outlet and an American laptop plug do not fit, so an adapter provides the connection the laptop expects. The software analogy keeps the client and vendor/library intact and inserts translation between them. A physical adapter may also need to handle electrical characteristics; likewise, a software Adapter may convert units, states, or a sequence of calls instead of merely renaming methods.

## The book’s example: making a Turkey look like a Duck

The original example has two incompatible contracts. `Duck` offers `quack()` and `fly()`; `Turkey` offers `gobble()` and `fly()`. A Mallard makes a quacking sound and flies a long distance. A WildTurkey gobbles, and each call to `fly()` covers only a short distance.

`TurkeyAdapter` holds a `Turkey` through composition but exposes the `Duck` interface. It translates `quack()` into `gobble()`. When the client calls `fly()`, the Adapter calls `turkey.fly()` five times to approximate the longer flight expected from a `Duck`. This is a teaching choice, not a guarantee that five short flights are always equivalent to one long flight.

| Pattern role | Object in the example |
| --- | --- |
| Client | A test function that accepts a `Duck` |
| Target | The `Duck` interface already known to the client |
| Adapter | `TurkeyAdapter`, which implements `Duck` |
| Adaptee | `WildTurkey`, which provides the `Turkey` interface |

The key detail is that the test passes both a MallardDuck and a TurkeyAdapter to the same function. The function only calls `quack()` and `fly()`; it does not need a branch for Turkey. Directly, the Turkey gobbles and makes one short flight; through the Adapter, it still gobbles but makes five short flights. The test shows that the client is decoupled from the concrete class, while exposing an important limit: matching method names does not guarantee matching behavior.

In Go, interfaces and composition usually express the same idea; this is a Go adaptation of the book’s Java example:

~~~go
type Duck interface {
    Quack()
    Fly()
}

type Turkey interface {
    Gobble()
    Fly()
}

type TurkeyAdapter struct {
    turkey Turkey
}

func (a TurkeyAdapter) Quack() {
    a.turkey.Gobble()
}

func (a TurkeyAdapter) Fly() {
    for i := 0; i < 5; i++ {
        a.turkey.Fly()
    }
}
~~~

In production code, the number of calls must come from a verifiable contract and behavior, not simply from the book’s example. Repeating an operation with side effects can be much more serious than producing a different flight distance.

## Follow one call through an Adapter

We can trace a request in four steps:

1. The use case creates a request in application terms: an operation ID, an amount in minor currency units, and a currency.
2. The Adapter maps those values to the request expected by the provider SDK.
3. The provider returns its own status code, ID, and errors.
4. The Adapter maps the result to application states and errors, so the caller does not have to read SDK codes directly.

The client does not call methods on the adaptee. The Adapter receives a call through the target interface, performs one or more calls on the adaptee, and returns a result to the client. An Adapter may hold multiple adaptees when it must combine them to satisfy the target; the number of wrapped objects does not determine the pattern.

The chapter’s formal definition can be stated simply: **an Adapter converts a class interface into the interface a client expects, allowing classes with otherwise incompatible interfaces to work together.** In the runtime diagram, the client depends only on `Target`; the Adapter implements `Target`, holds the Adaptee, and turns `request()` into one or more concrete calls such as `specificRequest()`. Because the client depends on a contract rather than an implementation, another `Target` implementation can be introduced after the client has been written.

## Define the contract close to the application

A contract should express what the application needs to do, rather than copying a vendor API into the use case. The following are plain data and a small interface needed by a consumer:

~~~go
type CreatePaymentRequest struct {
    OperationID string
    AmountMinor int64
    Currency    string
}

type PaymentState string

const (
    PaymentPending    PaymentState = "pending"
    PaymentAuthorized PaymentState = "authorized"
    PaymentCaptured   PaymentState = "captured"
    PaymentDeclined   PaymentState = "declined"
)

type PaymentOutcome struct {
    ProviderReference string
    State             PaymentState
}

type PaymentGateway interface {
    Create(context.Context, CreatePaymentRequest) (PaymentOutcome, error)
}
~~~

The request and outcome contain data only; they do not create a payment or choose policy. The use case owns rules such as when an order may be shipped. The Adapter translates the contract while preserving the result’s meaning. A small interface lets a consumer state exactly what it needs. If a consumer only creates payments, do not make it depend on every administrative API in an SDK.

In Go, concrete types satisfy interfaces implicitly. A use-case package can often define a local interface because it knows which behavior it needs. Go’s review guidance also recommends avoiding interfaces created too early just to mirror a concrete type. This is design guidance, not a compiler rule; a deliberately shared abstraction may still belong in the package that provides it.

## Map states, not only field names

Let us use two fictional providers to make the difference visible. North returns AUTH_OK when it has authorized funds but has not captured them. South returns PAYMENT_DONE after the funds have been captured. If an Adapter maps both codes to Succeeded, the use case could ship an order too early when using North.

| Provider response | Meaning in this example | Application state | Effect on the use case |
| --- | --- | --- | --- |
| North: AUTH_OK | Authorized; funds not captured | Authorized | Do not treat as collected funds |
| North: CAPTURED | Funds captured | Captured | A later step may proceed if policy allows |
| South: PAYMENT_DONE | Funds captured | Captured | Same meaning as North’s Captured |
| South: REVIEW | More processing is pending | Pending | Track the result; do not report final failure |
| Either: business decline | Provider rejected the transaction | Declined or a domain error, per contract | Do not blindly retry as if it were a network error |

The provider codes, fields, and states in this table are fictional; they do not describe a real provider API. What matters is preserving the distinction between authorization, capture, pending, and decline. If a provider has no equivalent capture operation, an Adapter cannot invent the same guarantee. The application may need a narrower contract, a different workflow, or to reject that provider for this use case.

## Translate requests and results in the Adapter

A concrete Adapter can translate the application contract into North’s API, then translate response codes back into standard states. NorthRequest, NorthResponse, and NorthClient below stand for vendor SDK types; they are not application models.

~~~go
type NorthAdapter struct {
    client *NorthClient
}

func (a NorthAdapter) Create(
    ctx context.Context,
    request CreatePaymentRequest,
) (PaymentOutcome, error) {
    response, err := a.client.Submit(ctx, NorthRequest{
        MerchantRequestID: request.OperationID,
        AmountInCents:     request.AmountMinor,
        CurrencyCode:      request.Currency,
    })
    if err != nil {
        return PaymentOutcome{}, translateNorthError(err)
    }

    switch response.Code {
    case "AUTH_OK":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentAuthorized,
        }, nil
    case "CAPTURED":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentCaptured,
        }, nil
    case "DECLINED":
        return PaymentOutcome{
            ProviderReference: response.TransactionID,
            State:             PaymentDeclined,
        }, nil
    default:
        return PaymentOutcome{}, fmt.Errorf(
            "north returned an unsupported payment code %q", response.Code,
        )
    }
}
~~~

The Adapter does more than rename AmountMinor to AmountInCents. It decides which codes mean a business result, which mean pending work, and which do not provide enough information to conclude anything. An unfamiliar state should not become success by default. A clear error can reveal a new API version or a contract case we have not handled.

## Translate errors while retaining what the caller needs

Not every bad response is the same kind of result. A limit rejection is a business outcome. A timeout after sending the request may leave the result unknown. Invalid credentials usually require configuration changes. Temporary overload may be retryable under a policy.

The Adapter should map differences the caller needs to know into application error contracts, while retaining diagnostic details such as provider code, request ID, and cause. Do not expose a raw SDK error through a public API if it contains internal details; do not erase the cause so operations staff cannot locate the transaction.

After a timeout, we cannot infer that the provider did not create a transaction. Look it up by OperationID, or resend with the same identity if the provider contract guarantees deduplication. Do not generate a new ID for every attempt: the system could turn one payment intent into several transactions.

## Object adapters and class adapters

An **object adapter** holds an adaptee through composition and delegates calls to it. It can wrap one implementation or a subclass, and it can combine several components. The chapter uses this form for TurkeyAdapter and EnumerationIterator.

A **class adapter** uses inheritance to become both the target and the adaptee. The book’s example inherits from two classes, so it needs multiple inheritance, which Java does not support. In Go, embedding does not create a subtype, and Go has no class inheritance. We usually use composition, write the methods that perform the translation, and let the compiler check that the target interface is satisfied.

| Aspect | Object adapter | Class adapter |
| --- | --- | --- |
| How it combines the roles | The Adapter holds an Adaptee object and delegates | The Adapter inherits from Target and Adaptee |
| Flexibility | Can wrap any object assignable to the Adaptee type, including a subclass instance | Bound to the inherited Adaptee class; cannot swap an arbitrary adaptee object at runtime |
| Changing behavior | Adds mappings around the wrapped object | The class Adapter can override inherited behavior |
| Structural cost | Needs a reference and forwarding calls | Needs no separate Adaptee object, but requires multiple inheritance |

These are two implementations of the same idea, not two different patterns. An object adapter is more flexible when implementations need to be swapped or dependencies combined. A class adapter can directly access and override inherited behavior, but is constrained by the inheritance tree and cannot wrap an arbitrary subclass object at runtime. If a subclass adds behavior the client needs, design an Adapter for that behavior; inheritance does not create the necessary mapping by itself.

The Q&A on page 282 also ties the cost to the breadth of `Target`: more operations mean more mappings to write and keep correct. Compare that effort with changing the client. If there is only one small client, changing it may be simpler; if many clients need the same compatibility, one Adapter can gather the change in one place and be easier to maintain. The choice depends on the number of callers and the scope of change; it is not a rule that every difference needs an Adapter.

## One Adapter can support both directions

If part of a system uses a new interface while an old client still needs the old one, a **two-way Adapter** can implement both contracts and translate calls in either direction. This can help during a transition when both sides genuinely need to communicate both ways.

It is not the default choice. The two interfaces may evolve differently, and implementing both can make it unclear which contract is authoritative. When possible, keep one target inside the application and put an Adapter at the boundary. Use a two-way Adapter only when a real caller needs both directions.

## Enumeration and Iterator: translating the contract a client uses

The chapter uses a real Java example. Early collections such as `Vector`, `Stack`, and `Hashtable` expose `elements()` to return an `Enumeration`; a client can traverse elements without knowing how the collection stores them. Newer collections use `Iterator`, which also traverses elements but adds an operation to remove the current element.

| Intent | `Enumeration` (adaptee) | `Iterator` (target) |
| --- | --- | --- |
| Is another element available? | `hasMoreElements()` | `hasNext()` |
| Get the next element | `nextElement()` | `next()` |
| Remove the current element | Not available | `remove()` |

`EnumerationIterator` wraps an `Enumeration` and exposes `Iterator`. The two reading operations delegate fairly directly: `hasNext()` calls `hasMoreElements()`, and `next()` calls `nextElement()`. This lets a newer client use the `Iterator` contract with a source that only provides `Enumeration`, without changing the old collection class.

The Go standard library does not define this exact Java pair of interfaces. The following is a **teaching adaptation**, not Go’s standard iterator API. `(T, error)` represents an element read that may fail; removal returns a clear error because the source has no such capability.

~~~go
import "errors"

var ErrUnsupportedOperation = errors.New("remove is not supported")

type Enumeration[T any] interface {
    HasMoreElements() bool
    NextElement() (T, error)
}

type Iterator[T any] interface {
    HasNext() bool
    Next() (T, error)
    Remove() error
}

type EnumerationIterator[T any] struct {
    source Enumeration[T]
}

func (a EnumerationIterator[T]) HasNext() bool {
    return a.source.HasMoreElements()
}

func (a EnumerationIterator[T]) Next() (T, error) {
    return a.source.NextElement()
}

func (EnumerationIterator[T]) Remove() error {
    return ErrUnsupportedOperation
}
~~~

## When the target requests a method the adaptee does not support

Java’s Enumeration has hasMoreElements and nextElement. Iterator has hasNext, next, and remove. The first two methods map fairly directly. Enumeration cannot remove an element, so the book’s EnumerationIterator throws UnsupportedOperationException when a caller invokes remove.

This is an imperfect but honest Adapter: the caller can still learn that the operation is unsupported. The Java implementation stores the `Enumeration` in a field and accepts it in the constructor; `hasNext()` and `next()` delegate as shown in the table, while `remove()` throws `UnsupportedOperationException`. Another option is a smaller target if the consumer does not need removal. Do not return fake success or silently ignore a remove request.

The reverse exercise starts with an `ArrayList` that provides an `Iterator`, while the client requires an `Enumeration`. The book’s solution stores the `Iterator` in `IteratorEnumeration`, then delegates `hasMoreElements()` to `hasNext()` and `nextElement()` to `next()`. In Java, the class stores an `Iterator<?>` and implements `Enumeration<Object>`; it forwards elements without changing their data. Here is a Go adaptation of that mapping using the teaching interfaces above:

~~~go
type IteratorEnumeration[T any] struct {
    source Iterator[T]
}

func (a IteratorEnumeration[T]) HasMoreElements() bool {
    return a.source.HasNext()
}

func (a IteratorEnumeration[T]) NextElement() (T, error) {
    return a.source.Next()
}
~~~

The `Enumeration` target does not expose removal, so the Adapter does not forward `Remove()`. The Duck/Turkey exercise also works in both directions. TurkeyAdapter turns gobble into quack, then calls turkey.fly repeatedly to approximate a longer flight. The Java DuckAdapter solution holds a `Duck` and a random number generator; `gobble()` calls `duck.quack()`, while `fly()` calls `duck.fly()` only when `rand.nextInt(5) == 0`. The duck therefore flies once in five calls on average; this is the exercise’s rule, not a real-world guarantee. It reminds us that renaming methods does not automatically translate an object’s capabilities or behavior.

## Adapter, Facade, and Decorator have different intents

| Pattern | Question to ask | What it changes |
| --- | --- | --- |
| Adapter | Which target does the client need, and what interface does the adaptee provide? | Translates the interface and maps requests and responses |
| Facade | Must the client coordinate too many parts of a subsystem? | Offers a simpler, higher-level surface for part or all of a subsystem |
| Decorator | Do we need to add a responsibility while keeping the object’s interface? | Adds behavior around an object without changing the contract used by its caller |

Adapter and Facade can both wrap several objects; the count does not distinguish them. A Facade does not necessarily translate one interface into another interface already expected by the client. Decorators can be chained; each preserves the interface and adds a responsibility. If a wrapper changes what a call means, it is not merely a Decorator.

The book’s dialogue focuses on the question **what kind of change does the caller need?** An Adapter fits a class with a different interface into the contract the client already uses, so the client can use a new library without following its API. A Decorator keeps the same interface so callers continue to use it while the object gains a responsibility or behavior. Their wrappers can look similar; intent determines the pattern. A Decorator around a broad interface may need to delegate many methods, and many layers can make calls hard to follow. An Adapter also becomes expensive when `Target` is too broad, because each method must be translated faithfully.

## A Facade gathers a subsystem workflow behind one call

A home theater may include a popcorn popper, lights, screen, projector, amplifier, tuner, and streaming player. To watch a movie, a client must turn on the popper and start it, dim the lights, lower the screen, turn on the projector and select widescreen, configure the amplifier, turn on the player, and then play the movie. Ending the movie requires a different shutdown sequence.

In the diagram, several classes expose their own methods and cross-connections. A caller must remember both the order and each device’s interface. The exercise also asks about related tasks: must shutdown repeat the steps in reverse, is listening to the radio simpler, and will an upgrade change the procedure? These questions reveal a workflow that the client currently has to manage and that can change.

**HomeTheaterFacade** holds references to the components and offers high-level methods such as `watchMovie()`, `endMovie()`, `listenToRadio()`, and `endRadio()`. The book’s formal definition says a Facade provides a unified interface to a set of subsystem interfaces: a higher-level surface that makes the subsystem easier to use and reduces coupling between clients and its components. Its constructor receives the subsystem collaborators and assigns them to fields; it does not create the devices itself. The `watchMovie()` example groups these 13 subsystem calls into one operation:

| Order | Subsystem call | Purpose |
| ---: | --- | --- |
| 1 | `popper.on()` | Turn on the popcorn popper |
| 2 | `popper.pop()` | Start popping |
| 3 | `lights.dim(10)` | Dim the lights to 10% |
| 4 | `screen.down()` | Lower the screen |
| 5 | `projector.on()` | Turn on the projector |
| 6 | `projector.setInput(player)` | Select the player as the input |
| 7 | `projector.wideScreenMode()` | Select widescreen mode |
| 8 | `amp.on()` | Turn on the amplifier |
| 9 | `amp.setStreamingPlayer(player)` | Connect the amplifier to the player |
| 10 | `amp.setSurroundSound()` | Select surround sound |
| 11 | `amp.setVolume(5)` | Set the volume to level 5 |
| 12 | `player.on()` | Turn on the player |
| 13 | `player.play(movie)` | Play the movie |

The client calls one Facade method instead of invoking all 13 methods across several subsystems. One detail matters when comparing the code: the checklist includes `projector.setInput(player)`, but the `watchMovie()` method on the following page omits that call; its code only turns on the projector and selects widescreen mode. The checklist describes the manual workflow, while the printed implementation does not match all 13 steps line for line.

The example’s `endMovie()` uses its own shutdown sequence: turn off the popper, turn the lights back on, raise the screen, turn off the projector, turn off the amplifier, stop the player, then turn off the player. It does not simply reverse every startup step—for example, the tuner is not part of watching a movie. The test drive creates the components, passes them to the Facade constructor, then calls `watchMovie("Raiders of the Lost Ark")` and `endMovie()`. Its output confirms that the Facade delegates popcorn, lighting, screen, projector/audio setup, playback, and then shutdown. The printed run shows a 16x9 widescreen projector, surround sound with five speakers and one subwoofer, and playback of “Raiders of the Lost Ark.” The Facade combines existing dependencies; the test drive constructs them externally and passes them in.

Lower-level objects remain available when a caller needs an advanced feature; the Facade gives a simpler way to use the system without removing its underlying components. It may also add a little useful logic—for example, ensuring that the popper is on before starting it—instead of merely forwarding a call. A subsystem can have several Facades for different needs. Beyond convenience, the benefit is that the client depends on the Facade’s stable interface, so a change in manufacturer or underlying implementation often does not force a corresponding client change.

A Facade may know a little about the required order, such as turning on the popcorn maker before starting it. Under this system’s conventions, business policy still belongs in a use case or service; a Facade should not become the home for every order, refund, or retry decision. Several Facades may provide different views of the same subsystem when callers have different needs.

The chapter’s diagram also shows that if a subsystem is very complex and its classes are heavily interconnected, Facades can be layered to group relationships. Each extra layer has a cost, so add one only when it makes the boundary easier to understand.

## A Facade must not hide its failure guarantees

A Facade can have a concise interface and still tell the caller which work succeeded, is pending, or failed. If watchMovie returns nil even though the amplifier could not turn on, the interface became simpler by deleting information the caller needs.

For payments, a Facade might group provider calls, status lookup, and audit recording if that orchestration has a clear technical contract. But deciding which order can be refunded or when it may ship is application policy for the use case or service. Fewer calls do not justify promising a transaction or rollback that the subsystem does not provide.

An AC travel adapter illustrates the boundary with Decorator: a travel adapter changes the plug shape; adding surge protection, indicator lights, bells, or another feature while preserving the electrical interface is an added responsibility, which fits Decorator better. The Brain Power question on p.291 asks this directly; the answer is Decorator because it adds features without changing the interface. A wrapper may both translate and add behavior, but its design should make both reasons clear.

## The Principle of Least Knowledge reduces direct relationships

The book states the principle as **“talk only to your immediate friends.”** The Principle of Least Knowledge asks us to notice how many classes an object interacts with and how it reaches those collaborators. Long dependency chains make changes in one part more likely to ripple into another and make the system harder to understand and maintain.

Calls should be limited to four groups:

1. The object itself.
2. An object passed to the method as a parameter.
3. An object the method creates or instantiates.
4. A component of the object, meaning an object it directly holds.

The book asks how many classes `station.getThermometer().getTemperature()` couples together. The caller gets a Thermometer from WeatherStation and then calls a method on the returned object; it must know that Thermometer exists. To apply the principle, let WeatherStation expose `getTemperature()` and ask its Thermometer internally. The caller requests what it needs, while the object that owns the internal structure handles it.

A Facade can limit how much of a subsystem a client needs to know, but the principle applies to object relationships generally, not only to Facades.

The chapter’s `Car.start(key)` example demonstrates the four allowed groups: `key.turns()` calls a method on a parameter; `new Doors()` creates an object and then calls `doors.lock()`; `engine.start()` calls a Car component; and `updateDashboardDisplay()` calls a method on Car itself. When authorization succeeds, these objects cooperate without Car following a long chain of objects.

This is guidance for managing coupling, not a rule that bans dots. The chapter’s exercise treats the direct call chain as a violation. It treats a version that retrieves Thermometer and passes it to a helper as compliant with the literal list because the helper receives it as a parameter. But if the helper only hides the dependency, the module’s actual knowledge may not have changed. Evaluate the purpose and stability of the boundary rather than counting dots.

The book treats **Law of Demeter** and **Principle of Least Knowledge** as names for the same principle, but prefers “principle” because “law” can sound like a mandatory command. The principle guides judgment; it does not replace it. The book names `System.out.println()` as a common Java example and asks whether we should care. The answer is to weigh the impact in context instead of applying the principle mechanically.

Applying the principle has costs: more wrapper classes, more forwarding calls, greater development time, and possibly lower runtime performance. The book recommends weighing those costs against clearer, more maintainable dependencies. Use the principle when it limits relationships likely to change; do not turn every field into another Facade.

## Keep third-party libraries behind a narrow boundary

Chapter 26, written by James Grenning, opens with a familiar problem: software rarely consists only of code owned by one team. We may buy an SDK, use open-source libraries, or receive a component from another team. That foreign code must be integrated without making every use case understand its details. The Hydra story shows how to do this in a pressure-measurement system.

The author’s brother had a product for technicians who test high-capacity water pumps in commercial or industrial buildings. Water is run through nozzles; technicians measure pressure beside the pump and at several outdoor outlets, record it by hand, and use nozzle geometry to derive flow rate. Pump capacity is measured in thousands of gallons per minute. Water runs to the curb and storm drain, while a manual test often takes 20–30 minutes and wastes a lot of water.

The team wanted an electronic gauge to send readings every second to a tablet or phone. Bluetooth worked in the lab, but the brick wall between the pump and operator made it fail in the field. They switched to off-the-shelf IoT infrastructure: the p.505 diagram shows sensor radios on an IoT LAN, a Linux hub connected to that network, and a tablet browser reaching the hub over Wi-Fi. This carried readings through walls, but it also introduced a vendor framework and protocol into the product.

The vendor already had radios and an application stack in Python, so the team could build a proof of concept quickly. At the prototype stage, cost was not the main concern; by the time the product reached market, that could change. The fast-growing IoT vendor could also go out of business or be acquired. The team wanted to preserve its business-logic investment, so it depended only on the vendor infrastructure it needed. They started from the vendor’s “hello world” application and turned it into a layer that contained those dependencies. The small Linux hub had a full Python environment, while the microcontroller-driven radios ran MicroPython. The SDK was broad, but the use case needed only a small amount of message passing; using a narrow slice avoided coupling the application to the vendor’s entire interface.

`HydraNetwork` wraps the vendor’s RPC calls and infrastructure. At startup, the hub broadcasts `announceHub` and polls the framework for replies. RPC invokes a function with that name on each radio; the radio remembers the hub address, reads `nodeIdentity()`, and sends an ACK with that information. `HydraNetwork.processAck()` receives the ACK through an injected callback (`ack_handler`, an instance of `HydraDataSource` in the example) and passes it to the application. The `announceHub` ACK only confirms that the radio has learned the hub; the application has no further work to do for it.

Once a second, `HydraDataSource.flow_update()` advances `sync_token` and broadcasts `initiateRead` with that token. Replies arrive asynchronously. When the next second begins, the report for the previous second is saved; the token associates each measurement with the interval that requested it. The token alone does not guarantee that every radio replies on time or that a report contains every expected reading—the policy for missing or late replies must be decided separately.

Each radio receives `initiateRead`, sends an ACK containing the token first, then calls `reportMeasurement()` to request the next pressure reading from an ADC microcontroller over serial. After conversion time, the ADC returns a CSV string; the `HOOK_STDIN` hook invokes `measurementDone()`. The code checks serial input status and constructs an error payload when `STDIN_INFO` is invalid. If serial communication succeeds, the reply includes the token and sensor configuration and is sent to the hub as a `SensorReply` ACK. At the hub, `HydraNetwork` forwards the ACK to its injected handler; the `reply_dispatcher` recognizes `SensorReply`, knows how to parse the CSV and where to send the result. The measurement collaborators are test-driven and do not depend on the IoT framework.

The author says TDD taught him to prefer starting with a working system and adding small, verified changes, because keeping a system working is easier than repairing it after it breaks. This is his experience with prototype development; it does not guarantee that the radio, serial link, or vendor framework is defect-free. The boundary helps focus verification: the adapter understands the outside protocol, while application logic receives results through its own contract.

To see what the boundary buys, the book asks us to imagine a vendor that does not support broadcast. This is an illustrative scenario, not a vendor switch that actually happened: a replacement `HydraNetwork` could send a request to each radio while the core still asks to “read the sensors.” The adapter owns that difference. But if a new provider cannot meet the use case’s reading rate, reliability, or data requirements, a clean interface does not make it an equivalent choice.

## Separate the UI, application, and concurrency with queues

Hydra runs on a small Linux box as two processes. WebServer serves the Flask UI on the main thread; Collector obtains measurements from HydraNetwork in a separate process. The tablet’s Start and Stop buttons put commands on CommandQueue; CommandRunner turns them into operations that start or stop the flow test. In `measurement_loop()`, Collector waits on that queue for up to `update_interval`. If the wait expires without a command, it turns the result into `HYDRA_REFRESH`, calls `CommandRunner.run()`, and sends the reply through ReplyQueue. Thus a timeout starts another reading cycle even when the user has not clicked again.

The listing on p.511 contains a capitalization error. On timeout it assigns `HYDRA_REFRESH` to `Command`, then passes `command` to `run()`. Python treats those as two names, so the argument is still `None`. Assigning `command = HYDRA_REFRESH` in that branch produces the refresh shown in the diagram.

The sequence diagram on p.511 follows one run: WebServer puts `start` on CommandQueue; Collector passes it to CommandRunner, which calls `start_test()`; while the test is active, periodic timeouts create `refresh`, then `flow_update()` requests sensor readings and `get_latest_report()` retrieves the report. Readings from the same interval are grouped, converted to data for the UI to render, and sent through ReplyQueue back to WebServer. On shutdown, `hydra_run()` puts `HYDRA_EXIT` on CommandQueue and joins Collector so the process can finish.

This design does not remove concurrency; it keeps it in functions with clear scope. The book summarizes that business logic does not manage concurrency; mechanisms such as queues, timeouts, and processes stay in functions that are low in complexity and unlikely to change. It also separates object creation from object use: during initialization, concrete objects are bound to the processes and collaborators that need them, on a need-to-know basis.

## Create dependencies at the startup boundary

`hydra_run()` is called from `main()` and receives `data_source` as a parameter. Production injects the real `HydraDataSource` and `HydraNetwork`; development and tests can inject a simulated data source that needs no IoT network. The function creates `CommandRunner`, configures and starts the Collector process, and then runs the Web server in the main thread. When the server exits, it sends the exit command and joins Collector.

The shown code calls `sleep(1)` after `collector.start()` and then logs that Collector started. This is a fixed delay; the excerpt does not show a handshake confirming process readiness. It should not be described as a readiness check. The example shows a composition root gathering concrete dependencies in one place; it does not automatically solve every startup or process-lifecycle failure.

In Go, a composition root can create concrete adapters and services and pass the needed ports into use cases. Business code does not instantiate an SDK or look up a global package. Data structs keep fields and tags; adapters and services translate and validate contracts, while use cases and services own business policy.

## Hexagonal Architecture puts ports around application needs

James Grenning connects the isolation of outside dependencies to Alistair Cockburn’s Hexagonal Architecture, also called Ports and Adapters. Inside the “hexagon” is the product’s logic and behavior, allocated to classes, functions, and domain objects instead of one ball of mud. The execution environment is outside; the application interacts with it through abstractions at the edge.

Two queues form the UI/application boundary. CommandQueue brings commands from the Flask UI to Collector; ReplyQueue carries reports back. The p.514 diagram shows other components inside: `CommandRunner`, `HydraDataSource`, `ReplyDispatcher`, and `PumpTestReporter`, followed by `Pump` and `Nozzle` objects (three to twelve nozzles). `HydraNetwork` sits at the edge and wraps ACME IoT; radio replies enter `HydraDataSource` for the application to process. The diagram shows how the Adapter keeps the vendor SDK out of classes that describe the test and equipment.

A port should express what Hydra needs: `broadcast()` asks the sensor network to update, and `handle_reply()` receives those updates. It need not copy ACME’s full interface. ACME is already close to the application’s need, so the current Adapter is thin and low-complexity. BrandX on p.515 is a scenario the book asks us to imagine, not an actual vendor migration: BrandX has no broadcast, so each radio must be addressed individually. A replacement Adapter would need knowledge of sensor connections to implement `broadcast()` and could become more complex; Hydra’s core application would remain unchanged. A port preserves the application’s meaning, but does not make an Adapter free or make two vendors equivalent when they cannot satisfy the same needs.

## Learning tests help us understand an API before integration

The author distinguishes testing a vendor’s entire library from testing how the application uses it: we do not need to verify all third-party code, but we should exercise the part of its API on which we plan to rely. If we learn the API and integrate it into production code at the same time, each failure is harder to attribute to our code or the vendor. Learning tests isolate that learning in small, repeatable experiments. James Grenning credits Jim Newkirk with the term; the p.515 footnote points to *Test-Driven Development: By Example*, pp.136–137.

In the chapter, the team uses one-slot Python queues to confirm specific behaviors:

| Experiment with the Python queue | Behavior the team wants to confirm |
| --- | --- |
| Read from an empty queue with a short timeout or no wait (`0.01`/`0.0`) | Return `None` rather than wait forever |
| Put “hey” into a queue with room and read it | `put_message()` succeeds; `get_message()` returns the same message |
| A queue already contains “hey1”; then put “hey2” | `put_message()` reports failure; “hey1” remains in the queue |
| A worker process receives “Do this” and sends it to a reply queue | The caller gets the same message; when there is no message, a bounded wait ends |

The process-timeout listing on p.517 has an extra closing parenthesis at the end of `self.assertEqual(None, reply))`. This is a typo in the book; the syntactically correct assertion is `self.assertEqual(None, reply)`, which still checks that the worker produced no reply before the timeout.

These are behaviors the team verified for Python Queue and the `get_message()`/`put_message()` wrappers, not universal guarantees for every queue or for Go. Learning tests also do not prove that a library is defect-free. They record the behavior the application currently needs and can reveal when an upgrade changes it. During Hydra’s move from Python 2 to Python 3, the team had to adjust packaging; the tests showed that the queue behavior used by the application was preserved. After learning the API, boundary tests should call the same interface as production so an incompatibility can be detected before the application stays on an old version longer than it should.

## Define a seam for hardware we do not yet know

Sometimes a team knows where its software ends but the API on the other side does not exist yet. In the radio-communications story, the team did not know what hardware or library would implement the Transmitter, so it could not write the real Adapter and did not want to wait for another team to define the API.

They defined their own `Transmitter` port around the action `CommunicationsController` needs: call `transmit(frequency, dataStream)` to emit an analog representation of the stream’s data at the supplied frequency. This is the application’s desired contract; the book stresses that the team did not know how the hardware or API would implement it. Owning the interface lets the controller express its intent without importing vendor details. An unknown HAL is not necessarily abstract enough from the application’s point of view; in this situation, not depending on the HAL yet was an advantage.

The p.519 diagram shows `CommunicationsController` calling only the `Transmitter` interface. While the hardware API does not exist, `FakeTransmitter` implements that interface so the controller can be tested. Once `TransmitterAPI` is defined, `TransmitterAdapter` implements `Transmitter` and connects it to that API. The controller does not need to change to match the future API’s shape. After the API exists, boundary tests check that the Adapter uses it correctly; this is separate from using the fake to test controller behavior. The p.519 footnote points to [WELC] for more on seams.

This is Ports and Adapters at a seam that cannot yet be implemented: first define the semantics the client needs, then translate them to the outside contract when it is known. The port does not predict every hardware capability; if the hardware cannot meet the required frequency or data behavior, the contract and product choice still need review.

## Clean boundaries keep change contained

The p.519 conclusion notes that change often appears at boundaries. Good design lets us accommodate it without broad rework or a large reinvestment. When we use code outside our control, we should protect our investment and keep the cost of future changes manageable.

A boundary needs clear separation and tests that define expectations. Only a few places in our code should know vendor details; an Adapter can translate from an application-owned interface to the interface the vendor provides. This lets our code speak in the product’s consistent vocabulary and reduces the number of maintenance points when a dependency changes. It narrows where changes must be handled; it does not guarantee that an external change will never affect the product.

## Trace a payment through a provider change

Suppose checkout receives request **pay-7842** for **12,000 USD cents** in **USD**. The use case sends a CreatePaymentRequest to PaymentGateway. When configuration selects North, NorthAdapter maps the ID, amount, and currency to the SDK; AUTH_OK becomes Authorized. When configuration selects South, SouthAdapter maps PAYMENT_DONE to Captured.

The use case receives the same PaymentOutcome shape but does not treat the two states as equivalent. If the shipping policy requires capture, Authorized is insufficient; Captured meets that condition. A REVIEW response remains Pending. DECLINED is a business rejection. A timeout may leave the outcome unknown, so the use case should look it up by OperationID rather than create a new payment.

| Condition | North | South | How the caller should interpret it |
| --- | --- | --- | --- |
| Request accepted but not captured | Authorized | May have no equivalent state | Do not ship if captured funds are required |
| Funds captured | Captured | Captured | Continue only as the use-case rule allows |
| Result not final | Pending or unknown | Pending or unknown | Look up or wait; do not report final success |
| Rejected | Declined | Declined if the meaning is equivalent | Return the business outcome; do not retry as a transient error |

Changing the data shape while preserving separate states lets us replace an Adapter without making the use case misunderstand their meaning. If South cannot authorize separately, do not invent a fake Authorize method merely to make the interface look uniform. Split the capability or do not select South for a workflow that requires authorization.

## When one condition changes, the contract must remain honest

Now suppose North changes its API and stops returning AUTH_OK. It returns IN_REVIEW for transactions still being verified. The Adapter should map that to Pending if the contract allows it, or report an unsupported state so the policy can be extended. Do not map it to Captured just to avoid reporting “unknown.”

If North changes AmountInCents to Amount, that shape change can stay inside the Adapter. If North changes “approved” from authorization to capture, that is a semantic change: recheck shipping, accounting, and caller notifications. A field rename may require only an Adapter change; a change in meaning may require a contract and product-rule change.

## Check your understanding: can a shape change fix different semantics?

One provider returns Authorized and another returns Captured. We map both to the string “success” so the caller can use one branch. Did this resolve the difference?

**No.** The caller lost information needed for its next decision. If shipping is allowed only after capture, the mapping made provider A appear equivalent to provider B even though the funds have not been collected. Keep both states in the contract, or define a smaller capability or use case that both implementations can genuinely guarantee.

Ask one more question: if the provider receives a payment request but the response times out, do we know the result? No, unless the provider gives a specific guarantee. Look up the result by OperationID or retry with the same idempotency identity under the provider contract; do not infer failure merely because the client did not receive a response.

## The chapter’s toolbox connects the patterns

The chapter’s summary recalls the object-oriented principles: encapsulate what varies; favor composition over inheritance; program to interfaces, not implementations; keep interacting objects loosely coupled; allow extension without unrelated client changes; depend on abstractions rather than concrete classes; and talk only to close collaborators. The Principle of Least Knowledge reminds a caller to know only its close collaborators. The “OO Basics” card lists abstraction, encapsulation, polymorphism, and inheritance; the pattern cards place Adapter and Facade alongside object-oriented patterns introduced in earlier chapters. These are tools to weigh together, not reasons to create an interface or wrapper around every call.

The chapter’s Bullet Points say to use Adapter when an existing class has the wrong interface for a client, and Facade to unify a large or complex interface. Adapter effort may be small or large depending on the size of its Target; a Facade is built by composing subsystem objects and delegating work. Object Adapters use composition; Class Adapters require multiple inheritance; one subsystem may have more than one Facade. The final pattern cards distinguish the three wrappers by intent: Adapter changes an interface, Decorator adds behavior or responsibility, and Facade combines objects to simplify use.

Choose a pattern by asking a concrete question:

| Situation | Suitable pattern | What to check |
| --- | --- | --- |
| An existing class has the wrong interface for its caller | Adapter | Does the target preserve the meaning and capabilities the caller needs? |
| The caller coordinates too many steps or a subsystem has a complex interface | Facade | Does the new surface reduce what the caller must know while exposing failures and partial progress? |
| We want to add a responsibility but keep the interface used by the caller | Decorator | Is behavior added around the object without changing what the caller thinks a method means? |

The chapter ends with exercises and a crossword for recalling the ideas. The crossword answers also reinforce details that are easy to forget: an Adapter may coordinate multiple objects; it converts an interface; it can be two-way; a Facade still allows low-level access while helping decouple the caller; the Principle of Least Knowledge can create extra wrappers; a Decorator adds behavior; the dialogue jokes that an Adapter is a “simple pass through”; a Turkey masquerades as a Duck; the client calls the Target interface; and both Adapter and Decorator can wrap an object. The home-theater movie is *Raiders of the Lost Ark*. The AC-adapter question about surge protection points toward Decorator.

## Chapter coverage and source boundaries

The Adapter/Facade chapter covers the AC adapter, vendor mismatch, bidirectional TurkeyAdapter, object and class adapters, Iterator/Enumeration, the difference from Decorator, the home theater, least knowledge, exercises and solutions, the pattern toolbox, and the crossword. This note retains the examples and the limitation of an Adapter that cannot support remove.

*Clean Code*, Chapter 26, PDF pages 503–519, contributes Hydra IoT, the UI/application boundary, queues, SOLID/Hexagonal Architecture, third-party library experiments, learning tests, boundary tests, an interface for hardware that has not yet been defined, and the FakeTransmitter seam. PDF pages 520–529 are a separate “Clean Craftsmanship” excerpt about the history of the profession, social impact, software incidents, and a professional oath. They are routed to a separate article rather than being dropped from the reading plan or mixed into Adapter/Facade.

## Sources and references

The patterns, Duck/Turkey examples, Enumeration/Iterator, home theater, Principle of Least Knowledge, exercises, and toolbox are paraphrased from *Head First Design Patterns*, 2nd edition, Chapter 7, PDF pages 275–314. The boundary and Hydra material, written by James Grenning, is in Chapter 26, “Clean Boundaries,” of *Clean Code*, 2nd edition, PDF pages 503–519. Its p.507 footnote points to further SOLID reading; p.513 cites [Hex] for Hexagonal Architecture; p.515 cites *Test-Driven Development: By Example*, pp.136–137, for learning tests; p.518 refers to the Adapter pattern in [GOF95], and p.519 points to [WELC] for further reading on seams. The [SOLID note](/en/notes/fundamentals/solid/) explains those ideas. Pages 520–529 are the separate Clean Craftsmanship excerpt described above.

Go interface design was cross-checked against [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#interfaces), the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), and the [Go language specification](https://go.dev/ref/spec), especially its interface and method-set sections. The first two are design recommendations, not language rules; the specification defines language behavior. North and South are fictional payment providers; they illustrate preserving semantics and do not describe real APIs. The code snippets are reasoned examples and have not been run.
