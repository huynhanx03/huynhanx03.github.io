---
title: "Test Data, Isolation, and Execution Order"
category: "Go"
tags: ["golang", "testing", "fixtures", "isolation"]
description: "Build a fresh fixture for each test, use table cases where they fit, clean up resources at the right lifetime, and check isolation before enabling parallel execution."
updated: 2026-11-27
translationKey: "go/testing-fixtures-isolation-and-order"
---

One test changes a session’s status in a test database and a fake clock; the next test reads the same session but assumes it is still in its initial state. Run each test alone and both appear correct. Run them together or change their order, and the second test may fail because the first left state behind.

The problem is how the fixture is created and shared, not whether the tests use a table or run quickly. We will start with one test database and clock shared by both tests, replace them with a fixture for each scenario, then see when parallel execution is safe. For test-layer choices and Go’s test tools, see the [note on testing behavior at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/). The examples also follow this repository’s boundary: model structs hold data, while services own business decisions.

## Two tests share a database and clock

Suppose a service marks a session expired when the current time is no longer before `ExpiresAt`. `sharedEnv` is created once at package scope: it opens one test database, inserts an unexpired session, and creates a fake clock set to `baseTime`. Test A checks that the session is still active; test B advances the clock past the deadline and has the service update that same row. The database-opening helper and supporting types are omitted to keep attention on fixture lifetime; the code blocks are fragments, not a standalone file with every import.

~~~go
var (
	baseTime  = time.Date(2026, 10, 31, 9, 0, 0, 0, time.UTC)
	sharedEnv = newSessionEnvironment(baseTime, baseTime.Add(time.Hour))
)

func TestA_UnexpiredSessionIsActive(t *testing.T) {
	if err := sharedEnv.service.ExpireDue(context.Background(), "session-1"); err != nil {
		t.Fatalf("ExpireDue(%q): %v", "session-1", err)
	}
	got := sharedEnv.store.Get("session-1")
	if got.Status != "active" {
		t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, "active")
	}
}

func TestB_ExpiredSessionIsMarked(t *testing.T) {
	sharedEnv.clock.Set(baseTime.Add(2 * time.Hour))
	if err := sharedEnv.service.ExpireDue(context.Background(), "session-1"); err != nil {
		t.Fatalf("ExpireDue(%q): %v", "session-1", err)
	}
	got := sharedEnv.store.Get("session-1")
	if got.Status != "expired" {
		t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, "expired")
	}
}
~~~

Both tests hold the same `sharedEnv`, so they use one database, one session row, and one clock. Test B advances the clock and the service writes the state to the database. If A runs before B, it sees an unexpired session and both pass. If B runs first, the clock is two hours later and the row is `expired`; A reads B’s state and fails. Each test being valid alone does not make them independent in the same process.

### A test can verify a feature that already exists

At the start of Chapter 12, `Bank` already supports changing an exchange rate; what remains is to verify that behavior clearly. The existing test converts 10 EUR to USD at a rate of 1.2. The author extends it by changing the rate for the same currency pair to 1.3 and converting again:

| Point in the test | EUR → USD rate | Converting `10 EUR` gives |
| --- | ---: | ---: |
| Before changing the rate | 1.2 | `12 USD` |
| After `AddExchangeRate("EUR", "USD", 1.3)` | 1.3 | `13 USD` |

The test passes on its first run without adding production code. It is useful because it increases confidence in existing behavior, records how to use that behavior as executable documentation, and may expose unintended effects on other tests. Renaming it to `TestConversionWithDifferentRatesBetweenTwoCurrencies` also makes its intent clearer.

### An exploratory test reveals state left behind

The author adds a test below it to ask a different question: after the preceding test changes the rate, is EUR → USD still 1.2? The exploratory test still expects `10 EUR` to become `12 USD`, but it actually gets `13 USD` because the earlier test changed the rate in the same shared `Bank`.

| Step | Rate in `Bank` | Result of converting `10 EUR` |
| --- | ---: | ---: |
| `init()` prepares the test binary’s fixture | 1.2 | `12 USD` |
| The rate-change test updates EUR → USD | 1.3 | `13 USD` |
| The exploratory test runs later and expects the old value | still 1.3 | Gets `13 USD`; the test fails |

In the book’s example, the two tests appear in that order in the test file. `init()` runs as the package is initialized, once for the test program; it does not run again before each `Test...` function. So initializing the fixture there creates the starting state for the test binary, but does not restore it between tests. The conversion is following the current rate; the exploratory test relied on state it had not created itself.

### `-shuffle` finds a dependency; it does not reset the fixture

Changing order helps reveal the symptom, but does not restore state. Go added `-shuffle` in Go 1.17. `go test -shuffle=on ./...` asks Go to shuffle tests and reports a seed; if a test binary reports seed `123456`, use `go test -shuffle=123456 ./...` to reproduce that run. A new seed tries another order. A passing run shows only that its chosen order did not expose the problem; it does not prove every order is independent.

### The remedies have different costs

The book lists five ways to stop a rate-changing test from affecting the next test. They do not have the same cost:

| Approach | What to consider |
| --- | --- |
| Restore EUR → USD to 1.2 after the test | Keeps a shared fixture; it must be restored even when the test exits early after a failure. |
| Add `removeExchangeRate` and remove the test rate | Reasonable if the domain really needs this operation; if it exists only for test cleanup, production behavior is being expanded to compensate for a shared fixture. |
| Use a new `Bank` inside the rate-changing test | Gives state a clear scope; the test does not touch another test’s Bank. |
| Add a `setUp` that runs before every test | Gives each test the initial data again; this is the approach the book chooses for its example. |
| Choose a rate no other test uses | May avoid today’s collision, but another test using that value can reintroduce the dependency. |

For the Go example, the book renames `init` to `initExchangeRates` and calls it before each test that needs the default rates. A suitable adaptation for current code is to let each test own its fixture, such as creating a local `Bank` with a helper; avoid reassigning a package-wide `Bank` variable. Resetting a global still shares state, and it becomes harder to control when tests run in parallel.

### The same state problem, different test setup in each language

The chapter uses JavaScript and Python to show that state ownership is the issue, not a Go-specific bug. The dependency mechanism transfers across languages; the setup APIs and scheduling below describe only the book’s test harnesses.

| Book example | How the fixture is prepared | What to take from it |
| --- | --- | --- |
| Go | `init()` loads rates once; a helper is called again before each test that needs the default fixture. `-shuffle` helps try another order. | `init()` is not per-test setup. |
| JavaScript | A test changes `this.bank`; a hand-written runner calls `setUp` before each test. The book adds a Fisher–Yates shuffle using `Math.random()` to look for remaining interactions. | Setup creates a new Bank; shuffling only detects problems. |
| Python | In the book’s `unittest` example, test methods run in alphabetical order and `setUp()` creates a Bank before every test. A later section uses the `pytest-random-order` plugin to try randomized orders. | `setUp()` isolates state; the plugin is only one way to detect dependencies. |

After moving setup before each test, the exploratory test has served its diagnostic purpose, so the book deletes it. In real code, check whether that test preserves a useful contract before removing it; a test is not automatically redundant just because it did not require new production code. The chapter’s conclusion is that tests, especially unit tests, should not depend on another test’s success, failure, or side effects.

The chapter’s final page opens a different question: how can the team keep confirming that the code works as it changes? That leads into CI in the next chapter; it is not another way to isolate fixtures or shuffle tests. The integration and change-validation workflow is covered separately in the [CI and change-safety note](/en/notes/go/continuous-delivery-ci-and-change-safety/).

## Each test builds the state it needs

A stronger fix is for each test to create its own test database or namespace and clock. When A ends, B cannot continue from A’s state. The next code fragment uses a fake store to focus on service logic; when real persistence needs verification, each test needs its own database as in the cleanup section below. `Session` holds data only; `SessionService` applies the expiration policy.

~~~go
type Session struct {
	ID        string
	ExpiresAt time.Time
	Status    string
}

type testEnvironment struct {
	service *SessionService
	store   *fakeSessionStore
	clock   *fakeClock
}

func newTestEnvironment(
	t *testing.T,
	now time.Time,
	expiresAt time.Time,
) testEnvironment {
	t.Helper()
	store := newFakeSessionStore(Session{
		ID:        "session-1",
		ExpiresAt: expiresAt,
		Status:    "active",
	})
	clock := &fakeClock{now: now}

	return testEnvironment{
		service: NewSessionService(store, clock),
		store:   store,
		clock:   clock,
	}
}
~~~

The fake store and clock are dependencies of the service, but each helper call creates new instances. The fixture does not need to be “reset” because no one else owns its state. Calling `t.Helper()` makes setup failures point to the calling test rather than stopping at a line inside the helper.

We can group scenarios with the same shape in a table-driven test. Each subtest receives its own inputs, builds a fresh fixture, and calls the same behavior:

~~~go
func TestExpireDueSession(t *testing.T) {
	cases := []struct {
		name      string
		now       time.Time
		expiresAt time.Time
		want      string
	}{
		{
			name:      "before deadline",
			now:       baseTime,
			expiresAt: baseTime.Add(time.Hour),
			want:      "active",
		},
		{
			name:      "at deadline",
			now:       baseTime.Add(time.Hour),
			expiresAt: baseTime.Add(time.Hour),
			want:      "expired",
		},
	}

	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			env := newTestEnvironment(t, tc.now, tc.expiresAt)

			if err := env.service.ExpireDue(context.Background(), "session-1"); err != nil {
				t.Fatal(err)
			}
			got := env.store.Get("session-1")
			if got.Status != tc.want {
				t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, tc.want)
			}
		})
	}
}
~~~

A table makes differing inputs visible; it does not create isolation by itself. If `newTestEnvironment` returns the same global store on every call, the two rows still touch shared state. In this example, `tc := tc` keeps a copy of each case before its subtest runs in parallel. On a module declaring Go 1.22 or later, loop variables use per-iteration semantics and that copy is no longer needed; for a module with a lower language version, handle capture according to that version’s semantics.

A table is not the default for every test. Use one when the cases call the same behavior with the same input/action/assertion shape, as “before deadline” and “at deadline” do here. When scenarios have different stories or setup, separate test functions may be easier to understand. Chapter 11 of *100 Go Mistakes* and the [note on testing at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/) explain subtests and test organization in more depth.

### An isolated test can still be redundant

Isolation and redundancy answer different questions: does a test leave state that changes another test’s result, and does it add distinct evidence? In Chapter 5 of *Learning Test-Driven Development*, the suite has two multiplication tests and one each for division and addition. Applying Chapter 4’s checklist, the author deletes `TestMultiplicationInDollars`, keeps three tests for three different currencies, and renames the remaining multiplication test `TestMultiplication`. This is a decision about the scope the tests collectively demonstrate, not a trick for reducing test count. In a real project, ask whether the proposed deletion removes an input, branch, invariant, or contract interpretation that the remaining tests do not show. Equal measured coverage does not by itself prove two tests equivalent; test independence does not by itself prove one test redundant.

Mistake #85 in the book groups `removeNewLineSuffixes` cases by name, input, and expected result: an empty string; a string ending in LF; one ending in CRLF; multiple trailing LFs; and no newline. Each row asks the same question—did the function remove the trailing newline suffixes correctly?—so the call and comparison need to be written only once. `t.Run` keeps each case name in the output and lets a developer run one branch by name. The book uses map keys for case names; when visible or execution order should be stable, use a slice with a `name` field as above, because the [Go specification leaves map iteration order unspecified and does not guarantee it stays the same](https://go.dev/ref/spec#For_statements).

## Clean resources at the right lifetime

An in-memory fixture needs no teardown just to delete its map before the next test: each test already owns its own map. But a temporary file, database connection, server, goroutine, or helper process must be closed at the lifetime boundary of the test that created it.

~~~go
func registerDBCleanup(t *testing.T, db io.Closer) {
	t.Helper()
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Errorf("close test database: %v", err)
		}
	})
}

func TestQueryUsesItsOwnDatabaseFile(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "sessions.db")
	db, err := openTestDatabase(t, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	registerDBCleanup(t, db)

	// Arrange data, call the service, then check the result.
}
~~~

`openTestDatabase` is an adapter that opens a database using the project’s driver; each call must create a separate test database or namespace if tests may run concurrently. `t.TempDir()` creates a directory for the test and removes it automatically after the test and its subtests finish. `t.Cleanup` runs callbacks after the test lifetime, including its subtests; multiple callbacks run in reverse registration order. So if a database is created first and a server that depends on it is created afterward, register the database close first and the server close later so that the server closes first.

Putting `defer db.Close()` inside a helper often gives the wrong lifetime: `defer` runs when the helper returns and may close the database before the test uses it. `t.Cleanup` ties teardown to the test. Package-level setup such as `TestMain` can make sense for a genuinely shared, expensive resource; mutable data that tests may change should be recreated or isolated per test. `TestMain` runs around the package suite, not before every test.

Environment variables and the working directory are also process-wide state. `t.Setenv` restores the value after the test but cannot be used in a parallel test or a test with a parallel ancestor. Isolating test data does not make a process-wide operation safe to run concurrently.

## Run in parallel only after ownership is separate

In Go, `t.Parallel()` releases a test to the parallel scheduler; it does not copy a database, clock, global variable, file, or port. If two tests both modify one fake store, a mutex may prevent a data race but it will not restore the original state. The order can still make a test wrong even when no two operations happen at the same time.

A safe parallel test usually has three properties: it builds its own state, it does not depend on another test running first, and it cleans up resources before another test can use them. If tests must share an external service, give each test a separate namespace/schema/file/port or use a transaction/reset mechanism with a clear guarantee. A separate `*sql.DB` connection pool does not by itself guarantee separate data on the server.

When a test calls `t.Parallel()`, it pauses at that call. Its parent test must return before the subtest resumes; top-level non-parallel tests finish before the scheduler continues parallel tests. The scheduler can then run several tests that called `t.Parallel()` at the same time, subject to its configured limit. So the line `t.Parallel()` does not make the setup code after it run concurrently right away.

`go test -parallel=N` sets the maximum number of parallel tests inside **one test binary**; its current default is `GOMAXPROCS`. It limits only tests that called `t.Parallel()`; it does not mark any test as parallel. For example, `go test -parallel 16 .` permits up to 16 parallel tests in that package's binary, if the relevant tests call `t.Parallel()`. `GOMAXPROCS` can depend on the execution environment, so do not treat one concurrency limit as fixed across machines.

`go test -shuffle` and `-race` also answer different questions: shuffle looks for order dependence, while the race detector looks for certain unsynchronized memory accesses on paths that actually run. Neither replaces an independent fixture. See [T.Parallel](https://pkg.go.dev/testing@go1.27.4#T.Parallel) and the [`-parallel` flag](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags) for current semantics.

## Tests should be quick to read and check one behavior

*Clean Code* opens with seven qualities of clean tests: readable, fast, isolated, repeatable, self-verifying, timely, and designed. “Designed” is a separate quality, not part of FIRST; the author connects readability to clarity, simplicity, and density of expression. FIRST stands for **Fast, Isolated, Repeatable, Self-Validating, Timely**: run quickly enough to use often; do not depend on other tests and run alone or in any order; when one test sets up the next, an early failure can trigger a cascade, make diagnosis harder, and hide downstream defects; produce repeatable results in production, QA, and even on an offline laptop; return pass/fail without making a person inspect logs or compare files; and be written alongside production code while the design is still testable. The opening page says “self-verifying,” while the FIRST section calls this quality “self-validating.” Arrange–Act–Assert makes setup, action, and check easy to see. Slow tests run less often, defects surface later and become harder to fix, and developers are less willing to clean up code without quick feedback, allowing it to rot. Fast is therefore a design requirement for the suite, not just a runtime optimization target.

The chapter demonstrates AAA by refactoring FitNesse tests to remove details such as converting strings to `PagePath`, constructing requests, and extracting responses when they hide the behavior under test. Martin notes that he helped write this code about 20 years earlier, then criticizes the tests for making readers absorb too much detail. Operations become named functions: `makePages`, `submitRequest`, `assertResponseIsXML`, and `assertResponseContains`, giving tests a small API for expressing intent. The two assertion functions are composed assertions. The author emphasizes that this testing API should not be designed up front; it should emerge when repeated refactoring removes obscuring detail. The temperature-controller example initially calls `controller.tic()` and checks each state; a helper such as `wayTooCold()` hides that detail so the reader can focus on the final result. The book presents 14 similar tests and argues that the state string is quicker to scan. Five on/off states are compressed into `HBchL`: the fixed order is heater, blower, cooler, hi-temperature alarm, low-temperature alarm; uppercase means on and lowercase means off. Once that convention is known, the final state is quick to scan. Without its key or familiar symbols, the string becomes another detail to decode.

The author also describes a “dual standard.” His example is an embedded real-time controller, where CPU and memory may be constrained, while its tests run on an unconstrained laptop. Tests may therefore use inefficient string concatenation to make the result easier to read. The relaxation applies to efficiency, not cleanliness. The “Single Assert Rule” initially says that each test should assert one thing. The author treats the response type and required contents as one **logical fact** about the response, while acknowledging that the boundary can feel subjective. He says the rule is poorly named and proposes “Single Act Rule”: focus a test on one action, rather than counting assertion statements. One action may need several assertions to check its output contract. Avoid multiple actions or chained Arrange–Act–Assert sequences because an earlier action may change state and corrupt later checks. This is a design guideline, not a syntax restriction.

If several tests repeat the same session setup, extract `newTestEnvironment`; the helper’s name and arguments should still show the important time, data, and expectation. *Clean Code* calls a readable group of setup/check functions a testing language of its own. It should emerge when refactoring repeated detail actually clarifies tests, not become a general-purpose framework built in advance.

Go’s testing guidance adds a useful boundary to Clean Code’s helper idea: avoid building an assertion library that makes readers learn another language. Keep comparisons in the test when that makes the condition visible; failure messages should identify the function and input alongside `got` and `want`. `t.Helper()` makes a setup helper’s failure point to its caller, but it should not hide the behavior being checked. Name each subtest after the behavior it covers; when table cases need different checking logic, separate test functions are usually easier to read.

Tests should not be tightly coupled to implementation structure either. If an internal function’s signature changes while caller-visible behavior stays the same, hundreds of tests should not need to change with it. Check the result or error through the contract owned by that layer so requirement changes affect as few tests as possible. Martin compares this with production code: if one change forces a team to alter most of hundreds of modules, the system design is poor; if a similar change breaks hundreds of tests in a well-designed system, the test suite itself is too tightly coupled. Martin says the chapter has only scratched the surface and points readers to *Clean Craftsmanship* for deeper treatment. He considers tests as important as production code, perhaps more so, because they preserve and enhance flexibility, maintainability, and reuse. This is the author’s engineering judgment. Keep tests clean, well designed, expressive, and succinct; when tests rot, code rots too. A green test still confirms only its assertions for the inputs it ran; it does not prove the production database, real clock, every execution order, or every way of sharing state. `-shuffle` and `-parallel` help expose bugs; only giving each test ownership of the fixture removes the dependency.

## Self-check: why can changing the order expose leaked state?

Both tests pass when run alone. Which test changes the clock and store? What state does the other one assume? Why is adding a mutex not enough to fix it?

**Answer:** The expiration test moves the clock past the deadline and writes `expired` to the shared store. The test for an unexpired session assumes the clock is still at `baseTime` and the session is still `active`; those are suite-initialization values, not state it created itself. If the expiration test runs first, the other test receives modified data. A mutex only coordinates concurrent access; it does not recreate the initial data or remove order dependence. Each test needs its own clock/store or database namespace, then should check behavior through the service.

## Predict the exchange-rate example

`Bank` starts with an EUR → USD rate of 1.2. Test A changes it to 1.3; test B still expects `10 EUR` to convert to `12 USD`. If A runs before B, what does B receive? What does one passing `-shuffle` run prove?

**Answer:** B receives `13 USD` because A left the rate at 1.3 in the shared Bank. A passing seed tells us only that the order it selected did not reveal the bug; another order can still fail. Give each test its own Bank/fixture to fix the dependency, and use shuffling only to help detect problematic orders.

## Sources and scope

- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.12, PDF pp.187–198: R0187 covers the 1.2 → 1.3 rate-change test, the exploratory test receiving `13 USD` instead of `12 USD`, Go’s once-per-package fixture initialization, the reset options, and randomization; R0195 covers Python `setUp()`, the random-order plugin, the independence conclusion, and the illustrative commit. P199 opens Chapter 13 and is not credited to these work orders. The book’s `init` and scheduling behavior are scoped to its examples; current Go details come from official documentation.
- Saleem Siddiqui, *Learning Test-Driven Development*, Ch.5, PDF pp.101–102: applies Chapter 4’s redundancy checklist to two multiplication tests; the author deletes `TestMultiplicationInDollars` and renames the remaining test. This illustrates evaluating scenario value, not a rule to delete tests by currency name or coverage count.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.15, PDF pp.340–349: readability, Arrange–Act–Assert, a domain-specific test language, composed assertions/results, dual standard, Single Act Rule, FIRST, and reducing coupling between tests and implementation.
- *100 Go Mistakes*, Ch.11 #84, #85 and #90, PDF pp.288–293, 314–317: `-parallel`, `-shuffle`, table-driven subtests, utility helpers, and setup/teardown. Other topics from that chapter—race detection, time, `httptest`/`iotest`, benchmarks, coverage and external-package tests—are explained in the [note on testing behavior at the right layer](/en/notes/go/testing-behavior-boundaries-and-top-down/).
- Official [Go 1.27.4 `testing`](https://pkg.go.dev/testing@go1.27.4#T.Run), [`go test` flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), the [Go language specification on program initialization](https://go.dev/ref/spec#Program_initialization_and_execution), [Go 1.17 Release Notes](https://go.dev/doc/go1.17), and [Go 1.22 Release Notes](https://go.dev/doc/go1.22) are used to check subtests, `init`, `T.Parallel`, `T.Cleanup`, `T.TempDir`, `T.Setenv`, `-parallel`, `-shuffle`, and loop-variable semantics. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) links to the test-specific [Go Test Comments](https://go.dev/wiki/TestComments) on subtest names, table tests, failure messages, helpers, and assertion libraries; the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) informs the advice on clarity, simplicity, and limits on abstraction. These are API/style references, not evidence that the example tests were run.
