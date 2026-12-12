---
title: "Go Modules, Dependencies, and Workspaces"
category: "Go"
tags: ["golang", "modules", "dependencies", "workspaces"]
description: "Distinguish packages from modules, trace import paths, understand dependency version selection, and use workspaces while developing multiple modules together."
updated: 2026-11-15
translationKey: "go/modules-dependencies-and-workspaces"
---

A product may run as two programs: an API that serves users and a CLI that reindexes data. Both need to look up the same catalog. If we copy the catalog logic into both programs, every rule change has to be made twice. We want one package for the shared behavior while keeping two separate entry points.

In Go, the answer starts by distinguishing a **file**, a **package**, a **module**, and a **workspace**. They are related, but they are not four names for the same thing. Once their boundaries are clear, we can read import paths, know which packages may use each other, understand where dependencies come from, and reason about whether a build can be repeated.

This note uses one module with two executables. The commands and code are examples for reasoning; they have not been run. The `go.mod` version line illustrates Go 1.27. If you use another Go release, state the version the project actually supports.

## Four boundaries in one project

A **Go file** contains declarations. Go files in the same directory, with the same package name and build conditions, are compiled as one package. Splitting a large file into `catalog.go` and `search.go` in that directory does not create two packages.

A **package** is a unit of code that a program imports and uses. In ordinary layouts, one directory is one package; its Go files declare the same name after the `package` keyword. The package name inside the code does not have to match the directory name, although similar names are usually easier to read.

A **module** is identified by a module path and managed through a `go.mod` file. The directory containing `go.mod` is the module root. A package in a subdirectory gets an import path formed from the module path plus that directory's relative path.

A **workspace** is a development environment that can include several local modules as main modules for Go commands. It does not turn them into one larger module, and it does not publish or release them.

| Concept | Question it answers | Common sign |
| --- | --- | --- |
| File | Which declarations are in this file? | `catalog.go` |
| Package | Which code is compiled and imported together? | The `internal/catalog/` directory |
| Module | What is the root and import-path prefix for this group of packages? | `go.mod` |
| Workspace | Which local modules participate in this command? | `go.work` |

When you see `go test ./...`, the `./...` pattern means packages below the current directory within the module or workspace scope Go is using. It does not mean Go traverses every nested module as if it were an ordinary child package.

## Put the API and CLI in one module

Suppose the repository is called `shop` and its module path is `example.com/acme/shop`. Both the API and CLI need the same catalog lookup rules:

```text
shop/
├── go.mod
├── internal/
│   └── catalog/
│       ├── catalog.go
│       └── catalog_test.go
└── cmd/
    ├── api/
    │   └── main.go
    └── reindex/
        └── main.go
```

Here, `go.mod` is in `shop/`, so `shop/` is the module root. `internal/catalog` is a package whose import path is `example.com/acme/shop/internal/catalog`. The two directories under `cmd` are separate `main` packages, usually built into separate executables.

```go
// internal/catalog/catalog.go
package catalog

type Item struct {
	id   string
	name string
}

func NewItem(id, name string) Item {
	return Item{id: id, name: name}
}

func (item Item) Name() string {
	return item.name
}

func Find(items []Item, id string) (Item, bool) {
    for _, item := range items {
		if item.id == id {
            return item, true
        }
    }
    return Item{}, false
}
```

```go
// cmd/api/main.go
package main

import (
    "fmt"

    "example.com/acme/shop/internal/catalog"
)

func main() {
	items := []catalog.Item{catalog.NewItem("A1", "Tea")}
	item, ok := catalog.Find(items, "A1")
	fmt.Println(item.Name(), ok) // Tea true
}
```

The CLI imports the same package through the same path. Each program has its own `main`, but there is only one copy of the lookup rule. `cmd` is a common Go organization convention; the directory name itself has no special compiler behavior. A directory becomes an executable because it contains a suitable `main` package and `main` function.

## Where does an import path come from?

The beginning of `go.mod` declares the module's identity:

```go
module example.com/acme/shop

go 1.27
```

For a package at the module root, the import path is `example.com/acme/shop`. For a package in `internal/catalog`, Go joins the module path and the relative directory: `example.com/acme/shop/internal/catalog`. The name `package catalog` is used inside code; the import path locates the package in a program. They are related but answer different questions.

The repository's local path, such as `/Users/mai/code/shop`, does not determine its import path. We can clone the repository elsewhere and keep the same import paths in source. A module path should be stable because other packages use it as an address to import, and other modules use it in `go.mod` to require a dependency.

If we move a package from `internal/catalog` to `catalog`, its import path changes from `example.com/acme/shop/internal/catalog` to `example.com/acme/shop/catalog`. That is a path change visible to callers outside the package. Moving a directory can therefore be an API change even when none of the functions change.

## A package is also an access boundary

In Go, names that begin with an uppercase letter are exported from a package; lowercase names are available only inside it. Once `catalog` is a separate package, callers can use `catalog.Find` and `catalog.Item`, but cannot access unexported fields or functions.

This is one form of encapsulation: the package decides what callers can know. In the example, `cmd/api` cannot read `item.name` because the field is unexported. It calls `item.Name()` to obtain the name and `catalog.NewItem` to create an `Item` through the public API without writing its private fields. `NewItem` is not special constructor syntax; it is a public function supplied by the package. If code used to live in the same `main` package, moving it to `catalog` may make direct access invalid. We then decide what data callers can read, what operations they can request, and which invariants the package must preserve.

### Follow the moment `stocks` becomes its own package

Chapter 5 of *Learning Test-Driven Development* makes this boundary concrete through a refactor. Initially, `Money`, `Portfolio`, and their tests all belong to package `main`; files in that package can refer to the types directly, so the test does not import either production type. When the two production files move into a `stocks` subdirectory, the book changes their declaration to `package stocks`. The test, which remains in an outside package, must import the fully qualified path `tdd/stocks`; it can use the alias `s` to write `s.Money`.

At this first step, the book runs tests with `go test .`. Do not confuse the package name `main` with the `main()` function: running an application with `go run .` needs a `func main()` entry point, while `go test` builds a separate test binary and does not need the application entry point. The official [`go test` and `go run` documentation](https://pkg.go.dev/cmd/go) describes the two commands.

Figure 5-3 closes the graph after the move: `money_test.go` imports both `stocks` and the `testing` library; inside `stocks`, `Portfolio` uses `Money` directly because both types still belong to the same package. The new boundary makes the test-to-production edge visible without creating a reverse dependency from production to tests.

The compile errors after the move reveal which part of the API the test had depended on. Before the boundary, the test could create a `Money` with a struct literal and assign `amount` and `currency` directly. After the move, those lowercase fields are inaccessible from outside the package. The book responds with an exported `NewMoney(amount, currency)` function defined inside the package that owns `Money`; it can still assign the private fields. A caller receives an initialized value without direct permission to change those fields. `tdd/stocks` is the book’s example module path; in a real project, take the import-path prefix from that project’s `go.mod`.

Hiding fields does not prevent callers from comparing two struct values with `==`: for a comparable struct, Go still compares the corresponding fields even when they are unexported. But a struct containing a slice, map, or function is not comparable, so that comparison does not compile. Field access and value comparison are different questions; an API should still direct callers toward meaningful behavior instead of making them depend on representation details.

Two test styles provide different viewpoints. A `catalog_test.go` file that declares `package catalog` can inspect package internals. If it declares `package catalog_test`, the test must import `catalog` and use only its public API, much like an external caller. Choose the latter when the goal is to check the contract other packages actually see.

### Python calls each file a module; Go calls the package group a module

In Chapter 7, the book places `money.py`, `portfolio.py`, and `test_money.py` in one directory. In that Python example, each source file is a module: the test imports `Money` and `Portfolio`, while `portfolio.py` imports `Money`. After moving the files, a `NameError` reveals which import is missing; fixing the test exposes a second missing import inside `portfolio.py`. Figure 7-1 makes the dependency edges visible after the split.

The word “module” has a different boundary in Go. A Go module starts at `go.mod` and can contain many packages; `.go` files in the same directory/package can refer to declarations without importing one another. The transferable lesson is to make dependencies and their direction easy to see. Do not copy the three Python files as three Go packages or modules; `money.go` and `portfolio.go` can belong to one package when that is the right boundary.

## `internal` limits who may import a package

The name `internal` has special meaning to Go. A package under an `internal` directory can be imported only from directory trees beneath the parent directory of that `internal` directory.

For `example.com/acme/shop/internal/catalog`, packages in the `shop` module such as `cmd/api` and `cmd/reindex` may import it. Another module, such as `example.com/acme/report`, cannot import that package merely because it knows the path. The compiler rejects the import.

This rule expresses intent: the package is an implementation detail of the `shop` source tree, not an API for every module. It is not a security boundary. Users can still read the source or run the program; `internal` is an import rule enforced by the compiler.

If another module needs a library, put the package at a public location and deliberately maintain its API. Do not move code out of `internal` just to silence a compiler error before deciding who owns the package, who is supported in using it, and whether future changes must remain compatible.

## One module usually contains many packages

Adding a directory does not create a module. If that directory has no `go.mod`, its package belongs to the nearest module root above it. A single module can therefore contain `cmd/api`, `cmd/reindex`, `internal/catalog`, `internal/storage`, and many other packages.

Splitting a package is useful when it clarifies responsibility, API, or dependency direction. Splitting a module creates a different boundary: the module gets its own path, versions, `go.mod`, dependency graph, and release process. These two decisions should not be conflated.

In our repository, the API and CLI are released together and change with the catalog rules. One module is enough. Consider a separate module when a library needs independent versions and releases, belongs to another team, follows its own compatibility schedule, or is consumed from several repositories. In return, we must manage versions, tags, API compatibility, and dependencies between modules.

A nested `go.mod` creates a new module. Module commands in the parent do not treat the nested module as one of the parent's packages; the nested module needs to be managed and released separately. If all we want is another file or package in a subdirectory, do not add another `go.mod`.

## Module paths and compatibility versions

Go modules use Semantic Versioning (`vMAJOR.MINOR.PATCH`). A patch usually fixes a compatible bug, a minor release may add compatible functionality, and a new major version signals that callers may need code changes when upgrading. The exact classification still depends on the API contract and project policy.

For major versions 0 and 1, a module path usually has no major suffix. Starting with v2, the major suffix becomes part of the module path and import path, for example:

```text
example.com/acme/pricing       version v1.8.2
example.com/acme/pricing/v2    version v2.3.0
```

Callers use the matching path:

```go
import pricing "example.com/acme/pricing/v2"
```

If v2 is incompatible with v1, the package at `/v2` can coexist with the package at the old path. Go treats them as different packages, so a program can migrate its callers over time. Changing the module path is part of the migration; adding a `v2.0.0` tag without following the path rule does not create a valid v2 module under semantic import versioning.

Do not confuse module version `v2.3.0` with the `go 1.27` directive. The first identifies a library release and API compatibility. The `go` line states a minimum Go language/toolchain version and affects how Go interprets the module graph. They serve different purposes.

## `require` states a minimum; Go selects a build list

Suppose the main `shop` module uses `catalog-lib` directly. Another module in the graph also depends on `catalog-lib`:

```text
shop go.mod:         catalog-lib v1.4.0, reporting-lib v1.2.0
reporting-lib go.mod: catalog-lib v1.7.0
```

In Go module version selection, each `require` directive states a minimum version. The module graph selects the highest version required for the same module path, so the build list contains `catalog-lib v1.7.0`. This is **Minimal Version Selection** (MVS): “minimal” means Go selects the minimum version that satisfies all declared requirements, not the newest version available on a server.

MVS does not scan for the newest release and upgrade every dependency automatically. If we want an upgrade, a developer requests a newer version and inspects the graph changes and relevant checks. Go does not save the build list in a separate lockfile; the Go command computes it from the module graph. We can inspect the result with:

```sh
go list -m all
```

This displays the current module build list. If two dependencies require different minimum versions, inspect the result instead of assuming each `require` line is always the final version used by the build.

## `go.mod`, `go.sum`, and content verification

`go.mod` declares the module path, Go version, and important requirements or replacements. Go uses it to build the module graph and select versions. A shortened example:

```go
module example.com/acme/shop

go 1.27

require example.com/acme/catalog-lib v1.7.0
```

`go.sum` stores checksums that let Go verify whether downloaded module content matches previously authenticated content. For public modules, Go can consult the checksum database when a needed hash is missing. Private modules are commonly excluded from the public checksum database through `GOPRIVATE` or `GONOSUMDB`, so the trust process for private source needs separate attention. The file can contain checksums for several modules or versions that the graph needs to verify; it is not the sole list of modules selected for a build, and it does not pin the compiler, operating system, or entire build environment.

For an application, teams commonly commit both `go.mod` and `go.sum` so other developers and CI use the same dependency declarations and can verify downloaded content. The graph and MVS choose versions; checksums detect mismatched content rather than make the version decision.

Several commands help make module state visible:

```sh
go mod tidy       # synchronize requirements and sums with packages and tests in use
go list -m all    # show the resolved build list
go mod verify     # verify module content in the module cache
```

`go mod tidy` can add or remove requirements and checksums after considering imports, tests, build tags, and relevant Go versions. Review the diff before committing; it may reflect a newly imported package or a dependency that is no longer used. `go mod verify` checks downloaded module content in the cache against its checksums; it does not replace reviewing dependency changes or running application checks.

## `replace` and local code versus a published dependency

While developing a module and an application together, we can temporarily replace a module path with a local directory:

```go
require example.com/acme/catalog-lib v1.7.0

replace example.com/acme/catalog-lib => ../catalog-lib
```

`require` still declares the dependency and version in the graph; `replace` only redirects resolution to local source in the main module. A `replace` directive by itself does not add a dependency to the graph. Replacements in a dependency's `go.mod` are ignored by consumers; a replacement takes effect when it is in the main module or in `go.work`.

Since local source may not have a tag yet or may differ from the published version, a program built with `replace` may behave differently from one a user downloads from a registry. Before release, check that the build no longer depends on an unintended local path. When a replacement is a temporary workaround, record why it exists and when it should be removed so it does not silently become release configuration.

## A workspace joins local modules during development

Suppose we deliberately split `catalog-lib` into its own module because it is released independently. A working tree can place both modules side by side:

```text
work/
├── go.work
├── shop/
│   └── go.mod
└── catalog-lib/
    └── go.mod
```

From `work/`, we can create a workspace that refers to both modules:

```sh
go work init ./shop ./catalog-lib
```

`go.work` lists local modules that Go treats as main modules for commands run beneath that workspace. When `shop` imports `example.com/acme/catalog-lib`, Go can use source from `./catalog-lib` without waiting for a new release. This helps when changing the library and application together.

A workspace does not merge the `go.mod` files, automatically turn changes into a release, or prove that the published dependency works. If we forget that `go.work` is active, a build may succeed only because local source was selected, while users outside the workspace still cannot build.

To check the standalone view of the `shop` module, change into that module and disable the workspace for the command:

```sh
cd shop
GOWORK=off go test ./...
```

For release CI, make an explicit decision about whether the workspace is allowed. Often we want to confirm that the module builds from its `go.mod` and published dependencies, so we run with the workspace disabled or in a checkout without `go.work`. Commit `go.work` when the team deliberately shares a workspace; if it is only personal setup, keep it out of the repository so it does not change module resolution for teammates or CI.

## From a module version to a repeatable build

A repeatable build needs, at minimum, a known source revision, dependency graph, and toolchain. `go.mod` and `go.sum` make dependency selection and verification clearer, but they do not describe every factor that can affect a binary.

The `go` directive in `go.mod` sets the minimum Go version required by a module and selects some language and module rules. If present, the `toolchain` directive suggests a specific Go toolchain when the Go command chooses a toolchain automatically; the `GOTOOLCHAIN` environment variable can affect that choice. It is not a library version and does not replace controlling the CI environment. Pin or deliberately select the CI toolchain, and record the operating system, architecture, build tags, and C compiler dependencies when they affect the result.

Chapter 0 of *Learning Test-Driven Development* puts its polyglot examples under one `TDD_PROJECT_ROOT`, with `go`, `js`, and `py` directories. This layout keeps the three language projects separate but close, lets most commands work unchanged, prepares CI across all three, and matches the example repository so readers can compare code as it evolves.

Readers set `TDD_PROJECT_ROOT` to the fully qualified root path, then change into `go/` before running Go commands. To avoid setting it in every new shell, the book suggests a shell startup file: for example, `.bashrc` on many Unix-like systems and `.bash_profile` with Git Bash on Windows. The filename depends on the shell and operating system. The book assumes a Bash-like shell and leaves text-editor versus IDE choice to the reader.

The book verifies Git with `git --version`, then initializes the local repository at the root with `git init .`. The `.git` directory stores internal metadata and should not be edited by hand; the examples use the Git CLI for local commits as work progresses. Git is a version-control system, while GitHub is a hosting and collaboration service. The book postpones creating a remote repository until the CI chapter.

In this layout, the repository root can contain several language projects while the Go module root sits in `go/`. These two roots do not have to be the same directory.

The Go section uses Go 1.17, checks it with `go version`, sets `GO111MODULE=on`, and sets `GOPATH` to an empty string in the shell. From `go/`, the book runs `go mod init tdd`, creating a `go.mod` with module path `tdd` and a `go 1.17` directive. This is a teaching example from the period when package management was shifting from `GOPATH` toward modules; it does not put the module under `go/src`. Module mode has been enabled by default since Go 1.16, so new projects do not need to force `GO111MODULE=on` or clear `GOPATH`. Use the real module path and the Go version supported by the project. `GOPATH` still has roles such as the module cache and the default binary directory for tools installed with `go install`, but it is no longer a required source-project boundary.

Appendix A of *Build an Orchestrator in Go* gives another local-project example: create `$HOME/cube`, enter it, and run `go mod init cube`. The result is a `go.mod` at the module root declaring `module cube`; this command does not create `main.go` or a package. For a package in the `internal/node` subdirectory, the import path is formed as `cube/internal/node`. The short path `cube` is convenient for a local exercise, but a module intended for distribution as a dependency should use a stable repository-based path such as `github.com/acme/cube`. A module path is the import-path prefix, not the local filesystem path such as `$HOME/cube`.

The appendix says the book code was tested with Go 1.20, 1.19, and 1.16; its Linux listing uses a Go 1.21.6 archive. These are edition-specific details, not a current support matrix, while the OS-specific installation steps are setup instructions rather than module rules. The Go 1 compatibility promise says programs written to the Go 1 specification continue to compile and run under the compatibility commitment of later Go releases; it does not make every dependency, tool, or project compatible with every toolchain, especially when a project declares its own minimum version. Check the `go` directive in `go.mod`, dependency requirements, and CI before choosing a version. If Go needs to be installed or removed, follow the current official instructions for the operating system and check `GOROOT` before deleting anything.

Appendix A, pp.257–258, repeats Go 1.17 and makes clear that an IDE needs the Go toolchain installed separately, then configured for build, run, test, or debug operations. Keep the distinction between IDE and toolchain; the book’s versions and operating-system installation steps describe its publication context. The current Go installation guide is linked below.

Build results can also be affected by `replace`, `go.work`, environment variables, toolchains, platforms, build tags, and CGO. Therefore, “we committed `go.sum`” is one part of a repeatable-build process, not proof by itself that two machines will produce byte-for-byte identical binaries.

## Trace a dependency from source to build list

Let us follow the API program:

1. `cmd/api/main.go` imports `example.com/acme/shop/internal/catalog`.
2. Go finds the module root containing the package using the nearest `go.mod`; here it is `shop/go.mod`.
3. The import path matches module path `example.com/acme/shop` plus directory `internal/catalog`.
4. The `internal` rule permits the caller in `cmd/api` because both directories are under the `shop` tree.
5. If `catalog` imports an external dependency, Go reads the module graph, resolves `require` directives with MVS, and verifies needed checksums.
6. If a workspace is active and lists the matching local module, local source may be used instead of its registry version.
7. With the workspace disabled, Go returns to the declared module graph and may download the dependency from the configured module source.

Now change one condition: move the CLI to a separate `shop-cli` repository/module and let it import `example.com/acme/shop/internal/catalog`. The import is invalid because the caller is outside the permitted parent tree for `internal`. If the CLI needs that library independently, we must design a public package and release it, or keep the CLI inside the same tree/module. Adding a `replace` does not remove the `internal` rule; it changes which source is resolved, not who is permitted to import the package.

## When should we choose each approach?

| Situation | Commonly suitable choice | Cost to consider |
| --- | --- | --- |
| API and CLI ship as one product and share internal code | One module with multiple packages; `cmd` for executables and `internal` for private implementation | Keep package responsibilities clear and avoid circular dependencies |
| A library has users in several repositories and a separate release schedule | Its own module with a stable path and versions | API compatibility, tags, dependencies, and upgrade support |
| We are changing an application and library in two local modules | `go.work` during development | Ensure CI/release also checks a build that does not rely on local source |
| We need a narrow, temporary local substitution | A clearly scoped `replace` | It can hide differences from a published module; check before release |

A large module is not automatically a bad monolith; many modules are not automatically a good architecture. Set boundaries around the ownership, import contracts, and release schedule the team actually needs. Every new module is a commitment about its path, versions, and how other users upgrade.

## Check your understanding

A team has `shop`, `catalog-lib`, and `shop-cli`. Both `shop` and `shop-cli` need `catalog-lib`. The team is changing all three local repositories and wants to try them before publishing the library. Later, CI must confirm that `shop-cli` can be installed using only the published dependency. Which setup fits each stage, and what boundary cannot be solved with `replace` alone?

**Suggested answer:** During development, if the three parts are separate modules with separate release schedules, a `go.work` file can refer to all three so local changes can be tried together. For a narrow local experiment, `replace` in the main module can also point to `catalog-lib` source; remember that it redirects resolution and does not add a dependency. To check the view an external user gets, CI should disable the workspace or run in a checkout that does not use `go.work`, and remove unintended local replacements so it uses the version declared in the graph. If `catalog-lib` is under `shop`'s `internal` tree, `shop-cli` in an external module still cannot import it; expose the shared functionality through a public API or change the module boundary.

## References

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chapter 0, “Introduction and Setup,” pp. 33–40; p. 41 is the Part I divider and p. 42 is blank; Chapter 5, “Packages and Modules in Go,” pp. 95–104; Chapter 7, “Modules in Python,” physical PDF pp. 121–124, for the language-specific meaning of module; Appendix A, pp. 257–258, on the Go toolchain and IDE; Appendix B, Go section, pp. 259–260. *Build an Orchestrator in Go*, Appendix A.1–A.2, PDF pp. 420–422, on Go 1.x, Linux archive installation, and creating `go.mod`; pp. 423–427 are the index and used only for lookup. The JavaScript, Python, and appendix sections were read to establish scope, but their language-specific mechanisms are not transferred into this Go note.
- [Go Modules Reference](https://go.dev/ref/mod): module roots, package paths, module graphs, MVS, `go.mod`, `go.sum`, replacements, and workspaces.
- [Organizing a Go module](https://go.dev/doc/modules/layout): package, executable, and `internal` directory organization.
- [Go module version numbers](https://go.dev/doc/modules/version-numbers) and [Major version suffixes](https://go.dev/doc/modules/major-version): Semantic Versioning and import paths for v2 and later.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies), [Go workspaces](https://go.dev/doc/tutorial/workspaces), and [Go toolchains](https://go.dev/doc/toolchain): module commands, workspaces, and toolchain selection.
- [Download and install Go](https://go.dev/doc/install): installation instructions by operating system and version verification with `go version`.
- [Managing Go installations](https://go.dev/doc/manage-install): managing multiple Go toolchains and uninstalling Go.
- [Go 1 and the Future of Go Programs](https://go.dev/doc/go1compat): scope of the Go 1 compatibility promise.
- [Go 1.16 release notes](https://go.dev/doc/go1.16): module mode as the default.
