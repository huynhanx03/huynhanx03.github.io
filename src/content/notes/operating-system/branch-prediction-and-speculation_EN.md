---
title: "Branch Prediction and Speculative Execution"
category: "Operating System"
tags: ["cpu", "branch prediction", "speculation", "security"]
description: "Follow how a CPU predicts control flow, recovers from a wrong prediction, and limits the security of speculation."
updated: 2026-10-29
translationKey: "operating-system/branch-prediction-and-speculation"
---

A branch can decide which instructions should run next, but its condition may not be ready immediately. If the CPU waits, the pipeline may have no work. If it predicts a path and starts early, it can keep work in the pipeline when the prediction is correct. This is why CPUs use **branch prediction** and **speculative execution**.

## What does the predictor predict?

For a conditional branch, the CPU predicts its direction: continue with the next instruction or jump to the branch target. For an indirect branch, it must also predict the target address. A predictor may use a branch’s recent history, the history of earlier branches, or structures that track targets and return addresses. The exact design depends on the CPU; it is not a contract that a program can rely on.

A loop whose condition follows the same pattern over many iterations is often easier to predict than a branch driven by random data. Behavior can still change when the data or execution path changes. “Usually taken” does not mean always taken; a predictor learns patterns but does not know the program’s future result.

**Static prediction** chooses a direction without learning that branch's run-time history; one teaching heuristic predicts a backward branch as taken (often a loop's back edge) and a forward branch as not taken. This can be useful, but it is still wrong when data makes a loop exit or control flow differs from the assumption. **Dynamic prediction** adjusts its estimate from observed executions. A real CPU may combine several signals; the backward/forward heuristic is not an architectural rule that programs may rely on.

### Predicting direction and finding the target are separate jobs

When it encounters a branch, the front end needs to answer two questions: will the branch be **taken**, and if so, **what is the target address**? A branch history table (**BHT**) helps predict direction from earlier outcomes. A branch target buffer (**BTB**) can provide the target address early for a branch seen before. Names and organization vary by CPU.

Because these are separate questions, predicting “taken” may not be enough to fetch the target immediately: the BTB may lack a usable target, or an indirect branch may need a target prediction based on runtime values. A BTB miss alone does not prove that direction was predicted incorrectly; the front end may need to wait for decode or target calculation before continuing.

### A predicted path still needs its instruction bytes

Branch prediction answers **where the next PC should point**. The instruction cache answers a different question: **are the instruction bytes at that address ready?** If the predictor chooses the correct target but the instruction cache misses, the front end still waits for data from a lower cache level or memory. If the bytes are cached but the predictor chose the wrong path, the CPU may still discard the instructions it fetched and fetch again.

Follow a simple trace: branch `B` is predicted to target `Q`, so the front end requests the instruction at `Q`. A cache hit supplies its bytes sooner; a cache miss delays them even if `Q` is the correct prediction. Later, when the branch condition is known, if the real target is `P`, the CPU discards work from path `Q` and fetches `P`. Both costs can occur, but they are different: a **branch miss** chooses the wrong direction or target; an **instruction-cache miss** means bytes are unavailable at an address the CPU needs to read.

If the page containing an instruction is not resident in physical memory, a page fault may also occur; the kernel then handles bringing in the page from its backing source. That is a different layer from an ordinary cache miss. Branch prediction does not make instruction bytes available in cache, and the instruction cache does not decide where a branch goes. Cache organization and wait time depend on the microarchitecture and memory state; this model does not imply a fixed penalty. See also [caches and the memory hierarchy](/en/notes/operating-system/cache-memory-hierarchy/) and [file mapping and page faults](/en/notes/operating-system/virtual-memory-mmap-and-file-mapping/).

### Follow a one-bit predictor

This is a small teaching model: the predictor remembers the last outcome of the same branch. For a loop with outcomes `T, T, T, N` (three iterations, then exit), suppose its initial state is `N`:

| Encounter | Previous state | Prediction | Actual outcome | After this encounter |
| ---: | --- | --- | --- | --- |
| 1 | N | N | T | T — wrong |
| 2 | T | T | T | T — correct |
| 3 | T | T | T | T — correct |
| 4 | T | T | N | N — wrong |

This model misses twice out of four encounters: once at the start, before it has learned the loop pattern, and once at the exit, which differs from the previous three outcomes. If the loop runs again immediately, the predictor still remembers `N`, so the first `T` is missed again. A common teaching model uses a two-bit saturating counter so one unusual outcome does not immediately reverse the predicted direction; real predictors may combine several history sources and use more complex organizations. This table explains state updates; it does not describe every CPU's predictor.

If this sequence comes from a backward branch and we use the static “backward means taken” heuristic, it predicts all three iterations correctly and misses once at the exit. In this example, it misses less often than the one-bit predictor initialized to `N`; this does not prove static prediction is always better. The two results start with different information, and another workload can reverse the outcome.

## How does the CPU recover from a wrong prediction?

Suppose the CPU reaches branch B before the operands needed to calculate its condition are ready. It predicts that execution will follow path P, then fetches and executes some instructions after B. When the condition shows that the correct target is Q, the CPU discards speculative results that have not committed, redirects the instruction stream, and continues from Q.

The architectural result must match the result of running the correct program path. Instruction retirement therefore commonly preserves program order in visible state, even though hardware may execute younger instructions before an older one finishes. A wrong prediction costs time for recovery and refetch; the cycle count depends on where the branch resolves, front-end latency, occupied resources, and microarchitecture.

In a simple model with a fixed redirection penalty of `P` cycles per wrong prediction and no overlap between losses, `m` misses add approximately `m×P` cycles. A real CPU may overlap or hide part of that cost, so this formula helps interpret a model; it is not a measurement for a particular processor.

## How does a wrong prediction affect performance?

A hard-to-predict branch can make the CPU discard speculative work and fetch again. But removing a branch with unconditional arithmetic is not automatically faster: it may compute both alternatives, increase instruction count, and add memory accesses. Compilers may also transform branches and loops using profiles, so optimization should be measured on the real workload.

During profiling, inspect branch misses alongside cycles, instructions, and cache misses. A high miss rate alone does not prove the predictor is the bottleneck: the branch may be rare, or memory and dependencies may account for more time. Compare versions with representative data, the same compiler, and the same run conditions.

## Speculation and security

Rollback restores architectural state, but it does not necessarily erase every microarchitectural trace. An instruction on a speculative path may change a cache or predictor; an attacker can time later accesses to infer information. Transient-execution attacks exploit this difference.

Security boundaries must account for how predictors are shared across threads, processes, and virtual machines, along with the CPU, microcode, OS, and compiler capabilities. Isolation mechanisms such as predictor controls, fences, or compiler transformations have specific conditions; do not insert barriers casually or assume one technique works on every CPU. Follow current security guidance for the CPU and operating system being deployed.

## Check your understanding

**Does a predictor know for certain where a branch will go?** No. It predicts from patterns; the program still calculates the real condition.

**Can a wrong prediction make incorrect results visible as program state?** No. Uncommitted results are discarded, but cache or predictor traces may remain.

**If a BHT predicts taken but the BTB has no target address, was the direction necessarily wrong?** No. The direction may be right while the front end still lacks a target to fetch immediately.

**Is branchless code always faster?** No. It may perform extra calculations or memory accesses; measure it with the real workload.

## Sources

- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia-32-architectures-optimization.html): branch optimization guidance and CPU-specific performance data.
- [Intel: Hardware Features and Behaviors Related to Speculative Execution](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/hardware-behavior-related-to-speculative-execution.html): predictor behavior and speculative-isolation conditions on Intel hardware.
- [Arm A-Profile Architecture Developments 2026](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026): memory-safety checks and their relationship with branches in the current A-profile.
- *Inside the Machine*, Chapter 5, printed pp. 85–87: branch-history prediction, target lookup, static versus dynamic prediction, and recovery after a wrong guess. The one-bit loop table above is a constructed teaching trace, not the book's Pentium predictor.
- *Inside the Machine*, Chapter 4, printed pp. 77–78: control hazards, branch-resolution delay, and instruction-fetch latency. The book's hard-disk example is historical context, not a description of the normal instruction-fetch path in a current CPU.
- See also [superscalar, out-of-order execution](/en/notes/operating-system/superscalar-out-of-order-execution/).
