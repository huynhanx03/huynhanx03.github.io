---
title: "Place data so transactions travel less"
category: "Database"
description: "Follow a checkout to see how shard keys place data, determine transaction participants, and shape the invariants that need coordination."
updated: 2026-10-27
translationKey: "database/distributed-transactions-and-partitioning"
---

An online store can save an order quickly, but a purchase touches several kinds of data: the customer, the order, its line items, and inventory. Where those records live determines which operations can run in one place, which ones must call several nodes, and which business rules need a shared decision.

A **shard key** is therefore more than a column that spreads data evenly. It sets a physical boundary that a transaction may have to cross. If the records that must change together live on one shard, that shard can use a local transaction. If they live on different shards, the system needs a distributed protocol to keep the outcome consistent.

## From a routing key to participants

A database divides its keyspace into **partitions**. Each partition is served, and often replicated, by a group of nodes called a **replica set**. A **routing key** tells the database which partition owns a record. Many systems use *shard* to mean a partition together with the replica group that serves it.

The routing key need not be the primary key. A table may use `order_id` to uniquely identify an order while placing all orders for one customer on a shard chosen by `customer_id`. The database routes requests with `customer_id`; `order_id` remains part of the data key and may need another index for reverse lookup.

Before running a transaction, list the records it may read or write, route each record using its key, and group the operations by shard. Every shard that holds at least one of the transaction's operations is a **participant**. The coordinator does not need to contact each row; it coordinates the participants already identified.

```mermaid
flowchart LR
    tx[Checkout: create an order and decrement inventory]
    coord[Transaction coordinator]
    subgraph customerShard["Shard A · route by customer_id"]
        order[Order and order lines]
    end
    subgraph inventoryShard["Shard B · route by product_id"]
        stock1[Inventory: product 18]
        stock2[Inventory: product 42]
    end
    tx -->|customer_id| order
    tx -->|product_id| stock1
    tx -->|product_id| stock2
    coord -->|participant A| order
    coord -->|participant B| stock1
    coord -->|participant C if needed| stock2
```

If the order and its line items all route by `customer_id`, they may live on one shard. Adding inventory updates routed by `product_id` can introduce one or more additional shards. Two products may map to the same shard; participant count is the number of distinct shards touched, not the number of rows.

| Operation | Typical routing key | Participants it may need | Effect |
| --- | --- | --- | --- |
| Read a customer and create an order with its lines | `customer_id` | One customer shard | It may run as a local transaction if all writes use that partition. |
| Change stock for one product | `product_id` | One product shard | The product's stock constraint can be checked at its owner. |
| Create an order and decrement stock for several products | `customer_id` and several `product_id` values | The customer shard and the distinct product shards involved | A distributed decision is needed if all changes must commit or abort together. |
| Calculate revenue for the entire store | No narrow routing key | Several or all shards | This is a fan-out query; it does not automatically provide a consistent transactional snapshot. |

## Choose a partition scheme that puts data where it belongs

**Range partitioning** places nearby keys in one partition. A query such as “this customer's orders from this month” can read a contiguous range, but a hot range or monotonically increasing key can concentrate load on one shard. A hot range can be split into smaller partitions, though an operation across the whole range may then need several nodes.

**Hash partitioning** hashes a routing key to distribute nearby keys to different places. This often reduces hotspots caused by the key's natural order, but it loses range locality: a date range or numeric interval may have to ask many shards.

The simple mapping `hash(key) mod N` works while the cluster has `N` nodes. When a node is added and `N` changes, the remainder changes for most keys, so much of the data may have to move. **Consistent hashing** maps hash values onto a ring: each node owns the segment after the preceding node. When a node joins or leaves, the system usually moves only some neighboring ranges instead of recomputing the owner for nearly the entire keyspace. With uniformly distributed hashes, the average number of keys to relocate can be about `K/N` for `K` keys and `N` nodes.

Consistent hashing limits the scope of remapping. It does not by itself balance a hot key, guarantee equal node capacity, or safely move data on behalf of the database. The system still has to copy data, catch up writes made during the copy, change ownership metadata, and update routing. Virtual nodes or splitting a hot range may improve placement; neither replaces ownership and migration rules.

| Placement scheme | Useful for | Common cost |
| --- | --- | --- |
| Range partitioning | Range queries and nearby data | Skew and hot ranges; boundaries must change as load shifts. |
| Hash partitioning | Spreading naturally ordered or increasing keys | Range-query fan-out; modulo remapping can move a lot of data. |
| Consistent hashing | Limiting how many keys are remapped when membership changes | It does not provide load balance, transaction atomicity, or a safe migration protocol. |

## The same workload, two data layouts

Suppose orders and their line items route by `customer_id`, while inventory routes by `product_id`. Creating an order header and its lines will usually stay on the customer's shard. That helps a purchase-history page: the database can read a customer's data and related orders without scattering across every node.

Inventory, however, is shared by all customers. If customers A and B both buy product 18, both updates must reach the shard that owns `product_id=18`. We cannot casually keep a separate authoritative stock copy for each customer: two customers could both see the last item and both sell it.

When checkout touches the order shard and inventory shards, the transaction has several participants. If the requirement is “either create the order and decrement every item, or change nothing,” the coordinator needs an atomic-commit protocol such as 2PC. Each group must prepare its work and follow the same final decision. 2PC gives every shard the same outcome for **one transaction**; it does not order two competing checkouts or preserve every cross-shard invariant by itself. We still need concurrency control with the appropriate scope. The [distributed transaction protocol note](../distributed-transaction-protocols/) traces prepare, decision, and recovery in detail.

Changing the shard key can change the participant graph without changing the business rule. Choosing `customer_id` to keep order data together still may leave checkout touching several inventory shards. Trying to place inventory by customer would either create multiple copies of each product's stock or require moving its owner when customers change; the synchronization problem would only move elsewhere. Choosing `product_id` makes a single-product stock check natural, but a customer's order history must contact more places.

Choose a key from the transactions and queries that actually matter. Prefer to colocate records commonly read or written together; then check whether the key creates a hotspot or makes an important query fan out. No one shard key is best for every query. A rare operation that needs a global invariant may accept coordination, while a large workload may need to split a hot customer or tenant and accept extra participants.

## Invariants determine when coordination is needed

Not every multi-shard operation needs the same guarantee. State the invariant as a checkable sentence. “A product's stock cannot be negative” can be checked at the shard that owns the product, if all updates to that product go through that owner. “Confirm an order only if every item has been decremented, and every decrement belongs to a confirmed order” connects the order shard with the inventory shards. That invariant crosses physical boundaries.

A good shard key keeps many invariants inside one participant. If an invariant truly spans participants, the system must coordinate or change how it grants permission to perform the operation. For example, with a limit of `100` tickets, the system can allocate small quotas to regions in advance. Each region can decrement its own quota without asking the others on every request; moving quota between regions still needs coordination. Preallocated rights turn a global operation into local operations with explicit limits.

This is the idea behind **invariant confluence**: if two replicas start in valid states, perform operations independently, and then merge, is the result still valid? If so—for example, for unbounded independent events that can simply be added—the operation may be designed to avoid coordination under those conditions. If two regions can each sell the last ticket, the merged state reveals two sales for one seat; the invariant was not preserved. The system then needs coordination, one owner, or rights divided in advance through quotas or escrow.

**Read Atomic (RA)** and RAMP solve a different problem: a reader should not see only part of a transaction's write set, such as an updated order without its related index entry. RAMP uses metadata and versions to detect and repair a fractured read. It does not by itself preserve the business invariant “never sell more than available stock,” provide serializability, or remove the write protocol. Use RAMP when readers need atomic visibility across related records; use suitable concurrency control when competing transactions must preserve a business rule. Article 57 explains this boundary and the limits of each protocol.

## A shard-key choice you can check

For each important transaction, record the entities it reads and writes, each entity's routing key, the expected shards, and the invariant it checks. Then ask:

1. If the records touched by one operation share a shard, can a local transaction preserve the invariant?
2. If they are on different shards, which protocol creates one commit/abort decision, and which isolation rule protects competing operations?
3. If you want to avoid coordination, can independently changed states merge safely? If not, can you allocate quotas in advance or choose one owner for the permission?

This turns a shard key into an explainable decision: we know which transactions it keeps near their data, which transactions must travel, and which invariants make the system pay for coordination.

Continue with [sharding and data placement](../sharding-routing-and-data-placement/) for routing, range/hash placement, and fan-out; [rebalancing and hotspots](../shard-rebalancing-hotspots-and-secondary-indexes/) for ownership changes; and [distributed transaction protocols](../distributed-transaction-protocols/) for state machines and recovery.

Sources: *Database Internals*, chapter 13, PDF pp.417–425 and 430–432; *Designing Data-Intensive Applications*, 2nd edition, chapter 7, PDF pp.275–286 and 289–293. The invariant-confluence section also consults Bailis et al., [Coordination Avoidance in Database Systems](https://www.vldb.org/pvldb/vol8/p185-bailis.pdf); the escrow example draws on O'Neil, [The Escrow Transactional Method](https://ics.uci.edu/~cs223/papers/p405-o_neil.pdf). The [deep-dive transaction note](../distributed-transaction-protocols/) explains the protocols and RAMP's limits.

## Check your understanding

**Orders route by `customer_id`, and inventory routes by `product_id`. How many participants does checkout need?** One order shard plus each distinct inventory shard reached by the cart's products; if two products share a shard, they are one participant.

**Does changing the partition key change the business invariant?** No. It changes data placement and the participant set; the requirement “all commit together or nothing changes” remains.

**Does consistent hashing eliminate the need for a migration protocol?** No. It reduces the scope of keys to remap; the database still has to move/catch up data and safely change ownership and routing.

**Does RAMP prevent two checkouts from selling the last ticket?** No. RAMP preserves atomic visibility of a write set when reading; a competing invariant needs suitable concurrency control, ownership, or quotas.
When checkout touches the order shard and inventory shards, the transaction has several participants. If the requirement is “either create the order and decrement every item, or change nothing,” the coordinator needs an atomic-commit protocol such as 2PC. Each group must prepare its work and follow the same final decision. 2PC gives every shard the same outcome for **one transaction**; it does not order two competing checkouts or preserve every cross-shard invariant by itself. We still need concurrency control with the appropriate scope. The [distributed transaction protocol note](../distributed-transaction-protocols/) traces prepare, decision, and recovery in detail.
