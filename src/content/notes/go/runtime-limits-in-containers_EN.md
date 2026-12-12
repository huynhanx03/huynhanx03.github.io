---
title: "Running Go in Resource-Limited Containers"
category: "Go"
tags: ["golang", "runtime", "containers", "cpu", "memory", "shutdown"]
description: "Distinguish CPU quotas from GOMAXPROCS, a soft Go memory limit from a container hard limit, and shut a Go service down within its time budget."
updated: 2026-11-27
translationKey: "go/runtime-limits-in-containers"
---

A Go service may run well on a development machine, then slow down, get OOM-killed, or lose requests after it moves into a container. The same binary now shares CPU and memory according to the container’s budgets; when the container is stopped, the process has only a short window to finish its work. These concerns are connected, but separate mechanisms control them.

This note connects [goroutines and the scheduler](/en/notes/go/goroutines/), [context](/en/notes/go/context/), the [garbage collector](/en/notes/go/garbage_collection/), and [shutdown lifecycles](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/). We will follow a service limited to **500 millicpu and 512 MiB of memory**, then change its CPU quota, memory pressure, and termination time.

## 1. A container sets budgets outside the program

A container does not allocate a physical CPU or a region of RAM that always belongs to the application. On Linux, kernel control groups limit how processes use host resources. The Go runtime can observe some of that configuration, but the kernel still enforces the quota and hard limits.

Keep three questions separate:

1. **How much may the application consume at most?** The container’s CPU quota and hard memory limit answer this.
2. **How many goroutines may execute concurrently on Go processors?** This is primarily the role of **GOMAXPROCS**.
3. **How long does the application have to stop?** The container lifecycle supplies this deadline; the Go runtime does not.

If we collapse them into one number called “the CPU Go sees,” we can draw the wrong conclusion: two goroutines running in parallel do not mean the container has two CPUs, and setting GOMAXPROCS to 1 does not turn the quota into a full CPU.

## 2. CPU requests and limits are different

In Kubernetes, a **request** helps the scheduler choose a node and is a basis for relative CPU allocation when containers contend. A **limit** sets a consumption ceiling; when a container reaches it, the kernel typically throttles it. A Pod may receive less than its limit while a node is busy, but it cannot sustain usage above its CPU limit.

CPU is expressed in cores or millicpu: **1000m = 1 CPU**, **500m = 0.5 CPU**. This describes average CPU throughput over time, not half a core that runs continuously at half speed.

For memory, a request also informs scheduling; on Linux, the memory limit is a hard boundary. Under memory pressure, the kernel may terminate a process in the container. The platform and kernel determine enforcement details, so observe container/cgroup metrics instead of using one Go variable as the whole picture.

## 3. A CPU quota limits total running time

Suppose the quota is **50,000 microseconds of CPU time per 100,000 microseconds**, equal to 0.5 CPU. The application might run on one core for half the period, or run on two cores at once briefly and use its quota sooner. The kernel then pauses the cgroup’s threads until the next quota period.

The quota limits **total CPU time over time**. It does not choose which goroutine runs, and it does not guarantee per-request latency. A CPU-bound batch may consume the budget early; later requests wait for the next period even if another part of the host has idle CPU.

In practice, track CPU usage together with throttling, p95/p99 latency, and queued work. Average CPU can look normal while short pauses keep repeating.

## 4. GOMAXPROCS controls parallelism; it does not grant CPU

The Go runtime uses at most **GOMAXPROCS** processors to execute Go code at the same time. It does not limit how many goroutines exist; the scheduler can rotate many goroutines across those processors. It does not replace the cgroup CPU quota either.

If GOMAXPROCS is 2, two goroutines may execute Go code concurrently. But with a quota of 0.5 CPU, the kernel still limits the container’s total CPU time. Two processors may burn through the quota sooner and then be throttled together; they do not create extra allocated CPU throughput.

| Quantity | What it controls | Enforced by |
| --- | --- | --- |
| CPU quota/limit | Total CPU time the container may consume | Kernel/cgroup |
| GOMAXPROCS | Number of processors Go may use concurrently | Go runtime scheduler |
| Goroutine count | Number of lightweight work sequences in the program | Application and scheduler |

In the scheduler's G–M–P model, `GOMAXPROCS` limits the number of **P** execution resources that may run Go code concurrently; it does not set the total number of **M** values (OS threads). The runtime may need additional Ms for blocked work or system calls, but they do not increase the cgroup quota.

## 5. Why can a 0.5 CPU quota still produce GOMAXPROCS = 2?

Starting with Go 1.25, on Linux the default GOMAXPROCS may consider logical CPUs, CPU affinity, and throughput limits from a cgroup quota. For a fractional quota, the runtime rounds up to the next integer. The default is also generally not allowed below 2 unless the logical CPU count or CPU affinity count is below 2. Therefore, a machine with enough CPUs and a **0.5** quota may still have a default GOMAXPROCS of **2**.

That number does not mean the container can use two CPUs. The runtime selects a concurrency level for its scheduler; the kernel still throttles according to the quota. In a CPU-bound workload, two threads may consume 50 ms of CPU sooner than one thread, but the budget in a 100 ms period is still 50 ms. The result can be a short burst followed by a wait.

Do not infer the quota from **runtime.NumCPU** alone. It reports the number of logical CPUs the operating system makes available to the process at startup; it does not track every later allocation change. The modern default GOMAXPROCS is more closely tied to quota, but the two values still answer different questions.

## 6. Go versions change the default

**100 Go Mistakes** was published in 2022, before Go automatically adjusted the default GOMAXPROCS for container CPU quotas. The warning in mistake #100 that Go does not recognize CPU limits describes historical behavior; it should not be copied as a conclusion about the current runtime.

Go 1.25 began considering container quotas in the Linux default and periodically updating that default when quota or affinity changes. Compatibility also depends on the toolchain, the **go** directive in **go.mod**, and GODEBUG. The current runtime documentation states that old compatibility defaults such as **containermaxprocs=0** and **updatemaxprocs=0** still apply to language versions 1.24 and below.

Mistake #100 suggests Uber's `automaxprocs` library to avoid choosing GOMAXPROCS from the host CPU count. That is a workaround for the older runtime context in the book. With modern Go, check the default, language version, and overrides first; add a library only when the target runtime does not account for the quota or deployment needs a different, measured behavior.

When investigating a container, record the actual toolchain version, the **go** directive in go.mod, the GOMAXPROCS environment value, GODEBUG, and the cgroup quota. Knowing only “Go 1.25 or later” does not explain every binary.

## 7. An override can disable automatic updates

Setting the **GOMAXPROCS** environment variable or calling **runtime.GOMAXPROCS(n)** replaces the default and disables automatic updates. If the platform changes the quota from 0.5 to 2 CPUs, a pinned value may not change with it. Supported Go versions provide **runtime.SetDefaultGOMAXPROCS** to restore the default and its update behavior.

Do not pin a value just because one benchmark was faster. If you override it, record the measured reason and the version/limit the setting assumes; measure again after autoscaling or a platform change. Unless evidence says otherwise, the current default is a reasonable starting point.

## 8. GOMEMLIMIT is not the container memory limit

A container may have a hard limit of **512 MiB**, while Go has a soft runtime limit called **GOMEMLIMIT**. The Go limit applies to memory managed by the runtime, approximately **Sys - HeapReleased** in **runtime.MemStats**. It is not process RSS and is not the total memory the cgroup charges to the container.

The runtime limit covers memory areas managed by the Go runtime, but not every region a process or container can use. For example, memory allocated by C/cgo is not counted like the Go heap. A cgroup may also charge other kinds of memory. Therefore:

- GOMEMLIMIT is a GC/runtime control, not a kernel fence.
- The container memory limit is a hard boundary enforced by the platform.
- RSS, runtime.MemStats, and cgroup usage measure different sets of memory.

Compare them to investigate a problem; do not treat them as three names for one number.

## 9. The Go limit is intentionally soft

This runtime memory limit has existed since Go 1.19. Set GOMEMLIMIT at startup or change it at runtime with **runtime/debug.SetMemoryLimit**. As the runtime approaches the limit, the GC may run more often and return unused memory to the operating system more frequently. This helps an application adapt to a tighter budget.

The limit remains **soft**. The runtime may exceed it if enforcing it absolutely would cause continuous GC, consume too much CPU, and stop the program from making progress. It also cannot see every source of memory outside the Go runtime. GOMEMLIMIT reduces risk; it does not prove that the container cannot be OOM-killed.

**GOGC** sets a heap growth target between collections; GOMEMLIMIT creates pressure based on total runtime-managed memory. Under a tight limit, the runtime may need to collect more often than GOGC alone suggests. With a low CPU quota, GC work consumes that same quota. Memory pressure and CPU throttling can worsen latency together. The [garbage-collector note](/en/notes/go/garbage_collection/) covers the GC cost model in more depth.

## 10. Reserve headroom from measurements, not a universal ratio

If a container has a hard limit of **512 MiB**, an initial experiment might set GOMEMLIMIT to **384 MiB**. The 128 MiB gap is not a standard value. It is initial headroom for memory outside the runtime budget or likely to fluctuate: C/cgo, memory mappings, native libraries, helper processes, page cache/kernel accounting, and workload peaks.

Measure cgroup usage under representative load, inspect peaks and trends, then adjust. If the application has substantial native allocations, a GOMEMLIMIT close to 512 MiB may still lead to an OOM kill. If the limit is too low, GC may consume CPU continuously and slow requests even while the container remains below its hard limit.

There is no fixed formula such as “GOMEMLIMIT plus 20% equals the memory limit” that works for every service. Headroom depends on heap shape, cgo, mappings, process count, concurrency, and how the runtime and kernel account for memory.

## 11. An illustrative service configuration

Suppose the Pod requests 250m CPU and 384 MiB of memory, with limits of 500m CPU and 512 MiB of memory. The Go process starts with a soft memory limit of 384 MiB:

~~~yaml
resources:
  requests:
    cpu: "250m"
    memory: "384Mi"
  limits:
    cpu: "500m"
    memory: "512Mi"
env:
  - name: GOMEMLIMIT
    value: "384MiB"
~~~

**Mi** in Kubernetes and **MiB** in GOMEMLIMIT belong to different syntaxes, even though both use powers of two. This example does not set GOMAXPROCS; depending on the version, the runtime may consider the quota automatically. If a CPU-bound workload needs an override, benchmark it and monitor throttling before deciding.

The 512 MiB hard limit can still kill the container if cgroup usage crosses the boundary, even while the runtime is trying to stay near GOMEMLIMIT 384 MiB. Evaluate this configuration on the actual platform under representative load.

## 12. Follow CPU through one quota period

Suppose the cgroup gets 50 ms of CPU per 100 ms period. In the first period, many CPU-bound encoding requests make two goroutines run in parallel because GOMAXPROCS=2. They consume the 50 ms CPU budget in about 25 ms of wall-clock time. For the rest of the period, the cgroup is throttled; new requests queue even though no handler is waiting on a lock.

The next period grants the quota again. If load arrives in bursts, the service may use its budget early again. The 25 ms figure is an idealized model that assumes both threads actually run in parallel on two CPUs before exhausting the quota; workload, scheduler, and actual quota periods can produce a different trace. P99 latency can follow the quota rhythm while average CPU still looks moderate.

Change the condition: raise the quota to 2 CPUs while keeping GOMAXPROCS=2. CPU throughput may increase because the kernel no longer stops the cgroup at 0.5 CPU per period. If GOMAXPROCS is pinned to 1, the program still permits only one Go processor to execute concurrently; raising the quota does not automatically add parallelism. If the workload waits on I/O, raising GOMAXPROCS may not help.

### A four-CPU quota period from the book's figure

The book's YAML sets the CPU limit to **4,000m** on a node with eight logical CPUs; under the runtime of that period, the author observed GOMAXPROCS remaining at 8 instead of automatically falling to 4. The book illustrates a total quota of **400 ms of CPU per 100 ms period** with eight CPU-bound threads that can run concurrently. If all eight run on separate CPUs, each uses about 50 ms of CPU before the shared quota is exhausted: `8 × 50 ms = 400 ms`, or about 50 ms of wall-clock time. The cgroup is then throttled until its quota is replenished in the next period. By contrast, the examples that consume 275, 360, or the full 400 ms of budget show why a group that has not used its quota need not be throttled early.

The next figure uses that setup to show how an operation that would take about **50 ms** can approach **150 ms** when other work consumes the quota before it finishes: the illustrated total latency is about three times as long, not a Linux or Kubernetes constant. Request arrival within the period, actual parallelism, available CPUs, runtime, and cgroup version can all change the result. The durable point is that the quota applies to the group's **total CPU time**; it can make every runnable thread wait even when one request has little CPU work left.

This is an illustration of CFS bandwidth control as described when the book was written. The names `cpu.cfs_quota_us` and `cpu.cfs_period_us` in the example belong to cgroup v1; with cgroup v2, inspect `cpu.max` and the corresponding throttling counters. Use the cgroup's actual metrics instead of inferring latency from `GOMAXPROCS` alone.

## 13. Follow memory from the runtime to the kernel

Suppose the process holds 300 MiB of runtime-managed memory while the cgroup accounts for 430 MiB. GOMEMLIMIT is 384 MiB and the container limit is 512 MiB. The runtime may continue serving because its runtime-managed number is below the soft limit; the 130 MiB gap between cgroup usage and Go accounting needs an explanation, but is not enough to call a “GC leak.”

If a cgo library allocates another 100 MiB outside the runtime, cgroup usage may approach the hard limit while GOMEMLIMIT still sees much less runtime-managed memory. When the kernel terminates the container, Go cannot run more GC. Measure cgroup usage, the Go heap/runtime, and native memory separately; set headroom from observed peaks.

Change the condition again: remove cgo but retain many reachable Go objects. Runtime-managed memory really does grow; the GC cannot reclaim objects that are still referenced. GOMEMLIMIT may cause more frequent collections without fixing retention. Find the root keeping those objects alive instead of only lowering GOGC.

## 14. Read CPU and memory as separate layers

When a service slows down or restarts, ask in this order:

1. What CPU limit does the container have, what is its current quota/period, and is it being throttled?
2. Which toolchain and language version does the binary use? Does GOMAXPROCS come from the default or an override?
3. Is the workload CPU-bound, or waiting on I/O/locks? Are queues growing and goroutines blocked?
4. What is GOMEMLIMIT? How do runtime-managed memory, live heap, GC CPU, and cgroup usage change?
5. Did the cgroup OOM-kill the process, or did the program exit because of an error? Is memory outside Go involved?

runtime.NumCPU does not answer the current quota; RSS does not fully describe cgroup usage; GOMEMLIMIT does not prove that headroom remains. Compare metrics over the same load window and check whether the change began before or after a limit changed.

## 15. Container shutdown starts with a signal

When Kubernetes normally terminates a Pod, the kubelet asks the container runtime to send a stop signal to process 1, commonly SIGTERM, then waits for the grace period. When the time expires, a process that is still running may receive SIGKILL. Current Kubernetes documentation sets **terminationGracePeriodSeconds** to 30 seconds by default, though a workload can configure another value.

SIGTERM is a time-bounded request to stop, not confirmation that the program has stopped. The application must receive it, stop accepting new work, finish or cancel in-flight work according to policy, close resources, and exit before the deadline. SIGKILL cannot be caught or handled; do not expect deferred functions to run after it.

The actual stop signal also depends on the container runtime and STOPSIGNAL in the image. The Go process must receive the signal its deployment environment sends.

## 16. The main process must receive the signal

In a Dockerfile, exec form makes the executable the container process:

~~~dockerfile
ENTRYPOINT ["/app/server"]
~~~

Shell form may run the application as a child under **/bin/sh -c**; the shell does not necessarily forward the signal to the child. The Go server may not know it was asked to stop, and may be SIGKILLed when the grace period expires.

If a wrapper is needed to prepare the environment, it must use **exec** to replace itself with the application or explicitly forward signals and wait for the child. Check the actual PID 1 in the image, not only the name of the last command.

## 17. Turn a signal into a cancellable context

**signal.NotifyContext** turns SIGTERM into a Done channel so the coordinator can begin shutdown:

~~~go
// This sample targets a process running in a Linux/Unix container.
rootCtx, stop := signal.NotifyContext(
    context.Background(),
    syscall.SIGTERM,
    os.Interrupt,
)
defer stop()

<-rootCtx.Done()
stop() // Stop diverting later signals into the context.
~~~

**stop** releases the signal registration and restores the appropriate default behavior. In a real service, do not only wait on a context in main: pass cancellation to workers that own background tasks, then decide which work can finish and which must stop. A context signals cancellation; it does not close a listener, flush a file, or release a resource by itself.

Keep the signal-detection context separate from the cleanup deadline. If the already-canceled signal context is passed to **Server.Shutdown**, shutdown fails immediately. Create a new timeout context for draining.

## 18. An HTTP server needs time to drain requests

**http.Server.Shutdown(ctx)** closes listeners, closes idle connections, and waits for active connections to become idle. It returns an error if the context expires. It does not close or wait for WebSocket/hijacked connections; the application must notify and wait for those separately if needed.

Here is an orchestration skeleton for signal handling and HTTP shutdown. It uses the standard context, errors, fmt, net/http, os, os/signal, syscall, and time packages:

~~~go
func serve(server *http.Server) error {
    rootCtx, stop := signal.NotifyContext(
        context.Background(),
        syscall.SIGTERM,
        os.Interrupt,
    )
    defer stop()

    serveErr := make(chan error, 1)
    go func() {
        serveErr <- server.ListenAndServe()
    }()

    select {
    case err := <-serveErr:
        if errors.Is(err, http.ErrServerClosed) {
            return nil
        }
        return fmt.Errorf("serve HTTP: %w", err)
    case <-rootCtx.Done():
    }

    stop()
    shutdownCtx, cancel := context.WithTimeout(
        context.Background(),
        20*time.Second,
    )
    defer cancel()

    if err := server.Shutdown(shutdownCtx); err != nil {
        forceCloseErr := server.Close()
        return fmt.Errorf(
            "graceful shutdown failed: %w; force close: %v",
            err,
            forceCloseErr,
        )
    }

    if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
        return fmt.Errorf("HTTP server stopped unexpectedly: %w", err)
    }
    return nil
}
~~~

This is an orchestration skeleton; it does not manage workers or WebSockets. Handlers that may run too long need their own deadline. If the server has an OnShutdown callback or background workers, coordinate them within the same budget.

## 19. The grace period is a shared budget

Suppose **terminationGracePeriodSeconds** is 30 seconds and a **preStop** hook takes 4 seconds. About 26 seconds remain when the application receives SIGTERM. If HTTP draining has a 20-second deadline, only about 6 seconds remain for worker shutdown, flushing, and process exit.

This is one budget, not 30 seconds per layer. preStop, active requests, workers, database cleanup, and flush all use the same window. Timeouts that add up to more than the grace period create the appearance of a graceful shutdown, but the actual result may still be SIGKILL.

Set internal deadlines shorter than the container deadline so there is time to close listeners, log the result, and exit. Measure shutdown under long requests, stuck workers, and unresponsive dependencies.

## 20. Trace one termination from kubelet to handler

1. The kubelet marks the Pod as terminating and starts the grace period.
2. preStop runs; in this example it takes 4 seconds.
3. The runtime sends SIGTERM to process 1 in the container.
4. The application explicitly marks itself unready; then the listener stops accepting new connections.
5. Active handlers and workers drain within their configured limits.
6. The server closes resources and the process exits before second 30.
7. If code is stuck or exceeds the deadline, the runtime sends SIGKILL to remaining processes.

EndpointSlice or load-balancer updates do not guarantee that every client stops sending requests immediately. The application must still handle in-flight requests, client-side connection errors, and idempotency when a client retries.

## 21. Change the condition and the outcome changes

**Change the quota from 500m to 2 CPUs:** a modern Go runtime may increase default GOMAXPROCS after detecting the quota change. An overridden value does not update automatically. Compare p95 latency, throttling, and throughput before keeping the override.

**Change the memory limit from 512 MiB to 384 MiB but leave GOMEMLIMIT at 384 MiB:** the headroom disappears. Native allocations, mappings, helper processes, or a cgroup usage peak may push the container over its hard limit. Lowering GOMEMLIMIT is only a starting point; measure load and GC CPU.

**Change the active request into a WebSocket:** Server.Shutdown does not automatically end a hijacked connection. Without sending a close/control signal and waiting under a separate policy, the process may hold the socket until SIGKILL.

## 22. What does each mechanism guarantee?

| Mechanism | Main guarantee | What it does not guarantee |
| --- | --- | --- |
| CPU quota | The kernel limits cgroup CPU throughput | Stable latency or CPU that is always available |
| GOMAXPROCS | A ceiling on concurrent Go execution | Permission to use that many CPUs throughout the quota period |
| GOMEMLIMIT | The runtime adjusts GC around a soft budget | Total container memory staying below its hard limit |
| Container memory limit | The platform enforces a hard boundary | Go always getting time to clean up before OOM |
| SIGTERM + shutdown deadline | The application gets a bounded chance to drain | Every goroutine/resource stopping on time by itself |

If a component needs stronger guarantees, give it an explicit stop path and observe enforcement outside the Go runtime.

## 23. Answer the transfer question

**How can the CPU count observed by the runtime differ from the actual budget?** The runtime sees logical CPUs and affinity; on modern Linux, it may also consider the cgroup throughput limit when choosing default GOMAXPROCS. But the quota remains the CPU-time budget the kernel enforces each period. With 0.5 CPU, GOMAXPROCS may be 2 because of rounding and the minimum; two goroutines may run concurrently briefly, consume the quota early, and then both be throttled. So GOMAXPROCS is the parallelism level, while the quota is total throughput.

Likewise, GOMEMLIMIT controls GC behavior for runtime-managed memory, while the container/cgroup enforces the hard memory limit. The soft limit excludes some memory and cannot absolutely prevent OOM. When the container is terminated, Go exits cleanly only if the process receives SIGTERM, the signal reaches the right components, they drain within the grace period, and the process exits before SIGKILL.

## 24. Sources and version scope

The foundational idea about running Go in Docker/Kubernetes comes from mistake #100, *Not understanding the impacts of running Go in Docker and Kubernetes*, in chapter 12 of **100 Go Mistakes**. The book was published in 2022; its statement that the runtime ignores CPU limits is outdated for Go 1.25 and later defaults on Linux. Distinguish the mechanism described in the book from current runtime behavior.

The CFS example in this section appears on PDF pp.372–374 (printed pp.352–354): a 4,000m quota, a 100 ms period, two scheduling diagrams, and latency rising from 50 ms to nearly 150 ms when the group is throttled. This models the shared CPU budget; it is not a latency forecast for every Pod.

Official references used to update current behavior: [runtime.GOMAXPROCS](https://pkg.go.dev/runtime@go1.27.4#GOMAXPROCS), [Go 1.25 container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs), [Go GC guide — memory limit](https://go.dev/doc/gc-guide#Memory_limit), [runtime/debug.SetMemoryLimit](https://pkg.go.dev/runtime/debug@go1.27.4#SetMemoryLimit), [Linux CFS bandwidth control](https://docs.kernel.org/scheduler/sched-bwc.html), [os/signal.NotifyContext](https://pkg.go.dev/os/signal#NotifyContext), [http.Server.Shutdown](https://pkg.go.dev/net/http@go1.27.4#Server.Shutdown), [Kubernetes resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/), [Kubernetes Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination), and [Docker ENTRYPOINT](https://docs.docker.com/reference/dockerfile/#entrypoint).
