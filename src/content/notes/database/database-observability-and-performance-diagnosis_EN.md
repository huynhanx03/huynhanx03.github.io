---
title: "A Slow Database: Diagnose from Evidence"
category: "Database"
tags: ["database", "observability", "performance", "diagnostics"]
description: "Trace p99, throughput, and errors to queries, locks, caches, or I/O; design measurements and representative benchmarks before changing configuration."
updated: 2026-10-27
translationKey: "database/database-observability-and-performance-diagnosis"
---

When a user says “the database is slow,” we still do not know which part is slow. The application might be queuing requests in its connection pool, a transaction might be holding a lock, a query might be reading data that no longer fits in memory, or the database might be running a poor query plan. These causes can look identical in the interface, yet they require different fixes.

Performance diagnosis therefore begins with measurable questions: **who is waiting, where are they waiting, during which interval, and what changed compared with normal operation?** We will move from the measurements users feel, through the layers of a request, to evidence in the database and operating system. Two parallel examples show why a rising p99 with low CPU can mean either lock wait or I/O wait.

## Start with the time the user spends waiting

**Response time** is the interval from when a request begins to when it completes at the point being measured. When measured in the application, it may include queueing, acquiring a connection, network travel, database execution or waiting, returning results, and further application work. The time recorded for a SQL statement inside the database is only one part of that journey.

**Latency** describes the time for an operation; **throughput** describes how much work the system completes in an interval, such as requests or transactions per second. As load approaches processing capacity, queues tend to grow: additional requests may increase waiting time instead of completed work. If timeouts trigger client retries, the new attempts add load and can intensify the incident.

A single average is not enough. The p50 median describes a request in the middle of the distribution; p95 and p99 show the tail that users encounter in the slowest cases. The maximum is often dominated by a rare event and can vary sharply from one measurement window to another. A service can have a stable p50 while p99 rises from 100 ms to 2 seconds, making the system feel nearly stuck to some users.

| Measurement | What it helps answer | What it does not prove by itself |
| --- | --- | --- |
| Request p50, p95, p99 | How long do users wait, and how is the tail changing? | That the database caused the delay |
| Completed throughput | How much work finished in the same interval? | Offered load or the amount queued |
| Timeouts, errors, retries | Which requests failed or were attempted again? | That every retry was caused by the database |
| SQL statement time | How long did the database record a statement taking? | Time spent in the application queue, pool, or network |
| CPU, I/O, locks, and queues | Which resource is busy or making sessions wait? | That one metric is the root cause |

Percentiles must be calculated from the distribution of requests in the same scope and interval. Do not average the p99 values of several machines and call the result the cluster p99; that can erase a group of very slow requests. Merge histograms or use a percentile aggregation method supported by the measurement system.

## Split a request into observable segments

If a request takes 1.8 seconds, we need to know where that time went. We can break its path into the application queue, connection-pool wait, network request, database processing or waiting, result transfer, and further application work. Tracing or logs with a request ID can connect these segments; clocks and timestamps across services must be synchronized well enough for comparison.

Do not equate **connected** with **working**. Many connections may be idle in a pool; conversely, a few connections running expensive queries can saturate a system. Measure time waiting to borrow a connection, the number of running sessions, sessions waiting, and long-lived transactions. Raising the connection limit only widens the entrance: if the database is already busy, more concurrent work can increase queueing, lock contention, context switching, and memory use.

Counters are often cumulative totals since startup or reset. To learn the read, write, or error rate over one minute, take the difference between two timestamped samples, check for resets, and compare consistent units. A time-series plot often reveals an incident, checkpoint, or cache miss more clearly than a total aggregated across the whole day.

### From query to machine resources

Each layer answers a different question. We can put measurements on one timeline instead of inspecting separate dashboards in isolation.

| Layer | Useful evidence | Question to ask |
| --- | --- | --- |
| Application | request p50/p95/p99, traces, timeouts, retries | Did latency begin before or after the database call? |
| Connection pool | connection-borrow wait, borrowed count, queue | Are requests waiting to enter the database even though the server has not received their query? |
| Statement | normalized query group, calls, total and mean time, rows, plan | Is a particular query family consuming much time or changing suddenly? |
| Locks and waits | waiting session, wait type, blocker, transaction start | Is time spent waiting on a lock, I/O, or an internal resource? |
| CPU and memory | user/system CPU, run queue, swap, reclaim, memory pressure | Is the machine computing, short of memory, or losing resources to the operating system? |
| Cache and I/O | buffer hits/reads, page reads, device throughput, queue, latency | Does the working set still fit in cache, and can storage keep up? |
| Connections | active/idle, transaction age, connection churn | Is too much work running concurrently, or is a transaction holding resources? |

Normalized query groups (*digests* or query IDs) are useful for finding statement types that consume time across the system. Their data is usually aggregated; it does not directly show the p99 of a particular request, and two parameter values may have different selectivity or plans. Use the group to find candidates, then inspect relevant executions, representative values, and plans.

An estimated plan tells us what the optimizer expects to do. A runtime plan helps compare those estimates with actual rows and execution time. However, **EXPLAIN ANALYZE** really runs the statement; timing each step also adds overhead. For a write statement, side effects can occur as they would during normal execution. PostgreSQL lets some write experiments run inside a transaction and then be rolled back, but this still consumes resources and does not model every production effect. MySQL and PostgreSQL differ in which statements their ANALYZE option supports; check the documentation for the exact version before running it. Use plans with representative data and parameters in an environment with appropriate risk.

## Low CPU does not rule out a database bottleneck

Suppose p99 rises while CPU is only 25%. Low CPU tells us that the cores are not continuously busy computing; it does not tell us what sessions are waiting for. A session waiting for a row lock or disk I/O may use almost no CPU during that wait.

| When p99 rises | Concurrent signal | Hypothesis to check |
| --- | --- | --- |
| Low CPU, many sessions waiting on locks | A transaction holds a lock for a long time; lock waits or blocked sessions increase; I/O changes little | A transaction or write is holding a lock while other queries queue behind it |
| Low CPU, many sessions waiting on I/O | Page/physical reads and device latency rise; I/O waits increase; no corresponding blocker | The working set is being read from storage more often, or storage is slow or busy |
| High CPU, one query family consumes much of the time | One digest has high total time/rows examined; actual rows differ greatly from estimates | The plan, selectivity, statistics, or query shape needs investigation |
| Pool queue grows while database is quiet | Requests wait for a connection without a matching increase in running queries | The pool is small, connections are held outside queries, or the application is blocked |

This table proposes hypotheses; it is not an automatic diagnosis. For example, “low CPU and busy disks” does not prove the database process is generating the I/O. Correlate database read/write measurements with device or process measurements in the same interval, and rule out a backup, log shipper, or other task.

### Example 1: p99 rises because a transaction holds a lock

Suppose request p99 was 120 ms before an incident. During the incident, p50 remains around 40 ms but p99 reaches 1.6 seconds; completed throughput barely changes, database CPU is around 25%, and many sessions are waiting on the same row lock. A transaction opened minutes earlier is holding that row.

The measurements suggest that some requests continue normally while requests touching the locked row queue. More CPU or a larger buffer pool will not release the lock. We need to inspect the blocker, transaction age, the SQL holding the lock, and why that transaction has not committed or rolled back. If the pattern is intermittent, sample waits and transaction states while p99 is high; a snapshot taken after the incident may no longer show the blocker.

PostgreSQL can expose wait events in **pg_stat_activity** and blocking relationships through **pg_blocking_pids()**; **pg_locks** adds lock information. MySQL can be inspected through wait and lock instrumentation in Performance Schema. The engine-specific steps differ, but the question is the same: which session is waiting, which session is blocking it, and which transaction is holding a resource longer than expected?

### Example 2: p99 rises because reads must reach storage

A different situation has a similar p99 but no clear blocker. At the same time, queries report more page reads, I/O waits rise, and the device develops a queue or higher latency. If the frequently used page set—the **working set**—is larger than available cache, or the workload shifts toward less common keys, the database must fetch more pages from storage. CPU may stay low because sessions spend time waiting for the device to return data.

We need to compare database read counts with device I/O latency and queue, observe cache misses in the same interval, and identify which query or plan is causing the access. A global buffer hit ratio can hide page misses from a rare but very slow query behind repeated hits on hot data. Conversely, a database read can be served from the operating system filesystem cache; a “read” at the database layer is not always a physical disk read. Compare layers before concluding.

With skewed data or workload, averages can also mislead. A hot key may cause contention even when most keys are idle; a batch scan may evict pages used by interactive work even when the average dataset appears to fit in RAM. Ask which distribution changed: row count, selectivity, hot keys, working set, index size, dirty writes, or query mix. Changing cache size without knowing what data is being evicted or how much RAM remains only replaces one assumption with another risk.

## One query or a shared system limit?

These problems are related rather than perfectly separate. An expensive query can saturate CPU or I/O and make many other queries slow. Still, identifying the scope helps choose the next measurement:

- If only one endpoint or query family is slow while others remain stable, follow its query ID/digest, plan, estimated versus actual rows, parameter values, and recent data changes.
- If several query types show rising p95/p99 while throughput falls or errors rise as a shared resource saturates, look for locks, queues, I/O, memory, the connection pool, or a workload-wide change.
- If one query slows only for rare or very common parameter values, compare distributions and plans for those value classes; an average plan does not represent every value.
- If application or pool time grows while database statement time stays stable, investigate the request path, pool, network, and client before changing indexes.

For example, an **orders** query filtering by customer and date may start reading many more rows as data grows; that may be a plan or index issue. But if every request slows while a full-table report runs, the report is creating shared load. We may need to improve the query, limit batch concurrency, or do both. Evidence should show exactly which change restores throughput and latency percentiles.

## A repeatable investigation process

A useful measurement is tied to a time, scope, and question. Use a process like this:

1. **Define the symptom.** Record the affected endpoint or action, interval, p50/p95/p99, throughput, timeouts, and error rate. State whether the numbers come from the client, application, or database.
2. **Establish scope.** Compare different endpoints and query families. Ask whether one query is slow, one pool is full, or several workloads are affected.
3. **Build a baseline in the same scope.** Compare with a normal period under a similar workload. Align p99, throughput, active/waiting sessions, CPU, memory, cache, storage, and deploy/backup/batch events on one timeline.
4. **Write competing hypotheses.** For example, lock wait and physical I/O can both explain high p99/low CPU, but they predict different wait events, blockers, and device behavior.
5. **Choose a discriminating measurement.** Sample waits/locks to test for a blocker; compare page reads with storage latency to test I/O. Collect data when a reliable trigger signals the incident, and keep a normal sample to identify what is unusual.
6. **Try one intentional change.** Record the hypothesis, load, data, cache state, configuration, interval, and expected result. Changing one meaningful factor at a time helps identify its effect; if factors cannot be isolated, record which ones changed together.
7. **Measure again and check for side effects.** Compare the same workload, percentiles, throughput, errors, and resources. A faster run that returns incorrect data, increases errors, or moves the delay to another query is not an improvement. Save the results so the next diagnosis does not start from memory.

Monitoring and profiling also have a cost. Polling too frequently, enabling unlimited history, or running a heavy report while the server is overloaded can make the problem worse. Choose the needed instrumentation, retain enough history to catch incidents, record resets or collection changes, and protect query text that may contain sensitive data.

## A benchmark is useful only when it represents real load

A benchmark answers a specific question, such as “Will this index layout improve latency for the current read/write workload?” It does not predict every future scale. An isolated component benchmark can compare storage, a query, or a server parameter; a full-stack benchmark reveals how real requests move through the application, pool, network, and database. Choose based on the hypothesis.

Unrepresentative benchmarks fail in ways that are easy to miss: a tiny table fits in cache; there is only one client; values are uniformly distributed when production has hot keys; a repeated query keeps cache warm; concurrency, think time, or writes are missing; default configuration is used; the run ends before flushing or checkpoint behavior appears; or timing is measured without checking errors and results.

Before a run, compare test and production workloads across:

- table and index size, cardinality, selectivity, skew, and hot/cold keys;
- read/write ratio, query types, and frequency of each group;
- real concurrency, pool limit, request rate, and think time;
- durability/commit settings, transaction size, connections, and network path;
- warm or cold cache, warm-up time, time to steady state, and background work.

Warm and cold cache are different conditions, not universally “right” or “wrong” benchmark modes. If the system normally serves a warm-cache workload, measure that steady state; if restart, deployment, or failover must also be supported, measure the cold-cache startup path separately. Record conditions so two unlike runs are not compared as though configuration alone caused the difference.

Increasing the number of clients does not guarantee more throughput. Once a resource is saturated, more concurrency can lengthen queues and p99 while throughput stays flat or falls. A benchmark must therefore track throughput, response-time distribution, errors, running/waiting work, and resources throughout the run; a standalone “requests per second” number does not describe the user experience.

## A worked self-check

An API’s p99 rises from 100 ms to 1.5 seconds while database CPU remains low. The dashboard shows few lock waits, but page reads and storage latency rise in the same interval.

What should we measure next? Sample the query families and buffer/page reads, align them with device queue/latency and cache state, and check for a backup, batch scan, or changed working set. If a particular query needs inspection, use a plan and actual runtime in a safe environment. Increase cache only after identifying which data should remain resident, confirming enough RAM is available without causing swap/OOM, and verifying the result with a representative benchmark.

If the same symptom instead coincides with many sessions waiting for one blocker while I/O remains normal, the evidence points toward lock contention. These paired measurements distinguish the hypotheses better than “CPU is still low, so add connections.”

## Read next

- [What workload must a database serve?](/en/notes/database/database-workloads-requirements-and-capacity/) explains workload, response time, throughput, and queueing at a foundational level.
- [From SQL statement to execution plan](/en/notes/database/query-processing-and-planning/) examines cardinality, plans, and the gap between estimates and actuals.
- [Designing indexes from query patterns](/en/notes/database/index-design-and-query-performance/) connects access patterns, indexes, and read/write cost.
- [MVCC, locks, and optimistic control](/en/notes/database/concurrency-control-mvcc-and-locks/) explains why sessions block one another.
- [PostgreSQL: locks and concurrency](/en/notes/database/postgresql-locks-and-concurrency/) and [MySQL: status counters and InnoDB monitor](/en/notes/database/mysql-status-counters-and-innodb-monitor/) show how to inspect more evidence in each engine.
- [MySQL: benchmarking and profiling](/en/notes/database/mysql-benchmarking-and-profiling/) and [MySQL: measuring and tuning performance](/en/notes/database/mysql-measuring-and-tuning-performance/) continue with MySQL-specific implementation.

**Foundational reading:** *Designing Data-Intensive Applications*, 2nd edition, Chapter 2, “Describing Performance,” “Latency and Response Time,” “Average, Median, and Percentiles,” and “Use of Response Time Metrics” (PDF pp. 61–66); *High Performance MySQL*, 3rd edition, Chapter 2, “Benchmarking MySQL” (PDF pp. 65–83), and Chapter 3, “Profiling Server Performance” (PDF pp. 99–142; printed pp. 69–112). Some command names and scenarios in the book refer to MySQL 5.x; current practice here is cross-checked against MySQL 8.4 and PostgreSQL 18 documentation.

**Current engine documentation:** [PostgreSQL 18: Monitoring Database Activity](https://www.postgresql.org/docs/18/monitoring.html), [Cumulative Statistics](https://www.postgresql.org/docs/18/monitoring-stats.html), [pg_stat_statements](https://www.postgresql.org/docs/18/pgstatstatements.html), [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html); [MySQL 8.4: Performance Schema](https://dev.mysql.com/doc/refman/8.4/en/performance-schema.html), [Statement Digests](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-statement-digests.html), [Wait Event Tables](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-wait-tables.html), [EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [Slow Query Log](https://dev.mysql.com/doc/refman/8.4/en/slow-query-log.html).

## Check your understanding

**Question:** One query family has a worse p99, while other query families are normal. Whole-machine CPU is at 30%. What would you measure before adding CPU or an index?

**A useful answer:** Compare the request trace with statement time; inspect the query group, calls, rows, and plan; compare estimated and actual rows; sample waits for the affected session during the slowdown; and check locks, I/O, pool wait, and data values that might skew the plan. Average whole-machine CPU can hide a busy core or waits on another resource. Add an index only if the evidence shows the current access path reads too much data and the workload can accept the index's maintenance cost.
