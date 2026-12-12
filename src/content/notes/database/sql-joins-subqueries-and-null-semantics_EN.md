---
title: "JOINs, Subqueries, and Rows That Multiply"
category: "Database"
tags: ["database", "sql", "joins", "subqueries", "null-semantics"]
description: "Trace row pairs through JOINs, distinguish ON from WHERE in a LEFT JOIN, and avoid the NOT IN trap when data contains NULL."
updated: 2026-10-27
translationKey: "database/sql-joins-subqueries-and-null-semantics"
---

In the previous note, we filtered and selected columns from one table. Real applications keep related facts in different tables: customers in `customers`, orders in `orders`, and each product in an order in `order_items`. To read a complete transaction, we connect related rows. A JOIN does more than “add columns”: every matching pair can create a new result row, so the row count can grow.

## A JOIN produces each pair of rows that matches

Continue with the shop. A customer’s primary key is `customer_id`; `orders.customer_id` references that customer. A customer can have no orders or several.

| customer_id | name |
| --- | --- |
| C1 | An |
| C2 | Binh |
| C3 | Chi |
| C4 | Dung |

| order_id | customer_id | status | total |
| --- | --- | --- | ---: |
| O10 | C1 | paid | 120 |
| O11 | C1 | canceled | 40 |
| O12 | C2 | paid | 75 |
| O13 | C4 | pending | 30 |

To see each customer with their orders, we can write:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
INNER JOIN orders AS o
  ON o.customer_id = c.customer_id;
```

With an `INNER JOIN`, the DBMS considers pairs of left and right rows. A pair `(c, o)` is included when the expression in `ON` evaluates to TRUE. The sample tables produce:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C1 | An | O11 | canceled |
| C2 | Binh | O12 | paid |
| C4 | Dung | O13 | pending |

C3 is absent because no order row matches. C1 appears twice because there are two orders. These are not accidental duplicates: each result represents a different customer–order pair. A JOIN preserves the occurrences of those pairs, just as a regular `SELECT` preserves duplicate rows.

We can predict the row count from the number of matches. If one customer matches `m` orders, an `INNER JOIN` produces `m` rows for that customer. If `m = 0`, the customer produces no row. If an order then matches several detail rows, the next join produces one row for every order–detail pair.

## `LEFT JOIN` preserves every row on the left

Now suppose we also want customers who have never ordered. Use a `LEFT JOIN`:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id;
```

For each customer with orders, the result still has one row per order. If a customer matches no row in `orders`, the DBMS adds one result row and fills the right-side columns with `NULL`:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C1 | An | O11 | canceled |
| C2 | Binh | O12 | paid |
| C3 | Chi | `NULL` | `NULL` |
| C4 | Dung | O13 | pending |

So if a left row matches `m` right rows, a `LEFT JOIN` produces `m` rows; if it matches none, it still produces one row with NULLs on the right. Across the left input, the result count is the sum of `max(m, 1)` for each left row. This guarantee applies to the left side: a `LEFT JOIN` does not promise one result row per customer.

Next, `order_items` stores each product line in an order:

| order_id | line_no | product | quantity |
| --- | ---: | --- | ---: |
| O10 | 1 | Notebook | 1 |
| O10 | 2 | Pen | 2 |
| O11 | 1 | Pen | 1 |
| O12 | 1 | Notebook | 1 |
| O12 | 2 | Mug | 1 |

```sql
SELECT o.order_id, o.status, i.line_no, i.product, i.quantity
FROM orders AS o
LEFT JOIN order_items AS i
  ON i.order_id = o.order_id;
```

O10 has two detail rows, so it appears twice; O11 and O12 appear once and twice. O13 has no detail row, so it still appears once with `NULL` in the `i.*` columns. The result has **6 rows**. An `INNER JOIN` would remove O13, leaving **5 rows**.

That is why a JOIN can multiply a later aggregate. If we sum `orders.total` after joining to multiple detail rows, O10’s total is repeated twice. The next note will trace this trap with `SUM` and `COUNT`.

## `ON` and `WHERE` answer different questions

`ON` decides which rows count as a matching pair. `WHERE` filters the intermediate table after the JOIN has been formed, including any NULL-extended rows from an outer join. For an `INNER JOIN`, a condition can often be written in `ON` or `WHERE` without changing the matching pairs. With a `LEFT JOIN`, moving the condition between those clauses can remove left-side rows.

Suppose we want to keep every customer but attach a paid order when one exists:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
 AND o.status = 'paid';
```

Here, “the status is paid” is part of the definition of a **matching order**. The result has four rows:

| customer_id | name | order_id | status |
| --- | --- | --- | --- |
| C1 | An | O10 | paid |
| C2 | Binh | O12 | paid |
| C3 | Chi | `NULL` | `NULL` |
| C4 | Dung | `NULL` | `NULL` |

C4 has order O13, but it does not satisfy the match condition `status = 'paid'`. For this query, C4 has no **paid** order match and is retained with a NULL-extended right side.

If we put the condition in `WHERE` instead:

```sql
SELECT c.customer_id, c.name, o.order_id, o.status
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.status = 'paid';
```

Only C1/O10 and C2/O12 remain. For C3's NULL-extended row, the condition `o.status = 'paid'` compares NULL with the string `paid`, so it evaluates to UNKNOWN and `WHERE` discards it. C4 is also discarded because O13 is `pending`. The query still visibly contains `LEFT JOIN`, but the `WHERE` condition has removed customers without a paid order, making this result behave like an inner join for that condition.

If the goal is “customers with no orders,” test a right-side key that cannot be NULL for a real order:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
```

`o.order_id` is an order key; NULL here marks the added row created because no order matched. Avoid testing a nullable business column such as `o.status IS NULL`: a real order with an unknown status would satisfy that condition even though the order exists.

## `EXISTS` asks whether a matching row exists

A JOIN creates a result for every pair. Sometimes we do not need any order data; we only want each customer once if they have at least one paid order. `EXISTS` expresses that question directly:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE EXISTS (
  SELECT 1
  FROM orders AS o
  WHERE o.customer_id = c.customer_id
    AND o.status = 'paid'
);
```

The subquery inside the parentheses refers to `c.customer_id` from the outer query. This is a **correlated subquery**: its condition depends on the customer row currently being considered. A useful reasoning model is to ask, “Does this customer have any paid order?” `EXISTS` does not multiply one customer input row by the number of matching orders; because `customer_id` is the primary key, this table has only one input row per customer. This describes the result semantics; it does not claim the DBMS must rerun the entire subquery for every customer. The optimizer can transform it into a different plan.

`EXISTS` cares only whether the subquery returns at least one row; in this example, the values in its `SELECT` list do not matter, so `SELECT 1` is a readable convention. By contrast, replacing it with an `INNER JOIN` and selecting the customer name can produce multiple An rows if An has multiple paid orders. We could use `DISTINCT` to combine them, but when the question is only about existence, `EXISTS` states the intent more clearly.

To find customers with no orders, negate the existence test:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE NOT EXISTS (
  SELECT 1
  FROM orders AS o
  WHERE o.customer_id = c.customer_id
);
```

With the current data, only C3 is returned. `NOT EXISTS` is true when the subquery finds no row satisfying its condition.

## `NULL` means unknown, not a value to compare

In SQL, `NULL` often represents missing or unknown data. It is not zero, an empty string, or another `NULL`. With an ordinary comparison, if either side is `NULL`, the result is UNKNOWN: we do not have enough information to decide whether the comparison is true or false. So `NULL = NULL` is not TRUE either.

| Expression | Result |
| --- | --- |
| `5 = NULL` | UNKNOWN |
| `NULL = NULL` | UNKNOWN |
| `NULL IS NULL` | TRUE |
| `NULL IS NOT NULL` | FALSE |

To ask whether a column is NULL, use `IS NULL` or `IS NOT NULL`; do not write `column = NULL`. These predicates return TRUE or FALSE. `WHERE`, in turn, keeps only rows whose condition is TRUE, so both FALSE and UNKNOWN are discarded. Likewise, a pair of rows matches a JOIN only when its `ON` expression is TRUE; equality does not join two NULL keys.

The NULL added by a `LEFT JOIN` to mark “no matching right row” has the same observable value as a NULL stored in a column. SQL does not attach a separate label to it. Therefore, when looking for an unmatched row, test a right-side column that is `NOT NULL` whenever a real row exists—usually its primary key. Do not rely on a nullable business column such as `status`.

## `IN`, `NOT IN`, and `NULL`

`IN` checks whether a value equals one of the values in a list or subquery. `NOT IN` negates that result, but `NULL` can make a comparison UNKNOWN rather than FALSE.

Suppose a blocked-customer table contains:

| blocked_customer_id |
| --- |
| C2 |
| `NULL` |

We want to select customers who are not blocked:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE c.customer_id NOT IN (
  SELECT b.blocked_customer_id
  FROM blocked_customers AS b
);
```

C2 has a matching value, so `NOT IN` is FALSE. For C1, C3, and C4, no value matches C2; however, comparing each value with the NULL row is UNKNOWN. Under three-valued logic, “not equal to C2” AND “unknown whether it equals NULL” is UNKNOWN. `WHERE` keeps only TRUE, so the query returns **no rows**—often not what we intended.

| Customer being checked | Matches C2? | Comparison with NULL | Final `NOT IN` | Kept by `WHERE`? |
| --- | --- | --- | --- | --- |
| C2 | Yes | — | FALSE | No |
| C1 | No | UNKNOWN | UNKNOWN | No |
| C3 | No | UNKNOWN | UNKNOWN | No |
| C4 | No | UNKNOWN | UNKNOWN | No |

That is also why UNKNOWN cannot be treated as FALSE in every Boolean operation. For example, `NOT UNKNOWN` remains UNKNOWN; `TRUE AND UNKNOWN` is UNKNOWN, while `FALSE AND UNKNOWN` is FALSE. Both FALSE and UNKNOWN are rejected by `WHERE`, but they behave differently when combined or negated.

If the intention is to exclude customers whose key occurs in the blocked list, use `NOT EXISTS` to compare each value explicitly:

```sql
SELECT c.customer_id, c.name
FROM customers AS c
WHERE NOT EXISTS (
  SELECT 1
  FROM blocked_customers AS b
  WHERE b.blocked_customer_id = c.customer_id
);
```

This returns C1, C3, and C4. For C1, a comparison with the NULL row is not TRUE, so the subquery finds no matching row and `NOT EXISTS` is TRUE. C2 has a matching row and is excluded. This example assumes `customers.customer_id` is a non-NULL key. If the outer key may also be NULL, state the business rule for that value instead of relying on the incidental behavior of `IN`.

## Check yourself: trace the row count

1. **How many rows does `customers INNER JOIN orders` produce?** Four: O10, O11, O12, and O13. C1 has two orders and appears twice; C3 has no order and disappears.
2. **How many rows does `orders LEFT JOIN order_items` produce?** Six. O10 has two items, O11 has one, and O12 has two; O13 has no item but still produces one NULL-extended row. Switching to `INNER JOIN` leaves five.
3. **To keep every customer and attach a paid order when possible, where should `o.status = 'paid'` go?** In `ON`. Putting it in `WHERE` removes C3 because its added right-side row has NULL status, and removes C4 because its order is not paid.
4. **Why does `NOT IN` with `{C2, NULL}` return none of C1/C3/C4?** None matches an actual key, but each comparison against NULL is UNKNOWN; `NOT IN` is therefore UNKNOWN, and `WHERE` discards it. Use `NOT EXISTS` for this exclusion check, with an explicit policy for NULL in the outer key.

When reading a query across multiple tables, count pairs before looking at the column names: how many right-side rows satisfy `ON` for each left row? Is the join inner or outer? Does `WHERE` filter before or after NULL-extended rows are added? Does the query need the pairs themselves or only whether a pair exists? Answering these in order helps predict cardinality, preserve rows with no relationship, and avoid NULL traps in exclusions.

## References

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 3, “Normalization, Denormalization, and Joins,” PDF pp. 96–98: why normalized data uses IDs, how JOIN reconnects related data, read/write costs, and a query example.
- [PostgreSQL 18: table expressions and JOINs](https://www.postgresql.org/docs/18/queries-table-expressions.html), [subquery expressions (`EXISTS`, `IN`, `NOT IN`)](https://www.postgresql.org/docs/18/functions-subquery.html), [comparison predicates and `NULL`](https://www.postgresql.org/docs/18/functions-comparison.html).
- [MySQL 8.4: JOIN clause](https://dev.mysql.com/doc/refman/8.4/en/join.html), [subqueries](https://dev.mysql.com/doc/refman/8.4/en/subqueries.html), [working with `NULL`](https://dev.mysql.com/doc/refman/8.4/en/working-with-null.html).
