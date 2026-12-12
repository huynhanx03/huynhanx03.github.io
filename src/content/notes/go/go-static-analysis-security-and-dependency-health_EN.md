---
title: "Static Analysis, the Race Detector, and Dependency Health"
category: "Go"
tags: ["golang", "static-analysis", "security", "dependencies", "race-detector"]
description: "Choose the right tool to find problems, interpret each result within its scope, and manage dependencies from evidence instead of treating one clean scan as proof of safety."
updated: 2026-11-27
translationKey: "go/go-static-analysis-security-and-dependency-health"
---

A Go service is about to ship. A log message has a formatting mistake, one concurrent path sometimes reads the wrong cache value, and a parser library in the dependency tree has a new security advisory. The three issues appear in one review, but no single tool can find all of them: <code>go vet</code> inspects program structure, the race detector observes executions, and <code>govulncheck</code> compares code and build information with a database of known vulnerabilities.

To use these tools well, we need to know what each result says, what it leaves unanswered, and who owns the next step. A warning does not automatically prove that the system is exploitable; a clean run does not prove that every schedule, configuration, or call path is safe.

The [behavior and boundary testing](/en/notes/go/testing-behavior-boundaries-and-top-down/) note explains how to choose behavior a test should protect. [Concurrency and data races](/en/notes/fundamentals/concurrency_race/) goes deeper into happens-before. [Go modules and dependencies](/en/notes/go/modules-dependencies-and-workspaces/) explains how Go selects versions. This note connects those foundations into a workflow for analysis, security review, and dependency care.

## 1. First ask what each tool observes

A report only has meaning within the scope the tool observed. <code>go vet</code> does not execute every path; the race detector does not reason about every possible schedule; a vulnerability scanner does not know the team’s threat model; and <code>go mod verify</code> does not check whether a dependency has a vulnerability.

| Tool or evidence | Main observation | Cannot conclude on its own |
| --- | --- | --- |
| <code>gofmt</code> | Is Go syntax formatted consistently? | Is the logic correct or safe? |
| <code>go vet</code> | Are there suspicious constructs under the enabled analyzers? | Does the program contain no bugs? |
| Race detector | Did a data race occur in the instrumented executions? | Are there no races on unexecuted paths? |
| <code>govulncheck</code> | Does a known vulnerability relate to symbols or packages in the build being scanned? | Does the dependency have no unpublished or unrecorded vulnerability? |
| Module commands | Which versions and import graph form the build; has the cache changed since download? | Is dependency code trustworthy, safe, or appropriate for the product? |
| Review and threat model | Data paths, privileges, and the impact if something goes wrong | Can they replace technical analysis or runtime evidence? |

Choose checks based on the question, then read the results in the context of the Go version, build tags, entry point, and workload. Do not collapse everything into the label “lint passed.”

## 2. A formatter, an analyzer, and a test do different work

<code>gofmt</code> turns Go syntax into a consistent presentation. This reduces formatting debates and keeps diffs focused on logic changes. It does not verify logic. A function that returns the wrong order can still be perfectly formatted.

A static analyzer reads code without executing every request. <code>go vet</code> runs a set of analyzers maintained with the toolchain; analyzers look for constructs likely to be mistakes, such as a mismatch between a format string and its arguments. An analyzer can miss issues, and its heuristics may sometimes report something a person needs to verify.

A test executes concrete scenarios and compares outcomes with a contract. A test can find a bug an analyzer does not understand, but only if the scenario is written and run. The race detector instruments a test or program execution; it adds evidence about synchronization but does not replace the test’s assertions.

External analyzers can broaden the scope, but their rule sets, Go-version support, and configuration change. Pin the tool version in the team’s workflow, review the diff when upgrading it, and handle each finding according to the analyzer that produced it. Do not copy an installation command or rule list from an old book before checking that the tool is maintained and fits the project’s Go version.

## 3. <code>go vet</code> finds suspicious constructs; it does not certify a program

<code>go vet ./...</code> asks Go to analyze the packages matched by the pattern. It checks source and type information with the enabled analyzers. For example, if logging calls <code>fmt.Printf("order=%d", orderID)</code> while <code>orderID</code> is a string, the format analyzer may flag the mismatch before a real request runs.

Read the result as a reasoned suggestion. Open the location, understand the values and types involved, and determine whether it is a bug, unclear code, or a case the analyzer does not understand. Do not fix it by disabling the analyzer, adding a broad suppression, or coercing a value just to silence the warning before identifying the contract that must hold.

<code>go vet</code> does not simulate inputs, the scheduler, networks, or access permissions. It cannot know that an endpoint exposes data merely because its route is syntactically valid. An exit code of zero means the invocation completed without reporting a problem within the current analyzer scope; it does not mean every issue in the code has been ruled out.

When using staticcheck or another external analyzer, identify the exact analyzers that run and why the team enables them. Each tool has a different purpose, coverage, cost, and chance of false reports. Combining tools may improve signal, but a long list does not mean stronger evidence if no one maintains the rules or handles the findings.

### Choose a small set of checks with clear owners

Mistake #16 in *100 Go Mistakes* names examples with different lifecycles: `go vet` and the `shadow` analyzer for variables that hide outer names; `errcheck` for ignored errors; `gocyclo` for branch complexity; and `goconst` for repeated strings. These tools do not answer the same question. `go vet` runs the standard analyzers selected by the Go command/toolchain, while third-party analyzers must be installed and enabled through configuration. In particular, do not assume that `go vet` always runs the `shadow` analyzer; if the team wants that check, add the relevant analyzer explicitly to the workflow and review its reports against real code.

`gofmt` standardizes syntax; `goimports` adds/removes imports and formats code, but it is a command in `golang.org/x/tools`, not a built-in `go` command. `golangci-lint` can run multiple analyzers and formatters in one workflow. It consolidates commands and configuration; it does not turn the rules into a quality score. The list in a book published in 2022 is a snapshot of that ecosystem: before choosing a linter, check that it is maintained, supports the project’s Go version, and reports issues the team is prepared to handle.

A useful configuration often starts with a few errors that have clear consequences in the project—such as format mismatches, unchecked errors, or APIs that are easy to misuse—and runs the same tool version and configuration in CI. A pre-commit step can provide faster feedback when it helps, but CI is the repeatable check for every branch. Give a person or team responsibility for reviewing configuration, upgrading versions, and deciding on exceptions; otherwise, a linter can become noise or be disabled after a stream of findings nobody handles.

## 4. The race detector is a dynamic measurement

A data race occurs when two goroutines access the same variable concurrently, at least one access is a write, and the operations are not ordered by an appropriate synchronization mechanism. A mutex, channel, or atomic can establish synchronization, but the right mechanism depends on the invariant to protect. The [data race and race condition](/en/notes/fundamentals/concurrency_race/) note distinguishes this memory-access problem from a business-logic error caused by event ordering.

In Go, we can instrument eligible commands with the <code>-race</code> flag. The following commands illustrate checks that could be part of CI; they were not run for this note:

~~~sh
go vet ./...
go test -race ./...
~~~

The race detector reports conflicts it observes while the program actually runs. If a test never calls the cache-refresh branch, a race on that branch may not appear. A representative staging or integration workload can exercise more paths, but still does not cover every schedule.

A report usually includes the stacks of the two conflicting accesses and where the goroutines were created. Reconstruct the relationship: which goroutine owns the state, which write must be coordinated with which read, and what synchronization can establish the needed happens-before relation. Fix the ownership or synchronization boundary; do not add a mutex around the entire system merely to make the report disappear.

Instrumentation has a cost. Current Go documentation says memory use for a typical program may increase by roughly 5–10 times and execution time by roughly 2–20 times, but actual overhead depends on the program. This is a debugging mode, not a normal performance measurement. Check the toolchain’s OS/architecture support; the <code>race</code> build tag can also exclude some files or tests from an instrumented run.

## 5. A clean run only speaks about paths that ran

Suppose a package passes <code>go test -race</code>. We know that the schedules generated by those tests did not produce a race the detector reported. We do not know whether a cron job at midnight, a new feature configuration, a rare request, or a concurrent retry will behave the same way.

Increase observability with purpose:

1. List paths that share state: refresh, shutdown, retry, cache miss, and error handling.
2. Write tests where several goroutines touch the important invariant.
3. Run with data, concurrency, and build tags close to the deployment environment.
4. Read both the report and the scope of scenarios that actually ran.
5. If the configuration or architecture changes, run the detector again in the new configuration.

High coverage does not prove freedom from races; coverage describes the portion of code executed according to a particular measurement. The race detector also does not find every deadlock, starvation, business-logic error when valid requests compete for resources, or false sharing. For each tool, name the question it answers before interpreting its result.

## 6. A known vulnerability must be connected to running code

An advisory says that a specific product, version, or API has a weakness under certain conditions. It does not tell us whether our application calls that API, receives input that can trigger the condition, or exposes the component at a boundary an attacker can reach.

<code>govulncheck</code> uses the Go vulnerability database together with source or binary-symbol analysis to narrow findings to code that may affect the application. In source mode, a report can include a call path from one of our packages to the affected function. This is useful evidence about reachability; it does not replace a threat model, configuration checks, or impact assessment.

A dependency can be present in the module graph while the vulnerable function is not on the call path of the executable being examined. That reduces its likelihood of affecting that particular build, but it does not remove the advisory, guarantee that other binaries are safe, or make the dependency disappear from the product. We need to know which entry point, build tags, test files, Go version, and binary the scanner examined.

## 7. Follow one release through three checks

Suppose the release has a format mismatch in a log, a cache read while another goroutine refreshes it, and an advisory for <code>DecodeArchiveInput</code> in the <code>example.org/markup</code> dependency tree. The service has two entry points: the catalog API uses <code>ParseRecord</code>; an old import tool is the only caller of <code>DecodeArchiveInput</code>. We run three checks on the intended packages and builds:

~~~sh
go vet ./...
go test -race ./...
govulncheck ./cmd/catalog
govulncheck ./cmd/importer
go list -m all
go mod why -m example.org/markup
~~~

<code>go vet</code> may flag the format mismatch. The race detector can find a cache conflict only if the instrumented run actually calls the reader and writer concurrently; a run whose tests only read the cache cannot rule out a refresh race. The source scan for catalog may show no call path to the affected function; a scan of importer may identify one if its build configuration and call graph actually reach <code>DecodeArchiveInput</code>. <code>go list -m all</code> shows the version in the build list; <code>go mod why -m</code> helps trace which package path brought the module into the dependency graph. These outputs are assumed to illustrate reasoning; the commands were not run.

The team still needs to open the advisory and confirm affected versions, function, preconditions, input source, build tags, entry point, and whether production configuration can call it. If the import endpoint is currently disabled but can be enabled through configuration, that code path has not disappeared from organizational risk. The importer owner should choose whether to upgrade, replace the API, disable the feature, or apply a mitigation with an expiration date. Meanwhile, the maintainer fixes the format mismatch and the cache owner fixes the synchronization boundary; each finding has a different owner and different evidence.

## 8. Static and dynamic analysis have different limits

A static call graph has to estimate some indirect calls. Function pointers and interface dispatch may be analyzed conservatively, which can sometimes create extra reports or inaccurate call stacks. <code>reflect</code> can call code that source analysis cannot see; <code>unsafe</code> can make conclusions incomplete. Build tags, test files, Go flags, and different binaries also change which code must be considered.

When scanning a binary, the scanner relies on symbol information; a binary without suitable information may lead to broader results. A binary report also lacks the detailed call stack available from source analysis. So “no finding” means the current database and scan method did not report a vulnerability within that build’s scope; it does not certify the dependency tree as safe.

One detail can make CI behave incorrectly: when emitting JSON/SARIF/OpenVEX, some output formats make <code>govulncheck</code> exit successfully regardless of whether findings exist. A pipeline using structured output must parse findings and apply its own policy rather than relying only on the exit status. Lookup requests contain module paths for vulnerabilities already in the database; they do not send source code or other properties of the program. The service still receives ordinary HTTP information such as the request time, IP address, and full URL; its privacy policy says identifiable data such as IP addresses is not stored for more than 30 days. Include this request path and metadata in a privacy assessment for sensitive scan environments.

## 9. Read the module graph, not just names in <code>go.mod</code>

In a Go module, <code>go.mod</code> describes requirements and directives that affect the build list. Go selects versions using Minimal Version Selection; a module version can be higher than a direct <code>require</code> line because another dependency requires it. <code>go list -m all</code> helps show the versions actually selected; <code>go mod graph</code> and <code>go mod why -m</code> answer different questions about dependency edges and import paths.

<code>go.sum</code> stores checksums for module content and <code>go.mod</code> files that module-aware Go commands have verified. When a new checksum is needed, Go usually checks it against the checksum database; module-aware commands also compare <code>go.sum</code> entries with verified values for downloaded modules. But <code>go mod verify</code> answers a narrower question: has content in the module cache changed since download? It hashes the zip files and extracted directories and compares them with hashes recorded in the cache at download time. This command does not use <code>go.sum</code> to verify module content, does not download modules missing from the cache, and does not assess whether a dependency has vulnerabilities. Checksums, cache integrity, and vulnerability scanning are three different kinds of evidence.

<code>go mod tidy</code> synchronizes <code>go.mod</code> and <code>go.sum</code> with the packages used in the module, including missing or no-longer-needed dependencies. The command can change files. Review the diff, understand each added or removed line, and rerun appropriate checks before accepting the changes. If the project uses <code>replace</code>, workspaces, tool dependencies, or build tags, record which builds they affect.

## 10. Upgrade with intent

When a new version or advisory appears:

1. Identify the module, selected version, and source path that brought it into the graph.
2. Read the advisory: affected versions, symbol or package, triggering conditions, and fixed version.
3. Run <code>govulncheck</code> on the correct source packages or binary; compare its call path with build tags and runtime configuration.
4. Assess risk using whether input can reach the code, process permissions, readable or writable data, and user impact.
5. Find a fixed version or mitigation. Check compatibility changes, API behavior, and transitive dependencies.
6. After upgrading, review <code>go.mod</code> and <code>go.sum</code>, run analyzers and race-aware tests, and exercise behaviors the change could affect.
7. Record the owner, decision, evidence, review date, and conditions for closing the finding.

Do not upgrade every dependency to <code>latest</code> in one change that is hard to trace. But do not use “the path did not run in tests” to keep a vulnerability indefinitely. Deferral needs an owner and a reason; prioritization balances likelihood of impact, severity, exposure, and remediation cost.

## 11. A warning needs an owner

A tool result becomes an improvement only when someone classifies it and acts. For <code>go vet</code>, the package maintainer confirms a bug or exception. For a race report, the state owner identifies the invariant and synchronization. For an advisory, the security owner and maintainer turn the finding into an upgrade, mitigation, time-bounded risk acceptance, or evidence that the specific build is unaffected.

Avoid two extremes: blocking on every warning without regard to severity, or ignoring all warnings because one report was wrong before. A team can define severity gates and exception handling, but each exception needs a concrete reason, scope, review date, and owner. The scanner cannot provide that decision.

## 12. Change one condition and check whether the conclusion changes

Return to the parser library. In the current catalog build, the source scan finds no call path to <code>DecodeArchiveInput</code>; the importer remains a separate executable with an assigned maintainer. The team confirms the import feature is absent from the catalog binary, scans the importer separately, and verifies that the advisory does not affect the catalog functions in use. The finding may be classified as not reachable in this catalog build, but the dependency remains tracked for upgrade and the importer binary still needs its own decision.

**Changed condition:** a new configuration links the importer into the service binary and allows customers to upload files. Now <code>DecodeArchiveInput</code> lies on a call path from an entry point that accepts untrusted input. The earlier conclusion no longer applies. Its owner must block rollout, upgrade the library, or disable the import path until the precondition is addressed, then scan and verify the exact binary and configuration again.

The example shows that “not affected” always has a scope. That scope includes version, binary, build tags, entry point, input, and time of assessment; changing an important condition requires another review.

## 13. Check your understanding

A scanner reports an advisory for a dependency but finds no call path from the executable being released to the affected function. Should we dismiss the finding immediately?

**No.** First confirm that the scanner checked the correct source or binary, Go version, build tags, entry point, and any relevant test files. Read the advisory to identify the function and triggering conditions; check for reflection, interface dispatch, <code>unsafe</code>, plugins, or configuration that may open another path. If you confirm the code is unreachable in the current binary, record the evidence and owner while continuing to track the dependency, other configurations, and the fixed version. If the call path or input can change, upgrade or mitigate before release.

## 14. Sources and scope

- *100 Go Mistakes and How to Avoid Them*, Chapter 2, #16 “Not using linters,” PDF pp.73–75. The durable idea is to select suitable analyzers and run them consistently; tool names, rule sets, installation commands, and support claims from the 2022 edition must be checked against the current toolchain.
- [cmd/vet](https://pkg.go.dev/cmd/vet) — analyzers, heuristics, package selection, and the limits of <code>go vet</code>.
- [shadow analyzer](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/shadow) — an additional analyzer; its documentation notes that it is not enabled by default because it can produce false positives.
- [goimports](https://pkg.go.dev/golang.org/x/tools/cmd/goimports) — updates imports and formats Go source.
- [golangci-lint: Quick Start](https://golangci-lint.run/docs/welcome/quick-start/) and [linters](https://golangci-lint.run/docs/linters/) — how to inspect currently supported/enabled linters; the list and defaults vary by version.
- [Go Data Race Detector](https://go.dev/doc/articles/race_detector) — enabling the detector, reports, executed paths, build tags, and cost.
- [Go Vulnerability Management](https://go.dev/doc/security/vuln/), [govulncheck](https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck), and [Go vulnerability database privacy](https://vuln.go.dev/privacy) — database, call-path analysis, source/binary mode, build configuration, request data, and limits.
- [Security Best Practices for Go Developers](https://go.dev/doc/security/best-practices) — vulnerability scanning and balancing dependency updates with review.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies) and [Go Modules Reference](https://go.dev/ref/mod) — <code>go.mod</code>, <code>go.sum</code>, build list, <code>go mod tidy</code>, <code>go mod verify</code>, and dependency graph.
- The [behavior testing](/en/notes/go/testing-behavior-boundaries-and-top-down/), [modules and dependencies](/en/notes/go/modules-dependencies-and-workspaces/), and [data race](/en/notes/fundamentals/concurrency_race/) notes retain the deeper mechanisms so this note can focus on selecting and interpreting evidence.

The commands in this note illustrate a workflow; they were not run. The example scan configuration is not a replacement for a project’s CI configuration. Record the tool version, package/binary scope, and how findings are handled.
