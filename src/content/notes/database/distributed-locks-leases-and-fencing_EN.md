---
title: "The lease expires, but the old writer keeps writing"
category: "Database"
description: "Follow a paused writer to understand leases, fencing tokens, resource ownership, and where stale writes must be rejected."
updated: 2026-10-27
translationKey: "database/distributed-locks-leases-and-fencing"
---

A database shard needs exactly one leader to accept writes. Node A holds a 30-second lease. A checks that the lease is still valid, then its request-handling thread stops while the operating system reschedules work, a virtual machine is suspended, or storage responds slowly. While A is not running, the lease expires and the system grants ownership to node B. When A resumes, its memory still contains the old answer: “I am the leader.” If A sends another write, both nodes may believe they own the shard.

The problem is not merely arithmetic. A lease helps the system transfer ownership when a node does not renew on time, but it cannot reach back in time to recall a request already sent, or stop an old process by itself. To prevent stale writes from changing data, the data store must recognize which request comes from the current owner.

## A process can pause at any point

Leases usually expire so a system does not hold a resource forever if its previous owner disappears. The owner renews periodically; if it fails to renew, a lock service may grant the next lease. This is useful when only one node should lead a shard or only one transaction should modify a resource at a time.

A timeout, however, means “we did not hear a response in time,” not proof that the process has died. A live process can stop running for longer than the lease and then continue from the same instruction it was executing. Common causes of pauses include:

| Pause source | What may happen to the writer |
| --- | --- |
| Contention for a lock, queue, or CPU | A thread waits for a resource or for a CPU time slice longer than expected |
| Garbage collection | The runtime pauses some or all threads; the duration depends on the runtime and workload |
| VM suspension or migration | Processes stop and later resume with their old in-memory state |
| OS or hypervisor scheduling | The writer loses CPU time; an overloaded machine can extend the wait |
| Synchronous I/O or network-attached storage | The thread waits for I/O, and the device may add network delay |
| Page faults, swapping, or thrashing | A memory access may have to wait for a disk read |
| A process-stop signal | The process can stop, then resume at the exact point where it was interrupted |

That is why checking lease validity immediately before calling a write function is not enough. The thread may pause after the check but before the request reaches storage. A monotonic clock on one machine avoids some errors caused by clock skew between machines, but it cannot make a sleeping thread wake at the instant its lease expires.

A mutex or atomic counter coordinates threads in one process because they share memory. Different database nodes communicate through messages over a network with variable delay; a local lock cannot tell a sleeping node that ownership has changed elsewhere. Tuning garbage collection, reusing objects, moving some data off-heap, draining a node before a known pause, or restarting nodes one at a time can reduce how often or how long pauses occur. These measures reduce operational risk, but they cannot prove that an unexpected pause will never happen.

A hard real-time system can provide deadline guarantees, but it must control and measure the entire stack, from hardware and the operating system to the runtime. For most database servers, assuming that “no writer will pause for more than X seconds” is expensive and difficult to guarantee in every circumstance. A safe design should tolerate a thread pausing longer than expected.

## A lease transfers ownership; an old request may still be in flight

The lease service knows which node it granted permission to according to its own state. In a distributed database, the service often needs a mechanism such as consensus so its nodes agree on the ownership state. But consensus only helps the lease service agree with itself; it does not recall a write already sent to a database or storage system. Storage may still not know that the lease changed owners. Those systems do not automatically share memory. An old request may also have left the machine but be delayed in the network.

| Time | Client A | Lease service | Storage |
| --- | --- | --- | --- |
| 1 | Receives a lease and prepares a write | A is the owner | Has not received a write |
| 2 | Pauses, or sends a request that is delayed | Does not see A renew on time | Does not know what happened |
| 3 | Does not know its lease expired | Grants a new lease to B | Has not seen B's new token |
| 4 | Resumes; B starts writing | B is the new owner | May receive requests from both A and B |

Trying to shut down the old machine after a timeout does not solve every case: a request may already be in the network, and detecting and stopping the process may happen after data has been changed. Granting a new lease and accepting a write are two separate decisions.

This is not only a hypothetical failure: the book cites a historical HBase bug in which an old writer continued writing after its lease expired. The lesson is about the enforcement point: the write receiver must check authority instead of assuming the old node has stopped.

## A fencing token makes storage reject an old writer

Whenever a lease is granted, the service can also return a **fencing token**: a number that increases with each grant for a resource. The client includes the token with every write. Storage remembers the largest token it has accepted and rejects a request carrying a lower token. A term or ballot in a consensus protocol can serve as a similar generation number, provided it increases within the right scope and the write receiver checks it.

This ordering must remain valid across lease-service failovers or restarts. If the counter resets and issues token 33 again, storage cannot distinguish the new writer from an old request from the same generation. The token issuer must preserve the monotonic sequence and the resource scope that each token protects.

| Step | Ownership | Token | What does storage do? |
| --- | --- | --- | --- |
| A receives a lease | A is the owner | 33 | No data change is needed yet |
| A pauses for too long and the lease expires | A still thinks it is the owner | 33 | Storage cannot know by itself that A lost the lease |
| B receives the next lease | B is the new owner | 34 | B sends a write with token 34 so storage records the new generation |
| A resumes and sends its old write | A is now a zombie writer | 33 | Storage sees that 33 is below the recorded 34 and rejects it |

There is an easy-to-miss detail: token 34 fences token 33 at storage only after storage has seen and recorded 34. The lease service issuing 34 does not update every data store automatically. The new owner must therefore present the new token to the protected resource before relying on it to fence the old writer. Storage must compare the token and perform the write atomically; if validation is separated from the write, another request can slip in between.

Fencing also cannot go back in time to reject a token-33 write that reached storage before token 34 was registered. During that window, the old write may be processed before the new generation; the new owner must register its token atomically and continue from the storage state after that boundary. Fencing orders writes after the new boundary; it does not erase effects that happened before it.

The enforcement point is the **protected resource**, such as a database shard or object store, not just the client. A client checking its clock and concluding “my lease is still valid” cannot stop an old request that has already been sent. A lease service cannot recall a packet delayed in the network. If storage does not check a token or revision, a lease by itself does not guarantee safe exclusion.

After storage accepts the new token, the old token is permanently outside the current generation; retrying an old command with that token does not make it valid again. This differs from an ordinary optimistic concurrency-control conflict, where a transaction may be retried with a new snapshot and fresh checks. Fencing revokes an entire writer generation, not merely one conflicting write.

A conditional write such as compare-and-set can provide a similar barrier when the resource supports it: write only if the current revision is still the value the client read. With a single store that already provides atomic conditional updates, it may be possible to choose the owner at the store instead of adding a separate lease service.

## A token handles stale authority; idempotency handles duplicate requests

A fencing token answers: **“Does this writer belong to a generation that is still authorized to write?”** It does not answer: **“Has this request already been processed?”** If a client sends token 34, storage applies the write, but the response is lost, retrying the same command with token 34 can still apply the effect twice if the operation is not idempotent.

| Retry case | What must be checked |
| --- | --- |
| Writer A retries a request with token 33 after B has registered token 34 | Storage rejects the stale token |
| Writer B retries a request with token 34 but does not know whether the first attempt succeeded | Use an operation ID, a unique constraint, or an idempotent operation to avoid applying the effect twice |

Fencing and idempotency solve different failures. The note on [retries and idempotency](../transaction-retries-and-idempotency/) explains lost responses and resubmitted requests.

## Multiple replicas must compare tokens in the same order

If a writer sends directly to several independent replicas, each replica may not yet have seen the new token. One approach is to place the fencing token in the high-order part of the write-order value, before a timestamp generated by the client. Token 34 will then sort above every timestamp that starts with 33, even if the old writer's clock reports a later time.

In a three-replica example, B with token 34 writes to R1 and R2 but cannot reach R3. Old client A with token 33 may still write to R3 because that replica has not seen token 34. A later quorum read can choose the token-34 version; read repair or anti-entropy can then fix R3. This does not mean every replica immediately rejects the old write. The guarantee depends on token ordering, the quorum-read behavior, and repair working under the assumed model.

If one resource already supports conditional writes, it can check revisions itself. When multiple replicas or services must protect the same ownership, a generation token helps each write receiver recognize stale requests. In either design, the token must travel with the request and be checked by the receiver; keeping it only in the writer's memory creates no barrier.

## Safety may require the system to stop accepting writes temporarily

When a node cannot contact the lease service or cannot confirm it still owns the resource, the safe choice is to stop accepting writes that require that ownership until it regains valid state. This can reduce availability during a network failure or loss of quorum. If the old writer is allowed to keep writing just to keep the service available, two generations may modify the same resource and violate an invariant.

A lease lets the system reassign ownership after the old owner stops renewing; fencing protects data when the old owner wakes up or an old request arrives late. The two mechanisms work together but do not replace each other. [Failure detection and leader election](../distributed-failure-detection-and-election/) explains why a timeout is only suspicion, while [transactions across shards and consensus](../distributed-transactions-and-consensus/) places leases in the larger database coordination picture.

## Check your understanding

**A checked the clock and saw that the lease had not expired. Why can it still write after losing ownership?** The process may pause immediately after the check. During the pause the lease expires, B gets the new lease, and A continues with stale state.

**The lease service just gave B token 34. Is storage guaranteed to reject every token-33 write from that moment on?** No. Storage must first receive and record token 34; only then can it atomically reject lower tokens.

**B retries a write with token 34 because the response was lost. Does the fencing token prevent the effect from being applied twice?** Not necessarily. The token proves the writer's generation; an operation ID or idempotent design handles a repeated request.

Reading: *Designing Data-Intensive Applications*, 2nd edition, chapter 9, PDF pp.390–400; sections on process pauses, distributed locks and leases, fencing, and replicated storage.
