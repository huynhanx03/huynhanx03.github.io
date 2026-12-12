---
title: "Service Sharding, Hotspots, and Scatter/Gather"
category: "System Design"
tags: ["system-design", "sharding", "hotspots", "request-routing", "scatter-gather"]
description: "Split data and work across shards, choose keys that fit the workload, handle hot tenants, and see why fan-out raises tail latency."
updated: 2026-11-28
translationKey: "system-design/sharding-routing-hotspots-and-scatter-gather"
draft: false
---

An online marketplace serves millions of small shops and one large customer called Acme. Most shops create only a few orders per minute; Acme accounts for more than half of all writes. The team adds machines to the database cluster, but orders are still partitioned by `tenant_id`. Every Acme order continues to land on the same shard. The cluster has more nodes, yet its hottest node has barely become less busy.

At the same time, a dashboard must calculate daily order totals across all tenants. No single shard has all the data, so one request must ask several shards, receive partial results, and combine them. These situations raise two different questions: **how should data be divided so load does not pile up in one place**, and **what should a query do when several places must contribute an answer**?

## 1. What problem does sharding solve?

When one machine can no longer hold the data or process writes quickly enough, we can split the dataset into pieces and place them on multiple nodes. Each piece is a **shard**. A record usually has one owning shard; copies of that shard may also live elsewhere for fault tolerance.

Sharding lets multiple machines store data and process independent requests. It is not the default way to increase every kind of capacity. If the data still fits on one machine but most requests are reads, read replicas or a better access path may be more suitable. A sharded database also makes queries, transactions, backups, routing, and data movement more complex.

For reads that can be reused within an acceptable freshness window, measure whether a cache can reduce source load before adding read replicas. *Building Microservices* suggests trying caching first because it can often improve performance more with less work. This is workload-dependent advice, not a rule: caching does not fit every query or data set that needs immediate freshness, and read replicas remain useful when the source is still the bottleneck.

Before splitting anything, identify the measured bottleneck: data size, write throughput, one hot key, or a read query that must inspect too much data. Adding a node helps only when the relevant data or work is actually distributed to it.

The book uses a product catalog as a read-heavy example: new items are added irregularly, while one write may be followed by more than 100 reads. A cache or read replica can reduce pressure on the primary, but only when freshness and the read path fit the business need. The 100:1 ratio is an example from the book, not a threshold for choosing an architecture automatically.

## 2. Replicas and shards do different jobs

With a replicated service, several similar instances can handle the same kinds of requests. A load balancer chooses a healthy instance. With a sharded service, each shard owns only part of the key space or dataset; a router must select the shard that can handle the request.

| Arrangement | What do instances hold? | Where does a request usually go? | Main purpose |
| --- | --- | --- | --- |
| Replicated service | Copies with the same serving capability | Any healthy replica | Improve fault tolerance or request throughput |
| Sharded service | Each shard owns a different data set | The shard that owns the key or related data | Divide data capacity and work |
| Sharded, replicated service | Several replicas of each individual shard | A healthy replica of the required shard | Combine data partitioning with fault tolerance |

Three web replicas do not automatically partition data. Three shards do not mean that every record has three copies. Keep **dividing data** separate from **replicating each part of the data**. The note on [application replicas, load balancing, and sessions](/en/notes/system-design/replicated-services-load-balancing-and-sessions/) explains application replicas and request routing in more depth.

Figure 6-1 in *Designing Distributed Systems* makes the request-path difference visible: any replica of a replicated service can handle every request type that the service supports; a sharded service’s root must send a request to the shard that owns the required data. The book says replicated services are generally a fit for stateless services, while sharding is commonly used when the state is too large for one machine. Those are common patterns, not absolute rules: stateful systems can be replicated, and stateless computation can also be partitioned.

Chapter 11 also stresses that sharding writes does not create safe copies by itself. If customer records A–M exist only on instance X, they may become unavailable when X fails. The book names Cassandra ring replication as one way to place copies on multiple nodes; fault tolerance still depends on replica count, failure-domain placement, and read/write acknowledgment rules. Replication for each shard is a separate design layer, not an automatic result of partitioning.

## 3. Choose the shard key from real requests and workload

A **partition key** is the data the system uses to choose a shard. It may be a column such as `tenant_id`, a pair such as `(customer_id, order_id)`, or a key a service derives from the request.

A useful key answers the workload’s real question. If most operations fetch all orders for one customer, `customer_id` may keep those orders close together. If a cache stores results by URL, its key must include the attributes that change the response. Hashing an entire HTTP request mechanically may send equivalent requests to different shards just because their timestamps or IP addresses differ. Conversely, omitting language or access scope may let different responses share one cache entry. Chapter 6 of *Designing Distributed Systems* starts with a request time, source IP, and path. If time and IP do not change the response, including them only reduces reuse. Using only the path is too broad when content varies by region or language; a normalized key such as `(country, path)` or `(locale, path)` may be needed. Choose the fields that actually determine the response, not every field that happens to be available.

For HTTP, the fragment after `#` is client-side and is not sent in the request to the server. A proxy therefore cannot use it to select an upstream shard; RFC 9110 §7.1 excludes the fragment from the target URI ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)).

List common requests, the data they read or write, and the fields that actually determine the result. Then ask: does the request contain the shard key, can the operations in one transaction stay on one shard, are key sizes and request rates skewed, and which important queries will need to contact multiple shards?

## 4. Keeping related data together trades off query scope

If records commonly read or written together live on one shard, a request may finish locally. For example, placing a customer profile and that customer’s orders by `customer_id` may let the order-history page use a single shard. Chapter 6 uses a multiplayer game world: a location-based key sends nearby players, who are more likely to interact, to the same server set. Locality helps when most interactions really stay within that area; cross-boundary activity still needs another shard, and an unusually crowded region can become hot.

In return, a system-wide revenue report still has to aggregate across many customers. If inventory is partitioned by `product_id`, a checkout may touch the customer’s shard and several product shards. To make all those changes commit or roll back together, the system needs a cross-shard coordination mechanism; a partition key does not erase the business invariant.

A shard key therefore decides both where data lives and the shape of the work. The Database note on [sharding and data placement](/en/notes/database/sharding-routing-and-data-placement/) goes deeper on mapping queries and transactions to partition keys; [distributed transactions and partitioning](/en/notes/database/distributed-transactions-and-partitioning/) explains participants and cross-shard invariants.

Not every global query needs synchronous fan-out on the request path. If delayed results are acceptable, the system can query shards in the background, retain a computed result for later reads, then refresh it on a schedule or when data changes. *Building Microservices* names MongoDB map/reduce as an edition-era example. The trade-off is delayed freshness, a recomputation process to operate, and a policy for stale or incomplete views. This is precomputation/read-model work, not an immediately consistent fan-out query.

## 5. Tenant sharding creates an operational boundary

A SaaS product can place each tenant in its own shard, or group several small tenants in one shard. This can limit the impact of a tenant consuming substantial CPU, support restoring one customer’s data independently, and divide the service into more independent **cells**.

Tenant partitioning also has limits. A large tenant may outgrow one node; creating a separate shard for many tiny tenants adds overhead; queries joining data across customers become harder. Tenant placement may help with data-residency or export/deletion workflows, but storage layout alone does not prove regulatory compliance or correct access control.

As a tenant grows, we can move it to a dedicated cell or partition its high-load data further. That changes transaction and query boundaries; specify which operations stay local and which must fan out.

## 6. Key ranges preserve order, but can concentrate load

With **range sharding**, each shard owns a contiguous interval of keys. If keys are ordered, a key lookup or range scan can target the relevant shards. Boundaries can reflect the data distribution; they do not have to divide letters or numeric values into equal intervals.

A range can become hot when new writes continually land at one end of it. If a key begins with a timestamp, today’s writes may pile up on the current shard while older time ranges receive few writes. Changing the key order to `(sensor_id, timestamp)` may spread writes from many sensors while preserving time scans within one sensor; a query across many sensors then needs several range queries.

Ranges help when key proximity supports queries. They do not balance load by themselves: boundaries need to reflect data size, read frequency, and write rate.

## 7. Hashing distributes keys but removes their natural order

With **hash sharding**, the system hashes a partition key and uses the result to select a shard or a hash range. A stable, evenly distributed hash keeps similar keys from automatically landing together. But the original key order is usually lost; a range query on the key may need to visit many shards. The function must be **deterministic**: the same key and encoding must produce the same output across clients, processes, and restarts. Its output should also be approximately **uniform** over the shard space to reduce placement skew; that still cannot make request load even when key popularity or cost is skewed. The `% N` operation only maps a hash into one of N buckets; it cannot repair a poor hash or workload skew.

The hash must be consistent across processes and client versions involved in routing. A built-in hash may produce different values across processes or runtimes; if each client computes a different shard for the same key, routing breaks. The function need not be cryptographic, but its algorithm and key encoding must be stable.

Range/hash placement, indexes, and rebalancing have many database-specific variants. The Database notes on [sharding and data placement](/en/notes/database/sharding-routing-and-data-placement/) and [rebalancing, hotspots, and secondary indexes](/en/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) keep the deeper mechanisms so this lesson can focus on their effects on services.

## 8. Do not use `hash(key) % number_of_nodes` as a long-term shard map

Suppose a shard is chosen by `hash(key) % N`. When `N` changes from 10 to 11, the remainder changes for most keys. Many records or cache entries move to a different owner; data has to move or the cache has to warm up again. For a sharded cache, many requests can miss at once; for durable data, changing owners requires a safe migration and cutover.

A practical alternative is to create many more **logical shards** than nodes, such as 1,200 logical shards across 12 nodes. A key first selects a logical shard; separate metadata maps that shard to its current node. When a node is added, we can move some complete logical shards to it without changing the key-to-logical-shard calculation.

A fixed number of logical shards still has limits. Too few restrict the number of nodes or flexibility; too many increase metadata and management overhead. Changing the logical-shard count later may still require substantial repartitioning and data movement.

## 9. Rebalancing is a data movement process that takes time

When a shard grows too large or too busy, a system may split a range, divide a shard, merge small shards, or move an intact shard to another node. Changing the diagram does not move the records.

A migration must determine the new owner, copy the data, keep accepting new writes during the copy, catch up with those changes, update routing, and handle requests still in flight to the old owner. It may need a versioned shard map, forwarding, or a defined cutover protocol. If both sides accept writes without a rule, records can diverge or disappear.

Movement consumes disk, CPU, and network—sometimes precisely when a shard is already overloaded. Limit its rate, watch latency and catch-up progress, define stop conditions, and know how to roll back. “The system can split automatically” does not mean that splitting is cheap or invisible to requests.

The book contrasts older systems, which often needed database downtime to rebalance, with systems that could add a shard and move data in the background while the cluster stayed online; Cassandra is its example. “Online” does not mean free of resource use or load impact: test the process on a representative cluster and watch performance, catch-up, routing, and rollback behavior.

## 10. Consistent hashing reduces remapping; it does not remove hotspots

Consistent hashing is a family of algorithms designed to keep the number of keys that move small when membership or the shard count changes. Some approaches use a hash ring or multiple tokens/ranges; rendezvous hashing and jump consistent hashing are alternatives. They are not the same implementation, and their name has nothing to do with transaction or replica “consistency.” Under an ideal balanced placement, adding an eleventh owner to ten remaps about `K/11` keys; the book illustrates a share below 10%. This is an expectation that depends on node/token placement and the hash distribution, not a guarantee that every real cluster will be evenly loaded.

NGINX distinguishes two modes: `hash key` may remap most keys when a server is added or removed, while `hash key consistent` uses Ketama to remap only a small share and help preserve cache hit rate ([NGINX upstream hash documentation](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash)). This is a key-placement algorithm; it does not copy data, warm a cache, or coordinate an ownership transfer by itself.

Limited remapping avoids moving the whole key space when a node is added. A key can still be hot, nodes can have different capacities, and ownership metadata still needs safe updates. Consistent hashing chooses a mapping; it does not copy data, catch up writes during migration, or split one hot key into multiple parts.

Keep three questions separate: which shard owns the key, which node currently hosts the shard, and what protocol safely moves ownership. The Database note on [rebalancing and hotspots](/en/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) expands the algorithms and their limits.

## 11. A hot shard and a hot key are not the same thing

**Skew** means data or workload is uneven across shards. A **hot shard** receives much more read or write load than its peers. A **hot key** is a key with unusually high access; if it is itself the partition key, requests for it may all go to one shard.

Hashing can distribute millions of tenants evenly and still leave one large tenant or celebrity post overwhelming its owner. An even count of keys does not prove an even request rate, byte volume, CPU cost, or write contention. Figure 6-3 in *Designing Distributed Systems* shows shard A receiving about four times the traffic of B or C; the system replicates A onto a second machine and places B and C together to use capacity more evenly. For a cache, replicas of a hot shard can divide reads and increase serving capacity. The book does not show that this scales write throughput linearly: writes need a consistency rule across replicas. If one key itself is hot, extra shard replicas help only when requests can be distributed safely; they do not split the key or remove its logical bottleneck.

Measure load by shard and by key: request rate, read/write mix, bytes, latency, queueing, lock contention, and errors. Cluster-wide average CPU can hide one congested shard while many nodes sit idle.

## 12. Adding nodes does not split a key that stays intact

Return to Acme: if every record uses `tenant_id=acme` as its partition key, hashing that same value sends it to the same owner. Adding a node and moving other shards may balance the cluster better, but it does not divide Acme’s write load.

We could move Acme to a dedicated cell or shard if its data and queries should stay together. For high-volume event data, we could add a bucket or another key component, such as `(tenant_id, month, bucket)`, to spread writes. In return, a query for all Acme orders must read and combine several buckets; transactions across buckets also become more complex.

Before splitting a hot key, determine whether it is an indivisible data key or a group of records that can be partitioned by time, region, or operation. Splitting a key without adjusting queries may move the bottleneck from writes to reads.

## 13. Salting spreads writes but adds work to reads

If a small number of hot keys can be split into buckets, the system can add a suffix such as `bucket=0..31` or a controlled salt. Writes for that key spread out; ordinary keys do not need to carry extra buckets.

A query for the total must read those buckets and combine them. The system needs metadata saying which keys are split and how many buckets they use; a split may be needed only during a viral event and later need cleanup. A key that is hot because of write contention needs a different response from one that is hot mostly for reads. Read replicas or cached copies may help reads, but they do not turn one unique write into independent operations.

Salting is not free and is not the default choice. Describe the trade-off on both paths: how writes spread, how reads are merged, and how the application knows which buckets are active.

## 14. Automatic rebalancing can create a harmful feedback loop

Automatic shard splitting and movement reduce routine operational work. But copying data, changing ownership, and updating routing create additional load. If a temporarily slow node is mistakenly considered dead, the system may push more traffic to the remaining nodes; they slow down too and are moved in turn. This is one path to cascading failure.

Between full automation and manual changes, a system can propose a rebalance and wait for approval. Either way, the controller needs real load signals, a migration rate limit, hysteresis or a cooldown to prevent oscillation, and a way to stop when total system health worsens. A fast algorithm reacting to a bad signal can make the incident worse.

## 15. The router must know the current shard owner

After identifying the partition key, a request still needs the node that currently owns the shard. Three common designs are: the client contacts any node and that node forwards; a shard-aware routing tier chooses the destination; or the client knows the shard map and connects directly. Each moves costs among network hops, metadata updates, client deployment, and stale-map handling.

A control plane or coordinator often maintains shard assignments; the data plane handles requests using those assignments. If ownership must remain unique when a coordinator fails, the system needs an appropriate coordination guarantee—such as consensus-backed metadata—instead of letting two coordinators publish conflicting owners. Routers also need to learn when a shard moves, a node joins, or a node leaves. DNS may find a router’s or node’s address, but DNS alone does not tell which shard owns a particular key.

During cutover, an old request may still reach the previous owner. The system must decide whether to forward it, wait, reject it for retry, or use a generation/ownership version to distinguish old maps. An authoritative coordination mechanism helps routers converge on one assignment; gossip can propagate information with weaker guarantees, so the system must tolerate or resolve different nodes temporarily seeing different maps.

## 16. A secondary index can turn a lookup into fan-out

A query with a shard key can often go to one shard. But if it searches by another field, such as car color or email, and the index does not identify the record’s owner, the database may need to ask every shard. A local index keeps writes simpler but requires a global query to fan out; a global index may find a posting list elsewhere but makes writes and freshness more complex.

That is why “there is an index” does not prove that a query touches only one node. Determine whether the index is partitioned with records or by the searched value, whether the query returns IDs or full records, and how fresh the result must be. The Database note on [rebalancing, hotspots, and secondary indexes](/en/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) explains both approaches and their cost.

## 17. Evaluate a sharded cache together with its fallback path

A cache can be replicated so every cache instance stores the same entries, or sharded so each instance stores a different set. A sharded cache increases the share of the dataset held in total RAM, but losing a shard can cause many requests to miss at once. If the origin can handle only the load it receives when the cache hits, the cache is part of the capacity contract even when its data can be rebuilt.

Replicating a cache shard can tolerate an instance failure within that shard, at the cost of more resources and operations. Whatever the cache’s key scheme, the key must represent every attribute that changes the response. Load-test with the cache healthy and with a higher miss rate; freshness, invalidation, and stampede policies are covered in a separate cache-design lesson.

Chapter 6 of *Designing Distributed Systems* separates two quantities that are easy to conflate: the request rate each cache instance can handle and the amount of distinct data the whole cluster can hold. The [cache-design note](/en/notes/system-design/cache-design-invalidation-and-stampedes/) explains the capacity, hit-rate, origin-load, and failure-path arithmetic; aggregate RAM alone does not predict a hit rate.

## 18. Scatter/gather divides the work of one request

Key-based sharding routes a request to one owner or a known set of shards. **Scatter/gather** solves a different problem: one request is split into several tasks, sent in parallel to multiple leaves, and then a root collects and combines the partial results for the client.

~~~mermaid
flowchart LR
    C[Client query] --> R[Root / coordinator]
    R --> A[Leaf A]
    R --> B[Leaf B]
    R --> D[Leaf C]
    A --> R
    B --> R
    D --> R
    R --> M[Merge partial results]
    M --> C
~~~

It is useful when the pieces of work are reasonably independent, such as searching several indexes or summing partial aggregates. Fan-out does not guarantee a correct answer: the root must know which work each leaf performed, how to deduplicate, and whether the merge operation preserves the query’s meaning.

In the root-distribution model in Figure 7-1, the root splits a request into smaller tasks, sends them to leaves, and combines their responses. If one computation takes a minute on one core and has 30 truly independent pieces, 30 cores could reduce the ideal compute time to about two seconds. That is only an ideal limit: splitting the request, sending it over the network, reading data, and merging results still take time; with more leaves, that overhead grows. If a leaf responds slowly because another process is competing for resources, the root can also dispatch work to more suitable leaves. Distributing computation can escape one machine’s CPU limit, but it does not make network, memory, or disk resources unlimited.

## 19. Term-sharded and data-sharded search combine results differently

The book’s example starts with an inverted index: each word, such as `cat`, maps to a list of documents containing it. The root splits `cat AND dog` into two tasks: the leaf that looks up `cat` returns `{doc1, doc2, doc4}`, and the leaf that looks up `dog` returns `{doc1, doc3, doc4}`. The root takes the **intersection** of the posting lists, `{doc1, doc4}`, because a document must occur in both lists to satisfy AND. This divides computation by term; the example does not specify a particular protocol for distributing or moving index ownership.

When the full document set is too large for one machine, **leaf sharding** splits the data into separate sets. The root sends the full `cat AND dog` query to every leaf; each leaf searches the data it owns. In Figure 7-3, three leaves return `{doc1, doc5}`, `{doc15}`, and `{doc22, doc28}`, so the root takes their **union** to build the global result. If shard ranges overlap, the root must also deduplicate. Fan-out to every shard is the cost of finding results when the request does not identify a destination shard.

The merge differs because the root is splitting different things: **posting lists for terms in an AND query** need an intersection; **partial results from independent document shards** need a union. Do not pick a merge operator based only on the name “scatter/gather.” Write down whether each leaf owns terms, documents, data ranges, or computation, then choose the operation that preserves the query’s meaning.

## 20. Fan-out amplifies tail latency and failures

If the root needs every leaf before it can answer, request duration is determined by the slowest leaf. More leaves divide the work but add network hops, parsing, queues, and opportunities for a slow tail. Eventually, small per-leaf overhead can exceed the application logic being divided, so the benefit of parallelism does not grow without limit.

The book illustrates this with one leaf whose p99 latency is two seconds: there is a 1% chance that a leaf is at least that slow. If a request waits for five independent leaves, the chance that at least one is slow is `1 - 0.99^5 ≈ 4.9%`; therefore, the two-second tail can appear around the aggregate request’s p95. With 100 leaves, the chance is `1 - 0.99^100 ≈ 63.4%`. This is an illustrative calculation that assumes independent leaf probabilities and the same threshold; correlated failures from a shared network, database, or deployment invalidate that model. If every leaf must succeed, the same formula applies to the chance that at least one leaf fails.

Adding shards therefore does not make a fan-out request infinitely faster. Measure the full request’s percentiles, set a shared deadline, limit the number of leaves, and optimize root/gather work. A missing leaf must be represented honestly: return a labeled partial result, retry safely within the budget, or fail—the system must not quietly call an incomplete answer complete.

## 21. Replicate each leaf to tolerate failure, not to remove fan-out

A scatter/gather system can replicate each leaf shard. For every data shard required by the query, the root sends a subrequest to one healthy replica instead of depending on one process. If another replica is healthy, one failed instance does not have to fail the request; replicas can also be upgraded one at a time under load, or several shards can be upgraded at once if the operator accepts the corresponding rollout speed. Failure tolerance still depends on how independent the replicas are and whether each leaf can continue serving.

Chapter 6 also combines cache sharding with replicas within each shard. The composition is similar, but losing data has a different meaning: losing one cache replica usually reduces cache capacity; losing every replica of a search leaf can remove a portion of the real data needed by a query. Cache misses and fallback load are covered separately in the [cache-design note](/en/notes/system-design/cache-design-invalidation-and-stampedes/).

Replicating leaves does not change the fact that a query may need different data shards. If every replica of shard 3 is unavailable, a query that needs shard 3 still lacks that portion of the data. Choosing a healthy replica also does not fix a hot shard when every replica of that shard is overloaded; the workload may need to be divided and its routing/query behavior reconsidered.

## 22. Decide what should happen before adding shards

For every important query, record its partition key, target shard, number of shards touched, returned data, merge operation, and deadline. Then check for skew, failure-domain placement, cross-shard writes, rebalancing needs, and behavior when one partial result never arrives.

| Question | What needs to be clear |
| --- | --- |
| Why is one machine insufficient? | Capacity, write throughput, compute, or one particular key is saturated? |
| Which key decides placement? | Does a common query have it; is it stable and reasonably distributed? |
| Can a query touch many shards? | How much fan-out, how does the root merge, and which queries can tolerate missing shards? |
| What happens to a hot tenant/key? | Isolate it, add buckets, change the key, or accept more read/transaction coordination? |
| What happens when nodes join or leave? | What are the logical shards, map, copy/catch-up/cutover, and resource limits? |
| What happens when a leaf fails? | Is a partial result meaningful; how are completeness and safe retry communicated? |

Add shards only when the work can actually be divided, the router knows the current placement, and important queries still meet their contract with distributed data. Otherwise, a larger cluster only gives you more nodes to coordinate.

## Check yourself

### 1. The cluster grows from 10 nodes to 20, but all Acme requests still use `tenant_id=acme`. Why might the new nodes not reduce Acme’s load?

**Answer:** The same shard key may still map to the same owner. Acme’s workload needs a suitable subdivision or an isolated tenant shard; moving other tenants does not split one hot key.

### 2. Hashing distributes tenant IDs evenly, but one tenant generates 60% of writes. Is the hash broken?

**Answer:** No. Hashing distributes keys; it does not equalize request volume per key. The workload is skewed and contains a hot key.

### 3. Why can a timestamp range make the current shard hot?

**Answer:** New writes keep landing at the end of the active range. Shards holding older time ranges receive few writes until boundaries or key design change.

### 4. Why does `hash(key) % N` often move many keys when a node is added?

**Answer:** Changing `N` changes the remainder for most hashes. Fixed logical shards or consistent hashing reduce remapping, but ownership and metadata still need a safe transition.

### 5. How does salting a hot key help writes, and what does a read have to do?

**Answer:** It can split writes across buckets. A query for the total must read and combine the relevant buckets, and needs to know which keys are split.

### 6. A query has a local secondary index but no partition key. What might it need to do?

**Answer:** It may have to fan out to every shard and combine the matches. Having an index does not make it a global index that routes to one place.

### 7. In term-sharded search for `cat AND dog`, should the two posting lists usually be intersected or unioned?

**Answer:** Intersected, because a document must appear in both the `cat` and `dog` lists.

### 8. Each leaf holds different documents. Should the root usually union or intersect the results from the leaves?

**Answer:** Union the local results, because each leaf searched a different part of the full dataset.

### 9. Each leaf has a 2-second p99. Why does a fan-out request not necessarily keep a 2-second p99?

**Answer:** The root waits for the slowest leaf. When it waits for many leaves, the chance that at least one is in its slow tail rises as `1 - (1-p)^n`, assuming independence.

### 10. A replica of a leaf shard fails. What does replicating the shard solve, and what does it not solve?

**Answer:** Another healthy replica of that same shard may handle the subrequest. It does not replace a different shard that holds different data, and it does not split one hot key by itself.

## Sources and scope

- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd ed., Chapter 7, physical PDF pp. 275–300. This lesson uses the material on the purpose of sharding, partition keys, tenant placement, range/hash assignment, rebalancing, hotspots, routing, and queries across shards. Database-specific placement, secondary-index, migration, and transaction mechanics are linked to the Database lessons above.
- Sam Newman, *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.242–244: the catalog example with more than 100 reads per write; workload-dependent cache-first advice; read replicas and eventual consistency; sharding and cross-shard queries that may be computed in the background and served from a cached result (MongoDB map/reduce is the book’s edition-era example); background rebalancing; and why sharding alone does not guarantee resilience. Ratios and products are edition-era examples.
- Brendan Burns, *Designing Distributed Systems*, Chapter 6, “Sharded Services,” physical PDF pp.74–87 (printed pp.59–72), and Chapter 7, “Scatter/Gather,” pp.88–95. R0074 audited pp.74–81; R0082 audited pp.82–86 and confirmed p.87 is blank; R0088 audited pp.88–95, and p.96 opens Chapter 8. This lesson synthesizes service sharding, key selection, consistent hashing, replicated shards, and hot shards; deeper cache policies belong to the separate cache lesson. The NGINX consistent-hash configuration is checked against the [official upstream documentation](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash); HTTP fragment behavior follows [RFC 9110 §7.1](https://www.rfc-editor.org/rfc/rfc9110.html).
- This lesson focuses on dividing data/work and defining the query contract. It does not prescribe one database, consistent-hash implementation, or partial-response policy for every system; those choices must be checked against the real workload and consistency contract.
