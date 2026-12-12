---
title: "Timers, tickers, and time budgets"
category: "Go"
tags: ["golang", "time", "timer", "ticker", "context", "concurrency"]
description: "Distinguish duration units, one-shot timers, periodic tickers, and total deadlines so timeouts and retries respect their budgets and the Go version they run under."
updated: 2026-11-28
translationKey: "go/timers-tickers-and-time-budgets"
---

A slow service call can make an entire retry sequence last longer than the caller allowed. A slow ticker receiver can miss several ticks while the program assumes it received every one. Both mistakes begin when time is treated as a simple number, even though each API has a different contract.

This note separates `time.Duration`, clock readings, one-shot timers, recurring tickers, and `context` deadlines. We will trace a retry loop with both a per-attempt limit and an overall budget, then examine what changes when a module uses the timer semantics introduced in Go 1.23.

The short Go excerpts are fragments for an appropriate enclosing function; add the required imports and replace illustrative operations with application work. The retry helper and ticker loop are fuller examples, but still need the imports called out in the text. None of the excerpts was executed during writing.

## A duration has a unit; a bare number does not

`time.Duration` is a defined named type based on `int64`; its values count nanoseconds. It does not store a label such as “milliseconds” alongside the number. An untyped numeric constant can therefore be passed where a `time.Duration` is expected, but the compiler cannot know whether the author meant seconds or milliseconds.

```go
ticker := time.NewTicker(1000)
defer ticker.Stop()
```

This call is valid, but `1000` means 1,000 nanoseconds, or 1 microsecond; it does not mean one second. That is mistake #75 in the book. An API may accept a “duration” while a bare number still fails to communicate the unit a person intended.

Use a unit constant or multiply by one:

```go
secondTicker := time.NewTicker(time.Second)
millisecondTicker := time.NewTicker(250 * time.Millisecond)
microsecondTicker := time.NewTicker(time.Microsecond)
```

Precisely speaking, `time.Duration` is a **defined type**, not an alias for `int64` in Go’s type system. The literal `1000` is an untyped constant, so it can be represented as a `time.Duration`; an ordinary variable of type `int` does not convert implicitly. If configuration supplies an integer number of milliseconds, convert deliberately after validation:

```go
milliseconds := 250
period := time.Duration(milliseconds) * time.Millisecond
```

When input comes from a configuration file or environment variable, a unit-bearing string is easier to review:

```go
period, err := time.ParseDuration("250ms")
if err != nil {
    return err
}
```

`ParseDuration` accepts `ns`, `us`/`µs`, `ms`, `s`, `m`, and `h`. Converting a very large integer to `time.Duration` and then multiplying by a unit can still overflow `int64`; validate the configuration range before multiplying. Positive, negative, and zero values also do not behave the same way across all APIs: `NewTicker` panics unless its period is positive, while `Sleep` returns immediately for a non-positive duration.

## Use a monotonic clock to measure elapsed time

A wall clock answers “what time is it?”, while a monotonic clock answers “how much time has passed?” NTP or manual clock synchronization can move the wall clock forward or backward. Subtracting two calendar readings to time a call can therefore be affected by a clock jump.

Values returned by `time.Now()` normally contain both readings. When both `time.Time` values retain a monotonic reading, the `time` package uses it for subtraction and comparison. This familiar pattern is therefore suitable for measuring a duration:

```go
started := time.Now()
doWork()
elapsed := time.Since(started)
```

`time.Until(deadline)` and `time.Now().Before(deadline)` are also robust to wall-clock resets when a monotonic reading is present. By contrast, marshaling a `time.Time` to JSON, parsing it again, or reconstructing it from a Unix timestamp does not restore the monotonic reading: that data represents calendar time, not the original process clock. Do not serialize a timestamp and expect it to remain a reliable elapsed-time clock.

A monotonic clock does not make a timer an exact execution schedule. `NewTimer(d)` sends a time after *at least* that duration; resolution depends on the runtime, operating system, and hardware. Treat a timeout as a limit that an operation is asked to honor, not as a promise that a function will be interrupted at the deadline’s exact nanosecond.

On some systems, the monotonic clock may stop while the machine sleeps; subtraction may then differ from the total calendar time that passed. If a business rule must include suspended time, choose a representation that matches that requirement instead of assuming every elapsed-time measurement includes it.

## A timer, a timeout, and a ticker solve different problems

The names are similar, but their roles differ:

| Tool | Question it answers | When it fits |
| --- | --- | --- |
| `time.Timer` | How long until one event may happen? | A one-shot wait that may need to be stopped or reset. |
| `context.WithTimeout` | How long may an operation run before being asked to stop? | Propagating a deadline and cancellation through calls. |
| `time.Ticker` | When may periodic work be tried again? | Waking up to inspect or refresh state on a cadence. |

A timer sends a time through channel `C`; it does not force a running function to stop. A context closes `Done` when its deadline arrives or its caller cancels, but the operation must observe that signal. A ticker sends timestamps through a channel but does not accumulate a complete queue of every elapsed tick.

`time.After(d)` is convenient when code needs one channel for one wait. `time.NewTimer(d)` returns the timer as well, so its owner can call `Stop` or `Reset`. `context.WithTimeout(parent, d)` creates an operation deadline and returns a `cancel` function so the context owner can release its resources early when the operation finishes. Do not replace these APIs with `time.Sleep` when the goroutine must respond to context cancellation.

`time.After` returns `<-chan time.Time`: the caller can receive values but cannot close the channel because the `time` package owns the sending side. It also returns no handle for stopping or resetting the timer. Use a context when work needs cancellation propagated across calls; use `NewTimer` when its owner must stop or reset the timer itself.

## The time.After advice changed in Go 1.23

The book titles mistake #76 “time.After and memory leaks.” Its example calls `time.After(time.Hour)` each time a message arrives in a loop. On Go 1.15, each timer that had not expired retained resources until its timeout; if messages arrived continually, old timer channels that were no longer received from could remain alive. The book’s estimate of about 200 bytes per timer is a measurement for its example and runtime at the time, not a Go constant.

The book also demonstrates a `context.WithTimeout` per loop iteration: if an event arrives before the timeout, the receive branch calls the cancel function to end that wait budget. In long-running code, call cancel on every early-exit path; placing `defer cancel()` directly inside a loop can retain child contexts until the outer function returns. Context fits when a deadline or cancellation must reach an operation; it is not automatically a lighter replacement for every timer.

Go 1.23 changed timer lifecycle: a timer that is no longer referenced can be reclaimed by the garbage collector before it expires. The current `time` package documentation says there is no need to choose `NewTimer` solely to avoid retaining an unreferenced timer when `After` expresses the need. So the book’s advice that repeatedly calling `time.After` always retains every timer until its deadline should not be repeated for current Go.

The activation conditions changed over time. For Go 1.23 through 1.26, the release notes tie the new behavior to the **main module’s** `go` directive; `GODEBUG=asynctimerchan=1` can restore the old channel behavior. Starting with Go 1.27, `asynctimerchan` has been removed and channels created by `time` are always synchronous, regardless of the `go` line in `go.mod` or `GODEBUG`. The current `time` documentation also confirms that unreferenced timers can be collected. If you must support an older toolchain or an old compatibility configuration, check that version’s contract instead of inferring it from a newer Go release.

This is not a reason to choose one API regardless of context. Use `After` for a single wait when it is clearer; use `NewTimer` when explicit stopping, reuse, or lifecycle ownership matters. If a loop intentionally creates many timeouts, measure the real workload and consider allocation cost, wakeups, and management complexity; current Go does not promise one API is always fastest for every use case.

## Stop and Reset depend on the project’s timer semantics

Before Go 1.23, `Timer.C` was a buffered channel with capacity one. A timer could have placed an old tick in the channel when `Stop` or `Reset` returned; code reusing the timer had to follow the stop-then-drain rule before resetting it, while ensuring no competing receiver could change the state being drained.

With the new semantics, the timer channel is synchronous and unbuffered. After `Stop` or `Reset` returns, a receiver cannot receive an old tick from the previous setting. Starting with Go 1.27, the `time` package has this behavior regardless of the module’s `go` line. On Go 1.23–1.26, the `go` line and `GODEBUG=asynctimerchan=1` can still select the old behavior; toolchains before Go 1.23 also use the old channel contract. Do not mechanically copy an old drain snippet: with a synchronous channel, a receive intended to drain one may block.

`Stop` returns `true` if it prevented an active timer from firing; it returns `false` if the timer has already expired or was already stopped. In every version and state, `false` does not by itself mean “a value is waiting”; the drain rule applies when reusing a channel-based timer under the older semantics.

Do not fold `time.AfterFunc` into the same rule as a channel-based timer. For a function-based timer, `Stop` returning `false` does not wait for the old callback to finish; `Reset` can schedule another callback while the previous one is still running. If callbacks can touch the same state, coordinate them with a separate synchronization mechanism.

`Stop` still matters when the program wants to stop scheduled work; since Go 1.23, it is no longer needed only to help the garbage collector reclaim an unreferenced timer. Those are different reasons: one concerns application lifecycle, the other concerns memory reclamation.

## A retry needs two limits

One attempt should not be allowed to wait forever. But limiting each attempt does not limit the total duration: three attempts of 2 seconds each, with two 500-millisecond waits, can consume more than 7 seconds. A retry loop needs two separate budgets:

| Limit | What it covers | What it protects |
| --- | --- | --- |
| Overall deadline | Every attempt and the waits between them | The time promise made to the caller. |
| Per-attempt timeout | One specific operation | Preventing one slow dependency from consuming all remaining time. |

A child context cannot extend its parent’s deadline. If the caller has 400 ms left, `WithTimeout(callerCtx, 2*time.Second)` gives the operation an effective deadline no later than those 400 ms. But if every attempt is created from `context.Background()`, each one can start a fresh interval and exceed the caller’s deadline.

The total budget is also a signal, not a forced interrupt. A custom operation that ignores `ctx.Done()` can continue past the deadline; the wrapper cannot force it to stop. Pass context to APIs that support it, or design a separate deadline/close mechanism for I/O that does not.

## Trace attempts inside one total budget

Suppose the caller gives the operation 450 ms in total, each attempt may run for at most 150 ms, and there is a 50 ms pause between attempts. The first attempt returns an error after 80 ms; the second reaches its timeout after 150 ms. The timeline implied by the context contracts is:

| Time from start | Work | Budget remaining afterward |
| --- | --- | ---: |
| 0–80 ms | Attempt 1 returns an error. | 370 ms |
| 80–130 ms | Wait before attempt 2. | 320 ms |
| 130–280 ms | Attempt 2 reaches its 150 ms timeout. | 170 ms |
| 280–330 ms | Wait before attempt 3. | 120 ms |
| 330–450 ms | Attempt 3 has at most 120 ms under the overall deadline. | 0 ms |

The code below focuses on the relationship between the total deadline, each attempt’s timeout, and the wait between attempts. It does not choose which errors are retryable, whether backoff includes jitter, or whether the business operation is idempotent; the caller must choose those policies for the specific operation.

```go
func retryWithBudget(
    callerCtx context.Context,
    totalBudget time.Duration,
    maxAttempts int,
    perAttempt time.Duration,
    pause time.Duration,
    operation func(context.Context) error,
) error {
    if maxAttempts < 1 || totalBudget <= 0 || perAttempt <= 0 || pause < 0 {
        return errors.New("invalid retry budget")
    }

    retryCtx, cancel := context.WithTimeout(callerCtx, totalBudget)
    defer cancel()

    var lastErr error
    for attempt := 1; attempt <= maxAttempts; attempt++ {
        if err := retryCtx.Err(); err != nil {
            return err
        }

        attemptErr := func() error {
            attemptCtx, cancelAttempt := context.WithTimeout(retryCtx, perAttempt)
            defer cancelAttempt()
            return operation(attemptCtx)
        }()

        if attemptErr == nil {
            if err := retryCtx.Err(); err != nil {
                return err
            }
            return nil
        }
        if err := retryCtx.Err(); err != nil {
            return err
        }
        lastErr = attemptErr
        if attempt == maxAttempts {
            break
        }

        timer := time.NewTimer(pause)
        select {
        case <-retryCtx.Done():
            timer.Stop()
            return retryCtx.Err()
        case <-timer.C:
        }
    }

    return fmt.Errorf("operation failed after %d attempts: %w", maxAttempts, lastErr)
}
```

The excerpt needs `context`, `errors`, `fmt`, and `time`. `attemptCtx` is derived from `retryCtx`, so each attempt’s deadline is the earlier of its own timeout and the time remaining under the overall budget. The closure makes `cancelAttempt` run as soon as the operation returns, instead of deferring every cancellation inside the loop until the whole function exits.

The pause timer is used once. Calling `Stop` when the overall context wins stops the timer if it is still active; the timer is not reused. If a project supports Go before 1.23, consult the older-semantics note before changing this to reuse a timer. If the operation returns nil while the overall deadline has expired, this example reports the expired deadline instead of claiming success beyond the budget.

Now change one condition: create each `attemptCtx` from `context.Background()` instead of `retryCtx`. The 450 ms total deadline is no longer an ancestor of the attempts. Three 150 ms attempts and two 50 ms waits can take up to 550 ms. If the operation also ignores context, actual time can exceed both timeouts; a deadline is not a forced interrupt.

## A ticker is a wake-up signal, not a counter

`time.NewTicker(d)` requires `d > 0`. If the receiver falls behind, the ticker adjusts the interval or drops ticks to make up for the delay. Receiving one tick therefore means “time to check again,” not that every tick since the previous receive was queued.

```go
func refreshLoop(
    ctx context.Context,
    refresh func(context.Context, time.Time) error,
) error {
    ticker := time.NewTicker(30 * time.Second)
    defer ticker.Stop()

    for {
        select {
        case <-ctx.Done():
            return ctx.Err()
        case tickAt := <-ticker.C:
            if err := ctx.Err(); err != nil {
                return err
            }
            if err := refresh(ctx, tickAt); err != nil {
                return err
            }
        }
    }
}
```

If the goal is to refresh a cache from current state, missing a tick is often acceptable: the next wake-up reads the latest state again. If every tick represents a payment due, a payroll run, or a job that must be processed, a ticker is not a durable queue. Store the schedule or work where it can be inspected and recovered.

Calling `ticker.Stop()` stops future ticks but does not close `ticker.C`. So `for range ticker.C` does not end just because the ticker stopped; the loop needs a separate exit signal such as `ctx.Done()`. Go 1.23 also lets the garbage collector reclaim an unreferenced ticker, so `Stop` is no longer required only for garbage collection. We still call it here to make the owner’s decision to end the periodic work explicit.

## Review ownership and the limits of time

When reviewing code that uses timers, tickers, or timeouts, ask:

1. Does the number mean nanoseconds, milliseconds, or a unit-bearing configuration value?
2. Is this a calendar instant or elapsed time? If it is elapsed time, can `time.Since` or `time.Until` be used?
3. Is the need a one-shot notification, a deadline propagated across calls, or a periodic wake-up?
4. Is each timeout derived from the caller’s context so it preserves an earlier deadline?
5. Does the overall budget include both attempts and backoff waits?
6. Does the operation actually observe context or an I/O deadline?
7. If a `Timer` is reused, which semantics apply based on the `go` line in `go.mod` and `GODEBUG`?
8. If a tick is dropped, does that lose a business event, or only delay a state check?

Version-dependent behavior must be checked against the current API. Do not conclude that `time.After` always retains memory until expiration, do not copy an old `Stop`/drain sequence into a synchronous timer channel without understanding its semantics, and do not treat a tick as proof that the system processed every period.

## Check your understanding

The caller sets an overall deadline of 500 ms. Each retry creates a fresh `context.WithTimeout(context.Background(), 200*time.Millisecond)`. There are at most three attempts with 50 ms between them. What can happen?

**Answer:** The caller’s deadline is not in the context tree of any attempt. Three attempts and two pauses can take up to 700 ms if each operation honors its own timeout. If an operation ignores context, it can last longer. Create one overall context from the caller first, then derive each attempt timeout from that overall context.

## Sources and scope

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.10: #75, PDF p.255 (printed p.235), on `time.Duration` units; #76, PDF pp.255–258 (printed pp.235–238), on `time.After`, repeated calls, and reusing `Timer`.
- [The `time` package documentation, Go 1.27.4](https://pkg.go.dev/time@go1.27.4) — `Duration`, monotonic clocks, `Since`/`Until`, `After`, `NewTimer`, `Timer.Stop`/`Reset`, `NewTicker`, and `Ticker.Stop`; checked 2026-11-28.
- [Go 1.23 Release Notes: Timer changes](https://go.dev/doc/go1.23#timer-changes) — the original garbage collection/channel changes and activation condition based on the main module’s `go` line.
- [Go 1.26 Release Notes: time](https://go.dev/doc/go1.26#time) — announcement that timer channels become unconditionally synchronous in Go 1.27, regardless of the module’s `go` directive.
- [Go 1.27 Release Notes: Runtime](https://go.dev/doc/go1.27#runtime) — removal of `asynctimerchan`; timer channels are always synchronous in Go 1.27.
- [`context.WithTimeout` documentation, Go 1.27.4](https://pkg.go.dev/context@go1.27.4#WithTimeout) — child timeouts do not extend parent deadlines, and callers should invoke the cancellation function when an operation finishes; checked 2026-11-28.

Mistake #76 in the book describes Go 1.15 behavior and measurements. This note keeps the scenario of repeatedly creating unexpired timers, distinguishes module-dependent behavior in Go 1.23–1.26 from the always-synchronous timer channels in Go 1.27, and updates the conclusion to the current `time` API. The JSON material begins on PDF pp.258–261 and is routed to the JSON note; it is not counted as W029 coverage. The code excerpts here are reasoned from API contracts and were not executed during writing.

