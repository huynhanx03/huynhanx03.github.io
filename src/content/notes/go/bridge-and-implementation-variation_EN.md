---
title: "Bridge and Two Independent Axes of Change"
category: "Go"
tags: ["golang", "design-patterns", "bridge", "composition"]
description: "Understand Bridge through report types and storage backends, how to connect them with composition in Go, and when the pattern’s cost is not worthwhile."
updated: 2026-11-27
translationKey: "go/bridge-and-implementation-variation"
---

A system needs to export a sales report and an inventory report. Today both are written to files; later, one customer wants object storage while an internal system needs another destination. If we create one type for every pair—`SalesReportToDisk`, `SalesReportToObjectStore`, `InventoryReportToDisk`, `InventoryReportToObjectStore`—the number of types grows as report types multiplied by storage destinations.

That is a situation where Bridge may help. The appendix of *Head First Design Patterns, Second Edition* introduces Bridge through a remote control and TVs: the remote interface can change independently from the TV models it controls. In Go, we usually express this relationship with interfaces and composition instead of two class-inheritance hierarchies.

The appendix presents these as official GoF patterns that are used less often than the patterns covered earlier, but still useful when a situation calls for them. This is a high-level tour, not an invitation to install patterns everywhere: recognizing one does not mean every system should use it.

You should know [Go interfaces](/en/notes/go/interfaces/), [composition](/en/notes/go/composition/), and [wiring dependencies through consumer interfaces](/en/notes/go/consumer-interfaces-and-dependency-wiring/). Bridge also builds on how patterns cooperate in [Combining Patterns and the Controller’s Role](/en/notes/go/compound-patterns-and-controller-design/).

## The problem is not the number of implementations; it is two axes changing

Separate the requirement into two questions:

1. **Which report are we creating?** For example, a sales summary or an inventory snapshot.
2. **Where do we store it?** For example, a local file or object storage.

If each report type must know how to write to every backend, the two decisions become coupled. Adding a report or a backend then requires a type for every pair. Bridge keeps the two dimensions behind separate contracts and connects them at the point of use.

| Axis | Example implementations | What it decides |
| --- | --- | --- |
| Report type | `SalesSummaryPlan`, `InventorySnapshotPlan` | Which data to collect and how to build the report contents |
| Storage destination | `FileReportStore`, `ObjectReportStore` | Where and how to write the finished report |

The two axes can produce several valid pairs. With two report types and two destinations, there are four combinations. Bridge aims to let us add a report type without rewriting every backend, or add a backend without changing every report type.

## Bridge in the book: remote controls and TVs have separate implementation families

In the book’s example, `RemoteControl` is the **abstraction**: it offers operations such as turning on, turning off, and changing channels. Concrete remotes can add other ways to control the TV, such as next/previous channel. The remote interface itself is also expected to evolve as users give feedback.

`TV` is the **implementor**: it provides the lower-level operations a remote needs to control a device. Sony, RCA, and other models can implement that contract differently. A remote holds a reference to a TV—the *has-a* relationship that creates the bridge. Each method on the abstraction is implemented by calling the appropriate implementor operation.

The structure has two dimensions:

~~~text
RemoteControl                  TV
  ├── BasicRemote                ├── SonyTV
  └── AdvancedRemote             └── RCATV
          │                           ▲
          └──── holds a reference ────┘
~~~

If we create one remote class for each TV model, changing the remote interface must be repeated across many classes. If we create only one `RemoteControl` and fill each operation with `if Sony`, `if RCA` checks, the abstraction instead depends on every device detail. Bridge puts a contract at the connection point: the remote calls the TV behavior it needs without knowing the concrete model.

“Abstraction” and “implementor” are pattern role names. Implementor does not mean one concrete subclass; its contract sits between the concrete implementations and the abstraction.

## Map that structure to Go with composition

Go has no class inheritance. We can represent the two report axes with one contract for building content and another for storing it. `ReportExporter` connects them: it holds the report to build and the backend to write to.

~~~go
package reports

import (
	"context"
	"fmt"
)

type ReportDocument struct {
	Name string
	Body []byte
}

type ReportPlan interface {
	Build(context.Context) (ReportDocument, error)
}

type ReportStore interface {
	Save(context.Context, ReportDocument) error
}

type ReportExporter struct {
	plan  ReportPlan
	store ReportStore
}

func NewReportExporter(plan ReportPlan, store ReportStore) ReportExporter {
	return ReportExporter{plan: plan, store: store}
}

func (e ReportExporter) Export(ctx context.Context) error {
	document, err := e.plan.Build(ctx)
	if err != nil {
		return fmt.Errorf("build report: %w", err)
	}
	if err := e.store.Save(ctx, document); err != nil {
		return fmt.Errorf("save report: %w", err)
	}
	return nil
}
~~~

`ReportDocument` carries data only. Implementations of `ReportPlan` belong in the application layer that builds reports; they decide which content to create. `FileReportStore` and `ObjectReportStore` implement the storage contract. `ReportExporter` coordinates both sides without knowing how to query each report or how to write to each backend.

At the composition root, choose a pair:

~~~text
ReportExporter(
    plan  = SalesSummaryPlan,
    store = FileReportStore,
)
~~~

When changing to `ObjectReportStore`, `SalesSummaryPlan` still produces the same `ReportDocument`; only the storage dependency changes. When adding `InventorySnapshotPlan`, the existing stores still receive the same contract. This is the key point: the report plan does not need to know where the report is stored, and the store does not need to know how the report was calculated.

In a real project, `SalesSummaryPlan` should live in an application/service package if it reads data and applies report-building rules. Do not put queries, calculations, or orchestration into `ReportDocument` just to match a pattern diagram. Declare `ReportStore` where `ReportExporter` consumes that behavior; Go implementations satisfy interfaces implicitly through their method sets.

## Trace one export and one change

Suppose the system needs to create the October sales summary. When `Export(ctx)` is called:

1. `ReportExporter` calls `Build(ctx)` on the sales plan.
2. If reading or building the data fails, the error is wrapped with `build report` context and storage is not called.
3. On success, `ReportPlan` returns a named `ReportDocument` with its contents.
4. `ReportExporter` passes the document and the same `context` to `ReportStore.Save`.
5. If storage fails, that error is wrapped as `save report` and returned to the caller; the method does not claim success.

Changed condition: previously, the report was written to a file on the application host; now it must go to object storage. At the composition root, replace `FileReportStore` with `ObjectReportStore`. The data-building and report-content flow does not change. Conversely, when adding an inventory report, select `InventorySnapshotPlan`; the storage implementation does not need to know which report is using it.

This independence has a condition. Both sides must agree on the `ReportDocument` contract. If each backend requires a different structure or format, or a report is meaningful only with one particular backend, the axes are not truly independent. Bridge does not remove dependencies; it puts them behind a shared seam that we can see and manage.

## Distinguish Bridge from Adapter, Strategy, and Factory

| Pattern | Question it answers | How it differs from Bridge |
| --- | --- | --- |
| **Adapter** | How can a client use an existing API with the contract it needs? | Adapter matches two incompatible APIs, often after both sides already exist. Bridge creates a boundary for two independently changing dimensions as part of the design. |
| **Strategy** | Which algorithm can be swapped inside a stable context? | Strategy often replaces one behavior—for example, formatting—without requiring two families of abstractions and implementations that both evolve. |
| **Abstract Factory** | How can we create compatible objects from one family? | A factory selects and creates implementations; Bridge keeps two contracts separate during use. A factory can still construct a suitable Bridge pair. |
| **Bridge** | How can two changing dimensions avoid multiplying into a cross-product of classes? | The abstraction holds an implementor through a contract; the two sides can evolve and be combined independently. |

A single `ReportStore` interface does not automatically make a design Bridge. If there is only one report type and only the backend can change, a consumer interface or Strategy may be enough. Bridge earns its cost when both sides have real alternatives and need to be combined flexibly.

## The cost and limits of the bridge

Bridge usually adds at least one contract, one composition point, and several types to understand. Its benefit is avoiding repeated combinations when both dimensions vary. The appendix names graphics and windowing systems that run on multiple platforms as a natural fit: one abstraction must work with platform-specific implementations. This is an example of two changing dimensions, not an automatic reason to add Bridge to every cross-platform application. Look at the expected change matrix, not just the interface count:

- If there are several report types and several independent backends, pairing them at the composition root can reduce cross-cutting edits.
- If there are only a few stable pairs and each has distinct behavior, a small number of concrete types may be easier to read.
- If one backend needs data that `ReportDocument` cannot express, extend or split the contract deliberately; do not add backend-specific conditionals to every report.
- If a report type determines special transaction, retention, or permission rules for a backend, the axes may not be independent. Name the shared rule and integration point instead of pretending an interface has removed coupling.

A good sign of Bridge is that adding one implementation on either side does not force changes throughout the other side. A warning sign is that every pair still needs special-case branches at every step; the shared contract may not express the true variation.

## Other patterns in the appendix have their own notes

Bridge is the pattern explained in depth here. The appendix surveys official GoF patterns used less often than those covered earlier, at a high level; they remain worth using when the context calls for them. The other patterns were routed to their own notes so each article can stay focused:

| Pattern | Main problem in the book’s example | Learning-path note |
| --- | --- | --- |
| Builder | Constructing a complex product through several variable steps | [Builder, Prototype, and Complex Configuration](/en/notes/go/builder-and-prototype-data-construction/) |
| Chain of Responsibility | Giving multiple handlers a chance to handle a request in order | Chain of Responsibility in Request Handling |
| Flyweight | Sharing common state across a large number of logical objects | Flyweight and Shared Immutable Data |
| Interpreter | Representing and executing a small grammar | Interpreter and Rule-Language Boundaries |
| Mediator | Centralizing coordination rules among related components | Mediator and Component Coordination |
| Memento | Saving and restoring state without exposing internal data to the client | Memento and Scoped State Snapshots |
| Prototype | Creating an object by copying a suitable prototype | [Builder, Prototype, and Complex Configuration](/en/notes/go/builder-and-prototype-data-construction/) |
| Visitor | Adding operations to a composite structure through a traverser | Visitor and Extensible Operations |

This is a roadmap, not a substitute for those in-depth notes. The appendix describes each pattern at a high level and also names costs: a Chain can end without any handler processing the request; Flyweight prevents logical instances from acting independently; a Mediator can grow into a home for every rule; Memento can make saving/restoring expensive; and Visitor exposes state and makes structural changes harder.

## Check your understanding: when is Bridge unnecessary?

There is only one report type, but it may be written to a file or object storage. If only the storage backend can change, start with the `ReportStore` contract consumed by `ReportExporter`. There is no need yet for multiple report abstractions or a Bridge hierarchy. When both report type and storage have several real variations, check whether they can be combined through the same contracts without adding a branch for every pair. If they can, Bridge-style composition may pay for itself; if not, the pattern name will not make the axes more independent.

## Continue learning

- [Combining Patterns and the Controller’s Role](/en/notes/go/compound-patterns-and-controller-design/)
- [Interfaces in Go](/en/notes/go/interfaces/)
- [Composition in Go](/en/notes/go/composition/)
- [Consumer interfaces and dependency wiring](/en/notes/go/consumer-interfaces-and-dependency-wiring/)

### Sources

- *Head First Design Patterns, Second Edition*, Appendix, “Bridge,” PDF pp. 635–637; the remaining appendix, PDF pp. 638–654, is routed to notes W052–W058.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): pass context explicitly, handle or return errors, and generally put an interface in the package that consumes it.
- [Go language specification](https://go.dev/ref/spec): Go determines interface satisfaction through method sets rather than an `implements` declaration; as of 27 Nov 2026, the specification identifies Go 1.27 as the language version.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, released on 10 Nov 2026, was the current stable release when checked on 27 Nov 2026.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): prefer clarity and avoid unnecessary abstractions; this is style guidance, not a language rule.
