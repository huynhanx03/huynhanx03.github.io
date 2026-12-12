---
title: "Design an Index Around a Query"
category: "Database"
description: "Trace a query through composite keys, pages, and row lookups; choose indexes for filtering, ordering, and joins, then measure read and write costs."
updated: 2026-11-06
translationKey: "database/index-design-and-query-performance"
---

Imagine a store with hundreds of thousands of orders. Each time an employee opens the admin page, they need the 30 most recent paid orders for one customer. If the database must read every order, test each row, and sort the matches, the page can be slow even though it displays only 30 rows. An index can let the database jump to a much smaller region and read that region in the order the query needs.

An index is an additional data structure, not a free “make it faster” switch. It occupies space, must be updated as data changes, and helps only when its ordering matches how the query searches for and returns data. So begin with a real query, picture the pages it must touch, and verify the design against the workload.

## Start with the query people actually run

Before creating an index, write down the query, how often it runs, the number of rows it is expected to return, its requested order, and the columns it needs:

~~~sql
SELECT order_id, created_at, total
FROM orders
WHERE customer_id = 12
  AND status = 'paid'
ORDER BY created_at DESC
LIMIT 30;
~~~

The database needs to do four things: find orders for customer 12, keep paid orders, put the newest first, and stop after 30 results. If we look only at the WHERE columns, we might create an index that finds rows but still sorts thousands of them. If we look only at ORDER BY, we might read in the right order but skip orders for other customers or with a different status.

Look at the whole workload too: how often this query runs, whether other queries share an index prefix, how large the data is, whether some values are unusually common, and how many orders the system writes per second. An index that helps a rare query can slow down a more important write path. The optimizer can also choose a table scan when it estimates that to be cheaper; CREATE INDEX adds an option but does not force every query to use it.

## From row counts to the pages a query touches

Let **N** be the total number of rows and **M** the number that match a predicate. In this note, **match fraction** means M/N: a smaller fraction narrows the table more. **Number of distinct values** (NDV, sometimes called cardinality) is a different statistic. A column with many distinct values can often filter well, but the actual distribution still matters. If most orders have status = 'paid', that condition does not narrow the table much even though status has several possible values.

An index on a Boolean column often helps little when its two values occur at similar rates. It can still help if the workload mostly searches for one rare value. PostgreSQL also supports a **partial index**, which contains only rows that satisfy a predicate, such as orders that have not been processed. This can make the index smaller and avoid maintaining entries for rows outside the predicate, but the query must express a condition the planner recognizes as matching the index predicate. The benefit can change as the distribution changes, and engines differ in whether and how they support this index type.

The number of matching rows does not tell us how many pages the database must read. A thousand rows stored near one another might occupy only a few pages; a thousand scattered rows might force the database to touch hundreds of pages. If an index stores only keys and a way to locate rows, the engine may also need to fetch each row from the main data structure. Keep these operations distinct:

- **Index scan**: navigate the index to a key or a range of keys.
- **Row lookup**: use index information to fetch columns that are missing from the index.
- **Index-only access**: answer a query from the index without fetching full rows, when the engine and data state permit it.

Predicates must also match the way an index stores its keys. A direct comparison with a column may form a B-tree range, while wrapping the column in a function or changing its type may make an existing index unsuitable. A leading wildcard, as in LIKE '%phone', also gives a B-tree no fixed prefix from which to start searching. Depending on the engine and search semantics, an expression, trigram, or full-text index may fit better. Do not rewrite a query just to “look index-friendly”; preserve its meaning and check the plan.

## A composite index is an ordered list of tuples

A B-tree index on several columns sorts each key as a tuple. With an index on **(customer_id, status, created_at DESC)**, comparison first uses customer, then status for that customer, then timestamp in descending order within the same customer/status pair:

| customer_id | status | created_at |
| ---: | --- | --- |
| 12 | cancelled | 2026-10-20 |
| 12 | paid | 2026-10-18 |
| 12 | paid | 2026-10-17 |
| 12 | pending | 2026-10-21 |
| 13 | paid | 2026-10-22 |

Because keys with the same customer and status are adjacent, two equality conditions define one contiguous region. The database can seek to that region and scan its timestamps in order. That is why one multicolumn index can support both filtering and sorting; three separate indexes on customer_id, status, and created_at do not automatically create the same order.

A secondary index can also have many rows with the same key, such as thousands of orders with status = paid. A storage engine can keep several row IDs under one key value or make each entry distinct by appending a row identifier. The representation depends on the engine; the key point is that finding one key may mean processing many matching rows, not one row.

Some engines can also combine results from several single-column indexes, such as PostgreSQL bitmap scans or MySQL Index Merge. This can help when a workload sometimes filters by each column alone and sometimes by several columns; however, the engine must scan and combine result sets, index order may be lost, and another sort may be needed. A composite index can avoid that merge for a frequent combined query, but it does not replace indexes for every other prefix. Compare plans across the query family before choosing.

For key order **(a, b, c)**, leftmost prefixes are **(a)**, **(a, b)**, and **(a, b, c)**. A query that filters only on **b** usually cannot navigate directly to the right B-tree region under the conventional prefix rule, because b values are divided among different a values. Some engines have optimizations such as skip scan and can use a later column in suitable cases; that depends on version, statistics, and cost, so do not assume it will always happen. PostgreSQL 18 documents the conditions for multicolumn B-tree scans and skip scan; MySQL 8.4 documents leftmost-prefix use.

Equality conditions on leading columns commonly narrow the key range. A range condition on the next column, such as created_at >= ..., then identifies a contiguous interval within that region. A later column may still help filter entries in the index or reduce row lookups, but it does not always narrow the beginning and end of the interval being scanned. The details depend on the engine and access method.

There is no universal rule that “the column with the most distinct values must come first.” If a query tests customer and status for equality, either order might locate a suitable region; the better order also depends on which prefixes other queries need, skew in the data, and required output order. Choose an order for the important query family, not by taking one cardinality figure out of context.

A different idea is a **string prefix index**: index only the first few characters of a long string, such as email(12) in MySQL. This makes the index smaller, but many strings can share that prefix. MySQL can use the prefix to discard some rows; it may need to fetch the remaining rows to compare the full value. A short prefix makes the index smaller but filters less; a long prefix approaches the selectivity of the full string while saving less space. Compare the number of distinct full strings with candidate prefix lengths, and inspect the most common prefixes too: an average can hide skewed groups such as “San” or “New.” A prefix index does not contain the full string, so the engine may need to fetch a row to compare the full value; it also cannot provide exact ordering by that full string. Do not confuse this technique with the leftmost prefix of a multicolumn index.

## Let the index support filtering, order, and LIMIT

For the opening query, a reasonable candidate is:

~~~sql
CREATE INDEX orders_customer_status_created
ON orders (customer_id, status, created_at DESC);
~~~

The database can seek to the prefix **(12, 'paid')**, then scan the newest timestamps first. Since the query needs only the first 30 rows, the engine may stop as soon as it finds them instead of reading and sorting all 1,000 paid orders. This is especially valuable for **ORDER BY ... LIMIT**. If an index helps filter but does not match the requested order, the database may still need to examine all matching rows and choose the first 30; a top-N algorithm can keep only a small set of candidates rather than sort every match.

Column order changes the work. An index on **(customer_id, created_at, status)** can enter this customer’s orders, but once created_at defines a range/order, status values are interleaved across timestamps; status no longer defines a separate region before the date. An index on **(created_at, customer_id, status)** can start at the newest date across the whole system, but must skip orders for other customers and statuses. When matches are rare, it may read many entries before finding 30 rows.

A B-tree can be scanned forward or backward to provide compatible orderings. If a query requests mixed directions, such as **priority DESC, created_at ASC**, the index must have the corresponding direction pattern to avoid the sort entirely. Expressions in ORDER BY, collation, NULLS FIRST/LAST, skipped columns, and join order can also prevent an index from providing the final order. Exact rules differ by engine; inspect the execution plan.

If several orders have the same timestamp, their order relative to one another is unspecified. A query may return those rows in a different order after the plan or data changes. For stable pagination, add a unique tie-breaker such as **order_id** after created_at in ORDER BY, and check whether the index supports that complete ordering.

Indexes also interact with joins. When a plan chooses one table as the outer side of a nested-loop join, an index on the join key of the inner side can help find each matching row. If a large part of both tables must be joined, a hash join or merge join can be cheaper than many index lookups. The optimizer chooses both join order and access path; an index on a join key does not guarantee the plan will use it or preserve the index's output order.

An index can help deep pagination, but an offset of 100,000 still has to pass roughly 100,000 entries before returning 10 rows. The **LIMIT 100000, 10** syntax below is MySQL's; PostgreSQL writes the equivalent as **LIMIT 10 OFFSET 100000**. If rows are wide, a *deferred join* can first read primary keys and ordering values through a covering index, then fetch full rows only for the final 10 results. For example:

~~~sql
SELECT o.order_id, o.created_at, o.total
FROM orders AS o
JOIN (
  SELECT order_id, created_at
  FROM orders
  WHERE customer_id = 12 AND status = 'paid'
  ORDER BY created_at DESC
  LIMIT 100000, 10
) AS page USING (order_id)
ORDER BY page.created_at DESC;
~~~

This may avoid fetching every column for the 100,000 rows that will be discarded, but it does not remove the cost of stepping past the offset. Its benefit depends on the index, engine, and plan.

## Count pages to compare two access paths

Use this teaching model to see the difference; it is not a measurement of any specific engine. Suppose the table has **100,000 orders**, with an average of **100 rows per page**, or about **1,000 data pages**; the B-tree has three levels (root, internal, leaf) and one index leaf page holds about 200 entries. Assume 10% of orders belong to customer 12, and 10% of those are paid. The query needs the 30 newest. That 1% match fraction is only an illustrative assumption, not a promise about real data.

| Access path | Main work | Estimated pages in this model |
| --- | --- | ---: |
| **(customer_id, status, created_at DESC)** | Seek to the customer/status range, read 30 adjacent entries, then fetch missing columns | 3 pages along the B-tree path + up to about 30 scattered heap/data leaf pages: roughly 33 distinct pages for a PostgreSQL-like heap lookup |
| **(created_at DESC, customer_id, status)** | Scan from the newest date across the system, skipping nonmatching rows until 30 are found | At a 1% match fraction, examine about 3,000 entries; at 200 entries/page that is 15 index leaf pages, 2 upper-level pages and up to 30 heap/data pages: roughly 47 distinct pages for a PostgreSQL-like heap lookup |
| **Table scan, then select/sort** | Read rows to test customer/status, keep 1,000 matches, then select the first 30 | About 1,000 table pages plus processing/sorting; a top-N sort may keep less than all results in memory |

The 33 and 47 figures count distinct pages in this model, not disk reads. They describe a PostgreSQL-like secondary-index-to-heap lookup and count each upper page on the scanned B-tree path once. In this three-level toy model, an InnoDB secondary-index lookup also traverses the clustered-index tree; its two reusable upper pages would add about two distinct pages to either estimate, before counting the data leaves. Caching can make many page touches incur no physical I/O. If the index covers all requested columns, the first path can avoid most row lookups. If the query returns many rows, a sequential table scan may be cheaper than many random lookups. The point is to compare the shape of the work; the actual plan and measurements decide.

## Where the row lives: clustered, secondary, and covering indexes

Indexes differ not only in their keys but also in where table rows live and how the engine finds other columns.

- **InnoDB** stores row data in the leaves of its clustered index, usually ordered by the primary key. A secondary index stores its indexed key and the primary key used to find the row. A long primary key therefore makes every secondary index wider; changing the primary key can also move rows. Without an explicit primary key, InnoDB uses the first suitable UNIQUE index whose columns are all NOT NULL; if there is no such index, it creates a hidden clustered index.
- **PostgreSQL** keeps the heap separate from its B-tree indexes. A B-tree entry points to a heap tuple; a PostgreSQL B-tree does not automatically reorder the heap by index order. An index scan can therefore read the index sequentially while visiting scattered heap pages.

In a general heap model, if the new representation still fits and the engine's version rules allow reuse, a row may stay at its current location. If it grows beyond the available space, the engine may move it; an index that points directly to its physical location must then be updated, or the old location may retain a forwarding pointer. With MVCC, an `UPDATE` may create a new tuple version instead of overwriting the old tuple, so the old and new sizes alone do not determine the update path. Storage and indexes must coordinate when a row moves, and the details depend on the engine. PostgreSQL also has HOT updates in some cases, so read the rules for the specific engine rather than applying the general heap model to every update.

A **covering index** stores additional columns that a frequent query returns. PostgreSQL supports **INCLUDE** for payload columns that do not become part of the search key. InnoDB secondary indexes carry the primary key implicitly; other columns must be present in the index if a query is to be answered from it.

An index-only scan helps only when the index contains all required values and the engine can confirm that the row is visible to the current snapshot. In PostgreSQL, the visibility map identifies heap pages whose tuples can skip per-row visibility checks; a recently modified page may still require a heap visit. So a plan saying **Index Only Scan** does not guarantee zero heap fetches. In MySQL/InnoDB, inspect the access type and required columns instead of guessing from the index name.

Adding columns to an index deliberately duplicates data. A wider index fits fewer entries per page, takes more cache, and can make inserts, updates, and deletes more expensive. A wide payload can even exceed an index tuple size limit in PostgreSQL. Add covering columns only for frequent queries, and measure whether fewer row lookups justify the extra storage and write cost.

## Every index speeds up some reads and charges every write

An insert adds entries to relevant indexes; a delete marks or removes them; an update may need to change indexes whose values changed. Extra indexes also increase storage and can push other hot pages out of cache. In InnoDB, the primary key also determines where a row lives: a sequential key tends to send inserts to the end of the B-tree, but High Performance MySQL notes that this end can become a hot spot under concurrent writes. A random key spreads insert locations and can increase page splits. These are workload tradeoffs to measure, not a reason to always choose one key pattern.

If thousands of transactions write continuously, an index that saves a few milliseconds for one query can lower system-wide throughput.

An index can also affect locks. For locking reads, UPDATE, or DELETE in InnoDB, the index range the engine scans determines which records and gaps may be locked; in some cases, a row filtered out after the scan may already have been locked. A suitable index can narrow the scan, but does not guarantee that only rows in the final result are locked. Exact locks depend on the query, index, isolation level, and version; check actual lock behavior when a query holds locks for a long time.

Two indexes with the same columns, order, and type are duplicates. An index on **(a, b)** may already serve queries on prefix **(a)**, but a separate **(a)** index can still be smaller and faster on a large table or for frequent queries on a. An index on **(b, a)** is not the same structure as **(a, b)**. Before dropping an index, check constraints, foreign keys, seasonal queries, and usage statistics over a long enough window; an index rarely used by SELECT may still enforce uniqueness.

The optimizer uses statistics to estimate row counts and choose a plan. Skewed values, correlations between columns, or stale statistics can make its estimates wrong. When in doubt, refresh statistics in the engine-specific way and compare estimated with actual rows. PostgreSQL recommends ANALYZE and data that resembles the real workload; MySQL has ANALYZE TABLE and sampled InnoDB statistics. Do not design production indexes from a tiny, evenly distributed test dataset.

Refreshing statistics and rebuilding physical structures are different jobs. ANALYZE helps the optimizer estimate; it does not rebuild a B-tree or reclaim empty space. Nor should “rebuild on a schedule” be treated as a universal cure for every index. MySQL 8.4 documents OPTIMIZE TABLE for some cases after substantial data changes; for InnoDB, this rebuilds the table and indexes and can consume I/O, temporary space, and time. PostgreSQL 18 describes REINDEX for specific cases such as a damaged index or bloat with many empty pages; ordinary REINDEX can block writes, while CONCURRENTLY reduces that blocking at the cost of more work and resource use. Measure the problem, check the engine-specific guidance, and account for operational costs before choosing maintenance.

A verification pass can look like this:

1. Record the query, its frequency, p95/p99 latency, returned rows, and current write rate.
2. Propose the smallest index whose prefix, range, and ordering explain how it should help.
3. Inspect the plan and actual row counts using data with realistic size, skew, and cache state; check for remaining sorts, temporary spills, or many row lookups.
4. Compare the whole query mix: read latency/throughput, write throughput, CPU, page/buffer reads, index size, and lock waits.
5. Keep the index only if the workload benefit is meaningful; monitor it after deployment and review it when queries or data distribution change.

PostgreSQL provides **EXPLAIN** and **EXPLAIN (ANALYZE, BUFFERS)** to inspect a plan and runtime measurements; **EXPLAIN ANALYZE executes the statement**. MySQL 8.4 also provides **EXPLAIN ANALYZE**, which executes the statement while reporting runtime information. A plan is evidence of what the engine chose under current conditions, not proof that the index is best for every parameter value or version.

## Measure the workload before drawing a conclusion

A benchmark is useful only when it answers a specific question. For example: “The new index reduces p95 latency for historical queries without reducing write throughput by more than 5% under 400 concurrent connections running queries.” The question names both the improvement and the side effect that is acceptable; a single QPS number cannot answer both.

The performance of a request is often described by its **response time**: the time from when the work begins until it finishes. Throughput is the amount of work completed in a period; CPU, I/O, memory, and lock waits are clues that help explain why the work took that long. High CPU does not itself prove the system is slow: a new version may use more CPU while finishing queries faster. Conversely, a higher average QPS does not guarantee that the slowest requests stay within their target.

Track a latency distribution. If p95 is 300 ms, about 95 of 100 requests finish in 300 ms or less, and the rest take longer. p99 shows a narrower but usually much slower tail. An average can hide rare but harmful lock, queue, or I/O delays. Compare p50/p95/p99 with throughput, errors, CPU, reads/writes, lock waits, memory, temporary spills, and index size.

A fair comparison keeps data size, distribution skew, data age, concurrency, hardware, version, and configuration comparable. State whether you are measuring a **warm cache** or a **cold cache**. Run long enough to move beyond warm-up and repeat the measurement; a time-series chart can reveal a performance drop that an average conceals. External work, such as a scheduled batch, can distort the result too.

The workload should resemble what the system actually does: a mix of reads and writes, different parameter values, and important rare jobs that run daily or weekly. A loop that repeats one query with one value can warm the cache and miss many production interactions. You can record or simulate a representative interval, but evenly distributed synthetic data and a simple query mix cannot reproduce every real relationship.

A microbenchmark isolates one operation, so it can compare two techniques at one layer; it does not fully predict an application. An end-to-end benchmark includes clients, connection pools, networks, databases, and storage. It is closer to request experience but harder to diagnose without profiling. Choose the measurement for the question, change one main thing at a time, and save the plan, data, configuration, version, and result so you can repeat it.

## Profile to find where time goes

Once you know what is slow, find where the time is spent. A profile that groups similar tasks and sorts them by total time can point to the queries worth examining first. But a profile is a summary: a query that runs often can rank first even when every call is quick, while a rare but extremely slow query may contribute little total time and still hurt the user experience. Totals and averages do not replace histograms or percentiles.

Two questions are different: is a query **working** and consuming CPU/I/O, or is it **waiting** for a lock, disk, connection, or shared resource? Query-level summaries help find statement patterns that consume much total time; a plan from one run helps trace scans, joins, sorts, estimated rows, and actual rows. If CPU is low while response time is high, a CPU profile alone may miss the wait.

PostgreSQL can group statistics for similar statements with **pg_stat_statements** when the module is enabled. MySQL 8.4 provides digest summaries in Performance Schema and a slow query log to find query patterns or notable runs. Database-side timing is not automatically the same as the user's full wait. For example, the slow log separates Query_time and Lock_time, but MySQL documents that the initial lock-acquisition time is not included in the execution time recorded there. Combine database measurements with request timing from the application.

A single slow query is different from an incident affecting the whole server. If one query is consistently slow while the rest of the system is healthy, focus on its SQL, parameters, plan, and actual rows. If many queries slow down in bursts, also inspect connection saturation, lock waits, buffer misses, checkpoints/flushes, redo/WAL pressure, disk latency, and CPU. A counter accumulated since server startup does not explain what happened in the last minute; measure its change over an interval and compare it with a baseline.

When a slowdown is intermittent, capture facts from around the same time: the query and parameters, plan, actual row counts, transaction state, lock/wait events, and machine resources. A reliable signal that identifies the incident can trigger more detailed collection instead of recording everything at a high cost all the time. Measurement tools also add overhead; sampling reduces the cost but can miss short events. High Performance MySQL uses strace as an example for inspecting system calls and I/O on Linux. It is a specialized tool that can slow a process significantly while attached, so use it only with a specific hypothesis and a controlled impact.

The database is not always the bottleneck. Too many round trips, fetching too many columns or rows in the application, a queue in the connection pool, or expensive JSON serialization can all lengthen a request while query time stays low. Measure each layer to learn whether the time is in the client, application, network, or database before adding an index.

## Preserve results and transaction semantics

A faster replacement query is not necessarily equivalent to the old one. Splitting a JOIN into several queries can reuse cached objects or reduce intermediate rows, but it also adds round trips and moves join logic into the application. If the queries run in different transactions or snapshots, they may observe different versions of the data; the exact behavior depends on the isolation level and transaction boundaries.

A cache avoids repeated reads but raises questions about invalidation and how stale the reader may be allowed to see. A summary table exchanges computation on each read for update work on writes. A materialized view can speed up analytical queries, but its contents are only as fresh as its refresh schedule. Each technique trades one cost for another; the choice must fit freshness requirements and the recovery path if an update is delayed.

Before shipping an optimization, compare results and transaction semantics as well as latency. Monitor a new index after deployment, measure its effect on writes, and prepare a rollback path if the workload gets worse. A hint or global server-variable change can affect other queries; a narrower change that can be measured is often easier to explain.

## Check your understanding

**Why does (customer_id, status, created_at) fit the sample query?** The first two columns use equality conditions and form a contiguous key range; created_at orders the orders within that range so the database can read the newest 30 and stop.

**If status has the highest selectivity, should it always come first?** No. Consider which index prefixes queries need, whether predicates are equalities or ranges, the requested order, and the real value distribution. An index that supports one query may make another query unable to use its prefix.

**If an index covers all the columns, is the table definitely skipped?** No. PostgreSQL needs visibility information for the snapshot; a page that is not all-visible may still require a heap visit. The optimizer may also find another path cheaper.

**Why can a leftmost prefix find a customer but not status by itself?** Rows are grouped by customer first, so customer 12's status entries are not adjacent to that status across all other customers. Some skip-scan optimizations can handle certain cases, but the version and plan must confirm it.

**When can a full table scan be faster than an index?** When a query needs many rows or index lookups scatter across most pages, a sequential scan may be cheaper than random jumps and a following sort.

**Why might a benchmark be faster on its second run?** The cache, warmed pages, plan cache, or already-loaded data may have changed. State whether you are measuring warm or cold behavior.

**Why measure p95/p99 when the average is good?** An average can hide requests delayed by locks, I/O, queues, or spills; tail latency affects request deadlines and user experience.

Sources: Arnaud Lauret, *Designing Web APIs*, Chapter 6, “Database Indexes,” physical PDF pp.100–101 (printed pp.86–87): indexes help locate matching rows without comparing every row; the example looks up users by email; extra indexes cost storage and write work; common `WHERE`, `ORDER BY`, and `GROUP BY` columns are candidates. This is an introduction; composite-index rules and optimizer behavior are developed from the specialist Database sources below. *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, “Multicolumn and Secondary Indexes” and “Storing Values Within the Index”; *High Performance MySQL*, 3rd edition, Chapter 2, “Benchmarking MySQL”; Chapter 3, “Profiling Server Performance”; Chapter 5, “Indexing for High Performance” and “Index and Table Maintenance”; and Chapter 6, “Query Performance Optimization”. For current engine behavior, see [PostgreSQL 18: Multicolumn Indexes](https://www.postgresql.org/docs/18/indexes-multicolumn.html), [Indexes and ORDER BY](https://www.postgresql.org/docs/18/indexes-ordering.html), [Combining Multiple Indexes](https://www.postgresql.org/docs/18/indexes-bitmap-scans.html), [Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html), [Index-Only Scans and Covering Indexes](https://www.postgresql.org/docs/18/indexes-index-only-scans.html), [Examining Index Usage](https://www.postgresql.org/docs/18/indexes-examine.html), [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html), [pg_stat_statements](https://www.postgresql.org/docs/18/pgstatstatements.html), [REINDEX](https://www.postgresql.org/docs/18/sql-reindex.html), and [MySQL 8.4: Multiple-Column Indexes](https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html), [ORDER BY Optimization](https://dev.mysql.com/doc/refman/8.4/en/order-by-optimization.html), [Clustered and Secondary Indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html), [Column Indexes](https://dev.mysql.com/doc/refman/8.4/en/column-indexes.html), [Performance Schema Statement Digests](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-statement-digests.html), [Slow Query Log](https://dev.mysql.com/doc/refman/8.4/en/slow-query-log.html), [EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [OPTIMIZE TABLE](https://dev.mysql.com/doc/refman/8.4/en/optimize-table.html), [Locks Set by Different SQL Statements in InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html), and [Verifying Index Usage](https://dev.mysql.com/doc/refman/8.4/en/verifying-index-usage.html).
