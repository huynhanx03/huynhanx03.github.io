---
title: "How Databases Store Data: Rows, Columns, and Pages"
category: "Database"
description: "Follow data from a logical record down to storage blocks to understand row stores, column stores, pages, buffers, and why physical layout affects performance."
updated: 2026-11-05
translationKey: "database/storage-models-and-pages"
---

An application asks for “order 42,” but a storage device does not know what an order is. It reads and writes regions of bytes. A database must turn a logical row into a physical format, locate the region containing that row, bring the region into memory, and make updates recoverable after failures.

## How does a request move through a DBMS?

In a client/server model, an application sends a query over transport to a database node. The query processor parses and validates syntax/objects; access control checks privileges; the optimizer uses schema, statistics, and data placement to choose an execution plan. The execution engine runs operators in that plan and may call a local storage engine or send work to another cluster node.

A storage engine coordinates several roles: the transaction manager tracks begin/commit/abort; concurrency control handles conflicts using locks, MVCC, or another mechanism; an access method such as a heap, hash, or B-tree finds data; the buffer manager keeps active pages in RAM; and the recovery manager uses logs to restore state after a crash. Module names and boundaries differ by product, and performance optimizations can couple them more tightly than a conceptual diagram suggests.

This gives us better questions when a query is slow: is the client waiting on network or a server queue? Did the optimizer choose a poor plan? Is the lock manager waiting? Is the buffer manager repeatedly missing? Is the storage device slow? Looking only at total time can make different causes look like “the database is slow.”

For example, consider `SELECT total FROM orders WHERE id=42`: transport receives the request; the parser checks SQL; privileges are verified; the optimizer compares a table scan with a primary-key lookup; the execution engine calls the access method; the B-tree finds the page containing the key; the buffer manager returns it from cache or requests a read; concurrency control applies the rules that determine which row the transaction may see (MVCC is one implementation); and the result returns to the client. Each step can be a different bottleneck with different metrics.

## Workload is another classification axis

**OLTP** commonly handles many short requests, small transactions, and point/range lookups; **OLAP** commonly scans large datasets for aggregates; **HTAP** combines both but must manage resource competition between scans/ingest and interactive transactions. A database can also separate frequently accessed hot data, long-retained cold history, and large blobs into different storage approaches. These describe workload, not a required file format: row/column layout, RAM/disk, and SQL/NoSQL are other classification axes.

## From a table to files and pages

A DBMS usually separates at least three layers: the logical structures queried by an application, the storage structures managed by a storage engine, and the device or filesystem that ultimately holds bytes. A single `SELECT` can pass through a parser, optimizer, access method, and buffer manager before requesting a page from the operating system.

Disks and SSDs transfer data in units larger than one SQL value. A database groups several records or index entries into a **page** (also called a block in some contexts). A page is a common unit for caching, reading, writing, and space management. Page sizes and formats depend on the engine: PostgreSQL 14 commonly uses 8 KiB pages; InnoDB's default index page is 16 KiB unless a different setting is chosen when the instance is initialized. These are product-specific examples, not universal rules.

A large table may span many pages. The engine needs ways to locate a page, find a row inside it, and handle a row that no longer fits in the remaining free space. It must also distinguish data pages from index pages and metadata. PostgreSQL 14's [page layout documentation](https://www.postgresql.org/docs/14/storage-page-layout.html) describes its header, item identifiers, and data area; InnoDB has its own record and page formats, documented in [InnoDB physical structure for MySQL 8.4](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html).

Databases use their own file formats to optimize three goals together: reduce metadata/space per record, find records in fewer steps/page transfers, and update as few bytes/pages as possible. An index is an auxiliary structure mapping a search key to a row or primary key; it uses space and must be updated with data, but avoids scanning the whole table. A data file usually holds records and an index file holds lookup paths; an index-organized engine may combine both roles in one tree.

We can trace the path from a logical structure to physical storage like this. These are alternative layouts; a database does not necessarily create exactly one file per table:

```mermaid
flowchart LR
    T["Logical table: orders"] --> S["Storage layout"]
    S --> RF["Row-oriented files"]
    RF --> RP["Data pages"]
    RP --> RR["Record: id, year, amount, customer_id"]
    S --> CF["Column-oriented files"]
    CF --> CP["Pages by column"]
    CP --> CR["year: 2025, 2025…  |  amount: 18.50, 6.00…"]
```

In a row store, a page usually contains several complete or nearly complete records. In a column store, the pages for `year` and `amount` hold sequences from the same column. To combine them into individual orders, the format must preserve row alignment or the corresponding row identifiers. How those identifiers are stored depends on the engine and file format.

## Why do disk-resident structures differ from in-memory ones?

An HDD moves its read head and waits for the platter to rotate to another position; a random seek can cost much more than reading a contiguous run of blocks. HDD-oriented structures therefore try to reduce jumps and use sequential I/O. An SSD has no mechanical head, so random reads are usually less disadvantaged, but page/block transfers, queue depth, controller parallelism, and write amplification still matter.

NAND flash commonly reads/writes in pages but erases larger blocks. The controller's Flash Translation Layer (FTL) maps logical blocks to physical pages, collects garbage, and moves live pages before erasing a block; a small/random write can therefore trigger more internal work. Filesystem and database add buffering/logging layers above that. “SSD is fast” does not mean every random write is free, and a benchmark should use production-like devices, filesystem, queue, and block size.

## Does a database run mainly in RAM or on disk?

“The data is in RAM” does not tell us whether RAM holds the authoritative copy or only a copy used to speed up reads. Start with this question: if the process or the whole machine stops, can the system afford to lose that data?

| System type | What is RAM holding? | What happens after a process or machine stops? |
| --- | --- | --- |
| Cache holding copies | Results that can be rebuilt from another source | The cache may disappear; the application reloads it from the source of truth. Memcached is DDIA's cache-only example. |
| Main-memory database | The primary working data, accessed directly in RAM | Recovery needs a log, snapshot, copy on another node, or a combination; the amount of acknowledged data retained depends on the specific policy. |
| Disk-resident database with a buffer cache | Hot or recently used pages | Durable storage holds the persistent data; after cache loss, a later read must load pages again. |

These rows describe data roles, not product guarantees. A main-memory database can still persist data; a disk-based database can serve most reads from RAM when its working set fits in the buffer cache. The cost per gigabyte of RAM has fallen, and a dataset can be spread across the memory of multiple machines, but capacity, replica cost, and recovery still need to be planned.

### How does a main-memory database retain data after a failure?

There is no single method. The book describes approaches such as battery-backed RAM (rare), writing changes to a durable log, taking periodic snapshots, or keeping a copy on another machine. On restart, a system may load a snapshot and replay the log, or recover from a replica. These methods can be combined, but they provide different guarantees: ask which failures an acknowledged write survives and how far a replica may lag.

Some systems write a sequential log and take snapshots in batches; disk need not be on the normal read path. “In-memory” therefore usually describes where the primary structures serve queries, not “uses no disk.” Asynchronous persistence can, in turn, leave recent data not yet written durably. DDIA names Redis and Couchbase as examples in the context of asynchronous disk persistence; do not infer a product's current durability from its name or from one mode described in a book.

### Why can a main-memory database be faster?

“RAM is faster than disk” is not the whole explanation. A disk-resident database also serves hot pages from its buffer cache; if the working set fits in RAM, many reads do not touch the device. An engine designed around RAM may be faster because its data structures and pointers suit memory access and avoid some work to encode or decode a disk-oriented layout. Structures such as sets or priority queues can also be easier to use directly in RAM than to maintain in a durable on-disk form.

DDIA uses VoltDB, SingleStore, Oracle TimesTen, and RAMCloud as examples of systems oriented around in-memory data; it also mentions Redis and Couchbase in the context of asynchronous persistence. These examples help distinguish storage designs; they are not guarantees about current versions, default settings, or durability. A performance comparison should hold workload, working set, durability policy, and replication constant. Comparing a RAM read with a cold disk read is unfair if the other database has a warm buffer cache.

## Row stores and column stores

### Row layout: fetch many fields from a few records

With **row-oriented storage**, columns from the same row are stored close together. When an application fetches an entire order by key, the engine may read a few pages containing that row's columns. This layout suits many transactional workloads: reading or changing a small number of rows while using several attributes from each row.

### Column layout: scan a few fields across many records

With **column-oriented storage**, values from the same column are stored close together. An analytical query that aggregates one column across millions of rows can read mostly that column instead of bringing every column into memory. Similar values also tend to compress well. Reconstructing a complete row may require reading several column regions, however, and updating an individual cell can involve different work.

### Vectorization, hybrid layouts, and workload limits

Do not turn this into a rule that “OLTP is always row, analytics is always column.” Engines may use hybrid layouts, store selected columns separately, or optimize for several query shapes. The useful questions are which units the workload reads and writes, how much data it scans, and how the engine actually organizes pages.

Columnar scans can also process many values of one type with vectorized operations, compress better because similar values sit together, and read only the required columns. Row layout often helps when fetching many fields from a few records; column layout often helps when scanning many records but only a few fields. Reconstructing rows or frequently updating one cell can shift the tradeoff.

## Estimate pages before benchmarking

Assume 1 million orders, an average row size of 256 bytes, and 8 bytes per order for each of the `year` and `amount` columns. Assume 8 KiB pages. Ignore headers, slots, row-identity metadata, indexes, padding, compression, and fragmentation so the arithmetic isolates the effect of layout. This is a paper estimate, not a measurement of PostgreSQL, MySQL, or a particular device.

A query that sums `amount` for 2025 in a row store without a suitable index or partition must inspect records to check `year`. If it scans the whole table, the approximate data volume is `1,000,000 × 256 = 256,000,000` bytes, or `256,000,000 ÷ 8,192 ≈ 31,250` pages. A column store can scan just the two needed columns: `year` for filtering and `amount` for summing. Their raw data is about `1,000,000 × (8 + 8) = 16,000,000` bytes, or about `1,954` pages. Under these assumptions, the column scan touches roughly 16 times fewer pages. Compression, metadata that skips pages, data grouping, and indexes can change the actual count.

By contrast, to fetch one order by `order_id`, a B-tree does not compare the key with all million rows. If the tree has three pages from root to leaf and the leaf points to a separate heap, a cold lookup may need about three index pages plus one data page. The root and upper pages are often cached; a clustered table may store the record in the leaf and avoid the heap step. A real tree can be taller or shorter depending on page size, key width, entries per page, and layout.

Once a page is in RAM, comparing a few more keys is often cheaper than waiting for another page read from storage. An access method therefore aims to reduce page misses, not necessarily to minimize the total number of comparisons. Estimate which pages are touched, whether they may already be cached, and whether reads are random or sequential.

### A wide-column store is not columnar analytics

A **wide-column store is not a columnar analytics store.** A Bigtable/HBase-style model looks up by row key and organizes column families, qualifiers, and timestamped versions. Rows can have different sparse qualifiers; a column family is often a physical organization/storage unit. The row key determines locality and range-scan behavior. In systems partitioned by key range, sequential keys can concentrate writes in one region; this is a risk of a particular partitioning and key pattern, not an inherent property of every wide-column database. This model fits deliberate key or key-range access; it does not automatically replace relational joins or columnar aggregates.

## Inside a page

A page needs metadata so the database can identify its format, count its items, locate free space, and protect integrity. A common design for a page containing variable-length records is a **slotted page**:

1. A header sits at the beginning of the page.
2. A slot array records the location and length of each cell.
3. Cells are often placed from the end of the page while the slot array grows from the beginning.
4. The gap between them is available for inserts or updates.

Slots indirectly point to cells instead of requiring a cell to stay at a fixed position. If a live record moves within the same page during compaction, the engine can update the slot's offset without moving every other cell in key order. A page-plus-slot locator is still a physical tuple location, not a durable business ID: if a tuple moves to another page or is reclaimed, its locator may change or stop being valid. Exact layouts differ among engines.

Deleting a cell does not mean that all of its space is immediately reusable by another cell. A page may mark a slot as free and record free-space segments; after many inserts, updates, and deletes, those segments can become fragmented. The total free bytes may be large enough while no single contiguous segment is long enough for the new record. The engine can compact the live cells to defragment the page; if there is still not enough room, a large record may need an overflow page or separate storage. That is why “how many free bytes remain?” and “can this record fit here now?” are different questions.

A cell contains encoded fields. Numbers may use binary representations; strings may need a length and encoding; nullable values need a null marker; flags can be packed to save space. The format must support correct reading across version changes and detect damage such as a corrupted page. File formats, checksums, alignment, and upgrade rules are therefore part of storage design, not decoration.

PostgreSQL tuples do not span multiple pages. For some large variable-length types, PostgreSQL can compress a value and/or split it into chunks in an associated TOAST table, while the main tuple keeps a small representation. A query that does not use the large column may avoid reading its out-of-line data; a query that needs it may have to read extra pages. Details and thresholds depend on data type, configuration, and version; see [TOAST in PostgreSQL 14](https://www.postgresql.org/docs/14/storage-toast.html). Other databases have their own mechanisms.

## An index is another storage structure

An index is not a free list attached to a table. It is a data structure with its own pages, ordered keys or buckets, row references, metadata, and maintenance costs. Depending on the engine, a table may be a separate heap with secondary indexes pointing to tuples, or the table data may be organized by a primary index. A secondary index may then point to a primary key instead of directly to a row location.

This explains why a wide primary key can make secondary indexes larger in some engines and why changing indexes requires additional writes. Details are product-specific: InnoDB organizes table data by a clustered index, while PostgreSQL heap and index structures have separate lifecycles. The note on [B-trees and indexes](../btree-indexes-and-maintenance/) continues with how an index finds keys.

### Heap, hash, sorted files, and tree-organized data

No single layout fits every access pattern. These four forms show how record ordering changes lookup:

| Form | How records are placed | Access it often helps |
| --- | --- | --- |
| Heap file | No order is maintained by search key; many systems can add records to free space or near the end of the file. | Appending and full scans; finding a key usually needs an index or scan. |
| Hash-organized | A hash of the key selects the bucket containing a record. | Equality lookup; hashing does not preserve key order for scanning a range. |
| Sorted file/run | Records are sorted by key inside an immutable file. | Sequential reads and range scans; inserts/updates often create a new run and merge/compact it instead of inserting anywhere in the file. |
| Index-organized tree | A tree such as a B-tree divides keys across ordered pages. | Point lookups and range scans; updates must modify pages and may cause splits/merges. |

Sorted runs and B-trees both order keys but change differently: a run is usually immutable after it is written, while a B-tree updates pages in place under the engine's recovery mechanism. An LSM combines a memory buffer with sorted runs and compaction; the [LSM note](../lsm-and-write-optimized-storage/) explains its read/write path in more detail.

### Index files and record locators

A secondary index can point directly to an offset/row locator or store a primary key and go through the primary index. Direct pointers save a read but must be updated when records move; indirection costs another lookup but lets the storage layer move records without rewriting every secondary index. This trades read-path work against write/maintenance cost. InnoDB uses its clustered primary index as the main row structure; PostgreSQL heap and index are separate relations. Although a physical locator helps the engine reach a tuple, applications should not treat it as a substitute for a stable primary key.


### A primary index can add an indirection step

The names **primary key** and **primary index** describe different things. A primary key is a data-level rule: its value uniquely identifies a row. A primary index is the physical structure that finds rows by that key, or by whichever key the engine uses as its main access path. Many systems build a primary index from the primary key, but a SQL constraint and a page layout are not the same thing.

### Clustered order and physical row placement

**Clustered** describes the relationship between index order and row placement. When rows are stored in the order of a search key, the index is clustered by that key; an index that does not determine the physical order of rows is called nonclustered or unclustered in the relevant context. An index-organized table stores rows inside the index structure, so it is clustered by its organizing key. Another engine may keep a separate heap while still trying to maintain locality for an index. Terminology differs across products, so check whether documentation means row order, payload stored in leaf pages, or how secondary indexes refer to rows.

If an index is ordered by key while the data lives in a separate file, an index entry needs enough information to locate a record: perhaps an offset, row locator, or bucket ID. When a record moves, an old offset can become invalid. Indirection through a primary key reduces the number of places to update when data moves, but a secondary-index lookup may require another lookup. Some designs use a hybrid: try the offset first, then fall back through the key if the location has changed. This is a choice between read cost and index-update cost; no option is best for every workload.

### Updates and deletes can leave older versions behind

Not every storage engine immediately overwrites or removes the old bytes in a page. In some log-structured designs, an update creates a new entry for the same key, while a delete creates a **tombstone** containing the key and version or time information. Reads must select the newest valid value and avoid exposing an older copy just because it lives in another file.

Data shadowed by a newer value still occupies space until cleanup reads the relevant regions, keeps live versions, and writes them to a new location. LSM calls this work compaction; other structures have their own reclamation mechanisms. A `DELETE` can therefore finish by writing a small marker while space reclamation happens later. If a tombstone is removed too early while a replica or old run still contains the previous record, deleted data can reappear.

Do not conflate a “version” with a “dirty page.” They describe different states:

| Concept | What question does it answer? | Example |
| --- | --- | --- |
| Record version | Which old and new values exist, and which may a transaction see? | MVCC may retain tuple versions by transaction; an LSM may retain several values for one key before compaction. |
| Dirty page | Does the RAM copy of a page differ from the copy on storage? | Updating a tuple makes its cached page dirty; that page must be flushed before it can be evicted. |
| File/page format version | Which layout should a reader use to interpret these bytes? | A page or file header identifies how to decode cells; it is not a row version. |

A row can have several versions while its page is clean. A page can be dirty because an index or metadata changed, even when there is no multi-version row. A file-format change is a byte-compatibility problem, not a rule about which data a transaction can see.
## Three axes for comparing storage engines

Instead of memorizing structure names alone, ask three questions:

| Axis | Question | Common tradeoff |
| --- | --- | --- |
| Buffering | Are writes collected in memory before flushing a block? | Batching amortizes I/O, but unflushed data needs log/recovery and extra memory. |
| Mutability | Are pages/files updated in place or are new immutable runs/pages created? | In-place updates reduce copying but need concurrency/recovery; immutable files support snapshots but need merge/GC. |
| Ordering | Are records stored by key or by insertion/append order? | Key order supports range scans; append order helps sequential writes but queries need other indexes/merges. |

The axes are relatively independent: a B-tree can use buffering; a Bw-tree takes B-tree inspiration but uses immutable deltas; an LSM combines a memtable, immutable sorted files, and compaction. They help explain why two engines that both call an index a B-tree can still have very different write paths and maintenance.

As a broad guide, a B-tree often gives a short, predictable point-lookup path: follow a small number of pages from root to leaf. An LSM often batches writes in RAM and writes larger runs, which can suit write-heavy workloads; in exchange, a lookup may need to check several runs, and compaction must keep up with incoming writes. A B-tree range scan follows the tree's order; an LSM must merge ordered ranges from several runs. Both have write amplification and space costs, but for different reasons. These are tendencies for forming hypotheses, not guarantees: DDIA stresses that results depend on the workload and engine implementation. The [B-tree note](../btree-indexes-and-maintenance/) and [LSM note](../lsm-and-write-optimized-storage/) follow each read/write path in more detail.

## A buffer cache changes how often storage is touched

Databases usually keep pages in a buffer cache to avoid reading them from the device again. If a query needs a page already in cache, that is a cache hit. If not, the engine must read it; when the cache is full, it chooses a page that is no longer in use and can be evicted. RAM is faster than both SSDs and HDDs. SSDs remove some costs of HDDs but still have finite latency and bandwidth, so avoiding page misses still helps.

A query that reads 100 rows does not necessarily cause 100 storage reads. Several rows may share a page, the page may already be cached, and the access pattern may be sequential. Conversely, an index lookup that jumps among many pages can cause many cache misses even when it returns few rows. To reason about performance, distinguish the logical row count from the number of pages touched.

The **working set** is the set of pages a workload repeatedly needs during a period of activity. If this hot set fits in the buffer cache, many later reads can be cache hits even when the whole database is larger than RAM. If the workload cycles through more pages than the cache can hold, pages may be evicted and then read again, increasing storage access. The dataset's total size alone does not tell us whether the cache is large enough; the access pattern and actual working set matter.

For an updated page, the basic path is: the page is loaded into cache; an update makes its RAM copy differ from the disk copy and marks it **dirty**; before a dirty page can be evicted, the engine must flush it, or a background writer may flush it earlier to reduce the wait when space is needed. In a WAL-based system, the log describing a change must be durable before the corresponding data page is written; checkpoints coordinate the log with flushed pages so recovery can determine which log records are still needed. If the machine stops, the cache is lost, but durable log records can help reconstruct committed changes.

This does not mean that every `COMMIT` must wait for the entire data page to reach its final location. In a WAL design with synchronous commit, the database may acknowledge after the required log records are durable; the data page can be written later. The exact `COMMIT`, flush, and durability policy depends on the engine and configuration. Keep the distinction: WAL protects recovery, while a dirty page means the primary page copy has not yet been synchronized.

## Logical data does not reveal the whole physical layout

Two tables with the same SQL schema can use different layouts, page sizes, compression, and location methods. Physical layout affects write amplification, locality, cache hits, compression, index size, and vacuum or compaction work.

When diagnosing a workload, start with its access pattern: which columns do queries need, which keys do they filter on, do they scan sequentially or jump between pages, are writes ordered or random, and can updates make rows larger? Then inspect cache and I/O statistics, index sizes, and storage state for the actual engine. Do not infer an optimal configuration from a table diagram alone.

## Try reasoning about another query

Suppose a query no longer fetches one order; instead, it sums `amount` for every order from 2025. In the estimate above, why does the row store read more bytes than the column store? If there is already an index ordered by `(year, amount)`, is the full-table scan estimate still correct?

**Explanation:** The row store must read records to check the year and get the amount, while the column store can scan just those two columns. A covering index on `(year, amount)` may let the engine scan a range of index entries without opening heap records, so the row-store full-table estimate no longer applies as written. But the index still occupies pages, must be maintained on writes, and requires reading the leaf pages containing matching entries. Actual page counts depend on data, indexes, cache, compression, and layout; inspect the plan and measurements for the engine in use.

Sources checked: *Designing Data-Intensive Applications*, 2nd edition, Chapter 4 (PDF pp. 139–158, 174–175); *Database Internals*, Chapters 1, 3, and 5, especially page layout, slotted pages, free-space management, buffer management, and checkpoints/WAL; [PostgreSQL 14 page layout](https://www.postgresql.org/docs/14/storage-page-layout.html), [PostgreSQL 14 TOAST](https://www.postgresql.org/docs/14/storage-toast.html), and [MySQL 8.4 InnoDB page structure](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html).
