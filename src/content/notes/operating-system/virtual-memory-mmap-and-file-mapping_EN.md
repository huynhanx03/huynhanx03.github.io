---
title: "mmap, File Mapping, and Shared Memory"
category: "Operating System"
tags: ["operating-system", "memory", "mmap"]
description: "Trace a file offset into a process's address space, then distinguish MAP_PRIVATE, MAP_SHARED, and data durability."
updated: 2026-10-30
translationKey: "operating-system/virtual-memory-mmap-and-file-mapping"
---

An index file may be larger than RAM, yet a program still needs to jump to an arbitrary record without managing a buffer for every region. mmap associates part of a file with a process's virtual address space. The program then reads that region with ordinary load instructions; the kernel brings needed pages into RAM and manages writes when the mapping allows them.

The important point is that mmap creates an **address mapping**; it does not read the whole file when the call returns. To understand its costs and results, follow one file byte through three decisions: choose the offset, touch the page, and decide whether changes are shared or durable.

## From a file offset to a process address

Assume a 4 KiB page size for this example. The application wants 100 bytes starting at file offset 10 MiB + 37. The mmap offset must be page-aligned, so map from offset 10 MiB and add the 37-byte displacement to the returned address.

| Quantity | Value in this example |
| --- | ---: |
| File offset requested by the application | 10 MiB + 37 |
| Offset passed to mmap | 10 MiB |
| Displacement within the page | 37 bytes |
| Minimum mapping length | 100 + 37 = 137 bytes |
| Address of the first requested byte | mapping address + 37 |

When the requested offset is arbitrary, include that displacement in the mapping length. If only 100 bytes are mapped, the last byte the application needs may fall outside the mapping. Page size is a system property, so real programs should query it instead of assuming 4 KiB. mmap may also choose the virtual address when the application passes a null address hint.

A mapping and its file descriptor have separate lifetimes. After a successful mapping, closing the descriptor does not destroy the region; munmap or process exit removes it. A failed call returns MAP_FAILED. An error while touching an address may instead be delivered as a signal, so successful mapping does not prove that every later access is valid.

## What happens on the first access?

After mmap returns, a page is not necessarily resident in RAM. When the program reads a nonresident address, the CPU raises a page fault. The kernel checks the mapping and permissions, then finds the content: the page may already be in the page cache, or the kernel may have to read it from storage. Once it updates the page mapping, the interrupted instruction runs again.

That is why the first read can cost more than later reads. If the data is cached, the fault may be handled without waiting for a device; if the kernel must read from storage, the thread may wait for I/O. Later reads are still memory accesses affected by the TLB, CPU caches, and locality. The kernel may read ahead when it recognizes sequential access, but an application should not treat that as a speed guarantee.

On Linux, file mappings use the same pages as the page cache. This is one reason mmap and buffered read can see cached file data without keeping a separate full copy of the file in RAM. RAM is still limited: less-used pages may be reclaimed, so a later access can fault again.

## MAP_PRIVATE and MAP_SHARED answer different questions

Processes that want to map the same file region need to refer to the same backing object and overlapping file ranges. The mapping flag determines what happens when one process writes.

| Mapping | What other processes see | Writes to the file | Practical meaning |
| --- | --- | --- | --- |
| MAP_SHARED | Changes are shared through corresponding mappings | Changes may be carried through to the file | Use when participants need shared updates; access still needs synchronization |
| MAP_PRIVATE | A writer gets a private copy through copy-on-write | Private changes are not written to the file | Use when reading or changing a private view without editing the original file |

MAP_SHARED does not turn several assignments into one atomic operation. If two processes increment a counter with a read–add–write sequence, both can read the same old value and overwrite each other's result. They need an interprocess mutex, semaphore, or atomic operation that fits the platform and data protocol. Page sharing is a data-sharing mechanism; it does not establish ordering or application-level correctness.

MAP_PRIVATE also does not mean the kernel ignores the file: initial contents may still come from it. The difference appears on a write: the kernel separates the page for the writer, other processes do not receive that private change, and private writes do not modify the file. If another process changes the file at the same time, POSIX does not guarantee whether the private mapping observes those changes; do not use it as a synchronization protocol.

## Seeing a change is not the same as durable storage

With a shared file mapping, a store changes data in the mapped page. The kernel marks that page dirty and may write it back asynchronously. Keep three moments separate:

1. **The process stored to the address:** the CPU completed the store, but the data may still be only in the kernel's cache.
2. **The mapping was synchronized:** msync with MS_SYNC requests synchronization of the specified range and waits for it to finish; MS_ASYNC requests scheduling and returns. On current Linux, MS_ASYNC does not need to start writeback itself because the kernel tracks dirty pages.
3. **The application has crash-durability guarantees:** follow the filesystem and system's durability protocol. An application may need fsync on the file after synchronizing the mapping; the details depend on the data, metadata, and storage requirements.

munmap is not a “commit” operation, and an ordinary store is not a durability boundary. Even after requesting synchronization, multiple updates do not automatically become a crash-atomic transaction: after a power loss, the program needs a recoverable write format and suitable synchronization ordering. See [the page cache and writeback](../page-cache-buffered-direct-io/) to distinguish the kernel cache from storage devices.

## File boundaries can turn an access into an error

Files are mapped in pages. If the file size is not page-aligned, Linux zero-fills the remaining bytes in the final partial page; changes to this padding are not written to the file. Touching a page beyond the end of the file can raise SIGBUS. Therefore, “the address is inside the mapped virtual range” does not necessarily mean “the file contains valid bytes there.”

Truncating a file while a process still has it mapped is also dangerous: POSIX does not fully specify the effects on regions corresponding to removed or added parts, and a later access can fail. If processes can change file size while others read the mapping, they need a clear protocol for coordinating size and access time.

Permissions such as PROT_READ, PROT_WRITE, and PROT_EXEC restrict access to the mapping. Writing to a read-only region commonly leads to SIGSEGV; reading a file-mapping page beyond EOF can lead to SIGBUS. These are different cases: one violates memory permissions, while the other touches a file page with no corresponding file data.

## When does mmap make sense?

A mapping is useful for random access, large structured files, shared read-only libraries, or carefully coordinated interprocess communication. It reduces the need to write an explicit read/buffer loop and allows offset-based access through a pointer. In exchange, a page fault can introduce I/O in the middle of an ordinary-looking read; writeback timing and I/O errors can be harder to associate with a particular line of code. For sequential data, buffered I/O may be easier to control and measure.

Do not choose mmap just because it is said to be faster. Performance depends on the access pattern, working set, available memory, page cache, synchronization, and filesystem. If the goal is data sharing, add a synchronization protocol. If the goal is durability, design explicit write boundaries. [File-backed pages and page faults](../demand-paging-page-faults/) explain page loading; [shared memory and copy-on-write](../shared-memory-and-copy-on-write/) explore permissions and page separation.

## Check your understanding

Assume a 4096-byte page size and that the application needs 100 bytes from file offset 8197. What offset should it pass to mmap, what is the displacement, and what is the minimum mapping length needed to access all the data?

**Answer:** Align the offset down to 8192, giving a displacement of 5 bytes. The minimum length is 100 + 5 = 105 bytes. The pointer to the first requested byte is the mapping address plus 5. Mapping 100 bytes starting at 8192 would leave the final 5 bytes outside the mapping.

Two processes increment a counter in a MAP_SHARED region. Does seeing the same page guarantee that the final value increases by two?

**Answer:** No. Each increment reads, computes, and writes; both processes may read the same value and store the same result. Use an atomic update or a suitable lock. MAP_SHARED specifies page-sharing behavior, not atomicity for a higher-level operation.

## Sources checked

OSTEP, “Interlude: Memory API,” §14.5, supplied PDF page 148, introduces mmap for creating an anonymous region and points readers to the API documentation; the book does not fully describe file-mapping semantics. File mapping details were checked against Linux [mmap(2)](https://man7.org/linux/man-pages/man2/mmap.2.html), [msync(2)](https://www.man7.org/linux/man-pages/man2/msync.2.html), and the kernel documentation for [VFS/page cache](https://docs.kernel.org/filesystems/vfs.html). Linux-specific behavior is labeled rather than generalized to every operating system.
