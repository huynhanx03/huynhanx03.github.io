---
title: "Concurrency Bugs: Atomicity, Ordering, and Lost Wakeups"
category: "Operating System"
tags: ["concurrency", "race condition", "ordering", "deadlock"]
description: "Classify common concurrency bugs and turn invariants into specific synchronization mechanisms."
sources:
  - title: "C++ draft: Order and consistency"
    url: "https://eel.is/c%2B%2Bdraft/atomics.order"
  - title: "POSIX.1-2024: condition-wait semantics"
    url: "https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html"
updated: 2026-10-27
translationKey: "operating-system/concurrency-atomicity-ordering-bugs"
---

A race can do more than produce a wrong value in one variable. A thread may observe a partially updated state, a signal may arrive before a waiter sleeps, or reordering may publish data in the wrong order. Classifying the bug helps select the right primitive.

## Atomicity violation

A logical operation has multiple steps, and another thread interleaves between them. Suppose the balance is 100 and two requests each withdraw 80. Both read 100 and see sufficient funds; both may report success even though only one deduction remains in state. Individual reads and writes may be atomic, but the whole check-and-update sequence is not. The lock must cover the full invariant:

```text
lock(account)
if balance >= amount:
    balance -= amount
    result = success
else:
    result = insufficient_funds
unlock(account)
```

When state lives in a database, a transaction with a suitable condition can protect the invariant. Choose the right scope: a lock that is too narrow still permits interleaving; one that is too broad reduces concurrency.

## Ordering violation

A thread creates a worker before assigning `worker_config`; the worker may run immediately and read the pointer while it is still `NULL`. This is an **order violation**: the program needs initialization to happen before use but has not created a synchronization edge.

```text
Initializer: create worker → write worker_config → publish ready
Worker:                                wait for ready → read worker_config
```

Protect the `ready` predicate and `worker_config` with the same mutex; the worker waits in `while (!ready)`, while initialization writes the config, sets `ready = true`, and signals under that mutex. Another option is to publish the flag with a release store and read it with an acquire load that observes that value. Then payload writes before the release can be read safely after the acquire, provided there are no other concurrent payload writes. In C++, unsynchronized concurrent access to an ordinary payload may be a data race with undefined behavior; relaxed ordering alone does not publish the payload. In some languages, `volatile` only prevents certain optimizations; it does not replace thread synchronization ([C++ draft](https://eel.is/c%2B%2Bdraft/atomics.order)).

## Lost wakeup and predicates

A condition variable does not save a notification for a waiter that arrives later. If the predicate is protected by the same mutex, the waiter checks it in a `while` loop and calls `wait`; the API releases the mutex and blocks the waiter as one atomic operation. The producer locks that mutex to change the predicate, then notifies. On waking, the waiter reacquires the mutex and checks the predicate again, because a notification does not guarantee that the condition is still true when it runs ([POSIX.1-2024](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html)).

## Lock order and deadlock

Two threads acquiring locks in opposite orders can form a cycle. Apply a global order, combine locks, or use ownership/message passing. Document a lock hierarchy and keep it consistent across all code paths.

## Ask three separate questions while debugging

- **Atomicity:** which operations must form one unit with no interleaving?
- **Ordering:** which event must happen before another, and which primitive establishes that relation?
- **Lifetime:** can data or an object being read be replaced or freed while it is in use?

A mutex can solve all three if every reader and writer follows it. An atomic flag represents state; by itself it does not keep an object alive after another thread replaces or frees it.

## Finding bugs

- Draw the state/invariant and list every reader and writer.
- Mark synchronization edges: mutex, atomic, channel, or join.
- Consider lifetime and reclamation when pointers are shared.
- Use a race detector/thread sanitizer and stress schedules; they help find bugs but cannot prove their absence.
- When possible, create deterministic tests or barriers to force a suspicious interleaving.

## Summary

- Atomicity violations let another thread interleave with a multi-step operation.
- Ordering violations publish data in an invalid order.
- Lost wakeups result when predicate checks and waits are not synchronized.
- Inconsistent lock order causes deadlock.
- Detection tools help, but invariants and the memory model still need to be understood.

## Check your understanding

**Does making each variable atomic make check-then-act safe?** No.

**Is `volatile` always enough for producer-consumer?** No.

**Does a passing race detector mean there are no races?** No; it only observes executions that ran.

## Further reading

Barriers and producer-consumer are common coordination patterns; see how to organize synchronization by phase.
