---
title: "Payment timeouts: preserve state and choose recovery"
category: "Go"
tags: ["golang", "errors", "recovery", "backend"]
description: "Follow a payment timeout from adapter through service and HTTP to distinguish transient failures from unknown outcomes, then choose safe retries, reconciliation, and cleanup."
updated: 2026-11-28
translationKey: "go/service-errors-and-recovery-policy"
---

A customer places an order and pays 125,000 VND. The payment provider receives the request and charges the card, but its response is lost on the way back. The application waits two seconds and then receives a deadline error. At that point, we know the call took too long; we do not know whether the provider charged the card.

If we mark the order “unpaid” and send a new request, the customer might be charged twice. If we mark it paid merely because the request was sent, we might ship the order before the provider collected the money. This article follows that failure from I/O through the service to HTTP and a worker, showing which layer has enough information to decide and how to keep state truthful. It assumes returned and wrapped errors from [the error-handling note](/en/notes/go/errors/), [contexts](/en/notes/go/context/), and dependency wiring from [consumer interfaces and dependency wiring](/en/notes/go/consumer-interfaces-and-dependency-wiring/). The snippets are illustrative and were not run; outcomes are reasoned from the stated assumptions.

## What does a timeout tell us?

An error describes what the caller observed. It does not tell the whole story of what happened in the system on the other side.

An expired context means its deadline passed. It signals cancellation to functions that received the context and may return a context deadline error; it does not undo a side effect the server may already have performed. An adapter may encounter the error before sending a request, while sending it, or after the provider received and processed it. Timing and the provider contract determine what we know.

```go
ctx, cancel := context.WithTimeout(parent, 2*time.Second)
defer cancel()

_, err := provider.Charge(ctx, request)
if errors.Is(err, context.DeadlineExceeded) {
    // The call's deadline expired.
    // The provider's result still depends on its contract.
}
```

This fragment assumes the caller has already constructed parent, provider, and request; it needs the context, errors, and time imports. cancel releases resources associated with the child context when the call finishes early; it does not wait for all work on the other side to stop or guarantee that a payment was rolled back. Passing the context down helps bound time and propagate cancellation, but cancellation and rollback are different contracts.

So do not treat a context deadline error as synonymous with “safe to retry” or “the provider definitely did nothing.” errors.Is helps recognize an error through wrapping layers; a recovery decision still needs to know how far the request went, what the provider promises, and which state was durably recorded.

## Classify the outcome before choosing an action

Before writing a retry loop, ask what the system actually knows about the last operation:

| What we know | Example | Decision direction |
| --- | --- | --- |
| It succeeded | A receipt or lookup confirms the provider charged the card | Keep the successful result; do not send another charge |
| It was explicitly declined | The provider returned a card-declined result under its contract | Record the decline; the business flow may ask for another method |
| It definitely was not applied | Validation failed before sending, or the adapter can prove the request never left the process | Correct the input or retry if the cause may pass |
| A transient failure occurred, but its effect is unknown | The connection broke after the request may have reached the provider | Keep the outcome unknown; do not infer that no charge occurred |
| A configuration or contract error occurred | Invalid credentials, an invalid request, or missing configuration | Stop automatic retries until the cause is fixed |

Two questions are often collapsed into one: “Could this failure be temporary?” and “Is it safe to repeat the operation?” A network failure may disappear after a few seconds while the previous charge may already have succeeded. Transience describes whether the cause may go away; safety describes the consequences of repeating the operation. We need to answer both.

The adapter should translate provider or SDK responses into a contract the application understands, such as payment declined or payment outcome unknown. It should classify an outcome as unknown only when the provider contract and request transmission state show that the operation may have been applied but no confirming result arrived. Do not mechanically put every timeout in this category: some failures happen before sending, and some providers supply other evidence.

The service should not read an error string such as “timeout” or compare an SDK's exact message. The text may change between versions, contain internal details, or describe a layer that does not know the business state. Use a sentinel or error type in the internal contract, preserve an appropriate cause when wrapping, and do not put raw provider errors in public responses. Wrapping with %w preserves a cause for callers to inspect; wrapping by itself does not make an error retryable. [The error-handling note](/en/notes/go/errors/) explains errors.Is, errors.As, and %w.

## Trace one charge through the service

Suppose the application persists each payment attempt before calling the provider. Each attempt has a stable key identifying the same logical operation:

```go
type PaymentState string

const (
    PaymentSubmitting PaymentState = "submitting"
    PaymentUnknown    PaymentState = "unknown"
    PaymentPaid       PaymentState = "paid"
    PaymentDeclined   PaymentState = "declined"
)

type PaymentAttempt struct {
    ID             string
    OrderID        string
    IdempotencyKey string
    AmountCents    int64
    State          PaymentState
}
```

PaymentAttempt holds data only; it does not decide its own state transitions. The service or use case validates input, calls the adapter, and decides which update follows from the known result. This matches the repository convention: models and DTOs hold plain data, while validation and state transitions belong in the service.

The example attempt has OrderID O-417, an amount of 12500 cents, and key payment:O-417:attempt-1. Keep these assumptions explicit:

- The attempt record and key are durable before the request leaves the application.
- The provider has an idempotency contract for this key; retries of the same operation do not change it.
- The result can be looked up by key or an equivalent operation ID. Consistency and key-retention windows depend on the provider.
- A worker concludes “not applied” only when the provider returns authoritative evidence under its contract; a temporary lookup miss may not be final.

| Time | Event | What we know |
| --- | --- | --- |
| t0 | The service stores attempt O-417 as submitting with a stable key | No provider call yet |
| t1 | The adapter sends the 12500-cent request with that key | The request may have left the application |
| t2 | The provider charges the card and creates a receipt | The provider knows the result; the application has not received it |
| t3 | The response is lost; the context reaches its two-second deadline | The application knows the call expired, not whether the card was charged |
| t4 | The adapter reports an unknown outcome under its contract | The service must not mark the attempt declined |
| t5 | The service records unknown; if that write fails, the attempt may remain submitting | State does not falsely claim success or a confirmed no-charge |
| t6 | A worker looks up the same attempt/key | Move to paid or declined only after confirmation |

If the process crashes between t2 and t5, the record may still say submitting. A worker needs to find attempts without a sufficiently final result and reconcile them. If writing unknown also fails, the database error does not turn the charge into a failure; it adds uncertainty about local state. The record written before the call and a scan/reconciliation path help find unfinished work. A real deployment must define stale-attempt age, ownership, lookup limits, and what to do when the provider cannot answer; those choices depend on operational contracts.

## Retry only when repeating the operation is safe

A retry performs the operation again; it is not just calling a function until an error disappears. With a charge, the second call can create a second side effect. RFC 9110 defines an idempotent method by the intended effect of repeated identical requests and advises a client not to automatically retry a non-idempotent request unless it knows the request is idempotent or knows the first request was not applied. A POST API using an idempotency key is safe only within the contract the application and provider actually guarantee. The HTTP method does not create that key contract.

A reasoned retry decision usually needs:

1. **The cause may pass:** the adapter or provider contract classifies the error as transient, not an invalid request or broken credential.
2. **No duplicate side effect:** the provider supports idempotency for this exact operation and time window, or we have proof the previous call was not applied.
3. **The same identity is preserved:** reuse the stored key for this attempt. A new key after a timeout turns a retry into a different operation.
4. **There is a budget:** cap attempts and total elapsed time; keep each attempt timeout inside the overall budget; respect context cancellation.
5. **There is a suitable delay:** backoff avoids a tight loop. Retry-After, when sent in an applicable response, tells a user agent how long to wait before the next request; it does not prove the earlier side effect did not happen.

| Known state | Reasonable action |
| --- | --- |
| Confirmed business decline | Do not retry the same charge as if it were a network failure; let the business flow choose what comes next |
| Definitely not sent/applied and transient failure | Retry within the budget |
| Unknown outcome, provider lookup available | Look it up first; keep the attempt unresolved until there is evidence |
| Unknown outcome, provider guarantees key deduplication | Repeat only the exact request with the same key under the provider's limits |
| Unknown outcome, no reliable lookup or idempotency contract | Do not submit another charge with a different key; keep it pending for a designed recovery path |
| Permanent or configuration error | Stop automatic retries and fix the cause |

If the provider says the key is still processing or the operation is incomplete, that is neither success nor failure. Continue tracking the same operation. If a lookup says not found, check the consistency and key-retention contract before treating it as proof that no charge occurred. A temporary data gap might cause a premature duplicate.

A retry function should live where the operation's meaning is known. A generic helper that sees only an error cannot know whether a charge, email, or read can be repeated safely. [Time limits and retry budgets](/en/notes/go/timers-tickers-and-time-budgets/) explains overall and per-attempt deadlines; this article focuses on the business question a loop cannot answer by itself.

## Carry the result over HTTP without claiming more than we know

The adapter understands the provider protocol and maps its result to an internal contract. The service owns payment policy and attempt state. An HTTP handler maps service results to the public API; a worker uses the same state to reconcile in the background. Each layer adds context it understands; one final handling layer logs the result instead of every layer logging the same error.

If the operation is durably recorded and the API has a status endpoint, the handler may return 202 Accepted to say the request was accepted but processing is not complete, along with an operation ID or status URL defined by the API. RFC 9110 explicitly says 202 does not guarantee processing will eventually succeed. If a server acting as a gateway or proxy does not receive a timely upstream response, 504 Gateway Timeout describes the missing timely response; it also does not say the upstream did not charge the card. A status code describes what the HTTP server knows and its role; it does not replace the payment state machine.

If the operation was not durably recorded for a client or worker to track, do not return 202 as if follow-up work were guaranteed. Choose a response under the existing API contract, preserve a tracking ID if one exists, and avoid saying “payment failed” when the truth is “the outcome is not known yet.” If the client retries, identify the same logical attempt by key or request ID rather than creating a new payment.

Log once at the boundary that decides the outcome. It may record the attempt ID, order ID, outcome class, and an approved provider request ID; do not indiscriminately log card numbers, credentials, tokens, or raw responses. A public response should use a designed code, not a raw SDK or database error. This reduces information leaks and duplicate log lines for one request.

## Who owns state and cleanup?

Two kinds of ownership must be explicit:

- **Operation ownership:** the service or use case creates the PaymentAttempt and decides when it changes state. The adapter does not turn a timeout into the business result “unpaid”; the handler does not write to the database to repair the result.
- **Resource ownership:** the function or adapter that opens a short-lived response body, rows, or file closes it under its contract. A shared database pool or provider client is created and closed at the composition root, as explained in [the dependency wiring note](/en/notes/go/consumer-interfaces-and-dependency-wiring/).

Resource lifecycles impose an order: read a file only after opening it successfully; release a semaphore only after acquiring it. Placing `defer Close()` immediately after a successful open/acquire ties cleanup to the right owner and keeps it on early-return paths. If a function transfers a resource to its caller, make the cleanup responsibility explicit too. This ordering does not replace synchronization: a lock or ownership boundary is still needed when multiple goroutines access shared state.

defer cancel releases the timer and resources for a child context, but does not join an arbitrary goroutine or roll back a request the provider already received. If a function creates a resource and returns early, cleanup still belongs to that owner. A Close error may need to be preserved with the primary error using errors.Join; the caller must still distinguish which cause affects the payment outcome. If the provider returned a receipt confirming a charge and only local cleanup failed, do not change the payment state to “not charged” just because the function returned another error. If cleanup prevented us from reading the confirming response, the outcome may still be unknown. [The error-handling note](/en/notes/go/errors/) has a full example of preserving both operation and cleanup errors.

Clean Code Ch.8 treats error handling as a responsibility to separate clearly from the success path, and warns that a shared error package can become a dependency magnet. In Go, that does not mean building an exception framework. The adapter translates external failures; the service chooses policy; the appropriate HTTP/worker boundary handles the outcome. Keeping the error contract close to its caller and avoiding retries in a utility layer blind to side effects keeps responsibilities clear.

## Check your model

**May we mark the order unpaid only because the charge request timed out?**

No. The deadline proves only that the call did not finish within its budget. If the request may have reached the provider, the charge may have succeeded. Keep the attempt unresolved, look it up or reconcile it with the same key, and record paid, declined, or “not applied” only when the contract gives enough evidence. If the provider guarantees idempotency, a retry with the same key may be safe within that guarantee; a new key could create a second side effect.

**Change one condition:** the provider immediately confirms that the card was declined while the attempt ID and key stay the same. Should we still record unknown?

No. An authoritative decline is a known outcome: record declined. The business flow may ask the customer to choose another method; a new charge would be a new attempt with a new identity under the contract. The difference is the evidence about the outcome, not the fact that both paths returned an error.

## References

- *Clean Code, Second Edition*, Chapter 8, “Function Heuristics,” PDF pp.193–198 and 208–211: separating error handling, avoiding a dependency magnet, side effects, and temporal coupling. Pages 188–195 and 212–215 were also reviewed to route function arguments, CQS, structured programming, and the conclusion to the functions note; this article does not claim to teach the whole chapter again.
- *100 Go Mistakes and How to Avoid Them*, Chapter 7, Mistakes #48–#54, PDF pp.163–181. This article applies wrapping/classification boundaries, one handling layer, and cleanup ownership to a service; the full explanations of panic and deliberate ignoring remain in [the error-handling note](/en/notes/go/errors/).
- [Go package context](https://pkg.go.dev/context): deadline/cancellation, Context.Err, WithTimeout, and the requirement to call cancel.
- [Go package errors](https://pkg.go.dev/errors): Is, As, wrapping, and the error tree created by Join.
- [Go specification: defer statements](https://go.dev/ref/spec#Defer_statements) and [Go memory model](https://go.dev/ref/mem): deferred cleanup timing and synchronization for shared data.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#handle-errors): return, handle, or panic in exceptional situations; do not accidentally discard errors.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): use clarity and simplicity as code-reading guidance, not as rules about payment outcomes.
- [RFC 9110 §§9.2.2, 10.2.3, 15.3.3, and 15.6.5](https://www.rfc-editor.org/rfc/rfc9110.html): HTTP method idempotency, Retry-After, 202 Accepted, and 504 Gateway Timeout. A provider's idempotency-key contract still needs separate verification; the RFC does not define a particular provider's key behavior.

