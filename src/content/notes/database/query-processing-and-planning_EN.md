---
title: "From SQL to an Execution Plan"
category: "Database"
description: "Follow a query from SQL through logical operations to a physical plan; understand cardinality, statistics, and how estimated versus actual results explain the path an engine chooses."
updated: 2026-10-27
translationKey: "database/query-processing-and-planning"
---

We write SQL to describe the result we want. The database must turn that request into concrete work: which tables to read, whether to use an index or scan sequentially, how to join two sets of rows, whether to sort, and how to return the data to the client. The same SQL statement can have several valid implementations. The optimizer chooses one using statistics and the engine's cost model; a plan is an evidence-based prediction, not a promise that the query will be fast.

## SQL describes the result; an execution plan describes how to get it

SQL is declarative: we state the conditions and result we need, and the engine decides how to produce it. For a query that returns orders belonging to customers in the North, a logical reading might be:

1. Find customers whose `region = 'North'`.
2. Join those customers to orders on `customer_id`.
3. Keep orders from the requested date onward.
4. Return the selected columns.

This is a **logical plan**: it describes relationships among operations such as scan, filter, project, join, and aggregate. It does not yet say where the data will be read from. A **physical plan** chooses how to carry out each operation, such as a sequential scan or index scan, nested-loop or hash join, or an in-memory sort versus a sort that uses temporary files.

The optimizer may push a filter closer to where data is read or change the join order when the transformation preserves SQL's result. It cannot change the query's meaning: for example, conditions on a `LEFT JOIN` and in `WHERE` can change which rows must be preserved, so not every join order is equivalent.

```mermaid
flowchart TB
    SQL["SQL statement: requested result"] --> Parse["Parse and resolve names"]
    Parse --> Rewrite["Rewrite and equivalent transformations"]
    Rewrite --> Logical["Logical plan: scan · filter · join · aggregate"]
    Logical --> Optimize["Optimizer: estimate rows and cost"]
    Optimize --> Physical["Physical plan: index scan · hash join · sort · ..."]
    Physical --> Execute["Executor reads, combines, and returns rows"]
```

The diagram shows a conceptual flow, not a contract that every database has exactly these phases or names. Some systems combine parsing, binding, rewriting, and optimization; a prepared statement may also be analyzed or planned at different times. When diagnosing a query, inspect the actual plan for the engine and version in use.

## A conceptual model from parsing to execution

**Parsing** checks statement structure and builds an internal representation. **Binding** resolves table, column, and function names, types, and access privileges. The engine may then **rewrite** a view or transform the query using equivalent rules. These phases can catch errors such as invalid syntax, unknown columns, or ambiguous references; they are not yet the step that reads every table to produce the result.

The optimizer considers logical operations and creates feasible physical alternatives. It estimates how many pages each alternative will read, how many intermediate rows it will produce, and how much CPU, memory, or I/O it may require according to that engine's model. The space of alternatives can grow rapidly with the number of tables, so engines commonly use rules and search limits to keep planning time reasonable. Therefore, “the lowest-cost plan” means the selected option under that model and search space, not an absolute optimum in the real system.

The executor runs the plan's operators. An operator may receive a row from a child, process it, and pass the next row along; some operators need to retain substantial data before they can return results. Receiving the first result row does not mean all work is finished: `ORDER BY`, some aggregates, or sending many rows over the network may still take time after the first row appears.

## Cardinality estimates are a common source of bad choices

**Cardinality** is the number of rows an operator expects to receive or emit. A condition's **selectivity** is the fraction of rows expected to satisfy it. If a table has one million rows and a filter is estimated to select 1%, the estimated cardinality after the filter is about 10,000 rows. This is an estimate and can differ from the data.

An engine may use table and index row/page counts, distinct-value counts, frequent values, histograms, `NULL` fractions, and information about data ordering. Statistics are often sampled or refreshed periodically, so they may be stale, approximate, or unable to capture correlations across columns. PostgreSQL 18 explicitly describes a common source of error: without suitable extended statistics, the planner normally treats conditions on multiple columns as independent. MySQL 8.4 has histograms for some predicate and column-data cases. The details and refresh mechanisms are product-specific.

For example, `status = 'pending'` may match only 2% of the whole table, while most recent orders are pending. If the optimizer multiplies the two selectivities as though `status` and `created_at` were independent, it may badly underestimate the number of rows satisfying both conditions. That error propagates to joins, sorts, and aggregates above the filter. A nested loop expected to make a few hundred lookups may end up repeating millions of times.

Parameter values can also change selectivity. A plan that fits `region = 'North'` may not fit a region containing only a few customers. Do not assume the plan is always the same just because the SQL text is unchanged; measure with representative inputs and data.

## Choosing how to read: a scan or an index?

A **sequential scan** reads the table's relevant pages in storage order and checks the predicate. When most of a table is needed, one sequential pass is often cheaper than following an index and jumping among many scattered pages. An **index scan** finds matching keys through an index and then reads the corresponding rows; it is often attractive when a predicate selects few rows and fetching them from the heap/table remains reasonable. An index may also avoid a sort when its key order matches the requested order, but the mere presence of an index does not force the optimizer to use it.

PostgreSQL also has **bitmap scans**: the engine can collect row locations from one or more indexes and then read heap pages in groups. This trades the work of building a bitmap for fewer scattered reads. This is a PostgreSQL example; other engines have their own operators and selection rules.

An **index-only scan** can return the required columns directly from an index when the index contains enough data. In PostgreSQL, having the columns is not always sufficient: the engine must also determine whether each row version is visible in the current snapshot. If the visibility map has not marked a page all-visible, the plan may still visit the heap. Check `Heap Fetches` in the plan instead of inferring behavior from the operator's name.

A full scan is not automatically a bad plan. If a predicate returns most rows, the table is small, data is cached, or an index would lead to too many separate pages, a sequential scan may cost less. Conversely, an index scan helps when it filters out enough data early. Look at the pages and rows the plan actually processes, not just the operator's name.

## Three join algorithms

With a **nested-loop join**, the executor visits each outer row and looks for matching rows on the inner side. When the outer input is small and the inner side has a suitable index, each iteration can be a short lookup. If the outer input is underestimated or each lookup reads many rows, the repeated work can grow quickly. Some engines also cache repeated lookups; that is an engine-specific optimization, not a required property of nested loops.

With a **hash join**, the engine builds a hash table from one input and probes it with rows from the other input using the join key. It is often useful when many rows must be read and repeated index lookups would be too expensive. If the hash data exceeds the operation's memory budget, an engine may divide the work into batches or spill to temporary storage; the signals and limits depend on the product. MySQL 8.4 supports hash joins, and its documentation describes using files when the hash operation needs more than `join_buffer_size`. This differs from *High Performance MySQL*, published in 2012, which describes MySQL 5.5 and a period before MySQL had hash joins.

With a **merge join**, both inputs are presented in the same order of the join key and scanned together. An index may provide the order; otherwise, the plan needs a sort first. Once both streams are ordered, matching key groups can be processed sequentially across large inputs. The initial sort can be costly, and groups with duplicate keys must be processed correctly so rows are neither lost nor multiplied incorrectly.

### Follow a distributed sort-merge join

Suppose we have `users(user_id, birth_year)` and `events(user_id, page, event_time)`. We want to attach a birth year to each page view. If both datasets are too large for one worker, an engine can distribute both by `user_id`, sending rows with the same key to the same worker, and sort each partition by that key:

| `users` sorted by `user_id` | `events` sorted by `user_id` |
| --- | --- |
| `(u1, 1998)` | `(u1, /home, 10)` |
| `(u2, 1980)` | `(u1, /cart, 11)` |
|  | `(u2, /home, 12)` |

The worker scans the two ordered streams together. For `u1`, it sees one user row and two events, so it emits two result pairs; for `u2`, it emits one. If a key occurs several times on both sides, the join must produce every matching pair, as SQL bag semantics require. A secondary sort can place the user row before events for the same key and order events by time; the worker then needs to keep only the current user row while processing the events one by one. This is one physical arrangement, not an order or operation that the SQL author must declare.

If the next step groups by `page`, result rows must be grouped under a different key. The engine may need another exchange so rows for the same page reach one worker. Partitioning by the right key makes the local work possible, but moving and sorting data and handling hot keys still cost resources.

No algorithm is always fastest. The choice depends on actual cardinalities, duplicate-key counts, indexes, input order, cache state, memory limits, spills, and concurrency. The optimizer selects an algorithm based on what it knows and its cost model.

## Sorts, aggregates, and parallel exchanges

`ORDER BY` may use an existing index order or require a sort operator. With `LIMIT`, some plans keep only the top-N candidates instead of sorting the entire input. PostgreSQL also has `Incremental Sort` when the input is already ordered by a prefix of the requested keys; it can return results earlier, but adds per-group overhead. These choices depend on the engine and the particular plan.

When sort input exceeds its available memory, some engines split it into sorted runs, write them to temporary files, and merge them. `GROUP BY` may use a hash aggregate or sort and group adjacent keys. A hash aggregate keeps state for each distinct group, so its memory depends heavily on the number of groups, not just the number of input rows. For example, one million page views with one URL need one count group; one million distinct URLs need close to one million group states. When the hash table does not fit, an engine may partition it into batches or spill; an external sort writes sorted runs and merges them with sequential access. Either choice can produce temporary I/O; the algorithm and spill behavior depend on the engine. For example, PostgreSQL `EXPLAIN ANALYZE` can show the sort method, memory or disk usage, hash batches, and buffer counters.

An executor can **pipeline** rows through operators without writing all intermediate results to disk. A sort, hash build, or materialization often has to retain some or all of its input before continuing. The optimizer may avoid unnecessary sorts, push filters down early, or combine consecutive steps to reduce intermediate data; the available transformations depend on the engine.

A query plan also does not need to write every intermediate output to a distributed filesystem. An engine may keep it in RAM or local disk, pipeline the next operator as data becomes available, and repartition/exchange only when a join or aggregate needs equal keys in one place. If an operator fails, the engine needs an appropriate way to recover temporary data that was not made durable; query execution does not itself make the final result durable. Where intermediates live trades off network/disk I/O, memory, locality, and recomputation after a fault.

In a parallel plan, workers process different parts of the data and then need an operator to exchange results. To avoid returning the same row multiple times, PostgreSQL 18 builds the parallel part as a partial plan: each process produces part of the output, and `Gather` or `Gather Merge` collects those parts; for aggregation, the leader may also combine partial results. A distributed database may use an exchange to send rows with the same join key to the same worker before a join or aggregate. Exchanges can divide work, but they add coordination and data-movement costs and can be affected by skew. Not every query or engine has a parallel plan.

## The same query, two distributions, two plans

Consider the same query and two indexes: `customers(region, id)` and `orders(customer_id, created_at)`. The numbers below are explanatory examples, not benchmark output or a guarantee for a particular engine.

```sql
SELECT o.id, c.name
FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
WHERE c.region = 'North'
  AND o.created_at >= DATE '2026-01-01';
```

In **distribution A**, there are 100,000 customers, but only 1,000 are in the North. In the selected date range, each of those customers has one matching order on average. A plan could filter customers first and then use the `(customer_id, created_at)` index to look up orders for each customer. About 1,000 outer rows produce about 1,000 lookups; the expected result is about 1,000 orders.

```mermaid
flowchart TB
    CA["Index scan customers: North\n~1,000 rows"] --> NLA["Nested Loop\n~1,000 result rows"]
    OA["Index range scan orders\n~1 row per lookup\n~1,000 loops"] --> NLA
    NLA --> RA["Return matching orders\n~1,000 rows"]
```

In **distribution B**, 70,000 customers are in the North; 8 million orders are in the date range, and 70% of them belong to those customers, giving about 5.6 million results. Tens of thousands of index lookups may cost more than scanning orders in the date range, building a hash from the North customers, and probing it with those orders.

```mermaid
flowchart TB
    CB["Read customers in North\n~70,000 rows"] --> HB["Build hash on customer_id"]
    HB --> HJB["Hash Join\n~5,600,000 result rows"]
    OB["Scan orders and filter by date\n~8,000,000 rows"] --> HJB
    HJB --> RB["Return matching orders\n~5,600,000 rows"]
```

Different plans do not mean the SQL changed. Ask how many rows enter each operator, how many lookups each outer row causes, whether an index provides the needed key order, whether the hash or sort fits in memory, and how large a result must be returned. The final choice still depends on the engine, version, statistics, cache, and available resources.

## Reading estimated and actual values

Ordinary `EXPLAIN` shows a plan and estimates; it does not necessarily run the query to measure actual results. In PostgreSQL 18, `EXPLAIN` shows startup cost, total cost, estimated rows, and row width. Cost uses units defined by the planner; it is not milliseconds. A parent node's cost includes the costs of its child nodes. PostgreSQL 18 `EXPLAIN ANALYZE` executes the statement and adds timing, actual rows, and loop counts. A node's `actual rows` value is shown as an average per loop; to understand the approximate total rows emitted by the node, multiply by `loops`.

MySQL 8.4 `EXPLAIN ANALYZE` also executes supported statements and displays an iterator tree in `TREE` format, with estimates, actual time, rows, and loops. Output fields do not have exactly the same conventions in PostgreSQL and MySQL, so use the documentation for the version in question. `EXPLAIN ANALYZE` can change data when it runs a write statement. Use it only with an appropriate dataset and transaction context; rollback does not undo every possible effect outside the database. Instrumentation can also add overhead.

When reading a plan, work upward from the scans:

1. Compare `estimated rows` with `actual rows` and find the first node that differs substantially. An early error often explains why a join or sort above it receives more data than expected.
2. Check `loops`: 10 rows per execution across 20,000 executions is not just 10 rows of work. Read the rows per execution together with the execution count.
3. Look for rows removed by filters, buffer counts, hash batches, sort methods, temporary files, and data reads. Names and reporting details vary by engine. PostgreSQL can report `BUFFERS`; these counters describe activity in PostgreSQL buffers and do not, by themselves, prove how many physical storage-device reads occurred.
4. Record parameters, statistics state, cache state, and workload at measurement time. A plan can be reasonable for one value and poor for another.

## A process for investigating a slow query

1. Save the SQL, parameters, database version, transaction context, and measurement method. Check how many rows and columns the user actually needs.
2. Inspect the estimated plan with `EXPLAIN`. If actual measurements are needed, consider the impact of `EXPLAIN ANALYZE` before running it, especially on DML or functions with side effects.
3. Find the first cardinality error, then check whether statistics are current and describe skew or correlations. `ANALYZE`, histograms, and statistics behavior are product-specific.
4. From the first inaccurate node, follow loops, pages/buffers, sorts, hash batches, spills, locks, and waits. Do not rely on a single cost number or total time.
5. Form one hypothesis, change one factor, and measure with representative data and concurrency. Compare latency, resource use, result correctness, and the write cost of any new index.

An optimizer may choose the cheapest plan for the statistics it has and the query can still be slow because the result is huge, the client reads slowly, the request makes many round trips, a lock blocks it, the cache differs from the benchmark, or the system is competing for CPU or I/O. A query plan is one part of diagnosis, not the whole time a user waits.

## Check your understanding

**A query reads 80% of the rows; is a full scan enough reason to add an index?** No. Compare the pages each option must read; sequentially reading a large region may be cheaper than using an index and visiting many scattered pages. Also consider returned columns, required ordering, and the write cost of maintaining the index.

**A plan expects a nested loop to look up 500 customers with one order each, but there are actually 200 orders per customer. What might be wrong?** The join cardinality estimate or key distribution may be wrong. 500 × 200 is about 100,000 matching pairs; find the first node where actual rows diverge from the estimate and check skew, statistics, and parameters.

**Why does PostgreSQL `cost=800` not mean the query took 800 ms?** Cost is a relative unit in the planner's cost model. Elapsed time also depends on cache, I/O, CPU, concurrency, output transfer, and other factors. Measure actual timings and counters on the relevant workload.

## References

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 11, PDF pp.480–481 and 492–498: aggregation working sets, external sorting/spill, dataflow operators, shuffle/join/grouping, and translating SQL into a syntax tree and physical operators. This note keeps only material relevant to query engines and databases; it does not teach batch frameworks.
- *High Performance MySQL*, 3rd edition, Chapter 6, PDF pp.240–259, 264–268: query lifecycle, parsing/preprocessing, statistics, join order, plans, sorting, and optimizer limitations described for older versions.
- [PostgreSQL 18: Using EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html), [statistics used by the planner](https://www.postgresql.org/docs/18/planner-stats.html), [parallel plans](https://www.postgresql.org/docs/18/parallel-plans.html), [index-only scans](https://www.postgresql.org/docs/18/indexes-index-only-scans.html).
- [MySQL 8.4: EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [optimizer statistics](https://dev.mysql.com/doc/refman/8.4/en/optimizer-statistics.html), [hash joins](https://dev.mysql.com/doc/refman/8.4/en/hash-joins.html).
