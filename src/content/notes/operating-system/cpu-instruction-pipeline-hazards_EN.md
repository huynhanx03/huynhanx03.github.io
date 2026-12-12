---
title: "CPU Pipelines and Their Hazards"
category: "Operating System"
tags: ["computer-architecture", "cpu", "pipeline"]
description: "Follow instructions through a pipeline and understand how data, control, and structural hazards reduce throughput."
updated: 2026-10-30
translationKey: "operating-system/cpu-instruction-pipeline-hazards"
sources:
  - title: "Inside the Machine, Chapter 4: Superscalar Execution, printed pp. 75–78 / PDF pp. 97–100"
    url: "https://nostarch.com/insidemachine"
---

A pipeline divides instruction execution into stages such as fetch, decode, execute, memory, and writeback. Once full, instructions in different stages can make progress in parallel. The goal is to increase throughput; the latency of one instruction does not necessarily decrease by the same proportion.

## Three types of hazards

- **Data hazard:** A later instruction needs a value produced by an earlier one, but the value has not reached the required input yet. Forwarding can pass a result between stages; if that is not enough, the pipeline inserts a stall or bubble.
- **Control hazard:** A branch makes the next instruction uncertain. The CPU may predict the branch; a wrong prediction discards speculative work and fetches from the correct path.
- **Structural hazard:** Two operations need the same hardware resource at once, such as a shared memory port that cannot serve them simultaneously.

### A structural hazard in the book's model

The book uses a DLW-2 model with two ALUs and one shared register file. Two independent instructions can compute at the same time, but if both need to write their results in the same cycle and the register file has only one write port, the hardware cannot accept both writes. This is a structural hazard: the data do not depend on each other, but both operations compete for one resource. Adding write ports, splitting the register file, or delaying one instruction are possible design responses; each has hardware and control costs.

### Forwarding reduces waiting; it does not remove a dependency

Consider a classic five-stage pipeline: **IF** fetches an instruction, **ID** decodes/reads registers, **EX** computes, **MEM** accesses memory, and **WB** writes a result. Assume two one-cycle additions, `R1` initially contains 4, `R2=8`, `R3=5`, and `R5=2`:

```text
I1: R1 = R2 + R3   // produces R1 = 13
I2: R4 = R1 + R5   // needs the R1 value produced by I1
```

| Cycle | I1 | I2 | What happens? |
| --- | --- | --- | --- |
| 1 | IF |  | I1 is fetched. |
| 2 | ID | IF | I1 reads R2 and R3. |
| 3 | EX | ID | I1 computes 13. I2 cannot yet read the new value from the register file. |
| 4 | MEM | EX | Forwarding sends 13 from I1's result path to I2's ALU input; I2 computes `13+2=15`. |
| 5 | WB | MEM | I1 writes 13 to R1; I2 continues through the pipeline. |
| 6 |  | WB | I2 writes 15 to R4. |

Without forwarding, I2 must wait until it can obtain the new R1 value after writeback, so the pipeline inserts bubbles. The exact count depends on register-file read/write timing and the bypass paths in the design. Forwarding does not let I2 compute before I1 produces 13; it sends an available result directly to the consumer instead of waiting for a trip through the register file.

If I1 is `R1 = MEM[R2]`, the value is usually not ready until the load finishes its cache/memory access. Forwarding cannot send data that has not reached the processor, so a load-use dependency may still need a stall. Latency and stall count depend on the pipeline and cache level.

Forwarding handles a true dependency by shortening the path to an operand. **Register renaming** solves a different problem: it assigns separate physical versions to writes under the same architectural register name, removing many false WAR/WAW conflicts. A RAW dependency remains because the reader still needs the value its producer creates. See [superscalar execution and out-of-order execution](/en/notes/operating-system/superscalar-out-of-order-execution/) for a rename trace and out-of-order completion.

## CPI and throughput

In an ideal **single-issue** model, a pipeline can complete close to one instruction per cycle after it fills. **IPC** is the average number of instructions completed per cycle; **CPI** is the average number of cycles per instruction. For the same workload and measurement, they are roughly reciprocals, but peak issue rate is not realized IPC. A superscalar CPU may issue several instructions per cycle, so its theoretical limit is higher. Stalls, cache misses, dependencies, and branch mispredictions lower IPC. Total time also depends on clock frequency and instruction count; lowering CPI does not guarantee a faster program if frequency or instruction count changes.

A compiler can schedule instructions to hide latency when semantics permit; an out-of-order CPU can find independent later instructions. Both must preserve architecturally observable results.

## Check your understanding

**Does a five-stage pipeline mean each instruction completes in one-fifth of a cycle?** No; stages operate in parallel on different instructions.

**Does a branch misprediction produce an incorrect program result?** No; speculative results are discarded before becoming architectural state.

**Are throughput and latency the same?** No.

**`I1: R1=R2+R3`; `I2: R4=R1+R5`. If the CPU has two ALUs, can both additions run in parallel immediately?** No. I2 has a RAW dependency on I1's result. Forwarding can pass the value as soon as I1 computes it, but I2 still has to wait until then.

## Sources and scope

*Inside the Machine*, Chapter 4, printed pp. 75–78 / PDF pp. 97–100, uses the DLW-2 model to explain data hazards, forwarding, register renaming, structural hazards caused by limited write ports, and branch control hazards. The five-stage IF/ID/EX/MEM/WB example in this note is a common teaching pipeline used to trace dependencies, not a mandatory layout for every CPU. Bypass details and bubble counts depend on the microarchitecture.

## Further reading

Branch predictors guess branch direction to reduce bubbles, while speculative execution does more work before the branch is known for certain. The [superscalar note](/en/notes/operating-system/superscalar-out-of-order-execution/) further explains forwarding, register renaming, and retirement.
