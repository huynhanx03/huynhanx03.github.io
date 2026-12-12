---
title: "Concurrent Execution and Shared State in Distributed Systems"
category: "Database"
description: "See how interleavings change outcomes, then connect concurrency on one machine to state shared over a network."
updated: 2026-10-27
translationKey: "database/distributed-execution-and-shared-state"
---

A sequential program has a fairly readable execution history: read a value, compute, write the result. Imagine a counter at 0 and two requests calling `increment()`. If each request reads the value, adds 1, and writes it back, both can write 1. Neither addition is wrong; the question is whether those steps are supposed to form one atomic operation.

The problem starts with how multiple threads or processes observe and change state. On one machine, they may share memory; over a network, each process has local state and sends messages to another process. A central database can store shared state, but each call still crosses a network and still needs a rule for concurrent operations.

Scale up by adding CPU, RAM, or storage to one machine; scale out by splitting data or work across machines. Multiple machines can increase capacity, and redundant copies can help a system keep serving requests when one machine fails if a protocol synchronizes them and transfers roles safely. Adding nodes alone does not guarantee availability: the network may split the cluster, replicas may disagree, and one node may not know whether another is dead or merely slow.

## Components and schedules

| Component | Meaning in a database example |
| --- | --- |
| **Process** | A program or process that handles requests. Each process has local state and only knows what it has observed. |
| **Message** | A request, response, or change record sent between a client, server, and replica. |
| **State** | The value operations want to read or update, such as a counter row. |
| **Schedule** | The order in which steps from multiple processes are interleaved. Each process’s local order is preserved; the order across processes may vary without synchronization. |

A participant is a general name for a process taking part in an algorithm. A replica is one particular kind of process that holds a copy of the data; the terms are not synonyms. When analyzing an algorithm, identify which process owns authoritative data, which messages cross the network, and which state each step may change.

A schedule lists which step happens before another; it does not prove that the history is correct. An operation history records the operations that were invoked, the results they returned, and the state changes that were observed. Here, a register is an abstract variable that can be read or updated; it is not a CPU register. We need a contract for the operation, then we can check whether a schedule preserves that contract and the business invariants.

## Two increments read the same old value

Suppose the counter is 0. Requests A and B both run a naïve implementation with three steps: read, compute the value plus 1, then write; each function returns the value it just wrote. Their steps can interleave like this:

| Step | Request A | Request B | Counter |
| --- | --- | --- | --- |
| 1 | Read 0 |  | 0 |
| 2 |  | Read 0 | 0 |
| 3 | Compute 0 + 1 = 1 |  | 0 |
| 4 |  | Compute 0 + 1 = 1 | 0 |
| 5 | Write 1 |  | 1 |
| 6 |  | Write 1 | 1 |

The counter ends at 1 even though both requests completed. B never sees the value 1 that A wrote; it writes a result computed from its old read. This is a lost update. A sequential schedule with A before B produces 0 → 1 → 2; B before A also ends at 2. A result of 1 appears because the read–modify–write steps overlapped.

At the application-call level, we only see two overlapping increment() operations, both returning 1. If the contract says each increment is atomic, no valid sequential order explains that result: the second operation must observe 1 and move the counter to 2. The history cannot be explained as a correct execution of the contract. The observed call history is:

| Time | Event in the register history | Counter |
| --- | --- | --- |
| 1 | A invokes increment() | 0 |
| 2 | B invokes increment() | 0 |
| 3 | A returns 1 | 1 |
| 4 | B returns 1 | 1 |

The calls overlap, so a linearized history may place A before B or B before A. A→B must return A=1, B=2; B→A must return B=1, A=2. Neither order produces the two observed results of 1.

An operation-order model specifies which histories are permitted. Under linearizability, each operation is treated as taking effect at a point between its call and response; when two operations overlap, either order may be chosen. If A has returned before B starts, real-time order requires A to come first. This connects internal schedule steps to the calls and results a client observes.

Atomicity here means an operation appears as one indivisible step to competing operations. It does not mean a line of code automatically becomes atomic because it runs on one thread, and it does not necessarily mean one CPU instruction. In a relational database, `UPDATE counters SET value = value + 1 WHERE id = 1` performs the increment inside one engine statement. In PostgreSQL 18 at Read Committed, an updater waits if another transaction is changing the same row; it then applies the operation to the new row version if the row still matches the `WHERE` condition. This behavior concerns the updated row; it does not by itself preserve invariants spanning multiple rows. By contrast, `SELECT value`, incrementing in the application, then `UPDATE value = previously_computed_result` are multiple operations; without transaction protection or validation, they can still lose an update.

A race condition describes an outcome that depends on execution order. In programming, a data race often means conflicting memory accesses without synchronization; that is a narrower concept. Concurrency is not automatically wrong: the problem occurs when an allowed schedule violates an invariant, such as the total number of increments no longer matching the number of completed requests. A lock, atomic read-modify-write, version check, or transaction can rule out some schedules; the right choice depends on the invariant and the required guarantee.

## Concurrent does not necessarily mean parallel

Two tasks are **concurrent** when their execution intervals overlap: one has started before the other has finished. On one CPU, the operating system can alternate steps between them; they are still concurrent even though only one step runs at a time.

Two tasks are **parallel** when their steps actually run simultaneously on multiple cores or processors. Parallel execution implies concurrency, but concurrency does not require parallelism. This distinction helps separate ordering bugs from the speed benefit of using multiple cores.

## A consistency model limits which histories are permitted

In this note, a consistency model describes the operation order clients are allowed to observe. It is a behavioral contract for histories; do not confuse it with consistency in ACID, which concerns whether transactions preserve database business invariants.

- **Linearizability** requires a history to be explainable by a valid sequential order that falls within each operation’s call–response interval and preserves real-time order between non-overlapping operations.
- **Sequential consistency** requires one shared sequential order that preserves each client’s operation order, but need not preserve real-time order between clients.
- Other models may allow a read to see an older version or replicas to differ temporarily. State exactly which guarantees still hold, which node may return which value, and how the system detects or resolves differences.

A model’s name is not enough to conclude that every operation is safe. First write down the invariant to preserve—for example, that bookings never exceed capacity—and list the histories the application accepts. Then choose a constraint, lock, isolation level, or coordination protocol that can rule out unsafe histories.

## A central database is still reached over a network

Putting state in one shared database does not turn it into instantaneous shared memory. A client sends a request over the network; the request may wait in a queue, the server needs time to process it, and the response has to travel back. This path takes longer than local memory access and has more places where it can slow down or fail.

Follow one counter-increment request:

| Step | Client | Database |
| --- | --- | --- |
| 1 | Sends the increment request | Has not received it yet |
| 2 | Waits for a response | Receives the request and commits the new value |
| 3 | Still waiting | Sends a response, but it is lost on the way back |
| 4 | Times out; cannot tell whether the operation committed | Counter has already increased |

A timeout only says that the client has not received a response within the time it waited. It does not tell the client whether the request never arrived, the server is still processing, the server committed, or only the response was lost. If the client blindly retries a normal increment, the counter may increase twice. An idempotent operation has the same state effect when it is repeated; a counter increment does not. An idempotency key prevents duplicate requests only if the database records the key and the operation result atomically with the data change, and retains that record long enough to cover possible retries. A later note goes deeper into transaction retries.

A single server that is authoritative for state can route writes through one coordination point, but it does not remove network uncertainty and it is also a failure point. Redundant replicas help only when the system has rules for synchronization, role selection, and writes with unknown outcomes. A remote API therefore needs to expose its deadline, retry policy, idempotency, and required consistency level. A local iterator and a remote query may look alike in code, but their latency, serialization cost, and failure behavior differ.

## Which assumptions determine whether a solution is correct?

There is no distributed algorithm that is correct in every environment. When reading a design, check the assumptions it relies on:

- **Timing:** an asynchronous system has no known upper bound on how long a process step or message may take. A synchronous algorithm relies on concrete time bounds. A partially synchronous system meets timing assumptions only under some conditions or after some point. These models differ in what a timeout lets us conclude.
- **Links:** messages may be delayed, lost, duplicated, or reordered. If an algorithm assumes ordered delivery or retries, state which protocol provides that guarantee.
- **Failures:** a process may crash and stop, crash and recover, omit messages, or send an incorrect value. Tolerating one failure model does not imply tolerating another.
- **Clocks:** physical clocks on two nodes may disagree; a timestamp does not prove causal order. A logical clock records part of the event order but does not make the network synchronous.
- **Processing and queues:** a request may wait in a queue before processing starts. A large queue absorbs short bursts but does not make the server process requests faster; waiting also increases latency. Queue limits and backpressure help prevent accumulated load from becoming a cascading failure.

When evaluating a design, write down who owns the state, what steps each operation contains, which schedule can cause a failure, which histories the contract permits, and what assumptions it makes about messages, time, clocks, and process failures. More threads or nodes create more possible interleavings; they do not make a multi-step operation atomic.

## Check your understanding

**Two requests increment a counter from 0, but the final value is 1. What happened?** They both read 0 and both wrote 1. If the contract requires each increment to be atomic, no sequential order of two increments produces a final value of 1; one update was lost.

**In what order may two overlapping increments be placed?** Either A then B or B then A. Both orders end at 2; if A returned before B started, the history must keep A before B.

**Does a client timeout after sending an increment prove the database did not increment?** No. The database may have committed while the response was lost; a blind retry can increment twice.

**Does concurrency require two steps to run simultaneously on two cores?** No. Their execution intervals only need to overlap; one CPU can still alternate between the steps.

Reading: *Database Internals*, chapter 8; the definition is cross-checked against [Herlihy and Wing’s original 1990 linearizability paper](https://www.cs.cmu.edu/~wing/publications/HerlihyWing90.pdf), and the single-row update example against [PostgreSQL 18 transaction-isolation documentation](https://www.postgresql.org/docs/18/transaction-iso.html).
