---
title: "How Does a Database Keep Derived Data Correct?"
category: "Database"
tags: ["database", "materialized-views", "incremental-maintenance", "aggregates"]
description: "Follow each order to see how a database maintains an aggregate view, why deletes are harder than inserts, and when to refresh or rebuild from source data."
updated: 2026-10-27
translationKey: "database/materialized-views-and-incremental-maintenance"
---

A reporting page often needs daily revenue totals. If millions of orders remain in the source table, the database can calculate the totals whenever someone opens the page. That starts from current data, but repeats the same work. We can store the result to make reads faster; in return, every order change must be reflected correctly in the stored result.

This note follows one daily-sales aggregate as orders are inserted, changed, canceled, or deleted. The goal is not only to make new numbers appear quickly. We need to know which source data produced a result, through which change position it is current, and how to detect a lost or duplicated update.

## Three things that can look like a query result

Assume an `orders` table has one row per order. We want to answer: “How many orders were paid each day, and what was their total value?” Three structures are often loosely called a “view,” but they store and update information differently.

| Structure | What it keeps | When read | When source data changes |
| --- | --- | --- | --- |
| Ordinary view | A query definition | The database brings the defining query into planning with the source tables | A later read sees source data according to that query's snapshot |
| Materialized view | Previously computed result rows | Reads the result currently stored | A refresh or derived-data maintenance mechanism must update it |
| Index | A structure for locating rows, ordering keys, or lookup | The database uses it to reach source data efficiently | A database engine usually maintains indexes along with table changes under that engine's guarantees |

An ordinary view names a query and can hide some of its complexity; it does not automatically store its result. A materialized view is derived data: it can make repeated, expensive reads faster, but takes space and adds work to updates. An index is also derived data, but its main purpose is to give the database another access path to the source table. A daily aggregate answers a question in advance; an index does not turn an arbitrary aggregate query into a precomputed answer.

Do not confuse “the definition of a result” with “how current the stored result is.” A materialized view can be correct for an older snapshot and still omit orders that just committed. The distinction between source data and derived copies, and how changes reach derived data, was introduced in the [CDC note](/en/notes/database/database-change-data-capture/).

A materialized view also does not say how its source of truth is stored. The source may be a mutable table or an immutable event log. With event sourcing, the event log is the source of truth and materialized views can be rebuilt by replaying the retained history in order, provided the derivation produces the same result when rerun. With an ordinary table, old state may already have been updated or deleted. Therefore, being able to rebuild the current view does not always mean we have enough history to rebuild the view “as it looked” at an earlier time.

Order is part of the computation, not merely the order in which rows are displayed. A projection must apply events in log order; if it handles cancellation before order creation, the derived state can be wrong. Two projections may be at different positions and therefore have different freshness. If they must be compared as the same historical slice, we also need to know how far each view has processed. “In order” does not by itself mean “updated through the same point in time.”

## Which query defines the aggregate?

Assume all orders use one currency; if multiple currencies are present, group by currency or define the conversion and exchange-rate time explicitly. Also assume `order_day` already represents the business date, `amount_cents` is non-NULL and stored as integer cents, `status` can be `pending`, `paid`, or `cancelled`, and each row has a unique `order_id`.

~~~sql
SELECT order_day,
       COUNT(*) AS paid_order_count,
       SUM(amount_cents) AS paid_total_cents
FROM orders
WHERE status = 'paid'
GROUP BY order_day;
~~~

The query excludes unpaid orders, groups the remaining rows by day, and calculates the count and total for each group. We can store its result in a materialized view or in a derived table maintained by the application or database. The SQL defines the result; it does not say that every engine will update that result for each source-row change.

If a report also needs totals by store, currency, product, or customer region, each added attribute can create more groups or dimensions to maintain. The [note on analytical models and columnar storage](/en/notes/database/analytical-data-models-and-columnar-execution/) explains why aggregates and data cubes speed up some queries but cannot answer questions that use dimensions they did not retain. Here, we focus on keeping a derived result aligned with its source table.

## An insert is easy to add; updates and deletes must retract old contributions

The initial source table is:

| ID | Day | Status | Amount, cents |
| --- | --- | --- | ---: |
| O1 | 2026-10-01 | paid | 1,000 |
| O2 | 2026-10-01 | paid | 2,500 |
| O3 | 2026-10-02 | pending | 800 |
| O4 | 2026-10-02 | paid | 600 |

The initial materialized result is computed from the `paid` rows:

| Day | Order count | Total, cents | Average, cents |
| --- | ---: | ---: | ---: |
| 2026-10-01 | 2 | 3,500 | 1,750 |
| 2026-10-02 | 1 | 600 | 600 |

For a new row, the database can calculate that row's contribution. For an update, it must account for the old and new contributions. For a delete, the row is no longer in the table for a later query to inspect, so the system needs the old value from the operation or log, or enough retained state to retract it from the aggregate.

With incremental view maintenance (IVM), the system keeps state for each group and applies signed deltas:

| Source operation | Group delta | Result afterward |
| --- | --- | --- |
| Insert O5, day 1, `paid`, 500 cents | Day 1: count +1, total +500 | Day 1: 3 orders, 4,000 cents |
| Change O2 from 2,500 to 1,800 cents, still `paid` | Day 1: count 0, total −700 | Day 1: 3 orders, 3,300 cents |
| Change O4 from `paid` to `cancelled` | Day 2: count −1, total −600 | No day-2 group remains in this query result |
| Change O3 from `pending` to `paid` | Day 2: count +1, total +800 | Day 2: 1 order, 800 cents |
| Delete O5 while it is `paid` | Day 1: count −1, total −500 | Day 1: 2 orders, 2,800 cents |

Each row in the table is processed after the previous one. After the final operation, the day-1 average is 1,400 cents, computed as 2,800 divided by 2. We do not add “the new order's average” to an existing average; we derive the average from the total and count.

~~~mermaid
flowchart LR
  S["orders: old and new rows"] --> D["Compute signed delta"]
  D --> A["Update per-day aggregate state"]
  A --> V["Materialized result"]
  P["Processed CDC position"] --> A
  A --> C["Commit result and checkpoint consistently"]
~~~

A negative value does not mean that the result table contains a negative order count. It means that an old contribution is being removed from the calculation. Once the new state is stored, the count and total must match the current contributing rows.

## Predicates, group changes, and whether an aggregate can be inverted

Each logical update can be viewed as removing the old row and adding the new row. A nonzero delta is needed only when the two states contribute differently to the query.

- `pending → paid`: the row now matches `WHERE status = 'paid'`, so add one order and its amount to the new group.
- `paid → cancelled`: the row no longer matches the predicate, so retract one order and its old amount.
- Change the amount of a `paid` order: the count stays the same; the total changes by `new_amount − old_amount`.
- Change the day of a `paid` order: retract the old amount from the old day, then add the current amount to the new day. Adding only to the new day leaves the old day's revenue too high.
- A change to a column that does not affect the filter, grouping key, or aggregate expression may leave the view unchanged.

For `COUNT` and `SUM`, a row's contribution can be added or retracted directly. For `AVG`, sum and row count are usually enough state to derive the result. When money is stored in integer cents, an average can have a fractional cent, so the numeric type and rounding rule must be chosen explicitly for a report.

`MIN` and `MAX` reveal a different limitation. If the current minimum is 300 and the row with that value is deleted, knowing only 300 does not tell us the next minimum. We need to retain more values, use a suitable auxiliary structure, or scan the group again. `COUNT(DISTINCT customer_id)` also cannot decrement its count when a row is deleted if the same customer appears in another row; the system must track each value's multiplicity or recalculate appropriately.

That is why “add one for every insert” is not a complete view-maintenance algorithm. A general solution must define how the specific query handles inserts, updates, and deletes, including filters, joins, grouping, NULLs, duplicates, and data types. Not every query has a simple incremental algorithm, or one cheaper than recomputation.

## A join changes when either side changes

Suppose a view joins `orders` with `customers` to calculate revenue by customer region. An order contributes a joined row to its customer's current region. A new order contributes to that region; deleting an order retracts that joined row.

The harder case is a customer-region change. Suppose customer C1 has two paid orders worth 100 and 50 cents, both counted in North. When `customers.region` changes to West, the view must retract 150 cents from North and add 150 cents to West. If we change the region in the customer table without changing the already materialized contributions, North stays too high and West stays too low.

For a join between tables A and B, one batch of changes can be viewed as signed deltas:

~~~text
delta(join) = delta(A) join old(B)
            + old(A) join delta(B)
            + delta(A) join delta(B)
~~~

This expression accounts for changes on both sides in the same batch. If they are processed sequentially, an engine can use the corresponding A/B state after each step; the changes still need a consistent order and transaction boundary. SQL commonly uses bag semantics: if one row in A matches three rows in B, the join result contains three rows. The delta must preserve that multiplicity rather than treating the result as a duplicate-free set.

A time-varying dimension also raises a modeling question: should historical revenue use a customer's current region or the region at the time of sale? Those are different definitions. If analysis must use the region at transaction time, retain a dimension version or the applicable region with the transaction; joining to the customer's current record rewrites the historical classification whenever that region changes.

## Correctness and freshness are different

A view can be delayed but correct for every change it has processed. For example, the source table has committed log position 900 while the view has processed only through position 875. If the log is retained and the worker continues, the gap may shrink. This is freshness, or timeliness, and can be measured by processed source position, delay, or pending changes.

A view can also be wrong: a worker may miss a delta, use the wrong old amount for an update, apply a delta twice, or join against the wrong customer version. Waiting does not fix these errors. They are integrity problems; they require comparison with source data, detection, and repair or rebuild.

With asynchronous view maintenance, a successful write to `orders` does not necessarily make that order visible in the view before the write returns. The application needs to know how far the view has caught up. It can accept the latest result, wait until the view reaches the required position, or read the source table for a read-your-write requirement. The choice depends on the application's read contract, not only on whether a product calls its view “real-time.”

Delta application must also be safe when a worker fails. If the view adds 500 cents but the checkpoint is not saved, a retry may add 500 again. If the checkpoint advances before the result is saved, a crash may lose the delta. Therefore, aggregate updates and advancement of the processed position need a clearly defined commit boundary or idempotency mechanism. The [CDC note](/en/notes/database/database-change-data-capture/) explains snapshots, log positions, and replay after failures in more detail.

## Build, publish, and rebuild a view safely

When starting maintenance for a new view, the system must initialize it from existing data and then connect it to changes that occur during initialization. A general approach is:

1. Choose a consistent snapshot at change-log position P.
2. Compute the view from that snapshot in a generation that is not yet visible.
3. Read and apply changes after P in order, avoiding both gaps and duplicate application.
4. Check keys/groups, checksums, or other invariants that match the view definition.
5. Catch up to the required position, then switch readers to the new generation using an atomic publication operation supported by the engine.
6. Keep the previous generation long enough to roll back if post-publication checks find a problem.

## A full rebuild creates a new derived-data version

A full rebuild is useful when delta logic is complex, the defining query has changed, or we need to verify the result from scratch. Read from a consistent snapshot, write the complete output to an unpublished generation, and confirm that the job processed all required input and the invariants hold before switching readers to the new generation. If the source continues to change during computation, align the snapshot with a log position and catch up with later changes; simply “finish the scan and publish” can lose or duplicate a transaction.

The output under construction should therefore not gradually overwrite the version production queries are reading. Keeping the old version until the new one is complete allows a rollback if the new code produced incorrect data. This is fault recovery for **derived data**; it does not undo a bad write made directly to the source table. The engine and table format determine how generations, snapshots/time travel, and an atomic pointer switch are implemented; none follows merely from object storage supporting PUT.

See the [CDC note](/en/notes/database/database-change-data-capture/) for how to choose a snapshot, attach a log position, and replay changes after that snapshot. Those details prevent a gap while initializing a view from a table that continues to receive writes.

When the defining query changes substantially, the delta algorithm is buggy, the required log has expired, or reconciliation finds corruption, rebuilding from a trustworthy source state is often easier to verify than patching state whose history is no longer known. If only current source state remains, we can recompute the current view; reconstructing what a report “knew at an earlier time” requires enough retained history to answer that question. A CDC log with finite retention is not automatically a permanent history store.

Index creation provides a useful comparison: the engine scans a consistent snapshot, builds the structure, catches up with changes made during the build, and then maintains it for later writes. A derived view needs the same snapshot-and-catch-up thinking, even though its state and publication process may differ.

## PostgreSQL 18: a full refresh is not incremental

In PostgreSQL 18, a materialized view stores query results, and `REFRESH MATERIALIZED VIEW` replaces its current contents with the result of rerunning the defining query. PostgreSQL documentation says `CONCURRENTLY` allows `SELECT` queries to continue reading during the refresh, but the materialized view must already be populated and have a qualifying unique index using only column names and covering all rows; an expression or partial index does not qualify. Only one refresh may run for a given materialized view at a time. This changes reader availability during refresh; it does not mean only changed rows are recomputed.

DDIA also distinguishes periodic or full refresh from incremental view maintenance. If a refresh reprocesses the whole dataset while only a small part changed, it can be expensive and the view stays stale until the next run. Handwritten triggers can work for simple aggregates, but complex queries with joins, filters, or aggregates are hard to maintain correctly through separate triggers. IVM expresses a calculation as operators that can update from deltas; it reduces recomputation when the query and engine support it, but still must handle state, deletes/updates, ordering, failures, and write cost.

| Method | Fits when | Trade-offs |
| --- | --- | --- |
| Compute on read | The query is not too expensive or the data must be current for the read snapshot | Repeats calculations on reads |
| Full refresh | Data changes infrequently, refresh can be scheduled, and recomputation is simple to verify | Scan/recomputation work, staleness, and refresh load spikes |
| Incremental maintenance | The view is read often, data changes continuously, and exact deltas are affordable | Extra state, write amplification, update/delete/join logic, catch-up, and more complex recovery |

Choose a maintenance method from the workload and freshness contract, not simply because “incremental” sounds faster. Compare read cost, write cost, retained state, rebuild time, lag, reconciliation, and the complexity of changing the query.

## Check yourself: the current minimum is deleted

A view stores `MIN(amount_cents) = 300` for a day. The order worth 300 is deleted, and the system kept no other values. Can it produce the correct result by subtracting 300 from the current minimum?

**No.** Minimum is not an aggregate with a simple retraction rule like SUM. Without more state or the remaining source rows, we do not know whether the next value is 450 or 900. We can keep a per-group structure of values and remove one occurrence, or recompute the group from the source. If recomputing, the source read must be aligned with the changes being applied.

Similarly, when O2 changes price, retract 2,500 and add 1,800; when its day changes, retract from the old day and add to the new one. Thinking in terms of “old contribution, new contribution” helps check updates, filters, and joins before implementing a maintenance algorithm.

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, “Materialized Views and Data Cubes,” PDF pp. 167–169.
- The same book, Chapter 3, “Event Sourcing and CQRS,” especially the requirement that materialized views process events in log order, PDF p. 129.
- The same book, Chapter 12, “Maintaining Materialized Views” and “Incremental View Maintenance,” PDF pp. 540–541; “Table–Table Join (Materialized View Maintenance),” PDF pp. 548–549.
- The same book, Chapter 12 summary, PDF pp. 553–554: a database replica/view can be rebuilt from a change log; only the database concept is included, not stream-framework state recovery.
- The same book, Chapter 11, the introduction to immutable batch inputs and derived outputs, PDF pp. 475–476; “Serving Derived Data” and bulk-loading a database, PDF pp. 503–505; Summary, PDF pp. 505–506. Only database-local derived-data rebuild and publication are kept.
- The same book, Chapter 13, “Creating an Index,” PDF p. 572; “Timeliness and Integrity,” PDF pp. 595–596; summary on source systems and derived data, PDF p. 603.
- [PostgreSQL 18: Materialized Views](https://www.postgresql.org/docs/18/rules-materializedviews.html), [REFRESH MATERIALIZED VIEW](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html), and [Views and the Rule System](https://www.postgresql.org/docs/18/rules-views.html).
