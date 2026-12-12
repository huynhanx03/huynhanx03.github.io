---
title: "HTTP clients, deadlines, and safe retries"
category: "Go"
tags: ["golang", "http", "net/http", "context", "retry", "idempotency"]
description: "Follow a payment operation across HTTP attempts to distinguish what the client observed, what the server may have done, and what must be true before retrying."
updated: 2026-11-27
translationKey: "go/http-clients-deadlines-and-retry-safety"
---

A service receives a payment request for an order and sends a POST to a provider. The provider creates the charge, but the connection drops before the response reaches the application. The client times out. Sending a new POST may charge the customer twice; abandoning the operation may leave the order in an unresolved state.

To handle this, separate one **business operation** from the **HTTP attempts** used to communicate with the provider. A deadline limits how long the client waits. It does not reveal what the server did. A retry is safe only when repeating the operation has defined semantics, the request can be recreated, and the remote service actually enforces a deduplication contract.

## 1. One operation may need several HTTP attempts

An operation is the business intent: “charge 120,000 VND for order ORD-17.” An attempt is one concrete request. If the first attempt produces no result the caller can use, the next one must still represent that same operation. It must not accidentally create a second charge.

We will follow an operation identified as payment-op-17. Throughout the example, assume the provider supports an idempotency key under a documented contract: within its retention period, the same key and request content return the prior operation result instead of creating a new effect. This is an assumption of the example, not a general guarantee provided by HTTP or Go.

If the provider has no such contract, the client must query or reconcile the operation before deciding whether to issue another charge. The order workflow, persistence boundary, and callback handling are developed further in [the note on state transitions and payment reconciliation](/en/notes/go/state-pattern-and-service-transitions/).

## 2. A Client and Transport have a long lifetime

An http.Client applies higher-level policies such as timeouts, cookies, and redirects. A Transport performs network exchanges and keeps connections for reuse. Both are safe for concurrent use by multiple goroutines; Go documentation recommends creating them once and reusing them. The default client is usable, but http.DefaultClient has a zero Timeout and therefore sets no overall duration limit for a call. Convenience functions such as http.Get use the default client and do not accept the caller's context; for an outbound request inside a handler, create the request with the operation context and then call Client.Do. This lets the caller stop waiting when its budget expires, but as the following sections show, it cannot roll back a server-side effect.

Creating a new Client for every request can scatter timeout, cookie, and redirect policies. When `Transport` is nil, the Client uses the shared `http.DefaultTransport`; but if every Client creates its own Transport, the connection pools are not shared and opportunities for connection reuse are reduced. It is therefore common to create a Client and Transport once per dependency or service and reuse them. Tenant-specific cookie jars, redirect policies, or transports are a separate configuration-scope question; sharing connection machinery does not require sharing tokens or tenant identity.

A shared client does not turn every call into one shared operation. Each request still has its own context, URL, headers, and body. Give the client the lifetime of a dependency or service. Put request-specific values on the Request instead of mutating shared client fields while other goroutines use them.

Before adding API-specific logic to reduce latency, check whether the transport already uses connection reuse and compression. Reusing a connection can avoid repeating TCP and TLS setup; compression can reduce transferred bytes but costs CPU at both ends. These are HTTP/transport optimizations, not replacements for reducing sequential requests, excess data, or expensive queries. Measure time and bytes before adding another mechanism.

### The pool keeps idle connections for later requests

The `Transport` keeps some HTTP keep-alive connections after a request completes. A later request to the same host may reuse one, avoiding a new TCP connection and TLS handshake. “Idle” limits decide how many unused connections to retain; they do not by themselves limit the number of requests running concurrently.

| Field | What it limits | Go 1.27.4 `http.DefaultTransport` default |
| --- | --- | --- |
| `MaxIdleConns` | Total idle connections retained across all hosts | 100; zero on a custom Transport means no limit |
| `MaxIdleConnsPerHost` | Idle connections retained for each host | Zero uses `DefaultMaxIdleConnsPerHost`, currently 2 |
| `IdleConnTimeout` | How long an idle connection stays open | 90 seconds; zero on a custom Transport means no idle-time limit |
| `MaxConnsPerHost` | Total connections to a host: dialing, active, and idle | Zero means no limit; new dials wait once the limit is reached |

So the default idle limit of two for a host does not mean only two requests can run at once. After a burst of 100 parallel requests completes, Transport retains at most two idle connections for that host; the extras may close, so a later burst may need to open them again. The number to retain depends on concurrency, request duration, host count, and the service’s socket budget. A higher limit may reduce repeated dials and TLS handshakes, but it also retains more idle sockets.

Do not enable `DisableKeepAlives` to “fix a timeout”: it disables HTTP connection reuse, not TCP keep-alives. `CloseIdleConnections` closes previously opened idle connections but does not interrupt active requests. Configure a Transport once and reuse it; each independent Transport has its own pool.

## 3. Read Do through two separate result channels

Client.Do returns a response and an error. The error indicates a client-policy failure or an incomplete HTTP exchange, such as a connectivity or deadline error. The status code is on the response. A status outside the 2xx range does not, by itself, make Do return an error.

Therefore, checking only err and treating every returned response as success is incorrect. If err is non-nil, handle the protocol or transport failure according to policy. If err is nil, check the status against the API contract, read the needed body, and release the resource. A 503 is a complete HTTP response; it is different from a case where the client does not know whether a response arrived.

~~~go
resp, err := client.Do(req)
if err != nil {
    return fmt.Errorf("call payment provider: %w", err)
}
defer resp.Body.Close()

if resp.StatusCode < 200 || resp.StatusCode >= 300 {
    // Classify according to the payment provider's contract.
}
~~~

This snippet shows the separation between error and status; it is not a complete retry policy. After a transport error that occurs once a request has been sent, the client generally cannot infer that the server did not receive or process the data.

## 4. The caller owns the response body after receiving a response

When Do returns a response without an error, the caller must close resp.Body. Reading to EOF and then closing it usually allows the Transport to reuse the connection. If the caller needs only part of the body, read a bounded amount and close it; do not consume an unbounded error response merely to preserve keep-alive.

Closing before the body is exhausted may prevent the current connection from being reused. In some cases the Transport attempts a limited asynchronous read to EOF when Close is called, but an application should not assume that every body will be consumed in full. Correct cleanup is still required even if the connection has to be discarded.

Even if the caller needs only the status code, it must close the body after a successful `Do`; the body may be empty, but the caller still owns it. If `Do` returns an error, handle the error first and ignore the response: a non-nil response with an error occurs only when `CheckRedirect` fails, and the returned body is already closed.

When policy deliberately consumes a small body but does not need to keep it, `io.Copy(io.Discard, resp.Body)` streams the bytes without allocating another `[]byte` for the entire body. It still reads all the data, so set a byte limit before draining a large or externally controlled response. In current Go, closing the body often causes Transport to try an asynchronous read to EOF within a conservative limit; reading the entire body yourself is not a general requirement for every response.

A body that is only partly read before returning an error adds uncertainty: the server may have completed the operation while the response was truncated on its way back. A body-read error is not proof that the payment was rolled back. See [the note on Readers, Writers, and resource lifetimes](/en/notes/go/io-readers-writers-and-resource-lifetimes/) for ownership and size boundaries.

## 5. Classify the outcome before choosing an action

An HTTP operation can give the client three broad kinds of evidence:

| What the client observes | What is known | What cannot yet be concluded |
| --- | --- | --- |
| A complete 2xx response | The server returned a success result under the API | Side effects outside that API contract |
| A 4xx/5xx response | A server or gateway returned a status and may include an error body | Whether that status means the operation created no effect |
| Timeout, reset, or truncated body | The client did not receive a complete result | Whether the server received, processed, or committed the operation |

A status communicates the meaning assigned to that response by HTTP and the API. For example, 503 describes a server temporarily unable to handle the request; the payment provider still has to specify whether any scenario can record a transaction before returning an error. Do not infer “5xx means nothing happened” unless the business contract says so.

Build a mapping from statuses and errors to client actions from the provider’s documentation. Some errors require correcting the request or credentials; some permit waiting and retrying; others require looking up the operation. That decision belongs to the adapter or service, not to a Transport that understands only HTTP mechanics.

## 6. A retry must pass several checks

Before starting another attempt, ask:

1. Could the operation have reached the server or created an effect?
2. If the same operation is sent again, does the server guarantee that it recognizes it as the same operation?
3. Can the client recreate the request with the same identity and content?
4. Does the next attempt fit within the time and attempt budgets?
5. Does the specific error or status permit a retry under the API contract?

If the answer to the second or third question is no, a POST can create a new effect. When the first outcome is unknown, querying or reconciling is usually safer than issuing a new intent. If the API confirms that the request was not applied, the client may correct the cause and send it; that evidence must come from the protocol or provider, not merely from the fact that the client stopped waiting.

A retry also cannot fix a business error. A payment rejected because a card expired will not succeed by repeating the same data. A misconfigured endpoint should not receive more traffic just because a loop can call it again.

## 7. Idempotence describes the intended effect

RFC 9110 calls a method idempotent when the intended effect on the server of multiple identical requests is the same as that of one request. Under HTTP, GET, HEAD, OPTIONS, TRACE, PUT, and DELETE are idempotent methods. Idempotent does not mean that every response is byte-for-byte identical: a repeat may return a different representation or status without creating another intended effect.

POST is not generally defined as idempotent. An individual API can still define a POST operation so that repeating the same identity represents the same operation. In that case, safety comes from the API contract and its implementation, not from the client adding an arbitrary header.

RFC 9110 also advises clients not to automatically retry a non-idempotent request unless they have a way to know that the operation is actually idempotent or that the original request was never applied. That is why method, status, and transport outcome must be interpreted with the resource semantics instead of using a list of network errors to retry everything.

## 8. The server must enforce an idempotency key

In this example, the client attaches payment-op-17 to both attempts. The key identifies an intent to charge, not one transmission. A retry for the same operation reuses the key and payload; a new operation gets a new key.

The header alone is not enough. The provider must define the key’s scope and retention period, how concurrent requests with the same key are handled, what happens when the payload differs, and which result is replayed. The server usually needs to record the key and outcome in a way that survives crashes and concurrent requests. Without those commitments from the provider, the client cannot create “exactly once” by sending a header. The API-side design for storing keys, handling concurrent duplicates, and replaying results is examined in more depth in [the note on idempotency and concurrent updates](/en/notes/go/api-idempotency-and-concurrent-updates/).

Generate and store the key at a business boundary that can preserve operation identity across retries; do not create a new key on each client call. Avoid logging the key, token, or sensitive payment data. Track the operation with an approved internal ID, attempt number, filtered status or error, and remaining time.

## 9. The body must be recreated with the same content

A request body is usually consumed by a send. A retry cannot assume that it can reuse a reader that has reached EOF. Keep the payload needed for the request or provide a factory that produces a fresh body from the same data. For a stream too large to buffer, use a source that can be reopened or decline to retry after consumption.

http.NewRequestWithContext can set GetBody for common body types such as bytes.Reader, bytes.Buffer, and strings.Reader. Transport uses GetBody to replay a body under some of its policies, but the ability to reproduce bytes does not prove that the operation is safe to repeat from a business perspective.

~~~go
func newChargeRequest(
    ctx context.Context,
    endpoint string,
    key string,
    payload []byte,
) (*http.Request, error) {
    req, err := http.NewRequestWithContext(
        ctx,
        http.MethodPost,
        endpoint,
        bytes.NewReader(payload),
    )
    if err != nil {
        return nil, err
    }

    req.Header.Set("Content-Type", "application/json")
    req.Header.Set("Idempotency-Key", key)
    return req, nil
}
~~~

The caller invokes this factory for each attempt to create a new Request and Body, while passing the same key and payload for the same operation. The example only shows how to recreate a request; the provider must actually support the key for sending it again to prevent duplicate effects.

## 10. Go Transport's implicit retry has narrow conditions

The Go 1.27.4 documentation says Transport may retry after a network error if the connection was previously used successfully, the request is considered idempotent, and the request either has no body or has GetBody to recreate it. For this internal retry purpose, Transport considers GET, HEAD, OPTIONS, TRACE, or a request with an Idempotency-Key/X-Idempotency-Key header to be idempotent.

That is Go Transport's criterion, not a check that the payment provider stores the key. Adding Idempotency-Key may place the request in the category eligible for Transport retry under those conditions, but the header does not require the server to support idempotency. In the payment example, enable that retry behavior only after verifying the provider contract; otherwise, a lower-level mechanism may repeat a POST that the application expected to send only once.

In addition to internal retries, the application may call Do multiple times. Thus, “one loop iteration” does not always mean “one network send.” Metrics and traces should distinguish the logical operation from the number of HTTP exchanges; the number of sends depends on Transport conditions, redirect policy, and application retry layers.

## 11. One operation needs one total budget

Assume the caller gives the payment operation 1.5 seconds. That budget includes waiting for a connection, sending the request, waiting for a response, reading its body, and the pause before a retry. If every attempt creates its own 1.5-second timeout, two attempts and a backoff can keep the operation alive beyond the caller’s limit.

Create the deadline at the operation boundary, then give each attempt a shorter child deadline if necessary. A child deadline cannot outlive its parent. Before waiting for backoff or opening another attempt, check that the total context remains active and leaves enough time for the work.

~~~text
Operation budget: 1,500 ms, starting when the use case begins
Each attempt: at most 600 ms and never beyond the operation deadline
Send the request; read/close the response body during the attempt lifetime
End the attempt: call cancel to release the child context
Backoff: wait only while the operation context is live and policy permits retry
~~~

The 1.5-second and 600-millisecond limits only illustrate the relationship between a total budget and an attempt limit. They are not recommended settings for every payment provider. [The note on time budgets and retries](/en/notes/go/timers-tickers-and-time-budgets/) explains how to include waits between attempts; this note uses the budget to decide whether another request still fits.

## 12. Different timeout settings bound different phases

An HTTP request may pass through five phases: establishing a TCP connection, performing a TLS handshake when using HTTPS, sending the request, receiving response headers, and reading the response body. Match each timeout to the phase it is meant to limit:

| Phase | Related limit | Boundary to remember |
| --- | --- | --- |
| Establish TCP connection | `net.Dialer.Timeout` through `Transport.DialContext` | Bounds dialing; waiting for a busy pooled connection needs an overall deadline |
| TLS handshake | `Transport.TLSHandshakeTimeout` | Applies only to the TLS handshake |
| Send request | Request context or `Client.Timeout` | This table has no field that limits only this phase |
| Wait for response headers | `Transport.ResponseHeaderTimeout` | Starts after the complete request, including its body, is written; excludes response-body reading |
| Read response body | Request context or `Client.Timeout` | `Client.Timeout` keeps running after `Do` returns while the caller reads the body |
| One complete call | Request context or `Client.Timeout` | Covers connection acquisition, redirects, and body reading; zero `Client.Timeout` means this limit is disabled |

The request context tells Transport how long the caller permits the entire request to live: from acquiring a connection through sending the request, receiving headers, and reading the response body. http.Client.Timeout limits one Client call and includes connection time, redirects, and reading the body; its timer continues after Do returns while the caller reads the body.

Transport timeout fields such as TLS handshake and ResponseHeaderTimeout bound individual phases. ResponseHeaderTimeout starts after the complete request has been written and does not include response-body reading. A phase limit cannot replace a total deadline.

Choose an explicit operation budget and any necessary phase limits. If both Client.Timeout and a request context are used, whichever expires first limits the call; keep them consistent so they do not create surprising competing timeout sources. A zero Client.Timeout means that Client does not set that limit; it is not a reason to omit a context deadline or service timeout policy.

The book's example configuration sets `Client.Timeout` to 5 seconds for the whole call, while dialing, the TLS handshake, and waiting for response headers each get a 1-second timeout. Those three 1-second limits protect their respective phases; they do not add up to a guarantee that the request finishes in 3 seconds. The 5-second total cap still covers those phases, redirects, and body reading.

## 13. Choose a retry policy with a cap

A policy needs a maximum attempt count, a maximum duration per attempt, a total duration, and a definition of which outcomes permit another try. Exponential backoff with jitter can prevent many clients from waking and sending traffic at the same time; that is a system design choice, not an automatic Go or HTTP guarantee.

If a 503 response includes Retry-After, RFC 9110 lets the server indicate a time or number of seconds to wait before a follow-up. The client must parse the value, apply its own delay cap, and stay within the total budget. A wait hint does not make a non-idempotent request safe; check the operation contract first.

| Situation | What to consider |
| --- | --- |
| The operation context has been canceled | Stop; do not start another attempt |
| The request is invalid or unauthorized | Correct the data or credentials under the contract; do not repeat unchanged forever |
| 503 with Retry-After | Wait and retry only if the operation is safe and the delay fits the budget |
| Network error after sending a payment POST | The outcome may be unknown; the same key is safe only if the provider commits to it |
| Response body is truncated | A lookup or retry with the same operation identity may be needed |
| The provider declines the card | Return the business result; retrying does not change the cause |

This table structures the questions; it is not a universal rule for every API. The provider contract determines how each particular status and error is classified.

### Retry and fallback solve different problems

Retry sends the operation again to the same dependency; fallback chooses another way to meet the request. The Cookbook lists bounded retries, switching to a configured alternate host, finding another instance through a registry, durably accepting a request into a queue and returning `202`, or stopping and reporting failure. These are choices governed by each operation’s contract, not a sequence the service should always exhaust.

More dependencies add more places where an operation can fail. If dependencies were independent, the chance that the whole operation succeeds would be approximately the product of their individual success probabilities; this model shows why fan-out reduces end-to-end reliability. Real incidents often share causes, so do not assume failures are independent or that every system follows one exponential curve. Identify critical dependencies and failure modes instead of only counting services.

Changing hosts does not create an equivalent substitute. For reads, a cache or alternate replica fits only when the consumer accepts staleness and the API can communicate freshness. For writes, switch hosts only if they share the same authoritative data and enforce the same identity/idempotency contract; otherwise both may accept writes and diverge. Discovery finds an endpoint; it does not prove that the endpoint has the same state or capabilities.

Dynamic fallback uses a registry to find another instance instead of switching to a fixed host in configuration. [The service-discovery note](/en/notes/system-design/service-discovery-proxies-and-sidecars/) explains who updates the registry and why a discovered endpoint may already be stale or incompatible.

A queue changes the contract too: return `202 Accepted` only after durable acceptance under a stated condition, and provide a status resource or another way to continue. If the operation has already created side effects in other services, decide whether the workflow waits for the dependency, stops unfinished work, or compensates; the caller must not treat `202` as the final result. Multi-step coordination is covered in [the note on workflows, progress, and compensation](/en/notes/go/api-hypermedia-workflows-and-progress/).

Recipe 5.16 points out that retries and static or dynamic fallbacks can usually stay hidden inside the API handling the request. A queue is different: the caller can see that the operation is unfinished and needs a way to track it. If earlier steps already caused side effects — for example, inventory was reserved but delivery could not be scheduled — the workflow must define whether it waits, cancels remaining work, or runs a compensating action. Compensation is a new operation that can fail; it does not turn several services into one atomic transaction. Publish the status and next action instead of making the caller guess.

The book also advises against blindly retrying methods it treats as non-idempotent, such as POST and PATCH. Apply that advice with the actual contract in mind: an HTTP-idempotent method is a starting point, while a POST operation is retry-safe only when the API/provider enforces deduplication identity; PATCH is not automatically idempotent either. A method name or header does not replace checking the upstream contract.

Keep retry/fallback policy inside the service that owns the operation; an external “mitigation service” can become another failed dependency. Backoff, jitter, attempt caps, a total deadline, and rules for stopping calls to an overloaded upstream limit how much callers amplify an incident. Recipe 5.16 names 408 and some 5xx responses as candidates to consider, but a status code alone does not prove that a request created no effect or can safely move to another host. Follow the provider’s contract, idempotency, data state, and actual recovery capability.

Recipe 5.16 deliberately leaves out Circuit Breaker because the book focuses on M2M. That is a scope boundary, not a conclusion that the pattern is unnecessary. See [Circuit Breakers, Bulkheads, and Fallbacks](/en/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) when callers need to stop repeatedly invoking a failing dependency.

## 14. Set the data for the payment trace

Assume payment-op-17 charges 120,000 VND for ORD-17. The application allows 1,500 ms total, each attempt may run for at most 600 ms, and policy permits at most two attempts. The provider commits to a key unique within the merchant scope, stores the result for 24 hours, and replays the first request’s result when the same key and payload are sent again.

Assume the payload is byte-for-byte unchanged, the endpoint does not route the request to a different provider, the key does not expire during the trace, and the provider stores the key and effect according to its contract. These conditions make the example’s outcome possible; removing one of them changes the reasoning.

| Point | Elapsed time | Event |
| --- | ---: | --- |
| Start | 0 ms | Create the operation and key payment-op-17 |
| Attempt 1 | up to 600 ms | Send POST with the fixed key and payload |
| Backoff | 100 ms, illustrative | Wait only if the total context remains active |
| Attempt 2 | up to 600 ms | Create a fresh request/body but keep the same key and payload |
| Finish | before 1,500 ms | Receive a result or report an unresolved state for reconciliation |

The 100-millisecond pause is only there to make the arithmetic traceable. If attempt one takes all 600 ms, then the 100-ms pause and a full 600-ms second attempt total 1,300 ms, still within the 1,500-ms overall limit. The remaining time does not authorize a third attempt because the policy caps the count at two.

## 15. The first attempt may create an effect even when the client sees an error

The client sends the body. The provider receives the request, validates the key, creates the charge, and stores the result under its contract. The connection drops while the response is returning. Client.Do reports a network or deadline error, so the client has no response status to inspect.

On the client side, we know that the attempt did not provide a complete response. We do not know whether the provider never received it, received it but did not process it, or created the charge already. The application’s operation state is therefore “unknown,” not “definitely failed.”

This separates timeout from rollback. Canceling the context stops the client’s wait and signals cancellation to the transport; it cannot erase an effect the server has completed. Similarly, closing a request body or connection is not an undo command to the provider.

## 16. The second attempt repeats the operation only if it keeps the identity

If policy permits a retry and enough deadline remains, the application creates a new Request with the same key and body. It does not reuse the consumed reader or generate a new key. The provider looks up the stored key and returns the result for payment-op-17 rather than creating another charge.

The application reads and closes the response body, checks the status under the contract, and updates the order from the result it received. The total number of transmitted requests may be greater than one, while the number of business effects remains one under the stated provider commitment and assumptions.

If the second response is also lost, the operation is again unresolved from the client’s perspective. The same key may make another send safe within the contract’s retention period, but it does not permit unlimited retries. Stop according to policy, retain the operation identity, and use the provider’s lookup or reconciliation endpoint.

## 17. Change one condition: the provider does not enforce the key

Keep the client, timeout, payload, and two sends unchanged, but let the provider ignore Idempotency-Key. Attempt one creates a charge and its response is lost. Attempt two is treated as a new POST and creates a second charge.

An identical header cannot prevent duplication if the server does not interpret and store it. That is why a client cannot claim that a retry is safe just by adding a header or relying on the HTTP method. If the provider does not support keys, reconcile an unresolved POST before creating another charge operation.

Now change the payload but keep the key: many providers reject the request because one identity is attached to different content; others may behave differently. Follow the provider’s fingerprint/conflict contract instead of assuming that it will select either the new payload or the old result in one universal way.

## 18. Redirects and credentials also affect where a request goes

A Client may follow redirects automatically. With 301/302/303, Go Client may change the next request to GET or HEAD with no body; with 307/308, it preserves the method and body when GetBody is defined. A payment endpoint should therefore not treat a redirect as a harmless address change that cannot affect request semantics.

A redirect to another host also changes where credentials and headers might be sent. Go has a default policy for sensitive headers, but a payment endpoint should still define trusted hosts and redirect behavior explicitly. If the provider requires redirects, validate the destination URL, method, body, key, and authentication against the contract instead of blindly following a new URL.

## 19. Check your understanding: should a timeout create a new key?

A payment request has sent its body. The client waits until its deadline and receives no response. You know the payload left the process, but you do not know whether the server processed it. The system is considering retrying with a random new key “to make sure.”

Do not create a new key. A new key turns the second attempt into a new operation, so the provider may create another effect. If the provider supports idempotency, retry with the same key and payload within the contract’s limits. If it does not, query or reconcile before deciding whether to create another operation. The timeout describes the caller’s view.

## 20. Keep application policy separate from HTTP mechanics

Client/Transport know how to exchange HTTP, reuse connections, and apply context. The adapter knows the provider’s request and response format. The use case knows which operation is being performed and which key identifies it. Keep those decisions at their proper boundaries so one Do error does not become a command to retry every payment.

An operation can be observed using an operation ID, attempt number, remaining time, filtered status or error, and retry/reconcile decision. Do not log payment bodies, access tokens, or sensitive keys just to find a request in logs. When measuring latency, separate the total operation time from each HTTP exchange; otherwise retries can disappear inside a single number.

This note focuses on outbound HTTP clients. Inbound server timeout policy is covered in [the note on HTTP servers and request lifecycles](/en/notes/go/http-server-routing-and-middleware/). The business boundary and local transactions are covered in [the note on use cases and transactions](/en/notes/go/service-usecases-transactions-and-repositories/).

## References

- [Go net/http package, Go 1.27.4: Client, Transport, Request, and Response](https://pkg.go.dev/net/http@go1.27.4)
- [Go net package, Go 1.27.4: Dialer](https://pkg.go.dev/net@go1.27.4#Dialer): TCP connection timeout when the Transport uses this dialer.
- [Go io package, Go 1.27.4: Copy and Discard](https://pkg.go.dev/io@go1.27.4#Copy): stream data without retaining the entire body in a `[]byte`.
- [Go context package, Go 1.27.4](https://pkg.go.dev/context@go1.27.4)
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chapter 10: #79.1 “HTTP body” and #81.1 on timeout and connection pooling (PDF pp.270–278). Body closing, timeout boundaries, and pool defaults are checked against Go 1.27.4 documentation.
- [RFC 9110 §9.2.2: Idempotent Methods](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2)
- [RFC 9110 §10.2.3: Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3)
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 5, Recipe 5.16: R0251 covers the failure model and fallback choices on PDF pp.256–258; R0259 reads pp.259–261 on static/dynamic fallback, queued replay, retry eligibility, caller coordination, and workflow compensation. Retry limits and outcome safety route here.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: establish HTTP compression and persistent connection reuse before adding API-specific efficiency mechanisms.
- [RFC 9112 — HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html) and [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html): protocol-level connection and message behavior; compression and reuse do not remove application query or response-shape costs.
- [The note on time budgets and retries](/en/notes/go/timers-tickers-and-time-budgets/)
- [The note on Readers, Writers, and resource lifetimes](/en/notes/go/io-readers-writers-and-resource-lifetimes/)

