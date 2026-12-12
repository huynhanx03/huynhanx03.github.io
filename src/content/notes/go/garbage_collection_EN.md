---
title: "Garbage collection: reachability, pacing, and performance"
category: "Go"
tags: ["golang", "garbage-collection", "runtime"]
description: "GC reclaims memory that is no longer reachable by the program. Reachability, allocation rate, and live heap explain memory growth, collector CPU use, and why short pauses alone do not guarantee fast requests."
updated: 2026-11-27
translationKey: "go/garbage_collection"
---

A service finishes processing a large packet but retains only its six-byte header. Memory remains high. Is the garbage collector late, or is the program still retaining the packet? Before changing GC settings, trace which objects remain reachable.

Go's standard runtime manages heap memory automatically. It can reclaim objects the program can no longer reach; it cannot infer which cache entries are no longer useful to the business. This lesson builds that distinction into a model for collection cost and latency. It assumes pointers, slices, and basic goroutines. GC algorithms and tuning knobs here describe the standard Go runtime, not requirements imposed on every Go implementation by the language specification.

## Follow the reference that keeps an object alive

```go
func retainedHeader() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    return packet[:6]
}

func copiedHeader() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    header := make([]byte, 6)
    copy(header, packet[:6])
    return header
}
```

These independent function declarations need no imports. In `retainedHeader`, the returned slice refers into the same 8 MiB array. Its visible length is six, but the backing array remains reachable through it. The collector cannot free that array while the reference must remain usable.

In `copiedHeader`, the result refers to a separate array. Once the function returns, that result no longer keeps the large packet alive. Other references, if any, would still matter. This is an ownership/lifetime decision: copying can be worth the cost for thousands of long-lived headers, while immediate consumption may not justify it.

| Returned value | Visible data | Backing object retained by the result |
| --- | --- | --- |
| `packet[:6]` | Six bytes | The 8 MiB array |
| A copied header | Six bytes | A separate six-byte array |

`packet[:6:6]` restricts capacity but does not detach the array. Nor does copying guarantee an immediate RSS drop or an allocator cost of exactly six bytes. Compiler decisions, allocation granularity, collection, and page release all affect measured memory. [Slices](/en/notes/go/slices/) develops the sharing rules behind this example.

The same reasoning applies to a cache map retaining stale entries or a goroutine waiting forever with references on its stack. “No longer useful” is application knowledge; **unreachable** means no live program reference path can access the object. GC reduces manual heap errors such as double frees and dangling pointers in ordinary Go code, but does not cancel goroutines or replace the owner's file/socket cleanup.

## From roots to the live heap

A tracing collector starts from **roots**: references in goroutine stacks, globals, and relevant runtime storage. It follows pointers transitively to discover live heap objects.

```text
roots → A → B
         ↘ C

unreachable: D → E

white: not yet discovered
grey:  discovered, references need scanning
black: references scanned
```

A, B, and C must remain because roots can reach them. D and E do not become live merely by pointing at each other; no root reaches that cycle. Marking discovers reachable objects. Sweeping makes unmarked storage available for later allocations.

The three-color description is a reasoning model, not a requirement that every object literally stores a color field. A grey object's references still need processing; after they are processed, it is black. A white object at the start is not already proven garbage—it may be discovered later.

The amount retained after tracing is the **live heap**. The **allocation rate** is how much new heap memory the application creates per unit time. Two services retaining the same live heap can have different GC CPU costs if one repeatedly creates and discards far more temporary objects. Lifetime and turnover both matter.

## Stack, heap, and escape analysis

Each goroutine has a stack containing the frames of its active calls. The stack can grow as calls nest more deeply; the runtime manages it with the goroutine. The heap holds objects whose lifetime cannot be confined to the current frame, or which must be shared in a way the compiler cannot safely keep on the stack. The GC also scans pointers on stacks, because a local variable can keep a live heap object reachable.

The current runtime implementation documentation describes a goroutine stack as starting small, for example at 2 KiB, and growing or shrinking as needed. That number helps explain how the runtime saves memory across many goroutines; it is not a fixed size guaranteed by the Go language. A stack may move as it grows, and the runtime updates Go references accordingly.

Consider two situations:

```go
func returnedPointer() *int {
	n := 42
	return &n
}

func readDuringCall(p *int) int {
	return *p
}

func callerOwnsValue() int {
	n := 42
	return readDuringCall(&n)
}
```

`returnedPointer` returns the address of `n`; the value must remain valid after the function's frame ends. The compiler may place `n` on the heap to satisfy that lifetime. In `callerOwnsValue`, the called function only reads the pointer and returns; nothing requires `n` to survive after its caller ends. Passing a pointer down to another function therefore does not automatically force the value onto the heap. If the callee stores the pointer globally, returns it, or sends it to a longer-lived goroutine, the conclusion can change.

When a function returns, its frame is no longer an active call; the runtime may reuse that stack storage for a later call. A program must not depend on the old bytes remaining intact or being cleared. If a value must remain valid across a call boundary, the compiler has to choose storage that satisfies that lifetime; the phrase “local variable” alone does not mean its storage is destroyed as soon as its name leaves scope.

This is **escape analysis**: the compiler analyzes observable paths and lifetimes, then chooses suitable storage. Go does not promise that a particular variable always lives on the stack or heap; source shape, inlining, size, and compiler version can change the decision. Use `go build -gcflags=-m=2 ./...` to inspect why a particular build made its decisions. That is compiler diagnostics, not a contract on which code should depend. Measure allocation and latency on a representative workload before changing design; a pointer is not inherently slower than a value.

Some situations can require a value to outlive its frame: its address is stored globally, a pointer passes through a channel to code that may retain it, or a struct containing a pointer is sent in a similar way. A local object that is too large or whose size is not known at compile time may also be unsuitable for the stack. A slice may need a new backing array when `append` exceeds capacity; the compiler must consider that storage's lifetime and uses. These are cases to investigate, not mechanical rules for every line of code. A global variable has its own storage; what can make a local value escape is a reference path from the global to that value.

A goroutine stack is also not a fixed, large array preallocated for every goroutine. The runtime can grow and move a stack while updating Go references. This is separate from heap objects: the current runtime's heap collector does not move objects, while stacks have their own growth rules.

## How marking can overlap application writes

Application code, often called the mutator in GC discussions, continues running during much of collection. It may change a pointer after the collector has scanned the containing object. Without coordination, the collector could miss a newly reachable object.

A write barrier coordinates reference updates with marking so those changes do not break the collector's tracing invariants. This is why “GC runs in the background” does not mean the application pays no ongoing cost. Conversely, not every integer assignment has the same barrier requirement: the work depends on reference updates and collector state.

The standard runtime uses concurrent tracing/mark–sweep. Most work overlaps application execution, but global transitions such as mark preparation and mark termination include stop-the-world intervals. Sweeping can overlap allocation and application work; the entire heap is not simply swept while the application is paused.

The runtime discussed here is non-generational: it does not divide the heap by age and collect only a young generation. Its heap collector is non-moving/non-compacting. Goroutine stacks can still move when resized, so this does not establish universally stable addresses or permission to keep Go pointers arbitrarily in C. Those are separate runtime and cgo rules.

## A collection target trades memory against repeated work

If the live heap stays near 20 MiB, allowing another 20 MiB of allocations between cycles may mean fewer collections than allowing only 5 MiB. `GOGC` controls this growth allowance. Its normal default is 100.

An approximate target model since Go 1.18 includes GC roots:

```text
heap target = live heap + (live heap + GC roots) × GOGC / 100

live heap = 20 MiB, roots = 5 MiB, GOGC = 100
heap target ≈ 20 + (20 + 5) × 1 = 45 MiB
```

The formula is a model before other constraints, not a promise that a measurement will hit exactly 45 MiB. The pacer starts marking before the target so the collector has time to finish. It does not wait until the target is reached and then begin considering GC.

The book's simple example starts with a 128 MiB heap: at `GOGC=100`, it illustrates the next cycle near 256 MiB. The same page says the runtime can also request a cycle after two minutes without one; that is a runtime time-based trigger, not a timer for applications to use in place of a scheduler. Read both numbers alongside the root-inclusive formula and version details above.

Higher GOGC generally trades more memory for fewer cycles; lower values generally trade more GC CPU for a smaller heap. The useful choice depends on the live set and allocation rate. A large reachable cache will not disappear merely because GOGC is lowered.

### The same user count does not imply the same GC rhythm

In the book's example, a service that gradually grows to one million users with `GOGC=100` has a relatively steady collection rhythm. When the user count grows rapidly in less than an hour, GC runs more frequently for a while and latency rises; a jump from near zero to one million in seconds may overload the service. The lesson is not that “one million users make GC slow,” but that **allocation rate and live-heap growth depend on the shape of the workload**.

The book's two graphs put the same average-heap peak of about **1 GB** beside an illustrative GC threshold near **2 GB**: gradual growth keeps collection frequency moderate, while reaching the same peak within about an hour creates a short spike in GC frequency. This is a workload model, not a forecast for any service with one million connections. The figure's “GOGC=100 doubles the heap” wording is also a simplification; the runtime formula shown above includes GC roots and pacing.

Concurrent marking lets the collector work alongside the application, but does not remove its cost: allocating goroutines may assist, GC workers need CPU, and a rapidly growing heap can bring cycles closer together. Raising `GOGC` may reduce collection frequency by accepting a larger heap; it does not create free CPU or memory, and does not replace measuring allocation rate, live heap, and latency during the actual burst.

### A soft memory limit adds another constraint

`GOMEMLIMIT` and `debug.SetMemoryLimit`, introduced in Go 1.19, set a soft limit on memory managed by the runtime. They are not hard limits on total process RSS and do not account for every allocation made by C or the OS.

If the live data itself approaches the limit, the collector cannot reclaim it. It may collect frequently with little benefit, and runtime memory can still exceed the limit. Leave room for the application's actual live set and memory outside runtime accounting. Treat the setting as a resource policy informed by measurements, not a cure for retention.

The limit is defined approximately as `runtime.MemStats.Sys - runtime.MemStats.HeapReleased`, not as the total RSS seen by a container. For example, memory managed by C or a `mmap` region outside the runtime is not included. If `GOMEMLIMIT` is set to the container's entire memory limit, those excluded sources can still push the process over the container limit.

### Why not keep a fake buffer to raise the GC threshold?

The book presents an older trick: keep a large slice in a global variable so the live heap always has a high baseline, letting GOGC allow more new allocations before the next cycle. The idea uses the heap-target formula, but it turns fake memory into data the program deliberately keeps alive:

```go
var artificialLiveSet = make([]byte, 1_000_000_000)
```

A byte array contains no pointers, so it does not create a billion bytes of pointer-scanning work; it still occupies runtime-managed heap and increases live memory. How many pages become resident depends on the allocator, which pages are touched, and the operating system; do not assume the region is free just because every byte was not read. It also consumes the GOMEMLIMIT budget and can push the process close to its container limit. If the real live heap is already near the limit, the memory limit may make GC run frequently and slow progress.

Address the actual goal directly: measure allocation rate and live heap, then consider GOGC and GOMEMLIMIT under the same workload. Do not add a fake object to improve the heap-target number. The runtime limit is soft; under impossible pressure, the runtime may exceed it rather than collect forever without making progress.

The book uses a **1 GB** global buffer to raise the live-heap baseline. With `GOGC=100`, the simplified model puts the next heap threshold near **2 GB**, so a load increase may proceed longer before another cycle is needed. This is illustrative arithmetic: roots, allocations during marking, the pacer, and `GOMEMLIMIT` change the actual timing. On Linux, reserving an address range does not necessarily make every page resident immediately; pages generally enter resident memory when touched. The range still belongs to runtime-managed memory, can become resident as it is used, and consumes container headroom. Do not treat this trick as a general deployment recommendation.

## Why short pauses can coexist with slow requests

Background workers perform marking, but allocating goroutines can accumulate **assist debt**. They then help mark so heap growth does not outrun collection progress. Assists are part of pacing, not only an emergency brake when memory is nearly exhausted.

A request that allocates heavily may spend time assisting even if reported stop-the-world pauses are short. GC workers also compete for CPU and memory bandwidth. Request latency therefore depends on assists, CPU availability, contention, and allocation behavior as well as pause duration.

The book gives figures such as GC using about 25% of available CPU or 20–30% of CPU in some data-intensive workloads, along with millisecond-scale pauses. These are estimates from the book's context and time, not fixed Go percentages. The public Go GC guide states that its model describes the collector as of Go 1.19; when diagnosing a newer version, check release notes and measure the actual binary, workload, and resource limits.

A useful broad phase sequence is: complete required sweeping → prepare marking → concurrent marking → mark termination → subsequent sweeping. Phase coordination matters, but application tuning should begin with measured cost rather than memorizing phase names.

## Reusable heap memory and operating-system memory differ

Sweep makes unused storage reusable by Go. The **scavenger** releases suitable unused pages to the OS, using platform-specific mechanisms such as `madvise`. Memory that is free for reuse inside Go need not immediately cease to be resident.

The book mentions `runtime/debug.FreeOSMemory` as a way to force memory back when waiting for background scavenging is not fast enough. The current API runs a GC and then attempts to return as much memory as possible to the OS; the runtime already releases memory gradually in the background. This is an explicit diagnostic/control operation, not a requirement for GC to work, and should not be added to every request just to lower RSS.

Distinguish live/allocated heap, memory reserved or managed by the runtime, and RSS—the process's resident physical pages. A falling live heap with steady RSS is not itself a contradiction or evidence that GC failed. The runtime may retain reusable pages, and the OS has its own accounting and reclamation behavior.

## Green Tea changes marking work, not reachability

Green Tea appeared as an experiment in Go 1.25 and became the default in Go 1.26. It improves locality and distribution of marking/scanning work for small objects. Grouping work by spans lets the collector process nearby objects instead of repeatedly jumping between unrelated memory locations. Vector instructions can help on supported platforms.

A runtime page in the relevant implementation is commonly 8 KiB, but a span may contain multiple pages. A span is not universally an 8 KB object. These implementation changes remain within tracing collection; they do not introduce a new generational heap or change whether the header example retains its array.

The Go 1.26 release notes report a 10–40% reduction in **GC overhead** on GC-heavy programs. That is not a promise of a 10–40% improvement in total service time. If GC is a small portion of the total cost, even a substantial collector improvement may have a much smaller end-to-end effect. These are named version milestones, not a claim that 1.26 is the latest release.

### A version-sensitive GC detail

Go 1.27.4 is the latest stable release as of the review on 2026-11-27. In the Go 1.27 runtime, alongside the heap-target trigger there is also a time-based trigger: when GC is enabled and no cycle has run for about two minutes, the runtime may request one. The book mentions this interval too; the Go 1.27.4 runtime source confirms it, but it remains an implementation detail rather than an API for scheduling cache cleanup or periodic application work. Inspect the source for the exact version if this behavior matters to a diagnosis.

## Compare collectors with the same question and workload

| Question | Standard Go runtime discussed here | JVM |
| --- | --- | --- |
| Is the heap generational? | No | Depends on collector and version |
| Are heap objects moved/compacted? | Not by this heap GC | Many collectors relocate or compact |
| What controls policy? | GOGC, memory limit, workload | Collector choice, heap, and latency/throughput goals |
| What latency should be measured? | Whole request, including assists and CPU | Whole request as well as collector pauses |

Do not combine every Java collector into one design. JVM relocation updates managed references; it does not simply invalidate application references. A useful comparison names the collector/version and tests the same workload and resource limits. The table provides questions to investigate, not a universal ranking between languages.

## Pinner and Pool solve different problems

`runtime.Pinner`, added in Go 1.21, supports cgo situations that require Go memory to remain pinned under the cgo pointer rules. Pinning an object does not recursively pin every object it references. The owner must manage the duration and call `Unpin` after C no longer retains those pointers. A non-moving heap collector does not remove cgo pointer-retention restrictions. Pinner is not a fix for retained caches or an ordinary allocation optimization.

`sync.Pool` instead lets code reuse temporary objects. Entries may disappear at any time, so callers must be able to create a replacement. It is not a durable cache or a holder for connections requiring Close. Once an object has been put back, do not keep using it: another caller may obtain it.

Reset relevant state before reuse, and define policies for sensitive or oversized buffers. Reusing one unusually large buffer can retain more memory than the allocation savings justify. Measure allocation rate and CPU before and after introducing a pool; fewer allocations alone does not prove a better service.

When a pool stores `[]byte`, track both the **backing storage** and the **slice header**. `buffer = buffer[:0]` resets the length so new output starts at the beginning, but it does not erase old bytes in the backing array. If a helper uses `append`, it must return the updated slice header and the caller must retain it, for example `buffer = buildResponse(buffer)`. A slice is passed by value; appending can change the pointer, length, and capacity in the helper's local header without updating the caller's header.

The pool example on page 334 calls a helper after reslicing the buffer to length zero, but does not capture a slice returned by that helper. If the helper builds a response with `append`, the later `Write` still receives a zero-length slice; moreover, `defer pool.Put(buffer)` records the header when the defer is registered. Read the figure as an illustration of reuse, not as code to copy unchanged: keep the updated header, finish the write, and only then return that buffer to the pool. The `io.Writer.Write` contract says an implementation must not retain the slice after returning, so reuse may begin after that boundary. If a buffer can grow beyond the expected limit, discard oversized buffers instead of retaining them in the pool.

## Reduce allocations while keeping ownership clear

One way to reduce allocations is to let the caller create and reuse a buffer, while a function that receives it borrows it only during the call. `io.Reader.Read(p []byte)` is a standard example: the caller supplies the memory, the reader writes into it, and an implementation must not retain `p` after returning.

Suppose the caller reuses one 32 KiB buffer for multiple reads. If one read returns `n = 6`, the new data is in `buf[:6]`; the rest may still contain old bytes. The caller must process data it needs before the next read, because the next call overwrites the buffer. If `buf[:6]` must go to a longer-lived goroutine or into a cache, copy it to storage with its own lifetime. A shared-buffer API saves allocations by making borrowing and reuse time explicit.

Another optimization depends on the compiler: looking up a string-keyed map with a byte slice:

```go
value := counts[string(keyBytes)]
```

The Go compiler may avoid making a temporary string copy for this lookup form; the compiler-optimization documentation lists this as a compiler optimization, not a language guarantee. Do not generalize it to every `[]byte` to `string` conversion: if the string must be retained or returned as independent data, ownership and copying still matter. The [Maps](/en/notes/go/maps/) note explains why the lookup expression's form matters; check the exact toolchain and profile before relying on an allocation difference.

## Turn a memory symptom into a measured hypothesis

Start with heap and allocation profiles, allocation rate, live heap, GC CPU, and p95/p99 request latency. The two header functions suggest different hypotheses: the first may retain storage for too long; repeated independent copies may instead create too much turnover. Choose the evidence that distinguishes them.

Look for unnecessary allocations in hot paths, slices retaining large arrays, caches without eviction, and goroutines that do not finish. Preallocate when a useful size is known and consider less pointer-heavy representations when they preserve semantics. Escape analysis explains placement decisions; forcing all values onto stacks is not the goal, and pointers on stacks still need scanning.

```sh
GODEBUG=gctrace=1 ./app
GODEBUG=gctrace=1 go test -bench=.
go tool pprof ./app heap.pprof
```

These are diagnostic command examples, not commands run for this lesson. `gctrace` exposes collection cycles; pprof reads an already-collected profile. Do not force `runtime.GC` on every request or add a pool before identifying the cost. Change one factor at a time and compare a representative workload with the same Go version and CPU/memory limits.

## Predict before reading the answers

1. A cache entry is never read again but still exists in a global map. Can GC reclaim its object? Does a cycle of otherwise unreachable objects stay live?
2. A six-byte slice has capacity six after a full slice expression. Has it released its original large array?
3. Why can heap live fall without an immediate RSS drop? Why can p99 rise while STW remains low?

**Answers:**

1. The map keeps the entry reachable, so the object remains live. A cycle with no root path is unreachable and can be collected by tracing; mutual references alone do not keep it live.
2. No. Capacity limits extension, not the backing array's identity. Copying to independent storage removes that retention path.
3. Sweep makes memory reusable; scavenging and OS behavior govern page release and residency. Allocation assists and GC CPU/bandwidth use can affect requests outside STW pauses. Measure those costs separately.

## References

- *100 Go Mistakes and How to Avoid Them*, Chapter 12, #99, PDF pp.367–371 — the two workload shapes, GC frequency, and 1 GB baseline-buffer example; figures and implementation details are retained as version-scoped illustrations.
- [Go GC guide](https://go.dev/doc/gc-guide) — the cost/pacing model, root-inclusive GOGC accounting since Go 1.18, memory limits added in Go 1.19, and escape-analysis diagnostics; use release notes for later runtime changes.
- [Green Tea GC](https://go.dev/blog/greenteagc) and [Go 1.26 runtime changes](https://go.dev/doc/go1.26#runtime) — versioned locality changes and the scope of performance figures.
- [runtime/debug.SetMemoryLimit](https://pkg.go.dev/runtime/debug@go1.27.4#SetMemoryLimit) — the precise memory accounting expression and soft-limit warning; [runtime/debug.FreeOSMemory](https://pkg.go.dev/runtime/debug@go1.27.4#FreeOSMemory) — the GC-and-release behavior.
- [io.Reader](https://pkg.go.dev/io@go1.27.4#Reader) and [io.Writer](https://pkg.go.dev/io@go1.27.4#Writer) — caller-provided buffer ownership, returned byte count, and the rule that implementations must not retain the slice.
- [Compiler and runtime optimizations](https://go.dev/wiki/CompilerOptimizations) — a concrete conversion optimization and the statement that compiler optimizations are not language guarantees.
- [Go 1.27 release notes](https://go.dev/doc/go1.27), [Go release history](https://go.dev/doc/devel/release), [Go 1.27.4 runtime source](https://github.com/golang/go/blob/go1.27.4/src/runtime/proc.go), [runtime.Pinner](https://pkg.go.dev/runtime@go1.27.4#Pinner), [cgo pointer rules](https://pkg.go.dev/cmd/cgo#hdr-Passing_pointers), and [sync.Pool](https://pkg.go.dev/sync@go1.27.4#Pool) — release context, runtime details, and API/ownership contracts.
- [Runtime implementation notes on stacks](https://github.com/golang/go/blob/go1.27.4/src/runtime/HACKING) and [runtime stack implementation](https://github.com/golang/go/blob/go1.27.4/src/runtime/stack.go) — current implementation details about small, growable goroutine stacks and stack copying; not language-level size guarantees.
