---
title: "Choosing an owner, renewing a lease, and fencing off stale writers"
category: "System Design"
tags: ["system-design", "ownership", "lease", "leader-election", "fencing", "consensus"]
description: "Follow a worker as it receives ownership, pauses, loses its lease, and later sends an old request; learn why an election needs fencing at the protected resource."
updated: 2026-11-27
translationKey: "system-design/ownership-leases-election-and-fencing"
draft: false
---

Three workers running in a system does not mean all three should perform the same task. If a job must write exactly one final report, or a shard should have only one leader accepting writes, the system must designate one worker as the owner. Two workers may produce competing results; if none runs, the job stalls.

On one machine, a mutex in memory can coordinate the workers. When several replicas must be able to take over after a failure, choosing an owner becomes a distributed-systems problem: the machines must agree on who may accept the work, how long that authority lasts, and what the resource should do if an old worker unexpectedly resumes.

## 1. Decide which work really needs an owner

Consider a group of workers processing a monthly invoice job for account `acct-42`. We want only one worker to write the final result. The others can wait and take over if the active worker fails. For one job, the “owner” is the replica allowed to perform an exclusive role; it does not have to be the leader of the entire service.

A service with only one process has an implicit owner: the only process running. If an interruption of a few seconds or minutes is acceptable, a supervisor or container orchestrator can restart the process after a failure. This has fewer components to coordinate. In exchange, there is no working standby while the process is down, being replaced during a deployment, or moved to another machine.

An election is useful when a singleton’s interruption does not meet the requirement and standby replicas can take over the same unit of work. It is not the default choice for every background task. If a job can be divided into independent pieces, a queue that distributes each piece to a worker may be a better fit than a global leader.

Figure 9-1 in the book follows three replicas: replica 1 starts as the owner; when it fails, replica 3 is elected. If replica 1 restarts, it does not automatically reclaim ownership just because it is healthy again; replica 3 remains the owner until another valid ownership transfer occurs. An election chooses an owner through shared coordination state, rather than simply favoring whichever process has just restarted.

The book uses recovery time to illustrate the cost of a singleton. If a failed container is restarted in about 2 seconds per day, the calculation under that assumption is `1 − 2/86,400`, or about **99.9977% availability**. The book reports approximately 99.99%; that figure does not match 2 seconds of daily downtime (99.99% corresponds to about 8.64 seconds per day). If a machine failure takes about 5 minutes per day to detect and reschedule, the result is about **99.6528%**. These are arithmetic examples for comparing interruption windows, not an SLA: failure detection, deployments, maintenance, and real orchestrator behavior can increase downtime.

## 2. “Only one owner” has three places to check

A common mistake is to look only at the election table. Separate these three facts:

| Where you look | Question | What may be true? |
| --- | --- | --- |
| Coordination service | Who has a lease according to its current state? | A may have expired, and B may just have received a new lease. |
| Worker memory | What authority does the worker believe it has? | A may still have `isOwner = true` in memory after a pause. |
| Resource receiving the effect | Which writes will it accept? | The database or storage may not yet know ownership changed. |

Safe ownership requires a checkable mechanism connecting all three places. A “B is now leader” notification updates only part of the state; it does not recall a request A already sent over the network.

## 3. Election cannot rely on a variable in each process

If every replica sets `leader = true` after it stops receiving heartbeats, two replicas may reach that conclusion at once. A slow network or a partition makes it impossible to distinguish a dead process from a live one that cannot currently be reached.

A coordination service such as etcd, ZooKeeper, or Consul provides shared state and atomic updates. Consensus algorithms underneath the service help its members agree on decisions. Applications use those existing primitives instead of implementing a consensus protocol themselves.

For one resource, the basic requirement is often: if A and B compete for an unowned right, at most one grant operation can succeed from that state. This does not protect the data the worker will write later; it only decides who won the race inside the coordination service.

## 4. Compare-and-swap creates an atomic grant point

A **compare-and-swap (CAS)** operation takes an expected current value and a replacement value. Storage writes the replacement only if the current value matches the expectation, checking and writing as one atomic operation.

The chapter’s first lock example starts with the value `unlocked`. Alice and Bob both ask to change exactly that value to their names; one command wins, and the other fails because the current value has changed. Alice also unlocks by changing the exact value `alice` back to `unlocked`. This is CAS on the **current value**, so an unconditional unlock could erase ownership that Bob just acquired.

Suppose `owner/acct-42` is empty. A and B both try to change “empty” to their own names. If A’s CAS wins first, the value becomes `A`. B’s CAS no longer satisfies the “empty” condition, so it fails. Both cannot report success from the same initial state.

Once a right has an owner, renewal should also check the revision or value held by the current owner. If a client can overwrite any value without a condition, an old owner’s renewal may overwrite state that has already been granted to a new owner.

In the abstract example, “empty” means that no owner exists. In a key-value store, distinguish a **missing key** from an existing key whose value is an empty string: an empty string can still be valid data. The grant condition should check key existence or an expected revision, rather than assuming every empty value means there is no lock. When an etcd lease expires, keys attached to it are deleted; they are not rewritten with an empty value.

Unlocks need the revision too. A acquires the lock at revision `12`, pauses until its TTL expires, and then B acquires it at revision `13`. If A resumes and sends an unconditional “set the lock to empty” command, it can erase B’s lock; C can acquire ownership while B is still working. An unlock conditioned on `revision = 12` must fail after the key advances to revision `13`. The same rule applies to renewal: the right may be extended only if it is still the exact grant the worker received.

A waiting worker can watch for changes to the key instead of sleeping for a fixed interval and polling repeatedly. When it wakes up, it must still retry CAS; a notification says that something changed, not that the worker has been granted ownership.

The main difference between these waiting strategies is how they detect change: polling asks again on a schedule and may send repeated requests when nothing has changed; a watch lets a client receive events when the key changes. A watch is still only a signal to read the state and attempt a conditional write. If a notification is delayed, the watch is interrupted, or another client wins first, CAS remains the operation that decides who actually acquires the lock.

## 5. A lease adds an expiry so ownership can move

A lock without expiry can remain held forever if a process dies before unlocking it. A **lease** is time-bounded ownership: a worker receives authority until a deadline defined by the coordination service and must renew it to keep that authority.

If the worker does not renew, the coordination service may consider the lease expired and grant a new one. This gives the system a recovery path when the real owner has died. But expiry can also classify a live worker as no longer owning the resource if it pauses or loses connectivity beyond the threshold.

With the etcd v3.5 lease API, a key attached to a lease is deleted when the lease expires or is revoked; the deletion produces a `DELETE` event. In this implementation, “no owner” is usually represented by the key no longer existing, while a key whose value is an empty string still exists. This is implementation-specific, so check the API and version of the coordination service in use. The [etcd v3.5 API documentation](https://etcd.io/docs/v3.5/learning/api/) describes lease lifetimes and their attached keys.

Kubernetes also represents a lease as an object in the `coordination.k8s.io` API group. Fields such as `holderIdentity`, `renewTime`, and `leaseDurationSeconds` describe the holder and renewal; Kubernetes uses Leases for node heartbeats and leader election among some control-plane components. This object stores coordination state, but it does not stop an old owner process or make an external database or API reject a delayed write. If requests from an older generation must be rejected, the receiving resource still needs to validate a fencing token or an equivalent condition. See [Kubernetes Leases](https://kubernetes.io/docs/concepts/architecture/leases/) and the [Lease API v1 reference](https://kubernetes.io/docs/reference/kubernetes-api/coordination/lease-v1/).

The next hands-on example uses a different representation: create the leased key only when it does not exist; when its TTL expires, the key disappears and another contender may create it. With a 10-second TTL, the owner must renew before expiry; renewal succeeds only while the value is still that owner’s name. Both representations—an `unlocked` sentinel and an absent key—can provide a grant point, but the CAS predicate must match the representation in use.

The deadline and its timing semantics belong to the lease service. A worker should not rely on its own wall clock and decide it definitely still owns the resource: clocks on different machines may disagree, and the worker may pause immediately after checking.

## 6. Renewal reduces accidental transfers, but loss must be handled

Workers usually renew before the lease expires, on a schedule significantly shorter than the lease duration. The book’s example renews every half-TTL to leave a margin. The actual interval depends on network latency, acceptable pause duration, coordination-service load, and the desired failover time; no single ratio fits every system.

If renewal fails or the worker cannot confirm its state, it should stop work that depends on that authority. It may cancel in-progress work, stop accepting new jobs, close resources, or exit so a supervisor can start a clean process. Exiting limits how long the old worker can remain active; it still cannot recall a request that has already left the process.

A watchdog can terminate the worker when it detects that the lease is no longer valid. That reduces the time spent operating incorrectly; it is not the final correctness barrier. Safety still needs to be enforced where the side effect is received.

In this chapter’s code example, the watchdog asserts or panics if the TTL expires before the program unlocks. The idea is to fail fast so the process does not continue acting when its authority is uncertain. That is the book’s demonstration, not a required production policy: even if the process panics or is killed, a request it already sent may still be in flight or already received. Fencing at the target resource is what prevents a stale request from changing the data.

In the hands-on implementation, `renew()` extends the lease with a CAS conditioned on the key value and revision the worker received. A separate loop attempts renewal every `TTL/2`; if it fails, `handleLockLost()` must stop all activity that requires the lock. The book suggests that in a container orchestrator, the simplest approach may be to terminate the application and let the orchestrator restart the process. A fresh process must not assume it is the owner; it waits or competes for the lock like any standby replica.

## 7. Why checking the lease before a write still leaves a race

Suppose A checks and sees that the lease is valid. Right afterward, the operating system stops scheduling A for 20 seconds. The lease lasts only 10 seconds. While A is paused, the coordination service grants ownership to B. When A resumes, its next instruction may still send a write using stale in-memory state.

Checking authority and writing are two operations, with time between them. If A pauses in that interval, the earlier answer no longer describes its authority when storage receives the request. A worker usually running quickly, or choosing a generous timeout, does not eliminate an unexpectedly long pause.

| Order | A | Lease service | B / resource |
| --- | --- | --- | --- |
| 1 | Receives a lease and checks that it is valid | A is the owner | B waits |
| 2 | Pauses, or its request is delayed | Does not see A renew on time | Cannot tell what happened to A |
| 3 | Still has the old owner state in memory | Grants the next lease to B | B starts work |
| 4 | Resumes and sends an old request | B is the owner in the new state | The resource may receive requests from both |

A timeout means a renewal did not arrive in time. It helps the system decide when to attempt a transfer; it does not prove that the old process has disappeared.

In the book’s concurrent-manipulation example, the worker also checks locally that enough lock time remains before running protected code. This reduces the chance of using a lease close to expiry, but a timeout can still occur just after the check. Figure 9-2 adds a worker asking the LockServer whether the shard that sent a request is still the owner; this rejects requests after ownership changes. But if the same shard loses and later regains ownership, checking its name alone is insufficient—the request also needs the revision or generation from that grant.

## 8. A fencing token attaches each grant to a generation

Each time a lease is granted for the same resource, the coordination service can issue a larger **fencing token**: A receives `70`, and the next grant to B receives `71`. A worker includes its token with every request that can change the protected resource.

A token is a generation number, not a secret and not a proof the worker can validate by itself. Its effect comes from the receiver comparing it with the generations already observed. Any request from a generation older than the latest recorded one must be rejected.

The token must increase within the correct scope. If `acct-42` and `acct-99` are granted ownership independently, the design must define whether tokens are compared per resource or within one shared sequence; it must not accidentally compare unrelated counters. After a token issuer restarts or fails over, the generation must not move backward either.

## 9. The resource itself must record the new generation

Issuing token `71` does not update a database, object store, or other worker automatically. The protected resource needs to record the new token and check it on every write. If a gateway accepts requests on behalf of the database, it must enforce the same barrier before forwarding the side effect.

The resource’s logic can be pictured like this:

```text
atomically:
    if request.token < highest_token[resource]:
        reject as stale owner
    highest_token[resource] = max(highest_token[resource], request.token)
    apply request
```

In practice, token validation, updating the highest token, and changing the data must happen within the same atomic boundary or an equivalent ordered protocol. If validation and the data commit happen in separate transactions, another request can slip between them and break the barrier.

One subtle point: storage rejects token `70` only after it knows about `71`. The new owner must therefore register its generation at the resource before relying on fencing to protect later operations. If `71` exists only at the lease service, storage has no information with which to distinguish an old request.

## 10. Fencing cannot travel back in time

If a token-`70` request reaches storage and is applied before storage records `71`, fencing cannot reject it. After B registers token `71`, it must observe the resource state beyond that boundary and continue from the state already accepted. Fencing protects later ordering; it does not erase an effect that already committed.

If several replicas accept writes independently, each replica must check generations in a consistent order. A replica that has never seen token `71` may still accept token `70`. The use of a larger token in a version or quorum protocol must be analyzed against the actual replication and repair behavior; it does not imply that every replica instantly knows about the new owner.

If the side effect is in an external system that cannot validate a token, placing the token in an HTTP header does not create fencing by itself. The decision must move to a boundary that can check atomically, or the receiver must use a protocol appropriate to the side effect. An idempotency key can prevent the same operation from being applied more than once, but by itself it does not prove that the operation belongs to the current generation; version conditions and processing order still need their own rule. An inbox/outbox preserves identity and a durable handoff, but it also does not fence a system that never checks the generation.

## 11. Checking the owner’s name does not stop a delayed request after ownership changes twice

The book describes a subtle case. Shard-1 owns the resource and sends `R1`, but the network delays the request. Shard-1’s lease expires; shard-2 receives ownership and sends `R2`, which storage applies. Later, shard-2 loses ownership and shard-1 receives it again. When `R1` finally arrives, a check that asks only “is shard-1 the current owner?” returns yes—but `R1` belongs to the old ownership generation and arrives after `R2`.

Figure 9-2 shows a worker checking with the LockServer before processing a request, to verify that the sender is still the owner. The book then strengthens this check: the receiver compares both the current owner and the resource version carried by the request. If either does not match, it rejects the request. The trace below follows the case where an old owner regains the same name: the shard name is unchanged, but the old revision still rejects `R1`.

| Step | Owner according to the lease | Request | What storage has seen |
| --- | --- | --- | --- |
| 1 | Shard-1 | Sends `R1` with token/revision 40 | Has not received `R1` |
| 2 | Shard-2 | Sends `R2` with revision 41 | Applies `R2` |
| 3 | Shard-1 receives ownership again | Old request `R1` is still on the network | Shard-1 is again the current owner by name |
| 4 | Shard-1 | Delayed `R1` arrives with revision 40 | Rejects it because 40 is below 41 |

A process name can repeat; the authority generation must not. An increasing revision lets storage distinguish “the same shard-1 in a new ownership period” from a request left over from the old one. That is why a fencing token is stronger than merely checking the current owner’s name.

## 12. Electing a leader does not by itself protect a replicated log

Simple election algorithms help explain how processes compete for ownership. But choosing the highest process ID, or choosing a leader within a group that can see each other, does not solve a partition: two groups may each choose a coordinator using their local membership view.

In Raft, a leader is associated with a term and elected through a quorum. A candidate must have a sufficiently up-to-date log according to the protocol’s rules; this protects committed entries when leadership changes. The term lets nodes recognize older authority, while quorum and log-freshness rules determine which leader may continue the replicated log.

Being elected does not mean every new entry has been accepted. A leader commonly needs a separate quorum confirmation for each entry; the write quorum must intersect the leader-election quorum so a node can carry information from the latest election into the write decision. Two rounds of voting may look like 2PC, but in consensus any node can start an election and a quorum is enough; 2PC needs a coordinator and a yes vote from every participant. A stale candidate log can lose confirmed entries, so each protocol defines its own recovery rule. If an election is allowed to choose a replica that is behind in order to improve availability, the system must accept the risk of losing recorded data.

Suppose the old leader is in term 7 but becomes partitioned from the majority. The remaining nodes elect a term-8 leader. The old process may keep running without knowing an election happened. When it reconnects to a node that knows term 8, a term-7 message cannot reclaim authority over the log; the node must follow the newer term. This boundary protects Raft’s replicated log. If the old process already sent a command to an object store that does not participate in the protocol, that store still needs to validate a token or revision itself.

Paxos uses ballots and quorums differently from Raft, but it too must carry forward values that have already been accepted when deciding what comes next. “The highest-ranked node wins” cannot replace these rules. The note [Distributed systems: failures, clocks, and guarantees](/en/notes/system-design/distributed-failures-clocks-and-guarantees/) explains linearizability, consensus, quorums, and logs in more detail.

## 13. Consensus election is different from checking an external side effect

When a database stores every change to a replicated state machine in a consensus log, the protocol checks terms, quorums, and log order before deciding which data can commit. This is a boundary that can provide safety for changes inside that state machine.

But a database leader may also call an object store, send a device command, issue a payment, or ask another service to act. The database’s consensus protocol does not automatically make those systems aware of the current term. A request already sent may arrive after leadership changes. If that external side effect also requires exclusive ownership, the target resource needs a fencing token, a conditional version, or a separate mechanism with the same property.

Ask specifically: which resource is being protected? If the answer is “the database log,” use the protocol that protects the log. If it is “a file in object storage,” check conditional writes at the object store. If it is an external API, determine which generation or idempotency information the receiver validates. A lease cannot protect every side effect just because it elected an owner.

## 14. Coordination services hold small, slowly changing metadata

ZooKeeper, etcd, and Consul often hold information such as “which node owns shard 7,” which lease is active, or which configuration version changed. Clients can watch for changes rather than polling continuously. These services are designed for small amounts of coordination data that change slowly; they are not intended to store every business event at high write rates.

A coordination service can help grant leases, create revisions, and notify members. It does not know which requests storage has applied, nor does it merge two business histories after a partition. Keep the coordination service and the business resource as distinct boundaries, then connect them with a token, conditional write, or suitable protocol.

The guarantee also depends on the operation, not just the product name. In the DDIA 2e example, ZooKeeper linearizes writes, but a read may be stale if it is not served by the current leader; etcd has provided linearizable reads by default since version 3. Apache Curator adds higher-level recipes over ZooKeeper, but the recipe layer does not automatically turn a stale read into a linearizable one. For a real deployment, check the semantics and configuration of the exact version and API being called.

Another example is Oracle RAC: multiple nodes access a shared-disk storage system, and the system uses a lock per disk page. Those locks are on the transaction critical path, so deployments usually dedicate a cluster-interconnect network for database nodes to communicate. This specialized example shows that fine-grained coordination can become a hot-path cost; it is not a reason to apply RAC or page-level locks to every system.

The book’s hands-on walkthrough uses Helm and `etcdctl` commands to demonstrate the primitives available when it was written. This note retains the meaning of CAS, TTL, renewal, and revisions; it does not present those commands as current installation instructions.

More specifically, the walkthrough relies on CoreOS etcd-operator and `etcdctl` commands from the etcd 3.1.0 era. The etcd-operator repository is now archived and read-only, so the book’s Helm commands should not be treated as a current deployment recipe. [Archived etcd-operator repository](https://github.com/coreos/etcd-operator).

Times such as “restart in 2 seconds” are not Kubernetes guarantees either. Startup and liveness probes can cause a container to restart after configured thresholds; a readiness probe only marks a Pod as not ready for traffic and does not itself restart the container. A controller creating a replacement Pod or a scheduler placing a Pod after a node failure are separate mechanisms, whose timing depends on configuration and cluster state. Measure recovery in the actual cluster instead of treating 2 seconds or 5 minutes as guaranteed availability. The [Kubernetes probe documentation](https://kubernetes.io/docs/concepts/workloads/pods/probes/) and [self-healing documentation](https://kubernetes.io/docs/concepts/architecture/self-healing/) describe these mechanisms.

## 15. When authority cannot be confirmed, stop actions that depend on it

If a worker loses its connection to the lease service, it cannot infer “I am probably still the owner” from old data in memory. For an operation where duplicates would break an invariant, the system must stop accepting more work or stop producing side effects until authority can be confirmed again.

This is a real trade-off: during a partition, the side that cannot confirm authority may have to reject or wait, reducing availability. Letting both sides write just to keep responses flowing can cause two owners to change the same resource. Choose failure behavior based on the consequence of the operation; a batch preview might be safe to retry, while a payment debit should not rely on “the lease probably has not expired.”

## 16. Example: two workers process the same monthly report

Suppose job `invoice/acct-42/2026-10` must update one result record. The lease service issues increasing tokens per job; storage keeps `highest_token` with the current result and validates both atomically. The TTL is 10 seconds. These numbers are assumptions for tracing the execution, not recommended settings.

1. Worker A receives token `70`, reads its input, and starts calculating the invoice.
2. After 8 seconds, A pauses for 15 seconds. It does not renew; the lease expires at second 10.
3. Worker B receives token `71`. Before writing the result, B registers token `71` at storage and reads the latest state.
4. B finishes the calculation and updates the report with token `71`. Storage saves the result and records generation `71` as the highest.
5. A resumes, finishes its old calculation, and sends a write with token `70`.
6. Storage compares `70` with `71` at the same write boundary and rejects A’s request.

In this trace, the lease lets B take over after A fails to renew; fencing prevents storage from accepting the old write after B has installed the new token. The two mechanisms address different parts of the failure.

## 17. Change one condition: B has not registered the new token

If B receives token `71` but has not sent it to storage, storage may still know only token `69` or `70`. A token-`70` write that arrives before `71` is registered may still be applied. The lease service granting new ownership does not send a magic signal to every resource.

B must therefore install the new token at the write boundary before performing work that depends on it, then continue from the storage state after that registration. If storage is replicated across several replicas, its replication protocol must make the barrier visible in the ordering the write path requires. If the side effect is an external API that cannot validate a token, the token alone is insufficient; the design boundary must change or the API’s own guarantees must be used.

Transfer question: does an expired lock prove that the old worker has stopped producing side effects? **No.** Expiry lets the lease service transfer ownership according to a timeout. The old process may resume, and an old request may still be on the network. The resource receiving the side effect must validate the latest generation; if it cannot validate a token, the design needs another protection and must state its limits.

## 18. Choose the coordination level that matches the requirement

| Need | Starting point | What still needs a decision |
| --- | --- | --- |
| Downtime is acceptable when one job runner fails | One replica and a supervisor restart | Do failure, deployment, and recovery time fit the SLA? |
| Several workers, one owner at a time | Lease/CAS through a coordination service | Who issues tokens, who enforces them, and what happens when the lease service is unreachable? |
| A leader manages a replicated database log | Consensus with terms/ballots and quorums | Which log must a candidate carry forward; what are the commit and linearizable-read rules? |
| A worker calls a resource outside the protocol | A token/revision validated by the resource, or a conditional operation | Can the resource check atomically; if not, how is the side effect made idempotent? |

Do not start with “which distributed lock should we use?” Start with the invariant, the resource where that invariant lives, and what condition the resource can validate when a request arrives.

## 19. Check your understanding

**If a worker fails to renew its lease on time, do we know it is dead?** No. We know the coordination service did not receive a renewal within the deadline; the worker may be paused or partitioned.

**Can a watchdog replace fencing?** No. A request may have left the process before the watchdog ran, or may be delayed on the network.

**If the lease service issued token `71`, will storage immediately reject every token `70`?** Not necessarily. Storage rejects it only after recording generation `71` in the atomic order used for writes.

**Why is checking the owner hostname insufficient after A loses and later regains the lease?** A stale request can arrive after a newer request. The hostname is the same, but the generation differs. An increasing revision distinguishes the two ownership periods.

**Does a Raft term replace a token at an object store?** Only if the object store or the side-effect receiver validates that term. Consensus inside one replicated log does not impose the term on every external system.

**Is a singleton restarted by a supervisor always worse than an election?** No. If downtime and deployment windows are acceptable, a singleton reduces the number of mechanisms that must coordinate. An election is worth adding when takeover benefits justify its coordination cost.

## Read next

- [Distributed systems: failures, clocks, and guarantees](/en/notes/system-design/distributed-failures-clocks-and-guarantees/): timeouts, linearizability, quorums, and consensus.
- [The lease expires, but the old writer keeps writing](/en/notes/database/distributed-locks-leases-and-fencing/): database behavior, delayed requests, and fencing at storage.
- *Designing Distributed Systems*, Chapter 9, PDF pp.108–120.
- *Designing Data-Intensive Applications*, 2nd ed., Chapter 10, PDF pp.425–467; sections on locks and leader election, consensus, epochs, quorums, coordination services, and fencing.
