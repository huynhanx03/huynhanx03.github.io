---
title: "What Kind of Work Should a Database Handle?"
category: "Database"
tags: ["database", "workloads", "performance", "reliability"]
description: "Distinguish transactional and analytical workloads, read latency/throughput/percentiles correctly, and turn load and reliability needs into measurements."
updated: 2026-10-27
translationKey: "database/database-workloads-requirements-and-capacity"
---

Choosing a database before describing its job is like buying a car based only on its paint color. A shop may need to look up one order in a few milliseconds, update thousands of orders per minute, and then add up a year's revenue at the end of the day. The data may be the same, but each task reads it differently and puts different pressure on CPU, RAM, disks, and the transactions already running.

This note starts with questions users and operators actually care about: what the database must read and write, how many requests arrive at once, how slow is no longer acceptable, and what happens when a component fails. Once those questions are clear, we have a basis for evaluating capacity and architecture.

A **functional** requirement says what the database must do—for example, store an order and find it by ID. A **nonfunctional** requirement sets a quality condition for that work—for example, response time, continued service during a fault, cost, or long-term operability. Words such as “fast” and “reliable” are not enough to choose a design; tie them to a workload, a measurement, and specific conditions.

## The same orders table, two access patterns

Suppose the shop stores the following data. In this example, sold_on is a date type, total is an amount in one currency, and we count only orders sold in October.

| order_id | store_id | sold_on | total |
| ---: | ---: | --- | ---: |
| 8042 | 1 | 2026-10-03 | 680000 |
| 8043 | 1 | 2026-10-03 | 240000 |
| 9010 | 2 | 2026-10-04 | 500000 |

A customer request wants one specific order:

~~~sql
SELECT order_id, store_id, total
FROM orders
WHERE order_id = 8042;
~~~

If order_id is the primary key, the database can often find one row by key instead of reading the entire table. This is a **point query**: its input identifies a small number of rows. An interactive application often runs many short queries to read or update the latest state—for example, creating an order, changing a delivery address, or reducing inventory. This kind of workload is commonly called **OLTP** (*online transaction processing*).

A data analyst may instead want monthly revenue by store:

~~~sql
SELECT store_id, SUM(total) AS revenue
FROM orders
WHERE sold_on >= DATE '2026-10-01'
  AND sold_on <  DATE '2026-11-01'
GROUP BY store_id;
~~~

For exactly these three sample rows, with no refunds and all amounts in the same currency, the expected result is 920000 for store 1 and 500000 for store 2. This query reads many rows and computes an aggregate. That access pattern is commonly called **OLAP** (*online analytical processing*). SQL can express both tasks. The difference is how many rows must be read, how much data is returned, and how many resources the query may use—not a completely different kind of data.

This is illustrative SQL in a standard date-literal style; it has not been run on a particular DBMS. Time-zone rules, DATE/TIMESTAMP types, indexes, and execution plans must be checked against the actual engine. An analytical application may also keep data in a separate warehouse or an HTAP engine; we should not assume every system uses the same physical layout.

| Typical property | OLTP | OLAP |
| --- | --- | --- |
| Read goal | Fetch one row or a small group by key | Scan many rows to calculate aggregates |
| Queries | Short and often known in advance | More complex and often exploratory |
| Interaction | Many small requests, often tied to application actions | Fewer queries, each potentially using more CPU/I/O |
| Useful data | Current state | History or many rows to compare |

These are two useful ends of a spectrum, not a rigid classification rule. An application may need both. **HTAP** is a name for systems that aim to serve transactional and analytical access together; internally, some still use different storage or execution paths. If a report repeatedly scans large amounts of data and slows order queries, we can measure whether separating workloads or maintaining precomputed results is worthwhile. Precomputed results make reads faster but shift work to writes and require an update rule; a later note explains materialized-view mechanics.

### A home timeline shows where materialization moves the cost

Consider a database with `users`, `posts`, and a `follows` relationship table. To build one user's timeline, a query must find the people they follow, fetch recent posts from each, then merge and sort the results. That is computation at read time. If 10 million users are online and each page is requested again every 5 seconds, the database receives about 2 million queries per second. With an average of 200 followed accounts, the book's example estimates about 400 million post lookups per second. These are illustrative workload assumptions, not measurements of a current service.

Another option is to store each reader's recent posts in advance. If 5,800 posts arrive per second and each is added to an average of 200 followers' timelines, the database performs more than 1.16 million derived writes per second. Repeated reads drop, but the same post becomes many updates: **materialization trades read work for write amplification**. If derived updates run asynchronously, a timeline may also lag behind its source for some time; the system needs to define whether that freshness delay is acceptable.

Skew makes the choice harder. A user with millions of followers can cause millions of updates from one post. We could store very popular accounts' posts separately and merge them when reading a timeline: reads do more work, but the database does not have to write a copy to every timeline. This is a trade-off among read work, write work, freshness, and hotspots; the right choice depends on real queries and acceptable delay. A later materialized-view note follows how to maintain and repair derived results. Here, we use the example only to describe a database workload, not to design a notification mechanism or application pipeline.

## Describe the workload before buying more resources

The total request rate alone does not describe database load. We also need to know whether requests read or write, the size of each query, how many rows it affects, the level of concurrency, and how the data is distributed.

- **Read/write ratio:** 90% reads and 10% writes create different pressure from the same total request rate with mostly writes.
- **Operation size:** one lookup by key differs from scanning millions of rows for an aggregate.
- **Concurrency and peaks:** 500 requests per second spread evenly are not the same as 5,000 requests per second arriving within a few seconds.
- **Skew:** if most requests touch a few products or customers, an overall table average may hide a hot key.
- **Working set:** the portion of data accessed frequently. If it fits in memory, many reads may be served from cache; when it is larger than memory, the database may need to read more from storage. A cache does not remove the need for durable storage, and cache hit rate alone does not tell us whether a query is fast or correct.
- **Size and growth rate:** row count, total bytes, number of indexes, and new data per day affect storage, backups, query time, and cost.

A system can have low average throughput and still overload during one peak hour, or become slow only when one customer has millions of rows. Describe load as a distribution and include the important extremes, not only one average.

Defining the workload also prevents us from optimizing the wrong thing. If the main question is “fetch one recent order by ID,” a full-table-scan benchmark does not answer it. Conversely, the time for one point query tells us nothing about the cost of aggregating several years of warehouse data.

## Throughput and response time answer different questions

**Throughput** is the amount of work the database completes per unit of time, such as queries per second, transactions per second, or bytes written per second. For a fixed amount of CPU, RAM, disk, and network, a system has a range of load it can handle; beyond that range, requests wait longer or are rejected.

**Response time** is how long the client waits from sending a request until it receives a response. It includes both database processing and delays along the way. For a typical query, we can think of it as:

~~~text
response time = time waiting in queues
              + time spent processing in the database
              + communication delays along the request/response path
~~~

These parts can overlap when a system works in parallel, so this is an explanatory model rather than a measurement formula for every architecture. **Service time** is only the interval during which the system is actively working on a request. The word **latency** is not used consistently across teams; following DDIA's distinction, it refers to time when the request is not being actively processed, such as waiting for a resource or traveling over a network. Many dashboards use latency as another name for response time, so check exactly where a measurement starts and ends.

At low load, each request usually starts promptly. As CPU or storage gets busier, a new request may wait; the database may queue it for a connection, wait for I/O, or wait for a transaction holding a resource. Near the processing limit, a small increase in load can make waiting time grow sharply:

~~~mermaid
flowchart LR
    A["Low load<br/>few requests wait"] --> B["Busier resources<br/>queues begin to grow"]
    B --> C["Near capacity<br/>response time rises quickly"]
    C --> D["Timeouts and retries<br/>can add more load"]
~~~

If a client times out and immediately resends, the database may have to process both the original request and its retry. Retries lengthen the queue; the slower the system gets, the more new requests it receives. Near saturation, limit retries, space them out, apply backpressure, or deliberately reject some work instead of accepting everything. Retrying a transaction also requires distinguishing a committed operation from an unknown outcome; that is a separate topic.

Users experience response time, while throughput helps estimate the resources needed for a workload, so we need to measure both. “The database handles 3,000 queries per second” does not say which queries, how much data they use, what the error rate is, or how long clients wait.

## Why does p50 not tell the whole story?

Each request may take a different amount of time. Suppose we measure 1,000 queries on the same workload:

| Number of requests | Response time |
| ---: | ---: |
| 900 | 50 ms |
| 90 | 200 ms |
| 9 | 400 ms |
| 1 | 1500 ms |

Using the nearest-rank convention for this example, p50 is 50 ms, p95 is 200 ms, p99 is 200 ms, and p99.9 is 400 ms. The mean is 68.1 ms. The average looks low but does not tell us that the slowest request waited 1.5 seconds. A real percentile library may use another interpolation rule, so know the method before comparing measurements.

- **p50** is the median: half of requests are at or below this value.
- **p95** is the point by which about 95% of requests have completed.
- **p99/p99.9** help us inspect the slow tail, often called *tail latency*.

High percentiles are useful when a small fraction of very slow queries still harms users or holds database connections and resources longer. But estimates near the extreme tail need enough samples; a few requests cannot produce a reliable estimate. When combining measurements from multiple instances, do not average each machine's p99. Combine the underlying distributions—for example, histograms—and then calculate the percentile.

This note explains how to measure response-time distributions and capacity. When a query slows down, p99 rises, or throughput falls in a real incident, [the database diagnosis note](/en/notes/database/database-observability-and-performance-diagnosis/) continues from the symptom to measurements that distinguish lock waits, I/O, query plans, and connection-pool limits.

A distributed query may send work to several shards in parallel and then wait for enough results to compute its answer. If each shard independently has a 1% chance of being slow, a query that needs all eight shards has about a 1 − 0.99⁸ = 7.7% chance of encountering at least one slow shard. This is an illustration under an independence assumption; real failures can be correlated. The point is that one branch's tail latency can slow the overall query even when each branch is usually fast.

Set targets before optimizing. For example, an internal SLO might require order queries to stay below 200 ms at p95 and keep the error rate below a chosen threshold. An **SLO** describes a measurable target; an **SLA** is a service agreement that may include contractual consequences. This note focuses on how targets guide measurement; contract details are outside its scope.

## Reliability means continuing to work correctly when faults occur

A **fault** is a component malfunction: a disk cannot be read, a process crashes, a deployment introduces a bug, or a configuration change leaves the database out of disk space. A **failure** occurs when the system as a whole no longer provides the required service. A failed disk may be only a fault if a copy and recovery path work; if it is the only disk holding the data, it may cause a system failure.

A **fault-tolerant** system continues to provide the requested part of its service for certain specified faults. No system tolerates every possible fault: state whether it can withstand a disk, a node, or a failure zone, and which behavior must remain correct. A component whose failure stops the entire database from serving requests is a **single point of failure**.

We need to distinguish **availability** from **correctness** and **durability**. Availability asks whether clients can use the database when needed. Correctness asks whether results obey the data rules. Durability asks whether an acknowledged change survives the failures the system promised to handle. A database can be temporarily unavailable while its data remains intact; it can also respond quickly with incorrect contents. An uptime metric cannot replace data checks and recovery.

Hardware and software faults also differ. **Redundancy** works best when failures between components are relatively independent. Two disks in the same rack can still lose power together; nodes running the same version can hit the same bug; a valid delete command applied to the wrong data can be replicated to every copy. Replicas therefore help with some hardware faults, but they do not replace historical backups and a recovery path.

Software faults often have a common cause: a bug triggered at the same time, an unusual query consuming all connections or memory, or a slow dependency causing requests to pile up across nodes. These faults can affect several nodes together. We need to state which failure model a design is expected to tolerate and where each layer of protection stops.

One way to exercise recovery is **fault injection**: in a controlled environment, deliberately stop a node or cut a connection, then observe whether the database keeps its promised behavior. Such an experiment can reveal gaps in error handling, but it cannot prove that the system will survive every possible failure.

People are part of database operations too. Observability tools, reversible deployment procedures, clear documentation, and repeatable tasks reduce the impact of mistakes. After an incident, examining the process and design is often more useful than blaming one person. Automation also needs limits and a way for an operator to intervene when the system encounters a rare case.

## A database should also be operable and changeable

**Operability** means making it understandable to keep the database running: provide metrics, document routine tasks, make procedures repeatable, and keep behavior predictable. Automating common work reduces manual effort, but operators still need a way to handle rare cases outside the automated path.

**Simplicity** helps new engineers understand the components and trace a slow query or inconsistent data. SQL hides pages, indexes, and concurrency from the application; a good abstraction saves application developers from reimplementing them. But an abstraction does not remove the limits underneath, so operators need enough understanding to ask the right questions without having to read the engine's source code.

**Evolvability** is the ability to change as requirements or environments change. A database needs a way to update its schema, change application clients, and roll back when an upgrade goes wrong; an irreversible change raises the stakes. Later migration notes examine how to change schemas while an application remains active.

## Scalability starts with a specific dimension of load

**Scalability** is not a general label meaning “a powerful database.” Say what is growing: read requests, writes per second, table size, concurrent clients, or data per customer. Then ask two questions:

1. If the load grows while resources stay the same, what happens to response time and throughput?
2. To keep response time and error rate unchanged, how many more resources are needed, and what will they cost?

If doubling resources lets us handle twice the workload at the same quality, that is **linear scalability** for the workload being measured. The real cost may grow faster because of coordination, larger data, contention, or work that cannot be evenly divided. No single architecture scales automatically well for every kind of query.

Three layouts give names to common trade-offs:

| Layout | Where are data and compute? | Trade-off |
| --- | --- | --- |
| **Shared-memory** | Multiple cores/threads use one machine's RAM and storage | Easier coordination, but limited by one machine and large machines can become disproportionately expensive |
| **Shared-disk** | Multiple machines have separate CPU/RAM but use shared storage | Compute can be divided, but shared storage and coordination/locking can become bottlenecks |
| **Shared-nothing** | Each node has its own CPU, RAM, and storage; nodes communicate over a network | Can scale horizontally and tolerate some node failures, but requires data placement and distributed-failure handling |

A single-machine database usually has fewer components to coordinate than a cluster with shards and replicas. If it meets the workload and recovery requirements, adding distributed complexity before measuring a need often makes operations harder without fixing a bottleneck. When load really exceeds a limit, measure the bottleneck first; then choose among scaling up, separating workloads, or distributing data.

## Capacity is a problem of workload, resources, and cost

Before estimating machines or services, record representative queries, the data each reads or writes, average and peak load, current data size, growth rate, working set, and skew. Run that workload on a configuration close to the intended deployment, then measure the response-time distribution, throughput, errors, and resource use. A benchmark that runs one short query does not represent an application's query mix.

Capacity needs a safety margin; it is not just the highest level reached for a few minutes. If a database continuously runs near CPU/I/O/connection capacity, one long query or spike can make all other requests queue. Leave room for peaks, maintenance, recovery, and growth. In a cloud service, metered resources can reduce idle cost but also make capacity an operating expense to track; a managed service does not automatically make a workload cheap or stable.

To make a design choice testable, write down requirements such as: “point lookups for orders stay below 100 ms at p95 under 800 requests per second; acknowledged writes survive the chosen failure model; a monthly report finishes within 20 seconds; data is expected to grow by 30% each quarter.” These values are only examples. The important idea is to tie a target to a workload, percentile, data condition, and measurement.

## Check your reasoning with a new situation

A shop sees p50 order lookups at 40 ms, but p99 rises to 900 ms every morning when the revenue report runs. What should we check before adding shards?

**Explanation:** First separate the workloads: order requests and the report. Measure client-side response time along with CPU, I/O, queues, and query time; identify whether the report scans many rows, which resources contend, and whether load is skewed. Compare p50/p95/p99 with throughput instead of looking only at the mean. Then try to reduce interference—for example, scheduling the report, using an appropriate index/plan, assigning separate resources, or maintaining an aggregate. Sharding is justified only if measurements show that data/load must be distributed and we are prepared to handle the extra coordination.

To understand a database, first ask “what access pattern does it serve, at what load, quality, and cost?” before asking “how many more machines do we need?” That is the foundation for learning query plans, indexes, transactions, replication, and shards in terms of the problems they solve.

## Choose a design from measurable requirements

First state what the database must do; then describe the workload and set targets for response time, errors, durability, and recovery conditions. Measure with data and concurrency close to reality. As load grows, identify whether CPU, I/O, locks, or storage capacity saturates before choosing scale-up, workload separation, or data distribution. Finally, include operability and schema change: a design that is fast today but cannot be recovered or changed safely does not meet the full set of requirements.

## Sources

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 1, PDF pp. 27–30: transaction processing versus analytics; Chapter 2, pp. 57–60: functional/nonfunctional requirements and the home-timeline workload/materialization case (database calculations only; no application/pipeline design); pp. 61–80: performance, reliability, scalability, and maintainability; Chapter 6: working sets across storage tiers; Chapter 7, “Skewed Workloads and Relieving Hot Spots”. The timeline values are workload assumptions from the book's example, not measurements of a current system.
- The rates, latency values, percentiles, and workload in the examples are illustrative values chosen for this note; they are not a database product benchmark or guarantee.
