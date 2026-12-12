---
title: "Goroutines: concurrency, scheduling, and lifecycle ownership"
category: "Go"
tags: ["golang", "concurrency", "goroutines", "fundamentals"]
description: "A goroutine is an execution stream managed by the Go runtime. The go keyword starts concurrent work, but the more important questions are who waits for it, who requests termination, and when cleanup occurs."
updated: 2026-11-28
translationKey: "go/goroutines"
---

A function can take a long time without needing the caller's attention the whole time. Prefixing a call with `go` starts it concurrently, allowing the caller to continue. That immediately creates a second problem: when the caller returns, who knows whether the work has finished?

This lesson follows that question from a small program to runtime scheduling and production diagnostics. It assumes functions and basic shared-data concepts. Examples are separate snippets; put statements in `main` and import the packages used. Scheduling observations below are possibilities or implementation details, not promised output orders.

## Starting work and waiting for its completion

```go
func hello(name string) { fmt.Println("Hello,", name) }

func main() {
    var wg sync.WaitGroup
    wg.Add(1)
    go func() {
        defer wg.Done()
        hello("An")
    }()
    fmt.Println("main continues")
    wg.Wait()
}
```

With imports `fmt` and `sync`, this is a complete program body after adding `package main` and imports. `go` starts another **goroutine**, an execution stream managed by the Go runtime. The caller continues without waiting for `hello` to return. Either printed line may appear first; the code establishes completion before `main` returns, not an order between those two prints.

The `WaitGroup` counts unfinished tasks. `Add(1)` records the task before it starts, `Done` removes it when the worker exits, and `Wait` blocks until the count reaches zero. Adding inside the worker would allow `Wait` to observe zero before the worker even registers. Pair each task with exactly one `Done`, and do not copy a `WaitGroup` after first use.

Returning from `main` ends the program without automatically joining other goroutines. `time.Sleep` merely waits for time to pass: a slow machine or blocked dependency can outlast it. A completion mechanism expresses the actual condition you need.

Go 1.25 added `WaitGroup.Go` for starting tracked tasks; the supplied function must not panic. The explicit Add/Done form remains useful for older toolchains. Neither form carries errors, requests cancellation, or protects shared objects from concurrent mutation.

When designing an API, prefer a synchronous function that returns its result or error, then let the caller add `go` when work needs to overlap. This keeps task creation, waiting, and error reporting with the code that knows the lifetime. An API that starts goroutines internally can still be appropriate, but it must make clear who receives results, who requests cancellation, and how completion is observed.

## Overlapping work is not necessarily simultaneous work

Concurrency organizes tasks whose progress overlaps. Parallelism means tasks actually execute simultaneously on multiple execution resources. One logical CPU can support concurrency by switching between tasks, especially while some wait for I/O. CPU work needs available processing capacity to run in parallel.

The coffee-shop example in the book makes the distinction concrete. At first, one waiter accepts an order and prepares the coffee with one machine. We could duplicate the whole shop so two customer flows are served at once; we could also reorganize the work so one person accepts orders, another grinds beans, and a queue carries each order to the next step. The second design changes roles and dependencies. If the grinder becomes the bottleneck, adding a grinder or machine at that stage increases the capacity of that step.

| Coffee-shop design | What changes | What it teaches |
| --- | --- | --- |
| One person accepts orders and prepares coffee | One work stream passes through the stages | The structure is simple, but all work waits on one person and one machine. |
| Separate order-taking from grinding, with an order queue | Work is divided into roles that coordinate | This is concurrency: organizing multiple pieces of work and their relationships. |
| Add people or machines at the bottleneck | More orders can pass through that stage at once | This is where parallelism may help if the work is independent and the resources are actually available. |

This is a thinking model, not a precise physical definition: computer parallelism means work really executes at the same time, and the tasks do not have to be identical copies. The central distinction remains that concurrency describes structure while parallelism describes execution. The shop's queue does not have to be implemented as a Go channel.

Execution time can also be limited by memory. When the bottleneck is capacity, bandwidth, or access latency, adding workers may increase data movement and GC pressure without making useful work finish sooner. The book's chapter focuses mainly on CPU-bound and I/O-bound work; recognizing memory-bound work keeps those two categories from seeming exhaustive.

Distinguish logical CPUs from physical cores: SMT, such as Intel Hyper-Threading, lets multiple hardware threads share a core's execution resources. A logical CPU count therefore does not imply that many independent cores or a proportional speedup. [Intel explains the relationship between cores and logical processors](https://www.intel.com/content/www/us/en/developer/articles/guide/hyper-thread-tuning-guide-for-video-ai-workload.html).

Launching more goroutines does not increase a database's capacity or remove a hot mutex. Once a dependency saturates, extra work may simply accumulate in queues, retaining stacks, buffers, and connections. Bounded worker pools or semaphores put a deliberate limit on active work. The useful limit depends on CPU, dependency capacity, and acceptable queuing delay.

### Choose a worker count by finding where the work waits

Consider four independent jobs, A through D. To make the mechanism visible, use an idealized model: each CPU job needs exactly one unit of processing time; each network request waits exactly one second for the service; overhead, variable duration, and queues are omitted. This is a prediction exercise, not a benchmark.

| Workload and assumption | Limit of 2 workers | Limit of 4 workers | What determines the result? |
| --- | --- | --- | --- |
| CPU-bound, `GOMAXPROCS=2` | A and B run in the first interval; C and D run in the second. Total: two units of CPU time. | All four jobs may be runnable, but at most two execute simultaneously; the ideal model still needs two intervals. | More workers do not create more Ps or CPUs. If four useful execution resources become available, the execution limit changes; overhead and contention can still change the result. |
| I/O-bound, service accepts up to four concurrent requests | A and B wait from about second 0 to second 1; C and D wait until about second 2. | A–D wait together from second 0 and may finish near second 1. | A G waiting on network I/O through the poller usually gives up its execution resource so Go can run another G. The remote service must also be able to handle four requests. |

For CPU-bound work, the book treats a worker count near the number of Ps or the `GOMAXPROCS` limit as a starting point, not a formula for every program. `runtime.GOMAXPROCS(0)` reports the limit on how many Go execution threads may run simultaneously; `runtime.NumCPU()` reports the logical CPU count visible to the process at startup. The values can differ, especially in containers or when CPU allocation changes after startup. The runtime does not prevent creating more workers than `GOMAXPROCS`; extra workers may help when they often wait on I/O, but adding goroutines alone usually does not speed up purely CPU-bound work. Inspect the runtime's current configuration and measure the workload instead of deriving the worker count from the host's CPU count. The [`GOMAXPROCS`](https://pkg.go.dev/runtime#GOMAXPROCS) and [`NumCPU`](https://pkg.go.dev/runtime#NumCPU) documentation describes these as different quantities.

Change one condition: if the service handles only two concurrent requests, a limit of four does not make the service finish sooner. The other two requests wait in a downstream queue; the application still retains more outstanding work, which can increase latency and resource use. A pool helps only when its limit fits the dependency's capacity and queuing policy.

Here is a small pool with two workers and a shared result counter:

```go
package main

import (
    "errors"
    "fmt"
    "sync"
    "sync/atomic"
)

func sumTasks(tasks [][]byte, workers int, task func([]byte) int64) (int64, error) {
    if workers <= 0 {
        return 0, errors.New("workers must be positive")
    }

    jobs := make(chan []byte, workers)
    var total atomic.Int64
    var wg sync.WaitGroup

    for i := 0; i < workers; i++ {
        wg.Add(1)
        go func() {
            defer wg.Done()
            for job := range jobs {
                total.Add(task(job))
            }
        }()
    }

    for _, job := range tasks {
        jobs <- job
    }
    close(jobs)
    wg.Wait()
    return total.Load(), nil
}

func main() {
    tasks := [][]byte{[]byte("A"), []byte("B"), []byte("C"), []byte("D")}
    total, err := sumTasks(tasks, 2, func(job []byte) int64 {
        return int64(len(job))
    })
    if err != nil {
        panic(err)
    }
    fmt.Println(total) // 4
}
```

The pool reuses two goroutines, so at most two calls to `task` run at once. The channel holds at most two queued jobs, and `close` tells the workers that the producer has finished sending. `Wait` joins the workers before the total is read. Both workers update `total`, so the addition must be atomic; the worker limit and counter safety solve different problems. The `task` callback must also be safe for concurrent calls, and the caller must not mutate bytes while a worker is reading them. If the callback calls a service that can handle only two requests, increasing the pool to four will not make that service process work faster. This example only illustrates the concurrency limit; cancellation and returning worker errors need additional protocols, covered in the Context and worker-pool lessons.

### Read a stream once, process its chunks concurrently

The book next reads from an `io.Reader`: the parent goroutine reads each chunk, sends it through a bounded channel, and a fixed set of workers processes independent chunks and adds results to an atomic counter. Its example chooses `n = 10` workers and gives the channel capacity `n`; each worker ranges over jobs, calls `task`, and adds its `int64` result. The producer allocates a fresh 1,024-byte buffer for each read, sends the chunk, then closes the channel and waits for all ten workers before returning the total.

```text
io.Reader → producer reads chunks → bounded jobs channel → N workers → atomic total
                                         close jobs → Wait → return the result
```

The producer owns reads from the stream; workers receive separate chunks. This keeps stream reading in one place, limits queued chunks, and allows processing to overlap. If results must follow input order, each chunk also needs a sequence number and a result-assembly step; the example's sum does not depend on completion order.

The book's read loop is a sketch for explaining the pool, not a general-purpose reader loop. `io.Reader.Read` may return fewer bytes than the buffer length without reporting EOF, and it may return `n > 0` together with an error. Process only `buf[:n]` before handling `err`; do not assume one `Read` fills 1,024 bytes. A buffer sent to a worker must stay unchanged while that worker uses it. The book allocates a new buffer for each read; if production code reuses buffers, it must receive ownership back after processing or copy the bytes. The [`io.Reader` contract](https://pkg.go.dev/io#Reader) describes these cases.

Real CPU time, I/O latency, and load all vary. Compare throughput, latency percentiles, queue depth, CPU, and dependency saturation while changing the worker limit. A useful threshold for one machine, runtime, and workload does not automatically transfer elsewhere. The book's parallel merge sort illustrates why a split threshold must be measured; its benchmark number is not a Go constant.

### Merge sort reveals which work is independent

Merge sort splits a list into halves, keeps splitting until each part has one element, then joins the sorted parts. The book's figure uses `[6, 5, 12, 10, 9, 1]`:

```text
[6, 5, 12, 10, 9, 1]
      /                 \
 [6, 5, 12]            [10, 9, 1]
       ...                  ...
 [5, 6, 12]            [1, 9, 10]
      \                 /
       [1, 5, 6, 9, 10, 12]
```

The two halves can be sorted independently; the merge step must wait until both are sorted. Running the branches as goroutines changes the schedule, not the dependency at the merge. For a small slice, creating, scheduling, and joining tasks can cost more than the sorting work. The algorithm's shape reveals an opportunity to overlap work; measuring the real workload tells whether it is faster.

The book's parallel version starts one goroutine for each half, waits for both with `sync.WaitGroup`, and merges only after they finish. If recursion continues down to individual elements, the number of goroutines grows with the input even though the smallest branches have almost no useful work. The author adds a threshold: sort a slice sequentially when it contains at most 2,048 elements, and split larger slices. That value came from the example's measurements; it is not a standard threshold for every machine.

In the benchmark reported by the book, using 10,000 elements on a four-core machine, the unthresholded parallel version is slower than the sequential version; the version with a 2,048-element threshold is more than 40% faster in that measurement. The useful lesson is to compare variants with benchmarks on a workload close to the real environment. Creating goroutines, scheduling, synchronizing, and merging all have costs. When each goroutine has too little work, those costs outweigh the computation. Do not use the book's benchmark time to predict performance on a current machine or runtime.

| Version in the book | How it splits work | Reported result |
| --- | --- | --- |
| Sequential | Sorts the entire slice using the ordinary recursive structure | `2,278,993,555 ns/op`, the example's comparison baseline. |
| Parallel V1 | Starts goroutines for both halves at every split | `17,525,998,709 ns/op`, slower than sequential in the reported benchmark. |
| Parallel V2 | Uses the sequential version for slices of at most 2,048 elements | `1,313,010,260 ns/op`, more than 40% faster than sequential in the same benchmark. |

These numbers are preserved as printed in the book; they belong to that workload and cannot be compared directly with a current machine. The threshold matters because it reduces the number of tiny tasks without changing the sorting result. Each merge still waits for both halves to finish; `WaitGroup` waits for the two branches but does not protect arbitrary shared data. In this example, each branch works on a separate slice half, so they do not overwrite the same element; merging starts after both branches finish.

### Race-free code can still contend for cache

Two goroutines can update different variables without a data race, while those variables still occupy the same cache line. When two CPUs repeatedly write different parts of that line, the cache-coherence protocol may move ownership between caches. This **false sharing** reduces throughput even though the program has no conflicting variable accesses.

For example, counters `left` and `right` may be logically independent, yet if they sit next to each other in a struct, two workers updating them can make a cache line change owners repeatedly. Keeping worker-local counters and combining them after workers finish can reduce shared writes. Padding or aligning data depends on the architecture; consider it only after profiling or benchmarking identifies this bottleneck. “Race-free” does not mean “free of hardware-level coordination cost.” The [data races and race conditions](/en/notes/fundamentals/concurrency_race/) note explains the correctness boundary; [profiling and cache locality](/en/notes/go/profiling-cpu-memory-contention-and-traces/) examines cache-line invalidation, measurement clues, and padding limits in more depth.

Here is a small case where it is easy to reason about shared writes:

```go
func squares(input []int) []int {
    output := make([]int, len(input))
    var wg sync.WaitGroup
    for i, value := range input {
        wg.Add(1)
        go func(index, n int) {
            defer wg.Done()
            output[index] = n * n
        }(i, value)
    }
    wg.Wait()
    return output
}

fmt.Println(squares([]int{3, 1, 2})) // [9 1 4]
```

Each task receives its own index and number, then writes a distinct element. No task appends to or replaces `output`. `Wait` ensures all writes complete before the caller reads the result. Tasks may finish in any order while the result order stays tied to input indices. The caller must not mutate the input concurrently while `squares` reads it.

This example explains lifecycle and data ownership, not an efficient way to square integers. Tiny multiplications may be cheaper than goroutine overhead, and an enormous input would launch too much work. Assume numbers whose squares fit in `int`; arithmetic overflow is a separate concern.

## A goroutine is not an operating-system thread

| Unit | Memory relationship | Who schedules it? | Resource implications |
| --- | --- | --- | --- |
| Process | Normally isolated from other processes | OS | Own resources; communication often needs IPC |
| OS thread | Shares its process address space | OS | Own stack; switch costs depend on the OS |
| Goroutine | Shares process memory with other goroutines | Go runtime over OS threads | Small adaptable stack; no one-to-one thread mapping |

A private stack does not make heap objects private. Two goroutines can still hold references to the same map or user object and race on it.

The often-quoted 2 KiB stack size is a runtime minimum, not a guarantee that every goroutine always occupies exactly that amount. Initial sizing can adapt, and stacks can grow or shrink. Stack growth may allocate new storage and copy the stack. Ordinary switching saves and restores execution state such as SP and PC; it does not require copying the entire stack on every switch.

There is no fixed nanosecond switching cost or universally safe goroutine count. Hundreds of thousands can be reasonable for some workloads, but stacks, retained objects, socket limits, GC, and CPU constrain the useful count. The OS continues to schedule the threads underneath Go's scheduler.

## How G, M, and P divide the runtime's job

```text
G: goroutine state + stack
             executes on
M: OS thread + P: resources/right to execute ordinary Go code
                 ├─ local runnable queue
                 ├─ runnext
                 └─ allocation/runtime caches

shared global queue ↔ scheduler ↔ network poller
```

A G holds work and execution state. An M is an OS thread executing instructions. A P is a logical scheduling resource needed by an M to execute ordinary Go code. A P is not a core; neither G nor M is pinned to a particular core by this model.

`GOMAXPROCS` controls the number of Ps. It does not cap total goroutines or OS threads: blocked syscalls or cgo can require more Ms than Ps. This is why setting it to 2 does not mean the process owns only two threads.

For source readers, familiar implementations give each P a local queue of 256 entries plus a separate preferred `runnext` slot. The bootstrap thread is called M0, but that does not promise `main` always runs there. Each M has a `g0` used on a system stack for certain runtime work; it is not an ordinary application goroutine created by `go`. These names and sizes belong to runtime implementations.

### Why container CPU configuration matters

Starting with Go 1.25, the new default considers the number of logical CPUs, CPU affinity, and, on Linux, the cgroup's average CPU quota. This behavior depends on the language version declared by the main module: modules using Go 1.24 or earlier language semantics keep the older compatibility default unless configured otherwise. A Kubernetes CPU request is not a CPU limit, so the runtime does not use a request to calculate this value. Fractional quotas are rounded up because `GOMAXPROCS` is an integer; the runtime typically does not set it below 2 unless the available CPU or affinity count is below 2. The default may be updated about once per second when the quota or available CPUs change, and less often while the application is idle.

Setting the `GOMAXPROCS` environment variable or calling `runtime.GOMAXPROCS` manually disables automatic updates. For modules whose `go` directive is 1.24 or earlier, the compatibility defaults are `GODEBUG=containermaxprocs=0` (retain the older `NumCPU`-based default) and `GODEBUG=updatemaxprocs=0` (disable periodic updates). Newer module versions use the container-aware defaults unless these options are set. So “Go reads the container” does not mean every running Go application automatically uses its current quota. This value limits the number of goroutines executing Go code simultaneously; it does not limit the number of Gs, waiting requests, or the CPU quota assigned to the container.

Inspect the application's Go version and configuration before explaining container performance from the host CPU count. `runtime.GOMAXPROCS(0)` reads the current setting without changing it. Starting with Go 1.25, `runtime.SetDefaultGOMAXPROCS()` restores the runtime-selected default and automatic updates.

## Follow what happens when work stops being runnable

A runnable G can be selected by an M holding a P and begin running. If it must wait for a channel or lock, it can **park**: the G waits while the M/P executes another G. The parked G generally uses no continuous CPU, but its stack and reachable objects still consume memory.

A blocking syscall is different: the OS may block the M itself. Runtime mechanisms release or retake its P so another M can execute Go work. After the syscall returns, the G may reacquire a P or become runnable and wait again. There is no single return path that applies in every situation.

For supported network I/O, the network poller waits for readiness using OS mechanisms such as epoll, kqueue, or IOCP. That lets a waiting G release execution resources. Not every file operation or cgo call uses this path, so “I/O blocks only a goroutine” needs that qualification.

Idle Ps can steal runnable work from other Ps, commonly taking part of a queue to reduce contention. A global runnable queue holds shared work, and fairness checks help avoid starving it. Some scheduler paths check it every 61 scheduling ticks; a scheduling tick is not a millisecond or a bound on waiting time.

Historical global batching used roughly `len(global queue)/P + 1`, further bounded by available Gs, the caller's requested limit, and about half a local queue. A formula such as `min(..., 128)` is only a simplified view. The scheduler also considers timers, network readiness, GC, and thread state; there is no universal local → global → steal → poller search order.

Go 1.14 introduced asynchronous preemption on supported platforms in addition to cooperative safe points. Consequently, modern Go should not be described as a purely cooperative scheduler. Preemption makes execution possible for other work; it does not supply the synchronization your program needs. `runtime.Gosched` likewise yields without establishing a shared-memory protocol.

## Give every goroutine an owner and an exit path

Suppose a worker has produced a value but the caller abandons the result. An unconditional send can wait forever. A cancellable send provides another way out:

```go
func forward(ctx context.Context, out chan<- int, value int) error {
    select {
    case out <- value:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}
```

This function needs `context`. If the send cannot proceed and cancellation occurs, it returns an error. If both cases are ready, either may win; cancellation has no priority merely because of case placement. CPU loops before this send still need cancellation checks, and earlier I/O needs APIs that support context or deadlines.

Cancellation requests termination cooperatively. It does not join the worker. The owner needs a `WaitGroup` or completion channel when it must know cleanup has finished; see [Context](/en/notes/go/context/) for a worked cancel-then-join example. The [Channels](/en/notes/go/channels/) lesson explains how a coordinator closes output only after all senders finish.

### Several different problems are often called a leak

| Retained thing | A possible cause | Ownership decision needed |
| --- | --- | --- |
| Goroutine | Send without receiver, receive without future sender, missing completion | Exit condition and join |
| Context resources | Ignored cancel function | Cancel on appropriate return paths |
| Timer work/storage | Repeated creation or retained timers | Timer lifetime and version semantics |
| External resource | Unclosed body, file, or database rows | The owner calls `Close` |
| Heap object | A small slice retains a large array | Copy retained data or drop aliases |

A mutex is not reentrant: taking the same lock twice can deadlock, as can cyclic lock dependencies or forgetting `Unlock`. I/O without an effective timeout can retain work indefinitely. An unclosed HTTP response body may impair connection reuse and retain resources, but does not imply exactly one leaked goroutine per body. GC does not perform the application's shutdown protocol.

Timer advice must specify the version. Go 1.23 introduced new semantics for main modules whose `go` directive is 1.23 or later: unreferenced timers and tickers can be collected without calling `Stop`, and timer channels are synchronous. In Go 1.23–1.26, the `go` directive and `GODEBUG=asynctimerchan` could select the older compatibility semantics. Starting with Go 1.27, `time` always uses synchronous timer channels and the setting has been removed, regardless of the `go` directive. Repeated `time.After` can still cause allocation churn or accidentally restart a timeout on every loop; that is different from claiming every loop retains a timer until it fires.

### Panic recovery belongs at a deliberate boundary

An unrecovered panic in any goroutine can terminate the process. A deferred recovery must execute on the same goroutine as the panic; a recover in the caller cannot catch a panic in a new worker.

```go
go func() {
    defer func() {
        if value := recover(); value != nil {
            log.Printf("worker panic: %v\n%s", value, debug.Stack())
            // Report failure through the application's result mechanism.
        }
    }()
    doWork()
}()
```

This fragment assumes `doWork` exists and imports `log` and `runtime/debug`. It illustrates where recovery works, not a complete result protocol. If a service deliberately recovers at a boundary, record a stack and surface failure; logging alone must not make a failed task look successful. There is no need to wrap every `go` statement in recovery by default.

## Investigate lifetime before changing scheduler settings

Track `runtime.NumGoroutine` over time alongside active requests. An increase during load may be expected; an increase after load has ended needs more evidence. A goroutine profile shows where workers remain parked, while pprof and execution traces reveal contention, scheduling delays, and CPU use.

`GODEBUG=schedtrace=1000` prints a scheduler summary roughly every 1,000 milliseconds; `scheddetail=1` adds detail. This is raw diagnostic data, not a performance fix. A goroutine profile shows current goroutine stacks; an execution trace helps follow scheduling, syscalls, GC, and waits. A CPU profile shows where code spends CPU, while block or mutex profiles help investigate synchronization waits. Profilers can add overhead or interfere with one another, so collect only the kind of evidence needed. Keep debugging HTTP endpoints off the public Internet.

Go 1.27 adds the `goroutineleak` profile in `runtime/pprof` and a corresponding `net/http/pprof` endpoint. The runtime looks for a class of goroutines blocked on Go's first-class concurrency primitives: channel sends and receives, blocking `select`, `Mutex`, `RWMutex`, `WaitGroup`, and `Cond`. The profile does not classify file or network I/O, direct syscalls, or custom primitives as leaks through this mechanism. Reachability-based detection can miss a leak when a synchronization object remains reachable through a global variable or runnable goroutine; it also reports a leak only after it occurs, rather than predicting one. This analysis runs with garbage collection and can add GC work, especially for long dependency chains. Treat the profile as another source of evidence, then compare it with the expected owner and exit path.

The race detector finds unsynchronized memory accesses in exercised paths, not every lost update, deadlock, or lifetime bug. Tools such as `go.uber.org/goleak` can help identify leftover goroutines in tests, with allowances for legitimate background work. Interpret tool output against ownership and expected shutdown behavior.

## Predict before reading the answers

1. Can `WaitGroup.Wait` replace a mutex around increments to one shared integer?
2. The caller cancels while a worker is blocked sending. What lets the worker exit, and what tells the caller it has exited?
3. Does a thousand parked goroutines imply a thousand blocked OS threads? Does a rising goroutine count prove a leak?
4. With two Ps and four requests, what changes when the worker limit rises from 2 to 4 if the service accepts four concurrent requests? What if it accepts only two?

**Answers:**

1. No. Waiting coordinates completion; it does not stop workers from racing while they run. Protect shared updates or assign independent data as in `squares`.
2. A select on the send and `ctx.Done()` provides an exit path. A completion channel or `WaitGroup` provides the separate join. Earlier blocking operations also need a stop policy.
3. No to both. Parked Gs can share far fewer Ms. The count must be compared with workload, retained resources, stacks, and whether the goroutines disappear after their owner finishes.
4. If the service can handle four requests, I/O can overlap and all four may finish near the same time; CPU-bound work still has at most two jobs running simultaneously because there are two Ps. If the service handles only two, the other requests queue downstream. Throughput does not rise, but more work is retained and latency may increase. Measure with the dependency's real limits.

## References

- *100 Go Mistakes and How to Avoid Them*, chapter 8, #55–56, PDF pp.183–192 — the coffee-shop analogy, scheduler, and parallel merge-sort benchmark; reported numbers apply only to that workload.
- *100 Go Mistakes and How to Avoid Them*, chapter 8, #58.4.2–#59, PDF pp.198–206 — happens-before, CPU/I/O/memory-bound workloads, a stream-reading worker pool, and the distinction between `GOMAXPROCS` and `runtime.NumCPU`; the book's read loop is a sketch and production code must follow the `io.Reader` contract.
- [`io.Reader`](https://pkg.go.dev/io#Reader) — short reads, bytes returned with an error, and processing `n` bytes before handling `err`.
- [sync.WaitGroup](https://pkg.go.dev/sync#WaitGroup) — completion and `Go` contracts.
- [Google Go Style: synchronous functions](https://google.github.io/styleguide/go/decisions.html) — why callers should control concurrency.
- [Runtime package: GOMAXPROCS](https://pkg.go.dev/runtime#GOMAXPROCS) — defaults, quotas, affinity, and updates.
- [Runtime package: NumCPU](https://pkg.go.dev/runtime#NumCPU) — the logical CPU count at process startup; later allocation changes are not reflected.
- [Runtime HACKING](https://go.dev/src/runtime/HACKING) — the G, M, and P model in runtime documentation.
- [Runtime data structures](https://go.dev/src/runtime/runtime2.go), [scheduler source](https://go.dev/src/runtime/proc.go), and [stack implementation](https://go.dev/src/runtime/stack.go) — scheduler details rechecked on 2026-11-28; these queues and structures are implementation details, not language guarantees.
- [Go 1.25 runtime changes](https://go.dev/doc/go1.25#runtime), [Go 1.14 runtime changes](https://go.dev/doc/go1.14#runtime), and [Go 1.27 release notes](https://go.dev/doc/go1.27) — version-specific behavior.
- [Go 1.23 timer changes](https://go.dev/wiki/Go123Timer) — initial changes to timer collection and timer channels.
- [Go 1.27 goroutine leak profile](https://go.dev/doc/go1.27#goroutine-leak-profile) — detection scope and the `goroutineleak` endpoint.
- [runtime/pprof](https://pkg.go.dev/runtime/pprof) — predefined profiles.
- [Diagnostics](https://go.dev/doc/diagnostics) — profiles, traces, and other observation tools.
