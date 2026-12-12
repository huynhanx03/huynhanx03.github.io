---
title: "Processes: programs in execution and their states"
category: "Operating System"
tags: ["process", "operating system", "resource management"]
description: "Distinguish a program from a process, follow process states, and understand the role of the process control block."
updated: 2026-10-29
translationKey: "operating-system/process-model"
---

An executable file on disk is a static program. When the operating system creates an execution environment for it, the result is a **process**: a running unit with CPU state, an address space, permissions, and associated resources.

The same executable can be started several times to create several processes. Each can have its own data and execution flow, even though read-only code pages may be physically shared to save RAM.

## What makes up a process?

At a conceptual level, a process has:

- CPU state needed to resume, such as a program counter and registers;
- an address space and its memory mappings;
- an identity, permissions, and scheduling information;
- open resources such as file descriptors and sockets;
- one or more execution threads.

The kernel keeps metadata for managing a process, often called a **process control block (PCB)** in textbook models. Actual names and layouts vary by kernel. A PCB does not necessarily contain all of the process's RAM; it holds control information and references to resources.

## Mechanism and policy

A mechanism answers “how”: for example, a context switch saves one thread's state and restores another's. A policy answers “which one”: for example, the scheduler chooses the next runnable process. Separating them makes it possible to change a scheduling algorithm without rewriting the CPU-switching mechanism.

## What does a process API usually provide?

System-call names differ across operating systems, but a process-management interface commonly needs several kinds of operation:

| Operation | Purpose |
| --- | --- |
| Create | Start a process from a command or executable |
| Terminate | Ask a process to stop; the kernel reclaims resources according to system rules |
| Wait | Wait for another process to exit or reach a state the caller needs to observe |
| Control | Suspend and later resume a process, where the OS provides this operation |
| Inspect status | Read information such as PID, state, CPU time, or exit code |

On Unix-like systems, `fork`, `exec`, and `wait`/`waitpid` are familiar APIs for creating a branch, replacing the executable, and collecting the result. Do not treat these names or semantics as universal across operating systems.

## Common states

A simplified state diagram is:

```text
New → Ready → Running → Exit
         ↑       ↓
         └── Blocked
```

- **New:** being created.
- **Ready:** able to run, but waiting for a CPU.
- **Running:** executing on a CPU.
- **Blocked/Waiting:** waiting for an event such as I/O, a lock, or data.
- **Exit:** finished; the kernel may retain a small amount of information for the parent to collect.

In Unix, a new process starts in an initial creation state and then becomes runnable. After it exits, it may remain a **zombie** while the kernel keeps its exit status for the parent to collect with `wait`. A zombie is no longer running and does not retain its entire address space.

Real systems have more states and finer distinctions. A process may contain several threads, each with its own execution state, while many resources are shared at process scope.

The xv6 example shows that a PCB is more than a “running” label: its process structure tracks a PID, parent, state, memory size, kernel stack, open files, current directory, register context, and trap frame. xv6 calls its runnable state `RUNNABLE`, its waiting state `SLEEPING`, and also includes `EMBRYO` and `ZOMBIE`. These names and fields belong to xv6; another kernel may organize its process table differently.

## Why can a running process be stopped?

A process can yield the CPU while waiting for I/O or a lock. A timer interrupt gives the kernel a chance to take the CPU back after some time, so one process cannot occupy it forever. A serious fault or a signal can also stop or terminate a process.

When a process moves from running to ready, the kernel saves enough state for it to resume later. If it is waiting for an event, the kernel marks it blocked and makes it ready only when the relevant event occurs. A blocked process cannot run just because a CPU is idle: the event it needs has not happened yet.

### Two traces: CPU-only work and I/O waits

Assume the example scheduler gives the CPU to Process 0 and then Process 1. If both only use the CPU, neither blocks:

| Time | Process 0 | Process 1 | Event |
| --- | --- | --- | --- |
| 1–3 | Running | Ready | Process 0 uses the CPU |
| 4 | Running → Exit | Ready | Process 0 finishes |
| 5–7 | Exit | Running | Process 1 uses the CPU |
| 8 | Exit | Running → Exit | Process 1 finishes |

Now let Process 0 issue I/O at time 3. In the book's model, Process 0 blocks and the CPU switches to Process 1. The I/O completes at time 7, but Process 0 only becomes ready; the scheduler lets Process 1 finish before running Process 0:

| Time | Process 0 | Process 1 | Event |
| --- | --- | --- | --- |
| 1–2 | Running | Ready | Process 0 uses the CPU |
| 3 | Running → Blocked | Ready | Process 0 issues I/O |
| 4–6 | Blocked | Running | CPU does other work while the device performs I/O |
| 7 | Ready | Running | I/O completes; Process 0 is not selected yet |
| 8 | Ready | Running → Exit | Process 1 finishes |
| 9–10 | Running → Exit | Exit | Process 0 resumes and finishes |

The key point is that **I/O completion only makes a process eligible to run**; it does not guarantee the process gets the CPU immediately. If the CPU waits for the device instead of running Process 1, device time leaves the CPU idle. If the scheduler immediately runs Process 0 on completion, completion time and fairness may differ. This is a trace of the book's simple model, not a required schedule for Linux or a modern OS.

### Exercise: vary one condition in the trace

Draw a timeline for two processes: one executes a few CPU instructions, while the other issues an I/O request and waits. At each point, record which process is running, ready, or blocked, and when the device completes the I/O. Then change the creation order. Compare a policy that switches only when the current process exits with one that switches as soon as it waits for I/O. Also vary whether the process whose I/O just completed runs immediately or waits behind the current process. Measure completion time and idle CPU time. This exercise shows how state transitions allow CPU and I/O to overlap; the exact trace depends on the scheduler and device completion time.

## OSTEP homework: read CPU and I/O traces

The `process-run.py` simulator has one CPU, one I/O device, and treats each instruction as one tick. `X:Y` generates `X` instructions; each instruction uses the CPU with probability `Y%`, otherwise it issues I/O and the simulator adds an `io_done` instruction to represent completion handling. An I/O takes 5 ticks by default; the simulator marks it complete at `start tick + 6`. The numbers below follow this model and do not predict a real device's latency.

### 1–3. CPU utilization and process order

Run two CPU-only processes with five instructions each:

```sh
python3 process-run.py -l 5:100,5:100 -c -p
```

Process 0 runs on ticks 1–5, then Process 1 runs on ticks 6–10. The CPU executes an instruction on all 10 ticks, so utilization is `10/10 = 100%`. That follows from a workload that never waits for I/O; it does not include real context-switch overhead.

Now use one CPU-only process with four instructions and one I/O-only process with one instruction:

```sh
python3 process-run.py -l 4:100,1:0 -c -p
python3 process-run.py -l 1:0,4:100 -c -p
```

In the first order, the CPU process runs on ticks 1–4; the I/O process issues its request on tick 5, waits until tick 11, then runs `io_done`. The total is 11 ticks. In the reverse order, I/O starts on tick 1; the CPU process runs on ticks 2–5 while the device works; the CPU is idle on tick 6; I/O completes and `io_done` runs on tick 7. The total is 7 ticks. Order matters because the simulator starts PID 0 first, not because the I/O request takes a different amount of time. In both traces, `io` and `io_done` are also CPU instructions; the simulator counts both as CPU busy.

### 4–5. Does the CPU switch when a process starts waiting?

Keep the order `-l 1:0,4:100` and change `-S`:

| Policy | Short trace | Completion time |
| --- | --- | ---: |
| `SWITCH_ON_END` | Tick 1: P0 issues I/O and blocks; ticks 2–6: the CPU is idle while P1 is ready; tick 7: P0 handles completion; ticks 8–11: P1 runs | 11 ticks |
| `SWITCH_ON_IO` | Tick 1: P0 issues I/O and yields the CPU; ticks 2–5: P1 runs; tick 6: the CPU is idle; tick 7: P0 handles completion | 7 ticks |

`SWITCH_ON_END` deliberately refuses to run another process while the current one waits; it models a policy that cannot hide I/O latency well. `SWITCH_ON_IO` lets the CPU do other work while the device is busy. The I/O completion time is unchanged; what changes is whether the CPU has runnable work.

### 6–7. Run an I/O-completed process now or later?

Use `-l 3:0,5:100,5:100,5:100 -S SWITCH_ON_IO`. Process 0 has three I/Os; each of the other processes has five CPU instructions. Keep the I/O length at 5 ticks:

| When | `IO_RUN_LATER` | `IO_RUN_IMMEDIATE` |
| --- | --- | --- |
| First I/O | P0 issues I/O on tick 1; P1–P3 run CPU on ticks 2–16. I/O completes at tick 7, but P0 waits until tick 17 to run `io_done`. | P0 issues I/O on tick 1; P1 runs on ticks 2–6. When I/O completes on tick 7, P0 runs `io_done` immediately and preempts P2. |
| Next two I/Os | P0 issues I/O on ticks 18 and 25; no other process is runnable, so the CPU is idle while it waits. `io_done` runs on ticks 24 and 31. | P0 issues its next I/Os on ticks 8 and 15; P2/P3 run between the waits. `io_done` runs immediately on ticks 14 and 21. |
| Total time | 31 ticks | 21 ticks |
| CPU busy / I/O-device busy | `21/31 ≈ 67.74%` / `15/31 ≈ 48.39%` | `21/21 = 100%` / `15/21 ≈ 71.43%` |

In this model, `IO_RUN_LATER` lets the current process continue when another process's I/O completes; `IO_RUN_IMMEDIATE` switches to the newly ready process at once and may preempt another. Resuming the process that now has its data can reduce waiting and keep the CPU busy, but may make another process wait longer. This is a scheduling choice, not a device requirement.

### 8. Predict workloads generated from seeds

With `-l 3:50,3:50`, each process gets three randomly generated instructions. Under seeds 1–3 in the simulator source's current random routine, the workloads are:

| Seed | Process 0 | Process 1 |
| ---: | --- | --- |
| 1 | `CPU, I/O, I/O` | `CPU, CPU, CPU` |
| 2 | `I/O, I/O, CPU` | `CPU, I/O, I/O` |
| 3 | `CPU, I/O, CPU` | `I/O, I/O, CPU` |

Inspect seed 1 before predicting its trace:

```sh
python3 process-run.py -s 1 -l 3:50,3:50
python3 process-run.py -s 1 -l 3:50,3:50 -S SWITCH_ON_IO -I IO_RUN_LATER -c -p
```

Keep the seed and workload fixed while changing one flag. `SWITCH_ON_IO` often reduces CPU idle time by running another process during I/O; `SWITCH_ON_END` may leave the CPU idle while another process is READY. `IO_RUN_IMMEDIATE` matters only when another process is running at the moment I/O completes; if no other process is runnable, both modes may produce the same trace. There is also an edge case in this simulator source: pairing `SWITCH_ON_END` with `IO_RUN_IMMEDIATE` can wake the current process to READY without switching it back to RUNNING. If that combination stops progressing, inspect the source state transitions; do not treat the behavior as an OS scheduling rule.

## Processes and threads

A process is commonly a resource and protection boundary; a thread is an execution flow within it. Threads in one process usually share an address space and file descriptors, which makes data exchange convenient but requires synchronization for shared reads and writes.

Separate processes generally isolate their addresses more strongly; they communicate through mechanisms such as pipes, sockets, or shared memory. Process and thread models vary across operating systems. Do not assume every thread maps one-to-one to a kernel entity without knowing the runtime.

## Summary

- A program is static content; a process is a managed execution environment.
- The kernel tracks CPU state, memory, identity, permissions, and resources.
- Mechanisms perform operations; policies make choices such as which process runs.
- A ready process waits for a CPU; a blocked process waits for an event.
- The kernel may retain an exit status until the parent collects it.
- Timers and interrupts help the operating system regain control.
- When a process blocks for I/O, another process can use the CPU while the device works.
- A process is commonly a resource boundary; a thread is an execution flow inside it.

## Check your understanding

**Can the scheduler run a blocked process immediately?** No. The event it awaits must first complete and make it ready.

**Are two launches of the same program one process?** No. They are usually separate processes with separate execution state.

**Can a process have more than one thread?** Yes.

**Does a process waiting for I/O become ready as soon as it issues the request?** No. It blocks until the device reports completion; then it becomes ready, while the scheduler decides when it runs.

## Read next

Processes use system calls to request kernel services. The next note explains the boundary between user mode and kernel mode.

## Sources

- *Operating Systems: Three Easy Pieces*, Chapter 4, “The Abstraction: The Process” (chapter pp. 1–9; supplied PDF pp. 46–54), covers mechanism/policy, machine state, APIs, initialization, state diagrams, two traces, and xv6's process structure.
- The homework on supplied PDF pp. 56–57 was checked against the official [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-intro/README.md) and [simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-intro/process-run.py). Results are source-derived traces under `-L 5`; the simulator was not run.
