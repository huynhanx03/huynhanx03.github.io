---
title: "One Machine, a Cluster, or a Managed Database?"
category: "Database"
tags: ["database", "architecture", "cloud", "storage"]
description: "Separate database deployment from compute and storage design, then trace what survives failures of a machine, disk, or network."
updated: 2026-11-05
translationKey: "database/database-deployment-and-cloud-storage"
---

A shop application might run PostgreSQL on a virtual machine, use a network disk managed by a provider, and rely on another service to automate backups. We could call this “a database in the cloud,” but that phrase does not tell us which process contains the database, who operates it, or where the durable copy of the data lives.

Those questions are related, but they are not the same. If we combine them, we may assume that a managed database makes data safe by itself, or that several machines can safely write to one shared disk without coordination. In this note, **compute** means the CPU and RAM running queries; **storage** is where data lives outside caches that may be lost. A **failure domain** is a group of components that one incident can affect together—for example, one process, one machine, one data-center zone, or a network connection. This note separates the layers and follows one order through three layouts to see what each choice changes.

## Separate how the application connects, who operates the database, and where data lives

We can view database deployment through three independent dimensions:

| Question | Common choices | What to find out |
| --- | --- | --- |
| How does the application call the database? | An embedded library in the same process, or a separate database process over a connection | The boundaries for communication, failures, and access |
| Who operates the database? | Our team installs and manages it, or a provider manages part of it or runs the service | Which work is automated and which responsibilities remain ours |
| What storage does compute use? | RAM and local disks, network block storage, a distributed filesystem, object storage, or specialized storage | Which data is the durable source, which data is only a cache, and which components handle I/O |

**Embedded** means the database is called as a library inside the application process. **Client/server** means the application and database run as separate processes, usually communicating over a network. This dimension describes process boundaries; self-hosted versus managed describes operational responsibility. A managed service can still run a client/server-style engine. Likewise, running PostgreSQL on a cloud VM does not turn its storage into object storage or make its architecture cloud-native.

An embedded database can be a good fit when the data is small enough for one machine and there are not many concurrent transactions. Mobile apps, for example, often use an embedded database for local user data. A multitenant system could also use a separate embedded database for each tenant if every tenant's data is small and completely separate; this design does not fit queries that need to combine data across tenants. These are conditions for considering the model, not a guarantee that embedded storage is always faster or easier to operate than client/server.

**Self-hosted** usually means our team owns much of installation, configuration, upgrades, machine monitoring, and incident handling. A **managed service** moves some infrastructure work to a provider. The handoff depends on the product and contract: the team using the service still needs to understand queries, schemas, access control, resource limits, backups and restores, and cost. “Managed” does not mean that operations disappear.

In the diagrams below, a **WAL** (*write-ahead log*) is where the engine records a change before updating the corresponding data pages; the engine can use the log to recover after a crash. Whether a WAL write is durable depends on when the engine flushes it, where the log lives, and the durability configuration. The exact write order belongs in the recovery note.

A managed service can make it faster to get started and benefit from the provider's operational experience. In return, we usually have less control over versions, low-level configuration, and machine internals; incident investigation depends on what information the provider exposes. If the service lacks a feature, becomes more expensive, or is discontinued, moving data to another system can be costly. Before choosing, ask how export and restore work, which limits or quotas apply, which logs and metrics are available, and who owns each incident step.

| Work | Responsibility questions |
| --- | --- |
| Machines, disks, operating-system patches, node replacement | Which parts does the provider handle? Are there maintenance conditions or interruptions? |
| Engine, backups, restores, failover | Which features are included, what must be enabled/configured, and who rehearses recovery? |
| Queries, schema, data access, cost | What must the consuming team still control? Which quotas can stop a workload? |
| Moving to another provider or self-hosting | In what formats can data, backups, logs, and metadata be exported, and how long would recovery elsewhere take? |

Cloud services often bill by resource use. This reduces the need to buy for peak capacity in advance, but turns part of capacity planning into cost monitoring. Large queries, hot/cold storage, and storage API calls may be billed differently. Some services also use multitenant physical infrastructure: sharing can improve machine utilization, but the provider must isolate each customer's data and resources; another tenant's load may affect latency if the service does not fully isolate it. Do not assume that a cloud service is always cheaper or provides the same isolation as a dedicated machine.

## Three ways to place compute next to storage

The diagram shows three models for reasoning. It does not claim that a particular product has exactly these components.

~~~mermaid
flowchart LR
  subgraph A["A. One machine, local disk"]
    AppA["Application"] --> DbA["Database process"]
    DbA <--> RamA["RAM / cache"]
    DbA <--> DiskA["SSD: WAL and data"]
  end
  subgraph B["B. Compute with block storage"]
    AppB["Application"] --> DbB["Database process on VM"]
    DbB <--> RamB["RAM / cache"]
    DbB <-->|"network I/O"| BlockB["Block storage service"]
  end
  subgraph C["C. Compute separated from storage"]
    AppC["Application"] --> DbC["Database compute"]
    DbC <--> CacheC["RAM / SSD cache"]
    DbC <-->|"database protocol"| StoreC["Storage service"]
    StoreC --> ObjC["Object store / durable data tier"]
  end
~~~

In model A, the CPU, RAM, and disk belong to one machine. The database may read a cached page from RAM, then write its WAL and data pages to the local disk. The I/O path is short and easy to picture, but if the machine and its disk are lost, this example has no other copy to recover from. RAID (*redundant array of independent disks*) combines disks to improve performance or tolerate some disk failures, depending on its configuration; it is not a backup and does not protect against valid writes that delete data by mistake.

In model B, the database still runs on one compute machine, but the operating system sees a block device supplied by a storage service over the network. The operating system can put a filesystem on that device, so the database can keep using files as it would on a traditional machine. If the VM (*virtual machine*) is replaced, the volume may be attached to another machine according to the service's capabilities and procedure. In return, I/O depends on the database, network, and block service. A network volume does not automatically let two independent databases write safely to it; reattaching it after a failure also requires ensuring that the old writer—the node holding write authority—can no longer write.

In model C, the database process does not own a durable disk tightly coupled to its compute. It uses a storage-specific protocol to read and write data; local RAM or SSD may only hold a cache. Compute can be provisioned separately from storage, so we can add query capacity without increasing storage by the same amount, or keep data while replacing compute. Every network I/O still has latency, may incur a charge, and needs a failure strategy for times when storage or the network is unreachable.

## Shared-memory, shared-disk, and shared-nothing

These names describe how nodes share or own resources. They help us reason about what scale-out changes.

| Architecture | CPU and RAM | Where data lives | What is shared | Main costs and limits |
| --- | --- | --- | --- | --- |
| **Shared-memory** | Multiple cores/threads in one machine | That machine's disks | Processes/threads can access the same RAM | Easy to share state inside one machine; bounded by the machine, contention, and the rising cost of large configurations |
| **Shared-disk** | Each node has its own CPU and RAM | Storage shared over a network | A common dataset/storage device | Avoids splitting data into shards as in shared-nothing, but requires cache and write coordination; shared storage or network can become a bottleneck |
| **Shared-nothing** | Each node has its own CPU and RAM | Each node owns part of the disk/data | No shared RAM or disk; nodes coordinate over a network | Can add capacity across nodes, but needs data partitioning, routing, cross-shard queries/transactions, and replica recovery |

**Scale-up** adds CPU, RAM, or disks to one node. Shared-memory lets threads use the same RAM, but a larger machine does not always handle a proportionally larger load: cores may contend for I/O, memory, or another shared resource, and machine prices can rise nonlinearly.

**Shared-disk** places compute on multiple machines while letting them access common storage, for example through NAS (*network-attached storage*), SAN (*storage area network*), or a database-aware storage service. That does not mean each machine can freely edit the same database files. The engine needs a protocol to lock or coordinate writes, keep caches consistent, and recover state. An architecture using specialized storage may differ substantially from a shared filesystem or block device; the name “shared-disk” alone does not specify its scaling or semantics.

**Shared-nothing**, often associated with scale-out, partitions data across nodes; each node has its own CPU, RAM, and storage. For example, orders could be partitioned by `customer_id`. A lookup for one customer can be routed to the shard that owns that key. A report for total revenue across the whole system must read each shard's part and combine the results. This can increase total capacity when a workload is divisible, but it adds network hops, routing, rebalancing, replicas, and transactions that touch multiple nodes.

When data is large, pulling every row across the network to one machine and filtering afterward can cost more than sending a filter or aggregation to the node that stores the data. Query engines therefore try to process data near storage and return only needed rows or partial results. A cluster-wide query still has to move and combine results across shards; its cost depends on the data volume, operation, and actual network.

Partitioning and replication solve different problems. **Partitioning** splits a dataset so multiple nodes can process parts of it. **Replication** keeps extra copies to improve service or tolerate failures. A system can use both, but putting several copies on the same machine does not protect against losing that machine; we must ask which failure domains contain the copies and what condition must be met before a commit is acknowledged. A later note will examine replication guarantees in detail.

## Local disks, block storage, filesystems, and object storage

From an application's perspective, all of these may be called “places to store files.” Their interfaces and access patterns differ, so they are not interchangeable without changing the database.

| Storage type | Interface closest to the application | When it fits | What to watch |
| --- | --- | --- | --- |
| **Local disk** | A block device on the machine; a filesystem turns blocks into files and directories | Traditional engines that need I/O near compute | May become inaccessible when the machine fails or is replaced; durability depends on the device, write protocol, and copies |
| **Network block storage** | A virtual block device that the operating system can format and mount | Running disk-oriented software on a VM, or keeping a volume independent of compute lifecycle | Every I/O traverses a network; durability, snapshots, attachment, and access depend on service configuration |
| **Distributed filesystem** | File/path API; files are split into blocks and metadata is managed across nodes | Sharing large files with caching and access from multiple nodes | Metadata, cache, replication, and semantics depend on the implementation; matching an API does not guarantee matching behavior |
| **Object storage** | A bucket/key API, often `GET` and `PUT` per object | Large objects, archives, or a data tier for an engine designed to use it | Not a POSIX filesystem: paths are often key conventions; updates may rewrite objects; rename/random writes differ from file operations |

**Block storage** exposes addressable blocks for the operating system and filesystem to read and write. It is useful when we want to run a traditional database in a VM without teaching the database a storage-specific API. But “network-attached” does not guarantee one latency, durability, or multi-attach behavior across providers. Those properties must be checked for the actual configuration.

A **distributed filesystem** commonly divides files into blocks across machines, tracks block locations in metadata, and uses caches to avoid repeated network reads. Replication or **erasure coding** (adding redundant encoded data to recover a lost part) may recover blocks after some node failures, depending on the design. In return, metadata services, networks, and caches become part of the access path. An API that resembles a filesystem does not guarantee semantics such as atomic rename, locks, or partial writes identical to a local filesystem.

Distributed-filesystem blocks are usually larger than local device blocks. A larger unit reduces metadata and makes the cost of locating a block smaller compared with the amount of data read, especially when scanning large files. In return, a small read may fetch more data than requested; large blocks do not fit every random-access query. A filesystem block, a database page, and a columnar row group are different layers, even though an engine may group them to reduce network I/O.

The path for a local file also has layers: a block device sits below the filesystem; the filesystem maps files and metadata to blocks; the operating system has a page cache; and the database may have its own buffer cache. A read can be served from one of these caches without reaching the disk. With a distributed filesystem, reading a block usually crosses the network to a node holding a copy, and caches on storage nodes or clients may help later reads. When measuring performance, find out whether the result is a cache hit or a real storage read; when reasoning about durability, a RAM cache is not a durable record.

**Object storage** uses object keys instead of file handles that can seek and update arbitrary bytes. Keys containing `/` often look like directories, but are usually naming conventions. Many object stores are optimized for large objects and object-level operations; changing a small part may require writing a new object. They may offer high durability under a specific service contract, but the database still has to keep its own transactions and metadata consistent. An engine therefore cannot assume an object store behaves like a random-access disk.

A database can write immutable sorted segments as objects instead of local files. DDIA gives SlateDB and Delta Lake as examples of this approach. The engine still has to create a complete segment and publish its version through metadata or a manifest; immutable files do not make object storage support arbitrary byte updates or provide database transactions by themselves.

Key conventions also affect listing and renaming. A prefix `LIST` commonly returns every object whose key starts with that prefix, including keys in apparent subdirectories; an object store does not need to represent empty directories. A rename often means copying an object to a new key and then deleting the old one, so it is not equivalent to one atomic filesystem rename. Hard links, symbolic links, file locks, and partial writes also commonly lack local-filesystem semantics. A database storing many data files should therefore publish a version through its metadata/manifest and conditional-write protocol, rather than relying on renaming a “directory” as an atomic commit. APIs and guarantees vary by service; verify the actual behavior before choosing a storage backend.

A row is often much smaller than the object that storage is optimized to read or write. A database that queries object storage directly may therefore group many rows/pages into larger blocks, keep the working set on a faster tier, or use a separate lower-latency WAL. Grouping more changes into one write reduces API calls and cost, but the engine may need to wait for enough data, increasing latency. An object store may support conditional writes—write only if a version/condition still matches—as a compare-and-set (CAS) primitive. An engine can use that primitive to coordinate metadata or elect a leader, but transaction and failover guarantees still depend on the database protocol and the service's exact semantics.

Some designs also use an object-storage service's replication across zones or regions to improve durability. When compute and data are placed together, some read paths may avoid inter-zone transfer charges; that depends on the provider's pricing and actual configuration, not on a universal object-storage guarantee. Storing data in an open format such as Parquet, or using a table format such as Iceberg, can make it easier for other database and analytics engines to read the same data. Shared readability does not mean those engines share transactions, snapshots, or a safe write protocol.

## Separating compute and storage adds a new network path

In a single-machine database, compute—the CPU and RAM running queries—is usually on the same machine as storage. When we separate them, the compute service can scale up or down independently; the data can remain while compute is replaced. Some designs also put less frequently accessed data on a cheaper/slower tier and keep the working set in RAM, SSD, or NVMe. When new compute starts, its cache may be cold and need to refill from storage.

Separating the layers does not remove database responsibilities. The engine still has to decide which pages/segments are written, which transactions have committed, which metadata points to which data version, and how to recover after a crash. Some designs use a separate low-latency WAL or storage service alongside object storage; others batch changes into larger objects to reduce calls. Each approach changes latency, I/O volume, cost, and recovery paths. A durable object store does not by itself make a `COMMIT` atomic or durable: the database needs a protocol that defines exactly when it may report success.

One variant is a **zero-disk architecture**: compute nodes do not keep durable data on local disks; remote storage is authoritative, while RAM/local SSD act only as caches. When compute is replaced, there is no durable local state to copy from the old disk, but the new node must restore transaction/metadata state according to the protocol and refill its cache. “Zero-disk” means the node has no local persistent disk; it does not mean the system uses no disks in its storage service. This model makes compute easier to replace, but it depends on storage latency, limits, and availability.

We should also name a cache correctly. A database may keep the same page in RAM, local SSD, and durable storage. Losing a cache usually makes a later read slower because data must be fetched again; losing the authoritative copy is a different problem. If the database acknowledges a write while new data exists only in volatile cache, survival after power loss depends on the engine's log, flush, and durability configuration. “Several copies” is not enough either if all copies are in one failure domain or have not received a record before acknowledgment.

## Follow one order through three architectures

Suppose the application creates order `O-42`. For comparison, use the same assumption in each case: the engine writes the change to a WAL first and returns success only after the selected durability protocol acknowledges that write. This is an assumption for the example, not a default guarantee of every database configuration.

1. **One machine, local SSD:** the engine writes the record to the WAL on the SSD, acknowledges the commit, and returns. If the process dies but the SSD remains, the engine can use the WAL during restart. If both the machine and disk are lost, this example has no other copy.
2. **VM and block storage:** the engine sends the write over the network to the block service. If the VM fails after the service has durably written but before the application receives the response, the order may have committed even though the client does not know. Replacement compute may attach the volume if the service supports it, but only after the old writer is prevented from writing. If the network fails during I/O, the database may wait or report an error; durable data does not mean the service is reachable.
3. **Compute separated from storage:** compute sends WAL/metadata through the database's storage protocol; objects may be the durable tier while the cache sits on compute. If compute dies, a replacement node must determine which commits completed and warm its cache over time. If the network to storage is interrupted, queries and commits must handle inaccessibility. If the client loses the response after commit, it still needs to treat the outcome as possibly unknown; safe retry is a separate topic.

| Failure | Questions to answer |
| --- | --- |
| Compute/process dies | Where are the WAL and acknowledged data? Can another node take over, or must it recover? |
| Disk or storage service fails | Is there a copy in another failure domain? Which protocol acknowledges that a record is durable? |
| Network between compute and storage fails | Can the database still read/write, or must it stop to avoid inconsistent state? |
| Cache is lost | Can the authoritative source repopulate it? Will a cold cache overload storage? |
| Data is validly deleted or corrupted at the logical level | Replicas may copy the error; backups and restore procedures answer how to recover history. |

We cannot answer these questions from labels such as “cloud,” “SSD,” “multi-zone,” or “managed.” We need to know the failure model, where WAL/data are written, the commit acknowledgment rule, how a writer is selected during failover, and whether recovery has been tested. Later notes will explain backup/restore and replication in more detail.

## Choose an architecture from the requirements

A database may need multiple nodes because one machine no longer has enough capacity, because it must keep serving after a node fails, or because it needs data or read replicas near users in several regions. Each goal needs a different kind of coordination: partitioning divides load; replication keeps extra copies; placing a replica near readers can reduce round trips but adds synchronization lag and cross-region write costs. Name the target you need instead of assuming that moving to the cloud means the database must be distributed.

If one node handles the workload and data size, and the recovery requirements allow it, a single machine usually has fewer coordination paths. Try scaling up or separating workloads after measuring a bottleneck. When machine-failure tolerance is required, replication or independent storage may help, but first define write acknowledgment and failover behavior.

Choose block storage when the engine needs block/file behavior and we want the volume's lifecycle separate from the VM; then measure latency and verify attachment and recovery semantics. Choose a database designed for object/disaggregated storage when independently scaling storage and compute is worth the network I/O path, cache, and specialized protocol. Mounting an object store is not proof that an arbitrary database engine has become cloud-native.

With a managed service, ask who handles patches, backups, restore tests, upgrades, failover, quotas, and data portability. With self-hosting, count operator time, machine-replacement procedures, capacity monitoring, and recovery drills—not only machine prices. Stable load, an experienced team, and customization needs may make self-hosting reasonable; variable load or limited operational experience may make a managed service worthwhile. Neither option is inherently cheaper or more durable for every workload.

A provider that operates the same service for many customers may build expertise and handle common situations well. In return, the consuming team may have less ability to tune the engine deeply than when it runs the system itself. This is a possibility to weigh, not a guarantee that a managed service always has better performance or availability.

## Check your understanding

A database runs on a VM with a local SSD, has a large RAM cache, and has an asynchronous replica in the same data center. The VM is replaced after a failure; the application needs to know whether an acknowledged order still exists. Do we have enough information to conclude?

**Explanation:** No. We need to know whether “acknowledged” happened after the WAL was flushed on which node, how far the replica had received writes, and whether both nodes could be lost in one data-center incident. RAM cache is not a durable copy. An asynchronous replica may lag behind the leader, so it may not have every acknowledged write; being in the same data center also does not protect against an incident affecting the entire site. We need a failure model and durability target before choosing and testing a mechanism.

When reading a database architecture description, follow one concrete question: “After the client receives success, where is the authoritative record, and what condition allowed the database to report success?” The answer reveals the roles of compute, cache, storage, replicas, and the provider.

## Sources

- Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications*, 2nd edition: Chapter 1, “Cloud Versus Self-Hosting,” “Cloud Native System Architecture,” and “Distributed Versus Single-Node Systems”; Chapter 2, “Shared-Memory, Shared-Disk, and Shared-Nothing Architectures”; Chapter 4, immutable LSM segment files and object storage; Chapter 6, “Databases Backed by Object Storage”; Chapter 11, “Distributed Filesystems” and “Object Stores,” PDF pp.146, 482–485.
- The corresponding PDF pages read were 36–45, 50, 75, 146, 149, 226–227 (including multi-zone/region durability, inter-zone cost, and open Parquet/Iceberg formats), and 482–485. The diagrams and order identifiers are explanatory examples created for this note; they do not describe a specific product.
