---
title: "Grouping and Calculations over Query Results"
category: "Database"
tags: ["database", "sql", "aggregation", "cte", "window-functions"]
description: "Trace rows through `GROUP BY`, aggregates, CTEs, and window frames to avoid incorrect totals after a `JOIN`."
updated: 2026-10-27
translationKey: "database/sql-aggregation-ctes-and-window-functions"
---

In the `JOIN` note, we saw that one order row can appear several times after joining it to the products in that order. That gives us an important clue before calculating a total: to get the right answer, we need to know what each row represents. This note moves from “how much did each customer buy?” to `GROUP BY`, `COUNT`, `SUM`, CTEs, and window functions. At every step, we trace the data to see what is being counted or added, and at which level.

We continue with the shop and extend the order data. `order_id` identifies one order; an order can have several product rows in `order_items`.

| `order_id` | `customer_id` | `ordered_on` | `status` | total |
| --- | --- | --- | --- | ---: |
| O10 | C1 | 2026-10-01 | paid | 120 |
| O11 | C1 | 2026-10-02 | canceled | 40 |
| O12 | C2 | 2026-10-02 | paid | 75 |
| O13 | C4 | 2026-10-03 | pending | 30 |
| O14 | C1 | 2026-10-03 | paid | 60 |
| O15 | C1 | 2026-10-03 | paid | 30 |

| `order_id` | `line_no` | product | quantity |
| --- | ---: | --- | ---: |
| O10 | 1 | Notebook | 1 |
| O10 | 2 | Pen | 2 |
| O11 | 1 | Pen | 1 |
| O12 | 1 | Notebook | 1 |
| O12 | 2 | Mug | 1 |
| O14 | 1 | Mug | 1 |
| O15 | 1 | Pen | 3 |

The output tables below are expected results calculated from this sample data and SQL semantics; we are not claiming to have run the queries on a database engine. With other data, check the actual schema, keys, and application states.

## `GROUP BY` defines what one output row represents

Suppose we need revenue from paid `orders` per customer. First, `WHERE` removes `orders` outside the scope; `GROUP BY` then collects the remaining `orders` by customer:

~~~sql
SELECT customer_id,
       COUNT(*) AS paid_order_count,
       SUM(total) AS paid_revenue
FROM orders
WHERE status = 'paid'
GROUP BY customer_id
ORDER BY customer_id;
~~~

`WHERE` keeps O10, O12, O14, and O15. `GROUP BY customer_id` creates a group for C1 containing O10/O14/O15, and a group for C2 containing O12. The aggregates are calculated separately for each group:

| `customer_id` | paid_order_count | paid_revenue |
| --- | ---: | ---: |
| C1 | 3 | 210 |
| C2 | 1 | 75 |

`GROUP BY` changes the level of the result. Before grouping, each row represents an order; after grouping by `customer_id`, each row represents a customer who has at least one paid order. C3 and C4 have no paid order in the filtered input, so they do not produce groups. If we add `status` to the grouping columns, the output has a separate group for each customer–`status` pair. So read the `GROUP BY` columns as the answer to: “What does one output row represent?”

Grouping does not sort the result. If the application needs a defined order, write an outer `ORDER BY`, as in the query above. The order the engine uses internally to calculate the result is not a promise about display order.

## Which rows does an aggregate count?

`COUNT(*)` counts input rows to the aggregate. `COUNT(expression)` counts only rows where the expression is not `NULL`. `SUM(expression)` adds non-`NULL` values. The differences are especially visible after a `LEFT JOIN`.

Suppose we want every customer, including customers with no paid order. Put the `status` condition in `ON` so each customer is preserved, then compare three ways to count:

~~~sql
SELECT c.customer_id,
       COUNT(*) AS joined_rows,
       COUNT(o.order_id) AS paid_orders,
       SUM(o.total) AS paid_revenue,
       COALESCE(SUM(o.total), 0) AS revenue_or_zero
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
 AND o.status = 'paid'
GROUP BY c.customer_id
ORDER BY c.customer_id;
~~~

| `customer_id` | joined_rows | paid_orders | paid_revenue | revenue_or_zero |
| --- | ---: | ---: | ---: | ---: |
| C1 | 3 | 3 | 210 | 210 |
| C2 | 1 | 1 | 75 | 75 |
| C3 | 1 | 0 | `NULL` | 0 |
| C4 | 1 | 0 | `NULL` | 0 |

For C3, the join finds no paid order, so `LEFT JOIN` creates an additional row whose o.* columns are `NULL`. It is still one row, so `COUNT(*)` is 1. But `o.order_id` is `NULL`, so `COUNT(o.order_id)` is 0. `SUM(o.total)` has no numeric value to add, so it returns `NULL`; `COALESCE` replaces that final result with zero to match the reporting requirement.

This shows why “no transaction” and “revenue is zero” are not automatically the same concept. In a table, `NULL` can mean a value is missing or that no row matched; in a report, we might choose to display zero. Use `COALESCE` only when the business meaning calls for that conversion.

If a query has an aggregate but no `GROUP BY`, all qualifying input rows are treated as one group. For example, `COUNT(*)` over an empty input returns 0, while `SUM(total)` has no value to add and returns `NULL`. With `GROUP BY customer_id`, a customer group does not appear if there are no input rows for that key. Do not confuse “an aggregate over an empty set” with “no group for a key.”

## `WHERE` filters rows; `HAVING` filters groups

The two conditions may look similar, but they act at different points:

~~~sql
SELECT customer_id, SUM(total) AS paid_revenue
FROM orders
WHERE status = 'paid'
GROUP BY customer_id
HAVING SUM(total) >= 100
ORDER BY customer_id;
~~~

Read the query in order of meaning:

1. `WHERE status = 'paid'` removes O11 and O13 before grouping.
2. `GROUP BY customer_id` groups the remaining `orders` by customer.
3. `SUM(total)` calculates revenue within each group.
4. `HAVING SUM(total) >= 100` removes groups whose total is below 100.
5. `ORDER BY` sorts the result rows if needed.

Only C1 remains, with 210; C2’s group has 75, so `HAVING` removes it. If we put `total >= 100` in `WHERE`, the O12 row with value 75 would be removed before summing. That changes the question from “does this customer’s total reach 100?” to “does this customer have an individual order of at least 100?” When moving a condition between `WHERE` and `HAVING`, check whether it refers to one row or a whole group.

`HAVING` often contains an aggregate condition such as `SUM(total)` or `COUNT(*)`; `WHERE` examines each source row before aggregation. This distinction also helps with queries that select a column not included in the grouping: a value must be defined at the group level, or summarized by an aggregate, to represent one output row.

## A `JOIN` can make an aggregate wrong even when the addition is right

Now join `orders` to each product row and sum `orders.total`:

~~~sql
SELECT o.customer_id, SUM(o.total) AS supposed_revenue
FROM orders AS o
JOIN order_items AS i
  ON i.order_id = o.order_id
WHERE o.status = 'paid'
GROUP BY o.customer_id;
~~~

This query is syntactically valid but uses the wrong data level for “revenue per order.” O10 has two product rows, so its order total of 120 is repeated twice; O12 also has two product rows. The actual arithmetic is:

| `customer_id` | Correct paid-order total from `orders` | Incorrect total after `JOIN` to `order_items` |
| --- | ---: | ---: |
| C1 | 120 + 60 + 30 = 210 | 120 + 120 + 60 + 30 = 330 |
| C2 | 75 | 75 + 75 = 150 |

`SUM` does not know that the two O10 rows are two products in the same order. It adds the values it sees in its input. The problem is the `grain`—the level represented by each row—not the addition operation.

Before adding aggregates after multiple JOINs, write down each table’s `grain`: `orders` has one row per order; `order_items` has one row per product line. After the `JOIN`, one row represents a product line together with its order. To calculate revenue per order, aggregate at the order level first or use only `orders`. `COUNT(DISTINCT o.order_id)` can count unique `orders`, but it does not fix a `SUM(o.total)` that has already been multiplied. Do not use `DISTINCT` as a patch for aggregating at the wrong `grain`.

## A `CTE` names the steps in a query

When a query has several stages, a common table expression (`CTE`) gives a subquery a name within one statement. The names help a reader follow the business steps:

~~~sql
WITH paid_orders AS (
  SELECT order_id, customer_id, total
  FROM orders
  WHERE status = 'paid'
),
revenue_by_customer AS (
  SELECT customer_id,
         COUNT(*) AS paid_order_count,
         SUM(total) AS paid_revenue
  FROM paid_orders
  GROUP BY customer_id
)
SELECT c.customer_id,
       COALESCE(r.paid_order_count, 0) AS paid_order_count,
       COALESCE(r.paid_revenue, 0) AS paid_revenue
FROM customers AS c
LEFT JOIN revenue_by_customer AS r
  ON r.customer_id = c.customer_id
ORDER BY c.customer_id;
~~~

paid_orders represents the set of `orders` that pass the condition; revenue_by_customer represents the grouping by customer; the outer query adds customers without a revenue group. Splitting the query this way is equivalent to nesting suitable subqueries, but named steps make it easier to check the data at each `grain`.

A `CTE` is not a durable table created in the database; its name exists only for that statement. Also, do not assume a `CTE` is always written to a temporary table, evaluated exactly once, or faster than a subquery. PostgreSQL and MySQL may optimize, merge, or materialize subqueries and CTEs according to engine rules and query structure. First use a `CTE` to express the intention clearly. If performance is a concern, inspect the execution plan and the documentation for the exact engine and version instead of guessing from the syntax.

This note uses a nonrecursive `CTE`. `WITH RECURSIVE` is a separate tool for walking a relationship such as a tree or graph; it needs its own use case and stopping condition, so do not add RECURSIVE merely because a query has several steps.

## A window function keeps each row and looks at related rows

`GROUP BY customer_id` produces one row per customer. Sometimes we want to keep each order and also show the customer’s cumulative revenue up to that order. A window function can do that:

~~~sql
SELECT customer_id,
       order_id,
       ordered_on,
       total,
       SUM(total) OVER (
         PARTITION BY customer_id
         ORDER BY ordered_on, order_id
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS paid_total_so_far,
       COUNT(*) OVER (
         PARTITION BY customer_id
       ) AS paid_order_count
FROM orders
WHERE status = 'paid'
ORDER BY customer_id, ordered_on, order_id;
~~~

Inside `OVER`:

- `PARTITION BY customer_id` divides `orders` into windows by customer; it does not collapse them into one row.
- `ORDER BY ordered_on, order_id` defines the order used inside each window.
- `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` selects a frame from the first row in the window through the current row.
- `COUNT(*) OVER (PARTITION BY customer_id)` counts all paid `orders` in that customer’s window, then repeats the count on each order row.

Expected result:

| `customer_id` | `order_id` | `ordered_on` | total | paid_total_so_far | paid_order_count |
| --- | --- | --- | ---: | ---: | ---: |
| C1 | O10 | 2026-10-01 | 120 | 120 | 3 |
| C1 | O14 | 2026-10-03 | 60 | 180 | 3 |
| C1 | O15 | 2026-10-03 | 30 | 210 | 3 |
| C2 | O12 | 2026-10-02 | 75 | 75 | 1 |

Unlike a regular aggregate, the window function still returns all four order rows; `GROUP BY` returns only two customer rows. Both can use `SUM`, but `OVER` (...) says to calculate over a related region of rows and attach the result to each row, while `GROUP BY` says to combine rows into one result per group.

`ORDER BY` inside `OVER` does not guarantee the final output order; display order still requires an outer `ORDER BY`. Also, O14 and O15 have the same date. If we order only by date, the two rows are peers: they are equal according to the sort key. With the default `RANGE` frame, peers on the same date can see the total through the end of that date, so both may receive 210. Here we add `order_id` as a tie-breaker and specify `ROWS`, because we want the total to advance one row at a time: O14 receives 180, then O15 receives 210. When each row needs a stable position, choose a unique tie-breaker and a frame that matches the question.

A window function such as `ROW_NUMBER()` numbers each row within a partition. If rows tie on every `ORDER BY` key, their relative order is unspecified; add another key when every row needs a stable position. If the goal is to rank values and preserve ties, `RANK()` gives peers the same rank and leaves gaps after a tie; `DENSE_RANK()` also gives peers the same rank but leaves no gaps. For values 120, 60, 60, 30, `RANK()` returns 1, 2, 2, 4, while `DENSE_RANK()` returns 1, 2, 2, 3. These are different intentions: numbering every row, ranking with gaps, or ranking consecutively.

Window functions see the rows after FROM, `WHERE`, `GROUP BY`, and `HAVING`. Therefore, canceled `orders` are removed before this window calculates its totals. To filter on a window result—for example, to keep the first order per customer by ROW_NUMBER—wrap the query in a `CTE` or subquery and filter in the outer layer; a window function cannot go directly in the same query level’s `WHERE`.

## Check yourself: what level is the result at?

1. **How many rows does `GROUP BY customer_id` return for paid `orders`?** Two: C1 and C2. C3/C4 have no paid order in the input after `WHERE`, so they do not form groups.
2. **After the `LEFT JOIN` for C3’s paid `orders`, why is `COUNT(*)` = 1 but `COUNT(o.order_id)` = 0?** The outer join’s added row is still a row; the order key on its right side is `NULL`, so that expression is not counted.
3. **Why does the query that joins `order_items` and then sums `o.total` return 330 instead of 210 for C1?** O10 has two item rows, so its total of 120 is repeated; the incorrect sum is 120 + 120 + 60 + 30. An aggregate sees input rows; it does not know the business `grain`.
4. **How does `HAVING SUM(total) >= 100` differ from `WHERE total >= 100`?** `HAVING` checks the total after grouping; `WHERE` removes individual `orders` before calculating it. For C2, `HAVING` removes the group with 75, while `WHERE total >= 100` removes O12 before summing.
5. **Why does the window query specify both `order_id` in the ordering and a `ROWS` frame?** O14/O15 have the same date. The order key defines a stable row sequence; `ROWS` makes the cumulative total advance row by row. Without a tie-breaker or with a peer-based frame, both `orders` on that date may receive the same end-of-day total.

Before trusting a number, say what one row represents: an order, a product line, a customer, or a time group. Then choose where to filter (`WHERE` or `HAVING`), which aggregate to use, and which `grain` the result should preserve. For a window function, define the partition, order, and frame as parts of the result. Start optimizing only after the calculation is semantically correct.

## References

- Martin Kleppmann and Chris Riccomini, Designing Data-Intensive Applications, 2nd edition: Chapter 3, “Normalization, Denormalization, and Joins,” PDF pp. 96–98 (IDs, JOINs, read/write costs); Chapter 11, “Joins and Grouping,” PDF pp. 495–497 (`JOIN` and aggregation examples in a distributed batch context). This note keeps the database meaning of `JOIN` and aggregation; it does not teach MapReduce, reducers, or batch-framework operations.
- [PostgreSQL 18: SELECT, `GROUP BY`, and `HAVING`](https://www.postgresql.org/docs/18/sql-select.html), [aggregate functions](https://www.postgresql.org/docs/18/functions-aggregate.html), [window functions](https://www.postgresql.org/docs/18/tutorial-window.html), [CTEs and materialization rules](https://www.postgresql.org/docs/18/queries-with.html).
- [MySQL 8.4: aggregate functions](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html), [window functions](https://dev.mysql.com/doc/refman/8.4/en/window-functions.html), [window frame specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html), [CTEs](https://dev.mysql.com/doc/refman/8.4/en/with.html), [`CTE` and derived-table merging/materialization](https://dev.mysql.com/doc/refman/8.4/en/derived-table-optimization.html).
