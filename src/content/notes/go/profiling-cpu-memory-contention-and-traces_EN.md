---
title: "Profiling CPU, memory, contention, and traces"
category: "Go"
tags: ["golang", "profiling", "pprof", "performance", "memory", "concurrency"]
description: "Start from the symptom, choose the right measurement, read CPU/heap/block/mutex profiles and execution traces, then validate an optimization on representative load."
updated: 2026-11-27
translationKey: "go/profiling-cpu-memory-contention-and-traces"
---

An endpoint that returns the product catalog became slower as traffic increased. Looking at the code, we see a loop, a map, JSON, and a mutex. Each looks suspicious, but changing the easiest thing to spot may not address the cause. If a request is slow because its goroutine is waiting for a lock, optimizing a computation loop may not reduce latency.

Profiling turns a hunch into evidence. Start with the question, choose a suitable measurement, read its result according to what it means, then change one thing and measure again. A profile is not a final verdict: it describes one run, one workload, one build, and one environment.

The note on [benchmarking real work](/en/notes/go/benchmarking-and-measuring-real-work/) explains how to design a benchmark with a clear boundary. This note connects benchmarks to pprof, runtime traces, memory, contention, and profile-guided optimization.

## 1. Write the question before opening a profiler

“The application is slow” does not identify what to measure. Name the symptom, subject, and conditions:

- Which request is slow: which endpoint, and what are its p50/p95/p99?
- Under what load: how many requests per second and how many concurrent requests?
- Are CPU or memory limits in effect?
- Is latency inside the application, database, network, or queue?
- Are we trying to reduce processing time, retained memory, allocation per request, or lock wait?

A CPU profile answers, “Which stacks used CPU during the sample window?” It does not answer by itself, “Why did this request wait for 400 ms?” A heap profile shows allocation origins through sampling; it does not reveal by itself who still holds an object alive. A trace shows goroutines being scheduled, waiting, and running over time; it does not replace a profile for finding CPU hot spots.

## 2. Each tool observes a different slice

| Evidence | Question it answers | Question it does not answer on its own |
| --- | --- | --- |
| Latency, throughput, and error metrics | When did the symptom appear and how many requests did it affect? | Which code line consumed CPU? |
| CPU profile | Which stacks used CPU during the sample window? | How long did a goroutine wait on I/O or a mutex? |
| Heap/alloc profile | Which stacks allocated or retained much of the sampled memory? | Who holds the reference and why is the object still reachable? |
| Block profile | At which synchronization primitive did goroutines wait and for how long cumulatively? | Which critical section caused mutex contention? |
| Mutex profile | Which critical sections caused lock wait time? | Which particular request is slow from the user’s perspective? |
| Execution trace | How did goroutines, the scheduler, syscalls, and GC proceed over time? | Which function is a CPU or allocation hot spot? |
| Distributed trace | Which services and dependencies did a request visit? | How did the Go runtime schedule goroutines inside one process? |

The **execution trace** in this note is the Go runtime event trace. It differs from the distributed trace described in [logging, tracing, and metrics in Go](/en/notes/go/logging-tracing-metrics-in-go/). Both can be useful: a distributed trace finds which service or dependency slowed a request; a runtime trace examines goroutine scheduling inside one process.

## 3. Choose a workload that resembles the work to improve

A profiler only sees code that runs. If a benchmark decodes one small in-memory payload but the incident occurs while 80 concurrent requests read a large catalog, the measurements answer different questions.

Before collecting a profile, fix the important conditions:

1. **Request path:** use the same endpoint, data, authorization, and dependencies as the symptom under investigation.
2. **Load:** approximate real throughput and concurrency; one sequential goroutine may not create contention.
3. **Data size:** include common distributions and large cases, not just one sample small enough to keep the cache warm.
4. **Environment:** record the Go version, OS, CPU architecture, build flags, CPU quota, `GOMAXPROCS`, memory limit, and GC configuration.
5. **System state:** distinguish cold startup from steady state; record whether caches were warmed.
6. **Dependencies:** keep the database, network, or fake boundary consistent. If a fake removes the suspected part, the benchmark does not represent the full path.

If production is not an option, build a benchmark or staging workload that is as close to production as possible. It does not need to simulate everything; state what matches and what differs.

## 4. A baseline shows whether a change actually helped

Before changing code, save the results that must remain protected: p95/p99, throughput, errors, CPU, allocation rate, live heap, GC CPU, and the number of workers waiting. Record the binary, Go version, load setup, and deployment configuration. If we only save “it was faster after the change,” we do not know whether the environment remained comparable.

Small benchmarks should run multiple samples under similar conditions. Background load, run order, CPU frequency, and hot or cold caches can make one candidate look faster in a single run. For benchmark results, use a comparison tool such as `benchstat`; for a service, repeat the same load scenario and compare latency distributions, not just the best request.

Do not bundle unrelated adjustments into one trial. If we change the algorithm, layout, worker count, and GC setting together, a good result does not tell us which change helped or hurt. Change one hypothesis at a time to preserve a clearer cause-and-effect relationship.

## 5. Read pprof as sampled data, not a complete event log

`go tool pprof` can show `top`, a call graph, a flame graph, and source-line listings. Two columns that are easy to confuse are:

- **flat:** cost attributed to the function itself, without adding the functions it called.
- **cum:** total cost along the call path from that function, including its counted callees.

A function with high `cum` but low `flat` may be a node calling a lot of expensive work. A function with high `flat` often spends cost inside itself. Follow the call path; do not optimize a wrapper just because its name is near the top of a list.

A profile is sampled or aggregated according to its profile type; it does not record every instruction or every allocation. A function missing from the view is not proof that it never ran: it may account for too few samples, have been inlined by the compiler, or fall outside the collection window. Combine a profile with metrics and traces instead of treating one chart as absolute proof.

A call graph shows which caller/callee paths carry the cost; a flame graph lets us zoom into one ancestry path. The values remain samples or costs aggregated over the collection window, not the latency of one request. In the book’s example, the call graph shows that `decode` used 0.06 seconds of CPU over 30 seconds, including 0.02 seconds in `RecordBatch.decode` and 0.01 seconds in `makemap`. We can drill down to source lines with `weblist`, but must interpret them alongside the workload and sample window.

## 6. A CPU profile finds work using CPU cycles

A CPU profile is useful when the CPU is busy and we want to know which stacks used that time. It samples stacks that are executing; goroutines asleep, waiting on the network, or waiting for a mutex usually do not accumulate CPU while they wait.

So a slow request with a low CPU profile is not a contradiction. The process may be waiting on a database, socket, mutex, channel, scheduler, or CPU quota. When CPU is high, the profile may point to JSON encoding, regular expressions, hashing, GC workers, a loop, or synchronization. Read the cause before changing code: is the cost inside that function, or is its caller invoking it too often?

`go test` can save profiles for a benchmark. The following commands illustrate how to collect data and inspect two memory views; replace the package and benchmark names with the real target:

~~~sh
go test -run '^$' -bench '^BenchmarkList$' -benchmem \
  -cpuprofile cpu.prof -memprofile mem.prof ./internal/catalog

go tool pprof cpu.prof
go tool pprof -sample_index=alloc_space mem.prof
go tool pprof -sample_index=inuse_space mem.prof
~~~

These commands illustrate the workflow; they were not run for this note. If the benchmark did not run because its name did not match, the resulting profile cannot answer the intended question. Read the command, workload, and profile scope together.

## 7. Allocation differs from memory still retained

For a heap profile, two views often answer different questions:

- **`alloc_space` / `alloc_objects`:** total bytes or number of objects allocated since program start, including objects already collected. This view helps when allocation churn may be increasing allocator or GC work.
- **`inuse_space` / `inuse_objects`:** bytes or objects still alive in the sampled heap snapshot. This view helps when a cache, slice, or reference may retain objects longer than expected.

An endpoint can allocate many short-lived objects but finish with a small live heap. A cache initialized once can retain a large live heap even if the current allocation rate is low. These need different fixes: reducing churn does not necessarily release the cache; evicting the cache does not necessarily reduce request allocations.

A heap profile is sampled, so it is not a complete list of every object. Treat the values as evidence for finding hot spots; confirm with repeated captures under the same workload and runtime metrics. The [garbage collection](/en/notes/go/garbage_collection/) note goes deeper into reachability, heap, GC pacing, and the difference between the Go runtime heap and RSS.

### Compare heap snapshots to find memory that keeps growing

A standard heap profile reflects the most recently completed garbage collection. Allocations made after that collection may not yet appear; the profile is designed to describe live objects rather than mix unreclaimed garbage into the snapshot. `heap` defaults to `inuse_space`, while the `allocs` profile defaults to `alloc_space`.

The current runtime sets `runtime.MemProfileRate` to 512 KiB by default: the profiler aims to sample one allocation per that many bytes, on average; it does not promise a sample at every object boundary. Setting the rate to `1` records every allocation but increases profiling cost. If the rate is changed, set it once early in the program because profile tools assume the rate stayed constant.

To look for retained objects, take two profiles at comparable workload and system states, far enough apart for a trend to emerge. We can request a collection before a heap snapshot with `?gc=1`, then subtract the earlier snapshot from the later one:

~~~sh
curl -o heap-before.pb.gz 'http://localhost:6060/debug/pprof/heap?gc=1'
# Continue an equivalent workload, then collect the next snapshot.
curl -o heap-after.pb.gz 'http://localhost:6060/debug/pprof/heap?gc=1'
go tool pprof -diff_base=heap-before.pb.gz heap-after.pb.gz
~~~

Forcing GC changes runtime state and consumes work; use it to compare snapshots under consistent conditions, not as a way to fix a service leak. A large rise in `alloc_space` with relatively stable `inuse_space` often suggests allocation churn. If both rise, objects may be retained, but that alone does not prove a leak: workload growth or an expanding cache may explain it. Combine profile differences with heap, GC, and reference-ownership evidence.

## 8. Block and mutex profiles observe contention from different sides

A **block profile** records where goroutines wait on synchronization primitives such as mutexes, channels, `WaitGroup`, or timers. It must be enabled with `runtime.SetBlockProfileRate`; an empty profile does not mean the program never blocked if profiling was not enabled.

A **mutex profile** focuses on wait time caused by mutex contention. Reported stacks are associated with the critical section causing the wait; in a common case, the prominent location is the `Unlock` of the goroutine holding the lock, not the `Lock` of every blocked goroutine. Read it as “which critical section made many waiters queue up?”, not as “which line consumed CPU?”

When we need to identify what a waiter is doing and how the scheduler interrupted the lock holder, inspect a runtime trace alongside the profile. Read the [goroutine and concurrency](/en/notes/go/goroutines/) note as well: a data race, lock contention, and false sharing are different problems. Block and mutex profiling have a cost; enable them intentionally and measure each type separately when precision matters.

### A goroutine profile is a snapshot of the stacks that exist now

The goroutine profile reports every goroutine’s stack at collection time. It helps when the goroutine count grows over time or many goroutines are stuck at one wait point: repeated stacks give us questions about their lifecycle and exit path. A high count in one snapshot is not enough to diagnose a leak; compare counts and stacks across captures under similar workloads. `/debug/pprof/goroutine?debug=2` returns a readable text dump of the stacks; it is a state snapshot, unlike a block profile that accumulates waiting time.

Since Go 1.27, `goroutineleak` is a separate profile for a common class of leak: goroutines blocked on a channel or `sync` primitive that no remaining goroutine can unblock. When `net/http/pprof` is registered, the profile can be collected at `/debug/pprof/goroutineleak`. The runtime uses reachability analysis during GC; this profile cannot detect every kind of leak, especially when the primitive remains reachable from a global or from a runnable goroutine, or when a goroutine waits outside the supported primitives. Therefore, an empty profile does not prove the program has no goroutine leaks. This API is version-specific; check the target toolchain before relying on it.

Block and mutex profiles are disabled by default. `runtime.SetBlockProfileRate(rate)` sets sampling by blocked time: the runtime aims to sample one event per `rate` nanoseconds spent blocked; `rate = 1` records every event and has higher overhead. `runtime.SetMutexProfileFraction(rate)` reports one out of roughly `rate` contention events on average; `rate = 0` disables it. Enable these before the workload being investigated, record the rates, and remember that profile values represent cumulative wait time across samples. A block profile points to where a goroutine waited; a mutex profile usually points to the end of the lock holder’s critical section, such as `Unlock`.

The book also lists network and filesystem waits as places where goroutines can stop. Current Go documentation defines the block profile around synchronization primitives such as mutexes, channels, `WaitGroup`, `Cond`, and timers. Do not assume every I/O wait appears in the block profile; use a goroutine dump or execution trace to inspect syscalls, networking, and scheduling.

The book says the `threadcreate` profile has been broken since 2013 and cites an old issue. Current `runtime/pprof` documentation still lists it as the stack traces that led to OS-thread creation. Do not turn that historical note into a blanket claim about every current Go version; if OS-thread growth is suspected, check the actual toolchain, platform, and profile. Goroutine count is not OS-thread count: the scheduler can run many goroutines on fewer threads.

## 9. An execution trace explains time and scheduling

A runtime trace records events such as goroutine creation, running, blocking, waking, syscalls, GC, and virtual processor activity. In the `go tool trace` viewer, we can see whether a worker is not running because CPU is unavailable, held by a network syscall, competing with GC, or waiting in turn on a shared resource.

Use a trace when metrics say a request is slow but the CPU profile has not identified a hot spot, or when we need to understand why parallel work became nearly sequential. A trace is not the best tool for finding a CPU or allocation hot function; start with a profile for those questions. A runtime trace also does not create a span for every function automatically. We can add tasks and regions with a bounded set of names to mark an operation of interest; avoid creating a distinct label for every request if that makes traces harder to read.

In the timeline, each virtual processor has its own execution lane; running work, syscalls, GC, and waits show what the CPU was doing. A rapid succession of tiny bars may indicate work split too finely, but inspect the related goroutines and workload before deciding. Figure 12.39 shows a roughly 40 ms stop-the-world phase on four CPUs. In the first merge-sort implementation, short bars show many short runs; the authors estimate that close to half of the CPU interval under study was not application code but runtime work starting and scheduling goroutines. Their second implementation has noticeably fewer gaps and is about an order of magnitude faster in their benchmark. These are trace observations and results from the authors’ workload, not a fixed Go overhead or proof that every small goroutine is bad.

To measure one operation across goroutines, create a **task**. A task follows a `context.Context` and ends when `End` is called. A **region** marks a synchronous interval in one goroutine and can be nested. Use a bounded set of task/region names to group work; the trace can report task-duration distributions by task type. Do not create a new task type for every request ID. The fragment below marks phases of one request. If work moves to another goroutine, pass the context and end the task only after its child goroutines finish:

Figure 12.43 in the book illustrates a table of duration distributions for two task types (`fibonacci` and `store`). These are durations of marked operations grouped by task type; they differ from a CPU profile, which samples stacks by function to find CPU cost.

~~~go
ctx, task := trace.NewTask(ctx, "catalog-request")
defer task.End()

trace.WithRegion(ctx, "load-items", func() {
	items = loadItems(ctx)
})
~~~

A CPU profile aggregates samples by stack and may miss brief work; an instrumented region marks a time boundary we chose, but does not explain why a goroutine had to wait. Use profiles to find CPU/allocation cost, then runtime traces to explain scheduling and duration; add tasks or regions when the question needs a logical boundary the runtime cannot infer.

Since Go 1.25, `runtime/trace.FlightRecorder` can keep a recent window of events so it can be written after a noteworthy condition is detected. This is version-specific API; use it only when the target toolchain supports it, and account for its separate window and memory limits. On older programs, collect a bounded trace window with the available tools.

## 10. Example: a request is slow because it waits for a mutex

Suppose a service receives 200 catalog requests per second. Its p95 rises to 420 ms, database p95 remains near 45 ms, and CPU does not use all of its quota. The CPU profile does not show one dominant computation. That weakens the hypothesis that “a CPU loop is running too long,” but it does not explain the increase in request latency. Do not subtract database p95 from overall p95 to calculate the remaining time: percentiles from separate stages cannot be added or subtracted independently that way.

The block profile shows many goroutines waiting while reading the catalog. The mutex profile points to a critical section in the service: code holds a read lock while traversing thousands of entries and serializing the result. A runtime trace shows requests queueing; the goroutine holding the lock has to finish its work before the others can proceed. The question has changed from “which function should be optimized?” to “why is this shared access held for so long?”

One possible change is to make an immutable data snapshot while holding the lock briefly, release it, and serialize afterward. The snapshot must own or protect all nested data; a shallow copy of a slice containing pointers does not make the objects behind it immutable. Then rerun the same endpoint, concurrency, data size, quota, and database setup. If p95 falls while correctness, errors, and throughput remain within the goal, the hypothesis gains support. These values illustrate reasoning; they are not a benchmark.

**Changed condition:** if the block and mutex profiles show almost no waiters but the CPU profile shows JSON encoding using substantial CPU, shortening the critical section will not address the main hot spot. Then measure the representation or encoding work, or reduce repeated work, on the same workload.

## 11. Cache locality is a hypothesis about data used together

Before optimizing, the chapter orders priorities as correctness, clarity, concision, and then speed. “Mechanical sympathy” means understanding enough about how the system works to form a grounded hypothesis; it does not mean guessing a CPU cache from intuition. Change code only when speed matters to users or operating cost, then compare it with a saved baseline on a representative workload.

### The CPU fetches data in blocks

In the book’s example, an Intel Core i5-7300 has two physical cores and four logical cores. The author lists 64 KB total L1 (split into 32 KB for data and 32 KB for instructions), 256 KB L2, and 4 MB L3; the illustrative latency is about 1 ns for L1, four times that for L2, and ten times L1 for L3, while RAM is about 50–100 times slower than L1. These are figures for one CPU in the book, not a universal configuration or ratio. A cache closer to a core is usually faster but smaller; when data is absent at one level, access may continue to a lower cache or RAM.

Two kinds of locality explain why the access pattern matters. **Temporal locality** means code reuses the same address or variable soon, such as `i`, `length`, and `total` in a summation loop. **Spatial locality** means code accesses nearby addresses. A Go slice has a contiguous backing array, so walking `s[0]`, `s[1]`, and `s[2]` usually makes use of spatial locality.

A CPU typically moves a **cache line**—a fixed-size contiguous address range—instead of fetching only one variable. The book uses a 64-byte line, enough for eight `int64` values. For a 16-element slice, the first read of `s[0]` can cause a **compulsory miss** and fetch `s[0]` through `s[7]`; the next seven reads can hit in cache. Reading `s[8]` needs a second block, after which the last seven reads can hit. That simplified model has two misses and 14 hits. This explains Figures 12.2–12.3; it does not promise that a CPU must fetch exactly this way on every run: hardware may prefetch data, retain it under another policy, or use a different line size.

The book does not explore **inclusive** caches (data at one level is also present at another) and **exclusive** caches (a level can hold data evicted from another) in detail: these designs vary by vendor and are usually hidden by the hardware. For a Go application, it is more useful to ask whether the data is reused and measure on the target machine.

### The access stride changes how much fetched data is useful

The book compares `sum2`, which reads one element out of every two, with `sum8`, which reads one out of every eight. Counting additions might suggest that `sum8` is four times faster. But each 64-byte cache line in the example already holds eight `int64` values: when `sum2` reads one value, its neighbors are often already fetched, so three out of four reads benefit from cache hits. On the author’s machine, `sum8` was only about 10% faster, not four times faster. That figure belongs to the author’s benchmark; a different workload, compiler, cache, or CPU can produce a different result.

**Slice of structs** and **struct of slices** also suit different read patterns. With `Foo{a, b int64}`, `[]Foo` places each record’s two fields next to each other. If a hot loop sums only `a`, the unused `b` values are interleaved with the data being read. With `Bar{a, b []int64}`, the two sequences are stored separately; if we need only `a`, we can walk its sequence contiguously. The example keeps the total amount of data the same: 16 `Foo` values and 16 values in each `a` and `b` slice all contain 32 `int64` values. But the book’s simplified diagram shows that reading only the `a` fields takes four cache lines with `[]Foo` and two with the separate `a` sequence. That is a difference in the density of useful data for this traversal, not in total memory. The author’s benchmark found struct-of-slices about 20% faster on that machine. This does not mean SoA is always better: if an operation usually needs both `a` and `b`, or the API needs complete records, `[]struct` may be more natural and easier to use. Both measurements depend on the workload and hardware.

### Locality also depends on the path between addresses

In another example, the book assumes linked-list nodes were allocated contiguously, then compares that list with a slice that reads one element out of every two. The two structures have a similar density of useful data in the figure, but the slice is about 70% faster on the author’s machine. The next explanation uses **stride**: the distance between successive accessed addresses. A unit stride reads every adjacent element; it is predictable and traverses the fewest cache lines. A constant stride, such as skipping one element each time, is still predictable but traverses more cache lines and is less efficient. Figure 12.6 also introduces non-unit stride; the figure labels it unpredictable, while its explanation continues on the next page and belongs to the next reading block.

Locality is therefore a hypothesis about the path the program actually reads, not a rule that “slices are fast and linked lists are slow.” Cache size, line size, associativity, replacement policy, and prefetch behavior depend on the CPU. Intel’s manual describes hardware prefetch that benefits from some regular access patterns and strides on Intel processors; do not generalize that behavior to every CPU. Measure on a workload and hardware close to production, and keep the existing layout if the benefit is not stable. The [cache and memory hierarchy](/en/notes/operating-system/cache-memory-hierarchy/) note builds the hardware foundation; the [structs and data layout](/en/notes/go/structs/) note covers field order and alignment separately.

### A cache line’s placement matters too

Cache placement asks where hardware may put a cache line fetched from RAM. With a **fully associative** cache, a line may occupy any slot. With a **set-associative** cache, the cache is divided into sets; a memory block maps to one set but may occupy any of its few lines, or *ways*. The book’s toy cache has eight lines and is two-way, so it has four sets. An address can be understood as an **offset** (which byte within the line), a **set index** (which set), and a **tag** (which block is in that set). The number of ways limits how many blocks mapped to the same set can coexist; other sets may be empty while a line is still evicted.

The book’s diagram writes addresses in bits: 64 bytes equals 512 bits, or 2⁹, so it labels the low nine bits as the offset. In the usual byte-addressed view, a 64-byte line needs log₂64 = 6 offset bits. These are different address conventions for the same block size. When reading the book’s example, do not confuse 512 bits with 512 bytes.

This explains why a cache can miss before its total capacity is full: a **conflict miss** occurs when blocks used together map to one set and exceed that set’s number of ways. The book illustrates this with `[][512]int64` and `[][513]int64` matrices while summing only the first eight columns. The author saw no difference when each benchmark iteration used a new matrix; when the same matrix was reused, the 513-column version was about 50% faster on that machine. In the author’s example geometry, a 32 KB L1D, 64-byte lines, and eight ways give 64 sets. Each row of 512 `int64` values is 4 KiB, or 64 cache lines, so row starts are 64 cache-line steps apart—exactly the number of sets—and lines at the same column offset map to the same set. More rows than ways cause repeated eviction. Adding one column changes the row step to 4,104 bytes and breaks that repeated critical-stride pattern in the model. The 50% figure depends on the CPU, alignment, cache state, and workload; it is not a property of Go or all matrices.

Which line a full set replaces also depends on the CPU; the book uses pseudo-LRU as an example, not as a rule for every cache. The practical lesson is that set conflicts can explain counterintuitive results in a reused-data benchmark. Check the target machine’s cache geometry and measure the real workload before changing array dimensions because a 512-column case conflicted on another CPU.

The book calls a linked list and a slice of pointers a non-unit stride that is hard to predict; the key idea is that the next address cannot be inferred from a fixed distance between reads. This is a teaching model for stride-based prefetch. Some newer Intel Core processors document a [data-dependent prefetcher](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/data-dependent-prefetcher.html) that can inspect certain memory values to decide whether to fetch a related address. This is processor-specific, limited behavior, not a guarantee that linked lists will be prefetched efficiently. The pointer load still exists. Verify the hardware and measure instead of predicting speed from the data structure alone.

## 12. False sharing is not a data race

The book illustrates this with two goroutines that sum separate `sumA` and `sumB` fields in a `Result` struct. After `WaitGroup.Wait`, the caller reads the result; while the sums are computed, each goroutine writes only its own field. Because they do not write the same variable, the example has no data race. But the fields are adjacent and may occupy one cache line. If the goroutines run on cores with private caches, each core can hold a copy of that line.

Hardware maintains coherence at **cache-line granularity**, not at the level of a Go field. When one core writes a line that another core also holds, ownership and copies must be updated or invalidated; two separate variables can still make the line move between cores. That is **false sharing**: contention in the cache layer between data that does not conflict at the program level. The book introduces coherence with MESI states (Modified, Exclusive, Shared, Invalid), but protocols, cache topology, and transfer costs depend on the architecture. Intel’s manual also emphasizes that the effect varies with topology and microarchitecture.

A mutex profile may not reveal it because there may be no mutex. A CPU profile can show an overall cost but usually does not directly identify cache-line invalidation. Use a workload with competing writes on multiple cores, compare it with per-worker local state followed by aggregation, or use hardware counters appropriate for the CPU and OS. The Go race detector looks for conflicting reads and writes to the same variable in exercised paths; separate fields do not produce a false-sharing report, and the detector does not measure coherence cost.

The book benchmarks padding and reports that the padded version is about 40% faster on the author's machine. Another option is to let each goroutine accumulate a local result and send it through a channel; the book's benchmark was roughly on par with padding in the same environment. These are two approaches the author measured, not percentages that apply to another program. Padding increases memory use and may make other access patterns less local; a channel also has communication and synchronization costs. Choose a design that fits data ownership, then measure the real workload.

Under the book's assumption of a 64-byte line and an 8-byte `int64`, the arithmetic calls for 64 − 8 = 56 bytes of padding between `sumA` and `sumB`. That number fits only that assumption; another cache/coherence-line size needs a different separation, and spacing fields is not a substitute for measurement on the target CPU. Alternatives such as keeping state per worker and combining it later can avoid shared writes; the [goroutine](/en/notes/go/goroutines/) note covers state ownership, while [data races and race conditions](/en/notes/fundamentals/concurrency_race/) explains why “no data race” does not mean “no hardware cost.” Measure first and keep a change only if its benefit is stable on the target environment.

## 13. Instruction-level parallelism is not an invitation to write assembly

Instruction-level parallelism (ILP) is a CPU core's ability to overlap multiple independent instructions. It differs from running multiple goroutines on separate threads or cores: ILP finds independent work inside one instruction stream, while goroutine parallelism divides work at the program level. “Independent” is the key condition: if a later instruction needs the result of an earlier one, the CPU must respect that dependency. The book groups operations into easy-to-follow steps on purpose; its diagrams are not an assembly listing or a precise timing model. A register read can be quick, while a load waiting for memory may take much longer; latency and throughput also vary across CPUs.

The book illustrates three kinds of hazard. A **control or branch hazard** appears when the next instruction depends on a branch outcome. A CPU may predict the branch and execute ahead; if the prediction is wrong, speculative work is discarded. The 10–20 cycle penalty cited by the book is an example for its hardware, not a constant for every CPU. A **data hazard** occurs when an instruction reads a value that another instruction has not produced yet. Forwarding can send a result directly to a waiting instruction and reduce some register write/read waiting, but it does not remove the dependency. A **structural hazard** occurs when multiple instructions need the same hardware resource; Go source generally cannot control that resource directly.

Mistake #93 uses a loop that runs one million times: it increments `s[0]`, then increments `s[1]` if the new `s[0]` is even.

~~~go
const n = 1_000_000

func add(s [2]int64) [2]int64 {
	for i := 0; i < n; i++ {
		s[0]++
		if s[0]%2 == 0 {
			s[1]++
		}
	}
	return s
}
~~~

In this form, each loop iteration must update `s[0]` before checking it; the branch then determines whether to read and update `s[1]`. The book rewrites it using a temporary for the old value:

~~~go
func add2(s [2]int64) [2]int64 {
	for i := 0; i < n; i++ {
		v := s[0]
		s[0] = v + 1
		if v%2 != 0 {
			s[1]++
		}
	}
	return s
}
~~~

The versions preserve the result: the new `s[0]` is even exactly when the old value `v` was odd. The second version reads `s[0]` once; after that read, the CPU can proceed with `s[0] = v + 1` and the check of `v` without waiting for the write before reading `s[0]` again. If the branch allows it, the `s[1]` increment can overlap with the `s[0]` increment. The simplified model has the same number of steps; its longest dependency path is shorter and it offers more opportunity for parallel execution. The book measured the second version as about 20% faster on the author's machine, mainly because of ILP; the result depends on the compiler, architecture, benchmark, and load.

The compiler can analyze expressions and generate different instructions. Adding a temporary, duplicating code, or rewriting a loop does not guarantee a change to the final machine instructions; it can merely make the code harder to understand. When investigating, inspect the assembly for the exact toolchain with `go build -gcflags='all=-S'` and compare controlled benchmarks. Keep a rewrite only if its semantics remain equivalent and the result repeats on the target workload. The [CPU pipeline](/en/notes/operating-system/cpu-pipeline/) note explains the hardware foundation in more depth.

## 14. Escape analysis explains allocations for one build

The Go compiler decides whether a value can stay in a stack frame or must live on the heap based on lifetime, aliasing, size, and use context. This is a compiler implementation decision, not a promise in the Go language specification. Seeing `new`, `&value`, or a function returning a pointer is not enough to conclude that an object definitely uses the heap. Inlining and compiler-version changes can lead to different decisions.

After a heap profile identifies an allocation worth investigating, we can inspect compiler diagnostics for the exact toolchain and build flags:

~~~sh
go build -gcflags='all=-m=2' ./...
~~~

The output helps investigate escape and inlining decisions for that build; it is not a stable API for the program to depend on. Do not force every variable onto the stack, change a public API, or pass values instead of pointers because of a guess that pointers are “slow.” Confirm the allocation, measure before and after on representative load, and keep ownership and correctness clear. The [pointers and value lifetimes](/en/notes/go/pointers/) note explains more.

A benchmark in the book shows why the call path matters. It compares a function returning an integer with one returning a pointer to a local variable; inlining is disabled, and the caller stores the returned pointer in a global variable. The book reports `1.261 ns/op, 0 B/op, 0 allocs/op` and `14.84 ns/op, 8 B/op, 1 alloc/op`, respectively. In the second case, the value must outlive the function and the pointer is retained globally, so the compiler allocates the longer-lived storage on the heap in that setup. The roughly order-of-magnitude slowdown is a measurement on the author's machine/compiler combination, not evidence that pointers are generally slower or that every pointer parameter escapes. `B/op` and `allocs/op` report heap allocations here; they do not count every value stored on a stack. The [GC note](/en/notes/go/garbage_collection/) explains lifetime and escape examples in more detail.

## 15. Reduce allocations only when measurement shows a benefit

Short-lived allocations can still cost allocator work and make the GC handle more objects, even if `inuse_space` is low. Use `alloc_space` or `alloc_objects` to find churn; use live heap to find retention. Once the right hot spot is identified, consider preallocation when size is known, caller-managed buffer APIs, batching work, or reducing temporary structures.

`sync.Pool` can reduce repeated allocation costs for temporary objects, but `Get` may treat the pool as empty and entries may be discarded at any time. It is useful when independent callers can reuse the same kind of object in turn; callers must still be able to create a replacement. It is not a bounded cache or a place to keep connections that must be closed. After `Put`, stop accessing the object because another goroutine may receive it. For buffers, reset the necessary state, return a buffer only after the writer has finished with it, and discard unusually large buffers if retaining them would increase the live heap. The [GC note](/en/notes/go/garbage_collection/) follows the slice header and ownership rules and points out an error in the book's pool example.

## 16. Inlining, the compiler, and PGO depend on the build

Inlining substitutes an eligible function body at a call site so the compiler can optimize more around it. The compiler decides based on version, architecture, build flags, complexity, and context. A function rejected for inlining does not by itself prove that the code is slow; forcing inlining can enlarge the binary or make code harder to maintain.

The book's `sync.Mutex.Lock` example shows how to keep a fast path small: if a compare-and-swap acquires an unlocked mutex, the method returns; if the mutex is already held, the complex waiting logic moves to `lockSlow`. Outlining the uncommon branch can let the compiler inline the common check without placing the full queueing logic at each call site. This does not remove contention or make the waiting path free. The book reports about a 5% improvement for acquiring an unlocked mutex in the author's environment; that is not an expected gain for another application. Current Go source also says the slow path is outlined so the fast path can be inlined, but this is an implementation choice, not an API for application code to imitate mechanically.

Go has supported profile-guided optimization since Go 1.20. The compiler uses a CPU pprof profile from representative work as build information; a profile can help it prioritize frequently used paths. PGO does not fix code blocked on a network or mutex, replace a current profile, or guarantee a fixed speedup. Save the profile with the commit/build context, refresh it when the workload changes, and measure the resulting binary. Compiler details must be checked against the exact Go version; do not treat an inlining threshold in the book as a lasting rule.

## 17. GC can use CPU or increase latency in more than one way

When the CPU profile shows GC workers using significant CPU, or a trace shows GC cycles overlapping slow requests, also inspect allocation rate, live heap, GC cycles, and the memory limit. Continuous allocation increases management work; a large live heap makes the collector follow more reachable objects. A request may also pay GC assist even when reported stop-the-world pauses are short. One heap snapshot is not enough to rule out allocation churn.

The CPU percentages and pause durations cited by the book are estimates from the author's context, not constants that apply to every Go release. Draw conclusions from profiles and traces of the exact build, workload, and resource limits being investigated.

Do not change `GOGC`, `GOMEMLIMIT`, or add a pool just because GC appears near the top of a profile. First identify allocations, retained data, container limits, and p95/p99 under the same load. The [garbage collection](/en/notes/go/garbage_collection/) note covers the cost model, pacing, memory limits, and runtime versions; this note uses those concepts only to choose profiling evidence.

## 18. Production profiling has cost and protection boundaries

Profiles can reveal real workload behavior, but collection consumes resources. A CPU profile adds CPU cost; block/mutex sampling also has overhead. Some profiles interfere with one another, so Go documentation recommends collecting one profile at a time when precision matters. Start with a short duration, measure overhead, choose a suitable instance, and limit collection frequency.

Page 338 of the book describes the CPU profiler sampling through `SIGPROF` every 10 ms and the HTTP CPU endpoint collecting for 30 seconds by default. This reflects the implementation context at the time of publication; a profile is not a complete log of every instruction. Current Go documentation still describes CPU samples at 100 Hz in the runtime source, and `/debug/pprof/profile` still defaults to 30 seconds. The samples represent selected moments. A shorter duration limits overhead, but can leave too few samples to reveal a rare path.

`net/http/pprof` provides handlers under `/debug/pprof/`; if we use a custom mux, we must register handlers ourselves. These endpoints reveal process internals, so put them on a controlled management listener rather than exposing them publicly with user APIs. A bounded trace collection example:

~~~sh
curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=5'
go tool trace trace.out
~~~

This illustrates the method; it was not run. When analyzing production data, record the capture time, instance, binary version, workload, profile type, and duration. When comparing two builds, make sure they had comparable input traffic and configuration.

## 19. A verifiable optimization workflow

1. State the symptom and the goal to protect: p95, throughput, CPU, allocation, or memory.
2. Create a workload that reproduces the symptom; record Go version, build, CPU/memory quota, and dependencies.
3. Save a baseline for the metrics and current result.
4. Choose one profile that answers the closest question: CPU, heap/alloc, block, mutex, or trace.
5. Follow samples to a call path, goroutine, or resource; state what the profile does not measure.
6. Make one small change tied to the evidence; preserve semantics and ownership.
7. Rerun the same workload and compare both the intended result and errors, tail latency, and memory.
8. Revert the change if the result is unstable or merely shifts cost elsewhere; update benchmarks and profiles when the environment or Go version changes.

A good optimization does more than make one number look better. It addresses the symptom, preserves correct behavior, has repeatable benefit, and makes its new costs understood.

## 20. Check your understanding

A slow API has very few CPU samples in its handler. Can we conclude that the handler is not the cause?

**Not yet.** A CPU profile shows where the process used CPU; if the handler waits for a mutex, channel, database, network, or scheduler, it can take time without accumulating CPU. Use a latency metric to pin down the symptom, then a block/mutex profile to find synchronization waits, a runtime trace to inspect goroutine scheduling, and distributed tracing or DB metrics to check dependencies. If CPU is truly low and there are no lock waiters, investigate I/O, quota, and queues instead of optimizing a loop absent from the profile.

## 21. Sources and scope

- *100 Go Mistakes and How to Avoid Them*, Chapter 12, PDF pp.319–376: #91 CPU caches, #92 false sharing, #93 instruction-level parallelism, #94 alignment, #95 stack/heap and escape analysis, #96 allocations, #97 inlining, #98 diagnostics, #99 GC, and #100 container CPU. W100 owns measurement, CPU/cache/false-sharing reasoning, diagnostics, allocation, and compiler/profile connections. Alignment continues in [structs and data layout](/en/notes/go/structs/); GC mechanics in [garbage collection](/en/notes/go/garbage_collection/); container quota and GOMAXPROCS in [Go runtime in containers](/en/notes/go/runtime-limits-in-containers/). Benchmarks, cache sizes, and hardware conclusions in the book are specific to the author’s environment.
- [Go diagnostics](https://go.dev/doc/diagnostics) — available profiles, tool selection, and interactions between some collection modes.
- [runtime/pprof](https://pkg.go.dev/runtime/pprof@go1.27.4), [net/http/pprof](https://pkg.go.dev/net/http/pprof@go1.27.4) — `heap` versus `allocs`, goroutine/threadcreate/block/mutex profiles, collection parameters, and handlers.
- [runtime/trace](https://pkg.go.dev/runtime/trace@go1.27.4) — execution traces, task/region semantics, and the Go 1.25 FlightRecorder.
- [Go release notes 1.27](https://go.dev/doc/go1.27) and [Goroutine Leak Profiles](https://go.dev/blog/goroutine-leak-profiles) — the `goroutineleak` profile, its reachability basis, and the leaks it cannot detect.
- [runtime.SetBlockProfileRate and SetMutexProfileFraction](https://pkg.go.dev/runtime@go1.27.4#SetBlockProfileRate) — current blocking and mutex sampling behavior.
- [pprof: Comparing profiles](https://github.com/google/pprof/blob/main/doc/README.md#comparing-profiles) — `-diff_base` and `-base` profile comparisons.
- [Go GC guide](https://go.dev/doc/gc-guide) — GC cost model, allocation profiles, and escape-analysis diagnostics.
- [Profile-guided optimization](https://go.dev/doc/pgo) — CPU pprof as input to PGO.
- [Compiler optimization diagnostics](https://go.dev/src/cmd/compile/README) — inspect escape-analysis and inlining decisions for a toolchain.
- [Go `sync.Mutex` implementation](https://github.com/golang/go/blob/go1.27.4/src/internal/sync/mutex.go) — the CAS fast path and the outlined slow path that allows the fast path to be inlined; implementation can change by release.
- [Go CPU profiler implementation](https://go.dev/src/runtime/cpuprof.go) and [`net/http/pprof`](https://pkg.go.dev/net/http/pprof@go1.27.4) — current 100 Hz runtime sampling context and the HTTP CPU profile's default 30-second duration.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 1](https://cdrdv2-public.intel.com/821612/248966-Optimization-Reference-Manual-V1-050.pdf) — examples of hardware prefetch and its regularity/stride requirements on Intel architectures; do not treat it as a rule for every CPU.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 2](https://cdrdv2-public.intel.com/821614/356477-Optimization-Reference-Manual-V2-050.pdf) — Intel examples for latency, throughput, and dependency optimization; used to qualify that instruction overlap and hazard costs depend on microarchitecture.
- [Intel Data Dependent Prefetcher](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/data-dependent-prefetcher.html) — some Intel Core processors support data-dependent prefetching; this is model-specific, not a guarantee for every pointer chain.
- [Go Data Race Detector](https://go.dev/doc/articles/race_detector) and [Go Memory Model](https://go.dev/ref/mem) — the same-variable memory-conflict scope of data races and the detector’s execution-path limits.
- Notes on [benchmarking](/en/notes/go/benchmarking-and-measuring-real-work/), [goroutines](/en/notes/go/goroutines/), [pointers](/en/notes/go/pointers/), [structs](/en/notes/go/structs/), and [GC](/en/notes/go/garbage_collection/) retain the specialized mechanisms so this note can focus on reasoning from measurements.

The cache, padding, and ILP speedup percentages cited here are results reported for the book author's machine and workloads; they were not reproduced for this note and are not expected gains for another reader. Other numeric examples explain a model, not a benchmark. The commands show how to collect profiles or compiler output; they were not run. A profile describes the workload and binary that produced it, so keep conclusions within that scope.
