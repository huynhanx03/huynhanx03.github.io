---
title: "Tracing Goroutine Leaks, Deadlocks, and Shutdown"
category: "Go"
tags: ["golang", "concurrency", "goroutine", "deadlock", "shutdown"]
description: "Trace what a goroutine is waiting for, who owns its lifetime, and how to stop an HTTP server and its workers without confusing a cancellation signal with completion."
updated: 2026-11-28
translationKey: "go/concurrency-leaks-deadlocks-and-shutdown"
---

A service may handle requests quickly while it is running and still fail when it needs to stop. The HTTP server stops accepting new connections, while a worker keeps waiting for a response from another service. Returning immediately abandons work and resources. Waiting forever prevents a replacement deployment from starting.

To reason about this situation, track three separate things: what a goroutine is waiting for, who can ask it to stop, and who confirms that it has stopped. This note uses a worker calling an upstream HTTP service to connect those questions to Go shutdown behavior.

## A goroutine lives as long as its function

The statement `go f()` starts a goroutine that runs f. When the function that created the goroutine returns, the child does not stop automatically. It continues until its own function returns or the process exits.

This makes a stuck goroutine different from one that is normally idle. A worker waiting for a job on a channel may be idle because it can still receive a job later. A worker blocked on a channel with no possible sender has no path to make progress. Go does not terminate a goroutine just because the channel it is waiting on is no longer used; the garbage collector reclaims unreachable objects, but it does not replace a lifecycle coordinator.

Before starting a goroutine, identify who owns its lifetime. The owner starts the work and is responsible for sending a stop signal, waiting for completion, and cleaning up resources. This turns the advice to “know when goroutines exit” in [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#Goroutine_Lifetimes) into a question that can be answered from the code.

The [goroutines note](/en/notes/go/goroutines/) explains how concurrent work starts; [Context](/en/notes/go/context/) explains cancellation signals. Here we follow the rest of the lifecycle: wait points, resources, and cleanup order.

## Draw the wait point before guessing at the cause

A wait-for graph represents each goroutine or resource as a node and draws an arrow from a waiter to what it needs. No special tool is required; a short record of the state at the time of failure is often enough to find a cycle.

Suppose two goroutines hold two mutexes:

| Goroutine | Holds | Waits for |
| --- | --- | --- |
| G1 | `muA` | `muB` |
| G2 | `muB` | `muA` |

G1 can continue only when G2 releases `muB`; G2 can continue only when G1 releases `muA`. Each holds the lock the other needs, so neither can reach its `Unlock`. The graph contains a cycle: G1 → `muB` → G2 → `muA` → G1. That is a deadlock.

A global lock-order rule can break the cycle: every path acquires `muA` before `muB`. If an operation already holds `muB`, it must not then request `muA`. The rule works only when every path that holds multiple locks follows the same order. For lock scope, data invariants, and choosing mutexes or channels, see [Mutexes and shared state](/en/notes/go/mutexes-rwmutex-and-shared-state/).

Channels create similar wait points. With `jobs <- job`, a goroutine waits until a receiver is ready or the buffer has room. Ask “who will receive?”, “is that receiver still running?” and “what wakes the sender when the system shuts down?” With no receiver, a send can wait forever. A `ctx.Done()` case can let the sender abandon work on cancellation, but only if the code actually observes the context.

A wait-for graph also exposes a channel-induced cycle:

| Goroutine | Current order | Waiting for |
| --- | --- | --- |
| Producer | Send a job to an unbuffered channel, then close sent. | The worker to receive the job. |
| Worker | Wait for sent to close, then receive a job. | The producer to close sent. |

The producer needs the worker to receive before the send can finish; the worker needs the producer to close sent before it starts receiving. The graph Producer → Worker → Producer contains a cycle. Remove the circular ordering—for example, let the worker receive before waiting for another signal. A buffer only hides the cycle when it has room for every send; it does not fix the general protocol.

## Not every pause is a deadlock

Four states are often called “stuck,” but they need different diagnoses:

| State | Signal | Next question |
| --- | --- | --- |
| Valid wait | The goroutine waits for an event with a clear owner and completion condition. | Can that event occur under the current policy? |
| Deadlock | A group has circular dependencies; no node can release what another needs. | Which cycle in the wait-for graph must be broken? |
| Starvation | The system still makes progress, but one goroutine is repeatedly denied service. | Is the work-selection policy fair? |
| Livelock | Participants keep changing state or retrying without completing the goal. | Is this activity moving the state closer to a result? |

Deadlock and starvation differ: another task may still complete during starvation. Livelock is not “nothing is running”; goroutines can remain active while repeatedly yielding or retrying without resolving a conflict. The Dining Philosophers problem in *Clean Code, Second Edition*, Chapter 22 uses competing resources to expose deadlock, livelock, starvation, and throughput risks. The lesson is to inspect resource-acquisition protocols, not to transplant one philosopher implementation into every application.

Concurrency does not make a program faster by itself. It can overlap independent I/O, but it adds coordination, memory, and more execution schedules to analyze. A modern framework may serve many requests concurrently; that does not automatically protect shared data or update ordering.

## Give each resource a clear owner

Cancellation, waiting for completion, and resource cleanup are separate responsibilities. Naming them prevents the wrong component from closing a channel or releasing a dependency while a worker still uses it:

| Object | Owner to identify | Work during shutdown |
| --- | --- | --- |
| Worker goroutine | The component that starts it | Send a cancellation signal; wait on a completion signal or `WaitGroup`. |
| Job channel | The component coordinating producers | Stop accepting new jobs; close it only when no producer can still send. |
| HTTP server | The component that starts the server | Stop the listener; wait for active requests within a defined budget. |
| Outgoing HTTP request | The worker that creates it | Use a context or deadline; close the body if a response arrives. |
| Self-managed connection | The component that opens it | Set a deadline or close it to wake blocked I/O. |
| Mutex | The protocol protecting an invariant | Acquire locks in a consistent order and keep the critical section as small as correctness allows. |

A context does not close a channel, release a connection, or wait for a goroutine. Likewise, closing a channel tells receivers there will be no more values; it does not cancel a network call that a receiver is performing. Each resource needs an owner and an appropriate action.

Chapter 22 concludes by recommending that concurrency-sensitive code stay small enough to review. In Go, a synchronous function is often easier to follow because the caller knows when it finishes; place goroutine creation, cancellation, and completion waiting at a clear boundary instead of scattering them across layers. This does not forbid concurrent functions; it makes lifecycle ownership visible to the caller.

Startup needs an explicit order just as shutdown does: if a child needs its parent's icon, connection pool, or configuration, start the child only after that dependency is ready. Do not let the scheduler decide whether the resource happens to exist. The book's concrete parent/icon case follows later in the chapter; the principle here is to put the readiness condition at the launch boundary.

## Stopping a server is a multi-step protocol

`http.Server.Shutdown(ctx)` closes open listeners, closes idle connections, and then waits for active connections to become idle. If the context expires first, it returns the context error. This is graceful shutdown, not an instruction to interrupt every active handler. After a timeout error, the application may choose `Server.Close()` to force-close listeners and connections managed by the server.

Two limits matter:

- A server request context is canceled when the client connection closes, the request is canceled under HTTP/2, or `ServeHTTP` returns. That contract does not say that calling `Shutdown` alone cancels the request contexts of all active handlers.
- `Shutdown` does not track hijacked connections such as WebSockets. If the application wants to close them in an orderly way, it must notify and wait for them separately.

A parent can also wait forever if a child deadlocks before signaling completion. A producer/consumer pair has another failure mode: the producer receives the stop signal and exits, while the consumer is still waiting for a message and cannot observe shutdown at its blocked point. Cancellation helps only when every relevant wait has an exit path; the owner can then wait for completion and release resources.

Therefore, server shutdown and application worker lifecycles are two branches that need coordination. If a worker is independent of requests being drained, one suitable sequence is: receive a stop request; cancel application-owned workers; call `Server.Shutdown` with a finite budget; apply a force-close policy if graceful shutdown times out; wait for workers; and only then release clients, pools, or dependencies they use. If handlers still submit jobs to a worker, stop new admission and choose whether to drain or discard the queue according to the application protocol before canceling that worker.

The operating-system signal context has already been canceled when the signal arrives. Do not pass that already-canceled context to `Shutdown`, or the graceful budget will expire immediately. Create a new context with an explicit deadline for cleanup.

## Trace a worker waiting on an upstream HTTP response

Suppose the application has a separate worker that reads URLs from a job channel and calls a configuration service. At the moment a stop signal arrives, the input state is:

- The worker is processing https://config.example/current.
- The upstream has not sent response headers.
- The worker uses an application-level context, and the outgoing request is created from that context.
- The HTTP server may still have another request in progress.
- The policy in this example is to stop the worker on cancellation; after admission is closed and producers have stopped, the owner discards queued jobs. If all queued jobs must finish, the system needs a separate drain protocol.

The excerpt needs the context, io, log, and net/http packages. A wrapper can close a `workerDone` channel after `runWorker` returns; the coordinator holds both the cancel function and the completion channel. The owner must receive from that channel before releasing dependencies. Closing the channel and receiving the closed-channel result also provides a synchronization edge for data the worker wrote before exiting. The queue producer is omitted because new-job admission depends on the application.

```go
func fetch(ctx context.Context, client *http.Client, target string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}

	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	_, err = io.Copy(io.Discard, resp.Body)
	return err
}

func runWorker(ctx context.Context, jobs <-chan string, client *http.Client) {
	for {
		select {
		case <-ctx.Done():
			return
		case target, ok := <-jobs:
			if !ok {
				return
			}
			if err := fetch(ctx, client, target); err != nil {
				if ctx.Err() != nil {
					return
				}
				log.Printf("fetch %s: %v", target, err)
			}
		}
	}
}
```

The timeline after the stop signal is:

| Step | Action | Evidence of progress |
| --- | --- | --- |
| 1 | Call `cancelWorker()`. | `workerCtx.Done()` closes; this is a stop request, not proof that the worker has exited. |
| 2 | The outgoing request context is canceled. | The `http.Client` contract covers connection acquisition, sending the request, and reading the response; `client.Do` can return an error. |
| 3 | The worker closes the response body if it received a response, then returns. | The wrapper closes `workerDone`; the coordinator now has the worker's completion signal. |
| 4 | Call `srv.Shutdown(shutdownCtx)`. | The listener stops accepting connections; the server waits for active requests within the budget. |
| 5 | Wait for `workerDone`, then release dependencies. | Do not close a dependency while the worker may still use it. |

A coordinator can initiate worker cancellation and server shutdown close together. The code here emphasizes the dependency: cancellation must reach the network call, and a completion signal must reach the owner. `Shutdown` closes HTTP connections managed by the server, not the outbound connection used by the worker.

In this schedule, if the HTTP request honors its context, `client.Do` returns an error after cancellation, the worker returns, and its wrapper closes `workerDone`; the coordinator releases dependencies only after receiving that signal. If `workerDone` is still open when the budget expires, shutdown has not completed: report the error, keep dependencies the worker may still use, and invoke the application's resource-specific policy. Force-closing the HTTP server does not replace this step.

Other blocking APIs need their own contracts. For `net.Conn`, deadlines apply to pending and future I/O, and Close wakes blocked `Read` or `Write` calls. If a worker uses a custom API that has no context parameter, its owner needs a way to set a deadline or close the resource the worker is waiting on.

## When the condition changes, a handler deadline is not enough

The transfer question is: **Is a deadline on the handler alone enough to make shutdown finish?**

No, if the worker lives outside the handler's lifecycle. A handler deadline bounds operations that use the request context. It does not cancel the worker's independent context or wait for that worker to exit. Even after the handler returns, the worker may remain blocked in I/O.

In the example, the outgoing request uses `workerCtx`, so cancelWorker reaches the `http.Client`; the owner waits on `workerDone` to learn that the worker has exited. If the request were changed to `http.NewRequestWithContext(context.Background(), ...)`, it would no longer receive the worker's cancellation. The server could finish `Shutdown` while the worker still waits for the upstream. If the call instead uses a self-managed `net.Conn`, it needs a finite deadline or a connection close; closing the HTTP server does not close an outbound connection.

If a handler enqueues work and also waits for the worker to answer, every shutdown ordering must account for the queue protocol. Decide how new jobs are rejected, whether queued jobs finish or are discarded, and how handlers learn the service is closing. A `select` between `jobs <- job` and `ctx.Done()` does not prioritize the context when both cases are ready. If the application must forbid all admissions after a precise shutdown point, synchronize an admission gate rather than relying on `select` order.

## Choose recovery based on the invariant

The real cases in *Clean Code, Second Edition*, Chapter 22 do not lead to one universal concurrency fix:

| Situation | Choice in the book's case | Condition and limit |
| --- | --- | --- |
| Concurrent players use eventually consistent DynamoDB, and role assignment occasionally duplicates roles or lets a game exceed six players. | Separate login from game assignment: send players to a waiting room, then have an administrator create games and issue one assignment request. | The new workflow serializes the unsafe compound operation and simplifies UX. It reduces the race on that path; storage still needs suitable consistency/isolation if multiple processes write concurrently. |
| Fewer than five users usually edit different elements of a large design. | Set a flag on a selected element: a second lock attempt fails; deselection releases it. | This is an application-level reservation that avoids a long transaction. The book considers it safe with suitable transaction isolation; a flag alone is not a durable distributed lock or lease. |
| A group of at most four people creates a deck; duplicate cards can be detected, rejected by an instructor, and resubmitted. | Deliberately accept the possibility of duplicates instead of preventing them. | This anti-case fits because recovery is cheap and handling duplicates supports the collaboration lesson. It applies only when the domain has explicit detection and recovery; it is not a rule for irreversible or chargeable data. |
| React Native and Skia both render but are not synchronized; an asynchronous design load can make Skia delete the same resource twice during rerendering. | Render Skia only after loading completes; when changing designs, stop Skia first, load the new state, then enable rendering again. | The fault is lifecycle ordering between two rendering engines, not a Skia defect. Avoiding an unnecessary second engine and clearing it before replacing resources prevents access or deletion at the wrong time. |
| A design can load before icon-loading code begins, leaving child views without icons. | Put icon loading in a parent provider and run consumers only under the initialized provider. | The parent–child relation guarantees initialization order within that boundary; grouping resources and their use also removes duplication. |

These cases show that a system may serialize an operation, lock one part of the data, accept a recoverable conflict, gate a second engine, or clarify initialization order. Choose according to the invariant and recovery cost. Do not turn the book's synchronized, Java thread, or framework assumptions into Go contracts.

## Tests can expose failures but cannot prove every schedule

Make the non-concurrent logic work first, then add goroutines. Separating coordination from computation lets business tests avoid depending on a schedule. At a needed boundary, allow a real dependency to be replaced by a fake or test double that can run quickly, slowly, or variably; exercise the same logic with one and several workers, repeat it, then vary load and scheduler configuration.

In Go, a goroutine is not the same thing as an OS thread. So translate “run with more threads than processors” into trying different worker/goroutine counts and, where useful, several `GOMAXPROCS` values and target operating systems/architectures. The book's OS X/Windows XP example and JVM footnote are historical Java material, not a description of today's Go runtime; the transferable lesson is to test in every real deployment environment. Tuning worker count is also a configuration and benchmarking question; do not automatically increase or decrease concurrency without a goal, metric, and resource limit.

A concurrency test may reveal a failure more often when load, configuration, platform, or execution order changes. Channel barriers can also place goroutines at precise points to exercise a schedule, then trigger a failure such as a worker stopping while a producer is sending.

These methods broaden the schedules that are observed; they do not enumerate every interleaving. The race detector finds data races on executed paths, but it does not prove the absence of deadlock, starvation, or goroutine leaks. `time.Sleep` and `runtime.Gosched` perturb schedules heuristically; they do not prove that a goroutine has stopped. Do not leave unexplained delays in production code.

When an interleaving is hard to reproduce, a small test hook can be placed between important steps: production uses a no-op, while a test substitute can wait on a barrier or occasionally yield to vary the schedule. With many such points, a test-only jiggle hook can randomly block briefly, yield, or continue; this broadens the schedules sampled, but it is not a proof of every ordering. Repeating runs and changing configuration increases the chance of detecting a fault; if a test fails once, keep the trace and investigate instead of dismissing it because it later passes.

The chapter distinguishes manually inserted disturbance points from an automated jiggle hook. Manual `sleep`, `yield`, or thread-priority changes can target a suspected schedule, but it is hard to know every place that needs instrumentation and easy to miss another handoff. Leaving such hooks in a real program also slows execution; scattering many of them becomes shotgun debugging, where noisy traces obscure the cause. Those examples use Java APIs: Go has no matching goroutine-priority contract, so use barriers, test hooks, and appropriate worker configurations. An automated hook can exercise many selected points with randomized behavior; it reduces hand-instrumentation work, but each run still samples only a finite set of schedules.

During an investigation, record which goroutine is running, which resource it holds, which node it is waiting for, and which owner can change that wait condition. A goroutine dump or trace is useful because it adds evidence to the wait-for graph, not because the word “blocked” identifies the cause by itself.

## What to take away before writing concurrent code

The chapter ends with a set of principles to apply before adding concurrency to a feature:

- Separate modules that must understand scheduling from business logic that can be checked independently; keep concurrency code small and focused.
- Look for both shared data and shared resource pools. Treat boundaries such as startup, shutdown, and the final iteration of a loop with care.
- Lock only the regions that need protection, keep sharing narrow, and avoid calling one locked section from another. When the design allows, let the owner provide a composite operation instead of asking each caller to coordinate shared state.
- Know the contracts of the libraries and algorithms you use. Testability often requires replaceable dependencies so the code can be exercised repeatedly with different worker counts, loads, and environments.
- Instrument early and run the code often before production. This improves the chance of finding rare failures; it does not prove every schedule correct.

## Check your understanding

A worker is still reading an upstream response body. `Server.Shutdown` returned nil. Is it safe to close the HTTP client or a shared dependency now?

**Not yet.** The result of `Shutdown` confirms that the server-managed HTTP connections became idle and server shutdown completed. It does not prove that the outbound worker has stopped. Cancel the worker context, wait for the worker's completion signal, and only then release the dependency. A hijacked WebSocket needs a separate owner and close signal.

## Sources and scope

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, #62, PDF pp.217–218: goroutines need exit points; an owner must know how to stop and clean them up.
- Robert C. Martin, *Clean Code, Second Edition*, Chapter 22, PDF pp.472–488: concurrency costs, startup/shutdown, multi-configuration testing, schedule instrumentation, all five field cases, sharing-data synthesis, and the chapter's concluding practices.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments#Goroutine_Lifetimes) — goroutines can leak when waiting on sends or receives with no exit path.
- [context package Go 1.27.4](https://pkg.go.dev/context@go1.27.4) — cancellation is a signal operations must cooperatively observe.
- [Go memory model](https://go.dev/ref/mem) — the synchronization edge between channel close and receive, and the limits of unsynchronized shared data.
- [Go specification: Select statements](https://go.dev/ref/spec#Select_statements) — when multiple communication cases are ready, select does not prioritize cancellation.
- [net/http Server.Shutdown Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4#Server.Shutdown), [Server.Close](https://pkg.go.dev/net/http@go1.27.4#Server.Close), and [Request.Context](https://pkg.go.dev/net/http@go1.27.4#Request.Context) — graceful shutdown scope, force close, and request-context lifetime.
- [net.Conn Go 1.27.4](https://pkg.go.dev/net@go1.27.4#Conn) — deadlines and connection close for waking network I/O.
- [sync.WaitGroup Go 1.27.4](https://pkg.go.dev/sync@go1.27.4#WaitGroup) — waiting for registered tasks to finish; see [WaitGroups and task lifecycles](/en/notes/go/waitgroups-conditions-and-lifecycles/) as well.
- [Go Style Guide: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — prefer functions that finish their work before returning when that boundary fits.
- [Go data race detector](https://go.dev/doc/articles/race_detector) — scope of runtime race detection.

The book's Java and renderer examples are adapted to goroutines, contexts, workers, and Go's net/http package. The domain cases remain design choices; Go language and API behavior comes from official Go documentation. The code is reasoned from these contracts and was not run in this writing pass.
