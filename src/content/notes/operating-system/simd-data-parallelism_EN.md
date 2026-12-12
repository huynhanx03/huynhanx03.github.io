---
title: "SIMD and Data-Parallel Processing"
category: "Operating System"
tags: ["cpu", "simd", "vectorization", "performance"]
description: "Understand vector lanes, when a compiler can vectorize, and how to measure the benefits on current SIMD CPUs."
updated: 2026-10-30
sources:
  - title: "Inside the Machine, Chapter 8: The Vector Execution Units"
    url: "https://nostarch.com/insidemachine"
  - title: "Intel: Improve Performance with Vectorization"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/improve-performance-with-vectorization.html"
  - title: "Arm: Coding for Neon"
    url: "https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Neon%20Programmers%20Guide/102159_0104_01_CodingForNeon.pdf?revision=a3235e10-ded9-4ac8-a415-badcafdd56a6"
  - title: "Arm SVE programmer's guide"
    url: "https://developer.arm.com/documentation/102340/0100/Introducing-SVE2?lang=en"
translationKey: "operating-system/simd-data-parallelism"
---

When each element in an array needs the same operation, a CPU can group several elements into a vector and process them in parallel **lanes**. This is SIMD: one instruction describes the same operation on multiple values. The benefit appears only when the data and operations are truly independent.

## How do vector lanes work?

Suppose a vector contains several floating-point values. A vector addition adds each lane of vector A to the corresponding lane of vector B and writes the result to an output vector. No operation depends on the result in a neighboring lane. Available vector width and lane count depend on the ISA and implementation; avoid hard-coding one lane count when software must run on different machines.

Current ISAs provide SIMD in different forms: x86 has vector extensions such as AVX2 and AVX-512; Arm has NEON and variable-length vector extensions such as SVE/SVE2. Not every CPU supports the same extensions. A binary needs feature checks or compiler/runtime dispatch to choose a suitable code path.

## Four kinds of vector operation in the book

SIMD is more than adding many numbers at once. An **intra-element** operation works lane by lane: it takes elements at matching positions from source vectors and computes each pair independently. For example, adding A = [10, 20, 30, 40] and B = [1, 2, 3, 4] produces [11, 22, 33, 44]. No lane has to wait for the neighboring lane's result.

An **inter-element** operation combines or rearranges different elements within a vector. The table uses the four groups that the book introduces for AltiVec. This is a useful teaching classification; it does not mean every ISA uses the same names or provides exactly the same groups of instructions.

| AltiVec group | Effect | Simple example |
| --- | --- | --- |
| Intra-element arithmetic | Compute independently between corresponding lanes of source vectors | Add, multiply, or arithmetically compare each element |
| Intra-element non-arithmetic | Transform each lane without arithmetic addition/subtraction | AND, OR, XOR, shift, or test each lane |
| Inter-element arithmetic | Combine several lanes within one vector | Horizontally add lanes into partial sums |
| Inter-element non-arithmetic | Change lane order or packing | Permute, merge, pack, unpack, splat |

The book's image-negative example shows why SIMD fits data-parallel work: apply the same transformation to each pixel, and processing the first pixel before the last does not change the result. General control-flow code still needs branches and scalar operations. SIMD therefore usually forms one part of a general-purpose CPU, used in suitable sections of a program; it does not replace the entire general execution model.

## A historical snapshot: AltiVec, MMX, SSE, and SSE2

The book uses AltiVec's 128-bit vector format to illustrate packed data: the same register can be viewed as 16 8-bit lanes, 8 16-bit lanes, or 4 32-bit lanes. The instruction and data type determine the interpretation; register width alone does not tell us that a program always processes the same number of elements.

The book also traces how SIMD expanded on x86. Early MMX packed integers into 64-bit vectors, with its registers aliased onto x87's stack-based floating-point registers; SSE introduced separate 128-bit XMM registers for single-precision floating-point work; SSE2 expanded support to 128-bit integer vectors and double-precision floating point. This describes the generations covered by the book, not a complete list of today's x86 extensions.

The G4e/Pentium 4 comparison shows that support for SIMD does not imply the same hardware. The G4e had dedicated AltiVec units for permutes, simple/complex integer work, and floating point; the book describes four units, up to two AltiVec instructions issued per cycle, and a large vector register file. The Pentium 4 reused floating-point execution paths for vector work instead of using a comparable separate SIMD cluster. The book explains its performance through latency, clock speed, and the cache/memory system's ability to feed data. Those counts and structures describe only these historical designs. The lesson that still applies is to consider both ISA and microarchitecture: a wider vector does not automatically provide higher throughput if execution units, data dependencies, or bandwidth are limiting.

## When can a compiler vectorize?

A compiler can often vectorize a loop when each iteration reads and writes clear data regions and does not depend on the previous iteration’s result. Adding two arrays into a third is a common example of independent groups of elements.

The compiler may not vectorize when two pointers may alias, an operation depends on the preceding iteration, a branch varies heavily by element, or the code has side effects that cannot be grouped. Use restrict or alignment promises only when the program really satisfies them; a false promise can make the result incorrect.

A loop whose element count is not divisible by its lane count must handle the remainder. The CPU/compiler may use masks, a loop tail, or a scalar remainder. With vector-length-agnostic code, the lane count is determined at runtime; the loop advances by the available vector length instead of assuming a fixed value.

## Trace a loop with a remainder

Suppose each vector processes four integers. We want to add two arrays with seven elements:

| Index | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 10 | 20 | 30 | 40 | 50 | 60 | 70 |
| B | 1 | 2 | 3 | 4 | 5 | 6 | 7 |

The first vector iteration handles indices 0–3 together and produces 11, 22, 33, and 44. Only three elements remain for the next iteration. An implementation may use a mask to enable the three valid lanes and disable the fourth, or run a scalar loop for the tail. It must not read an eighth element just to fill the vector if that element is outside the array. A mask handles inactive elements when the ISA and compiler support it; it does not make every arbitrary memory access safe.

This example shows that vector width tells us the maximum number of same-typed elements that fit in a vector, not that all data always divides evenly into that width. Vector-length-agnostic code usually asks how many lanes are available for the current operation and advances by that amount; it must still handle the final elements correctly.

## Dependencies between iterations and operation order

An array-add loop is independent because the result at index i does not need the result at index i−1. A running sum, by contrast, carries state from one iteration to the next: each sum needs the previous sum. A compiler cannot simply map every iteration to an independent lane while preserving the same sequential execution order. Some algorithms can be transformed into a parallel reduction, but that requires combining partial sums.

For floating-point values, changing how additions are grouped can change the final result because each operation rounds. A sequential calculation adds values one by one; a vectorized reduction may add pairs first and then combine the partial sums. These orders are equivalent over ideal real numbers, but they do not always produce the same floating-point bit pattern. A compiler may change the order only as permitted by the language, build options, and precision requirements. When enabling relaxed floating-point options, account for numerical error as well as speed.

SIMD also differs from **instruction-level parallelism** and multithreading. SIMD applies one instruction to several lanes; a superscalar CPU may issue several independent instructions in one cycle; multithreading divides work among execution threads. A CPU can combine all three, but each form of parallelism has its own limits and costs. See [Latency, throughput, and performance](../performance-latency-throughput/) to connect lane count with execution capacity and memory limits.

## Where is the cost?

Vector instructions provide little benefit when the bottleneck is RAM bandwidth, cache misses, or dependencies. A reduction such as summing values must combine lanes; that has latency, and floating-point rounding may differ from sequential addition. Gather/scatter supports scattered data but is often more expensive than contiguous loads and stores.

Alignment and layout still matter. Contiguous data is generally easier to load as vectors than scattered data; padding or a suitable data structure can reduce accesses. But do not assume every unaligned load is slow: performance depends on the ISA, address, and cache-line crossings. Check the CPU documentation and measure.

## Choose a safe code path

A library can keep a scalar implementation as its baseline, then select a vector implementation that matches CPU features at startup. A compiler may generate multiple function versions or vectorize automatically; runtime dispatch avoids executing an instruction the CPU does not support. The fallback preserves portability, while a vector path accelerates suitable hardware.

Measure the real workload and record the CPU, compiler, flags, data size, alignment, and throughput. Compare scalar and vector versions under the same conditions; for small inputs or expensive dispatch, the vector version may not win.

## Check your understanding

**Does SIMD mean multiple threads?** No. One thread can issue one vector instruction that operates on several lanes.

**Will a vector twice as wide always make a loop twice as fast?** No. Dependencies, memory bandwidth, the tail, and execution-unit throughput limit speed.

**Can you use AVX-512 on every x86-64 machine?** No. Check the feature or let the runtime/compiler select a suitable implementation.

**Is adding A[i] to B[i] intra-element or inter-element, and what about horizontally adding lanes into one total?** The first is intra-element arithmetic because it combines matching indices; the second is inter-element arithmetic because it combines several lanes within one vector.

## Sources

- *Inside the Machine*, Chapter 8, printed pp. 169–177 / PDF pp. 191–199: SIMD/SISD, packed vectors, AltiVec's four operation groups, MMX/SSE/SSE2, and the G4e/Pentium 4 hardware contrast. These are examples from the products analyzed in the book, not descriptions of current CPUs.
- [Intel: Improve Performance with Vectorization](https://www.intel.com/content/www/us/en/developer/articles/technical/improve-performance-with-vectorization.html): practical vectorization guidance; latency and throughput must be checked for the specific CPU.
- [Arm: Coding for Neon](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Neon%20Programmers%20Guide/102159_0104_01_CodingForNeon.pdf?revision=a3235e10-ded9-4ac8-a415-badcafdd56a6): official guidance for writing SIMD code for Neon.
- [Arm SVE programmer’s guide](https://developer.arm.com/documentation/102340/0100/Introducing-SVE2?lang=en): vector length, predicates, and programming for SVE/SVE2.
- See also [cache and memory hierarchy](/en/notes/operating-system/cache-memory-hierarchy/).
