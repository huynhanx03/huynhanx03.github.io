---
title: "Interrupts and DMA: keeping the CPU from waiting on every byte"
category: "Operating System"
tags: ["interrupt", "dma", "io", "device"]
description: "Trace interrupt handlers, deferred work, and DMA during a device transfer."
sources:
  - title: "Linux kernel: Dynamic DMA mapping API"
    url: "https://docs.kernel.org/core-api/dma-api.html"
  - title: "Linux kernel: Bus-independent device I/O"
    url: "https://docs.kernel.org/driver-api/device-io.html"
  - title: "OSTEP, chapter 36: I/O Devices"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-devices.pdf"
updated: 2026-10-29
translationKey: "operating-system/interrupts-and-dma"
---

The CPU can send a device request and wait, but busy waiting wastes compute cycles. Interrupts and DMA let a device report events and transfer data in blocks so the CPU can do other work while I/O proceeds.

## Devices have their own interfaces and protocols

The CPU, RAM, and devices often connect through different interconnect layers. Memory needs high bandwidth and sits close to the CPU; fast buses are costly and limited in reach/connectivity, while slower peripheral buses can connect many devices. This is a conceptual model; modern machines use several fabrics and controllers.

A device has two sides: the **interface** visible to a driver and the **implementation** inside. An illustrative interface has status, command, and data registers. The driver checks readiness, transfers data, issues a command, and receives completion or error through status/interrupt. Real devices may use queues, descriptors, doorbells, or more complex protocols; the driver still has to follow their rules.

## Polling or interrupts?

Polling repeatedly reads a status register until the device is ready. It is simple and can be fast if the operation completes almost immediately; for a slow device, the CPU spends time checking in a loop.

Interrupts reverse the wait: the kernel issues a request, lets the process sleep or runs other work, and the device signals when there is a result. CPU and device work can overlap. Interrupt handling has costs too—entering the handler, scheduling, and returning. With a very fast device, these costs can exceed a few polls. A hybrid can poll briefly and then wait for an interrupt.

At high network load, one interrupt per packet can leave the CPU processing interrupts without enough time for applications to consume packets. Controlled polling or batching completions into one interrupt reduces overhead but increases latency if the batch waits too long. No mode is always best; choice depends on device speed, load, and latency goals.

## How an interrupt enters the kernel

A device signals an interrupt. The CPU saves sufficient state, transfers to a registered handler, and enters privileged mode. The handler identifies the source, reads device status, acknowledges the interrupt, and does the work that must be quick.

Long or blocking work should not run in a hard interrupt handler. The kernel commonly moves heavier processing to deferred mechanisms such as a softirq or workqueue, depending on the system. Interrupts may be masked, coalesced, or distributed to another CPU.

## DMA transfers regions of data

DMA reduces the CPU's need to move each byte itself, but does not remove the CPU from the path. On Linux, a CPU virtual address is not automatically an address a device can use. A driver maps a buffer through the DMA API to receive a `dma_addr_t`; mapping can fail if the device cannot access that region. An IOMMU or bounce buffer may help, but the driver still has to handle a failed mapping.

A transfer cycle looks like this:

1. The driver owns a buffer and prepares a descriptor with a DMA address, length, and direction.
2. The driver maps or synchronizes memory as required, then publishes the descriptor in the order expected by the device.
3. The driver tells the controller to start, often through a register or doorbell.
4. The device uses DMA to read the buffer (`DMA_TO_DEVICE`) or write data into it (`DMA_FROM_DEVICE`).
5. The device reports completion; the driver checks status, transfers ownership back to the CPU with synchronization if needed, and unmaps only after the device is done with the buffer.

Buffers and descriptors must remain alive until completion. Coherent mapping does not remove every memory barrier: the CPU still has to publish the descriptor before notifying the device. Use the DMA API for address translation, mapping, cache synchronization, and ownership rather than guessing physical addresses ([Linux DMA API](https://docs.kernel.org/core-api/dma-api.html)). DMA also does not mean zero-copy end to end; other layers may still copy data.

The two timelines in §36.5 show which CPU work DMA can remove. In the PIO timeline, the CPU spends three `c` slots copying data before the device proceeds; in the DMA timeline, the controller performs those copy slots while the CPU runs another process. The timelines simplify timing to isolate copying from device service; DMA still uses memory bandwidth and needs the CPU to set up the request and handle completion. The right conclusion is that the CPU copies less directly, not that data transfer is “free.”

With an IOMMU, a device can be limited to mapped DMA address ranges. This adds protection, but do not assume every device or machine has the same configuration. Treat device data as untrusted input unless the protocol authenticates it.

## Ordering and coherency

The CPU, caches, and device may observe memory in an order that requires synchronization. A driver must ensure descriptors are written before it tells the device to start; after DMA completes, the CPU must see the new data. Kernel APIs provide the appropriate memory barriers/cache synchronization for the platform.

User-space code should not replace driver primitives by writing to arbitrary device addresses. Ordering bugs can be rare, hard to reproduce, and architecture-dependent.

## Drivers hide device-specific protocols

Devices have different registers and protocols. A driver contains that knowledge; a higher subsystem can call a common interface such as block read/write without knowing how to control each drive. This layering lets filesystems use many devices through one interface.

The common interface may hide details a particular device provides, such as a rich error code reduced to a generic I/O error. Drivers also run with privilege, so a bug can affect the whole system. When diagnosing, distinguish application/filesystem, block-layer, and driver/controller failures instead of calling everything “a bad disk.”

A simple disk driver may wait for readiness, write a block address and sector count to registers, issue a read/write command, and handle completion. On a read, the handler retrieves data and wakes a waiting process; the driver may then start the next queued request. Exact order depends on the protocol and driver, but request-to-completion is a useful model for asynchronous I/O.

### Trace two requests through xv6's teaching IDE driver

OSTEP uses a simple xv6 IDE driver to show how a queue, sleeping, and interrupts fit together. This is an illustrative one-sector-at-a-time model using IDE registers and programmed I/O (PIO); it does not describe current Linux or NVMe devices.

Suppose process A needs to read sector 10, then process B requests sector 20:

The trace below assumes both requests succeed. The IDE protocol's error path is explained separately after the table.

| Step | Queue and device | Waiting process |
| --- | --- | --- |
| A submits | The driver locks the queue, adds A to the empty queue, waits until IDE is not busy and is ready, then writes the sector count, LBA, and READ command to the registers | A is not done yet |
| A waits for completion | The driver calls `sleep` on A's buffer with `ide_lock`; the sleep protocol releases the lock while A waits so another request can enter the queue | A sleeps instead of spinning on device status |
| B submits | The driver appends B to the queue `[A, B]`; because A is still first, B's command is not issued yet | B waits for its turn |
| IDE interrupts for A | The handler locks the queue; for READ, it copies data from the data port into A's buffer using PIO, marks the buffer valid, clears its dirty state, and wakes A | A becomes runnable, but is not necessarily running |
| Handler continues the queue | While still holding the lock, the handler starts B's request and then finishes | A resumes only after the scheduler runs it and it reacquires the lock |

The easy-to-miss point is that **wakeup is not a CPU handoff**. The interrupt handler can wake A and issue B before A actually runs again. Once scheduled, A checks the buffer state under the lock before leaving the wait path. This order lets A's completion coexist with request B without assuming that a woken process runs immediately.

The WRITE path differs at the data-transfer step: the driver issues WRITE and copies the sector from the buffer through the data port with `outsl`; when the device signals completion, the handler marks the buffer complete and advances the queue. READ uses `insl` in the handler to retrieve data. Both branches in this example use PIO; the DMA section above explains how a controller can take over the copying work. Real drivers have their own protocol, batch size, and transfer method; xv6's code is a minimal state machine for learning.

### Completion does not mean success

An interrupt says that the device needs service or that a request reached a completion state; it does not prove that the operation succeeded. The IDE protocol described immediately after Figure 36.4 tells the driver to read status after each operation. If the `ERROR` bit is set, the driver reads the error register for more detail, such as `UNC` (uncorrectable data) or `ABRT` (command aborted).

Therefore, a READ that ends with `ERROR=1` must not be returned as a buffer containing valid data. A complete error path preserves the failed request result for the caller; it still wakes a sleeping process so that it does not wait forever.

This distinction also helps interpret Figure 36.5: the code's `ide_intr()` is labeled simplified, and it sets `B_VALID` without checking the status/error register. The figure teaches queueing, sleep, interrupt, and wakeup; it is not a complete implementation of the error-reporting path described in §36.8.

**Check yourself:** The interrupt for A has just woken process A. Can you conclude that B will not be sent to disk until A runs again?

**Answer:** No. In the xv6 example, the handler wakes A, then removes the completed request and starts the next one while still processing the interrupt. `wakeup` only makes A eligible to run; the scheduler may let the already-issued request B run on the device before A gets the CPU.

## High-speed network traffic: NAPI

Linux uses **NAPI** to process network events in bounded turns. An interrupt signals that a queue has work; the driver schedules NAPI and keeps the corresponding interrupt masked while polling. The poll method processes up to a `budget` of received packets. If work remains, it reports that the budget was used and the kernel polls again; when the queue is drained, the driver completes NAPI and unmasks the interrupt. The budget prevents one queue from owning the CPU indefinitely. NAPI processing can run in softirq context or in threaded mode, depending on configuration ([Linux NAPI](https://docs.kernel.org/networking/napi.html)).

NAPI is a polling scheduler; it does not itself coalesce hardware interrupts. A network card may use interrupt coalescing to report a batch instead of each packet. A larger batch reduces overhead but adds latency. When tuning, measure throughput, p50/p99 latency, per-turn budget, queue depth, and CPU usage instead of counting interrupts alone.

## Summary

- An interrupt reports an event; handlers should be short and defer heavier work appropriately.
- Polling suits very fast operations; interrupts let the CPU work while slower devices respond. A short poll can be combined with interrupts.
- DMA transfers blocks between device and RAM, reducing CPU copying.
- Drivers manage buffer lifetime, addresses, permissions, and synchronization.
- Drivers hide device protocols behind subsystem interfaces, which can also hide device-specific detail.
- In the xv6 example, a process sleeps on its buffer; the interrupt completes the current request, wakes its waiter, and can start the next request before that waiter runs.
- Status and error registers distinguish a finished request from a successful one; the xv6 code in the figure simplifies away the error branch.
- CPU/device ordering needs platform-appropriate barriers and cache synchronization.
- Coalescing reduces overhead but may raise latency; too many interrupts can starve applications.
- NAPI combines interrupt notification with budgeted polling to process packets in batches.
- DMA requires correct mapping, ownership, ordering, and buffer lifetime for the platform API.

## Check your understanding

**After DMA completes, does the CPU automatically see new data?** The driver must follow the right coherency and synchronization rules.

**Should an interrupt handler wait for a disk to finish?** No. A handler should not block in the ordinary way.

**Is interrupt coalescing only beneficial?** It reduces overhead but adds latency.

**An IDE READ raises an interrupt, but status has `ERROR=1` and the error register has `UNC`. Should the buffer be returned as a successful read?** No. The driver must preserve and report the failed result to the caller; the interrupt reports an event, while status/error identify the failure.

## Read next

Apply these ideas to storage devices in the note on HDDs, SSDs, and latency.
