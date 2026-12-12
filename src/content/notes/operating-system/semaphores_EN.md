---
title: "Semaphores: counting permits and coordinating work"
category: "Operating System"
tags: ["concurrency", "semaphore", "synchronization"]
description: "Use counting semaphores to limit resources and signal events, while distinguishing them from mutexes."
updated: 2026-10-28
translationKey: "operating-system/semaphores"
---

A semaphore is a synchronization primitive with a count, commonly described as the number of available **permits**. `wait` takes a permit; if none is available, the caller waits. `post` adds a permit and may wake a waiter. With POSIX semaphores, the value never drops below zero: if it is zero, `sem_wait` blocks until a permit becomes available.

Think of a semaphore as a protocol among threads, not just a number. Define who may call `post`, which resource or event each `wait` represents, and how a permit is returned on error or timeout paths.

The initial value determines the protocol being represented:

| Initial value | Typical use | Meaning |
| --- | --- | --- |
| `1` | `wait` before and `post` after a critical section | Only one thread can take the permit: a binary semaphore used like a lock |
| `N` | Each task takes a permit and returns it when done | At most `N` tasks use the resource concurrently |
| `0` | The event producer calls `post`; the waiter calls `wait` | No permit exists until the event is reported |
| `empty = N`, `full = 0` | A producer takes `empty`; a consumer takes `full` | Count empty slots and occupied slots separately in a buffer |

These are different protocols built from the same primitive. For example, a semaphore initialized to `0` can retain an event reported early; one initialized to `1` usually represents permission to enter a critical section. Do not choose the initial value merely because it “looks like the number of threads.”

## A semaphore limits resources

Suppose a pool has five connections. Initialize a semaphore with five permits. Each worker takes a permit before borrowing a connection and returns it afterward. If every access follows this protocol, a sixth worker waits instead of borrowing a sixth connection. The semaphore limits only workers that use it; code that bypasses the permit can still exceed the pool's limit.

If a caller forgets to return a permit on an error path, effective capacity gradually shrinks. Use scope cleanup, `finally`, or `defer` as appropriate to the language. Ensure each acquired permit is released exactly once, including on timeout or cancellation.

## A semaphore signals producer-consumer work

One approach is a semaphore named `items` initialized to zero: a producer adds an item and posts; a consumer waits before removing an item. Each `post` adds a permit, so multiple events can accumulate while the receiver has not run. The queue still needs a mutex to protect its internal structure when multiple producers or consumers access it. The semaphore counts available items; it does not protect the head and tail links.

For a bounded buffer of capacity `N`, initialize `empty = N` and `full = 0`. A producer waits on `empty`, locks the mutex only while writing a slot or index, unlocks, then posts `full`. A consumer does the reverse: wait on `full`, lock while removing an item or updating an index, unlock, then post `empty`. Do not hold the mutex while waiting on `full` or `empty`: if a consumer sleeps while holding the mutex, a producer cannot enter to create an item and wake it, causing deadlock.

A semaphore can coordinate a completion event with initial value zero. There are two schedules, but both let the parent proceed only after the child reports completion:

| Schedule | Permit state | What happens |
| --- | --- | --- |
| Parent calls `wait` first | `0 → -1` in the abstract waiting model; the parent sleeps. The child's `post` makes a waiter ready. | The parent continues when awakened. POSIX values do not fall below zero; this is only the book's way of drawing the wait queue. |
| Child calls `post` first | `0 → 1`; there is no waiter yet. The parent's later `wait` changes `1 → 0`. | The parent takes the retained permit without sleeping. |

This differs from a condition variable: a signal with no waiter is not remembered. With a condition variable, the program stores a separate predicate, checks it while holding a mutex, then waits using the protocol that releases and reacquires that mutex; a semaphore retains permits like an event counter. `pthread_join` is usually the more direct API when the only goal is to wait for a thread to finish.

An educational semaphore can be built from a mutex, condition variable, and counter. Read it in three steps:

1. `wait` locks the mutex. While `value == 0`, it calls `cond_wait` in a `while` loop; waiting atomically releases the mutex while asleep and reacquires it before returning.
2. When `value > 0`, `wait` decrements the counter exactly once and unlocks. The `while` loop checks the condition again after every wakeup, including when another thread took the permit first.
3. `post` locks the mutex, increments the counter first, signals one waiter if present, and unlocks. The permit remains in the counter if nobody is waiting yet.

This implementation keeps the counter nonnegative; the condition variable tracks sleepers. The book's abstract pseudocode may use a negative semaphore value whose magnitude represents the number of waiters. Those are different representation models, not a negative value POSIX callers can rely on. A custom synchronization primitive also needs careful initialization, destruction, error handling, and process-sharing; educational pseudocode is not a production implementation.

A counting semaphore does not necessarily have ownership like a mutex. Many APIs allow another thread to post to signal an event. This makes semaphores useful for coordinating producers and consumers, but also makes permit bugs difficult to trace if the protocol is unclear.

With `N = 2`, the initial state is `(empty, full) = (2, 0)`. A producer takes an `empty` permit, locks the queue, writes a slot and advances the write index, unlocks, then posts `full`; the state becomes `(1, 1)`. A consumer takes a `full` permit, locks the queue, reads a slot and advances the read index, unlocks, then posts `empty`; the state returns to `(2, 0)`. The semaphores count empty/full slots; the mutex protects the slots and indexes.

Two common bugs explain why this order matters. Without the mutex, two producers can read the same write index and overwrite the same slot. If a thread locks the mutex before waiting on `full` or `empty`, it can sleep while holding the mutex; the only thread that could make the predicate true cannot enter the critical section to change the queue.

## Reader-writer locks and starvation

A reader-writer lock allows several readers at once while a writer needs exclusive access. The simple semaphore design in the book uses a small mutex to protect the `readers` counter and a `writelock` semaphore: the first reader closes the writer gate, and the last reader opens it. Other readers only increment or decrement the counter. This protects the data, but new readers may keep entering while a writer waits: active readers keep the gate closed, and later readers can enter before the count reaches zero. With reader-preferred behavior, a writer can starve.

Use a reader-writer lock only when concurrent reads are common enough to justify the extra counter, cache-line traffic, and fairness complexity. Check the fairness policy of the target API; the name “read lock” does not promise which side will be preferred.

## Dining philosophers: break the wait cycle

Each philosopher needs two neighboring forks. If everyone takes the left fork first and then waits for the right one, each holds a fork while waiting for the next philosopher. The waits form a cycle, and nobody can reach the step that releases a fork.

One way to break the cycle is to define a global resource order: always acquire the lower-numbered fork first. If every thread takes locks only in increasing order, a wait chain cannot return to a lower-numbered resource and form a cycle. In the five-philosopher example, the last philosopher can instead take the right fork before the left, breaking the final link in the cycle. After acquiring both resources, a philosopher eats and releases both forks. This prevents deadlock from a wait cycle, but does not choose who runs next or guarantee fairness.

Preventing deadlock does not prevent starvation. A philosopher may keep losing a race while the system as a whole continues to make progress; fairness needs its own policy.

## POSIX API and permit-design risks

`sem_wait` can be interrupted by a signal; POSIX code should check its return value and `errno` (often retrying after `EINTR` if the protocol allows it). `sem_post` can fail if the semaphore is invalid or its value would exceed the limit. For interprocess coordination, the semaphore must live in shared memory or be a named semaphore; check support on the target operating system.

## Mutex or semaphore?

| Need to represent | Commonly suitable primitive |
| --- | --- |
| Only one thread enters a critical section | Mutex |
| At most N concurrent operations | Counting semaphore |
| Sleep until an application predicate is true | Condition variable + mutex |
| Wait for a thread to finish | Join/future |

This is a guide, not a replacement for a specific API's behavior. A binary semaphore may have one permit like a mutex, but ownership semantics and use differ. Choosing the right abstraction makes invariants easier to understand.

## Semaphores and condition variables are not automatic substitutes

A semaphore can model some events with permits, but it is not the same as a condition variable. A permit remains for a later `wait`; a condition-variable signal only wakes a current waiter, while the real condition must live in an application-managed predicate. That is why a condition-variable loop checks the predicate under a mutex and waits in a `while` loop.

The reverse direction is not simple either: wrapping a semaphore around a condition variable does not by itself make a correct condition-variable API. An implementation must coordinate the predicate, waiter registration, and mutex release so a signal cannot slip into the gap between “the condition was checked” and “the thread is asleep.” If every signal becomes a permit without being tied to the state being awaited, a later waiter might consume an old permit even when the current predicate is false. Use a condition-variable API directly when waiting for a predicate; use a semaphore when counted permits or events are the natural model.

## Risks in permit design

- Initializing the wrong number of permits allows too many or too few tasks.
- Repeated posts can exceed the intended limit if the semaphore has no cap.
- Forgetting to post leaks a permit and can leave waiters blocked.
- Acquiring multiple semaphores in inconsistent order can deadlock.
- A timeout must clearly handle whether the task acquired a permit.
- Semaphore APIs usually do not promise which waiter runs next; do not assume FIFO unless the documentation guarantees it.

## Summary

- A semaphore represents permits; wait takes one, and post adds or returns one.
- Use it to limit resources or coordinate events under a clear protocol.
- A queue used with semaphores still usually needs a mutex for its structure.
- Ownership semantics differ from a mutex.
- Every acquire needs exactly one release on every path.

## Check your understanding

**Is a semaphore with value 1 always the same as a mutex?** No. Ownership semantics may differ.

**Does an `items` semaphore replace a lock for a queue?** No. It counts available items; the queue structure still needs protection.

**How many permits should a pool of 10 resources usually start with?** Ten, provided each permit corresponds to one resource and is returned when that resource is released.

**If the child reports completion before the parent calls `wait`, does the parent miss the event?** No. `post` leaves a permit, which the later `wait` consumes.

**Why not lock the queue mutex before calling `wait(full)`?** The consumer could sleep while holding the mutex. The producer needs that mutex to add data and post `full`, so neither can make progress.

## Read next

Using locks, semaphores, and resources in inconsistent orders can create [deadlocks](/en/notes/operating-system/deadlocks-and-livelocks/).

Sources: OSTEP, chapter 31, §§31.1–31.8, Figures 31.1–31.16; Linux man-pages [`sem_wait`](https://man7.org/linux/man-pages/man3/sem_wait.3.html), [`sem_post`](https://man7.org/linux/man-pages/man3/sem_post.3.html), and [`sem_overview`](https://man7.org/linux/man-pages/man7/sem_overview.7.html).
