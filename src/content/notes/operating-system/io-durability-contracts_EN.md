---
title: "I/O Contracts: Buffers, Completion, and Durability"
category: "Operating System"
tags: ["io", "durability", "filesystem", "storage"]
description: "Trace data through the storage stack and distinguish acceptance, completion, atomicity, and durability."
updated: 2026-10-30
translationKey: "operating-system/io-durability-contracts"
---

When a write call returns, data may have traveled only partway from the application to the device. To know whether a power loss can erase it, ask **which layer confirmed what**. “Request accepted,” “operation completed,” “visible to another process,” and “survives power loss” are different contracts.

## Follow one write through the layers

| Layer | Example | What a completion usually tells you |
| --- | --- | --- |
| Application library | stdio buffer | Bytes may still be in the process's RAM; fflush sends them to a system call but does not mean they reached the device. |
| Kernel and filesystem | Page cache, dirty page | write() may have placed bytes in the kernel; it can return fewer bytes than requested, so the caller must check and write the remainder. |
| Block layer and driver | Request, queue, DMA | A request was queued or handed to a controller; ordering and error state depend on the I/O path. |
| Controller/device | Write-back cache | The device may report completion before bytes reach media that survives power loss. |
| Durable media | NAND/disk or protected cache | Synchronization/flush semantics must be honored by the filesystem, driver, and device together. |

Suppose a process writes “OK” to a file. fwrite may only copy into the stdio buffer. fflush reaches the kernel; write may return 2 after the bytes enter the kernel. A later read may see “OK” from page cache even though the device has not committed the bytes to media. **Visibility is not durability.**

## How are write, async completion, and sync different?

write() returns the number of bytes actually written. It does not promise to write the full count, and it does not by itself commit data to media. A writeback error may appear only on a later system call or fsync, so check the return values of both the write and the sync.

With an asynchronous API such as io_uring, submission places a description of work on the submission queue; a completion queue entry (CQE) returns the result for that request. A CQE can report fewer bytes than requested or an error as -errno. A read/write buffer must remain valid until the operation completes. But **completion of an asynchronous write does not make it durable by itself**; a flush/sync request is separate.

fsync(fd) requests synchronization of file data and required metadata; fdatasync(fd) may omit metadata that is not needed to retrieve the contents. Linux propagates flush requests through the filesystem/block layer; the kernel uses FLUSH/FUA to control write-back caches when the device supports them. The result still depends on the driver/controller/device honoring the contract. Check sync errors; do not treat close() as a substitute for fsync().

## What about the filename?

Writing file contents and updating the directory entry are separate changes. After creating or renaming a file, syncing the file does not necessarily make the directory entry durable; sync the directory file descriptor when the application needs the new name to survive a crash.

A common safe replacement flow uses a temporary file in the same directory, writes all bytes, syncs the temporary file, renames it to the destination name, then syncs the directory. Rename within one filesystem lets readers see one of the two versions at the operation boundary; however, **rename atomicity does not replace durability of the directory entry**. See [fsync, rename, and atomic update](../filesystem-fsync-rename-atomicity/) for the sequence and filesystem caveats.

## Durability is not a transaction

If an application updates two records and crashes halfway through, fsync can make already-synced bytes survive but does not turn two writes into one all-or-nothing transaction. Atomicity, consistency, and durability must be designed separately. A filesystem journal mainly protects filesystem invariants; it does not know the application's business invariant.

The device is also an assumption in the system. A volatile write-back cache needs a flush; a cache with battery/power-loss protection may have a different contract. If firmware lies about flush/FUA or a failure exceeds what the device can repair, no syscall at the application layer can compensate.

## Check your understanding

**write returns the full byte count: is the data guaranteed to survive a power loss?** No. It reports bytes accepted by the system; durability needs sync and an entire stack that honors flushes.

**Does a successful CQE mean a write is durable?** No. The CQE reports the operation result; sync/flush is a separate request.

**Does syncing the file always make its new directory name durable?** No. Sync the containing directory when that entry must survive.

## Further reading

- [fsync, rename, and atomic update](../filesystem-fsync-rename-atomicity/) traces a safe replacement order.
- [Crash consistency and journaling](../crash-consistency-and-journaling/) separates filesystem invariants from application transactions.
- [Linux block storage stack](../linux-block-storage-stack/) goes deeper into cache, writeback, blk-mq, and completion.

## Sources

- [write(2)](https://man7.org/linux/man-pages/man2/write.2.html), partial writes, delayed writeback errors, and the durability limit of write.
- [fsync(2)](https://man7.org/linux/man-pages/man2/fsync.2.html), file data/metadata and the need to sync directory entries.
- [Linux kernel: volatile write-back cache control](https://docs.kernel.org/block/writeback_cache_control.html), FLUSH and FUA.
- [io_uring(7)](https://man7.org/linux/man-pages/man7/io_uring.7.html), SQE/CQE and read/write buffer lifetime.

