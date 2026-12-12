---
title: "Deadlines, retries, and circuit breakers in gRPC"
category: "Network"
tags: ["grpc", "deadline", "retry", "circuit-breaker", "distributed-systems"]
description: "Follow one time budget across RPCs, understand cancellation and uncertain outcomes, and combine retries, circuit breakers, and typed gRPC errors."
updated: 2026-11-28
translationKey: "network/grpc-deadlines-cancellation-and-retries"
---

An order request calls the Inventory service and then Payment. Either service may be slow, fail, or finish its work while the response is lost. If the client gives every RPC a fresh timeout, the whole request can take longer than the user will wait. If the client retries every error, it may charge a card twice.

A resilient design follows one **shared time budget**, propagates cancellation to downstream work, retries only when the operation and remaining budget allow it, and limits pressure on an unhealthy dependency. This note connects [the lifecycle of a gRPC call](/en/notes/network/grpc-call-lifecycle-metadata-and-status/) with [the boundary between communication failures and business outcomes](/en/notes/network/api-communication/).

## A deadline limits how long an operation waits

A **timeout** is a duration, such as three seconds. A **deadline** is the final time at which a caller is willing to wait. An RPC started at 10:00:00 with a three-second timeout has a 10:00:03 deadline.

gRPC sets no deadline by default. Without one, a client may wait indefinitely when a backend hangs. A caller should choose a deadline based on observed latency and the time for which the user or upstream work still needs a useful result.

An expired deadline means the caller stopped waiting on time. It does **not** prove the server never received the request, ran no handler, or wrote no data. A deadline bounds waiting; it is not a transaction around the system.

When Inventory is slow, the Order service holds goroutines, connection slots, and queue capacity for longer. As requests accumulate, Order can run out of workers too; upstream services keep waiting, and latency spreads into a **cascading failure**. A deadline limits how long one request occupies resources; cancellation can stop work that is still cancellable; retries need a budget; a circuit breaker stops sending more calls to an unhealthy dependency.

The book illustrates both a complete failure, where a service cannot reach its database, and a partial failure, where latency exceeds a commitment. Its 50 ms average-latency limit is an example for pausing calls and trying again later, not a threshold that fits every system. An average can hide requests in the tail of the distribution, so operations must choose a metric, measurement window, and threshold that match the dependency's own SLO.

## Sequential RPCs share one budget

Suppose an order endpoint has a total budget of three seconds. It calls Inventory and then Payment. Giving each RPC a fresh three-second timeout is wrong: if Inventory uses 2.4 seconds and Payment another 2.4 seconds, the caller may wait nearly 4.8 seconds.

Subtract elapsed time from the same budget:

~~~text
Total deadline: 3.0 seconds
  ├─ call Inventory: uses 1.8 seconds
  └─ call Payment: at most 1.2 seconds remain
The result must arrive before 3.0 seconds
~~~

The caller may reserve the final part for local processing, cleanup, or returning a useful error. Each layer must honor its parent deadline instead of creating a longer independent one.

## Propagate the remaining time to dependencies

In Go, `context.Context` carries a deadline and cancellation signal. gRPC-Go propagates the deadline of an RPC being handled to the next RPC when the handler passes its incoming context to the client stub. Pass `ctx` down; do not restart every call with `context.Background()`. The Go snippets illustrate control flow; request/client types and helpers are assumed to exist, and imports are omitted.

~~~go
func (s *OrderService) PlaceOrder(
    ctx context.Context,
    req *PlaceOrderRequest,
) (*PlaceOrderResponse, error) {
    inventory, err := s.inventoryClient.Reserve(ctx, &ReserveRequest{
        OrderID: req.OrderID,
        Items:   req.Items,
    })
    if err != nil {
        return nil, err
    }

    payment, err := s.paymentClient.Authorize(ctx, &AuthorizeRequest{
        OrderID: req.OrderID,
        Amount:  req.Amount,
    })
    if err != nil {
        return nil, err
    }

    return &PlaceOrderResponse{
        InventoryReservationID: inventory.ReservationID,
        PaymentAuthorizationID: payment.AuthorizationID,
    }, nil
}
~~~

If the operation deadline is three seconds and `Reserve` takes 1.8 seconds, `Authorize` receives the remainder—about 1.2 seconds. Network and processing costs also consume that budget. The key is not to restart the clock.

A step can have a shorter limit with a child context. A child cannot extend its parent's deadline:

~~~go
stepCtx, cancel := context.WithTimeout(ctx, 700*time.Millisecond)
reservation, err := s.inventoryClient.Reserve(stepCtx, request)
cancel() // Release the timer after this step.
if err != nil {
    return nil, err
}
~~~

If the parent has 200 ms left, the child also lives for at most 200 ms. `defer cancel()` is suitable when the function is about to return; in a long loop, call `cancel()` after each step so timers are released promptly.

Listing 6.1 creates its deadline from `context.Background()`; Listing 6.2 uses `context.TODO()` for the outer request. Both discard the `cancel` function. They demonstrate time limits for independent examples, but they do not carry a parent request's deadline or cancellation signal, and they cannot release the timer early. In a real handler, start from the incoming `ctx`, keep the cancel function, and call it after the step finishes.

## Cancellation is a cooperative request to stop

A caller may cancel an RPC when its deadline expires, a user leaves a page, or the result is no longer useful. gRPC notifies the server, but the library cannot stop every application loop automatically. Handlers must check the context and pass it to dependencies.

~~~go
func (s *ReportService) Build(ctx context.Context, req *ReportRequest) (*Report, error) {
    report := &Report{}

    for _, part := range req.Parts {
        if err := ctx.Err(); err != nil {
            return nil, status.FromContextError(err).Err()
        }

        rows, err := s.store.LoadPart(ctx, part)
        if err != nil {
            return nil, err
        }
        report.Append(rows)
    }

    return report, nil
}
~~~

`ctx.Err()` prevents the next part from starting after the caller stopped waiting. `LoadPart` receives the same context so its driver can try to cancel I/O. If a dependency cannot be cancelled, or a handler runs computation that never checks the context, work may keep consuming resources.

Treat cancellation as a message: “this result is no longer needed; stop what can still be stopped and release resources.” It does not forcibly interrupt a goroutine at an arbitrary instruction.

Listing 6.2 uses `time.Sleep(2 * time.Second)` to simulate a slow service. `Sleep` does not check the context; if the deadline expires while the handler sleeps, it still waits the full two seconds before continuing. A timer and cancellation can be awaited together:

~~~go
timer := time.NewTimer(2 * time.Second)
defer timer.Stop()

select {
case <-timer.C:
    // The simulated delay ended.
case <-ctx.Done():
    return nil, status.FromContextError(ctx.Err()).Err()
}
~~~

In a real application, pass `ctx` to the database, HTTP client, or next RPC. Replacing `Sleep` with `select` does not cancel a separate I/O call unless that dependency supports context.

## Cancelling an RPC does not roll back a committed side effect

If Payment has already created an authorization and its response is delayed, the client timing out does not revoke it. The server may have written successfully while the client does not know the result. This is an **ambiguous outcome**, not a confirmed failure.

| Event | What it tells us | What it does not tell us |
| --- | --- | --- |
| The client deadline expires | The client stopped waiting on time | The server never ran the request |
| The server receives cancellation | The caller no longer needs the result | The transaction rolled back |
| A database transaction rolls back | That transaction's changes did not commit | Another service also rolled back |

gRPC cancellation does not turn multiple services into a distributed transaction. A committed part must be queried or compensated under the business contract. Work not yet started may stop; in-progress work stops only if its dependency cooperates; committed work needs a separate business action if it must be reversed.

## Retry only when a failure may recover

A retry creates another attempt after the previous one did not return a usable result. It can help when a server has just restarted, a connection broke before application logic saw the request, or a dependency is briefly overloaded but may recover.

A retry does not fix an invalid request, invalid credentials, or an unmet business condition. Retrying `INVALID_ARGUMENT`, `UNAUTHENTICATED`, or `PERMISSION_DENIED` without changing the request or permission usually repeats the same error. `UNAVAILABLE` may be transient, but it does not prove a write did not run. A status is one signal; the decision also depends on operation type, remaining time, and duplicate protection.

Before retrying, ask:

1. Could the failure disappear after a short wait?
2. Do we know the request was not processed, or could it have committed while the response was lost?
3. Is enough deadline left for another attempt to complete usefully?

If the second answer is unknown, retrying a read is usually less risky than replaying a payment, order creation, or email send. A write needs idempotency or a way to look up its result before replay.

Listing 6.3 demonstrates a `go-grpc-middleware` client interceptor: retry only `UNAVAILABLE` and `RESOURCE_EXHAUSTED`, cap retries with `WithMax(5)`, and wait one linear second between retries. In API v1.4.0, `WithMax` counts retries in addition to the initial call; it does not mean five calls total. The book listing does not pin a dependency version, so check the options against the version used by the project.

The book distinguishes interceptors for unary and streaming RPCs; this listing configures only `UnaryClientInterceptor`. It retries a `CreateShippingRequest`, but shows no idempotency key or server-side deduplication. If the server created a shipment and its response was lost, another attempt could create a second shipment. Retry a write only when its contract is safe to replay or the server has durable deduplication.

That configuration also does not create a deadline for the whole operation: the call uses `context.Background()`. The one-second linear wait is **backoff**, not a timeout for each RPC. Pass a caller deadline to bound the total time spent in calls and waits. `RESOURCE_EXHAUSTED` is not always fixed by waiting and retrying; a hard quota may keep rejecting requests, so understand the status and honor pushback when present.

The book chooses middleware to apply retry to unary RPCs. Current middleware documentation has a separate v2 package path, while gRPC also offers built-in retry policies through Service Config. These are different implementation choices; do not enable retries at multiple layers until you have calculated one shared attempt budget.

## A gRPC retry stops before the application receives a response

gRPC supports retry but has no specific retry policy configured by default. With a policy, the runtime saves call history; when the final status matches and attempts remain, it waits for backoff and creates another attempt. Without an explicit policy, it may still do *transparent retries* when it knows the request was not processed: it may retry more than once if the request never left the client, or once if it reached the server library but not the application handler. This is not permission to retry every error.

A key point is the **response headers**: once the client receives response headers, gRPC considers the RPC committed for retry purposes. The runtime hands the call to the application and does not silently create another attempt. This does not tell us whether the business side effect committed; it limits when the runtime may replace an attempt.

For server-streaming or bidirectional calls, replaying the whole stream after messages begin may duplicate messages or lose the resume position. Do not apply unary retry rules to streams; resuming requires an application protocol with a cursor, sequence number, or continuation point.

## Backoff and attempt limits keep retries from becoming a storm

When thousands of clients retry together, the new load may keep a recovering service overloaded. **Exponential backoff** increases the wait after each failure; **jitter** adds randomness so clients do not retry simultaneously.

| Parameter | Purpose |
| --- | --- |
| `maxAttempts` | Limits total attempts, usually including the first |
| `initialBackoff` | Wait before the first retry |
| `maxBackoff` | Caps the wait |
| `backoffMultiplier` | Growth factor between waits |
| `retryableStatusCodes` | Statuses considered for retry |
| total deadline | Bounds all attempts and backoff |

If only 900 ms remain and the next backoff is one second, retrying cannot return on time. Stop when the deadline leaves too little time for a useful attempt. Count backoff, connection, processing, and response against one budget. Three layers each making three attempts can create up to 27 calls to the final dependency; avoid nested retries without a total limit.

A gRPC policy can configure attempts, backoff, and status codes per service; some runtimes also support retry throttling and server pushback to limit pressure on an unhealthy backend. These mechanisms do not replace an application-level operation limit. Details depend on library versions. Verify the API in use and monitor retry rate, attempt count, latency, and deadline-exceeded results. Measuring only the final request can hide duplicate load.

## Idempotency makes a replay the same intent

An **idempotent** operation can be repeated without changing final state beyond one execution. Reading a profile is often idempotent; “add $10 to the balance” usually is not.

The client creates a stable `operation_id` for its business intent, such as `pay-order-741`. The server stores the ID with the result in a durable boundary coordinated with the side effect. If the same ID arrives again, the server returns the stored result instead of charging twice.

~~~text
Attempt 1: operation_id=pay-order-741
  Payment commits
  Response is lost
Attempt 2: operation_id=pay-order-741
  Server finds the stored result
  Returns the same authorization; no second charge
~~~

Idempotency must define tenant scope, key retention, concurrent duplicates, and result storage. A header named `idempotency-key` gives no guarantee unless the server records and enforces it. Without idempotency, query or reconcile the operation before replaying after timeout.

## A circuit breaker blocks calls while a dependency keeps failing

A circuit breaker is a **policy in the call path**, not a TCP connection and not a replacement for the gRPC connection. It tracks outcomes for a dependency, then temporarily rejects new calls when failure is likely. The goal is to reduce useless work, preserve resources for healthy parts, and give the dependency time to recover.

| State | Behavior | Transition |
| --- | --- | --- |
| Closed | Allows calls and records outcomes | Opens when failures cross a threshold |
| Open | Fails fast or uses a defined fallback | Moves to half-open after a wait |
| Half-open | Allows a limited number of probes | Success closes it; failure opens it again |

A threshold may use failure count or failure ratio in a measurement window. Half-open must cap concurrent probes, or a recovering service may receive a new burst. The breaker must classify errors: invalid input should not make it conclude the dependency is unhealthy. `INVALID_ARGUMENT` usually reflects caller data; connection failures or selected server failures may reflect dependency health.

Breakers commonly keep local state in each process, so processes may observe different failures. A breaker does not repair a dependency or guarantee the next call succeeds; it regulates whether calls are sent using current evidence. The book calls it a “connection,” which is misleading: the breaker gates calls rather than changing socket or HTTP/2 connection state.

The book's diagram moves `closed → open` when the failure rate crosses a threshold; after a wait, the breaker lets a limited number of probes through in `half-open`. The earlier 50 ms average is only an example latency commitment; it does not determine how a breaker counts failures. In a real configuration, define the breaker's opening condition separately from a per-request latency target, and decide which failures count toward its rate.

### Read breaker settings by what they control

In the example using `github.com/sony/gobreaker`, each field controls a different part of the state machine:

| Setting | Effect | Question to decide |
| --- | --- | --- |
| `MaxRequests` | Caps requests admitted in `half-open` | How many concurrent probes can the dependency handle? |
| `Interval` | Older API: count-reset period; v2: total measurement window, aligned to buckets | For what observation window should old failures matter? |
| `BucketPeriod` (v2) | Sets each rolling-window bucket's duration; `Interval` is adjusted to a multiple of it | Which buckets should smooth the observed failures? |
| `Timeout` | Time spent in `open` before trying `half-open` | How long should the dependency get to recover? |
| `ReadyToTrip` | Evaluates failures or their ratio before opening | How many samples are needed before drawing a conclusion? |
| `OnStateChange` | Runs when the state changes | How will open, close, and recovery probes be observed? |

The field names do not create a statistical sliding window by themselves. In the early `gobreaker` API used by the book's example, `Interval` clears counts periodically while the breaker is `closed`; `ReadyToTrip` receives a copy of the counts and decides whether to open. The v2 API adds `BucketPeriod` for a rolling window: the library divides the measurement period into buckets and adjusts `Interval` to a multiple of the bucket duration; a non-positive `BucketPeriod` selects a fixed window. Do not infer rolling-window behavior from the older configuration in the book. If the decision uses only `TotalFailures / Requests`, the first one or two failures can produce a very high ratio. A minimum sample count can help, but choose it based on traffic and the desired detection time.

Defaults also change behavior: `MaxRequests` set to zero allows only one half-open probe; a non-positive `Interval` does not clear counts while `closed`; a non-positive `Timeout` uses 60 seconds; and an unset `ReadyToTrip` opens the breaker after more than five consecutive failures. Configure these explicitly so operators do not have to guess what the library chose.

The library settings are `time.Duration` values represented in nanoseconds. Therefore `Timeout: 4` in Listing 6.4 is **4 nanoseconds**, although the prose describes four seconds; write `Timeout: 4 * time.Second` for four seconds. The listing has two more mismatches with its explanation: `rand.Intn(max-min)+min` with `min=10` and `max=30` produces only 10 through 29, while `result != 20` returns an error for every result except 20 even though the prose says the error occurs at 25. Treat it as an illustrative example with bugs, not a configuration to copy into production.

Listing 6.5 also calls the RPC with `context.Background()` and no deadline, then calls `log.Fatalf` when `Execute` returns an error. Any returned error—including an open-circuit rejection—can terminate the whole process instead of handling just the current request. In a real service, pass the caller's context and remaining deadline; return a classifiable error or defined fallback, and let the process supervisor decide whether to exit.

Listing 6.6 puts the breaker in a unary client interceptor but treats every non-`nil` error as a dependency failure. That can open the breaker on `INVALID_ARGUMENT`, `UNAUTHENTICATED`, or a permission error—none proves that the dependency is unhealthy. Classify by status and cause. The older `github.com/sony/gobreaker` API has `IsSuccessful`; current v2 documentation includes both `IsSuccessful` and `IsExcluded`, which ignores errors that should not update counts, such as caller cancellation. Choose semantics for the version in use; do not combine every RPC error into one failure ratio.

## Combine breaker, retry, and deadline

The mechanisms answer different questions:

- Deadline: how long will the caller wait?
- Retry: should another attempt follow this failure?
- Circuit breaker: should a call be sent to this dependency now?

If retries ignore the breaker, clients keep hitting an unhealthy service. If each attempt gets a fresh timeout, the operation exceeds its deadline. If the breaker counts every retry as a separate operation, its measurements may be distorted.

Use one total deadline, an attempt limit, jittered backoff, and explicit breaker rules. Each attempt passes through the breaker; an open breaker fails fast under the API contract or uses the chosen fallback. Retry only when the error may recover, replay is safe, the breaker permits it, and enough deadline remains. Avoid retries in multiple layers without a shared attempt budget.

## gRPC codes are not HTTP status codes

gRPC has its own codes, including `INVALID_ARGUMENT`, `UNAVAILABLE`, and `DEADLINE_EXCEEDED`. They belong to the gRPC contract, not HTTP. `codes.InvalidArgument` is a gRPC enum; `400` is HTTP Bad Request.

A book example calls `status.New(400, ...)`. Do not copy 400 as though it were a gRPC code. Choose an enum from `google.golang.org/grpc/codes`, such as `codes.InvalidArgument` for invalid input. HTTP status in the HTTP/2 binding and gRPC status are separate layers; see [the gRPC call lifecycle](/en/notes/network/grpc-call-lifecycle-metadata-and-status/).

| Code | Common meaning | Handling |
| --- | --- | --- |
| `CANCELLED` | The caller or processing path canceled the RPC | Stop work that can still be canceled; do not infer that a side effect rolled back |
| `INVALID_ARGUMENT` | Request is invalid regardless of system state | Fix input; do not retry unchanged |
| `NOT_FOUND` | The requested resource does not exist | Check the ID and lookup contract; retrying the same ID usually changes nothing |
| `ALREADY_EXISTS` | The resource already exists | Read it back or return the existing result under the contract |
| `FAILED_PRECONDITION` | Current conditions do not allow the operation | Change or wait for the business condition |
| `ABORTED` | A transaction-level conflict | Consider retrying the larger transaction |
| `UNAVAILABLE` | Service is temporarily unavailable | Back off; check idempotency for writes |
| `RESOURCE_EXHAUSTED` | Quota or resources are limited | Respect pushback; do not add load |
| `DEADLINE_EXCEEDED` | The deadline expired | A write may be uncertain; look it up first |
| `INTERNAL` | An internal error or broken server invariant | Log with correlation; do not expose internal details or retry blindly |
| `UNAUTHENTICATED` / `PERMISSION_DENIED` | Missing/invalid identity / insufficient permission | Fix credentials or permission |
| `UNKNOWN` | An error was not mapped to a specific gRPC status | Inspect the server-side cause; clients should not parse the message to guess a code |

Status is the contract that lets multiple languages classify the same result; its message gives context but should not be the key for client branching. The book shows that when a handler returns a plain `errors.New(...)`, `grpcurl` receives `UNKNOWN` with the message. Map a known cause to an appropriate status at the RPC boundary. The book’s next example uses `INVALID_ARGUMENT` for a payment error; do that only when the actual cause is invalid caller input. A timeout, dependency failure, or internal error should not be relabeled as `BadRequest` just to expose a field.

In gRPC-Go, `status.FromError` also returns a boolean that tells whether an error carries a gRPC status; check it when distinguishing gRPC errors from ordinary Go errors. `status.Convert` is convenient when an unrecognized error may be converted to `UNKNOWN`. `DEADLINE_EXCEEDED` can occur after the server completes a data change, and `UNAVAILABLE` does not prove that the request never reached the server. A status helps classify a failure; it does not replace the cause, operation ID, or durable write state.

## Structured error details carry typed information

A standard gRPC status has a code and message. With protobuf, a server can add typed messages such as `google.rpc.BadRequest` to identify invalid fields. Details travel in trailers; the client converts the error to `status.Status` and reads `Details()`.

Figure 6.5 in the book draws `Code`, `Status`, `Message`, and `ErrorDetails` separately. Use it as a teaching breakdown, not as four independent fields in the standard gRPC status. The standard model has a code and optional message; the richer error model can carry protobuf details in trailers. In gRPC-Go, `status.Status` groups code, message, and details in one API. Describing `Status` as a human-friendly version of `Code` can make it sound like there is also an HTTP status; `400` in Listing 6.7 is not a gRPC code. For invalid input, use `codes.InvalidArgument`; do not pass HTTP 400 to `status.New`.

~~~go
func validateEmail(email string) error {
    if isValidEmail(email) {
        return nil
    }

    st := status.New(codes.InvalidArgument, "request validation failed")
    detailed, err := st.WithDetails(&errdetails.BadRequest{
        FieldViolations: []*errdetails.BadRequest_FieldViolation{
            {
                Field:       "email",
                Description: "must be a valid email address",
            },
        },
    })
    if err != nil {
        return status.Error(codes.Internal, "could not encode validation details")
    }
    return detailed.Err()
}
~~~

A client can decode a detail it recognizes. The example assumes a field-reporting helper and the corresponding imports:

~~~go
st, ok := status.FromError(err)
if !ok {
    return fmt.Errorf("call failed with a non-gRPC error: %w", err)
}

for _, detail := range st.Details() {
    badRequest, ok := detail.(*errdetails.BadRequest)
    if !ok {
        continue // Another detail type may arrive.
    }
    for _, violation := range badRequest.GetFieldViolations() {
        reportInvalidField(violation.GetField(), violation.GetDescription())
    }
}
~~~

Use `BadRequest` only for invalid input. If Payment times out or rejects a charge for a business reason, do not wrap it as “invalid field.” The code and detail must describe the cause; clients must also handle details they do not know.

This matters in the Chapter 5 Order/Payment example: Order is saved as `PENDING`, then Payment is called. If Payment fails, the example returns the error through the RPC but shows no transaction across both services, database rollback, or compensating action. The `PENDING` row may remain; the workflow must continue, reconcile, or handle that state according to the business contract. Returning an RPC error does not erase a side effect already performed by an earlier service. The [Saga, compensation, and business invariants note](/en/notes/system-design/sagas-compensation-and-business-invariants/) discusses preserving invariants across services.

Richer details have compatibility costs: proxies and HTTP log tools may not understand protobuf, large trailers may exceed header limits, and language libraries may differ in support. Keep error schemas small and stable; do not expose stack traces, tokens, personal data, or sensitive internal information.

## Trace an order through one shared deadline

The caller starts `PlaceOrder` with a three-second deadline. Inventory responds after 1.8 seconds; Payment needs 0.9 seconds to commit, and its response takes another 0.45 seconds to reach the client.

| Relative time | Event | Remaining budget |
| --- | --- | --- |
| 0.00 s | `PlaceOrder` starts with a total deadline of 3.00 s | 3.00 s |
| 1.80 s | Inventory returns its reservation; the handler calls Payment | 1.20 s |
| 2.70 s | Payment commits the authorization | 0.30 s |
| 3.00 s | The caller's deadline expires before the response arrives | 0.00 s |
| 3.15 s | The response arrives late; the client already returned `DEADLINE_EXCEEDED` | Expired |

Payment committed, but the client did not receive the response in time. Cancellation does not erase the authorization. Retrying with a new operation ID may create a second authorization; a stable ID and stored idempotent result let a later attempt retrieve the original.

### Change one condition: the response arrives before the deadline

Keep the request and 2.70-second commit time the same; reduce only response delay so the client receives it at 2.95 seconds. The RPC succeeds and the operation result is known. The deadline is unchanged; only the response path is faster. A deadline measures when the caller receives the result, while a side effect may happen earlier.

## Decide what to do when an RPC returns an error

Do not start with “how many retries?” First determine:

1. What does the status classify: invalid input, permission, dependency failure, or deadline?
2. Could the operation have committed? Did the client receive final status, or lose the connection first?
3. Can the server recognize the same operation ID and return the stored result?
4. Is there time for backoff and a useful attempt?
5. What is the breaker state? Would another call make recovery harder?
6. If retries stop, can the client query or reconcile the uncertain result?

### Check your understanding

A client sends `CapturePayment(operation_id="pay-741")`. The server commits the charge, but the response is lost. The client receives `UNAVAILABLE` with 500 ms left.

- How could the same operation ID prevent a second charge?
- How does a new ID change the risk?
- Should the client wait through an 800 ms backoff with only 500 ms left?

**Answer.** Reusing the ID is safe only if the server stores it and the result with the side effect and handles concurrent duplicates. A new ID is a new intent and may create a second charge. An 800 ms backoff exceeds the remaining deadline; stop retrying and query or reconcile the existing ID.

## Further reading

- [gRPC Deadlines](https://grpc.io/docs/guides/deadlines/) and [Cancellation](https://grpc.io/docs/guides/cancellation/)
- [gRPC Retry](https://grpc.io/docs/guides/retry/) and [Status Codes](https://grpc.io/docs/guides/status-codes/)
- [gRPC Error Handling](https://grpc.io/docs/guides/error/) — standard statuses and richer protobuf details
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status), [gRPC-Go codes](https://pkg.go.dev/google.golang.org/grpc/codes), [Go error detail types](https://pkg.go.dev/google.golang.org/genproto/googleapis/rpc/errdetails), and [Go context package](https://pkg.go.dev/context)
- `go-grpc-middleware` [retry package v1.4.0](https://pkg.go.dev/github.com/grpc-ecosystem/go-grpc-middleware/retry) and [retry package v2](https://pkg.go.dev/github.com/grpc-ecosystem/go-grpc-middleware/v2/interceptors/retry) — compare retry counting and APIs by version.
- Brian O'Sullivan, *gRPC Microservices in Go*, Chapter 6, physical PDF pp.98–113; R98 reads pp.98–105 and R106 reads pp.106–113. Retry, breaker, and error-model examples are reconciled with current Go/gRPC APIs.
- Brian O'Sullivan, *gRPC Microservices in Go*, Chapter 5, PDF pp.91–96: Payment is called after saving Order as `PENDING`; raw Go errors, status codes, and `google.rpc.BadRequest` details are handled at the RPC boundary. Source examples are checked against current status/error APIs.
- [Sony gobreaker v1](https://pkg.go.dev/github.com/sony/gobreaker) and [v2](https://pkg.go.dev/github.com/sony/gobreaker/v2) — settings, thresholds, timeout, and version-specific error classification.
- [Go time.Duration](https://pkg.go.dev/time#Duration) and [Go log.Fatalf](https://pkg.go.dev/log#Fatalf) — nanosecond units and the process-exit behavior in the example.

