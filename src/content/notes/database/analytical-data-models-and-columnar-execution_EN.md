---
title: "Columnar Storage and Analytical Query Execution"
category: "Database"
tags: ["database", "analytics", "columnar-storage", "query-execution"]
description: "Follow a SUM query across a wide fact table to see how databases read, encode, sort, and process columns; why this fits analytics and why single-row updates still have a cost."
updated: 2026-11-05
translationKey: "database/analytical-data-models-and-columnar-execution"
---

A report query may read hundreds of millions of transactions but need only the sale date and amount. If the database pulls customer names, email addresses, locations, notes, and dozens of other attributes into memory just to calculate a sum, most of the data it reads will be discarded. Columnar storage starts with a simple question: how can a query fetch only the values it needs?

The previous note chose a fact grain and a fact/dimension model. This one follows a wide fact table into disk blocks, batch filtering, write costs, and stored aggregates. We will trace a yearly revenue query step by step.

## One table, two ways to lay out its values

Suppose a fact_sales table has 100 columns: sale date, product, store, quantity, revenue, customer, and many other attributes. This query needs only the date and the sale amount:

~~~sql
SELECT SUM(net_amount_cents)
FROM fact_sales
WHERE sale_date >= DATE '2024-01-01'
  AND sale_date <  DATE '2025-01-01';
~~~

If the table has 10 million rows, the date predicate still needs to examine a large number of records. What matters is how wide each record is and which parts the database must read.

| Layout | Values that sit near one another on disk | What a broad query needs to do |
| --- | --- | --- |
| Row-oriented | The columns of one transaction sit together | Read pages containing many rows, often bringing in unused columns |
| Column-oriented | Values from the same column sit together | Read the selected columns across many rows |

With a row-oriented layout, part of the data may look like this:

~~~text
[row 1: date, product, amount, customer, email, address, ...]
[row 2: date, product, amount, customer, email, address, ...]
~~~

A column-oriented layout groups values by attribute:

~~~text
sale_date:         [01-03, 01-17, 12-31, 01-01, ...]
net_amount_cents:  [1000, 1500,  800,  2000, ...]
customer_email:    [a@..., b@...,  c@..., d@..., ...]
~~~

The positions in different columns still represent the same row: the 23rd value in sale_date belongs to the same transaction as the 23rd value in net_amount_cents. So when the database needs a full record, it must combine values at matching positions.

A rough calculation shows why a broad scan can benefit. Assume the query must scan all 10 million rows, with no blocks skipped. If a full row of 100 attributes takes about 900 bytes, while the two needed columns take about 16 bytes per row in total (8 bytes each before compression), then:

~~~text
read full rows:   10,000,000 × 900 bytes ≈ 9 GB
read two columns: 10,000,000 × 16 bytes  ≈ 160 MB
~~~

This compares logical sizes before compression. It is not a benchmark result or an exact I/O count for any engine. Headers, pages, indexes, compression, caching, filters, and block layout all matter. For a lookup of one order by key, a row-oriented index may jump straight to a few pages; scanning hundreds of millions of column values would waste work. The query pattern determines which layout fits.

## Columns are divided into blocks and keep a shared row order

A database does not have to write a column containing billions of values as one unbounded run. It commonly divides data into blocks containing thousands or millions of rows. Within each block, values for each column are stored separately, while their positions remain aligned.

~~~text
fact_sales table
  row group 1: rows 1–1,000,000
    sale_date:         1 million values in row order
    net_amount_cents:  1 million values in row order
    product_key:      1 million values in row order
  row group 2: rows 1,000,001–2,000,000
    ...
~~~

When a query asks only for date and amount, the engine can skip customer_email and unrelated columns. This step is often called **column pruning**: removing unneeded columns from the read path. Listing two columns in SELECT alone does not prove that the database will read only those two columns; the query plan and storage format determine what actually happens.

Blocking also creates an opportunity to skip entire groups of rows. If the data is sorted by date, a group containing only 2022 cannot answer a predicate for 2024. The engine can skip the group without reading every value. Some formats and engines store metadata such as each group’s minimum and maximum values; DuckDB calls this type of metadata a zonemap. If values inside a block are scattered, the min/max range may span almost the entire domain and fail to skip any group. Pruning depends on the data distribution, not only on whether the table is columnar.

Do not confuse **column-oriented storage** with the **wide-column/column-family** model. A column store groups values for one attribute across many rows for analytical scans. A wide-column database may give each row a different set of columns and keep the values of one row together; despite “column” in the name, that is not the analytical column layout. Bigtable, Accumulo, and HBase are examples of the wide-column model cited by DDIA.

Columnar storage is also a physical layout; the logical data does not have to be a flat relational table. A format such as Parquet can represent nested documents by separating fields into column paths and retaining information about optional and repeated fields. The question is how the engine represents and reconstructs the values, not whether the source began as a SQL table.

## Encode repeated patterns within each column

A column usually contains values of one type and has its own repetition patterns. A category column may contain “fruit” millions of times; a sorted date column may keep the same date in a long run. Encoding values before general-purpose compression can exploit these patterns.

**Dictionary encoding** builds a dictionary of distinct values and stores a small code instead of repeating each full string. For example:

| Original value | Code |
| --- | ---: |
| fruit | 0 |
| candy | 1 |
| drink | 2 |

The sequence fruit, fruit, candy, drink, fruit becomes codes 0, 0, 1, 2, 0. Three distinct values need only 2-bit codes instead of repeated strings. But the dictionary also takes space. If nearly every value is unique, codes do not help; the format can fall back to another representation. The Parquet specification describes a dictionary per column chunk and allows fallback to plain encoding when the dictionary grows too large.

**Run-length encoding (RLE)** stores a value and the length of its consecutive run:

~~~text
fruit, fruit, fruit, fruit, candy, candy
→ (fruit, 4), (candy, 2)
~~~

The longer the repeated runs, the more effective this is. A date column sorted by date often creates long runs; a random identifier column may have no meaningful runs.

A **bitmap** represents a value with bits that show which rows have that value. For category:

~~~text
row:       1 2 3 4 5
fruit:     1 1 0 0 1
candy:     0 0 1 1 0
~~~

A predicate category = fruit OR category = candy can combine the two bitmaps with OR. A predicate year = 2024 AND category = fruit can combine the year mask and category mask with AND. This works because the kth bit in each column still refers to the same row k. Bitmaps often need additional compression because they may contain many zeros; RLE or block encoding can represent sparse or repeated runs more compactly.

If a column has `n` distinct values, we can build one bitmap per value: bit `k` is 1 when row `k` has that value. A retail table may have billions of rows but only about 100,000 distinct product keys; each bitmap records where one key appears in the same row order. For example, `product_sk IN (31, 68, 69)` loads the three matching bitmaps and ORs them. `product_sk = 30 AND store_sk = 3` loads the product and store masks and ANDs them to find rows matching both conditions.

When a bitmap contains long runs of zeros, it is sparse and can be compressed by storing counts of consecutive zeros and ones. Roaring bitmaps are one example of a representation that can switch between bitmap forms, choosing the more compact one for the data at hand. Bitmap combinations can also answer set-intersection questions, such as finding users followed by both X and Y. These examples depend on an important condition: the same bit position must continue to refer to the same row in every bitmap being combined.

These methods **encode** the values; a storage format may then apply a byte compression codec. They do not guarantee a fixed compression ratio. Cardinality, randomness, data types, sort order, and block size all matter. Reading fewer bytes may also require more decoding, so the database balances I/O, CPU, and memory.

## Sort complete rows to help filtering and compression

Sorting each column independently would put the date at position 1 from transaction A beside the amount at position 1 from transaction B. The relationship between attributes would be lost. A column store therefore sorts **whole rows** by one or more keys, then writes the values of each column in that shared sorted order.

For example, if reports commonly filter by date and then group by product, the system may sort by sale_date first and product_key second. Then:

1. Rows from 2024 may occupy a smaller region.
2. Groups that do not overlap the requested date range can be skipped.
3. Repeated dates sit together and may compress well with RLE.
4. Products sold on the same day sit closer together, which can help some grouping operations.

This order favors some queries, not all. If users often query by customer_id but the data is ordered by date, each group may still contain many different customers. No single sort key serves every filter perfectly. Choose based on common workload and measure it against real data.

The first sort key often has the best chance to form long repeated runs, so it may also compress best with RLE. A second key orders only rows tied on the first; keys further down the order often have fewer long runs. Sort-key order therefore affects both pruning and compression. Choose keys for common queries, but do not assume later keys will compress as well as the first.

### Coarse partitions and ordering within them

Warehouses also divide data into regions to avoid scanning unnecessary parts, but products name and control those regions differently. A **partition key** often determines which broad region contains a record; **clustering columns** determine how data is ordered within a region. These names do not mean the same thing as logical shards assigned to nodes: this is an analytical storage layout for skipping reads, while the exact physical placement depends on the engine.

| DDIA example | Broad division | Organization or tuning within it |
| --- | --- | --- |
| BigQuery | The partition key determines the partition containing a record | Cluster columns determine how records are ordered within that partition |
| Snowflake | The system assigns records to micro-partitions automatically | Users can define a clustering key |
| Delta Lake | Partition assignment can be manual or automatic | It supports clustering keys to organize data |

Partitioning helps the engine skip regions that do not match a condition; clustering can improve range scans, filtering, and compression by placing related values near one another. The benefit depends on the workload and how the data is organized; the word “cluster” does not guarantee that every query reads less. Names and details vary by product and version, so treat these as examples from the cited DDIA edition, not a complete description of each warehouse’s current behavior.

## Follow one batch from filter to SUM

Suppose a batch contains four transactions:

| Position | Year | Category | Amount, cents |
| ---: | ---: | --- | ---: |
| 1 | 2024 | fruit | 2000 |
| 2 | 2024 | candy | 3000 |
| 3 | 2025 | fruit | 4000 |
| 4 | 2024 | fruit | 1500 |

The query wants fruit in 2024. The engine can build a mask for each column predicate:

~~~text
year = 2024:            [1, 1, 0, 1]
category = fruit:       [1, 0, 1, 1]
AND:                    [1, 0, 0, 1]
selected amounts:       [2000, 1500]
SUM:                    3500 cents
~~~

~~~mermaid
flowchart LR
  D["sale_date block"] --> F["Filter year: 1 1 0 1"]
  C["category block"] --> G["Filter fruit: 1 0 1 1"]
  F --> X["AND: 1 0 0 1"]
  G --> X
  X --> S["Select net_amount_cents, then SUM"]
  A["amount block"] --> S
~~~

This is a simplified picture of a vector or batch operator: instead of calling an interpreter for each row, the engine passes many values of the same type through a filter or aggregation operator. A query plan commonly consists of operators such as scan, filter, join, and aggregate. Their order and execution location still affect the cost.

In a sharded warehouse, an analytical query often reads from many shards in parallel, then aggregates or joins their partial results. This can use the processing capacity of multiple machines, but it does not remove the cost of sending the query, waiting for slow shards, or combining results. That differs from an OLTP query with a known partition key, which may route directly to one shard.

Another implementation can **compile the query**. The engine generates specialized code for the query, compiles it to machine code, then runs it over the loaded data. Just-in-time compilation (JIT) can remove some repeated interpretation work, but compilation also takes time. For a query that processes very few rows, startup work may not pay off; for a large scan with repeated calculations, it may.

Vectorized execution and compilation are different implementation approaches in the book, not a promise that every database must choose exactly one. Either way, an engine can benefit from sequential memory access, tight loops, fewer unpredictable branches, parallelism, and operating on compressed data directly when possible.

**SIMD** means *single instruction, multiple data*: one CPU instruction applies the same operation to several numeric values in hardware lanes. The word “vector” here means a batch of values that can be processed together; it does not mean a vector embedding used to represent the meaning of text or images. An engine can use SIMD only when the data type, representation, and hardware allow it; not every operator becomes a SIMD instruction.

## Faster reads come with update costs

A column store is well suited to writing a large batch. But inserting one row into the middle of an already sorted and compressed file can require rewriting a lot of data after the insertion point. Updating one value can also touch several column chunks, metadata, and supporting indexes.

A common approach is to keep recent changes in a row-oriented write area, often a sorted in-memory store, then merge them in batches into compressed columnar files. Durability for the new writes depends on the system design:

~~~text
INSERT / UPDATE / DELETE
          ↓
small row-oriented delta area for fast writes
          ↓ when enough data has accumulated
merge + sort + encode/compress
          ↓
new column files or row groups
~~~

A query must see both old data in the files and recent changes in the delta area; the engine combines them so users do not have to know there are two storage locations. During a merge, the system creates new segments and publishes corresponding metadata. If column files are written as immutable batches, object storage can suit those files; the query engine still needs to know which snapshot is published and combine stored segments with the recent delta. Batching lowers repeated write work, but can complicate freshness, deletes/tombstones, temporary space, and reads that must reconcile several segments. DDIA names Snowflake, Vertica, Apache Pinot, and Apache Druid as examples of systems using this kind of organization; these are examples from the book, not descriptions of each product's current configuration.

So it is not accurate to say that a column store is “read-only” or cannot handle updates. Ask whether the workload has many scans and bulk loads or many single-row updates; how much update latency is acceptable; and whether merge work is included in the total load.

## Keep results with materialized views and data cubes

A **virtual view** is a name for a query: when it is read, the engine expands it into the underlying query and computes the result. A **materialized view** stores the query result as actual data so it can be read faster later. Faster reads cost storage and maintenance work.

This note focuses on why we store results and which questions fit pre-aggregation. To follow each insert, update, delete, and the way a join changes a stored result, continue with the [note on maintaining materialized views with deltas](/en/notes/database/materialized-views-and-incremental-maintenance/). That note also distinguishes a full refresh from incremental maintenance; they are different update methods.

The analytics section of DDIA puts two query patterns side by side. **Pre-aggregation** prepares a mart or cube for questions that recur; in return, the result must be refreshed on a schedule or through an update mechanism. An **ad-hoc query** is run by an analyst to answer a new question, inspect the result, and decide what to ask next; response time still matters during this exploration. A warehouse often balances both patterns.

Suppose many dashboards repeatedly need sales by day and product. Instead of scanning the entire fact table each time, we can store a result grouped by those two dimensions. A **data cube** generalizes this idea: each cell stores an aggregate for a combination of dimensions, such as date × product. We can further sum along each row to remove the date dimension, or along each column to remove the product dimension.

~~~text
detailed facts: date, product, store, customer, amount...
                              ↓ aggregate
cube: date × product → total amount
                              ↓ roll up by product
total amount by product, with date removed
~~~

When source data changes, the stored result must also be updated, marked stale, or recomputed. The exact refresh method depends on the database and its update model; incremental maintenance is covered separately. The number of possible combinations can grow quickly as dimensions are added, so there is no need to precompute every possible slice. For example, a cube grouped only by date and product cannot answer exactly how much revenue came from products priced above $100 if price was not kept as a dimension or a suitable measure. Data warehouses therefore usually retain the original event data; a cube speeds up some queries but cannot replace the flexibility of detailed data.

As with grain and measures, aggregation must preserve the meaning of each number. Revenue may be rolled up across appropriate dimensions; distinct-customer counts or averages cannot be added casually unless enough information is retained to recompute them correctly.

## What does a cloud warehouse separate?

A SQL interface does not reveal whether the underlying layers are combined or separated. In a cloud analytical warehouse, distinguish at least four components:

| Component | Question it answers |
| --- | --- |
| Query engine | Where are SQL parsed, planned, and executed as scans, filters, joins, and aggregates? |
| Storage format | How are rows and columns encoded into files, pages, or blocks? |
| Table format | Which files make up a table, and which schema or snapshot is visible? |
| Catalog | Which tables exist in the database, and what are their names and metadata? |

A Parquet file is an example of a columnar storage format; files of this kind are commonly immutable after they are written. To represent inserts or deletes as table changes, a table format defines which files belong to the table, along with the schema and published snapshot. A catalog manages information that lets a query engine find tables and schemas. Some table formats also define time travel, garbage collection, or transactions; those capabilities depend on the format and engine and do not appear automatically because a file is Parquet. These layers relate to one another, but they are not the same thing. Not every database has to use exactly these four separate components.

A SQL product that supports both transactions and analytics (HTAP) does not necessarily use one shared storage and execution path. DDIA notes that one SQL interface can lead to two different storage/query engines inside. A shared interface does not prove that both workloads have the same physical characteristics.

When files live in object storage and the query engine runs in a separate compute layer, storage capacity and query resources can be adjusted more independently. In return, queries read data through shared storage, metadata must identify the correct snapshot, and transferred bytes still have a cost. An architecture that combines data on object storage, table metadata, and analytical query capabilities is often called a lakehouse. ETL organization, batch frameworks, and data pipelines are outside the scope of these Database notes.

## Choose a layout from the workload

| Main workload | Row-oriented layouts often help when | Column-oriented layouts often help when |
| --- | --- | --- |
| Writes | Adding or changing a small record with a fast response | Loading a large batch that can be encoded and sorted afterward |
| Reads | Fetching one or a few complete records by key | Scanning many rows while reading only a few attributes |
| Data | Transaction records whose columns are read together | Wide facts and reports that filter and aggregate a few columns |
| Cost to consider | Broad scans may carry along unneeded data | Single-row updates, row reconstruction, and segment maintenance |

These are trends, not fixed laws. A system may combine a row store for recent changes with a column store for merged data; some products also expose multiple engines through one SQL interface. Check the query plan, bytes read, CPU, memory, refresh time, update throughput, and user-visible freshness. “Columnar is faster” means little unless we say which query, compared with which layout, and which work was measured.

## Check an analytical query yourself

A report sums revenue for 2024 from a table with 100 columns and hundreds of millions of rows:

1. The query needs at least sale_date to filter the year and net_amount_cents to sum.
2. A columnar layout avoids reading customer or note columns if the plan and format support column pruning.
3. If data is split into time-based row groups, groups outside 2024 may be skipped. Well-ordered data makes min/max more useful; scattered dates can weaken pruning.
4. Dictionary, RLE, or bitmap encoding helps when a column repeats or has suitable cardinality; nearly random values may not compress well.
5. Batch operators or compiled code reduce CPU overhead, but the engine must still read and decode the values it needs.
6. Updating one row in a compressed file is not the same cost as a small transaction in a row store; the system may write to a delta and merge it later.

Explain which step saves bytes, which step saves CPU, and when sorted data may still require reading many blocks. If the answer is only “because the database stores columns,” we have not explained the mechanism.

---

## Sources

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, PDF pp.159–169: cloud warehouse components; columnar storage, bitmap/RLE compression, sorting, batch writes, compilation/vectorization, materialized views, and data-cube limits; Chapter 7, PDF pp.286, 292: warehouse partitioning/clustering and analytical queries across shards.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 11, PDF pp.501–502: lakehouse metadata, pre-aggregation, and ad-hoc analytical queries; this note keeps only the database material.
- [Apache Parquet specification: Encodings](https://parquet.apache.org/docs/file-format/data-pages/encodings/): dictionary, RLE/bit-packing, and fallback behavior in Parquet.
- [DuckDB 2.0: Indexing and Zonemaps](https://duckdb.org/docs/2.0/guides/performance/indexing): a product-specific example of min/max pruning by row group and the effect of data ordering.

