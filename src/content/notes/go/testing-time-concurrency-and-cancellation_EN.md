---
title: "Testing Time, Concurrency, and Cancellation"
category: "Go"
tags: ["golang", "testing", "concurrency", "time", "cancellation"]
description: "Follow workers with real synchronization signals, control time in tests, and understand what the race detector can reveal."
updated: 2026-11-27
translationKey: "go/testing-time-concurrency-and-cancellation"
---

A request starts a worker that fetches data from another service. The worker is waiting for a response when the user cancels the request. We want to know that the worker observes cancellation, returns the expected state, and does not keep running in the background.

If a test only calls `cancel()`, it proves that the caller sent a signal. If it waits for `time.Sleep(10 * time.Millisecond)` and then checks, it only guesses that the worker had enough time to run. Neither proves that the worker has exited. Reliable concurrency tests control ordering with synchronization and observe a completion signal that has a clear meaning.

## 1. Separate a cancellation signal from a stopped worker

`context.CancelFunc` requests that an operation stop by canceling its context; `ctx.Done()` may close asynchronously after the cancel function returns. Cancellation does not wait for a worker to exit, force a goroutine to stop, close a connection, or undo external work. The worker must pass the context to its dependency and choose a cancellation branch while waiting; see [context lifetimes](/en/notes/go/context/).

In this example, the dependency has not returned data. The desired states are:

| Time | Dependency | Context | Worker |
| --- | --- | --- | --- |
| Before the test cancels | No result yet | Still active | Waiting |
| After calling `cancel()` | Still no result | Cancellation has been requested; `Done` will close to signal it | May wake when the signal arrives and choose the cancellation branch |
| After the completion signal | Still no result | Canceled | Cleanup has run and the worker has exited |

`ctx.Done()` is a request to stop. A `done` channel that the worker closes near its exit is evidence that the worker reached its termination boundary. In production, dependencies must also cooperate with the context; a caller cannot turn cancellation into forced interruption when a library is stuck in an operation it cannot cancel.

## 2. Why `time.Sleep` is not a completion signal

Suppose a test calls a function that starts a goroutine and sleeps for 10 ms before reading a mock. That duration creates no ordering relationship between the goroutine and the test. On a fast machine, the worker may finish early; under load, a different scheduler, or CI, the worker may not have run when the duration expires. Increasing the sleep to 100 ms only makes the test slower and reduces the chance of failure; it does not turn a guess into a guarantee.

Mistake #86 illustrates the issue with a mock publisher. `getBestFoo` returns the first element immediately while a background goroutine calls `Publish` with a result slice. The test sleeps for 10 ms and then reads the slice recorded by the mock. A mutex can protect the mock's slice field while it is written and read, but it does not tell the test whether `Publish` has run. The test can safely read an empty or stale value and fail; memory-access safety and event ordering are different questions.

The book offers bounded retries as a first improvement: check an assertion, wait briefly, and check again up to a maximum count. If the condition appears early, the helper returns immediately, so the test does not have to wait through one fixed delay; the retry count still bounds the wait and gives the test a clear failure point. This is better than one passive `Sleep` when there is no signal to wait on, but it remains time-based polling: if the worker arrives after the deadline, the test still fails. Avoid a busy loop with no pause, and choose a deadline that fits the environment the suite needs to support.

If the mock can send the published slice through a channel, the test can receive the actual event and then check its length or contents. A `select` with `time.After` can bound the wait so a broken publisher does not hang the whole suite. Receiving the channel is the success condition; the timeout is only a watchdog. Prefer synchronization when the design exposes a natural completion signal. If it does not, reconsider the API or lifecycle first; use retries only when direct synchronization is genuinely impractical.

## 3. Synchronize on an event and define the completion boundary

With a channel, a test can wait for the exact result the worker sends. A matching send and receive establish a synchronization relationship in the Go memory model, so the test does not have to guess how far the worker has run. If the only question is whether a task returned, the worker can close a `done` channel with `defer` inside its goroutine.

Where `done` is closed matters. If the worker closes the channel as soon as it starts and then continues processing, the test receives the signal too early. Put `defer close(done)` at the start of the goroutine so it runs when that goroutine is about to return; cleanup defers registered later run first because defers execute in LIFO order.

A `sync.WaitGroup` fits when the test owns a registered group of tasks and needs to wait for all of them. It does not track child goroutines that a worker creates but never adds to the group. See [using WaitGroup to manage task lifecycles](/en/notes/go/waitgroups-conditions-and-lifecycles/). Choose a signal that matches the contract: a result appeared, one task completed, or the whole group terminated. Those are not always the same event.

## 4. Control time according to the decision being tested

If a function only needs a cutoff for a calculation, passing a `time.Time` as ordinary input is often the simplest approach. For example, `trimBefore(cutoff)` can be tested with events at 09:59, 10:00, and 10:01 when the cutoff is 10:00. The test defines whether an event exactly at the boundary stays or is removed instead of depending on when it happened to call `time.Now()`. If a test uses an external `_test` package, it also cannot assign a private clock field directly; a public time argument may be a more natural API when the caller already provides the cutoff.

If an object must read the clock repeatedly or create timers, the clock can be one of its dependencies. Tests replace that dependency with a controllable clock; production code uses `time.Now` and real timers. Add this abstraction only when behavior depends on repeated time reads or timers. A global variable that replaces `time.Now` may look short, but it makes tests share state, harms isolation, and makes parallel execution harder.

Suppose a cache removes events older than a duration measured from the current time. If the calculation calls `time.Now()` internally, an event close to the cutoff can fall on either side when the machine is busy or a goroutine runs later than expected. Pass the cutoff into the function when that is all the calculation needs. If an object reads the clock repeatedly, a small dependency such as `now func() time.Time` can use `time.Now` in production and return a fixed instant in a test. Do not replace `time.Now` with a package-level variable that tests can mutate: parallel tests would share that state. A test in an external package also cannot assign a private clock field directly; an input argument or a constructor that accepts the dependency is usually clearer. If the logic also uses `time.After`, the seam must control the relevant timer as well as clock reads.

When testing code that uses Go's real time APIs, such as `time.After` or `context.WithTimeout`, `testing/synctest` can control time inside a bubble instead of making the test wait in real time. For a comparison against one timestamp, passing a fixed timestamp is still simpler than building a clock.

## 5. `testing/synctest`: fake time and quiescent states

`testing/synctest` is part of the standard library and has been stable since Go 1.25. `synctest.Test` runs a test in an isolated bubble; goroutines created inside the bubble belong to the same scope, and the `time` package uses a fake clock. Time advances only when all goroutines in the bubble are blocked in ways the bubble can identify. If the bubble cannot make progress and no goroutine can be awakened, `Test` reports a deadlock instead of letting the test hang forever.

`synctest.Wait()` waits until every other goroutine in the bubble is **durably blocked**: it is waiting for an event that can only come from another goroutine in the same bubble. This lets a test know that the system has settled enough to inspect. But “blocked” does not mean “exited.” A worker blocked forever on a dependency is still durably blocked; the test needs a separate completion signal to prove the worker returned.

A bubble is an isolation boundary. Network and external processes do not become fake-time events just because a test calls `synctest.Test`; the Go documentation recommends avoiding external I/O in a bubble or using an appropriate fake, such as `net.Pipe` for some network tests. Use `synctest` when timer control or a stable point between goroutines matters; channels and `WaitGroup` are still enough for many tests that do not depend on time.

In Go 1.27, `synctest.Sleep(d)` can wait for time in the bubble to advance by `d` and for the other goroutines to settle. This article uses `Test` and `Wait`, available since Go 1.25, so the example does not depend on the newer API.

## 6. Example: cancel a request while its worker waits on a dependency

The function below waits for either a result or cancellation. The dependency in the test is a channel that has not sent any data, so the worker cannot finish through the success branch.

```go
func awaitDependency(ctx context.Context, dependency <-chan string) (string, error) {
	select {
	case value, ok := <-dependency:
		if !ok {
			return "", errors.New("dependency closed")
		}
		return value, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestWorkerStopsWhenRequestIsCanceled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		dependency := make(chan string)
		defer close(dependency)

		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()

		result := make(chan error, 1)
		done := make(chan struct{})
		go func() {
			defer close(done)
			_, err := awaitDependency(ctx, dependency)
			result <- err
		}()

		// The worker must be waiting on the dependency or context before the test continues.
		synctest.Wait()
		cancel()

		select {
		case err := <-result:
			if !errors.Is(err, context.Canceled) {
				t.Fatalf("worker error = %v, want context.Canceled", err)
			}
		case <-time.After(time.Second):
			t.Fatal("worker did not report cancellation")
		}

		select {
		case <-done:
		case <-time.After(time.Second):
			t.Fatal("worker did not terminate")
		}
		synctest.Wait()
	})
}
```

The test has three milestones. First, `synctest.Wait` waits until the worker is blocked in its `select`, so the test does not cancel the request before the worker has even started waiting. Next, `cancel()` wakes the `ctx.Done` case; the test checks for `context.Canceled` instead of merely checking that the cancel function was called. Finally, the worker sends its result and returns; `defer close(done)` closes `done` only as the goroutine is about to exit. The test waits for both the result and that channel.

`time.After` is a watchdog here: if the worker does not respond, the test fails. Since the code runs in a bubble, the timer uses fake time. The test owns `dependency` and closes it on exit so that a failure that reaches the timeout branch can still clean up the worker. This code illustrates a contract and has not been compiled or run in this repository.

If the order changes so the dependency returns a result and the worker receives it before `cancel` is called, the test should observe success. If the dependency becomes ready at the same time that `ctx.Done` closes, `select` may choose either case; Go does not prioritize cancellation. If the business rule requires cancellation to win in that simultaneous case, encode that priority in the code and test the policy separately.

## 7. The race detector adds evidence, but does not prove correctness

`go test -race ./...` builds and runs tests with the race detector. The detector instruments memory accesses and reports data races that the program actually encounters during that run. A report identifies conflicting accesses, file/line locations, and stack traces for the involved goroutines; goroutine creation stacks help trace where that work began. To read a report, find the specific access, compare the two stacks, then trace upward to the goroutine creation site and the schedule that made the conflict possible. The book treats a report as an observed data race, not a speculative warning; investigate the accesses and their synchronization instead of dismissing it. Conversely, no report only means that this run did not encounter a race.

The detector sees only paths that actually execute. If a test does not create a schedule in which two goroutines reach the faulty access, the detector has no evidence to report. Repeating the test or using a realistic workload may increase the chance of observing another schedule, but cannot guarantee that every schedule was tried. The book explains happens-before tracking with vector clocks: they model ordering introduced by synchronization instead of comparing wall-clock timestamps. This is an implementation explanation; the practical conclusion remains that a report describes observed accesses, while a clean run does not prove every path is race-free.

A data race occurs when goroutines concurrently access the same variable, at least one access is a write, and the conflicting accesses are not properly synchronized. This is only one kind of concurrency bug. The detector does not prove that a worker will terminate, find every deadlock or starvation case, or confirm that a business rule survives a different event ordering. Tests still need to check the relevant result, state, and stop signal. `-race` requires cgo and supports only a subset of platforms; runtime and memory costs can rise significantly. The Go documentation gives typical increases of about 2–20 times for execution time and 5–10 times for memory, but actual costs depend on the program and environment. Given that overhead, the book recommends using the detector in local development and CI instead of enabling it broadly in production; running an instrumented binary under a real workload is a targeted diagnostic whose cost and scope should be deliberate.

If code uses the `!race` build constraint, that file is excluded from a build with the race detector. Do not place the very logic you want to inspect in a branch that runs only when `-race` is disabled; the test would never observe it. Choose tests or workloads likely to exercise important concurrent interactions, then treat the detector as a supplement to assertions and explicit goroutine lifecycles.

## 8. Check yourself: what has actually happened?

A worker writes a result to a mock after a network call. The test calls the function, waits with `time.Sleep(20 * time.Millisecond)`, and reads the mock. It always passes on a developer's machine but sometimes reads an empty mock in CI.

Replace the guessed delay with a completion signal: have the worker send its result over a channel or close `done` after its work and cleanup finish; then receive that signal and check the result. If you need to ensure that the worker has reached a waiting state before the test changes an input, synchronize with that exact state using a channel or `synctest.Wait`. Add a timeout as a watchdog so a failure cannot hang the test. If the behavior still depends on a timer, control time by passing a timestamp, injecting a clock, or using a `synctest` bubble. Run `-race` to find data races on schedules that actually execute; do not use a clean run as proof that the worker terminated.

### Sources

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch. 11: #83, PDF pp. 286–288; #86, PDF pp. 294–297; #87, PDF pp. 298–301.
- [Go data race detector](https://go.dev/doc/articles/race_detector) — detection scope, platform requirements, and typical overhead.
- [`testing/synctest` package](https://pkg.go.dev/testing/synctest) and [Testing Time](https://go.dev/blog/testing-time) — bubbles, fake time, `Test`, `Wait`, and stability since Go 1.25.
- [Go 1.27.4 package documentation for `testing/synctest`](https://pkg.go.dev/testing/synctest@go1.27.4) — `synctest.Sleep`, added in Go 1.27.
- [`context` package](https://pkg.go.dev/context) — cooperative cancellation through `Done` and `Err`.
- [Go memory model](https://go.dev/ref/mem) — synchronization between channel sends and receives.
- [`sync` package](https://pkg.go.dev/sync) — `WaitGroup` lifecycle and semantics.
