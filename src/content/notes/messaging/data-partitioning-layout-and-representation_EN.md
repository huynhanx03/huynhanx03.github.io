---
title: "Choosing Data Layout and Representation for Queries"
category: "Messaging"
tags: ["messaging", "data-pipelines", "partitioning", "data-layout", "analytics"]
description: "Follow a date-and-customer query to see how partitions, buckets, sorting, metadata, materialization, manifests, and normalization address different costs."
updated: 2026-11-25
translationKey: "messaging/data-partitioning-layout-and-representation"
draft: false
---

A retailer may write billions of orders over several years, while the operations report each morning needs only the total for one date and one customer. If every run lists every file, reads every row, and filters afterward, most of that work contributes nothing to the result. We can arrange data so a query skips irrelevant regions, but each arrangement has a cost when writing, updating, storing, and serving other queries.

When a job slows down, adding CPU or memory is often a quick response, but the cost rises with the extra resources. Layout design works ahead of time: place data around common queries so each read processes less. This trades some write and data-management work for shorter reads.

This note starts with a real query and follows the choices that shape a dataset: partitioning rows, grouping high-cardinality keys into buckets, sorting records, using metadata to skip files or blocks, materializing expensive results, and choosing normalized or denormalized representations. The central idea is to **design layout around access patterns**: which queries run often, which columns they filter, how much they scan, and how frequently the data changes.

This note focuses on analytical datasets and data flows. The deeper mechanics of B-trees, LSM-trees, secondary indexes, columnar execution, and search are covered in the linked Database notes.

## 1. A query tells us which data should be near each other

Suppose an application needs to answer: “On July 2, what orders did customer 104 place, and what was their total?” The logical predicate has two parts: the date narrows a large range; the customer ID selects a small portion within that range.

~~~sql
SELECT order_id, amount_cents
FROM orders
WHERE order_date = DATE '2026-07-02'
  AND customer_id = 104;
~~~

If `order_date` is an ordinary column, the database may still need to read metadata or many blocks to find matching rows. If the data is partitioned by date, the engine can discard every other date first. If records within that date are also grouped by customer or sorted by customer ID, the engine may be able to skip more blocks.

Before choosing a technique, write down the access pattern:

- Do users filter by the order's business date or by the date it was ingested?
- Do they usually read an entire day or only a few customers?
- Do they fetch one complete order or scan many orders to calculate a total?
- Is historical data updated, or is it mostly appended?
- How important are read latency, scan cost, storage, and refresh time?

A layout is useful only under those conditions. When the queries change, its advantages may change too.

## 2. A partition groups rows by an attribute value

**Horizontal partitioning** keeps all columns in a row together and places the whole row in a location based on a partition key. For example, `order_date` can place all July 2 orders in one partition and July 3 orders in the next.

In the book, **sharding** is the case where partitioning is tied to placing data on multiple machines; horizontal partitioning only says that rows are divided by a key and does not necessarily move them across machines. Terminology differs across products, so check whether “partition” means a logical region, a physical data unit, or a unit distributed across machines.

Imagine a job that computes a rolling aggregate over the previous four days. As the data store grows, the job has to filter out more and more old rows before it reaches the four days it needs. Adding compute can help in the short term but raises the bill. If the data is partitioned by day, the engine can select the four relevant partitions instead of scanning all history — provided the predicate and query shape let it identify those partitions.

```text
orders/
  order_date=2026-07-01/  [rows from July 1]
  order_date=2026-07-02/  [rows from July 2]
  order_date=2026-07-03/  [rows from July 3]
```

When a query has a compatible predicate on `order_date`, the engine can **prune** partitions that cannot contain a result. Our example query can skip the July 1 and July 3 partitions before reading their data files. If a query scans the whole month, daily partitions may not eliminate much more data than a monthly partition; conversely, a query for one date may read more files if the data is partitioned only by month.

Partition pruning is not the same as using an index. Partitioning divides a dataset into physical regions or larger management units. An index is an additional structure that helps find records by key. A table partitioned by date may still need an index to find one order inside a large partition; a query that does not satisfy the partition predicate may still scan many partitions even if another column has an index. The two techniques can work together, but they narrow data at different levels.

For pruning to happen, the engine must be able to infer which partitions to read from the predicate. Predicate shape and engine support both matter. For example, current BigQuery documentation requires a condition that lets it determine which partitions to scan; unsupported functions or expressions can lead to a broader scan. This is engine-specific behavior, not a universal SQL rule. See [BigQuery partition pruning guidance](https://docs.cloud.google.com/bigquery/docs/querying-partitioned-tables).

## 3. Choose partition keys by cardinality and the meaning of time

A useful partition key usually has a manageable number of distinct values relative to the data in each value. Dates or months tend to have lower cardinality than `customer_id`. If each day contains hundreds of millions of orders, daily partitions may be large enough to process efficiently. If each day contains only a few rows, dividing further into hours or minutes may create many tiny regions.

Time-based partitions can represent at least two different things:

- **The record's business time**, such as when an order happened (`order_time`). Late-arriving data may need to be written to an older partition.
- **Processing or ingestion time**, meaning when the pipeline received or processed the record. This says when the system saw the record, not necessarily when the event occurred.

These timestamps answer different questions. A report by order date usually needs business time. Tracking newly arrived data may need ingestion time. If a job's run time determines the partition for every record, a batch processed today may put last month's orders into today's partition; a query by business date will not prune as expected.

A visit dataset partitioned by event-time day can feed both daily and weekly cubes. A daily result groups records within a day; a weekly result combines the days in that week. This is a layout for serving queries, not a precomputed cube, and it does not solve late arrival: the pipeline still needs to write or backfill the correct older partition.

We can nest several attributes, such as year/month/day followed by region. The book's example is `visits/2024/05/05/{france, india, poland, usa}/`: choose an event date first, then a country within that date. Each level increases the number of possible locations; if we add hour, country, and event type, estimate how many combinations will actually contain data and how many files each will create. A balanced-looking directory tree does not prove that the layout is a good fit.

How partitions are created depends on the system. With declarative partitioning, such as `CREATE TABLE ... PARTITIONED BY` in BigQuery or Databricks, the table defines its partition columns and the system routes rows into the corresponding regions; producers do not have to construct paths themselves. With Spark, `DataFrameWriter.partitionBy(...)` creates a directory layout from output columns. Kafka also lets us customize a `Partitioner`, but it decides which topic log partition receives a record — a form of distribution for parallel processing and key-based behavior, not the directory tree of a table or data-lake files. Syntax and capabilities depend on the engine, table format, and version. Databricks currently also recommends liquid clustering for many new managed tables, so the book's `PARTITIONED BY` example is not automatically today's recommended choice. See [BigQuery partitioned tables](https://docs.cloud.google.com/bigquery/docs/creating-partitioned-tables), [Databricks partitioning](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-partition), [Spark `partitionBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.partitionBy.html), and the [Kafka producer partitioner](https://kafka.apache.org/44/configuration/producer-configs/).

Three examples in the book show how partition choices map to products. Spark derives year/month/day/hour from `change_date` and writes by those columns; each level helps filter by time but also increases the number of directories and files that may be created. The Kafka example uses a custom `Partitioner` to route records to a topic partition by key; when there is no specific reason to change distribution, the book recommends keeping the default partitioner. PostgreSQL illustrates range partitioning: a parent table declares partitions by `event_time`, and child tables hold date ranges. The range `[2026-07-01, 2026-07-02)` includes July 1 but excludes midnight at the start of July 2. PostgreSQL routes operations through the parent to the matching partition; the partitioned table therefore has a parent for queries while the data lives in child tables. A `PRIMARY KEY` or `UNIQUE` constraint on a partitioned table must include its partition key so each partition can verify uniqueness for the data it stores; the example's composite key `(visit_id, event_time)` satisfies that requirement. See the [PostgreSQL partitioning documentation](https://www.postgresql.org/docs/18/ddl-partitioning.html).

Some engines let us inspect partition metadata instead of listing every file ourselves. BigQuery provides `INFORMATION_SCHEMA.PARTITIONS`; Databricks provides `DESCRIBE TABLE EXTENDED` and a way to inspect metadata for a specific partition; Apache Iceberg provides the `catalog.namespace.table.partitions` metadata table. Depending on the system, these views can show existing partitions, update times, row counts, or file counts. Field names and meanings are not identical, so use metadata to inspect a layout and consult the engine documentation for its exact semantics.

Partitions can also define a boundary for rerunning part of a pipeline: if a job computes only May 5, we can rebuild that day's partition instead of cleaning the whole table. But partitioning alone does not make retries safe. We still need to identify the exact input and output region, then ensure replacement and publication handle concurrent writes and failed runs; see [idempotency in data writes and updates](/en/notes/messaging/pipeline-idempotency-updates-and-immutable-data/).

## 4. Too many small partitions increase coordination costs

Suppose a website has one million active customers per day. Partitioning by `customer_id` could create up to one million locations per day, many containing only a few rows. The cost is not limited to stored bytes:

- The catalog and metadata layer must manage more objects.
- An engine or object store must list, open, and plan around more files or locations.
- Each tiny file can add requests and tasks for the job to coordinate.
- Very small data may not use block sizes, compression, or sequential I/O efficiently.
- Cleanup, backfills, permission checks, and status tracking become more fragmented.

That is why “filter by customer ID” does not automatically mean “partition by customer ID.” We need to reduce the read region without creating too many regions. Bucketing and sorting are common next options.

An IoT dataset with thousands of device IDs has the same issue as usernames: each ID could create a tiny partition. If queries still need to filter by ID, bucketing can group many IDs into a fixed number of regions; the next sections explain how to choose buckets without creating one directory per value.

Partitioning also does not guarantee an even distribution. If one value is far more common than others, its partition can become a bottleneck. In Figure 8-1, branches processing a micro-batch must finish before the batch is complete; the hot partition contains more records and holds the others back. A backpressure buffer keeps the records that exceed the hot branch's processing rate for the next micro-batch. This lets the other branches continue close to real time, but records in the hot branch are delayed. The buffer moves where records wait; it does not remove skew. The system still needs a capacity limit and an explicit bound on acceptable delay.

Changing a partition key after data has been written often requires reorganizing or backfilling data. Apache Iceberg lets metadata update the partition specification: old files retain their old layout, while files written under the new specification use the new layout. A metadata change does not rewrite old files; a separate rewrite operation is needed if old data must use the new layout too. The [Iceberg partitioning documentation](https://iceberg.apache.org/docs/latest/partitioning/) describes partition evolution; operational behavior still depends on the engine, catalog, and version.

## 5. Vertical partitioning separates a row's attributes

**Vertical partitioning** splits a record into groups of columns instead of splitting rows by a value. The book's example separates data that changes within a visit, such as the time and page being viewed, from the IP address that stays stable throughout that visit. We store the groups separately but keep `visit_id` in both so they can be joined when needed.

| Part | Example attributes | Why separate it |
| --- | --- | --- |
| Visit event | `visit_id`, `visit_time`, `page_id` | Can change as the visitor moves between pages |
| Visit context | `visit_id`, `ip_address` | Stable within one visit; may need different storage or access policies |

This can let frequent reads fetch only the columns they need, while allowing different retention or access policies for separate groups. In exchange, the relationship is no longer contained in one row; a query that needs the complete record must join the parts through `visit_id`. The producer must also split and write the data in multiple places. The linking key must be stable, and we need a clear rule for a partial write that succeeds in only one table.

Figure 8-2 compares two ways to place the same visit. Horizontal partitioning keeps every column of a row together and moves the whole row to the selected region. Vertical partitioning keeps visit events in one place, moves contextual columns to another, and repeats `visit_id` in both. The filled ID boxes in the figure remind us that this key is what joins the pieces back together.

```text
One visit before the split: [visit_id | visit_time | page_id | ip_address]

Horizontal:                [whole row]                         → one partition
Vertical:                  [visit_id | visit_time | page_id]    → event table
                            [visit_id | ip_address]              → context table
```

Splitting columns has three consequences to plan for:

- **Domain and discoverability:** attributes about the same visit may live in separate tables or directories. Document where each group lives and which key joins them; otherwise readers may not find the complete data.
- **Queries:** a consumer that needs the full visit must join the pieces. We can expose a unified view so users do not have to remember the join rule. If that view is too expensive to recompute, a Dataset Materializer can store the result; then define its refresh interval and acceptable staleness.
- **Producers:** each input row must be classified and written to multiple destinations, adding processing and network work. Separate writes can partially succeed; the workflow needs a retry, reconciliation, and publication rule so the tables do not drift apart.

The book's Spark example reads a visit dataset, calls `persist()`, and creates outputs with `drop()` and `select()`: one output retains visit data, while the others hold user and technical context. The job writes the tables and then calls `unpersist()` to release the cache. The same input feeds multiple write actions; without retaining intermediate data, Spark may read and compute the source again for each output. `persist()` is lazy: data is stored when the first action runs, and later actions can reuse partitions that remain cached. This is reuse during execution, not a durable copy of the source; choose a storage level that fits the data and unpersist when the writes finish. See Spark's [`DataFrame.persist`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html) documentation.

With PostgreSQL, **`INSERT INTO ... SELECT`** takes rows from a query and adds them to an existing destination table. The book uses `SELECT DISTINCT` to remove duplicate context rows when splitting a larger table. **`CREATE TABLE AS SELECT` (CTAS)** creates a new table from a query result, which is useful when the destination does not yet exist. CTAS runs the query to fill the table at creation time; the new table does not update automatically when the source changes, unlike a view that reruns its query when read. The book's full sample code is clipped, so the following is an illustrative template rather than a verbatim transcription:

```sql
INSERT INTO visit_technical (visit_id, browser, browser_version)
SELECT DISTINCT visit_id,
       context->'technical'->>'browser',
       context->'technical'->>'browser_version'
FROM visits_all;
```

`DISTINCT` only removes rows whose selected values all match; it does not guarantee one row per `visit_id` if the context actually changes within a visit. Confirm the domain rule and key constraints before treating a vertically split table as an authoritative source. See the PostgreSQL documentation for [`INSERT`](https://www.postgresql.org/docs/18/sql-insert.html) and [`CREATE TABLE AS`](https://www.postgresql.org/docs/18/sql-createtableas.html).

Do not confuse Chapter 8's vertical partitioning with the **Vertical Partitioner** pattern in the security section of Chapter 7. Chapter 8 is about storage layout and separating attribute groups; the Chapter 7 pattern separates data to meet a security goal. Both can create separate data locations, but their purposes and guarantees differ: placing columns in different files or tables does not replace authentication, authorization, or encryption. Also distinguish vertical partitioning from **sharding**: vertical partitioning splits columns, while sharding distributes data across shards or machines.
## 6. Bucketing maps many key values into a fixed number of groups

In the book's scenario, an ID with high cardinality appears in most queries — the example says 80% of operations — but creating one partition per ID could make the partition count grow until it reaches the store's metadata limits. Bucketing addresses this by **placing many key values into a fixed number of data groups**. If the dataset is already partitioned by date, the bucket key can be a second grouping layer inside each partition; first identify which key actually appears in common predicates.

We can calculate a bucket with a hash function:

~~~text
bucket(customer_id) = hash(customer_id) mod N
~~~

Many customers then share one of `N` buckets. In the later worked example, `N = 4` is only illustrative. Unlike partitioning by customer, each distinct value does not create its own directory. If a query knows `customer_id`, the engine can apply the same hash rule to identify the bucket to read and discard the others inside the selected partition. Since two keys can hash to the same bucket, the engine still has to check records inside it.

Bucketing works best when writers and readers agree on the same calculation, bucket count, and key. Two tables with compatible bucketing can colocate corresponding keys, allowing some engines to perform joins with less network exchange. This usually requires compatible layouts on both sides and a join on the bucketed keys; the query planner must also recognize and choose the optimization. It is an opportunity, not a guarantee that every join avoids a shuffle. Spark `bucketBy` applies to file-based data sources when writing a table with `saveAsTable`, and Spark's hash function is not compatible with Hive bucketing; do not assume layouts match just because both are called buckets. See Spark [`DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html) and [SQL storage partition joins](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html#storage-partition-join).

In a distributed aggregation such as `GROUP BY customer_id`, rows for one customer may live on several workers. The system usually sends them to a worker selected from the key so rows for the same customer meet; that transfer is a **shuffle** and can consume network capacity. If each worker first combines the rows it already holds and sends only a subtotal, less data may cross the network. Compatible bucket layouts can sometimes reduce the exchange needed for a join or aggregation, but the result depends on how the engine distributes data and does not remove skew costs.

An MPP warehouse such as Amazon Redshift also distributes rows by key so values needed for a join can be placed on the same node, but that is cluster-node distribution, not a bucket directory in object storage. `DISTKEY` places equal values on the same slice; `DISTSTYLE ALL` copies the whole table to every node and is generally most useful for slowly changing reference tables because it increases storage and write work. Redshift also has `AUTO`, which can change the layout as table size changes. Do not treat `DISTKEY`, file bucketing, and directory partitioning as the same mechanism; inspect the query plan and workload.

For a grouped aggregation, if input is consistently partitioned so records with the same key reach the same partition, a task can aggregate locally instead of shuffling them again. That condition belongs to the producer/consumer distribution contract; a bucketed table does not create it by itself. [Windows and late results](/en/notes/messaging/windows-aggregation-and-late-results/) explains Local Aggregator and its limits.

*Kafka: The Definitive Guide* illustrates a multiphase top-10 stock calculation: each partition reduces trades to daily gain or loss per symbol, then sends only small summaries through repartitioning to a global stage. This lowers network volume but does not make shuffle free; a one-partition final stage may become a bottleneck. It is the same principle as local aggregation here: combine early only when partial results can still be merged exactly, then choose partition count based on volume and required parallelism.

The number of buckets should reflect data volume, key distribution, file size, and the engine's query planning. Too few buckets create large groups that are hard to prune. Too many buckets recreate the small-file and metadata problem. Changing the key or bucket count later may require rewriting the data.

Partitioning and bucketing also divide data at different granularity. A partition often groups by each value of a suitable low-cardinality key. A bucket maps many key values into a fixed number of groups; collisions are possible, so a bucket narrows the search region but does not guarantee that each record has its own location.

### Changing the bucket layout may require rewriting data

Bucketing needs a configuration that writers and readers share: key column, bucket count, and hash algorithm. In the book's file-based model, changing the key or count leaves old files organized by the old rule; bringing the full dataset into the new layout usually requires rewriting or backfilling it. Choosing a bucket count is also a forecast: a count sized only for today's data may leave oversized groups as data grows, while reserving for imagined growth can make writers create more buckets or tiny files than needed today. Choose against volume, key skew, file size, and real predicates, then inspect file counts, bytes per bucket, and how many buckets queries actually prune.

### Athena reads an existing bucket layout; Spark can write one

The book declares in Athena that an already bucketed table uses `CLUSTERED BY (user_id) INTO 50 BUCKETS` and sets `bucketing_format` to `spark`. This declaration helps Athena interpret the files and select relevant ones; Athena does not turn unbucketed files into bucketed data. Current Athena documentation also says that `INSERT INTO` is not supported for bucketed tables. For writing, the book shows Spark's `bucketBy(50, 'user_id')`; the save call is clipped in the figure, so it is not reconstructed as a complete command. Spark's writer and Athena's reader must agree on the bucket format. See the [Athena bucketing guide](https://docs.aws.amazon.com/athena/latest/ug/ctas-partitioning-and-bucketing-what-is-bucketing.html), the [`INSERT INTO` limitation](https://docs.aws.amazon.com/athena/latest/ug/insert-into.html), and Spark's [`DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html).

## 7. Sorting orders data so irrelevant blocks can be skipped

Bucketing groups key values; the **Sorter** uses a different idea: sort rows so nearby values can land in the same file or block. The book starts with weekly tables: they make daily maintenance easier through Fast Metadata Cleaner, but they do not make queries read less data. If users commonly filter or sort by `event_time`, organizing data by that column can reduce the amount to read. The engine can use this benefit only when metadata or the physical layout lets it exclude irrelevant regions.

Composite sort keys have an order. With `(customer_id, order_time)`, data is ordered by customer first, then by time within each customer. A query on a customer and a time range can follow that order. A query on `order_time` alone may still consider many blocks because it skips the leading column. BigQuery describes this behavior for clustered columns: the declared column order affects block pruning in its [documentation](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables).

Figure 8-6 illustrates the `(visit_time, page)` key:

| Predicate | Data the engine must consider |
| --- | --- |
| `visit_time = '2024-05-01' AND page = 'home.html'` | It can narrow on the leading `visit_time` column, then check `page` in that region. |
| `page = 'home.html'` | Without `visit_time`, the trailing `page` column does not identify one contiguous range to jump to; the engine may have to consider most of the data. |

The key question is not whether a query mentions a sort column, but whether it follows a prefix of the chosen order. The figure shows that filtering by both time and page reads less than filtering by `page` alone.

The book's BigQuery example combines daily partitions with clustered columns:

```sql
CREATE TABLE `dedp.visits.raw_visits`
PARTITION BY DATE(event_time)
CLUSTER BY visit_id, page
```

This layout better fits queries on `visit_id` followed by `page`; a query on `page` alone skips the leading key and may not prune many blocks. BigQuery clustered tables maintain block ordering as a service-specific behavior; do not assume every engine has the same syntax or write path.

Figure 8-4 shows how min/max metadata can decide at the file level. File A contains `visit_time` values from `2022-05-01T04:00` to `2024-05-01T00:03`; File B ranges from `2023-05-01T10:40` to `2024-05-01T11:00`. A predicate outside File B's range lets the engine rule out that file before reading its contents. The displayed ranges overlap; a timestamp in their intersection is not enough to eliminate either file. Min/max bounds prove that a region cannot match; they are not an index pointing to exact rows.

Presorting improves reads but costs more on the write path. Sorting may not finish when new data is written, leaving unsorted segments that do not benefit fully. We can sort inside the write job, which increases its runtime, or run a separate sort later, during which queries may see a mixture of sorted and unsorted files. Changing sort keys after creating the table may require sorting the whole table again; for a large table, the I/O, compute, and reorganization time can be substantial.

With several filter keys, lexicographic order does not always place nearby points in every dimension next to one another. Figure 8-5 uses `X = 0 OR Y = 0`: the lexicographic order reads 9 blocks, while the Z-order layout in the figure reads 7. Z-order uses a curve to place points that are near one another in multidimensional space closer together on disk. A predicate can then skip some blocks outside the region it needs. These are counts from the illustration, not a promise that Z-order always reads fewer blocks for every dataset and workload; the book does not explain the curve algorithm in detail.

The book classifies Z-order as a Sorter even though it is often called clustering: here, clustering means placing related records near each other, and the described mechanism reorders data on disk. The book also names Redshift interleaved sort keys and clustered tables in BigQuery and Snowflake. Products differ in APIs, column order, and how they maintain layout. For example, the Delta Lake example compacts files with Z-order, but its code is clipped at the end of the line, so the complete command is not reconstructed. The Apache Iceberg Spark integration also documents `rewrite_data_files` with `sort_order => zorder(...)`; this is a capability of that specific procedure, not a general syntax for every engine or catalog. Current Databricks documentation recommends liquid clustering for new tables and says not to combine it with Z-order. Check the documentation for the engine and version in use: [Iceberg Spark `rewrite_data_files`](https://iceberg.apache.org/docs/latest/spark-procedures/#rewrite_data_files), [Iceberg sort orders](https://iceberg.apache.org/spec/), [Delta Lake Z-order](https://docs.delta.io/optimizations-oss/), [Databricks data skipping/Z-order](https://docs.databricks.com/aws/en/tables/data-skipping), [Databricks liquid clustering](https://docs.databricks.com/aws/en/tables/clustering), [Redshift interleaved sort keys](https://docs.aws.amazon.com/redshift/latest/dg/t_Sorting_data-interleaved.html), [BigQuery clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables), and [Snowflake clustering keys](https://docs.snowflake.com/en/user-guide/tables-clustering-keys).

## 8. Metadata can eliminate files before their contents are read

The **Metadata Enhancer** pattern addresses a case where partitioning has made batch jobs faster, but analysts need only a few rows from a large partition. If a query loads the whole partition and filters afterward, it pays to read and process data it does not need. Metadata lets us reverse the order: inspect a summary first, discard files that cannot match, and then read only the remaining files.

```text
query predicate
      ↓
read file/row-group metadata
      ↓
skip regions that cannot match
      ↓
read needed column chunks and check rows
```

With Parquet, each columnar file has a footer containing metadata that helps the reader locate the schema, row groups, and column chunks; a file can also store statistics per file or column chunk. Figure 8-7 shows an `age` column with values `19, 24, 50, 33, 38, 39, 40` and a footer with `min=19`, `max=50`, `nulls=0`. A query for `age > 50` can skip the file because no value exceeds 50 in the recorded range. But `age = 25` falls inside min/max, so the metadata cannot prove whether the value exists; the reader must inspect the data. The footer is smaller than the data blocks, though the engine still reads footers to decide which files to keep. Parquet also defines an optional page index that can skip pages within a column chunk when the reader and writer support it.

This is called **data skipping** or metadata-based pruning. It differs from filtering individual rows after reading them: metadata can only discard regions that definitely cannot produce a result. If values in a block are randomly mixed and its min/max spans nearly the whole domain, the engine still has to read much of it. Statistics also do not replace the columns a query must return.

Metadata is not free. For columnar files, the writer must compute and store configured statistics; on reads, the engine still opens file footers to decide which regions to keep. Relational databases and warehouses keep separate statistics that help the planner estimate row counts and choose a plan. Some systems update them only after a change threshold, so many small changes can accumulate without triggering a refresh. When statistics no longer describe the data well, an operator can run a command such as `ANALYZE`; PostgreSQL uses [ANALYZE](https://www.postgresql.org/docs/18/sql-analyze.html). Rebuilding statistics reads data and can add temporary load. Syntax and automatic-update policy vary by database.


The Parquet examples in the book show both writing and inspecting statistics. Spark writes a Parquet file and creates statistics under the hood; the `parquet-tools meta` utility is used to inspect its footer. The visible part of Example 8-15 shows one row group, 5,000 values, `NullCount = 0`, min/max values for an identifier column, and the `SNAPPY` codec. Its caption calls the column `login`, while the visible `PathInSchema` is `Id`; the note does not silently make the source more consistent than it is. The commands and JSON listings are clipped, so the explanation describes their purpose without filling in missing text.

Example 8-16 shows Delta Lake adding statistics to its commit log: the commit metadata reports one file, 6,100 rows, and 50,437 bytes; the `add` action contains `numRecords`, `minValues`, `maxValues`, and per-column `nullCount`. This is an additional statistics layer over Parquet metadata, not a duplicate copy of row contents in the log. The JSON is clipped horizontally and vertically; the visible fields are enough to explain the structure, but the hidden portion is not reconstructed.

Table formats can add a metadata layer on top of file footers. The book names Delta Lake, Iceberg, and Hudi, but their collection behavior differs: Delta Lake documentation describes automatically collecting min/max values on writes; Iceberg lets writers choose metrics such as counts, truncated bounds, full bounds, or none; Hudi uses its metadata table and column-stats index for pruning, so the index must be configured and enabled. Do not assume that choosing Parquet or a table format makes the same statistics available for every column. Check file stats, commit metadata, and the engine settings in use: [Parquet page index](https://parquet.apache.org/docs/file-format/pageindex/), [Delta Lake data skipping](https://docs.delta.io/optimizations-oss/), [Iceberg metrics configuration](https://iceberg.apache.org/docs/latest/configuration/), and [Hudi metadata table](https://hudi.apache.org/docs/metadata/)/[metadata indexing](https://hudi.apache.org/docs/metadata_indexing/).

File formats and table formats have different roles. Parquet describes how a file contains row groups, column chunks, and metadata; a table format such as Iceberg tracks which files make up a snapshot or table. A catalog helps locate tables and their metadata. A query engine consults the catalog, selects a snapshot and files, then executes the scan. The [Parquet file format specification](https://parquet.apache.org/docs/file-format/) describes metadata that points to column chunks; the [Iceberg specification](https://iceberg.apache.org/spec/) describes snapshots and manifests. A Parquet file is not, by itself, a transactional table with snapshots.


Two metadata groups should be distinguished. **Per-file or per-block min/max values** can help skip regions that cannot contain a result. **Table- or column-level statistics**, such as row counts or the number of distinct values, help a query planner estimate cardinalities and choose a join order or access path; they do not necessarily eliminate files up front. When estimates no longer match the data, a relational engine may need to refresh statistics with an operation such as `ANALYZE`. Recomputing statistics also reads data and has a cost.

A columnar format can also store dictionaries and encoded values to reduce repeated bytes. For example, instead of writing `paid` in millions of rows, a file can assign `paid → 0` in a local dictionary and store a compact code in the data page. If the number of distinct values grows, the dictionary may become too large to help; a format may use another encoding. **Encoding** changes values into a compact or easily processed representation; **compression** further reduces bytes by exploiting data patterns. They affect storage and I/O, but may require CPU to encode or decode. The note on [analytical columnar storage](/en/notes/database/analytical-data-models-and-columnar-execution/) follows row groups, column chunks, and query execution in more depth.
## 9. A manifest avoids repeatedly listing thousands of files

On object storage, “read every file under this path” usually means issuing paginated listing API requests. With thousands or millions of files, a reader must wait for those requests before it can plan the data read. Listing in parallel may reduce the delay, but each reader still has to rediscover the same file set.

A **manifest** is metadata that identifies the files in a dataset or one load. It does not contain copies of those files. A table format with transactions has this general read path:

```text
writer creates data files
        ↓
commit publishes a snapshot and metadata identifying its live files
        ↓
reader loads the snapshot metadata and prunes files using partitions/statistics
        ↓
reader opens the files that remain relevant
```

The key is that the reader starts from a committed version rather than guessing which objects in a directory are valid data. A manifest avoids directory listing; it does not eliminate metadata reads, planning, or opening the data files that the query needs.

Table formats solve related problems with different structures. Delta Lake uses its transaction log to determine table state; when another engine cannot read that log, a symlink manifest can point to files in a snapshot. This external manifest must be updated when the table changes. Delta Lake warns that concurrent writes can leave automatically updated manifests pointing to a snapshot other than the latest, so choose an update strategy that matches the consistency you need ([Delta Lake documentation](https://docs.delta.io/presto-integration/)). Iceberg follows a snapshot to a manifest list or root manifest and then to manifests listing data/delete files with partition values and metrics ([Iceberg specification](https://iceberg.apache.org/spec/)). Hudi 1.2.1 can maintain a files index in its metadata table so readers do not need recursive filesystem listings ([Hudi metadata table](https://hudi.apache.org/docs/metadata/)). These are related implementations, not interchangeable formats.

A manifest can also be a separate input file created for one batch. When several consumers read the same dataset, publishing one manifest can save each reader from listing the object store again; the producer then has to keep that file set aligned with the version the readers are meant to consume. Amazon Redshift `COPY` accepts a manifest to load listed objects, and Google Storage Transfer Service accepts a list of files or objects. BigQuery can interpret URIs as a newline-delimited manifest instead of expanding them through object listing. For an external table, each manifest line points to a data file; wildcards are unsupported, and all referenced data files must be in the same bucket as the manifest ([Redshift](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html), [Storage Transfer Service](https://docs.cloud.google.com/storage-transfer/docs/manifest), [BigQuery external-table manifest rules](https://docs.cloud.google.com/bigquery/docs/tables)). Each product has its own format and contract, so one system's manifest is not automatically usable by another.

Redshift Example 8-22 at the end of p.557 continues onto p.558: each object in `entries` gives a full object URL and `mandatory: true`. For `COPY`, this flag requires an error if a listed file is missing; `mandatory` defaults to `false`, but `COPY` still stops if it finds no files. The flag prevents a batch from silently omitting a required file; whether a retry duplicates rows at the destination is a separate contract ([Redshift manifest](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html)).
A manifest freezes the input file set for a batch. If a failed run retries with the same manifest, the retry will not accidentally include a new file that appeared after the first attempt. A stable input set alone does not guarantee that the destination is written once: appending the same files again can still duplicate rows. Safe retries also need a batch key, deduplication, a transaction, or a suitable partition-replacement strategy.

The inventory also has a lifecycle cost. Many small files and a continuously running streaming job can make a manifest or log grow to gigabytes; readers then spend time processing too much metadata. Track file counts, manifest size, planning time, and snapshot retention. Compaction, metadata merging, or retention may be needed, but remove old entries only when readers no longer need the corresponding snapshots or files. The book mentions Spark Structured Streaming's metadata-log growth; SPARK-27188 added a file-sink retention option and is marked fixed for Spark 3.1.0. That does not make every kind of manifest free to grow without limit ([SPARK-27188](https://issues.apache.org/jira/browse/SPARK-27188)).

A manifest therefore exchanges “each reader discovers the files” for “the writer maintains a consistent inventory.” Measure both the listing requests avoided and the remaining planning delay, metadata size, and cleanup work.
## 10. Materialize results when recomputing them is too expensive

A regular view stores a query definition; every time a consumer reads it, the engine may have to run the underlying query again. If the query combines partitioned tables, filters three weeks of data, performs shuffles and CPU-intensive transformations, and repeats the same work for many users, recomputation can be expensive. A Dataset Materializer stores the result so repeated reads do not have to rebuild it from scratch.

Start by identifying the datasets and computation that are reused often. Then write the query that produces the result — perhaps a `SELECT`, or a `UNION` or `JOIN` across several sources — and store it as a **materialized view** managed by the database or a **table** managed by our pipeline.

| Read path | What is stored | Who owns refresh |
| --- | --- | --- |
| Regular view | Query definition | The database runs the query when the view is read |
| Materialized view | Computed result | The database may support manual or automatic refresh, depending on the product |
| Derived table | Result written as a table | The pipeline or operator defines refresh scope, schedule, and failure handling |

The practical difference is refresh behavior and control. A table we manage can use partitioning, bucketing, or sorting for its workload, but we also own updates and publishing a correct result. A materialized view can delegate part of that lifecycle to the database, but refresh timing, refresh type, and supported query shapes vary. “Automatic” does not mean “runs as soon as a source table changes.”

A full refresh usually reruns the query that created the result. If that query is expensive, refreshing can consume CPU, I/O, and processing capacity that regular queries also need. Choose a refresh policy based on how fresh the consumer needs the result to be, how long refresh takes, and database workload; measure both read savings and maintenance cost.

Materialization also trades compute for storage. If storage is limited or some results are not worth keeping, materialize only the expensive, frequently reused part and leave the rest as a view or recomputable result. A mixed implementation reduces stored data, but the final query may need to combine cached and freshly computed parts. Measure storage growth, refresh cost, and query latency before materializing everything.

Incremental refresh is correct only when the database can detect changes and update the corresponding result. It naturally fits append-only sources whose history does not change. If there are updates or deletes, changed join inputs, or operations outside the supported set, a product may recompute everything, temporarily fall back to reading base tables, or reject incremental refresh. BigQuery distinguishes incremental materialized views from non-incremental definitions; some base-table changes make queries fall back to the source. Databricks describes incremental refresh as best effort and may perform a full refresh when the query or compute does not qualify. Check the actual query and version rather than inferring support from the product name.

Automatic refresh is also a freshness policy, not a real-time guarantee. The book shows Redshift `AUTO REFRESH YES`; current Redshift documentation says refresh timing depends on resources and workload. Starting with patch P206, a per-view cadence can be set with `AUTO REFRESH YES INTERVAL seconds`: current documentation lists 60 seconds to 24 hours, with a 300-second default, and refresh runs only when the view is stale. The interval controls when Redshift initiates a refresh; it does not promise the refresh will finish within that interval. For provisioned Redshift clusters on CURRENT track at patch P198 and later, documentation says that since February 27, 2026, auto-refresh queries run as user queries rather than background autonomic processes; this change is currently disabled on Serverless. Check the patch, track, and deployment type in use. BigQuery refresh is best effort: current documentation sets the default frequency cap to no more than once every 30 minutes and says the system attempts to start within five minutes if the previous refresh was more than 30 minutes earlier. This is still best effort and does not guarantee when refresh starts or finishes. “Every 15 minutes” in Example 8-17 is a configuration example; the SQL in the book is clipped, so the missing statement is not reconstructed. Current syntax can set `refresh_interval_minutes = 15`, but that is a frequency cap, not an exact schedule ([BigQuery refresh management](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage)).

Refresh semantics also differ by product. PostgreSQL 18 `REFRESH MATERIALIZED VIEW` reruns the defining query and replaces the stored contents; it does not calculate only the delta. `CONCURRENTLY` can keep readers from being blocked while refreshing, but the view must already be populated and have a qualifying unique index; only one refresh per view can run at a time. Use this behavior for the read/write need you actually have instead of treating every “manual refresh” as the same mechanism ([PostgreSQL 18](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html)).

The book illustrates incremental materialization with `insertion_time`: each run reads rows added since the prior watermark, groups them by `user_id`, and counts visits. A `MERGE` adds the new count to an existing user or inserts a new user. This combines Incremental Loader with Merger. The SQL in the book is clipped at the page edge; the steps below explain its intent without recreating the missing statement. To make retries correct, coordinate the target update and watermark advance as one recoverable batch. If counts commit but the watermark does not, a retry may add them twice; if the watermark advances before the result is durable, rows can be skipped. Use a transaction or a batch ID/idempotency key with a stable processing boundary. Additive counts are valid only for append-only inputs; updates or deletes require compensating deltas or rebuilding the result. If timestamps can tie or events can arrive late, use a tie-breaker or ingestion offset so a `>` cutoff does not silently omit rows.

A materialized result is data that needs its own governance. If source tables have different retention or access policies, permission to read the result should not accidentally expose columns or sources a user is not allowed to see. Decide who can read it, how long it is retained, its maximum acceptable staleness, and what happens when refresh fails; when needed, use an access boundary such as the [Fine-Grained Accessor for Tables and data permissions](/en/notes/messaging/data-security-access-deletion-and-connectivity/).
## 11. A normalizer stores each fact in an appropriate place

Start with a website visit. `visit_time` and `visited_page` belong to the event, while a device name, operating system, and version often describe configuration shared by many visits. If we copy that configuration into every visit row, the same fact appears repeatedly. When an operating-system name changes, we must find and update every related row; missing one leaves contradictory data. A **Normalizer** separates information according to the entity that owns it, so each fact has a clear home, then connects the pieces with keys when a query needs them.

We can design the model in three steps. First, list the business entities: for example, `visits`, `devices`, `browsers`, and `link_referrals`. Next, record the attributes that describe each entity; a browser might have a name and version. Finally, define relationships and dependencies: which browser a visit used, and which operating system that browser ran on. A one-to-many relationship is commonly represented with a foreign key on the many side; a many-to-many relationship usually needs a linking table. These relationships describe the actual domain, so verify their cardinalities instead of assuming every browser runs on only one operating system.

Before splitting tables, determine which attributes identify other attributes. A **functional dependency** `X → Y` means that, under the domain’s rules, two rows with the same `X` must also have the same `Y`. A primary key identifies a row; a candidate key is any minimal set of attributes that can do so; a foreign key connects one row to another. Those keys and dependencies help us find information stored in the wrong place.

The first three normal forms set different conditions on table structure and functional dependencies. They are often useful for transactional tables with frequent writes, where reducing repetition also reduces the number of places that must be updated. The book uses these three forms as the practical scope for its Normalizer pattern; higher normal forms exist as well.

**First normal form (1NF).** Each row must be uniquely identifiable, and each cell should hold one value at the level we need to filter, join, or update. “Atomic” depends on the domain: an address string may be one attribute if we always handle it as a whole; a list of comments is not one value if we need to find, edit, or delete individual comments. Storing them in a `comments` list gives each item no independent key or lifecycle.

| Problematic design | Why it gets in the way | How to split it |
| --- | --- | --- |
| `games(name, comments[])` | One row contains multiple comments; adding or finding one requires operating inside the list. | `games(name, …)` and `game_comments(game_name, comment_no, comment)`; each comment is a row that references its game with a foreign key. |

**Second normal form (2NF).** The table is already in 1NF, and every non-key attribute must depend on the whole of each composite candidate key, not just one part. If every candidate key has one column, there is no “part of a key” that could cause a partial dependency, so 2NF follows once 1NF holds.

In the book’s example, a game release is keyed by `(name, platform)`, while `release_year` depends on both the game and platform. But `platform_language` depends only on `platform`. If we keep it beside every release, it is repeated across games on the same platform.

| Split table | Key and data |
| --- | --- |
| `platforms(platform, platform_language)` | `platform` is the primary key; the book’s simplified example assigns one language to each platform. |
| `game_releases(game_name, platform, release_year)` | Primary key `(game_name, platform)`; `platform` is a foreign key to `platforms`. |

The assumption “each platform has exactly one language” is only for this example. If a platform supports several languages, use a many-to-many relation such as `platform_languages(platform, language)` instead of overwriting a value or storing a list in one cell.

**Third normal form (3NF).** A non-key attribute should not depend on a key through another non-key attribute. In `games(name, studio, studio_country)`, the game name determines the studio, and the studio determines its country, so `studio_country` depends transitively on `name`. We can split this into `studios(studio_id, country)` and `games(name, studio_id)`, with the latter referencing the studio. Changing a country then updates one row where studio information belongs. If a game has several studios, use a `game_studios` linking table instead of a single `studio_id`.

The mnemonic “the key, the whole key, and nothing but the key” is a useful direction, but the precise definition considers all candidate keys and functional dependencies. A relation is in 3NF when, for every nontrivial functional dependency `X → A`, either `X` is a superkey or `A` is a prime attribute (part of at least one candidate key). In the introductory examples here, that means not storing `studio_country` beside a game when the studio determines it.

Splitting tables correctly prevents some **data anomalies**. An update anomaly occurs when a studio is changed in one row but missed in others. An insertion anomaly occurs when we cannot record a studio until a game exists. A deletion anomaly occurs when deleting the last game also accidentally removes the studio’s information. Primary keys, `UNIQUE`, `NOT NULL`, `CHECK`, and foreign keys let the database enforce rules that can be expressed as constraints; [PostgreSQL 18’s constraints documentation](https://www.postgresql.org/docs/18/ddl-constraints.html) explains how these constraints protect data. They do not decide which business rule is correct: we still need the right keys, relationships, and history semantics.

Normalization also does not mean removing every repeated value at any cost. If a studio’s country changes but old reports must preserve the country at the time of release, updating one `studios` row would erase history. We must first decide whether an attribute represents the current state or a fact that is valid over time, then store versions or validity intervals as needed. Ask that question before deciding to update a row or create a new one.

**From transactional tables to analytical models.** An analytical warehouse often organizes data around a **fact table** and several **dimension tables**. A fact is an observation or event to analyze, such as a website visit or an order line; a dimension adds context for filtering and grouping, such as date, browser, product, or store. Before choosing columns, state the grain: “What does one row represent?” For example, a fact could contain one row per visit or one row per product in an order; these choices produce different measures and aggregation behavior. [Microsoft’s star-schema guidance](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema) also emphasizes fact grain and the dimension’s role in filtering/grouping, while facts support summarization.

In a **star schema**, the fact table connects directly to dimensions that contain the descriptive attributes needed for analysis. In the book’s **snowflake schema** in Figure 8-8, a dimension connects to smaller descriptive tables: a date dimension might reference a month, which in turn references a quarter. This can reduce repeated month or quarter descriptions, but adds tables, foreign keys, and join levels. A star often makes query paths shorter; a snowflake can make sense when descriptive hierarchies are shared or need consistent management. Choose based on grain, how data changes, analytical questions, and join cost—not the schema’s name.

**When consistency makes reads more expensive.** The Normalizer favors keeping each fact in one consistent place. In return, a query must join the related tables; on a distributed cluster, workers may have to exchange data so rows with matching keys meet. Figure 8-9 shows a normalized visit model with eight tables:

| Table | Attributes / role in Figure 8-9 |
| --- | --- |
| `visits` | Visit event; its composite primary key is `(visit_id, pages_id, user_id, event_time)`. |
| `visits_contexts` | Context such as ad, browser, device, referral, IP, and connection time; linked to a visit by `visit_id`. |
| `browsers`, `devices` | Browser name/version and device type/version; stored separately because these entities can be shared across visits. |
| `pages`, `page_categories` | Page and its category; a page references its category. |
| `users`, `ads` | User and advertisement information referenced from the visit/context. |

`visits_contexts` is kept out of `visits` because those context fields could create repeating groups; browsers and devices are not copied into every visit because they are shared entities. This diagram applies the dependencies we have learned to one dataset; it does not mean every system must create these exact eight tables.

Example 8-23 uses Spark and Delta Lake to reconstruct a complete visit: join context with `ads`, `browsers`, and `devices`; join the event with context, `users`, and `pages`; then join the page with `page_categories`. Example 8-24 does something similar for a snowflake: join `dim_page` to its category, `dim_date` to month/quarter, then connect those dimensions to `fact_visit`. The book’s code is clipped at the page edge, so we preserve the data path without recreating missing statements. Many joins make the model harder to query and can increase shuffle, but actual cost depends on table sizes, data placement, the engine’s plan, and whether matching keys are colocated.

There are two ways to reduce worker-to-worker exchange. If the engine supports it, place small tables on the same node or distribution key as the larger table so the join can remain local. Or **broadcast** a small dimension: send a copy to each worker so each worker can join locally instead of redistributing the large table. If a dimension is large, filter it first; only then consider raising the broadcast threshold. In Spark, `spark.sql.autoBroadcastJoinThreshold` affects the maximum size considered for automatic broadcast; a `BROADCAST` hint can take priority over that threshold but is not guaranteed to work for every join type. Copies also consume network and worker memory, so inspect actual sizes and the physical plan instead of forcing broadcast by intuition ([Spark SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html)).

An entity can also change over time. A product’s current price cannot answer what an old order cost. We must keep versions with their effective times, then look up the version valid at the event time; this is the **slowly changing dimension (SCD)** problem introduced in the Static Joiner pattern. The note on [stream joins and time-aware dimension enrichment](/en/notes/messaging/stream-joins-enrichment-and-state/) explains SCD types, validity intervals, and point-in-time lookups.

**Check your reasoning.** A `game_releases` table has key `(game_name, platform)` and stores `platform_language`. If the same platform appears in ten game rows, what happens when its language changes?

`platform_language` depends on `platform`, not on the whole key pair. We would have to update all ten rows, and one missed update could give the same platform two values. Move the attribute into `platforms` so each platform is updated in one place; if platforms truly support multiple languages, represent them as separate relationship rows.


## 12. A denormalizer builds a read model for repeated queries

A normalized model gives each fact a clear home, but readers must join tables to reconstruct an answer. That is fine when the dataset is small or queries are infrequent. In the book’s example, the visit warehouse has eight related tables; as the data grows, 80% of analytical queries repeatedly join all eight. This is a workload to measure when considering a **Denormalizer**, not a universal threshold: check real query cost and network exchange before changing the model.

A Denormalizer reduces selected joins by placing related attributes close together in a read-optimized shape. The book presents two main representations:

| Representation | How does a query read it? | What must we consider? |
| --- | --- | --- |
| Flat columns | Copy needed attributes into top-level columns such as `user_name` or `device_type`. | They are easy to select, but the same name may be repeated across many visits; an update must change multiple rows. |
| Nested structure | Group related fields in a complex column such as `STRUCT`. | Related data stays together, but readers access child fields and syntax/support depend on the engine. |

Table 8-4 illustrates a One Big Table by placing visit data beside reference attributes such as user and device. The visible PDF fields are `visit_id`, `user_id`, `user_name`, `device_id`, and the beginning of another device field; the table is clipped horizontally, so the hidden fields and values cannot be inferred. The example shows how a reference name can be read directly from a visit row, while keeping the grain “one row per visit.”

In a dimensional model, a **star schema** connects a fact directly to dimensions. Compared with a snowflake, attributes from child dimensions are moved into the highest-level dimension, so readers do not need another table level for date–month–quarter or page–category. Figure 8-10 shows one fact joined directly to dimensions on a single level. Reducing the join path can reduce data exchanged between workers; that is why a star is often convenient for queries. The dimension layout still needs to match the grain, questions, and data lifecycle.

**Normalization and denormalization can coexist.** Figure 8-11 shows a workflow: visits, devices, and users feed a Snowflake schema builder; that schema becomes input to a One Big Table builder; an analyst can read the result with its context. Both the normalized model and read table can be exposed. If users only need the final result, the snowflake can remain an internal reference model while only the read model is published. This keeps an explicit place to update the source, then creates a projection for queries instead of making one table serve every write and read pattern.

Keeping both models means defining how they are updated. The book points to the sequence design patterns in Chapter 6 to keep them in sync; the note on [data-flow order and pipeline joins](/en/notes/messaging/data-flow-sequence-fan-in-fan-out-and-orchestration/) explains dependencies, retries, and output publication conditions. A successful workflow does not by itself prove that a read model matches the source version: specify which source data was processed, what scope is complete, and which version a reader may see.

Denormalization trades consistency for read speed. When a user name, device name, or price appears in many rows, changing it may require updating several copies instead of one normalized row. If the table is a **snapshot** of data at a defined time, old snapshots do not need updates; creating a new snapshot is one option. If the table must always represent current state, accept and measure the fan-out update cost. For historical data, decide whether a report needs the current value or the value valid at visit time; overwriting copies can make history incorrect.

Copies also consume storage. The book presents **dictionary encoding** as a way to store repeated values more compactly: map each long string to a short code, for example `{1: "long name...", 2: "another name..."}`. An engine may use the dictionary to check for a value without reading the entire data region, but that is an optimization opportunity offered by a format and engine, not a guarantee that every query becomes faster. In Parquet, a dictionary belongs to a column chunk; if it grows too large, a writer can fall back to plain encoding. Dictionary encoding can reduce physical cost when it fits the data, but it does not remove logical copies or solve synchronization and history. See [Parquet’s dictionary-encoding definition](https://parquet.apache.org/docs/file-format/data-pages/encodings/).

A One Big Table is useful only when its fields describe the same business grain. If one row represents a visit, user name, device, and page category can provide visit context. But adding a user’s past-order list and favorite color merely because they also belong to that user turns the table into a confusing “bag of data.” The book suggests trying to name the table: if you need to connect many ideas with “and” or “with,” you may be mixing unrelated domains. That is a signal to review the boundary, not a substitute for understanding the domain and row grain.

**The book’s two examples show how cost moves from reading to table creation.** Example 8-25 builds `page_w_category` and `date_w_month_quarter`, joins them to `fact_visit`, then writes a One Big Table. Later readers open the finished table; the join cost is paid while building it so multiple readers can reuse the result. Example 8-26 keeps page/date dimensions in separate tables and creates a fact with their keys; a read query joins the fact back to the dimensions. The star design writes more tables and still joins while reading, in exchange for retaining separate dimension structures. The Spark/Delta listings are horizontally clipped in the PDF; this note preserves the visible read/write flow and join placement without reconstructing missing code.

| Read model | Where most cost appears | When to consider it |
| --- | --- | --- |
| One Big Table | Joins and writes happen earlier; later reads are simpler. | Many queries repeat the same read path, the wide table has a clear grain, and there is a process to rebuild/update it. |
| Star schema | Dimensions are written/updated separately; queries still join fact to dimensions. | Keep a clear dimensional model without the snowflake’s extra levels. |
| Snowflake | Descriptive data is split more deeply; queries often have additional join levels. | Share hierarchies or manage related descriptive entities separately. |

A wider table is not automatically better. Before creating one, state what a row represents, which queries will read it, how copies are refreshed, what data time a reader sees, and which history must be preserved. If refresh is late or fails, publish freshness and retry/backfill rules. The note on [materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) goes deeper on refresh costs; [analytical data models and columnar execution](/en/notes/database/analytical-data-models-and-columnar-execution/) explains fact/dimension grain and scan cost.

**Check your reasoning.** If most queries join the same visit tables, a read table may reduce joins. But if `device_name` changes and old reports must preserve the name at visit time, should we use a table that stores only the current name?

No. The current name cannot answer a historical question. First keep the versions or snapshots needed for the time semantics; then build a read model at the right grain and update it through a process that can be checked. Read speed only matters when the output still answers the intended question.

## 13. Small files cost more than storage space

Return to the orders dataset. If each daily partition creates tens of thousands of files only a few kilobytes in size, the engine must find and open many files to answer one query. We may spend time fetching metadata, calling the object store, starting tasks, reading headers and footers, and planning before useful data is processed. Small files may also compress less effectively than appropriately sized files and can make manifest and catalog metadata more complex.

Compaction can reduce the number of files, but it reads and rewrites data, consumes CPU and I/O, and can compete with queries. Compaction alone does not fix a layout if the partition key still creates too many empty regions. Inspect file-size distributions, files per partition, planning time, bytes scanned, and read/write behavior after compaction.

## 14. Worked example: query by date and customer

We have six orders. To calculate buckets by hand, this illustration uses `bucket = customer_id mod 4`; a real engine may use its own hash function and rule.

| Order | Date | Customer | Amount (cents) | Example bucket |
| --- | --- | ---: | ---: | ---: |
| O1 | 2026-07-01 | 104 | 500 | 0 |
| O2 | 2026-07-01 | 205 | 300 | 1 |
| O3 | 2026-07-02 | 104 | 900 | 0 |
| O4 | 2026-07-02 | 307 | 100 | 3 |
| O5 | 2026-07-03 | 205 | 700 | 1 |
| O6 | 2026-07-03 | 104 | 1200 | 0 |

Assume the dataset is large enough that daily partitions do not create tiny files, and queries commonly filter by date and customer. We choose this layout:

1. **Partition by `order_date`** so a query for July 2 can skip July 1 and July 3.
2. **Bucket by `customer_id` into four groups** inside each partition to narrow the group that may contain customer 104.
3. **Sort within each bucket by `customer_id`, then `order_time`** so block metadata has a chance to skip irrelevant regions.
4. **Store file/block statistics** so the engine can identify regions that cannot contain the result.

For `2026-07-02 AND customer_id = 104`, the engine first selects the July 2 partition. Under our illustrative rule, `104 mod 4 = 0`, so only bucket 0 can contain the result. Order O3 matches and returns 900 cents. This layout gives the engine an opportunity to read fewer files or blocks; the actual query plan and metadata determine how much it skips.

### Change one condition

Change the customer from 104 to 205 but keep July 2. The query selects the same date partition but bucket 1. There is no order for customer 205 on that date in our sample, so the result is empty. O2 belongs to July 1; it must not be returned just because its customer matches. The partition and bucket conditions must both remain correct.

If the query becomes “customer 104 across the whole month,” date partitioning cannot eliminate most dates because the query needs them all. Bucketing may narrow data inside each partition, but the engine still needs to consider all relevant partitions. If this query is as common as daily reports, compare a different layout, add a separate projection for this access pattern, or use a suitable index instead of assuming one layout serves every question well.

## 15. Choose a layout for a new workload

Before creating partitions or sort keys, write down a small table:

| Question | What to determine |
| --- | --- |
| Who reads the data, and why? | Reporting, record lookup, or rebuilding a projection |
| Which predicates are common? | Date, tenant, customer, status, numeric range |
| How much does each query read? | One record, one partition, or millions of rows |
| How does the data change? | Append, in-place update, late arrival, backfill |
| What can we measure? | Bytes scanned, file count, planning time, refresh lag, write amplification |

Then compare partitioning, bucketing, sorting, indexes, materialization, and normalization against the same workload. Do not choose a layout solely because one column appears often. Use query frequency, data distribution, actual volume, update rate, and freshness requirements.

## Check your understanding

**A table has too many small partitions. Beyond storage, which costs should you inspect?**

Consider the files and metadata the planner must discover, object-store requests, the number of tasks created, planning time, compression and I/O efficiency, compaction latency, and the effort of backfilling or cleaning up data. Then identify the cause: the partition key has too many distinct values, each partition receives too few records, or the writer creates too many files inside each partition. Combining files helps with part of the problem but does not fix the creation of too many empty partitions; changing the key may require rewriting data and must be balanced against older queries.

## Continue in the notes

- [Analytical data models and columnar storage](/en/notes/database/analytical-data-models-and-columnar-execution/) — fact/dimension tables, column scans, compression, and query execution.
- [Data encoding and binary formats](/en/notes/database/data-encoding-and-binary-formats/) — encoding, schema, and data compatibility.
- [Materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) — refresh, derived results, and freshness.
- [Storage models and pages](/en/notes/database/storage-models-and-pages/) — foundational storage layers.
- [Index design and query performance](/en/notes/database/index-design-and-query-performance/) — secondary indexes, access paths, and read/write costs.
- [LSM-trees and write-optimized storage](/en/notes/database/lsm-and-write-optimized-storage/) — memtables, SSTables, and compaction.
- [Full-text search and inverted indexes](/en/notes/database/full-text-search-and-inverted-indexes/) and [vector indexes and approximate search](/en/notes/database/vector-indexes-and-approximate-search/) — specialized search mechanisms in DDIA.

## 16. Chapter recap: each pattern puts cost somewhere

This chapter groups storage choices around one question: what does a query usually read, and at which step should we pay the cost? No layout wins for every workload. The table summarizes what each pattern optimizes and what it requires:

| Pattern | How it helps a query | Main cost or condition |
| --- | --- | --- |
| Horizontal partitioning | Splits data by rows so a query can skip unrelated regions, often by a low-cardinality attribute such as event time. | Keys with many distinct values, such as last names or cities, can create too many small partitions. |
| Vertical partitioning | Separates column groups so a reader opens only the attributes it needs. | Reconstructing a record requires joining the parts by a stable ID. |
| Bucket and Sorter | Bucketing groups high-cardinality values; sorting organizes data so relevant regions can be processed more efficiently. | Benefits depend on write/read compatibility, key, bucket count and query order; not every engine avoids a shuffle. |
| Metadata Enhancer | Uses statistics/metadata to skip files or data regions that cannot contain a result. | Metadata must be accurate, fresh enough and used by the engine; it does not remove work for regions that may match. |
| Dataset Materializer | Computes a complex query ahead of time so later reads do less work. | It trades for storage, refresh work, freshness lag and consistency with the source. |
| Manifest | Lists input files explicitly to avoid expensive listing operations. | The list must represent the correct input set for a run and have clear update/lifecycle rules. |
| Normalizer | Stores each fact where it can be updated consistently. | Queries join tables; distributed joins may exchange data over the network. |
| Denormalizer | Places data together for reads to reduce or remove repeated joins. | Copies can diverge, consume storage and make updates more expensive; a wide table needs a clear grain and domain boundary. |

With a One Big Table, a reader can access joined data without joining the source datasets for each query. A star schema still keeps facts and dimensions separate, so a query joins the fact to its direct dimensions. Therefore, the chapter summary’s statement that a Denormalizer removes joins applies to the flattened form in question; inspect the actual read model.

Storage optimization alone does not make data trustworthy or useful. Chapter 8 closes by noting that poor quality—such as missing, inaccurate, or inconsistent data—can still erode trust even when queries run quickly. The next chapter turns to data quality; the note on [data quality, schema evolution, and observation](/en/notes/messaging/data-quality-enforcement-and-schema-consistency/) explains checks and quality contracts.

## Sources and scope

- *Data Engineering Design Patterns*, Chapter 8, “Data Storage Design Patterns,” PDF pp.502–583: Horizontal and Vertical Partitioner, Bucket, Sorter, Metadata Enhancer, Dataset Materializer, Manifest, Normalizer, and Denormalizer. The book's examples cover several products; verify syntax and behavior for the engine in use.
- Footnote 1 on *Data Engineering Design Patterns* PDF p.583 recommends Denny Lee et al., *Delta Lake: The Definitive Guide* (2024), and Tomer Shiran et al., *Apache Iceberg: The Definitive Guide* (2024); footnote 2 recommends Ralph Kimball and Margy Ross, *The Data Warehouse Toolkit*, 3rd ed. (2013). These are further-reading references only; their contents are not summarized here.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 4, “Storage and Retrieval,” PDF pp.139–184: storage-engine context, OLTP versus analytics, file/table formats and catalogs, columnar layout, and connections to metadata and materialization. Deeper LSM/B-tree, indexing, in-memory database, query-execution, full-text, and vector concepts are routed to the Database specialist notes above rather than summarized shallowly here.
- Amazon Redshift, [Distribution styles](https://docs.aws.amazon.com/redshift/latest/dg/c_choosing_dist_sort.html): KEY/ALL/AUTO placement, join co-location, and storage/write trade-offs.
- [Apache Parquet file format](https://parquet.apache.org/docs/file-format/) — file structure and metadata.
- [Apache Parquet dictionary encoding](https://parquet.apache.org/docs/file-format/data-pages/encodings/) — per-column-chunk dictionaries, dictionary indices, and plain-encoding fallback when dictionaries grow too large.
- [Apache Iceberg specification](https://iceberg.apache.org/spec/) — metadata, snapshots, manifests, and partition evolution.
- [BigQuery: querying partitioned tables](https://docs.cloud.google.com/bigquery/docs/querying-partitioned-tables) and [querying clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables) — product-specific examples of partition and block pruning.
- [BigQuery partition metadata](https://docs.cloud.google.com/bigquery/docs/information-schema-partitions), [Databricks `DESCRIBE TABLE`](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-table), and [Iceberg metadata tables](https://iceberg.apache.org/docs/latest/spark-queries/) — examples of inspecting partition metadata; available fields differ by system.
- [Spark `DataFrameWriter.partitionBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.partitionBy.html), [Databricks partitioning](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-partition), and [Kafka producer partitioner](https://kafka.apache.org/44/configuration/producer-configs/) — product-specific ways to declare or calculate partition placement.
- [PostgreSQL 18 table partitioning](https://www.postgresql.org/docs/18/ddl-partitioning.html) and [Apache Iceberg partitioning](https://iceberg.apache.org/docs/latest/partitioning/) — range partitions, unique-key constraints, and partition evolution.
- Spark [`DataFrame.persist`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html), [`DataFrameWriter.bucketBy`](https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.bucketBy.html), and [SQL storage partition joins](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html#storage-partition-join) — reusing input, writing bucketed tables, and conditions for reducing shuffles.
- PostgreSQL 18 [`INSERT`](https://www.postgresql.org/docs/18/sql-insert.html) and [`CREATE TABLE AS`](https://www.postgresql.org/docs/18/sql-createtableas.html) — inserting query results into an existing table or creating a table from them.
- [Amazon Athena bucketing](https://docs.aws.amazon.com/athena/latest/ug/ctas-partitioning-and-bucketing-what-is-bucketing.html) and [`INSERT INTO`](https://docs.aws.amazon.com/athena/latest/ug/insert-into.html) — reading bucketed files, Hive/Spark formats, and the write limitation for bucketed tables.
- The [Apache Iceberg specification](https://iceberg.apache.org/spec/) for sort orders, [Databricks data skipping/Z-order](https://docs.databricks.com/aws/en/tables/data-skipping), and [liquid clustering](https://docs.databricks.com/aws/en/tables/clustering) — multidimensional layout behavior and engine/version-specific guidance.
- [Amazon Redshift interleaved sort keys](https://docs.aws.amazon.com/redshift/latest/dg/t_Sorting_data-interleaved.html), [BigQuery clustered tables](https://docs.cloud.google.com/bigquery/docs/querying-clustered-tables), and [Snowflake clustering keys](https://docs.snowflake.com/en/user-guide/tables-clustering-keys) — product-specific ways to organize and maintain data.
- The [Parquet file format](https://parquet.apache.org/docs/file-format/) and [page index](https://parquet.apache.org/docs/file-format/pageindex/) — footers, statistics, and optional metadata for excluding row groups or pages.
- [PostgreSQL 18 `ANALYZE`](https://www.postgresql.org/docs/18/sql-analyze.html) — planner statistics and manual refresh.
- [Amazon Redshift materialized views](https://docs.aws.amazon.com/redshift/latest/dg/materialized-view-overview.html), [refresh and interval behavior](https://docs.aws.amazon.com/redshift/latest/dg/materialized-view-refresh.html), and [the 2026 AUTO REFRESH behavior change](https://docs.aws.amazon.com/redshift/latest/mgmt/behavior-changes.html) — refresh timing, P206 per-view intervals, and version scope.
- [BigQuery materialized views](https://docs.cloud.google.com/bigquery/docs/materialized-views-intro), [incremental updates](https://docs.cloud.google.com/bigquery/docs/materialized-views-use), and [refresh management](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage) — supported operations, fallback, refresh intervals, and best-effort behavior.
- [Databricks materialized views](https://docs.databricks.com/aws/en/ldp/materialized-views) and [incremental refresh](https://docs.databricks.com/aws/en/ldp/incremental-refresh) — best-effort incremental refresh, compute requirements, and full-refresh fallback.
- [Delta Lake data skipping](https://docs.delta.io/optimizations-oss/), [Iceberg configuration](https://iceberg.apache.org/docs/latest/configuration/), and [Hudi metadata table](https://hudi.apache.org/docs/metadata/) and [metadata indexing](https://hudi.apache.org/docs/metadata_indexing/) — statistics scope, persistence, and conditions for file pruning.
- [PostgreSQL 18 `CREATE MATERIALIZED VIEW`](https://www.postgresql.org/docs/18/sql-creatematerializedview.html) and [`REFRESH MATERIALIZED VIEW`](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html) — stored definitions, replacement refresh, and conditions for concurrent refresh.
- [BigQuery materialized-view refresh management](https://docs.cloud.google.com/bigquery/docs/materialized-views-manage) — frequency caps, best-effort refresh, and delays when capacity is unavailable.
- [Delta Lake manifest integration](https://docs.delta.io/presto-integration/) and [Delta utility commands](https://docs.delta.io/delta-utility/) — symlink manifests for readers outside Delta-aware engines, generation, and update behavior.
- [Apache Iceberg specification](https://iceberg.apache.org/spec/) — snapshots, manifest lists/root, manifest entries, partitions, and metrics.
- [Apache Hudi metadata table](https://hudi.apache.org/docs/metadata/) — file index and reduced filesystem listing.
- [Amazon Redshift manifest loading](https://docs.aws.amazon.com/redshift/latest/dg/loading-data-files-using-manifest.html), [Google Storage Transfer Service manifests](https://docs.cloud.google.com/storage-transfer/docs/manifest), and [BigQuery file-set specification](https://docs.cloud.google.com/bigquery/docs/tables) — product-specific manifests for COPY, object transfer, and external tables.
- [Apache Spark SPARK-27188](https://issues.apache.org/jira/browse/SPARK-27188) — file-sink retention for Structured Streaming metadata logs, fixed in Spark 3.1.0.
- IBM, [Database normalization](https://www.ibm.com/think/topics/database-normalization) — functional dependencies, normal forms, and update/insert/delete anomalies.
- PostgreSQL 18, [Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) — primary and foreign keys, `UNIQUE`, `NOT NULL`, and `CHECK` constraints.
- Microsoft, [Star schema guidance](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema) — fact grain, dimension filtering/grouping, and snowflake-dimension trade-offs in a Power BI context.
- Ralph Kimball and Margy Ross, *The Data Warehouse Toolkit: The Definitive Guide to Dimensional Modeling*, 3rd ed. (Wiley, 2013) — cited by the DEDP author in footnote 2 on PDF p.583 as further reading; not used as a source for this section.
- [Apache Spark 4.3.0 Performance Tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html) — automatic broadcast thresholds, join hints, and distributed join strategies.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.618–619 (R0612), Figure 14-5: local partial aggregation, shuffle volume, an intermediate topic, and the final-stage parallelism limit.
