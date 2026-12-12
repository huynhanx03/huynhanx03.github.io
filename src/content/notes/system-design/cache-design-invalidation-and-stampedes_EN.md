---
title: "Cache Design: Freshness, Invalidation, and Stampedes"
category: "System Design"
tags: ["system-design", "cache", "freshness", "invalidation", "stampede", "reliability"]
description: "Trace a cached copy from creation through expiry, invalidation, or overload; choose freshness, coalescing, and fallback policies around the data contract."
updated: 2026-11-28
translationKey: "system-design/cache-design-invalidation-and-stampedes"
draft: false
---

A product catalog may receive thousands of requests in a minute even though its data changes only a few times a day. If every request queries the database, builds a response, and then returns it, the system repeats the same work and makes the source handle all of that traffic. A cache keeps a previously computed result so the next request may reuse it.

The trade-off is an extra copy. That copy can become stale, be evicted, become unreachable, or expire at the same time as many other copies. Cache design must answer both questions: when may a copy still be used, and what happens when many requests need to rebuild it at once?

## 1. A cache is a copy that reduces repeated work

Imagine the catalog service receives a request for product 42. On the first request, the application reads the database, builds a Vietnamese representation, and stores the result in a cache. Later requests can use that copy instead of repeating the query and response-building work.

A cache often reduces latency, source reads, or computation. It does not make data more correct by itself. A stale result returned faster is still a failure if the user needs the current balance or a permission that has just been revoked.

Before adding a cache, identify the repeated work, the key that represents one reusable result, and the authoritative source that still owns the truth. If you do not know how to rebuild a value after the cache disappears, you may be storing primary data rather than a cache.

## 2. Many things are called caches, but their contracts differ

A CPU cache keeps cache lines to reduce wait time for RAM. The operating system uses a page cache to reduce storage reads. A database has a buffer pool for pages and indexes. An application may keep entities, query results, or responses in RAM or Redis; a browser, CDN, or reverse proxy applies HTTP caching rules to responses.

These layers do not replace one another. InnoDB's buffer pool may let a database page be read from RAM, but the query still runs. An application cache can skip the query when a matching result already exists. An HTTP cache can avoid calling the application server, but only when the response, URI, headers, and freshness rules allow it.

DDIA Chapter 4 explains storage engines and distinguishes an in-memory database from a disk-based one; it mentions only a few in-memory systems as cache-only. That helps distinguish RAM used to serve data from RAM used to hold a disposable copy, but it is not a complete guide to application caching. This note uses the cache-sharding and hit-rate material in *Designing Distributed Systems*, then connects it to concrete application contracts.

## 3. Write the contract before choosing a TTL

Each cached item needs at least four decisions:

| Question | What to make explicit |
| --- | --- |
| What is cached? | An entity, query result, response, or completed computation |
| Which source is authoritative? | A database, the owning service, or the cache itself if the data is intentionally durable |
| How old may the copy be? | Never stale, at most 2 seconds, or at most 30 seconds while the source is unavailable |
| What happens if the cache cannot be used? | A bounded source read, a stale response, request rejection, or a retryable error |

A TTL does not replace these decisions. Two keys may both live for 60 seconds, while one represents a rarely changing display name and the other an access permission. The same duration does not imply the same risk.

Describe what a user is allowed to observe. “The cache has a 30-second TTL” is an implementation detail. “A catalog page may lag an update by up to 30 seconds” is the freshness contract the system needs to protect.

## 4. A cache key must distinguish different results

A key such as product:42 is correct only if every request with that key may receive the same value. If the response also depends on tenant, language, permissions, currency, or schema version, those dimensions must be represented in the key or handled before reading the cache.

For example, tenant A's response must not be returned to tenant B simply because both requested product 42. A Vietnamese response must not be returned to an English request if the content was localized. Leaving a dimension out of the key can turn a freshness problem into a data leak.

Do not add every header, cookie, or the full request to the key mechanically. That creates many variants and makes good hit rates harder. Write down the inputs that truly change the result, normalize them consistently, and verify that the key preserves tenant and permission boundaries. The *Designing Distributed Systems* example shows that time and IP may be noise when they do not change the representation; a path can let equivalent requests reuse one copy. If the response varies by region, language, query, or authorization, include that dimension in the key. The [service-sharding note](/en/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) explains how to choose a routing key and map it to a shard.

For HTTP, a fragment after `#` is not sent in the request to the server, so a proxy cannot include it in an upstream key. RFC 9110 §7.1 excludes fragments from the target URI ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)). For HTTP response caching, key, Vary, and validator rules belong in [HTTP Caching, Conditional Requests, and Content Negotiation](/en/notes/go/api-caching-conditional-requests-and-negotiation/).

## 5. Cache-aside: the application decides when to load a value

In the **cache-aside** pattern, the application checks the cache itself. On a miss, it reads the authoritative source, stores the result, and returns it:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant A as Application
    participant K as Cache
    participant D as Source of truth
    C->>A: Read product 42
    A->>K: GET product:42:vi:v3
    K-->>A: Miss
    A->>D: Read product 42
    D-->>A: Product version 18
    A->>K: SET value, expiry
    A-->>C: Return version 18
~~~

For a read, the application handles three different outcomes: a value exists, the key is definitely absent, and the cache could not be read. A network error to the cache is not necessarily an ordinary miss; if every error becomes a miss, thousands of requests may fall through to the database together.

Cache-aside loads only requested keys. It is easy to adopt and leaves invalidation decisions with the application, but it also makes the application responsible for freshness, keying, errors, and duplicate-load protection. Redis documents this cache-aside flow as one way to use Redis; that product example does not automatically guarantee consistency.

## 6. Read and write policies solve different problems

Names can vary across libraries and products. Describe who calls which source, in what order values change, and what happens when one step fails.

| Pattern | Data flow | Cost or limitation |
| --- | --- | --- |
| Cache-aside | The application reads the cache; on a miss it loads the source and fills the cache | Easy to add, but each application handles misses and invalidation |
| Read-through | The application calls the cache; the cache uses a loader on a miss | Centralizes the loader; does not solve stale reads or write failures by itself |
| Refresh-ahead | Reload before the current copy expires | Can prevent misses for hot keys; spends work even if nobody asks again |
| Write-around | Write the authoritative source and bypass or invalidate the cache | Writes do not warm the cache; a later read may miss |
| Write-through | One write path updates both cache and backing source according to a protocol | Without a shared transaction, the two writes can still succeed or fail separately |
| Write-behind | The cache accepts a write before the source is updated asynchronously | Safe only with explicit loss, retry, ordering, and durability semantics |

For a typical derived cache, one common choice is to commit the database write first and then invalidate the key. That avoids exposing an uncommitted value to another request, but leaves a gap if the application stops between the commit and invalidation. “Write the database, then delete the cache” is a useful sequence, not a distributed transaction.

Write-behind is not merely a faster version of cache-aside. If the cache loses the value before it reaches the source, the change may be lost. A write that must be preserved needs a durable queue, idempotency keys, per-key ordering, retries, and reconciliation; without those, do not promise that the write has been saved.

## 7. Invalidation after a write still has a race

Suppose a record is at version 7. A reader loads it while a writer is changing it to version 8:

| Step | Reader R | Writer W |
| --- | --- | --- |
| 1 | Cache miss | |
| 2 | Reads version 7 from the database | |
| 3 | | Commits version 8 |
| 4 | | Deletes the cache key |
| 5 | Writes version 7 back to the cache | |
| 6 | A new request reads version 7 from the cache | |

Invalidation at step 4 succeeded, but the old reader put its older copy back at step 5. Looking only at the DEL command hides the race between reading the source and filling the cache.

That is why freshness needs a concrete budget. A TTL may bound how long a stale item can be used after it was written back, but it does not prove that the value can be at most one TTL old from the source commit. A tighter bound needs coordinated versions, event ordering, conditional cache writes, or a source read when the contract requires it.

## 8. Choose a race remedy based on the required guarantee

A **version in the cached value** makes the stored version observable, but the application needs a trustworthy way to compare it with the current version. If that comparison queries the database on every read, much of the cache benefit may disappear.

A **versioned key** can store a result under a key containing its version. Once the current version changes, new readers use a new namespace, and an old reader cannot overwrite the new key. This requires a trustworthy current-version source and a policy for removing old keys.

An **outbox or CDC** can publish an invalidation event after commit and reduce the risk of losing an event between the database and publisher. The event can still arrive late; consumers may see duplicates or reordering, so versions and idempotent handling are usually needed.

Some systems use a more synchronous read/write protocol or avoid caching data that requires the newest read. No single technique turns every cache-aside implementation into a strongly consistent cache; choose the consistency level and its cost explicitly.

## 9. Freshness describes what the user is allowed to see

Freshness can be described as **maximum staleness**: how long a response may lag behind the source. A product description may tolerate 20 seconds; an access permission may not be allowed to rely on an expired copy. The two data types should not share a policy merely because both are stored in Redis.

A TTL sets an age limit for an item from the time it was loaded. It does not automatically mean “every source update appears within exactly one TTL”: invalidation may be delayed, an old reader may refill the cache, a refresh may fail, or a stale-serving rule may extend the period.

For an end-to-end bound, account for the time from source update to event arrival, the permitted stale-serving window, retries, and clock skew if versions use timestamps. If the system cannot measure or protect every part, say that the value is a design budget rather than a demonstrated guarantee.

## 10. Stale-while-revalidate permits a bounded stale response

A cache can use two times: **fresh_until** and **stale_until**. Before the first time, return the current copy. Between the two, return the stale copy conditionally while a worker refreshes in the background. After the second time, this policy no longer permits serving that copy.

~~~text
0 ───── fresh_until ───── stale_until ─────>
      return fresh      stale may be served    reload required
                         and refresh in background
~~~

This helps when data such as product descriptions may be seconds old but requests should not all wait for the database. It is safe only if the product has accepted that stale window. For permissions, balances, payment states, or data that can drive an irreversible action, a stale response may be more dangerous than an error.

If refresh fails, the system must decide whether to keep serving stale, for how long, and what signal to emit. “Serve stale on error” must not turn a limit of a few seconds into an unbounded old copy.

## 11. Negative caching can preserve the wrong conclusion

A cache miss may lead to the conclusion that a record does not exist. If every lookup of an absent ID reaches the source, a client may create many duplicate reads. **Negative caching** stores absence briefly to reduce that work.

Absence can change: an ID may be created after the lookup, or a request may be denied because of authorization rather than because the record is missing. Use a short TTL, distinguish not-found from forbidden, and do not cache a timeout as if the source had confirmed that the record does not exist.

## 12. Expiry, invalidation, and eviction are different events

**Expiry** means an item is no longer considered fresh after a period. **Invalidation** makes an older copy unusable after a known business event. **Eviction** removes an item because the cache needs space or follows its memory policy.

All three can make the next request miss, but their causes and remedies differ. TTL deals with age; invalidation deals with a known change; eviction reflects a capacity limit. An evicted key does not prove the database changed. A key with time left does not prove the source stayed unchanged.

A cache needs a memory limit and a policy for which entries can be removed. If rebuildable cache entries and important state share one Redis deployment, eviction of one group can break the other group's contract. Separate key namespaces do not create memory isolation or separate failure domains.

## 13. Two kinds of stampede need different remedies

A **hot-key expiry** happens when one very popular key expires. Many requests miss on that same key and load the source together. A **synchronized expiry** happens when many keys are populated at the same time with the same TTL and expire together; each key may be modestly popular, but their combined misses create a spike.

A cold start or cache restart can create a similar wave: many requested keys are absent before the cache has warmed. Losing a cache shard can also create a concentrated miss for all keys on that shard, as the sharded-cache discussion in *Designing Distributed Systems* describes.

Request coalescing focuses on concurrent misses for one key. TTL jitter spreads expiry times across many keys. Prewarming, stale serving, concurrency limits, and source protection address other parts of the problem. There is no single “prevent stampede” switch that handles every shape at once.

## 14. Request coalescing combines in-flight work

**Request coalescing**, sometimes called single-flight, allows at most one in-flight load for the same key within a coordination scope. Later requests for that key wait for the same result instead of reading the database independently.

If one process receives 200 concurrent requests for product:42, a local single-flight group can call the loader once and share its result with those requests. But with eight application processes and a separate group in each process, there may still be eight source reads—one per process.

Go's x/sync/singleflight package is a concrete example: Group.Do combines in-flight calls with the same key within that Group. It is not an inter-process lock or a cluster-wide protocol. Waiting requests also consume resources; they need timeouts, cancellation when no suitable caller remains, and a bound on the number of concurrent key loads.

singleflight does not stop the loader just because one caller cancels its context. A shared loader should not live or die with an arbitrary request's context; if the application wants to cancel when no waiters remain, it must track waiters and define that policy itself.

Coalescing must use the right scope key. If requests from different tenants or with different permissions are combined under one key, one result may be sent to the wrong caller. Load suppression must not bypass authorization, cancellation, or data boundaries.

## 15. Jitter spreads expiry times across keys

If a batch loads 100,000 keys at once and gives every key an exact 10-minute TTL, they may expire around the same time. Jitter distributes their TTLs, for example randomly choosing between 8 and 10 minutes, so the system does not reload them all together.

Jitter can make some items expire earlier, so its upper bound must still fit the freshness budget. Do not choose 10 minutes plus up to 3 minutes of jitter if users accept a maximum age of only 10 minutes.

For one hot key, jitter changes when it expires but does not stop thousands of requests from hitting it after expiry. Combine jitter with coalescing, stale-while-revalidate, or refresh-ahead according to the goal.

## 16. Refresh-ahead turns a miss into background work

When a hot key approaches fresh_until, a worker can refresh it before the current copy expires. If the refresh succeeds, requests continue to read the new copy; if it fails, the policy may allow stale serving until stale_until.

Refresh-ahead needs a way to predict which keys are worth reloading. Starting too early wastes work on keys that nobody will request again; starting too late leaves the first request waiting on the source. Limit concurrent refreshes and prevent independent workers from scheduling the same refresh together.

## 17. A distributed lock does not provide correctness for free

A per-key distributed lock can limit loaders across a cluster. But a lock often uses a lease that expires: the worker may still be running after its lease expires, while a new worker has acquired the lock. The old worker can write its result later and overwrite the newer copy.

If a write can corrupt correctness, use a version or fencing token that the receiver can compare, or another way to protect the write. The lock also needs a lease duration, timeout, owner-checked release, and policy for failure of the lock store. A lock must not make every request wait forever.

The note on [Distributed Locks, Leases, and Fencing](/en/notes/database/distributed-locks-leases-and-fencing/) follows lease lifetimes in more detail and explains why the write receiver must check fencing.

For rebuildable cache data, a bounded number of duplicate loads may be simpler than introducing a distributed protocol. Measure the source load and failure modes before adding coordination for temporary work.

## 18. A cache error is not the same as a cache miss

When the cache times out, the application does not know whether a key is absent or whether the cache cannot answer. Ignoring the error and querying the source on every request can turn a Redis incident into a database incident. On the other hand, if the cache is the only copy of login state or of a write not yet persisted elsewhere, failing open may return incorrect data or lose the write.

A bounded fallback can use a concurrency semaphore, a short queue, source timeouts, a request budget, and a retryable error when capacity is exhausted. If freshness permits, it may use a verified stale copy. If no safe serving path remains, rejecting early is better than accepting unlimited requests and overwhelming the source.

A failure of the whole cache tier differs from one key expiring: many simultaneous misses can concentrate traffic on the origin. Bound fallback load, bring the cache back gradually, and serve stale or prebuilt static content only when the product accepts that age. If the requested data is not in the cache, the cache cannot rescue the request; origin protection then needs bounded queuing, load shedding, or a previously defined degraded mode.

Newman illustrates another recovery path for a cache-wide failure: let the request end quickly, then send an asynchronous event asking the origin to refill the cache. Callers do not all have to wait for individual origin reads. This protects the origin only if the event path is bounded, duplicate fills are coalesced, and backlog is monitored; also define what happens when the worker or event delivery fails. Use this only when the endpoint can accept a temporary error or stale data within an agreed limit; it does not replace synchronous confirmation of a write. The book considers making the original request wait while that cache region is repopulated, but many blocked requests can contend at the cache layer and prolong the incident. When stability is the priority, the described choice is to fail the original request quickly and let background work refill the cache.

Distinguish these states: key absent, stale value, cache-read timeout, cache-write rejected due to memory pressure, and authoritative source unavailable. Each may need a different metric, response, and retry policy.

## 19. L1, L2, shards, and replicas change the failure path

An application may use a local L1 cache and a shared L2. L1 is fast, but each process has its own copy; invalidation must reach many instances or rely on a short TTL/version. L2 shares copies across applications but adds a network hop and another dependency.

A replicated cache often keeps the same keys on several instances to survive failures or spread read load. A sharded cache divides the key space so its total RAM can hold more data, but losing one shard can make every key on it miss. The note on [Sharding, Routing, and Scatter/Gather](/en/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) explains why hot keys, key placement, and fallback load must be evaluated together.

A reverse-proxy cache can sit beside each application replica or form a separate tier in front of the application pool. A sidecar avoids an extra network hop, but each cache has its own capacity and may hold duplicate copies of the same page; more aggregate RAM does not necessarily mean a larger useful working set or a higher hit rate. A shared cache tier may hold a larger working set and scale independently from the application, but it adds a hop and becomes a dependency that needs redundancy, load balancing, and bounded fallback. Choose placement based on hit rate, hop cost, application CPU, and behavior when the entire cache tier is cold or unavailable.

Chapter 6 of *Designing Distributed Systems* uses 10 GB of RAM and 100 requests per second per cache instance, with 200 GB of possible results and a target of 1,000 requests per second. Ten identical cache replicas can still reach 1,000 requests per second in this simple model, but if each holds nearly the same keys, the cluster has only about 10 GB of distinct data, or 5% of the dataset. Ten non-overlapping shards hold 100 GB, or 50% of the dataset, while each shard still handles 100 requests per second. This is an illustrative storage-capacity calculation, not a predicted hit rate: key popularity, object size, and eviction determine how many real requests hit.

Hit rate also connects the cache to origin capacity. If the serving layer can handle 1,000 requests per second and the cache hits 50% of requests, an idealized model can accept 2,000 requests per second: half are served from cache and half reach the origin. The cache has then become part of the capacity contract. The book suggests limiting traffic to 1,500 requests per second to leave headroom if half of the cache replicas fail; that only makes sense when the surviving replicas still hold the required shards and the hit rate does not fall sharply. If one unreplicated shard is lost, every key mapped to it may miss until recovery. Measure origin load with a failed or cold cache, bound fallback traffic, and avoid allowing a wave of misses to overwhelm the source.

A cache can improve both average latency and throughput, but these benefits have different conditions. With 100 ms source latency, a 10 ms cache hit, and a 25% hit rate, a simple weighted average is 77.5 ms. Queues, uneven request costs, and the real key distribution can change that result substantially; measure p50/p95/p99 latency and origin load instead of multiplying by a hit-rate headline. The book recommends testing with and without the cache. Rolling out one shard temporarily reduces capacity; replicating each shard lets another replica serve during rollout, at the cost of extra resources and the need to provision enough spare capacity.

In the Chapter 5 example, clients reach Varnish through a stable Service; two cache replicas forward misses to a Service backed by three dictionary-server replicas. Varnish illustrates the reverse-proxy path and backend configuration, not current Kubernetes instructions. Figures 5-4 through 5-7 show a local cache, a shared cache tier, and the miss path that refills from the application. When a proxy sits between clients and the application, source-IP affinity at the application layer may see only the proxy’s IP; the effect and cookie/header routing choices are explained in [Replicas, Load Balancing, and Sessions](/en/notes/system-design/replicated-services-load-balancing-and-sessions/).

Pages 68–72 extend this example: a reverse proxy can also sit at the edge and apply other functions, while Figure 5-8 places an Nginx HTTPS terminator in front of the Varnish cache and application. The figure also shows a client calling Varnish directly over HTTP, a parallel entry path that bypasses the TLS edge. Splitting these functions across proxies makes their roles visible but adds hops, configuration, and trust boundaries. This note focuses on cache placement and path; rate limiting belongs in [load control](/en/notes/system-design/rate-limits-admission-and-backpressure/), while TLS and proxy-identity headers belong in the Network/TLS and [service security](/en/notes/system-design/service-security-identity-and-secrets/) notes. The book’s Nginx/Varnish manifests are historical illustrations.

The book’s hands-on section then deploys Memcached as a StatefulSet behind a headless Service so each shard has stable DNS, and puts twemproxy between the application and the three cache instances. In the ambassador form, the proxy runs beside the application in its Pod and the application calls it through `localhost`; this avoids a separate shared-router hop but repeats a process and configuration in every Pod. The alternative is a replicated shard-router service: clients share one endpoint, but the router needs its own capacity and availability, and each request adds network latency and bandwidth. The router must still receive the key and apply the shard-selection algorithm; a normal Kubernetes Service does not know which cache shard owns a key. The current [StatefulSet documentation](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/) and [headless Service documentation](https://kubernetes.io/docs/concepts/services-networking/service/) describe its DNS behavior. A headless Service returns Pod addresses through DNS rather than balancing through a virtual IP; a stable name also does not guarantee immediate lookup of a new Pod because DNS may cache an earlier failed lookup. The YAML, API version, and twemproxy settings in the book are examples from that edition, not current deployment instructions.

When a modulo mapping grows from 10 shards to 11, many cache entries change owners and the new owners may miss until they warm up. Consistent hashing reduces the number of keys that move; the book’s idealized example moves less than 10%. NGINX `hash $request_uri consistent` illustrates a more stable upstream mapping, but the algorithm does not copy entries or guarantee the hit rate after rollout. Durable data still needs migration and cutover; a cache needs miss-burst measurement and origin protection. The [service-sharding note](/en/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) explains remapping and consistent-hashing limits.

Testing only with a warm cache hides two important cases: one shard is lost, and the entire cache has just restarted empty. *Designing Distributed Systems* recommends load testing with and without the cache; a hit-rate number matters only when we know whether the source can handle the corresponding misses.

## 20. Cache poisoning is a data-boundary failure

A cache can be “poisoned” when an untrusted request creates or replaces a value that later trusted requests reuse. Causes include key collisions from incorrect normalization, missing tenant or locale dimensions, caching an unchecked response, treating a transient error as valid data, or letting a user write into another user's namespace.

Check authorization before returning content whose access rights vary by user. A cache hit does not prove that the current caller is allowed to read it. If a response depends on identity, key it by the correct visibility scope or do not share the cache; a TTL cannot repair a keying vulnerability.

Use consistent namespaces and key encoding, limit value size and validate cached value types, and avoid putting secrets or tokens into keys that may be logged. When the format changes, add a version to the key or roll out compatible readers; whether a new application can read an entry created by an old one should be a deliberate decision.

Newman’s “Cache Poisoning” story is a stale-response failure, not necessarily a malicious write: a proxy regression lets an `Expires: Never` header reach browsers, which keep the bad copy even after the proxy cache is cleared. In that story, changing the URL creates a new cache key and forces the browser to fetch the updated resource. Clearing one cache layer does not clear copies held by downstream layers. Versioned URLs fit immutable assets; changing resources still need validators and an explicit freshness policy. Keep this historical case distinct from the key and authorization failures above.

## 21. Full example: product 42 expires during peak traffic

Assume a service has eight application processes and one shared Redis cache. Product 42 is public catalog data. It receives 1,800 requests per second in total; the database can handle 20 concurrent reads for this query group. The cache copy has a maximum fresh age of 30 seconds, and the product allows the stale copy to be served for at most 15 more seconds while a refresh runs.

| Time | State |
| --- | --- |
| t0 | Redis holds product 42 version 18; the entry is fresh |
| t1 | The fresh window ends; version 18 remains in the stale window |
| t2 | Requests reach eight processes; each process coalesces refreshes for the same key locally |
| t3 | At most one loader per process calls the source, so there may be up to eight concurrent refreshes—not one cluster-wide refresh |
| t4 | While refresh runs, requests receive stale version 18 under the 15-second contract |
| t5 | The database returns version 19; the loader stores it and later requests receive version 19 |

If every miss queried the database and the read took 100 ms, 1,800 requests per second could create approximately 180 reads in flight during that interval. This is an estimate under steady-arrival and stable-latency assumptions, not a benchmark. With local single-flight, there can be at most eight loaders if every process has one group per key and the loads succeed and fill the cache.

If stale serving is not allowed, each process's requests wait for its loader; coalescing still reduces source reads but cannot remove source latency. Without coalescing, the database can handle only 20 concurrent reads, so excess work may queue, time out, and retry, increasing load further. The fallback needs concurrency and retry limits.

Now change one condition: 100,000 products are loaded in the same batch with an exact 30-minute TTL. Jitter between 25 and 30 minutes spreads their expiry times, but can shorten freshness for some keys. We still need the same 30-second upper bound for serving stale; jitter must not extend the maximum age. Per-key coalescing remains useful if one product is exceptionally hot, while jitter handles a burst across many keys.

## 22. Choose a policy by data type

| Data | A possible policy | Question to answer |
| --- | --- | --- |
| Public product image or description | TTL based on change rate; stale-while-revalidate if allowed | How old can it be and remain useful? |
| User profile page | Tenant- and identity-scoped key; invalidate or version on update | Which private change must appear immediately? |
| Access permission | Usually consult a sufficiently fresh policy source; use a short cache with versions only if allowed | How long may a revoked permission remain effective? |
| Inventory count | A recent copy may serve the display; checkout needs an authoritative confirmation | May a stale UI value decide a transaction? |
| Balance or payment state | Do not use a stale copy to decide a write or transfer | Which system has the final authority? |
| “Not found” result | Short negative cache, separate from timeout and forbidden | Could the ID be created right after this lookup? |

These are not mandatory policies for every product. The table turns “what should we cache?” into “what should users observe if the copy is stale, the cache fails, or the source has not replied?”

## 23. Measure source load, not just hit rate

Hit rate can be measured as hits divided by valid lookups, but cache errors and coalesced requests should be tracked separately. If cache failures are counted as ordinary misses, a report can hide a connectivity incident.

Track hits and misses by key class, origin QPS, concurrency and queue depth, p50/p95/p99 latency, refresh success and failure, stale age, invalidation lag, eviction, coalescing wait time, and retries. Avoid using arbitrary user IDs or cache keys as metric labels because cardinality can grow without bound.

Evaluate at least three states: a warm cache in normal operation, an empty or cold cache, and part of the cache being unreachable. Roll out key or schema changes compatibly; rate-limit warmup; do not flush an entire keyspace on deployment unless the database can handle the resulting burst.

## 24. Check your understanding

**1. If the cache hits, can we skip authorization?**  
No. A hit says a value exists in the cache. It does not show that the current caller may receive it. Check authorization using a source with suitable freshness or use a safe visibility-scoped key and policy.

**2. Does deleting the cache after a database commit guarantee that no old copy remains?**  
No. A reader that already fetched the old copy may write it back after the deletion. A freshness budget or suitable version/order protocol is still needed.

**3. Does a 30-second TTL mean source changes appear within at most 30 seconds?**  
Not automatically. Delayed invalidation, an old reader refilling the cache, or stale-serving rules can extend the interval. TTL is only one part of the contract.

**4. Why should a Redis timeout not be treated as an ordinary miss?**  
Because the system does not know whether the key is absent. If every request falls back, the database can receive all the traffic the cache was absorbing.

**5. Does local single-flight guarantee only one query across the cluster?**  
No. It combines same-key calls within the group/process. Eight processes can create up to eight loaders.

**6. Which problem does jitter address best?**  
It spreads expiry times for many keys loaded together. It does not combine many requests for one hot key after that key expires.

**7. Is cache-aside or write-through always better?**  
No. Cache-aside is simple and demand-driven but makes the application handle freshness. Write-through can update both locations on the write path, but without a shared transaction they can still diverge. Choose by stale tolerance, write path, and failure behavior.

**8. Does eviction prove that the source changed?**  
No. Eviction usually reflects a resource limit or memory policy. Invalidation reflects a known change; expiry reflects age.

**9. When is stale-while-revalidate a poor fit?**  
When an old copy could grant the wrong permission, allow a transaction based on an obsolete value, or drive an irreversible decision incorrectly.

**10. Eight application processes all miss one key; what is the maximum loader count local single-flight may leave?**  
Assuming each process allows one in-flight loader per key and each loader successfully fills the cache, many requests in each process share one source read. There may therefore still be eight source reads—one per instance—instead of one for the whole cluster.

## Sources and scope

*Designing Distributed Systems*, Chapter 5, physical PDF pp.64–72: proxy caching, per-application sidecars versus a shared cache tier, the hit/miss path, a Varnish Service in front of application replicas, and Figure 5-8’s Nginx TLS edge before Varnish. Figures 5-4 through 5-8 were inspected; the book’s Varnish, Nginx, and Kubernetes configuration is historical illustration, not current deployment guidance. Rate limiting is routed to W150; certificate/TLS and forwarded-header trust boundaries are routed to W154 and Network/TLS. For Chapter 6, “Sharded Services,” R0074 audits physical PDF pp.74–81: why to shard a cache, Figure 6-2, capacity/hit-rate/latency/fallback, replicated shards, Memcached/twemproxy, and sidecars versus a shared router. R0082 audits Chapter 6 pp.82–86 and confirms p.87 is blank: response-varying key selection, consistent hashing to reduce remapping, NGINX upstream configuration, sharded/replicated serving, game-world locality, and Figure 6-3’s hot shard. These pages correspond to printed pp.67–71; p.88 (printed p.73) opens Chapter 7. Current NGINX/HTTP behavior and the Kubernetes API used in §19 were checked against the official [NGINX upstream hash documentation](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash), [StatefulSet documentation](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/), and [headless Service documentation](https://kubernetes.io/docs/concepts/services-networking/service/) on November 28, 2026; cache and database internals remain in their specialist notes.

Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Caching,” physical PDF pp.101–102 (printed pp.87–88): database-query results as cache candidates; check the cache first, query the source and store the result on a miss; invalidate after a data change or accept expiry; and place a cache closer to clients to shorten another part of the path. The cache-aside section above explains this behavior; the Slack Flannel case and HTTP caching are kept in the [API caching note](/en/notes/go/api-caching-conditional-requests-and-negotiation/).

*Designing Data-Intensive Applications*, 2nd edition, Chapter 4, “Storage and Retrieval,” physical PDF pp.139–184: the full chapter was read and Figures 4-1 through 4-11 were inspected visually. The directly relevant section at pp.157–158 distinguishes in-memory databases from cache-only use and discusses RAM, durability, and storage-engine overhead. The rest covers storage engines, indexes, analytics, and search; those concepts are routed to their Database notes rather than misattributed as cache policy.

Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.242–250 (cache-specific material is concentrated on pp.245–250): cache reuse; client/proxy/server placement; HTTP cache hints; write-behind and its durability condition; stale data as a resilience choice; Figure 11-7's fail-fast response and asynchronous origin refill after a widespread failure; contention while a cache region repopulates; the freshness reasoning cost of many cache layers; and an `Expires`-header regression that caused browsers to retain stale responses downstream. These are edition-era examples, not current vendor guidance.

The race traces, freshness budgets, coalescing, stampedes, and fallback policies here are a synthesis of the assigned sources, worked reasoning, and design examples. Current Redis documentation, checked November 28, 2026, was used to confirm the scope of cache-aside, expiry, and eviction; current Go documentation, checked the same day, was used to state singleflight's scope accurately. See also [Redis caching for counters and application support](/en/notes/database/redis-caching-counters-and-application-support/), [Redis patterns for web applications](/en/notes/database/redis-web-application-patterns/), and [Redis cache-aside](https://redis.io/docs/latest/develop/use-cases/cache-aside/), [Redis eviction](https://redis.io/docs/latest/reference/eviction/), [Redis EXPIRE](https://redis.io/docs/latest/commands/expire/), and [Go singleflight](https://pkg.go.dev/golang.org/x/sync/singleflight).
