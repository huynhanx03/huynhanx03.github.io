---
title: "Design a Database and Defend Each Decision"
category: "Database"
tags: ["database", "system-design", "transactions", "case-study"]
description: "Follow a store from requirements and data modeling through transactions, indexes, recovery, and evidence-based scaling decisions."
updated: 2026-10-27
translationKey: "database/database-design-case-study"
---

A store needs to accept orders, track available stock, preserve the price a customer agreed to, and produce sales reports. The design question is not “Which database is the strongest?” It is: what must the system keep true, which operations happen often, and when does a choice stop meeting the requirements?

This note builds one design from the store’s needs. We start with a relational database on one primary, then work through its schema, queries, transactions, retries, backups, and reports. A replica or shard appears only when a measured requirement shows that the current design is no longer enough.

To keep the example focused on database behavior, assume each order uses one currency, has no tax or discount, uses no dirty reads, and becomes accepted when its transaction commits. Payment and shipping integrations are outside the example. If we add currencies, promotions, cancellation, or refunds, those rules must become part of the snapshots and invariants instead of being inferred from the current catalog price.

## Start with what must never go wrong

Before choosing tables or indexes, write business rules in a form that can be checked:

| Requirement | Checkable rule |
| --- | --- |
| Never oversell stock | The quantity available to sell never falls below zero. |
| Keep an order consistent | An accepted order includes every line and every stock reduction; if any line lacks stock, none of the changes is recorded. |
| Preserve historical prices | Each order line keeps the price accepted at purchase time, even if the product price changes later. |
| A retry does not create another order | While the request key is retained, the same customer and request ID create at most one committed order; reusing the ID with different content is rejected. |
| Give the report a precise meaning | “Value of accepted orders” uses price snapshots and does not change with the current catalog price. |

These are design invariants. “Fast reports” or “always available” need numerical targets: how many queries, maximum latency, allowed downtime, RPO (the maximum acceptable data loss), and RTO (the maximum recovery time). If those numbers are not known yet, we can measure and set them later; we should not pretend that a particular design meets an SLA that was never specified.

## Choose a data model for the relationships we must preserve

An order contains multiple products, and the same product can appear in many orders. Stock changes per product, while each order must preserve its own history. The relationships, foreign keys, and multi-table transaction make a relational model a suitable starting point for this case.

~~~mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER ||--o{ REQUEST_DEDUP : submits
    REQUEST_DEDUP o|--|| ORDER : identifies
    ORDER ||--|{ ORDER_ITEM : contains
    PRODUCT ||--o{ ORDER_ITEM : referenced_by
    PRODUCT ||--|| INVENTORY : has

    CUSTOMER {
        bigint customer_id PK
    }
    PRODUCT {
        bigint product_id PK
        string sku UK
        decimal current_price
        string currency
        boolean active
    }
    INVENTORY {
        bigint product_id PK, FK
        int available_qty
    }
    ORDER {
        bigint order_id PK
        bigint customer_id FK
        timestamp accepted_at
        string status
        decimal total_amount
        string currency
    }
    ORDER_ITEM {
        bigint order_id PK, FK
        int line_no PK
        bigint product_id FK
        string sku_snapshot
        string title_snapshot
        int quantity
        decimal unit_price_snapshot
    }
    REQUEST_DEDUP {
        bigint customer_id PK, FK
        string request_id PK
        string payload_hash
        bigint order_id FK, UK
    }
~~~

The names in the diagram are logical relations; data types, key syntax, and index definitions must be adapted to the chosen DBMS. In this example, **available_qty** is the quantity currently available to sell. It is not a history of stock movements. If we need to trace each stock change, we can add a movement ledger, but then the ledger write and balance update must happen in the same transaction and be checked as another invariant.

**products.current_price** serves the current catalog. When an order is placed, we copy the price, SKU, and display name needed for history into **order_items**. If the catalog changes tomorrow, an old order still describes what the customer accepted. **orders.total_amount** is also a snapshot for faster reads; because it duplicates information from the order lines, the transaction must ensure it equals quantity times snapshot price under the selected rounding and currency rules. If we do not need to read the total often, we can omit the column and calculate it from **order_items**; then reading an order requires an aggregate.

The foreign key to **products** links an order line to the catalog, while the snapshot fields preserve history if the product is discontinued. Choose a deletion policy deliberately: usually we deactivate a product instead of physically deleting one referenced by old orders. A catalog cleanup should not accidentally erase sales history.

A row in **request_dedup** is visible only when its transaction commits. While an order is being created, **order_id** can temporarily be null; before commit, we must link it to the correct order. A unique constraint on order_id prevents two request keys from pointing to the same order if this model requires a one-to-one relationship.

## Index only for real queries

Start from access paths before adding indexes:

| Operation | Filter and order | Initial index to consider |
| --- | --- | --- |
| Find a product by SKU | sku = ? | Unique index on products(sku). |
| Find a product’s stock | product_id = ? | Primary key inventory(product_id). |
| Read an order’s lines | order_id = ?, ordered by line_no | order_items(order_id, line_no). |
| List a customer’s latest orders | customer_id = ?, newest first | orders(customer_id, accepted_at, order_id), with direction suited to the dialect. |
| Deduplicate a request | customer_id = ? AND request_id = ? | Unique key on the pair. |

For example, a query for a customer’s order history might be:

~~~sql
SELECT order_id, accepted_at, status, total_amount, currency
FROM orders
WHERE customer_id = :customer_id
ORDER BY accepted_at DESC, order_id DESC
LIMIT 20;
~~~

The filter starts with customer_id; the two sort columns provide a stable order when multiple orders share a timestamp. This column set is a hypothesis based on the access pattern, not a promise that every optimizer will use the index. Once representative data is available, inspect the execution plan, estimated and actual row counts, and the write cost of maintaining another index. An index makes particular queries cheaper, but every row change must maintain that extra structure.

A report must also say exactly what it counts. To sum the value of accepted orders by day:

~~~sql
-- Pseudocode: calendar_day converts an instant to the report's timezone.
SELECT calendar_day(accepted_at, :report_timezone) AS accepted_day,
       currency,
       SUM(total_amount) AS accepted_order_value
FROM orders
GROUP BY calendar_day(accepted_at, :report_timezone), currency;
~~~

Here, calendar_day is a placeholder for converting a timestamp to a date in the report’s timezone; the function and timestamp handling depend on the SQL dialect. accepted_at must follow one consistent rule, such as the time the application records the order inside the transaction; that timestamp alone does not prove exact commit order. We call this **accepted order value**, not accounting revenue: tax treatment, cancellations, refunds, and revenue recognition have not been specified in this example.

## Place an order inside a clear transaction boundary

Suppose the catalog and stock start as follows:

| Product | Current price | Available |
| --- | ---: | ---: |
| 101 — Coffee | USD 12.50 | 3 |
| 202 — Filter | USD 4.00 | 1 |

Customer 42 sends request R-884 for two Coffee and one Filter. Its snapshot total is 2 × 12.50 + 1 × 4.00 = USD 29.00; after the order commits, one Coffee remains and no Filter remains. At the same time, customer B also wants two Coffee. If both requests read “3 left” and independently write “1 left,” the stock count can be wrong. A read followed by a separate write does not make an atomic reservation.

We define an order as accepted only if every line has enough stock. Before the transaction, validate the customer, positive quantities, one currency, and canonical line order; if a request repeats a product, combine the quantities or reject it according to the API contract. The conceptual flow inside one transaction is:

1. Begin a transaction and claim the pair (customer_id, request_id) under a unique key. Store a fingerprint of the canonicalized payload so the system can detect an ID reused with different content.
2. Read and lock the required product rows in a consistent ID order. Confirm each product is active, then take its price snapshot. A consistent lock order reduces some deadlocks; it does not eliminate all of them.
3. For each product, decrement stock conditionally: update only when available_qty >= quantity. Check that each update affected exactly one row.
4. If any product is short, roll back the entire transaction. Earlier stock reductions, the incomplete request record, and the order data all roll back together.
5. If every line succeeds, write the order, its order items with price snapshots, and the calculated total; link the request record to the order.
6. Commit. Return the order ID only after the commit succeeds.

The SQL pseudocode below shows the important condition. It is not copy-and-paste syntax for every engine:

~~~sql
BEGIN;

-- Claim a stable request key; reject the same key with a different payload.
INSERT INTO request_dedup (customer_id, request_id, payload_hash)
VALUES (:customer_id, :request_id, :payload_hash);

-- For each item, in a consistent product_id order:
UPDATE inventory
SET available_qty = available_qty - :quantity
WHERE product_id = :product_id
  AND available_qty >= :quantity;
-- If affected_rows != 1, ROLLBACK the entire order.

-- Insert the order and price/name/SKU snapshots, then link request_dedup.
COMMIT;
~~~

If the request key already exists, do not continue to the stock updates: read the stored result, compare fingerprints, and return the same order when the payload matches; reject it otherwise. Some dialects abort the transaction after a unique-key error, so reading the existing result may require a new transaction or dialect-specific conflict-handling syntax. The pseudocode omits that syntax.

The conditional update combines the check and decrement in one write that the database serializes on the inventory row. Assume transaction A buys two units while three remain and commits before transaction B is reconsidered: B can decrement only if at least two units are still available. If A rolls back instead, B may succeed against the restored stock count. Verify the exact locking, waiting, and condition-evaluation behavior on the selected engine and isolation level. If every stock-write path uses this rule, concurrent reads alone cannot drive available_qty below zero.

~~~mermaid
sequenceDiagram
    participant A as Customer A
    participant B as Customer B
    participant DB as Database
    A->>DB: Decrement 2 when available_qty = 3
    DB-->>A: Succeeds; 1 remains
    A->>DB: Commit order A
    B->>DB: Decrement 2 when current available_qty = 1
    DB-->>B: Updates 0 rows
    B->>DB: Roll back the entire order
~~~

Request R-884 also decrements one Filter in the same transaction. If customer B has already decremented another product before discovering that Coffee is unavailable, rollback must undo that decrement too. This is the logical outcome the design must preserve; a database may implement it through waiting, conflicts, or errors depending on isolation and dialect.

An order with several products holds several locks until commit. Two requests that lock products in different orders can form a wait cycle. A consistent lock order reduces the chance, but the application still needs to handle deadlocks or serialization failures by retrying the **whole transaction** with the same request ID. Do not retry just the stock decrement and then continue writing the rest.

Quantities must be positive; available_qty must be NOT NULL and constrained not to fall below zero; prices need an exact numeric type and a rounding rule. Use CHECK constraints, suitable types, or validation at multiple layers according to engine support. Application validation does not replace a database check when another job or write path can create invalid values. A simple database CHECK generally cannot aggregate rows from another table, so the order total must be computed and written in the same transaction or verified by another mechanism.

### When the same request is sent again

Suppose the transaction committed, but its response was lost on the network. The client does not know whether the order exists. Sending a new request ID could create a second effect. Sending the same (customer 42, request R-884) with the same payload lets the unique key find the recorded result; the server returns the existing order without decrementing stock again. If the fingerprint differs, the server rejects reuse of that ID.

~~~mermaid
sequenceDiagram
    participant C as Client
    participant DB as Primary
    C->>DB: Send request R-884
    DB->>DB: Write order, decrement stock, store request key
    DB-->>C: Commit completes; response is lost
    C->>DB: Retry R-884 with the same payload
    DB-->>C: Return the stored order without another decrement
~~~

State the guarantee’s boundary: this example deduplicates **committed orders** by (customer_id, request_id). If the transaction fails because stock is insufficient and rolls back, the request key rolls back too; a later attempt may succeed after stock is replenished. If the product must return exactly the same failure on every retry, the design must durably record rejected outcomes and manage request state separately. The retention period for idempotency records also limits how long deduplication works; deleting a record too early can let a late retry create another order.

After a timeout, do not infer “not committed.” Ask the primary using the request ID; if the outcome is still unknown, retry with the same ID. A lagging replica may report “not found” even though the primary committed, so do not use a stale replica to decide whether to create a new effect.

## Scale only when the workload provides evidence

At first, one primary keeps the catalog, inventory, orders, and request records inside the same transaction. A verified backup protects recovery; a backup does not serve queries and does not continuously update like a replica.

~~~mermaid
flowchart LR
    A[Application] -->|place order and check stock| P[(Primary database)]
    P -->|WAL / binlog / backup stream| B[(Backup and archived logs)]
    P -.->|only when read load requires it| R[(Read replica)]
    Q[Report that accepts lag] --> R
    A -->|confirm a recent write| P
~~~

If order placement competes with history or report queries, measure query latency, lock waits, CPU, I/O, and replica lag. A read replica can serve queries that accept staleness; stock checks and confirmation of a recent order need a read path with a strong enough guarantee. A customer who just placed an order can read from the primary or wait for the replica to pass the write’s log position. Read distribution does not make a replica current.

Sharding is justified only when storage, write throughput, locality, or isolation has reached a measured single-primary limit after query, index, and workload diagnosis. If we shard by customer, order history routes easily, but different orders can still compete for globally shared stock. If we shard by product, inventory is easier to colocate, but one order can contain products on several shards. When an invariant crosses a shard boundary, we need a coordination protocol or a different model; a local BEGIN/COMMIT is not a cluster-wide transaction.

So a scaling decision must answer two questions: what measured bottleneck are we addressing, and which data must change atomically? A shard key is not just a way to distribute bytes evenly. It determines how requests are routed, which queries fan out, and which invariants become distributed.

## Migrations, operations, and recovery

Suppose we need to add discount_amount to each order line. We can add a nullable column or compatible default, deploy code that reads both old and new rows, then have writers start storing the new value. Backfill in small batches with checkpoints; compare totals and check for missing rows; switch readers after the data meets its invariant; enforce NOT NULL later if evidence supports it. If old code still writes without knowing about the new column, preserve compatibility or stop it before contracting the schema. If the old source data never recorded the discount, we cannot backfill an accurate history by guessing.

Track signals that answer operational questions:

- Slow orders: distinguish a poor query plan, lock waits, disk I/O, and an exhausted connection pool.
- Stock update failures: count insufficient-stock conflicts separately from deadlocks or serialization failures; they need different error and retry handling.
- Stale replica reads: track lag by log position and define a fallback for read-after-write paths.
- Recovery: record the latest successful backup, backup/log age, restore rehearsal result, and time to reach the stated RTO.
- Security: separate application, migration, and operations privileges; control who can read backups and logs, and do not put raw customer data into every query log.

A commit is durable only to the extent provided by the actual DBMS, filesystem, and replica-acknowledgment configuration. Test restoring a known point from backup and logs, then check invariants: line totals match the order total, stock is nonnegative, each request key points to the right order, and the report uses the correct snapshots. A successful backup command does not prove the system can recover within its RTO.

## Why not choose the alternatives yet?

| Option | When might it make sense? | Why is it not needed here yet? |
| --- | --- | --- |
| Embed every order line in one document | When an order is mostly read and written as one aggregate, products change independently, and document transaction limits satisfy the invariants. | Stock is shared across orders, so it must be coordinated atomically with the order and request deduplication. |
| Add a read replica | When measured read load is a bottleneck and some queries can accept stale data. | We have no measurements yet; replication adds failure and freshness states and does not replace backups. |
| Shard | When a single node cannot meet a measured storage, write/load, or locality limit. | It complicates the order-stock invariant and needs a protocol when data lies on different shards. |
| Store every event instead of current state | When full event history is required and rebuilding state from a log is acceptable. | Maintaining current stock, orders, and a log together creates more representations that must stay consistent; the requirement is not present yet. |

None of these choices is always wrong. Each trades one cost for another guarantee or capability; requirements and access patterns determine whether that trade is worthwhile.

## Check your understanding

Tomorrow, the store requires customers to see an order immediately after pressing “Place order,” while reports may be up to 15 minutes behind. Read traffic also grows fivefold, but order writes per second stay the same. What should change first, and what should not be moved to a replica?

**Answer:** first measure where time is being spent and confirm that reads are the actual bottleneck. Then try a replica for reports if a 15-minute delay is acceptable and monitored. The confirmation path for a new order still reads the primary, or waits on a session/position guarantee until the replica catches up; it must not say “no order” only because the replica is behind. Stock and deduplication stay in the existing primary transaction. If primary write capacity is sufficient, sharding does not solve the stated read bottleneck; it only adds routing and consistency complexity. If measurements show a different primary bottleneck, revisit the relevant requirement instead of guessing.

## Read next

- [Read requirements and workload before choosing a database](/en/notes/database/database-workloads-requirements-and-capacity/) — turn goals into load and access patterns.
- [Relational modeling and data design](/en/notes/database/relational-model-and-data-design/) — keys, relationships, and normalization.
- [Index design and query performance](/en/notes/database/index-design-and-query-performance/) — validate indexes against workloads and plans.
- [Isolation levels and concurrency anomalies](/en/notes/database/isolation-levels-and-concurrency-anomalies/) — reason about transaction schedules and invariants.
- [Transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/) — recover from a lost acknowledgment or aborted transaction.
- [Database backups and recovery objectives](/en/notes/database/database-backups-and-recovery-objectives/) — set testable RPO and RTO goals.
- [Replication lag, session guarantees, and failover](/en/notes/database/replication-lag-session-guarantees-and-failover/) — distinguish fresh reads from stale replicas.
- [Materialized views and incremental maintenance](/en/notes/database/materialized-views-and-incremental-maintenance/) — decide when to precompute report results.
- [Database security, privacy, and data lifecycle](/en/notes/database/database-security-privacy-and-data-lifecycle/) — privileges, logs, and retention.

**Synthesis sources:** this note connects principles from *Designing Data-Intensive Applications*, *Database Internals*, and the notes on schema, indexes, transactions, retries, WAL/recovery, backups, replication, sharding, migrations, materialized views, observability, correctness, and security. The example and SQL are design models; syntax, isolation, durability, online DDL, and RLS must be verified against the deployed engine and version.
