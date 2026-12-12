---
title: "Thread APIs: creating, joining, and ending threads"
category: "Operating System"
tags: ["thread", "pthread", "concurrency"]
description: "Understand thread lifecycles, joining, result passing, and common errors caused by unmanaged lifetimes."
updated: 2026-10-27
translationKey: "operating-system/thread-lifecycle-api"
---

A thread is an execution flow with its own program counter, registers, and stack. It usually shares process-level resources such as the heap and file descriptors. Thread APIs let a program create workers, wait for results, and decide when thread resources can be reclaimed.

Each thread has its own PC and registers. When a CPU switches threads, the runtime or kernel saves the old thread's state and restores the new one. Because threads in a process share an address space, switching between them usually does not require changing the page table as switching to another process would. Each thread also needs a stack for local variables, arguments, and return addresses. Multiple stacks make the address-space layout more complex and consume space; a stack that is too large or deep recursion can hit a limit or guard page.

## Creating a thread does not determine when it runs

After a thread is created, the scheduler may run it immediately, continue the calling thread, or interleave both. Do not infer execution order from creation order. If the main thread needs data produced by a worker, it must wait or synchronize instead of reading immediately.

A conceptual C/POSIX example:

```c
pthread_t worker;
pthread_create(&worker, NULL, run_task, argument);
pthread_join(worker, NULL);
```

This is illustrative code. A real program needs the proper header, error checking, and a function with the correct signature. POSIX `pthread_join` waits for a joinable thread to finish and collects its status and related resources.

POSIX thread functions commonly return zero on success and the error number directly on failure; do not assume they set `errno` like many system calls. Handle the return value according to the application’s error policy. If you join a worker immediately after creating it, the caller stops to wait, so those workers cannot run in parallel. A program commonly creates the required group of workers first, then joins each one.

In POSIX C, `pthread_create` takes a function pointer of type `void *(*start_routine)(void *)`, one `void *` argument, and optional thread attributes (often left at their defaults). `pthread_join` can receive the result through a `void **`. Since `void *` is flexible, the caller and worker must agree on the data type, casting, and ownership. Do not return a pointer to a worker's local stack variable: that storage's lifetime ends when the function returns. Use allocated storage with clear ownership, an object that outlives the worker, or a suitably protected result structure.

## Joining and lifecycle

POSIX threads are normally created **joinable**, unless the creation attributes request detached state. `pthread_join(t, &result)` waits if `t` is still running; if it has already terminated, the call returns immediately and can provide its `void *` result to the caller. Joining collects the result and confirms that the worker has terminated; it does not cancel the worker or lock all shared data.

| State | What the caller can do | Who reclaims thread resources? |
| --- | --- | --- |
| Joinable, still running | Call `pthread_join`; the caller waits until the thread terminates | Not reclaimed yet |
| Joinable, terminated | Join returns immediately, collects the result, and confirms termination | The caller collects it through join; if join is forgotten, metadata may remain allocated |
| Detached, still running | Cannot wait with `pthread_join` or get a result through join | The runtime reclaims resources when the thread terminates |
| Detached, terminated | There is no join operation to collect a result | The runtime has reclaimed the thread resources |

Join creates a synchronization boundary: after a successful join, the caller knows that the worker's actions before termination are complete and can read its result under the API and memory-model contract. It does not protect a variable that another thread is still changing. Detached state can fit a worker that runs to completion without a result collected through join; keeping it joinable makes completion explicit when the caller needs to know the worker has finished. Every thread needs a suitable reclamation policy, or a program that repeatedly creates workers can retain metadata for terminated threads.

Terminating a thread is not the same as terminating its process. A worker returns from its start routine to terminate itself. If the `main` thread returns from `main`, the process terminates and its other workers stop with it; if `main` calls `pthread_exit`, the main thread terminates while other threads may continue. The process terminates when its last thread terminates. An application should coordinate shutdown instead of expecting detachment to keep a process alive.

Do not keep a pointer to a parent's stack variable for a worker to use after that variable's lifetime ends. Also decide who owns arguments and results and who frees them. Lifetime errors are often mistaken for data races.

## Passing results

A thread can write a result into a structure passed through a pointer; the parent can read it after joining. The join synchronization point generally ensures that writes completed before the worker exits are visible to the joining thread under the API and memory model. If several workers write the same structure, they still need partitioned output or synchronization.

A good pattern is to give each worker its own output region, then combine the results after joining. This reduces locking and clarifies ownership. If a worker must stop early, cancellation APIs require cleanup rules; do not forcibly terminate a thread while it holds a lock or updates shared data.

## Cancellation is a request, not a thread kill switch

`pthread_cancel(t)` sends a request to thread `t`; success means the request was sent, not that the thread has stopped. For ordinary POSIX threads, cancellation is enabled by default and its default type is **deferred**: the worker acts on the request at a cancellation point such as `pthread_cond_wait`, rather than being interrupted arbitrarily in the middle of an update. If the worker temporarily disables cancellation, the request remains pending until cancellation is enabled again. Asynchronous cancellation can interrupt at an arbitrary point, risking a broken invariant or a held lock, so application workers should generally avoid it.

When cancellation is acted upon, registered cleanup handlers run in reverse registration order, then thread-specific-data destructors run, and then the thread terminates. Only `pthread_join` confirms that cancellation has completed; the join result is `PTHREAD_CANCELED`. If the worker is in `pthread_cond_wait`, POSIX requires the mutex to be reacquired before the first cleanup handler runs. A handler can then clean up state under the lock, but must explicitly unlock it; otherwise other threads may become stuck. Cancellation does not roll back an operation in progress or automatically protect application resources.

For many thread pools, cooperative shutdown is easier to reason about: stop accepting new tasks; set a `stopping = true` predicate under the mutex; broadcast on condition variables where workers or producers may be waiting; let each thread wake, reacquire the mutex, and check the predicate. A producer waiting because the queue is full must see `stopping` and exit without enqueueing another task. Then join every thread that may still use these objects before destroying the mutex, condition variables, and queue. With a drain policy, workers process tasks already in the queue before exiting. With a discard policy, the application must define who cancels those tasks and releases their resources. `broadcast` wakes threads so they can check state; it does not guarantee that they all run immediately.

## Compile the program

With GCC on a supported Unix target, use the `-pthread` option for compilation and linking, for example: `gcc -Wall -Wextra -pthread worker.c -o worker`. This option can set both compiler and linker flags; the equivalent invocation depends on the toolchain and operating system.

## Thread pools

Creating a thread for every task can be expensive and can cause the thread count to grow without control. A thread pool keeps a fixed set of long-lived workers and places tasks in a queue. A pool needs policies for its size, backpressure, errors, shutdown, and pending tasks.

A pool that is too small can become blocked by tasks doing synchronous I/O; a pool that is too large increases context switching and contention. Choose worker counts based on the workload and measurements, rather than always setting them equal to the number of CPUs. For workers waiting on condition variables, the `stopping` + `broadcast` + `join` procedure above defines a clear boundary: stop accepting work, wake waiters, let each worker exit through its predicate, then release the objects they used.

## Summary

- Threads share much process state but have separate flows of control.
- The scheduler determines execution order; creating a thread does not guarantee when it runs.
- Join and detach define how a thread's lifecycle is collected and completed.
- A terminated joinable thread still needs to be joined; a detached thread is reclaimed automatically but its result cannot be collected with join.
- Passing pointers requires clear ownership and lifetime rules.
- Cancellation sends a request; cleanup, mutexes, and invariants need an explicit policy.
- A thread pool avoids repeated creation costs but needs planned backpressure and shutdown.

## Check your understanding

**Does a new thread always run after the `create` call?** No. The scheduler may run it immediately.

**Does joining protect every object shared by other threads?** No. It synchronizes at the completion boundary of the thread being joined.

**Does a zero return from `pthread_cancel` prove that the worker has stopped?** No. It means only that the request was sent successfully; join confirms termination.

**Will more pool workers always make a program faster?** No. Too many workers can increase contention and context switches.

## Read next

Next: [Locks and mutexes](/en/notes/operating-system/locks-and-mutexes/).

## Sources checked

- *Operating Systems: Three Easy Pieces*, Chapter 26, §§26.1–26.2 (supplied PDF pp. 284–287), describes thread state, per-thread stacks, a shared address space, thread creation, and nondeterministic scheduling order.
- *Operating Systems: Three Easy Pieces*, Chapter 27, §§27.1–27.2 (supplied PDF pp. 299–303): create/join signatures, argument/result passing, lifetime, and why creating then immediately joining does not provide parallelism.
- [POSIX.1-2024: pthread_create](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_create.html) and [pthread_join](https://pubs.opengroup.org/onlinepubs/9799919799/functions/pthread_join.html): signatures, return values, joinable lifecycle, and synchronization when a worker completes.
- [Linux man-pages: pthread_detach(3)](https://man7.org/linux/man-pages/man3/pthread_detach.3.html), [pthread_exit(3)](https://man7.org/linux/man-pages/man3/pthread_exit.3.html), [pthread_cancel(3)](https://man7.org/linux/man-pages/man3/pthread_cancel.3.html), and [pthread_cleanup_push(3)](https://man7.org/linux/man-pages/man3/pthread_cleanup_push.3.html): resource reclamation, thread/process exit, deferred cancellation, and cleanup order.
- [POSIX Programmer's Manual: pthread_cond_wait(3p)](https://man7.org/linux/man-pages/man3/pthread_cond_wait.3p.html): condition wait as a cancellation point and mutex reacquisition before cleanup handlers run.
- [GCC link options: -pthread](https://gcc.gnu.org/onlinedocs/gcc/Link-Options.html): using the option for compilation/linking on supported targets.
- [OSTEP 1.10, Chapter 26: Concurrency—An Introduction](https://pages.cs.wisc.edu/~remzi/OSTEP/threads-intro.pdf), “Why Use Threads” and “Thread Creation,” checks the current edition's motivations and API discussion.
