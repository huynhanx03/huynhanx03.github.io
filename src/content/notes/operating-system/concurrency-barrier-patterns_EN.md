---
title: "Synchronization Patterns: Barriers, Producer–Consumer, and Rendezvous"
category: "Operating System"
tags: ["concurrency", "barrier", "producer consumer", "synchronization"]
description: "Use barriers to synchronize phases, queues to provide backpressure, and rendezvous to coordinate two parties."
updated: 2026-10-30
translationKey: "operating-system/concurrency-barrier-patterns"
---

Primitives such as mutexes, semaphores, and condition variables are tools; a **synchronization pattern** describes how multiple threads combine them to achieve a goal. A named coordination pattern helps reveal the invariant and failure modes before code is written.

## Producer–consumer with a bounded queue

Suppose a queue has capacity N, its head/tail are protected by a mutex, and condition variables represent two predicates: **not_empty** and **not_full**.

- A producer waits while the queue is full; after adding an item, it wakes a consumer waiting for a nonempty queue.
- A consumer waits while the queue is empty; after removing an item, it wakes a producer waiting for space.
- Finite capacity creates **backpressure**: upstream work slows down instead of allowing memory use to grow without bound.

Check the predicate in a **while** loop, not an **if**: a condition-variable wake-up only says “check again”; it does not guarantee that the predicate remains true when the thread reacquires the mutex. For example, two consumers may wake, but the first takes the only item, so the second must wait again.

| Time | Queue | Producer | Consumer |
| --- | --- | --- | --- |
| Initially | empty | runnable | waits on not_empty |
| Producer adds X | [X] | running | woken |
| Consumer takes X | empty | may wait if the queue was full | continues |
| Queue closes | no new items | exits/finishes | drains remaining work, then exits |

Shutdown is part of the protocol. Agree on a sentinel, a closed flag plus broadcast, or cancellation; wake every waiter so none remains stuck. See [Producer–consumer with condition variables](../producer-consumer-condition-variables/) for a full bounded-buffer invariant and trace.

## A barrier divides work into phases

A barrier is a group rendezvous point. If it requires N threads, each thread finishes its part of phase k and calls pthread_barrier_wait; no thread proceeds to phase k+1 until all N have arrived.

For example, four workers compute partial sums of an array. Each writes partial[i], then waits at a barrier. After all four arrive, one thread can combine the four sums for phase 1; the group then uses that result in phase 2.

| Phase 0 | Waiting | Phase 1 |
| --- | --- | --- |
| W0 computes partial[0] | W0 arrives first | The group can read all four partial results |
| W1 computes partial[1] | W1 waits | One worker combines the results |
| W2 computes partial[2] | W2 waits | Workers begin the next phase |
| W3 computes partial[3] | W3 arrives last, releasing the barrier | The barrier is reused in the next round |

Under POSIX, one unspecified thread receives PTHREAD_BARRIER_SERIAL_THREAD; the others receive 0. Code can use the special return to select one worker for the combine step, but must not assume it is the last thread to arrive or the same thread in the next round.

A barrier synchronizes the phase and gives pre-barrier operations the ordering required by the API. It is not a mutex for code after the barrier: if several threads write the same variable afterward, ownership or a separate lock is still needed.

## When a participant never arrives

A barrier has a fixed count of N participants. If one thread fails, returns early, or waits forever on I/O before arriving, the threads that did arrive may wait forever. A barrier therefore fits work whose participant count and progress are coordinated. For workers that may be cancelled or fail, the application needs a protocol to report failure to a coordinator, wake waiters, or stop the computation. A POSIX barrier does not automatically enter a “broken state” and repair application control flow.

Reusing a barrier across phases also requires every thread to agree on the same phase order. If one thread gets out of step, rounds can mix or deadlock. A worker pool that needs cancellation, timeouts, or a changing participant count may use a generation counter guarded by a mutex and condition variable instead.

## Rendezvous and pipelines

A **rendezvous** requires two parties to meet to exchange data or acknowledge a step; the faster party waits for the slower one. It is useful when each message must be paired immediately, but it does not buffer bursts.

A **pipeline** divides processing into stages connected by queues. One stage reads requests, the next parses them, and the last writes results. Queue capacity limits in-flight work: a full queue applies backpressure. Long-run throughput is limited by the slowest stage; adding workers to other stages may only grow queues and latency.

## Choose a pattern from its invariant

- Need to bound in-flight work and separate producers from consumers: bounded queue.
- Need every worker to finish one round before starting the next: barrier.
- Need two parties to exchange together without retaining a message: rendezvous.
- Need streaming work in several steps: pipeline; measure capacity and the bottleneck stage.
- For every pattern, define closing, failure, cancellation, and how waiting threads are awakened.

## Check your understanding

**Does an items semaphore protect head and tail?** No. It counts items; the queue still needs a mutex or a concurrent-queue algorithm to protect its structure.

**Does a barrier make all workers finish at the same instant?** No. Fast workers wait at the barrier; after it opens, the scheduler still runs them at different times.

**Does making the queue very large always improve throughput?** No. It may only allow backlog and latency to grow before downstream work finishes.

## Further reading

- [Condition variables](../condition-variables/) explains predicate-based wait loops.
- [Producer–consumer with condition variables](../producer-consumer-condition-variables/) goes deeper into the bounded-buffer protocol.
- [Deadlocks and livelocks](../deadlocks-and-livelocks/) distinguishes valid waiting from a system that has stopped progressing.

## Sources

- [POSIX Programmer's Manual: pthread_barrier_wait(3p)](https://man7.org/linux/man-pages/man3/pthread_barrier_wait.3p.html), reusable barriers and the PTHREAD_BARRIER_SERIAL_THREAD return value.
- [GNU C Library manual: POSIX Barriers](https://www.gnu.org/software/libc/manual/html_node/POSIX-Barriers.html), initializing barriers by participant count and the result of each round.

