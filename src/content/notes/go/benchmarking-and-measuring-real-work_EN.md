---
title: "Benchmark the Work You Mean to Measure"
category: "Go"
tags: ["golang", "benchmark", "testing", "performance", "profiling"]
description: "Define the workload and measurement boundary, interpret allocations and noise, and check whether a benchmark represents the work you intend to improve."
updated: 2026-11-27
translationKey: "go/benchmarking-and-measuring-real-work"
---

An endpoint receives JSON and validates an amount. We want to know whether it should decode from an already-read byte slice or from a reader. A single run can change its apparent winner because of benchmark order, CPU frequency changes, data that is still warm in cache, or a compiler removing work whose result is never observed.

A benchmark answers the question encoded by its workload. Before trusting a nanosecond figure, we need to state which data it uses, what falls inside the timed region, which conditions are held constant, and which environment the number represents. This article builds a small benchmark for decoding the same in-memory payload; it does not measure a request over the network.

For how tests protect behavior at different layers, read [Behavior testing: choosing the right layer and evidence](/en/notes/go/testing-behavior-boundaries-and-top-down/). This article focuses on a different question: how to measure so the result means something.

## 1. Write the question before the benchmark

We want to compare two decoding paths for the same payload: pass a byte slice directly to the decoder, or create an in-memory reader and read the payload from it. Both paths must create the same request and apply the same amount rule. That leaves the way input reaches the decoder as the main difference.

| Work | Inside the measurement? | Why |
| --- | --- | --- |
| Create the fixed JSON payload | No | This is data available before a request is processed. |
| Create a reader for each read | Yes, in the reader case | If the application creates a reader per request, that cost belongs to the path being measured. |
| Decode JSON and validate the amount | Yes | This is the work we want to compare. |
| Open a socket, perform DNS or TLS, or wait for a server | No | The example performs no network I/O and cannot describe real request latency. |

The question is now specific: for a fixed payload already in memory, do these decoder APIs differ in time or allocations? If the goal is to measure a whole request, we need a different workload instead of overinterpreting this benchmark.

## 2. Set the boundary between setup and work

The payload is created once before the loop. Each iteration creates a request, decodes the payload, and calls the same business validation function. In the reader case, a new reader is also created inside the loop, so its creation cost is included. If we move that line outside, the reader will be consumed after the first iteration; later iterations will no longer perform the same work.

The comparison is fair only when conditions we are not trying to compare remain the same: input contents and size, request type, the option that rejects unknown fields, business rule, compiler, Go version, and machine. If one path skips error checks or uses different input, the measurement no longer isolates the decoder choice.

A benchmark does not replace correctness tests. It exercises the successful path with valid input; separate behavior tests still need to prove how the decoder and use case handle malformed input, amount boundaries, and invalid fields under their contract.

## 3. Measure two ways to read the same payload

The example uses `encoding/json/v2`, which was added to the standard library in Go 1.27. This code therefore requires Go 1.27 or later; see the [Go 1.27 Release Notes](https://go.dev/doc/go1.27) and [encoding/json/v2 documentation](https://pkg.go.dev/encoding/json/v2@go1.27.4). ValidateChargeAmount represents the application's use-case function; replace the illustrative import path with the actual module path.

~~~go
package billing_test

import (
	"bytes"
	json "encoding/json/v2"
	"testing"

	billing "example.com/your-module/billing" // Replace with the application's module path.
)

type ChargeRequest struct {
	AmountCents int64 `json:"amount_cents"`
}

func BenchmarkDecodeChargePayload(b *testing.B) {
	// The same payload is reused. Building it is outside the measurement.
	body := []byte(`{"amount_cents":7250}`)

	b.Run("decoder=bytes", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			var request ChargeRequest
			if err := json.Unmarshal(body, &request, json.RejectUnknownMembers(true)); err != nil {
				b.Fatal(err)
			}
			if err := billing.ValidateChargeAmount(request.AmountCents); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("decoder=reader", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			var request ChargeRequest
			reader := bytes.NewReader(body)
			if err := json.UnmarshalRead(reader, &request, json.RejectUnknownMembers(true)); err != nil {
				b.Fatal(err)
			}
			if err := billing.ValidateChargeAmount(request.AmountCents); err != nil {
				b.Fatal(err)
			}
		}
	})
}
~~~

Both paths read the same bytes and apply the same decoder option. The second path creates a bytes.Reader each time because we want to include the wrapper's cost in that measurement. This reader still reads from memory. It does not simulate a socket, network latency, or server behavior.

B.Loop has been available since Go 1.24. Its first call starts the timer after setup; when the loop ends, it stops the timer before cleanup. With the exact syntax `for b.Loop() { ... }`, function calls, arguments, results, and variables assigned in the loop body are kept alive, so this example does not need a sink just to prevent the compiler from removing the whole loop's work. That liveness rule applies only to statements inside a loop written with that exact syntax. The code uses B.Loop and does not add a second b.N-controlled loop.

## 4. Put setup on the right side of the timer

In the current pattern, one-time setup goes before B.Loop. Work inside B.Loop is counted, while setup and cleanup outside the loop are excluded from the measured time under B.Loop's contract. Place data on the correct side of the boundary for the question: if an application creates a payload once at startup, keep that outside; if it builds a payload for each request and we want to include that step, put it in the workload.

Many examples in the book use `b.N`. Go adjusts `b.N` so the benchmark approaches its target duration; the default `-benchtime` is one second, and it can be changed to `-benchtime=2s` or a fixed iteration count such as `-benchtime=100x`. Thus `b.N` is chosen by the harness, not a value we need to guess. After one-time setup, `ResetTimer` resets elapsed time and memory-allocation counters; it also clears any user-reported metrics. `ResetTimer` does not start or stop the timer.

If data must be prepared for every iteration but that preparation should be excluded from the timed work, use `StopTimer` and `StartTimer` around only the setup. A stopped timer does not stop the loop: setup still runs on every iteration, and the benchmark's wall-clock duration can greatly exceed `-benchtime` if setup takes longer than the operation being measured. Exclude setup only when production also excludes it from each operation being compared.

Do not move a step outside the timer just to get a prettier number if that step is part of the work a user waits for. Conversely, do not count server startup or one-time corpus construction in every operation if production does not do that. The timer boundary is a decision about what the measurement means, not a trick for lowering the result.

## 5. Read both time and allocations

Run the benchmark with repeated samples and allocation reporting:

~~~sh
go test -run='^$' -bench='^BenchmarkDecodeChargePayload$' -benchmem -benchtime=2s -count=10 ./internal/billing > decode.txt
~~~

The package path at the end is illustrative. The command runs the benchmark, reports allocation data, sets a two-second target duration, and repeats it ten times. B.Loop chooses a suitable iteration count; each individual benchmark iteration does not last two seconds.

Common columns answer different questions:

- **ns/op**: average time for one benchmark operation under this workload.
- **B/op**: bytes allocated per operation on average.
- **allocs/op**: allocations per operation on average.

If time decreases while allocations increase, the new design may be trading CPU time for allocator and garbage-collector pressure. If the goal is latency, inspect latency distributions at the application level; a microbenchmark's ns/op is not a request's p95 or p99. To compare two code revisions, save each revision's output under the same conditions and use benchstat to inspect medians, variation, and the size of the difference.

## 6. One run is not enough to conclude

Small benchmarks are sensitive to their environment. Background load, CPU scheduling, frequency scaling, temperature, power settings, runtime, and run order can all shift a few nanoseconds. The book illustrates this with two atomic-store benchmarks: reversing their run order also reversed the apparent winner; after ten samples and benchstat, both were around 5.10 ns with roughly one percent variation on the author's machine. That figure describes the machine and measurement in that example; it does not rank atomic stores on every machine.

When comparing, use the same machine, Go version, build flags, and data; leave the machine idle and record relevant conditions. The book also cites perflock as one way to limit a benchmark to a share of CPU—for example, 70%—leaving capacity for the operating system and other processes. That limit does not remove effects from temperature, clock frequency, caches, or scheduling; record it as part of the measurement environment.

With two paths in one executable as in this example, reverse the sub-benchmark order and check whether the conclusion changes. For before-and-after comparisons, interleave runs of both versions instead of running all of the old version first and then all of the new version; this spreads environmental drift more evenly. Run multiple samples instead of rerunning until you get the result you want. If the results overlap heavily, or the difference is smaller than ordinary variation, the data is not enough to choose a design from one average.

benchstat summarizes repeated runs and compares result sets. Statistical significance does not mean a production improvement is useful: a very small difference can be repeatable without changing user latency or machine cost. Consider the effect size, real workload, and maintenance cost of the change.

## 7. The compiler and cache are part of the story

A compiler can remove work whose result the benchmark does not observe. The book calls a bit-counting function and discards its result; the compiler can inline the function and reduce the loop to almost nothing. On the author's machine, the flawed benchmark reported about 0.2858 ns/op, while the version that retained the result reported 1.993 ns/op. These figures show that the first version did not measure the intended calculation; they are not speed targets for another machine. In the book's `b.N` pattern, each result is assigned to a local variable and the last result is written to a global variable after the loop; writing to the global on every iteration would add its own cost to the measurement. Since Go 1.24, `B.Loop` prevents the compiler from removing the entire benchmark body when written in the exact form `for b.Loop() { ... }`: function calls, arguments, returned values, and variables assigned inside the loop body are kept alive. This is a specific guarantee about the loop, not a promise that every instruction runs unchanged or that the benchmark represents production. It also does not prove that a function is correct.

Data layout and access patterns also change cache behavior. In the book's example, processing the first eight columns of a 1,000-row matrix with 512 columns versus 513 columns produced different results when the same matrix was reused; when a new matrix was created for every call, the difference nearly disappeared. On the author's machine, the 513-column version was about 50% faster in the reuse case. This is a result for that workload. A changed stride can alter memory access patterns and cache behavior; it does not prove that a 513-column array is generally faster than a 512-column array.

This is called an observer effect because the way we prepare and observe the work changes what the benchmark measures. If production reuses data, represent reuse in the benchmark. If production creates new data, create it inside the relevant boundary. Do not mix the two models and treat one figure as an inherent property of the function.

## 8. Benchmarks find a measurement point; profiles find where time goes

A benchmark isolates a workload for comparison. It is useful once we have a concrete hypothesis, such as whether creating a reader increases allocations. It cannot tell us by itself whether a real system spends time in the parser, waiting on a database, traversing the network, or contending on a lock.

When an application is slow in its real environment, first collect a profile that matches the question: a CPU profile points to CPU consumption; heap and allocation profiles help trace memory; an execution trace helps show goroutines and scheduling. After a profile identifies an area of interest, write a small benchmark that models that work, change one condition, and measure again. Before-and-after benchmarks need the same compiler flags and environment; do not treat numbers gathered with the race detector as production performance, because instrumentation changes execution cost.

## 9. Check your understanding: does this benchmark measure real I/O?

**No.** Both the byte slice and bytes.Reader get data already in memory. There is no socket, DNS, TLS, server wait, or external resource contention. The benchmark compares only decoding and validating one payload inside the process.

Change one condition: replace the fixed payload with a prepared corpus of small and large JSON documents with different lengths. Keep the other parts the same and measure each size group. We may discover which decoder is more sensitive to larger inputs or whether allocations grow with payload size, but we still will not know whether a real network request is faster. To answer that, measure at the I/O boundary with a server and controlled environment, or observe the application under representative load.

**Sources:** *100 Go Mistakes and How to Avoid Them*, chapter 11, the opening warning for #89 (PDF p.305) and its sections on timer boundaries, microbenchmarks, compiler optimization, and the observer effect, printed pages 286–293 (PDF pp.306–313). The book's figures retain the scope of the author's machine. Current benchmark APIs were checked against the [Go 1.24 Release Notes](https://go.dev/doc/go1.24), [Go blog: More predictable benchmarking with testing.B.Loop](https://go.dev/blog/testing-b-loop), [testing.B.Loop](https://pkg.go.dev/testing@go1.27.4#B.Loop), [testing.B.ResetTimer](https://pkg.go.dev/testing@go1.27.4#B.ResetTimer), [go test flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), [benchstat](https://pkg.go.dev/golang.org/x/perf/cmd/benchstat), and [Go Diagnostics](https://go.dev/doc/diagnostics).
