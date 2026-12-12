---
title: "CPU pipelines: overlapping instruction work"
category: "Operating System"
tags: ["cpu", "pipeline", "hazards", "computer architecture"]
description: "Understand pipeline stages and the three kinds of hazards that make a CPU wait or change how it executes."
updated: 2026-10-29
translationKey: "operating-system/cpu-pipeline"
---

If each instruction had to finish all its work before the CPU started the next, many hardware units would sit idle at different times. A pipeline divides instruction processing into stages, like an assembly line: one instruction is decoded while the previous one executes and the next one is fetched.

A pipeline improves **throughput**—the number of instructions completed per unit of time—by overlapping work. It does not necessarily reduce the **latency** of one instruction. This distinction matters when saying “pipelining makes a CPU faster.”

## The book's four-stage model

Chapter 3 of *Inside the Machine* deliberately follows only the arithmetic instruction `add A, B, C`. The author separates it into four stages: fetch the instruction, decode it, execute it (read A and B, then add), and write the result back to C. In this model, fetch and decode form the **front end**; execute and write-back form the **back end**. This division helps us follow instruction flow; it is not a physical boundary shared by every CPU.

The book compares a **single-cycle** processor with a four-stage pipeline. Assume each stage takes 1 ns, the instructions are independent, and no stalls occur:

| Organization | Clock | First instruction completes | Four instructions complete | Steady completion rate |
| --- | ---: | ---: | ---: | ---: |
| Single-cycle: one clock spans all four stages | 4 ns | 4 ns | 16 ns | 0.25 instructions/ns |
| Pipeline: one clock per stage | 1 ns | 4 ns | 7 ns | 1 instruction/ns |

Pipelining does not make the first instruction finish sooner: it still needs four stages, or 4 ns. The difference appears afterward: the next instruction starts before the previous one leaves the CPU, so the four results complete at the ends of 4, 5, 6, and 7 ns. On a long stream, maximum throughput rises fourfold; for these four instructions, time falls from 16 ns to 7 ns, a speedup of `16/7 ≈ 2.29`, not fourfold. The pipeline must fill before reaching its steady rhythm.

In this simple model, either organization can reach a maximum of **one instruction per clock**. But the single-cycle clock lasts 4 ns, while the pipeline clock lasts 1 ns. So distinguish throughput per clock, commonly measured as IPC, from completion rate over time: `instructions/ns = IPC / clock period`.

## A five-stage model

A common teaching model divides an instruction into:

| Stage | General task |
| --- | --- |
| IF | Fetch an instruction from instruction memory/cache |
| ID | Decode it and read registers |
| EX | Calculate or compute an address |
| MEM | Access data memory if needed |
| WB | Write a result back to a register |

This is a simplified diagram, not the design of every CPU. Real CPUs may have more stages, multiple execution units, several cache levels, and internal queues.

This five-stage model is a different common decomposition from the book's four-stage arithmetic example: it gives data-memory access its own `MEM` stage, which is useful for describing loads and stores. The diagrams do not conflict; stage count depends on how work is divided and which microarchitecture is being modeled.

For independent instructions, an ideal **single-issue** full pipeline may complete nearly one instruction per cycle. A superscalar CPU can issue multiple instructions per cycle; the slowest stage and the number of execution units both set limits. Dependencies and waits create gaps. Pipelining does not turn one addition into five additions on the same data at once.

## Filling the pipeline and real throughput

In an ideal single-issue model with `k` stages, each taking `T/k`, the first instruction needs about `T` to pass through. Once full, the pipeline can complete one instruction every `T/k`. Long streams benefit most; short programs pay the fill and drain cost. If four stages each take 1 ns and process four instructions, the first result arrives after 4 ns and another can follow each nanosecond. A few instructions do not achieve steady-state throughput.

Measure throughput in instructions per cycle (IPC), then convert to instructions per second with `IPC / clock period`. Average IPC is below the design's theoretical limit while the pipeline fills or has bubbles. When a stage stalls and holds its current instruction, instructions already in later processing stages may keep moving; younger instructions cannot pass and must wait. The next stage receives an empty slot called a **bubble**, which moves toward write-back. A bubble does no useful work; when it reaches write-back, no instruction completes in that cycle. Instruction latency is the number of cycles spent in the pipeline: often at least its depth, and longer if stalled.

A deeper pipeline helps only if stages are balanced and the clock can actually run faster. The clock is limited by the slowest stage; faster stages wait. More stages also require control and buffering and take longer to refill after a flush. The ideal speedup equal to the number of stages is an upper bound, not a prediction of real performance.

Pipelining also spends transistors on interstage registers, control, bookkeeping, and buffers; this overhead grows with depth and uses chip area. A design therefore cannot keep adding stages for a higher clock while ignoring overhead and stage imbalance. In the book's model, the two conditions for high sustained throughput are avoiding stalls and unnecessary flushes/refills. Caches can reduce some stalls while waiting for RAM, but they cannot remove true data dependencies or every reason a pipeline must stop.

### Count the cycles of a short program

Keep the five-stage model above. Assume each stage takes 1 ns, instructions are independent, memory always responds, and pipeline-register overhead is absent. Consider six instructions, I1 through I6:

```text
Cycle    1   2   3   4   5   6   7   8   9  10
I1      IF  ID  EX MEM  WB
I2          IF  ID  EX MEM  WB
I3              IF  ID  EX MEM  WB
I4                  IF  ID  EX MEM  WB
I5                      IF  ID  EX MEM  WB
I6                          IF  ID  EX MEM  WB
```

I1 completes at the end of cycle 5; I6 at the end of cycle 10. Six results in 10 ns give an average IPC of `6/10=0.6`, even though a full pipeline can complete one instruction per cycle. Executing each entire instruction before starting the next would require `6×5=30 ns`. This program's speedup is `30/10=3`, not yet five.

For `n` instructions and `k` equal stages without stalls, the cycle count is `n+k-1`: the first instruction needs k cycles, and each subsequent instruction adds one. Two nonoverlapping stall cycles increase the example from 10 to 12 ns: runtime rises by 20%, and IPC falls to `6/12=0.5`. Include the original fill time when calculating the percentage slowdown.

Figure 3-11 in the book compares a 10-cycle window: the four-stage pipeline completes 7 instructions without a stall (`0.7` instructions/cycle), but only 5 with a two-cycle stall (`0.5`). Throughput in that window falls by `(0.7−0.5)/0.7 ≈ 28.6%`. This does not mean that the same program takes 28.6% longer. Seven instructions need `7+4−1=10` cycles in the ideal schedule; if the stall adds exactly two cycles, they need 12, a 20% increase. The finite-window rate also includes pipeline startup, so it cannot be converted directly into the completion time of a fixed amount of work. The book calls the 28.6% throughput reduction an increase in runtime; those percentages describe different quantities.

Figure 3-12 extends the example to a 10-cycle stall in fetch. Older instructions continue down the pipeline; when the resulting bubbles reach write-back, those cycles complete no instructions. After the last bubble leaves, instantaneous throughput returns to one instruction per cycle. Average throughput across the whole window falls while bubbles pass through, then gradually approaches its maximum if the pipeline stays full.

We can calculate the effect of the same 10 bubbles in two windows, using a four-stage pipeline with no other stalls and assuming all bubbles fall inside the measured window:

| Measurement window | Completions without a stall | Completions after 10 bubbles | Average throughput: no stall / with stall |
| ---: | ---: | ---: | ---: |
| 100 cycles | `100−3=97` | `97−10=87` | `0.97 / 0.87` instructions/cycle |
| 1,000 cycles | `1,000−3=997` | `997−10=987` | `0.997 / 0.987` instructions/cycle |

The first three cycles fill a four-stage pipeline, so even a stall-free 100-cycle window cannot produce 100 results. The same 10 bubbles remove 10 completions from both measurements, but their effect on the **average rate** is smaller in the longer window. If the window ends before the bubbles drain or starts after the stall, the count changes; state the stall position and measurement boundaries.

Change the assumptions again: the five pieces of work take `1,2,1,1,1 ns`, and each stage requires another 0.2 ns for its pipeline boundary. The clock period must accommodate the slowest stage, at least `2+0.2=2.2 ns`. With no stalls, six instructions take `10×2.2=22 ns`; the first takes `5×2.2=11 ns`. If a nonpipelined model completes one instruction in the summed 6 ns, ignoring its own overhead, six require 36 ns. Pipelining still improves throughput, but the first instruction's latency increases and speedup is only about `36/22=1.64`. These chosen values expose the tradeoff; they do not describe a real chip.

## Real CPUs: pipeline model versus operation behavior

The five-stage diagram is useful for tracing dependencies, but a modern high-performance core usually has a wider front end, several execution units, and internal queues. It can track independent instructions, execute some of them out of program order, and retire completed work in an order that preserves the architectural result. The exact organization depends on the CPU; the teaching diagram is not a floor plan.

Latency and throughput still describe two different limits. Suppose a unit produces a result four cycles after an operation starts, but can accept one independent operation each cycle. An independent stream can keep the unit busy and receive results at a steady rate after the pipeline fills. A chain in which each operation needs the previous result cannot do that: each dependent operation must wait for the earlier result. A long latency therefore does not automatically mean low throughput, and high throughput does not make a dependency disappear.

When performance needs a CPU-specific answer, check current vendor tables for that exact processor and instruction, then measure the real workload. Latency and throughput can differ by operation, operand form, execution port, core type, and memory state. A product-family average is not enough to predict a dependency chain.

## What is a hazard?

A hazard prevents the pipeline from following its ideal schedule. Three common groups are:

1. **Structural hazard:** two operations need the same hardware resource at once.
2. **Data hazard:** an instruction needs a result that an earlier instruction has not produced yet.
3. **Control hazard:** the CPU does not yet know the next path because a branch depends on a condition.

CPU designs can add resources, forward results, delay instructions, or predict a path. These techniques reduce some waiting but make hardware more complex.

## Data hazards and forwarding

```text
add r3, r1, r2
sub r4, r3, r5
```

The second instruction needs `r3`, produced by the first. If the pipeline reads registers before `add` writes its result, `sub` must wait. The CPU can **forward** the result directly from the stage holding it to the next operation's input, without waiting for a register-file write and read.

Forwarding does not solve every dependency. A load may not have received data from cache when the next instruction needs it:

```text
load r3, [r1]
add  r4, r3, r5
```

This is a load-use dependency. The CPU may insert a bubble—a cycle in which no useful instruction enters that stage—then continue when data is ready. The delay depends on the CPU and memory state.

An out-of-order CPU may execute later independent instructions while a load waits. But if many instructions depend on missing data, reordering cannot create it.

## Control hazards and branch prediction

```text
if (x == 0) {
    do_a();
} else {
    do_b();
}
```

The CPU must know which branch to fetch next. It can wait for the condition or predict. A correct prediction avoids some waiting. On a wrong prediction, instructions on the predicted path may be discarded before producing visible architectural results, and the CPU resumes on the correct path.

Not every `if` makes a program slow; predictors learn stable branches. Cost depends on predictability and pipeline depth. Rewriting code to remove a branch helps only if measurements show it is a bottleneck and the new version remains understandable.

## Structural hazards

In a model with one shared memory port, instruction fetch and data access may contend for the same resource. A CPU can pause one operation or use separate paths/caches to reduce conflict. The solution depends on the microarchitecture; an introductory pipeline diagram should not be treated as an exact picture of a specific chip.

## Why a deeper pipeline is not always better

Splitting work into shorter stages can support a higher clock frequency, but raises the cost of a wrong branch prediction and adds more stage boundaries. A higher clock alone does not guarantee more work completed per second. Performance depends on cycles per instruction, parallelism, caches, power, and workload.

We can compare four- and eight-stage pipelines in one single-issue model. Each instruction has 4 ns of useful work. In this simplified model, the clock period is the slowest stage's work plus pipeline-boundary overhead:

| Model | Useful work per stage | Overhead per boundary | Clock | Minimum latency | Maximum throughput once full |
| --- | ---: | ---: | ---: | ---: | ---: |
| Balanced 4-stage | 1 ns | 0 ns | 1 ns | 4 ns | 1 instruction/ns |
| Ideal 8-stage | 0.5 ns | 0 ns | 0.5 ns | 4 ns | 2 instructions/ns |
| 8-stage with overhead | 0.5 ns | 0.5 ns | 1 ns | 8 ns | 1 instruction/ns |

In the last row, overhead increases the eight-stage pipeline's clock from 0.5 to 1 ns. It no longer improves throughput over four stages, but it takes twice as long to complete the first instruction and refill. After a flush, a short burst of work may end before the deeper pipeline reaches steady state. More stages help only when the clock and workload can use the shorter stages; this is a teaching model, not a measurement of a specific CPU.

Convert units directly rather than exaggerating waiting time. A 3 GHz CPU has three cycles per nanosecond, so a 100 ns access corresponds to about **300 cycles**, not several thousand. That is still large compared with a short computation, but independent work may hide part of it. The cycle count of a latency does not mean every one of those cycles becomes a whole-program stall.

## Summary

- A pipeline overlaps stages of several instructions to improve throughput.
- Hazards come from resource contention, data dependencies, or branches.
- Forwarding and out-of-order execution can reduce waits but cannot remove true dependencies.
- Branch prediction lets the CPU work ahead; a wrong prediction discards speculative work.
- A pipeline is a microarchitectural detail; CPUs with the same ISA can differ.

## Check your understanding

**Does a five-stage pipeline mean every instruction always finishes in five cycles?** No. Stages overlap, and actual latency depends on design and hazards.

**Does forwarding remove every data hazard?** No. A load-use dependency may still need to wait for data.

**When branch prediction is wrong, can the CPU undo every side effect?** The CPU discards speculative architectural state. External side effects such as device access are not ordinary computations that can be freely reversed.

**How many cycles does an ideal five-stage pipeline need for 100 independent instructions and two nonoverlapping stall cycles?** `100+5-1+2=106`, yielding an average IPC of roughly `100/106=0.943`. Do not assume IPC 1 and discard startup cost. When a cache miss overlaps other instructions, count only the waiting that actually extends the modeled schedule rather than mechanically adding its full latency.

**After a flush, two pipelines run for a 12 ns window without stalls: four stages at a 1 ns clock and eight stages at a 1 ns clock. How many instructions complete?** The four-stage pipeline completes at the ends of cycles 4 through 12, or 9 instructions. The eight-stage pipeline does not start completing until the end of cycle 8, so it completes 5. If the eight-stage pipeline can run at 0.5 ns, the result changes: its first latency is 4 ns and its maximum throughput becomes 2 instructions/ns. Compare clock period, refill time, and the length of work after a flush.

**An execution unit has four-cycle result latency and can accept an independent operation each cycle. Must the second independent operation wait four cycles to start?** No. It can start in the next cycle; the first result still takes four cycles to become available. A dependent operation must wait for that result.

**Does a high clock rate guarantee more work per second?** No. The CPU must also complete useful work per cycle; dependencies, cache misses, branch recovery, power limits, and the workload all affect performance.

**In the book's four-stage model, how long do eight independent instructions take on a single-cycle processor and on a pipeline if each stage takes 1 ns?** The single-cycle processor needs `8×4=32 ns`. The pipeline needs `4+8−1=11 ns`: the first instruction completes at 4 ns, then one more completes each nanosecond. The speedup is `32/11 ≈ 2.91`; it approaches fourfold as the instruction stream grows because fill cost becomes a smaller part of total time.

**In a four-stage model, how does average throughput change between 100- and 1,000-cycle windows containing the same 10 bubbles?** Without a stall, the windows complete 97 and 997 instructions because three cycles fill the pipeline. With 10 bubbles, they complete 87 and 987, giving `0.87` and `0.987` instructions/cycle. The stall still removes 10 completions; its fractional effect is smaller in the longer window because the same loss is spread across more cycles.

## Read next

Review [CPU execution](/en/notes/operating-system/cpu-execution/) and then read [the cache and memory system](/en/notes/operating-system/cache-memory-hierarchy/).

Book source: *Inside the Machine*, Chapter 3, print pp. 35–60 (PDF pp. 57–82), for the single-cycle and four-stage pipeline models; Chapter 6, “Latency and Throughput Revisited” (print pp. 117–118; PDF pp. 139–140), for the latency/throughput distinction; and Chapter 7, print pp. 137–159 (PDF pp. 159–181), for general pipeline and prediction tradeoffs. Chip-specific case studies and cycle tables are not part of this current lesson. For implementation-specific analysis, see the current [Intel optimization reference](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html), [AMD Zen 5 software optimization guide](https://docs.amd.com/v/u/en-US/58455_1.00), and [Arm A-profile architecture updates](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026). Use the vendor's exact core-specific latency/throughput data rather than transferring a number between CPUs.
