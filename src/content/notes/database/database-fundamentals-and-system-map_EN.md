---
title: "What Does a Database Do Inside an Application?"
category: "Database"
tags: ["database", "dbms", "architecture", "fundamentals"]
description: "Follow an order read and write to distinguish data, a DBMS, a storage engine, client/server deployment, and authoritative data from derived data."
updated: 2026-11-05
translationKey: "database/database-fundamentals-and-system-map"
---

A shop needs to store orders. At first, an application could append each order to a file. That may be enough when there is little data and only one process. The problem changes when two requests update inventory at the same time, a process stops halfway through a write, or the application needs to find every order belonging to one customer. The task is no longer just “write a few bytes to disk”: we need to know which data is valid, how concurrent operations interact, and which state we can trust after a failure.

A database provides an interface with more meaning than a raw file. The application describes what it wants to read or change; the database management system (**DBMS**) organizes the data, carries out the request, and applies the rules configured for that system. To understand a database, we can follow one order request from the application to the place where its data is stored.

## Logical data and physical data are two views

Inside the application, we might describe an order as ID `8042`, belonging to customer `17`, with a total of `680000`. That is the **logical** view: data has names, types, and business meaning. A storage device only reads or writes bytes in particular regions. How the DBMS encodes a row, places it in a page, organizes an index, and chooses files is the **physical** view.

Applications usually work with table and column names, keys, or a query API. They do not need to calculate which file byte currently contains order `8042`. The DBMS connects the logical representation requested by the application to the physical structures it uses to find, update, protect, and recover the data. Changing the page or index layout therefore does not necessarily require the application to change how it asks for an order.

Some terms are easy to conflate:

| Term | What does it refer to? |
| --- | --- |
| **Database** | An organized collection of data for storage and access; in conversation, the word can also mean the whole database system. |
| **DBMS** | Software that accepts requests, manages data, and enforces rules such as schemas, permissions, transactions, and recovery. |
| **Database engine / storage engine** | The component that organizes reads, writes, and data management in memory or on storage. Its boundary with other DBMS components depends on the design. |
| **Client** | A program that sends requests to the DBMS, usually an application together with a connection library or driver. |
| **Server / node** | A process or node that provides database service. A node is not necessarily one physical machine. |

When someone says “the database is slow,” that statement does not yet identify what to change. The application might be waiting for a connection, the server might be processing too many requests, the query planner might have chosen an unsuitable access path, or storage might need to read data from disk. We need to trace the request before drawing a conclusion.

## What happens to a query?

Suppose the `orders` table contains the following rows. We know that `order_id` is the primary key, and this example assumes the database has a suitable index on it.

| order_id | customer_id | total |
| ---: | ---: | ---: |
| 8042 | 17 | 680000 |
| 8043 | 17 | 240000 |

The application wants order `8042`:

```sql
SELECT order_id, customer_id, total
FROM orders
WHERE order_id = 8042;
```

Given the data and assumptions above, the expected result is one row: `(8042, 17, 680000)`. This result is inferred from the illustrative table; it is not the output of a command run against a particular DBMS.

In a client/server DBMS, a request often passes through these conceptual steps:

```mermaid
sequenceDiagram
    participant App as Application client
    participant Net as Server communication
    participant Query as Query processing and planning
    participant Exec as Execution engine
    participant Store as Storage engine
    App->>Net: Send query and parameters
    Net->>Query: Hand off the received request
    Query->>Query: Parse, validate, and choose an execution plan
    Query->>Exec: Pass the plan
    Exec->>Store: Find data through an access method
    Store-->>Exec: Return needed rows or pages
    Exec-->>Net: Produce the result
    Net-->>App: Return the result to the application
```

**Communication** receives the request from a client. The **query processor** analyzes the statement's syntax and meaning and checks the referenced objects; the access-control layer also needs to know what the request is touching. The **query optimizer** can then use the schema, statistics, and data placement to choose an **execution plan**. The same SQL statement can be executed in several ways; the plan describes the steps the DBMS will use to compute its result.

The **execution engine** carries out those steps. When it needs data, it calls an **access method** in the storage engine, such as looking up an index and reading the corresponding page. The storage engine turns read or write requests into operations on the data structures managed by the DBMS. If a plan needs data from multiple places in a cluster, the engine may coordinate work across other nodes. For now, the key point is that a query can pass through several layers before its result returns to the application.

This is a map for locating responsibilities, not a required module diagram for every product. Some DBMSs separate components into clear modules; others couple them tightly. “Storage manager” often refers to the group of responsibilities around storage, pages and buffers, access methods, transactions, and recovery. Not every product has a module with exactly that name.

## Writes also have to account for transactions

A read shows us the query path. Writing an order must also handle business rules and concurrent operations. A simple request might look like this:

```sql
BEGIN;

INSERT INTO orders (order_id, customer_id, total)
VALUES (8044, 17, 125000);

COMMIT;
```

The DBMS must check the statement and its applicable constraints, identify which transaction owns the operation, coordinate it with other transactions using a concurrency-control mechanism, and update the stored state. Many engines use a log or journal to recover after a crash. When a `COMMIT` is acknowledged as durable depends on the engine and its durability configuration; we should not assume that every data page was written directly to disk before the client received a response. Later notes will examine this ordering in detail.

We can see why coordination matters if two customers try to buy the last item. Initially, inventory is 1. If both requests read 1, each independently decides “one is available” and writes 0, the system could create two orders even though there was only one item. This is a dangerous schedule if the application performs a read followed by a write without protecting the invariant. A DBMS provides transactions, concurrency-control mechanisms, and constraints that an application can use to express a safer rule; merely “using a database” does not define that only one item may be sold. We still need to choose the right operation and enforce the business rule.

Similarly, if a process stops after writing part of an order but before completing the rest, the application needs to know whether the transaction committed, was aborted, or has an unknown outcome. A log or journal and a recovery manager help the DBMS restore state according to its engine protocol. Not all configurations make the same durability promise, and if a commit response is lost, the client may not know whether the server completed the transaction. Later notes will analyze these boundaries.

The important distinction is that **query execution** and **transaction management** are related but different jobs. A query plan explains how to compute a result. The transaction manager and concurrency/recovery mechanisms determine how changes interact, are acknowledged, and can be recovered within the DBMS's guarantees.

## Client/server and embedded describe process boundaries

In a **client/server** model, the application is the client and the DBMS runs as a separate server process. The processes exchange requests and results through a local or network protocol. They can run on the same machine; “server” does not mean the application must always connect over the Internet.

An **embedded database** places the engine in the same process as the application. SQLite is an example: the application calls the SQLite library, which reads and writes the database file directly. There is no separate SQLite server process in between. That does not mean SQLite only keeps data in RAM, nor does it mean every embedded database works the same way.

“Serverless” is also used for a cloud service operated by a provider. In that usage, the application team does not manage the server; the service still has processes and machines behind it. So distinguish **an engine running in the application's process** from **a server hidden by the provider**. “Managed or self-hosted” is a separate decision from “embedded or client/server.”

## Which database is the source of truth?

A system can contain several representations of the same information. Suppose `orders` is where the system first writes orders, and where disagreements about an order's total are resolved. In this application, it is the **system of record**, or authoritative source of truth.

The DBMS or application may maintain an index, view, cache, or copy for reporting from those order rows. This is **derived data** when its values are produced from data in another source. An index helps find records faster; a cache can avoid recomputation; an aggregate can answer a report. These are useful because different views of data can make queries faster.

But “derived” does not automatically mean “we can rebuild it whenever it is lost.” The original source and enough information to reconstruct the result must still exist. When the source changes, the system also needs a way to update or rebuild the derived copy; until that work catches up, a cache or aggregate can reflect older data. A database can hold both source-of-truth tables and derived structures. Their roles depend on how the application uses the data, not on the database product's name.

| Question | Shop example |
| --- | --- |
| Which copy decides the actual value of an order? | The source table designated as authoritative by the write process. |
| Which copy can be computed from other data? | An index or revenue aggregate, if the source needed to rebuild it remains available. |
| What if the two copies disagree? | Follow the system's rule: check the authoritative source, then repair or rebuild the derived copy. |

This distinction makes an architecture easier to reason about. If a copy exists only to make reads faster but nobody knows which data it came from, we will not know what to trust when it drifts.

## Indexes and views are derived data too

An index stores a way to find data; it is not an independent truth from the source table. When adding an index to a table that is still receiving writes, the DBMS must build it from a consistent state, account for changes made while the scan runs, and then keep it updated with later writes. If it scans once and publishes the index without handling intervening writes, a row inserted or changed between those steps may be missing.

This is why indexes usually live inside the DBMS transaction and storage boundary: when a transaction changes a row, the engine must keep the relevant auxiliary structures consistent under that product's guarantees. A materialized view also stores derived results, but refresh and delta-update behavior depend on the database. An external search index may be more specialized, but it must receive changes separately and can lag behind the source table. See the [B-tree note](/en/notes/database/btree-indexes-and-maintenance/) for index structure and the [derived-data note](/en/notes/database/materialized-views-and-incremental-maintenance/) for snapshots, catch-up, and safe publication.

## Read storage designs as choices for different questions

Chapter 4 connects storage mechanisms to workload shape instead of choosing one best engine for everything. OLTP often looks up a record or key range while handling many small transactions. A B-tree updates pages in place; an LSM groups changes in a log and later merges immutable files. The layout makes some operations cheaper and shifts work to reads, writes, or maintenance.

An analytical warehouse often scans many rows but reads only a few columns, so columnar storage, repeated-pattern compression, and batch processing can reduce the data read. Queries over multidimensional regions, words in documents, and semantically similar content have different shapes; they may use a spatial index, an inverted index, or a vector index, respectively. Those indexes generate candidates in different ways; they do not turn approximate results into guaranteed exact answers.

These storage and access methods can coexist in one product. Start a design choice from the actual queries and update requirements, then weigh read and write work, memory, accuracy, and maintenance. Search speed also does not replace requirements for correctness, transactions, or durability.

## Trace the system yourself

Suppose the application looks up order `8042` and receives `680000`.

1. Which part understands the syntax of `SELECT` and the table name? The **query processor** parses and validates the statement; access control checks the relevant objects.
2. Which part chooses between an index lookup and a scan? The **query optimizer** chooses an execution plan using the information available to the DBMS; the execution engine runs it.
3. If the storage engine returns the data, does that prove `orders` is always the source of truth? **No.** We need to know the application's write process and which copy it designates as authoritative.
4. If a database calls itself “serverless,” can we conclude there is no server process? **Not yet.** With SQLite's classic serverless model, the engine runs in the application process; a managed service may still use separate servers operated by its provider.

When reading a DBMS diagram or log, separate three questions: what the logical data means, which component processes the request, and where the final state is stored. That distinction is the foundation for learning workloads, queries, indexes, transactions, and recovery without collapsing every responsibility into one box called “the database.”

## Sources

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition, Chapter 1: data-intensive applications; systems of record and derived data.
- The same book, Chapter 4 Summary, PDF pp.174–175: OLTP and analytical workloads, LSM/B-tree storage families, and multidimensional, full-text, and vector search.
- The same book, Chapter 13, “Unbundling Databases” and “Creating an Index,” PDF pp.570–572: the DBMS abstraction boundary and building/updating an index while a table is receiving writes.
- Alex Petrov, *Database Internals*, Chapter 1, “DBMS Architecture”: common responsibilities of transport, query processor, optimizer, execution engine, and storage engine. The author notes that there is no single blueprint shared by all DBMSs.
- [SQLite: SQLite Is Serverless](https://www.sqlite.org/serverless.html) — distinguishes an engine in the same process from a provider-managed serverless service.
- [SQLite: Architecture of SQLite](https://sqlite.org/arch.html) — a concrete example of components inside one engine; its diagram is not a universal architecture for all products.
