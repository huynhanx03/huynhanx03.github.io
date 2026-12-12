---
title: "How Should Data Be Split Across Shards?"
category: "Database"
description: "Choose a partition key, place data by range or hash, route requests, and understand the cost of queries that span shards."
updated: 2026-11-05
translationKey: "database/sharding-routing-and-data-placement"
---

A shop can start with a single database: the `orders` table lives on one machine, and every request goes there. If the dataset grows too large or the write rate exceeds what that machine can handle, we can divide the data into pieces and place them on multiple machines. This is called **sharding**. Each shard holds a separate subset of records; if we know which shard contains a record, the database can handle the request there.

Sharding can increase storage capacity and write throughput by spreading work across machines. But it turns “find this row in the database” into new questions: **Which shard owns the row? Which node currently owns that shard? Does the query need to contact other shards too?** A poor choice can turn one small read into many network requests and overload one node. Before choosing an algorithm, we need to separate three ideas that are often confused.

## Partition, shard, and node are different layers

Systems do not always use the same terms, but the concepts can be viewed in three layers:

- A **partition key** is the value the database uses to decide where a record belongs. In a relational table it may be a column and does not have to be the primary key. In a key-value store it is often the whole key or its first part.
- A **partition or shard** is a logical piece of the dataset created by splitting it. In this note, “shard” means a piece of data distributed across machines.
- A **node** is the physical machine or process that stores and serves shards. A node may hold several shards; a shard may also have copies on several nodes.

Terminology varies by product. For example, PostgreSQL can partition a table into smaller pieces while keeping them on the same machine; sharding usually means placing the pieces on multiple machines. Database partitioning is also unrelated to a **network partition**: the latter means a failure prevents nodes from communicating.

A request can be followed through two mappings:

`partition key → shard → node that owns the shard`

For example, the database hashes `customer_id=42`, finds that the hash belongs to shard `S1`, and then looks up the shard-ownership map to find that node `B` is currently the leader for `S1`. The partition key selects the shard; the ownership map finds the machine. These steps are related but distinct.

Suppose the system splits a 16-bit hash space into three logical shards:

| `customer_id` hash range | Logical shard | Node currently handling requests |
| --- | --- | --- |
| `0x0000–0x5555` | `S0` | `A` |
| `0x5556–0xAAAA` | `S1` | `B` |
| `0xAAAB–0xFFFF` | `S2` | `C` |

If `hash(42) = 0x5A10`, a request for `customer_id=42` follows `0x5A10 → S1 → node B`. This is a conceptual map: a real system may place several shards on each node, keep copies of one shard on several nodes, and assign different roles to a node for different shards.

## When should you shard?

The main reason is that **one node can no longer handle the data volume or write throughput**. If the problem is that many clients read the same data, read replicas or another way of scaling reads may be a better fit. Adding shards does not automatically solve every bottleneck.

In the ideal case, if each shard gets a fairly even share of data and requests, multiple nodes process more of the workload in parallel—ten nodes can approach ten times the capacity of one node. This is not guaranteed: hot keys, scatter queries, cross-shard transactions, or unevenly loaded nodes all reduce the benefit.

Sharding is not the default next step for every large database. A modern machine can do a lot, while sharding forces the team to choose a partition key, route requests, handle multi-shard queries, and coordinate transactions. A failed shard also has more moving parts during recovery or ownership changes. Shard when you have a measured need that one machine cannot meet, and verify that the workload can be divided into reasonably independent pieces.

With relational data, a query may use a secondary index or join rows that live on different shards. The database then has to contact multiple places instead of reading from one node locally. If one transaction must update records on several shards and still commit or abort as a unit, it needs a distributed-transaction mechanism. That usually requires more coordination and is slower than a transaction on one node, so it can become a bottleneck.

Sharding does not only mean using multiple machines. Some systems divide work into multiple shards or processes on one machine to use CPU cores in parallel or place data closer to the CPU/NUMA region that accesses it. The book cites Redis, VoltDB, and FoundationDB as examples of per-core load distribution; each engine’s actual process layout depends on its design and version. This form of sharding increases parallelism within one machine, but it does not by itself add a failure domain or backup copy.

A record is normally assigned to exactly one logical shard. **Replication** is separate: the database may keep copies of the same shard on multiple nodes for fault tolerance. A node can therefore lead one shard and follow another. Sharding splits the record set; replication copies a piece of that split. Single-leader replication does not by itself spread write load, and sharding does not create backup copies by itself.

## The partition key decides which data stays close

A partition key should match common queries and operations. When records that are often read or updated together live in one shard, the database can handle them locally. If a query does not include the partition key, the system may have to contact several shards and combine their results.

Consider two ways to place an orders table:

| Partition key | What stays together? | Convenient queries | Cost or risk |
| --- | --- | --- | --- |
| `customer_id` hashed | Orders from one customer | View or update one customer’s orders | A date-based report across all customers may contact every shard; a very large customer may become a hot spot |
| `created_at` by time range | Orders created in the same period | Scan orders for a day or month | New orders keep flowing into the current range; one customer’s history may span several shards |

There is no partition key that is best for every question. If the product mostly opens “this customer’s orders,” `customer_id` is a natural candidate. If the workload often scans time ranges, a time-based range can make those queries smaller. But the current date receives most new writes; with key-range sharding, the shard holding the current period can be hot while older shards sit mostly idle.

A **composite key** can keep related rows in one shard while still ordering them within that shard. For example, use `customer_id` as the partition key and `(created_at, order_id)` as the sorting part of the key. A query for `customer_id=42` and a time range can then route to that customer’s shard and scan the matching period there. A query with only `created_at` and no customer may still match records on many shards.

Treat this composite key as a way to reason about key structure, not as DDL syntax that works unchanged in every engine. Databases use terms such as partition key, clustering key, sort key, and primary key differently. The important part is to identify which column chooses a shard and which columns only order records within it.

## Choose ranges or hashes

### Split by key ranges

**Range sharding** assigns each shard a contiguous range of keys. If the key is time, a shard might hold one month; if it is a name, a shard holds a range of names. Since nearby keys are stored together, the database can scan a range without asking everywhere.

Boundaries do not have to be evenly divided by character count or a fixed rule. If most names begin with a few letters, assigning two letters to each shard may create one huge shard and several tiny ones. Boundaries should reflect the data distribution and queries. Some systems manage or adjust boundaries automatically; others require an administrator to configure them.

An empty database has no existing ranges to split. Some systems support **pre-splitting**: defining initial ranges before loading data. This helps when we have a reasonable estimate of how keys will be distributed, but a poor estimate can create skewed shards from the start. Pre-splitting chooses initial boundaries; it does not replace observing and rebalancing when real data, write rates, or workloads change.

The downside is that sequentially increasing keys can send writes to one range. For example, sensors keep writing the current timestamp; if shards are divided by month, all writes for this month go to one shard. Changing the key order to `(sensor_id, timestamp)` can spread writes when many sensors are active, but a time-range query across all sensors now needs a range scan per sensor or queries to multiple shards.

### Split by hash

**Hash sharding** computes a stable hash of the partition key and uses the result to select a shard. Similar keys such as `customer-41` and `customer-42` will usually be spread to different regions, so monotonically increasing keys do not automatically create one hot write range. The hash result must be consistent across clients and nodes; a built-in hash function may vary by process or runtime version, so it is not always a suitable long-term routing rule. A hash used for data distribution does not need to be cryptographically strong.

In return, hashing loses the key’s natural ordering. If we need every order from day 1 through day 7 but shards are selected by `hash(customer_id)`, those rows may be scattered throughout the cluster. The database must send the query to multiple shards and combine or filter the results. Hash sharding fits workloads where lookup by partition key matters more than a global range scan.

A simple approach is `hash(key) mod number_of_nodes`. It is easy to calculate, but the number of nodes is part of the formula. Figure 7-3 shows what happens when a cluster grows from three nodes to four: a key with hash `h` goes to node `h mod 3`, then to `h mod 4` after the node is added. For example, hash `3` moves from node 0 to node 3; hash `4` moves from node 1 to node 0; and hash `6` moves from node 0 to node 2.

| Hash value `h` | Owner with 3 nodes (`h mod 3`) | Owner with 4 nodes (`h mod 4`) |
| ---: | ---: | ---: |
| 0 | node 0 | node 0 |
| 3 | node 0 | node 3 |
| 4 | node 1 | node 0 |
| 6 | node 0 | node 2 |

These calculations use hash values, not key names. They show that computing an owner is cheap while changing membership can require moving many records. The database must also serve reads and writes correctly while data is moving, so “change the formula” does not mean “rebalance cheaply.”

A common design separates a **logical shard** from a **physical node**: the key selects a shard, and an ownership map assigns that shard to a node. When a node is added, the system can move some whole shards instead of changing the formula for every key. Consistent hashing aims to do two things: distribute the number of keys roughly evenly and reduce how many keys move when the shard count changes. “Consistent” describes the stability of the mapping, not consistency between replicas. Variants include rendezvous hashing (also called highest-random-weight hashing) and jump consistent hashing. Some placement schemes split existing ranges into smaller ranges; others select keys that were spread across old nodes and assign some of them to the new node. The right choice depends on the application and data structure. Whichever algorithm is used, an assignment change still needs a safe data-migration procedure, covered in the next note.

### Combine hashing and ranges

A system can hash the partition key and divide the **hash-value space** into ranges. For example, a 16-bit hash function produces values from 0 through 65,535; the system can assign intervals of those values to shards and split an interval as its data grows. Because similar keys usually receive different hashes, this distributes nearby keys better than ranges over the original keys and lets the number of shards adapt to the data. In return, a range query on the original partition key usually does not map to one contiguous hash interval; the matching keys may be scattered across several shards.

A composite key can recover some locality: if all rows in a query share a partition key, the database can keep them in one shard and order them by the next key component. For example, `(customer_id, created_at)` still lets us scan consecutive dates for one customer even if customers are distributed by hash. A query by `created_at` across all customers still needs to coordinate across shards.

DDIA describes a variant used by Cassandra and ScyllaDB: the hash space is divided into many intervals with randomly chosen boundaries, and each node owns several intervals. Figure 7-6 draws only three intervals per node for clarity; the book gives 16 intervals per Cassandra node and 256 per ScyllaDB node as defaults for the versions it describes. When a node is added, some existing intervals are split and only the necessary portions move to the new node. Because each node owns many intervals, individual intervals can differ in size while their imbalances tend to average out at the node level. These are examples from the book’s edition, not settings to copy unchanged into every current version.

Data warehouses use related ideas of dividing data and ordering it, but product terminology differs; the analytical-storage note explains the distinction between a broad partition and clustering within it.

## Place data by tenant

A SaaS product often stores data for many customer organizations, called **tenants**. Two common layouts are to give a large or important tenant its own shard, or to group many small tenants in one shard and partition by tenant ID. A table may have millions of small tenants, so creating a physical shard for every one can consume too much management and machine capacity.

A dedicated shard can help isolate resources, limit the effect of one tenant’s heavy workload, reduce the scope of an access-control bug that might expose another tenant’s data, back up or restore one tenant, roll out a schema to a small group at a time, or place a tenant’s data in a suitable geographic region. A dedicated shard does not replace access control in the database or application. If one tenant grows beyond what a single node can handle, its data may need to be split further. If small tenants share a shard and one grows large, the system needs a plan to move it to a dedicated shard. Queries across tenants also become more expensive when their data is on different shards.

For that reason, multitenant partition keys often include `tenant_id`, but the distribution of tenant sizes and workloads matters. One tenant may be small, while another holds much more data or receives far more requests. Hashing all tenants the same way does not automatically solve every kind of skew; hotspot handling and tenant moves are separate topics.

The book also gives per-person placement as an operational example: when someone requests access to or deletion of their data, the database can locate the shard holding it. If one shard contains many people, placement only narrows the search; the database still has to identify the right records and account for indexes, replicas, backups, and exports. Data placement can support request handling, but it does not by itself prove that every compliance obligation has been met.

Rolling out a schema tenant by tenant can also reduce the impact of discovering a problem early. During the rollout, however, shards may run different schema versions. Code and migrations must tolerate that transition; making the whole fleet change atomically is usually harder than changing one database.

## Each shard still needs its own replication

Sharding and replication often appear together, but they answer different questions:

| Mechanism | Question | Result |
| --- | --- | --- |
| Sharding | Which piece of data contains this record? | Different records are split across shards to increase storage and write capacity |
| Replication | What if a node holding a shard fails? | Copies of the same shard on other nodes improve survival or read capacity |

In a three-node cluster, shard `S0` might have node A as leader and nodes B and C as followers; shard `S1` might have node B as leader and A and C as followers. Each node holds multiple shards and can have different roles for each. Saying “a row belongs to one shard” describes its logical placement; it does not deny that a copy of that shard lives on another node.

Replication factor, write acknowledgment, and read routing affect latency, availability, and consistency for each shard. Data partitioning does not determine those guarantees; we must also understand the replication protocol. Having multiple nodes does not prove that an acknowledged write was durably copied or that every replica can read the latest value.

## How does a request reach the right shard?

When a client query includes the partition key, routing has two steps: compute the shard from the key, then find the node that currently owns it. Three components commonly handle the routing:

1. A client can send a request to any node. If that node does not own the shard, it forwards the request to the right node and returns the result.
2. A client can send every request through a routing tier that knows the shard map. This tier chooses the node and forwards the request.
3. A client can know the shard map itself and connect directly to the destination node.

The first approach is simple for clients but adds a hop when a request reaches the wrong node. The second separates routing, but the router tier must serve requests and keep up with configuration changes. The third avoids an intermediary but requires clients to learn updated mappings. All three need a trustworthy source for `shard → node` ownership. If one coordinator holds the map, we must ask how it is recovered and how a replacement is chosen; two active coordinators can publish contradictory ownership. Routers and clients must also learn when assignments change, or they may keep sending requests according to an old map. During a shard move, requests already in flight to the old owner must complete, be forwarded, or fail safely; the rebalance note examines this cutover.

A system may use a separate coordination service such as ZooKeeper or etcd to keep an authoritative assignment. Nodes register the shards or ranges they own; the service stores the `shard → node` map, and routers watch for ownership changes. The book names HBase and SolrCloud as ZooKeeper users, MongoDB as using a config server with `mongos`, and YugabyteDB, TiDB, and ScyllaDB as systems with Raft-based coordination built in. These are examples from the DDIA edition, not confirmation of each product’s current configuration.

Riak uses gossip to disseminate changes. Nodes may temporarily hold different cluster views and assign the same shard to two owners; a leaderless system may accept weaker views, but we must not infer that the map has already converged or that split-brain is impossible. Consensus and gossip create different risks. Routers still need to know which map is current, the old owner must stop accepting writes after cutover, and in-flight requests need a safe outcome. How to keep metadata consistent is explored in the consensus note.

DNS solves a different layer: resolving the address of a node or routing tier, sometimes across several addresses. DNS does not compute `key → shard → node`; the routing layer still needs a shard map. Service addresses usually change less often than shard assignments, so knowing a router’s IP does not replace keeping ownership metadata current.

The book also distinguishes routing one key in an OLTP system from an analytical query: a warehouse query often aggregates or joins data from many shards in parallel instead of running entirely on one shard. The analytical-storage note explains how that workload is laid out and executed.

A query with `customer_id=42` can route to one shard. But `SELECT ... WHERE created_at >= ...` without a partition key in a table sharded by `hash(customer_id)` may need to **scatter** to every shard. Each shard filters its own records, then a coordinator **gathers** the results and may sort or aggregate them. Even when these requests run in parallel, total time is affected by the slowest shard; the more shards a query touches, the more chances there are for one slow response to dominate the tail.

If a query updates records on several shards and requires all-or-nothing behavior, the database needs a distributed transaction or equivalent coordination. That is usually more complex and slower than a transaction that touches one shard. Choosing a key that keeps commonly co-read or co-written records together can reduce such coordination, but do not force every query onto one key if that creates a hot spot or makes other important queries scatter everywhere.

## Choose a key by starting with a real query

Before committing to a partition key, take real operations from the application and trace where their data lives:

- Which key does a request use to find a record? Is that key available before the query runs?
- Which records are often read, updated, or committed in the same transaction? Can they be placed on one shard?
- Which queries need range scans, sorting, aggregation, or joins across the whole dataset?
- Are records per tenant or customer evenly distributed? Is request traffic even, or can one key become much hotter?
- If a query must contact every shard, is that rare and inexpensive enough to accept?
- Can the partition key change later, and what would it cost to move the data?

One practical exercise is to write down the 5–10 most important queries, mark which ones have the partition key, which ones scatter, and which transactions cross shards. If the most important query always scatters or one large key dominates a shard, revisit the choice before deployment. A shard map that looks neat on a diagram is not enough; it must fit how data is read and written.

## Check your understanding

**A team needs more read capacity for a products table. Must it shard?** No. If one node can still store the data and handle writes while read throughput is the bottleneck, read scaling may be enough. Sharding solves a different problem: distributing data and workload, with additional coordination costs.

**An orders table is sharded by `hash(customer_id)`. What happens to a query for every order created yesterday?** Without the partition key, the database may need to ask every shard and combine the results. Sharding by `created_at` ranges makes recent time queries local, but current writes can pile onto the active range.

**Do three shards on three nodes mean every record has three copies?** No. Three shards usually contain three different sets of records. To survive a node failure, each shard needs its own replication.

**Why can adding a node to `hash(key) mod N` make the database move so much data?** Changing `N` changes the modulo result for many hash values. The system can create many logical shards in advance and change part of the `shard → node` map, but those shards still have to move safely and routers need the new assignment.

*Designing Data-Intensive Applications*, second edition, Chapter 7, physical PDF pp.275–293. This note focuses on partition keys, range/hash placement, logical shards, tenant locality, per-shard replication, and request routing; rebalancing, hot spots, and secondary-index details follow in the next note.

Sam Newman, *Building Microservices*, Chapter 11, physical PDF pp.243–244: hashing a key to route writes, queries across shards, rebalancing when adding a node, and sharding’s limits for resilience. This is the service-architecture view; the data-movement protocol is analyzed in the separate rebalancing note.
