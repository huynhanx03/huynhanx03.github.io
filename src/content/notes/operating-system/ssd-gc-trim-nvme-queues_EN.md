---
title: "SSDs, Garbage Collection, TRIM, and NVMe Queues"
category: "Operating System"
tags: ["operating-system", "ssd", "nvme"]
description: "Trace a write from its LBA through the FTL to NAND, then see why garbage collection, TRIM, and queues affect performance."
updated: 2026-10-30
translationKey: "operating-system/ssd-gc-trim-nvme-queues"
---

The operating system sends reads and writes using logical block addresses (LBAs). It does not choose the NAND chip or physical page inside an SSD. The controller uses a Flash Translation Layer (FTL) to translate logical addresses into physical locations while coordinating writes, reclaiming space, and distributing wear.

To understand SSD performance, follow both layers: the block interface visible to the operating system and the work NAND actually has to perform.

## Why does NAND need an FTL?

In the basic model, NAND reads and programs pages but erases only whole erase blocks containing many pages. A programmed page cannot be overwritten arbitrarily like a sector on an HDD. When the host updates an LBA, the controller commonly writes the new version to a free page, updates that LBA's mapping, and marks the old page invalid.

Suppose a block has four pages holding A, B, C, and D. The host replaces B with B'. The controller can write B' to a free page in another block and redirect B's LBA to B'. The page containing the old B becomes garbage. To reclaim its block later, the controller must preserve the live pages, erase the whole block, and only then reuse it.

Pages can be described conceptually as erased and ready to program, valid, or obsolete. Multiple NAND channels and chips can work in parallel; how data is distributed across channels affects bandwidth and latency. Exact details depend on the NAND and firmware.

## How does the FTL keep its mappings?

The FTL maintains the relationship between an LBA and its NAND location. Many designs keep some or all of the active mapping in RAM for fast lookup, then use persistent metadata, logs, or checkpoints to restore state after restart. No single design applies to every SSD; mappings can also be tiered or loaded on demand.

Mapping granularity creates a tradeoff:

- **Page mapping** can point each logical page to any physical page, making updates flexible. Assume an SSD has 1 TiB of logical addresses, 4 KiB pages, and a 4-byte entry per mapping. It needs 2^40 / 2^12 = 2^28 entries; the entries alone occupy 2^30 bytes, or 1 GiB. This is a model calculation, excludes other metadata, and does not mean a real SSD must keep the entire table in RAM.
- **Block mapping** needs fewer entries because each entry represents a whole block. In exchange, a small update may require the controller to preserve live pages and rearrange the block according to the design.
- **Hybrid mapping** in a log-block model uses block mapping for data regions and page mapping for some log regions. It reduces table size compared with mapping every page, but must merge logs with data blocks.

In the classic log-block model, imagine a data block with A, B, C, D and a log containing updates B' and D'. If the log can replace the entire data block in the correct page order, the controller switches the mapping to the log; this is called a **switch merge**. If the log contains only some new pages, a **partial merge** combines them with the remaining live pages from the data block. A **full merge** rebuilds contents from the log and related data; depending on the model, that data may come from one log/data-block pair or from multiple logical blocks. Read the specific FTL's definition and diagram before comparing names. The latter merges add reads and writes; a switch merge usually copies the least.

## Garbage collection reclaims blocks

When a block contains obsolete pages but still has valid pages, garbage collection (GC) selects it for reclamation, moves the live pages elsewhere, updates mappings, and erases the old block. A block containing only obsolete pages is cheaper to reclaim. The more live data a block contains, the more the controller must copy before erasing it.

Overprovisioning reserves flash that the host cannot see. This spare area gives the controller more free space for writes and more choices for GC, but it does not eliminate copying. When a drive is nearly full, fewer free blocks may force GC onto the critical write path and increase latency. This is a trend, not a rule sufficient to predict a specific device.

Garbage collection and wear leveling are related but different. GC creates erased blocks for future writes; wear leveling distributes erase cycles so one flash region is not used much more than another.

## TRIM reports logical space that is no longer needed

When a filesystem deletes a file, it knows that some LBAs no longer contain data that must be retained, but the controller generally cannot infer that by itself. The filesystem can send discard, commonly called TRIM for SSDs, to report that those ranges no longer need preservation. Once informed, the FTL can skip the corresponding pages during later garbage collection.

Discard does not necessarily erase NAND when the command runs and does not prove that data has been securely erased. For secure erase or sanitize, choose a mechanism appropriate to the device and security goal.

Linux can send discard for each freed range when the mount and device support it, or send batches with fstrim. More frequent is not always better: trim commands can compete for I/O resources, and queued-trim support depends on the device. Choose a schedule based on the configuration, workload, and system guidance; do not apply one fixed frequency to every drive.

## NVMe queues and latency

NVMe provides multiple submission and completion queues for the host to send commands and receive results. Multiple queues help process independent requests in parallel and reduce some points of contention in the I/O path. But more queues do not automatically make a single read faster.

Increasing the number of outstanding requests, or queue depth, can keep more NAND channels busy and raise throughput. If the queue is too deep, an individual request may wait longer; higher average throughput does not guarantee better tail latency. Several layers create queues—the application, filesystem, block layer, and controller—so identify which queue is being measured.

Results also depend on read/write mix, I/O size, parallelism, cached data, GC, temperature, and firmware. A short benchmark on a new or recently trimmed drive does not represent sustained write load.

## Measure the right layer

Commands such as nvme list, smartctl, and iostat help inspect the device, health counters, and I/O activity. Field names and units differ by device: host bytes written are not the same as NAND bytes programmed. Some SMART values are vendor-defined. Consult the documentation for the specific device and compare counters using the same units and time interval.

For diagnosis, ask in order: what I/O is the application issuing; how many requests are outstanding; which scheduler is selected by the block layer; is the device doing GC or being thermally limited; and which metrics describe host I/O versus media activity?

## Check your understanding

**The host rewrites page B. Does NAND immediately modify the old page B?** Usually not in the out-of-place model: the controller writes a new version, changes the mapping, and reclaims the old page later.

**Does TRIM mean the data has been physically erased and cannot be recovered?** No. It reports that a logical range is no longer needed; the device controls when and how it handles the physical contents.

**Does a deeper NVMe queue always make the system faster?** No. It can raise throughput when more parallel work is available, but it can also increase waiting time and tail latency.

**How many bytes does the page-mapping example for 1 TiB need if every 4 KiB has a 4-byte entry?** 2^28 entries × 4 bytes = 2^30 bytes, about 1 GiB, under the stated assumptions.

## Further reading

- [TRIM, Wear Leveling, and Write Amplification](../ssd-trim-endurance-write-amplification/) connects internal work to host writes and flash lifetime.
- [I/O Queues and Storage-Device Scheduling](../disk-queueing-and-io-scheduling/) analyzes queue depth and block-layer schedulers.
- [Crash Consistency and Journaling](../crash-consistency-and-journaling/) explains how filesystems order writes for recovery after a crash.

## References

- [A Comprehensive Study of Energy Efficiency and Performance of Flash-Based SSD](https://www.cse.psu.edu/~buu1/papers/ps/park-jsa11.pdf), classic page/block/hybrid mapping models and FTL merge operations.
- [OSTEP 1.10 standalone chapter: Flash-based SSDs](https://pages.cs.wisc.edu/~remzi/Classes/537/Spring2018/Book/file-ssd.pdf), merge examples in a different model; this is supplemental material, not the HDD chapter in the supplied OSTEP edition.
- [What Is an SSD? — SNIA](https://www.snia.org/education/what-is-ssd), NAND, endurance, and controller behavior.
- [fstrim(8)](https://man7.org/linux/man-pages/man8/fstrim.8.html) and [blkdiscard(8)](https://man7.org/linux/man-pages/man8/blkdiscard.8.html), Linux discard and its limits.
- [NVM Express specifications](https://nvmexpress.org/specifications/), submission/completion queues and the NVMe protocol.
- OSTEP, Chapter 37, teaches magnetic disks and HDD scheduling; the FTL/page-mapping model here is supplemental SSD material and is not attributed to that HDD chapter.
