---
title: "Circuit breakers, bulkheads, and fallbacks: contain failures without making false promises"
category: "System Design"
tags: ["system-design", "circuit-breaker", "bulkhead", "fallback", "resilience", "load-shedding"]
description: "Follow a slow delivery dependency to understand circuit-breaker states, resource partitions, and fallbacks that preserve the business contract."
updated: 2026-11-18
translationKey: "system-design/circuit-breakers-bulkheads-and-fallbacks"
draft: false
---

A shopping page calls a delivery partner to estimate an arrival date. When the partner slows down, a customer request does not simply wait a few extra seconds: it can hold a worker, a connection, and a queue slot. If one shared connection pool serves every dependency, filling that pool can slow features that have nothing to do with delivery.

Three mechanisms often appear here, but they answer different questions. A **circuit breaker** asks, “Given the recent outcomes, should we call this dependency again right now?” A **bulkhead** asks, “How much caller capacity may this dependency consume?” A **fallback** asks, “If the primary result is unavailable, what can the business return without misrepresenting what it knows?” They can work together, but they are not substitutes for one another.

## 1. A slow dependency can consume resources across a service

Suppose a product-page request synchronously calls a delivery partner. While it waits, the application may need to retain several resources: the goroutine or worker coordinating the request, memory for its state, an outbound connection, a pool slot, and perhaps a queue position. A timeout limits how long one wait lasts, but if 500 requests all wait almost until that timeout, they can still hold resources together for that period.

If new requests arrive faster than the service can process them, the queue grows. Latency makes requests hold resources longer; the resulting resource shortage slows the service further. Callers that retry can add load just when both the caller and dependency are already weak. [Timeouts, retries, jitter, and hedging](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) traced the budget and attempt count; this note focuses on preventing one dependency from consuming the capacity other work needs.

## 2. Timeouts, circuit breakers, bulkheads, and fallbacks differ

| Mechanism | What does it limit or decide? | What it does not guarantee |
| --- | --- | --- |
| Timeout | How long a caller waits for one attempt | That the server stopped or the operation did not commit |
| Circuit breaker | Whether another call is allowed after a pattern of recent failures | That the dependency has been repaired or every request will succeed |
| Bulkhead | How much capacity one dependency or caller group can use | That the system’s total capacity increased |
| Fallback | How the caller handles the primary result being unavailable | That the substitute has the same business meaning as the primary result |

For example, an open breaker can reject a call immediately, but the request handler still needs to decide whether to return an error, use a bounded-age cache value, or omit a nonessential part of the response. A bulkhead can reject a new call when its permit limit is full before the breaker has enough evidence to open. Fallback is application policy; there is no default response that is correct for every domain.

## 3. A circuit breaker is a state machine around a call path

Think of the breaker as sitting between a caller and one dependency. During normal operation, it lets calls pass. After it sees enough recent failures, it temporarily blocks that path. After a pause, it allows a small number of test calls to check whether the dependency has recovered. Enough successful probes under the configured policy close the breaker. *Building Microservices* illustrates this cycle: failures rise, the breaker interrupts the connection, sends less frequent health checks, and resets when the dependency recovers.

The three common states are **closed**, **open**, and **half-open**:

1. **Closed:** allow calls through and record recent outcomes.
2. **Open:** quickly reject calls within the breaker’s scope instead of waiting for another timeout likely to repeat.
3. **Half-open:** allow a limited number of probes through. Enough success closes the breaker; a failure opens it again and grants more recovery time.

“Closed” is the normal state, even though the word can sound like the call path is blocked. A useful memory aid is: in closed, the software circuit conducts; in open, the breaker temporarily interrupts the path to the dependency.

## 4. Closed must distinguish dependency failures from business outcomes

A breaker should count events that matter to the dependency’s ability to serve calls: timeouts, connection failures, expired deadlines, or selected server failures. An invalid input such as “unknown product code,” an authorization failure, or a valid business result such as “out of stock” does not automatically prove that the dependency is unhealthy. If every non-success response increments the failure count, the breaker can open because customers sent invalid requests.

A policy might use a number of failures within a time window, a failure ratio after a minimum number of calls, or the number of calls that exceeded a latency threshold. These choices answer different questions. A ratio with very little traffic can let one failure open the breaker; an absolute count can ignore a severely failing low-volume dependency. A minimum sample, a suitable window, and failure classification under the dependency contract are often needed.

There is no universal “five failures in ten seconds” threshold. Numbers like that are useful only when tied to latency goals, traffic, failure tolerance, and the dependency’s recovery behavior.

## 5. Open prevents new requests from repeating the same wait

When a breaker is open, the next request in its scope can receive a fast failure rather than consuming a worker through a long timeout. The dependency gets room to recover, and the caller can continue other work. If the application discovers every failure only after a two-second timeout, those two seconds can still consume a connection and worker for each waiting request; after the threshold is reached, the breaker stops later requests from repeating that wait.

A “breaker open” outcome is different from a timeout that just occurred. It says the caller did not try because of the current protection state; it does not provide new evidence that the request reached the dependency. Distinguish the two in internal responses, logs, and metrics. If retry logic treats “breaker open” as a transient failure and retries continuously, it defeats fail-fast behavior. Let the deadline and retry budget decide whether another attempt could be useful later; see W148 on [timeouts and retries](/en/notes/system-design/timeouts-retries-jitter-and-hedging/).

## 6. Half-open tests recovery without creating another traffic wave

After the open interval, the breaker should not send all normal traffic back at once. A dependency that has just restarted might not yet have enough connections, warm caches, or capacity for normal load. Half-open lets a limited number of probes through; if they meet the success condition, the breaker closes. If they fail, it opens again and gives the dependency more time.

Probe concurrency must be bounded, not just the number of successes required on paper. If 300 caller processes all reach the end of their cooldown at the same time, each may send a probe; the dependency could receive 300 initial calls before the other breakers see a result. Spread probe times, limit concurrent probes per instance, or use suitable coordination for the scope that actually needs sharing.

A circuit breaker does not repair a service. Closing it only means the recent measurements under its policy allow new attempts; recovery may still require a restart, lower load, repaired network, or operational intervention.

## 7. Choose the right breaker scope

A breaker should represent a call path whose failures and recovery policy are similar. If a client accesses several independent shards but combines every failure into one breaker, one broken shard can block healthy shards. At the other extreme, a breaker that is too narrow or reset for every request may not collect enough evidence to protect a dependency.

Think about scope by dependency, operation, region, shard, or tenant depending on where a fault occurs. If failures are isolated to one region, a global breaker might block calls to a working region. If one tenant exhausts its quota, a breaker shared by every tenant could remove access for others. But the more partitions there are, the more state, metrics, and thresholds need management.

A breaker in a client library usually keeps state in each process. Do not assume that state is shared by every pod. A deployment change can create new breakers in the closed state, and each instance can probe on its own. If a service mesh or gateway also owns a breaker, decide which layer owns the policy so several layers do not independently open, close, and retry.

## 8. A circuit breaker is not a retry, timeout, or health check

A timeout bounds one wait. A retry sends another attempt when the conditions permit it. A circuit breaker blocks further attempts after a meaningful sample suggests they are likely to keep failing. A bulkhead limits how many resources those attempts can hold. One request may need more than one of these mechanisms.

A health check reports a defined health criterion. A breaker observes outcomes on the call path the application actually needs. A health endpoint may say “healthy” while a real operation times out because of quota, a large payload, one shard, or an exhausted connection pool. Conversely, a failing health endpoint does not necessarily mean every operation fails. You can probe the operation that failed or use a health endpoint if that endpoint accurately reflects the dependency you need to test.

Do not open the breaker to hide a business error, and do not treat a closed state as a promise that the next call will succeed. It is a feedback controller based on recent results, not a recovery contract.

## 9. A bulkhead isolates resources before they are exhausted

A ship’s bulkheads divide the hull into compartments so that a leak in one compartment does not flood the whole vessel. In a service, a bulkhead is a resource boundary: one slow dependency should not be allowed to hold the entire pool needed by other dependencies. *Building Microservices* illustrates separate connection pools for each downstream service. If the pool calling an advertising partner fills, another service’s pool still has a path to operate.

The classified-ads incident in [the timeout and retry note](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) shows why a separate pool is still needed when HTTP calls have timeouts. A request could wait indefinitely for a worker because the pool-acquisition timeout was disabled, and every dependency shared one pool. The book’s three fixes were to set appropriate timeouts for both the call and resource acquisition, separate pools by downstream to create bulkheads, and use a circuit breaker to stop new calls after enough evidence that a dependency is failing. Each layer blocks a different part of the wait path.

Bulkheads limit blast radius by partitioning capacity that already exists. They do not create more CPU, connections, or memory. If each dependency receives a pool larger than the machine’s total capacity, partitioning only hides overcommitment until the pools compete for CPU, file descriptors, or an external quota.

## 10. Pick a pool that matches the resource being held

An application can isolate dependencies with a dedicated connection pool, a semaphore or in-flight request limit, a separate worker pool, a process or container, or separate queues for different work. Choose the resource that a slow request is actually holding.

| Resource to isolate | Possible bulkhead | Question to check |
| --- | --- | --- |
| Outbound connections | A pool per dependency or endpoint | How far can one pool’s connection leak spread? |
| Concurrent work | A semaphore or bounded worker pool | When permits run out, do calls wait or get rejected? |
| Background jobs | Separate worker groups and queues | Can ordinary work make critical jobs wait behind it? |
| CPU and memory | Separate processes, containers, or resource limits | Which hardware or kernel resources are still shared? |
| Tenants or priority groups | A pool or quota per partition | Will smaller partitions waste capacity and add operations work? |

A separate connection pool does not isolate CPU. A separate container using the same database quota does not isolate the database. Trace the boundary from the consumed resource to the next place it is shared; do not stop at the label “container.”

## 11. Queues need limits too

A pool can limit how many jobs run and still fail to protect the service if it puts every excess request into an unbounded queue. The queue still consumes memory, extends latency, and retains requests whose deadlines might already have expired. When workers recover, the queue can create a burst of work.

Decide explicitly how many jobs can run, the maximum queue size, how long to wait for a permit, and what happens when capacity runs out. The service can reject early, shed load by priority, or accept work into a durable queue for asynchronous processing. The last choice changes the contract: the response should say “accepted, pending” and provide an identity to check, not pretend the operation has completed.

A full bulkhead is also a signal to observe. Do not increase the pool just because calls are rejected; determine whether added capacity would help the dependency or merely move the bottleneck to another shared resource.

## 12. Partition capacity by dependency, tenant, and importance

An API might reserve some request permits for checkout and separate permits for the delivery-estimate service. When the delivery partner slows down, product pages may lose their ETA, but payment status or order placement does not lose every worker used by that partner. Some systems also split resources by tenant or priority so one customer’s heavy workload cannot take all capacity from others.

Every partition has a cost. If each customer gets an individual pool, unused capacity in one customer’s pool might not serve another; state, alerts, and configuration multiply. Define boundaries from business and technical needs: which groups must be protected from which others, and how much isolation the chosen technology actually provides.

Several partitions can still share a CPU, network interface, database, or failure domain. A bulkhead contains only failures inside the resource boundary it actually separates.

## 13. Use a breaker and bulkhead together

The two mechanisms protect the system at different points in time. A bulkhead limits the number of calls to the partner that can run from the start; a breaker needs outcomes before it can decide to stop later calls. While the system is collecting enough evidence to open the breaker, the bulkhead can keep in-flight calls below an allowed limit. After the breaker opens, new requests fail fast instead of taking more slots while they time out.

For the running example, suppose the service has 32 permits for coordinating requests. It assigns at most 8 dedicated permits to the delivery partner and preserves the other 24 for different work. The ETA pool has no waiting queue: once 8 calls are in flight, a new ETA call is rejected immediately. The circuit breaker opens when a ten-second window contains at least five results and four are classified timeouts or server failures. It stays open for 15 seconds, then half-open allows one concurrent probe; two consecutive successful probes close it.

These numbers are assumptions for a trace, not a recommended configuration. The bulkhead protects the 24 shared permits from every request waiting for the partner. The breaker reduces repeated attempts after evidence of failure. With only a breaker, the first wave may still be held until timeouts create a sample; with only a bulkhead, new requests are rejected when its slots are full, but calls may continue to the partner as slots are released.

## 14. A fallback must be an allowed business action

When a breaker is open or a dependency times out, the application can return a clear error, omit a nonessential field, use a bounded-age substitute, or accept work for later processing. Not every operation has a safe substitute. A default such as `available: true`, a zero delivery fee, or successful payment may fit the response schema while inventing a business event.

The book illustrates this with an online music-store page containing an album description, price and stock level, and a shopping cart. If the cart service is unavailable, the page could still show the listing; the cart could be hidden or replaced with a “Back soon” message. Depending on the business, the product might close the whole site, keep browsing available, or provide a phone number for ordering. Engineering can explain the options and costs, but it cannot choose on the product team’s behalf which features to drop or which customers to serve first.

Ask about the **meaning** of a result, not just its type:

- Is it reference data, or a promise to the customer?
- Which source produced it, and when?
- How old may it be?
- If it has less certainty than the primary result, does the UI or API say so?
- Which business step must check an authoritative source before recording a commitment?

A fallback can be `unavailable` or omit the ETA field; an absent value can be more truthful and useful than an invented default.

## 15. Structurally valid data can still violate the customer’s expectation

Suppose the cache contains an ETA of “tomorrow, 10 a.m.–noon.” The JSON is valid, the postal code matches, and the value looks plausible. But it is 45 minutes old, and the partner has changed the delivery schedule to next week. If the screen says “confirmed for tomorrow,” the response is valid according to its schema but breaks the store’s promise.

In the trace above, suppose the policy allows an ETA cache value to be at most 10 minutes old and the current value is 4 minutes old. The product page can show “estimated for tomorrow, updated 4 minutes ago”; that is a reference, not a confirmation. At checkout, the service must retrieve authoritative information or say that the delivery date cannot yet be confirmed. If the product does not allow an order without an ETA, the fallback must return unavailable rather than bypass the business rule.

Change one condition: the cached ETA is 45 minutes old instead of 4. The breaker state, pool, partner, and other requests remain the same. Because 45 minutes exceeds the 10-minute staleness limit, the system discards the cached value, returns “delivery estimate unavailable,” and does not confirm tomorrow. The same JSON is not a valid fallback merely because it parses; freshness is part of the meaning of the field.

## 16. A fallback can overload another dependency

A fallback often calls a second source. If Redis is unreachable and every request falls back to the database, the database can receive a large burst. When the cache recovers, it might also need to repopulate data and create more load. Therefore, the fallback path needs bounded concurrency and rate, no unbounded waiting queue, and—if it makes remote calls—appropriate timeouts, bulkheads, or breakers of its own.

A fallback chain also needs a meaningful stopping point. If the primary partner fails and an alternate proxy calls the same partner through another host, the failing path has only been renamed. If the cache fails, the database is overloaded, and old data is expired, the application needs to return a controlled unavailable or degraded state instead of adding another hard-to-verify default.

Fallback does not make the original dependency available in the sense that its source data is ready. It changes the completeness or freshness of the result. Measure the source, age, and fallback type to know which data the service is showing customers.

## 17. Observe and rehearse each protection boundary

For the breaker, measure transitions among closed, open, and half-open, the cause, sample size, allowed and failed probes, short-circuited calls, and dependency latency. For bulkheads, measure active permits, wait time, queue depth, rejections, and resource usage by partition. For fallbacks, measure degraded responses, source type, data age, and the share of requests that cannot continue.

Distinguish a request rejected by an open breaker from an actual dependency failure. If you combine them, a chart can say “partner is failing” even while the application has stopped calling the partner. Also, do not treat a rising application-level HTTP 200 rate as complete health evidence if thousands of responses are using old fallback values.

Rehearse these cases separately: a slow partner, a partner returning 5xx, one failed shard while others are healthy, a full pool, an open breaker entering half-open, an expired cache fallback, and an overloaded database fallback. Confirm that critical requests retain capacity, queues stay bounded, states transition correctly, and customers do not receive false promises. Chaos tests should measure blast radius, not merely prove that a dashboard changed color.

## 18. Check yourself

**1. The delivery partner times out. Does an open breaker mean checkout now has a valid ETA to return?**  
No. The breaker only decides to block later calls in its scope. The business layer still has to choose an error, a sufficiently fresh substitute, or an unavailable state.

**2. Why is a bulkhead useful before the breaker opens?**  
The breaker needs enough failed results to reach its threshold; calls producing those results may still be holding workers and connections. A bulkhead limits in-flight calls while the system observes failures.

**3. Is it always safe for half-open to allow 50 probes at once?**  
No. If the dependency has just recovered, 50 probes could create a new load wave. Set concurrent probes and the required successes according to measured recovery capacity.

**4. Should a `404` or “out of stock” result always count as a breaker failure?**  
No. Count only outcomes that indicate dependency health under its contract. Invalid input and valid business results do not automatically mean the system is broken.

**5. A cache returns a schema-valid ETA that is 45 minutes old, while the policy allows at most 10 minutes. Can we use it?**  
No. Shape does not prove freshness. Return unavailable or a truthful response without an ETA, then recheck the authoritative source when the business flow requires it.

**6. Redis fails and every read falls back directly to the database. What risk appears?**  
The extra traffic can overload the database; the cache incident can become a larger failure. Bound the fallback path and return a controlled error or degraded result if the origin also lacks capacity.

**7. The HTTP 200 rate rises after fallbacks are added. Can we conclude the dependency is healthier?**  
No. The application might be returning fallback responses while the dependency is still failing. Separate primary-source success, successful probes, short-circuits, fallback source, and freshness.

## Read next

- [Timeouts, retries, jitter, and hedging](/en/notes/system-design/timeouts-retries-jitter-and-hedging/) — share one deadline and bound the cost of attempts.
- [Replicated services, routing, and sessions](/en/notes/system-design/replicated-services-load-balancing-and-sessions/) — understand availability and remaining resources when an instance fails.
- [Cache design, invalidation, and stampedes](/en/notes/system-design/cache-design-invalidation-and-stampedes/) — understand cached data, staleness, and load shifting to an origin.
- [Microsoft Azure Architecture Center, “Circuit Breaker pattern”](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker) — states, recovery, error classification, shard scope, fallback, and observability.
- [Microsoft Azure Architecture Center, “Bulkhead pattern”](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead) — partitions for pools, consumers, processes, queues, and capacity trade-offs.
- [Microsoft Azure Architecture Center, “Caching Guidance”](https://learn.microsoft.com/en-us/azure/architecture/best-practices/caching) — cache staleness and the risk that falling back to the data source can overload it.
- [AWS Prescriptive Guidance, “Circuit breaker pattern”](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/circuit-breaker.html) — why to fail fast when a dependency repeatedly times out or fails.
- [AWS Well-Architected Framework, “Graceful degradation”](https://docs.aws.amazon.com/wellarchitected/2022-03-31/framework/rel_mitigate_interaction_failure_graceful_degradation.html) — substituted responses must match what the workload can safely promise.
- [Netflix/Hystrix repository](https://github.com/Netflix/Hystrix) — confirms that Hystrix, the JVM example named by the book, is in maintenance mode; this is not a Go library recommendation.
- *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.225–264; W149 focuses on degradation on pp.227–228, circuit breakers on pp.232–233, and bulkheads/isolation on pp.234–235. Scaling, load balancing, security, and idempotency retain their specialist routes.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 3, section 3.2.3, PDF pp.107–109: the circuit-breaker proxy, the cost of synchronous calls that wait indefinitely, in-flight request caps, failure thresholds, retry after a wait, and choosing an error or cached data according to the result’s importance. The API Composition example shows why a caller must assess each part of a response when one dependency fails.

This note covers caller protection and choosing a substitute with a clear contract. A circuit breaker does not repair a dependency, a bulkhead does not create capacity, and a fallback with a valid schema can still violate the business contract if its source, freshness, or level of certainty is wrong.
