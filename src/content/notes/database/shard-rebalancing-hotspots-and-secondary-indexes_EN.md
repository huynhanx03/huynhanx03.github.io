---
title: "When Data and Load Stop Being Evenly Distributed"
category: "Database"
description: "Learn why hashing does not eliminate hot keys, how to rebalance shards while a system is running, and how local and global secondary indexes differ."
updated: 2026-11-05
translationKey: "database/shard-rebalancing-hotspots-and-secondary-indexes"
---

In the previous note, we chose a partition key and followed the route `key → shard → node`. That map does not stay fixed forever: data grows, nodes are added or removed, tenants become larger, some months produce more events than others, and a new query may search a column that was not used to partition the data. A cluster that was once balanced can become uneven as its data or request patterns change.

Solving this requires two different decisions: **how to move shards without losing or duplicating data**, and **how to choose a partition and index layout for a changed workload**. Counting records per shard is not enough. We also need to know where requests concentrate and how many shards a query must visit.

## Many keys do not guarantee evenly distributed load

Hash partitioning tends to spread different keys more evenly, but a database usually routes every record with the same partition key to the same shard. If one tenant owns 40% of the data, or one popular customer receives most of the views, the shard holding that key can still be overloaded. Distinguish these terms:

- **Hot shard:** a shard receives much more data or request traffic than other shards.
- **Hot key:** one partition key receives too many requests or holds too much data.
- **Skew:** data or workload is distributed unevenly among shards.

Consistent hashing addresses two different properties: it distributes the number of keys among shards relatively evenly and reduces how many keys must move when the number of shards changes. “Consistent” here does not mean replica consistency or ACID consistency. More importantly, balancing the **number of keys** does not guarantee balanced **storage size** or **request frequency**. Even when a key is hashed consistently, it might receive thousands of times more requests than another key.

For example, suppose `orders` is sharded by `customer_id`. Hashing can spread one million customers across the shards, but a very large customer may create 20 million orders and most of the queries. The shard for that customer can still become a bottleneck. Hashing does not automatically split one partition key across several shards when all of that customer's orders must be found through the same key.

## The right fix for a hot key depends on the workload

If events are ordered by `created_at`, new records keep arriving at the end of the current range. For example, when many devices write events at 10:05, the shard holding the newest interval receives most of the writes; splitting older ranges does not by itself cool that tail. The system might change shard boundaries, use hash-range partitioning, or put a high-cardinality field such as `sensor_id` before the timestamp. With many active sensors, writes for the same hour can spread out. The trade-off is that a query for every sensor during one hour may need to visit several shards.

If **one individual key** is itself too hot, the application can append a random suffix and turn one key into multiple buckets. For example, two digits create up to 100 child keys:

`customer:42 → customer:42:00 ... customer:42:99`

Writes can then spread across those buckets. But reading the customer's total now requires querying all 100 buckets and combining the results. This shifts pressure from concentrated writes to extra read and aggregation work; it does not reduce the total read work by itself. The application also needs metadata to identify which keys are split and logic to merge their results on read. Do not add suffixes to every customer when most keys do not need that complexity.

A dedicated shard for a hot key can isolate its effect so it does not slow down other keys, but one dedicated shard does not divide that key's traffic across multiple nodes. The right approach depends on whether the hot key is write-heavy or read-heavy, how its traffic changes over time, and whether the application can accept fanout and result merging. A viral post might be hot for a few days and then cool off, so the strategy for a hot read key may differ from the strategy for a hot write key.

## Rebalancing changes which node owns each shard

When a node is added, a database can split large shards into smaller ones, move some existing shards to the new node, or divide a key range into multiple parts. When a node is removed, its shards must be placed on the remaining nodes. The goal is to redistribute data and load, but every option requires moving data and updating where requests should go.

With **range sharding**, a shard may be split after it grows past a size threshold or sustains a high write rate. Some systems also cap the maximum size of an individual shard; as the dataset grows, the number of shards to manage grows with it. The book gives HBase’s 10 GB threshold as an example for the version it describes, not as a general default for every database today. If much of a shard’s data is deleted, adjacent small ranges can sometimes be merged.

A hot shard may be split because its write rate is high even when it does not contain much data. That can spread new writes across more shards, but it does not make the old data disappear: the system must redistribute existing records. Splitting costs I/O because data is written into new files, much like compaction. If a shard is already overloaded, the movement cost can make the situation worse before future load is spread out.

With **fixed logical shards**, the database creates many logical shards in advance and assigns several shards to each node. For example, a 10-node cluster might start with 1,000 logical shards, about 100 per node. When node 11 is added, the system changes the owner of some whole shards; a key still selects the same logical shard, so the mapping for every key does not need to be recalculated. The shard count can be chosen to divide reasonably across several cluster sizes; it does not have to be a power of two. If nodes have different capacity, a stronger node can own more shards.

This choice trades one problem for another. Too few initial shards leave too few units to distribute work across many nodes; if there are more nodes than shards, some nodes cannot receive even one shard. Too many tiny shards increase metadata and management work. Shard size also depends on the total amount of data: very large shards take longer to move and recover after a node failure, while very small shards increase the number of units to track. If the dataset grows beyond the original estimate, the database must split and rewrite shards, usually using extra temporary disk and I/O; some systems do not allow resharding while writes continue, so a write outage may be needed. The initial count therefore depends on data volume, growth rate, expected cluster sizes, and the engine’s migration capabilities.

### Follow a range before, during, and after a move

Suppose node `A` owns key range `H–M`, node `B` owns `N–Z`, and we want to move `H–M` to a new node `C` and then split it into two ranges. The table shows a conceptual online-move protocol; the exact procedure depends on the database:

| Phase | Ownership and routing | What the database must ensure |
| --- | --- | --- |
| Before | `A` owns `H–M`; requests go to `A` | `A` serves reads and writes under the current protocol |
| Copying | `A` remains the owner; `C` takes a snapshot and catches up on newer writes | Data copied to `C` is not treated as authoritative before it is caught up |
| Cutover | The cluster confirms `C` is caught up, changes the ownership epoch/map, and prevents the old owner from accepting new writes | Requests already in flight to `A` must complete, be redirected, or fail safely |
| After | The map names `C` as owner of the new ranges; routers update | The old copy on `A` is deleted only when it is no longer needed for recovery or replication |

The important rule is not to let two nodes accept independent writes for the same range and hope that a later merge will produce the right result. While copying, the system must track writes that occurred after the snapshot. At cutover, every request must know which ownership is current; requests sent to a node with an old map must be handled using an epoch or an equivalent mechanism. Otherwise, one client might write to `A` and another to `C`, while an incomplete copy loses or duplicates part of the result.

The ownership map is itself distributed metadata and needs an authoritative update mechanism. If two nodes retain different views and both continue to accept writes, the range effectively has two owners. Some systems coordinate assignments through a consistent metadata service; a gossip-based approach must account for a period in which nodes have not all seen the same update. Whatever the mechanism, an epoch, lease, fencing token, or equivalent must prevent the old owner from continuing to write after ownership has moved.

A system must also decide what happens to queries already running when ownership changes. If a router returns results from both the old and new copies, a query might see a record twice; if the new copy has not caught up, a query might miss an update. So “the file copy finished” does not mean the shard move is finished: data copy, new writes, ownership metadata, and in-flight requests must cross one safe boundary together.

## Automatic rebalancing or operator control?

**Fully automatic rebalancing** can reduce configuration work and react quickly as workloads rise or fall. But rebalancing consumes resources: it moves large amounts of data while continuing to serve reads and writes. If the cluster is already near its throughput limit, the move can take a long time, use more network capacity, and slow ordinary requests.

Another risk appears when automatic rebalancing relies on a failure detector. A node that is merely slow because it is overloaded might be mistaken for a dead node. If the system immediately moves its shards, it creates more network and storage work on that node and the remaining nodes. Those nodes can then become overloaded and suspected in turn, producing a cascading failure. Automation does not make the signal “this node has failed” more certain.

**Manual rebalancing** is slower, but lets operators choose when to move data and limit the transfer rate. It can help before a known traffic spike, such as a ticket sale, or when the team needs to understand why a shard is hot before changing its placement. Some systems use a middle ground: they propose a new assignment automatically, but require a person to review and approve it. There is no universally best option; the decision balances reaction speed, background load, monitoring, and the risk of moving shards based on a mistaken diagnosis.

## A secondary index does not fit neatly inside the shard key

The partition key tells the database where a record lives. A secondary index answers a different question: “Find every record whose value in this other column matches.” If the table is sharded by `listing_id` and someone filters cars by `color`, the color does not tell us which shard holds each listing. The database therefore has to choose how to organize that secondary index.

Key-value stores often do not include secondary indexes; relational databases commonly do, and document databases often support them. Full-text search is another familiar example: the search term is not the partition key, but it must lead to many records. If an application builds an index for a key-value store with a mapping such as `color:red → [listing IDs]`, it must keep that mapping consistent with the primary data. The two writes can race, or one can succeed while the other fails; the index may then point to a missing record or omit a new one. This is a data relationship with consistency requirements and may need a transaction across objects, not just a harmless auxiliary map.

### Local index: a small index on each shard

Each shard indexes only its own records. When a red car is added to shard `S0`, that shard adds the car's ID to its local `color:red` list. Writing the record and its index entry touches only that shard, so the update is relatively straightforward.

In information retrieval, this is also called a **document-partitioned index**: each shard holds terms and IDs for the documents it owns.

| Shard | Local posting list for `color:red` |
| --- | --- |
| `S0` | `[listing-12, listing-18]` |
| `S1` | `[listing-44]` |
| `S2` | `[listing-57, listing-62]` |

If the client knows `listing_id` or the partition key, the database can route to one shard. But a query for “all red cars” does not know those IDs in advance. It has to send a request to every shard, retrieve the posting lists, and combine them. The shards can work in parallel, but the query still waits for the required results, uses network capacity, and can be held up by the slowest shard. Adding shards increases data capacity but does not make this query cheaper; each new shard must also process another request.

A local index fits when most queries already have the partition key or need results from just one shard, and keeping writes simple matters. If queries by status, color, or tag repeatedly scan every shard, measure the scatter-gather cost instead of assuming that “there is an index” means a lookup touches only one place.

### Global index: partition the index by the value being searched

A global index covers records on every primary-data shard. Putting the whole index on one machine would create a new bottleneck, so the index is also partitioned—often by the value being searched. For example, the index for `color` can keep the full posting list for `red` on the index shard that owns the term `red`, even though the actual listings live on different primary shards.

Because it is divided by the value or term being searched, a global index is also called a **term-partitioned index**. A term can be a word in text or a column value such as `color=red`.

For `color=red`, the system asks one global-index shard for the list of IDs. To fetch the full car records, it then contacts the shards that own those IDs. If a query has two conditions such as `color=red AND make=Honda`, the two posting lists may be on different index shards; the system has to fetch both and intersect the ID lists. Long posting lists make transferring and intersecting them expensive.

| Property | Local secondary index | Global secondary index |
| --- | --- | --- |
| Partitioned by | The shard holding the original record | The searched value/term, independently of the primary shard |
| Read without a partition key | Query every shard, then combine | Usually fetch one term's posting list from one index shard |
| Fetching the actual record | The local index is beside the record; results may span many shards | The posting list has IDs; the record-owning shards still need to be contacted |
| Writing one record | Update the record and local index on its shard | May update the record shard and one or more index shards |
| Main risk | Fanout, tail latency, and every shard processing every query | A distributed write/transaction or asynchronous index update can make the index stale |

A global index lets some selective queries avoid broadcasting to every shard, especially when reads are more frequent and posting lists are not too long. The trade-off is that one write may touch the shard that stores the record and the shard that stores its index term. A database can coordinate these updates in a transaction, or update the index asynchronously. The second option reduces coordination on the write path, but a query may not yet see a recently written record. Check the database's actual API and consistency contract; do not assume that a global index is synchronous with the primary data.

Moving from a local to a global index is not just creating another index table. The system must backfill the index from existing records, keep it current with writes during the backfill, switch queries to the new index at the right time, and then remove the old index. If many index terms are assigned to different shards, one primary write may update several places. Moving in the other direction can reduce cross-shard writes but make reads fan out. Choose based on the read/write ratio, selectivity, posting-list length, and required consistency.

For examples of how engines apply the ideas, this DDIA edition names MongoDB, Riak, Cassandra, Elasticsearch, SolrCloud, and VoltDB as users of local secondary indexes; it names CockroachDB, TiDB, and YugabyteDB for global indexes. The book also says DynamoDB supports both, but updates its global index asynchronously, so reads may be stale. These are examples from the book’s edition; actual behavior depends on the product and version.

## Changing the partition strategy is also a data migration

Workloads can change. At first, queries by `customer_id` may dominate; later, reports by `created_at` may become the main path. There is no partition-key command that automatically places all existing records in the right location. The database or its operators must redistribute records, update indexes, keep new writes consistent during the move, and change the routing map.

This may require temporary extra capacity, use network and disk resources, and complicate rollback. Changing a key without rechecking queries can fix one query while turning several common transactions into cross-shard operations. Before changing it, list important queries, the data to backfill, how writes will work during the move, the cutover point, and how to detect misplaced records or missing index entries.

## Check your understanding

**Customer IDs are evenly spread by hash, but one tenant still overloads a node. Why?** Hashing balances the distribution of keys; it does not know that this tenant has more data or traffic. Records with the same partition key can still land on one shard.

**A shard exceeds its write-rate threshold but contains little data. Will splitting immediately make the node less busy?** No. Splitting may divide future writes, but the database still has to rewrite or move existing data. That I/O consumes resources while the shard is hot; relief comes only after the split completes and new writes are routed to the new shards.

**What does adding random suffixes to a hot key address, and what happens to reads?** It can spread writes for that key across multiple buckets. To read the total state, the database must read and combine those buckets; total read work does not disappear, and the application needs metadata to know which keys were split.

**Why can a global index make a query faster but a write more complex?** A query for one term may fetch its posting list from one index shard, but a record write must update both the primary shard and the shard holding the index entry. An asynchronous index may not show the new write yet.

**Why can an application-maintained `color → listing IDs` mapping become inconsistent?** The record and mapping are separate changes. A race or failure between them can omit an ID or leave one that no longer points to a valid record; the data invariant needs an appropriate coordination or recovery strategy.

*Designing Data-Intensive Applications*, 2nd edition, Chapter 7, physical PDF pp.281–296. This note continues from shard selection to skew, hotspots, rebalancing, ownership cutover, and local/global secondary indexes. Coordination for distributed transactions across shards is covered in later notes.

