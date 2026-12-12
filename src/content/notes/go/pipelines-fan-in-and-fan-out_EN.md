---
title: "Pipelines, fan-out, and fan-in: distribute work, gather results, stop cleanly"
category: "Go"
tags: ["golang", "concurrency", "pipeline", "channels", "cancellation"]
description: "Follow values through Go pipeline stages, distinguish work distribution from broadcast, bound queued work, and close a pipeline after every sender exits."
updated: 2026-11-27
translationKey: "go/pipelines-fan-in-and-fan-out"
---

Imagine a service that must calculate a fingerprint for thousands of files. One goroutine finds files, a group of workers reads and processes them, and a consumer gathers the results. Starting one goroutine per file can make the amount of active work grow with the file count. Using one worker can leave CPU or I/O capacity idle. We need bounded stages that pass data through clear ownership boundaries and can still stop when the receiver no longer needs the results.

In Go, channels commonly connect those stages. A pipeline makes visible where data comes from, who processes it, which stage feels backpressure when the next stage slows down, and who is responsible for ending each channel. It does not guarantee faster execution or preserve input order by itself. Those properties need separate designs.

## A pipeline connects stages with channels

Go does not define a special `Pipeline` type. A pipeline is an organizational pattern: a sequence of **stages** where each stage receives data from upstream, transforms it, and sends results downstream. The first stage usually creates data; the last consumes or writes it.

A service processing orders might follow this path:

`read IDs → load orders → calculate totals → write a report`

Each arrow is a communication that may block. A producer waits when a queue is full; a consumer waits when no item is ready. When a consumer slows down, pressure moves back toward the producer instead of letting every stage accumulate data silently without a limit. [The note on channels and buffers](/en/notes/go/channels/) explains send, receive, close, and capacity contracts; here we use them to organize multiple stages and workers.

A stage can remain a synchronous function if concurrency is not needed yet. Split it into goroutines only when independent work should overlap or run in parallel. A channel is the path between those stages, not a reason to turn every function into a goroutine.

## Fan-out distributes work to workers

**Fan-out** means several workers receive from the same input channel. When a job arrives, one worker receives it; the others do not receive a copy of that job. This distributes work. It does not broadcast a notification to every worker.

```text
                       ┌─ worker A ─┐
producer ── jobs ──────┼─ worker B ─┼── results
                       └─ worker C ─┘
```

A shared queue lets each worker take the next job when it is ready. The worker count limits the number of active operations; the capacity of `jobs` limits how many jobs can wait in that channel. They answer different questions:

| Mechanism | What does it limit? | What happens at the limit? |
| --- | --- | --- |
| `workerCount` | Number of processing operations in progress | The next job waits for a worker |
| Capacity of `jobs` | Number of jobs queued in the channel | The producer waits to send or observes cancellation |
| Capacity of `results` | Number of results waiting for the consumer | A worker waits to send or observes cancellation |

These are different resource limits. `workerCount` limits active work; a buffer limits messages waiting in one queue. If every worker holds a database connection, the worker count also determines pressure on the connection pool; if workers hold large buffers in memory, the concurrency limit affects memory use too. A finite buffer does not by itself limit the total input, results retained elsewhere, or data each worker has already taken from the queue. Draw every place that holds a resource, then put a bound at the right point.

When all workers receive from the same channel, each send still has one receiving goroutine. To let every worker see the same event, design a broadcast or send copies explicitly. Do not confuse fan-out work distribution with fan-out notification.

## Fan-in gathers results and needs one close owner

**Fan-in** gathers results from multiple workers into one output channel or collector. Workers may finish in a different order from the order in which they received jobs. A shared result channel gathers values; it does not sort them.

If multiple workers send to the same `results` channel, no individual worker knows that it is the last sender. Let a coordinator wait for every sender to finish, then close the channel:

```text
worker A ─┐
worker B ─┼── results ── collector
worker C ─┘       ↑
          coordinator closes after Wait
```

Closing output too early makes a later send panic. Leaving it open can make a consumer using `range` wait forever. Ownership is specific:

- The producer owns `jobs` because it creates jobs and knows when no more sends will occur.
- Workers only send to `results`; none closes the shared channel on its own.
- A coordinator waits for every producer or worker that may send to the output, then closes `results` exactly once.
- The consumer reads until `results` closes; a receive-only consumer does not close the channel.

The `WaitGroup` here is a completion barrier: the coordinator closes only after the registered functions return. It does not cancel work. The primitive's lifecycle and contract are explained in [the WaitGroup and Cond note](/en/notes/go/waitgroups-conditions-and-lifecycles/).

## An early-stopping consumer must notify upstream

A pipeline that consumes all input can let each stage receive until its input closes. But a consumer may need only some results, or it may find an error and return. If it stops reading while a worker is still sending, that worker can block; the producer can then block when the job queue fills. Adding a larger buffer usually only postpones the blockage.

Pass one `context.Context` through the stages so every blocking point has an exit path. [The Context note](/en/notes/go/context/) separates a cancellation request from proof that work has stopped; a pipeline needs both. When cancellation happens, the producer and workers must observe it at sends and receives that can block. If a calculation or I/O call does not check the context, the context cannot force it to stop midway.

`select` does not prioritize `ctx.Done()`. If sending a result and cancellation are both ready, either case may be selected. Cancellation is therefore a cooperative protocol, not preemption. Code can check `ctx.Err()` before a loop to avoid starting more work when cancellation is already known; a communication already racing with cancellation may still complete.

## Capacity bounds a queue; it does not set a memory ceiling

A buffered channel with capacity `C` holds at most `C` waiting values in that channel. It does not by itself limit the number of goroutines, jobs already created upstream, data a stage is processing, or results a collector keeps outside the channel. A clear pipeline bound must account for worker count, every queue, values held on goroutine stacks, and how the producer creates its source.

The example below has three workers, a job queue that holds at most two jobs, and a result queue that holds at most two results. In addition to those queues, each worker may hold one job or result, and the producer may hold its next job while waiting to send. This bounds the number of items in the pipeline; it is not an absolute byte limit. One item might contain a large slice or refer to a large object.

The example also copies `values` and eventually gathers all results into a slice, so total memory still grows with the input count. For a large stream, read the source incrementally and send results to their consumer instead of loading all input up front. Buffer capacity is a queue budget; worker count is a concurrency budget; neither replaces a decision about how much total data to retain.

## Build a pipeline with a fixed worker count

The function below has one producer, three workers receiving from `jobs`, and one shared output. The two capacities are configured separately. The example assumes `ctx` is non-nil; the small values in the walkthrough fit in an `int` when squared.

```go
import (
    "context"
    "errors"
    "fmt"
    "sync"
)

type Job struct {
    Sequence int
    Value    int
}

type Result struct {
    Sequence int
    Value    int
}

func squarePipeline(
    ctx context.Context,
    values []int,
    workerCount, jobCapacity, resultCapacity int,
) (<-chan Result, error) {
    if ctx == nil {
        return nil, errors.New("ctx must not be nil")
    }
    if workerCount < 1 {
        return nil, errors.New("workerCount must be positive")
    }
    if jobCapacity < 0 || resultCapacity < 0 {
        return nil, errors.New("channel capacities must not be negative")
    }

    // Copy before starting goroutines; the caller may reuse its slice after return.
    inputs := append([]int(nil), values...)
    jobs := make(chan Job, jobCapacity)
    results := make(chan Result, resultCapacity)

    var tasks sync.WaitGroup

    tasks.Go(func() {
        defer close(jobs)

        for sequence, value := range inputs {
            if ctx.Err() != nil {
                return
            }

            job := Job{Sequence: sequence, Value: value}
            select {
            case jobs <- job:
            case <-ctx.Done():
                return
            }
        }
    })

    for worker := 0; worker < workerCount; worker++ {
        tasks.Go(func() {
            for {
                if ctx.Err() != nil {
                    return
                }

                var job Job
                var ok bool
                select {
                case <-ctx.Done():
                    return
                case job, ok = <-jobs:
                    if !ok {
                        return
                    }
                }

                if ctx.Err() != nil {
                    return
                }

                result := Result{
                    Sequence: job.Sequence,
                    Value:    job.Value * job.Value,
                }

                select {
                case results <- result:
                case <-ctx.Done():
                    return
                }
            }
        })
    }

    // This coordinator is the sole owner that closes the shared output.
    go func() {
        tasks.Wait()
        close(results)
    }()

    return results, nil
}
```

`WaitGroup.Go` has been available since Go 1.25; the function passed to it must not panic. All tasks are registered before the coordinator calls `Wait`. The producer is the only sender on `jobs` and closes it after sending. Several workers send to the shared `results` channel; the coordinator waits for the producer and all workers before closing the output. No sender can still be running when `results` closes.

The function copies the slice before creating goroutines, so the caller may modify or reuse it after `squarePipeline` returns. The caller still must not modify it concurrently while the function is copying it.

## Completion order may differ from input order

Suppose the producer sends `[3, 2, 5, 4]` with sequence numbers `0, 1, 2, 3`. Workers take different amounts of time. One valid schedule can return sequence `1`, then `2`, then `0`, then `3`. The channel does not restore the order sent by the producer; it delivers each result when a worker sends it.

If the caller needs the final results in input order, preserve the sequence in `Result` and put each result in its corresponding position. A single collector performs these writes, so each position is written only by that collector:

```go
func collectInOrder(values []int, results <-chan Result) []int {
    ordered := make([]int, len(values))
    for result := range results {
        ordered[result.Sequence] = result.Value
    }
    return ordered
}
```

For the inputs above, the ordered result is `[9, 4, 25, 16]`, regardless of the workers' completion schedule. A caller can create the pipeline and consume all output like this:

```go
func runAll(values []int) {
    ctx, cancel := context.WithCancel(context.Background())
    defer cancel()

    results, err := squarePipeline(ctx, values, 3, 2, 2)
    if err != nil {
        return
    }

    ordered := collectInOrder(values, results)
    fmt.Println(ordered)
}
```

This example assumes the pipeline completes the batch; if cancellation happens midway, positions with no result still contain zero. Since it collects the whole batch, `ordered` uses O(n) memory. If a streaming consumer must preserve order, a slow early sequence can remain unfinished while many later results complete. Limit the sequence window still in flight: when the gap to the next expected sequence is too large, the producer must wait. Otherwise, the reorder buffer can grow without bound even when the channels and worker count are bounded.

## Cancellation is a request; closing output confirms completion

If the caller reads one result and no longer needs the rest, it must request cancellation so the producer and workers can leave blocking sends and receives. It must still read until output closes to know that the goroutines owned by this pipeline have ended:

```go
func consumeFirst(cancel context.CancelFunc, results <-chan Result) {
    for result := range results {
        fmt.Println(result)
        cancel()

        // Drain until the coordinator closes output after every task exits.
        for range results {
        }
        return
    }
}
```

The coordinator waits for both producer and workers. Therefore, when `results` closes, all registered stages have returned; the coordinator has reached the close operation and has no more work to do. That is the completion boundary this pipeline needs, not merely the caller sending cancellation. An I/O dependency must accept and observe the context; if it does not stop, the `Wait` and output close must wait for it. [The Context note](/en/notes/go/context/) explains why `cancel()` is not a join.

## Keep these design decisions separate

| Question | Suitable mechanism | What it does not solve by itself |
| --- | --- | --- |
| How many processing operations can run at once? | Fixed worker count | Does not bound data already loaded into the source or collector |
| What should the producer do when the consumer is slow? | A finite buffer creates backpressure | A large buffer does not prevent a leak when the consumer stops reading |
| What if the consumer stops early? | Cancellation observed at every blocking point, followed by a join | Cancellation cannot force an uncooperative call to stop |
| Is output required in input order? | Sequence IDs and a reordering step | Sequence IDs do not bound memory if input keeps getting ahead |
| When should output close? | A coordinator closes after every sender finishes | One worker cannot assume it is the last sender |
| Who keeps the first worker error? | An explicit error protocol or a dedicated error-handling group | WaitGroup and a result channel do not choose an error policy |

A pipeline does not require every stage to run concurrently or every result to pass through a buffer. Start with the independent work, producer and consumer rates, resource limits, ordering requirements, and exit protocol. Then choose worker count, capacities, and cancellation behavior to answer those questions.

## Check your reasoning

Three workers handle sequences `0`, `1`, and `2`. Sequence `0` is slowest; sequence `2` finishes first. The caller must return results in input order and must not retain an unlimited number of later results. Is adding `Sequence` to `Result` enough?

**No.** Sequence IDs let the caller identify the correct order, but if the producer keeps dispatching work while sequence `0` is unfinished, the collector may have to retain every later result. Also cap the window of active or waiting sequence numbers; when it is full, stop dispatching until the next result can be emitted. Preserving order and bounding memory are related but distinct requirements.

## Sources and scope

- *Clean Code*, 2nd Edition, Chapter 22, Know Your Execution Models/Producer-Consumer, PDF p.476: bounded resources may include a connection pool or fixed-size buffer; a queue connects producers and consumers through full/empty availability conditions. This is a design principle; the book's Java examples are not treated as Go `sync` contracts.
- [Go Concurrency Patterns: Pipelines and cancellation](https://go.dev/blog/pipelines) — pipeline stages, fan-out/fan-in, closing output after a WaitGroup, early receiver exit, cancellation, and bounded parallelism; published 2014-03-13, accessed 2026-10-31. This note modernizes the article's `done` channel example with `context.Context`.
- [Package context](https://pkg.go.dev/context@go1.27.4) — cancellation propagation and `Done`, Go 1.27.4 contract, checked 2026-11-27.
- [Package sync: WaitGroup](https://pkg.go.dev/sync@go1.27.4#WaitGroup) — `WaitGroup.Go`, `Wait`, and task completion synchronization; Go 1.27.4, checked 2026-11-27.
- [Go specification: select statements](https://go.dev/ref/spec#Select_statements) — when multiple communications can proceed, one is chosen by uniform pseudo-random selection; checked 2026-11-27.
- [Go memory model](https://go.dev/ref/mem) — channel send/receive synchronization; checked 2026-11-27.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments) — goroutines need clear exit points.

The schedules in this note are possible executions under the cited contracts, not an order Go promises to repeat. The code was reviewed by reasoning; examples and tests were not run during this writing pass.
