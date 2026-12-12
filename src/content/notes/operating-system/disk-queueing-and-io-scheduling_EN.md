---
title: "I/O Queues and Storage-Device Scheduling"
category: "Operating System"
tags: ["operating-system", "io", "storage"]
description: "Trace requests through multiple queues, understand queue depth, and measure latency together with throughput."
updated: 2026-10-30
translationKey: "operating-system/disk-queueing-and-io-scheduling"
---

A read or write request does not travel directly from a process to a platter or NAND. It passes through the filesystem, block layer, driver, and controller; each layer may hold, merge, split, or reorder requests. So **I/O latency includes both queueing time and device service time**.

## What does queue depth count?

Queue depth (QD) is the number of requests waiting or being processed within a particular scope. The queues in an application, filesystem, Linux block layer, and device do not necessarily have the same depth. A request may also remain in the application before the kernel sees it.

On an HDD, a scheduler may reorder requests to reduce seek time; this often exchanges one process's waiting time for fewer total head movements. On SSD/NVMe, optimizing mechanical position is less useful, but fairness, starvation control, merging, and latency still matter.

Linux uses the multi-queue block layer (blk-mq): requests may pass through per-CPU software queues and hardware dispatch queues, depending on the driver. A scheduler can only reorder requests that remain within the queue scope it manages; a controller may process requests concurrently or complete them in a different order from submission. Therefore, submit order does not guarantee completion order.

## Raising QD trades throughput against waiting time

A device may need several concurrent requests to keep NAND channels busy. A low QD can leave the device underfed; a high QD uses more parallelism but creates more requests that must wait. A useful approximation from Little's law is:

**requests in flight ≈ throughput × average latency**

Suppose one illustrative measurement has an average QD of 8 and 1 ms latency; throughput is about 8,000 IOPS. If another workload raises latency to 8 ms while the device still processes an average of only 8 requests, the rough throughput is only 1,000 IOPS. This is a calculation from assumed measurements, not a prediction for every SSD. QD alone does not tell you whether performance is good; look at throughput, latency, and its tail together.

A long queue often raises p99/p99.9 latency before throughput improves further. For an interactive service, a few requests held for a long time may matter more than average IOPS. For batch work, higher latency may be acceptable if throughput improves enough.

## A Linux I/O scheduler is not a “faster” switch

Depending on the kernel, driver, and device, the available schedulers may include **none**, **mq-deadline**, **bfq**, or **kyber**.

- **none** skips additional scheduling at the block layer; requests may still be queued in the driver and device.
- **mq-deadline** aims to bound waiting in read/write directions for the cases it manages.
- **bfq** targets resource sharing by process/group and fairness on supported devices.
- **kyber** controls latency by request class on systems with that scheduler.

An available scheduler is not necessarily right for every workload. A driver may not expose every option; defaults also differ across devices and kernels. Inspect available choices with cat /sys/block/DEVICE/queue/scheduler; do not change a production setting based only on a short benchmark.

## Measure instead of guessing from utilization

iostat -xz 1 helps inspect throughput, average request size, average queue, and await; pidstat -d relates I/O to processes. Record the I/O type (buffered/direct), block size, read/write mix, QD, filesystem, device, and run duration.

%util near 100% on a sequential HDD may indicate that the device is continuously busy; on a multi-queue NVMe device, it is not simply “100% means capacity is exhausted.” Compare tail latency, throughput, and queue under the same workload. If storage is slow because of dirty-page writeback or a sync barrier, simply raising QD may make waiting worse instead of fixing the cause.

## Check your understanding

**Is QD 64 always faster than QD 8?** No. It may use more parallelism, but may mostly raise waiting time and tail latency.

**Does the none scheduler mean there is no queue?** No. It skips scheduling at one layer; the driver/controller may still queue and process requests.

**Does NVMe complete requests in submission order?** Do not assume that. Use a request ID/completion to match each result to its original operation.

## Further reading

- [Disk scheduling algorithms](../disk-scheduling-and-queues/) compares FCFS, SSTF, SCAN, and fairness on HDDs.
- [SSDs, garbage collection, TRIM, and NVMe queues](../ssd-gc-trim-nvme-queues/) explains queues and flash's internal work.
- [I/O contracts: buffers, completion, and durability](../io-durability-contracts/) separates completion from durable storage.

## Sources

- [Linux kernel: blk-mq](https://docs.kernel.org/block/blk-mq.html), the block layer's multi-queue path.
- [Linux kernel: Switching I/O schedulers](https://docs.kernel.org/block/switching-sched.html), runtime choices by device/kernel.
- [Linux kernel: BFQ](https://docs.kernel.org/block/bfq-iosched.html), scheduler fairness goals and cost.

