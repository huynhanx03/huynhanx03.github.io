---
title: "What Changes When a Database Has Multiple Nodes?"
category: "Database"
description: "Follow a timed-out write to understand partial failures, failure detectors, durability, and which assumptions shape read behavior."
updated: 2026-10-27
translationKey: "database/distributed-database-failures-and-consistency"
---

An application asks a database to change an order’s status. A moment later, the client reports a timeout. Did the order change? The request may never have arrived, may still be waiting in a queue, may have committed while its response was lost, or may be taking a long time on a node that is still alive. On one machine, many steps happen inside one process, so failures are often directly visible. With data and work spread across nodes, one part can keep running while another has lost contact.

## One timeout can hide several outcomes

Follow a write. A database may write a log before returning a result, but its commit policy determines which milestone it waits for: writing to an in-memory log buffer, flushing to durable storage, or waiting for one or more replicas. The two timelines show why the client can observe the same timeout while the database is in different states.

| Step | Request has not arrived or is still waiting | Transaction committed but the response was lost |
| --- | --- | --- |
| 1 | The application sends an UPDATE for the order status; the request is lost or delayed in transit. | The application sends the same request and the database begins processing it. |
| 2 | The database has not received the request, or it remains in a queue. | The database applies the change and waits for the milestones required by its commit policy: durable log, replica, or both. |
| 3 | The client receives no response before its deadline. | The database returns the COMMIT result, but the response is lost or delayed. |
| 4 | The client stops waiting; it does not know whether the request was processed. | The client also stops waiting; the change committed, but the client does not know the result. |

The log and replica milestones in the second column are configuration-dependent examples; databases do not all wait for the same thing in the same order or from the same number of replicas.

A timeout says only that the client did not receive a response within the chosen interval. It does not prove that the request never arrived, the transaction was canceled, or the node died. If the client sends a cancellation after timing out, that cancellation also travels over the network and may arrive after the transaction has committed.

| What may have happened | What the client observes | What it cannot yet conclude |
| --- | --- | --- |
| The request was lost before reaching the database | No response | Whether the transaction never started or another send reached it |
| The request arrived but is queued, or the node paused | No response before the deadline | That the node crashed |
| The transaction committed but its response was lost | No response | That the write did not happen |
| A link failed in one direction | One side sees the other as silent | That both sides lost contact |

A write can therefore be **unknown to the client**. This is a real protocol state, not just cautious wording. If the client blindly retries a balance increment, the first attempt may have committed and the second may increment it again. The [note on retries and idempotency](../transaction-retries-and-idempotency/) explains how to design idempotency keys and persist processing results.

## Node failures and network failures look alike from afar

A missing response can originate anywhere along the path: the client, network link, node queue, database process, storage device, or return path. A node may crash, pause under the operating system or virtual machine, become overloaded, or simply process slowly. A network may drop a request, hold it in a queue, lose the response, or fail in only one direction. These causes differ, but they produce the same observation: the client has not seen a result.

These are examples of **partial failure**: part of a system continues to operate while another part cannot work or cannot communicate with it. Nodes do not necessarily share the same view. A may send to B but not receive a reply, while C can still communicate normally with B.

Do not confuse a **network partition** with a data shard or partition. A network partition is a fault that prevents groups of nodes from communicating; a shard is a way to divide data. A network fault may cut across shards or replicas, but the terms describe different things.

Replicas do not make all failures independent. Two copies can be affected by a regional power failure, a bad configuration deployed to all nodes, a shared software bug, or a common network service. Replication helps tolerate some individual-node failures; its benefit depends on genuinely independent failure domains and on how the database acknowledges writes. The word “replica” alone does not guarantee that a record is protected against every incident.

Replication can also copy incorrect content quickly. If a software bug creates a value that is structurally valid but wrong, every replica may store it. Checksums detect some forms of byte corruption; validation can check known formats and invariants, but it cannot prove that data is correct for the business.

## A failure detector produces suspicion

Nodes often send periodic pings or heartbeats. If no reply arrives before a deadline, a **failure detector** marks the node as suspect so that a protocol can react. But the detector observes messages and time; it cannot see a remote process directly.

A short timeout helps the system react sooner but may falsely suspect a live node during jitter, a pause, or high load. A long timeout reduces some false suspicions but slows failover. A phi-accrual detector expresses how unusual the current silence is relative to observed heartbeat intervals; its phi threshold is still an operational choice, not proof that a node is dead. Gossip can add observations from other peers, but state spreads gradually, so nodes may temporarily disagree.

An explicit error, such as the destination machine refusing a connection, may provide more evidence about the process or port. It still may not reveal whether an earlier transaction committed. The [failure detection and leader election note](../distributed-failure-detection-and-election/) explains in more detail how suspicion leads to action; suspecting a leader does not itself grant write authority to a new one.

## TCP delivers bytes; it does not confirm a transaction

TCP orders and retransmits bytes within a connection so the application receives an ordered byte stream. That does not mean an SQL command is processed exactly once. A TCP acknowledgment says the receiving kernel got the bytes; the process may not have read or handled them, or may have stopped before committing. When a connection fails, the client also cannot know exactly how far the database got. If the application opens a new connection and sends the same command again, the logical operation may be duplicated.

So ask which layer an ACK confirms:

- Did the transport receive the bytes?
- Did the request enter a queue or handler?
- Did the transaction commit in the database?
- Which durability milestone did the commit cross?
- How many replicas applied or durably stored it?

Each answer is a different contract. The [note on network links and message-delivery semantics](../distributed-time-links-and-delivery/) explains delivery, retries, acknowledgments, and unknown outcomes. A specific engine’s behavior also depends on replication and durability settings; later notes examine those policies.

## Every guarantee depends on a failure model

A **failure model** states which failures a protocol must tolerate. It shapes the promises the system can make:

| Model | What may happen | Design question |
| --- | --- | --- |
| **Crash-stop** | A process stops and does not continue the current algorithm instance | Can the remaining processes finish this instance without that node? |
| **Crash-recovery** | A process stops and restarts with some durable state | Which decisions did it persist, and how will it catch up? |
| **Omission** | A step or message is not performed or observed; a link may fail in one direction | Which nodes saw the request, response, or acknowledgment? |
| **Arbitrary/Byzantine** | A process keeps running but may violate the protocol or send conflicting values | Must the system tolerate bugs or malicious behavior, or does it assume crashes and lost messages? |

Crash-recovery is not simply crash-stop followed by a restart. If a node recovers from old state, the protocol must know which state was durable, which existed only in RAM, and how to catch up without forgetting a committed decision. And omission is not always a packet disappearing: a slow node, full queue, or paused process can also make a result fail to arrive on time. In production, a **fail-slow** node can be harder to recognize: it still responds, but slowly enough to worsen queues and deadlines across the cluster.

### Byzantine replicas are outside the usual crash assumption

If a replica simply stops, a protocol can treat it as a crash; if it loses messages, the protocol handles omissions. A Byzantine replica still participates and may report different values to different peers, lie about data it stored, or send a forged fencing token. A quorum that tolerates crashed nodes does not automatically tolerate a node that behaves arbitrarily or maliciously.

Most ordinary database systems focus on crashes, recovery, and communication faults; they assume that servers follow the protocol while running. Byzantine fault-tolerant protocols add assumptions about authentication and the number of nodes that may be compromised. Many classical protocols require more than two-thirds of replicas to be honest, so at least `3f + 1` replicas are needed to tolerate `f` Byzantine replicas. Extra communication phases make these protocols more expensive and complex. TLS or checksums alone do not turn a crash-tolerant cluster into a Byzantine-tolerant one. TLS authenticates a connection, while a checksum detects some byte corruption; neither proves that an authenticated replica is telling the truth.

Ask which component is actually untrusted. An internal database usually authenticates and validates client input while still assuming its own servers follow the protocol. If the data-bearing nodes themselves may be compromised or operated by parties that do not trust one another, evaluate a Byzantine fault-tolerant design instead of inferring that guarantee from replication or a majority quorum.

Timing assumptions matter too. An asynchronous model provides no trustworthy upper bound for message delivery or process execution; a very late response cannot be distinguished from one that has not arrived. A synchronous model assumes such a bound. Real systems often choose timeouts based on observation and operating conditions, but a historical p99 is not proof that the next request will be faster.

**Safety** describes what must never happen; for example, two transactions must not both sell the last item when the business rule allows only one. **Liveness** describes whether the system eventually makes progress; for example, a valid request eventually receives a result if operating conditions permit it. A mechanism may improve liveness by excluding a suspected node, but if the suspicion is false, it can create a new partition or let two groups act. A protocol must therefore state its assumptions, authority, and safety protections; a timeout cannot do that work on its own. The FLP result and the progress assumptions used by consensus are covered in the [consensus](../distributed-consensus-algorithms/) and [consensus failure traces](../consensus-protocol-failure-traces/) notes.

## Define what the database promises while only part of it is running

During a partition, “the database is up” does not describe how it behaves. Ask about each kind of operation:

| Promise to define | Question to answer |
| --- | --- |
| **Availability** | Which group of nodes keeps accepting requests? Does an isolated node reject writes or accept them under a specific policy? |
| **Durability** | When the client receives COMMIT, which failures must the confirmed data survive? Which local-log, replica, or quorum milestone is awaited? |
| **Read behavior** | From which node may a read be served, could it see an old copy, and what must hold after the same client just wrote? |

These are different requirements. A system may continue to answer some requests without accepting writes on every side; it may accept a write but acknowledge it only after another replica stores it durably; or it may serve a read from a lagging copy. The choice depends on the engine, topology, settings, and consistency contract. The [replication note](../replication-consistency-and-anti-entropy/) explains how copies receive changes; the [consistency-model note](../distributed-consistency-models/) examines read/write guarantees and the limits imposed by partitions.

## Overload can turn one fault into a cluster-wide fault

Suppose a node slows down while running queries. Its queue grows, responses are delayed, and clients retry. The retries give the node more work; a failover may shift load to the remaining nodes. When the slow node returns, replication catch-up competes with new queries for CPU, network, and storage. A recovery action meant to help can spread an incident into a **cascading failure** or recovery storm.

Several guardrails can prevent load amplification:

- Bound concurrency and queue length so a node does not accept more work than it can finish on time.
- Propagate deadlines; limit retries and use exponential backoff with jitter so clients do not all retry together.
- Shed load when work cannot finish in time; a controlled error is better than holding requests indefinitely.
- Stop calling a failing dependency temporarily with a circuit breaker to give it time to recover; this does not repair data or prove that an earlier call failed.
- Throttle replication catch-up to reserve capacity for live traffic.
- Do not remove a node from the cluster because of one timeout alone; the protocol needs appropriate conditions and authority.

These guardrails do not prove an earlier request failed, repair incorrect data, or create capacity when the workload is persistently too large. Retries must still be safe for the operation’s semantics.

## Test both failure and recovery

Stopping one process does not simulate the most confusing cases. A drill should try delayed or lost requests, a response lost after commit, a one-way partition, a process pause, a growing queue, a shared failure domain, and a replica returning after a long outage. For each case, check the data invariant, which node is allowed to write, what status the client receives, and how the system catches up.

A successful test is not merely a service that still answers a ping. Verify that the recovery path completes, that acknowledged data survives the failures promised by the contract, and that catch-up does not keep taking down healthy nodes. *Database Internals* recommends deliberately creating network partitions, latency, filesystem errors, and different processing speeds; tools mentioned in the book are examples from its publication period, not a required tool list today.

## Put the failure modes together as a database contract

This chapter does not prescribe one timeout or quorum for every cluster. It gives us a way to read a database’s promises through its assumptions:

1. A network may lose, hold, or delay messages; a process may pause; a wall clock may drift or jump; and a disk may fail to retain state as the protocol expects. Therefore, a silent request does not reveal its remote outcome.
2. Timeouts, clocks, and heartbeats are observations that can trigger a response. They do not decide which node may write; elections, quorums, and commit protocols establish that authority.
3. State which failures the system tolerates, the conditions under which safety holds, the conditions under which liveness continues, and which milestone a COMMIT promises the data has survived.
4. Test both the failure path and recovery. A returning replica, an old log being replayed, or an oversized catch-up queue can reveal bugs that a test which only stops a process will miss.

If one database meets the workload and recovery goals, adding distributed nodes creates more network paths, state, and assumptions to keep correct. Distributed design is useful when its benefits in fault tolerance, capacity, or data locality justify that complexity; the number of nodes is not itself a guarantee.

## Check your understanding

**The client times out after sending an UPDATE. Should it conclude that the transaction rolled back?** Not yet. The request may not have arrived, may still be running, or may have committed while its response was lost. Retry and idempotency must match the database contract.

**A’s ping to B times out, but C still receives B’s heartbeat. Is B dead?** That is not enough to conclude. The A–B link may have failed, or A and C may have different views. The detector creates suspicion; the protocol decides what to do next.

**If the cluster should keep accepting writes during a network partition, what must be decided first?** Which group has write authority, which durability milestone the client waits for, and how the two sides avoid conflicting outcomes. Those choices belong to replication, consistency, and consensus; shortening a timeout does not make them.

Sources read: *Designing Data-Intensive Applications*, second edition, Chapter 9, PDF pp.370–381, 395–411, and 412–413 (printed pp.346–357 and 371–387), and *Database Internals*, Chapter 8, PDF pp.289–294, and Chapter 9, pp.308–324. The next note builds on this foundation to explain how replicas copy and acknowledge data.
