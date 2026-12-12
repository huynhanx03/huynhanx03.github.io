---
title: "**Template Method** and Function Pipelines"
category: "Go"
tags: ["golang", "design-patterns", "template-method", "pipelines"]
description: "Keep an important workflow under one owner while replacing only the steps that vary with Go functions and interfaces."
updated: 2026-11-27
translationKey: "go/template-method-and-function-pipelines"
---

An import run has three steps: read a file, validate each row, then write the accepted data to a database. Their order matters: an unchecked row must not reach persistence. If every file type implements all three steps, the workflows can drift apart. If the whole process becomes an arbitrary callback, a caller may accidentally skip validation or persist before parsing is complete.

This note starts with the **Template Method** idea from *Head First Design Patterns*, then translates it into Go without class inheritance. We will follow the book’s coffee and tea recipes, see how a base class keeps their order, and then build a parse → validate → persist pipeline from supplied functions. At the end, we will change one input row and reason about which step runs and what data could have changed. You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

The Go fragments are reasoned illustrations and have not been run. Assume the pipeline receives a reader opened by its caller; the pipeline does not close it. The parse callback reads the reader, the validate callback checks the full batch, and the persist callback is the only step that writes data. The example does not create a transaction or guarantee atomic persistence.

## Two recipes have different step names but share one outline

The book notes that both drinks contain caffeine, then compares their recipes to find a design commonality. The coffee recipe boils water, brews coffee, pours it into a cup, and adds sugar and milk. The tea recipe boils water, steeps tea, pours it into a cup, and adds lemon. The two initial classes each control their own recipe, so `boilWater` and `pourInCup` are duplicated. A change to the shared process requires finding and editing multiple places.

| Recipe position | Coffee | Tea | Can it be shared? |
| --- | --- | --- | --- |
| 1 | Boil water | Boil water | Yes: `boilWater()` |
| 2 | Brew coffee grounds | Steep a tea bag | No: each needs its own brewing step |
| 3 | Pour into a cup | Pour into a cup | Yes: `pourInCup()` |
| 4 | Add sugar and milk | Add lemon | No: the condiments differ |

In the initial classes, each `prepareRecipe()` calls all four steps in its own order. The duplication is not only in the two shared methods; the **authority to choose the sequence** is duplicated between Coffee and Tea as well.

The first abstraction moves the shared steps to a `CaffeineBeverage` base class, but `Coffee.prepareRecipe` and `Tea.prepareRecipe` still choose their own sequences. This collects a few matching operations; the complete recipe remains split between the subclasses. The key insight is that the beverages do not merely share a few functions: they follow the same **algorithm**, with different implementations at a few positions.

The book gives the varying steps common names—`brew` and `addCondiments`—then puts the full sequence in the base class’s `prepareRecipe` method:

~~~text
boilWater → brew → pourInCup → addCondiments
              ↑                    ↑
       supplied per beverage   supplied per beverage
~~~

`prepareRecipe` is a **template method**: a method that defines an algorithm’s outline and step order. brew and `addCondiments` are abstract steps that each subclass must supply. `boilWater` and `pourInCup` are shared steps implemented by the base class. The base class calls the subclass steps at the right points; the subclass does not call back to assemble a different recipe.

This Java method shows exactly which method is the template and which operations are extension points:

~~~java
final void prepareRecipe() {
    boilWater();
    brew();
    pourInCup();
    addCondiments();
}

abstract void brew();
abstract void addCondiments();
~~~

This is a method excerpt, not a standalone Java file. In the book, these methods live in `CaffeineBeverage`, which also implements `boilWater()` and `pourInCup()`; `Tea` and `Coffee` implement the two varying methods.

In pattern diagrams, the steps called by a template are often called **primitive operations**. They are the units a higher-level algorithm uses to complete its work; each one does not have to be a tiny mechanical action. brew and `addCondiments` are abstract primitive operations. `boilWater` and `pourInCup` are concrete operations with shared implementations. A template can combine abstract steps, concrete steps, and hooks.

In the Java example, `prepareRecipe` is declared final so a subclass cannot override it and change the sequence. That keyword protects an invariant of the recipe; it is more than a stylistic choice. In Go, we do not imitate final or a base class. We preserve the same intent by giving one orchestration function ownership of the sequence and passing in the varying steps.

A concrete operation in the base class may still be overridden when a variant needs different behavior; declaring it `final` locks that step. So `final` on the template protects the workflow’s order, while `final` on a concrete operation protects the shared implementation of that step.

## Why keep the whole algorithm in one place?

When each subclass writes its own recipe, adding a beverage means copying and maintaining the full process. When the algorithm has one owner, a change to the sequence can be made where that knowledge lives. Meanwhile, each subclass supplies only the operations it actually knows how to perform.

Calling `prepareRecipe()` on a `Tea` object shows how the shared class and subclass work together:

| Template step | Method called | Implementation that runs | What happens |
| --- | --- | --- | --- |
| 1 | `boilWater()` | `CaffeineBeverage` | Boil water |
| 2 | `brew()` | `Tea` | Steep the tea bag |
| 3 | `pourInCup()` | `CaffeineBeverage` | Pour tea into the cup |
| 4 | `addCondiments()` | `Tea` | Add lemon |

The object is still a `Tea`, so when the template calls `brew()` or `addCondiments()`, Java dispatches to `Tea`’s implementation. The order of calls remains in the base class’s `prepareRecipe()`. This is the important part of the book’s test drive: the template does not know how to steep tea, but it knows exactly when to call that step.

The trade-off is that the base class understands the algorithm and depends on its extension points. This is not a design with “no dependencies”; it is a choice about control: the high-level component decides **when** to call a step, while the lower-level implementation supplies **what happens at that step**. If the variants actually have different orders or rules, forcing them into one template can hide the differences instead of reusing the right behavior.

The book distinguishes required steps from optional ones. A subclass must implement every abstract method, so more abstract methods mean more work for every variant. Combining too much into one step, however, makes it impossible to vary a smaller part independently. Choose step boundaries around meaningful changes, not individual lines of code.

## A hook opens an optional point; it does not hand over the workflow

The book adds `customerWantsCondiments` to the recipe. A hook has a default implementation, and a subclass may override it or keep the default. The template calls the hook to decide whether to run the condiment step. In the chapter’s answers, hooks have three roles: allow an optional part to be skipped; let an implementation react just before or after a step; or return a decision to the template.

In the book’s Java code, the default hook returns `true`, so the template adds condiments unless a subclass changes that decision. `CoffeeWithHook` overrides the hook to ask the user; brewing and condiment preparation remain implemented by the coffee class as before.

A hook and an abstract step impose different obligations. An abstract step is required to complete the algorithm. A hook has a default, so a variant need not participate. A shared method can also be locked so a subclass cannot change it; the Java examples use final for both the template method and a concrete operation.

The more authority a hook receives, the easier it is to blur an invariant. If a hook can say “skip validation,” it is no longer a cosmetic option; it changes the workflow’s safety policy. An observational hook might receive only an event such as {Stage: "validated", Rows: 2} and record a metric. Do not describe a hook as read-only if it receives a slice of the data: in Go, the slice may share a backing array and can be changed. When a callback may influence a decision, state exactly what it may change and who is responsible if the change breaks an invariant.

In the import example below, parse, validate, and persist are all required steps. Validation should not be a no-op default hook: if a configuration forgets to register it, unchecked data could still reach the database.

The beverage hook in the book reads an answer from the terminal; if the read fails or reaches EOF, the code defaults to “no condiments.” That is a decision made for this example, not a general rule that input errors always mean “no.” In a Go service, if a failed read changes the business outcome, represent it as (bool, error) instead of silently combining “no” with “could not read.”

In the chapter’s test drive, the user answers “yes” for tea, so the program adds lemon; for coffee, the user answers “no,” so the template skips the condiment step. All the other steps still follow the original order. The hook changes only the optional branch reserved by the template; it does not rebuild the whole workflow.

## Build the same outline with callbacks in Go

Go has no class inheritance. Instead of creating a base type with abstract methods, a service can keep the order in `Run` and receive each step’s implementation as a function value. We call these functions **callbacks** because the pipeline calls them at the corresponding points in its workflow.

~~~go
package importer

import (
	"context"
	"errors"
	"fmt"
	"io"
)

var (
	ErrNilContext = errors.New("nil context")
	ErrNilSource  = errors.New("nil source")
	ErrMissingStep = errors.New("import step is not configured")
)

type Row struct {
	SKU      string
	Quantity int
}

type Batch struct {
	Rows []Row
}

type ValidatedBatch struct {
	Rows []Row
}

type Result struct {
	Inserted int
}

type ParseFunc func(context.Context, io.Reader) (Batch, error)
type ValidateFunc func(context.Context, Batch) (ValidatedBatch, error)
type PersistFunc func(context.Context, ValidatedBatch) (Result, error)

type ImportPipeline struct {
	parse    ParseFunc
	validate ValidateFunc
	persist  PersistFunc
}

func NewImportPipeline(parse ParseFunc, validate ValidateFunc, persist PersistFunc) ImportPipeline {
	return ImportPipeline{parse: parse, validate: validate, persist: persist}
}

func (p ImportPipeline) Run(ctx context.Context, source io.Reader) (Result, error) {
	if ctx == nil {
		return Result{}, ErrNilContext
	}
	if source == nil {
		return Result{}, ErrNilSource
	}
	if p.parse == nil || p.validate == nil || p.persist == nil {
		return Result{}, ErrMissingStep
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	batch, err := p.parse(ctx, source)
	if err != nil {
		return Result{}, fmt.Errorf("parse import: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	validated, err := p.validate(ctx, batch)
	if err != nil {
		return Result{}, fmt.Errorf("validate import: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	result, err := p.persist(ctx, validated)
	if err != nil {
		return Result{}, fmt.Errorf("persist import: %w", err)
	}
	return result, nil
}
~~~

`ImportPipeline` is a service that orchestrates work, not an entity that holds business behavior. `Run` owns the fixed order. parse, validate, and persist are required extension points; distinct `Batch` and `ValidatedBatch` types make the state at each boundary visible. Creating two types does not prove that a batch is valid: code in the same package can still construct `ValidatedBatch`, and its Rows field can still be changed. The invariant depends on trusted wiring, real validation, and preventing later steps from bypassing `Run`.

The function checks dependencies before reading the source, so incomplete wiring creates no side effect. After parse and validate, it checks the context before advancing. Each error is wrapped with %w, keeping the underlying error available to `errors.Is` and `errors.As`. If validation returns an error, the persist line is not called; that says nothing about an earlier write or side effects created by a different callback.

The source == nil check catches an ordinary nil interface. An `io.Reader` interface holding a nil concrete pointer can still be non-nil; if the caller passes one, the parse callback may fail or panic depending on its implementation. The caller contract must still forbid that value, or the specific parser must handle it. Likewise, each supplied dependency must be usable, not merely pass a nil comparison.

In a real system, the composition root would usually create the pipeline and keep its dependencies immutable. Do not add a setter that swaps callbacks on a shared service while requests are running: one request could accidentally use the old setup for the first half and the new setup for the second half. If import modes differ, create separate pipelines or select one complete configuration per request before calling `Run`.

## Follow one concrete batch through all three steps

Suppose the file contains:

~~~text
SKU,Quantity
BOOK-42,3
MUG-08,2
~~~

The parser turns the two data rows into `Batch{Rows: []Row{{SKU: "BOOK-42", Quantity: 3}, {SKU: "MUG-08", Quantity: 2}}}`. The validator checks that each SKU is non-empty, belongs to the allowed catalog, and has a quantity greater than zero. If both rows pass, it returns a `ValidatedBatch` with those two rows. The persister receives that batch on the third call and returns `Result{Inserted: 2}`. The caller does not have to remember the three-call sequence; `Run` controls it.

Now change only MUG-08’s quantity from 2 to -2. The syntax may still parse, so parsing succeeds. Validation finds that quantity > 0 is false for MUG-08 and returns an error. `Run` wraps it as validate import and returns before calling persist. The precise conclusion is that this invocation did not call the persist callback. We cannot conclude that the database has no changes at all if parsing or validation has side effects, or if an earlier run wrote data. A sound design keeps parsing and validation pure or read-only; transactionality and atomicity belong to the persistence contract.

If the condition changes to “only BOOK-42 is allowed,” the file fails at MUG-08 even though its quantity is positive. This shows that validation may contain several rules but must still finish before the persistence boundary. If the business wants to skip invalid rows rather than reject the whole batch, that is a different algorithm with a different output contract: accepted rows, per-row failures, and an explicit decision about whether a partial batch may be written.

## Who controls the workflow, resources, and errors?

The chapter’s **Hollywood Principle** says, “Don’t call us, we’ll call you.” The high-level component owns the main flow; lower-level components participate at the points where they are called. In this pipeline, `Run` decides when to call the parser, validator, and persister, and when to stop. A callback should not call back into the pipeline to create a new order of steps.

This relates to the Dependency Inversion Principle, but they are not the same thing. **Template Method** is a technique for organizing an algorithm around replaceable steps. The **Hollywood Principle** describes call direction and control ownership in a framework. DIP is a broader principle about depending on abstractions. Using a function callback does not automatically make an architecture follow DIP: the abstraction should belong to the side that needs the capability, and concrete dependencies must be wired at the right boundary.

The chapter’s Java diagram shows one specific dependency choice: beverage clients depend on `CaffeineBeverage`, not on each concrete `Tea` or `Coffee` class. Subclasses provide details, and the shared class calls them when needed. That reduces direct dependencies in this example; adding a callback to Go code alone does not prove that a design follows DIP.

The chapter does not treat Hollywood as a blanket ban on a lower-level component ever calling a higher-level method. An inherited method may call an override as part of the template. The concern is an explicit circular dependency that tangles layers and makes the system hard to follow.

Resource ownership must be stated separately. The caller opens source and remains responsible for closing it; the pipeline only reads it. If the parser creates temporary resources, the parser closes them. The persister manages its transaction and database resources according to its repository contract. The pipeline carries context so callbacks can receive deadlines and cancellation, but each callback must also honor context in its own I/O. Passing context does not cancel a database operation if the driver or callback ignores it.

The pipeline stops when a step returns an error. It does not retry automatically: parsing may be unsafe to repeat after consuming a reader, validation is often pointless if the input has not changed, and retrying persistence may duplicate writes if the operation is not idempotent. A retry policy needs a defined operation identity, known state, and persistence guarantees. It does not follow automatically from **Template Method**.

A persister error can also leave the outcome unknown. The database may have committed while its response was lost; a caller that sees only a timeout cannot conclude that no write occurred. A persister needs to state whether it uses a transaction, idempotency key, or status lookup when the business needs to learn the outcome after a timeout. `Run` controls order and propagates the error; it cannot undo a side effect that already happened.

## When should a step be a function, an interface, or a different pipeline?

A function is a good fit when a step needs one call, its input and output describe the contract, and it does not need its own lifecycle. A named function type such as `ValidateFunc` gives the signature a name and makes callbacks easy to pass. A closure can capture configuration or state, but it is usually clearer to assemble that dependency where the application is wired than to hide a long-lived service inside an obscure closure.

An interface fits when a capability matters at a boundary, groups several related methods, or needs a named contract implemented by stateful objects. Go types satisfy interfaces implicitly through their method sets. Do not create an interface just to wrap every function in one more method; do not use one function for behavior that needs a group of operations with a lifecycle.

If each workflow differs by one runtime-selectable policy and each policy owns the full algorithm, composition and **Strategy** may be clearer. If the common order must stay fixed but some steps vary, an orchestrator with callbacks is closer to **Template Method**’s intent. If each import type has a substantially different order, intermediate state, and failure behavior, a workflow interface or separate use cases may be more honest than squeezing them into one template.

The chapter also distinguishes the patterns through sorting. **Strategy** packages an interchangeable algorithm; **Template Method** keeps the main algorithm but relies on an external operation to complete one step. For Java `Arrays.sort`, the book explains that array constraints led to a static method that requires each element to provide compareTo; the authors call this a variation “in the spirit of” **Template Method**, not the canonical subclass structure. It also resembles **Strategy** because it composes with another object, which shows that pattern labels are not absolute classifications.

The conversation in the chapter makes the trade-off more concrete: **Template Method** keeps the algorithm and shared code in one place, often needs fewer objects, but makes variants depend on the steps called by the base class and extends behavior mainly through inheritance. **Strategy** lets each implementation contain a full algorithm, lets a client switch choices at runtime, and separates algorithms through composition; the cost is that a caller or dependency must choose an implementation, often with an extra object and delegation. If only one step varies, **Template Method** avoids duplicating the remaining steps. If the whole approach changes or needs to vary independently, **Strategy** is usually a better fit.

## Go examples of the same control idea

The chapter uses `InputStream.read(byte[], off, len)` to show a higher-level method relying on the primitive read step supplied by a subclass. With `AbstractList`, `subList()` relies on `get()` and `size()` provided by a custom list; its diagram also shows that behavior such as `iterator` and `hashCode` can be built on those lower-level operations. `JFrame` proceeds through `update()` and then calls `paint()` as part of displaying its contents; a subclass can draw in that hook and call `super.paint(graphics)` to preserve the framework’s existing drawing. These examples have different structures but share one idea: the framework chooses when to call, and an implementation supplies part of the work.

Page 347 makes the `AbstractList` example concrete. `MyStringList` extends `AbstractList<String>` but stores its data in a `String[] myList`; it supplies `get(index)` and `size()`, and also implements `set(index, item)` to replace an element and return the old value. Given `["Mallard Duck", "Redhead Duck", "Rubber Duck", "Decoy Duck"]`, `subList(2, 3)` selects one item starting at index 2: `Rubber Duck`. The start index is included and the end index is excluded. `AbstractList` builds shared behavior from its primitive operations, so code using the `List` contract need not depend on array storage.

The chapter’s Java example creates `MyFrame` by extending `JFrame`. Its `paint(Graphics)` override calls `super.paint(graphics)` and then draws `I rule!!` at `(100, 100)`. The setup makes a 300 × 300 frame visible; Swing’s update path still decides when `paint` runs.

Go APIs express extension points without class inheritance. `sort.Interface` requires `Len`, `Less`, and `Swap`; the sort package controls sorting and calls those operations. `slices.SortFunc` accepts a comparator function and applies it to a slice; the `slices` package was added in Go 1.21. The comparator must define a strict weak ordering; if its results contradict one another, the sort has no meaningful ordering to produce. `http.HandlerFunc` is a function type with a `ServeHTTP` method, so a function can satisfy an interface without a separate adapter struct.

In the Java example, `Arrays.sort` makes an auxiliary copy, then its merge sort helper compares elements through `Comparable.compareTo`. `Arrays` cannot be subclassed like ordinary classes, so a static method makes the algorithm usable with many arrays while each element supplies the comparison. This trades inheritance for composition and an external contract: it is convenient across types, but comparison becomes the element type’s responsibility. In Go, `sort.Interface` separates comparison and swapping from the algorithm; `slices.SortFunc` takes a comparator at the call site. The comparator must define a consistent ordering. `slices.SortFunc` is not stable, so if equal elements must retain their input order, use `slices.SortStableFunc`.

The ducks show how an element’s comparison rule creates an ordering: six weigh 8, 2, 7, 2, 10, and 2 pounds. Each `Duck` implements `Comparable<Duck>` and uses `compareTo` to compare weights, returning a negative number, zero, or a positive number when the current duck is lighter, equal, or heavier. After `Arrays.sort`, the book prints the weights in the order 2, 2, 2, 7, 8, 10; the three equally weighted ducks appear as Dewey, Louie, Huey in that run. The algorithm compares elements and decides when to swap them; a duck supplies only the comparison rule.

The sorting walkthrough starts with the first pair in the array:

| Step | Operation | Result |
| --- | --- | --- |
| 1 | `Daffy.compareTo(Dewey)` compares 8 with 2 | It returns a positive value because Daffy is heavier |
| 2 | The sorting algorithm uses that result to decide whether to move the pair | The sort owns placement; Duck only supplies the comparison result |

This is a slice that shows the roles, not a complete trace of every comparison. The previous page shows `Arrays.sort` making an auxiliary array and calling `mergeSort`, but deliberately omits most of the code; the next diagram compresses comparison and movement to make the boundary between the comparison rule and the algorithm clear. The short diagram is not enough to infer the entire merge order.

~~~go
package sorting

import (
	"cmp"
	"slices"
)

type Job struct {
	Name     string
	Priority int
}

func sortJobs() {
	jobs := []Job{
		{Name: "low", Priority: 1},
		{Name: "urgent", Priority: 9},
		{Name: "normal", Priority: 4},
	}

	slices.SortFunc(jobs, func(a, b Job) int {
		return cmp.Compare(a.Priority, b.Priority)
	})
}
~~~

The result is low, normal, urgent: the comparator defines ascending priority, and the slice is modified in place. If two jobs have equal priority, this unstable sort does not promise to preserve their original relative order. The example uses APIs from Go 1.21 and later.

These examples resemble one another in who owns control, but they do not reproduce the book’s inheritance structure. In Go, ask who owns the loop or algorithm, which callback or interface is called and where, and which promise must always hold. That call structure matters more than the pattern label.

## Chapter exercises and what to take from them

The chapter’s first design exercise asks readers to draw a class diagram after the first abstraction and again after moving `prepareRecipe` into the shared class. The final solution has `CaffeineBeverage` own `prepareRecipe`, `boilWater`, and `pourInCup`; `Coffee` and `Tea` provide `brew` and `addCondiments`. The important reasoning is why the first diagram was insufficient: it collected matching methods but not the algorithm’s sequence.

The pattern-matching exercise asks who does what: **Template Method** lets subclasses implement steps; **Strategy** packages interchangeable algorithms and delegates to a choice; **Factory Method** lets subclasses decide which concrete class to create. The book calls **Factory Method** a specialization of **Template Method** because its primitive operation specializes object creation. In Go, a composition root or factory function often expresses object creation without forcing an inheritance relationship.

The chapter also mentions **Observer** as another pattern that can use “Hollywood”: a framework publishes an event and calls its subscribers, while subscribers do not take over the event source’s lifecycle.

The sorting test drive passes six ducks `{Daffy: 8, Dewey: 2, Howard: 7, Louie: 2, Donald: 10, Huey: 2}` to `Arrays.sort`; each duck implements `Comparable` to define the weight order, while the sort loop compares and swaps elements. The accompanying question asks readers to weigh a static method and composition with `Comparable` against the inability to subclass arrays, and to explain why the example is only “in the spirit of” **Template Method**. The book’s answer is that patterns need not keep the canonical diagram when language constraints differ: the main algorithm remains in `Arrays.sort`, while comparison is deferred to the element object.

The review answers reinforce that abstract methods are required and hooks are optional; fewer, coarser steps mean fewer extension points; hooks may announce that a step is about to happen or just happened, or return a decision to the template; and real patterns need not match a textbook diagram. The answer to **Template Method** versus **Strategy** uses two criteria: who owns the whole algorithm, and whether implementations vary through inheritance or composition. When Java arrays cannot be subclassed, `Arrays.sort` takes `Comparable` from each element instead. The prompt asking for a pattern that specializes object creation points to **Factory Method**.

The chapter’s crossword gathers the terms and answers: Huey, Louie, and Dewey weigh **two** pounds; a template method usually lives in an abstract class; the chapter gives readers more caffeine; subclasses must supply abstract steps; the Swing hook is `paint`; `AbstractList` has the `subList` template method; Java sorting is described as merge sort; **Template Method** uses inheritance to defer steps; “don’t call us, we’ll call you” is the **Hollywood Principle**; **Strategy** uses composition. The down clues add `Coffee` and `Tea`, **Factory Method** as a specialization, a template’s algorithm, hooks for optional steps, **Strategy** as the “big-headed” pattern, Starbuzz as the book’s coffee shop, Java `Arrays.sort` as a static method, and hook as a method with an empty or default implementation. The toolbox places these ideas beside its OO Basics card (abstraction, encapsulation, polymorphism, and inheritance) and the design principles learned earlier (encapsulate what varies, favor composition, program to interfaces, reduce coupling, extend while limiting modification, depend on abstractions, talk only to direct collaborators, and let the framework control the flow) and earlier patterns such as **Observer**, Decorator, Abstract Factory, Singleton, Command, Adapter, and Facade. The chapter also asks about **Factory Method**, **Observer**, and other patterns; **Observer** is another example of a framework-controlled callback. Understanding the relationships matters more than memorizing crossword answers.

## Check your understanding

An import pipeline must parse a file, check authorization, validate rows, and persist them. The team proposes an optional skipAuthorization hook that each importer can configure to return true. Is that still a safe extension point? If `ValidateFunc` returns an error on row 4, can we claim that the database is unchanged? Answer by identifying who controls the step, which invariant is being protected, and which component actually owns writes.

**Explanation:** Authorization should not be a no-op or optional hook if the pipeline relies on it to protect the caller’s right to import. It is a required, fail-closed step. If a different use case is exempt, represent that as an explicitly named policy with a defined actor and enforce it at a trusted boundary. When validation returns an error before persistence, we know that this invocation did not call the persist callback. That alone does not prove that the database is absolutely unchanged: another callback might have had a side effect or an earlier run might have written data. In this design, parse and validate should not write; transaction and persistence must state their atomicity guarantees separately.

## References

- *Head First Design Patterns*, 2nd Edition, Chapter 8, PDF pp.315–353: coffee and tea, the first abstraction, template method, primitive operations, hooks, the **Hollywood Principle**, DIP, sorting, Swing, `AbstractList`, **Strategy** comparison, **Factory Method**, exercises, crossword, and toolbox. PDF p.354 is blank.
- [Go specification: Function types](https://go.dev/ref/spec#Function_types) — function signatures and values.
- [Effective Go: interfaces and other types](https://go.dev/doc/effective_go#interfaces-and-other-types) — implicit interfaces and HandlerFunc.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) — explicitly passing context through calls.
- [Google Go Style Guide: Interfaces](https://google.github.io/styleguide/go/decisions.html#interfaces) — placing interfaces around the capability a caller needs.
- [sort.Interface](https://pkg.go.dev/sort#Interface) — the sort package’s comparison and swap contract.
- [slices.SortFunc](https://pkg.go.dev/slices#SortFunc) and [Go 1.21 release notes](https://go.dev/doc/go1.21#slices) — comparator semantics and the release that added package `slices`.

Go package documentation and sort contracts were rechecked on 2026-11-27 against Go 1.27.4; the `slices` APIs in the examples require Go 1.21 or later.

