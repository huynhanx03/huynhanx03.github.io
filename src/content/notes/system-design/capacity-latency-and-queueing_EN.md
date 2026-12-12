---
title: "Capacity, Latency, and Queues: Why Slow Requests Can Stall a System"
category: "System Design"
tags: ["system-design", "capacity", "latency", "queueing", "concurrency", "little-law"]
description: "Calculate capacity with explicit units, locate where requests wait, apply Little’s law to a consistent boundary, and recognize when concurrency turns into backlog."
updated: 2026-11-28
translationKey: "system-design/capacity-latency-and-queueing"
draft: false
---

Suppose a ticketing API receives a few dozen requests per second. If a payment dependency that used to respond in 200 ms starts taking 800 ms, more requests remain open while holding connections, memory, and connection-pool permits. If the system keeps accepting requests faster than it can complete them, they queue; users see timeouts, clients retry, and load grows further.

To find where a system is getting stuck, connect quantities that describe the same workload: how many requests arrive per second, how many the service completes, how long each request holds resources, and how many requests coexist. This note moves from those units to queues and Little’s law. Chapter 2 of *Designing Data-Intensive Applications, 2nd Edition* explains throughput, response time, queueing, latency variation, and tail amplification. Little’s law is an extension from John D. C. Little’s original paper, used here to calculate average concurrent requests. It relates averages; it is not a calculator for p99.

## Follow a request from arrival to outcome

A request does not travel straight from the client to the CPU and back. Along the way, it may wait at a load balancer, worker, connection pool, database, or another service.

```text
request arrives
    → admission / rate limit
    → waiting for a worker
    → service work
    → wait for and call a dependency
    → response reaches client
```

**Response time** is the total time the client waits, including the network and queueing. **Service time** is the time a component is actively processing the request. **Queueing delay** is time spent waiting for an available resource. A request may consume only 20 ms of CPU but take 700 ms because it is waiting for a database connection; CPU measurements alone cannot explain what the user waited for.

**Latency** and **response time** are sometimes used interchangeably. In DDIA’s terminology, response time is the total time the client waits; latency is a catchall for intervals when a request is not actively processed, while **network latency** is the time the request and response spend traveling across the network. Client-observed response time includes service time, queueing delay, network delay, and other delays. A request path may call dependencies sequentially or in parallel, so its total time is not always the sum of every handler measurement.

Queues can exist at several layers: a load balancer, server runtime, worker pool, connection pool, or the dependency itself. If we measure only the handler after a worker starts, we may miss time spent in earlier layers. Measure from the client and add internal timing boundaries that help locate where the wait occurs.

## Do not call every quantity “load”

| Quantity | Question | Common units |
| --- | --- | --- |
| Offered arrival rate | How many requests are sent to the boundary being measured? | requests/second |
| Admitted arrival rate | How many requests does the system accept for processing? | requests/second |
| Throughput | How many requests or bytes are processed to completion? | requests/second, bytes/second |
| Response time | How long does the client wait from request to result? | ms or seconds |
| Service time | How long is a component busy processing the request? | ms or seconds |
| Concurrency | How many requests are still inside the boundary at a point in time? | concurrent requests |

When a queue is stable and requests are not dropped, offered rate, admitted rate, and long-run throughput may be close. When the service is overloaded, requests are rejected or time out, or the backlog grows, they are no longer equal. State which rate is being measured and which requests belong to the system.

Throughput also does not tell us whether requests are fast or slow. A service can complete 1,000 requests per second while making each client wait a long time if most requests are sitting in a queue. A small service may answer quickly but still fail to handle the total workload.

## Capacity is a rate limit under a quality target

Capacity is not simply “how many requests a server can handle before it crashes.” In practice, we care about the throughput it can sustain while keeping response time, error rate, and resource use within defined limits. If higher load breaches the SLO or exhausts database connections, useful capacity has been reached even if the process is still alive.

For a component that spends an average of `S` seconds processing each request, one ideal worker can complete about `1/S` requests per second. `m` equivalent workers have an ideal upper bound near `m/S`, assuming each request uses one worker, workers have no other tasks, and a dependency does not become the bottleneck.

For example, `S = 0.1 seconds/request` is about `10 requests/second` for one worker. Eight workers have an ideal upper bound near `8 / 0.1 = 80 requests/second`. This is a limit for reasoning, not a benchmark. Context switching, service-time variation, a database, the network, and shared work can all reduce real capacity.

With several sequential steps, each has its own capacity; one slow dependency may limit the entire request path. With several parallel steps, the client’s response may depend on the slowest one even if the services do not consume much total CPU time. Do not add capacity figures without knowing which resources a request traverses and whether it holds them concurrently.

## Saturation turns a small wait into large latency

Let `λ` be the admitted rate of requests competing for a resource at the boundary being measured, and `μ` be service capacity in the same units. With one worker, utilization is roughly `ρ = λ/μ`. With `m` equivalent workers, each serving at average rate `μ_worker`, ideal capacity is `m × μ_worker` and utilization is roughly `ρ = λ/(m × μ_worker)`.

If each request occupies one of `m` workers for an average of `S` seconds, we can approximate `ρ = λS/m`. Here, `S` is how long a slot is occupied, including time when a worker is blocked on I/O; if the wait happens after the slot is released, it belongs to another boundary and is not part of `S`. For example, eight workers, `S = 0.1 seconds`, and a load of `40 requests/second` gives `ρ ≈ 40 × 0.1 / 8 = 0.5`, or about half of ideal capacity.

Suppose each request holds one of eight permits throughout a dependency call. If permit-holding time rises from 100 ms to 160 ms, ideal capacity for those permits falls from about 80 to 50 requests per second. A load of 40 per second then uses about 80% of the ideal limit. If permit-holding time rises to 200 ms, capacity falls to about 40 requests per second: arrival rate has reached the limit. A small burst or a few slow requests can start growing the queue.

Once `λ` exceeds sustainable capacity, the queue does not disappear by “increasing throughput a little.” If the system keeps accepting requests, the backlog grows; if the queue is bounded, new requests must be rejected or the wait must move upstream. The utilization level that causes poor latency depends on arrival and service-time distributions, worker count, scheduling, and resource limits. There is no single percentage that is right for every system.

## Concurrency is the work in flight

**Concurrency** counts how many requests are inside a boundary we chose to observe. Depending on that boundary, it may include requests waiting in a queue, or only those holding a worker, connection, or semaphore. “50 concurrent requests” is ambiguous unless we know whether those 50 are waiting, running in the application, or holding database connections.

Concurrency limits protect scarce resources. A worker pool limits active application work; a connection pool limits database connections; a semaphore may limit calls to a payment provider. These limits do not need to be equal: each layer has different costs and capacity.

A limit that is too high can let too many requests hold memory, goroutines, sockets, or database connections. Contention can lengthen service time, so more concurrency can sometimes reduce throughput. A limit that is too low may leave useful resources idle and create a queue before the service even though the dependency still has capacity.

A concurrency limit does not remove load. When an internal limit closes, requests may wait at the client, load balancer, or an earlier queue. We need to choose where admission happens and decide how long to wait when full, which error to return, or whether to ask the upstream service to slow down.

## Little’s law connects throughput, time, and requests in flight

Little’s law is compact:

```text
L = λ × W
```

- `L`: the average number of requests inside the system.
- `λ`: the average rate at which requests enter that boundary.
- `W`: the average time a request spends inside that same boundary.

Units check the calculation: `(requests/second) × seconds = requests`. If 30 requests per second pass through a dependency and each spends an average of 0.2 seconds inside the measured boundary, about `30 × 0.2 = 6` requests coexist there.

If the average time rises to 0.8 seconds while the system can still stably process 30 requests per second, Little’s law says it needs about `30 × 0.8 = 24` concurrent requests. The system must keep more work open to sustain the same throughput. Those requests may hold memory, permits, or connections; they are not free.

Little’s law describes **averages**. It does not predict p95/p99, tell us how long each request waits, calculate queue wait from average service time, or determine whether a service has enough capacity. Predicting the wait-time distribution requires more: how requests arrive, the service-time distribution, worker count, queue policy, and dependencies.

## The boundary matters more than memorizing the formula

`L`, `λ`, and `W` must describe the same flow and request unit. If `L` counts only requests using a worker, then `W` must be the time spent in that processing boundary. If we want to count requests waiting plus requests running, `W` must run from entering the queue until leaving the system.

We must also distinguish **offered rate** from the throughput of requests the system accepts. If clients send 100 requests per second but the service admits only 60 and rejects 40, do not multiply 100 by the response time of the admitted 60 and call that the concurrency of all offered traffic. Record which requests are rejected, dropped, retried, or waiting outside the boundary.

Little’s original theorem also assumes finite means, strict stationarity of the corresponding stochastic processes, and a metrically transitive (ergodic) arrival process with a nonzero mean. Informally, ergodicity lets long-run observations represent the process; it is not the same as assuming Poisson arrivals. For engineering use, choose a clear boundary, observe the workload over a long enough relatively stable interval, and use corresponding averages. Exponentially distributed service times are assumptions in some queueing models, not in Little’s law.

During startup, seasonal growth, accumulating backlog, or continuous rejection, a short-term average may not describe a stable operating regime. In particular, if long-run arrivals exceed completion capacity, there is no steady state for an unbounded queue; `W` and `L` for the backlog may keep increasing. Do not use Little’s law to pretend that such a queue has a stable size.

## Queueing models need assumptions about arrivals and service

Two systems with the same average throughput and average service time can still have very different response times. A system with steady arrivals differs from one with large bursts. A system where every request takes about the same time differs from one with many very slow outliers. Worker count, FIFO or priority order, queue capacity, timeouts, retries, and dependencies also change waiting.

To predict queueing accurately, state assumptions about the arrival pattern, service-time distribution, number of servers or workers, queue policy, queue limit, and stability. A formula for a one-server model with a particular random arrival pattern cannot be applied to a multi-worker cluster with retries and bursts without checking its assumptions. This note uses rate arithmetic and Little’s law to check units; it does not pretend to derive p99 from one average.

A queue can make valid work wait behind slow work. If a worker processes requests in order and one request blocks on I/O, a later request that could finish quickly may still wait for that worker. This is **head-of-line blocking**. Separate queues can stop one class of work from blocking another, but add fairness, priority, and resource-protection decisions. Queue placement and load-balancing algorithms also affect where requests wait and which workers receive them; an uneven distribution can overload one instance while another is idle.

## An average does not describe the tail of response time

Response time varies because of context switches, packet loss and retransmission, garbage collection, page faults, queueing, or a slow request holding a worker. The book also mentions mechanical vibrations in a server rack as a random delay source that is hard to control. Variation in network delay is also called **jitter**. A distribution shows how many requests fall in the slow range. `p50` is the median; `p95`, `p99`, and `p99.9` are thresholds at or below which 95%, 99%, and 99.9% of requests finish.

The book defines the arithmetic mean as the sum of response times divided by the number of requests. It can help estimate throughput limits, but it does not tell us how long users “typically” wait. It cites Amazon using p99.9 for some internal services even though only 1 in 1,000 requests reaches that tail, because the slowest requests often belong to customers who have made many purchases—the most valuable customers. Optimizing p99.99—1 in 10,000—was considered too expensive for the benefit in that context. This is a product and cost decision, not a percentile rule for every service.

If a user request needs results from several services called in parallel, it waits for the slowest one. A small fraction of slow calls can therefore make a larger fraction of end-to-end requests slow. This is tail-latency amplification. Count dependencies on the request path and measure from the client; do not add or average individual service p99 values and call the result the system p99.

To see the probability effect, suppose a request needs 10 independent calls and each has a 1% chance of being slow. The chance of at least one slow call is `1 - 0.99^10 ≈ 9.6%`, much higher than the 1% for any one dependency. This is only an illustration under an independence assumption; real dependencies may be affected by the same incident. To aggregate latency across instances, combine histograms or another suitable distribution and then calculate the percentile; do not average p99 values.

One way to report percentiles continuously is to use a **rolling window**: for example, recompute p50, p95, and p99 every minute from requests observed in the previous ten minutes. The simplest approach is to keep the raw observations in the window, sort them, and calculate the values. If that costs too much CPU or memory, use a structure that estimates percentiles. DDIA names HdrHistogram, t-digest, OpenHistogram, and DDSketch as examples of libraries or approaches. When combining data from several machines, merge compatible histogram buckets and then calculate a percentile; do not average per-machine percentiles. Approximate structures reduce cost, but their result depends on how they retain the distribution and is not an exact calculation over every raw observation.

An average is also useful for estimating the number of requests in flight or comparing work volume; it does not guarantee a typical experience or a healthy tail. SLOs usually need correctly aggregated histograms and a client-visible boundary. The basic definitions and SLO/SLA examples are in [Set Backend Requirements Before Choosing an Architecture](/en/notes/system-design/backend-requirements-and-quality-attributes/).

## Control queues instead of letting them grow without limit

A queue does not make a service faster; it changes when work is processed and may absorb a short burst. If requests keep arriving faster than they complete, the queue only delays the point when overload must be handled. An unbounded queue can turn overload into memory pressure, growing latency, and cascading timeouts.

Overload can sometimes sustain itself through a feedback loop: a long queue raises response time, clients time out and resend, and retries increase the offered rate just as the service is completing less work. The queue grows, more clients time out, and they retry again. DDIA calls a case where a system may remain overloaded even after the original load falls a **metastable failure**; some systems may need to be reset before they recover. This is why retries need limits, increasing backoff and jitter; a circuit breaker or token bucket can pause or regulate calls; and a server can shed load proactively or send backpressure. These controls break the feedback and protect resources; they do not create capacity.

- **A bounded queue** limits memory and waiting time; when full, the system must reject, shed work, or send backpressure upstream.
- **A concurrency limit** bounds the number of requests using a resource or dependency. Choose it from measured capacity, not an arbitrary maximum goroutine or connection count.
- **Rate limiting/admission control** controls how many requests are accepted over an interval; a token bucket permits a bounded burst.
- **Load shedding** rejects lower-priority or excess work before service resources are exhausted, preserving critical paths.
- **Backpressure** tells upstream services to slow down instead of silently accumulating backlog.
- **Timeout/deadline** bounds how long a client waits; cancellation must reach the dependency if we expect its work to stop too.
- **Bounded retries with exponential backoff and randomized jitter** avoid many clients retrying at once; side effects need request identity/idempotency so a retry does not duplicate an outcome.

A circuit breaker can pause calls to a dependency that has recently timed out or errored repeatedly. It does not increase capacity and does not prove that a previous operation failed to complete. When a queue is full, return a meaningful outcome that says whether work was rejected or accepted for later processing. See [service communication](/en/notes/network/api-communication/) for deadlines, retries, and unknown outcomes.

## Trace a slow dependency through the numbers

Suppose a reservation API receives a steady 30 requests per second. Each admitted request holds a permit for the payment dependency throughout the call. The mean permit-holding time is initially 200 ms; time spent waiting to acquire a permit is outside this measurement boundary. There are at most 20 permits; assume for now that payment has no other bottleneck and requests do similar work.

1. **Before the slowdown:** if all 30 requests/s are admitted and the system is stable, `30 requests/s × 0.2 s = 6 requests` hold permits on average. This calculation does not count requests waiting to acquire a permit. The ideal limit from 20 permits and 0.2 seconds is `20 / 0.2 = 100 requests/s`; the 30/s load is below it.
2. **The dependency slows down:** average time rises to 800 ms. To keep completing 30/s in a stable state, the system needs `30 × 0.8 = 24` requests in flight. It has only 20 permits.
3. **Capacity is reached:** if each request holds one permit for 0.8 seconds, the ideal limit is `20 / 0.8 = 25 requests/s`. If the system still admits 30/s, at most about 25/s can complete; the backlog grows by about 5 requests/s. Because the backlog is growing, there is no steady state from which to use `L=λW` to predict queue size.
4. **The queue is bounded:** if it starts empty and can hold at most 50 waiting requests, a net backlog of 5/s fills it in about 10 seconds if conditions persist. The system must then reject requests, ask upstream to slow down, or change the processing path; keeping the queue indefinitely does not make payment faster.

This is an idealized calculation, not a benchmark. It assumes 30/s is admitted load, each request holds exactly one permit for all 800 ms, service time is stable, and no other bottleneck exists. Real times have a distribution; the queue can make p99 poor before the average reaches the limit.

## Changing the concurrency limit can change throughput and timeouts

Keep the dependency at 800 ms. Increasing the limit from 20 to 28 raises the ideal limit from 25 to `28 / 0.8 = 35 requests/s`. A 30/s load may now be sustainable under the simple model, but it needs about 24 permits busy on average, leaving little room for a burst. This conclusion holds only if increasing concurrency does not make the dependency slower.

If the payment provider is saturated and response time rises with concurrent calls, a higher limit may send even more load to the provider, increase service time, and reduce real capacity. Conversely, a lower limit can protect the provider from being overwhelmed but reduces API throughput and makes requests wait or fail sooner.

Choose a concurrency limit by measuring both sides: completed throughput, queue wait, dependency service time, in-flight requests, errors/timeouts, and resource use. Increase the limit in steps under representative load; stop when throughput no longer rises proportionally while latency, timeouts, or contention worsen.

## Measure the workload before changing capacity

Measure offered/admitted/completed rates together with in-flight requests, queue depth and age, each queue wait, service time, the client response-time distribution, timeouts/errors, retries, connection-pool state, CPU/memory, and dependency health. Average rates need burst shape and endpoint/user-group distribution; aggregate traffic can hide a hot key.

*Designing Web APIs* groups common bottlenecks into four resource families. Disk I/O may show up through expensive database queries or local disk access; network I/O often comes from calls to external services across data centers; CPU becomes a constraint when code performs expensive computation; memory becomes a constraint when the system lacks enough RAM. These labels narrow the investigation, but do not identify the cause by themselves. A slow endpoint may be waiting on a database rather than using much CPU, so measure which API methods are both frequently called and slow before choosing what to optimize.

Choose evidence that matches the resource. Profile code to find CPU- or memory-intensive functions; a flame graph can show which call paths consume resources. A development profile is useful, but production traffic may behave differently. When a problem is hard to reproduce outside production, a carefully limited sample of real traffic can reveal the path that is actually running. For database I/O, inspect database profiling and slow-query logs rather than assuming the application handler is doing the expensive work. Then compare those findings with request latency, frequency, and downstream calls.

In a load test, use a request mix, data sizes, cache state, and burst pattern close to reality. Increase load in steps to see where throughput flattens while queue and latency rise; then hold long enough to see whether backlog stabilizes or keeps growing. Test full-queue behavior too: which error is returned, how the queue drains, and whether clients stay within retry limits.

Do not use one load test to infer every future workload from a hypothetical peak. Record assumptions, measurement boundary, and stop conditions. When changing worker count, pools, or concurrency, compare the same workload and quality criteria; completed request count alone does not prove the system improved.

## Add resources after identifying the constraint

**Scale up** by adding CPU, RAM, or disk capacity to an existing machine. **Scale out** by adding instances and distributing work across them. These approaches address different limits: a larger machine still has a ceiling and remains one failure domain; another instance helps only when requests and the state they need can be distributed, and the load balancer and downstream dependencies can handle the added work.

*Building Microservices* calls scale-up “going bigger”: faster CPUs and better I/O can improve latency or throughput, but a large machine may cost more than several smaller machines with comparable combined resources. Extra cores do not help software that cannot use them for parallel work. A virtual-machine provider may make resizing easy, but a larger machine remains one failure domain; easy resizing does not provide higher fault tolerance.

Figure 6-2 in *Designing Web APIs* illustrates a large application in layers: a load balancer sends requests to multiple web servers; the servers use a distributed data cache; behind them are shared databases, shown as replicated pairs. At the database layer, sharding can partition table rows across machines, while replication can duplicate data and distribute part of the load. The diagram helps identify layers that can become bottlenecks; it is not a configuration that guarantees every layer scales automatically. Adding web servers while the database, cache, or an external service is already full may only move the bottleneck downstream. Database sharding and replication mechanisms and their data trade-offs are covered in the specialist notes on [sharding](/en/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) and [database replication](/en/notes/database/replication-topologies-and-log-formats/).

## Check your understanding

- An API receives 40 requests/s, and average response time within the measured boundary is 0.25 seconds. If the workload is stable, about how many requests coexist? `40 × 0.25 = 10`; state whether `W` includes queue wait.
- A system receives 80 requests/s for a sustained period but completes only 60 requests/s, and the queue is unbounded. Is there a steady state for the queue average? No; backlog grows by about 20 requests/s.
- A worker pool grows from 20 to 40, throughput is unchanged, and p99 worsens. Check dependencies, queues, and contention; more concurrency does not prove more capacity.
- The queue fills and the client times out. Does the timeout prove payment did not occur? No; the contract needs an operation lookup or idempotency.
- An endpoint has low p50 but very high p99. Is average throughput enough to conclude that the user experience is good? No; inspect the latency distribution and request dependency path.

## Sources and scope

- Sam Newman, *Building Microservices*, Chapter 11, PDF p.237: a larger machine can improve throughput or latency, subject to software parallelism, cost, and the failure boundary of one host.

- Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Scaling APIs,” physical PDF pp.95–100 (printed pp.81–86): locate bottlenecks with measurements, code/database profiling, and load testing; distinguish scale up from scale out; and study the load-balancer, web-server, distributed-cache, and shared/replicated-database diagram. Detailed index, cache, and database-sharding mechanisms are routed to specialist notes.

The complete body of Chapter 2, *Designing Data-Intensive Applications, 2nd Edition*, PDF pp.57–80, was read. W127 focuses on “Describing Performance,” “Latency and Response Time,” “Average, Median, and Percentiles,” and “Use of Response Time Metrics,” pp.61–66. Figures 2-3 through 2-6 were inspected. This note preserves the chapter’s distinction between response time, service time, queueing, overload/retry storms, metastable failure, head-of-line blocking, percentiles/tail amplification, and its warning against averaging percentiles.

Little’s law, `L = λW`, is an addition from John D. C. Little’s original 1961 paper; it is not attributed to DDIA. The formula is used as an average relationship across a consistent boundary with finite means and a stable workload; it does not predict a queue distribution or p99. Basic latency requirements are linked to [Set Backend Requirements Before Choosing an Architecture](/en/notes/system-design/backend-requirements-and-quality-attributes/).

## References

- *Designing Data-Intensive Applications, 2nd Edition*, Chapter 2, “Defining Nonfunctional Requirements,” PDF pp.61–66; full chapter pp.57–80.
- [John D. C. Little, “A Proof for the Queuing Formula: L = λW,” Operations Research 9(3), 383–387 (1961)](https://pubsonline.informs.org/doi/abs/10.1287/opre.9.3.383).
- Further reading: [Set Backend Requirements Before Choosing an Architecture](/en/notes/system-design/backend-requirements-and-quality-attributes/), [Service communication: HTTP APIs, RPC, and network failures](/en/notes/network/api-communication/), [ACID: what does a transaction protect?](/en/notes/database/acid/).
