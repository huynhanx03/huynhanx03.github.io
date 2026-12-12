---
title: "Concurrent data structures: from one lock to sharding"
category: "Operating System"
tags: ["concurrency", "data structures", "lock"]
description: "Design safe queues, counters, and hash tables for multiple threads, then optimize contention based on measurements."
updated: 2026-10-28
translationKey: "operating-system/concurrent-data-structures"
---

A sequential data structure commonly assumes that only one thread changes its state at a time. When multiple threads call `push`, `pop`, or update a hash table, define which operations should appear atomic and which invariants must always hold.

## Start with a coarse-grained lock

The easiest design to verify is to put a mutex around each public operation. For a queue, the lock keeps head, tail, and count consistent. This is a reasonable design for many workloads; do not use lock-free code just because there are multiple threads.

The drawback is that independent operations also wait for one another. If the critical section is short and contention low, the cost may be acceptable. Measure throughput and latency before splitting the lock.

## A precise counter: correct, but every update queues

A counter is a small example of how a lock makes a structure correct and why that lock can become a bottleneck. If two threads both read `value = 10`, each adds 1, and each writes 11, the final result may be 11 instead of 12. This is an interleaving trace in an abstract model; in C, an ordinary unsynchronized counter is a data race, so the language does not guarantee this outcome. A mutex around each complete `increment`, `decrement`, and `get` call makes each update's read–modify–write happen as one unit and makes `get` read under the same locking rule.

The trade-off is that only one thread can update the counter at a time, even when several CPUs are available. Figure 29.3 compares a precise counter with a sharded one: in the book's measurement, the precise counter's time rises sharply as more threads contend, while the sharded version scales better. This is a trend that explains contention, not a benchmark predicting speed on today's machines.

## Fine-grained locking

Use a separate lock for each hash-table bucket so operations on different buckets can run in parallel. Resizing then needs a coordination protocol to ensure no thread sees a half-migrated structure. Each smaller lock increases potential parallelism but adds metadata, lock ordering, and error paths.

Lock ordering helps avoid deadlock: if an operation needs two locks, every thread must take them in the same global order. Avoid locking a container in an unstable hash-based order if that can create a cycle.

## Sharding and partitioning

Sharding splits state into pieces by key or worker. For example, each shard can have its own counter; the program sums them when needed. This reduces contention on one hot variable but makes consistent snapshots and merging more complex.

One example is a **sloppy counter**: each CPU has a local counter/lock and periodically transfers its accumulated value to a global counter. A thread usually locks only its local counter. When the local value reaches threshold `S`, it also locks the global counter, transfers the local value, and resets the local value to 0. `get()` locks and reads only the global counter, so it is fast but may return an approximation.

With `P` CPUs, unit positive increments, and no update in progress, each local counter holds at most `S−1` untransferred units. A `get()` that reads only the global value can therefore omit at most `P × (S−1)`. If a read overlaps the interval after a local counter reaches `S` but before that value is transferred, use the conservative bound `P × S`. If updates can add more than 1, include the largest overshoot before a flush. For negative updates, derive a new bound from the actual flush rule; do not reuse this formula.

To read the **exact total**, a program could lock every local counter in a consistent order, add them to the global value, then unlock. That creates a global synchronization point and makes updates wait; acquiring multiple locks in inconsistent orders can also deadlock. A low `S` keeps the global result closer to the true total but transfers frequently and makes the global lock hot. A high `S` reduces contention but makes the value staler. A sloppy counter can suit telemetry that tolerates temporary error, but not an account balance that must be exact.

For example, take two CPU-local counters, `S = 3`, and global `G = 0`. CPU 0 increments three times, transfers `3` to G, and resets its local value to `0`. CPU 1 has incremented twice, so the state is `G=3`, `L0=0`, `L1=2`. A `get()` that reads only G returns `3`, although the logical total is `5`; the current error is `2`. While each local value is below S, each CPU can hold at most `S−1` untransferred units. For variable-sized increments, also account for the interval after an update crosses the threshold but before its transfer completes.

Partitioning works when operations are distributed across shards. If every request uses the same key, contention remains on that shard. An uneven hash distribution also creates hot spots.

## Lock-free does not mean no waiting

A lock-free algorithm uses atomic operations to update state without holding a mutex, but a thread may still retry its loop many times and CPUs may contend for a cache line. Wait-free is stronger: each operation completes in a finite number of steps for each thread under the algorithm's definition, but it is difficult to build and not offered by every library.

A CAS loop must handle ABA, memory reclamation, and memory ordering. A small lock-free queue may look concise but be harder to prove correct and slower than a mutex under real workloads. Use a verified implementation when needed.

## Choose a structure for the API and workload

First specify: read/write ratio, need for global ordering, whether the queue is bounded, whether threads may block, and tail-latency requirements. An SPSC queue (one producer, one consumer) has simpler assumptions than an MPMC queue (multiple producers/consumers); changing worker count can invalidate an implementation.

### Linked lists: lock the state that is changing

Start with one lock for the whole list. When inserting at the head, allocate the node and fill its `key` before taking the lock; inside the critical section, read the current `head`, assign it to `new.next`, and then set `head = new`. If allocation fails, there is no lock to release. During lookup, hold the lock while following `next` links so another thread cannot change or free a node mid-traversal. Every return after acquiring the lock must unlock it.

**Lock coupling**, also called hand-over-hand locking, gives each node its own lock. While holding A's lock, the thread reads `A.next` to identify node B, locks B if it exists, and only then releases A. Multiple threads can then work at different parts of the list. But each traversal step acquires and releases a lock, and deletion must coordinate node ownership and references held by other threads. On a large list, that overhead can exceed the benefit; measure before adopting it.

### Queues: split the locks at the two ends

A queue can protect `head` and `tail` with one mutex. The two-lock design in Figure 29.9 uses a dummy node—a *sentinel* that contains no queue value—so `head` and `tail` both point to it when the queue is empty. Enqueue locks the tail side, links a new node at the end, and advances `tail`; dequeue locks the head side, checks the next node, reads its value, and advances `head`. The two ends can often proceed independently.

On dequeue, the old head node is freed and the node whose value was returned becomes the new dummy. If there is no next node, the queue is empty and dequeue reports that state instead of reading a value from the sentinel. This is an unbounded concurrent queue; making producers wait when it is full or consumers wait when it is empty requires a condition variable/semaphore and a protected predicate.

Two separate mutexes do not synchronize an enqueue's write to `tail.next` with a dequeue's read of that link. A language-level implementation needs safe publication, such as an atomic link with suitable release/acquire semantics. The book's pseudocode explains the structure; it is not portable C code to copy unchanged. The [Michael–Scott two-lock queue pseudocode](https://www.cs.rochester.edu/research/synchronization/pseudocode/queues.html) is a useful additional reference.

### Hash tables: divide contention by bucket

The concurrent hash table in Figure 29.10 has 101 buckets, each with a linked list and its own lock. With `bucket = hash(key) mod 101`, keys 41 and 142 both map to bucket 41 and still contend on one lock, while a key mapped to bucket 43 may proceed concurrently. More buckets help only when the key distribution and workload do not concentrate on a few buckets.

The example assumes a nonnegative hash; in real code, do not apply `%` directly if the key representation can produce a negative result. Figure 29.11 shows the book's bucket-locked hash table scaling better than a single-lock list as concurrent inserts increase. It explains reduced serialization; its old measurements are not a speed reference for current machines.

Resizing a hash table needs a bucket-migration protocol. Locking the whole table while moving entries is easy to reason about but blocks access; incremental migration needs a version/state so each operation knows which table owns a bucket and updates are not lost. Resize is not merely “allocate a larger array”: a node may be moving while another thread traverses it. Start with a design that is easy to verify, then split locks or shard only when measurements show contention is the bottleneck.

## Summary

- A coarse lock that protects invariants is a good starting point.
- Fine-grained locks increase parallelism but complicate lock ordering.
- Sharding reduces hot spots when the workload can be distributed.
- Per-bucket locks let operations on different keys proceed in parallel; resizing needs its own protocol.
- Lock-free algorithms still have retries, cache contention, and reclamation problems.
- Choose for the workload and API contract; benchmark before optimizing.

## Check your understanding

**Does lock-free mean every thread always progresses equally?** No. A thread may retry while the system progresses through another thread.

**Will replacing a mutex with CAS definitely reduce latency?** No. Cache-line contention and retries can make it worse.

**Can an SPSC queue be reused unchanged with multiple producers?** No. Different concurrency assumptions invalidate its guarantees.

**There are three CPU-local counters, `S = 4`, global is 18, and the local values are 3, 0, and 2. What does a `get()` that reads only global return, and what is the logical total?** It returns 18; the logical total is `18 + 3 + 0 + 2 = 23`, so the current error is 5. With unit increments and no update in progress, each local holds at most `S−1 = 3`, so the maximum omitted amount is `3 × 3 = 9`.

**Do separate `headLock` and `tailLock` mutexes make a write to `tail.next` safe for a dequeue?** No. Dequeue does not take `tailLock`, so publication of the link needs a memory-model mechanism; splitting locks reduces contention but does not synchronize every field automatically.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 29, §§29.1–29.5 (supplied PDF pp. 333–344): precise and sloppy counters, the threshold/local-to-global trace, scalability measurements, linked lists and error paths, lock coupling, a two-lock queue with a dummy node, bucketed hash tables, and the trade-off between concurrency and overhead. Figures 29.1–29.11 were visually reviewed; old measurements are explained as trends, not current benchmarks.
- [Maged M. Michael and Michael L. Scott, “Nonblocking Algorithms and Preemption-Safe Locking” (1998)](https://www.cs.rochester.edu/u/scott/papers/1998_JPDC_nonblocking.pdf): the original paper includes two-lock queue pseudocode and discusses separating enqueue and dequeue operations.
- [POSIX.1-2024 mutex contract](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_mutex_lock.html): synchronizing data access through a mutex.
- Read [locks and memory ordering](../locks-and-mutexes/) before implementing a structure with atomics.

## Read next

When concurrency problems become threads waiting on one another indefinitely, see deadlock and livelock.
