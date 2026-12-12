---
title: "SSDs: TRIM, Wear Leveling, and Write Amplification"
category: "Operating System"
tags: ["storage", "ssd", "trim", "flash"]
description: "Separate host writes from NAND writes, trace garbage collection, and understand why endurance is not a countdown timer."
updated: 2026-10-30
translationKey: "operating-system/ssd-trim-endurance-write-amplification"
---

The filesystem sends logical block addresses (LBAs), but NAND inside an SSD cannot arbitrarily overwrite a programmed page. The controller uses a Flash Translation Layer (FTL) to map LBAs to physical pages, then chooses where to write. NAND is programmed by page but reclaimed by larger erase blocks, so updating a small region can require moving live pages.

## From one write to garbage collection

Suppose an erase block has four pages. Three still contain valid data; the fourth is obsolete. To reclaim the block, the controller copies the three live pages elsewhere, updates its mapping, and only then erases the whole block. Those internal copies do not appear as new bytes requested by the application.

The controller also performs **wear leveling**, distributing erase cycles so one flash region does not wear out too early. Garbage collection and wear leveling help the device last, but add work and may raise write latency, especially when the drive is nearly full and few blocks are free.

## Write amplification measures extra internal writes

**WAF = bytes written to NAND / bytes written by the host**

For example, over the same measurement interval, if the application/host sends 100 GB of writes while the controller writes 160 GB to NAND, the observed WAF is 1.6. This is a number for that workload and device, not a constant for every SSD. A simple erase-block trace may produce a high ratio if many live pages must be copied; long sequential workloads, compression caches, metadata, and firmware can produce different results.

Keep these layers separate:

- Application/database writes are logical updates requested by the application.
- Host writes are data the operating system sends to the device.
- NAND/media writes are the controller's internal write work.

Filesystem journaling, database WAL, copy-on-write, and the FTL can all add writes at different layers. When comparing WAF, use counters with matching units and time intervals; some devices expose only host writes, and some SMART fields are vendor-specific.

## What does TRIM/discard tell the SSD?

When the filesystem knows an LBA range no longer contains data that must be preserved, it may send discard/TRIM. This tells the device those logical blocks need not be preserved during GC; it does not force NAND to be erased immediately and **is not secure erase**.

Discard can be sent continuously through a mount option or in batches with fstrim, when the filesystem and device support it. Each approach has tradeoffs: per-free discard may land on the critical I/O path; batched trim groups ranges but also creates work. Not every device supports queued trim; the util-linux man page notes that very frequent trimming can add overhead and affect endurance on some low-quality SSDs. Choose a policy for the device and system configuration rather than applying one schedule everywhere.

If the goal is to make data difficult to recover, use a suitable sanitize/secure-erase mechanism for the standard, firmware, and threat model; do not infer secure deletion merely because the filesystem sent TRIM.

## Endurance, TBW, and health counters

A vendor may state endurance as TBW (total host terabytes written) or DWPD (drive writes per day over a stated period). These are ratings under assumptions about workload, firmware, spare capacity, and warranty conditions; they do not predict the exact time a drive will fail.

SMART/NVMe health logs may report host data written, percentage used, media errors, or vendor-specific information. Interpret each field using the documentation for that device. A healthy counter today does not rule out a controller, firmware, power, or data error tomorrow. Monitoring, restore checks, and backups still matter.

## Check your understanding

**Does a 1 TB host write guarantee exactly 1 TB is written to NAND?** No. GC, wear leveling, and metadata may make media writes differ from host writes.

**Does TRIM mean the data has been physically erased and cannot be recovered?** No. It reports that an LBA range is no longer needed; it is not a guarantee of immediate secure erasure.

**Does 20% free space guarantee a low WAF?** No. Free space gives the FTL more room to work, but results also depend on workload, firmware, and drive state.

## Further reading

- [SSDs, garbage collection, TRIM, and NVMe queues](../ssd-gc-trim-nvme-queues/) goes deeper into the FTL and mapping tables.
- [I/O queues and storage-device scheduling](../disk-queueing-and-io-scheduling/) connects queue depth to latency.
- [Crash consistency and journaling](../crash-consistency-and-journaling/) examines extra writes at the filesystem layer.

## Sources

- [SNIA: What is an SSD?](https://www.snia.org/education/what-is-ssd), NAND pages/blocks, endurance ratings, and workload/free-space effects.
- [SNIA: How Controllers Maximize SSD Life](https://www.snia.org/sites/default/files/SSSITECHNOTES_HowControllersMaximizeSSDLife.pdf), GC copies and write amplification.
- [fstrim(8)](https://man7.org/linux/man-pages/man8/fstrim.8.html), discard ranges, device support, and trim cost.
- [Linux kernel: blk-mq](https://docs.kernel.org/block/blk-mq.html), request queues and block-layer parallelism.

