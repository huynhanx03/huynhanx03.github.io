---
title: "Page Cache, Buffered I/O, and Direct I/O"
category: "Operating System"
tags: ["filesystem", "page cache", "io", "linux"]
description: "Understand reads and writes through the page cache and writeback, and why O_DIRECT is not always a shortcut to faster I/O."
updated: 2026-10-28
translationKey: "operating-system/page-cache-buffered-direct-io"
sources:
  - title: "Linux kernel documentation: page cache"
    url: "https://docs.kernel.org/mm/page_cache.html"
  - title: "Linux kernel documentation: buffered I/O and writeback"
    url: "https://docs.kernel.org/filesystems/iomap/operations.html"
---

Buffered file I/O usually passes through the kernel's page cache. Reads may be served from RAM; writes update the cache and are written back to the device later. This reduces device access and batches I/O, but applications need to understand dirty data and durability.

## Read cache and readahead

The kernel keeps recently used pages and may prefetch following pages when it detects sequential access. Large random access may have few cache hits or evict other useful data. `posix_fadvise` and similar mechanisms suggest an access pattern but do not require the kernel to follow it exactly.

One reason a dynamic cache is useful is that programs, files, and `mmap` mappings compete for RAM. If a fixed region is reserved for the file cache, that region can go unused when few files are read while another workload runs short of memory. The book uses a fixed cache holding 10% of RAM as an example: it is predictable, but some of that reservation may go unused. A shared page cache can grow or shrink with the working set; in return, the kernel must decide which pages to retain under memory pressure. The 10% figure and the book's writeback delay are design examples, not current Linux defaults. Linux uses the page cache for ordinary reads and writes, as well as `mmap`.

## Writeback

A write system call may complete once bytes reach the page cache. The kernel marks the data dirty and writes it back according to policy; it may combine adjacent writes into fewer, larger I/O requests. If an application creates and then deletes a file before its data is written out, some content writes may never reach the device. This does not change the durability requirement if the application has asked for the data to persist.

Therefore, “`write` returned” and “the data will survive power loss” are different milestones. `fsync` requests synchronization under the system's contract; a writeback error may be reported by a later synchronization call. To ensure a filename change such as create or rename survives a crash, the application must also understand directory synchronization and the specific filesystem; see [Atomicity, rename, and fsync](../filesystem-fsync-rename-atomicity/). Do not treat the book's 5–30 second example as a current Linux writeback deadline.

## Direct I/O

`O_DIRECT` tries to bypass the page cache for the data path on some systems, requiring alignment and having special semantics for concurrent buffered I/O. It may help a database that manages its own cache, but is not automatically faster. Misalignment can return an error, while small I/O and metadata still have costs.

## Summary

- The page cache holds file data in RAM and can speed up reads and writes.
- Writeback lets a system call complete before data reaches durable media.
- Readahead helps sequential access but may waste work on random workloads.
- Direct I/O has its own alignment and semantics and should be benchmarked.
- Avoid mixing direct and buffered access carelessly because cache coherence must be maintained.

## Check your understanding

**Does the second read of a file always access the SSD?** No; the page cache may serve it.

**Does `O_DIRECT` bypass the kernel?** No; I/O still passes through the kernel, block layer, and driver.

**Does a buffered write returning mean the device committed the data?** No.

## Further reading

The page cache connects to memory pressure and reclaim, as well as filesystem durability.
