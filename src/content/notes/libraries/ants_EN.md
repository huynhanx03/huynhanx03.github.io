---
title: "ants: bounding work and understanding goroutine pools"
category: "Libraries"
tags: ["golang", "concurrency", "ants", "pool", "performance"]
description: "Understand how far a pool bounds workers, how admission and overload behave, and how panic and shutdown policies follow ants v2.12.1's contract."
updated: 2026-11-28
translationKey: "libraries/ants"
---

A program has many independent jobs. A goroutine per job is convenient, but input arriving faster than processing can create too many live jobs, consuming stacks, retaining data, and overloading dependencies.

`ants` provides a goroutine pool to bound and reuse workers. It limits how many tasks workers execute concurrently, but it does not by itself limit every request, goroutine, or piece of data waiting in the application. This article uses **ants v2.12.1 as its concrete audited version**; API and implementation details may differ in other versions.

## Follow a job through the pool

On `Submit`, the pool looks for an idle worker. With none available and capacity remaining, it can create a worker. At capacity, submission may wait or return an overload error depending on configuration. After executing a task, a worker can return to the idle queue.

A pool does not accelerate the computation itself. If a dependency supports only 20 concurrent queries, a pool can express that bound, but thousands of callers blocked in Submit may still retain substantial memory. Bound admission and waiting callers as well as workers. Read `Nonblocking` and `MaxBlockingTasks` according to the selected version's contract.

```go
func runBatch() error {
    pool, err := ants.NewPool(2)
    if err != nil {
        return err
    }
    defer pool.Release()

    results := make([]int, 4)
    var wg sync.WaitGroup
    var submitErr error
    for index := range results {
        index := index // Capture this iteration's index for older Go language versions too.
        wg.Add(1)
        err := pool.Submit(func() {
            defer wg.Done()
            results[index] = index * index
        })
        if err != nil {
            wg.Done()
            submitErr = err
            break
        }
    }
    wg.Wait()
    if submitErr != nil {
        return submitErr
    }
    fmt.Println(results) // [0 1 4 9]
    return nil
}
```

This illustrative function imports `fmt`, `sync`, and `github.com/panjf2000/ants/v2`. `index := index` gives the closure a distinct variable even when the module still uses older loop semantics; without that line, Go 1.22 and later provide distinct per-iteration variables only when the module or file language version selects the new semantics. Tasks write different indices, and `Wait` precedes reading results. Completion order is unspecified, but fixed result positions give stable output on success.

If Submit fails, the unaccepted task needs the caller to balance `wg.Add(1)` with `Done`. Submission stops, but already accepted tasks are still awaited. `Release` is not a business-result join; WaitGroup provides that here. `Submit` reports that a task was accepted by a worker; it does not return the task's result or wait for the task to finish. Tasks that may panic or hang require application-specific error, deadline, and cleanup policies.

## A worker limit is not an admission limit

Admission is the decision to accept more work, retain a caller while it waits, or reject the work before it moves deeper into the system. Pool size caps active workers; to know whether load is truly bounded, also track waiting callers and the data they retain.

Suppose a service calls a database that can handle only two queries at once. We create a pool with two workers and allow at most three callers to wait inside `Submit`:

```go
func newDatabasePool() (*ants.Pool, error) {
    return ants.NewPool(2, ants.WithMaxBlockingTasks(3))
}
```

Create the pool once for the service's lifetime; do not create a new pool for every request.

Assume A and B are running. When C, D, and E call `Submit`, all three may wait because the pool has no free worker. A following caller, F, gets `ants.ErrPoolOverload`: the number of waiting callers has reached three. This makes admission more explicit, but it does not limit every goroutine already created by the server or the data those goroutines retain.

In v2.12.1, waiting callers remain in the goroutines calling `Submit`; the pool has not accepted their task closures into a separate task queue. When a worker becomes available, a caller wakes, checks the condition again, and only then hands its task to the worker. Each waiting caller can therefore retain its stack, request, closure, and captured data. `MaxBlockingTasks` counts callers waiting at this pool only.

| Change | What happens while both workers are busy | What to remember |
| --- | --- | --- |
| `MaxBlockingTasks(3)`, `Nonblocking=false` | The first three callers may wait; the next gets `ErrPoolOverload`. | This bounds callers waiting at `Submit`, but ingress must still prevent an unbounded pile of handlers. |
| `Nonblocking=true` | `Submit` does not wait for a worker; if it cannot accept the task immediately, it returns `ErrPoolOverload`. | This makes `MaxBlockingTasks` inoperative. The caller must reject, retry in a controlled way, or hand off to an application-owned queue. |
| Leave `MaxBlockingTasks` at its default of zero and keep `Nonblocking=false` | The pool may let callers continue waiting without this limit. | Workers can remain bounded while the number of waiting callers and retained memory keeps growing. |

In this version, `NewPool(0)` means an unlimited worker pool, not a pool that runs no tasks. To bound the system, connect separate controls: request or admission limits at the server, worker limits at the pool, and timeouts or rate limits at the dependency. `ants.Submit` does not accept a `context.Context`; a request context does not wake a goroutine blocked inside `Submit`. Put cancellable waiting in an application-owned layer or use nonblocking mode when it fits.

Do not mistake the package-level convenience function `ants.Submit` for a small bound: in v2.12.1, the package's default pool has capacity `math.MaxInt32`. Create a pool with an explicit capacity when you need a meaningful ceiling.

**Change one condition:** keep the two-worker pool but enable `Nonblocking=true`. While A and B are running, C no longer waits; `Submit` returns an overload error immediately. The worker count is unchanged, but the admission policy has changed from “retain the caller while it waits” to “return the decision to the caller.”

Choose capacity from the resource that actually limits the work: CPU for computation, connection or rate limits for I/O, or a memory budget for data retained by active tasks. Worker count is a starting point to measure, not a universal optimum. Track active work, waiting callers, admission delay, overload, and dependency latency together; throughput alone can hide a growing queue.

## How are idle workers selected?

The checked version normally stores idle workers in a stack: the most recently returned worker is taken first. With PreAlloc, it uses a ring-buffer loop queue. These structures select idle workers, not task-completion order.

LIFO offers an opportunity to reuse a recently active worker; it does not guarantee L1/L2 residency or execution on the same CPU. FIFO queue storage likewise does not guarantee fairness among all Submit callers because lock contention and scheduling still intervene.

References: [worker_stack.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker_stack.go), [worker_loop_queue.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker_loop_queue.go).

## Waiting for capacity differs from acquiring a lock

Taking and returning workers requires protecting pool state. This version uses an atomic-CAS spin lock, calling `runtime.Gosched()` while acquisition fails and increasing yields through bounded exponential backoff. It is a short-critical-section implementation choice, not proof that spinning always beats `sync.Mutex`. Go mutexes also have fast paths and goroutine parking; every Lock is not an OS-thread sleep.

When the pool has no worker capacity, `sync.Cond` lets a goroutine suspend rather than poll continuously. `Wait` releases the lock and waits, then reacquires it before returning. The condition must be rechecked because another goroutine may take a worker first. `Signal` does not guarantee first lock acquisition for the awakened goroutine.

These are different waits: brief competition for a data-structure lock and potentially longer waiting for processing capacity. One spin loop is not a general solution for both.

References: [spinlock v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/pkg/sync/spinlock.go), [sync.Cond](https://pkg.go.dev/sync#Cond).

## Small channels and cached time address different costs

`workerChanCap` is computed during package initialization: `GOMAXPROCS(0)==1` selects an unbuffered channel; larger values select capacity 1. It does not continuously adapt to core counts or later GOMAXPROCS changes. An unbuffered channel creates a sender/receiver rendezvous, not a guarantee of immediate receiver scheduling; capacity 1 does not make every send nonblocking.

In this version a ticktock goroutine refreshes cached time every 500 ms. Since v2.12.0, the cache stores a nanosecond timestamp as an integer through `atomic.StoreInt64`/`atomic.LoadInt64`, replacing `time.Time`; workers also record their last-used time as nanoseconds. This is a version difference, not a property of the pool API. The aim is to reduce clock reads on the hot path, in exchange for cache values updated at an interval.

`time.Now()` is not universally a straightforward system call; platforms can provide fast time paths. Struct size or instruction counts alone do not establish overall performance. See [ants.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/ants.go) for these concrete implementation choices.

## Expiring workers and reusing objects

A scavenger periodically examines expired idle workers. This version's structures use binary search over the relevant idle-time order. Finding the boundary can be logarithmic, but separating lists, shifting/clearing entries, and terminating workers still cost work proportional to affected elements; an entire cleanup is not necessarily O(log n).

Worker structs are also reused through `sync.Pool`, reducing some allocation churn. That cache may discard objects, so it is not durable storage for long-lived resources. Struct reuse does not make every goroutine or application task allocation-free.

`PoolWithFuncGeneric[T]` defines a worker function receiving T and an `Invoke` accepting T, avoiding user-side assertions from `any`. This improves the type contract. Generics do not guarantee elimination of every boxing/heap allocation or a speedup for every workload; closures, T, and task implementation still matter.

Reference: [PoolWithFuncGeneric v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/pool_func_generic.go).

## Which contract covers panic and shutdown?

In v2.12.1, a panic escaping a task is recovered at the worker boundary. By default, `ants` logs the panic value and stack trace; `PanicHandler` can replace that handling. The worker that panicked exits, but the `Submit` caller does not receive the panic as an error, and the task is not retried automatically. If business results need a status, send the result or error through an application-owned result channel or object. Do not treat `Submit` as a promise that the task succeeded.

`Release()` marks the pool closed, discards idle workers, and wakes callers waiting on the pool so they can receive `ErrPoolClosed`. A `Submit` that already passed its initial state check can race with a concurrent `Release`. Do not use `Release` as the service's admission gate; stop new work at the application boundary first. `Release` also does not wait for running tasks to finish. In v2.12.1, `ReleaseContext(ctx)` closes the pool and waits for workers and related background goroutines to stop; if the context expires, the call returns the context error. This context limits the shutdown wait only: it is not passed to tasks and does not force them to stop. Tasks that must respond to shutdown need to receive and cooperatively observe an application lifecycle context.

For example, a service owner can call `ReleaseContext` with a finite shutdown deadline. If that deadline expires, the service has learned that the pool did not confirm all workers had stopped; the timeout is not proof that cleanup completed. `ReleaseContext(nil)` behaves like the non-waiting `Release`. Reboot only after workers and background goroutines from the previous lifecycle have stopped; v2.12.1 fixes a reboot race where the pool could reset while old workers or background goroutines had not fully exited.

**Version scope.** `ants v2.12.0` added `ReleaseContext`, raised the minimum Go version to 1.19, and switched cached timestamps to nanoseconds. Patch `v2.12.1` corrected `WithNonblocking` documentation and fixed worker/reboot lifecycle synchronization. Stack/queue, spin-lock, channel, and ticktock details in this article are snapshots of the `v2.12.1` source; verify them against the version pinned by your project.

## Choose limits from resources, not an attractive number

Network-waiting tasks and CPU-saturating tasks can need different worker counts. Consider database limits, retained data, waiting callers, and latency requirements. Moving millions of tasks from running goroutines to blocked callers does not solve admission overload.

A task holding a worker while submitting dependent work to the same bounded pool can deadlock: all workers may wait for work that no worker can accept. Design task decomposition and waiting relationships instead of merely increasing size for one run.

**Check your understanding.** Does size 10 guarantee only 10 live requests in the application? No: callers waiting for workers or other stages still exist. Admission control and end-to-end backpressure matter.

**Should every goroutine use a pool?** No. Go already manages lightweight goroutines; a pool adds limits, waiting policies, and coordination overhead. Choose it for explicit concurrency or reuse needs, then measure the workload.

Read [Goroutines](/en/notes/go/goroutines/) and [Channels](/en/notes/go/channels/) before optimizing a pool.

## Version references

- [ants v2.12.1 package docs](https://pkg.go.dev/github.com/panjf2000/ants/v2@v2.12.1), [ants.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/ants.go), [worker.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/worker.go), and [options.go v2.12.1](https://github.com/panjf2000/ants/blob/v2.12.1/options.go).
- [ants v2.12.0 release](https://github.com/panjf2000/ants/releases/tag/v2.12.0) and [v2.12.1 patch release](https://github.com/panjf2000/ants/releases/tag/v2.12.1).
- The [`sync.Cond`](https://pkg.go.dev/sync#Cond) and [context](https://pkg.go.dev/context) contracts.
