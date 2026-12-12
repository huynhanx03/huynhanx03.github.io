---
title: "Go: from a program to packages, modules, and tools"
category: "Go"
tags: ["golang", "fundamentals", "intro"]
description: "Trace a Go program from source files through packages and modules to an executable; distinguish what the compiler checks from what can only be known at runtime."
updated: 2026-11-26
translationKey: "go/intro"
---

You can write a small Go program in a few minutes. But writing a few lines and understanding why they run, how their pieces depend on one another, and what changes when the data changes are different skills.

*100 Go Mistakes* opens with this idea: Go is easy to get started with, but that does not make it easy to master. The language has a relatively small surface, checks types during compilation, and standardizes many repetitive tasks. These qualities help us read and build software, but they do not decide whether a program follows its business rules, is easy to maintain, or behaves safely under concurrency.

Chapter 1 distinguishes **simple** from **easy**. A technology is simple when it is not too complicated to learn or understand; a task is easy when it can be done with little effort. Readable syntax and a small set of core concepts make Go approachable, but they are not enough to handle every situation in a large system correctly. Mastery still takes time, practice, and an understanding of the conditions under which each choice fits.

The book groups common mistakes into seven categories. They can overlap: one design choice can make an API harder to use while also making code more complex and difficult to maintain.

- **Bugs:** wrong results, data races (concurrent operations on the same data without proper synchronization, with at least one operation writing), resource leaks, or logic errors. To show that the cost can extend beyond software maintenance, the book cites the Therac-25 radiation-therapy machine, where a race condition caused doses hundreds of times higher than expected and led to three patient deaths. The chapter also cites a 2020 Synopsys report estimating that poor software quality cost the United States more than $2 trillion; that figure belongs to the report’s scope and date, not a current or global estimate.
- **Needless complexity:** adding abstractions for a hypothetical future, such as using interfaces or generics without a clear need.
- **Weaker readability:** nested code or data representations that make it hard for the next person to follow. Code is read and changed over years, not just written once. The chapter cites Robert C. Martin’s observation that reading code can take more than ten times as long as writing it; treat this as a practitioner’s emphasis, not a ratio that holds for every team or project.
- **Poor organization:** packages and directories without useful boundaries, generic utility packages, or overuse of `init`.
- **Inconvenient APIs:** using `any` in a way that hides needed information, choosing a difficult configuration pattern, or applying object-oriented patterns mechanically so callers have to do more work.
- **Under-optimization:** this can mean speed, but it can also mean accuracy; the book mentions floating-point numbers, memory allocations, parallel execution, and data layout.
- **Low productivity:** missing tools and standard-library features that could make development more effective, such as tests, profilers, and linters.

Go does not aim to include every feature found in other languages. The book lists examples such as class inheritance, exception mechanisms, macros, partial functions, lazy evaluation, immutability, operator overloading, and pattern matching. The design explanation it cites says a feature may be left out if it slows compilation, makes the design less clear, or complicates the fundamental model. Go’s design began at Google in 2007 and the project became public in 2009; its syntax draws on the C family, its declarations and packages recall the Pascal/Modula/Oberon family, and its concurrency ideas connect to CSP. Go is used for APIs, automation, databases, command-line tools, and cloud infrastructure. Those influences and purposes help explain the context, but they do not replace learning Go’s specific rules.

Appendix B of *Learning Test-Driven Development* gives a clearer historical snapshot: the book uses Go 1.17 and describes its design priorities as simplicity, safety, readability, and minimalism. It says Go was designed at Google, released in 2009 to improve on shortcomings of C/C++, and was the youngest of the three languages in the book. The appendix also describes Go as open source and lists binary distributions for Windows, macOS, and Unix at publication time. At that point, it lists generics, alternative loop forms, classes, inheritance, implicit conversions, and pointer arithmetic among the features Go lacked; it contrasts them with concurrency, package management, `go fmt`, `go vet`, and unit testing. The author also notes that generics are changing quickly. This is a Go 1.17 snapshot, not a current feature list: Go 1.18 added type parameters. The author uses the official name **Go**; “Golang” is an informal name that is common in searches. The more durable lesson is that each design choice balances expressive power against clarity, safety, and language complexity. To check whether a feature exists in a project’s target version, consult that version’s documentation.

## A small syntax still needs to be understood

Go was designed for team work, where code must be readable, changeable, and durable enough to evolve for years; organizations also care about productivity and time to market. In evaluating a language, the chapter counts no feature checklist. It emphasizes four priorities: **stability**, even as the language continues to receive updates; **expressiveness**, so solutions are natural to write and read; **compilation speed**, which shortens the edit–build feedback loop; and **type safety**, supported by static types and strict compile-time rules. These qualities support productivity at organizational scale; they do not guarantee correct business logic or rule out runtime failures. Go also puts goroutines and channels in the language to make concurrency more approachable, but programmers still need to understand the model.

Being able to send on a channel does not mean every use of that channel is correct. The book cites a study of 171 concurrency bugs in six real Go projects. In that sample, about 58% of the bugs classified as blocking were attributed to message passing. This describes the projects and bugs the researchers examined; it is not a rate for all Go programs. It illustrates the scope of a tool: a channel can transfer data and synchronize according to its rules, but the programmer still needs to know who sends, who receives, when a goroutine can block, and who is responsible for ending the work. The study does not prove that channels are always more dangerous than shared memory; it shows that choosing a mechanism does not replace understanding it.

The chapter explains why learning from mistakes can be effective: we may remember not only what went wrong but also the surrounding context, which can help us recognize a similar situation later. The book cites research on learning from errors, then pairs each category with real examples and the reasoning behind a fix. A mistake does not improve our judgment by itself; the useful work is to revisit its cause, consequence, and the conditions behind the decision. The preface says the examples were collected from professional projects, open-source repositories, books, articles, studies, and discussions in the Go community. Each fix belongs to a particular context, so it should not become a rule for every codebase. We will use that approach in this series: start with a situation, trace data and state step by step, then change one condition to see how the result changes. The goal is to understand why a mistake happens and when a choice fits.

The introduction is aimed at readers who already know Go and focuses on the language and standard library rather than covering every external framework. That is the book’s scope, not a reason to skip foundations: this note series still builds concepts from the beginning so readers can follow each mechanism before studying subtle mistakes.

## Where a program starts

Create a file named `main.go`:

```go
package main

import "fmt"

func main() {
    fmt.Println("Hello, Go")
}
```

`package main` declares the package used for an executable program. `func main()` is the entry point called after packages have been initialized. `main.go` is a convenient filename convention; another file in the same package can contain `main`.

`import "fmt"` declares that this file uses the `fmt` package. The expression `fmt.Println` calls that package’s `Println` function. The expected output is one line containing `Hello, Go`.

Go is a compiled, statically typed language. Before execution, the compiler checks syntax, declared names, package use, and type rules. `go run .` combines several steps into one convenient command: it builds the selected package and runs the program; it does not retain an executable for distribution. `go build .` builds the package. When the selected package is a `main` program, this command creates an executable that can be run later.

The `go` tool coordinates steps such as selecting packages, finding dependencies, compiling them, and linking them. You can think of the compiler as turning code into runnable program parts and the linker as joining the required packages into an executable. If there is a syntax error, an undeclared name, or a type mismatch, the program has not passed the build step. Even after a successful build, it can still calculate the wrong result, encounter invalid data, or fail to access a file at runtime.

## A directory can contain a package; a module groups packages

Let’s expand the example into a program that totals expenses:

```text
expense/
├── go.mod
├── main.go
└── total/
    └── total.go
```

The `module` line in `go.mod` declares the module identity:

```go
module example.com/expense
```

In `main.go`:

```go
package main

import (
    "fmt"

    "example.com/expense/total"
)

func main() {
    expenses := []int{120, 80, 50}
    fmt.Println(total.Sum(expenses))
}
```

In `total/total.go`:

```go
package total

func Sum(expenses []int) int {
    sum := 0
    for _, amount := range expenses {
        sum += amount
    }
    return sum
}
```

Trace the program from `main`: `main` creates three expenses, calls `total.Sum`, and prints the result. `total.Sum` adds 120, 80, and 50 in order and returns 250; `fmt.Println` prints `250` followed by a newline. The example assumes all three values use the same unit and their sum fits in `int`; it does not convert currencies or validate input.

An ordinary package is made up of Go files in the same directory that are compiled together. Since `main.go` is in the root directory and `total.go` is in the `total` directory, they belong to two different packages. The `main` package uses `total` through an import path; it does not import the file `total.go`. The capital S in `Sum` makes that function available to another package.

A **module** groups packages that are managed and released together. The directory containing `go.mod` is the module root. In this example, `example.com/expense` is the module path; adding the subdirectory `total` gives the import path `example.com/expense/total`. A module manages external modules that the code uses. The `fmt` package comes with the Go installation, while `total` is inside this module, so neither needs its own `require` line in `go.mod`.

After installing Go, open a terminal in the `expense` directory:

```sh
go mod init example.com/expense
go run .
go build -o expense .
```

`go mod init` creates a `go.mod` file in the current directory; run it once to start a module. The command also records a Go version directive appropriate for the toolchain in use. `example.com/expense` is a valid illustrative name for a local project; it does not require a repository to exist on the Internet. `go run .` selects the package in the current directory, builds its imported packages, and runs the program. The result is `250`. `go build -o expense .` writes an executable to the `expense` path in the current directory; it does not run the program. On Windows, specify `-o expense.exe` if you want that extension in the filename. When code imports an external module, Go manages its dependency version in `go.mod` and its checksum in `go.sum`.

This helps distinguish three concepts that are often conflated:

| Component | Scope | Example |
| --- | --- | --- |
| File | One source file | `main.go` |
| Package | Files compiled together in one directory | `package main`, `package total` |
| Module | A group of packages rooted at the directory containing `go.mod` | `example.com/expense` |

Adding a `total/` directory with Go source creates another package in the current module; it does not create a module by itself. A new module starts only in a directory with its own `go.mod`. If we deliberately add `total/go.mod`, Go treats `total` as the root of another module; packages below that boundary no longer belong to the parent module. Most small programs need only one module at the repository root. Add another module when a part really needs to be managed or released independently.

## What does a successful build tell us?

We can make two small changes to see where the compiler’s responsibility ends.

If we write `fmt.Println(unknownValue)` without declaring `unknownValue`, the compiler reports a build error: that name does not exist in the current scope. The program has not started running.

By contrast, the complete program below can pass the build, while the validity of its index is only known at runtime:

```go
package main

import "fmt"

func main() {
    values := []int{10, 20, 30}
    fmt.Println(values[3])
}
```

The slice has three elements at indexes 0, 1, and 2. The code can pass type checking, but when it accesses index 3, the runtime detects that the index is outside the length and the program panics. Change the index to `values[2]` and it prints `30`. The type is unchanged; changing only the index changes the outcome. The compiler cannot conclude that an index obtained at runtime will always be within the slice’s bounds.

Not every runtime failure is a panic. Reading a file can fail because it does not exist or the process lacks permission. The `os.ReadFile` function returns data and an `error`; the caller must check the error before using the data:

```go
data, err := os.ReadFile("config.json")
if err != nil {
    return fmt.Errorf("read config: %w", err)
}
// Process data only after confirming there was no error.
_ = data
```

This is a fragment inside a function that returns `error` and needs imports for `os` and `fmt`. `os.ReadFile` returns data and an error; `fmt.Errorf` with `%w` adds context while keeping the original error in the error chain for the caller to inspect. Returning an error by itself does not panic the program; the caller receives the failure and decides whether to return it, handle it, or stop deliberately. [Functions](/en/notes/go/functions/) explains multiple return values; [Error handling](/en/notes/go/errors/) develops how to classify and propagate errors.

So a successful `go build` means the code passed the compilation and linking checks that apply to the selected package. It does not prove that expenses use the right unit, that a configuration file exists, that an API responds correctly, or that every goroutine terminates. A build is useful evidence about one class of problems, not a certificate for the program’s entire behavior.

## The runtime supports an executing program

The term “runtime” can mean the support code a program needs while it runs; here, it does not mean a virtual machine such as the JVM. With the standard Go toolchain, an executable includes runtime support for capabilities such as goroutine management, stacks, and garbage collection. The program still runs on the operating system; the runtime does not replace the OS with a separate virtual machine.

That does not mean every Go executable is completely independent of its environment. Using cgo or some build options can require system libraries. If a program must be distributed across different environments, check the target platforms and build configuration rather than inferring portability just from the fact that it is written in Go.

## Use a tool to answer the right question

| Command | Question it helps answer |
| --- | --- |
| `go fmt ./...` | Has the code been formatted using the standard rules? |
| `go build ./...` | Can the selected packages be compiled? |
| `go run .` | How does the current application package run with this input? |
| `go test ./...` | Do the behaviors described by the tests still hold? |
| `go vet ./...` | Can static analysis identify suspicious code patterns? |
| `go mod tidy` | Do module requirements and checksums match the dependencies in use? |

`./...` selects eligible packages under the current directory. Formatting makes code consistent; building checks some static validity; running shows one concrete execution path; tests check the cases they describe; and `vet` finds additional patterns worth examining. No single command proves that a program is correct for every input and environment.

## Use a REPL to learn quickly, then move to a local environment

A **REPL** is a loop that reads a piece of code, parses it, compiles or interprets it as appropriate, executes it, prints the result, and waits for the next input. The fast feedback makes it useful for trying syntax, a small function, or a new language feature. An online REPL puts that loop in a browser, so we can begin with a browser and internet connection before installing a toolchain; it works well for short examples and shareable snippets that someone else can run.

A REPL is not a full development environment. As code grows, an online service may make it difficult to organize directories, choose file names, import external packages, or run tests the way a real project does. Some services limit stored data or the amount of code. Code uploaded there is stored on the provider’s servers; a free tier may require a public project. Do not enter secrets, customer data, or proprietary code without understanding access and privacy controls. A browser can also fail before recent edits are saved. Keep source code in a version-controlled repository with an appropriate backup.

Appendix A of *Learning Test-Driven Development* shows tools in the context of mid-2021. Repl.it then had a free tier for trying several languages; the book’s Go example leaves the pre-created `main.go` file alone, names tests with the `_test.go` suffix, and runs <code>go test -v &lt;name_of_test_file&gt;.go</code> from the shell rather than the Run button. The JavaScript and Python examples respectively run <code>node &lt;name_of_test_file&gt;.js</code> and <code>python &lt;name_of_test_file&gt;.py</code>. LeetCode Playground is presented for exercises, contests, and discussions; the book says its free tier then limited users to 10 playgrounds and its paid tier added debugging and autocomplete. CoderPad emphasizes pair or mob programming and interviews. The book describes LeetCode and CoderPad as awkward for importing Go packages outside the standard library, and says Go tests or Python <code>unittest</code> are less straightforward there than in a local project. The Go Playground is used for permalinks, multiple files, unit tests, and imports from public repositories. The figures show Go/Python test output and deliberately break some JavaScript tests so readers can see how a failing test is reported in each interface. Features, limits, quotas, paid tiers, and workflows change over time; the book’s observations and commands are a historical snapshot, not current operating instructions. The appendix also points to Joël Franusic’s list of online REPLs and encourages readers to share what they try; it is a directory for exploration, not a claim that the author tested every service. The author says the appendix gives only an overview because detailed installation instructions can become stale quickly; use newer instructions if they exist.

It is reasonable to start a small example in an online REPL, but not to keep an entire large project there. When we need multiple files, external packages, repeatable tests, privacy, or reliable storage, move the code into a repository and a local environment. An IDE does not replace a runtime: each language still needs its runtime or toolchain installed, and the IDE must be configured to use it. The book recommends choosing one IDE and learning it well, including its keyboard shortcuts, rather than knowing several only superficially. Its product list is also a mid-2021 snapshot: the author chose VS Code for multi-language support, its community extension ecosystem, availability on Windows/macOS/Unix, and its MIT license; he also cites surveys of its popularity. The appendix says IntelliJ IDEA Ultimate supported Go, JavaScript, and Python; Community Edition supported several languages but did not include Go/JavaScript out of the box; PyCharm Community targeted Python; and GoLand was then a commercial product. The appendix also names Eclipse, an open-source IDE that runs on a JDK, with the book-era GoClipse, Enide, and PyDev plugins for Go, JavaScript, and Python. Claims about licenses, editions, language support, and popularity are tied to publication time; check current official product documentation before choosing, rather than treating the book’s comparison as current advice.

## Check your understanding

**1.** We add a `report/` directory with a `report.go` file but do not add a `go.mod`. Is this a new package or a new module?

**2.** `go build .` succeeds, but the program panics when it accesses `values[3]`. Do those two results contradict each other?

**Explanation:** If `report.go` declares a valid package, `report/` defines a child package. It remains part of the nearest module with a `go.mod`, which is the root module here. To start a separate module, we would add a `go.mod` inside `report/`; that also creates a boundary with the parent module. A successful build and a panic do not contradict each other: the compiler can check the type of `values`, while the index is checked at runtime against a slice whose length is three.

## Read next

Continue with [variables and types](/en/notes/go/variables/), then control flow and functions. Once we know how values move through a program, we can study pointers, slices, maps, structs, methods, and interfaces. Goroutines, channels, contexts, and memory management come later, when we have enough foundation to follow their state and lifetimes.

## References

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 1, book pages 1–6 (PDF 21–26).
- Robert C. Martin, *Clean Code: A Handbook of Agile Software Craftsmanship* (2008), the reading-versus-writing observation cited in chapter 1 (PDF p.25).
- J. S. Moser, H. S. Schroder et al., “Mind Your Errors: Evidence for a Neural Mechanism Linking Growth Mindset to Adaptive Posterior Adjustments,” *Psychological Science* 22(12), 1484–1489 (2011), and Janet Metcalfe, “Learning from Errors,” *Annual Review of Psychology* 68, 465–489 (2017), as cited in chapter 1 (PDF p.24).
- Synopsys, 2020 report on the cost of poor software quality in the United States, as cited in chapter 1 (PDF p.24); the note treats its figure as a historical estimate.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, “Preface” and “About this Book,” PDF pp.14–16: example sources, intended readers, language/standard-library scope, and context-specific solutions.
- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Appendix A “Development Environment Setup,” PDF pp.249–256: the REPL loop, online-service limits, book-era tool examples, and why a local environment becomes useful as a project grows.
- Saleem Siddiqui, *Learning Test-Driven Development*, Appendix A, PDF pp.257–258, on installing a toolchain separately from an IDE; Appendix B, Go section, PDF pp.259–260, on design priorities and the Go 1.17 feature snapshot.
- [Go 1.18 Release Notes](https://go.dev/doc/go1.18) — the release that added type parameters (generics), distinguishing Appendix B’s historical statement from modern Go.
- [Go Language Specification](https://go.dev/ref/spec) — packages, program initialization, and the `main` entry point.
- [Go Modules Reference](https://go.dev/ref/mod) — modules, package paths, and module boundaries.
- [Organizing a Go module](https://go.dev/doc/modules/layout) — packages and commands within a module.
- [Go FAQ: Does Go have a runtime?](https://go.dev/doc/faq#Does_Go_have_a_runtime) — Go’s runtime and why it is not a virtual machine.
- [Compile and install the application](https://go.dev/doc/tutorial/compile-install) — the difference between `go run`, `go build`, and `go install`.
- [os.ReadFile](https://pkg.go.dev/os#ReadFile) and [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — file-reading results and error wrapping with `%w`.
- Tengfei Tu, Xiaoyu Liu, Linhai Song, and Yiying Zhang, [Understanding Real-World Concurrency Bugs in Go](https://doi.org/10.1145/3297858.3304069), ASPLOS 2019 — the study cited as an example in the opening chapter.
