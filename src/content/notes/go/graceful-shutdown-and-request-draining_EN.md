---
title: "Graceful Shutdown and In-Flight Work"
category: "Go"
tags: ["golang", "graceful-shutdown", "lifecycle", "http", "grpc", "kubernetes"]
description: "Follow a Go service receiving SIGTERM to distinguish stopping admission, draining requests, stopping workers, waiting for completion, and closing dependencies within a finite budget."
updated: 2026-11-01
translationKey: "go/graceful-shutdown-and-request-draining"
---

A new deployment replaces an old Pod. The Pod receives a stop request while handling an order-creation request; another worker is sending an order status to the payment service. If the process exits immediately, a response may be cut off and the worker may not record its result. If it waits forever, the new deployment cannot progress and the platform eventually has to terminate the Pod.

Stopping a service is a coordination protocol. We have to keep new work out, give accepted work a chance to finish, ask the remaining work to stop, confirm that goroutines have left their dependencies, and only then close resources. This note focuses on the operational boundary across HTTP, gRPC, and workers. [The note on stuck goroutines and shutdown](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/) explains in more depth how a goroutine receives cancellation and reports completion.

## 1. Stopping a process is an ordered protocol

“Shutdown” is often used as if it were one method call. A service has at least five distinct steps:

1. **Stop admitting new work** — do not let new requests or jobs enter business logic.
2. **Drain accepted work** — let active handlers and operations continue within the allowed time.
3. **Request that remaining work stop** — send cancellation to workers and force transports after the graceful window expires.
4. **Wait for stop results** — receive confirmation that handlers, RPCs, and application-owned workers have returned.
5. **Close dependencies** — close database clients, pools, or exporters only after work that can use them has stopped.

A stop signal only begins this protocol. It does not close listeners, cancel every goroutine, wait for workers, or persist job state. An HTTP API also does not manage application-created workers or dependencies. The composition root or a lifecycle coordinator must know which components are running and in what order they should finish. The note on [startup and dependency wiring](/en/notes/go/config-startup-wiring-and-cleanup/) covers resource ownership in more detail.

## 2. Each kind of work has its own lifetime

| Work | Where does admission begin? | Who confirms it has stopped? |
| --- | --- | --- |
| HTTP request | Listener, mux, or an application admission gate | The handler returns and the server finishes draining the connections it manages |
| gRPC unary or stream RPC | gRPC server and client-side routing | The RPC ends; the server reports graceful-stop completion |
| Background job | Consumer, poller, or queue worker | The worker returns after recording or handing off the job state |
| Dependency | The composition root opens a client or pool | Its owner closes it after its final user has stopped |

These signals are not interchangeable. An HTTP server can finish draining while a worker is still calling a database. An RPC stream can remain open even when the listener no longer accepts new connections. A queue consumer can stop polling while a job it accepted continues to run. “The process received SIGTERM” does not tell us which step in the table has finished.

## 3. A signal starts shutdown; it is not the context for canceling everything

On Unix, `signal.NotifyContext` can turn SIGTERM or SIGINT into a signal for a coordinator:

~~~go
signalCtx, stopSignals := signal.NotifyContext(
    context.Background(),
    os.Interrupt,
    syscall.SIGTERM,
)
defer stopSignals()

<-signalCtx.Done()
stopSignals() // Stop intercepting the next signal; default behavior may be restored.
~~~

This fragment waits for a signal and restores default signal handling after shutdown starts. It does not stop a server or worker. `syscall.SIGTERM` is for Unix environments; signal handling must be adapted if the program runs on another operating system. `stopSignals` releases the signal registration associated with the context. See the [os/signal documentation](https://pkg.go.dev/os/signal#NotifyContext).

`signalCtx` is already canceled when the signal arrives. Do not use it as the parent context for `Server.Shutdown` or every running operation; the graceful budget may expire immediately, and in-flight requests may be canceled too early. Create a shutdown context with its own deadline. A context only **requests cooperative cancellation**; it does not interrupt an arbitrary function, wait for a goroutine, or roll back a completed side effect. The [Go context note](/en/notes/go/context/) explains these boundaries.

## 4. Stop admission before draining

Readiness and admission answer different questions. Readiness tells the routing system that an instance should no longer receive normal traffic. An application admission gate decides whether a new request that has already reached the instance may begin business work.

At shutdown, a service can mark itself unready and close its business gate. Controllers update EndpointSlices and load balancers asynchronously; for a short time, an older proxy may still send a request to an address being removed from traffic. A local gate prevents that request from entering business logic during this interval. Do not use a fixed `sleep` as proof that every proxy has updated; if propagation needs time, bound it and observe an actual signal.

Kubernetes marks a terminating endpoint `ready=false`; some clients inspect the `serving` condition to drain existing connections. Thus “do not accept new traffic” and “continue serving an old connection” can both be true. Readiness does not close the process listener, and closing a listener does not update every routing layer by itself. See the [Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) and [Pod and EndpointSlice termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).

## 5. HTTP drain is not a force close

`http.Server.Shutdown(ctx)` closes listeners, closes idle connections, and waits for active connections to become idle. An active request gets a chance to finish; after shutdown, `ListenAndServe` usually returns `http.ErrServerClosed`, so `main` must still wait for the shutdown result instead of exiting immediately. If the context expires, `Shutdown` returns the context error; it does not force every active handler to return. Under application policy, the service may call `Server.Close()` to close connections managed by the HTTP server after the graceful window ends.

`Server.Close` is the transport force step. A handler may still have its own goroutine or be using a dependency; closing a socket does not prove that goroutine has stopped. Hijacked connections such as WebSockets are also outside the connections `Shutdown` closes and waits for automatically; they need a separate owner to send a close signal, wait for completion, and set a protocol-specific deadline. See [Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown), [Server.Close](https://pkg.go.dev/net/http#Server.Close), [RegisterOnShutdown](https://pkg.go.dev/net/http#Server.RegisterOnShutdown), and the [Request.Context lifetime](https://pkg.go.dev/net/http#Request.Context). Server routing and middleware are covered in the [Go HTTP server note](/en/notes/go/http-server-routing-and-middleware/).

Do not confuse a request context with the stop-signal context. A request context remains live while the client keeps the request alive; it may be canceled when the client closes the connection, an HTTP/2 request is canceled, or the handler returns. Graceful shutdown should not cancel an already accepted request merely because a signal arrived. If the client reaches its own deadline, the operation must handle that cancellation under its own contract.

## 6. gRPC has graceful stop and force stop

In grpc-go, `GracefulStop` stops accepting new connections and RPCs, then waits for running RPCs to complete. It takes neither a context nor a timeout. A server stream or handler waiting on an upstream call indefinitely can therefore make this method wait forever. `Stop` is the force path: it closes listeners and connections, then cancels active RPC contexts. It does not kill every goroutine a handler created; handlers and workers still have to cooperate with cancellation.

To impose a time limit, a coordinator commonly runs `GracefulStop` in a separate goroutine and waits for one of two signals: graceful stop completes, or the deadline arrives. When the budget expires, it calls `Stop` and records that the transport was forced. It must still check whether application-owned work has returned before closing a database/client that the work may still use. The [grpc-go Server GracefulStop and Stop API](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop) describes these behaviors separately.

## 7. A worker must stop admitting jobs and stop active jobs at different times

A worker often has at least two admission points: taking a job from a queue and beginning to process it. At shutdown, stop polling or leasing new jobs so the instance does not add work to its drain. Jobs already accepted may continue during the drain window. When that window ends, cancel their contexts and wait for workers to report completion.

If an active request needs to enqueue a job before returning, the protocol must define when that job has been accepted. With a durable queue, the request can commit the job so another worker can process it after this Pod leaves. With an in-memory channel, process exit can lose an unprocessed job; do not call it durably accepted. If handlers may enqueue during shutdown, the gate and worker must coordinate so a channel is not closed while a producer can still send.

The note on [goroutines, deadlocks, and shutdown](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/) goes deeper into canceling and joining workers, goroutine ownership, and the limits of `WaitGroup`. The order to keep here is: stop adding work, drain accepted work, request cancellation if needed, wait for completion, then close resources.

## 8. One deadline must contain every phase

Giving `Shutdown` a 20-second timeout, waiting for a worker for another 20 seconds, and then flushing telemetry for 20 more seconds does not create a process that finishes within 20 seconds. Independent timeouts may add up. The coordinator needs one absolute deadline and must allocate the remaining time to each phase.

Let **G** be the time the platform allows before force-kill, **H** the time already used by `preStop`, and **R** the safety margin. The remaining application budget after the signal arrives cannot exceed:

**Application time ≤ G − H − R**

For illustration, a Pod has a 30-second grace period; a hook used 4 seconds before SIGTERM; and we reserve 4 seconds for a forced signal and process-exit delay. The application has at most 22 seconds after the signal. Draining requests and workers, canceling the remainder, waiting for workers, and closing dependencies must all fit inside those 22 seconds. These numbers illustrate a plan; they are not suitable for every service.

Pass the remaining deadline down to operations rather than resetting the full timeout for each dependency. With only 500 ms left, a new five-second connection attempt no longer fits. Reserve time for force and exit; do not spend the entire budget on a wait without an end condition.

## 9. Kubelet and the application share one termination window

Kubernetes uses `terminationGracePeriodSeconds` to limit a Pod’s termination lifecycle; current documentation lists 30 seconds as the default. If a `preStop` hook is configured, it runs before the kubelet sends the stop signal, and its time is part of that grace period. When the signal reaches the main process in the container, the application begins its remaining graceful work. If the Pod deadline expires before the process exits, the runtime may send SIGKILL; the process no longer has a chance to clean up.

EndpointSlice updates happen concurrently with Pod termination; they are not a synchronization barrier proving every load balancer has stopped sending traffic. The kubelet also does not guarantee the order in which ordinary containers in a Pod process stop signals. If a sidecar or agent is required for cleanup, do not assume it outlives the application unless the platform lifecycle configuration guarantees that. Final telemetry export and dependency calls during shutdown are therefore also subject to deadlines inside the overall budget.

This separates process and platform responsibilities: the application owns order inside the process; the platform limits time and coordinates the Pod and endpoints; the load balancer decides how to handle existing connections. None of these layers replaces the contract of the others.

## 10. Close a dependency after its final user has stopped

Suppose an HTTP handler and a worker can both use the database, while a telemetry exporter needs a logger and network connection. A reasonable order is to stop admission, drain handlers and workers, confirm they have stopped, flush telemetry within the exporter’s deadline, and then close dependencies in reverse creation order where their dependency relationships require it.

If a worker has not returned, calling `db.Close()` does not prove that the worker stopped. An API may permit a concurrent close, but that must come from the dependency’s actual contract; do not infer it from `context.Cancel`. When the deadline runs out, state explicitly that shutdown is incomplete and identify which dependencies may still be in use. The final policy might close the transport, return an error so the process exits, or let the platform force-kill it; do not report success just because a shutdown API was called.

## 11. A rolling update keeps two versions alive at once

In the book’s rolling-update figure, new replicas appear while old replicas remain; a Service may send requests to both before the old replicas are removed. A canary also distributes requests between old and new deployments; blue-green changes the traffic direction when the replacement is ready. These strategies change how traffic moves between versions, but they do not prove old connections have ended or old handlers have returned.

Protocols, events, and stored schemas must therefore remain compatible during the overlap. During rollback, an old version may still read data or call an API that the new version created. Shutting down a Pod drains one instance; a rollout changes the set of instances and the traffic path. The book emphasizes backward compatibility during rolling updates. This note uses the deployment figures only to explain version overlap; it does not go into Docker, Kubernetes configuration, certificates, or how to choose a rollout strategy.

## 12. Follow one request and one job after SIGTERM

Suppose the service has a total shutdown budget of 22 seconds from signal receipt. Request **req-42** is waiting on payment; worker **export-77** is writing to the database. The database and payment client must remain open while either operation is still running.

| Relative time | Event | Request and worker | Dependencies |
| --- | --- | --- | --- |
| 0 seconds | SIGTERM arrives; readiness falls; the admission gate and job polling stop accepting new work. | req-42 and export-77 continue during the drain window. | Database, payment client, and logger stay open. |
| 0 seconds | HTTP begins `Shutdown`; gRPC begins `GracefulStop`. | Accepted requests/RPCs get a chance to finish; transports admit no new work. | Do not close dependencies still in use. |
| 6 seconds | Payment returns; the handler writes a response and returns. | req-42 completes. | Keep database/payment available until their other users stop. |
| 11 seconds | The worker records the completed job state and returns. | export-77 completes and reports completion to its owner. | Its owner knows this worker no longer uses the database. |
| 12–16 seconds | The coordinator confirms servers/workers have finished, flushes telemetry, and closes resources. | No tracked work remains in the service. | Close dependencies according to ownership. |

This trace assumes payment returns, the worker honors its deadline, and the completion signal occurs after durable state is updated. The table does not claim a timeout for every client or database. It explains the protocol; the example was not run.

## 13. An expired deadline does not say whether a job succeeded or failed

Change one condition: **export-77** is still waiting for confirmation from an external service when the drain deadline arrives. The coordinator cancels its context, but the request may already have reached the service and only its response was lost. Cancellation tells us the worker cannot be awaited any longer, not whether the external side effect occurred.

The job state must come from durable business data and the operation’s contract:

| Evidence before the process leaves | Safe interpretation |
| --- | --- |
| The job never started; its durable queue record remains pending. | The job is still queued and another worker may receive it. |
| The worker recorded success and the transaction/state committed. | The job completed under the recorded contract. |
| The operation returned a definitive business error and the application recorded failure. | The job failed under domain policy. |
| The external request timed out after it may have caused a side effect, but its result was not recorded. | The result is unknown; reconcile or retry with idempotency rather than automatically recording failure/cancellation. |
| The job existed only in memory and the process was force-terminated. | There is no guarantee it survives restart; the system must accept loss or use durable queue/state. |

Distinguish **cancellation requested** from **job canceled**. Record canceled only when there is evidence that the operation stopped before its side effect, or when business rules allow that state. For a payment, a timeout does not prove the provider did not charge the customer; use an idempotency key or query status to avoid creating a second transaction.

## 14. What should be observable

A shutdown dashboard can record when the signal arrived; when readiness/admission changed; HTTP and gRPC drain durations; active request/RPC counts; active workers and queued work; jobs completed, returned to a queue, canceled, or needing reconciliation; whether a deadline expired; and which dependencies closed successfully.

A “received SIGTERM” log proves only that the process received a signal. A “called Shutdown” log proves only that code invoked the API. To say that the service drained, we need completion from registered owners and job outcomes recorded under domain rules. Observability helps investigate; it does not replace durable job state. See the [Go logging, tracing, and metrics note](/en/notes/go/logging-tracing-metrics-in-go/) for correlating shutdown events without logging secrets.

## 15. Check your understanding

When the shutdown deadline expires, worker **export-77** has not reported completion. It called the payment API but has not received a response. What should the job state be?

**We cannot yet call it successful, failed, or canceled.** The deadline only ended the service’s wait. If durable state still says processing, the owner needs a lease/recovery rule for another worker; if payment may have applied the side effect, move the job to reconciliation or retry with an idempotency key. Record succeeded, failed, or canceled only after evidence establishes the business outcome. Do not close a dependency the worker still uses and claim shutdown completed.

## 16. Sources and scope

- *gRPC Microservices in Go*, Chapter 8, PDF pp.144–166: Pod/Service/Ingress topology, workload deployment, certificate automation, and rollout figures. Figure 8.9 shows old and new replicas coexisting; p.163 discusses backward compatibility during rollback; Figures 8.10–8.11 show traffic switching and canary rollout. The chapter does not define a standard Go shutdown coordinator; this note uses it as deployment context and checks current APIs separately.
- [os/signal.NotifyContext](https://pkg.go.dev/os/signal#NotifyContext) — signal-to-cancellation and unregistering signal handling.
- [net/http Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown) and [Server.Close](https://pkg.go.dev/net/http#Server.Close) — drain scope, deadlines, and HTTP transport force-close.
- [gRPC-Go GracefulStop](https://pkg.go.dev/google.golang.org/grpc#Server.GracefulStop) — graceful and force stop for RPCs.
- [Kubernetes Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) and [EndpointSlice termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/) — preStop, grace period, signals, and endpoint state.
- The worker/cancel/wait model connects to [goroutine lifecycle and shutdown](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/); this note focuses on service coordination, platform budgets, and job state.

Times in the trace are illustrative, not benchmarks. The code fragment demonstrates only the signal API; the remaining behavior is reasoned from official API contracts and was not executed.
