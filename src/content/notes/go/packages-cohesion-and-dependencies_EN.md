---
title: "Packages by Responsibility and Dependency Direction"
category: "Go"
tags: ["golang", "packages", "architecture", "cohesion", "coupling"]
description: "Choose Go package boundaries by responsibility and change, understand import graphs and cycles, and apply module and component principles at the right level."
updated: 2026-11-28
translationKey: "go/packages-cohesion-and-dependencies"
---

An order package may start out checking business rules and calling PostgreSQL itself. When the database changes, a new way to create orders is added, or the rules need to be reused elsewhere, every part begins pulling on the others. A common reaction is to create another directory. That helps only when the new directory establishes a clear responsibility and a useful dependency direction.

This note helps choose that boundary. We will follow an order through its business package, storage adapter, and application composition point. Then we will change a business rule and replace PostgreSQL with another client to see which parts actually need to change. You should know [how functions receive dependencies](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). The diagrams and code fragments below are reasoned illustrations based on the cited contracts; they have not been run.

## A package, a module, and a component are different boundaries

A project can have several kinds of boundaries. If we call all of them “modules” or assume that every directory is a separate service, we end up organizing by labels instead of mechanisms.

| Boundary | What does it group? | What question does it answer? |
| --- | --- | --- |
| **Go package** | Go source files in one directory, built by the Go tool as a package. The package name and import path are related but distinct. | Which code can refer to each other directly, and which names does the package expose to callers? |
| **Go module** | A set of packages with one `go.mod`, module path, Go version, and declared dependencies. A module is commonly versioned and distributed as a unit. | Which group of packages do users receive and upgrade together? |
| **Deployment component** | A part of a system that can be built, released, installed, or operated as a unit in a particular architecture. | Which parts are released and changed independently in the running system? |

Go files in the same directory belong to one package and normally declare the same package name. We can split a package across files to make its reading flow easier without adding an import boundary. A subdirectory, on the other hand, is a separate package; it does not inherit the parent package’s name or visibility. An import path is formed from the module path and directory path, while the name after the `package` keyword is what callers normally use in code.

A module groups packages that are versioned and released together. It is not automatically a binary or a service. A Go program usually combines packages into a `main` command; having several packages built into one application does not make them separate deployment components.

### A component is an independent deployment granule

*Clean Code* uses **component** for a system’s smallest deployment unit: examples include a Java JAR, a Ruby gem, or a .NET DLL. In compiled languages, a component can aggregate binary files; in interpreted languages, it can aggregate source files. Across languages, it remains the deployment granule. Components can be linked into one executable, bundled in an archive such as `.war`, or loaded as plugins. Even when final packaging combines them, a well-designed component should retain the ability to be developed and deployed independently. Martin opens the chapter with a scale analogy: SOLID arranges “bricks” into rooms; component principles arrange rooms into buildings. The chapter is an overview; Martin points readers to *Principles, Patterns, and Practices* (PPP02) and *Clean Architecture* for fuller treatments. Component boundaries therefore describe how larger parts are developed and released, not a directory name.

### A brief history: from fixed addresses to plugins

Martin traces components through the concrete constraints of early computers. His PDP-8 example reads a line from a keyboard into a buffer with a `GETSTR` routine and includes a small unit-test program to exercise it; `*200` says to load the program at the fixed address 200 in octal. To use a library routine, programmers commonly appended library source to the application source and compiled it all. Martin recalls shelves of library source decks at his first job. A compiler had to make several passes over source from slow devices, while memory and application space were limited, so a large compile could take hours.

Compiling a library into a separate binary and loading it at a known address—say, 2000 in octal—avoided recompiling its source; its symbol table was compiled with the application so it could resolve the routines. But fixed addresses created another limit: the application could use only the memory from 0000 through 1777 before the library; if it grew, programmers split it into segments and jumped around the reserved library region. When the library itself grew, more space had to be allocated for it near address 7000, leaving gaps and fragmenting the layout. A symbol table recorded routine names so applications could find compiled library code, but physical locations still had to be coordinated. Some machines used core memory that retained its contents without power; Martin recalls leaving libraries loaded for days.

**Relocatable binaries** loosened that restriction. The compiler produced a binary as if it began at address zero; a loader selected the actual location and adjusted internal addresses accordingly. The compiler also recorded external references—routines called but not defined here—and external definitions—routines made available to other segments. A linking loader joined references to definitions once it knew where each segment would live, and could include only the library routines actually used. Separately compiled segments could now form one program without reserving a fixed location for every library.

As programs and libraries grew in the late 1960s and early 1970s, linking became slow again: tape and disk had to provide dozens or even hundreds of binaries, and the linker had to resolve their external references; loading a program could take well over an hour. When the linking loader became too slow, the linker was separated from the loader: binary linking happened ahead of time and produced a linked relocatable that the loader could load quickly at run time. This reduced load time, but did not yet make the full compile/link cycle fast. Martin recalls that in the 1980s, compiling individual `.c` files into `.o` files was relatively quick while linking a large system could take hours; he jokes that programs tend to grow until they fill the available compile/link time. Martin says disks became smaller and exponentially faster in the late 1980s, memory became cheap enough to cache much disk data in RAM, and clock rates rose from 1 MHz to 100 MHz. His footnote calls this context Moore’s law: computer speed, memory, and density doubled every 18 months; he notes that this pace stopped around 2000. This is Martin’s historical context, not a current performance forecast.

By the mid-1990s, linking had become fast enough for shared libraries, ActiveX, JARs, and DLLs to be loaded or joined at run time; plugins became a familiar way to use components. Martin points to Minecraft mods and ReSharper extensions as examples of adding functionality without changing the core on the same release schedule. Across about 50 years, the story moves from load addresses, through libraries and linkers, to components that can be selected and deployed independently; Martin describes plugins as an everyday packaging choice rather than a herculean effort. It does not ask modern Go projects to copy the old layouts: a Go package is an import/build unit, a module is commonly versioned as a unit, and the deployment component is determined by the real build, release, and runtime process.


## Group code by the reasons it changes together

**Cohesion** describes how strongly the elements inside a package serve a related responsibility and share reasons to change. **Coupling** describes which other packages a package must know about or can be affected by. They are related: a package that mixes unrelated reasons to change makes it easier for callers to depend on details they do not need. *Clean Code* calls grouping around one reason to change the **Single Responsibility Principle (SRP)**. At package level, look for who owns the real decision and change; do not interpret it as “one package may do only one verb” or as a rule that every Go class must live in its own file.

The Chapter 3 conference-room example shows decisions that may belong together. As `Statement.rent` grew to handle prices, discounts, taxes, and bonuses, the author extracts `getUnitPrice`, `calculatePrice`, `isEligibleForDiscount`, and `getTax`. He suggests that people concerned with tax would most likely request changes to `getTax`, while discount changes would tend to affect price calculation and eligibility. This is a hypothesis about groups of change, not a measured organization chart. When designing Go packages, check whether actual requests follow those groups and account for calls across boundaries, shared data, and wiring. The later OCP/DIP part of the source example is recorded separately in the chapter’s source scope.

Imagine that `order` contains order-state checks, total calculations, configuration-file reading, database-connection setup, and log formatting. Putting them in one directory does not make them cohesive. A change to the cancellation rule should not require a connection change; replacing the database should not require changing how an order total is calculated. On the other hand, there is no need to turn each function into a package. If functions consistently serve one rule, move together, and have the same callers, splitting them only forces readers to navigate more imports.

One concrete way to choose boundaries is to inspect two changes that may happen:

1. **Change a business capability:** add a rule that a shipped order cannot be canceled. The state transition, domain error, and order update usually belong to the same `order` capability; splitting them only because another package could be created would spread one business decision around.
2. **Change an external client:** replace PostgreSQL with MySQL or an in-memory fake. Ask whether the order rules must change. If only the adapter and composition point change, the dependency direction is preserving the boundary. If the business package must change because of a driver name, connection type, or SQL detail, an implementation detail has crossed that boundary.

This is a way to evaluate changes, not a prediction of every future requirement. *Clean Code* emphasizes judging boundaries through real responsibilities and changes. Do not create structure for a request that has not appeared; but if the same kind of change repeatedly forces unrelated areas to move together, that is evidence that a package combines the wrong things or exposes too much detail.

Repetition also needs to be judged by why the code changes. Two similar blocks may express different policies; putting them in a shared package can make a change on one side alter the other’s behavior. Conversely, if two places copy the same business rule, changing only one leaves two sources of truth. Before removing redundancy, ask whether the code has the same meaning and owner; matching lines alone do not answer that question.

### Assess a boundary through the changes it absorbs

Chapter 13 of *Clean Code* moves from organizing functions to organizing classes or modules. The author generally recommends one class or module per file, while allowing exceptions such as a small record or exception closely tied to its primary type. He then sets file placement aside to focus on which concepts belong together. In Go, do not turn “one class per file” into a package rule: several Go files in one directory still form one package. The decision is about that package’s responsibility and API.

Martin traces the idea of smaller units to its earlier history. In 1947, John von Neumann and Herman Goldstine described a *routine* as a problem’s coded sequence and a *subroutine* as a sequence that could be substituted into another routine. The practical aim was to write small, common operations once and reuse them, reducing code and defects. In 1951, Maurice Wilkes and David Wheeler implemented subroutines on the EDSAC computer. They believed modularization would lower software-development costs; research into its benefits followed slowly over later decades. As this idea scaled from subroutines to collections of functions in modules and methods in classes, a new question appeared: how should the parts compose and depend on one another? The heuristics that follow help us reason about those boundaries.

The book distinguishes **heuristics** from **characteristics**. A heuristic suggests what to do or avoid; Kent Beck’s four suggestions are to keep code testable as you go, remove logical duplication, choose clear and concise names, and minimize unnecessary elements. A negative heuristic such as copy-paste programming warns against duplicating logic and maintaining diverging copies. Characteristics help assess an existing design: SOLID names desirable traits, while a code smell such as **shotgun surgery** describes a small change that forces edits across many classes. The author notes that SOLID can also be applied when thinking about functional code, not only object-oriented classes. These perspectives can overlap; their labels help us reason but do not form a rigid taxonomy.

In this chapter, “clean” has a practical meaning: code asks less of an average developer to understand and maintain. It is not a judgment about the people who wrote it or an absolute aesthetic standard. Poor grouping tends to make code harder to find, duplicate logic whose copies drift into inconsistent behavior, increase complexity and defects, and make automated tests more costly to write. These are costs that become more likely as a system grows, not a promise that splitting classes automatically prevents them.

A good class is usually small, has a name that summarizes its behaviors, and keeps related behaviors together. Under SRP, the deciding criterion is **one reason to change**, not one verb or one method. Such a boundary often makes code easier to find, reuse, test, and extend, increases flexibility, and makes OCP more likely, but it does not guarantee those outcomes. Beck’s fourth rule also asks us to minimize elements: if a tiny class adds no useful concept or independent change boundary, it adds another file, name, wiring point, and place to navigate. Future Bob invokes John Ousterhout’s concern that applying a “one thing” rule mechanically can create too many tiny units. Creating a class in an IDE is inexpensive; the question is whether it makes the boundary clearer. Avoid both a large module that does everything and “ravioli” created by splitting every operation into a class by quota. The book observes that many systems are already too large and muddled, while still asking us to balance each choice against maintainability.

### Test the boundary against HoldingService policies

The UML diagram on page 310 shows `HoldingService` adding and transferring holdings, checking them out and in, and answering queries about availability, due dates, and retrieval. The group suggests one broad responsibility: managing library holdings. But an interface does not reveal every reason to change. SRP asks us to inspect the implementation and determine whether individual policies actually vary independently.

Each behavior implements a library policy. For example, books are due after 21 days and DVDs after seven; when an item is returned, it becomes available, while a late return may incur a fine whose amount depends on material type and other factors. If the library changes the DVD loan period from seven to 14 days, ask which policy owns that change. If checkout and check-in rules change independently, we have a reason to separate those policies and keep `HoldingService` as a unified facade. That is a conditional conclusion, not a requirement to create `CheckOutService` and `CheckInService` immediately.

The code listings show how a reason to change can hide inside a method. `dateDue` finds a holding and delegates the calculation to `Holding.dateDue`; changing the DVD loan period therefore affects the owner of the due-date policy, not necessarily the service. If the library eliminates late fines entirely, managing due dates may also disappear; we can then shield the service from similar policy changes. By contrast, `checkIn` coordinates finding a branch and holding, recording the return, removing the item from its patron, and calculating a fine. The condition “return date is after the due date” looks small but is a policy of its own: a library might add a grace period or exempt a group of patrons. A “late?” comment does not make that decision clearer than a named concept, and it can become false when the policy changes. A name such as `isLate` lets readers see the decision in the flow instead of assembling it from several calls. The book’s first step is to extract the condition as that concept; the following steps are in the rest of the chapter.

For Go in this repository, the Java example does not mean putting business methods on a `Holding` struct: models remain plain data. We can express the policy with a private function or a service/use-case collaborator; split out an independent collaborator only when the rules really have a separate owner or change cadence. This preserves the meaning of SRP without breaking the model/service boundary.


### Feature envy points to a policy that depends too much on another type

On page 314, the author extracts the late-return condition from `checkIn` as `isLate(holding)`. When a long method is hard to follow, he suggests tracing its paths first; conditions that combine several calls and variables often hide why a branch is taken. The `//late?` comment disappears because the predicate name explains the branch. That name helps readers follow the flow without assembling the calls themselves, and it reveals whose data the method asks about to make its decision. This is a first step toward understanding and naming the policy, not proof that it must move into the model.

This reveals **feature envy**: `isLate` lives in `HoldingService` but asks `Holding` for the return and due dates to calculate its result. In the Java example, the author moves the method to `Holding`, making the call site `holding.isLate()`. That is a useful move in the example, but not the final answer: after each move, ask whether the new class has gained a distinct responsibility or the behavior has merely changed location.

`calculateLateFine` shows the limit of moving a method toward the nearest data. Moving it from the service to `Holding` still does not make it cohesive because it asks `Holding` for the days late while most decisions depend on `Material`. The policy may change when the library adds material types, wants to encourage early returns of high-demand items, or adjusts rates as material prices change. Feature envy is a signal to find the policy’s owner; it is not an order to move every method onto the object that holds data.

In this repository’s Go code, we keep `Holding` as a plain data model. A comparison between two timestamps can be a pure helper; the use case/service or a policy collaborator owns the decision to select and apply a fine rule. The move in the Java example helps reveal a boundary to consider, while the representation follows this system’s model/service convention.

### OCP needs a real change to locate an extension point

The chapter uses `calculateLateFine` to show the risk of changing the same switch for new material types, a new incentive program, and new rates. Still, the author does not recommend creating abstractions for every imagined possibility. Waiting for a concrete change shows what needs to remain stable and what should vary. In the example, the library is about to lend puzzles and board games and wants to try a different fine calculation; the refactoring now has a clear purpose. The book calls preparation for a known change `prefactoring`, distinguishing it from speculative extension.

The author extracts two formulas behind a `LateStrategy` contract: a linear fee per day late, and a fee with a base amount and a cap. The first version still has a switch that selects the Strategy; the next puts the Strategy in each `Material` type’s configuration and delegates calculation through `Holding`. The change is more localized, but a new material type still needs a policy mapping. The source table, formulas, and Go adaptation are in [the Strategy functions and composition note](/en/notes/go/strategy-functions-and-composition/).

In Go, a function value is enough for one calculation; an interface helps when the caller needs a replaceable contract or a policy owns configuration/dependencies. Put that abstraction on the service/caller side, not as a business method on a model or a behavior-bearing enum. Let a real change guide the boundary, then check whether adding a type registers one policy or still requires edits to several switches.

## Names, APIs, and visibility determine what a package protects

Package names appear in callers’ code: `order.Service`, `postgres.Repository`, `strings.Builder`. A short, meaningful name that does not needlessly repeat the name of a type makes use easier to read. Go Code Review Comments and the Google Go Style Guide both advise against vague names such as `util`, `common`, `misc`, `types`, or `interfaces`: these names do not tell callers what the package is responsible for and can make call sites harder to read. This is an engineering convention, not a syntax restriction. A small package can be appropriate when its name and API describe one task; the problem is not its size but gathering unrelated functions into a shared bag.

A declaration whose name starts with an uppercase letter can be referred to from another package; a lowercase initial keeps the name within its package. That is part of the API, not just presentation. Export a name when a caller truly needs it. If only `order.Service` needs a helper, keep it inside the package so the whole system does not have to treat it as a stable contract.

An `internal` directory adds an import restriction enforced by the Go tool: a package under `internal` may be imported only by packages in the directory tree rooted at `internal`’s parent directory. For example, `shop/cmd/api` may import `shop/internal/order`, while an unrelated application outside the `shop` tree may not. This is useful for keeping an API internal and allowing its owners to refactor without promising support to external callers. It is not a runtime security mechanism; data and access still need protection while the program runs.

### Common Go project directories: reading hints, not a required template

Mistake #12 on page 66 lists a directory tree often seen in larger projects. Read those names as hints about responsibility, not as a command to create every directory. Go identifies packages from directories containing Go source; several names in the list are only conventions for helping a team find documentation, configuration, or assets.

| Path | Common purpose | Does Go assign it special meaning? |
| --- | --- | --- |
| `cmd/` | Each child directory contains an executable entry point, such as `cmd/api/main.go`. | A useful convention, especially in a repository with both commands and importable packages; not required. |
| `internal/` | Packages used only inside a module or permitted directory tree. | Yes: the Go tool enforces `internal` import restrictions. |
| `pkg/` | Some layouts put packages intended for publication here. | No. This name does not make a package public; a package at the module root or in a specifically named directory can also be imported. |
| `test/` | Integration or end-to-end tests, or shared test data. | No. Go unit tests usually live beside the code in `_test.go` files; a directory named `test` does not enable test mode. |
| `configs/`, `docs/`, `examples/`, `api/`, `web/` | Sample configuration, documentation, examples, API schemas, or interface assets. | No package-specific semantics; these organize the repository. |
| `build/`, `scripts/` | Packaging tools, automation, and maintenance scripts. | No. Their effect comes from the tools or processes that call them. |
| `vendor/` | Vendored copies of dependencies. | It has module-mode behavior: the Go tool can use it when vendor mode is enabled. There is no need to create it if the project does not vendor dependencies. |
| `src/` | A directory used by some ecosystems to hold source. | Go modules do not require it; packages may start at the module root or in subdirectories. |

`golang-standards/project-layout` is a community template, not an official Go team standard; its README and Russ Cox’s discussion say so. Current Go documentation shows a simple package at the root, uses `internal` to restrict private packages, and suggests `cmd/` for mixed repositories with executables. Start with the smallest structure that reflects real dependencies, then add directories when they help readers understand ownership or how to build the project.

Do not confuse the number of files with the number of packages. If several files implement one responsibility and use one API, they can share a directory. If callers need one stable part, or a part has an independent reason to change and lifecycle, a separate package may make dependencies clearer. Each split also adds costs: another import path and package name, constructor or wiring changes, and more navigation between files.

Once a project has sensible boundaries, consistency helps readers guess where similar code belongs. But do not duplicate the directory tree just to make features look symmetrical: `order` and `invoice` should have the same structure only if their responsibilities, callers, and dependency directions really are similar. Useful consistency lowers the cost of finding code; surface-level consistency can hide important differences. Google’s Go Style Guide also ranks clarity and simplicity above consistency: consistency is not a reason to keep a structure that makes code harder to understand. It is a style guide for Google Go projects, not a compiler rule.

### Split packages around work with shared meaning

The continuation of mistake #12 in *100 Go Mistakes* explains that child directories form separate packages; they do not inherit from a parent package. `net/http` has its own import path: it does not automatically see `net`’s unexported names or inherit its API. Import each package whose API the code needs. A directory should become a separate package only when that boundary makes its responsibility, API, or dependency direction easier to understand.

There is no file count or code category that determines a package boundary. One large package can make its API and reasons for change hard to distinguish; splitting every type or a handful of functions into its own package adds imports, wiring, and navigation. Look at which code tends to change together, which APIs callers actually need, and whether a split reduces dependencies or merely moves code to another directory. Organizing by feature or by layer can both work; choose based on the system’s dependency flow and keep the approach consistent when it helps readers find code. Consistency does not require unrelated features to share a directory tree.

### A utility package needs a specific name and contract

Mistake #13 uses a set of strings as its example. When we only need to know whether a string is present, `map[string]struct{}` describes the data directly: the key is an element, and the empty value carries no additional meaning. If these functions live in a package named `util`, calls such as `util.NewStringSet` and `util.SortStringSet` do not tell us what `util` owns and repeat “StringSet” in each name.

A package named `stringset` gives callers more context: `stringset.New` or `stringset.Sort` tells us that the API works with string sets. A `Set` type with methods can also be useful when its behavior and lifecycle form a meaningful abstraction. Choose the API around what callers need to do, not around a target number of functions. A small package is fine when it has one cohesive responsibility and a real boundary; a growing `util` package of functions that happen to be reused is often a sign that its concepts need to be placed with their actual owners.

A clue about where behavior belongs is **feature envy**: a method repeatedly asks another object or package for data, calculates policy over that data, and then calls back to update it. In that case, consider whether the decision belongs with the owner of the data or contract. This is a design signal, not an instruction to move every method onto the struct that contains a field; logic may remain in a service when it coordinates several aggregates or represents application policy.

If a policy truly has its own reason to change, a small function or strategy can isolate it for replacement and focused checking. This is one measured use of the **Open/Closed Principle (OCP)**: keep a stable flow while adding a genuinely new policy when that requirement appears. OCP does not promise that a program can grow forever without edits, and it does not justify inventing interfaces for every possible variation. There is no need to create an interface, class, or public package for every conditional branch. Keep an abstraction inside its package when it is only an implementation detail; expose it only when another caller has a useful contract for it. A test for a sub-behavior may make it easier to understand, but testability alone does not prove that another package is needed.

The Chapter 3 rental example shows smaller steps before the interface. On page 70, adding `NotePads` could require changing the same decision in as many as five places; moving stable prices and tax rates into Java `enum` data reduces that to two, and the author then moves the enum out of the `Statement` module. This reduces edit locations, but `Statement` still depends on `CatalogItem`; the book discusses dependency direction and recompilation costs separately in the [consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/). On page 74, the directory tree is a roadmap for the assumption that the program will keep growing, not a required Go directory template. This is a Java example; Go package boundaries should follow the project’s actual dependencies and change patterns.

Page 80 also clarifies how the book uses YAGNI: ask “what if we are not going to need this?” to count the cost of investing early, rather than treating YAGNI as a ban on preparing for growth. In this example, the author considers the CEO’s market plans enough evidence to invest in the new boundaries. For a Go project, still state the assumption, likely change, and maintenance cost; a vague prediction about the future is not enough.

Chapter 3 of *Clean Code* illustrates this kind of variation with a room-rental receipt: the `RentalReceipt` flow processes items through `CatalogItem` and `Bonus` contracts, while prices, discounts, and bonus conditions live with the corresponding item or policy. On page 87, the author calls `RentalItem` the remaining coupling because both components understand the record; changing its shape could force both to be recompiled and redeployed. He leaves a `HashMap` alternative for later because it exceeds the current goal of making room for growth. An extension point localizes a type of change we expect; it does not erase every dependency. This is a trade-off in a Java example, not a Go package cost.

## Separate policy from detail without making a class for every branch

### SRP and OCP are design directions, not quotas

On page 324, the book distinguishes service orchestration from implementation detail. A service may orchestrate business steps in order and delegate calculations, persistence, or external calls to collaborators; another component may contain only a related group of implementation details. Mixing policy order with details that change for different reasons makes readers trace too many responsibilities.

The book also pushes SRP/OCP to an extreme: one class per route, separate classes for each conditional branch, one class for every workflow step, and polymorphism for most choices. Such a system can be very “closed” to change, but navigation is initially difficult; the author says most real systems shaped this way are harder and riskier to work with. Treat SRP/OCP as a direction to move toward, not a demand for a perfectly plug-and-play design. After each change, notice how many existing classes had to be opened and whether a new policy could have been added without editing many places.

Replacing an enum with a class that reads configuration from a database is one option the book gives for avoiding enum edits whenever a policy is added. It is not a free extension point: it moves change into schema/configuration, seed data, validation, and operations. Choose it when variation count and change frequency justify the cost; with a few stable policies, an explicit mapping is often easier to read. The ten material types and their Strategy configuration are in [the Strategy note](/en/notes/go/strategy-functions-and-composition/).

### Test small behavior without exposing every helper

Pages 325–326 give two valid choices: keep tests at `HoldingService` to protect the larger flow, or add focused tests for a fine policy when it is a small, closed, reusable concept. A good test describes the behavioral result a caller can observe rather than depending on private implementation details. The book treats clean, clear, well-structured tests as useful behavioral documentation, often more helpful than long method comments.

“Can be tested in isolation” does not mean “must be exported.” If a policy is not a contract for another client, keep it private and test it indirectly through the service/use case. Directly test private details only as a last resort when behavior is hard to observe through the appropriate boundary. This matches the repository’s top-down approach: start at the layer that owns the behavior; add a lower-level test only when logic is hard or impossible to reach there. [The behavior-testing note](/en/notes/go/testing-behavior-boundaries-and-top-down/) explains how to choose that boundary.

The source tests `DegradingFineStrategy` on day one, day two, and day five; the expected values and formula are in [the Strategy note](/en/notes/go/strategy-functions-and-composition/). Expectations should come from the requirement or a confirmed example, not from copying the implementation so that code and test share a misunderstanding. The author reports that test-driving this new example took under 20 minutes; that is an anecdote from the example, not a promise about development speed.

## Tests depend on production, not the other way around

The chapter opens with Dijkstra’s description of “separation of concerns” in *On the Role of Scientific Thought*: focus attention on the aspect that needs attention and treat other aspects as irrelevant from that point of view. This does not mean abandoning them; it means handling concerns on separate tracks instead of mixing every decision at once.

*Learning Test-Driven Development* calls the code that solves the Money problem—`Money`, `Portfolio`, and their behavior—production code; test code describes how to verify that the problem is solved. The two are written in quick succession through red–green–refactor, but dependency should flow only one way: tests know production so they can check behavior, while production does not import or call back into tests. Figure 4-1 makes this direction visible; when both remain in one file, the dependency exists but is implicit.

Figure 4-2 illustrates the consequence with an engine controller: when it detects an emissions test, the code selects low-emissions parameters; in ordinary operation, it selects high-performance parameters. If production intentionally or accidentally changes paths when it “knows” it is being tested, tests may confirm a clean branch while leaving the real path untested. The book’s footnote points to the Volkswagen emissions scandal and Felix Domke’s work as a reminder that this is not merely an imaginary scenario. The lesson is not to forbid tests from replacing external dependencies; a test can pass a fake or stub at a boundary. The production rule itself must not detect tests in order to change its contract.

Chapter 7 checks this direction again in Python: moving `Money` and `Portfolio` to `money.py` and `portfolio.py` causes `NameError` failures in the test until `test_money.py` imports both; then `portfolio.py` also needs its own import of `Money`. Figure 7-1 shows tests using production and `Portfolio` using `Money`, with no edge back from production to tests. The Python syntax is not a Go pattern, but the dependency graph answers the same architectural question.

In Go, “separating tests” does not mean creating a separate module or package directory for every test. Files ending in `_test.go` are excluded from ordinary package builds and included in the test binary built by `go test`. A test file can declare the same package to inspect unexported names, or use a package name ending in `_test` to test through the public API like an external caller. The two styles have different visibility, but production still does not depend on tests. Tests are not part of the production binary merely because they sit beside `.go` files in the same directory.

This connects to the composition root: a test or `main` can construct a dependency and pass it into a service. Production retains the logic that uses a contract, while the composition point selects an implementation. Keeping tests out of the production artifact means a release need not include the test runner; splitting code into separate modules is a different decision, usually needed only when the parts have truly independent versions, dependencies, or distribution lifecycles.

The book calls separating object creation from use **dependency injection**. Passing a collaborator through a constructor or initialization function means the consumer does not have to find or create a specific implementation itself; that boundary can reduce coupling and help each part stay focused. DI helps only when the units have genuinely independent responsibilities—wrapping every function in an interface and passing it through several layers can still make the code harder to follow.

Figure 4-3 also distinguishes source code from build packages and runtime environments: a build server creates a test package and a production package; tests run in a non-production environment, while the production package goes to production. Chapter 13 covers the CI pipeline in more detail. In Go, `_test.go` files are included in the test binary but not the production binary; this convention does not require a separate Go module for tests. Artifact separation, environment choice, and module separation are related decisions, not synonyms.

To make one-way dependencies visible in code structure, the book suggests three practical steps: put tests and production code in separate source files so each can be read or edited independently; use namespaces/modules/packages to group what belongs to one concern; and let `import`, `require`, or the language’s equivalent show the direction of a dependency. Names and declaration order should also make the code’s intent easier to see. Languages implement these steps differently; the Go-specific implementation appears in later chapters, so JavaScript or Python syntax should not be treated as a Go rule.

At the chapter checkpoint, the book adds two goals to its feature list: separate tests from production code and revisit redundant tests; the USD/EUR addition requirements remain open. The next three chapters show the separation in each language’s native structure: Go packages, JavaScript modules, and Python modules. The author recommends reading those chapters in whichever order suits the language you want to learn rather than requiring one sequence, and refers readers to “How to Read This Book” on page xii. A shared architecture goal therefore does not imply the same directory or package layout in all three languages.

The chapter also uses two currency-multiplication tests—one for USD and one for EUR—to ask whether both protect distinct behavior. If removing one preserves line coverage, neither test checks a unique edge case, and the data variation adds no living documentation, the remaining test may be enough. Coverage tells us which kinds of code paths a chosen metric observed; it does not prove that two inputs are equivalent for every behavior. If one currency uses a Unicode symbol or a different rounding rule, a separate test may protect a condition the other does not express. Remove redundancy when the behavior being protected truly overlaps, not merely because two assertions look alike.

## Break an import cycle by placing the contract with the code that needs it

Suppose the business package constructs its own PostgreSQL repository, while the PostgreSQL package needs the `order.Order` type to save an order. If both import each other, the graph looks like this:

```text
internal/order ─────> internal/postgres
      ^                       │
      └───────────────────────┘
```

That is an actual import cycle. Go does not allow a package to import itself directly or indirectly, so the build stops with an import-cycle error. Moving files while leaving the same import edges does not fix it.

We can reverse the direction with a small contract in the business package. These are structural fragments that show the imports; they are not a complete program:

```go
// internal/order/service.go
package order

import "context"

type Order struct {
    ID string
}

type Repository interface {
    Save(context.Context, Order) error
}

type Service struct {
    repo Repository
}

func NewService(repo Repository) *Service {
    return &Service{repo: repo}
}
```

```go
// internal/postgres/order_repository.go
package postgres

import "example.com/shop/internal/order"

type OrderRepository struct {
    // db *sql.DB
}

// The Save method declaration and database-write body are omitted here.
// A complete adapter must provide the method required by order.Repository.
```

Go has no `implements` keyword. When the command wires a `*postgres.OrderRepository` into `order.NewService`, the compiler checks whether that type has the required methods. `postgres` knows the business type so it can translate data; `order` knows only the saving behavior it needs. There is no need to create a large interface covering every database-driver method.

After assembly, the graph is:

```text
cmd/api ─────────────> internal/order
   │                          ^
   └──> internal/postgres ────┘
```

`cmd/api` is the composition root: it creates the database connection, repository, and service, then wires them together. The business package does not construct the adapter it wants to use. Dependency injection here does not require a framework; it means passing a dependency in instead of letting business code find or construct a specific client itself.

An interface is not the only way to break every cycle. If two packages really share a small type, it may belong in a third package with a responsibility that can be named. But a new “shared” package is worthwhile only if it has a stable contract and its callers actually need that contract together. Moving code into `common` can turn a cycle into a central reverse dependency instead of fixing the boundary.

## Follow two changes across the same package graph

Follow one concrete order creation. Assume the database has no `O-17`, the caller submits `Order{ID: "O-17"}`, and the application wired `order.Service` to a PostgreSQL adapter at startup. The service calls `Repository.Save(ctx, order)`; the adapter turns the order into a database write. If the write succeeds, the database now has `O-17`, `Save` returns `nil`, and the handler can return success to the caller. If the adapter returns an error, the service handles it according to its contract; package `order` still does not need to know which driver error occurred. This is a reasoned architecture trace, not an executed program.

With the boundary in place, changing the cancellation rule happens within the business capability. If the rule needs new data such as a delivery timestamp, `order` may extend the repository contract with a meaningful domain operation. That is an intentional change: the implementation package must satisfy the new contract, while `cmd/api` continues to wire them together. If each new rule requires `order` to know more about SQL, the driver, or a transaction API, the abstraction is in the wrong place or the contract is missing a suitable business operation.

For example, if the input is a request to cancel an order whose current state is `Shipped`, a new policy can return `ErrAlreadyShipped` before calling `Repository.Save`. The outcome changes from writing state `Canceled` to a business error with no new write; this capability change belongs in `order`. If the input is still an order that may be canceled, the successful path calls the repository as before.

When replacing PostgreSQL with MySQL, the core package’s import path does not change. The composition point selects a different adapter:

```text
Before: cmd/api → internal/postgres → internal/order
After:  cmd/api → internal/mysql   → internal/order
        cmd/api ─────────────────→ internal/order
```

SQL code, the driver, schema, and compatibility checks still need to change; an interface does not erase that cost. It prevents an external-client change from automatically making the business rules depend on that library. If transaction behavior, errors, or database types differ in ways the business can observe, the adapter and policy must represent those differences instead of pretending both clients are interchangeable.

Go Mistakes recommends treating directory structure, package cohesion, and naming as decisions that affect how well a project can be understood, and warns against vague `util` bags. Layouts such as `cmd`, `internal`, or `pkg` can help when they fit the need, but they are not a mandatory template every repository must copy. Start with actual import flows and callers; directory names should record a boundary that already has a reason.

## Why “component” needs one more level of thought

In its Component Principles chapter, *Clean Code* discusses parts that are released and used as deployment units. Choosing which classes belong in which component is an important decision; Martin observes that it had often been made ad hoc, based almost entirely on context. The three cohesion principles give us a better basis for the choice without turning component design into a mechanical formula:

| Principle | Question | Tendency when applied |
| --- | --- | --- |
| **REP — Reuse/Release Equivalence** | Do reusers receive one stable version with the parts they use together? | Group parts that are commonly used and released together. |
| **CCP — Common Closure** | Which parts usually change together for the same reason? | Put them in one component so one change does not force several separate teams to release. |
| **CRP — Common Reuse** | Is a caller forced to depend on or receive a part it does not use? | Separate parts needed by only some callers if the split creates a useful API or release unit. |

REP and CCP often push toward grouping; CRP pushes toward separation. There is no universally correct size: in a new library, the ability to change quickly may matter more than the number of callers; as more teams use parts independently, release boundaries and unused dependencies become more important. REP also reminds publishers to provide versions and change information so callers know which releases are compatible, what changed, and whether to upgrade now. A Go module is often where a group of packages is versioned and released together, while a package is a unit of code imported by callers. Therefore, REP does not automatically mean “create a Go package”; first identify the project’s actual release granule.
### REP: the reuse unit should match the release unit

REP stands for **Reuse/Release Equivalence**: the unit of reuse should be the unit of release. If a group of classes or modules is commonly used together, its users should receive a released version, learn what changed, and choose when to upgrade. Martin treats versioning, the release process, and change notifications as part of the contract with reusers; if consumers cannot tell what is compatible or how a new release affects them, reuse exists only in theory.

Martin places REP in the context of module-management tools such as Maven, Leiningen, `tools.deps`, and RVM becoming more common. These tools helped create, version, and release reusable components. For him, this was when object-oriented reuse began to become a broader practical reality rather than only a promise.

REP does not mean that every shared piece of code should immediately become a separate package. A group should serve a coherent enough subject that it can be released, described, and changed together. Martin admits that “group the things that make sense together” is weak, subjective advice because it is hard to define precisely what binds the parts. Still, violations are often easy to recognize: a release that bundles unrelated concerns will not make sense to its users, who may not be impressed by the design. CCP and CRP help test the limits of grouping: consider why the parts change, then ask whether callers are forced to take along something they do not use.


### CCP: group what changes for the same reasons and at the same time

The **Common Closure Principle (CCP)** says that classes in one component should change together for the same reason. It is SRP at component scale: if one business decision forces several components to be released separately even though they always change together, the boundary turns one change into several coordination steps. For example, if a report format and its adapter always change under the same release contract, they may belong together; parts that do not share the reason to change should remain outside.

CCP also explains why cohesion helps maintenance. When a component changes, maintainers need to check and release the affected component together with its direct dependents; components that do not depend on it should not need revalidation or redeployment simply because they share a release package. For most applications, Martin favors maintainability over maximizing reuse: components that are too small spread one common change across several releases, while components that are too large make a local change carry unrelated parts. REP, CCP, and CRP help find a balance based on actual change patterns and caller use.

### CCP and OCP: close strategically for changes we can anticipate

CCP is closely related to the **Open–Closed Principle (OCP)**. OCP says software should be closed to modification but open to extension; in practice, we cannot close against every possible change. Closure must be strategic: design for the kinds of changes that are common or supported by evidence. At component level, group classes that are closed to the same expected changes so that a new requirement has a good chance of affecting only a small number of components.

The relationship to SRP is direct: methods that change for different reasons may belong in different classes; classes that change for different reasons should be considered for different components. “At the same times” also matters. Two classes may serve the same broad subject yet have very different volatility or priority: one may change frequently under urgent requests while the other rarely changes. Martin advises against grouping high- and low-volatility elements together because each release can pull a more stable part along when its users do not need an update.

### CRP: do not make callers take what they do not use

The **Common Reuse Principle (CRP)** says: do not force users of a component to depend on things they do not need. Classes that are commonly reused together belong together because reusable classes seldom stand alone; they collaborate as one reusable abstraction. Martin’s example is a container and its associated iterators: they are tightly bound and commonly used as a set.

CRP also tells us what not to group. Suppose component `A` needs only one module in component `B`. `A` still depends on component `B` as a whole; if another part of `B` changes, `A` may still need to be rebuilt, compatibility-checked, and redeployed even when it does not care about that change. Classes grouped together should therefore be difficult to separate in actual use: callers should tend to need most of them together. If callers usually need only half, the component combines different reuse groups and creates unnecessary release work. CRP says more about which classes should not share a component than it gives a fixed list of classes that must.

CRP is the generic form of the **Interface Segregation Principle (ISP)**: ISP avoids making a caller depend on methods it does not use; CRP avoids making a component depend on modules it does not use. A useful shorthand is **do not depend on things you do not need**. In Go, ask this at the actual API/package and module boundaries; one importer does not automatically justify a new module or deployment component.

### The three principles create a moving balance

REP, CCP, and CRP can pull the structure in different directions. REP favors grouping parts that are reused and released together; CCP groups parts that change for the same reason so maintenance does not spread across releases; CRP separates parts that are not commonly reused so callers avoid unused dependencies and releases.

The triangle on p.415 (credited to Tim Ottinger) associates each edge with the cost of neglecting its opposite vertex:

| If we neglect… | A likely cost |
| --- | --- |
| **REP** | Components are difficult to reuse as clear units. |
| **CCP** | A small change affects too many components. |
| **CRP** | Too many unnecessary releases occur because components include parts callers do not use. |

This reads Martin’s diagram. Page 414 has a self-contradictory sentence: it first calls REP and CCP inclusive, then calls CCP exclusive. The definitions immediately before it and the triangle on p.415 both show that CRP is the splitting principle. We follow the reading consistent with those definitions and the diagram, while recording the source typo.

There is no balance point to freeze forever. Early in a project, a team often values developability and quick change (CCP), accepting weaker reuse; the book places this stage on the triangle’s right side, where reuse is the initial sacrifice. As the project matures and other projects begin using its components, the structure moves left to serve more caller groups. This describes how pressures change over a project’s life; it is not a prescribed position for every system. Component boundaries should follow how the team develops the software and how users actually consume it.

For example, a transaction SDK has `order` and `invoice` packages. If every change to the order API forces an invoice version bump even when invoice did not change, the release is too tightly grouped from the users’ perspective. If most consumers always use and upgrade both parts together, one shared module may make sense. If a consumer needs order but must import an API package containing invoice behavior or pull in a dependency it does not use, CRP suggests revisiting the package boundary or component split. Each answer depends on how users actually consume and receive versions; it cannot be inferred from directory names alone.

## When components begin to depend on one another

The component-coupling section shifts the question from “which classes belong together?” to “how should components depend on one another?”. The book frames this as tension between convenient development and logical design; technical forces, team politics, and volatility can all affect the graph. ADP is the first principle for keeping those relationships manageable.

### ADP: avoid the morning-after integration failure

The **Acyclic Dependencies Principle (ADP)** requires a component dependency graph without cycles. Martin calls it the *morning-after syndrome* when a developer gets code working, goes home, and finds it broken the next morning because someone changed a dependency. As a project and team grow, many people editing shared source files can leave a project without a stable build for weeks.

A way to reduce direct coordination is to partition development into releasable components. Once a team gets its component working, it gives it a release number and makes that version available; the team can continue changing its private copy. Consumers may keep the older release until they are ready to adopt the new one. Integration then happens in small increments instead of on one day when every team combines all its work. This only preserves independence if the component graph has no cycle.

In the p.418 diagram, components are nodes and dependencies are directed edges; in a **DAG**, we can follow edges backward to see who is affected by a release. For example, a new `Presenters` release affects `View` and `Main`; components with no dependency on it do not need to change their integration schedule. The `Presenters` team can build and test against the `Interactors` and `Entities` versions it already uses, without involving the whole system. A full release follows dependency order from the bottom up: `Entities`, then `Database`/`Interactors`, then `Presenters`, `View`, `Controllers`, `Authorizer`, and finally `Main`.

A cycle turns the affected components into a coordinated cluster: the build has no clear starting point, testing becomes harder, and each consumer is exposed to changes across the whole cluster. In the p.419 example, `User` in `Entities` needs `Permissions` from `Authorizer`, while `Authorizer` already depends back through `Interactors` on `Entities`. `Entities`, `Interactors`, and `Authorizer` are therefore pulled into one group with shared change risk.

### Breaking a cycle: invert the dependency or extract a shared component

The book gives two options. First, apply DIP: `Entities` defines a contract for the permission behavior `User` needs, and `Authorizer` supplies the implementation. The source dependency points toward the component that needs the policy, cutting the cycle. In Go, a small interface can live in the consumer package and an adapter can satisfy it implicitly—there is no need for Java-style inheritance. Model structs remain data-only; policies and collaborator calls belong in a service/use case.

Second, create a third component on which both `Entities` and `Authorizer` depend, and move the class or contract they share into it. This makes sense when that shared part has a real responsibility and lifecycle of its own. If we create a `common` bag just to hide domains that still depend on each other, we have changed the shape of the cycle without placing a sound boundary. After a split, recheck the graph: every component should depend in one direction and the system should have a build order.

### A component graph maps buildability and maintenance, not business functions

Martin calls the dependency structure’s response to changing requirements *jitter*: sometimes a new component is needed to break a cycle; changing reuse patterns can also move a boundary. For that reason, he argues that we cannot fully design the component graph top-down before real classes and modules exist. A component diagram primarily answers “how will we build and maintain this software?”; it need not describe “which business functions does the system provide?”.

As code accumulates, the graph helps manage builds and localize changes. CCP groups parts that change for the same reason; the dependency structure also protects stable, high-value policies from volatile parts. Martin’s examples are a cosmetic GUI change that should not affect business rules, and a new or modified report that should not affect high-level policy. When outside consumers begin reusing the system, CRP has more influence; when cycles appear, ADP requires the team to break them, sometimes by adding a component. The graph therefore grows with the logical design; it is not a complete business hierarchy fixed on day one. The cohesion summary adds that small, frequent structural adjustments are a normal part of an Agile iteration: component structure should evolve with the project instead of being treated as a fixed partition.

### Stability is the cost of change, not its frequency

In SDP, **stable** does not mean that a component changes infrequently. Martin uses a penny balanced on its edge: if untouched it may stay that way for a long time, yet a small disturbance can topple it. Stability is about how much work a change requires—a table is harder to overturn than a penny—and lies on a continuum rather than being a yes/no label. Size, complexity, and clarity also affect change; here the book focuses on one factor: how many other components depend on the component.

If many components rely on one component, changing it requires reconciling several dependents, so it is “hard to move.” Martin describes component `X`, with three dependents and no outgoing dependencies, as both **responsible** (to its callers) and **independent**—like an adult. By contrast, `Y` has no dependents but relies on three other components: it has no reason to preserve its API and it has several external sources of change, so the book compares it to a teenager. These are dependency-graph metaphors, not judgments about a team or business quality.

### Measure instability with fan-in and fan-out

Fan-in is the number of modules outside a component that depend on modules inside it; fan-out is the number of modules inside it that depend on modules outside. The book defines **instability** as `I = fan-out / (fan-in + fan-out)`, within `[0, 1]`: `I=0` is maximally stable in this graph, and `I=1` is maximally unstable. In its `Cc` example, three outside classes depend on classes inside (`fan-in=3`), and an inside class depends on one outside class (`fan-out=1`), so `I=1/4`.

`I` is a relative position in the dependency graph; it does not measure change frequency, design quality, or absolute engineering effort. If fan-in and fan-out are both zero, the formula is undefined. Martin previously called the directions efferent/afferent coupling (`Ce`/`Ca`); the footnote says he renamed them fan-out/fan-in for clarity and jokes that the earlier terminology was hubris. In Go, importers and package dependencies can help inspect the graph, but the Java/C++ example’s one-class-per-file counting is not a package rule.

SDP sets the direction: a component should depend on components with lower `I`. In other words, **I should decrease along a dependency**. A conforming system still needs both changeable and stable components; if every component has `I=0`, nothing can change easily. The book conventionally draws changeable components at the top and stable ones below; an upward-pointing dependency signals an SDP violation (and, if it creates a loop, an ADP violation too).

### Invert a dependency to keep a changeable component changeable

`Stable` depending on `Flexible` shows the hidden cost of one edge: although `Flexible` was designed to be easy to change, a dependency from the stable part makes each change require dealing with `Stable` and its dependents. The component does not stay easy to change merely because of its name or original intent. Martin uses DIP to remove that edge: define contract `US` in stable component `UServer`, with only the methods that `U` needs; implementation `C` in `Flexible` satisfies it. Both `Stable` and `Flexible` then depend on `UServer`, whose `I=0`, so dependencies point toward stability.

In Go, an interface usually belongs in the consumer package to express exactly what `U` needs; the other package’s implementation satisfies it implicitly. The book’s `UServer` is a component solution, not a command to create an interface-only package for every dependency. Martin notes that interface-only components are common in statically typed Java/C#, where abstractions must be declared explicitly; he describes Ruby/Python dependency graphs as simpler because they do not require interface declaration and inheritance. Go is statically typed but uses implicit satisfaction, so a consumer package can define a small interface locally. Give a separate boundary its own versioning, consumers, and reasons to change; keep models as plain data.

### A stable component needs abstraction so it can still extend

SAP connects stability to **abstractness**. High-level business and architectural policy belongs in stable components so volatile code does not shake it; but a stable component containing only rigid implementation is hard to adapt. OCP suggests a way to extend without changing the policy: keep an abstraction at the stable boundary and let implementations vary outside it. Under SAP, a component should be as abstract as it is stable; a highly changeable component should usually be concrete so its internals can change directly.

Martin treats SDP plus SAP as DIP at component scale: dependencies point toward stability (SDP), and stability should be associated with abstraction (SAP), so dependencies point toward abstractions. The book introduces the metric `A = Na / Nc`: `Na` is the number of interfaces and abstract classes, and `Nc` is the total number of classes in the component. The range and geometric reading of `A` and `I` continue in the next block; do not turn this ratio into a Go interface quota.

The component-coupling principles are useful too, as long as we keep their level clear:

- **ADP — Acyclic Dependencies Principle:** apply it to the graph actually under discussion; the section above traces a component DAG and ways to break cycles. Go forbids package import cycles at source level, but not every dependency edge between modules is invalid. If two packages need to call each other directly, reconsider their responsibilities or place a small contract with the package that needs it.
- **SDP — Stable Dependencies Principle:** dependencies should point toward parts that are harder to change. A larger number of outside callers makes an API harder to change; a larger number of outgoing dependencies makes implementation more exposed to changes elsewhere. The book describes relative instability as `I = Ce / (Ca + Ce)`, where `Ce` is outgoing dependencies (fan-out) and `Ca` is incoming dependencies (fan-in). An `I` near 0 describes a component with many dependents; near 1 describes one that depends more on other components. This is the book’s relative structural measure, not a Go quality score. If both counts are zero, the formula is undefined; there is no need to invent a value to rank the package.
- **SAP — Stable Abstractions Principle:** a very stable component made only of rigid implementation can be difficult to extend; an abstract component nobody needs can create navigation without value. The book uses the ratio of abstract classes/interfaces and a “main sequence” to think about overly rigid or uselessly abstract zones. Go has interfaces and type composition, but we should not translate class-based ratios into a quota for Go packages or interfaces. Ask which abstraction protects a stable contract where a real implementation can vary.

### Two exclusion zones: rigid and hard to change, or abstract and unused

In Martin’s graph, `I` is on the horizontal axis and `A` on the vertical axis. Thus `(I,A)=(0,1)` is a component that is both stable and abstract; `(1,0)` is highly changeable and entirely concrete.

The **Zone of Pain** is near `(0,0)`: a component is hard to change because many parts depend on it, yet it is concrete and offers no extension point. A database schema is one example: it is concrete, many parts depend on it, and requirements still make it change, so schema updates can demand substantial compatibility work. Martin distinguishes structural stability `I` from **volatility**—whether a requirement is actually likely to change the component. He treats volatility as a third axis: a concrete and structurally stable component that rarely changes is not very painful; the zone is most dangerous when the component is volatile too.

The source’s `String` example has an inconsistency. Martin says a concrete utility library has `I=1`, then cites `String` as widely used and difficult to change because it would cause chaos. Under the preceding fan-in/fan-out definition, many dependent components increase fan-in and should lower `I`. We retain the important distinction between volatility and `I`, but do not treat the example’s `I=1` as consistent with the formula.

The **Zone of Uselessness** is near `(1,1)`: a component is highly unstable yet contains abstractions that no caller needs to preserve. Examples include an interface with no implementation, an abstract class left over that nobody uses, or an interface with a few implementations but no callers. A component deep in this zone is likely to contain a significant fraction of unnecessary abstractions; that is a reason to investigate, not an automatic instruction to delete an interface.

### The main sequence and distance D: signals for review

The diagonal from `(I,A)=(1,0)` to `(0,1)` has the equation `A + I = 1`; Martin calls it the **main sequence** (and acknowledges that he is borrowing a grand term from astronomy). Along this line, a component is depended upon in proportion to its abstractness and depends on other components in proportion to its concreteness. It is neither too abstract for its stability nor too unstable for its concreteness. The book aims for most components to sit at sensible endpoints; in a large system, a small fraction may sit between or near the line.

Distance from the line is `D = |A + I - 1|`, ranging from 0 to 1: `D=0` is on the main sequence and `D=1` is as far away as possible. Footnote 9 says Martin used `D'` in earlier publications and renamed it `D`. A component whose `D` is far from zero is a prompt to reconsider its structure and change context, not an instruction to refactor according to a fixed numeric threshold.

The Chapter 20 conclusion puts a practical limit on all these metrics: knowing the theory is useful, but Martin does not routinely gather statistics, calculate everything, and plot the results. Most of the time he mentally assesses how stable and abstract each component is; calculations can help in a few extreme cases, and IDE-generated numbers may be useful to review in a large project. Treat the metrics as lenses for asking questions, not exercises to perform for every Go package. Footnote 8 also notes that “main sequence” is a deliberate borrowing, not a natural law of software.

Not every component needs to be stable. An adapter or command with few callers may sit on the easy-to-change side; what we try to avoid is making a more stable part know every detail of a volatile one. The chapter also notes that a component graph is not necessarily a top-down map of the business hierarchy. As product capabilities change, component boundaries may “jitter” and need adjustment; architecture should evolve with requirements instead of being locked to the first diagram.

These principles do not mean that a domain package must never change or require a central `interfaces` package. A package with many callers may still need to change when the business changes; a stable package may still need another implementation. These are questions for finding where changes may spread, then balancing cohesion against dependency cost.

## When a `util` package becomes a reverse dependency path

At first, a team puts `NormalizeID`, `FormatOrder`, and `LoadConfig` in `internal/util` because they are all “shared.” Then `order` calls `util.NormalizeID`, while `util` needs the `order.Order` type to understand the fields in `FormatOrder`. The graph becomes `order → util → order`, or multiple business packages are forced to import one shared bag that now knows about a domain in the reverse direction.

Put behavior near the data and policy that have authority to define it:

- Normalize an order ID in the `order` domain if that rule is part of the order ID contract.
- Read configuration in the package responsible for interpreting the configuration; do not mix it with order formatting just because both are used in several places.
- A truly domain-independent function with varied callers may deserve its own package, with a name that says what it does.

A shared package is not bad merely because many packages import it. High fan-in can indicate a useful API, but it also makes changes there affect more callers. Before creating a shared package, answer: who owns this rule, which callers need it in the same way, and which teams must change when its behavior changes? If the only answer is “many places call it,” the package name has not communicated a responsibility.

## Check your understanding: two changes, one boundary

`internal/order` handles business rules; `internal/postgres` and `internal/mysql` store orders; `cmd/api` creates the components. Today we add the ability to cancel an order that has shipped. Next month we replace PostgreSQL with MySQL. Which parts should change in each case?

**Answer:** The cancellation rule belongs in the business package and may require a new repository method if updating data needs that operation. Replacing the client changes the adapter and wiring in `cmd/api`; `order` changes only if the business contract or observable semantics truly change. If `order` must import `postgres`, the dependency points the wrong way. If `util` imports `order` while `order` also imports `util`, the package cycle and vague name are hiding a boundary placed in the wrong spot.

**Transfer question:** A `util` package contains a function called by three packages. Is that enough evidence to keep it as a separate package?

**Answer:** Not yet. Three callers show reuse, but not whether they share a responsibility, interpret the contract the same way, or change for the same reason. If the function belongs to a domain concept, put it in the package that owns that concept. If it is truly independent, name the package after its behavior and keep its dependencies pointed toward foundational libraries rather than pulling a caller’s domain into a shared package.

## Sources and scope

- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.314–321 (the closing UML diagram begins on p.322): predicate extraction, feature envy, moving behavior while reassessing responsibility, judging OCP through real changes, and Strategy for late-fine policies. This is a Java design example; Go packages and this repository’s plain-data models keep their own boundaries. The Go policy mapping is in [the Strategy functions and composition note](/en/notes/go/strategy-functions-and-composition/).
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.306–313: classes/modules and files, heuristics and characteristics, Kent Beck’s four design rules, SRP, unit-size trade-offs, and the HoldingService policies for checkout/check-in, due dates, and late returns. The Java examples are adapted as Go package and service reasoning, not as a class/file quota or a reason to put business methods on models.
- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.4, PDF pp.87–94, Ch.6 pp.105–107, and Ch.7 pp.121–124: separate test from production code, make dependencies visible through modules/packages, and keep dependency direction one-way. The JavaScript/Python examples reinforce the principle; their import/export syntax and module-loading rules are not Go behavior, and the book does not require a separate Go test module.
- *Clean Code*, 2nd ed., Ch.13, PDF pp.306–327: distinguish classes/modules from files, organize behavior by responsibility, and account for abstraction costs and limits when splitting small units. The discussion before the “Enter AI” heading on p.326 describes independently testable sub-behaviors; this note uses it within that scope. “Enter AI” and “It Will Be Wrong” on pp.326–327 are routed to the behavior-preserving refactoring note. The book’s class examples are not converted into a Go package quota.
- *Clean Code*, 2nd ed., Ch.3, PDF pp.65–69: the evolving `Statement.rent` requirements and first extraction into price/discount/tax functions illustrate grouping decisions by reasons to change; pp.70–75: Java `enum` data, a module boundary, the directory tree, and an assumption of growth show one way to reduce edit locations while still weighing dependencies, compile costs, and navigation; p.80: YAGNI is framed as a question for weighing the cost of future investment in an evidenced growth context, not as a ban on preparation; pp.82–95: `CatalogItem`, `Bonus`, and `RentalReceipt` illustrate extension points around expected item/policy variation while exposing the cost of shared data and indirection. These are designs for specific needs, not Go package or interface quotas.
- *Clean Code*, 2nd ed., Ch.20, PDF pp.405–428: component history; REP/CCP/CRP, strategic closure, volatility and the tension diagram; ADP, the morning-after syndrome, component DAG, build order, and two ways to break a cycle. Page 414 calls CCP exclusive immediately after describing REP/CCP as inclusive; the CRP definition and p.415 diagram show this is a source typo. These principles are adapted to Go’s actual package, module, and deployment boundaries. R0421 also covers the graph emerging after code exists, stability as cost to change, fan-in/fan-out, decreasing I, and the relationship between SDP and SAP. R0429 completes A/I, the exclusion zones, main sequence, D, volatility, and the practical limits of calculation.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.2, #12–#13, PDF pp.66–70: project/package structure, package responsibilities, and utility packages. The directory list on p.66 is a community template, not a Go standard; pp.67–68 discuss cohesion, consistency, and the risks of a `util` package; pp.69–70 give the string-set example, specific package names, and the trade-offs of splitting code. #14 package-name collisions are explained in [the note on Go names, functions, and comments](/en/notes/go/clean-go-naming-functions-and-comments/); other chapter sections belong to their assigned notes.
- [Go Modules Reference](https://go.dev/ref/mod), [Organizing a Go module](https://go.dev/doc/modules/layout), [vendoring](https://go.dev/ref/mod#vendoring), [Go language specification: packages](https://go.dev/ref/spec#Packages), [Go Blog: package names](https://go.dev/blog/package-names), [Effective Go: package names](https://go.dev/doc/effective_go#package-names), [Go Code Review Comments: package names](https://go.dev/wiki/CodeReviewComments#package-names), [Go FAQ: multifile packages and testing](https://go.dev/doc/faq#Packages_and_Testing), [package `testing`](https://pkg.go.dev/testing), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), [Google Go Best Practices: package size and utility names](https://google.github.io/styleguide/go/best-practices.html), and Russ Cox’s [“this is not a standard Go project layout”](https://github.com/golang-standards/project-layout/issues/117). These sources were checked on November 28, 2026.
