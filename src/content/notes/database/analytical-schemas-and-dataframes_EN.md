---
title: "Data Models for Analytical Queries"
category: "Database"
tags: ["database", "analytics", "data-warehouse", "data-modeling"]
description: "Follow a sale from facts and dimensions into a report to choose the right grain, avoid double counting, and understand where analytical data comes from."
updated: 2026-11-05
translationKey: "database/analytical-schemas-and-dataframes"
---

An order contains three products. If a report asks “how many orders were there?”, should we count one row or three? The answer depends on what each row represents. In a transactional system, one table may have one row for the whole order, while another has one row per product. An analytical model asks questions by date, product, customer, or store. Before choosing columns or writing `SUM`, decide what event one row in the analytical data represents.

We will use the same shop to move from that question to fact tables, dimensions, star and snowflake schemas, derived data, and DataFrames. The goal is not to memorize schema names. It is to know which rows produced a number, where it can be added, and what history is still available.

## One shop, two kinds of workload

When a customer places an order, the application needs to find the product, check available stock, and record the order. An analyst may instead want to total several years of revenue by store, month, and product category. Both questions use the shop’s data, but they create different access patterns.

| Common characteristic | OLTP — transaction processing | OLAP — analytical processing |
| --- | --- | --- |
| Question | What is the current state of this order? | What happened to revenue over several months? |
| Reads | Find one or a few rows by key | Scan many rows, then group or aggregate |
| Writes | Many small actions such as creating orders, changing status, or reducing stock | Load batches or streams of data for analysis |
| Typical users | A backend serving customers or another service | An analyst, data scientist, or product analytics feature |

These columns describe common patterns, not fixed product categories. OLTP often serves short, predefined operations over current state. OLAP often scans history and lets users ask new questions through aggregate queries. A product can support both; what matters is the workload’s actual read, write, and freshness requirements.

If a report scans millions of rows on the same database that accepts orders, it may compete with customer requests for CPU, memory, and I/O. A company may also need to combine data from several operational systems, even though each system’s schema and access controls were designed for its own application. A warehouse therefore receives copies that have been extracted and prepared for analytical queries. ETL transforms data before loading it; ELT loads data first and transforms it inside the warehouse.

A data lake commonly keeps files without requiring one shared relational schema, so an analytics team can choose how to process them. The trade-off is that each consumer must understand the data’s format, quality, and meaning. HTAP aims to serve transactions and analytics in one system, but may still use distinct internal components; it also does not automatically combine data from every source into a warehouse. For the broader context of service, cloud, and system-boundary choices, see [backend requirements and quality attributes](/en/notes/system-design/backend-requirements-and-quality-attributes/).

## Start with the question and the grain of one row

In a transactional schema, `orders` might have one row per order, while `order_items` has one row per product in an order. When we join them, an order with several products appears several times. The SQL aggregation note follows this mistake in detail; here we use the same principle to design analytical data.

Suppose the shop has the following sales. Money is stored in cents to avoid floating-point rounding; `$20.00` is `2000` cents.

| Order | Sale date | Customer | Product | Quantity | Price at sale | Line amount |
| --- | --- | --- | --- | ---: | ---: | ---: |
| O101 | Oct 1 | C1 | A | 2 | $10.00 | $20.00 |
| O101 | Oct 1 | C1 | B | 1 | $30.00 | $30.00 |
| O102 | Oct 2 | C1 | A | 1 | $12.00 | $12.00 |
| O103 | Oct 2 | C2 | B | 2 | $30.00 | $60.00 |

State the **grain** explicitly: one row in this dataset represents **one product in one order at the time of sale**. So O101 has two rows; `COUNT(*)` on this dataset counts four product lines, not four orders. The repeated `order_id` is correct for the chosen grain.

A different grain could also be right. If we only need the final amount of each order, we could create a dataset with one row per order: O101 is $50, O102 is $12, and O103 is $60. But that dataset no longer tells us how O101 split between products A and B. Choose the grain from the questions you need to answer, then check that the source has enough information to create each row.

Do not start with “how many columns should this table have?” Answer these questions first:

1. Does one row represent an order, an order line, a payment, a return, or an inventory snapshot?
2. When did the event happen, and which time zone determines its reporting date?
3. Which key identifies one event at this grain?
4. Do we need to analyze by who, what, where, when, or which group?
5. Which numbers were recorded at the event, and which must be calculated from other rows?

If two people use the same table but answer the first question differently, they can produce two syntactically valid numbers that do not mean the same thing.

## A fact table records events; dimensions describe who and what was involved

A **fact table** stores events at the grain we chose. A product sale can point to a customer, product, date, and store, while keeping measurements such as quantity and money. Foreign keys connect the event to descriptive tables.

A **dimension table** contains descriptions that let us ask questions by group: product name, brand, category, customer segment, store region, or date attributes. A row in `dim_product` might describe one kind of product; many sales rows point to that product dimension. From the fact toward the dimension, this is usually a many-to-one relationship.

```mermaid
flowchart TB
    sales["fact_sales_line<br/>one row = one product in one order<br/>order_id, quantity, net_cents"]
    date["dim_date<br/>day, month, quarter, holiday"]
    product["dim_product<br/>SKU, name, brand, category"]
    customer["dim_customer<br/>customer, segment, region"]
    store["dim_store<br/>store, city, area"]
    sales -->|date_key| date
    sales -->|product_key| product
    sales -->|customer_key| customer
    sales -->|store_key| store
```

For this example, the fact table has four rows at the grain “one order line.” `dim_product` has two products, A and B; each sales row connects to its product through `product_key`. `dim_date` might contain weekday, month, quarter, and holiday flags. Keeping holiday information in the dimension means reports do not need to derive every calendar attribute in each query.

A fact table does not have to contain only numbers. `order_id` can stay in the fact table to find the original order or count distinct orders, even though it is not a separate dimension. Facts commonly keep foreign keys and event identifiers as well as **measures**—numbers with business meaning. `quantity` and `net_sales_cents` are measures; `product_key` is a key used for grouping, not a revenue measure.

Fact tables can be very wide because each row keeps many keys and measures; dimensions can also be wide because they store names, categories, and metadata useful for many questions. The number of columns that need to be read depends on the query. How a database reads a few columns from a wide table is the subject of the next analytical-storage note.

A fact table often records individual events because that leaves more flexibility for future questions. The tradeoff is that the event table can become very large. If we keep only a monthly total, we may later be unable to determine which order produced it or which promotion affected each product.

This dimensional layout is commonly called a **star schema**: the fact table sits in the center, with dimension tables around it. The links look like rays from a star. Many analytical queries can start from the fact, filter or group by dimensions, and then aggregate measures.

## Star and snowflake schemas trade repeated attributes for more joins

Suppose `dim_product` stores SKU, product name, brand, and category in one row. A report can join the fact to `dim_product`, then group by brand or category. This is a relatively flat dimension commonly found in a star schema.

In a **snowflake schema**, a dimension is split further. `dim_product` might store `brand_key` and `category_key`; brand information goes in `dim_brand`, and category information goes in `dim_category`. Each brand has one row instead of repeating its name across many products. This normalizes the dimension further, but queries require more joins and their authors must understand more relationships.

| Design question | Star | Snowflake |
| --- | --- | --- |
| Where is the brand description stored? | In the product dimension | In its own brand table, referenced by the product |
| What does it favor? | Readability and fewer joins for analysts | Less repeated description data and clearer shared groups |
| What should we weigh? | Dimensions may be wide and repeat attributes | More joins and more relationships to understand |

There is no rule that “star is always faster” or “snowflake is always smaller” for every database. A star is often easier for analysts to use; actual benefits depend on the row counts, queries, optimizer, and engine storage. Choose based on workload, dimension quality, and how clearly the needed questions can be expressed.

An order with several products also needs an explicit representation. At order-line grain, the same `order_id`, customer, store, and time can appear on several rows; each row has its own product and quantity. If the fact table keeps one row for the whole order but still needs product-level analysis, we must split or recompute measures at the product level. We cannot store one product key for an order with several products and expect correct product analysis.

## Choose measures so that aggregation keeps their meaning

For the four sample rows, total sales are:

~~~text
$20 + $30 + $12 + $60 = $122
~~~

This is **sales by line item**, assuming canceled orders have been removed and line amounts already apply the shop’s discount rule. The `quantity` values sum to 6. But there are 4 fact rows, 3 orders, and 2 customers. Each count answers a different question.

| Question | Calculation from order-line facts | Sample result |
| --- | --- | ---: |
| How many product lines were sold? | `COUNT(*)` | 4 |
| How many orders were placed? | Count distinct `order_id` values | 3 |
| How many customers purchased? | Count distinct `customer_id` values | 2 |
| Total line revenue? | `SUM(net_sales_cents)` | $122.00 |
| Total number of products? | `SUM(quantity)` | 6 |

The grain changes when we summarize. These are different datasets, even if all are produced from the same four sales:

| Dataset | One row represents | Rows in this example | Detail retained |
| --- | --- | ---: | --- |
| `fact_sales_line` | One product line in one order | 4 | Product, quantity, and line amount |
| `sales_by_order` | One order | 3 | Total per order; product-line breakdown is gone |
| `sales_by_date` | One business date for this store | 2 | Daily total and order count; order and product detail is gone |

Each grouping discards distinctions that are no longer represented by a column or key. Once the four lines are reduced to two daily totals, we cannot recover which product contributed to one day’s total from that summary alone.

Some measures can be added across several dimensions. Line revenue can be added by product, store, or date when its definition is consistent, each fact appears only once, and returns are handled explicitly. Quantity is also usually additive.

But not every number can be added. **Distinct customers** across two days cannot always be calculated by adding each day’s distinct count: C1 bought on both days, so `1 + 2` would be 3 even though only two customers purchased over the whole period. **Ratios** and **averages** should not be added or averaged across groups without considering their sizes. They must be computed from the right numerator and denominator.

For example, average order value (AOV) is not the average of four order lines. We need total revenue divided by the number of orders:

~~~text
Correct: $122 / 3 orders = $40.67 per order (rounded to cents)
Wrong if averaging days equally: ($50 / 1 order + $72 / 2 orders) / 2 = $43.00
~~~

On day one, O101 has $50 in sales and one order. On day two, O102 and O103 have $72 in sales and two orders, so that day’s AOV is $36. The unweighted average of $50 and $36 is $43. But the whole period has one order on day one and two on day two; add revenue, add order counts, then divide to get about $40.67. If we store daily AOV and later combine it into a monthly AOV, we must also keep daily revenue and order count, or calculate again from the fact table.

Inventory balance shows another kind of measure: balances can be added across products at one point in time, but not across consecutive days to get “inventory during the period.” That is a **semi-additive** measure: it can be added across some dimensions, but not all. To ask for “inventory at month end,” choose the final snapshot according to an explicit rule.

Before naming a metric, write down its definition:

- **Source grain:** one order line or one order?
- **Scope:** which statuses count; how are cancellations, returns, tax, and discounts handled?
- **Time:** use order time, payment time, or delivery time; which time zone defines the date?
- **Numerator and denominator:** which valid orders does AOV divide net sales by?
- **Missing data:** do `NULL`, unknown, no row, and zero mean the same thing?
- **Duplicates:** can an event be retried or corrected, and which key identifies it?

Two dashboards that both say “monthly revenue” but handle returns, time zones, or order status differently are presenting different metrics. Storing a precomputed number does not store the meaning users expect from it.

## Do not join facts at different grains and immediately add them

Dimensions often join one fact to exactly one matching dimension row. But two fact tables can record events at different grains. Suppose `fact_order` has one O101 row with a $5 delivery fee, while `fact_sales_line` has two rows for its two products. Joining them only by `order_id` produces two result rows: the $5 fee appears twice. Summing delivery fees after the join reports $10 for that order.

The fix is not to add `DISTINCT` mechanically. We must know each table’s grain. If we need product revenue and delivery fees by store, aggregate each fact to a common grain—such as one row per order—before joining, or use the fact table appropriate for each metric. If a historical dimension has several versions for the same customer or product, the join must select the one valid at the event time. Joining two versions multiplies a fact just like joining at the wrong grain.

`COUNT(DISTINCT customer_key)` may be correct for a particular query, but it does not make the measure additive across smaller groups. Calculate at the source grain or retain the numerator and denominator needed for a correct rollup. The SQL aggregation note explains in detail how a `JOIN` multiplies rows; the broader rule here is: **check the row count after each join against the grain required by the metric**.

## History must answer “then” or “now”

A fact often records an event that happened: quantity sold, price charged, customer, and time. The current catalog price may not be the price a customer paid. So a fact should keep the measure at the time of the event when that is needed for analysis, rather than recalculating past sales from a current price that has changed.

Dimensions also contain history. Imagine product A moves from the “home goods” category to “gifts.” If last year’s report uses today’s category, the whole history may move between groups. These are two different questions:

- “What were last year’s sales, classified using today’s catalog?”
- “What were sales at the time, using the category that applied then?”

One model may keep only current values; another may keep dimension versions with effective times so a fact points to the version that applied when the event occurred. A dimension key can be a warehouse-generated surrogate key, while a SKU or customer number is a natural key from the source. If a product has several historical versions, each version needs an identity that lets the fact select the right one. The important thing is to choose deliberately. We also need rules for corrections: a late event, refund, or incorrectly entered transaction can change derived data.

Event-level facts preserve detail and are easier to reaggregate for new questions, but the table grows. A summary table is smaller and can answer some queries faster, but it keeps only the grain and dimensions already chosen. If a later question needs a dimension the summary omitted, we must return to the detailed source or we cannot produce that answer.

## Denormalize to serve the analytical workload

Transactional systems often normalize data so one fact has a clear place to update. For example, a brand name is stored once and products reference that row. If the name changes, we do not have to update thousands of product rows. For analytical queries, dimensions are often made wider or flatter so reports are easier to read and need fewer joins.

**Denormalization** means storing repeated or precomputed data to make a group of queries more convenient. A star schema already denormalizes a dimension to some extent; a **one big table (OBT)** goes further by copying dimension attributes into each fact row, essentially storing the result of the joins in advance. OBT uses more space and may repeat attributes many times, but some queries become simpler and may need fewer joins.

That is why transactional and analytical models may differ. OLTP often needs both reads and updates to respond well; keeping each fact in one place avoids coordinating several copies on every write. An analytical warehouse commonly loads in batches and mainly serves read queries, so it may accept extra storage in exchange for fewer joins in reports. JOINs in a normalized model can still be fine at small to moderate scale; as data and workload grow, their cost can change substantially. Measure on the actual engine and queries instead of concluding that a star schema is always faster.

In a data warehouse, historical facts often change less than transactional state, so some consistency and write costs of repeated attributes may matter less. But “history never changes” is only a common assumption, not a law: incorrect values can be corrected, events can arrive late, and dimensions can be reclassified. When source data changes, we need to know which derived tables must be updated or rebuilt and how long readers may see old data.

Evaluate the design against its workload: which queries are frequent, which dimensions they need, total fact volume, update rate, required freshness, and recomputation cost. This does not mean converting every OLTP table into an OBT, nor does it mean a warehouse must use the same normalized schema as a transactional system. The models serve different kinds of work.

## Warehouses, derived data, and the source of truth

An analytical warehouse commonly receives a copy of data from operational systems, then transforms that copy into a schema suited to reporting. The warehouse is therefore often a **derived data system**: it can be rebuilt from an authoritative source, even though in practice it is important and used every day. “Derived” describes where the data came from, not how valuable it is.

Separating the analytical warehouse from an operational database can keep a query that scans millions of rows from affecting order requests, while also bringing together data that lives in several systems. The copy is often extracted, transformed, and loaded into the warehouse—the process called ETL; some designs load first and transform later, called ELT. Here we focus on the schema and meaning of the transformed data, not on operating the pipeline.

This raises questions that need clear answers:

- Which source determines the official order, price, and payment status?
- Is the warehouse updated continuously or on a schedule; how stale may a report be?
- If a source transaction changes, which facts and metrics must change?
- If a summary table is lost, is enough source data and logic available to rebuild it?
- What “as of” time and metric-definition version does a dashboard show?

Indexes, caches, summary tables, and materialized views can all be derived data. They trade extra storage and update work for faster reads or a more useful view. Here we only need to distinguish authoritative data from derived copies; incremental updates, view refresh, and keeping up with changes are covered separately.

## A DataFrame and a matrix are ways to represent and transform data

A **DataFrame** looks like a table: it has rows, columns, and operations for selecting, filtering, grouping, aggregating, or joining another DataFrame. These operations feel familiar because they resemble relational operations, but that does not mean every DataFrame API supports only database-like operations; many libraries add their own transformations. A common difference is that DataFrames are controlled through a sequence of API calls, while SQL describes the desired result and lets the database choose how to produce it.

A DataFrame is a data-processing model or API. By itself, it does not say where data is durably stored, which transactions or constraints exist, or how fresh a copy is. It may be a working copy loaded from a database; some systems also provide their own DataFrame execution engine. Do not assume every DataFrame lives in memory or that every operation runs immediately: execution may be eager or lazy depending on the system. When data leaves the database, account for transfer volume, memory, data types, and guarantees the database no longer provides.

Similar-looking APIs do not imply the same ordering or execution. A local DataFrame usually has an index and row order; a distributed DataFrame generally has no default global order. If the result must be stable, request an explicit sort by key instead of relying on incidental order after partitioning or a shuffle. Pandas commonly executes an operation when it is called; Spark may collect API calls into a query plan, optimize it, and run it later. When moving local code to a distributed engine, check ordering, eager versus lazy behavior, how much data is pulled to the client, and where each operation actually runs.

A matrix is a numeric array with rows and columns. A ratings table can be transformed into a matrix: each row represents a customer, each column a product, and each cell a rating. A relational table stores the customer–product pairs that have ratings; a matrix may have many positions without values. “Not rated” does not automatically mean a score of zero. Filling a blank cell with zero adds an assumption to the data.

| Representation | What does a row or cell mean? | What is it useful for? | What question must be preserved? |
| --- | --- | --- | --- |
| Relation `(customer_id, product_id, rating)` | One customer’s rating of one product | Recording existing pairs, filtering, and grouping by keys or columns | Does a missing pair mean “not rated” or “does not exist”? |
| Customer × product matrix | One position represents one customer–product pair | Transforming numeric data for operations across rows or columns | What does a missing cell mean, and how large and sparse is the matrix? |
| DataFrame | Rows and columns that an API can process | Exploring and transforming data through a sequence of operations | Where is it, when does execution occur, and how current is the copy? |

When a relation is transformed into a matrix, a new category value may add another column; a wide matrix can be sparse because most combinations have no data. Its useful storage and operations then differ from a regular event table. We do not need to study a framework or model algorithm to understand this boundary: ask which structure the data preserves, what missing values mean, and whether the transformation preserves each metric’s meaning.

For a small, known set of categories, we can create one indicator column for each value. For example, `comedy`, `drama`, and `documentary` each get a 1 when a movie belongs to that genre and 0 otherwise. If a movie can have several genres, several columns can be 1; that representation is more precisely called *multi-hot*. This encoding turns categories into numeric columns, but it does not make missing data equal to zero: “genre unknown” differs from “not in this genre.” If the category set changes or an unfamiliar value appears, the schema and handling rule need to be defined.

Not every multidimensional dataset should be forced into an ordinary row-and-column table. A specialized array database can store and query geospatial rasters, medical images, or astronomical images. Time-series data such as asset prices or trades also has its own shape and time-oriented queries. These are examples of models suited to particular data shapes; this section does not explain how each database is implemented.

## Check a report before trusting the number

Suppose a dashboard shows AOV of $50 and $36 for two days, then reports $43 for the month. Trace the data:

1. The fact grain is one row per product in an order; there are four product rows.
2. Total revenue is $122, and there are three orders.
3. Monthly AOV should be `$122 / 3 = $40.67`, not the unweighted average of the two daily AOVs.
4. If we join an order-grain table with delivery fees, avoid multiplying each fee by the number of product lines.
5. Check canceled orders, returns, time zone, and warehouse freshness before calling $122 “monthly revenue.”

Try these questions:

- If one fact row represents one product in an order, does `COUNT(*)` count products or orders? It counts order lines; counting orders needs a calculation using `order_id` and a definition of a valid order.
- Why might adding daily distinct-customer counts not give the distinct count for the whole week? A customer can appear on both days.
- When might a snowflake be preferable to a flat dimension? When separating shared attributes and maintaining repeated values is more valuable than the simpler joins of a star; weigh the extra joins and workload.
- A three-year report is slowing down order entry. Why might moving the report to a warehouse help, and what must the team manage in return? A warehouse separates large scans from transaction requests and can combine several sources; in return, the team must maintain the copy, ETL/ELT process, and data freshness.
- Why should a blank matrix cell not automatically become zero? Because “no row” may mean unknown or not yet observed, not a measured zero.
- Can a summary table answer a question along a new dimension? Only if it kept the needed grain and dimensions; otherwise, return to the detailed source.

A good analytical schema does not start with a star diagram. It starts with a definition that can be checked: what one row means, which measures can be added, which dimensions describe the event, how to interpret history, and which source can recreate the number.

## References

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition: Chapter 1, “Operational Versus Analytical Systems,” “Characterizing Transaction Processing and Analytics,” and “Data Warehousing,” PDF pp. 27–35, including Table 1-1 and Figure 1-1; Chapter 3, “Stars and Snowflakes: Schemas for Analytics,” PDF pp. 101–103; “DataFrames, Matrices, and Arrays” and the summary of analytical models, PDF pp. 129–132; Chapter 11, “DataFrames,” PDF p. 499. Operating pipelines, machine-learning techniques, processing frameworks, data-lake formats, and event-broker pipelines are outside this note.
- The arithmetic examples are calculated from the four sample rows; they are not query results run on a specific database.
