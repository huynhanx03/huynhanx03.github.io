---
title: "How Does SQL Turn Tables into Results?"
category: "Database"
tags: ["database", "sql", "query-semantics", "relational-algebra"]
description: "Follow rows through WHERE, SELECT, DISTINCT, and ORDER BY to understand duplicates, NULL, and why query results have no promised order by default."
updated: 2026-10-27
translationKey: "database/sql-query-semantics-and-relational-operations"
---

A table may hold millions of orders, but each read usually needs only part of it: paid orders, orders for one customer, or orders whose totals fall within a range. SQL lets us describe the result we want without writing a loop over every row. To read a query accurately, we need to understand how its rows change through filtering, column selection, duplicate removal, and sorting.

## SQL describes the result we want

Consider a shop with an `orders` table. Each row is an order, and `order_id` distinguishes orders:

| order_id | customer_id | status | total_amount |
| ---: | --- | --- | ---: |
| 101 | C17 | paid | 50.00 |
| 102 | C17 | paid | 50.00 |
| 103 | C31 | pending | 20.00 |
| 104 | C17 | paid | 80.00 |
| 105 | C42 | paid | `NULL` |
| 106 | C42 | paid | 80.00 |
| 107 | C42 | `NULL` | 80.00 |

For this example, `total_amount` is an exact decimal type. `NULL` means the order total or status is not known; it does not mean zero, an empty string, or “no order.” Those differences determine which rows a query keeps. The output tables in this note are expected results derived from SQL semantics, not results from executed commands. Without `ORDER BY`, the displayed row sequence is only there to make the data easier to follow; it is not an order the DBMS promises to return.

To see the customer and status for every paid order, write:

```sql
SELECT customer_id, status
FROM orders
WHERE status = 'paid';
```

The statement says **what is needed**: take rows from `orders`, keep only rows that satisfy the condition, and return the two named columns. It does not describe a loop, a file-reading procedure, or a required index. This is SQL’s **declarative** nature: the author states the desired result, and the DBMS chooses how to produce it.

DDIA discusses this idea in the query-language section of its chapter on batch processing. There, high-level queries can be translated by an engine into a syntax tree and physical operations, then optimized before execution. The book’s examples are set in distributed batch processing; this note uses only the general principle about query languages and optimizers, not the batch frameworks. For a query with joins, the optimizer may also change the join order when that preserves the result and reduces intermediate data; join semantics and execution algorithms belong in the next note.

## `WHERE` selects rows; `SELECT` chooses columns

First, keep paid orders with a total of at least 50:

```sql
SELECT order_id, customer_id, status, total_amount
FROM orders
WHERE status = 'paid'
  AND total_amount >= 50.00;
```

`WHERE` checks the condition for each row. This operation is often called **selection**: keep some rows from an input. `AND` requires both sides to be true.

| order_id | `status = 'paid'` | `total_amount >= 50.00` | `AND` result | Kept by `WHERE`? |
| ---: | --- | --- | --- | --- |
| 101 | TRUE | TRUE | TRUE | Yes |
| 102 | TRUE | TRUE | TRUE | Yes |
| 103 | FALSE | FALSE | FALSE | No |
| 104 | TRUE | TRUE | TRUE | Yes |
| 105 | TRUE | UNKNOWN | UNKNOWN | No |
| 106 | TRUE | TRUE | TRUE | Yes |
| 107 | UNKNOWN | TRUE | UNKNOWN | No |

Rows 105 and 107 show how `NULL` makes a comparison evaluate to **UNKNOWN**. A value cannot be compared as though it were ordinary when it is not known: if `total_amount` is missing, `total_amount >= 50.00` cannot be concluded true or false. In a `WHERE` clause, only a condition that evaluates to TRUE is kept; FALSE and UNKNOWN are both discarded. To find missing totals, use `total_amount IS NULL`, not `total_amount = NULL`.

After filtering, the remaining order IDs are 101, 102, 104, and 106. Now change the selected columns:

```sql
SELECT customer_id, status
FROM orders
WHERE status = 'paid'
  AND total_amount >= 50.00;
```

`SELECT customer_id, status` takes those two columns from each row that passed the filter. This operation is often called **projection**. It does not combine rows that look alike:

| customer_id | status |
| --- | --- |
| C17 | paid |
| C17 | paid |
| C17 | paid |
| C42 | paid |

The four rows that passed the filter still produce four result rows. Once `order_id` is omitted, three distinct orders for C17 look identical. Removing a column can remove information that distinguishes rows, but choosing columns does not itself request duplicate removal.

## SQL keeps duplicate rows until `DISTINCT` is requested

In mathematics, the relational model often describes a relation as a set: the same tuple of values appears only once. Real SQL tables and query results commonly allow multiple rows with the same values in the columns we can see. By default, a `SELECT` preserves how many times each row occurs. We can think of the result as a **bag** or *multiset*: a collection that records repetition counts.

If we want each customer–status pair only once, ask explicitly:

```sql
SELECT DISTINCT customer_id, status
FROM orders
WHERE status = 'paid';
```

With this data, `WHERE` keeps orders 101, 102, 104, 105, and 106. After selecting two columns, `DISTINCT` collapses three `(C17, paid)` rows and two `(C42, paid)` rows into:

| customer_id | status |
| --- | --- |
| C17 | paid |
| C42 | paid |

`DISTINCT` considers the **entire combination of selected columns**. Two rows count as duplicates only when both `customer_id` and `status` are equal under the comparison rules of their data types and collations. If `order_id` remains in the select list, orders with different IDs are still different rows.

Do not add `DISTINCT` as a universal fix for repeated results. It can hide a join that multiplies rows, erase meaningful occurrences, and require extra work from the DBMS to remove duplicates. First decide whether the application needs each event/row or only each distinct value.

## Written clause order is not execution order

We write `SELECT` first, `FROM` next, and then `WHERE`. That order helps people read a query; it is not a required execution schedule for the DBMS. For a one-table query without grouping or joins, we can **reason about its meaning** using this simplified sequence:

1. Take input from `FROM`.
2. Keep rows that satisfy `WHERE`.
3. Compute the columns and expressions in the `SELECT` list.
4. If present, remove duplicates with `DISTINCT`.
5. If present, apply the requested order with `ORDER BY`.

This is a conceptual order for calculating the result by hand. It does not claim that the engine must read and process data in exactly those steps. An optimizer may use an index, push a filter closer to where data is read, or reorder operations when it can preserve query semantics. DDIA describes translating a query into a syntax tree and physical operations; PostgreSQL’s documentation also distinguishes conceptual processing from the fact that a query without `ORDER BY` has no guaranteed row order.

So swapping two ordinary predicates in an `AND` usually leaves the result unchanged:

```sql
WHERE status = 'paid'
  AND total_amount >= 50.00
```

and

```sql
WHERE total_amount >= 50.00
  AND status = 'paid'
```

Both select order IDs 101, 102, 104, and 106. But textual order does not force the DBMS to evaluate the left side first. PostgreSQL explicitly documents that expressions in `WHERE` may be reordered during planning. Do not put a condition first as a way to “protect” a division that could divide by zero or a function with side effects. Express the condition safely instead of relying on short-circuit evaluation as some programming languages do.

## Only `ORDER BY` promises an order

A table may be stored in an order different from `order_id`; indexes, scan methods, and execution plans can also change. Therefore, when a query does not request sorting, its returned row order is **not guaranteed**. Seeing 101 before 102 today does not promise the same order next time.

```sql
SELECT order_id, customer_id, status
FROM orders
WHERE status = 'paid'
ORDER BY customer_id, order_id;
```

Sorting first by `customer_id` and then by `order_id` in ascending order gives:

| order_id | customer_id | status |
| ---: | --- | --- |
| 101 | C17 | paid |
| 102 | C17 | paid |
| 104 | C17 | paid |
| 105 | C42 | paid |
| 106 | C42 | paid |

`ORDER BY customer_id` alone says that C17 groups come before C42; it does not define the order of orders for the same customer. Add a distinguishing key such as `order_id` to define the order within each group. `ASC` means ascending and is the default; `DESC` means descending.

Ordering also depends on data types and comparison rules. Strings may be sorted according to a language/collation rather than simple byte values. The default position of `NULL` also differs between systems: PostgreSQL puts NULL last in ascending order by default, while MySQL puts NULL first. If a sorted column can contain NULL, choose its position explicitly using the syntax supported by your DBMS instead of relying on a default.

## Expressions and data types shape the result

The `SELECT` list can return a column or calculate an expression for each row:

```sql
SELECT order_id,
       total_amount * 1.08 AS amount_with_tax
FROM orders
WHERE total_amount IS NOT NULL;
```

`AS amount_with_tax` gives the result column a readable name. `*` here is multiplication, not the wildcard for every column. The result type depends on the operand types and the DBMS’s rules; implicit conversions can differ between engines. For example, MySQL may automatically convert a string to a number in a comparison, so a literal with the wrong type can produce surprising results and prevent an index on a string column from being used as expected. For money, choose an exact numeric type and appropriate scale in the schema. When a cast is needed, use an explicit `CAST` and check the engine’s rules. Collation determines string comparison and ordering, while date/time types have their own rules. A query does not erase these schema decisions.

The example only illustrates arithmetic; it does not apply a jurisdiction’s or shop’s tax-rounding policy. Rounding each line before summing can produce a different total from rounding after the sum. The business rule must be stated separately before implementation.

## Check yourself: what changes when a condition changes?

1. **Reverse the two `AND` conditions in the first query. Which order IDs are selected?** 101, 102, 104, and 106. Both conditions still need to be true; their textual position does not require the DBMS to evaluate them in that order.
2. **Remove `total_amount >= 50.00` and select only `customer_id, status`. What changes?** `WHERE status = 'paid'` now keeps orders 101, 102, 104, 105, and 106. Order 105 is kept even though its amount is NULL, because that column is no longer tested. The output has five rows: the C17 pair appears three times, and the C42 pair appears twice.
3. **Use only `ORDER BY customer_id`. Is the result fully ordered?** No. The sample data tells us C17 comes before C42, but the order among C17 rows (and among C42 rows) was not requested. Add `order_id` as the next sort key.
4. **To find orders without a status, can we write `status = NULL`?** No. That expression does not return TRUE; use `status IS NULL`.

The key is that each clause answers a different question: `WHERE` decides which rows remain, the `SELECT` list decides which columns or expressions are returned, `DISTINCT` decides whether repeated values are combined, and `ORDER BY` decides which order is promised. If we calculate those four decisions separately, we do not confuse display order with data or visible row count with the number of original events.

## References

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 11, “Query Languages,” PDF pp. 497–498. This section is set in distributed batch processing; this note keeps only the general principles of high-level query languages and query translation into operations for optimization.
- [PostgreSQL 18: `SELECT`](https://www.postgresql.org/docs/18/sql-select.html), [sorting rows](https://www.postgresql.org/docs/18/queries-order.html), [value expressions and evaluation rules](https://www.postgresql.org/docs/18/sql-expressions.html#SYNTAX-EXPRESS-EVAL-RULES), [comparisons and `NULL`](https://www.postgresql.org/docs/18/functions-comparison.html), [type conversion](https://www.postgresql.org/docs/18/typeconv.html).
- [MySQL 8.4: `SELECT` statement](https://dev.mysql.com/doc/refman/8.4/en/select.html), [working with `NULL`](https://dev.mysql.com/doc/refman/8.4/en/working-with-null.html), [type conversion in expressions](https://dev.mysql.com/doc/refman/8.4/en/type-conversion.html).
