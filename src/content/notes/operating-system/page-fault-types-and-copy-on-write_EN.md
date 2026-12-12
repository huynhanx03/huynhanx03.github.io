---
title: "Page Faults: Demand-Zero, File-Backed Pages, and Copy-on-Write"
category: "Operating System"
tags: ["operating-system", "memory", "page-fault"]
description: "Distinguish a valid page fault from a protection error, and trace demand-zero, file mapping, and COW handling."
updated: 2026-10-30
translationKey: "operating-system/page-fault-types-and-copy-on-write"
---

A page fault is an exception raised when the current mapping cannot yet serve an access: the page may be unmapped or nonresident, or the page-table permissions may forbid the operation. It does not by itself mean the page “is not in RAM” or that the program is wrong; the kernel checks the address, permissions, and mapping to decide what to do.

## Common handling paths

- **Demand-zero:** The address belongs to a valid region, but does not yet have its own page. The kernel allocates a zeroed page (or uses a shared zero page for a read) and updates the mapping.
- **File-backed:** The page belongs to a file mapping but is not resident. The kernel reads it from the page cache or storage; the thread may block while waiting for I/O.
- **Copy-on-write:** A page is shared read-only. On a write, the kernel allocates and copies a private page, then updates the mapping and permissions.
- **Protection fault:** The access is outside a valid region or violates permissions (for example, writing to a read-only page that is not COW). The kernel may send a signal such as `SIGSEGV`.

A file mapping shows why the backing object matters too. An address may be inside an `mmap` region while its page lies wholly beyond the end of the file; Linux may send `SIGBUS`. Bytes in the remainder of the final partial page have a separate rule, so do not collapse both cases into “every address after EOF behaves the same.” `SIGSEGV` and `SIGBUS` are outcomes visible in user space; infer the cause from the mapping, permissions, and backing object.

## Cost

A minor fault can be handled without reading from a storage device, for example when the page is already in the page cache or the kernel only needs to allocate it and update the mapping. A major fault waits for storage I/O and is usually much more expensive. Exact classification depends on the OS; a high fault rate may come from a large working set, memory pressure, mapping access patterns, or a newly started application.

## What do minor and major mean on Linux?

On Linux, the names describe **whether servicing the fault requires I/O to obtain the page contents**. Minor does not mean “free”: the kernel may still allocate or zero a page, update page tables, and refresh translation state. Major does not mean an invalid access; it means the fault needs I/O, and the source is not limited to swap.

| Common situation | Typical Linux classification | Why |
| --- | --- | --- |
| First touch of an anonymous page; the kernel creates a zero-filled page | Minor | No read from a storage device is needed |
| A file-backed page is already in the page cache | Minor | The kernel can map the resident page without waiting for a device read |
| A file-backed page is absent from cache and must be read from a device | Major | The fault path must wait for I/O to obtain the contents |
| A write triggers COW while the original page is resident | Minor | The kernel creates/copies a private page from data already in RAM |
| A needed page is in swap and must be read back | Major | The fault waits for backing-storage I/O |

Linux `getrusage(2)` records cumulative counts in `ru_minflt` and `ru_majflt`. If `sysstat` is installed, inspect per-process rates with `pidstat -r -p 1234 1 5`; `minflt/s` and `majflt/s` count faults per second over the sampling intervals, not distinct pages ever touched.

**Reading the result:** if `minflt/s` rises while `majflt/s` stays near zero, the process is still faulting; those faults were serviced without reading page contents from storage. That alone does not prove the machine lacks RAM or is healthy. If `majflt/s` rises, the page may come from a file mapping or swap; correlate it with I/O latency, memory PSI, reclaim, and the working set to find the cause. Both minor and major are event counters, not counts of unique pages.

This is Linux accounting. Other operating systems may classify faults differently or expose different metric names.

## Check your understanding

**Does every page fault require a disk read?** No.

**Does writing a COW-shared page always cause a segmentation fault?** No; the kernel may allocate a private copy.

**Is a fault on a valid address necessarily major?** No.

## Further reading

Read [Demand paging and page faults](../demand-paging-page-faults/) to follow a handler from the trap until the instruction runs again; [memory protection and sharing](../shared-memory-and-copy-on-write/) traces why `fork` can use COW in more detail. [Linux resource monitoring](../linux-resource-monitoring-cgroups/) shows how to observe faults alongside CPU, memory pressure, and I/O.

## References

- [`getrusage(2)`](https://man7.org/linux/man-pages/man2/getrusage.2.html): Linux meanings of `ru_minflt` and `ru_majflt`.
- [`pidstat(1)`](https://man7.org/linux/man-pages/man1/pidstat.1.html): the `-r` option, `minflt/s`, `majflt/s`, and per-process sampling example.
- [`mmap(2)`](https://man7.org/linux/man-pages/man2/mmap.2.html): signals that can result when accessing a file mapping beyond the bytes backed by the file.
- OSTEP, Chapter 18, “Paging: Introduction” (PDF pp. 195–205), covers faults, page tables, and demand paging; §23.5 (PDF p. 274) illustrates COW with `fork` and shared pages.
