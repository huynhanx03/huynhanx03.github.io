---
title: "Deadlock, livelock, and starvation"
category: "Operating System"
tags: ["concurrency", "deadlock", "livelock", "starvation"]
description: "Distinguish three ways concurrent work can fail to complete, understand deadlock conditions, and learn prevention strategies."
updated: 2026-10-28
translationKey: "operating-system/deadlocks-and-livelocks"
---

Two threads can avoid corrupting data and still fail to finish their work. **Deadlock** is a group of threads waiting for resources held by one another, forming a dependency cycle. **Livelock** means threads remain active but keep yielding or changing state without making progress. **Starvation** means a thread is repeatedly denied a resource.

## A deadlock example

Thread A holds lock L1 and waits for L2; thread B holds L2 and waits for L1. Neither can continue:

```text
A: lock(L1) ── waits for L2
B: lock(L2) ── waits for L1
```

The system may still use the CPU elsewhere, so deadlock does not mean the entire machine has frozen. A deadlocked process may hold resources and cause later requests to queue up.

Dining philosophers illustrates circular waiting: each person picks up the left fork and waits for the right. If everyone takes the left fork first, each holds one resource and waits for the neighbor, forming a circular wait. Numbering the forks and always taking them in a global order breaks the cycle; in the five-person example, letting one person take forks in reverse order also breaks symmetry. This removes that deadlock cycle but does not by itself guarantee fairness.

## Coffman's four conditions

Classical deadlock requires all four conditions at once:

1. **Mutual exclusion:** a resource can be used by only one party at a time.
2. **Hold and wait:** a thread holds resources while waiting for more.
3. **No preemption:** a resource cannot be forcibly taken from a thread.
4. **Circular wait:** a cycle of resource dependencies exists.

Deadlock prevention breaks a condition, for example by imposing a global lock order, acquiring all resources at once, or using suitable timeouts and cancellation. A timeout is not a universal solution: an operation may have caused side effects before timing out.

For a function that acquires multiple dynamic locks, assign each lock a **stable rank** and acquire them in ascending rank order. Callers passing `L1,L2` and `L2,L1` then follow the same order. Do not use raw pointer comparison as a universal rule: ordering unrelated objects depends on the language and runtime. `trylock` followed by releasing an acquired lock when the next lock is busy can also avoid circular waiting; however, two threads may repeat the same pattern and livelock, so random backoff may help. On retry, release any auxiliary resources and undo state changes already made. Lock ordering is usually simpler and easier to verify than a retry protocol.

A lock hierarchy works only if every call path follows it, including nested helpers and callbacks. When an API needs to hold two object locks at once, state the order in its contract or route the operation through an abstraction with one consistent order; fixing one call site can leave another deadlock path intact.

Locks hidden inside an API still create dependencies. For example, `v1.addAll(v2)` may lock both `v1` and `v2`; if another thread concurrently calls `v2.addAll(v1)` and each call locks its target first, the calls acquire locks in opposite orders. The caller sees no `lock` operation, but the cycle is real. An API that touches multiple objects should impose a stable lock order itself or clearly document the order callers must follow.

Distinguish three strategies: **prevention** breaks a necessary condition (commonly circular wait); **avoidance** grants resources or schedules only when future needs and safe states are known (for example, the Banker’s algorithm), so it is rarely used for general workloads; **detection/recovery** lets deadlock occur, finds a cycle, then kills, rolls back, or restarts a victim. Each trades design cost, concurrency, and recovery capability differently.

Breaking **hold-and-wait** by requiring every lock at once can reduce concurrency and force callers to know a function's internals. A global gate before every lock acquisition also breaks cycles, but becomes a contention point. `trylock` avoids holding one lock while waiting for another, but retries without a backoff policy can livelock. Choose a response from the actual dependency structure rather than applying one trick to every lock.

### Avoid deadlock through scheduling

A scheduler can avoid deadlock when it knows in advance which locks each thread may need. The book's example uses two locks, `L1` and `L2`, and two CPUs:

| Thread | May need `L1` | May need `L2` |
| --- | --- | --- |
| `T1` | Yes | Yes |
| `T2` | Yes | Yes |
| `T3` | No | Yes |
| `T4` | No | No |

The scheduler prevents `T1` and `T2` from running at the same time, but can run `T3` alongside either one: `T3` takes only `L2`, so it cannot hold one lock while waiting for the other and close a cycle. If `T1`, `T2`, and `T3` can all need both locks, a safe schedule may have to serialize all three. This trades concurrency for a safety guarantee and is practical only when the scheduler knows the task set and its resource needs in advance. The Banker's algorithm is a related idea that needs declared maximum demands and allocation state.

## Livelock and starvation

Two threads may each release a lock on conflict and retry at the same time. They stay active but neither obtains the resource. Random backoff or fair coordination can help.

Starvation commonly results from fixed priorities or unfair scheduling/resource allocation. Aging, quotas, and fairness queues reduce the risk but may lower throughput elsewhere.

## Prevention and detection techniques

- Define a lock-acquisition order and document it in code.
- Keep critical sections short; avoid I/O or callbacks while holding a lock.
- Use try-lock or timeouts when semantics permit and provide a rollback plan.
- Collect thread dumps or stack traces when the system stalls.
- Log lock waits with resource identity and duration.

Deadlock detection can use a wait-for graph: nodes represent threads or resources, and edges represent waiting or ownership. A cycle indicates a candidate dependency cycle; exact conclusions depend on the resource model and whether resources can be shared.

For example, A holds `L1` and waits for `L2`, while B holds `L2` and waits for `L1`. The wait-for graph contains `A → B` and `B → A`; the cycle shows that they are waiting on each other. With one instance of each resource, this cycle indicates deadlock. If a resource type has multiple instances, a cycle alone is not enough; account for available instances, current owners, and outstanding requests.

## Avoiding locks still requires progress guarantees

A CAS loop can update state without holding a mutex. If one thread retries because the value changed, other threads may still complete; this is generally **lock-free** progress. But one thread may retry indefinitely and starve. **Wait-free** is stronger: each operation completes in a bounded number of its own steps. A CAS loop does not by itself guarantee wait-freedom.

For example, to add `delta` to `x`, a thread reads the old value, computes a new one, and attempts to replace `x` only if it still equals the old value:

```text
repeat:
    old = atomic_load(x)
    new = old + delta
until compare_exchange(x, old, new) succeeds
```

If another thread changes `x` after the read, the comparison fails and this thread recomputes from the new value. This avoids an explicit lock for a simple update, but heavy contention can cause repeated failures; it does not by itself ensure node lifetime, safe publication of related fields when the memory order is wrong, or fairness for an individual thread.

A lock-free linked list must also handle object lifetime: after removing a node, memory cannot be freed while another thread may still read it. Hazard pointers, epoch-based reclamation, or an equivalent mechanism is needed to protect reclamation. Removing a mutex does not remove synchronization, progress, or memory-safety problems.

## Summary

- Deadlock is circular waiting; livelock is activity without progress; starvation is repeated denial.
- Coffman's four conditions provide a framework for deadlock prevention.
- Lock ordering is a practical way to break circular wait.
- Timeouts need side-effect semantics, not just error handling.
- Thread dumps and wait-for graphs help find causes.

## Check your understanding

**Does deadlock always make CPU utilization zero?** No. Other threads can still run.

**Does a timeout guarantee that an operation was rolled back?** No. It may have committed in another layer.

**Is livelock the same as deadlock?** Both fail to complete, but livelock continues consuming work and changing state.

## Read next

Event-based concurrency uses an event loop instead of one thread waiting for each I/O operation; it solves a different class of problem and does not remove every race.

Source: OSTEP, chapter 32, §§32.1–32.4, Figures 32.1–32.2.
