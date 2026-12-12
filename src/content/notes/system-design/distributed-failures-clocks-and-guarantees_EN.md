---
title: "Distributed Failures, Clocks, and System Guarantees"
category: "System Design"
tags: ["system-design", "distributed-systems", "partial-failures", "clocks", "linearizability", "consensus"]
description: "Understand why a timeout does not prove a node is dead, why clocks cannot establish certain ordering, and how fencing and consensus protect system guarantees in the presence of faults."
updated: 2026-11-28
translationKey: "system-design/distributed-failures-clocks-and-guarantees"
draft: false
---

A node currently holds the right to write to inventory. It has just checked that its lease is still valid when its process is paused. While it is stopped, the rest of the system gives up waiting, grants the lease to another node, and keeps processing. When the old node resumes, it still believes it is the leader. If storage accepts writes from both nodes, the stock count can become incorrect.

The problem is not that the nodes do not know how to call one another. A node can observe only the messages that reach it; it cannot look directly into another machine’s state. A request with no response may have been lost, may have completed while its response was lost, may be delayed, or may have reached a stopped server. Clocks on different machines also do not provide one perfect shared truth.

This note builds a way to reason about those situations. We will move from partial failures and timeouts to clocks, process pauses, fencing, linearizability, and consensus. The goal is not to memorize an algorithm’s name. It is to distinguish what the system knows from what it merely suspects, and to identify the evidence required before a node is allowed to change data.

## 1. A distributed system can fail partially

In a program running on one computer, we often treat the computer as a single unit: it is working or it has failed. Hardware can fail in many ways, but the operating system and machine hide most of the details: when the hardware works correctly, the same state and instruction usually produce the same result; a serious fault often stops the process or whole machine instead of leaving the program to handle an intermediate physical state. This is a useful operating model, not a promise that hardware can never return a wrong result.

Once a program is split across machines, the components no longer share one state. Machine A may work while machine B loses power. A may send a request and never receive a response. A connection can fail in one direction. A node may still answer a health check but be too slow to handle useful work. A process may stop for a few seconds and then resume as if nothing happened.

This is a **partial failure**: part of the system has failed or is behaving abnormally while the rest continues. From one node’s point of view, it is often impossible to distinguish these cases by looking at the network alone:

- The request never reached its destination.
- The request arrived but is waiting in a queue.
- The server processed the request but its response was lost.
- The server is paused by GC, I/O, CPU contention, or a hypervisor.
- The server has stopped and cannot continue.

If we test only the successful path, these states remain hidden. But in a real system, events that are rare for one request happen regularly once the number of requests and nodes is large enough. Fault-tolerant design starts by asking, “If this step stops halfway through, what does each participant know?” It does not start by assuming every request receives exactly one response.

In a **shared-nothing** architecture, each machine has its own memory and disk; another node can access them only by making a request over the network. One machine can therefore keep working while another machine or the path to it fails.

Accepting partial failures makes design harder, but it also lets a cluster keep operating when one component fails and supports rolling upgrades one node at a time. The system must be able to handle work left in an intermediate state. If error handling is undefined and untested, a partial fault can deadlock the cluster or cause data loss. Until recovery is safe, returning a clear error may be better than pretending the operation succeeded.

## 2. TCP delivers data; it does not confirm business completion

TCP detects some lost packets, retransmits them, reorders data on one connection, and reports an error when the connection cannot continue. Those guarantees are useful, but they stop at the transport layer.

When an application writes to a socket, the data first enters the operating system’s send buffer. TCP takes bytes from that buffer, adjusts its rate through congestion and flow control, and sends them across the network in packets. The receiving TCP stack reorders bytes, puts them in its receive buffer, and sends an acknowledgment; only then does the operating system wake the application to read. The acknowledgment therefore confirms that the receiving TCP stack accepted bytes on the connection, not that the program processed them. TCP is also a byte stream, not a message queue: HTTP/RPC needs framing, often a header that states the message length.

Suppose Checkout sends a payment-capture command over TCP. The operating system on the receiving side may have accepted the bytes into a buffer while the Payment process dies before reading them. The process may read the request and commit its transaction while the response is lost on its way back. When the client times out, both histories fit what it observed:

| What may have happened | What the client sees |
| --- | --- |
| The request was lost before reaching Payment | No response |
| Payment has not processed it because it is slow | No response yet |
| Payment committed successfully, but the response was lost | No response |
| Payment stopped before committing | No response |

A **timeout is the client’s waiting limit**, not evidence of the business outcome. Retrying may be necessary, but if the command has no stable identifier or deduplication mechanism, a retry can capture the payment twice. An API needs to distinguish “the result is unknown” from “the operation was rejected,” using an idempotency key or a status query to resolve the outcome.

A TCP acknowledgment does not prove that the application read, validated, committed, or completed the work. Retransmission and duplicate-byte handling apply only within one connection. If that connection fails and an application opens a new one to resend the same command, TCP does not know that both requests express one business intent; the server may execute it again. The client therefore needs an application-level response after the completion point promised by the API contract, and a side-effecting operation often needs a stable identity or a way to query its status.

## 3. Queues make delay part of the failure

A packet network does not promise that a message will arrive within a maximum time. A packet can be lost or wait in a switch, network interface, kernel, thread pool, runtime, or disk queue. As a system approaches capacity, queues often grow faster and tail latency rises sharply.

Imagine a simpler model: each packet either arrives within at most `d` seconds or is lost, and a live node handles a request within at most `r` seconds. If both the request and response arrive, they return within at most `2d + r`. In that model, waiting past the bound tells us that the request or response was lost, or the node failed. Real networks do not promise a maximum `d`. A very delayed packet and a lost packet look alike until a response arrives, so the system must infer failure from a timeout instead of knowing for certain.

Queues explain why time can grow unexpectedly. If several switch ports send through one output port, the switch queues packets for that port. When the queue fills, packets are dropped; TCP may retransmit them, making an application request look slow even if the data eventually arrives. Similarly, the kernel may queue data in a socket, a thread pool may wait for CPU, or a hypervisor may leave a VM waiting for a core. When measuring latency, inspect the whole path and its queues, not just the CPU time of the handler.

UDP omits TCP's built-in retransmission and flow control, so an application can avoid some delays from TCP waiting or resending data. The trade-off is that datagrams can be lost and the application must decide what to do. UDP still passes through switches, kernels, and CPU scheduling like other packets; queues can still delay a datagram. For real-time voice, an old audio fragment is often less useful than the next one, so the application may play silence for a lost fragment instead of waiting for retransmission. UDP changes how loss is handled; it does not turn the network into a path with a fixed deadline.

A slow node is not necessarily dead. The CPU may be busy, another VM may be using the core, disk I/O may be stuck, GC may have paused the process, or a packet may be waiting in the network. Conversely, a dead node may be unable to send a “I am dead” signal. A timeout helps the system move forward by **suspecting** that the node is no longer responsive; it does not remove uncertainty.

A timeout that is too long delays fault detection. A timeout that is too short creates a false positive: a live node is declared dead. When the system shifts load away from a slow node, the remaining nodes may overload, then be suspected and removed in turn. This is one path to a cascading failure.

There is no timeout value that is correct for every system. It must reflect the observed latency distribution, user goals, and cost of a wrong decision. A detector can learn latency and jitter rather than use a constant, but its result is still a conditional suspicion. Where possible, deliberately inject network faults and process pauses to observe how the system recovers.

To tune a timeout, measure round-trip times across many hosts, over a long enough period, and under changing load; a short sample or one healthy host does not represent tail latency. A short timeout makes failover faster but increases the chance of wrongly removing a slow node; a long one reduces false suspicion but leaves failures in place longer. A *Phi Accrual* detector adjusts suspicion using the response distribution instead of a single fixed alive/dead threshold; the chapter names Akka and Cassandra as examples. TCP also adjusts its retransmission timer from observed responses. Learning a threshold still does not give an unbounded network a guaranteed maximum delay.

Resource sharing is also a trade-off between utilization and latency. Circuit switching reserves bandwidth across a route and can bound latency, but idle bandwidth remains set aside. Packet switching shares capacity among flows, which suits bursty traffic and can use resources more efficiently, but flows wait for one another in queues. Packet priorities, admission control, or QoS can improve service in managed infrastructure; they do not create one general bound for the Internet or a multi-tenant cloud. Timeout values therefore need to reflect the actual deployment, not a theoretical number applied everywhere.

ATM and InfiniBand are examples of networks with tighter service controls; approaches such as L4S and Linux Traffic Control also aim to reduce queueing delay. However, the Internet and many multi-tenant clouds do not enable a hard latency guarantee of this kind for every application. BGP peering or dedicated links between network providers can reserve capacity at the network-to-network level, but they do not reserve bandwidth for each application request or TCP connection.

### Real-world observations show that network faults are not a remote exception

The chapter cites a study of a medium-sized data center that observed about 12 network faults per month; nearly half disconnected one machine, while the rest affected an entire rack. Another study found that redundant networking equipment reduced failures less than expected because misconfiguration and human action still caused outages. These are observations from particular environments, not a default rate for every data center. The lesson is that redundant hardware does not replace configuration testing and recovery procedures.

Reports cited in the chapter also include cross-region cloud round trips of several minutes at high percentiles; within one data center, a switch-topology reconfiguration after a software upgrade once delayed packets for more than a minute. Connectivity can be asymmetric too: A can reach B, B can reach C, but A cannot reach C; a network interface may drop inbound packets while still sending outbound ones. A short interruption can leave longer consequences when requests remain queued, retries run, or state needs recovery. These are observations reported in the book, not predictions for a current system’s latency.

### A network partition is not a data partition

A *network partition*, or *netsplit*, is a period when part of the network is cut off from the rest. It is different from sharding or partitioning a table; the same word describes two different problems. An application does not always have to keep serving through a network fault at any cost. Returning a clear error may be the right policy, but the system still needs to know how unfinished requests will be handled or recovered.

### Fault-detection signals help a system react, but cannot see the whole system

A load balancer can stop sending requests to an unresponsive node; a database may try to promote a follower when its leader becomes unreachable. If a host is reachable but no process is listening on the destination port, its operating system will usually refuse or close the TCP connection with RST/FIN. If the host operating system is still running, another process on that host may report a crash sooner than waiting for a timeout. An operator may query a switch’s management interface for a failed link, provided the management plane is reachable and accessible; this does not help when connecting over the Internet or when the path to the switch is broken. A router may send an ICMP Destination Unreachable response, but it is not a perfect failure detector either.

These signals are useful, but they depend on the observation path still working. Not receiving a message from a router does not prove that the router or destination node has failed; the error message itself can be lost. Without a sufficiently strong signal, the system still needs a timeout and must balance slow detection against falsely suspecting a live node.

## 4. Choose a clock based on the question

Computers usually provide at least two kinds of clock:

- A **time-of-day clock**, or wall clock, returns calendar date and time, often synchronized approximately to UTC through NTP. Use it to record “on which date did this event happen?” or to schedule work for a calendar time.
- A **monotonic clock** is intended for measuring duration on one machine. Under the operating system’s contract, it moves forward, so it is suitable for timeouts, elapsed time, or latency.

A wall clock may be adjusted backward or jump forward when NTP corrects its offset. Daylight-saving changes and calendar representation also make it unsuitable for measuring “how much time has elapsed.” A monotonic clock avoids moving backward, but its absolute value has no shared meaning across machines. Do not compare monotonic timestamps from machine A and machine B to decide which machine’s event happened first.

A simple question prevents confusion: do we need a **calendar point** or a **duration**? Recording when an article was created needs wall-clock time. Measuring how long a request took needs a monotonic clock. A wall-clock timestamp with many digits after the decimal point can still be wrong by tens of milliseconds; resolution is not accuracy.

For example, Linux `CLOCK_REALTIME` and Java `System.currentTimeMillis()` return calendar time. They suit log timestamps or record creation dates, but can be adjusted during synchronization, and their representation also depends on time zone. By contrast, Linux `CLOCK_MONOTONIC` and Java `System.nanoTime()` are used to calculate the difference between two readings on the same machine; the absolute value is not a date and cannot be compared across hosts. Linux also provides `CLOCK_BOOTTIME`, which includes time spent suspended when an application needs elapsed time to include sleep. Choose an API based on the duration question and check the contract of the platform in use.

Unix-style wall-clock values usually count seconds or milliseconds since the epoch; the numeric value itself does not encode a time zone. POSIX also does not represent a leap second as an independent extra calendar second. When converting the value for display, an application still has to choose UTC or an appropriate time zone; UTC avoids daylight-saving jumps in local time.

Metrics such as “requests per second over the past five minutes” also depend on a time window: they summarize a duration rather than attach one event to one instant. Use wall-clock time to set calendar boundaries for a report; use a monotonic clock to measure duration within a process. Do not subtract calendar-clock readings to measure elapsed time if synchronization or a clock step can occur between them.

## 5. Clock synchronization does not create one shared “now”

NTP can bring machines closer in time, but the remaining error depends on oscillator drift, synchronization timing, network conditions, time-server configuration, VM pauses, and hardware. If machine A sends a message when its clock says 10:00:00.100, machine B might receive it and record 10:00:00.095 if B’s clock is slow. That does not mean the response traveled backward in time.

Hardware with multiple CPU sockets may have timer counters that are not perfectly synchronized. The operating system tries to present a consistent monotonic clock to programs, but that remains a local operating-system contract, not a shared clock across machines. NTP can also *slew* a clock by making it run gradually faster or slower to reduce the error; a monotonic clock must not move backward or jump to correct it. In the book's example, an assumed drift of 200 ppm amounts to about 6 ms after 30 seconds or 17 seconds in a day. This illustrates how error accumulates without synchronization; it is not a guarantee for every machine. If a host loses access to time servers, its error can accumulate, and if it is too far out of sync, the system may have to reset the wall clock rather than adjust it gradually.

Slewing has a rate limit: the book gives a default adjustment rate of about 0.05% as an NTP example. Correcting a large wall-clock offset can therefore take a while; some configurations may step the clock instead of continuing to adjust it gradually.

### Time synchronization is a service that must be operated

NTP cannot be more accurate than the information supplied by the network and time servers. The chapter cites one Internet experiment with a minimum error of about 35 ms; occasional network-delay spikes can push the error to about one second and cause the client to give up. That is an observation from a particular setup, not a limit that applies to every network. An NTP server can also be wrong or misconfigured by hours. Clients often query several servers and discard outliers, but the time source still needs to be operated and protected as an important dependency.

Leap seconds expose another hidden assumption: a minute may be represented as 59 or 61 seconds, while many applications assume every minute is identical. Some infrastructure gradually shifts its clocks around the event (*leap smear*), but implementations differ; two time sources using different conventions can be harder to reconcile. In a VM, the hardware clock is virtualized; a VM may pause for tens of milliseconds while the hypervisor gives CPU to another guest. From an application’s view, time may jump when execution resumes, and an NTP client inside the VM may not know why it just paused. User devices or embedded devices we do not control may also be set to arbitrary dates, so their clocks should not be the sole authority for permissions or write ordering.

If an application needs better time accuracy than ordinary NTP—for example, a transaction workload that needs synchronization at the microsecond scale—that is an infrastructure and operations requirement. PTP together with GPS or atomic clocks can narrow the error, but it requires hardware, careful deployment, monitoring, and redundancy; GPS can be jammed. Some clouds provide more accurately synchronized clocks to VMs, but firewall rules, the NTP daemon, or misconfiguration can still let drift grow quickly. Track clock offset and uncertainty across machines, alert when the error exceeds the budget, and isolate nodes whose clocks have drifted too far before bad timestamps silently corrupt data.

### A time reading should carry its uncertainty

Think of a clock reading as an interval **[earliest possible, latest possible]**, not an absolute point. The interval’s width depends on time since the last synchronization, oscillator drift, delay to the time server, the server’s advertised uncertainty, and source reliability such as GPS. If two intervals do not overlap, the event in the later interval definitely happened after the event in the earlier one. If they overlap, the timestamps alone do not establish the order.

Most clock APIs return one number and do not tell us whether the expected error is a few milliseconds or several years. Google Spanner’s TrueTime and ClockBound expose the uncertainty interval: the API returns `earliest` and `latest`, calculated from drift since synchronization, the time source’s uncertainty, and network delay. The chapter also names YugabyteDB using ClockBound on AWS as an example; this illustrates an approach, not a guarantee for every version or deployment. An uncertainty interval is an additional system contract, not an inherent property of `CLOCK_REALTIME` or NTP.

### Uncertain clocks can support global snapshots

MVCC needs monotonically increasing transaction IDs to define a snapshot: a transaction started at a given point must ignore writes that happened later. A single-node database can allocate IDs from a serialized counter. A distributed cluster needs an order shared across shards and data centers; allocating one global number for every transaction can require coordination and become a bottleneck, especially with many short transactions.

Spanner uses timestamps with uncertainty intervals to order transactions across data centers. If two intervals do not overlap, their order is known; while they still overlap, the system waits until the commit point is far enough ahead that its interval no longer overlaps the earlier one. Waiting for the uncertainty interval supports a consistent snapshot without a global counter for every transaction. GPS or atomic clocks in each data center help narrow that interval and reduce the wait; the key idea is knowing the error range, not requiring one particular clock device.

Also separate “latency we usually observe” from “a maximum delay we guarantee.” A system with low p99 latency can still have a much slower request. If correctness depends on a hard time bound, the infrastructure and timing model must actually provide one. Most ordinary backend systems do not have the hard real-time guarantees used in safety-critical control systems.

## 6. A timestamp does not replace causality

Consider two writes to the same key:

1. Node 1 writes **x = 1**.
2. Node 3 reads that value and increments it to **x = 2**.

The second write must happen after the first in the causal sense. But if node 3’s clock is slow, the timestamp on **x = 2** may be smaller than the timestamp on **x = 1**. If the system uses Last Write Wins (LWW) and chooses the largest timestamp, it may keep **x = 1** and lose the increment, even though the writes were not concurrent in the business sense.

The chapter’s figure assigns timestamp `42.004` to the first write and `42.003` to the later increment. When a third replica receives both, LWW chooses `42.004` as “newer” and discards **x = 2**. A write timestamp records the clock at the node that originated the operation; it does not prove causal order.

Wall-clock timestamps can also tie, move backward, or differ across regions. Adding a node ID breaks ties but does not restore causality. To know whether two operations are causally ordered or truly concurrent, the system needs a mechanism that records that relationship, such as a version vector; that is a deeper replication topic.

LWW has three more limits to keep in mind:

- A node with a slow clock may fail to overwrite a value written by a node with a fast clock. The newer write can disappear silently until the clock skew changes.
- This policy cannot distinguish two writes made sequentially in quick succession from two writes that were truly concurrent. Choosing the greatest timestamp may lose a causally later operation.
- If clocks have only millisecond resolution, two nodes may produce the same timestamp. A tie-breaker such as node ID creates an arbitrary order, not business order.

One way to ensure that an overwrite timestamp exceeds the current one is to read the existing version first and choose a later value; the cost is another round trip and coordination. Some systems choose client-clock timestamps to avoid that read, accepting the risk of client clock skew. The chapter names Cassandra and ScyllaDB as examples of this client-timestamp design; check current version documentation before inferring behavior for a particular deployment. NTP does not remove the risk: to guarantee order with physical time, clock error would have to be smaller than the network delay being distinguished, which real networks cannot promise. Logical clocks use counters to record event order, while physical clocks measure calendar time or duration; they answer different questions.

A practical rule is to use time for dates, durations, and observation. Do not automatically use time to decide which data version is “newer” when the system must protect an invariant or causal order.

## 7. A process pause can bring an old leader back to life

Return to the inventory system with one item remaining. Node A holds a lease, checks that 10 seconds remain, and starts an update. A is then paused for 15 seconds. While A is unresponsive, the system lets the lease expire and gives a new lease to B. B reserves the item for customer C. After the pause, A resumes at the line immediately after its lease check; its memory still says, “I am the leader.”

A lease may carry an expiry time computed by a coordinator on its machine, which the local node then compares with `currentTimeMillis()`. If the two wall clocks differ, the node may renew too early or believe its lease remains valid after the coordinator has granted a new one. Switching duration measurement to a local monotonic clock removes part of the risk from wall-clock adjustments, but it does not fix the more important problem: the program can pause immediately after checking the lease and resume after it has expired.

A pause is not only an obvious crash. A thread may wait for a lock or queue, GC may stop threads, a hypervisor may suspend or migrate a VM, a laptop may sleep, the scheduler may not grant CPU on an overloaded machine, or a thread may block in synchronous I/O. A page fault or swap can make a memory access wait for disk; under high memory pressure, the operating system may thrash between RAM and disk. `SIGSTOP` also stops a process at its current instruction. A distributed node should assume that its process can stop making progress for a long time and then resume unexpectedly, unaware that authority has changed elsewhere.

### Hard deadlines require an end-to-end contract

In an aircraft, robot, or industrial controller, the question may be “will the result arrive before its deadline?” That is a real-time guarantee, distinct from a web service that usually responds quickly. To promise a hard deadline, the entire path needs known timing bounds: the operating system allocates CPU intervals in advance, libraries document worst-case execution time, dynamic allocation and GC may be restricted, and the system is tested and measured carefully. One component without a known bound can break the overall contract.

Those constraints are expensive and can reduce throughput. Most backend services should set latency and percentile goals, but should not call a statistical target a hard real-time guarantee. If a deadline is a safety requirement or binding contract, choose a runtime, operating system, and hardware designed for it.

### Reduce the impact of GC pauses

A well-tuned collector often pauses for only a few milliseconds, but those pauses can still reach tail latency or cause a process to miss a lease. The chapter names Java collectors such as CMS, G1, ZGC, Epsilon, and Shenandoah, along with Go’s concurrent mark-and-sweep collector, as options with different characteristics; a collector name does not guarantee a pause bound for every workload. Swift uses ARC; Rust and Mojo tie memory lifetimes to ownership/lifetimes rather than tracing GC, but the whole application’s actual timing still needs measurement.

Some operational approaches can reduce caller impact. For workloads that create many short-lived objects, one can let a node process a batch quickly and then restart it in rotation instead of keeping a long-lived heap that becomes fragmented. Another approach is to stop admitting new work, let in-flight requests finish, and then run a major collection; callers see less of the pause, at the cost of temporarily lower throughput. Pooling or off-heap allocation can reduce collector pressure but adds lifecycle management, memory-retention risks, and complexity. These are trade-offs, not a promise that a process will never pause.

### What do leases usually protect?

Leases and locks are commonly used to ensure that only one leader owns a shard, only one client updates a resource at a time, or only one worker processes a file. If two participants both believe they have authority, the result may be wasted computation, but it can also be a lost update or corrupted data. “Node A believes its lease is valid” is therefore not enough evidence that A’s write is still allowed.

### A fencing token rejects delayed writes

When each lease is granted, the lock service creates an increasing number: A receives token 33 and B receives token 34. Storage remembers the largest token it has accepted. Every write must carry its token. After storage has accepted token 34, it rejects a write with token 33, even if A has just resumed and its old request was already in the network.

| Time | Lease service | Node A | Node B | Storage |
| --- | --- | --- | --- | --- |
| t₀ | Grants token 33 | Is leader | — | Accepts token 33 |
| t₁ | A’s lease expires | Paused | Receives lease 34 | Does not know whether A will resume |
| t₂ | Token 34 is current | Still paused | Writes reserved stock with token 34 | Remembers highest token = 34 |
| t₃ | — | Resumes and writes with token 33 | Working | Rejects token 33 |

Fencing works only if the **protected resource checks the token** or enforces an equivalent condition at the point of effect. Adding a token to a log that storage ignores is not fencing. Shutting down the old node after suspecting it has failed is not enough either: a request already sent may still be on its way to storage. STONITH (trying to disconnect or shut down a suspected node) also cannot retract a request that has already left the node; during a partition, the shutdown command may not reach its target or may target a healthy node by mistake.

Storage can compare a token only with the greatest token it has seen. Once it atomically installs a new token, the resource rejects lower tokens; issuing a number alone does not revoke an old request already on its way to storage. **A consequence for the handoff protocol:** if the invariant forbids any old operation from slipping through during a lease transition, the system must ensure the resource advances its generation before treating the new lease as active, or use an equally strong resource-side mechanism. With multiple resources, each may need its own enforced fence; a token in one lock service does not automatically propagate to a database, object store, and another API.

Some protocols use other names for these generation numbers: sequencers in Chubby, epoch numbers in Kafka, ballot numbers in Paxos, and terms in Raft. They all suggest an increasing generation order, but the protocols and scope of their guarantees are not interchangeable.

If storage supports compare-and-swap (CAS), conditional updates, or a similar version precondition, a client can request “write only if the current version is still the one I read.” The book gives conditional headers/preconditions in Amazon S3, Azure Blob Storage, and Google Cloud Storage as examples. When one storage system already protects the relevant update condition, a separate lock service may be unnecessary for that operation; consider the whole invariant before removing a lock.

For a replicated store using Last Write Wins, one design can place the fencing token in the high bits of a timestamp so a newer generation outranks an older one; quorum reads, repair, and anti-entropy then propagate the selected version to other replicas. This depends on timestamp comparison rules, every write path carrying the token, and correct replica synchronization. LWW can still lose two valid concurrent updates; fencing does not replace a model for resolving causal conflicts.

A lease answers “who is currently allowed to hold a role according to the coordinator?” Fencing answers “will the resource accept an action from an old session?” Those are different questions.

## 8. Distinguish accidental faults from nodes that lie

Distributed algorithms often assume that nodes can be **slow, unresponsive, or hold stale state**, but still follow the protocol when they respond. Crash, crash-recovery, one-way network loss, and fail-slow behavior can all make a node look dead even when it has not completely failed.

A **Byzantine fault** is stronger: a node may arbitrarily violate the protocol, send false data, or give contradictory answers to different nodes. Hardware corruption of a memory bit is one example; a participant deliberately cheating in a multi-organization system is another. A fencing token stops a well-behaved but stale node; it does not stop a malicious node from forging a newer token. Byzantine fault-tolerant algorithms still set a bound on how many nodes may fail, and can remain correct when some nodes send arbitrary messages. Many BFT algorithms require more than two-thirds of nodes to behave correctly; in the book’s four-node example, at most one node may be faulty under that assumption. The precise threshold depends on the protocol.

BFT can be useful when participants do not trust a common authority, as in some peer-to-peer networks, or when unpredictable hardware faults could have extremely costly consequences, such as aircraft control. It is usually too expensive for backend nodes managed by one organization. Mutually untrusted tenants in a datacenter are commonly isolated with access control, firewalls, virtualization, and security policy; that does not mean running BFT consensus among every tenant.

A web server must still treat browsers and user input as untrusted, but it usually handles that risk with authentication, authorization, validation, sanitization, size limits, checksums, and TLS—not by assuming every backend node runs a BFT algorithm. A shared bug, vulnerable build, or bad configuration deployed to every replica can make the whole fleet fail alike; majority voting cannot correct a correlated failure. If an attacker can control one machine and the same software runs on every node, they may compromise the whole cluster. BFT does not replace security or access control.

### Protect against weaker forms of error

Some data errors can be detected without a full Byzantine model. TCP/UDP checksums catch many corrupted packets; application-level checksums and TLS help detect additional corruption or tampering in transit. Parsers still need input validation and limits to prevent out-of-range data or oversized requests from exhausting memory.

Time can also be cross-checked: an NTP client can ask multiple servers, compare the reported time ranges, and exclude a source that differs from the majority. One misconfigured server therefore does not have to pull the entire client clock off course. This makes the system more robust to one bad source; it does not prove the remaining servers cannot all be wrong.

## 9. A system model says what an algorithm promises

An algorithm can be judged “correct” only within stated assumptions. Common timing models include:

| Model | Assumption |
| --- | --- |
| Synchronous | Known maximum bounds exist for network delay, process pauses, and clock error |
| Partially synchronous | Before an unknown point, network delay, process pauses, or clock drift may exceed any bound; after that, the system behaves within known bounds long enough for the algorithm to make progress |
| Asynchronous | No timing bound is assumed; the algorithm does not even have a clock |

For nodes, a system may assume crash-stop (a failed node never returns), crash-recovery (a node may resume after an unknown interval), slow or partially working nodes, or Byzantine behavior. Ordinary backend systems often need to reason about **partial synchrony with crash-recovery**: the network and process may be very slow for a while; a node may also restart with durable data intact but volatile memory lost. This remains a model, not a perfect description of every real machine.

Another important assumption is that data already written durably will survive a crash. In practice, firmware, disks, power loss, or misconfiguration can lose or corrupt data the algorithm believed it had stored. A quorum relies on a node remembering what it accepted; if a disk forgets a vote, epoch, or committed log, a protocol condition may no longer hold. When choosing a system model, state what kind of persistence it trusts and how it handles storage that violates that expectation.

### A quorum decides who may act

A node may still be alive but able to receive messages in only one direction: it hears from other nodes, while its outgoing messages are delayed or lost. The others time out and mark it unreachable even though its process has not died. A process can also pause and later resume. Since each node sees only the messages it receives, one node’s belief that “I am still the leader” is not enough to authorize a write.

In a fixed group of `N` members, a strict majority is `floor(N/2) + 1`: a group of 3 needs 2 votes to make progress, and a group of 5 needs 3. Any two strict majorities of the same membership intersect, so under the protocol’s assumptions two disjoint majorities cannot both grant authority. A group of 3 can therefore tolerate one unresponsive member; a group of 5 can tolerate two. Membership changes require a safe reconfiguration protocol; this arithmetic cannot be applied casually across different member sets.

A quorum does not prove that the minority node has died. It withdraws that node’s decision-making authority until it rejoins through the protocol. A live but isolated node must stop actions that require a majority; when connectivity returns, it must synchronize state and use the current epoch/token before resuming. This preserves one source of authority; it does not identify the process’s physical state with certainty.

Two properties help state an algorithm precisely:

- **Safety**: nothing bad happens. For example, two nodes must not both commit to being the writable leader in the same epoch; token 33 must not overwrite data already accepted with token 34.
- **Liveness**: something good eventually happens. For example, a request is processed once a quorum can communicate again.

If the network remains partitioned forever or every node dies, liveness cannot be guaranteed. An algorithm may preserve safety by stopping progress instead of guessing an outcome that could corrupt data. When a safety property is violated, we can identify the time and operation where it broke, but we cannot roll back data or effects that already happened. Liveness is usually an “eventually” property: a request may still be unanswered now but have a chance to finish later if a quorum remains and the network eventually recovers. When someone says “the algorithm tolerates three failures,” ask whether it preserves safety, progress, or both, and under which assumptions.

### First ask whether the system really needs distribution

If one machine can hold the data—for example, with an embedded storage engine—and handle the load at acceptable latency, a single-node design is usually easier to operate and reason about. We distribute when we need more capacity/throughput, lower geographic latency, or continued service when some machines fail. Each reason adds a different kind of complexity; do not add networking, replication, and coordination just because the system is called a “large backend.”

Not every limit is a law of nature. Hard real-time systems and reserved network capacity can provide bounds, but at the cost of expensive hardware and lower utilization. Most non-safety-critical systems accept variable latency and design to detect and tolerate partial failures. This is a choice of cost and guarantee, not the difference between a “good” and “bad” system.

### A model is a simplification of real machines

A system model turns a messy environment into faults we can analyze; it does not make faults outside the model disappear. For example, crash-recovery often assumes that durable storage preserves data, but hardware or firmware faults can break that assumption. If a node forgets data it acknowledged, a quorum may lose the basis for trusting a vote or record. A production system needs a plan to detect, isolate, recover from, or escalate such rare cases to an operator instead of leaving a critical invariant dependent on an unchecked assumption.

## 10. Check failures with models, fault injection, and simulation

A protocol diagram can be correct while its implementation is wrong under a particular message order, retry, disk persistence event, or crash. No single technique explores every reality; each puts a different kind of pressure on the assumptions.

### A model checker checks a specification, not the production program

We can describe an algorithm as a state model with a property such as “two requests never receive the same fencing token.” Tools such as TLA+, Gallina, or FizzBee help state the model at a conceptual level; a model checker systematically explores states and searches for a schedule that breaks an invariant. The chapter names systems such as CockroachDB, TiDB, and Kafka that have used model specifications to find bugs, and a TLA+ example that exposed a data-loss risk in an ambiguous prose description of viewstamped replication.

The real state space is usually infinite, so the model must be simplified or bounded, for example by limiting the number of messages or steps. A bug that appears only beyond the bound will not be found. More importantly, a model checker runs the model, not the production binary. The specification and code can diverge; checking equivalence requires instrumenting the implementation and comparing its behavior with the model.

### Fault injection makes a running system encounter chosen failures

Fault injection introduces failures into a running environment and observes the result: disrupt the network, pause or kill a process, shut down a machine, corrupt a disk, or add delay. Tests should run in an environment close to production because configuration, runtime, and infrastructure shape the response; some organizations even run selected experiments in production, so the blast radius and recovery plan must be explicit.

A framework such as Jepsen can coordinate tests across operating systems and provide fault injectors instead of requiring every command to be handwritten. A coordinator chooses what to fail and when; local or remote scripts apply the failure to a node or process, such as pausing a process, unmounting a disk, or changing a firewall rule. Inspect the system both during the fault and after recovery. Netflix popularized Chaos Monkey; broader production fault experiments are often called chaos engineering. Injection observes the real system but only under the scenarios tried, and it can disrupt service if not isolated carefully.

### Deterministic simulation testing explores and replays schedules

DST replaces the network, I/O, and clocks with controllable versions, then runs many randomized schedules against the actual code. The simulator precisely controls message order, delay, crash timing, and clock jumps. When a test fails, it records the schedule and seed so the situation can be replayed. Because a simulator can jump a clock past a deadline instead of waiting for the real timeout, it often explores more schedules than hand-written tests or ordinary fault injection in the same time.

To do this, the system must control every source of nondeterminism, including thread scheduling in multithreaded code. There are three common insertion points:

- **At the application level:** build around an event loop/state machine and primitives that can be simulated. FoundationDB Flow, TigerBeetle, and their simulation primitives are examples from the book. The same logic can run with deterministic primitives in tests.
- **At the runtime level:** replace an asynchronous runtime with a single-threaded or deterministic version that forces coroutines/goroutines to follow a controlled schedule. The book names FoundationDB’s Go-runtime patch and Rust MadSim for Tokio and several client libraries as examples.
- **At the machine level:** a deterministic hypervisor such as Antithesis controls clocks, networking, storage, and system calls so an entire containerized cluster can replay a schedule.

These methods do more than reproduce failures. A simulator can branch when it finds unusual behavior, run faster than wall-clock time, and try different schedules. Determinism also appears in event sourcing (replay a log to reconstruct a view), durable workflows, and state-machine replication.

### Deterministic does not mean all uncertainty is gone

Even after network, I/O, clocks, and random-number generators are simulated, hash-table iteration order, memory-allocation failure, or stack overflow may still be unpredictable. DST must identify which sources it controls; otherwise a test may be hard to replay or may miss the layer of failure under investigation.

The methods complement one another: proofs/model checking examine a specification within its bounds; fault injection observes a running service under selected failures; DST explores and replays many schedules against real code. State the invariant first, then choose a method that can expose a violation. For the leader example, an invariant might be: once storage accepts token 34, no command with a smaller token can change the stock count.

## 11. Linearizability describes a history that looks like one copy of data

A service is **linearizable** if every read or write can be treated as taking effect atomically at some point between the request’s start and its response, while also respecting the observed time order between operations that do not overlap.

The book opens with two ways to handle replication. With **eventual consistency**, the application can see replicas and must deal with stale results or conflicts; allowing users to edit data offline commonly leads to this approach. With **strong consistency**, the system tries to behave as if it were one node so the application does not have to know replication details. That is simpler for callers, but coordination adds latency and some faults tolerated by eventual consistency can force a strongly consistent system to reject operations or experience an outage. “Strong” is still a broad label; linearizability is a more precise guarantee to test.

### Read a history, not just the final value

Figure 10-1 shows two people checking the score of a sports game. A reads that their team has won and tells B. B then reloads the page, but the request reaches a lagging replica and still shows the game in progress. This is a violation: A’s read returned before B’s read began, so B cannot see an older state unless a newer write changed the result.

An operation is often written as `Read(x) ⇒ v` when a client reads register `x` and receives `v`, or `Write(x, v) ⇒ r` when a client asks to write `v` and receives a response `r`, such as `OK` or `Error`. A request has an interval from when the client sends it until it receives the response. Because network delay makes the database’s exact processing time unknown, the operation’s effective point only has to lie somewhere inside that interval.

Figure 10-2 permits reads that overlap a write to return either the old or new value. While the read and write overlap, we cannot know whether the write had taken effect when the read occurred. Figure 10-3 adds an important constraint: once any read has returned the new value, every read that starts afterward—on the same client or another—must see that value or a later write. The value cannot “jump backward” just because a later read reaches a different replica. This remains true even if the writer has not received a successful response; the database may have applied the write before the response traveled back over the network.

### Place operations in a valid order

Figure 10-4 shows how to check a history. Record when each operation starts, when it returns, and the value it reads or writes. Then try to place an effective point for each operation inside its time interval. Those points must form a forward-moving order, and each read must return the value of the most recent preceding write in that order.

A request sent first does not necessarily have to be processed first if two operations overlap. In the figure, B’s read request is sent first but delayed on the network; the database can process D’s and A’s writes before B’s read because their intervals overlap. By contrast, if one operation has returned before another starts, their order cannot be reversed.

The figure also uses **compare-and-swap**: `CAS(x, v_old, v_new) ⇒ r` changes `x` to `v_new` only if its current value is still `v_old`; otherwise it leaves the value unchanged and returns an error. The final example shows B reading `2` after A has read `4`. If no later write changed the value back to `2`, B’s read cannot be placed in a valid history: B starts after A has already seen the newer value, yet observes the older one. Checking a complete history this way can require substantial computation.

So linearizability does not require every request to be processed in the order clients sent it. It requires a sequential order that explains every result, places each operation inside its call/response interval, and preserves the real-time order of nonoverlapping operations.

### Races between two independent communication channels

Figure 10-1 becomes observable to users only because A can tell B the result over a channel separate from the database. Systems often use multiple channels at once too: an HTTP request writes an object to storage, then a queue message tells a worker to process that object.

Figure 10-5 follows a video upload. The web server stores the original video in file storage; a video may be many megabytes, so the queue carries a small instruction rather than the whole file—message brokers are generally designed for small messages. The web server puts that instruction on the queue only after the write completes. A transcoder receives the instruction and reads the video from storage. If internal storage replication is still catching up, the queue can deliver the instruction before the new video reaches the replica the transcoder reads. The worker may then see an old file or no file at all; the transcoded copy can remain permanently inconsistent with the original. A storage service with linearizable reads and writes preserves the needed observed order: after a write has completed, a later read cannot fall back to an older version.

The same race occurs with a push notification: the notification says “data changed,” but the app fetches from a replica that has not caught up and cannot see the announced data. Linearizability is the simplest way to explain and prevent this backward read. If the system controls the additional channel, the book points to approaches similar to **read-your-writes**: for example, have the consumer read from a place known to have received the write, or wait until the required version appears. That adds complexity and must preserve the relationship between the event and the data its consumer needs.

## 12. Linearizability is different from serializability

The names are similar, but the guarantees protect different properties:

| Guarantee | What operations does it consider? | What it preserves |
| --- | --- | --- |
| Linearizability | Reads and writes of one object as observed over time | If one operation finishes before another starts, the later one sees a state at least as recent |
| Serializability | Transactions that read and write multiple objects | The result is equivalent to running each transaction to completion in some order, without interleaving |

A serializable transaction may still read an old state in a particular situation, as long as the full transaction history is equivalent to a valid serial order. Linearizability focuses on recency for individual operations; it does not by itself protect an invariant spanning multiple rows. Conversely, serializability does not promise that every client immediately sees a write that completed before its request began.

A system that needs both properties may require **strict serializability**, also called **strong one-copy serializability (strong-1SR)** in the book: transactions behave as if they ran in sequence, and that sequence also respects the externally observed before-and-after order. The book uses single-node databases as examples that are typically linearizable, Spanner and FoundationDB as strict-serializability examples, and describes CockroachDB as providing serializability plus some read-recency guarantees but not strict serializability because coordinating transactions would be costly. These are examples in the edition’s context; check a product’s current contract when choosing a specific system.

Consistency and isolation are not one switch. A weaker isolation level can be combined with linearizability, or a weaker consistency model with serializability; the two choices are largely independent. So “strong consistency” is not precise enough: ask which operations and objects receive which guarantee, and what time order it preserves.

Linearizability is useful when a decision depends on the latest value: claiming a unique username or email, creating a file without a duplicate path, booking the last seat, preventing a negative balance, or avoiding overselling inventory. These decisions need every node to act on the same current value. Leader election and lease grants also need an ordered decision point so two contenders cannot both win. A coordination service such as ZooKeeper or etcd commonly uses consensus to provide linearizable operations; that guarantee decides the service’s own election state. It does not recall a stale request the leader already sent to a database or object store. See [Choosing an owner, renewing a lease, and fencing off stale writers](/en/notes/system-design/ownership-leases-election-and-fencing/) for that boundary.

A **hard uniqueness** rule—for example, one person must claim a username even when two requests arrive at the same time—needs a linearization point for its check-and-write operation. Think of it as `CAS(username, empty, user_id)`: only one claim succeeds; the other must fail. In a distributed system, this is why a relational-style unique constraint normally needs linearizable semantics across the replicas that grant the value. The book distinguishes it from some constraints such as foreign keys or attribute conditions, which can be enforced without linearizability depending on how the data and check are partitioned.

Not every invariant needs strong coordination. For example, if an airline can resolve a duplicate seat booking by moving a passenger to another flight and offering compensation, the product may choose a design with less coordination. Choose a guarantee from the consequence of violating the invariant, not from a vague desire to be “safe.”

## 13. Replication does not always provide linearizability

The useful question is not “does the database replicate?” It is: for the operation in question, which node may decide, does a reader know that the leader is still valid, and what protocol governs failover?

### Single-leader replication and consensus

With **single-leader replication**, sending every read and write through the current leader can produce a linearizable history. But “current” is the difficult part: an old leader may continue serving requests after it has been replaced. If replication is asynchronous and failover selects a follower that lacks a committed write, the data can move backward; that loses durability and violates linearizability. Sharding a database, with a separate leader per shard, does not by itself break linearizability for each object within a shard. Cross-shard transactions are a different problem.

Some **consensus algorithms** can be viewed as single-leader replication with automatic election and failover. The protocol is designed to prevent split brain and make storage safer. Still, using consensus does not prove that every operation is linearizable: if a node permits reads without confirming it is still leader, a read may return stale data just after a new leader is elected. Check the exact read and write path.

### Multi-leader and leaderless replication

**Multi-leader replication** is generally not globally linearizable: multiple regions accept writes concurrently and replicate changes asynchronously. Two writes to the same data can conflict and need later resolution.

With Dynamo-style **leaderless replication**, the quorum condition `w + r > n` only ensures that a read and a write overlap in at least one replica by the count; it does not automatically preserve real-time order. Figure 10-6 uses `n = 3`, `w = 3`, and `r = 2`, with `x = 0` initially. While a write of `x = 1` is traveling to all three replicas, A reads a quorum containing one copy of `1` and one of `0`, then returns `1`. B starts a read after A has returned, but a different quorum still sees two copies of `0` and returns `0`. Even though `w + r > n`, B has read backward after A observed the new value: the history is not linearizable.

Dynamo-style quorums can be made linearizable for reads and writes by requiring read repair to finish synchronously before returning, and by making each writer first read the latest quorum state and choose a timestamp greater than any it observed. This increases latency. The book’s product examples apply to the semantics of the versions and configurations it describes: Riak does not wait for synchronous read repair because of its performance cost; Cassandra does wait on quorum reads, but wall-clock timestamps can still order writes incorrectly because of clock skew. A linearizable **CAS** operation cannot rely only on this method; CAS needs consensus to choose one value. So do not infer linearizability from quorum reads/writes or the quorum formula alone.

## 14. Linearizability costs coordination and availability

If all replicas must agree on the latest value, they have to coordinate. Latency therefore depends on the network path and the quorum required. Within one nearby region that cost may be acceptable; across distant regions, each linearizable read or write may have to wait for a coordinator or leader elsewhere.

Consensus is not always the right tool. If an application does not need every operation to observe a history as strong as one shared copy, it can choose weaker consistency to improve availability or reduce latency. Multi-leader and leaderless replication are common options in that space, but they require accepting stale reads or resolving conflicting writes. Logical clocks help represent causal order a node has observed; they do not by themselves turn a distributed history into a linearizable one. Choose the coordination level according to each operation’s invariant.

### What happens when regions are partitioned

Figure 10-7 places two databases in separate regions connected by a replication link. When the inter-region connection breaks, **multi-leader** replication lets each region continue handling local requests; writes queue up and are exchanged when connectivity returns, but the copies may diverge in the meantime. With **single-leader** replication, all writes and all reads that require linearizability must reach the leader. A client connected only to a follower region that cannot reach the leader cannot write; it can still read locally, but must accept stale, non-linearizable data. If the product requires those operations to remain linearizable, the isolated side has to wait or return an error—under that contract, the application there is temporarily unavailable.

### What CAP says—and what it does not

A network partition is a network fault that may occur, not a choice to turn on or off. When the network is healthy, a system can both answer requests and preserve linearizability. When a partition separates replicas that cannot agree, the system must choose for each request: wait or return an error to preserve linearizability, or answer independently on each side and give up a globally linearizable history.

That is the narrow point of the **CAP theorem**. “Consistency” in this definition means linearizability, and partition is the kind of fault being considered. **CP** is shorthand for preserving that consistency by rejecting or delaying some requests during a partition; **AP** allows independent service on the separated sides but does not promise linearizability. Partition tolerance is not a third factor to choose: if a system has multiple replicas connected by a network, partitions are part of the environment it must consider. A single replica avoids a network between replicas, but also loses availability when that node fails.

That is why “choose two of consistency, availability, and partition tolerance” is misleading. CAP does not say every replica in an AP system always answers in the ordinary meaning of availability; the theorem’s formal availability definition is narrower. It considers only linearizability and partitions, not latency, dead nodes, or weaker consistency models. Some real designs also do not fit neatly into the CP/AP labels under those definitions. Brewer stated the CAP theorem in 2000, although distributed-database designers had known the trade-off since the 1970s. The idea helped broaden designs from shared-storage systems to shared-nothing systems, then influenced the NoSQL wave of the mid-2000s. The book also cites a Google study in which partitions accounted for less than 8% of incidents in the cited dataset; that is a result from one study, not a general rate for every system. CAP has historical value, but its scope is too narrow to serve as a complete system-design chart. **PACELC** adds another view: if there is a partition (P), choose between availability (A) and consistency (C); else (E), there may still be a latency (L) versus consistency (C) trade-off. Those labels still do not replace defining each operation’s contract.

### A performance trade-off is not the same as fault tolerance

Linearizability and availability can be part of the same trade-off when a network is partitioned. But giving up linearizability is not always about tolerating faults better. A multi-core computer may also fail to make a recent write visible immediately to another core if the program does not use a memory barrier/fence: each core has caches and a store buffer, while updates reach main memory asynchronously. That is a performance and memory-ordering choice inside one computer, not partition tolerance; using CAP to explain a CPU memory model confuses two different problems.

When designing a database, state which invariant must hold, which reads may be stale, and which side may continue during a partition. A catalog may use old data to answer; inventory reservations, unique usernames, or account balances may need to wait for a coordinator or reject the request. One service can choose different behavior for different operations because stale data has different consequences.

## 15. Unique IDs, logical clocks, and consensus answer different questions

Every record needs a key that other records can reference. But “ID” only names a record; it does not say what that value tells us about when the record was created. Four requirements are often conflated: uniqueness, rough proximity to calendar time, causal order, and order in a linearizable history. Choosing an ID generator should start with the guarantee the application actually needs.

### A unique ID does not always have useful order

In a single-node database, an autoincrement counter is simple. Each assignment is like a `fetch-and-add` operation: the counter is incremented atomically and its value is returned. Because every call passes through one serialization point, non-overlapping operations are ordered consistently; if request A completes before B starts, B receives a larger ID. Two concurrent requests may be ordered either way, as long as the database chooses a valid linearization point.

That order can be useful beyond creating keys. A chat application, for example, can display messages by increasing ID: Aaliyah’s question receives an ID before Bryce’s reply. Two messages posted concurrently may receive IDs in either order. Linearizability does not guess who pressed Send first; it makes the result match the order accepted by the ID generator.

An in-memory counter must be made durable. If a node restarts from an old value, it can assign an ID that already exists. Persisting and replicating the state for every request adds cost; keeping only one node creates a single point of failure, adds regional latency for distant clients, and may become a bottleneck at high write rates. A 32-bit counter also runs out sooner than a 64-bit one; choosing a wider value does not remove the need to manage state after a crash.

Distributed schemes reduce some coordination costs, but weaken ordering in return:

- **Shard-specific ID spaces:** each node uses a separate range, shard bits, or even/odd numbers. Non-overlapping ranges avoid collisions within the configured space and allow local allocation. But ID 16 on one shard may have been created after ID 17 on another; comparing IDs does not tell us which event happened first.
- **Preallocated blocks:** a central generator reserves ranges, such as 1–1,000 for A and 1,001–2,000 for B; each node assigns IDs locally until its block runs low. A node can assign 1,001 before another assigns 17, so global creation order is lost. A crash or failover may also leave gaps; gaps are usually safer than reusing IDs.
- **Random UUIDs:** UUID v4 values can be generated locally without contacting another node and use 128 bits. The chance of two nodes choosing the same value is vanishingly small, but not zero; the values also sort almost randomly and do not reveal which is newer.
- **Timestamp plus node-distinguishing data:** put time in the high bits and add a shard, per-shard sequence, or random suffix. UUID v7, Snowflake, and ULID are examples in this family. They usually sort roughly by physical time, but fast or slow clocks, backward adjustments, and clock jumps can make the ID order differ from event order. NTP brings clocks closer; it does not turn many machines into one exact shared clock.

So “sortable ID” does not mean “proof of causal order” or “linearizable ID.” A format’s name does not guarantee this either: examine how it handles clock rollback, multiple nodes, shards, and the point at which an ID is assigned.

### A logical clock records observed order, not calendar time

A physical clock measures time; a logical clock is an algorithm that counts events. A logical timestamp does not answer “what time is it?” but helps compare which events are known to have happened first. A useful logical clock typically needs compact, unique timestamps that can be compared in a total order and remain consistent with causality (*happens-before*).

A Lamport clock represents a timestamp as `(counter, nodeID)`. A node increments its counter when it creates an event. On receiving another node’s timestamp, it sets its local counter to at least `max(local, received) + 1`; the node ID breaks ties when the counters match. Comparing the pairs lexicographically creates a total order. Most importantly, if A happens before B because B receives a message created after A, A’s timestamp is smaller than B’s.

The converse does not hold: a smaller timestamp for A does not prove that A caused B. Two nodes may create independent events at the same time without exchanging information; the Lamport clock still orders them by counter and then uses the node ID to break the tie. In the chat example, Aaliyah’s question and Caleb’s greeting are concurrent; Bryce’s reply comes after receiving the question, so it must be ordered after it. A Lamport clock preserves that causal constraint, but it cannot identify every concurrent pair.

A **hybrid logical clock (HLC)** combines a value close to physical time with a logical counter. When a node sees a larger timestamp from another node, it advances its local value; every new timestamp also increments so the clock does not move backward when NTP adjusts the machine clock. Its physical component keeps it closer to calendar time than a Lamport clock and can be used for MVCC transaction IDs so snapshots respect causal order. An HLC still depends on reasonably synchronized physical clocks; it is not an absolute measurement of real time. CockroachDB is one example that uses HLCs.

If the system needs to tell whether two records may have been created concurrently, a **vector clock** carries more information. Each timestamp stores a counter for each node. When comparing two vectors, if neither is less than or equal to the other in every component, the recorded causal order does not place one event before the other: they may be concurrent. The cost is metadata that can grow with the number of nodes. Lamport/HLC timestamps provide a smaller total order but can arbitrarily order concurrent events; vector clocks preserve evidence of concurrency at a higher cost.

### Linearizable IDs preserve order across places that have not communicated

Lamport and hybrid clocks can use only information a node has observed. They do not ensure that B’s ID is larger than A’s merely because request A completed before request B began if the nodes have not exchanged clock state. A linearizable ID generator provides the stronger property: it places every ID assignment in one shared history, even when the parties do not send messages to each other.

Consider two databases: one stores account privacy settings, and the other stores photos. A user changes an account from public to private on a laptop, then uploads a photo from a phone. The photos database does not read the account state and has not received the new timestamp; its local clock is still at 11, so it assigns the photo ID 12 while the privacy update in the accounts database has ID 15. A snapshot at ID 13 sees the photo (12) but not the privacy update (15), so it still considers the account public and may show the photo to a stranger. Reading account status before the write could reduce the race on one code path, but the application must get that check right everywhere; tracking timestamps on one device does not help another if context is not propagated. A shared linearizable ID forces the later photo upload to receive an ID greater than the privacy update.

### A linearizable ID generator must protect both state and progress

The direct approach is one node assigning IDs with an atomic counter, persisting its value, and safely replicating it with single-leader replication. It is not enough to increment a value in RAM and hope replicas catch up: a crash and failover must not move the counter backward. To avoid a disk write and replication for every ID, the node can persist and replicate a record reserving a whole block, then hand out that block’s IDs in order. If the node stops partway through the block, some IDs may be skipped; they must not be reused.

This generator is difficult to shard or place independently in several regions while preserving linearizable order: every request must pass through the same authority, so a distant client pays inter-region latency. In return, the operation is simple; one node can handle high request throughput if it only needs to increment a counter and return a value that has been recorded safely.

Another approach uses a clock with an **uncertainty interval**. Instead of returning a timestamp that pretends to be exact, the clock service returns a range `[earliest, latest]` that contains the real time under the system’s assumptions. It waits until the timestamp’s uncertainty interval has elapsed before returning it. A later request that starts after an earlier request completes can then receive a larger value without asking a remote ID node for every request. This requires tightly operated clock hardware, software, and an error model; if the uncertainty bound is wrong, the guarantee disappears. Spanner uses a timestamp oracle based on this kind of clock.

A logical timestamp or larger ID is still not enough to grant a fault-tolerant lock or enforce global username uniqueness. If multiple nodes request a lock, choosing the smallest timestamp requires each node to know the lowest timestamp every other node may have generated. When one node is unreachable because of a crash or partition, the system cannot know whether it produced a smaller timestamp; waiting for certainty may stop the whole group. To let nodes make one shared decision despite crashes, we need consensus. This is why IDs, causal order, and agreement must be designed as separate guarantees.

| Need | Suitable mechanism | Guarantee to check explicitly |
| --- | --- | --- |
| Create local keys without contacting another node | UUIDs or shard-specific ID spaces | Collisions are improbable or avoided within the configured space; there is no global event order. |
| Sort roughly by calendar time | Timestamp IDs or HLCs | Clock skew and adjustments can change the order; a timestamp does not prove causality. |
| Preserve A-happens-before-B | Lamport clocks or HLCs | A precedes B when that relationship has been communicated; the reverse implication does not prove causality. |
| Identify concurrent events | Vector clocks | Metadata grows with nodes, and comparison gives a partial order. |
| Grant a fault-tolerant lock or shared value | Consensus; external resources also need fencing | When a quorum is unavailable, the system may preserve safety by stopping progress. |

## 16. Consensus turns a local decision into a shared decision

Consensus is not just nodes “talking until they agree.” It is a mechanism that lets multiple nodes commit to one proposed value even when messages may be delayed or lost and nodes may crash, restart, or become temporarily disconnected.

### One problem behind many situations

A database can be linearizable when every operation passes through one leader. If the leader fails, the system must choose a new one without allowing two nodes to believe they can write. A linearizable ID generator is also simple on one node but needs a safe way to continue after a crash. CAS can choose who acquires a lock or username; a reservation system may need to decide who gets the last seat. Each case looks different, but the common question is: when several nodes propose, which value does the whole system consider decided?

Well-known consensus algorithms include Viewstamped Replication, Paxos, Raft, and Zab. They share ideas but are not the same algorithm. Most practical systems in this scope use a **non-Byzantine** model: a node may be slow, crash, restart, or become disconnected, and messages may be delayed or lost; nodes that continue operating are assumed to follow the protocol rather than lie or send contradictory messages deliberately. Byzantine fault tolerance handles nodes that violate the protocol this way. Many BFT algorithms assume fewer than one-third of nodes are Byzantine; this is a separate class of problem and is not something ordinary Raft/Paxos automatically provides.

### Four properties separate safety from progress

A consensus execution is commonly described by four properties:

- **Uniform agreement:** no two nodes decide different values.
- **Integrity:** once a node decides a value, it does not change to another value.
- **Validity:** the decided value must have been proposed by a node. Without this rule, an algorithm could always decide a fixed value such as `null` without considering any proposal.
- **Termination:** every node that does not crash eventually decides a value.

Agreement, integrity, and validity are **safety**: the system must not make a wrong or conflicting decision. Termination is **liveness**: it must eventually make progress. If the system needs to decide multiple values, it can run a separate consensus instance for each slot; for example, each seat in a theater is an independent decision.

### FLP limits what we can promise about termination

If fault tolerance is not required, one “dictator” node can make every decision; when that node fails, the system cannot decide anything. The difficulty appears when we want other nodes to continue after a crash while still keeping one shared result.

The FLP result says that in a purely asynchronous model, a deterministic algorithm cannot guarantee that it will **always terminate** if a node may crash. In an asynchronous model, the algorithm cannot tell whether a message was lost or is merely delayed indefinitely. This does not say consensus can never happen, and it does not say practical systems cannot use consensus. It says termination cannot be guaranteed in every execution the model permits.

Practical systems add assumptions that eventually allow progress: they use timeouts to suspect slow nodes, rely on partial synchrony when the network becomes stable again, or use randomness to break unfavorable schedules. A timeout may suspect incorrectly; the algorithm must still preserve safety and retry. During instability, consensus may be slow or unable to decide a new value.

In a crash-fault model with fixed membership, termination usually requires a functioning, communicating majority: a three-node cluster needs two nodes, and a five-node cluster needs three. Any two majorities in the same configuration intersect; that overlap is an intuition for why a new decision cannot ignore every node that held state from an earlier decision. Intersection alone is not enough: the protocol must also preserve and propagate accepted state correctly. After losing a majority, a system can preserve safety by refusing new decisions, but liveness stops. This is deliberate: it does not guess a result merely to keep serving requests.

## 17. CAS, shared logs, fetch-and-add, and commit are related but have different limits

The problems below look different, but they can all be reduced to one question: how can nodes turn their separate proposals into one value or order, even when some nodes fail?

### Choose one value: CAS

Compare-and-set (**CAS**) checks whether a current value equals an expected value; if so, it replaces that value atomically. Suppose a register starts at `null`. Each node that wants a lock tries CAS from `null` to its own name. The first successful CAS decides the winner; the remaining nodes see that the value changed and cannot all acquire the same right from the original state.

A fault-tolerant, linearizable CAS is equivalent to consensus for one value. Conversely, consensus can implement CAS: nodes propose new values for the same check, consensus decides one value, and each node updates the register from the outcome. CAS calls with different expected values must be treated as separate decisions. This is why consensus is useful for elections, locks, leases, and uniqueness: each needs to choose one winning proposal.

### Write one shared order: a shared log

A log is a sequence of entries that can only be appended at the end. In a **shared log**, multiple nodes can request entries, but every node eventually reads the same entries in the same order. This is the practical form of total-order broadcast, also called atomic broadcast or total-order multicast: send a value through the protocol, and once the protocol delivers it, the value becomes the next entry in the common order.

A shared log needs these guarantees:

- **Eventual append:** if a node requests a value and does not crash, that value eventually appears in the log when the protocol’s progress assumptions hold, typically when a quorum is available and communication becomes stable again.
- **Reliable delivery:** if one node has read an entry, every node that does not crash eventually reads it too.
- **Append-only:** existing entries are not changed; new entries are appended at the end. A node that rereads after a restart sees the same order.
- **Agreement:** if two nodes have read entry `e`, the log prefix before `e` is identical for both.
- **Validity:** a value in an entry must have been requested by a node.

Consensus can build a log by deciding each position: run one instance for each slot; nodes propose values for undecided slots; after a slot and all earlier slots have been decided, every node appends that entry to the end of the log. If a node’s proposal is not chosen in that slot, it can propose again in a later slot. Conversely, with total-order broadcast, the first value delivered to every node can serve as the consensus decision.

Database replication is a direct application. Each entry is a write command; if every replica applies the same commands in the same order using deterministic logic, they reach the same state. This is **state machine replication**. Event sourcing and stream processing can also use a shared log as their input history. If each entry is a deterministic transaction executed as a stored procedure on every replica in the same order, that order creates a serializable execution schedule. A single leader can make log writes simple, but without failover a leader crash stops delivery of new entries and violates liveness.

A sharded database may keep one log per shard. This lets each shard make progress independently, but separate logs do not automatically create a globally consistent snapshot; foreign-key references or serializable transactions across shards need additional coordination. Serializable transactions can be implemented with stored procedures executed on multiple nodes in the same order, but per-shard consensus does not remove the cost of coordinating across shards.

### Fetch-and-add is enough for only two contenders

**Fetch-and-add** atomically increments a counter and returns its old value; calls therefore receive different numbers. If CAS is available, fetch-and-add can be simulated by reading the counter, using CAS to replace the observed value with that value plus one, and retrying when CAS fails. If consensus is available, it can build CAS and then fetch-and-add.

The reverse direction is weaker. If several nodes call fetch-and-add on a counter that starts at `0`, one node gets `0` and the others get larger numbers. The node that got `0` may consider itself the winner, but if it crashes before telling the others, they do not know what value was decided. They cannot safely choose the next node instead: the first node may only be slow and may still have the right to announce its decision. Fetch-and-add therefore has a **consensus number of 2**: it can solve the problem for two proposers under the appropriate model, but it cannot solve consensus for any number of proposers. CAS and shared logs can solve it for an arbitrary number of nodes under their quorum assumptions.

### Atomic commit has its own validity condition

**Atomic commitment** requires several databases or shards to either commit or abort one distributed transaction together. Consensus can decide any value that was proposed; atomic commit must follow the participants’ votes: commit is valid only if every participant votes to commit. A single abort vote, or an inability to confirm all votes before the deadline, means the decision must be abort.

An atomic-commit protocol needs **uniform agreement** (no participant commits while another aborts), **integrity** (a committed decision does not change to abort, or vice versa), **validity** (commit only if every participant agrees), **nontriviality** (if everyone agrees and communication succeeds, the protocol does not abort forever), and **termination** (each participant that remains active eventually learns commit or abort). Three of these decision properties resemble consensus; validity and nontriviality express the transaction’s additional business constraint.

Two-phase commit (**2PC**) collects votes through a coordinator and then broadcasts the decision, but the coordinator can leave the protocol stuck at an unfortunate time. Fault-tolerant atomic commitment can be built on consensus. If any participant votes `abort`, every proposal must be `abort`. If everyone voted `commit` but some votes are delayed, nodes may propose different values; consensus chooses one shared result. A transaction can commit only when every participant voted yes, while abort remains safe when the protocol cannot confirm enough votes. In the other direction, each node can try a quorum transaction that CASes a register to its proposed value: a successful CAS votes commit, and a failed one votes abort; commit decides the value, while abort permits a retry. Under the reductions described in the book, fault-tolerant atomic commitment and consensus are equivalent problem formulations. A real transaction must still preserve the validity rule that it can commit only if every participant agrees.

| Formulation | Shared decision it creates | Limit to remember |
| --- | --- | --- |
| Single-value consensus / CAS | Selects one winning value | It needs a fault-tolerant, linearizable CAS to serve as a consensus primitive. |
| Shared log / total-order broadcast | Selects an order for many values | Every replica must read the same prefix in the same order, and applied entries must be deterministic. |
| Fetch-and-add | Assigns increasing numbers to proposers | Its consensus number is 2; a crash of the process that got the first number can leave the others stuck. |
| Atomic commit | Chooses commit or abort for a distributed transaction | Commit is valid only if every participant voted to commit. |

## 18. Leader election and coordination services must protect both the log and the resource

### Epochs and two votes protect a shared log

Raft calls its epoch a **term**, Paxos uses a **ballot**, and Viewstamped Replication uses a **view**. Each epoch has at most one valid leader. When a timeout makes a node suspect the old leader, it may start an election in a higher epoch. A node that learns a higher epoch must stop accepting the old authority; this prevents two leaders from being considered current by a quorum in different epochs.

Election alone is not enough for a leader to append to the log. There are commonly two quorum votes: the first chooses the leader, and the second confirms the entry the leader wants to append. The two quorums must overlap; at least one node therefore participates in both the election and the write decision and can carry knowledge of the current epoch into the next vote. This differs from 2PC: any node may start an election and a responding quorum is enough; 2PC has a coordinator and needs a yes vote from every participant before commit.

A new leader must also carry enough state to avoid dropping confirmed entries. Raft checks that a candidate’s log is sufficiently up to date according to the protocol; Paxos recovers accepted values according to its ballot and quorum rules. A candidate’s local log alone does not show which entries are committed. A newly proposed entry that has not reached a quorum may still be unresolved; the algorithm defines how the next leader handles it. Preserving an append-only log therefore depends on voting, durable state, and recovery rules together.

A timeout only triggers an election; it does not prove that the old leader is dead. If the old leader returns with a lower epoch, the protocol rejects its stale proposals inside the replicated log. But a request it already sent to object storage or another service may still arrive later. A resource outside the log must check a fencing token or conditional version itself. A read that needs linearizability must also confirm that the leader is sufficiently current, often through a quorum or an authority check supported by the protocol.

Raft, Viewstamped Replication, and Zab provide shared logs directly; Paxos describes single-value consensus, while Multi-Paxos uses successive ballots to build a log. The algorithms handle uncommitted entries, membership changes, and log recovery differently. Membership changes must also follow a reconfiguration protocol; nodes cannot be added or removed arbitrarily while relying on the old quorum calculation. If a system relaxes the requirement that a new leader have a sufficiently current log to fail over faster, such as the unclean leader election example the book gives for Kafka, it may serve sooner but risks losing confirmed entries. “Using Raft/Paxos” by itself does not prove every write, read, and recovery path is safe.

### Consensus trades progress for coordination costs

Consensus is single-leader replication with automatic failover and rules for retaining committed data, if the protocol and its use are both correct. A three-node crash-fault cluster commonly tolerates one unavailable node; five nodes commonly tolerate two. Adding nodes does not automatically increase throughput: every write needs quorum communication, and a slow replica may be on the decision path. During a partition, only the majority side can progress; the minority must wait or reject operations.

A timeout that is too long makes failover slow; one that is too short triggers unnecessary elections when the network is merely slow. An unreliable link can make leadership bounce repeatedly and consume time in elections. Pre-vote in some protocols reduces unnecessary elections; leaderless variants such as EPaxos choose a different coordination pattern with their own trade-offs. Long distances between regions make the round trip to a quorum a visible cost of strong consistency. Choose the node count, placement, and failover policy according to the failures to tolerate and the response time to preserve.

### Coordination services provide small shared primitives

ZooKeeper, etcd, and Consul are examples of coordination services. They hold small amounts of metadata, often in memory for fast reads but persisted and replicated through consensus. They are not designed to store thousands of business events per second or replace a general-purpose database. With thousands of shards or workers, a small coordination group—often three or five nodes—can grant ownership and distribute metadata; consensus need not run across every worker.

These primitives combine several features:

- **Locks and leases:** an atomic operation such as CAS lets one of several clients acquire authority. A lease releases that authority if it is not renewed, but a timeout does not prove the client stopped.
- **Fencing:** a monotonically increasing generation, such as `zxid` or `cversion` in ZooKeeper or a revision in etcd, attaches each grant to its ownership period so a resource can reject stale requests. The affected resource must check it.
- **Sessions and failure detection:** clients send periodic heartbeats. If none arrive before the timeout, the service treats the session as expired and may remove an ephemeral node or lease. This is a suspicion used to permit takeover, not proof that the process died.
- **Change notifications:** watches notify clients when a key, membership, or configuration changes so they need not poll continuously. Failure detection and notifications do not themselves require consensus; they complement atomic and fencing primitives that do.

### Use coordination for configuration, work assignment, and service discovery

Configuration can be stored as key-value data that a process loads at startup and watches for changes; it can then apply the new setting or restart according to its policy. Configuration management does not necessarily need consensus. If the system has no coordination service already, polling a file or URL may be simpler and introduce fewer dependencies.

When a system must choose a primary, assign work to workers, assign shards, or move shards after nodes join or leave, atomic operations, ephemeral membership, and notifications can coordinate the change. Tools such as Curator build recipes on ZooKeeper to avoid reimplementing protocol steps, but a higher-level library does not remove the need to check semantics, timeouts, and fencing at the effect target.

Service discovery often prioritizes fresh-enough endpoints and availability over a linearizable read for every request. Clients can cache the registry, try another endpoint after a failure, update their cache, and refresh it on a TTL; DNS also uses multiple cache layers. An observer that receives the log but does not vote may increase read throughput and remain available during a partition, at the cost of stale data. Use an observer or cache only when the application accepts that freshness; metadata that determines write authority needs a stronger read path.

## 19. Follow one pause from suspicion to a safe write

Suppose inventory has exactly one item left. A holds a lease and token 33. A checks the lease, then pauses. The system receives no heartbeat and, after a timeout, gives B token 34. B writes that the item is reserved for customer C. When A resumes, it submits a reservation command with token 33.

If storage trusts that “A used to be leader,” both orders may succeed. If storage compares the token with the largest one it has already seen, it rejects command 33. Now change one condition: storage does not store a token and merely checks the lease expiration using its local clock. Clock skew, a process pause, and a delayed request can still let A pass an invalid check; a lease by itself is not enough.

A timeout lets nodes begin taking over, but does not prove A is dead. Consensus helps nodes agree on an epoch or leader within its protocol. Fencing makes the write target reject an old action. These three mechanisms answer three different questions: “Should we suspect a failure?”, “Who has authority in this epoch?”, and “Should storage accept this particular request?”

## 20. Check your understanding: infer what the system can promise

**1. Payment receives a capture request but the client times out. Can we conclude that it failed?**  
No. The request may not have arrived, may still be processing, may have committed with its response lost, or may have stopped before commit. The client needs a queryable status or an idempotent retry.

**2. Two machines record event timestamps 12:00:00.010 and 12:00:00.008. Can we conclude that the second event happened first?**  
No. The clocks may be skewed; resolution does not guarantee accuracy, and a wall-clock timestamp does not prove causality.

**3. Does an expired lease prove that the old node has stopped?**  
No. The node may have paused and resumed. The resource needs to check a fencing token or enforce an equivalent protection.

**4. One request starts before another request but returns later. Does linearizability dictate which request is processed first?**  
Not necessarily. If the operations overlap, they can be arranged in either valid order within their start-to-end interval; non-overlapping operations must respect the observed order.

**5. Is a serializable transaction automatically linearizable?**  
No. Serializability orders transactions in an equivalent execution; linearizability also preserves the real-time relationship between a completed operation and a later-starting one.

**6. Are quorum reads and writes always linearizable if w + r > n?**  
No. The result also depends on the protocol, read repair, timestamp order, leader, and concurrent operations. The quorum equation does not prove every history is valid.

**7. Two regions lose connectivity, but both still accept writes. Can the system also preserve one globally linearizable order?**  
It cannot let both sides independently accept writes while claiming they observe one unique order. The design must block or reject requests on one side, or allow conflicts under a weaker guarantee.

**8. Does Lamport timestamp 21 always prove that an event happened after timestamp 20?**  
It establishes an algorithm-generated total order that respects happens-before. If two events never communicated, their order may be an arbitrary tie-break; it is not physical time and does not prove causality.

**9. What should happen if a consensus system loses its majority?**  
It may stop making progress to preserve agreement and integrity. It must not let each minority decide independently and still claim safety.

**10. Does using Raft guarantee that every read returns the latest value?**  
Not necessarily. The read path must verify the leader or quorum as required by the guarantee; a local follower read may be stale.

**11. Why are 2PC and consensus different protocols even though both use votes?**  
2PC requires every participant to vote commit before committing and can block on coordinator failure. Consensus decides through a quorum under its own fault model and agreement, integrity, validity, and termination properties.

**12. Change one condition in the inventory example: storage does not check the token, but A checks its lease immediately before sending the write. What can still go wrong?**  
A can pause immediately after its check, the lease can expire, B can receive a new token and write first, and A’s old request can be delayed in the network. Checking before sending does not protect the point of effect. Storage must reject old tokens or the protocol must provide an equally strong guarantee.

**13. Does an API with p99 below 100 ms mean every request is guaranteed to finish within 100 ms?**  
No. p99 describes an observed distribution; 1% of requests are slower, and there is no hard upper bound. Hard real-time requires known bounds across the whole execution path.

**14. Three of five nodes can communicate. Does the quorum prove that the other two have died?**  
No. Three votes form a strict majority in a fixed membership and can grant protocol authority; the other two may still be alive but isolated and must stop actions that require a majority.

**15. The lock service has issued token 34. Does every resource automatically know that token 33 is invalid?**  
No. Each resource must atomically observe and install the newer token, or participate in an equivalent handoff protocol. Tokens do not propagate across services and cannot retract requests already in flight.

**16. Does putting a fencing token in an LWW timestamp resolve every conflict?**  
No. It helps a version from a newer generation outrank an old-token version under LWW, if all write paths and replicas follow that rule. LWW can still discard two valid concurrent updates.

**17. Does every backend service need Byzantine fault tolerance because a web client can send a malicious request?**  
No. Treat client input as untrusted and protect it with authentication, authorization, validation, sanitization, resource limits, and secure connections. BFT describes assumptions about protocol participants; it is not another name for validating untrusted input.

**18. Can four replicas running the same binary use BFT to survive the same bug in that binary?**  
No. A correlated bug can make many or all replicas fail alike and exceed the algorithm’s fault bound. Independent implementations, review, testing, and security still matter.

**19. A quorum relies on durable state. What if a node restarts but forgets a vote it had stored?**  
The crash-recovery assumption has been violated; participants may now rely on incompatible histories. The protocol needs the required persistence or a way to detect, isolate, and recover the node that lost state.

**20. A model checker explores every state within a bounded model. Does that prove the production program correct?**  
No. The result applies only to the model and bounds that were checked; the model may omit a case or differ from the real binary.

**21. Do Jepsen and deterministic simulation testing do the same thing?**  
No. Fault injection such as Jepsen applies failures to a running system, usually at a coarser granularity. DST controls individual network/clock/I/O schedules to explore and replay an exact execution, but requires control of more sources of nondeterminism.

**22. Why can deterministic simulation run faster than wall-clock time?**  
A simulator can advance a clock past a deadline or timeout and change message order without waiting for the equivalent real delay. One run can therefore explore more schedules in the same amount of time.

**23. If we use a model checker, do we still need to test production code?**  
Yes. A model checker checks a specification; the code may implement it incorrectly or encounter behavior outside the model. Fault injection and DST exercise the implementation under different conditions.

**24. How do application-, runtime-, and machine-level DST differ?**  
They control nondeterminism at different boundaries: application primitives/event loops, the async runtime, or the entire system-call/clock/network layer through a hypervisor. Lower-level control can cover more behavior but is usually harder to design and deploy.

**25. Does a deterministic simulator guarantee every run is fully deterministic?**  
No, not if sources outside the simulator remain, such as hash-map iteration or allocation failure. Those remaining sources must be identified and controlled.

## Read next

- [Data ownership and shared databases](/en/notes/system-design/service-data-ownership-and-shared-databases/) — distinguish authority over data from a read copy.
- [Sagas, compensation, and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) — handle workflows that cross local transactions.

## References

- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd edition, Chapter 9, “The Trouble with Distributed Systems,” physical PDF pp.369–424.
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd edition, Chapter 10, “Consistency and Consensus,” physical PDF pp.425–474.
- Sam Newman, *Building Microservices*, Chapter 11, “CAP Theorem,” physical PDF pp.252–256: a partition between data centers, trade-offs by operation, and why AP/CP labels do not describe an entire system; Figure 11-8 uses inventory across two data centers to illustrate a partition, while p254 explains coordination and lock costs.

This note focuses on uncertainty from networks, clocks, and process pauses; linearizability, fault models, safety/liveness, logical clocks, and consensus. Raft/Paxos and replication algorithms are explained at a conceptual level; this is not a replacement for a specific implementation’s specification or verification.
