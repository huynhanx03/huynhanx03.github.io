---
title: "Observer and In-Process Notifications"
category: "Go"
tags: ["golang", "design-patterns", "observer", "callbacks", "events"]
description: "Follow a configuration change from worker subscription through callback failure and unsubscription, then distinguish an in-memory Observer from broker-based Pub/Sub."
updated: 2026-11-10
translationKey: "go/observer-events-and-local-notification"
---

A process may run several workers. When a configuration changes from a maximum of 8 workers to 12, every active worker needs to know so it can adjust. If the configuration service directly calls `workerA.Reload`, `workerB.Reload`, and `workerC.Reload`, adding another worker forces another edit to the service. The service then has to save configuration and know the concrete list of workers.

We want the publisher to say only, “this configuration changed.” Components that care can register to hear about it. This note moves from the weather station in *Head First Design Patterns* to a Go notifier that runs synchronously in the same process. We will follow subscription, event publication, callback failure, unsubscription, and one changed condition. You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/) in Go.

The Go blocks are connected fragments for explaining the design. They have been reasoned through but not run. The example assumes that configuration has been validated and saved successfully before the notifier publishes an event. `ConfigChange` carries simple values so callbacks receive the same snapshot. Notification errors are reported separately from persistence errors because a failed callback cannot undo an earlier save transaction by itself.

## One change may need several components to react

In Chapter 2, Weather-O-Rama hires a team to build an application for a weather station. The system has three parts: the physical station reads temperature, humidity, and pressure; the vendor-provided `WeatherData` object talks to the station and holds the latest readings; and displays present data to users. The team does not have to rewrite sensor communication. Its task is to connect `WeatherData` to the displays.

The first version has three displays: current conditions shows temperature, humidity, and pressure; weather statistics tracks average, minimum, and maximum values; and a forecast gives a simple outlook. `WeatherData` exposes getters for the three measurements. Whenever it receives new readings, it calls `measurementsChanged()`. The team must complete this hook to update the displays; it does not decide how the physical station samples its sensors.

The assignment also sets an expansion requirement: other developers can write custom displays and plug them in, and users can add or remove as many displays as they want at runtime. Charging per display explains Weather-O-Rama’s business motivation; the technical requirement is that the set of notification recipients must not be fixed inside `WeatherData`.

The first attempt reads the three getters and calls `update(temp, humidity, pressure)` on each concrete display variable: `currentConditionsDisplay`, `statisticsDisplay`, and `forecastDisplay`. This works with exactly the original three displays. But a new display still needs another variable and call; removing a display or letting users change the set while the application runs cannot be done by simply registering or removing a listener. Calls with the same shape do not create a changeable observer set. The varying part to encapsulate is **the recipient set and how data is sent to it**.

The key question is not just whether the calls share a signature. If `WeatherData` still names each display, it still owns a fixed recipient list. To plug in a new observer without changing the subject, separate **the changing set of interested components** from **the way the subject publishes a notification**.

In the Go example, a configuration service owns the save workflow. Workers subscribe a callback to a notifier. After saving a new version, the service passes a snapshot to the notifier, which calls the registered callbacks. The service does not need to import or directly call every worker type.

## Observer describes a one-to-many relationship

*Head First Design Patterns* compares the relationship to a newspaper publisher and its subscribers: one publisher has many recipients, and each recipient can subscribe or unsubscribe while the publisher continues publishing. Those who remain subscribed receive new editions. In this chapter, the `Subject` owns state and publishes a notification; an `Observer` is a component that depends on that change.

**Observer** defines a one-to-many relationship: when a subject’s state changes, its dependents are notified. A subject commonly holds a set of observers, provides registration and removal operations, and notifies them through a shared contract. The subject does not need to know which concrete class an observer belongs to; observers register themselves and provide their own reaction. The GoF catalog classifies Observer as **Behavioral** because its focus is how the subject and observers interact and divide the work of reacting to change. The label helps locate the pattern; it does not promise durable, concurrent callbacks or broker delivery.

The class diagram makes each role explicit. `Subject` provides `registerObserver`, `removeObserver`, and `notifyObservers`; `ConcreteSubject` implements those operations, keeps the observer list, and owns the state with operations such as `getState` and `setState`. When the state changes, the subject calls `notifyObservers`. `Observer` has an `update` contract; each `ConcreteObserver` implements it and registers with a concrete subject. One subject can have many observers. Observers use and depend on the subject’s data without co-owning it.

In this Go example, the `ConfigObserver` callback plays the `update` contract, while `Subscribe`, `Unsubscribe`, and `Notify` correspond to listener-management operations. The adaptation keeps ownership deliberate: `ConfigService` stores and chooses the configuration version; `Notifier` manages callbacks without becoming the owner of configuration. After the new version is saved, the service publishes a snapshot to workers.

The Design Toolbox and the chapter’s final question revisit broader principles: encapsulate what varies, favor composition over inheritance, program to a contract, and keep interacting objects loosely coupled. The toolbox also places Observer beside OO basics—abstraction, encapsulation, polymorphism, and inheritance. The [Strategy](/en/notes/go/strategy-functions-and-composition/) and [SOLID](/en/notes/fundamentals/solid/) notes explain the general principles in other contexts; here we focus on how Observer reduces dependency between the publisher and its changing set of listeners.

In the book, `WeatherData` is the subject and the displays are observers. Adding `HeatIndexDisplay` does not require a new hard-coded call in `WeatherData`. The test drive shows the three existing displays and the new display reacting to measurements of 80°F/65%, 82°F/70%, and 78°F/90%. The exercise is not a reason to copy the heat-index formula into a Go note about callbacks. The design lesson is that a new observer can join without changing the notification loop.

The displays also keep different views over the same sequence of readings: average/maximum/minimum temperature is `80/80/80`, then `81/82/80`, then `80/82/78`; the forecast moves from improving weather, to cooler and rainy, and then “more of the same.” The heat-index exercise combines temperature and humidity to estimate how hot it feels. The book supplies the long formula in `heatindex.txt` rather than asking readers to derive meteorology; its sample outputs are `82.95535`, `86.90124`, and `83.64967`. The calculation belongs to the new observer; the subject only publishes readings. The design point is that this display can join without a new branch in `WeatherData`.

The opening headhunter skit acts out the lifecycle with people. The recruiter keeps a list, adds Lori and Jill, and tells both when a Java position opens. Jill finds a job herself and asks to be removed; later calls no longer go to her. Two weeks later, Lori remains the recruiter’s observer while keeping her own list and notifying people on it. `Subject` and `Observer` are therefore roles in a particular relationship, not mutually exclusive object categories: one object can observe a subject and publish changes to its own observers at the same time.

The chapter also separates the `Observer.update` contract from `DisplayElement.display`. An observer receives a notification and updates its own state; a display knows how to present that state. The same object can play both roles in the UI example, but the roles are not identical. A worker receiving configuration does not need to pretend to be a screen; `ApplyConfig` is its own behavior.

In the Weather Station design, `WeatherData` implements `Subject`; displays implement `Observer` to receive measurements and `DisplayElement` to present a result. A third-party display can implement both contracts without changing `WeatherData`. `CurrentConditionsDisplay` keeps a reference to `WeatherData` and registers itself in its constructor. When `update()` receives temperature, humidity, and pressure, it stores the values the screen needs and calls `display()`. The simple example calls `display()` as soon as data changes; the book notes that MVC will offer better control over presentation. Keeping the subject reference is useful if the display later needs to unsubscribe itself.

The book’s Java code implements the subject with a `List<Observer>`: registration appends an observer, removal deletes it, and `notifyObservers()` iterates the list and sends the current temperature/humidity/pressure through `update()`. `measurementsChanged()` delegates to `notifyObservers()`. `setMeasurements()` writes the three fields and calls that hook; it is a test injection point because the listing does not read a real device. The book suggests replacing it with data fetched from the web. The Go version in this note uses a keyed registry and aggregates callback errors; that is an implementation choice for the worker problem, not behavior guaranteed by the Java source code.

The exercise before the diagram asks readers to sketch `WeatherData`, the displays, and the connection to a display written by an outside developer. The goal is to express who is the subject, who is an observer, and which contract enables extension before seeing the sample design.

Here, “automatically notified and updated” means the subject calls its dependents when state changes; the phrase does not promise that callbacks finish, run concurrently, or are durably stored. The book distinguishes Observer from **Publish-Subscribe**: the ideas are related, but Pub/Sub is more complex because it can coordinate multiple subjects and/or message types, subscribers choose which types interest them, and publishers are further separated from subscribers; it is often used in middleware. The Observer in this note is an in-memory registry where the publisher calls callbacks directly. Brokers, topics, message retention or replay, and process boundaries are additional choices; each delivery guarantee must be selected and verified separately.

## Loose coupling reduces how much the participants must know

The subject still knows that it publishes a kind of change and needs a way to call observers. It does not know which concrete worker was constructed, which package contains it, or how it reacts. This is **loose coupling**: the two sides know enough of a contract to cooperate without depending on all of each other’s details.

That separation has limits. If the meaning or fields of `ConfigChange` change, callbacks may need to change too. If a callback stalls, a synchronous notifier stalls with it. If a worker fails, the subject cannot make it succeed. The pattern reduces one kind of dependency; it does not remove contracts, latency, errors, or lifecycle ownership.

The book makes the Observer benefits concrete through four kinds of change: the subject depends on the observer contract rather than a concrete class; observers can be added, replaced, or removed at runtime without changing the subject; subjects and observers can be reused independently; and either side can change without forcing the other to change, as long as the shared contract still holds. The chapter names this principle **strive for loosely coupled designs between objects that interact**. “Less dependent” does not mean independent: both sides still need an agreed `update` or event contract.

The dialogue on p.91 uses a tightly woven basket and a flexible one as an analogy: objects still depend on one another, but a loosely coupled object need not know too many details about the other. Depending less on details helps a design handle change; it does not mean that “knowing less is always better” in every situation.

The chapter-end principle challenge asks readers to apply three principles to Observer. Its answer identifies the subject’s state and the number/types of observers as the varying parts; this lets the dependent objects change without changing the subject. The subject tracks objects through the `Observer` contract, while observers register and receive notifications through the `Subject` contract. Any number of observers can be composed with the subject at runtime; an inheritance tree is unnecessary. The first-implementation self-check selects A, B, C, and E: it calls concrete classes, requires code changes for each display, cannot add displays at runtime, and has not separated the recipient set/variation from the subject. It does not select D or F: the design still has a common display contract, and `WeatherData` is not exposing its measurements in the way those choices describe.

The “Observer in the wild” section encourages readers to recognize the design motivation behind familiar APIs. It names JavaBeans and Swing, JavaScript events, and Cocoa/Swift Key-Value Observing. In Swing, `AbstractButton` allows listeners to be added and removed; an `ActionListener` listens for actions such as a button press. One button can notify several listeners, and each handles the event through `actionPerformed()`—the API’s specific method name in place of the generic `update()` in the Observer diagram.

The “Should I do it?” example registers two independent listeners, Angel and Devil; one click makes both provide an answer. The book first uses inner classes, then uses Java 8 lambdas to create function objects whose signature matches the single method in `ActionListener`. The code is shorter, but the one-to-many relationship is unchanged. This is a useful comparison with a Go callback; the Java and Go language mechanisms remain different.

The FAQ says Java’s `java.util.Observable`/`Observer` were deprecated in Java 9: the basic Observer support was simple enough to write directly, while programs needing a more robust mechanism could choose another solution. It names JavaBeans `PropertyChangeEvent`/`PropertyChangeListener` for property changes and the Flow API for asynchronous streams. It also cautions against relying on a particular observer-notification order in Java implementations. These are Java library details within the chapter’s scope; Flow does not have the same contract as the synchronous callback in this Go example.

The chapter’s final Design Toolbox broadens the examples to RxJava, JavaBeans, RMI, and many GUI frameworks; it also repeats Cocoa, Swift, and JavaScript events, then previews Observer in MVC. These examples help readers recognize a pattern in libraries; they do not claim that every modern framework uses the same API or guarantees.

A Go callback is a good fit when an observer needs one action. A function value with the right signature can be called directly; we do not need to create an interface just to get one `Update` method. If an observer needs several named operations, owns separate state or lifecycle, or is used through multiple methods, a small interface may express the boundary more clearly. A signature lets the compiler check types, but it does not prove that a callback handles every version correctly or avoids unwanted side effects. The [Go specification’s function types](https://go.dev/ref/spec#Function_types) section describes function types; its [interface section](https://go.dev/ref/spec#Interface_types) describes method sets and interface implementation.

## Choose push or pull based on what observers need

With **push**, the subject passes data for this change into the callback. `WeatherData` initially pushes temperature, humidity, and pressure to every display. A callback receiving a configuration event is also a push design:

```go
package confignotify

import (
	"errors"
	"fmt"
	"sync"
)

type ConfigChange struct {
    Version    uint64
    MaxWorkers int
}

type ConfigObserver func(ConfigChange) error

var ErrCapacity = errors.New("requested worker count exceeds local capacity")
```

`ConfigChange` is plain data. The callback receives a copy of the struct, so the numeric fields above cannot be changed through a shared pointer by another observer. If the event later contains a map, slice, or pointer, passing the struct by value still copies only those references; define an immutable-data contract or make a deep copy.

With **pull**, the subject only says “something changed.” Each observer calls getters to retrieve the state it needs. The dialogue on pp.101–102 makes both sides explicit: push is convenient because one notification carries all the values observers need, but it can send data that some observers do not use; pull lets different observer types request only the parts they need. When a new value is added, pull may need only a getter instead of a change to every observer’s `update()` signature. In return, the subject must expose more state-reading APIs, observers may make several getter calls, and more of the subject’s internal state becomes accessible to listeners.

If the state changes again before an observer reads it, the observer may also see a newer version than the event that triggered the read. Pull is not automatically “better encapsulation”: it reduces data in the call but may widen the API and increase what observers know about the subject.

To switch the Weather Station to pull, the book changes `notifyObservers()` to call a no-argument `update()` and changes the `Observer.update()` contract to match. Each display calls getters on `WeatherData` after receiving the signal. For example, `CurrentConditionsDisplay.update()` reads temperature and humidity and presents them; the notification now says only “something changed,” while the values come from the subject.

`ForecastDisplay` shows an observer with its own state: it implements both `Observer` and `DisplayElement`, retains a `WeatherData` reference, has a `currentPressure` initialized to `29.92` and a `lastPressure`, then registers in its constructor. When notified, `update()` moves the current pressure to the “previous” field, reads the new pressure through a getter, and calls `display()`. Thus, its first comparison uses the initial `29.92` value as the baseline. The Code Magnets exercise on p.108 asks readers to reconstruct this class; the p.114 solution confirms the field, registration, update, and presentation sequence.

Push and pull move responsibility for providing data; neither one settles every coupling question.

After converting the `Avg/Min/Max` display to pull, the p.109 test drive produces the same three measurement traces and display output as before. Weather-O-Rama’s letter praises the design for providing its three displays, allowing third parties to create displays, and letting users add or remove displays at runtime. This confirms the extensibility goal from the chapter opening; it is not a promise of durable delivery.

The book says pull is often considered more correct, but this is a contextual choice rather than a rule. For workers applying configuration, pushing a snapshot with a `Version` tells each callback exactly which version was published. In Go, putting fields inside a `ConfigChange` type also avoids adding a new parameter to the function signature every time a field is added. The event is still a data contract: a change in meaning or an important field should be reviewed as an API change.

## Subscribe a callback and remove it with its owner’s lifecycle

A worker needs an identity so the service can remove exactly its subscription. The example uses a stable worker name as the key and rejects a nil callback or a duplicate registration:

```go
var (
    ErrInvalidObserver  = errors.New("observer name and callback are required")
    ErrObserverExists   = errors.New("observer is already registered")
)

type ObserverName string

type observerEntry struct {
    name     ObserverName
    callback ConfigObserver
}

type Notifier struct {
    mu        sync.Mutex
    observers map[ObserverName]ConfigObserver
}

func (n *Notifier) Subscribe(name ObserverName, callback ConfigObserver) error {
    if name == "" || callback == nil {
        return ErrInvalidObserver
    }

    n.mu.Lock()
    defer n.mu.Unlock()

    if _, exists := n.observers[name]; exists {
        return fmt.Errorf("%q: %w", name, ErrObserverExists)
    }
    if n.observers == nil {
        n.observers = make(map[ObserverName]ConfigObserver)
    }
    n.observers[name] = callback
    return nil
}

func (n *Notifier) Unsubscribe(name ObserverName) bool {
    n.mu.Lock()
    defer n.mu.Unlock()

    if _, exists := n.observers[name]; !exists {
        return false
    }
    delete(n.observers, name)
    return true
}
```

`Subscribe` initializes the map when needed, so a notifier’s zero value is usable. A duplicate worker name is rejected instead of silently replacing the previous callback. `Unsubscribe` returns `true` when it removes an active registration; calling it again leaves the registry unsubscribed and returns `false`. The registry retains each callback until it is removed, so the worker’s owner must unsubscribe when the worker stops. If it forgets, the notifier still retains the function value and anything its closure captures.

`sync.Mutex` protects a small map with both reads and writes. Do not copy a `Notifier` after its mutex has been used; pass a pointer to the same notifier. The lock protects the registry, not callback concurrency.

## Snapshot the listeners before calling callbacks

If the notifier calls a callback while holding the mutex, a callback that calls `Unsubscribe` waits for the same mutex that `Notify` has not released. They wait on each other and the program gets stuck. A callback may also subscribe a new listener. So the notifier should copy the current list under the lock, release the lock, and only then call external code:

```go
func (n *Notifier) Notify(change ConfigChange) error {
    n.mu.Lock()
    snapshot := make([]observerEntry, 0, len(n.observers))
    for name, callback := range n.observers {
        snapshot = append(snapshot, observerEntry{
            name:     name,
            callback: callback,
        })
    }
    n.mu.Unlock()

    var failures []error
    for _, observer := range snapshot {
        if err := observer.callback(change); err != nil {
            failures = append(failures,
                fmt.Errorf("observer %q: %w", observer.name, err))
        }
    }
    return errors.Join(failures...)
}
```

Map iteration order is not guaranteed. Workers should not depend on which observer runs first; if processing order is part of the business rule, represent that order with a dedicated mechanism instead of relying on the registry. `errors.Join` was added in Go 1.20: each callback error is wrapped with its observer name, remaining callbacks still run, and the caller can use `errors.Is` or `errors.As` to inspect the underlying errors.

The lock is released before the callback loop, so an observer can subscribe or remove itself without deadlocking. Those changes affect the next snapshot: if the callback was already copied into the current snapshot, unsubscription during dispatch does not remove it from the notification already in progress. A callback panic is not a returned error; the panic exits `Notify` and may prevent later callbacks from running. This example does not silently recover panics because that would hide a programming error.

The mutex solves another problem: if `Subscribe`, `Unsubscribe`, and `Notify` can run in different goroutines, every map access must be synchronized. But two concurrent `Notify` calls can still call the same observer concurrently because callbacks run outside the lock. Observers must be safe for that situation; if configuration changes must be processed in order, the publishing service must serialize them or workers must handle versions safely. `Version` identifies a snapshot; it does not lock or order callbacks by itself. The [`sync.Mutex` documentation](https://pkg.go.dev/sync#Mutex) and [Go Memory Model](https://go.dev/ref/mem) describe locks and synchronization; this code uses a lock for the registry without claiming that all callback work is serialized.

## Follow one configuration change and one callback failure

Assume the current configuration is version `17`, with a maximum of `8` workers. Three workers have subscribed:

| Worker | Local capacity | Result when receiving a maximum of 12 workers |
| --- | ---: | --- |
| `worker-a` | 20 | Applies the new version. |
| `worker-b` | 10 | Rejects it because 12 exceeds local capacity. |
| `worker-c` | 24 | Applies the new version. |

The service validates `{Version: 18, MaxWorkers: 12}` and saves it successfully. It then calls `Notify` with that snapshot. Since map order is unspecified, we do not rely on A, B, C order. Whichever callback runs first, all three are in the snapshot: A and C apply; B returns `ErrCapacity`. `Notify` continues through the remaining callbacks and returns a joined error containing B’s cause.

The outcome has two separate parts: configuration version 18 was saved; one worker did not apply it. A callback error cannot change the stored value back, and it cannot undo side effects that A or C have already performed. If an API returns one generic error and a caller interprets it as “the update failed, send it again from the beginning,” the caller may repeat an update that was already saved. The service should report which version was saved and which failure came from notification; retries need their own design, such as having workers ignore versions they already applied.

Change one condition: increase `worker-b`’s local capacity from `10` to `12`, leaving the rule and other subscribers unchanged. For the next update to `MaxWorkers: 12`, B no longer returns `ErrCapacity`; all three callbacks succeed and `Notify` returns `nil`. This outcome follows from B’s changed local condition, not from the notifier fixing the error.

## Unsubscription and reentrant calls have clear boundaries

When `worker-b` stops, the service calls `notifier.Unsubscribe("worker-b")`. If removal happens before `Notify` snapshots the registry, B is absent and receives no new notification. If removal happens after it was copied, the callback already in flight may still run once; removal prevents future snapshots but cannot revoke code that has already been selected for execution.

A callback can call `Subscribe` or `Unsubscribe` because the notifier does not hold the lock while invoking it. A callback can also call `Notify` recursively because there is no dispatch lock; the nested notification runs immediately inside the current callback and may produce recursion or confusing order. If the business process needs an ordered queue, backpressure, or retries, design a separate queue instead of nesting callbacks.

`Notify` creates no goroutine; callbacks run synchronously on the caller’s goroutine. A slow callback therefore slows the caller. If multiple `Notify` calls run at once, the same callback may be called from multiple goroutines and must synchronize its own state. Unsubscription is part of the worker’s shutdown lifecycle. If a callback starts its own goroutine, that worker owns stopping and waiting for it; the notifier cannot know that the goroutine exists.

## An in-memory callback is not a durable message

The Observer in this note lives inside one running process. It does not store messages, replay them to a newly subscribed worker, communicate over the network, or resume after the process exits. A completed `Notify` only means that the synchronous callback loop completed under the stated callback rules; it does not prove that every worker in the system applied the configuration.

If a service saves configuration to a database and the process exits just before `Notify`, the database contains the new version while the in-process callbacks have not run. If changes must cross processes, survive restarts, be replayed, or be retried under a policy, use a durable protocol such as a transactional outbox with a broker and idempotency rules. Those guarantees belong to the broker, outbox, and consumer design; they do not appear just because a component is called Observer or Pub/Sub.

## Check yourself: should a callback failure roll back the configuration?

**Situation:** configuration version 18 has been saved; A and C applied it; B returned an error because of its local capacity. Should version 18 be rolled back because one callback failed?

**Rollback is not an automatic consequence of Observer.** Saving and calling callbacks are two steps; the notifier does not own one atomic transaction spanning the database and every worker side effect. A rollback might leave the database at version 17 while A and C still run version 18. Return a result that clearly says “saved” and identifies the subscriber error, then use an appropriate policy to correct configuration, retry with control, or add a durable mechanism. If all workers must update as one transaction, Observer alone does not provide that guarantee.

## Sources and adaptation scope

The foundation is *Head First Design Patterns*, 2nd edition, Chapter 2, PDF pages 75–116. The note reads the Weather-O-Rama example, Subject/Observer relationship, loose coupling, push/pull, Swing `ActionListener` and lambda examples, heat-index exercise, test drive, Design Toolbox, challenge, code magnets, and solution pages. The chapter recaps general principles from Strategy; details about encapsulation and composition remain in the [Strategy](/en/notes/go/strategy-functions-and-composition/) and [SOLID](/en/notes/fundamentals/solid/) notes, while the Observer-specific contract and tradeoffs are explained here. The Java examples are adapted as Go function callbacks and an in-process registry; Java framework details are not treated as Go rules. Chapter 13, PDF pp.609–616, is used separately for the catalog’s Behavioral classification of Observer and the taxonomy discussion; it does not extend Chapter 2’s technical account of the Observer mechanism.

The p.112 crossword and p.115 answer key are vocabulary retrieval, not a new mechanism. The key revisits chapter terms such as `many`, `push`, `heat`, `Observer`, `Swing`, `Publisher`, `notified`, `Subject`, `interface`, `loose`, `listening`, `update`, and `order`. PDF p.116 is blank.

Go language and library behavior was checked against [function types in the Go specification](https://go.dev/ref/spec#Function_types), [`sync` package](https://pkg.go.dev/sync#Mutex), [`errors` package](https://pkg.go.dev/errors#Join), [Go Memory Model](https://go.dev/ref/mem), and [Go Code Review Comments on error handling](https://go.dev/wiki/CodeReviewComments#handle-errors). These sources establish function-value, lock, error-joining, and synchronization behavior; they do not make the callback design in this example a required pattern for every application.
