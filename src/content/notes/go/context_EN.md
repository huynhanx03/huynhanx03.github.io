---
title: "Context: cancellation, deadlines, and request-scoped data"
category: "Go"
tags: ["golang", "context", "advanced", "fundamentals"]
description: "Context carries cancellation, deadlines, and request-scoped data across function calls. It does not kill goroutines, join workers, or replace ordinary business parameters."
updated: 2026-11-08
translationKey: "go/context"
---

An HTTP handler starts a database query and calls another service. Halfway through, the client disconnects. Those downstream operations need a way to learn that the request no longer needs their results, even though they are several function calls away from the handler.

`context.Context` carries that lifetime information through the call chain: cancellation, deadlines, and data scoped to the request. Each operation must still cooperate. A context does not kill a goroutine or wait for it to stop.

This lesson assumes functions, [Goroutines](/en/notes/go/goroutines/), and channel receives. Snippets are independent; add imports for the packages used and place declarations outside `main`. Expected results are deductions from API contracts, not timing measurements.

## Pass the caller's lifetime into downstream work

Consider a handler calling `lookup(ctx, id)`, which in turn calls a database. Passing the handler's `r.Context()` through both layers lets a client disconnect or an earlier deadline reach the database operation. Creating `context.Background()` in the middle severs that cancellation path.

`Background` is an empty root context without values, cancellation, or a deadline. It is useful at startup or when establishing a new top-level lifetime. `TODO` behaves similarly but documents that the correct context has not yet been chosen. Neither should silently replace a request context. Never pass nil in place of a context; use an appropriate root when there truly is no caller context.

The shared interface exposes four questions an operation can ask:

```go
type Context interface {
    Deadline() (time.Time, bool)
    Done() <-chan struct{}
    Err() error
    Value(key any) any
}
```

`Deadline` reports a time and whether there is a limit. `Done` returns a channel that closes on cancellation or deadline expiry; it can be nil for a context that cannot be canceled. `Done` may close asynchronously after the cancel function returns, so calling cancel is not a barrier. `Err` is nil until cancellation is observed, then reports `context.Canceled` or `context.DeadlineExceeded`. `Value` retrieves data associated with a key, returning nil when none exists.

The same context can be used concurrently by many goroutines. That protects the context's methods, not arbitrary mutable objects stored inside it. A pointer obtained through `Value` still needs an ordinary ownership or locking rule.

## Derive a shorter lifetime without replacing the caller's

Suppose the request has a ten-second budget, but a database lookup should get at most two seconds:

```go
func query(ctx context.Context, db *sql.DB) (string, error) {
    ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
    defer cancel()
    var name string
    err := db.QueryRowContext(ctx,
        "SELECT name FROM users WHERE id = ?", 1).Scan(&name)
    return name, err
}
```

Import `context`, `database/sql`, and `time`. The database handle comes from the caller; adapt the `?` placeholder to the driver. `WithTimeout` returns a child context and a function for canceling that child. The query uses the child, so either its own timeout or the parent's earlier cancellation can end its budget.

A child cannot extend an earlier parent deadline. If only half a second remains upstream, this function does not gain two fresh seconds. Canceling the child leaves the parent and sibling operations alone; canceling the parent propagates to all its descendants.

`WithDeadline` takes an absolute time instead of a duration. `WithCancel` adds a manual cancellation point without adding a deadline. Their returned cancel functions can be called more than once safely. Defer cancellation promptly after successful creation so early returns release applicable timers and parent-child links rather than leaving them until the deadline or parent cancellation. The book describes `WithTimeout` as creating its own goroutine; that is not a public contract. The current source represents a deadline with `timerCtx` and a callback from `time.AfterFunc`, so do not infer that each timeout always owns one fixed goroutine.

A deadline is a signal, not a guarantee that the function returns at the exact deadline. The database driver and underlying operation must support cancellation. `WithTimeout` does not launch a goroutine around the query, force a blocked driver to unwind, or roll back arbitrary side effects.

### Trace a request canceled while waiting on a database

Assume middleware gives the request a 900 ms deadline. The handler calls the `query` function above, whose database child has its own two-second timeout. `net/http` does not give every handler the same automatic deadline budget; this example explicitly assumes middleware created the parent's deadline.

| Time | Event | Effect on the work |
| --- | --- | --- |
| `t=0` | The handler starts; the parent's deadline is `t=900 ms`. | The child is created with a two-second timeout, but its effective deadline cannot be later than `t=900 ms`. |
| `t=100 ms` | The handler is waiting in `QueryRowContext`. | The request is still active, so the database operation may continue. |
| `t=250 ms` | The client closes the connection. | The incoming request context is canceled, and cancellation propagates to the child. If the driver supports contexts, the query can stop and return an error. |
| After `query` returns | `defer cancel()` runs. | The child is released; this does not cancel the parent or sibling operations. |

This is one possible execution, not a promise that a driver returns immediately or uses one exact error value. If the client stays connected, the parent's 900 ms deadline still wins over the child's two-second timeout. If the parent has no deadline, the child's two seconds provide its own limit. The handler must still decide how to handle the error and rely on the database transaction's contract for rollback.

## Custom work needs explicit cancellation points

A context-aware wait can listen for time and cancellation together:

```go
func wait(ctx context.Context, delay time.Duration) error {
    timer := time.NewTimer(delay)
    defer timer.Stop()
    select {
    case <-timer.C:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}
```

This function needs `context` and `time`. If cancellation arrives while the timer is pending, the second case lets the function stop waiting. If both are ready, either may win. Case order does not prioritize cancellation, and a previously canceled context does not automatically forbid every later side effect.

A CPU loop must check cancellation at suitable intervals; choosing the interval trades checking overhead against response time. A blocking I/O call needs a context-aware or deadline-capable API. Checking `ctx.Err()` immediately before a non-cancellable call does not make that call interruptible once it starts. Context is also not a transaction rollback mechanism: use the operation's own transactional guarantees when they are required.

Channel sends and receives are also blocking points in code you own. Put `ctx.Done()` in the same `select` when the caller must be able to cancel while a channel is not ready:

```go
func send(ctx context.Context, out chan<- int, value int) error {
    select {
    case out <- value:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}

func receive(ctx context.Context, in <-chan int) (int, error) {
    select {
    case value, ok := <-in:
        if !ok {
            return 0, io.EOF
        }
        return value, nil
    case <-ctx.Done():
        return 0, ctx.Err()
    }
}
```

The fragment needs `context` and `io`. A receive from a closed channel returns `ok == false`; this example turns that state into `io.EOF`. The send channel must stay open while senders use it: putting a send and `Done` in a `select` does not prevent a panic if another goroutine closes the channel. If communication and cancellation are both ready, `select` may choose either; cancellation has no priority. The `select` provides an exit from this wait, but it does not cancel earlier work or guarantee that later side effects are suppressed.

## Requesting a stop and confirming a stop are separate steps

Suppose the owner needs to release resources only after a worker's cleanup. It needs a completion signal in addition to cancellation:

```go
ctx, cancel := context.WithCancel(context.Background())
done := make(chan struct{})

go func() {
    defer close(done)
    <-ctx.Done()
    // Finish any owned cleanup before returning.
}()

cancel()
<-done
fmt.Println(ctx.Err()) // context canceled
```

The worker owns `done` and closes it after cleanup; in this example, it has no work left after that point. `cancel()` requests a stop; `<-done` waits for that completion signal. It confirms the worker has finished the work covered by the signal, not the instant the runtime reclaims the goroutine. Cancellation may happen before the goroutine starts waiting, which is fine: receiving from the already-closed `Done` proceeds when the worker runs. No sleep is needed to guess whether it is ready.

A real worker must arrange the same cooperation around all work it performs. This example does not imply every blocking function can be interrupted. Waiting for completion may itself take time if cleanup is slow or a dependency ignores cancellation.

## Add request metadata without hiding required arguments

A request ID is useful across logging and service layers, while it is not the central business input to each function. A private key type keeps that metadata separate from keys defined by other packages:

```go
type requestIDKey struct{}

func withRequestID(ctx context.Context, id string) context.Context {
    return context.WithValue(ctx, requestIDKey{}, id)
}
func requestID(ctx context.Context) (string, bool) {
    id, ok := ctx.Value(requestIDKey{}).(string)
    return id, ok
}
```

`WithValue` creates a child wrapper; it does not mutate the parent. Looking up the same key in the child finds its nearest value, which shadows a parent value with that key. The accessor keeps the type assertion in one place and lets callers handle absence explicitly.

Keys must be comparable. Two `requestIDKey{}` values in this package intentionally compare equal, so writing with one and reading with another works. An unexported struct does not make every instance a unique key. For different metadata items, use different private types or distinguish their values deliberately; avoid built-in string keys that unrelated packages might also choose.

Request IDs, tracing metadata, and request principals are reasonable uses. Required business inputs and dependencies such as a database client belong in typed parameters or explicit service fields. Hiding them behind `Value` turns missing arguments into runtime surprises. Concurrent context access also does not make a stored mutable object immutable. Do not log secrets just because they are available through a context.

### Carry request metadata through HTTP middleware

A middleware can derive a context, attach request-scoped metadata, and pass a request carrying that context to the next layer:

```go
type validHostKey struct{}

func isValidHost(ctx context.Context) bool {
    valid, _ := ctx.Value(validHostKey{}).(bool)
    return valid
}

func checkHost(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        ctx := context.WithValue(r.Context(), validHostKey{}, r.Host == "example.com")
        next.ServeHTTP(w, r.WithContext(ctx))
    })
}
```

The fragment needs `context` and `net/http`. Each `WithContext` call returns a shallow copy of the request with the new context; it does not mutate the original request. Inner middleware and the handler read the metadata through `r.Context()`. With several layers, each can wrap the next and pass along the request enriched so far; a private typed key prevents an unrelated package from accidentally looking up the same value.

## Detach only work that may outlive the HTTP response

Suppose a handler finishes its business operation and wants to publish an event before responding, without making the client wait for the publisher. If the publishing goroutine keeps using `r.Context()`, it still belongs to the request: a server request context is canceled when the connection closes, an HTTP/2 request is canceled, or `ServeHTTP` returns. Publishing can therefore race with handler completion and be canceled as soon as the synchronous part is done.

Only after the business operation succeeds, and only when policy says the event must be sent even after the response, should we detach the publisher's context:

```go
func publishAfterResponse(ctx context.Context, pub Publisher, event Event) {
    go func(parent context.Context, event Event) {
        publishCtx, cancel := context.WithTimeout(
            context.WithoutCancel(parent), 2*time.Second)
        defer cancel()
        if err := pub.Publish(publishCtx, event); err != nil {
            log.Printf("publish event: %v", err)
        }
    }(ctx, event)
}
```

`Publisher`, `Event`, and the logger belong to the application; the fragment also needs `context`, `log`, and `time`. `WithoutCancel` keeps values such as a trace ID but does not keep the request's deadline, `Done`, `Err`, or cause. The new child timeout bounds this publish attempt. The event passed to the goroutine must be a safe snapshot; do not retain a pointer to the request or mutable data the handler may still change.

In the book's #61 example, the author implements a custom `Context` wrapper to remove cancellation while preserving `Value`. Since Go 1.21, `context.WithoutCancel` provides that boundary in the standard library; the application still has to choose the new time budget.

| Condition | Context decision | Expected result |
| --- | --- | --- |
| The client disconnects while the handler is waiting on the database. | Keep `r.Context()` on the query. | The dependency is told the caller no longer needs the result; the operation must cooperate to stop. |
| The business operation succeeds, and policy requires sending its event even after the response. | Detach only the publisher's context, keep needed metadata, and add a finite timeout. | Writing the response does not itself cancel this publish attempt; the publish still has a time limit. |
| The publisher ignores the timeout or the process is shutting down. | Do not treat `WithoutCancel` as lifecycle management. | An application-owned worker must be canceled and awaited at shutdown; work that must survive a crash needs a durable queue or outbox. |

Do not detach the entire request from cancellation just to avoid one dependency error. Choose the business commit point after which a side effect may intentionally live independently; before that point, caller cancellation still matters.

## Preserve the reason for cancellation when useful

Sometimes callers need both a standard cancellation category and the specific reason work stopped:

```go
ctx, cancel := context.WithCancelCause(parent)
cancel(errors.New("upstream unavailable"))
fmt.Println(ctx.Err())          // context canceled
fmt.Println(context.Cause(ctx)) // upstream unavailable
```

The fragment assumes a `parent` context and imports `context`, `errors`, and `fmt`. `WithCancelCause` and `Cause` arrived in Go 1.20. `Err` remains the standard category used by ordinary cancellation handling, while `Cause` provides richer failure information. The first cancellation of a context or an ancestor establishes its cause: if the parent is canceled first, the child gets that cause; if the child is canceled first, its own cause remains even if the parent is canceled later.

Go 1.21 added `WithTimeoutCause` and `WithDeadlineCause` to set a cause when their time limit expires. Their returned `CancelFunc` does not accept an error argument and does not set the configured timeout cause. `WithoutCancel`, also added in 1.21, retains values while removing the parent's deadline, cancellation, `Done`, `Err`, and cause. Because `Done()` is nil, a select case receiving from it is disabled; create a new timeout/cancel scope if detachment is intentional. Detaching every inconvenient operation can turn abandoned requests into unbounded background work.

## The implementation explains why cleanup and shallow chains help

```text
backgroundCtx / todoCtx → emptyCtx
cancelCtx: parent | done | children | error/cause
  └─ timerCtx: deadline | timer
valueCtx: parent | key | value

cancel(parent) → children → descendants
Value(key) → this wrapper → parent → root
```

This is a source-reading model, not the public struct layout. The source checked on 2026-10-31 uses an `emptyCtx` based on `struct{}`; `Background` and `TODO` are separate wrapper types that both embed it. Historical integer descriptions no longer describe that source.

Cancelable contexts track child relationships so cancellation can propagate downward. Calling cancel releases applicable links and stops timers; this is why ignoring a cancel function can retain resources even after the operation has returned. Value wrappers are searched toward the root rather than kept in one central map. Deep chains can increase lookup work, which is another reason to keep context values purposeful.

## Make lifetime visible in API design

Put `ctx context.Context` first in the parameter list and propagate it to operations belonging to the same request. Accept a context for each operation rather than reusing an already-canceled one. Long-lived service structs should normally hold dependencies, while each method receives its caller's context.

Avoiding contexts in structs is design guidance that prevents lifetime ambiguity, not a compiler restriction. Historical APIs such as `http.Request` have specific reasons for carrying one. When considering an exception, the useful question is whether callers can tell which operation and lifetime the stored context belongs to.

## Predict before reading the answers

1. A parent has 300 ms remaining; a child uses a two-second timeout. Which budget constrains the operation? Does canceling the child stop a sibling?
2. Why can a query ignoring context continue after the deadline? Does `cancel()` prove the worker has finished?
3. Do two `requestIDKey{}` values in the example refer to different keys? What changes if another package defines its own type with that spelling?

**Answers:**

1. The earlier parent deadline constrains it. Child cancellation affects that child and descendants, not its parent or siblings.
2. Cancellation must be observed by the operation; context cannot forcibly unwind arbitrary code. A separate completion signal or WaitGroup is needed to prove exit and cleanup.
3. They compare equal within this package-defined type. Another package's separately defined type is distinct, which prevents that accidental collision.

## References

- **Book source:** Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, #60, printed pp. 186–192 (PDF pp. 206–212); #61, printed pp. 193–196 (PDF pp. 213–216).
- [context package](https://pkg.go.dev/context) — methods, derivation, causes, and concurrent-use contracts.
- [Go 1.20 release notes](https://go.dev/doc/go1.20) and [Go 1.21 release notes](https://go.dev/doc/go1.21) — when causes, `WithoutCancel`, and timeout causes were added.
- [`http.Request.Context`](https://go.dev/src/net/http/request.go) — incoming server request cancellation conditions.
- [`http.Request.WithContext`](https://go.dev/src/net/http/request.go) — creates a shallow request copy carrying the new context for middleware to pass downstream.
- [Context and structs](https://go.dev/blog/context-and-structs) — API lifetime design and historical exceptions.
- [Context implementation](https://go.dev/src/context/context.go) — implementation model, checked on 2026-10-31.
