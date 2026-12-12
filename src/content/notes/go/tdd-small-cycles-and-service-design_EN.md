---
title: "TDD Through Small Changes"
category: "Go"
tags: ["golang", "tdd", "testing", "service-design"]
description: "Follow a multi-currency portfolio through red–green–refactor, from the first result to directed exchange rates, missing-rate errors, and the limits of tests."
updated: 2026-11-26
translationKey: "go/tdd-small-cycles-and-service-design"
---

A portfolio can hold USD 5 and EUR 10. Adding the numbers 5 and 10 gives 15, but that is not a meaningful total: the values use different units. If we choose USD as the result currency and assume that 1 EUR exchanges for USD 1.20, the portfolio is worth USD 17.

This note follows one way to build that requirement with **Test-Driven Development (TDD)**: write an example of the desired behavior, confirm that it does not work yet, add the smallest useful change, then improve the design once feedback is available. We use a service to apply the calculation policy. The structs hold data only, following this repository’s convention. Before reading the code, it helps to know [functions and return values](/en/notes/go/functions/), [errors in Go](/en/notes/go/errors/), [interfaces](/en/notes/go/interfaces/), and [the boundary between models and services](/en/notes/go/plain-models-and-service-rules/). The code blocks are successive states of one example; imports and unrelated setup are omitted, and the two `Evaluate` implementations replace each other rather than being declared together.

In the foreword, Konstantin Läufer explains the book’s teaching approach: begin with a familiar example, then increase its difficulty gradually. He connects TDD with three practices common in iterative development: automated regression tests, refactoring, and continuous integration. When tests run regularly after changes, developers get feedback early instead of guessing whether new code broke existing behavior.

Läufer treats testability as a link between process and architecture. He argues that it may be the most important nonfunctional quality because it helps us assess whether functional requirements are met. This is the foreword author’s perspective, not a guarantee that adding automated tests will produce a sound architecture. He also says the book’s final code review looks at code through three lenses: *profile*, *purpose*, and *process*. The note on [reviewing a system from three perspectives](/en/notes/go/estimation-maintenance-and-learning/) explains these lenses in more detail.

Siddiqui opens the Preface with Kent Beck’s framing of TDD as a way to manage fear during programming, then emphasizes that TDD is a skill to learn. In this example, each test turns one uncertain behavior into something we can check. A test cannot replace domain understanding or establish cases it does not exercise.

Siddiqui frames a practical tension: teams often drop TDD under deadline pressure, IT budget cuts, or demands to increase delivery speed, even as he invokes empirical evidence that TDD reduces defects, simplifies design, and increases confidence. He also names barriers he often hears: limited exposure, guidance, time or support, and reluctance to begin. These pages do not identify the studies or conditions needed to evaluate the empirical claims, so this note records them as the author’s argument rather than a guarantee.

The book uses a simple money domain because production code may be proprietary and specialized domains require substantial background. To counter the claim that TDD only works for exercises, Siddiqui points to the JUnit test suite and unit tests in the Linux kernel. These are examples cited by the author, not proof that TDD fits every codebase. The Preface also mentions punch-card TDD in the Mercury program and the rise of xUnit.

Siddiqui recommends active reading: read a passage, then write the code yourself. If the environment, dependencies, network, or tools leave you stuck, pause and make the changes smaller so you can locate where behavior began to diverge. This narrows the investigation; TDD does not fix environment problems by itself. A green build on the author’s machine does not guarantee that your setup will work immediately.

## Read polyglot examples without mixing concepts

To compare the same idea in Go, JavaScript, and Python, Siddiqui names the concept first and then shows how each language represents it. Table P-1 is the book’s shared vocabulary. It lets the reader follow one argument across three syntaxes; it does not claim that all languages have the same type model.

| Term in the book | Meaning | Go | JavaScript | Python |
| --- | --- | --- | --- | --- |
| `Entity` | A key noun for one singular, independently meaningful domain concept | `struct` type | `class` | `class` |
| `Object` | One instance of an `Entity` | `struct` value | Object | Object |
| `Sequence` | An ordered list with a variable length | Slice | Array | Array |
| `Hashmap` | A set of key–value pairs with unique keys; either side may be an object | Map | `Map` | Dictionary |
| `Function` | A set of named operations; it may accept or return entities but is not directly attached to one | Function | Function | Function |
| `Method` | A function attached to an `Entity` and called on one of its instances | Method | Method | Method |
| Signaling an error | How a function or method reports failure | Returns `error` as a result—conventionally the final result; when there is only one other result, it is usually second, and callers check whether it is `nil` | `throw`, handled with `try...catch` | `raise`, handled with `try...except` |

Neutral names reduce the chance of imposing one language’s vocabulary on another. For example, Go has no classes or class-based inheritance; JavaScript uses prototype-based objects; in the book’s explanation, even things commonly thought of as classes are represented as objects. Python’s examples in the book use more familiar class-based objects, but a footnote on p.26 says Python is flexible enough to model prototype-based objects and points to `prototype.py`. The table therefore describes the teaching vocabulary chosen for the book, not an absolute boundary between languages. An instruction such as “create a new class named `Money`” still cannot be copied directly into Go: the Go example uses a `struct` type. The Preface is warning readers about differences in terminology and organization, not giving a complete account of each language’s object model.

The glossary is not meant to force the three languages into one model. It helps keep the question about behavior steady as the syntax changes; in the author’s words, TDD is a discipline that can be practiced in any programming language.

The book also uses visual conventions to show what to type and what is only explanation. Prose is for reading; when a term such as `class`, `interface`, or `Exception` appears in a fixed-width font, the book signals that it is also written exactly that way in code. A code block may mix lines to type with literal output produced by a program. Numbered `...` marks omitted code or output: do not type it or expect to see the omitted portion in output. The exception is when dots are part of real syntax, as in Go’s `./...` package pattern in `go test -v ./...`. Memory addresses, timestamps, elapsed times, line numbers, and generated filenames can change between runs; do not turn them into fixed test expectations. A tip in the margin is a suggestion separated from the main text; the “Important” icon marks essential information and may link to further material. A heading and margin icon identify sections that apply only to Go, JavaScript, or Python.

## Why the book uses three languages and has a Chapter 0

Siddiqui chose three languages to expose a range of design choices. Table P-2 compares them as the author described them while writing the book; some rows are teaching-level summaries, not exhaustive statements about every version.

| Feature in the book | Go | JavaScript | Python |
| --- | --- | --- | --- |
| Object-oriented programming | “Yes and no” | Yes, for an ES.next-compliant language as the book states | Yes |
| Static or dynamic typing | Static | Dynamic | Dynamic |
| Explicit or implicit types | Mostly explicit; some variable types may be inferred | Implicit | Implicit |
| Automatic type coercion | None | Partial, such as Boolean/Number/String/Object; not arbitrary coercion for every class type | Some implicit cases; the book uses `0` and the empty string as falsy examples |
| Error signaling | The book’s table treats `error` as a return value—usually the final one; with one data result it is commonly second, and callers must check it | `throw` and `try...catch` | `raise` and `try...except` |
| Generics | The table says “not yet” | The author says they are not needed because of dynamic typing | The author says they are not needed because of dynamic typing |
| Testing support | The `testing` package and `go test`; additional libraries such as `stretchr/testify` | Not built into the language; the book names Jasmine, Mocha, and Jest | Includes `unittest`; the book also names PyTest |

The Generics row is historical, not current Go guidance: Go 1.18 added generics. The table helps explain the author’s choice when he wrote the book; consult language documentation for current behavior. The [Go 1.18 release notes](https://go.dev/doc/go1.18) describe the addition.

The author’s second reason is interest in the languages. He points to Stack Overflow surveys from 2017 through 2020 about languages respondents did not use but wanted to learn. In the 2020 chart, Python scores 30%, JavaScript 18.5%, Go 17.9%, and TypeScript 17%. The author adds that the 2021 survey moved TypeScript to second, JavaScript to third, and Go to fourth, while Python remained first. He describes TypeScript as a strict syntactic superset of JavaScript, so people who want to learn TypeScript generally need JavaScript; he hopes the book will still help them. These figures measure interest in learning at that time, not usage or a current ranking.

The third reason comes from the author’s own experience: on projects using one of these languages, he met both newer and experienced developers who wanted to practice TDD but lacked learning resources, time, or discipline to get started. He hopes the book will be both a practical guide and an invitation to practice TDD in any language. When explaining why he did not choose more languages, he says there are too many for one book to cover and that an excellent Java TDD book already existed; he says Kent Beck’s work inspired him and many developers and introduced the money problem used in this book. A footnote jokes that publishers are unlikely to approve another TDD book tied to a single language, then hints at a famous title by saying it begins with “Brain” and ends with an expletive. He also recounts practicing TDD in COBOL with COBOLUnit in the mid-2000s and asks readers to carry the practice into other languages. These are the author’s rationale, joke, and anecdote—not evidence that every language has equivalent TDD tools.

Figure P-3 opens “the whys of TDD” with a joke about following “write a failing test, then add the minimum code to pass” mechanically, as if one planned to drive over a bridge that had not been built. It illustrates the tone of criticism around TDD; it does not turn “minimum code” into advice to ignore design or safety.

The name “Chapter 0” both nods to zero-based indexing in many languages (the book’s footnote names Lua as a notable exception) and signals that this section prepares the reader for the journey beginning in Chapter 1. To explain why zero was once controversial, the author retells a history of Western hesitation about the idea of “nothing”; this is a rhetorical comparison for resistance to TDD, not a claim that the two stories share a cause or evidence. Readers may call test-first fussy, claim it works only in theory, or argue that writing tests afterward is just as effective or better. The author also invokes Carol Schumacher’s advice that writers should give readers cues that make the intended meaning easier to understand. Chapter 0 serves that orientation role: it stands apart from the technical journey in Chapter 1 and explains what readers need to know and what to expect. Numbering from zero is a deliberate introduction, not a technical definition of TDD.

## Choose a reading path that fits your goal

The book is for readers at many experience levels, from people learning to write their first programs to experienced developers and architects. It is not an introduction to programming languages: readers should already be able to read and write code in at least one of the three languages. The book also assumes access to a computer and the internet, the ability to install tools, use a shell, browser, and text editor, and run a “Hello World” program. The author notes that access to computers and software is unequal and that disability or usability barriers can make learning harder; he uses direct prose, alt text for images, and code on GitHub to make the book more accessible.

Figure P-2 suggests choosing a path based on your goal instead of requiring everyone to study all three languages at once:

| Path | When it fits | How to follow it |
| --- | --- | --- |
| One language | You want to focus on Go, are skeptical about TDD in one particular language, or learn better by handling one thing at a time. | Follow one line in the flowchart; if you start with Go, skip the JavaScript/Python sections on the first pass and return later. |
| Two languages first | You want to compare the same problem, need to defer the language you know less well, or can follow two paths but not three. | Choose Go + Python to contrast static/dynamic languages with a simple stack; Go + JavaScript to compare ways of structuring code while accepting stack variation; or JavaScript + Python to compare two dynamic languages. Then make a separate pass for the third language. |
| All three at once | You want to see similarities and differences, already know all three languages but have not practiced TDD, and can switch paths without becoming overwhelmed. | Follow all three lines; the author recommends this only if you can write code in all three and keep up. |

Most chapters present general ideas first and then separate Go, JavaScript, and Python code sections; Chapters 5–7 are dedicated to each language’s modules. The flowchart groups Chapters 0–3 as Getting Started, Chapters 4–7 as Modularization, Chapters 8–11 as Features and Redesign, and Chapters 12–14 as Finishing Up, test order, CI, and retrospective. A second or third pass should be faster, but each language still has its own quirks.

Chapter 0 also shows how the author keeps attention on TDD ideas rather than a test framework’s API. The JavaScript section does not choose Jasmine, Mocha, or Jest; the book uses npm’s `assert` package and a small class to organize tests. This is a teaching choice that keeps the reader focused on the test-and-code rhythm, not a recommendation to avoid frameworks in production projects. When transferring the idea to Go, use a test runner suited to Go; the portable part is writing the test first, getting feedback, and making a small change. The book’s Go 1.17 setup is recorded separately in the [note on modules, dependencies, and workspaces](/en/notes/go/modules-dependencies-and-workspaces/).

**TDD aims at design, not only at checking code after it is written.** Siddiqui defines TDD as a technique for designing and structuring code; tests are the means that guide changes and leave additional regression evidence. In this example, the mixed USD/EUR test makes us state the conversion direction and caller-visible result before choosing a structure. A green test still supports only the behaviors it describes and asserts.

Behind the technique are three beliefs the author names: simplicity means maximizing the work not done; clarity and obviousness are more valuable than cleverness; and uncluttered code is a key part of doing good work. He treats TDD as a skill to learn, not an innate talent. The Preface names these beliefs as a foundation, while most of the book teaches the practice.

Siddiqui names several possible ways to view simplicity: lines of code per feature, cyclomatic complexity, side effects, runtime, or memory. These are different measures, not one score; fewer lines alone do not prove that code is easier to understand. He also rejects a promise that TDD will cut development time, code size, or defects in half. His narrower argument is that requiring a failing test first makes “just in case” code harder to justify; if a good test is difficult to write, the requirement itself may be unclear. This is the discipline the author describes, not a benchmark result for every project.

The author connects confidence to regularity and predictability, not just the final total: if a shop undercharges you one day and overcharges you by the same amount the next, the two-day total may balance while the experience remains hard to trust. Each new test exercises the system along a path that was not tested before; in his argument, the growing suite helps detect regressions as code grows. This applies only to behavior the tests actually describe and exercise; it does not guarantee that every change is safe.

## State the requirement as an observable result

Before choosing a structure, write down what a caller needs to receive. In this example, USD and EUR both represent amounts in their smallest unit, the cent; 500 therefore means USD 5.00 and 1,000 means EUR 10.00. We use rates that convert to a whole number of cents so we do not have to choose a rounding policy yet.

| `Portfolio` contents | Directed rate | Result currency | Result |
| --- | --- | --- | --- |
| Empty | Not needed | USD | USD 0 |
| USD 5 + USD 10 | Not needed | USD | USD 15 |
| USD 5 + EUR 10 | EUR → USD = 6/5 | USD | USD 17 |
| USD 5 + EUR 10 | EUR → USD = 5/4 | USD | USD 17.50 |
| USD 5 + EUR 10 | No EUR → USD rate | USD | Missing-rate error |
| USD 1 + KRW 1,100 | USD → KRW = 1,100 | KRW | KRW 2,200 |

A rate of 6/5 means **each unit of source currency EUR converts to 6/5 units of target currency USD**. The direction is part of the pair: having EUR → USD does not imply that USD → EUR is its exact reciprocal. If the same portfolio is evaluated in EUR, the service needs rates directed toward EUR; the caller chooses the target currency. If the rate for the required pair is missing, the service should return an error instead of silently adding numbers with different units. Even when two currencies are pegged, each pair remains a distinct relationship; do not merge the pairs or infer the reverse direction just because a rate is usually fixed. Some pairs may have no rate because one currency is inconvertible. Represent that as an explicit domain outcome instead of adding numbers with different units.

Chapter 1’s feature list also includes multiplying USD 5 by 2, multiplying EUR 10 by 2, dividing KRW 4,002 by 4, and the two currency-conversion requirements shown in the table. Each is a separate behavior that can be implemented in a small slice. The result, KRW 1,000.5, leads the book’s Go example to change the amount from `int` to `float64`; that is a lesson about numeric representation in the [note on overflow and floating point](/en/notes/go/numbers-overflow-and-floating-point/), not a claim that `float64` stores money exactly.

At the start of Chapter 2, the author asks whether the red–green–refactor cycle just completed seemed slow. His answer is not “TDD is always faster”: the cadence should not force us to go slowly or rush, but help us work at a pace we can control—speeding up when the path is clear and slowing down when we need closer feedback. The next chapter starts with the next feature, `EUR 10 × 2`, to see whether the first green result generalizes or only matches USD 5.

The data structs do not need to decide how conversion works:

~~~go
type Money struct {
	MinorUnits int64
	Currency   string
}

type Portfolio struct {
	Items []Money
}
~~~

`Money` describes an amount; `Portfolio` holds a list of amounts. We do not add calculations or business methods to these types. Addition, conversion, rate validation, and result construction belong in the service. This applies TDD under the project’s architecture convention; it is not a requirement of the Go language.

## From one amount to a portfolio

At the end of Chapter 2, the program can multiply and divide one `Money` value. The next feature changes the question: **what is USD 5 plus EUR 10 in USD?** If one euro converts to USD 1.20, the answer is USD 17. By contrast, EUR 1 plus EUR 1 is EUR 2. The operations look alike, but the first needs a unit conversion before addition; adding 5 and 10 directly would be wrong because they represent different currencies.

When a caller needs to collect several amounts into one result, the new concept is no longer a single `Money`. The book names the collection `Portfolio` and uses the verbs `add` and `evaluate` to discover the operations its caller needs. The name grows from this concrete problem; it does not claim that every financial system must use exactly this `Portfolio` type. The new requirement also says that a portfolio can be evaluated in any target currency for which the necessary rates are known.

The book does not solve all of that in its first test. It starts with two amounts in the same currency: USD 5 + USD 10 = USD 15. This slice isolates collection and addition; it needs no rate table, makes no rounding decision, and does not prove behavior for a portfolio containing several currencies. Choosing a small step does not erase the conversion requirement; it remains on the feature list to guide a later test.

The chapter’s feature list also crosses out the separate multiplication and division examples as completed steps so it can focus on `Portfolio`. That is how this teaching exercise changes focus, not a rule to delete every old test when an abstraction is introduced. In a real product, remove a test only when its behavior is no longer promised or its assertion is genuinely redundant; retain independent cases that still protect caller-visible behavior.

In this repository, `Portfolio` remains a data container. We do not copy the book’s API with `Add` and `Evaluate` methods on the type; a test calls the service and checks the result its caller receives. This changes the example’s boundary while preserving its idea: collect multiple amounts and calculate a total, with the calculation and policy in the application layer.

## First cycle: add two amounts in the same currency

We begin with the smallest useful slice: evaluate a portfolio that contains only USD. The test calls the service’s entry point and checks the returned amount. It does not ask whether the service used a loop or a helper.

~~~go
func TestEvaluateAddsSameCurrency(t *testing.T) {
	service := NewPortfolioService()
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "USD"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_500, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

At first the test may not compile because `PortfolioService` or `Evaluate` does not exist. That is a valid red state if the error identifies the missing capability. Once the test can call the service, run it again and confirm that it fails because the result is wrong. A typo in the test, missing import, or broken setup does not show that the requirement has been expressed correctly.

The book makes the missing behavior visible in a few steps: the first test does not compile because `Portfolio` does not exist; after the type and two operations are available, a temporary implementation that returns USD 15 turns the test green. That constant is only the shortest way to get feedback for the case just written, not a general sum. The author then replaces it with a loop over the portfolio. The test now reports a total of zero because adding money still stores nothing; implementing that step to retain the amounts makes the test green. Each failure reveals whether aggregation or input collection is still missing.

In this note’s example, the test constructs `Portfolio{Items: ...}` directly and calls `PortfolioService.Evaluate`; the service below is the completed state for the USD + USD slice. It therefore has no `Add` method on the model and does not present the constant 15 as the implementation. This adapts the idea to the repository’s plain-data/service boundary, while the stub → loop → retain-items sequence above explains how the book discovers the needed behavior.

### One first test, three different runtimes

In the book, the first behavior is to multiply USD 5 by 2 and get USD 10. The same requirement uses each language’s test conventions:

| Language | How the test is written | How to run the example | Initial error when `Dollar` does not exist |
| --- | --- | --- | --- |
| Go | `TestMultiplication(t *testing.T)` checks `tenner.amount` | From the module directory: `go test -v .` | The compiler reports `undefined: Dollar`, followed by `build failed` |
| JavaScript | `assert.strictEqual(tenner.amount, 10)` | `node js/test_money.js` | `ReferenceError: Dollar is not defined` |
| Python | `unittest.TestCase`, a `test_multiplication` method, and `assertEqual` | `python3 py/test_money.py -v` | `NameError: name 'Dollar' is not defined` |

`go test -v .` runs the current package; `go test -v ./...` runs the current package and packages below it. `-v` enables detailed output. The three dots in `./...` are real Go package-pattern syntax and must be typed literally; the book’s footnote gives `go fmt ./...` as another example. Each error identifies a missing product concept, even though Go stops at compilation while JavaScript and Python report runtime errors. If the runner cannot discover a test or the command runs from the wrong directory, that is a setup failure, not a red signal about behavior. This note’s Go example uses a service instead of the book’s `Dollar.Times` method to keep models data-only; the test still states the same contract: USD 5 multiplied by 2 yields USD 10.

To turn this slice green, the service only needs to add the amounts that the test provides in the same unit:

~~~go
type PortfolioService struct{}

func NewPortfolioService() PortfolioService {
	return PortfolioService{}
}

func (PortfolioService) Evaluate(
	_ context.Context,
	portfolio Portfolio,
	target string,
) (Money, error) {
	total := int64(0)
	for _, item := range portfolio.Items {
		total += item.MinorUnits
	}
	return Money{MinorUnits: total, Currency: target}, nil
}
~~~

This implementation is enough for the USD + USD test; it does not yet handle different currencies. We should not call it a complete portfolio evaluator. Green always refers to the behaviors covered by the current tests.

### One behavior, three representations

The book keeps the contract—add amounts in the same currency and return one `Money` value—while moving among the three languages. Go loops through the list and accumulates amounts; JavaScript maps each object to its amount and uses `reduce`, while its `Portfolio` initializes a list in the constructor and accepts several additions through a rest parameter; Python uses `map` to select amounts and `functools.reduce` with `operator.add` to combine them. The syntax differs, but none of these steps converts between USD and EUR.

### Empty portfolios need an initial value

In Python, reducing an empty list without an initial value raises an error. The list is empty because `add` is still a no-op, so the author separates two missing pieces: `add` must retain the supplied amounts, and the reduction needs a valid starting value when there are no amounts. He changes `add` to extend the list and passes `0` as the initial value to `reduce`; the tests turn green again. Zero is the additive identity: starting a sum at zero gives the same result whether the list has two amounts or none.

The Go example in this note uses a loop with `total := int64(0)`, so it also returns zero for an empty list. To make that contract explicit at the caller-facing layer, we can check it directly through the service:

~~~go
func TestEvaluateEmptyPortfolioReturnsZeroInTargetCurrency(t *testing.T) {
	service := NewPortfolioService()
	got, err := service.Evaluate(context.Background(), Portfolio{}, "USD")
	want := Money{MinorUnits: 0, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

In the book, the two-amount test encounters an empty list because the temporary `Add` operation is a no-op; it does not add a separate test that asks only about an empty portfolio. The example test here makes “an empty portfolio totals zero” an explicit service contract. A different system may reject an empty portfolio as a business rule; that policy should be expressed as an error instead of assuming this result.

In the chapter’s closing “Where We Are” list, the book marks addition of two amounts in one currency as complete. USD 5 + EUR 10 = USD 17 and USD 1 + KRW 1,100 = KRW 2,200 remain; the portfolio still needs to handle each amount’s currency and the target currency. The green step therefore completes one small part without treating `Portfolio` as finished.

The book also notes that its example has grown to about 50–75 lines in one file, more than can be comfortably followed on one screen; the author sees separating test code from production code as a useful first step. That number describes this book’s example, not a line-count limit for every file. Chapter 4 begins by reviewing the boundary between test and production code before adding the next feature; its details belong to the next reading tranche.

After same-currency addition turns green, the book runs `git add .`, then `git commit -m "feat: addition feature for Moneys in the same currency done"`; this commit stays in the local repository, and the example snapshot is on the `chap03` branch. Committing does not send the changes to a remote. In your own repository, inspect what is staged first because `git add .` can include every change under the current directory. This note records the book’s operation without running a Git command.

In the book’s multiplication example, Go advances from a missing `Dollar` type to an `amount` field and then a `Times` method; each compiler error points to the next missing piece. To make the first test green, the method temporarily returns `Dollar{amount: 10}` for the input 5 × 2. This is an intentionally narrow step for one case, not a multiplication algorithm. A different input must make the code generalize. This note uses a portfolio-summing slice, so its corresponding implementation follows the behavior under test instead of copying the book’s API verbatim.

### Refactor while the test is still green

The book does not treat passing the test by returning the constant `10` as the endpoint. Discomfort with the hardcoded number is a cue to clean up after reaching green. Two connections are duplicated: both the test and the code are tied to exactly `5 × 2`, and the result `10` is written separately in both places. If we change the test to `10 × 2 = 20`, we must update both the expectation and the implementation. That dependency means a change can be missed on one side.

The first cleanup replaces `10` in the implementation with `5 * 2`. The test remains green, but the expression reveals that the numbers stand for two existing inputs: the original amount and the multiplier. Replacing them with `d.amount * multiplier` exposes the general multiplication without changing the test or its result. The book makes the same substitutions in JavaScript and Python. Because each step preserves the asserted outcome, this is refactoring; if the expected value changes because the requirement changed, that is new behavior and needs a test first.

The author invokes Kent Beck’s observation to connect duplication with a deeper problem: repeated code can point to a missing abstraction or overly tight coupling between parts. That does not mean every repeated string should become a function. Here, the specific duplication forces the test and implementation to know the same single calculation; replacing the literal with meaningful inputs removes that connection. The book puts the multiplication method on `Dollar`; this note keeps the calculation in a service so its model remains data-only.

The Go page also compares an ordered struct literal such as `Dollar{d.amount * multiplier}` with a keyed form such as `Dollar{amount: d.amount * multiplier}`. Go permits both: an unkeyed literal must list every field in declaration order; a keyed literal associates values with field names and may omit fields, which receive their zero values. Consistent style helps readers see which value goes into which field; with multiple fields or an API from another package, field names also avoid depending on declaration order. The [Go Language Specification’s composite literal rules](https://go.dev/ref/spec#Composite_literals) define these constraints.

### Commit after a green slice

After completing the first feature with green tests, the book creates a local commit as a recovery point. Its example runs `git add .` and then `git commit -m "feat: first green test"`; the message is short, one line, and describes the change. A commit stores a state in the local repository (`.git`), so it does not by itself update GitHub. The book defers pushing to a remote until Chapter 13.

The sample code for each chapter lives on its own branch, such as `chap01`. This is how the book organizes its chapter snapshots; it is not a rule that every feature in a real project needs a separate branch.

`git add .` can stage changes under the current directory, including new, modified, and deleted files. In a repository with unrelated work in progress, check `git status` and `git diff --cached` before committing, or stage specific paths; the book’s example assumes a clean tutorial directory. The [`git add` documentation](https://git-scm.com/docs/git-add) explains staging, while the [`git push` documentation](https://git-scm.com/docs/git-push) describes sending commits to a remote. These commands are part of the book’s explanation; none was run while editing these notes.

In the “Where We Are” list on page 57, the book marks only `USD 5 × 2 = USD 10` as complete. Multiplying EUR, dividing KRW, and the two addition/conversion requirements remain. One green cycle completes one slice; it does not finish the whole money problem.

Initializing total to zero also determines the empty-portfolio case: the loop does not run, and the service returns zero in the target currency. Zero is the identity element for addition. If we use a list-reduction operation, we likewise need to provide the equivalent starting value; otherwise, an empty list may become an unintended error.

## A new requirement makes the test red again

Now the requirement changes: the caller needs to evaluate both USD 5 and EUR 10 in USD. We add a test before writing conversion logic. The service receives a rate through a small port; in the test, `testRates` is a fake that looks up an ordered pair (from, to).

~~~go
func TestEvaluateConvertsUsingDirectedRate(t *testing.T) {
	service := NewPortfolioService(testRates{
		ratePair{from: "EUR", to: "USD"}: ExchangeRate{
			From:        "EUR",
			To:          "USD",
			Numerator:   6,
			Denominator: 5,
		},
	})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_700, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

The old code returns 1,500 cents: it adds 500 and 1,000 without converting EUR to USD. The test goes red because the behavior is missing, which is exactly what we want to detect. After conversion is added, the calculation must keep the USD amount, look up EUR → USD for the EUR amount, convert 1,000 cents to 1,200 cents, then add them to get 1,700 cents.

### The first green slice is not the finished design

In the book’s Go example, the test turns green by keeping the amount when currencies match and multiplying by `1.2` in every other case. That is temporarily enough for the EUR → USD test just added. The author immediately identifies three problems: the rate is hardcoded, conversion does not look up both currencies, and the rate cannot be changed. The chapter addresses the first by giving `1.2` a named variable; the other two remain on the feature list. A green test therefore confirms the current slice, not a general currency-conversion rule.

This Go adaptation keeps the same behavior but puts the decision in `PortfolioService` and receives rates through `RateProvider`; it uses an ordered pair instead of multiplying every unfamiliar currency by the same constant. If the exact pair is absent, the service returns `ErrRateNotFound`. This keeps `Money`, `Portfolio`, and `ExchangeRate` as plain data while making explicit the limit the book’s first implementation has not yet addressed. At the page 135 checkpoint, the book marks this EUR → USD slice complete, while USD → KRW conversion, looking up a rate by both `(from, to)` currencies, and changing rates remain future work. The page’s summary says USD → EUR twice, but its test, code, and commit message all indicate EUR → USD; this note follows the direction supported by the concrete behavior.

The service structure makes each decision’s owner clear. `ExchangeRate` is just data. `RateProvider` describes the capability the service needs; production may connect it to configuration or a rate source, while a test supplies a fake. The interface has a concrete consumer, the service, rather than being created just so every type can have an interface.

~~~go
type ExchangeRate struct {
	From        string
	To          string
	Numerator   int64
	Denominator int64
}

type RateProvider interface {
	Lookup(ctx context.Context, from, to string) (ExchangeRate, error)
}

type PortfolioService struct {
	rates RateProvider
}

func NewPortfolioService(rates RateProvider) PortfolioService {
	return PortfolioService{rates: rates}
}
~~~

The service needs the rate for the correct direction. A focused implementation might look like this:

~~~go
var (
	ErrRateNotFound              = errors.New("exchange rate not found")
	ErrRateProviderNotConfigured = errors.New("rate provider is not configured")
	ErrInvalidRate               = errors.New("invalid exchange rate")
	ErrFractionalMinorUnit       = errors.New("conversion requires a rounding policy")
)

func (s PortfolioService) Evaluate(
	ctx context.Context,
	portfolio Portfolio,
	target string,
) (Money, error) {
	total := int64(0)

	for _, item := range portfolio.Items {
		converted := item.MinorUnits
		if item.Currency != target {
			if s.rates == nil {
				return Money{}, ErrRateProviderNotConfigured
			}
			rate, err := s.rates.Lookup(ctx, item.Currency, target)
			if err != nil {
				return Money{}, fmt.Errorf(
					"lookup rate %s to %s: %w",
					item.Currency,
					target,
					err,
				)
			}
			if rate.From != item.Currency ||
				rate.To != target ||
				rate.Numerator <= 0 ||
				rate.Denominator <= 0 {
				return Money{}, ErrInvalidRate
			}

			product := item.MinorUnits * rate.Numerator
			if product%rate.Denominator != 0 {
				return Money{}, ErrFractionalMinorUnit
			}
			converted = product / rate.Denominator
		}
		total += converted
	}

	return Money{MinorUnits: total, Currency: target}, nil
}
~~~

Each iteration converts an amount only when its currency differs from target; an amount in the target unit stays as it is. A lookup error is returned with context and remains discoverable with `errors.Is` because it is wrapped with `%w`. The rate must match the exact requested pair. The example rejects a conversion that would create a fraction of a cent instead of silently truncating the remainder or choosing a rounding rule.

Chapter 9 adds a test for `USD 1 + KRW 1,100 = KRW 2,200`. An implementation with only `eurToUsd = 1.2` applies the EUR → USD rate to USD → KRW, producing KRW 1,101.2 instead of KRW 2,200. The failing test makes the program look up both the source and target currencies; the book uses a rate map to generalize the missing data representation, not because a test demands a particular container or interface. When the example temporarily removes map entries, Go supplies the zero value for a missing rate; the [consumer-interface and dependency-wiring note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) compares the missing-key outcomes in Go, JavaScript, and Python. Here, `RateProvider` returns an explicit error for an absent pair instead of letting multiplication by zero look like a valid result. Once the map contains the needed pairs, both mixed-currency tests are green. The page 144 checkpoint says the program can evaluate multiple currencies as long as the required rates are known. Missing-rate handling is still not robust in the example—the book defers it to Chapter 10—so “arbitrary currencies” does not mean conversion is possible without rate data.

### At the end of Chapter 9, two requirements remain

The final checklist marks multiplication in USD and EUR, KRW division, adding two USD amounts, separating tests from production, removing redundant tests, both mixed-currency examples (`USD 5 + EUR 10 = USD 17` and `USD 1 + KRW 1,100 = KRW 2,200`), and selecting a rate by the `(from, to)` pair as complete. Exactly two items remain: improve errors when an exchange rate is unspecified and allow exchange rates to be changed. In other words, Chapter 9 solves how to find the correct rate for a known pair; it does not yet complete missing-rate errors or rate updates. `ErrRateNotFound` and the 6/5-to-5/4 rate-change test in this note are a Go service-level adaptation, not behavior the book’s example has reached at this checkpoint. The page says the chapter’s code is on the `chap09` branch of the source repository; that is a pointer to the example’s location.

This is an explanatory excerpt for small values, not a currency library to use directly in a ledger. It assumes non-negative amounts, no `int64` overflow in multiplication or totals, two decimal places for both USD and EUR, and rates that convert to whole cents. A real system must define currency scales, overflow handling, rounding, effective time, and the source of its rates. Those decisions are business policies that need their own tests.

## Chapter 11: a new test exposes the dependency contract

At the start of this chapter, the book returns to conversion after clarifying the missing-rate error requirement. The first test calls `NewBank`, adds `EUR->USD = 1.2`, and asks to convert `EUR 10` into `USD 12`. The types and functions it calls do not exist yet; the initial red test first identifies the design surface that is missing. The book deliberately puts several new names into one test to move faster if the learner wants, but it also allows smaller tests. This is a cadence choice in the example, not a rule that every test should assume an entire API in advance.

The first implementation creates `Bank` with a rate map, a method to add a directed pair, and a conversion method. After the successful conversion test passes, a missing `EUR->Kalganid` test adds two requirements: the error must identify the missing pair, and the money result must not look usable. The first version returns a placeholder `Money` together with the generic `Failed` error; the new test shows that the caller needs a clear way to represent “no result,” so the book changes the first result to a pointer and returns `nil` on failure. That signature change makes the earlier success test fail to compile until it dereferences the pointer. The compile error identifies the caller that needs to change. This repository’s Go adaptation could choose `(Money, error)` instead of `(*Money, error)`; callers may use the value only when `err == nil`, and should not rely on a zero value to signal failure if `Money{}` is meaningful data.

The next refactor generalizes `assertNil` to accept `interface{}`. When a typed nil pointer is passed into an interface, the interface is not nil because it still contains the dynamic type. The book uses `reflect` to inspect the value inside; in an ordinary Go test, checking a typed `*Money` variable directly is simpler and safer than building a general reflection helper. The domain-design reasoning—why `Portfolio` gives rate ownership to a separate dependency and how that dependency is passed—is explained in [the refactoring and behavior-safety note](/en/notes/go/refactoring-behavior-and-change-safety/).

### Carry the new dependency through Go tests

When `Evaluate` gains a `Bank` argument and changes its result type, the old test calls no longer compile. The book uses that feedback to find tests that need updating, then creates one package-level `Bank` in `init()` with the EUR → USD and USD → KRW rates used by multiple tests; the author also mentions `TestMain` as another setup option. After the migration, a test reads the result pointer only when there is no error. A missing-rate test checks that the pointer is nil and compares the exact aggregated message, `Missing exchange rate(s):[USD->Kalganid,EUR->Kalganid,KRW->Kalganid]`; the pair order follows the portfolio items in the example. The old `Portfolio.convert` implementation is removed because conversion now belongs to Bank; existing tests confirm that this cleanup preserves behavior.

A package-level fixture avoids repeating the same setup, but shared state can make tests order-dependent if one test changes a rate or object. For isolated Go tests, prefer a helper that creates a fresh `Bank` for each case or pass an immutable fixture; reserve suite-wide initialization for resources that truly need shared setup and teardown. This keeps the dependency visible in each test and prevents one test from silently inheriting another’s configuration.

### A new dependency changes every call site

In the JavaScript section of the chapter, Bank owns the ordered-pair rate map and reports exactly which pair is missing. `Portfolio.evaluate` receives Bank as a dependency, converts each item, collects missing-rate errors, and returns one error listing all missing pairs; it returns the total only when every conversion succeeds. The test sequence preserves earlier behavior as the structure changes: a successful conversion test, a missing-rate test, then updates to the implementation and callers so they use the new signature consistently. Those tests confirm the stated cases; they do not prove every currency, rounding rule, or reverse rate.

Figure 11-2 shows an important language difference: JavaScript may accept an old call after the function gains a `bank` parameter, then fail only at runtime because the value was assigned to the wrong parameter. In Go, the compiler reports call sites with missing arguments or wrong types. When transferring the lesson to Go, use compiler feedback to find callers that must change, then use tests at the calling layer to confirm behavior. A clean compile does not mean the contract has been fully checked. The [refactoring and behavior-safety note](/en/notes/go/refactoring-behavior-and-change-safety/) explains the Bank boundary and error behavior; the JavaScript callback, Python fixture, and chapter close are covered in the next subsection.

### Callback behavior, Python fixtures, and the chapter checkpoint

The next JavaScript test wraps the call in an `assert.throws` callback. A regular function makes `this` refer to the callback, so `this.bank` is no longer the test’s Bank; copying Bank to a local variable works, but an arrow function is shorter because it uses `this` from the outer scope. After the test turns green, the book deletes the old `convert` method from Portfolio. This is feedback about JavaScript’s `this` rule; in Go, keep the narrower lesson that a callback can change the receiver or captured value a test relies on, then verify the intended dependency is passed.

The Python section repeats the EUR 10 → USD 12 conversion test, builds Bank with a dictionary of directed rates, and adds a missing-rate test requiring `EUR->Kalganid`. The new `evaluate` receives Bank, attempts each conversion, sums successes, and collects missing-rate errors. When an old call passes only the currency, Python assigns it to `bank` by position and reports that `currency` is missing; Figure 11-3 makes the positional binding visible. The test case then creates Bank in `setUp()` with EUR → USD = 1.2 and USD → KRW = 1100, updates every call to use `self.bank`, keeps the tests green, and removes the duplicate `__convert`. Transfer the idea to Go with a helper that creates a fresh Bank fixture per test; there is no need to copy `setUp()` or package-level shared state.

The checklist on p.183 says the Bank boundary and missing-rate error behavior are complete; one requirement remains open: allow existing rates to be updated. The book shows a local commit command and points to branch `chap11` in its example repository. That is the exercise’s progress marker, not an instruction to commit or check out the current repository. The [refactoring and behavior-safety note](/en/notes/go/refactoring-behavior-and-change-safety/) explains Bank’s responsibility and error policy.

## Refactor while the tests are green

After tests for both same-currency addition and conversion are green, we can improve the code’s organization without changing the expected result: name the converted amount clearly and make error messages useful. If conversion becomes complex enough that a named function exposes the policy, we can extract it; if the new function only makes the reader jump over an obvious line, keep the calculation in the service. After each structural edit, rerun the relevant tests to confirm that existing behavior still holds.

However, if the business now requires rates to change with configuration or time, that is not a refactor. It is a new behavior, so we write a red test first. Changing EUR → USD from 6/5 to 5/4 for the same EUR 10 should change the total from USD 17 to USD 17.50:

~~~go
func TestEvaluateUsesTheConfiguredRate(t *testing.T) {
	service := NewPortfolioService(testRates{
		ratePair{from: "EUR", to: "USD"}: ExchangeRate{
			From:        "EUR",
			To:          "USD",
			Numerator:   5,
			Denominator: 4,
		},
	})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_750, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

If the code still multiplies by the constant 6/5, the test returns 1,700 instead of 1,750 and exposes the hardcoded rate. Once the service reads the configured pair, the test turns green. We can add cases for the reverse direction or a missing rate: USD → EUR must not be inferred automatically from EUR → USD, and a missing pair must return an error. These are behaviors visible to the caller, not checks of a private helper’s name.

In a test, the fake should only supply data to the port. The example below looks up an ordered pair; when the pair is missing, it returns the same error a production adapter would use to report a missing rate:

~~~go
type ratePair struct {
	from string
	to   string
}

type testRates map[ratePair]ExchangeRate

func (rates testRates) Lookup(
	_ context.Context,
	from string,
	to string,
) (ExchangeRate, error) {
	rate, ok := rates[ratePair{from: from, to: to}]
	if !ok {
		return ExchangeRate{}, ErrRateNotFound
	}
	return rate, nil
}
~~~

## A good test must distinguish correct from incorrect behavior

A test that checks only one call with fixed data can pass because the code returns a constant. We need cases that expose assumptions: same currency, different currencies, different rates, a reversed pair, and a missing rate. If replacing the correct algorithm with raw addition still leaves the tests green, the suite does not protect the conversion rule. For a missing pair, a service test can check the error the caller receives:

### Remove repeated assertion code without deleting distinct cases

At the start of Chapter 2, the book keeps both `TestMultiplicationInDollars` and `TestMultiplicationInEuros`. The tests have a similar shape, but their inputs and expected values differ. If only the USD test remains, an implementation hardcoded for `5 × 2 = 10` could still pass; the EUR case exposes that assumption. The author therefore adds “remove redundant Money multiplication tests” to the feature list to revisit later, rather than deleting one case immediately.

To express both the value and unit, the EUR test introduces a `Money` type with `amount` and `currency`, then checks `EUR 10 × 2 = EUR 20`. `Money` can represent the earlier `Dollar` behavior and add other currencies; after the USD test is moved to the new type, the book deletes `Dollar` and its old method. The USD test temporarily fails to compile because it still names the removed type. That is feedback about a call site that needs refactoring, not a reason to keep both types. At the end, both USD and EUR tests are green against the shared abstraction. This note keeps `Money` as plain data and puts multiplication in the service; the lesson is to generalize after two concrete behaviors, not to put business methods on a model.

The book’s sequence has a useful distinction. The new test first checks two properties of the result: `amount == 20` and `currency == "EUR"`; checking only the amount could miss a unit-changing bug. The new type initially lacks `Times`, so the test is red. After adding the smallest behavior that multiplies the amount and preserves the currency, the EUR test turns green. When `Dollar` is folded into `Money`, the USD test reports that the old type no longer exists; update that call site, then confirm that both cases remain green. The abstraction appears because one more general type now serves two demonstrated behaviors, not because we guessed every currency we might ever need.

Chapter 4 offers three questions for deciding whether a test is redundant: would deleting it change the coverage being measured; does it check a unique edge case; and does its variation add value as living documentation? The author notes that line, branch, and loop coverage are different metrics. They show which code ran under the chosen metric; they do not prove that two inputs are behaviorally equivalent.

Pages 111–112 of Chapter 6 show exactly which line is deleted: the author removes the assertion `assert.deepStrictEqual(fiveDollars.times(2), tenDollars)` but keeps both USD values because the `Portfolio` test still needs them to check a sum of USD 5 + USD 10 = USD 15. After removing the USD multiplication assertion, the example retains a test for EUR 10 × 2 = EUR 20, division of KRW 4,002 by 4, and a USD portfolio sum. The book calls the two multiplication tests the same feature despite the different currencies, then keeps the EUR test.

Chapter 7 repeats the choice in Python: page 123 removes `testMultiplicationInDollars`, renames the remaining EUR test to `testMultiplication`, and describes three tests for multiplication, division, and addition using EUR, KRW, and USD respectively. The author calls the result more compact, but does not add evidence explaining why the EUR case alone protects general multiplication behavior. Seeing the same USD-test deletion in both JavaScript and Python shows that the examples make the same choice; it does not prove equivalent coverage.

That makes the tension with Chapter 2 more specific: the book initially keeps both USD and EUR because EUR exposes an implementation that works only for one hardcoded USD constant; in Chapters 6 and 7 it removes the USD test without explaining why the remaining EUR case preserves enough evidence for the general rule. We therefore do not conclude that the same operation means the same evidence, or turn the deletion into a Go rule. Check which inputs remain and what would let an incorrect implementation pass. Page 119 records a local commit after the JavaScript example; page 123 does the same for Python. These are checkpoints in the book repository, not instructions to commit these notes; file counts, branches, and similarity metrics belong only to those examples.

The next feature is `KRW 4,002 / 4 = KRW 1,000.5`. It introduces a new currency and a fractional result at the same time. The Go example starts with `int`, so division loses the remainder and cannot match the expected value. It changes `amount` to `float64`; multiplication and division must then convert their integer factors to `float64`, because Go does not mix `int` and `float64` operands implicitly. The type change also makes integer format verbs such as `%d` inappropriate for `amount`; the test must print a matching type or the whole struct, and `%+v` includes field names in struct output. This uses a type change to expose the example’s limits; it is not a recommendation to store real money in floating point. The [note on numbers, overflow, and floating point](/en/notes/go/numbers-overflow-and-floating-point/) explains representation error and the alternatives in more depth.

The Go page uses `actual` and `expected` values and compares the whole struct so one assertion keeps both parts of the contract—the amount and currency—together. With this `Money` struct, each field is comparable; the [Go specification’s comparison rules](https://go.dev/ref/spec#Comparison_operators) explain the requirement. `%+v` makes the error output show field names as well as values. Once `amount` becomes floating point, an integer format such as `%d` no longer matches; `fmt` can show a `%!` diagnostic for the wrong verb type, and the `printf` analyzer can flag mismatches during code analysis. If a test compares amount and currency separately, its failure message should still make clear which field differed.

At the end of the polyglot example, the book warns that floating-point operations can overflow or underflow depending on the type and value range; tests can expose cases we have specified before we improve the code through RGR. A few tests do not prove arithmetic is safe over every possible range. The [note on numbers, overflow, and floating point](/en/notes/go/numbers-overflow-and-floating-point/) explains representation limits and how to bound test cases.

After adding division, three Go tests contain the same `expected` versus `actual` assertion block. The duplication is now in how the assertion is written, not in the behavior that needs coverage. The book extracts that block into a shared helper:

~~~go
func assertEqual(t *testing.T, expected Money, actual Money) {
	t.Helper()
	if expected != actual {
		t.Errorf("Expected %+v Got %+v", expected, actual)
	}
}
~~~

Each test still supplies its own expected result and invokes its own behavior; the helper only shares the comparison. This removes repeated assertion code without losing evidence that distinct values and currencies work. The book illustrates the extraction; this Go version adds `t.Helper()` so that when an assertion fails, Go skips the helper’s line and reports the test call site. The [`testing` package documentation](https://pkg.go.dev/testing#T.Helper) describes this behavior. `expected != actual` works because the current `Money` has an `int64` and a `string`, both comparable types; if the struct later contains a slice or map, direct equality is no longer valid. If a helper hides the input, expected result, or contract being checked, keeping the assertion in the test is clearer. The note on [fixtures, helpers, and test independence](/en/notes/go/testing-fixtures-isolation-and-order/) discusses extracting helpers without hiding setup or creating a custom assertion framework.

The languages in the book also differ in how they compare results. JavaScript uses `assert.deepStrictEqual` to compare nested properties of actual and expected instead of requiring both variables to reference the same object; the [Node.js documentation](https://nodejs.org/api/assert.html#assertdeepstrictequalactual-expected-message) also describes its type and prototype rules. In Python, the default `object` equality uses identity; the book defines `Money.__eq__` to compare amount and currency by value. The [Python data model](https://docs.python.org/3/reference/datamodel.html#object.__eq__) documents the default. The transferable Go lesson is to compare according to the value’s contract, rather than accidentally depending on whether two variables share an object.

The Python footnote also explains why `originalMoney.divide(4)` passes one argument: when a method is accessed through an instance, Python binds that instance to `self`. This Python-specific behavior is described in the [built-in types documentation on bound methods](https://docs.python.org/3/reference/datamodel.html#instance-methods); the idea to carry into Go is that a test should compare the output value and unit correctly.

At the end of the examples, the book says JavaScript’s and Python’s dynamic typing makes this division feature easier to implement than in Go. Read that as an observation about this particular slice and its syntax: Go makes the author handle the division types more explicitly. It does not show that dynamically typed languages make every feature easier or guarantee correct results; tests still need to verify both the amount and currency.

The book also uses *Inline Variable*: replace an intermediate variable used once with the call directly inside the assertion. In a test, a name such as `tenner` may assume the result “10” before the test verifies it. Inlining makes sense when the name adds no meaning and the value is not reused; keep the variable when it names a domain concept or makes a calculation easier to follow.

After the multiplication and division tests are green, Chapter 2 runs `git add .`, then `git commit -m "feat: division and multiplication features done"`, and inspects the history with `git log`. The commit is local to the book repository; committing does not send the changes to a remote. In your own repository, inspect what is staged first: `git add .` can include every change under the current directory. “Where We Are” marks USD multiplication, EUR multiplication, and KRW division complete; the two mixed-currency additions remain, as does the item to review whether any multiplication test is truly redundant. The Chapter 2 code lives on the book repository’s `chap02` branch.

~~~go
func TestEvaluateReportsMissingRate(t *testing.T) {
	service := NewPortfolioService(testRates{})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	_, err := service.Evaluate(context.Background(), portfolio, "USD")
	if !errors.Is(err, ErrRateNotFound) {
		t.Fatalf("Evaluate() error = %v, want ErrRateNotFound", err)
	}
}
~~~

Assertions should also help readers understand a mismatch. got and want in the examples show both the amount and currency; for errors, `errors.Is` checks the error type a caller may rely on. In Chapter 8’s Python version, the first assertion prints two unreadable object addresses; after the book formats `Money` as a string such as `USD 17.00`, the test reveals the real mismatch: `USD 17.00 != USD 15.00`. A useful failure message does not fix behavior, but it makes the reason for the red test visible. In Go, we can print the struct with `%+v` as above.

We do not need a separate test for a private function just because it exists. Testing through `PortfolioService.Evaluate` covers the service that owns the conversion rule and also exercises its internal helpers without locking the design to a function name. If we want to check that an external system is not called in a particular case, that interaction is worth asserting only when the call would create a meaningful business difference, cost, or side effect.

A green test means that the stated cases satisfy their assertions; it does not prove every amount, rate, currency, overflow scenario, or rate system is correct. A fake does not prove that the production adapter reads the right rate table. TDD helps us make progress through feedback, but it does not choose the architecture, create a complete set of requirements, or replace integration checks.

Clean Code also describes TCR (Test and Commit or Revert) and Small Bundles as work rhythms that differ from strict TDD. TCR tests after each save, then keeps or reverts the change; the book also notes that this rhythm can be stressful. Small Bundles is more flexible about order but still groups work into small units with useful tests. They are not other names for red–green–refactor, and no single rhythm fits everyone.

The Clean Code debate appendix and Chapter 11 of Learning TDD also disagree about how much design to do before coding. One side emphasizes fast feedback from small cycles; the other argues that a broader design pass can keep related structure in view, while risking delayed validation. This is a discussion between practitioners, not a controlled comparison. Their common ground is deliberate design, meaningful tests, and a way to detect behavior changes; no single rhythm wins for every team. [The note on refactoring and safe change](/en/notes/go/refactoring-behavior-and-change-safety/) records that debate.

### APP19: TDD and bundling—disagreement about cadence and design

At the start of the debate, John Ousterhout separates two things that are often conflated: he supports unit testing, but does not believe tests must come first in TDD’s extremely short cycles. Martin (UB) says John’s earlier definition of TDD was inaccurate and gives three laws: write no production code before a test fails because the behavior does not exist; write only enough test for it to fail, with a compile failure counting as red; then write only enough production code to pass the current test. A few cycles of the laws may take seconds; the larger Red–Green–Refactor loop takes several minutes to step back, inspect structure, and refactor. This is Martin’s description of TDD discipline, not a guarantee that the tests fully specify the requirement.

John admits that his description was wrong but says this does not resolve his concerns. He distinguishes TDD from “finish all the code and only then write tests,” which both authors consider likely to leave tests unwritten. His preferred alternative is a larger bundle—perhaps a few methods or a class, from a few dozen to a few hundred lines—followed by comprehensive unit tests; the code is not considered working until the needed tests exist. Martin suggests calling this **bundling**, a term he uses in *Clean Code, Second Edition*. John agrees: the larger unit is meant to let the developer consider related tasks and plan an overall design; refactoring is still necessary because the initial design may be flawed.

Martin lists four benefits he usually associates with TDD: less debugging because the code was just seen working; small, isolated tests that act as executable documentation for each part; less coupling because each part must be testable; and a trustworthy suite that makes refactoring less frightening. But the comparison is about what TDD adds over bundling, not TDD versus having no tests. Martin argues that a disciplined developer can work in small units and write tests immediately afterward, checking every aspect, and achieve the same benefits; the resulting code might be indistinguishable from TDD. He also does not think a bundle creates design by itself: strategic thinking about structure can happen independently of the tactical test/code cadence.

On **debugging**, John says unit tests help by exposing bugs earlier and in a setting where they are easier to investigate, not simply because the code “worked a minute ago.” A tiny change can trigger an old bug accumulated in a complex system. Martin agrees that hard bugs may have existed for a long time, but says quicker feedback improves the chance of locating their cause; in his view, shorter cycles improve those odds. John replies that the benefit cannot increase indefinitely: past a point, shrinking the step further stops helping and may hurt. This is a disagreement about tendencies and experience, not a measurement in the book of an optimal cycle length.

On **tests as documentation**, John prefers concise English comments beside an API to following many tests to learn a method. Martin responds that an IDE’s “where used” feature makes tests easy to find; he also asks why people publish example code for learning if comments really are better. They also disagree about **decoupling**: Martin has not experienced testability alone producing the best design; mocks can force abstractions that are not otherwise needed. John says that, in his experience, mocks almost never change interfaces but replace existing interfaces that are hard to move. Martin concludes that their experiences differ. Neither account supports a universal rule that mocks always distort design or are always harmless.

Their clearest common ground is **refactoring with evidence**. Martin sees this as where most benefits of unit testing arise: a trustworthy suite makes structural change less frightening. John agrees; this benefit belongs to unit testing generally and does not prove that only TDD can provide it. They also agree that design thought and a way to receive behavioral feedback matter; they do not agree about how much the test/code cadence itself encourages design.

John compares TDD with the One Thing rule: it gives strong instructions about tactical action but weaker guidance for strategic design. He then argues that TDD can push developers too far toward tactical work: if one test is the basic unit, the author may see only part of a class or method that needs several cases. The three laws limit code to what passes the current test; John believes this can discourage consideration of the larger design. He also says Red–Green–Refactor says “refactor” but gives little guidance about when or what to change, so teams may postpone it. John states the claim more strongly: in his view, TDD guarantees that developers initially produce code with the wrong design because they have not considered the whole problem; he points to Martin’s video, where Martin repeatedly writes incorrect code and fixes it later. John worries that tests will make this code green, causing people to resist changing something that “works,” so a nontrivial system may accumulate much of this code before the design becomes clear. This is John’s criticism and interpretation, not an empirical result.

#### From p.641: design first, then choose a testing cadence

Martin replies that TDD does not prohibit design thinking in advance. He says he often uses abbreviated UML, pseudocode, or notes; a code sketch can remain outside committed production code and still guide work through the TDD cycle. He also points out that an initial design can change substantially when real behavior is tried. John answers that being able to think ahead is not the same as being able to record a broader design as production code: the rule to write only enough code for the current failing test may make it harder to explore a larger design. They are describing two distinct risks: a speculative design may not survive contact with reality, but working only on the next step may also keep a developer from seeing the design the problem needs.

John wants design to remain the priority because he worries that work done first will seem important while work left until later is easier to omit. Martin sees TDD as a coding discipline, not an instruction to postpone design; code leading in a different direction does not prove that the earlier design work was useless. John clarifies that, for him, bundling’s advantage does not come from writing tests later but from considering design sooner; the tests still follow a relatively small, checkable bundle. Martin agrees that design precedes code but rejects the claim that TDD itself pushes design to the end. These are competing explanations of a development cadence, not a rule every team must follow.

The authors also give different weight to practical experience. John reports that senior developers he trusts have seen poor code from TDD teams; he also admits that he has not used TDD directly and relies partly on his broader experience with tactical programming. Martin says he has seen TDD used effectively on many projects and doubts that design failures can be attributed to TDD from reported cases alone. John says poor code can result from any design approach but worries that TDD lacks safeguards against prioritizing “make it work” over a clean design. Martin considers those judgments based on mistaken impressions of TDD. Both are offering experience and interpretation; the book provides no comparative data on success or failure rates.

On the size of each step, Martin says limiting code to what makes the red test pass gives each new piece a reason to be checked; short cycles also reveal how the code behaves and can inform design choices. John accepts that feedback can help but asks why developers must be prohibited from writing more when they have a design reason. When they compare outcomes, Martin predicts that an adept TDD practitioner and an adept bundler may produce similar designs and coverage, while TDD may find problems earlier. John predicts that bundling will focus attention directly on design, reduce code that must be discarded, and improve average and worst-case outcomes; he does not claim a meaningful difference in the best case. These are opposing predictions, not results measured in the book.

John concludes that empirical data would be needed to know how often each approach succeeds or fails, but says he is not aware of such data. He therefore does not claim to have proved bundling superior; he asks readers to weigh the possible benefits and risks. For anyone who chooses TDD, he advises making clean design the primary goal, refactoring continuously, periodically asking whether they would choose the current structure if they had known then what they know now, and being willing to discard and rewrite working code when its structure is no longer suitable. He also advises making time to consider the overall design rather than merely making the next test pass. Martin says he agrees with that advice but still rejects the claim that TDD itself causes bad code. Agreeing with the advice about refactoring does not mean the authors agree about causation.

In the **TDD Summary**, John states their shared ground: unit tests are essential because they let developers make substantial changes with less fear of breakage, and TDD can produce good designs. They disagree on three points: whether TDD discourages design and readily produces bad code; whether bundling can produce an equally good suite with somewhat less coverage; and which approach has better average and worst-case outcomes and productivity. Martin calls this a fair summary: he prefers test-first work in very short cycles, while John prefers larger code bundles followed by tests; they disagree about the risks and rewards of those disciplines.

The **Closing Remarks** widen the disagreement to two design principles. John says designers should focus on what matters and balance trade-offs. He argues that splitting a ten-line method into five and then into two- or three-line methods, eliminating English comments, and treating test-first with a test as the basic unit of development are each overemphasized; in his view, they can distract from good design. In contrast, he regards comments as essential: interface comments supply contract information missing from a signature, and implementation comments keep readers from having to reconstruct the author’s knowledge and intent. “Essential” and “guaranteed to cause bugs” are John’s strong closing positions, not independently tested results. He treats PrimeGenerator as an example of over-decomposition and TDD as another one-sided guideline when it lacks a way to recognize that it has gone too far. Martin thanks John and says he considered his arguments and incorporated several better ideas, as well as the entire debate, into the second edition; he still disagrees with John’s closing conclusions. Do not read this as Martin agreeing with every specific criticism.

The ending does not establish which method produces better results. Separate usable guidance from predictions the book does not verify: keep unit tests trustworthy enough to support structural change; do not let a green suite replace design judgment; write comments where the contract, rationale, or constraint cannot be inferred from code; and judge extraction by how much understanding a boundary actually hides. Do not turn the debate into “TDD always makes code bad,” “bundling always designs better,” “comments are always good,” or “shorter functions are always cleaner.” The note on [refactoring and safe change](/en/notes/go/refactoring-behavior-and-change-safety/) brings together the design and trade-off arguments; the note on [Go names, functions, and comments](/en/notes/go/clean-go-naming-functions-and-comments/) applies the contract-comment discussion to Go.

Read the exchange as two questions about process design, not as a binary choice. A short cycle gives frequent feedback and keeps changes easy to check; a larger unit gives more room to see related structure but can delay feedback if the bundle grows. Either way, define behavior, keep tests trustworthy, make time to review the structure, and do not use green tests as a reason to preserve a design already known to be hard to change. The PrimeGenerator example and extraction’s effect on runtime are in [the refactoring and behavior-safety note](/en/notes/go/refactoring-behavior-and-change-safety/); test placement at handlers, use cases, and adapters is in [the note on testing behavior at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/).

### Ward Cunningham and a TDD lesson from Hunt the Wumpus

In the Afterword, Justin Michael Martin recalls a pairing session at the 2007 Agile Conference. He arrived with a planned inheritance tree for `Arrow`, `FireArrow`, and possible `IceArrow` and `ArcaneArrow` variants. After the first test for `Arrow` failed, Ward Cunningham helped make it pass and asked whether they needed to introduce the future architecture yet. He suggested adding behavior gradually and letting tests and design reveal a suitable shape.

Ward tried commenting out part of the arrow-launching code. Justin objected because he thought they were moving backward; Ward showed him that the full test suite was still green. They added tests, renamed and extracted functions through small refactorings. When they started the fire-arrow behavior, the test went red first, and the implementation that made it green took only a line or two. The crossbow bolt that Justin expected to be harder also proved simple. Only after the two features had exposed a shared shape did Justin see that he could extract a `Projectile` interface; the tests stayed green after the change.

The lesson is not “always comment code out” or “wait until the second feature before creating an interface.” This is a pairing story told by Justin, not a controlled experiment. It illustrates how tests can distinguish code still needed by current behavior, how small refactorings provide feedback, and how an abstraction can emerge after a real need becomes visible. Green tests still cover only the behavior they describe, so Ward’s temporary experiment is not a reason to remove untested logic in another system.

The note on [testing behavior at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/) distinguishes TDD, TCR, and Small Bundles and explains tests at handlers, use cases, and adapters.

## Self-check: does the new test ask for behavior or internal structure?

We change the EUR → USD rate to 5/4 and expect the service to return USD 17.50. If the implementation continues to use 6/5, the test should fail. What does this test protect?

**Answer:** It protects behavior the caller can observe: the same portfolio must be evaluated using the rate supplied to the service, so the result changes from USD 17 to USD 17.50. The test does not require the service to have a function named convert, store rates in a map, or use a particular type for the rate provider. If removing the configured-rate lookup leaves the test green, the test has not caught that behavior. If the test only asserts that a private helper was called, it asks for internal structure instead of the result.

## Sources and scope

- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.1, PDF pp.43–60: red–green–refactor, the first test, minimal code, and refactoring duplication. The Go example is adapted from a method on Dollar to a service to follow this repository’s plain-model convention.
- The same book, Konstantin Läufer’s foreword (PDF pp.13–14) and Siddiqui’s Preface (PDF pp.15–24): progressively harder examples, TDD as a design technique, candidate simplicity measures, limits on tests/confidence, and guidance to code along in small steps. Historical, empirical, JUnit, and Linux-kernel claims remain attributed to the authors; they are not treated as proof that TDD fits every project.
- The same book, Ch.2, PDF pp.61–74, and Chapters 6–7, pp.111–124 (audited in R0105, R0113, and R0121): Chapter 2 keeps USD/EUR cases to expose hardcoding; both the JavaScript and Python examples remove the USD multiplication test without explaining why the EUR case alone preserves enough evidence. This is an unresolved inconsistency in the book, not a Go rule. The note records this unresolved inconsistency rather than treating test deletion as a Go rule. Shared assertion logic can reduce repetition without dropping a case that adds evidence. The fractional-amount example belongs to the [note on numbers, overflow, and floating point](/en/notes/go/numbers-overflow-and-floating-point/), not this note’s money-storage policy.
- The same book, Ch.3, PDF pp.75–86: discover `Portfolio` from the need to aggregate amounts, begin with two amounts in one currency, then extend the behavior; an initial value of zero gives an empty sum a result. R-learning-tdd-0075 and R-learning-tdd-0083 have now reconciled all of pp.75–86; p87 opens Chapter 4 and was inspected only as the boundary. The same-currency slice still does not solve conversion among portfolio items.
- The same book, Ch.4, PDF pp.87–94: keep the test → production dependency one-way and do not let production detect tests to select a path; view injection as separating creation from use; distinguish source modules, test/production artifacts, and deployment environments; and apply the three-question test-redundancy checklist. Go-specific material is routed primarily to the [note on package boundaries and dependencies](/en/notes/go/packages-cohesion-and-dependencies/); W060 uses the checklist to explain why similar assertions alone do not justify deleting a test.
- The same book, Ch.9, PDF pp.137–145 (R-learning-tdd-0137 and R-learning-tdd-0145; p146 is blank and p147 opens Ch.10): the USD → KRW test forces lookup by currency pair; the final checklist marks the calculations complete while leaving missing-rate errors and rate changes open. W060 uses that sequence to distinguish delivered behavior from pending requirements; language-specific map semantics are covered in the [consumer-interface and dependency-wiring note](/en/notes/go/consumer-interfaces-and-dependency-wiring/). The `chap09` branch is only the example’s location in the source repository.
- The same book, Ch.8, PDF pp.127–136 (R-learning-tdd-0127 audits pp.127–134; R-learning-tdd-0135 audits pp.135–136): a rate belongs to a directed pair, the reverse rate need not be its reciprocal, and a rate may be absent. PDF p.135 says USD → EUR in its summary sentence, but the example, code, and commit message on that page, together with the preceding pages, describe EUR → USD; this note follows the direction supported by the example and treats the summary sentence as a direction typo.
- Saleem Siddiqui, *Learning Test-Driven Development*, Preface, PDF pp.25–32, and Chapter 0, pp.33–40: code/output conventions, terminology and Go/JavaScript/Python mappings, the comparison and survey, the author’s reasons for choosing the languages, the TDD cartoon, Chapter 0’s role, and the pedagogical choice of a minimal JavaScript test runner. The comparison and survey are publication-era context; the COBOLUnit account is an attributed anecdote, not current language-selection advice or general proof. The setup pages are not a recipe for choosing a Go testing framework.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.14, PDF pp.328–339: TDD, testability, clean tests, TCR, and Small Bundles. Appendix APP19, PDF pp.597–646, including the PrimeGenerator/performance exchange (pp.632–636), the TDD–bundling debate about cadence, test documentation, decoupling, debugging, refactoring, and design (pp.636–644), and the summary of both positions and closing discussion of comments and design trade-offs (pp.645–646). The claims about outcomes and design are attributed to the speakers; they are not an empirical comparison of work rhythms. Chapter 11 of *Learning TDD*, PDF pp.161–186, offers another view of how much design to do before coding; R0161 reconciles pp.161–168 on Bank, dependencies, and the test contract; R0169 reconciles pp.169–176 on aggregate rate errors and dependency-signature changes; R0177 reconciles pp.177–184 on JavaScript callbacks, Python Bank implementation, positional-signature failures, fixtures, and the chapter checklist. R0185 confirms pp.185–186 are the Part IV divider and a blank page; p187 opens Chapter 12. Chapter 11 is fully audited. The note on [testing behavior at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/) explains these rhythms and the limits of tests more broadly.
- Justin Michael Martin, *Clean Code*, 2nd ed., Afterword, PDF pp.594–595: the author’s account of pairing on Hunt the Wumpus with Ward Cunningham, preserved as an anecdote rather than generalized empirical evidence or a recipe for every codebase.
- [Go 1.18 release notes](https://go.dev/doc/go1.18) confirm that generics were added in Go 1.18. The [`go` command reference](https://pkg.go.dev/cmd/go) checks package patterns and `-v`; the [Go testing package](https://pkg.go.dev/testing), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), and the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) inform the discussion of test organization, useful error messages, clarity, simplicity, and limits on abstraction. The [arithmetic-operator section of the Go specification](https://go.dev/ref/spec#Arithmetic_operators) confirms the operand type rules; [fmt](https://pkg.go.dev/fmt) and the [printf analyzer](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/printf) explain why format verbs must match value types. Go documentation describes current language and APIs; the TDD cycle here comes from the books and is adapted to the project’s architecture.

