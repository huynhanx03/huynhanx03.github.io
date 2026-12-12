---
title: "Condition variables: sleep until a condition may be true"
category: "Operating System"
tags: ["concurrency", "condition variable", "mutex"]
description: "Understand wait and signal, predicate loops, and why a notification is not data."
sources:
  - title: "The Open Group: pthread_cond_wait"
    url: "https://pubs.opengroup.org/onlinepubs/7908799/xsh/pthread_cond_wait.html"
updated: 2026-10-28
translationKey: "operating-system/condition-variables"
---

If a consumer repeatedly asks “does the queue have an item yet?”, it wastes CPU while the queue is empty. A condition variable lets a thread sleep and be woken when notified that related state may have changed.

A condition variable does not store the predicate for the program. The actual condition lives in data protected by a mutex, such as `queue.size() > 0`. A notification means “check again”; the thread must read the state while holding the lock.

## Waiting for a thread to finish

Suppose a parent thread wants to wait until its child finishes. Polling a `done` variable repeatedly wastes CPU, and reading or writing an ordinary shared variable without synchronization is not safe. Instead, protect the predicate with a mutex and use a condition variable:

```text
shared: done = false
        mutex m
        condition c

child:
  do the work
  lock(m)
  done = true
  signal(c)
  unlock(m)

parent:
  lock(m)
  while not done:
    wait(c, m)
  unlock(m)
  continue
```

If the parent locks first, it sees `done = false`; `wait` releases the mutex and then sleeps so the child can set `done = true` and signal. If the child finishes first, the parent sees `done = true` and does not sleep. The signal itself need not be stored because **the predicate remains in the program state**.

The observable order is therefore `parent begins → child finishes → parent continues`, even though the scheduler may interleave work in between. This order comes from waiting for the `done` predicate, not from the condition variable storing a signal.

This example explains condition variables, but if the only goal is to wait for a created thread to terminate, `pthread_join` is usually the more direct API. A condition variable is useful for waiting on an arbitrary application condition. See [thread lifecycle and join](/en/notes/operating-system/thread-lifecycle-api/).

## Producer-consumer pattern

```text
consumer:
  lock(mutex)
  while queue is empty:
    wait(condition, mutex)
  remove an item from the queue
  unlock(mutex)

producer:
  lock(mutex)
  add an item to the queue
  signal(condition)
  unlock(mutex)
```

APIs commonly guarantee that `wait` atomically releases the mutex as it begins sleeping and reacquires it before returning. The producer uses the same mutex to change the predicate, so it cannot slip between the consumer's predicate check and the start of its wait ([The Open Group](https://pubs.opengroup.org/onlinepubs/7908799/xsh/pthread_cond_wait.html)). Confirm the semantics of the specific language or API.

## Why use `while`, not `if`?

A thread can wake even though the condition remains false (spurious wakeup), another thread may take the item first, or a notification may wake several waiters when only one item exists. The `while` loop rechecks the predicate after reacquiring the protecting mutex.

With `if (queue is empty) wait(); remove item`, the queue may still be empty after waking and the operation can fail. This is a common logic bug caused by treating a notification as if it carried an item.

Follow a specific interleaving: the queue starts empty, consumers C1/C2 and producer P all use the same mutex. C1 checks the empty queue and calls `wait`, releasing the mutex. P adds item 7, signals C1, then unlocks. C1 is runnable but has not reacquired the mutex; C2 locks first, finds item 7, and removes it. When C1 finally returns from `wait`, the queue is empty again. A `while` sends C1 back to waiting; an `if` lets C1 remove a nonexistent item. No spurious wakeup is needed: a valid scheduling order is sufficient.

## Signal, broadcast, and lost wakeups

In POSIX, `signal` unblocks at least one waiter if any exist; do not depend on exactly one thread returning from wait. `broadcast` unblocks all current waiters. Choose based on how many threads can make progress. Broadcast can create a thundering herd if many threads compete for the same condition.

Under Mesa semantics (common in practice), signaling makes a waiter runnable; it does not hand over the mutex immediately or guarantee that the predicate remains true when the waiter runs. The waiter must reacquire the lock and recheck the condition in a `while` loop. Hoare semantics assumes the waiter runs immediately after a signal, but is harder to implement and is not the usual POSIX behavior. Holding the mutex while updating the predicate and signaling is easiest to reason about, although some APIs allow signaling after unlocking.

A lost wakeup can happen if the predicate is checked without synchronization and the thread begins waiting afterward: the producer changes the predicate and signals in between, then the consumer sleeps after the notification and may sleep forever. Both waiter and producer must use the same mutex when checking or changing the predicate; `wait` atomically releases the mutex and begins waiting under the API's semantics, closing that gap.

Sometimes one condition variable serves several different predicates, and `signal` may wake a waiter that cannot proceed. If the correct waiter cannot be selected, a **covering condition** uses `broadcast`: every thread wakes, takes the lock, and checks its own predicate. This is correct but may wake unnecessarily; if broadcast is the only way the code works, check whether predicates or condition variables should be separated.

## A bounded buffer needs two waiter groups

The opening pattern does not stop a producer when the queue is full. With capacity 1, producers must wait for `count < 1` and consumers for `count > 0`. A `while` protects each operation but does not ensure progress if both groups share one condition variable and only use `signal`.

Assume `count=0` initially, no timeout or external actor adds data, and each thread repeats its work:

| Step | Action under the same mutex | State afterward |
| --- | --- | --- |
| 1 | C1 and C2 each see an empty queue and wait on `changed` | C1/C2 asleep, count 0 |
| 2 | P adds 7 and signals C1 | C1 ready, C2 asleep, count 1 |
| 3 | P loops before C1, sees a full queue, and waits on `changed` | P/C2 asleep, count 1 |
| 4 | C1 removes 7; its signal may select C2 | P still asleep, count 0 |
| 5 | C2 rechecks, sees empty, and sleeps; C1 loops and sleeps too | All three asleep although P could add data |

No mutex is held forever; notification reached the wrong group. Spurious wakeups cannot be relied on to rescue liveness. Two condition variables sharing one mutex target the appropriate group:

```text
producer(value):
  lock(m)
  while count == capacity: wait(not_full, m)
  enqueue(value); count += 1
  signal(not_empty)
  unlock(m)

consumer():
  lock(m)
  while count == 0: wait(not_empty, m)
  value = dequeue(); count -= 1
  signal(not_full)
  unlock(m)
  return value
```

This is pseudocode: assume `enqueue/dequeue` do not update `count` themselves, no errors/cancellation occur, and the program has a separate shutdown protocol. The invariant `0 ≤ count ≤ capacity` holds under the mutex. With one item added or removed at a time, each change lets a waiter in the opposite group proceed; all still recheck in `while`. One CV with broadcast can also solve this problem but wakes extra threads. Two CVs do not inherently guarantee FIFO order or prevent starvation of an individual thread.

### Trace a ring buffer

Figure 30.11 implements the buffer as a circular array. `fill` is the next write position, `use` is the next read position, and `count` is the number of stored items. Assume capacity 3 and all three values start at 0:

| Operation | Slot used | `fill` | `use` | `count` | Queue in read order |
| --- | ---: | ---: | ---: | ---: | --- |
| Initial | — | 0 | 0 | 0 | empty |
| `put(A)` | 0 | 1 | 0 | 1 | A |
| `put(B)` | 1 | 2 | 0 | 2 | A, B |
| `put(C)` | 2 | 0 | 0 | 3 | A, B, C |
| `get()` returns A | 0 | 0 | 1 | 2 | B, C |
| `put(D)` | 0 | 1 | 1 | 3 | B, C, D |

After `put(C)`, `fill` wraps to 0 because the next slot is computed modulo capacity. `count` distinguishes full (`count = 3`) from empty (`count = 0`), even though `fill` and `use` can be equal in both states. In the Figure 30.11 style, `put/get` update `count` themselves; do not also increment/decrement it in the outer producer-consumer pseudocode above.

**Change the condition:** Capacity is 3, the queue is full, and two producers are waiting. A consumer removes one item and signals `not_full`; can both producers enqueue without rechecking? **No.** Only one slot is free. The first producer to acquire the mutex can consume it; the other must check `count` after reacquiring the mutex and wait again if full. Larger capacity does not turn a notification into ownership of a slot.

## When `signal` wakes the wrong waiter

Suppose two threads await allocations of 20 and 10 bytes. When only 15 bytes are freed, `signal` may wake the thread needing 20 bytes. It checks its predicate, sees insufficient memory, and sleeps again; the thread needing 10 bytes remains asleep even though it could proceed. If there is no way to select the right waiter, `broadcast` wakes both so each can recheck. This is a covering condition: it trades extra wakeups and lock contention for correctness, but can create a thundering herd when many waiters wake and only a few can progress.

A monitor binds data and operations to an implicit mutex: only one thread is inside the monitor at a time. A counting semaphore can be built with a monitor: `wait` waits while the permit count is zero, then decrements it; `post` increments the count and signals a waiter. With pthreads, an implicit monitor becomes an explicit mutex; `pthread_cond_wait` receives the mutex, releases it while sleeping, and reacquires it before returning.

Some languages provide monitors directly. Java uses `synchronized` to protect a method or object. Early single-condition `wait/notify` APIs may wake the wrong waiter type in producer-consumer code; `notifyAll` is correct but can wake extra threads. Multiple condition variables or separate `Condition` objects for each predicate help target the right waiters.

## Timeouts and cancellation

A timed wait needs to recheck the predicate after waking; a timeout does not prove that the condition cannot become true immediately afterward. Canceling a waiting thread must leave the mutex and invariants in a valid state. Use the API's cleanup mechanism rather than assuming a thread can disappear without consequences.

## Summary

- The predicate lives in application state; a condition variable coordinates waiting.
- `wait` commonly releases the mutex while sleeping and reacquires it before continuing.
- Always check the predicate in a `while` loop after waking.
- A signal is not data and does not guarantee that the condition is true.
- Broadcast, timeouts, and cancellation need to fit waiter count and invariants.

## Check your understanding

**Does receiving a signal prove that the queue has data?** No. Recheck the predicate under the mutex.

**Can `if` safely replace `while`?** No. Spurious wakeups or another thread taking the resource can make the predicate false again.

**Does a condition variable replace a mutex?** No. The mutex protects the predicate and shared state.

## Sources checked

*Operating Systems: Three Easy Pieces*, Chapter 27, §27.4 (supplied PDF pp. 305–308), introduces pthread condition wait/signal and the associated mutex. [OSTEP, Condition Variables](https://pages.cs.wisc.edu/~remzi/OSTEP/threads-cv.pdf), §§30.1–30.4: supplied PDF pages 346–359, chapter-local pages 1–14, especially Figures 30.1–30.13. [POSIX.1-2024: condition waits](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_cond_clockwait.html) specifies mutex release/reacquisition and predicate checking; [POSIX.1-2017: signal/broadcast](https://pubs.opengroup.org/onlinepubs/9699919799/functions/pthread_cond_broadcast.html) distinguishes at least one waiter from all waiters. Numerical examples here are reasoned illustrations, not executed programs.

## Read next

A semaphore also lets threads wait, but it stores a count of permits instead of being tied directly to an arbitrary predicate.
