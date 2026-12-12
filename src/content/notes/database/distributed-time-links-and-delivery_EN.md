---
title: "Time, Network Links, and Message Delivery Semantics"
category: "Database"
description: "Trace a request from client to database to understand latency, timeouts, ACKs, retries, and delivery guarantees."
updated: 2026-10-27
translationKey: "database/distributed-time-links-and-delivery"
---

A call to a database on another machine is no longer one continuous step. The request must be encoded, sent across a network, wait in a queue, be processed by the database, and may need to be written to a log or acknowledged by a replica. The response then travels back to the client. If the client times out, that alone cannot tell it whether the request never arrived, the database is still processing it, the transaction committed but the response was lost, or the database stopped.

So when we say “received,” “processed,” or “committed,” ask precisely: which layer confirmed it, what state did it confirm, and where has that state become durable?

## A database call has several stages

A sequential request's latency can be approximated as:

```text
client serialization
+ outbound network
+ queue wait
+ server/database processing
+ storage or replica wait (if any)
+ return network
+ response decoding
```

This is a reasoning aid, not an exact formula for every system: some steps may overlap or be hidden behind others. If a request is sent in parallel to several nodes and the result is returned only after every response is needed, completion is often governed by the slowest branch. That is not true when a system can ignore a branch or return a partial result; the API must then state what may be missing.

Network delay is only one cause. A server may receive a request but not process it yet because earlier requests occupy workers or CPU. A queue adds waiting time; if a slow response triggers retries, those retries add load and may lengthen the queue further. A timeout ends the client's wait. It does not cancel a transaction already running on the server. A cancellation request may also arrive too late if the database has started or completed commit.

A queue helps absorb a **short burst**. Suppose a database handles 100 requests per second while clients send 150 per second for two seconds. With no initial backlog, the queue grows by about `(150 − 100) × 2 = 100` requests. When arrivals fall to 80 per second, the backlog can shrink by about 20 requests per second. If arrivals stay above the service rate, the queue keeps growing; raising its limit delays when it fills but does not raise database capacity.

Five hundred jobs waiting in front of a consumer that handles 100 jobs per second can add about five seconds of queue wait, assuming roughly FIFO service, similar job durations, and no other load joining the queue. Real queues vary with job size and concurrency. Measure both queue wait and service time, set limits against a latency objective, then use backpressure, bounded concurrency, controlled rejection, or load shedding when no more work can be accepted. Retries need backoff, jitter, and a limit; synchronized retries can amplify an incident. If the client's deadline has expired, continuing useless work can also occupy capacity needed by new requests.

A remote call also differs from a function in the same process: it adds serialization, authentication, version compatibility, queueing, link failures, and uncertainty about the result. An API should expose deadlines, retryability, request IDs, and suitable observability. It should not make a remote call feel as if it always succeeds immediately like a local function.

## A timeout is a decision threshold, not proof that the server died

In an asynchronous network, there is no trustworthy upper bound on message delivery or request processing time. A client cannot reliably distinguish a dead database from a live but slow one, or from a response lost on its way back. A timeout chooses when to stop waiting; it does not directly measure the server's state.

Short timeouts detect problems quickly but can falsely suspect a live node during a temporary slowdown. Long timeouts reduce false suspicions but delay detection. Measure latency distributions over a long enough period and across multiple nodes; where appropriate, adapt timeouts to observed latency and jitter. Even then, a timeout remains a judgment within an operating model, not mathematical proof that a node is dead.

A failure may be in the client, one direction of the network, a switch/router, a queue, the database process, storage, or the response path. A partition may also be asymmetric: A can send to B while B cannot send back to A. The two sides can observe different failures; real incidents have included delays lasting more than a minute even though the system had not failed completely. Network tests should therefore include more than two states, “up” and “down”: try very long delays, packet loss, and one-way faults. If an application issues the same operation again while the old result is unknown, it can create duplicates or conflicts; timeout and retry behavior therefore belong in the operation's semantics.

## Clocks measure time, but do not create a shared order

Each machine has its own clock. Clock drift, wall-clock adjustments, and message delay mean that timestamps from two machines do not by themselves prove causal order. If A records `10:00:00.100` and B records `10:00:00.090`, we cannot conclude B's event happened first if clock error may exceed 10 ms.

Use a monotonic clock within one process to measure durations or timeouts because wall clocks can move forward or backward. Wall-clock timestamps remain useful for logs, schedules, and TTLs, but comparisons across machines must account for clock uncertainty. If correctness depends on update order, use an appropriate protocol with epochs/terms, sequence numbers, log order, or logical ordering; do not treat machine timestamps as an absolute order.

## What does an ACK confirm, and at which layer?

An ACK only has a useful meaning when we name the layer that sent it and the state that layer confirms.

| Signal received | What it confirms | What it does not prove |
| --- | --- | --- |
| TCP ACK | The receiving TCP endpoint accepted bytes in the stream according to that connection's sequence numbers. | The application read the request, the database ran the command, or the transaction committed. |
| Database protocol response | The server reached the success point defined by that protocol. | The precise durability level if the commit policy can respond before WAL is durable or before a replica confirms. |
| Replica ACK | The replica reached the milestone defined by configuration, such as receipt, write, durable flush, or WAL application. | Every replica has the data or every kind of crash cannot lose it. |

**PostgreSQL 18 example:** with asynchronous commit (`synchronous_commit = off`), the server can report success after a transaction is logically complete but before that transaction's WAL has been flushed to storage. If the server crashes in that window, some recently acknowledged transactions may be lost, while the database still recovers to a consistent state. With synchronous commit, the server waits for the WAL level set by configuration—and, if synchronous standbys are configured, values such as `on` and `remote_apply` wait for different replica milestones. So “database returned COMMIT OK” answers the question only if we know the durability policy in effect. See [PostgreSQL 18: Asynchronous Commit](https://www.postgresql.org/docs/18/wal-async-commit.html) and [the synchronous_commit modes](https://www.postgresql.org/docs/18/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT).

TCP can retransmit missing bytes and reassemble out-of-order bytes within a connection. A TCP ACK belongs to the transport layer: it does not wait for the application to perform the operation or the database to commit. If a connection breaks and the client retries the SQL command on a new connection, the old TCP sequence numbers do not prevent the database operation from running again. [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html) describes TCP's interface with the application and TCP's responsibility for accepting data for delivery to that layer; this is a different guarantee from database commit.

## Retries can repeat an operation; keep the result under a stable ID

Suppose a client sends `INCR counter` with request ID `R42`. The database updates the counter and commits, but the response disappears. After a timeout, the client cannot know whether the transaction committed. If it sends a new request without an ID that identifies the earlier attempt, the counter may increase twice. If it never retries, the operation may be lost when the first request did not reach the server.

```mermaid
sequenceDiagram
    participant C as Client
    participant D as Database server
    participant W as WAL/storage
    C->>D: R42: increment counter
    D->>W: write commit record
    alt Durability policy waits
        W-->>D: WAL flushed according to policy
    else Asynchronous commit
        Note right of D: Server may respond before WAL flush
    end
    D--xC: COMMIT success (response is lost)
    Note over C: Timeout does not reveal whether commit happened
    C->>D: Retry with the same request ID R42
    D->>D: Look up the stored result for R42
    D-->>C: Return the saved result; do not increment again
```

To retry safely within one database boundary, the client sends the same `request_id` on every attempt. The server writes the ID, result, and business change in the **same transaction**. If the ID was already processed, the server returns the saved result without running the change again. If the ID and effect are written separately, a crash between the writes can still create a duplicate or lose the result.

| Approach | What does the client do when no response arrives? | What can happen? |
| --- | --- | --- |
| At-most-once attempt | Do not send again after the chosen attempt. | It avoids deliberately issuing a duplicate, but the operation may never arrive; if the response is lost, the client still does not know whether it ran. |
| At-least-once delivery attempt | Retry until an application-level ACK arrives, assuming the link and server eventually recover. | The request may arrive or be processed more than once; the effect needs idempotency or deduplication. |
| Effectively-once effect within one database boundary | Use a stable ID, atomically store ID+result+effect, and retain the dedup record throughout the retry window. | Retries of the same ID can produce one logical effect within that boundary and retention period; this is not “the network sent it once.” |

Do not say “exactly once” without naming the boundary. A protocol can transmit a message more than once but use an ID to discard duplicates at the receiver; that creates the appearance of one delivery at a particular layer. If the dedup record expires while an old retry can still arrive, the effect may run again. If a transaction also invokes an external system, the database transaction alone does not make that external side effect atomic. This note keeps the treatment within the database boundary; each added boundary needs its own protocol.

## From lost packets to a reliable link: every guarantee needs state

The book builds message protocols in layers. A “reliable link” below is an abstraction between processes that remain correct; it does not mean hardware or an application cannot fail.

1. **Fair-loss link:** a message may be lost, delayed, or duplicated a finite number of times; the link does not invent a message that was never sent. If the sender and receiver remain correct, the sender keeps retransmitting, and the link satisfies fair loss, the message is eventually delivered. The sender cannot know whether its first send arrived just because it called send.
2. **ACK and retransmission:** the receiver returns an ACK with the message ID. If the sender has not seen the ACK, it sends the same ID again. The ACK can be lost too, so the sender may retransmit a message the receiver already received or processed.
3. **Deduplication and reordering:** the receiver remembers IDs/sequence numbers already received and passed to the next layer. If it receives `3` and then `5`, it sees that `4` is missing and holds `5` in a buffer. When `4` arrives, it can deliver `4` and then `5` in order. Stored state identifies a duplicate `5`.
4. **Perfect link:** build above a fair-loss link using retransmission, ACKs, and deduplication state to provide reliable delivery, no duplicate delivery, and no creation for correct processes under the abstraction's assumptions. It does not guarantee that a process always remains alive or that a business effect runs only once across every restart.

The receiver can track two positions:

- `n_consecutive`: the largest sequence number such that every message from the beginning through that number has arrived without a gap.
- `n_processed`: the largest sequence number processed in order in the state tracked by the protocol.

These cursors are useful only if the protocol defines what “processed” means and stores them durably enough across a restart/epoch. If the database commits the effect and the process crashes before storing the cursor, the message may be retried; if it stores the cursor before committing the effect, the effect may be skipped. When both belong to the same database, a simple approach is to store the dedup record, result, and business update in one transaction. A sequence number must be tied to the right sender/epoch so a new message is not confused with an old one after a sender restarts.

TCP also uses sequence numbers, retransmission, ACKs, flow control, and congestion control, but its sequence numbers belong to one TCP connection. They do not replace a durable application operation ID. See also [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html).

## Why can Two Generals not end the ACK chain?

Suppose two processes must coordinate over a link that can lose messages. A sends `COMMIT?`; B receives it and sends `ACK`; A receives the ACK. If B needs certainty that A received the ACK, A must send an ACK for the ACK. That final message may still be lost. In an asynchronous model with possible message loss, no finite chain of confirmations gives both parties certain common knowledge that the last message arrived.

Two Generals is a thought experiment about the limit of common knowledge, not a reason to stop using ACKs. Real systems choose conditions sufficient for their action: for example, writing a commit record under a durability policy, waiting for a quorum under a protocol, or having the client retry with the same ID. These mechanisms give specific guarantees within a model; they do not remove every ambiguous timeout.

**FLP** states a different limit: in a purely asynchronous model, if even one process is allowed to crash, no deterministic consensus algorithm can guarantee termination in every execution while preserving consensus safety conditions. This does not say real systems cannot use consensus; it says progress needs suitable timing assumptions, randomization, or operating conditions. A system may preserve safety by stopping progress when conditions are not sufficient.

## Timing and failure models are assumptions behind a guarantee

- **Asynchronous model:** there is no trustworthy upper bound on delay or processing time. A timeout cannot reliably distinguish a slow process from a failed one.
- **Synchronous model:** message delivery, processing, and/or clock drift are assumed to have known time bounds. If those assumptions are false, conclusions based on hard deadlines can be wrong.
- **Partially synchronous model:** the system behaves like a synchronous one under some conditions; depending on the formalization, bounds may exist but be unknown in advance, or may hold only after an unknown stabilization time. Before timing stabilizes, a timeout can trigger falsely; afterward, a protocol can use timeouts to make progress.

This lets us state a consensus example precisely. In the [Raft paper](https://raft.github.io/raft.pdf), **safety does not depend on timing**: a slow network may make Raft lose its leader and temporarily stop serving requests, but it must not make nodes decide on an incorrect log. Progress/availability depends on timing good enough to elect and keep a leader, and on a communicating majority. The paper's approximate requirement is broadcast time much smaller than election timeout, which in turn is much smaller than mean time between failures. Timing supports progress; it is not the foundation for Raft safety.

The failure model also matters:

- **Crash-stop:** a process halts and does not return within the execution being considered.
- **Crash-recovery:** a process may restart; RAM state is lost while durable state may be read again. The protocol must define epochs/terms and recovery before the process accepts new work.
- **Omission:** a process or link drops sent or received messages.
- **Byzantine/arbitrary:** a process remains active but may send incorrect or conflicting information. A protocol designed only for crash/omission failures does not automatically tolerate this type.

A database cluster is designed for a particular set of failure models. Do not infer “tolerates Byzantine nodes” from “tolerates crashes,” or “knows a node died” from “has a timeout.” Read the assumptions about timing, links, processes, disks, and quorum together before deciding what the system guarantees.

## Check your understanding

**Does a TCP ACK for a request prove the database committed it?** No. It confirms data at the peer's TCP layer; the application may not have read it, and the database may not have run or committed it.

**Does a client timeout after `COMMIT` prove the transaction rolled back?** No. The server may have committed and only lost the response; a retry needs the same request ID or another safe way to check the result.

**If Raft's election timeout is shorter, is safety broken?** Not by Raft's safety property; an overly short timeout can cause noisy elections and reduce availability/progress.

**Does a growing queue make a consumer process faster?** No. A queue absorbs short bursts; if arrivals stay above service rate, the backlog keeps growing.
