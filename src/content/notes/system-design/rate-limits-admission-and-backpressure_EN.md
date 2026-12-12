---
title: "Rate limits, admission, and backpressure: keeping a system stable under load"
category: "System Design"
tags: ["system-design", "rate-limiting", "admission-control", "backpressure", "load-shedding", "fairness"]
description: "Follow an overload burst to understand rate limits, concurrency admission, bounded queues, early rejection, and how a service signals overload to its callers."
updated: 2026-11-28
translationKey: "system-design/rate-limits-admission-and-backpressure"
draft: false
---

A search API usually handles 100 requests per second without trouble. When a customer synchronizes data, 90 requests might arrive almost at once. If the system accepts all 90 and lets them wait, many requests hold memory, connections, and worker time before they time out. If it rejects too early, a legitimate customer may lose access to the service. The problem is not choosing a limit that looks good; we must decide which work to accept, how long it may wait, how callers share capacity, and what they should do when the service rejects work.

## 1. Overload begins when work arrives faster than it can be completed

A service has finite capacity. Suppose a search backend has 20 concurrent processing slots and, in the simplified model used in this note, each request takes 200 ms to complete. If requests have similar costs and every slot stays busy, the system can handle about 100 requests per second: 20 slots divided by 0.2 seconds per request.

That number is an illustrative model, not a benchmark. In a real system, processing time varies with the query, cache misses, database load, response size, and deployment region. Estimate capacity from measurements of the resource that is saturating: CPU, a connection pool, a database, memory, or a downstream service.

To locate a CPU, memory, disk I/O, or network I/O bottleneck, start with measurements and profiling instead of raising quotas by intuition. The note on [capacity, latency, and queues](/en/notes/system-design/capacity-latency-and-queueing/) connects arrival rate, throughput, and processing time; the [observability note](/en/notes/system-design/observability-slos-and-incident-reasoning/) follows a symptom to the slow operation or code path.

When new requests arrive faster than they can be processed, in-flight work grows first; then the waiting work grows. Requests hold resources longer, latency increases, and timeouts or retries can add even more load. Load controls must interrupt this cycle before the whole service loses its ability to respond.

## 2. Different limits protect different things

Mechanisms often grouped under “throttling” act at different points in a request path:

| Mechanism | Question it answers | Example limit |
| --- | --- | --- |
| Rate limit | How many calls may a principal make during an interval? | 60 requests per minute per API key |
| Admission control | Is there enough resource to start this work now? | At most 20 search requests in flight |
| Queue bound | Is there finite room for work that has not started? | At most 20 waiting requests; reject when full |
| Backpressure | How do we tell the sender to slow down, stop, or change pace? | An informative rejection; a stream signals that it cannot accept more |
| Load shedding | Under pressure, which work should be dropped or reduced first? | Drop nonessential suggestions before the primary query |

A rate limit may protect a quota, cost, or user-level fairness. Admission control protects an active resource such as workers or connections. A queue absorbs part of a burst but converts it into wait time and memory use. Backpressure carries a signal back to the caller; load shedding is the decision to discard work so the remaining capacity can serve something more important. A request can pass through several of these limits during one call.

## 3. Requests per second do not tell us how many operations hold resources

Two APIs receiving the same 30 requests per second can create very different load. If each request completes in 100 ms, about three requests are in flight on average. If each takes two seconds, about 60 requests are in flight. This is Little’s Law under steady-state conditions: the average number of operations in a system equals the arrival rate multiplied by the average time each operation spends there.

Therefore, a requests-per-second limit does not replace a concurrency limit. An API can stay below its RPS quota while holding too many connections because a dependency is slow. Conversely, a lightweight request can complete quickly and produce high RPS without saturating CPU or the database.

Counting requests also assumes they have similar costs. A full-text search may cost more than reading an order status. We can charge different work units or set separate limits by route. A limit must protect the actual bottleneck; otherwise, a dashboard can show “below the rate limit” while the resource we need to protect is already full.

## 4. A policy must say who and what its limit applies to

A rate limit can apply to the whole service, an endpoint, a user, an application, a tenant, or an IP address. Each scope addresses a different risk. A global limit protects total capacity but can let one large tenant consume all shared resources. An endpoint limit protects an expensive operation without lowering the quota for a cheap one. A principal-based limit isolates customers, but the request must have an identity we can trust.

An IP address can be an option for unauthenticated requests, but many users may share a NAT or proxy. In that case, one IP-based limit accidentally groups them into one principal. Conversely, if identities are easy to change, a sender can evade a quota by spreading traffic across multiple keys.

The principal often follows the authentication method: an API that authenticates users may limit per user; one that authenticates applications may limit per application; an unauthenticated request may have to use its IP address. This is a design rule, not proof of identity: NAT can group many people under one IP, while shared or easily rotated application keys can make a quota ineffective.

The policy also needs to say whether bursts are allowed, what justifies a quota exception, which operations are essential, and whether the limit applies per instance or across the whole fleet. “Fair” does not always mean that every tenant gets the same number of requests: a customer may have a different contract or priority, and two routes may consume very different resources. Document limits so callers can design around them; a surprising quota change can break an application that is already running.

*Designing Web APIs* gives two common reasons to limit traffic: keep infrastructure available when call volume surges, and protect the product from abuse such as mass account creation or spam. Those goals may call for different policies. A limit should be easy to explain while still allowing legitimate use cases; a clear quota set too low can still break a valid integration. The book gives GitHub’s limit as up to 5,000 requests per hour; that is a publication-era figure, not a current quota. It also contrasts Twitter’s per-endpoint limits with GitHub/Facebook’s single API-wide limits. “API-wide” here means shared across endpoints; it does not say whether counters are local to each replica or coordinated across the fleet. These are historical examples of policy granularity, not descriptions of the services today.

Before granting a quota exception, check three things: whether the use case is valid and benefits customers; whether an existing API or a less costly path can achieve the same result; and whether current infrastructure can support the requested rate. The expert-advice box on p.118 adds that external APIs need careful attention to availability, reliability, and security; it uses Stripe’s payment infrastructure as an example of a service whose failure has serious consequences for customers’ businesses. The following page continues with distinguishing critical from less important calls to keep a payment API available. A quota policy should not accidentally remove capacity needed by a core operation.

The book also describes an Uber example from the edition’s publication period: every developer had a limit; calls against real accounts required additional permission; and requests for higher quotas needed to explain why. When the team saw an unusual traffic increase, it investigated before deciding whether to throttle. The section also describes terms of service that clearly explain enforcement: warn, request remediation, and, in cases of abuse, revoke access. This is a historical example of API-access governance; a real service’s quotas and enforcement must match its published policy and current terms.

*Designing Distributed Systems* adds a reverse-proxy example: a policy can consider source IP, request path, and login state; the book suggests a lower limit for anonymous requests and a higher one for authenticated users to reduce abuse and the impact of a misconfigured load test. These are policy dimensions, not universal thresholds. Login can improve accountability and require a caller identity, but it is not a strong barrier if an attacker can create many accounts, and it does not absorb a volumetric attack. The IP seen by a proxy may represent many people behind NAT; login state is useful only if it comes from a trusted authentication path. Apply identity after a verified proxy boundary, and keep volumetric network-edge protection as a separate layer.

## 5. A token bucket limits the average rate while allowing a bounded burst

The limiter sits on the request path, so each check must be lightweight enough not to add material API latency. *Designing Web APIs* names Redis and Memcached as examples of in-memory stores that can share state across servers. These are publication-era examples, not a requirement to use those products. When choosing a state store, account for the read/write latency and what the limiter does if the store is unavailable.

Imagine a bucket that holds at most 60 tokens. Tokens are added at a rate of 30 per second. Each request consumes one token. If the bucket is already full, a new token is discarded; if a request arrives with no tokens left, the limiter rejects it.

If the bucket starts full, it can admit 60 requests at once. Capacity then recovers at 30 requests per second. Over a long interval of Δ seconds, the ideal limit is at most 60 + 30 × Δ requests, assuming the bucket starts full and each request costs one token. Burst capacity and refill rate are separate parameters: lowering the refill rate does not remove the burst if the bucket remains large.

A token bucket fits a service that can tolerate a short spike above its sustained processing rate, such as a small synchronization burst. If the backend cannot tolerate a burst, the bucket must be smaller or the policy must use another mechanism. A per-user bucket also does not limit total fleet load; thousands of users staying within their own quotas can still create a large burst.

To store a per-user bucket, a key-value store can keep the available-token count and the latest update time. The book’s example uses a regular limit of 20 requests per minute and a burst capacity of 50. When a request arrives, the limiter calculates how many tokens to refill based on elapsed time, caps the result at the bucket capacity, then checks and subtracts the request’s cost. If there are not enough tokens, it rejects the request; otherwise, it stores the remaining balance and new timestamp. The practice figure on p.121 uses a smaller example—four requests per minute with a capacity of eight—to trace refilling and bursts.

With concurrent requests, reading state, refilling, checking, consuming, and writing must be one atomic transition for a given key. If two requests read the same balance and then each writes a result, both may be admitted even though the bucket only had enough tokens for one. This is an implementation consequence of the algorithm; a key-value example does not itself guarantee atomicity.

## 6. A fixed window is simple; a sliding window smooths the boundary

A fixed-window counter counts requests in each fixed interval. With a limit of 100 requests per minute, the counter for 12:00 resets at 12:01. This is easy to implement and explain, but there is a boundary case: a client can send 100 requests at 12:00:59.9 and another 100 at 12:01:00.1. Nearly 200 requests pass in about 0.2 seconds even though the policy says “100 per minute.” In the book’s implementation, the counter can be keyed by user and current minute, with the counter expiring when the window ends. Each request increments it, and a request above the limit is rejected. Concurrent requests still need a safe increment/check so the limiter does not overshoot.

A sliding-window counter tracks smaller buckets inside a moving interval. The book’s example divides one minute into 60 one-second buckets, sums those still inside the previous minute, and then decides. A simpler variant can sum the previous 59 buckets; the trade-off is a looser limit around the boundary. This reduces bursts caused by fixed-window boundaries, but it needs more counters to store and update. Finer buckets provide a closer time-window measurement, at the cost of more state and updates.

No algorithm chooses the right policy by itself. A token bucket allows a defined burst; a fixed window accepts bursts near its boundary; a sliding window adds state to limit traffic over a moving interval. Choose an algorithm based on the protected resource and the client experience you need, then try the policy in logging-only mode before rejecting real requests.

## 7. A fleet-wide limit must account for multiple replicas

Suppose an API has three replicas and the fleet-wide policy is 60 requests per second. If each replica keeps a local limiter set to 60, a client routed across all three could pass close to 180 requests per second. Each limiter is still “correct” according to its own state; the mistake is interpreting a local limit as a fleet-wide promise.

There are several ways to handle this. Each replica can receive part of the quota, such as 20 requests per second, but uneven load can make one replica reject while another still has capacity. A shared counter sees more requests, but each decision needs another dependency call and creates a contention point. A distributed limiter can allow bounded error in exchange for fewer round trips. The choice depends on acceptable overshoot, decision cost, and request distribution.

Do not treat “distributed counter” as a synonym for “exact limit.” Amazon API Gateway describes its throttle as a token bucket and explicitly says configured values are best-effort targets rather than hard ceilings. If a quota is a billing or safety commitment, choose a mechanism with the required guarantee and verify its behavior when the counter store or its network path fails.

## 8. Admission control limits in-flight work at the bottleneck

Admission control decides whether to start another operation. For a search API, a semaphore or bounded worker pool can cap concurrent queries. When all slots are in use, the service can reject immediately, wait for a defined period, or put the request in a bounded queue. Every option still needs a limit; waiting indefinitely creates a hidden queue in memory, a connection pool, or goroutines.

Enforce limits near the resource they protect. A gateway can limit traffic entering a service, but a database, an intermediate dependency, or a fan-out operation can have its own bottleneck. A gateway does not know by itself how many database connections a specific query needs. Internal components also need to protect themselves and communicate overload outward.

An admission signal might use in-flight work, queue depth, memory, CPU, tail latency against an SLO, or a dependency quota. If the service waits until every connection is stuck before rejecting, callers get the signal late and latency has already risen. Set the limit below the measured failure point, with headroom for variation and autoscaling delay.

## 9. A finite queue trades rejection for waiting; it does not remove the cost

A queue absorbs a short burst when requests arrive faster than workers can process them. If the average arrival rate is λ and the completion rate is μ, then when λ exceeds μ, the backlog grows by about λ − μ per second until the queue fills. A queue only delays the decision for a finite burst; it cannot stabilize sustained load when input remains above output.

A queue needs limits on item count, total bytes, and work age. Twenty waiting requests do not always cost the same: each can retain a body, metadata, context, buffers, and an object graph. A deeper queue also means more waiting. If a request’s deadline expires before a worker starts, processing it only spends capacity on work whose caller is no longer waiting for a result.

In a simplified model, if every operation ahead takes 200 ms and there are 20 workers, a queue can make the last request wait for one processing wave. Real wait time can differ because some requests cost more, retries arrive, and other tenants share the pool. Set both a wait-time bound and a queue-depth bound; when either is reached, decide whether to reject, drop work that is no longer useful, or move it to an asynchronous path.

## 10. A synchronous queue and asynchronous job acceptance are different contracts

In a synchronous API, the caller waits for a result on the current request. A short queue inside the service only helps if the work can still finish within the caller’s deadline. Putting a request into a queue does not mean the system has processed it; it only promises to work on it later.

If work can continue after the HTTP connection ends, design it as an asynchronous job. The API might return 202 Accepted with an identity or URL for checking status, but “accepted” does not mean “completed.” The contract needs to say where the job is stored, how long it is retained, how the caller checks status, how duplicates are handled, and when a result is available. A durable queue also needs its own quotas, retention bounds, and failure handling.

Do not move synchronous work into a durable queue just to hide latency without changing the API. The caller still thinks it is receiving an immediate result while the service has returned work that is unfinished. Queue-based load leveling is a better fit when the business process can separate the time a task is accepted from the time it is processed; it is a poor fit when the caller requires a low-latency synchronous response.

## 11. Trace a burst that exceeds capacity

Suppose the service has 20 concurrent processing slots, each search request takes exactly 200 ms in this illustrative model, a synchronous queue holds at most 20 requests, and the caller’s deadline is 500 ms. Ninety requests arrive together while the service is idle. These assumptions make the trace calculable; they do not represent real performance.

| Time | Running | Waiting | Decision |
| --- | ---: | ---: | --- |
| t = 0 | 20 | 20 | 40 requests are accepted; the remaining 50 are rejected because all 20 processing slots and all 20 waiting places are full |
| t = 0 to 0.2 seconds | The first 20 are processing | 20 requests in the queue | No more work enters the full queue |
| t = 0.2 seconds | The next 20 start | 0 | The first wave completes and the 20 waiting requests begin |
| t = 0.4 seconds | 0 | 0 | All 40 accepted requests have completed within the 500 ms deadline |

The queue does not let the service process 90 requests at once; it holds 20 requests for the next wave. The 50 early rejections do not hold workers until timeout. In a real system, use measured processing-time distributions and account for network and downstream steps in the deadline; an average of 200 ms is not a p99 guarantee.

## 12. When one condition changes, the queue can hold expired requests

Change only one condition in the trace: each request now takes 400 ms instead of 200 ms. Keep the same 20 slots, 20-request queue, and 500 ms caller deadline. The first 20 running requests might finish in about 400 ms. But a waiting request must wait almost 400 ms for a slot and then needs another 400 ms to run: nearly 800 ms total, beyond the deadline.

In this case, keeping the queue cap at 20 still limits memory; it does not ensure that queued work remains useful. Admission policy must consider expected wait plus remaining processing time. If that estimate exceeds the remaining deadline, reject early or move the request to an asynchronous job only if the contract allows it. Requests already waiting should also be dropped or canceled after the caller stops waiting, if the operation has not reached an irreversible step.

Canceling a context does not undo a side effect that has already committed. Request cancellation can stop work that is no longer needed, but it does not replace idempotency or status checks after an unknown outcome. [Timeouts, retries, jitter, and hedging](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) explains that boundary further.

## 13. Accepting everything and timing out has different costs from rejecting early

If a service accepts every request, a caller might see an error only after waiting through its deadline. During that time, the request uses memory and permits, holds connections, contends for downstream resources, and can be sent again by the client. With a side-effecting operation, a timeout can also leave the caller unsure whether the work completed.

Early rejection reduces wasted work and sends a signal while the caller may still have time to choose another action. In exchange, the service rejects a request that might have succeeded after waiting longer; the caller must understand the reason, and a limit set too low can create artificial unavailability. Rejection itself also consumes CPU and bandwidth to receive enough information, so keep the rejection path cheap and, where possible, run it before expensive steps.

There is no single right answer for every request. If work remains valuable after a user closes a page, a job queue might fit. If a user is waiting for an interactive result, a long queue may be worse than an immediate overload response. The design depends on the deadline, cancellation behavior, retry semantics, and which work must retain capacity first.

## 14. Fairness and load shedding preserve capacity for necessary work

A tenant’s burst can fill all workers and the shared queue. Limits by principal, separate queues, endpoint quotas, or weighted scheduling can prevent one tenant from consuming all capacity. If there are critical and deferrable flows, a policy can reserve some resources for critical work or shed nonessential work first.

Hard per-tenant limits have a trade-off: unused capacity for tenant A might not be available to tenant B. Borrowing capacity improves utilization but needs to ensure that another tenant can still get work admitted when it needs it. Weighted fairness needs a clear metric: request count, CPU time, bytes, downstream cost, or priority. “One request per tenant” is not fair if one request can run longer than hundreds of others.

Load shedding might reject part of a request, disable suggestions, reduce response detail, or defer low-priority work. If a response omits content, say so in the contract and interface; do not return a result that looks complete when an important part was dropped. [Circuit breakers, bulkheads, and fallbacks](/en/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) further distinguishes resource isolation from business fallback decisions.

Rate limits can also reduce incident impact: preserve capacity for critical flows and heavily limit nonessential traffic. This needs a clear policy for which work may be delayed or rejected; do not use an ambiguous “noncritical” label that accidentally sheds an essential flow.

## 15. A status code should describe the reason for rejection

HTTP 429 Too Many Requests is used when a request exceeds a rate limit. RFC 6585 allows the response to explain the condition and optionally include Retry-After to indicate how long to wait; the RFC does not prescribe how a server must identify callers or count requests. RFC 9110 defines 503 Service Unavailable for a service temporarily unable to handle a request, such as during overload, and allows it to include Retry-After. These status codes describe two common causes; keep their semantics consistent with the API policy.

For example, when an API key exceeds 60 requests per minute, a 429 with Retry-After can tell the client which quota it hit and when to retry. Chapter 6 illustrates <code>Retry-After</code> with a 36-second delay, then shows custom headers clients can use to inspect the limit, remaining requests, and reset time. In the book’s GitHub example, <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, and <code>X-RateLimit-Reset</code> report 60, 59, and a reset time in UTC epoch seconds; it also mentions a separate API for checking endpoint-level limits. These are examples from that edition, not a promise about current GitHub headers or quotas. <code>X-RateLimit-*</code> names are provider conventions, not fields standardized by RFC 6585.

*Designing Distributed Systems* also uses <code>X-RateLimit-Remaining</code> as an example custom field for the number of calls left and says that, in that edition, no standard field existed for this purpose. A remaining count is only a signal about a quota; a client still needs to know the scope, reset point, and how to handle a changed quota.

RFC 6585 allows a 429 response to explain the condition and optionally include <code>Retry-After</code>; RFC 9110 defines its value as a delay in seconds or an HTTP date. As rechecked on 2026-11-28, the IETF Datatracker lists version 12, published November 20, 2026, as an Internet-Draft, not an RFC or Internet Standard. Draft status can change, so check the Datatracker before relying on it for an implementation. If an API chooses to support the proposed <code>RateLimit-Policy</code> and <code>RateLimit</code> fields, its documentation should explain the policy and quota partition the server actually publishes; remaining quota is not a promise that the next request will succeed.

When all search slots and queue places are full even though the client remains within quota, 503 more clearly describes service-side overload. A body or header can explain the limit’s scope, without exposing unnecessary internal details. RFC 6585 also says a 429 response must not be cached.

Application-level rate limiting does not absorb a volumetric attack by itself: receiving requests and generating 429 responses still consumes resources. Network-edge protection and application policy address different boundaries; one does not replace the other.

Retry-After can contain a delay in seconds or an HTTP date. It is guidance about when to make a follow-up request; it does not prove that an earlier operation did not run or make a POST safe to repeat. Correct status semantics help a caller distinguish between slowing down because of its own quota and waiting for service capacity to recover.

## 16. Backpressure works only when callers actually reduce load

The server can emit a 429, 503, a Retry-After interval, a pause/resume signal on a stream, or an admission result. But if a gateway hides a downstream 503 and retries without a bound, load is amplified and the upstream layer cannot stop. Overload signals must travel back through the call chain clearly enough for callers to stop creating work that cannot complete.

Clients should honor Retry-After, bound retry attempts, add jitter so many clients do not retry at once, and automatically repeat only operations with appropriate semantics. The [timeouts and retries note](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) goes deeper into budgets, idempotency, and retry storms; here, the important point is that a retry is a new request that consumes capacity.

At the SDK layer, *Designing Web APIs* recommends reading quota headers, slowing requests when needed, handling 429, and waiting for the time the published headers indicate; the SDK should include sample code so developers can follow the guidance. Exponential backoff can reduce request rate during an outage, but it still needs bounded attempts, jitter, and idempotency rules. When the API publishes a specific wait interval, the client should use that signal instead of creating a synchronized retry pattern.

In Go, a handler can pass a request context to downstream calls so a deadline or client cancellation can stop work that is still stoppable. Receiving cancellation does not reverse a side effect that has already committed; the caller and service still need a contract for an unknown outcome. Backpressure is more than emitting a status code: every caller in the chain must understand the signal and react consistently.

## 17. Measure and adjust policy as a feedback loop

Before enabling a new limit, record in shadow mode which requests would be rejected. Compare the results by tenant, endpoint, operation type, and time; a policy may protect the database but still block valid use cases because its threshold is wrong. *Designing Web APIs* recommends checking impact before enforcement, adjusting thresholds so ordinary use is not blocked, and documenting quotas so developers can design their applications accordingly.

The book uses Slack in March 2018 as a rollout example: rate limits for API methods had been vague and often unenforced, so some applications discovered the limits only after enterprise customers installed them. The team analyzed use cases, chose thresholds that preserved common usage, and ran dark tests to see which applications would be affected. Some policies needed adjustment; in other cases, the client implementation was inefficient. Instead of enabling the limits without warning, Slack gave applications a short period to adapt and published clearer limits. The historical lesson is that impact testing and communication before enforcement can prevent a breaking integration change.

Starting with a cautious threshold and raising it when evidence and demand support doing so is often easier to manage than lowering a limit after applications depend on it. Reducing an actively used quota can break existing clients. A policy therefore needs a test phase, warnings, a change path, and rollback, not just a number switched on for every caller.

Choose an algorithm for the traffic pattern and the burst the system can tolerate. A token bucket fits a policy that permits a bounded burst; a fixed window is suitable if the system can tolerate boundary error; a sliding-window counter adds state to constrain a moving interval. The book notes that paid systems may need to allow bursts for responsive applications, while other services may choose fixed or sliding windows. This is a starting point for measurement, not a rule that a product category must use one algorithm.

Quotas also need a discovery path and a clear process for requesting an increase. Tell developers the limit and scope, how to see whether they are approaching it, and what information to provide when asking for more. The book’s 5,000-requests-per-hour GitHub example shows how a long window can still permit a large short burst; it mentions a smaller window, such as Twitter’s 250 requests per 10 minutes in the edition’s example. When reviewing an exception, check the reason, use case, current usage, capacity, and whether an existing API can meet the need at lower cost.

After enforcement, track accepted and limited requests by reason; concurrency; queue depth, bytes, and age; wait time; expired deadlines; p95/p99 latency; saturated resources; retries after overload responses; and downstream load. Separate client-quota rejections from service-wide capacity rejections. If we only count all 429/503 responses together, we do not know whether to adjust client policy or server capacity.

Change limits gradually, version them, and keep a rollback path. While autoscaling starts, throttling can keep the system below its hard capacity; throttling does not create capacity and does not rescue a queue that keeps growing under sustained overload. Adjust limits against SLOs and measured bottlenecks; if the bottleneck moves to the database, the system has only moved the overload.

## 18. Check yourself

**1. A token bucket holds 60 tokens and refills at 30 tokens per second. If it starts full, how many one-token requests can it admit at most over two seconds?**
At most 120 under the ideal model: 60 initial tokens plus 60 refilled in two seconds. This is a request-rate limit, not a limit on concurrent requests.

**2. A fixed window allows 100 requests per minute. Why can a client still send nearly 200 requests in a very short time?**
It sends 100 just before the end of one minute and another 100 immediately after the counter resets. Each window is valid on its own, but together they form a boundary burst.

**3. A service receives 30 requests per second and average processing time is two seconds. About how many requests can be inside the system on average?**
About 60 in steady state under Little’s Law: 30 × 2. A 30 RPS limit does not prevent 60 concurrent operations.

**4. Workers complete 100 jobs per second while a producer sends 120 per second. A queue has 10 free slots. How soon do they fill if the rates stay constant?**
The backlog grows by 20 jobs per second, so the 10 free slots fill in about 0.5 seconds. A short buffer cannot solve sustained input above the service rate.

**5. A client remains within quota, but all workers and queue places are full. Why is 503 usually a better fit than 429?**
The cause is that the service cannot accept more work right now, not that this client alone exceeded its rate quota. The response should help the caller understand that it must wait for capacity to recover.

**6. A synchronous API has a 500 ms deadline. A request would wait 400 ms and then take another 400 ms to process. Should the service queue it?**
Not if that estimate is reliable and no asynchronous path is part of the contract: the total of about 800 ms exceeds the deadline. Early rejection avoids holding resources for a result the caller will no longer wait for.

**7. Three replicas each enforce a local limit of 60 requests per second, while the fleet-wide requirement is 60. What could the effective limit become?**
If traffic passes through all three limiters, it can approach 180 requests per second. The service must divide the quota, coordinate a shared counter, or explicitly accept overshoot; each option trades fairness, latency, and accuracy.

## Read next

- [Timeouts, retries, jitter, and hedging](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) — share deadlines and bound retry costs after overload signals.
- [Circuit breakers, bulkheads, and fallbacks](/en/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) — isolate a slow dependency and choose a substitute with valid business meaning.
- [Microsoft Azure Architecture Center: Throttling pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/throttling/) — coordinate principal, resource, priority, and overload limits.
- [Microsoft Azure Architecture Center: Queue-Based Load Leveling](https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling) — asynchronous queues, bounded consumer rates, and growing backlogs when producers outpace consumers.
- [RFC 6585, §4: 429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) — 429 semantics, optional Retry-After, server-defined scope, and the rule that 429 responses must not be cached.
- [RFC 9110, §§10.2.3, 15.3.3, and 15.6.4](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) — Retry-After syntax, the meaning of 202 Accepted, and 503 for a temporarily unavailable service.
- [AWS API Gateway: Throttle HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) — a token-bucket example and the product’s best-effort throttling targets.
- [Go: Canceling in-progress operations](https://go.dev/doc/database/cancel-operations) — propagate context to stop work that is no longer needed.
- Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Scaling APIs”: physical PDF pp.95–102 (printed pp.81–88) for bottlenecks, throughput, and scaling layers; pp.116–130 (printed pp.102–116) for rate-limit goals, identity and scope, token-bucket state and refilling, fixed/sliding-window counters, rollout through dark tests and Slack, quota headers, and caller/SDK responses to 429 and exponential backoff. Provider names, values, and examples belong to that edition and may have changed. Detailed SDK support for pagination, gzip, caching, and API evolution is routed to specialist notes.
- Brendan Burns, *Designing Distributed Systems*, Chapter 5, PDF pp.68–72: reverse-proxy functions beyond caching; the p.69 example limits by source IP, request path, and login state; Figure 5-8 and pp.70–71 show HTTPS termination at Nginx before Varnish. The modules, sample headers, and manifests reflect the book’s edition, not current vendor guidance.
- [IETF HTTPAPI, RateLimit header fields for HTTP, Internet-Draft 12](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-ratelimit-headers-12): as rechecked on 2026-11-28, the Datatracker lists version 12, published November 20, 2026, as an Internet-Draft. It proposes <code>RateLimit-Policy</code> and <code>RateLimit</code>; it is not an RFC or Internet Standard. Check its status again before implementation.

Accepting requests and letting them time out keeps capacity occupied longer and may prompt callers to repeat work. Early rejection returns some valid demand to the caller and requires a clear response contract. Rate limits, admission, queues, and backpressure protect different boundaries; the system stays stable only when those boundaries match its bottleneck, deadlines, and the business value of the work.
