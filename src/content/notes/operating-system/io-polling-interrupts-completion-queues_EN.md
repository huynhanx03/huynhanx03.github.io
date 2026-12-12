---
title: "Polling, Interrupts, and Completion Queues"
category: "Operating System"
tags: ["operating-system", "io", "interrupt"]
description: "Compare ways to wait for a device and trace requests through a completion queue to understand latency, batching, and CPU use."
sources:
  - title: "Linux kernel: NAPI"
    url: "https://docs.kernel.org/networking/napi.html"
  - title: "Linux man-pages: io_uring(7)"
    url: "https://man7.org/linux/man-pages/man7/io_uring.7.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
updated: 2026-10-29
translationKey: "operating-system/io-polling-interrupts-completion-queues"
---

After submitting I/O, the CPU can repeatedly ask whether it is done, sleep until the device notifies it, or submit several requests to a queue and collect their completions later. Each choice trades CPU time, latency, and the amount of work that can be in flight.

## Polling or interrupts?

Suppose process A asks a device to read data:

```text
Polling:   A submits request → CPU checks repeatedly → sees completion → A continues
Interrupt: A submits request → A sleeps, CPU runs B → device signals → A wakes
```

Polling fits operations that usually finish very quickly, or cases where minimum latency matters more than leaving a CPU free. If a device is slow, polling burns CPU cycles while no useful work can be done. Interrupts let the kernel put A to sleep and run process B; when the device finishes, a handler records the status and wakes the waiter. Entering and leaving the interrupt, scheduling, and context switching also have a cost.

| Condition | Often worth considering | Cost to measure |
| --- | --- | --- |
| Very short requests, little other work runnable | A short polling period or bounded busy polling | CPU stays occupied |
| Long or variable completion time | Interrupts or waiting for completion | Handler, wakeup, and scheduling |
| Many events arriving together | Polling in bounded batches | Larger batches add latency |
| Load changes over time | Poll briefly, then wait for an interrupt | More complexity; the transition point needs measurement |

### Trace the waiting interval in §36.4's timelines

The §36.4 timelines use five time slots for a disk request after submission. With **polling**, process A keeps running, but the `p` slots are only status-register checks; the CPU does no other useful work while the disk serves the request. With an **interrupt**, A sleeps, the CPU runs process B during that interval, and the interrupt wakes A when the disk completes. Both approaches wait for the same device; they differ in whether the CPU can do other work.

If the device completes almost immediately, a few polls may cost less than entering a handler and scheduling back and forth. If the wait is long or variable, interrupts usually make better use of the CPU. Brief polling followed by sleep combines both. The timeline's slots explain overlap; they are not a benchmark or a fixed device latency.

## One interrupt per packet can be expensive

If a network card interrupts the CPU for every packet at a high rate, the CPU may spend nearly all its time in handlers while the application cannot keep up with requests. Batching reduces kernel-entry overhead, but waiting to fill a batch delays its first packet.

With a continuous stream of interrupts, the CPU is still “busy”: it keeps running handlers to receive new packets. But if user processes get almost no CPU time, the application cannot process the requests already received. This is called **interrupt livelock**: the system is not frozen as in a deadlock, yet useful work makes little or no progress. OSTEP uses a large packet stream as an example of this problem.

### Coalescing trades interrupt work for delay

A device can wait briefly after the first completion, then use one interrupt to report several completions that occurred during the wait. Model this with a fixed 2 ms window starting at the first completion; ignore handler time and timer jitter:

| Completion | Without coalescing: notification time | 2 ms window: batch and notification time | Additional wait in this model |
|---:|---:|---|---:|
| 0.0 ms | 0.0 ms | Batch 1, notify at 2.0 ms | 2.0 ms |
| 0.8 ms | 0.8 ms | Batch 1, notify at 2.0 ms | 1.2 ms |
| 1.7 ms | 1.7 ms | Batch 1, notify at 2.0 ms | 0.3 ms |
| 2.3 ms | 2.3 ms | Batch 2, notify at 4.3 ms | 2.0 ms |

In this trace, four interrupts fall to two. In exchange, the first completion waits an additional 2 ms before the CPU is notified. A longer window can combine more completions but can also increase delay; this is an illustrative model of the principle, not a fixed schedule for every network card. Hardware may use packet thresholds, adaptive timers, or its own rules.

**Check your understanding:** Keep the same four completion times but increase the window to 3 ms. How many interrupts are delivered, and which completion waits the longest? **Answer:** All four completions fit in the first batch and are reported at 3.0 ms. There is one interrupt; the first completion waits an additional 3 ms, the longest in the batch. Handler entries decrease, but the earliest request waits longer.

Linux uses **NAPI** to process received packets in bounded turns. An interrupt signals work and the driver schedules polling; one poll handles up to a `budget` of packets. If it uses the full budget, the kernel calls it again to handle what remains. Once the queue is drained, the driver completes NAPI and unmasks the interrupt. This limit prevents one queue from owning the CPU indefinitely. NAPI can also run in a dedicated thread; details depend on the driver and kernel configuration ([Linux NAPI](https://docs.kernel.org/networking/napi.html)).

NAPI and **interrupt coalescing** are related but different: NAPI controls polling and whether another turn is needed; device coalescing delays or combines interrupt notifications. Combining notifications reduces overhead but adds latency. NAPI does not automatically enable hardware coalescing.

## A completion queue matches many requests with their results

With completion-based I/O, an application can submit several requests without waiting after each one. The kernel/device processes them; when an operation has a result, the completion queue records an entry with the request ID and status or byte count.

```text
Submit:   A(read block 10), B(write block 20)
Complete: B(id=B, result=4096), A(id=A, result=4096)
```

Completion order may differ from submission order. Match each entry to its request; a write that completes fewer bytes than requested still needs the remainder handled or an error returned. A buffer used by the kernel/device must stay alive until completion. A deeper queue may use device parallelism, but it also increases queued work, memory use, and tail latency; a larger queue does not make one operation faster by itself.

## Choose a waiting strategy from measurements

When comparing approaches, record CPU time, throughput, p50/p99 latency, outstanding request count, and queue length. Measure at both light and heavy load: busy polling may lower latency when the queue is active but consume a core when it is empty; batching may improve throughput while delaying the first request in a batch. Bound queues and apply backpressure so work does not arrive faster than it can complete.

## Summary

- Polling asks repeatedly and occupies the CPU; interrupts let the CPU do other work while the device runs.
- Polling may fit very short requests; interrupt waits often fit longer operations.
- An interrupt flood can cause livelock; coalescing reduces notifications but delays early completions.
- NAPI polls packets within a budget; NAPI and interrupt coalescing solve different parts of the receive path.
- Completion queues support many outstanding requests and match results by ID.
- Queue depth, batch size, and wait duration are trade-offs to measure for the workload.

## Check your understanding

**A request takes 20 ms. The CPU polls for the entire 20 ms while process B is runnable: is the CPU being used effectively?** No. An interrupt or wait could let B run while the device works.

**Does receiving a NAPI event mean every queued packet can be processed in one turn?** No. The `budget` limits the work per turn; if packets remain, NAPI is polled again.

**If A was submitted before B, will A's completion always appear first?** No. Match by ID and preserve separate ordering only where an operation requires it.

## Further reading

NVMe extends submission and completion queues so a storage device can process many requests in parallel.
