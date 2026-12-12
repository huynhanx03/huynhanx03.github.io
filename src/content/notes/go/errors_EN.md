---
title: "Errors: return values, wrapped causes, and recovery decisions"
category: "Go"
tags: ["golang", "errors", "fundamentals"]
description: "Errors tell callers which operation failed, which causes remain inspectable, and how to handle a final cleanup failure."
updated: 2026-11-15
translationKey: "go/errors"
---

An order cannot reserve the requested stock. The storage layer knows that stock is insufficient; the order layer knows which order was being processed; the caller knows whether to ask the customer to change the quantity. Good error handling carries enough information between those layers without forcing every layer to make the same decision.

In Go, ordinary failures are returned as values. This article follows a failure from its origin through wrapping and classification, then distinguishes that path from panic and recovery. It assumes functions, interfaces, and `defer`; [Interfaces](/en/notes/go/interfaces/) explains typed nil. Snippets are independent unless stated otherwise. Put function and method declarations at package scope and statements in `main`, importing `database/sql`, `errors`, `fmt`, `log`, or `net/http` where used. Comments give expected output, not executed results.

## A returned error asks the caller to decide

The predeclared `error` interface has this shape; do not redeclare it in application code:

```go
type error interface { Error() string }
```

Any suitable type with `Error() string` can describe a failure. A small operation can return an error alongside its result:

```go
func divide(a, b float64) (float64, error) {
    if b == 0 {
        return 0, errors.New("division by zero")
    }
    return a / b, nil
}

value, err := divide(10, 0)
if err != nil {
    fmt.Println("cannot calculate:", err)
    return
}
fmt.Println(value)
```

The expected output is `cannot calculate: division by zero`. `divide` returns normally with two values. It does not throw an ordinary-error exception or stop its caller. The caller checks `err` and returns from its own `main` in this snippet, so it never prints the placeholder result 0 as a valid quotient.

By convention, `error` is the last result and nil means success. The other results are usable on failure only to the extent the function's contract promises; some APIs return useful partial data, while this function does not. Go has no ordinary-error `try/catch` that removes the need to make that decision.

Start the error contract with what the caller needs to know. Suppose `Evaluate` totals a portfolio after converting each amount to a target currency. If three rates are missing, returning only the first one forces the caller to retry to discover the rest. The error-handling chapter in *Learning Test-Driven Development* sets two explicit requirements: report every missing rate pair, and do not return a `Money` value that looks valid when evaluation failed.

With that contract, first write a test for the failure result: it should list every `from->to` pair, and the caller should receive an `error` separately from the result. Because `Evaluate` changes from one result to `(Money, error)`, every call site must be updated to handle both. Only a call site with a clear guarantee that an error cannot occur should discard the error explicitly. The converter underneath must report a missing rate too. Once the failing test leads to an implementation that handles every failure and the tests pass, refactor the repeated parts without changing the contract. When `err != nil`, a caller must not use the default `Money` value as a successful total.

### One test requires `Evaluate` to report every missing rate

Keep a portfolio with three amounts—USD 1, EUR 1, and KRW 1—and ask for its total in Kalganid, a fictional currency with no configured rates. The three required lookups are `USD->Kalganid`, `EUR->Kalganid`, and `KRW->Kalganid`. If `Evaluate` stops at the first pair, the caller must fix one problem, run again, and only then see the next.

| Amount | Rate pair to look up | When the rate is absent |
| --- | --- | --- |
| USD 1 | `USD->Kalganid` | Add this pair to the missing list |
| EUR 1 | `EUR->Kalganid` | Continue and add this pair |
| KRW 1 | `KRW->Kalganid` | Continue and add this pair |

So `Evaluate` visits the entire portfolio instead of returning early. A successful conversion is added to a temporary total; a failed conversion adds its source/target pair to `failedConversions`, and the loop continues. After every amount has been checked, an empty missing list means the function returns the total and target currency with `nil`. If the list is nonempty, it discards the temporary total and returns `NewMoney(0, "")` with one `error` listing every pair. A caller must not use this `Money` as a valid result when `err != nil`; a partial calculation is not the complete total.

In the book’s Go example, `convert` returns `(float64, bool)`. The `bool` is the `ok` result from a two-value map lookup, distinguishing a present rate from an absent one; for equal currencies, it keeps the amount and returns `true`. `Evaluate` changes from one result to `(Money, error)`. The new test expects `Missing exchange rate(s):[USD->Kalganid,EUR->Kalganid,KRW->Kalganid,]`. The trailing comma appears because the example appends one after each pair; it is a detail of that example, not a format to copy into every API. The test compares the message intentionally because the requirement is for the caller to see every missing pair. If code needs stable error classification, use a sentinel or structured error type rather than parsing prose.

The new signatures make the old calls fail to compile: `convert` must return both the converted amount and whether it succeeded, while `Evaluate` must also return an error. The compiler points to every call site that needs updating. In a test that checks only a successful total, the book uses `actualValue, _` because the error is outside that test’s behavior; in an application, discard an error only when the contract guarantees it cannot occur or when ignoring it is deliberate.

After the failing test leads to green code, the book refactors its comparison helper: `assertEqual`, which took two `Money` values, now takes two `interface{}` values so it can compare both a `Money` and an `Error()` string. This refactor follows the behavior tests. Its `!=` comparison is suitable only for dynamically comparable values; the example’s `Money` contains numbers and strings, so it is comparable. An empty interface does not make this a correct general comparator for every Go type.

The book begins the JavaScript path with `assert.throws` receiving a callback that invokes the code under test; calling the code before the assertion would let the exception escape. A hard-coded special case for `Kalganid` would make only that one case green, so the narrative rejects it. Instead, `convert` returns `undefined` when a rate is absent, and `evaluate` collects all missing pairs before throwing an `Error`. The example is completed on p155; `undefined` is JavaScript’s convention, not Go’s error value.

Python expresses the same requirement with exceptions. Its test uses `assertRaisesRegex`, which matches a regular expression rather than a literal string, so the book escapes punctuation such as parentheses in the expected message. On the first run, it gets a `KeyError` for the first pair instead of the aggregate message. After `evaluate` catches `KeyError` and collects the failures, the string still differs because `KeyError` surrounds the key with single quotes. The book acknowledges that requirements can sometimes change, but here it avoids moving the goalposts to match incidental output: the code uses `f.args[0]`, the original key, then joins the keys into the required message. After collecting all pairs, it returns `Money` when there are no failures and raises an exception containing the full list. The red test exposes how the exception is represented; the implementation then changes to meet the contract. A footnote notes that a proposal for catching exceptions inside a Python lambda was rejected in 2014; this is historical context for the book’s Python example, not a Go error convention.

At the final checkpoint, Chapter 10 marks the Error Wish List complete but leaves two design items open: improve the exchange-rate implementation and allow rates to be changed. The JavaScript path also reveals that both `convert` and `evaluate` construct the same conversion key, so removing that duplication is added to the refactoring list. The missing-rate behavior is implemented; the structure for representing and changing rates is not finished. The book says the chapter’s code is on branch `chap10` and gives a local commit command; both describe the book’s example repository, not actions to run in this repository.

## Give failure an identity when callers need to recognize it

A **sentinel** is a particular error value that represents a recognizable condition:

```go
var ErrOutOfStock = errors.New("out of stock")

func reserve(available, requested int) error {
    if requested > available {
        return ErrOutOfStock
    }
    return nil
}

err := reserve(2, 3)
if err != nil {
    err = fmt.Errorf("order A17: %w", err)
}
fmt.Println(err) // order A17: out of stock
fmt.Println(errors.Is(err, ErrOutOfStock)) // true
```

This example assumes non-negative quantities and only checks availability; it does not mutate an inventory or implement an atomic reservation. Requesting 3 when 2 are available returns the sentinel. The next layer adds the order ID using `%w`, creating an error that preserves its underlying cause.

The outer error is a new value, so `err == ErrOutOfStock` is false after wrapping. Its message also contains more text. `errors.Is` follows the preserved error relationship and recognizes the sentinel. Comparing `Error()` strings would instead make business logic depend on wording, punctuation, and added context.

Another condition can have its own sentinel, such as `var ErrInvalid = errors.New("invalid input")`. The choice should reflect distinctions callers actually need. A human-readable message alone may suffice for a failure that no caller needs to classify.

The standard library also has sentinels for outcomes callers need to recognize: `sql.ErrNoRows` means a query found no matching row, while `io.EOF` means there is no more input to read. If a layer adds context with `%w`, use `errors.Is` instead of direct equality:

```go
err := fmt.Errorf("find customer: %w", sql.ErrNoRows)
fmt.Println(err == sql.ErrNoRows) // false
fmt.Println(errors.Is(err, sql.ErrNoRows)) // true
```

These sentinels do not mean the same thing: no matching row may be a valid business result, while `io.EOF` usually signals the end of a stream. `io.EOF` also has a special contract: a reader must return `io.EOF` itself, not wrap it, and callers may compare it with `==`. If a structured stream ends unexpectedly, use `io.ErrUnexpectedEOF` or a richer error. A connection failure or another read error needs its own classification; do not turn it into “no data” just because it occurred during the same operation.

A useful convention is to use sentinels for expected situations callers are meant to recognize, such as no rows or no items. An error type with fields often fits an unexpected failure whose details vary by occurrence. This is a common design approach, not an absolute boundary: the important question is which contract stays stable and which distinctions callers need.

## Add structured data when a category is not enough

A validation failure needs to identify which input should be corrected:

```go
type ValidationError struct {
    Field string
    Reason string
}
func (e *ValidationError) Error() string {
    return fmt.Sprintf("%s: %s", e.Field, e.Reason)
}

err := fmt.Errorf("load account: %w", ErrInvalid)
fmt.Println(errors.Is(err, ErrInvalid)) // true

err = fmt.Errorf("create user: %w", &ValidationError{
    Field: "email", Reason: "missing",
})
var validation *ValidationError
if errors.As(err, &validation) {
    fmt.Println(validation.Field) // email
}
```

This snippet reuses `ErrInvalid` above. `ValidationError` provides a readable message through `Error`, while its fields give code information it can use without parsing that message. Other structured errors may carry codes or timestamps when the application needs them.

`errors.Is` asks whether an error matches a target condition. It can follow wrappers and consult a custom `Is(error) bool` method; it is not a general type check. `errors.As` finds an error assignable to the requested target type and stores it in the target variable. Here `validation` has type `*ValidationError`, so `&validation` gives `As` a place to write that pointer. It does not convert arbitrary errors into `ValidationError`.

One easy case to mistake is a nil pointer stored in an interface:

```go
func invalidInput() error {
    var detail *ValidationError
    return detail
}

err := invalidInput()
fmt.Println(err == nil) // false
```

An `error` stores both a dynamic type and a dynamic value. Here the dynamic type is `*ValidationError` and the dynamic value is a nil pointer; because the interface has a type, `err == nil` is false. The caller thinks there is an error and may call `Error`, but the current method dereferences the nil pointer. On success, return the `nil` literal, not a typed nil. This is the same typed-nil mechanism explained in more depth in [the interfaces note](/en/notes/go/interfaces/).

After an error is wrapped, `switch err.(type)` checks only the outer error's type. If a lower layer returns `*ValidationError` and an upper layer wraps it, the type-switch case no longer matches. Use `errors.As` to find a type in the error chain or tree.

### Classify an error after it has been wrapped

Suppose the application has a stable `DependencyUnavailableError` type, and a use case adds the operation name with `%w`. A handler's type switch sees the outer wrapper and can miss the type inside it. `errors.As` walks the error chain and retrieves the type the handler needs:

```go
type DependencyUnavailableError struct{}

func (e *DependencyUnavailableError) Error() string {
    return "a required dependency is unavailable"
}

type InvalidIDError struct{}

func (e *InvalidIDError) Error() string { return "invalid ID" }

func responseStatus(err error) int {
    if err == nil {
        return http.StatusOK
    }
    var invalidID *InvalidIDError
    if errors.As(err, &invalidID) {
        return http.StatusBadRequest
    }
    var unavailable *DependencyUnavailableError
    if errors.As(err, &unavailable) {
        return http.StatusServiceUnavailable
    }
    return http.StatusInternalServerError
}

func main() {
    unavailable := fmt.Errorf("load transaction: %w", &DependencyUnavailableError{})
    invalidID := fmt.Errorf("parse transaction ID: %w", &InvalidIDError{})
    unexpected := errors.New("unexpected failure")
    fmt.Println(responseStatus(unavailable)) // 503
    fmt.Println(responseStatus(invalidID))   // 400
    fmt.Println(responseStatus(unexpected))  // 500
}
```

This example assumes `DependencyUnavailableError` is a stable contract owned by the application. An unrecognized error maps to 500; only a confirmed input error maps to 400. Another application may need different mappings. “Transient” does not prove the operation never happened, authorize a retry, or mean every network error becomes 503. An adapter should translate driver-specific errors into an appropriate domain/API type; the handler should not depend on driver types or classify by message text.

Current documentation also provides `errors.AsType[T](err)`, added in Go 1.26. When retrieving a concrete error type and the project’s minimum Go version is at least 1.26, it returns the matching value and a boolean directly; `errors.As` remains useful for interface targets or older supported versions. There is no need to raise a project’s Go version just to change this syntax.

## Preserve a cause deliberately

`fmt.Errorf("create user: %w", err)` preserves a link for unwrapping and inspection. Using `%v` produces text without that unwrap link. This difference is part of the API: if callers can discover a storage-specific sentinel through wrapping, they may begin to depend on it. Expose causes that are appropriate for callers to know, or translate them into an error contract owned by the current layer.

Choose how to return the error based on what the caller is allowed to know:

| What does the caller need? | How to return it | What the caller receives |
| --- | --- | --- |
| No extra context or classification | `return err` | The existing error; no additional layer |
| Context and permission to inspect the cause | `fmt.Errorf("load account: %w", err)` | New text and the ability to use `errors.Is`/`errors.As` on the underlying cause |
| More text while hiding an internal type/value | `fmt.Errorf("load account: %v", err)` or a domain error without `Unwrap` | Only the error at the current boundary; the internal cause is not inspectable |
| A stable condition or structured data | A sentinel or error type with fields | A published distinction; add `Unwrap` only if the underlying cause is part of the contract |

Wrapping can both add context and mark a specific condition, such as wrapping `ErrNotFound` for `errors.Is` to recognize. Either way, the underlying cause becomes something callers may rely on. If that is not an API commitment, translate the error into a type owned by the domain instead of exposing an implementation detail.

A package containing every sentinel and error type for every feature can also become a shared dependency hub: unrelated packages must import it, and a change there can affect the whole system. *Clean Code* explains how this pressure can weaken the error contract: its C example uses one shared `error.h` included by every module; in older build systems, adding a code could trigger a full rebuild, so programmers were reluctant to add new codes and sometimes reused old ones with a different meaning. A Java enum can reduce how many classes need recompilation, but many classes still depend on the same catalog.

Go has a shared `error` interface, while concrete error values and types can live beside the domain that owns them. Implicit interface satisfaction does not require putting every error in one central package. If many domains must import an `errors` package containing every sentinel, the dependency hub still exists even when builds are faster. Keep local errors near the code that creates them; share them only when they form a stable contract between domains. Callers can recognize a condition with `errors.Is` or retrieve a concrete type with `errors.As` without requiring a system-wide catalog. Do not build a generic “error manager” just to collect every failure in one place.

Several layers can each add useful context while leaving handling to the boundary:

```go
err := error(&ValidationError{Field: "email", Reason: "missing"})
err = fmt.Errorf("create user: %w", err)
err = fmt.Errorf("submit signup: %w", err)

var validation *ValidationError
if errors.As(err, &validation) {
    fmt.Println("please correct", validation.Field) // please correct email
}
```

`As` walks through the two wrappers to the validation error. Each layer contributes the operation it understands; none has to log merely because it returns an error. The final handler can log the full context once and present an appropriate response.

`errors.Is`, `errors.As`, and `%w` wrapping were introduced in Go 1.13. Since Go 1.20, `errors.Join` can combine failures into an error with multiple children. Inspection therefore works on error trees as well as linear wrapping chains. `Is` and `As` inspect branches; do not assume that repeatedly calling the single-error `errors.Unwrap` traverses every joined error. The [errors package documentation](https://pkg.go.dev/errors) describes these traversal rules.

## Choose a response from the operation's meaning

The same error value can lead to different decisions at different boundaries:

| Decision | When it fits | What the caller must establish |
| --- | --- | --- |
| Propagate | Another layer knows what failure means to the user or business operation | Add useful context and preserve the appropriate cause |
| Retry | The condition may be temporary and repeating the operation is safe | Bound attempts or total time, use backoff, and respect cancellation |
| Terminate | The program cannot proceed, for example without mandatory configuration | Let the program boundary decide and finish necessary cleanup |
| Log and continue | A valid fallback or partial outcome is acceptable | Make that outcome explicit and avoid duplicate logs |

A timeout during payment does not establish that payment failed to occur. The server may have acted before its response was lost. Retrying blindly could charge twice. Safe retries depend on operation semantics, idempotency mechanisms, and known external state, rather than matching a word such as “timeout” in the error message.

Likewise, “out of stock” does not automatically justify a retry. State may not change within a useful period, and business rules may require a different quantity. A library should normally return the failure instead of calling `os.Exit`, because the program owns the termination decision. `os.Exit` does not run deferred functions; perform required cleanup before exiting. Logging is most useful at the layer that finally handles the failure, where the outcome is known.

### Handle an error once, and make ignoring it explicit

Logging is one way to handle a failure; returning an error passes responsibility to the caller. If a validation layer logs details and an HTTP layer logs the same error again, one failure creates duplicate lines. With concurrent requests, those lines can also be separated by other log entries. Usually, let a lower layer return the error, let middle layers add context with `%w`, and let the layer deciding the final outcome log it. Add an intermediate log only when that layer actually handles part of the failure that the outer layer cannot record.

Sometimes the contract allows an error to be ignored, for example for a best-effort notification with a separate retry mechanism. Make that choice visible at the call site:

```go
_ = notify()
```

Assigning to the blank identifier does not change runtime behavior, but tells readers that this was deliberate. If a comment is needed, explain why losing the notification is acceptable; a comment that only repeats “ignore error” adds no information. Ignoring an error should be a reasoned choice, not a way to silence a warning.

## Cleanup failures in `defer` are part of the contract

`defer rows.Close()` ensures that `Close` is called, but discards any error it returns. That may be acceptable for some read-only resources; for a buffered writer, an error during close can mean the operation did not finish as the caller expected. Decide whether the primary operation error or the cleanup error takes precedence, or whether both should be preserved.

With `database/sql.Rows`, after `Next` returns false, check `Rows.Err()` to distinguish normal exhaustion from an iteration failure. Rows close automatically when iteration finishes; `Close` is idempotent and does not change `Rows.Err()`. A driver error returned by `Close` may still matter, especially for a batch that both reads and writes. `defer` protects the resource lifetime but does not handle the cleanup error for you.

A named result lets a deferred closure update `err` before the function returns, but a bare `err = w.Close()` is unsafe: a successful close can erase an earlier write/read failure, while a failed close can replace the primary cause. A `return closeErr` inside the closure also returns only from that closure; it does not return the error from the enclosing function. Check the existing `err` first, then choose a clear contract: preserve both with `errors.Join`, prioritize the operation error and report cleanup separately, or intentionally discard the cleanup error.

The example below owns a writer and closes it after exactly one write. `n` is the number of bytes accepted by `Write`; a distinct error type lets the caller recognize a cleanup failure:

```go
type CleanupError struct{ Err error }

func (e *CleanupError) Error() string { return "close output: " + e.Err.Error() }
func (e *CleanupError) Unwrap() error { return e.Err }

func writeAndClose(w io.WriteCloser, data []byte) (n int, err error) {
    defer func() {
        closeErr := w.Close()
        if closeErr == nil {
            return
        }
        cleanupErr := &CleanupError{Err: closeErr}
        if err == nil {
            err = cleanupErr
            return
        }
        err = errors.Join(err, cleanupErr)
    }()

    n, err = w.Write(data)
    if err == nil && n != len(data) {
        err = io.ErrShortWrite
    }
    if err != nil {
        err = fmt.Errorf("write output: %w", err)
    }
    return n, err
}
```

Import `errors`, `fmt`, and `io`; assume `w` contains a usable writer, not a nil interface or typed-nil pointer, and ownership is transferred to this function. `return n, err` assigns the named results before handing them back, then the deferred closure runs. The `io.Writer` contract requires an error when `n < len(data)`; the code also turns a contract-violating short write with no error into `io.ErrShortWrite`. It performs one write and does not retry. If writing succeeds but closing fails, the caller receives the number of bytes `Write` accepted along with a `CleanupError`; that does not prove the data is durable at its destination. If both `Write` and `Close` fail, `errors.Join` preserves both for `errors.Is` and `errors.As` inspection.

The caller can distinguish a cleanup failure without parsing the message:

```go
n, err := writeAndClose(w, payload)
if err != nil {
    var cleanupErr *CleanupError
    if errors.As(err, &cleanupErr) {
        fmt.Println("cleanup failed after", n, "bytes were accepted")
    }
}
```

If only the write fails, the result does not contain `CleanupError`. If only closing fails, `n` still tells how many bytes the writer accepted before close. If both fail, the error tree contains both the write failure and cleanup failure. The right priority depends on the contract: a close error must not overwrite the original write error as though the main operation had succeeded. Do not discard a `Close` error when it could affect data or resource state.

## Panic unwinds execution; recover belongs at a boundary

A panic follows a different control path from returning an error:

```go
func boundary() {
    defer func() {
        if value := recover(); value != nil {
            log.Printf("panic: %v", value)
        }
    }()
    panic("unexpected state")
}
```

Import `log` for this function. Calling `boundary` causes a panic, begins unwinding that goroutine's call stack, and runs deferred functions along the way. The directly deferred function calls `recover`, obtains the panic value, and logs it. The logging prefix can vary. Once recovery finishes, `boundary` returns; execution does not resume at the statement following `panic`.

Use `panic` for a condition that truly cannot continue, commonly a programmer error such as an invalid status code or failure to initialize a mandatory dependency. For example, a regular expression fixed in source may use `regexp.MustCompile`: an invalid pattern is a broken program assumption, so the package panics during initialization. For a pattern from configuration or external input, use `regexp.Compile` to return an error so the caller can correct it or report the problem. Network failures, missing files, invalid requests, and business conditions are usually not reasons to panic.

Even when an application cannot run without a mandatory dependency, a constructor or startup step that returns an error often lets `main` choose clearly how to stop, log, and clean up. Use panic only when the initialization invariant truly cannot be met; do not make every startup error panic by default.

Recovery only works when `recover` is called directly by a deferred function on the panicking goroutine. A recover in `main` cannot catch another goroutine's panic, and moving the actual `recover()` call into an ordinary helper called by the defer does not meet that direct-call requirement.

This snippet demonstrates the mechanism, not a default wrapper for every function. Expected failures such as invalid input, missing files, and timeouts normally belong in returned errors. A controlled recovery boundary needs a plan for logging, stack traces, and the failed operation's outcome; swallowing the panic and reporting success hides the failure. Recovery also does not roll back state changes made before the panic. Some fatal runtime errors cannot be recovered like ordinary panics.

## Trace the failure to a decision

**1.** `Evaluate` finds three missing rates in a portfolio. What should its error contract return, and how should the caller use the `Money` result?

**2.** The reservation error has been wrapped with `order A17`. Which check should identify stock shortage, and why does direct equality fail?

**3.** A handler needs the invalid field name from an error wrapped twice. Should it use `Is` or `As`, and where should it log the failure?

**4.** `Write` accepts every byte, but `Close` returns an error. What can the caller conclude from `n` and `err`?

**5.** A goroutine sends a payment request and gets a timeout. Is retrying justified by that fact alone?

**Answers:**

1. Return an error listing all three `from->to` pairs, and do not present an incomplete total as a successful `Money`. The caller should use the business result only when `err == nil`.
2. Use `errors.Is(err, ErrOutOfStock)`. The outer wrapper is a different error value, but retains the sentinel as a cause.
3. Use `As` with `var validation *ValidationError` and `&validation`, then read `validation.Field` if the match succeeds. Log at the layer that handles the outcome, typically once with the accumulated context; intermediate layers can return contextual errors.
4. `n` tells how many bytes the writer accepted; `err` reports cleanup failure. The caller can recognize `CleanupError` with `errors.As`. A close error does not prove the bytes were durably stored, and it does not erase a write error if both occurred.
5. No. Establish whether the first request could already have taken effect and whether repeating it is safe. Use a suitable idempotency or reconciliation design as required, plus bounded time and attempts if retrying is allowed.

## References

- Robert C. Martin, *Clean Code*, 2nd ed., Chapter 8, “Function Heuristics,” PDF pp.197–198 — error catalogs, build coupling, and the dependency-magnet risk; examples are adapted to Go package boundaries.
- [The `error` interface](https://pkg.go.dev/builtin#error) and [errors package](https://pkg.go.dev/errors) — Go's error contract and caller-side classification.
- [errors package](https://pkg.go.dev/errors) — matching, extraction, joining, and traversal; `AsType` is available from Go 1.26.
- [Working with errors in Go 1.13](https://go.dev/blog/go1.13-errors) — wrapping and API decisions.
- [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — `%w` and error unwrapping.
- [regexp.Compile and regexp.MustCompile](https://pkg.go.dev/regexp#Compile) — return an error for an invalid pattern or panic for an invalid fixed pattern.
- [database/sql.Register](https://pkg.go.dev/database/sql#Register) — cases where driver registration panics.
- [database/sql.ErrNoRows](https://pkg.go.dev/database/sql#ErrNoRows) and [io.EOF](https://pkg.go.dev/io#EOF) — a query-result sentinel and stream-termination contract; `io.EOF` must not be wrapped.
- [database/sql.Rows.Close and Rows.Err](https://pkg.go.dev/database/sql#Rows.Close) — row closure, automatic close at exhaustion, and iteration errors.
- [io.Writer and io.WriteCloser](https://pkg.go.dev/io#Writer) — bytes accepted and write/close contracts.
- [Go specification: defer and handling panics](https://go.dev/ref/spec#Defer_statements) — defer order, named results, and panic/recover semantics.
- [Go Code Review Comments: PanicAndRecover](https://go.dev/wiki/CodeReviewComments#PanicAndRecover) — panic does not replace errors for ordinary control flow.
- [os.Exit](https://pkg.go.dev/os#Exit) — termination without running defers.
- James W. Grenning, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, chapter 10 “Error Handling,” PDF pp.147–160 — defining an error contract, propagating it through signatures, and completing tests through Red–Green–Refactor. The JavaScript and Python examples illustrate the same requirements; their syntax is not applied to Go.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 7 “Error management,” PDF pp.163–181 — panic, wrapping, `Is`/`As`, handling once, intentional ignoring, and errors from `defer`.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 6 #45, PDF pp.153–156 — typed nil in an error interface; the full explanation is in [the interfaces note](/en/notes/go/interfaces/).
