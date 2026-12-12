---
title: "Timeouts, retries, jitter, and hedging: keeping a request within budget"
category: "System Design"
tags: ["system-design", "timeout", "deadline", "retry", "jitter", "hedging", "idempotency"]
description: "Follow one reservation request through three service layers to understand end-to-end deadlines, retry amplification, idempotency, and hedged requests."
updated: 2026-11-17
translationKey: "system-design/timeouts-retries-jitter-and-hedging"
draft: false
---

A customer tries to reserve the last ticket. The API Gateway calls Checkout, Checkout calls Inventory, and Inventory writes to a datastore. If the store is slow, all three layers may wait. When a layer times out and retries, the number of calls farther down the stack can grow faster than the caller expects. The first attempt may even have committed successfully while its response was lost; a retry without a stable identity could reserve the ticket a second time.

We need to answer two different questions: how long should the caller wait, and if it has not received a result, may it send the operation again? A timeout limits waiting. A retry creates another execution attempt. Both decisions must fit within one request budget and the operation’s safety contract.

## 1. Why a slow request still consumes resources

A synchronous call costs more than the CPU time spent executing in a service. While waiting for a dependency, a request may hold a worker, memory, a connection, a pool slot, and queue capacity. If a dependency slows from 100 ms to 2 seconds, the same arrival rate can keep resources occupied much longer. Queues grow, responses slow down, clients time out and retry, and retry traffic continues using the resources of an already struggling dependency.

At a small scale, this can look like a few isolated failed requests. When many requests wait for the same slow dependency, failures form a feedback loop: slowness holds resources; resource pressure makes the service slower. Chapter 11 of *Building Microservices* describes a low-importance downstream service responding slowly, exhausting workers and taking down an entire website. A timeout on the connection was not enough when callers could wait indefinitely to acquire a worker from the pool.

### A slow request turns the pool into a bottleneck

Newman describes a classified-ads website gradually replacing older applications. Figure 11-1 shows the new application receiving external requests and forwarding them to three existing systems. At peak, the site handled roughly 6,000–7,000 requests per second; reverse proxies cached most traffic, but product searches—the most important part of the site—usually made a full round trip to the server. One old advertising system, used by less than 5% of customers and generating even less revenue, began responding slowly rather than disappearing completely.

The failure unfolded in stages:

1. A worker made an HTTP call to the advertising system and remained occupied while the call’s timeout elapsed.
2. New requests kept arriving and had to wait for a worker from the pool. The library had a timeout for this wait, but it was disabled by default.
3. All outbound calls shared one HTTP pool, so the slow service occupied workers that healthy dependencies also needed. The application kept sending traffic to a dependency already known to be unhealthy.
4. In the book’s account, the usual level of about 40 concurrent connections rose to nearly 800 within five minutes. Application nodes reached 100% CPU and the entire website stopped serving.

These figures describe the authors’ incident, not a general pool configuration threshold. The lesson is to bound both the time spent calling a dependency and the time spent acquiring a resource; a timeout after the pool does not bound the wait in front of it.

## 2. A timeout means the caller stopped waiting, not that the operation stopped

On an asynchronous network, a client cannot reliably distinguish the following cases just because it has not received a response:

- the request never reached the server;
- the request is waiting in a queue;
- the server is processing it;
- the server committed the change, but the response is delayed or lost;
- the server stopped before processing it.

DDIA emphasizes that after a timeout, the request may still be on its way to the server. TCP can confirm that the receiving kernel got bytes, but that does not prove the application processed or committed the business operation. To learn how far the operation got, we need an application-level response, a queryable status, or an appropriate protocol.

A timeout on the ticket reservation therefore often creates an **unknown outcome**, not a **business failure**. The caller can decide to stop waiting, but that decision cannot recall work that has left the process. [Distributed failures, clocks, and guarantees](/en/notes/system-design/distributed-failures-clocks-and-guarantees/) explains this uncertainty in more depth.

## 3. Distinguish a call timeout from the request deadline

Time limits have different scopes:

| Limit | Where it starts and ends | Question it answers |
| --- | --- | --- |
| Connection timeout | While establishing a connection to a peer | How long do we wait to open the connection? |
| Attempt timeout | During one specific RPC attempt | How long may this attempt take? |
| Request deadline | From the start of the original request until the caller needs a result | How much time does the whole request have left? |
| Pool or queue wait limit | While waiting for a worker, connection, or slot | Are we willing to keep this request in this queue? |

A total deadline should not be replaced with a fresh timeout every time the request crosses a service boundary. If Checkout uses 2 seconds and Inventory starts a new 2-second timeout, the original request may take close to 4 seconds, plus queueing and processing. Retries add more time if each attempt receives the full waiting period again.

An attempt timeout is usually a smaller limit: waiting for one try must not exceed the request’s remaining time. If the request has 120 ms left, starting an attempt configured to wait for 1 second is not useful. The caller must check the remaining deadline before starting more work.

## 4. One deadline follows the call tree

Set a deadline at the request boundary, then propagate the remaining time to dependencies. Each service subtracts time already spent and leaves enough for its own processing, response construction, sending the response back, and cleanup. A child request should not receive a new duration longer than its parent request.

We can express the next attempt’s wait limit as:

**attempt wait = the smaller of the attempt limit and the request’s remaining time after reserving time to complete the response.**

Suppose a request has an 800 ms deadline. The Gateway spends 90 ms authenticating; Checkout spends 140 ms reading the cart. Only 570 ms remain when it calls Inventory. If Inventory tries a dependency for 300 ms and then backs off for 100 ms, it should send another attempt only if enough time remains for that call and for Checkout and the Gateway to return a result. Inventory must not add a new 800 ms.

A deadline can be propagated as an RPC deadline or a remaining duration, depending on the protocol. Do not compare monotonic clock values from two machines: a monotonic clock measures duration on one machine, while a deadline protocol must account for clock boundaries and time in transit. [gRPC deadlines, cancellation, and retries](/en/notes/network/grpc-deadlines-cancellation-and-retries/) covers how this applies to gRPC.

## 5. Choose timeouts from goals and measurements, not one number for every request

A timeout that is too long keeps workers and connections occupied after the request has stopped being useful to the caller. A timeout that is too short creates false timeouts: a dependency may complete just afterward, but the client has already retried. If many clients do this together, request volume grows exactly when the backend is slow.

One starting point is to define the latency goal and acceptable false-timeout rate, then inspect the dependency’s latency percentiles. The AWS Builders’ Library describes choosing a percentile that corresponds to an acceptable false-timeout rate in its own environment, while also calling out real network latency, small latency shifts, and geographic differences. This is a measurement starting point, not a formula that every system should copy unchanged.

Check that the timeout really covers the work it is meant to bound. A socket option may not include DNS lookup, a TLS handshake, or waiting for a connection pool. If the timer starts only after a connection has been reused, new processes or deployments may see very different latency. The latency distribution, traffic mix, request size, and user goal can all change the right choice.

## 6. A retry is another request to execute the operation

A retry can help when a failure may be temporary: a dropped packet, a replaced replica, a broken connection, or a service briefly throttling requests. If the first attempt failed before the operation took effect, another attempt may succeed.

But from the caller’s perspective, a timeout does not say whether the first attempt failed before a side effect. A retry may resend the command while the original is still running, or after the original committed but before its response arrived. Separate three facts:

1. did the caller receive a response before its deadline?
2. did the server receive and process the attempt?
3. was the business effect committed?

A retryable operation needs both a suitable failure reason and a contract that makes repetition safe. “Network error” by itself does not answer either question.

## 7. Why retries can turn slowness into overload

A retry asks the called service to spend more time and do more work. When an error comes from a brief fault and capacity is available, another attempt may improve the chance of success. When the backend is overloaded, a retry sends more work into the same queue that is already too long. The backend spends resources on requests about to time out, those requests retry, and recovery becomes harder.

A simple calculation shows the direction of amplification. Suppose 1,000 requests arrive each second and 2% time out. If each timeout causes one retry, the backend gets up to 20 extra attempts per second for that group. If load pushes the timeout rate to 10%, retries add 100 attempts per second. If overloaded requests keep retrying without a limit, “trying to help” becomes another source of load.

Retries do not create capacity. They shift cost and probability of success between caller and callee. Whether to retry must depend on load and the cost of another attempt, not only on an error code.

## 8. Retries at multiple layers multiply calls to a dependency

Suppose one request passes through Gateway → Checkout → Inventory → Stock Store. Each layer allows **one retry**, so it can make up to two attempts to its child each time it is invoked. If a failure propagates back up and every layer starts its child call again, the number of leaf attempts multiplies:

**maximum leaf attempts = the product of attempts at each layer.**

Three layers with two attempts each can produce:

| Call boundary | Maximum attempts for one original request |
| --- | ---: |
| Gateway → Checkout | 2 |
| Checkout → Inventory | 2 × 2 = 4 |
| Inventory → Stock Store | 2 × 2 × 2 = 8 |

The Stock Store can receive eight calls even though the user sent one request. Counting every edge in the call tree, this example can create 2 + 4 + 8 = 14 internal RPCs.

If each layer allows three retries beyond the initial attempt, each layer has four attempts, and the database may receive 4³ = 64 attempts for one original operation. This is why Google SRE recommends looking at retries across the entire stack and avoiding independently multiplying retries at every layer. Usually, choose one layer to own retry decisions, unless each layer has a clear reason and shares the deadline, load limits, and operation identity.

## 9. Follow one ticket reservation through three retrying layers

Suppose a customer sends a POST to reserve a ticket for cart C-52. The Inventory Store initially has one ticket left. The request has a 2,500 ms total deadline. The Gateway retries Checkout once; each Checkout call to Inventory may be retried once; and each Inventory call to the Stock Store may also be retried once. Each Store attempt times out after 180 ms, and each retry waits 25 ms. To keep the arithmetic verifiable, ignore processing and network overhead; this is a model of caller-observed time, not a benchmark.

| Time | Event |
| ---: | --- |
| 0 ms | The first call to the Store starts. |
| 180 ms | The caller times out. The Store may have done nothing, may still be processing, or may have recorded the reservation while its response was lost. |
| 205 ms | Inventory sends attempt two. |
| 385 ms | Attempt two also times out; Inventory returns an unknown result to Checkout. |
| 410 ms | Checkout retries its Inventory call; the Store receives attempt three. |
| 615 ms | After a timeout and backoff, the Store receives attempt four. |
| 795 ms | The second Inventory call has also expired; Checkout returns an error to the Gateway. |
| 820 ms | The Gateway retries Checkout; the Store receives attempt five. |
| 1,025 ms | The Store receives attempt six after backoff. |
| 1,205 ms | This Inventory invocation expires; Checkout makes its final Inventory call in the second Checkout invocation. |
| 1,230 ms | The Store receives attempt seven. |
| 1,435 ms | The Store receives attempt eight. |
| 1,615 ms | Attempt eight times out; the Gateway returns an error before the 2,500 ms deadline. |

There are eight attempts directed at the Store and seven 25 ms waits: 8 × 180 + 7 × 25 = 1,615 ms of caller waiting under these assumptions. The original request still has one 2,500 ms deadline; each layer must not start its own 2,500 ms clock. If attempts take longer or queueing remains, the shared deadline can reject a retry before it is sent.

A timeout does not prove that the Store stopped working. The first attempt may still be running when attempt two arrives. Therefore, the amount of work actually in flight can be greater than what the timeline suggests; the table counts requests the caller sent and how long it waited.

Now change one condition: each Store attempt takes 400 ms instead of 180 ms; keep the 2,500 ms deadline and 25 ms backoff. Completing the full retry tree would take 8 × 400 + 7 × 25 = 3,375 ms of caller waiting. The shared deadline stops the request at t=2,500 ms: five attempts have timed out, and attempt six, which started at t=2,125 ms, is still running when the deadline arrives. The Gateway does not start attempt seven. It sends cancellation downstream, but attempt six still has an unknown outcome unless the Store confirms it stopped or the reservation status is queried.

## 10. Side effects need a stable identity across attempts

Suppose the first attempt committed the ticket reservation, but its response was lost at the Store. If attempt two looks like a new command, the Store may decrement inventory again or create a second reservation. The caller cannot resolve this ambiguity by changing the timeout.

An API can receive an idempotency key representing **one business intent**, such as <code>reserve-cart-C52</code>. The Gateway, Checkout, and Inventory keep the same key across every retry. The Store records the key with the result or processing state; when it sees a known key again, it returns the earlier result or an in-progress status instead of creating another reservation.

To protect against two concurrent requests, the side-effect owner must check the key with a suitable atomic operation. If it writes the reservation and the deduplication key in separate transactions, a crash between the writes still leaves a duplicate window. The same key with a different business payload should be rejected or handled as a conflict, not silently treated as a new command.

Idempotency protects the effect controlled by the receiver; it does not guarantee every side effect happens exactly once. If the Store calls a payment provider or sends an email and crashes before recording the result, that boundary needs its own identity and reconciliation mechanism. Do not generate a new key for each attempt when the goal is to identify attempts belonging to the same intent.

*Building Microservices* illustrates this with a points-credit command. A payload containing only `amount=100` cannot tell whether two deliveries represent the same intent: applying it twice credits 200 points. Adding an order identifier such as `forPurchase=4567` lets the points bank record at most one credit for that order. In event processing, multiple workers may see the same event or a broker may redeliver a message, so the identity must describe the specific business operation. An idempotent operation does not make the whole service or every call identical: logs can still record each attempt and response time. HTTP defines some methods, including GET and PUT, with idempotent semantics, but the handler must preserve those semantics; the method name does not create the guarantee.

## 11. Retry only when both the error and the operation allow it

Before retrying, answer two questions:

- **Might this failure go away by itself?** A short timeout or throttling can be temporary; a malformed request or missing permission usually will not be fixed by sending the same request again. An HTTP code is only a signal under the API contract: eventual consistency or a particular API can make the rule different.
- **If the command already took effect, is it safe to send again?** A read usually has little state risk, but still uses capacity. Creating a reservation, charging money, or sending an invitation has side effects and needs idempotency or a queryable operation status.

A timeout after sending a write should become a state such as UNKNOWN or verifying, followed by a status lookup using the business identity or a retry with the same idempotency key under the contract. Do not turn “unknown” into “not done” just to give the UI a simpler answer. A business error such as “no tickets available” is different from a transport failure and usually should not be retried automatically.

## 12. Backoff and jitter spread retries over time

If thousands of clients time out together, wait exactly 100 ms, and then all retry together, the server receives another synchronized burst. **Backoff** increases the wait after each failure; one form of exponential backoff uses:

**base delay for attempt n = the smaller of the cap and base × 2^(n−1).**

Exponential backoff has a cap so the wait does not grow forever. But if every client waits exactly the capped duration, they can still create regular traffic bursts. **Jitter** adds randomness—for example, choosing a delay from zero to the base delay—so clients spread their retries across time. This is one common implementation, not the only formula.

Jitter reduces correlation among retries; it does not make an operation safe, reduce the maximum number of attempts, or add time to the deadline. If the server provides a retry time under its contract, combine that guidance with limits, appropriate jitter, and the remaining deadline. The AWS Builders’ Library and Google SRE explain why randomized exponential backoff is useful and how synchronized retries can amplify an outage.

## 13. Bound retries per request and across the service

Each request needs a maximum number of attempts and a deadline. But during a service-wide failure, a per-request limit can still allow millions of requests to use every retry. A process-, tenant-, or service-wide **retry budget** sets a limit on the total retries over a period; after it runs out, new requests can fail early instead of adding more work to the dependency.

A retry budget does not replace rate limiting or capacity planning; it limits the extra load clients create themselves. Measure logical requests and attempts clearly so you can see when the retry rate rises. Be consistent about whether the limit counts the initial attempt: “three tries” commonly means one initial attempt plus two retries, though an SDK may use different naming.

Do not retry just because a token remains if the operation no longer has enough time to finish. If the backend signals overload, failing fast, shedding load, or degrading may be more useful than trying again. Circuit breakers and bulkheads isolate failures at another layer; they are covered in the next topic article.

## 14. Hedging reduces tail latency with a delayed parallel request

A retry waits for the earlier attempt to fail or time out before sending again. A **hedged request** starts with one replica, then sends the same read to another replica if the first exceeds a latency threshold. The caller uses the first valid response and cancels the remaining requests. The goal is to avoid letting one unusually slow replica keep the original request waiting until its deadline.

Dean and Barroso describe sending a hedge when the primary request exceeds the expected latency percentile, rather than sending a duplicate immediately. In their Bigtable benchmark, hedging after 10 ms let the system retrieve 1,000 keys across 100 machines with p99.9 falling from 1,800 ms to 74 ms, while request volume rose by 2%. This is a result from a specific benchmark, not a promise for any service. It also depends on replicas having sufficiently independent latency outliers and on the operation being answerable by equivalent replicas.

Hedging consumes the same request budget; it must not open a new deadline. Set its threshold only after understanding the latency distribution for the operation and the load the system can afford. If the whole system is overloaded, sending another copy can worsen the problem instead of fixing tail latency.

## 15. Cancelling a hedge is not a rollback

When one replica responds first, the caller can cancel the other request to reduce wasted work. But cancellation means “I no longer need this result”; it does not prove that the server received the signal, stopped processing, or rolled back a side effect. If the command committed before cancellation arrived, the effect remains.

Hedging therefore fits best for reads against equivalent replicas where redundant work can be cancelled. With writes, two replicas may both apply the change; consider it only when the receiver has idempotency or a suitable concurrency-safe mechanism. A shared idempotency key is necessary but not sufficient if the requests race and the receiver does not deduplicate atomically.

The paper also describes tied requests: servers exchange status so one server can cancel or deprioritize a duplicate that is still queued elsewhere. This can reduce duplicate work more effectively than client-only cancellation, but there is still a race window before the message arrives. Do not assume cancellation erases costs already incurred.

## 16. Choose retry, hedge, or fail fast for different reasons

| Situation | Possible choice | Why |
| --- | --- | --- |
| Transient failure, repeat-safe operation, remaining deadline | Bounded retry with backoff and jitter | A later attempt may pass a short-lived failure without retrying indefinitely |
| Primary replica has a slow tail, equivalent replicas and spare capacity exist | Hedge after a measured threshold | It may return a result sooner, at the cost of another request |
| Backend reports overload or the request has no useful time left | Fail fast, shed load, or degrade | A retry or hedge may take capacity from other requests and delay recovery |
| A write has an unknown outcome and no idempotency support | Look up or reconcile; do not blindly send a new command | We do not know whether the first attempt created a side effect |
| Invalid input or authorization failure | Return the contract-defined error without retrying the same request | Repeating it does not fix the cause |

These choices can coexist within one request, but they must share a budget and a bound on concurrent copies. “We have retries” or “we use hedging” is not a quality goal by itself; the goal is to preserve the business contract and latency within the load the system can handle.

## 17. Observe attempts, deadlines, and work still running

Do not watch only the request success rate. For each operation, measure logical requests, attempts per request, retry rate, hedge rate, timeouts by layer, queue time, requests cut off by deadlines, cancellations sent, and deduplication results. These measurements show whether a request is slow because of service work, resource waiting, or retries multiplying the load.

If the backend keeps processing after the client times out, observe work that continues past the deadline and the number of in-flight requests. For writes, track deduplication keys, repeat keys, UNKNOWN states, and time to reconciliation. Avoid putting arbitrary request IDs into metric labels, where cardinality can grow per call; keep detailed IDs in controlled traces or logs.

Inspect latency percentiles per operation instead of relying only on averages. Hedging targets the tail; the service-wide retry rate helps reveal feedback from load. Measure during deploys, cold caches, queue growth, and dependency overload too, because a timeout that works in steady state may fail when new connections or TLS handshakes are involved.

## 18. Check yourself

**1. The client times out after a reservation POST. Can we conclude the reservation does not exist?**  
No. The server may have committed and lost the response. Look up the result or use the same idempotency key under the contract.

**2. Three layers each allow one retry. What is the maximum number of leaf calls if no deadline or other limit stops them?**  
Two attempts per layer, so 2 × 2 × 2 = 8 leaf calls. Counting each edge in the example tree gives 2 + 4 + 8 = 14 internal RPCs.

**3. Each service starts a fresh 2-second timeout. Does the original request finish within 2 seconds?**  
No. Each layer may start another two seconds after the previous layer already spent time. Propagate the original request’s remaining deadline.

**4. Does exponential backoff with jitter make a retry safe?**  
No. Backoff changes when a request is sent; the operation may still create duplicate side effects. It needs a safe contract or appropriate identity and deduplication.

**5. We hedge a write, get the first response, and cancel the other copy. Do we know only one write committed?**  
No. The other copy may have run or committed before it received cancellation. The receiver must handle concurrent duplicates safely.

**6. A dependency is overloaded and 70 ms remain in the deadline, but a useful attempt needs about 200 ms. What should we do?**  
Do not start an attempt that cannot return before the deadline. Fail fast or return the appropriate state; if a side effect is still unknown, preserve UNKNOWN and look it up later using the same identity.

**7. Why is a service-wide retry budget useful if each request may retry only once?**  
Because millions of concurrent requests can still create millions of retries. A budget limits total extra load and gives the backend a chance to recover.

## Read next

- [Distributed failures, clocks, and guarantees](/en/notes/system-design/distributed-failures-clocks-and-guarantees/) — distinguish timeouts, network delay, and unknown business outcomes.
- [Capacity, latency, and queues](/en/notes/system-design/capacity-latency-and-queueing/) — see why waiting increases the number of requests holding resources.
- [Service communication and contract boundaries](/en/notes/system-design/service-communication-and-contract-boundaries/) — request/response, event, and RPC contracts.
- [gRPC deadlines, cancellation, and retries](/en/notes/network/grpc-deadlines-cancellation-and-retries/) — apply these principles to gRPC.
- [Sagas, compensation, and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) — handle unknown results in multi-step workflows.
- *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.225–264; W148 directly uses slow failure and timeouts on pp.229–232 and idempotency on pp.235–236.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 9, “The Trouble with Distributed Systems,” physical PDF pp.369–384; W148 directly uses network uncertainty and timeouts on pp.371–379. Clock models, process pauses, and failure detection are developed in the distributed-systems note above.
- [Google SRE Book, “Addressing Cascading Failures”](https://sre.google/sre-book/addressing-cascading-failures/) — retry amplification, retry budgets, deadline propagation, and cancellation.
- [Marc Brooker, AWS Builders’ Library, “Timeouts, retries, and backoff with jitter”](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) — timeout selection, idempotency, retries, and jitter.
- [Jeffrey Dean and Luiz André Barroso, “The Tail at Scale”](https://research.google/pubs/the-tail-at-scale/) — hedged requests, tied requests, and a latency-tail benchmark.

This note focuses on request-layer policy: end-to-end deadlines, bounded retries, side-effect identity, and hedging against suitable replicas. It does not claim that cancellation recalls committed work, that idempotency creates “exactly once” for every system, or that Google’s benchmark predicts the results of another service.
